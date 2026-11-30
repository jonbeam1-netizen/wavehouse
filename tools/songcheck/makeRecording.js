// Makes the list of edits stored in recorded.json. Only used on purpose, to re-record the
// fixture when the song format changes (button "Make a new recording" on the page).
// The replay check itself reads recorded.json and never calls this, so a change in the
// edits code that changes the song shows up as a failed check.

import { createSong, createTrack, createPattern, createEffect } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { hashSong } from '../../song/hash.js';
import { fixtureDefs as defs } from './fixtureDefs.js';

/**
 * Build the recording: about 70 varied edits, each applied as it is made so the restore ops
 * can be taken from real undos.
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

  add({ op: 'songSet', key: 'name', value: 'Replay song' });
  add({ op: 'songSet', key: 'bpm', value: 128 });
  add({ op: 'songSet', key: 'swing', value: 0.2 });
  add({ op: 'songSet', key: 'masterVolume', value: 0.9 });
  add({ op: 'trackAdd', track: createTrack(defs, 'synth', 't-1', 'Bass', 3), index: 0 });
  add({ op: 'trackAdd', track: createTrack(defs, 'drums', 't-2', 'Drums', 5), index: 1 });
  add({ op: 'trackAdd', track: createTrack(defs, 'synth', 't-3', 'Pad', 7), index: 0 });
  add({ op: 'trackSet', trackId: 't-1', key: 'name', value: 'Sub bass' });
  add({ op: 'trackSet', trackId: 't-1', key: 'color', value: 9 });
  add({ op: 'trackSet', trackId: 't-1', key: 'volume', value: 1.1 });
  add({ op: 'trackSet', trackId: 't-1', key: 'pan', value: -0.25 });
  add({ op: 'trackSet', trackId: 't-2', key: 'mute', value: true });
  add({ op: 'trackSet', trackId: 't-2', key: 'solo', value: true });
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
  add({ op: 'padName', trackId: 't-2', pad: 'snare', name: 'Crack' });
  add({ op: 'modRemove', trackId: 't-1', modId: 'm-1' });
  add({ op: 'lfoSet', trackId: 't-1', index: 0, shape: { points: [{ x: 0, y: 1, curve: 0 }, { x: 1, y: 0, curve: -0.5 }] } });
  add({ op: 'lfoSet', trackId: 't-3', index: 1, shape: { points: [{ x: 0, y: 0, curve: 0 }, { x: 0.25, y: 1, curve: 0.3 }, { x: 0.5, y: 0.2, curve: 0 }, { x: 1, y: 0, curve: 0 }] } });
  add({ op: 'fxAdd', trackId: 't-1', fx: createEffect(defs, 'delay', 'fx-1') });
  add({ op: 'fxAdd', trackId: 'master', fx: createEffect(defs, 'delay', 'fx-2') });
  add({ op: 'fxAdd', trackId: 't-1', fx: createEffect(defs, 'delay', 'fx-3'), index: 0 });
  add({ op: 'fxSet', trackId: 't-1', fxId: 'fx-1', key: 'time', value: 250 });
  add({ op: 'fxSet', trackId: 't-1', fxId: 'fx-3', key: 'on', value: false });
  add({ op: 'fxSet', trackId: 'master', fxId: 'fx-2', key: 'mix', value: 0.4 });
  add({ op: 'fxSet', trackId: 'master', fxId: 'fx-2', key: 'link', value: 't-2' });
  add({ op: 'fxMove', trackId: 't-1', fxId: 'fx-3', index: 1 });
  add({ op: 'fxRemove', trackId: 't-1', fxId: 'fx-1' });
  add({ op: 'patternAdd', pattern: createPattern('p-1', 't-1', 'Bass A', 16), slot: 0 });
  add({ op: 'patternAdd', pattern: createPattern('p-2', 't-2', 'Beat', 16), slot: 1 });
  add({ op: 'patternAdd', pattern: createPattern('p-3', 't-1', 'Bass B', 32), slot: -1 });
  add({ op: 'patternAdd', pattern: createPattern('p-4', 't-3', 'Pad A', 64), slot: 0 });
  add({ op: 'noteAdd', patternId: 'p-1', note: { id: 'n-1', start: 0, length: 24, pitch: 36, vel: 0.9 } });
  add({ op: 'noteAdd', patternId: 'p-1', note: { id: 'n-2', start: 48, length: 24, pitch: 43, vel: 0.7 } });
  add({ op: 'noteAdd', patternId: 'p-1', note: { id: 'n-3', start: 96, length: 48, pitch: 41 } });
  add({ op: 'noteAdd', patternId: 'p-2', note: { id: 'n-4', start: 0, length: 6, pitch: 36, vel: 1 } });
  add({ op: 'noteAdd', patternId: 'p-2', note: { id: 'n-5', start: 96, length: 6, pitch: 37, vel: 0.8 } });
  add({ op: 'noteAdd', patternId: 'p-2', note: { id: 'n-6', start: 192, length: 6, pitch: 36, vel: 1 } });
  add({ op: 'noteAdd', patternId: 'p-3', note: { id: 'n-7', start: 12, length: 12, pitch: 50, vel: 0.5 } });
  add({ op: 'noteAdd', patternId: 'p-4', note: { id: 'n-8', start: 0, length: 1536, pitch: 60, vel: 0.6 } });
  add({ op: 'noteSet', patternId: 'p-1', noteId: 'n-2', changes: { pitch: 44 } });
  add({ op: 'noteSet', patternId: 'p-1', noteId: 'n-3', changes: { start: 120, length: 24, vel: 0.33 } });
  add({ op: 'noteSet', patternId: 'p-2', noteId: 'n-5', changes: { vel: 0.95 } });
  add({ op: 'noteRemove', patternId: 'p-2', noteId: 'n-6' });
  add({ op: 'slotSet', trackId: 't-1', slot: 3, patternId: 'p-3' });
  add({ op: 'slotSet', trackId: 't-1', slot: 4, patternId: 'p-1' });
  add({ op: 'slotSet', trackId: 't-2', slot: 0, patternId: 'p-2' });
  add({ op: 'placeAdd', placement: { id: 'l-1', patternId: 'p-1', trackId: 't-1', startStep: 0, lengthSteps: 64 } });
  add({ op: 'placeAdd', placement: { id: 'l-2', patternId: 'p-2', startStep: 0 } });
  add({ op: 'placeAdd', placement: { id: 'l-3', patternId: 'p-3', trackId: 't-1', startStep: 64, lengthSteps: 32 } });
  add({ op: 'placeAdd', placement: { id: 'l-4', patternId: 'p-4', trackId: 't-3', startStep: 0, lengthSteps: 128 } });
  add({ op: 'placeSet', placementId: 'l-2', changes: { lengthSteps: 128 } });
  add({ op: 'placeSet', placementId: 'l-3', changes: { startStep: 80, lengthSteps: 16 } });
  add({ op: 'placeRemove', placementId: 'l-1' });
  add({ op: 'patternSet', patternId: 'p-1', key: 'name', value: 'Bass main' });
  add({ op: 'patternSet', patternId: 'p-3', key: 'lengthSteps', value: 48 });
  add({ op: 'patchLoad', trackId: 't-3', params: { 'osc1.level': 0.5, 'filter1.cutoff': 1200 },
    mods: [{ id: 'm-3', source: 'lfo2', target: 'osc1.level', amount: 0.2 }] });
  add({ op: 'batch', edits: [
    { op: 'noteAdd', patternId: 'p-1', note: { id: 'n-9', start: 168, length: 24, pitch: 48, vel: 0.8 } },
    { op: 'paramSet', trackId: 't-3', param: 'amp.attack', value: 800 },
    { op: 'batch', edits: [{ op: 'trackSet', trackId: 't-3', key: 'name', value: 'Pad wide' }] },
  ] });
  // Remove and put back with the restore ops (taken from the real undos).
  const restoreP3 = add({ op: 'patternRemove', patternId: 'p-3' });
  add({ op: 'placeAdd', placement: { id: 'l-5', patternId: 'p-1', startStep: 128, lengthSteps: 16 } });
  add(restoreP3);
  add({ op: 'patchLoad', trackId: 't-2', params: { 'kick.tune': -5, 'snare.level': 0.6, 'kit.drive': 0.3 }, padNames: { kick: 'Boom' } });
  add({ op: 'padName', trackId: 't-2', pad: 'kick', name: '' });
  add({ op: 'padName', trackId: 't-2', pad: 'snare', name: 'Snap' });
  // A sidechain link to t-3, so removing t-3 clears it and the restore (a batch) puts it back.
  add({ op: 'fxSet', trackId: 't-1', fxId: 'fx-3', key: 'link', value: 't-3' });
  const restoreT3 = add({ op: 'trackRemove', trackId: 't-3' });
  add({ op: 'trackAdd', track: createTrack(defs, 'drums', 't-4', 'Perc', 11) });
  add(restoreT3);
  add({ op: 'trackRemove', trackId: 't-4' });
  add({ op: 'patternAdd', pattern: createPattern('p-5', 't-1', 'Fill', 8), slot: 0 });
  add({ op: 'songSet', key: 'bpm', value: 140.5 });
  // Format 2: swing shares, chance, repeat, row lengths (set, changed, cleared, and carried by restores).
  add({ op: 'songSet', key: 'swing', value: 0.65 });
  add({ op: 'trackSet', trackId: 't-2', key: 'swing', value: 0.5 });
  add({ op: 'trackSet', trackId: 't-3', key: 'swing', value: 0 });
  add({ op: 'noteAdd', patternId: 'p-2', note: { id: 'n-10', start: 36, length: 6, pitch: 37, vel: 0.7, chance: 0.5, repeat: 3 } });
  add({ op: 'noteSet', patternId: 'p-2', noteId: 'n-4', changes: { chance: 0.25 } });
  add({ op: 'noteSet', patternId: 'p-2', noteId: 'n-5', changes: { repeat: 4, start: 101 } });
  add({ op: 'noteSet', patternId: 'p-1', noteId: 'n-1', changes: { chance: 0.8, repeat: 2 } });
  add({ op: 'rowSet', patternId: 'p-2', pitch: 36, steps: 3 });
  add({ op: 'rowSet', patternId: 'p-2', pitch: 37, steps: 5 });
  add({ op: 'rowSet', patternId: 'p-2', pitch: 36, steps: 7 });
  add({ op: 'rowSet', patternId: 'p-1', pitch: 44, steps: 12 });
  add({ op: 'rowSet', patternId: 'p-2', pitch: 37, steps: 0 });
  const restoreP2 = add({ op: 'patternRemove', patternId: 'p-2' });
  add(restoreP2);
  const restoreT2 = add({ op: 'trackRemove', trackId: 't-2' });
  add(restoreT2);
  add({ op: 'batch', edits: [
    { op: 'rowSet', patternId: 'p-4', pitch: 60, steps: 48 },
    { op: 'noteSet', patternId: 'p-4', noteId: 'n-8', changes: { repeat: 2, chance: 0.9 } },
  ] });
  // Format 3: blocks trimmed from the left, with a name and a colour of their own, switched to
  // another pattern, split in two; markers (added, moved, renamed, removed); and the restores
  // that carry trimmed blocks.
  add({ op: 'placeAdd', placement: { id: 'l-6', patternId: 'p-3', startStep: 160, lengthSteps: 20, offsetSteps: 4, name: 'Bass run', color: 2 } });
  add({ op: 'placeSet', placementId: 'l-3', changes: { startStep: 84, lengthSteps: 12, offsetSteps: 4 } });
  add({ op: 'placeSet', placementId: 'l-5', changes: { name: 'Outro bass' } });
  add({ op: 'placeSet', placementId: 'l-5', changes: { color: 6 } });
  add({ op: 'placeSet', placementId: 'l-5', changes: { patternId: 'p-5', lengthSteps: 5 } });
  add({ op: 'placeSet', placementId: 'l-2', changes: { lengthSteps: 3 } });
  add({ op: 'batch', edits: [
    { op: 'placeSet', placementId: 'l-4', changes: { lengthSteps: 40 } },
    { op: 'placeAdd', placement: { id: 'l-7', patternId: 'p-4', startStep: 40, lengthSteps: 88, offsetSteps: 40 } },
  ] });
  add({ op: 'placeSet', placementId: 'l-6', changes: { offsetSteps: 0, color: -1, name: '' } });
  add({ op: 'markerAdd', marker: { id: 'k-1', step: 0, name: 'Intro' } });
  add({ op: 'markerAdd', marker: { id: 'k-2', step: 64 } });
  add({ op: 'markerAdd', marker: { id: 'k-3', step: 128, name: 'Drop' } });
  add({ op: 'markerSet', markerId: 'k-2', changes: { name: 'Verse' } });
  add({ op: 'markerSet', markerId: 'k-3', changes: { step: 144, name: 'Late drop' } });
  add({ op: 'markerRemove', markerId: 'k-1' });
  const restoreP4 = add({ op: 'patternRemove', patternId: 'p-4' });
  add(restoreP4);
  const restoreT1 = add({ op: 'trackRemove', trackId: 't-1' });
  add(restoreT1);

  return { edits, hash: hashSong(song) };
}
