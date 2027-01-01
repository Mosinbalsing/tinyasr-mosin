/** Decodes any audio the browser can play (WAV, MP3, OGG, M4A, WebM...) to 16 kHz mono float. */
export async function decodeTo16kMono(input: Blob | ArrayBuffer): Promise<Float32Array> {
  const buf = input instanceof Blob ? await input.arrayBuffer() : input;
  const tmp = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await tmp.decodeAudioData(buf.slice(0));
  } finally {
    void tmp.close();
  }
  const length = Math.max(1, Math.ceil(decoded.duration * 16000));
  const off = new OfflineAudioContext(1, length, 16000);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination); // mixes the channels down to mono
  src.start();
  const out = await off.startRendering();
  return out.getChannelData(0);
}
