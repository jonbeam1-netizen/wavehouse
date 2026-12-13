// Item 145: the layered drum voice. A drum type whose numbers (data/tuning.json engine.drums.pads)
// say { model: 'layered', recipe } is played here instead of by the old DrumVoice in drums.js.
// A recipe is plain data (the format is in ARCHITECTURE.md "Added for item 145"): a few layers that
// start together, each with its own pitch curve, filter and fade, plus saturation, a start boost,
// velocity and hit-to-hit variation. Layers:
//   tone   a sine or triangle with a fast-then-slow pitch fall, a slow sink and optional FM,
//   noise  white or pink noise through a filter that may move, with optional bursts (claps),
//   metal  six band-limited square waves (summed, or three ring-modulated pairs) through a filter;
//          later metal layers may share an earlier one's squares (one source split into bands),
//   tick   a short front: a band of noise, a fast sine chirp, or one half-sine bump.
// Pure work for the sound thread: no DOM, no clock, no chance (the variation comes from a seed the
// drum track gives each hit), nothing allocated while playing.

const SINE_SIZE = 2048;
/** One sine table for every layered voice. */
const SINE = new Float32Array(SINE_SIZE + 1);
for (let i = 0; i <= SINE_SIZE; i++) SINE[i] = Math.sin((2 * Math.PI * i) / SINE_SIZE);

const OFF = 1e-4;
const NOISE_SCALE = 1 / 2147483648;
/** pitch curves and moving filters are worked out every this many samples (straight lines between) */
const STEP = 8;
/** -ln(0.05): a curve "mostly there after N ms" is 95 percent of the way */
const MOSTLY = 2.995732;

/** Runtime kinds. */
export const KIND_TONE = 0;
export const KIND_NOISE = 1;
export const KIND_METAL = 2;
export const KIND_PULSE = 3;
/** round 2: a bank of inharmonic resonators (cymbals, bells, triangles) */
export const KIND_MODES = 4;
const KIND_NAMES = ['tone', 'noise', 'metal', 'tick', 'modes'];
/** the most modes a modes layer may have */
const MAX_MODES = 64;
const TICK_MODES = ['noise', 'chirp', 'pulse'];
const FILTERS = ['none', 'low', 'band', 'high'];
const F_NONE = 0;
const F_LOW = 1;
const F_BAND = 2;
const F_HIGH = 3;
const SATS = ['none', 'soft', 'asym', 'hard', 'fold'];
const S_NONE = 0;
const S_SOFT = 1;
const S_ASYM = 2;
const S_HARD = 3;
const S_FOLD = 4;
const WAVES = ['sine', 'tri'];
/** where the asymmetric curve sits at rest (taken off so silence stays silence) */
const ASYM_BIAS = 0.35;
const ASYM_ZERO = (ASYM_BIAS * (27 + ASYM_BIAS * ASYM_BIAS)) / (27 + 9 * ASYM_BIAS * ASYM_BIAS);
const KNOB_NAMES = ['tone', 'snap', 'color'];

/**
 * The number fields of a layer: [name, default, min, max]. A compiled layer keeps them in a
 * Float64Array in this order (LF[name] is the place).
 * @type {[string, number, number, number][]}
 */
const LAYER_FIELDS = [
  ['level', 1, 0, 8], ['delayMs', 0, 0, 2000], ['dry', 0, 0, 1],
  ['attackMs', 0, 0, 2000], ['holdMs', 0, 0, 5000], ['decayMs', 200, 1, 20000], ['tailAt', 0, 0, 1], ['tailMs', 0, 0, 20000],
  ['drive', 0, 0, 1], ['velDb', 0, 0, 60], ['velLength', 1, 0.05, 4], ['velBright', 1, 0.1, 4], ['velPitch', 1, 0, 4],
  ['hz', 100, 5, 20000], ['phase', 0, 0, 1], ['fastSt', 0, -48, 96], ['fastMs', 6, 0.1, 2000], ['slowSt', 0, -48, 96], ['slowMs', 50, 0.1, 5000],
  ['sinkCents', 0, -2400, 2400], ['sinkMs', 500, 1, 20000], ['fmRatio', 0, 0, 32], ['fmAmount', 0, 0, 8], ['fmDecayMs', 0, 0, 20000],
  ['pink', 0, 0, 1], ['cutHz', 1000, 20, 22000], ['q', 0.7, 0.3, 20], ['toHz', 0, 0, 22000], ['moveMs', 80, 0.1, 10000],
  ['cut2Hz', 8000, 20, 22000], ['q2', 0.7, 0.3, 20], ['keyTrack', 0, 0, 1],
  ['bursts', 0, 0, 16], ['burstGapMs', 11, 0.5, 200], ['burstJitterMs', 0, 0, 50], ['burstMs', 8, 0.1, 500],
  ['ring', 0, 0, 1], ['noise', 0, 0, 1], ['source', -1, -1, 7], ['ms', 4, 0.1, 200],
  // round 2: metal FM pairs, and the modes layer
  ['fm', 0, 0, 12], ['fmFloor', 0.3, 0, 1],
  ['topHz', 12000, 20, 22000], ['count', 32, 1, MAX_MODES], ['spread', 0.7, 0, 1], ['seed', 1, 0, 100000],
  ['tiltDb', 0, -24, 24], ['decayTilt', 1, 0.2, 5], ['beat', 0, 0, 100], ['strike', 1, 0, 1], ['noiseMs', 80, 1, 5000],
  ['shimmer', 0, 0, 1], ['shimmerHz', 4, 0.05, 40], ['ringBy', -1, -1, 7], ['ringMix', 0.7, 0, 1],
];
/** @type {Object<string, number>} */
const LF = {};
LAYER_FIELDS.forEach((f, i) => { LF[f[0]] = i; });
/** Defaults that differ by kind. @type {Object<string, Object<string, number>>} */
const KIND_DEFAULTS = { metal: { cutHz: 7000, hz: 400 }, tick: { hz: 3500, toHz: 200, q: 1.5 }, modes: { hz: 400, decayMs: 1000 } };
/** Text fields of a layer (checked, not numbers). */
const LAYER_TEXT = ['kind', 'wave', 'filter', 'filter2', 'sat', 'mode', 'ratios', 'modes', 'about', 'name'];

/** The number fields of the whole hit. @type {[string, number, number, number][]} */
const HIT_FIELDS = [
  ['gainDb', 0, -48, 24], ['velDb', 18, 0, 60], ['maxMs', 4000, 10, 10000], ['boostDb', 0, 0, 18], ['boostMs', 10, 0.5, 200],
  ['drive', 0, 0, 1], ['preHz', 0, 0, 20000], ['preDb', 0, -24, 24], ['drive2', 0, 0, 1], ['lowpassHz', 0, 0, 22000], ['highpassHz', 0, 0, 20000],
  ['varyCents', 0, 0, 100], ['varyDb', 0, 0, 6], ['varyBright', 0, 0, 1], ['varyTime', 0, 0, 0.5],
];
/** @type {Object<string, number>} */
const HF = {};
HIT_FIELDS.forEach((f, i) => { HF[f[0]] = i; });
const HIT_TEXT = ['sat', 'sat2', 'layers', 'knobs', 'about', 'name'];

/**
 * One layer of a recipe as the voice reads it.
 * @typedef {Object} CompiledLayer
 * @property {number} kind       KIND_NAMES index (3 = tick)
 * @property {number} mode       tick: TICK_MODES index
 * @property {number} wave       0 sine, 1 triangle
 * @property {number} filter     FILTERS index
 * @property {number} filter2
 * @property {number} sat        SATS index
 * @property {Float64Array} ratios   metal: six ratios
 * @property {Float64Array} p        the number fields (LAYER_FIELDS order)
 * @property {boolean} feeds    metal: another layer uses its squares
 * @property {Float64Array|null} list   modes: a given list, [ratio, level, length] per mode, or null (generated)
 */

/**
 * A recipe ready to play.
 * @typedef {Object} CompiledRecipe
 * @property {Float64Array} hit           HIT_FIELDS order
 * @property {number} sat
 * @property {number} sat2
 * @property {CompiledLayer[]} layers
 * @property {{knob: number, layer: number, key: number, at0: number, at1: number, mul: boolean}[]} knobs
 * @property {boolean} asym                some part saturates asymmetrically (a DC block is needed)
 * @property {string[]} problems           what was changed to make it playable, in plain words
 */

/**
 * @param {any} v
 * @returns {boolean}
 */
function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * @param {string[]} list
 * @param {any} v
 * @param {number} fallback
 * @param {string} where
 * @param {string[]} problems
 * @returns {number}
 */
function pick(list, v, fallback, where, problems) {
  if (v === undefined) return fallback;
  const i = list.indexOf(v);
  if (i < 0) { problems.push(where + ': "' + v + '" is not one of ' + list.join(', ')); return fallback; }
  return i;
}

/**
 * Reads number fields into an array, with defaults, ranges and problems for anything unknown.
 * @param {any} raw
 * @param {[string, number, number, number][]} fields
 * @param {Object<string, number>} defaults   kind defaults over the plain ones
 * @param {string[]} text                     text fields that are allowed
 * @param {string} where
 * @param {string[]} problems
 * @returns {Float64Array}
 */
function readFields(raw, fields, defaults, text, where, problems) {
  const p = new Float64Array(fields.length);
  fields.forEach((f, i) => {
    const name = f[0];
    const v = raw[name];
    let x = Object.prototype.hasOwnProperty.call(defaults, name) ? defaults[name] : f[1];
    if (v !== undefined) {
      if (!isNum(v)) problems.push(where + '.' + name + ' is not a number');
      else if (v < f[2] || v > f[3]) { problems.push(where + '.' + name + ' ' + v + ' is outside ' + f[2] + '..' + f[3]); x = Math.max(f[2], Math.min(f[3], v)); }
      else x = v;
    }
    p[i] = x;
  });
  for (const key of Object.keys(raw)) {
    if (!fields.some((f) => f[0] === key) && text.indexOf(key) < 0) problems.push(where + ': unknown field "' + key + '"');
  }
  return p;
}

/**
 * A modes layer's own list of modes: [[ratio, level, lengthMultiple], ...] into a flat array
 * (null when the layer has none, so its modes are generated).
 * @param {any} raw
 * @param {string} where
 * @param {string[]} problems
 * @returns {Float64Array|null}
 */
function modeList(raw, where, problems) {
  if (raw === undefined) return null;
  if (!Array.isArray(raw) || raw.length === 0) { problems.push(where + '.modes must be a list of [ratio, level, length]'); return null; }
  if (raw.length > MAX_MODES) problems.push(where + ': only the first ' + MAX_MODES + ' modes are played');
  const n = Math.min(MAX_MODES, raw.length);
  const out = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const m = raw[i];
    const ok = Array.isArray(m) && m.length === 3 && m.every((x) => isNum(x)) && m[0] > 0 && m[0] < 200 && m[1] >= 0 && m[1] <= 4 && m[2] > 0 && m[2] <= 20;
    if (!ok) problems.push(where + '.modes[' + i + '] must be [ratio 0..200, level 0..4, length 0..20]');
    out[i * 3] = ok ? m[0] : 1;
    out[i * 3 + 1] = ok ? m[1] : 0;
    out[i * 3 + 2] = ok ? m[2] : 1;
  }
  return out;
}

/**
 * Turns a recipe (plain data) into what the voice plays. Never throws: what does not make sense is
 * cut to safe ranges and listed in `problems`.
 * @param {any} recipe
 * @param {any} numbers   data/tuning.json engine.drums.layered (may be missing)
 * @returns {CompiledRecipe}
 */
export function compileRecipe(recipe, numbers) {
  const ln = numbers && typeof numbers === 'object' ? numbers : {};
  /** @type {string[]} */
  const problems = [];
  const raw = recipe && typeof recipe === 'object' ? recipe : {};
  if (!recipe || typeof recipe !== 'object') problems.push('the recipe is not an object');
  const hitDefaults = isNum(ln.velDb) ? { velDb: ln.velDb } : {};
  const hit = readFields(raw, HIT_FIELDS, hitDefaults, HIT_TEXT, 'recipe', problems);
  const sat = pick(SATS, raw.sat, S_NONE, 'recipe.sat', problems);
  const sat2 = pick(SATS, raw.sat2, S_NONE, 'recipe.sat2', problems);
  const maxLayers = isNum(ln.maxLayers) ? ln.maxLayers : 8;
  const rawLayers = Array.isArray(raw.layers) ? raw.layers : [];
  if (!Array.isArray(raw.layers)) problems.push('the recipe has no layers');
  if (rawLayers.length > maxLayers) problems.push('only the first ' + maxLayers + ' layers are played');
  const defRatios = Array.isArray(ln.metalRatios) && ln.metalRatios.length === 6 ? ln.metalRatios : [1, 1.383, 1.719, 2.137, 2.582, 3.211];
  /** @type {CompiledLayer[]} */
  const layers = [];
  let asym = sat === S_ASYM || sat2 === S_ASYM;
  for (let i = 0; i < Math.min(maxLayers, rawLayers.length); i++) {
    const r = rawLayers[i] && typeof rawLayers[i] === 'object' ? rawLayers[i] : {};
    const where = 'layer ' + i;
    const kind = pick(KIND_NAMES, r.kind, KIND_TONE, where + '.kind', problems);
    const p = readFields(r, LAYER_FIELDS, KIND_DEFAULTS[KIND_NAMES[kind]] || {}, LAYER_TEXT, where, problems);
    const ratios = new Float64Array(6);
    const given = Array.isArray(r.ratios) ? r.ratios : null;
    if (given && (given.length !== 6 || !given.every((x) => isNum(x) && x > 0 && x < 64))) problems.push(where + '.ratios must be six numbers above 0');
    for (let j = 0; j < 6; j++) ratios[j] = given && given.length === 6 && isNum(given[j]) && given[j] > 0 && given[j] < 64 ? given[j] : defRatios[j];
    const layer = {
      kind,
      mode: pick(TICK_MODES, r.mode, 0, where + '.mode', problems),
      wave: pick(WAVES, r.wave, 0, where + '.wave', problems),
      filter: pick(FILTERS, r.filter, kind === 2 || kind === 1 ? F_HIGH : F_NONE, where + '.filter', problems),
      filter2: pick(FILTERS, r.filter2, F_NONE, where + '.filter2', problems),
      sat: pick(SATS, r.sat, S_NONE, where + '.sat', problems),
      ratios,
      p,
      feeds: false,
      list: kind === KIND_MODES ? modeList(r.modes, where, problems) : null,
    };
    if (kind !== KIND_MODES && r.modes !== undefined) problems.push(where + '.modes is only for a modes layer');
    if (layer.sat === S_ASYM) asym = true;
    if (kind === KIND_METAL) {
      const src = Math.round(p[LF.source]);
      if (src >= 0) {
        if (src >= i || !layers[src] || layers[src].kind !== KIND_METAL || Math.round(layers[src].p[LF.source]) >= 0) {
          problems.push(where + '.source must name an earlier metal layer that has squares of its own');
          p[LF.source] = -1;
        } else layers[src].feeds = true;
      }
    }
    if (kind === KIND_MODES) {
      const by = Math.round(p[LF.ringBy]);
      if (by >= 0) {
        if (by >= i || !layers[by] || layers[by].kind !== KIND_METAL || Math.round(layers[by].p[LF.source]) >= 0) {
          problems.push(where + '.ringBy must name an earlier metal layer that has squares of its own');
          p[LF.ringBy] = -1;
        } else layers[by].feeds = true;
      }
    } else if (r.ringBy !== undefined) problems.push(where + '.ringBy is only for a modes layer');
    layers.push(layer);
  }
  const knobs = [];
  const rawKnobs = Array.isArray(raw.knobs) ? raw.knobs : [];
  for (let i = 0; i < rawKnobs.length; i++) {
    const k = rawKnobs[i] && typeof rawKnobs[i] === 'object' ? rawKnobs[i] : {};
    const where = 'knob ' + i;
    const knob = KNOB_NAMES.indexOf(k.knob);
    const layer = isNum(k.layer) ? Math.round(k.layer) : -1;
    const key = layer < 0 ? HF[k.key] : LF[k.key];
    if (knob < 0) { problems.push(where + ': knob must be tone, snap or color'); continue; }
    if (layer >= layers.length) { problems.push(where + ': there is no layer ' + layer); continue; }
    if (key === undefined) { problems.push(where + ': "' + k.key + '" is not a number field of ' + (layer < 0 ? 'the hit' : 'a layer')); continue; }
    if (!isNum(k.at0) || !isNum(k.at1)) { problems.push(where + ': at0 and at1 must be numbers'); continue; }
    const mul = k.how !== 'add';
    if (k.how !== undefined && k.how !== 'add' && k.how !== 'mul') problems.push(where + ': how must be mul or add');
    if (mul && (k.at0 <= 0 || k.at1 <= 0)) { problems.push(where + ': a "mul" knob needs at0 and at1 above 0'); continue; }
    knobs.push({ knob, layer, key, at0: k.at0, at1: k.at1, mul });
  }
  return { hit, sat, sat2, layers, knobs, asym, problems };
}

/**
 * What is wrong with a recipe, in plain words (empty = fine). For the audition page and the
 * sound builders; the engine plays a recipe with problems as well as it can.
 * @param {any} recipe
 * @param {any} [numbers]   data/tuning.json engine.drums.layered
 * @returns {string[]}
 */
export function checkDrumRecipe(recipe, numbers) {
  return compileRecipe(recipe, numbers).problems;
}

/**
 * The per-sample factor that brings a level down to a thousandth (-60 dB) in `ms`.
 * @param {number} ms
 * @param {number} sr
 * @returns {number}
 */
function fall(ms, sr) {
  return Math.exp(Math.log(0.001) / Math.max(1, (ms * sr) / 1000));
}

/**
 * The factor per STEP samples of a curve that is mostly (95 %) gone after `ms`.
 * @param {number} ms
 * @param {number} sr
 * @returns {number}
 */
function curveStep(ms, sr) {
  return Math.exp(-MOSTLY * STEP / Math.max(1, (ms * sr) / 1000));
}

/**
 * A knob's effect on a field: at 0.5 none, at 0 at0, at 1 at1 (multiples on a log scale).
 * @param {number} k   0..1
 * @param {number} at0
 * @param {number} at1
 * @param {boolean} mul
 * @returns {number}
 */
function knobAmount(k, at0, at1, mul) {
  const t = k < 0.5 ? (0.5 - k) * 2 : (k - 0.5) * 2;
  const end = k < 0.5 ? at0 : at1;
  return mul ? Math.pow(end, t) : end * t;
}

/**
 * @param {number} kind   SATS index
 * @param {number} x
 * @returns {number}
 */
function shape(kind, x) {
  if (kind === S_SOFT) {
    if (x > 3) return 1;
    if (x < -3) return -1;
    const x2 = x * x;
    return (x * (27 + x2)) / (27 + 9 * x2);
  }
  if (kind === S_ASYM) {
    // Pushed off centre so the top and bottom bend differently (even harmonics); the offset it
    // leaves is taken out by the hit's DC block.
    const y = x + ASYM_BIAS;
    const c = y > 3 ? 1 : y < -3 ? -1 : (y * (27 + y * y)) / (27 + 9 * y * y);
    return c - ASYM_ZERO;
  }
  if (kind === S_HARD) return x > 1 ? 1 : x < -1 ? -1 : x;
  if (kind === S_FOLD) return Math.sin(1.5707963 * x);
  return x;
}

/**
 * One stage of saturation over a block, in place. Hard and fold run at twice the rate (a mid
 * point between samples is shaped too and the two are averaged), so they fold back less.
 * @param {Float32Array} buf
 * @param {number} n
 * @param {number} kind
 * @param {number} drive   0..1
 * @param {number} driveMax
 * @param {{prev: number}} st
 * @returns {void}
 */
function saturate(buf, n, kind, drive, driveMax, st) {
  if (kind === S_NONE) return;
  const push = 1 + drive * driveMax;
  const after = 1 / Math.sqrt(push);
  if (kind === S_HARD || kind === S_FOLD) {
    let prev = st.prev;
    for (let i = 0; i < n; i++) {
      const x = buf[i] * push;
      buf[i] = 0.5 * (shape(kind, 0.5 * (prev + x)) + shape(kind, x)) * after;
      prev = x;
    }
    st.prev = prev;
  } else {
    for (let i = 0; i < n; i++) buf[i] = shape(kind, buf[i] * push) * after;
  }
}

/** A 12 dB state variable filter (the same kind as the drum machine's). */
class Svf {
  constructor() {
    this.ic1 = 0; this.ic2 = 0;
    this.a1 = 1; this.a2 = 0; this.a3 = 0; this.k = 1.4;
    this.mode = F_NONE;
  }

  /**
   * @param {number} sr
   * @param {number} hz
   * @param {number} q
   * @returns {void}
   */
  set(sr, hz, q) {
    const g = Math.tan((Math.PI * Math.min(Math.max(hz, 20), sr * 0.45)) / sr);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k)); this.a2 = g * this.a1; this.a3 = g * this.a2;
  }

  /**
   * @param {number} x
   * @returns {number}
   */
  run(x) {
    const v3 = x - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    const m = this.mode;
    return m === F_LOW ? v2 : m === F_BAND ? v1 * this.k : m === F_HIGH ? x - this.k * v1 - v2 : x;
  }

  /** @returns {void} */
  clean() {
    if (!(this.ic1 === this.ic1) || !(this.ic2 === this.ic2)) { this.ic1 = 0; this.ic2 = 0; return; }
    if (Math.abs(this.ic1) < 1e-20) this.ic1 = 0;
    if (Math.abs(this.ic2) < 1e-20) this.ic2 = 0;
  }
}

/**
 * PolyBLEP: the correction that takes the fold-back out of a square's jump.
 * @param {number} t    phase 0..1
 * @param {number} dt   phase step
 * @returns {number}
 */
function blep(t, dt) {
  if (t < dt) { const x = t / dt; return x + x - x * x - 1; }
  if (t > 1 - dt) { const x = (t - 1) / dt; return x * x + x + x + 1; }
  return 0;
}

/** The state of one layer while it plays. */
class LayerState {
  constructor() {
    this.kind = KIND_TONE;
    this.on = false;
    this.dry = false;
    this.gain = 0;
    // fade: 0 waiting (delay), 1 bursts, 2 rising, 3 holding, 4 falling, 5 tail, 6 done
    this.stage = 6;
    this.wait = 0;
    this.env = 0;
    this.rise = 0;
    this.hold = 0;
    this.coef = 1;
    this.tailAt = 0;
    this.tailCoef = 1;
    // bursts
    this.bursts = 0;
    this.burstEnv = 0;
    this.burstCoef = 1;
    this.burstGap = 0;
    this.burstJit = 0;
    this.nextBurst = 0;
    this.t = 0;
    // tone
    this.wave = 0;
    this.ph = 0;
    this.inc = 0;
    this.incD = 0;
    this.hz = 0;
    this.fast = 0; this.fastK = 1;
    this.slow = 0; this.slowK = 1;
    this.extra = 0; this.extraK = 1;
    this.sink = 0; this.sinkE = 1; this.sinkK = 1;
    this.fmPh = 0; this.fmRatio = 0; this.fmAmt = 0; this.fmK = 1;
    this.sub = 0;
    // noise
    this.pink = false;
    this.b0 = 0; this.b1 = 0; this.b2 = 0;
    // metal
    this.mPh = new Float64Array(6);
    this.mInc = new Float64Array(6);
    this.ring = false;
    this.noiseMix = 0;
    this.source = -1;
    this.feeds = false;
    // filters
    this.f1 = new Svf();
    this.f2 = new Svf();
    this.cut = 0; this.cutTo = 0; this.cutK = 1; this.q = 0.7; this.moving = false;
    // pulse
    this.pulseLen = 1;
    // metal FM pairs (round 2)
    this.fm = 0; this.fmE = 1; this.fmFloor = 0.3; this.fmK2 = 1;
    // modes (round 2): two-pole resonators; arrays made the first time this layer plays modes
    this.nModes = 0;
    /** @type {Float64Array|null} */ this.mY1 = null;
    /** @type {Float64Array|null} */ this.mY2 = null;
    /** @type {Float64Array|null} */ this.mA1 = null;
    /** @type {Float64Array|null} */ this.mA2 = null;
    /** @type {Float64Array|null} */ this.mG = null;
    /** @type {Float64Array|null} */ this.mL = null;
    /** @type {Float64Array|null} */ this.mLNow = null;
    /** @type {Float64Array|null} */ this.mSh = null;
    /** @type {Float64Array|null} */ this.mShInc = null;
    this.nDrive = 0; this.nDriveE = 0; this.nDriveK = 1;
    this.shimmer = 0;
    this.ringBy = -1; this.ringMix = 0;
    // saturation of the layer
    this.sat = S_NONE;
    this.drive = 0;
    this.satSt = { prev: 0 };
  }
}

/** One layered drum hit. Same outside shape as drums.js DrumVoice (the track treats both alike). */
export class LayeredVoice {
  /**
   * @param {number} maxLayers
   */
  constructor(maxLayers) {
    this.active = false;
    this.pad = -1;
    this.order = 0;
    this.group = 0;
    this.choke = 1;
    this.chokeStep = 0;
    this.gL = 0; this.gR = 0;
    /** @type {LayerState[]} */
    this.layers = [];
    for (let i = 0; i < maxLayers; i++) this.layers.push(new LayerState());
    this.count = 0;
    this.rng = 1;
    this.age = 0;
    this.end = 0;
    this.endFade = 1;
    this.boost = 0;
    this.boostLen = 1;
    this.sat = S_NONE; this.drive = 0; this.sat2 = S_NONE; this.drive2 = 0;
    this.satSt = { prev: 0 };
    this.sat2St = { prev: 0 };
    this.preOn = false; this.preGain = 0;
    this.pre = new Svf();
    this.pre2 = new Svf();
    this.lp = new Svf();
    this.hp = new Svf();
    this.lpOn = false; this.hpOn = false;
    this.dcOn = false; this.dcX = 0; this.dcY = 0; this.dcR = 0.999;
    this.push = 0; this.after = 1;
    this.driveMax = 8;
    this.varyTime = 0;
  }
}

/**
 * Everything a hit is started with besides its recipe (the drum track fills one and reuses it).
 * @typedef {Object} HitSetup
 * @property {number} sr
 * @property {number} vel        0..1
 * @property {number} tone       the pad's knobs 0..1 (tone already moved by Vel > tone)
 * @property {number} snap
 * @property {number} color
 * @property {number} pitchMul   Tune, kit tune, the note's own tuning, Vel > pitch
 * @property {number} dm         Decay x kit decay x Vel > decay
 * @property {number} sweepSt    the pad's extra sweep in semitones
 * @property {number} sweepTime
 * @property {number} sweepMs    engine.drums.sweepMs
 * @property {number} seed       the hit's variation seed
 * @property {number} push       the pad's Drive (0 = off) and its make-up gain
 * @property {number} after
 * @property {number} driveMax   engine.drums.layered.satDriveMax
 */

/** Scratch for the knob-moved fields of one layer and of the hit (never allocated while playing). */
const scratchLayer = new Float64Array(LAYER_FIELDS.length);
const scratchHit = new Float64Array(HIT_FIELDS.length);

/**
 * A number 0..1 from a voice's generator.
 * @param {LayeredVoice} v
 * @returns {number}
 */
function rand(v) {
  let r = v.rng;
  r ^= r << 13; r ^= r >>> 17; r ^= r << 5;
  v.rng = r;
  return (r >>> 0) / 4294967296;
}

/**
 * Applies the knobs that move fields of `layer` (-1 = the hit) to `into`, then keeps every field in range.
 * @param {CompiledRecipe} rec
 * @param {number} layer
 * @param {Float64Array} into
 * @param {HitSetup} s
 * @returns {void}
 */
function applyKnobs(rec, layer, into, s) {
  for (const k of rec.knobs) {
    if (k.layer !== layer) continue;
    const pos = k.knob === 0 ? s.tone : k.knob === 1 ? s.snap : s.color;
    const a = knobAmount(pos, k.at0, k.at1, k.mul);
    into[k.key] = k.mul ? into[k.key] * a : into[k.key] + a;
  }
  const fields = layer < 0 ? HIT_FIELDS : LAYER_FIELDS;
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (into[i] < f[2]) into[i] = f[2];
    else if (into[i] > f[3]) into[i] = f[3];
  }
}

/**
 * Sets a voice up for one hit of a recipe.
 * @param {LayeredVoice} v
 * @param {CompiledRecipe} rec
 * @param {HitSetup} s
 * @returns {number} the hit's own gain (its gainDb, velocity and variation): the track multiplies
 *                   the pad's level by it
 */
export function startHit(v, rec, s) {
  const sr = s.sr;
  const soft = 1 - s.vel;
  v.rng = ((s.seed * 2654435761) ^ 0x5bd1e995) | 1;
  for (let i = 0; i < 3; i++) rand(v);
  const h = scratchHit;
  h.set(rec.hit);
  applyKnobs(rec, -1, h, s);
  // Hit-to-hit variation (seeded: the same song renders the same every time).
  const vCents = (rand(v) * 2 - 1) * h[HF.varyCents];
  const vDb = (rand(v) * 2 - 1) * h[HF.varyDb];
  const vBright = Math.pow(2, (rand(v) * 2 - 1) * h[HF.varyBright]);
  const vTime = h[HF.varyTime];
  v.varyTime = vTime;
  const pitch = s.pitchMul * Math.pow(2, vCents / 1200);
  v.age = 0;
  v.end = Math.max(1, Math.round((h[HF.maxMs] * sr) / 1000));
  v.endFade = Math.max(1, Math.round((5 * sr) / 1000));
  v.boost = Math.pow(10, h[HF.boostDb] / 20) - 1;
  v.boostLen = Math.max(1, (h[HF.boostMs] * sr) / 1000);
  v.sat = rec.sat; v.drive = h[HF.drive]; v.sat2 = rec.sat2; v.drive2 = h[HF.drive2];
  v.satSt.prev = 0; v.sat2St.prev = 0;
  v.driveMax = s.driveMax;
  v.preOn = h[HF.preHz] > 0 && h[HF.preDb] !== 0 && (rec.sat !== S_NONE || rec.sat2 !== S_NONE);
  v.preGain = Math.pow(10, h[HF.preDb] / 20) - 1;
  if (v.preOn) {
    v.pre.set(sr, h[HF.preHz], 1); v.pre.mode = F_BAND; v.pre.ic1 = 0; v.pre.ic2 = 0;
    v.pre2.set(sr, h[HF.preHz], 1); v.pre2.mode = F_BAND; v.pre2.ic1 = 0; v.pre2.ic2 = 0;
  }
  v.lpOn = h[HF.lowpassHz] > 0;
  if (v.lpOn) { v.lp.set(sr, h[HF.lowpassHz], 0.7071); v.lp.mode = F_LOW; v.lp.ic1 = 0; v.lp.ic2 = 0; }
  v.hpOn = h[HF.highpassHz] > 0;
  if (v.hpOn) { v.hp.set(sr, h[HF.highpassHz], 0.7071); v.hp.mode = F_HIGH; v.hp.ic1 = 0; v.hp.ic2 = 0; }
  v.dcOn = rec.asym; v.dcX = 0; v.dcY = 0; v.dcR = Math.exp((-2 * Math.PI * 8) / sr);
  v.push = s.push; v.after = s.after;
  const hitGain = Math.pow(10, (h[HF.gainDb] + vDb - h[HF.velDb] * soft) / 20);
  v.count = rec.layers.length;
  for (let i = 0; i < v.count; i++) {
    const L = rec.layers[i];
    const st = v.layers[i];
    const p = scratchLayer;
    p.set(L.p);
    applyKnobs(rec, i, p, s);
    let kind = L.kind;
    // A tick is a short noise band, a fast chirp or a bump.
    let decayMs = p[LF.decayMs] * s.dm * Math.pow(p[LF.velLength], soft);
    let tailMs = p[LF.tailMs] * s.dm * Math.pow(p[LF.velLength], soft);
    let holdMs = p[LF.holdMs] * s.dm;
    let attackMs = p[LF.attackMs];
    let fastSt = p[LF.fastSt];
    let fastMs = p[LF.fastMs] * s.sweepTime;
    let hz = p[LF.hz];
    let filter = L.filter;
    let cutHz = p[LF.cutHz];
    let q = p[LF.q];
    if (kind === 3) {
      const mode = L.mode;
      decayMs = p[LF.ms]; tailMs = 0; holdMs = 0; attackMs = 0;
      if (mode === 0) { kind = KIND_NOISE; filter = F_BAND; cutHz = hz; }
      else if (mode === 1) { kind = KIND_TONE; const to = Math.max(5, p[LF.toHz]); fastSt = 12 * Math.log2(hz / to); fastMs = p[LF.ms]; hz = to; }
      else kind = KIND_PULSE;
    }
    st.kind = kind;
    st.on = true;
    st.dry = p[LF.dry] >= 0.5;
    st.gain = p[LF.level] * Math.pow(10, (-p[LF.velDb] * soft) / 20);
    st.t = 0;
    st.wait = Math.round((p[LF.delayMs] * sr) / 1000);
    st.stage = 0;
    st.env = 0;
    st.rise = attackMs > 0 ? 1 / Math.max(1, (attackMs * sr) / 1000) : 1;
    st.hold = Math.round((holdMs * sr) / 1000);
    st.coef = fall(decayMs, sr);
    st.tailAt = tailMs > 0 ? p[LF.tailAt] : 0;
    st.tailCoef = fall(tailMs, sr);
    st.sat = L.sat; st.drive = p[LF.drive]; st.satSt.prev = 0;
    st.feeds = L.feeds;
    st.source = kind === KIND_METAL ? Math.round(p[LF.source]) : -1;
    // bursts (noise layers)
    st.bursts = kind === KIND_NOISE && L.kind === KIND_NOISE ? Math.round(p[LF.bursts]) : 0;
    st.burstCoef = fall(p[LF.burstMs], sr);
    st.burstGap = (p[LF.burstGapMs] * sr) / 1000;
    st.burstJit = (p[LF.burstJitterMs] * sr) / 1000;
    st.burstEnv = 0;
    st.nextBurst = 0;
    if (kind === KIND_TONE) {
      const depth = Math.pow(p[LF.velPitch], soft);
      st.wave = L.wave;
      st.ph = p[LF.phase];
      st.hz = hz * pitch;
      st.fast = fastSt * depth; st.fastK = curveStep(fastMs, sr);
      st.slow = p[LF.slowSt] * depth; st.slowK = curveStep(p[LF.slowMs] * s.sweepTime, sr);
      st.extra = s.sweepSt; st.extraK = curveStep(s.sweepMs * s.sweepTime, sr);
      st.sink = p[LF.sinkCents] / 100; st.sinkE = 1; st.sinkK = curveStep(p[LF.sinkMs], sr);
      st.fmRatio = p[LF.fmRatio]; st.fmAmt = p[LF.fmRatio] > 0 ? p[LF.fmAmount] / (2 * Math.PI) : 0;
      st.fmK = p[LF.fmDecayMs] > 0 ? fall(p[LF.fmDecayMs], sr) : 1;
      st.fmPh = 0;
      st.inc = toneInc(st, sr);
      st.incD = 0;
      st.sub = 0;
    } else if (kind === KIND_PULSE) {
      st.pulseLen = Math.max(1, sr / (2 * hz * pitch));
      st.stage = st.wait > 0 ? 0 : 2;
    }
    if (kind === KIND_NOISE || kind === KIND_METAL || kind === KIND_MODES) {
      st.pink = p[LF.pink] >= 0.5;
      st.b0 = 0; st.b1 = 0; st.b2 = 0;
      const track = p[LF.keyTrack] >= 0.5 ? pitch : 1;
      const bright = Math.pow(p[LF.velBright], soft) * vBright * track;
      st.q = q;
      st.cut = Math.log(cutHz * bright);
      st.moving = p[LF.toHz] > 0 && L.kind !== 3;
      st.cutTo = st.moving ? Math.log(p[LF.toHz] * bright) : st.cut;
      st.cutK = curveStep(p[LF.moveMs], sr);
      st.f1.mode = filter; st.f1.ic1 = 0; st.f1.ic2 = 0; st.f1.set(sr, Math.exp(st.cut), q);
      st.f2.mode = L.filter2; st.f2.ic1 = 0; st.f2.ic2 = 0;
      if (L.filter2 !== F_NONE) st.f2.set(sr, p[LF.cut2Hz] * (p[LF.keyTrack] >= 0.5 ? pitch : 1), p[LF.q2]);
      if (st.bursts > 1) {
        // The bursts before the last; the layer's own fade starts with the last one.
        st.bursts -= 1;
        st.burstEnv = 1;
        st.nextBurst = burstGap(v, st, vTime);
        st.stage = 1;
      }
    }
    if (kind === KIND_METAL && st.source < 0) {
      st.ring = p[LF.ring] >= 0.5;
      st.noiseMix = p[LF.noise];
      const base = hz * pitch;
      for (let j = 0; j < 6; j++) {
        st.mInc[j] = Math.min(0.45, (base * L.ratios[j]) / sr);
        st.mPh[j] = rand(v);
      }
      st.fm = p[LF.fm]; st.fmE = 1; st.fmFloor = p[LF.fmFloor];
      st.fmK2 = p[LF.fmDecayMs] > 0 ? fall(p[LF.fmDecayMs], sr) : 1;
    }
    if (kind === KIND_MODES) setupModes(v, st, L, p, sr, pitch, decayMs, attackMs);
    if (st.wait > 0) st.stage = 0;
    else if (st.stage === 0) st.stage = 2;
  }
  for (let i = v.count; i < v.layers.length; i++) v.layers[i].on = false;
  v.active = true;
  return hitGain;
}

/**
 * Sets up a modes layer for a hit: its modes (given or generated from the seed), each a two-pole
 * resonator struck at a random phase, its noise drive, shimmer and length.
 * @param {LayeredVoice} v
 * @param {LayerState} st
 * @param {CompiledLayer} L
 * @param {Float64Array} p        the layer's fields, knobs applied
 * @param {number} sr
 * @param {number} pitch          Tune and the rest, as a multiple
 * @param {number} decayMs        the lowest mode's length (Decay and velocity applied)
 * @param {number} attackMs
 * @returns {void}
 */
function setupModes(v, st, L, p, sr, pitch, decayMs, attackMs) {
  if (!st.mY1) {
    st.mY1 = new Float64Array(MAX_MODES); st.mY2 = new Float64Array(MAX_MODES);
    st.mA1 = new Float64Array(MAX_MODES); st.mA2 = new Float64Array(MAX_MODES);
    st.mG = new Float64Array(MAX_MODES); st.mL = new Float64Array(MAX_MODES); st.mLNow = new Float64Array(MAX_MODES);
    st.mSh = new Float64Array(MAX_MODES); st.mShInc = new Float64Array(MAX_MODES);
  }
  const y1 = st.mY1, y2 = /** @type {Float64Array} */ (st.mY2), a1 = /** @type {Float64Array} */ (st.mA1), a2 = /** @type {Float64Array} */ (st.mA2);
  const g = /** @type {Float64Array} */ (st.mG), lv = /** @type {Float64Array} */ (st.mL), now = /** @type {Float64Array} */ (st.mLNow);
  const sh = /** @type {Float64Array} */ (st.mSh), shInc = /** @type {Float64Array} */ (st.mShInc);
  const list = L.list;
  const n = list ? list.length / 3 : Math.round(p[LF.count]);
  const lo = p[LF.hz] * pitch;
  const hi = Math.max(lo, p[LF.topHz] * pitch);
  const octs = Math.log2(hi / lo);
  const spread = p[LF.spread], beat = p[LF.beat], strike = p[LF.strike];
  // The generated modes come from the recipe's own seed: the same set on every hit.
  let gen = ((Math.round(p[LF.seed]) + 1) * 2654435761) | 1;
  /** @returns {number} 0..1 */
  const next = () => { gen ^= gen << 13; gen ^= gen >>> 17; gen ^= gen << 5; return (gen >>> 0) / 4294967296; };
  for (let k = 0; k < 4; k++) next();
  let count = 0, norm = 0, longest = 0;
  for (let j = 0; j < n; j++) {
    let f, level, len;
    if (list) { f = lo * list[j * 3]; level = list[j * 3 + 1]; len = list[j * 3 + 2]; }
    else {
      const even = n > 1 ? j / (n - 1) : 0;
      const pos = (1 - spread) * even + spread * next();
      const oct = pos * octs;
      f = lo * Math.pow(2, oct);
      level = Math.pow(10, (p[LF.tiltDb] * oct) / 20);
      len = Math.pow(p[LF.decayTilt], oct);
    }
    if (beat > 0) f *= Math.pow(2, ((next() * 2 - 1) * beat) / 1200);
    if (f >= sr * 0.45 || f < 10 || level <= 0) continue;
    const w = (2 * Math.PI * f) / sr;
    const ms = decayMs * len;
    const r = fall(ms, sr);
    a1[count] = 2 * r * Math.cos(w);
    a2[count] = r * r;
    g[count] = Math.sin(w) * Math.sqrt(2 * (1 - r * r));
    // Struck at a random phase: y[n] = strike * r^n * sin(w n + phase).
    const ph = rand(v) * 2 * Math.PI;
    y1[count] = (strike / r) * Math.sin(ph - w);
    y2[count] = (strike / (r * r)) * Math.sin(ph - 2 * w);
    lv[count] = level;
    norm += level * level;
    if (ms > longest) longest = ms;
    sh[count] = rand(v);
    shInc[count] = (p[LF.shimmerHz] * (0.6 + 0.8 * rand(v)) * STEP) / sr;
    count++;
  }
  // Levels scaled so a struck bank has about the same loudness whatever its size.
  const scale = norm > 0 ? 0.4 * Math.sqrt(2 / norm) : 0;
  for (let j = 0; j < count; j++) { lv[j] *= scale; now[j] = lv[j]; }
  st.shimmer = p[LF.shimmer];
  if (st.shimmer <= 0) {
    // No shimmer: each mode's level goes into its state and its drive, so a sample costs less.
    for (let j = 0; j < count; j++) { y1[j] *= lv[j]; y2[j] *= lv[j]; g[j] *= lv[j]; now[j] = 1; }
  }
  st.nModes = count;
  st.nDrive = p[LF.noise];
  st.nDriveE = 1;
  st.nDriveK = fall(p[LF.noiseMs], sr);
  st.shimmer = p[LF.shimmer];
  st.ringBy = Math.round(p[LF.ringBy]);
  st.ringMix = p[LF.ringMix];
  // The layer's fade: the fade-in, then full until the longest mode is down 60 dB, then a short end.
  st.rise = attackMs > 0 ? 1 / Math.max(1, (attackMs * sr) / 1000) : 1;
  st.hold = Math.round(((Math.max(longest, p[LF.noise] > 0 ? p[LF.noiseMs] : 0) + attackMs) * sr) / 1000);
  st.coef = fall(5, sr);
  st.tailAt = 0;
}

/**
 * The gap to the next clap burst, in samples, moved at random by the jitter and the variation.
 * @param {LayeredVoice} v
 * @param {LayerState} st
 * @param {number} vary   varyTime of the hit
 * @returns {number}
 */
function burstGap(v, st, vary) {
  const g = st.burstGap * (1 + (rand(v) * 2 - 1) * vary) + (rand(v) * 2 - 1) * st.burstJit;
  return st.t + Math.max(1, Math.round(g));
}

/**
 * A tone layer's phase step now (its pitch curve read).
 * @param {LayerState} st
 * @param {number} sr
 * @returns {number}
 */
function toneInc(st, sr) {
  const semis = st.fast + st.slow + st.extra + st.sink * (1 - st.sinkE);
  return Math.min(0.45, (st.hz * Math.pow(2, semis / 12)) / sr);
}

/**
 * The fade of a layer for one sample (moves it on). 0 while it waits.
 * @param {LayeredVoice} v
 * @param {LayerState} st
 * @param {number} vary
 * @returns {number}
 */
function envNext(v, st, vary) {
  switch (st.stage) {
    case 0:
      if (--st.wait <= 0) st.stage = st.bursts > 0 ? 1 : 2;
      return 0;
    case 1: {
      const e = st.burstEnv;
      st.burstEnv *= st.burstCoef;
      if (st.t >= st.nextBurst) {
        st.bursts--;
        if (st.bursts > 0) { st.burstEnv = 1; st.nextBurst = burstGap(v, st, vary); } else st.stage = 2;
      }
      return e;
    }
    case 2:
      st.env += st.rise;
      if (st.env >= 1) { st.env = 1; st.stage = st.hold > 0 ? 3 : 4; }
      return st.env;
    case 3:
      if (--st.hold <= 0) st.stage = 4;
      return 1;
    case 4:
      st.env *= st.coef;
      if (st.env < st.tailAt) st.stage = 5;
      else if (st.env < OFF) st.stage = 6;
      return st.env;
    case 5:
      st.env *= st.tailCoef;
      if (st.env < OFF) st.stage = 6;
      return st.env;
    default:
      return 0;
  }
}

/**
 * Makes one block of one layer, added into `into`. Metal sources also write their squares into
 * `srcOut` for the layers that share them.
 * @param {LayeredVoice} v
 * @param {LayerState} st
 * @param {Float32Array} into
 * @param {Float32Array} tmp
 * @param {Float32Array|null} srcIn    the squares of the layer this one shares (metal), or null
 * @param {Float32Array|null} srcOut   where this layer's squares go for others, or null
 * @param {number} n
 * @param {number} sr
 * @param {number} vary
 * @returns {void}
 */
function renderLayer(v, st, into, tmp, srcIn, srcOut, n, sr, vary) {
  const kind = st.kind;
  if (kind === KIND_TONE) {
    for (let i = 0; i < n; i++) {
      if (st.stage === 0) { envNext(v, st, vary); tmp[i] = 0; continue; }
      if ((st.sub & (STEP - 1)) === 0) {
        // The pitch curve, worked out every STEP samples; the step glides there in a straight line.
        st.fast *= st.fastK; st.slow *= st.slowK; st.extra *= st.extraK; st.sinkE *= st.sinkK;
        st.incD = (toneInc(st, sr) - st.inc) / STEP;
      }
      st.sub++;
      st.inc += st.incD;
      const e = envNext(v, st, vary);
      let ph = st.ph + st.inc;
      ph -= ph | 0;
      st.ph = ph;
      let read = ph;
      if (st.fmAmt > 0) {
        let m = st.fmPh + st.inc * st.fmRatio;
        m -= m | 0;
        st.fmPh = m;
        const x = m * SINE_SIZE;
        const j = x | 0;
        read += st.fmAmt * (SINE[j] + (SINE[j + 1] - SINE[j]) * (x - j));
        st.fmAmt *= st.fmK;
        read -= Math.floor(read);
      }
      let s;
      if (st.wave === 1) s = read < 0.25 ? 4 * read : read < 0.75 ? 2 - 4 * read : 4 * read - 4;
      else { const x = read * SINE_SIZE; const j = x | 0; s = SINE[j] + (SINE[j + 1] - SINE[j]) * (x - j); }
      tmp[i] = s * e;
    }
  } else if (kind === KIND_PULSE) {
    for (let i = 0; i < n; i++) {
      if (st.stage === 0) { if (--st.wait <= 0) st.stage = 2; tmp[i] = 0; continue; }
      if (st.stage === 6) { tmp[i] = 0; continue; }
      const x = st.t / st.pulseLen;
      if (x >= 1) { st.stage = 6; tmp[i] = 0; continue; }
      const y = x * 0.5 * SINE_SIZE;
      const j = y | 0;
      tmp[i] = SINE[j] + (SINE[j + 1] - SINE[j]) * (y - j);
      st.t++;
    }
    for (let i = 0; i < n; i++) into[i] += tmp[i] * st.gain;
    return;
  } else if (kind === KIND_MODES) {
    // modes: the resonators (struck, and driven by fading noise), then the filters and the fade
    const f1 = st.f1, f2 = st.f2;
    const y1 = /** @type {Float64Array} */ (st.mY1), y2 = /** @type {Float64Array} */ (st.mY2);
    const a1 = /** @type {Float64Array} */ (st.mA1), a2 = /** @type {Float64Array} */ (st.mA2);
    const g = /** @type {Float64Array} */ (st.mG), now = /** @type {Float64Array} */ (st.mLNow);
    const N = st.nModes;
    let rng = v.rng;
    for (let i = 0; i < n; i++) {
      if (st.stage === 0) { envNext(v, st, vary); tmp[i] = 0; continue; }
      if (st.stage === 6) { tmp[i] = 0; continue; }
      if ((st.t & (STEP - 1)) === 0) {
        if (st.moving) { st.cut = st.cutTo + (st.cut - st.cutTo) * st.cutK; f1.set(sr, Math.exp(st.cut), st.q); }
        if (st.shimmer > 0) {
          const sh = /** @type {Float64Array} */ (st.mSh), inc = /** @type {Float64Array} */ (st.mShInc), lv = /** @type {Float64Array} */ (st.mL);
          for (let j = 0; j < N; j++) {
            let ph = sh[j] + inc[j];
            ph -= ph | 0;
            sh[j] = ph;
            now[j] = lv[j] * (1 + st.shimmer * SINE[(ph * SINE_SIZE) | 0]);
          }
        }
      }
      let sum = 0;
      if (st.nDrive > 0 && st.nDriveE > OFF) {
        rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
        const x = rng * NOISE_SCALE * st.nDrive * st.nDriveE;
        st.nDriveE *= st.nDriveK;
        if (st.shimmer > 0) {
          for (let j = 0; j < N; j++) {
            const y = a1[j] * y1[j] - a2[j] * y2[j] + g[j] * x;
            y2[j] = y1[j]; y1[j] = y;
            sum += y * now[j];
          }
        } else {
          for (let j = 0; j < N; j++) {
            const y = a1[j] * y1[j] - a2[j] * y2[j] + g[j] * x;
            y2[j] = y1[j]; y1[j] = y;
            sum += y;
          }
        }
      } else if (st.shimmer > 0) {
        for (let j = 0; j < N; j++) {
          const y = a1[j] * y1[j] - a2[j] * y2[j];
          y2[j] = y1[j]; y1[j] = y;
          sum += y * now[j];
        }
      } else {
        for (let j = 0; j < N; j++) {
          const y = a1[j] * y1[j] - a2[j] * y2[j];
          y2[j] = y1[j]; y1[j] = y;
          sum += y;
        }
      }
      if (srcIn) sum *= 1 - st.ringMix + st.ringMix * 2.3 * srcIn[i];
      const e = envNext(v, st, vary);
      let y = f1.mode === F_NONE ? sum : f1.run(sum);
      if (f2.mode !== F_NONE) y = f2.run(y);
      tmp[i] = y * e;
      st.t++;
    }
    v.rng = rng;
    f1.clean(); f2.clean();
    if (st.stage === 6) for (let j = 0; j < N; j++) { y1[j] = 0; y2[j] = 0; }
  } else {
    // noise and metal: a source, its filter (perhaps moving), a second fixed filter, the fade
    const f1 = st.f1, f2 = st.f2;
    let rng = v.rng;
    for (let i = 0; i < n; i++) {
      let src;
      if (kind === KIND_METAL) {
        if (srcIn) src = srcIn[i];
        else {
          const mPh = st.mPh, mInc = st.mInc;
          let sum = 0;
          if (st.fm > 0) {
            // round 2: three FM pairs of sines (1 bends 2, 3 bends 4, 5 bends 6), index falling to its floor
            const idx = st.fm * (st.fmFloor + (1 - st.fmFloor) * st.fmE) * (1 / (2 * Math.PI));
            st.fmE *= st.fmK2;
            for (let j = 0; j < 6; j += 2) {
              let m = mPh[j] + mInc[j]; m -= m | 0; mPh[j] = m;
              let c = mPh[j + 1] + mInc[j + 1]; c -= c | 0; mPh[j + 1] = c;
              const xm = m * SINE_SIZE; const km = xm | 0;
              let r = c + idx * (SINE[km] + (SINE[km + 1] - SINE[km]) * (xm - km));
              r -= Math.floor(r);
              const xc = r * SINE_SIZE; const kc = xc | 0;
              sum += SINE[kc] + (SINE[kc + 1] - SINE[kc]) * (xc - kc);
            }
            sum *= 0.35;
          } else if (st.ring) {
            for (let j = 0; j < 6; j += 2) {
              let a = mPh[j] + mInc[j]; a -= a | 0; mPh[j] = a;
              let b = mPh[j + 1] + mInc[j + 1]; b -= b | 0; mPh[j + 1] = b;
              let sa = a < 0.5 ? 1 : -1;
              sa += blep(a, mInc[j]); let ha = a + 0.5; ha -= ha | 0; sa -= blep(ha, mInc[j]);
              let sb = b < 0.5 ? 1 : -1;
              sb += blep(b, mInc[j + 1]); let hb = b + 0.5; hb -= hb | 0; sb -= blep(hb, mInc[j + 1]);
              sum += sa * sb;
            }
            sum *= 0.25;
          } else {
            for (let j = 0; j < 6; j++) {
              let a = mPh[j] + mInc[j]; a -= a | 0; mPh[j] = a;
              let sa = a < 0.5 ? 1 : -1;
              sa += blep(a, mInc[j]); let ha = a + 0.5; ha -= ha | 0; sa -= blep(ha, mInc[j]);
              sum += sa;
            }
            sum *= 1 / 6;
          }
          if (st.noiseMix > 0) {
            rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
            sum += (rng * NOISE_SCALE - sum) * st.noiseMix;
          }
          if (srcOut) srcOut[i] = sum;
          src = sum;
        }
      } else {
        rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
        const w = rng * NOISE_SCALE;
        if (st.pink) {
          st.b0 = 0.99765 * st.b0 + w * 0.099046;
          st.b1 = 0.963 * st.b1 + w * 0.2965164;
          st.b2 = 0.57 * st.b2 + w * 1.0526913;
          src = (st.b0 + st.b1 + st.b2 + w * 0.1848) * 0.25;
        } else src = w;
      }
      if (st.stage === 0) { envNext(v, st, vary); tmp[i] = 0; continue; }
      if (st.stage === 6) { tmp[i] = 0; continue; }
      if (st.moving && (st.t & (STEP - 1)) === 0) {
        st.cut = st.cutTo + (st.cut - st.cutTo) * st.cutK;
        f1.set(sr, Math.exp(st.cut), st.q);
      }
      const e = envNext(v, st, vary);
      let y = f1.mode === F_NONE ? src : f1.run(src);
      if (f2.mode !== F_NONE) y = f2.run(y);
      tmp[i] = y * e;
      st.t++;
    }
    v.rng = rng;
    f1.clean(); f2.clean();
  }
  if (st.sat !== S_NONE) saturate(tmp, n, st.sat, st.drive, v.driveMax, st.satSt);
  const g = st.gain;
  for (let i = 0; i < n; i++) into[i] += tmp[i] * g;
}

/**
 * Work buffers a drum track shares between its layered hits (they play one after the other).
 * @typedef {Object} HitScratch
 * @property {Float32Array} mix
 * @property {Float32Array} dry
 * @property {Float32Array} tmp
 * @property {Float32Array} junk
 * @property {Float32Array[]} src   one per layer: a metal layer's squares for the layers sharing them
 */

/**
 * @param {number} size
 * @param {number} layers
 * @returns {HitScratch}
 */
export function makeScratch(size, layers) {
  const src = [];
  for (let i = 0; i < layers; i++) src.push(new Float32Array(size));
  return { mix: new Float32Array(size), dry: new Float32Array(size), tmp: new Float32Array(size), junk: new Float32Array(size), src };
}

/**
 * Adds one block of a layered hit into the buffers.
 * @param {LayeredVoice} v
 * @param {Float32Array} outL
 * @param {Float32Array} outR
 * @param {number} at
 * @param {number} n
 * @param {number} sr
 * @param {HitScratch} scratch   every buffer at least n long
 * @returns {void}
 */
export function renderHit(v, outL, outR, at, n, sr, scratch) {
  const mix = scratch.mix, dry = scratch.dry, tmp = scratch.tmp;
  const vary = v.varyTime;
  mix.fill(0, 0, n);
  dry.fill(0, 0, n);
  let alive = false;
  for (let i = 0; i < v.count; i++) {
    const st = v.layers[i];
    if (!st.on) continue;
    const needed = st.stage !== 6 || st.feeds;
    if (!needed) continue;
    if (st.stage === 6 && st.feeds) {
      // Done itself, but later layers still use its squares: keep them coming, silently.
      renderLayer(v, st, scratch.junk, tmp, null, scratch.src[i], n, sr, vary);
      continue;
    }
    const srcIn = st.kind === KIND_METAL && st.source >= 0 ? scratch.src[st.source] : st.kind === KIND_MODES && st.ringBy >= 0 ? scratch.src[st.ringBy] : null;
    renderLayer(v, st, st.dry ? dry : mix, tmp, srcIn, st.feeds ? scratch.src[i] : null, n, sr, vary);
    if (st.stage !== 6) alive = true;
  }
  // The hit's own chain: pre boost and saturation, a second stage, its filters.
  if (v.sat !== S_NONE) {
    if (v.preOn) for (let i = 0; i < n; i++) mix[i] += v.pre.run(mix[i]) * v.preGain;
    saturate(mix, n, v.sat, v.drive, v.driveMax, v.satSt);
  }
  if (v.sat2 !== S_NONE) {
    if (v.preOn) for (let i = 0; i < n; i++) mix[i] += v.pre2.run(mix[i]) * v.preGain;
    saturate(mix, n, v.sat2, v.drive2, v.driveMax, v.sat2St);
  }
  if (v.lpOn) { for (let i = 0; i < n; i++) mix[i] = v.lp.run(mix[i]); v.lp.clean(); }
  if (v.hpOn) { for (let i = 0; i < n; i++) mix[i] = v.hp.run(mix[i]); v.hp.clean(); }
  if (v.preOn) { v.pre.clean(); v.pre2.clean(); }
  let age = v.age, choke = v.choke;
  let dcX = v.dcX, dcY = v.dcY;
  const end = v.end, endFade = v.endFade;
  for (let i = 0; i < n; i++) {
    let out = mix[i] + dry[i];
    if (v.dcOn) { const y = out - dcX + v.dcR * dcY; dcX = out; dcY = y; out = y; }
    if (age < v.boostLen) out *= 1 + v.boost * (1 - age / v.boostLen);
    if (v.push !== 0) {
      const x = out * v.push;
      out = (x > 3 ? 1 : x < -3 ? -1 : (x * (27 + x * x)) / (27 + 9 * x * x)) * v.after;
    }
    if (age >= end - endFade) out *= Math.max(0, (end - age) / endFade);
    if (v.chokeStep > 0) { choke -= v.chokeStep; if (choke < 0) choke = 0; out *= choke; }
    outL[at + i] += out * v.gL;
    outR[at + i] += out * v.gR;
    age++;
  }
  v.age = age; v.choke = choke;
  v.dcX = Math.abs(dcX) > 1e-20 ? dcX : 0; v.dcY = Math.abs(dcY) > 1e-20 ? dcY : 0;
  if (!alive || age >= end || (v.chokeStep > 0 && choke <= 0)) v.active = false;
}
