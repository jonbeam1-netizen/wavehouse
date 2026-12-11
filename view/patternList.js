// The patterns of the song on screen, in the two places that always agree (both draw from
// uiState.patternId, the one picked pattern):
//
//   the pattern list     at the left of the playlist: every pattern in the song's order, the
//                        picked one marked. A click picks, a drag moves a pattern to another place
//                        in the list, a right click (or the small button) opens its menu, + makes a
//                        new empty pattern.
//   the pattern picker   in the top bar: the picked pattern's name, arrows to the one before and
//                        after, a list that drops down, and + for a new empty pattern.
//
// A pattern that has notes shows a filled dot in its colour; an empty one shows a hollow ring and
// a fainter name, so the used ones stand out.
//
// The pattern menu (name, colour, duplicate, move up or down, delete) is one component, made once
// for each of the two places; it sits under the row or the picker it was opened from.
// Everything here only draws from the song and the uiState; appPatterns.js does the work.

import * as W from './widgets/index.js';
import { TRACK_COLORS } from '../song/song.js';
import { patternName, patternTint, partsWithNotes, blocksOf } from './patterns.js';
import {
  ACTION_CANCEL, ACTION_MENU, ACTION_PATTERN_PICK, ACTION_PATTERN_NEW, ACTION_PATTERN_STEP, ACTION_PATTERN_MENU,
  ACTION_PATTERN_NAME, ACTION_PATTERN_COLOR, ACTION_PATTERN_TOOL, ACTION_PATTERN_CLONE,
} from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../uiState.js').UiState} UiState */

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
  if (title) { b.dataset.hint = title; b.setAttribute('aria-label', title); }
  return b;
}

/**
 * What a pattern holds, in words, for its tooltip.
 * @param {Song} song
 * @param {string} id
 * @returns {string}
 */
function holds(song, id) {
  const parts = partsWithNotes(song, id);
  const blocks = blocksOf(song, id);
  return (parts ? parts + (parts === 1 ? ' instrument has' : ' instruments have') + ' notes in it' : 'empty')
    + (blocks ? ', on the playlist ' + (blocks === 1 ? 'once' : blocks + ' times') : ', not on the playlist yet');
}

/**
 * The parts of a pattern's row that both lists share: its mark (used or empty), its name.
 * @param {HTMLElement} row
 * @param {Song} song
 * @param {string} id
 * @param {boolean} picked
 * @returns {void}
 */
function fillRow(row, song, id, picked) {
  const used = partsWithNotes(song, id) > 0;
  row.style.setProperty('--pattern-color', patternTint(song.patterns[id]));
  W.setClass(row, 'is-picked', picked);
  W.setClass(row, 'is-empty', !used);
  row.append(W.el('span', 'pat-mark'), W.el('span', 'pat-name', patternName(song, id)));
}

/**
 * The pattern menu.
 * @param {'list'|'bar'|'seq'} from   which of the places this one belongs to (item 114: 'seq', the sequencer's picker)
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState, anchor: {left: number, top: number, bottom: number}|null) => void}}
 */
export function createPatternMenu(from) {
  const root = W.el('div', 'pat-menu-pop');
  root.hidden = true;
  // A see-through cover behind the menu: a click anywhere else closes it.
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet pat-menu');
  root.append(backdrop, sheet);
  const title = W.el('p', 'menu-title');
  const nameField = /** @type {HTMLInputElement} */ (W.el('input', 'name-field pat-menu-field'));
  nameField.type = 'text';
  nameField.maxLength = 64;
  nameField.spellcheck = false;
  nameField.autocomplete = 'off';
  nameField.dataset.change = ACTION_PATTERN_NAME;
  nameField.setAttribute('aria-label', 'Name of the pattern');
  nameField.dataset.hint = 'A name of its own for the pattern. Empty: it is called "Pattern" and its number.';
  const swatches = W.el('div', 'pl-swatches');
  /** @type {HTMLButtonElement[]} */
  const swatchButtons = [];
  const plain = button('pl-swatch', '', ACTION_PATTERN_COLOR, { color: '-1' }, 'The plain colour');
  plain.style.setProperty('--swatch', 'var(--pattern-default)');
  swatchButtons.push(plain);
  for (let i = 0; i < TRACK_COLORS; i++) {
    const b = button('pl-swatch', '', ACTION_PATTERN_COLOR, { color: String(i) }, 'Colour ' + (i + 1));
    b.style.setProperty('--swatch', 'var(--track-' + i + ')');
    swatchButtons.push(b);
  }
  swatches.append(...swatchButtons);
  const nameLine = W.el('div', 'pl-menu-line');
  nameLine.append(W.el('span', 'pl-menu-caption', 'Name'), nameField);
  const colorLine = W.el('div', 'pl-menu-line');
  colorLine.append(W.el('span', 'pl-menu-caption', 'Colour'), swatches);
  const dup = button('menu-item', 'Duplicate', ACTION_PATTERN_TOOL, { tool: 'duplicate' }, 'A copy of this pattern with every instrument’s notes, right after it. The blocks on the playlist stay on this one.');
  const up = button('pill-btn', '▴ Up', ACTION_PATTERN_TOOL, { tool: 'up' }, 'Move it one place up in the list (or drag it in the pattern list)');
  const down = button('pill-btn', '▾ Down', ACTION_PATTERN_TOOL, { tool: 'down' }, 'Move it one place down in the list (or drag it in the pattern list)');
  const moveLine = W.el('div', 'pl-menu-line pat-menu-move');
  moveLine.append(W.el('span', 'pl-menu-caption', 'Move'), up, down);
  const del = button('menu-item seq-menu-danger', 'Delete', ACTION_PATTERN_TOOL, { tool: 'delete' }, 'Delete this pattern and its blocks on the playlist. Undo brings them back.');
  const note = W.el('p', 'menu-note');
  sheet.append(title, nameLine, colorLine, moveLine, W.el('div', 'menu-rule'), dup, del, note);
  const withId = [nameField, ...swatchButtons, dup, up, down, del];
  /** The open menu (uiState.patMenu) the sheet was last placed and filled for. */
  /** @type {any} */
  let placedFor = null;

  return {
    el: root,
    update(song, ui, anchor) {
      const m = ui.patMenu;
      const p = m && m.from === from ? song.patterns[m.id] : null;
      root.hidden = !p || !anchor;
      if (!m || !p || !anchor) { placedFor = null; return; }
      const fresh = placedFor !== m;
      const at = song.patternOrder.indexOf(p.id);
      for (const el of withId) el.dataset.id = p.id;
      W.setText(title, 'Pattern ' + (at + 1) + (p.name ? ' · ' + p.name : ''));
      // The typed name is left alone while it is being typed.
      if (fresh || document.activeElement !== nameField) { nameField.value = p.name || ''; nameField.defaultValue = nameField.value; }
      nameField.placeholder = 'Pattern ' + (at + 1);
      swatchButtons.forEach((s, i) => W.setClass(s, 'is-current', p.color === i - 1));
      up.disabled = at <= 0;
      down.disabled = at >= song.patternOrder.length - 1;
      const blocks = blocksOf(song, p.id);
      W.setText(note, blocks ? 'On the playlist ' + (blocks === 1 ? 'once' : blocks + ' times') + '. Deleting the pattern takes ' + (blocks === 1 ? 'that block' : 'those blocks') + ' away too.' : '');
      // Under what it belongs to; above it when there is no room below. Placed once when it
      // opens, so it stays put under the pointer while its controls are used.
      if (fresh) {
        placedFor = m;
        const box = sheet.getBoundingClientRect();
        const gap = 3;
        const below = anchor.bottom + gap + box.height <= window.innerHeight - 4;
        sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, anchor.left)) + 'px';
        sheet.style.top = (below ? anchor.bottom + gap : Math.max(4, anchor.top - gap - box.height)) + 'px';
      }
    },
  };
}

/**
 * The pattern list at the left of the playlist.
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState) => void}}
 */
export function createPatternList() {
  const root = W.el('div', 'pat-list');
  root.setAttribute('aria-label', 'Patterns');
  const head = W.el('div', 'pat-list-head');
  const add = button('icon-btn pat-add', '+', ACTION_PATTERN_NEW, undefined, 'New empty pattern (it is picked at once)');
  head.append(W.el('span', 'bar-caption', 'Patterns'), W.el('span', 'pat-list-space'), add);
  const items = W.el('div', 'pat-items');
  items.setAttribute('role', 'listbox');
  const menu = createPatternMenu('list');
  root.append(head, items, menu.el);
  let key = '';
  /** @type {Map<string, HTMLElement>} */
  let rowsById = new Map();
  let wasPicked = '';

  return {
    el: root,
    update(song, ui) {
      const d = ui.itemDrag && ui.itemDrag.group === 'patterns' ? ui.itemDrag : null;
      const from = d ? song.patternOrder.indexOf(d.id) : -1;
      const k = JSON.stringify([ui.patternId, ui.patMenu && ui.patMenu.from === 'list' ? ui.patMenu.id : '', d ? [d.id, d.over] : 0,
        song.patternOrder.map((id) => { const p = song.patterns[id]; return [id, p.name, p.color, partsWithNotes(song, id) > 0, blocksOf(song, id)]; })]);
      if (k !== key) {
        key = k;
        rowsById = new Map();
        items.replaceChildren(...song.patternOrder.map((id, i) => {
          const row = W.el('div', 'pat-row');
          row.setAttribute('role', 'option');
          row.setAttribute('aria-selected', id === ui.patternId ? 'true' : 'false');
          row.dataset.action = ACTION_PATTERN_PICK;
          row.dataset.id = id;
          // Right click: its menu.
          row.dataset.context = ACTION_PATTERN_MENU;
          row.dataset.from = 'list';
          // The whole row is the handle it is dragged to another place in the list by.
          row.dataset.dragItem = id;
          row.dataset.dragGroup = 'patterns';
          row.dataset.dragIndex = String(i);
          row.dataset.dragHandle = '1';
          row.dataset.hint = patternName(song, id) + ': ' + holds(song, id) + '. Click to pick it (the sequencer and the piano roll show it, a click on the playlist places it). Drag to move it in the list. Right click for its menu.';
          fillRow(row, song, id, id === ui.patternId);
          const more = button('icon-btn pat-more', '⋯', ACTION_PATTERN_MENU, { id, from: 'list' }, 'Menu for ' + patternName(song, id) + ': name, colour, duplicate, move, delete');
          row.append(more);
          W.setClass(row, 'is-menu', !!ui.patMenu && ui.patMenu.from === 'list' && ui.patMenu.id === id);
          W.setClass(row, 'is-dragged', !!d && d.id === id);
          // Where a dragged pattern would land: a line above the row it moves up to, under the one it moves down to.
          W.setClass(row, 'is-drop-before', !!d && d.over === i && from > i);
          W.setClass(row, 'is-drop-after', !!d && d.over === i && from >= 0 && from < i);
          rowsById.set(id, row);
          return row;
        }));
      }
      // The picked pattern stays in view when it was picked somewhere else (the top bar, a block).
      if (ui.patternId !== wasPicked) {
        wasPicked = ui.patternId;
        const row = rowsById.get(ui.patternId);
        if (row && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
      }
      const m = ui.patMenu;
      const anchorRow = m && m.from === 'list' ? rowsById.get(m.id) : null;
      menu.update(song, ui, anchorRow ? anchorRow.getBoundingClientRect() : null);
    },
  };
}

/**
 * The pattern picker of the top bar. Item 114: the sequencer's head has one too (where 'seq'): its
 * list is its own menu ('patterns-seq'), and it has no New / Clone buttons beside it (the list's
 * last line makes a new pattern).
 * @param {'bar'|'seq'} [where]
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState) => void}}
 */
export function createPatternPicker(where = 'bar') {
  const menuId = where === 'bar' ? 'patterns' : 'patterns-' + where;
  const root = W.el('div', 'pat-picker pat-picker-' + where);
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Pattern');
  const prev = button('choice-step pat-picker-step', '‹', ACTION_PATTERN_STEP, { dir: '-1' }, 'The pattern before');
  const next = button('choice-step pat-picker-step', '›', ACTION_PATTERN_STEP, { dir: '1' }, 'The pattern after');
  const name = button('pat-picker-name', '', ACTION_MENU, { id: menuId });
  // Right click: the picked pattern's menu.
  name.dataset.context = ACTION_PATTERN_MENU;
  name.dataset.from = where;
  name.setAttribute('aria-haspopup', 'listbox');
  const mark = W.el('span', 'pat-mark');
  const text = W.el('span', 'pat-name');
  name.append(mark, text, W.el('span', 'choice-caret'));
  const add = button('pat-picker-add', '+', ACTION_PATTERN_NEW, undefined, 'New empty pattern (it is picked at once)');
  // Item 80: Clone the picked pattern (its words are in data/hints.json, "patternClone"): two squares,
  // one over the other.
  const clone = button('pat-picker-add pat-picker-clone', '', ACTION_PATTERN_CLONE);
  clone.setAttribute('aria-label', 'Clone this pattern');
  const cloneIcon = W.svg('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' });
  cloneIcon.append(W.svg('path', { d: 'M5.5 2.5h7a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z' }), W.svg('path', { d: 'M4.5 4.5h-1a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-1' }));
  clone.append(cloneIcon);
  const box = W.el('div', 'pat-picker-box');
  box.append(prev, name, next);

  // The list that drops down.
  const pop = W.el('div', 'menu-pop pat-pop');
  pop.hidden = true;
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet pat-sheet');
  const items = W.el('div', 'pat-items');
  items.setAttribute('role', 'listbox');
  const addLine = button('menu-item pat-sheet-add', '+ New pattern', ACTION_PATTERN_NEW, undefined, 'A new empty pattern at the end of the list, picked at once');
  sheet.append(W.el('p', 'menu-title', 'Patterns'), items, W.el('div', 'menu-rule'), addLine);
  pop.append(backdrop, sheet);
  const menu = createPatternMenu(where);
  if (where === 'bar') root.append(box, add, clone, pop, menu.el);
  else root.append(box, pop, menu.el);
  let key = '';

  return {
    el: root,
    update(song, ui) {
      const p = song.patterns[ui.patternId] || null;
      const at = p ? song.patternOrder.indexOf(p.id) : -1;
      W.setText(text, p ? patternName(song, p.id) : 'No pattern');
      const used = !!p && partsWithNotes(song, p.id) > 0;
      root.style.setProperty('--pattern-color', patternTint(p));
      W.setClass(name, 'is-empty', !used);
      name.dataset.hint = (p ? patternName(song, p.id) + ' is the picked pattern (' + holds(song, p.id) + '). ' : '')
        + 'The sequencer and the piano roll show it, and a click on the playlist places it. Click for the list of patterns; right click for its menu.';
      prev.disabled = at <= 0;
      next.disabled = at < 0 || at >= song.patternOrder.length - 1;
      const open = ui.menu === menuId;
      W.setClass(name, 'is-open', open);
      name.setAttribute('aria-expanded', open ? 'true' : 'false');
      pop.hidden = !open;
      if (open) {
        const k = JSON.stringify([ui.patternId, song.patternOrder.map((id) => { const q = song.patterns[id]; return [id, q.name, q.color, partsWithNotes(song, id) > 0]; })]);
        if (k !== key) {
          key = k;
          /** @type {HTMLElement|null} */
          let pickedRow = null;
          items.replaceChildren(...song.patternOrder.map((id) => {
            const row = button('pat-row', '', ACTION_PATTERN_PICK, { id }, patternName(song, id) + ': ' + holds(song, id));
            row.setAttribute('role', 'option');
            row.setAttribute('aria-selected', id === ui.patternId ? 'true' : 'false');
            fillRow(row, song, id, id === ui.patternId);
            if (id === ui.patternId) pickedRow = row;
            return row;
          }));
          const show = /** @type {HTMLElement|null} */ (pickedRow);
          if (show && typeof show.scrollIntoView === 'function') queueMicrotask(() => show.scrollIntoView({ block: 'nearest' }));
        }
      } else key = '';
      const m = ui.patMenu;
      menu.update(song, ui, m && m.from === where ? box.getBoundingClientRect() : null);
    },
  };
}
