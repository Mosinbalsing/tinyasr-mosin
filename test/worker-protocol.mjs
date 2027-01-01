// Drives the browser worker (packages/web/dist/worker.js) in Node through its message protocol, with the wasm and
// models served over local HTTP, to check downloads, file transcription and the live path end to end.
// Usage: node test/worker-protocol.mjs   (models in test/fixtures/models, as for node-transcribe.mjs)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const modelDir = process.env.TINYASR_MODELS ?? path.join(here, 'fixtures/models');
const server = http.createServer(async (req, res) => {
  const name = decodeURIComponent(req.url.split('/').pop());
  const dir = req.url.startsWith('/wasm/') ? path.join(here, '../packages/web/wasm') : modelDir;
  try { const b = await readFile(path.join(dir, name)); res.writeHead(200, { 'content-length': b.length }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const notices = [];
const waiting = new Map();
globalThis.self = {
  postMessage(m) {
    if (m.id === 0) return notices.push(m);
    const w = waiting.get(m.id); waiting.delete(m.id);
    m.type === 'error' ? w.reject(new Error(m.message)) : w.resolve(m.value);
  },
};
await import('../packages/web/dist/worker.js');
let id = 1;
const call = (msg) => new Promise((resolve, reject) => { const i = id++; waiting.set(i, { resolve, reject }); self.onmessage({ data: { ...msg, id: i } }); });

const { Transcript } = await import('../packages/core/dist/index.js');
const wav = await readFile(path.join(here, 'fixtures/hello-en.wav'));
const pcm = new Float32Array((wav.length - 44) / 2).map((_, i) => wav.readInt16LE(44 + i * 2) / 32768);

console.log('version', await call({ type: 'init', wasmUrls: [base + '/wasm/tinyasr-relaxed.wasm', base + '/wasm/tinyasr.wasm'], modelBaseUrl: base + '/models/', beam: 1, paragraphs: false }));
const file = await call({ type: 'transcribe', pcm: pcm.slice(), language: 'auto', candidates: ['hi', 'en'] });
console.log('file, auto among hi,en:', file.language, '|', file.words.map((w) => w.text).join(' '));
console.log('downloads seen:', [...new Set(notices.filter((n) => n.type === 'progress').map((n) => n.progress.file))].join(', '));

// live, auto-detect starting in Hindi: should switch to English after a second or two
notices.length = 0;
await call({ type: 'start', language: 'auto', candidates: ['hi', 'en'] });
for (let i = 0; i < pcm.length; i += 640) self.onmessage({ data: { type: 'push', pcm: pcm.slice(i, i + 640), id: id++ } });
await call({ type: 'stop' });
const t = new Transcript();
for (const n of notices) if (n.type === 'events') t.apply(n.events);
console.log('live languages:', notices.filter((n) => n.type === 'language').map((n) => n.language).join(' -> '));
console.log('live text:', t.finalText);
const ok = /hello world/i.test(t.finalText) && file.language === 'en';
console.log(ok ? 'PASS' : 'FAIL');
server.close();
process.exit(ok ? 0 : 1);
