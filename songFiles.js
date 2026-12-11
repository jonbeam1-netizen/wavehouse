// Saving and opening songs: song files (to send to a friend) and the song library in this browser.
// Glue at the root, because it touches browser storage and the clock (song/ must not).
//
// - A song file is JSON: a small header (what it is, the song format, the play-test number that wrote
//   it, the song name, when) and the song. Opening one always goes through song/validate.js.
// - Players' own sounds (song format 7) travel inside the file, so a song opens whole on another PC:
//   `sounds: { id: base64 of the canonical samples }` (engine/sounds/pcm.js). Base64 is a third
//   bigger than the samples: a 10-second stereo sound (1.92 MB) adds about 2.56 MB of text. Opening
//   checks every sound against the song's table (size and SHA-256); a wrong one is left out (it is
//   then "missing"), the song still opens. A sound this PC does not have is simply not in the file.
// - The library keeps a song's text only; the sounds are kept once each beside it (soundShelf.js),
//   and a saved song lists its sound ids in its library entry (LibraryEntry.sounds).
// - The library keeps songs in IndexedDB (one database, named after the game with a version), never in
//   localStorage (build rule 10 keeps that for settings). If IndexedDB is missing or blocked (private
//   windows), library.available is false and everything quietly does nothing.
// - Autosave saves the store's song a short while after the last change, and never throws into the game.
// No DOM building here: the screens make the download link and the file picker.
//
// Numbers come from data/files.json (pass it as `config`; left out, the same defaults are used).

import { FORMAT } from './song/song.js';
import { toBase64, fromBase64, bytesMatch, canHash } from './engine/sounds/pcm.js';
import { songFormatOf, openAnySong } from './song/validate.js';
import { GAME_NAME } from './version.js';

/** @typedef {import('./song/song.js').Song} Song */
/** @typedef {import('./song/song.js').Defs} Defs */

/** What a song file says it is. */
export const FILE_KIND = 'wavehouse-song';
/** The end of every song file name. */
export const FILE_EXT = '.wavehouse.json';
/** The browser library's database name (game name and library version). */
export const LIBRARY_DB = GAME_NAME.toLowerCase() + '-songs-v1';

/** The same numbers as data/files.json, used when no config is passed. */
export const FILES_DEFAULTS = Object.freeze({ autosaveDelayMs: 1500, autosaveMaxWaitMs: 10000, autosaveRetryMs: 5000, openTimeoutMs: 3000, maxFileBytes: 50000000 });

/**
 * @typedef {Object} OpenResult
 * @property {Song|null} song
 * @property {string} error  '' when fine, else 'notAFile' | 'newer' | 'failed' | 'broken' | 'tooBig' | 'missing' | 'unavailable'
 *                          ('failed': made with an older play-test and could not be brought up to date)
 * @property {null|{from: number, oldName: string, playtest: string, report: import('./song/convert.js').ConvertReport}} [converted]
 *                          set when the song was made with an older play-test (song format 6 or older) and was
 *                          converted (song/convert.js); it is renamed "<old name> (from 0.003)" and the screens
 *                          open it as a new copy, so the old one is never overwritten
 * @property {Object<string, string>} [fileSounds]  a song file's sounds section as it was read (id -> base64),
 *                          not checked yet: soundsFromFile checks them
 */

/**
 * A number from the config, or the default.
 * @param {any} config
 * @param {keyof typeof FILES_DEFAULTS} key
 * @returns {number}
 */
function num(config, key) {
  const v = config && config[key];
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : FILES_DEFAULTS[key];
}

// ---------------------------------------------------------------- song files

/**
 * The text of a song file.
 * @param {Song} song
 * @param {{ playtest: string, savedAt?: number }} info  savedAt in ms since 1970 (left out = now)
 * @param {Object<string, Uint8Array>} [sounds]   the canonical samples of the song's own sounds, by id
 *        (only ids of the song's table are written; left out = none)
 * @returns {string}
 */
export function songToFileText(song, info, sounds) {
  const savedAt = info && typeof info.savedAt === 'number' ? info.savedAt : Date.now();
  /** @type {Object<string, string>} */
  const section = {};
  const table = song.sounds || {};
  if (sounds) for (const id of Object.keys(sounds)) if (Object.prototype.hasOwnProperty.call(table, id)) section[id] = toBase64(sounds[id]);
  /** @type {Object<string, any>} */
  const out = {
    kind: FILE_KIND,
    format: FORMAT,
    playtest: info && typeof info.playtest === 'string' ? info.playtest : '',
    name: typeof song.name === 'string' ? song.name : '',
    savedAt: new Date(savedAt).toISOString(),
    song,
  };
  if (Object.keys(section).length > 0) out.sounds = section;
  return JSON.stringify(out);
}

/**
 * The samples of a song's own sounds that this PC has, for writing a song file.
 * @param {Song} song
 * @param {{read: (id: string) => Promise<Uint8Array|null>}|null|undefined} shelf   soundShelf.js
 * @returns {Promise<{sounds: Object<string, Uint8Array>, missing: string[]}>}  missing: ids not on this PC (left out of the file)
 */
export async function collectSounds(song, shelf) {
  /** @type {Object<string, Uint8Array>} */
  const sounds = {};
  /** @type {string[]} */
  const missing = [];
  for (const id of Object.keys(song.sounds || {})) {
    const bytes = shelf ? await shelf.read(id) : null;
    if (bytes && bytes.length === song.sounds[id].bytes) sounds[id] = bytes; else missing.push(id);
  }
  return { sounds, missing };
}

/**
 * Check a song file's sounds against the opened song's table: every one must decode, have the size
 * and the SHA-256 the table gives. Wrong ones are left out (bad), and so is anything not in the table.
 * @param {Object<string, string>|undefined} fileSounds   OpenResult.fileSounds
 * @param {Song} song   the song as opened (cleanSong)
 * @returns {Promise<{sounds: Object<string, Uint8Array>, bad: string[], missing: string[]}>}
 *          missing: sounds of the table the file does not carry
 */
export async function soundsFromFile(fileSounds, song) {
  /** @type {Object<string, Uint8Array>} */
  const sounds = {};
  /** @type {string[]} */
  const bad = [];
  /** @type {string[]} */
  const missing = [];
  const table = song.sounds || {};
  const section = fileSounds && typeof fileSounds === 'object' && !Array.isArray(fileSounds) ? fileSounds : {};
  for (const id of Object.keys(table)) {
    if (!Object.prototype.hasOwnProperty.call(section, id)) { missing.push(id); continue; }
    const bytes = typeof section[id] === 'string' && section[id].length <= Math.ceil(table[id].bytes / 3) * 4 ? fromBase64(section[id]) : null;
    if (bytes && canHash() && await bytesMatch(id, table[id], bytes)) sounds[id] = bytes; else bad.push(id);
  }
  return { sounds, bad, missing };
}

/**
 * A song from the text of a song file, checked and repaired by cleanSong.
 * A bare song (no header) is accepted too.
 * @param {any} text
 * @param {Defs} defs
 * @param {Object} [config]  data/files.json
 * @returns {OpenResult}
 */
export function songFromFileText(text, defs, config) {
  if (typeof text !== 'string') return { song: null, error: 'notAFile' };
  if (text.length > num(config, 'maxFileBytes')) return { song: null, error: 'tooBig' };
  let data;
  try { data = JSON.parse(text); } catch (err) { return { song: null, error: 'notAFile' }; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { song: null, error: 'notAFile' };
  let raw;
  /** @type {any} */
  let fileSounds;
  /** @type {any} */
  let playtest;
  if (data.kind === FILE_KIND) {
    if (typeof data.format === 'number' && data.format > FORMAT) return { song: null, error: 'newer' };
    raw = data.song;
    fileSounds = data.sounds;
    playtest = data.playtest;
  } else if (Array.isArray(data.trackOrder) && data.tracks && typeof data.tracks === 'object') {
    raw = data;
  } else {
    return { song: null, error: 'notAFile' };
  }
  if (songFormatOf(raw) > FORMAT) return { song: null, error: 'newer' };
  // A song of an older format is converted (song/convert.js) and then checked like any other.
  const opened = openAnySong(raw, defs, playtest);
  if (opened.song === null) return { song: null, error: opened.reason === 'failed' ? 'failed' : opened.reason === 'newer' ? 'newer' : 'broken' };
  const song = opened.song;
  /** @type {OpenResult} */
  const out = { song, error: '' };
  if (opened.converted) out.converted = opened.converted;
  if (fileSounds && typeof fileSounds === 'object' && !Array.isArray(fileSounds)) out.fileSounds = fileSounds;
  return out;
}

/**
 * A safe file name from a song name: no characters Windows or other systems refuse, not too long,
 * ending in .wavehouse.json.
 * @param {any} name
 * @returns {string}
 */
export function songFileName(name) {
  let s = String(typeof name === 'string' ? name : '');
  // Control characters and the characters file systems refuse.
  s = s.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.slice(0, 60).trim().replace(/[. ]+$/, '');
  if (s === '') s = 'song';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(s)) s += '-song';
  return s + FILE_EXT;
}

/**
 * The names of a set of files saved together (the stems, appSongs.js), made different from each
 * other the way a file system compares them (case ignored): a name already used gets " (2)",
 * " (3)" and so on, the first that is free.
 * @param {string[]} names  already safe for a file
 * @returns {string[]}
 */
export function distinctNames(names) {
  /** @type {Set<string>} every name given so far, in lower case */
  const taken = new Set();
  return names.map((n) => {
    let name = n;
    // Fable review, finding 8: counting each name was not enough ("Bass", "Bass", "Bass (2)" gave
    // "Bass (2)" twice); the next free number is looked for among every name given.
    for (let k = 2; taken.has(name.toLowerCase()); k++) name = n + ' (' + k + ')';
    taken.add(name.toLowerCase());
    return name;
  });
}

/**
 * What the "save as file" button needs: a file name and the file's contents.
 * @param {Song} song
 * @param {string} playtest
 * @param {Object<string, Uint8Array>} [sounds]   the song's own sounds' samples (collectSounds)
 * @returns {{ name: string, blob: Blob }}
 */
export function makeDownload(song, playtest, sounds) {
  const text = songToFileText(song, { playtest }, sounds);
  return { name: songFileName(song.name), blob: new Blob([text], { type: 'application/json' }) };
}

/**
 * Open a song from a File the player picked (File API only).
 * @param {any} file
 * @param {Defs} defs
 * @param {Object} [config]  data/files.json
 * @returns {Promise<OpenResult>}
 */
export async function readFile(file, defs, config) {
  try {
    if (!file || typeof file.text !== 'function') return { song: null, error: 'notAFile' };
    if (typeof file.size === 'number' && file.size > num(config, 'maxFileBytes')) return { song: null, error: 'tooBig' };
    const text = await file.text();
    return songFromFileText(text, defs, config);
  } catch (err) {
    return { song: null, error: 'broken' };
  }
}

// ---------------------------------------------------------------- the library (IndexedDB)

/**
 * @typedef {Object} LibraryEntry
 * @property {string} id
 * @property {string} name
 * @property {number} savedAt  ms since 1970
 * @property {number} bytes    size of the saved text (characters)
 * @property {string[]} sounds  ids of the song's own sounds (kept beside the song, soundShelf.js)
 */

/**
 * @typedef {Object} Library
 * @property {boolean} available               false: songs are not saved in this browser (no IndexedDB, or blocked)
 * @property {string} lastError                '' or a short reason from the last failed call
 * @property {() => Promise<LibraryEntry[]>} list     newest first
 * @property {(id: string, song: Song) => Promise<boolean>} save   overwrites a song with the same id
 * @property {(id: string, defs: Defs) => Promise<OpenResult>} load
 * @property {(id: string) => Promise<boolean>} remove
 * @property {() => string} newId
 * @property {() => void} close
 */

/**
 * @typedef {Object} LibraryOptions
 * @property {string} [playtest]       written into every saved song's header
 * @property {Object} [config]         data/files.json
 * @property {string} [dbName]         another database (the checks use their own)
 * @property {any} [indexedDB]         another IndexedDB (null: act as if there is none). Left out = the browser's
 * @property {() => number} [now]      the clock (ms since 1970). Left out = Date.now
 */

/**
 * Wait for an IndexedDB request.
 * @param {IDBRequest} req
 * @returns {Promise<any>}
 */
function done(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Wait for a transaction to finish.
 * @param {IDBTransaction} tx
 * @returns {Promise<void>}
 */
function finished(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('aborted'));
  });
}

/**
 * Open (or make) the database, or null when that is not possible within the time.
 * @param {any} idb
 * @param {string} name
 * @param {number} timeoutMs
 * @returns {Promise<IDBDatabase|null>}
 */
function openDb(idb, name, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    /** @param {IDBDatabase|null} db */
    const finish = (db) => {
      if (settled) { if (db) db.close(); return; }
      settled = true;
      clearTimeout(timer);
      resolve(db);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    try {
      const req = idb.open(name, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('songs')) db.createObjectStore('songs', { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        // Another tab wants to change or delete the database: let go of it.
        db.onversionchange = () => db.close();
        finish(db);
      };
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch (err) {
      finish(null); // SecurityError in some private windows
    }
  });
}

/**
 * Open the song library in this browser. Never rejects: when there is no usable storage, the library
 * has available = false and its calls do nothing.
 * @param {LibraryOptions} [options]
 * @returns {Promise<Library>}
 */
export async function openLibrary(options) {
  const o = options || {};
  const now = typeof o.now === 'function' ? o.now : () => Date.now();
  const playtest = typeof o.playtest === 'string' ? o.playtest : '';
  let idb = null;
  try {
    idb = o.indexedDB !== undefined ? o.indexedDB : (typeof indexedDB !== 'undefined' ? indexedDB : null);
  } catch (err) {
    idb = null;
  }
  const db = idb ? await openDb(idb, o.dbName || LIBRARY_DB, num(o.config, 'openTimeoutMs')) : null;
  let counter = 0;

  /** @type {Library} */
  const lib = {
    available: db !== null,
    lastError: db === null ? 'unavailable' : '',

    async list() {
      if (!db) return [];
      try {
        const tx = db.transaction('meta', 'readonly');
        /** @type {LibraryEntry[]} */
        const all = await done(tx.objectStore('meta').getAll());
        return all
          .map((m) => ({ id: m.id, name: m.name, savedAt: m.savedAt, bytes: m.bytes, sounds: Array.isArray(m.sounds) ? m.sounds.slice() : [] }))
          .sort((a, b) => (b.savedAt - a.savedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      } catch (err) {
        lib.lastError = 'list';
        return [];
      }
    },

    async save(id, song) {
      if (!db || typeof id !== 'string' || id === '') return false;
      try {
        // The text is made now, before anything waits, so later changes to the song do not leak in.
        const savedAt = now();
        const text = songToFileText(song, { playtest, savedAt });
        const tx = db.transaction(['meta', 'songs'], 'readwrite');
        tx.objectStore('songs').put({ id, text });
        tx.objectStore('meta').put({ id, name: typeof song.name === 'string' ? song.name : '', savedAt, bytes: text.length, sounds: Object.keys(song.sounds || {}) });
        await finished(tx);
        lib.lastError = '';
        return true;
      } catch (err) {
        lib.lastError = err && /** @type {any} */ (err).name === 'QuotaExceededError' ? 'full' : 'save';
        return false;
      }
    },

    async load(id, defs) {
      if (!db) return { song: null, error: 'unavailable' };
      try {
        const tx = db.transaction('songs', 'readonly');
        const rec = await done(tx.objectStore('songs').get(id));
        if (!rec) return { song: null, error: 'missing' };
        return songFromFileText(rec.text, defs, o.config);
      } catch (err) {
        lib.lastError = 'load';
        return { song: null, error: 'broken' };
      }
    },

    async remove(id) {
      if (!db) return false;
      try {
        const tx = db.transaction(['meta', 'songs'], 'readwrite');
        tx.objectStore('songs').delete(id);
        tx.objectStore('meta').delete(id);
        await finished(tx);
        return true;
      } catch (err) {
        lib.lastError = 'remove';
        return false;
      }
    },

    newId() {
      counter += 1;
      return 'song-' + now().toString(36) + '-' + counter.toString(36) + '-' + Math.random().toString(36).slice(2, 7);
    },

    close() {
      if (db) db.close();
    },
  };
  return lib;
}

// ---------------------------------------------------------------- autosave

/**
 * @typedef {Object} AutosaveStatus
 * @property {string} id            the library id the song is saved under
 * @property {boolean} available    false: nothing is saved in this browser
 * @property {boolean} dirty        changes not saved yet
 * @property {number} saves         how many saves were made
 * @property {number} lastSavedAt   ms since 1970, 0 = not yet
 * @property {string} lastError     '' or the library's reason
 */

/**
 * @typedef {Object} Autosave
 * @property {() => Promise<boolean>} flush   save now if anything changed (the screens call it on pagehide)
 * @property {(id: string) => void} setId     another song is open now: save it under this id from now on
 * @property {() => AutosaveStatus} status
 * @property {(() => void)} dispose
 */

/**
 * Save the store's song a short while after the last change (and at least every maxWaitMs while
 * changes keep coming). Never blocks, never throws into the game.
 * When opening another song: call flush() BEFORE the store gets the new song, then setId(newId)
 * after it (setId schedules a save, so a song opened from a file lands in the library too).
 * A save that fails keeps the changes marked as unsaved (status.dirty, status.lastError) and is tried
 * again after retryMs.
 * @param {{ library: Library, store: any, id: string, delayMs?: number, maxWaitMs?: number, retryMs?: number, config?: Object, onStatus?: (s: AutosaveStatus) => void }} o
 * @returns {Autosave}
 */
export function createAutosave(o) {
  const library = o.library;
  const store = o.store;
  const delayMs = typeof o.delayMs === 'number' ? o.delayMs : num(o.config, 'autosaveDelayMs');
  const maxWaitMs = typeof o.maxWaitMs === 'number' ? o.maxWaitMs : num(o.config, 'autosaveMaxWaitMs');
  const retryMs = typeof o.retryMs === 'number' ? o.retryMs : num(o.config, 'autosaveRetryMs');
  let id = o.id;
  let dirty = false;
  let firstDirtyAt = 0;
  /** @type {any} */ let timer = 0;
  let saves = 0;
  let lastSavedAt = 0;
  let lastError = library.available ? '' : 'unavailable';

  /** @returns {AutosaveStatus} */
  function status() {
    return { id, available: library.available, dirty, saves, lastSavedAt, lastError };
  }

  /** @returns {void} */
  function tell() {
    try { if (o.onStatus) o.onStatus(status()); } catch (err) { /* a screen's mistake must not stop saving */ }
  }

  /**
   * Save now, if anything changed.
   * @returns {Promise<boolean>} true when saved (or nothing to save)
   */
  function saveNow() {
    if (timer) { clearTimeout(timer); timer = 0; }
    if (!dirty) return Promise.resolve(true);
    dirty = false;
    firstDirtyAt = 0;
    if (!library.available) { lastError = 'unavailable'; tell(); return Promise.resolve(false); }
    let promise;
    try {
      promise = library.save(id, store.song);
    } catch (err) {
      promise = Promise.resolve(false);
    }
    return promise.then((ok) => {
      if (ok) { saves += 1; lastSavedAt = Date.now(); lastError = ''; } else failed(library.lastError || 'save');
      tell();
      return ok;
    }, () => { failed('save'); tell(); return false; });
  }

  /**
   * A save did not work: the song still has unsaved changes. Keep the reason readable and try again
   * a while later (unless a newer change has already set a sooner save).
   * @param {string} reason
   * @returns {void}
   */
  function failed(reason) {
    lastError = reason;
    dirty = true;
    if (!firstDirtyAt) firstDirtyAt = Date.now();
    if (!timer) timer = setTimeout(() => { timer = 0; saveNow(); }, retryMs);
  }

  /** Something changed: (re)start the wait. @returns {void} */
  function changed() {
    try {
      const t = Date.now();
      dirty = true;
      if (!firstDirtyAt) firstDirtyAt = t;
      if (timer) clearTimeout(timer);
      const wait = Math.max(0, Math.min(delayMs, firstDirtyAt + maxWaitMs - t));
      timer = setTimeout(() => { timer = 0; saveNow(); }, wait);
    } catch (err) {
      // never into the game
    }
  }

  const unsubscribe = store.subscribe(() => changed());

  return {
    flush: () => saveNow(),
    setId(next) {
      if (timer) { clearTimeout(timer); timer = 0; }
      dirty = false;
      firstDirtyAt = 0;
      id = next;
      changed();
    },
    status,
    dispose() {
      if (timer) { clearTimeout(timer); timer = 0; }
      unsubscribe();
    },
  };
}
