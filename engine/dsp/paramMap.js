// The synth's params as numbered slots, so the sound thread reads typed arrays instead of looking
// up strings for every block. Also the knob maths (real value <-> knob position 0..1). It is the
// same maths as input/paramMath.js (the screens), so a modulation amount of 1 moves the sound
// exactly one full knob turn, the way the knob on screen moves.

/** @typedef {import('../../song/song.js').ParamDef} ParamDef */

export const KIND_NUMBER = 0;
export const KIND_CHOICE = 1;
export const KIND_TOGGLE = 2;

export const CURVE_LIN = 0;
export const CURVE_EXP = 1;
export const CURVE_CUBE = 2;

/**
 * @typedef {Object} ParamMap
 * @property {number} count
 * @property {Object<string, number>} index   param id -> slot
 * @property {ParamDef[]} defs
 * @property {Uint8Array} kind
 * @property {Uint8Array} curve
 * @property {Float64Array} min
 * @property {Float64Array} max
 * @property {Float64Array} logRatio   ln(max / min) for exp params
 * @property {Uint8Array} canMod
 */

/**
 * @param {ParamDef[]} defs
 * @returns {ParamMap}
 */
export function makeParamMap(defs) {
  const count = defs.length;
  /** @type {Object<string, number>} */
  const index = {};
  const kind = new Uint8Array(count);
  const curve = new Uint8Array(count);
  const min = new Float64Array(count);
  const max = new Float64Array(count);
  const logRatio = new Float64Array(count);
  const canMod = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const d = defs[i];
    index[d.id] = i;
    kind[i] = d.kind === 'choice' ? KIND_CHOICE : d.kind === 'toggle' ? KIND_TOGGLE : KIND_NUMBER;
    min[i] = d.min;
    max[i] = d.max;
    if (d.curve === 'exp') {
      // Like the screens: a true log law when the range is above zero, a cubic skew otherwise.
      if (d.min > 0) { curve[i] = CURVE_EXP; logRatio[i] = Math.log(d.max / d.min); } else curve[i] = CURVE_CUBE;
    } else curve[i] = CURVE_LIN;
    canMod[i] = d.mod && kind[i] === KIND_NUMBER ? 1 : 0;
  }
  return { count, index, defs, kind, curve, min, max, logRatio, canMod };
}

/**
 * The slot of a param id. Throws when the data file does not have it, so a renamed param is found
 * at once instead of making a silent synth.
 * @param {ParamMap} map
 * @param {string} id
 * @returns {number}
 */
export function slot(map, id) {
  const i = map.index[id];
  if (i === undefined) throw new Error('synth param missing from data/synthParams.json: ' + id);
  return i;
}

/**
 * Real value -> knob position 0..1.
 * @param {ParamMap} map
 * @param {number} i
 * @param {number} value
 * @returns {number}
 */
export function toKnob(map, i, value) {
  const lo = map.min[i];
  const hi = map.max[i];
  if (hi <= lo) return 0;
  const v = value < lo ? lo : value > hi ? hi : value;
  const c = map.curve[i];
  if (c === CURVE_EXP) return Math.log(v / lo) / map.logRatio[i];
  if (c === CURVE_CUBE) return Math.cbrt((v - lo) / (hi - lo));
  return (v - lo) / (hi - lo);
}

/**
 * Knob position 0..1 -> real value.
 * @param {ParamMap} map
 * @param {number} i
 * @param {number} t
 * @returns {number}
 */
export function fromKnob(map, i, t) {
  const n = t < 0 ? 0 : t > 1 ? 1 : t;
  const lo = map.min[i];
  const c = map.curve[i];
  if (c === CURVE_EXP) return lo * Math.exp(n * map.logRatio[i]);
  if (c === CURVE_CUBE) return lo + (map.max[i] - lo) * n * n * n;
  return lo + (map.max[i] - lo) * n;
}

/**
 * The curve used by envelope stages and LFO segments: the same formula the screens draw
 * (input/paramMath.js shapeCurve). curve 0 is a straight line, above 0 starts slow, below 0 starts fast.
 * @param {number} t      0..1
 * @param {number} curve  -1..1
 * @returns {number}
 */
export function shapeCurve(t, curve) {
  const c = curve < -1 ? -1 : curve > 1 ? 1 : curve;
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  if (c === 0) return x;
  return Math.pow(x, Math.pow(2, c * 3));
}
