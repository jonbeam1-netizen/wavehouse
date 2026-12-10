// The piano roll's menus, built the way the sequencer's are (view/seqMenu.js): a sheet with a
// see-through cover behind it, so a click anywhere else closes it. It sits under the button that
// opened it. Three pages:
//   tools   quantize, legato, chop, glue, flip, strum, arpeggiate, select all / invert, duplicate
//   scale   the key and the scale that are lit in the roll, and "snap to scale"
//   chord   the chord a drawn note is stamped as
// A new tool is one more button in the tools page below (and one more case in appRoll.js `tool`).
// It only draws from the uiState; appRoll.js does the work.

import * as W from './widgets/index.js';
import { music } from '../musicData.js';
import { STRUM_AMOUNTS, ARP_DIRS } from '../uiState.js';
import { ACTION_CANCEL, ACTION_ROLL_TOOL, ACTION_ROLL_CHORD } from '../input/actions.js';

/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * What the pane tells the menu.
 * @typedef {Object} RollMenuInfo
 * @property {DOMRect|null} anchor   the button the menu belongs to
 * @property {number} picked         how many notes are picked
 * @property {string} gridLabel      the grid the tools work on ("1/16")
 * @property {boolean} drums         the track is a drum track (no scale, no chords, no octaves)
 */

/**
 * @param {string} cls
 * @param {string} text
 * @param {string} action
 * @param {Object<string, string>} [data]
 * @param {string} [title]
 * @returns {HTMLButtonElement}
 */
function button(cls, text, action, data, title) {
  const b = /** @type {HTMLButtonElement} */ (W.el('button', cls, text));
  b.type = 'button';
  b.dataset.action = action;
  if (data) for (const [k, v] of Object.entries(data)) b.dataset[k] = v;
  if (title) b.dataset.hint = title;
  return b;
}

/**
 * A tool button.
 * @param {string} text
 * @param {string} tool
 * @param {string} title
 * @returns {HTMLButtonElement}
 */
function toolButton(text, tool, title) {
  return button('pill-btn', text, ACTION_ROLL_TOOL, { tool }, title);
}

/**
 * A line of the menu: a caption, then its controls.
 * @param {string} caption
 * @param {(HTMLElement|string)[]} parts
 * @returns {HTMLElement}
 */
function line(caption, parts) {
  const row = W.el('div', 'roll-menu-line');
  if (caption) row.append(W.el('span', 'roll-menu-caption', caption));
  row.append(...parts);
  return row;
}

/**
 * A stepper for one of the piano roll's own numbers (scope 'roll'; appRoll.js keeps them).
 * @param {string} id
 * @param {string} name
 * @param {string[]} choices
 * @returns {{el: HTMLElement, update: (state: {value: number}) => void}}
 */
function stepper(id, name, choices) {
  return W.createChoice({ def: { id, name, kind: 'choice', min: 0, max: choices.length - 1, choices }, scope: 'roll', list: false, width: '5.6rem' });
}

/**
 * @returns {{el: HTMLElement, update: (ui: UiState, info: RollMenuInfo|null) => void}}
 */
export function createRollMenu() {
  const root = W.el('div', 'roll-menu-pop');
  root.hidden = true;
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet roll-menu');
  root.append(backdrop, sheet);
  const title = W.el('p', 'menu-title');

  // ---- tools ----
  const tools = W.el('div', 'roll-menu-page');
  const strumAmount = stepper('strum', 'How far apart', STRUM_AMOUNTS.map((a) => a.label));
  const arpDir = stepper('arpDir', 'Direction', ARP_DIRS.map((d) => d.label));
  const arpOct = stepper('arpOct', 'Octaves', ['1 octave', '2 octaves', '3 octaves']);
  const toolsNote = W.el('p', 'menu-note');
  tools.append(
    line('Quantize', [
      toolButton('Starts', 'quantize', 'Move every start to the nearest grid line; lengths stay (Ctrl+Q)'),
      toolButton('Starts and ends', 'quantizeEnds', 'Move every start and every end to the nearest grid line'),
    ]),
    line('Length', [
      toolButton('Legato', 'legato', 'Hold every note until the next one starts (Ctrl+L)'),
      toolButton('Chop', 'chop', 'Cut every note into pieces one grid step long (Ctrl+U)'),
      toolButton('Glue', 'glue', 'Join the picked notes of the same pitch into one (Ctrl+G)'),
    ]),
    line('Flip', [
      toolButton('In time', 'flipTime', 'Play the notes back to front'),
      toolButton('In pitch', 'flipPitch', 'Turn the notes upside down, between their lowest and highest'),
    ]),
    W.el('div', 'menu-rule'),
    line('Strum', [
      strumAmount.el,
      toolButton('Up', 'strumUp', 'Start the notes of each chord one after another, lowest first'),
      toolButton('Down', 'strumDown', 'Start the notes of each chord one after another, highest first'),
    ]),
    line('Arpeggio', [arpDir.el, arpOct.el]),
    line('', [toolButton('Arpeggiate', 'arp', 'Turn each chord into a run of single notes, one per grid step, for as long as the chord lasted')]),
    W.el('div', 'menu-rule'),
    line('Pick', [
      toolButton('All', 'selectAll', 'Pick every note (Ctrl+A)'),
      toolButton('Invert', 'invert', 'Pick the notes that are not picked, and let go of the ones that are (Ctrl+I)'),
      toolButton('Duplicate', 'duplicate', 'Copy the picked notes to right after themselves (Ctrl+D or Ctrl+B)'),
    ]),
    toolsNote,
  );

  // ---- scale ----
  const scalePage = W.el('div', 'roll-menu-page');
  const keyBox = stepper('key', 'Key', music.keys);
  /** @type {{el: HTMLElement, update: (state: {value: number}) => void}|null} */
  let scaleBox = null;
  let scaleCount = -1;
  const scaleSlot = W.el('div', 'roll-menu-slot');
  const snapToggle = W.createToggle({ def: { id: 'scaleSnap', name: 'Snap notes to the scale', kind: 'toggle', min: 0, max: 1 }, scope: 'roll', look: 'pill', label: 'Snap notes to the scale' });
  snapToggle.el.classList.add('roll-menu-toggle');
  scalePage.append(
    line('Key', [keyBox.el]),
    line('Scale', [scaleSlot]),
    line('', [snapToggle.el]),
    W.el('p', 'menu-note', 'The rows of the scale stay bright and the key note is marked. With snap on, notes you draw or move land on the scale, and the up and down arrows step along it. The scale is your own writing help: it is not saved in the song.'),
  );

  // ---- chord ----
  const chordPage = W.el('div', 'roll-menu-page');
  const chordGrid = W.el('div', 'roll-chords');
  /** @type {HTMLButtonElement[]} */
  let chordButtons = [];
  chordPage.append(
    chordGrid,
    W.el('p', 'menu-note', 'With a chord chosen, Draw and Paint put in the whole chord: the note you click is its lowest.'),
  );

  sheet.append(title, tools, scalePage, chordPage);
  /** The open menu (uiState.rollMenu) the sheet was last placed for. */
  /** @type {any} */
  let placedFor = null;

  return {
    el: root,
    update(ui, info) {
      const m = ui.rollMenu;
      root.hidden = !m || !info;
      if (!m || !info) { placedFor = null; return; }
      const page = m.page;
      tools.hidden = page !== 'tools';
      scalePage.hidden = page !== 'scale';
      chordPage.hidden = page !== 'chord';
      if (page === 'tools') {
        W.setText(title, info.picked ? 'Tools · ' + info.picked + (info.picked === 1 ? ' picked note' : ' picked notes') : 'Tools · every note');
        strumAmount.update({ value: ui.roll.strum });
        arpDir.update({ value: ui.roll.arp.dir });
        arpOct.update({ value: (info.drums ? 1 : ui.roll.arp.octaves) - 1 });
        W.setClass(arpOct.el, 'is-off', info.drums);
        W.setText(toolsNote, 'The tools work on the picked notes, or on every note of the pattern when none is picked. The grid is the snap: ' + info.gridLabel + '.');
      } else if (page === 'scale') {
        W.setText(title, 'Scale');
        keyBox.update({ value: ui.roll.key });
        if (!scaleBox || scaleCount !== music.scales.length) {
          scaleCount = music.scales.length;
          scaleBox = stepper('scale', 'Scale', ['None'].concat(music.scales.map((s) => s.name)));
          scaleSlot.replaceChildren(scaleBox.el);
        }
        const at = music.scales.findIndex((s) => s.id === ui.roll.scale);
        scaleBox.update({ value: at + 1 });
        snapToggle.update({ value: ui.roll.scaleSnap ? 1 : 0, off: at < 0 });
      } else {
        W.setText(title, 'Chord stamp');
        if (chordButtons.length !== music.chords.length + 1) {
          chordButtons = [button('menu-item roll-chord', 'None (one note)', ACTION_ROLL_CHORD, { id: '' })]
            .concat(music.chords.map((c) => button('menu-item roll-chord', c.name, ACTION_ROLL_CHORD, { id: c.id })));
          chordGrid.replaceChildren(...chordButtons);
        }
        for (const b of chordButtons) W.setClass(b, 'is-current', (b.dataset.id || '') === ui.roll.chord);
      }
      // Under the button it belongs to; above it when there is no room below. Placed once when
      // it opens, so it stays put under the pointer while its steppers are clicked (the button's
      // own text, and with it the button's place, may change with every click).
      if (info.anchor && placedFor !== m) {
        placedFor = m;
        const box = sheet.getBoundingClientRect();
        const gap = 3;
        const below = info.anchor.bottom + gap + box.height <= window.innerHeight - 4;
        const top = below ? info.anchor.bottom + gap : Math.max(4, info.anchor.top - gap - box.height);
        sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, info.anchor.left)) + 'px';
        sheet.style.top = top + 'px';
      }
    },
  };
}
