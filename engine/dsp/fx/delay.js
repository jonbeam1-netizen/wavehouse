// A stereo delay: a time in ms or locked to the tempo, feedback with a damping filter in the loop,
// and ping-pong (the echoes bounce left and right). When the time changes, the echoes crossfade
// from the old time to the new one over a few tens of ms: no click and no pitch bend.
import { glideShare, mixGains } from './common.js';
import { softClip } from '../filter.js';

/** @typedef {import('./common.js').FxEnv} FxEnv */
/** @typedef {import('./common.js').FxBlock} FxBlock */

export class Delay {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    const sr = env.sampleRate;
    this.len = Math.ceil((env.fx.delayMaxMs * sr) / 1000) + 8;
    this.bufL = new Float32Array(this.len);
    this.bufR = new Float32Array(this.len);
    this.w = 0;
    /** the delay time being read (samples), and the one being faded to */
    this.time = -1;
    this.timeB = -1;
    /** 1 = no crossfade going on */
    this.fade = 1;
    this.fadeStep = 1 / Math.max(1, (env.fx.delayFadeMs * sr) / 1000);
    this.lpL = 0;
    this.lpR = 0;
    this.p = { time: 375, sync: 1, beats: 5, feedback: 0.4, pingpong: 0, damp: 6000, mix: 0.3 };
    /** feedback, damping (log Hz), mix */
    this.goal = new Float64Array(3);
    this.now = new Float64Array(3);
    this.gains = new Float64Array(2);
    this.first = true;
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    this.p.time = p.time;
    this.p.sync = p.sync;
    this.p.beats = p.beats;
    this.p.pingpong = p.pingpong;
    this.goal[0] = Math.min(1, Math.max(0, p.feedback)) * this.env.fx.delayMaxFeedback;
    this.goal[1] = Math.log(p.damp);
    this.goal[2] = p.mix;
    if (this.first) { this.now.set(this.goal); mixGains(this.goal[2], this.gains); this.first = false; }
  }

  /** @returns {void} */
  reset() {
    this.bufL.fill(0);
    this.bufR.fill(0);
    this.lpL = 0;
    this.lpR = 0;
  }

  /**
   * @param {FxBlock} ctx
   * @returns {number} the delay time asked for, in samples
   */
  targetSamples(ctx) {
    const sr = this.env.sampleRate;
    let s;
    if (this.p.sync >= 0.5) {
      const list = this.env.fx.delaySyncBeats;
      const beats = list[Math.max(0, Math.min(list.length - 1, Math.round(this.p.beats)))];
      s = ((beats * 60) / Math.max(1, ctx.bpm)) * sr;
    } else s = (this.p.time * sr) / 1000;
    return Math.max(1, Math.min(this.len - 4, s));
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
    const share = glideShare(n, sr, this.env.fx.smoothMs);
    const g0 = this.gains[0], w0 = this.gains[1];
    for (let i = 0; i < 3; i++) this.now[i] += (this.goal[i] - this.now[i]) * share;
    mixGains(this.now[2], this.gains);
    const dryStep = (this.gains[0] - g0) / n;
    const wetStep = (this.gains[1] - w0) / n;
    const fb = this.now[0];
    const da = 1 - Math.exp((-2 * Math.PI * Math.min(Math.exp(this.now[1]), sr * 0.45)) / sr);
    const target = this.targetSamples(ctx);
    if (this.time < 0) this.time = target;
    // A new time starts a crossfade from the old read point to the new one (no pitch bend, no click).
    if (this.fade >= 1 && Math.abs(target - this.time) > 0.5) { this.timeB = target; this.fade = 0; }
    const ping = this.p.pingpong >= 0.5;
    const len = this.len;
    const bl = this.bufL, br = this.bufR;
    let w = this.w, lpL = this.lpL, lpR = this.lpR;
    let dg = g0, wg = w0;
    let tA = this.time;
    const tB = this.timeB;
    let fade = this.fade;
    const fadeStep = this.fadeStep;
    for (let i = at; i < at + n; i++) {
      let rp = w - tA;
      if (rp < 0) rp += len;
      let i0 = rp | 0;
      let f = rp - i0;
      let i1 = i0 + 1 >= len ? 0 : i0 + 1;
      let dl = bl[i0] + (bl[i1] - bl[i0]) * f;
      let dr = br[i0] + (br[i1] - br[i0]) * f;
      if (fade < 1) {
        fade += fadeStep;
        if (fade > 1) fade = 1;
        rp = w - tB;
        if (rp < 0) rp += len;
        i0 = rp | 0;
        f = rp - i0;
        i1 = i0 + 1 >= len ? 0 : i0 + 1;
        const bl2 = bl[i0] + (bl[i1] - bl[i0]) * f;
        const br2 = br[i0] + (br[i1] - br[i0]) * f;
        dl += (bl2 - dl) * fade;
        dr += (br2 - dr) * fade;
        if (fade >= 1) tA = tB;
      }
      lpL += (dl - lpL) * da;
      lpR += (dr - lpR) * da;
      const xl = L[i], xr = R[i];
      // Soft clipping on what goes back in: a high feedback can never run away.
      if (ping) {
        bl[w] = softClip(((xl + xr) * 0.5 + lpR * fb) * 0.5) * 2;
        br[w] = softClip(lpL * fb * 0.5) * 2;
      } else {
        bl[w] = softClip((xl + lpL * fb) * 0.5) * 2;
        br[w] = softClip((xr + lpR * fb) * 0.5) * 2;
      }
      w++;
      if (w >= len) w = 0;
      dg += dryStep;
      wg += wetStep;
      L[i] = xl * dg + dl * wg;
      R[i] = xr * dg + dr * wg;
    }
    this.w = w;
    this.fade = fade;
    if (fade >= 1 && this.timeB >= 0) this.time = this.timeB;
    this.lpL = Math.abs(lpL) > 1e-20 ? lpL : 0;
    this.lpR = Math.abs(lpR) > 1e-20 ? lpR : 0;
  }
}
