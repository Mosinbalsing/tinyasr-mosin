// Checks tinyasr.start / restart / stop / watch and their parameter checks, with a stand-in recognizer that
// "hears" a fixed sentence (no microphone or model needed).
import assert from 'node:assert/strict';
import { createTinyAsr, TinyAsrOptionError } from '../packages/core/dist/index.js';

const SENTENCE = ['Hello', 'world,', 'this', 'is', 'a', 'test.'];
let created = 0;
async function fakeCreate(options) {
  created++;
  return {
    async start(cb) {
      let i = 0, stopped = false;
      const w = (t) => ({ text: t, start: 0, end: 0 });
      const tick = () => {
        if (stopped || i >= SENTENCE.length) return;
        const word = SENTENCE[i++];
        cb.onFinal?.([w(word)]);
        cb.onPartial?.('');
        cb.onText?.(SENTENCE.slice(0, i).join(' '));
        if (word.endsWith('.')) cb.onEndOfTurn?.(0.9);
        setTimeout(tick, 5);
      };
      cb.onLanguage?.(options.language === 'auto' ? options.candidates[0] : options.language ?? 'en');
      setTimeout(tick, 5);
      return {
        language: options.language ?? 'en',
        async stop() { stopped = true; const words = SENTENCE.slice(0, i).map(w); return { text: SENTENCE.slice(0, i).join(' '), words, language: options.language ?? 'en' }; },
        cancel() { stopped = true; },
      };
    },
    async transcribeFile() { return { text: 'from a file', words: [], language: 'en' }; },
    async transcribePcm() { return { text: '', words: [], language: 'en' }; },
    async download() {},
    async isDownloaded() { return true; },
    async deleteModels() {},
    languages() { return ['en', 'hi']; },
    async dispose() {},
  };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tinyasr = createTinyAsr(fakeCreate);
const seen = [];
let done = null;
tinyasr.watch((text, u) => { seen.push(text); if (u.done) done = u; });
await tinyasr.start({ language: 'en' });
assert.equal(tinyasr.isRecording, true);
await sleep(100);
const r = await tinyasr.stop();
assert.equal(r.text, 'Hello world, this is a test.');
assert.equal(done.text, r.text);
assert.ok(seen.length >= 6, 'watch got every change');
assert.equal(tinyasr.isRecording, false);
console.log('start / watch / stop: ok');

// chaining and restart
const chained = await createTinyAsr(fakeCreate).watch(() => {}).start();
await sleep(20);
await chained.restart();
assert.equal(chained.isRecording, true);
await sleep(100);
assert.equal((await chained.stop()).text, 'Hello world, this is a test.');
console.log('chaining / restart: ok');

// options: stopOnPause, maxSeconds, onStop, append, watch only/once/throttle
let stops = 0;
const a = createTinyAsr(fakeCreate);
const finals = [];
a.watch((t, u) => finals.push(u.final), { only: 'final' }).watch(() => {}, { once: true, throttleMs: 50 });
await a.start({ stopOnPause: true, onStop: () => stops++ });
await sleep(150);
assert.equal(a.isRecording, false, 'stopOnPause stopped it');
assert.equal(stops, 1);
await a.start({ stopOnPause: false, maxSeconds: 0.02, append: true });
await sleep(120);
assert.equal(a.isRecording, false, 'maxSeconds stopped it');
assert.ok(a.text.startsWith('Hello world, this is a test. Hello'), 'append kept the earlier text: ' + a.text);
const d = await (await createTinyAsr(fakeCreate).start()).stop({ discard: true });
assert.equal(d.text, '');
console.log('stopOnPause / maxSeconds / onStop / append / discard / watch options: ok');

// transcribe and preload
assert.equal((await tinyasr.transcribe({}, { language: 'hi' })).text, 'from a file');
await tinyasr.preload({ languages: ['en', 'hi'] });
console.log('transcribe / preload: ok');

// clear errors for bad parameters
const bad = [
  () => tinyasr.watch('nope'),
  () => tinyasr.watch(() => {}, { only: 'sometimes' }),
  () => tinyasr.watch(() => {}, { throttleMs: -1 }),
  () => tinyasr.start({ language: 'xx' }),
  () => tinyasr.start({ language: 'auto' }),
  () => tinyasr.start({ language: 'auto', candidates: ['en'] }),
  () => tinyasr.start({ beam: 99 }),
  () => tinyasr.start({ maxSeconds: 0 }),
  () => tinyasr.start({ modelBaseUrl: 'cdn' }),
  () => tinyasr.start({ languag: 'en' }),
  () => tinyasr.start('en'),
  () => tinyasr.stop({ discard: 'yes' }),
  () => tinyasr.transcribe(),
  () => tinyasr.transcribe({}, { language: 'zz' }),
  () => tinyasr.preload({ languages: [] }),
];
for (const f of bad) {
  let err;
  try { await f(); } catch (e) { err = e; }
  assert.ok(err instanceof TinyAsrOptionError, 'expected an option error from ' + f);
  console.log('  ', err.message);
}
await tinyasr.start({ language: 'auto', candidates: ['hi', 'en'], beam: 0, modelBaseUrl: '/models/' });
assert.equal(tinyasr.language, 'hi');
await tinyasr.stop();
console.log('parameter checks: ok');
console.log('PASS');
process.exit(0);
