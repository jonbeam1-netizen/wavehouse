// Item 92: the note properties box of the piano roll (FL's double-click on a note). A sheet with a
// see-through cover behind it (a click beside it closes it, as Escape and Done do), placed beside
// the note when it opens. It shows the note's own values as knobs: velocity, pan, release, chance,
// repeat and slide (release and slide only for instruments that play keys), and, for one note,
// its key, where it starts and how long it is. With several picked notes it sets them all (then
// without the key and the times, as in FL). Reset puts back the values from when it opened.
//
// Every turn of a knob is a paramChange with scope 'note' (appRoll.js makes it note edits: one
// undo step per drag, sent to friends as usual). It only draws from the song and the uiState.
// Its words are in data/hints.json "screen" (noteProps.*); its knobs' sentences under "params"
// (ui.note.*).

import * as W from './widgets/index.js';
import { noteValues, playsKeys, TICKS_PER_STEP, MAX_PATTERN_STEPS } from '../song/song.js';
import { ACTION_CANCEL, ACTION_ROLL_PROPS_RESET } from '../input/actions.js';
import { MIN_VEL } from './seqLane.js';

/** @typedef {import('../uiState.js').UiState} UiState */
/** @typedef {import('../song/song.js').Note} Note */

/**
 * What the pane tells the box.
 * @typedef {Object} NotePropsInfo
 * @property {Object<string, Note>} notes     the notes of the part on show
 * @property {string} kind                    the instrument's kind
 * @property {DOMRect|null} anchor            where the note is on the screen (null: off screen)
 */

/**
 * @param {Object<string, any>} screen   data/hints.json "screen"
 * @returns {{el: HTMLElement, waiting: () => boolean, update: (ui: UiState, info: NotePropsInfo|null) => void}}
 */
export function createNoteProps(screen) {
  /** @param {string} key @param {string} fallback @returns {string} */
  const say = (key, fallback) => (typeof screen['noteProps.' + key] === 'string' ? screen['noteProps.' + key] : fallback);
  const root = W.el('div', 'roll-menu-pop note-props-pop');
  root.hidden = true;
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet roll-menu note-props');
  root.append(backdrop, sheet);
  const title = W.el('p', 'menu-title');

  /** @type {{id: string, keysOnly: boolean, w: {el: HTMLElement, update: (s: any) => void}}[]} */
  const knobs = [
    { id: 'vel', keysOnly: false, def: { id: 'vel', name: say('vel', 'Velocity'), kind: 'number', min: MIN_VEL, max: 1, default: 0.8, unit: '%', curve: 'lin' } },
    { id: 'pan', keysOnly: false, def: { id: 'pan', name: say('pan', 'Pan'), kind: 'number', min: -1, max: 1, default: 0, curve: 'lin' } },
    { id: 'release', keysOnly: true, def: { id: 'release', name: say('release', 'Release'), kind: 'number', min: 0.25, max: 4, default: 1, unit: 'x', curve: 'exp' } },
    { id: 'chance', keysOnly: false, def: { id: 'chance', name: say('chance', 'Chance'), kind: 'number', min: 0, max: 1, default: 1, unit: '%', curve: 'lin' } },
    { id: 'repeat', keysOnly: false, def: { id: 'repeat', name: say('repeat', 'Repeat'), kind: 'number', min: 1, max: 4, default: 1, step: 1, curve: 'lin' } },
    { id: 'slide', keysOnly: true, def: { id: 'slide', name: say('slide', 'Slide'), kind: 'number', min: 0, max: 1000, default: 0, unit: 'ms', curve: 'lin' } },
  ].map((k) => ({ id: k.id, keysOnly: k.keysOnly, w: W.createKnob({ def: /** @type {any} */ (k.def), scope: 'note', size: 'sm' }) }));
  const knobRow = W.el('div', 'note-props-knobs');
  knobRow.append(...knobs.map((k) => k.w.el));

  // One note: its key (a knob that reads as a note name), where it starts and how long it is, in steps.
  const keyKnob = W.createKnob({ def: /** @type {any} */ ({ id: 'root', name: say('key', 'Key'), kind: 'number', min: 0, max: 127, default: 60, step: 1, curve: 'lin' }), scope: 'note', size: 'sm' });
  const startBox = W.createNumberBox({ def: /** @type {any} */ ({ id: 'start', name: say('start', 'Starts at'), kind: 'number', min: 0, max: MAX_PATTERN_STEPS, default: 0 }), scope: 'note', label: say('start', 'Starts at'), unit: say('steps', 'steps'), digits: 2 });
  const lengthBox = W.createNumberBox({ def: /** @type {any} */ ({ id: 'length', name: say('length', 'Length'), kind: 'number', min: 0.25, max: MAX_PATTERN_STEPS, default: 1 }), scope: 'note', label: say('length', 'Length'), unit: say('steps', 'steps'), digits: 2 });
  const timeRow = W.el('div', 'note-props-time');
  timeRow.append(keyKnob.el, startBox.el, lengthBox.el);

  const many = W.el('p', 'menu-note note-props-many');
  const reset = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn', say('reset', 'Reset')));
  reset.type = 'button';
  reset.dataset.action = ACTION_ROLL_PROPS_RESET;
  reset.dataset.hint = 'noteProps.reset';
  const done = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn is-on', say('done', 'Done')));
  done.type = 'button';
  done.dataset.action = ACTION_CANCEL;
  done.dataset.hint = 'noteProps.done';
  const buttons = W.el('div', 'note-props-buttons');
  buttons.append(reset, done);
  sheet.append(title, knobRow, timeRow, many, buttons);
  sheet.dataset.hint = 'noteProps';

  /** The box (uiState.noteProps) it was last placed for. */
  /** @type {any} */
  let placedFor = null;
  /** Whether it was placed without knowing where its note is. */
  let placedBlind = false;

  return {
    el: root,
    /** @returns {boolean} open, and placed before its note was drawn (the pane draws, then asks again) */
    waiting() { return placedBlind && !root.hidden; },
    update(ui, info) {
      const np = ui.noteProps;
      const n = np && info ? info.notes[np.id] : null;
      root.hidden = !n;
      if (!np || !info || !n) { placedFor = null; return; }
      const keys = playsKeys(info.kind);
      const one = np.ids.length === 1;
      const v = Object.assign({ vel: n.vel }, noteValues(n));
      for (const k of knobs) {
        k.w.el.hidden = k.keysOnly && !keys;
        k.w.update({ value: /** @type {any} */ (v)[k.id] });
      }
      timeRow.hidden = !one;
      keyKnob.el.hidden = !keys;
      if (one) {
        keyKnob.update({ value: n.pitch });
        startBox.update({ value: n.start / TICKS_PER_STEP });
        lengthBox.update({ value: n.length / TICKS_PER_STEP });
      }
      W.setText(title, one ? say('title', 'Note properties') : say('titleMany', 'Note properties · {n} notes').split('{n}').join(String(np.ids.length)));
      W.setText(many, one ? '' : say('many', 'Sets every picked note. The key and the times show for one note.'));
      // Beside the note, once when it opens (so it stays put under the pointer while its knobs turn).
      // (Placed in the middle when the note was not drawn yet; beside it as soon as it is.)
      if (placedFor !== np || (placedBlind && info.anchor)) {
        placedFor = np;
        placedBlind = !info.anchor;
        const box = sheet.getBoundingClientRect();
        const a = info.anchor;
        const gap = 6;
        let left = a ? a.right + gap : (window.innerWidth - box.width) / 2;
        if (a && left + box.width > window.innerWidth - 4) left = a.left - gap - box.width;
        const top = a ? a.top : (window.innerHeight - box.height) / 2;
        sheet.style.left = Math.round(Math.max(4, Math.min(window.innerWidth - box.width - 4, left))) + 'px';
        sheet.style.top = Math.round(Math.max(4, Math.min(window.innerHeight - box.height - 4, top))) + 'px';
      }
    },
  };
}
