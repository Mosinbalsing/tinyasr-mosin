# @mosinbalsing/tinyasr

Offline speech-to-text for web apps, with four simple functions: `start`, `restart`, `stop` and `watch`. It runs in the browser with WebAssembly: no server and no API key, and it works offline after the first model download (about 35 MiB).

**React Native support is coming later.** This version is for web only.

```bash
npm install @mosinbalsing/tinyasr
```

```ts
import tinyasr from '@mosinbalsing/tinyasr';

tinyasr.watch((text) => console.log(text));   // the text, every time it changes
await tinyasr.start({ language: 'en' });      // starts the microphone
const { text } = await tinyasr.stop();        // the finished transcript
```

The microphone needs `localhost` or `https`.

## React

```tsx
import { createRecognizer } from '@mosinbalsing/tinyasr';
import { useSpeechToText } from '@mosinbalsing/tinyasr/react';

function Dictation() {
  const stt = useSpeechToText({ create: createRecognizer, language: 'en' });
  return (
    <>
      <button onClick={stt.recording ? stt.stop : stt.start}>{stt.recording ? 'Stop' : 'Record'}</button>
      <p>{stt.text}</p>
    </>
  );
}
```

## Vite

Add this to `vite.config.ts`, or Vite's pre-bundling breaks the worker and `.wasm` paths:

```ts
optimizeDeps: { exclude: ['@mosinbalsing/tinyasr', '@mosinbalsing/tinyasr-web'] },
worker: { format: 'es' },
```

All options, languages and other bundlers are in the [full documentation](https://github.com/Mosinbalsing/tinyasr-mosin#readme).

Unofficial: built on Telegram's [TinyASR](https://github.com/dkaraush/tinyasr), not made or endorsed by Telegram. Apache 2.0.
