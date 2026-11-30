// A small deterministic test sound, made in code (no files): the checks for players' own sounds use it
// in the song file, engine and net checks. The same arguments always give the very same samples.

/**
 * A sound in the canonical form (engine/sounds/pcm.js Pcm): a decaying tone with a little seeded
 * noise, different on the two sides when stereo.
 * @param {number} seconds
 * @param {number} rate
 * @param {number} channels   1 or 2
 * @param {number} seed
 * @returns {{rate: number, channels: number, frames: number, data: Int16Array}}
 */
export function makeTestPcm(seconds, rate, channels, seed) {
  const frames = Math.max(1, Math.round(seconds * rate));
  const data = new Int16Array(frames * channels);
  let a = (seed >>> 0) || 1;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const hz = 110 + (seed % 7) * 55;
  for (let i = 0; i < frames; i++) {
    const env = Math.exp(-3 * i / frames);
    for (let c = 0; c < channels; c++) {
      const v = env * (0.6 * Math.sin((2 * Math.PI * hz * (c + 1) * i) / rate) + 0.1 * (rand() * 2 - 1));
      data[i * channels + c] = Math.max(-32768, Math.min(32767, Math.round(v * 32768)));
    }
  }
  return { rate, channels, frames, data };
}

/**
 * The bytes of a plain 16-bit PCM WAV file holding these samples (for the decoder check).
 * @param {{rate: number, channels: number, frames: number, data: Int16Array}} pcm
 * @returns {Uint8Array}
 */
export function wavFileOf(pcm) {
  const dataBytes = pcm.data.length * 2;
  const out = new Uint8Array(44 + dataBytes);
  const v = new DataView(out.buffer);
  const tag = (/** @type {number} */ at, /** @type {string} */ s) => { for (let i = 0; i < 4; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  tag(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); tag(8, 'WAVE');
  tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, pcm.channels, true);
  v.setUint32(24, pcm.rate, true); v.setUint32(28, pcm.rate * pcm.channels * 2, true); v.setUint16(32, pcm.channels * 2, true); v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, dataBytes, true);
  for (let i = 0; i < pcm.data.length; i++) v.setInt16(44 + i * 2, pcm.data[i], true);
  return out;
}
