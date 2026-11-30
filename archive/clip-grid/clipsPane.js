// The Clips pane, for jamming: pattern numbers down, tracks across, a cell for every track's
// pattern at that number (an empty cell is a dashed box). Press a cell to start that clip, press
// it again to stop it; an empty cell (or the track's stop button) stops the track's clip; a row's
// number starts the whole pattern number; Stop all stops every clip. When a press takes hold is
// the Start choice in the head: now, the next beat, the next bar, or every 2 or 4 bars.
// Cells show waiting (blinking), playing (a fill that runs with the clip, and a play mark) and
// stopped, from the meter's `launched`. The arrow keys move a cursor over the cells (the cell
// under it has the focus, so Enter presses it). Every colour and size comes from the theme
// (--clips-* in data/themes/default.json).

import * as W from './widgets/index.js';
import { slotsUsed } from './patterns.js';
import { STEPS_PER_BAR } from '../song/song.js';
import { CLIP_STARTS } from '../uiState.js';
import { ACTION_CLIP_LAUNCH, ACTION_CLIP_ROW, ACTION_CLIP_STOP, ACTION_CLIP_STOP_ALL, ACTION_TRACK_SELECT } from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../uiState.js').UiState} UiState */

/** Pattern numbers always shown, even when unused (appMix.js CLIP_MIN_ROWS is the same number). */
const MIN_ROWS = 8;
/** How each start choice reads inside a sentence. */
const START_WORDS = { 0: 'at once', 4: 'on the next beat', 16: 'on the next bar', 32: 'on the next 2 bar line', 64: 'on the next 4 bar line' };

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
 * A pattern's length as a short text: "1 bar", "2 bars", "12 steps".
 * @param {number} steps
 * @returns {string}
 */
function lengthText(steps) {
  if (steps % STEPS_PER_BAR !== 0) return steps + ' steps';
  const bars = steps / STEPS_PER_BAR;
  return bars + (bars === 1 ? ' bar' : ' bars');
}

/** @returns {{el: HTMLElement, tools: HTMLElement[], update: (song: Song, ui: UiState) => void, live: (song: Song, m: any) => void}} */
export function createClipsPane() {
  const startCaption = W.el('span', 'bar-caption', 'Start');
  const startBox = W.createChoice({
    def: { id: 'clipStart', name: 'When a clip starts', kind: 'choice', min: 0, max: CLIP_STARTS.length - 1, choices: CLIP_STARTS.map((s) => s.label) },
    scope: 'pl', list: true, width: '4.2rem',
  });
  startBox.el.classList.add('clips-start-box');
  startBox.el.title = 'When a pressed clip starts, and when a stopped one stops: at once, on the next beat, on the next bar, or on the next 2 or 4 bar line.';
  const spacer = W.el('span', 'clips-tools-space');
  const stopAll = button('pill-btn clips-head-btn', 'Stop all', ACTION_CLIP_STOP_ALL, 'Stop every clip');
  const root = W.el('div', 'clips');
  const grid = W.el('div', 'clips-grid');
  root.append(grid);
  const empty = W.el('p', 'empty-note clips-empty', 'Add a track and write a pattern: each pattern number is a row of clips here.');
  root.append(empty);

  /** @type {Map<string, HTMLElement>} 'trackId|n' -> cell */
  let cells = new Map();
  /** @type {Map<string, HTMLElement>} track id -> its head */
  let heads = new Map();
  let key = '';
  /** The cell the cursor was on at the last update, as 'trackId|n'. */
  let cursorKey = '';

  return {
    el: root,
    tools: [startCaption, startBox.el, spacer, stopAll],
    update(song, ui) {
      const rows = Math.max(MIN_ROWS, slotsUsed(song) + 1);
      const words = /** @type {any} */ (START_WORDS)[ui.clips.start] || 'on the next bar';
      const k = rows + '|' + ui.clips.start + '|' + song.trackOrder.map((id) => {
        const t = song.tracks[id];
        return id + ':' + t.name + ':' + t.color + ':' + t.slots.map((pid) => (pid && song.patterns[pid] ? pid + '=' + song.patterns[pid].lengthSteps : '')).join(',');
      }).join(';');
      empty.hidden = song.trackOrder.length > 0;
      grid.hidden = song.trackOrder.length === 0;
      startBox.update({ value: Math.max(0, CLIP_STARTS.findIndex((s) => s.id === ui.clips.start)), open: ui.openChoice === 'pl|clipStart' });
      stopAll.title = 'Stop every clip ' + words;
      if (k !== key) {
        key = k;
        cursorKey = '';
        cells = new Map();
        heads = new Map();
        grid.style.setProperty('--cols', String(song.trackOrder.length));
        const items = [W.el('span', 'clips-corner')];
        for (const id of song.trackOrder) {
          const t = song.tracks[id];
          const head = W.el('div', 'clips-track');
          head.style.setProperty('--track-color', 'var(--track-' + t.color + ')');
          const name = button('clips-track-name', t.name, ACTION_TRACK_SELECT, t.name + ': click to pick this track');
          name.dataset.id = id;
          const stop = button('icon-btn clips-stop', '■', ACTION_CLIP_STOP, 'Stop ' + t.name + ' ' + words);
          stop.dataset.track = id;
          head.append(name, stop);
          heads.set(id, head);
          items.push(head);
        }
        for (let n = 0; n < rows; n++) {
          const row = button('clips-row', String(n + 1), ACTION_CLIP_ROW, 'Start pattern ' + (n + 1) + ' on every track ' + words + ' (tracks without it stop)');
          row.dataset.n = String(n);
          items.push(row);
          for (const id of song.trackOrder) {
            const t = song.tracks[id];
            const p = t.slots[n] ? song.patterns[t.slots[n]] : null;
            const cell = button(
              'clip-cell' + (p ? '' : ' is-empty'), '', ACTION_CLIP_LAUNCH,
              p ? t.name + ', pattern ' + (n + 1) + ' (' + lengthText(p.lengthSteps) + '). Press to start it ' + words + '; press again to stop it.'
                : 'Empty. Press to stop ' + t.name + ' ' + words + '.',
            );
            cell.dataset.track = id;
            cell.dataset.n = String(n);
            cell.style.setProperty('--track-color', 'var(--track-' + t.color + ')');
            cell.append(W.el('span', 'clip-fill'));
            // Its length, when it is not just one bar.
            if (p && p.lengthSteps !== STEPS_PER_BAR) cell.append(W.el('span', 'clip-len', lengthText(p.lengthSteps)));
            cells.set(id + '|' + n, cell);
            items.push(cell);
          }
        }
        grid.replaceChildren(...items);
      }
      for (const [id, head] of heads) W.setClass(head, 'is-selected', id === ui.selectedTrack);
      // The cursor: the cell the arrow keys are on. It takes the focus when it moves while the
      // player is working here, so Enter presses it.
      const c = ui.clips.cursor;
      const now = c ? c.trackId + '|' + c.n : '';
      if (now !== cursorKey) {
        const before = cells.get(cursorKey);
        if (before) before.classList.remove('is-cursor');
        cursorKey = now;
        const cell = cells.get(now);
        if (cell) {
          cell.classList.add('is-cursor');
          if (ui.focus === 'clips' && document.activeElement !== cell) cell.focus();
        }
      }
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
