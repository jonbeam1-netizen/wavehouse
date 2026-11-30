// The mixer: one strip per track (its effect chain, volume, pan, mute and solo) and the master
// stage (the master effect chain, the master volume and a safety limiter so a loud patch can
// never clip hard). Every level change glides over a block, so nothing clicks.
import { EffectChain } from './fx/chain.js';

/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../song/song.js').Effect} Effect */
/** @typedef {import('./fx/common.js').FxEnv} FxEnv */
/** @typedef {import('./fx/common.js').FxBlock} FxBlock */

export class TrackStrip {
  /**
   * @param {FxEnv} env
   * @param {number} fadeMs  how long a level change takes to arrive
   */
  constructor(env, fadeMs) {
    this.coef = 1 - Math.exp(-env.block / ((fadeMs * env.sampleRate) / 1000));
    this.gain = 0;
    this.goal = 0;
    this.panL = 1;
    this.panR = 1;
    this.goalL = 1;
    this.goalR = 1;
    /** loudest sample since the meter last read it, of either side */
    this.peak = 0;
    /** the same for the left and the right side on their own (after the fader and the pan) */
    this.peakL = 0;
    this.peakR = 0;
    /** the track was removed: fade out, then drop */
    this.dying = false;
    this.chain = new EffectChain(env);
  }

  /**
   * Takes the strip's settings from the song.
   * @param {Track} track
   * @param {boolean} anySolo  some track in the song is soloed
   * @param {boolean} snap     jump straight there (a new track)
   * @param {boolean} [effects] also reload the effect chain (default true; a fader move does not need it)
   * @returns {void}
   */
  set(track, anySolo, snap, effects) {
    const audible = !track.mute && (!anySolo || track.solo);
    this.goal = this.dying || !audible ? 0 : track.volume;
    const pan = track.pan;
    this.goalL = pan > 0 ? 1 - pan : 1;
    this.goalR = pan < 0 ? 1 + pan : 1;
    if (effects !== false) this.chain.load(track.effects);
    if (snap) { this.gain = this.goal; this.panL = this.goalL; this.panR = this.goalR; }
  }

  /** @returns {boolean} faded all the way out after being removed */
  gone() {
    return this.dying && this.gain < 1e-5;
  }

  /** Silent this block: the levels may jump to where they are going without a click. @returns {void} */
  skip() {
    this.gain = this.goal;
    this.panL = this.goalL;
    this.panR = this.goalR;
  }

  /**
   * Adds the track (its effects already run) into the master bus with its volume and pan.
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} n
   * @param {Float32Array} outL
   * @param {Float32Array} outR
   * @param {number} at  where this block goes in outL / outR
   * @returns {void}
   */
  mix(L, R, n, outL, outR, at) {
    const c = this.coef * n / L.length;
    const g1 = this.gain + (this.goal - this.gain) * c;
    const l1 = this.panL + (this.goalL - this.panL) * c;
    const r1 = this.panR + (this.goalR - this.panR) * c;
    const gl0 = this.gain * this.panL, gr0 = this.gain * this.panR;
    const dl = (g1 * l1 - gl0) / n, dr = (g1 * r1 - gr0) / n;
    let gl = gl0, gr = gr0;
    let pl = this.peakL, pr = this.peakR;
    for (let i = 0; i < n; i++) {
      gl += dl;
      gr += dr;
      const l = L[i] * gl;
      const r = R[i] * gr;
      outL[at + i] += l;
      outR[at + i] += r;
      const a = l > 0 ? l : -l;
      const b = r > 0 ? r : -r;
      if (a > pl) pl = a;
      if (b > pr) pr = b;
    }
    this.peakL = pl;
    this.peakR = pr;
    const peak = pl > pr ? pl : pr;
    if (peak > this.peak) this.peak = peak;
    this.gain = Math.abs(g1 - this.goal) < 1e-6 ? this.goal : g1;
    this.panL = l1;
    this.panR = r1;
  }
}

export class MasterStage {
  /**
   * @param {FxEnv} env
   * @param {number} fadeMs
   * @param {{threshold: number, releaseMs: number, ceiling: number}} limiter
   */
  constructor(env, fadeMs, limiter) {
    const sampleRate = env.sampleRate;
    this.coef = 1 - Math.exp(-env.block / ((fadeMs * sampleRate) / 1000));
    this.volume = 1;
    this.goal = 1;
    this.chain = new EffectChain(env);
    this.bufL = new Float32Array(env.block);
    this.bufR = new Float32Array(env.block);
    this.threshold = limiter.threshold;
    this.ceiling = limiter.ceiling;
    this.release = Math.exp(-1 / ((limiter.releaseMs * sampleRate) / 1000));
    this.env = 0;
    this.peakL = 0;
    this.peakR = 0;
    /** smallest limiter gain since the meter last read it */
    this.lowestGain = 1;
  }

  /**
   * @param {number} volume
   * @param {Effect[]} effects
   * @returns {void}
   */
  set(volume, effects) {
    this.goal = Number.isFinite(volume) ? volume : 1;
    this.chain.load(effects);
  }

  /**
   * Master effects, master volume and the safety limiter, in place, for one small block.
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at
   * @param {number} n
   * @param {FxBlock} ctx
   * @returns {void}
   */
  process(L, R, at, n, ctx) {
    if (!this.chain.empty()) {
      const bl = this.bufL, br = this.bufR;
      for (let i = 0; i < n; i++) { bl[i] = L[at + i]; br[i] = R[at + i]; }
      this.chain.process(bl, br, n, ctx);
      for (let i = 0; i < n; i++) { L[at + i] = bl[i]; R[at + i] = br[i]; }
    }
    const v1 = this.volume + (this.goal - this.volume) * this.coef * n / this.bufL.length;
    const dv = (v1 - this.volume) / n;
    let v = this.volume;
    let env = this.env;
    const rel = this.release;
    const thr = this.threshold;
    const ceil = this.ceiling;
    let pl = this.peakL, pr = this.peakR, low = this.lowestGain;
    for (let i = at; i < at + n; i++) {
      v += dv;
      let l = L[i] * v;
      let r = R[i] * v;
      // A bad number from anywhere upstream never reaches the speakers.
      if (!(l === l) || l > 1e4 || l < -1e4) l = 0;
      if (!(r === r) || r > 1e4 || r < -1e4) r = 0;
      const a = Math.max(l > 0 ? l : -l, r > 0 ? r : -r);
      // The limiter's level jumps up at once and falls back slowly, so loud peaks are caught
      // on the first sample and the gain comes back without pumping.
      env = a > env ? a : a + (env - a) * rel;
      const g = env > thr ? thr / env : 1;
      if (g < low) low = g;
      l *= g;
      r *= g;
      if (l > ceil) l = ceil; else if (l < -ceil) l = -ceil;
      if (r > ceil) r = ceil; else if (r < -ceil) r = -ceil;
      L[i] = l;
      R[i] = r;
      const al = l > 0 ? l : -l, ar = r > 0 ? r : -r;
      if (al > pl) pl = al;
      if (ar > pr) pr = ar;
    }
    this.volume = v1;
    this.env = env < 1e-20 ? 0 : env;
    this.peakL = pl; this.peakR = pr; this.lowestGain = low;
  }
}
