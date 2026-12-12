// Checks for item 118b: sound version 2 of the reverb, delay, compressor and EQ, measured against
// version 1 on test signals in memory, through the real EffectChain, in small blocks as the sound
// thread does it. Silent. Engine-check group "fx118b" (tools/engine-check.html?mute=1&only=fx118b);
// the group "fx118" (item118check.js) also covers every effect's level, DC, knob jumps and tail.
//   - Reverb: echo density (how fast one click turns into a dense cloud), how peaky the tail's
//     spectrum is (metallic ringing), left/right likeness of the tail, the decay time against
//     Decay, finite at every Size (version 1 too: Size 100% gave bad numbers before 118b).
//   - Delay: the echo of a loud sine stays clean; full feedback with ping-pong stays bounded; a
//     time knob swept while a sine plays makes no step bigger than the sine's own.
//   - Compressor: the turn-down on a steady tone is what threshold, ratio and knee say; SC low cut
//     makes a bass tone pump far less; Listen gives the low-cut sound; less distortion on a fast,
//     low tone than version 1.
//   - EQ: the bell's shape against the analog bell, up to 20 kHz, version 2 against version 1; the
//     picture's curve (input/fxMath.js) against the engine's sound.

import { envOf, run, measure, RATE, FADED, signal } from './newfxcheck.js';
import { defaultParams } from '../../song/song.js';
import { eqShape, eqCurveDb } from '../../input/fxMath.js';

/** @typedef {(group: string, name: string, pass: boolean, detail: string) => void} Record */

const G = 'Effects, item 118b';

/**
 * @param {any} defs
 * @param {string} type
 * @param {Object<string, number>} [more]
 * @returns {any}
 */
function fxOf(defs, type, more) {
  return { id: 'x', type, on: true, mix: 1, link: '', params: Object.assign(defaultParams(defs.effects.types[type].params), more || {}) };
}

/**
 * @param {number} hz
 * @param {number} level
 * @param {number} seconds
 * @returns {Float32Array[]}
 */
function sine(hz, level, seconds) {
  const a = new Float32Array(Math.round(RATE * seconds));
  for (let i = 0; i < a.length; i++) a[i] = level * Math.sin((2 * Math.PI * hz * i) / RATE);
  return [a, Float32Array.from(a)];
}

/**
 * The power of one frequency in x[from..from+len) (Goertzel, Hann window).
 * @param {Float32Array} x
 * @param {number} from
 * @param {number} len
 * @param {number} hz
 * @returns {number}
 */
function powerAt(x, from, len, hz) {
  const w = (2 * Math.PI * hz) / RATE;
  const c = 2 * Math.cos(w);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < len; i++) {
    const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (len - 1));
    const s0 = x[from + i] * win + c * s1 - s2;
    s2 = s1; s1 = s0;
  }
  return s1 * s1 + s2 * s2 - c * s1 * s2;
}

/**
 * Overtones 2..8 of a sine against the sine, in dB.
 * @param {Float32Array} x
 * @param {number} from
 * @param {number} len
 * @param {number} hz
 * @returns {number}
 */
function thdDb(x, from, len, hz) {
  let h = 0;
  for (let k = 2; k <= 8; k++) if (hz * k < RATE / 2) h += powerAt(x, from, len, hz * k);
  return 10 * Math.log10((h + 1e-30) / (powerAt(x, from, len, hz) + 1e-30));
}

/**
 * In place FFT (radix 2).
 * @param {Float64Array} re
 * @param {Float64Array} im
 * @returns {void}
 */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    const wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const j = i + k + len / 2;
        const vr = re[j] * cr - im[j] * ci, vi = re[j] * ci + im[j] * cr;
        re[j] = re[i + k] - vr; im[j] = im[i + k] - vi;
        re[i + k] += vr; im[i + k] += vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

/**
 * How peaky (metallic) a stretch of sound is: the share of spectrum bins from 200 Hz to 8 kHz that
 * stand more than 10 dB over the median of their third of an octave.
 * @param {Float32Array} x
 * @param {number} from
 * @returns {number}
 */
function peakShare(x, from) {
  const N = 32768;
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = (x[from + i] || 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  fft(re, im);
  const db = new Float64Array(N / 2);
  for (let k = 0; k < N / 2; k++) db[k] = 10 * Math.log10(re[k] * re[k] + im[k] * im[k] + 1e-30);
  const hz = RATE / N;
  let over = 0, count = 0;
  for (let k = Math.ceil(200 / hz); k < 8000 / hz; k++) {
    const near = Array.from(db.subarray(Math.floor(k / 1.122), Math.ceil(k * 1.122) + 1)).sort((a, b) => a - b);
    if (db[k] - near[near.length >> 1] > 10) over++;
    count++;
  }
  return over / count;
}

/**
 * Normalised echo density of x[a..a+len): the share of samples further out than one standard
 * deviation, against what noise has (1 = as dense as noise).
 * @param {Float32Array} x
 * @param {number} a
 * @param {number} len
 * @returns {number}
 */
function density(x, a, len) {
  let m = 0;
  for (let i = a; i < a + len; i++) m += x[i] * x[i];
  const sd = Math.sqrt(m / len);
  let c = 0;
  for (let i = a; i < a + len; i++) if (Math.abs(x[i]) > sd) c++;
  return c / len / 0.3173;
}

/**
 * @param {any} _engine
 * @param {any} data   { defs, tuning }
 * @param {Record} record
 * @returns {Promise<void>}
 */
export async function checkItem118b(_engine, data, record) {
  const defs = data.defs;
  const env = envOf(data.tuning.engine);
  const pause = () => new Promise((res) => setTimeout(res, 0));

  // ---- Reverb ----
  const imp = [new Float32Array(RATE * 3), new Float32Array(RATE * 3)];
  const at = RATE / 10;
  imp[0][at] = 1; imp[1][at] = 1;
  /** @type {Object<number, any>} */
  const rv = {};
  for (const gen of [1, 2]) {
    const r = run(env, fxOf(defs, 'reverb', { mix: 1, predelay: 0, gen, size: 0.2, decay: 1 }), imp);
    const L = r.out[0], R = r.out[1];
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = at + RATE * 0.2; i < at + RATE * 0.8; i++) { sxy += L[i] * R[i]; sxx += L[i] * L[i]; syy += R[i] * R[i]; }
    rv[gen] = { early: density(L, at + RATE * 0.03, RATE * 0.02), peaks: peakShare(L, at + RATE * 0.2), corr: sxy / Math.sqrt(sxx * syy + 1e-30) };
  }
  record(G, 'Reverb 2: one click turns into a dense cloud sooner than version 1 (30-50 ms after it)',
    rv[2].early > 0.7 && rv[2].early > rv[1].early, 'echo density ' + rv[2].early.toFixed(2) + ' (version 1: ' + rv[1].early.toFixed(2) + '; 1 = as dense as noise)');
  record(G, 'Reverb 2: a small room\'s tail is less peaky (metallic) than version 1\'s, and left and right are unrelated',
    rv[2].peaks < 0.02 && rv[2].peaks < rv[1].peaks && Math.abs(rv[2].corr) < 0.3,
    'share of peaky bins ' + (100 * rv[2].peaks).toFixed(1) + '% (version 1: ' + (100 * rv[1].peaks).toFixed(1) + '%), left/right likeness ' + rv[2].corr.toFixed(2));
  // The decay time: energy 0.2 s and 0.7 s after the click, damping open.
  {
    const r = run(env, fxOf(defs, 'reverb', { mix: 1, predelay: 0, decay: 2, damp: 20000, gen: 2 }), imp);
    const en = (/** @type {number} */ t) => { let e = 0; for (const ch of r.out) for (let i = at + RATE * t; i < at + RATE * (t + 0.1); i++) e += ch[i] * ch[i]; return e; };
    const rt = (0.5 * 60) / (10 * Math.log10(en(0.2) / en(0.7)));
    record(G, 'Reverb 2: with the damping open the tail dies in about the Decay time (2 s)', rt > 1.6 && rt < 2.4, 'measured ' + rt.toFixed(2) + ' s');
  }
  const music = signal(RATE * 2, 0.5);
  {
    const bad = [];
    for (const gen of [1, 2]) for (const size of [0, 0.5, 1]) {
      const m = measure(run(env, fxOf(defs, 'reverb', { size, decay: 20, gen }), music).out, 0);
      if (!m.finite || m.peak > 2) bad.push('v' + gen + ' size ' + size + ': peak ' + m.peak.toFixed(2) + (m.finite ? '' : ' NOT FINITE'));
    }
    const a = measure(run(env, fxOf(defs, 'reverb', { mix: 1, gen: 1 }), music).out, FADED).rms;
    const b = measure(run(env, fxOf(defs, 'reverb', { mix: 1, gen: 2 }), music).out, FADED).rms;
    const db = 20 * Math.log10(b / a);
    record(G, 'Reverb, both versions: finite and sane at every Size with the longest Decay; version 2 about as loud as version 1',
      bad.length === 0 && Math.abs(db) < 3, (bad.length ? bad.join(', ') : 'all fine') + '; version 2 against 1: ' + db.toFixed(1) + ' dB');
  }
  await pause();

  // ---- Delay ----
  {
    const s = sine(1000, 0.9, 1);
    const thd = [1, 2].map((gen) => thdDb(run(env, fxOf(defs, 'delay', { gen, mix: 1, feedback: 0, damp: 20000, sync: 0, time: 100 }), s).out[0], RATE / 2, RATE / 4, 1000));
    record(G, 'Delay 2: the echo of a loud sine (-1 dB) stays clean (version 1 clipped everything going in a little)',
      thd[1] < -80 && thd[1] < thd[0], 'overtones ' + thd[1].toFixed(0) + ' dB (version 1: ' + thd[0].toFixed(1) + ' dB)');
    const m = signal(RATE * 8, 0.9);
    for (let i = RATE * 2; i < RATE * 8; i++) { m[0][i] = 0; m[1][i] = 0; }
    const full = measure(run(env, fxOf(defs, 'delay', { gen: 2, mix: 0.5, feedback: 1, pingpong: 1, damp: 20000 }), m).out, 0);
    record(G, 'Delay 2: full feedback with ping-pong and the damping open stays bounded', full.finite && full.peak < 1.2, 'peak ' + full.peak.toFixed(3));
    const s2 = sine(220, 0.5, 3);
    const base = fxOf(defs, 'delay', { gen: 2, mix: 1, feedback: 0.5, sync: 0, time: 100 });
    const swept = run(env, base, s2, (a, chain) => {
      if (a >= RATE && a < 2 * RATE && a % 960 === 0) chain.setParams('x', Object.assign({}, base.params, { time: 100 + (500 * (a - RATE)) / RATE }), '');
    });
    let step = 0;
    for (let i = RATE; i < 2.5 * RATE; i++) step = Math.max(step, Math.abs(swept.out[0][i] - swept.out[0][i - 1]));
    const own = 2 * Math.sin((Math.PI * 220) / RATE) * 0.5 * 2;
    record(G, 'Delay 2: sweeping the time while a sine plays makes no step bigger than the sound\'s own (no zipper, no click)',
      step <= own * 1.05, 'biggest step ' + step.toFixed(4) + ' (the sine and its echo at most: ' + own.toFixed(4) + ')');
    const low = run(env, fxOf(defs, 'delay', { gen: 2, mix: 1, feedback: 0, damp: 20000, lowCut: 1000, sync: 0, time: 50 }), sine(100, 0.5, 1));
    const lowDb = 20 * Math.log10(measure(low.out, RATE / 2).rms / (0.5 / Math.SQRT2));
    record(G, 'Delay 2: Low cut at 1 kHz takes a 100 Hz echo well down', lowDb < -15, lowDb.toFixed(1) + ' dB');
  }
  await pause();

  // ---- Compressor ----
  {
    // A steady 1 kHz sine at -6 dB (peak), threshold -18, ratio 4, no knee: 12 dB over, so 9 dB down.
    const s = sine(1000, 0.5, 1);
    const r = run(env, fxOf(defs, 'compressor', { gen: 2, threshold: -18, ratio: 4, knee: 0, attack: 1, release: 50 }), s);
    const outDb = 20 * Math.log10(measure(r.out, RATE / 2).peak / 0.5);
    record(G, 'Compressor 2: on a steady tone it turns down what threshold and ratio say (12 dB over at 4:1 = 9 dB down)',
      Math.abs(outDb + 9) < 0.5, outDb.toFixed(2) + ' dB');
    // A low tone with fast times: less distortion than version 1.
    const b = sine(50, 0.5, 1);
    const thd = [1, 2].map((gen) => thdDb(run(env, fxOf(defs, 'compressor', { gen, threshold: -24, ratio: 8, knee: 0, attack: 1, release: 30 }), b).out[0], RATE / 2, RATE / 4, 50));
    record(G, 'Compressor 2: a fast compressor on a 50 Hz tone distorts it less than version 1',
      thd[1] < thd[0], 'overtones ' + thd[1].toFixed(1) + ' dB (version 1: ' + thd[0].toFixed(1) + ' dB)');
    // SC low cut: a 60 Hz tone barely sets it off.
    const bass = sine(60, 0.5, 1);
    const plain = measure(run(env, fxOf(defs, 'compressor', { gen: 2, threshold: -18, ratio: 4 }), bass).out, RATE / 2).peak;
    const cut = measure(run(env, fxOf(defs, 'compressor', { gen: 2, threshold: -18, ratio: 4, scCut: 600 }), bass).out, RATE / 2).peak;
    const dPlain = 20 * Math.log10(plain / 0.5), dCut = 20 * Math.log10(cut / 0.5);
    record(G, 'Compressor 2: with SC low cut at 600 Hz a 60 Hz tone is turned down far less', dCut > dPlain + 6 && dCut > -3,
      'turned down ' + (-dCut).toFixed(1) + ' dB (without the low cut: ' + (-dPlain).toFixed(1) + ' dB)');
    const heard = measure(run(env, fxOf(defs, 'compressor', { gen: 2, scCut: 600, listen: 1 }), bass).out, RATE / 2).peak;
    record(G, 'Compressor 2: Listen gives what it listens to (a 60 Hz tone through a 600 Hz low cut: quiet)', heard < 0.5 * 0.05, 'level ' + (20 * Math.log10(heard / 0.5)).toFixed(1) + ' dB');
  }
  await pause();

  // ---- EQ ----
  {
    const analog = (/** @type {number} */ f, /** @type {number} */ f0, /** @type {number} */ widthOct, /** @type {number} */ db) => {
      const g = Math.pow(10, db / 20);
      const Q = 1 / (2 * Math.sinh((Math.LN2 / 2) * widthOct));
      const x = f / f0;
      const a = 1 - x * x;
      const num = a * a + Math.pow((x * Math.sqrt(g)) / Q, 2);
      const den = a * a + Math.pow(x / (Math.sqrt(g) * Q), 2);
      return 10 * Math.log10(num / den);
    };
    const worst = { 1: 0, 2: 0 };
    let picture = 0;
    for (const [f0, w, db] of [[10000, 1, 12], [10000, 2, -12], [6000, 0.5, 9]]) {
      for (const gen of [1, 2]) {
        const p = { midFreq: f0, midWidth: w, midGain: db, gen };
        for (const hz of [2000, 5000, 8000, 12000, 15000, 18000]) {
          const s = sine(hz, 0.25, 0.4);
          const r = run(env, fxOf(defs, 'eq', p), s);
          const got = 10 * Math.log10(powerAt(r.out[0], RATE * 0.2, RATE * 0.2, hz) / powerAt(s[0], RATE * 0.2, RATE * 0.2, hz));
          worst[/** @type {1|2} */ (gen)] = Math.max(worst[/** @type {1|2} */ (gen)], Math.abs(got - analog(hz, f0, w, db)));
          if (gen === 2) picture = Math.max(picture, Math.abs(got - eqCurveDb(eqShape(Object.assign(defaultParams(defs.effects.types.eq.params), p), RATE), hz)));
        }
      }
    }
    record(G, 'EQ 2: a high bell keeps the analog bell\'s shape up to 18 kHz within 1 dB (version 1 is squeezed up there)',
      worst[2] < 1 && worst[2] < worst[1], 'worst error ' + worst[2].toFixed(2) + ' dB (version 1: ' + worst[1].toFixed(2) + ' dB)');
    record(G, 'EQ 2: the window\'s picture draws what the engine does', picture < 0.1, 'worst difference ' + picture.toFixed(3) + ' dB');
  }

  // ---- "Use today's sound" while it plays: swapped at the bottom of the chain's dip, no click ----
  // The biggest step from one sample to the next near the swap, against the biggest step of each
  // version playing on its own and of the tone itself (the way item118check.js measures knob jumps).
  {
    const tone = sine(330, 0.5, 1.5);
    const found = [];
    let worst = 0;
    const step = (/** @type {Float32Array[]} */ x, /** @type {number} */ from, /** @type {number} */ to) => {
      let m = 0;
      for (const ch of x) for (let i = from; i < to; i++) m = Math.max(m, Math.abs(ch[i] - ch[i - 1]));
      return m;
    };
    for (const type of ['reverb', 'delay', 'compressor', 'eq', 'distortion']) {
      const old = fxOf(defs, type, { gen: 1, mix: 1 });
      const neu = Object.assign({}, old, { params: Object.assign({}, old.params, { gen: 2 }) });
      const r = run(env, old, tone, (a, chain) => { if (a === RATE / 2) chain.load([neu]); });
      const near = step(r.out, RATE / 2, RATE / 2 + RATE / 10);
      // (A dip passes through the dry tone while the new one fades in: its steps count as calm too.)
      const calm = Math.max(step(run(env, old, tone).out, RATE / 2, RATE), step(run(env, neu, tone).out, RATE / 2, RATE), step(tone, RATE / 2, RATE));
      const k = near / Math.max(1e-6, calm);
      worst = Math.max(worst, k);
      found.push(type + ' ×' + k.toFixed(2));
    }
    record(G, 'Use today\'s sound while a tone plays: the effect is swapped at the bottom of the chain\'s dip, no step bigger than either version\'s own or the tone\'s',
      worst <= 1.5, found.join(', '));
  }
}
