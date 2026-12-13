// cleanSong(raw, defs): turns anything (a parsed song file, a song kept in the browser, a song from a
// host's welcome) into a complete, valid song of our format, or null.
//
// It never trusts the input. It starts from an empty song (createSong) and puts every part in through
// applyEdit, the same door every edit uses, so nothing invalid can get in:
//   - unknown params are dropped, missing ones get their defaults, numbers are clamped,
//   - parts that point at something missing are left out (an instrument's part of a pattern when the
//     instrument is missing, a placement of a missing pattern, a sidechain link to something missing),
//   - limits hold (tracks, patterns, notes, effects, mods),
//   - strange keys are ignored, and it never throws.
// A song that is already valid comes out with the same hash, with every field it had.
//
// Formats: cleanSong opens song format 10 only.
//   - A song with a `format` newer than ours gives null.
//   - A song of format 9 or older gives null too: songRefusal says 'old'. Such a song is not
//     refused any more on the way in: openAnySong (below) first brings it up to today's format
//     with convertSong (song/convert.js, one step per format: 1 -> 2 -> ... -> 10, each written
//     down there with why the song sounds the same), renames it "<name> (from 0.003)" and then
//     puts it through cleanSong like any other song. The open paths (songFiles.js) use
//     openAnySong; the screens open a converted song as a new copy and say so.
//   songRefusal(raw) tells the screens which of these it is, and REFUSAL_TEXT has the plain words
//   to show. openEditList refuses a recorded list of edits of an older format (the same edits
//   would mean something else): there is no converter for edit lists.
// UPGRADES stays empty: cleanSong itself never converts (a friend's welcome, a check, the net all
// get today's format only); converting is a step of its own with a report of what it did.

/** @typedef {import('./song.js').Song} Song */
/** @typedef {import('./song.js').Defs} Defs */

import { FORMAT, OLDEST_FORMAT, MAX_PLACEMENTS, MAX_MARKERS, createSong, pitchRange, isTrackKind } from './song.js';
import { applyEdit, cleanNote, OP } from './edits.js';
import { createSession, applySession } from './session.js';
import { convertSong, convertedName, playtestLabel } from './convert.js';

/**
 * Upgrade steps: UPGRADES[n] takes a raw song of format n (and the defs) and returns it as format
 * n + 1 (a plain-data change only, never changing `raw` itself; cleanSong checks everything afterwards).
 * Empty: cleanSong opens format 10 only. Older songs go through openAnySong / convertSong.
 * @type {Object<number, (raw: any, defs: Defs) => any>}
 */
export const UPGRADES = {};

/** Why a song or a recorded edit list is not opened, in plain words the screens can show. */
export const REFUSAL_TEXT = Object.freeze({
  old: 'This song was made with an older play-test and cannot be opened in this one.',
  newer: 'This song was made with a newer play-test. Open it with the newest page.',
  broken: 'This is not a song this game can read.',
});

/**
 * Whether a raw song can be opened by format, before anything else is looked at:
 * '' (yes), 'old' (format 9 or older: made before automation), 'newer'
 * (a format this play-test does not know yet) or 'broken' (not a song at all).
 * REFUSAL_TEXT[reason] is the sentence to show.
 * @param {any} raw
 * @returns {''|'old'|'newer'|'broken'}
 */
export function songRefusal(raw) {
  const format = songFormatOf(raw);
  if (format < 1) return 'broken';
  if (format > FORMAT) return 'newer';
  if (format < OLDEST_FORMAT) return 'old';
  return '';
}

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
  if (!isObj(t) || !isTrackKind(t.kind)) return false;
  const base = Object.assign(
    pick(t, { name: 'string', color: 'number', volume: 'number', pan: 'number', mute: 'boolean', solo: 'boolean', swing: 'number' }),
    { id, kind: t.kind, params: usableParams(t.params) },
  );
  if (applyEdit(song, { op: OP.trackAdd, track: base }, defs) === null) return false;
  // Its mixer track on its own: a number that points nowhere leaves it on the master.
  const mixer = own(t, 'mixer');
  if (mixer !== undefined && mixer !== 0) applyEdit(song, { op: OP.trackSet, trackId: id, key: 'mixer', value: mixer }, defs);
  // The names a player gave drum pads, one by one (a bad one is left out, the rest stay).
  if (t.kind === 'drums' && isObj(t.padNames)) {
    for (const pad of defs.drums.pads) {
      const name = own(t.padNames, pad.id);
      if (typeof name === 'string' && name !== '') applyEdit(song, { op: OP.padName, trackId: id, pad: pad.id, name }, defs);
    }
  }
  // The names a player gave macros (format 19), one by one (a bad one is left out, the rest stay).
  if (t.kind === 'synth' && isObj(t.macroNames)) {
    for (let m = 1; m <= defs.synth.macroCount; m++) {
      const name = own(t.macroNames, 'macro' + m);
      if (typeof name === 'string' && name !== '') applyEdit(song, { op: OP.macroName, trackId: id, macro: 'macro' + m, name }, defs);
    }
  }
  // The pads that play a bank sound, one by one (a sound this play-test does not know is left out:
  // the pad plays its drum voice).
  if (t.kind === 'drums' && isObj(t.padSounds)) {
    for (const pad of defs.drums.pads) {
      const ref = own(t.padSounds, pad.id);
      if (isObj(ref)) applyEdit(song, { op: OP.padSound, trackId: id, pad: pad.id, sound: pick(ref, { kind: 'string', id: 'string' }) }, defs);
    }
  }
  // A sampler's sound (one this play-test does not know leaves the sampler without a sound).
  if (t.kind === 'sampler' && isObj(t.sound)) {
    applyEdit(song, { op: OP.trackSet, trackId: id, key: 'sound', value: pick(t.sound, { kind: 'string', id: 'string' }) }, defs);
  }
  if (t.kind === 'synth') {
    let mods = 0;
    for (const m of listOf(t.mods)) {
      if (mods >= defs.synth.maxMods) break;
      if (isObj(m) && applyEdit(song, { op: OP.modAdd, trackId: id, mod: pick(m, { id: 'string', source: 'string', target: 'string', amount: 'number', curve: 'number', via: 'string', way: 'string', on: 'boolean' }) }, defs) !== null) mods += 1;
    }
    const lfos = listOf(t.lfos);
    for (let index = 0; index < Math.min(lfos.length, defs.synth.lfoCount); index++) {
      const shape = lfos[index];
      if (isObj(shape)) applyEdit(song, { op: OP.lfoSet, trackId: id, index, shape: { points: listOf(shape.points) } }, defs);
    }
    // The drawn curves (format 13), one by one: a bad one keeps its straight line.
    const curves = listOf(t.curves);
    for (let index = 0; index < Math.min(curves.length, (defs.synth.curves || []).length); index++) {
      const shape = curves[index];
      if (isObj(shape)) applyEdit(song, { op: OP.curveSet, trackId: id, index, shape: { points: listOf(shape.points) } }, defs);
    }
  }
  // The arpeggiator (format 11), setting by setting: a bad one keeps its default, the rest stay.
  if ((t.kind === 'synth' || t.kind === 'sampler') && isObj(t.arp) && defs.arp) {
    for (const def of defs.arp.params) {
      const v = own(t.arp, def.id);
      if (typeof v === 'number') applyEdit(song, { op: OP.arpSet, trackId: id, key: def.id, value: v }, defs);
    }
  }
  // The name of its sound (format 12): one that is not shaped like one is left out (not known).
  if (isObj(t.preset)) applyEdit(song, { op: OP.trackSet, trackId: id, key: 'preset', value: pick(t.preset, { id: 'string', name: 'string' }) }, defs);
  addEffects(song, id, t.effects, defs, links);
  return true;
}

/**
 * One instrument's part of a pattern with only its good notes (each checked like noteAdd does; the
 * first maxNotesPerPattern good ones are kept) and its usable row lengths.
 * @param {any} p
 * @param {Defs} defs
 * @param {'synth'|'drums'} kind
 * @returns {{notes: Object<string, Object>, rowSteps: Object<string, number>}}
 */
function goodPart(p, defs, kind) {
  /** @type {Object<string, Object>} */
  const notes = {};
  let count = 0;
  for (const key of keysOf(own(p, 'notes'))) {
    if (count >= defs.limits.maxNotesPerPattern) break;
    const n = p.notes[key];
    if (!isObj(n)) continue;
    // The key is the note's id in a valid song; a note whose id field differs is taken by its key.
    const note = cleanNote(Object.assign(pick(n, { start: 'number', length: 'number', pitch: 'number', vel: 'number', chance: 'number', repeat: 'number', pan: 'number', release: 'number', slide: 'number', semis: 'number', mute: 'boolean' }), { id: key }), defs, kind);
    if (note === null) continue;
    notes[key] = note;
    count += 1;
  }
  // Row lengths: only the usable ones (a whole pitch this track can play, at least one step).
  const range = pitchRange(defs, kind);
  /** @type {Object<string, number>} */
  const rowSteps = {};
  for (const key of keysOf(own(p, 'rowSteps'))) {
    const pitch = Number(key);
    const steps = p.rowSteps[key];
    if (!Number.isInteger(pitch) || String(pitch) !== key || pitch < range.min || pitch > range.max) continue;
    if (typeof steps !== 'number' || !Number.isFinite(steps) || Math.round(steps) < 1) continue;
    rowSteps[key] = steps;
  }
  return { notes, rowSteps };
}

/**
 * Put one pattern in, with the part of every instrument that made it into the song (a part of a
 * missing instrument is left out). An empty pattern goes in as an empty pattern.
 * @param {Song} song
 * @param {string} id
 * @param {any} p
 * @param {Defs} defs
 * @returns {boolean} true when the pattern went in
 */
function addPattern(song, id, p, defs) {
  if (!isObj(p)) return false;
  /** @type {Object<string, Object>} */
  const parts = {};
  for (const trackId of keysOf(p.parts)) {
    if (!Object.prototype.hasOwnProperty.call(song.tracks, trackId) || !isObj(p.parts[trackId])) continue;
    parts[trackId] = goodPart(p.parts[trackId], defs, song.tracks[trackId].kind);
  }
  const base = Object.assign(pick(p, { name: 'string', color: 'number', lengthSteps: 'number', fixedSteps: 'number' }), { id, parts });
  return applyEdit(song, { op: OP.patternAdd, pattern: base }, defs) !== null;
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
  // Song format 9: the pan law. Left out or unknown: the default of a new song (createSong).
  applyEdit(song, { op: OP.songSet, key: 'panLaw', value: raw.panLaw }, defs);

  // Players' own sound files first (song format 7), so the tracks that play them find them. Each
  // entry on its own: a bad one is left out (a sampler naming it then has no sound, a pad plays its
  // drum), and the song's limits (how many, how many bytes in all) hold.
  let sounds = 0;
  for (const id of keysOf(raw.sounds)) {
    if (sounds >= limits.maxSounds) break;
    const e = raw.sounds[id];
    if (!isObj(e)) continue;
    const clean = pick(e, { name: 'string', rate: 'number', channels: 'number', frames: 'number', bytes: 'number', hash: 'string' });
    if (applyEdit(song, { op: OP.soundAdd, id, sound: clean }, defs) !== null) sounds += 1;
  }

  // Tracks in trackOrder first, then any track the order forgot (in the order they are stored).
  const rawTracks = raw.tracks;
  /** @type {{chainId: string, fxId: string, link: any}[]} */
  const links = [];
  let tracks = 0;
  for (const id of orderOf(raw.trackOrder, rawTracks)) {
    if (tracks >= limits.maxTracks) break;
    if (addTrack(song, id, rawTracks[id], defs, links)) tracks += 1;
  }

  // Patterns in patternOrder first, then any pattern the order forgot.
  let patterns = 0;
  for (const id of orderOf(raw.patternOrder, raw.patterns)) {
    if (patterns >= limits.maxPatterns) break;
    if (addPattern(song, id, raw.patterns[id], defs)) patterns += 1;
  }

  // Automation clips (song format 10), before the blocks that play them. Each clip on its own: a bad
  // one is left out (and its blocks with it); inside a clip, a bad point is left out.
  let autos = 0;
  const maxAutos = typeof limits.maxAutoClips === 'number' ? limits.maxAutoClips : 256;
  const maxPoints = typeof limits.maxAutoPoints === 'number' ? limits.maxAutoPoints : 512;
  for (const id of keysOf(raw.autos)) {
    if (autos >= maxAutos) break;
    const a = raw.autos[id];
    if (!isObj(a)) continue;
    /** @type {Object<string, any>} */
    const points = {};
    let count = 0;
    for (const pid of keysOf(own(a, 'points'))) {
      if (count >= maxPoints) break;
      const p = a.points[pid];
      if (!isObj(p)) continue;
      const clean = Object.assign(pick(p, { tick: 'number', value: 'number', tension: 'number' }), { id: pid });
      if (typeof clean.tick !== 'number' || typeof clean.value !== 'number') continue;
      points[pid] = clean;
      count += 1;
    }
    const target = isObj(a.target) ? pick(a.target, { kind: 'string', id: 'string', sub: 'string', param: 'string' }) : null;
    const clean = Object.assign(pick(a, { name: 'string', color: 'number', lengthSteps: 'number' }), { id, target, points });
    if (applyEdit(song, { op: OP.autoAdd, auto: clean }, defs) !== null) autos += 1;
  }

  let placements = 0;
  for (const id of keysOf(raw.placements)) {
    if (placements >= MAX_PLACEMENTS) break;
    const pl = raw.placements[id];
    if (!isObj(pl)) continue;
    // A bad offset, fine place (song format 20), name, colour or mute is left out (the block then gets the default), and a
    // block without a usable lane goes on the first one, so none of these can lose the block.
    const clean = Object.assign({ lane: 0 }, pick(pl, { patternId: 'string', lane: 'number', startStep: 'number', lengthSteps: 'number', offsetSteps: 'number', startFine: 'number', lengthFine: 'number', offsetFine: 'number', name: 'string', color: 'number', muted: 'boolean' }), { id });
    if (applyEdit(song, { op: OP.placeAdd, placement: clean }, defs) !== null) placements += 1;
  }

  // The playlist lanes (song format 14; names and colours from 15), one by one and key by key: a
  // bad value is left at a new lane's (not muted, no name, no colour).
  if (isObj(raw.lanes)) {
    let lanes = 0;
    for (const key of keysOf(raw.lanes)) {
      if (lanes >= limits.maxLanes) break;
      const lane = raw.lanes[key];
      if (!isObj(lane) || !/^(0|[1-9]\d{0,3})$/.test(key)) continue;
      let took = false;
      for (const k of ['muted', 'name', 'color']) {
        if (own(lane, k) === undefined) continue;
        if (applyEdit(song, { op: OP.laneSet, lane: Number(key), key: k, value: own(lane, k) }, defs) !== null) took = true;
      }
      if (took) lanes += 1;
    }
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

  // The mixer: the master and the numbered mixer tracks, setting by setting and slot by slot.
  /** @type {{fxId: string, link: any}[]} */
  const slotLinks = [];
  const rawMixer = listOf(raw.mixer);
  for (let m = 0; m < song.mixer.length && m < rawMixer.length; m++) {
    const mt = rawMixer[m];
    if (!isObj(mt)) continue;
    for (const key of ['name', 'color', 'volume', 'pan', 'mute', 'solo']) {
      const v = own(mt, key);
      if (v !== undefined) applyEdit(song, { op: OP.mixSet, mixer: m, key, value: v }, defs);
    }
    // The master's safety limiter (item 62): only there, and only when the song has them.
    if (m === 0) {
      for (const key of ['limiter', 'ceiling']) {
        const v = own(mt, key);
        if (v !== undefined) applyEdit(song, { op: OP.mixSet, mixer: 0, key, value: v }, defs);
      }
    }
    const slots = listOf(mt.slots);
    for (let s = 0; s < song.mixer[m].slots.length && s < slots.length; s++) {
      const fx = slots[s];
      if (!isObj(fx)) continue;
      const clean = Object.assign(pick(fx, { id: 'string', type: 'string', on: 'boolean', mix: 'number' }), { params: usableParams(fx.params), link: '' });
      if (applyEdit(song, { op: OP.mixFxPut, mixer: m, slot: s, effect: clean }, defs) === null) continue;
      if (typeof fx.link === 'string' && fx.link !== '') slotLinks.push({ fxId: clean.id, link: fx.link });
    }
  }

  // Mixer routes (song format 8), once every mixer track is there. A track whose raw routes are not
  // a list keeps its default (one route into the master); otherwise its routes are exactly the
  // usable ones listed: each goes in through mixRouteSet (so a route that would close a loop, or
  // points nowhere, is left out, in the order the tracks and their lists give), and the default
  // route into the master is taken out again when the list does not put it there.
  for (let m = 1; m < song.mixer.length && m < rawMixer.length; m++) {
    const mt = rawMixer[m];
    if (!isObj(mt) || !Array.isArray(mt.routes)) continue;
    let toMaster = false;
    let count = 0;
    for (const r of mt.routes) {
      if (count >= song.mixer.length) break;
      if (!isObj(r)) continue;
      const clean = pick(r, { to: 'number', amount: 'number' });
      if (applyEdit(song, Object.assign({ op: OP.mixRouteSet, mixer: m }, clean), defs) === null) continue;
      count += 1;
      if (clean.to === 0) toMaster = true;
    }
    if (!toMaster) applyEdit(song, { op: OP.mixRouteRemove, mixer: m, to: 0 }, defs);
  }

  // Sidechain links last, when everything is in: a link to something missing stays ''.
  for (const l of links) applyEdit(song, { op: OP.fxSet, trackId: l.chainId, fxId: l.fxId, key: 'link', value: l.link }, defs);
  for (const l of slotLinks) applyEdit(song, { op: OP.mixFxSet, fxId: l.fxId, key: 'link', value: l.link }, defs);
  return song;
}

/**
 * The ids of a keyed set in the order its order list gives them (each once, only ids that are in
 * the set), then any id the list forgot, in the order they are stored.
 * @param {any} order
 * @param {any} set
 * @returns {string[]}
 */
function orderOf(order, set) {
  /** @type {string[]} */
  const out = [];
  /** @type {Set<string>} */
  const seen = new Set();
  for (const id of listOf(order)) {
    if (typeof id === 'string' && !seen.has(id) && own(set, id) !== undefined) { seen.add(id); out.push(id); }
  }
  for (const id of keysOf(set)) if (!seen.has(id)) { seen.add(id); out.push(id); }
  return out;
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
      applySession(s, { op: 'play', mode: raw.mode === 'song' ? 'song' : 'pattern', fromStep: raw.fromStep, by: raw.by });
      if (raw.playing !== true) s.playing = false;
    }
    applySession(s, { op: 'seek', step: raw.fromStep });
    if (typeof raw.patternId === 'string') applySession(s, { op: 'pick', patternId: raw.patternId, atStep: raw.patternAt });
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
    if (songRefusal(raw) !== '') return null;
    let format = songFormatOf(raw);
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

/**
 * What openAnySong gives.
 * @typedef {Object} OpenedSong
 * @property {Song|null} song
 * @property {''|'newer'|'broken'|'failed'} reason   'failed': an older song that could not be converted
 * @property {null|{from: number, oldName: string, playtest: string, report: import('./convert.js').ConvertReport}} converted
 *           set when the song was of an older format and was converted (it is then renamed
 *           "<old name> (from 0.003)"; the screens open it as a new copy)
 */

/**
 * Opens a raw song of any format this play-test knows: today's format through cleanSong; an older
 * one is first converted (song/convert.js), renamed, then put through cleanSong too.
 * Never throws, never changes `raw`.
 * @param {any} raw
 * @param {Defs} defs
 * @param {any} [playtest]   the play-test a song file's or library entry's header names (it labels the copy)
 * @returns {OpenedSong}
 */
export function openAnySong(raw, defs, playtest) {
  try {
    const why = songRefusal(raw);
    if (why === 'newer' || why === 'broken') return { song: null, reason: why, converted: null };
    if (why === '') {
      const song = cleanSong(raw, defs);
      return { song, reason: song ? '' : 'broken', converted: null };
    }
    const conv = convertSong(raw, defs);
    if (conv === null) return { song: null, reason: 'failed', converted: null };
    const oldName = typeof conv.raw.name === 'string' ? conv.raw.name : '';
    const label = playtestLabel(conv.from, playtest);
    conv.raw.name = convertedName(oldName, conv.from, label);
    const song = cleanSong(conv.raw, defs);
    if (song === null) return { song: null, reason: 'failed', converted: null };
    return { song, reason: '', converted: { from: conv.from, oldName, playtest: label, report: conv.report } };
  } catch (err) {
    return { song: null, reason: 'broken', converted: null };
  }
}

/**
 * Opens a recorded list of edits ({ format, edits: Edit[] }): starts from an empty song and
 * applies every edit in order. A list recorded with another song format is not replayed (the
 * same edits would mean something else, or nothing): reason says why, as for a song.
 * @param {any} rec
 * @param {Defs} defs
 * @returns {{song: Song|null, reason: ''|'old'|'newer'|'broken', failedAt: number}}
 *          failedAt: the index of the first edit that did not apply (-1 when none did not)
 */
export function openEditList(rec, defs) {
  try {
    if (!isObj(rec) || !Array.isArray(rec.edits)) return { song: null, reason: 'broken', failedAt: -1 };
    const reason = songRefusal({ format: rec.format });
    if (reason !== '') return { song: null, reason, failedAt: -1 };
    const song = createSong(defs);
    for (let i = 0; i < rec.edits.length; i++) {
      if (applyEdit(song, rec.edits[i], defs) === null) return { song: null, reason: 'broken', failedAt: i };
    }
    return { song, reason: '', failedAt: -1 };
  } catch (err) {
    return { song: null, reason: 'broken', failedAt: -1 };
  }
}
