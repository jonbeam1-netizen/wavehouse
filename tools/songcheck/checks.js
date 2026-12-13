// The song checks. No view, no sound: plain data in, pass or fail out.
// runChecks(recorded) returns a list of { group, name, pass, detail }.

import {
  createSong, createTrack, createPattern, createEffect, createSlotEffect, clampParam, patternLengthTicks, slotEffects, findSlot,
  mixerAudible, anyMixerSolo, mixerLabel,
  DRUM_BASE_PITCH, FORMAT, OLDEST_FORMAT, TICKS_PER_STEP, RANGES, DEFAULTS, MAX_MARKERS, MAX_PATTERN_STEPS, MAX_SONG_STEPS, MAX_PLACEMENTS,
  effectiveSwing, swingPosition, swingDelaySteps, rowLengthSteps, hasRowLength, repeatHitLength,
  placementOffset, placementPatternStep, partOf, partView, patternLabel, patternIsEmpty, notStacked,
  placeStart, placeEnd, placeLength, placeOffset, placeStartTicks, placeEndTicks, placeFields, placementSpans, placementQuiet,
  soundKey, defaultSoundRef, soundLabel, playsKeys, isTrackKind, paramDefsFor, pitchRange,
  soundUsers, soundsTotalBytes, SOUND_KINDS, SOUND_ID_LENGTH, arpOn,
} from '../../song/song.js';
import { buildDefs, DEFAULT_LIMITS } from '../../song/defs.js';
import { applyEdit, OP, cleanSoundEntry } from '../../song/edits.js';
import * as EDITS from '../../song/edits.js';
import {
  routeOf, routeRefusal, canRoute, routeReaches, routeFeeders, reachesMaster, mixerOrder, soloPaths, routeOpen, soloLetsIn, mixerRoutes, ROUTE_TEXT,
} from '../../song/routes.js';
import { fixtureRaw } from './fixtureDefs.js';
import { hashSong, hashValue } from '../../song/hash.js';
import { createSession, applySession, resolveSessionOp, SESSION_OP } from '../../song/session.js';
import { createStore, knobKey, targetKey, thinInfo } from '../../song/store.js';
import { createSessionStore } from '../../song/sessionStore.js';
import { cleanSong, cleanSession, songFormatOf, songRefusal, openEditList, REFUSAL_TEXT, UPGRADES } from '../../song/validate.js';
import { fixtureDefs as defs } from './fixtureDefs.js';

/**
 * @typedef {Object} CheckResult
 * @property {string} group
 * @property {string} name
 * @property {boolean} pass
 * @property {string} detail
 */

/**
 * A plain JSON copy.
 * @param {any} v
 * @returns {any}
 */
function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

/**
 * Apply or throw: for building fixtures, where every edit must work.
 * @param {Object} song
 * @param {Object} edit
 * @returns {Object}
 */
function must(song, edit) {
  const undo = applyEdit(song, edit, defs);
  if (undo === null) throw new Error('fixture edit not valid: ' + JSON.stringify(edit));
  return undo;
}

/**
 * A loaded sound's table entry as the song keeps it (song format 7). The song checks never look at
 * samples, so the hash is made up: 64 hex digits from one number, the id its first 32.
 * @param {number} n
 * @param {number} [frames]
 * @param {number} [channels]
 * @param {number} [rate]
 * @returns {{id: string, entry: {name: string, rate: number, channels: number, frames: number, bytes: number, hash: string}}}
 */
function fakeSound(n, frames, channels, rate) {
  const hash = (n & 255).toString(16).padStart(2, '0').repeat(32);
  const f = frames === undefined ? 4800 : frames;
  const c = channels === undefined ? 1 : channels;
  return { id: hash.slice(0, SOUND_ID_LENGTH), entry: { name: 'Sound ' + n, rate: rate === undefined ? 48000 : rate, channels: c, frames: f, bytes: f * c * 2, hash } };
}

/** Two loaded sounds the checks use. */
const F1 = fakeSound(0xa1);
const F2 = fakeSound(0xb2, 96000, 2, 44100);

/**
 * The base song most checks start from (song format 4: a pattern holds a part per instrument):
 *   tracks A (synth) and B (drums), both on the master (mixer 0); A has mod m1, effects f1 and f2;
 *   the master (mixer track 0) has effect mf1 in slot 0 (song format 5);
 *   patterns, in this order: P1 "One" (A plays n1 n2), P2 "Beat" (B plays d1), P3 "Three" (32 steps, empty);
 *   placements L1 (P1, lane 0), L2 (P2, lane 1), L3 (P3, lane 0, right after L1).
 * @returns {Object}
 */
/**
 * Adds an automation clip K1 (on the lead's volume, points q1 and q2) and a block LK of it to a base song.
 * @param {any} song
 * @returns {void}
 */
function autoBase(song) {
  must(song, { op: OP.autoAdd, auto: { id: 'K1', name: 'Vol', lengthSteps: 16, target: { kind: 'track', id: 'A', sub: '', param: 'volume' },
    points: { q1: { id: 'q1', tick: 0, value: 0.2 }, q2: { id: 'q2', tick: 300, value: 0.9 } } } });
  must(song, { op: OP.placeAdd, placement: { id: 'LK', patternId: 'K1', lane: 3, startStep: 0, lengthSteps: 64 } });
}

function makeBase() {
  const song = createSong(defs);
  must(song, { op: OP.trackAdd, track: createTrack(defs, 'synth', 'A', 'Lead', 1) });
  must(song, { op: OP.trackAdd, track: createTrack(defs, 'drums', 'B', 'Drums', 2) });
  must(song, { op: OP.modAdd, trackId: 'A', mod: { id: 'm1', source: 'lfo1', target: 'filter1.cutoff', amount: 0.5 } });
  must(song, { op: OP.fxAdd, trackId: 'A', fx: createEffect(defs, 'delay', 'f1') });
  must(song, { op: OP.fxAdd, trackId: 'A', fx: createEffect(defs, 'delay', 'f2') });
  must(song, { op: OP.mixFxPut, mixer: 0, slot: 0, effect: createSlotEffect(defs, 'delay', 'mf1') });
  must(song, { op: OP.patternAdd, pattern: createPattern('P1', 'One', 16) });
  must(song, { op: OP.patternAdd, pattern: createPattern('P2', 'Beat', 16) });
  must(song, { op: OP.patternAdd, pattern: createPattern('P3', 'Three', 32) });
  must(song, { op: OP.noteAdd, patternId: 'P1', trackId: 'A', note: { id: 'n1', start: 0, length: 24, pitch: 60, vel: 0.8 } });
  must(song, { op: OP.noteAdd, patternId: 'P1', trackId: 'A', note: { id: 'n2', start: 48, length: 24, pitch: 64, vel: 0.6 } });
  must(song, { op: OP.noteAdd, patternId: 'P2', trackId: 'B', note: { id: 'd1', start: 0, length: 6, pitch: 36, vel: 1 } });
  must(song, { op: OP.placeAdd, placement: { id: 'L1', patternId: 'P1', lane: 0, startStep: 0, lengthSteps: 32 } });
  must(song, { op: OP.placeAdd, placement: { id: 'L2', patternId: 'P2', lane: 1, startStep: 0, lengthSteps: 64 } });
  must(song, { op: OP.placeAdd, placement: { id: 'L3', patternId: 'P3', lane: 0, startStep: 32, lengthSteps: 32 } });
  return song;
}

/**
 * The first place two plain values differ, as text ('' when they are the same, field by field:
 * the same keys, the same values, lists in the same order). Unlike a hash this also names a
 * field that is missing on one side.
 * @param {any} a
 * @param {any} b
 * @param {string} path
 * @returns {string}
 */
function diff(a, b, path) {
  if (a === b) return '';
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return path + ': ' + JSON.stringify(a) + ' / ' + JSON.stringify(b);
  if (Array.isArray(a) !== Array.isArray(b)) return path + ': a list / not a list';
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  if (ka.join() !== kb.join()) return path + ': keys ' + ka.join() + ' / ' + kb.join();
  for (const k of ka) {
    const d = diff(a[k], b[k], path + '.' + k);
    if (d !== '') return d;
  }
  return '';
}

/**
 * A list of plain synth notes with these ids (for limit checks).
 * @param {string[]} ids
 * @param {number} pitch
 * @returns {Object<string, Object>}
 */
function notesOf(ids, pitch) {
  return Object.fromEntries(ids.map((id, i) => [id, { id, start: i, length: 6, pitch, vel: 1 }]));
}

/**
 * Small result collector.
 */
class Results {
  constructor() {
    /** @type {CheckResult[]} */
    this.list = [];
    this.group = '';
  }

  /**
   * Run one check. fn returns true (pass), or a string / false (fail), or throws (fail).
   * @param {string} name
   * @param {() => (boolean|string)} fn
   * @returns {void}
   */
  check(name, fn) {
    let pass = false;
    let detail = '';
    try {
      const r = fn();
      pass = r === true;
      if (!pass) detail = typeof r === 'string' ? r : 'returned ' + String(r);
    } catch (err) {
      detail = 'threw: ' + (err && err.message ? err.message : String(err));
    }
    this.list.push({ group: this.group, name, pass, detail });
  }
}

/**
 * Throw with a message when a condition is false (used inside checks).
 * @param {boolean} cond
 * @param {string} msg
 * @returns {void}
 */
function ok(cond, msg) {
  if (!cond) throw new Error(msg);
}

// ---------------------------------------------------------------------------
// 1. Every op, with its undo.

/**
 * @typedef {Object} OpCase
 * @property {string} name
 * @property {(song: Object) => Object} make     the edit to test (may change the song first, e.g. to get a restore edit)
 * @property {(song: Object) => boolean} [expect] checked after the edit
 */

/** @type {OpCase[]} */
const OP_CASES = [
  { name: 'songSet name', make: () => ({ op: 'songSet', key: 'name', value: 'Hello' }), expect: (s) => s.name === 'Hello' },
  { name: 'songSet bpm', make: () => ({ op: 'songSet', key: 'bpm', value: 133 }), expect: (s) => s.bpm === 133 },
  { name: 'songSet swing', make: () => ({ op: 'songSet', key: 'swing', value: 0.5 }), expect: (s) => s.swing === 0.5 },
  { name: 'mixSet volume of the master (mixer 0)', make: () => ({ op: 'mixSet', mixer: 0, key: 'volume', value: 0.3 }), expect: (s) => s.mixer[0].volume === 0.3 },
  { name: 'trackAdd synth at index 0', make: () => ({ op: 'trackAdd', track: createTrack(defs, 'synth', 'C', 'New', 4), index: 0 }),
    expect: (s) => s.trackOrder[0] === 'C' && s.tracks.C.lfos.length === 2 },
  { name: 'trackAdd drums at end', make: () => ({ op: 'trackAdd', track: createTrack(defs, 'drums', 'D', 'Kit', 4) }),
    expect: (s) => s.trackOrder[2] === 'D' && Object.keys(s.tracks.D.params).length === 5 },
  { name: 'trackRemove (its part leaves every pattern; the patterns and the blocks stay)', make: (s) => {
    must(s, { op: 'noteAdd', patternId: 'P3', trackId: 'A', note: { id: 'n1', start: 0, length: 6, pitch: 50 } });
    return { op: 'trackRemove', trackId: 'A' };
  }, expect: (s) => !s.tracks.A && !!s.patterns.P1 && !!s.patterns.P3 && !('A' in s.patterns.P1.parts) && !('A' in s.patterns.P3.parts) &&
      !!s.placements.L1 && !!s.placements.L3 && !!s.patterns.P2.parts.B && s.trackOrder.join() === 'B' && s.patternOrder.join() === 'P1,P2,P3' },
  { name: 'trackRemove drums (its pattern stays, now empty, and so does the block)', make: () => ({ op: 'trackRemove', trackId: 'B' }),
    expect: (s) => !!s.patterns.P2 && patternIsEmpty(s.patterns.P2) && JSON.stringify(s.patterns.P2.parts) === '{}' && !!s.placements.L2 },
  { name: 'trackRemove of a track with no notes anywhere (the restore carries no parts)', make: (s) => {
    must(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'C', 'C', 0) });
    return { op: 'trackRemove', trackId: 'C' };
  }, expect: (s) => !s.tracks.C && s.trackOrder.join() === 'A,B' },
  { name: 'trackRestore (one step puts the track and its part of every pattern back)', make: (s) => {
    must(s, { op: 'noteAdd', patternId: 'P3', trackId: 'A', note: { id: 'n1', start: 0, length: 6, pitch: 50 } });
    must(s, { op: 'rowSet', patternId: 'P2', trackId: 'A', pitch: 60, steps: 5 });
    return must(s, { op: 'trackRemove', trackId: 'A' });
  }, expect: (s) => s.trackOrder.join() === 'A,B' && !!s.patterns.P1.parts.A.notes.n2 && s.patterns.P3.parts.A.notes.n1.pitch === 50 &&
      s.patterns.P2.parts.A.rowSteps['60'] === 5 && s.tracks.A.mods.length === 1 && s.tracks.A.effects.length === 2 },
  { name: 'trackRestore by hand: a part for a pattern that is gone is skipped, an empty part is left out', make: () => ({ op: 'trackRestore', track: createTrack(defs, 'drums', 'C', 'C', 0), index: 0,
    parts: { P2: { notes: { x: { id: 'x', start: 0, length: 6, pitch: 36 } } }, GONE: { notes: { y: { id: 'y', start: 0, length: 6, pitch: 37 } }, rowSteps: { 36: 3 } }, P3: { notes: {}, rowSteps: {} } } }),
    expect: (s) => s.trackOrder[0] === 'C' && s.patterns.P2.parts.C.notes.x.pitch === 36 && !!s.patterns.P2.parts.B.notes.d1 && !s.patterns.GONE && !('C' in s.patterns.P3.parts) && s.patternOrder.join() === 'P1,P2,P3' },
  { name: 'trackRestore without parts (the field left out)', make: () => ({ op: 'trackRestore', track: createTrack(defs, 'synth', 'C', 'C', 0), index: 1 }),
    expect: (s) => s.trackOrder.join() === 'A,C,B' },
  { name: 'trackSet name', make: () => ({ op: 'trackSet', trackId: 'A', key: 'name', value: 'Lead 2' }), expect: (s) => s.tracks.A.name === 'Lead 2' },
  { name: 'trackSet color', make: () => ({ op: 'trackSet', trackId: 'A', key: 'color', value: 7 }), expect: (s) => s.tracks.A.color === 7 },
  { name: 'trackSet volume', make: () => ({ op: 'trackSet', trackId: 'A', key: 'volume', value: 1.2 }), expect: (s) => s.tracks.A.volume === 1.2 },
  { name: 'trackSet pan', make: () => ({ op: 'trackSet', trackId: 'A', key: 'pan', value: 0.5 }), expect: (s) => s.tracks.A.pan === 0.5 },
  { name: 'trackSet mute', make: () => ({ op: 'trackSet', trackId: 'B', key: 'mute', value: true }), expect: (s) => s.tracks.B.mute === true },
  { name: 'trackSet solo', make: () => ({ op: 'trackSet', trackId: 'B', key: 'solo', value: true }), expect: (s) => s.tracks.B.solo === true },
  { name: 'trackSet swing (the track\'s share of the song\'s swing)', make: () => ({ op: 'trackSet', trackId: 'B', key: 'swing', value: 0.25 }),
    expect: (s) => s.tracks.B.swing === 0.25 && s.tracks.A.swing === 1 },
  { name: 'trackMove', make: () => ({ op: 'trackMove', trackId: 'B', index: 0 }), expect: (s) => s.trackOrder.join() === 'B,A' },
  { name: 'paramSet number', make: () => ({ op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 500 }), expect: (s) => s.tracks.A.params['filter1.cutoff'] === 500 },
  { name: 'paramSet choice', make: () => ({ op: 'paramSet', trackId: 'A', param: 'osc1.wave', value: 2 }), expect: (s) => s.tracks.A.params['osc1.wave'] === 2 },
  { name: 'paramSet toggle', make: () => ({ op: 'paramSet', trackId: 'A', param: 'osc1.on', value: false }), expect: (s) => s.tracks.A.params['osc1.on'] === 0 },
  { name: 'paramSet drum pad', make: () => ({ op: 'paramSet', trackId: 'B', param: 'snare.tune', value: 5 }), expect: (s) => s.tracks.B.params['snare.tune'] === 5 },
  // Item 69 (format 11): the arpeggiator, one setting per edit, clamped; choices by index.
  { name: 'arpSet direction', make: () => ({ op: 'arpSet', trackId: 'A', key: 'mode', value: 3 }), expect: (s) => s.tracks.A.arp.mode === 3 },
  { name: 'arpSet time (a choice past the end is clamped)', make: () => ({ op: 'arpSet', trackId: 'A', key: 'time', value: 99 }), expect: (s) => s.tracks.A.arp.time === defs.arp.times.length - 1 },
  { name: 'arpSet gate (clamped)', make: () => ({ op: 'arpSet', trackId: 'A', key: 'gate', value: 0 }), expect: (s) => s.tracks.A.arp.gate === 0.05 },
  { name: 'arpSet range', make: () => ({ op: 'arpSet', trackId: 'A', key: 'range', value: 3 }), expect: (s) => s.tracks.A.arp.range === 3 },
  { name: 'arpSet repeat (clamped to 8)', make: () => ({ op: 'arpSet', trackId: 'A', key: 'repeat', value: 12 }), expect: (s) => s.tracks.A.arp.repeat === 8 },
  { name: 'arpSet slide', make: () => ({ op: 'arpSet', trackId: 'A', key: 'slide', value: 0.4 }), expect: (s) => s.tracks.A.arp.slide === 0.4 },
  { name: 'arpSet chord', make: () => ({ op: 'arpSet', trackId: 'A', key: 'chord', value: 1 }), expect: (s) => s.tracks.A.arp.chord === 1 },
  { name: 'paramSet drum kit', make: () => ({ op: 'paramSet', trackId: 'B', param: 'kit.drive', value: 0.5 }), expect: (s) => s.tracks.B.params['kit.drive'] === 0.5 },
  { name: 'patchLoad synth', make: () => ({ op: 'patchLoad', trackId: 'A', params: { 'osc1.level': 0.1 }, mods: [], lfos: [{ points: [{ x: 0, y: 1 }, { x: 1, y: 1 }] }] }),
    expect: (s) => s.tracks.A.params['osc1.level'] === 0.1 && s.tracks.A.params['filter1.cutoff'] === 8000 && s.tracks.A.mods.length === 0 &&
      s.tracks.A.lfos.length === 2 && s.tracks.A.lfos[1].points.length === 3 },
  { name: 'patchLoad drums', make: () => ({ op: 'patchLoad', trackId: 'B', params: { 'kick.tune': -2 } }), expect: (s) => s.tracks.B.params['kick.tune'] === -2 },
  { name: 'modAdd at index 0', make: () => ({ op: 'modAdd', trackId: 'A', mod: { id: 'm2', source: 'env2', target: 'osc1.level', amount: -0.5 }, index: 0 }),
    expect: (s) => s.tracks.A.mods[0].id === 'm2' },
  { name: 'modRemove', make: () => ({ op: 'modRemove', trackId: 'A', modId: 'm1' }), expect: (s) => s.tracks.A.mods.length === 0 },
  { name: 'modSet source', make: () => ({ op: 'modSet', trackId: 'A', modId: 'm1', key: 'source', value: 'macro1' }), expect: (s) => s.tracks.A.mods[0].source === 'macro1' },
  { name: 'modSet target', make: () => ({ op: 'modSet', trackId: 'A', modId: 'm1', key: 'target', value: 'osc1.level' }), expect: (s) => s.tracks.A.mods[0].target === 'osc1.level' },
  { name: 'modSet amount', make: () => ({ op: 'modSet', trackId: 'A', modId: 'm1', key: 'amount', value: -1 }), expect: (s) => s.tracks.A.mods[0].amount === -1 },
  { name: 'modSet curve (clamped)', make: () => ({ op: 'modSet', trackId: 'A', modId: 'm1', key: 'curve', value: 3 }), expect: (s) => s.tracks.A.mods[0].curve === 1 },
  { name: 'modSet via', make: () => ({ op: 'modSet', trackId: 'A', modId: 'm1', key: 'via', value: 'macro1' }), expect: (s) => s.tracks.A.mods[0].via === 'macro1' },
  { name: 'modSet way', make: () => ({ op: 'modSet', trackId: 'A', modId: 'm1', key: 'way', value: 'two' }), expect: (s) => s.tracks.A.mods[0].way === 'two' },
  { name: 'modSet on false (batch 5a): the route is off, its depth kept', make: () => ({ op: 'modSet', trackId: 'A', modId: 'm1', key: 'on', value: false }),
    expect: (s) => s.tracks.A.mods[0].on === false && s.tracks.A.mods[0].amount === 0.5 },
  { name: 'modAdd left without on is on (batch 5a); with on false it is off', make: (s) => { must(s, { op: 'modAdd', trackId: 'A', mod: { id: 'm3', source: 'env2', target: 'osc1.level', amount: 0.2 } });
    return { op: 'modAdd', trackId: 'A', mod: { id: 'm2', source: 'lfo1', target: 'osc1.level', amount: 0.2, on: false } }; },
    expect: (s) => s.tracks.A.mods.find((m) => m.id === 'm3').on === true && s.tracks.A.mods.find((m) => m.id === 'm2').on === false },
  { name: 'modAdd with curve, via and way', make: () => ({ op: 'modAdd', trackId: 'A', mod: { id: 'm2', source: 'env2', target: 'osc1.level', amount: 0.2, curve: -0.5, via: 'lfo1', way: 'one' } }),
    expect: (s) => { const m = s.tracks.A.mods[s.tracks.A.mods.length - 1]; return m.curve === -0.5 && m.via === 'lfo1' && m.way === 'one'; } },
  { name: 'modAdd without them gets the plain values', make: () => ({ op: 'modAdd', trackId: 'A', mod: { id: 'm2', source: 'env2', target: 'osc1.level', amount: 0.2 } }),
    expect: (s) => { const m = s.tracks.A.mods[s.tracks.A.mods.length - 1]; return m.curve === 0 && m.via === '' && m.way === ''; } },
  { name: 'padName', make: () => ({ op: 'padName', trackId: 'B', pad: 'snare', name: 'Crack' }), expect: (s) => s.tracks.B.padNames.snare === 'Crack' },
  // Song format 19 (item 134): a synth's macro names; the field is left out while none has a name.
  { name: 'macroName', make: () => ({ op: 'macroName', trackId: 'A', macro: 'macro2', name: 'Wobble' }), expect: (s) => s.tracks.A.macroNames.macro2 === 'Wobble' && Object.keys(s.tracks.A.macroNames).length === 1 },
  { name: 'patchLoad synth with macro names', make: () => ({ op: 'patchLoad', trackId: 'A', params: { 'filter1.cutoff': 900 }, macroNames: { macro1: 'Air', macro9: 'x', macro2: '' } }),
    expect: (s) => s.tracks.A.macroNames.macro1 === 'Air' && Object.keys(s.tracks.A.macroNames).length === 1 },
  { name: 'padSound: a pad plays a sound of the bank', make: () => ({ op: 'padSound', trackId: 'B', pad: 'snare', sound: { kind: 'builtin', id: 'thud', extra: 1 } }),
    expect: (s) => JSON.stringify(s.tracks.B.padSounds) === '{"snare":{"kind":"builtin","id":"thud"}}' },
  { name: 'padSound null: the pad plays its drum again', make: (s) => { must(s, { op: 'padSound', trackId: 'B', pad: 'kick', sound: { kind: 'builtin', id: 'tone' } });
    return { op: 'padSound', trackId: 'B', pad: 'kick', sound: null }; }, expect: (s) => JSON.stringify(s.tracks.B.padSounds) === '{}' },
  { name: 'trackAdd sampler (its default sound)', make: () => ({ op: 'trackAdd', track: createTrack(defs, 'sampler', 'C', 'Smp', 4) }),
    expect: (s) => s.tracks.C.kind === 'sampler' && s.tracks.C.sound.id === 'tone' && s.tracks.C.params['pitch.keys'] === 1 },
  // Players' own sounds (song format 7).
  { name: 'soundAdd: a loaded sound into the song\'s table', make: () => ({ op: 'soundAdd', id: F1.id, sound: Object.assign({ extra: 1 }, F1.entry) }),
    expect: (s) => JSON.stringify(s.sounds[F1.id]) === JSON.stringify(F1.entry) },
  { name: 'soundAdd: a stereo sound at 44100 with a long name (cut to 64)', make: () => ({ op: 'soundAdd', id: F2.id, sound: Object.assign({}, F2.entry, { name: 'x'.repeat(80) }) }),
    expect: (s) => s.sounds[F2.id].name.length === 64 && s.sounds[F2.id].channels === 2 },
  { name: 'soundRemove: a sound nothing plays', make: (s) => { must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry }); return { op: 'soundRemove', id: F1.id }; },
    expect: (s) => JSON.stringify(s.sounds) === '{}' },
  { name: 'soundSet name', make: (s) => { must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry }); return { op: 'soundSet', id: F1.id, key: 'name', value: 'My kick' }; },
    expect: (s) => s.sounds[F1.id].name === 'My kick' },
  // Automation (song format 10).
  { name: 'autoAdd: a clip on the lead\'s pan with two points', make: () => ({ op: 'autoAdd', auto: { id: 'K1', name: 'Pan', lengthSteps: 32, target: { kind: 'track', id: 'A', sub: '', param: 'pan' },
    points: { q1: { id: 'q1', tick: 0, value: 0.5 }, q2: { id: 'q2', tick: 700, value: 1, tension: 0.3 } } } }),
    expect: (s) => s.autos.K1.lengthSteps === 32 && s.autos.K1.points.q2.tension === 0.3 && s.autos.K1.points.q1.tension === 0 && s.autos.K1.color === -1 },
  { name: 'autoRemove: the clip and its block go', make: (s) => { autoBase(s); return { op: 'autoRemove', autoId: 'K1' }; },
    expect: (s) => !s.autos.K1 && !s.placements.LK && !!s.placements.L1 },
  { name: 'autoRestore: a clip back with its block', make: () => ({ op: 'autoRestore', auto: { id: 'K1', target: { kind: 'mix', id: '0', sub: '', param: 'volume' }, points: {} },
    placements: [{ id: 'LK', patternId: 'K1', lane: 2, startStep: 8 }] }), expect: (s) => s.placements.LK.lengthSteps === 16 && s.autos.K1.lengthSteps === 16 },
  { name: 'autoSet lengthSteps', make: (s) => { autoBase(s); return { op: 'autoSet', autoId: 'K1', key: 'lengthSteps', value: 48 }; }, expect: (s) => s.autos.K1.lengthSteps === 48 },
  { name: 'autoPointAdd', make: (s) => { autoBase(s); return { op: 'autoPointAdd', autoId: 'K1', point: { id: 'q9', tick: 96, value: 0.75, tension: -1 } }; },
    expect: (s) => s.autos.K1.points.q9.value === 0.75 },
  { name: 'autoPointRemove', make: (s) => { autoBase(s); return { op: 'autoPointRemove', autoId: 'K1', pointId: 'q1' }; }, expect: (s) => !s.autos.K1.points.q1 },
  { name: 'autoPointSet tick and tension', make: (s) => { autoBase(s); return { op: 'autoPointSet', autoId: 'K1', pointId: 'q1', changes: { tick: 12, tension: 0.5 } }; },
    expect: (s) => s.autos.K1.points.q1.tick === 12 && s.autos.K1.points.q1.tension === 0.5 },
  { name: 'placeSet: a clip\'s block onto another clip', make: (s) => { autoBase(s); must(s, { op: 'autoAdd', auto: { id: 'K2', target: { kind: 'track', id: 'A', sub: '', param: 'pan' } } });
    return { op: 'placeSet', placementId: 'LK', changes: { patternId: 'K2' } }; }, expect: (s) => s.placements.LK.patternId === 'K2' },
  { name: 'trackSet sound: a sampler plays a loaded sound', make: (s) => { must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry });
    must(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'C', 'Smp', 4) });
    return { op: 'trackSet', trackId: 'C', key: 'sound', value: { kind: 'file', id: F1.id } }; }, expect: (s) => JSON.stringify(s.tracks.C.sound) === '{"kind":"file","id":"' + F1.id + '"}' },
  { name: 'padSound: a kit pad plays a loaded sound', make: (s) => { must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry });
    return { op: 'padSound', trackId: 'B', pad: 'kick', sound: { kind: 'file', id: F1.id } }; }, expect: (s) => s.tracks.B.padSounds.kick.kind === 'file' },
  { name: 'patchLoad sampler with a loaded sound, and a kit with loaded pad sounds (in one batch)', make: (s) => { must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry });
    must(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'C', 'Smp', 4) });
    return { op: 'batch', edits: [{ op: 'patchLoad', trackId: 'C', params: {}, sound: { kind: 'file', id: F1.id } }, { op: 'patchLoad', trackId: 'B', params: {}, padSounds: { snare: { kind: 'file', id: F1.id } } }] }; },
    expect: (s) => s.tracks.C.sound.id === F1.id && s.tracks.B.padSounds.snare.id === F1.id },
  { name: 'trackAdd sampler on a loaded sound', make: (s) => { must(s, { op: 'soundAdd', id: F2.id, sound: F2.entry });
    return { op: 'trackAdd', track: Object.assign(createTrack(defs, 'sampler', 'C', 'Smp', 4), { sound: { kind: 'file', id: F2.id } }) }; }, expect: (s) => s.tracks.C.sound.id === F2.id },
  { name: 'trackRestore: a loaded sound removed while the track was gone is left out (the sampler and the pad come back without it)', make: (s) => {
    must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry });
    must(s, { op: 'trackAdd', track: Object.assign(createTrack(defs, 'sampler', 'C', 'Smp', 4), { sound: { kind: 'file', id: F1.id } }) });
    must(s, { op: 'padSound', trackId: 'B', pad: 'kick', sound: { kind: 'file', id: F1.id } });
    must(s, { op: 'padSound', trackId: 'B', pad: 'snare', sound: { kind: 'builtin', id: 'thud' } });
    const backC = must(s, { op: 'trackRemove', trackId: 'C' });
    const backB = must(s, { op: 'trackRemove', trackId: 'B' });
    must(s, { op: 'soundRemove', id: F1.id });
    return { op: 'batch', edits: [backC, backB] }; },
    expect: (s) => s.tracks.C.sound === null && JSON.stringify(s.tracks.B.padSounds) === '{"snare":{"kind":"builtin","id":"thud"}}' && !!s.patterns.P2.parts.B },
  { name: 'trackAdd sampler without a sound (none: silence)', make: () => { const t = /** @type {any} */ (createTrack(defs, 'sampler', 'C', 'Smp', 4)); delete t.sound; return { op: 'trackAdd', track: t }; },
    expect: (s) => s.tracks.C.sound === null },
  { name: 'trackSet sound of a sampler', make: (s) => { must(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'C', 'Smp', 4) });
    return { op: 'trackSet', trackId: 'C', key: 'sound', value: { kind: 'builtin', id: 'thud' } }; }, expect: (s) => s.tracks.C.sound.id === 'thud' },
  { name: 'trackSet sound null', make: (s) => { must(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'C', 'Smp', 4) });
    return { op: 'trackSet', trackId: 'C', key: 'sound', value: null }; }, expect: (s) => s.tracks.C.sound === null },
  { name: 'paramSet sampler', make: (s) => { must(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'C', 'Smp', 4) });
    return { op: 'paramSet', trackId: 'C', param: 'loop.mode', value: 2.4 }; }, expect: (s) => s.tracks.C.params['loop.mode'] === 2 },
  { name: 'patchLoad sampler with its sound', make: (s) => { must(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'C', 'Smp', 4) });
    return { op: 'patchLoad', trackId: 'C', params: { 'play.start': 0.5 }, sound: { kind: 'builtin', id: 'thud' } }; },
    expect: (s) => s.tracks.C.sound.id === 'thud' && s.tracks.C.params['play.start'] === 0.5 && s.tracks.C.params['loop.mode'] === 0 },
  { name: 'patchLoad sampler without a sound keeps its sound', make: (s) => { must(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'C', 'Smp', 4) });
    must(s, { op: 'trackSet', trackId: 'C', key: 'sound', value: { kind: 'builtin', id: 'thud' } });
    return { op: 'patchLoad', trackId: 'C', params: { 'play.start': 0.3 } }; }, expect: (s) => s.tracks.C.sound.id === 'thud' && s.tracks.C.params['play.start'] === 0.3 },
  { name: 'patchLoad drums with pad sounds (and a kit without them clears them)', make: (s) => { must(s, { op: 'padSound', trackId: 'B', pad: 'kick', sound: { kind: 'builtin', id: 'tone' } });
    return { op: 'patchLoad', trackId: 'B', params: {}, padSounds: { snare: { kind: 'builtin', id: 'thud' } } }; },
    expect: (s) => JSON.stringify(s.tracks.B.padSounds) === '{"snare":{"kind":"builtin","id":"thud"}}' },
  { name: 'patchLoad drums with pad names', make: () => ({ op: 'patchLoad', trackId: 'B', params: { 'kick.tune': 3 }, padNames: { kick: 'Boom', nopad: 'x', snare: '' } }),
    expect: (s) => s.tracks.B.padNames.kick === 'Boom' && Object.keys(s.tracks.B.padNames).length === 1 },
  { name: 'lfoSet', make: () => ({ op: 'lfoSet', trackId: 'A', index: 1, shape: { points: [{ x: 0.1, y: 0 }, { x: 0.5, y: 0.5, curve: 0.5 }, { x: 0.9, y: 1 }] } }),
    expect: (s) => s.tracks.A.lfos[1].points[0].x === 0 && s.tracks.A.lfos[1].points[2].x === 1 },
  { name: 'curveSet (format 13): the drawn velocity curve, ends put at 0 and 1', make: () => ({ op: 'curveSet', trackId: 'A', index: 0, shape: { points: [{ x: 0.2, y: 0.1 }, { x: 0.5, y: 0.7, curve: -0.5 }, { x: 0.8, y: 0.9 }] } }),
    expect: (s) => s.tracks.A.curves.length === 1 && s.tracks.A.curves[0].points[0].x === 0 && s.tracks.A.curves[0].points[2].x === 1 && s.tracks.A.curves[0].points[1].curve === -0.5 },
  { name: 'patchLoad synth with a curve (format 13); left out = the straight line', make: () => ({ op: 'patchLoad', trackId: 'A', params: {}, curves: [{ points: [{ x: 0, y: 1 }, { x: 1, y: 0.5 }] }] }),
    expect: (s) => s.tracks.A.curves.length === 1 && s.tracks.A.curves[0].points[1].y === 0.5 },
  { name: 'fxAdd track', make: () => ({ op: 'fxAdd', trackId: 'B', fx: createEffect(defs, 'delay', 'f3') }), expect: (s) => s.tracks.B.effects.length === 1 },
  { name: 'mixFxPut into an empty master slot', make: () => ({ op: 'mixFxPut', mixer: 0, slot: 3, effect: createSlotEffect(defs, 'delay', 'mf2') }),
    expect: (s) => s.mixer[0].slots[3].id === 'mf2' && s.mixer[0].slots[0].id === 'mf1' && s.mixer[0].slots[1] === null },
  { name: 'fxRemove', make: () => ({ op: 'fxRemove', trackId: 'A', fxId: 'f1' }), expect: (s) => s.tracks.A.effects.map((f) => f.id).join() === 'f2' },
  { name: 'mixFxRemove master slot', make: () => ({ op: 'mixFxRemove', mixer: 0, slot: 0 }), expect: (s) => s.mixer[0].slots.every((f) => f === null) },
  { name: 'fxMove', make: () => ({ op: 'fxMove', trackId: 'A', fxId: 'f2', index: 0 }), expect: (s) => s.tracks.A.effects.map((f) => f.id).join() === 'f2,f1' },
  { name: 'fxSet param', make: () => ({ op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'time', value: 100 }), expect: (s) => s.tracks.A.effects[0].params.time === 100 },
  { name: 'fxSet on', make: () => ({ op: 'fxSet', trackId: 'A', fxId: 'f2', key: 'on', value: false }), expect: (s) => s.tracks.A.effects[1].on === false },
  { name: 'mixFxParam on the master', make: () => ({ op: 'mixFxParam', fxId: 'mf1', param: 'sync', value: 1 }), expect: (s) => s.mixer[0].slots[0].params.sync === 1 },
  { name: 'fxSet link to another track', make: () => ({ op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'B' }), expect: (s) => s.tracks.A.effects[0].link === 'B' },
  { name: 'mixFxSet link on the master to mixer track 2', make: () => ({ op: 'mixFxSet', fxId: 'mf1', key: 'link', value: '2' }), expect: (s) => s.mixer[0].slots[0].link === '2' },
  { name: 'fxSet link back to empty', make: (s) => { must(s, { op: 'fxSet', trackId: 'A', fxId: 'f2', key: 'link', value: 'B' });
    return { op: 'fxSet', trackId: 'A', fxId: 'f2', key: 'link', value: '' }; }, expect: (s) => s.tracks.A.effects[1].link === '' },
  { name: 'fxAdd with a link', make: () => ({ op: 'fxAdd', trackId: 'B', fx: Object.assign(createEffect(defs, 'delay', 'f3'), { link: 'A' }) }),
    expect: (s) => s.tracks.B.effects[0].link === 'A' },
  { name: 'fxAdd old effect without link gets link ""', make: () => ({ op: 'fxAdd', trackId: 'B', fx: { id: 'f3', type: 'delay', on: true, params: {} } }),
    expect: (s) => s.tracks.B.effects[0].link === '' },
  { name: 'trackRemove clears links to it (undo puts them back)', make: (s) => {
    must(s, { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'B' });
    must(s, { op: 'mixFxSet', fxId: 'mf1', key: 'link', value: '1' });
    return { op: 'trackRemove', trackId: 'B' };
  }, expect: (s) => !s.tracks.B && s.tracks.A.effects[0].link === '' && s.mixer[0].slots[0].link === '1' },
  // The mixer (song format 5).
  { name: 'trackSet mixer (the instrument plays into mixer track 3)', make: () => ({ op: 'trackSet', trackId: 'A', key: 'mixer', value: 3 }),
    expect: (s) => s.tracks.A.mixer === 3 && s.tracks.B.mixer === 0 },
  { name: 'trackSet mixer back to the master', make: (s) => { must(s, { op: 'trackSet', trackId: 'A', key: 'mixer', value: 2 }); return { op: 'trackSet', trackId: 'A', key: 'mixer', value: 0 }; },
    expect: (s) => s.tracks.A.mixer === 0 },
  { name: 'trackAdd on a mixer track', make: () => ({ op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'C', 'C', 0), { mixer: 4 }) }),
    expect: (s) => s.tracks.C.mixer === 4 },
  { name: 'mixSet name', make: () => ({ op: 'mixSet', mixer: 2, key: 'name', value: 'Drum bus' }), expect: (s) => s.mixer[2].name === 'Drum bus' },
  { name: 'mixSet color', make: () => ({ op: 'mixSet', mixer: 2, key: 'color', value: 5 }), expect: (s) => s.mixer[2].color === 5 },
  { name: 'mixSet color back to the default (-1)', make: (s) => { must(s, { op: 'mixSet', mixer: 2, key: 'color', value: 5 }); return { op: 'mixSet', mixer: 2, key: 'color', value: -1 }; },
    expect: (s) => s.mixer[2].color === -1 },
  { name: 'mixSet volume (clamped to 1.5)', make: () => ({ op: 'mixSet', mixer: 1, key: 'volume', value: 9 }), expect: (s) => s.mixer[1].volume === 1.5 },
  { name: 'mixSet pan', make: () => ({ op: 'mixSet', mixer: 4, key: 'pan', value: -0.5 }), expect: (s) => s.mixer[4].pan === -0.5 },
  { name: 'mixSet mute', make: () => ({ op: 'mixSet', mixer: 1, key: 'mute', value: true }), expect: (s) => s.mixer[1].mute === true },
  { name: 'mixSet mute on the master', make: () => ({ op: 'mixSet', mixer: 0, key: 'mute', value: true }), expect: (s) => s.mixer[0].mute === true },
  { name: 'mixSet solo', make: () => ({ op: 'mixSet', mixer: 3, key: 'solo', value: true }), expect: (s) => s.mixer[3].solo === true && anyMixerSolo(s) },
  { name: 'mixSet pan on the master', make: () => ({ op: 'mixSet', mixer: 0, key: 'pan', value: 0.25 }), expect: (s) => s.mixer[0].pan === 0.25 },
  { name: 'mixFxPut straight into the last slot of a mixer track (gaps are fine)', make: () => ({ op: 'mixFxPut', mixer: 1, slot: 3, effect: createSlotEffect(defs, 'delay', 'x1') }),
    expect: (s) => s.mixer[1].slots[3].id === 'x1' && s.mixer[1].slots[0] === null && slotEffects(s.mixer[1]).length === 1 && s.mixer[1].slots[3].mix === 1 },
  { name: 'mixFxPut with a mix and a link', make: () => ({ op: 'mixFxPut', mixer: 2, slot: 1, effect: Object.assign(createSlotEffect(defs, 'delay', 'x1'), { mix: 0.5, link: '1', on: false }) }),
    expect: (s) => s.mixer[2].slots[1].mix === 0.5 && s.mixer[2].slots[1].link === '1' && s.mixer[2].slots[1].on === false },
  { name: 'mixFxPut without a mix gets 1 (all of it)', make: () => ({ op: 'mixFxPut', mixer: 2, slot: 0, effect: { id: 'x1', type: 'delay', on: true, params: {} } }),
    expect: (s) => s.mixer[2].slots[0].mix === 1 && s.mixer[2].slots[0].link === '' && s.mixer[2].slots[0].params.time === 375 },
  { name: 'mixFxRemove with the right fxId', make: () => ({ op: 'mixFxRemove', mixer: 0, slot: 0, fxId: 'mf1' }), expect: (s) => s.mixer[0].slots[0] === null },
  { name: 'mixFxMove to an empty slot of the same mixer track', make: () => ({ op: 'mixFxMove', mixer: 0, from: 0, to: 2 }),
    expect: (s) => s.mixer[0].slots[0] === null && s.mixer[0].slots[2].id === 'mf1' },
  { name: 'mixFxMove onto a full slot swaps the two', make: (s) => { must(s, { op: 'mixFxPut', mixer: 0, slot: 2, effect: createSlotEffect(defs, 'delay', 'mf2') }); return { op: 'mixFxMove', mixer: 0, from: 0, to: 2, fxId: 'mf1' }; },
    expect: (s) => s.mixer[0].slots[0].id === 'mf2' && s.mixer[0].slots[2].id === 'mf1' },
  { name: 'mixFxMove to another mixer track', make: () => ({ op: 'mixFxMove', mixer: 0, from: 0, toMixer: 3, to: 1 }),
    expect: (s) => s.mixer[0].slots[0] === null && s.mixer[3].slots[1].id === 'mf1' },
  { name: 'mixFxMove swap across mixer tracks (links allowed on both sides)', make: (s) => {
    must(s, { op: 'mixFxPut', mixer: 2, slot: 0, effect: Object.assign(createSlotEffect(defs, 'delay', 'x2'), { link: '1' }) });
    must(s, { op: 'mixFxSet', fxId: 'mf1', key: 'link', value: '3' });
    return { op: 'mixFxMove', mixer: 0, from: 0, toMixer: 2, to: 0 };
  }, expect: (s) => s.mixer[0].slots[0].id === 'x2' && s.mixer[2].slots[0].id === 'mf1' && s.mixer[2].slots[0].link === '3' },
  { name: 'mixFxSet on', make: () => ({ op: 'mixFxSet', fxId: 'mf1', key: 'on', value: false }), expect: (s) => s.mixer[0].slots[0].on === false },
  { name: 'mixFxSet mix (clamped)', make: () => ({ op: 'mixFxSet', fxId: 'mf1', key: 'mix', value: -3 }), expect: (s) => s.mixer[0].slots[0].mix === 0 },
  { name: 'mixFxSet mix in part', make: () => ({ op: 'mixFxSet', fxId: 'mf1', key: 'mix', value: 0.5 }), expect: (s) => s.mixer[0].slots[0].mix === 0.5 },
  { name: 'mixFxSet mix 0', make: () => ({ op: 'mixFxSet', fxId: 'mf1', key: 'mix', value: 0 }), expect: (s) => s.mixer[0].slots[0].mix === 0 },
  { name: 'mixFxSet link back to ""', make: (s) => { must(s, { op: 'mixFxSet', fxId: 'mf1', key: 'link', value: '4' }); return { op: 'mixFxSet', fxId: 'mf1', key: 'link', value: '' }; },
    expect: (s) => s.mixer[0].slots[0].link === '' },
  { name: 'mixFxSet type (a fresh effect: same id, on, mix, link; params at their defaults)', make: (s) => {
    must(s, { op: 'mixFxParam', fxId: 'mf1', param: 'time', value: 99 });
    must(s, { op: 'mixFxSet', fxId: 'mf1', key: 'mix', value: 0.4 });
    return { op: 'mixFxSet', fxId: 'mf1', key: 'type', value: 'gate' };
  }, expect: (s) => s.mixer[0].slots[0].type === 'gate' && s.mixer[0].slots[0].id === 'mf1' && s.mixer[0].slots[0].mix === 0.4 && s.mixer[0].slots[0].params.amount === 0.5 && !('time' in s.mixer[0].slots[0].params) },
  { name: 'mixFxParam (clamped)', make: () => ({ op: 'mixFxParam', fxId: 'mf1', param: 'time', value: 99999 }), expect: (s) => s.mixer[0].slots[0].params.time === 2000 },
  { name: 'mixFxParam on a numbered mixer track', make: (s) => { must(s, { op: 'mixFxPut', mixer: 4, slot: 3, effect: createSlotEffect(defs, 'delay', 'x3') }); return { op: 'mixFxParam', fxId: 'x3', param: 'mix', value: 0.9 }; },
    expect: (s) => s.mixer[4].slots[3].params.mix === 0.9 && s.mixer[4].slots[3].mix === 1 },
  // Mixer routes (song format 8).
  { name: 'mixRouteSet: a new route into another mixer track, as well as into the master (kept in the order of to)', make: () => ({ op: 'mixRouteSet', mixer: 3, to: 1, amount: 0.6 }),
    expect: (s) => JSON.stringify(s.mixer[3].routes) === '[{"to":0,"amount":1},{"to":1,"amount":0.6}]' },
  { name: 'mixRouteSet without an amount: a new route gets 1 (all of it)', make: () => ({ op: 'mixRouteSet', mixer: 1, to: 4 }),
    expect: (s) => JSON.stringify(s.mixer[1].routes) === '[{"to":0,"amount":1},{"to":4,"amount":1}]' },
  { name: 'mixRouteSet changes the amount of a route that is there', make: () => ({ op: 'mixRouteSet', mixer: 2, to: 0, amount: 0.25 }),
    expect: (s) => JSON.stringify(s.mixer[2].routes) === '[{"to":0,"amount":0.25}]' },
  { name: 'mixRouteSet without an amount keeps the amount of the route that is there', make: (s) => { must(s, { op: 'mixRouteSet', mixer: 2, to: 3, amount: 0.3 }); must(s, { op: 'mixRouteSet', mixer: 2, to: 0, amount: 0.5 }); return { op: 'mixRouteSet', mixer: 2, to: 1 }; },
    expect: (s) => JSON.stringify(s.mixer[2].routes) === '[{"to":0,"amount":0.5},{"to":1,"amount":1},{"to":3,"amount":0.3}]' },
  { name: 'mixRouteSet amount clamped to 0..1', make: () => ({ op: 'mixRouteSet', mixer: 4, to: 2, amount: 7 }),
    expect: (s) => JSON.stringify(s.mixer[4].routes) === '[{"to":0,"amount":1},{"to":2,"amount":1}]' },
  { name: 'mixRouteSet amount 0 is a route that sends nothing (it stays)', make: () => ({ op: 'mixRouteSet', mixer: 4, to: 0, amount: -2 }),
    expect: (s) => JSON.stringify(s.mixer[4].routes) === '[{"to":0,"amount":0}]' },
  { name: 'mixRouteSet a chain of three (1 into 2 into 3) is fine', make: (s) => { must(s, { op: 'mixRouteSet', mixer: 1, to: 2 }); return { op: 'mixRouteSet', mixer: 2, to: 3, amount: 0.5 }; },
    expect: (s) => routeOf(s, 1, 2) !== null && routeOf(s, 2, 3) !== null && /** @type {any} */ (routeOf(s, 2, 3)).amount === 0.5 },
  { name: 'mixRouteSet a route back into the master again after it was taken out', make: (s) => { must(s, { op: 'mixRouteRemove', mixer: 3, to: 0 }); return { op: 'mixRouteSet', mixer: 3, to: 0, amount: 0.8 }; },
    expect: (s) => JSON.stringify(s.mixer[3].routes) === '[{"to":0,"amount":0.8}]' },
  { name: 'mixRouteRemove one of two routes', make: (s) => { must(s, { op: 'mixRouteSet', mixer: 1, to: 3, amount: 0.4 }); return { op: 'mixRouteRemove', mixer: 1, to: 0 }; },
    expect: (s) => JSON.stringify(s.mixer[1].routes) === '[{"to":3,"amount":0.4}]' },
  { name: 'mixRouteRemove the last route: the track is left with none (silent), which is allowed', make: () => ({ op: 'mixRouteRemove', mixer: 2, to: 0 }),
    expect: (s) => JSON.stringify(s.mixer[2].routes) === '[]' && !reachesMaster(s, 2) },
  { name: 'mixRouteOnly: "into this track only" replaces every route by one (a new one)', make: (s) => { must(s, { op: 'mixRouteSet', mixer: 1, to: 2, amount: 0.3 }); return { op: 'mixRouteOnly', mixer: 1, to: 3, amount: 0.9 }; },
    expect: (s) => JSON.stringify(s.mixer[1].routes) === '[{"to":3,"amount":0.9}]' },
  { name: 'mixRouteOnly onto a route that is there keeps its amount when none is given', make: (s) => { must(s, { op: 'mixRouteSet', mixer: 1, to: 2, amount: 0.3 }); return { op: 'mixRouteOnly', mixer: 1, to: 2 }; },
    expect: (s) => JSON.stringify(s.mixer[1].routes) === '[{"to":2,"amount":0.3}]' },
  { name: 'mixRouteOnly on a track with no route at all', make: (s) => { must(s, { op: 'mixRouteRemove', mixer: 4, to: 0 }); return { op: 'mixRouteOnly', mixer: 4, to: 1 }; },
    expect: (s) => JSON.stringify(s.mixer[4].routes) === '[{"to":1,"amount":1}]' },
  { name: 'mixRouteOnly back into the master only (several routes before)', make: (s) => { must(s, { op: 'mixRouteSet', mixer: 2, to: 1, amount: 0.5 }); must(s, { op: 'mixRouteSet', mixer: 2, to: 4, amount: 0.2 }); must(s, { op: 'mixRouteSet', mixer: 2, to: 0, amount: 0.6 }); return { op: 'mixRouteOnly', mixer: 2, to: 0, amount: 1 }; },
    expect: (s) => JSON.stringify(s.mixer[2].routes) === '[{"to":0,"amount":1}]' },
  { name: 'trackRemove keeps the removed track\'s own links', make: (s) => {
    must(s, { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'B' });
    return { op: 'trackRemove', trackId: 'A' };
  }, expect: (s) => !s.tracks.A },
  { name: 'trackAdd with an effect linked to another track', make: () => ({ op: 'trackAdd',
    track: Object.assign(createTrack(defs, 'synth', 'C', 'C', 0), { effects: [Object.assign(createEffect(defs, 'delay', 'cf'), { link: 'B' })] }) }),
    expect: (s) => s.tracks.C.effects[0].link === 'B' },
  { name: 'patchLoad drums: a whole kit, mods and lfos empty', make: () => ({ op: 'patchLoad', trackId: 'B',
    params: { 'kick.tune': 3, 'kick.level': 0.5, 'snare.tune': -7, 'snare.level': 0.25, 'kit.drive': 0.75, 'osc1.level': 0.1 }, mods: [], lfos: [] }),
    expect: (s) => s.tracks.B.params['snare.tune'] === -7 && s.tracks.B.params['kit.drive'] === 0.75 && !('osc1.level' in s.tracks.B.params) &&
      Object.keys(s.tracks.B.params).length === 5 && s.tracks.B.mods.length === 0 && s.tracks.B.lfos.length === 0 },
  { name: 'patchLoad drums: out of range values clamped to the drum defs', make: () => ({ op: 'patchLoad', trackId: 'B', params: { 'kick.tune': 99, 'snare.level': -1 } }),
    expect: (s) => s.tracks.B.params['kick.tune'] === 24 && s.tracks.B.params['snare.level'] === 0 && s.tracks.B.params['kick.level'] === 0.9 },
  { name: 'patternAdd an empty pattern (only an id: at the end, shown as "Pattern 4")', make: () => ({ op: 'patternAdd', pattern: { id: 'P4' } }),
    expect: (s) => s.patternOrder.join() === 'P1,P2,P3,P4' && JSON.stringify(s.patterns.P4) === '{"id":"P4","name":"","color":-1,"lengthSteps":16,"fixedSteps":null,"parts":{}}' && patternLabel(s, 'P4') === 'Pattern 4' },
  { name: 'patternAdd from createPattern (name, length, colour)', make: () => ({ op: 'patternAdd', pattern: createPattern('P4', 'Four', 8, 3) }),
    expect: (s) => s.patterns.P4.name === 'Four' && s.patterns.P4.lengthSteps === 8 && s.patterns.P4.color === 3 && patternIsEmpty(s.patterns.P4) },
  { name: 'patternAdd at an index', make: () => ({ op: 'patternAdd', pattern: createPattern('P4', 'Four', 8), index: 1 }),
    expect: (s) => s.patternOrder.join() === 'P1,P4,P2,P3' },
  { name: 'patternAdd at index 0', make: () => ({ op: 'patternAdd', pattern: createPattern('P4', 'Four', 8), index: 0 }),
    expect: (s) => s.patternOrder.join() === 'P4,P1,P2,P3' },
  { name: 'patternAdd: an index past the end is clamped to the end', make: () => ({ op: 'patternAdd', pattern: createPattern('P4', 'Four', 8), index: 99 }),
    expect: (s) => s.patternOrder.join() === 'P1,P2,P3,P4' },
  { name: 'patternAdd: an index below 0 is clamped to the front', make: () => ({ op: 'patternAdd', pattern: createPattern('P4', 'Four', 8), index: -3 }),
    expect: (s) => s.patternOrder.join() === 'P4,P1,P2,P3' },
  { name: 'patternAdd with the parts of two instruments (the same note id in both)', make: () => ({ op: 'patternAdd', pattern: { id: 'P4', name: 'N', color: 2, lengthSteps: 16, parts: {
    A: { notes: { a: { id: 'a', start: 0, length: 6, pitch: 61, vel: 1 } }, rowSteps: { 61: 5 } },
    B: { notes: { a: { id: 'a', start: 0, length: 6, pitch: 37, vel: 1 } } },
  } } }), expect: (s) => s.patterns.P4.parts.A.notes.a.pitch === 61 && s.patterns.P4.parts.B.notes.a.pitch === 37 && s.patterns.P4.parts.A.rowSteps['61'] === 5 &&
      JSON.stringify(s.patterns.P4.parts.B.rowSteps) === '{}' && s.patterns.P4.parts.A.notes.a.chance === 1 && s.patterns.P4.color === 2 },
  { name: 'patternAdd with a part that only has row lengths', make: () => ({ op: 'patternAdd', pattern: { id: 'P4', lengthSteps: 16, parts: { B: { rowSteps: { 36: 3, 37: 5 } } } } }),
    expect: (s) => s.patterns.P4.parts.B.rowSteps['36'] === 3 && s.patterns.P4.parts.B.rowSteps['37'] === 5 && JSON.stringify(s.patterns.P4.parts.B.notes) === '{}' },
  { name: 'patternAdd: a part with nothing in it is left out', make: () => ({ op: 'patternAdd', pattern: { id: 'P4', parts: { A: { notes: {}, rowSteps: {} }, B: {} } } }),
    expect: (s) => JSON.stringify(s.patterns.P4.parts) === '{}' },
  { name: 'patternAdd: a drum part\'s pitch outside the pads is clamped (not refused)', make: () => ({ op: 'patternAdd', pattern: { id: 'P4', parts: { B: { notes: { a: { id: 'a', start: 0, length: 6, pitch: 90 } } } } } }),
    expect: (s) => s.patterns.P4.parts.B.notes.a.pitch === 37 },
  { name: 'patternRemove (its blocks go with it, the instrument stays)', make: () => ({ op: 'patternRemove', patternId: 'P1' }),
    expect: (s) => !s.patterns.P1 && !s.placements.L1 && s.patternOrder.join() === 'P2,P3' && !!s.placements.L2 && !!s.placements.L3 && !!s.tracks.A },
  { name: 'patternRemove of an empty pattern that is placed twice', make: (s) => {
    must(s, { op: 'placeAdd', placement: { id: 'L4', patternId: 'P3', lane: 3, startStep: 0 } });
    return { op: 'patternRemove', patternId: 'P3' };
  }, expect: (s) => !s.placements.L3 && !s.placements.L4 && s.patternOrder.join() === 'P1,P2' },
  { name: 'patternRemove of a pattern in the middle of the list (the restore puts it back there)', make: () => ({ op: 'patternRemove', patternId: 'P2' }),
    expect: (s) => s.patternOrder.join() === 'P1,P3' && !s.placements.L2 },
  { name: 'patternRestore', make: (s) => must(s, { op: 'patternRemove', patternId: 'P1' }),
    expect: (s) => s.patternOrder.join() === 'P1,P2,P3' && s.patterns.P1.parts.A.notes.n1.pitch === 60 && s.placements.L1.lane === 0 && s.placements.L1.lengthSteps === 32 },
  { name: 'patternRestore by hand with placements on two lanes', make: () => ({ op: 'patternRestore', pattern: createPattern('P4', 'X', 4), index: 1,
    placements: [{ id: 'L9', patternId: 'P4', lane: 2, startStep: 4, lengthSteps: 4 }, { id: 'L8', patternId: 'P4', lane: 0, startStep: 0 }] }),
    expect: (s) => s.placements.L9.patternId === 'P4' && s.placements.L9.lane === 2 && s.placements.L8.lengthSteps === 4 && s.patternOrder.join() === 'P1,P4,P2,P3' },
  { name: 'patternRestore: a part of a track that is no longer in the song is left out, the rest comes back', make: () => ({ op: 'patternRestore', index: 0, placements: [],
    pattern: { id: 'P4', name: 'X', color: 1, lengthSteps: 8, parts: {
      GONE: { notes: { g: { id: 'g', start: 0, length: 6, pitch: 60 } } },
      B: { notes: { b: { id: 'b', start: 0, length: 6, pitch: 36 } } },
    } } }), expect: (s) => s.patternOrder[0] === 'P4' && !('GONE' in s.patterns.P4.parts) && s.patterns.P4.parts.B.notes.b.pitch === 36 && s.patterns.P4.color === 1 },
  { name: 'patternSet name', make: () => ({ op: 'patternSet', patternId: 'P1', key: 'name', value: 'Uno' }), expect: (s) => s.patterns.P1.name === 'Uno' && patternLabel(s, 'P1') === 'Uno' },
  { name: 'patternSet name "" (it is then shown by its place)', make: () => ({ op: 'patternSet', patternId: 'P2', key: 'name', value: '' }),
    expect: (s) => s.patterns.P2.name === '' && patternLabel(s, 'P2') === 'Pattern 2' },
  { name: 'patternSet color', make: () => ({ op: 'patternSet', patternId: 'P1', key: 'color', value: 7 }), expect: (s) => s.patterns.P1.color === 7 && s.patterns.P2.color === -1 },
  { name: 'patternSet color back to -1 (the default colour)', make: (s) => { must(s, { op: 'patternSet', patternId: 'P1', key: 'color', value: 5 });
    return { op: 'patternSet', patternId: 'P1', key: 'color', value: -1 }; }, expect: (s) => s.patterns.P1.color === -1 },
  { name: 'patternSet lengthSteps', make: () => ({ op: 'patternSet', patternId: 'P1', key: 'lengthSteps', value: 64 }),
    expect: (s) => s.patterns.P1.lengthSteps === 64 && patternLengthTicks(s.patterns.P1) === 64 * 24 && Object.keys(s.patterns.P1.parts.A.notes).length === 2 },
  { name: 'patternFit (item 78): a pattern longer than its notes takes their length (whole bars); a block as long as it follows, up to the next block on its lane', make: (s) => {
    must(s, { op: 'patternSet', patternId: 'P1', key: 'lengthSteps', value: 64 });
    must(s, { op: 'placeSet', placementId: 'L1', changes: { lengthSteps: 64 } });
    must(s, { op: 'placeRemove', placementId: 'L3' });
    return { op: 'patternFit', patternId: 'P1' }; }, expect: (s) => s.patterns.P1.lengthSteps === 16 && s.placements.L1.lengthSteps === 16 },
  { name: 'patternFit (item 78) in a batch after a note past the end: the pattern gets longer, a block that was as long follows it up to the next block on its lane; the batch\'s undo takes the note out first, then fits (back to one bar)', make: (s) => {
    must(s, { op: 'placeSet', placementId: 'L1', changes: { lengthSteps: 16 } });
    return { op: 'batch', edits: [{ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n9', start: 400, length: 24, pitch: 62 } }, { op: 'patternFit', patternId: 'P1' }] }; },
    expect: (s) => s.patterns.P1.lengthSteps === 32 && s.placements.L1.lengthSteps === 32 },
  { name: 'trackSet preset (item 78, format 12): the name of the sound, the same for everyone', make: () => ({ op: 'trackSet', trackId: 'A', key: 'preset', value: { id: 'lead-1', name: 'Bright lead' } }),
    expect: (s) => JSON.stringify(s.tracks.A.preset) === '{"id":"lead-1","name":"Bright lead"}' },
  { name: 'patchLoad with its preset name (item 78): the sound and its name in one edit; undo gives the old name back', make: (s) => {
    must(s, { op: 'trackSet', trackId: 'A', key: 'preset', value: { id: 'init', name: 'Init' } });
    return { op: 'patchLoad', trackId: 'A', params: { 'osc1.level': 0.3 }, mods: [], lfos: [], preset: { id: 'pad-2', name: 'Glass pad' } }; },
    expect: (s) => s.tracks.A.preset.name === 'Glass pad' && s.tracks.A.params['osc1.level'] === 0.3 },
  { name: 'patternSet fixedSteps with its patternFit (item 126, format 18): the pattern is 3 beats long by hand, a block as long as it follows; the undo goes back to Auto and one bar', make: (s) => {
    must(s, { op: 'placeSet', placementId: 'L1', changes: { lengthSteps: 16 } });
    return { op: 'batch', edits: [{ op: 'patternSet', patternId: 'P1', key: 'fixedSteps', value: 12 }, { op: 'patternFit', patternId: 'P1' }] }; },
    expect: (s) => s.patterns.P1.fixedSteps === 12 && s.patterns.P1.lengthSteps === 12 && s.placements.L1.lengthSteps === 12 },
  { name: 'patternFit (item 126): a pattern with a length set by hand keeps it: a note past its end and a floor do not make it longer', make: (s) => {
    must(s, { op: 'batch', edits: [{ op: 'patternSet', patternId: 'P1', key: 'fixedSteps', value: 20 }, { op: 'patternFit', patternId: 'P1' }] });
    return { op: 'batch', edits: [{ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n9', start: 700, length: 24, pitch: 62 } }, { op: 'patternFit', patternId: 'P1', floor: 64 }] }; },
    expect: (s) => s.patterns.P1.fixedSteps === 20 && s.patterns.P1.lengthSteps === 20 && !!s.patterns.P1.parts.A.notes.n9 },
  { name: 'patternSet fixedSteps null (item 126): back to Auto, the pattern takes the length of what is in it again', make: (s) => {
    must(s, { op: 'batch', edits: [{ op: 'patternSet', patternId: 'P1', key: 'fixedSteps', value: 5 }, { op: 'patternFit', patternId: 'P1' }] });
    return { op: 'batch', edits: [{ op: 'patternSet', patternId: 'P1', key: 'fixedSteps', value: null }, { op: 'patternFit', patternId: 'P1' }] }; },
    expect: (s) => s.patterns.P1.fixedSteps === null && s.patterns.P1.lengthSteps === 16 },
  { name: 'patternDup (item 126): the copy keeps the length set by hand', make: (s) => {
    must(s, { op: 'batch', edits: [{ op: 'patternSet', patternId: 'P1', key: 'fixedSteps', value: 28 }, { op: 'patternFit', patternId: 'P1' }] });
    return { op: 'patternDup', patternId: 'P1', newId: 'P8' }; },
    expect: (s) => s.patterns.P8.fixedSteps === 28 && s.patterns.P8.lengthSteps === 28 },
  { name: 'patternFit with a floor (an undo\'s): at least that long', make: () => ({ op: 'patternFit', patternId: 'P1', floor: 48 }), expect: (s) => s.patterns.P1.lengthSteps === 48 },
  { name: 'patternFit (item 93) after a note past the end: a block as long as the pattern grows only up to the next block on its lane; the undo names it, so it gets its length back', make: (s) => {
    must(s, { op: 'placeRemove', placementId: 'L1' });
    must(s, { op: 'placeAdd', placement: { id: 'L4', patternId: 'P1', lane: 0, startStep: 8, lengthSteps: 16 } });
    return { op: 'batch', edits: [{ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n9', start: 400, length: 24, pitch: 62 } }, { op: 'patternFit', patternId: 'P1' }] }; },
    expect: (s) => s.patterns.P1.lengthSteps === 32 && s.placements.L4.lengthSteps === 24 },
  { name: 'patternFit with blocks (item 93, an undo\'s): a block that is `from` long is made `to` long; one that is not is left as it is', make: (s) => {
    must(s, { op: 'placeAdd', placement: { id: 'L4', patternId: 'P1', lane: 6, startStep: 0, lengthSteps: 24 } });
    return { op: 'patternFit', patternId: 'P1', blocks: { L4: [24, 16], L1: [20, 4] } }; },
    expect: (s) => s.patterns.P1.lengthSteps === 16 && s.placements.L4.lengthSteps === 16 && s.placements.L1.lengthSteps === 32 },
  { name: 'noteAdd ifFree (item 78): the spot is free, the note goes in', make: () => ({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n3', start: 96, length: 12, pitch: 60 }, ifFree: { from: 96, to: 120, how: 'starts' } }),
    expect: (s) => !!s.patterns.P1.parts.A.notes.n3 },
  { name: 'placeAdd ifFree (item 78): the stretch of the lane is free, the block goes in', make: () => ({ op: 'placeAdd', placement: { id: 'L4', patternId: 'P3', lane: 2, startStep: 128, lengthSteps: 16 }, ifFree: true }),
    expect: (s) => !!s.placements.L4 },
  { name: 'patternMove to the front', make: () => ({ op: 'patternMove', patternId: 'P3', index: 0 }),
    expect: (s) => s.patternOrder.join() === 'P3,P1,P2' && patternLabel(s, 'P3') === 'Three' },
  { name: 'patternMove one place down', make: () => ({ op: 'patternMove', patternId: 'P1', index: 1 }), expect: (s) => s.patternOrder.join() === 'P2,P1,P3' },
  { name: 'patternMove past the end is clamped to the end', make: () => ({ op: 'patternMove', patternId: 'P1', index: 99 }), expect: (s) => s.patternOrder.join() === 'P2,P3,P1' },
  { name: 'patternDup (right after the source, same name, colour, length and notes; blocks not copied)', make: (s) => {
    must(s, { op: 'patternSet', patternId: 'P1', key: 'color', value: 9 });
    return { op: 'patternDup', patternId: 'P1', newId: 'P4' };
  }, expect: (s) => s.patternOrder.join() === 'P1,P4,P2,P3' && s.patterns.P4.name === 'One' && s.patterns.P4.color === 9 && s.patterns.P4.lengthSteps === 16 &&
      JSON.stringify(s.patterns.P4.parts) === JSON.stringify(s.patterns.P1.parts) && s.patterns.P4.parts !== s.patterns.P1.parts &&
      Object.keys(s.placements).filter((id) => s.placements[id].patternId === 'P4').length === 0 && Object.keys(s.placements).length === 3 },
  { name: 'patternDup with a name and an index', make: () => ({ op: 'patternDup', patternId: 'P2', newId: 'P4', name: 'Beat 2', index: 0 }),
    expect: (s) => s.patternOrder.join() === 'P4,P1,P2,P3' && s.patterns.P4.name === 'Beat 2' && s.patterns.P4.parts.B.notes.d1.pitch === 36 },
  { name: 'patternDup with the name "" (the copy is then shown by its place)', make: () => ({ op: 'patternDup', patternId: 'P1', newId: 'P4', name: '' }),
    expect: (s) => s.patterns.P4.name === '' && patternLabel(s, 'P4') === 'Pattern 2' },
  { name: 'patternDup: an index past the end is clamped', make: () => ({ op: 'patternDup', patternId: 'P1', newId: 'P4', index: 50 }), expect: (s) => s.patternOrder.join() === 'P1,P2,P3,P4' },
  { name: 'patternDup of the last pattern, an empty one', make: () => ({ op: 'patternDup', patternId: 'P3', newId: 'P4' }),
    expect: (s) => s.patternOrder.join() === 'P1,P2,P3,P4' && s.patterns.P4.lengthSteps === 32 && JSON.stringify(s.patterns.P4.parts) === '{}' },
  { name: 'patternDup of a pattern with two instruments and row lengths', make: (s) => {
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'n1', start: 12, length: 6, pitch: 37, chance: 0.5, repeat: 2 } });
    must(s, { op: 'rowSet', patternId: 'P1', trackId: 'B', pitch: 37, steps: 3 });
    must(s, { op: 'rowSet', patternId: 'P1', trackId: 'A', pitch: 60, steps: 7 });
    return { op: 'patternDup', patternId: 'P1', newId: 'P4' };
  }, expect: (s) => s.patterns.P4.parts.B.notes.n1.repeat === 2 && s.patterns.P4.parts.A.notes.n1.pitch === 60 && s.patterns.P4.parts.B.rowSteps['37'] === 3 && s.patterns.P4.parts.A.rowSteps['60'] === 7 },
  { name: 'rowSet sets a row length (drum pad)', make: () => ({ op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 37, steps: 3 }),
    expect: (s) => s.patterns.P2.parts.B.rowSteps['37'] === 3 && Object.keys(s.patterns.P2.parts.B.rowSteps).length === 1 },
  { name: 'rowSet sets a row length (synth key)', make: () => ({ op: 'rowSet', patternId: 'P1', trackId: 'A', pitch: 60, steps: 5 }),
    expect: (s) => s.patterns.P1.parts.A.rowSteps['60'] === 5 },
  { name: 'rowSet changes a row length (undo gives the old one back)', make: (s) => { must(s, { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36, steps: 3 });
    return { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36, steps: 7 }; }, expect: (s) => s.patterns.P2.parts.B.rowSteps['36'] === 7 },
  { name: 'rowSet steps 0 clears a row length (undo puts it back)', make: (s) => { must(s, { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36, steps: 3 });
    return { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36, steps: 0 }; }, expect: (s) => !('36' in s.patterns.P2.parts.B.rowSteps) },
  { name: 'rowSet makes a part for an instrument that had nothing in the pattern (the undo takes the part away again)', make: () => ({ op: 'rowSet', patternId: 'P2', trackId: 'A', pitch: 60, steps: 5 }),
    expect: (s) => s.patterns.P2.parts.A.rowSteps['60'] === 5 && JSON.stringify(s.patterns.P2.parts.A.notes) === '{}' && !!s.patterns.P2.parts.B.notes.d1 && !('rowSteps' in s.patterns.P2) },
  { name: 'rowSet steps 0 on the only thing in a part removes the part', make: (s) => { must(s, { op: 'rowSet', patternId: 'P3', trackId: 'A', pitch: 60, steps: 4 });
    return { op: 'rowSet', patternId: 'P3', trackId: 'A', pitch: 60, steps: 0 }; }, expect: (s) => JSON.stringify(s.patterns.P3.parts) === '{}' },
  { name: 'rowSet for two instruments in one pattern: each keeps its own', make: (s) => { must(s, { op: 'rowSet', patternId: 'P1', trackId: 'A', pitch: 36, steps: 7 });
    return { op: 'rowSet', patternId: 'P1', trackId: 'B', pitch: 36, steps: 3 }; }, expect: (s) => s.patterns.P1.parts.A.rowSteps['36'] === 7 && s.patterns.P1.parts.B.rowSteps['36'] === 3 },
  { name: 'patternRemove with row lengths (the restore carries them)', make: (s) => { must(s, { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 37, steps: 6 });
    return { op: 'patternRemove', patternId: 'P2' }; }, expect: (s) => !s.patterns.P2 },
  { name: 'trackRemove with row lengths, chance, repeat (the restore carries them)', make: (s) => {
    must(s, { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 37, steps: 6 });
    must(s, { op: 'noteSet', patternId: 'P2', trackId: 'B', noteId: 'd1', changes: { chance: 0.5, repeat: 3 } });
    must(s, { op: 'trackSet', trackId: 'B', key: 'swing', value: 0.5 });
    return { op: 'trackRemove', trackId: 'B' };
  }, expect: (s) => !s.tracks.B && !!s.patterns.P2 && !('B' in s.patterns.P2.parts) },
  { name: 'noteAdd makes the part: the first note of a second instrument in a pattern (the same note id as the other\'s)', make: () => ({ op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'n1', start: 0, length: 6, pitch: 37 } }),
    expect: (s) => s.patterns.P1.parts.B.notes.n1.pitch === 37 && s.patterns.P1.parts.A.notes.n1.pitch === 60 && Object.keys(s.patterns.P1.parts.A.notes).length === 2 && JSON.stringify(s.patterns.P1.parts.B.rowSteps) === '{}' },
  { name: 'noteAdd into an empty pattern', make: () => ({ op: 'noteAdd', patternId: 'P3', trackId: 'A', note: { id: 'e1', start: 700, length: 24, pitch: 72 } }),
    expect: (s) => s.patterns.P3.parts.A.notes.e1.start === 700 && !patternIsEmpty(s.patterns.P3) },
  { name: 'noteRemove of an instrument\'s last note removes its part', make: () => ({ op: 'noteRemove', patternId: 'P2', trackId: 'B', noteId: 'd1' }),
    expect: (s) => JSON.stringify(s.patterns.P2.parts) === '{}' && patternIsEmpty(s.patterns.P2) },
  { name: 'noteRemove of the last note keeps the part while a row length is left in it', make: (s) => { must(s, { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36, steps: 3 });
    return { op: 'noteRemove', patternId: 'P2', trackId: 'B', noteId: 'd1' }; }, expect: (s) => s.patterns.P2.parts.B.rowSteps['36'] === 3 && JSON.stringify(s.patterns.P2.parts.B.notes) === '{}' },
  { name: 'noteSet in one part leaves the same note id in the other part alone', make: (s) => { must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'n1', start: 0, length: 6, pitch: 37 } });
    return { op: 'noteSet', patternId: 'P1', trackId: 'B', noteId: 'n1', changes: { start: 30, vel: 0.1 } }; },
    expect: (s) => s.patterns.P1.parts.B.notes.n1.start === 30 && s.patterns.P1.parts.A.notes.n1.start === 0 && s.patterns.P1.parts.A.notes.n1.vel === 0.8 },
  { name: 'noteRemove in one part leaves the same note id in the other part alone', make: (s) => { must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'n1', start: 0, length: 6, pitch: 37 } });
    return { op: 'noteRemove', patternId: 'P1', trackId: 'B', noteId: 'n1' }; }, expect: (s) => !('B' in s.patterns.P1.parts) && s.patterns.P1.parts.A.notes.n1.pitch === 60 },
  { name: 'noteAdd', make: () => ({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n3', start: 96, length: 12, pitch: 67, vel: 0.5 } }),
    expect: (s) => s.patterns.P1.parts.A.notes.n3.pitch === 67 && s.patterns.P1.parts.A.notes.n3.chance === 1 && s.patterns.P1.parts.A.notes.n3.repeat === 1 },
  { name: 'noteAdd with chance and repeat', make: () => ({ op: 'noteAdd', patternId: 'P2', trackId: 'B', note: { id: 'd3', start: 48, length: 6, pitch: 36, vel: 1, chance: 0.4, repeat: 3 } }),
    expect: (s) => s.patterns.P2.parts.B.notes.d3.chance === 0.4 && s.patterns.P2.parts.B.notes.d3.repeat === 3 },
  { name: 'noteSet chance', make: () => ({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { chance: 0.25 } }),
    expect: (s) => s.patterns.P1.parts.A.notes.n1.chance === 0.25 && s.patterns.P1.parts.A.notes.n1.repeat === 1 },
  { name: 'noteSet repeat', make: () => ({ op: 'noteSet', patternId: 'P2', trackId: 'B', noteId: 'd1', changes: { repeat: 4 } }),
    expect: (s) => s.patterns.P2.parts.B.notes.d1.repeat === 4 && s.patterns.P2.parts.B.notes.d1.chance === 1 },
  { name: 'noteSet a small time shift (an off-grid start stays as given)', make: () => ({ op: 'noteSet', patternId: 'P2', trackId: 'B', noteId: 'd1', changes: { start: 29 } }),
    expect: (s) => s.patterns.P2.parts.B.notes.d1.start === 29 && Math.floor(s.patterns.P2.parts.B.notes.d1.start / TICKS_PER_STEP) === 1 },
  { name: 'noteAdd drums, default vel', make: () => ({ op: 'noteAdd', patternId: 'P2', trackId: 'B', note: { id: 'd2', start: 24, length: 6, pitch: 37 } }),
    expect: (s) => s.patterns.P2.parts.B.notes.d2.vel === 0.8 },
  { name: 'noteRemove', make: () => ({ op: 'noteRemove', patternId: 'P1', trackId: 'A', noteId: 'n1' }), expect: (s) => !s.patterns.P1.parts.A.notes.n1 },
  { name: 'noteSet', make: () => ({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n2', changes: { start: 72, pitch: 65, vel: 1, length: 48 } }),
    expect: (s) => s.patterns.P1.parts.A.notes.n2.start === 72 && s.patterns.P1.parts.A.notes.n2.length === 48 },
  { name: 'placeAdd (lane given; length left out = the pattern\'s length)', make: () => ({ op: 'placeAdd', placement: { id: 'L4', patternId: 'P3', lane: 2, startStep: 128 } }),
    expect: (s) => s.placements.L4.lane === 2 && s.placements.L4.lengthSteps === 32 && !('trackId' in s.placements.L4) },
  { name: 'placeAdd of an EMPTY pattern', make: () => ({ op: 'placeAdd', placement: { id: 'L4', patternId: 'P3', lane: 1, startStep: 64, lengthSteps: 8 } }),
    expect: (s) => patternIsEmpty(s.patterns.P3) && s.placements.L4.patternId === 'P3' && s.placements.L4.lengthSteps === 8 },
  { name: 'placeAdd: any pattern on any lane, also on top of another block (the drum pattern on the lane of a synth block)', make: () => ({ op: 'placeAdd', placement: { id: 'L4', patternId: 'P2', lane: 0, startStep: 0, lengthSteps: 32 } }),
    expect: (s) => s.placements.L4.lane === 0 && s.placements.L1.lane === 0 && s.placements.L4.startStep === s.placements.L1.startStep && s.placements.L4.patternId === 'P2' },
  { name: 'placeAdd: the same pattern twice at the same place', make: () => ({ op: 'placeAdd', placement: { id: 'L4', patternId: 'P1', lane: 0, startStep: 0, lengthSteps: 32 } }),
    expect: (s) => s.placements.L4.patternId === 'P1' && s.placements.L1.patternId === 'P1' && Object.keys(s.placements).length === 4 },
  { name: 'placeAdd: a lane past the last one is clamped to the last (maxLanes - 1)', make: () => ({ op: 'placeAdd', placement: { id: 'L4', patternId: 'P1', lane: 99, startStep: 0 } }),
    expect: (s) => s.placements.L4.lane === defs.limits.maxLanes - 1 && s.placements.L4.lane === 3 },
  { name: 'placeAdd: a lane below 0 goes to lane 0, a fraction is rounded', make: () => ({ op: 'batch', edits: [
    { op: 'placeAdd', placement: { id: 'L4', patternId: 'P1', lane: -5, startStep: 0 } },
    { op: 'placeAdd', placement: { id: 'L5', patternId: 'P1', lane: 1.6, startStep: 0 } },
  ] }), expect: (s) => s.placements.L4.lane === 0 && s.placements.L5.lane === 2 },
  { name: 'placeSet lane (moving a block to another lane)', make: () => ({ op: 'placeSet', placementId: 'L1', changes: { lane: 3 } }),
    expect: (s) => s.placements.L1.lane === 3 && s.placements.L1.startStep === 0 && s.placements.L1.patternId === 'P1' && s.placements.L3.lane === 0 },
  { name: 'placeSet lane: clamped to the last lane', make: () => ({ op: 'placeSet', placementId: 'L2', changes: { lane: 50 } }), expect: (s) => s.placements.L2.lane === 3 },
  { name: 'placeSet lane and start together (a block dragged across the playlist)', make: () => ({ op: 'placeSet', placementId: 'L3', changes: { lane: 2, startStep: 0 } }),
    expect: (s) => s.placements.L3.lane === 2 && s.placements.L3.startStep === 0 && s.placements.L3.lengthSteps === 32 },
  { name: 'placeRemove', make: () => ({ op: 'placeRemove', placementId: 'L2' }), expect: (s) => !s.placements.L2 },
  { name: 'placeSet', make: () => ({ op: 'placeSet', placementId: 'L1', changes: { startStep: 16, lengthSteps: 8 } }),
    expect: (s) => s.placements.L1.startStep === 16 && s.placements.L1.lengthSteps === 8 },
  { name: 'placeAdd with an offset, a name and a colour', make: () => ({ op: 'placeAdd', placement: { id: 'L5', patternId: 'P3', lane: 0, startStep: 200, lengthSteps: 5, offsetSteps: 12, name: 'Drop', color: 7 } }),
    expect: (s) => s.placements.L5.offsetSteps === 12 && s.placements.L5.name === 'Drop' && s.placements.L5.color === 7 && s.placements.L5.lengthSteps === 5 },
  { name: 'placeSet offsetSteps (a block trimmed from the left, shorter than a bar)', make: () => ({ op: 'placeSet', placementId: 'L1', changes: { startStep: 6, lengthSteps: 3, offsetSteps: 6 } }),
    expect: (s) => s.placements.L1.startStep === 6 && s.placements.L1.lengthSteps === 3 && s.placements.L1.offsetSteps === 6 },
  { name: 'placeSet patternId (any pattern of the song: here the drum pattern on a block that held a synth pattern)', make: () => ({ op: 'placeSet', placementId: 'L1', changes: { patternId: 'P2' } }),
    expect: (s) => s.placements.L1.patternId === 'P2' && s.placements.L1.lane === 0 && s.placements.L1.lengthSteps === 32 },
  { name: 'placeSet patternId to an empty pattern', make: () => ({ op: 'placeSet', placementId: 'L2', changes: { patternId: 'P3' } }),
    expect: (s) => s.placements.L2.patternId === 'P3' && s.placements.L2.lengthSteps === 64 },
  { name: 'placeSet name', make: () => ({ op: 'placeSet', placementId: 'L2', changes: { name: 'Intro beat' } }),
    expect: (s) => s.placements.L2.name === 'Intro beat' && s.placements.L2.color === -1 },
  { name: 'placeSet color', make: () => ({ op: 'placeSet', placementId: 'L2', changes: { color: 4 } }),
    expect: (s) => s.placements.L2.color === 4 && s.placements.L2.name === '' },
  { name: 'placeSet everything at once', make: () => ({ op: 'placeSet', placementId: 'L3', changes: { startStep: 40, lengthSteps: 20, offsetSteps: 8, patternId: 'P1', lane: 3, name: 'x', color: 0 } }),
    expect: (s) => JSON.stringify(s.placements.L3) === JSON.stringify({ id: 'L3', patternId: 'P1', lane: 3, startStep: 40, lengthSteps: 20, offsetSteps: 8, name: 'x', color: 0, muted: false }) },
  { name: 'placeSet muted (song format 15): a block muted', make: () => ({ op: 'placeSet', placementId: 'L2', changes: { muted: true } }),
    expect: (s) => s.placements.L2.muted === true && s.placements.L1.muted === false },
  { name: 'placeSet muted false: the block plays again', make: (s) => { must(s, { op: 'placeSet', placementId: 'L1', changes: { muted: true } }); return { op: 'placeSet', placementId: 'L1', changes: { muted: false } }; },
    expect: (s) => s.placements.L1.muted === false },
  { name: 'placeAdd with muted (a copy of a muted block)', make: () => ({ op: 'placeAdd', placement: { id: 'LM', patternId: 'P1', lane: 1, startStep: 70, muted: true } }),
    expect: (s) => s.placements.LM.muted === true },
  { name: 'patternRemove and its restore carry a trimmed, named, coloured block', make: (s) => {
    must(s, { op: 'placeSet', placementId: 'L3', changes: { offsetSteps: 9, name: 'Fill', color: 3, lengthSteps: 7 } });
    return { op: 'patternRemove', patternId: 'P3' };
  }, expect: (s) => !s.placements.L3 },
  { name: 'trackRemove leaves the blocks alone, also a trimmed, named, coloured one', make: (s) => {
    must(s, { op: 'placeSet', placementId: 'L2', changes: { offsetSteps: 4, name: 'Half', color: 11, lengthSteps: 8, lane: 2 } });
    return { op: 'trackRemove', trackId: 'B' };
  }, expect: (s) => !s.tracks.B && s.placements.L2.offsetSteps === 4 && s.placements.L2.name === 'Half' && s.placements.L2.lane === 2 && Object.keys(s.placements).length === 3 },
  { name: 'laneSet muted (song format 14): a lane muted', make: () => ({ op: 'laneSet', lane: 2, key: 'muted', value: true }),
    expect: (s) => JSON.stringify(s.lanes) === '{"2":{"muted":true}}' && s.placements.L1.lane === 0 },
  { name: 'laneSet muted false: the lane is taken out of song.lanes (an unmuted lane holds nothing)', make: (s) => { must(s, { op: 'laneSet', lane: 3, key: 'muted', value: true }); must(s, { op: 'laneSet', lane: 0, key: 'muted', value: true }); return { op: 'laneSet', lane: 3, key: 'muted', value: false }; },
    expect: (s) => JSON.stringify(s.lanes) === '{"0":{"muted":true}}' },
  { name: 'laneSet name (song format 15): a lane named', make: () => ({ op: 'laneSet', lane: 1, key: 'name', value: 'Drums' }),
    expect: (s) => JSON.stringify(s.lanes) === '{"1":{"name":"Drums"}}' },
  { name: 'laneSet color (song format 15): a lane coloured, after its mute and name (one order of keys)', make: (s) => {
    must(s, { op: 'laneSet', lane: 2, key: 'name', value: 'Bass' }); must(s, { op: 'laneSet', lane: 2, key: 'muted', value: true }); return { op: 'laneSet', lane: 2, key: 'color', value: 5 };
  }, expect: (s) => JSON.stringify(s.lanes) === '{"2":{"muted":true,"name":"Bass","color":5}}' },
  { name: 'laneSet back to the start values one key at a time: the lane leaves song.lanes', make: (s) => {
    must(s, { op: 'laneSet', lane: 3, key: 'name', value: 'Keys' }); must(s, { op: 'laneSet', lane: 3, key: 'color', value: 0 }); must(s, { op: 'laneSet', lane: 3, key: 'name', value: '' });
    return { op: 'laneSet', lane: 3, key: 'color', value: -1 };
  }, expect: (s) => JSON.stringify(s.lanes) === '{}' },
  { name: 'laneSet name cut to 64', make: () => ({ op: 'laneSet', lane: 0, key: 'name', value: 'n'.repeat(100) }),
    expect: (s) => s.lanes[0].name.length === 64 },
  { name: 'a lane inserted (one batch: blocks moved down, the names and mutes with them)', make: (s) => {
    must(s, { op: 'laneSet', lane: 0, key: 'name', value: 'Top' }); must(s, { op: 'laneSet', lane: 1, key: 'muted', value: true });
    return { op: 'batch', edits: [
      { op: 'placeSet', placementId: 'L1', changes: { lane: 1 } },
      { op: 'laneSet', lane: 0, key: 'name', value: '' }, { op: 'laneSet', lane: 1, key: 'name', value: 'Top' },
      { op: 'laneSet', lane: 1, key: 'muted', value: false }, { op: 'laneSet', lane: 2, key: 'muted', value: true },
    ] };
  }, expect: (s) => s.placements.L1.lane === 1 && JSON.stringify(s.lanes) === '{"1":{"name":"Top"},"2":{"muted":true}}' },
  { name: 'laneSet in a batch with blocks (mute and move in one undo step)', make: () => ({ op: 'batch', edits: [
    { op: 'laneSet', lane: 3, key: 'muted', value: true },
    { op: 'placeSet', placementId: 'L1', changes: { lane: 3 } },
  ] }), expect: (s) => s.lanes[3].muted === true && s.placements.L1.lane === 3 },
  { name: 'markerAdd', make: () => ({ op: 'markerAdd', marker: { id: 'M1', step: 64, name: 'Verse' } }),
    expect: (s) => s.markers.M1.step === 64 && s.markers.M1.name === 'Verse' },
  { name: 'markerAdd (name left out)', make: () => ({ op: 'markerAdd', marker: { id: 'M2', step: 16.4 } }),
    expect: (s) => s.markers.M2.step === 16 && s.markers.M2.name === '' },
  { name: 'markerRemove', make: (s) => { must(s, { op: 'markerAdd', marker: { id: 'M1', step: 64, name: 'Verse' } }); return { op: 'markerRemove', markerId: 'M1' }; },
    expect: (s) => !s.markers.M1 && JSON.stringify(s.markers) === '{}' },
  { name: 'markerSet step', make: (s) => { must(s, { op: 'markerAdd', marker: { id: 'M1', step: 64, name: 'Verse' } }); return { op: 'markerSet', markerId: 'M1', changes: { step: 96 } }; },
    expect: (s) => s.markers.M1.step === 96 && s.markers.M1.name === 'Verse' },
  { name: 'markerSet name and step', make: (s) => { must(s, { op: 'markerAdd', marker: { id: 'M1', step: 64, name: 'Verse' } }); return { op: 'markerSet', markerId: 'M1', changes: { name: 'Chorus', step: 0 } }; },
    expect: (s) => s.markers.M1.step === 0 && s.markers.M1.name === 'Chorus' },
  { name: 'batch of mixed edits', make: () => ({ op: 'batch', edits: [
    { op: 'songSet', key: 'bpm', value: 90 },
    { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n5', start: 0, length: 6, pitch: 70 } },
    { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n5', changes: { pitch: 72 } },
    { op: 'trackRemove', trackId: 'B' },
  ] }), expect: (s) => s.bpm === 90 && s.patterns.P1.parts.A.notes.n5.pitch === 72 && !s.tracks.B },
  { name: 'nested batch', make: () => ({ op: 'batch', edits: [
    { op: 'batch', edits: [{ op: 'trackSet', trackId: 'A', key: 'mute', value: true }] },
    { op: 'patternRemove', patternId: 'P3' },
  ] }), expect: (s) => s.tracks.A.mute && !s.patterns.P3 },
  { name: 'trackAdd with an old "slots" field: the field is dropped (a track owns no patterns)', make: () => ({ op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'C', 'x', 0), { slots: ['P1'] }) }),
    expect: (s) => !!s.tracks.C && !('slots' in s.tracks.C) && !('slots' in s.tracks.A) },
  { name: 'placeAdd with an old "trackId" field: the field is dropped (a block sits on a lane)', make: () => ({ op: 'placeAdd', placement: { id: 'L4', patternId: 'P1', trackId: 'B', lane: 1, startStep: 0 } }),
    expect: (s) => !('trackId' in s.placements.L4) && s.placements.L4.lane === 1 },
];

// ---------------------------------------------------------------------------
// 2. Edits that must be refused.

/** @type {{ name: string, edit: any }[]} */
const BAD_CASES = [
  { name: 'null', edit: null },
  { name: 'not an object', edit: 'songSet' },
  { name: 'no op', edit: {} },
  { name: 'unknown op', edit: { op: 'explode' } },
  { name: 'op from the prototype', edit: { op: 'toString' } },
  { name: 'songSet unknown key', edit: { op: 'songSet', key: 'format', value: 2 } },
  { name: 'songSet bpm NaN', edit: { op: 'songSet', key: 'bpm', value: NaN } },
  { name: 'songSet bpm as text', edit: { op: 'songSet', key: 'bpm', value: '120' } },
  { name: 'songSet name not text', edit: { op: 'songSet', key: 'name', value: 5 } },
  { name: 'trackAdd id taken', edit: { op: 'trackAdd', track: createTrack(defs, 'synth', 'A', 'x', 0) } },
  { name: 'trackAdd unknown kind', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'C', 'x', 0), { kind: 'bass' }) } },
  { name: 'trackAdd id "master"', edit: { op: 'trackAdd', track: createTrack(defs, 'synth', 'master', 'x', 0) } },
  { name: 'trackAdd param as text', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'C', 'x', 0), { params: { 'osc1.level': 'loud' } }) } },
  { name: 'trackAdd track not an object', edit: { op: 'trackAdd', track: 'C' } },
  { name: 'trackAdd drums with mods', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'drums', 'C', 'x', 0),
    { mods: [{ id: 'q', source: 'lfo1', target: 'osc1.level', amount: 1 }] }) } },
  { name: 'trackAdd sampler with mods', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'sampler', 'C', 'x', 0),
    { mods: [{ id: 'q', source: 'lfo1', target: 'osc1.level', amount: 1 }] }) } },
  { name: 'trackAdd sampler with an unknown sound', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'sampler', 'C', 'x', 0), { sound: { kind: 'builtin', id: 'nope' } }) } },
  { name: 'trackAdd sampler with a sound of another kind (files come in the next stage)', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'sampler', 'C', 'x', 0), { sound: { kind: 'file', id: 'tone' } }) } },
  { name: 'trackAdd sampler with pad sounds', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'sampler', 'C', 'x', 0), { padSounds: { kick: { kind: 'builtin', id: 'tone' } } }) } },
  { name: 'trackAdd synth with a sound', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'C', 'x', 0), { sound: { kind: 'builtin', id: 'tone' } }) } },
  { name: 'trackAdd drums with a pad sound of a pad it does not have', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'drums', 'C', 'x', 0), { padSounds: { cowbell: { kind: 'builtin', id: 'tone' } } }) } },
  { name: 'trackAdd drums with a pad sound null (a pad without a sound is left out, not null)', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'drums', 'C', 'x', 0), { padSounds: { kick: null } }) } },
  { name: 'trackSet sound on a synth', edit: { op: 'trackSet', trackId: 'A', key: 'sound', value: { kind: 'builtin', id: 'tone' } } },
  { name: 'trackSet sound on a kit', edit: { op: 'trackSet', trackId: 'B', key: 'sound', value: null } },
  { name: 'padSound on a synth', edit: { op: 'padSound', trackId: 'A', pad: 'kick', sound: { kind: 'builtin', id: 'tone' } } },
  { name: 'padSound unknown pad', edit: { op: 'padSound', trackId: 'B', pad: 'cowbell', sound: { kind: 'builtin', id: 'tone' } } },
  { name: 'padSound unknown sound', edit: { op: 'padSound', trackId: 'B', pad: 'kick', sound: { kind: 'builtin', id: 'nope' } } },
  { name: 'padSound sound left out', edit: { op: 'padSound', trackId: 'B', pad: 'kick' } },
  { name: 'padSound sound as text', edit: { op: 'padSound', trackId: 'B', pad: 'kick', sound: 'builtin:tone' } },
  { name: 'patchLoad a sound onto a kit', edit: { op: 'patchLoad', trackId: 'B', params: {}, sound: { kind: 'builtin', id: 'tone' } } },
  { name: 'patchLoad pad sounds onto a synth', edit: { op: 'patchLoad', trackId: 'A', params: {}, padSounds: { kick: { kind: 'builtin', id: 'tone' } } } },
  { name: 'patchLoad drums with a bad pad sound', edit: { op: 'patchLoad', trackId: 'B', params: {}, padSounds: { kick: { kind: 'builtin', id: 'nope' } } } },
  // Players' own sounds (song format 7): the table entry is checked strictly, nothing is clamped.
  { name: 'soundAdd id that is not the start of the hash', edit: { op: 'soundAdd', id: F2.id, sound: F1.entry } },
  { name: 'soundAdd hash in capitals', edit: { op: 'soundAdd', id: F1.id.toUpperCase(), sound: Object.assign({}, F1.entry, { hash: F1.entry.hash.toUpperCase() }) } },
  { name: 'soundAdd hash too short', edit: { op: 'soundAdd', id: F1.id, sound: Object.assign({}, F1.entry, { hash: F1.entry.hash.slice(0, 40) }) } },
  { name: 'soundAdd rate as text', edit: { op: 'soundAdd', id: F1.id, sound: Object.assign({}, F1.entry, { rate: '48000' }) } },
  { name: 'soundAdd rate above 48000', edit: { op: 'soundAdd', id: F1.id, sound: Object.assign({}, F1.entry, { rate: 96000 }) } },
  { name: 'soundAdd rate below 8000', edit: { op: 'soundAdd', id: F1.id, sound: Object.assign({}, F1.entry, { rate: 4000 }) } },
  { name: 'soundAdd rate not whole', edit: { op: 'soundAdd', id: F1.id, sound: Object.assign({}, F1.entry, { rate: 44100.5 }) } },
  { name: 'soundAdd three channels', edit: { op: 'soundAdd', id: F1.id, sound: Object.assign({}, F1.entry, { channels: 3, bytes: 4800 * 6 }) } },
  { name: 'soundAdd bytes that do not fit frames and channels', edit: { op: 'soundAdd', id: F1.id, sound: Object.assign({}, F1.entry, { bytes: 4800 }) } },
  { name: 'soundAdd no frames', edit: { op: 'soundAdd', id: F1.id, sound: Object.assign({}, F1.entry, { frames: 0, bytes: 0 }) } },
  { name: 'soundAdd longer than maxSoundSeconds (10.5 s)', edit: { op: 'soundAdd', id: F1.id, sound: Object.assign({}, F1.entry, { frames: 504000, bytes: 1008000 }) } },
  { name: 'soundAdd more bytes than maxSoundBytes (a declared size of 2.4 MB)', edit: { op: 'soundAdd', id: F1.id, sound: Object.assign({}, F1.entry, { rate: 48000, channels: 2, frames: 600000, bytes: 2400000 }) } },
  { name: 'soundAdd an id that is already there', prep: (/** @type {any} */ s) => must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry }), edit: { op: 'soundAdd', id: F1.id, sound: F1.entry } },
  { name: 'soundAdd without the sound', edit: { op: 'soundAdd', id: F1.id } },
  { name: 'soundAdd name not text', edit: { op: 'soundAdd', id: F1.id, sound: Object.assign({}, F1.entry, { name: 5 }) } },
  { name: 'soundRemove unknown', edit: { op: 'soundRemove', id: F1.id } },
  { name: 'soundRemove of a sound a pad plays', prep: (/** @type {any} */ s) => { must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry }); must(s, { op: 'padSound', trackId: 'B', pad: 'kick', sound: { kind: 'file', id: F1.id } }); },
    edit: { op: 'soundRemove', id: F1.id } },
  { name: 'soundRemove of a sound a sampler plays', prep: (/** @type {any} */ s) => { must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry }); must(s, { op: 'trackAdd', track: Object.assign(createTrack(defs, 'sampler', 'C', 'S', 0), { sound: { kind: 'file', id: F1.id } }) }); },
    edit: { op: 'soundRemove', id: F1.id } },
  { name: 'soundSet unknown sound', edit: { op: 'soundSet', id: F1.id, key: 'name', value: 'x' } },
  { name: 'autoAdd with a pattern\'s id', edit: { op: 'autoAdd', auto: { id: 'P1', target: { kind: 'track', id: 'A', sub: '', param: 'pan' } } } },
  { name: 'autoAdd without a target', edit: { op: 'autoAdd', auto: { id: 'K9' } } },
  { name: 'autoAdd of a switch (mute)', edit: { op: 'autoAdd', auto: { id: 'K9', target: { kind: 'track', id: 'A', sub: '', param: 'mute' } } } },
  { name: 'autoAdd with a point whose key is not its id', edit: { op: 'autoAdd', auto: { id: 'K9', target: { kind: 'track', id: 'A', sub: '', param: 'pan' }, points: { a: { id: 'b', tick: 0, value: 0 } } } } },
  { name: 'autoPointAdd to a clip that is not there', edit: { op: 'autoPointAdd', autoId: 'K9', point: { id: 'q', tick: 0, value: 0 } } },
  { name: 'autoPointAdd with an id that is taken', prep: (/** @type {any} */ s) => autoBase(s), edit: { op: 'autoPointAdd', autoId: 'K1', point: { id: 'q1', tick: 0, value: 0 } } },
  { name: 'autoPointSet with nothing to change', prep: (/** @type {any} */ s) => autoBase(s), edit: { op: 'autoPointSet', autoId: 'K1', pointId: 'q1', changes: {} } },
  { name: 'autoSet the target', prep: (/** @type {any} */ s) => autoBase(s), edit: { op: 'autoSet', autoId: 'K1', key: 'target', value: { kind: 'mix', id: '0', sub: '', param: 'pan' } } },
  { name: 'placeAdd of a clip that is not there', edit: { op: 'placeAdd', placement: { id: 'LX', patternId: 'K9', lane: 0, startStep: 0 } } },
  { name: 'placeSet a pattern\'s block onto a clip', prep: (/** @type {any} */ s) => autoBase(s), edit: { op: 'placeSet', placementId: 'L1', changes: { patternId: 'K1' } } },
  { name: 'soundSet another key', prep: (/** @type {any} */ s) => must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry }), edit: { op: 'soundSet', id: F1.id, key: 'rate', value: 44100 } },
  { name: 'soundSet name not text', prep: (/** @type {any} */ s) => must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry }), edit: { op: 'soundSet', id: F1.id, key: 'name', value: 3 } },
  { name: 'padSound a loaded sound the song does not have', edit: { op: 'padSound', trackId: 'B', pad: 'kick', sound: { kind: 'file', id: F1.id } } },
  { name: 'padSound a kind of sound that does not exist', edit: { op: 'padSound', trackId: 'B', pad: 'kick', sound: { kind: 'sample', id: 'tone' } } },
  { name: 'trackAdd sampler on a loaded sound the song does not have', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'sampler', 'C', 'x', 0), { sound: { kind: 'file', id: F1.id } }) } },
  { name: 'patchLoad a sampler with a loaded sound the song does not have', prep: (/** @type {any} */ s) => must(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'C', 'S', 0) }),
    edit: { op: 'patchLoad', trackId: 'C', params: {}, sound: { kind: 'file', id: F1.id } } },
  { name: 'trackAdd over maxTracks (batch rolls back)', edit: { op: 'batch', edits: [
    { op: 'trackAdd', track: createTrack(defs, 'synth', 'C', 'x', 0) },
    { op: 'trackAdd', track: createTrack(defs, 'synth', 'D', 'x', 0) },
    { op: 'trackAdd', track: createTrack(defs, 'synth', 'E', 'x', 0) },
  ] } },
  { name: 'trackAdd mute not boolean', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'C', 'x', 0), { mute: 1 }) } },
  { name: 'trackAdd index as text', edit: { op: 'trackAdd', track: createTrack(defs, 'synth', 'C', 'x', 0), index: '0' } },
  { name: 'trackRemove unknown', edit: { op: 'trackRemove', trackId: 'Z' } },
  { name: 'trackRemove "toString"', edit: { op: 'trackRemove', trackId: 'toString' } },
  { name: 'trackRestore id taken', edit: { op: 'trackRestore', track: createTrack(defs, 'synth', 'A', 'x', 0), index: 0, parts: {} } },
  { name: 'trackRestore parts not an object', edit: { op: 'trackRestore', track: createTrack(defs, 'synth', 'C', 'x', 0), index: 0, parts: ['P1'] } },
  { name: 'trackRestore a part that is not an object', edit: { op: 'trackRestore', track: createTrack(defs, 'synth', 'C', 'x', 0), index: 0, parts: { P1: 5 } } },
  { name: 'trackRestore a part with a note whose key is not its id', edit: { op: 'trackRestore', track: createTrack(defs, 'synth', 'C', 'x', 0), index: 0,
    parts: { P1: { notes: { a: { id: 'b', start: 0, length: 6, pitch: 60 } } } } } },
  { name: 'trackRestore a part with a broken note', edit: { op: 'trackRestore', track: createTrack(defs, 'synth', 'C', 'x', 0), index: 0,
    parts: { P1: { notes: { a: { id: 'a', start: 'x', length: 6, pitch: 60 } } } } } },
  { name: 'trackRestore a broken part for a pattern that is gone (still refused)', edit: { op: 'trackRestore', track: createTrack(defs, 'synth', 'C', 'x', 0), index: 0,
    parts: { GONE: { notes: 7 } } } },
  { name: 'trackRestore a part with too many notes', edit: { op: 'trackRestore', track: createTrack(defs, 'synth', 'C', 'x', 0), index: 0,
    parts: { P1: { notes: notesOf(['a', 'b', 'c', 'd', 'e', 'f', 'g'], 60) } } } },
  { name: 'trackRestore a drum part with a row length for a pitch that is not a pad', edit: { op: 'trackRestore', track: createTrack(defs, 'drums', 'C', 'x', 0), index: 0,
    parts: { P2: { rowSteps: { 60: 3 } } } } },
  { name: 'trackRestore over maxTracks (batch rolls back)', edit: { op: 'batch', edits: [
    { op: 'trackAdd', track: createTrack(defs, 'synth', 'C', 'x', 0) },
    { op: 'trackAdd', track: createTrack(defs, 'synth', 'D', 'x', 0) },
    { op: 'trackRestore', track: createTrack(defs, 'synth', 'E', 'x', 0), index: 0, parts: {} },
  ] } },
  { name: 'trackSet unknown key', edit: { op: 'trackSet', trackId: 'A', key: 'kind', value: 'drums' } },
  { name: 'trackSet preset not an object (item 78)', edit: { op: 'trackSet', trackId: 'A', key: 'preset', value: 'Init' } },
  { name: 'trackSet preset with a name that is not text', edit: { op: 'trackSet', trackId: 'A', key: 'preset', value: { id: 'init', name: 3 } } },
  { name: 'trackSet preset with an id far too long', edit: { op: 'trackSet', trackId: 'A', key: 'preset', value: { id: 'x'.repeat(500), name: 'x' } } },
  { name: 'patchLoad with a broken preset', edit: { op: 'patchLoad', trackId: 'A', params: {}, mods: [], lfos: [], preset: { id: 7, name: 'x' } } },
  { name: 'trackSet mute as number', edit: { op: 'trackSet', trackId: 'A', key: 'mute', value: 1 } },
  { name: 'trackSet volume NaN', edit: { op: 'trackSet', trackId: 'A', key: 'volume', value: NaN } },
  { name: 'trackSet volume Infinity', edit: { op: 'trackSet', trackId: 'A', key: 'volume', value: Infinity } },
  { name: 'trackSet unknown track', edit: { op: 'trackSet', trackId: 'Q', key: 'name', value: 'x' } },
  { name: 'trackMove no index', edit: { op: 'trackMove', trackId: 'A' } },
  { name: 'trackMove unknown track', edit: { op: 'trackMove', trackId: 'Q', index: 0 } },
  { name: 'paramSet unknown param', edit: { op: 'paramSet', trackId: 'A', param: 'osc9.level', value: 1 } },
  { name: 'paramSet drum param on synth', edit: { op: 'paramSet', trackId: 'A', param: 'kick.tune', value: 1 } },
  { name: 'paramSet synth param on drums', edit: { op: 'paramSet', trackId: 'B', param: 'osc1.level', value: 1 } },
  { name: 'paramSet NaN', edit: { op: 'paramSet', trackId: 'A', param: 'osc1.level', value: NaN } },
  { name: 'paramSet as text', edit: { op: 'paramSet', trackId: 'A', param: 'osc1.level', value: '1' } },
  { name: 'paramSet "constructor"', edit: { op: 'paramSet', trackId: 'A', param: 'constructor', value: 1 } },
  { name: 'arpSet on a drum kit', edit: { op: 'arpSet', trackId: 'B', key: 'mode', value: 1 } },
  { name: 'arpSet unknown key', edit: { op: 'arpSet', trackId: 'A', key: 'speed', value: 1 } },
  { name: 'arpSet "constructor"', edit: { op: 'arpSet', trackId: 'A', key: 'constructor', value: 1 } },
  { name: 'arpSet NaN', edit: { op: 'arpSet', trackId: 'A', key: 'gate', value: NaN } },
  { name: 'arpSet as text', edit: { op: 'arpSet', trackId: 'A', key: 'mode', value: '1' } },
  { name: 'arpSet unknown track', edit: { op: 'arpSet', trackId: 'Q', key: 'mode', value: 1 } },
  { name: 'trackAdd with an arp that is not an object', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'Z', 'x', 0), { arp: [1] }) } },
  { name: 'trackAdd with an arp value that is not a number', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'Z', 'x', 0), { arp: { mode: 'up' } }) } },
  { name: 'patchLoad drums with mods', edit: { op: 'patchLoad', trackId: 'B', params: {}, mods: [{ id: 'q', source: 'lfo1', target: 'osc1.level', amount: 1 }] } },
  { name: 'patchLoad bad LFO', edit: { op: 'patchLoad', trackId: 'A', params: {}, lfos: [{ points: [{ x: 0, y: 0 }] }] } },
  { name: 'patchLoad params not an object', edit: { op: 'patchLoad', trackId: 'A', params: [1, 2] } },
  { name: 'patchLoad unknown track', edit: { op: 'patchLoad', trackId: 'Q', params: {} } },
  { name: 'modAdd unknown source', edit: { op: 'modAdd', trackId: 'A', mod: { id: 'm2', source: 'lfo9', target: 'osc1.level', amount: 1 } } },
  { name: 'modAdd target not modulatable', edit: { op: 'modAdd', trackId: 'A', mod: { id: 'm2', source: 'lfo1', target: 'osc1.wave', amount: 1 } } },
  { name: 'modAdd id taken', edit: { op: 'modAdd', trackId: 'A', mod: { id: 'm1', source: 'lfo1', target: 'osc1.level', amount: 1 } } },
  { name: 'modAdd on drums', edit: { op: 'modAdd', trackId: 'B', mod: { id: 'm2', source: 'lfo1', target: 'osc1.level', amount: 1 } } },
  { name: 'modAdd amount NaN', edit: { op: 'modAdd', trackId: 'A', mod: { id: 'm2', source: 'lfo1', target: 'osc1.level', amount: NaN } } },
  { name: 'modAdd over maxMods (batch rolls back)', edit: { op: 'batch', edits: ['m2', 'm3', 'm4', 'm5'].map((id) =>
    ({ op: 'modAdd', trackId: 'A', mod: { id, source: 'lfo1', target: 'osc1.level', amount: 0.1 } })) } },
  { name: 'modRemove unknown', edit: { op: 'modRemove', trackId: 'A', modId: 'm9' } },
  { name: 'modSet unknown key', edit: { op: 'modSet', trackId: 'A', modId: 'm1', key: 'id', value: 'm7' } },
  { name: 'modSet amount NaN', edit: { op: 'modSet', trackId: 'A', modId: 'm1', key: 'amount', value: NaN } },
  { name: 'modSet way unknown', edit: { op: 'modSet', trackId: 'A', modId: 'm1', key: 'way', value: 'three' } },
  { name: 'modSet on not a boolean', edit: { op: 'modSet', trackId: 'A', modId: 'm1', key: 'on', value: 0 } },
  { name: 'modAdd on not a boolean', edit: { op: 'modAdd', trackId: 'A', mod: { id: 'm9', source: 'lfo1', target: 'osc1.level', amount: 0.2, on: 'no' } } },
  { name: 'modSet via not a source', edit: { op: 'modSet', trackId: 'A', modId: 'm1', key: 'via', value: 'osc1.level' } },
  { name: 'modSet curve not a number', edit: { op: 'modSet', trackId: 'A', modId: 'm1', key: 'curve', value: 'up' } },
  { name: 'padName on a synth', edit: { op: 'padName', trackId: 'A', pad: 'kick', name: 'Boom' } },
  { name: 'padName unknown pad', edit: { op: 'padName', trackId: 'B', pad: 'gong', name: 'Boom' } },
  { name: 'padName not text', edit: { op: 'padName', trackId: 'B', pad: 'kick', name: 5 } },
  { name: 'macroName on a kit', edit: { op: 'macroName', trackId: 'B', macro: 'macro1', name: 'Boom' } },
  { name: 'macroName unknown macro', edit: { op: 'macroName', trackId: 'A', macro: 'macro99', name: 'Boom' } },
  { name: 'macroName not a macro', edit: { op: 'macroName', trackId: 'A', macro: 'lfo1', name: 'Boom' } },
  { name: 'macroName not text', edit: { op: 'macroName', trackId: 'A', macro: 'macro1', name: 5 } },
  { name: 'patchLoad macro names on a kit', edit: { op: 'patchLoad', trackId: 'B', params: {}, macroNames: { macro1: 'x' } } },
  { name: 'modSet bad target', edit: { op: 'modSet', trackId: 'A', modId: 'm1', key: 'target', value: 'amp.attack' } },
  { name: 'lfoSet index out of range', edit: { op: 'lfoSet', trackId: 'A', index: 2, shape: { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } } },
  { name: 'lfoSet index not whole', edit: { op: 'lfoSet', trackId: 'A', index: 0.5, shape: { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } } },
  { name: 'lfoSet one point', edit: { op: 'lfoSet', trackId: 'A', index: 0, shape: { points: [{ x: 0, y: 0 }] } } },
  { name: 'lfoSet x going back', edit: { op: 'lfoSet', trackId: 'A', index: 0, shape: { points: [{ x: 0, y: 0 }, { x: 0.6, y: 1 }, { x: 0.4, y: 0 }, { x: 1, y: 0 }] } } },
  { name: 'lfoSet y missing', edit: { op: 'lfoSet', trackId: 'A', index: 0, shape: { points: [{ x: 0 }, { x: 1, y: 1 }] } } },
  { name: 'lfoSet on drums', edit: { op: 'lfoSet', trackId: 'B', index: 0, shape: { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } } },
  { name: 'curveSet index out of range', edit: { op: 'curveSet', trackId: 'A', index: 1, shape: { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } } },
  { name: 'curveSet one point', edit: { op: 'curveSet', trackId: 'A', index: 0, shape: { points: [{ x: 0, y: 0 }] } } },
  { name: 'curveSet y not a number', edit: { op: 'curveSet', trackId: 'A', index: 0, shape: { points: [{ x: 0, y: 0 }, { x: 1, y: 'high' }] } } },
  { name: 'curveSet on drums', edit: { op: 'curveSet', trackId: 'B', index: 0, shape: { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } } },
  { name: 'patchLoad drums with curves', edit: { op: 'patchLoad', trackId: 'B', params: {}, curves: [{ points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }] } },
  { name: 'patchLoad synth with a bad curve', edit: { op: 'patchLoad', trackId: 'A', params: {}, curves: [{ points: [{ x: 0, y: 0 }] }] } },
  { name: 'fxAdd unknown type', edit: { op: 'fxAdd', trackId: 'B', fx: { id: 'f9', type: 'chorus', on: true, params: {} } } },
  { name: 'fxAdd over maxEffects', edit: { op: 'fxAdd', trackId: 'A', fx: createEffect(defs, 'delay', 'f9') } },
  { name: 'fxAdd id taken in chain', edit: { op: 'fxAdd', trackId: 'B', fx: createEffect(defs, 'delay', 'f3') }, prep: (s) => must(s, { op: 'fxAdd', trackId: 'B', fx: createEffect(defs, 'delay', 'f3') }) },
  { name: 'fxAdd on "master" (no such chain since song format 5)', edit: { op: 'fxAdd', trackId: 'master', fx: createEffect(defs, 'delay', 'f9') } },
  { name: 'fxSet on "master"', edit: { op: 'fxSet', trackId: 'master', fxId: 'mf1', key: 'time', value: 9 } },
  { name: 'songSet masterVolume (gone since song format 5: mixSet on mixer 0)', edit: { op: 'songSet', key: 'masterVolume', value: 0.5 } },
  { name: 'trackSet mixer past the last mixer track (not clamped)', edit: { op: 'trackSet', trackId: 'A', key: 'mixer', value: 5 } },
  { name: 'trackSet mixer -1', edit: { op: 'trackSet', trackId: 'A', key: 'mixer', value: -1 } },
  { name: 'trackSet mixer not whole', edit: { op: 'trackSet', trackId: 'A', key: 'mixer', value: 1.5 } },
  { name: 'trackSet mixer as text', edit: { op: 'trackSet', trackId: 'A', key: 'mixer', value: '1' } },
  { name: 'trackAdd with a mixer that is not there', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'C', 'C', 0), { mixer: 9 }) } },
  { name: 'mixSet mixer 5 (there are 4)', edit: { op: 'mixSet', mixer: 5, key: 'volume', value: 1 } },
  { name: 'mixSet mixer left out', edit: { op: 'mixSet', key: 'volume', value: 1 } },
  { name: 'mixSet mixer as text', edit: { op: 'mixSet', mixer: '1', key: 'volume', value: 1 } },
  { name: 'mixSet unknown key', edit: { op: 'mixSet', mixer: 1, key: 'slots', value: [] } },
  { name: 'mixSet solo on the master', edit: { op: 'mixSet', mixer: 0, key: 'solo', value: true } },
  { name: 'mixSet mute as number', edit: { op: 'mixSet', mixer: 1, key: 'mute', value: 1 } },
  { name: 'mixSet volume NaN', edit: { op: 'mixSet', mixer: 1, key: 'volume', value: NaN } },
  { name: 'mixSet name not a string', edit: { op: 'mixSet', mixer: 1, key: 'name', value: 7 } },
  { name: 'mixFxPut into a full slot', edit: { op: 'mixFxPut', mixer: 0, slot: 0, effect: createSlotEffect(defs, 'delay', 'x9') } },
  { name: 'mixFxPut slot past the last', edit: { op: 'mixFxPut', mixer: 1, slot: 4, effect: createSlotEffect(defs, 'delay', 'x9') } },
  { name: 'mixFxPut slot not whole', edit: { op: 'mixFxPut', mixer: 1, slot: 0.5, effect: createSlotEffect(defs, 'delay', 'x9') } },
  { name: 'mixFxPut an id already in the mixer (on another mixer track)', edit: { op: 'mixFxPut', mixer: 2, slot: 0, effect: createSlotEffect(defs, 'delay', 'mf1') } },
  { name: 'mixFxPut unknown type', edit: { op: 'mixFxPut', mixer: 1, slot: 0, effect: { id: 'x9', type: 'chorus', on: true, params: {} } } },
  { name: 'mixFxPut mix as text', edit: { op: 'mixFxPut', mixer: 1, slot: 0, effect: Object.assign(createSlotEffect(defs, 'delay', 'x9'), { mix: 'half' }) } },
  { name: 'mixFxPut linked to its own mixer track', edit: { op: 'mixFxPut', mixer: 1, slot: 0, effect: Object.assign(createSlotEffect(defs, 'delay', 'x9'), { link: '1' }) } },
  { name: 'mixFxPut linked to the master', edit: { op: 'mixFxPut', mixer: 1, slot: 0, effect: Object.assign(createSlotEffect(defs, 'delay', 'x9'), { link: '0' }) } },
  { name: 'mixFxPut linked to a mixer track that is not there', edit: { op: 'mixFxPut', mixer: 1, slot: 0, effect: Object.assign(createSlotEffect(defs, 'delay', 'x9'), { link: '5' }) } },
  { name: 'mixFxPut linked to "02" (not written the plain way)', edit: { op: 'mixFxPut', mixer: 1, slot: 0, effect: Object.assign(createSlotEffect(defs, 'delay', 'x9'), { link: '02' }) } },
  { name: 'mixFxPut linked to a track id', edit: { op: 'mixFxPut', mixer: 1, slot: 0, effect: Object.assign(createSlotEffect(defs, 'delay', 'x9'), { link: 'A' }) } },
  { name: 'mixFxRemove an empty slot', edit: { op: 'mixFxRemove', mixer: 0, slot: 1 } },
  // Mixer routes (song format 8).
  { name: 'mixRouteSet from the master', edit: { op: 'mixRouteSet', mixer: 0, to: 1, amount: 1 } },
  { name: 'mixRouteSet into itself', edit: { op: 'mixRouteSet', mixer: 2, to: 2, amount: 1 } },
  { name: 'mixRouteSet into a mixer track that is not there', edit: { op: 'mixRouteSet', mixer: 2, to: 5, amount: 1 } },
  { name: 'mixRouteSet from a mixer track that is not there', edit: { op: 'mixRouteSet', mixer: 5, to: 0, amount: 1 } },
  { name: 'mixRouteSet into -1', edit: { op: 'mixRouteSet', mixer: 2, to: -1, amount: 1 } },
  { name: 'mixRouteSet to not whole', edit: { op: 'mixRouteSet', mixer: 2, to: 1.5, amount: 1 } },
  { name: 'mixRouteSet mixer as text', edit: { op: 'mixRouteSet', mixer: '2', to: 1, amount: 1 } },
  { name: 'mixRouteSet to as text', edit: { op: 'mixRouteSet', mixer: 2, to: '1', amount: 1 } },
  { name: 'mixRouteSet to left out', edit: { op: 'mixRouteSet', mixer: 2, amount: 1 } },
  { name: 'mixRouteSet amount NaN', edit: { op: 'mixRouteSet', mixer: 2, to: 1, amount: NaN } },
  { name: 'mixRouteSet amount as text', edit: { op: 'mixRouteSet', mixer: 2, to: 1, amount: '1' } },
  { name: 'mixRouteSet a loop of two (1 into 2, then 2 into 1)', edit: { op: 'mixRouteSet', mixer: 2, to: 1, amount: 1 },
    prep: (s) => must(s, { op: 'mixRouteSet', mixer: 1, to: 2 }) },
  { name: 'mixRouteSet a loop of three (1 into 2 into 3, then 3 into 1)', edit: { op: 'mixRouteSet', mixer: 3, to: 1, amount: 0.5 },
    prep: (s) => { must(s, { op: 'mixRouteOnly', mixer: 1, to: 2 }); must(s, { op: 'mixRouteOnly', mixer: 2, to: 3 }); } },
  { name: 'mixRouteSet a loop of four (1 into 2 into 3 into 4, then 4 into 1)', edit: { op: 'mixRouteSet', mixer: 4, to: 1 },
    prep: (s) => { must(s, { op: 'mixRouteSet', mixer: 1, to: 2 }); must(s, { op: 'mixRouteSet', mixer: 2, to: 3 }); must(s, { op: 'mixRouteSet', mixer: 3, to: 4 }); } },
  { name: 'mixRouteSet a loop through a route at amount 0 (it still counts)', edit: { op: 'mixRouteSet', mixer: 2, to: 1 },
    prep: (s) => must(s, { op: 'mixRouteSet', mixer: 1, to: 2, amount: 0 }) },
  { name: 'mixRouteOnly that would close a loop', edit: { op: 'mixRouteOnly', mixer: 3, to: 1 },
    prep: (s) => { must(s, { op: 'mixRouteSet', mixer: 1, to: 2 }); must(s, { op: 'mixRouteSet', mixer: 2, to: 3 }); } },
  { name: 'mixRouteOnly from the master', edit: { op: 'mixRouteOnly', mixer: 0, to: 1 } },
  { name: 'mixRouteOnly into itself', edit: { op: 'mixRouteOnly', mixer: 3, to: 3 } },
  { name: 'mixRouteOnly amount NaN', edit: { op: 'mixRouteOnly', mixer: 3, to: 1, amount: NaN } },
  { name: 'mixRouteRemove a route that is not there', edit: { op: 'mixRouteRemove', mixer: 2, to: 1 } },
  { name: 'mixRouteRemove from the master', edit: { op: 'mixRouteRemove', mixer: 0, to: 1 } },
  { name: 'mixRouteRemove on a track with no route left', edit: { op: 'mixRouteRemove', mixer: 2, to: 0 },
    prep: (s) => must(s, { op: 'mixRouteRemove', mixer: 2, to: 0 }) },
  { name: 'mixRouteRemove to not whole', edit: { op: 'mixRouteRemove', mixer: 2, to: 0.2 } },
  { name: 'a batch whose second route closes a loop rolls back the first', edit: { op: 'batch', edits: [{ op: 'mixRouteSet', mixer: 1, to: 2 }, { op: 'mixRouteSet', mixer: 2, to: 1 }] } },
  { name: 'mixFxRemove with the wrong fxId', edit: { op: 'mixFxRemove', mixer: 0, slot: 0, fxId: 'x9' } },
  { name: 'mixFxMove from an empty slot', edit: { op: 'mixFxMove', mixer: 0, from: 1, to: 2 } },
  { name: 'mixFxMove onto the same slot', edit: { op: 'mixFxMove', mixer: 0, from: 0, to: 0 } },
  { name: 'mixFxMove to a slot past the last', edit: { op: 'mixFxMove', mixer: 0, from: 0, to: 4 } },
  { name: 'mixFxMove to a mixer track that is not there', edit: { op: 'mixFxMove', mixer: 0, from: 0, toMixer: 5, to: 0 } },
  { name: 'mixFxMove with the wrong fxId', edit: { op: 'mixFxMove', mixer: 0, from: 0, to: 1, fxId: 'x9' } },
  { name: 'mixFxMove a pump onto the mixer track it listens to', edit: { op: 'mixFxMove', mixer: 0, from: 0, toMixer: 2, to: 0 },
    prep: (s) => must(s, { op: 'mixFxSet', fxId: 'mf1', key: 'link', value: '2' }) },
  { name: 'mixFxMove a swap that would make the other effect listen to its own mixer track', edit: { op: 'mixFxMove', mixer: 1, from: 0, toMixer: 2, to: 0 },
    prep: (s) => { must(s, { op: 'mixFxPut', mixer: 1, slot: 0, effect: createSlotEffect(defs, 'delay', 'x7') }); must(s, { op: 'mixFxPut', mixer: 2, slot: 0, effect: Object.assign(createSlotEffect(defs, 'delay', 'x8'), { link: '1' }) }); } },
  { name: 'mixFxSet unknown effect', edit: { op: 'mixFxSet', fxId: 'x9', key: 'on', value: false } },
  { name: 'mixFxSet on as number', edit: { op: 'mixFxSet', fxId: 'mf1', key: 'on', value: 0 } },
  { name: 'mixFxSet mix NaN', edit: { op: 'mixFxSet', fxId: 'mf1', key: 'mix', value: NaN } },
  { name: 'mixFxSet a param id (params go by mixFxParam)', edit: { op: 'mixFxSet', fxId: 'mf1', key: 'time', value: 100 } },
  { name: 'mixFxSet the same type again', edit: { op: 'mixFxSet', fxId: 'mf1', key: 'type', value: 'delay' } },
  { name: 'mixFxSet an unknown type', edit: { op: 'mixFxSet', fxId: 'mf1', key: 'type', value: 'chorus' } },
  { name: 'mixFxSet link to itself (master = 0)', edit: { op: 'mixFxSet', fxId: 'mf1', key: 'link', value: '0' } },
  { name: 'mixFxSet link not a string', edit: { op: 'mixFxSet', fxId: 'mf1', key: 'link', value: 2 } },
  { name: 'mixFxParam unknown param', edit: { op: 'mixFxParam', fxId: 'mf1', param: 'amount', value: 1 } },
  { name: 'mixFxParam "on" (that is mixFxSet)', edit: { op: 'mixFxParam', fxId: 'mf1', param: 'on', value: 1 } },
  { name: 'mixFxParam as text', edit: { op: 'mixFxParam', fxId: 'mf1', param: 'time', value: 'slow' } },
  { name: 'mixFxParam on an instrument\'s own effect (not in the mixer)', edit: { op: 'mixFxParam', fxId: 'f1', param: 'time', value: 9 } },
  { name: 'fxAdd unknown chain', edit: { op: 'fxAdd', trackId: 'Q', fx: createEffect(defs, 'delay', 'f9') } },
  { name: 'fxAdd on as number', edit: { op: 'fxAdd', trackId: 'B', fx: Object.assign(createEffect(defs, 'delay', 'f9'), { on: 1 }) } },
  { name: 'fxRemove unknown', edit: { op: 'fxRemove', trackId: 'A', fxId: 'f9' } },
  { name: 'fxMove no index', edit: { op: 'fxMove', trackId: 'A', fxId: 'f1' } },
  { name: 'fxSet unknown key', edit: { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'feedback', value: 0.5 } },
  { name: 'fxSet on as number', edit: { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'on', value: 0 } },
  { name: 'fxSet link to its own track', edit: { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'A' } },
  { name: 'fxSet link to a missing track', edit: { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'Z' } },
  { name: 'fxSet link not a string', edit: { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 0 } },
  { name: 'fxSet link to "master"', edit: { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'master' } },
  { name: 'fxAdd linked to its own track', edit: { op: 'fxAdd', trackId: 'B', fx: Object.assign(createEffect(defs, 'delay', 'f9'), { link: 'B' }) } },
  { name: 'fxAdd link not a string', edit: { op: 'fxAdd', trackId: 'B', fx: Object.assign(createEffect(defs, 'delay', 'f9'), { link: null }) } },
  { name: 'trackAdd effect linked to itself', edit: { op: 'trackAdd',
    track: Object.assign(createTrack(defs, 'synth', 'C', 'C', 0), { effects: [Object.assign(createEffect(defs, 'delay', 'cf'), { link: 'C' })] }) } },
  { name: 'trackAdd effect linked to a missing track', edit: { op: 'trackAdd',
    track: Object.assign(createTrack(defs, 'synth', 'C', 'C', 0), { effects: [Object.assign(createEffect(defs, 'delay', 'cf'), { link: 'Z' })] }) } },
  { name: 'patchLoad drums param as text', edit: { op: 'patchLoad', trackId: 'B', params: { 'kick.tune': 'low' } } },
  { name: 'patchLoad drums with lfos', edit: { op: 'patchLoad', trackId: 'B', params: {}, lfos: [{ points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }] } },
  { name: 'fxSet NaN', edit: { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'mix', value: NaN } },
  { name: 'patternAdd a part for a track that is not in the song', edit: { op: 'patternAdd', pattern: { id: 'P9', parts: { Q: { notes: notesOf(['a'], 60) } } } } },
  { name: 'patternAdd an EMPTY part for a track that is not in the song', edit: { op: 'patternAdd', pattern: { id: 'P9', parts: { Q: {} } } } },
  { name: 'patternAdd a good part and a part for a missing track (nothing goes in)', edit: { op: 'patternAdd', pattern: { id: 'P9', parts: { A: { notes: notesOf(['a'], 60) }, Q: { notes: notesOf(['a'], 60) } } } } },
  { name: 'patternAdd id taken', edit: { op: 'patternAdd', pattern: createPattern('P1', 'x', 4) } },
  { name: 'patternAdd no id', edit: { op: 'patternAdd', pattern: { name: 'x' } } },
  { name: 'patternAdd id "__proto__"', edit: { op: 'patternAdd', pattern: { id: '__proto__' } } },
  { name: 'patternAdd pattern not an object', edit: { op: 'patternAdd', pattern: 'P9' } },
  { name: 'patternAdd index as text', edit: { op: 'patternAdd', pattern: createPattern('P9', 'x', 4), index: '0' } },
  { name: 'patternAdd name not text', edit: { op: 'patternAdd', pattern: { id: 'P9', name: 5 } } },
  { name: 'patternAdd color as text', edit: { op: 'patternAdd', pattern: { id: 'P9', color: 'red' } } },
  { name: 'patternAdd lengthSteps as text', edit: { op: 'patternAdd', pattern: { id: 'P9', lengthSteps: '16' } } },
  { name: 'patternAdd parts not an object', edit: { op: 'patternAdd', pattern: { id: 'P9', parts: [1] } } },
  { name: 'patternAdd a part that is not an object', edit: { op: 'patternAdd', pattern: { id: 'P9', parts: { A: 'notes' } } } },
  { name: 'patternAdd notes not an object', edit: { op: 'patternAdd', pattern: { id: 'P9', parts: { A: { notes: [1] } } } } },
  { name: 'patternAdd too many notes in one part', edit: { op: 'patternAdd', pattern: { id: 'P9', name: 'x', lengthSteps: 16,
    parts: { A: { notes: notesOf(['a', 'b', 'c', 'd', 'e', 'f', 'g'], 60) } } } } },
  { name: 'patternAdd note key not its id', edit: { op: 'patternAdd', pattern: { id: 'P9', name: 'x', lengthSteps: 16,
    parts: { A: { notes: { a: { id: 'b', start: 0, length: 6, pitch: 60, vel: 1 } } } } } } },
  { name: 'patternAdd a note without a pitch', edit: { op: 'patternAdd', pattern: { id: 'P9', parts: { A: { notes: { a: { id: 'a', start: 0, length: 6 } } } } } } },
  { name: 'patternAdd over maxPatterns (batch rolls back)', edit: { op: 'batch', edits: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6'].map((id) =>
    ({ op: 'patternAdd', pattern: createPattern(id, 'x', 4) })) } },
  { name: 'patternDup over maxPatterns (batch rolls back)', edit: { op: 'batch', edits: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6'].map((id) =>
    ({ op: 'patternDup', patternId: 'P1', newId: id })) } },
  { name: 'patternRemove unknown', edit: { op: 'patternRemove', patternId: 'P9' } },
  { name: 'patternRemove "toString"', edit: { op: 'patternRemove', patternId: 'toString' } },
  { name: 'patternRemove a track id', edit: { op: 'patternRemove', patternId: 'A' } },
  { name: 'patternRestore id taken', edit: { op: 'patternRestore', pattern: createPattern('P1', 'x', 4), index: 0, placements: [] } },
  { name: 'patternRestore placement of another pattern', edit: { op: 'patternRestore', pattern: createPattern('P9', 'x', 4), index: 0,
    placements: [{ id: 'L9', patternId: 'P1', lane: 0, startStep: 0, lengthSteps: 4 }] } },
  { name: 'patternRestore placement id taken', edit: { op: 'patternRestore', pattern: createPattern('P9', 'x', 4), index: 0,
    placements: [{ id: 'L1', patternId: 'P9', lane: 0, startStep: 0, lengthSteps: 4 }] } },
  { name: 'patternRestore the same placement id twice', edit: { op: 'patternRestore', pattern: createPattern('P9', 'x', 4), index: 0,
    placements: [{ id: 'L9', patternId: 'P9', lane: 0, startStep: 0 }, { id: 'L9', patternId: 'P9', lane: 1, startStep: 0 }] } },
  { name: 'patternRestore placement without a lane', edit: { op: 'patternRestore', pattern: createPattern('P9', 'x', 4), index: 0,
    placements: [{ id: 'L9', patternId: 'P9', startStep: 0, lengthSteps: 4 }] } },
  { name: 'patternRestore placements not a list', edit: { op: 'patternRestore', pattern: createPattern('P9', 'x', 4), index: 0, placements: { L9: 1 } } },
  { name: 'patternRestore a broken part of a track that IS in the song', edit: { op: 'patternRestore', index: 0, placements: [], pattern: { id: 'P9', parts: { A: { notes: 5 } } } } },
  { name: 'patternFit unknown pattern', edit: { op: 'patternFit', patternId: 'P9' } },
  { name: 'patternFit floor 0', edit: { op: 'patternFit', patternId: 'P1', floor: 0 } },
  { name: 'patternFit floor as text', edit: { op: 'patternFit', patternId: 'P1', floor: '16' } },
  { name: 'patternFit blocks not an object (item 93)', edit: { op: 'patternFit', patternId: 'P1', blocks: [['L1', 32, 16]] } },
  { name: 'patternFit blocks with one number', edit: { op: 'patternFit', patternId: 'P1', blocks: { L1: [32] } } },
  { name: 'patternFit blocks with a length of 0', edit: { op: 'patternFit', patternId: 'P1', blocks: { L1: [32, 0] } } },
  { name: 'patternFit blocks with a length as text', edit: { op: 'patternFit', patternId: 'P1', blocks: { L1: ['32', 16] } } },
  { name: 'finding 4 (Fable review): a batch that fits a pattern after a note past its end, then fails: the rollback takes the note out before it fits back (the length and the blocks are as before)', edit: { op: 'batch', edits: [
    { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n9', start: 400, length: 24, pitch: 62 } },
    { op: 'patternFit', patternId: 'P1' },
    { op: 'noteAdd', patternId: 'P9', trackId: 'A', note: { id: 'n8', start: 0, length: 6, pitch: 60 } }] } },
  { name: 'noteAdd ifFree: a note of that pitch starts on that step (item 78)', edit: { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n8', start: 6, length: 6, pitch: 60 }, ifFree: { from: 0, to: 24, how: 'starts' } } },
  { name: 'noteAdd ifFree: a note of that pitch covers that place (item 78)', edit: { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n8', start: 50, length: 6, pitch: 64 }, ifFree: { from: 50, to: 51, how: 'covers' } } },
  { name: 'noteAdd ifFree of an unknown kind', edit: { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n8', start: 300, length: 6, pitch: 70 }, ifFree: { from: 300, to: 301, how: 'near' } } },
  { name: 'noteAdd ifFree with to before from', edit: { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n8', start: 300, length: 6, pitch: 70 }, ifFree: { from: 300, to: 200, how: 'covers' } } },
  { name: 'placeAdd ifFree over a block on its lane (item 78)', edit: { op: 'placeAdd', placement: { id: 'L8', patternId: 'P2', lane: 0, startStep: 10, lengthSteps: 4 }, ifFree: true } },
  { name: 'placeAdd ifFree not true', edit: { op: 'placeAdd', placement: { id: 'L8', patternId: 'P2', lane: 3, startStep: 10, lengthSteps: 4 }, ifFree: 'yes' } },
  { name: 'patternSet unknown key', edit: { op: 'patternSet', patternId: 'P1', key: 'trackId', value: 'B' } },
  { name: 'patternSet key "parts"', edit: { op: 'patternSet', patternId: 'P1', key: 'parts', value: {} } },
  { name: 'patternSet fixedSteps 0 (item 126)', edit: { op: 'patternSet', patternId: 'P1', key: 'fixedSteps', value: 0 } },
  { name: 'patternSet fixedSteps 1.5', edit: { op: 'patternSet', patternId: 'P1', key: 'fixedSteps', value: 1.5 } },
  { name: 'patternSet fixedSteps as text', edit: { op: 'patternSet', patternId: 'P1', key: 'fixedSteps', value: '12' } },
  { name: 'patternSet fixedSteps past 64 bars', edit: { op: 'patternSet', patternId: 'P1', key: 'fixedSteps', value: 1025 } },
  { name: 'patternSet fixedSteps left out', edit: { op: 'patternSet', patternId: 'P1', key: 'fixedSteps' } },
  { name: 'patternAdd fixedSteps 0', edit: { op: 'patternAdd', pattern: { id: 'P9', fixedSteps: 0 } } },
  { name: 'patternSet lengthSteps as text', edit: { op: 'patternSet', patternId: 'P1', key: 'lengthSteps', value: '16' } },
  { name: 'patternSet color as text', edit: { op: 'patternSet', patternId: 'P1', key: 'color', value: 'red' } },
  { name: 'patternSet color NaN', edit: { op: 'patternSet', patternId: 'P1', key: 'color', value: NaN } },
  { name: 'patternSet name not text', edit: { op: 'patternSet', patternId: 'P1', key: 'name', value: 5 } },
  { name: 'patternSet unknown pattern', edit: { op: 'patternSet', patternId: 'P9', key: 'name', value: 'x' } },
  { name: 'patternMove no index', edit: { op: 'patternMove', patternId: 'P1' } },
  { name: 'patternMove index as text', edit: { op: 'patternMove', patternId: 'P1', index: '2' } },
  { name: 'patternMove unknown pattern', edit: { op: 'patternMove', patternId: 'P9', index: 0 } },
  { name: 'patternDup unknown pattern', edit: { op: 'patternDup', patternId: 'P9', newId: 'P8' } },
  { name: 'patternDup newId taken', edit: { op: 'patternDup', patternId: 'P1', newId: 'P2' } },
  { name: 'patternDup newId is the pattern itself', edit: { op: 'patternDup', patternId: 'P1', newId: 'P1' } },
  { name: 'patternDup no newId', edit: { op: 'patternDup', patternId: 'P1' } },
  { name: 'patternDup newId "__proto__"', edit: { op: 'patternDup', patternId: 'P1', newId: '__proto__' } },
  { name: 'patternDup name not text', edit: { op: 'patternDup', patternId: 'P1', newId: 'P8', name: 8 } },
  { name: 'patternDup index as text', edit: { op: 'patternDup', patternId: 'P1', newId: 'P8', index: 'end' } },
  { name: 'noteAdd id taken', edit: { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n1', start: 0, length: 6, pitch: 60 } } },
  { name: 'noteAdd pitch missing', edit: { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n9', start: 0, length: 6 } } },
  { name: 'noteAdd unknown pattern', edit: { op: 'noteAdd', patternId: 'P9', trackId: 'A', note: { id: 'n9', start: 0, length: 6, pitch: 60 } } },
  { name: 'noteAdd over maxNotesPerPattern (batch rolls back)', edit: { op: 'batch', edits: ['a', 'b', 'c', 'd', 'e'].map((id) =>
    ({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id, start: 0, length: 6, pitch: 60 } })) } },
  { name: 'noteRemove unknown', edit: { op: 'noteRemove', patternId: 'P1', trackId: 'A', noteId: 'n9' } },
  { name: 'noteSet no changes', edit: { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: {} } },
  { name: 'noteSet unknown key', edit: { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { id: 'x' } } },
  { name: 'noteSet NaN', edit: { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { start: 5, vel: NaN } } },
  { name: 'noteSet chance NaN', edit: { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { chance: NaN } } },
  { name: 'noteSet chance as text', edit: { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { chance: '0.5' } } },
  { name: 'noteSet repeat as text', edit: { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { repeat: '2' } } },
  { name: 'noteSet repeat Infinity', edit: { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { repeat: Infinity } } },
  { name: 'noteAdd chance as text', edit: { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n9', start: 0, length: 6, pitch: 60, chance: 'often' } } },
  { name: 'noteAdd repeat null', edit: { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n9', start: 0, length: 6, pitch: 60, repeat: null } } },
  { name: 'trackSet swing as text', edit: { op: 'trackSet', trackId: 'A', key: 'swing', value: '1' } },
  { name: 'trackSet swing NaN', edit: { op: 'trackSet', trackId: 'A', key: 'swing', value: NaN } },
  { name: 'trackAdd swing as text', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'C', 'x', 0), { swing: 'lots' }) } },
  { name: 'songSet swing as text', edit: { op: 'songSet', key: 'swing', value: '0.5' } },
  { name: 'rowSet unknown pattern', edit: { op: 'rowSet', patternId: 'P9', trackId: 'A', pitch: 36, steps: 3 } },
  { name: 'rowSet no pitch', edit: { op: 'rowSet', patternId: 'P2', trackId: 'B', steps: 3 } },
  { name: 'rowSet pitch not whole', edit: { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36.5, steps: 3 } },
  { name: 'rowSet pitch as text', edit: { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: '36', steps: 3 } },
  { name: 'rowSet pitch that is not a pad', edit: { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 60, steps: 3 } },
  { name: 'rowSet pitch 128 on a synth', edit: { op: 'rowSet', patternId: 'P1', trackId: 'A', pitch: 128, steps: 3 } },
  { name: 'rowSet no steps', edit: { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36 } },
  { name: 'rowSet steps as text', edit: { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36, steps: '3' } },
  { name: 'rowSet steps NaN', edit: { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36, steps: NaN } },
  { name: 'patternAdd rowSteps not an object', edit: { op: 'patternAdd', pattern: { id: 'P9', parts: { B: { rowSteps: [3] } } } } },
  { name: 'patternAdd rowSteps for a pitch that is not a pad', edit: { op: 'patternAdd', pattern: { id: 'P9', parts: { B: { rowSteps: { 60: 3 } } } } } },
  { name: 'patternAdd rowSteps key not a plain whole number', edit: { op: 'patternAdd', pattern: { id: 'P9', parts: { B: { rowSteps: { '036': 3 } } } } } },
  { name: 'patternAdd rowSteps value as text', edit: { op: 'patternAdd', pattern: { id: 'P9', parts: { B: { rowSteps: { 36: 'three' } } } } } },
  { name: 'slotSet (an op that is gone with the clip grid)', edit: { op: 'slotSet', trackId: 'A', slot: 1, patternId: 'P1' } },
  { name: 'noteAdd unknown track', edit: { op: 'noteAdd', patternId: 'P1', trackId: 'Q', note: { id: 'n9', start: 0, length: 6, pitch: 60 } } },
  { name: 'noteAdd without a trackId (the old shape)', edit: { op: 'noteAdd', patternId: 'P1', note: { id: 'n9', start: 0, length: 6, pitch: 60 } } },
  { name: 'noteAdd trackId "toString"', edit: { op: 'noteAdd', patternId: 'P1', trackId: 'toString', note: { id: 'n9', start: 0, length: 6, pitch: 60 } } },
  { name: 'noteAdd unknown pattern and unknown track', edit: { op: 'noteAdd', patternId: 'P9', trackId: 'Q', note: { id: 'n9', start: 0, length: 6, pitch: 60 } } },
  { name: 'noteRemove from an instrument that has no part in the pattern', edit: { op: 'noteRemove', patternId: 'P1', trackId: 'B', noteId: 'n1' } },
  { name: 'noteRemove a note of the other instrument\'s pattern', edit: { op: 'noteRemove', patternId: 'P2', trackId: 'A', noteId: 'd1' } },
  { name: 'noteRemove without a trackId (the old shape)', edit: { op: 'noteRemove', patternId: 'P1', noteId: 'n1' } },
  { name: 'noteRemove unknown track', edit: { op: 'noteRemove', patternId: 'P1', trackId: 'Q', noteId: 'n1' } },
  { name: 'noteSet a note of an instrument that has no part in the pattern', edit: { op: 'noteSet', patternId: 'P1', trackId: 'B', noteId: 'n1', changes: { start: 5 } } },
  { name: 'noteSet without a trackId (the old shape)', edit: { op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { start: 5 } } },
  { name: 'noteSet unknown track', edit: { op: 'noteSet', patternId: 'P1', trackId: 'Q', noteId: 'n1', changes: { start: 5 } } },
  { name: 'rowSet unknown track', edit: { op: 'rowSet', patternId: 'P2', trackId: 'Q', pitch: 36, steps: 3 } },
  { name: 'rowSet without a trackId (the old shape)', edit: { op: 'rowSet', patternId: 'P2', pitch: 36, steps: 3 } },
  { name: 'rowSet a synth key for the drum track of a pattern', edit: { op: 'rowSet', patternId: 'P1', trackId: 'B', pitch: 60, steps: 3 } },
  { name: 'placeAdd unknown pattern', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P9', lane: 0, startStep: 0 } } },
  { name: 'placeAdd without a lane (the old shape, even with a trackId)', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', trackId: 'A', startStep: 0 } } },
  { name: 'placeAdd without a lane', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', startStep: 0, lengthSteps: 16 } } },
  { name: 'placeAdd lane as text', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', lane: '1', startStep: 0 } } },
  { name: 'placeAdd lane NaN', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', lane: NaN, startStep: 0 } } },
  { name: 'placeAdd lane null', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', lane: null, startStep: 0 } } },
  { name: 'placeAdd lane Infinity', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', lane: Infinity, startStep: 0 } } },
  { name: 'placeAdd patternId not text', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 1, lane: 0, startStep: 0 } } },
  { name: 'placeAdd a track id as the pattern', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'A', lane: 0, startStep: 0 } } },
  { name: 'placeAdd id taken', edit: { op: 'placeAdd', placement: { id: 'L1', patternId: 'P1', lane: 0, startStep: 0 } } },
  { name: 'placeAdd no startStep', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', lane: 0 } } },
  { name: 'placeRemove unknown', edit: { op: 'placeRemove', placementId: 'L9' } },
  { name: 'placeSet no changes', edit: { op: 'placeSet', placementId: 'L1', changes: {} } },
  { name: 'placeSet unknown key', edit: { op: 'placeSet', placementId: 'L1', changes: { trackId: 'B' } } },
  { name: 'placeSet one bad key among good ones', edit: { op: 'placeSet', placementId: 'L1', changes: { startStep: 4, id: 'L9' } } },
  { name: 'placeSet lane as text', edit: { op: 'placeSet', placementId: 'L1', changes: { lane: '1' } } },
  { name: 'placeSet lane NaN', edit: { op: 'placeSet', placementId: 'L1', changes: { lane: NaN } } },
  { name: 'placeSet a good change with a bad lane (nothing changes)', edit: { op: 'placeSet', placementId: 'L1', changes: { startStep: 48, lane: 'x' } } },
  { name: 'placeSet patternId that is a track id', edit: { op: 'placeSet', placementId: 'L1', changes: { patternId: 'B' } } },
  { name: 'placeSet patternId unknown', edit: { op: 'placeSet', placementId: 'L1', changes: { patternId: 'P9' } } },
  { name: 'placeSet patternId not text', edit: { op: 'placeSet', placementId: 'L1', changes: { patternId: 3 } } },
  { name: 'placeSet patternId "" ', edit: { op: 'placeSet', placementId: 'L1', changes: { patternId: '' } } },
  { name: 'placeSet offsetSteps as text', edit: { op: 'placeSet', placementId: 'L1', changes: { offsetSteps: '4' } } },
  { name: 'placeSet offsetSteps NaN', edit: { op: 'placeSet', placementId: 'L1', changes: { offsetSteps: NaN } } },
  { name: 'placeSet name not text', edit: { op: 'placeSet', placementId: 'L1', changes: { name: 5 } } },
  { name: 'placeSet color as text', edit: { op: 'placeSet', placementId: 'L1', changes: { color: 'red' } } },
  { name: 'placeSet a good change with a bad patternId (nothing changes)', edit: { op: 'placeSet', placementId: 'L1', changes: { startStep: 48, patternId: 'P9' } } },

  { name: 'placeAdd offsetSteps as text', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', lane: 0, startStep: 0, offsetSteps: 'x' } } },
  { name: 'placeAdd name not text', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', lane: 0, startStep: 0, name: 7 } } },
  { name: 'placeAdd color as text', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', lane: 0, startStep: 0, color: 'x' } } },
  { name: 'laneSet no lane', edit: { op: 'laneSet', key: 'muted', value: true } },
  { name: 'laneSet lane past the last (refused, not clamped)', edit: { op: 'laneSet', lane: 4, key: 'muted', value: true } },
  { name: 'laneSet lane below 0', edit: { op: 'laneSet', lane: -1, key: 'muted', value: true } },
  { name: 'laneSet lane a fraction', edit: { op: 'laneSet', lane: 1.5, key: 'muted', value: true } },
  { name: 'laneSet lane as text', edit: { op: 'laneSet', lane: '1', key: 'muted', value: true } },
  { name: 'laneSet lane NaN', edit: { op: 'laneSet', lane: NaN, key: 'muted', value: true } },
  { name: 'laneSet unknown key', edit: { op: 'laneSet', lane: 1, key: 'solo', value: true } },
  { name: 'laneSet name not text', edit: { op: 'laneSet', lane: 1, key: 'name', value: 5 } },
  { name: 'laneSet color past 11', edit: { op: 'laneSet', lane: 1, key: 'color', value: 12 } },
  { name: 'laneSet color below -1', edit: { op: 'laneSet', lane: 1, key: 'color', value: -2 } },
  { name: 'laneSet color a fraction', edit: { op: 'laneSet', lane: 1, key: 'color', value: 2.5 } },
  { name: 'placeSet muted not a boolean', edit: { op: 'placeSet', placementId: 'L1', changes: { muted: 1 } } },
  { name: 'placeAdd muted not a boolean', edit: { op: 'placeAdd', placement: { id: 'Lx', patternId: 'P1', lane: 0, startStep: 0, muted: 'yes' } } },
  { name: 'laneSet muted not a boolean', edit: { op: 'laneSet', lane: 1, key: 'muted', value: 1 } },
  { name: 'laneSet muted left out', edit: { op: 'laneSet', lane: 1, key: 'muted' } },
  { name: 'markerAdd no marker', edit: { op: 'markerAdd' } },
  { name: 'markerAdd no id', edit: { op: 'markerAdd', marker: { step: 4 } } },
  { name: 'markerAdd no step', edit: { op: 'markerAdd', marker: { id: 'M9', name: 'x' } } },
  { name: 'markerAdd step as text', edit: { op: 'markerAdd', marker: { id: 'M9', step: '4' } } },
  { name: 'markerAdd name not text', edit: { op: 'markerAdd', marker: { id: 'M9', step: 4, name: 4 } } },
  { name: 'markerAdd id __proto__', edit: { op: 'markerAdd', marker: { id: '__proto__', step: 4 } } },
  { name: 'markerRemove unknown', edit: { op: 'markerRemove', markerId: 'M9' } },
  { name: 'markerRemove an id from the prototype', edit: { op: 'markerRemove', markerId: 'toString' } },
  { name: 'markerSet unknown marker', edit: { op: 'markerSet', markerId: 'M9', changes: { step: 4 } } },
  { name: 'batch empty', edit: { op: 'batch', edits: [] } },
  { name: 'batch not a list', edit: { op: 'batch', edits: { op: 'songSet', key: 'bpm', value: 100 } } },
  { name: 'batch with a bad edit in the middle (rolls back)', edit: { op: 'batch', edits: [
    { op: 'songSet', key: 'bpm', value: 100 },
    { op: 'trackRemove', trackId: 'A' },
    { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'x', start: 0, length: 6, pitch: 60 } },
    { op: 'songSet', key: 'name', value: 'never' },
  ] } },
  { name: 'nested batch with a bad edit (rolls back)', edit: { op: 'batch', edits: [
    { op: 'patternRemove', patternId: 'P3' },
    { op: 'batch', edits: [{ op: 'trackSet', trackId: 'A', key: 'name', value: 'x' }, { op: 'bogus' }] },
  ] } },
];

/**
 * Run every check.
 * @param {{ edits: Object[], hash: string }|null} recorded  the parsed recorded.json, or null if it could not be loaded
 * @returns {CheckResult[]}
 */
export function runChecks(recorded) {
  const r = new Results();

  // ---- 0. Defs and makers
  r.group = '0. Defs and makers';
  r.check('choice default given by name becomes its index', () => defs.synth.byId['osc1.wave'].default === 1 && defs.synth.byId['osc1.wave'].max === 2);
  r.check('toggle is 0..1', () => defs.synth.byId['osc1.on'].min === 0 && defs.synth.byId['osc1.on'].max === 1 && defs.synth.byId['osc1.on'].default === 1);
  r.check('param without id skipped, repeated id kept once', () => defs.synth.params.length === 8);
  r.check('a choice or switch may have a "missing" value (song format 19, item 134): the hidden beatTimes is 1 for a new synth, 0 for a stored one without it', () => {
    const d = defs.synth.byId['lfo1.beatTimes'];
    return d.kind === 'toggle' && d.default === 1 && d.missing === 0 && d.hide === true && defs.synth.byId['lfo1.dir'].missing === undefined || JSON.stringify(d);
  });
  r.check('drum pad params expanded per pad, group = pad', () => {
    const ids = defs.drums.params.map((p) => p.id).join();
    return ids === 'kick.tune,kick.level,snare.tune,snare.level,kit.drive' && defs.drums.byId['snare.level'].group === 'snare' || ids;
  });
  r.check('drum and effect params are never mod targets', () => defs.drums.params.every((p) => !p.mod));
  r.check('wavetables keep only id and name', () => JSON.stringify(defs.synth.wavetables) === '[{"id":"basic","name":"Basic"}]');
  r.check('limits and counts read', () => defs.limits.maxTracks === 4 && defs.synth.lfoCount === 2 && defs.synth.maxMods === 4);
  r.check('buildDefs of nothing: empty lists, default limits', () => {
    const d = buildDefs({});
    return d.synth.params.length === 0 && d.drums.pads.length === 0 && Object.keys(d.effects.types).length === 0 &&
      JSON.stringify(d.limits) === JSON.stringify(DEFAULT_LIMITS) && d.presets.synth.length === 0;
  });
  r.check('buildDefs does not change its input', () => {
    const raw = { synthParams: { params: [{ id: 'a', kind: 'choice', choices: ['x', 'y'], default: 'y' }] } };
    const before = JSON.stringify(raw);
    buildDefs(raw);
    return JSON.stringify(raw) === before;
  });
  r.check('createSong is the current format (21) and empty, with the even-loudness pan law, no automation and no lane muted', () => {
    const s = createSong(defs);
    return FORMAT === 21 && OLDEST_FORMAT === 21 && JSON.stringify(s.lanes) === '{}' && s.format === FORMAT && s.trackOrder.length === 0 && s.patternOrder.length === 0 && s.bpm === 120 && s.swing === 0 &&
      s.panLaw === 'even' && JSON.stringify(s.autos) === '{}' &&
      JSON.stringify(s.markers) === '{}' && JSON.stringify(s.placements) === '{}' && JSON.stringify(s.patterns) === '{}' && JSON.stringify(s.sounds) === '{}' &&
      JSON.stringify(Object.keys(s)) === '["format","name","bpm","swing","panLaw","trackOrder","tracks","patternOrder","patterns","placements","markers","mixer","sounds","autos","lanes"]';
  });
  r.check('the limits for players\' own sounds: from the file when given, else 10 s, 2 MB, 32 sounds and 32 MB a song', () => {
    const l = defs.limits;
    ok(l.maxSoundSeconds === 10 && l.maxSoundBytes === 2000000 && l.maxSounds === 32 && l.maxSoundsTotalBytes === 32000000, JSON.stringify(l));
    const own = buildDefs(Object.assign({}, fixtureRaw, { limits: Object.assign({}, fixtureRaw.limits, { maxSoundSeconds: 2.5, maxSoundBytes: 1000, maxSounds: 3, maxSoundsTotalBytes: 5000 }) })).limits;
    ok(own.maxSoundSeconds === 2.5 && own.maxSoundBytes === 1000 && own.maxSounds === 3 && own.maxSoundsTotalBytes === 5000, JSON.stringify(own));
    return JSON.stringify(SOUND_KINDS) === '["builtin","file"]' && SOUND_ID_LENGTH === 32 && DEFAULT_LIMITS.maxSounds === 32;
  });
  r.check('createSong: the master and every numbered mixer track are there, at their defaults, every slot empty', () => {
    const s = createSong(defs);
    ok(s.mixer.length === defs.limits.mixerTracks + 1 && defs.limits.mixerTracks === 4 && defs.limits.mixerSlots === 4, 'count ' + s.mixer.length);
    for (let m = 0; m < s.mixer.length; m++) {
      const mt = s.mixer[m];
      ok(JSON.stringify(Object.keys(mt)) === '["name","color","volume","pan","mute","solo","slots","routes"]', 'keys ' + Object.keys(mt).join());
      ok(mt.name === '' && mt.color === -1 && mt.pan === 0 && mt.mute === false && mt.solo === false && mt.slots.length === 4 && mt.slots.every((f) => f === null), 'mixer ' + m);
      // Song format 8: a numbered mixer track starts with one route, into the master with all of it; the master has none.
      ok(JSON.stringify(mt.routes) === (m === 0 ? '[]' : '[{"to":0,"amount":1}]'), 'routes ' + m + ' ' + JSON.stringify(mt.routes));
      ok(mt.volume === (m === 0 ? DEFAULTS.masterVolume : DEFAULTS.mixerVolume), 'volume ' + m);
    }
    // Without defs (or with defs from an old data file): 16 and 10.
    const bare = createSong(undefined);
    const real = buildDefs({});
    return bare.mixer.length === 17 && bare.mixer[16].slots.length === 10 && real.limits.mixerTracks === 16 && real.limits.mixerSlots === 10 &&
      DEFAULT_LIMITS.mixerTracks === 16 && DEFAULT_LIMITS.mixerSlots === 10 && buildDefs({ limits: { mixerTracks: 3, mixerSlots: 2 } }).limits.mixerSlots === 2;
  });
  r.check('createTrack: a new instrument plays into the master (mixer 0)', () => {
    const t = createTrack(defs, 'synth', 'x', 'X', 0);
    return t.mixer === 0 && DEFAULTS.trackMixer === 0 && Object.keys(t).indexOf('mixer') === Object.keys(t).indexOf('swing') + 1;
  });
  r.check('createSlotEffect: all of it heard (mix 1), link "", every param at its default; unknown type = null', () => {
    const f = createSlotEffect(defs, 'delay', 'x');
    return JSON.stringify(Object.keys(f)) === '["id","type","on","mix","params","link"]' && f.mix === 1 && f.link === '' && f.on === true && f.params.time === 375 &&
      createSlotEffect(defs, 'nope', 'x') === null;
  });
  r.check('slotEffects, findSlot, mixerLabel: the helpers the screens read the mixer with', () => {
    const s = makeBase();
    must(s, { op: 'mixFxPut', mixer: 2, slot: 3, effect: createSlotEffect(defs, 'delay', 'z1') });
    must(s, { op: 'mixFxPut', mixer: 2, slot: 1, effect: createSlotEffect(defs, 'gate', 'z2') });
    must(s, { op: 'mixSet', mixer: 3, key: 'name', value: 'Vox' });
    const list = slotEffects(s.mixer[2]).map((f) => f.id).join();
    const at = findSlot(s, 'z1');
    return list === 'z2,z1' && at !== null && at.mixer === 2 && at.slot === 3 && findSlot(s, 'f1') === null && findSlot(s, 'mf1').mixer === 0 &&
      mixerLabel(s, 0) === 'Master' && mixerLabel(s, 2) === '2' && mixerLabel(s, 3) === 'Vox' && slotEffects(null).length === 0 || list;
  });
  r.check('mixerAudible: a mixer track\'s own mute and solo; a solo silences the others and leaves the master', () => {
    const s = makeBase();
    ok(mixerAudible(s, 0) && mixerAudible(s, 1) && mixerAudible(s, 4) && !anyMixerSolo(s), 'all heard at first');
    must(s, { op: 'mixSet', mixer: 2, key: 'solo', value: true });
    ok(anyMixerSolo(s) && mixerAudible(s, 2) && !mixerAudible(s, 1) && mixerAudible(s, 0), 'solo 2');
    must(s, { op: 'mixSet', mixer: 2, key: 'mute', value: true });
    ok(!mixerAudible(s, 2), 'a soloed and muted mixer track is silent');
    must(s, { op: 'mixSet', mixer: 0, key: 'mute', value: true });
    return !mixerAudible(s, 0) && !mixerAudible(s, 9);
  });
  r.check('new tracks, patterns and notes carry the sequencer defaults', () => {
    const t = createTrack(defs, 'drums', 'x', 'X', 3);
    const p = createPattern('p', 'P', 16);
    return t.swing === 1 && DEFAULTS.trackSwing === 1 && DEFAULTS.noteChance === 1 && DEFAULTS.noteRepeat === 1 &&
      JSON.stringify(p) === '{"id":"p","name":"P","color":-1,"lengthSteps":16,"fixedSteps":null,"parts":{}}' && RANGES.swing.max === 1 && RANGES.repeat.min === 1 && RANGES.repeat.max === 4 &&
      RANGES.chance.min === 0 && RANGES.chance.max === 1 && defs.limits.swingMaxSteps > 0.33 && defs.limits.swingMaxSteps < 0.34;
  });
  r.check('buildDefs: swingMaxSteps from the limits file, kept under one step, default a triplet feel', () => {
    const a = buildDefs({ limits: { swingMaxSteps: 0.25 } }).limits.swingMaxSteps;
    const b = buildDefs({ limits: { swingMaxSteps: 5 } }).limits.swingMaxSteps;
    const c = buildDefs({ limits: { swingMaxSteps: -1 } }).limits.swingMaxSteps;
    const d = buildDefs({ limits: { swingMaxSteps: 'x' } }).limits.swingMaxSteps;
    return a === 0.25 && b < 1 && c === 0 && d === DEFAULT_LIMITS.swingMaxSteps && Math.abs(d - 1 / 3) < 1e-12 || [a, b, c, d].join();
  });
  r.check('createTrack synth: params complete, triangle LFOs', () => {
    const t = createTrack(defs, 'synth', 'x', 'X', 3);
    return Object.keys(t.params).length === 8 && t.params['lfo1.beatTimes'] === 1 && t.lfos.length === 2 &&
      JSON.stringify(t.lfos[0].points) === '[{"x":0,"y":0,"curve":0},{"x":0.5,"y":1,"curve":0},{"x":1,"y":0,"curve":0}]' &&
      t.mods.length === 0 && t.effects.length === 0 && !('slots' in t);
  });
  r.check('createTrack drums: pad params, no LFOs', () => {
    const t = createTrack(defs, 'drums', 'x', 'X', 3);
    return Object.keys(t.params).length === 5 && t.lfos.length === 0 && t.params['kick.level'] === 0.9;
  });
  r.check('clampParam: number, choice, toggle, junk', () => {
    const c = defs.synth.byId;
    return clampParam(c['filter1.cutoff'], 99999) === 20000 && clampParam(c['osc1.wave'], 7.6) === 2 &&
      clampParam(c['osc1.wave'], 0.6) === 1 && clampParam(c['osc1.on'], 0.3) === 0 && clampParam(c['osc1.on'], true) === 1 &&
      clampParam(c['osc1.level'], NaN) === null && clampParam(c['osc1.level'], '1') === null;
  });
  r.check('the base song builds', () => { makeBase(); return true; });
  r.check('sampler defs: its params (a choice of "lfoShapes" offers the LFO shapes), its filter types and default sound; never mod targets', () => {
    const p = defs.sampler.params;
    return p.map((d) => d.id).join() === 'play.start,loop.mode,pitch.keys,lfo.shape' && JSON.stringify(defs.sampler.byId['lfo.shape'].choices) === '["Up","Down"]' &&
      p.every((d) => !d.mod) && defs.sampler.filterTypes.join() === '0,1' && defs.sampler.defaultSound === 'tone' && paramDefsFor(defs, 'sampler') === p || p.map((d) => d.id).join();
  });
  r.check('built-in sounds: id, name, group, root (60 when left out) and the recipe; repeats and entries without an id are skipped', () => {
    const s = defs.sounds;
    return s.list.map((x) => x.id).join() === 'tone,thud' && s.byId.thud.root === 60 && s.byId.tone.group === 'One-shots' && s.byId.thud.make.pad === 'kick' &&
      buildDefs({}).sounds.list.length === 0 && buildDefs({}).sampler.params.length === 0 && buildDefs({}).presets.sampler.length === 0 || JSON.stringify(s.list);
  });
  r.check('sampler presets keep their sound', () => defs.presets.sampler.length === 1 && defs.presets.sampler[0].sound.id === 'thud' && defs.presets.sampler[0].kind === 'sampler');
  r.check('createTrack sampler: every sampler param, the default sound, no mods or LFOs; other kinds have sound null and no pad sounds', () => {
    const t = createTrack(defs, 'sampler', 'x', 'X', 2);
    const syn = createTrack(defs, 'synth', 'y', 'Y', 0);
    const kit = createTrack(defs, 'drums', 'z', 'Z', 0);
    return Object.keys(t.params).length === 4 && JSON.stringify(t.sound) === '{"kind":"builtin","id":"tone"}' && t.mods.length === 0 && t.lfos.length === 0 &&
      JSON.stringify(t.padSounds) === '{}' && syn.sound === null && kit.sound === null && JSON.stringify(kit.padSounds) === '{}' &&
      JSON.stringify(Object.keys(t)) === '["id","name","kind","color","volume","pan","mute","solo","swing","mixer","params","mods","lfos","curves","padNames","sound","padSounds","effects","arp","preset"]' &&
      JSON.stringify(t.preset) === '{"id":"","name":""}' && t.curves.length === 0 && kit.curves.length === 0 && syn.curves.length === defs.synth.curves.length;
  });
  r.check('the arpeggiator (format 11): every instrument starts with its arp Off and every setting at its default; Defs.arp from the data, or the built-in fallback', () => {
    const t = createTrack(defs, 'synth', 'y', 'Y', 0);
    const kit = createTrack(defs, 'drums', 'z', 'Z', 0);
    const want = '{"mode":0,"time":2,"gate":0.5,"range":1,"repeat":1,"slide":0,"chord":0}';
    ok(JSON.stringify(t.arp) === want && JSON.stringify(kit.arp) === want, JSON.stringify(t.arp));
    ok(!arpOn(t) && arpOn(Object.assign({}, t, { arp: Object.assign({}, t.arp, { mode: 1 }) })) && !arpOn(Object.assign({}, kit, { arp: Object.assign({}, kit.arp, { mode: 1 }) })), 'arpOn');
    const a = defs.arp;
    ok(a.byId.chord.choices.join() === 'Auto,Major,Minor' && JSON.stringify(a.chords) === '[[],[0,4,7],[0,3,7]]', 'chords: ' + a.byId.chord.choices.join());
    ok(a.times.join() === '4,2,1,0.5' && a.byId.time.choices.join() === '1/4,1/8,1/16,1/32', 'times');
    const bare = buildDefs({}).arp;
    ok(bare.params.length === 7 && bare.chords.length === 1 && bare.byId.mode.choices.length === 6, 'fallback');
    const own = buildDefs({ arp: { times: [{ name: 'x', steps: 3 }, { name: 'bad', steps: -1 }], params: [{ id: 'mode', kind: 'choice', choices: ['Off', 'Up'] }, { id: 'time', kind: 'choice', choices: 'times' }] } }).arp;
    return own.times.join() === '3' && own.byId.time.choices.join() === 'x' && own.params.length === 2;
  });
  r.check('the sound helpers: soundKey, defaultSoundRef, soundLabel; playsKeys and isTrackKind; a sampler plays every key', () => {
    ok(soundKey({ kind: 'builtin', id: 'tone' }) === 'builtin:tone' && soundKey(null) === '' && soundKey(/** @type {any} */ ({ kind: 'builtin' })) === '', 'soundKey');
    ok(JSON.stringify(defaultSoundRef(defs)) === '{"kind":"builtin","id":"tone"}' && defaultSoundRef(buildDefs({})) === null, 'defaultSoundRef');
    ok(JSON.stringify(defaultSoundRef(buildDefs({ sounds: { sounds: [{ id: 'a' }] }, samplerParams: { defaultSound: 'nope' } }))) === '{"kind":"builtin","id":"a"}', 'default falls back to the first');
    ok(soundLabel(defs, { kind: 'builtin', id: 'thud' }) === 'Thud' && soundLabel(defs, null) === '' && soundLabel(defs, /** @type {any} */ ({ kind: 'file', id: 'f1' })) === 'f1', 'soundLabel');
    const r1 = pitchRange(defs, 'sampler');
    return playsKeys('synth') && playsKeys('sampler') && !playsKeys('drums') && isTrackKind('sampler') && !isTrackKind('bass') && r1.min === 0 && r1.max === 127;
  });
  r.check('createEffect has link ""', () => createEffect(defs, 'delay', 'x').link === '' && createEffect(defs, 'nope', 'x') === null);
  r.check('step on a number param is passed through by buildDefs', () => {
    const d = buildDefs({ synthParams: { params: [{ id: 'u', kind: 'number', min: 1, max: 16, default: 1, step: 1 }, { id: 'v', kind: 'number' }] } });
    return d.synth.byId.u.step === 1 && d.synth.byId.v.step === undefined;
  });
  r.check('createPattern: no track any more; name, length and colour have defaults and are clamped', () => {
    const a = createPattern('p');
    const b = createPattern('p', 'n', 0, 99);
    const c = createPattern('p', 'n', 1e9, -7);
    const d = createPattern('p', /** @type {any} */ (5), 15.6, 3.4);
    ok(JSON.stringify(a) === '{"id":"p","name":"","color":-1,"lengthSteps":16,"fixedSteps":null,"parts":{}}', 'defaults: ' + JSON.stringify(a));
    ok(DEFAULTS.patternName === '' && DEFAULTS.patternColor === -1 && DEFAULTS.patternSteps === 16, 'DEFAULTS');
    return b.lengthSteps === 1 && b.color === 11 && c.lengthSteps === MAX_PATTERN_STEPS && c.color === -1 && d.name === '' && d.lengthSteps === 16 && d.color === 3 &&
      !('trackId' in a) && !('notes' in a) && !('rowSteps' in a);
  });
  r.check('the limits: maxLanes is read from the data (4 here, 32 when left out)', () =>
    defs.limits.maxLanes === 4 && DEFAULT_LIMITS.maxLanes === 32 && buildDefs({}).limits.maxLanes === 32 && buildDefs({ limits: { maxLanes: 7 } }).limits.maxLanes === 7);
  r.check('partOf: an instrument\'s part of a pattern, or null', () => {
    const s = makeBase();
    return partOf(s, 'P1', 'A') === s.patterns.P1.parts.A && partOf(s, 'P1', 'B') === null && partOf(s, 'P3', 'A') === null &&
      partOf(s, 'nope', 'A') === null && partOf(s, 'P1', 'nope') === null && partOf(s, 'toString', 'A') === null && partOf(s, 'P1', 'toString') === null;
  });
  r.check('partView: one instrument inside one pattern, also when it has nothing there; never changes the song', () => {
    const s = makeBase();
    const h = hashSong(s);
    const a = partView(s, 'P1', 'A');
    const b = partView(s, 'P1', 'B');
    ok(a !== null && a.exists === true && a.id === 'P1' && a.trackId === 'A' && a.name === 'One' && a.lengthSteps === 16 && a.notes === s.patterns.P1.parts.A.notes, 'the view of a part that is there');
    ok(b !== null && b.exists === false && b.trackId === 'B' && JSON.stringify(b.notes) === '{}' && JSON.stringify(b.rowSteps) === '{}' && b.lengthSteps === 16, 'the view of a part that is not there');
    ok(partView(s, 'nope', 'A') === null && partView(s, 'P1', 'nope') === null, 'a missing pattern or track');
    ok(JSON.stringify(Object.keys(a)) === '["id","trackId","name","lengthSteps","notes","rowSteps","exists"]', 'fields: ' + Object.keys(a).join());
    return hashSong(s) === h && !('B' in s.patterns.P1.parts);
  });
  r.check('patternLabel: its own name, or "Pattern N" by its place, following every move; patternIsEmpty', () => {
    const s = makeBase();
    must(s, { op: 'patternAdd', pattern: { id: 'P4' } });
    ok(patternLabel(s, 'P1') === 'One' && patternLabel(s, 'P4') === 'Pattern 4' && patternLabel(s, 'nope') === '', 'labels');
    must(s, { op: 'patternMove', patternId: 'P4', index: 0 });
    ok(patternLabel(s, 'P4') === 'Pattern 1', 'after a move: ' + patternLabel(s, 'P4'));
    must(s, { op: 'patternRemove', patternId: 'P1' });
    must(s, { op: 'patternSet', patternId: 'P3', key: 'name', value: '' });
    ok(patternLabel(s, 'P3') === 'Pattern 3', 'after a remove: ' + patternLabel(s, 'P3'));
    ok(patternIsEmpty(s.patterns.P4) && patternIsEmpty(s.patterns.P3) && !patternIsEmpty(s.patterns.P2), 'empty');
    // A part that only holds a row length has no notes: the pattern still counts as empty.
    must(s, { op: 'rowSet', patternId: 'P3', trackId: 'A', pitch: 60, steps: 4 });
    return patternIsEmpty(s.patterns.P3) && patternIsEmpty(/** @type {any} */ ({ id: 'x' }));
  });

  // ---- 1. Every op and its undo
  r.group = '1. Every op, undo, redo';
  const seenOps = {};
  for (const c of OP_CASES) {
    r.check(c.name, () => {
      const song = makeBase();
      const edit = c.make(song);
      seenOps[edit.op] = true;
      const h0 = hashSong(song);
      const undo = applyEdit(song, clone(edit), defs);
      ok(undo !== null, 'edit refused');
      const h1 = hashSong(song);
      ok(h1 !== h0, 'hash did not change');
      if (c.expect) ok(c.expect(song) === true, 'song not as expected after the edit');
      // The undo travels as JSON in real use, so send it through JSON first.
      const redo = applyEdit(song, clone(undo), defs);
      ok(redo !== null, 'undo refused: ' + JSON.stringify(undo).slice(0, 120));
      ok(hashSong(song) === h0, 'undo did not give back the same hash');
      ok(applyEdit(song, clone(redo), defs) !== null, 'redo refused');
      ok(hashSong(song) === h1, 'redo did not give back the edited hash');
      return true;
    });
  }
  r.check('every op is covered', () => {
    const missing = Object.keys(OP).filter((op) => !seenOps[op]);
    return missing.length === 0 || 'not covered: ' + missing.join(', ');
  });
  r.check('clamping: values out of range are clamped, not refused', () => {
    const s = makeBase();
    must(s, { op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 1e9 });
    must(s, { op: 'paramSet', trackId: 'A', param: 'osc1.wave', value: -3 });
    must(s, { op: 'songSet', key: 'bpm', value: 999 });
    must(s, { op: 'songSet', key: 'swing', value: 2 });
    must(s, { op: 'trackSet', trackId: 'A', key: 'color', value: 20.4 });
    must(s, { op: 'trackSet', trackId: 'A', key: 'pan', value: -7 });
    must(s, { op: 'patternSet', patternId: 'P1', key: 'lengthSteps', value: 0 });
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'c1', start: -50, length: 0, pitch: 300, vel: 4 } });
    must(s, { op: 'noteAdd', patternId: 'P2', trackId: 'B', note: { id: 'c2', start: 10.6, length: 6, pitch: 99, vel: 1 } });
    must(s, { op: 'modSet', trackId: 'A', modId: 'm1', key: 'amount', value: 5 });
    must(s, { op: 'placeSet', placementId: 'L1', changes: { lengthSteps: -4 } });
    must(s, { op: 'songSet', key: 'name', value: 'x'.repeat(200) });
    must(s, { op: 'trackSet', trackId: 'A', key: 'swing', value: 5 });
    must(s, { op: 'trackSet', trackId: 'B', key: 'swing', value: -5 });
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'c3', start: 0, length: 6, pitch: 60, chance: 7, repeat: 99 } });
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'c4', start: 0, length: 6, pitch: 60, chance: -7, repeat: -2 } });
    must(s, { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { chance: 1.5, repeat: 2.6 } });
    must(s, { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36, steps: 99999 });
    must(s, { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 37, steps: 2.4 });
    const n1 = s.patterns.P1.parts.A.notes.c1;
    const n2 = s.patterns.P2.parts.B.notes.c2;
    const c3 = s.patterns.P1.parts.A.notes.c3;
    const c4 = s.patterns.P1.parts.A.notes.c4;
    ok(s.tracks.A.swing === 1 && s.tracks.B.swing === 0, 'track swing');
    ok(c3.chance === 1 && c3.repeat === 4 && c4.chance === 0 && c4.repeat === 1, 'note chance and repeat');
    ok(s.patterns.P1.parts.A.notes.n1.chance === 1 && s.patterns.P1.parts.A.notes.n1.repeat === 3, 'noteSet chance and repeat');
    ok(s.patterns.P2.parts.B.rowSteps['36'] === 1024 && s.patterns.P2.parts.B.rowSteps['37'] === 2, 'row steps');
    return s.tracks.A.params['filter1.cutoff'] === 20000 && s.tracks.A.params['osc1.wave'] === 0 && s.bpm === 200 && s.swing === 1 &&
      s.tracks.A.color === 11 && s.tracks.A.pan === -1 && s.patterns.P1.lengthSteps === 1 &&
      n1.start === 0 && n1.length === 1 && n1.pitch === 127 && n1.vel === 1 &&
      n2.start === 11 && n2.pitch === DRUM_BASE_PITCH + 1 && s.tracks.A.mods[0].amount === 1 &&
      s.placements.L1.lengthSteps === 1 && s.name.length === 64 || 'clamped values not as expected';
  });
  r.check('copy in: changing the edit afterwards does not change the song', () => {
    const s = makeBase();
    const track = createTrack(defs, 'synth', 'C', 'C', 0);
    must(s, { op: 'trackAdd', track });
    const note = { id: 'k', start: 0, length: 6, pitch: 60, vel: 1 };
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'A', note });
    const h = hashSong(s);
    track.params['osc1.level'] = 0.123;
    track.lfos[0].points[1].y = 0.5;
    note.pitch = 10;
    return hashSong(s) === h;
  });
  r.check('copy out: changing the undo edit does not change the song', () => {
    const s = makeBase();
    const undo = must(s, { op: 'trackRemove', trackId: 'A' });
    const h = hashSong(s);
    must(s, undo);
    const h2 = hashSong(s);
    // The song now holds a restored track; the undo edit must not be that same object.
    undo.track.name = 'changed';
    undo.parts.P1.notes = {};
    const again = must(s, { op: 'modRemove', trackId: 'A', modId: 'm1' });
    must(s, again);
    again.mod.amount = 0.99;
    const patch = must(s, { op: 'patchLoad', trackId: 'A', params: {} });
    const back = must(s, patch);
    patch.params['osc1.level'] = 0.01;
    patch.lfos[0].points[0].y = 0.7;
    patch.mods[0].amount = 0.2;
    back.params['osc1.level'] = 0.02;
    return hashSong(s) === h2 && h !== h2;
  });

  r.check('notes are counted per instrument inside a pattern: 6 for A and 6 for B fit in one pattern, a 7th for either is refused', () => {
    const s = makeBase();
    for (let i = 0; i < 4; i++) must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'a' + i, start: i, length: 6, pitch: 60 } });
    for (let i = 0; i < 6; i++) must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'b' + i, start: i, length: 6, pitch: 36 } });
    const h = hashSong(s);
    ok(applyEdit(s, { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'over', start: 0, length: 6, pitch: 60 } }, defs) === null, 'a 7th note for A went in');
    ok(applyEdit(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'over', start: 0, length: 6, pitch: 36 } }, defs) === null, 'a 7th note for B went in');
    ok(hashSong(s) === h && defs.limits.maxNotesPerPattern === 6, 'a refused note changed the song');
    // Another pattern has its own count, and so has a copy.
    must(s, { op: 'noteAdd', patternId: 'P3', trackId: 'A', note: { id: 'over', start: 0, length: 6, pitch: 60 } });
    must(s, { op: 'patternDup', patternId: 'P1', newId: 'P4' });
    return Object.keys(s.patterns.P4.parts.A.notes).length === 6 && Object.keys(s.patterns.P4.parts.B.notes).length === 6 &&
      applyEdit(s, { op: 'noteAdd', patternId: 'P4', trackId: 'B', note: { id: 'over', start: 0, length: 6, pitch: 36 } }, defs) === null;
  });
  r.check('a part comes with its first note and goes with its last: add then remove gives the very same song (hash and text)', () => {
    const s = makeBase();
    const text = JSON.stringify(s);
    const h = hashSong(s);
    const u1 = must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'x', start: 0, length: 6, pitch: 36 } });
    const u2 = must(s, { op: 'rowSet', patternId: 'P3', trackId: 'B', pitch: 37, steps: 3 });
    const u3 = must(s, { op: 'noteAdd', patternId: 'P3', trackId: 'B', note: { id: 'y', start: 0, length: 6, pitch: 37 } });
    ok(!!s.patterns.P1.parts.B && !!s.patterns.P3.parts.B, 'the parts were not made');
    must(s, u3);
    ok(!!s.patterns.P3.parts.B, 'the part went while a row length was still in it');
    must(s, u2);
    must(s, u1);
    return hashSong(s) === h && JSON.stringify(s) === text || 'the song is not the same text after the undos';
  });
  r.check('two instruments in one pattern: every note and row edit of one leaves the other\'s part exactly as it was', () => {
    const s = makeBase();
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'n1', start: 0, length: 6, pitch: 36 } });
    const a0 = JSON.stringify(s.patterns.P1.parts.A);
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'n2', start: 24, length: 6, pitch: 37, chance: 0.5 } });
    must(s, { op: 'noteSet', patternId: 'P1', trackId: 'B', noteId: 'n1', changes: { start: 12, vel: 0.2, repeat: 3 } });
    must(s, { op: 'rowSet', patternId: 'P1', trackId: 'B', pitch: 36, steps: 3 });
    must(s, { op: 'noteRemove', patternId: 'P1', trackId: 'B', noteId: 'n2' });
    ok(JSON.stringify(s.patterns.P1.parts.A) === a0, 'A\'s part changed while B was edited');
    const b0 = JSON.stringify(s.patterns.P1.parts.B);
    must(s, { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { pitch: 72 } });
    must(s, { op: 'noteRemove', patternId: 'P1', trackId: 'A', noteId: 'n2' });
    must(s, { op: 'rowSet', patternId: 'P1', trackId: 'A', pitch: 36, steps: 9 });
    must(s, { op: 'noteRemove', patternId: 'P1', trackId: 'A', noteId: 'n1' });
    must(s, { op: 'rowSet', patternId: 'P1', trackId: 'A', pitch: 36, steps: 0 });
    return JSON.stringify(s.patterns.P1.parts.B) === b0 && !('A' in s.patterns.P1.parts) && s.patterns.P1.parts.B.notes.n1.start === 12;
  });
  r.check('trackRemove is undone as ONE step: a single trackRestore with the part of every pattern (a batch with the links when links were cleared)', () => {
    const s = makeBase();
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'x', start: 0, length: 6, pitch: 37 } });
    must(s, { op: 'rowSet', patternId: 'P3', trackId: 'B', pitch: 36, steps: 5 });
    const h0 = hashSong(s);
    const plain = must(s, { op: 'trackRemove', trackId: 'B' });
    ok(plain.op === 'trackRestore' && plain.index === 1, 'the undo is ' + plain.op);
    ok(Object.keys(plain.parts).sort().join() === 'P1,P2,P3', 'parts of ' + Object.keys(plain.parts).join());
    ok(JSON.stringify(plain.parts.P3) === '{"notes":{},"rowSteps":{"36":5}}', 'P3 part: ' + JSON.stringify(plain.parts.P3));
    ok(!('patterns' in plain) && !('placements' in plain), 'the restore still carries patterns or placements');
    must(s, clone(plain));
    ok(hashSong(s) === h0, 'not the same song after the restore');
    must(s, { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'B' });
    must(s, { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'C', 'C', 0), { effects: [Object.assign(createEffect(defs, 'delay', 'cf'), { link: 'B' })] }) });
    // A mixer slot names mixer tracks, never a track: removing B leaves it alone.
    must(s, { op: 'mixFxSet', fxId: 'mf1', key: 'link', value: '2' });
    const h1 = hashSong(s);
    const linked = must(s, { op: 'trackRemove', trackId: 'B' });
    ok(linked.op === 'batch' && linked.edits.length === 3 && linked.edits[0].op === 'trackRestore' && linked.edits[1].op === 'fxSet' && linked.edits[2].op === 'fxSet', 'the undo with links is ' + JSON.stringify(linked).slice(0, 80));
    ok(s.tracks.A.effects[0].link === '' && s.tracks.C.effects[0].link === '' && s.mixer[0].slots[0].link === '2', 'links not cleared');
    const redo = must(s, clone(linked));
    ok(hashSong(s) === h1 && s.tracks.A.effects[0].link === 'B' && s.tracks.C.effects[0].link === 'B', 'not the same song after the restore with links');
    // The redo of that batch is one step again (it removes the track, which clears the links by itself).
    must(s, clone(redo));
    return !s.tracks.B && s.tracks.A.effects[0].link === '' && Object.keys(s.patterns).length === 3 && Object.keys(s.placements).length === 3;
  });
  r.check('trackRestore skips the part of a pattern that was removed in the meantime (the track still comes back)', () => {
    const s = makeBase();
    const restoreA = must(s, { op: 'trackRemove', trackId: 'A' });
    ok(Object.keys(restoreA.parts).join() === 'P1', 'parts: ' + Object.keys(restoreA.parts).join());
    const restoreP1 = must(s, { op: 'patternRemove', patternId: 'P1' });
    ok(applyEdit(s, clone(restoreA), defs) !== null, 'the restore was refused because its pattern is gone');
    ok(!!s.tracks.A && !s.patterns.P1 && s.trackOrder.join() === 'A,B', 'the track is not back');
    // The pattern comes back as it was when it was removed: by then the instrument had left it.
    must(s, clone(restoreP1));
    return !!s.patterns.P1 && !!s.placements.L1 && JSON.stringify(s.patterns.P1.parts) === '{}';
  });
  r.check('patternRestore leaves out the part of an instrument that was removed in the meantime (the pattern and its blocks still come back)', () => {
    const s = makeBase();
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'x', start: 0, length: 6, pitch: 37 } });
    const restoreP1 = must(s, { op: 'patternRemove', patternId: 'P1' });
    ok(Object.keys(restoreP1.pattern.parts).sort().join() === 'A,B' && restoreP1.placements.length === 1 && restoreP1.index === 0, 'the restore edit');
    const restoreA = must(s, { op: 'trackRemove', trackId: 'A' });
    ok(JSON.stringify(restoreA.parts) === '{}', 'the track restore carries a part of a pattern that was already gone');
    ok(applyEdit(s, clone(restoreP1), defs) !== null, 'the restore was refused because an instrument is gone');
    ok(!!s.patterns.P1 && !('A' in s.patterns.P1.parts) && !!s.patterns.P1.parts.B.notes.x && !!s.placements.L1 && s.patternOrder.join() === 'P1,P2,P3', 'the pattern is not back as expected');
    must(s, clone(restoreA));
    return !!s.tracks.A && !('A' in s.patterns.P1.parts);
  });
  r.check('patternDup: the copy is its own pattern (editing or removing one leaves the other), and its undo removes only the copy', () => {
    const s = makeBase();
    const h0 = hashSong(s);
    const undo = must(s, { op: 'patternDup', patternId: 'P1', newId: 'P4' });
    ok(JSON.stringify(undo) === '{"op":"patternRemove","patternId":"P4"}', 'undo is ' + JSON.stringify(undo));
    must(s, { op: 'noteSet', patternId: 'P4', trackId: 'A', noteId: 'n1', changes: { pitch: 30 } });
    must(s, { op: 'noteRemove', patternId: 'P4', trackId: 'A', noteId: 'n2' });
    ok(s.patterns.P1.parts.A.notes.n1.pitch === 60 && !!s.patterns.P1.parts.A.notes.n2, 'the source changed with the copy');
    must(s, { op: 'placeAdd', placement: { id: 'L4', patternId: 'P4', lane: 2, startStep: 0 } });
    const restore = must(s, { op: 'patternRemove', patternId: 'P1' });
    ok(!!s.patterns.P4 && !!s.placements.L4 && !s.placements.L1, 'removing the source touched the copy');
    must(s, restore);
    must(s, { op: 'patternRemove', patternId: 'P4' });
    return hashSong(s) === h0;
  });
  r.check('MAX_PLACEMENTS holds: the block after the last one is refused, also inside a patternRestore', () => {
    const s = createSong(defs);
    must(s, { op: 'patternAdd', pattern: { id: 'P' } });
    for (let i = 0; i < MAX_PLACEMENTS; i++) must(s, { op: 'placeAdd', placement: { id: 'b' + i, patternId: 'P', lane: i % 4, startStep: i } });
    ok(applyEdit(s, { op: 'placeAdd', placement: { id: 'over', patternId: 'P', lane: 0, startStep: 0 } }, defs) === null, 'one more than the limit went in');
    ok(applyEdit(s, { op: 'patternRestore', pattern: { id: 'Q' }, index: 0, placements: [{ id: 'over', patternId: 'Q', lane: 0, startStep: 0 }] }, defs) === null, 'a restore went over the limit');
    ok(Object.keys(s.placements).length === MAX_PLACEMENTS && !s.patterns.Q && MAX_PLACEMENTS === 4096, 'count');
    // Removing the pattern takes all of them, and its restore brings all of them back.
    const restore = must(s, { op: 'patternRemove', patternId: 'P' });
    ok(Object.keys(s.placements).length === 0, 'blocks left behind');
    must(s, restore);
    return Object.keys(s.placements).length === MAX_PLACEMENTS && s.placements.b7.lane === 3;
  });
  r.check('an old song effect without link still works (fxSet, fxRemove + undo, trackRemove)', () => {
    const s = makeBase();
    delete s.tracks.A.effects[0].link;
    delete s.tracks.A.effects[1].link;
    const u1 = must(s, { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'mix', value: 0.5 });
    must(s, u1);
    const u2 = must(s, { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'B' });
    ok(u2.value === '', 'old link not read as ""');
    const u3 = must(s, { op: 'fxRemove', trackId: 'A', fxId: 'f2' });
    must(s, u3);
    ok(s.tracks.A.effects[1].link === '', 'restored effect has no link ""');
    must(s, { op: 'trackRemove', trackId: 'B' });
    return s.tracks.A.effects[0].link === '';
  });
  r.check('trackRemove with links, through the store: undo and redo give back the hashes', () => {
    const st = createStore({ song: makeBase(), defs });
    st.request({ op: 'fxSet', trackId: 'A', fxId: 'f2', key: 'link', value: 'B' });
    st.request({ op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'B' });
    const h0 = hashSong(st.song);
    st.request({ op: 'trackRemove', trackId: 'B' });
    const h1 = hashSong(st.song);
    ok(st.undo() && hashSong(st.song) === h0, 'undo');
    ok(st.song.tracks.A.effects[1].link === 'B' && st.song.tracks.A.effects[0].link === 'B', 'links not back');
    ok(st.redo() && hashSong(st.song) === h1, 'redo');
    return true;
  });

  // ---- 2. Edits that must be refused
  r.group = '2. Invalid edits are refused with no change';
  for (const c of BAD_CASES) {
    r.check(c.name, () => {
      const s = makeBase();
      // A case may first set the song up the way it needs (song format 5 mixer cases).
      if (typeof (/** @type {any} */ (c)).prep === 'function') (/** @type {any} */ (c)).prep(s);
      const h0 = hashSong(s);
      const result = applyEdit(s, c.edit, defs);
      ok(result === null, 'was accepted');
      // Hash, not JSON text: a batch that rolls back may put object keys back in another order,
      // which is the same song.
      ok(hashSong(s) === h0, 'song changed');
      return true;
    });
  }

  // ---- 3. Replay
  r.group = '3. Edit replay';
  r.check('recorded.json loaded: song format 21, at least 100 edits', () => recorded !== null && Array.isArray(recorded.edits) && recorded.edits.length >= 100 && /** @type {any} */ (recorded).format === FORMAT ||
    'recorded.json missing, too short, or not of format ' + FORMAT);
  r.check('replay from an empty song gives the recorded hash (through openEditList)', () => {
    ok(recorded !== null, 'no recording');
    const got = openEditList(clone(recorded), defs);
    ok(got.reason === '' && got.failedAt === -1 && got.song !== null, 'not opened: reason "' + got.reason + '", failed at edit ' + got.failedAt);
    const h = hashSong(got.song);
    return h === recorded.hash || 'got ' + h + ', recorded ' + recorded.hash;
  });
  r.check('every recorded edit applies, one by one, to a song that started empty', () => {
    ok(recorded !== null, 'no recording');
    const s = createSong(defs);
    for (let i = 0; i < recorded.edits.length; i++) {
      ok(applyEdit(s, clone(recorded.edits[i]), defs) !== null, 'edit ' + i + ' refused: ' + JSON.stringify(recorded.edits[i]).slice(0, 100));
    }
    return hashSong(s) === recorded.hash;
  });
  r.check('recording covers every op', () => {
    ok(recorded !== null, 'no recording');
    const seen = {};
    const walk = (e) => { seen[e.op] = true; if (e.op === 'batch') e.edits.forEach(walk); };
    recorded.edits.forEach(walk);
    const missing = Object.keys(OP).filter((op) => !seen[op]);
    return missing.length === 0 || 'not in the recording: ' + missing.join(', ');
  });
  r.check('the recorded song uses what format 4 brought: a pattern with two instruments, an empty pattern that is placed, blocks on several lanes, a pattern colour', () => {
    ok(recorded !== null, 'no recording');
    const s = openEditList(clone(recorded), defs).song;
    ok(s !== null, 'not opened');
    const ids = Object.keys(s.patterns);
    const shared = ids.filter((id) => Object.keys(s.patterns[id].parts).length >= 2);
    const lanes = new Set(Object.keys(s.placements).map((id) => s.placements[id].lane));
    const emptyPlaced = Object.keys(s.placements).filter((id) => !!s.patterns[s.placements[id].patternId] && patternIsEmpty(s.patterns[s.placements[id].patternId]));
    const coloured = ids.filter((id) => s.patterns[id].color !== -1);
    const unnamed = ids.filter((id) => s.patterns[id].name === '');
    ok(s.patternOrder.length === ids.length && s.patternOrder.every((id) => ids.includes(id)), 'patternOrder does not list every pattern once');
    return shared.length >= 1 && lanes.size >= 3 && emptyPlaced.length >= 1 && coloured.length >= 1 && unnamed.length >= 1 ||
      'shared ' + shared.length + ', lanes ' + lanes.size + ', empty placed ' + emptyPlaced.length + ', coloured ' + coloured.length + ', unnamed ' + unnamed.length;
  });
  r.check('the recorded song uses what format 5 brought: instruments sharing a mixer track, slots with gaps, a slot effect on another mixer track, a mixer track named', () => {
    ok(recorded !== null, 'no recording');
    const s = openEditList(clone(recorded), defs).song;
    ok(s !== null, 'not opened');
    const onOne = s.trackOrder.filter((id) => s.tracks[id].mixer === 1).length;
    const m1 = s.mixer[1];
    return onOne === 2 && m1.name === 'Low end' && m1.slots[0] !== null && m1.slots[2] === null && s.mixer[4].slots[1] !== null && s.mixer[4].slots[1].type === 'delay' &&
      s.mixer[0].slots[1].link === '2' && s.mixer[0].volume === 0.9 && !anyMixerSolo(s) || JSON.stringify(s.mixer).slice(0, 300);
  });
  r.check('the recorded song uses what format 6 brought: a sampler with its sound, its notes in a shared pattern, a kit pad playing a bank sound', () => {
    ok(recorded !== null, 'no recording');
    const s = openEditList(clone(recorded), defs).song;
    ok(s !== null, 'not opened');
    const smp = s.tracks['t-5'];
    return !!smp && smp.kind === 'sampler' && JSON.stringify(smp.sound) === '{"kind":"builtin","id":"tone"}' && smp.params['pitch.keys'] === 0 && smp.mixer === 3 &&
      !!s.patterns['p-1'].parts['t-5'] && JSON.stringify(s.tracks['t-2'].padSounds.snare) === '{"kind":"builtin","id":"thud"}' && s.tracks['t-2'].padSounds.kick.kind === 'file' /* format 7 put a loaded sound on the kick */ || JSON.stringify(smp);
  });
  r.check('the recorded song uses what format 7 brought: a loaded sound in the table that a sampler and a kit pad play, one renamed, one taken out again', () => {
    ok(recorded !== null, 'no recording');
    const s = openEditList(clone(recorded), defs).song;
    ok(s !== null, 'not opened');
    const ids = Object.keys(s.sounds);
    ok(ids.length === 1, 'sounds: ' + ids.join());
    const e = s.sounds[ids[0]];
    return e.name === 'Kick of mine' && e.channels === 2 && JSON.stringify(soundUsers(s, ids[0])) === '[{"trackId":"t-2","pad":"kick"}]' && s.tracks['t-5'].sound.id === 'tone' || JSON.stringify(s.sounds);
  });
  r.check('the recorded song uses what format 8 brought: a track into another as well as the master, a track into another only, a route amount, a track with no route', () => {
    ok(recorded !== null, 'no recording');
    const s = openEditList(clone(recorded), defs).song;
    ok(s !== null, 'not opened');
    const r = s.mixer.map((/** @type {any} */ m) => JSON.stringify(m.routes)).join(' ');
    return r === '[] [{"to":0,"amount":1},{"to":3,"amount":0.75}] [{"to":3,"amount":1}] [{"to":0,"amount":0.9}] []' || r;
  });
  r.check('the recorded song uses what format 9 brought: the pan law switched and back, notes with their own pan, release and slide (a pan past the edge clamped)', () => {
    ok(recorded !== null, 'no recording');
    const s = openEditList(clone(recorded), defs).song;
    ok(s !== null, 'not opened');
    const p1 = s.patterns['p-1'].parts;
    const a = p1['t-3'].notes['n-15'], b = p1['t-3'].notes['n-11'], c = p1['t-5'].notes['n-14'], d = p1['t-2'].notes['n-4'];
    return s.panLaw === 'even' && a.pan === -0.4 && a.release === 1 && a.slide === 0 && b.pan === 1 && b.slide === 40 && b.release === 1 &&
      c.release === 0.5 && c.pan === 0 && d.pan === -1 && d.slide === 0 || JSON.stringify({ law: s.panLaw, a, b, c, d });
  });
  r.check('the recorded song uses what format 10 brought: automation clips (one removed with its block), points added, moved, bent and removed, blocks of a clip (one trimmed), a value past the top clamped', () => {
    ok(recorded !== null, 'no recording');
    const s = openEditList(clone(recorded), defs).song;
    ok(s !== null, 'not opened');
    const a = s.autos['a-1'];
    const b = s.autos['a-2'];
    ok(!!a && !!b && !s.autos['a-3'] && !s.placements['l-13'], 'clips: ' + Object.keys(s.autos).join());
    const p = a.points;
    return a.name === 'Lead swell' && a.lengthSteps === 32 && a.target.kind === 'track' && a.target.param === 'volume' && p['q-3'].value === 1 && p['q-2'].tick === 400 &&
      p['q-2'].tension === -0.25 && p['q-1'].tension === 0 && b.lengthSteps === 48 && Object.keys(b.points).length === 1 && b.target.kind === 'mix' &&
      s.placements['l-11'].patternId === 'a-1' && s.placements['l-12'].offsetSteps === 8 && s.placements['l-12'].lengthSteps === 32 || JSON.stringify({ a, b });
  });
  r.check('the recorded song uses what format 19 brought: an LFO set to Back and forth (one undone), its beatTimes switched off, macro names (one undone, one cleared), a patch with its macro names whose left-out beatTimes is 0', () => {
    ok(recorded !== null, 'no recording');
    const s = openEditList(clone(recorded), defs).song;
    ok(s !== null, 'not opened');
    const a = s.tracks['t-1'];
    const c = s.tracks['t-3'];
    return a.params['lfo1.dir'] === 2 && a.params['lfo1.beatTimes'] === 0 && c.params['lfo1.dir'] === 2 && c.params['lfo1.beatTimes'] === 0 &&
      JSON.stringify(a.macroNames) === '{"macro1":"Wobble"}' && JSON.stringify(c.macroNames) === '{"macro2":"Space"}' || JSON.stringify({ a: a.macroNames, c: c.macroNames });
  });
  r.check('the recorded song uses what format 20 brought: blocks on a part of a step (one set and undone, one set back to 0 and left out), one put in on the tick another ends on', () => {
    ok(recorded !== null, 'no recording');
    const s = openEditList(clone(recorded), defs).song;
    ok(s !== null, 'not opened');
    const a = /** @type {any} */ (s.placements['l-20']);
    const b = /** @type {any} */ (s.placements['l-21']);
    ok(!!a && !!b, 'blocks missing');
    return a.startStep === 900 && a.startFine === 8 && a.lengthSteps === 6 && a.lengthFine === 16 && a.offsetSteps === 1 && !('offsetFine' in a) &&
      b.startStep === 908 && b.startFine === 4 && b.lengthSteps === 4 && b.lengthFine === 20 && !('offsetFine' in b) || JSON.stringify({ a, b });
  });
  r.check('an edit list marked format 7 (or 6, 5, 4, 3, 2, 1, or with no format) is refused as "old", before any edit is looked at', () => {
    ok(recorded !== null, 'no recording');
    for (const format of [7, 6, 5, 4, 3, 2, 1, undefined]) {
      const rec = Object.assign(clone(recorded), { format });
      if (format === undefined) delete rec.format;
      const got = openEditList(rec, defs);
      ok(got.song === null && got.reason === 'old' && got.failedAt === -1, 'format ' + format + ': ' + JSON.stringify({ reason: got.reason, failedAt: got.failedAt, song: got.song !== null }));
    }
    // Even a list whose edits would all fit is not replayed when it says it is old.
    const fits = openEditList({ format: 3, edits: [{ op: 'songSet', key: 'bpm', value: 100 }] }, defs);
    return fits.song === null && fits.reason === 'old';
  });
  r.check('an edit list of a newer format is refused as "newer"; one that is not a list at all as "broken"', () => {
    const newer = openEditList({ format: FORMAT + 1, edits: [] }, defs);
    ok(newer.song === null && newer.reason === 'newer', 'newer: ' + newer.reason);
    for (const junk of [null, undefined, 5, 'edits', [], {}, { format: FORMAT }, { format: FORMAT, edits: 'none' }, { format: 0, edits: [] }, { format: '4', edits: [] }, { format: 4.5, edits: [] }]) {
      const got = openEditList(junk, defs);
      ok(got.song === null && got.reason === 'broken', 'junk ' + JSON.stringify(junk) + ' gave "' + got.reason + '"');
    }
    const empty = openEditList({ format: FORMAT, edits: [] }, defs);
    return empty.reason === '' && empty.song !== null && hashSong(empty.song) === hashSong(createSong(defs));
  });
  r.check('REFUSAL_TEXT has a plain sentence for every reason', () =>
    REFUSAL_TEXT.old === 'This song was made with an older play-test and cannot be opened in this one.' &&
    typeof REFUSAL_TEXT.newer === 'string' && REFUSAL_TEXT.newer.length > 20 && typeof REFUSAL_TEXT.broken === 'string' && REFUSAL_TEXT.broken.length > 20 &&
    Object.keys(REFUSAL_TEXT).sort().join() === 'broken,newer,old' && Object.isFrozen(REFUSAL_TEXT));
  r.check('openEditList: an edit that does not fit stops the replay, says which one, and gives no song', () => {
    const edits = [
      { op: 'trackAdd', track: createTrack(defs, 'synth', 't', 'T', 0) },
      { op: 'patternAdd', pattern: { id: 'p' } },
      { op: 'noteAdd', patternId: 'p', note: { id: 'n', start: 0, length: 6, pitch: 60 } },
      { op: 'songSet', key: 'bpm', value: 100 },
    ];
    const got = openEditList({ format: FORMAT, edits }, defs);
    ok(got.song === null && got.reason === 'broken' && got.failedAt === 2, JSON.stringify({ reason: got.reason, failedAt: got.failedAt }));
    // The edits of the old clip grid, relabelled as format 4, fail at the first old one.
    const old = openEditList({ format: FORMAT, edits: [edits[0], { op: 'slotSet', trackId: 't', slot: 0, patternId: '' }] }, defs);
    return old.song === null && old.failedAt === 1;
  });
  r.check('openEditList does not change the list it is given, and never throws', () => {
    ok(recorded !== null, 'no recording');
    const rec = clone(recorded);
    const before = JSON.stringify(rec);
    openEditList(rec, defs);
    const tricky = { format: FORMAT };
    Object.defineProperty(tricky, 'edits', { get() { throw new Error('boom'); }, enumerable: true });
    const got = openEditList(tricky, defs);
    return JSON.stringify(rec) === before && got.song === null && got.reason === 'broken';
  });

  // ---- 4. Determinism
  r.group = '4. Determinism';
  const list = recorded ? recorded.edits : [];
  r.check('same list on two fresh songs gives the same hash', () => {
    const a = createSong(defs);
    const b = createSong(defs);
    for (const e of list) { applyEdit(a, clone(e), defs); }
    for (const e of list) { applyEdit(b, clone(e), defs); }
    return hashSong(a) === hashSong(b) && JSON.stringify(a) === JSON.stringify(b);
  });
  r.check('JSON round trip keeps the hash', () => {
    const a = createSong(defs);
    for (const e of list) applyEdit(a, clone(e), defs);
    return hashSong(JSON.parse(JSON.stringify(a))) === hashSong(a);
  });
  r.check('key order does not change the hash', () => hashValue({ a: 1, b: [1, 2, { c: 'x', d: true }] }) === hashValue({ b: [1, 2, { d: true, c: 'x' }], a: 1 }));
  r.check('different songs give different hashes', () => {
    const a = makeBase();
    const b = makeBase();
    must(b, { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { vel: 0.81 } });
    return hashSong(a) !== hashSong(b) && /^[0-9a-f]{16}$/.test(hashSong(a));
  });
  r.check('-0 and 0 hash the same, array order matters', () => hashValue({ v: -0 }) === hashValue({ v: 0 }) && hashValue([1, 2]) !== hashValue([2, 1]));
  r.check('undoing the whole replay, newest first, gives the empty song', () => {
    const s = createSong(defs);
    const empty = hashSong(s);
    const undos = [];
    for (const e of list) undos.push(applyEdit(s, clone(e), defs));
    ok(undos.every((u) => u !== null), 'an edit was refused');
    for (let i = undos.length - 1; i >= 0; i--) ok(applyEdit(s, clone(undos[i]), defs) !== null, 'undo ' + i + ' refused');
    return hashSong(s) === empty;
  });

  // ---- 5. Store
  r.group = '5. Store';
  r.check('a gesture (knob drag) is one undo step back to the value before it', () => {
    const st = createStore({ song: makeBase(), defs, playerTag: 'p1' });
    const h0 = hashSong(st.song);
    for (const v of [1000, 2000, 3000, 4000]) ok(st.request({ op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: v }, { gesture: 'drag1' }), 'refused');
    const h1 = hashSong(st.song);
    ok(st.undo(), 'undo did nothing');
    ok(hashSong(st.song) === h0 && st.song.tracks.A.params['filter1.cutoff'] === 8000, 'not back to the start');
    ok(!st.canUndo(), 'more than one step was stored');
    ok(st.redo(), 'redo did nothing');
    return hashSong(st.song) === h1 && st.song.tracks.A.params['filter1.cutoff'] === 4000;
  });
  r.check('a gesture over several values undoes all of them', () => {
    const st = createStore({ song: makeBase(), defs });
    const h0 = hashSong(st.song);
    st.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { start: 6 } }, { gesture: 'move' });
    st.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n2', changes: { start: 54 } }, { gesture: 'move' });
    st.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { start: 12 } }, { gesture: 'move' });
    st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'z', start: 0, length: 6, pitch: 1 } }, { gesture: 'move' });
    st.undo();
    return hashSong(st.song) === h0 && !st.canUndo();
  });
  r.check('different gestures, or no gesture, are separate steps', () => {
    const st = createStore({ song: makeBase(), defs });
    st.request({ op: 'songSet', key: 'bpm', value: 100 }, { gesture: 'a' });
    st.request({ op: 'songSet', key: 'bpm', value: 110 }, { gesture: 'b' });
    st.request({ op: 'songSet', key: 'bpm', value: 130 });
    st.request({ op: 'songSet', key: 'bpm', value: 140 });
    st.undo(); ok(st.song.bpm === 130, 'step 4');
    st.undo(); ok(st.song.bpm === 110, 'step 3');
    st.undo(); ok(st.song.bpm === 100, 'step 2');
    st.undo(); ok(st.song.bpm === 120, 'step 1');
    return st.undo() === false;
  });
  r.check('a gesture interrupted by undo starts a new step', () => {
    const st = createStore({ song: makeBase(), defs });
    st.request({ op: 'songSet', key: 'name', value: 'first' });
    st.request({ op: 'songSet', key: 'bpm', value: 100 }, { gesture: 'g' });
    st.undo();
    st.request({ op: 'songSet', key: 'bpm', value: 150 }, { gesture: 'g' });
    st.undo();
    return st.song.bpm === 120 && st.song.name === 'first';
  });
  r.check('undo all then redo all gives back the hashes', () => {
    const st = createStore({ song: makeBase(), defs });
    const hashes = [hashSong(st.song)];
    const edits = [
      { op: 'trackRemove', trackId: 'B' },
      { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'q', start: 0, length: 6, pitch: 50 } },
      { op: 'patternRemove', patternId: 'P3' },
      { op: 'songSet', key: 'swing', value: 0.3 },
    ];
    for (const e of edits) { ok(st.request(e), 'refused'); hashes.push(hashSong(st.song)); }
    for (let i = edits.length - 1; i >= 0; i--) { ok(st.undo(), 'undo ' + i); ok(hashSong(st.song) === hashes[i], 'undo hash ' + i); }
    for (let i = 1; i <= edits.length; i++) { ok(st.redo(), 'redo ' + i); ok(hashSong(st.song) === hashes[i], 'redo hash ' + i); }
    return st.redo() === false;
  });
  r.check('a new request clears redo', () => {
    const st = createStore({ song: makeBase(), defs });
    st.request({ op: 'songSet', key: 'bpm', value: 100 });
    st.undo();
    ok(st.canRedo(), 'no redo after undo');
    st.request({ op: 'songSet', key: 'bpm', value: 90 });
    return !st.canRedo() && st.redo() === false;
  });
  r.check('undo of something a friend removed is used up and says so; it never falls through to the older step (item 78)', () => {
    const st = createStore({ song: makeBase(), defs });
    st.request({ op: 'songSet', key: 'name', value: 'mine' });
    st.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { pitch: 61 } });
    ok(st.applyRemote({ op: 'patternRemove', patternId: 'P1' }), 'remote refused');
    const h = hashSong(st.song);
    ok(st.undo() === false, 'the gone step did something');
    const rep = st.lastReport();
    ok(rep && rep.kind === 'undo' && rep.done === 0 && rep.gone === 1 && rep.friend === 0, 'report ' + JSON.stringify(rep));
    ok(hashSong(st.song) === h && st.song.name === 'mine', 'the older step was undone with it');
    // The next undo takes the name step.
    ok(st.undo(), 'second undo did nothing');
    ok(st.song.name === 'New song' && !st.song.patterns.P1, 'wrong step undone');
    return st.undo() === false;
  });
  r.check('friends\' edits are not on the undo stack', () => {
    const st = createStore({ song: makeBase(), defs });
    ok(st.applyRemote({ op: 'songSet', key: 'bpm', value: 99 }), 'remote refused');
    return st.undo() === false && st.song.bpm === 99;
  });
  r.check('listeners: called in subscribe order, with the right meta', () => {
    const local = [];
    const st = createStore({ song: makeBase(), defs, onLocalEdit: (e) => local.push(e.op) });
    const log = [];
    st.subscribe((e, m) => log.push('1:' + (e ? e.op : 'null') + ':' + m.local + ':' + m.undo));
    const off = st.subscribe((e, m) => log.push('2:' + (e ? e.op : 'null') + ':' + m.local + ':' + m.undo));
    st.request({ op: 'songSet', key: 'bpm', value: 100 });
    st.undo();
    st.redo();
    st.applyRemote({ op: 'trackSet', trackId: 'A', key: 'mute', value: true });
    ok(st.request({ op: 'songSet', key: 'bpm', value: 'x' }) === false, 'bad request accepted');
    off();
    st.replace(createSong(defs));
    const want = [
      '1:songSet:true:false', '2:songSet:true:false',
      '1:songSet:true:true', '2:songSet:true:true',
      '1:songSet:true:false', '2:songSet:true:false',
      '1:trackSet:false:false', '2:trackSet:false:false',
      '1:null:true:false',
    ].join('|');
    ok(log.join('|') === want, 'got ' + log.join('|'));
    return local.join() === 'songSet,songSet,songSet' || 'onLocalEdit got ' + local.join();
  });
  r.check('listeners get a copy of the edit', () => {
    const st = createStore({ song: makeBase(), defs });
    st.subscribe((e) => { if (e && e.op === 'noteAdd') e.note.pitch = 1; });
    st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'w', start: 0, length: 6, pitch: 70 } });
    return st.song.patterns.P1.parts.A.notes.w.pitch === 70;
  });
  r.check('replace clears undo and redo', () => {
    const st = createStore({ song: makeBase(), defs });
    st.request({ op: 'songSet', key: 'bpm', value: 100 });
    st.request({ op: 'songSet', key: 'bpm', value: 110 });
    st.undo();
    const next = createSong(defs);
    st.replace(next);
    return st.song === next && !st.canUndo() && !st.canRedo() && st.undo() === false && st.redo() === false;
  });
  r.check('newId: "<tag>-<n>", unique, skips ids already in an opened song', () => {
    const st = createStore({ song: createSong(defs), defs, playerTag: 'p1' });
    const a = st.newId();
    const b = st.newId();
    ok(a === 'p1-1' && b === 'p1-2', 'got ' + a + ' ' + b);
    const s = makeBase();
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'p1-41', start: 0, length: 6, pitch: 60 } });
    st.replace(s);
    return st.newId() === 'p1-42';
  });

  // ---- 6. Session
  r.group = '6. Session';
  r.check('a new session is stopped, pattern mode, no pattern picked', () => {
    const s = createSession();
    return s.playing === false && s.mode === 'pattern' && s.fromStep === 0 && s.patternId === '' && s.patternAt === 0 && s.loop.on === false &&
      JSON.stringify(s.loop) === '{"on":false,"startStep":0,"endStep":64}';
  });
  r.check('play, seek, pick, stop (stop also forgets the picked pattern)', () => {
    const s = createSession();
    ok(applySession(s, { op: 'play', mode: 'song', fromStep: 32 }), 'play');
    ok(s.playing && s.mode === 'song' && s.fromStep === 32, 'play state');
    ok(applySession(s, { op: 'seek', step: 64.4 }) && s.fromStep === 64, 'seek');
    ok(applySession(s, { op: 'pick', patternId: 'P1', atStep: 16 }), 'pick');
    ok(s.patternId === 'P1' && s.patternAt === 16, 'pick state');
    ok(applySession(s, { op: 'pick', patternId: 'P2', atStep: 48 }) && s.patternId === 'P2' && s.patternAt === 48, 'a second pick replaces the first');
    ok(applySession(s, { op: 'pick', patternId: '', atStep: 32 }), 'pick "" refused');
    ok(s.patternId === '' && s.patternAt === 32, 'pick "" should mean no pattern from atStep');
    ok(applySession(s, { op: 'pick', patternId: 'P1', atStep: 80 }), 'pick again');
    ok(applySession(s, { op: 'pick', patternId: '' }) && s.patternId === '' && s.patternAt === 0, 'pick "" without atStep');
    ok(applySession(s, { op: 'pick', patternId: 'P2', atStep: 0 }), 'pick 3');
    ok(applySession(s, { op: 'stop' }) && !s.playing && s.patternId === '' && s.patternAt === 0, 'stop did not clear the pick');
    return s.mode === 'song' && s.fromStep === 64;
  });
  r.check('mode: a new session is pattern, play sets pattern or song, and no other field is added', () => {
    const s = createSession();
    const fields = 'by,fromStep,loop,mode,patternAt,patternId,playing';
    ok(Object.keys(s).sort().join() === fields, 'session fields: ' + Object.keys(s).join());
    ok(applySession(s, { op: 'play', mode: 'song', fromStep: 0 }) && s.mode === 'song', 'song');
    ok(applySession(s, { op: 'play', mode: 'pattern' }) && s.mode === 'pattern' && s.fromStep === 0, 'pattern');
    ok(applySession(s, { op: 'stop' }) && s.mode === 'pattern', 'stop keeps the mode');
    ok(applySession(s, { op: 'pick', patternId: 'P1', atStep: 4 }), 'pick');
    return Object.keys(s).sort().join() === fields && !('launched' in s);
  });
  r.check('pick: while stopped it is kept for the next play; play does not clear it; the step is rounded and clamped', () => {
    const s = createSession();
    ok(applySession(s, { op: 'pick', patternId: 'P3', atStep: 15.6 }) && s.patternId === 'P3' && s.patternAt === 16 && s.playing === false, 'pick while stopped');
    ok(applySession(s, { op: 'play', mode: 'pattern', fromStep: 8 }) && s.patternId === 'P3' && s.patternAt === 16, 'play cleared the pick');
    ok(applySession(s, { op: 'pick', patternId: 'P3', atStep: -40 }) && s.patternAt === 0, 'a step below 0');
    ok(applySession(s, { op: 'pick', patternId: 'P3', atStep: 1e12 }) && s.patternAt === MAX_SONG_STEPS, 'a step past the end');
    // The session does not see the song: an id of a pattern that is not there is taken (it plays nothing).
    return applySession(s, { op: 'pick', patternId: 'removed-long-ago', atStep: 0 }) && s.patternId === 'removed-long-ago';
  });
  r.check('loopSet keeps end after start', () => {
    const s = createSession();
    ok(applySession(s, { op: 'loopSet', on: true, startStep: 32, endStep: 16 }), 'refused');
    return s.loop.on === true && s.loop.startStep === 32 && s.loop.endStep === 33;
  });
  r.check('invalid session ops are refused with no change (also the old "launch" op and the old "jam" mode)', () => {
    const bad = [
      null, {}, [], 'play', { op: 'rewind' }, { op: 'play', mode: 'disco', fromStep: 0 }, { op: 'play', mode: 'jam', fromStep: 0 }, { op: 'play', mode: 'jam' },
      { op: 'play', mode: 'pattern', fromStep: NaN }, { op: 'play', mode: 'song', fromStep: '0' }, { op: 'play' },
      { op: 'launch', trackId: 'A', patternId: 'P1', atStep: 0 }, { op: 'launch', trackId: 'A', patternId: '' },
      { op: 'pick', patternId: 'P1', atStep: 'soon' }, { op: 'pick', patternId: 'P1' }, { op: 'pick', patternId: 5, atStep: 0 }, { op: 'pick', atStep: 0 },
      { op: 'pick', patternId: '__proto__', atStep: 0 }, { op: 'pick', patternId: 'x'.repeat(65), atStep: 0 }, { op: 'pick', patternId: '', atStep: 'now' },
      { op: 'pick', patternId: null, atStep: 0 }, { op: 'pick', patternId: ['P1'], atStep: 0 },
      { op: 'seek', step: undefined }, { op: 'seek', step: '4' }, { op: 'loopSet', on: 1, startStep: 0, endStep: 16 },
      { op: 'loopSet', on: true, startStep: 0 }, { op: 'stop ' }, { op: 'toString' },
    ];
    for (const op of bad) {
      const s = createSession();
      applySession(s, { op: 'play', mode: 'song', fromStep: 8 });
      applySession(s, { op: 'pick', patternId: 'P1', atStep: 16 });
      const before = JSON.stringify(s);
      ok(applySession(s, /** @type {any} */ (op)) === false, 'accepted: ' + JSON.stringify(op));
      ok(JSON.stringify(s) === before, 'changed by: ' + JSON.stringify(op));
    }
    return true;
  });
  r.check('resolveSessionOp fills in what would differ between PCs, and leaves everything else as it is', () => {
    const s = createSession();
    applySession(s, { op: 'seek', step: 24 });
    const play = { op: 'play', mode: 'pattern' };
    const full = resolveSessionOp(s, play);
    ok(full !== play && full.fromStep === 24 && full.mode === 'pattern' && !('fromStep' in play), 'play: ' + JSON.stringify(full));
    const none = resolveSessionOp(s, { op: 'pick', patternId: '' });
    ok(none.atStep === 0 && none.patternId === '', 'pick "": ' + JSON.stringify(none));
    const given = { op: 'play', mode: 'song', fromStep: 3 };
    const pick = { op: 'pick', patternId: 'P1', atStep: 7 };
    const half = { op: 'pick', patternId: 'P1' };
    const stop = { op: 'stop' };
    ok(resolveSessionOp(s, given) === given && resolveSessionOp(s, pick) === pick && resolveSessionOp(s, stop) === stop, 'a complete op was copied or changed');
    // A pick of a real pattern without a step stays incomplete: applySession then refuses it.
    ok(resolveSessionOp(s, half) === half && applySession(createSession(), resolveSessionOp(s, half)) === false, 'a pick without a step was filled in');
    for (const junk of [null, 5, 'x', [1]]) ok(resolveSessionOp(s, junk) === junk, 'junk was changed');
    // Two sessions at different places apply the resolved op to the same result.
    const other = createSession();
    applySession(other, { op: 'seek', step: 99 });
    applySession(s, full);
    applySession(other, full);
    return s.fromStep === 24 && other.fromStep === 24 && hashValue(s) === hashValue(other);
  });
  r.check('SESSION_OP lists the five session ops (pick took the place of launch)', () =>
    Object.keys(SESSION_OP).sort().join() === 'loopSet,pick,play,seek,stop' && Object.keys(SESSION_OP).every((k) => /** @type {any} */ (SESSION_OP)[k] === k) && !('launch' in SESSION_OP));

  // ---- 7. Session store
  r.group = '7. Session store';
  r.check('solo: request applies at once, tells listeners (local), then onLocalOp', () => {
    const ss = createSessionStore();
    const log = [];
    ss.subscribe((op, m) => log.push('L:' + op.op + ':' + m.local));
    ss.onLocalOp = (op) => log.push('S:' + op.op);
    ok(ss.request({ op: 'play', mode: 'song', fromStep: 16 }), 'refused');
    ok(ss.session.playing && ss.session.mode === 'song' && ss.session.fromStep === 16, 'not applied');
    ok(ss.request({ op: 'play', mode: 'disco' }) === false, 'bad op accepted');
    ok(ss.request({ op: 'play', mode: 'jam' }) === false, 'the old jam mode was accepted');
    return log.join() === 'L:play:true,S:play' || log.join();
  });
  r.check('solo: pick a pattern, play it, stop: every op is heard in order and the session ends with no pattern', () => {
    const ss = createSessionStore();
    const log = [];
    ss.subscribe((op) => log.push(op.op + (op.op === 'pick' ? ':' + op.patternId + '@' + op.atStep : '')));
    ok(ss.request({ op: 'pick', patternId: 'P1', atStep: 0 }), 'pick refused');
    ok(ss.request({ op: 'play', mode: 'pattern', fromStep: 0 }), 'play refused');
    ok(ss.session.playing && ss.session.mode === 'pattern' && ss.session.patternId === 'P1', 'not playing P1');
    ok(ss.request({ op: 'pick', patternId: 'P2', atStep: 16 }), 'the switch was refused');
    ok(ss.session.patternId === 'P2' && ss.session.patternAt === 16, 'the switch is not in the session');
    ok(ss.request({ op: 'launch', trackId: 'A', patternId: 'P1', atStep: 0 }) === false, 'the old launch op was accepted');
    ok(ss.request({ op: 'stop' }), 'stop refused');
    return ss.session.playing === false && ss.session.patternId === '' && log.join() === 'pick:P1@0,play,pick:P2@16,stop' || log.join();
  });
  r.check('guest (forward): request is checked and sent, not applied; it applies when it comes back', () => {
    const ss = createSessionStore();
    ss.setForward(true);
    const sent = [];
    const heard = [];
    ss.onLocalOp = (op) => sent.push(op.op);
    ss.subscribe((op, m) => heard.push(op.op + ':' + m.local + ':' + m.from));
    ok(ss.request({ op: 'pick', patternId: 'P1', atStep: 16 }), 'refused');
    ok(ss.session.patternId === '', 'applied too early');
    ok(ss.request({ op: 'seek', step: 'x' }) === false && sent.length === 1, 'bad op sent');
    ok(ss.request({ op: 'pick', patternId: 'P1' }) === false && sent.length === 1, 'a pick without a step was sent');
    ok(ss.applyRemote({ op: 'pick', patternId: 'P1', atStep: 16 }, { from: 'g1', local: true }), 'remote refused');
    ok(ss.session.patternId === 'P1' && ss.session.patternAt === 16, 'not applied on return');
    return heard.join() === 'pick:true:g1' || heard.join();
  });
  r.check('two players\' session stores that hear the same ops in the same order end the same', () => {
    const a = createSessionStore();
    const b = createSessionStore();
    b.request({ op: 'seek', step: 40 });
    const ops = [
      { op: 'seek', step: 8 }, { op: 'pick', patternId: 'P1', atStep: 0 }, { op: 'play', mode: 'pattern', fromStep: 8 },
      { op: 'pick', patternId: 'P2', atStep: 32 }, { op: 'loopSet', on: true, startStep: 0, endStep: 32 }, { op: 'pick', patternId: '', atStep: 0 },
      { op: 'play', mode: 'song', fromStep: 16 }, { op: 'pick', patternId: 'P3', atStep: 64 },
    ];
    for (const op of ops) { ok(a.applyRemote(clone(op), { from: 'h' }), 'a refused ' + op.op); ok(b.applyRemote(clone(op), { from: 'h' }), 'b refused ' + op.op); }
    ok(hashValue(a.session) === hashValue(b.session) && a.session.patternId === 'P3' && a.session.mode === 'song', 'not the same');
    a.applyRemote({ op: 'stop' }, { from: 'h' });
    b.applyRemote({ op: 'stop' }, { from: 'h' });
    return hashValue(a.session) === hashValue(b.session) && a.session.patternId === '';
  });
  r.check('replace tells listeners with op null', () => {
    const ss = createSessionStore();
    let got = 'none';
    ss.subscribe((op, m) => { got = String(op) + ':' + m.replace; });
    const next = createSession();
    ss.replace(next);
    return ss.session === next && got === 'null:true';
  });


  // ---- 8. Store online (guest side of the host's order)
  r.group = '8. Store online: the host\'s order';
  /**
   * A guest store with a mirror song that applies every change its listeners hear, as the engine
   * would, plus the list of (edit, lid) it would send.
   * @returns {{ st: any, mirror: () => Object, sent: {edit: Object, lid: number}[], heard: string[] }}
   */
  const guestRig = () => {
    const sent = [];
    const heard = [];
    const st = createStore({ song: makeBase(), defs, playerTag: 'g1', onLocalEdit: (e, info) => sent.push({ edit: e, lid: info.lid }) });
    let mirror = clone(st.song);
    st.subscribe((e, m) => {
      if (e === null) { mirror = clone(st.song); return; }
      heard.push(e.op + (m.rebase ? '(rebase)' : '') + (m.local ? '(local)' : ''));
      ok(applyEdit(mirror, clone(e), defs) !== null, 'mirror could not apply ' + e.op);
    });
    st.setOnline(true);
    return { st, mirror: () => mirror, sent, heard };
  };
  r.check('own edit confirmed in place: nothing changes, nobody is told', () => {
    const g = guestRig();
    g.st.request({ op: 'songSet', key: 'bpm', value: 99 });
    ok(g.st.pendingCount() === 1 && g.sent[0].lid === 1, 'not waiting');
    const n = g.heard.length;
    ok(g.st.applyRemote(g.sent[0].edit, { from: 'g1', mine: true, lid: 1 }), 'confirm');
    return g.st.pendingCount() === 0 && g.heard.length === n && hashSong(g.mirror()) === hashSong(g.st.song);
  });
  r.check('a friend\'s edit first: ours is taken back, theirs applied, ours put on again', () => {
    const g = guestRig();
    const host = makeBase();
    g.st.request({ op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 500 });
    g.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'g1-1', start: 0, length: 6, pitch: 70 } });
    // The host's order: a friend's edit, then our two.
    const theirs = { op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 900 };
    must(host, theirs);
    g.heard.length = 0;
    g.st.applyRemote(theirs, { from: 'g2' });
    ok(g.heard.join() === 'noteRemove(rebase),paramSet(rebase),paramSet,paramSet(rebase),noteAdd(rebase)', 'steps: ' + g.heard.join());
    for (const s of g.sent) { must(host, s.edit); g.st.applyRemote(s.edit, { from: 'g1', mine: true, lid: s.lid }); }
    return hashSong(g.st.song) === hashSong(host) && hashSong(g.mirror()) === hashSong(host) && g.st.song.tracks.A.params['filter1.cutoff'] === 500;
  });
  r.check('ours no longer fits after a friend\'s edit: dropped; the host\'s refuse is then a no-op', () => {
    const g = guestRig();
    const host = makeBase();
    g.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'g1-1', start: 0, length: 6, pitch: 70 } });
    g.st.request({ op: 'songSet', key: 'name', value: 'mine' });
    const theirs = { op: 'trackRemove', trackId: 'A' };
    must(host, theirs);
    g.st.applyRemote(theirs, { from: 'h' });
    ok(g.st.pendingCount() === 1, 'the note was not dropped');
    ok(g.st.refuse(g.sent[0].lid) === false, 'refuse of a dropped edit did something');
    must(host, g.sent[1].edit);
    g.st.applyRemote(g.sent[1].edit, { from: 'g1', mine: true, lid: g.sent[1].lid });
    return hashSong(g.st.song) === hashSong(host) && hashSong(g.mirror()) === hashSong(host);
  });
  r.check('refuse of a waiting edit takes it out, the later ones stay', () => {
    const g = guestRig();
    const host = makeBase();
    g.st.request({ op: 'songSet', key: 'bpm', value: 100 });
    g.st.request({ op: 'songSet', key: 'name', value: 'x' });
    g.st.refuse(g.sent[0].lid);
    ok(g.st.song.bpm === 120 && g.st.song.name === 'x' && g.st.pendingCount() === 1, 'wrong after refuse');
    must(host, g.sent[1].edit);
    g.st.applyRemote(g.sent[1].edit, { from: 'g1', mine: true, lid: g.sent[1].lid });
    return hashSong(g.st.song) === hashSong(host) && hashSong(g.mirror()) === hashSong(host);
  });
  r.check('confirmedHash leaves out waiting edits and changes nothing', () => {
    const g = guestRig();
    const h0 = hashSong(g.st.song);
    g.st.request({ op: 'trackRemove', trackId: 'B' });
    g.st.request({ op: 'paramSet', trackId: 'A', param: 'osc1.level', value: 0.1 });
    const h1 = hashSong(g.st.song);
    const n = g.heard.length;
    return g.st.confirmedHash() === h0 && hashSong(g.st.song) === h1 && g.heard.length === n && g.st.pendingCount() === 2;
  });
  r.check('knob values merged before sending (dropMerged), then a friend\'s edit first', () => {
    const g = guestRig();
    const host = makeBase();
    g.st.request({ op: 'paramSet', trackId: 'A', param: 'osc1.level', value: 0.1 }, { gesture: 'k' });
    g.st.request({ op: 'paramSet', trackId: 'B', param: 'kit.drive', value: 0.4 }, { gesture: 'k2' });
    g.st.request({ op: 'paramSet', trackId: 'A', param: 'osc1.level', value: 0.3 }, { gesture: 'k' });
    ok(g.st.dropMerged(g.sent[0].lid, g.sent[2].lid), 'merge refused');
    ok(!g.st.dropMerged(g.sent[1].lid, g.sent[2].lid), 'merged different knobs');
    const theirs = { op: 'trackRemove', trackId: 'B' };
    must(host, theirs);
    g.st.applyRemote(theirs, { from: 'h' });
    // Sent: the merged value (lid 3) first, then the drum knob (lid 2), which the host refuses (track gone).
    must(host, g.sent[2].edit);
    g.st.applyRemote(g.sent[2].edit, { from: 'g1', mine: true, lid: g.sent[2].lid });
    g.st.refuse(g.sent[1].lid);
    return hashSong(g.st.song) === hashSong(host) && hashSong(g.mirror()) === hashSong(host) && g.st.pendingCount() === 0;
  });
  r.check('a knob value confirmed ahead of other knobs needs no redo', () => {
    const g = guestRig();
    g.st.request({ op: 'paramSet', trackId: 'A', param: 'osc1.level', value: 0.1 });
    g.st.request({ op: 'trackSet', trackId: 'A', key: 'volume', value: 0.5 });
    const n = g.heard.length;
    g.st.applyRemote(g.sent[1].edit, { from: 'g1', mine: true, lid: g.sent[1].lid });
    return g.heard.length === n && g.st.pendingCount() === 1;
  });
  r.check('undo online is a local edit that waits like any other', () => {
    const g = guestRig();
    g.st.request({ op: 'songSet', key: 'bpm', value: 100 });
    g.st.undo();
    return g.sent.length === 2 && g.sent[1].lid === 2 && g.st.pendingCount() === 2 && g.st.song.bpm === 120;
  });
  r.check('offline again: waiting edits stay in the song, new edits have lid 0', () => {
    const g = guestRig();
    g.st.request({ op: 'songSet', key: 'bpm', value: 100 });
    ok(g.st.setOnline(false) === 1, 'count');
    g.st.request({ op: 'songSet', key: 'bpm', value: 110 });
    return g.st.song.bpm === 110 && g.sent[1].lid === 0 && g.st.pendingCount() === 0;
  });
  r.check('setPlayerTag: new ids use the tag and skip ids already in the song', () => {
    const s = makeBase();
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'g2-7', start: 0, length: 6, pitch: 60 } });
    const st = createStore({ song: s, defs, playerTag: 'p' });
    st.setPlayerTag('g2');
    return st.newId() === 'g2-8' && st.playerTag() === 'g2';
  });
  r.check('knobKey: only single-number edits', () => knobKey({ op: 'paramSet', trackId: 'A', param: 'x', value: 1 }) !== null &&
    knobKey({ op: 'fxSet', trackId: 'A', fxId: 'f', key: 'link', value: '' }) === null &&
    knobKey({ op: 'noteSet', patternId: 'P', noteId: 'n', changes: { pitch: 1 } }) === null &&
    knobKey({ op: 'trackSet', trackId: 'A', key: 'name', value: 'x' }) === null);

  // ---- 8b. Review fixes: undo after a friend's edit went under ours, throwing listeners, ids, session ops
  r.group = '8b. Online undo, listeners, ids, session ops';
  /**
   * G1 makes edit X (waiting); a friend's edit F is ordered first; X is confirmed; G1 undoes X.
   * The host applies the same in the same order. Returns both songs.
   * @param {Object} x
   * @param {Object} f
   * @returns {{ guest: any, host: Object }}
   */
  const undoAfterFriend = (x, f) => {
    const g = guestRig();
    const host = makeBase();
    ok(g.st.request(x), 'X refused');
    must(host, f);
    g.st.applyRemote(f, { from: 'g2' });
    must(host, g.sent[0].edit);
    g.st.applyRemote(g.sent[0].edit, { from: 'g1', mine: true, lid: g.sent[0].lid });
    ok(g.st.undo(), 'undo did nothing');
    const u = g.sent[1];
    must(host, u.edit);
    g.st.applyRemote(u.edit, { from: 'g1', mine: true, lid: u.lid });
    ok(hashSong(g.st.song) === hashSong(host), 'guest and host differ');
    ok(hashSong(g.mirror()) === hashSong(host), 'listeners out of step');
    return { guest: g, host };
  };
  const friendNote = { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'f1', start: 12, length: 6, pitch: 72, vel: 1 } };
  r.check('undo of a track delete keeps the note a friend added to it in the same moment', () => {
    const { host } = undoAfterFriend({ op: 'trackRemove', trackId: 'A' }, friendNote);
    return !!host.tracks.A && !!host.patterns.P1 && !!host.patterns.P1.parts.A.notes.f1;
  });
  r.check('undo of a pattern delete keeps the friend\'s note', () => {
    const { host } = undoAfterFriend({ op: 'patternRemove', patternId: 'P1' }, friendNote);
    return !!host.patterns.P1 && !!host.patterns.P1.parts.A.notes.f1 && !!host.placements.L1;
  });
  r.check('undo of a patch load keeps the friend\'s knob change made just before it', () => {
    const { host } = undoAfterFriend({ op: 'patchLoad', trackId: 'A', params: { 'osc1.level': 0.1 } },
      { op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 900 });
    return host.tracks.A.params['filter1.cutoff'] === 900 && host.tracks.A.params['osc1.level'] === 0.8 && host.tracks.A.mods.length === 1;
  });
  r.check('undo of a note delete keeps the friend\'s change to that note', () => {
    const { host } = undoAfterFriend({ op: 'noteRemove', patternId: 'P1', trackId: 'A', noteId: 'n1' },
      { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { pitch: 70 } });
    return host.patterns.P1.parts.A.notes.n1 && host.patterns.P1.parts.A.notes.n1.pitch === 70;
  });
  r.check('an edit of ours that was dropped (a friend did the same first) has nothing to undo', () => {
    const g = guestRig();
    g.st.request({ op: 'trackRemove', trackId: 'B' });
    g.st.applyRemote({ op: 'trackRemove', trackId: 'B' }, { from: 'g2' });
    g.st.refuse(g.sent[0].lid);
    const h = hashSong(g.st.song);
    return g.st.undo() === false && hashSong(g.st.song) === h && !g.st.song.tracks.B;
  });
  r.check('a listener that throws during a rebase does not leave the store half done', () => {
    const g = guestRig();
    const host = makeBase();
    let thrown = 0;
    g.st.subscribe((e, m) => { if (m.rebase) { thrown += 1; const err = new Error('test listener'); /** @type {any} */ (err).testListener = true; throw err; } });
    g.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'g1-1', start: 0, length: 6, pitch: 70 } });
    g.st.request({ op: 'songSet', key: 'bpm', value: 99 });
    const f = { op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 900 };
    must(host, f);
    g.st.applyRemote(f, { from: 'g2' }); // must not throw
    for (const s of g.sent) { must(host, s.edit); g.st.applyRemote(s.edit, { from: 'g1', mine: true, lid: s.lid }); }
    return thrown === 4 && g.st.pendingCount() === 0 && hashSong(g.st.song) === hashSong(host) && hashSong(g.mirror()) === hashSong(host) || 'thrown ' + thrown;
  });
  r.check('a listener that throws on a remote edit (the host side) does not stop the store', () => {
    const st = createStore({ song: makeBase(), defs });
    let seen = 0;
    st.subscribe(() => { const err = new Error('test listener'); /** @type {any} */ (err).testListener = true; throw err; });
    st.subscribe(() => { seen += 1; });
    const ok1 = st.applyRemote({ op: 'songSet', key: 'bpm', value: 101 }, { from: 'g1' });
    const ok2 = st.request({ op: 'songSet', key: 'bpm', value: 102 });
    return ok1 && ok2 && seen === 2 && st.song.bpm === 102 && st.canUndo();
  });
  r.check('ids after a tag change avoid ids that only live in the undo stack', () => {
    const st = createStore({ song: makeBase(), defs, playerTag: 'p' });
    st.setPlayerTag('h');
    // (The fixture allows 6 notes per pattern and P1 already has 2.)
    for (let i = 0; i < 3; i++) ok(st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: st.newId(), start: i, length: 6, pitch: 60 } }), 'add');
    ok(st.request({ op: 'noteRemove', patternId: 'P1', trackId: 'A', noteId: 'h-3' }), 'remove'); // h-3 now lives only in the undo stack
    st.setPlayerTag('p');
    // Coming back to 'h' must not hand out h-3 again.
    st.setPlayerTag('h');
    return st.newId() === 'h-4';
  });
  r.check('session ops go out complete: play without fromStep gets it filled in, a pick of "no pattern" gets its step', () => {
    const ss = createSessionStore();
    ss.request({ op: 'seek', step: 24 });
    const sent = [];
    ss.onLocalOp = (op) => sent.push(op);
    ss.request({ op: 'play', mode: 'pattern' });
    ss.setForward(true);
    ss.request({ op: 'pick', patternId: '' });
    ss.request({ op: 'pick', patternId: 'P1', atStep: 32 });
    return sent.length === 3 && sent[0].fromStep === 24 && sent[1].atStep === 0 && sent[2].atStep === 32 || JSON.stringify(sent);
  });
  r.check('replace(session, { position }) hands the position to listeners without changing the session', () => {
    const ss = createSessionStore();
    let meta = null;
    ss.subscribe((op, m) => { meta = m; });
    const s = createSession();
    applySession(s, { op: 'play', mode: 'pattern', fromStep: 16 });
    applySession(s, { op: 'pick', patternId: 'P2', atStep: 16 });
    const h = hashValue(s);
    ss.replace(s, { position: 77.5 });
    return meta.position === 77.5 && meta.replace === true && hashValue(ss.session) === h && ss.session.fromStep === 16 && ss.session.patternId === 'P2';
  });
  r.check('batches: too deep or too big are refused before anything changes; a failing deep leaf leaves nothing', () => {
    const s = makeBase();
    const h = hashSong(s);
    /** @param {number} depth @param {Object} leaf */
    const nest = (depth, leaf) => { let e = leaf; for (let i = 0; i < depth; i++) e = { op: 'batch', edits: [{ op: 'songSet', key: 'swing', value: i / 100 }, e] }; return e; };
    ok(applyEdit(s, nest(11, { op: 'songSet', key: 'bpm', value: 90 }), defs) === null && hashSong(s) === h, 'depth 11 accepted');
    ok(applyEdit(s, nest(8, { op: 'bogus' }), defs) === null && hashSong(s) === h, 'failing deep leaf left changes');
    const big = { op: 'batch', edits: [] };
    for (let i = 0; i < 4000; i++) big.edits.push({ op: 'batch', edits: [{ op: 'songSet', key: 'bpm', value: 100 }, { op: 'songSet', key: 'bpm', value: 101 }, { op: 'songSet', key: 'bpm', value: 102 }, { op: 'songSet', key: 'bpm', value: 103 }] });
    ok(applyEdit(s, big, defs) === null && hashSong(s) === h, 'a 20000-edit batch was accepted');
    const u = applyEdit(s, nest(8, { op: 'songSet', key: 'bpm', value: 90 }), defs);
    ok(u !== null && s.bpm === 90, 'depth 8 refused');
    ok(applyEdit(s, u, defs) !== null, 'the undo of a depth 8 batch was refused');
    return hashSong(s) === h;
  });

  // ---- 8c. Online with shared patterns (song format 4): several players, the host's order
  r.group = '8d. Safe undo with a friend (item 78): two stores';
  /**
   * A host store and a guest store joined by hand: the host's own edits reach the guest at once; the
   * guest's wait in a queue until flush() (the host applies each, then the guest hears it confirmed,
   * or refused).
   * @returns {{ H: any, G: any, flush: () => void, heardG: string[] }}
   */
  const duo = () => {
    /** @type {{e: Object, lid: number}[]} */
    const queue = [];
    const heardG = [];
    const H = createStore({ song: makeBase(), defs, playerTag: 'h' });
    const G = createStore({ song: makeBase(), defs, playerTag: 'g1', onLocalEdit: (e, info) => queue.push({ e, lid: info.lid }) });
    G.setOnline(true);
    G.subscribe((e, m) => heardG.push((e ? e.op : 'null') + (m.rebase ? '(rebase)' : '')));
    H.setOnLocalEdit((e) => { G.applyRemote(e, { from: 'h' }); });
    const flush = () => {
      while (queue.length) {
        const q = /** @type {{e: Object, lid: number}} */ (queue.shift());
        if (H.applyRemote(q.e, { from: 'g1' })) G.applyRemote(q.e, { from: 'g1', mine: true, lid: q.lid });
        else G.refuse(q.lid);
      }
    };
    return { H, G, flush, heardG };
  };
  const same = (/** @type {any} */ d) => hashSong(d.H.song) === hashSong(d.G.song) || 'the two songs differ';
  r.check('undo never overwrites a friend\'s newer value: my knob step is left alone and said', () => {
    const d = duo();
    d.G.request({ op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 500 }); d.flush();
    d.H.request({ op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 900 });
    ok(d.G.undo() === false, 'undo changed something');
    const rep = d.G.lastReport();
    ok(rep && rep.done === 0 && rep.friend === 1 && rep.gone === 0, 'report ' + JSON.stringify(rep));
    d.flush();
    ok(d.G.song.tracks.A.params['filter1.cutoff'] === 900, 'the friend\'s value was overwritten');
    return same(d);
  });
  r.check('a step of two knobs, one changed by a friend since: the other is undone, the friend\'s stays', () => {
    const d = duo();
    d.G.request({ op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 500 }, { gesture: 'two' });
    d.G.request({ op: 'paramSet', trackId: 'A', param: 'osc1.level', value: 0.2 }, { gesture: 'two' });
    d.flush();
    d.H.request({ op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 900 });
    ok(d.G.undo(), 'undo did nothing');
    const rep = d.G.lastReport();
    ok(rep && rep.done === 1 && rep.friend === 1, 'report ' + JSON.stringify(rep));
    d.flush();
    const p = d.G.song.tracks.A.params;
    ok(p['filter1.cutoff'] === 900 && p['osc1.level'] === 0.8, 'params ' + p['filter1.cutoff'] + ' ' + p['osc1.level']);
    return same(d);
  });
  r.check('a note a friend moved since I added it is not taken away by my undo', () => {
    const d = duo();
    d.G.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'g1-9', start: 0, length: 6, pitch: 70 } }); d.flush();
    d.H.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'g1-9', changes: { start: 12 } });
    ok(d.G.undo() === false, 'undo took the note away');
    d.flush();
    ok(d.G.song.patterns.P1.parts.A.notes['g1-9'].start === 12, 'note gone or moved back');
    return same(d);
  });
  r.check('a note change undone value by value: the friend\'s pitch stays, my start goes back', () => {
    const d = duo();
    d.G.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { start: 30, pitch: 62 } }); d.flush();
    d.H.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { pitch: 67 } });
    ok(d.G.undo(), 'undo did nothing');
    d.flush();
    const n = d.G.song.patterns.P1.parts.A.notes.n1;
    ok(n.start === 0 && n.pitch === 67, 'note ' + n.start + ' ' + n.pitch);
    ok(d.G.lastReport().friend === 1, 'not said');
    return same(d);
  });
  r.check('a whole patch (a preset or Random) undone: every knob back except the one a friend turned since', () => {
    const d = duo();
    d.G.request({ op: 'patchLoad', trackId: 'A', params: { 'osc1.level': 0.1, 'filter1.cutoff': 300, 'amp.attack': 50 }, mods: [], lfos: d.G.song.tracks.A.lfos }); d.flush();
    d.H.request({ op: 'paramSet', trackId: 'A', param: 'amp.attack', value: 900 });
    ok(d.G.undo(), 'undo did nothing');
    d.flush();
    const p = d.G.song.tracks.A.params;
    ok(p['osc1.level'] === 0.8 && p['filter1.cutoff'] === 8000 && p['amp.attack'] === 900, 'params ' + JSON.stringify(p));
    ok(d.G.song.tracks.A.mods.length === 1, 'mods not back');
    return same(d);
  });
  r.check('redo does not overwrite a friend\'s newer value either', () => {
    const d = duo();
    d.G.request({ op: 'songSet', key: 'bpm', value: 100 }); d.flush();
    ok(d.G.undo(), 'undo'); d.flush();
    d.H.request({ op: 'songSet', key: 'bpm', value: 140 });
    ok(d.G.redo() === false, 'redo overwrote');
    d.flush();
    return d.G.song.bpm === 140 && d.G.lastReport().kind === 'redo' && same(d);
  });
  r.check('a friend\'s value ordered before mine (we turned at once) does not block my undo; it gives theirs back', () => {
    const d = duo();
    d.G.request({ op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 500 });
    d.H.request({ op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 900 }); // reaches the host first
    d.flush();
    ok(d.G.song.tracks.A.params['filter1.cutoff'] === 500, 'mine is not the newest');
    ok(d.G.undo(), 'undo blocked');
    d.flush();
    return d.G.song.tracks.A.params['filter1.cutoff'] === 900 && same(d);
  });
  r.check('a friend\'s knob on another knob goes under my waiting knob values without taking them back', () => {
    const d = duo();
    d.G.request({ op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 500 });
    d.G.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { pitch: 61 } });
    d.heardG.length = 0;
    d.H.request({ op: 'paramSet', trackId: 'A', param: 'osc1.level', value: 0.3 });
    ok(d.heardG.join() === 'paramSet', 'heard ' + d.heardG.join());
    // A friend's knob on the same knob still goes under (take back and put on again).
    d.heardG.length = 0;
    d.H.request({ op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 700 });
    ok(d.heardG.indexOf('paramSet(rebase)') >= 0, 'no rebase for the same knob: ' + d.heardG.join());
    d.flush();
    return d.G.song.tracks.A.params['filter1.cutoff'] === 500 && same(d);
  });
  r.check('a group drag in one gesture is one undo step, and a batch of single-thing edits is thin (thinInfo)', () => {
    const st = createStore({ song: makeBase(), defs });
    const h0 = hashSong(st.song);
    for (const s of [6, 12, 18]) st.request({ op: 'batch', edits: [
      { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { start: s } },
      { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n2', changes: { start: 48 + s } }] }, { gesture: 'grp' });
    ok(st.undo() && hashSong(st.song) === h0 && !st.canUndo(), 'not one step');
    const t = thinInfo({ op: 'batch', edits: [{ op: 'noteSet', patternId: 'P', trackId: 'A', noteId: 'x', changes: { start: 1 } }, { op: 'placeSet', placementId: 'L', changes: { lane: 1 } }] });
    ok(t && t.things.length === 2, 'batch not thin');
    ok(thinInfo({ op: 'autoPointSet', autoId: 'a', pointId: 'p', changes: { tick: 1, value: 0.5 } }) !== null, 'point not thin');
    ok(thinInfo({ op: 'noteAdd', patternId: 'P', trackId: 'A', note: {} }) === null, 'noteAdd thin');
    return thinInfo({ op: 'batch', edits: [{ op: 'noteRemove', patternId: 'P', trackId: 'A', noteId: 'x' }] }) === null || 'a batch with a remove is thin';
  });
  r.check('rebaseOnto (back in the room): waiting and offline edits go on the host\'s song, those that no longer fit are counted; undo stays', () => {
    const g = createStore({ song: makeBase(), defs, playerTag: 'g1' });
    g.setOnline(true);
    g.request({ op: 'songSet', key: 'name', value: 'mine' });
    g.request({ op: 'noteAdd', patternId: 'P2', trackId: 'B', note: { id: 'g1-5', start: 6, length: 6, pitch: 38 } });
    g.request({ op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 444 });
    const host = makeBase();
    must(host, { op: 'patternRemove', patternId: 'P2' });
    must(host, { op: 'songSet', key: 'bpm', value: 133 });
    const heard = [];
    g.subscribe((e, m) => heard.push(m.replace && m.rejoin ? 'rejoin' : 'other'));
    const res = g.rebaseOnto(host, [{ op: 'songSet', key: 'swing', value: 0.25 }]);
    ok(res.kept.length === 3 && res.dropped.length === 1, 'result ' + JSON.stringify(res));
    ok(g.song.name === 'mine' && g.song.bpm === 133 && g.song.swing === 0.25 && !g.song.patterns.P2 && g.song.tracks.A.params['filter1.cutoff'] === 444, 'song');
    ok(g.pendingCount() === 3 && heard.join() === 'rejoin', 'pending ' + g.pendingCount() + ' heard ' + heard.join());
    ok(g.undo() && g.song.tracks.A.params['filter1.cutoff'] === 8000, 'undo lost');
    // The dropped note never happened: undo passes over it to the name.
    ok(g.undo() && g.song.name === 'New song', 'name not undone');
    return g.undo() === false || 'more steps than expected';
  });

  r.group = '8c. Store online: several players in shared patterns';
  /**
   * A room: the host's song and n guests (g1, g2, ...), each with a store in guest mode, the list
   * of edits it still has to send, and a mirror song that follows its listeners (as the engine
   * does). take(i) is the host taking guest i's next edit: it is applied to the host's song and
   * sent on to everyone, or refused. drain() does that until nobody has anything left to send.
   * same() throws unless every guest, every mirror and the host hold the same song.
   * @param {number} n
   * @returns {{ host: any, guests: any[], take: (i: number) => boolean, drain: () => void, same: () => boolean }}
   */
  const room = (n) => {
    const host = makeBase();
    /** @type {any[]} */
    const guests = [];
    for (let i = 0; i < n; i++) {
      const tag = 'g' + (i + 1);
      /** @type {{edit: Object, lid: number}[]} */
      const out = [];
      const st = createStore({ song: makeBase(), defs, playerTag: tag, onLocalEdit: (e, info) => out.push({ edit: e, lid: info.lid }) });
      const g = { tag, st, out, mirror: clone(st.song), lost: '' };
      st.subscribe((e) => { if (e !== null && applyEdit(g.mirror, clone(e), defs) === null && g.lost === '') g.lost = e.op; });
      st.setOnline(true);
      guests.push(g);
    }
    /** @param {number} i */
    const take = (i) => {
      const g = guests[i];
      const m = g.out.shift();
      ok(!!m, 'nothing to take from ' + g.tag);
      if (applyEdit(host, clone(m.edit), defs) === null) { g.st.refuse(m.lid); return false; }
      guests.forEach((o, j) => o.st.applyRemote(clone(m.edit), j === i ? { from: g.tag, mine: true, lid: m.lid } : { from: g.tag }));
      return true;
    };
    const drain = () => {
      let more = true;
      while (more) {
        more = false;
        guests.forEach((g, i) => { if (g.out.length > 0) { take(i); more = true; } });
      }
    };
    const same = () => {
      const h = hashSong(host);
      for (const g of guests) {
        ok(g.lost === '', g.tag + '\'s listeners could not follow a ' + g.lost);
        ok(g.st.pendingCount() === 0, g.tag + ' still has ' + g.st.pendingCount() + ' edits waiting');
        ok(hashSong(g.st.song) === h, g.tag + '\'s song is not the host\'s');
        ok(hashSong(g.mirror) === h, g.tag + '\'s listeners are out of step');
      }
      return true;
    };
    return { host, guests, take, drain, same };
  };
  r.check('two players in the same pattern at once, different instruments: both parts are there, whoever the host hears first', () => {
    for (const order of [[0, 1], [1, 0]]) {
      const rm = room(2);
      const [a, b] = rm.guests;
      ok(a.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: a.st.newId(), start: 96, length: 6, pitch: 67 } }), 'a');
      ok(b.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: b.st.newId(), start: 0, length: 6, pitch: 36 } }), 'b');
      ok(b.st.request({ op: 'rowSet', patternId: 'P1', trackId: 'B', pitch: 36, steps: 3 }), 'b row');
      for (const i of order) rm.take(i);
      rm.drain();
      rm.same();
      const p = rm.host.patterns.P1.parts;
      ok(Object.keys(p.A.notes).length === 3 && !!p.A.notes['g1-1'] && !!p.B.notes['g2-1'] && p.B.rowSteps['36'] === 3, 'parts after order ' + order.join());
    }
    return true;
  });
  r.check('mixer: two players put an effect into the same empty slot at once: the first the host gets stays, the other is taken back', () => {
    for (const order of [[0, 1], [1, 0]]) {
      const rm = room(2);
      const [a, b] = rm.guests;
      ok(a.st.request({ op: 'mixFxPut', mixer: 1, slot: 2, effect: createSlotEffect(defs, 'delay', a.st.newId()) }), 'a');
      ok(b.st.request({ op: 'mixFxPut', mixer: 1, slot: 2, effect: createSlotEffect(defs, 'gate', b.st.newId()) }), 'b');
      ok(rm.take(order[0]) === true && rm.take(order[1]) === false, 'the host took both');
      rm.same();
      ok(rm.host.mixer[1].slots[2].type === (order[0] === 0 ? 'delay' : 'gate'), 'the wrong one stayed');
    }
    return true;
  });
  r.check('mixer: a player turns a knob on an effect while another moves it to another slot (and mixer track): the knob lands on the moved effect', () => {
    for (const order of [[0, 1], [1, 0]]) {
      const rm = room(2);
      const [a, b] = rm.guests;
      ok(a.st.request({ op: 'mixFxMove', mixer: 0, from: 0, toMixer: 2, to: 3, fxId: 'mf1' }), 'a moves');
      ok(b.st.request({ op: 'mixFxParam', fxId: 'mf1', param: 'time', value: 777 }, { gesture: 'k' }), 'b turns');
      ok(b.st.request({ op: 'mixFxParam', fxId: 'mf1', param: 'time', value: 778 }, { gesture: 'k' }), 'b turns on');
      for (const i of order) rm.take(i);
      rm.drain();
      rm.same();
      ok(rm.host.mixer[0].slots[0] === null && rm.host.mixer[2].slots[3].params.time === 778, 'after order ' + order.join());
    }
    return true;
  });
  r.check('mixer: one removes an effect while the other turns its knob: the effect is gone everywhere, the knob edit is taken back', () => {
    const rm = room(2);
    const [a, b] = rm.guests;
    ok(a.st.request({ op: 'mixFxRemove', mixer: 0, slot: 0, fxId: 'mf1' }), 'a');
    ok(b.st.request({ op: 'mixFxSet', fxId: 'mf1', key: 'mix', value: 0.3 }), 'b');
    ok(rm.take(0) === true && rm.take(1) === false, 'the host took the knob');
    rm.same();
    return rm.host.mixer[0].slots[0] === null;
  });
  r.check('mixer: one removes slot 0 by its fxId just after the other moved another effect there: the removal is refused, nothing else is lost', () => {
    const rm = room(2);
    const [a, b] = rm.guests;
    ok(a.st.request({ op: 'mixFxMove', mixer: 0, from: 0, to: 1, fxId: 'mf1' }), 'a moves mf1 away');
    ok(a.st.request({ op: 'mixFxPut', mixer: 0, slot: 0, effect: createSlotEffect(defs, 'gate', 'gx') }), 'a puts gx in');
    ok(b.st.request({ op: 'mixFxRemove', mixer: 0, slot: 0, fxId: 'mf1' }), 'b removes what it sees in slot 0');
    rm.take(0); rm.take(0);
    ok(rm.take(1) === false, 'the removal of a moved effect was taken');
    rm.same();
    return rm.host.mixer[0].slots[0].id === 'gx' && rm.host.mixer[0].slots[1].id === 'mf1';
  });
  r.check('two players add the same note id to two instruments of one pattern: both notes stay', () => {
    const rm = room(2);
    const [a, b] = rm.guests;
    ok(a.st.request({ op: 'noteAdd', patternId: 'P3', trackId: 'A', note: { id: 'same', start: 0, length: 6, pitch: 60 } }), 'a');
    ok(b.st.request({ op: 'noteAdd', patternId: 'P3', trackId: 'B', note: { id: 'same', start: 0, length: 6, pitch: 37 } }), 'b');
    rm.drain();
    rm.same();
    return rm.host.patterns.P3.parts.A.notes.same.pitch === 60 && rm.host.patterns.P3.parts.B.notes.same.pitch === 37;
  });
  r.check('two players add the same note id to the SAME part: the host keeps the first, the second is refused, songs equal', () => {
    const rm = room(2);
    const [a, b] = rm.guests;
    ok(a.st.request({ op: 'noteAdd', patternId: 'P3', trackId: 'A', note: { id: 'same', start: 0, length: 6, pitch: 60 } }), 'a');
    ok(b.st.request({ op: 'noteAdd', patternId: 'P3', trackId: 'A', note: { id: 'same', start: 48, length: 6, pitch: 72 } }), 'b');
    ok(rm.take(1) === true && rm.take(0) === false, 'the host took both');
    rm.same();
    return rm.host.patterns.P3.parts.A.notes.same.pitch === 72 && a.st.undo() === false;
  });
  r.check('two players change the same note at once: what the host hears last wins, the same on every PC', () => {
    for (const order of [[0, 1], [1, 0]]) {
      const rm = room(2);
      const [a, b] = rm.guests;
      ok(a.st.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { pitch: 61 } }), 'a');
      ok(b.st.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { pitch: 70, vel: 0.3 } }), 'b');
      for (const i of order) rm.take(i);
      rm.same();
      const n = rm.host.patterns.P1.parts.A.notes.n1;
      ok(n.pitch === (order[1] === 1 ? 70 : 61) && n.vel === 0.3, 'order ' + order.join() + ': ' + JSON.stringify(n));
    }
    return true;
  });
  r.check('one player deletes a note while another changes it: delete first = the change is dropped; change first = the delete (and its undo) carry the change', () => {
    const first = room(2);
    first.guests[0].st.request({ op: 'noteRemove', patternId: 'P1', trackId: 'A', noteId: 'n1' });
    first.guests[1].st.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { start: 12 } });
    ok(first.take(0) === true && first.take(1) === false, 'the change was not refused');
    first.same();
    ok(!first.host.patterns.P1.parts.A.notes.n1 && first.guests[1].st.undo() === false, 'the dropped change left something to undo');
    ok(first.guests[0].st.undo(), 'undo of the delete');
    first.drain();
    first.same();
    ok(first.host.patterns.P1.parts.A.notes.n1.start === 0, 'the note is not back as it was');

    const second = room(2);
    second.guests[0].st.request({ op: 'noteRemove', patternId: 'P1', trackId: 'A', noteId: 'n1' });
    second.guests[1].st.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { start: 12 } });
    ok(second.take(1) === true && second.take(0) === true, 'refused');
    second.same();
    ok(!second.host.patterns.P1.parts.A.notes.n1, 'the note is still there');
    ok(second.guests[0].st.undo(), 'undo of the delete');
    second.drain();
    second.same();
    return second.host.patterns.P1.parts.A.notes.n1.start === 12;
  });
  r.check('one player deletes a pattern while two others have edits waiting for it: those are dropped cleanly, the songs end equal, undo per player still works', () => {
    const rm = room(3);
    const [a, b, c] = rm.guests;
    ok(a.st.request({ op: 'patternRemove', patternId: 'P1' }), 'a');
    ok(b.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: b.st.newId(), start: 96, length: 6, pitch: 67 } }), 'b note');
    ok(b.st.request({ op: 'patternSet', patternId: 'P1', key: 'name', value: 'Mine' }), 'b name');
    ok(b.st.request({ op: 'songSet', key: 'bpm', value: 111 }), 'b tempo');
    ok(c.st.request({ op: 'placeAdd', placement: { id: c.st.newId(), patternId: 'P1', lane: 3, startStep: 0 } }), 'c block');
    ok(c.st.request({ op: 'placeSet', placementId: 'L1', changes: { lane: 2 } }), 'c move');
    ok(c.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: c.st.newId(), start: 0, length: 6, pitch: 36 } }), 'c note');
    rm.take(0);
    ok(b.st.pendingCount() === 1 && c.st.pendingCount() === 0, 'waiting after the delete: b ' + b.st.pendingCount() + ', c ' + c.st.pendingCount());
    ok(!b.st.song.patterns.P1 && b.st.song.bpm === 111 && !c.st.song.patterns.P1 && Object.keys(c.st.song.placements).length === 2, 'the guests\' songs right after the delete');
    rm.drain();
    rm.same();
    ok(!rm.host.patterns.P1 && !rm.host.placements.L1 && rm.host.bpm === 111 && Object.keys(rm.host.placements).length === 2 && rm.host.patternOrder.join() === 'P2,P3', 'the host\'s song');
    // Undo per player: b only has its tempo left to undo; c has nothing.
    ok(b.st.undo() && b.st.song.bpm === 120, 'b\'s undo of the tempo');
    ok(b.st.undo() === false && c.st.undo() === false, 'a dropped edit could be undone');
    rm.drain();
    rm.same();
    // a's undo brings the pattern back as it was, with its block, without the dropped edits.
    ok(a.st.undo(), 'a\'s undo');
    rm.drain();
    rm.same();
    const p = rm.host.patterns.P1;
    return !!p && p.name === 'One' && Object.keys(p.parts).join() === 'A' && Object.keys(p.parts.A.notes).length === 2 && rm.host.placements.L1.lane === 0 && hashSong(rm.host) === hashSong(makeBase());
  });
  r.check('the same, but the host hears the edits before the delete: the delete carries them, its undo brings them back, and their makers can still undo them', () => {
    const rm = room(2);
    const [a, b] = rm.guests;
    ok(a.st.request({ op: 'patternRemove', patternId: 'P1' }), 'a');
    ok(b.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'g2-n', start: 0, length: 6, pitch: 36 } }), 'b note');
    ok(b.st.request({ op: 'placeSet', placementId: 'L1', changes: { lane: 2, startStep: 16 } }), 'b move');
    rm.take(1);
    rm.take(1);
    rm.take(0);
    rm.same();
    ok(!rm.host.patterns.P1 && !rm.host.placements.L1, 'not deleted');
    ok(a.st.undo(), 'a\'s undo');
    rm.drain();
    rm.same();
    ok(!!rm.host.patterns.P1.parts.B.notes['g2-n'] && rm.host.placements.L1.lane === 2 && rm.host.placements.L1.startStep === 16, 'the restore lost the friend\'s edits');
    ok(b.st.undo() && b.st.undo(), 'b\'s undos');
    rm.drain();
    rm.same();
    return hashSong(rm.host) === hashSong(makeBase());
  });
  r.check('one player deletes an instrument another is editing: the waiting edits are dropped cleanly, songs equal, undo per player still works', () => {
    const rm = room(2);
    const [a, b] = rm.guests;
    ok(a.st.request({ op: 'trackRemove', trackId: 'B' }), 'a');
    ok(b.st.request({ op: 'noteAdd', patternId: 'P2', trackId: 'B', note: { id: b.st.newId(), start: 24, length: 6, pitch: 37 } }), 'b note');
    ok(b.st.request({ op: 'paramSet', trackId: 'B', param: 'kit.drive', value: 0.5 }), 'b knob');
    ok(b.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: b.st.newId(), start: 0, length: 6, pitch: 36 } }), 'b note in another pattern');
    ok(b.st.request({ op: 'trackSet', trackId: 'A', key: 'volume', value: 0.5 }), 'b volume');
    rm.take(0);
    ok(b.st.pendingCount() === 1 && !b.st.song.tracks.B && JSON.stringify(b.st.song.patterns.P2.parts) === '{}' && !('B' in b.st.song.patterns.P1.parts), 'b right after the delete');
    rm.drain();
    rm.same();
    ok(!rm.host.tracks.B && !!rm.host.patterns.P2 && !!rm.host.placements.L2 && rm.host.tracks.A.volume === 0.5, 'the host\'s song');
    ok(b.st.undo() && b.st.song.tracks.A.volume === 0.8 && b.st.undo() === false, 'b\'s undo');
    rm.drain();
    rm.same();
    ok(a.st.undo(), 'a\'s undo');
    rm.drain();
    rm.same();
    return hashSong(rm.host) === hashSong(makeBase()) && Object.keys(rm.host.patterns.P2.parts.B.notes).join() === 'd1';
  });
  r.check('the same, but the host hears the edits before the delete: undoing the delete brings the instrument back with the friend\'s notes in every pattern', () => {
    const rm = room(2);
    const [a, b] = rm.guests;
    ok(a.st.request({ op: 'trackRemove', trackId: 'B' }), 'a');
    ok(b.st.request({ op: 'noteAdd', patternId: 'P2', trackId: 'B', note: { id: 'g2-a', start: 24, length: 6, pitch: 37 } }), 'b note');
    ok(b.st.request({ op: 'paramSet', trackId: 'B', param: 'kit.drive', value: 0.5 }), 'b knob');
    ok(b.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'g2-b', start: 0, length: 6, pitch: 36 } }), 'b note in another pattern');
    rm.take(1);
    rm.take(1);
    rm.take(1);
    rm.take(0);
    rm.same();
    ok(!rm.host.tracks.B && !('B' in rm.host.patterns.P1.parts), 'not deleted');
    ok(a.st.undo(), 'a\'s undo');
    rm.drain();
    rm.same();
    ok(!!rm.host.patterns.P2.parts.B.notes['g2-a'] && !!rm.host.patterns.P1.parts.B.notes['g2-b'] && rm.host.tracks.B.params['kit.drive'] === 0.5, 'the restore lost the friend\'s edits');
    ok(b.st.undo() && b.st.undo() && b.st.undo() && b.st.undo() === false, 'b\'s undos');
    rm.drain();
    rm.same();
    return hashSong(rm.host) === hashSong(makeBase());
  });
  r.check('undo is per player inside one shared pattern: each takes back only their own notes, and a part goes with its last note', () => {
    const rm = room(2);
    const [a, b] = rm.guests;
    ok(a.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'g1-a', start: 96, length: 6, pitch: 67 } }), 'a 1');
    ok(b.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'g2-a', start: 0, length: 6, pitch: 36 } }), 'b 1');
    ok(a.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'g1-b', start: 120, length: 6, pitch: 69 } }), 'a 2');
    ok(b.st.request({ op: 'patternSet', patternId: 'P1', key: 'color', value: 6 }), 'b 2');
    rm.drain();
    rm.same();
    ok(a.st.undo(), 'a undo');
    rm.drain();
    ok(!rm.host.patterns.P1.parts.A.notes['g1-b'] && !!rm.host.patterns.P1.parts.A.notes['g1-a'] && !!rm.host.patterns.P1.parts.B.notes['g2-a'] && rm.host.patterns.P1.color === 6, 'a\'s undo took something else');
    ok(b.st.undo() && b.st.undo(), 'b undos');
    rm.drain();
    rm.same();
    ok(rm.host.patterns.P1.color === -1 && !('B' in rm.host.patterns.P1.parts) && !!rm.host.patterns.P1.parts.A.notes['g1-a'], 'after b\'s undos');
    ok(b.st.redo() && a.st.redo(), 'redos');
    rm.drain();
    rm.same();
    return !!rm.host.patterns.P1.parts.B.notes['g2-a'] && !!rm.host.patterns.P1.parts.A.notes['g1-b'] && rm.host.patterns.P1.color === -1;
  });
  r.check('the pattern list edited by three players at once (move, copy, new): one order on every PC, in any order of arrival', () => {
    /** @type {string[]} */
    const orders = [];
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0]]) {
      const rm = room(3);
      const [a, b, c] = rm.guests;
      ok(a.st.request({ op: 'patternMove', patternId: 'P3', index: 0 }), 'a');
      ok(b.st.request({ op: 'patternDup', patternId: 'P1', newId: b.st.newId() }), 'b');
      ok(c.st.request({ op: 'patternAdd', pattern: { id: c.st.newId() }, index: 1 }), 'c');
      for (const i of order) rm.take(i);
      rm.same();
      ok(rm.host.patternOrder.length === 5 && new Set(rm.host.patternOrder).size === 5, 'the list: ' + rm.host.patternOrder.join());
      orders.push(rm.host.patternOrder.join());
      // Each player takes their own change back, the newest first; the list is the first one again.
      for (const i of order.slice().reverse()) { ok(rm.guests[i].st.undo(), 'undo of ' + rm.guests[i].tag); rm.drain(); }
      rm.same();
      ok(rm.host.patternOrder.join() === 'P1,P2,P3', 'after the undos: ' + rm.host.patternOrder.join());
    }
    // (A copy lands right after its source as the list is when the host applies it.)
    return orders[0] === 'P3,g3-1,P1,g2-1,P2' && orders[1] === 'P3,P1,g2-1,g3-1,P2' && orders[2] === 'P3,P1,g3-1,g2-1,P2' || orders.join(' | ');
  });
  r.check('two players move the same block to different lanes: the last one the host hears wins; a move of a block somebody removed is dropped', () => {
    const rm = room(3);
    const [a, b, c] = rm.guests;
    ok(a.st.request({ op: 'placeSet', placementId: 'L1', changes: { lane: 2 } }), 'a');
    ok(b.st.request({ op: 'placeSet', placementId: 'L1', changes: { lane: 3, startStep: 16 } }), 'b');
    ok(c.st.request({ op: 'placeRemove', placementId: 'L2' }), 'c');
    ok(a.st.request({ op: 'placeSet', placementId: 'L2', changes: { lane: 0 } }), 'a 2');
    ok(rm.take(1) && rm.take(0) && rm.take(2), 'the first three');
    ok(rm.take(0) === false, 'a move of a removed block was taken');
    rm.same();
    return rm.host.placements.L1.lane === 2 && rm.host.placements.L1.startStep === 16 && !rm.host.placements.L2;
  });
  r.check('a pattern and an instrument deleted at the same moment by two players, then both undone: the songs stay equal (what comes back depends on who undoes first)', () => {
    // The pattern is undone first, then the instrument: everything is back.
    const one = room(2);
    ok(one.guests[0].st.request({ op: 'trackRemove', trackId: 'A' }) && one.guests[1].st.request({ op: 'patternRemove', patternId: 'P1' }), 'requests');
    one.drain();
    one.same();
    ok(!one.host.tracks.A && !one.host.patterns.P1, 'not deleted');
    ok(one.guests[1].st.undo(), 'pattern undo');
    one.drain();
    ok(one.guests[0].st.undo(), 'track undo');
    one.drain();
    one.same();
    ok(hashSong(one.host) === hashSong(makeBase()), 'pattern first, then instrument: not the first song again');
    // The instrument is undone first: its notes of the pattern that is still gone have nowhere to go,
    // and the pattern then comes back as it was removed (the instrument had already left it).
    const two = room(2);
    ok(two.guests[0].st.request({ op: 'trackRemove', trackId: 'A' }) && two.guests[1].st.request({ op: 'patternRemove', patternId: 'P1' }), 'requests');
    two.drain();
    ok(two.guests[0].st.undo(), 'track undo');
    two.drain();
    ok(two.guests[1].st.undo(), 'pattern undo');
    two.drain();
    two.same();
    return !!two.host.tracks.A && !!two.host.patterns.P1 && !!two.host.placements.L1 && JSON.stringify(two.host.patterns.P1.parts) === '{}';
  });
  r.check('a guest\'s own edits to a shared pattern wait and are re-applied over a friend\'s edit to the same pattern (the listeners hear every step)', () => {
    const g = guestRig();
    const host = makeBase();
    g.st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'g1-1', start: 0, length: 6, pitch: 36 } });
    g.st.request({ op: 'rowSet', patternId: 'P1', trackId: 'B', pitch: 36, steps: 3 });
    const theirs = { op: 'noteRemove', patternId: 'P1', trackId: 'A', noteId: 'n2' };
    must(host, theirs);
    g.heard.length = 0;
    g.st.applyRemote(theirs, { from: 'g2' });
    ok(g.heard.join() === 'rowSet(rebase),noteRemove(rebase),noteRemove,noteAdd(rebase),rowSet(rebase)', 'steps: ' + g.heard.join());
    for (const s of g.sent) { must(host, s.edit); g.st.applyRemote(s.edit, { from: 'g1', mine: true, lid: s.lid }); }
    return hashSong(g.st.song) === hashSong(host) && hashSong(g.mirror()) === hashSong(host) && g.st.pendingCount() === 0 && !host.patterns.P1.parts.A.notes.n2;
  });
  r.check('targetKey names the instrument: the same row or note of two instruments in one pattern are different targets', () => {
    const rowA = targetKey({ op: 'rowSet', patternId: 'P1', trackId: 'A', pitch: 36, steps: 3 });
    const rowB = targetKey({ op: 'rowSet', patternId: 'P1', trackId: 'B', pitch: 36, steps: 3 });
    const noteA = targetKey({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { vel: 1, start: 2 } });
    const noteB = targetKey({ op: 'noteSet', patternId: 'P1', trackId: 'B', noteId: 'n1', changes: { start: 2, vel: 1 } });
    ok(rowA === 'rowSet|P1|A|36' && rowB === 'rowSet|P1|B|36', 'rows: ' + rowA + ' ' + rowB);
    ok(noteA === 'noteSet|P1|A|n1|start,vel' && noteB === 'noteSet|P1|B|n1|start,vel', 'notes: ' + noteA + ' ' + noteB);
    ok(targetKey({ op: 'patternSet', patternId: 'P1', key: 'color', value: 1 }) === 'patternSet|P1|color', 'patternSet');
    ok(targetKey({ op: 'patternMove', patternId: 'P1', index: 0 }) === null && targetKey({ op: 'patternDup', patternId: 'P1', newId: 'x' }) === null, 'move / dup');
    // So a drag over the same note id of two instruments in one gesture keeps an undo for each.
    const st = createStore({ song: makeBase(), defs });
    st.request({ op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'n1', start: 0, length: 6, pitch: 36 } });
    const h0 = hashSong(st.song);
    st.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { start: 6 } }, { gesture: 'drag' });
    st.request({ op: 'noteSet', patternId: 'P1', trackId: 'B', noteId: 'n1', changes: { start: 6 } }, { gesture: 'drag' });
    st.request({ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { start: 12 } }, { gesture: 'drag' });
    st.request({ op: 'noteSet', patternId: 'P1', trackId: 'B', noteId: 'n1', changes: { start: 12 } }, { gesture: 'drag' });
    st.undo();
    return hashSong(st.song) === h0 && knobKey({ op: 'patternSet', patternId: 'P1', key: 'color', value: 1 }) === null;
  });
  r.check('newId skips ids that live inside any instrument\'s part of a pattern', () => {
    const s = makeBase();
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'g1-30', start: 0, length: 6, pitch: 36 } });
    must(s, { op: 'noteAdd', patternId: 'P3', trackId: 'A', note: { id: 'g1-12', start: 0, length: 6, pitch: 60 } });
    must(s, { op: 'patternAdd', pattern: { id: 'g1-31' } });
    const st = createStore({ song: s, defs, playerTag: 'g1' });
    return st.newId() === 'g1-32';
  });

  r.group = '8e. Stage 2 (item 78): fits and free spots between two players';
  r.check('a fit worked out on apply never cuts a friend\'s note that came in first: my note removed + fit, the host\'s note past the old end arrives meanwhile, both PCs keep it and agree on the length', () => {
    const d = duo();
    d.G.request({ op: 'patternSet', patternId: 'P1', key: 'lengthSteps', value: 64 }); d.flush();
    d.G.request({ op: 'batch', edits: [{ op: 'noteRemove', patternId: 'P1', trackId: 'A', noteId: 'n2' }, { op: 'patternFit', patternId: 'P1' }] });
    ok(d.G.song.patterns.P1.lengthSteps === 16, 'my fit alone: ' + d.G.song.patterns.P1.lengthSteps);
    d.H.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'h-50', start: 1000, length: 24, pitch: 67 } });
    d.flush();
    const p = d.H.song.patterns.P1;
    ok(!!p.parts.A.notes['h-50'] && !p.parts.A.notes.n2 && p.lengthSteps === 48, 'host: note ' + !!p.parts.A.notes['h-50'] + ', length ' + p.lengthSteps);
    return same(d);
  });
  r.check('undo of my fit-with-a-note gives the length back but never cuts a note a friend put past it since', () => {
    const d = duo();
    d.G.request({ op: 'batch', edits: [{ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'g1-40', start: 400, length: 24, pitch: 62 } }, { op: 'patternFit', patternId: 'P1' }] }); d.flush();
    ok(d.G.song.patterns.P1.lengthSteps === 32, 'grown to ' + d.G.song.patterns.P1.lengthSteps);
    d.H.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'h-51', start: 700, length: 24, pitch: 69 } });
    d.G.undo(); d.flush();
    const p = d.G.song.patterns.P1;
    ok(!p.parts.A.notes['g1-40'] && !!p.parts.A.notes['h-51'] && p.lengthSteps === 32, 'after undo: mine ' + !!p.parts.A.notes['g1-40'] + ', friend ' + !!p.parts.A.notes['h-51'] + ', length ' + p.lengthSteps);
    return same(d);
  });
  r.check('two players put a note of the same pitch on the same step at once (ifFree): only one goes in, on both PCs; mine is taken back and refused', () => {
    const d = duo();
    d.G.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'g1-41', start: 96, length: 24, pitch: 70 }, ifFree: { from: 96, to: 120, how: 'starts' } });
    d.H.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'h-52', start: 96, length: 24, pitch: 70 }, ifFree: { from: 96, to: 120, how: 'starts' } });
    d.flush();
    const notes = Object.values(d.G.song.patterns.P1.parts.A.notes).filter((/** @type {any} */ n) => n.pitch === 70 && n.start === 96);
    ok(notes.length === 1 && !!d.G.song.patterns.P1.parts.A.notes['h-52'], 'stacked: ' + notes.length);
    return same(d);
  });
  r.check('two players put a block on the same stretch of a lane at once (ifFree): only the first goes in, on both PCs', () => {
    const d = duo();
    d.G.request({ op: 'placeAdd', placement: { id: 'g1-42', patternId: 'P2', lane: 4, startStep: 200, lengthSteps: 16 }, ifFree: true });
    d.H.request({ op: 'placeAdd', placement: { id: 'h-53', patternId: 'P3', lane: 4, startStep: 208, lengthSteps: 16 }, ifFree: true });
    d.flush();
    ok(!d.G.song.placements['g1-42'] && !!d.G.song.placements['h-53'], 'blocks: mine ' + !!d.G.song.placements['g1-42'] + ', host ' + !!d.G.song.placements['h-53']);
    return same(d);
  });
  r.check('the name of a sound a friend gave since my preset load stays when I undo it (format 12: the name is part of the instrument)', () => {
    const d = duo();
    d.G.request({ op: 'patchLoad', trackId: 'A', params: { 'osc1.level': 0.3 }, mods: [], lfos: [], preset: { id: 'pad-2', name: 'Glass pad' } }); d.flush();
    d.H.request({ op: 'trackSet', trackId: 'A', key: 'preset', value: { id: '', name: 'Random' } });
    d.G.undo(); d.flush();
    const t = d.G.song.tracks.A;
    ok(t.preset.name === 'Random', 'name ' + t.preset.name);
    return same(d);
  });

  r.group = '8i. Item 96: blocks on a part of a step (song format 20)';
  r.check('placeFields splits ticks into whole steps and a part (0..23); placeStart, placeEnd, placeLength and placeOffset read them back; a block without parts reads its whole steps exactly', () => {
    const f = placeFields({ start: 24 * 5 + 8, length: 24 * 2 + 16, offset: 4 });
    const pl = /** @type {any} */ (Object.assign({ id: 'x', patternId: 'P1', lane: 0 }, f));
    const whole = /** @type {any} */ ({ id: 'y', patternId: 'P1', lane: 0, startStep: 7, lengthSteps: 3, offsetSteps: 2 });
    return JSON.stringify(f) === '{"startStep":5,"startFine":8,"lengthSteps":2,"lengthFine":16,"offsetSteps":0,"offsetFine":4}' &&
      Math.abs(placeStart(pl) - (5 + 1 / 3)) < 1e-12 && Math.abs(placeLength(pl) - (2 + 2 / 3)) < 1e-12 && placeEnd(pl) === 8 && Math.abs(placeOffset(pl) - 1 / 6) < 1e-12 &&
      placeStartTicks(pl) === 128 && placeEndTicks(pl) === 192 &&
      placeStart(whole) === 7 && placeEnd(whole) === 10 && placeLength(whole) === 3 && placeOffset(whole) === 2 || JSON.stringify(f);
  });
  r.check('placeAdd keeps the parts of a step (whole ticks 0..23) and leaves out the ones that are 0; a part that is not a number is refused, one out of range is kept inside 0..23 (as every whole-number field)', () => {
    const s = makeBase();
    must(s, { op: OP.placeAdd, placement: { id: 'F1', patternId: 'P1', lane: 2, startStep: 3, startFine: 8, lengthSteps: 4, lengthFine: 0, offsetSteps: 1, offsetFine: 12 } });
    const p = /** @type {any} */ (s.placements.F1);
    const bad = ['3', null, true].every((v) => applyEdit(clone(s), { op: OP.placeAdd, placement: { id: 'F2', patternId: 'P1', lane: 3, startStep: 0, startFine: v } }, defs) === null);
    const big = clone(s);
    must(big, { op: OP.placeAdd, placement: { id: 'F2', patternId: 'P1', lane: 3, startStep: 0, startFine: 30, offsetFine: -2 } });
    ok(big.placements.F2.startFine === 23 && !('offsetFine' in big.placements.F2), 'kept inside: ' + JSON.stringify(big.placements.F2));
    const end = applyEdit(clone(s), { op: OP.placeAdd, placement: { id: 'F3', patternId: 'P1', lane: 3, startStep: MAX_SONG_STEPS, startFine: 1 } }, defs) === null;
    return p.startFine === 8 && !('lengthFine' in p) && p.offsetFine === 12 && bad && end || JSON.stringify(p);
  });
  r.check('placeSet sets a part of a step and undoes it exactly (a part that was left out comes back left out); 0 leaves it out of the block', () => {
    const s = makeBase();
    const before = hashSong(s);
    const undo = must(s, { op: OP.placeSet, placementId: 'L1', changes: { startStep: 2, startFine: 16, lengthFine: 4 } });
    const p = /** @type {any} */ (s.placements.L1);
    ok(p.startStep === 2 && p.startFine === 16 && p.lengthFine === 4, 'set: ' + JSON.stringify(p));
    ok(JSON.stringify(/** @type {any} */ (undo).changes) === '{"startStep":0,"startFine":0,"lengthFine":0}', 'undo: ' + JSON.stringify(undo));
    must(s, undo);
    ok(hashSong(s) === before && !('startFine' in s.placements.L1), 'undo left a change');
    must(s, { op: OP.placeSet, placementId: 'L1', changes: { offsetFine: 5 } });
    must(s, { op: OP.placeSet, placementId: 'L1', changes: { offsetFine: 0 } });
    ok(hashSong(s) === before, 'offsetFine 0 not left out');
    return applyEdit(clone(s), { op: OP.placeSet, placementId: 'L1', changes: { lengthFine: 'x' } }, defs) === null || 'a part that is not a number went in';
  });
  r.check('ifFree counts in ticks: a block may start on the tick another ends on, not one tick before', () => {
    const s = makeBase();
    // L1: lane 0, steps 0..32. A block on lane 0 ending on a part of a step, then one right after it.
    must(s, { op: OP.placeAdd, placement: { id: 'F1', patternId: 'P1', lane: 2, startStep: 10, lengthSteps: 2, lengthFine: 8 }, ifFree: true });
    const early = applyEdit(clone(s), { op: OP.placeAdd, placement: { id: 'F2', patternId: 'P1', lane: 2, startStep: 12, startFine: 7, lengthSteps: 1 }, ifFree: true }, defs);
    const before = applyEdit(clone(s), { op: OP.placeAdd, placement: { id: 'F2', patternId: 'P1', lane: 2, startStep: 9, startFine: 20, lengthSteps: 1 }, ifFree: true }, defs);
    must(s, { op: OP.placeAdd, placement: { id: 'F2', patternId: 'P1', lane: 2, startStep: 12, startFine: 8, lengthSteps: 1 }, ifFree: true });
    must(s, { op: OP.placeAdd, placement: { id: 'F3', patternId: 'P1', lane: 2, startStep: 8, startFine: 20, lengthSteps: 1, lengthFine: 4 }, ifFree: true });
    return early === null && before === null || 'an overlap by a part of a step went in';
  });
  r.check('a pattern made longer: a block on a part of a step that is as long as the pattern follows it; one with a part in its length or offset does not', () => {
    const s = makeBase();
    must(s, { op: OP.placeRemove, placementId: 'L1' });
    must(s, { op: OP.placeAdd, placement: { id: 'F1', patternId: 'P1', lane: 2, startStep: 0, startFine: 12, lengthSteps: 16 } });
    must(s, { op: OP.placeAdd, placement: { id: 'F2', patternId: 'P1', lane: 3, startStep: 0, lengthSteps: 16, lengthFine: 6 } });
    must(s, { op: OP.batch, edits: [{ op: OP.patternSet, patternId: 'P1', key: 'fixedSteps', value: 32 }, { op: OP.patternFit, patternId: 'P1' }] });
    const a = /** @type {any} */ (s.placements.F1);
    const b = /** @type {any} */ (s.placements.F2);
    return a.lengthSteps === 32 && a.startFine === 12 && b.lengthSteps === 16 && b.lengthFine === 6 || JSON.stringify({ a, b });
  });
  r.check('top plays first with parts of a step: a block of the same pattern on a higher lane quiets the lower one exactly where it lies, to the tick', () => {
    const s = makeBase();
    // L1: P1 on lane 0, 0..32. A block of P1 on lane 3 from 4 + 1/3 to 6 + 2/3 steps: the lower one (lane 3) is quiet there.
    must(s, { op: OP.placeAdd, placement: { id: 'F1', patternId: 'P1', lane: 3, startStep: 0, lengthSteps: 32 } });
    must(s, { op: OP.placeSet, placementId: 'L1', changes: { startStep: 4, startFine: 8, lengthSteps: 2, lengthFine: 8 } });
    const all = /** @type {any[]} */ (Object.values(s.placements));
    const q = placementQuiet(/** @type {any} */ (s.placements.F1), all);
    /** @type {number[]} */
    const out = [];
    const n = placementSpans(/** @type {any} */ (s.placements.F1), all, all.length, out, []);
    const near = (/** @type {number} */ x, /** @type {number} */ y) => Math.abs(x - y) < 1e-9;
    return q.length === 1 && near(q[0][0], 4 + 1 / 3) && near(q[0][1], 6 + 2 / 3) &&
      n === 2 && out[0] === 0 && near(out[1], 4 + 1 / 3) && near(out[2], 6 + 2 / 3) && out[3] === 32 || JSON.stringify({ q, out });
  });
  r.check('placementPatternStep counts from a block\'s start and offset on a part of a step', () => {
    const pl = /** @type {any} */ ({ id: 'x', patternId: 'P1', lane: 0, startStep: 2, startFine: 12, lengthSteps: 8, offsetSteps: 1, offsetFine: 6 });
    return Math.abs(placementPatternStep(pl, 16, 3) - (3 - 2.5 + 1.25)) < 1e-12 || String(placementPatternStep(pl, 16, 3));
  });

  r.group = '8h. Item 100: duplicate and paste never put a note exactly on top of another';
  /**
   * The noteAdds a paste of `notes` into P1 / A sends (appRoll.js paste): the stacked ones left out
   * by notStacked, each with ifFree on its own start.
   * @param {any} song
   * @param {{pitch: number, start: number}[]} notes
   * @param {string} tag
   * @returns {any[]}
   */
  const pasteEdits = (song, notes, tag) => notStacked(song.patterns.P1.parts.A ? song.patterns.P1.parts.A.notes : null, notes)
    .map((n, i) => ({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: tag + i, start: n.start, length: 24, pitch: n.pitch, vel: 0.5 }, ifFree: { from: n.start, to: n.start + 1, how: 'starts' } }));
  /** @param {any} song @returns {number} notes that share pitch and start with another */
  const stacked = (song) => {
    const seen = new Set();
    let n = 0;
    for (const p of Object.values(song.patterns)) for (const part of Object.values(/** @type {any} */ (p).parts)) for (const x of Object.values(/** @type {any} */ (part).notes)) {
      const k = /** @type {any} */ (p).id + '|' + /** @type {any} */ (x).pitch + '|' + /** @type {any} */ (x).start;
      if (seen.has(k)) n++; else seen.add(k);
    }
    return n;
  };
  r.check('notStacked leaves out a new note on the same pitch and start as a note there, and the second of two new ones on one spot; same pitch elsewhere and another pitch on the spot stay', () => {
    const there = { a: { pitch: 60, start: 0 }, b: { pitch: 64, start: 48 } };
    const got = notStacked(there, [{ pitch: 60, start: 0 }, { pitch: 60, start: 1 }, { pitch: 62, start: 0 }, { pitch: 64, start: 48 }, { pitch: 67, start: 96 }, { pitch: 67, start: 96 }]);
    const none = notStacked(null, [{ pitch: 60, start: 0 }, { pitch: 60, start: 0 }]);
    return JSON.stringify(got) === '[{"pitch":60,"start":1},{"pitch":62,"start":0},{"pitch":67,"start":96}]' && none.length === 1 || JSON.stringify(got) + ' / ' + none.length;
  });
  r.check('a paste whose notes land on notes already there (the duplicate tool on the same spot): only the free ones go in, one undo step takes them away, nothing stacked', () => {
    const s = makeBase();
    const before = hashSong(s);
    // n1 (60 at 0) and n2 (64 at 48) are there: copies of both on their own places, plus one new note.
    const edits = pasteEdits(s, [{ pitch: 60, start: 0 }, { pitch: 64, start: 48 }, { pitch: 67, start: 0 }], 'p');
    ok(edits.length === 1 && edits[0].note.pitch === 67, 'sent ' + edits.length);
    const undo = must(s, { op: 'batch', edits });
    ok(stacked(s) === 0 && !!s.patterns.P1.parts.A.notes.p0, 'stacked ' + stacked(s));
    must(s, undo);
    return hashSong(s) === before || 'undo left a change';
  });
  r.check('a paste sent without leaving out the stacked notes is refused whole when applied (ifFree on every add): no note is doubled', () => {
    const s = makeBase();
    const before = hashSong(s);
    const raw = [{ pitch: 60, start: 0 }, { pitch: 71, start: 24 }].map((n, i) => ({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'q' + i, start: n.start, length: 24, pitch: n.pitch }, ifFree: { from: n.start, to: n.start + 1, how: 'starts' } }));
    ok(applyEdit(s, { op: 'batch', edits: raw }, defs) === null, 'the batch went in');
    return hashSong(s) === before && stacked(s) === 0 || 'changed';
  });
  r.check('the same paste twice on one spot: the second puts nothing in (the screens say the notes are already there)', () => {
    const s = makeBase();
    const notes = [{ pitch: 72, start: 192 }, { pitch: 74, start: 216 }];
    must(s, { op: 'batch', edits: pasteEdits(s, notes, 'x') });
    const again = pasteEdits(s, notes, 'y');
    return again.length === 0 && stacked(s) === 0 || 'sent again ' + again.length;
  });
  r.check('online: my paste and a friend\'s note on one of its spots at the same moment: only one note there on both PCs (mine refused whole and taken back)', () => {
    const d = duo();
    d.G.request({ op: 'batch', edits: pasteEdits(d.G.song, [{ pitch: 70, start: 120 }, { pitch: 72, start: 144 }], 'g1-p') });
    d.H.request({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'h-60', start: 120, length: 24, pitch: 70 }, ifFree: { from: 120, to: 144, how: 'covers' } });
    d.flush();
    ok(stacked(d.G.song) === 0 && stacked(d.H.song) === 0, 'stacked ' + stacked(d.G.song) + '/' + stacked(d.H.song));
    ok(!!d.G.song.patterns.P1.parts.A.notes['h-60'] && !d.G.song.patterns.P1.parts.A.notes['g1-p1'], 'notes ' + Object.keys(d.G.song.patterns.P1.parts.A.notes).join());
    return same(d);
  });

  r.group = '8f. Item 93: a note added past the end and dragged on in one gesture; undo and redo are exact';
  {
    // What the app sends for a drag step (appPatterns.js send): the note edits, then a fit.
    const fit = { op: 'patternFit', patternId: 'P1' };
    const add = (/** @type {number} */ start) => ({ op: 'batch', edits: [{ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'g1-90', start, length: 24, pitch: 62 } }, fit] });
    const mv = (/** @type {number} */ start) => ({ op: 'batch', edits: [{ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'g1-90', changes: { start, pitch: 62 } }, fit] });
    const rs = (/** @type {number} */ length) => ({ op: 'batch', edits: [{ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'g1-90', changes: { length } }, fit] });
    const pitchOnly = { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'g1-90', changes: { pitch: 65 } };
    /**
     * A song with P1 one bar long, its block LA as long (lane 5), and with `next` a block of P3 8
     * steps behind it on that lane (LA can only grow up to it).
     * @param {boolean} next
     * @returns {any}
     */
    const lanes = (next) => {
      const s = makeBase();
      must(s, { op: OP.placeAdd, placement: { id: 'LA', patternId: 'P1', lane: 5, startStep: 0, lengthSteps: 16 } });
      if (next) must(s, { op: OP.placeAdd, placement: { id: 'LB', patternId: 'P3', lane: 5, startStep: 24, lengthSteps: 8 } });
      return s;
    };
    /** @type {Array<[string, number, any[]]>} name, the length after, the drag steps */
    const cases = [
      ['added in bar 2, dragged on into bar 3', 48, [add(400), mv(450), mv(800)]],
      ['added in bar 2, its end dragged into bar 3', 48, [add(400), rs(48), rs(500)]],
      ['added in bar 1, dragged into bar 2', 32, [add(200), mv(400), mv(450)]],
      ['added in bar 2, dragged back into bar 1 (the fit shrinks it again)', 16, [add(400), mv(200)]],
      ['added in bar 1, its end dragged past bar 3', 48, [add(300), rs(200), rs(800)]],
      ['added in bar 2, dragged into bar 3, then its end into bar 4', 64, [add(400), mv(800), rs(400)]],
      ['added in bar 2, its pitch alone changed (no fit), then dragged into bar 3', 48, [add(400), pitchOnly, mv(800)]],
    ];
    for (const next of [false, true]) {
      for (const [name, want, steps] of cases) {
        r.check(name + (next ? ', with a block 8 steps behind its block' : '') + ': one undo gives back the song before (hash), redo the song after', () => {
          const st = createStore({ song: lanes(next), defs, playerTag: 'g1' });
          const before = hashSong(st.song);
          for (const e of steps) ok(st.request(clone(e), { gesture: 'g93' }), 'refused ' + JSON.stringify(e));
          ok(st.song.patterns.P1.lengthSteps === want, 'length ' + st.song.patterns.P1.lengthSteps);
          const after = hashSong(st.song);
          ok(st.undo(), 'undo did nothing');
          ok(st.song.patterns.P1.lengthSteps === 16 && hashSong(st.song) === before, 'after undo: length ' + st.song.patterns.P1.lengthSteps + ', LA ' + st.song.placements.LA.lengthSteps);
          ok(st.redo(), 'redo did nothing');
          ok(hashSong(st.song) === after, 'after redo: length ' + st.song.patterns.P1.lengthSteps + ', LA ' + st.song.placements.LA.lengthSteps);
          ok(st.undo() && hashSong(st.song) === before, 'second undo not exact');
          return true;
        });
      }
    }
    r.check('a block stopped short by the next block on its lane gets its length back with the fit\'s undo (one edit, no gesture)', () => {
      const st = createStore({ song: lanes(true), defs, playerTag: 'g1' });
      const before = hashSong(st.song);
      const was = clone(st.song);
      ok(st.request(add(400)), 'refused');
      ok(st.song.patterns.P1.lengthSteps === 32 && st.song.placements.LA.lengthSteps === 24 && st.song.placements.LB.lengthSteps === 8, 'LA ' + st.song.placements.LA.lengthSteps);
      st.undo();
      ok(st.song.placements.LA.lengthSteps === 16, 'LA ' + st.song.placements.LA.lengthSteps);
      return hashSong(st.song) === before || 'hash differs: ' + diff(was, st.song, 'song');
    });
    r.check('a friend sees the same: my gesture, its undo and its redo reach the host, both songs are the same as mine at every step', () => {
      const d = duo();
      must(d.G.song, { op: OP.placeAdd, placement: { id: 'LA', patternId: 'P1', lane: 5, startStep: 0, lengthSteps: 16 } });
      must(d.H.song, { op: OP.placeAdd, placement: { id: 'LA', patternId: 'P1', lane: 5, startStep: 0, lengthSteps: 16 } });
      must(d.G.song, { op: OP.placeAdd, placement: { id: 'LB', patternId: 'P3', lane: 5, startStep: 24, lengthSteps: 8 } });
      must(d.H.song, { op: OP.placeAdd, placement: { id: 'LB', patternId: 'P3', lane: 5, startStep: 24, lengthSteps: 8 } });
      const before = hashSong(d.H.song);
      for (const e of [add(400), mv(450), mv(800), rs(200)]) d.G.request(clone(e), { gesture: 'g93' });
      d.flush();
      const after = hashSong(d.H.song);
      ok(hashSong(d.G.song) === after && d.H.song.patterns.P1.lengthSteps === 48, 'after the gesture: ' + d.H.song.patterns.P1.lengthSteps);
      d.G.undo(); d.flush();
      ok(hashSong(d.H.song) === before && hashSong(d.G.song) === before, 'after undo: host ' + d.H.song.patterns.P1.lengthSteps + ' LA ' + d.H.song.placements.LA.lengthSteps);
      d.G.redo(); d.flush();
      ok(hashSong(d.H.song) === after && hashSong(d.G.song) === after, 'after redo');
      return same(d);
    });
  }

  r.group = '8g. The Fable review of 2026-12-11: pattern fits in undo, redo and batches';
  {
    const fit = { op: 'patternFit', patternId: 'P1' };
    /** A drag step of note n2 (what appPatterns.js send makes): the note moves, then the fit. */
    const mv = (/** @type {number} */ start) => ({ op: 'batch', edits: [{ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n2', changes: { start } }, fit] });
    r.check('finding 1: a note dragged over two bar lines in one gesture, its block stopped short by the next block on its lane only in the second step: one undo gives back the exact song (hash), redo the song after', () => {
      const s = makeBase();
      must(s, { op: OP.placeAdd, placement: { id: 'LA', patternId: 'P1', lane: 5, startStep: 0, lengthSteps: 16 } });
      must(s, { op: OP.placeAdd, placement: { id: 'LB', patternId: 'P3', lane: 5, startStep: 40, lengthSteps: 8 } });
      const st = createStore({ song: s, defs, playerTag: 'g1' });
      const before = hashSong(st.song);
      for (const x of [400, 800]) ok(st.request(mv(x), { gesture: 'f1' }), 'refused ' + x);
      ok(st.song.patterns.P1.lengthSteps === 48 && st.song.placements.LA.lengthSteps === 40, 'after the drag: P1 ' + st.song.patterns.P1.lengthSteps + ', LA ' + st.song.placements.LA.lengthSteps);
      const after = hashSong(st.song);
      ok(st.undo(), 'undo did nothing');
      ok(hashSong(st.song) === before, 'after undo: P1 ' + st.song.patterns.P1.lengthSteps + ', LA ' + st.song.placements.LA.lengthSteps + ' (was 16, 16)');
      ok(st.redo() && hashSong(st.song) === after, 'after redo: P1 ' + st.song.patterns.P1.lengthSteps + ', LA ' + st.song.placements.LA.lengthSteps);
      ok(st.undo() && hashSong(st.song) === before, 'second undo: LA ' + st.song.placements.LA.lengthSteps);
      return true;
    });
    r.check('finding 2: a fit, and a drag step that carries one, are never thin (every step is sent, none merged, none reordered); a drag without one still is', () => {
      ok(thinInfo(fit) === null, 'a fit is thin');
      ok(thinInfo(mv(400)) === null, 'a drag step with a fit is thin');
      return thinInfo({ op: 'batch', edits: [{ op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n2', changes: { start: 400 } }] }) !== null || 'a plain note drag is no longer thin';
    });
    r.check('finding 1: the same drag with a friend (two stores): both songs are the same after the gesture, its undo and its redo', () => {
      const d = duo();
      for (const st of [d.G, d.H]) {
        must(st.song, { op: OP.placeAdd, placement: { id: 'LA', patternId: 'P1', lane: 5, startStep: 0, lengthSteps: 16 } });
        must(st.song, { op: OP.placeAdd, placement: { id: 'LB', patternId: 'P3', lane: 5, startStep: 40, lengthSteps: 8 } });
      }
      const before = hashSong(d.H.song);
      for (const x of [400, 800]) d.G.request(mv(x), { gesture: 'f1' });
      d.flush();
      const after = hashSong(d.H.song);
      ok(hashSong(d.G.song) === after, 'after the gesture');
      d.G.undo(); d.flush();
      ok(hashSong(d.H.song) === before && hashSong(d.G.song) === before, 'after undo: host LA ' + d.H.song.placements.LA.lengthSteps + ', mine ' + d.G.song.placements.LA.lengthSteps);
      d.G.redo(); d.flush();
      ok(hashSong(d.H.song) === after && hashSong(d.G.song) === after, 'after redo');
      return same(d);
    });
    /**
     * A song with one instrument and no pattern at all, and the change the app makes for its first
     * note (appPatterns.js patternFor + send): the pattern, the note, the fit.
     * @returns {{song: any, first: any}}
     */
    const empty = () => {
      const s = createSong(defs);
      must(s, { op: OP.trackAdd, track: createTrack(defs, 'synth', 'A', 'Lead', 1) });
      const first = { op: 'batch', edits: [
        { op: 'patternAdd', pattern: createPattern('g1-1', '', 16) },
        { op: 'noteAdd', patternId: 'g1-1', trackId: 'A', note: { id: 'g1-2', start: 400, length: 24, pitch: 60 } },
        { op: 'patternFit', patternId: 'g1-1' },
      ] };
      return { song: s, first };
    };
    r.check('finding 3: the first note in a song with no pattern: the change\'s own undo applies as one edit and gives back the empty song', () => {
      const { song: s, first } = empty();
      const h0 = hashSong(s);
      const u = applyEdit(s, clone(first), defs);
      ok(u !== null && s.patterns['g1-1'].lengthSteps === 32, 'the change was refused or did not fit');
      const h1 = hashSong(s);
      const r2 = applyEdit(s, clone(u), defs);
      ok(r2 !== null, 'its undo was refused: ' + JSON.stringify(/** @type {any} */ (u).edits.map((/** @type {any} */ x) => x.op)));
      ok(hashSong(s) === h0, 'not the empty song again');
      ok(applyEdit(s, clone(r2), defs) !== null && hashSong(s) === h1, 'the redo of it');
      return true;
    });
    r.check('finding 3: through the store, undo of that first note is whole (nothing "no longer fits") and redo is exact', () => {
      const { song: s, first } = empty();
      const st = createStore({ song: s, defs, playerTag: 'g1' });
      const h0 = hashSong(st.song);
      ok(st.request(clone(first)), 'refused');
      const h1 = hashSong(st.song);
      ok(st.undo() && hashSong(st.song) === h0, 'undo');
      const rep = st.lastReport();
      ok(rep !== null && rep.gone === 0 && rep.friend === 0, 'undo said ' + JSON.stringify(rep));
      ok(st.redo() && hashSong(st.song) === h1, 'redo');
      return true;
    });
    r.check('finding 3: online, a friend\'s edit put under that waiting first note: it is taken back and put on again, not lost', () => {
      const { song: s, first } = empty();
      const st = createStore({ song: s, defs, playerTag: 'g1' });
      st.setOnline(true);
      ok(st.request(clone(first)), 'refused');
      const h1 = hashSong(st.song);
      ok(st.applyRemote({ op: 'songSet', key: 'name', value: 'Friend' }, { from: 'h' }), 'the friend\'s edit');
      ok(st.lostCount() === 0 && st.pendingCount() === 1, 'lost ' + st.lostCount() + ', waiting ' + st.pendingCount());
      ok(st.song.name === 'Friend' && !!st.song.patterns['g1-1'] && st.song.patterns['g1-1'].lengthSteps === 32, 'song');
      ok(st.undo() && st.song.patternOrder.length === 0 && st.song.name === 'Friend', 'undo');
      return h1 !== '';
    });
    r.check('finding 9: a Shift-drag copy let go where it started (copies added, then taken out, in one gesture) leaves no undo step: the next undo takes back the change before it', () => {
      const st = createStore({ song: makeBase(), defs, playerTag: 'g1' });
      const h0 = hashSong(st.song);
      ok(st.request({ op: 'songSet', key: 'name', value: 'Before' }), 'name');
      const h1 = hashSong(st.song);
      ok(st.request({ op: 'batch', edits: [{ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'g1-50', start: 0, length: 24, pitch: 60 } }, fit] }, { gesture: 'copy' }), 'copy');
      ok(st.request({ op: 'batch', edits: [{ op: 'noteRemove', patternId: 'P1', trackId: 'A', noteId: 'g1-50' }, fit] }, { gesture: 'copy' }), 'back');
      ok(hashSong(st.song) === h1, 'the copy did not go');
      const f = /** @type {any} */ (st).forgetStep;
      ok(typeof f === 'function' && f('other') === false && f('copy') === true, 'the step was not taken off');
      ok(st.undo() && hashSong(st.song) === h0, 'the undo after it did not take back the name');
      return !st.canUndo() || 'more undo steps';
    });
    r.check('finding 9: removing a lane of a full playlist (more than MAX_BATCH edits) is one edit that applies (batchOf), and its undo is exact', () => {
      const s = makeBase();
      for (let i = 0; i < MAX_PLACEMENTS - 3; i++) must(s, { op: OP.placeAdd, placement: { id: 'Z' + i, patternId: 'P2', lane: 3, startStep: i * 2, lengthSteps: 2 } });
      const h0 = hashSong(s);
      const list = Object.keys(s.placements).filter((id) => s.placements[id].lane === 3).map((id) => ({ op: 'placeRemove', placementId: id }));
      for (let lane = 0; lane < 4; lane++) list.push({ op: 'laneSet', lane, key: 'name', value: 'Lane ' + lane });
      ok(list.length > 4096, 'only ' + list.length);
      const b = /** @type {any} */ (EDITS).batchOf;
      ok(typeof b === 'function', 'no batchOf');
      const u = applyEdit(s, b(list), defs);
      ok(u !== null && Object.keys(s.placements).length === 3, 'refused or not all removed');
      ok(applyEdit(s, u, defs) !== null && hashSong(s) === h0, 'undo not exact');
      return true;
    });
  }

  // ---- 9. cleanSong (opening songs from files, the browser, a host)
  r.group = '9. cleanSong';
  /**
   * A rich song: the base plus links, a drawn LFO, an effect switched off, drum notes, a muted track.
   * @returns {Object}
   */
  const rich = () => {
    const s = makeBase();
    must(s, { op: 'fxSet', trackId: 'A', fxId: 'f2', key: 'link', value: 'B' });
    must(s, { op: 'mixFxSet', fxId: 'mf1', key: 'link', value: '1' });
    must(s, { op: 'trackSet', trackId: 'A', key: 'mixer', value: 1 });
    must(s, { op: 'mixFxPut', mixer: 1, slot: 2, effect: Object.assign(createSlotEffect(defs, 'gate', 'g1'), { mix: 0.3, link: '4' }) });
    must(s, { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'on', value: false });
    must(s, { op: 'lfoSet', trackId: 'A', index: 1, shape: { points: [{ x: 0, y: 1, curve: 0.5 }, { x: 0.3, y: 0.2, curve: -1 }, { x: 1, y: 0.7, curve: 0 }] } });
    must(s, { op: 'noteAdd', patternId: 'P2', trackId: 'B', note: { id: 'd2', start: 24, length: 6, pitch: 37, vel: 0.5 } });
    must(s, { op: 'trackSet', trackId: 'B', key: 'mute', value: true });
    must(s, { op: 'paramSet', trackId: 'B', param: 'snare.tune', value: -12 });
    must(s, { op: 'songSet', key: 'name', value: 'Rich' });
    must(s, { op: 'songSet', key: 'swing', value: 0.3 });
    return s;
  };
  /**
   * Clean a damaged copy of the rich song.
   * @param {(raw: any) => void} damage
   * @returns {any}
   */
  const cleanAfter = (damage) => {
    const raw = clone(rich());
    damage(raw);
    const out = cleanSong(raw, defs);
    ok(out !== null, 'refused');
    ok(hashSong(cleanSong(clone(out), defs)) === hashSong(out), 'the cleaned song is not stable');
    return out;
  };
  r.check('a rich valid song comes through with the same hash (and is a new object)', () => {
    const s = rich();
    const out = cleanSong(s, defs);
    return out !== null && out !== s && hashSong(out) === hashSong(s) && out.tracks.A !== s.tracks.A;
  });
  r.check('the replay song comes through with the same hash', () => {
    ok(recorded !== null, 'no recording');
    const s = createSong(defs);
    for (const e of recorded.edits) applyEdit(s, clone(e), defs);
    return hashSong(cleanSong(clone(s), defs)) === hashSong(s);
  });
  r.check('cleanSong does not change what it is given', () => {
    const raw = clone(rich());
    raw.tracks.A.params.bogus = 3;
    const before = JSON.stringify(raw);
    cleanSong(raw, defs);
    return JSON.stringify(raw) === before;
  });
  r.check('unknown params dropped, missing ones defaulted, wrong types defaulted, out of range clamped', () => {
    const s = cleanAfter((raw) => {
      delete raw.tracks.A.params['osc1.level'];
      raw.tracks.A.params.bogus = 5;
      raw.tracks.A.params['filter1.cutoff'] = 1e9;
      raw.tracks.A.params['amp.attack'] = 'slow';
    });
    const p = s.tracks.A.params;
    return p['osc1.level'] === 0.8 && !('bogus' in p) && p['filter1.cutoff'] === 20000 && p['amp.attack'] === 5 &&
      s.tracks.B.params['snare.tune'] === -12 || JSON.stringify(p);
  });
  r.check('a part of a missing instrument is left out; the pattern itself and its blocks stay', () => {
    const s = cleanAfter((raw) => {
      raw.patterns.P1.parts.ZZ = { notes: { z: { id: 'z', start: 0, length: 6, pitch: 60 } }, rowSteps: {} };
      raw.patterns.PX = { id: 'PX', name: 'x', color: 2, lengthSteps: 16, parts: { ZZ: { notes: { z: { id: 'z', start: 0, length: 6, pitch: 60 } } } } };
      raw.patternOrder.push('PX');
      raw.placements.LX = { id: 'LX', patternId: 'PX', lane: 2, startStep: 0, lengthSteps: 16 };
    });
    return !('ZZ' in s.patterns.P1.parts) && Object.keys(s.patterns.P1.parts.A.notes).length === 2 && !!s.patterns.PX && JSON.stringify(s.patterns.PX.parts) === '{}' &&
      s.patterns.PX.color === 2 && s.placements.LX.patternId === 'PX' && s.patternOrder.join() === 'P1,P2,P3,PX';
  });
  r.check('placements: of a missing pattern left out; a bad lane goes to lane 0, a lane past the end is clamped', () => {
    const s = cleanAfter((raw) => {
      raw.placements.LX = { id: 'LX', patternId: 'nope', lane: 0, startStep: 0, lengthSteps: 16 };
      raw.placements.L1.lane = 'top';
      raw.placements.L2.lane = 99;
      raw.placements.L3.lane = -2;
      raw.placements.L4 = { id: 'L4', patternId: 'P1', startStep: 8 };
      raw.placements.L5 = { id: 'L5', patternId: 'P2', lane: 1.6, startStep: 8 };
      raw.placements.L6 = { id: 'L6', patternId: 'P2', lane: null, startStep: 8 };
      raw.placements.L7 = { id: 'L7', patternId: 'P2', lane: NaN, startStep: 8 };
    });
    const p = s.placements;
    return !p.LX && p.L1.lane === 0 && p.L2.lane === 3 && p.L3.lane === 0 && p.L4.lane === 0 && p.L4.lengthSteps === 16 && p.L5.lane === 2 && p.L6.lane === 0 && p.L7.lane === 0 ||
      JSON.stringify(Object.keys(p).map((id) => id + ':' + p[id].lane));
  });
  r.check('patternOrder: unknown and repeated ids ignored, a pattern the order forgot still comes in (at the end)', () => {
    const s = cleanAfter((raw) => { raw.patternOrder = ['P3', 'ghost', 'P3', 7, 'P1']; });
    ok(s.patternOrder.join() === 'P3,P1,P2', 'order: ' + s.patternOrder.join());
    ok(!!s.patterns.P2.parts.B.notes.d1 && !!s.placements.L2, 'the forgotten pattern lost its notes or its block');
    for (const junk of [undefined, null, 5, 'P1', { 0: 'P2' }]) {
      const t = cleanAfter((raw) => { if (junk === undefined) delete raw.patternOrder; else raw.patternOrder = junk; });
      ok(t.patternOrder.join() === 'P1,P2,P3' && Object.keys(t.placements).length === 3, 'a song without a usable patternOrder: ' + t.patternOrder.join());
    }
    return true;
  });
  r.check('a pattern with a bad name, colour or length gets the default or is clamped; its key is its id', () => {
    const s = cleanAfter((raw) => {
      raw.patterns.P1.name = 5;
      raw.patterns.P1.color = 99;
      raw.patterns.P1.lengthSteps = 'long';
      raw.patterns.P2.id = 'other';
      raw.patterns.P2.color = 'red';
      raw.patterns.P2.name = 'n'.repeat(100);
      raw.patterns.P3.color = -9;
      raw.patterns.P3.lengthSteps = 1e9;
    });
    const p = s.patterns;
    return p.P1.name === '' && p.P1.color === 11 && p.P1.lengthSteps === 16 && Object.keys(p.P1.parts.A.notes).length === 2 &&
      p.P2.id === 'P2' && !p.other && p.P2.color === -1 && p.P2.name.length === 64 && p.P3.color === -1 && p.P3.lengthSteps === MAX_PATTERN_STEPS ||
      JSON.stringify([p.P1.name, p.P1.color, p.P1.lengthSteps, p.P2.id, p.P2.color, p.P3.color, p.P3.lengthSteps]);
  });
  r.check('parts: junk instead of parts gives an empty pattern, a part that is not an object or holds nothing is left out, the blocks stay', () => {
    const s = cleanAfter((raw) => {
      raw.patterns.P1.parts = 5;
      raw.patterns.P2.parts.B = 'beat';
      raw.patterns.P2.parts.A = { notes: {}, rowSteps: {} };
      raw.patterns.P3.parts = { A: { notes: [1, 2], rowSteps: null }, B: null };
    });
    return JSON.stringify(s.patterns.P1.parts) === '{}' && JSON.stringify(s.patterns.P2.parts) === '{}' && JSON.stringify(s.patterns.P3.parts) === '{}' &&
      Object.keys(s.placements).length === 3 && s.patternOrder.join() === 'P1,P2,P3';
  });
  r.check('a pattern that is not an object is left out with its blocks; patterns that are not an object at all give a song with no patterns', () => {
    const s = cleanAfter((raw) => { raw.patterns.P1 = 'One'; raw.patterns.P3 = null; });
    ok(s.patternOrder.join() === 'P2' && Object.keys(s.placements).join() === 'L2', 'one bad pattern: ' + s.patternOrder.join() + ' / ' + Object.keys(s.placements).join());
    for (const junk of [undefined, null, 7, [], 'patterns']) {
      const t = cleanAfter((raw) => { if (junk === undefined) delete raw.patterns; else raw.patterns = junk; });
      ok(t.patternOrder.length === 0 && JSON.stringify(t.patterns) === '{}' && JSON.stringify(t.placements) === '{}' && t.trackOrder.join() === 'A,B', 'junk patterns: ' + JSON.stringify(junk));
    }
    return true;
  });
  r.check('leftovers of the old format inside a format 4 song are ignored: track.slots, a pattern\'s own trackId and notes, a block\'s trackId', () => {
    const s = cleanAfter((raw) => {
      raw.tracks.A.slots = ['P1', '', 'P3'];
      raw.patterns.P3.trackId = 'A';
      raw.patterns.P3.notes = { old: { id: 'old', start: 0, length: 6, pitch: 60, vel: 1 } };
      raw.patterns.P3.rowSteps = { 60: 4 };
      raw.placements.L1.trackId = 'B';
    });
    return !('slots' in s.tracks.A) && !('trackId' in s.patterns.P3) && !('notes' in s.patterns.P3) && !('rowSteps' in s.patterns.P3) &&
      JSON.stringify(s.patterns.P3.parts) === '{}' && !('trackId' in s.placements.L1) && hashSong(s) === hashSong(rich());
  });
  r.check('a sidechain link to a missing track becomes ""; good links stay', () => {
    const s = cleanAfter((raw) => { raw.tracks.A.effects[0].link = 'ZZ'; });
    return s.tracks.A.effects[0].link === '' && s.tracks.A.effects[1].link === 'B' && s.mixer[0].slots[0].link === '1' && s.mixer[1].slots[2].link === '4';
  });
  r.check('mixer: bad settings get their defaults, a bad slot is left empty (the others keep their places), a bad link becomes ""', () => {
    const s = cleanAfter((raw) => {
      raw.mixer[2] = { name: 9, color: 'red', volume: 9, pan: 'left', mute: 1, solo: true, slots: [{ id: 'k1', type: 'warp', on: true, params: {} }, null, { id: 'k2', type: 'delay', on: true, mix: 7, params: { time: 'x', mix: 0.2 }, link: '2' }, 'junk'] };
      raw.mixer[0].solo = true;
      raw.mixer[3].slots[1] = { id: 'g1', type: 'delay', on: true, params: {} };
      raw.mixer[4] = 'gone';
    });
    const m2 = s.mixer[2];
    ok(m2.name === '' && m2.color === -1 && m2.volume === 1.5 && m2.pan === 0 && m2.mute === false && m2.solo === true, 'mixer 2: ' + JSON.stringify(m2).slice(0, 120));
    ok(m2.slots[0] === null && m2.slots[1] === null && m2.slots[2].id === 'k2' && m2.slots[2].mix === 1 && m2.slots[2].params.time === 375 && m2.slots[2].params.mix === 0.2 && m2.slots[2].link === '' && m2.slots[3] === null, 'slots: ' + JSON.stringify(m2.slots));
    ok(s.mixer[0].solo === false && s.mixer[0].slots[0].id === 'mf1', 'the master');
    // The same id twice: the first one in mixer order stays.
    ok(s.mixer[1].slots[2].id === 'g1' && s.mixer[3].slots[1] === null, 'an id twice');
    return JSON.stringify(s.mixer[4]) === JSON.stringify(createSong(defs).mixer[4]) && s.mixer.length === 5;
  });
  r.check('mixer: no mixer at all, or a short one, gives the defaults; an instrument on a mixer track that is not there goes on the master', () => {
    const a = cleanAfter((raw) => { delete raw.mixer; raw.tracks.A.mixer = 7; raw.tracks.B.mixer = 'two'; });
    ok(JSON.stringify(a.mixer) === JSON.stringify(createSong(defs).mixer) && a.tracks.A.mixer === 0 && a.tracks.B.mixer === 0, 'no mixer');
    const b = cleanAfter((raw) => { raw.mixer = raw.mixer.slice(0, 2); raw.tracks.B.mixer = 4; });
    return b.mixer.length === 5 && b.tracks.A.mixer === 1 && b.tracks.B.mixer === 4 && b.mixer[1].slots[2].id === 'g1' && b.mixer[3].volume === 1;
  });
  r.check('notes: bad values clamped, a note with a broken start left out, key wins over a wrong id', () => {
    const s = cleanAfter((raw) => {
      raw.patterns.P1.parts.A.notes.n1.pitch = 400;
      raw.patterns.P1.parts.A.notes.n2.start = 'soon';
      raw.patterns.P1.parts.A.notes.k9 = { id: 'other', start: 0, length: 6, pitch: 60, vel: 1 };
      raw.patterns.P2.parts.B.notes.d1.pitch = 90;
    });
    const n = s.patterns.P1.parts.A.notes;
    return n.n1.pitch === 127 && !n.n2 && n.k9 && n.k9.id === 'k9' && s.patterns.P2.parts.B.notes.d1.pitch === 37 || JSON.stringify(n);
  });
  r.check('mods: one with an unknown source is left out, the rest kept', () => {
    const s = cleanAfter((raw) => { raw.tracks.A.mods.push({ id: 'm9', source: 'moon', target: 'osc1.level', amount: 1 }, { id: 'm8', source: 'env2', target: 'osc1.level', amount: 9 }); });
    return s.tracks.A.mods.map((m) => m.id + ':' + m.amount).join() === 'm1:0.5,m8:1' || JSON.stringify(s.tracks.A.mods);
  });
  r.check('a broken drawn curve falls back to the straight line; a missing one is filled in (format 13)', () => {
    const bad = cleanAfter((raw) => { raw.tracks.A.curves = [{ points: [{ x: 0.5, y: 0.3 }] }]; });
    const gone = cleanAfter((raw) => { delete raw.tracks.A.curves; });
    const kept = cleanAfter((raw) => { raw.tracks.A.curves = [{ points: [{ x: 0, y: 0.9, curve: 0.25 }, { x: 1, y: 0.1, curve: 0 }] }]; });
    const straight = JSON.stringify({ points: [{ x: 0, y: 0, curve: 0 }, { x: 1, y: 1, curve: 0 }] });
    return JSON.stringify(bad.tracks.A.curves[0]) === straight && JSON.stringify(gone.tracks.A.curves[0]) === straight && gone.tracks.A.curves.length === 1 &&
      kept.tracks.A.curves[0].points[0].y === 0.9 && kept.tracks.A.curves[0].points[0].curve === 0.25 || JSON.stringify([bad.tracks.A.curves, gone.tracks.A.curves, kept.tracks.A.curves]);
  });
  r.check('a broken LFO shape falls back to the default; missing LFOs are filled in', () => {
    const s = cleanAfter((raw) => { raw.tracks.A.lfos = [{ points: [{ x: 0.5, y: 0 }] }]; });
    return s.tracks.A.lfos.length === 2 && s.tracks.A.lfos[0].points.length === 3 && s.tracks.A.lfos[1].points[1].y === 1;
  });
  r.check('an effect of an unknown type is left out, the others kept', () => {
    const s = cleanAfter((raw) => { raw.tracks.A.effects.splice(1, 0, { id: 'fz', type: 'warp-drive', on: true, params: {} }); });
    return s.tracks.A.effects.map((f) => f.id).join() === 'f1,f2' && s.tracks.A.effects[0].on === false;
  });
  r.check('limits hold: extra tracks, extra patterns and extra notes (per instrument in a pattern) are left out', () => {
    const s = cleanAfter((raw) => {
      for (const id of ['T3', 'T4', 'T5']) { raw.tracks[id] = createTrack(defs, 'synth', id, id, 0); raw.trackOrder.push(id); }
      for (let i = 0; i < 9; i++) raw.patterns.P1.parts.A.notes['x' + i] = { id: 'x' + i, start: i, length: 6, pitch: 60, vel: 1 };
      raw.patterns.P1.parts.B = { notes: {}, rowSteps: {} };
      for (let i = 0; i < 9; i++) raw.patterns.P1.parts.B.notes['y' + i] = { id: 'y' + i, start: i, length: 6, pitch: 36, vel: 1 };
      for (let i = 0; i < 9; i++) { raw.patterns['Q' + i] = { id: 'Q' + i, name: '', color: -1, lengthSteps: 16, parts: {} }; raw.patternOrder.push('Q' + i); }
      raw.placements.LQ = { id: 'LQ', patternId: 'Q8', lane: 0, startStep: 0 };
    });
    return s.trackOrder.length === 4 && s.trackOrder.join() === 'A,B,T3,T4' && Object.keys(s.patterns.P1.parts.A.notes).length === 6 && Object.keys(s.patterns.P1.parts.B.notes).length === 6 &&
      s.patternOrder.join() === 'P1,P2,P3,Q0,Q1,Q2,Q3,Q4' && Object.keys(s.patterns).length === 8 && !s.placements.LQ || s.patternOrder.join();
  });
  r.check('track order: unknown and repeated ids ignored, a forgotten track added at the end', () => {
    const s = cleanAfter((raw) => { raw.trackOrder = ['B', 'ghost', 'B', 7]; });
    return s.trackOrder.join() === 'B,A' || s.trackOrder.join();
  });
  r.check('a track of an unknown kind is left out with its part of every pattern; the patterns and their blocks stay', () => {
    const s = cleanAfter((raw) => { raw.tracks.A.kind = 'theremin'; });
    return !s.tracks.A && !!s.patterns.P1 && JSON.stringify(s.patterns.P1.parts) === '{}' && !!s.patterns.P3 && !!s.placements.L1 && !!s.placements.L3 &&
      !!s.tracks.B && !!s.patterns.P2.parts.B.notes.d2 && s.mixer[0].slots[0].link === '1' && s.mixer[1].slots[2].id === 'g1' && s.patternOrder.join() === 'P1,P2,P3';
  });
  r.check('song settings of the wrong type get defaults; strange keys are ignored', () => {
    const s = cleanAfter((raw) => { raw.bpm = '140'; raw.name = 5; raw.extra = { evil: true }; raw.tracks.A.secret = 1; });
    return s.bpm === 120 && s.name === 'New song' && !('extra' in s) && !('secret' in s.tracks.A) && s.swing === 0.3;
  });
  r.check('cleanSong and the sampler: a sound this play-test does not know leaves the sampler without one; a bad pad sound is left out, the good ones stay; a sound on a synth is dropped', () => {
    const s = makeBase();
    must(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'C', 'Smp', 4) });
    must(s, { op: 'padSound', trackId: 'B', pad: 'kick', sound: { kind: 'builtin', id: 'tone' } });
    const raw = clone(s);
    raw.tracks.C.sound = { kind: 'builtin', id: 'from-a-newer-play-test' };
    raw.tracks.B.padSounds.snare = { kind: 'file', id: 'f' };
    raw.tracks.A.sound = { kind: 'builtin', id: 'tone' };
    raw.tracks.A.padSounds = { kick: { kind: 'builtin', id: 'tone' } };
    const out = cleanSong(raw, defs);
    ok(out !== null, 'refused');
    const good = cleanSong(clone(s), defs);
    return out.tracks.C.sound === null && JSON.stringify(out.tracks.B.padSounds) === '{"kick":{"kind":"builtin","id":"tone"}}' && out.tracks.A.sound === null &&
      JSON.stringify(out.tracks.A.padSounds) === '{}' && good !== null && good.tracks.C.sound.id === 'tone' || JSON.stringify([out.tracks.C.sound, out.tracks.B.padSounds]);
  });
  r.check('formats: cleanSong alone refuses a song of format 1, 2, 3, 4, 5 or 6 (or with no format), and songRefusal says "old" (the open paths convert it: group 13)', () => {
    const raw = clone(rich());
    for (const format of [1, 2, 3, 4, 5, 6]) {
      const old = Object.assign(clone(raw), { format });
      ok(cleanSong(old, defs) === null, 'format ' + format + ' was opened');
      ok(songRefusal(old) === 'old' && songFormatOf(old) === format, 'format ' + format + ': songRefusal says "' + songRefusal(old) + '"');
    }
    // No format at all means format 1.
    const noFormat = clone(raw);
    delete noFormat.format;
    ok(songFormatOf(noFormat) === 1 && songRefusal(noFormat) === 'old' && cleanSong(noFormat, defs) === null, 'a song without a format');
    ok(songRefusal({ format: 3 }) === 'old' && songRefusal({ format: 5 }) === 'old' && songRefusal({}) === 'old', 'only the format is looked at');
    return songRefusal(raw) === '' && cleanSong(raw, defs) !== null;
  });
  r.check('formats: a newer song says "newer", junk says "broken"; both are refused', () => {
    const raw = clone(rich());
    const newer = Object.assign(clone(raw), { format: FORMAT + 1 });
    ok(cleanSong(newer, defs) === null && songRefusal(newer) === 'newer' && songFormatOf(newer) === FORMAT + 1, 'newer: ' + songRefusal(newer));
    ok(songRefusal(Object.assign(clone(raw), { format: 999 })) === 'newer', 'far newer');
    for (const format of [0, -1, '4', '1', 4.5, NaN, null, true, [4], {}]) {
      const bad = Object.assign(clone(raw), { format });
      ok(cleanSong(bad, defs) === null && songRefusal(bad) === 'broken', 'format ' + JSON.stringify(format) + ' gave "' + songRefusal(bad) + '"');
    }
    for (const junk of [null, undefined, 5, 'song', [], [{ format: 4 }], true]) {
      ok(cleanSong(junk, defs) === null && songRefusal(junk) === 'broken', 'junk ' + JSON.stringify(junk) + ' gave "' + songRefusal(junk) + '"');
    }
    return typeof REFUSAL_TEXT[songRefusal(newer)] === 'string' && REFUSAL_TEXT[songRefusal(null)] === REFUSAL_TEXT.broken;
  });
  r.check('cleanSong itself never converts: UPGRADES is empty, and a real format 3 song (slots, a pattern per track) is refused by it whole, never half opened (song/convert.js does the converting, group 13)', () => {
    const format3 = { format: 3, name: 'Old', bpm: 120, swing: 0, trackOrder: ['a'],
      tracks: { a: { id: 'a', name: 'A', kind: 'synth', color: 0, volume: 0.8, pan: 0, mute: false, solo: false, swing: 1, params: {}, mods: [], lfos: [], padNames: {}, effects: [], slots: ['p'] } },
      patterns: { p: { id: 'p', trackId: 'a', name: 'P', lengthSteps: 16, notes: { n: { id: 'n', start: 0, length: 6, pitch: 60, vel: 1, chance: 1, repeat: 1 } }, rowSteps: {} } },
      placements: { l: { id: 'l', patternId: 'p', trackId: 'a', startStep: 0, lengthSteps: 16, offsetSteps: 0, name: '', color: -1 } }, markers: {}, master: { volume: 1, effects: [] } };
    const before = JSON.stringify(format3);
    ok(cleanSong(format3, defs) === null && songRefusal(format3) === 'old', 'the format 3 song was opened');
    ok(JSON.stringify(format3) === before, 'the refused song was changed');
    return Object.keys(UPGRADES).length === 0 && OLDEST_FORMAT === FORMAT;
  });
  r.check('garbage never throws (and never gives a song that is not shaped like one)', () => {
    const tricky = { format: FORMAT };
    Object.defineProperty(tricky, 'tracks', { get() { throw new Error('boom'); }, enumerable: true });
    const trickyFormat = {};
    Object.defineProperty(trickyFormat, 'format', { get() { throw new Error('boom'); }, enumerable: true });
    let deep = {};
    for (let i = 0; i < 2000; i++) deep = { format: FORMAT, tracks: deep, trackOrder: [] };
    const junk = [null, undefined, 5, 'song', [], {}, { format: FORMAT }, { format: FORMAT, tracks: 5, trackOrder: [] }, { format: FORMAT, tracks: {}, trackOrder: 'A' }, tricky, trickyFormat, deep,
      { format: FORMAT, tracks: {}, trackOrder: [], patternOrder: 'x', patterns: { p: 5, q: { parts: 5 }, r: { parts: { nope: {} } } }, placements: { l: { patternId: 'q', startStep: 3 }, m: 5 }, markers: 9, master: null, mixer: 'x' },
      { format: FORMAT, tracks: { A: null, B: 7, C: [], D: { kind: 'synth', params: null, mods: 'x', lfos: 5, effects: {}, slots: 'P' } },
        trackOrder: ['A', 'D'], patterns: [], placements: null, master: 3, mixer: [null, 5, { slots: 'x', volume: 'loud' }, { slots: [5, null, { type: 'delay' }] }] }];
    for (const j of junk) {
      const out = cleanSong(j, defs);
      if (out !== null && (!Array.isArray(out.trackOrder) || !Array.isArray(out.patternOrder) || out.format !== FORMAT)) return 'bad output for ' + String(j);
    }
    ok(songRefusal(trickyFormat) === 'broken' && cleanSong(trickyFormat, defs) === null, 'a format that throws');
    const noTracks = cleanSong(junk[junk.length - 2], defs);
    ok(noTracks !== null && noTracks.patternOrder.join() === 'q,r' && JSON.stringify(noTracks.patterns.r.parts) === '{}' && noTracks.placements.l.lane === 0, 'the song with junk patterns: ' + JSON.stringify(noTracks));
    const last = cleanSong(junk[junk.length - 1], defs);
    return last !== null && last.trackOrder.join() === 'D' && last.patternOrder.length === 0 && cleanSong(tricky, defs) === null && cleanSong({ format: FORMAT }, defs) === null;
  });
  r.check('a huge crafted song (100k tracks, 300k notes, 200k placements, 100k effects) is cut to the limits quickly', () => {
    const raw = clone(rich());
    for (let i = 0; i < 100000; i++) raw.tracks['x' + i] = { kind: 'synth' };
    raw.trackOrder = Object.keys(raw.tracks).concat(Object.keys(raw.tracks));
    for (let i = 0; i < 300000; i++) raw.patterns.P1.parts.A.notes['k' + i] = { start: i % 300, length: 6, pitch: 60 };
    for (let i = 0; i < 200000; i++) raw.placements['q' + i] = { patternId: 'P1', startStep: i % 1000, lengthSteps: 4 };
    for (let i = 0; i < 100000; i++) raw.tracks.B.effects.push({ id: 'e' + i, type: 'delay', on: true, params: {} });
    for (let i = 0; i < 100000; i++) raw.mixer[1].slots.push({ id: 'w' + i, type: 'delay', on: true, params: {} });
    for (let i = 0; i < 100000; i++) raw.mixer.push({ name: 'm' + i, slots: [] });
    const t0 = performance.now();
    const s = cleanSong(raw, defs);
    const ms = performance.now() - t0;
    ok(s !== null, 'refused');
    ok(s.trackOrder.length === defs.limits.maxTracks && Object.keys(s.patterns.P1.parts.A.notes).length === defs.limits.maxNotesPerPattern, 'limits');
    ok(s.tracks.B.effects.length === defs.limits.maxEffects, 'effects ' + s.tracks.B.effects.length);
    ok(s.mixer.length === defs.limits.mixerTracks + 1 && s.mixer[1].slots.length === defs.limits.mixerSlots && s.mixer[1].slots[2].id === 'g1' && s.mixer[1].slots[3] === null, 'mixer ' + s.mixer.length);
    return ms < 3000 || 'took ' + Math.round(ms) + ' ms';
  });
  r.check('a huge crafted song (100k patterns, parts for 50k missing instruments, 100k blocks on wild lanes) is cut to the limits quickly', () => {
    const raw = clone(rich());
    for (let i = 0; i < 100000; i++) raw.patterns['x' + i] = { lengthSteps: 4, parts: {} };
    raw.patternOrder = Object.keys(raw.patterns).concat(Object.keys(raw.patterns));
    for (let i = 0; i < 50000; i++) raw.patterns.P1.parts['ghost' + i] = { notes: { n: { start: 0, length: 6, pitch: 60 } } };
    for (let i = 0; i < 100000; i++) raw.placements['q' + i] = { patternId: 'x' + (i % 7), lane: i * 1e6, startStep: i % 1000 };
    const t0 = performance.now();
    const s = cleanSong(raw, defs);
    const ms = performance.now() - t0;
    ok(s !== null, 'refused');
    ok(s.patternOrder.length === defs.limits.maxPatterns && Object.keys(s.patterns).length === defs.limits.maxPatterns, 'patterns ' + s.patternOrder.length);
    ok(Object.keys(s.patterns.P1.parts).join() === 'A', 'parts of P1: ' + Object.keys(s.patterns.P1.parts).length);
    ok(Object.keys(s.placements).length === MAX_PLACEMENTS, 'placements ' + Object.keys(s.placements).length);
    ok(Object.keys(s.placements).every((id) => s.placements[id].lane >= 0 && s.placements[id].lane < defs.limits.maxLanes), 'a lane outside the playlist');
    return ms < 3000 || 'took ' + Math.round(ms) + ' ms';
  });
  r.check('cleanSession: a valid session keeps its hash; junk is repaired or refused', () => {
    const s = createSession();
    applySession(s, { op: 'play', mode: 'song', fromStep: 32 });
    applySession(s, { op: 'pick', patternId: 'P1', atStep: 16 });
    applySession(s, { op: 'loopSet', on: true, startStep: 16, endStep: 80 });
    ok(hashValue(cleanSession(clone(s))) === hashValue(s), 'a playing session (song mode) changed');
    const pat = createSession();
    applySession(pat, { op: 'pick', patternId: 'P2', atStep: 48 });
    applySession(pat, { op: 'play', mode: 'pattern', fromStep: 40 });
    ok(hashValue(cleanSession(clone(pat))) === hashValue(pat), 'a playing session (pattern mode) changed');
    const picked = createSession();
    applySession(picked, { op: 'seek', step: 12 });
    applySession(picked, { op: 'pick', patternId: 'P3', atStep: 8 });
    ok(hashValue(cleanSession(clone(picked))) === hashValue(picked), 'a stopped session with a picked pattern changed');
    const stopped = clone(s);
    applySession(stopped, { op: 'stop' });
    ok(hashValue(cleanSession(clone(stopped))) === hashValue(stopped) && stopped.mode === 'song', 'a session stopped in song mode changed');
    const quiet = createSession();
    ok(hashValue(cleanSession(clone(quiet))) === hashValue(quiet), 'new session changed');
    ok(cleanSession(null) === null && cleanSession(5) === null && cleanSession([]) === null, 'junk accepted');
    const fixed = cleanSession({ playing: 'yes', mode: 'jam', fromStep: -5, patternId: 7, patternAt: 3, launched: { A: { patternId: 'P1', atStep: 0 } }, loop: { on: true, startStep: 10, endStep: 2 } });
    ok(fixed !== null && fixed.playing === false && fixed.mode === 'pattern' && fixed.fromStep === 0 && fixed.patternId === '' && fixed.patternAt === 0 && !('launched' in fixed) && fixed.loop.endStep === 11, JSON.stringify(fixed));
    // A pick without a usable step is not taken (no pattern), an old "jam" session that was playing plays on in pattern mode.
    const half = cleanSession({ playing: true, mode: 'jam', fromStep: 4, patternId: 'P1', patternAt: 'soon' });
    ok(half !== null && half.playing === true && half.mode === 'pattern' && half.fromStep === 4 && half.patternId === '', JSON.stringify(half));
    const out = cleanSession(clone(s));
    return out !== null && Object.keys(out).sort().join() === 'by,fromStep,loop,mode,patternAt,patternId,playing' && out.loop !== s.loop;
  });

  // ---- 9b. The full song: every field of every object survives cleanSong
  r.group = '9b. The full song survives clean + validate unchanged';
  /**
   * A value for a param that is not its default.
   * @param {any} def  a ParamDef
   * @returns {number}
   */
  const notDefault = (def) => {
    if (def.kind === 'toggle') return 1 - def.default;
    if (def.kind === 'choice') return def.default === def.max ? def.min : def.default + 1;
    return def.default === def.min ? (def.min + def.max) / 2 : def.min;
  };
  /**
   * @param {any[]} list  ParamDefs
   * @returns {Object<string, number>}
   */
  const paramsNotDefault = (list) => Object.fromEntries(list.map((d) => [d.id, notDefault(d)]));
  /**
   * ONE song that uses every field of every object, each with a value that is not its default
   * (plus an empty pattern and a block with only what is required, so defaults are in it too).
   *   tracks S (synth: two mods with curve, via and way, two drawn LFOs, an effect linked to D)
   *   and D (drums: both pads named, two effects, one linked to S); the master has a linked effect;
   *   patterns PC (only a row length), PA (both instruments: notes with vel, chance, repeat, and
   *   row lengths) and PB (empty); blocks L1 and L3 (PA, on lane 2, on top of each other), L2 (the
   *   empty pattern); two markers.
   * @returns {any}
   */
  const fullSong = () => {
    const s = createSong(defs);
    must(s, { op: 'songSet', key: 'name', value: 'Full' });
    // Players' own sounds (song format 7): one a kit pad plays, one nothing plays.
    must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry });
    must(s, { op: 'soundAdd', id: F2.id, sound: F2.entry });
    must(s, { op: 'songSet', key: 'bpm', value: 133 });
    must(s, { op: 'songSet', key: 'swing', value: 0.4 });
    // Song format 9: the pan law that is not the default of a new song.
    must(s, { op: 'songSet', key: 'panLaw', value: 'old' });
    must(s, { op: 'mixSet', mixer: 0, key: 'volume', value: 0.7 });
    must(s, { op: 'trackAdd', track: { id: 'S', name: 'Syn', kind: 'synth', color: 5, volume: 1.1, pan: -0.3, mute: true, solo: true, swing: 0.6, mixer: 2,
      params: paramsNotDefault(defs.synth.params),
      mods: [
        { id: 'm1', source: 'lfo1', target: 'filter1.cutoff', amount: 0.5, curve: -0.4, via: 'macro1', way: 'two', on: false },
        { id: 'm2', source: 'env2', target: 'osc1.level', amount: -0.7, curve: 0.2, via: 'lfo2', way: 'one', on: false },
      ],
      lfos: [
        { points: [{ x: 0, y: 1, curve: 0.5 }, { x: 0.3, y: 0.2, curve: -1 }, { x: 1, y: 0.7, curve: 0.25 }] },
        { points: [{ x: 0, y: 0.4, curve: -0.5 }, { x: 1, y: 0.9, curve: 1 }] },
      ],
      // Song format 13: the drawn velocity curve, not the straight line it starts as.
      curves: [{ points: [{ x: 0, y: 0.3, curve: 0.5 }, { x: 0.4, y: 0.6, curve: -0.3 }, { x: 1, y: 0.8, curve: 0.2 }] }],
      effects: [{ id: 'sf1', type: 'delay', on: false, params: { time: 250, mix: 0.6, sync: 1 }, link: '' }],
      arp: { mode: 4, time: 3, gate: 0.85, range: 3, repeat: 2, slide: 0.35, chord: 2 }, preset: { id: 'lead-1', name: 'Bright lead' },
      // Song format 19 (item 134): every macro named.
      macroNames: { macro1: 'Wobble', macro2: 'Air' } } });
    must(s, { op: 'trackAdd', index: 0, track: { id: 'D', name: 'Kit', kind: 'drums', color: 9, volume: 0.4, pan: 0.8, mute: true, solo: true, swing: 0.25, mixer: 4, preset: { id: 'kit-1', name: 'Punch' },
      params: paramsNotDefault(defs.drums.params), padNames: { kick: 'Boom', snare: 'Crack' }, padSounds: { snare: { kind: 'builtin', id: 'thud' }, kick: { kind: 'file', id: F1.id } },
      effects: [{ id: 'df1', type: 'delay', on: false, params: { time: 99, mix: 0.1, sync: 1 }, link: 'S' }, { id: 'df2', type: 'delay', on: false, params: { time: 3, mix: 1, sync: 1 }, link: 'S' }] } });
    // The sampler (song format 6): its sound is not the default one.
    must(s, { op: 'trackAdd', track: { id: 'P', name: 'Smp', kind: 'sampler', color: 3, volume: 0.3, pan: 0.1, mute: true, solo: true, swing: 0.5, mixer: 1,
      params: paramsNotDefault(defs.sampler.params), sound: { kind: 'builtin', id: 'thud' }, preset: { id: '', name: 'Init Sampler' },
      effects: [{ id: 'pf1', type: 'delay', on: false, params: { time: 7, mix: 0.7, sync: 1 }, link: 'D' }],
      arp: { mode: 5, time: 0, gate: 0.1, range: 2, repeat: 7, slide: 1, chord: 1 } } });
    must(s, { op: 'fxSet', trackId: 'S', fxId: 'sf1', key: 'link', value: 'D' });
    must(s, { op: 'mixFxPut', mixer: 0, slot: 3, effect: { id: 'mf1', type: 'delay', on: false, mix: 0.35, params: { time: 1000, mix: 0.9, sync: 1 }, link: '4' } });
    // Every mixer track with every setting off its default, and an effect in a slot of each.
    must(s, { op: 'mixSet', mixer: 0, key: 'name', value: 'Main' });
    must(s, { op: 'mixSet', mixer: 0, key: 'color', value: 11 });
    must(s, { op: 'mixSet', mixer: 0, key: 'pan', value: -0.1 });
    must(s, { op: 'mixSet', mixer: 0, key: 'mute', value: true });
    for (let m = 1; m <= 4; m++) {
      must(s, { op: 'mixSet', mixer: m, key: 'name', value: 'Bus ' + m });
      must(s, { op: 'mixSet', mixer: m, key: 'color', value: m });
      must(s, { op: 'mixSet', mixer: m, key: 'volume', value: 0.5 + m * 0.1 });
      must(s, { op: 'mixSet', mixer: m, key: 'pan', value: 0.2 * m - 0.5 });
      must(s, { op: 'mixSet', mixer: m, key: 'mute', value: true });
      must(s, { op: 'mixSet', mixer: m, key: 'solo', value: true });
      must(s, { op: 'mixFxPut', mixer: m, slot: m - 1, effect: { id: 'x' + m, type: 'delay', on: false, mix: 0.15 * m, params: { time: 10 * m, mix: 0.05 * m, sync: 1 }, link: String((m % 4) + 1) } });
    }
    must(s, { op: 'mixFxPut', mixer: 2, slot: 3, effect: { id: 'g2', type: 'gate', on: false, mix: 0.5, params: { amount: 0.1 }, link: '1' } });
    // Mixer routes (song format 8), none of them the default: 1 into 2 and the master, 2 into 3 only,
    // 3 into the master at a lower amount, 4 into nothing (silent).
    must(s, { op: 'mixRouteSet', mixer: 1, to: 2, amount: 0.7 });
    must(s, { op: 'mixRouteSet', mixer: 1, to: 0, amount: 0.4 });
    must(s, { op: 'mixRouteOnly', mixer: 2, to: 3, amount: 0.9 });
    must(s, { op: 'mixRouteSet', mixer: 3, to: 0, amount: 0.5 });
    must(s, { op: 'mixRouteRemove', mixer: 4, to: 0 });
    must(s, { op: 'patternAdd', pattern: { id: 'PA', name: 'Verse', color: 7, lengthSteps: 48, parts: {
      S: { notes: {
        n1: { id: 'n1', start: 30, length: 50, pitch: 61, vel: 0.55, chance: 0.5, repeat: 3, pan: -0.25, release: 2, slide: 80 },
        n2: { id: 'n2', start: 1100, length: 7, pitch: 127, vel: 0.05, chance: 0.01, repeat: 4, pan: 1, release: 0.25, slide: 1000 },
      }, rowSteps: { 61: 5, 70: 12 } },
      D: { notes: { n1: { id: 'n1', start: 7, length: 6, pitch: 37, vel: 0.9, chance: 0.25, repeat: 2, pan: 0.5, release: 3, slide: 12 } }, rowSteps: { 36: 3 } },
    } } });
    must(s, { op: 'patternAdd', pattern: { id: 'PB' } });
    must(s, { op: 'patternAdd', index: 0, pattern: { id: 'PC', name: 'Rows only', color: 0, lengthSteps: 1, parts: { D: { rowSteps: { 37: 1 } } } } });
    must(s, { op: 'placeAdd', placement: { id: 'L1', patternId: 'PA', lane: 2, startStep: 5, lengthSteps: 7, offsetSteps: 3, name: 'Block', color: 4 } });
    must(s, { op: 'placeAdd', placement: { id: 'L2', patternId: 'PB', lane: 3, startStep: 0 } });
    must(s, { op: 'placeAdd', placement: { id: 'L3', patternId: 'PA', lane: 2, startStep: 5, lengthSteps: 100, offsetSteps: 47, name: 'Over', color: 11 } });
    must(s, { op: 'markerAdd', marker: { id: 'M1', step: 48, name: 'Drop' } });
    must(s, { op: 'markerAdd', marker: { id: 'M2', step: 1, name: 'One' } });
    // Automation (song format 10): a clip with every field off its default and two blocks (one
    // trimmed); a clip whose target is gone is kept.
    must(s, { op: 'autoAdd', auto: { id: 'A1', name: 'Cutoff sweep', color: 6, lengthSteps: 24, target: { kind: 'fx', id: 'S', sub: 'sf1', param: 'time' },
      points: { u1: { id: 'u1', tick: 5, value: 0.25, tension: 0.5 }, u2: { id: 'u2', tick: 400, value: 0.9, tension: -0.75 } } } });
    must(s, { op: 'autoAdd', auto: { id: 'A2', name: 'Gone', color: 1, lengthSteps: 3, target: { kind: 'param', id: 'nobody', sub: '', param: 'osc1.level' },
      points: { u3: { id: 'u3', tick: 1, value: 1, tension: 1 } } } });
    must(s, { op: 'placeAdd', placement: { id: 'L4', patternId: 'A1', lane: 1, startStep: 9, lengthSteps: 40, offsetSteps: 5, name: 'Swell', color: 2 } });
    must(s, { op: 'placeAdd', placement: { id: 'L5', patternId: 'A2', lane: 0, startStep: 3, lengthSteps: 2, offsetSteps: 1, name: 'G', color: 8 } });
    // Lane mute (song format 14): two lanes muted, one with a clip's block on it.
    must(s, { op: 'laneSet', lane: 1, key: 'muted', value: true });
    must(s, { op: 'laneSet', lane: 3, key: 'muted', value: true });
    // Song format 15: a muted block, a lane with a name and colour, one with only a colour.
    must(s, { op: 'placeSet', placementId: 'L5', changes: { muted: true } });
    must(s, { op: 'laneSet', lane: 3, key: 'name', value: 'Breaks' });
    must(s, { op: 'laneSet', lane: 3, key: 'color', value: 7 });
    must(s, { op: 'laneSet', lane: 2, key: 'color', value: 0 });
    return s;
  };
  r.check('the full song builds, and every object in it has exactly the fields the song format lists', () => {
    const s = fullSong();
    const keys = (/** @type {any} */ o) => Object.keys(o).join();
    ok(keys(s) === 'format,name,bpm,swing,panLaw,trackOrder,tracks,patternOrder,patterns,placements,markers,mixer,sounds,autos,lanes', 'song: ' + keys(s));
    ok(keys(s.lanes) === '1,2,3' && keys(s.lanes[1]) === 'muted' && s.lanes[1].muted === true && keys(s.lanes[3]) === 'muted,name,color' && keys(s.lanes[2]) === 'color', 'lanes (format 14, 15): ' + JSON.stringify(s.lanes));
    ok(s.placements.L5.muted === true && keys(s.placements.L5) === 'id,patternId,lane,startStep,lengthSteps,offsetSteps,name,color,muted', 'block (format 15): ' + keys(s.placements.L5));
    ok(keys(s.autos.A1) === 'id,name,color,lengthSteps,target,points' && keys(s.autos.A1.target) === 'kind,id,sub,param' && keys(s.autos.A1.points.u1) === 'id,tick,value,tension', 'clip: ' + keys(s.autos.A1));
    ok(keys(s.sounds[F1.id]) === 'name,rate,channels,frames,bytes,hash' && Object.keys(s.sounds).length === 2, 'sound entry: ' + keys(s.sounds[F1.id]));
    ok(keys(s.tracks.D.padSounds.kick) === 'kind,id', 'file sound ref');
    ok(s.mixer.every((mt) => keys(mt) === 'name,color,volume,pan,mute,solo,slots,routes' && mt.slots.length === defs.limits.mixerSlots), 'mixer: ' + keys(s.mixer[0]));
    ok(keys(s.mixer[1].routes[0]) === 'to,amount' && JSON.stringify(s.mixer[1].routes) === '[{"to":0,"amount":0.4},{"to":2,"amount":0.7}]', 'route: ' + JSON.stringify(s.mixer[1].routes));
    ok(keys(s.mixer[0].slots[3]) === 'id,type,on,mix,params,link' && keys(s.mixer[2].slots[3]) === 'id,type,on,mix,params,link', 'slot effect: ' + keys(s.mixer[0].slots[3]));
    const trackKeys = 'id,name,kind,color,volume,pan,mute,solo,swing,mixer,params,mods,lfos,curves,padNames,sound,padSounds,effects,arp,preset';
    ok(keys(s.tracks.S) === trackKeys + ',macroNames' && keys(s.tracks.D) === trackKeys && keys(s.tracks.P) === trackKeys, 'track: ' + keys(s.tracks.S));
    ok(Object.keys(s.tracks.S.macroNames).length === defs.synth.macroCount, 'macro names (format 19): ' + keys(s.tracks.S.macroNames));
    ok(keys(s.tracks.S.arp) === 'mode,time,gate,range,repeat,slide,chord' && keys(s.tracks.D.arp) === keys(s.tracks.S.arp), 'arp: ' + keys(s.tracks.S.arp));
    ok(keys(s.tracks.S.preset) === 'id,name' && keys(s.tracks.D.preset) === 'id,name', 'preset: ' + keys(s.tracks.S.preset));
    ok(keys(s.tracks.P.sound) === 'kind,id' && keys(s.tracks.D.padSounds.snare) === 'kind,id', 'sound ref: ' + keys(s.tracks.P.sound));
    ok(keys(s.tracks.S.mods[0]) === 'id,source,target,amount,curve,via,way,on', 'mod: ' + keys(s.tracks.S.mods[0]));
    ok(keys(s.tracks.S.lfos[0]) === 'points' && keys(s.tracks.S.lfos[0].points[0]) === 'x,y,curve', 'lfo');
    ok(s.tracks.S.curves.length === 1 && keys(s.tracks.S.curves[0]) === 'points' && keys(s.tracks.S.curves[0].points[0]) === 'x,y,curve' &&
      s.tracks.D.curves.length === 0 && s.tracks.P.curves.length === 0, 'curves (format 13)');
    ok(keys(s.tracks.S.effects[0]) === 'id,type,on,params,link' && keys(s.tracks.D.effects[1]) === 'id,type,on,params,link', 'effect: ' + keys(s.tracks.S.effects[0]));
    ok(keys(s.patterns.PA) === 'id,name,color,lengthSteps,fixedSteps,parts' && keys(s.patterns.PB) === keys(s.patterns.PA), 'pattern: ' + keys(s.patterns.PA));
    ok(keys(s.patterns.PA.parts.S) === 'notes,rowSteps', 'part: ' + keys(s.patterns.PA.parts.S));
    ok(keys(s.patterns.PA.parts.S.notes.n1) === 'id,start,length,pitch,vel,chance,repeat,pan,release,slide,semis,mute', 'note: ' + keys(s.patterns.PA.parts.S.notes.n1));
    ok(keys(s.placements.L1) === 'id,patternId,lane,startStep,lengthSteps,offsetSteps,name,color,muted' && keys(s.placements.L2) === keys(s.placements.L1), 'placement: ' + keys(s.placements.L1));
    ok(keys(s.markers.M1) === 'id,step,name', 'marker: ' + keys(s.markers.M1));
    return s.trackOrder.join() === 'D,S,P' && s.patternOrder.join() === 'PC,PA,PB' && Object.keys(s.tracks.S.params).length === defs.synth.params.length &&
      Object.keys(s.tracks.P.params).length === defs.sampler.params.length;
  });
  r.check('the full song really has a value that is not the default in every field', () => {
    const s = fullSong();
    const empty = createSong(defs);
    for (const key of ['name', 'bpm', 'swing', 'panLaw']) ok(s[key] !== empty[key], 'song.' + key + ' is the default');
    for (const id of ['A1', 'A2']) {
      const a = s.autos[id];
      ok(a.name !== '' && a.color !== -1 && a.lengthSteps !== 16 && Object.values(a.points).every((p) => p.tick !== 0 && p.value !== 0 && p.tension !== 0), 'clip ' + id);
    }
    for (let m = 0; m < s.mixer.length; m++) {
      const mt = s.mixer[m];
      const plain = empty.mixer[m];
      for (const key of Object.keys(mt)) {
        if (m === 0 && (key === 'solo' || key === 'routes')) continue; // the master is never soloed and has no routes
        ok(JSON.stringify(mt[key]) !== JSON.stringify(plain[key]), 'mixer ' + m + '.' + key + ' is the default');
      }
      for (const fx of slotEffects(mt)) ok(fx.on === false && fx.mix !== 1 && fx.link !== '' && JSON.stringify(fx.params) !== JSON.stringify(createSlotEffect(defs, fx.type, 'x').params), 'slot effect ' + fx.id);
    }
    for (const id of ['S', 'D', 'P']) {
      const t = s.tracks[id];
      const plain = /** @type {any} */ (createTrack(defs, t.kind, id, t.kind === 'drums' ? 'Drums' : 'Synth', 0));
      for (const key of Object.keys(t)) {
        if (key === 'id' || key === 'kind') continue;
        // Fields another kind of instrument has no use for (always empty there).
        if (t.kind !== 'synth' && (key === 'mods' || key === 'lfos' || key === 'curves')) continue;
        if (t.kind !== 'drums' && (key === 'padNames' || key === 'padSounds')) continue;
        if (t.kind !== 'sampler' && key === 'sound') continue;
        if (t.kind === 'drums' && key === 'arp') continue; // a kit has no arpeggiator (format 11)
        ok(JSON.stringify(t[key]) !== JSON.stringify(plain[key]), 'track ' + id + '.' + key + ' is the default');
      }
      if (t.kind !== 'drums') for (const k of Object.keys(t.arp)) ok(t.arp[k] !== plain.arp[k], 'track ' + id + ' arp ' + k + ' is the default');
      for (const pid of Object.keys(t.params)) ok(t.params[pid] !== plain.params[pid] || plain.params[pid] === undefined, 'track ' + id + ' param ' + pid + ' is the default');
      for (const fx of t.effects) ok(fx.on === false && fx.link !== '' && fx.params.time !== 375 && fx.params.mix !== 0.25 && fx.params.sync === 1, 'effect ' + fx.id);
    }
    for (const m of s.tracks.S.mods) ok(m.amount !== 0 && m.curve !== 0 && m.via !== '' && m.way !== '' && m.on === false, 'mod ' + m.id);
    ok(s.tracks.S.lfos.every((l) => l.points.every((p) => p.curve !== 0)), 'an LFO point with curve 0');
    ok(s.tracks.S.curves.every((l) => l.points.every((p) => p.curve !== 0)), 'a curve point with curve 0');
    ok(Object.keys(s.tracks.D.padNames).length === defs.drums.pads.length, 'a pad without a name');
    const pa = s.patterns.PA;
    ok(pa.name !== '' && pa.color !== -1 && pa.lengthSteps !== 16 && Object.keys(pa.parts).length === 2, 'pattern PA');
    for (const tid of Object.keys(pa.parts)) {
      ok(Object.keys(pa.parts[tid].rowSteps).length > 0, 'part ' + tid + ' has no row length');
      for (const nid of Object.keys(pa.parts[tid].notes)) {
        const n = pa.parts[tid].notes[nid];
        ok(n.start !== 0 && n.vel !== 0.8 && n.chance !== 1 && n.repeat !== 1 && n.pan !== 0 && n.release !== 1 && n.slide !== 0, 'note ' + tid + '/' + nid);
      }
    }
    for (const id of ['L1', 'L3']) {
      const l = s.placements[id];
      ok(l.lane !== 0 && l.startStep !== 0 && l.lengthSteps !== pa.lengthSteps && l.offsetSteps !== 0 && l.name !== '' && l.color !== -1, 'placement ' + id);
    }
    return s.markers.M1.step !== 0 && s.markers.M1.name !== '' && patternIsEmpty(s.patterns.PB) && s.placements.L2.patternId === 'PB';
  });
  r.check('cleanSong gives the full song back unchanged: the same hash, and the same field by field', () => {
    const s = fullSong();
    const out = cleanSong(s, defs);
    ok(out !== null, 'refused');
    ok(hashSong(out) === hashSong(s), 'the hash changed');
    const d = diff(out, s, 'song');
    ok(d === '', 'not the same: ' + d);
    // (Not compared as text: cleanSong stores the tracks and patterns in the order of their lists,
    // which may be another key order than the song had. The lists themselves are compared above.)
    return diff(s, out, 'song') === '' && out.trackOrder.join() === 'D,S,P' && out.patternOrder.join() === 'PC,PA,PB' && out !== s;
  });
  r.check('the full song also survives being written out as JSON text and read back, before and after cleanSong', () => {
    const s = fullSong();
    const read = JSON.parse(JSON.stringify(s));
    ok(diff(read, s, 'song') === '', 'JSON text lost something: ' + diff(read, s, 'song'));
    const out = cleanSong(read, defs);
    ok(out !== null && diff(out, s, 'song') === '', 'after reading back: ' + (out === null ? 'refused' : diff(out, s, 'song')));
    const twice = cleanSong(JSON.parse(JSON.stringify(out)), defs);
    return twice !== null && diff(twice, s, 'song') === '' && hashSong(twice) === hashSong(s);
  });
  r.check('the cleaned full song shares no object with the song it came from', () => {
    const s = fullSong();
    const out = cleanSong(s, defs);
    ok(out !== null, 'refused');
    const before = JSON.stringify(s);
    out.tracks.S.params['osc1.level'] = 0.123;
    out.tracks.S.mods[0].amount = 0;
    out.tracks.S.lfos[0].points[0].y = 0.5;
    out.tracks.D.padNames.kick = 'x';
    out.tracks.D.padSounds.snare.id = 'x';
    out.tracks.P.sound.id = 'x';
    out.tracks.P.params['play.start'] = 0.9;
    out.tracks.D.effects[0].params.time = 5;
    out.mixer[0].slots[3].link = '';
    out.mixer[2].slots[1] = null;
    out.mixer[1].volume = 0;
    out.patterns.PA.parts.S.notes.n1.pitch = 1;
    out.patterns.PA.parts.D.rowSteps['36'] = 9;
    out.placements.L1.lane = 0;
    out.markers.M1.step = 0;
    out.patternOrder.reverse();
    out.trackOrder.reverse();
    return JSON.stringify(s) === before;
  });
  r.check('taking any one field out of any object of the full song never loses the field: cleanSong puts its default in (or leaves the whole thing out when it cannot be made without it)', () => {
    /** Fields without which the thing cannot be made at all: then it is left out as a whole. */
    const required = { track: ['kind'], mod: ['id', 'source', 'target'], point: ['x', 'y'], effect: ['id', 'type'], slot: ['id', 'type'], note: ['start', 'length', 'pitch'], placement: ['patternId', 'startStep'], marker: ['step'] };
    /** @type {{kind: string, at: (song: any) => any}[]} */
    const places = [
      { kind: 'song', at: (x) => x },
      { kind: 'mixer', at: (x) => x.mixer[0] },
      { kind: 'mixer', at: (x) => x.mixer[3] },
      { kind: 'slot', at: (x) => x.mixer[0].slots[3] },
      { kind: 'slot', at: (x) => x.mixer[2].slots[3] },
      { kind: 'track', at: (x) => x.tracks.S },
      { kind: 'track', at: (x) => x.tracks.D },
      { kind: 'track', at: (x) => x.tracks.P },
      { kind: 'mod', at: (x) => x.tracks.S.mods[1] },
      { kind: 'point', at: (x) => x.tracks.S.lfos[1].points[1] },
      { kind: 'effect', at: (x) => x.tracks.D.effects[1] },
      { kind: 'pattern', at: (x) => x.patterns.PA },
      { kind: 'part', at: (x) => x.patterns.PA.parts.S },
      { kind: 'note', at: (x) => x.patterns.PA.parts.S.notes.n2 },
      { kind: 'note', at: (x) => x.patterns.PA.parts.D.notes.n1 },
      { kind: 'placement', at: (x) => x.placements.L3 },
      { kind: 'marker', at: (x) => x.markers.M1 },
    ];
    const full = fullSong();
    let tried = 0;
    for (const place of places) {
      for (const key of Object.keys(place.at(full))) {
        if (place.kind === 'song' && (key === 'format' || key === 'tracks' || key === 'trackOrder')) continue; // without these it is not a song
        const raw = clone(full);
        delete place.at(raw)[key];
        const out = cleanSong(raw, defs);
        ok(out !== null, place.kind + ' without ' + key + ': refused');
        tried += 1;
        /** @type {any} */
        let found;
        try { found = place.at(out); } catch (err) { found = undefined; }
        const needs = /** @type {any} */ (required)[place.kind] || [];
        if (found === undefined || found === null) {
          ok(needs.includes(key) || (place.kind === 'point'), place.kind + ' was lost because ' + key + ' was missing');
          continue;
        }
        // Song format 19: a synth's macro names are left out of it while none has a name.
        if (place.kind === 'track' && key === 'macroNames') { ok(!(key in found), 'track.macroNames came back empty'); continue; }
        ok(key in found, place.kind + '.' + key + ' is missing after cleanSong');
        ok(Object.keys(found).join() === Object.keys(place.at(full)).join(), place.kind + ' without ' + key + ' came back with fields ' + Object.keys(found).join());
        // Everything else in the song is exactly as it was.
        const again = cleanSong(clone(out), defs);
        ok(again !== null && diff(again, out, 'song') === '', place.kind + ' without ' + key + ': the result is not stable');
      }
    }
    return tried > 60 || 'only ' + tried + ' fields tried';
  });
  r.check('every kind of edit applies to the cleaned full song, and undoing them all gives the full song back', () => {
    const s = cleanSong(clone(fullSong()), defs);
    ok(s !== null, 'refused');
    const h0 = hashSong(s);
    const edits = [
      { op: 'songSet', key: 'bpm', value: 90 },
      { op: 'trackSet', trackId: 'S', key: 'mute', value: false },
      { op: 'trackMove', trackId: 'S', index: 0 },
      { op: 'paramSet', trackId: 'S', param: 'filter1.cutoff', value: 999 },
      { op: 'paramSet', trackId: 'D', param: 'kick.tune', value: 3 },
      { op: 'arpSet', trackId: 'S', key: 'mode', value: 0 },
      { op: 'arpSet', trackId: 'P', key: 'gate', value: 0.6 },
      { op: 'modSet', trackId: 'S', modId: 'm2', key: 'way', value: '' },
      { op: 'modRemove', trackId: 'S', modId: 'm1' },
      { op: 'modAdd', trackId: 'S', mod: { id: 'm9', source: 'lfo2', target: 'osc1.level', amount: 0.1 } },
      { op: 'padName', trackId: 'D', pad: 'kick', name: '' },
      { op: 'macroName', trackId: 'S', macro: 'macro2', name: '' },
      { op: 'macroName', trackId: 'S', macro: 'macro1', name: 'Wub' },
      { op: 'padSound', trackId: 'D', pad: 'kick', sound: { kind: 'builtin', id: 'tone' } },
      { op: 'padSound', trackId: 'D', pad: 'snare', sound: null },
      { op: 'soundSet', id: F1.id, key: 'name', value: 'Renamed' },
      { op: 'trackSet', trackId: 'P', key: 'sound', value: { kind: 'file', id: F2.id } },
      { op: 'soundAdd', id: fakeSound(0xc3).id, sound: fakeSound(0xc3).entry },
      { op: 'soundRemove', id: fakeSound(0xc3).id },
      { op: 'trackSet', trackId: 'P', key: 'sound', value: { kind: 'builtin', id: 'tone' } },
      { op: 'paramSet', trackId: 'P', param: 'loop.mode', value: 0 },
      { op: 'patchLoad', trackId: 'P', params: { 'play.start': 0.25 }, sound: null },
      { op: 'lfoSet', trackId: 'S', index: 1, shape: { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } },
      { op: 'curveSet', trackId: 'S', index: 0, shape: { points: [{ x: 0, y: 1 }, { x: 1, y: 0 }] } },
      { op: 'patchLoad', trackId: 'D', params: { 'kick.tune': -5 }, padNames: { snare: 'Snap' } },
      { op: 'fxSet', trackId: 'D', fxId: 'df1', key: 'link', value: '' },
      { op: 'fxMove', trackId: 'D', fxId: 'df2', index: 0 },
      { op: 'fxRemove', trackId: 'S', fxId: 'sf1' },
      { op: 'fxAdd', trackId: 'S', fx: createEffect(defs, 'delay', 'sf9') },
      { op: 'trackSet', trackId: 'S', key: 'mixer', value: 0 },
      { op: 'mixSet', mixer: 3, key: 'solo', value: false },
      { op: 'mixSet', mixer: 0, key: 'volume', value: 1 },
      { op: 'mixFxRemove', mixer: 0, slot: 3, fxId: 'mf1' },
      { op: 'mixFxPut', mixer: 0, slot: 0, effect: createSlotEffect(defs, 'delay', 'mf9') },
      { op: 'mixFxMove', mixer: 2, from: 3, toMixer: 3, to: 2 },
      { op: 'mixFxMove', mixer: 1, from: 0, to: 1, fxId: 'x1' },
      { op: 'mixFxSet', fxId: 'x4', key: 'mix', value: 1 },
      { op: 'mixFxSet', fxId: 'x4', key: 'type', value: 'gate' },
      { op: 'mixFxParam', fxId: 'x3', param: 'time', value: 1 },
      { op: 'mixRouteSet', mixer: 4, to: 1, amount: 0.25 },
      { op: 'mixRouteRemove', mixer: 1, to: 0 },
      { op: 'mixRouteOnly', mixer: 4, to: 0 },
      { op: 'patternSet', patternId: 'PA', key: 'color', value: -1 },
      { op: 'patternFit', patternId: 'PA' },
      { op: 'patternMove', patternId: 'PB', index: 0 },
      { op: 'patternDup', patternId: 'PA', newId: 'PD' },
      { op: 'patternAdd', pattern: { id: 'PE', parts: { S: { notes: notesOf(['a'], 60) } } } },
      { op: 'rowSet', patternId: 'PA', trackId: 'S', pitch: 61, steps: 0 },
      { op: 'rowSet', patternId: 'PB', trackId: 'D', pitch: 36, steps: 2 },
      { op: 'noteAdd', patternId: 'PB', trackId: 'S', note: { id: 'z', start: 0, length: 6, pitch: 60 } },
      { op: 'noteSet', patternId: 'PA', trackId: 'D', noteId: 'n1', changes: { chance: 1 } },
      { op: 'noteRemove', patternId: 'PA', trackId: 'S', noteId: 'n1' },
      { op: 'placeAdd', placement: { id: 'L9', patternId: 'PD', lane: 0, startStep: 0 } },
      { op: 'placeSet', placementId: 'L1', changes: { lane: 0, patternId: 'PB' } },
      { op: 'placeRemove', placementId: 'L3' },
      { op: 'markerSet', markerId: 'M1', changes: { step: 0 } },
      { op: 'markerRemove', markerId: 'M2' },
      { op: 'markerAdd', marker: { id: 'M9', step: 9 } },
      { op: 'laneSet', lane: 1, key: 'muted', value: false },
      { op: 'laneSet', lane: 2, key: 'muted', value: true },
      { op: 'laneSet', lane: 2, key: 'name', value: 'Two' },
      { op: 'laneSet', lane: 3, key: 'color', value: -1 },
      { op: 'placeSet', placementId: 'L5', changes: { muted: false } },
      { op: 'autoPointSet', autoId: 'A1', pointId: 'u1', changes: { value: 0.5 } },
      { op: 'autoPointRemove', autoId: 'A1', pointId: 'u2' },
      { op: 'autoPointAdd', autoId: 'A1', point: { id: 'u9', tick: 30, value: 0.1 } },
      { op: 'autoSet', autoId: 'A1', key: 'color', value: -1 },
      { op: 'autoAdd', auto: { id: 'A9', target: { kind: 'mix', id: '1', sub: '', param: 'pan' } } },
      { op: 'placeAdd', placement: { id: 'L8', patternId: 'A9', lane: 0, startStep: 64 } },
      { op: 'autoRemove', autoId: 'A2' },
      { op: 'batch', edits: [{ op: 'songSet', key: 'swing', value: 0 }, { op: 'trackSet', trackId: 'D', key: 'pan', value: 0 }] },
      { op: 'patternRemove', patternId: 'PA' },
      { op: 'trackRemove', trackId: 'D' },
      { op: 'trackAdd', track: createTrack(defs, 'drums', 'D2', 'Kit 2', 1) },
    ];
    /** @type {Object[]} */
    const undos = [];
    /** @type {Object<string, boolean>} */
    const seen = {};
    /** @param {any} e */
    const mark = (e) => { seen[e.op] = true; if (e.op === 'batch') e.edits.forEach(mark); };
    for (const e of edits) {
      const u = applyEdit(s, clone(e), defs);
      ok(u !== null, 'refused: ' + JSON.stringify(e).slice(0, 90));
      undos.push(u);
      mark(e);
      mark(u);
    }
    const missing = Object.keys(OP).filter((op) => !seen[op]);
    ok(missing.length === 0, 'ops not tried here: ' + missing.join(', '));
    ok(hashSong(cleanSong(clone(s), defs)) === hashSong(s), 'the edited song does not come through cleanSong unchanged');
    for (let i = undos.length - 1; i >= 0; i--) ok(applyEdit(s, clone(undos[i]), defs) !== null, 'undo ' + i + ' refused');
    return hashSong(s) === h0 && diff(s, fullSong(), 'song') === '' || 'not the full song again: ' + diff(s, fullSong(), 'song');
  });
  r.check('the base song, the rich song and the replay song also come through field by field', () => {
    for (const [name, s] of [['base', makeBase()], ['rich', rich()]]) {
      const out = cleanSong(clone(s), defs);
      ok(out !== null && diff(out, s, name) === '', name + ': ' + (out === null ? 'refused' : diff(out, s, name)));
    }
    ok(recorded !== null, 'no recording');
    const replay = openEditList(clone(recorded), defs).song;
    ok(replay !== null, 'the recording did not open');
    const out = cleanSong(clone(replay), defs);
    return out !== null && diff(out, replay, 'replay') === '' || 'replay: ' + (out === null ? 'refused' : diff(out, replay, 'replay'));
  });


  // ---- 9c. Players' own sounds (song format 7)
  r.group = '9c. Players\' own sounds (song format 7)';
  r.check('the song\'s limits hold: at most maxSounds sounds, at most maxSoundsTotalBytes in all, and a batch that goes over rolls back whole', () => {
    const small = buildDefs(Object.assign({}, fixtureRaw, { limits: Object.assign({}, fixtureRaw.limits, { maxSounds: 2, maxSoundsTotalBytes: 30000 }) }));
    const s = createSong(small);
    const a = fakeSound(1, 4000);
    const b = fakeSound(2, 4000);
    const c = fakeSound(3, 4000);
    ok(applyEdit(s, { op: 'soundAdd', id: a.id, sound: a.entry }, small) !== null, 'first');
    ok(applyEdit(s, { op: 'soundAdd', id: b.id, sound: b.entry }, small) !== null, 'second');
    ok(applyEdit(s, { op: 'soundAdd', id: c.id, sound: c.entry }, small) === null, 'a third one went in');
    applyEdit(s, { op: 'soundRemove', id: b.id }, small);
    const big = fakeSound(4, 12000);
    const h = hashSong(s);
    ok(applyEdit(s, { op: 'soundAdd', id: big.id, sound: big.entry }, small) === null && hashSong(s) === h, '8000 + 24000 bytes went over 30000');
    const before = hashSong(s);
    ok(applyEdit(s, { op: 'batch', edits: [{ op: 'soundAdd', id: c.id, sound: c.entry }, { op: 'soundAdd', id: b.id, sound: b.entry }] }, small) === null && hashSong(s) === before, 'the batch did not roll back');
    return soundsTotalBytes(s) === 8000;
  });
  r.check('cleanSoundEntry: exactly the six fields come out, the name cut; a sound of exactly 10 seconds is allowed, one frame more is not', () => {
    const ten = fakeSound(5, 480000, 1, 48000);
    const out = cleanSoundEntry(ten.id, Object.assign({ junk: 1 }, ten.entry, { name: 'n'.repeat(70) }), defs);
    ok(out !== null && Object.keys(out).join() === 'name,rate,channels,frames,bytes,hash' && out.name.length === 64, JSON.stringify(out));
    const over = fakeSound(5, 480001, 1, 48000);
    ok(cleanSoundEntry(over.id, over.entry, defs) === null, '10 s + 1 frame accepted');
    const nameless = Object.assign({}, ten.entry);
    delete nameless.name;
    return cleanSoundEntry(ten.id, nameless, defs).name === '' && cleanSoundEntry('__proto__', ten.entry, defs) === null;
  });
  r.check('soundUsers lists every sampler and kit pad that plays a sound; soundLabel gives a loaded sound\'s name', () => {
    const s = makeBase();
    must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry });
    must(s, { op: 'trackAdd', track: Object.assign(createTrack(defs, 'sampler', 'C', 'S', 0), { sound: { kind: 'file', id: F1.id } }) });
    must(s, { op: 'padSound', trackId: 'B', pad: 'snare', sound: { kind: 'file', id: F1.id } });
    const users = soundUsers(s, F1.id);
    ok(JSON.stringify(users) === '[{"trackId":"B","pad":"snare"},{"trackId":"C","pad":""}]', JSON.stringify(users));
    ok(soundUsers(s, F2.id).length === 0, 'F2');
    ok(soundKey({ kind: 'file', id: F1.id }) === 'file:' + F1.id, 'key');
    return soundLabel(defs, { kind: 'file', id: F1.id }, s) === 'Sound 161' && soundLabel(defs, { kind: 'file', id: F2.id }, s) === F2.id;
  });
  r.check('cleanSong: the table comes through; a bad entry is left out and so are the sampler\'s and pads\' refs to it; refs to a sound not in the table are dropped', () => {
    const s = makeBase();
    must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry });
    must(s, { op: 'soundAdd', id: F2.id, sound: F2.entry });
    must(s, { op: 'trackAdd', track: Object.assign(createTrack(defs, 'sampler', 'C', 'S', 0), { sound: { kind: 'file', id: F2.id } }) });
    must(s, { op: 'padSound', trackId: 'B', pad: 'kick', sound: { kind: 'file', id: F1.id } });
    must(s, { op: 'padSound', trackId: 'B', pad: 'snare', sound: { kind: 'file', id: F2.id } });
    const same = cleanSong(clone(s), defs);
    ok(same !== null && hashSong(same) === hashSong(s), 'a good song changed');
    const raw = clone(s);
    raw.sounds[F2.id].bytes += 2; // the size no longer fits: the entry is dropped
    raw.sounds.junk = 5;
    raw.sounds[fakeSound(9).id] = 'x';
    raw.tracks.B.padSounds.kick = { kind: 'file', id: fakeSound(7).id }; // not in the table
    const out = cleanSong(raw, defs);
    ok(out !== null, 'refused');
    ok(Object.keys(out.sounds).join() === F1.id, 'table: ' + Object.keys(out.sounds).join());
    return out.tracks.C.sound === null && JSON.stringify(out.tracks.B.padSounds) === '{}' || JSON.stringify([out.tracks.C.sound, out.tracks.B.padSounds]);
  });
  r.check('cleanSong keeps to the song\'s limits for sounds: the first maxSounds good ones, and no more bytes than maxSoundsTotalBytes', () => {
    const small = buildDefs(Object.assign({}, fixtureRaw, { limits: Object.assign({}, fixtureRaw.limits, { maxSounds: 3, maxSoundsTotalBytes: 20000 }) }));
    /** @type {any} */
    const raw = clone(createSong(small));
    for (let n = 1; n <= 6; n++) { const f = fakeSound(n, 4000); raw.sounds[f.id] = f.entry; }
    const out = cleanSong(raw, small);
    ok(out !== null, 'refused');
    // 3 sounds of 8000 bytes would be 24000: only two fit the 20000.
    return Object.keys(out.sounds).length === 2 && soundsTotalBytes(out) === 16000 || Object.keys(out.sounds).length + ' / ' + soundsTotalBytes(out);
  });
  r.check('two friends load the same file at once: the second soundAdd is refused (the same id), the song has one sound, and both refs work', () => {
    const host = makeBase();
    must(host, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'C', 'S', 0) });
    ok(applyEdit(host, { op: 'soundAdd', id: F1.id, sound: Object.assign({}, F1.entry, { name: 'From Ann' }) }, defs) !== null, 'first');
    ok(applyEdit(host, { op: 'soundAdd', id: F1.id, sound: Object.assign({}, F1.entry, { name: 'From Bo' }) }, defs) === null, 'second went in');
    ok(applyEdit(host, { op: 'trackSet', trackId: 'C', key: 'sound', value: { kind: 'file', id: F1.id } }, defs) !== null, 'ann uses it');
    ok(applyEdit(host, { op: 'padSound', trackId: 'B', pad: 'kick', sound: { kind: 'file', id: F1.id } }, defs) !== null, 'bo uses it');
    return Object.keys(host.sounds).length === 1 && host.sounds[F1.id].name === 'From Ann';
  });
  r.check('a sound in use cannot be removed; once nothing plays it, it can, and one undo brings it back', () => {
    const s = makeBase();
    must(s, { op: 'soundAdd', id: F1.id, sound: F1.entry });
    must(s, { op: 'padSound', trackId: 'B', pad: 'kick', sound: { kind: 'file', id: F1.id } });
    ok(applyEdit(s, { op: 'soundRemove', id: F1.id }, defs) === null, 'removed while used');
    must(s, { op: 'padSound', trackId: 'B', pad: 'kick', sound: null });
    const back = must(s, { op: 'soundRemove', id: F1.id });
    ok(!(F1.id in s.sounds), 'still there');
    must(s, back);
    return JSON.stringify(s.sounds[F1.id]) === JSON.stringify(F1.entry);
  });

  // ---- 9d. Mixer routes (song format 8)
  r.group = '9d. Mixer routes (song format 8)';
  /**
   * The base song with routes set up by a list of [from, to, amount?]; each numbered track keeps its
   * route into the master unless `only` is given for it.
   * @param {Array<[number, number, number?]>} list
   * @param {number[]} [only]   tracks whose route into the master is taken out
   * @returns {any}
   */
  const routed = (list, only) => {
    const s = makeBase();
    for (const [from, to, amount] of list) must(s, amount === undefined ? { op: 'mixRouteSet', mixer: from, to } : { op: 'mixRouteSet', mixer: from, to, amount });
    for (const m of only || []) must(s, { op: 'mixRouteRemove', mixer: m, to: 0 });
    return s;
  };
  r.check('canRoute / routeRefusal: "may track A be routed into track B?" with a plain reason when not', () => {
    const s = routed([[1, 2], [2, 3]]);
    ok(canRoute(s, 1, 2) && canRoute(s, 1, 3) && canRoute(s, 3, 4) && canRoute(s, 4, 1) && canRoute(s, 2, 0), 'allowed ones');
    ok(routeRefusal(s, 3, 1) === 'loop' && routeRefusal(s, 2, 1) === 'loop' && routeRefusal(s, 3, 2) === 'loop', 'loops: ' + routeRefusal(s, 3, 1));
    ok(routeRefusal(s, 2, 2) === 'self' && routeRefusal(s, 0, 1) === 'master' && routeRefusal(s, 1, 9) === 'missing' && routeRefusal(s, 1, '2') === 'missing' && routeRefusal(s, 1.5, 0) === 'missing', 'other reasons');
    ok(typeof ROUTE_TEXT.loop === 'string' && ROUTE_TEXT.loop.length > 20 && ROUTE_TEXT.self && ROUTE_TEXT.master && ROUTE_TEXT.missing, 'the sentences');
    // The helper and the edit always agree, in every pair.
    for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4; b++) {
      const c = clone(s);
      const took = applyEdit(c, { op: 'mixRouteSet', mixer: a, to: b }, defs) !== null;
      ok(took === canRoute(s, a, b), 'edit and helper disagree on ' + a + ' into ' + b);
    }
    return true;
  });
  r.check('routeReaches, routeFeeders, reachesMaster, mixerRoutes', () => {
    const s = routed([[1, 2], [2, 3, 0.5], [4, 3]], [1, 2]);
    ok(routeReaches(s, 1, 3) && routeReaches(s, 1, 0) && !routeReaches(s, 3, 1) && !routeReaches(s, 1, 1), 'reaches');
    ok(JSON.stringify(routeFeeders(s, 3)) === '[2,4]' && JSON.stringify(routeFeeders(s, 0)) === '[3,4]' && JSON.stringify(routeFeeders(s, 1)) === '[]', 'feeders ' + JSON.stringify(routeFeeders(s, 3)));
    ok(reachesMaster(s, 1) && reachesMaster(s, 0), 'reaches the master');
    must(s, { op: 'mixRouteRemove', mixer: 3, to: 0 });
    ok(!reachesMaster(s, 1) && !reachesMaster(s, 3) && reachesMaster(s, 4), 'a chain that ends in a track with no route reaches nothing');
    return mixerRoutes(s, 0).length === 0 && mixerRoutes(s, 9).length === 0 && mixerRoutes(s, 2) === s.mixer[2].routes;
  });
  r.check('mixerOrder: 1, 2, 3... with only routes into the master; with routes every track comes after the tracks routed into it', () => {
    ok(JSON.stringify(mixerOrder(makeBase())) === '[1,2,3,4]', 'default ' + JSON.stringify(mixerOrder(makeBase())));
    const chain = routed([[1, 2], [2, 3], [3, 4]]);
    ok(JSON.stringify(mixerOrder(chain)) === '[1,2,3,4]', 'chain');
    const back = routed([[4, 3], [3, 2], [2, 1]]);
    ok(JSON.stringify(mixerOrder(back)) === '[4,3,2,1]', 'backwards chain ' + JSON.stringify(mixerOrder(back)));
    const fan = routed([[3, 1], [4, 1], [2, 4]]);
    const o = mixerOrder(fan);
    const at = (/** @type {number} */ k) => o.indexOf(k);
    ok(o.length === 4 && at(3) < at(1) && at(4) < at(1) && at(2) < at(4), 'fan ' + JSON.stringify(o));
    // The real 16 in one long chain, 16 into 15 into ... into 1.
    const big = createSong(buildDefs({}));
    for (let k = 16; k >= 2; k--) applyEdit(big, { op: 'mixRouteOnly', mixer: k, to: k - 1 }, buildDefs({}));
    const bo = mixerOrder(big);
    ok(bo.length === 16 && bo[0] === 16 && bo[15] === 1, 'sixteen: ' + JSON.stringify(bo));
    // Every track once, even in a damaged song with a loop.
    const bad = makeBase();
    bad.mixer[1].routes = [{ to: 2, amount: 1 }];
    bad.mixer[2].routes = [{ to: 1, amount: 1 }];
    return JSON.stringify(mixerOrder(bad).slice().sort()) === '[1,2,3,4]';
  });
  r.check('the most routes: a track into the master and every other numbered track at once (all 16 others on the real mixer)', () => {
    const d = buildDefs({});
    const s = createSong(d);
    for (let k = 2; k <= 16; k++) ok(applyEdit(s, { op: 'mixRouteSet', mixer: 1, to: k, amount: k / 16 }, d) !== null, 'route 1 into ' + k);
    ok(s.mixer[1].routes.length === 16 && s.mixer[1].routes.map((r) => r.to).join() === '0,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16', 'list ' + s.mixer[1].routes.map((r) => r.to).join());
    // Now nothing may come back into 1.
    let refused = 0;
    for (let k = 2; k <= 16; k++) if (applyEdit(s, { op: 'mixRouteSet', mixer: k, to: 1 }, d) === null) refused += 1;
    return refused === 15;
  });
  r.check('solo with only routes into the master is exactly as before routes (soloed heard, others not, master instruments held)', () => {
    const s = makeBase();
    must(s, { op: 'mixSet', mixer: 2, key: 'solo', value: true });
    const p = soloPaths(s);
    ok(p.any && JSON.stringify(p.down) === '[false,false,true,false,false]' && JSON.stringify(p.up) === '[false,false,true,false,false]', JSON.stringify(p));
    ok(routeOpen(p, 2, 0) && !routeOpen(p, 1, 0) && !routeOpen(p, 3, 0), 'routes');
    ok(soloLetsIn(p, 2) && !soloLetsIn(p, 1) && !soloLetsIn(p, 0), 'instruments');
    ok(mixerAudible(s, 2) && !mixerAudible(s, 1) && mixerAudible(s, 0), 'mixerAudible');
    const none = soloPaths(makeBase());
    return !none.any && routeOpen(none, 1, 0) && soloLetsIn(none, 0) && soloLetsIn(none, 3);
  });
  r.check('solo a track others are routed into: you hear what goes into it (1 and 3 into 2, 2 soloed)', () => {
    const s = routed([[1, 2], [3, 2]], [1, 3]);
    must(s, { op: 'mixSet', mixer: 2, key: 'solo', value: true });
    const p = soloPaths(s);
    ok(routeOpen(p, 1, 2) && routeOpen(p, 3, 2) && routeOpen(p, 2, 0), 'the routes into 2 and 2 into the master are open');
    ok(soloLetsIn(p, 1) && soloLetsIn(p, 3) && soloLetsIn(p, 2) && !soloLetsIn(p, 4) && !soloLetsIn(p, 0), 'instruments on 1, 2, 3 heard; on 4 and the master not');
    return mixerAudible(s, 1) && mixerAudible(s, 3) && !mixerAudible(s, 4);
  });
  r.check('solo a track routed through another: that path stays open, the fed track\'s other ways in and out stay shut', () => {
    // 1 into 2 (only), 2 into the master and 3; 4 into 2 too. Solo 1.
    const s = routed([[1, 2], [2, 3], [4, 2]], [1, 4]);
    must(s, { op: 'mixSet', mixer: 1, key: 'solo', value: true });
    const p = soloPaths(s);
    ok(routeOpen(p, 1, 2) && routeOpen(p, 2, 0) && routeOpen(p, 2, 3) && routeOpen(p, 3, 0), 'the path from 1 down to the master (through 2, and 2 into 3)');
    ok(!routeOpen(p, 4, 2), '4 into 2 is shut (4 is not soloed and 2 does not feed a soloed track)');
    ok(soloLetsIn(p, 1) && !soloLetsIn(p, 2) && !soloLetsIn(p, 3) && !soloLetsIn(p, 4), 'only instruments on 1 are heard (not those playing into 2 or 3 directly)');
    return mixerAudible(s, 2) && mixerAudible(s, 3) && !mixerAudible(s, 4);
  });
  r.check('solo one of two tracks that send into a shared one: the other sender is shut, the shared one carries the soloed sound', () => {
    // 1 and 3 into 2 (only); 2 into the master. Solo 3.
    const s = routed([[1, 2], [3, 2]], [1, 3]);
    must(s, { op: 'mixSet', mixer: 3, key: 'solo', value: true });
    const p = soloPaths(s);
    ok(routeOpen(p, 3, 2) && routeOpen(p, 2, 0) && !routeOpen(p, 1, 2), 'routes');
    return soloLetsIn(p, 3) && !soloLetsIn(p, 1) && !soloLetsIn(p, 2);
  });
  r.check('solo a track that sends into the master and another track: both of its ways out stay open', () => {
    const s = routed([[1, 3, 0.5]]);
    must(s, { op: 'mixSet', mixer: 1, key: 'solo', value: true });
    const p = soloPaths(s);
    return routeOpen(p, 1, 0) && routeOpen(p, 1, 3) && routeOpen(p, 3, 0) && !routeOpen(p, 2, 0) && !soloLetsIn(p, 3);
  });
  r.check('two soloed tracks in one chain (1 into 2 into 3; 1 and 3 soloed): everything on the path is open', () => {
    const s = routed([[1, 2], [2, 3]], [1, 2]);
    must(s, { op: 'mixSet', mixer: 1, key: 'solo', value: true });
    must(s, { op: 'mixSet', mixer: 3, key: 'solo', value: true });
    const p = soloPaths(s);
    return routeOpen(p, 1, 2) && routeOpen(p, 2, 3) && routeOpen(p, 3, 0) && soloLetsIn(p, 1) && soloLetsIn(p, 2) && soloLetsIn(p, 3) && !soloLetsIn(p, 4);
  });
  r.check('every edit\'s undo is exact for routes, also with several at once in a batch', () => {
    const s = makeBase();
    const h0 = hashSong(s);
    const undo = applyEdit(s, { op: 'batch', edits: [
      { op: 'mixRouteSet', mixer: 1, to: 2, amount: 0.5 },
      { op: 'mixRouteOnly', mixer: 2, to: 3 },
      { op: 'mixRouteRemove', mixer: 4, to: 0 },
      { op: 'mixRouteSet', mixer: 3, to: 0, amount: 0.1 },
    ] }, defs);
    ok(undo !== null, 'refused');
    ok(applyEdit(s, clone(/** @type {any} */ (undo)), defs) !== null, 'undo refused');
    return hashSong(s) === h0 && diff(s, makeBase(), 'song') === '';
  });
  r.check('the undo of a route removal is skipped when a friend has meanwhile made the way back (it would close a loop)', () => {
    const s = routed([[1, 2]]);
    const undo = must(s, { op: 'mixRouteRemove', mixer: 1, to: 2 });
    must(s, { op: 'mixRouteSet', mixer: 2, to: 1 });
    return applyEdit(s, clone(undo), defs) === null && routeOf(s, 1, 2) === null && routeOf(s, 2, 1) !== null;
  });
  r.check('cleanSong: routes come through, an empty list stays empty (silent), a missing list gets the route into the master', () => {
    const s = routed([[1, 2, 0.3], [2, 4, 0.6]], [2]);
    must(s, { op: 'mixRouteRemove', mixer: 3, to: 0 });
    const out = cleanSong(clone(s), defs);
    ok(out !== null && diff(out, s, 'song') === '', 'kept: ' + (out ? diff(out, s, 'song') : 'refused'));
    const raw = clone(s);
    delete raw.mixer[4].routes;
    raw.mixer[1].routes = 'nonsense';
    const out2 = /** @type {any} */ (cleanSong(raw, defs));
    return JSON.stringify(out2.mixer[4].routes) === '[{"to":0,"amount":1}]' && JSON.stringify(out2.mixer[1].routes) === '[{"to":0,"amount":1}]' &&
      JSON.stringify(out2.mixer[3].routes) === '[]' && JSON.stringify(out2.mixer[2].routes) === '[{"to":4,"amount":0.6}]';
  });
  r.check('cleanSong: a damaged file with a loop, a route into itself, a route to nowhere, the master with routes and a double route loses only those', () => {
    const raw = clone(makeBase());
    raw.mixer[0].routes = [{ to: 1, amount: 1 }];
    raw.mixer[1].routes = [{ to: 2, amount: 0.5 }, { to: 1, amount: 1 }, { to: 9, amount: 1 }, { to: 2, amount: 0.7 }, { to: 0, amount: 'x' }, 7];
    raw.mixer[2].routes = [{ to: 1, amount: 1 }, { to: 0, amount: 2 }];
    raw.mixer[3].routes = [{ amount: 1 }];
    const out = /** @type {any} */ (cleanSong(raw, defs));
    ok(out !== null, 'refused');
    ok(JSON.stringify(out.mixer[0].routes) === '[]', 'master ' + JSON.stringify(out.mixer[0].routes));
    // 1: into 2 (the second one of the pair wins: 0.7); 'x' is not an amount, so the route into the master keeps its default amount (1).
    ok(JSON.stringify(out.mixer[1].routes) === '[{"to":0,"amount":1},{"to":2,"amount":0.7}]', 'track 1 ' + JSON.stringify(out.mixer[1].routes));
    // 2 into 1 would close a loop with 1 into 2 (track 1 came first): left out; the master at 1 (clamped).
    ok(JSON.stringify(out.mixer[2].routes) === '[{"to":0,"amount":1}]', 'track 2 ' + JSON.stringify(out.mixer[2].routes));
    ok(JSON.stringify(out.mixer[3].routes) === '[]', 'track 3 ' + JSON.stringify(out.mixer[3].routes));
    const again = cleanSong(clone(out), defs);
    return again !== null && diff(again, out, 'song') === '';
  });
  r.check('two friends at once: 1 into 2 and 2 into 1 are each fine alone; in the host\'s order the second is refused on every PC', () => {
    // The host and two guests start from the same song. Guest A asks 1 into 2, guest B asks 2 into 1.
    const host = makeBase();
    /** @type {{edit: Object, lid: number}[]} */
    const sentA = [];
    /** @type {{edit: Object, lid: number}[]} */
    const sentB = [];
    const a = createStore({ song: makeBase(), defs, playerTag: 'ga', onLocalEdit: (e, info) => sentA.push({ edit: e, lid: info.lid }) });
    const b = createStore({ song: makeBase(), defs, playerTag: 'gb', onLocalEdit: (e, info) => sentB.push({ edit: e, lid: info.lid }) });
    a.setOnline(true);
    b.setOnline(true);
    ok(a.request({ op: 'mixRouteSet', mixer: 1, to: 2 }) && b.request({ op: 'mixRouteSet', mixer: 2, to: 1 }), 'each is fine on its own PC');
    // The host's order: A's first, then B's.
    const first = sentA[0];
    const second = sentB[0];
    ok(applyEdit(host, clone(first.edit), defs) !== null, 'the host takes the first');
    a.applyRemote(clone(first.edit), { from: 'ga', mine: true, lid: first.lid });
    b.applyRemote(clone(first.edit), { from: 'ga' });
    ok(applyEdit(host, clone(second.edit), defs) === null, 'the host refuses the second (it would close a loop now)');
    b.refuse(second.lid);
    const same = hashSong(host) === hashSong(a.song) && hashSong(host) === hashSong(b.song);
    return same && routeOf(host, 1, 2) !== null && routeOf(host, 2, 1) === null && b.pendingCount() === 0 || 'host ' + JSON.stringify(host.mixer.map((m) => m.routes)) + ' B ' + JSON.stringify(b.song.mixer.map((m) => m.routes));
  });
  r.check('store: a route knob dragged in one gesture is one undo step, and the network may thin it (knobKey)', () => {
    const st = createStore({ song: makeBase(), defs, playerTag: 'p' });
    for (const v of [0.2, 0.4, 0.6]) st.request({ op: 'mixRouteSet', mixer: 1, to: 3, amount: v }, { gesture: 'route' });
    ok(routeOf(st.song, 1, 3) !== null && /** @type {any} */ (routeOf(st.song, 1, 3)).amount === 0.6, 'set');
    st.undo();
    return routeOf(st.song, 1, 3) === null && knobKey({ op: 'mixRouteSet', mixer: 1, to: 3, amount: 1 }) === 'mixRouteSet|1|3' &&
      targetKey({ op: 'mixRouteSet', mixer: 1, to: 3, amount: 1 }) === 'mixRouteSet|1|3' && knobKey({ op: 'mixRouteOnly', mixer: 1, to: 3 }) === null;
  });

  // ---- 10. Sequencer features: swing shares, chance, repeat, row lengths
  r.group = '10. Sequencer features (swing, chance, repeat, row lengths)';
  r.check('chance, repeat and row lengths belong to one instrument inside a shared pattern: setting them for one changes nothing for the other', () => {
    const s = makeBase();
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'n1', start: 0, length: 6, pitch: 36 } });
    must(s, { op: 'noteSet', patternId: 'P1', trackId: 'A', noteId: 'n1', changes: { chance: 0.25, repeat: 3 } });
    must(s, { op: 'rowSet', patternId: 'P1', trackId: 'A', pitch: 60, steps: 5 });
    const b = s.patterns.P1.parts.B;
    ok(b.notes.n1.chance === 1 && b.notes.n1.repeat === 1 && JSON.stringify(b.rowSteps) === '{}', 'B changed with A');
    must(s, { op: 'noteSet', patternId: 'P1', trackId: 'B', noteId: 'n1', changes: { chance: 0.75, repeat: 2 } });
    must(s, { op: 'rowSet', patternId: 'P1', trackId: 'B', pitch: 36, steps: 3 });
    const a = s.patterns.P1.parts.A;
    ok(a.notes.n1.chance === 0.25 && a.notes.n1.repeat === 3 && a.rowSteps['60'] === 5 && !('36' in a.rowSteps), 'A changed with B');
    // Each instrument's row loops at its own length inside the same 16-step pattern.
    return rowLengthSteps(partView(s, 'P1', 'A'), 60) === 5 && rowLengthSteps(partView(s, 'P1', 'B'), 36) === 3 &&
      rowLengthSteps(partView(s, 'P1', 'A'), 36) === 16 && rowLengthSteps(partView(s, 'P1', 'B'), 37) === 16;
  });
  r.check('swing is per instrument inside a shared pattern: the song\'s amount times each track\'s share', () => {
    const s = makeBase();
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'n1', start: 24, length: 6, pitch: 36 } });
    must(s, { op: 'songSet', key: 'swing', value: 0.6 });
    must(s, { op: 'trackSet', trackId: 'B', key: 'swing', value: 0.5 });
    const lateA = swingDelaySteps(s, 'A', defs);
    const lateB = swingDelaySteps(s, 'B', defs);
    return Math.abs(lateA - 0.6 * defs.limits.swingMaxSteps) < 1e-12 && Math.abs(lateB - 0.3 * defs.limits.swingMaxSteps) < 1e-12 &&
      swingPosition(1, lateA) > swingPosition(1, lateB) && swingPosition(1, lateB) > 1;
  });
  r.check('a pattern\'s length is one for every instrument in it; an instrument\'s own row lengths never go past it', () => {
    const s = makeBase();
    must(s, { op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'n1', start: 0, length: 6, pitch: 36 } });
    must(s, { op: 'rowSet', patternId: 'P1', trackId: 'B', pitch: 36, steps: 12 });
    must(s, { op: 'patternSet', patternId: 'P1', key: 'lengthSteps', value: 8 });
    ok(partView(s, 'P1', 'A').lengthSteps === 8 && partView(s, 'P1', 'B').lengthSteps === 8, 'the views do not follow the pattern');
    ok(rowLengthSteps(partView(s, 'P1', 'B'), 36) === 8 && hasRowLength(partView(s, 'P1', 'B'), 36), 'a row longer than the pattern');
    ok(Object.keys(s.patterns.P1.parts.A.notes).length === 2, 'shortening the pattern removed notes (they must stay for when it grows again)');
    must(s, { op: 'patternSet', patternId: 'P1', key: 'lengthSteps', value: 32 });
    return rowLengthSteps(partView(s, 'P1', 'B'), 36) === 12 && patternLengthTicks(s.patterns.P1) === 32 * TICKS_PER_STEP;
  });
  r.check('effectiveSwing = song amount x track share; swingDelaySteps scales it by the data', () => {
    const s = makeBase();
    ok(effectiveSwing(s, 'A') === 0 && swingDelaySteps(s, 'A', defs) === 0, 'default is not 0');
    must(s, { op: 'songSet', key: 'swing', value: 0.8 });
    must(s, { op: 'trackSet', trackId: 'B', key: 'swing', value: 0.5 });
    ok(effectiveSwing(s, 'A') === 0.8 && effectiveSwing(s, 'B') === 0.4, 'product');
    ok(effectiveSwing(s, 'nope') === 0, 'missing track');
    ok(Math.abs(swingDelaySteps(s, 'B', defs) - 0.4 * defs.limits.swingMaxSteps) < 1e-15, 'delay');
    must(s, { op: 'trackSet', trackId: 'B', key: 'swing', value: 0 });
    return effectiveSwing(s, 'B') === 0;
  });
  r.check('swingPosition: on 16ths stay, off 16ths are late by the delay, in between in proportion, order kept', () => {
    const d = 1 / 3;
    const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 1e-12;
    ok(swingPosition(0, d) === 0 && swingPosition(2, d) === 2 && swingPosition(16, d) === 16, 'even steps moved');
    ok(near(swingPosition(1, d), 1 + d) && near(swingPosition(7, d), 7 + d), 'odd steps not late by the delay');
    ok(near(swingPosition(0.5, d), 0.5 + d / 2), 'a 32nd before the off 16th is half as late');
    ok(near(swingPosition(1.5, d), 1.5 + d / 2), 'a 32nd after the off 16th is half as late');
    ok(near(swingPosition(2 / 3, d), 2 / 3 + d * 2 / 3) && near(swingPosition(4 / 3, d), 4 / 3 + d * 2 / 3), 'triplet positions');
    ok(swingPosition(5.25, 0) === 5.25 && swingPosition(5.25, -1) === 5.25, 'no delay must change nothing');
    let last = -1;
    for (let t = 0; t <= 96; t++) {
      const p = swingPosition(t / TICKS_PER_STEP, 0.9);
      if (!(p > last)) return 'order lost at tick ' + t;
      last = p;
    }
    return true;
  });
  r.check('rowLengthSteps / hasRowLength (on a partView): own length when set and shorter, else the pattern length', () => {
    const s = makeBase();
    const p = () => partView(s, 'P2', 'B');
    ok(rowLengthSteps(p(), 36) === 16 && hasRowLength(p(), 36) === false, 'unset');
    must(s, { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36, steps: 3 });
    must(s, { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 37, steps: 40 });
    ok(rowLengthSteps(p(), 36) === 3 && hasRowLength(p(), 36) === true, 'set');
    ok(rowLengthSteps(p(), 37) === 16 && hasRowLength(p(), 37) === true, 'longer than the pattern');
    must(s, { op: 'patternSet', patternId: 'P2', key: 'lengthSteps', value: 64 });
    ok(rowLengthSteps(p(), 37) === 40, 'the kept length comes back when the pattern grows');
    must(s, { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36, steps: 0 });
    // An instrument with nothing in the pattern: the pattern's length, no row length of its own.
    const none = partView(s, 'P2', 'A');
    ok(rowLengthSteps(none, 60) === 64 && hasRowLength(none, 60) === false, 'an instrument without a part');
    // A plain object without rowSteps at all must not throw.
    return rowLengthSteps(p(), 36) === 64 && hasRowLength(p(), 36) === false && rowLengthSteps({ lengthSteps: 8 }, 36) === 8 && hasRowLength({}, 36) === false;
  });
  r.check('repeatHitLength: hits spread over one step, the last takes what is left of the note', () => {
    ok(repeatHitLength(24, 1, 0) === 24 && repeatHitLength(100, 1, 0) === 100, 'repeat 1');
    ok(repeatHitLength(24, 2, 0) === 12 && repeatHitLength(24, 2, 1) === 12, '2 in one step');
    ok(repeatHitLength(48, 2, 0) === 12 && repeatHitLength(48, 2, 1) === 36, 'the last hit of a long note');
    ok(repeatHitLength(6, 2, 0) === 6 && repeatHitLength(6, 2, 1) === 6, 'a short note: every hit as long as the note');
    ok(repeatHitLength(24, 3, 0) === 8 && repeatHitLength(24, 3, 2) === 8 && repeatHitLength(24, 4, 3) === 6, '3 and 4');
    return true;
  });
  r.check('cleanSong: bad values in the new fields are clamped, defaulted or left out, never fatal', () => {
    const s = cleanAfter((raw) => {
      raw.swing = 9;
      raw.tracks.A.swing = 'all';
      raw.tracks.B.swing = -4;
      raw.patterns.P1.parts.A.notes.n1.chance = 3;
      raw.patterns.P1.parts.A.notes.n1.repeat = 9.7;
      raw.patterns.P1.parts.A.notes.n2.chance = 'maybe';
      raw.patterns.P1.parts.A.notes.n2.repeat = null;
      raw.patterns.P2.parts.B.notes.d1.chance = -1;
      raw.patterns.P2.parts.B.notes.d1.repeat = 0;
      raw.patterns.P2.parts.B.rowSteps = { 36: 3.4, 37: 'x', 60: 4, '036': 2, nope: 2, 38: 5 };
      raw.patterns.P1.parts.A.rowSteps = [1, 2, 3];
      raw.patterns.P3.parts = { A: { notes: {}, rowSteps: { 64: 0, 65: 99999, 66: -3, 200: 4, 67: NaN } } };
    });
    const n = s.patterns.P1.parts.A.notes;
    ok(s.swing === 1 && s.tracks.A.swing === 1 && s.tracks.B.swing === 0, 'swing ' + s.swing + ' ' + s.tracks.A.swing + ' ' + s.tracks.B.swing);
    ok(n.n1.chance === 1 && n.n1.repeat === 4, 'n1 ' + JSON.stringify(n.n1));
    ok(n.n2.chance === 1 && n.n2.repeat === 1, 'n2 ' + JSON.stringify(n.n2));
    ok(s.patterns.P2.parts.B.notes.d1.chance === 0 && s.patterns.P2.parts.B.notes.d1.repeat === 1, 'd1');
    ok(JSON.stringify(s.patterns.P2.parts.B.rowSteps) === '{"36":3}', 'P2 rows ' + JSON.stringify(s.patterns.P2.parts.B.rowSteps));
    ok(JSON.stringify(s.patterns.P1.parts.A.rowSteps) === '{}', 'P1 rows');
    return JSON.stringify(s.patterns.P3.parts.A.rowSteps) === '{"65":1024}' || JSON.stringify(s.patterns.P3.parts.A.rowSteps);
  });
  r.check('cleanSong: a song using every new field comes through with the same hash', () => {
    const s = rich();
    must(s, { op: 'songSet', key: 'swing', value: 0.6 });
    must(s, { op: 'trackSet', trackId: 'B', key: 'swing', value: 0.5 });
    must(s, { op: 'noteSet', patternId: 'P2', trackId: 'B', noteId: 'd1', changes: { chance: 0.35, repeat: 3, start: 5 } });
    must(s, { op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 37, steps: 5 });
    must(s, { op: 'rowSet', patternId: 'P1', trackId: 'A', pitch: 64, steps: 7 });
    const out = cleanSong(clone(s), defs);
    return out !== null && hashSong(out) === hashSong(s) && out.patterns.P2.parts.B.rowSteps['37'] === 5 && out.patterns.P2.parts.B.notes.d1.repeat === 3;
  });
  r.check('the store: a row length, chance and a track share undo and redo; a dragged share is one undo step', () => {
    const store = createStore({ song: makeBase(), defs, playerTag: 'p' });
    const h0 = hashSong(store.song);
    ok(store.request({ op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36, steps: 3 }), 'rowSet refused');
    ok(store.request({ op: 'noteSet', patternId: 'P2', trackId: 'B', noteId: 'd1', changes: { chance: 0.5 } }), 'chance refused');
    for (const v of [0.9, 0.7, 0.4]) ok(store.request({ op: 'trackSet', trackId: 'B', key: 'swing', value: v }, { gesture: 'drag1' }), 'share refused');
    const h1 = hashSong(store.song);
    ok(store.song.tracks.B.swing === 0.4, 'share not set');
    store.undo();
    ok(store.song.tracks.B.swing === 1, 'one undo did not take the whole drag back');
    store.undo();
    store.undo();
    ok(hashSong(store.song) === h0, 'undo did not give the start back');
    store.redo(); store.redo(); store.redo();
    ok(hashSong(store.song) === h1, 'redo did not give the end back');
    return knobKey({ op: 'trackSet', trackId: 'B', key: 'swing', value: 1 }) !== null && knobKey({ op: 'rowSet', patternId: 'P2', trackId: 'B', pitch: 36, steps: 3 }) === null;
  });
  r.check('notes at 1/32 and triplet positions and tiny shifts are kept to the tick', () => {
    const s = makeBase();
    for (const [id, start] of [['a', 12], ['b', 8], ['c', 16], ['d', 25], ['e', 23]]) must(s, { op: 'noteAdd', patternId: 'P3', trackId: 'A', note: { id, start, length: 4, pitch: 60 } });
    const n = s.patterns.P3.parts.A.notes;
    return n.a.start === 12 && n.b.start === 8 && n.c.start === 16 && n.d.start === 25 && n.e.start === 23 &&
      Math.floor(n.d.start / TICKS_PER_STEP) === 1 && Math.floor(n.e.start / TICKS_PER_STEP) === 0;
  });

  // ---- 11. Playlist features: blocks trimmed from the left, their names and colours, markers
  r.group = '11. Playlist features (lanes, block offset, name, colour, markers)';
  r.check('new placements carry the defaults: offset 0, no name, the pattern\'s colour; a block has a lane and no track', () => {
    const s = makeBase();
    const l = s.placements.L1;
    return l.offsetSteps === 0 && l.name === '' && l.color === -1 && l.muted === false && DEFAULTS.placementOffset === 0 && DEFAULTS.placementName === '' &&
      DEFAULTS.placementColor === -1 && DEFAULTS.placementMuted === false && JSON.stringify(Object.keys(l)) === '["id","patternId","lane","startStep","lengthSteps","offsetSteps","name","color","muted"]';
  });
  r.check('lanes: whole numbers 0..maxLanes-1 from the data; a lane holds only its mute (song format 14), name and colour (15), and nothing while it has none', () => {
    const s = makeBase();
    ok(JSON.stringify(s.lanes) === '{}' && !('laneOrder' in s), 'the song keeps something about lanes: ' + JSON.stringify(s.lanes));
    for (const [lane, want] of [[0, 0], [3, 3], [4, 3], [2.5, 3], [2.4, 2], [-0.4, 0], [-1, 0], [1e9, 3]]) {
      must(s, { op: 'placeSet', placementId: 'L1', changes: { lane } });
      ok(s.placements.L1.lane === want, 'lane ' + lane + ' became ' + s.placements.L1.lane);
    }
    // With other data the playlist has another number of lanes.
    const two = buildDefs(Object.assign({}, { limits: { maxLanes: 2 } }));
    const t = createSong(two);
    ok(applyEdit(t, { op: 'patternAdd', pattern: { id: 'p' } }, two) !== null, 'patternAdd');
    ok(applyEdit(t, { op: 'placeAdd', placement: { id: 'l', patternId: 'p', lane: 31, startStep: 0 } }, two) !== null, 'placeAdd');
    const wide = buildDefs({});
    const w = createSong(wide);
    applyEdit(w, { op: 'patternAdd', pattern: { id: 'p' } }, wide);
    applyEdit(w, { op: 'placeAdd', placement: { id: 'l', patternId: 'p', lane: 99, startStep: 0 } }, wide);
    return t.placements.l.lane === 1 && w.placements.l.lane === 31;
  });
  r.check('blocks may overlap on one lane and the same pattern may be placed any number of times: the edits never check (the screens do)', () => {
    const s = makeBase();
    const h0 = hashSong(s);
    /** @type {Object[]} */
    const undos = [];
    for (let i = 0; i < 5; i++) undos.push(must(s, { op: 'placeAdd', placement: { id: 'o' + i, patternId: i % 2 ? 'P2' : 'P1', lane: 0, startStep: 4, lengthSteps: 20 } }));
    undos.push(must(s, { op: 'placeSet', placementId: 'L2', changes: { lane: 0, startStep: 4 } }));
    undos.push(must(s, { op: 'placeSet', placementId: 'L3', changes: { startStep: 0, lane: 0 } }));
    const onLane0 = Object.keys(s.placements).filter((id) => s.placements[id].lane === 0);
    ok(onLane0.length === 8, 'on lane 0: ' + onLane0.length);
    for (let i = undos.length - 1; i >= 0; i--) must(s, undos[i]);
    return hashSong(s) === h0;
  });
  r.check('moving a block between lanes and back is exact: undo and redo give back the hashes, and nothing else moves', () => {
    const s = makeBase();
    const h0 = hashSong(s);
    const others = JSON.stringify([s.placements.L2, s.placements.L3, s.patterns, s.tracks]);
    const undo = must(s, { op: 'placeSet', placementId: 'L1', changes: { lane: 3 } });
    ok(JSON.stringify(undo) === '{"op":"placeSet","placementId":"L1","changes":{"lane":0}}', 'undo is ' + JSON.stringify(undo));
    const h1 = hashSong(s);
    ok(h1 !== h0 && JSON.stringify([s.placements.L2, s.placements.L3, s.patterns, s.tracks]) === others, 'something else changed');
    const redo = must(s, clone(undo));
    ok(hashSong(s) === h0, 'undo');
    must(s, clone(redo));
    return hashSong(s) === h1 && s.placements.L1.lane === 3;
  });
  r.check('a block keeps its lane when its pattern changes, and its pattern when its lane changes', () => {
    const s = makeBase();
    must(s, { op: 'placeSet', placementId: 'L1', changes: { lane: 2 } });
    must(s, { op: 'placeSet', placementId: 'L1', changes: { patternId: 'P2' } });
    ok(s.placements.L1.lane === 2 && s.placements.L1.patternId === 'P2', 'after the pattern change');
    must(s, { op: 'placeSet', placementId: 'L1', changes: { lane: 1 } });
    must(s, { op: 'patternSet', patternId: 'P2', key: 'lengthSteps', value: 4 });
    must(s, { op: 'patternMove', patternId: 'P2', index: 0 });
    return s.placements.L1.lane === 1 && s.placements.L1.patternId === 'P2' && s.placements.L1.lengthSteps === 32 && s.placements.L2.lane === 1;
  });
  r.check('clamping: offset, colour, name and marker step are clamped or cut, not refused', () => {
    const s = makeBase();
    must(s, { op: 'placeSet', placementId: 'L1', changes: { offsetSteps: -9 } });
    ok(s.placements.L1.offsetSteps === 0, 'offset below 0');
    must(s, { op: 'placeSet', placementId: 'L1', changes: { offsetSteps: 1e9 } });
    ok(s.placements.L1.offsetSteps === MAX_PATTERN_STEPS - 1, 'offset too big: ' + s.placements.L1.offsetSteps);
    must(s, { op: 'placeSet', placementId: 'L1', changes: { offsetSteps: 5.6 } });
    ok(s.placements.L1.offsetSteps === 6, 'offset not rounded');
    must(s, { op: 'placeSet', placementId: 'L1', changes: { color: 99 } });
    ok(s.placements.L1.color === 11, 'colour too big');
    must(s, { op: 'placeSet', placementId: 'L1', changes: { color: -8 } });
    ok(s.placements.L1.color === -1, 'colour below -1');
    must(s, { op: 'placeSet', placementId: 'L1', changes: { name: 'n'.repeat(200) } });
    ok(s.placements.L1.name.length === 64, 'name not cut');
    must(s, { op: 'placeSet', placementId: 'L1', changes: { lengthSteps: 0.2 } });
    ok(s.placements.L1.lengthSteps === 1, 'a block is at least one step long');
    must(s, { op: 'placeAdd', placement: { id: 'L7', patternId: 'P1', lane: 0, startStep: 0, offsetSteps: -3, color: 50, name: 'y'.repeat(99) } });
    ok(s.placements.L7.offsetSteps === 0 && s.placements.L7.color === 11 && s.placements.L7.name.length === 64, 'placeAdd');
    must(s, { op: 'markerAdd', marker: { id: 'M1', step: -40, name: 'm'.repeat(99) } });
    ok(s.markers.M1.step === 0 && s.markers.M1.name.length === 64, 'markerAdd');
    must(s, { op: 'markerSet', markerId: 'M1', changes: { step: 1e12 } });
    return s.markers.M1.step === MAX_SONG_STEPS || 'marker step ' + s.markers.M1.step;
  });
  r.check('an offset longer than the pattern is kept (the pattern may grow again); the helpers wrap it', () => {
    const s = makeBase();
    must(s, { op: 'placeSet', placementId: 'L1', changes: { offsetSteps: 40, startStep: 100 } });
    const l = s.placements.L1;
    ok(l.offsetSteps === 40 && placementOffset(l) === 40, 'kept');
    // P1 is 16 steps long: 40 steps in is step 8 of the pattern.
    ok(placementPatternStep(l, 16, 100) === 8 && placementPatternStep(l, 16, 107.5) === 15.5 && placementPatternStep(l, 16, 108) === 0, 'wrap');
    ok(placementPatternStep(l, 16, 99) === 7, 'before the block it still lands inside the pattern');
    ok(placementPatternStep({ startStep: 4, lengthSteps: 8 }, 16, 6) === 2 && placementOffset({ startStep: 4 }) === 0, 'a placement without the field');
    return placementPatternStep(l, 0, 100) === 0;
  });
  r.check('placeSet patternId: any pattern of the song (also another instrument\'s, also an empty one), and the undo puts the old one back', () => {
    const s = makeBase();
    const h0 = hashSong(s);
    const u1 = must(s, { op: 'placeSet', placementId: 'L2', changes: { patternId: 'P1' } });
    ok(s.placements.L2.patternId === 'P1' && s.placements.L2.lane === 1, 'the drum block did not take the synth pattern');
    must(s, u1);
    ok(hashSong(s) === h0, 'undo of the first switch');
    ok(applyEdit(s, { op: 'placeSet', placementId: 'L2', changes: { patternId: 'nope' } }, defs) === null && hashSong(s) === h0, 'a pattern that is not in the song');
    const undo = must(s, { op: 'placeSet', placementId: 'L1', changes: { patternId: 'P3', offsetSteps: 16 } });
    ok(JSON.stringify(undo.changes) === '{"patternId":"P1","offsetSteps":0}', 'undo is ' + JSON.stringify(undo));
    ok(s.placements.L1.lengthSteps === 32 && s.placements.L1.startStep === 0, 'start or length moved');
    must(s, undo);
    return hashSong(s) === h0;
  });
  r.check('removing the pattern a block was switched to takes the block with it, and the restore brings it back', () => {
    const s = makeBase();
    must(s, { op: 'placeSet', placementId: 'L1', changes: { patternId: 'P3', name: 'Moved', offsetSteps: 3 } });
    const h1 = hashSong(s);
    const restore = must(s, { op: 'patternRemove', patternId: 'P3' });
    ok(!s.placements.L1 && !s.placements.L3, 'blocks of the removed pattern stayed');
    must(s, clone(restore));
    return hashSong(s) === h1 && s.placements.L1.name === 'Moved' && s.placements.L1.offsetSteps === 3;
  });
  r.check('a split block is two valid blocks: the right part starts where the left ends, with the offset moved on', () => {
    const s = makeBase();
    // L3 plays P3 (32 steps) over 32 steps from step 32. Cut it 10 steps in.
    must(s, { op: 'batch', edits: [
      { op: 'placeSet', placementId: 'L3', changes: { lengthSteps: 10 } },
      { op: 'placeAdd', placement: { id: 'L3b', patternId: 'P3', lane: 0, startStep: 42, lengthSteps: 22, offsetSteps: 10 } },
    ] });
    const a = s.placements.L3;
    const b = s.placements.L3b;
    for (let step = 32; step < 64; step += 0.5) {
      const part = step < 42 ? a : b;
      ok(placementPatternStep(part, 32, step) === step - 32, 'pattern position at step ' + step);
    }
    return a.startStep + a.lengthSteps === b.startStep;
  });
  r.check('markers: the limit holds, an id is used once, and undo and redo are exact', () => {
    const s = makeBase();
    const h0 = hashSong(s);
    for (let i = 0; i < MAX_MARKERS; i++) must(s, { op: 'markerAdd', marker: { id: 'k' + i, step: i * 16, name: 'Part ' + i } });
    ok(applyEdit(s, { op: 'markerAdd', marker: { id: 'over', step: 3 } }, defs) === null, 'one more than the limit went in');
    ok(applyEdit(s, { op: 'markerAdd', marker: { id: 'k3', step: 3 } }, defs) === null, 'a taken id went in');
    const undo = must(s, { op: 'markerRemove', markerId: 'k5' });
    ok(undo.op === 'markerAdd' && undo.marker.name === 'Part 5' && undo.marker.step === 80, 'undo is ' + JSON.stringify(undo));
    must(s, clone(undo));
    ok(Object.keys(s.markers).length === MAX_MARKERS, 'count');
    for (let i = 0; i < MAX_MARKERS; i++) must(s, { op: 'markerRemove', markerId: 'k' + i });
    return hashSong(s) === h0 && MAX_MARKERS === 256;
  });
  r.check('markers stay when tracks and patterns go (they belong to the song)', () => {
    const s = makeBase();
    must(s, { op: 'markerAdd', marker: { id: 'M1', step: 32, name: 'Drop' } });
    must(s, { op: 'trackRemove', trackId: 'A' });
    must(s, { op: 'trackRemove', trackId: 'B' });
    return JSON.stringify(s.markers) === '{"M1":{"id":"M1","step":32,"name":"Drop"}}';
  });
  r.check('cleanSong: a song using every new field comes through with the same hash', () => {
    const s = rich();
    must(s, { op: 'placeSet', placementId: 'L1', changes: { startStep: 5, lengthSteps: 3, offsetSteps: 13, name: 'Tail', color: 9 } });
    must(s, { op: 'placeSet', placementId: 'L3', changes: { patternId: 'P1', offsetSteps: 2 } });
    must(s, { op: 'markerAdd', marker: { id: 'M1', step: 0, name: 'Intro' } });
    must(s, { op: 'markerAdd', marker: { id: 'M2', step: 64, name: '' } });
    const out = cleanSong(clone(s), defs);
    return out !== null && hashSong(out) === hashSong(s) && out.placements.L1.offsetSteps === 13 && out.markers.M2.step === 64 && out !== s && out.markers !== s.markers;
  });
  r.check('cleanSong: bad values in the new placement fields get the default, and never lose the block', () => {
    const s = cleanAfter((raw) => {
      raw.placements.L1.offsetSteps = 'late';
      raw.placements.L1.name = 77;
      raw.placements.L1.color = null;
      raw.placements.L2.offsetSteps = -5;
      raw.placements.L2.color = 400;
      raw.placements.L2.name = 'z'.repeat(300);
      raw.placements.L3.offsetSteps = 7.5;
      raw.placements.L3.color = -1;
    });
    const p = s.placements;
    ok(!!p.L1 && !!p.L2 && !!p.L3, 'a block was lost');
    ok(p.L1.offsetSteps === 0 && p.L1.name === '' && p.L1.color === -1, 'L1 ' + JSON.stringify(p.L1));
    ok(p.L2.offsetSteps === 0 && p.L2.color === 11 && p.L2.name.length === 64, 'L2 ' + JSON.stringify(p.L2));
    return p.L3.offsetSteps === 8 && p.L3.color === -1 || JSON.stringify(p.L3);
  });
  r.check('cleanSong drops bad markers and keeps the good ones (key is the id)', () => {
    const s = cleanAfter((raw) => {
      raw.markers = {
        good: { id: 'good', step: 48, name: 'Verse' },
        noStep: { id: 'noStep', name: 'x' },
        textStep: { id: 'textStep', step: '8' },
        notAnObject: 5,
        nothing: null,
        list: [1, 2],
        wrongId: { id: 'other', step: 12, name: 'By key' },
        badName: { id: 'badName', step: 20, name: 9 },
        far: { id: 'far', step: 1e12 },
        frac: { id: 'frac', step: 3.7, name: 'n'.repeat(100) },
      };
    });
    const m = s.markers;
    ok(JSON.stringify(Object.keys(m).sort()) === '["badName","far","frac","good","wrongId"]', 'kept ' + Object.keys(m).sort().join());
    ok(m.good.step === 48 && m.good.name === 'Verse', 'good');
    ok(m.wrongId.id === 'wrongId' && m.wrongId.step === 12, 'wrongId');
    ok(m.badName.name === '' && m.badName.step === 20, 'badName');
    return m.far.step === MAX_SONG_STEPS && m.frac.step === 4 && m.frac.name.length === 64;
  });
  r.check('cleanSong: markers that are not an object are ignored, and no more than the limit get in', () => {
    for (const junk of [null, 5, 'markers', [{ id: 'a', step: 1 }]]) {
      const s = cleanAfter((raw) => { raw.markers = junk; });
      ok(JSON.stringify(s.markers) === '{}', 'junk markers gave ' + JSON.stringify(s.markers));
    }
    const s = cleanAfter((raw) => {
      raw.markers = {};
      for (let i = 0; i < MAX_MARKERS + 40; i++) raw.markers['m' + i] = { id: 'm' + i, step: i };
    });
    return Object.keys(s.markers).length === MAX_MARKERS;
  });
  r.check('the store: a dragged block edge is one undo step; so is a dragged marker', () => {
    const store = createStore({ song: makeBase(), defs, playerTag: 'p' });
    const h0 = hashSong(store.song);
    // Dragging the left edge of L3 to the right: start, length and offset change together.
    for (const d of [1, 2, 5, 9]) {
      ok(store.request({ op: 'placeSet', placementId: 'L3', changes: { startStep: 32 + d, lengthSteps: 32 - d, offsetSteps: d } }, { gesture: 'edge1' }), 'placeSet refused');
    }
    ok(store.song.placements.L3.startStep === 41 && store.song.placements.L3.lengthSteps === 23 && store.song.placements.L3.offsetSteps === 9, 'not set');
    ok(store.request({ op: 'markerAdd', marker: { id: store.newId(), step: 16, name: 'A' } }), 'markerAdd refused');
    const mid = Object.keys(store.song.markers)[0];
    for (const step of [20, 24, 32]) ok(store.request({ op: 'markerSet', markerId: mid, changes: { step } }, { gesture: 'mark1' }), 'markerSet refused');
    const h1 = hashSong(store.song);
    store.undo();
    ok(store.song.markers[mid].step === 16, 'one undo did not take the whole marker drag back');
    store.undo();
    ok(Object.keys(store.song.markers).length === 0, 'markerAdd not undone');
    store.undo();
    ok(hashSong(store.song) === h0, 'one undo did not take the whole edge drag back');
    store.redo(); store.redo(); store.redo();
    ok(hashSong(store.song) === h1, 'redo did not give the end back');
    ok(targetKey({ op: 'markerSet', markerId: 'm', changes: { step: 1 } }) === 'markerSet|m|step', 'targetKey of markerSet');
    ok(targetKey({ op: 'placeSet', placementId: 'l', changes: { startStep: 1, offsetSteps: 2, lengthSteps: 3 } }) === 'placeSet|l|lengthSteps,offsetSteps,startStep', 'targetKey of placeSet');
    // Blocks and markers are never thinned on the network: every step of a drag is sent.
    return knobKey({ op: 'placeSet', placementId: 'l', changes: { offsetSteps: 2 } }) === null && knobKey({ op: 'markerSet', markerId: 'm', changes: { step: 1 } }) === null;
  });
  r.check('the store: a block dragged across lanes and along the timeline is one undo step', () => {
    const store = createStore({ song: makeBase(), defs, playerTag: 'p' });
    const h0 = hashSong(store.song);
    for (const [lane, startStep] of [[0, 2], [1, 4], [2, 9], [3, 16], [3, 20]]) {
      ok(store.request({ op: 'placeSet', placementId: 'L1', changes: { lane, startStep } }, { gesture: 'move1' }), 'placeSet refused');
    }
    ok(store.song.placements.L1.lane === 3 && store.song.placements.L1.startStep === 20, 'not moved');
    const h1 = hashSong(store.song);
    ok(store.undo() && hashSong(store.song) === h0 && !store.canUndo(), 'one undo did not take the whole drag back');
    ok(store.redo() && hashSong(store.song) === h1, 'redo');
    return targetKey({ op: 'placeSet', placementId: 'l', changes: { startStep: 1, lane: 2 } }) === 'placeSet|l|lane,startStep' &&
      knobKey({ op: 'placeSet', placementId: 'l', changes: { lane: 2 } }) === null;
  });
  r.check('removing a pattern takes its blocks on every lane, and only its blocks; the restore puts each back on its lane', () => {
    const s = makeBase();
    must(s, { op: 'placeAdd', placement: { id: 'a', patternId: 'P1', lane: 3, startStep: 64, lengthSteps: 8, offsetSteps: 2, name: 'Tail', color: 5 } });
    must(s, { op: 'placeAdd', placement: { id: 'b', patternId: 'P1', lane: 1, startStep: 0 } });
    must(s, { op: 'placeAdd', placement: { id: 'c', patternId: 'P2', lane: 3, startStep: 64 } });
    const h1 = hashSong(s);
    const restore = must(s, { op: 'patternRemove', patternId: 'P1' });
    ok(Object.keys(s.placements).sort().join() === 'L2,L3,c', 'left: ' + Object.keys(s.placements).sort().join());
    ok(restore.placements.length === 3 && restore.placements.every((/** @type {any} */ l) => l.patternId === 'P1'), 'the restore carries ' + restore.placements.length + ' blocks');
    must(s, clone(restore));
    return hashSong(s) === h1 && s.placements.a.lane === 3 && s.placements.a.name === 'Tail' && s.placements.b.lane === 1 && s.placements.L1.lane === 0;
  });
  r.check('the store: making a pattern, filling it for two instruments, placing it and copying it undo and redo step by step', () => {
    const store = createStore({ song: makeBase(), defs, playerTag: 'p' });
    const hashes = [hashSong(store.song)];
    const pid = store.newId();
    const edits = [
      { op: 'patternAdd', pattern: { id: pid }, index: 0 },
      { op: 'noteAdd', patternId: pid, trackId: 'A', note: { id: store.newId(), start: 0, length: 24, pitch: 60 } },
      { op: 'noteAdd', patternId: pid, trackId: 'B', note: { id: store.newId(), start: 0, length: 6, pitch: 36 } },
      { op: 'rowSet', patternId: pid, trackId: 'B', pitch: 36, steps: 3 },
      { op: 'patternSet', patternId: pid, key: 'color', value: 4 },
      { op: 'placeAdd', placement: { id: store.newId(), patternId: pid, lane: 2, startStep: 0, lengthSteps: 64 } },
      { op: 'patternDup', patternId: pid, newId: store.newId(), name: 'Copy' },
      { op: 'patternMove', patternId: pid, index: 4 },
      { op: 'trackRemove', trackId: 'B' },
      { op: 'patternRemove', patternId: pid },
    ];
    for (const e of edits) { ok(store.request(e), 'refused: ' + e.op); hashes.push(hashSong(store.song)); }
    ok(store.song.patternOrder.length === 4 && !store.song.tracks.B, 'the end state');
    for (let i = edits.length - 1; i >= 0; i--) { ok(store.undo(), 'undo ' + i); ok(hashSong(store.song) === hashes[i], 'undo hash ' + i + ' (' + edits[i].op + ')'); }
    for (let i = 1; i <= edits.length; i++) { ok(store.redo(), 'redo ' + i); ok(hashSong(store.song) === hashes[i], 'redo hash ' + i + ' (' + edits[i - 1].op + ')'); }
    return store.redo() === false;
  });


  return r.list;
}
