// The Sequencer pane: one row per track for the current pattern number. A drum track opens into a
// row of steps per pad (16 to a bar, beats in groups of four); a synth track shows a small picture
// of its notes, and a press on it opens the piano roll.
//
// How it is laid out (one scrolling area, so everything lines up without any scroll listener):
//
//   corner (stays put)      | ruler: bar numbers and beat ticks (stays at the top, scrolls sideways)
//   names column (stays put | the grid: one canvas, the 'sequencer' surface
//   at the left)            |   (input/surfaces/sequencer.js gives presses their meaning)
//   lane head (stays put)   | the lane: per-step values of the picked pad row (stays at the bottom)
//
// The scrolled content (.seq-inner) is as wide as the whole grid. That is what keeps the names
// column in place: a part that "stays put" can never leave the box it sits in, so a box only as
// wide as the pane dragged the names away once the grid was scrolled further than that.
//
// The names column (colour, name, mute, solo, fold, row tools) is DOM; the steps are one canvas.
// The play marker and the box round the step under the pointer are thin layers over the canvas,
// moved without repainting the steps. Every colour and size comes from the theme (--seq-* in
// data/themes/default.json).

import * as W from './widgets/index.js';
import { patternAt, lengthAt, drawNotesPicture, padHits, hiddenNotes, pickedRow } from './patterns.js';
import { STEPS_PER_BAR } from '../song/song.js';
import { PATTERN_LENGTHS, EUCLID_SPANS } from '../uiState.js';
import { evenSpread } from '../input/paramMath.js';
import { createPresenceLayer } from './presence.js';
import { createSeqLane } from './seqLane.js';
import { createSeqMenu } from './seqMenu.js';
import {
  ACTION_PATTERN_STEP, ACTION_TRACK_SELECT, ACTION_SEQ_FOLD, ACTION_PAD_PLAY, ACTION_SEQ_MENU,
  ACTION_SEQ_LANE_TOGGLE,
} from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Pattern} Pattern */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** Steps in one beat. */
const BEAT = 4;

/**
 * @typedef {Object} Row
 * @property {string} trackId
 * @property {'track'|'pad'} kind
 * @property {number} pad
 * @property {number} y
 * @property {number} h
 */

/**
 * What the grid needs to know about a track at the current pattern number, worked out once per update.
 * @typedef {Object} TrackInfo
 * @property {Pattern|null} pattern
 * @property {number} own                         the pattern's own length in steps (the shown length when it has none)
 * @property {ReturnType<typeof padHits>} hits    drum hits by pad and step
 * @property {number} hidden                      notes past the end of the shown steps
 * @property {boolean} quiet                      muted, or another track is soloed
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

/**
 * A filled box with round corners (a plain box where the browser has no roundRect).
 * @param {CanvasRenderingContext2D} c
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {number|number[]} r
 * @returns {void}
 */
function box(c, x, y, w, h, r) {
  c.beginPath();
  if (typeof c.roundRect === 'function') c.roundRect(x, y, w, h, r);
  else c.rect(x, y, w, h);
}

/**
 * @param {{defs: Defs}} ctx
 */
export function createSequencerPane(ctx) {
  const pads = ctx.defs.drums.pads;

  // ---- head tools: the pattern number, its length, the hidden-notes hint, the lane switch ----
  const prev = button('choice-step', '‹', ACTION_PATTERN_STEP, 'Previous pattern number');
  prev.dataset.dir = '-1';
  const next = button('choice-step', '›', ACTION_PATTERN_STEP, 'Next pattern number');
  next.dataset.dir = '1';
  const label = W.el('span', 'choice-name pattern-name');
  const picker = W.el('div', 'choice-box pattern-picker');
  picker.append(prev, label, next);
  const lengths = W.createTabs({ group: 'patLen', tabs: PATTERN_LENGTHS, look: 'segment' });
  const lenCaption = W.el('span', 'bar-caption', 'Bars');
  const hiddenHint = W.el('span', 'seq-hidden-hint');
  hiddenHint.title = 'These notes sit after the end of the pattern. They are kept in the song, but not shown and not played. Choose a longer pattern (Bars) to get them back.';
  const spacer = W.el('span', 'seq-tools-space');
  const laneBtn = button('pill-btn seq-lane-btn', 'Velocity', ACTION_SEQ_LANE_TOGGLE, 'Show or hide the velocity lane under the steps');
  const tools = [picker, lenCaption, lengths.el, hiddenHint, spacer, laneBtn];

  // ---- body ----
  const body = W.el('div', 'seq');
  // No browser menu anywhere in the sequencer: right click rubs out or opens the row tools.
  body.dataset.noMenu = '1';
  const scroll = W.el('div', 'seq-scroll');
  const inner = W.el('div', 'seq-inner');
  const corner = W.el('div', 'seq-corner');
  const where = W.el('span', 'seq-where');
  where.title = 'Bar . beat . step under the pointer';
  corner.append(where);
  const rulerWrap = W.el('div', 'seq-rulerwrap');
  const names = W.el('div', 'seq-names');
  const gridWrap = W.el('div', 'seq-gridwrap');
  /** @type {Row[]} */
  let rows = [];
  let steps = 16;
  let cell = 20;
  let namesW = 0;
  /** @type {Song|null} */
  let shownSong = null;
  /** @type {UiState|null} */
  let shownUi = null;
  /** @type {Map<string, TrackInfo>} */
  let info = new Map();

  const ruler = W.createSharpCanvas('seq-ruler', (c, w, h) => drawRuler(c, w, h));
  const rulerMarker = W.el('div', 'play-marker seq-marker seq-marker-ruler');
  rulerMarker.hidden = true;
  rulerWrap.append(ruler.canvas, rulerMarker);

  const sharp = W.createSharpCanvas('seq-canvas', (c, w, h) => draw(c, w, h));
  const hoverBox = W.el('div', 'seq-hover');
  hoverBox.hidden = true;
  const marker = W.el('div', 'play-marker seq-marker');
  marker.hidden = true;
  const others = createPresenceLayer();
  gridWrap.append(sharp.canvas, hoverBox, marker, others.el);

  const lane = createSeqLane();
  const menu = createSeqMenu();
  // Three bands, each a row of "stays put at the left" + "scrolls sideways": the top band also
  // stays at the top and the bottom band at the bottom of the scrolling area.
  const top = W.el('div', 'seq-band seq-band-top');
  top.append(corner, rulerWrap);
  const mid = W.el('div', 'seq-band seq-band-mid');
  mid.append(names, gridWrap);
  const bottom = W.el('div', 'seq-band seq-band-bottom');
  bottom.append(lane.head, lane.wrap);
  inner.append(top, mid, bottom);
  scroll.append(inner);
  const empty = W.el('p', 'empty-note seq-empty', 'No tracks yet. Add a synth or a drum track on the left.');
  body.append(scroll, empty, menu.el);

  /**
   * @param {number} pad
   * @returns {string}
   */
  function padName(pad) {
    return pads[pad] ? pads[pad].name : 'Pad ' + (pad + 1);
  }

  // ---------------------------------------------------------------- drawing

  /**
   * The ruler: a number at every bar, a tick and a small number at every beat, a short tick at
   * every step.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function drawRuler(c, w, h) {
    c.fillStyle = W.token('--seq-ruler-bg');
    c.fillRect(0, 0, w, h);
    const font = W.token('--font-ui');
    const rem = W.tokenPx('--seq-ruler-font', 11);
    const tick = W.token('--seq-ruler-tick');
    c.textBaseline = 'middle';
    for (let s = 0; s < steps; s++) {
      const x = s * cell;
      const bar = s % STEPS_PER_BAR === 0;
      const beat = s % BEAT === 0;
      c.fillStyle = tick;
      if (bar) continue;
      c.fillRect(x, beat ? Math.round(h * 0.45) : h - 3, 1, beat ? h : 3);
      if (beat && cell * BEAT >= rem * 2.4) {
        c.fillStyle = W.token('--seq-ruler-text-dim');
        c.font = '500 ' + Math.round(rem * 0.9) + 'px ' + font;
        c.fillText(String((s % STEPS_PER_BAR) / BEAT + 1), x + 4, h / 2 + 1);
      }
    }
    const barW = W.tokenPx('--seq-bar-line-w', 2);
    for (let s = 0; s < steps; s += STEPS_PER_BAR) {
      const x = s * cell;
      c.fillStyle = W.token('--seq-bar-line');
      if (s > 0) c.fillRect(x - Math.floor(barW / 2), 0, barW, h);
      c.fillStyle = W.token('--seq-ruler-text');
      c.font = '700 ' + Math.round(rem) + 'px ' + font;
      c.fillText(String(s / STEPS_PER_BAR + 1), x + 4, h / 2 + 1);
    }
    c.fillStyle = W.token('--line-1');
    c.fillRect(0, h - 1, w, 1);
  }

  /**
   * The grid.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function draw(c, w, h) {
    const song = shownSong;
    const ui = shownUi;
    if (!song || !ui) return;
    // The look, read once per draw.
    const beatA = W.token('--seq-beat-a');
    const beatB = W.token('--seq-beat-b');
    const offA = W.token('--seq-step-off');
    const offB = W.token('--seq-step-off-alt');
    const outside = W.token('--seq-step-outside');
    const rowLine = W.token('--seq-row-line');
    const pickedWash = W.token('--seq-row-picked');
    const gap = W.tokenPx('--seq-step-gap', 2);
    const radius = W.tokenPx('--seq-step-radius', 2);
    const onBase = W.tokenNumber('--seq-step-on-base', 0.4);
    const quietAlpha = W.tokenNumber('--seq-quiet-alpha', 0.4);
    const gridW = steps * cell;
    const picked = pickedRow(song, ui);
    // The even spread being set in the row menu, shown on its row before it is applied.
    const m = ui.seqMenu && ui.seqMenu.page === 'euclid' ? ui.seqMenu : null;
    const span = EUCLID_SPANS[ui.seqEuclid.span] || 16;
    const spread = m ? evenSpread(ui.seqEuclid.hits, span, ui.seqEuclid.rotate) : null;

    for (const r of rows) {
      const t = song.tracks[r.trackId];
      const ti = info.get(r.trackId);
      if (!t || !ti) continue;
      const color = W.token('--track-' + t.color);
      if (r.kind === 'track') {
        c.fillStyle = W.token('--seq-track-row');
        c.fillRect(0, r.y, w, r.h);
        c.fillStyle = rowLine;
        c.fillRect(0, r.y + r.h - 1, w, 1);
        // A synth (or a folded drum track) shows a picture of its notes.
        const folded = t.kind === 'drums' && ui.seqFolded.has(t.id);
        if (t.kind === 'synth' || folded) {
          c.fillStyle = W.token('--seq-picture-bg');
          box(c, 2, r.y + 3, gridW - 4, r.h - 7, radius);
          c.fill();
          if (ti.pattern && Object.keys(ti.pattern.notes).length) {
            c.globalAlpha = ti.quiet ? quietAlpha : 1;
            drawNotesPicture(c, ti.pattern, { x: 4, y: r.y + 5, w: gridW - 8, h: r.h - 11 }, steps, color, t.kind === 'drums', pads.length);
            c.globalAlpha = 1;
          } else if (t.kind === 'synth') {
            c.fillStyle = W.token('--text-3');
            c.font = '500 ' + Math.round(W.tokenPx('--seq-ruler-font', 11)) + 'px ' + W.token('--font-ui');
            c.textBaseline = 'middle';
            c.fillText('Click to write notes', 10, r.y + r.h / 2);
          }
        }
        continue;
      }

      // A pad row. First the beat groups: every other group of four steps is a shade lighter.
      for (let g = 0; g * BEAT < steps; g++) {
        c.fillStyle = g % 2 ? beatB : beatA;
        c.fillRect(g * BEAT * cell, r.y, Math.min(BEAT, steps - g * BEAT) * cell, r.h);
      }
      const isPicked = !!picked && picked.trackId === t.id && picked.pad === r.pad;
      if (isPicked) { c.fillStyle = pickedWash; c.fillRect(0, r.y, gridW, r.h); }
      const previewing = !!m && !!spread && m.trackId === t.id && m.pad === r.pad;
      const hits = ti.hits.rows.get(r.pad);
      const sw = cell - gap * 2;
      const sh = r.h - gap * 2;
      const y = r.y + gap;
      for (let s = 0; s < steps; s++) {
        const x = s * cell + gap;
        const vel = hits ? hits.get(s) : undefined;
        const past = s >= ti.own;
        if (vel === undefined) {
          // Off: a dark key. Steps past the track's own pattern end are fainter still.
          c.fillStyle = past ? outside : (Math.floor(s / BEAT) % 2 ? offB : offA);
          box(c, x, y, sw, sh, radius);
          c.fill();
        } else {
          // On: the track's colour, with an edge so even a soft hit reads as on at a glance, and
          // a bright fill from the bottom that shows the velocity.
          const dim = (ti.quiet || past ? quietAlpha : 1) * (previewing ? 0.45 : 1);
          c.fillStyle = color;
          c.globalAlpha = dim * onBase;
          box(c, x, y, sw, sh, radius);
          c.fill();
          c.globalAlpha = dim;
          const lh = Math.max(2, Math.round(sh * vel));
          box(c, x, y + sh - lh, sw, lh, lh >= sh - 1 ? radius : [0, 0, radius, radius]);
          c.fill();
          c.strokeStyle = color;
          c.lineWidth = 1;
          box(c, x + 0.5, y + 0.5, sw - 1, sh - 1, radius);
          c.stroke();
          c.globalAlpha = 1;
        }
        if (previewing && spread && spread[s % span]) {
          c.strokeStyle = W.token('--seq-preview');
          c.lineWidth = 2;
          box(c, x + 1, y + 1, sw - 2, sh - 2, radius);
          c.stroke();
        }
      }
    }
    // Bar lines over everything, in the gutter between two steps.
    const barW = W.tokenPx('--seq-bar-line-w', 2);
    c.fillStyle = W.token('--seq-bar-line');
    for (let s = STEPS_PER_BAR; s < steps; s += STEPS_PER_BAR) c.fillRect(s * cell - Math.floor(barW / 2), 0, barW, h);
  }

  // ---------------------------------------------------------------- layout

  /**
   * Works out the rows (tracks, and pads of open drum tracks) in px, and what each track holds.
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function layout(song, ui) {
    cell = Math.round(W.tokenPx('--seq-cell-w', 18));
    const tr = Math.round(W.tokenPx('--seq-row-track-h', 23));
    const pr = Math.round(W.tokenPx('--seq-row-pad-h', 16));
    rows = [];
    info = new Map();
    const anySolo = song.trackOrder.some((id) => song.tracks[id].solo);
    let y = 0;
    for (const id of song.trackOrder) {
      const t = song.tracks[id];
      const p = patternAt(song, id, ui.pattern);
      info.set(id, {
        pattern: p,
        own: p ? p.lengthSteps : steps,
        hits: padHits(t.kind === 'drums' ? p : null, steps),
        hidden: hiddenNotes(p, steps),
        quiet: t.mute || (anySolo && !t.solo),
      });
      rows.push({ trackId: id, kind: 'track', pad: -1, y, h: tr });
      y += tr;
      if (t.kind === 'drums' && !ui.seqFolded.has(id)) {
        for (let i = 0; i < pads.length; i++) { rows.push({ trackId: id, kind: 'pad', pad: i, y, h: pr }); y += pr; }
      }
    }
    const width = steps * cell + 'px';
    sharp.canvas.style.width = width;
    sharp.canvas.style.height = Math.max(1, y) + 'px';
    // The play marker and the lines it crosses end with the last row.
    marker.style.height = Math.max(1, y) + 'px';
    ruler.canvas.style.width = width;
  }

  /** The names column, rebuilt only when what it shows changed. */
  let namesKey = '';
  /**
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function drawNames(song, ui) {
    const picked = pickedRow(song, ui);
    const key = JSON.stringify([ui.selectedTrack, [...ui.seqFolded], picked, ui.seqMenu && [ui.seqMenu.trackId, ui.seqMenu.pad], song.trackOrder.map((id) => {
      const t = song.tracks[id];
      const ti = info.get(id);
      return [id, t.name, t.color, t.mute, t.solo, t.kind, ti ? [ti.hidden, [...ti.hits.hidden]] : 0];
    }), rows.length && rows[0].h, rows.length > 1 && rows[1].h]);
    if (key === namesKey) return;
    namesKey = key;
    names.replaceChildren();
    for (const r of rows) {
      const t = song.tracks[r.trackId];
      const ti = info.get(r.trackId);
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
        // Notes past the end of the pattern: kept, not shown. Say so on the track's own row when
        // its pad rows cannot (a synth, or a folded drum track).
        if (ti && ti.hidden && (t.kind === 'synth' || ui.seqFolded.has(t.id))) row.append(hiddenBadge(ti.hidden));
        const scope = 'track:' + t.id;
        const mute = W.createToggle({ def: { id: 'mute', name: 'Mute', kind: 'toggle', min: 0, max: 1 }, scope, look: 'square', tone: 'mute', label: 'Mute' });
        const solo = W.createToggle({ def: { id: 'solo', name: 'Solo', kind: 'toggle', min: 0, max: 1 }, scope, look: 'square', tone: 'solo', label: 'Solo' });
        mute.update({ value: t.mute ? 1 : 0 });
        solo.update({ value: t.solo ? 1 : 0 });
        row.append(mute.el, solo.el);
      } else {
        const name = padName(r.pad);
        const isPicked = !!picked && picked.trackId === t.id && picked.pad === r.pad;
        const menuOpen = !!ui.seqMenu && ui.seqMenu.trackId === t.id && ui.seqMenu.pad === r.pad;
        W.setClass(row, 'is-picked', isPicked);
        W.setClass(row, 'is-menu', menuOpen);
        W.setClass(row, 'is-muted', !!ti && ti.quiet);
        // Right click anywhere on the row's name opens the row tools.
        row.dataset.context = ACTION_SEQ_MENU;
        row.dataset.track = t.id;
        row.dataset.pad = String(r.pad);
        // The full name in the tooltip, for a name cut short in a narrow column.
        const play = button('seq-pad-name', name, ACTION_PAD_PLAY, name + ': click to hear it and pick the row. Right click for the row tools.');
        play.dataset.pad = String(r.pad);
        play.dataset.track = t.id;
        row.append(play);
        const hidden = ti ? ti.hits.hidden.get(r.pad) || 0 : 0;
        if (hidden) row.append(hiddenBadge(hidden));
        const more = button('icon-btn seq-row-menu', '⋯', ACTION_SEQ_MENU, 'Row tools for ' + name + ': fill, even spread, shift, copy, paste, humanize, clear');
        more.dataset.track = t.id;
        more.dataset.pad = String(r.pad);
        row.append(more);
      }
      names.append(row);
    }
  }

  /**
   * A small mark for notes that sit past the end of the pattern.
   * @param {number} n
   * @returns {HTMLElement}
   */
  function hiddenBadge(n) {
    const b = W.el('span', 'seq-hidden-badge', '+' + n);
    b.title = n + (n === 1 ? ' note sits' : ' notes sit') + ' past the end of the pattern: kept, but not shown and not played. Choose a longer pattern (Bars) to get ' + (n === 1 ? 'it' : 'them') + ' back.';
    return b;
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
    const ti = info.get(r.trackId);
    if (!t || !ti) return null;
    if (r.kind === 'track') {
      if (t.kind === 'synth' || shownUi.seqFolded.has(t.id)) return { part: 'notes', trackId: t.id, pad: -1, step, on: false };
      return { part: 'none', trackId: t.id, pad: -1, step, on: false };
    }
    const row = ti.hits.rows.get(r.pad);
    return { part: 'cell', trackId: t.id, pad: r.pad, step, on: !!row && row.has(step) };
  }

  /**
   * The box round the step under the pointer, the place in bars and beats, and the lane's bar.
   * @param {UiState} ui
   * @returns {void}
   */
  function drawHover(ui) {
    const hv = ui.seqHover;
    const r = hv ? rows.find((q) => q.kind === 'pad' && q.trackId === hv.trackId && q.pad === hv.pad) : null;
    hoverBox.hidden = !r || !hv;
    if (r && hv) {
      hoverBox.style.transform = 'translate(' + hv.step * cell + 'px,' + r.y + 'px)';
      hoverBox.style.width = cell + 'px';
      hoverBox.style.height = r.h + 'px';
    }
    const step = hv ? hv.step : ui.seqLaneHover ? ui.seqLaneHover.step : -1;
    W.setText(where, step >= 0 ? (Math.floor(step / STEPS_PER_BAR) + 1) + '.' + (Math.floor(step / BEAT) % BEAT + 1) + '.' + (step % BEAT + 1) : '');
    // The lane lights the bar of the step pointed at, on the lane itself or on the picked row above.
    const picked = shownSong ? pickedRow(shownSong, ui) : null;
    const onPicked = !!hv && !!picked && hv.trackId === picked.trackId && hv.pad === picked.pad;
    lane.hover(ui.seqLaneHover ? ui.seqLaneHover.step : hv && onPicked ? hv.step : null);
  }

  // ---------------------------------------------------------------- the play marker

  let markerShown = false;
  /** Whether the marker's step was in view at the last move, and where the grid was scrolled to then. */
  let markerInView = false;
  let seenScroll = 0;

  /**
   * Keeps the play marker in view while it plays, without fighting the player: the grid turns the
   * page only when the marker walks out of view by itself. After the player scrolls somewhere
   * else, it is left alone until the marker comes by again.
   * @param {number} x   the marker's left edge on the grid, in px
   * @returns {void}
   */
  function follow(x) {
    const left = scroll.scrollLeft;
    const width = scroll.clientWidth - namesW;
    const inView = x >= left && x + cell <= left + width;
    if (!inView && markerInView && left === seenScroll && width > cell * 2) {
      // Turn the page: the marker's bar goes to the left edge when a whole bar fits, else the step.
      const barX = Math.floor(x / (cell * STEPS_PER_BAR)) * cell * STEPS_PER_BAR;
      scroll.scrollLeft = width >= cell * STEPS_PER_BAR ? barX : x;
      markerInView = true;
    } else markerInView = inView;
    seenScroll = scroll.scrollLeft;
  }

  return {
    tools,
    el: body,
    surfaces: [{ name: 'sequencer', element: sharp.canvas, hit }, lane.surface],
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
      const none = song.trackOrder.length === 0;
      empty.hidden = !none;
      scroll.hidden = none;
      namesW = names.getBoundingClientRect().width;

      // Notes past the end of the pattern: a plain hint, so nothing is lost without a word.
      let hidden = 0;
      for (const ti of info.values()) hidden += ti.hidden;
      W.setText(hiddenHint, hidden ? hidden + (hidden === 1 ? ' note' : ' notes') + ' hidden past the end' : '');
      hiddenHint.hidden = !hidden;

      // The lane: the picked pad row's values.
      const picked = pickedRow(song, ui);
      const t = picked ? song.tracks[picked.trackId] : null;
      const ti = t ? info.get(t.id) : null;
      W.setClass(laneBtn, 'is-on', ui.seqLaneOpen);
      laneBtn.setAttribute('aria-pressed', ui.seqLaneOpen ? 'true' : 'false');
      bottom.hidden = !ui.seqLaneOpen;
      if (ui.seqLaneOpen) {
        lane.update({
          kind: ui.seqLane, track: t || null, pad: picked ? picked.pad : 0, padName: picked ? padName(picked.pad) : '',
          values: t && ti && picked ? ti.hits.rows.get(picked.pad) || new Map() : null,
          steps, own: ti ? ti.own : steps, cell, quiet: !!ti && ti.quiet,
        });
      }

      // The row menu, under the row it belongs to.
      const m = ui.seqMenu;
      const mi = m ? rows.findIndex((q) => q.kind === 'pad' && q.trackId === m.trackId && q.pad === m.pad) : -1;
      const anchor = mi >= 0 && names.children[mi] ? names.children[mi].getBoundingClientRect() : null;
      menu.update(ui, m ? padName(m.pad) : '', anchor);

      ruler.redraw();
      sharp.redraw();
      drawHover(ui);
    },
    /**
     * The step under the pointer changed (nothing else did).
     * @param {UiState} ui
     * @returns {void}
     */
    hover(ui) { drawHover(ui); },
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
     * The play marker: where the current pattern number is now (pattern mode only). The time comes
     * from the sound thread's meter, never from the frame rate.
     * @param {number|null} step   step within the pattern, or null to hide
     * @returns {void}
     */
    marker(step) {
      const on = step !== null;
      if (on !== markerShown) {
        markerShown = on;
        marker.hidden = rulerMarker.hidden = lane.marker.hidden = !on;
        markerInView = false;
      }
      if (step === null) return;
      const x = Math.floor(step) * cell;
      const move = 'translateX(' + x + 'px)';
      if (marker.style.transform === move) return;
      for (const el of [marker, rulerMarker, lane.marker]) { el.style.transform = move; el.style.width = cell + 'px'; }
      follow(x);
    },
  };
}
