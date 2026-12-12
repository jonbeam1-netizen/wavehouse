// A stereo delay: a time in ms or locked to the tempo, feedback with a damping filter in the loop,
// and ping-pong (the echoes bounce left and right). When the time changes, the echoes crossfade
// from the old time to the new one over a few tens of ms: no click and no pitch bend.
//
// That is sound version 1 (play-test 0.007 and older; a stored delay without the hidden "gen" param
// keeps it, bit for bit). Sound version 2 (item 118b, every new delay; process2 below):
//   - the sound going in is never touched: v1 sent everything (the dry input too) through a soft
//     clip on its way into the line; v2 only gently limits the part that is fed back, and only
//     above tuning delay2.satFrom, so echoes of a loud sound stay clean,
//   - every echo (the first one too) goes through the damping (high cut) and the new Low cut, so
//     both knobs are heard at once and the echoes thin out more with every repeat,
//   - a time change crossfades as before (no pitch bend), over delay2.fadeMs, and a newer time
//     asked for during a crossfade is picked up as soon as it ends,
//   - every knob glides sample by sample.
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
    // ---- version 2 ----
    this.gen = 1;
    /** feedback, damping log Hz, mix, low cut log Hz (goal, now) */
    this.goal2 = new Float64Array(4);
    this.now2 = new Float64Array(4);
    this.first2 = true;
    /** one-pole filter memories: low cut L, R, high cut L, R */
    this.z2 = new Float64Array(4);
    const d2 = env.fx.delay2;
    this.fadeStep2 = d2 ? 1 / Math.max(1, (d2.fadeMs * sr) / 1000) : this.fadeStep;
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
    const d2 = this.env.fx.delay2;
    this.gen = p.gen >= 2 && d2 ? 2 : 1;
    if (this.gen === 2) {
      const g = this.goal2;
      g[0] = this.goal[0];
      g[1] = Math.log(Math.max(20, p.damp));
      g[2] = Math.max(0, Math.min(1, p.mix));
      g[3] = Math.log(Math.max(10, Number.isFinite(p.lowCut) ? p.lowCut : 20));
      if (this.first2) { this.now2.set(g); mixGains(g[2], this.gains); this.first2 = false; }
    }
  }

  /** @returns {void} */
  reset() {
    this.bufL.fill(0);
    this.bufR.fill(0);
    this.lpL = 0;
    this.lpR = 0;
    this.z2.fill(0);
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
    if (this.gen === 2) { this.process2(L, R, at, n, ctx); return; }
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

  /**
   * Sound version 2 (see the top of the file).
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at
   * @param {number} n
   * @param {FxBlock} ctx
   * @returns {void}
   */
  process2(L, R, at, n, ctx) {
    const sr = this.env.sampleRate;
    const d2 = this.env.fx.delay2;
    const share = glideShare(n, sr, this.env.fx.smoothMs);
    const was = this.gains;
    const g0 = was[0], w0 = was[1];
    const v = this.now2, goal = this.goal2;
    const fb0 = v[0], hc0 = v[1], lc0 = v[3];
    for (let i = 0; i < 4; i++) v[i] += (goal[i] - v[i]) * share;
    mixGains(v[2], was);
    const dryStep = (was[0] - g0) / n;
    const wetStep = (was[1] - w0) / n;
    const fbStep = (v[0] - fb0) / n;
    // The filters' corners glide across the block (one-pole, zero-delay form: never unstable).
    const k = Math.PI / sr;
    const lim = Math.log(sr * 0.45);
    const hcOpen = v[1] >= Math.log(d2.dampOpenHz) && hc0 >= Math.log(d2.dampOpenHz);
    const lcOff = v[3] <= Math.log(d2.lowCutOffHz) && lc0 <= Math.log(d2.lowCutOffHz);
    const ghc0 = Math.tan(k * Math.exp(Math.min(lim, hc0))), ghc1 = Math.tan(k * Math.exp(Math.min(lim, v[1])));
    const glc0 = Math.tan(k * Math.exp(Math.min(lim, lc0))), glc1 = Math.tan(k * Math.exp(Math.min(lim, v[3])));
    let ahc = ghc0 / (1 + ghc0), alc = glc0 / (1 + glc0);
    const dahc = (ghc1 / (1 + ghc1) - ahc) / n, dalc = (glc1 / (1 + glc1) - alc) / n;
    const target = this.targetSamples(ctx);
    if (this.time < 0) this.time = target;
    if (this.fade >= 1 && Math.abs(target - this.time) > 0.5) { this.timeB = target; this.fade = 0; }
    const ping = this.p.pingpong >= 0.5;
    const satFrom = d2.satFrom;
    const satRoom = 1 - satFrom;
    const len = this.len;
    const bl = this.bufL, br = this.bufR;
    const z = this.z2;
    let lcL = z[0], lcR = z[1], hcL = z[2], hcR = z[3];
    let w = this.w;
    let dg = g0, wg = w0, fb = fb0;
    let tA = this.time;
    const tB = this.timeB;
    let fade = this.fade;
    const fadeStep = this.fadeStep2;
    for (let i = at; i < at + n; i++) {
      dg += dryStep; wg += wetStep; fb += fbStep; ahc += dahc; alc += dalc;
      let rp = w - tA;
      if (rp < 0) rp += len;
      let i0 = rp | 0;
      let f = rp - i0;
      let i1 = i0 + 1 >= len ? 0 : i0 + 1;
      let el = bl[i0] + (bl[i1] - bl[i0]) * f;
      let er = br[i0] + (br[i1] - br[i0]) * f;
      if (fade < 1) {
        fade += fadeStep;
        if (fade > 1) fade = 1;
        rp = w - tB;
        if (rp < 0) rp += len;
        i0 = rp | 0;
        f = rp - i0;
        i1 = i0 + 1 >= len ? 0 : i0 + 1;
        const el2 = bl[i0] + (bl[i1] - bl[i0]) * f;
        const er2 = br[i0] + (br[i1] - br[i0]) * f;
        el += (el2 - el) * fade;
        er += (er2 - er) * fade;
        if (fade >= 1) tA = tB;
      }
      // Low cut (one-pole high-pass), then the damping (one-pole low-pass), on every echo.
      if (!lcOff) {
        let vv = (el - lcL) * alc; let lp = vv + lcL; lcL = lp + vv; el -= lp;
        vv = (er - lcR) * alc; lp = vv + lcR; lcR = lp + vv; er -= lp;
      }
      if (!hcOpen) {
        let vv = (el - hcL) * ahc; let lp = vv + hcL; hcL = lp + vv; el = lp;
        vv = (er - hcR) * ahc; lp = vv + hcR; hcR = lp + vv; er = lp;
      }
      // What is fed back is limited gently above satFrom (a high feedback can never run away).
      let fl = (ping ? er : el) * fb, fr = (ping ? el : er) * fb;
      const al = fl > 0 ? fl : -fl, ar = fr > 0 ? fr : -fr;
      if (al > satFrom) fl = (fl > 0 ? 1 : -1) * (satFrom + satRoom * Math.tanh((al - satFrom) / satRoom));
      if (ar > satFrom) fr = (fr > 0 ? 1 : -1) * (satFrom + satRoom * Math.tanh((ar - satFrom) / satRoom));
      const xl = L[i], xr = R[i];
      if (ping) {
        bl[w] = (xl + xr) * 0.5 + fl;
        br[w] = fr;
      } else {
        bl[w] = xl + fl;
        br[w] = xr + fr;
      }
      w++;
      if (w >= len) w = 0;
      L[i] = xl * dg + el * wg;
      R[i] = xr * dg + er * wg;
    }
    this.w = w;
    this.fade = fade;
    if (fade >= 1 && this.timeB >= 0) this.time = this.timeB;
    z[0] = Math.abs(lcL) > 1e-20 ? lcL : 0;
    z[1] = Math.abs(lcR) > 1e-20 ? lcR : 0;
    z[2] = Math.abs(hcL) > 1e-20 ? hcL : 0;
    z[3] = Math.abs(hcR) > 1e-20 ? hcR : 0;
  }
}
