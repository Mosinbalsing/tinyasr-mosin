import { useCallback, useEffect, useRef, useState } from 'react';
import type { DownloadProgress, Recognizer, RecognizerOptions, RecordingSession, TranscriptResult } from '@mosinbalsing/tinyasr-core';

export type SpeechStatus = 'idle' | 'loading' | 'ready' | 'recording' | 'transcribing' | 'error';

export interface UseSpeechToTextOptions extends RecognizerOptions {
  /**
   * Makes the recognizer: pass createRecognizer from @mosinbalsing/tinyasr (or from -web / -react-native). The hook takes
   * no platform code itself, so the same component runs on web and React Native.
   */
  create: (options: RecognizerOptions) => Promise<Recognizer>;
}

/**
 * Live speech-to-text in a component.
 *
 *     const stt = useSpeechToText({ create: createRecognizer, language: 'en' });
 *     <button onClick={stt.recording ? stt.stop : stt.start}>{stt.recording ? 'Stop' : 'Record'}</button>
 *     <p>{stt.text}</p>
 */
export function useSpeechToText(options: UseSpeechToTextOptions) {
  const { create, ...recognizerOptions } = options;
  const [status, setStatus] = useState<SpeechStatus>('idle');
  const [text, setText] = useState('');
  const [partial, setPartial] = useState('');
  const [language, setLanguage] = useState<string | null>(null);
  const [download, setDownload] = useState<DownloadProgress | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const asr = useRef<Promise<Recognizer> | null>(null);
  const session = useRef<RecordingSession | null>(null);
  const optsRef = useRef(recognizerOptions);
  optsRef.current = recognizerOptions;

  const getRecognizer = useCallback(() => {
    if (!asr.current) {
      setStatus('loading');
      asr.current = create({ ...optsRef.current, onProgress: (p) => { setDownload(p); optsRef.current.onProgress?.(p); } });
      asr.current.then(() => setStatus((s) => (s === 'loading' ? 'ready' : s)), (e) => { asr.current = null; fail(e); });
    }
    return asr.current;
  }, [create]);

  const fail = (e: unknown) => {
    const err = e instanceof Error ? e : new Error(String(e));
    setError(err);
    setStatus('error');
  };

  const start = useCallback(async () => {
    if (session.current) return;
    setError(null);
    setText('');
    setPartial('');
    try {
      const r = await getRecognizer();
      setStatus('loading'); // the model may still download on the first start
      session.current = await r.start({
        onText: setText,
        onPartial: setPartial,
        onLanguage: setLanguage,
        onError: fail,
      });
      setStatus('recording');
    } catch (e) {
      session.current = null;
      fail(e);
    }
  }, [getRecognizer]);

  const stop = useCallback(async (): Promise<TranscriptResult | null> => {
    const s = session.current;
    if (!s) return null;
    session.current = null;
    try {
      const r = await s.stop();
      setText(r.text);
      setPartial('');
      setStatus('ready');
      return r;
    } catch (e) {
      fail(e);
      return null;
    }
  }, []);

  const transcribeFile = useCallback(async (input: unknown) => {
    setError(null);
    try {
      const r = await getRecognizer();
      setStatus('transcribing');
      setText('');
      const res = await r.transcribeFile(input, { onWords: () => {} });
      setText(res.text);
      setLanguage(res.language);
      setStatus('ready');
      return res;
    } catch (e) {
      fail(e);
      return null;
    }
  }, [getRecognizer]);

  useEffect(() => () => {
    session.current?.cancel();
    void asr.current?.then((r) => r.dispose());
    asr.current = null;
  }, []);

  return {
    status,
    recording: status === 'recording',
    text,
    partial,
    language,
    download,
    error,
    start,
    stop,
    transcribeFile,
    /** Loads the recognizer and downloads the models now, before the first recording. */
    preload: () => getRecognizer().then((r) => r.download(optsRef.current.candidates ?? [optsRef.current.language === 'auto' ? 'en' : optsRef.current.language ?? 'en'])),
  };
}
