# tinyasr-mosin

Offline speech-to-text for web apps, with four simple functions: `start`, `restart`, `stop` and `watch`. React Native support is coming later.

```ts
import tinyasr from '@mosinbalsing/tinyasr';

tinyasr.watch((text) => console.log(text));   // the text, every time it changes
await tinyasr.start({ language: 'en' });      // starts the microphone
const { text } = await tinyasr.stop();        // the finished transcript
```

It runs on the user's device: no server, no API key, no cost per minute, and after the first model download it works without internet. It is built on [TinyASR](https://github.com/dkaraush/tinyasr), Telegram's open-source speech recognizer (Apache 2.0, 75 languages, about 30 to 38 MiB per language model).

**This is an unofficial project, not made or endorsed by Telegram.** The web packages are on npm; the React Native package is not published yet.

## Contents

- [What this project is for](#what-this-project-is-for)
- [What works today](#what-works-today)
- [Quick start](#quick-start)
- [The simple API and its options](#the-simple-api-and-its-options)
- [React](#react)
- [React Native and Expo](#react-native-and-expo)
- [Languages and models](#languages-and-models)
- [How the pieces fit together](#how-the-pieces-fit-together)
- [Lower-level API](#lower-level-api)
- [Run this repo](#run-this-repo)
- [Build from source](#build-from-source)
- [Publishing to npm](#publishing-to-npm)
- [Roadmap](#roadmap)
- [License and credits](#license-and-credits)

## What this project is for

Adding speech-to-text to an app usually means sending audio to a cloud service. That costs money per minute, needs internet, and sends the user's voice to someone else's server.

TinyASR is small enough to run on the device instead, in a browser tab or on a phone. But using it directly means compiling Rust, moving audio buffers in and out of WebAssembly or native code, resampling the microphone to 16 kHz, downloading and caching models, and detecting the language.

This project does all of that, so a developer installs one package and calls `start`, `stop` and `watch`. The same code is meant to work in web apps (React or plain JavaScript) and in React Native and Expo apps.

Text-to-speech is not part of it: TinyASR only turns speech into text. A separate text-to-speech add-on (for example with [Piper](https://github.com/rhasspy/piper)) could come later.

## What works today

| Part | State |
|---|---|
| **Web** (`@mosinbalsing/tinyasr-web`): WebAssembly engine in a Web Worker, microphone, file transcription, language auto-detect, model download and cache | **Works.** Tested in Node: an English test clip transcribes correctly, from a file and in live mode, and auto-detect picks English over Hindi and switches to it mid-recording. Not yet tried in a real browser. |
| **Simple API** (`tinyasr.start / restart / stop / watch`) with checked options | **Works.** Tested with a stand-in recognizer: every function, every option, and clear errors for wrong options. |
| **React hook** (`useSpeechToText`) | Written on top of the simple API, type-checks, used by the demo. |
| **React demo** (`examples/web-react`) | Builds with Vite. |
| **Android** (`@mosinbalsing/tinyasr-react-native`): JNI bridge, Kotlin module, microphone, file decoding, Expo config plugin | **Written, not built or run yet.** |
| **iOS** | **Not written yet.** The plan is in `packages/react-native/ios/TinyAsr.mm`. |
| **npm** | `@mosinbalsing/tinyasr`, `-core`, `-web` and `-react` are published at `0.1.0`. `-react-native` is coming later. |

## Quick start

### In this repo (to try it)

You need [Node.js](https://nodejs.org) 20 or newer and [pnpm](https://pnpm.io) 9 (`npm install -g pnpm`).

```bash
git clone https://github.com/Mosinbalsing/tinyasr-mosin.git
cd tinyasr-mosin
pnpm install
pnpm build
pnpm dev            # the React demo at http://localhost:5173
```

Pick English or Hindi, press **Record** and speak, or choose an audio file. The first time, the browser downloads the model (about 35 MiB for one language, 2 MiB for voice detection, and 4 MiB more for auto-detect). It's cached, so later visits start fast and work offline. The microphone needs `localhost` or `https`. You don't need Rust: the WebAssembly files are already built in `packages/web/wasm/`.

If the model download fails with a CORS error in the browser console, serve the models yourself:

```bash
bash scripts/download-models.sh                 # into examples/web-react/public/models
VITE_MODEL_BASE_URL=/models/ pnpm dev
```

### In your app

```bash
npm install @mosinbalsing/tinyasr
```

```ts
import tinyasr from '@mosinbalsing/tinyasr';

// chainable: watch returns tinyasr, start resolves to it
await tinyasr
  .watch((text) => (output.textContent = text))
  .start({ language: 'hi' });

// later
await tinyasr.restart();                 // clear the text and listen again
const result = await tinyasr.stop();     // { text, words, language }
```

## The simple API and its options

`tinyasr` is a ready-made instance. For several independent recorders, `import { create } from '@mosinbalsing/tinyasr'` and call `create(options)`; each gets its own text and watchers, and `options` become its defaults.

Every option is optional. Wrong ones throw a `TinyAsrOptionError` that says which option and what it expects, for example `tinyasr: start({ beam }) must be a whole number from 0 to 16`. A misspelled option name is an error too, so typos don't go unnoticed.

### `tinyasr.start(options?)`

Starts the microphone and live transcription. The first call loads the engine and downloads the model; later calls start at once. Calling `start` while recording does nothing. Options are remembered for the next `start` and `restart`.

| Option | Type | Default | What it does |
|---|---|---|---|
| `language` | string | `'en'` | The language to recognize, like `'en'` or `'hi'`, or `'auto'` to detect it. `tinyasr.languages()` lists the codes. |
| `candidates` | string[] | none | With `'auto'`: the two or more languages the speaker may use, most likely first, like `['hi', 'en']`. Required with `'auto'`. |
| `modelBaseUrl` | string | Telegram's Hugging Face repo | Where the model files are, for your own CDN: `'https://cdn.example.com/tinyasr/'` or `'/models/'`. |
| `beam` | number, 0 to 16 | `1` on web, `0` on React Native | Accuracy against speed of the final pass. 1 is fastest; 0 means TinyASR's default of 4, a bit more accurate. |
| `paragraphs` | boolean | `false` | Split long text into paragraphs (downloads a 0.7 MiB model). |
| `maxSeconds` | number | no limit | Stop by itself after this many seconds. |
| `stopOnPause` | boolean | `false` | Stop by itself when the speaker finishes a sentence and pauses. Good for voice commands. |
| `append` | boolean | `false` | Keep the text of the previous recording and add to it, instead of starting empty. |
| `onProgress` | `(p) => void` | none | Model download progress: `{ file, loaded, total, fraction }`. |
| `onStop` | `(result) => void` | none | Called once when the recording stops, by `stop()` or by itself. |
| `onError` | `(error) => void` | logs it | Errors while recording. |

### `tinyasr.watch(callback, options?)`

Calls `callback(text, update)` every time the text changes, and once more with the finished text when the recording stops. You can add several watchers. Returns `tinyasr`, so calls chain.

`text` is everything heard so far. `update` has `{ text, final, partial, words, language, done }`: `final` is the words that won't change any more, `partial` the words that still may, `words` the final words with times in seconds, and `done` is true on the last call.

| Option | Type | Default | What it does |
|---|---|---|---|
| `only` | `'all'` or `'final'` | `'all'` | `'final'`: call only when words become final, not for words that may still change. |
| `throttleMs` | number | `0` | Call at most once per this many milliseconds. The finished text always arrives. |
| `once` | boolean | `false` | Remove the watcher after the finished text. |

`tinyasr.unwatch(callback)` removes one watcher; `tinyasr.unwatch()` removes all.

### `tinyasr.stop(options?)`

Stops the microphone, finishes the last words and resolves to `{ text, words, language }`. Calling it when nothing is recording returns the last text.

| Option | Type | Default | What it does |
|---|---|---|---|
| `discard` | boolean | `false` | Throw the recording away instead of finishing it. |

### `tinyasr.restart(options?)`

Stops any recording, clears the text and starts again. It takes the same options as `start`, merged into the current ones, so `tinyasr.restart({ language: 'hi' })` switches language.

### `tinyasr.transcribe(file, options?)`

Transcribes a recorded file: a `File` or `Blob` on web (any format the browser can play), a `file://` URI on React Native (coming later). It is more accurate than live mode. Watchers get the result with `done: true`.

| Option | Type | Default | What it does |
|---|---|---|---|
| `language` | string | the one from `start` | As for `start`. |
| `candidates` | string[] | the ones from `start` | As for `start`. With `'auto'`, detection listens to the first minute. |
| `onProgress` | `(fraction) => void` | none | 0 to 1 while the file is transcribed. |
| `onWords` | `(words) => void` | none | Words as soon as each piece is ready. |

### `tinyasr.preload(options?)`

Loads the engine and downloads the models now, for example on Wi-Fi or while a screen opens, so the first `start` is instant. It takes the options of `start`, plus:

| Option | Type | Default | What it does |
|---|---|---|---|
| `languages` | string[] | the `language`, or all `candidates` with `'auto'` | Which language models to download. |

### Other members

| Member | What it is |
|---|---|
| `tinyasr.text` | The text so far. |
| `tinyasr.isRecording` | `true` while the microphone is on. |
| `tinyasr.language` | The language in use, once known. |
| `tinyasr.languages()` | Every language code that can be recognized. |
| `tinyasr.dispose()` | Frees the engine and its memory (about 120 MiB while a model is loaded). `start` loads it again. |

## React

```tsx
import { createRecognizer } from '@mosinbalsing/tinyasr';
import { useSpeechToText } from '@mosinbalsing/tinyasr/react';

function Dictation() {
  const stt = useSpeechToText({ create: createRecognizer, language: 'en' });
  return (
    <>
      <button onClick={stt.recording ? stt.stop : stt.start}>{stt.recording ? 'Stop' : 'Record'}</button>
      <button onClick={stt.restart}>Restart</button>
      <p>{stt.text}</p>
    </>
  );
}
```

The hook is built on the simple API and takes all the options of `start`. It returns `status` (`'idle'`, `'loading'`, `'ready'`, `'recording'`, `'transcribing'` or `'error'`), `recording`, `text`, `partial`, `language`, `download` (model download progress), `error`, and the functions `start()`, `restart()`, `stop()`, `transcribeFile(file)` and `preload()`. Each component gets its own recorder, freed when it unmounts.

### Bundler notes for web

- **Vite:** add `optimizeDeps: { exclude: ['@mosinbalsing/tinyasr', '@mosinbalsing/tinyasr-web'] }` and `worker: { format: 'es' }` to `vite.config.ts`, as in `examples/web-react/vite.config.ts`. Vite's pre-bundling otherwise breaks the worker and `.wasm` paths.
- **webpack 5 and Next.js** understand the `new URL('./file', import.meta.url)` the package uses for its worker and `.wasm`. In Next.js, use it in client components only.
- **CDN:** pass `wasmBaseUrl` to `createRecognizer` to load `tinyasr.wasm` and `tinyasr-relaxed.wasm` from your own host.

## React Native and Expo

> **Coming later.** `@mosinbalsing/tinyasr-react-native` is not on npm yet, and `@mosinbalsing/tinyasr` is web-only for now. The Android code is written but not built or tested, and iOS is not written yet. This section describes how it is planned to work.

React Native's JavaScript engine (Hermes) has no WebAssembly, so on phones the package calls TinyASR compiled natively, through a Turbo Module. It needs the New Architecture. It works in Expo development builds and EAS Build, but not in Expo Go, which can't load native code. To test on Android, plug a phone in by USB and run `npx expo run:android` from `examples/expo-app`, once the native library is built (see [Build from source](#build-from-source)).

```bash
# not available yet
npm install @mosinbalsing/tinyasr-react-native
```

With Expo, add the config plugin to `app.json`, then run `npx expo prebuild`. It adds the microphone permission on both platforms:

```json
{ "expo": { "plugins": [["@mosinbalsing/tinyasr-react-native", { "microphonePermission": "Used to turn your speech into text." }]] } }
```

The code is the same as on web, imported from the native package: `import tinyasr from '@mosinbalsing/tinyasr-react-native'`. On Android, ask for the microphone first with `PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)`. Models are saved in the app's files folder, not its cache folder, so the system doesn't delete them. Live auto-detect is not wired on native yet: with `'auto'`, live mode uses the first candidate, while `transcribe` detects.

## Languages and models

TinyASR recognizes **one language per recording**. Either pass it (`language: 'hi'`), or let it detect among a few (`language: 'auto', candidates: ['hi', 'en']`). Detection uses TinyASR's language detector, tinylid. Fewer candidates mean fewer mistakes, so list only the languages the speaker is likely to use, most likely first. In live mode it starts in the first candidate, checks again at 1, 2, 5, 10 and 20 seconds, and when it is sure of another language it switches and re-reads the audio so far.

Hindi, Marathi and Urdu share one model (`hi-mr-ur`, 30 MiB). English is in `en-ru-uk` (32 MiB). Whether one model handles Hindi and English mixed in one sentence (Hinglish) is still to be tested.

By default, models download from Telegram's [Hugging Face repo](https://huggingface.co/TelegramMessenger/TinyASR), so there's nothing to upload. Before you have many users, host them yourself, for example on Cloudflare R2 or any CDN, so you don't depend on someone else's repo:

```bash
bash scripts/download-models.sh ./models silero_vad.onnx.gz tinylid.bin.gz en-ru-uk.tzf.gz hi-mr-ur.tzf.gz
# upload ./models, then:
tinyasr.start({ modelBaseUrl: 'https://cdn.example.com/tinyasr/' });
```

The list of model files is a snapshot of TinyASR's `models.json` in `packages/core/src/catalog-data.ts`, chosen with TinyASR's version rule for library version 10.

## How the pieces fit together

```
Your app
  │  import tinyasr from '@mosinbalsing/tinyasr'   (web; React Native is coming later)
  │  or useSpeechToText from '@mosinbalsing/tinyasr/react'
  ▼
@mosinbalsing/tinyasr-core   simple API (start, restart, stop, watch), option checks,
  │                          model catalog, download and cache, transcript logic
  ├──────────────────────────────────────────────┐
  ▼ web                                          ▼ React Native
@mosinbalsing/tinyasr-web                      @mosinbalsing/tinyasr-react-native
  page: microphone (AudioWorklet, 16 kHz)        JS: Turbo Module calls, events
        file decoding (Web Audio)                Android: Kotlin (AudioRecord, downloads,
  Web Worker: downloads, cache (Cache API),               MediaCodec) → JNI (C) → libtinyasr.a
        TinyASR compiled to WebAssembly          iOS: to do (AVAudioEngine → XCFramework)
```

- **Audio** always reaches TinyASR as 16 kHz mono float, in 40 ms pieces from the microphone.
- **Recognition** runs off the main thread: in a Web Worker on web, on a background thread on Android. Only text comes back.
- **Models** are downloaded once, unpacked, and kept: in the browser's Cache API, or in the app's files folder on phones.
- **TinyASR** is compiled, unmodified, from one pinned commit (`caecfc0`) for every platform.

Repository layout:

```
packages/core/            @mosinbalsing/tinyasr-core: simple API, types, model catalog, downloads, transcript logic
packages/web/             @mosinbalsing/tinyasr-web: WebAssembly engine, worker, microphone, files
packages/react/           @mosinbalsing/tinyasr-react: the useSpeechToText hook
packages/react-native/    @mosinbalsing/tinyasr-react-native: Android (JNI + Kotlin), iOS (to do), Expo plugin
packages/tinyasr/         @mosinbalsing/tinyasr: one import for web apps (React Native later)
examples/web-react/       React + Vite demo
examples/expo-app/        Expo demo (not run yet)
scripts/                  build WebAssembly, Android and iOS libraries; download models
test/                     Node tests
```

## Lower-level API

For full control, `createRecognizer(options)` gives the recognizer the simple API is built on. It takes `language`, `candidates`, `modelBaseUrl`, `beam`, `paragraphs` and `onProgress`, and on web also `wasmBaseUrl` and `mic: { raw, deviceId }`.

| Call | What it does |
|---|---|
| `asr.start({ onText, onPartial, onFinal, onEndOfTurn, onLanguage })` | Starts the microphone; resolves to a recording with `stop()` and `cancel()`. |
| `asr.transcribeFile(file, options)` | A recorded file. |
| `asr.transcribePcm(float32, options)` | Audio you captured yourself: 16 kHz, mono, float in [-1, 1]. |
| `asr.download(languages)`, `asr.isDownloaded(language)`, `asr.deleteModels()` | The model cache. |
| `asr.languages()`, `asr.dispose()` | As in the simple API. |

On web, `TinyAsrEngine` from `@mosinbalsing/tinyasr-web/engine` is a thin typed wrapper over TinyASR's C API in WebAssembly. It also runs in Node, which is how the tests use it.

## Run this repo

| Command | What it does |
|---|---|
| `pnpm install` | Installs the tools. |
| `pnpm build` | Builds the packages (TypeScript to `dist/`). |
| `pnpm dev` | Starts the React demo. |
| `pnpm test:models` | Downloads the models the tests need into `test/fixtures/models` (once). |
| `pnpm test` | Runs the tests: the simple API and its options, then a real transcription of `test/fixtures/hello-en.wav` through the engine and through the web worker. |
| `pnpm build:wasm` | Rebuilds the WebAssembly files (needs Rust). |

The test clip is synthesized speech saying "Hello world. This is an offline speech recognition test for my new package."

## Build from source

Everything builds from one pinned TinyASR commit, set in `scripts/upstream.sh` (`caecfc0`, after TinyASR moved to Apache 2.0 in `ded454f`). Don't use the `tinyasr` 0.1.0 crate on crates.io: it is still GPL-3.0 with an older API.

- **WebAssembly:** install [Rust](https://rustup.rs), run `rustup target add wasm32-unknown-unknown`, then `pnpm build:wasm`.
- **Android:** install the Android NDK and set `ANDROID_NDK_HOME`, run `rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android`, then `bash scripts/build-android.sh`.
- **iOS (macOS with Xcode):** run `rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios`, then `bash scripts/build-ios.sh`.

TinyASR's C API changed in December 2026, so test again after moving the pinned commit.

## Publishing to npm

The web packages are published at `0.1.0`. npm never accepts the same version twice, so raise the version before publishing again:

```bash
npm login                          # as mosinbalsing
pnpm build && pnpm test
cd packages/core && pnpm publish --access public && cd ../..
cd packages/web && pnpm publish --access public && cd ../..
cd packages/react && pnpm publish --access public && cd ../..
cd packages/tinyasr && pnpm publish --access public && cd ../..
```

Use `pnpm publish`, not `npm publish`: it turns the `workspace:*` versions into real ones. Publish the React Native package only once it is built and tested. Start with `0.x` versions, because TinyASR's API is still changing.

## Roadmap

1. Try the web demo in Chrome, Firefox and Safari, and record Hindi and Hinglish test clips.
2. Build and test Android on a real phone; wire live auto-detect on native; then publish `@mosinbalsing/tinyasr-react-native`.
3. iOS module (AVAudioEngine microphone, XCFramework).
4. Multi-threaded WebAssembly build, faster on pages with COOP and COEP headers.
5. Checksums for downloaded models.
6. Maybe later: a text-to-speech add-on with Piper.

Feedback and pull requests are welcome.

## License and credits

This repo is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE).

- [TinyASR](https://github.com/dkaraush/tinyasr) by Telegram, Apache 2.0. The files in `packages/web/wasm/` are compiled from it unmodified; its license is in `packages/web/wasm/LICENSE-tinyasr`.
- [TinyASR models](https://huggingface.co/TelegramMessenger/TinyASR), Apache 2.0, downloaded at run time, not included.
- The models were trained primarily on [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) (ESPnet, CC BY 3.0).
- Voice activity detection: [Silero VAD](https://github.com/snakers4/silero-vad), MIT.
