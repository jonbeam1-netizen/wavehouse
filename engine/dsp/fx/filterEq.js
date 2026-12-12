// The filter effect (the synth's own filter stages, on a whole track) and the 3-band EQ
// (low shelf, mid bell, high shelf; each band has a width, and the whole EQ a mix).
// The EQ's sound version 2 (item 118b; a stored EQ without the hidden "gen" param keeps version 1,
// bit for bit): the mid bell is the matched bell (common.js matchedBell), which keeps its analog
// shape right up to the top instead of being squeezed there.
import { FilterState, runFilter } from '../filter.js';
import { glideShare, biquadShape, biquadRun, matchedBell } from './common.js';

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
    /** lowFreq (log), lowGain, midFreq (log), midGain, midWidth, highFreq (log), highGain, lowWidth, highWidth, mix */
    this.goal = new Float64Array(10);
    this.now = new Float64Array(10);
    this.coef = new Float64Array(15);
    this.mem = new Float64Array(12);
    this.dryL = new Float32Array(env.block);
    this.dryR = new Float32Array(env.block);
    /** the mix at the end of the block before (the blend glides from it) */
    this.mixWas = 1;
    this.first = true;
    this.dirty = true;
    /** sound version (the hidden "gen" param) */
    this.gen = 1;
  }

  /**
   * Settings an old song does not have (the widths of the low and high band, the mix) count as
   * 1, which is exactly how it sounded before they existed.
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    const g = this.goal;
    g[0] = Math.log(p.lowFreq); g[1] = p.lowGain;
    g[2] = Math.log(p.midFreq); g[3] = p.midGain; g[4] = p.midWidth;
    g[5] = Math.log(p.highFreq); g[6] = p.highGain;
    g[7] = p.lowWidth > 0 ? p.lowWidth : 1;
    g[8] = p.highWidth > 0 ? p.highWidth : 1;
    g[9] = p.mix >= 0 ? Math.min(1, p.mix) : 1;
    if (this.first) { this.now.set(g); this.mixWas = g[9]; this.first = false; }
    this.gen = p.gen >= 2 ? 2 : 1;
    this.dirty = true;
  }

  /** @returns {void} */
  reset() {
    this.mem.fill(0);
  }

  /**
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at   always 0 (chains work on block-sized buffers)
   * @param {number} n
   * @returns {void}
   */
  process(L, R, at, n) {
    const sr = this.env.sampleRate;
    if (this.dirty) {
      // Glide, and work the filter shapes out again only while something is still moving.
      const share = glideShare(n, sr, this.env.fx.smoothMs);
      let moving = false;
      for (let i = 0; i < 10; i++) {
        const d = this.goal[i] - this.now[i];
        if (Math.abs(d) > 1e-5) { this.now[i] += d * share; moving = true; } else this.now[i] = this.goal[i];
      }
      const v = this.now;
      biquadShape('low', Math.exp(v[0]), v[1], v[7], sr, this.coef, 0);
      if (this.gen === 2) matchedBell(Math.exp(v[2]), v[3], v[4], sr, this.coef, 5);
      else biquadShape('bell', Math.exp(v[2]), v[3], v[4], sr, this.coef, 5);
      biquadShape('high', Math.exp(v[5]), v[6], v[8], sr, this.coef, 10);
      this.dirty = moving;
    }
    const v = this.now;
    // All of the effect (the usual case, and every old song): nothing to blend. Else keep what
    // came in, to mix it back under the EQ'd sound.
    const mix0 = this.mixWas;
    const mix1 = v[9];
    const blend = mix0 !== 1 || mix1 !== 1;
    if (blend) for (let i = 0; i < n; i++) { this.dryL[i] = L[at + i]; this.dryR[i] = R[at + i]; }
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
    if (blend) {
      const dm = (mix1 - mix0) / n;
      let m = mix0;
      for (let i = 0; i < n; i++) {
        m += dm;
        const dl = this.dryL[i], dr = this.dryR[i];
        L[at + i] = dl + (L[at + i] - dl) * m;
        R[at + i] = dr + (R[at + i] - dr) * m;
      }
    }
    this.mixWas = mix1;
  }
}
