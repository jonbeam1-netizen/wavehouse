// The sound bank of the sound thread: every sound a sampler or a kit pad may play, by its key
// ("builtin:kick", later "file:<id>"). A sound is plain data (BankSound below): a sample rate and
// its samples, one or two channels, plus quieter copies at half the rate each for playing it high
// up without harshness (engine/sounds/levels.js makes them, never the sound thread).
//
// Sounds arrive from the page (MSG_SOUND_ADD, the arrays handed over, not copied) and can be
// forgotten (MSG_SOUND_FORGET). Adding and forgetting run in message handlers, never inside the
// making of sound. A track that wants a sound the bank does not have asks for it once (want());
// the processor tells the page (MSG_NEED_SOUNDS) and until it arrives that sound plays silence.
// A voice that is playing a sound keeps its own reference to the arrays, so forgetting a sound
// never cuts a note off with a click.
//
// Reading a sound: readAt() is 4-point (cubic Hermite) interpolation at a fractional position,
// with silence outside the sound; the voices pick the level (0 = the sound itself, 1 = half the
// rate, ...) from how fast they read.

/**
 * One sound as the bank keeps it.
 * @typedef {Object} BankSound
 * @property {number} rate                 samples a second of level 0
 * @property {number} frames               length of level 0, in samples
 * @property {number} channels             1 or 2
 * @property {number} peak                 the loudest sample of level 0 (0..), for Normalise
 * @property {Float32Array[][]} levels     levels[k][channel]: level k has rate / 2^k, frames ceil(frames / 2^k)
 * @property {BankLayer[]|null} layers     item 123: a recorded drum's velocity layers, soft to hard (null:
 *                                         one sound for every velocity). The sound's own fields are the
 *                                         hardest layer's, so a sampler simply plays that one.
 */

/**
 * One velocity layer of a sound: it plays notes up to `upTo` (0..1; the last layer plays the rest).
 * @typedef {Object} BankLayer
 * @property {number} upTo
 * @property {BankSound} sound
 */

/** The most levels a sound may bring. */
export const MAX_LEVELS = 8;

/**
 * Checks a sound that came in a message, and returns it in the bank's own shape, or null.
 * @param {any} s   { rate, peak?, levels: Float32Array[][] }
 * @returns {BankSound|null}
 */
export function bankSoundOf(s) {
  const one = oneSoundOf(s);
  if (!one || !Array.isArray(s.layers) || s.layers.length === 0) return one;
  /** @type {BankLayer[]} */
  const layers = [];
  for (const l of s.layers) {
    const sound = oneSoundOf(l);
    if (!sound) return one;
    const upTo = Number(l.upTo);
    layers.push({ upTo: upTo > 0 && upTo <= 1 ? upTo : 1, sound });
  }
  layers[layers.length - 1].upTo = 1;
  one.layers = layers;
  return one;
}

/**
 * One sound (its levels) as the bank keeps it, or null; layers are left to bankSoundOf.
 * @param {any} s
 * @returns {BankSound|null}
 */
function oneSoundOf(s) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.levels) || s.levels.length < 1) return null;
  const rate = Number(s.rate);
  if (!(rate >= 1000 && rate <= 384000)) return null;
  const base = s.levels[0];
  if (!Array.isArray(base) || (base.length !== 1 && base.length !== 2)) return null;
  for (const ch of base) if (!(ch instanceof Float32Array) || ch.length !== base[0].length) return null;
  const channels = base.length;
  /** @type {Float32Array[][]} */
  const levels = [base];
  for (let k = 1; k < Math.min(MAX_LEVELS, s.levels.length); k++) {
    const lv = s.levels[k];
    if (!Array.isArray(lv) || lv.length !== channels || !lv.every((c) => c instanceof Float32Array)) break;
    levels.push(lv);
  }
  let peak = Number(s.peak);
  if (!(peak >= 0) || !Number.isFinite(peak)) {
    peak = 0;
    for (const ch of base) for (let i = 0; i < ch.length; i++) { const a = ch[i] < 0 ? -ch[i] : ch[i]; if (a > peak) peak = a; }
  }
  return { rate, frames: base[0].length, channels, peak, levels, layers: null };
}

/**
 * Item 123: the layer of a sound a note of this velocity plays, and the gain inside that layer: a
 * note at the layer's top velocity plays it as recorded, one at the bottom `spanDb` quieter (the
 * next softer layer takes over below), so the loudness moves smoothly with velocity.
 * @param {BankLayer[]} layers   soft to hard
 * @param {number} vel           0..1
 * @param {number} spanDb
 * @returns {{sound: BankSound, gain: number}}
 */
export function layerFor(layers, vel, spanDb) {
  let k = 0;
  while (k < layers.length - 1 && vel > layers[k].upTo) k++;
  const hi = layers[k].upTo;
  const lo = k > 0 ? layers[k - 1].upTo : 0;
  const below = hi > lo ? Math.max(0, Math.min(1, (hi - vel) / (hi - lo))) : 0;
  return { sound: layers[k].sound, gain: Math.pow(10, (-spanDb * below) / 20) };
}

export class SoundBank {
  constructor() {
    /** @type {Map<string, BankSound>} */
    this.sounds = new Map();
    /** @type {Set<string>} keys already asked for and not here yet */
    this.asked = new Set();
    /** @type {string[]} keys to ask the page for (the processor empties it) */
    this.need = [];
  }

  /**
   * The sound by its key, or null. Never asks (it runs while sound is being made).
   * @param {string} key
   * @returns {BankSound|null}
   */
  get(key) {
    if (key === '') return null;
    const s = this.sounds.get(key);
    return s === undefined ? null : s;
  }

  /**
   * A track wants this sound: when the bank does not have it, it is asked for (once). Called from
   * message handlers (a track loading), never while sound is being made.
   * @param {string} key
   * @returns {void}
   */
  want(key) {
    if (key === '' || this.sounds.has(key) || this.asked.has(key)) return;
    this.asked.add(key);
    this.need.push(key);
  }

  /**
   * @param {string} key
   * @param {any} sound
   * @returns {boolean} false when the sound was not usable
   */
  add(key, sound) {
    if (typeof key !== 'string' || key === '') return false;
    const s = bankSoundOf(sound);
    if (!s) return false;
    this.sounds.set(key, s);
    this.asked.delete(key);
    return true;
  }

  /**
   * @param {string} key
   * @returns {void}
   */
  forget(key) {
    this.sounds.delete(key);
    this.asked.delete(key);
  }
}

/**
 * One channel of a level read at a fractional position, 4-point cubic Hermite (Catmull-Rom):
 * smooth and cheap, much cleaner than a straight line between two samples. Outside the samples
 * it reads silence.
 * @param {Float32Array} d
 * @param {number} x   position in samples of this level
 * @returns {number}
 */
export function readAt(d, x) {
  const i = Math.floor(x);
  const f = x - i;
  const len = d.length;
  const ym1 = i >= 1 && i - 1 < len ? d[i - 1] : 0;
  const y0 = i >= 0 && i < len ? d[i] : 0;
  const y1 = i + 1 >= 0 && i + 1 < len ? d[i + 1] : 0;
  const y2 = i + 2 >= 0 && i + 2 < len ? d[i + 2] : 0;
  const c1 = 0.5 * (y1 - ym1);
  const c2 = ym1 - 2.5 * y0 + 2 * y1 - 0.5 * y2;
  const c3 = 0.5 * (y2 - ym1) + 1.5 * (y0 - y1);
  return ((c3 * f + c2) * f + c1) * f + y0;
}

/**
 * Which level to read when reading `step` samples of level 0 per output sample: the one whose
 * rate brings the step nearest to 1 (a step of 1.5 reads level 1 at 0.75), so nothing above the
 * output's top note folds back down. Never past the last level the sound has.
 * @param {number} step
 * @param {number} count   levels the sound has
 * @returns {number}
 */
export function levelFor(step, count) {
  if (!(step > 1.41) || count <= 1) return 0;
  const k = Math.floor(Math.log2(step) + 0.5);
  return k < count ? k : count - 1;
}
