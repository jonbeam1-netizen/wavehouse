// The player's own presets, "My sounds" (item 22 L). A synth or a sampler sound the player saved
// with "Save as my preset", kept on this PC, never in the song. Plain data and storage only: no page
// access, no sound. appMine.js does the work for the screens, view/myPresetsList.js draws the list.
//
// Where they are kept: a second localStorage entry of its own, "wavehouse.mine.v1", beside the one
// settings entry (save.js, build rule 10). Why a second entry: a synth preset holds every param of
// the synth (about 5 to 8 KB of text with its routes and LFO shapes), so a full list is up to about
// 2 MB, while the settings entry is read and written whole on every volume or window move. Kept
// apart, a long list never slows those small saves down, and a full storage can only refuse a new
// preset, never the settings. Its own format number (v1) does not follow the settings' version, so
// a new play-test never forgets the player's sounds.
//
// Never trust what is read: every preset (from storage or from a file) is checked by the song's own
// rules, the same edit a load makes (patchLoad, song/edits.js) applied to a scratch instrument. One
// that does not pass is left out. What is kept is what that instrument then holds: every param of
// its kind, in range, so a preset sounds the same after a later play-test adds params with defaults.
//
// Loading one into a song is a normal preset load (app.js patchEdit): the whole patch and its name
// travel in that edit, so a friend who does not have the preset on their PC still hears it and sees
// its name. Its id in the song is "mine:<id>" (view/soundBank.js MINE).

import { createSong, createTrack, copyPlain } from './song/song.js';
import { applyEdit } from './song/edits.js';

/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./song/song.js').Track} Track */

/** The storage entry (its own format number; see the header). */
export const MINE_KEY = 'wavehouse.mine.v1';

/** What a preset file says it is. */
export const MINE_FILE_KIND = 'wavehouse-presets';

/** The format of the entry and of a preset file. */
export const MINE_FORMAT = 1;

/** The end of a preset file's name. */
export const MINE_FILE_EXT = '.whpreset.json';

/** The kinds of instrument a preset of one's own can be. */
export const MINE_KINDS = Object.freeze(['synth', 'sampler']);

/** data/files.json "myPresets", with the values used when the file has none. */
export const MINE_DEFAULTS = Object.freeze({ maxCount: 200, maxNameLength: 40, maxStoreBytes: 2000000, maxFileBytes: 4000000 });

/**
 * One preset of the player's own.
 * @typedef {Object} MyPreset
 * @property {string} id        its own id (letters and digits; in the song it is "mine:<id>")
 * @property {string} name
 * @property {'synth'|'sampler'} kind
 * @property {string} tag       the kind of sound it came from ("bass", "lead"...), '' for none
 * @property {Object<string, number>} params   every param of its kind
 * @property {any[]} mods       a synth's modulation routes ([] for a sampler)
 * @property {any[]} lfos       a synth's LFO shapes ([] for a sampler)
 * @property {Object<string, string>} [macroNames]  item 134: a synth's macro names ({macroId: name});
 *                              left out when no macro has a name of its own
 * @property {any[]} [curves]   item 135: a synth's drawn Velocity and Note curves (as track.curves);
 *                              left out when they are the plain ones (straight lines), so a sound
 *                              without drawn curves is kept as before, and old ones still open
 * @property {{kind: 'builtin', id: string}|null} sound   a sampler's built-in sound (null: keep the sampler's own)
 * @property {string} savedAt   when it was saved (ISO time), '' when not known
 */

/**
 * The numbers, from data/files.json "myPresets" where it has them.
 * @param {any} [config]   data/files.json (or its "myPresets" part)
 * @returns {typeof MINE_DEFAULTS}
 */
export function mineLimits(config) {
  const raw = config && typeof config === 'object' ? (config.myPresets && typeof config.myPresets === 'object' ? config.myPresets : config) : {};
  /** @type {any} */
  const out = Object.assign({}, MINE_DEFAULTS);
  for (const k of Object.keys(MINE_DEFAULTS)) if (typeof raw[k] === 'number' && raw[k] > 0) out[k] = Math.floor(raw[k]);
  return out;
}

/**
 * A name as it is kept: trimmed, one line, no control characters, at most `max` letters. '' when
 * nothing is left.
 * @param {any} raw
 * @param {number} [max]
 * @returns {string}
 */
export function cleanName(raw, max) {
  if (typeof raw !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const one = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return one.slice(0, max || MINE_DEFAULTS.maxNameLength).trim();
}

/**
 * A fresh id that no preset in the list has.
 * @param {MyPreset[]} list
 * @returns {string}
 */
export function newMineId(list) {
  const taken = new Set(list.map((p) => p.id));
  for (;;) {
    const id = Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
    if (!taken.has(id)) return id;
  }
}

/** @param {any} v @returns {boolean} */
function isMineId(v) {
  return typeof v === 'string' && /^[a-z0-9]{1,24}$/.test(v);
}

/**
 * Checks one preset by the song's rules and returns it as it is kept, or null when it does not
 * pass. The params, routes, LFO shapes and sound are what a scratch instrument of its kind holds
 * after the same edit a load makes (patchLoad), so nothing a song would refuse is ever kept.
 * @param {any} raw
 * @param {Defs} defs
 * @param {any} [config]   data/files.json (the name's length)
 * @returns {MyPreset|null}
 */
export function cleanPreset(raw, defs, config) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const kind = raw.kind;
  if (kind !== 'synth' && kind !== 'sampler') return null;
  const name = cleanName(raw.name, mineLimits(config).maxNameLength);
  if (!name) return null;
  if (raw.params !== undefined && (!raw.params || typeof raw.params !== 'object' || Array.isArray(raw.params))) return null;
  try {
    const song = createSong(defs);
    const tid = '~mine';
    if (applyEdit(song, { op: 'trackAdd', track: createTrack(defs, kind, tid, 'Mine', 0) }, defs) === null) return null;
    // The plain curves a new instrument has, to tell drawn ones from them (item 135).
    const plainCurves = JSON.stringify(song.tracks[tid].curves || []);
    /** @type {any} */
    const edit = { op: 'patchLoad', trackId: tid, params: copyPlain(raw.params || {}) };
    if (kind === 'synth') {
      if ((raw.mods !== undefined && !Array.isArray(raw.mods)) || (raw.lfos !== undefined && !Array.isArray(raw.lfos))) return null;
      edit.mods = Array.isArray(raw.mods) ? copyPlain(raw.mods) : [];
      edit.lfos = Array.isArray(raw.lfos) ? copyPlain(raw.lfos) : [];
      // Item 134: the macros' names (the same edit checks them; a sound saved before has none).
      if (raw.macroNames !== undefined && (!raw.macroNames || typeof raw.macroNames !== 'object' || Array.isArray(raw.macroNames))) return null;
      edit.macroNames = raw.macroNames ? copyPlain(raw.macroNames) : {};
      // Item 135: the drawn Velocity and Note curves (the same edit checks them; left out = plain).
      if (raw.curves !== undefined && !Array.isArray(raw.curves)) return null;
      if (Array.isArray(raw.curves)) edit.curves = copyPlain(raw.curves);
    } else {
      if (raw.mods !== undefined && !(Array.isArray(raw.mods) && raw.mods.length === 0)) return null;
      if (raw.lfos !== undefined && !(Array.isArray(raw.lfos) && raw.lfos.length === 0)) return null;
      if (raw.curves !== undefined && !(Array.isArray(raw.curves) && raw.curves.length === 0)) return null;
      // A sampler's sound: only a built-in one is kept (a sound file loaded into a song stays in
      // that song). null or left out: the sampler keeps its own sound when it is loaded.
      if (raw.sound !== undefined && raw.sound !== null) {
        if (!raw.sound || raw.sound.kind !== 'builtin') return null;
        edit.sound = { kind: 'builtin', id: raw.sound.id };
      }
    }
    if (applyEdit(song, edit, defs) === null) return null;
    const t = song.tracks[tid];
    if (!t) return null;
    const tag = typeof raw.tag === 'string' && /^[A-Za-z0-9 _-]{1,24}$/.test(raw.tag) ? raw.tag : '';
    /** @type {MyPreset} */
    const kept = {
      id: isMineId(raw.id) ? raw.id : '',
      name,
      kind,
      tag,
      params: copyPlain(t.params),
      mods: kind === 'synth' ? copyPlain(t.mods) : [],
      lfos: kind === 'synth' ? copyPlain(t.lfos) : [],
      sound: kind === 'sampler' && edit.sound && t.sound && t.sound.kind === 'builtin' ? { kind: 'builtin', id: t.sound.id } : null,
      savedAt: typeof raw.savedAt === 'string' && raw.savedAt.length <= 40 ? raw.savedAt : '',
    };
    // Kept only when a macro has a name, so a sound without names is stored as before.
    if (kind === 'synth' && t.macroNames && Object.keys(t.macroNames).length) kept.macroNames = copyPlain(t.macroNames);
    // The same for drawn curves: kept only when one is not the plain line.
    if (kind === 'synth' && Array.isArray(t.curves) && JSON.stringify(t.curves) !== plainCurves) kept.curves = copyPlain(t.curves);
    return kept;
  } catch (err) {
    return null;
  }
}

/**
 * A preset of the player's own made from an instrument as it is now.
 * @param {Track} track
 * @param {string} name
 * @param {Defs} defs
 * @param {{tag?: string, id?: string, config?: any, now?: number}} [opts]
 * @returns {{preset: MyPreset|null, soundLeft: boolean}}   soundLeft: a sampler plays a loaded sound
 *          file, which stays in its song (the preset keeps the sampler's settings only)
 */
export function presetFromTrack(track, name, defs, opts) {
  const o = opts || {};
  if (!track || (track.kind !== 'synth' && track.kind !== 'sampler')) return { preset: null, soundLeft: false };
  const builtin = track.kind === 'sampler' && !!track.sound && track.sound.kind === 'builtin';
  const soundLeft = track.kind === 'sampler' && !!track.sound && track.sound.kind !== 'builtin';
  const raw = {
    id: o.id || '', name, kind: track.kind, tag: o.tag || '',
    params: track.params, mods: track.kind === 'synth' ? track.mods : [], lfos: track.kind === 'synth' ? track.lfos : [],
    macroNames: track.kind === 'synth' && track.macroNames ? track.macroNames : undefined,
    curves: track.kind === 'synth' && Array.isArray(track.curves) ? track.curves : undefined,
    sound: builtin && track.sound ? { kind: 'builtin', id: track.sound.id } : null,
    savedAt: new Date(typeof o.now === 'number' ? o.now : Date.now()).toISOString(),
  };
  return { preset: cleanPreset(raw, defs, o.config), soundLeft };
}

/**
 * The text of a list as it is kept in storage or written to a file.
 * @param {MyPreset[]} list
 * @param {boolean} [file]   a file (with its header) rather than the storage entry
 * @returns {string}
 */
export function mineToText(list, file) {
  const body = { kind: MINE_FILE_KIND, format: MINE_FORMAT, presets: list.map((p) => copyPlain(p)) };
  return file ? JSON.stringify(body, null, 1) : JSON.stringify(body);
}

/**
 * A list read back from text (the storage entry or a file). Every preset is checked (cleanPreset);
 * the ones that do not pass are counted, not kept. Ids are made new where missing or taken twice.
 * @param {string} text
 * @param {Defs} defs
 * @param {any} [config]
 * @returns {{presets: MyPreset[], refused: number, error: ''|'broken'|'notPresets'|'newer'|'empty'}}
 */
export function mineFromText(text, defs, config) {
  /** @type {any} */
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { presets: [], refused: 0, error: 'broken' };
  }
  // A file of one preset may be the bare preset; a list is the normal shape.
  /** @type {any[]} */
  let items;
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.kind === MINE_FILE_KIND) {
    if (typeof raw.format !== 'number' || raw.format < 1) return { presets: [], refused: 0, error: 'notPresets' };
    if (raw.format > MINE_FORMAT) return { presets: [], refused: 0, error: 'newer' };
    if (!Array.isArray(raw.presets)) return { presets: [], refused: 0, error: 'notPresets' };
    items = raw.presets;
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw) && (raw.kind === 'synth' || raw.kind === 'sampler') && raw.params) {
    items = [raw];
  } else {
    return { presets: [], refused: 0, error: 'notPresets' };
  }
  const lim = mineLimits(config);
  /** @type {MyPreset[]} */
  const presets = [];
  let refused = 0;
  const seen = new Set();
  for (const item of items.slice(0, lim.maxCount * 4)) {
    const p = cleanPreset(item, defs, config);
    if (!p) { refused++; continue; }
    if (!p.id || seen.has(p.id)) p.id = newMineId(presets);
    seen.add(p.id);
    presets.push(p);
  }
  refused += Math.max(0, items.length - lim.maxCount * 4);
  if (presets.length === 0 && refused === 0) return { presets, refused, error: 'empty' };
  return { presets, refused, error: '' };
}

/**
 * The player's presets as kept on this PC. A missing, broken or blocked entry gives an empty list.
 * @param {Defs} defs
 * @param {{getItem: (k: string) => string|null}|null} [storage]   localStorage (a stand-in in the checks)
 * @param {any} [config]
 * @returns {MyPreset[]}
 */
export function loadMine(defs, storage, config) {
  try {
    const s = storage === undefined ? globalThis.localStorage : storage;
    if (!s) return [];
    const text = s.getItem(MINE_KEY);
    if (!text) return [];
    return mineFromText(text, defs, config).presets.slice(0, mineLimits(config).maxCount);
  } catch (err) {
    return [];
  }
}

/**
 * Keeps the list on this PC. Says why when it could not: 'tooBig' (over data/files.json's
 * maxStoreBytes) or 'blocked' (the browser refused: storage off or full).
 * @param {MyPreset[]} list
 * @param {{setItem: (k: string, v: string) => void}|null} [storage]
 * @param {any} [config]
 * @returns {''|'tooBig'|'blocked'}
 */
export function saveMine(list, storage, config) {
  const text = mineToText(list, false);
  if (text.length > mineLimits(config).maxStoreBytes) return 'tooBig';
  try {
    const s = storage === undefined ? globalThis.localStorage : storage;
    if (!s) return 'blocked';
    s.setItem(MINE_KEY, text);
    return '';
  } catch (err) {
    return 'blocked';
  }
}

/**
 * Reads a preset file the player picked. Never trusted: too big, not text, not presets, or nothing
 * that passes is refused (`error`), and each preset that does not pass is counted in `refused`.
 * @param {any} file   a File (or anything with size and text())
 * @param {Defs} defs
 * @param {any} [config]
 * @returns {Promise<{presets: MyPreset[], refused: number, error: ''|'notAFile'|'tooBig'|'broken'|'notPresets'|'newer'|'empty'}>}
 */
export async function readPresetFile(file, defs, config) {
  try {
    if (!file || typeof file.text !== 'function') return { presets: [], refused: 0, error: 'notAFile' };
    if (typeof file.size === 'number' && file.size > mineLimits(config).maxFileBytes) return { presets: [], refused: 0, error: 'tooBig' };
    return mineFromText(await file.text(), defs, config);
  } catch (err) {
    return { presets: [], refused: 0, error: 'broken' };
  }
}

/**
 * A name that is not taken in the list for that kind ("Name", then "Name 2", "Name 3"...).
 * @param {MyPreset[]} list
 * @param {string} name
 * @param {string} kind
 * @param {string} [except]   an id to leave out (the preset being renamed)
 * @param {number} [max]
 * @returns {string}
 */
export function freeMineName(list, name, kind, except, max) {
  const taken = new Set(list.filter((p) => p.kind === kind && p.id !== except).map((p) => p.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) {
    const tail = ' ' + n;
    const cand = name.slice(0, (max || MINE_DEFAULTS.maxNameLength) - tail.length) + tail;
    if (!taken.has(cand.toLowerCase())) return cand;
  }
}

/**
 * The file name a preset (or the whole list) is saved under: its name with only safe letters.
 * @param {string} name
 * @returns {string}
 */
export function mineFileName(name) {
  const safe = String(name || '').replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, ' ').slice(0, 40) || 'My sounds';
  return safe + MINE_FILE_EXT;
}
