// The compressor and the utility.
//   compressor: a clean feed-forward design. It measures the louder of left and right, works out
//     how many dB to turn down (with a soft knee), and smooths that amount in dB with its own attack
//     and release. Smoothing the turn-down itself (not the level) keeps slow settings free of
//     pumping artefacts, and nothing ever jumps, so it does not click.
//   utility: gain, pan and stereo width.
import { glideShare, dbToGain } from './common.js';

/** @typedef {import('./common.js').FxEnv} FxEnv */

export class Compressor {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    /** threshold dB, ratio, attack ms, release ms, make-up dB, mix */
    this.goal = new Float64Array(6);
    this.now = new Float64Array(6);
    this.first = true;
    /** dB of turn-down right now */
    this.down = 0;
    /** smallest gain since someone last asked (for checks) */
    this.lowest = 1;
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    const g = this.goal;
    g[0] = p.threshold; g[1] = Math.max(1, p.ratio); g[2] = p.attack; g[3] = p.release; g[4] = p.makeup; g[5] = p.mix;
    if (this.first) { this.now.set(g); this.first = false; }
  }

  /** @returns {void} */
  reset() {
    this.down = 0;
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
    const share = glideShare(n, sr, this.env.fx.smoothMs);
    const make0 = dbToGain(this.now[4]);
    const mix0 = this.now[5];
    for (let i = 0; i < 6; i++) this.now[i] += (this.goal[i] - this.now[i]) * share;
    const thr = this.now[0];
    const slope = 1 - 1 / this.now[1];
    const knee = this.env.fx.compKneeDb;
    const half = knee / 2;
    const aA = Math.exp(-1 / Math.max(1, (this.now[2] * sr) / 1000));
    const aR = Math.exp(-1 / Math.max(1, (this.now[3] * sr) / 1000));
    const make1 = dbToGain(this.now[4]);
    const dMake = (make1 - make0) / n;
    const dMix = (this.now[5] - mix0) / n;
    let make = make0, mix = mix0;
    let down = this.down;
    let lowest = this.lowest;
    for (let i = at; i < at + n; i++) {
      const l = L[i], r = R[i];
      const x = Math.max(l > 0 ? l : -l, r > 0 ? r : -r);
      const db = x > 1e-9 ? 20 * Math.log10(x) : -180;
      const over = db - thr;
      let want = 0;
      if (over >= half) want = over * slope;
      else if (over > -half) { const k = over + half; want = (slope * k * k) / (2 * knee); }
      down = want > down ? want + (down - want) * aA : want + (down - want) * aR;
      make += dMake;
      mix += dMix;
      const g = Math.pow(10, -down / 20);
      if (g < lowest) lowest = g;
      const wet = g * make;
      const k = 1 - mix + mix * wet;
      L[i] = l * k;
      R[i] = r * k;
    }
    this.down = down < 1e-9 ? 0 : down;
    this.lowest = lowest;
  }
}

export class Utility {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    /** gain (linear), pan, width */
    this.goal = new Float64Array(3);
    this.now = new Float64Array(3);
    this.first = true;
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    this.goal[0] = dbToGain(p.gain);
    this.goal[1] = Math.max(-1, Math.min(1, p.pan));
    this.goal[2] = Math.max(0, p.width);
    if (this.first) { this.now.set(this.goal); this.first = false; }
  }

  /** @returns {void} */
  reset() {}

  /**
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at
   * @param {number} n
   * @returns {void}
   */
  process(L, R, at, n) {
    const share = glideShare(n, this.env.sampleRate, this.env.fx.smoothMs);
    const g0 = this.now[0], p0 = this.now[1], w0 = this.now[2];
    for (let i = 0; i < 3; i++) this.now[i] += (this.goal[i] - this.now[i]) * share;
    const dg = (this.now[0] - g0) / n, dp = (this.now[1] - p0) / n, dw = (this.now[2] - w0) / n;
    let g = g0, p = p0, w = w0;
    for (let i = at; i < at + n; i++) {
      g += dg; p += dp; w += dw;
      const mid = (L[i] + R[i]) * 0.5;
      const side = (L[i] - R[i]) * 0.5 * w;
      const gl = g * (p > 0 ? 1 - p : 1);
      const gr = g * (p < 0 ? 1 + p : 1);
      L[i] = (mid + side) * gl;
      R[i] = (mid - side) * gr;
    }
  }
}
