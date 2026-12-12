// The sequencer's menus. One for a row of steps: its tools. It opens from the small button on a
// row or a right click on the row's name, and sits just under (or above) that row so the row
// itself stays in view. Two pages: the tools, and the even spread (hits, rotate, over how many
// steps) with a small picture of the result.
// One for an instrument (its own line; item 124: also from the name on its window's title bar,
// view/instrumentPanel.js, which makes its own copy of this menu): open its piano roll, the tools for its steps (while its
// line shows steps), step rows for each key (a synth), its name, its colour, its share of the
// song's swing, and remove. Batch 3 (item 22 L): a synth's or a sampler's "Save as my preset…"
// (it asks for a name, then keeps the sound in My sounds on this PC; appMine.js).
// A new row tool is one more line in the row page below.
// It only draws from the uiState; appSeq.js does the work (the name, the colour and removing an
// instrument are track actions that app.js does).

import * as W from './widgets/index.js';
import { evenSpread } from '../input/paramMath.js';
import { TRACK_COLORS } from '../song/song.js';
import { EUCLID_SPANS, EUCLID_MAX, HUMANIZE_AMOUNTS, euclidSpan } from '../uiState.js';
import {
  ACTION_CANCEL, ACTION_SEQ_ROW_TOOL, ACTION_SEQ_MENU_PAGE, ACTION_SEQ_MENU, ACTION_SEQ_FOLD, ACTION_ROLL_OPEN,
  ACTION_TRACK_RENAME, ACTION_TRACK_COLOR, ACTION_TRACK_REMOVE, ACTION_MINE_ASK,
} from '../input/actions.js';

/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * What the pane tells the menu about the row or track it is open on.
 * @typedef {Object} MenuInfo
 * @property {string} trackId
 * @property {string} trackName
 * @property {'synth'|'drums'|'sampler'} kind
 * @property {number} color          the instrument's colour (0..11)
 * @property {string} rowName        '' for an instrument's own menu
 * @property {boolean} synth         the instrument plays keys (a synth or a sampler)
 * @property {boolean} canRemoveRow  the row is a synth's step row for one key (it can be taken away)
 * @property {boolean} lineSteps     the instrument's own line shows step buttons
 * @property {number} linePitch      the key those steps play
 * @property {boolean} open          the instrument is opened into rows under its line
 * @property {number} shownSteps     16th steps the picked pattern shows
 * @property {number} rowSteps       the row's own loop length in 16th steps, 0 when it has none
 * @property {number} rowCells       how many shown steps the row has
 * @property {number} trackSwing     the instrument's share of the song's swing (0..1)
 * @property {DOMRect|null} anchor   the row or line the menu belongs to
 * @property {boolean} [here]         item 124: opened from the instrument's own window (its title bar):
 *                                    the sequencer's own lines (step tools, step rows) are left out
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
 * A line of the menu: a caption, then its controls.
 * @param {string} caption
 * @param {(HTMLElement|string)[]} parts
 * @returns {HTMLElement}
 */
function line(caption, parts) {
  const row = W.el('div', 'seq-menu-line');
  if (caption) row.append(W.el('span', 'seq-menu-caption', caption));
  row.append(...parts);
  return row;
}

/**
 * A stepper for one of the sequencer's own numbers (scope 'seq'; appSeq.js keeps them).
 * @param {string} id
 * @param {string} name
 * @param {string[]} choices
 * @returns {{el: HTMLElement, update: (state: {value: number}) => void}}
 */
function stepper(id, name, choices) {
  return W.createChoice({ def: { id, name, kind: 'choice', min: 0, max: choices.length - 1, choices }, scope: 'seq', list: false, width: '4.2rem' });
}

/**
 * @param {Object<string, any>} [words]   data/hints.json "screen"
 * @returns {{el: HTMLElement, update: (ui: UiState, info: MenuInfo|null) => void}}
 */
export function createSeqMenu(words) {
  const root = W.el('div', 'seq-menu-pop');
  root.hidden = true;
  // A see-through cover behind the menu: a click anywhere else closes it.
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet seq-menu');
  root.append(backdrop, sheet);
  const title = W.el('p', 'menu-title');

  // ---- a row: its tools ----
  const main = W.el('div', 'seq-menu-page');
  const fills = [2, 4, 8].map((n) => button('pill-btn', String(n), ACTION_SEQ_ROW_TOOL, { tool: 'fill', n: String(n) }, 'Put a hit on every ' + n + ' steps (hits already there stay)'));
  const spread = button('menu-item', 'Even spread…', ACTION_SEQ_MENU_PAGE, { page: 'euclid' }, 'Spread a number of hits evenly over the row');
  const left = button('pill-btn', '◂ Left', ACTION_SEQ_ROW_TOOL, { tool: 'shiftLeft' }, 'Move every hit one step earlier; the first comes back in at the end (Ctrl+Shift+Left)');
  const right = button('pill-btn', 'Right ▸', ACTION_SEQ_ROW_TOOL, { tool: 'shiftRight' }, 'Move every hit one step later; the last comes back in at the start (Ctrl+Shift+Right)');
  const copy = button('pill-btn', 'Copy row', ACTION_SEQ_ROW_TOOL, { tool: 'copy' }, 'Copy this row’s hits (Ctrl+C)');
  const paste = button('pill-btn', 'Paste row', ACTION_SEQ_ROW_TOOL, { tool: 'paste' }, 'Replace this row with the copied hits (Ctrl+V). Works on any row, in any pattern.');
  const amount = stepper('humanize', 'Humanize amount', HUMANIZE_AMOUNTS.map((a) => '±' + Math.round(a * 100) + '%'));
  const humanize = button('pill-btn', 'Apply', ACTION_SEQ_ROW_TOOL, { tool: 'humanize' }, 'Move every velocity of this row a little, up or down, by chance. Each click is one undo step.');
  // The row's own loop length: a stepper made again whenever the pattern's length changes.
  const lengthSlot = W.el('div', 'seq-menu-slot');
  /** @type {{el: HTMLElement, update: (state: {value: number}) => void}|null} */
  let lengthBox = null;
  let lengthSteps = 0;
  const lengthClear = button('pill-btn', 'Pattern', ACTION_SEQ_ROW_TOOL, { tool: 'lengthClear' }, 'Loop with the pattern again (no length of its own)');
  const lengthLine = line('Length', [lengthSlot, lengthClear]);
  lengthLine.dataset.hint = 'A row can loop at its own length, in steps, against the rest of the pattern. Also: drag the marker at the end of the row.';
  const clear = button('menu-item', 'Clear row', ACTION_SEQ_ROW_TOOL, { tool: 'clear' }, 'Take every hit off this row');
  const remove = button('menu-item', 'Remove row', ACTION_SEQ_ROW_TOOL, { tool: 'remove' }, 'Take this step row away, with the notes on it');
  main.append(
    line('Fill every', [...fills, W.el('span', 'seq-menu-unit', 'steps')]),
    spread,
    W.el('div', 'menu-rule'),
    line('Shift', [left, right]),
    line('', [copy, paste]),
    W.el('div', 'menu-rule'),
    lengthLine,
    line('Humanize', [amount.el, humanize]),
    W.el('div', 'menu-rule'),
    clear,
    remove,
  );

  // ---- a row: even spread ----
  const euclid = W.el('div', 'seq-menu-page');
  const numbers = Array.from({ length: EUCLID_MAX + 1 }, (_, i) => String(i));
  const hits = stepper('euclidHits', 'Hits', numbers);
  const rotate = stepper('euclidRotate', 'Rotate', numbers.slice(0, EUCLID_MAX));
  const over = stepper('euclidSpan', 'Over', EUCLID_SPANS.map((n) => (n ? n + ' steps' : 'The row')));
  const strip = W.el('div', 'seq-spread');
  const apply = button('button button-main seq-menu-apply', 'Apply', ACTION_SEQ_ROW_TOOL, { tool: 'euclid' }, 'Write this spread to the row (one undo step)');
  const back = button('pill-btn', 'Back', ACTION_SEQ_MENU_PAGE, { page: 'main' });
  euclid.append(
    line('Hits', [hits.el]),
    line('Rotate', [rotate.el]),
    line('Over', [over.el]),
    strip,
    W.el('p', 'menu-note', 'The outlines on the row show the result. Nothing changes until you apply.'),
    line('', [apply, back]),
  );

  // ---- an instrument: its piano roll, its steps, its name, colour and swing share, remove ----
  const trackPage = W.el('div', 'seq-menu-page');
  const openRoll = button('menu-item', 'Open the piano roll', ACTION_ROLL_OPEN, {}, 'Write this instrument’s notes for the picked pattern in the piano roll');
  const stepTools = button('menu-item', 'Step tools…', ACTION_SEQ_MENU, {}, 'Fill, even spread, shift, copy and paste, length, humanize and clear for the steps on this line');
  const keyRows = button('menu-item', 'Step rows for each key', ACTION_SEQ_FOLD, {}, 'Open this synth into a row of steps for every key it plays, with a line to add more keys');
  const saveMine = button('menu-item seq-menu-mine', words && typeof words['mine.saveMenu'] === 'string' ? words['mine.saveMenu'] : 'Save as my preset…', ACTION_MINE_ASK, {}, '');
  saveMine.dataset.hint = 'mine.saveMenu';
  const nameField = /** @type {HTMLInputElement} */ (W.el('input', 'name-field seq-menu-field'));
  nameField.type = 'text';
  nameField.maxLength = 64;
  nameField.spellcheck = false;
  nameField.autocomplete = 'off';
  nameField.dataset.change = ACTION_TRACK_RENAME;
  nameField.setAttribute('aria-label', 'Name of the instrument');
  const swatches = W.el('div', 'pl-swatches');
  /** @type {HTMLButtonElement[]} */
  const swatchButtons = [];
  for (let i = 0; i < TRACK_COLORS; i++) {
    const b = button('pl-swatch', '', ACTION_TRACK_COLOR, { color: String(i) }, 'Colour ' + (i + 1));
    b.style.setProperty('--swatch', 'var(--track-' + i + ')');
    swatchButtons.push(b);
  }
  swatches.append(...swatchButtons);
  const swingSlot = W.el('div', 'seq-menu-slot');
  /** @type {{el: HTMLElement, update: (state: {value: number, active?: boolean}) => void}|null} */
  let swingBox = null;
  let swingFor = '';
  const swingLine = line('Swing', [swingSlot]);
  swingLine.dataset.hint = 'How much of the song’s swing this instrument takes: 100% swings with the song, 0% plays straight.';
  const removeTrack = button('menu-item seq-menu-danger', 'Remove instrument', ACTION_TRACK_REMOVE, {}, 'Take this instrument out of the song, with its notes in every pattern. Undo brings it back.');
  trackPage.append(
    openRoll, stepTools, keyRows, saveMine,
    W.el('div', 'menu-rule'),
    line('Name', [nameField]),
    line('Colour', [swatches]),
    swingLine,
    W.el('div', 'menu-rule'),
    removeTrack,
  );
  /** The open menu (uiState.seqMenu) the name field was last filled for. */
  /** @type {any} */
  let filledFor = null;

  sheet.append(title, main, euclid, trackPage);
  /** Every button that names its row, so the row can be written on them. */
  const rowButtons = [...fills, left, right, copy, paste, humanize, clear, remove, apply, lengthClear];
  let stripKey = '';

  return {
    el: root,
    update(ui, info) {
      const m = ui.seqMenu;
      root.hidden = !m || !info;
      if (!m || !info) { filledFor = null; return; }
      const onTrack = m.pitch < 0;
      const onEuclid = !onTrack && m.page === 'euclid';
      main.hidden = onTrack || onEuclid;
      euclid.hidden = !onEuclid;
      trackPage.hidden = !onTrack;
      W.setText(title, onTrack ? info.trackName + ' · ' + (info.kind === 'sampler' ? 'sampler' : info.synth ? 'synth' : 'drum kit') : onEuclid ? 'Even spread · ' + info.rowName : info.rowName + ' · step tools');

      if (onTrack) {
        openRoll.dataset.trackId = info.trackId;
        stepTools.dataset.track = info.trackId;
        stepTools.dataset.pitch = String(info.linePitch);
        stepTools.hidden = !info.lineSteps || !!info.here;
        keyRows.dataset.id = info.trackId;
        keyRows.hidden = !info.synth || !!info.here;
        saveMine.dataset.id = info.trackId;
        saveMine.hidden = info.kind !== 'synth' && info.kind !== 'sampler';
        W.setText(keyRows, info.open ? 'Fold the step rows' : 'Step rows for each key');
        nameField.dataset.id = info.trackId;
        // The typed name is left alone while it is being typed.
        if (filledFor !== m || document.activeElement !== nameField) { nameField.value = info.trackName; nameField.defaultValue = info.trackName; }
        filledFor = m;
        swatchButtons.forEach((s, i) => { s.dataset.id = info.trackId; W.setClass(s, 'is-current', info.color === i); });
        removeTrack.dataset.id = info.trackId;
        if (swingFor !== m.trackId || !swingBox) {
          swingFor = m.trackId;
          swingBox = W.createFader({
            def: { id: 'swing', name: 'Share', kind: 'number', min: 0, max: 1, default: 1, curve: 'lin', unit: '%' },
            scope: 'track:' + m.trackId, orient: 'h', label: 'Swing share',
          });
          swingSlot.replaceChildren(swingBox.el);
        }
        swingBox.update({ value: info.trackSwing, active: ui.activeKey === 'track:' + m.trackId + '|swing' });
      } else {
        for (const b of rowButtons) { b.dataset.track = m.trackId; b.dataset.pitch = String(m.pitch); }
        paste.disabled = !ui.seqClip;
        remove.hidden = !info.canRemoveRow;
        amount.update({ value: ui.seqHumanize });
        // The length stepper counts 16th steps; its last place is the whole pattern.
        if (lengthSteps !== info.shownSteps || !lengthBox) {
          lengthSteps = info.shownSteps;
          const places = Array.from({ length: lengthSteps }, (_, i) => (i === lengthSteps - 1 ? 'Pattern' : String(i + 1)));
          lengthBox = stepper('rowLen', 'Row length in steps', places);
          lengthSlot.replaceChildren(lengthBox.el);
        }
        lengthBox.update({ value: (info.rowSteps >= 1 && info.rowSteps < lengthSteps ? info.rowSteps : lengthSteps) - 1 });
        lengthClear.disabled = !info.rowSteps;

        const e = ui.seqEuclid;
        const span = euclidSpan(e.span, info.rowCells);
        hits.update({ value: Math.min(span, e.hits) });
        rotate.update({ value: Math.min(span - 1, e.rotate) });
        over.update({ value: e.span });
        const key = e.hits + '|' + e.rotate + '|' + span;
        if (onEuclid && key !== stripKey) {
          stripKey = key;
          strip.style.setProperty('--n', String(Math.min(span, 32)));
          strip.replaceChildren(...evenSpread(Math.min(span, e.hits), span, e.rotate).map((on, i) =>
            W.el('span', 'seq-spread-step' + (on ? ' is-on' : '') + (i % 4 === 0 ? ' is-beat' : ''))));
        }
      }
      // Under the line it belongs to; above it when there is no room below.
      if (info.anchor) {
        const box = sheet.getBoundingClientRect();
        const gap = 2;
        const below = info.anchor.bottom + gap + box.height <= window.innerHeight - 4;
        const top = below ? info.anchor.bottom + gap : Math.max(4, info.anchor.top - gap - box.height);
        sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, info.anchor.left + 8)) + 'px';
        sheet.style.top = top + 'px';
      }
    },
  };
}
