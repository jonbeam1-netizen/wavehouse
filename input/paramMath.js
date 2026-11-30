// Knob maths: turning a value in real units into a knob position (0..1) and back, using the
// ParamDef's curve. One small pure module, so the input layer (which works out new values from a
// drag) and the views (which draw the arc) can never disagree. No DOM, no devices.
//
// Curves:
//   'lin'  straight line from min to max.
//   'exp'  equal knob travel for equal ratios (Hz, ms). Needs min > 0; when min is 0 or below it
//          falls back to a cubic skew, which still gives the low end most of the travel.
//   'gain' a fader law for gain values shown in dB (mixer volume). Not a ParamDef curve: the mixer
//          fader view sets it, because the song stores volume as gain (0..1.5), not as dB.
//
// Shape curves (LFO segments and envelope stages) also live here, so the engine can copy the one
// formula the screens draw: see shapeCurve().

/**
 * The parts of a ParamDef this module needs.
 * @typedef {Object} ParamLike
 * @property {'number'|'choice'|'toggle'} [kind]
 * @property {number} [min]
 * @property {number} [max]
 * @property {number} [default]
 * @property {string} [curve]     'lin' | 'exp' | 'gain'
 * @property {number} [step]      optional: values snap to this step (not in the contract yet)
 * @property {string[]} [choices]
 */

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * The real range of a param. A choice without min/max runs over its list; a toggle is 0..1.
 * @param {ParamLike} def
 * @returns {{min: number, max: number}}
 */
export function rangeOf(def) {
  if (def.kind === 'toggle') return { min: 0, max: 1 };
  if (def.kind === 'choice') {
    const count = def.choices ? def.choices.length : 0;
    const min = def.min !== undefined ? def.min : 0;
    const max = def.max !== undefined ? def.max : Math.max(0, count - 1);
    return { min, max };
  }
  return { min: def.min !== undefined ? def.min : 0, max: def.max !== undefined ? def.max : 1 };
}

/**
 * True when the knob should draw its arc from the middle (a pan or a detune that goes both ways).
 * @param {ParamLike} def
 * @returns {boolean}
 */
export function isBipolar(def) {
  const r = rangeOf(def);
  return def.kind === 'number' && r.min < 0 && r.max > 0 && def.curve !== 'exp';
}

/**
 * Value in real units -> knob position 0..1.
 * @param {number} value
 * @param {ParamLike} def
 * @returns {number}
 */
export function toNorm(value, def) {
  const { min, max } = rangeOf(def);
  if (max <= min) return 0;
  const v = clamp(value, min, max);
  if (def.curve === 'exp') {
    if (min > 0) return Math.log(v / min) / Math.log(max / min);
    return Math.cbrt((v - min) / (max - min));
  }
  if (def.curve === 'gain') return Math.cbrt(v / max);
  return (v - min) / (max - min);
}

/**
 * Knob position 0..1 -> value in real units (not snapped; see snapValue).
 * @param {number} norm
 * @param {ParamLike} def
 * @returns {number}
 */
export function fromNorm(norm, def) {
  const { min, max } = rangeOf(def);
  const n = clamp(norm, 0, 1);
  if (def.curve === 'exp') {
    if (min > 0) return min * Math.pow(max / min, n);
    return min + (max - min) * n * n * n;
  }
  if (def.curve === 'gain') return max * n * n * n;
  return min + (max - min) * n;
}

/**
 * Clamps a value to its range and rounds it where the param only takes whole steps.
 * @param {number} value
 * @param {ParamLike} def
 * @returns {number}
 */
export function snapValue(value, def) {
  const { min, max } = rangeOf(def);
  let v = clamp(value, min, max);
  if (def.kind === 'choice' || def.kind === 'toggle') v = Math.round(v);
  else if (def.step && def.step > 0) v = clamp(min + Math.round((v - min) / def.step) * def.step, min, max);
  return v;
}

/**
 * True when the knob moves in whole steps (choices, toggles, or a param with a step), so a drag
 * should count steps instead of sliding smoothly.
 * @param {ParamLike} def
 * @returns {boolean}
 */
export function isStepped(def) {
  return def.kind === 'choice' || def.kind === 'toggle';
}

/**
 * The default value, snapped. A missing default means the bottom of the range.
 * @param {ParamLike} def
 * @returns {number}
 */
export function defaultOf(def) {
  return snapValue(def.default !== undefined ? def.default : rangeOf(def).min, def);
}

/**
 * The curve used by LFO segments and envelope stages: how far along (0..1) the move is at time t.
 * curve 0 is a straight line; curve > 0 starts slow and ends fast; curve < 0 starts fast.
 * At the ends (curve +-1) the power is 8 or 1/8.
 * @param {number} t      0..1 along the segment
 * @param {number} curve  -1..1
 * @returns {number}      0..1
 */
export function shapeCurve(t, curve) {
  const c = clamp(curve || 0, -1, 1);
  if (c === 0) return t;
  return Math.pow(clamp(t, 0, 1), Math.pow(2, c * 3));
}

/**
 * The height (0..1) of an LFO shape at x (0..1). Each point's curve bends the segment that starts
 * at that point; the last point's curve is not used.
 * @param {{points: {x: number, y: number, curve: number}[]}} shape
 * @param {number} x
 * @returns {number}
 */
export function lfoValueAt(shape, x) {
  const pts = shape.points;
  if (!pts.length) return 0;
  if (x <= pts[0].x) return pts[0].y;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (x <= b.x) {
      const span = b.x - a.x;
      const t = span > 0 ? (x - a.x) / span : 1;
      return a.y + (b.y - a.y) * shapeCurve(t, a.curve);
    }
  }
  return pts[pts.length - 1].y;
}

/**
 * An even spread of hits over a number of steps (a Euclidean rhythm): `hits` hits placed as evenly
 * as whole steps allow, the first one on step 0, then turned to the right by `rotate` steps.
 * Shared by the sequencer's preview (view) and the row tool that writes it (app).
 * @param {number} hits     how many hits (held between 0 and steps)
 * @param {number} steps    how many steps the spread covers
 * @param {number} rotate   steps to turn the result to the right (wraps)
 * @returns {boolean[]} one entry per step, true where a hit falls
 */
export function evenSpread(hits, steps, rotate) {
  const n = Math.max(1, Math.round(steps));
  const k = Math.max(0, Math.min(n, Math.round(hits)));
  const turn = ((Math.round(rotate) % n) + n) % n;
  /** @type {boolean[]} */
  const out = new Array(n).fill(false);
  // Step i gets a hit when (i * hits) wraps past the number of steps: 3 over 8 gives x..x..x.
  for (let i = 0; i < n; i++) if ((i * k) % n < k) out[(i + turn) % n] = true;
  return out;
}
