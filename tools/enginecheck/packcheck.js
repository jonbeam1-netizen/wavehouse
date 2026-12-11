// The preset packs by style (item 81, data/presetPacks/): every sound of every pack
//   - is written correctly: its own id and name, a kind the loudness rule knows, only params the
//     synth has, every value inside its range, every modulation route from a real source to a
//     control that takes modulation, and the first four macros in use (Tone, Movement, Space,
//     Grit: see data/presetPacks/index.json);
//   - loads through a real patchLoad edit that keeps every value as written (nothing clamped);
//   - follows the loudness rule of the other presets (audit.js: one note near its kind's target,
//     three notes peaking under -1 dBFS) and has no click at a note's start or end;
//   - makes sound, with no sample at or over 0 dBFS when three keys are hit as hard as possible,
//     no DC, and silence after its release.
// The groups "Presets" and "Loudness" of the engine check walk the sounds of data/presets.json
// only; this group does the same work for the pack sounds, once, with a short rest after each
// sound so a long list does not pin a core (the address can set it: &rest=600, in ms).
// Silent: everything is made into memory (engine.renderOffline).
import { createSong, createTrack } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { TARGETS, presetLoudness, presetClicks } from './audit.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../engine/engine.js').Engine} Engine */

const TRACK = 't1';
/** The macros every pack sound must use, in this order: Tone, Movement, Space, Grit. */
const MACROS = ['macro1', 'macro2', 'macro3', 'macro4'];
/** The fewest sounds the packs must hold together, and the fewest styles. */
const MIN_SOUNDS = 80;
const MIN_STYLES = 3;
/** The rest after each sound, in ms (the address may say &rest=). */
const REST_MS = Math.max(0, Math.min(5000, Number(new URLSearchParams(location.search).get('rest') || 400) || 0));
/** A click is a step this many times the sound's own steepest step (the same limits as the Loudness group). */
const CLICK_START = 1.6;
const CLICK_END = 1.2;

/**
 * What is wrong with how one pack sound is written ('' = nothing).
 * @param {Defs} defs
 * @param {any} p   the preset as the pack file has it
 * @returns {string}
 */
export function packPresetFault(defs, p) {
  if (!p || typeof p !== 'object') return 'not an object';
  if (typeof p.id !== 'string' || !/^[a-z0-9-]+$/.test(p.id)) return 'bad id';
  if (typeof p.name !== 'string' || p.name.trim() === '' || p.name.length > 24) return 'bad name';
  if (p.kind !== 'synth') return 'kind is not synth';
  if (typeof (/** @type {any} */ (TARGETS)[p.tag]) !== 'number') return 'unknown kind of sound "' + p.tag + '"';
  if (!p.params || typeof p.params !== 'object') return 'no params';
  for (const id of Object.keys(p.params)) {
    const def = defs.synth.byId[id];
    if (!def) return 'unknown param ' + id;
    const v = p.params[id];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < def.min || v > def.max) return id + ' = ' + v + ' is outside ' + def.min + '..' + def.max;
    if (def.kind !== 'number' && Math.round(v) !== v) return id + ' = ' + v + ' is not a whole number';
  }
  if (!Array.isArray(p.mods)) return 'no mods list';
  const sources = defs.synth.sources.map((s) => s.id);
  /** @type {Object<string, boolean>} */
  const used = {};
  /** @type {Object<string, boolean>} */
  const ids = {};
  for (const m of p.mods) {
    if (!m || typeof m.id !== 'string' || ids[m.id]) return 'a route without its own id';
    ids[m.id] = true;
    if (!sources.includes(m.source)) return 'route ' + m.id + ': unknown source ' + m.source;
    const target = defs.synth.byId[m.target];
    if (!target || !target.mod) return 'route ' + m.id + ': ' + m.target + ' takes no modulation';
    if (typeof m.amount !== 'number' || Math.abs(m.amount) > 1) return 'route ' + m.id + ': amount ' + m.amount;
    if (m.via !== undefined && m.via !== '' && !sources.includes(m.via)) return 'route ' + m.id + ': unknown via ' + m.via;
    used[m.source] = true;
    if (m.via) used[m.via] = true;
  }
  for (const macro of MACROS) if (!used[macro]) return 'no route uses ' + macro;
  return '';
}

/**
 * Three keys, as hard as they can be hit, held past the attack, then the release: the loudest
 * sample, the DC and what is left in the last 0.1 s.
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {any} song   a song whose track TRACK has the sound
 * @param {any} p      the preset
 * @returns {Promise<{peak: number, dc: number, tail: number, finite: boolean}>}
 */
async function hardChord(engine, defs, song, p) {
  const bass = p.tag === 'bass';
  const amp = 'env' + (1 + Math.round(Number(p.params['voice.ampEnv']) || 0));
  const value = (/** @type {string} */ id) => (p.params[id] !== undefined ? p.params[id] : defs.synth.byId[id].default);
  const hold = Math.min(4, value(amp + '.attack') / 1000 + 0.6);
  const seconds = Math.min(9, hold + value(amp + '.release') / 1000 + 0.5);
  /** @type {any[]} */
  const events = [];
  for (const pitch of bass ? [36, 43, 48] : [57, 60, 64]) {
    events.push({ time: 0, type: 'noteOn', trackId: TRACK, pitch, vel: 1 });
    events.push({ time: hold, type: 'noteOff', trackId: TRACK, pitch });
  }
  const buffer = await engine.renderOffline(defs, song, events, seconds);
  let peak = 0;
  let finite = true;
  let dc = 0;
  let tail = 0;
  const tailFrom = buffer.length - Math.round(0.1 * buffer.sampleRate);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const d = buffer.getChannelData(ch);
    let sum = 0;
    for (let i = 0; i < d.length; i++) {
      const x = d[i];
      if (!Number.isFinite(x)) { finite = false; continue; }
      if (Math.abs(x) > peak) peak = Math.abs(x);
      sum += x;
      if (i >= tailFrom) tail += x * x;
    }
    dc = Math.max(dc, Math.abs(sum / d.length));
  }
  return { peak, dc, tail: Math.sqrt(tail / (buffer.numberOfChannels * Math.max(1, buffer.length - tailFrom))), finite };
}

/**
 * @param {Engine} engine
 * @param {{defs: Defs, raw: any}} data
 * @param {(group: string, name: string, pass: boolean, detail: string) => void} record
 * @param {(text: string) => void} say
 * @returns {Promise<void>}
 */
export async function checkPacks(engine, data, record, say) {
  const g = 'Preset packs (item 81)';
  const defs = data.defs;
  const packs = Array.isArray(data.raw.presetPacks) ? data.raw.presetPacks : [];
  const own = Array.isArray(data.raw.presets && data.raw.presets.synth) ? data.raw.presets.synth : [];
  const inDefs = defs.presets.synth.filter((p) => p.genre);
  const written = packs.reduce((/** @type {number} */ n, /** @type {any} */ pack) => n + (Array.isArray(pack.synth) ? pack.synth.length : 0), 0);
  record(g, 'The packs are read: at least ' + MIN_STYLES + ' styles and ' + MIN_SOUNDS + ' sounds, every one of them in the Defs with its style',
    packs.length >= MIN_STYLES && written >= MIN_SOUNDS && inDefs.length === written && defs.presets.genres.length === packs.length
    && packs.every((/** @type {any} */ pack, /** @type {number} */ i) => defs.presets.genres[i].id === pack.id && typeof pack.name === 'string' && pack.name !== ''),
    packs.map((/** @type {any} */ pack) => pack.id + ' ' + (Array.isArray(pack.synth) ? pack.synth.length : 0)).join(', ') + '; ' + inDefs.length + ' in the Defs');

  // Ids and names: no two sounds of the game share one.
  /** @type {Object<string, number>} */
  const ids = {};
  /** @type {Object<string, number>} */
  const names = {};
  for (const p of defs.presets.synth.concat(defs.presets.drums, defs.presets.sampler)) ids[p.id] = (ids[p.id] || 0) + 1;
  for (const p of own) names[String(p.name).toLowerCase()] = (names[String(p.name).toLowerCase()] || 0) + 1;
  for (const pack of packs) for (const p of pack.synth || []) names[String(p.name).toLowerCase()] = (names[String(p.name).toLowerCase()] || 0) + 1;
  const doubles = Object.keys(ids).filter((k) => ids[k] > 1).concat(Object.keys(names).filter((k) => names[k] > 1));
  record(g, 'No two sounds share an id or a name', doubles.length === 0, doubles.length ? doubles.join(', ') : Object.keys(names).length + ' names');

  for (const pack of packs) {
    for (const p of pack.synth || []) {
      say('Pack sound ' + p.name + '…');
      const target = /** @type {any} */ (TARGETS)[p.tag];
      const label = pack.name + ': ' + p.name + ' (' + p.tag + ') is written right, loads as written, sits near ' + target + ' LUFS, has no click, and stays under 0 dBFS';
      const fault = packPresetFault(defs, p);
      if (fault !== '') { record(g, label, false, fault); continue; }
      const song = createSong(defs);
      applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'synth', TRACK, 'Check', 0), index: 0 }, defs);
      if (applyEdit(song, { op: 'patchLoad', trackId: TRACK, params: p.params, mods: p.mods, lfos: p.lfos }, defs) === null) {
        record(g, label, false, 'patchLoad refused it');
        continue;
      }
      const kept = song.tracks[TRACK];
      const changed = Object.keys(p.params).filter((id) => kept.params[id] !== p.params[id]);
      const routes = kept.mods.length === p.mods.length && p.mods.every((/** @type {any} */ m, /** @type {number} */ i) => kept.mods[i].source === m.source && kept.mods[i].target === m.target && kept.mods[i].amount === m.amount);
      const loud = await presetLoudness(engine, defs, p);
      const click = await presetClicks(engine, defs, p);
      const hard = await hardChord(engine, defs, song, p);
      const peakDb = 20 * Math.log10(Math.max(1e-9, hard.peak));
      const pass = changed.length === 0 && routes
        && Math.abs(loud.single - target) <= TARGETS.window && loud.peak < -1
        && click.start <= CLICK_START && click.end <= CLICK_END
        && hard.finite && hard.peak > 0.003 && hard.peak < 1 && hard.dc < 0.01 && hard.tail < 1e-4;
      record(g, label, pass, (changed.length ? 'CHANGED BY THE LOAD: ' + changed.join(', ') + '; ' : '') + (routes ? '' : 'ROUTES CHANGED BY THE LOAD; ')
        + 'one note ' + loud.single.toFixed(1) + ' LUFS, three notes peak ' + loud.peak.toFixed(1) + ' dBFS, hit hard ' + peakDb.toFixed(1) + ' dBFS, click '
        + click.start.toFixed(2) + '/' + click.end.toFixed(2) + ', DC ' + hard.dc.toExponential(1) + ', tail ' + hard.tail.toExponential(1) + ', ' + p.mods.length + ' routes');
      if (REST_MS > 0) await new Promise((done) => setTimeout(done, REST_MS));
    }
  }
}
