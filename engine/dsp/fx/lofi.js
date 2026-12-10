// The worn-sound effects: bit crusher and tape (item 62).
//   bit crusher: fewer steps of loudness (bits) and a lower sample rate (each sample held until
//     the next one is due, at any rate, not only whole fractions). Both are meant to sound
//     digital, so nothing smooths them.
//   tape: warm saturation (a soft curve with a little even-overtone lean, at twice the sample rate
//     so it stays clean), wow (a slow pitch wobble, part sine and part slow random drift) and
//     flutter (two fast fine wobbles), then a high cut. All of it, the mix with the dry sound too,
//     runs at twice the rate; the wobble reads a delay line that is never shorter than nothing, so
//     with wow and flutter at 0 there is no delay at all.
// A mix of exactly 0 passes the sound by untouched (bit for bit); the effect starts clean when it is
// heard again.
import { Halfband, halfbandTaps, glideShare, dbToGain, biquadShape } from './common.js';
import { softClip } from '../filter.js';

/** @typedef {import('./common.js').FxEnv} FxEnv */

const TWO_PI = 2 * Math.PI;

export class Crusher {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    /** bits, rate Hz, mix */
    this.goal = new Float64Array(3);
    this.now = new Float64Array(3);
    this.was = new Float64Array(3);
    this.first = true;
    /** how far to the next held sample, 0..1 */
    this.phase = 1;
    this.hl = 0;
    this.hr = 0;
    this.cold = false;
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    const g = this.goal;
    g[0] = Math.max(1, Math.min(16, p.bits)); g[1] = Math.max(1, p.rate); g[2] = p.mix;
    if (this.first) { this.now.set(g); this.first = false; }
  }

  /** @returns {void} */
  reset() {
    this.phase = 1;
    this.hl = 0;
    this.hr = 0;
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
    for (let i = 0; i < 2; i++) v[i] += (this.goal[i] - v[i]) * share;
    const dm = this.goal[2] - v[2];
    v[2] = Math.abs(dm) < 1e-5 ? this.goal[2] : v[2] + dm * share;
    if (w[2] === 0 && v[2] === 0) { this.cold = true; return; }
    if (this.cold) { this.reset(); this.cold = false; }
    // The bits and the rate are taken once a block (they are steps anyway); the mix glides.
    const steps = Math.pow(2, v[0] - 1);
    const inc = Math.min(1, v[1] / sr);
    let mix = w[2];
    const dMix = (v[2] - mix) / n;
    let ph = this.phase, hl = this.hl, hr = this.hr;
    for (let i = at; i < at + n; i++) {
      mix += dMix;
      ph += inc;
      if (ph >= 1) {
        ph -= Math.floor(ph);
        hl = Math.round(L[i] * steps) / steps;
        hr = Math.round(R[i] * steps) / steps;
      }
      L[i] += (hl - L[i]) * mix;
      R[i] += (hr - R[i]) * mix;
    }
    this.phase = ph; this.hl = hl; this.hr = hr;
  }
}

/**
 * One saturated sample: the soft curve with a small even-overtone lean (its DC is taken out later).
 * @param {number} s
 * @returns {number}
 */
function warm(s) {
  const y = softClip(s);
  return y + 0.08 * y * y;
}

export class Tape {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    const t = env.fx.tape;
    const taps = halfbandTaps(env.fx.halfbandTaps, env.fx.halfbandKaiserBeta);
    this.up = [new Halfband(taps), new Halfband(taps)];
    this.down = [new Halfband(taps), new Halfband(taps)];
    const sr2 = env.sampleRate * 2;
    // The delay line at twice the rate: room for all of wow and flutter.
    let size = 8;
    while (size < ((t.wowMs + 2 * t.flutterMs) * sr2) / 1000 + 8) size *= 2;
    this.lines = [new Float64Array(size), new Float64Array(size)];
    this.mask = size - 1;
    this.w = 0;
    /** drive 0..1, wow 0..1, flutter 0..1, high cut Hz (as a log), mix */
    this.goal = new Float64Array(5);
    this.now = new Float64Array(5);
    this.was = new Float64Array(5);
    this.first = true;
    /** high cut numbers (b0 b1 b2 a1 a2) and each side's two memories */
    this.coef = new Float64Array(5);
    this.coefHz = -1;
    this.z = new Float64Array(4);
    this.dcX = new Float64Array(2);
    this.dcY = new Float64Array(2);
    this.wowPh = 0;
    this.flPh = new Float64Array(2);
    /** the slow random drift: where it is, where it is going, and a counting noise maker */
    this.drift = 0.5;
    this.driftGoal = 0.5;
    this.driftPh = 0;
    this.seed = 22222;
    /** the two samples at twice the rate that go down to one */
    this.pairL = new Float64Array(2);
    this.pairR = new Float64Array(2);
    this.cold = false;
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    const g = this.goal;
    g[0] = p.drive; g[1] = p.wow; g[2] = p.flutter; g[3] = Math.log(Math.max(10, p.tone)); g[4] = p.mix;
    if (this.first) { this.now.set(g); this.first = false; }
  }

  /** @returns {void} */
  reset() {
    for (const h of this.up) h.reset();
    for (const h of this.down) h.reset();
    this.lines[0].fill(0);
    this.lines[1].fill(0);
    this.w = 0;
    this.z.fill(0);
    this.dcX.fill(0);
    this.dcY.fill(0);
  }

  /**
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at
   * @param {number} n
   * @returns {void}
   */
  process(L, R, at, n) {
    const env = this.env;
    const sr = env.sampleRate;
    const sr2 = sr * 2;
    const t = env.fx.tape;
    const v = this.now, w = this.was;
    w.set(v);
    const share = glideShare(n, sr, env.fx.smoothMs);
    for (let i = 0; i < 4; i++) v[i] += (this.goal[i] - v[i]) * share;
    // Wow and flutter land exactly on 0, so "no wobble" is no delay at all.
    for (let i = 1; i < 3; i++) if (this.goal[i] === 0 && Math.abs(v[i]) < 1e-6) v[i] = 0;
    const dm = this.goal[4] - v[4];
    v[4] = Math.abs(dm) < 1e-5 ? this.goal[4] : v[4] + dm * share;
    if (w[4] === 0 && v[4] === 0) { this.cold = true; return; }
    if (this.cold) { this.reset(); this.cold = false; }

    // The high cut at twice the rate, worked out again only when it moved.
    const hz = Math.exp(v[3]);
    if (Math.abs(hz - this.coefHz) > 0.01) { biquadShape('cutHigh', Math.min(hz, t.highCutOffHz), 0, 1, sr2, this.coef, 0); this.coefHz = hz; }
    const c = this.coef;
    const b0 = c[0], b1 = c[1], b2 = c[2], a1 = c[3], a2 = c[4];
    const z = this.z;

    const gain0 = dbToGain(w[0] * t.driveMaxDb), gain1 = dbToGain(v[0] * t.driveMaxDb);
    const ms2 = sr2 / 1000;
    const wowA0 = w[1] * t.wowMs * ms2, wowA1 = v[1] * t.wowMs * ms2;
    const flA0 = w[2] * t.flutterMs * ms2, flA1 = v[2] * t.flutterMs * ms2;
    const m = 2 * n;
    const dGain = (gain1 - gain0) / m, dWow = (wowA1 - wowA0) / m, dFl = (flA1 - flA0) / m, dMix = (v[4] - w[4]) / m;
    const wowInc = t.wowHz / sr2, f1 = t.flutterHz[0] / sr2, f2 = t.flutterHz[1] / sr2;
    const driftInc = t.driftHz / sr2, ds = t.driftShare;
    const dc = env.fx.dcBlock;
    const lineL = this.lines[0], lineR = this.lines[1], mask = this.mask;
    const upL = this.up[0], upR = this.up[1], downL = this.down[0], downR = this.down[1];
    let gain = gain0, wowA = wowA0, flA = flA0, mix = w[4];
    let wp = this.wowPh, p1 = this.flPh[0], p2 = this.flPh[1];
    let drift = this.drift, driftGoal = this.driftGoal, dp = this.driftPh;
    let wr = this.w;
    let z0 = z[0], z1 = z[1], z2 = z[2], z3 = z[3];
    let dxl = this.dcX[0], dxr = this.dcX[1], dyl = this.dcY[0], dyr = this.dcY[1];
    const ol = this.pairL, or = this.pairR;
    for (let i = at; i < at + n; i++) {
      upL.up(L[i]);
      upR.up(R[i]);
      const inL0 = upL.o0, inL1 = upL.o1, inR0 = upR.o0, inR1 = upR.o1;
      for (let h = 0; h < 2; h++) {
        gain += dGain; wowA += dWow; flA += dFl; mix += dMix;
        const xl = h === 0 ? inL0 : inL1;
        const xr = h === 0 ? inR0 : inR1;
        // Saturation; its make-up keeps the level about the same as the drive goes up.
        const comp = 1 / Math.sqrt(gain);
        let sl = warm(xl * gain) * comp, sr3 = warm(xr * gain) * comp;
        const hl = sl - dxl + dc * dyl; dxl = sl; dyl = hl; sl = hl;
        const hr = sr3 - dxr + dc * dyr; dxr = sr3; dyr = hr; sr3 = hr;
        // Wow and flutter: how far back to read, never below 0.
        wp += wowInc; if (wp >= 1) wp -= 1;
        p1 += f1; if (p1 >= 1) p1 -= 1;
        p2 += f2; if (p2 >= 1) p2 -= 1;
        dp += driftInc;
        if (dp >= 1) {
          dp -= 1;
          this.seed = (Math.imul(this.seed, 1103515245) + 12345) & 0x7fffffff;
          driftGoal = this.seed / 0x7fffffff;
        }
        drift += (driftGoal - drift) * driftInc * 4;
        const wowShape = (1 - ds) * 0.5 * (1 - Math.cos(TWO_PI * wp)) + ds * drift;
        const d = wowA * wowShape + flA * 0.5 * (2 - Math.cos(TWO_PI * p1) - 0.5 * Math.cos(TWO_PI * p2) - 0.5);
        wr = (wr + 1) & mask;
        lineL[wr] = sl;
        lineR[wr] = sr3;
        let yl = sl, yr = sr3;
        if (d > 0) {
          const pos = wr - d;
          const ip = Math.floor(pos);
          const f = pos - ip;
          const a = ip & mask, b = (ip + 1) & mask;
          yl = lineL[a] + (lineL[b] - lineL[a]) * f;
          yr = lineR[a] + (lineR[b] - lineR[a]) * f;
        }
        // The high cut.
        const ql = b0 * yl + z0; z0 = b1 * yl - a1 * ql + z1; z1 = b2 * yl - a2 * ql;
        const qr = b0 * yr + z2; z2 = b1 * yr - a1 * qr + z3; z3 = b2 * yr - a2 * qr;
        ol[h] = xl + (ql - xl) * mix;
        or[h] = xr + (qr - xr) * mix;
      }
      L[i] = downL.down(ol[0], ol[1]);
      R[i] = downR.down(or[0], or[1]);
    }
    this.w = wr;
    this.wowPh = wp; this.flPh[0] = p1; this.flPh[1] = p2;
    this.drift = drift; this.driftGoal = driftGoal; this.driftPh = dp;
    const fl = (/** @type {number} */ x) => (x > 1e-20 || x < -1e-20 ? x : 0);
    z[0] = fl(z0); z[1] = fl(z1); z[2] = fl(z2); z[3] = fl(z3);
    this.dcX[0] = dxl; this.dcX[1] = dxr; this.dcY[0] = fl(dyl); this.dcY[1] = fl(dyr);
  }
}
