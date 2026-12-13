// The checks of item 61: the drum types added after the pads' own twelve (data/drumParams.json
// "types", their numbers in data/tuning.json, the models in engine/dsp/drums.js) and the kits
// that use them. Silent: every sound is made into arrays straight from a DrumTrack (no sound
// thread, no speakers).
//
//   - the data: every type has numbers of a model the engine knows, knob names, one family;
//   - every new type alone, at its defaults: it sounds, it is not louder (peak) than the loudest
//     old drum by more than 2 dB, its loudness lies inside the old drums' range (3 dB either
//     side), it starts from silence without a click, and it falls silent and frees its voice;
//   - every new type with every knob at both ends: finite, bounded, silent at the end;
//   - what a hit costs, against the old drums;
//   - fingerprints (drumprint.recorded.json): every new type alone and every new kit, so a later
//     change cannot alter them unnoticed. Record on purpose with GAME.debug.engineCheck.drumPrints().
// The old kits and types are covered by soundprint.js (recorded before any of this existed).
import { DrumTrack } from '../../engine/dsp/drums.js';
import { createSong, createTrack } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { cleanSong } from '../../song/validate.js';
import { printOf, comparePrints, renderDrums, drumNotes, PRINT_RATE } from './soundprint.js';
import { loudness } from './measure.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('./soundprint.js').Print} Print */

const G = 'Drum types (item 61)';
const GP = 'Drum types (item 61): same sound as recorded';
/** The kits of item 61 (data/presets.json). */
export const NEW_KITS = ['long-boom', 'crate-corner', 'warehouse-four', 'steel-night', 'rapid-break', 'tape-haze',
  // Item 149 stage 3: the fresh 16-pad kits (their prints hit all 16 pads, FRESH_KITS). The seven
  // kits of item 145 ('init-2' ... 'stone-hall') left the list; their prints are kept in
  // archive/item145-layered-kits/drumprint-kits.json.
  'init-16', 'long-boom-16', 'night-shift', 'cold-engine', 'soft-static', 'rapid-break-16', 'stone-hall-16'];
/** Item 149 stage 3: kits whose print beat also hits the 4 pads added by item 149. */
const FRESH_KITS = ['init-16', 'long-boom-16', 'night-shift', 'cold-engine', 'soft-static', 'rapid-break-16', 'stone-hall-16'];
/** The 4 pads of item 149 and when the fresh kits' print beat hits them (after the 12-pad beat). */
const PADS_149 = [['kick2', 3.6], ['snare2', 3.8], ['cymbal2', 4.0], ['perc2', 4.2]];
const ALONE_SECONDS = 6;
/** Item 145: the render length for a layered sound that still rings at ALONE_SECONDS (maxMs is at most 10 s). */
const LONG_SECONDS = 10.5;
const EDGE_SECONDS = 24;

/**
 * One hit of a drum type on the kick pad, straight from a DrumTrack.
 * @param {{defs: Defs, numbers: any}} bench
 * @param {number} type     index into Defs.drums.types
 * @param {Object<string, number>} knobs   the kick pad's params, by short id
 * @param {number} seconds
 * @param {number} [vel]
 * @returns {{L: Float32Array, R: Float32Array, track: DrumTrack}}
 */
function hitOf(bench, type, knobs, seconds, vel) {
  /** @type {Object<string, number>} */
  const params = { 'kick.type': type };
  for (const k of Object.keys(knobs)) params['kick.' + k] = knobs[k];
  return renderDrums(bench, { params }, [[36, vel === undefined ? 0.9 : vel, 0]], seconds);
}

/** Item 149: the 12 drum types the first pads were named after, in their old order (fixed). */
const OWN_12 = ['kick', 'snare', 'clap', 'rim', 'hatClosed', 'hatOpen', 'tomLow', 'tomMid', 'tomHigh', 'cymbal', 'bell', 'shaker'];

/**
 * How many own drum types come first in the type list (12; Defs before item 149: the pads).
 * @param {Defs} defs
 * @returns {number}
 */
function ownTypes(defs) {
  return typeof defs.drums.ownTypes === 'number' ? defs.drums.ownTypes : defs.drums.pads.length;
}

/**
 * An AudioBuffer look-alike over two arrays (for measure.js).
 * @param {Float32Array} L
 * @param {Float32Array} R
 * @returns {any}
 */
function bufferOf(L, R) {
  return { sampleRate: PRINT_RATE, numberOfChannels: 2, length: L.length, getChannelData: (/** @type {number} */ c) => (c === 0 ? L : R) };
}

/**
 * @param {Float32Array} x
 * @returns {{peak: number, finite: boolean, last: number, at: number}}  last: the index of the last sample that is not 0; at: when the peak is (s)
 */
function scan(x) {
  let peak = 0, finite = true, last = -1, at = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (!Number.isFinite(v)) { finite = false; continue; }
    const a = Math.abs(v);
    if (a > peak) { peak = a; at = i; }
    if (v !== 0) last = i;
  }
  return { peak, finite, last, at: at / PRINT_RATE };
}

/**
 * The loudness of a hit around its loudest moment (0.1 s before to 0.4 s after), so a swell
 * that grows for a while is measured where it is loud, as every other drum is.
 * @param {Float32Array} L
 * @param {Float32Array} R
 * @returns {number} LUFS
 */
function hitLoudness(L, R) {
  const at = scan(L).at;
  const from = Math.max(0, at - 0.1);
  return loudness(bufferOf(L, R), from, from + 0.5);
}

/**
 * @param {Float32Array} x
 * @param {number} from   seconds
 * @param {number} to
 * @returns {number}
 */
function rmsOf(x, from, to) {
  const a = Math.max(0, Math.round(from * PRINT_RATE));
  const b = Math.min(x.length, Math.round(to * PRINT_RATE));
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, b - a));
}

/**
 * The fingerprints of item 61: every new type alone (at its defaults) and every new kit with the
 * drum pattern of soundprint.js.
 * @param {{defs: Defs, numbers: any}} bench
 * @returns {{types: Object<string, Print>, kits: Object<string, Print>}}
 */
export function makeDrumPrints(bench) {
  const defs = bench.defs;
  const types = defs.drums.types;
  /** @type {Object<string, Print>} */
  const tp = {};
  for (let t = ownTypes(defs); t < types.length; t++) {
    const r = hitOf(bench, t, {}, ALONE_SECONDS);
    tp[types[t].id] = printOf(r.L, r.R);
  }
  /** @type {Object<string, Print>} */
  const kits = {};
  const notes = drumNotes(defs);
  const pads = defs.drums.pads.map((p) => p.id);
  /** @type {number[][]} */
  const notes16 = notes.concat(PADS_149.filter(([id]) => pads.includes(String(id))).map(([id, t]) => [36 + pads.indexOf(String(id)), 0.9, Number(t)]));
  for (const kit of defs.presets.drums) {
    if (!NEW_KITS.includes(kit.id)) continue;
    const fresh = FRESH_KITS.includes(kit.id);
    const r = renderDrums(bench, kit, fresh ? notes16 : notes, fresh ? 6.5 : 4.5);
    kits[kit.id] = printOf(r.L, r.R);
  }
  return { types: tp, kits };
}

/**
 * @param {(group: string, name: string, pass: boolean, detail: string) => void} record
 * @param {{defs: Defs, tuning: any}} data
 * @returns {Promise<{types: Object<string, Print>, kits: Object<string, Print>}>} today's fingerprints
 */
export async function checkDrumTypes(record, data) {
  const defs = data.defs;
  const numbers = data.tuning.engine;
  const bench = { defs, numbers };
  const pads = defs.drums.pads;
  const types = defs.drums.types || [];
  // Item 149: the pads grew to 16 and were regrouped; the drum types still start with the 12 own ones.
  const own = ownTypes(defs);
  const dn = numbers.drums;
  const MODELS = ['kick', 'snare', 'clap', 'rim', 'hat', 'cymbal', 'tom', 'bell', 'shaker',
    'boom', 'punch', 'snap', 'dusty', 'ride', 'hand', 'cowbell', 'clave', 'tamb', 'swell', 'layered'];
  // Item 145: the layered types (data/drumRecipes/) come after item 61's. Item 61's rules for its own
  // types (knob names, no click, as loud as the old drums) are not theirs: a layered sound's click is
  // part of it, its level is set per kit, and its knobs keep their plain names. They get the light
  // rules below (sound, bounded, silent in the end) and a fingerprint each.
  const isLayered = (/** @type {number} */ t) => !!dn.pads[types[t].id] && dn.pads[types[t].id].model === 'layered';

  // ---- the data
  const firstSame = own === OWN_12.length && OWN_12.every((id, i) => types[i] && types[i].id === id);
  record(G, 'The pads\' own twelve drums come first, in their old pad order (old songs and kits keep their drums)', firstSame && types.length >= own + 10,
    types.length + ' drum types: ' + own + ' own (' + types.slice(0, own).map((t) => t.id).join(' ') + '), ' + (types.length - own) + ' added; ' + pads.length + ' pads');
  /** @type {string[]} */
  const noModel = [];
  /** @type {string[]} */
  const noLabels = [];
  for (const t of types) {
    const m = dn.pads[t.id];
    if (!m || !MODELS.includes(m.model)) noModel.push(t.id);
    const l = defs.drums.labels[t.id];
    if ((!m || m.model !== 'layered') && (!l || !['tone', 'snap', 'color', 'sweep'].every((k) => Array.isArray(l[k])))) noLabels.push(t.id);
  }
  record(G, 'Every drum type has numbers of a model the engine knows (tuning.json) and its own knob names', noModel.length === 0 && noLabels.length === 0,
    (noModel.length ? 'no model: ' + noModel.join(' ') + '. ' : '') + (noLabels.length ? 'no knob names: ' + noLabels.join(' ') : 'all ' + types.length));
  /** @type {number[]} */
  const seen = [];
  for (const f of defs.drums.families) for (const i of f.items) seen.push(i);
  const once = types.every((_, i) => seen.filter((x) => x === i).length === 1);
  record(G, 'Every drum type is in exactly one family of the Drum list', once && seen.length === types.length,
    defs.drums.families.map((f) => f.name + ' ' + f.items.length).join(', '));
  const typeDef = defs.drums.byId[pads[0].id + '.type'];
  record(G, 'A pad\'s Drum choice offers every drum type, grouped by family', !!typeDef && (typeDef.choices || []).length === types.length && typeDef.max === types.length - 1 &&
    Array.isArray(typeDef.choiceGroups) && typeDef.choiceGroups.length === defs.drums.families.length, typeDef ? (typeDef.choices || []).length + ' choices, ' + (typeDef.choiceGroups || []).length + ' groups' : 'missing');
  // A song that sets a pad to the last type keeps it; a number past the end is clamped.
  {
    const song = createSong(defs);
    applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'K', 0) }, defs);
    applyEdit(song, { op: 'paramSet', trackId: 'k', param: 'snare.type', value: types.length - 1 }, defs);
    const clean = cleanSong(JSON.parse(JSON.stringify(song)), defs);
    const kept = clean && clean.tracks.k ? clean.tracks.k.params['snare.type'] : undefined;
    const song2 = createSong(defs);
    applyEdit(song2, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'K', 0) }, defs);
    applyEdit(song2, { op: 'paramSet', trackId: 'k', param: 'snare.type', value: types.length + 5 }, defs);
    record(G, 'A song keeps a pad set to a new drum type (and a number past the end is clamped)', kept === types.length - 1 && song2.tracks.k.params['snare.type'] === types.length - 1,
      'kept ' + kept + ', clamped to ' + song2.tracks.k.params['snare.type']);
  }

  // ---- the old drums, to measure the new ones against
  let oldPeak = 0, oldLoudMin = Infinity, oldLoudMax = -Infinity;
  for (let t = 0; t < own; t++) {
    const r = hitOf(bench, t, {}, 2.5);
    oldPeak = Math.max(oldPeak, scan(r.L).peak, scan(r.R).peak);
    const lu = hitLoudness(r.L, r.R);
    oldLoudMin = Math.min(oldLoudMin, lu);
    oldLoudMax = Math.max(oldLoudMax, lu);
  }

  // ---- every new type alone
  /** @type {string[]} */
  const layeredBad = [];
  let layeredCount = 0, layeredPeak = 0;
  for (let t = own; t < types.length; t++) {
    const id = types[t].id;
    const r = hitOf(bench, t, {}, ALONE_SECONDS);
    const sL = scan(r.L), sR = scan(r.R);
    const peak = Math.max(sL.peak, sR.peak);
    if (isLayered(t)) {
      layeredCount++;
      layeredPeak = Math.max(layeredPeak, peak);
      // A long one (a recipe may ring up to 10 s, its maxMs) gets a longer render before it counts as not ending.
      let quiet = r.track.activeCount() === 0 && rmsOf(r.L, ALONE_SECONDS - 0.25, ALONE_SECONDS) < 1e-6;
      if (!quiet) {
        const long = hitOf(bench, t, {}, LONG_SECONDS);
        quiet = long.track.activeCount() === 0 && rmsOf(long.L, LONG_SECONDS - 0.25, LONG_SECONDS) < 1e-6;
      }
      if (!sL.finite || !sR.finite || peak < 0.005 || peak >= 1 || !quiet) layeredBad.push(id + ' (peak ' + peak.toFixed(3) + (quiet ? '' : ', still sounding after ' + LONG_SECONDS + ' s') + ')');
      continue;
    }
    const lu = hitLoudness(r.L, r.R);
    const loudOk = lu >= oldLoudMin - 3 && lu <= oldLoudMax + 3;
    const peakOk = peak > 0.02 && peak <= oldPeak * Math.pow(10, 2 / 20);
    record(G, types[t].name + ': sounds, no louder than the old drums', sL.finite && sR.finite && peakOk && loudOk,
      'peak ' + peak.toFixed(3) + ' (old drums up to ' + oldPeak.toFixed(3) + '), loudness ' + lu.toFixed(1) + ' LUFS (old drums ' + oldLoudMin.toFixed(1) + ' to ' + oldLoudMax.toFixed(1) + ')');
    // The start: the first sample is silence and the first 8 rise under a third of the peak.
    let early = 0;
    for (let i = 0; i < 8; i++) early = Math.max(early, Math.abs(r.L[i]), Math.abs(r.R[i]));
    // The end: the voice is free, the last 0.25 s is silent, and the very last sound was tiny.
    const lastAt = Math.max(sL.last, sR.last);
    const lastJump = lastAt >= 0 ? Math.max(Math.abs(r.L[lastAt]), Math.abs(r.R[lastAt])) : 0;
    const tail = rmsOf(r.L, ALONE_SECONDS - 0.25, ALONE_SECONDS);
    const free = r.track.activeCount() === 0;
    record(G, types[t].name + ': starts without a click, falls silent and frees its voice',
      r.L[0] === 0 && r.R[0] === 0 && early <= peak / 3 && free && tail < 1e-6 && lastJump <= peak * 2e-3,
      'first 8 samples up to ' + (early / Math.max(peak, 1e-9)).toFixed(3) + ' of the peak, silent after ' + ((lastAt + 1) / PRINT_RATE).toFixed(2) + ' s, last sample ' + (lastJump / Math.max(peak, 1e-9)).toExponential(1) + ' of the peak' + (free ? '' : ', voice still busy'));
  }

  record(G, 'Item 145: every layered drum type alone makes sound, stays under full scale, falls silent and frees its voice', layeredBad.length === 0 && layeredCount > 0,
    layeredBad.length ? 'trouble: ' + layeredBad.join(', ') : layeredCount + ' layered types, loudest peak ' + layeredPeak.toFixed(3));

  // ---- every new type with every knob at both ends
  /** @type {string[]} */
  const bad = [];
  let worst = 0;
  for (let t = own; t < types.length; t++) {
    for (const knobs of [
      { tone: 0, snap: 0, color: 0, decay: 0.1, tune: -24, sweep: -48, sweepTime: 0.25 },
      { tone: 1, snap: 1, color: 1, decay: 4, tune: 24, sweep: 48, sweepTime: 4, drive: 1 },
      { tone: 1, snap: 1, color: 1, decay: 4, tune: -24, drive: 1, velPitch: 1, velDecay: -1, velTone: 1 },
    ]) {
      const r = hitOf(bench, t, knobs, EDGE_SECONDS, 0.3);
      const s = scan(r.L);
      worst = Math.max(worst, s.peak);
      if (!s.finite || s.peak > 2 || r.track.activeCount() !== 0 || rmsOf(r.L, EDGE_SECONDS - 0.25, EDGE_SECONDS) > 1e-6) bad.push(types[t].id + ' ' + JSON.stringify(knobs));
    }
  }
  record(G, 'Every new drum type with its knobs at both ends: finite, bounded, silent in the end', bad.length === 0,
    bad.length ? 'trouble: ' + bad.join('; ') : 'loudest sample ' + worst.toFixed(3));

  // ---- what a hit costs (one second of one hit, best of a few runs)
  /** @param {number} t @returns {number} ms */
  const cost = (t) => {
    let best = Infinity;
    for (let rep = 0; rep < 4; rep++) {
      const a = performance.now();
      hitOf(bench, t, { decay: 4 }, 1);
      best = Math.min(best, performance.now() - a);
    }
    return best;
  };
  let oldCost = 0;
  for (let t = 0; t < own; t++) oldCost = Math.max(oldCost, cost(t));
  let newCost = 0, newName = '';
  // Item 61's types only: the layered ones are measured on the voice count page (item 145).
  for (let t = own; t < types.length; t++) { if (isLayered(t)) continue; const c = cost(t); if (c > newCost) { newCost = c; newName = types[t].name; } }
  record(G, 'No new drum type costs much more than the costliest old one (1 s of one hit)', newCost <= oldCost * 1.6 + 0.5,
    'costliest new: ' + newName + ' ' + newCost.toFixed(2) + ' ms, costliest old ' + oldCost.toFixed(2) + ' ms (for 1 s of sound; a second has 1000 ms)');

  // ---- fingerprints
  const now = makeDrumPrints(bench);
  let then = null;
  try {
    const response = await fetch(new URL('./drumprint.recorded.json', import.meta.url), { cache: 'no-store' });
    if (response.ok) then = await response.json();
  } catch (err) {
    then = null;
  }
  for (const [kind, label] of [['types', 'Drum type'], ['kits', 'Kit']]) {
    const rec = then && then[kind] ? then[kind] : {};
    const mine = /** @type {any} */ (now)[kind];
    for (const id of Object.keys(mine)) {
      const c = comparePrints(mine[id], rec[id]);
      record(GP, label + ' ' + id + ' sounds as recorded', c.same, rec[id] ? (c.exact ? 'the same bit for bit' : c.same ? 'the same to within rounding' : 'differs: hash ' + mine[id].hash + ' was ' + rec[id].hash + ', worst ' + c.worst.toExponential(2)) : 'not recorded yet (record on purpose with GAME.debug.engineCheck.drumPrints())');
    }
  }
  return now;
}
