// The mixer: one strip per track (its effects, volume, pan, mute and solo) and the master stage
// (the master effects, the master volume and a safety limiter so a loud patch can never clip
// hard). Every level change glides over a block, so nothing clicks.

/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../song/song.js').Effect} Effect */

/**
 * A chain of effects. Empty for now: the effects rack comes in stage 4 and fills this in.
 * process() runs the effects in order, in place.
 */
export class EffectChain {
  constructor() {
    /** @type {Effect[]} */
    this.effects = [];
  }

  /**
   * @param {Effect[]} effects  the song's list for this chain
   * @returns {void}
   */
  load(effects) {
    this.effects = Array.isArray(effects) ? effects : [];
  }

  /**
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} n
   * @returns {void}
   */
  process(L, R, n) {
    // Stage 4: each effect type gets its own processor here.
  }
}

export class TrackStrip {
  /**
   * @param {number} sampleRate
   * @param {number} block
   * @param {number} fadeMs  how long a level change takes to arrive
   */
  constructor(sampleRate, block, fadeMs) {
    this.coef = 1 - Math.exp(-block / ((fadeMs * sampleRate) / 1000));
    this.gain = 0;
    this.goal = 0;
    this.panL = 1;
    this.panR = 1;
    this.goalL = 1;
    this.goalR = 1;
    /** loudest sample since the meter last read it */
    this.peak = 0;
    /** the track was removed: fade out, then drop */
    this.dying = false;
    this.chain = new EffectChain();
  }

  /**
   * Takes the strip's settings from the song.
   * @param {Track} track
   * @param {boolean} anySolo  some track in the song is soloed
   * @param {boolean} snap     jump straight there (a new track)
   * @returns {void}
   */
  set(track, anySolo, snap) {
    const audible = !track.mute && (!anySolo || track.solo);
    this.goal = this.dying || !audible ? 0 : track.volume;
    const pan = track.pan;
    this.goalL = pan > 0 ? 1 - pan : 1;
    this.goalR = pan < 0 ? 1 + pan : 1;
    this.chain.load(track.effects);
    if (snap) { this.gain = this.goal; this.panL = this.goalL; this.panR = this.goalR; }
  }

  /** @returns {boolean} faded all the way out after being removed */
  gone() {
    return this.dying && this.gain < 1e-5;
  }

  /**
   * Runs the track's effects, then adds it into the master bus with its volume and pan.
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} n
   * @param {Float32Array} outL
   * @param {Float32Array} outR
   * @param {number} at  where this block goes in outL / outR
   * @returns {void}
   */
  mix(L, R, n, outL, outR, at) {
    this.chain.process(L, R, n);
    const c = this.coef;
    const g1 = this.gain + (this.goal - this.gain) * c;
    const l1 = this.panL + (this.goalL - this.panL) * c;
    const r1 = this.panR + (this.goalR - this.panR) * c;
    const gl0 = this.gain * this.panL, gr0 = this.gain * this.panR;
    const dl = (g1 * l1 - gl0) / n, dr = (g1 * r1 - gr0) / n;
    let gl = gl0, gr = gr0;
    let peak = this.peak;
    for (let i = 0; i < n; i++) {
      gl += dl;
      gr += dr;
      const l = L[i] * gl;
      const r = R[i] * gr;
      outL[at + i] += l;
      outR[at + i] += r;
      const a = l > 0 ? l : -l;
      const b = r > 0 ? r : -r;
      if (a > peak) peak = a;
      if (b > peak) peak = b;
    }
    this.peak = peak;
    this.gain = Math.abs(g1 - this.goal) < 1e-6 ? this.goal : g1;
    this.panL = l1;
    this.panR = r1;
  }
}

export class MasterStage {
  /**
   * @param {number} sampleRate
   * @param {number} block
   * @param {number} fadeMs
   * @param {{threshold: number, releaseMs: number, ceiling: number}} limiter
   */
  constructor(sampleRate, block, fadeMs, limiter) {
    this.coef = 1 - Math.exp(-block / ((fadeMs * sampleRate) / 1000));
    this.volume = 1;
    this.goal = 1;
    this.chain = new EffectChain();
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
   * Master effects, master volume and the safety limiter, in place.
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at
   * @param {number} n
   * @returns {void}
   */
  process(L, R, at, n) {
    if (at === 0) this.chain.process(L, R, L.length);
    const v1 = this.volume + (this.goal - this.volume) * this.coef;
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
