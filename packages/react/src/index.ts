import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type DownloadProgress,
  type Recognizer,
  type RecognizerOptions,
  type StartParams,
  type TinyAsr,
  type TranscriptResult,
  createTinyAsr,
} from '@mosinbalsing/tinyasr-core';

export type SpeechStatus = 'idle' | 'loading' | 'ready' | 'recording' | 'transcribing' | 'error';

export interface UseSpeechToTextOptions extends StartParams {
  /**
   * Makes the recognizer: pass createRecognizer from @mosinbalsing/tinyasr. The hook has no platform code itself, so
   * the same component runs on web and React Native.
   */
  create: (options: RecognizerOptions) => Promise<Recognizer>;
}

/**
 * Live speech-to-text in a component, built on the same tinyasr.start / restart / stop / watch API.
 *
 *     const stt = useSpeechToText({ create: createRecognizer, language: 'en' });
 *     <button onClick={stt.recording ? stt.stop : stt.start}>{stt.recording ? 'Stop' : 'Record'}</button>
 *     <p>{stt.text}</p>
 */
export function useSpeechToText(options: UseSpeechToTextOptions) {
  const { create, ...params } = options;
  const [status, setStatus] = useState<SpeechStatus>('idle');
  const [text, setText] = useState('');
  const [partial, setPartial] = useState('');
  const [language, setLanguage] = useState<string | null>(null);
  const [download, setDownload] = useState<DownloadProgress | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const asrRef = useRef<TinyAsr | null>(null);

  const fail = useCallback((e: unknown) => {
    setError(e instanceof Error ? e : new Error(String(e)));
    setStatus('error');
  }, []);

  const withProgress = (): StartParams => ({
    ...paramsRef.current,
    onProgress: (p) => { setDownload(p); paramsRef.current.onProgress?.(p); },
    onError: (e) => { fail(e); paramsRef.current.onError?.(e); },
    onStop: (r) => { setStatus('ready'); paramsRef.current.onStop?.(r); },
  });

  const asr = useCallback(() => {
    if (!asrRef.current) {
      asrRef.current = createTinyAsr(create).watch((t, u) => {
        setText(t);
        setPartial(u.partial);
        setLanguage(u.language);
        if (u.done) setStatus('ready');
      });
    }
    return asrRef.current;
  }, [create]);

  const start = useCallback(async () => {
    setError(null);
    setStatus('loading'); // the model may download on the first start
    try {
      await asr().start(withProgress());
      setStatus('recording');
    } catch (e) { fail(e); }
  }, [asr, fail]);

  const restart = useCallback(async () => {
    setError(null);
    try {
      await asr().restart(withProgress());
      setStatus('recording');
    } catch (e) { fail(e); }
  }, [asr, fail]);

  const stop = useCallback(async (): Promise<TranscriptResult | null> => {
    try {
      const r = await asr().stop();
      setStatus('ready');
      return r;
    } catch (e) { fail(e); return null; }
  }, [asr, fail]);

  const transcribeFile = useCallback(async (input: unknown) => {
    setError(null);
    setStatus('transcribing');
    try {
      const r = await asr().transcribe(input);
      setStatus('ready');
      return r;
    } catch (e) { fail(e); return null; }
  }, [asr, fail]);

  const preload = useCallback(async () => {
    setStatus('loading');
    try { await asr().preload(withProgress()); setStatus('ready'); } catch (e) { fail(e); }
  }, [asr, fail]);

  useEffect(() => () => { void asrRef.current?.dispose(); asrRef.current = null; }, []);

  return {
    status,
    recording: status === 'recording',
    text,
    partial,
    language,
    download,
    error,
    start,
    restart,
    stop,
    transcribeFile,
    /** Loads the engine and downloads the models now, before the first recording. */
    preload,
  };
}
