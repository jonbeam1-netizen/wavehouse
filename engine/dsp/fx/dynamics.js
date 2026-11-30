// The compressor and the utility.
//   compressor: a clean feed-forward design. It measures the louder of left and right (or, with a
//     link, the level of another track: a sidechain), works out how many dB to turn down (with a
//     soft knee of a settable width), and smooths that amount in dB with its own attack and
//     release. Smoothing the turn-down itself (not the level) keeps slow settings free of pumping
//     artefacts, and nothing ever jumps, so it does not click.
//   utility: gain, pan and stereo width, plus mono, invert left or right, swap left and right, and
//     a mix.
import { glideShare, dbToGain } from './common.js';

/** @typedef {import('./common.js').FxEnv} FxEnv */
/** @typedef {import('./common.js').FxBlock} FxBlock */

export class Compressor {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    /** the track it listens to ('' = its own sound) */
    this.link = '';
    /** threshold dB, ratio, attack ms, release ms, make-up dB, mix, knee dB */
    this.goal = new Float64Array(7);
    this.now = new Float64Array(7);
    this.first = true;
    /** dB of turn-down right now */
    this.down = 0;
    /** smallest gain since someone last asked (the gain-reduction meter reads it, then sets it to 1) */
    this.lowest = 1;
  }

  /**
   * @param {Object<string, number>} p
   * @param {string} [link]  a track id: listen to that track's level instead of its own sound
   * @returns {void}
   */
  set(p, link) {
    this.link = typeof link === 'string' ? link : '';
    const g = this.goal;
    g[0] = p.threshold; g[1] = Math.max(1, p.ratio); g[2] = p.attack; g[3] = p.release; g[4] = p.makeup; g[5] = p.mix;
    // An old song has no knee: the knee every compressor had then.
    g[6] = p.knee >= 0 ? p.knee : this.env.fx.compKneeDb;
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
   * @param {FxBlock} [ctx]
   * @returns {void}
   */
  process(L, R, at, n, ctx) {
    const sr = this.env.sampleRate;
    const share = glideShare(n, sr, this.env.fx.smoothMs);
    const make0 = dbToGain(this.now[4]);
    const mix0 = this.now[5];
    for (let i = 0; i < 7; i++) this.now[i] += (this.goal[i] - this.now[i]) * share;
    const thr = this.now[0];
    const slope = 1 - 1 / this.now[1];
    const knee = this.now[6];
    const half = knee / 2;
    const aA = Math.exp(-1 / Math.max(1, (this.now[2] * sr) / 1000));
    const aR = Math.exp(-1 / Math.max(1, (this.now[3] * sr) / 1000));
    const make1 = dbToGain(this.now[4]);
    const dMake = (make1 - make0) / n;
    const dMix = (this.now[5] - mix0) / n;
    let make = make0, mix = mix0;
    let down = this.down;
    let lowest = this.lowest;
    // Listening to another track: its level in the small block before (see pump.js), the same for
    // every sample of this block. It is that track after its effects, before its fader and mute.
    const side = this.link !== '' && !!ctx;
    let sideDb = -180;
    if (side) {
      const level = /** @type {FxBlock} */ (ctx).levelOf(this.link);
      sideDb = level > 1e-9 ? 20 * Math.log10(level) : -180;
    }
    for (let i = at; i < at + n; i++) {
      const l = L[i], r = R[i];
      let db = sideDb;
      if (!side) {
        const x = Math.max(l > 0 ? l : -l, r > 0 ? r : -r);
        db = x > 1e-9 ? 20 * Math.log10(x) : -180;
      }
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
    /** gain (linear), pan, width, left sign (1 or -1), right sign, swap (0 or 1), mix */
    this.goal = new Float64Array(7);
    this.now = new Float64Array(7);
    /** the same seven at the end of the block before */
    this.was = new Float64Array(7);
    this.first = true;
  }

  /**
   * Settings an old song does not have (mono, invert, swap, mix) count as "off" and "all of it".
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    const g = this.goal;
    g[0] = dbToGain(p.gain);
    g[1] = Math.max(-1, Math.min(1, p.pan));
    // Mono is the width all the way down.
    g[2] = p.mono >= 0.5 ? 0 : Math.max(0, p.width);
    g[3] = p.invertL >= 0.5 ? -1 : 1;
    g[4] = p.invertR >= 0.5 ? -1 : 1;
    g[5] = p.swap >= 0.5 ? 1 : 0;
    g[6] = p.mix >= 0 ? Math.min(1, p.mix) : 1;
    if (this.first) { this.now.set(g); this.first = false; }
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
    const v = this.now;
    const w = this.was;
    w.set(v);
    for (let i = 0; i < 3; i++) v[i] += (this.goal[i] - v[i]) * share;
    // The switches and the mix land exactly on their goal, so the plain path below is used again
    // once they are back at "off".
    for (let i = 3; i < 7; i++) {
      const d = this.goal[i] - v[i];
      if (Math.abs(d) > 1e-5) v[i] += d * share; else v[i] = this.goal[i];
    }
    const dg = (v[0] - w[0]) / n, dp = (v[1] - w[1]) / n, dw = (v[2] - w[2]) / n;
    let g = w[0], p = w[1], wd = w[2];
    if (w[3] === 1 && v[3] === 1 && w[4] === 1 && v[4] === 1 && w[5] === 0 && v[5] === 0 && w[6] === 1 && v[6] === 1) {
      // Gain, pan and width only: every old song.
      for (let i = at; i < at + n; i++) {
        g += dg; p += dp; wd += dw;
        const mid = (L[i] + R[i]) * 0.5;
        const side = (L[i] - R[i]) * 0.5 * wd;
        const gl = g * (p > 0 ? 1 - p : 1);
        const gr = g * (p < 0 ? 1 + p : 1);
        L[i] = (mid + side) * gl;
        R[i] = (mid - side) * gr;
      }
      return;
    }
    // Swap, then invert, then width (or mono), gain and pan; the mix blends that with what came in.
    // Each switch glides (a swap crosses over, an invert passes through silence), so none clicks.
    const dil = (v[3] - w[3]) / n, dir = (v[4] - w[4]) / n, dsw = (v[5] - w[5]) / n, dmx = (v[6] - w[6]) / n;
    let il = w[3], ir = w[4], sw = w[5], mx = w[6];
    for (let i = at; i < at + n; i++) {
      g += dg; p += dp; wd += dw; il += dil; ir += dir; sw += dsw; mx += dmx;
      const x = L[i], y = R[i];
      const a = (x + (y - x) * sw) * il;
      const b = (y + (x - y) * sw) * ir;
      const mid = (a + b) * 0.5;
      const side = (a - b) * 0.5 * wd;
      const gl = g * (p > 0 ? 1 - p : 1);
      const gr = g * (p < 0 ? 1 + p : 1);
      L[i] = x + ((mid + side) * gl - x) * mx;
      R[i] = y + ((mid - side) * gr - y) * mx;
    }
  }
}
