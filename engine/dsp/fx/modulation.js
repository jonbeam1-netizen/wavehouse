// The moving effects: chorus, flanger and phaser (item 62).
//   chorus:  two copies per side, each read from a delay line whose length drifts slowly up and
//            down (a sine), so each copy is a little out of tune with the sound and with the
//            other. Spread moves the right side's drift away from the left's.
//   flanger: one copy per side from a short delay line swept up and down on a sine, fed back into
//            itself (feedback below 0 inverts what goes back: a hollow sound).
//   phaser:  a row of all-pass filters per side whose corner frequency is swept on a sine; mixed
//            with the sound they cut notches that move. Feedback sends the end of the row back
//            to its start.
// Every knob glides (no zipper noise). A mix of exactly 0 passes the sound by untouched (bit for
// bit), and the effect starts clean when it is heard again. Feedback paths are cut to 0 when
// tiny, so a dying tail never turns into slow, tiny numbers.
import { glideShare } from './common.js';

/** @typedef {import('./common.js').FxEnv} FxEnv */

const TWO_PI = 2 * Math.PI;
/** The chorus adds its two copies at this much each: they drift apart, so this keeps their sum about as loud as one. */
const VOICE = Math.SQRT1_2;

/**
 * A delay line of one channel whose length is a power of two (reads wrap with a mask).
 */
class Line {
  /**
   * @param {number} samples  the longest delay it must hold
   */
  constructor(samples) {
    let size = 4;
    while (size < samples + 4) size *= 2;
    this.buf = new Float64Array(size);
    this.mask = size - 1;
    /** where the newest sample is */
    this.w = 0;
  }

  /** @returns {void} */
  reset() {
    this.buf.fill(0);
    this.w = 0;
  }

  /**
   * @param {number} x
   * @returns {void}
   */
  write(x) {
    this.w = (this.w + 1) & this.mask;
    this.buf[this.w] = x;
  }

  /**
   * The sound `d` samples before the newest one (d at least 2), read between samples with a
   * 4-point cubic (Hermite) curve so a moving delay stays clean.
   * @param {number} d
   * @returns {number}
   */
  read(d) {
    const pos = this.w - d;
    const ip = Math.floor(pos);
    const f = pos - ip;
    const m = this.mask, b = this.buf;
    const xm = b[(ip - 1) & m], x0 = b[ip & m], x1 = b[(ip + 1) & m], x2 = b[(ip + 2) & m];
    const c1 = 0.5 * (x1 - xm);
    const c2 = xm - 2.5 * x0 + 2 * x1 - 0.5 * x2;
    const c3 = 0.5 * (x2 - xm) + 1.5 * (x0 - x1);
    return ((c3 * f + c2) * f + c1) * f + x0;
  }
}

/**
 * The goal and the now-value of each knob glide; a mix lands exactly on its goal (so 0 is 0).
 * @param {Float64Array} now
 * @param {Float64Array} goal
 * @param {number} share
 * @param {number} mixAt   the index of the mix
 * @returns {void}
 */
function glide(now, goal, share, mixAt) {
  for (let i = 0; i < now.length; i++) {
    const d = goal[i] - now[i];
    if (i === mixAt && Math.abs(d) < 1e-5) now[i] = goal[i];
    else now[i] += d * share;
  }
}

/**
 * A number that is cut to 0 when it is tiny or not a number (feedback memories).
 * @param {number} x
 * @returns {number}
 */
function flush(x) {
  return x > 1e-20 || x < -1e-20 ? x : 0;
}

export class Chorus {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    const sr = env.sampleRate;
    const c = env.fx.chorus;
    this.lines = [new Line(Math.ceil(((40 + c.depthMs) * sr) / 1000) + 4), new Line(Math.ceil(((40 + c.depthMs) * sr) / 1000) + 4)];
    /** rate Hz, depth 0..1, delay ms, spread 0..1, mix */
    this.goal = new Float64Array(5);
    this.now = new Float64Array(5);
    this.was = new Float64Array(5);
    this.first = true;
    this.phase = 0;
    /** the mix was 0 (passed by): start clean when heard again */
    this.cold = false;
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    const g = this.goal;
    g[0] = p.rate; g[1] = p.depth; g[2] = p.delay; g[3] = p.spread; g[4] = p.mix;
    if (this.first) { this.now.set(g); this.first = false; }
  }

  /** @returns {void} */
  reset() {
    this.lines[0].reset();
    this.lines[1].reset();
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
    const c = this.env.fx.chorus;
    const v = this.now, w = this.was;
    w.set(v);
    glide(v, this.goal, glideShare(n, sr, this.env.fx.smoothMs), 4);
    if (w[4] === 0 && v[4] === 0) { this.cold = true; return; }
    if (this.cold) { this.reset(); this.cold = false; }
    const ms = sr / 1000;
    const inc = v[0] / sr;
    // Per sample: the base delay and the swing in samples, the right side's offset, the mix.
    let base = w[2] * ms, swing = w[1] * c.depthMs * ms, off = w[3] * c.spreadPhase, mix = w[4];
    const dBase = (v[2] * ms - base) / n, dSwing = (v[1] * c.depthMs * ms - swing) / n;
    const dOff = (v[3] * c.spreadPhase - off) / n, dMix = (v[4] - mix) / n;
    const vp = c.voicePhase;
    const lineL = this.lines[0], lineR = this.lines[1];
    let ph = this.phase;
    for (let i = at; i < at + n; i++) {
      base += dBase; swing += dSwing; off += dOff; mix += dMix;
      ph += inc; if (ph >= 1) ph -= 1;
      const x = L[i], y = R[i];
      lineL.write(x);
      lineR.write(y);
      // Two copies a side, half a cycle apart; the right side's pair is moved by the spread.
      const a = TWO_PI * ph, b = TWO_PI * (ph + off);
      const s = 0.5 * swing;
      const wl = VOICE * (lineL.read(Math.max(2, base + s * (1 + Math.sin(a)))) + lineL.read(Math.max(2, base + s * (1 + Math.sin(a + TWO_PI * vp)))));
      const wr = VOICE * (lineR.read(Math.max(2, base + s * (1 + Math.sin(b)))) + lineR.read(Math.max(2, base + s * (1 + Math.sin(b + TWO_PI * vp)))));
      L[i] = x + (wl - x) * mix;
      R[i] = y + (wr - y) * mix;
    }
    this.phase = ph;
  }
}

export class Flanger {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    const sr = env.sampleRate;
    const most = Math.ceil((10 * Math.pow(2, env.fx.flanger.sweepOctaves / 2) * sr) / 1000) + 8;
    this.lines = [new Line(most), new Line(most)];
    /** rate Hz, depth 0..1, delay ms, feedback -1..1, spread 0..1, mix */
    this.goal = new Float64Array(6);
    this.now = new Float64Array(6);
    this.was = new Float64Array(6);
    this.first = true;
    this.phase = 0;
    /** what each side's line gave last (it is fed back) */
    this.back = new Float64Array(2);
    this.cold = false;
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    const g = this.goal;
    g[0] = p.rate; g[1] = p.depth; g[2] = p.delay;
    g[3] = Math.max(-0.99, Math.min(0.99, p.feedback)); g[4] = p.spread; g[5] = p.mix;
    if (this.first) { this.now.set(g); this.first = false; }
  }

  /** @returns {void} */
  reset() {
    this.lines[0].reset();
    this.lines[1].reset();
    this.back.fill(0);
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
    const fl = this.env.fx.flanger;
    const v = this.now, w = this.was;
    w.set(v);
    glide(v, this.goal, glideShare(n, sr, this.env.fx.smoothMs), 5);
    if (w[5] === 0 && v[5] === 0) { this.cold = true; return; }
    if (this.cold) { this.reset(); this.cold = false; }
    const ms = sr / 1000;
    const inc = v[0] / sr;
    const least = Math.max(3, fl.minDelayMs * ms);
    // The sweep: the delay times 2 to the power of (depth x half the octaves x a sine).
    const oct = 0.5 * fl.sweepOctaves * Math.LN2;
    let base = w[2] * ms, depth = w[1] * oct, fb = w[3], off = w[4] * 0.5, mix = w[5];
    const dBase = (v[2] * ms - base) / n, dDepth = (v[1] * oct - depth) / n, dFb = (v[3] - fb) / n;
    const dOff = (v[4] * 0.5 - off) / n, dMix = (v[5] - mix) / n;
    const lineL = this.lines[0], lineR = this.lines[1];
    let bl = this.back[0], br = this.back[1];
    let ph = this.phase;
    for (let i = at; i < at + n; i++) {
      base += dBase; depth += dDepth; fb += dFb; off += dOff; mix += dMix;
      ph += inc; if (ph >= 1) ph -= 1;
      const x = L[i], y = R[i];
      const dl = Math.max(least, base * Math.exp(depth * Math.sin(TWO_PI * ph)));
      const dr = Math.max(least, base * Math.exp(depth * Math.sin(TWO_PI * (ph + off))));
      // What goes round is cut to 0 when tiny, so a dying tail never leaves slow, tiny numbers.
      lineL.write(flush(x + fb * bl));
      lineR.write(flush(y + fb * br));
      bl = lineL.read(dl);
      br = lineR.read(dr);
      // Feedback makes it louder on average (and much louder at the notes it favours): the copy is
      // turned down to keep its average loudness the same.
      const k = Math.sqrt(1 - fb * fb);
      L[i] = x + (bl * k - x) * mix;
      R[i] = y + (br * k - y) * mix;
    }
    this.back[0] = flush(bl);
    this.back[1] = flush(br);
    this.phase = ph;
  }
}

/** The most all-pass stages a side may have. */
const MAX_STAGES = 12;

export class Phaser {
  /**
   * @param {FxEnv} env
   */
  constructor(env) {
    this.env = env;
    /** rate Hz, depth 0..1, centre Hz (as a log), feedback, spread 0..1, mix */
    this.goal = new Float64Array(6);
    this.now = new Float64Array(6);
    this.was = new Float64Array(6);
    this.first = true;
    this.stages = 6;
    this.phase = 0;
    /** each side's all-pass memories */
    this.zl = new Float64Array(MAX_STAGES);
    this.zr = new Float64Array(MAX_STAGES);
    this.back = new Float64Array(2);
    this.cold = false;
  }

  /**
   * @param {Object<string, number>} p
   * @returns {void}
   */
  set(p) {
    const g = this.goal;
    g[0] = p.rate; g[1] = p.depth; g[2] = Math.log(Math.max(1, p.freq));
    g[3] = Math.max(-0.99, Math.min(0.99, p.feedback)); g[4] = p.spread; g[5] = p.mix;
    const list = this.env.fx.phaser.stages;
    const pick = Math.max(0, Math.min(list.length - 1, Math.round(p.stages || 0)));
    this.stages = Math.min(MAX_STAGES, list[pick]);
    if (this.first) { this.now.set(g); this.first = false; }
  }

  /** @returns {void} */
  reset() {
    this.zl.fill(0);
    this.zr.fill(0);
    this.back.fill(0);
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
    const ph0 = this.env.fx.phaser;
    const v = this.now, w = this.was;
    w.set(v);
    glide(v, this.goal, glideShare(n, sr, this.env.fx.smoothMs), 5);
    if (w[5] === 0 && v[5] === 0) { this.cold = true; return; }
    if (this.cold) { this.reset(); this.cold = false; }
    const inc = v[0] / sr;
    const oct = 0.5 * ph0.sweepOctaves * Math.LN2;
    const lo = Math.log(ph0.minHz), hi = Math.log(Math.min(ph0.maxHz, sr * 0.45));
    const k0 = Math.PI / sr;
    let centre = w[2], depth = w[1] * oct, fb = w[3], off = w[4] * ph0.spreadPhase, mix = w[5];
    const dCentre = (v[2] - centre) / n, dDepth = (v[1] * oct - depth) / n, dFb = (v[3] - fb) / n;
    const dOff = (v[4] * ph0.spreadPhase - off) / n, dMix = (v[5] - mix) / n;
    const zl = this.zl, zr = this.zr;
    const S = this.stages;
    let bl = this.back[0], br = this.back[1];
    let ph = this.phase;
    for (let i = at; i < at + n; i++) {
      centre += dCentre; depth += dDepth; fb += dFb; off += dOff; mix += dMix;
      ph += inc; if (ph >= 1) ph -= 1;
      // Each side's corner frequency, on a log scale, kept inside the range that sounds right.
      let fL = centre + depth * Math.sin(TWO_PI * ph);
      let fR = centre + depth * Math.sin(TWO_PI * (ph + off));
      fL = fL < lo ? lo : fL > hi ? hi : fL;
      fR = fR < lo ? lo : fR > hi ? hi : fR;
      const tl = Math.tan(k0 * Math.exp(fL)), tr = Math.tan(k0 * Math.exp(fR));
      const al = (tl - 1) / (tl + 1), ar = (tr - 1) / (tr + 1);
      const x = L[i], y = R[i];
      let sl = x + fb * bl, sr2 = y + fb * br;
      for (let s = 0; s < S; s++) {
        const ol = al * sl + zl[s];
        zl[s] = sl - al * ol;
        sl = ol;
        const or = ar * sr2 + zr[s];
        zr[s] = sr2 - ar * or;
        sr2 = or;
      }
      bl = sl; br = sr2;
      const k = Math.sqrt(1 - fb * fb);
      L[i] = x + (sl * k - x) * mix;
      R[i] = y + (sr2 * k - y) * mix;
    }
    for (let s = 0; s < S; s++) { zl[s] = flush(zl[s]); zr[s] = flush(zr[s]); }
    this.back[0] = flush(bl);
    this.back[1] = flush(br);
    this.phase = ph;
  }
}
