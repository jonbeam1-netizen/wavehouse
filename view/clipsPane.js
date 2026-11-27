// The Clips pane, for jamming: pattern numbers down, tracks across, a cell for every track's
// pattern at that number (faint when the track has none). Press a cell to start that clip on the
// next bar, press it again (or the track's stop button) to stop it on the next bar; a row's button
// starts the whole pattern number; Stop all stops every clip on the next bar. Cells show waiting
// (blinking), playing (a fill that runs with the clip) and stopped, from the meter's `launched`.

import * as W from './widgets/index.js';
import { slotsUsed } from './patterns.js';
import { ACTION_CLIP_LAUNCH, ACTION_CLIP_ROW, ACTION_CLIP_STOP, ACTION_CLIP_STOP_ALL } from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../uiState.js').UiState} UiState */

/** Pattern numbers always shown, even when unused. */
const MIN_ROWS = 8;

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

/** @returns {{el: HTMLElement, tools: HTMLElement[], update: (song: Song, ui: UiState) => void, live: (song: Song, m: any) => void}} */
export function createClipsPane() {
  const stopAll = button('pill-btn', 'Stop all', ACTION_CLIP_STOP_ALL, 'Stop every clip on the next bar');
  const hint = W.el('span', 'panel-hint', 'Press a clip to start it on the next bar');
  const root = W.el('div', 'clips');
  const grid = W.el('div', 'clips-grid');
  root.append(grid);
  const empty = W.el('p', 'empty-note clips-empty', 'Add a track and write a pattern: each pattern number is a row of clips here.');
  root.append(empty);

  /** @type {Map<string, HTMLElement>} 'trackId|n' -> cell */
  let cells = new Map();
  let key = '';

  return {
    el: root,
    tools: [hint, stopAll],
    update(song, ui) {
      const rows = Math.max(MIN_ROWS, slotsUsed(song) + 1);
      const k = rows + '|' + song.trackOrder.map((id) => {
        const t = song.tracks[id];
        return id + ':' + t.name + ':' + t.color + ':' + t.slots.join(',');
      }).join(';');
      empty.hidden = song.trackOrder.length > 0;
      if (k === key) return;
      key = k;
      cells = new Map();
      grid.style.setProperty('--cols', String(song.trackOrder.length));
      const items = [W.el('span', 'clips-corner')];
      for (const id of song.trackOrder) {
        const t = song.tracks[id];
        const head = W.el('div', 'clips-track');
        head.style.setProperty('--track-color', 'var(--track-' + t.color + ')');
        const stop = button('icon-btn clips-stop', '■', ACTION_CLIP_STOP, 'Stop ' + t.name + ' on the next bar');
        stop.dataset.track = id;
        head.append(W.el('span', 'clips-track-name', t.name), stop);
        items.push(head);
      }
      for (let n = 0; n < rows; n++) {
        const row = button('clips-row', String(n + 1), ACTION_CLIP_ROW, 'Start pattern ' + (n + 1) + ' on every track');
        row.dataset.n = String(n);
        items.push(row);
        for (const id of song.trackOrder) {
          const t = song.tracks[id];
          const has = !!t.slots[n];
          const cell = button('clip-cell' + (has ? '' : ' is-empty'), '', ACTION_CLIP_LAUNCH, has ? t.name + ', pattern ' + (n + 1) : 'Empty');
          cell.dataset.track = id;
          cell.dataset.n = String(n);
          cell.style.setProperty('--track-color', 'var(--track-' + t.color + ')');
          cell.append(W.el('span', 'clip-fill'));
          cells.set(id + '|' + n, cell);
          items.push(cell);
        }
      }
      grid.replaceChildren(...items);
    },
    /**
     * The states of the cells from the meter: waiting, playing (with how far through), stopped.
     * @param {Song} song
     * @param {any} m   the meter, or null
     * @returns {void}
     */
    live(song, m) {
      const launched = m && m.playing && m.launched ? m.launched : {};
      for (const [k, cell] of cells) {
        const [trackId, n] = k.split('|');
        const t = song.tracks[trackId];
        const pid = t ? t.slots[Number(n)] : '';
        const l = launched[trackId];
        const mine = !!pid && !!l && l.patternId === pid;
        const playing = mine && l.on;
        W.setClass(cell, 'is-waiting', mine && !l.on);
        W.setClass(cell, 'is-playing', playing);
        if (playing) {
          const p = song.patterns[pid];
          const len = p ? p.lengthSteps : 16;
          const f = (((m.step - l.atStep) % len) + len) % len / len;
          cell.style.setProperty('--progress', f.toFixed(3));
        }
      }
    },
  };
}
