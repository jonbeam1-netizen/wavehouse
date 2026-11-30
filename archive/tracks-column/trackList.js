// ARCHIVED (item 56, 2026-11-30): moved here from view/trackList.js. Not loaded by the game; see README.md beside it.
// The track list down the side of the workspace: add a synth or a drum track; per track its
// colour (click for the picker), name (double-click to rename), kind, mute, solo, volume, a small
// meter and remove. Rows are kept by track id and updated in place, so dragging a volume fader is
// never cut short by a redraw.

import * as W from './widgets/index.js';
import { RANGES, DEFAULTS, TRACK_COLORS } from '../song/song.js';
import { instWindowOf } from '../windows.js';
import {
  ACTION_TRACK_ADD, ACTION_TRACK_SELECT, ACTION_TRACK_REMOVE, ACTION_TRACK_RENAME_START,
  ACTION_TRACK_RENAME, ACTION_TRACK_COLOR_OPEN, ACTION_TRACK_COLOR, ACTION_CANCEL, ACTION_INSTRUMENT_OPEN,
} from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../uiState.js').UiState} UiState */

/** The track fields as ParamDefs, so the kit's controls can show them. */
const VOLUME = { id: 'volume', name: 'Vol', kind: /** @type {'number'} */ ('number'), min: RANGES.volume.min, max: RANGES.volume.max, default: DEFAULTS.trackVolume, curve: 'lin', unit: '' };
const MUTE = { id: 'mute', name: 'Mute', kind: /** @type {'toggle'} */ ('toggle'), min: 0, max: 1, default: 0 };
const SOLO = { id: 'solo', name: 'Solo', kind: /** @type {'toggle'} */ ('toggle'), min: 0, max: 1, default: 0 };

/**
 * @param {string} cls
 * @param {string} text
 * @param {string} action
 * @param {string} [title]
 * @returns {HTMLButtonElement}
 */
function button(cls, text, action, title) {
  const b = /** @type {HTMLButtonElement} */ (W.el('button', cls, text));
  b.type = 'button';
  b.dataset.action = action;
  if (title) { b.title = title; b.setAttribute('aria-label', title); }
  return b;
}

/**
 * @typedef {Object} Row
 * @property {HTMLElement} el
 * @property {(t: Track, ui: UiState) => void} update
 * @property {(peak: number, now: number) => void} meter
 */

/**
 * One track's row.
 * @param {string} id
 * @returns {Row}
 */
function makeRow(id) {
  const el = W.el('div', 'track-row');
  el.dataset.action = ACTION_TRACK_SELECT;
  el.dataset.id = id;
  const scope = 'track:' + id;

  const colorBtn = button('track-color', '', ACTION_TRACK_COLOR_OPEN, 'Track colour');
  colorBtn.dataset.id = id;
  const name = W.el('span', 'track-name');
  name.dataset.action = ACTION_TRACK_SELECT;
  name.dataset.dblaction = ACTION_TRACK_RENAME_START;
  name.dataset.id = id;
  name.title = 'Double-click to rename';
  const rename = /** @type {HTMLInputElement} */ (W.el('input', 'track-rename'));
  rename.type = 'text';
  rename.maxLength = 64;
  rename.spellcheck = false;
  rename.dataset.change = ACTION_TRACK_RENAME;
  rename.dataset.id = id;
  rename.setAttribute('aria-label', 'Track name');
  rename.hidden = true;
  const kind = W.el('span', 'track-kind');
  const open = button('icon-btn track-open', '', ACTION_INSTRUMENT_OPEN, 'Open the instrument');
  open.dataset.id = id;
  open.append(W.el('span', 'track-open-icon'));
  const remove = button('icon-btn track-remove', '×', ACTION_TRACK_REMOVE, 'Remove track (undo brings it back)');
  remove.dataset.id = id;
  const top = W.el('div', 'track-top');
  // Friends working on this track: a dot in each one's colour.
  const friends = W.el('span', 'track-friends');
  top.append(colorBtn, name, rename, friends, kind, open, remove);
  let friendsKey = '';

  const mute = W.createToggle({ def: MUTE, scope, look: 'square', tone: 'mute', label: 'Mute' });
  const solo = W.createToggle({ def: SOLO, scope, look: 'square', tone: 'solo', label: 'Solo' });
  const volume = W.createFader({ def: VOLUME, scope, orient: 'h', gainDb: true, label: 'Volume' });
  const meter = W.createMeter({ channels: 1, orient: 'h' });
  const bottom = W.el('div', 'track-bottom');
  bottom.append(mute.el, solo.el, W.group('track-level', [volume.el, meter.el]));

  // The colour picker, shown while it is open for this track.
  const picker = W.el('div', 'color-pop');
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'color-sheet');
  /** @type {HTMLElement[]} */
  const swatches = [];
  for (let c = 0; c < TRACK_COLORS; c++) {
    const s = button('color-swatch', '', ACTION_TRACK_COLOR, 'Colour ' + (c + 1));
    s.dataset.id = id;
    s.dataset.color = String(c);
    s.style.setProperty('--swatch', 'var(--track-' + c + ')');
    swatches.push(s);
    sheet.append(s);
  }
  picker.append(backdrop, sheet);
  picker.hidden = true;

  el.append(top, bottom, picker);
  let wasRenaming = false;

  return {
    el,
    update(t, ui) {
      el.style.setProperty('--track-color', 'var(--track-' + t.color + ')');
      W.setText(name, t.name);
      W.setText(kind, t.kind === 'synth' ? 'SYN' : t.kind === 'sampler' ? 'SMP' : 'DRM');
      W.setClass(el, 'is-selected', ui.selectedTrack === t.id);
      // Lit while this track's instrument is open in a window.
      W.setClass(open, 'is-on', instWindowOf(ui.win, t.id) !== '');
      const here = [...ui.presence.values()].filter((pr) => pr.p && pr.p.sel === t.id);
      const fk = here.map((pr) => pr.color + pr.name).join('|');
      if (fk !== friendsKey) {
        friendsKey = fk;
        friends.replaceChildren(...here.map((pr) => {
          const d = W.el('span', 'friend-dot');
          d.style.setProperty('--player-color', 'var(--track-' + pr.color + ')');
          d.title = pr.name + ' is on this track';
          return d;
        }));
      }
      W.setClass(el, 'is-muted', t.mute);
      mute.update({ value: t.mute ? 1 : 0 });
      solo.update({ value: t.solo ? 1 : 0 });
      volume.update({ value: t.volume, active: ui.activeKey === scope + '|volume' });
      const renaming = ui.renaming === t.id;
      name.hidden = renaming;
      rename.hidden = !renaming;
      if (renaming && !wasRenaming) {
        rename.value = t.name;
        rename.defaultValue = t.name;
        // Put the cursor in the field (a view may move focus; it reads no device).
        rename.focus();
        rename.select();
      }
      wasRenaming = renaming;
      picker.hidden = ui.colorFor !== t.id;
      swatches.forEach((s, c) => W.setClass(s, 'is-current', c === t.color));
    },
    meter(peak, now) { meter.update({ peaks: [peak], now }); },
  };
}

/**
 * @param {{maxTracks: number}} ctx
 */
export function createTrackList(ctx) {
  const root = W.el('aside', 'track-list');
  root.setAttribute('aria-label', 'Tracks');
  // A sound dragged from the browser and dropped here becomes a new track.
  root.dataset.dropZone = 'tracks';
  const head = W.el('div', 'tracks-head');
  const addSynth = button('pill-btn', '+ Synth', ACTION_TRACK_ADD, 'Add a synth track');
  addSynth.dataset.kind = 'synth';
  const addDrums = button('pill-btn', '+ Drums', ACTION_TRACK_ADD, 'Add a drum track');
  addDrums.dataset.kind = 'drums';
  const addSampler = button('pill-btn', '+ Sampler', ACTION_TRACK_ADD, 'Add a sampler: one sound you shape, played across the keys');
  addSampler.dataset.kind = 'sampler';
  const count = W.el('span', 'panel-tag');
  head.append(W.el('span', 'tracks-title', 'Tracks'), count, addSynth, addDrums, addSampler);
  const list = W.el('div', 'track-rows');
  const empty = W.el('p', 'empty-note', 'No tracks yet. Add one above.');
  root.append(head, list, empty);

  /** @type {Map<string, Row>} */
  const rows = new Map();

  return {
    el: root,
    /**
     * Makes, removes and orders rows to match the song, then updates every row.
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    update(song, ui) {
      const ids = new Set(song.trackOrder);
      for (const [id, r] of rows) if (!ids.has(id)) { r.el.remove(); rows.delete(id); }
      song.trackOrder.forEach((id, i) => {
        let r = rows.get(id);
        if (!r) { r = makeRow(id); rows.set(id, r); }
        if (list.children[i] !== r.el) list.insertBefore(r.el, list.children[i] || null);
        r.update(song.tracks[id], ui);
      });
      empty.hidden = song.trackOrder.length > 0;
      W.setText(count, song.trackOrder.length + ' / ' + ctx.maxTracks);
      const full = song.trackOrder.length >= ctx.maxTracks;
      addSynth.disabled = full;
      addDrums.disabled = full;
    },
    /**
     * One row only (a name, colour, mute or volume change).
     * @param {Song} song
     * @param {UiState} ui
     * @param {string} id
     * @returns {void}
     */
    row(song, ui, id) {
      const r = rows.get(id);
      const t = song.tracks[id];
      if (r && t) r.update(t, ui);
    },
    /**
     * @param {Object<string, number>} peaks   by track id
     * @param {number} now
     * @returns {void}
     */
    meter(peaks, now) {
      for (const [id, r] of rows) r.meter(peaks[id] || 0, now);
    },
  };
}
