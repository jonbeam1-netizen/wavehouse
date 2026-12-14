// The playlist's menus, built the way the sequencer's are (view/seqMenu.js): a sheet with a
// see-through cover behind it, so a click anywhere else closes it. Two kinds:
//   block    for the picked blocks: their name, their colour, which pattern they play, a copy of
//            the pattern of their own, and the tools (split, loop, duplicate, open, remove).
//            It sits under the Block button in the head of the pane.
//   marker   a marker's name, "play from here" and "remove". It sits under the marker's flag.
//   lane     a playlist lane (song format 15, FL's track menu): its name, its colour, mute or
//            unmute all its blocks, insert one, delete, clone, move up or down. It sits under the
//            lane's name; opened to rename (a double-click on the name, F2), the name is ready to
//            type over. Its words are in data/hints.json "screen" (lane.*).
// A new block tool is one more button below (and one more case in appPlaylist.js `tool`).
// It only draws from the uiState; appPlaylist.js does the work.

import * as W from './widgets/index.js';
import { TRACK_COLORS } from '../song/song.js';
import {
  ACTION_CANCEL, ACTION_PLACE_TOOL, ACTION_PLACE_NAME, ACTION_PLACE_COLOR, ACTION_MARKER_NAME, ACTION_MARKER_REMOVE, ACTION_SONG_SEEK,
  ACTION_LANE_NAME, ACTION_LANE_COLOR, ACTION_LANE_TOOL,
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
 * @property {boolean} quiet         one of them lies under a block of the same pattern on a higher lane: it is quiet there (item 73)
 */

/**
 * What the pane tells the menu.
 * @typedef {Object} PlaylistMenuInfo
 * @property {'block'|'marker'|'lane'} kind
 * @property {{left: number, top: number, bottom: number}} anchor   what the menu sits under (screen px)
 * @property {BlockInfo} [block]
 * @property {{id: string, name: string, place: string}} [marker]
 * @property {LaneMenuInfo} [lane]
 */

/**
 * What the pane tells the menu about a lane (song format 15).
 * @typedef {Object} LaneMenuInfo
 * @property {number} lane      0 = "Track 1"
 * @property {number} number    lane + 1
 * @property {string} name      its own name ('' when it has none)
 * @property {string} label     what it is called on screen ("Track 3" without a name of its own)
 * @property {number} color     its own colour 0..11, -1 for none
 * @property {number} blocks    how many blocks sit on it
 * @property {number} muted     how many of them are muted
 * @property {boolean} first    it is the top lane (no Move up)
 * @property {boolean} last     it is the last lane (no Move down, no Clone)
 * @property {boolean} naming   opened to rename it: the name is ready to type over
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
 * @param {Object<string, any>} [screen]   data/hints.json "screen": the lane menu's words
 * @returns {{el: HTMLElement, update: (ui: UiState, info: PlaylistMenuInfo|null) => void}}
 */
export function createPlaylistMenu(screen) {
  const words = screen || {};
  /** @param {string} key @param {string} fallback @returns {string} */
  const word = (key, fallback) => (typeof words[key] === 'string' ? words[key] : fallback);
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
    button('menu-item', 'Split at the play start', ACTION_PLACE_TOOL, { tool: 'split' }, 'Cut the picked blocks in two where the play start is (Ctrl+E). The Slice tool cuts anywhere with a click.'),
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

  // ---- a lane (song format 15, FL's track menu) ----
  const lanePage = W.el('div', 'pl-menu-page');
  const laneField = textField(ACTION_LANE_NAME, word('lane.nameLabel', 'Name of the lane'));
  laneField.dataset.hint = word('lane.nameHint', 'A name of its own for the lane. Empty: it is called by its number.');
  const laneSwatches = W.el('div', 'pl-swatches');
  /** @type {HTMLButtonElement[]} */
  const laneSwatchButtons = [];
  const laneNone = button('pl-swatch pl-swatch-none', '', ACTION_LANE_COLOR, { color: '-1' }, word('lane.noColor', 'No colour'));
  laneSwatchButtons.push(laneNone);
  for (let i = 0; i < TRACK_COLORS; i++) {
    const b = button('pl-swatch', '', ACTION_LANE_COLOR, { color: String(i) }, word('lane.color', 'Colour') + ' ' + (i + 1));
    b.style.setProperty('--swatch', 'var(--track-' + i + ')');
    laneSwatchButtons.push(b);
  }
  laneSwatches.append(...laneSwatchButtons);
  /**
   * @param {string} tool
   * @param {string} key
   * @param {string} text
   * @param {string} hint
   * @returns {HTMLButtonElement}
   */
  const laneItem = (tool, key, text, hint) => button('menu-item', word('lane.' + key, text), ACTION_LANE_TOOL, { tool }, word('lane.' + key + 'Hint', hint));
  const muteClips = laneItem('muteClips', 'muteClips', 'Mute all clips', 'Mute every block on this lane (the lane’s light stays as it is)');
  const unmuteClips = laneItem('unmuteClips', 'unmuteClips', 'Unmute all clips', 'Unmute every muted block on this lane');
  const insertOne = laneItem('insert', 'insert', 'Insert one', 'A new empty lane here; this lane and the ones under it move down one');
  const deleteOne = laneItem('delete', 'delete', 'Delete', 'Take this lane out with its blocks; the lanes under it move up one');
  const cloneOne = laneItem('clone', 'clone', 'Clone', 'A copy of this lane, its blocks, name and colour, right under it');
  const moveUp = laneItem('up', 'up', 'Move up', 'Trade places with the lane above (also Shift + wheel over the name)');
  const moveDown = laneItem('down', 'down', 'Move down', 'Trade places with the lane below (also Shift + wheel over the name)');
  const laneNote = W.el('p', 'menu-note');
  lanePage.append(
    line(word('lane.name', 'Name'), [laneField]),
    line(word('lane.colorCaption', 'Colour'), [laneSwatches]),
    W.el('div', 'menu-rule'),
    muteClips, unmuteClips,
    W.el('div', 'menu-rule'),
    insertOne, deleteOne, cloneOne,
    W.el('div', 'menu-rule'),
    moveUp, moveDown, laneNote,
  );

  sheet.append(title, blockPage, markerPage, lanePage);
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
      lanePage.hidden = info.kind !== 'lane';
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
            scope: 'pl', list: false, width: '7.2rem', fit: false,
          });
          patternSlot.replaceChildren(patternBox.el);
        }
        patternLine.hidden = !b.patterns || !b.patterns.length;
        if (patternBox && b.patterns) patternBox.update({ value: Math.max(0, b.pattern), off: b.pattern < 0 });
        W.setText(patternNote, (b.pattern < 0 ? 'The picked blocks play different patterns. ' : '')
          + (b.quiet ? 'The hatched part is quiet: a block of the same pattern on a higher lane plays that stretch (the top lane plays first).' : ''));
        W.setClass(patternNote, 'is-error', false);
      } else if (info.kind === 'marker' && info.marker) {
        const k = info.marker;
        W.setText(title, 'Marker · ' + k.place);
        if (fresh || document.activeElement !== markerField) { markerField.value = k.name; markerField.defaultValue = k.name; }
        markerField.placeholder = 'Marker';
        markerField.dataset.id = k.id;
        playFrom.dataset.marker = k.id;
        markerRemove.dataset.id = k.id;
      } else if (info.kind === 'lane' && info.lane) {
        const l = info.lane;
        W.setText(title, word('lane.title', 'Track') + ' ' + l.number + (l.name ? ' · ' + l.name : ''));
        if (fresh || document.activeElement !== laneField) { laneField.value = l.name; laneField.defaultValue = l.name; }
        laneField.placeholder = 'Track ' + l.number;
        for (const el of [laneField, ...laneSwatchButtons, muteClips, unmuteClips, insertOne, deleteOne, cloneOne, moveUp, moveDown]) el.dataset.lane = String(l.lane);
        laneSwatchButtons.forEach((b, i) => W.setClass(b, 'is-current', l.color === i - 1));
        muteClips.disabled = l.blocks === 0 || l.muted === l.blocks;
        unmuteClips.disabled = l.muted === 0;
        cloneOne.disabled = l.last;
        moveUp.disabled = l.first;
        moveDown.disabled = l.last;
        W.setText(laneNote, l.blocks === 0 ? word('lane.empty', 'No blocks on this lane.')
          : (l.blocks === 1 ? word('lane.countOne', '1 block, {m} muted.') : word('lane.count', '{n} blocks, {m} muted.')).replace('{n}', String(l.blocks)).replace('{m}', String(l.muted)));
      }
      // A marker's menu is opened to name it, a lane's to rename it: the name is ready to be typed over.
      const naming = fresh && (info.kind === 'marker' || (info.kind === 'lane' && !!info.lane && info.lane.naming));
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
      if (naming) {
        const f = info.kind === 'lane' ? laneField : markerField;
        f.focus();
        f.select();
      }
    },
  };
}
