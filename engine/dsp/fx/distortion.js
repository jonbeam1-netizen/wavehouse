// Distortion. Two sound versions live here (the effect's hidden "gen" param, item 118):
//
// Version 1 (play-test 0.007 and older; every effect of an older song keeps it, bit for bit):
// five characters. Soft, Hard, Fold and Tube run at 4 times the sample rate (two half-band stages
// up, the shaping, two stages down), so the new overtones they make do not fold back down as
// harsh, unrelated tones. Crush is meant to sound digital, so it runs at the normal rate. The
// dry/wet mix happens at the high rate, so dry and wet line up exactly.
//
// Version 2 (item 118, every new distortion): eight characters, each a smooth curve with a known
// integral, shaped at 4 times the rate AND with first-order antiderivative anti-aliasing (the
// curve's integral is differenced, which takes most of what 4x leaves behind off as well). Before
// the shaping: a low cut (keeps a bass tight) and the drive (up to tuning distortion2.driveDb) with
// a bias (one side breaks up sooner: even overtones). After it: the curve's own offset taken back,
// a DC blocker, the tone filter (12 dB an octave, on the distorted sound only), Auto gain (the
// level a -12 dB sine has after the curve, matched back to what went in), and the mix against the
// clean sound delayed by exactly the time the 4x stages take, so dry and wet line up. Every knob
// glides sample by sample: no zipper, no clicks.
import { Halfband, halfbandTaps, glideShare, dbToGain, biquadShape, biquadRun } from './common.js';
import { softClip } from '../filter.js';

/** @typedef {import('./common.js').FxEnv} FxEnv */
/** @typedef {import('./common.js').FxBlock} FxBlock */

const SOFT = 0;
const HARD = 1;
const FOLD = 2;
const CRUSH = 3;
const TUBE = 4;
const RECTIFY = 5;
const FUZZ = 6;
const WARM = 7;
/** Characters of version 1 (a higher one on a version 1 distortion plays as version 2). */
const OLD_MODES = 4;
/** Auto gain's make-up is worked out at this many steps of Drive (and read between them). */
const COMP_POINTS = 32;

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

/**
 * log(cosh(u)) without overflow.
 * @param {number} u
 * @returns {number}
 */
function logcosh(u) {
  const a = Math.abs(u);
  return a + Math.log1p(Math.exp(-2 * a)) - Math.LN2;
}

/**
 * The curve of a version 2 character (Crush has none: it is not a curve). Exported for the
 * window's picture (view/fxPictures.js draws exactly this).
 * @param {number} mode
 * @param {number} u        the sound after drive and bias
 * @param {number} neg      Tube / Fuzz: where the lower side flattens (tuning distortion2)
 * @returns {number}
 */
export function distCurve(mode, u, neg) {
  switch (mode) {
    case HARD: return u > 1 ? 1 : u < -1 ? -1 : u;
    case FOLD: return Math.sin(u * Math.PI * 0.5);
    case TUBE: return u >= 0 ? Math.tanh(u) : neg * Math.tanh(u / neg);
    case RECTIFY: return Math.tanh(Math.abs(u));
    case FUZZ: return u > 1 ? 1 : u < -neg ? -neg : u;
    case WARM: return u / (1 + Math.abs(u));
    default: return Math.tanh(u);
  }
}

/**
 * The integral of distCurve (for the anti-aliasing).
 * @param {number} mode
 * @param {number} u
 * @param {number} neg
 * @returns {number}
 */
function distIntegral(mode, u, neg) {
  switch (mode) {
    case HARD: { const a = Math.abs(u); return a <= 1 ? 0.5 * u * u : a - 0.5; }
    case FOLD: return (2 / Math.PI) * (1 - Math.cos(u * Math.PI * 0.5));
    case TUBE: return u >= 0 ? logcosh(u) : neg * neg * logcosh(u / neg);
    case RECTIFY: return u >= 0 ? logcosh(u) : -logcosh(u);
    case FUZZ: return u > 1 ? u - 0.5 : u < -neg ? -neg * u - 0.5 * neg * neg : 0.5 * u * u;
    case WARM: { const a = Math.abs(u); return a - Math.log1p(a); }
    default: return logcosh(u);
  }
}

/**
 * The pre-gain of a version 2 character at a drive of 0..1 (Fold and Fuzz have their own reach).
 * @param {number} mode
 * @param {number} drive
 * @param {any} d2           tuning distortion2
 * @returns {number}
 */
export function distGain(mode, drive, d2) {
  // Fold folds a handful of times at most, and Rectify stays an octave-up buzz (pushed much
  // harder, a rectified sound flattens into its own average and goes quiet).
  const top = mode === FOLD ? d2.foldDb : mode === RECTIFY ? d2.rectifyDb : d2.driveDb;
  return dbToGain(drive * top + (mode === FUZZ ? d2.fuzzExtraDb : 0));
}

/**
 * Auto gain: the make-up gain that brings a sine of the reference level back to the loudness it
 * went in with (its average taken away, as the DC blocker does). Worked out when a knob changes.
 * @param {number} mode
 * @param {number} gain
 * @param {number} bias
 * @param {any} d2
 * @returns {number}
 */
export function distAutoGain(mode, gain, bias, d2) {
  const ref = d2.autoRefLevel;
  const N = 64;
  let sum = 0, sq = 0;
  const neg = mode === FUZZ ? d2.fuzzNeg : d2.tubeNeg;
  for (let i = 0; i < N; i++) {
    const y = distCurve(mode, gain * ref * Math.sin((2 * Math.PI * (i + 0.5)) / N) + bias, neg);
    sum += y;
    sq += y * y;
  }
  const mean = sum / N;
  const rms = Math.sqrt(Math.max(0, sq / N - mean * mean));
  const want = ref / Math.SQRT2;
  const g = rms > 1e-9 ? want / rms : d2.autoRange[1];
  return Math.min(d2.autoRange[1], Math.max(d2.autoRange[0], g));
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
    this.holdCountR = 0;

    // ---- version 2 ----
    this.gen = 1;
    this.auto = 1;
    /** drive 0..1, bias offset, (unused), mix, output gain, log tone, log low cut. The drive glides,
     *  and its gain and make-up are read off it each block (the make-up from compAt), so the two
     *  always belong together and the level never bumps while Drive moves. */
    this.goal2 = new Float64Array(7);
    /** Auto gain's make-up at drive 0, 1/32, ... 1 for the character and bias set now */
    this.compAt = new Float64Array(COMP_POINTS + 1).fill(1);
    this.compKey = '';
    this.now2 = new Float64Array(7);
    this.was2 = new Float64Array(7);
    this.first2 = true;
    /** the anti-aliasing's memory, per channel: the last input to the curve and its integral */
    this.au = new Float64Array(2);
    this.aF = new Float64Array(2);
    this.aMode = -1;
    /** biquad numbers and memory: low cut, tone */
    this.lowC = new Float64Array(5);
    this.toneC = new Float64Array(5);
    this.lowZ = new Float64Array(4);
    this.toneZ = new Float64Array(4);
    /** DC blocker memory per channel */
    this.dc2X = new Float64Array(2);
    this.dc2Y = new Float64Array(2);
    /** the clean sound, delayed by what the 4x stages take */
    this.lag = Distortion.measureLag(taps);
    this.dryBuf = [new Float64Array(64), new Float64Array(64)];
    this.dryW = 0;
    /** work buffers (grown when a longer block comes) */
    this.wet = new Float64Array(0);
    this.dry = new Float64Array(0);
    this.ys = new Float64Array(4);
  }

  /**
   * How many samples the 4x stages delay the sound (measured once with an impulse).
   * @param {Float64Array} taps
   * @returns {number}
   */
  static measureLag(taps) {
    const st = [new Halfband(taps), new Halfband(taps), new Halfband(taps), new Halfband(taps)];
    let best = 0, at = 0;
    for (let i = 0; i < 60; i++) {
      st[0].up(i === 0 ? 1 : 0);
      const a1 = st[0].o1;
      st[1].up(st[0].o0);
      const d0 = st[2].down(st[1].o0, st[1].o1);
      st[1].up(a1);
      const d1 = st[2].down(st[1].o0, st[1].o1);
      const y = Math.abs(st[3].down(d0, d1));
      if (y > best) { best = y; at = i; }
    }
    return Math.min(63, at);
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
    // Version 2 (a stored effect without "gen" is version 1; a version 1 effect set to a newer
    // character plays as version 2, since version 1 never had it).
    this.gen = (p.gen >= 2 || this.mode > OLD_MODES) ? 2 : 1;
    const d2 = this.env.fx.distortion2;
    if (!d2) { this.gen = 1; return; }
    const mode = Math.max(0, Math.min(WARM, this.mode));
    const bias = (Number.isFinite(p.bias) ? Math.max(-1, Math.min(1, p.bias)) : 0) * d2.biasMax;
    this.auto = p.auto === undefined ? 1 : (p.auto >= 0.5 ? 1 : 0);
    const g2 = this.goal2;
    g2[0] = Math.max(0, Math.min(1, p.drive));
    g2[1] = mode === CRUSH ? 0 : bias;
    g2[2] = 0;
    // The make-up along the whole drive range, for this character and bias (worked out only when a
    // knob changes: 33 short sums).
    const key = mode + '|' + bias + '|' + this.auto;
    if (key !== this.compKey) {
      this.compKey = key;
      for (let k = 0; k <= COMP_POINTS; k++) {
        this.compAt[k] = mode === CRUSH || !this.auto ? 1 : distAutoGain(mode, distGain(mode, k / COMP_POINTS, d2), bias, d2);
      }
    }
    g2[3] = Math.max(0, Math.min(1, p.mix));
    g2[4] = dbToGain(p.output);
    g2[5] = Math.log(Math.max(20, p.tone));
    g2[6] = Math.log(Math.max(10, Number.isFinite(p.lowCut) ? p.lowCut : 20));
    if (this.first2) { this.now2.set(g2); this.first2 = false; }
  }

  /** @returns {void} */
  reset() {
    for (const ch of this.stages) for (const h of ch) h.reset();
    this.lp.fill(0);
    this.dcX.fill(0);
    this.dcY.fill(0);
    this.au.fill(0);
    this.aF.fill(0);
    this.aMode = -1;
    this.lowZ.fill(0);
    this.toneZ.fill(0);
    this.dc2X.fill(0);
    this.dc2Y.fill(0);
    for (const b of this.dryBuf) b.fill(0);
  }

  /**
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at
   * @param {number} n
   * @returns {void}
   */
  process(L, R, at, n) {
    if (this.gen >= 2) { this.process2(L, R, at, n); return; }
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

  /**
   * Version 2 (see the top of the file).
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at
   * @param {number} n
   * @returns {void}
   */
  process2(L, R, at, n) {
    const env = this.env;
    const sr = env.sampleRate;
    const d2 = env.fx.distortion2;
    const mode = Math.max(0, Math.min(WARM, this.mode));
    const neg = mode === FUZZ ? d2.fuzzNeg : d2.tubeNeg;
    const share = glideShare(n, sr, env.fx.smoothMs);
    const was = this.was2, now = this.now2, goal = this.goal2;
    was.set(now);
    for (let i = 0; i < 7; i++) now[i] += (goal[i] - now[i]) * share;
    if (this.wet.length < n) { this.wet = new Float64Array(n); this.dry = new Float64Array(n); }
    const wet = this.wet, dry = this.dry;
    // The filters, set once a block from their gliding values.
    const low = Math.exp(now[6]);
    const lowOn = low > d2.lowCutOffHz;
    if (lowOn) biquadShape('cutLow', low, 0, 1, sr, this.lowC, 0);
    const tone = Math.exp(now[5]);
    const toneOn = tone < d2.toneOpenHz;
    if (toneOn) biquadShape('cutHigh', tone, 0, 1, sr, this.toneC, 0);
    const dcR = Math.exp((-2 * Math.PI * d2.dcHz) / sr);
    const inv = 1 / n;
    const g0 = mode === CRUSH ? 1 : distGain(mode, was[0], d2);
    const gD = ((mode === CRUSH ? 1 : distGain(mode, now[0], d2)) - g0) * inv;
    const b0 = was[1], bD = (now[1] - b0) * inv;
    const c0 = this.compOf(was[0]), cD = (this.compOf(now[0]) - c0) * inv;
    const m0 = was[3], mD = (now[3] - m0) * inv;
    const o0 = was[4], oD = (now[4] - o0) * inv;
    // A new character: the anti-aliasing's memory is worked out again for it (no spike).
    if (this.aMode !== mode) {
      for (let ch = 0; ch < 2; ch++) this.aF[ch] = distIntegral(mode, this.au[ch], neg);
      this.aMode = mode;
    }
    const lag = mode === CRUSH ? 0 : this.lag;
    const dw0 = this.dryW;
    let dwEnd = dw0;

    for (let ch = 0; ch < 2; ch++) {
      const buf = ch === 0 ? L : R;
      const db = this.dryBuf[ch];
      // The clean sound, delayed to line up with the shaped one.
      let dw = dw0;
      for (let i = 0; i < n; i++) {
        const x = buf[at + i];
        dw = (dw + 1) & 63;
        db[dw] = x;
        dry[i] = db[(dw - lag) & 63];
        wet[i] = x;
      }
      dwEnd = dw;
      if (lowOn) biquadRun(wet, 0, n, this.lowC, 0, this.lowZ, ch * 2);
      let dx = this.dc2X[ch], dy = this.dc2Y[ch];
      if (mode === CRUSH) {
        this.crush2(wet, n, ch);
      } else {
        const st = this.stages[ch];
        const upA = st[0], upB = st[1], downB = st[2], downA = st[3];
        let u1 = this.au[ch], F1 = this.aF[ch];
        const ys = this.ys;
        let g = g0, b = b0, c = c0;
        for (let i = 0; i < n; i++) {
          g += gD; b += bD; c += cD;
          upA.up(wet[i]);
          const a1 = upA.o1;
          upB.up(upA.o0);
          const q0 = upB.o0, q1 = upB.o1;
          upB.up(a1);
          const q2 = upB.o0, q3 = upB.o1;
          // The four samples at 4x, each through the curve with anti-aliasing.
          for (let k = 0; k < 4; k++) {
            const u = (k === 0 ? q0 : k === 1 ? q1 : k === 2 ? q2 : q3) * g + b;
            const F = distIntegral(mode, u, neg);
            const du = u - u1;
            ys[k] = Math.abs(du) > 1e-6 ? (F - F1) / du : distCurve(mode, 0.5 * (u + u1), neg);
            u1 = u; F1 = F;
          }
          const off = distCurve(mode, b, neg);
          const d0 = downB.down(ys[0] - off, ys[1] - off);
          const d1 = downB.down(ys[2] - off, ys[3] - off);
          const y = downA.down(d0, d1) * c;
          // Any DC the shaping made goes.
          const hp = y - dx + dcR * dy;
          dx = y; dy = hp;
          wet[i] = hp;
        }
        this.au[ch] = u1; this.aF[ch] = F1;
      }
      this.dc2X[ch] = dx;
      this.dc2Y[ch] = Math.abs(dy) > 1e-20 ? dy : 0;
      if (toneOn) biquadRun(wet, 0, n, this.toneC, 0, this.toneZ, ch * 2);
      let m = m0, o = o0;
      for (let i = 0; i < n; i++) {
        m += mD; o += oD;
        buf[at + i] = (dry[i] + (wet[i] - dry[i]) * m) * o;
      }
    }
    this.dryW = dwEnd;
  }

  /**
   * Auto gain's make-up at a drive (0..1), read off compAt.
   * @param {number} drive
   * @returns {number}
   */
  compOf(drive) {
    const x = Math.max(0, Math.min(1, drive)) * COMP_POINTS;
    const k = Math.min(COMP_POINTS - 1, Math.floor(x));
    const f = x - k;
    // Between two points the make-up moves as a log (it spans a wide range).
    return Math.exp(Math.log(this.compAt[k]) * (1 - f) + Math.log(this.compAt[k + 1]) * f);
  }

  /**
   * Crush in version 2: fewer bits and held samples (drive), at the normal rate, in place.
   * @param {Float64Array} x
   * @param {number} n
   * @param {number} ch
   * @returns {void}
   */
  crush2(x, n, ch) {
    const fx = this.env.fx;
    const drive = Math.max(0, Math.min(1, this.goal[0]));
    const range = fx.crushBits;
    const bits = range[0] + (range[1] - range[0]) * drive;
    const steps = Math.pow(2, bits - 1);
    const holds = fx.crushHold;
    const hold = Math.max(1, Math.round(holds[0] + (holds[1] - holds[0]) * drive * drive));
    // Each channel keeps its own count, so both hold the same samples.
    let count = ch === 0 ? this.holdCount : this.holdCountR;
    let h = this.hold[ch];
    for (let i = 0; i < n; i++) {
      if (count <= 0) { h = Math.round(x[i] * steps) / steps; count = hold; }
      count--;
      x[i] = h;
    }
    if (ch === 0) this.holdCount = count; else this.holdCountR = count;
    this.hold[ch] = h;
  }
}
