// Our own reverb: a pre-delay, four all-pass "diffusers" that smear the input into a dense cloud,
// then eight delay lines that feed back into each other through an even mixing matrix (a
// "feedback delay network"). Each line loses a set amount per trip (that sets the decay time) and
// has a damping filter (highs die first, like a real room). Four of the lines are moved very
// slowly in length, which keeps the tail from ringing at fixed metallic pitches. The matrix
// keeps the loudness exactly and every line loses some each trip, so it is stable at any setting.
// A low cut and a high cut can thin out the reverb itself (never the dry sound). Left at the ends
// of their range they are not run at all, so a reverb from before they existed sounds the same.
import { glideShare, mixGains, biquadShape, biquadRun } from './common.js';

/** @typedef {import('./common.js').FxEnv} FxEnv */

const LINES = 8;
const NORM = 1 / Math.sqrt(LINES);
/** which of the 4 slow waves moves each line's length (-1: the line stays put) */
const MOVED_BY = [0, -1, 1, -1, -1, 2, -1, 3];
/** each line's sign when the input goes in, and when it is taken out to the left and right */
const IN_SIGN = [1, -1, 1, -1, 1, 1, -1, -1];
const OUT_L = [1, 0, -1, 0, 1, 0, -1, 0];
const OUT_R = [0, 1, 0, -1, 0, -1, 0, 1];

export class Reverb {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    const sr = env.sampleRate;
    const rv = env.fx.reverb;
    this.rv = rv;
    const longest = Math.max(...rv.linesMs);
    this.mod = (rv.modDepthMs * sr) / 1000;
    this.size = Math.ceil((longest * rv.sizeMax * sr) / 1000 + this.mod + 8);
    this.lines = [];
    for (let i = 0; i < LINES; i++) this.lines.push(new Float32Array(this.size));
    this.w = 0;
    this.damp = new Float64Array(LINES);
    this.gain = new Float64Array(LINES);
    this.length = new Float64Array(LINES);
    this.v = new Float64Array(LINES);
    this.diffLen = rv.diffusionMs.map((ms) => Math.max(1, Math.round((ms * sr) / 1000)));
    this.diff = this.diffLen.map((len) => new Float32Array(len));
    this.diffPos = new Int32Array(this.diffLen.length);
    this.preLen = Math.ceil((rv.predelayMaxMs * sr) / 1000) + 4;
    this.pre = new Float32Array(this.preLen);
    this.preW = 0;
    this.preNow = -1;
    this.modPhase = new Float64Array(4);
    this.modPrev = new Float64Array(4);
    this.modNext = new Float64Array(4);
    /** size (scale), decay s, damping log Hz, pre-delay samples, width, mix, low cut log Hz, high cut log Hz */
    this.goal = new Float64Array(8);
    this.now = new Float64Array(8);
    this.gains = new Float64Array(2);
    /** the reverb alone for one block (kept exact, so mixing it in afterwards changes nothing) */
    this.wetL = new Float64Array(env.block);
    this.wetR = new Float64Array(env.block);
    /** where the cuts do nothing: the ends of their range (log Hz) */
    this.cutLowOff = Math.log(rv.lowCutOffHz || 20);
    this.cutHighOff = Math.log(rv.highCutOffHz || 20000);
    this.cutCoef = new Float64Array(10);
    this.cutMem = new Float64Array(8);
    this.cutLowOn = false;
    this.cutHighOn = false;
    this.first = true;
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    const rv = this.rv;
    this.goal[0] = rv.sizeMin + (rv.sizeMax - rv.sizeMin) * Math.min(1, Math.max(0, p.size));
    this.goal[1] = p.decay;
    this.goal[2] = Math.log(p.damp);
    this.goal[3] = Math.min(this.preLen - 4, (p.predelay * this.env.sampleRate) / 1000);
    this.goal[4] = p.width;
    this.goal[5] = p.mix;
    // An old song has no cuts: both at the end of their range, where they are not run.
    this.goal[6] = p.lowCut > 0 ? Math.max(this.cutLowOff, Math.log(p.lowCut)) : this.cutLowOff;
    this.goal[7] = p.highCut > 0 ? Math.min(this.cutHighOff, Math.log(p.highCut)) : this.cutHighOff;
    if (this.first) {
      this.now.set(this.goal);
      mixGains(this.goal[5], this.gains);
      this.first = false;
    }
  }

  /** @returns {void} */
  reset() {
    for (const line of this.lines) line.fill(0);
    for (const d of this.diff) d.fill(0);
    this.pre.fill(0);
    this.damp.fill(0);
    this.cutMem.fill(0);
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
    const rv = this.rv;
    const share = glideShare(n, sr, this.env.fx.smoothMs);
    const sizeShare = glideShare(n, sr, rv.sizeGlideMs);
    this.now[0] += (this.goal[0] - this.now[0]) * sizeShare;
    for (let i = 1; i < 6; i++) this.now[i] += (this.goal[i] - this.now[i]) * share;
    // The cuts land exactly on their goal, so "no cut" really is none.
    for (let i = 6; i < 8; i++) {
      const d = this.goal[i] - this.now[i];
      if (Math.abs(d) > 1e-4) this.now[i] += d * share; else this.now[i] = this.goal[i];
    }
    const g0 = this.gains[0], w0 = this.gains[1];
    mixGains(this.now[5], this.gains);
    const dryStep = (this.gains[0] - g0) / n;
    const wetStep = (this.gains[1] - w0) / n;
    const rt = Math.max(0.05, this.now[1]);
    const da = 1 - Math.exp((-2 * Math.PI * Math.min(Math.exp(this.now[2]), sr * 0.45)) / sr);
    const width = this.now[4];
    const wet = rv.wetGain;
    this.preNow = this.now[3];

    // Line lengths and losses for this block (the size glides slowly, block by block).
    for (let i = 0; i < LINES; i++) {
      const len = (rv.linesMs[i] * this.now[0] * sr) / 1000;
      this.length[i] = len;
      this.gain[i] = Math.pow(10, (-3 * len) / (rt * sr));
    }
    // The slow waves that move four of the lines, worked out at both ends of the block.
    const modStart = this.modPrev;
    const modEnd = this.modNext;
    for (let k = 0; k < 4; k++) {
      let ph = this.modPhase[k] + (rv.modHz[k] * n) / sr;
      ph -= Math.floor(ph);
      this.modPhase[k] = ph;
      modEnd[k] = (1 + Math.sin(2 * Math.PI * ph)) * this.mod;
    }

    const lines = this.lines;
    const size = this.size;
    const v = this.v;
    const damp = this.damp;
    const gain = this.gain;
    const length = this.length;
    const diff = this.diff;
    const diffLen = this.diffLen;
    const diffPos = this.diffPos;
    const dg = rv.diffusionGain;
    const pre = this.pre;
    const preLen = this.preLen;
    let preW = this.preW;
    const preD = this.preNow;
    let w = this.w;
    const wetL = this.wetL;
    const wetR = this.wetR;
    for (let s = 0; s < n; s++) {
      const i = at + s;
      const t = (s + 1) / n;
      // Pre-delay.
      pre[preW] = (L[i] + R[i]) * 0.5;
      let rp = preW - preD;
      if (rp < 0) rp += preLen;
      const p0 = rp | 0;
      const pf = rp - p0;
      const p1 = p0 + 1 >= preLen ? 0 : p0 + 1;
      let x = pre[p0] + (pre[p1] - pre[p0]) * pf;
      preW++;
      if (preW >= preLen) preW = 0;
      // Diffusion: four all-pass stages in a row.
      for (let d = 0; d < 4; d++) {
        const buf = diff[d];
        const pos = diffPos[d];
        const delayed = buf[pos];
        const y = delayed - dg * x;
        buf[pos] = x + dg * y;
        diffPos[d] = pos + 1 >= diffLen[d] ? 0 : pos + 1;
        x = y;
      }
      // Read every line (fractional, some moving), damp it.
      let outL = 0, outR = 0;
      for (let k = 0; k < LINES; k++) {
        let len = length[k];
        const m = MOVED_BY[k];
        if (m >= 0) len += modStart[m] + (modEnd[m] - modStart[m]) * t;
        let r = w - len;
        if (r < 0) r += size;
        const r0 = r | 0;
        const f = r - r0;
        const r1 = r0 + 1 >= size ? 0 : r0 + 1;
        const line = lines[k];
        const val = line[r0] + (line[r1] - line[r0]) * f;
        damp[k] += (val - damp[k]) * da;
        v[k] = damp[k] * gain[k];
        outL += OUT_L[k] * damp[k];
        outR += OUT_R[k] * damp[k];
      }
      // Mix the lines into each other (an 8-point Hadamard: every line hears every other).
      let a0 = v[0] + v[1], a1 = v[0] - v[1], a2 = v[2] + v[3], a3 = v[2] - v[3];
      let a4 = v[4] + v[5], a5 = v[4] - v[5], a6 = v[6] + v[7], a7 = v[6] - v[7];
      let b0 = a0 + a2, b1 = a1 + a3, b2 = a0 - a2, b3 = a1 - a3;
      let b4 = a4 + a6, b5 = a5 + a7, b6 = a4 - a6, b7 = a5 - a7;
      v[0] = (b0 + b4) * NORM; v[1] = (b1 + b5) * NORM; v[2] = (b2 + b6) * NORM; v[3] = (b3 + b7) * NORM;
      v[4] = (b0 - b4) * NORM; v[5] = (b1 - b5) * NORM; v[6] = (b2 - b6) * NORM; v[7] = (b3 - b7) * NORM;
      for (let k = 0; k < LINES; k++) lines[k][w] = v[k] + x * IN_SIGN[k] * 0.5;
      w++;
      if (w >= size) w = 0;
      // Width: keep the middle, scale the sides.
      const mid = (outL + outR) * 0.5;
      const side = (outL - outR) * 0.5 * width;
      wetL[s] = (mid + side) * wet;
      wetR[s] = (mid - side) * wet;
    }
    this.w = w;
    this.preW = preW;
    // The cuts, on the reverb alone. Each starts from clean memory when it comes into use.
    const lowOn = this.now[6] > this.cutLowOff;
    const highOn = this.now[7] < this.cutHighOff;
    if (lowOn) {
      if (!this.cutLowOn) { this.cutMem[0] = 0; this.cutMem[1] = 0; this.cutMem[2] = 0; this.cutMem[3] = 0; }
      biquadShape('cutLow', Math.exp(this.now[6]), 0, 1, sr, this.cutCoef, 0);
      biquadRun(wetL, 0, n, this.cutCoef, 0, this.cutMem, 0);
      biquadRun(wetR, 0, n, this.cutCoef, 0, this.cutMem, 2);
    }
    if (highOn) {
      if (!this.cutHighOn) { this.cutMem[4] = 0; this.cutMem[5] = 0; this.cutMem[6] = 0; this.cutMem[7] = 0; }
      biquadShape('cutHigh', Math.exp(this.now[7]), 0, 1, sr, this.cutCoef, 5);
      biquadRun(wetL, 0, n, this.cutCoef, 5, this.cutMem, 4);
      biquadRun(wetR, 0, n, this.cutCoef, 5, this.cutMem, 6);
    }
    this.cutLowOn = lowOn;
    this.cutHighOn = highOn;
    // Dry and reverb together (the same sums, in the same order, as when this was one loop).
    let dryG = g0, wetG = w0;
    for (let s = 0; s < n; s++) {
      const i = at + s;
      dryG += dryStep;
      wetG += wetStep;
      L[i] = L[i] * dryG + wetL[s] * wetG;
      R[i] = R[i] * dryG + wetR[s] * wetG;
    }
    for (let k = 0; k < 4; k++) modStart[k] = modEnd[k];
    // Tiny numbers are cleared (they slow the PC down); a bad number resets the room.
    for (let k = 0; k < LINES; k++) {
      const d = damp[k];
      if (!(d === d) || Math.abs(d) > 1e4) { this.reset(); break; }
      if (Math.abs(d) < 1e-20) damp[k] = 0;
    }
  }
}
