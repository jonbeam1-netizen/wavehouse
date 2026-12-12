// A chain of effects (one per track, one on the master). It runs the effects in order, in place.
// So nothing clicks when the chain changes while sound plays:
//   - an effect that is added, removed, switched on or off fades in or out over a few ms,
//   - moving an effect to another place dips the whole chain to silence for a few ms, swaps the
//     order at the bottom of the dip and comes back up.
// An effect that is off costs nothing, and so does one in a mixer slot whose mix is 0 (it is then
// passed by exactly as if it were off). A mixer slot's mix (0..1) blends the effect with what came
// in; an instrument's own effects have no mix (all of it). A chain whose input and output have both been silent for a
// while goes to sleep (the sound thread then skips it until sound comes in again), so reverb and
// delay tails ring out fully first.
import { Distortion } from './distortion.js';
import { FilterFx, Eq } from './filterEq.js';
import { Delay } from './delay.js';
import { Reverb } from './reverb.js';
import { Pump } from './pump.js';
import { Compressor, Utility } from './dynamics.js';
import { Chorus, Flanger, Phaser } from './modulation.js';
import { Crusher, Tape } from './lofi.js';
import { Limiter, Clipper } from './peaks.js';
import { BandSquash } from './bands.js';

/** @typedef {import('./common.js').FxEnv} FxEnv */
/** @typedef {import('./common.js').FxBlock} FxBlock */
/** @typedef {import('../../../song/song.js').Effect} SongEffect */

/**
 * Item 116: the effects whose window is open on the page, by effect id: the loudest sample that
 * went into the effect [0] and came out of it [1] (after its slot's mix) since the last meter.
 * The sound thread fills it from MSG_WATCH_FX and empties the levels with each meter; it holds a
 * handful of ids at most, so a chain with no open window pays one size check per effect.
 * @type {Map<string, Float64Array>}
 */
export const FX_WATCH = new Map();

/**
 * The loudest sample of a block, kept in w[k] when louder.
 * @param {Float32Array} L
 * @param {Float32Array} R
 * @param {number} n
 * @param {Float64Array} w
 * @param {number} k
 * @returns {void}
 */
function watchPeak(L, R, n, w, k) {
  let p = w[k];
  for (let i = 0; i < n; i++) {
    const a = L[i] > 0 ? L[i] : -L[i];
    const b = R[i] > 0 ? R[i] : -R[i];
    if (a > p) p = a;
    if (b > p) p = b;
  }
  w[k] = p;
}

/** Every effect type the engine can make, by the type id in data/effectParams.json. */
const MAKERS = {
  distortion: (/** @type {FxEnv} */ env) => new Distortion(env),
  filter: (/** @type {FxEnv} */ env) => new FilterFx(env),
  eq: (/** @type {FxEnv} */ env) => new Eq(env),
  delay: (/** @type {FxEnv} */ env) => new Delay(env),
  reverb: (/** @type {FxEnv} */ env) => new Reverb(env),
  pump: (/** @type {FxEnv} */ env) => new Pump(env),
  compressor: (/** @type {FxEnv} */ env) => new Compressor(env),
  utility: (/** @type {FxEnv} */ env) => new Utility(env),
  chorus: (/** @type {FxEnv} */ env) => new Chorus(env),
  flanger: (/** @type {FxEnv} */ env) => new Flanger(env),
  phaser: (/** @type {FxEnv} */ env) => new Phaser(env),
  crusher: (/** @type {FxEnv} */ env) => new Crusher(env),
  tape: (/** @type {FxEnv} */ env) => new Tape(env),
  limiter: (/** @type {FxEnv} */ env) => new Limiter(env),
  clipper: (/** @type {FxEnv} */ env) => new Clipper(env),
  squash: (/** @type {FxEnv} */ env) => new BandSquash(env),
};

/**
 * One effect in a chain.
 * @typedef {Object} Slot
 * @property {string} id
 * @property {string} type
 * @property {any} proc
 * @property {number} target   1 on, 0 off or being removed
 * @property {number} fade     how far in it is now, 0..1
 * @property {boolean} removing
 * @property {number} mix      how much of it is heard now, 0..1 (a mixer slot's mix; 1 for an
 *                             instrument's own effect, which has none)
 * @property {number} mixGoal  where the mix is going
 * @property {boolean} cold    it was skipped (mix 0) and must start clean when it is heard again
 * @property {number} gen      its sound version (item 118b: a new version is made fresh, like a new type)
 */

export class EffectChain {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    /** @type {Slot[]} */
    this.slots = [];
    /** @type {Slot[]|null} a new order waiting for the bottom of the dip */
    this.pending = null;
    this.dip = 1;
    this.dryL = new Float32Array(env.block);
    this.dryR = new Float32Array(env.block);
    const sr = env.sampleRate;
    this.fadeSamples = Math.max(1, (env.fx.fadeMs * sr) / 1000);
    this.dipSamples = Math.max(1, (env.fx.dipMs * sr) / 1000);
    this.sleepSamples = env.fx.sleepSeconds * sr;
    this.quiet = env.fx.quiet;
    /** samples of silence in and out so far */
    this.idle = 0;
  }

  /** @returns {boolean} nothing in the chain does anything now */
  empty() {
    if (this.pending) return false;
    for (const s of this.slots) {
      if (s.target === 0 && s.fade === 0) continue;
      // Mixed all the way out (and not fading): it is passed by, like an effect that is off.
      if (s.mix === 0 && s.mixGoal === 0 && s.fade === s.target) continue;
      return false;
    }
    return true;
  }

  /** @returns {boolean} silent in and out long enough that it may be skipped while its input is silent */
  asleep() {
    return this.pending === null && this.dip >= 1 && this.idle >= this.sleepSamples;
  }

  /**
   * Takes the chain's list from the song. Called from a message handler (it may make memory).
   * @param {SongEffect[]} effects
   * @returns {void}
   */
  load(effects) {
    const list = Array.isArray(effects) ? effects.filter((fx) => fx && Object.prototype.hasOwnProperty.call(MAKERS, fx.type)) : [];
    const base = this.pending || this.slots;
    /** @type {Map<string, Slot>} */
    const old = new Map();
    for (const s of base) if (!s.removing) old.set(s.id, s);
    /** @type {Slot[]} */
    const wanted = [];
    for (const fx of list) {
      let slot = old.get(fx.id);
      // A mixer slot's mix (an instrument's own effect has none: all of it).
      const mix = typeof fx.mix === 'number' && fx.mix >= 0 ? Math.min(1, fx.mix) : 1;
      const gen = fx.params && fx.params.gen >= 2 ? 2 : 1;
      if (!slot || slot.type !== fx.type || slot.gen !== gen) {
        // A new effect starts at its mix (it fades in by its own fade). Item 118b: an effect that
        // takes another sound version ("Use today's sound") is made fresh too, so it is swapped at
        // the bottom of the chain's dip like a new type, instead of jumping mid-sound (a click).
        slot = { id: fx.id, type: fx.type, proc: MAKERS[/** @type {keyof MAKERS} */ (fx.type)](this.env), target: 0, fade: 0, removing: false, mix, mixGoal: mix, cold: false, gen };
      }
      slot.proc.set(fx.params || {}, typeof fx.link === 'string' ? fx.link : '');
      slot.target = fx.on === false ? 0 : 1;
      slot.mixGoal = mix;
      slot.removing = false;
      wanted.push(slot);
    }
    const keep = new Set(wanted.map((s) => s.id));
    const keptOld = base.filter((s) => !s.removing && keep.has(s.id)).map((s) => s.id);
    const keptNew = wanted.filter((s) => old.has(s.id) && old.get(s.id) === s).map((s) => s.id);
    if (keptOld.join('\n') === keptNew.join('\n')) {
      // Same order for the effects that stay: removed ones fade out where they are, new ones fade in.
      /** @type {Slot[]} */
      const merged = [];
      let j = 0;
      for (const s of base) {
        if (!keep.has(s.id) || s.removing || old.get(s.id) !== s) {
          if (s.fade > 0) { s.removing = true; s.target = 0; merged.push(s); }
          continue;
        }
        while (j < wanted.length && wanted[j] !== s) merged.push(wanted[j++]);
        if (j < wanted.length) merged.push(wanted[j++]);
      }
      while (j < wanted.length) merged.push(wanted[j++]);
      if (this.pending) this.pending = merged; else this.slots = merged;
    } else {
      // A new order: dip the chain, swap at the bottom.
      this.pending = wanted;
    }
  }

  /**
   * New settings for one effect of the chain, found by its id (automation moving one of its knobs):
   * the same as load() does for an effect that stays, without making anything new.
   * @param {string} id
   * @param {Object<string, number>} params
   * @param {string} link
   * @returns {void}
   */
  setParams(id, params, link) {
    for (let k = 0; k < this.slots.length; k++) {
      const s = this.slots[k];
      if (s.id === id && !s.removing) s.proc.set(params, link);
    }
    const pending = this.pending;
    if (pending) {
      for (let k = 0; k < pending.length; k++) {
        const s = pending[k];
        if (s.id === id && !s.removing) s.proc.set(params, link);
      }
    }
  }

  /**
   * Runs the chain over one block, in place.
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} n
   * @param {FxBlock} ctx
   * @returns {void}
   */
  process(L, R, n, ctx) {
    let inPeak = 0;
    for (let i = 0; i < n; i++) {
      const a = L[i] > 0 ? L[i] : -L[i];
      const b = R[i] > 0 ? R[i] : -R[i];
      if (a > inPeak) inPeak = a;
      if (b > inPeak) inPeak = b;
    }
    const dip0 = this.dip;
    const dipStep = n / this.dipSamples;
    // Item 118b: the order is swapped only once a whole block has ended at silence (before, the
    // swap came in the block that reached it, so that block's start, still a little loud, already
    // had the new effects: a small step).
    if (this.pending && dip0 <= 0) {
      this.slots = this.pending;
      this.pending = null;
    }
    if (this.pending) this.dip = Math.max(0, this.dip - dipStep);
    else if (this.dip < 1) this.dip = Math.min(1, this.dip + dipStep);

    const fadeStep = n / this.fadeSamples;
    let dead = 0;
    for (let k = 0; k < this.slots.length; k++) {
      const slot = this.slots[k];
      if (slot.fade === 0 && slot.target === 0) {
        if (slot.removing) dead++;
        continue;
      }
      // A mixer slot's mix glides to its goal as fast as a fade, and lands on it exactly.
      const m0 = slot.mix;
      let m1 = m0;
      if (m0 !== slot.mixGoal) {
        m1 = slot.mixGoal > m0 ? Math.min(slot.mixGoal, m0 + fadeStep) : Math.max(slot.mixGoal, m0 - fadeStep);
        slot.mix = m1;
      }
      const f0 = slot.fade;
      const f1 = f0 === slot.target ? f0 : slot.target > f0 ? Math.min(1, f0 + fadeStep) : Math.max(0, f0 - fadeStep);
      if (m0 === 0 && m1 === 0) {
        // Mixed all the way out: passed by, the same as off (and it costs nothing). It starts
        // clean when it is heard again.
        slot.fade = f1;
        slot.cold = true;
        continue;
      }
      const watch = FX_WATCH.size > 0 ? FX_WATCH.get(slot.id) : undefined;
      if (watch) watchPeak(L, R, n, watch, 0);
      if (f0 === 1 && slot.target === 1 && m0 === 1 && m1 === 1) {
        slot.proc.process(L, R, 0, n, ctx);
        if (watch) watchPeak(L, R, n, watch, 1);
        continue;
      }
      // Fading in or out, or mixed in part: blend the effect with what came in, a little more each sample.
      if (f0 === 0 || slot.cold) { slot.proc.reset(); slot.cold = false; }
      const dL = this.dryL, dR = this.dryR;
      for (let i = 0; i < n; i++) { dL[i] = L[i]; dR[i] = R[i]; }
      slot.proc.process(L, R, 0, n, ctx);
      // Times a mix of 1 is exact, so an instrument's own effect fades exactly as before mixes existed.
      const g0 = f0 * m0;
      const g1 = f1 * m1;
      const dg = (g1 - g0) / n;
      let g = g0;
      for (let i = 0; i < n; i++) {
        g += dg;
        L[i] = dL[i] + (L[i] - dL[i]) * g;
        R[i] = dR[i] + (R[i] - dR[i]) * g;
      }
      if (watch) watchPeak(L, R, n, watch, 1);
      slot.fade = f1;
    }
    if (dead > 0) {
      // Drop effects that have faded out after being removed (in place: no new memory).
      let w = 0;
      for (let k = 0; k < this.slots.length; k++) {
        const s = this.slots[k];
        if (!(s.removing && s.fade === 0)) this.slots[w++] = s;
      }
      this.slots.length = w;
    }
    if (dip0 < 1 || this.dip < 1) {
      const dd = (this.dip - dip0) / n;
      let d = dip0;
      for (let i = 0; i < n; i++) { d += dd; L[i] *= d; R[i] *= d; }
    }
    let outPeak = 0;
    for (let i = 0; i < n; i++) {
      const a = L[i] > 0 ? L[i] : -L[i];
      const b = R[i] > 0 ? R[i] : -R[i];
      if (a > outPeak) outPeak = a;
      if (b > outPeak) outPeak = b;
    }
    if (inPeak < this.quiet && outPeak < this.quiet) this.idle += n; else this.idle = 0;
  }
}
