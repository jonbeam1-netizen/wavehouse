// The song checks. No view, no sound: plain data in, pass or fail out.
// runChecks(recorded) returns a list of { group, name, pass, detail }.

import {
  createSong, createTrack, createPattern, createEffect, clampParam, patternLengthTicks,
  DRUM_BASE_PITCH, FORMAT, TICKS_PER_STEP, RANGES, DEFAULTS, MAX_MARKERS, MAX_PATTERN_STEPS, MAX_SONG_STEPS,
  effectiveSwing, swingPosition, swingDelaySteps, rowLengthSteps, hasRowLength, repeatHitLength,
  placementOffset, placementPatternStep,
} from '../../song/song.js';
import { buildDefs, DEFAULT_LIMITS } from '../../song/defs.js';
import { applyEdit, OP } from '../../song/edits.js';
import { hashSong, hashValue } from '../../song/hash.js';
import { createSession, applySession } from '../../song/session.js';
import { createStore, knobKey, targetKey } from '../../song/store.js';
import { createSessionStore } from '../../song/sessionStore.js';
import { cleanSong, cleanSession, songFormatOf, UPGRADES } from '../../song/validate.js';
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
 * The base song most checks start from:
 *   tracks A (synth) and B (drums); A has mod m1, effects f1 and f2; master has effect mf1;
 *   patterns P1 (A, slot 0, notes n1 n2), P2 (B, slot 0, note d1), P3 (A, slots 2 and 3);
 *   placements L1 (P1), L2 (P2), L3 (P3).
 * @returns {Object}
 */
function makeBase() {
  const song = createSong(defs);
  must(song, { op: OP.trackAdd, track: createTrack(defs, 'synth', 'A', 'Lead', 1) });
  must(song, { op: OP.trackAdd, track: createTrack(defs, 'drums', 'B', 'Drums', 2) });
  must(song, { op: OP.modAdd, trackId: 'A', mod: { id: 'm1', source: 'lfo1', target: 'filter1.cutoff', amount: 0.5 } });
  must(song, { op: OP.fxAdd, trackId: 'A', fx: createEffect(defs, 'delay', 'f1') });
  must(song, { op: OP.fxAdd, trackId: 'A', fx: createEffect(defs, 'delay', 'f2') });
  must(song, { op: OP.fxAdd, trackId: 'master', fx: createEffect(defs, 'delay', 'mf1') });
  must(song, { op: OP.patternAdd, pattern: createPattern('P1', 'A', 'One', 16), slot: 0 });
  must(song, { op: OP.patternAdd, pattern: createPattern('P2', 'B', 'Beat', 16), slot: 0 });
  must(song, { op: OP.patternAdd, pattern: createPattern('P3', 'A', 'Three', 32), slot: 2 });
  must(song, { op: OP.slotSet, trackId: 'A', slot: 3, patternId: 'P3' });
  must(song, { op: OP.noteAdd, patternId: 'P1', note: { id: 'n1', start: 0, length: 24, pitch: 60, vel: 0.8 } });
  must(song, { op: OP.noteAdd, patternId: 'P1', note: { id: 'n2', start: 48, length: 24, pitch: 64, vel: 0.6 } });
  must(song, { op: OP.noteAdd, patternId: 'P2', note: { id: 'd1', start: 0, length: 6, pitch: 36, vel: 1 } });
  must(song, { op: OP.placeAdd, placement: { id: 'L1', patternId: 'P1', startStep: 0, lengthSteps: 32 } });
  must(song, { op: OP.placeAdd, placement: { id: 'L2', patternId: 'P2', startStep: 0, lengthSteps: 64 } });
  must(song, { op: OP.placeAdd, placement: { id: 'L3', patternId: 'P3', startStep: 32, lengthSteps: 32 } });
  return song;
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
  { name: 'songSet masterVolume', make: () => ({ op: 'songSet', key: 'masterVolume', value: 0.3 }), expect: (s) => s.master.volume === 0.3 },
  { name: 'trackAdd synth at index 0', make: () => ({ op: 'trackAdd', track: createTrack(defs, 'synth', 'C', 'New', 4), index: 0 }),
    expect: (s) => s.trackOrder[0] === 'C' && s.tracks.C.lfos.length === 2 },
  { name: 'trackAdd drums at end', make: () => ({ op: 'trackAdd', track: createTrack(defs, 'drums', 'D', 'Kit', 4) }),
    expect: (s) => s.trackOrder[2] === 'D' && Object.keys(s.tracks.D.params).length === 5 },
  { name: 'trackRemove (cascade: patterns, placements)', make: () => ({ op: 'trackRemove', trackId: 'A' }),
    expect: (s) => !s.tracks.A && !s.patterns.P1 && !s.patterns.P3 && !s.placements.L1 && !s.placements.L3 &&
      !!s.patterns.P2 && !!s.placements.L2 && s.trackOrder.join() === 'B' },
  { name: 'trackRemove drums', make: () => ({ op: 'trackRemove', trackId: 'B' }), expect: (s) => !s.patterns.P2 && !s.placements.L2 },
  { name: 'trackRestore', make: (s) => must(s, { op: 'trackRemove', trackId: 'A' }),
    expect: (s) => s.trackOrder.join() === 'A,B' && s.tracks.A.slots.join() === 'P1,,P3,P3' && !!s.placements.L3 },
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
  { name: 'modAdd with curve, via and way', make: () => ({ op: 'modAdd', trackId: 'A', mod: { id: 'm2', source: 'env2', target: 'osc1.level', amount: 0.2, curve: -0.5, via: 'lfo1', way: 'one' } }),
    expect: (s) => { const m = s.tracks.A.mods[s.tracks.A.mods.length - 1]; return m.curve === -0.5 && m.via === 'lfo1' && m.way === 'one'; } },
  { name: 'modAdd without them gets the plain values', make: () => ({ op: 'modAdd', trackId: 'A', mod: { id: 'm2', source: 'env2', target: 'osc1.level', amount: 0.2 } }),
    expect: (s) => { const m = s.tracks.A.mods[s.tracks.A.mods.length - 1]; return m.curve === 0 && m.via === '' && m.way === ''; } },
  { name: 'padName', make: () => ({ op: 'padName', trackId: 'B', pad: 'snare', name: 'Crack' }), expect: (s) => s.tracks.B.padNames.snare === 'Crack' },
  { name: 'patchLoad drums with pad names', make: () => ({ op: 'patchLoad', trackId: 'B', params: { 'kick.tune': 3 }, padNames: { kick: 'Boom', nopad: 'x', snare: '' } }),
    expect: (s) => s.tracks.B.padNames.kick === 'Boom' && Object.keys(s.tracks.B.padNames).length === 1 },
  { name: 'lfoSet', make: () => ({ op: 'lfoSet', trackId: 'A', index: 1, shape: { points: [{ x: 0.1, y: 0 }, { x: 0.5, y: 0.5, curve: 0.5 }, { x: 0.9, y: 1 }] } }),
    expect: (s) => s.tracks.A.lfos[1].points[0].x === 0 && s.tracks.A.lfos[1].points[2].x === 1 },
  { name: 'fxAdd track', make: () => ({ op: 'fxAdd', trackId: 'B', fx: createEffect(defs, 'delay', 'f3') }), expect: (s) => s.tracks.B.effects.length === 1 },
  { name: 'fxAdd master at index 0', make: () => ({ op: 'fxAdd', trackId: 'master', fx: createEffect(defs, 'delay', 'mf2'), index: 0 }),
    expect: (s) => s.master.effects[0].id === 'mf2' },
  { name: 'fxRemove', make: () => ({ op: 'fxRemove', trackId: 'A', fxId: 'f1' }), expect: (s) => s.tracks.A.effects.map((f) => f.id).join() === 'f2' },
  { name: 'fxRemove master', make: () => ({ op: 'fxRemove', trackId: 'master', fxId: 'mf1' }), expect: (s) => s.master.effects.length === 0 },
  { name: 'fxMove', make: () => ({ op: 'fxMove', trackId: 'A', fxId: 'f2', index: 0 }), expect: (s) => s.tracks.A.effects.map((f) => f.id).join() === 'f2,f1' },
  { name: 'fxSet param', make: () => ({ op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'time', value: 100 }), expect: (s) => s.tracks.A.effects[0].params.time === 100 },
  { name: 'fxSet on', make: () => ({ op: 'fxSet', trackId: 'A', fxId: 'f2', key: 'on', value: false }), expect: (s) => s.tracks.A.effects[1].on === false },
  { name: 'fxSet master', make: () => ({ op: 'fxSet', trackId: 'master', fxId: 'mf1', key: 'sync', value: 1 }), expect: (s) => s.master.effects[0].params.sync === 1 },
  { name: 'fxSet link to another track', make: () => ({ op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'B' }), expect: (s) => s.tracks.A.effects[0].link === 'B' },
  { name: 'fxSet link on master', make: () => ({ op: 'fxSet', trackId: 'master', fxId: 'mf1', key: 'link', value: 'A' }), expect: (s) => s.master.effects[0].link === 'A' },
  { name: 'fxSet link back to empty', make: (s) => { must(s, { op: 'fxSet', trackId: 'A', fxId: 'f2', key: 'link', value: 'B' });
    return { op: 'fxSet', trackId: 'A', fxId: 'f2', key: 'link', value: '' }; }, expect: (s) => s.tracks.A.effects[1].link === '' },
  { name: 'fxAdd with a link', make: () => ({ op: 'fxAdd', trackId: 'B', fx: Object.assign(createEffect(defs, 'delay', 'f3'), { link: 'A' }) }),
    expect: (s) => s.tracks.B.effects[0].link === 'A' },
  { name: 'fxAdd old effect without link gets link ""', make: () => ({ op: 'fxAdd', trackId: 'B', fx: { id: 'f3', type: 'delay', on: true, params: {} } }),
    expect: (s) => s.tracks.B.effects[0].link === '' },
  { name: 'trackRemove clears links to it (undo puts them back)', make: (s) => {
    must(s, { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'B' });
    must(s, { op: 'fxSet', trackId: 'master', fxId: 'mf1', key: 'link', value: 'B' });
    return { op: 'trackRemove', trackId: 'B' };
  }, expect: (s) => !s.tracks.B && s.tracks.A.effects[0].link === '' && s.master.effects[0].link === '' },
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
  { name: 'patternAdd no slot', make: () => ({ op: 'patternAdd', pattern: createPattern('P4', 'A', 'Four', 8), slot: -1 }),
    expect: (s) => !!s.patterns.P4 && s.tracks.A.slots.join() === 'P1,,P3,P3' },
  { name: 'patternAdd far empty slot', make: () => ({ op: 'patternAdd', pattern: createPattern('P4', 'A', 'Four', 8), slot: 6 }),
    expect: (s) => s.tracks.A.slots.length === 7 && s.tracks.A.slots[6] === 'P4' },
  { name: 'patternAdd with notes', make: () => ({ op: 'patternAdd', pattern: { id: 'P4', trackId: 'B', name: 'N', lengthSteps: 16,
    notes: { a: { id: 'a', start: 0, length: 6, pitch: 37, vel: 1 } } }, slot: 1 }), expect: (s) => s.patterns.P4.notes.a.pitch === 37 },
  { name: 'patternAdd into a full slot (undo is a batch)', make: () => ({ op: 'patternAdd', pattern: createPattern('P4', 'A', 'Four', 8), slot: 0 }),
    expect: (s) => s.tracks.A.slots[0] === 'P4' },
  { name: 'patternRemove (cascade: slot, placement)', make: () => ({ op: 'patternRemove', patternId: 'P1' }),
    expect: (s) => !s.patterns.P1 && !s.placements.L1 && s.tracks.A.slots.join() === ',,P3,P3' },
  { name: 'patternRemove in two slots (last slots trimmed)', make: () => ({ op: 'patternRemove', patternId: 'P3' }),
    expect: (s) => !s.placements.L3 && s.tracks.A.slots.join() === 'P1' },
  { name: 'patternRestore', make: (s) => must(s, { op: 'patternRemove', patternId: 'P1' }),
    expect: (s) => !!s.patterns.P1 && !!s.placements.L1 && s.tracks.A.slots[0] === 'P1' },
  { name: 'patternRestore by hand with placements', make: () => ({ op: 'patternRestore', pattern: createPattern('P4', 'A', 'X', 4), slot: 1,
    placements: [{ id: 'L9', patternId: 'P4', trackId: 'A', startStep: 4, lengthSteps: 4 }] }),
    expect: (s) => s.placements.L9.patternId === 'P4' && s.tracks.A.slots[1] === 'P4' },
  { name: 'patternSet name', make: () => ({ op: 'patternSet', patternId: 'P1', key: 'name', value: 'Uno' }), expect: (s) => s.patterns.P1.name === 'Uno' },
  { name: 'patternSet lengthSteps', make: () => ({ op: 'patternSet', patternId: 'P1', key: 'lengthSteps', value: 64 }),
    expect: (s) => s.patterns.P1.lengthSteps === 64 && patternLengthTicks(s.patterns.P1) === 64 * 24 },
  { name: 'rowSet sets a row length (drum pad)', make: () => ({ op: 'rowSet', patternId: 'P2', pitch: 37, steps: 3 }),
    expect: (s) => s.patterns.P2.rowSteps['37'] === 3 && Object.keys(s.patterns.P2.rowSteps).length === 1 },
  { name: 'rowSet sets a row length (synth key)', make: () => ({ op: 'rowSet', patternId: 'P1', pitch: 60, steps: 5 }),
    expect: (s) => s.patterns.P1.rowSteps['60'] === 5 },
  { name: 'rowSet changes a row length (undo gives the old one back)', make: (s) => { must(s, { op: 'rowSet', patternId: 'P2', pitch: 36, steps: 3 });
    return { op: 'rowSet', patternId: 'P2', pitch: 36, steps: 7 }; }, expect: (s) => s.patterns.P2.rowSteps['36'] === 7 },
  { name: 'rowSet steps 0 clears a row length (undo puts it back)', make: (s) => { must(s, { op: 'rowSet', patternId: 'P2', pitch: 36, steps: 3 });
    return { op: 'rowSet', patternId: 'P2', pitch: 36, steps: 0 }; }, expect: (s) => !('36' in s.patterns.P2.rowSteps) },
  { name: 'patternAdd with rowSteps', make: () => ({ op: 'patternAdd', pattern: { id: 'P4', trackId: 'B', name: 'N', lengthSteps: 16, notes: {}, rowSteps: { 36: 3, 37: 5 } }, slot: 1 }),
    expect: (s) => s.patterns.P4.rowSteps['36'] === 3 && s.patterns.P4.rowSteps['37'] === 5 },
  { name: 'patternRemove with row lengths (the restore carries them)', make: (s) => { must(s, { op: 'rowSet', patternId: 'P2', pitch: 37, steps: 6 });
    return { op: 'patternRemove', patternId: 'P2' }; }, expect: (s) => !s.patterns.P2 },
  { name: 'trackRemove with row lengths, chance, repeat (the restore carries them)', make: (s) => {
    must(s, { op: 'rowSet', patternId: 'P2', pitch: 37, steps: 6 });
    must(s, { op: 'noteSet', patternId: 'P2', noteId: 'd1', changes: { chance: 0.5, repeat: 3 } });
    must(s, { op: 'trackSet', trackId: 'B', key: 'swing', value: 0.5 });
    return { op: 'trackRemove', trackId: 'B' };
  }, expect: (s) => !s.tracks.B && !s.patterns.P2 },
  { name: 'noteAdd', make: () => ({ op: 'noteAdd', patternId: 'P1', note: { id: 'n3', start: 96, length: 12, pitch: 67, vel: 0.5 } }),
    expect: (s) => s.patterns.P1.notes.n3.pitch === 67 && s.patterns.P1.notes.n3.chance === 1 && s.patterns.P1.notes.n3.repeat === 1 },
  { name: 'noteAdd with chance and repeat', make: () => ({ op: 'noteAdd', patternId: 'P2', note: { id: 'd3', start: 48, length: 6, pitch: 36, vel: 1, chance: 0.4, repeat: 3 } }),
    expect: (s) => s.patterns.P2.notes.d3.chance === 0.4 && s.patterns.P2.notes.d3.repeat === 3 },
  { name: 'noteSet chance', make: () => ({ op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { chance: 0.25 } }),
    expect: (s) => s.patterns.P1.notes.n1.chance === 0.25 && s.patterns.P1.notes.n1.repeat === 1 },
  { name: 'noteSet repeat', make: () => ({ op: 'noteSet', patternId: 'P2', noteId: 'd1', changes: { repeat: 4 } }),
    expect: (s) => s.patterns.P2.notes.d1.repeat === 4 && s.patterns.P2.notes.d1.chance === 1 },
  { name: 'noteSet a small time shift (an off-grid start stays as given)', make: () => ({ op: 'noteSet', patternId: 'P2', noteId: 'd1', changes: { start: 29 } }),
    expect: (s) => s.patterns.P2.notes.d1.start === 29 && Math.floor(s.patterns.P2.notes.d1.start / TICKS_PER_STEP) === 1 },
  { name: 'noteAdd drums, default vel', make: () => ({ op: 'noteAdd', patternId: 'P2', note: { id: 'd2', start: 24, length: 6, pitch: 37 } }),
    expect: (s) => s.patterns.P2.notes.d2.vel === 0.8 },
  { name: 'noteRemove', make: () => ({ op: 'noteRemove', patternId: 'P1', noteId: 'n1' }), expect: (s) => !s.patterns.P1.notes.n1 },
  { name: 'noteSet', make: () => ({ op: 'noteSet', patternId: 'P1', noteId: 'n2', changes: { start: 72, pitch: 65, vel: 1, length: 48 } }),
    expect: (s) => s.patterns.P1.notes.n2.start === 72 && s.patterns.P1.notes.n2.length === 48 },
  { name: 'slotSet fill', make: () => ({ op: 'slotSet', trackId: 'A', slot: 1, patternId: 'P1' }), expect: (s) => s.tracks.A.slots.join() === 'P1,P1,P3,P3' },
  { name: 'slotSet clear last (trims)', make: () => ({ op: 'slotSet', trackId: 'A', slot: 3, patternId: '' }), expect: (s) => s.tracks.A.slots.join() === 'P1,,P3' },
  { name: 'slotSet far (grows)', make: () => ({ op: 'slotSet', trackId: 'B', slot: 9, patternId: 'P2' }), expect: (s) => s.tracks.B.slots.length === 10 },
  { name: 'placeAdd (track and length filled in)', make: () => ({ op: 'placeAdd', placement: { id: 'L4', patternId: 'P3', startStep: 128 } }),
    expect: (s) => s.placements.L4.trackId === 'A' && s.placements.L4.lengthSteps === 32 },
  { name: 'placeRemove', make: () => ({ op: 'placeRemove', placementId: 'L2' }), expect: (s) => !s.placements.L2 },
  { name: 'placeSet', make: () => ({ op: 'placeSet', placementId: 'L1', changes: { startStep: 16, lengthSteps: 8 } }),
    expect: (s) => s.placements.L1.startStep === 16 && s.placements.L1.lengthSteps === 8 },
  { name: 'placeAdd with an offset, a name and a colour', make: () => ({ op: 'placeAdd', placement: { id: 'L5', patternId: 'P3', startStep: 200, lengthSteps: 5, offsetSteps: 12, name: 'Drop', color: 7 } }),
    expect: (s) => s.placements.L5.offsetSteps === 12 && s.placements.L5.name === 'Drop' && s.placements.L5.color === 7 && s.placements.L5.lengthSteps === 5 },
  { name: 'placeSet offsetSteps (a block trimmed from the left, shorter than a bar)', make: () => ({ op: 'placeSet', placementId: 'L1', changes: { startStep: 6, lengthSteps: 3, offsetSteps: 6 } }),
    expect: (s) => s.placements.L1.startStep === 6 && s.placements.L1.lengthSteps === 3 && s.placements.L1.offsetSteps === 6 },
  { name: 'placeSet patternId (another pattern of the same track)', make: () => ({ op: 'placeSet', placementId: 'L1', changes: { patternId: 'P3' } }),
    expect: (s) => s.placements.L1.patternId === 'P3' && s.placements.L1.trackId === 'A' && s.placements.L1.lengthSteps === 32 },
  { name: 'placeSet name', make: () => ({ op: 'placeSet', placementId: 'L2', changes: { name: 'Intro beat' } }),
    expect: (s) => s.placements.L2.name === 'Intro beat' && s.placements.L2.color === -1 },
  { name: 'placeSet color', make: () => ({ op: 'placeSet', placementId: 'L2', changes: { color: 4 } }),
    expect: (s) => s.placements.L2.color === 4 && s.placements.L2.name === '' },
  { name: 'placeSet everything at once', make: () => ({ op: 'placeSet', placementId: 'L3', changes: { startStep: 40, lengthSteps: 20, offsetSteps: 8, patternId: 'P1', name: 'x', color: 0 } }),
    expect: (s) => JSON.stringify(s.placements.L3) === JSON.stringify({ id: 'L3', patternId: 'P1', trackId: 'A', startStep: 40, lengthSteps: 20, offsetSteps: 8, name: 'x', color: 0 }) },
  { name: 'patternRemove and its restore carry a trimmed, named, coloured block', make: (s) => {
    must(s, { op: 'placeSet', placementId: 'L3', changes: { offsetSteps: 9, name: 'Fill', color: 3, lengthSteps: 7 } });
    return { op: 'patternRemove', patternId: 'P3' };
  }, expect: (s) => !s.placements.L3 },
  { name: 'trackRemove and its restore carry a trimmed, named, coloured block', make: (s) => {
    must(s, { op: 'placeSet', placementId: 'L2', changes: { offsetSteps: 4, name: 'Half', color: 11, lengthSteps: 8 } });
    return { op: 'trackRemove', trackId: 'B' };
  }, expect: (s) => !s.placements.L2 },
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
    { op: 'noteAdd', patternId: 'P1', note: { id: 'n5', start: 0, length: 6, pitch: 70 } },
    { op: 'noteSet', patternId: 'P1', noteId: 'n5', changes: { pitch: 72 } },
    { op: 'trackRemove', trackId: 'B' },
  ] }), expect: (s) => s.bpm === 90 && s.patterns.P1.notes.n5.pitch === 72 && !s.tracks.B },
  { name: 'nested batch', make: () => ({ op: 'batch', edits: [
    { op: 'batch', edits: [{ op: 'trackSet', trackId: 'A', key: 'mute', value: true }] },
    { op: 'patternRemove', patternId: 'P3' },
  ] }), expect: (s) => s.tracks.A.mute && !s.patterns.P3 },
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
  { name: 'trackAdd with slots', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'C', 'x', 0), { slots: ['P1'] }) } },
  { name: 'trackAdd drums with mods', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'drums', 'C', 'x', 0),
    { mods: [{ id: 'q', source: 'lfo1', target: 'osc1.level', amount: 1 }] }) } },
  { name: 'trackAdd over maxTracks (batch rolls back)', edit: { op: 'batch', edits: [
    { op: 'trackAdd', track: createTrack(defs, 'synth', 'C', 'x', 0) },
    { op: 'trackAdd', track: createTrack(defs, 'synth', 'D', 'x', 0) },
    { op: 'trackAdd', track: createTrack(defs, 'synth', 'E', 'x', 0) },
  ] } },
  { name: 'trackAdd mute not boolean', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'C', 'x', 0), { mute: 1 }) } },
  { name: 'trackAdd index as text', edit: { op: 'trackAdd', track: createTrack(defs, 'synth', 'C', 'x', 0), index: '0' } },
  { name: 'trackRemove unknown', edit: { op: 'trackRemove', trackId: 'Z' } },
  { name: 'trackRemove "toString"', edit: { op: 'trackRemove', trackId: 'toString' } },
  { name: 'trackRestore id taken', edit: { op: 'trackRestore', track: createTrack(defs, 'synth', 'A', 'x', 0), index: 0, patterns: [], placements: [] } },
  { name: 'trackRestore pattern of another track', edit: { op: 'trackRestore', track: createTrack(defs, 'synth', 'C', 'x', 0), index: 0,
    patterns: [createPattern('P9', 'A', 'x', 4)], placements: [] } },
  { name: 'trackRestore pattern id taken', edit: { op: 'trackRestore', track: createTrack(defs, 'synth', 'C', 'x', 0), index: 0,
    patterns: [createPattern('P1', 'C', 'x', 4)], placements: [] } },
  { name: 'trackRestore slot of a missing pattern', edit: { op: 'trackRestore', track: Object.assign(createTrack(defs, 'synth', 'C', 'x', 0), { slots: ['P9'] }),
    index: 0, patterns: [], placements: [] } },
  { name: 'trackRestore placement of a missing pattern', edit: { op: 'trackRestore', track: createTrack(defs, 'synth', 'C', 'x', 0), index: 0,
    patterns: [], placements: [{ id: 'L9', patternId: 'P1', trackId: 'C', startStep: 0, lengthSteps: 4 }] } },
  { name: 'trackSet unknown key', edit: { op: 'trackSet', trackId: 'A', key: 'kind', value: 'drums' } },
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
  { name: 'modSet via not a source', edit: { op: 'modSet', trackId: 'A', modId: 'm1', key: 'via', value: 'osc1.level' } },
  { name: 'modSet curve not a number', edit: { op: 'modSet', trackId: 'A', modId: 'm1', key: 'curve', value: 'up' } },
  { name: 'padName on a synth', edit: { op: 'padName', trackId: 'A', pad: 'kick', name: 'Boom' } },
  { name: 'padName unknown pad', edit: { op: 'padName', trackId: 'B', pad: 'gong', name: 'Boom' } },
  { name: 'padName not text', edit: { op: 'padName', trackId: 'B', pad: 'kick', name: 5 } },
  { name: 'modSet bad target', edit: { op: 'modSet', trackId: 'A', modId: 'm1', key: 'target', value: 'amp.attack' } },
  { name: 'lfoSet index out of range', edit: { op: 'lfoSet', trackId: 'A', index: 2, shape: { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } } },
  { name: 'lfoSet index not whole', edit: { op: 'lfoSet', trackId: 'A', index: 0.5, shape: { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } } },
  { name: 'lfoSet one point', edit: { op: 'lfoSet', trackId: 'A', index: 0, shape: { points: [{ x: 0, y: 0 }] } } },
  { name: 'lfoSet x going back', edit: { op: 'lfoSet', trackId: 'A', index: 0, shape: { points: [{ x: 0, y: 0 }, { x: 0.6, y: 1 }, { x: 0.4, y: 0 }, { x: 1, y: 0 }] } } },
  { name: 'lfoSet y missing', edit: { op: 'lfoSet', trackId: 'A', index: 0, shape: { points: [{ x: 0 }, { x: 1, y: 1 }] } } },
  { name: 'lfoSet on drums', edit: { op: 'lfoSet', trackId: 'B', index: 0, shape: { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } } },
  { name: 'fxAdd unknown type', edit: { op: 'fxAdd', trackId: 'B', fx: { id: 'f9', type: 'chorus', on: true, params: {} } } },
  { name: 'fxAdd over maxEffects', edit: { op: 'fxAdd', trackId: 'A', fx: createEffect(defs, 'delay', 'f9') } },
  { name: 'fxAdd id taken in chain', edit: { op: 'fxAdd', trackId: 'master', fx: createEffect(defs, 'delay', 'mf1') } },
  { name: 'fxAdd unknown chain', edit: { op: 'fxAdd', trackId: 'Q', fx: createEffect(defs, 'delay', 'f9') } },
  { name: 'fxAdd on as number', edit: { op: 'fxAdd', trackId: 'B', fx: Object.assign(createEffect(defs, 'delay', 'f9'), { on: 1 }) } },
  { name: 'fxRemove unknown', edit: { op: 'fxRemove', trackId: 'A', fxId: 'f9' } },
  { name: 'fxMove no index', edit: { op: 'fxMove', trackId: 'A', fxId: 'f1' } },
  { name: 'fxSet unknown key', edit: { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'feedback', value: 0.5 } },
  { name: 'fxSet on as number', edit: { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'on', value: 0 } },
  { name: 'fxSet link to its own track', edit: { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'A' } },
  { name: 'fxSet link to a missing track', edit: { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'Z' } },
  { name: 'fxSet link not a string', edit: { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 0 } },
  { name: 'fxSet link to "master"', edit: { op: 'fxSet', trackId: 'master', fxId: 'mf1', key: 'link', value: 'master' } },
  { name: 'fxAdd linked to its own track', edit: { op: 'fxAdd', trackId: 'B', fx: Object.assign(createEffect(defs, 'delay', 'f9'), { link: 'B' }) } },
  { name: 'fxAdd link not a string', edit: { op: 'fxAdd', trackId: 'B', fx: Object.assign(createEffect(defs, 'delay', 'f9'), { link: null }) } },
  { name: 'trackAdd effect linked to itself', edit: { op: 'trackAdd',
    track: Object.assign(createTrack(defs, 'synth', 'C', 'C', 0), { effects: [Object.assign(createEffect(defs, 'delay', 'cf'), { link: 'C' })] }) } },
  { name: 'trackAdd effect linked to a missing track', edit: { op: 'trackAdd',
    track: Object.assign(createTrack(defs, 'synth', 'C', 'C', 0), { effects: [Object.assign(createEffect(defs, 'delay', 'cf'), { link: 'Z' })] }) } },
  { name: 'patchLoad drums param as text', edit: { op: 'patchLoad', trackId: 'B', params: { 'kick.tune': 'low' } } },
  { name: 'patchLoad drums with lfos', edit: { op: 'patchLoad', trackId: 'B', params: {}, lfos: [{ points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }] } },
  { name: 'fxSet NaN', edit: { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'mix', value: NaN } },
  { name: 'patternAdd unknown track', edit: { op: 'patternAdd', pattern: createPattern('P9', 'Q', 'x', 4), slot: -1 } },
  { name: 'patternAdd id taken', edit: { op: 'patternAdd', pattern: createPattern('P1', 'A', 'x', 4), slot: -1 } },
  { name: 'patternAdd slot 128', edit: { op: 'patternAdd', pattern: createPattern('P9', 'A', 'x', 4), slot: 128 } },
  { name: 'patternAdd slot -2', edit: { op: 'patternAdd', pattern: createPattern('P9', 'A', 'x', 4), slot: -2 } },
  { name: 'patternAdd too many notes', edit: { op: 'patternAdd', slot: -1, pattern: { id: 'P9', trackId: 'A', name: 'x', lengthSteps: 16,
    notes: Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => [id, { id, start: 0, length: 6, pitch: 60, vel: 1 }])) } } },
  { name: 'patternAdd note key not its id', edit: { op: 'patternAdd', slot: -1, pattern: { id: 'P9', trackId: 'A', name: 'x', lengthSteps: 16,
    notes: { a: { id: 'b', start: 0, length: 6, pitch: 60, vel: 1 } } } } },
  { name: 'patternAdd over maxPatterns (batch rolls back)', edit: { op: 'batch', edits: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6'].map((id) =>
    ({ op: 'patternAdd', pattern: createPattern(id, 'A', 'x', 4), slot: -1 })) } },
  { name: 'patternRemove unknown', edit: { op: 'patternRemove', patternId: 'P9' } },
  { name: 'patternRestore placement of another pattern', edit: { op: 'patternRestore', pattern: createPattern('P9', 'A', 'x', 4), slot: -1,
    placements: [{ id: 'L9', patternId: 'P1', trackId: 'A', startStep: 0, lengthSteps: 4 }] } },
  { name: 'patternRestore placement id taken', edit: { op: 'patternRestore', pattern: createPattern('P9', 'A', 'x', 4), slot: -1,
    placements: [{ id: 'L1', patternId: 'P9', trackId: 'A', startStep: 0, lengthSteps: 4 }] } },
  { name: 'patternSet unknown key', edit: { op: 'patternSet', patternId: 'P1', key: 'trackId', value: 'B' } },
  { name: 'patternSet lengthSteps as text', edit: { op: 'patternSet', patternId: 'P1', key: 'lengthSteps', value: '16' } },
  { name: 'noteAdd id taken', edit: { op: 'noteAdd', patternId: 'P1', note: { id: 'n1', start: 0, length: 6, pitch: 60 } } },
  { name: 'noteAdd pitch missing', edit: { op: 'noteAdd', patternId: 'P1', note: { id: 'n9', start: 0, length: 6 } } },
  { name: 'noteAdd unknown pattern', edit: { op: 'noteAdd', patternId: 'P9', note: { id: 'n9', start: 0, length: 6, pitch: 60 } } },
  { name: 'noteAdd over maxNotesPerPattern (batch rolls back)', edit: { op: 'batch', edits: ['a', 'b', 'c', 'd', 'e'].map((id) =>
    ({ op: 'noteAdd', patternId: 'P1', note: { id, start: 0, length: 6, pitch: 60 } })) } },
  { name: 'noteRemove unknown', edit: { op: 'noteRemove', patternId: 'P1', noteId: 'n9' } },
  { name: 'noteSet no changes', edit: { op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: {} } },
  { name: 'noteSet unknown key', edit: { op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { id: 'x' } } },
  { name: 'noteSet NaN', edit: { op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { start: 5, vel: NaN } } },
  { name: 'noteSet chance NaN', edit: { op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { chance: NaN } } },
  { name: 'noteSet chance as text', edit: { op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { chance: '0.5' } } },
  { name: 'noteSet repeat as text', edit: { op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { repeat: '2' } } },
  { name: 'noteSet repeat Infinity', edit: { op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { repeat: Infinity } } },
  { name: 'noteAdd chance as text', edit: { op: 'noteAdd', patternId: 'P1', note: { id: 'n9', start: 0, length: 6, pitch: 60, chance: 'often' } } },
  { name: 'noteAdd repeat null', edit: { op: 'noteAdd', patternId: 'P1', note: { id: 'n9', start: 0, length: 6, pitch: 60, repeat: null } } },
  { name: 'trackSet swing as text', edit: { op: 'trackSet', trackId: 'A', key: 'swing', value: '1' } },
  { name: 'trackSet swing NaN', edit: { op: 'trackSet', trackId: 'A', key: 'swing', value: NaN } },
  { name: 'trackAdd swing as text', edit: { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'C', 'x', 0), { swing: 'lots' }) } },
  { name: 'songSet swing as text', edit: { op: 'songSet', key: 'swing', value: '0.5' } },
  { name: 'rowSet unknown pattern', edit: { op: 'rowSet', patternId: 'P9', pitch: 36, steps: 3 } },
  { name: 'rowSet no pitch', edit: { op: 'rowSet', patternId: 'P2', steps: 3 } },
  { name: 'rowSet pitch not whole', edit: { op: 'rowSet', patternId: 'P2', pitch: 36.5, steps: 3 } },
  { name: 'rowSet pitch as text', edit: { op: 'rowSet', patternId: 'P2', pitch: '36', steps: 3 } },
  { name: 'rowSet pitch that is not a pad', edit: { op: 'rowSet', patternId: 'P2', pitch: 60, steps: 3 } },
  { name: 'rowSet pitch 128 on a synth', edit: { op: 'rowSet', patternId: 'P1', pitch: 128, steps: 3 } },
  { name: 'rowSet no steps', edit: { op: 'rowSet', patternId: 'P2', pitch: 36 } },
  { name: 'rowSet steps as text', edit: { op: 'rowSet', patternId: 'P2', pitch: 36, steps: '3' } },
  { name: 'rowSet steps NaN', edit: { op: 'rowSet', patternId: 'P2', pitch: 36, steps: NaN } },
  { name: 'patternAdd rowSteps not an object', edit: { op: 'patternAdd', slot: -1, pattern: Object.assign(createPattern('P9', 'B', 'x', 4), { rowSteps: [3] }) } },
  { name: 'patternAdd rowSteps for a pitch that is not a pad', edit: { op: 'patternAdd', slot: -1, pattern: Object.assign(createPattern('P9', 'B', 'x', 4), { rowSteps: { 60: 3 } }) } },
  { name: 'patternAdd rowSteps key not a plain whole number', edit: { op: 'patternAdd', slot: -1, pattern: Object.assign(createPattern('P9', 'B', 'x', 4), { rowSteps: { '036': 3 } }) } },
  { name: 'patternAdd rowSteps value as text', edit: { op: 'patternAdd', slot: -1, pattern: Object.assign(createPattern('P9', 'B', 'x', 4), { rowSteps: { 36: 'three' } }) } },
  { name: 'slotSet pattern of another track', edit: { op: 'slotSet', trackId: 'A', slot: 1, patternId: 'P2' } },
  { name: 'slotSet slot -1', edit: { op: 'slotSet', trackId: 'A', slot: -1, patternId: 'P1' } },
  { name: 'slotSet unknown pattern', edit: { op: 'slotSet', trackId: 'A', slot: 1, patternId: 'P9' } },
  { name: 'placeAdd unknown pattern', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P9', startStep: 0 } } },
  { name: 'placeAdd wrong track', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', trackId: 'B', startStep: 0 } } },
  { name: 'placeAdd id taken', edit: { op: 'placeAdd', placement: { id: 'L1', patternId: 'P1', startStep: 0 } } },
  { name: 'placeAdd no startStep', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1' } } },
  { name: 'placeRemove unknown', edit: { op: 'placeRemove', placementId: 'L9' } },
  { name: 'placeSet no changes', edit: { op: 'placeSet', placementId: 'L1', changes: {} } },
  { name: 'placeSet unknown key', edit: { op: 'placeSet', placementId: 'L1', changes: { trackId: 'B' } } },
  { name: 'placeSet one bad key among good ones', edit: { op: 'placeSet', placementId: 'L1', changes: { startStep: 4, id: 'L9' } } },
  { name: 'placeSet patternId of another track', edit: { op: 'placeSet', placementId: 'L1', changes: { patternId: 'P2' } } },
  { name: 'placeSet patternId unknown', edit: { op: 'placeSet', placementId: 'L1', changes: { patternId: 'P9' } } },
  { name: 'placeSet patternId not text', edit: { op: 'placeSet', placementId: 'L1', changes: { patternId: 3 } } },
  { name: 'placeSet patternId "" ', edit: { op: 'placeSet', placementId: 'L1', changes: { patternId: '' } } },
  { name: 'placeSet offsetSteps as text', edit: { op: 'placeSet', placementId: 'L1', changes: { offsetSteps: '4' } } },
  { name: 'placeSet offsetSteps NaN', edit: { op: 'placeSet', placementId: 'L1', changes: { offsetSteps: NaN } } },
  { name: 'placeSet name not text', edit: { op: 'placeSet', placementId: 'L1', changes: { name: 5 } } },
  { name: 'placeSet color as text', edit: { op: 'placeSet', placementId: 'L1', changes: { color: 'red' } } },
  { name: 'placeSet a good change with a bad patternId (nothing changes)', edit: { op: 'placeSet', placementId: 'L1', changes: { startStep: 48, patternId: 'P2' } } },
  { name: 'placeAdd offsetSteps as text', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', startStep: 0, offsetSteps: 'x' } } },
  { name: 'placeAdd name not text', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', startStep: 0, name: 7 } } },
  { name: 'placeAdd color as text', edit: { op: 'placeAdd', placement: { id: 'L9', patternId: 'P1', startStep: 0, color: 'x' } } },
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
    { op: 'noteAdd', patternId: 'P1', note: { id: 'x', start: 0, length: 6, pitch: 60 } },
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
  r.check('param without id skipped, repeated id kept once', () => defs.synth.params.length === 6);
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
  r.check('createSong is the current format (3) and empty', () => {
    const s = createSong(defs);
    return FORMAT === 3 && s.format === FORMAT && s.trackOrder.length === 0 && s.master.effects.length === 0 && s.bpm === 120 && s.swing === 0 &&
      JSON.stringify(s.markers) === '{}' && JSON.stringify(s.placements) === '{}';
  });
  r.check('new tracks, patterns and notes carry the sequencer defaults', () => {
    const t = createTrack(defs, 'drums', 'x', 'X', 3);
    const p = createPattern('p', 'x', 'P', 16);
    return t.swing === 1 && DEFAULTS.trackSwing === 1 && DEFAULTS.noteChance === 1 && DEFAULTS.noteRepeat === 1 &&
      JSON.stringify(p.rowSteps) === '{}' && RANGES.swing.max === 1 && RANGES.repeat.min === 1 && RANGES.repeat.max === 4 &&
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
    return Object.keys(t.params).length === 6 && t.lfos.length === 2 &&
      JSON.stringify(t.lfos[0].points) === '[{"x":0,"y":0,"curve":0},{"x":0.5,"y":1,"curve":0},{"x":1,"y":0,"curve":0}]' &&
      t.mods.length === 0 && t.effects.length === 0 && t.slots.length === 0;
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
  r.check('createEffect has link ""', () => createEffect(defs, 'delay', 'x').link === '' && createEffect(defs, 'nope', 'x') === null);
  r.check('step on a number param is passed through by buildDefs', () => {
    const d = buildDefs({ synthParams: { params: [{ id: 'u', kind: 'number', min: 1, max: 16, default: 1, step: 1 }, { id: 'v', kind: 'number' }] } });
    return d.synth.byId.u.step === 1 && d.synth.byId.v.step === undefined;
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
    must(s, { op: 'noteAdd', patternId: 'P1', note: { id: 'c1', start: -50, length: 0, pitch: 300, vel: 4 } });
    must(s, { op: 'noteAdd', patternId: 'P2', note: { id: 'c2', start: 10.6, length: 6, pitch: 99, vel: 1 } });
    must(s, { op: 'modSet', trackId: 'A', modId: 'm1', key: 'amount', value: 5 });
    must(s, { op: 'placeSet', placementId: 'L1', changes: { lengthSteps: -4 } });
    must(s, { op: 'songSet', key: 'name', value: 'x'.repeat(200) });
    must(s, { op: 'trackSet', trackId: 'A', key: 'swing', value: 5 });
    must(s, { op: 'trackSet', trackId: 'B', key: 'swing', value: -5 });
    must(s, { op: 'noteAdd', patternId: 'P1', note: { id: 'c3', start: 0, length: 6, pitch: 60, chance: 7, repeat: 99 } });
    must(s, { op: 'noteAdd', patternId: 'P1', note: { id: 'c4', start: 0, length: 6, pitch: 60, chance: -7, repeat: -2 } });
    must(s, { op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { chance: 1.5, repeat: 2.6 } });
    must(s, { op: 'rowSet', patternId: 'P2', pitch: 36, steps: 99999 });
    must(s, { op: 'rowSet', patternId: 'P2', pitch: 37, steps: 2.4 });
    const n1 = s.patterns.P1.notes.c1;
    const n2 = s.patterns.P2.notes.c2;
    const c3 = s.patterns.P1.notes.c3;
    const c4 = s.patterns.P1.notes.c4;
    ok(s.tracks.A.swing === 1 && s.tracks.B.swing === 0, 'track swing');
    ok(c3.chance === 1 && c3.repeat === 4 && c4.chance === 0 && c4.repeat === 1, 'note chance and repeat');
    ok(s.patterns.P1.notes.n1.chance === 1 && s.patterns.P1.notes.n1.repeat === 3, 'noteSet chance and repeat');
    ok(s.patterns.P2.rowSteps['36'] === 1024 && s.patterns.P2.rowSteps['37'] === 2, 'row steps');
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
    must(s, { op: 'noteAdd', patternId: 'P1', note });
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
    undo.patterns[0].notes = {};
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

  r.check('an old song effect without link still works (fxSet, fxRemove + undo, trackRemove)', () => {
    const s = makeBase();
    delete s.tracks.A.effects[0].link;
    delete s.master.effects[0].link;
    const u1 = must(s, { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'mix', value: 0.5 });
    must(s, u1);
    const u2 = must(s, { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'B' });
    ok(u2.value === '', 'old link not read as ""');
    const u3 = must(s, { op: 'fxRemove', trackId: 'master', fxId: 'mf1' });
    must(s, u3);
    ok(s.master.effects[0].link === '', 'restored effect has no link ""');
    must(s, { op: 'trackRemove', trackId: 'B' });
    return s.tracks.A.effects[0].link === '';
  });
  r.check('trackRemove with links, through the store: undo and redo give back the hashes', () => {
    const st = createStore({ song: makeBase(), defs });
    st.request({ op: 'fxSet', trackId: 'A', fxId: 'f2', key: 'link', value: 'B' });
    st.request({ op: 'fxSet', trackId: 'master', fxId: 'mf1', key: 'link', value: 'B' });
    const h0 = hashSong(st.song);
    st.request({ op: 'trackRemove', trackId: 'B' });
    const h1 = hashSong(st.song);
    ok(st.undo() && hashSong(st.song) === h0, 'undo');
    ok(st.song.tracks.A.effects[1].link === 'B' && st.song.master.effects[0].link === 'B', 'links not back');
    ok(st.redo() && hashSong(st.song) === h1, 'redo');
    return true;
  });

  // ---- 2. Edits that must be refused
  r.group = '2. Invalid edits are refused with no change';
  for (const c of BAD_CASES) {
    r.check(c.name, () => {
      const s = makeBase();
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
  r.check('recorded.json loaded, at least 60 edits', () => recorded !== null && Array.isArray(recorded.edits) && recorded.edits.length >= 60 ||
    'recorded.json missing or too short');
  r.check('replay from an empty song gives the recorded hash', () => {
    ok(recorded !== null, 'no recording');
    const s = createSong(defs);
    for (let i = 0; i < recorded.edits.length; i++) {
      ok(applyEdit(s, clone(recorded.edits[i]), defs) !== null, 'edit ' + i + ' refused: ' + JSON.stringify(recorded.edits[i]).slice(0, 100));
    }
    const h = hashSong(s);
    return h === recorded.hash || 'got ' + h + ', recorded ' + recorded.hash;
  });
  r.check('recording covers every op', () => {
    ok(recorded !== null, 'no recording');
    const seen = {};
    const walk = (e) => { seen[e.op] = true; if (e.op === 'batch') e.edits.forEach(walk); };
    recorded.edits.forEach(walk);
    const missing = Object.keys(OP).filter((op) => !seen[op]);
    return missing.length === 0 || 'not in the recording: ' + missing.join(', ');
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
    must(b, { op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { vel: 0.81 } });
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
    st.request({ op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { start: 6 } }, { gesture: 'move' });
    st.request({ op: 'noteSet', patternId: 'P1', noteId: 'n2', changes: { start: 54 } }, { gesture: 'move' });
    st.request({ op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { start: 12 } }, { gesture: 'move' });
    st.request({ op: 'noteAdd', patternId: 'P1', note: { id: 'z', start: 0, length: 6, pitch: 1 } }, { gesture: 'move' });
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
      { op: 'noteAdd', patternId: 'P1', note: { id: 'q', start: 0, length: 6, pitch: 50 } },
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
  r.check('undo of something a friend removed is skipped quietly', () => {
    const st = createStore({ song: makeBase(), defs });
    st.request({ op: 'songSet', key: 'name', value: 'mine' });
    st.request({ op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { pitch: 61 } });
    ok(st.applyRemote({ op: 'patternRemove', patternId: 'P1' }), 'remote refused');
    const h = hashSong(st.song);
    ok(st.undo(), 'undo did nothing');
    // The note step was skipped; the name step was undone.
    ok(st.song.name === 'New song' && !st.song.patterns.P1, 'wrong step undone');
    ok(st.undo() === false, 'skipped step still there');
    return h !== hashSong(st.song);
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
    st.request({ op: 'noteAdd', patternId: 'P1', note: { id: 'w', start: 0, length: 6, pitch: 70 } });
    return st.song.patterns.P1.notes.w.pitch === 70;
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
    must(s, { op: 'noteAdd', patternId: 'P1', note: { id: 'p1-41', start: 0, length: 6, pitch: 60 } });
    st.replace(s);
    return st.newId() === 'p1-42';
  });

  // ---- 6. Session
  r.group = '6. Session';
  r.check('a new session is stopped, jam mode, nothing launched', () => {
    const s = createSession();
    return s.playing === false && s.mode === 'jam' && s.fromStep === 0 && Object.keys(s.launched).length === 0 && s.loop.on === false;
  });
  r.check('play, seek, launch, stop', () => {
    const s = createSession();
    ok(applySession(s, { op: 'play', mode: 'song', fromStep: 32 }), 'play');
    ok(s.playing && s.mode === 'song' && s.fromStep === 32, 'play state');
    ok(applySession(s, { op: 'seek', step: 64.4 }) && s.fromStep === 64, 'seek');
    ok(applySession(s, { op: 'launch', trackId: 'A', patternId: 'P1', atStep: 16 }), 'launch');
    ok(s.launched.A.patternId === 'P1' && s.launched.A.atStep === 16, 'launch state');
    ok(applySession(s, { op: 'launch', trackId: 'A', patternId: '', atStep: 32 }), 'launch "" refused');
    ok(s.launched.A.patternId === '' && s.launched.A.atStep === 32, 'launch "" should stop the track at atStep');
    ok(applySession(s, { op: 'launch', trackId: 'C', patternId: '' }) && s.launched.C.atStep === 0, 'launch "" without atStep');
    ok(applySession(s, { op: 'launch', trackId: 'B', patternId: 'P2', atStep: 0 }), 'launch 2');
    ok(applySession(s, { op: 'stop' }) && !s.playing && Object.keys(s.launched).length === 0, 'stop');
    return true;
  });
  r.check('mode: new session is jam, play sets jam or song, and nothing else is added', () => {
    const s = createSession();
    ok(Object.keys(s).sort().join() === 'fromStep,launched,loop,mode,playing', 'session fields: ' + Object.keys(s).join());
    ok(applySession(s, { op: 'play', mode: 'song', fromStep: 0 }) && s.mode === 'song', 'song');
    ok(applySession(s, { op: 'play', mode: 'jam' }) && s.mode === 'jam' && s.fromStep === 0, 'jam');
    ok(applySession(s, { op: 'stop' }) && s.mode === 'jam', 'stop keeps the mode');
    return Object.keys(s).sort().join() === 'fromStep,launched,loop,mode,playing';
  });
  r.check('loopSet keeps end after start', () => {
    const s = createSession();
    ok(applySession(s, { op: 'loopSet', on: true, startStep: 32, endStep: 16 }), 'refused');
    return s.loop.on === true && s.loop.startStep === 32 && s.loop.endStep === 33;
  });
  r.check('invalid session ops are refused with no change', () => {
    const bad = [
      null, {}, { op: 'rewind' }, { op: 'play', mode: 'disco', fromStep: 0 }, { op: 'play', mode: 'jam', fromStep: NaN },
      { op: 'launch', trackId: '', patternId: 'P1', atStep: 0 }, { op: 'launch', trackId: 'A', patternId: 'P1', atStep: 'soon' },
      { op: 'launch', trackId: 'A', patternId: 5, atStep: 0 }, { op: 'seek', step: undefined }, { op: 'loopSet', on: 1, startStep: 0, endStep: 16 },
      { op: 'loopSet', on: true, startStep: 0 },
    ];
    for (const op of bad) {
      const s = createSession();
      applySession(s, { op: 'launch', trackId: 'A', patternId: 'P1', atStep: 16 });
      const before = JSON.stringify(s);
      ok(applySession(s, op) === false, 'accepted: ' + JSON.stringify(op));
      ok(JSON.stringify(s) === before, 'changed by: ' + JSON.stringify(op));
    }
    return true;
  });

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
    return log.join() === 'L:play:true,S:play' || log.join();
  });
  r.check('guest (forward): request is checked and sent, not applied; it applies when it comes back', () => {
    const ss = createSessionStore();
    ss.setForward(true);
    const sent = [];
    const heard = [];
    ss.onLocalOp = (op) => sent.push(op.op);
    ss.subscribe((op, m) => heard.push(op.op + ':' + m.local + ':' + m.from));
    ok(ss.request({ op: 'launch', trackId: 'A', patternId: 'P1', atStep: 16 }), 'refused');
    ok(!ss.session.launched.A, 'applied too early');
    ok(ss.request({ op: 'seek', step: 'x' }) === false && sent.length === 1, 'bad op sent');
    ok(ss.applyRemote({ op: 'launch', trackId: 'A', patternId: 'P1', atStep: 16 }, { from: 'g1', local: true }), 'remote refused');
    ok(ss.session.launched.A.patternId === 'P1', 'not applied on return');
    return heard.join() === 'launch:true:g1' || heard.join();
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
    g.st.request({ op: 'noteAdd', patternId: 'P1', note: { id: 'g1-1', start: 0, length: 6, pitch: 70 } });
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
    g.st.request({ op: 'noteAdd', patternId: 'P1', note: { id: 'g1-1', start: 0, length: 6, pitch: 70 } });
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
    must(s, { op: 'noteAdd', patternId: 'P1', note: { id: 'g2-7', start: 0, length: 6, pitch: 60 } });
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
  const friendNote = { op: 'noteAdd', patternId: 'P1', note: { id: 'f1', start: 12, length: 6, pitch: 72, vel: 1 } };
  r.check('undo of a track delete keeps the note a friend added to it in the same moment', () => {
    const { host } = undoAfterFriend({ op: 'trackRemove', trackId: 'A' }, friendNote);
    return !!host.tracks.A && !!host.patterns.P1 && !!host.patterns.P1.notes.f1;
  });
  r.check('undo of a pattern delete keeps the friend\'s note', () => {
    const { host } = undoAfterFriend({ op: 'patternRemove', patternId: 'P1' }, friendNote);
    return !!host.patterns.P1 && !!host.patterns.P1.notes.f1 && !!host.placements.L1;
  });
  r.check('undo of a patch load keeps the friend\'s knob change made just before it', () => {
    const { host } = undoAfterFriend({ op: 'patchLoad', trackId: 'A', params: { 'osc1.level': 0.1 } },
      { op: 'paramSet', trackId: 'A', param: 'filter1.cutoff', value: 900 });
    return host.tracks.A.params['filter1.cutoff'] === 900 && host.tracks.A.params['osc1.level'] === 0.8 && host.tracks.A.mods.length === 1;
  });
  r.check('undo of a note delete keeps the friend\'s change to that note', () => {
    const { host } = undoAfterFriend({ op: 'noteRemove', patternId: 'P1', noteId: 'n1' },
      { op: 'noteSet', patternId: 'P1', noteId: 'n1', changes: { pitch: 70 } });
    return host.patterns.P1.notes.n1 && host.patterns.P1.notes.n1.pitch === 70;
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
    g.st.request({ op: 'noteAdd', patternId: 'P1', note: { id: 'g1-1', start: 0, length: 6, pitch: 70 } });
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
    for (let i = 0; i < 3; i++) ok(st.request({ op: 'noteAdd', patternId: 'P1', note: { id: st.newId(), start: i, length: 6, pitch: 60 } }), 'add');
    ok(st.request({ op: 'noteRemove', patternId: 'P1', noteId: 'h-3' }), 'remove'); // h-3 now lives only in the undo stack
    st.setPlayerTag('p');
    // Coming back to 'h' must not hand out h-3 again.
    st.setPlayerTag('h');
    return st.newId() === 'h-4';
  });
  r.check('session ops go out complete: play without fromStep gets it filled in', () => {
    const ss = createSessionStore();
    ss.request({ op: 'seek', step: 24 });
    const sent = [];
    ss.onLocalOp = (op) => sent.push(op);
    ss.request({ op: 'play', mode: 'jam' });
    ss.setForward(true);
    ss.request({ op: 'launch', trackId: 'A', patternId: '' });
    return sent[0].fromStep === 24 && sent[1].atStep === 0 || JSON.stringify(sent);
  });
  r.check('replace(session, { position }) hands the position to listeners without changing the session', () => {
    const ss = createSessionStore();
    let meta = null;
    ss.subscribe((op, m) => { meta = m; });
    const s = createSession();
    applySession(s, { op: 'play', mode: 'jam', fromStep: 16 });
    const h = hashValue(s);
    ss.replace(s, { position: 77.5 });
    return meta.position === 77.5 && meta.replace === true && hashValue(ss.session) === h && ss.session.fromStep === 16;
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

  // ---- 9. cleanSong (opening songs from files, the browser, a host)
  r.group = '9. cleanSong';
  /**
   * A rich song: the base plus links, a drawn LFO, an effect switched off, drum notes, a muted track.
   * @returns {Object}
   */
  const rich = () => {
    const s = makeBase();
    must(s, { op: 'fxSet', trackId: 'A', fxId: 'f2', key: 'link', value: 'B' });
    must(s, { op: 'fxSet', trackId: 'master', fxId: 'mf1', key: 'link', value: 'A' });
    must(s, { op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'on', value: false });
    must(s, { op: 'lfoSet', trackId: 'A', index: 1, shape: { points: [{ x: 0, y: 1, curve: 0.5 }, { x: 0.3, y: 0.2, curve: -1 }, { x: 1, y: 0.7, curve: 0 }] } });
    must(s, { op: 'noteAdd', patternId: 'P2', note: { id: 'd2', start: 24, length: 6, pitch: 37, vel: 0.5 } });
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
  r.check('a pattern of a missing track is left out, with its placements', () => {
    const s = cleanAfter((raw) => {
      raw.patterns.PX = { id: 'PX', trackId: 'ZZ', name: 'x', lengthSteps: 16, notes: {} };
      raw.placements.LX = { id: 'LX', patternId: 'PX', trackId: 'ZZ', startStep: 0, lengthSteps: 16 };
    });
    return !s.patterns.PX && !s.placements.LX && !!s.patterns.P1;
  });
  r.check('placements: of a missing pattern left out; a wrong trackId is put right', () => {
    const s = cleanAfter((raw) => {
      raw.placements.LX = { id: 'LX', patternId: 'nope', startStep: 0, lengthSteps: 16 };
      raw.placements.L1.trackId = 'B';
    });
    return !s.placements.LX && s.placements.L1.trackId === 'A';
  });
  r.check('slots pointing at a missing pattern or another track\'s pattern are emptied', () => {
    const s = cleanAfter((raw) => { raw.tracks.A.slots = ['P1', 'nope', 'P2', 'P3', 42, '']; });
    return s.tracks.A.slots.join() === 'P1,,,P3' || s.tracks.A.slots.join();
  });
  r.check('a sidechain link to a missing track becomes ""; good links stay', () => {
    const s = cleanAfter((raw) => { raw.tracks.A.effects[0].link = 'ZZ'; });
    return s.tracks.A.effects[0].link === '' && s.tracks.A.effects[1].link === 'B' && s.master.effects[0].link === 'A';
  });
  r.check('notes: bad values clamped, a note with a broken start left out, key wins over a wrong id', () => {
    const s = cleanAfter((raw) => {
      raw.patterns.P1.notes.n1.pitch = 400;
      raw.patterns.P1.notes.n2.start = 'soon';
      raw.patterns.P1.notes.k9 = { id: 'other', start: 0, length: 6, pitch: 60, vel: 1 };
      raw.patterns.P2.notes.d1.pitch = 90;
    });
    const n = s.patterns.P1.notes;
    return n.n1.pitch === 127 && !n.n2 && n.k9 && n.k9.id === 'k9' && s.patterns.P2.notes.d1.pitch === 37 || JSON.stringify(n);
  });
  r.check('mods: one with an unknown source is left out, the rest kept', () => {
    const s = cleanAfter((raw) => { raw.tracks.A.mods.push({ id: 'm9', source: 'moon', target: 'osc1.level', amount: 1 }, { id: 'm8', source: 'env2', target: 'osc1.level', amount: 9 }); });
    return s.tracks.A.mods.map((m) => m.id + ':' + m.amount).join() === 'm1:0.5,m8:1' || JSON.stringify(s.tracks.A.mods);
  });
  r.check('a broken LFO shape falls back to the default; missing LFOs are filled in', () => {
    const s = cleanAfter((raw) => { raw.tracks.A.lfos = [{ points: [{ x: 0.5, y: 0 }] }]; });
    return s.tracks.A.lfos.length === 2 && s.tracks.A.lfos[0].points.length === 3 && s.tracks.A.lfos[1].points[1].y === 1;
  });
  r.check('an effect of an unknown type is left out, the others kept', () => {
    const s = cleanAfter((raw) => { raw.tracks.A.effects.splice(1, 0, { id: 'fz', type: 'warp-drive', on: true, params: {} }); });
    return s.tracks.A.effects.map((f) => f.id).join() === 'f1,f2' && s.tracks.A.effects[0].on === false;
  });
  r.check('limits hold: extra tracks and extra notes are left out', () => {
    const s = cleanAfter((raw) => {
      for (const id of ['T3', 'T4', 'T5']) { raw.tracks[id] = createTrack(defs, 'synth', id, id, 0); raw.trackOrder.push(id); }
      for (let i = 0; i < 9; i++) raw.patterns.P1.notes['x' + i] = { id: 'x' + i, start: i, length: 6, pitch: 60, vel: 1 };
    });
    return s.trackOrder.length === 4 && s.trackOrder.join() === 'A,B,T3,T4' && Object.keys(s.patterns.P1.notes).length === 6;
  });
  r.check('track order: unknown and repeated ids ignored, a forgotten track added at the end', () => {
    const s = cleanAfter((raw) => { raw.trackOrder = ['B', 'ghost', 'B', 7]; });
    return s.trackOrder.join() === 'B,A' || s.trackOrder.join();
  });
  r.check('a track of an unknown kind is left out, with its patterns and placements', () => {
    const s = cleanAfter((raw) => { raw.tracks.A.kind = 'theremin'; });
    return !s.tracks.A && !s.patterns.P1 && !s.patterns.P3 && !s.placements.L1 && !!s.tracks.B && s.master.effects[0].link === '';
  });
  r.check('song settings of the wrong type get defaults; strange keys are ignored', () => {
    const s = cleanAfter((raw) => { raw.bpm = '140'; raw.name = 5; raw.extra = { evil: true }; raw.tracks.A.secret = 1; });
    return s.bpm === 120 && s.name === 'New song' && !('extra' in s) && !('secret' in s.tracks.A) && s.swing === 0.3;
  });
  r.check('formats: newer refused, broken refused, missing taken as 1', () => {
    const raw = clone(rich());
    ok(cleanSong(Object.assign(clone(raw), { format: FORMAT + 1 }), defs) === null, 'newer accepted');
    ok(songFormatOf(Object.assign(clone(raw), { format: FORMAT + 1 })) === FORMAT + 1, 'songFormatOf');
    ok(cleanSong(Object.assign(clone(raw), { format: 0 }), defs) === null, 'format 0 accepted');
    ok(cleanSong(Object.assign(clone(raw), { format: '1' }), defs) === null, 'format "1" accepted');
    // No format at all means format 1: it goes through the same upgrade as a format 1 song.
    const noFormat = clone(raw);
    delete noFormat.format;
    const asOne = Object.assign(clone(raw), { format: 1 });
    return songFormatOf(noFormat) === 1 && hashSong(cleanSong(noFormat, defs)) === hashSong(cleanSong(asOne, defs));
  });
  r.check('garbage never throws (and never gives a song that is not shaped like one)', () => {
    const tricky = {};
    Object.defineProperty(tricky, 'tracks', { get() { throw new Error('boom'); }, enumerable: true });
    let deep = {};
    for (let i = 0; i < 2000; i++) deep = { tracks: deep, trackOrder: [] };
    const junk = [null, undefined, 5, 'song', [], {}, { tracks: 5, trackOrder: [] }, { tracks: {}, trackOrder: 'A' }, tricky, deep,
      { format: 1, tracks: { A: null, B: 7, C: [], D: { kind: 'synth', params: null, mods: 'x', lfos: 5, effects: {}, slots: 'P' } },
        trackOrder: ['A', 'D'], patterns: [], placements: null, master: 3 }];
    for (const j of junk) {
      const out = cleanSong(j, defs);
      if (out !== null && (!Array.isArray(out.trackOrder) || out.format !== FORMAT)) return 'bad output for ' + String(j);
    }
    const last = cleanSong(junk[junk.length - 1], defs);
    return last !== null && last.trackOrder.join() === 'D' && cleanSong(tricky, defs) === null;
  });
  r.check('a huge crafted song (100k tracks, 300k notes, 200k placements, 100k effects) is cut to the limits quickly', () => {
    const raw = clone(rich());
    for (let i = 0; i < 100000; i++) raw.tracks['x' + i] = { kind: 'synth' };
    raw.trackOrder = Object.keys(raw.tracks).concat(Object.keys(raw.tracks));
    for (let i = 0; i < 300000; i++) raw.patterns.P1.notes['k' + i] = { start: i % 300, length: 6, pitch: 60 };
    for (let i = 0; i < 200000; i++) raw.placements['q' + i] = { patternId: 'P1', startStep: i % 1000, lengthSteps: 4 };
    for (let i = 0; i < 100000; i++) raw.master.effects.push({ id: 'e' + i, type: 'delay', on: true, params: {} });
    const t0 = performance.now();
    const s = cleanSong(raw, defs);
    const ms = performance.now() - t0;
    ok(s !== null, 'refused');
    ok(s.trackOrder.length === defs.limits.maxTracks && Object.keys(s.patterns.P1.notes).length === defs.limits.maxNotesPerPattern, 'limits');
    ok(s.master.effects.length === defs.limits.maxEffects, 'effects ' + s.master.effects.length);
    return ms < 3000 || 'took ' + Math.round(ms) + ' ms';
  });
  r.check('cleanSession: a valid session keeps its hash; junk is repaired or refused', () => {
    const s = createSession();
    applySession(s, { op: 'play', mode: 'song', fromStep: 32 });
    applySession(s, { op: 'launch', trackId: 'A', patternId: 'P1', atStep: 16 });
    applySession(s, { op: 'launch', trackId: 'B', patternId: '', atStep: 48 });
    applySession(s, { op: 'loopSet', on: true, startStep: 16, endStep: 80 });
    ok(hashValue(cleanSession(clone(s))) === hashValue(s), 'playing session changed');
    const quiet = createSession();
    ok(hashValue(cleanSession(clone(quiet))) === hashValue(quiet), 'new session changed');
    ok(cleanSession(null) === null && cleanSession(5) === null, 'junk accepted');
    const fixed = cleanSession({ playing: 'yes', mode: 'disco', fromStep: -5, launched: { A: { patternId: 7 }, B: 3 }, loop: { on: true, startStep: 10, endStep: 2 } });
    return fixed !== null && fixed.playing === false && Object.keys(fixed.launched).length === 0 && fixed.loop.endStep === 11 || JSON.stringify(fixed);
  });

  // ---- 10. Sequencer features: swing shares, chance, repeat, row lengths
  r.group = '10. Sequencer features (swing, chance, repeat, row lengths)';
  /**
   * The rich song as a format 1 file would hold it: no track swing, no chance or repeat on notes,
   * no rowSteps on patterns, and swing as "steps late" (0..0.75).
   * @param {number} oldSwing
   * @returns {any}
   */
  const oldSong = (oldSwing) => {
    const raw = clone(rich());
    raw.format = 1;
    raw.swing = oldSwing;
    for (const id of Object.keys(raw.tracks)) delete raw.tracks[id].swing;
    for (const pid of Object.keys(raw.patterns)) {
      delete raw.patterns[pid].rowSteps;
      for (const nid of Object.keys(raw.patterns[pid].notes)) { delete raw.patterns[pid].notes[nid].chance; delete raw.patterns[pid].notes[nid].repeat; }
    }
    return raw;
  };
  r.check('a format 1 song opens: every new field gets the value that changes nothing', () => {
    const s = cleanSong(oldSong(0), defs);
    ok(s !== null && s.format === FORMAT && s.swing === 0, 'song');
    for (const id of s.trackOrder) ok(s.tracks[id].swing === 1, 'track swing of ' + id);
    for (const pid of Object.keys(s.patterns)) {
      ok(JSON.stringify(s.patterns[pid].rowSteps) === '{}', 'rowSteps of ' + pid);
      for (const nid of Object.keys(s.patterns[pid].notes)) {
        const n = s.patterns[pid].notes[nid];
        ok(n.chance === 1 && n.repeat === 1, 'note ' + nid);
      }
    }
    // Apart from the new fields it is the same song: the same as the rich song with swing 0.
    const want = rich();
    must(want, { op: 'songSet', key: 'swing', value: 0 });
    return hashSong(s) === hashSong(want);
  });
  r.check('a format 1 song keeps its swing: the off 16ths are exactly as late as before', () => {
    for (const old of [0.05, 0.2, 1 / 3, 0.1234]) {
      const s = cleanSong(oldSong(old), defs);
      ok(s !== null, 'refused');
      const late = swingDelaySteps(s, 'A', defs);
      ok(Math.abs(late - old) < 1e-12, 'old swing ' + old + ' now plays ' + late + ' steps late');
    }
    // More than today's full swing (never reachable from the screens) becomes full swing.
    const most = cleanSong(oldSong(0.75), defs);
    return most.swing === 1 && Math.abs(swingDelaySteps(most, 'A', defs) - defs.limits.swingMaxSteps) < 1e-12;
  });
  r.check('the upgrade step does not change what it is given, and junk swing becomes 0', () => {
    const raw = oldSong(0.2);
    const before = JSON.stringify(raw);
    const up = UPGRADES[1](raw, defs);
    ok(JSON.stringify(raw) === before && up !== raw && up.format === 2, 'changed its input');
    return UPGRADES[1]({ swing: 'x' }, defs).swing === 0 && UPGRADES[1]({ swing: -3 }, defs).swing === 0 && UPGRADES[1]({}, defs).swing === 0;
  });
  r.check('a format 1 song comes all the way up to the current format', () => {
    const s = cleanSong(oldSong(0.2), defs);
    return s !== null && s.format === FORMAT && JSON.stringify(s.markers) === '{}' && s.placements.L1.offsetSteps === 0;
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
  r.check('rowLengthSteps / hasRowLength: own length when set and shorter, else the pattern length', () => {
    const s = makeBase();
    const p = s.patterns.P2;
    ok(rowLengthSteps(p, 36) === 16 && hasRowLength(p, 36) === false, 'unset');
    must(s, { op: 'rowSet', patternId: 'P2', pitch: 36, steps: 3 });
    must(s, { op: 'rowSet', patternId: 'P2', pitch: 37, steps: 40 });
    ok(rowLengthSteps(p, 36) === 3 && hasRowLength(p, 36) === true, 'set');
    ok(rowLengthSteps(p, 37) === 16 && hasRowLength(p, 37) === true, 'longer than the pattern');
    must(s, { op: 'patternSet', patternId: 'P2', key: 'lengthSteps', value: 64 });
    ok(rowLengthSteps(p, 37) === 40, 'the kept length comes back when the pattern grows');
    must(s, { op: 'rowSet', patternId: 'P2', pitch: 36, steps: 0 });
    // An old pattern object without rowSteps at all must not throw.
    return rowLengthSteps(p, 36) === 64 && hasRowLength(p, 36) === false && rowLengthSteps({ lengthSteps: 8, notes: {} }, 36) === 8;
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
      raw.patterns.P1.notes.n1.chance = 3;
      raw.patterns.P1.notes.n1.repeat = 9.7;
      raw.patterns.P1.notes.n2.chance = 'maybe';
      raw.patterns.P1.notes.n2.repeat = null;
      raw.patterns.P2.notes.d1.chance = -1;
      raw.patterns.P2.notes.d1.repeat = 0;
      raw.patterns.P2.rowSteps = { 36: 3.4, 37: 'x', 60: 4, '036': 2, nope: 2, 38: 5 };
      raw.patterns.P1.rowSteps = [1, 2, 3];
      raw.patterns.P3.rowSteps = { 64: 0, 65: 99999, 66: -3, 200: 4, 67: NaN };
    });
    const n = s.patterns.P1.notes;
    ok(s.swing === 1 && s.tracks.A.swing === 1 && s.tracks.B.swing === 0, 'swing ' + s.swing + ' ' + s.tracks.A.swing + ' ' + s.tracks.B.swing);
    ok(n.n1.chance === 1 && n.n1.repeat === 4, 'n1 ' + JSON.stringify(n.n1));
    ok(n.n2.chance === 1 && n.n2.repeat === 1, 'n2 ' + JSON.stringify(n.n2));
    ok(s.patterns.P2.notes.d1.chance === 0 && s.patterns.P2.notes.d1.repeat === 1, 'd1');
    ok(JSON.stringify(s.patterns.P2.rowSteps) === '{"36":3}', 'P2 rows ' + JSON.stringify(s.patterns.P2.rowSteps));
    ok(JSON.stringify(s.patterns.P1.rowSteps) === '{}', 'P1 rows');
    return JSON.stringify(s.patterns.P3.rowSteps) === '{"65":1024}' || JSON.stringify(s.patterns.P3.rowSteps);
  });
  r.check('cleanSong: a song using every new field comes through with the same hash', () => {
    const s = rich();
    must(s, { op: 'songSet', key: 'swing', value: 0.6 });
    must(s, { op: 'trackSet', trackId: 'B', key: 'swing', value: 0.5 });
    must(s, { op: 'noteSet', patternId: 'P2', noteId: 'd1', changes: { chance: 0.35, repeat: 3, start: 5 } });
    must(s, { op: 'rowSet', patternId: 'P2', pitch: 37, steps: 5 });
    must(s, { op: 'rowSet', patternId: 'P1', pitch: 64, steps: 7 });
    const out = cleanSong(clone(s), defs);
    return out !== null && hashSong(out) === hashSong(s) && out.patterns.P2.rowSteps['37'] === 5 && out.patterns.P2.notes.d1.repeat === 3;
  });
  r.check('the store: a row length, chance and a track share undo and redo; a dragged share is one undo step', () => {
    const store = createStore({ song: makeBase(), defs, playerTag: 'p' });
    const h0 = hashSong(store.song);
    ok(store.request({ op: 'rowSet', patternId: 'P2', pitch: 36, steps: 3 }), 'rowSet refused');
    ok(store.request({ op: 'noteSet', patternId: 'P2', noteId: 'd1', changes: { chance: 0.5 } }), 'chance refused');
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
    return knobKey({ op: 'trackSet', trackId: 'B', key: 'swing', value: 1 }) !== null && knobKey({ op: 'rowSet', patternId: 'P2', pitch: 36, steps: 3 }) === null;
  });
  r.check('notes at 1/32 and triplet positions and tiny shifts are kept to the tick', () => {
    const s = makeBase();
    for (const [id, start] of [['a', 12], ['b', 8], ['c', 16], ['d', 25], ['e', 23]]) must(s, { op: 'noteAdd', patternId: 'P3', note: { id, start, length: 4, pitch: 60 } });
    const n = s.patterns.P3.notes;
    return n.a.start === 12 && n.b.start === 8 && n.c.start === 16 && n.d.start === 25 && n.e.start === 23 &&
      Math.floor(n.d.start / TICKS_PER_STEP) === 1 && Math.floor(n.e.start / TICKS_PER_STEP) === 0;
  });

  // ---- 11. Playlist features: blocks trimmed from the left, their names and colours, markers
  r.group = '11. Playlist features (format 3: block offset, name, colour, markers)';
  /**
   * The rich song as a format 2 file would hold it: placements without offsetSteps, name and
   * color, and no markers at all.
   * @returns {any}
   */
  const format2Song = () => {
    const raw = clone(rich());
    raw.format = 2;
    delete raw.markers;
    for (const id of Object.keys(raw.placements)) { delete raw.placements[id].offsetSteps; delete raw.placements[id].name; delete raw.placements[id].color; }
    return raw;
  };
  r.check('new placements carry the defaults: offset 0, no name, the track\'s colour', () => {
    const s = makeBase();
    const l = s.placements.L1;
    return l.offsetSteps === 0 && l.name === '' && l.color === -1 && DEFAULTS.placementOffset === 0 && DEFAULTS.placementName === '' &&
      DEFAULTS.placementColor === -1 && JSON.stringify(Object.keys(l)) === '["id","patternId","trackId","startStep","lengthSteps","offsetSteps","name","color"]';
  });
  r.check('a format 2 song opens: same notes and placements, every new field gets its default', () => {
    const raw = format2Song();
    const before = JSON.stringify(raw);
    const s = cleanSong(raw, defs);
    ok(s !== null && s.format === FORMAT && FORMAT === 3, 'format');
    ok(JSON.stringify(raw) === before, 'cleanSong changed the file it was given');
    ok(JSON.stringify(s.markers) === '{}', 'markers');
    const want = rich();
    for (const id of Object.keys(want.placements)) {
      const a = s.placements[id];
      const b = want.placements[id];
      ok(!!a && a.patternId === b.patternId && a.trackId === b.trackId && a.startStep === b.startStep && a.lengthSteps === b.lengthSteps, 'placement ' + id);
      ok(a.offsetSteps === 0 && a.name === '' && a.color === -1, 'defaults of ' + id);
    }
    ok(Object.keys(s.placements).length === Object.keys(want.placements).length, 'placement count');
    for (const pid of Object.keys(want.patterns)) ok(JSON.stringify(s.patterns[pid].notes) === JSON.stringify(want.patterns[pid].notes), 'notes of ' + pid);
    // With the defaults in, it is exactly the song a new game would have made.
    return hashSong(s) === hashSong(want) || 'hash differs';
  });
  r.check('the 2 -> 3 upgrade step does not change what it is given', () => {
    const raw = format2Song();
    const before = JSON.stringify(raw);
    const up = UPGRADES[2](raw, defs);
    return JSON.stringify(raw) === before && up !== raw && up.format === 3 && up.swing === raw.swing && up.placements === raw.placements;
  });
  r.check('a format 2 song keeps its swing as it is (only format 1 swing is converted)', () => {
    const raw = format2Song();
    raw.swing = 0.45;
    const s = cleanSong(raw, defs);
    return s !== null && s.swing === 0.45;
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
    must(s, { op: 'placeAdd', placement: { id: 'L7', patternId: 'P1', startStep: 0, offsetSteps: -3, color: 50, name: 'y'.repeat(99) } });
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
  r.check('placeSet patternId: only a pattern of the block\'s own track, and the undo puts the old one back', () => {
    const s = makeBase();
    const h0 = hashSong(s);
    ok(applyEdit(s, { op: 'placeSet', placementId: 'L2', changes: { patternId: 'P1' } }, defs) === null, 'a synth pattern on the drum track\'s block');
    ok(hashSong(s) === h0, 'a refused edit changed the song');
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
      { op: 'placeAdd', placement: { id: 'L3b', patternId: 'P3', startStep: 42, lengthSteps: 22, offsetSteps: 10 } },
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

  return r.list;
}
