import { useState } from 'react';
import { createRecognizer } from '@mosinbalsing/tinyasr';
import { useSpeechToText } from '@mosinbalsing/tinyasr/react';

// Set VITE_MODEL_BASE_URL to serve the models yourself (see scripts/download-models.sh); default: Hugging Face.
const modelBaseUrl = import.meta.env.VITE_MODEL_BASE_URL || undefined;

const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
  { value: 'auto', label: 'Auto-detect (English or Hindi)' },
];

function Recorder({ language }: { language: string }) {
  const stt = useSpeechToText({
    create: createRecognizer,
    language,
    candidates: language === 'auto' ? ['en', 'hi'] : undefined,
    modelBaseUrl,
  });
  const dl = stt.download && stt.download.fraction < 1 ? stt.download : null;

  return (
    <>
      <div className="row">
        <button className={stt.recording ? 'rec on' : 'rec'} onClick={stt.recording ? stt.stop : stt.start} disabled={stt.status === 'loading' || stt.status === 'transcribing'}>
          {stt.recording ? '■ Stop' : '● Record'}
        </button>
        <button onClick={stt.restart} disabled={!stt.recording}>
          ↺ Restart
        </button>
        <label className="file">
          Transcribe a file
          <input type="file" accept="audio/*,video/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void stt.transcribeFile(f); e.target.value = ''; }} />
        </label>
        <span className="status">
          {stt.status}
          {stt.language ? ` · ${stt.language}` : ''}
        </span>
      </div>
      {dl && (
        <p className="download">
          Downloading {dl.file}: {Number.isNaN(dl.fraction) ? `${(dl.loaded / 1048576).toFixed(1)} MiB` : `${Math.round(dl.fraction * 100)}%`} (only the first time)
        </p>
      )}
      {stt.error && <p className="error">{stt.error.message}</p>}
      <p className="text">{stt.text || <span className="muted">Your words show up here.</span>}</p>
    </>
  );
}

export function App() {
  const [language, setLanguage] = useState('en');
  return (
    <main>
      <h1>Offline speech-to-text</h1>
      <p className="muted">
        Runs in your browser with WebAssembly. The model (about 30 to 38 MiB) downloads once, then it works offline.
      </p>
      <select value={language} onChange={(e) => setLanguage(e.target.value)}>
        {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
      </select>
      {/* a new recognizer when the language changes */}
      <Recorder key={language} language={language} />
      <footer className="muted">
        Built on <a href="https://github.com/dkaraush/tinyasr">TinyASR</a> by Telegram (Apache 2.0). Unofficial.
      </footer>
    </main>
  );
}
