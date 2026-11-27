// The Sequencer pane: one row per track for the current pattern number. A drum track opens into a
// row of steps per pad (16 to a bar, beats in groups of four); a synth track shows a small picture
// of its notes, and a press on it opens the piano roll. The names column (colour, name, mute,
// solo, fold) is DOM; the steps and pictures are one canvas, registered as the 'sequencer'
// surface (input/surfaces/sequencer.js gives presses their meaning). The play marker is a thin
// layer over the canvas, moved without repainting the steps.

import * as W from './widgets/index.js';
import { createSharpCanvas } from './widgets/canvas.js';
import { patternAt, lengthAt, drawNotesPicture } from './patterns.js';
import { DRUM_BASE_PITCH, TICKS_PER_STEP, STEPS_PER_BAR } from '../song/song.js';
import { PATTERN_LENGTHS } from '../uiState.js';
import { createPresenceLayer } from './presence.js';
import {
  ACTION_PATTERN_STEP, ACTION_TRACK_SELECT, ACTION_SEQ_FOLD, ACTION_PAD_PLAY,
} from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** Row sizes in rem (turned into px when drawn, so the grid follows the window like the rest). */
const TRACK_ROW = 1.9;
const PAD_ROW = 1.3;
const CELL = 1.45;

/**
 * @typedef {Object} Row
 * @property {string} trackId
 * @property {'track'|'pad'} kind
 * @property {number} pad
 * @property {number} y
 * @property {number} h
 */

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

/** @returns {number} CSS px in one rem now */
function remPx() {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

/**
 * @param {{defs: Defs}} ctx
 */
export function createSequencerPane(ctx) {
  const pads = ctx.defs.drums.pads;

  // ---- head tools: the pattern number and its length ----
  const prev = button('choice-step', '‹', ACTION_PATTERN_STEP, 'Previous pattern number');
  prev.dataset.dir = '-1';
  const next = button('choice-step', '›', ACTION_PATTERN_STEP, 'Next pattern number');
  next.dataset.dir = '1';
  const label = W.el('span', 'choice-name pattern-name');
  const picker = W.el('div', 'choice-box pattern-picker');
  picker.append(prev, label, next);
  const lengths = W.createTabs({ group: 'patLen', tabs: PATTERN_LENGTHS, look: 'segment' });
  const lenCaption = W.el('span', 'bar-caption', 'Bars');
  const tools = [picker, lenCaption, lengths.el];

  // ---- body ----
  const body = W.el('div', 'seq');
  const inner = W.el('div', 'seq-inner');
  const names = W.el('div', 'seq-names');
  const gridWrap = W.el('div', 'seq-gridwrap');
  /** @type {Row[]} */
  let rows = [];
  let steps = 16;
  let cell = 20;
  /** @type {Song|null} */
  let shownSong = null;
  /** @type {UiState|null} */
  let shownUi = null;

  const sharp = createSharpCanvas('seq-canvas', (c, w, h) => draw(c, w, h));
  const marker = W.el('div', 'play-marker');
  marker.hidden = true;
  const others = createPresenceLayer();
  gridWrap.append(sharp.canvas, marker, others.el);
  inner.append(names, gridWrap);
  const empty = W.el('p', 'empty-note seq-empty', 'No tracks yet. Add a synth or a drum track on the left.');
  body.append(inner, empty);

  /**
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function draw(c, w, h) {
    const song = shownSong;
    const ui = shownUi;
    if (!song || !ui) return;
    const grid = W.token('--display-grid');
    const beatShade = 'rgba(255,255,255,0.025)';
    for (const r of rows) {
      const t = song.tracks[r.trackId];
      if (!t) continue;
      const color = W.token('--track-' + t.color);
      const p = patternAt(song, t.id, ui.pattern);
      if (r.kind === 'track') {
        c.fillStyle = W.token('--bg-panel');
        c.fillRect(0, r.y, w, r.h);
        c.fillStyle = 'rgba(255,255,255,0.02)';
        c.fillRect(0, r.y + 2, steps * cell, r.h - 4);
        // A synth (or a folded drum track) shows a picture of its notes.
        const folded = t.kind === 'drums' && ui.seqFolded.has(t.id);
        if (p && (t.kind === 'synth' || folded)) {
          drawNotesPicture(c, p, { x: 2, y: r.y + 4, w: steps * cell - 4, h: r.h - 8 }, steps, color, t.kind === 'drums', pads.length);
        } else if (t.kind === 'synth') {
          c.fillStyle = W.token('--text-3');
          c.font = '500 ' + Math.round(cell * 0.5) + 'px ' + W.token('--font-ui');
          c.textBaseline = 'middle';
          c.fillText('Click to write notes', 8, r.y + r.h / 2);
        }
        continue;
      }
      // A pad row: one cell per step.
      const hits = new Map();
      if (p) for (const n of Object.values(p.notes)) if (n.pitch === DRUM_BASE_PITCH + r.pad) hits.set(Math.floor(n.start / TICKS_PER_STEP), n.vel);
      for (let s = 0; s < steps; s++) {
        const x = s * cell;
        const beat = Math.floor(s / 4) % 2 === 1;
        c.fillStyle = beat ? beatShade : 'rgba(0,0,0,0)';
        if (beat) c.fillRect(x, r.y, cell, r.h);
        const vel = hits.get(s);
        const pad = 2;
        if (vel !== undefined) {
          c.globalAlpha = 0.45 + 0.55 * vel;
          c.fillStyle = color;
          c.fillRect(x + pad, r.y + pad, cell - pad * 2, r.h - pad * 2);
          c.globalAlpha = 1;
        } else {
          c.fillStyle = W.token('--bg-raised');
          c.fillRect(x + pad, r.y + pad, cell - pad * 2, r.h - pad * 2);
        }
      }
    }
    // Bar lines over everything.
    c.fillStyle = grid;
    for (let s = 0; s <= steps; s += STEPS_PER_BAR) c.fillRect(Math.min(w - 1, s * cell), 0, 1, h);
  }

  /**
   * Works out the rows (tracks, and pads of open drum tracks) in px.
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function layout(song, ui) {
    const rem = remPx();
    cell = Math.round(CELL * rem);
    const tr = Math.round(TRACK_ROW * rem);
    const pr = Math.round(PAD_ROW * rem);
    rows = [];
    let y = 0;
    for (const id of song.trackOrder) {
      const t = song.tracks[id];
      rows.push({ trackId: id, kind: 'track', pad: -1, y, h: tr });
      y += tr;
      if (t.kind === 'drums' && !ui.seqFolded.has(id)) {
        for (let i = 0; i < pads.length; i++) { rows.push({ trackId: id, kind: 'pad', pad: i, y, h: pr }); y += pr; }
      }
    }
    sharp.canvas.style.width = steps * cell + 'px';
    sharp.canvas.style.height = Math.max(1, y) + 'px';
  }

  /** The names column, rebuilt only when what it shows changed. */
  let namesKey = '';
  /**
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function drawNames(song, ui) {
    const key = JSON.stringify([ui.selectedTrack, [...ui.seqFolded], song.trackOrder.map((id) => {
      const t = song.tracks[id];
      return [id, t.name, t.color, t.mute, t.solo, t.kind];
    }), rows.length && rows[0].h]);
    if (key === namesKey) return;
    namesKey = key;
    names.replaceChildren();
    for (const r of rows) {
      const t = song.tracks[r.trackId];
      const row = W.el('div', 'seq-name seq-name-' + r.kind);
      row.style.height = r.h + 'px';
      row.style.setProperty('--track-color', 'var(--track-' + t.color + ')');
      if (r.kind === 'track') {
        row.dataset.action = ACTION_TRACK_SELECT;
        row.dataset.id = t.id;
        W.setClass(row, 'is-selected', ui.selectedTrack === t.id);
        W.setClass(row, 'is-muted', t.mute);
        if (t.kind === 'drums') {
          const fold = button('icon-btn seq-fold', ui.seqFolded.has(t.id) ? '▸' : '▾', ACTION_SEQ_FOLD, ui.seqFolded.has(t.id) ? 'Open the pads' : 'Fold the pads');
          fold.dataset.id = t.id;
          row.append(fold);
        } else row.append(W.el('span', 'seq-fold-space'));
        row.append(W.el('span', 'seq-track-name', t.name));
        const scope = 'track:' + t.id;
        const mute = W.createToggle({ def: { id: 'mute', name: 'Mute', kind: 'toggle', min: 0, max: 1 }, scope, look: 'square', tone: 'mute', label: 'Mute' });
        const solo = W.createToggle({ def: { id: 'solo', name: 'Solo', kind: 'toggle', min: 0, max: 1 }, scope, look: 'square', tone: 'solo', label: 'Solo' });
        mute.update({ value: t.mute ? 1 : 0 });
        solo.update({ value: t.solo ? 1 : 0 });
        row.append(mute.el, solo.el);
      } else {
        const padName = pads[r.pad] ? pads[r.pad].name : 'Pad ' + (r.pad + 1);
        // The full name in the tooltip, for a name cut short in a narrow column.
        const name = button('seq-pad-name', padName, ACTION_PAD_PLAY, padName + ': click to hear it');
        name.dataset.pad = String(r.pad);
        name.dataset.track = t.id;
        row.append(name);
      }
      names.append(row);
    }
  }

  /**
   * What is under (x, y) on the canvas.
   * @param {number} x
   * @param {number} y
   * @returns {import('../input/surfaces/sequencer.js').SeqHit|null}
   */
  function hit(x, y) {
    const r = rows.find((q) => y >= q.y && y < q.y + q.h);
    if (!r || !shownSong || !shownUi) return null;
    const step = Math.floor(x / cell);
    if (step < 0 || step >= steps) return null;
    const t = shownSong.tracks[r.trackId];
    if (!t) return null;
    if (r.kind === 'track') {
      if (t.kind === 'synth' || shownUi.seqFolded.has(t.id)) return { part: 'notes', trackId: t.id, pad: -1, step, on: false };
      return { part: 'none', trackId: t.id, pad: -1, step, on: false };
    }
    const p = patternAt(shownSong, t.id, shownUi.pattern);
    const on = !!p && Object.values(p.notes).some((n) => n.pitch === DRUM_BASE_PITCH + r.pad && Math.floor(n.start / TICKS_PER_STEP) === step);
    return { part: 'cell', trackId: t.id, pad: r.pad, step, on };
  }

  return {
    tools,
    el: body,
    surface: { name: 'sequencer', element: sharp.canvas, hit },
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    update(song, ui) {
      shownSong = song;
      shownUi = ui;
      steps = lengthAt(song, ui.pattern, ui.patternLen);
      W.setText(label, 'Pattern ' + (ui.pattern + 1));
      lengths.update({ selected: String(steps) });
      layout(song, ui);
      drawNames(song, ui);
      empty.hidden = song.trackOrder.length > 0;
      inner.hidden = song.trackOrder.length === 0;
      sharp.redraw();
    },
    /**
     * Other players' pointers on the steps.
     * @param {{id: string, name: string, color: number, step: number, trackId: string, pad: number}[]} list
     * @returns {void}
     */
    presence(list) {
      others.update(list.map((p) => {
        const r = rows.find((q) => q.trackId === p.trackId && (q.kind === 'pad' ? q.pad === p.pad : p.pad < 0));
        return r ? { id: p.id, name: p.name, color: p.color, x: p.step * cell, y: r.y + r.h / 2 } : null;
      }).filter(Boolean));
    },
    /**
     * The play marker: where the current pattern number is now (pattern mode only).
     * @param {number|null} step   step within the pattern, or null to hide
     * @returns {void}
     */
    marker(step) {
      if (step === null) { marker.hidden = true; return; }
      marker.hidden = false;
      marker.style.transform = 'translateX(' + Math.floor(step) * cell + 'px)';
      marker.style.width = cell + 'px';
    },
  };
}
