// The oscillator's warp formulas, for the wavetable picture: what one cycle looks like after the
// warps. A copy of the maths in engine/dsp/oscillator.js (warpNumber, warp2Number, warpPhase,
// warpLevel, warp2Level): the screens may not import the engine, so the formulas live twice, and
// tools/engine-check.html compares the two (group "Synth round", "The wave picture matches the
// oscillator"). Change one, change the other.

const HALF_PI = Math.PI / 2;

export const WARP_OFF = 0;
const WARP_SYNC = 1;
const WARP_BEND = 2;
const WARP_SQUEEZE = 3;
const WARP_MIRROR = 4;
const WARP_FOLD = 5;
const WARP_FM = 6;
const WARP_PINCH = 7;
const WARP_STEPS = 8;
const WARP_SINEFOLD = 9;
const WARP_DRIVE = 10;

/**
 * What the picture needs to know about one oscillator.
 * @typedef {Object} WarpSpec
 * @property {number} mode      the Warp choice
 * @property {number} amt       its Amount, 0..1
 * @property {number} mode2     the Warp 2 choice
 * @property {number} amt2
 * @property {((p: number) => number)|null} [fm]    the wave FM is taken from (phase 0..1 -> -1..1)
 * @property {number} [fmRatio]  how many cycles of it fit in one cycle of this oscillator
 * @property {number} [ring]     0 off, 1 ring, 2 AM
 * @property {number} [ringAmt]
 * @property {((p: number) => number)|null} [ringWave]
 * @property {number} [ringRatio]
 */

/**
 * @param {number} y
 * @returns {number}
 */
function fold(y) {
  let z = (y + 1) * 0.25;
  z -= Math.floor(z);
  return 1 - Math.abs(4 * z - 2);
}

/**
 * @param {number} x
 * @returns {number}
 */
function clip(x) {
  if (x > 3) return 1;
  if (x < -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

/**
 * @param {number} mode
 * @param {number} amt
 * @param {any} E   data/tuning.json "engine"
 * @returns {number}
 */
export function warpNumber(mode, amt, E) {
  if (mode === WARP_SYNC) return 1 + amt * (E.syncMaxRatio - 1);
  if (mode === WARP_BEND || mode === WARP_PINCH) return 1 + amt * (E.bendMax - 1);
  if (mode === WARP_SQUEEZE) return 0.5 - amt * (0.5 - E.squeezeMin);
  if (mode === WARP_MIRROR) return amt;
  if (mode === WARP_FOLD || mode === WARP_SINEFOLD) return 1 + amt * (E.foldMaxGain - 1);
  if (mode === WARP_FM) return amt * E.fmMaxDepth;
  if (mode === WARP_STEPS) return Math.max(2, Math.round(Math.pow(2, E.stepsMaxBits * (1 - amt))));
  if (mode === WARP_DRIVE) return 1 + amt * (E.warpDriveMax - 1);
  return 0;
}

/**
 * @param {number} mode2
 * @param {number} amt
 * @param {any} E
 * @returns {number}
 */
export function warp2Number(mode2, amt, E) {
  if (mode2 === 1 || mode2 === 2) return 1 + amt * (E.foldMaxGain - 1);
  if (mode2 === 3) return 1 + amt * (E.warpDriveMax - 1);
  if (mode2 === 4) return Math.pow(2, E.crushMaxBits - amt * (E.crushMaxBits - 1)) * 0.5;
  return 0;
}

/**
 * @param {number} mode
 * @param {number} warp
 * @param {number} p
 * @returns {number}
 */
export function warpPhase(mode, warp, p) {
  if (mode === WARP_SYNC) { const q = p * warp; return q - Math.floor(q); }
  if (mode === WARP_BEND) return p / (warp - (warp - 1) * p);
  if (mode === WARP_SQUEEZE) return p < warp ? (p * 0.5) / warp : 0.5 + ((p - warp) * 0.5) / (1 - warp);
  if (mode === WARP_PINCH) {
    if (p < 0.5) { const u = 2 * p; return (0.5 * u) / (warp - (warp - 1) * u); }
    const u = 2 - 2 * p;
    return 1 - (0.5 * u) / (warp - (warp - 1) * u);
  }
  if (mode === WARP_STEPS) return (Math.floor(p * warp) + 0.5) / warp;
  return p;
}

/**
 * @param {number} mode2
 * @param {number} warp2
 * @param {number} s
 * @returns {number}
 */
export function warp2Level(mode2, warp2, s) {
  if (mode2 === 1) return fold(s * warp2);
  if (mode2 === 2) return Math.sin(s * warp2 * HALF_PI);
  if (mode2 === 3) return clip(s * warp2) / clip(warp2);
  if (mode2 === 4) return Math.round(s * warp2) / warp2;
  return s;
}

/**
 * One point of the warped wave.
 * @param {(p: number) => number} wave   the plain wave: phase 0..1 -> -1..1
 * @param {number} p                     0..1
 * @param {WarpSpec} spec
 * @param {any} E
 * @returns {number}
 */
export function warpedValue(wave, p, spec, E) {
  let mode = spec.amt < 1e-4 ? WARP_OFF : spec.mode;
  if (mode === WARP_FM && !spec.fm) mode = WARP_OFF;
  const warp = warpNumber(mode, spec.amt, E);
  let q = p;
  if (mode === WARP_FM && spec.fm) {
    const x = p * (spec.fmRatio || 1);
    q = p + warp * spec.fm(x - Math.floor(x));
    q -= Math.floor(q);
  } else q = warpPhase(mode, warp, p);
  if (q > 0.9999999) q = 0.9999999;
  let s = wave(q);
  if (mode === WARP_MIRROR) s += (wave(p < 0.5 ? 2 * p : 2 - 2 * p) - s) * warp;
  else if (mode === WARP_FOLD) s = fold(s * warp);
  else if (mode === WARP_SINEFOLD) s = Math.sin(s * warp * HALF_PI);
  else if (mode === WARP_DRIVE) s = clip(s * warp) / clip(warp);
  if (spec.mode2 !== 0 && spec.amt2 >= 1e-4) s = warp2Level(spec.mode2, warp2Number(spec.mode2, spec.amt2, E), s);
  if (spec.ring && spec.ringWave && (spec.ringAmt || 0) > 1e-4) {
    const x = p * (spec.ringRatio || 1);
    const m = spec.ringWave(x - Math.floor(x));
    const ra = spec.ringAmt || 0;
    s *= spec.ring === 2 ? 1 - ra * 0.5 + ra * 0.5 * m : 1 - ra + ra * m;
  }
  return s;
}

/**
 * True when the spec changes the wave at all (so the picture can skip the work when it does not).
 * @param {WarpSpec|null|undefined} spec
 * @returns {boolean}
 */
export function isWarped(spec) {
  if (!spec) return false;
  return (spec.mode !== WARP_OFF && spec.amt >= 1e-4) || (spec.mode2 !== 0 && spec.amt2 >= 1e-4) || (!!spec.ring && (spec.ringAmt || 0) > 1e-4);
}
