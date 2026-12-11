// Checks of batch 5b (song format 13): the drawn velocity and note curves as mod sources, Key track
// off per oscillator, and Pos spread across unison copies. Part of tools/engine-check.html (group
// "curves"; ?only=curves runs it alone). Every render is offline and never reaches the speakers.
//   Old sound unchanged: the presets' fingerprints (group "prints") and the recorded format 12 song
//   (group "convert", f12-curves) prove that the defaults change nothing; here the new knobs are
//   proven to do what they say:
//   - Key track off: two different keys sound exactly the same; on, they do not.
//   - Pos spread: with a unison stack it changes the sound; on one copy it changes nothing.
//   - Velocity (curve) and Note (curve): a flat curve makes every velocity (key) the same for the
//     route; the straight line does not; a curve drawn while the note plays (curveSet) is heard at
//     once and sounds exactly like the same curve loaded with the sound.

import { createSong, createTrack } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {(group: string, name: string, ok: boolean, detail: string) => void} Record */

const G = 'Curves, Key track, Pos spread (batch 5b)';
const T = 'c1';

/**
 * A song with one synth: Init's bare saw with some knobs turned, routes and curves loaded.
 * @param {Defs} defs
 * @param {Object<string, any>} params
 * @param {any[]} [mods]
 * @param {any[]} [curves]
 * @returns {any}
 */
function song(defs, params, mods, curves) {
  const s = createSong(defs);
  applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', T, 'Curve check', 0), index: 0 }, defs);
  const init = defs.presets.synth.find((p) => p.id === 'init');
  const base = Object.assign({}, init ? init.params : {}, { 'osc1.random': 0, 'env1.release': 40 }, params);
  if (applyEdit(s, { op: 'patchLoad', trackId: T, params: base, mods: mods || [], lfos: undefined, curves }, defs) === null) throw new Error('patchLoad refused');
  return s;
}

/**
 * One note held, then let go.
 * @param {number} pitch
 * @param {number} vel
 * @returns {any[]}
 */
function note(pitch, vel) {
  return [
    { time: 0, type: 'noteOn', trackId: T, pitch, vel },
    { time: 0.4, type: 'noteOff', trackId: T, pitch },
  ];
}

/**
 * RMS of the difference of two renders (left channel).
 * @param {AudioBuffer} x
 * @param {AudioBuffer} y
 * @returns {number}
 */
function diff(x, y) {
  const a = x.getChannelData(0);
  const b = y.getChannelData(0);
  const n = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < n; i++) { const d = a[i] - b[i]; sum += d * d; }
  return Math.sqrt(sum / Math.max(1, n));
}

/**
 * The largest sample of a render (left channel).
 * @param {AudioBuffer} x
 * @returns {number}
 */
function peak(x) {
  const a = x.getChannelData(0);
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i]));
  return m;
}

/**
 * @param {Engine} engine
 * @param {any} data   loadData()
 * @param {Record} record
 * @param {(text: string) => void} say
 * @returns {Promise<void>}
 */
export async function checkCurves(engine, data, record, say) {
  const defs = data.defs;
  const R = (/** @type {any} */ s, /** @type {any[]} */ ev) => engine.renderOffline(defs, s, ev, 0.6);
  const flat = { points: [{ x: 0, y: 1, curve: 0 }, { x: 1, y: 1, curve: 0 }] };
  const down = { points: [{ x: 0, y: 1, curve: 0.4 }, { x: 1, y: 0, curve: 0 }] };

  say('Curves: the data…');
  const cv = defs.synth.curves || [];
  record(G, 'Two drawn curves in the data: Velocity (curve) from the velocity, Note (curve) from the key, both in the source list',
    cv.length === 2 && cv[0].source === 'velc' && cv[0].input === 'vel' && cv[1].source === 'notec' && cv[1].input === 'note' &&
    defs.synth.sources.some((s) => s.id === 'velc') && defs.synth.sources.some((s) => s.id === 'notec'),
    cv.map((c) => c.id + ':' + c.source + '/' + c.input).join(', '));

  // ---- Key track
  say('Curves: Key track…');
  {
    const off = song(defs, { 'osc1.keytrack': 0 });
    const on = song(defs, {});
    const a = await R(off, note(48, 0.8));
    const b = await R(off, note(72, 0.8));
    const c = await R(on, note(48, 0.8));
    const d = await R(on, note(72, 0.8));
    const same = diff(a, b);
    record(G, 'Key track off: two keys two octaves apart sound exactly the same (oscillator 1 at the fixed pitch)', same === 0 && peak(a) > 0.05,
      'difference ' + same.toExponential(2) + ', peak ' + peak(a).toFixed(3));
    record(G, 'Key track on (the default): the same two keys differ', diff(c, d) > 0.01, 'difference ' + diff(c, d).toFixed(4));
    const fixed = await R(on, note(60, 0.8));
    record(G, 'Key track off plays the key of middle C (60), whatever key is held', diff(fixed, a) === 0, 'difference to middle C held ' + diff(fixed, a).toExponential(2));
  }

  // ---- Pos spread
  say('Curves: Pos spread…');
  {
    const stack = { 'osc1.unison': 5, 'osc1.detune': 0.3, 'osc1.pos': 0.5 };
    const p0 = await R(song(defs, stack), note(57, 0.8));
    const p6 = await R(song(defs, Object.assign({ 'osc1.posSpread': 0.6 }, stack)), note(57, 0.8));
    const one0 = await R(song(defs, { 'osc1.pos': 0.5 }), note(57, 0.8));
    const one6 = await R(song(defs, { 'osc1.pos': 0.5, 'osc1.posSpread': 0.6 }), note(57, 0.8));
    record(G, 'Pos spread on a stack of 5 copies changes the sound', diff(p0, p6) > 0.002, 'difference ' + diff(p0, p6).toFixed(4) + ', peak ' + peak(p6).toFixed(3));
    record(G, 'Pos spread on one copy (no unison) changes nothing, bit for bit', diff(one0, one6) === 0, 'difference ' + diff(one0, one6).toExponential(2));
  }

  // ---- Velocity (curve)
  say('Curves: Velocity (curve)…');
  {
    const mods = [{ id: 'cv1', source: 'velc', target: 'osc1.level', amount: -0.6 }];
    // Vel sense 0, so only the route could tell a soft key from a hard one.
    const deaf = { 'voice.velocity': 0 };
    const flatSoft = await R(song(defs, deaf, mods, [flat]), note(60, 0.2));
    const flatHard = await R(song(defs, deaf, mods, [flat]), note(60, 1));
    const lineSoft = await R(song(defs, {}, mods), note(60, 0.2));
    const lineHard = await R(song(defs, {}, mods), note(60, 1));
    const asVel = await R(song(defs, {}, [{ id: 'cv1', source: 'vel', target: 'osc1.level', amount: -0.6 }]), note(60, 0.7));
    const asCurve = await R(song(defs, {}, mods), note(60, 0.7));
    record(G, 'Velocity (curve) drawn flat (Vel sense 0): a soft and a hard key sound the same', diff(flatSoft, flatHard) === 0 && peak(flatSoft) > 0.02,
      'difference ' + diff(flatSoft, flatHard).toExponential(2));
    record(G, 'Velocity (curve) as the straight line (the default): soft and hard differ', diff(lineSoft, lineHard) > 0.01, 'difference ' + diff(lineSoft, lineHard).toFixed(4));
    record(G, 'Velocity (curve) as the straight line sounds like the plain Velocity source', diff(asVel, asCurve) < 1e-5, 'difference ' + diff(asVel, asCurve).toExponential(2));
    // Drawn while the note plays: heard at once, and the same as the curve loaded with the sound.
    const live = note(60, 0.3);
    live.push({ time: 0, type: 'edit', edit: { op: 'curveSet', trackId: T, index: 0, shape: down } });
    const drawn = await R(song(defs, {}, mods), live);
    const loaded = await R(song(defs, {}, mods, [down]), note(60, 0.3));
    record(G, 'A velocity curve drawn on the panel (curveSet) is heard, exactly as the same curve loaded with the sound',
      diff(drawn, loaded) === 0 && diff(drawn, await R(song(defs, {}, mods), note(60, 0.3))) > 0.005, 'difference to loaded ' + diff(drawn, loaded).toExponential(2));
  }

  // ---- Note (curve)
  say('Curves: Note (curve)…');
  {
    const mods = [{ id: 'cn1', source: 'notec', target: 'osc1.level', amount: -0.7 }];
    const keyOff = { 'osc1.keytrack': 0 };
    const curves = (/** @type {any} */ c) => [{ points: [{ x: 0, y: 0, curve: 0 }, { x: 1, y: 1, curve: 0 }] }, c];
    const flatLow = await R(song(defs, keyOff, mods, curves(flat)), note(40, 0.8));
    const flatHigh = await R(song(defs, keyOff, mods, curves(flat)), note(90, 0.8));
    const lineLow = await R(song(defs, keyOff, mods), note(40, 0.8));
    const lineHigh = await R(song(defs, keyOff, mods), note(90, 0.8));
    record(G, 'Note (curve) drawn flat (Key track off, so only the route could tell the keys apart): a low and a high key sound the same', diff(flatLow, flatHigh) === 0,
      'difference ' + diff(flatLow, flatHigh).toExponential(2));
    record(G, 'Note (curve) as the straight line: the low and the high key differ through the route', diff(lineLow, lineHigh) > 0.005, 'difference ' + diff(lineLow, lineHigh).toFixed(4));
  }
}
