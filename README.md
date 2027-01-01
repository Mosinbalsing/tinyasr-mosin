# tinyasr-mosin

Offline speech-to-text for web apps and React Native apps, with the same few lines on both. It runs on the device: no server, no API key, and after the first model download it works without internet.

It is built on [TinyASR](https://github.com/dkaraush/tinyasr), Telegram's open-source speech recognizer (Apache 2.0, 75 languages, about 30 to 38 MiB per language model). **This is an unofficial package, not made or endorsed by Telegram.**

```ts
import { createRecognizer } from '@mosinbalsing/tinyasr';

const asr = await createRecognizer({ language: 'en' });   // or 'hi', or 'auto'
const recording = await asr.start({ onText: (text) => console.log(text) });
// ... the user speaks ...
const { text } = await recording.stop();
```

## Status

| Part | State |
|---|---|
| Web: `@mosinbalsing/tinyasr-web` (WebAssembly, Web Worker, microphone, file transcription, auto-detect) | Working. Tested in Node: an English test clip transcribes correctly through the engine and through the worker, and auto-detect picks English over Hindi. Not yet tried in a real browser. |
| React hook: `useSpeechToText` | Written, type-checks, used by the demo. |
| React demo: `examples/web-react` | Builds with Vite. |
| React Native / Expo: `@mosinbalsing/tinyasr-react-native` | Android code written (JNI bridge, Kotlin module, microphone, file decoding), not built or run yet. iOS not written yet. |
| npm | Not published yet. See [Publishing to npm](#publishing-to-npm). |

Text-to-speech is not part of this: TinyASR only turns speech into text. A separate text-to-speech package (for example with [Piper](https://github.com/rhasspy/piper)) could be added later.

## Run the demo

You need [Node.js](https://nodejs.org) 20 or newer and [pnpm](https://pnpm.io) 9 (`npm install -g pnpm`).

```bash
git clone https://github.com/Mosinbalsing/tinyasr-mosin.git
cd tinyasr-mosin
pnpm install
pnpm build          # builds the packages
pnpm dev            # starts the React demo at http://localhost:5173
```

Open the page, pick English or Hindi, press **Record** and speak, or choose an audio file. The first time, the browser downloads the model (about 35 MiB for one language plus 2 MiB for voice detection, and 4 MiB more for auto-detect). It is cached, so later visits start fast and work offline. The microphone needs `localhost` or `https`.

The WebAssembly files are already built and checked in (`packages/web/wasm/`), so you don't need Rust to run the demo.

### If the model download fails

The demo downloads models from Hugging Face by default. If your browser blocks that (a CORS error in the console), serve the models yourself:

```bash
bash scripts/download-models.sh                 # into examples/web-react/public/models
VITE_MODEL_BASE_URL=/models/ pnpm dev
```

## Use it in your web app

```bash
npm install @mosinbalsing/tinyasr
```

### Plain JavaScript or TypeScript

```ts
import { createRecognizer } from '@mosinbalsing/tinyasr';

const asr = await createRecognizer({
  language: 'en',                              // 'hi', 'en', ... or 'auto'
  onProgress: (p) => console.log(p.file, p.fraction),   // model download, first time only
});

// Live microphone
const recording = await asr.start({
  onText: (text) => (output.textContent = text),   // final words plus the words still changing
  onFinal: (words) => {},                          // [{ text, start, end }] in seconds
  onEndOfTurn: (p) => {},                          // a pause; p > 0.5: the sentence ended
});
const result = await recording.stop();             // { text, words, language }

// A recorded file (any format the browser can play)
const file = await asr.transcribeFile(input.files[0]);

await asr.dispose();
```

### React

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

The hook gives `status`, `recording`, `text`, `partial`, `language`, `download`, `error`, `start()`, `stop()`, `transcribeFile(file)` and `preload()`.

### Bundler notes

- **Vite:** add `optimizeDeps: { exclude: ['@mosinbalsing/tinyasr', '@mosinbalsing/tinyasr-web'] }` and `worker: { format: 'es' }` to `vite.config.ts`, as in `examples/web-react/vite.config.ts`. Vite's pre-bundling otherwise breaks the worker and `.wasm` paths.
- **webpack 5 and Next.js** understand `new URL('./file', import.meta.url)`, which the package uses for its worker and `.wasm`. Use it in client components only.
- **CDN:** pass `wasmBaseUrl` to load `tinyasr.wasm` and `tinyasr-relaxed.wasm` from your own host.
- Recognition runs in a Web Worker, so the page stays responsive. This build uses one thread. TinyASR also has a multi-threaded WebAssembly build that needs nightly Rust and a cross-origin isolated page (COOP and COEP headers); it's on the roadmap.

## Use it in React Native and Expo

> Work in progress. The Android code is written but not built or tested yet, and iOS is not written yet.

React Native's JavaScript engine (Hermes) has no WebAssembly, so on phones the package calls TinyASR compiled natively, through a Turbo Module. It needs the New Architecture. It works in Expo development builds and EAS Build, not in Expo Go.

```bash
npm install @mosinbalsing/tinyasr @mosinbalsing/tinyasr-react-native
```

With Expo, add the config plugin to `app.json`, then run `npx expo prebuild`:

```json
{ "expo": { "plugins": ["@mosinbalsing/tinyasr-react-native"] } }
```

The code is the same as on web: `import { createRecognizer } from '@mosinbalsing/tinyasr'` picks the native version on React Native. On Android, ask for the microphone first with `PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)`. `transcribeFile` takes a `file://` URI on phones. See `examples/expo-app/App.tsx`.

Models are saved in the app's files folder, not its cache folder, so the system doesn't delete them.

## Languages and models

TinyASR recognizes **one language per recording**. You can:

- pass the language: `language: 'hi'`, or
- let it detect: `language: 'auto', candidates: ['hi', 'en']`. TinyASR's language detector (tinylid) picks among the candidates. Give only the languages the speaker is likely to use, most likely first: fewer candidates mean fewer mistakes. While recording live, it starts in the first candidate and switches when it is sure, re-reading the audio so far in the new language.

Hindi, Marathi and Urdu share one model (`hi-mr-ur`, 30 MiB). English is in `en-ru-uk` (32 MiB) and several others. `asr.languages()` lists every code. Whether one model handles Hindi and English mixed in one sentence (Hinglish) is still to be tested.

### Where the models come from

By default, models download from Telegram's [Hugging Face repo](https://huggingface.co/TelegramMessenger/TinyASR), so there's nothing to upload. Before you have many users, host them yourself (for example on Cloudflare R2 or any CDN) so you don't depend on someone else's repo:

```bash
bash scripts/download-models.sh ./models silero_vad.onnx.gz tinylid.bin.gz en-ru-uk.tzf.gz hi-mr-ur.tzf.gz
# upload ./models to your CDN, then:
createRecognizer({ modelBaseUrl: 'https://cdn.example.com/tinyasr/' })
```

The list of model files is a snapshot of TinyASR's `models.json` in `packages/core/src/catalog-data.ts`, resolved with TinyASR's version rule (library version 10).

## API

| Call | What it does |
|---|---|
| `createRecognizer(options)` | Loads the engine. Options: `language`, `candidates`, `modelBaseUrl`, `beam` (1 fastest; 0 is TinyASR's default of 4, more accurate), `paragraphs` (split long text into paragraphs), `onProgress`; on web also `wasmBaseUrl`, `mic: { raw, deviceId }`. |
| `asr.start(callbacks)` | Starts the microphone. Callbacks: `onText`, `onPartial`, `onFinal`, `onEndOfTurn`, `onLanguage`. |
| `recording.stop()` | Stops and returns `{ text, words, language }`. `recording.cancel()` stops without waiting. |
| `asr.transcribeFile(file, options)` | A whole recording. More accurate than live. |
| `asr.transcribePcm(float32, options)` | Audio you captured yourself: 16 kHz, mono, float in [-1, 1]. |
| `asr.download(['hi', 'en'])` | Downloads models ahead of time, for example on Wi-Fi. |
| `asr.isDownloaded('hi')`, `asr.deleteModels()` | Check and clear the model cache. |
| `asr.dispose()` | Frees memory (a loaded model takes about 120 MiB of RAM). |

## Repository layout

```
packages/core/            @mosinbalsing/tinyasr-core: types, model catalog, downloads, transcript logic
packages/web/             @mosinbalsing/tinyasr-web: WebAssembly engine, worker, microphone, files
packages/react/           @mosinbalsing/tinyasr-react: the useSpeechToText hook
packages/react-native/    @mosinbalsing/tinyasr-react-native: Android (JNI + Kotlin), iOS (to do), Expo plugin
packages/tinyasr/         @mosinbalsing/tinyasr: one import that picks web or native
examples/web-react/       React + Vite demo
examples/expo-app/        Expo demo (not run yet)
scripts/                  build WebAssembly, Android and iOS libraries; download models
test/                     Node tests with a real audio clip
```

## Tests

The tests transcribe `test/fixtures/hello-en.wav` (synthesized speech: "Hello world. This is an offline speech recognition test for my new package.") with the real models.

```bash
pnpm test:models      # downloads the models into test/fixtures/models (once)
pnpm build
pnpm test
```

## Build from source

Everything builds from one pinned TinyASR commit, set in `scripts/upstream.sh` (`caecfc0`, after the move to Apache 2.0 in `ded454f`). Don't use the `tinyasr` 0.1.0 crate on crates.io: it is still GPL-3.0 with an older API.

- **WebAssembly:** install [Rust](https://rustup.rs), then `rustup target add wasm32-unknown-unknown` and `pnpm build:wasm`.
- **Android:** install the Android NDK, set `ANDROID_NDK_HOME`, run `rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android`, then `bash scripts/build-android.sh`.
- **iOS (macOS with Xcode):** `rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios`, then `bash scripts/build-ios.sh`.

TinyASR's C API changed in December 2026, so test after moving the pinned commit.

## Publishing to npm

Nothing is published yet. The `@mosinbalsing` scope is your npm username, so it is already yours. When you're ready:

```bash
npm login                          # as mosinbalsing
pnpm build
cd packages/core && pnpm publish --access public && cd ../..
cd packages/web && pnpm publish --access public && cd ../..
cd packages/react && pnpm publish --access public && cd ../..
cd packages/tinyasr && pnpm publish --access public && cd ../..
```

Use `pnpm publish`, not `npm publish`: it turns the `workspace:*` versions into real ones. Publish the React Native package only once it is built and tested. Start with `0.x` versions, because TinyASR's API is still changing. Before making this repo public, check that nothing private is in its history.

## Roadmap

1. Try the web demo in Chrome, Firefox and Safari; record Hindi and Hinglish test clips.
2. Multi-threaded WebAssembly build for faster recognition on pages with COOP and COEP headers.
3. Build and test Android; live auto-detect on native.
4. iOS module (AVAudioEngine microphone, XCFramework).
5. Checksums for downloaded models; publish `0.1.0`.
6. Maybe later: a text-to-speech add-on with Piper.

## License and credits

This repo is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE).

- [TinyASR](https://github.com/dkaraush/tinyasr) by Telegram, Apache 2.0. The files in `packages/web/wasm/` are compiled from it unmodified; its license is in `packages/web/wasm/LICENSE-tinyasr`.
- [TinyASR models](https://huggingface.co/TelegramMessenger/TinyASR), Apache 2.0, downloaded at run time, not included.
- The models were trained primarily on [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) (ESPnet, CC BY 3.0).
- Voice activity detection: [Silero VAD](https://github.com/snakers4/silero-vad), MIT.
