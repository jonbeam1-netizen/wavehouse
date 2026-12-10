// Band Squash (item 71): a three-band compressor that pushes each band towards its threshold from
// both sides: loud parts DOWN (downward compression) and quiet parts UP (upward compression). With
// short times and a lot of it, everything comes forward: loud, dense and crisp.
//
// How it works, per sample:
//   - Three bands with Linkwitz-Riley crossovers (24 dB a slope; two 12 dB Butterworth filters in a
//     row): low = low-pass at the low split; the rest = high-pass there, split again at the high
//     split into mid and high. The low band also goes through the all-pass of the high split, so
//     the three bands always add up to the sound with a flat level at every pitch (only its phase
//     turns a little around the two splits).
//   - Each band's level (the louder of left and right, after the input gain) is followed with its
//     own attack and release (tuning.json engine.fx.squash; Time scales them all). Above the
//     band's threshold it is turned down by downRatio's slope, below it lifted by upRatio's slope
//     (each times Amount and the Downward / Upward knobs), with a soft knee round the threshold.
//     The lift is at most maxLiftDb, and it fades out below gateDb (quiet hiss and silence are
//     never lifted).
//   - Depth is how much of that is heard, worked out per band as a gain (1 + depth x (gain - 1)),
//     so a half depth never thins the sound the way blending a phase-turned copy with the dry
//     sound would. Input, output and the bands' own gains are part of what Depth blends.
//   - At a depth of exactly 0 it passes the sound by untouched (bit for bit); going to and from 0
//     it fades between the sound as it came and the bands over fadeMs, so the phase turn never
//     clicks.
// It reports, per band, the most it lifted and the most it turned down since the meter last asked.
import { biquadShape, glideShare, dbToGain } from './common.js';

/** @typedef {import('./common.js').FxEnv} FxEnv */

/** dB per natural-log unit, and its inverse */
const DB = 8.685889638065035;
const INV_DB = 0.11512925464970229;

/**
 * Goal and current values, by place:
 * 0 depth, 1 time, 2 upward, 3 downward, 4 input (linear), 5 output (linear), 6 low split Hz,
 * 7 high split Hz, then per band b (0 low, 1 mid, 2 high): 8 + 3b threshold dB, 9 + 3b amount,
 * 10 + 3b band gain (linear).
 */
const COUNT = 17;

/**
 * One band's compressor gain (linear) from its level in dB: down above the threshold, up below it,
 * with a soft knee in between; the lift held to maxLift and faded out below the gate.
 * @param {number} db       the band's level
 * @param {number} t        its threshold
 * @param {number} s1       downward slope (0..1)
 * @param {number} s2       upward slope (0..1)
 * @param {number} hk       half the knee, dB
 * @param {number} k4       1 / (4 hk)
 * @param {number} maxLift  dB
 * @param {number} gateDb   no lift at or below this level
 * @param {number} gateFade 1 / the dB over which the lift comes in above the gate
 * @returns {number}
 */
function gainOf(db, t, s1, s2, hk, k4, maxLift, gateDb, gateFade) {
  const o = db - t;
  let g = 0;
  if (o >= hk) g = -s1 * o;
  else if (o > -hk) { const a = o + hk, b = hk - o; g = (s2 * b * b - s1 * a * a) * k4; }
  else g = -s2 * o;
  if (g > 0) {
    if (g > maxLift) g = maxLift;
    // Never lift the very quiet (hiss, silence).
    const f = (db - gateDb) * gateFade;
    if (f < 1) g *= f > 0 ? f : 0;
  }
  return Math.exp(g * INV_DB);
}

export class BandSquash {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    this.num = env.fx.squash;
    this.goal = new Float64Array(COUNT);
    this.now = new Float64Array(COUNT);
    this.was = new Float64Array(COUNT);
    this.first = true;
    /** filter numbers (5 each): low split LP, HP; high split LP, HP, AP */
    this.coef = new Float64Array(25);
    /** the splits the numbers were made for */
    this.madeLow = -1;
    this.madeHigh = -1;
    /** filter memory: 9 filters x 2 channels x 2 */
    this.z = new Float64Array(36);
    /** each band's followed level (linear) */
    this.env3 = new Float64Array(3);
    /** how far the bands are faded in against the sound as it came (0..1) */
    this.wet = 0;
    this.cold = false;
    /** per band: the largest lift and the smallest gain (linear) since the meter last read them */
    this.acc = new Float64Array([1, 1, 1, 1, 1, 1]);
    /** what the meter reads: per band, lift dB then cut dB (both 0 or more) */
    this.meterOut = new Float64Array(6);
    /** per band, for the block being made: attack and release shares, down and up slopes, threshold */
    this.atk = new Float64Array(3);
    this.rel = new Float64Array(3);
    this.sd = new Float64Array(3);
    this.su = new Float64Array(3);
    this.thr = new Float64Array(3);
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    const g = this.goal;
    g[0] = Math.max(0, Math.min(1, p.mix));
    g[1] = Math.max(0.01, p.time);
    g[2] = Math.max(0, Math.min(1, p.up));
    g[3] = Math.max(0, Math.min(1, p.down));
    g[4] = dbToGain(p.input);
    g[5] = dbToGain(p.output);
    g[6] = p.lowCross;
    g[7] = p.highCross;
    const names = ['low', 'mid', 'high'];
    for (let b = 0; b < 3; b++) {
      g[8 + 3 * b] = p[names[b] + 'Thresh'];
      g[9 + 3 * b] = Math.max(0, Math.min(1, p[names[b] + 'Amount']));
      g[10 + 3 * b] = dbToGain(p[names[b] + 'Gain']);
    }
    for (let i = 0; i < COUNT; i++) if (!Number.isFinite(g[i])) g[i] = i === 1 ? 1 : 0;
    if (this.first) {
      this.now.set(g);
      this.first = false;
      this.wet = g[0] > 0 ? 1 : 0;
    }
  }

  /** @returns {void} */
  reset() {
    this.z.fill(0);
    this.env3.fill(0);
    this.wet = this.goal[0] > 0 ? 1 : 0;
  }

  /**
   * The meter's numbers since it last asked (per band: lift dB, cut dB), and a fresh count.
   * @returns {Float64Array}
   */
  readMeter() {
    const a = this.acc, o = this.meterOut;
    for (let b = 0; b < 3; b++) {
      o[2 * b] = a[2 * b] > 1 ? DB * Math.log(a[2 * b]) : 0;
      o[2 * b + 1] = a[2 * b + 1] < 1 ? -DB * Math.log(Math.max(1e-6, a[2 * b + 1])) : 0;
      a[2 * b] = 1;
      a[2 * b + 1] = 1;
    }
    return o;
  }

  /**
   * New filter numbers for the splits (only when they moved).
   * @param {number} lo
   * @param {number} hi
   * @returns {void}
   */
  makeFilters(lo, hi) {
    if (lo === this.madeLow && hi === this.madeHigh) return;
    this.madeLow = lo;
    this.madeHigh = hi;
    const sr = this.env.sampleRate;
    const c = this.coef;
    biquadShape('cutHigh', lo, 0, 1, sr, c, 0);
    biquadShape('cutLow', lo, 0, 1, sr, c, 5);
    biquadShape('cutHigh', hi, 0, 1, sr, c, 10);
    biquadShape('cutLow', hi, 0, 1, sr, c, 15);
    // The all-pass the high split's two halves add up to (the Linkwitz-Riley sum), same tuning.
    const f = Math.min(Math.max(hi, 10), sr * 0.45);
    const w0 = (2 * Math.PI * f) / sr;
    const cs = Math.cos(w0);
    const alpha = (Math.sin(w0) / 2) * Math.SQRT2;
    const a0 = 1 + alpha;
    c[20] = (1 - alpha) / a0; c[21] = (-2 * cs) / a0; c[22] = 1; c[23] = (-2 * cs) / a0; c[24] = (1 - alpha) / a0;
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
    const goal = this.goal, v = this.now, w = this.was;
    w.set(v);
    const share = glideShare(n, sr, this.env.fx.smoothMs);
    for (let i = 1; i < COUNT; i++) v[i] += (goal[i] - v[i]) * share;
    // The splits land on their goal, so the filters are not made again every block.
    for (let i = 6; i < 8; i++) if (Math.abs(goal[i] - v[i]) < 1e-3 * goal[i]) v[i] = goal[i];
    const dd = goal[0] - v[0];
    v[0] = Math.abs(dd) < 1e-5 ? goal[0] : v[0] + dd * share;
    const wetGoal = goal[0] > 0 || v[0] > 0 ? 1 : 0;
    if (w[0] === 0 && v[0] === 0 && wetGoal === 0 && this.wet === 0) { this.cold = true; return; }
    if (this.cold) { this.reset(); this.cold = false; this.wet = 0; }
    this.makeFilters(v[6], v[7]);

    const num = this.num;
    const fadeStep = n / Math.max(1, (this.env.fx.fadeMs * sr) / 1000);
    const wet0 = this.wet;
    const wet1 = wetGoal > wet0 ? Math.min(1, wet0 + fadeStep) : wetGoal < wet0 ? Math.max(0, wet0 - fadeStep) : wet0;
    this.wet = wet1;

    // Per band, for this block: attack and release shares, slopes, threshold, knee.
    const time = v[1];
    const atk = this.atk, rel = this.rel, sd = this.sd, su = this.su, thr = this.thr;
    const upMax = 1 - 1 / Math.max(1, num.upRatio), downMax = 1 - 1 / Math.max(1, num.downRatio);
    for (let b = 0; b < 3; b++) {
      atk[b] = 1 - Math.exp(-1000 / Math.max(1, num.attackMs[b] * time * sr));
      rel[b] = 1 - Math.exp(-1000 / Math.max(1, num.releaseMs[b] * time * sr));
      thr[b] = v[8 + 3 * b];
      sd[b] = v[9 + 3 * b] * v[3] * downMax;
      su[b] = v[9 + 3 * b] * v[2] * upMax;
    }
    const hk = Math.max(1e-3, num.kneeDb / 2);
    const k4 = 1 / (4 * hk);
    const maxLift = num.maxLiftDb;
    const gateDb = num.gateDb;
    const gateFade = 1 / Math.max(1e-3, num.gateFadeDb);

    // Per-sample ramps: depth, input, output, band gains, fade.
    let depth = w[0], inG = w[4], outG = w[5], g0 = w[10], g1 = w[13], g2 = w[16], wet = wet0;
    const dDepth = (v[0] - depth) / n, dIn = (v[4] - inG) / n, dOut = (v[5] - outG) / n;
    const dG0 = (v[10] - g0) / n, dG1 = (v[13] - g1) / n, dG2 = (v[16] - g2) / n, dWet = (wet1 - wet0) / n;

    const c = this.coef, z = this.z, e3 = this.env3, acc = this.acc;
    // Filter numbers in locals.
    const la0 = c[0], la1 = c[1], la2 = c[2], la3 = c[3], la4 = c[4];
    const ha0 = c[5], ha1 = c[6], ha2 = c[7], ha3 = c[8], ha4 = c[9];
    const lb0 = c[10], lb1 = c[11], lb2 = c[12], lb3 = c[13], lb4 = c[14];
    const hb0 = c[15], hb1 = c[16], hb2 = c[17], hb3 = c[18], hb4 = c[19];
    const ap0 = c[20], ap1 = c[21], ap2 = c[22], ap3 = c[23], ap4 = c[24];
    let e0 = e3[0], e1 = e3[1], e2 = e3[2];
    let lift0 = acc[0], cut0 = acc[1], lift1 = acc[2], cut1 = acc[3], lift2 = acc[4], cut2 = acc[5];
    const t0 = thr[0], t1 = thr[1], t2 = thr[2];
    const sd0 = sd[0], sd1 = sd[1], sd2 = sd[2], su0 = su[0], su1 = su[1], su2 = su[2];
    const at0 = atk[0], at1 = atk[1], at2 = atk[2], re0 = rel[0], re1 = rel[1], re2 = rel[2];

    for (let i = at; i < at + n; i++) {
      depth += dDepth; inG += dIn; outG += dOut; g0 += dG0; g1 += dG1; g2 += dG2; wet += dWet;
      const xl = L[i], xr = R[i];
      // ---- left: the three bands
      let y, s;
      // low = LP(lo) twice, then the high split's all-pass
      y = la0 * xl + z[0]; z[0] = la1 * xl - la3 * y + z[1]; z[1] = la2 * xl - la4 * y; s = y;
      y = la0 * s + z[2]; z[2] = la1 * s - la3 * y + z[3]; z[3] = la2 * s - la4 * y; s = y;
      y = ap0 * s + z[4]; z[4] = ap1 * s - ap3 * y + z[5]; z[5] = ap2 * s - ap4 * y; const lowL = y;
      // rest = HP(lo) twice
      y = ha0 * xl + z[6]; z[6] = ha1 * xl - ha3 * y + z[7]; z[7] = ha2 * xl - ha4 * y; s = y;
      y = ha0 * s + z[8]; z[8] = ha1 * s - ha3 * y + z[9]; z[9] = ha2 * s - ha4 * y; const restL = y;
      // mid = LP(hi) twice, high = HP(hi) twice
      y = lb0 * restL + z[10]; z[10] = lb1 * restL - lb3 * y + z[11]; z[11] = lb2 * restL - lb4 * y; s = y;
      y = lb0 * s + z[12]; z[12] = lb1 * s - lb3 * y + z[13]; z[13] = lb2 * s - lb4 * y; const midL = y;
      y = hb0 * restL + z[14]; z[14] = hb1 * restL - hb3 * y + z[15]; z[15] = hb2 * restL - hb4 * y; s = y;
      y = hb0 * s + z[16]; z[16] = hb1 * s - hb3 * y + z[17]; z[17] = hb2 * s - hb4 * y; const highL = y;
      // ---- right
      y = la0 * xr + z[18]; z[18] = la1 * xr - la3 * y + z[19]; z[19] = la2 * xr - la4 * y; s = y;
      y = la0 * s + z[20]; z[20] = la1 * s - la3 * y + z[21]; z[21] = la2 * s - la4 * y; s = y;
      y = ap0 * s + z[22]; z[22] = ap1 * s - ap3 * y + z[23]; z[23] = ap2 * s - ap4 * y; const lowR = y;
      y = ha0 * xr + z[24]; z[24] = ha1 * xr - ha3 * y + z[25]; z[25] = ha2 * xr - ha4 * y; s = y;
      y = ha0 * s + z[26]; z[26] = ha1 * s - ha3 * y + z[27]; z[27] = ha2 * s - ha4 * y; const restR = y;
      y = lb0 * restR + z[28]; z[28] = lb1 * restR - lb3 * y + z[29]; z[29] = lb2 * restR - lb4 * y; s = y;
      y = lb0 * s + z[30]; z[30] = lb1 * s - lb3 * y + z[31]; z[31] = lb2 * s - lb4 * y; const midR = y;
      y = hb0 * restR + z[32]; z[32] = hb1 * restR - hb3 * y + z[33]; z[33] = hb2 * restR - hb4 * y; s = y;
      y = hb0 * s + z[34]; z[34] = hb1 * s - hb3 * y + z[35]; z[35] = hb2 * s - hb4 * y; const highR = y;

      // ---- each band's level, followed (after the input gain)
      let a = Math.max(lowL > 0 ? lowL : -lowL, lowR > 0 ? lowR : -lowR) * inG;
      e0 += (a - e0) * (a > e0 ? at0 : re0);
      a = Math.max(midL > 0 ? midL : -midL, midR > 0 ? midR : -midR) * inG;
      e1 += (a - e1) * (a > e1 ? at1 : re1);
      a = Math.max(highL > 0 ? highL : -highL, highR > 0 ? highR : -highR) * inG;
      e2 += (a - e2) * (a > e2 ? at2 : re2);
      const c0 = gainOf(DB * Math.log(e0 + 1e-30), t0, sd0, su0, hk, k4, maxLift, gateDb, gateFade);
      const c1 = gainOf(DB * Math.log(e1 + 1e-30), t1, sd1, su1, hk, k4, maxLift, gateDb, gateFade);
      const c2 = gainOf(DB * Math.log(e2 + 1e-30), t2, sd2, su2, hk, k4, maxLift, gateDb, gateFade);
      // What the meter shows: the compressor part as it is heard at this depth.
      const m0 = 1 + depth * (c0 - 1), m1 = 1 + depth * (c1 - 1), m2 = 1 + depth * (c2 - 1);
      if (m0 > lift0) lift0 = m0; if (m0 < cut0) cut0 = m0;
      if (m1 > lift1) lift1 = m1; if (m1 < cut1) cut1 = m1;
      if (m2 > lift2) lift2 = m2; if (m2 < cut2) cut2 = m2;
      // Each band's whole gain, blended by depth.
      const io = inG * outG;
      const k0 = 1 + depth * (c0 * io * g0 - 1);
      const k1 = 1 + depth * (c1 * io * g1 - 1);
      const k2 = 1 + depth * (c2 * io * g2 - 1);
      const yl = k0 * lowL + k1 * midL + k2 * highL;
      const yr = k0 * lowR + k1 * midR + k2 * highR;
      if (wet >= 1) { L[i] = yl; R[i] = yr; } else { L[i] = xl + (yl - xl) * wet; R[i] = xr + (yr - xr) * wet; }
    }
    // Tiny numbers (and anything not a number) in the memory become 0, so silence ends in exact 0.
    for (let k = 0; k < 36; k++) { const q = z[k]; if (!(q > 1e-20 || q < -1e-20)) z[k] = 0; }
    // A level 30 dB under the gate (and so under every threshold) changes nothing: it becomes 0.
    const floor = Math.exp((gateDb - 30) * INV_DB);
    e3[0] = e0 > floor ? e0 : 0; e3[1] = e1 > floor ? e1 : 0; e3[2] = e2 > floor ? e2 : 0;
    acc[0] = lift0; acc[1] = cut0; acc[2] = lift1; acc[3] = cut1; acc[4] = lift2; acc[5] = cut2;
    if (wet1 === 0 && wetGoal === 0) this.cold = true;
  }
}
