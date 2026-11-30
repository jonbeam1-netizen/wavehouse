// What a filter of the synth does to each frequency, worked out from the filter's own formulas
// (engine/dsp/filter.js), for the response picture. Every type there is built from "state
// variable" stages; a stage with cutoff c and damping k passes a tone at frequency f like this
// (w = tan(pi f / rate) / tan(pi c / rate), j = the square root of -1):
//   low  = 1 / D      band = j w / D      high = -w w / D      with D = 1 - w w + j k w
// which is exact for those stages, not an estimate. Drive (soft clipping) is left out: it adds
// overtones, it does not move the curve. The screens may not import the engine, so the type
// numbers and the knob maths are copied here; tools/engine-check.html compares this file with
// the real filter (group "Synth round", "The filter picture matches the filter").

const LOW12 = 0, LOW24 = 1, HIGH12 = 2, HIGH24 = 3, BAND = 4, NOTCH = 5, COMB = 6, COMB_HOLLOW = 7, DIRTY = 8, VOWEL = 9;
const PEAK = 10, LOW_SHELF = 11, HIGH_SHELF = 12, PHASER = 13, FORMANT = 14;

/**
 * The numbers the picture needs from data/tuning.json "engine".
 * @typedef {Object} FilterNumbers
 * @property {number} filterMinHz
 * @property {number} filterMaxShare
 * @property {number} combMinHz
 * @property {number[][]} vowels
 * @property {number} shelfMaxDb
 * @property {number} peakMaxQ
 * @property {number} shelfMaxQ
 * @property {number} phaserMinOct
 * @property {number} phaserMaxOct
 * @property {number} formantCenter
 */

/** Scratch for one complex number, so nothing is made per point. */
const out = [0, 0];

/**
 * One stage: writes m0 + m1 * band + m2 * low + mh * high into `out` (real, imaginary).
 * @param {number} w
 * @param {number} k
 * @param {number} m0
 * @param {number} m1
 * @param {number} m2
 * @param {number} mh
 * @returns {void}
 */
function stage(w, k, m0, m1, m2, mh) {
  const dr = 1 - w * w;
  const di = k * w;
  const den = dr * dr + di * di || 1e-30;
  // low = (dr - j di) / den;  band = j w low;  high = -w w low
  const lr = dr / den, li = -di / den;
  const br = -w * li, bi = w * lr;
  out[0] = m0 + m1 * br + m2 * lr - mh * w * w * lr;
  out[1] = m1 * bi + m2 * li - mh * w * w * li;
}

/**
 * How loud a tone at `f` comes out of the filter, as a plain factor (1 = unchanged).
 * @param {number} type     the filter type choice
 * @param {number} cutoff   Hz
 * @param {number} res      0..1
 * @param {number} extra    -1..1
 * @param {number} mix      0..1
 * @param {number} f        Hz
 * @param {number} rate     sample rate
 * @param {FilterNumbers} N
 * @returns {number}
 */
export function filterGain(type, cutoff, res, extra, mix, f, rate, N) {
  const maxHz = rate * N.filterMaxShare;
  let hz = cutoff;
  if (!(hz >= N.filterMinHz)) hz = N.filterMinHz;
  if (hz > maxHz) hz = maxHz;
  const r = res < 0 ? 0 : res > 1 ? 1 : res;
  const e = extra < -1 ? -1 : extra > 1 ? 1 : extra;
  const tf = Math.tan((Math.PI * Math.min(f, rate * 0.499)) / rate);
  const g = Math.tan((Math.PI * hz) / rate);
  const w = tf / g;
  let re = 1;
  let im = 0;
  if (type === LOW12 || type === HIGH12 || type === BAND || type === NOTCH) {
    const k = type === BAND ? 1.4 - 1.3 * r : 1.4 - 1.36 * r;
    if (type === LOW12) stage(w, k, 0, 0, 1, 0);
    else if (type === HIGH12) stage(w, k, 0, 0, 0, 1);
    else if (type === BAND) stage(w, k, 0, k, 0, 0);
    else stage(w, k, 1, -k, 0, 0);
    re = out[0]; im = out[1];
  } else if (type === LOW24 || type === HIGH24 || type === DIRTY) {
    const low = type !== HIGH24;
    const kA = type === DIRTY ? 1.6 : 1.848;
    const kB = type === DIRTY ? 0.9 - 0.88 * r : 0.765 - 0.735 * r;
    stage(w, kA, 0, 0, low ? 1 : 0, low ? 0 : 1);
    const ar = out[0], ai = out[1];
    stage(w, kB, 0, 0, low ? 1 : 0, low ? 0 : 1);
    re = ar * out[0] - ai * out[1];
    im = ar * out[1] + ai * out[0];
    if (type === DIRTY) { re *= 1.3; im *= 1.3; }
  } else if (type === VOWEL || type === FORMANT) {
    const vowels = N.vowels;
    let x;
    let shift = 1;
    if (type === VOWEL) {
      const pos = Math.log(hz / 20) / Math.log(1000);
      x = (pos < 0 ? 0 : pos > 1 ? 1 : pos) * (vowels.length - 1);
    } else {
      x = (e + 1) * 0.5 * (vowels.length - 1);
      shift = hz / N.formantCenter;
    }
    const i0 = Math.min(vowels.length - 2, Math.floor(x));
    const t = x - i0;
    const k = 0.3 - 0.24 * r;
    const weights = [1, 0.7, 0.45];
    re = 0; im = 0;
    for (let n = 0; n < 3; n++) {
      let fhz = (vowels[i0][n] + (vowels[i0 + 1][n] - vowels[i0][n]) * t) * shift;
      fhz = Math.min(type === FORMANT ? Math.max(fhz, N.filterMinHz) : fhz, maxHz);
      stage(tf / Math.tan((Math.PI * fhz) / rate), k, 0, 1, 0, 0);
      re += out[0] * weights[n];
      im += out[1] * weights[n];
    }
    re *= k * 1.6; im *= k * 1.6;
  } else if (type === COMB || type === COMB_HOLLOW) {
    const maxDelay = Math.ceil(rate / N.combMinHz) + 2;
    const delay = Math.min(maxDelay, Math.max(2, rate / Math.max(hz, N.combMinHz)));
    const fb = (type === COMB ? 1 : -1) * r * 0.97;
    const a = (2 * Math.PI * f * delay) / rate;
    // y = x + fb * (y, one cycle of the cutoff ago)
    const dr = 1 - fb * Math.cos(a);
    const di = fb * Math.sin(a);
    const den = dr * dr + di * di || 1e-30;
    const og = 1 - Math.abs(fb) * 0.6;
    re = (dr / den) * og; im = (-di / den) * og;
  } else if (type === PEAK || type === LOW_SHELF || type === HIGH_SHELF) {
    const A = Math.pow(10, (e * N.shelfMaxDb) / 40);
    const q = 0.5 * Math.pow((type === PEAK ? N.peakMaxQ : N.shelfMaxQ) / 0.5, r);
    if (type === PEAK) { const k = 1 / (q * A); stage(w, k, 1, k * (A * A - 1), 0, 0); }
    else if (type === LOW_SHELF) { const k = 1 / q; stage(tf / (g / Math.sqrt(A)), k, 1, k * (A - 1), A * A - 1, 0); }
    else { const k = 1 / q; stage(tf / (g * Math.sqrt(A)), k, A * A, k * (1 - A) * A, 1 - A * A, 0); }
    re = out[0]; im = out[1];
  } else if (type === PHASER) {
    const ratio = Math.pow(2, N.phaserMinOct + (N.phaserMaxOct - N.phaserMinOct) * (e + 1) * 0.5);
    const k = 2 - 1.8 * r;
    re = 1; im = 0;
    for (let n = 0; n < 3; n++) {
      const fhz = Math.min(Math.max(hz * Math.pow(ratio, n - 1), N.filterMinHz), maxHz);
      stage(tf / Math.tan((Math.PI * fhz) / rate), k, 1, -2 * k, 0, 0);
      const nr = re * out[0] - im * out[1];
      im = re * out[1] + im * out[0];
      re = nr;
    }
    re = 0.5 * (1 + re); im = 0.5 * im;
  }
  const wet = mix < 0 ? 0 : mix > 1 ? 1 : mix;
  re = 1 + (re - 1) * wet;
  im *= wet;
  return Math.sqrt(re * re + im * im);
}
