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
 * Biquad numbers [b0, b1, b2, a1, a2] of one EQ band.
 * @param {'low'|'high'|'bell'} kind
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
  if (p.midGain) bands.push(eqBandCoefs('bell', p.midFreq, p.midGain, p.midWidth, rate));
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
