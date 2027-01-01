/**
 * The microphone at the device's own rate, resampled to 16 kHz mono float in an AudioWorklet and sent in 40 ms pieces
 * (640 samples), as TinyASR's web demo does. A 16 kHz AudioContext on a 48 kHz input gives silence on some setups, so
 * the context runs at the device rate.
 */
const PROCESSOR = `class TinyAsrMic extends AudioWorkletProcessor {
  constructor() { super(); this.r = sampleRate / 16000; this.t = 0; this.p = 0; this.q = 0; this.o = []; }
  process(inputs) {
    const c = inputs[0] && inputs[0][0];
    if (!c) return true;
    const r = this.r, n = c.length, x = new Float32Array(n);
    for (let j = 0; j < n; j++) { const a = j > 0 ? c[j - 1] : this.p, b = c[j], d = j + 1 < n ? c[j + 1] : c[j]; x[j] = r >= 2 ? (a + b + d) / 3 : b; }
    let t = this.t;
    while (t < n - 1) { const k = Math.floor(t), f = t - k, a = k < 0 ? this.q : x[k]; this.o.push(a + (x[k + 1] - a) * f); t += r; }
    this.t = t - n; this.p = c[n - 1]; this.q = x[n - 1];
    if (this.o.length >= 640) { const o = Float32Array.from(this.o); this.o = []; this.port.postMessage(o, [o.buffer]); }
    return true;
  }
}
registerProcessor('tinyasr-mic', TinyAsrMic);`;

export interface Mic {
  stop(): void;
}

export interface MicOptions {
  /**
   * Turn off the browser's echo cancellation, noise suppression and gain control. TinyASR was trained on raw audio,
   * so this is the default.
   */
  raw?: boolean;
  deviceId?: string;
}

export async function openMic(onChunk: (pcm: Float32Array) => void, opts: MicOptions = {}): Promise<Mic> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('tinyasr: this page has no microphone access (it needs https or localhost)');
  const raw = opts.raw ?? true;
  const audio: MediaTrackConstraints = raw ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : {};
  if (opts.deviceId) audio.deviceId = opts.deviceId;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: Object.keys(audio).length ? audio : true });
  const ctx = new AudioContext();
  const url = URL.createObjectURL(new Blob([PROCESSOR], { type: 'text/javascript' }));
  try {
    await ctx.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const src = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'tinyasr-mic');
  node.port.onmessage = (ev) => onChunk(ev.data as Float32Array);
  src.connect(node);
  if (ctx.state === 'suspended') await ctx.resume();
  return {
    stop() {
      node.port.onmessage = null;
      src.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
    },
  };
}
