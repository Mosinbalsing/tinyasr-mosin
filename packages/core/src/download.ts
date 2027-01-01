import type { DownloadProgress } from './types.js';

/** Where unpacked model files are kept between visits. */
export interface ModelStore {
  get(key: string): Promise<ArrayBuffer | undefined>;
  put(key: string, data: ArrayBuffer): Promise<void>;
  has(key: string): Promise<boolean>;
  clear(): Promise<void>;
}

/** No caching (Node tests, or when storage is blocked). */
export class MemoryStore implements ModelStore {
  private m = new Map<string, ArrayBuffer>();
  async get(k: string) { return this.m.get(k); }
  async put(k: string, d: ArrayBuffer) { this.m.set(k, d); }
  async has(k: string) { return this.m.has(k); }
  async clear() { this.m.clear(); }
}

/** Browser Cache API store: the unpacked files survive reloads and work offline. */
export class CacheApiStore implements ModelStore {
  constructor(private name = 'tinyasr-models-v10') {}
  private open() { return caches.open(this.name); }
  private req(k: string) { return new Request('https://tinyasr.local/' + encodeURIComponent(k)); }
  async get(k: string) {
    const r = await (await this.open()).match(this.req(k));
    return r ? r.arrayBuffer() : undefined;
  }
  async put(k: string, d: ArrayBuffer) {
    await (await this.open()).put(this.req(k), new Response(d, { headers: { 'content-type': 'application/octet-stream' } }));
  }
  async has(k: string) { return !!(await (await this.open()).match(this.req(k))); }
  async clear() { await caches.delete(this.name); }
}

export function defaultStore(): ModelStore {
  return typeof caches !== 'undefined' ? new CacheApiStore() : new MemoryStore();
}

/** Unpacks gzip data; anything else is returned as it is (a plain file, or one the server already unpacked). */
export async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

/** Downloads with progress. */
export async function fetchWithProgress(
  url: string,
  onProgress?: (p: DownloadProgress) => void,
  fetchImpl: typeof fetch = fetch,
): Promise<ArrayBuffer> {
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`tinyasr: ${url}: ${res.status} ${res.statusText}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const file = url.split('/').pop() ?? url;
  if (!res.body || !onProgress) return res.arrayBuffer();
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.length;
    onProgress({ file, loaded, total, fraction: total ? loaded / total : NaN });
  }
  const out = new Uint8Array(loaded);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  onProgress({ file, loaded, total: total || loaded, fraction: 1 });
  return out.buffer;
}

/** Gets an unpacked model file: from the store, else downloaded, unpacked and stored. */
export async function loadModelFile(
  file: string,
  baseUrl: string,
  store: ModelStore,
  onProgress?: (p: DownloadProgress) => void,
  fetchImpl?: typeof fetch,
): Promise<ArrayBuffer> {
  const key = file.replace(/\.gz$/, '');
  const cached = await store.get(key);
  if (cached) return cached;
  const base = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
  const raw = await fetchWithProgress(base + file, onProgress, fetchImpl);
  const data = await gunzip(raw);
  await store.put(key, data);
  return data;
}
