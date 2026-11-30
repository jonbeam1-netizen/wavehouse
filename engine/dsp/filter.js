// The synth's filters, stereo, one block at a time. Most types are built from one "state variable"
// filter stage (the zero-delay kind), which stays stable at any cutoff and resonance: the numbers
// it keeps can never run away, whatever the knobs say. Cutoff and resonance are worked out once
// per block by the voice; the loops below only do the per-sample work.

export const FILTER_LOW12 = 0;
export const FILTER_LOW24 = 1;
export const FILTER_HIGH12 = 2;
export const FILTER_HIGH24 = 3;
export const FILTER_BAND = 4;
export const FILTER_NOTCH = 5;
export const FILTER_COMB = 6;
export const FILTER_COMB_HOLLOW = 7;
export const FILTER_DIRTY = 8;
export const FILTER_VOWEL = 9;
export const FILTER_PEAK = 10;
export const FILTER_LOW_SHELF = 11;
export const FILTER_HIGH_SHELF = 12;
export const FILTER_PHASER = 13;
export const FILTER_FORMANT = 14;

const MODE_LOW = 0;
const MODE_HIGH = 1;
const MODE_BAND = 2;
const MODE_NOTCH = 3;

/** Numbers this small are set to 0, so the PC never slows down on "denormal" tiny numbers. */
const TINY = 1e-20;

/**
 * The fixed numbers the filters need (from data/tuning.json, "engine").
 * @typedef {Object} FilterContext
 * @property {number} sampleRate
 * @property {number} minHz
 * @property {number} maxHz
 * @property {number} driveMax
 * @property {number} combMinHz
 * @property {number[][]} vowels   [F1, F2, F3] in Hz, dark to bright
 * @property {number} shelfMaxDb    the most the peak and shelf types boost or cut
 * @property {number} peakMaxQ      how sharp the peak gets at full resonance
 * @property {number} shelfMaxQ     how sharp a shelf's corner gets at full resonance
 * @property {number} phaserMinOct  the phaser's stages at their closest, in octaves
 * @property {number} phaserMaxOct  and at their widest
 * @property {number} formantCenter the cutoff at which the formant type's vowels sit at their natural pitch
 */

/** What one filter of one voice remembers between blocks. */
export class FilterState {
  constructor() {
    /** stage memory: 3 stages x 2 numbers x 2 channels */
    this.s = new Float64Array(12);
    /** @type {Float32Array|null} comb delay lines, left then right (made only for patches that use a comb) */
    this.comb = null;
    this.combLength = 0;
    this.combPos = 0;
  }

  /** @returns {void} */
  reset() {
    this.s.fill(0);
    if (this.comb) this.comb.fill(0);
    this.combPos = 0;
  }

  /**
   * Makes the comb delay lines. Called from a message handler, never while making sound.
   * @param {number} length
   * @returns {void}
   */
  ensureComb(length) {
    if (this.comb && this.combLength >= length) return;
    this.comb = new Float32Array(length * 2);
    this.combLength = length;
    this.combPos = 0;
  }
}

/**
 * A soft clipper: like tanh, but cheap. Stays at +-1 past +-3.
 * @param {number} x
 * @returns {number}
 */
export function softClip(x) {
  if (x > 3) return 1;
  if (x < -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

/**
 * One state variable filter stage over a block, in place.
 * @param {Float32Array} buf
 * @param {number} n
 * @param {Float64Array} s
 * @param {number} at    where this stage's two numbers sit in s
 * @param {number} g     tan(pi * cutoff / sampleRate)
 * @param {number} k     damping: 2 is no resonance, near 0 rings
 * @param {number} mode  MODE_LOW, MODE_HIGH, MODE_BAND or MODE_NOTCH
 * @returns {void}
 */
function stage(buf, n, s, at, g, k, mode) {
  const a1 = 1 / (1 + g * (g + k));
  const a2 = g * a1;
  const a3 = g * a2;
  let ic1 = s[at];
  let ic2 = s[at + 1];
  if (mode === MODE_LOW) {
    for (let i = 0; i < n; i++) {
      const v3 = buf[i] - ic2;
      const v1 = a1 * ic1 + a2 * v3;
      const v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1;
      ic2 = 2 * v2 - ic2;
      buf[i] = v2;
    }
  } else if (mode === MODE_HIGH) {
    for (let i = 0; i < n; i++) {
      const v0 = buf[i];
      const v3 = v0 - ic2;
      const v1 = a1 * ic1 + a2 * v3;
      const v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1;
      ic2 = 2 * v2 - ic2;
      buf[i] = v0 - k * v1 - v2;
    }
  } else if (mode === MODE_BAND) {
    for (let i = 0; i < n; i++) {
      const v3 = buf[i] - ic2;
      const v1 = a1 * ic1 + a2 * v3;
      const v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1;
      ic2 = 2 * v2 - ic2;
      buf[i] = k * v1;
    }
  } else {
    for (let i = 0; i < n; i++) {
      const v0 = buf[i];
      const v3 = v0 - ic2;
      const v1 = a1 * ic1 + a2 * v3;
      const v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1;
      ic2 = 2 * v2 - ic2;
      buf[i] = v0 - k * v1;
    }
  }
  if (!(ic1 > TINY || ic1 < -TINY)) ic1 = 0;
  if (!(ic2 > TINY || ic2 < -TINY)) ic2 = 0;
  s[at] = ic1;
  s[at + 1] = ic2;
}

/**
 * One state variable stage whose output is a mix of the input, its band and its low part
 * (peak and shelf types): out = m0 * input + m1 * band + m2 * low.
 * @param {Float32Array} buf
 * @param {number} n
 * @param {Float64Array} s
 * @param {number} at
 * @param {number} g
 * @param {number} k
 * @param {number} m0
 * @param {number} m1
 * @param {number} m2
 * @returns {void}
 */
function stageMix(buf, n, s, at, g, k, m0, m1, m2) {
  const a1 = 1 / (1 + g * (g + k));
  const a2 = g * a1;
  const a3 = g * a2;
  let ic1 = s[at];
  let ic2 = s[at + 1];
  for (let i = 0; i < n; i++) {
    const v0 = buf[i];
    const v3 = v0 - ic2;
    const v1 = a1 * ic1 + a2 * v3;
    const v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2 * v1 - ic1;
    ic2 = 2 * v2 - ic2;
    buf[i] = m0 * v0 + m1 * v1 + m2 * v2;
  }
  if (!(ic1 > TINY || ic1 < -TINY)) ic1 = 0;
  if (!(ic2 > TINY || ic2 < -TINY)) ic2 = 0;
  s[at] = ic1;
  s[at + 1] = ic2;
}

/**
 * The phaser type: three stages that pass every tone but turn its phase, one after the other,
 * mixed half and half with the sound itself. Where the turned copy is upside down the two cancel:
 * three notches that move with the cutoff.
 * @param {Float32Array} buf
 * @param {number} n
 * @param {Float64Array} s
 * @param {number} at
 * @param {Float64Array} g3   g of each of the 3 stages
 * @param {number} k
 * @returns {void}
 */
function phaserStages(buf, n, s, at, g3, k) {
  const g0 = g3[0], g1 = g3[1], g2 = g3[2];
  const p1 = 1 / (1 + g0 * (g0 + k)), q1 = 1 / (1 + g1 * (g1 + k)), r1 = 1 / (1 + g2 * (g2 + k));
  const p2 = g0 * p1, q2 = g1 * q1, r2 = g2 * r1;
  const p3 = g0 * p2, q3 = g1 * q2, r3 = g2 * r2;
  let a1 = s[at], a2 = s[at + 1], b1 = s[at + 2], b2 = s[at + 3], c1 = s[at + 4], c2 = s[at + 5];
  const k2 = 2 * k;
  for (let i = 0; i < n; i++) {
    const x = buf[i];
    let v3 = x - a2;
    let v1 = p1 * a1 + p2 * v3;
    let v2 = a2 + p2 * a1 + p3 * v3;
    a1 = 2 * v1 - a1; a2 = 2 * v2 - a2;
    let y = x - k2 * v1;
    v3 = y - b2;
    v1 = q1 * b1 + q2 * v3;
    v2 = b2 + q2 * b1 + q3 * v3;
    b1 = 2 * v1 - b1; b2 = 2 * v2 - b2;
    y -= k2 * v1;
    v3 = y - c2;
    v1 = r1 * c1 + r2 * v3;
    v2 = c2 + r2 * c1 + r3 * v3;
    c1 = 2 * v1 - c1; c2 = 2 * v2 - c2;
    y -= k2 * v1;
    buf[i] = 0.5 * (x + y);
  }
  s[at] = Math.abs(a1) > TINY ? a1 : 0; s[at + 1] = Math.abs(a2) > TINY ? a2 : 0;
  s[at + 2] = Math.abs(b1) > TINY ? b1 : 0; s[at + 3] = Math.abs(b2) > TINY ? b2 : 0;
  s[at + 4] = Math.abs(c1) > TINY ? c1 : 0; s[at + 5] = Math.abs(c2) > TINY ? c2 : 0;
}

// The numbers the peak, shelf, phaser and formant types work with, from the knobs. Each in one
// place, so the filter and the response picture on screen (view/synth/filterMath.js keeps a copy)
// agree. `extra` is the type's extra knob, -1..1.

/**
 * The boost or cut of the peak and shelf types, as the fourth root of the power gain.
 * @param {number} extra  -1..1
 * @param {FilterContext} ctx
 * @returns {number}
 */
export function shapeGain(extra, ctx) {
  const e = extra < -1 ? -1 : extra > 1 ? 1 : extra;
  return Math.pow(10, (e * ctx.shelfMaxDb) / 40);
}

/**
 * How sharp the peak or the shelf's corner is, from the resonance knob.
 * @param {number} type
 * @param {number} res  0..1
 * @param {FilterContext} ctx
 * @returns {number}
 */
export function shapeQ(type, res, ctx) {
  return 0.5 * Math.pow((type === FILTER_PEAK ? ctx.peakMaxQ : ctx.shelfMaxQ) / 0.5, res);
}

/**
 * How far apart the phaser's three stages sit (each this many times the one before).
 * @param {number} extra  -1..1
 * @param {FilterContext} ctx
 * @returns {number}
 */
export function phaserRatio(extra, ctx) {
  const e = extra < -1 ? -1 : extra > 1 ? 1 : extra;
  return Math.pow(2, ctx.phaserMinOct + (ctx.phaserMaxOct - ctx.phaserMinOct) * (e + 1) * 0.5);
}

/**
 * The "dirty low" type: two low-pass stages with soft clipping inside, so it growls when pushed
 * and can never blow up.
 * @param {Float32Array} buf
 * @param {number} n
 * @param {Float64Array} s
 * @param {number} at
 * @param {number} g
 * @param {number} k
 * @param {number} push   input gain
 * @returns {void}
 */
function dirtyStages(buf, n, s, at, g, k, push) {
  const kA = 1.6;
  const aA1 = 1 / (1 + g * (g + kA));
  const aA2 = g * aA1;
  const aA3 = g * aA2;
  const aB1 = 1 / (1 + g * (g + k));
  const aB2 = g * aB1;
  const aB3 = g * aB2;
  let a1 = s[at];
  let a2 = s[at + 1];
  let b1 = s[at + 2];
  let b2 = s[at + 3];
  for (let i = 0; i < n; i++) {
    const x = softClip(buf[i] * push);
    const v3 = x - a2;
    const v1 = aA1 * a1 + aA2 * v3;
    const v2 = a2 + aA2 * a1 + aA3 * v3;
    a1 = 2 * v1 - a1;
    a2 = 2 * v2 - a2;
    const y = softClip(v2 * 1.3);
    const w3 = y - b2;
    const w1 = aB1 * b1 + aB2 * w3;
    const w2 = b2 + aB2 * b1 + aB3 * w3;
    b1 = softClip(2 * w1 - b1);
    b2 = 2 * w2 - b2;
    buf[i] = w2;
  }
  s[at] = Math.abs(a1) > TINY ? a1 : 0;
  s[at + 1] = Math.abs(a2) > TINY ? a2 : 0;
  s[at + 2] = Math.abs(b1) > TINY ? b1 : 0;
  s[at + 3] = Math.abs(b2) > TINY ? b2 : 0;
}

/**
 * Three band-pass stages at vowel-like peaks, added together.
 * @param {Float32Array} buf
 * @param {number} n
 * @param {Float64Array} s
 * @param {number} at
 * @param {Float64Array} g3   g of each of the 3 peaks
 * @param {number} k
 * @returns {void}
 */
function vowelStages(buf, n, s, at, g3, k) {
  const g0 = g3[0], g1 = g3[1], g2 = g3[2];
  const p1 = 1 / (1 + g0 * (g0 + k)), q1 = 1 / (1 + g1 * (g1 + k)), r1 = 1 / (1 + g2 * (g2 + k));
  const p2 = g0 * p1, q2 = g1 * q1, r2 = g2 * r1;
  const p3 = g0 * p2, q3 = g1 * q2, r3 = g2 * r2;
  let a1 = s[at], a2 = s[at + 1], b1 = s[at + 2], b2 = s[at + 3], c1 = s[at + 4], c2 = s[at + 5];
  const out = k * 1.6;
  for (let i = 0; i < n; i++) {
    const x = buf[i];
    let v3 = x - a2;
    let v1 = p1 * a1 + p2 * v3;
    let v2 = a2 + p2 * a1 + p3 * v3;
    a1 = 2 * v1 - a1; a2 = 2 * v2 - a2;
    let y = v1;
    v3 = x - b2;
    v1 = q1 * b1 + q2 * v3;
    v2 = b2 + q2 * b1 + q3 * v3;
    b1 = 2 * v1 - b1; b2 = 2 * v2 - b2;
    y += v1 * 0.7;
    v3 = x - c2;
    v1 = r1 * c1 + r2 * v3;
    v2 = c2 + r2 * c1 + r3 * v3;
    c1 = 2 * v1 - c1; c2 = 2 * v2 - c2;
    y += v1 * 0.45;
    buf[i] = y * out;
  }
  s[at] = Math.abs(a1) > TINY ? a1 : 0; s[at + 1] = Math.abs(a2) > TINY ? a2 : 0;
  s[at + 2] = Math.abs(b1) > TINY ? b1 : 0; s[at + 3] = Math.abs(b2) > TINY ? b2 : 0;
  s[at + 4] = Math.abs(c1) > TINY ? c1 : 0; s[at + 5] = Math.abs(c2) > TINY ? c2 : 0;
}

/**
 * A comb: the sound plus a copy of itself one cycle of the cutoff later, fed back.
 * @param {Float32Array} buf
 * @param {number} n
 * @param {FilterState} st
 * @param {number} channel  0 left, 1 right
 * @param {number} delay    in samples (2 or more, fractions allowed)
 * @param {number} fb       feedback -0.97..0.97
 * @returns {number} the place in the line after this block
 */
function combLine(buf, n, st, channel, delay, fb) {
  const line = /** @type {Float32Array} */ (st.comb);
  const len = st.combLength;
  const base = channel * len;
  let pos = st.combPos;
  const whole = delay | 0;
  const part = delay - whole;
  const outGain = 1 - Math.abs(fb) * 0.6;
  for (let i = 0; i < n; i++) {
    let r0 = pos - whole;
    if (r0 < 0) r0 += len;
    let r1 = r0 - 1;
    if (r1 < 0) r1 += len;
    const d = line[base + r0] + (line[base + r1] - line[base + r0]) * part;
    const y = buf[i] + fb * d;
    // Soft clipping on what goes back in keeps a high feedback from ever running away.
    line[base + pos] = softClip(y * 0.5) * 2;
    buf[i] = y * outGain;
    pos++;
    if (pos >= len) pos = 0;
  }
  return pos;
}

/**
 * Runs one filter over a stereo block, in place.
 * @param {FilterState} st
 * @param {number} type     one of the FILTER_ numbers
 * @param {Float32Array} L
 * @param {Float32Array} R
 * @param {number} n
 * @param {number} cutoff   Hz
 * @param {number} res      0..1
 * @param {number} drive    0..1
 * @param {number} mix      0..1
 * @param {FilterContext} ctx
 * @param {Float32Array} dryL  scratch
 * @param {Float32Array} dryR  scratch
 * @param {Float64Array} g3    scratch, 3 numbers
 * @param {number} [extra]     -1..1, the extra knob (peak and shelf gain, phaser spread, formant vowel)
 * @returns {void}
 */
export function runFilter(st, type, L, R, n, cutoff, res, drive, mix, ctx, dryL, dryR, g3, extra) {
  const sr = ctx.sampleRate;
  let hz = cutoff;
  if (!(hz >= ctx.minHz)) hz = ctx.minHz;
  if (hz > ctx.maxHz) hz = ctx.maxHz;
  const r = res < 0 ? 0 : res > 1 ? 1 : res;
  const wet = mix < 0 ? 0 : mix > 1 ? 1 : mix;
  if (wet < 1) {
    for (let i = 0; i < n; i++) { dryL[i] = L[i]; dryR[i] = R[i]; }
  }
  const push = 1 + (drive > 0 ? drive : 0) * (ctx.driveMax - 1);
  if (push > 1.001 && type !== FILTER_DIRTY) {
    const after = 1 / Math.sqrt(push);
    for (let i = 0; i < n; i++) {
      L[i] = softClip(L[i] * push) * after;
      R[i] = softClip(R[i] * push) * after;
    }
  }
  const g = Math.tan((Math.PI * hz) / sr);
  const s = st.s;
  if (type === FILTER_LOW12 || type === FILTER_HIGH12 || type === FILTER_BAND || type === FILTER_NOTCH) {
    const k = type === FILTER_BAND ? 1.4 - 1.3 * r : 1.4 - 1.36 * r;
    const mode = type === FILTER_LOW12 ? MODE_LOW : type === FILTER_HIGH12 ? MODE_HIGH : type === FILTER_BAND ? MODE_BAND : MODE_NOTCH;
    stage(L, n, s, 0, g, k, mode);
    stage(R, n, s, 2, g, k, mode);
  } else if (type === FILTER_LOW24 || type === FILTER_HIGH24) {
    // Two stages: the first fixed and gentle, the second carries the resonance.
    const mode = type === FILTER_LOW24 ? MODE_LOW : MODE_HIGH;
    const kB = 0.765 - 0.735 * r;
    stage(L, n, s, 0, g, 1.848, mode);
    stage(L, n, s, 4, g, kB, mode);
    stage(R, n, s, 2, g, 1.848, mode);
    stage(R, n, s, 6, g, kB, mode);
  } else if (type === FILTER_DIRTY) {
    const kB = 0.9 - 0.88 * r;
    dirtyStages(L, n, s, 0, g, kB, push);
    dirtyStages(R, n, s, 4, g, kB, push);
  } else if (type === FILTER_VOWEL) {
    // The cutoff knob walks through the vowels from dark to bright.
    const vowels = ctx.vowels;
    const pos = Math.log(hz / 20) / Math.log(1000);
    const x = (pos < 0 ? 0 : pos > 1 ? 1 : pos) * (vowels.length - 1);
    const i0 = Math.min(vowels.length - 2, x | 0);
    const t = x - i0;
    for (let f = 0; f < 3; f++) {
      const fhz = vowels[i0][f] + (vowels[i0 + 1][f] - vowels[i0][f]) * t;
      g3[f] = Math.tan((Math.PI * Math.min(fhz, ctx.maxHz)) / sr);
    }
    const k = 0.3 - 0.24 * r;
    vowelStages(L, n, s, 0, g3, k);
    vowelStages(R, n, s, 6, g3, k);
  } else if (type === FILTER_COMB || type === FILTER_COMB_HOLLOW) {
    if (st.comb) {
      const delay = Math.min(st.combLength - 2, Math.max(2, sr / Math.max(hz, ctx.combMinHz)));
      const fb = (type === FILTER_COMB ? 1 : -1) * r * 0.97;
      // Both channels start at the same place in their lines; the place moves on once per block.
      combLine(L, n, st, 0, delay, fb);
      st.combPos = combLine(R, n, st, 1, delay, fb);
    }
  } else if (type === FILTER_PEAK || type === FILTER_LOW_SHELF || type === FILTER_HIGH_SHELF) {
    // A boost or cut around (peak), below (low shelf) or above (high shelf) the cutoff.
    const A = shapeGain(extra || 0, ctx);
    const q = shapeQ(type, r, ctx);
    if (type === FILTER_PEAK) {
      const k = 1 / (q * A);
      const m1 = k * (A * A - 1);
      stageMix(L, n, s, 0, g, k, 1, m1, 0);
      stageMix(R, n, s, 2, g, k, 1, m1, 0);
    } else if (type === FILTER_LOW_SHELF) {
      const gs = g / Math.sqrt(A);
      const k = 1 / q;
      stageMix(L, n, s, 0, gs, k, 1, k * (A - 1), A * A - 1);
      stageMix(R, n, s, 2, gs, k, 1, k * (A - 1), A * A - 1);
    } else {
      const gs = g * Math.sqrt(A);
      const k = 1 / q;
      stageMix(L, n, s, 0, gs, k, A * A, k * (1 - A) * A, 1 - A * A);
      stageMix(R, n, s, 2, gs, k, A * A, k * (1 - A) * A, 1 - A * A);
    }
  } else if (type === FILTER_PHASER) {
    const ratio = phaserRatio(extra || 0, ctx);
    for (let f = 0; f < 3; f++) {
      const fhz = hz * Math.pow(ratio, f - 1);
      g3[f] = Math.tan((Math.PI * Math.min(Math.max(fhz, ctx.minHz), ctx.maxHz)) / sr);
    }
    const k = 2 - 1.8 * r;
    phaserStages(L, n, s, 0, g3, k);
    phaserStages(R, n, s, 6, g3, k);
  } else if (type === FILTER_FORMANT) {
    // The extra knob walks through the vowels; the cutoff moves all three peaks up or down
    // together (a bigger or a smaller mouth).
    const vowels = ctx.vowels;
    const e = extra === undefined ? 0 : extra < -1 ? -1 : extra > 1 ? 1 : extra;
    const x = (e + 1) * 0.5 * (vowels.length - 1);
    const i0 = Math.min(vowels.length - 2, x | 0);
    const t = x - i0;
    const shift = hz / ctx.formantCenter;
    for (let f = 0; f < 3; f++) {
      const fhz = (vowels[i0][f] + (vowels[i0 + 1][f] - vowels[i0][f]) * t) * shift;
      g3[f] = Math.tan((Math.PI * Math.min(Math.max(fhz, ctx.minHz), ctx.maxHz)) / sr);
    }
    const k = 0.3 - 0.24 * r;
    vowelStages(L, n, s, 0, g3, k);
    vowelStages(R, n, s, 6, g3, k);
  }
  if (wet < 1) {
    for (let i = 0; i < n; i++) {
      L[i] = dryL[i] + (L[i] - dryL[i]) * wet;
      R[i] = dryR[i] + (R[i] - dryR[i]) * wet;
    }
  }
  // A bad number (from a bad input) must not stay in the filter's memory forever.
  for (let i = 0; i < 12; i++) {
    if (!(s[i] === s[i]) || s[i] > 1e6 || s[i] < -1e6) { st.reset(); break; }
  }
}
