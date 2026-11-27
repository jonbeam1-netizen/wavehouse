// Distortion with five characters. Soft, Hard, Fold and Tube run at 4 times the sample rate
// (two half-band stages up, the shaping, two stages down), so the new overtones they make do
// not fold back down as harsh, unrelated tones. Crush is meant to sound digital, so it runs at
// the normal rate. The dry/wet mix happens at the high rate, so dry and wet line up exactly.
import { Halfband, halfbandTaps, glideShare, dbToGain } from './common.js';
import { softClip } from '../filter.js';

/** @typedef {import('./common.js').FxEnv} FxEnv */
/** @typedef {import('./common.js').FxBlock} FxBlock */

const SOFT = 0;
const HARD = 1;
const FOLD = 2;
const CRUSH = 3;
const TUBE = 4;

/**
 * @param {number} y
 * @returns {number}
 */
function fold(y) {
  let z = (y + 1) * 0.25;
  z -= Math.floor(z);
  return 1 - Math.abs(4 * z - 2);
}

/**
 * One shaped sample.
 * @param {number} mode
 * @param {number} x   already multiplied by the drive gain
 * @returns {number}
 */
function shape(mode, x) {
  if (mode === SOFT) return softClip(x);
  if (mode === HARD) return x > 1 ? 1 : x < -1 ? -1 : x;
  if (mode === FOLD) return fold(x);
  // Tube: lopsided, so it adds even overtones too. The DC it makes is taken out afterwards.
  return softClip(x + 0.3 * x * x * (x > 0 ? 0.5 : 1)) * 0.9;
}

export class Distortion {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    const fx = env.fx;
    const taps = halfbandTaps(fx.halfbandTaps, fx.halfbandKaiserBeta);
    /** per channel: base->2x, 2x->4x, 4x->2x, 2x->base */
    this.stages = [0, 1].map(() => [new Halfband(taps), new Halfband(taps), new Halfband(taps), new Halfband(taps)]);
    this.mode = SOFT;
    this.goal = new Float64Array(4);   // drive 0..1, mix, output gain, tone Hz
    this.now = new Float64Array(4);
    this.first = true;
    this.lp = new Float64Array(2);
    this.dcX = new Float64Array(2);
    this.dcY = new Float64Array(2);
    this.hold = new Float64Array(2);
    this.holdCount = 0;
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    this.mode = Math.round(p.mode || 0);
    this.goal[0] = p.drive;
    this.goal[1] = p.mix;
    this.goal[2] = dbToGain(p.output);
    this.goal[3] = Math.log(p.tone);
    if (this.first) { this.now.set(this.goal); this.first = false; }
  }

  /** @returns {void} */
  reset() {
    for (const ch of this.stages) for (const h of ch) h.reset();
    this.lp.fill(0);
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
    const share = glideShare(n, sr, env.fx.smoothMs);
    const outG0 = this.now[2];
    for (let i = 0; i < 4; i++) this.now[i] += (this.goal[i] - this.now[i]) * share;
    const drive = this.now[0];
    const mix = this.now[1];
    const outG1 = this.now[2];
    const tone = Math.exp(this.now[3]);
    const a = 1 - Math.exp((-2 * Math.PI * Math.min(tone, sr * 0.45)) / sr);
    const dc = env.fx.dcBlock;
    const mode = this.mode;
    const gain = dbToGain(drive * env.fx.distortionMaxDb);
    // Louder drive would make everything much louder; take some of that back.
    const comp = 1 / Math.sqrt(gain);
    const dg = (outG1 - outG0) / n;

    if (mode === CRUSH) {
      const range = env.fx.crushBits;
      const bits = range[0] + (range[1] - range[0]) * drive;
      const steps = Math.pow(2, bits - 1);
      const holds = env.fx.crushHold;
      const hold = Math.max(1, Math.round(holds[0] + (holds[1] - holds[0]) * drive * drive));
      let count = this.holdCount;
      let hl = this.hold[0], hr = this.hold[1];
      let g = outG0;
      let lpL = this.lp[0], lpR = this.lp[1];
      for (let i = at; i < at + n; i++) {
        if (count <= 0) {
          hl = Math.round(L[i] * steps) / steps;
          hr = Math.round(R[i] * steps) / steps;
          count = hold;
        }
        count--;
        g += dg;
        const yl = L[i] + (hl - L[i]) * mix;
        const yr = R[i] + (hr - R[i]) * mix;
        lpL += (yl - lpL) * a;
        lpR += (yr - lpR) * a;
        L[i] = lpL * g;
        R[i] = lpR * g;
      }
      this.holdCount = count;
      this.hold[0] = hl; this.hold[1] = hr;
      this.lp[0] = lpL; this.lp[1] = lpR;
      return;
    }

    for (let ch = 0; ch < 2; ch++) {
      const buf = ch === 0 ? L : R;
      const st = this.stages[ch];
      const upA = st[0], upB = st[1], downB = st[2], downA = st[3];
      let lp = this.lp[ch];
      let dx = this.dcX[ch], dy = this.dcY[ch];
      let g = outG0;
      for (let i = at; i < at + n; i++) {
        upA.up(buf[i]);
        const a0 = upA.o0, a1 = upA.o1;
        upB.up(a0);
        let q0 = upB.o0, q1 = upB.o1;
        q0 += (shape(mode, q0 * gain) * comp - q0) * mix;
        q1 += (shape(mode, q1 * gain) * comp - q1) * mix;
        const d0 = downB.down(q0, q1);
        upB.up(a1);
        let q2 = upB.o0, q3 = upB.o1;
        q2 += (shape(mode, q2 * gain) * comp - q2) * mix;
        q3 += (shape(mode, q3 * gain) * comp - q3) * mix;
        const d1 = downB.down(q2, q3);
        const y = downA.down(d0, d1);
        // Take out any DC the shaping made, then the tone control.
        const hp = y - dx + dc * dy;
        dx = y;
        dy = hp;
        lp += (hp - lp) * a;
        g += dg;
        buf[i] = lp * g;
      }
      this.lp[ch] = Math.abs(lp) > 1e-20 ? lp : 0;
      this.dcX[ch] = dx;
      this.dcY[ch] = Math.abs(dy) > 1e-20 ? dy : 0;
    }
  }
}
