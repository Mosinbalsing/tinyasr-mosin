import type {
  LanguageCode,
  Recognizer,
  RecognizerOptions,
  RecordingSession,
  StartOptions,
  TranscribeOptions,
  TranscriptResult,
  Word,
} from './types.js';
import { fileForLanguage, speechLanguages } from './catalog.js';

/** What a watcher gets each time the text changes. */
export interface TextUpdate {
  /** Everything heard so far: final words plus the words still changing. Same as the first argument. */
  text: string;
  /** Words that won't change any more. */
  final: string;
  /** Words that may still change. */
  partial: string;
  /** Final words with times in seconds. */
  words: Word[];
  language: LanguageCode | null;
  /** True once, after stop() or transcribe(), with the finished transcript. */
  done: boolean;
}

export type Watcher = (text: string, update: TextUpdate) => void;

/** Options of start() and restart(). All optional. Remembered for the next start() or restart(). */
export interface StartParams extends RecognizerOptions {
  /** Stop by itself after this many seconds. Default: no limit. */
  maxSeconds?: number;
  /** Stop by itself when the speaker finishes a sentence and pauses. Default: false. */
  stopOnPause?: boolean;
  /** Keep the text of the previous recording and add to it. Default: false (start with empty text). */
  append?: boolean;
  /** Called once when the recording stops, by stop() or by itself, with the finished transcript. */
  onStop?: (result: TranscriptResult) => void;
  /** Called on any error while recording. Default: logs it. */
  onError?: (error: Error) => void;
}

/** Options of watch(). All optional. */
export interface WatchParams {
  /** "all": every change, including words still changing (default). "final": only when words become final. */
  only?: 'all' | 'final';
  /** Call at most once per this many milliseconds (the last text always arrives). Default: 0, every change. */
  throttleMs?: number;
  /** Remove the watcher after it gets the finished transcript. Default: false. */
  once?: boolean;
}

/** Options of stop(). */
export interface StopParams {
  /** Throw away the recording instead of finishing it. Default: false. */
  discard?: boolean;
}

/** Options of preload(). */
export interface PreloadParams extends StartParams {
  /** Languages to download. Default: the language of the options, or all candidates with "auto". */
  languages?: LanguageCode[];
}

/**
 * The simple API: one object with start, restart, stop and watch.
 *
 *     import tinyasr from '@mosinbalsing/tinyasr';
 *
 *     tinyasr.watch((text) => console.log(text));
 *     await tinyasr.start({ language: 'en' });
 *     const { text } = await tinyasr.stop();
 */
export interface TinyAsr {
  /** Calls fn with the whole text every time it changes, and once more when it's finished. Chainable. */
  watch(fn: Watcher, params?: WatchParams): TinyAsr;
  /** Removes a watcher, or all of them with no argument. Chainable. */
  unwatch(fn?: Watcher): TinyAsr;
  /** Starts the microphone. The first call downloads the model (once; then it works offline). */
  start(params?: StartParams): Promise<TinyAsr>;
  /** Stops and returns the finished transcript. */
  stop(params?: StopParams): Promise<TranscriptResult>;
  /** Stops any recording, clears the text and starts again. New options are merged into the old ones. */
  restart(params?: StartParams): Promise<TinyAsr>;
  /** Transcribes a recorded file (Blob or File on web, file URI on React Native). More accurate than live. */
  transcribe(file: unknown, params?: TranscribeOptions): Promise<TranscriptResult>;
  /** Loads the engine and downloads the models now, before the first start(). */
  preload(params?: PreloadParams): Promise<TinyAsr>;
  /** Language codes that can be recognized. */
  languages(): LanguageCode[];
  /** The text so far. */
  readonly text: string;
  readonly isRecording: boolean;
  readonly language: LanguageCode | null;
  /** Frees the engine. start() loads it again. */
  dispose(): Promise<void>;
}

/** Thrown for a parameter that can't work, with a message that says which and why. */
export class TinyAsrOptionError extends TypeError {
  constructor(message: string) {
    super('tinyasr: ' + message);
    this.name = 'TinyAsrOptionError';
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const fail = (m: string): never => { throw new TinyAsrOptionError(m); };

function checkKeys(where: string, v: Record<string, unknown>, allowed: string[]) {
  for (const k of Object.keys(v)) if (!allowed.includes(k)) fail(`${where}: unknown option "${k}". Allowed: ${allowed.join(', ')}`);
}

function checkLanguage(where: string, code: unknown, allowAuto: boolean) {
  if (typeof code !== 'string' || !code.trim()) fail(`${where}: a language is a code like "en" or "hi"${allowAuto ? ', or "auto"' : ''}`);
  const c = code as string;
  if (c === 'auto') { if (!allowAuto) fail(`${where}: "auto" isn't a language here; list real codes like "en"`); return; }
  if (!fileForLanguage(c)) fail(`${where}: no model for "${c}". See tinyasr.languages() for the codes`);
}

function checkFn(where: string, v: unknown) {
  if (v !== undefined && typeof v !== 'function') fail(`${where} must be a function`);
}

const RECOGNIZER_KEYS = ['language', 'candidates', 'modelBaseUrl', 'beam', 'paragraphs', 'onProgress'];
const START_KEYS = [...RECOGNIZER_KEYS, 'maxSeconds', 'stopOnPause', 'append', 'onStop', 'onError'];

/** Checks start(), restart() and preload() options. Exported for tests. */
export function validateStartParams(where: string, p: unknown, extra: string[] = []): StartParams {
  if (p === undefined) return {};
  if (!isObj(p)) fail(`${where}() takes an options object, like { language: 'en' }`);
  const o = p as Record<string, unknown>;
  checkKeys(`${where}()`, o, [...START_KEYS, ...extra]);
  if (o.language !== undefined) checkLanguage(`${where}({ language })`, o.language, true);
  if (o.candidates !== undefined) {
    if (!Array.isArray(o.candidates) || !o.candidates.length) fail(`${where}({ candidates }) must be a list of languages, like ['en', 'hi']`);
    for (const c of o.candidates as unknown[]) checkLanguage(`${where}({ candidates })`, c, false);
  }
  if (o.language === 'auto' && (!Array.isArray(o.candidates) || o.candidates.length < 2))
    fail(`${where}({ language: 'auto' }) needs candidates with two or more languages to choose from, like { language: 'auto', candidates: ['en', 'hi'] }`);
  if (o.modelBaseUrl !== undefined && (typeof o.modelBaseUrl !== 'string' || !/^(https?:\/\/|\/|\.\/|\.\.\/|file:\/\/)/.test(o.modelBaseUrl)))
    fail(`${where}({ modelBaseUrl }) must be a URL like "https://cdn.example.com/models/" or a path like "/models/"`);
  if (o.beam !== undefined && (!Number.isInteger(o.beam) || (o.beam as number) < 0 || (o.beam as number) > 16))
    fail(`${where}({ beam }) must be a whole number from 0 to 16 (1: fastest, 0: TinyASR's default of 4)`);
  for (const k of ['paragraphs', 'stopOnPause', 'append'])
    if (o[k] !== undefined && typeof o[k] !== 'boolean') fail(`${where}({ ${k} }) must be true or false`);
  if (o.maxSeconds !== undefined && (typeof o.maxSeconds !== 'number' || !(o.maxSeconds > 0) || !Number.isFinite(o.maxSeconds)))
    fail(`${where}({ maxSeconds }) must be a number of seconds above 0`);
  for (const k of ['onProgress', 'onStop', 'onError']) checkFn(`${where}({ ${k} })`, o[k]);
  return o as StartParams;
}

function validateWatch(fn: unknown, p: unknown): WatchParams {
  if (typeof fn !== 'function') fail('watch() needs a function, like tinyasr.watch((text) => console.log(text))');
  if (p === undefined) return {};
  if (!isObj(p)) fail('watch(fn, options): options must be an object, like { only: "final" }');
  const o = p as Record<string, unknown>;
  checkKeys('watch()', o, ['only', 'throttleMs', 'once']);
  if (o.only !== undefined && o.only !== 'all' && o.only !== 'final') fail('watch({ only }) must be "all" or "final"');
  if (o.throttleMs !== undefined && (typeof o.throttleMs !== 'number' || !(o.throttleMs >= 0) || !Number.isFinite(o.throttleMs)))
    fail('watch({ throttleMs }) must be a number of milliseconds, 0 or more');
  if (o.once !== undefined && typeof o.once !== 'boolean') fail('watch({ once }) must be true or false');
  return o as WatchParams;
}

function validateTranscribe(p: unknown): TranscribeOptions {
  if (p === undefined) return {};
  if (!isObj(p)) fail('transcribe(file, options): options must be an object, like { language: "hi" }');
  const o = p as Record<string, unknown>;
  checkKeys('transcribe()', o, ['language', 'candidates', 'onProgress', 'onWords']);
  validateStartParams('transcribe', { language: o.language, candidates: o.candidates });
  checkFn('transcribe({ onProgress })', o.onProgress);
  checkFn('transcribe({ onWords })', o.onWords);
  return o as TranscribeOptions;
}

const RECOGNIZER_SAME = (a: RecognizerOptions, b: RecognizerOptions) =>
  a.language === b.language && a.modelBaseUrl === b.modelBaseUrl && a.beam === b.beam && a.paragraphs === b.paragraphs &&
  (a.candidates ?? []).join() === (b.candidates ?? []).join();

interface WatchEntry { fn: Watcher; p: WatchParams; last: number; timer?: ReturnType<typeof setTimeout>; lastFinal?: string }

/**
 * Builds the simple API on top of a platform's createRecognizer (web or React Native). Each call makes an independent
 * instance; the packages also export a ready-made default one.
 */
export function createTinyAsr(
  create: (options: RecognizerOptions) => Promise<Recognizer>,
  defaults: StartParams = {},
): TinyAsr {
  validateStartParams('create', defaults);
  const watchers = new Map<Watcher, WatchEntry>();
  let params: StartParams = { ...defaults };
  let recognizer: Promise<Recognizer> | null = null;
  let recognizerOptions: RecognizerOptions | null = null;
  let session: RecordingSession | null = null;
  let starting: Promise<unknown> | null = null;
  let stopping: Promise<TranscriptResult> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let text = '', final = '', partial = '', prefix = '';
  let words: Word[] = [];
  let language: LanguageCode | null = null;

  const call = (e: WatchEntry, u: TextUpdate) => {
    e.last = Date.now();
    try { e.fn(u.text, u); } catch (err) { console.error('tinyasr watcher:', err); }
    if (u.done && e.p.once) watchers.delete(e.fn);
  };

  const emit = (done: boolean) => {
    const u: TextUpdate = { text, final, partial, words, language, done };
    for (const e of [...watchers.values()]) {
      if (e.p.only === 'final' && !done && e.lastFinal === final) continue;
      e.lastFinal = final;
      clearTimeout(e.timer);
      const wait = done ? 0 : (e.p.throttleMs ?? 0) - (Date.now() - e.last);
      if (wait <= 0) call(e, u);
      else e.timer = setTimeout(() => call(e, { ...u, text, final, partial, words }), wait);
    }
  };

  const recognizerPart = (p: StartParams): RecognizerOptions => {
    const o: RecognizerOptions = {};
    for (const k of RECOGNIZER_KEYS) if ((p as Record<string, unknown>)[k] !== undefined) (o as Record<string, unknown>)[k] = (p as Record<string, unknown>)[k];
    return o;
  };

  const getRecognizer = async (p: StartParams) => {
    const o = recognizerPart(p);
    if (recognizer && recognizerOptions && !RECOGNIZER_SAME(recognizerOptions, o)) {
      const old = recognizer;
      recognizer = null;
      await old.then((r) => r.dispose(), () => {});
    }
    if (!recognizer) {
      recognizerOptions = o;
      recognizer = create(o);
      recognizer.catch(() => { recognizer = null; });
    }
    return recognizer;
  };

  const join = (a: string, b: string) => (a && b ? a + ' ' + b : a || b);
  const onError = (e: unknown) => {
    const err = e instanceof Error ? e : new Error(String(e));
    if (params.onError) params.onError(err); else console.error(err);
  };

  const api: TinyAsr = {
    watch(fn, p) {
      watchers.set(fn, { fn, p: validateWatch(fn, p), last: 0 });
      return api;
    },
    unwatch(fn) {
      if (fn) { clearTimeout(watchers.get(fn)?.timer); watchers.delete(fn); }
      else { for (const e of watchers.values()) clearTimeout(e.timer); watchers.clear(); }
      return api;
    },

    async start(p) {
      if (p !== undefined) params = { ...params, ...validateStartParams('start', p) };
      if (session || starting) return api; // already recording
      prefix = params.append ? text : '';
      language = null;
      text = final = prefix; partial = '';
      if (!params.append) words = [];
      const callbacks: StartOptions = {
        // the recognizer calls onFinal, then onPartial, then onText for each batch of events
        onFinal: (w) => { words = [...words, ...w]; },
        onPartial: (pt) => { partial = pt; },
        onText: (t) => {
          const f = partial && t.endsWith(partial) ? t.slice(0, t.length - partial.length).trimEnd() : t;
          text = join(prefix, t);
          final = join(prefix, f);
          emit(false);
        },
        onLanguage: (l) => { language = l; },
        onEndOfTurn: (pr) => { if (params.stopOnPause && pr > 0.5) void api.stop().catch(onError); },
        onError,
      };
      const run = getRecognizer(params).then((r) => r.start(callbacks));
      starting = run;
      try {
        session = await run;
        language = language ?? session.language; // onLanguage, when the recognizer sent it, is the one in use
      } finally {
        starting = null;
      }
      if (params.maxSeconds) timer = setTimeout(() => { void api.stop().catch(onError); }, params.maxSeconds * 1000);
      return api;
    },

    async stop(p) {
      if (p !== undefined) {
        if (!isObj(p)) fail('stop() takes an options object, like { discard: true }');
        checkKeys('stop()', p as Record<string, unknown>, ['discard']);
        if ((p as StopParams).discard !== undefined && typeof (p as StopParams).discard !== 'boolean') fail('stop({ discard }) must be true or false');
      }
      if (stopping) return stopping;
      if (starting) await starting.catch(() => {});
      clearTimeout(timer);
      const s = session;
      session = null;
      if (!s) return { text, words, language: language ?? '' };
      if (p?.discard) {
        s.cancel();
        text = final = prefix; partial = '';
        emit(true);
        return { text, words, language: language ?? '' };
      }
      stopping = s.stop().then((r) => {
        text = final = join(prefix, r.text); partial = '';
        words = params.append ? [...words.slice(0, words.length - r.words.length), ...r.words] : r.words;
        language = r.language;
        const result = { text, words, language: r.language };
        emit(true);
        params.onStop?.(result);
        return result;
      });
      try { return await stopping; } finally { stopping = null; }
    },

    async restart(p) {
      if (p !== undefined) params = { ...params, ...validateStartParams('restart', p) };
      if (session || starting) await api.stop();
      text = final = partial = ''; words = [];
      return api.start({ append: false });
    },

    async transcribe(file, p) {
      if (file === undefined || file === null) fail('transcribe() needs a file: a File or Blob on web, a file URI on React Native');
      const o = validateTranscribe(p);
      const r = await (await getRecognizer(params)).transcribeFile(file, o);
      text = final = r.text; partial = ''; words = r.words; language = r.language;
      emit(true);
      return r;
    },

    async preload(p) {
      const o = p === undefined ? {} : (validateStartParams('preload', p, ['languages']) as PreloadParams);
      if (o.languages !== undefined) {
        if (!Array.isArray(o.languages) || !o.languages.length) fail("preload({ languages }) must be a list of languages, like ['en', 'hi']");
        for (const l of o.languages) checkLanguage('preload({ languages })', l, false);
      }
      const { languages: langs, ...rest } = o;
      params = { ...params, ...rest };
      const r = await getRecognizer(params);
      const l = params.language ?? 'en';
      await r.download(langs ?? (l === 'auto' ? params.candidates ?? ['en'] : [l]));
      return api;
    },

    languages: () => speechLanguages(),

    get text() { return text; },
    get isRecording() { return !!session; },
    get language() { return language; },

    async dispose() {
      clearTimeout(timer);
      session?.cancel(); session = null;
      const r = recognizer; recognizer = null;
      await r?.then((x) => x.dispose(), () => {});
    },
  };
  return api;
}
