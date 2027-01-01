/**
 * A thin wrapper over TinyASR's C API as compiled to WebAssembly (web/wasm in dkaraush/tinyasr): tinyasr_* and
 * tinylid_* from include/tinyasr.h and include/tinylid.h, plus tinyasr_alloc / tinyasr_dealloc and tinyasr_clock.
 * It runs anywhere WebAssembly does: a Web Worker (see worker.ts) or Node (see test/). All calls block.
 */
import type { AsrEvent, Word } from '@mosinbalsing/tinyasr-core';

type Ptr = number;
interface Exports {
  memory: WebAssembly.Memory;
  tinyasr_alloc(n: number): Ptr;
  tinyasr_dealloc(p: Ptr, n: number): void;
  tinyasr_clock(): number;
  tinyasr_version(): number;
  tinyasr_load(asr: Ptr, asrLen: number, vad: Ptr, vadLen: number, err: Ptr, errLen: number): Ptr;
  tinyasr_set_para(m: Ptr, para: Ptr, len: number, err: Ptr, errLen: number): number;
  tinyasr_free(m: Ptr): void;
  tinyasr_lang_count(m: Ptr): number;
  tinyasr_lang(m: Ptr, i: number): Ptr;
  tinyasr_session_new(m: Ptr, lang: Ptr, clock: number, beam: number, lowCpu: number, err: Ptr, errLen: number): Ptr;
  tinyasr_session_push(s: Ptr, pcm: Ptr, n: number): Ptr;
  tinyasr_session_finish(s: Ptr): Ptr;
  tinyasr_session_lang(s: Ptr): Ptr;
  tinyasr_session_free(s: Ptr): void;
  tinyasr_file_new(m: Ptr, lang: Ptr, beam: number, err: Ptr, errLen: number): Ptr;
  tinyasr_file_push(f: Ptr, pcm: Ptr, n: number): void;
  tinyasr_file_finish(f: Ptr): void;
  tinyasr_file_next(f: Ptr): Ptr;
  tinyasr_file_lang(f: Ptr): Ptr;
  tinyasr_file_progress(f: Ptr): number;
  tinyasr_file_free(f: Ptr): void;
  tinylid_load(p: Ptr, n: number): Ptr;
  tinylid_set_vad(m: Ptr, p: Ptr, n: number): number;
  tinylid_detect(m: Ptr, pcm: Ptr, n: number, cand: Ptr, out: Ptr, outLen: number, pOut: Ptr): number;
  tinylid_free(m: Ptr): void;
}

export type ModelsHandle = number & { readonly __models: unique symbol };
export type LidHandle = number & { readonly __lid: unique symbol };

const enc = new TextEncoder();
const dec = new TextDecoder();

export class TinyAsrEngine {
  private constructor(private x: Exports) {}

  /** Instantiates the module. Pass the bytes of tinyasr.wasm (or tinyasr-relaxed.wasm) or a compiled module. */
  static async create(wasm: BufferSource | WebAssembly.Module): Promise<TinyAsrEngine> {
    const mod = wasm instanceof WebAssembly.Module ? wasm : await WebAssembly.compile(wasm);
    const inst = await WebAssembly.instantiate(mod, { env: { now: () => performance.now() / 1000 } });
    return new TinyAsrEngine(inst.exports as unknown as Exports);
  }

  /** tinyasr_version(): the library and model-file version (10 for this build). */
  version(): number {
    return this.x.tinyasr_version();
  }

  // Views must be made fresh: the memory can grow (and detach old views) on any call.
  private bytes() { return new Uint8Array(this.x.memory.buffer); }

  private put(b: Uint8Array): [Ptr, number] {
    const p = this.x.tinyasr_alloc(b.length);
    this.bytes().set(b, p);
    return [p, b.length];
  }
  private cstr(s: string): [Ptr, number] { return this.put(enc.encode(s + '\0')); }
  private free([p, n]: [Ptr, number]) { this.x.tinyasr_dealloc(p, n); }
  private str(p: Ptr): string | null {
    if (!p) return null;
    const m = this.bytes();
    let e = p;
    while (m[e]) e++;
    return dec.decode(m.slice(p, e));
  }
  private withPcm<T>(pcm: Float32Array, f: (p: Ptr) => T): T {
    const p = this.x.tinyasr_alloc(pcm.length * 4);
    new Float32Array(this.x.memory.buffer, p, pcm.length).set(pcm);
    try { return f(p); } finally { this.x.tinyasr_dealloc(p, pcm.length * 4); }
  }
  private withErr<T>(f: (err: Ptr, n: number) => T): [T, string] {
    const n = 512, err = this.x.tinyasr_alloc(n);
    this.bytes()[err] = 0;
    try { const r = f(err, n); return [r, this.str(err) ?? '']; } finally { this.x.tinyasr_dealloc(err, n); }
  }

  /** Loads a speech model (.tzf, unpacked) with Silero VAD (silero_vad.onnx, unpacked). The bytes are copied. */
  loadModels(asr: ArrayBuffer | Uint8Array, vad: ArrayBuffer | Uint8Array, para?: ArrayBuffer | Uint8Array): ModelsHandle {
    const a = this.put(new Uint8Array(asr as ArrayBuffer)), v = this.put(new Uint8Array(vad as ArrayBuffer));
    const [m, e] = this.withErr((err, n) => this.x.tinyasr_load(a[0], a[1], v[0], v[1], err, n));
    this.free(a); this.free(v);
    if (!m) throw new Error('tinyasr_load: ' + (e || 'failed'));
    if (para) {
      const pb = this.put(new Uint8Array(para as ArrayBuffer));
      const [ok, pe] = this.withErr((err, n) => this.x.tinyasr_set_para(m, pb[0], pb[1], err, n));
      this.free(pb);
      if (!ok) console.warn('tinyasr_set_para:', pe);
    }
    return m as ModelsHandle;
  }

  freeModels(m: ModelsHandle) { this.x.tinyasr_free(m); }

  /** The model's language codes, in its order. */
  languages(m: ModelsHandle): string[] {
    const out: string[] = [];
    for (let i = 0, n = this.x.tinyasr_lang_count(m); i < n; i++) out.push(this.str(this.x.tinyasr_lang(m, i)) ?? '');
    return out;
  }

  /** A live session in exactly one language. */
  createSession(m: ModelsHandle, lang: string, beam = 1): LiveSession {
    const l = this.cstr(lang);
    const [s, e] = this.withErr((err, n) => this.x.tinyasr_session_new(m, l[0], this.x.tinyasr_clock(), beam, 0, err, n));
    this.free(l);
    if (!s) throw new Error('tinyasr_session_new: ' + (e || 'failed'));
    const x = this.x, self = this;
    return {
      language: this.str(x.tinyasr_session_lang(s)) ?? lang,
      push(pcm: Float32Array): AsrEvent[] {
        return JSON.parse(self.withPcm(pcm, (p) => self.str(x.tinyasr_session_push(s, p, pcm.length))) ?? '[]');
      },
      finish(): AsrEvent[] {
        const r = JSON.parse(self.str(x.tinyasr_session_finish(s)) ?? '[]');
        return r;
      },
      free() { x.tinyasr_session_free(s); },
    };
  }

  /** The accurate whole-recording pass, fed in pieces. */
  transcribe(
    m: ModelsHandle,
    lang: string,
    pcm: Float32Array,
    opts: { beam?: number; onWords?: (w: Word[]) => void; onProgress?: (f: number) => void; chunk?: number } = {},
  ): { words: Word[]; language: string } {
    const l = this.cstr(lang);
    const [f, e] = this.withErr((err, n) => this.x.tinyasr_file_new(m, l[0], opts.beam ?? 1, err, n));
    this.free(l);
    if (!f) throw new Error('tinyasr_file_new: ' + (e || 'failed'));
    const words: Word[] = [];
    const drain = () => {
      for (let r; (r = this.x.tinyasr_file_next(f)); ) {
        const w: Word[] = JSON.parse(this.str(r) ?? '[]');
        words.push(...w);
        opts.onWords?.(w);
      }
    };
    try {
      const step = opts.chunk ?? 16000 * 10;
      for (let i = 0; i < pcm.length; i += step) {
        const c = pcm.subarray(i, Math.min(pcm.length, i + step));
        this.withPcm(c, (p) => this.x.tinyasr_file_push(f, p, c.length));
        drain();
        opts.onProgress?.(Math.min(1, (i + c.length) / pcm.length));
      }
      this.x.tinyasr_file_finish(f);
      drain();
      return { words, language: this.str(this.x.tinyasr_file_lang(f)) ?? lang };
    } finally {
      this.x.tinyasr_file_free(f);
    }
  }

  /** Loads tinylid (tinylid.bin, unpacked) and gives it Silero VAD so it hears only the speech. */
  loadLid(lid: ArrayBuffer | Uint8Array, vad: ArrayBuffer | Uint8Array): LidHandle {
    const b = this.put(new Uint8Array(lid as ArrayBuffer));
    const h = this.x.tinylid_load(b[0], b[1]);
    this.free(b);
    if (!h) throw new Error('tinylid_load failed');
    const v = this.put(new Uint8Array(vad as ArrayBuffer));
    this.x.tinylid_set_vad(h, v[0], v[1]);
    this.free(v);
    return h as LidHandle;
  }

  freeLid(h: LidHandle) { this.x.tinylid_free(h); }

  /** Which of the candidate codes is spoken (16 kHz mono). null when there is no speech. */
  detect(h: LidHandle, pcm: Float32Array, candidates: string[]): { language: string; p: number } | null {
    const c = this.cstr(candidates.join(','));
    const out = this.x.tinyasr_alloc(32), pp = this.x.tinyasr_alloc(4);
    try {
      const r = this.withPcm(pcm, (p) => this.x.tinylid_detect(h, p, pcm.length, c[0], out, 32, pp));
      if (r !== 1) return null;
      return { language: this.str(out) ?? '', p: new Float32Array(this.x.memory.buffer, pp, 1)[0] };
    } finally {
      this.free(c); this.x.tinyasr_dealloc(out, 32); this.x.tinyasr_dealloc(pp, 4);
    }
  }
}

export interface LiveSession {
  readonly language: string;
  push(pcm: Float32Array): AsrEvent[];
  finish(): AsrEvent[];
  free(): void;
}
