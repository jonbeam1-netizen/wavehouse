// The quieter copies of a sound for playing it high up: level 1 at half the rate, level 2 at a
// quarter, and so on. Each is low-pass filtered before every other sample is dropped, so a sound
// read fast (a high note) has nothing above the output's top note to fold back down as harsh,
// out-of-tune tones. The filter is symmetric and centred (it does not delay the sound), so sample
// j of level k sits exactly at sample j * 2^k of the sound and the voices can swap levels freely.
// Pure maths: it runs in the sound worker (or the page), never in the sound thread.

/**
 * A low-pass for halving the rate: a windowed sinc (Blackman window), cutoff just under the new top.
 * @param {number} taps   odd
 * @returns {Float32Array}
 */
export function halvingTaps(taps) {
  const n = taps | 1;
  const m = (n - 1) / 2;
  const fc = 0.225;
  const h = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const t = i - m;
    const sinc = t === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * t) / (Math.PI * t);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (n - 1));
    h[i] = sinc * w;
    sum += h[i];
  }
  for (let i = 0; i < n; i++) h[i] /= sum;
  return h;
}

/**
 * One channel at half the rate.
 * @param {Float32Array} x
 * @param {Float32Array} h   from halvingTaps
 * @returns {Float32Array}
 */
export function halve(x, h) {
  const m = (h.length - 1) / 2;
  const len = Math.ceil(x.length / 2);
  const out = new Float32Array(len);
  for (let j = 0; j < len; j++) {
    const c = 2 * j;
    let acc = 0;
    for (let k = 0; k < h.length; k++) {
      const i = c + k - m;
      if (i >= 0 && i < x.length) acc += h[k] * x[i];
    }
    out[j] = acc;
  }
  return out;
}

/**
 * Every level of a sound: [channels, half rate, quarter rate, ...], `count` in all (a level is
 * not made once it would be shorter than 16 samples).
 * @param {Float32Array[]} channels
 * @param {number} count
 * @param {number} taps
 * @returns {Float32Array[][]}
 */
export function buildLevels(channels, count, taps) {
  const h = halvingTaps(taps);
  /** @type {Float32Array[][]} */
  const levels = [channels];
  for (let k = 1; k < count; k++) {
    const prev = levels[k - 1];
    if (prev[0].length < 32) break;
    levels.push(prev.map((ch) => halve(ch, h)));
  }
  return levels;
}

/**
 * The fingerprint of a sound's samples (every bit of level 0, every channel, and its rate): the
 * same samples give the same text on every PC.
 * @param {{rate: number, channels: Float32Array[]}} sound
 * @returns {string}
 */
export function soundHash(sound) {
  let h = 0x811c9dc5;
  /** @param {number} v */
  const add = (v) => {
    h = Math.imul(h ^ (v & 0xff), 0x01000193);
    h = Math.imul(h ^ ((v >>> 8) & 0xff), 0x01000193);
    h = Math.imul(h ^ ((v >>> 16) & 0xff), 0x01000193);
    h = Math.imul(h ^ (v >>> 24), 0x01000193);
  };
  add(Math.round(sound.rate) >>> 0);
  add(sound.channels.length);
  for (const d of sound.channels) {
    const bits = new Uint32Array(d.buffer, d.byteOffset, d.length);
    add(d.length);
    for (let i = 0; i < bits.length; i++) add(bits[i]);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
