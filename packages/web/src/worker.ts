/// <reference lib="webworker" />
/**
 * The recognition worker: downloads and caches the models, runs TinyASR in WebAssembly and posts text events, so the
 * page never freezes. One live session at a time.
 */
import {
  type AsrEvent,
  type ModelStore,
  defaultStore,
  detectionThreshold,
  FINAL_DETECTION_THRESHOLD,
  fileForLanguage,
  helperFile,
  loadModelFile,
  unpackedName,
} from '@mosinbalsing/tinyasr-core';
import { TinyAsrEngine, type LidHandle, type LiveSession, type ModelsHandle } from './engine.js';
import type { FromWorker, ToWorker } from './protocol.js';

declare const self: DedicatedWorkerGlobalScope;

let engine: TinyAsrEngine | null = null;
let store: ModelStore = defaultStore();
let baseUrl = '';
let beam = 1;
let paragraphs = false;
let vad: ArrayBuffer | null = null;
let para: ArrayBuffer | null = null;
let lid: LidHandle | null = null;
const models = new Map<string, ModelsHandle>(); // file -> loaded models

// the live recording
let session: LiveSession | null = null;
let audio: Float32Array[] = [];
let samples = 0;
let auto: { candidates: string[]; nextCheck: number; sure: boolean } | null = null;

const post = (m: FromWorker, transfer: Transferable[] = []) => self.postMessage(m, transfer);
const progress = (p: Parameters<NonNullable<Parameters<typeof loadModelFile>[3]>>[0]) => post({ id: 0, type: 'progress', progress: p });

async function getFile(file: string) {
  return loadModelFile(file, baseUrl, store, progress);
}

async function ensureVad() {
  if (!vad) vad = await getFile(helperFile('silero-vad').file);
  if (paragraphs && !para) para = await getFile(helperFile('tinypar').file);
  return vad;
}

async function ensureLid() {
  if (lid) return lid;
  const v = await ensureVad();
  lid = engine!.loadLid(await getFile(helperFile('tinylid').file), v);
  return lid;
}

async function modelsFor(language: string): Promise<ModelsHandle> {
  const entry = fileForLanguage(language);
  if (!entry) throw new Error(`tinyasr: no model for "${language}"`);
  const have = models.get(entry.file);
  if (have) return have;
  const v = await ensureVad();
  const bytes = await getFile(entry.file);
  let m: ModelsHandle;
  try {
    m = engine!.loadModels(bytes, v, para ?? undefined);
  } catch (e) {
    // a broken or outdated file: forget it so the next try downloads it again (INTEGRATION.md)
    await store.clear();
    throw e;
  }
  models.set(entry.file, m);
  return m;
}

async function pickWasm(urls: string[]): Promise<ArrayBuffer> {
  // the relaxed-SIMD build where the browser has it (same results, faster), else the plain one
  for (const u of urls) {
    try {
      const r = await fetch(u);
      if (!r.ok) continue;
      const b = await r.arrayBuffer();
      if (WebAssembly.validate(b)) return b;
    } catch { /* next */ }
  }
  throw new Error('tinyasr: this browser cannot run the WebAssembly build (it needs WebAssembly SIMD)');
}

function concat(parts: Float32Array[], n: number) {
  const out = new Float32Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function switchLanguage(language: string) {
  // TinyASR takes one language per session: start again in the new one and replay the audio so far
  const m = await modelsFor(language);
  session?.free();
  session = engine!.createSession(m, language, beam);
  post({ id: 0, type: 'language', language: session.language });
  const all = concat(audio, samples);
  const events: AsrEvent[] = [{ type: 'replace', words: [] }];
  for (let i = 0; i < all.length; i += 640) events.push(...session.push(all.subarray(i, i + 640)));
  post({ id: 0, type: 'events', events });
}

async function maybeDetect(final: boolean) {
  if (!auto || auto.sure) return;
  const sec = samples / 16000;
  if (!final && sec < auto.nextCheck) return;
  auto.nextCheck = [1, 2, 5, 10, 20, Infinity].find((t) => t > sec)!;
  const r = engine!.detect(await ensureLid(), concat(audio, samples).subarray(0, 16000 * 30), auto.candidates);
  if (!r) return;
  const need = final ? FINAL_DETECTION_THRESHOLD : detectionThreshold(sec);
  if (r.p < need) return;
  if (r.p >= detectionThreshold(sec)) auto.sure = sec >= 5;
  if (session && r.language.toLowerCase() !== session.language.toLowerCase()) await switchLanguage(r.language);
}

async function handle(msg: ToWorker): Promise<unknown> {
  switch (msg.type) {
    case 'init': {
      baseUrl = msg.modelBaseUrl;
      beam = msg.beam;
      paragraphs = msg.paragraphs;
      engine = await TinyAsrEngine.create(await pickWasm(msg.wasmUrls));
      return engine.version();
    }
    case 'prepare': {
      await ensureVad();
      for (const l of msg.languages) await modelsFor(l);
      if (msg.lid) await ensureLid();
      return;
    }
    case 'isDownloaded': {
      const e = fileForLanguage(msg.language);
      return !!e && (await store.has(unpackedName(e.file)));
    }
    case 'deleteModels': {
      await store.clear();
      return;
    }
    case 'start': {
      if (session) throw new Error('tinyasr: a recording is already running');
      audio = []; samples = 0;
      const isAuto = msg.language === 'auto';
      const first = isAuto ? msg.candidates[0] ?? 'en' : msg.language;
      auto = isAuto && msg.candidates.length > 1 ? { candidates: msg.candidates, nextCheck: 1, sure: false } : null;
      if (auto) { await ensureLid(); for (const c of auto.candidates) await modelsFor(c); }
      session = engine!.createSession(await modelsFor(first), first, beam);
      post({ id: 0, type: 'language', language: session.language });
      return session.language;
    }
    case 'push': {
      if (!session) return;
      audio.push(msg.pcm); samples += msg.pcm.length;
      const ev = session.push(msg.pcm);
      if (ev.length) post({ id: 0, type: 'events', events: ev });
      await maybeDetect(false);
      return;
    }
    case 'stop': {
      if (!session) return null;
      await maybeDetect(true);
      const ev = session.finish();
      const language = session.language;
      session.free(); session = null; auto = null; audio = [];
      post({ id: 0, type: 'events', events: ev });
      return language;
    }
    case 'cancel': {
      session?.free(); session = null; auto = null; audio = [];
      return;
    }
    case 'transcribe': {
      let language = msg.language;
      if (language === 'auto') {
        const r = msg.candidates.length > 1 ? engine!.detect(await ensureLid(), msg.pcm.subarray(0, 16000 * 60), msg.candidates) : null;
        language = r && r.p >= FINAL_DETECTION_THRESHOLD ? r.language : msg.candidates[0] ?? 'en';
      }
      const m = await modelsFor(language);
      return engine!.transcribe(m, language, msg.pcm, {
        beam,
        onWords: (words) => post({ id: 0, type: 'fileWords', words }),
        onProgress: (fraction) => post({ id: 0, type: 'fileProgress', fraction }),
      });
    }
    case 'dispose': {
      session?.free(); session = null;
      for (const m of models.values()) engine?.freeModels(m);
      models.clear();
      if (lid) engine?.freeLid(lid);
      lid = null; engine = null;
      return;
    }
  }
}

// One message at a time, in order: the engine is not thread-safe and pushes must stay in sequence.
let queue: Promise<void> = Promise.resolve();
self.onmessage = (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  queue = queue.then(async () => {
    try {
      const value = await handle(msg);
      if (msg.type !== 'push') post({ id: msg.id, type: 'ok', value });
    } catch (e) {
      post({ id: msg.id, type: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  });
};
