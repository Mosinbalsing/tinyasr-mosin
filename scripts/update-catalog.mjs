// Regenerates packages/core/src/catalog-data.ts from TinyASR's models.json at the pinned commit (vendor/tinyasr).
// Run scripts/build-wasm.sh first (it fetches vendor/tinyasr), then: node scripts/update-catalog.mjs
import { readFile, writeFile } from 'node:fs/promises';
const root = new URL('..', import.meta.url);
const entries = JSON.parse(await readFile(new URL('vendor/tinyasr/models.json', root), 'utf8'));
const out = entries.map((e) => ({ languages: e.languages, file: e.model.split('/').pop(), version: e.version }));
await writeFile(
  new URL('packages/core/src/catalog-data.ts', root),
  "// Generated from TinyASR's models.json by scripts/update-catalog.mjs. Do not edit.\nexport default " + JSON.stringify(out, null, 1) + ';\n',
);
console.log(out.length, 'entries');
