// The sustain pedal (batch 5b, item 24 A): part of the input layer. It sits between the devices
// (the PC keys, the piano strip, a MIDI keyboard) and the game: while the pedal is down, a key that
// is let go keeps sounding; its noteOff is held back and sent when the pedal lifts. So the sound,
// the recording (a recorded note lasts until the pedal lifts, as on a piano) and the arp all see
// the same thing, and nothing outside the input layer knows about the pedal.
//
// The pedal is down while any of its sources holds it: a MIDI keyboard's pedal (controller 64,
// input/midi.js) or the PC key named in data/keymap.json "piano.sustain" (input/keyboard.js).
// A key played again while it is held by the pedal is struck again (the game lets go of the old
// note first, as it does for any key played twice). Sent to the game besides the notes:
//
//   sustain { down: boolean }    whenever the pedal goes down or lifts
//
//   const sus = createSustain(emit)
//   sus.pass(type, fields)    true: send this action on; false: it was held back (a noteOff)
//   sus.pedal(source, down)   'midi' or 'key'; down true / false
//   sus.lift()                lifts the pedal from every source (the window lost focus)

import { ACTION_NOTE_ON, ACTION_NOTE_OFF, ACTION_SUSTAIN } from './actions.js';

/**
 * @typedef {Object} Sustain
 * @property {(type: string, fields: any) => boolean} pass
 * @property {(source: string, down: boolean) => void} pedal
 * @property {() => void} lift
 * @property {() => boolean} isDown
 */

/**
 * @param {(type: string, fields: Object) => void} emit   sends an action to the game (past the pedal)
 * @returns {Sustain}
 */
export function createSustain(emit) {
  /** @type {Set<string>} the sources holding the pedal down now */
  const holding = new Set();
  /** @type {Map<number, any>} pitch -> the noteOff held back (its fields, via included) */
  const held = new Map();

  /** @returns {void} */
  function release() {
    const offs = [...held.values()];
    held.clear();
    for (const f of offs) emit(ACTION_NOTE_OFF, f);
  }

  return {
    pass(type, fields) {
      if (type === ACTION_NOTE_OFF && holding.size > 0 && fields && Number.isFinite(fields.pitch)) {
        const f = Object.assign({}, fields);
        delete f.type;
        held.set(fields.pitch, f);
        return false;
      }
      // Played again while the pedal holds it: the game strikes it again; it is no longer held.
      if (type === ACTION_NOTE_ON && fields && held.has(fields.pitch)) held.delete(fields.pitch);
      return true;
    },
    pedal(source, down) {
      const was = holding.size > 0;
      if (down) holding.add(source); else holding.delete(source);
      const now = holding.size > 0;
      if (was === now) return;
      if (!now) release();
      emit(ACTION_SUSTAIN, { down: now });
    },
    lift() {
      if (holding.size === 0) return;
      holding.clear();
      release();
      emit(ACTION_SUSTAIN, { down: false });
    },
    isDown: () => holding.size > 0,
  };
}
