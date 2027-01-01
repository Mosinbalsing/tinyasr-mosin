// Transcribes a WAV file in Node with the same WebAssembly engine the browser uses.
// Usage: node test/node-transcribe.mjs [file.wav] [language|auto]
// Models: put the .gz files from TinyASR's models/ folder (speech model, silero_vad.onnx.gz, tinylid.bin.gz) in
// test/fixtures/models, or point TINYASR_MODELS at a folder that has them.
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { TinyAsrEngine } from '../packages/web/dist/engine.js';
import { fileForLanguage, helperFile, wordsToText } from '../packages/core/dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const wavPath = process.argv[2] ?? path.join(here, 'fixtures/hello-en.wav');
const language = process.argv[3] ?? 'en';
const modelDir = process.env.TINYASR_MODELS ?? path.join(here, 'fixtures/models');
const expect = process.env.EXPECT ?? (process.argv[2] ? undefined : 'hello,world,offline,speech'); // words that must appear

async function model(file) {
  const b = await readFile(path.join(modelDir, file));
  return file.endsWith('.gz') ? gunzipSync(b) : b;
}

// 16-bit PCM WAV, mono, 16 kHz -> Float32Array
function readWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF') throw new Error('not a WAV file');
  let o = 12, fmt, data;
  while (o < buf.length) {
    const id = buf.toString('ascii', o, o + 4), size = buf.readUInt32LE(o + 4);
    if (id === 'fmt ') fmt = { ch: buf.readUInt16LE(o + 10), rate: buf.readUInt32LE(o + 12), bits: buf.readUInt16LE(o + 22) };
    if (id === 'data') data = buf.subarray(o + 8, o + 8 + size);
    o += 8 + size + (size & 1);
  }
  if (!fmt || !data || fmt.bits !== 16 || fmt.ch !== 1 || fmt.rate !== 16000) throw new Error('need 16 kHz mono 16-bit WAV (ffmpeg -ar 16000 -ac 1)');
  const pcm = new Float32Array(data.length / 2);
  for (let i = 0; i < pcm.length; i++) pcm[i] = data.readInt16LE(i * 2) / 32768;
  return pcm;
}

const engine = await TinyAsrEngine.create(await readFile(path.join(here, '../packages/web/wasm/tinyasr.wasm')));
console.log('tinyasr_version', engine.version());
const pcm = readWav(await readFile(wavPath));
const vad = await model(helperFile('silero-vad').file);

let lang = language;
if (language === 'auto') {
  const lid = engine.loadLid(await model(helperFile('tinylid').file), vad);
  const r = engine.detect(lid, pcm.subarray(0, 16000 * 30), ['en', 'hi']);
  console.log('tinylid:', r);
  lang = r?.language || 'en';
  engine.freeLid(lid);
}
const entry = fileForLanguage(lang);
if (!entry) throw new Error('no model for ' + lang);
let t = performance.now();
const m = engine.loadModels(await model(entry.file), vad);
console.log(`loaded ${entry.file} in ${Math.round(performance.now() - t)} ms, languages:`, engine.languages(m).join(','));

t = performance.now();
const file = engine.transcribe(m, lang, pcm);
const text = wordsToText(file.words);
console.log(`file (${Math.round(performance.now() - t)} ms): ${text}`);

// the live path, in 40 ms chunks as the microphone sends them
const s = engine.createSession(m, lang);
const live = [];
for (let i = 0; i < pcm.length; i += 640) for (const e of s.push(pcm.subarray(i, i + 640))) if (e.type === 'commit') live.push(...e.words);
for (const e of s.finish()) if (e.type === 'commit') live.push(...e.words);
s.free();
console.log('live:', wordsToText(live));
engine.freeModels(m);

if (expect) {
  const missing = expect.split(',').filter((w) => !text.toLowerCase().includes(w.toLowerCase()));
  if (missing.length) { console.error('FAIL, missing:', missing.join(', ')); process.exit(1); }
  console.log('PASS');
}
