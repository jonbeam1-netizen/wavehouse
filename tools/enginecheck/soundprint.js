// The "same sound" check for the synth and the drum machine: every built-in preset and every
// built-in kit must sound exactly as it did before the synth and drum round added controls
// (route curves, new sources, shared LFOs, ring mod, unison modes, envelope loops, new filter
// types, glide options, pad drive, choke groups, pitch sweeps, velocity amounts, pad types...).
//
// How it proves that: soundprint.recorded.json holds a fingerprint of each preset and kit as the
// engine of commit b4642fa made it, BEFORE any of those controls existed. This file makes the
// same sounds with the engine of today and compares. The same fingerprint means every sample is
// the same, bit for bit. A different PC or browser may round the last bit of a number
// differently; then a few stored sample values are compared instead, with a tiny tolerance, and
// the check says which of the two it was.
//
// The synth track and the drum track are run directly here (no sound thread, no mixer, no
// effects), so a change to the mixer or the sequencer cannot be mistaken for a change to an
// instrument. Nothing here reaches the speakers: it only fills arrays.
//
// Three sets of fingerprints:
//   synth, drums        every preset and kit, straight from the instrument. These patterns never
//                       hit a key that still sounds.
//   synthRepeat         every preset again with the same key hit while its tail still rings and
//                       with keys overlapping: what ordinary songs do all the time. (The first
//                       version of this check left that out, and a change to how such a note
//                       fades slipped through; the mixer's old-song check caught it.)
//   chainSynth, chainDrums   every preset and kit through the whole sound thread (sequencer
//                       events, track strip, master, limiter), made with OfflineAudioContext.
// None of the patterns runs a track out of voices: a voice stolen for lack of voices is the one
// fade that was changed on purpose (it follows a soft curve now).
// The last two sets were recorded from a copy of the code of commit b4642fa (before the round),
// served from a temporary folder, with this very file.
import { makeParamMap } from '../../engine/dsp/paramMap.js';
import { makeSlots } from '../../engine/dsp/slots.js';
import { SynthShared, SynthTrack } from '../../engine/dsp/synthTrack.js';
import { DrumTrack } from '../../engine/dsp/drums.js';
import { buildTable } from '../../engine/tables/builder.js';
import { createSong, createTrack } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { Engine } from '../../engine/engine.js';

/** @typedef {import('../../song/song.js').Defs} Defs */

export const PRINT_RATE = 48000;
const SPOTS = 4;
const TOLERANCE = 2e-6;

/** The synth pattern: [pitch, velocity, on (s), off (s)]. Four keys, never the same one twice. */
const SYNTH_NOTES = [
  [45, 0.9, 0, 0.3],
  [57, 0.6, 0.15, 0.5],
  [64, 1, 0.5005, 0.8],
  [36, 0.3, 0.9, 1],
];
const SYNTH_SECONDS = 1.8;
/** The repeat pattern: one key hit again and again while its tail rings, and a second key over it. */
const REPEAT_NOTES = [
  [50, 0.9, 0, 0.18],
  [50, 0.8, 0.22, 0.4],
  [62, 0.5, 0.3, 0.6],
  [50, 1, 0.42, 0.55],
  [50, 0.6, 0.8, 0.9],
];
const REPEAT_SECONDS = 1.6;
const DRUM_SECONDS = 4.5;

/**
 * What one render is remembered by.
 * @typedef {Object} Print
 * @property {string} hash       of every sample's exact bits, both channels
 * @property {number} frames
 * @property {number[]} peak     loudest sample, left and right
 * @property {number[]} rms      the level over the whole render, left and right
 * @property {number[][]} spots  a few sample values per channel, spread over the first second
 */

/**
 * @param {Float32Array} L
 * @param {Float32Array} R
 * @returns {Print}
 */
export function printOf(L, R) {
  let h = 0x811c9dc5;
  /** @type {number[]} */
  const peak = [];
  /** @type {number[]} */
  const rms = [];
  /** @type {number[][]} */
  const spots = [];
  for (const d of [L, R]) {
    const bits = new Uint32Array(d.buffer, d.byteOffset, d.length);
    let p = 0;
    let sum = 0;
    for (let i = 0; i < d.length; i++) {
      const v = bits[i];
      h = Math.imul(h ^ (v & 0xff), 0x01000193);
      h = Math.imul(h ^ ((v >>> 8) & 0xff), 0x01000193);
      h = Math.imul(h ^ ((v >>> 16) & 0xff), 0x01000193);
      h = Math.imul(h ^ (v >>> 24), 0x01000193);
      const a = d[i] > 0 ? d[i] : -d[i];
      if (a > p) p = a;
      sum += d[i] * d[i];
    }
    peak.push(p);
    rms.push(Math.sqrt(sum / Math.max(1, d.length)));
    /** @type {number[]} */
    const s = [];
    for (let k = 0; k < SPOTS; k++) s.push(d[Math.min(d.length - 1, Math.floor((k + 0.37) * 0.23 * PRINT_RATE))]);
    spots.push(s);
  }
  return { hash: (h >>> 0).toString(16).padStart(8, '0'), frames: L.length, peak, rms, spots };
}

/**
 * @param {Print} now
 * @param {Print|undefined} then
 * @returns {{same: boolean, exact: boolean, worst: number}}
 */
export function comparePrints(now, then) {
  if (!then || !Array.isArray(then.spots)) return { same: false, exact: false, worst: Infinity };
  let worst = 0;
  for (let ch = 0; ch < 2; ch++) {
    const a = now.spots[ch];
    const b = then.spots[ch] || [];
    for (let i = 0; i < Math.min(a.length, b.length); i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
    worst = Math.max(worst, Math.abs(now.peak[ch] - then.peak[ch]), Math.abs(now.rms[ch] - (then.rms ? then.rms[ch] : Infinity)));
  }
  const exact = now.hash === then.hash && now.frames === then.frames;
  return { same: exact || (now.frames === then.frames && worst < TOLERANCE), exact, worst };
}

/**
 * Runs an instrument track over a list of timed notes, the way the sound thread does: small
 * blocks, split at the sample a note starts or ends on.
 * @param {{noteOn: (p: number, v: number) => void, noteOff: (p: number) => void, render: (l: Float32Array, r: Float32Array, n: number, at: number) => number}} inst
 * @param {{at: number, on: boolean, pitch: number, vel: number}[]} events   sorted by `at` (samples)
 * @param {number} frames
 * @param {number} block
 * @returns {{L: Float32Array, R: Float32Array}}
 */
export function runTrack(inst, events, frames, block) {
  const L = new Float32Array(frames);
  const R = new Float32Array(frames);
  const tL = new Float32Array(block);
  const tR = new Float32Array(block);
  let next = 0;
  for (let pos = 0; pos < frames; pos += block) {
    const n = Math.min(block, frames - pos);
    tL.fill(0);
    tR.fill(0);
    let cur = 0;
    while (next < events.length && events[next].at < pos + n) {
      const e = events[next];
      const o = Math.max(cur, e.at - pos);
      if (o > cur) { inst.render(tL, tR, o - cur, cur); cur = o; }
      if (e.on) inst.noteOn(e.pitch, e.vel); else inst.noteOff(e.pitch);
      next++;
    }
    if (cur < n) inst.render(tL, tR, n - cur, cur);
    L.set(tL.subarray(0, n), pos);
    R.set(tR.subarray(0, n), pos);
  }
  return { L, R };
}

/**
 * @param {number[][]} notes  [pitch, vel, on, off] in seconds (off may be left out)
 * @returns {{at: number, on: boolean, pitch: number, vel: number}[]}
 */
export function eventsOf(notes) {
  const out = [];
  for (const n of notes) {
    out.push({ at: Math.round(n[2] * PRINT_RATE), on: true, pitch: n[0], vel: n[1] });
    if (n.length > 3) out.push({ at: Math.round(n[3] * PRINT_RATE), on: false, pitch: n[0], vel: 0 });
  }
  // A note that ends on the sample another starts ends first, like the sequencer does it.
  return out.sort((a, b) => a.at - b.at || Number(a.on) - Number(b.on));
}

/**
 * Everything a direct render needs, built once per page: the wavetables and the param slots.
 * @param {{defs: Defs, raw: any, tuning: any}} data   from dataLoader.js loadData()
 * @returns {{defs: Defs, numbers: any, shared: SynthShared, map: any, S: any}}
 */
export function makeBench(data) {
  const defs = data.defs;
  const numbers = data.tuning.engine;
  const recipes = data.raw.wavetables.tables || [];
  const shared = new SynthShared(PRINT_RATE, numbers, defs.synth.wavetables.length);
  recipes.forEach((/** @type {any} */ r, /** @type {number} */ i) => { if (i < shared.tables.length) shared.tables[i] = buildTable(r, data.tuning.tables); });
  shared.sub = buildTable(data.raw.wavetables.sub, data.tuning.tables);
  shared.bpm = 120;
  const map = makeParamMap(defs.synth.params);
  return { defs, numbers, shared, map, S: makeSlots(map, defs.synth) };
}

/**
 * One synth patch played with a list of notes, straight from a SynthTrack.
 * @param {ReturnType<typeof makeBench>} bench
 * @param {{params?: Object, mods?: any[], lfos?: any[]}} patch
 * @param {number[][]} notes
 * @param {number} seconds
 * @returns {{L: Float32Array, R: Float32Array, track: SynthTrack}}
 */
export function renderSynth(bench, patch, notes, seconds) {
  const defs = bench.defs;
  const song = createSong(defs);
  applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'synth', 't1', 'Check', 0), index: 0 }, defs);
  if (applyEdit(song, { op: 'patchLoad', trackId: 't1', params: patch.params || {}, mods: patch.mods || [], lfos: patch.lfos }, defs) === null) {
    throw new Error('patchLoad refused');
  }
  const track = new SynthTrack('t1', bench.shared, bench.map, bench.S);
  track.load(song.tracks.t1, true);
  const out = runTrack(track, eventsOf(notes), Math.round(seconds * PRINT_RATE), bench.numbers.modBlock);
  return { L: out.L, R: out.R, track };
}

/**
 * One drum kit played with a list of hits, straight from a DrumTrack.
 * @param {ReturnType<typeof makeBench>} bench
 * @param {{params?: Object, padNames?: Object}} kit
 * @param {number[][]} notes   [pitch, vel, on]
 * @param {number} seconds
 * @returns {{L: Float32Array, R: Float32Array, track: DrumTrack}}
 */
export function renderDrums(bench, kit, notes, seconds) {
  const defs = bench.defs;
  const song = createSong(defs);
  applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'drums', 'kit', 'Check', 0), index: 0 }, defs);
  if (applyEdit(song, { op: 'patchLoad', trackId: 'kit', params: kit.params || {} }, defs) === null) throw new Error('patchLoad refused');
  const track = new DrumTrack('kit', PRINT_RATE, bench.numbers, defs.drums, bench.numbers.modBlock);
  track.load(song.tracks.kit);
  const out = runTrack(track, eventsOf(notes), Math.round(seconds * PRINT_RATE), bench.numbers.modBlock);
  return { L: out.L, R: out.R, track };
}

/** Item 149: the pads the drum beat of the prints hits, in the order it hits them (the 12 pads of
 *  before item 149, by id). */
const PRINT_PADS = ['kick', 'snare', 'clap', 'rim', 'hatClosed', 'hatOpen', 'tomLow', 'tomMid', 'tomHigh', 'cymbal', 'bell', 'shaker'];

/**
 * The drum pattern: every pad once, loud; six soft hits close together; an open hat cut by a
 * closed hat. 20 hits, so the 24 drum voices are never all busy.
 * @param {Defs} defs
 * @returns {number[][]}
 */
export function drumNotes(defs) {
  const pads = defs.drums.pads;
  // Item 149: the beat hits the 12 pads the prints were recorded on, by id, in their old order and
  // at their old times (the pads were regrouped and grew to 16), so no recorded print moves. A pad
  // missing from the data (the song check's small Defs) is left out.
  /** @param {string} id @returns {number} the pad's pitch, or -1 */
  const at = (id) => { const i = pads.findIndex((p) => p.id === id); return i < 0 ? -1 : 36 + i; };
  /** @type {number[][]} */
  const notes = [];
  PRINT_PADS.forEach((id, i) => { if (at(id) >= 0) notes.push([at(id), 0.9, i * 0.2]); });
  ['kick', 'snare', 'hatClosed', 'hatOpen', 'hatClosed', 'cymbal'].forEach((id, k) => { if (at(id) >= 0) notes.push([at(id), 0.35, 2.6 + k * 0.05]); });
  if (at('hatOpen') >= 0) notes.push([at('hatOpen'), 1, 3.3]);
  if (at('hatClosed') >= 0) notes.push([at('hatClosed'), 0.8, 3.35]);
  return notes;
}

/**
 * Makes the fingerprint of every built-in preset and kit with the engine of today.
 * @param {{defs: Defs, raw: any, tuning: any}} data
 * @returns {{synth: Object<string, Print>, drums: Object<string, Print>}}
 */
export function makeSoundprints(data) {
  const bench = makeBench(data);
  /** @type {Object<string, Print>} */
  const synth = {};
  /** @type {Object<string, Print>} */
  const drums = {};
  for (const preset of data.defs.presets.synth) {
    // Item 81: the preset packs were made after the recording: nothing to compare, so not rendered.
    if (preset.genre) continue;
    const r = renderSynth(bench, preset, SYNTH_NOTES, SYNTH_SECONDS);
    synth[preset.id] = printOf(r.L, r.R);
  }
  const notes = drumNotes(data.defs);
  for (const kit of data.defs.presets.drums) {
    const r = renderDrums(bench, kit, notes, DRUM_SECONDS);
    drums[kit.id] = printOf(r.L, r.R);
  }
  return { synth, drums };
}

/**
 * The repeat pattern of every preset, straight from the instrument.
 * @param {{defs: Defs, raw: any, tuning: any}} data
 * @returns {Object<string, Print>}
 */
export function makeRepeatPrints(data) {
  const bench = makeBench(data);
  /** @type {Object<string, Print>} */
  const out = {};
  for (const preset of data.defs.presets.synth) {
    if (preset.genre) continue;
    const r = renderSynth(bench, preset, REPEAT_NOTES, REPEAT_SECONDS);
    out[preset.id] = printOf(r.L, r.R);
  }
  return out;
}

/**
 * Every preset and kit through the whole sound thread, silently (OfflineAudioContext).
 * @param {{defs: Defs, raw: any, tuning: any, engine: any}} data
 * @param {string[]} [onlyIds]   leave out to make them all
 * @returns {Promise<{chainSynth: Object<string, Print>, chainDrums: Object<string, Print>}>}
 */
export async function makeChainPrints(data, onlyIds) {
  const defs = data.defs;
  const engine = new Engine({ muted: true, volume: 0, data: data.engine });
  /** @type {Object<string, Print>} */
  const chainSynth = {};
  /** @type {Object<string, Print>} */
  const chainDrums = {};
  /** @param {AudioBuffer} b @returns {Print} */
  const of = (b) => printOf(b.getChannelData(0), b.getChannelData(1));
  for (const preset of defs.presets.synth) {
    if (onlyIds && !onlyIds.includes(preset.id)) continue;
    const song = createSong(defs);
    applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'synth', 't1', 'Check', 0), index: 0 }, defs);
    applyEdit(song, { op: 'patchLoad', trackId: 't1', params: preset.params || {}, mods: preset.mods || [], lfos: preset.lfos }, defs);
    const events = [];
    for (const n of REPEAT_NOTES) {
      events.push({ time: n[2], type: 'noteOn', trackId: 't1', pitch: n[0], vel: n[1] });
      events.push({ time: n[3], type: 'noteOff', trackId: 't1', pitch: n[0] });
    }
    events.sort((a, b) => a.time - b.time || (a.type === 'noteOff' ? -1 : 1));
    chainSynth[preset.id] = of(await engine.renderOffline(defs, song, events, REPEAT_SECONDS, PRINT_RATE));
  }
  const notes = drumNotes(defs);
  for (const kit of defs.presets.drums) {
    if (onlyIds && !onlyIds.includes(kit.id)) continue;
    const song = createSong(defs);
    applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'drums', 'kit', 'Check', 0), index: 0 }, defs);
    applyEdit(song, { op: 'patchLoad', trackId: 'kit', params: kit.params || {} }, defs);
    const events = notes.map((n) => ({ time: n[2], type: 'noteOn', trackId: 'kit', pitch: n[0], vel: n[1] }));
    chainDrums[kit.id] = of(await engine.renderOffline(defs, song, events, DRUM_SECONDS, PRINT_RATE));
  }
  return { chainSynth, chainDrums };
}

/**
 * Compares today's sounds with the recorded ones and reports one line per preset and kit.
 * @param {(group: string, name: string, pass: boolean, detail: string) => void} record
 * @param {{defs: Defs, raw: any, tuning: any}} data
 * @returns {Promise<{synth: Object<string, Print>, drums: Object<string, Print>}>} today's fingerprints
 */
export async function checkSoundprints(record, data) {
  const g = 'Same sound as before (presets and kits)';
  const response = await fetch(new URL('./soundprint.recorded.json', import.meta.url));
  const then = response.ok ? await response.json() : null;
  const now = /** @type {any} */ (makeSoundprints(data));
  if (!then) { record(g, 'The recorded fingerprints are there', false, 'soundprint.recorded.json could not be read'); return now; }
  now.synthRepeat = makeRepeatPrints(data);
  Object.assign(now, await makeChainPrints(/** @type {any} */ (data), Object.keys(then.chainSynth || {}).concat(Object.keys(then.chainDrums || {}))));
  let exact = 0;
  let close = 0;
  // Sounds changed on purpose since they were recorded (item 72: Init): not compared.
  const changed = then.changedOnPurpose || {};
  for (const [kind, label] of [['synth', 'Preset'], ['drums', 'Kit'], ['synthRepeat', 'Preset, same key again'],
    ['chainSynth', 'Preset, whole sound thread'], ['chainDrums', 'Kit, whole sound thread']]) {
    const recorded = then[kind] || {};
    for (const id of Object.keys(recorded)) {
      if (Object.prototype.hasOwnProperty.call(changed, id)) continue;
      const mine = /** @type {any} */ (now)[kind][id];
      if (!mine) { record(g, label + ' ' + id, false, 'this sound is gone from data/presets.json'); continue; }
      const c = comparePrints(mine, recorded[id]);
      if (c.exact) exact++; else if (c.same) close++;
      if (!c.same) record(g, label + ' ' + id, false, 'differs: hash ' + mine.hash + ' was ' + recorded[id].hash + ', biggest difference ' + c.worst.toExponential(2) + ', peak ' + mine.peak[0].toFixed(4) + ' was ' + recorded[id].peak[0].toFixed(4));
    }
  }
  let total = 0;
  let skipped = 0;
  for (const kind of ['synth', 'drums', 'synthRepeat', 'chainSynth', 'chainDrums']) {
    for (const id of Object.keys(then[kind] || {})) { if (Object.prototype.hasOwnProperty.call(changed, id)) skipped++; else total++; }
  }
  record(g, 'Every recorded preset and kit sounds as it did (' + total + ' renders: each alone, the same key again, and through the whole sound thread)', exact + close === total && total + skipped >= 93,
    exact + ' the same bit for bit, ' + close + ' the same to within ' + TOLERANCE + ' (another PC or browser rounds differently), ' + (total - exact - close) + ' different' +
    (skipped ? '; ' + skipped + ' not compared, changed on purpose: ' + Object.keys(changed).join(', ') : ''));
  return now;
}
