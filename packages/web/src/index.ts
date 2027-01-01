import {
  type Recognizer,
  type RecognizerOptions,
  type RecordingSession,
  type StartOptions,
  type TranscribeOptions,
  type TranscriptResult,
  type Word,
  DEFAULT_MODEL_BASE_URL,
  Transcript,
  speechLanguages,
  wordsToText,
} from '@mosinbalsing/tinyasr-core';
import { decodeTo16kMono } from './audio.js';
import { openMic, type Mic, type MicOptions } from './mic.js';
import type { FromWorker, ToWorker } from './protocol.js';

export * from '@mosinbalsing/tinyasr-core';
export { decodeTo16kMono } from './audio.js';
export { openMic, type Mic, type MicOptions } from './mic.js';

export interface WebRecognizerOptions extends RecognizerOptions {
  /** Where tinyasr.wasm and tinyasr-relaxed.wasm are, for a CDN. Default: the files shipped in this package. */
  wasmBaseUrl?: string;
  /** Your own worker, if your bundler needs it created differently. */
  worker?: Worker;
  mic?: MicOptions;
}

type Distribute<T> = T extends unknown ? Omit<T, 'id'> : never;

class WorkerClient {
  private next = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  listener: ((m: FromWorker) => void) | null = null;
  constructor(readonly worker: Worker) {
    worker.onmessage = (ev: MessageEvent<FromWorker>) => {
      const m = ev.data;
      if (m.id === 0) return this.listener?.(m);
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (m.type === 'error') p.reject(new Error(m.message));
      else if (m.type === 'ok') p.resolve(m.value);
    };
    worker.onerror = (e) => {
      const err = new Error('tinyasr worker: ' + (e.message || 'failed to start'));
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
    };
  }
  call<T = unknown>(msg: Distribute<ToWorker>, transfer: Transferable[] = []): Promise<T> {
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ ...msg, id }, transfer);
    });
  }
  send(msg: Distribute<ToWorker>, transfer: Transferable[] = []) {
    this.worker.postMessage({ ...msg, id: this.next++ }, transfer);
  }
}

/**
 * Creates a recognizer. Models download on first use and are cached in the browser, so later runs work offline.
 *
 *     const asr = await createRecognizer({ language: 'en' });
 *     const rec = await asr.start({ onText: (t) => console.log(t) });
 *     const { text } = await rec.stop();
 */
export async function createRecognizer(options: WebRecognizerOptions = {}): Promise<Recognizer> {
  const worker = options.worker ?? new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const client = new WorkerClient(worker);
  // Written out in full so bundlers (Vite, webpack 5, Next.js) see and copy both files.
  const base = options.wasmBaseUrl?.replace(/\/?$/, '/');
  const wasmUrls = base
    ? [base + 'tinyasr-relaxed.wasm', base + 'tinyasr.wasm']
    : [new URL('../wasm/tinyasr-relaxed.wasm', import.meta.url).href, new URL('../wasm/tinyasr.wasm', import.meta.url).href];
  const language = options.language ?? 'en';
  const candidates = options.candidates ?? [language === 'auto' ? 'en' : language];

  let onEvent: ((m: FromWorker) => void) | null = null;
  client.listener = (m) => {
    if (m.type === 'progress') options.onProgress?.(m.progress);
    else onEvent?.(m);
  };

  await client.call({
    type: 'init',
    wasmUrls,
    modelBaseUrl: options.modelBaseUrl ?? DEFAULT_MODEL_BASE_URL,
    beam: options.beam ?? 1,
    paragraphs: options.paragraphs ?? false,
  });

  let active: RecordingSession | null = null;

  const transcribePcm = async (pcm: Float32Array, o: TranscribeOptions = {}): Promise<TranscriptResult> => {
    onEvent = (m) => {
      if (m.type === 'fileWords') o.onWords?.(m.words);
      if (m.type === 'fileProgress') o.onProgress?.(m.fraction);
    };
    try {
      const r = await client.call<{ words: Word[]; language: string }>(
        { type: 'transcribe', pcm, language: o.language ?? language, candidates: o.candidates ?? candidates },
        [pcm.buffer],
      );
      return { text: wordsToText(r.words), words: r.words, language: r.language };
    } finally {
      onEvent = null;
    }
  };

  const recognizer: Recognizer = {
    async start(o: StartOptions = {}) {
      if (active) throw new Error('tinyasr: a recording is already running; stop it first');
      const transcript = new Transcript();
      let lang = '';
      onEvent = (m) => {
        if (m.type === 'language') { lang = m.language; o.onLanguage?.(m.language); }
        if (m.type !== 'events') return;
        const { committed, eou } = transcript.apply(m.events);
        if (committed.length) o.onFinal?.(committed);
        o.onPartial?.(transcript.partialText);
        o.onText?.(transcript.text);
        if (eou !== undefined) o.onEndOfTurn?.(eou);
      };
      lang = await client.call<string>({ type: 'start', language, candidates });
      let mic: Mic;
      try {
        mic = await openMic((pcm) => client.send({ type: 'push', pcm }, [pcm.buffer]), options.mic);
      } catch (e) {
        await client.call({ type: 'cancel' });
        onEvent = null;
        throw e;
      }
      const session: RecordingSession = {
        get language() { return lang; },
        async stop() {
          mic.stop();
          try {
            const l = await client.call<string>({ type: 'stop' });
            return { text: transcript.finalText, words: transcript.final, language: l || lang };
          } finally {
            active = null;
            onEvent = null;
          }
        },
        cancel() {
          mic.stop();
          client.send({ type: 'cancel' });
          active = null;
          onEvent = null;
        },
      };
      active = session;
      return session;
    },

    async transcribeFile(input: unknown, o?: TranscribeOptions) {
      if (!(input instanceof Blob) && !(input instanceof ArrayBuffer)) throw new Error('tinyasr: transcribeFile takes a Blob, File or ArrayBuffer on web');
      return transcribePcm(await decodeTo16kMono(input), o);
    },

    transcribePcm,

    async download(langs) {
      await client.call({ type: 'prepare', languages: langs, lid: language === 'auto' });
    },
    isDownloaded(l) {
      return client.call<boolean>({ type: 'isDownloaded', language: l });
    },
    async deleteModels() {
      await client.call({ type: 'deleteModels' });
    },
    languages() {
      return speechLanguages();
    },
    async dispose() {
      active?.cancel();
      await client.call({ type: 'dispose' }).catch(() => {});
      worker.terminate();
    },
  };
  return recognizer;
}

import { createTinyAsr, type StartParams, type TinyAsr } from '@mosinbalsing/tinyasr-core';

/** A new independent instance of the simple API (start, restart, stop, watch) for the browser. */
export function create(defaults: StartParams = {}): TinyAsr {
  return createTinyAsr(createRecognizer, defaults);
}

/**
 * The ready-made instance:
 *
 *     import tinyasr from '@mosinbalsing/tinyasr';
 *     tinyasr.watch((text) => console.log(text));
 *     await tinyasr.start({ language: 'en' });
 *     await tinyasr.stop();
 */
export const tinyasr: TinyAsr = create();
export default tinyasr;
