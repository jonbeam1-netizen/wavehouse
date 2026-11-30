// Players' own sounds on this PC (song format 7): the samples beside the songs. Glue at the root,
// because it touches browser storage, the audio decoder and crypto (song/ must not).
//
// - The song only names a sound and describes it (song.sounds[id]); the samples live here, in the
//   canonical form of engine/sounds/pcm.js (16-bit, own rate up to 48000, 1 or 2 channels).
// - Kept in IndexedDB (its own database, SOUNDS_DB, beside the song library's), keyed by the sound's
//   id (the first 32 hex digits of its SHA-256), never in localStorage (build rule 10 keeps that
//   for settings). Without IndexedDB (a private window) sounds last for this visit only.
// - A sound that comes from anywhere but this PC's own decoder (a friend, a song file) is checked
//   before it is kept: its size and its SHA-256 must be what the song's table says (receive).
// - decodeSoundFile turns a file the player picked into the canonical form, or a sentence saying why
//   not. Only the player who loads a file ever decodes it.
// - soundStates says, for the screens, which sounds of a song are here, coming, missing or failed.
// No DOM building here: the screens make the file picker and show the sentences.

import { canonicalFromChannels, entryForPcm, bytesMatch, pcmBytes, pcmFromBytes, canHash, bytesText } from './engine/sounds/pcm.js';
import { soundUsers } from './song/song.js';
import { GAME_NAME } from './version.js';

/** @typedef {import('./song/song.js').Song} Song */
/** @typedef {import('./song/song.js').SoundEntry} SoundEntry */
/** @typedef {import('./engine/sounds/pcm.js').Pcm} Pcm */

/** The sounds' database name (game name and its own version). */
export const SOUNDS_DB = GAME_NAME.toLowerCase() + '-sounds-v1';

/** The biggest file decodeSoundFile reads at all (a 10-second sound is far smaller in any format). */
export const MAX_READ_BYTES = 40000000;

/** The sentences the screens show about loaded sounds (plain words; some are made by functions). */
export const SOUND_TEXT = Object.freeze({
  notSound: 'This file could not be read as a sound. Try a WAV, MP3, OGG or FLAC file.',
  noHash: 'Sounds can only be loaded on the game’s https page (or on localhost): this page cannot check them.',
  songFull: 'This song already holds as many loaded sounds as it can. Remove one you do not use first.',
  songFullBytes: 'This song’s loaded sounds would be too big together. Remove one you do not use first.',
  notShared: 'The host does not take sounds from friends, so the others will not hear this sound. You can still use it yourself.',
  missing: 'Missing sound: a friend loaded it, and it is not on this PC yet.',
  missingDeclined: 'Missing sound: you chose not to take sounds from friends. Turn it on in the settings to hear it.',
  missingNotShared: 'Missing sound: the host of this room does not pass sounds on.',
  failed: 'This sound did not arrive whole. Switch "take sounds from friends" off and on again to try once more.',
  notKept: 'Sounds cannot be kept in this browser (private window or storage blocked): they last for this visit only.',
});

/**
 * The sentence for a file too big to read at all.
 * @param {number} bytes
 * @param {number} seconds   the limit
 * @returns {string}
 */
export function tooBigFileText(bytes, seconds) {
  return 'This file is ' + bytesText(bytes) + '. A sound can be at most ' + seconds + ' seconds, and a file that big is longer than that.';
}

/**
 * The sentence for a sound that cannot be removed because it is used.
 * @param {string[]} names   the instruments (and pads) that play it
 * @returns {string}
 */
export function inUseText(names) {
  return 'This sound is still played by ' + names.join(', ') + '. Give ' + (names.length === 1 ? 'it' : 'them') + ' another sound first.';
}

// ---------------------------------------------------------------- reading a file

/**
 * The sample rate a WAV file says it has, and how long its samples are in seconds, or null when the
 * bytes are not a WAV file this can read the header of.
 * @param {ArrayBuffer} buf
 * @returns {{rate: number, seconds: number}|null}
 */
export function wavInfo(buf) {
  if (buf.byteLength < 44) return null;
  const v = new DataView(buf);
  const tag = (/** @type {number} */ at) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let at = 12;
  let rate = 0;
  let blockAlign = 0;
  while (at + 8 <= buf.byteLength) {
    const id = tag(at);
    const size = v.getUint32(at + 4, true);
    if (id === 'fmt ' && at + 8 + 16 <= buf.byteLength) {
      rate = v.getUint32(at + 12, true);
      blockAlign = v.getUint16(at + 20, true);
    } else if (id === 'data' && rate > 0 && blockAlign > 0) {
      const dataBytes = Math.min(size, buf.byteLength - at - 8);
      return { rate, seconds: dataBytes / blockAlign / rate };
    }
    at += 8 + size + (size % 2);
  }
  return rate > 0 ? { rate, seconds: 0 } : null;
}

/**
 * Decode a sound file the player picked into the canonical form. Never throws.
 * A WAV file is decoded at its own rate (no resampling by the browser; above 48000 it is brought down
 * by pcm.js's own filter). Other formats are decoded at 48000 (the browser's decoder resamples them).
 * @param {any} file    a File (or Blob with a name)
 * @param {{maxSoundSeconds: number, maxSoundBytes: number}} limits   Defs.limits
 * @returns {Promise<{pcm: Pcm|null, refusal: string, name: string, resampledFrom: number}>}
 */
export async function decodeSoundFile(file, limits) {
  const name = file && typeof file.name === 'string' ? file.name.replace(/\.[^.]{1,5}$/, '') : 'Sound';
  try {
    if (!file || typeof file.arrayBuffer !== 'function') return { pcm: null, refusal: SOUND_TEXT.notSound, name, resampledFrom: 0 };
    if (typeof file.size === 'number' && file.size > MAX_READ_BYTES) return { pcm: null, refusal: tooBigFileText(file.size, limits.maxSoundSeconds), name, resampledFrom: 0 };
    const buf = await file.arrayBuffer();
    const wav = wavInfo(buf);
    // A WAV file says how long it is: a long one is refused before it is decoded at all.
    if (wav && wav.seconds > limits.maxSoundSeconds) {
      const r = canonicalFromChannels([new Float32Array(Math.ceil(wav.seconds * 8000))], 8000, limits);
      return { pcm: null, refusal: r.refusal, name, resampledFrom: 0 };
    }
    const rate = wav && wav.rate >= 3000 && wav.rate <= 384000 ? wav.rate : 48000;
    const ctx = new OfflineAudioContext(1, 1, rate);
    const audio = await ctx.decodeAudioData(buf.slice(0));
    /** @type {Float32Array[]} */
    const channels = [];
    for (let c = 0; c < audio.numberOfChannels; c++) channels.push(audio.getChannelData(c));
    const r = canonicalFromChannels(channels, audio.sampleRate, limits);
    return { pcm: r.pcm, refusal: r.refusal, name, resampledFrom: r.resampledFrom };
  } catch (err) {
    return { pcm: null, refusal: SOUND_TEXT.notSound, name, resampledFrom: 0 };
  }
}

// ---------------------------------------------------------------- the shelf

/**
 * @typedef {Object} Shelf
 * @property {boolean} available    sounds are kept in this browser across visits (IndexedDB)
 * @property {(id: string) => boolean} has
 * @property {(id: string) => Promise<Uint8Array|null>} read     the canonical sample bytes (do not change them)
 * @property {(id: string, entry: SoundEntry) => Promise<Pcm|null>} pcm   the samples to play
 * @property {(id: string, entry: SoundEntry, bytes: Uint8Array) => Promise<boolean>} receive
 *           checks the bytes against the entry (size, SHA-256) and keeps them; false = wrong, nothing kept
 * @property {(id: string, entry: SoundEntry, pcm: Pcm) => Promise<void>} keep   a sound decoded on this PC
 * @property {() => string[]} ids                     every sound on this PC
 * @property {(keep: Set<string>) => Promise<number>} prune   forget every sound not in `keep` (also from storage)
 * @property {(keep: Set<string>) => void} trim       let go of the samples in memory of sounds not in `keep` (they stay stored)
 * @property {((id: string) => void)|null} onAdded    a sound came onto this PC
 * @property {() => void} close
 */

/**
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
 * Open (or make) the sounds database, or null when that is not possible within the time.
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
        if (!db.objectStoreNames.contains('sounds')) db.createObjectStore('sounds', { keyPath: 'id' });
      };
      req.onsuccess = () => { const db = req.result; db.onversionchange = () => db.close(); finish(db); };
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch (err) {
      finish(null);
    }
  });
}

/**
 * Open the shelf. Never rejects: without usable storage it keeps sounds in memory for this visit.
 * @param {{ indexedDB?: any, dbName?: string, timeoutMs?: number, now?: () => number }} [options]
 *        indexedDB: null = act as if there is none (the checks); left out = the browser's
 * @returns {Promise<Shelf>}
 */
export async function openShelf(options) {
  const o = options || {};
  const now = typeof o.now === 'function' ? o.now : () => Date.now();
  let idb = null;
  try {
    idb = o.indexedDB !== undefined ? o.indexedDB : (typeof indexedDB !== 'undefined' ? indexedDB : null);
  } catch (err) {
    idb = null;
  }
  const db = idb ? await openDb(idb, o.dbName || SOUNDS_DB, typeof o.timeoutMs === 'number' ? o.timeoutMs : 3000) : null;
  /** Samples in memory, by id. */
  /** @type {Map<string, {entry: SoundEntry, bytes: Uint8Array}>} */
  const mem = new Map();
  /** Ids kept in storage. */
  /** @type {Set<string>} */
  const stored = new Set();
  if (db) {
    try {
      const keys = await done(db.transaction('sounds', 'readonly').objectStore('sounds').getAllKeys());
      for (const k of keys) if (typeof k === 'string') stored.add(k);
    } catch (err) {
      // An unreadable list: sounds are then fetched or loaded again as needed.
    }
  }

  /**
   * Keep checked bytes: in memory now, in storage when there is one.
   * @param {string} id
   * @param {SoundEntry} entry
   * @param {Uint8Array} bytes
   * @returns {Promise<void>}
   */
  async function put(id, entry, bytes) {
    const own = bytes.slice();
    mem.set(id, { entry: { name: entry.name, rate: entry.rate, channels: entry.channels, frames: entry.frames, bytes: entry.bytes, hash: entry.hash }, bytes: own });
    if (db) {
      try {
        const tx = db.transaction('sounds', 'readwrite');
        tx.objectStore('sounds').put({ id, hash: entry.hash, rate: entry.rate, channels: entry.channels, frames: entry.frames, savedAt: now(), data: own.buffer.slice(0) });
        await finished(tx);
        stored.add(id);
      } catch (err) {
        // Storage full or blocked: the sound lasts for this visit.
      }
    }
    try { if (shelf.onAdded) shelf.onAdded(id); } catch (err) { /* a screen's mistake must not lose the sound */ }
  }

  /** @type {Shelf} */
  const shelf = {
    available: db !== null,
    onAdded: null,
    has: (id) => mem.has(id) || stored.has(id),

    async read(id) {
      const m = mem.get(id);
      if (m) return m.bytes;
      if (!db || !stored.has(id)) return null;
      try {
        const rec = await done(db.transaction('sounds', 'readonly').objectStore('sounds').get(id));
        if (!rec || !(rec.data instanceof ArrayBuffer)) return null;
        const bytes = new Uint8Array(rec.data);
        // Back in memory for this visit (the table entry is filled in when the song asks for it).
        mem.set(id, { entry: { name: '', rate: rec.rate, channels: rec.channels, frames: rec.frames, bytes: bytes.length, hash: rec.hash }, bytes });
        return bytes;
      } catch (err) {
        return null;
      }
    },

    async pcm(id, entry) {
      const bytes = await shelf.read(id);
      if (!bytes) return null;
      const m = mem.get(id);
      // Storage is trusted only as far as it matches the song: the same size and hash.
      if (!m || m.entry.hash !== entry.hash || bytes.length !== entry.bytes) return null;
      return pcmFromBytes(bytes, entry);
    },

    async receive(id, entry, bytes) {
      try {
        if (!canHash() || !(await bytesMatch(id, entry, bytes))) return false;
        await put(id, entry, bytes);
        return true;
      } catch (err) {
        return false;
      }
    },

    async keep(id, entry, pcm) {
      await put(id, entry, pcmBytes(pcm));
    },

    ids: () => Array.from(new Set([...mem.keys(), ...stored])),

    async prune(keep) {
      let n = 0;
      for (const id of shelf.ids()) {
        if (keep.has(id)) continue;
        mem.delete(id);
        if (db && stored.has(id)) {
          try {
            const tx = db.transaction('sounds', 'readwrite');
            tx.objectStore('sounds').delete(id);
            await finished(tx);
            stored.delete(id);
          } catch (err) { continue; }
        }
        n += 1;
      }
      return n;
    },

    trim(keep) {
      for (const id of Array.from(mem.keys())) if (!keep.has(id) && stored.has(id)) mem.delete(id);
    },

    close() { if (db) db.close(); },
  };
  return shelf;
}

// ---------------------------------------------------------------- loading a sound into the song

/**
 * A sound in the canonical form, made into the song's table entry and kept on the shelf. The edit
 * that puts it in the song is for the caller to request (one small soundAdd, or none when the song
 * already has this very sound: the same samples give the same id).
 * @param {Shelf} shelf
 * @param {Song} song
 * @param {any} limits   Defs.limits
 * @param {Pcm} pcm
 * @param {string} name
 * @returns {Promise<{id: string, entry: SoundEntry|null, edit: Object|null, refusal: string}>}
 */
export async function shelveSound(shelf, song, limits, pcm, name) {
  if (!canHash()) return { id: '', entry: null, edit: null, refusal: SOUND_TEXT.noHash };
  const made = await entryForPcm(pcm, name);
  const table = song.sounds || {};
  const already = Object.prototype.hasOwnProperty.call(table, made.id);
  if (!already) {
    const ids = Object.keys(table);
    if (ids.length >= limits.maxSounds) return { id: '', entry: null, edit: null, refusal: SOUND_TEXT.songFull };
    let total = made.entry.bytes;
    for (const id of ids) total += table[id].bytes;
    if (total > limits.maxSoundsTotalBytes) return { id: '', entry: null, edit: null, refusal: SOUND_TEXT.songFullBytes };
  }
  await shelf.keep(made.id, made.entry, pcm);
  return { id: made.id, entry: made.entry, edit: already ? null : { op: 'soundAdd', id: made.id, sound: made.entry }, refusal: '' };
}

// ---------------------------------------------------------------- what the screens show

/**
 * @typedef {Object} SoundState
 * @property {string} id
 * @property {string} name
 * @property {number} seconds
 * @property {number} channels
 * @property {number} rate
 * @property {number} bytes
 * @property {'here'|'arriving'|'waiting'|'missing'|'failed'} state
 *           here: on this PC; arriving: samples coming in (got / total); waiting: asked for, nothing yet;
 *           missing: not on this PC and not coming (see `why`); failed: did not arrive whole
 * @property {number} got
 * @property {number} total
 * @property {''|'declined'|'notShared'|'noRoom'|'notAnswered'} why   for missing: this player said no to
 *           friends' sounds, or never answered; the host does not pass sounds on; or not in a room
 * @property {{trackId: string, pad: string}[]} users   who plays it (a sound in use cannot be removed)
 * @property {string} text   the sentence for a missing or failed sound ('' when here or coming)
 */

/**
 * Every sound of the song's table and how it stands on this PC.
 * @param {Song} song
 * @param {{has: (id: string) => boolean}} shelf
 * @param {any} transfers   room.soundStatus(), or null when not in a room
 * @param {''|'yes'|'no'} accept   this player's setting
 * @returns {SoundState[]}
 */
export function soundStates(song, shelf, transfers, accept) {
  /** @type {SoundState[]} */
  const out = [];
  const table = song.sounds || {};
  for (const id of Object.keys(table)) {
    const e = table[id];
    const base = { id, name: e.name, seconds: e.frames / e.rate, channels: e.channels, rate: e.rate, bytes: e.bytes, users: soundUsers(song, id), got: 0, total: e.bytes };
    if (shelf.has(id)) { out.push(Object.assign(base, { state: /** @type {'here'} */ ('here'), why: /** @type {''} */ (''), text: '' })); continue; }
    const arriving = transfers ? transfers.arriving.find((/** @type {any} */ a) => a.id === id) : null;
    if (arriving) { out.push(Object.assign(base, { state: /** @type {'arriving'} */ ('arriving'), got: arriving.got, why: /** @type {''} */ (''), text: '' })); continue; }
    if (transfers && transfers.failed.includes(id) && transfers.shared && accept === 'yes') {
      out.push(Object.assign(base, { state: /** @type {'failed'} */ ('failed'), why: /** @type {''} */ (''), text: SOUND_TEXT.failed }));
      continue;
    }
    if (transfers && transfers.waiting.includes(id)) { out.push(Object.assign(base, { state: /** @type {'waiting'} */ ('waiting'), why: /** @type {''} */ (''), text: '' })); continue; }
    /** @type {''|'declined'|'notShared'|'noRoom'|'notAnswered'} */
    let why = 'noRoom';
    if (transfers) why = accept === 'no' ? 'declined' : accept === '' ? 'notAnswered' : !transfers.shared ? 'notShared' : '';
    const text = why === 'declined' || why === 'notAnswered' ? SOUND_TEXT.missingDeclined : why === 'notShared' ? SOUND_TEXT.missingNotShared : SOUND_TEXT.missing;
    out.push(Object.assign(base, { state: /** @type {'missing'} */ ('missing'), why, text }));
  }
  return out;
}
