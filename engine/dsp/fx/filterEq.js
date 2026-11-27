// The filter effect (the synth's own filter stages, on a whole track) and the 3-band EQ
// (low shelf, mid bell, high shelf).
import { FilterState, runFilter } from '../filter.js';
import { glideShare, biquadShape, biquadRun } from './common.js';

/** @typedef {import('./common.js').FxEnv} FxEnv */

export class FilterFx {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    this.state = new FilterState();
    this.dryL = new Float32Array(env.block);
    this.dryR = new Float32Array(env.block);
    this.g3 = new Float64Array(3);
    this.mode = 1;
    /** log cutoff, resonance, mix */
    this.goal = new Float64Array(3);
    this.now = new Float64Array(3);
    this.first = true;
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    // The types are listed in the same order as the synth's first six filter types.
    this.mode = Math.max(0, Math.min(5, Math.round(p.mode || 0)));
    this.goal[0] = Math.log(p.cutoff);
    this.goal[1] = p.res;
    this.goal[2] = p.mix;
    if (this.first) { this.now.set(this.goal); this.first = false; }
  }

  /** @returns {void} */
  reset() {
    this.state.reset();
  }

  /**
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at   always 0 (chains work on block-sized buffers)
   * @param {number} n
   * @returns {void}
   */
  process(L, R, at, n) {
    const share = glideShare(n, this.env.sampleRate, this.env.fx.smoothMs);
    for (let i = 0; i < 3; i++) this.now[i] += (this.goal[i] - this.now[i]) * share;
    runFilter(this.state, this.mode, L, R, n, Math.exp(this.now[0]), this.now[1], 0, this.now[2],
      this.env.filterContext, this.dryL, this.dryR, this.g3);
  }
}

export class Eq {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    /** lowFreq (log), lowGain, midFreq (log), midGain, midWidth, highFreq (log), highGain */
    this.goal = new Float64Array(7);
    this.now = new Float64Array(7);
    this.coef = new Float64Array(15);
    this.mem = new Float64Array(12);
    this.first = true;
    this.dirty = true;
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    const g = this.goal;
    g[0] = Math.log(p.lowFreq); g[1] = p.lowGain;
    g[2] = Math.log(p.midFreq); g[3] = p.midGain; g[4] = p.midWidth;
    g[5] = Math.log(p.highFreq); g[6] = p.highGain;
    if (this.first) { this.now.set(g); this.first = false; }
    this.dirty = true;
  }

  /** @returns {void} */
  reset() {
    this.mem.fill(0);
  }

  /**
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at
   * @param {number} n
   * @returns {void}
   */
  process(L, R, at, n) {
    const sr = this.env.sampleRate;
    if (this.dirty) {
      // Glide, and work the filter shapes out again only while something is still moving.
      const share = glideShare(n, sr, this.env.fx.smoothMs);
      let moving = false;
      for (let i = 0; i < 7; i++) {
        const d = this.goal[i] - this.now[i];
        if (Math.abs(d) > 1e-5) { this.now[i] += d * share; moving = true; } else this.now[i] = this.goal[i];
      }
      const v = this.now;
      biquadShape('low', Math.exp(v[0]), v[1], 1, sr, this.coef, 0);
      biquadShape('bell', Math.exp(v[2]), v[3], v[4], sr, this.coef, 5);
      biquadShape('high', Math.exp(v[5]), v[6], 1, sr, this.coef, 10);
      this.dirty = moving;
    }
    const v = this.now;
    // A band at 0 dB does nothing, so it is skipped (its memory is cleared, so it starts clean later).
    for (let b = 0; b < 3; b++) {
      const gainDb = v[b === 0 ? 1 : b === 1 ? 3 : 6];
      if (gainDb !== 0) {
        biquadRun(L, at, n, this.coef, b * 5, this.mem, b * 4);
        biquadRun(R, at, n, this.coef, b * 5, this.mem, b * 4 + 2);
      } else {
        for (let k = b * 4; k < b * 4 + 4; k++) this.mem[k] = 0;
      }
    }
  }
}
