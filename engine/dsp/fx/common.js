// Small building blocks the effects share: the numbers every effect is made with, a 2x
// up/down sampler (for distortion without harsh aliasing), and the standard shelf and bell
// filter formulas for the EQ.

/**
 * What every effect is made with (one per sound thread).
 * @typedef {Object} FxEnv
 * @property {number} sampleRate
 * @property {number} block               samples in one small block
 * @property {any} fx                     data/tuning.json engine.fx
 * @property {import('../filter.js').FilterContext} filterContext
 * @property {boolean} [panEven]          the song's pan law is the even one (song format 9; the mixer's
 *                                        strips read it when they take their settings; left out = the old one)
 */

/**
 * What an effect may need to know about this block (one object, filled in again every block).
 * @typedef {Object} FxBlock
 * @property {number} bpm
 * @property {number} beatStep          song step at the start of this block (steps are 16th notes)
 * @property {number} stepsPerSample
 * @property {(trackId: string) => number} levelOf   loudest sample of a track in the block before
 */

/**
 * The plain interface every effect has.
 * @typedef {Object} Effect
 * @property {(params: Object<string, number>, link: string) => void} set
 * @property {(L: Float32Array, R: Float32Array, at: number, n: number, ctx: FxBlock) => void} process
 * @property {() => void} reset
 */

/**
 * The zero-order modified Bessel function, for the Kaiser window.
 * @param {number} x
 * @returns {number}
 */
function bessel0(x) {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 40; k++) {
    term *= (x / (2 * k)) * (x / (2 * k));
    sum += term;
    if (term < 1e-12 * sum) break;
  }
  return sum;
}

/**
 * The odd taps of a half-band low-pass filter (a windowed sinc). Tap k is at distance 2k - 1 from
 * the middle; the middle tap is 0.5 and the other even taps are 0, so only these need work.
 * @param {number} count  taps on each side
 * @param {number} beta   Kaiser window shape: higher = deeper stop band, wider slope
 * @returns {Float64Array}
 */
export function halfbandTaps(count, beta) {
  const taps = new Float64Array(count);
  const span = 2 * count - 1;
  let sum = 0;
  for (let k = 1; k <= count; k++) {
    const n = 2 * k - 1;
    const sinc = Math.sin((Math.PI * n) / 2) / ((Math.PI * n) / 2);
    const r = n / (span + 1);
    const w = bessel0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / bessel0(beta);
    taps[k - 1] = 0.5 * sinc * w;
    sum += taps[k - 1];
  }
  // The odd taps on both sides must add up to 0.5, so a steady level passes unchanged.
  for (let k = 0; k < count; k++) taps[k] *= 0.25 / sum;
  return taps;
}

/**
 * Doubles or halves the sample rate of one channel with a half-band filter. up() makes two samples
 * from one; down() makes one from two. Each keeps its own short memory.
 */
export class Halfband {
  /**
   * @param {Float64Array} taps  from halfbandTaps
   */
  constructor(taps) {
    this.taps = taps;
    this.k = taps.length;
    const size = 2 * this.k;
    this.size = size;
    /** written twice, so the newest `size` samples always sit side by side */
    this.buf = new Float64Array(size * 2);
    this.ebuf = new Float64Array(size * 2);
    this.dbuf = new Float64Array(size * 2);
    this.w = 0;
    this.dw = 0;
    /** the two samples up() made */
    this.o0 = 0;
    this.o1 = 0;
  }

  /** @returns {void} */
  reset() {
    this.buf.fill(0);
    this.ebuf.fill(0);
    this.dbuf.fill(0);
    this.w = 0;
    this.dw = 0;
    this.o0 = 0;
    this.o1 = 0;
  }

  /**
   * One sample in, two out (into o0 and o1).
   * @param {number} x
   * @returns {void}
   */
  up(x) {
    const N = this.size;
    const K = this.k;
    const b = this.buf;
    let w = this.w + 1;
    if (w >= N) w = 0;
    this.w = w;
    b[w] = x;
    b[w + N] = x;
    // The newest sample is b[w + N], the oldest kept b[w + 1].
    const c = w + N - K;
    let odd = 0;
    const t = this.taps;
    for (let k = 1; k <= K; k++) odd += t[k - 1] * (b[c + 1 - k] + b[c + k]);
    this.o0 = b[c];
    this.o1 = 2 * odd;
  }

  /**
   * Two samples in (even then odd), one out.
   * @param {number} a
   * @param {number} bOdd
   * @returns {number}
   */
  down(a, bOdd) {
    const N = this.size;
    const K = this.k;
    const o = this.ebuf;
    const e = this.dbuf;
    let w = this.dw + 1;
    if (w >= N) w = 0;
    this.dw = w;
    o[w] = bOdd;
    o[w + N] = bOdd;
    e[w] = a;
    e[w + N] = a;
    const c = w + N - K;
    let sum = 0;
    const t = this.taps;
    for (let k = 1; k <= K; k++) sum += t[k - 1] * (o[c + 1 - k] + o[c + k]);
    return 0.5 * e[c + 1] + sum;
  }
}

/**
 * Biquad numbers b0, b1, b2, a1, a2 (a0 already divided out), written into out[at..at+4].
 * The formulas are the long-known shelf and bell shapes from the audio "cookbook".
 * 'cutLow' and 'cutHigh' are plain 12 dB per octave cuts (they ignore gainDb and widthOct): the
 * first takes away what is below hz, the second what is above.
 * @param {'low'|'high'|'bell'|'cutLow'|'cutHigh'} kind
 * @param {number} hz
 * @param {number} gainDb
 * @param {number} widthOct  bell: its width in octaves. Shelves: how wide the slope is, as a
 *                           multiple of the plain shelf (1 = the plain one, under 1 = steeper
 *                           with a small bump, over 1 = gentler)
 * @param {number} sr
 * @param {Float64Array} out
 * @param {number} at
 * @returns {void}
 */
export function biquadShape(kind, hz, gainDb, widthOct, sr, out, at) {
  const f = Math.min(Math.max(hz, 10), sr * 0.45);
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f) / sr;
  const cs = Math.cos(w0);
  const sn = Math.sin(w0);
  let b0, b1, b2, a0, a1, a2;
  if (kind === 'bell') {
    const alpha = sn * Math.sinh(((Math.LN2 / 2) * widthOct * w0) / sn);
    b0 = 1 + alpha * A; b1 = -2 * cs; b2 = 1 - alpha * A;
    a0 = 1 + alpha / A; a1 = -2 * cs; a2 = 1 - alpha / A;
  } else if (kind === 'cutLow' || kind === 'cutHigh') {
    const alpha = (sn / 2) * Math.SQRT2;
    if (kind === 'cutLow') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2; }
    else { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2; }
    a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha;
  } else {
    // Times 1 is exact, so a width of 1 gives the very same numbers as before widths existed.
    const alpha = (sn / 2) * Math.SQRT2 * widthOct;
    const sq = 2 * Math.sqrt(A) * alpha;
    if (kind === 'low') {
      b0 = A * ((A + 1) - (A - 1) * cs + sq); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - sq);
      a0 = (A + 1) + (A - 1) * cs + sq; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - sq;
    } else {
      b0 = A * ((A + 1) + (A - 1) * cs + sq); b1 = -2 * A * ((A - 1) + (A + 1) * cs); b2 = A * ((A + 1) + (A - 1) * cs - sq);
      a0 = (A + 1) - (A - 1) * cs + sq; a1 = 2 * ((A - 1) - (A + 1) * cs); a2 = (A + 1) - (A - 1) * cs - sq;
    }
  }
  out[at] = b0 / a0; out[at + 1] = b1 / a0; out[at + 2] = b2 / a0; out[at + 3] = a1 / a0; out[at + 4] = a2 / a0;
}

/**
 * A bell whose shape matches the analog bell it is modelled on all the way up to the top (item
 * 118b, the EQ's sound version 2). The usual "cookbook" bell (biquadShape 'bell') is squeezed near
 * the top of the range: a bell at 10 kHz is lopsided and pulled down to 0 dB at the very top. This
 * one puts the poles where the analog bell's are (matched, not warped) and fits the zeros so the
 * level is right at the bottom, at the centre and at the top (the method of M. Vicanek, "Matched
 * Second Order Digital Filters", 2016). Written like biquadShape: b0, b1, b2, a1, a2 into
 * out[at..at+4]. input/fxMath.js eqBandCoefs has the same maths for the picture.
 * @param {number} hz
 * @param {number} gainDb
 * @param {number} widthOct   width in octaves (as the cookbook bell's)
 * @param {number} sr
 * @param {Float64Array} out
 * @param {number} at
 * @returns {void}
 */
export function matchedBell(hz, gainDb, widthOct, sr, out, at) {
  const f = Math.min(Math.max(hz, 10), sr * 0.49);
  const w0 = (2 * Math.PI * f) / sr;
  const G = Math.pow(10, gainDb / 20);
  const Q = 1 / (2 * Math.sinh((Math.LN2 / 2) * Math.max(0.01, widthOct)));
  // Poles: those of the analog bell, s^2 + s w0 / (Q sqrt G) + w0^2, mapped by z = e^(sT).
  const q = 1 / (2 * Q * Math.sqrt(G));
  const r = Math.exp(-q * w0);
  const a1 = q <= 1 ? -2 * r * Math.cos(Math.sqrt(1 - q * q) * w0) : -2 * r * Math.cosh(Math.sqrt(q * q - 1) * w0);
  const a2 = r * r;
  // Zeros: fitted so the level matches the analog bell's at 0 Hz, at the centre and at the top.
  const p1 = Math.sin(w0 / 2) * Math.sin(w0 / 2);
  const p0 = 1 - p1;
  const p2 = 4 * p0 * p1;
  const A0 = (1 + a1 + a2) * (1 + a1 + a2);
  const A1 = (1 - a1 + a2) * (1 - a1 + a2);
  const A2 = -4 * a2;
  const R1 = (A0 * p0 + A1 * p1 + A2 * p2) * G * G;
  const R2 = (-A0 + A1 + 4 * (p0 - p1) * A2) * G * G;
  const B0 = A0;
  const B2 = (R1 - R2 * p1 - B0) / (4 * p1 * p1);
  const B1 = R2 + B0 + 4 * (p1 - p0) * B2;
  const s0 = Math.sqrt(B0), s1 = Math.sqrt(Math.max(0, B1));
  const W = (s0 + s1) / 2;
  const b0 = (W + Math.sqrt(Math.max(0, W * W + B2))) / 2;
  out[at] = b0; out[at + 1] = (s0 - s1) / 2; out[at + 2] = -B2 / (4 * b0); out[at + 3] = a1; out[at + 4] = a2;
}

/**
 * Runs one biquad over a block of one channel, in place.
 * @param {Float32Array|Float64Array} buf
 * @param {number} at
 * @param {number} n
 * @param {Float64Array} c      coefficients at c[ci..ci+4]
 * @param {number} ci
 * @param {Float64Array} z      memory at z[zi], z[zi+1]
 * @param {number} zi
 * @returns {void}
 */
export function biquadRun(buf, at, n, c, ci, z, zi) {
  const b0 = c[ci], b1 = c[ci + 1], b2 = c[ci + 2], a1 = c[ci + 3], a2 = c[ci + 4];
  let z1 = z[zi], z2 = z[zi + 1];
  for (let i = at; i < at + n; i++) {
    const x = buf[i];
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    buf[i] = y;
  }
  z[zi] = Math.abs(z1) > 1e-20 && z1 === z1 ? z1 : 0;
  z[zi + 1] = Math.abs(z2) > 1e-20 && z2 === z2 ? z2 : 0;
}

/**
 * A knob value glides to its goal: the share of the way to move in one block of n samples.
 * @param {number} n
 * @param {number} sampleRate
 * @param {number} ms
 * @returns {number}
 */
export function glideShare(n, sampleRate, ms) {
  return 1 - Math.exp(-n / Math.max(1, (ms * sampleRate) / 1000));
}

/**
 * dB to a gain.
 * @param {number} db
 * @returns {number}
 */
export function dbToGain(db) {
  return Math.pow(10, db / 20);
}

/**
 * How loud the dry and the effect are at a mix setting: both stay at full up to the middle,
 * so 50% is "all of both", 0% is dry only and 100% is the effect only.
 * @param {number} mix
 * @param {Float64Array} out  out[0] dry, out[1] wet
 * @returns {void}
 */
export function mixGains(mix, out) {
  const m = mix < 0 ? 0 : mix > 1 ? 1 : mix;
  out[0] = Math.min(1, 2 * (1 - m));
  out[1] = Math.min(1, 2 * m);
}
