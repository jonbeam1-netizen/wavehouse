// Batch 3 (items 22 A, C): this player's own defaults in Settings, kept on this PC (save.js), never
// in the song:
//   PC piano octave       where the PC keyboard's piano starts (the - and = keys move it too, and
//                         that is kept as well)
//   Piano roll snap       the snap the piano roll starts with
//   Playlist snap         the snap the playlist starts with
//   New note length       the length a new note in the piano roll gets at first (after that it takes
//                         the length of the last note touched, as before)
// A pick also applies at once, so what Settings shows is what the screens do now.

import { SNAPS, PL_SNAP_CHOICES, NOTE_LENGTHS, plSnapId } from './uiState.js';
import * as A from './input/actions.js';

/**
 * @typedef {Object} PrefsDeps
 * @property {import('./uiState.js').UiState} ui
 * @property {import('./save.js').Settings} settings
 * @property {(s: import('./save.js').Settings) => void} saveSettings
 * @property {(what: string) => void} redraw
 * @property {() => ((n: number) => {octave: number, base: number})|null} piano   the input layer's setOctave, once there
 */

/**
 * The settings as the screens show them (ui.prefs), from the saved settings.
 * @param {import('./save.js').Settings} s
 * @returns {import('./uiState.js').Prefs}
 */
export function prefsOf(s) {
  return { pcOctave: s.pcOctave || 0, rollSnap: s.rollSnap || 24, plSnap: plSnapId(s.plSnap), noteLen: s.noteLen || 24 };
}

/**
 * Puts the saved defaults on the screens' state (at the start of a visit).
 * @param {import('./uiState.js').UiState} ui
 * @param {import('./save.js').Settings} s
 * @returns {void}
 */
export function applyPrefs(ui, s) {
  ui.prefs = prefsOf(s);
  ui.roll.snap = ui.prefs.rollSnap;
  ui.roll.lastLength = ui.prefs.noteLen;
  ui.playlist.snap = ui.prefs.plSnap;
  // Item 95: the playlist's "Main" snap follows the top bar's Snap button.
  ui.recSnap = !!s.recSnap;
}

/**
 * @param {PrefsDeps} deps
 * @returns {{handle: (type: string, action: any) => boolean}}
 */
export function createPrefsActions(deps) {
  const { ui, settings, redraw } = deps;

  /** @returns {void} */
  function keep() {
    deps.saveSettings(settings);
    ui.prefs = prefsOf(settings);
    redraw('top');
    redraw('title');
  }

  /**
   * @param {string} type
   * @param {any} a
   * @returns {boolean}
   */
  function handle(type, a) {
    if (type === A.ACTION_OCTAVE_CHANGE) {
      // The - and = keys: kept too (the app also moves the piano's letters, so not handled here alone).
      if (Number.isInteger(a.octave)) { settings.pcOctave = a.octave; deps.saveSettings(settings); ui.prefs = prefsOf(settings); redraw('top'); }
      return false;
    }
    if (type !== A.ACTION_SETTING_PICK) return false;
    const v = Number(a.value);
    switch (a.key) {
      case 'pcOctave': {
        const set = deps.piano();
        if (!set || !Number.isInteger(v)) return true;
        const got = set(v);
        settings.pcOctave = got.octave;
        ui.pcBase = got.base;
        keep();
        redraw('piano');
        redraw('roll');
        return true;
      }
      case 'rollSnap':
        if (!SNAPS.some((s) => Number(s.id) === v)) return true;
        settings.rollSnap = v;
        ui.roll.snap = v;
        keep();
        redraw('roll');
        return true;
      case 'plSnap': {
        // Item 95: snap ids are words ('beat'), not numbers.
        const id = String(a.value);
        if (!PL_SNAP_CHOICES.some((s) => s.id === id)) return true;
        settings.plSnap = id;
        ui.playlist.snap = id;
        keep();
        redraw('playlist');
        return true;
      }
      case 'noteLen':
        if (!NOTE_LENGTHS.some((s) => s.id === v)) return true;
        settings.noteLen = v;
        ui.roll.lastLength = v;
        keep();
        redraw('roll');
        return true;
      default:
        return true;
    }
  }

  return { handle };
}
