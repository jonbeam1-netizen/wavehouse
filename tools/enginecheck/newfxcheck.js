// Checks for the effects of item 62 (chorus, flanger, phaser, bit crusher, tape, limiter, soft
// clipper) and the master safety limiter's switch and ceiling. Silent: the effects run on test
// signals in memory through the real EffectChain and MasterStage, in small blocks as the sound
// thread does it, and the real engine renders a short song into memory for the end-to-end part.
//   - each effect is heard (not silent, not the same as what came in) and is bit for bit the
//     sound that came in at a mix of 0,
//   - every knob at its lowest and highest (one at a time, and all together) gives finite sound
//     inside a bound per effect,
//   - the limiter never passes its ceiling, the soft clipper never passes full scale (output 0 dB,
//     mix 100%), and both report their gain reduction,
//   - after a loud sound and then silence, every effect gives exactly 0 (no tiny numbers left
//     ringing in a feedback path: those can make a PC's sound thread slow),
//   - what each costs (time per second of sound, on this PC),
//   - the master: left alone it is the master of every older song exactly; off it leaves the mix as
//     it is; a lower ceiling holds the mix under it; switching it on and off does not click; the
//     song edits (mixSet limiter / ceiling) leave a song that never touched them unchanged, and
//     the real engine follows them.
// renderFxDemos(engine, data) makes a short WAV per effect for the ear (tools: run by hand).

import { createSong, createTrack, createEffect, DRUM_BASE_PITCH } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { cleanSong } from '../../song/validate.js';
import { hashSong } from '../../song/hash.js';
import { EffectChain } from '../../engine/dsp/fx/chain.js';
import { MasterStage } from '../../engine/dsp/mixer.js';
import { SynthShared } from '../../engine/dsp/synthTrack.js';
import { encodeWav } from '../../engine/wav.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {(group: string, name: string, pass: boolean, detail: string) => void} Record */

const G = 'Effects of item 62';
export const RATE = 48000;
/** The new effect types. */
export const NEW_TYPES = ['chorus', 'flanger', 'phaser', 'crusher', 'tape', 'limiter', 'clipper'];

/** Where to start measuring: after the chain has faded a newly added effect in (data fadeMs is
 *  20 ms; the dry sound passes while it fades in, so nothing clicks). */
export const FADED = RATE / 20;

/**
 * The loudest an effect may get, as a multiple of the loudest sample that went in (every knob at
 * an edge). The limiter and the clipper have their own, stricter checks below.
 */
const BOUND = { chorus: 1.5, flanger: 5, phaser: 6, crusher: 1.6, tape: 2, limiter: 1, clipper: 1 };

/**
 * A test signal: drums (noise bursts), a saw bass and a chord of triangles; a counting noise maker,
 * so it is the same on every PC. Its loudest sample is about `level`.
 * @param {number} frames
 * @param {number} level
 * @returns {Float32Array[]}
 */
export function signal(frames, level) {
  const L = new Float32Array(frames), R = new Float32Array(frames);
  let seed = 4321;
  const noise = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x40000000 - 1; };
  const tri = (/** @type {number} */ ph) => (ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph);
  let b = 0, k1 = 0, k2 = 0.3, drum = 0, bassEnv = 0;
  for (let i = 0; i < frames; i++) {
    if (i % (RATE / 4) === 0) drum = (i % (RATE / 2) === 0) ? 1 : 0.5;
    if (i % (RATE / 2) === 0) bassEnv = 1;
    b += 55 / RATE; if (b >= 1) b -= 1;
    k1 += 330 / RATE; if (k1 >= 1) k1 -= 1;
    k2 += 440 / RATE; if (k2 >= 1) k2 -= 1;
    const n = noise() * drum;
    drum *= 0.9992;
    bassEnv *= 0.99995;
    const bass = (2 * b - 1) * bassEnv;
    L[i] = level * (0.45 * n + 0.35 * bass + 0.1 * tri(k1) + 0.1 * tri(k2));
    R[i] = level * (0.45 * n + 0.3 * bass + 0.15 * tri(k1) + 0.1 * tri(k2));
  }
  return [L, R];
}

/**
 * @param {any} numbers
 * @returns {import('../../engine/dsp/fx/common.js').FxEnv}
 */
export function envOf(numbers) {
  const shared = new SynthShared(RATE, numbers, 1);
  return { sampleRate: RATE, block: numbers.modBlock, fx: numbers.fx, filterContext: shared.filterContext };
}

/**
 * Runs one effect (as a mixer slot at full mix) over a stereo signal in small blocks.
 * @param {any} env
 * @param {any} fx                  a song effect
 * @param {Float32Array[]} input
 * @param {(at: number, chain: EffectChain) => void} [each]   called before each block
 * @returns {{out: Float32Array[], chain: EffectChain, ms: number}}
 */
export function run(env, fx, input, each) {
  const chain = new EffectChain(env);
  chain.load([Object.assign({ mix: 1 }, fx)]);
  const frames = input[0].length;
  const block = env.block;
  const bl = new Float32Array(block), br = new Float32Array(block);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  const ctx = { bpm: 120, beatStep: 0, stepsPerSample: 8 / RATE, levelOf: () => 0 };
  const t0 = performance.now();
  for (let at = 0; at < frames; at += block) {
    const n = Math.min(block, frames - at);
    if (each) each(at, chain);
    for (let i = 0; i < n; i++) { bl[i] = input[0][at + i]; br[i] = input[1][at + i]; }
    chain.process(bl, br, n, ctx);
    for (let i = 0; i < n; i++) { out[0][at + i] = bl[i]; out[1][at + i] = br[i]; }
  }
  return { out, chain, ms: performance.now() - t0 };
}

/**
 * @param {Float32Array[]} x
 * @param {number} [from]  first sample
 * @returns {{peak: number, finite: boolean, rms: number}}
 */
export function measure(x, from) {
  let peak = 0, finite = true, sum = 0, count = 0;
  for (const ch of x) {
    for (let i = from || 0; i < ch.length; i++) {
      const v = ch[i];
      if (!Number.isFinite(v)) { finite = false; continue; }
      const a = Math.abs(v);
      if (a > peak) peak = a;
      sum += v * v;
      count++;
    }
  }
  return { peak, finite, rms: Math.sqrt(sum / Math.max(1, count)) };
}

/**
 * @param {Float32Array[]} a
 * @param {Float32Array[]} b
 * @param {number} [from]
 * @returns {number}
 */
export function maxDiff(a, b, from) {
  let m = 0;
  for (let ch = 0; ch < 2; ch++) for (let i = from || 0; i < a[ch].length; i++) m = Math.max(m, Math.abs(a[ch][i] - b[ch][i]));
  return m;
}

/**
 * The biggest jump from one sample to the next.
 * @param {Float32Array[]} x
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
export function maxStep(x, from, to) {
  let m = 0;
  for (const ch of x) for (let i = from + 1; i < to; i++) m = Math.max(m, Math.abs(ch[i] - ch[i - 1]));
  return m;
}

/**
 * An effect of a type with some params changed.
 * @param {Defs} defs
 * @param {string} type
 * @param {Object<string, number>} [params]
 * @returns {any}
 */
export function fxOf(defs, type, params) {
  const fx = createEffect(defs, type, 'n-' + type);
  if (!fx) throw new Error('no effect type ' + type);
  Object.assign(fx.params, params || {});
  return fx;
}

/**
 * The settings to try for a type: each number knob at its lowest and its highest, then all of them
 * at their lowest and all at their highest (choices and switches at their first and last).
 * @param {Defs} defs
 * @param {string} type
 * @returns {{name: string, params: Object<string, number>}[]}
 */
export function edges(defs, type) {
  const t = defs.effects.types[type];
  /** @type {{name: string, params: Object<string, number>}[]} */
  const list = [];
  const lo = {}, hi = {};
  for (const d of t.params) {
    /** @type {any} */ (lo)[d.id] = d.min;
    /** @type {any} */ (hi)[d.id] = d.max;
    if (d.id === 'mix') continue;
    list.push({ name: d.id + ' lowest', params: { [d.id]: d.min } });
    list.push({ name: d.id + ' highest', params: { [d.id]: d.max } });
  }
  list.push({ name: 'all lowest (mix 0)', params: lo });
  list.push({ name: 'all highest', params: hi });
  return list;
}

/**
 * @param {Engine} engine
 * @param {{defs: Defs, tuning: any}} data
 * @param {Record} record
 * @returns {Promise<Object<string, number>>}  what each effect costs: percent of one second's time per second of sound
 */
export async function checkNewEffects(engine, data, record) {
  const defs = data.defs;
  const numbers = data.tuning.engine;
  const env = envOf(numbers);
  const frames = RATE * 2;
  const quiet = signal(frames, 0.5);
  const loud = signal(frames, 1);
  const inPeak = measure(loud).peak;
  /** @type {Object<string, number>} */
  const costs = {};

  record(G, 'Every new type is in the data with a hint on every knob',
    NEW_TYPES.every((t) => defs.effects.types[t] && defs.effects.types[t].params.every((d) => typeof d.hint === 'string' && d.hint.length > 5) && defs.effects.types[t].byId.mix),
    NEW_TYPES.map((t) => (defs.effects.types[t] ? t + ' ' + defs.effects.types[t].params.length : t + ' MISSING')).join(', '));

  for (const type of NEW_TYPES) {
    // Heard: with its own defaults it changes the sound, and it is not silent.
    const r = run(env, fxOf(defs, type, type === 'limiter' || type === 'clipper' ? { gain: 9 } : {}), quiet);
    const m = measure(r.out, RATE / 10);
    const inM = measure(quiet, RATE / 10);
    const changed = maxDiff(r.out, quiet, RATE / 10);
    record(G, type + ': heard with its own settings (not silent, not the same as the sound that went in)', m.finite && m.rms > inM.rms * 0.2 && changed > 1e-3,
      'rms ' + m.rms.toFixed(3) + ' (in ' + inM.rms.toFixed(3) + '), biggest change ' + changed.toFixed(3));
    costs[type] = (r.ms / (frames / RATE)) / 10;

    // A mix of 0: exactly what came in, every sample (also while the chain fades it in).
    const z = run(env, fxOf(defs, type, { mix: 0 }), quiet);
    const dz = maxDiff(z.out, quiet);
    record(G, type + ': its mix at 0 is the sound that came in, bit for bit', dz === 0, 'biggest difference ' + dz);

    // Every knob at an edge: finite, and within the bound.
    let worst = 0, worstName = '', allFinite = true;
    for (const e of edges(defs, type)) {
      const q = run(env, fxOf(defs, type, e.params), loud);
      const mq = measure(q.out, FADED);
      if (!mq.finite) { allFinite = false; worstName = e.name + ' NOT FINITE'; }
      const ratio = mq.peak / inPeak;
      if (ratio > worst) { worst = ratio; if (allFinite) worstName = e.name; }
    }
    const bound = /** @type {any} */ (BOUND)[type];
    // The limiter and the clipper make a sound louder on purpose: theirs is full scale itself.
    const abs = type === 'limiter' || type === 'clipper';
    record(G, type + ': every knob at its edges gives finite sound ' + (abs ? 'never past full scale' : 'no louder than ' + bound + ' times what came in'),
      allFinite && (abs ? worst * inPeak <= 1 : worst <= bound),
      'loudest ' + (abs ? (worst * inPeak).toFixed(4) : worst.toFixed(3) + ' times') + ', at ' + worstName);

    // Silence after a loud sound: exactly 0 in the end (nothing left ringing as tiny numbers).
    const tailIn = [new Float32Array(RATE * 6), new Float32Array(RATE * 6)];
    tailIn[0].set(loud[0].subarray(0, RATE)); tailIn[1].set(loud[1].subarray(0, RATE));
    const hot = type === 'flanger' || type === 'phaser' ? { feedback: 0.95 } : type === 'tape' ? { wow: 1, flutter: 1, drive: 1 } : {};
    const tr = run(env, fxOf(defs, type, hot), tailIn);
    const last = measure([tr.out[0].subarray(RATE * 5), tr.out[1].subarray(RATE * 5)]);
    record(G, type + ': after a loud second and 4 s of silence it gives exactly 0', last.peak === 0, 'loudest in the last second ' + last.peak);
  }

  // ---- the limiter: never past its ceiling
  {
    let over = 0, detail = '', lowestSeen = 1;
    // A signal with single-sample spikes on top, too.
    const spiky = signal(frames, 1);
    for (let i = 1000; i < frames; i += 7919) { spiky[0][i] = 1.9; spiky[1][i + 1] = -1.7; }
    for (const ceiling of [-24, -12, -6, -0.3, 0]) {
      for (const gain of [0, 12, 24]) {
        for (const release of [1, 80, 1000]) {
          const q = run(env, fxOf(defs, 'limiter', { ceiling, gain, release }), spiky);
          const c = Math.pow(10, ceiling / 20);
          const p = measure(q.out, FADED).peak;
          const proc = /** @type {any} */ (q.chain.slots[0].proc);
          lowestSeen = Math.min(lowestSeen, proc.lowest);
          if (p / c - 1 > over) { over = p / c - 1; detail = 'ceiling ' + ceiling + ', input +' + gain + ', release ' + release; }
        }
      }
    }
    record(G, 'limiter: the loudest sample never passes the ceiling (5 ceilings x 3 inputs x 3 releases, with single-sample spikes)', over <= 1e-6,
      over > 0 ? 'over by ' + (over * 100).toFixed(5) + '% at ' + detail : 'never over; it reported turning down to ' + (20 * Math.log10(lowestSeen)).toFixed(1) + ' dB');
    record(G, 'limiter: reports how far it turns down (for its meter)', lowestSeen < 0.5, 'smallest gain ' + lowestSeen.toFixed(3));
    // A ceiling turned down while it plays: never over the higher of the two.
    const jump = run(env, fxOf(defs, 'limiter', { ceiling: -1, gain: 12 }), loud, (at, chain) => {
      if (at === RATE / 2) chain.load([Object.assign({ mix: 1 }, fxOf(defs, 'limiter', { ceiling: -9, gain: 12 }))]);
    });
    const pj = measure(jump.out, FADED).peak;
    const pAfter = measure([jump.out[0].subarray(RATE), jump.out[1].subarray(RATE)]).peak;
    record(G, 'limiter: a ceiling turned down while it plays glides there and never passes either ceiling', pj <= Math.pow(10, -1 / 20) * (1 + 1e-6) && pAfter <= Math.pow(10, -9 / 20) * (1 + 1e-6),
      'loudest ' + pj.toFixed(4) + ', after 1 s ' + pAfter.toFixed(4));
  }

  // ---- the soft clipper: never past full scale at output 0 dB and mix 100%
  {
    let over = 0, detail = '', lowestSeen = 1;
    const hot = signal(frames, 1);
    for (let i = 500; i < frames; i += 5003) { hot[0][i] = 1.9; hot[1][i] = -1.9; }
    for (const hq of [0, 1]) {
      for (const soft of [0, 0.25, 0.5, 1]) {
        for (const gain of [0, 6, 12, 24]) {
          const q = run(env, fxOf(defs, 'clipper', { hq, soft, gain }), hot);
          const p = measure(q.out, FADED).peak;
          lowestSeen = Math.min(lowestSeen, /** @type {any} */ (q.chain.slots[0].proc).lowest);
          if (p - 1 > over) { over = p - 1; detail = 'oversample ' + hq + ', softness ' + soft + ', input +' + gain; }
        }
      }
    }
    record(G, 'soft clipper: never past full scale with output at 0 dB (2 rates x 4 softnesses x 4 inputs)', over <= 0, over > 0 ? 'over by ' + over.toExponential(2) + ' at ' + detail : 'never over');
    record(G, 'soft clipper: reports how much it shaves off (for its meter)', lowestSeen < 0.5, 'smallest gain ' + lowestSeen.toFixed(3));
    // Below its knee it leaves the sound alone (plain rate: exactly).
    const low = signal(frames, 0.2);
    const pass = run(env, fxOf(defs, 'clipper', { hq: 0, soft: 0.5 }), low);
    const dPass = maxDiff(pass.out, low, 0);
    record(G, 'soft clipper: a quiet sound under its knee passes as it is', dPass < 1e-6, 'biggest difference ' + dPass.toExponential(2));
    // Switching twice-the-rate on and off while it clips does not click.
    const steady = run(env, fxOf(defs, 'clipper', { hq: 1, gain: 6 }), quiet);
    const flip = run(env, fxOf(defs, 'clipper', { hq: 1, gain: 6 }), quiet, (at, chain) => {
      if (at === RATE / 2) chain.load([Object.assign({ mix: 1 }, fxOf(defs, 'clipper', { hq: 0, gain: 6 }))]);
      if (at === RATE) chain.load([Object.assign({ mix: 1 }, fxOf(defs, 'clipper', { hq: 1, gain: 6 }))]);
    });
    const s0 = maxStep(steady.out, RATE / 10, frames), s1 = maxStep(flip.out, RATE / 10, frames);
    record(G, 'soft clipper: switching oversampling on and off while it plays does not click', s1 <= s0 * 1.5 + 0.002, 'biggest step ' + s1.toFixed(4) + ' vs steady ' + s0.toFixed(4));
  }

  // ---- the master's safety limiter
  {
    const block = env.block;
    /**
     * Runs a stereo signal through a MasterStage.
     * @param {(m: MasterStage) => void} setup
     * @param {Float32Array[]} input
     * @param {(at: number, m: MasterStage) => void} [each]
     * @returns {Float32Array[]}
     */
    const master = (setup, input, each) => {
      const m = new MasterStage(env, numbers.trackFadeMs, numbers.limiter);
      m.set(1, []);
      m.volume = m.goal;
      setup(m);
      m.limitOn = m.limitGoal; m.threshold = m.goalThreshold; m.ceiling = m.goalCeiling;
      const n0 = input[0].length;
      const out = [new Float32Array(n0), new Float32Array(n0)];
      const bl = new Float32Array(block), br = new Float32Array(block);
      const ctx = { bpm: 120, beatStep: 0, stepsPerSample: 8 / RATE, levelOf: () => 0 };
      for (let at = 0; at < n0; at += block) {
        const n = Math.min(block, n0 - at);
        if (each) each(at, m);
        for (let i = 0; i < n; i++) { bl[i] = input[0][at + i]; br[i] = input[1][at + i]; }
        m.process(bl, br, 0, n, ctx);
        for (let i = 0; i < n; i++) { out[0][at + i] = bl[i]; out[1][at + i] = br[i]; }
      }
      return out;
    };
    const hot = signal(frames, 1.6);
    const plain = master(() => {}, hot);
    const left = master((m) => m.setLimiter(undefined, undefined), hot);
    const leftOn = master((m) => m.setLimiter(true, undefined), hot);
    record(G, 'master: a song that never touched the limiter gets exactly the limiter it had', maxDiff(plain, left) === 0 && maxDiff(plain, leftOn) === 0, 'differences ' + maxDiff(plain, left) + ', ' + maxDiff(plain, leftOn));
    const pPlain = measure(plain).peak;
    record(G, 'master: on, it holds the mix under its ceiling as before', pPlain <= numbers.limiter.ceiling, 'loudest ' + pPlain.toFixed(4));
    const off = master((m) => m.setLimiter(false, undefined), hot);
    const dOff = maxDiff(off, hot);
    record(G, 'master: off, it leaves the mix as it is', dOff < 1e-6, 'biggest difference ' + dOff.toExponential(2) + ', loudest ' + measure(off).peak.toFixed(3));
    const low = master((m) => m.setLimiter(true, -6), hot);
    const pLow = measure(low).peak;
    record(G, 'master: a ceiling of -6 dB holds the mix under -6 dB', pLow <= Math.pow(10, -6 / 20) + 1e-6, 'loudest ' + pLow.toFixed(4) + ' (' + (20 * Math.log10(pLow)).toFixed(2) + ' dB)');
    // Switching it off and on again while a loud mix plays does not click.
    const mid = signal(frames, 1.3);
    const still = master(() => {}, mid);
    const flip = master(() => {}, mid, (at, m) => {
      if (at === Math.floor(RATE / 2 / block) * block) m.setLimiter(false, undefined);
      if (at === Math.floor(RATE / block) * block) m.setLimiter(true, undefined);
      if (at === Math.floor(1.5 * RATE / block) * block) m.setLimiter(true, -6);
    });
    // The steps of the sound itself, unlimited, are the yardstick (the limiter off lets them through).
    const sIn = maxStep(mid, RATE / 10, frames) * 1.0;
    const sFlip = maxStep(flip, RATE / 10, frames);
    record(G, 'master: switching the limiter off, on, and lowering its ceiling while it plays does not click', sFlip <= Math.max(sIn, maxStep(still, RATE / 10, frames)) * 1.2 + 0.002,
      'biggest step ' + sFlip.toFixed(4) + ' vs the sound itself ' + sIn.toFixed(4));

    // The song edits: untouched songs keep their shape; the default value takes the field away again.
    const song = createSong(defs);
    const before = hashSong(song);
    const back1 = applyEdit(song, { op: 'mixSet', mixer: 0, key: 'limiter', value: false }, defs);
    const back2 = applyEdit(song, { op: 'mixSet', mixer: 0, key: 'ceiling', value: -3 }, defs);
    const set = /** @type {any} */ (song.mixer[0]).limiter === false && /** @type {any} */ (song.mixer[0]).ceiling === -3;
    const refused = applyEdit(song, { op: 'mixSet', mixer: 1, key: 'limiter', value: false }, defs) === null
      && applyEdit(song, { op: 'mixSet', mixer: 0, key: 'ceiling', value: 'loud' }, defs) === null;
    const reopened = cleanSong(JSON.parse(JSON.stringify(song)), defs);
    const kept = !!reopened && /** @type {any} */ (reopened.mixer[0]).limiter === false && /** @type {any} */ (reopened.mixer[0]).ceiling === -3;
    if (back2) applyEdit(song, back2, defs);
    if (back1) applyEdit(song, back1, defs);
    const after = hashSong(song);
    const fresh = cleanSong(JSON.parse(JSON.stringify(createSong(defs))), defs);
    record(G, 'master: the switch and ceiling edits work, survive saving, and undo back to the very same song',
      set && refused && kept && before === after && !('limiter' in song.mixer[0]) && !('ceiling' in song.mixer[0]) && !!fresh && hashSong(fresh) === before,
      'set ' + set + ', refused bad ones ' + refused + ', kept on reopening ' + kept + ', hash before ' + before + ' after undo ' + after);

    // The real engine follows them: a loud chord with the limiter off goes past full scale.
    const loudSong = createSong(defs);
    const track = createTrack(defs, 'synth', 't1', 't1', 0);
    Object.assign(track.params, { 'osc1.pos': 0, 'osc1.random': 0, 'env1.release': 60 });
    track.volume = 1.5;
    applyEdit(loudSong, { op: 'trackAdd', track, index: 0 }, defs);
    loudSong.mixer[0].volume = 1.5;
    const chordEv = [];
    for (const p of [48, 52, 55, 60, 64, 67]) {
      chordEv.push({ time: 0, type: 'noteOn', trackId: 't1', pitch: p, vel: 1 });
      chordEv.push({ time: 0.8, type: 'noteOff', trackId: 't1', pitch: p });
    }
    const on = await engine.renderOffline(defs, loudSong, /** @type {any} */ (chordEv), 1);
    const offSong = JSON.parse(JSON.stringify(loudSong));
    offSong.mixer[0].limiter = false;
    const offR = await engine.renderOffline(defs, offSong, /** @type {any} */ (chordEv), 1);
    const ceilSong = JSON.parse(JSON.stringify(loudSong));
    ceilSong.mixer[0].ceiling = -6;
    const ceilR = await engine.renderOffline(defs, ceilSong, /** @type {any} */ (chordEv), 1);
    const pk = (/** @type {AudioBuffer} */ b) => measure([b.getChannelData(0), b.getChannelData(1)]).peak;
    record(G, 'master in the real engine: on holds it under the ceiling, off lets it through, -6 dB holds it under -6 dB',
      pk(on) <= numbers.limiter.ceiling + 1e-6 && pk(offR) > 1 && pk(ceilR) <= Math.pow(10, -6 / 20) + 1e-6,
      'on ' + pk(on).toFixed(3) + ', off ' + pk(offR).toFixed(3) + ', -6 dB ' + pk(ceilR).toFixed(3));
  }

  // ---- what they cost
  {
    const total = Object.values(costs).reduce((a, b) => a + b, 0);
    const worst = Math.max(...Object.values(costs));
    record(G, 'What each costs (percent of the sound thread for one instance, on this PC): each under 3%', worst < 3,
      Object.entries(costs).map(([k, v]) => k + ' ' + v.toFixed(2) + '%').join(', ') + '; all seven ' + total.toFixed(2) + '%');
  }

  // ---- in the real engine, as a mixer slot on the master: heard, finite, and silent after
  for (const type of NEW_TYPES) {
    const { song, events } = demoSong(defs, type, 2);
    const b = await engine.renderOffline(defs, song, events, 5);
    const m = measure([b.getChannelData(0), b.getChannelData(1)]);
    const end = measure([b.getChannelData(0).subarray(Math.round(4.8 * RATE)), b.getChannelData(1).subarray(Math.round(4.8 * RATE))]);
    record(G, type + ' in a master slot of a real song: finite, heard, quiet at the end', m.finite && m.rms > 0.005 && m.peak < 1 && end.peak < 1e-3,
      'rms ' + m.rms.toFixed(3) + ', peak ' + m.peak.toFixed(3) + ', end ' + end.peak.toExponential(1));
  }
  return costs;
}

/** Settings for the demos: a setting that shows what each effect does. */
const DEMO = {
  chorus: { mix: 0.5, depth: 0.7 },
  flanger: { feedback: 0.6, depth: 0.8, rate: 0.25 },
  phaser: { feedback: 0.5, rate: 0.3, stages: 3 },
  crusher: { bits: 6, rate: 6000 },
  tape: { drive: 0.7, wow: 0.6, flutter: 0.5, tone: 7000 },
  limiter: { gain: 12, ceiling: -0.3 },
  clipper: { gain: 10, soft: 0.5 },
};

/**
 * A short song: a drum loop and a bass and chord synth, with one effect of a type in master slot 1,
 * switched on halfway (so the first half is dry). Bars of 2 s at 120 bpm.
 * @param {Defs} defs
 * @param {string} type
 * @param {number} bars
 * @returns {{song: any, events: any[]}}
 */
function demoSong(defs, type, bars) {
  const song = createSong(defs);
  const drums = createTrack(defs, 'drums', 'd1', 'Drums', 0);
  applyEdit(song, { op: 'trackAdd', track: drums, index: 0 }, defs);
  const synth = createTrack(defs, 'synth', 's1', 'Synth', 1);
  Object.assign(synth.params, { 'env1.decay': 300, 'env1.sustain': 0.4, 'env1.release': 120 });
  synth.volume = 0.5;
  applyEdit(song, { op: 'trackAdd', track: synth, index: 1 }, defs);
  const fx = Object.assign({ mix: 1 }, fxOf(defs, type, /** @type {any} */ (DEMO)[type]));
  fx.on = bars <= 2;
  song.mixer[0].slots[0] = fx;
  const pad = (/** @type {string} */ id) => DRUM_BASE_PITCH + defs.drums.pads.findIndex((p) => p.id === id);
  /** @type {any[]} */
  const events = [];
  const step = 0.125;
  const bass = [36, 36, 43, 41];
  for (let bar = 0; bar < bars; bar++) {
    for (let s = 0; s < 16; s++) {
      const t = bar * 2 + s * step;
      const hits = [];
      if (s % 4 === 0) hits.push('kick');
      if (s === 10) hits.push('kick');
      if (s === 4 || s === 12) hits.push('snare');
      if (s % 2 === 0) hits.push('hatClosed');
      if (s === 14) hits.push('hatOpen');
      for (const h of hits) {
        events.push({ time: t, type: 'noteOn', trackId: 'd1', pitch: pad(h), vel: h === 'hatClosed' ? 0.6 : 0.95 });
        events.push({ time: t + 0.05, type: 'noteOff', trackId: 'd1', pitch: pad(h) });
      }
      if (s % 4 === 0) {
        const root = bass[(bar * 4 + s / 4) % 4];
        events.push({ time: t, type: 'noteOn', trackId: 's1', pitch: root, vel: 0.9 });
        events.push({ time: t + 0.4, type: 'noteOff', trackId: 's1', pitch: root });
      }
      if (s === 0 || s === 8) {
        for (const p of [60, 63, 67]) {
          events.push({ time: t, type: 'noteOn', trackId: 's1', pitch: p, vel: 0.6 });
          events.push({ time: t + 0.9, type: 'noteOff', trackId: 's1', pitch: p });
        }
      }
    }
  }
  if (bars > 2) {
    const fxId = fx.id;
    events.push({ time: bars, type: 'edit', edit: { op: 'mixFxSet', fxId, key: 'on', value: true } });
  }
  return { song, events };
}

/**
 * A short WAV per new effect for the ear: 4 bars of a drum loop and a synth, dry for 2 bars, then
 * with the effect on the master (switched on by an edit, as a player would).
 * @param {Engine} engine
 * @param {{defs: Defs}} data
 * @returns {Promise<Object<string, string>>}  base64 WAV (16 bit) by type
 */
export async function renderFxDemos(engine, data) {
  const defs = data.defs;
  /** @type {Object<string, string>} */
  const out = {};
  for (const type of NEW_TYPES) {
    const { song, events } = demoSong(defs, type, 4);
    const b = await engine.renderOffline(defs, song, events, 8.5);
    const wav = new Uint8Array(encodeWav([b.getChannelData(0), b.getChannelData(1)], b.sampleRate, 16));
    let s = '';
    for (let i = 0; i < wav.length; i += 0x8000) s += String.fromCharCode.apply(null, /** @type {any} */ (wav.subarray(i, i + 0x8000)));
    out[type] = btoa(s);
  }
  return out;
}
