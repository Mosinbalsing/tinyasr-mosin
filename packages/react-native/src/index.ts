import { NativeEventEmitter, Platform } from 'react-native';
import {
  type AsrEvent,
  type Recognizer,
  type RecognizerOptions,
  type RecordingSession,
  type StartOptions,
  type TranscribeOptions,
  type Word,
  DEFAULT_MODEL_BASE_URL,
  FINAL_DETECTION_THRESHOLD,
  Transcript,
  fileForLanguage,
  helperFile,
  speechLanguages,
  wordsToText,
} from '@mosinbalsing/tinyasr-core';
import Native from './NativeTinyAsr';

export * from '@mosinbalsing/tinyasr-core';

export interface NativeRecognizerOptions extends RecognizerOptions {
  /** Threads for TinyASR: the fast cores. Default 2 (Snapdragon 8 Elite: 2 prime cores, ~1.5x per TinyASR's notes). */
  threads?: number;
}

/**
 * Same API as @mosinbalsing/tinyasr-web. React Native's engine (Hermes) has no WebAssembly, so this calls TinyASR compiled
 * natively for Android and iOS.
 */
export async function createRecognizer(options: NativeRecognizerOptions = {}): Promise<Recognizer> {
  const base = (options.modelBaseUrl ?? DEFAULT_MODEL_BASE_URL).replace(/\/?$/, '/');
  const language = options.language ?? 'en';
  const candidates = options.candidates ?? [language === 'auto' ? 'en' : language];
  const beam = options.beam ?? 0;
  const url = (file: string) => base + file;
  const vadUrl = url(helperFile('silero-vad').file);
  const paraUrl = options.paragraphs ? url(helperFile('tinypar').file) : null;
  const modelUrl = (lang: string) => {
    const e = fileForLanguage(lang);
    if (!e) throw new Error(`tinyasr: no model for "${lang}"`);
    return url(e.file);
  };
  const emitter = new NativeEventEmitter(Platform.OS === 'ios' ? (Native as never) : undefined);
  const loaded = new Set<string>();
  const ensure = async (lang: string) => {
    const m = modelUrl(lang);
    if (!loaded.has(m)) { await Native.load(m, vadUrl, paraUrl, options.threads ?? 2); loaded.add(m); }
    return m;
  };
  let active: RecordingSession | null = null;

  const pick = async (o: TranscribeOptions | undefined, uri?: string) => {
    const l = o?.language ?? language;
    if (l !== 'auto') return l;
    const c = o?.candidates ?? candidates;
    if (uri && c.length > 1) {
      const r = await Native.detect(url(helperFile('tinylid').file), vadUrl, uri, c.join(','));
      const d = r ? (JSON.parse(r) as { language: string; p: number }) : null;
      if (d && d.p >= FINAL_DETECTION_THRESHOLD) return d.language;
    }
    return c[0] ?? 'en';
  };

  return {
    async start(o: StartOptions = {}) {
      if (active) throw new Error('tinyasr: a recording is already running; stop it first');
      // Live auto-detect is not wired on native yet: it starts in the first candidate.
      const lang = language === 'auto' ? candidates[0] ?? 'en' : language;
      const m = await ensure(lang);
      const transcript = new Transcript();
      const sub = emitter.addListener('TinyAsrEvents', (payload) => {
        const json = String(payload);
        const { committed, eou } = transcript.apply(JSON.parse(json) as AsrEvent[]);
        if (committed.length) o.onFinal?.(committed);
        o.onPartial?.(transcript.partialText);
        o.onText?.(transcript.text);
        if (eou !== undefined) o.onEndOfTurn?.(eou);
      });
      const used = await Native.start(m, lang, beam).catch((e) => { sub.remove(); throw e; });
      o.onLanguage?.(used);
      const session: RecordingSession = {
        language: used,
        async stop() {
          try {
            const l = await Native.stop();
            return { text: transcript.finalText, words: transcript.final, language: l || used };
          } finally { sub.remove(); active = null; }
        },
        cancel() { Native.cancel(); sub.remove(); active = null; },
      };
      active = session;
      return session;
    },
    async transcribeFile(input, o) {
      if (typeof input !== 'string') throw new Error('tinyasr: transcribeFile takes a file URI on React Native');
      const lang = await pick(o, input);
      const words = JSON.parse(await Native.transcribeFile(await ensure(lang), input, lang, beam)) as Word[];
      return { text: wordsToText(words), words, language: lang };
    },
    async transcribePcm(pcm, o) {
      const lang = await pick(o);
      const b64 = toBase64(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength));
      const words = JSON.parse(await Native.transcribePcm(await ensure(lang), b64, lang, beam)) as Word[];
      return { text: wordsToText(words), words, language: lang };
    },
    async download(langs) { for (const l of langs) await ensure(l); },
    isDownloaded: (l) => Native.isDownloaded(modelUrl(l)),
    deleteModels: () => Native.deleteModels(),
    languages: () => speechLanguages(),
    async dispose() { active?.cancel(); },
  };
}

function toBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += chars[(n >> 18) & 63] + chars[(n >> 12) & 63] + (i + 1 < bytes.length ? chars[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? chars[n & 63] : '=');
  }
  return out;
}

import { createTinyAsr, type StartParams, type TinyAsr } from '@mosinbalsing/tinyasr-core';

/** A new independent instance of the simple API (start, restart, stop, watch) for React Native. */
export function create(defaults: StartParams = {}): TinyAsr {
  return createTinyAsr(createRecognizer, defaults);
}

/** The ready-made instance: tinyasr.watch(fn), tinyasr.start(), tinyasr.restart(), tinyasr.stop(). */
export const tinyasr: TinyAsr = create();
export default tinyasr;
