// muse-voice の音声変換。Discord受信は48kHzステレオ16bit PCM、
// Muse側の文字起こし（chibi-asr）は16kHzモノラルを使う。

/** 48kHzステレオPCM -> 16kHzモノラルInt16Array（3フレーム平均） */
export function discordPcmTo16kMono(buf48kStereo) {
  const frames = Math.floor(buf48kStereo.length / 4);
  const outFrames = Math.floor(frames / 3);
  const out = new Int16Array(outFrames);
  for (let i = 0; i < outFrames; i++) {
    let sum = 0;
    for (let j = 0; j < 3; j++) {
      const off = (i * 3 + j) * 4;
      sum += buf48kStereo.readInt16LE(off) + buf48kStereo.readInt16LE(off + 2);
    }
    out[i] = Math.round(sum / 6);
  }
  return out;
}

export function rmsInt16(samples) {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] / 32768;
    sum += v * v;
  }
  return Math.sqrt(sum / samples.length);
}

/** Int16モノラルサンプルをWAVファイルのBufferにする。 */
export function encodeWav(samples, sampleRate = 16_000) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(samples[i], 44 + i * 2);
  }
  return buf;
}
