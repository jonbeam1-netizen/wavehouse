// Turns rendered sound into a WAV file: plain PCM, 16 or 24 bit, little-endian, the standard
// 44-byte header. No dither (the manager's call: not needed).

/**
 * @param {DataView} view
 * @param {number} at
 * @param {string} text
 * @returns {void}
 */
function writeText(view, at, text) {
  for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
}

/**
 * @param {Float32Array[]} channels  one array per channel, all the same length
 * @param {number} sampleRate
 * @param {16|24} bits
 * @returns {ArrayBuffer}
 */
export function encodeWav(channels, sampleRate, bits) {
  const chans = channels.length;
  const frames = chans > 0 ? channels[0].length : 0;
  const bytes = bits === 24 ? 3 : 2;
  const dataSize = frames * chans * bytes;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  writeText(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeText(view, 8, 'WAVE');
  writeText(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, chans, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * chans * bytes, true);
  view.setUint16(32, chans * bytes, true);
  view.setUint16(34, bits, true);
  writeText(view, 36, 'data');
  view.setUint32(40, dataSize, true);
  const out = new Uint8Array(buffer, 44);
  const top = bits === 24 ? 8388607 : 32767;
  let p = 0;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < chans; c++) {
      let x = channels[c][i];
      if (!(x === x)) x = 0;
      x = x > 1 ? 1 : x < -1 ? -1 : x;
      const v = Math.round(x * top);
      out[p++] = v & 255;
      out[p++] = (v >> 8) & 255;
      if (bytes === 3) out[p++] = (v >> 16) & 255;
    }
  }
  return buffer;
}
