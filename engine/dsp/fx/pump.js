// Pump: ducks the volume. Two ways:
//   - no link: in time with the beat. At the start of every note length (the rate) the level dips
//     by the depth and comes back over the release time, along a curve (the shape).
//   - linked to a track: ducks under that track's level (sidechain), with attack, release, depth
//     and threshold. The linked track's level comes from the block before (32 samples, under a
//     millisecond), so the order the tracks are made in does not matter.
import { glideShare } from './common.js';
import { shapeCurve } from '../paramMap.js';

/** @typedef {import('./common.js').FxEnv} FxEnv */
/** @typedef {import('./common.js').FxBlock} FxBlock */

const SHAPE_SIZE = 256;

export class Pump {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    this.link = '';
    this.rate = 2;
    this.shape = new Float32Array(SHAPE_SIZE + 1);
    this.curve = NaN;
    /** depth, release ms, attack ms, threshold dB */
    this.goal = new Float64Array(4);
    this.now = new Float64Array(4);
    this.first = true;
    this.gain = 1;
    this.follow = 0;
    this.clickShare = 1 - Math.exp(-1 / ((env.fx.pumpClickMs * env.sampleRate) / 1000));
  }

  /**
   * @param {Object<string, number>} p
   * @param {string} link
   * @returns {void}
   */
  set(p, link) {
    this.link = typeof link === 'string' ? link : '';
    this.rate = Math.round(p.rate || 0);
    this.goal[0] = p.depth;
    this.goal[1] = p.release;
    this.goal[2] = p.attack;
    this.goal[3] = p.threshold;
    if (p.shape !== this.curve) {
      // The way back up from the dip, drawn once with the same curve maths as the screens.
      this.curve = p.shape;
      for (let i = 0; i <= SHAPE_SIZE; i++) this.shape[i] = shapeCurve(i / SHAPE_SIZE, p.shape);
    }
    if (this.first) { this.now.set(this.goal); this.first = false; }
  }

  /** @returns {void} */
  reset() {
    this.gain = 1;
    this.follow = 0;
  }

  /**
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at
   * @param {number} n
   * @param {FxBlock} ctx
   * @returns {void}
   */
  process(L, R, at, n, ctx) {
    const sr = this.env.sampleRate;
    const fx = this.env.fx;
    const share = glideShare(n, sr, fx.smoothMs);
    for (let i = 0; i < 4; i++) this.now[i] += (this.goal[i] - this.now[i]) * share;
    const depth = Math.min(1, Math.max(0, this.now[0]));
    let g = this.gain;
    if (this.link === '') {
      const beats = fx.pumpBeats[Math.max(0, Math.min(fx.pumpBeats.length - 1, this.rate))];
      const cycle = beats * 4;
      const msPerStep = 15000 / Math.max(1, ctx.bpm);
      const release = Math.max(1, this.now[1]);
      const sps = ctx.stepsPerSample;
      const click = this.clickShare;
      const table = this.shape;
      for (let s = 0; s < n; s++) {
        let ph = (ctx.beatStep + s * sps) % cycle;
        if (ph < 0) ph += cycle;
        const r = Math.min(1, (ph * msPerStep) / release);
        const target = 1 - depth * (1 - table[(r * SHAPE_SIZE) | 0]);
        // The dip itself takes a couple of milliseconds, so it never clicks.
        if (target < g) g += (target - g) * click; else g = target;
        L[at + s] *= g;
        R[at + s] *= g;
      }
    } else {
      const level = ctx.levelOf(this.link);
      const blockMs = (n * 1000) / sr;
      const up = 1 - Math.exp(-blockMs / Math.max(0.1, this.now[2]));
      const down = 1 - Math.exp(-blockMs / Math.max(1, this.now[1]));
      this.follow += (level - this.follow) * (level > this.follow ? up : down);
      const db = 20 * Math.log10(Math.max(1e-9, this.follow));
      let k = (db - this.now[3]) / fx.pumpRangeDb;
      k = k < 0 ? 0 : k > 1 ? 1 : k;
      const target = 1 - depth * k;
      const dg = (target - g) / n;
      for (let s = 0; s < n; s++) {
        g += dg;
        L[at + s] *= g;
        R[at + s] *= g;
      }
    }
    this.gain = g;
  }
}
