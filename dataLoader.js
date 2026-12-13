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

/** The folder (inside data/) of the new kits' layered drum sounds (item 145). */
const DRUM_RECIPES = 'drumRecipes/';
/** The pad knobs a layered drum's recipe can use (engine/dsp/drumLayers.js KNOB_NAMES). */
const LAYERED_KNOBS = ['tone', 'snap', 'color'];
/** Kinds of sound whose picker icon is fixed whatever pad the sound was made for ("for"): a crash
 *  made for the Bell pad (Drum & bass) still shows the cymbal (fix 5 of the 0.013 check). */
const KIND_ICONS = /** @type {Object<string, string>} */ ({ crashes: 'cymbal', rides: 'cymbal' });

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
 * Since the wiring step (item 145) the kept candidates are game drum types too (data/drumRecipes/):
 * a candidate whose id is already one of those layered types replaces it in place (its name and
 * recipe, at the same place in the list), so the page plays the candidate exactly as the builders
 * wrote it, without the kit's level match.
 * @param {Object<string, any>} raw
 * @param {DrumCandidate[]} candidates
 * @returns {void}
 */
export function addDrumCandidates(raw, candidates) {
  const dp = raw.drumParams;
  const pads = raw.tuning && raw.tuning.engine && raw.tuning.engine.drums ? raw.tuning.engine.drums.pads : null;
  if (!dp || !pads) throw new Error('drum candidates: the drum data is not loaded');
  const taken = new Set([...(dp.pads || []).map((/** @type {any} */ p) => p.id), ...(dp.padTypes || []).map((/** @type {any} */ p) => p.id), ...(dp.types || []).map((/** @type {any} */ t) => t.id), ...Object.keys(pads)]);
  dp.types = Array.isArray(dp.types) ? dp.types.slice() : [];
  dp.families = Array.isArray(dp.families) ? dp.families.slice() : [];
  // Fix 2 of the 0.013 check: a layered drum reacts only to the knobs its recipe names. Each one it
  // does not name gets an empty knob name, which dims that knob on the pad as for the old drums.
  dp.padLabels = Object.assign({}, dp.padLabels && typeof dp.padLabels === 'object' ? dp.padLabels : {});
  /** @type {string[]} */
  const ids = [];
  for (const c of candidates) {
    if (!c || typeof c.id !== 'string' || c.id === '' || c.id === '__proto__') throw new Error('drum candidates: a candidate has no id');
    if (!c.recipe || typeof c.recipe !== 'object') throw new Error('drum candidates: ' + c.id + ' has no recipe');
    const wired = Object.prototype.hasOwnProperty.call(pads, c.id) && pads[c.id] && pads[c.id].model === 'layered';
    if (wired) {
      const at = dp.types.findIndex((/** @type {any} */ t) => t && t.id === c.id);
      if (at >= 0) dp.types[at] = Object.assign({}, dp.types[at], { name: typeof c.name === 'string' && c.name ? c.name : c.id });
      pads[c.id] = { model: 'layered', recipe: c.recipe };
      ids.push(c.id);
      continue;
    }
    if (taken.has(c.id)) throw new Error('drum candidates: the id ' + c.id + ' is already a drum type (give it another id)');
    taken.add(c.id);
    ids.push(c.id);
    dp.types.push({ id: c.id, name: typeof c.name === 'string' && c.name ? c.name : c.id, icon: typeof c.icon === 'string' && c.icon ? c.icon : 'kick' });
    pads[c.id] = { model: 'layered', recipe: c.recipe };
  }
  if (ids.length) dp.families.push({ name: 'Candidates', types: ids });
}

/**
 * Item 145: the game's layered drum sounds, one file per new kit (data/drumRecipes/, see its
 * index.json). Every sound becomes one more drum type after those of drumParams "types", in file
 * order then sound order (a pad's Drum value is a number in that list, so it only grows at the end),
 * each kit's sounds one family named after the kit (item 146: each type with the sound's "kind" and
 * the file's kit style), and tuning engine.drums.pads gets
 * { model: 'layered', recipe } with the file's gainDb added to the recipe's own. Changes `raw` in place.
 * Item 144: every sound is also a built-in sound of the Browser's Drum hits (data/sounds.json gets
 * one entry per sound, after its own: id "drum-<sound id>", made as one hit of that drum type, with
 * its kind and its kit's style; browserOnly, so the sampler's sound list keeps its short list).
 * @param {Object<string, any>} raw
 * @param {any[]} kits   the parsed kit files
 * @returns {void}
 */
export function addDrumKits(raw, kits) {
  const dp = raw.drumParams;
  const pads = raw.tuning && raw.tuning.engine && raw.tuning.engine.drums ? raw.tuning.engine.drums.pads : null;
  if (!dp || !pads) throw new Error('drum kits: the drum data is not loaded');
  const taken = new Set([...(dp.pads || []).map((/** @type {any} */ p) => p.id), ...(dp.padTypes || []).map((/** @type {any} */ p) => p.id), ...(dp.types || []).map((/** @type {any} */ t) => t.id), ...Object.keys(pads)]);
  dp.types = Array.isArray(dp.types) ? dp.types.slice() : [];
  dp.families = Array.isArray(dp.families) ? dp.families.slice() : [];
  // Item 144: the Browser's sounds of these drums (one hit on the first pad; the pad's knobs are at
  // their defaults and the hit is scaled to the sound bank's peak, so which pad does not matter).
  const snd = raw.sounds && typeof raw.sounds === 'object' ? raw.sounds : null;
  const hitPad = Array.isArray(dp.pads) && dp.pads[0] && typeof dp.pads[0].id === 'string' ? dp.pads[0].id : '';
  /** @type {any[]} */
  const hits = [];
  const soundIds = new Set(snd && Array.isArray(snd.sounds) ? snd.sounds.map((/** @type {any} */ x) => x && x.id) : []);
  for (const kit of kits) {
    const gain = kit && typeof kit.gainDb === 'number' && Number.isFinite(kit.gainDb) ? kit.gainDb : 0;
    /** @type {string[]} */
    const ids = [];
    for (const s of kit && Array.isArray(kit.sounds) ? kit.sounds : []) {
      if (!s || typeof s.id !== 'string' || s.id === '' || s.id === '__proto__' || taken.has(s.id)) throw new Error('drum kits: a sound has no id or one that is taken (' + (s && s.id) + ')');
      if (!s.recipe || typeof s.recipe !== 'object') throw new Error('drum kits: ' + s.id + ' has no recipe');
      taken.add(s.id);
      ids.push(s.id);
      // Item 146: its kind of sound (the Drum picker's heading) and its file's kit style.
      dp.types.push({
        id: s.id, name: typeof s.name === 'string' && s.name ? s.name : s.id, icon: Object.prototype.hasOwnProperty.call(KIND_ICONS, s.kind) ? KIND_ICONS[s.kind] : typeof s.for === 'string' && s.for ? s.for : 'kick',
        kind: typeof s.kind === 'string' ? s.kind : '', style: kit.kit && typeof kit.kit.style === 'string' && kit.kit.style ? kit.kit.style : 'old',
      });
      const hitId = 'drum-' + s.id;
      if (snd && hitPad && !soundIds.has(hitId)) {
        soundIds.add(hitId);
        hits.push({
          id: hitId, name: typeof s.name === 'string' && s.name ? s.name : s.id, group: 'Drums', kind: typeof s.kind === 'string' ? s.kind : '',
          style: kit.kit && typeof kit.kit.style === 'string' && kit.kit.style ? kit.kit.style : 'old', browserOnly: true, root: 60,
          make: { from: 'drum', pad: hitPad, drum: s.id },
        });
      }
      const usedKnobs = new Set((Array.isArray(s.recipe.knobs) ? s.recipe.knobs : []).map((/** @type {any} */ k) => k && k.knob));
      /** @type {Object<string, string[]>} */
      const unused = {};
      for (const k of LAYERED_KNOBS) if (!usedKnobs.has(k)) unused[k] = ['', ''];
      if (Object.keys(unused).length) dp.padLabels[s.id] = unused;
      const own = typeof s.recipe.gainDb === 'number' ? s.recipe.gainDb : 0;
      pads[s.id] = { model: 'layered', recipe: gain === 0 ? s.recipe : Object.assign({}, s.recipe, { gainDb: Math.round((own + gain) * 100) / 100 }) };
    }
    // Item 149 stage 3: a file whose kit name is already a family's (a new crash of a fresh kit)
    // joins that family: its sounds show under the same caption in the Drum list.
    const fam = kit.kit && typeof kit.kit.name === 'string' ? kit.kit.name : 'New kit';
    const same = dp.families.find((/** @type {any} */ f) => f && f.name === fam && Array.isArray(f.types));
    if (ids.length && same) same.types = same.types.concat(ids);
    else if (ids.length) dp.families.push({ name: fam, types: ids });
  }
  if (snd && hits.length) raw.sounds = Object.assign({}, snd, { sounds: (Array.isArray(snd.sounds) ? snd.sounds : []).concat(hits) });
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
  // Item 145: the new kits' layered drum sounds (data/drumRecipes/index.json names the files).
  const drumIndex = await fetchJson(DRUM_RECIPES + 'index.json');
  const drumFiles = Array.isArray(drumIndex.files) ? drumIndex.files.filter((/** @type {any} */ f) => typeof f === 'string') : [];
  addDrumKits(raw, await Promise.all(drumFiles.map((/** @type {string} */ f) => fetchJson(DRUM_RECIPES + f))));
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
