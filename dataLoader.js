// Fetches every data file in data/ once, and turns them into the one Defs object the store, the
// engine and the views share (song/defs.js buildDefs). Also hands back the raw files the engine
// needs as they are: the wavetable recipes and the tuning numbers.
import { buildDefs } from './song/defs.js';
import { setMusic } from './musicData.js';
import { setPlSnaps } from './uiState.js';

/** @typedef {import('./song/song.js').Defs} Defs */

/** The data files, by the name buildDefs reads them under. */
const FILES = {
  synthParams: 'synthParams.json',
  drumParams: 'drumParams.json',
  // The sampler's params and the built-in sounds of the sound bank (song format 6).
  samplerParams: 'samplerParams.json',
  sounds: 'sounds.json',
  effectParams: 'effectParams.json',
  limits: 'limits.json',
  wavetables: 'wavetables.json',
  presets: 'presets.json',
  tuning: 'tuning.json',
  // The synth's LFO shape library and the safe ranges of its Random button (both go into the Defs).
  lfoShapes: 'lfoShapes.json',
  randomize: 'randomize.json',
  // The piano roll's scales and chord shapes (kept in musicData.js; the chord shapes are also the
  // arpeggiator's Chord choices in the Defs).
  scales: 'scales.json',
  chords: 'chords.json',
  // The arpeggiator of synths and samplers (item 69).
  arp: 'arp.json',
  // Item 95: the playlist's snap menu (kept in uiState.js PL_SNAPS; not part of the Defs).
  playlistSnap: 'playlistSnap.json',
};

/** The folder (inside data/) of the preset packs by style (item 81). */
const PACKS = 'presetPacks/';

/**
 * @typedef {Object} LoadedData
 * @property {Defs} defs
 * @property {{wavetables: any, tuning: any}} engine   pass to new Engine({ data })
 * @property {any} tuning                               data/tuning.json
 * @property {Object<string, any>} raw                  every file as parsed
 */

/**
 * @param {string} file
 * @returns {Promise<any>}
 */
async function fetchJson(file) {
  const response = await fetch(new URL('./data/' + file, import.meta.url));
  if (!response.ok) throw new Error('data/' + file + ' could not be read (' + response.status + ')');
  return response.json();
}

/**
 * Item 145: a drum sound that is not in the game, for the audition page (tools/drum-audition.html).
 * It becomes one more drum type after the game's own, played by the layered drum voice
 * (engine/dsp/drumLayers.js; the recipe format is in ARCHITECTURE.md "Added for item 145").
 * @typedef {Object} DrumCandidate
 * @property {string} id       a type id no game drum type has
 * @property {string} [name]   its name in the Drum choice (the id when left out)
 * @property {string} [icon]   the drum symbol to draw (a pad id; "kick" when left out)
 * @property {any} recipe      the layered recipe
 */

/**
 * Adds candidate drum types to the raw data files, before the Defs are made from them: each is
 * appended to drumParams "types" (so a pad's Drum value can name it), to a "Candidates" family,
 * and to tuning engine.drums.pads as { model: 'layered', recipe }. Changes `raw` in place (it is
 * this load's own copy). The game never calls this.
 * @param {Object<string, any>} raw
 * @param {DrumCandidate[]} candidates
 * @returns {void}
 */
export function addDrumCandidates(raw, candidates) {
  const dp = raw.drumParams;
  const pads = raw.tuning && raw.tuning.engine && raw.tuning.engine.drums ? raw.tuning.engine.drums.pads : null;
  if (!dp || !pads) throw new Error('drum candidates: the drum data is not loaded');
  const taken = new Set([...(dp.pads || []).map((/** @type {any} */ p) => p.id), ...(dp.types || []).map((/** @type {any} */ t) => t.id), ...Object.keys(pads)]);
  dp.types = Array.isArray(dp.types) ? dp.types.slice() : [];
  dp.families = Array.isArray(dp.families) ? dp.families.slice() : [];
  /** @type {string[]} */
  const ids = [];
  for (const c of candidates) {
    if (!c || typeof c.id !== 'string' || c.id === '' || c.id === '__proto__') throw new Error('drum candidates: a candidate has no id');
    if (taken.has(c.id)) throw new Error('drum candidates: the id ' + c.id + ' is already a drum type (give it another id)');
    if (!c.recipe || typeof c.recipe !== 'object') throw new Error('drum candidates: ' + c.id + ' has no recipe');
    taken.add(c.id);
    ids.push(c.id);
    dp.types.push({ id: c.id, name: typeof c.name === 'string' && c.name ? c.name : c.id, icon: typeof c.icon === 'string' && c.icon ? c.icon : 'kick' });
    pads[c.id] = { model: 'layered', recipe: c.recipe };
  }
  if (ids.length) dp.families.push({ name: 'Candidates', types: ids });
}

/**
 * @param {{drumCandidates?: DrumCandidate[]}} [options]   drumCandidates: extra drum types for the
 *        audition page (see addDrumCandidates); the game passes nothing
 * @returns {Promise<LoadedData>}
 */
export async function loadData(options) {
  const names = Object.keys(FILES);
  const parsed = await Promise.all(names.map((name) => fetchJson(/** @type {any} */ (FILES)[name])));
  /** @type {Object<string, any>} */
  const raw = {};
  names.forEach((name, i) => { raw[name] = parsed[i]; });
  // The preset packs by style (item 81): data/presetPacks/index.json names the files, each file is
  // one style's sounds. buildDefs adds them after the sounds of presets.json.
  const index = await fetchJson(PACKS + 'index.json');
  const packFiles = Array.isArray(index.packs) ? index.packs.filter((/** @type {any} */ f) => typeof f === 'string') : [];
  raw.presetPacks = await Promise.all(packFiles.map((/** @type {string} */ f) => fetchJson(PACKS + f)));
  if (options && Array.isArray(options.drumCandidates) && options.drumCandidates.length) addDrumCandidates(raw, options.drumCandidates);
  setMusic(raw.scales, raw.chords);
  setPlSnaps(raw.playlistSnap);
  return {
    defs: buildDefs(raw),
    engine: { wavetables: raw.wavetables, tuning: raw.tuning },
    tuning: raw.tuning,
    raw,
  };
}
