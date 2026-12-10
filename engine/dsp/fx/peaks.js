// The peak effects: limiter and soft clipper (item 62).
//   limiter: looks a short way ahead (the sound is held back by that much), so it can turn down
//     smoothly before a peak arrives and the peak still never passes the ceiling. How it works,
//     per sample: the gain each sample needs (ceiling / its level, at most 1); the smallest of
//     those over the look-ahead; that lets go at the release speed but drops at once; then a
//     plain average over the look-ahead, so the turn-down is a smooth ramp. Each value that is
//     averaged is already at most the need of the sample that comes out, so the average is too.
//     The output is also held to the ceiling sample by sample against rounding.
//   soft clipper: a clean loudness clipper. Below the knee the sound passes as it is; above it a
//     smooth curve bends the peaks towards full scale (0 dBFS), never past it. Softness moves the
//     knee down (0 = a hard, flat clip at full scale). Optionally at twice the sample rate, so loud
//     clipping does not fold harsh tones back down; then the result is held to full scale once
//     more, sample by sample (going down a rate can ring a tiny bit over).
// Both report their smallest gain since the meter last asked (the gain-reduction meter), like the
// compressor. A mix of exactly 0 passes the sound by untouched (bit for bit).
import { Halfband, halfbandTaps, glideShare, dbToGain } from './common.js';

/** @typedef {import('./common.js').FxEnv} FxEnv */

export class Limiter {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    const sr = env.sampleRate;
    /** look-ahead in samples (at least 2): the sound comes out look - 1 samples late */
    const look = Math.max(2, Math.round((env.fx.limiter.lookaheadMs * sr) / 1000));
    this.look = look;
    /** rings of `look`: the sound with its input gain, the sound as it came, the averaged values */
    this.wl = new Float64Array(look);
    this.wr = new Float64Array(look);
    this.dl = new Float64Array(look);
    this.dr = new Float64Array(look);
    this.avg = new Float64Array(look);
    /** the running smallest need: a queue (a ring) of samples whose needs only grow, by sample count */
    this.qAt = new Float64Array(look + 1);
    this.qNeed = new Float64Array(look + 1);
    this.qHead = 0;
    this.qLen = 0;
    /** samples so far */
    this.t = 0;
    this.held = 1;
    /** input gain (linear), ceiling (linear), release ms, mix */
    this.goal = new Float64Array(4);
    this.now = new Float64Array(4);
    this.was = new Float64Array(4);
    this.first = true;
    /** smallest gain since the meter last read it */
    this.lowest = 1;
    this.cold = false;
    this.reset();
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    const g = this.goal;
    g[0] = dbToGain(p.gain); g[1] = dbToGain(Math.min(0, p.ceiling)); g[2] = Math.max(1, p.release); g[3] = p.mix;
    if (this.first) { this.now.set(g); this.first = false; }
  }

  /** @returns {void} */
  reset() {
    this.wl.fill(0);
    this.wr.fill(0);
    this.dl.fill(0);
    this.dr.fill(0);
    this.avg.fill(1);
    this.qHead = 0;
    this.qLen = 0;
    this.t = 0;
    this.held = 1;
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
    const v = this.now, w = this.was;
    w.set(v);
    const share = glideShare(n, sr, this.env.fx.smoothMs);
    for (let i = 0; i < 3; i++) v[i] += (this.goal[i] - v[i]) * share;
    const dm = this.goal[3] - v[3];
    v[3] = Math.abs(dm) < 1e-5 ? this.goal[3] : v[3] + dm * share;
    if (w[3] === 0 && v[3] === 0) { this.cold = true; return; }
    if (this.cold) { this.reset(); this.cold = false; }
    const look = this.look;
    const rel = Math.exp(-1 / Math.max(1, (v[2] * sr) / 1000));
    let gain = w[0], ceil = w[1], mix = w[3];
    const dGain = (v[0] - gain) / n, dCeil = (v[1] - ceil) / n, dMix = (v[3] - mix) / n;
    const wl = this.wl, wr = this.wr, dl = this.dl, dr = this.dr, avg = this.avg;
    const qAt = this.qAt, qNeed = this.qNeed, qSize = qAt.length;
    let qHead = this.qHead, qLen = this.qLen, t = this.t, held = this.held;
    // The running sum is added up again each block, so rounding never piles up.
    let sum = 0;
    for (let k = 0; k < look; k++) sum += avg[k];
    let lowest = this.lowest;
    for (let i = at; i < at + n; i++) {
      gain += dGain; ceil += dCeil; mix += dMix;
      const xl = L[i] * gain, xr = R[i] * gain;
      const a = Math.max(xl > 0 ? xl : -xl, xr > 0 ? xr : -xr);
      const want = a > ceil ? ceil / a : 1;
      // The smallest need of the last `look` samples, this one too: the queue's tail goes while
      // it is no smaller than the new need, its head once it has left the window.
      while (qLen > 0 && qNeed[(qHead + qLen - 1) % qSize] >= want) qLen--;
      const tail = (qHead + qLen) % qSize;
      qAt[tail] = t; qNeed[tail] = want; qLen++;
      while (qAt[qHead] <= t - look) { qHead = (qHead + 1) % qSize; qLen--; }
      const least = qNeed[qHead];
      // It drops at once and lets go at the release speed.
      held = least < held ? least : least + (held - least) * rel;
      const pos = t % look;
      sum += held - avg[pos];
      avg[pos] = held;
      let g = sum / look;
      if (g > 1) g = 1;
      if (g < lowest) lowest = g;
      // What comes out now went in look - 1 samples ago (the next place in the rings).
      const old = (t + 1) % look;
      let yl = wl[old] * g, yr = wr[old] * g;
      const ol = dl[old], or = dr[old];
      wl[pos] = xl; wr[pos] = xr; dl[pos] = L[i]; dr[pos] = R[i];
      if (yl > ceil) yl = ceil; else if (yl < -ceil) yl = -ceil;
      if (yr > ceil) yr = ceil; else if (yr < -ceil) yr = -ceil;
      L[i] = ol + (yl - ol) * mix;
      R[i] = or + (yr - or) * mix;
      t++;
    }
    this.qHead = qHead; this.qLen = qLen; this.t = t; this.held = held;
    this.lowest = lowest;
  }
}

export class Clipper {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    const taps = halfbandTaps(env.fx.halfbandTaps, env.fx.halfbandKaiserBeta);
    this.up = [new Halfband(taps), new Halfband(taps)];
    this.down = [new Halfband(taps), new Halfband(taps)];
    /** input gain (linear), knee (where the bend starts, 0..1 of full scale), output gain (linear), mix, twice the rate (0..1) */
    this.goal = new Float64Array(5);
    this.now = new Float64Array(5);
    this.was = new Float64Array(5);
    this.first = true;
    /** smallest gain since the meter last read it */
    this.lowest = 1;
    this.cold = false;
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    const g = this.goal;
    const soft = Math.max(0, Math.min(1, p.soft));
    g[0] = dbToGain(p.gain); g[1] = 1 - soft * this.env.fx.clipper.kneeMax; g[2] = dbToGain(Math.min(0, p.output)); g[3] = p.mix;
    g[4] = p.hq >= 0.5 ? 1 : 0;
    if (this.first) { this.now.set(g); this.first = false; }
  }

  /** @returns {void} */
  reset() {
    for (const h of this.up) h.reset();
    for (const h of this.down) h.reset();
  }

  /**
   * One clipped sample: as it is below the knee, then bent towards 1 (never past it).
   * @param {number} x
   * @param {number} k   the knee, 0..1
   * @returns {number}
   */
  static curve(x, k) {
    const a = x > 0 ? x : -x;
    if (a <= k) return x;
    let y;
    if (k >= 0.999999) y = 1;
    else { const room = 1 - k; y = k + room * Math.tanh((a - k) / room); }
    if (y > 1) y = 1;
    return x > 0 ? y : -y;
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
    const v = this.now, w = this.was;
    w.set(v);
    const share = glideShare(n, sr, this.env.fx.smoothMs);
    for (let i = 0; i < 3; i++) v[i] += (this.goal[i] - v[i]) * share;
    // The mix and the rate switch land exactly on their goal.
    for (let i = 3; i < 5; i++) {
      const d = this.goal[i] - v[i];
      v[i] = Math.abs(d) < 1e-4 ? this.goal[i] : v[i] + d * share;
    }
    if (w[3] === 0 && v[3] === 0) { this.cold = true; return; }
    if (this.cold) { this.reset(); this.cold = false; }
    // Switching to twice the rate from the plain one: its filters start clean.
    if (w[4] === 0 && v[4] > 0) this.reset();
    const dGain = (v[0] - w[0]) / n, dKnee = (v[1] - w[1]) / n, dOut = (v[2] - w[2]) / n;
    const dMix = (v[3] - w[3]) / n, dHq = (v[4] - w[4]) / n;
    let gain = w[0], knee = w[1], out = w[2], mix = w[3], hq = w[4];
    const plain = w[4] === 0 && v[4] === 0;
    const both = !plain && !(w[4] === 1 && v[4] === 1);
    const upL = this.up[0], upR = this.up[1], downL = this.down[0], downR = this.down[1];
    const curve = Clipper.curve;
    let lowest = this.lowest;
    for (let i = at; i < at + n; i++) {
      gain += dGain; knee += dKnee; out += dOut; mix += dMix; hq += dHq;
      const xl = L[i], xr = R[i];
      let yl = 0, yr = 0;
      if (!plain) {
        // At twice the rate: two samples a side, clipped and mixed there, then down again.
        upL.up(xl * gain);
        upR.up(xr * gain);
        const l0 = upL.o0, l1 = upL.o1, r0 = upR.o0, r1 = upR.o1;
        const c0 = curve(l0, knee), c1 = curve(l1, knee), c2 = curve(r0, knee), c3 = curve(r1, knee);
        let al = l0 > 0 ? l0 : -l0, ar = r0 > 0 ? r0 : -r0;
        if (al > 1e-9) { const gg = (c0 > 0 ? c0 : -c0) / al; if (gg < lowest) lowest = gg; }
        if (ar > 1e-9) { const gg = (c2 > 0 ? c2 : -c2) / ar; if (gg < lowest) lowest = gg; }
        // Mixed at the high rate against the dry sound without the input gain, so dry and clipped
        // line up exactly.
        const g1 = gain > 0 ? 1 / gain : 1;
        yl = downL.down(l0 * g1 + (c0 - l0 * g1) * mix, l1 * g1 + (c1 - l1 * g1) * mix);
        yr = downR.down(r0 * g1 + (c2 - r0 * g1) * mix, r1 * g1 + (c3 - r1 * g1) * mix);
        // Going down a rate can ring a tiny bit over full scale: held to it when it is all clipper.
        if (mix >= 1) {
          if (yl > 1) yl = 1; else if (yl < -1) yl = -1;
          if (yr > 1) yr = 1; else if (yr < -1) yr = -1;
        }
      }
      if (plain || both) {
        const sl = xl * gain, sr2 = xr * gain;
        const cl = curve(sl, knee), cr = curve(sr2, knee);
        const al = sl > 0 ? sl : -sl, ar = sr2 > 0 ? sr2 : -sr2;
        if (al > 1e-9) { const gg = (cl > 0 ? cl : -cl) / al; if (gg < lowest) lowest = gg; }
        if (ar > 1e-9) { const gg = (cr > 0 ? cr : -cr) / ar; if (gg < lowest) lowest = gg; }
        const pl = xl + (cl - xl) * mix, pr = xr + (cr - xr) * mix;
        if (plain) { yl = pl; yr = pr; } else { yl = pl + (yl - pl) * hq; yr = pr + (yr - pr) * hq; }
      }
      L[i] = yl * out;
      R[i] = yr * out;
    }
    this.lowest = lowest;
  }
}
