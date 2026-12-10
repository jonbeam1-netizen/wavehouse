// The playlist's menus, built the way the sequencer's are (view/seqMenu.js): a sheet with a
// see-through cover behind it, so a click anywhere else closes it. Two kinds:
//   block    for the picked blocks: their name, their colour, which pattern they play, a copy of
//            the pattern of their own, and the tools (split, loop, duplicate, open, remove).
//            It sits under the Block button in the head of the pane.
//   marker   a marker's name, "play from here" and "remove". It sits under the marker's flag.
// A new block tool is one more button below (and one more case in appPlaylist.js `tool`).
// It only draws from the uiState; appPlaylist.js does the work.

import * as W from './widgets/index.js';
import { TRACK_COLORS } from '../song/song.js';
import {
  ACTION_CANCEL, ACTION_PLACE_TOOL, ACTION_PLACE_NAME, ACTION_PLACE_COLOR, ACTION_MARKER_NAME, ACTION_MARKER_REMOVE, ACTION_SONG_SEEK,
} from '../input/actions.js';

/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * What the pane tells the menu about the picked blocks.
 * @typedef {Object} BlockInfo
 * @property {number} count          how many blocks are picked
 * @property {string} name           their own name ('' when they have none, or not all the same)
 * @property {string} label          what the first one is called without a name of its own ("Pattern 3")
 * @property {number} color          their own colour 0..11, -1 for their pattern's, -2 when they differ
 * @property {string} patternColor   their pattern's colour as a CSS value, '' when they play different patterns
 * @property {string[]|null} patterns   the patterns they could play instead: every pattern of the song, by name
 * @property {number} pattern        which of those they play now, -1 when they differ
 * @property {boolean} twice         one of them lies over another block of the same pattern (its notes play twice there)
 */

/**
 * What the pane tells the menu.
 * @typedef {Object} PlaylistMenuInfo
 * @property {'block'|'marker'} kind
 * @property {{left: number, top: number, bottom: number}} anchor   what the menu sits under (screen px)
 * @property {BlockInfo} [block]
 * @property {{id: string, name: string, place: string}} [marker]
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
  const row = W.el('div', 'pl-menu-line');
  if (caption) row.append(W.el('span', 'pl-menu-caption', caption));
  row.append(...parts);
  return row;
}

/**
 * A text field that reports its text when Enter is pressed or it loses focus.
 * @param {string} action
 * @param {string} label
 * @returns {HTMLInputElement}
 */
function textField(action, label) {
  const f = /** @type {HTMLInputElement} */ (W.el('input', 'name-field pl-menu-field'));
  f.type = 'text';
  f.maxLength = 64;
  f.spellcheck = false;
  f.autocomplete = 'off';
  f.dataset.change = action;
  f.setAttribute('aria-label', label);
  return f;
}

/**
 * @returns {{el: HTMLElement, update: (ui: UiState, info: PlaylistMenuInfo|null) => void}}
 */
export function createPlaylistMenu() {
  const root = W.el('div', 'pl-menu-pop');
  root.hidden = true;
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet pl-menu');
  root.append(backdrop, sheet);
  const title = W.el('p', 'menu-title');

  // ---- the picked blocks ----
  const blockPage = W.el('div', 'pl-menu-page');
  const nameField = textField(ACTION_PLACE_NAME, 'Name of the picked blocks');
  nameField.dataset.hint = 'A name of its own for the block. Empty: it shows its pattern’s name.';
  const swatches = W.el('div', 'pl-swatches');
  /** @type {HTMLButtonElement[]} */
  const swatchButtons = [];
  const own = button('pl-swatch pl-swatch-track', '', ACTION_PLACE_COLOR, { color: '-1' }, 'The pattern’s colour');
  swatchButtons.push(own);
  for (let i = 0; i < TRACK_COLORS; i++) {
    const b = button('pl-swatch', '', ACTION_PLACE_COLOR, { color: String(i) }, 'Colour ' + (i + 1));
    b.style.setProperty('--swatch', 'var(--track-' + i + ')');
    swatchButtons.push(b);
  }
  swatches.append(...swatchButtons);
  const patternSlot = W.el('div', 'pl-menu-slot');
  /** @type {{el: HTMLElement, update: (state: {value: number, off?: boolean}) => void}|null} */
  let patternBox = null;
  let patternKey = '';
  const unique = button('pill-btn', 'Own copy', ACTION_PLACE_TOOL, { tool: 'unique' }, 'Give the picked blocks a copy of their pattern as a new pattern. Changing it then leaves the other blocks of the old pattern alone.');
  const patternLine = line('Plays', [patternSlot, unique]);
  patternLine.dataset.hint = 'Which pattern the picked blocks play. The arrows step through the patterns of the song.';
  const patternNote = W.el('p', 'menu-note');
  blockPage.append(
    line('Name', [nameField]),
    line('Colour', [swatches]),
    patternLine,
    patternNote,
    W.el('div', 'menu-rule'),
    button('menu-item', 'Open in the piano roll', ACTION_PLACE_TOOL, { tool: 'open' }, 'Show this block’s pattern in the piano roll (also: double-click the block)'),
    button('menu-item', 'Split at the play start', ACTION_PLACE_TOOL, { tool: 'split' }, 'Cut the picked blocks in two where the play start is (Ctrl+E). The Split tool cuts anywhere with a click.'),
    button('menu-item', 'Loop these', ACTION_PLACE_TOOL, { tool: 'loop' }, 'Put the loop round the picked blocks and switch it on (Ctrl+Shift+L)'),
    button('menu-item', 'Duplicate', ACTION_PLACE_TOOL, { tool: 'duplicate' }, 'Copy the picked blocks to right after themselves (Ctrl+D or Ctrl+B)'),
    button('menu-item', 'Remove', ACTION_PLACE_TOOL, { tool: 'remove' }, 'Take the picked blocks out of the song (Delete, or right click a block)'),
  );

  // ---- a marker ----
  const markerPage = W.el('div', 'pl-menu-page');
  const markerField = textField(ACTION_MARKER_NAME, 'Name of the marker');
  const playFrom = button('menu-item', 'Play from here', ACTION_SONG_SEEK, {}, 'Put the play start on this marker (also: click the marker)');
  const markerRemove = button('menu-item', 'Remove', ACTION_MARKER_REMOVE, {}, 'Take this marker away (also: right click it)');
  markerPage.append(line('Name', [markerField]), W.el('div', 'menu-rule'), playFrom, markerRemove);

  sheet.append(title, blockPage, markerPage);
  /** The open menu (uiState.plMenu) the sheet was last placed and filled for. */
  /** @type {any} */
  let placedFor = null;

  return {
    el: root,
    update(ui, info) {
      const m = ui.plMenu;
      root.hidden = !m || !info;
      if (!m || !info) { placedFor = null; return; }
      const fresh = placedFor !== m;
      blockPage.hidden = info.kind !== 'block';
      markerPage.hidden = info.kind !== 'marker';
      if (info.kind === 'block' && info.block) {
        const b = info.block;
        W.setText(title, b.count === 1 ? 'Block · ' + (b.name || b.label) : b.count + ' picked blocks');
        // The typed name is left alone while it is being typed.
        if (fresh || document.activeElement !== nameField) { nameField.value = b.name; nameField.defaultValue = b.name; }
        nameField.placeholder = b.count === 1 ? b.label : 'No name';
        own.style.setProperty('--swatch', b.patternColor || 'var(--line-3)');
        swatchButtons.forEach((s, i) => W.setClass(s, 'is-current', b.color === i - 1));
        // Which pattern they play: a stepper over the patterns of their track.
        const key = b.patterns ? b.patterns.join('|') : '';
        if (b.patterns && b.patterns.length && (key !== patternKey || !patternBox)) {
          patternKey = key;
          patternBox = W.createChoice({
            def: { id: 'blockPattern', name: 'Pattern the blocks play', kind: 'choice', min: 0, max: b.patterns.length - 1, choices: b.patterns },
            scope: 'pl', list: false, width: '7.2rem',
          });
          patternSlot.replaceChildren(patternBox.el);
        }
        patternLine.hidden = !b.patterns || !b.patterns.length;
        if (patternBox && b.patterns) patternBox.update({ value: Math.max(0, b.pattern), off: b.pattern < 0 });
        W.setText(patternNote, (b.pattern < 0 ? 'The picked blocks play different patterns. ' : '')
          + (b.twice ? 'Marked 2×: this block lies over another block of the same pattern, so every note plays twice there (drums twice as loud). Move one of them, or give it another pattern.' : ''));
        W.setClass(patternNote, 'is-error', b.twice);
      } else if (info.kind === 'marker' && info.marker) {
        const k = info.marker;
        W.setText(title, 'Marker · ' + k.place);
        if (fresh || document.activeElement !== markerField) { markerField.value = k.name; markerField.defaultValue = k.name; }
        markerField.placeholder = 'Marker';
        markerField.dataset.id = k.id;
        playFrom.dataset.marker = k.id;
        markerRemove.dataset.id = k.id;
      }
      // A marker's menu is opened to name it: the name is ready to be typed over.
      const naming = fresh && info.kind === 'marker';
      // Under what it belongs to; above it when there is no room below. Placed once when it
      // opens, so it stays put under the pointer while its controls are used.
      if (fresh) {
        placedFor = m;
        const box = sheet.getBoundingClientRect();
        const gap = 3;
        const below = info.anchor.bottom + gap + box.height <= window.innerHeight - 4;
        const top = below ? info.anchor.bottom + gap : Math.max(4, info.anchor.top - gap - box.height);
        sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, info.anchor.left)) + 'px';
        sheet.style.top = top + 'px';
      }
      if (naming) { markerField.focus(); markerField.select(); }
    },
  };
}
