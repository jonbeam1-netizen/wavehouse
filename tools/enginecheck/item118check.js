// Checks for item 118: the effects' sound, version 2. Silent: the effects run on test signals in
// memory through the real EffectChain, in small blocks as the sound thread does it.
//   - Distortion 2, every character: aliasing (a 5 kHz sine driven hard: the energy that lands
//     between its overtones, against the overtones), against version 1 and against the same curve
//     with no oversampling at all; no DC left (Bias full); the level with Auto gain; finite.
//   - Every effect type (version 2 where it has one): at its defaults the level stays sane and
//     there is no DC; every number knob jumped from its lowest to its highest (and back) in the
//     middle of a sound does not click (the biggest sample step near the jump is no bigger than
//     the effect's own steps before and after it); after a loud sound then silence it gives exactly
//     0 in the end (no tiny numbers left ringing).
//   - What each costs (time per second of sound, on this PC).
// Engine-check group "fx118" (tools/engine-check.html?mute=1&only=fx118).

import { envOf, run, measure, RATE, FADED, signal } from './newfxcheck.js';
import { defaultParams } from '../../song/song.js';
import { distCurve, distGain } from '../../engine/dsp/fx/distortion.js';

/** @typedef {(group: string, name: string, pass: boolean, detail: string) => void} Record */

const G = 'Effects, item 118';

/**
 * A sine, the same on both sides.
 * @param {number} frames
 * @param {number} hz
 * @param {number} level
 * @returns {Float32Array[]}
 */
function sine(frames, hz, level) {
  const L = new Float32Array(frames);
  for (let i = 0; i < frames; i++) L[i] = level * Math.sin((2 * Math.PI * hz * i) / RATE);
  return [L, Float32Array.from(L)];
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
 * How much of a 5 kHz sine's distortion is aliasing: the power on every whole kHz up to 19 kHz that
 * is not an overtone of 5 kHz (where folded-back overtones of 5 kHz at 48 kHz land), against the
 * power on the overtones, in dB. (Above 19 kHz sits the fold of the 25 kHz overtone, half let
 * through by the last half-band stage's slope: not heard, so not counted.)
 * @param {Float32Array} x
 * @returns {number}
 */
function aliasDb(x) {
  const len = RATE / 2;
  const from = x.length - len;
  let alias = 0, harm = 0;
  for (let k = 1; k <= 19; k++) {
    const p = powerAt(x, from, len, k * 1000);
    if (k % 5 === 0) harm += p; else alias += p;
  }
  return 10 * Math.log10((alias + 1e-30) / (harm + 1e-30));
}

/**
 * The biggest step from one sample to the next in x[a..b).
 * @param {Float32Array[]} x
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
function maxStep(x, a, b) {
  let m = 0;
  for (const ch of x) for (let i = Math.max(1, a); i < b; i++) m = Math.max(m, Math.abs(ch[i] - ch[i - 1]));
  return m;
}

/**
 * The average of x[a..b) over both sides.
 * @param {Float32Array[]} x
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
function mean(x, a, b) {
  let s = 0;
  for (const ch of x) for (let i = a; i < b; i++) s += ch[i];
  return s / (2 * (b - a));
}

/**
 * A song effect for the chain.
 * @param {any} defs
 * @param {string} type
 * @param {Object<string, number>} [more]
 * @returns {any}
 */
function fxOf(defs, type, more) {
  return { id: 'x', type, on: true, mix: 1, link: '', params: Object.assign(defaultParams(defs.effects.types[type].params), more || {}) };
}

/**
 * @param {any} _engine
 * @param {any} data   { defs, tuning }
 * @param {Record} record
 * @returns {Promise<Object<string, number>>} ms per second of sound, by effect
 */
export async function checkItem118(_engine, data, record) {
  const defs = data.defs;
  const numbers = data.tuning.engine;
  const env = envOf(numbers);
  const d2 = numbers.fx.distortion2;
  const names = defs.effects.types.distortion.params.find((/** @type {any} */ p) => p.id === 'mode').choices;
  /** @type {Object<string, number>} */
  const costs = {};

  // ---- Distortion 2: aliasing, DC, level ----
  const tone = sine(RATE, 5000, 0.5);
  for (let mode = 0; mode < names.length; mode++) {
    if (names[mode] === 'Crush') continue;
    for (const drive of [0.5, 1]) {
      const now = run(env, fxOf(defs, 'distortion', { mode, drive, tone: 20000, gen: 2 }), tone);
      const a2 = aliasDb(now.out[0]);
      // Version 1 (only its five characters), and the bare curve with no oversampling at all.
      const old = mode <= 4 ? aliasDb(run(env, fxOf(defs, 'distortion', { mode, drive, tone: 20000, gen: 1 }), tone).out[0]) : NaN;
      const neg = mode === 6 ? d2.fuzzNeg : d2.tubeNeg;
      const g = distGain(mode, drive, d2);
      const naive = new Float32Array(RATE);
      for (let i = 0; i < RATE; i++) naive[i] = distCurve(mode, tone[0][i] * g, neg);
      const raw = aliasDb(naive);
      const m = measure(now.out, FADED);
      record(G, 'Distortion 2 ' + names[mode] + ' at drive ' + drive + ': aliasing on a 5 kHz sine well under the bare curve' + (mode <= 4 ? ' and no worse than version 1' : ''),
        m.finite && a2 < raw - 20 && a2 < -45 && (!(old === old) || a2 <= old + 1 || a2 < -80),
        'aliasing ' + a2.toFixed(1) + ' dB (version 1: ' + (old === old ? old.toFixed(1) : '-') + ' dB, no oversampling: ' + raw.toFixed(1) + ' dB), peak ' + m.peak.toFixed(3));
    }
  }
  const music = signal(RATE * 2, 0.5);
  for (let mode = 0; mode < names.length; mode++) {
    // Full bias: the curve's offset and the DC blocker leave no DC.
    const biased = run(env, fxOf(defs, 'distortion', { mode, drive: 0.7, bias: 1, gen: 2 }), music);
    const dc = Math.abs(mean(biased.out, RATE, RATE * 2));
    // Auto gain: the level stays near what went in, from a little drive to full.
    const a = measure(run(env, fxOf(defs, 'distortion', { mode, drive: 0.1, gen: 2 }), music).out, FADED);
    const b = measure(run(env, fxOf(defs, 'distortion', { mode, drive: 1, gen: 2 }), music).out, FADED);
    const inRms = measure(music, FADED).rms;
    const ratio = (/** @type {number} */ r) => (20 * Math.log10(r / inRms)).toFixed(1);
    record(G, 'Distortion 2 ' + names[mode] + ': no DC at full bias, finite, and Auto gain keeps the level near what came in (drive 10% and 100%)',
      biased.out[0].every(Number.isFinite) && dc < 2e-3 && a.finite && b.finite && Math.abs(20 * Math.log10(a.rms / inRms)) < 7 && Math.abs(20 * Math.log10(b.rms / inRms)) < 9 && b.peak < 2,
      'DC ' + dc.toExponential(1) + ', level ' + ratio(a.rms) + ' / ' + ratio(b.rms) + ' dB, peak ' + b.peak.toFixed(2));
  }
  // The default distortion on a sound peaking at -6 dB does not clip.
  const def = measure(run(env, fxOf(defs, 'distortion', {}), music).out, FADED);
  record(G, 'A new distortion is version 2 and does not go past full scale at its defaults (input peaking at -6 dB)',
    defaultParams(defs.effects.types.distortion.params).gen === 2 && def.peak < 1, 'peak ' + def.peak.toFixed(3));

  // ---- every effect type: level, DC, clicks on knob jumps, silence ----
  const loud = signal(RATE * 2, 0.9);
  for (const type of Object.keys(defs.effects.types)) {
    const td = defs.effects.types[type];
    const base = fxOf(defs, type);
    const r = run(env, base, music);
    const m = measure(r.out, FADED);
    const dc = Math.abs(mean(r.out, RATE, RATE * 2));
    costs[type] = r.ms / 2;
    // Knob jumps: each number knob from lowest to highest at 0.75 s and back at 1.25 s.
    const clicks = [];
    for (const p of td.params) {
      if (p.kind !== 'number' || p.hide) continue;
      const lo = Object.assign({}, base.params, { [p.id]: p.min });
      const hi = Object.assign({}, base.params, { [p.id]: p.max });
      const jump = run(env, Object.assign({}, base, { params: lo }), music, (at, chain) => {
        if (at === RATE * 0.75) chain.setParams('x', hi, '');
        if (at === RATE * 1.25) chain.setParams('x', lo, '');
      });
      const steadyLo = run(env, Object.assign({}, base, { params: lo }), music);
      const steadyHi = run(env, Object.assign({}, base, { params: hi }), music);
      const win = RATE * 0.06;
      let worst = 0;
      for (const t of [RATE * 0.75, RATE * 1.25]) {
        const near = maxStep(jump.out, t - 64, t + win);
        const calm = Math.max(maxStep(steadyLo.out, t - 64, t + win), maxStep(steadyHi.out, t - 64, t + win));
        worst = Math.max(worst, near / Math.max(1e-6, calm));
      }
      if (worst > 1.5) clicks.push(p.id + ' ×' + worst.toFixed(2));
    }
    // A loud sound, then silence: in the end exactly 0.
    const ls = [new Float32Array(RATE * 6), new Float32Array(RATE * 6)];
    ls[0].set(loud[0]); ls[1].set(loud[1]);
    const tail = run(env, base, ls);
    let tailMax = 0;
    for (const ch of tail.out) for (let i = ch.length - RATE / 2; i < ch.length; i++) tailMax = Math.max(tailMax, Math.abs(ch[i]));
    // A delay or reverb rings on (its tail falls away; the chain sleeps once it is under
    // engine.fx.quiet): it only has to be far down 5.5 s after the sound stopped.
    const rings = type === 'delay' || type === 'reverb';
    record(G, td.name + ' (version ' + (base.params.gen || 1) + '): sane level, no DC, no click when a knob jumps, ' + (rings ? 'its tail far down after 5.5 s' : 'silent in the end'),
      m.finite && m.peak < 1.6 && dc < 2e-3 && clicks.length === 0 && (rings ? tailMax < 1e-4 : tailMax === 0),
      'peak ' + m.peak.toFixed(3) + ', DC ' + dc.toExponential(1) + (clicks.length ? ', CLICKS ' + clicks.join(' ') : ', no clicks') + ', tail ' + tailMax.toExponential(1) + ', ' + costs[type].toFixed(1) + ' ms/s');
    await new Promise((res) => setTimeout(res, 0));
  }
  return costs;
}
