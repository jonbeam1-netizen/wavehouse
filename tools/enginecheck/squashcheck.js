// Checks for Band Squash (item 71), the three-band upward and downward compressor. Silent: test
// signals run in memory through the real EffectChain in small blocks as the sound thread does it,
// and the real engine renders short songs into memory for the end-to-end part.
//   - it is in the data with a hint on every knob, and it is heard with its own settings,
//   - a depth of 0 is the sound that came in, bit for bit (whatever the other knobs say),
//   - with all its processing off the three bands add up flat: the level of an impulse's answer is
//     the same at every pitch (only the phase turns round the splits), at several splits; and a
//     band's own gain moves only its own band,
//   - upward lifts a quiet band, downward turns a loud band down (as its meter reports),
//   - very quiet sound (below the gate, about -70 dB) and silence are never lifted,
//   - every knob at its lowest and highest gives finite sound,
//   - after a loud sound and then silence it gives exactly 0, and nothing tiny is left in its memory,
//   - turning depth to 0 and back while it plays does not click,
//   - what one costs,
//   - a song with it survives saving unchanged (a new type is only a new allowed value),
//   - in a master slot of a real song: finite, heard, quiet at the end.
// renderSquashDemos(engine, data) makes WAVs for the ear (a drum loop and a synth, dry, 40%, 100%).

import { createSong, createTrack, DRUM_BASE_PITCH, FORMAT } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { cleanSong } from '../../song/validate.js';
import { hashSong } from '../../song/hash.js';
import { encodeWav } from '../../engine/wav.js';
import { RATE, FADED, signal, envOf, run, measure, maxDiff, maxStep, fxOf, edges } from './newfxcheck.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {(group: string, name: string, pass: boolean, detail: string) => void} Record */

const G = 'Band Squash (item 71)';
const TYPE = 'squash';
/** The song format Band Squash was added in: it must not change it. */
const FORMAT_BEFORE = 22; // 22 since item 149 (16 pads, regrouped); 21 since item 145 (the new kits, the Acoustic Kit gone); 20 since item 96 (blocks on a part of a step); 19 since item 134 (envelope and LFO settings); 18 since item 126 (a pattern length set by hand); 17 since item 118 (effect sound versions); 16 since items 108 and 110; 15 since FL block mute and lane names; 14 since batch 4 (lane mute); 13 since batch 5b (the drawn curves; 12 since item 78, 11 since item 69, the arp); Band Squash itself adds no format

/** Its processing all off: no lift, no cut, no gains; depth 100% (so only the bands are heard). */
const FLAT = { mix: 1, up: 0, down: 0, input: 0, output: 0, lowGain: 0, midGain: 0, highGain: 0 };

/**
 * The size of each frequency of a real signal (a plain radix-2 FFT).
 * @param {Float64Array} x  length a power of 2
 * @returns {Float64Array}  sizes of bins 0..N/2
 */
function spectrum(x) {
  const n = x.length;
  const re = Float64Array.from(x), im = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
  const out = new Float64Array(n / 2 + 1);
  for (let k = 0; k <= n / 2; k++) out[k] = Math.hypot(re[k], im[k]);
  return out;
}

/**
 * The answer of an effect setting to an impulse (left channel), long enough to ring out.
 * @param {any} env
 * @param {any} fx
 * @param {number} size  a power of 2
 * @returns {Float64Array}
 */
function impulse(env, fx, size) {
  // The chain fades a new effect in first: the impulse comes after that.
  const lead = FADED * 2;
  const L = new Float32Array(lead + size), R = new Float32Array(lead + size);
  L[lead] = 1; R[lead] = 1;
  const r = run(env, fx, [L, R]);
  return Float64Array.from(r.out[0].subarray(lead));
}

/**
 * dB of the size of an impulse answer at a pitch (the nearest bin).
 * @param {Float64Array} sp
 * @param {number} hz
 * @returns {number}
 */
function dbAt(sp, hz) {
  const n = (sp.length - 1) * 2;
  return 20 * Math.log10(sp[Math.round((hz * n) / RATE)] + 1e-30);
}

/**
 * Noise at a steady level (a counting noise maker: the same on every PC).
 * @param {number} frames
 * @param {number} level  its loudest sample
 * @returns {Float32Array[]}
 */
function noise(frames, level) {
  const L = new Float32Array(frames), R = new Float32Array(frames);
  let seed = 977;
  for (let i = 0; i < frames; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    L[i] = level * (seed / 0x40000000 - 1);
    R[i] = L[i];
  }
  return [L, R];
}

/**
 * @param {Engine} engine
 * @param {{defs: Defs, tuning: any}} data
 * @param {Record} record
 * @returns {Promise<number>}  what one costs: percent of one second's time per second of sound
 */
export async function checkSquash(engine, data, record) {
  const defs = data.defs;
  const numbers = data.tuning.engine;
  const env = envOf(numbers);
  const frames = RATE * 2;
  const quiet = signal(frames, 0.5);
  const loud = signal(frames, 1);
  const t = defs.effects.types[TYPE];

  record(G, 'It is in the data, its Depth is its mix, and every knob has a hint',
    !!t && !!t.byId.mix && t.byId.mix.name === 'Depth' && t.params.every((d) => typeof d.hint === 'string' && d.hint.length > 5),
    t ? t.name + ', ' + t.params.length + ' knobs: ' + t.params.map((d) => d.id).join(' ') : 'MISSING');
  if (!t) return 0;

  // ---- heard
  const r = run(env, fxOf(defs, TYPE), quiet);
  const m = measure(r.out, RATE / 10);
  const inM = measure(quiet, RATE / 10);
  const changed = maxDiff(r.out, quiet, RATE / 10);
  record(G, 'Heard with its own settings (depth 40%): changed and not silent', m.finite && m.rms > inM.rms * 0.5 && changed > 1e-2,
    'rms ' + m.rms.toFixed(3) + ' (in ' + inM.rms.toFixed(3) + '), biggest change ' + changed.toFixed(3));
  const cost = (r.ms / (frames / RATE)) / 10;

  // ---- depth 0: bit for bit
  {
    let worst = 0, where = '';
    const tries = [{ mix: 0 }, { mix: 0, input: 24, output: 24, lowGain: 18, time: 0.1 }, { mix: 0, input: -24, up: 1, down: 1, lowCross: 1000, highCross: 1000 }];
    for (const p of tries) {
      for (const sig of [quiet, loud]) {
        const z = run(env, fxOf(defs, TYPE, p), sig);
        const d = maxDiff(z.out, sig);
        if (d > worst) { worst = d; where = JSON.stringify(p); }
      }
    }
    record(G, 'Depth 0 is the sound that came in, bit for bit (whatever the other knobs say)', worst === 0, worst === 0 ? '3 settings x 2 signals, all exact' : 'off by ' + worst + ' at ' + where);
  }

  // ---- the bands add up flat
  {
    const size = 16384;
    let worst = 0, where = '';
    for (const [lo, hi] of [[120, 2800], [40, 16000], [1000, 1000], [300, 1200]]) {
      const sp = spectrum(impulse(env, fxOf(defs, TYPE, Object.assign({ lowCross: lo, highCross: hi }, FLAT)), size));
      // From 20 Hz to 20 kHz.
      const k0 = Math.ceil((20 * size) / RATE), k1 = Math.floor((20000 * size) / RATE);
      for (let k = k0; k <= k1; k++) {
        const db = Math.abs(20 * Math.log10(sp[k]));
        if (db > worst) { worst = db; where = 'splits ' + lo + ' / ' + hi + ' Hz, at ' + Math.round((k * RATE) / size) + ' Hz'; }
      }
    }
    record(G, 'With its processing off the three bands add up flat (impulse answer level, 20 Hz to 20 kHz, 4 pairs of splits)', worst < 0.01,
      'furthest from flat ' + worst.toFixed(5) + ' dB at ' + where);

    // A band's own gain moves its own band only.
    const sp = spectrum(impulse(env, fxOf(defs, TYPE, Object.assign({}, FLAT, { lowGain: -18 })), size));
    const spH = spectrum(impulse(env, fxOf(defs, TYPE, Object.assign({}, FLAT, { highGain: 12 })), size));
    const lowAt50 = dbAt(sp, 25), lowAt5k = dbAt(sp, 5000), hiAt50 = dbAt(spH, 50), hiAt10k = dbAt(spH, 10000);
    record(G, 'The bands are split: low gain -18 dB takes 25 Hz down and leaves 5 kHz; high gain +12 dB lifts 10 kHz and leaves 50 Hz',
      Math.abs(lowAt50 + 18) < 0.5 && Math.abs(lowAt5k) < 0.2 && Math.abs(hiAt10k - 12) < 0.5 && Math.abs(hiAt50) < 0.2,
      'low -18: 25 Hz ' + lowAt50.toFixed(2) + ' dB, 5 kHz ' + lowAt5k.toFixed(2) + ' dB; high +12: 10 kHz ' + hiAt10k.toFixed(2) + ' dB, 50 Hz ' + hiAt50.toFixed(2) + ' dB');
  }

  // ---- upward lifts, downward cuts, the meter reports both
  {
    const proc = (/** @type {any} */ q) => q.chain.slots[0].proc;
    // A tone in each band (60 Hz, 800 Hz, 8 kHz), each at a level.
    const tones = (/** @type {number} */ level) => {
      const L = new Float32Array(frames), R = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        const w = 2 * Math.PI * i / RATE;
        L[i] = level * (Math.sin(60 * w) + Math.sin(800 * w + 1) + Math.sin(8000 * w + 2)) / 3;
        R[i] = L[i];
      }
      return [L, R];
    };
    // Quiet (each tone about -50 dB): every band well under its threshold and over the gate, so it is lifted.
    const qn = tones(0.01);
    const up = run(env, fxOf(defs, TYPE, { mix: 1, down: 0 }), qn);
    const mu = proc(up).readMeter();
    const upOff = run(env, fxOf(defs, TYPE, { mix: 1, down: 0, up: 0 }), qn);
    const gainUp = 20 * Math.log10(measure(up.out, RATE / 2).rms / measure(upOff.out, RATE / 2).rms);
    record(G, 'Upward: quiet tones (about -50 dB, one per band) are lifted in every band, and the meter says so', gainUp > 6 && mu[0] > 3 && mu[2] > 3 && mu[4] > 3,
      'louder by ' + gainUp.toFixed(1) + ' dB; meter lift low ' + mu[0].toFixed(1) + ', mid ' + mu[2].toFixed(1) + ', high ' + mu[4].toFixed(1) + ' dB');
    // Loud (each tone about -2 dB): every band over its threshold, so it is turned down.
    const ln = tones(2.4);
    const dn = run(env, fxOf(defs, TYPE, { mix: 1, up: 0 }), ln);
    const md = proc(dn).readMeter();
    const dnOff = run(env, fxOf(defs, TYPE, { mix: 1, up: 0, down: 0 }), ln);
    const gainDn = 20 * Math.log10(measure(dn.out, RATE / 2).rms / measure(dnOff.out, RATE / 2).rms);
    record(G, 'Downward: loud tones (about -2 dB, one per band) are turned down in every band, and the meter says so', gainDn < -6 && md[1] > 3 && md[3] > 3 && md[5] > 3,
      'quieter by ' + (-gainDn).toFixed(1) + ' dB; meter cut low ' + md[1].toFixed(1) + ', mid ' + md[3].toFixed(1) + ', high ' + md[5].toFixed(1) + ' dB');
    // The meter starts again after it is read.
    const again = proc(dn).readMeter();
    record(G, 'Its meter starts counting again once read', again.every((v) => v === 0), Array.from(again).join(', '));
  }

  // ---- the very quiet and silence are not lifted
  {
    const proc = (/** @type {any} */ q) => q.chain.slots[0].proc;
    // Noise at -80 dB: under the gate, at full depth with the most upward there is.
    const hiss = noise(frames, 1e-4);
    const most = { mix: 1, up: 1, lowAmount: 1, midAmount: 1, highAmount: 1, lowThresh: 0, midThresh: 0, highThresh: 0, lowGain: 0, midGain: 0, highGain: 0 };
    const h = run(env, fxOf(defs, TYPE, most), hiss);
    const mh = proc(h).readMeter();
    const lifted = 20 * Math.log10(measure(h.out, RATE / 2).rms / measure(hiss, RATE / 2).rms);
    record(G, 'Hiss at -80 dB (under the gate) is not lifted, even with every threshold at 0 dB', Math.abs(lifted) < 0.5 && Math.max(mh[0], mh[2], mh[4]) < 0.5,
      'level change ' + lifted.toFixed(2) + ' dB; meter lift ' + mh[0].toFixed(2) + ' / ' + mh[2].toFixed(2) + ' / ' + mh[4].toFixed(2) + ' dB');
    // Digital silence in: exactly silence out.
    const zero = [new Float32Array(frames), new Float32Array(frames)];
    const s = run(env, fxOf(defs, TYPE, Object.assign({}, most, { input: 24, output: 24 })), zero);
    record(G, 'Silence in gives exact silence out (input and output +24 dB, every threshold at 0 dB)', measure(s.out).peak === 0, 'loudest ' + measure(s.out).peak);
  }

  // ---- every knob at its edges
  {
    let allFinite = true, worst = 0, worstName = '';
    const inPeak = measure(loud).peak;
    for (const e of edges(defs, TYPE)) {
      for (const sig of [loud, quiet]) {
        const q = run(env, fxOf(defs, TYPE, e.params), sig);
        const mq = measure(q.out, FADED);
        if (!mq.finite) { allFinite = false; worstName = e.name + ' NOT FINITE'; }
        if (mq.peak / inPeak > worst) { worst = mq.peak / inPeak; if (allFinite) worstName = e.name; }
      }
    }
    // The most it can make a sample louder: input, output and a band's gain all at their top, and
    // the most lift.
    const byId = t.byId;
    const maxDb = byId.input.max + byId.output.max + byId.highGain.max + numbers.fx.squash.maxLiftDb;
    record(G, 'Every knob at its lowest and highest (one at a time, and all together) gives finite sound, never past its own most gain',
      allFinite && worst <= Math.pow(10, maxDb / 20),
      'loudest ' + worst.toFixed(2) + ' times what came in (at ' + worstName + '; the most it may give is ' + maxDb + ' dB)');
  }

  // ---- silence after a loud sound: exactly 0, nothing tiny left
  {
    const tailIn = [new Float32Array(RATE * 6), new Float32Array(RATE * 6)];
    tailIn[0].set(loud[0].subarray(0, RATE)); tailIn[1].set(loud[1].subarray(0, RATE));
    let worst = 0, leftover = 0;
    for (const p of [{}, { mix: 1, time: 10, input: 24 }, { mix: 1, lowCross: 40, highCross: 16000, time: 0.1 }]) {
      const tr = run(env, fxOf(defs, TYPE, p), tailIn);
      const last = measure([tr.out[0].subarray(RATE * 5), tr.out[1].subarray(RATE * 5)]);
      worst = Math.max(worst, last.peak);
      const proc = /** @type {any} */ (tr.chain.slots[0].proc);
      for (const v of proc.z) if (v !== 0 && Math.abs(v) < 1e-15) leftover++;
      for (const v of proc.env3) if (v !== 0 && Math.abs(v) < 1e-15) leftover++;
    }
    record(G, 'After a loud second and 4 s of silence it gives exactly 0, with no tiny number (under 1e-15, not 0) left in its filters or level followers (3 settings)',
      worst === 0 && leftover === 0, 'loudest in the last second ' + worst + ', tiny numbers left: ' + leftover);
  }

  // ---- depth to 0 and back while it plays: no click
  {
    const tone = [new Float32Array(frames), new Float32Array(frames)];
    for (let i = 0; i < frames; i++) { tone[0][i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE) + 0.1 * Math.sin((2 * Math.PI * 1760 * i) / RATE); tone[1][i] = tone[0][i]; }
    const steady = run(env, fxOf(defs, TYPE, { mix: 0.4 }), tone);
    const flip = run(env, fxOf(defs, TYPE, { mix: 0.4 }), tone, (at, chain) => {
      if (at === Math.floor(RATE / 2 / env.block) * env.block) chain.load([Object.assign({ mix: 1 }, fxOf(defs, TYPE, { mix: 0 }))]);
      if (at === Math.floor(RATE / env.block) * env.block) chain.load([Object.assign({ mix: 1 }, fxOf(defs, TYPE, { mix: 1 }))]);
      if (at === Math.floor(1.5 * RATE / env.block) * env.block) chain.load([Object.assign({ mix: 1 }, fxOf(defs, TYPE, { mix: 0.4, lowCross: 600, highCross: 5000 }))]);
    });
    // The yardstick: the biggest step of the tone held steady at each of those settings.
    let s0 = maxStep(tone, 0, frames);
    for (const p of [{ mix: 0.4 }, { mix: 1 }, { mix: 0.4, lowCross: 600, highCross: 5000 }]) s0 = Math.max(s0, maxStep(run(env, fxOf(defs, TYPE, p), tone).out, RATE / 10, frames));
    s0 = Math.max(s0, maxStep(steady.out, RATE / 10, frames));
    const s1 = maxStep(flip.out, RATE / 10, frames);
    record(G, 'Depth turned to 0, to 100% and back, and the splits moved, while a tone plays: no click', s1 <= s0 * 1.5 + 0.002,
      'biggest step ' + s1.toFixed(4) + ' vs steady ' + s0.toFixed(4));
  }

  // ---- what it costs
  {
    // Measured again on a longer run (the first run above warms the code up).
    const long = signal(RATE * 6, 0.5);
    const c = run(env, fxOf(defs, TYPE), long);
    const pct = (c.ms / 6) / 10;
    record(G, 'What one costs (percent of the sound thread, on this PC): under 3%', pct < 3, pct.toFixed(2) + '% (first, cold run ' + cost.toFixed(2) + '%)');
  }

  // ---- the song: a new allowed value only
  {
    const song = createSong(defs);
    const fx = Object.assign({ mix: 1 }, fxOf(defs, TYPE, { mix: 0.55, lowThresh: -20 }));
    const ok = applyEdit(song, { op: 'mixFxPut', mixer: 0, slot: 0, effect: fx }, defs) !== null;
    const h = hashSong(song);
    const reopened = cleanSong(JSON.parse(JSON.stringify(song)), defs);
    record(G, 'A song with it in a slot saves and opens again unchanged, and the song format is still ' + FORMAT_BEFORE,
      ok && !!reopened && hashSong(reopened) === h && FORMAT === FORMAT_BEFORE, 'put ' + ok + ', hash ' + h + ' / ' + (reopened ? hashSong(reopened) : 'refused') + ', format ' + FORMAT);
  }

  // ---- in the real engine, in a master slot
  {
    const { song, events } = demoSong(defs, 'both', 0.4);
    const b = await engine.renderOffline(defs, song, events, 5);
    const mm = measure([b.getChannelData(0), b.getChannelData(1)]);
    const end = measure([b.getChannelData(0).subarray(Math.round(4.8 * RATE)), b.getChannelData(1).subarray(Math.round(4.8 * RATE))]);
    record(G, 'In a master slot of a real song: finite, heard, under full scale, quiet at the end', mm.finite && mm.rms > 0.01 && mm.peak <= 1 && end.peak < 1e-3,
      'rms ' + mm.rms.toFixed(3) + ', peak ' + mm.peak.toFixed(3) + ', end ' + end.peak.toExponential(1));
  }
  return (cost + 0);
}

/**
 * A short song: a drum loop and/or a bass and chord synth, with Band Squash in master slot 1 at a
 * depth (none: no effect). Bars of 2 s at 120 bpm.
 * @param {Defs} defs
 * @param {'drums'|'synth'|'both'} what
 * @param {number|null} depth
 * @param {number} [bars]
 * @returns {{song: any, events: any[]}}
 */
export function demoSong(defs, what, depth, bars) {
  const count = bars || 2;
  const song = createSong(defs);
  if (what !== 'synth') applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'drums', 'd1', 'Drums', 0), index: 0 }, defs);
  if (what !== 'drums') {
    const synth = createTrack(defs, 'synth', 's1', 'Synth', 1);
    Object.assign(synth.params, { 'env1.decay': 300, 'env1.sustain': 0.4, 'env1.release': 120 });
    synth.volume = 0.5;
    applyEdit(song, { op: 'trackAdd', track: synth, index: song.trackOrder.length }, defs);
  }
  if (depth !== null) song.mixer[0].slots[0] = Object.assign({ mix: 1 }, fxOf(defs, TYPE, { mix: depth }));
  const pad = (/** @type {string} */ id) => DRUM_BASE_PITCH + defs.drums.pads.findIndex((p) => p.id === id);
  /** @type {any[]} */
  const events = [];
  const step = 0.125;
  const bass = [36, 36, 43, 41];
  for (let bar = 0; bar < count; bar++) {
    for (let s = 0; s < 16; s++) {
      const t = bar * 2 + s * step;
      if (what !== 'synth') {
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
      }
      if (what !== 'drums') {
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
  }
  return { song, events };
}

/**
 * WAVs for the ear: a drum loop and a synth (4 bars each), dry, at 40% depth and at 100%.
 * @param {Engine} engine
 * @param {{defs: Defs}} data
 * @returns {Promise<Object<string, string>>}  base64 WAV (16 bit) by name
 */
export async function renderSquashDemos(engine, data) {
  const defs = data.defs;
  /** @type {Object<string, string>} */
  const out = {};
  for (const what of /** @type {('drums'|'synth')[]} */ (['drums', 'synth'])) {
    for (const [name, depth] of /** @type {[string, number|null][]} */ ([['dry', null], ['40', 0.4], ['100', 1]])) {
      const { song, events } = demoSong(defs, what, depth, 4);
      const b = await engine.renderOffline(defs, song, events, 8.5);
      const wav = new Uint8Array(encodeWav([b.getChannelData(0), b.getChannelData(1)], b.sampleRate, 16));
      let s = '';
      for (let i = 0; i < wav.length; i += 0x8000) s += String.fromCharCode.apply(null, /** @type {any} */ (wav.subarray(i, i + 0x8000)));
      out[what + '-' + name] = btoa(s);
    }
  }
  return out;
}
