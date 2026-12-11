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

/** @returns {Promise<LoadedData>} */
export async function loadData() {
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
  setMusic(raw.scales, raw.chords);
  setPlSnaps(raw.playlistSnap);
  return {
    defs: buildDefs(raw),
    engine: { wavetables: raw.wavetables, tuning: raw.tuning },
    tuning: raw.tuning,
    raw,
  };
}
