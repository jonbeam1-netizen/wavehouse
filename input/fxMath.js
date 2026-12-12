// Pure maths for the pictures of effects (the EQ's curve, the compressor's meter). No DOM, no
// sound, no state: a screen may import it, like input/paramMath.js. The EQ formulas are the same
// long-known shelf and bell shapes the sound engine uses (engine/dsp/fx/common.js biquadShape);
// tools/engine-check.html measures the engine's EQ against eqCurveDb, so the picture cannot drift
// away from the sound without a check failing.

/** The sample rate the curve is worked out for (the real one only matters right at the top). */
export const EQ_PICTURE_RATE = 48000;

/** The lowest and highest frequency an EQ picture shows (Hz). */
export const EQ_PICTURE_LOW = 20;
export const EQ_PICTURE_HIGH = 20000;

/**
 * Biquad numbers [b0, b1, b2, a1, a2] of one EQ band. 'bellMatched' is the bell of the EQ's sound
 * version 2 (item 118b): the same maths as engine/dsp/fx/common.js matchedBell.
 * @param {'low'|'high'|'bell'|'bellMatched'} kind
 * @param {number} hz
 * @param {number} gainDb
 * @param {number} width   bell: octaves. Shelves: how wide the slope is (1 = the plain shelf)
 * @param {number} sr
 * @returns {number[]}
 */
export function eqBandCoefs(kind, hz, gainDb, width, sr) {
  const f = Math.min(Math.max(hz, 10), sr * 0.45);
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f) / sr;
  const cs = Math.cos(w0);
  const sn = Math.sin(w0);
  let b0, b1, b2, a0, a1, a2;
  if (kind === 'bellMatched') {
    const fm = Math.min(Math.max(hz, 10), sr * 0.49);
    const wm = (2 * Math.PI * fm) / sr;
    const G = Math.pow(10, gainDb / 20);
    const Q = 1 / (2 * Math.sinh((Math.LN2 / 2) * Math.max(0.01, width)));
    const q = 1 / (2 * Q * Math.sqrt(G));
    const r = Math.exp(-q * wm);
    const m1 = q <= 1 ? -2 * r * Math.cos(Math.sqrt(1 - q * q) * wm) : -2 * r * Math.cosh(Math.sqrt(q * q - 1) * wm);
    const m2 = r * r;
    const p1 = Math.sin(wm / 2) * Math.sin(wm / 2);
    const p0 = 1 - p1;
    const p2 = 4 * p0 * p1;
    const A0 = (1 + m1 + m2) * (1 + m1 + m2);
    const A1 = (1 - m1 + m2) * (1 - m1 + m2);
    const A2 = -4 * m2;
    const R1 = (A0 * p0 + A1 * p1 + A2 * p2) * G * G;
    const R2 = (-A0 + A1 + 4 * (p0 - p1) * A2) * G * G;
    const B0 = A0;
    const B2 = (R1 - R2 * p1 - B0) / (4 * p1 * p1);
    const B1 = R2 + B0 + 4 * (p1 - p0) * B2;
    const s0 = Math.sqrt(B0), s1 = Math.sqrt(Math.max(0, B1));
    const Wm = (s0 + s1) / 2;
    const n0 = (Wm + Math.sqrt(Math.max(0, Wm * Wm + B2))) / 2;
    return [n0, (s0 - s1) / 2, -B2 / (4 * n0), m1, m2];
  }
  if (kind === 'bell') {
    const alpha = sn * Math.sinh(((Math.LN2 / 2) * width * w0) / sn);
    b0 = 1 + alpha * A; b1 = -2 * cs; b2 = 1 - alpha * A;
    a0 = 1 + alpha / A; a1 = -2 * cs; a2 = 1 - alpha / A;
  } else {
    const alpha = (sn / 2) * Math.SQRT2 * width;
    const sq = 2 * Math.sqrt(A) * alpha;
    if (kind === 'low') {
      b0 = A * ((A + 1) - (A - 1) * cs + sq); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - sq);
      a0 = (A + 1) + (A - 1) * cs + sq; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - sq;
    } else {
      b0 = A * ((A + 1) + (A - 1) * cs + sq); b1 = -2 * A * ((A - 1) + (A + 1) * cs); b2 = A * ((A + 1) + (A - 1) * cs - sq);
      a0 = (A + 1) - (A - 1) * cs + sq; a1 = 2 * ((A - 1) - (A + 1) * cs); a2 = (A + 1) - (A - 1) * cs - sq;
    }
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

/**
 * What a biquad does to a steady tone of one frequency, as a complex number written into out
 * (out[0] the real part, out[1] the other).
 * @param {number[]} c    [b0, b1, b2, a1, a2]
 * @param {number} hz
 * @param {number} sr
 * @param {number[]} out
 * @returns {void}
 */
function biquadAt(c, hz, sr, out) {
  const w = (2 * Math.PI * hz) / sr;
  const c1 = Math.cos(w), s1 = Math.sin(w);
  const c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = c[0] + c[1] * c1 + c[2] * c2;
  const ni = -(c[1] * s1 + c[2] * s2);
  const dr = 1 + c[3] * c1 + c[4] * c2;
  const di = -(c[3] * s1 + c[4] * s2);
  const d = dr * dr + di * di;
  out[0] = (nr * dr + ni * di) / d;
  out[1] = (ni * dr - nr * di) / d;
}

/**
 * The EQ's three bands, ready for eqCurveDb. A band at 0 dB is left out, as the engine skips it.
 * @param {Object<string, number>} p   the EQ effect's params
 * @param {number} [sr]
 * @returns {{bands: number[][], mix: number, sr: number}}
 */
export function eqShape(p, sr) {
  const rate = sr || EQ_PICTURE_RATE;
  /** @type {number[][]} */
  const bands = [];
  if (p.lowGain) bands.push(eqBandCoefs('low', p.lowFreq, p.lowGain, p.lowWidth > 0 ? p.lowWidth : 1, rate));
  if (p.midGain) bands.push(eqBandCoefs(p.gen >= 2 ? 'bellMatched' : 'bell', p.midFreq, p.midGain, p.midWidth, rate));
  if (p.highGain) bands.push(eqBandCoefs('high', p.highFreq, p.highGain, p.highWidth > 0 ? p.highWidth : 1, rate));
  return { bands, mix: p.mix >= 0 ? Math.min(1, p.mix) : 1, sr: rate };
}

/** Scratch for eqCurveDb (no memory is made while a curve is drawn). */
const H = [0, 0];

/**
 * How many dB the whole EQ adds or takes away at one frequency, the mix included.
 * @param {{bands: number[][], mix: number, sr: number}} shape   from eqShape
 * @param {number} hz
 * @returns {number}
 */
export function eqCurveDb(shape, hz) {
  let re = 1, im = 0;
  for (const c of shape.bands) {
    biquadAt(c, hz, shape.sr, H);
    const r = re * H[0] - im * H[1];
    im = re * H[1] + im * H[0];
    re = r;
  }
  // The mix blends the dry sound with the EQ'd one, sample by sample.
  re = 1 + (re - 1) * shape.mix;
  im *= shape.mix;
  return 10 * Math.log10(Math.max(1e-12, re * re + im * im));
}

/**
 * A place 0..1 along the picture for a frequency (a log scale, like every EQ).
 * @param {number} hz
 * @returns {number}
 */
export function eqFreqPos(hz) {
  return Math.log(hz / EQ_PICTURE_LOW) / Math.log(EQ_PICTURE_HIGH / EQ_PICTURE_LOW);
}

/**
 * The frequency at a place 0..1 along the picture.
 * @param {number} pos
 * @returns {number}
 */
export function eqPosFreq(pos) {
  return EQ_PICTURE_LOW * Math.pow(EQ_PICTURE_HIGH / EQ_PICTURE_LOW, pos);
}

/**
 * A gain (1 = untouched) as dB of turn-down, 0 or more.
 * @param {number} gain
 * @returns {number}
 */
export function reductionDb(gain) {
  return gain >= 1 ? 0 : -20 * Math.log10(Math.max(1e-6, gain));
}

// ---- item 118: the effect windows' pictures ----

/**
 * The curve of a distortion character (sound version 2), for its picture: the same curves as
 * engine/dsp/fx/distortion.js distCurve (engine-check group fx118 compares the two).
 * @param {number} mode   0 Soft, 1 Hard, 2 Fold, 3 Crush (a staircase: see distPictureOut), 4 Tube,
 *                        5 Rectify, 6 Fuzz, 7 Warm
 * @param {number} u      the sound after drive and bias
 * @param {any} d2        tuning engine.fx.distortion2
 * @returns {number}
 */
export function distPictureCurve(mode, u, d2) {
  const neg = mode === 6 ? d2.fuzzNeg : d2.tubeNeg;
  switch (mode) {
    case 1: return u > 1 ? 1 : u < -1 ? -1 : u;
    case 2: return Math.sin(u * Math.PI * 0.5);
    case 4: return u >= 0 ? Math.tanh(u) : neg * Math.tanh(u / neg);
    case 5: return Math.tanh(Math.abs(u));
    case 6: return u > 1 ? 1 : u < -neg ? -neg : u;
    case 7: return u / (1 + Math.abs(u));
    default: return Math.tanh(u);
  }
}

/**
 * What a distortion makes of one input value x (-1..1), for its picture: drive, bias, the curve,
 * the curve's own offset taken back (version 2). Crush: the bits its drive leaves.
 * @param {Object<string, number>} p   the effect's params
 * @param {number} x
 * @param {any} d2                     tuning engine.fx.distortion2
 * @param {number[]} crushBits         tuning engine.fx.crushBits
 * @returns {number}
 */
export function distPictureOut(p, x, d2, crushBits) {
  const mode = Math.max(0, Math.min(7, Math.round(p.mode || 0)));
  const drive = Math.max(0, Math.min(1, p.drive || 0));
  if (mode === 3) {
    const bits = crushBits[0] + (crushBits[1] - crushBits[0]) * drive;
    const steps = Math.pow(2, bits - 1);
    return Math.round(x * steps) / steps;
  }
  const top = mode === 2 ? d2.foldDb : mode === 5 ? d2.rectifyDb : d2.driveDb;
  const g = Math.pow(10, (drive * top + (mode === 6 ? d2.fuzzExtraDb : 0)) / 20);
  const b = (Number.isFinite(p.bias) ? p.bias : 0) * d2.biasMax;
  return distPictureCurve(mode, g * x + b, d2) - distPictureCurve(mode, b, d2);
}

/**
 * A compressor's output level for an input level (dB), with its soft knee (the usual quadratic
 * knee), make-up left out.
 * @param {number} inDb
 * @param {number} thr
 * @param {number} ratio
 * @param {number} knee
 * @returns {number}
 */
export function compOutDb(inDb, thr, ratio, knee) {
  const over = inDb - thr;
  const r = Math.max(1, ratio);
  if (knee > 0 && Math.abs(over) <= knee / 2) return inDb + ((1 / r - 1) * (over + knee / 2) * (over + knee / 2)) / (2 * knee);
  return over > 0 ? thr + over / r : inDb;
}

/**
 * The filter effect's response for its picture (dB at hz): the textbook 2-pole shapes (two of them
 * for the 24 dB types), with a resonance peak that grows with Resonance. A picture of the shape,
 * not a measurement of the synth's filter stages.
 * @param {number} mode    0 Low 12, 1 Low 24, 2 High 12, 3 High 24, 4 Band, 5 Notch
 * @param {number} cutoff
 * @param {number} res     0..1
 * @param {number} hz
 * @returns {number}
 */
export function filterPictureDb(mode, cutoff, res, hz) {
  const q = 0.6 + 9 * res * res;
  const w = hz / Math.max(1, cutoff);
  const w2 = w * w;
  const den = (1 - w2) * (1 - w2) + (w / q) * (w / q);
  let mag2;
  if (mode === 0 || mode === 1) mag2 = 1 / den;
  else if (mode === 2 || mode === 3) mag2 = (w2 * w2) / den;
  else if (mode === 4) mag2 = (w / q) * (w / q) / den;
  else mag2 = ((1 - w2) * (1 - w2)) / den;
  const db = 10 * Math.log10(Math.max(1e-12, mag2));
  return mode === 1 || mode === 3 ? 2 * db : db;
}

/**
 * The pump's duck shape (0..1 along the release, 0 = the dip): the same curve as the engine's
 * (engine/dsp/paramMap.js shapeCurve).
 * @param {number} t
 * @param {number} curve   -1..1
 * @returns {number}
 */
export function pumpPictureCurve(t, curve) {
  const c = curve < -1 ? -1 : curve > 1 ? 1 : curve;
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  if (c === 0) return x;
  return Math.pow(x, Math.pow(2, c * 3));
}
