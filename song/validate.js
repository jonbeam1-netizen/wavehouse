// cleanSong(raw, defs): turns anything (a parsed song file, a song kept in the browser, a song from a
// host's welcome) into a complete, valid song of our format, or null.
//
// It never trusts the input. It starts from an empty song (createSong) and puts every part in through
// applyEdit, the same door every edit uses, so nothing invalid can get in:
//   - unknown params are dropped, missing ones get their defaults, numbers are clamped,
//   - parts that point at something missing are left out (a pattern of a missing track, a placement of a
//     missing pattern, a slot or a sidechain link to something missing),
//   - limits hold (tracks, patterns, notes, effects, mods),
//   - strange keys are ignored, and it never throws.
// A song that is already valid comes out with the same hash.
//
// Formats: a song with a `format` newer than ours gives null (songFormatOf tells the screens why).
// An older format is first brought up to date by UPGRADES, one step per format number.
//   1 -> 2: swing used to be how late the off 16ths are, in steps (0..0.75). It is now an amount
//           (0..1) of the most the data allows (limits.swingMaxSteps), so the old number is
//           divided by that: the song swings exactly as before, up to today's full swing.
//           Tracks get swing 1, notes chance 1 and repeat 1, patterns no row lengths: all of
//           these are simply the defaults for fields an old song does not have.
//   2 -> 3: nothing to convert. Placements get offsetSteps 0, name '' and color -1 (the track's
//           colour), the song gets an empty set of markers: the defaults, which change nothing,
//           so the song plays exactly as before.

/** @typedef {import('./song.js').Song} Song */
/** @typedef {import('./song.js').Defs} Defs */

import { FORMAT, MAX_SLOTS, MAX_PLACEMENTS, MAX_MARKERS, RANGES, createSong, clamp, pitchRange } from './song.js';
import { applyEdit, cleanNote, OP, MASTER } from './edits.js';
import { createSession, applySession } from './session.js';

/**
 * Upgrade steps: UPGRADES[n] takes a raw song of format n (and the defs) and returns it as format
 * n + 1 (a plain-data change only, never changing `raw` itself; cleanSong checks everything afterwards).
 * @type {Object<number, (raw: any, defs: Defs) => any>}
 */
export const UPGRADES = {
  1: (raw, defs) => {
    const max = defs.limits.swingMaxSteps;
    const old = typeof raw.swing === 'number' && Number.isFinite(raw.swing) ? Math.max(0, raw.swing) : 0;
    const swing = max > 0 ? clamp(old / max, RANGES.swing.min, RANGES.swing.max) : 0;
    return Object.assign({}, raw, { format: 2, swing });
  },
  2: (raw) => Object.assign({}, raw, { format: 3 }),
};

/**
 * The format number a raw song says it has: a whole number, 1 when it is left out, or -1 when
 * it is not usable (not an object, or a format that is not a whole number of 1 or more).
 * @param {any} raw
 * @returns {number}
 */
export function songFormatOf(raw) {
  try {
    if (!isObj(raw)) return -1;
    if (raw.format === undefined) return 1;
    if (typeof raw.format !== 'number' || !Number.isInteger(raw.format) || raw.format < 1) return -1;
    return raw.format;
  } catch (err) {
    return -1;
  }
}

/**
 * A plain object (not null, not an array).
 * @param {any} v
 * @returns {boolean}
 */
function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Own keys of an object, or [] for anything else.
 * @param {any} v
 * @returns {string[]}
 */
function keysOf(v) {
  return isObj(v) ? Object.keys(v) : [];
}

/**
 * Own value of an object by key, or undefined (never the prototype's).
 * @param {any} obj
 * @param {string} key
 * @returns {any}
 */
function own(obj, key) {
  return isObj(obj) && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

/**
 * A list, or [] for anything else.
 * @param {any} v
 * @returns {any[]}
 */
function listOf(v) {
  return Array.isArray(v) ? v : [];
}

/**
 * Only the entries whose value could be a param value (a number or a switch). The edit then drops
 * unknown ids, fills missing ones and clamps; this just keeps one bad value from losing the rest.
 * @param {any} params
 * @returns {Object<string, number|boolean>}
 */
function usableParams(params) {
  /** @type {Object<string, number|boolean>} */
  const out = {};
  for (const key of keysOf(params)) {
    const v = params[key];
    if ((typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean') out[key] = v;
  }
  return out;
}

/**
 * Copy only the fields that have the expected type; the rest are left out (the edit then uses defaults).
 * @param {any} src
 * @param {Object<string, string>} kinds   field -> 'string' | 'number' | 'boolean'
 * @returns {Object<string, any>}
 */
function pick(src, kinds) {
  /** @type {Object<string, any>} */
  const out = {};
  for (const key of Object.keys(kinds)) {
    const v = own(src, key);
    if (kinds[key] === 'number' ? typeof v === 'number' && Number.isFinite(v) : typeof v === kinds[key]) out[key] = v;
  }
  return out;
}

/**
 * Put one effect chain in (links left empty for now; they go in at the end, when every track exists).
 * Stops once the chain is full, so a crafted list of a million effects cannot hang the page.
 * @param {Song} song
 * @param {string} chainId   a track id or 'master'
 * @param {any} rawEffects
 * @param {Defs} defs
 * @param {{chainId: string, fxId: string, link: any}[]} links  collects the links to set later
 * @returns {void}
 */
function addEffects(song, chainId, rawEffects, defs, links) {
  let count = 0;
  for (const fx of listOf(rawEffects)) {
    if (count >= defs.limits.maxEffects) break;
    if (!isObj(fx)) continue;
    const clean = Object.assign(pick(fx, { id: 'string', type: 'string', on: 'boolean' }), { params: usableParams(fx.params), link: '' });
    if (applyEdit(song, { op: OP.fxAdd, trackId: chainId, fx: clean }, defs) === null) continue;
    count += 1;
    if (typeof fx.link === 'string' && fx.link !== '') links.push({ chainId, fxId: clean.id, link: fx.link });
  }
}

/**
 * Put one track in, part by part, so one bad mod or effect does not lose the whole track.
 * @param {Song} song
 * @param {string} id
 * @param {any} t
 * @param {Defs} defs
 * @param {{chainId: string, fxId: string, link: any}[]} links
 * @returns {boolean} true when the track went in
 */
function addTrack(song, id, t, defs, links) {
  if (!isObj(t) || (t.kind !== 'synth' && t.kind !== 'drums')) return false;
  const base = Object.assign(
    pick(t, { name: 'string', color: 'number', volume: 'number', pan: 'number', mute: 'boolean', solo: 'boolean', swing: 'number' }),
    { id, kind: t.kind, params: usableParams(t.params) },
  );
  if (applyEdit(song, { op: OP.trackAdd, track: base }, defs) === null) return false;
  // The names a player gave drum pads, one by one (a bad one is left out, the rest stay).
  if (t.kind === 'drums' && isObj(t.padNames)) {
    for (const pad of defs.drums.pads) {
      const name = own(t.padNames, pad.id);
      if (typeof name === 'string' && name !== '') applyEdit(song, { op: OP.padName, trackId: id, pad: pad.id, name }, defs);
    }
  }
  if (t.kind === 'synth') {
    let mods = 0;
    for (const m of listOf(t.mods)) {
      if (mods >= defs.synth.maxMods) break;
      if (isObj(m) && applyEdit(song, { op: OP.modAdd, trackId: id, mod: pick(m, { id: 'string', source: 'string', target: 'string', amount: 'number', curve: 'number', via: 'string', way: 'string' }) }, defs) !== null) mods += 1;
    }
    const lfos = listOf(t.lfos);
    for (let index = 0; index < Math.min(lfos.length, defs.synth.lfoCount); index++) {
      const shape = lfos[index];
      if (isObj(shape)) applyEdit(song, { op: OP.lfoSet, trackId: id, index, shape: { points: listOf(shape.points) } }, defs);
    }
  }
  addEffects(song, id, t.effects, defs, links);
  return true;
}

/**
 * Put one pattern in with all its good notes at once (each note checked like noteAdd does;
 * the first maxNotesPerPattern good ones are kept).
 * @param {Song} song
 * @param {string} id
 * @param {any} p
 * @param {Defs} defs
 * @returns {boolean} true when the pattern went in
 */
function addPattern(song, id, p, defs) {
  if (!isObj(p) || typeof p.trackId !== 'string' || !Object.prototype.hasOwnProperty.call(song.tracks, p.trackId)) return false;
  const kind = song.tracks[p.trackId].kind;
  /** @type {Object<string, Object>} */
  const notes = {};
  let count = 0;
  for (const key of keysOf(p.notes)) {
    if (count >= defs.limits.maxNotesPerPattern) break;
    const n = p.notes[key];
    if (!isObj(n)) continue;
    // The key is the note's id in a valid song; a note whose id field differs is taken by its key.
    const note = cleanNote(Object.assign(pick(n, { start: 'number', length: 'number', pitch: 'number', vel: 'number', chance: 'number', repeat: 'number' }), { id: key }), defs, kind);
    if (note === null) continue;
    notes[key] = note;
    count += 1;
  }
  // Row lengths: only the usable ones (a whole pitch this track can play, at least one step).
  const range = pitchRange(defs, kind);
  /** @type {Object<string, number>} */
  const rowSteps = {};
  for (const key of keysOf(p.rowSteps)) {
    const pitch = Number(key);
    const steps = p.rowSteps[key];
    if (!Number.isInteger(pitch) || String(pitch) !== key || pitch < range.min || pitch > range.max) continue;
    if (typeof steps !== 'number' || !Number.isFinite(steps) || Math.round(steps) < 1) continue;
    rowSteps[key] = steps;
  }
  const base = Object.assign(pick(p, { trackId: 'string', name: 'string', lengthSteps: 'number' }), { id, notes, rowSteps });
  return applyEdit(song, { op: OP.patternAdd, pattern: base, slot: -1 }, defs) !== null;
}

/**
 * The song itself, rebuilt (see the top of this file). Called only with a raw song of our format.
 * Every loop stops once its limit is reached, so a huge crafted file cannot hang the page.
 * @param {any} raw
 * @param {Defs} defs
 * @returns {Song}
 */
function rebuild(raw, defs) {
  const song = createSong(defs);
  const limits = defs.limits;
  // Each setting on its own: a bad one keeps its default.
  applyEdit(song, { op: OP.songSet, key: 'name', value: raw.name }, defs);
  applyEdit(song, { op: OP.songSet, key: 'bpm', value: raw.bpm }, defs);
  applyEdit(song, { op: OP.songSet, key: 'swing', value: raw.swing }, defs);
  applyEdit(song, { op: OP.songSet, key: 'masterVolume', value: own(raw.master, 'volume') }, defs);

  // Tracks in trackOrder first, then any track the order forgot (in the order they are stored).
  const rawTracks = raw.tracks;
  /** @type {string[]} */
  const order = [];
  /** @type {Set<string>} */
  const seen = new Set();
  for (const id of listOf(raw.trackOrder)) {
    if (typeof id === 'string' && !seen.has(id) && own(rawTracks, id) !== undefined) { seen.add(id); order.push(id); }
  }
  for (const id of keysOf(rawTracks)) if (!seen.has(id)) { seen.add(id); order.push(id); }
  /** @type {{chainId: string, fxId: string, link: any}[]} */
  const links = [];
  let tracks = 0;
  for (const id of order) {
    if (tracks >= limits.maxTracks) break;
    if (addTrack(song, id, rawTracks[id], defs, links)) tracks += 1;
  }

  let patterns = 0;
  for (const id of keysOf(raw.patterns)) {
    if (patterns >= limits.maxPatterns) break;
    if (addPattern(song, id, raw.patterns[id], defs)) patterns += 1;
  }

  // Clip grid slots: only patterns of the same track that made it in.
  for (const id of song.trackOrder) {
    const slots = listOf(own(rawTracks, id) && rawTracks[id].slots);
    for (let slot = 0; slot < Math.min(slots.length, MAX_SLOTS); slot++) {
      const patternId = slots[slot];
      if (typeof patternId === 'string' && patternId !== '') applyEdit(song, { op: OP.slotSet, trackId: id, slot, patternId }, defs);
    }
  }

  let placements = 0;
  for (const id of keysOf(raw.placements)) {
    if (placements >= MAX_PLACEMENTS) break;
    const pl = raw.placements[id];
    if (!isObj(pl)) continue;
    // trackId is left out on purpose: placeAdd takes it from the pattern, so a wrong one cannot lose the placement.
    // A bad offset, name or colour is left out too (the block then gets the default), so it cannot lose the block.
    const clean = Object.assign(pick(pl, { patternId: 'string', startStep: 'number', lengthSteps: 'number', offsetSteps: 'number', name: 'string', color: 'number' }), { id });
    if (applyEdit(song, { op: OP.placeAdd, placement: clean }, defs) !== null) placements += 1;
  }

  // Markers: the first MAX_MARKERS good ones (a marker needs a step; a bad name is left out).
  let markers = 0;
  for (const id of keysOf(raw.markers)) {
    if (markers >= MAX_MARKERS) break;
    const m = raw.markers[id];
    if (!isObj(m)) continue;
    const clean = Object.assign(pick(m, { step: 'number', name: 'string' }), { id });
    if (applyEdit(song, { op: OP.markerAdd, marker: clean }, defs) !== null) markers += 1;
  }

  addEffects(song, MASTER, own(raw.master, 'effects'), defs, links);
  // Sidechain links last, when every track is in: a link to a missing track stays ''.
  for (const l of links) applyEdit(song, { op: OP.fxSet, trackId: l.chainId, fxId: l.fxId, key: 'link', value: l.link }, defs);
  return song;
}

/**
 * A valid session made from anything (a session from a host's welcome), or null when it is not
 * even an object. Rebuilt from createSession through applySession, like cleanSong.
 * @param {any} raw
 * @returns {import('./session.js').Session|null}
 */
export function cleanSession(raw) {
  try {
    if (!isObj(raw)) return null;
    const s = createSession();
    if (raw.mode === 'song' || raw.playing === true) {
      applySession(s, { op: 'play', mode: raw.mode === 'song' ? 'song' : 'jam', fromStep: raw.fromStep });
      if (raw.playing !== true) s.playing = false;
    }
    applySession(s, { op: 'seek', step: raw.fromStep });
    for (const trackId of keysOf(raw.launched)) {
      const l = raw.launched[trackId];
      if (isObj(l)) applySession(s, { op: 'launch', trackId, patternId: l.patternId, atStep: l.atStep });
    }
    const loop = raw.loop;
    if (isObj(loop)) applySession(s, { op: 'loopSet', on: loop.on, startStep: loop.startStep, endStep: loop.endStep });
    return s;
  } catch (err) {
    return null;
  }
}

/**
 * A complete, valid song of our format made from anything, or null.
 * Never throws, never changes `raw`, never returns an object that `raw` shares.
 * @param {any} raw
 * @param {Defs} defs
 * @returns {Song|null}
 */
export function cleanSong(raw, defs) {
  try {
    let format = songFormatOf(raw);
    if (format < 1 || format > FORMAT) return null;
    let data = raw;
    while (format < FORMAT) {
      const step = UPGRADES[format];
      if (typeof step !== 'function') return null;
      data = step(data, defs);
      format += 1;
      if (!isObj(data)) return null;
    }
    // Anything that is not even shaped like a song is refused rather than turned into an empty one.
    if (!isObj(data.tracks) || !Array.isArray(data.trackOrder)) return null;
    return rebuild(data, defs);
  } catch (err) {
    return null;
  }
}
