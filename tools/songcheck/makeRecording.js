// Makes the list of edits stored in recorded.json. Only used on purpose, to re-record the
// fixture when the song format changes (button "Make a new recording" on the page).
// The replay check itself reads recorded.json and never calls this, so a change in the
// edits code that changes the song shows up as a failed check.
//
// Recorded for song format 6: a pattern is one thing for the whole song and holds a part per
// instrument, the song keeps the patterns in an order of its own, blocks sit on free lanes, the
// mixer has numbered mixer tracks with effect slots (the master is mixer track 0), and there is a
// sampler with its sound and kit pads that play bank sounds. Recorded again for song format 7: the
// song's table of loaded sounds (soundAdd, soundSet, soundRemove; a sampler and a pad play one).
// Recorded again for song format 8: mixer routes (mixRouteSet, mixRouteRemove, mixRouteOnly).
// Recorded again for song format 9: the pan law (songSet panLaw) and a note's pan, release and slide.
// Recorded again for song format 10: automation clips, their points and their blocks.
// Recorded again for song format 11: the arpeggiator of an instrument (arpSet), undone once.
// Recorded again for song format 12 (item 78): patternFit after a note past a pattern's end, noteAdd
// and placeAdd with ifFree, the name of an instrument's sound (trackSet preset, one undone).
// Recorded again for song format 13 (batch 5b): a synth's drawn velocity curve (curveSet, one undone),
// a route from its source, and a whole patch with a curve (patchLoad curves). Recorded again inside
// format 13 for batch 5a: a route's own on / off switch (modSet on).
// Recorded again for song format 14 (batch 4): playlist lanes muted and unmuted (laneSet, one undone).
// Recorded again for song format 16 (items 108 and 110): notes' per-step pitch (noteSet semis, one
// undone) and note mute (noteAdd with semis and mute, noteSet mute on and off).
// Recorded again for song format 15 (the last FL playlist bits): blocks muted and unmuted (placeSet
// muted, one undone, a muted copy put in), lanes named and coloured (laneSet name / color), and a lane
// inserted the way the playlist does it (one batch of placeSet lane and laneSet).
// Recorded again for song format 17 (item 118): effects' sound versions (an effect put in without one
// keeps version 1, a fresh one is 2, "Use today's sound" sets it to 2, one undone).
// Recorded again for song format 18 (item 126): a pattern length set by hand (patternSet fixedSteps
// with its patternFit in one batch, as the sequencer's end handle sends it: "Fill" made 3 beats long,
// its blocks that were as long as it follow; one length undone; a note past the end that does not
// make it longer; back to Auto).
// Recorded again for song format 19 (item 134): an LFO's Direction (one undone) and its hidden
// beatTimes, macro names (macroName, one undone, one cleared) and a synth patch with its macro names
// (patchLoad macroNames; the beatTimes it leaves out comes in at its "missing" value).
// Recorded again for song format 20 (item 96): blocks on a part of a step (startFine, lengthFine,
// offsetFine), one put in right where another ends (ifFree counts in ticks), a part of a step set
// (one undone) and one set back to 0 (left out of the block again).
// Recorded again for song format 21 (item 145: new drum types at the end of the list, the Acoustic
// Kit gone): the same 285 edits as for format 20 (checked equal), only the song's format and so the
// hash changed.

import { createSong, createTrack, createPattern, createEffect, createSlotEffect } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { hashSong } from '../../song/hash.js';
import { fixtureDefs as defs } from './fixtureDefs.js';

/**
 * Build the recording: about 130 varied edits from an EMPTY song, each applied as it is made so
 * the restore ops can be taken from real undos.
 * @returns {{ edits: Object[], hash: string }}
 */
export function makeRecording() {
  const song = createSong(defs);
  /** @type {Object[]} */
  const edits = [];
  /**
   * Apply, keep, and hand back the undo. Throws if an edit is not valid (the recording is wrong).
   * @param {Object} edit
   * @returns {Object}
   */
  const add = (edit) => {
    const copy = JSON.parse(JSON.stringify(edit));
    const undo = applyEdit(song, edit, defs);
    if (undo === null) throw new Error('recording edit not valid: ' + JSON.stringify(edit));
    edits.push(copy);
    return undo;
  };

  // The song's own settings.
  add({ op: 'songSet', key: 'name', value: 'Replay song' });
  add({ op: 'songSet', key: 'bpm', value: 128 });
  add({ op: 'songSet', key: 'swing', value: 0.2 });
  add({ op: 'mixSet', mixer: 0, key: 'volume', value: 0.9 });

  // Instruments: a bass (t-1), drums (t-2) and a pad (t-3).
  add({ op: 'trackAdd', track: createTrack(defs, 'synth', 't-1', 'Bass', 3), index: 0 });
  add({ op: 'trackAdd', track: createTrack(defs, 'drums', 't-2', 'Drums', 5), index: 1 });
  add({ op: 'trackAdd', track: createTrack(defs, 'synth', 't-3', 'Pad', 7), index: 0 });
  add({ op: 'trackSet', trackId: 't-1', key: 'name', value: 'Sub bass' });
  add({ op: 'trackSet', trackId: 't-1', key: 'color', value: 9 });
  add({ op: 'trackSet', trackId: 't-1', key: 'volume', value: 1.1 });
  add({ op: 'trackSet', trackId: 't-1', key: 'pan', value: -0.25 });
  add({ op: 'trackSet', trackId: 't-2', key: 'mute', value: true });
  add({ op: 'trackSet', trackId: 't-2', key: 'solo', value: true });
  add({ op: 'trackSet', trackId: 't-2', key: 'swing', value: 0.5 });
  add({ op: 'trackSet', trackId: 't-3', key: 'swing', value: 0 });
  add({ op: 'trackMove', trackId: 't-3', index: 2 });
  add({ op: 'paramSet', trackId: 't-1', param: 'filter1.cutoff', value: 440 });
  add({ op: 'paramSet', trackId: 't-1', param: 'osc1.wave', value: 2 });
  add({ op: 'paramSet', trackId: 't-1', param: 'osc1.on', value: 0 });
  add({ op: 'paramSet', trackId: 't-1', param: 'amp.attack', value: 99999 });
  add({ op: 'paramSet', trackId: 't-2', param: 'snare.tune', value: -3.5 });
  add({ op: 'modAdd', trackId: 't-1', mod: { id: 'm-1', source: 'lfo1', target: 'filter1.cutoff', amount: 0.5 } });
  add({ op: 'modAdd', trackId: 't-1', mod: { id: 'm-2', source: 'env2', target: 'osc1.level', amount: -0.3 }, index: 0 });
  add({ op: 'modSet', trackId: 't-1', modId: 'm-1', key: 'amount', value: 0.75 });
  add({ op: 'modSet', trackId: 't-1', modId: 'm-2', key: 'source', value: 'macro1' });
  add({ op: 'modSet', trackId: 't-1', modId: 'm-2', key: 'target', value: 'filter1.cutoff' });
  add({ op: 'modSet', trackId: 't-1', modId: 'm-1', key: 'curve', value: 0.4 });
  add({ op: 'modSet', trackId: 't-1', modId: 'm-1', key: 'via', value: 'macro1' });
  add({ op: 'modSet', trackId: 't-1', modId: 'm-2', key: 'way', value: 'two' });
  add({ op: 'modAdd', trackId: 't-1', mod: { id: 'm-4', source: 'lfo2', target: 'osc1.level', amount: 0.1, curve: -0.2, via: 'env2', way: 'one' } });
  add({ op: 'modRemove', trackId: 't-1', modId: 'm-1' });
  // Batch 5a (item 28 I, inside format 13): two routes switched off, one switched on again.
  add({ op: 'modSet', trackId: 't-1', modId: 'm-4', key: 'on', value: false });
  add({ op: 'modSet', trackId: 't-1', modId: 'm-2', key: 'on', value: false });
  add({ op: 'modSet', trackId: 't-1', modId: 'm-2', key: 'on', value: true });
  add({ op: 'padName', trackId: 't-2', pad: 'snare', name: 'Crack' });
  add({ op: 'lfoSet', trackId: 't-1', index: 0, shape: { points: [{ x: 0, y: 1, curve: 0 }, { x: 1, y: 0, curve: -0.5 }] } });
  add({ op: 'lfoSet', trackId: 't-3', index: 1, shape: { points: [{ x: 0, y: 0, curve: 0 }, { x: 0.25, y: 1, curve: 0.3 }, { x: 0.5, y: 0.2, curve: 0 }, { x: 1, y: 0, curve: 0 }] } });
  add({ op: 'fxAdd', trackId: 't-1', fx: createEffect(defs, 'delay', 'fx-1') });
  add({ op: 'mixFxPut', mixer: 0, slot: 1, effect: createSlotEffect(defs, 'delay', 'fx-2') });
  add({ op: 'fxAdd', trackId: 't-1', fx: createEffect(defs, 'delay', 'fx-3'), index: 0 });
  add({ op: 'fxSet', trackId: 't-1', fxId: 'fx-1', key: 'time', value: 250 });
  add({ op: 'fxSet', trackId: 't-1', fxId: 'fx-3', key: 'on', value: false });
  add({ op: 'mixFxParam', fxId: 'fx-2', param: 'mix', value: 0.4 });
  add({ op: 'mixFxSet', fxId: 'fx-2', key: 'link', value: '2' });
  add({ op: 'fxMove', trackId: 't-1', fxId: 'fx-3', index: 1 });
  add({ op: 'fxRemove', trackId: 't-1', fxId: 'fx-1' });

  // Patterns: made empty, with a name, a length and a colour, at an index, and with parts.
  add({ op: 'patternAdd', pattern: createPattern('p-1', 'Main', 16) });
  add({ op: 'patternAdd', pattern: { id: 'p-2' } });
  add({ op: 'patternAdd', pattern: createPattern('p-3', 'Break', 32, 4), index: 0 });
  add({ op: 'patternAdd', index: 1, pattern: { id: 'p-4', name: 'Pad A', color: 11, lengthSteps: 64, parts: {
    't-3': { notes: { 'n-8': { id: 'n-8', start: 0, length: 1536, pitch: 60, vel: 0.6 } }, rowSteps: { 60: 48 } },
    't-2': { notes: {}, rowSteps: {} },
  } } });

  // One pattern, three instruments: every first note makes that instrument's part.
  add({ op: 'noteAdd', patternId: 'p-1', trackId: 't-1', note: { id: 'n-1', start: 0, length: 24, pitch: 36, vel: 0.9 } });
  add({ op: 'noteAdd', patternId: 'p-1', trackId: 't-1', note: { id: 'n-2', start: 48, length: 24, pitch: 43, vel: 0.7 } });
  add({ op: 'noteAdd', patternId: 'p-1', trackId: 't-1', note: { id: 'n-3', start: 96, length: 48, pitch: 41 } });
  add({ op: 'noteAdd', patternId: 'p-1', trackId: 't-2', note: { id: 'n-4', start: 0, length: 6, pitch: 36, vel: 1 } });
  add({ op: 'noteAdd', patternId: 'p-1', trackId: 't-2', note: { id: 'n-5', start: 96, length: 6, pitch: 37, vel: 0.8 } });
  add({ op: 'noteAdd', patternId: 'p-1', trackId: 't-2', note: { id: 'n-6', start: 192, length: 6, pitch: 36, vel: 1 } });
  // The same note id as the bass's, in the drums' part of the same pattern.
  add({ op: 'noteAdd', patternId: 'p-1', trackId: 't-2', note: { id: 'n-1', start: 288, length: 6, pitch: 37, vel: 0.4 } });
  add({ op: 'noteAdd', patternId: 'p-1', trackId: 't-3', note: { id: 'n-7', start: 12, length: 372, pitch: 72, vel: 0.5 } });
  add({ op: 'noteAdd', patternId: 'p-3', trackId: 't-1', note: { id: 'n-9', start: 12, length: 12, pitch: 50, vel: 0.5 } });
  add({ op: 'noteAdd', patternId: 'p-3', trackId: 't-2', note: { id: 'n-10', start: 36, length: 6, pitch: 37, vel: 0.7, chance: 0.5, repeat: 3 } });
  add({ op: 'noteSet', patternId: 'p-1', trackId: 't-1', noteId: 'n-2', changes: { pitch: 44 } });
  add({ op: 'noteSet', patternId: 'p-1', trackId: 't-1', noteId: 'n-3', changes: { start: 120, length: 24, vel: 0.33 } });
  add({ op: 'noteSet', patternId: 'p-1', trackId: 't-2', noteId: 'n-5', changes: { vel: 0.95 } });
  add({ op: 'noteSet', patternId: 'p-1', trackId: 't-2', noteId: 'n-1', changes: { chance: 0.25 } });
  add({ op: 'noteSet', patternId: 'p-1', trackId: 't-1', noteId: 'n-1', changes: { chance: 0.8, repeat: 2 } });
  add({ op: 'noteSet', patternId: 'p-1', trackId: 't-2', noteId: 'n-5', changes: { repeat: 4, start: 101 } });
  // Song format 16 (items 108 and 110): a drum hit and a bass note pitched by the sequencer's Pitch
  // lane, one put back by its undo; a note added already pitched and muted; a note muted and unmuted.
  add({ op: 'noteSet', patternId: 'p-1', trackId: 't-2', noteId: 'n-4', changes: { semis: -5 } });
  add({ op: 'noteSet', patternId: 'p-1', trackId: 't-1', noteId: 'n-2', changes: { semis: 12 } });
  add(add({ op: 'noteSet', patternId: 'p-1', trackId: 't-1', noteId: 'n-2', changes: { semis: 7 } }));
  add({ op: 'noteAdd', patternId: 'p-3', trackId: 't-1', note: { id: 'n-20', start: 48, length: 12, pitch: 52, vel: 0.6, semis: 3, mute: true } });
  add({ op: 'noteSet', patternId: 'p-3', trackId: 't-1', noteId: 'n-9', changes: { mute: true } });
  add({ op: 'noteSet', patternId: 'p-3', trackId: 't-1', noteId: 'n-20', changes: { mute: false } });
  add({ op: 'noteRemove', patternId: 'p-1', trackId: 't-2', noteId: 'n-6' });
  // The pad's only note in the pattern goes: its part goes with it. Then it gets one again.
  add({ op: 'noteRemove', patternId: 'p-1', trackId: 't-3', noteId: 'n-7' });
  add({ op: 'noteAdd', patternId: 'p-1', trackId: 't-3', note: { id: 'n-11', start: 0, length: 384, pitch: 67, vel: 0.45, chance: 0.9 } });

  // Row lengths, per instrument: set, changed, cleared; one makes a part, one removes a part.
  add({ op: 'rowSet', patternId: 'p-1', trackId: 't-2', pitch: 36, steps: 3 });
  add({ op: 'rowSet', patternId: 'p-1', trackId: 't-2', pitch: 37, steps: 5 });
  add({ op: 'rowSet', patternId: 'p-1', trackId: 't-2', pitch: 36, steps: 7 });
  add({ op: 'rowSet', patternId: 'p-1', trackId: 't-1', pitch: 44, steps: 12 });
  add({ op: 'rowSet', patternId: 'p-1', trackId: 't-1', pitch: 36, steps: 6 });
  add({ op: 'rowSet', patternId: 'p-1', trackId: 't-2', pitch: 37, steps: 0 });
  add({ op: 'rowSet', patternId: 'p-2', trackId: 't-3', pitch: 64, steps: 9 });
  add({ op: 'rowSet', patternId: 'p-2', trackId: 't-3', pitch: 64, steps: 0 });
  add({ op: 'rowSet', patternId: 'p-3', trackId: 't-2', pitch: 36, steps: 2 });

  // The pattern list: rename, recolour, resize, reorder, copy.
  add({ op: 'patternSet', patternId: 'p-1', key: 'name', value: 'Main groove' });
  add({ op: 'patternSet', patternId: 'p-1', key: 'color', value: 6 });
  add({ op: 'patternSet', patternId: 'p-3', key: 'lengthSteps', value: 48 });
  add({ op: 'patternSet', patternId: 'p-4', key: 'color', value: -1 });
  add({ op: 'patternSet', patternId: 'p-3', key: 'name', value: '' });
  add({ op: 'patternMove', patternId: 'p-1', index: 0 });
  add({ op: 'patternMove', patternId: 'p-2', index: 1 });
  add({ op: 'patternDup', patternId: 'p-1', newId: 'p-5' });
  add({ op: 'patternDup', patternId: 'p-3', newId: 'p-6', name: 'Break 2', index: 0 });
  add({ op: 'noteSet', patternId: 'p-5', trackId: 't-1', noteId: 'n-1', changes: { pitch: 38 } });
  add({ op: 'noteRemove', patternId: 'p-5', trackId: 't-2', noteId: 'n-4' });
  add({ op: 'patternSet', patternId: 'p-5', key: 'name', value: 'Main groove B' });

  // The playlist: any pattern on any lane, blocks on top of each other, an empty pattern placed,
  // blocks moved between lanes, trimmed, named, coloured, switched to another pattern, split.
  add({ op: 'placeAdd', placement: { id: 'l-1', patternId: 'p-1', lane: 0, startStep: 0, lengthSteps: 64 } });
  add({ op: 'placeAdd', placement: { id: 'l-2', patternId: 'p-4', lane: 1, startStep: 0 } });
  add({ op: 'placeAdd', placement: { id: 'l-3', patternId: 'p-3', lane: 0, startStep: 64, lengthSteps: 32 } });
  add({ op: 'placeAdd', placement: { id: 'l-4', patternId: 'p-2', lane: 3, startStep: 0, lengthSteps: 128 } });
  add({ op: 'placeAdd', placement: { id: 'l-5', patternId: 'p-5', lane: 0, startStep: 16, lengthSteps: 16 } });
  add({ op: 'placeAdd', placement: { id: 'l-6', patternId: 'p-3', lane: 99, startStep: 160, lengthSteps: 20, offsetSteps: 4, name: 'Break run', color: 2 } });
  add({ op: 'placeAdd', placement: { id: 'l-7', patternId: 'p-1', lane: 2.4, startStep: 0 } });
  add({ op: 'placeSet', placementId: 'l-2', changes: { lengthSteps: 128 } });
  add({ op: 'placeSet', placementId: 'l-3', changes: { startStep: 80, lengthSteps: 16 } });
  add({ op: 'placeSet', placementId: 'l-3', changes: { lane: 2 } });
  add({ op: 'placeSet', placementId: 'l-5', changes: { lane: 1, startStep: 128 } });
  add({ op: 'placeSet', placementId: 'l-3', changes: { startStep: 84, lengthSteps: 12, offsetSteps: 4 } });
  add({ op: 'placeSet', placementId: 'l-5', changes: { name: 'Outro' } });
  add({ op: 'placeSet', placementId: 'l-5', changes: { color: 6 } });
  add({ op: 'placeSet', placementId: 'l-5', changes: { patternId: 'p-6', lengthSteps: 5 } });
  add({ op: 'placeSet', placementId: 'l-7', changes: { lane: -3, patternId: 'p-2' } });
  add({ op: 'batch', edits: [
    { op: 'placeSet', placementId: 'l-2', changes: { lengthSteps: 40 } },
    { op: 'placeAdd', placement: { id: 'l-8', patternId: 'p-4', lane: 1, startStep: 40, lengthSteps: 88, offsetSteps: 40 } },
  ] });
  add({ op: 'placeSet', placementId: 'l-6', changes: { offsetSteps: 0, color: -1, name: '' } });
  add({ op: 'placeRemove', placementId: 'l-1' });

  // Markers.
  add({ op: 'markerAdd', marker: { id: 'k-1', step: 0, name: 'Intro' } });
  add({ op: 'markerAdd', marker: { id: 'k-2', step: 64 } });
  add({ op: 'markerAdd', marker: { id: 'k-3', step: 128, name: 'Drop' } });
  add({ op: 'markerSet', markerId: 'k-2', changes: { name: 'Verse' } });
  add({ op: 'markerSet', markerId: 'k-3', changes: { step: 144, name: 'Late drop' } });
  add({ op: 'markerRemove', markerId: 'k-1' });

  // Patches.
  add({ op: 'patchLoad', trackId: 't-3', params: { 'osc1.level': 0.5, 'filter1.cutoff': 1200 },
    mods: [{ id: 'm-3', source: 'lfo2', target: 'osc1.level', amount: 0.2 }] });
  add({ op: 'patchLoad', trackId: 't-2', params: { 'kick.tune': -5, 'snare.level': 0.6, 'kit.drive': 0.3 }, padNames: { kick: 'Boom' } });
  add({ op: 'padName', trackId: 't-2', pad: 'kick', name: '' });
  add({ op: 'padName', trackId: 't-2', pad: 'snare', name: 'Snap' });
  add({ op: 'batch', edits: [
    { op: 'noteAdd', patternId: 'p-3', trackId: 't-1', note: { id: 'n-12', start: 168, length: 24, pitch: 48, vel: 0.8 } },
    { op: 'paramSet', trackId: 't-3', param: 'amp.attack', value: 800 },
    { op: 'batch', edits: [{ op: 'trackSet', trackId: 't-3', key: 'name', value: 'Pad wide' }] },
  ] });
  add({ op: 'batch', edits: [
    { op: 'rowSet', patternId: 'p-4', trackId: 't-3', pitch: 60, steps: 40 },
    { op: 'noteSet', patternId: 'p-4', trackId: 't-3', noteId: 'n-8', changes: { repeat: 2, chance: 0.9 } },
    { op: 'patternSet', patternId: 'p-4', key: 'name', value: 'Pad long' },
  ] });

  // Remove and put back with the restore ops (taken from the real undos).
  // A pattern with two instruments in it and blocks on two lanes; something else happens in between.
  const restoreP3 = add({ op: 'patternRemove', patternId: 'p-3' });
  add({ op: 'placeAdd', placement: { id: 'l-9', patternId: 'p-1', lane: 3, startStep: 128, lengthSteps: 16 } });
  add(restoreP3);
  // An instrument that plays in several patterns, with a sidechain link to it: its restore is a
  // batch (the track with its part of every pattern, then the link).
  add({ op: 'fxSet', trackId: 't-1', fxId: 'fx-3', key: 'link', value: 't-3' });
  const restoreT3 = add({ op: 'trackRemove', trackId: 't-3' });
  add({ op: 'trackAdd', track: createTrack(defs, 'drums', 't-4', 'Perc', 11) });
  add({ op: 'noteAdd', patternId: 'p-4', trackId: 't-4', note: { id: 'n-13', start: 0, length: 6, pitch: 36 } });
  add(restoreT3);
  add({ op: 'trackRemove', trackId: 't-4' });
  // The drums: the master effect links to them, they play in four patterns.
  const restoreT2 = add({ op: 'trackRemove', trackId: 't-2' });
  add(restoreT2);
  // A pattern is removed while its instrument is away: the pattern's restore then leaves that
  // part out, and the instrument's restore skips the pattern that is gone.
  const restoreT1 = add({ op: 'trackRemove', trackId: 't-1' });
  const restoreP5 = add({ op: 'patternRemove', patternId: 'p-5' });
  add(restoreT1);
  add(restoreP5);
  // And the other way round: the instrument goes while the pattern is away.
  const restoreP6 = add({ op: 'patternRemove', patternId: 'p-6' });
  const restoreT2b = add({ op: 'trackRemove', trackId: 't-2' });
  add(restoreP6);
  add(restoreT2b);

  // The mixer: instruments routed to mixer tracks, their settings, slots put, moved, swapped,
  // switched, mixed, retyped, removed and put back.
  add({ op: 'trackSet', trackId: 't-1', key: 'mixer', value: 1 });
  add({ op: 'trackSet', trackId: 't-2', key: 'mixer', value: 2 });
  add({ op: 'trackSet', trackId: 't-3', key: 'mixer', value: 1 });
  add({ op: 'mixSet', mixer: 1, key: 'name', value: 'Low end' });
  add({ op: 'mixSet', mixer: 1, key: 'color', value: 3 });
  add({ op: 'mixSet', mixer: 1, key: 'volume', value: 0.85 });
  add({ op: 'mixSet', mixer: 2, key: 'pan', value: 0.3 });
  add({ op: 'mixSet', mixer: 2, key: 'mute', value: true });
  add({ op: 'mixSet', mixer: 3, key: 'solo', value: true });
  add({ op: 'mixSet', mixer: 0, key: 'pan', value: -0.05 });
  add({ op: 'mixFxPut', mixer: 1, slot: 2, effect: createSlotEffect(defs, 'delay', 'fx-4') });
  add({ op: 'mixFxPut', mixer: 1, slot: 3, effect: Object.assign(createSlotEffect(defs, 'gate', 'fx-5'), { mix: 0.5, link: '2' }) });
  add({ op: 'mixFxMove', mixer: 1, from: 2, to: 0, fxId: 'fx-4' });
  add({ op: 'mixFxMove', mixer: 1, from: 0, to: 3 });
  add({ op: 'mixFxMove', mixer: 1, from: 3, toMixer: 4, to: 1 });
  add({ op: 'mixFxSet', fxId: 'fx-4', key: 'on', value: false });
  add({ op: 'mixFxSet', fxId: 'fx-5', key: 'mix', value: 0.25 });
  add({ op: 'mixFxParam', fxId: 'fx-4', param: 'time', value: 120 });
  const retype = add({ op: 'mixFxSet', fxId: 'fx-4', key: 'type', value: 'gate' });
  add({ op: 'mixFxParam', fxId: 'fx-4', param: 'amount', value: 0.9 });
  add(retype);
  const putBack = add({ op: 'mixFxRemove', mixer: 1, slot: 0, fxId: 'fx-5' });
  add(putBack);
  add({ op: 'mixSet', mixer: 3, key: 'solo', value: false });
  // Song format 17 (item 118): a gate from an older song (no sound version: it keeps version 1), then
  // given today's sound, once undone; a fresh gate has version 2.
  const oldGate = createSlotEffect(defs, 'gate', 'fx-6');
  delete /** @type {any} */ (oldGate.params).gen;
  add({ op: 'mixFxPut', mixer: 2, slot: 0, effect: oldGate });
  add(add({ op: 'mixFxParam', fxId: 'fx-6', param: 'gen', value: 2 }));
  add({ op: 'mixFxPut', mixer: 2, slot: 1, effect: createSlotEffect(defs, 'gate', 'fx-7') });
  add({ op: 'mixFxParam', fxId: 'fx-7', param: 'gen', value: 1 });

  // The sampler (song format 6): a sampler with its sound, knobs, a patch with another sound, its
  // notes; kit pads that play bank sounds; the sampler removed and put back.
  add({ op: 'trackAdd', track: createTrack(defs, 'sampler', 't-5', 'Chop', 2) });
  add({ op: 'paramSet', trackId: 't-5', param: 'loop.mode', value: 2 });
  add({ op: 'paramSet', trackId: 't-5', param: 'play.start', value: 0.125 });
  add({ op: 'trackSet', trackId: 't-5', key: 'sound', value: { kind: 'builtin', id: 'thud' } });
  add({ op: 'noteAdd', patternId: 'p-1', trackId: 't-5', note: { id: 'n-14', start: 24, length: 48, pitch: 62, vel: 0.7 } });
  add({ op: 'patchLoad', trackId: 't-5', params: { 'pitch.keys': 0 }, sound: { kind: 'builtin', id: 'tone' } });
  add({ op: 'padSound', trackId: 't-2', pad: 'snare', sound: { kind: 'builtin', id: 'thud' } });
  add({ op: 'padSound', trackId: 't-2', pad: 'kick', sound: { kind: 'builtin', id: 'tone' } });
  add({ op: 'padSound', trackId: 't-2', pad: 'kick', sound: null });
  add({ op: 'trackSet', trackId: 't-5', key: 'mixer', value: 3 });
  const restoreT5 = add({ op: 'trackRemove', trackId: 't-5' });
  add(restoreT5);

  // Players' own sounds (song format 7): two loaded sounds, one renamed and played by a new sampler
  // and a kit pad, the other taken out again. The hashes are made up (the edits never see samples).
  const hashA = 'a7'.repeat(32);
  const hashB = '5e'.repeat(32);
  add({ op: 'soundAdd', id: hashA.slice(0, 32), sound: { name: 'kick-01', rate: 44100, channels: 2, frames: 22050, bytes: 88200, hash: hashA } });
  add({ op: 'soundAdd', id: hashB.slice(0, 32), sound: { name: 'vox', rate: 22050, channels: 1, frames: 1000, bytes: 2000, hash: hashB } });
  add({ op: 'soundSet', id: hashA.slice(0, 32), key: 'name', value: 'Kick of mine' });
  add({ op: 'trackSet', trackId: 't-5', key: 'sound', value: { kind: 'file', id: hashA.slice(0, 32) } });
  add({ op: 'padSound', trackId: 't-2', pad: 'kick', sound: { kind: 'file', id: hashA.slice(0, 32) } });
  add({ op: 'trackSet', trackId: 't-5', key: 'sound', value: { kind: 'builtin', id: 'tone' } });
  add({ op: 'soundRemove', id: hashB.slice(0, 32) });

  // Mixer routes (song format 8): 1 into 3 as well as the master, then its amount turned; 2 into 3
  // only; 4 into 1 and taken out again; 3 into the master at a lower amount; 4 left with no route.
  add({ op: 'mixRouteSet', mixer: 1, to: 3, amount: 0.5 });
  add({ op: 'mixRouteSet', mixer: 1, to: 3, amount: 0.75 });
  add({ op: 'mixRouteOnly', mixer: 2, to: 3 });
  add({ op: 'mixRouteSet', mixer: 4, to: 1, amount: 0.3 });
  add({ op: 'mixRouteRemove', mixer: 4, to: 1 });
  add({ op: 'mixRouteSet', mixer: 3, to: 0, amount: 0.9 });
  add({ op: 'mixRouteRemove', mixer: 4, to: 0 });

  // Song format 9: the pan law switched to the old one and back; notes with their own pan, release
  // and slide (one added with all three, others set; a pan past the edge is clamped; a kit hit's pan).
  add({ op: 'songSet', key: 'panLaw', value: 'old' });
  add({ op: 'songSet', key: 'panLaw', value: 'even' });
  add({ op: 'noteAdd', patternId: 'p-1', trackId: 't-3', note: { id: 'n-15', start: 192, length: 96, pitch: 74, vel: 0.6, pan: -0.4, release: 2.5, slide: 120 } });
  add({ op: 'noteSet', patternId: 'p-1', trackId: 't-3', noteId: 'n-11', changes: { pan: 1.5, slide: 40 } });
  add({ op: 'noteSet', patternId: 'p-1', trackId: 't-5', noteId: 'n-14', changes: { release: 0.5 } });
  add({ op: 'noteSet', patternId: 'p-1', trackId: 't-2', noteId: 'n-4', changes: { pan: -1 } });
  add({ op: 'noteSet', patternId: 'p-1', trackId: 't-3', noteId: 'n-15', changes: { slide: 0, release: 1 } });

  // Song format 10: automation. A clip on an instrument's volume with three points (a value past the
  // top is clamped), one moved and bent, two blocks of it (one trimmed); a clip on a mixer pan with
  // its point removed and its length changed; a clip with a block, removed with it.
  add({ op: 'autoAdd', auto: { id: 'a-1', name: 'Lead volume', lengthSteps: 32, target: { kind: 'track', id: 't-3', sub: '', param: 'volume' },
    points: { 'q-1': { id: 'q-1', tick: 0, value: 0.2 }, 'q-2': { id: 'q-2', tick: 384, value: 0.9, tension: 0.5 } } } });
  add({ op: 'placeAdd', placement: { id: 'l-11', patternId: 'a-1', lane: 3, startStep: 0, lengthSteps: 64 } });
  add({ op: 'placeAdd', placement: { id: 'l-12', patternId: 'a-1', lane: 3, startStep: 96, offsetSteps: 8 } });
  add({ op: 'autoPointAdd', autoId: 'a-1', point: { id: 'q-3', tick: 192, value: 1.5 } });
  add({ op: 'autoPointSet', autoId: 'a-1', pointId: 'q-2', changes: { tick: 400, tension: -0.25 } });
  add({ op: 'autoSet', autoId: 'a-1', key: 'name', value: 'Lead swell' });
  add({ op: 'autoAdd', auto: { id: 'a-2', target: { kind: 'mix', id: '2', sub: '', param: 'pan' },
    points: { 'q-4': { id: 'q-4', tick: 0, value: 0 }, 'q-5': { id: 'q-5', tick: 24, value: 1 } } } });
  add({ op: 'autoPointRemove', autoId: 'a-2', pointId: 'q-4' });
  add({ op: 'autoSet', autoId: 'a-2', key: 'lengthSteps', value: 48 });
  add({ op: 'autoAdd', auto: { id: 'a-3', target: { kind: 'slot', id: 'nothing', sub: '', param: 'mix' } } });
  add({ op: 'placeAdd', placement: { id: 'l-13', patternId: 'a-3', lane: 2, startStep: 16 } });
  add(add({ op: 'autoRemove', autoId: 'a-3' }));
  add({ op: 'autoRemove', autoId: 'a-3' });

  // The arpeggiator (song format 11): the bass arps up-down over two octaves, the sampler (back
  // from its removal, so its arp came back with it) repeats each note; one change is undone.
  add({ op: 'arpSet', trackId: 't-1', key: 'mode', value: 3 });
  add({ op: 'arpSet', trackId: 't-1', key: 'range', value: 2 });
  add({ op: 'arpSet', trackId: 't-1', key: 'time', value: 3 });
  add({ op: 'arpSet', trackId: 't-1', key: 'gate', value: 0.8 });
  add({ op: 'arpSet', trackId: 't-1', key: 'slide', value: 0.25 });
  add({ op: 'arpSet', trackId: 't-5', key: 'mode', value: 1 });
  add({ op: 'arpSet', trackId: 't-5', key: 'repeat', value: 3 });
  add(add({ op: 'arpSet', trackId: 't-5', key: 'chord', value: 1 }));

  add({ op: 'patternAdd', pattern: createPattern('p-7', 'Fill', 8), index: 2 });
  add({ op: 'placeAdd', placement: { id: 'l-10', patternId: 'p-7', lane: 2, startStep: 200 } });
  add({ op: 'patternMove', patternId: 'p-7', index: 99 });

  // Item 78 (song format 12): a note past the end of "Fill" and the fit in one change (the pattern
  // and its block grow to two bars), a block put in only where its stretch of the lane is free, the
  // name of the bass's sound (and one name given and undone).
  add({ op: 'batch', edits: [
    { op: 'noteAdd', patternId: 'p-7', trackId: 't-1', note: { id: 'n-90', start: 400, length: 24, pitch: 40 }, ifFree: { from: 400, to: 424, how: 'starts' } },
    { op: 'patternFit', patternId: 'p-7' },
  ] });
  add({ op: 'placeAdd', placement: { id: 'l-14', patternId: 'p-7', lane: 2, startStep: 400, lengthSteps: 16 }, ifFree: true });
  add({ op: 'trackSet', trackId: 't-1', key: 'preset', value: { id: 'bass-round', name: 'Round bass' } });
  add(add({ op: 'trackSet', trackId: 't-1', key: 'preset', value: { id: '', name: 'Random' } }));
  // Batch 5b (song format 13): the drawn velocity curve of two synths, a route from it, one undone.
  add({ op: 'curveSet', trackId: 't-1', index: 0, shape: { points: [{ x: 0, y: 0.2, curve: -0.4 }, { x: 0.6, y: 0.7, curve: 0.3 }, { x: 1, y: 1, curve: 0 }] } });
  add(add({ op: 'curveSet', trackId: 't-1', index: 0, shape: { points: [{ x: 0, y: 1, curve: 0 }, { x: 1, y: 0, curve: 0 }] } }));
  add({ op: 'modAdd', trackId: 't-1', mod: { id: 'm-c1', source: 'velc', target: 'filter1.cutoff', amount: 0.45 } });
  add({ op: 'curveSet', trackId: 't-3', index: 0, shape: { points: [{ x: 0, y: 0.5, curve: 0 }, { x: 1, y: 0.9, curve: 0.6 }] } });
  // Batch 4 (song format 14): two playlist lanes muted, one muted and undone, one muted and unmuted.
  add({ op: 'laneSet', lane: 2, key: 'muted', value: true });
  add(add({ op: 'laneSet', lane: 0, key: 'muted', value: true }));
  add({ op: 'laneSet', lane: 3, key: 'muted', value: true });
  add({ op: 'laneSet', lane: 3, key: 'muted', value: false });
  add({ op: 'laneSet', lane: 1, key: 'muted', value: true });
  // Song format 15: blocks muted (one undone, one unmuted again, a muted copy), lanes named and
  // coloured, a lane inserted above lane 1 as one batch (its blocks and own data move down).
  add({ op: 'placeSet', placementId: 'l-14', changes: { muted: true } });
  add(add({ op: 'placeSet', placementId: 'l-10', changes: { muted: true } }));
  add({ op: 'placeAdd', placement: { id: 'l-15', patternId: 'p-7', lane: 2, startStep: 432, lengthSteps: 16, muted: true } });
  add({ op: 'laneSet', lane: 0, key: 'name', value: 'Beats' });
  add({ op: 'laneSet', lane: 0, key: 'color', value: 3 });
  add(add({ op: 'laneSet', lane: 2, key: 'color', value: 9 }));
  add({ op: 'laneSet', lane: 1, key: 'name', value: 'Bass' });
  {
    /** @type {Object[]} */
    const shift = [];
    for (const id of Object.keys(song.placements)) {
      const p = song.placements[id];
      if (p.lane >= 1 && p.lane < 3) shift.push({ op: 'placeSet', placementId: id, changes: { lane: p.lane + 1 } });
    }
    shift.push({ op: 'laneSet', lane: 1, key: 'name', value: '' }, { op: 'laneSet', lane: 2, key: 'name', value: 'Bass' });
    shift.push({ op: 'laneSet', lane: 1, key: 'muted', value: false }, { op: 'laneSet', lane: 3, key: 'muted', value: true });
    add({ op: 'batch', edits: shift });
  }
  add({ op: 'songSet', key: 'bpm', value: 140.5 });
  add({ op: 'songSet', key: 'swing', value: 0.65 });
  // Song format 18 (item 126): "Fill" set to 3 beats by hand, then to 2.5 bars (undone), a note past
  // its end (the fit keeps the length set by hand); "Main groove" set to 5 steps and back to Auto.
  add({ op: 'batch', edits: [{ op: 'patternSet', patternId: 'p-7', key: 'fixedSteps', value: 12 }, { op: 'patternFit', patternId: 'p-7' }] });
  add(add({ op: 'batch', edits: [{ op: 'patternSet', patternId: 'p-7', key: 'fixedSteps', value: 40 }, { op: 'patternFit', patternId: 'p-7' }] }));
  add({ op: 'batch', edits: [
    { op: 'noteAdd', patternId: 'p-7', trackId: 't-1', note: { id: 'n-91', start: 480, length: 24, pitch: 43 } },
    { op: 'patternFit', patternId: 'p-7' },
  ] });
  add({ op: 'batch', edits: [{ op: 'patternSet', patternId: 'p-1', key: 'fixedSteps', value: 5 }, { op: 'patternFit', patternId: 'p-1' }] });
  add({ op: 'batch', edits: [{ op: 'patternSet', patternId: 'p-1', key: 'fixedSteps', value: null }, { op: 'patternFit', patternId: 'p-1' }] });
  // Song format 19 (item 134): an LFO setting (one undone), macro names (one undone, one cleared), a
  // patch with its macro names that leaves out the hidden beatTimes (it gets its "missing" value, 0).
  add({ op: 'paramSet', trackId: 't-1', param: 'lfo1.dir', value: 2 });
  add(add({ op: 'paramSet', trackId: 't-3', param: 'lfo1.dir', value: 1 }));
  add({ op: 'paramSet', trackId: 't-1', param: 'lfo1.beatTimes', value: 0 });
  add({ op: 'macroName', trackId: 't-1', macro: 'macro1', name: 'Wobble' });
  add(add({ op: 'macroName', trackId: 't-1', macro: 'macro2', name: 'Air' }));
  add({ op: 'macroName', trackId: 't-3', macro: 'macro2', name: 'Grit' });
  add({ op: 'macroName', trackId: 't-3', macro: 'macro2', name: '' });
  add({ op: 'patchLoad', trackId: 't-3', params: { 'filter1.cutoff': 1500, 'lfo1.dir': 2 }, macroNames: { macro2: 'Space' } });
  // Song format 20 (item 96): blocks on a part of a step. l-21 starts on the very tick l-20 ends on
  // (900 steps + 8 ticks + 6 steps + 16 ticks = step 907), so ifFree lets it in.
  add({ op: 'placeAdd', placement: { id: 'l-20', patternId: 'p-1', lane: 0, startStep: 900, startFine: 8, lengthSteps: 6, lengthFine: 16, offsetSteps: 1, offsetFine: 4 }, ifFree: true });
  add({ op: 'placeAdd', placement: { id: 'l-21', patternId: 'p-1', lane: 0, startStep: 907, lengthSteps: 4 }, ifFree: true });
  add(add({ op: 'placeSet', placementId: 'l-20', changes: { startFine: 12 } }));
  add({ op: 'placeSet', placementId: 'l-21', changes: { startStep: 908, startFine: 4, lengthFine: 20 } });
  add({ op: 'placeSet', placementId: 'l-20', changes: { offsetFine: 0 } });

  return { edits, hash: hashSong(song) };
}
