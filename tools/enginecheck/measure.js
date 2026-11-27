// Measuring tools for the engine check and the quality audit (silent, on rendered buffers).
//   loudness:  K-weighted (the broadcast loudness filter: a high-frequency lift and a low cut),
//              ungated, over a stretch of time, in LUFS. Needs 48 kHz renders (the filter numbers
//              are the published ones for 48 kHz).
//   aliasing:  a windowed spectrum of a steady note; energy at the note's overtones against
//              energy everywhere else (what is left is mostly folded-back "aliases").
//   clicks:    the biggest sample-to-sample jump near a moment, against the jump the steady
//              sound itself makes.
//   dc:        the average level over a stretch.
import { fft } from '../../engine/tables/builder.js';

/**
 * Runs a biquad over a copy of x (direct form 1).
 * @param {Float32Array|Float64Array} x
 * @param {number[]} b
 * @param {number[]} a
 * @returns {Float64Array}
 */
function biquad(x, b, a) {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v;
    y[i] = v;
  }
  return y;
}

/** K-weighting at 48 kHz: the shelf stage, then the low cut stage. */
const K_SHELF_B = [1.53512485958697, -2.69169618940638, 1.19839281085285];
const K_SHELF_A = [1, -1.69065929318241, 0.73248077421585];
const K_LOW_B = [1, -2, 1];
const K_LOW_A = [1, -1.99004745483398, 0.99007225036621];

/**
 * Loudness in LUFS (ungated) between two times.
 * @param {AudioBuffer} buffer   48 kHz
 * @param {number} from  seconds
 * @param {number} to    seconds
 * @returns {number}
 */
export function loudness(buffer, from, to) {
  const sr = buffer.sampleRate;
  let sum = 0;
  let count = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const z = biquad(biquad(buffer.getChannelData(ch), K_SHELF_B, K_SHELF_A), K_LOW_B, K_LOW_A);
    const a = Math.max(0, Math.round(from * sr));
    const b = Math.min(z.length, Math.round(to * sr));
    let s = 0;
    for (let i = a; i < b; i++) s += z[i] * z[i];
    sum += s / Math.max(1, b - a);
    count = b - a;
  }
  if (count <= 0 || sum <= 0) return -120;
  return -0.691 + 10 * Math.log10(sum);
}

/**
 * The loudest sample in dB between two times (both channels).
 * @param {AudioBuffer} buffer
 * @param {number} [from]
 * @param {number} [to]
 * @returns {number}
 */
export function peakDb(buffer, from, to) {
  const sr = buffer.sampleRate;
  const a = Math.round((from || 0) * sr);
  let p = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const d = buffer.getChannelData(ch);
    const b = to === undefined ? d.length : Math.min(d.length, Math.round(to * sr));
    for (let i = a; i < b; i++) { const v = Math.abs(d[i]); if (v > p) p = v; }
  }
  return p > 0 ? 20 * Math.log10(p) : -120;
}

/**
 * A windowed power spectrum of the left channel starting at `from`.
 * @param {AudioBuffer} buffer
 * @param {number} from   seconds
 * @param {number} size   a power of two
 * @returns {Float64Array} power per bin, bins 0..size/2
 */
export function spectrum(buffer, from, size) {
  const d = buffer.getChannelData(0);
  const a = Math.round(from * buffer.sampleRate);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  // A 4-term Blackman-Harris window: its side lobes are about 92 dB down, so a clean tone does not
  // leak into the bins we count as unwanted.
  for (let i = 0; i < size; i++) {
    const x = (2 * Math.PI * i) / size;
    const w = 0.35875 - 0.48829 * Math.cos(x) + 0.14128 * Math.cos(2 * x) - 0.01168 * Math.cos(3 * x);
    re[i] = (d[a + i] || 0) * w;
  }
  fft(re, im, false);
  const p = new Float64Array(size / 2 + 1);
  for (let k = 0; k <= size / 2; k++) p[k] = re[k] * re[k] + im[k] * im[k];
  return p;
}

/**
 * How far the energy away from a note's overtones sits below the energy at them, in dB (more
 * negative is cleaner). Each overtone k owns the bins from k*fLow to k*fHigh, plus a few bins
 * either side for the window. Bins below 30 Hz are left out.
 * @param {Float64Array} power   from spectrum()
 * @param {number} sampleRate
 * @param {number} size
 * @param {number} fLow    lowest fundamental present (Hz)
 * @param {number} fHigh   highest fundamental present (the same as fLow for one plain note)
 * @param {number} [pad]   extra bins each side (default 4)
 * @returns {number}
 */
export function aliasRatio(power, sampleRate, size, fLow, fHigh, pad) {
  const binHz = sampleRate / size;
  const extra = pad === undefined ? 5 : pad;
  const wanted = new Uint8Array(power.length);
  for (let k = 1; k * fLow < sampleRate / 2; k++) {
    const lo = Math.floor((k * fLow) / binHz) - extra;
    const hi = Math.ceil((k * fHigh) / binHz) + extra;
    for (let b = Math.max(0, lo); b <= Math.min(power.length - 1, hi); b++) wanted[b] = 1;
  }
  let inside = 0;
  let outside = 0;
  const low = Math.ceil(30 / binHz);
  for (let b = low; b < power.length; b++) {
    if (wanted[b]) inside += power[b]; else outside += power[b];
  }
  if (inside <= 0) return 0;
  return 10 * Math.log10(Math.max(1e-30, outside) / inside);
}

/**
 * The biggest jump from one sample to the next between two times.
 * @param {AudioBuffer} buffer
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
export function maxJump(buffer, from, to) {
  const sr = buffer.sampleRate;
  let m = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const d = buffer.getChannelData(ch);
    const a = Math.max(1, Math.round(from * sr));
    const b = Math.min(d.length, Math.round(to * sr));
    for (let i = a; i < b; i++) { const s = Math.abs(d[i] - d[i - 1]); if (s > m) m = s; }
  }
  return m;
}

/**
 * The average level (DC) of the left and right channels between two times, the larger of the two.
 * @param {AudioBuffer} buffer
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
export function dcOffset(buffer, from, to) {
  const sr = buffer.sampleRate;
  let worst = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const d = buffer.getChannelData(ch);
    const a = Math.round(from * sr);
    const b = Math.min(d.length, Math.round(to * sr));
    let s = 0;
    for (let i = a; i < b; i++) s += d[i];
    worst = Math.max(worst, Math.abs(s / Math.max(1, b - a)));
  }
  return worst;
}

/**
 * The share of the energy above a frequency (a rough "harshness" number).
 * @param {Float64Array} power
 * @param {number} sampleRate
 * @param {number} size
 * @param {number} hz
 * @returns {number} 0..1
 */
export function shareAbove(power, sampleRate, size, hz) {
  const cut = Math.round((hz * size) / sampleRate);
  let all = 0, high = 0;
  for (let b = 1; b < power.length; b++) { all += power[b]; if (b >= cut) high += power[b]; }
  return all > 0 ? high / all : 0;
}
