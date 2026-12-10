// The Automation window (item 58, song format 10): the line of one automation clip, drawn big.
//
//   tools (the frame's tool row): the clip's length, the grid points land on, Remove clip
//   head:  what the clip moves ("Glass Pad · Filter 1 Cutoff") and, at the right in a room of its
//          own width, where the pointer is and the value there ("2.1.3 · 1.20 kHz")
//   body:  at the left the values of the top, the middle and the bottom of the line's travel;
//          the canvas: bars, beats and steps of the clip's length, the line with the shade under
//          it, its points, and a small ring in the middle of every stretch that bends it. The
//          'autoEdit' surface (input/surfaces/autoEdit.js) gives presses their meaning.
//
// Why a window of its own and not inside the playlist block: a lane is 18 to 96 px tall, too
// small to place points by eye, and a clip's line needs the values of its control beside it. The
// block on the playlist shows the same line small, so the song still reads at a glance.
//
// The whole clip always fits the width (no scroll): automation is about the shape over the
// clip's length. The play line is a thin layer moved over the canvas at screen rate (playhead),
// never a repaint. Every colour and size comes from the theme (--auto-*).

import * as W from './widgets/index.js';
import { ACTION_AUTO_TOOL } from '../input/actions.js';
import { autoTravel, autoReal, autoShape } from '../song/auto.js';
import { targetName, targetText, clipPoints, AUTO_LENGTHS, lengthIndex, lengthText } from './autoView.js';
import { STEPS_PER_BAR, TICKS_PER_STEP } from '../song/song.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** The grids a point can land on, in ticks (24 to a step). */
export const AUTO_SNAPS = [
  { ticks: 96, label: 'Beat' },
  { ticks: 24, label: 'Step' },
  { ticks: 12, label: '1/2 step' },
  { ticks: 6, label: '1/4 step' },
  { ticks: 1, label: 'Off' },
];

/** Room left and right of the line inside the canvas (px), and above and below it. */
const PAD_X = 10;
const PAD_Y = 12;
/** How near (px) a press must be to a point or a stretch's ring to take it. */
const GRAB = 7;
/** A stretch narrower than this (px) shows no ring. */
const MIN_RING_GAP = 22;

/**
 * Bar . beat . step of a clip's tick, counted from 1.
 * @param {number} tick
 * @returns {string}
 */
function placeText(tick) {
  const s = Math.max(0, Math.floor(tick / TICKS_PER_STEP));
  return (Math.floor(s / STEPS_PER_BAR) + 1) + '.' + (Math.floor((s % STEPS_PER_BAR) / 4) + 1) + '.' + ((s % 4) + 1);
}

/**
 * @param {{defs: Defs}} ctx
 */
export function createAutoPane(ctx) {
  const defs = ctx.defs;

  // ---- tools ----
  const lengthBox = W.createChoice({
    def: { id: 'length', name: 'Length', kind: 'choice', min: 0, max: AUTO_LENGTHS.length - 1, choices: AUTO_LENGTHS.map(lengthText) },
    scope: 'autoEd', list: true, width: '5.6rem',
  });
  lengthBox.el.classList.add('auto-length');
  lengthBox.el.dataset.hint = 'How long the clip is. A block longer than its clip plays the line again; a shorter one plays only its start.';
  const snapBox = W.createChoice({
    def: { id: 'snap', name: 'Snap', kind: 'choice', min: 0, max: AUTO_SNAPS.length - 1, choices: AUTO_SNAPS.map((s) => s.label) },
    scope: 'autoEd', list: true, width: '5.4rem',
  });
  snapBox.el.dataset.hint = 'What points land on in time. Hold Alt while dragging to leave the grid.';
  const removeBtn = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn auto-remove', 'Remove clip'));
  removeBtn.type = 'button';
  removeBtn.dataset.action = ACTION_AUTO_TOOL;
  removeBtn.dataset.tool = 'remove';
  removeBtn.dataset.hint = 'Remove this clip and every block of it from the song (undo brings them back)';
  const tools = [W.el('span', 'bar-caption', 'Length'), lengthBox.el, W.el('span', 'bar-caption', 'Snap'), snapBox.el, W.el('span', 'pl-tools-space'), removeBtn];

  // ---- body ----
  const el = W.el('div', 'auto-pane');
  el.dataset.noMenu = '1';
  const head = W.el('div', 'auto-head');
  const what = W.el('span', 'auto-what');
  const where = W.el('span', 'auto-where');
  head.append(what, where);
  const body = W.el('div', 'auto-body');
  const axis = W.el('div', 'auto-axis');
  const axTop = W.el('span', 'auto-ax auto-ax-top');
  const axMid = W.el('span', 'auto-ax auto-ax-mid');
  const axLow = W.el('span', 'auto-ax auto-ax-low');
  axis.append(axTop, axMid, axLow);
  const area = W.el('div', 'auto-area');
  const sharp = W.createSharpCanvas('auto-canvas', (c, w, h) => draw(c, w, h));
  const play = W.el('div', 'play-marker auto-play');
  play.hidden = true;
  const empty = W.el('p', 'auto-empty', 'No automation clip picked. Right click a knob or fader and pick “Automate”, or double-click a clip’s block on the playlist.');
  sharp.canvas.dataset.hint = 'auto.grid';
  area.append(sharp.canvas, play);
  body.append(axis, area);
  el.append(head, body, empty);

  /** @type {{song: Song, ui: UiState}|null} */
  let view = null;
  /** @type {{id: string, x: number, y: number, ring: {x: number, y: number}|null}[]} the points on screen, in order */
  let shown = [];

  /** @returns {any} the clip on show, or null */
  function clipNow() {
    if (!view) return null;
    const id = view.ui.auto.clipId;
    return id && view.song.autos && view.song.autos[id] ? view.song.autos[id] : null;
  }

  /**
   * @param {number} w
   * @param {number} lenTicks
   * @returns {(tick: number) => number}
   */
  function xer(w, lenTicks) {
    const span = Math.max(1, w - PAD_X * 2);
    return (tick) => PAD_X + (tick / Math.max(1, lenTicks)) * span;
  }

  /**
   * @param {number} h
   * @returns {(value: number) => number}
   */
  function yer(h) {
    const span = Math.max(1, h - PAD_Y * 2);
    return (value) => PAD_Y + (1 - value) * span;
  }

  /**
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function draw(c, w, h) {
    shown = [];
    c.fillStyle = W.token('--bg-panel');
    c.fillRect(0, 0, w, h);
    const clip = clipNow();
    if (!clip || !view) return;
    const lenTicks = clip.lengthSteps * TICKS_PER_STEP;
    const X = xer(w, lenTicks);
    const Y = yer(h);
    // The grid: steps when there is room, beats, bars; the values' quarters.
    const stepPx = (X(TICKS_PER_STEP) - X(0));
    for (let s = 0; s <= clip.lengthSteps; s++) {
      let tok = '';
      if (s % STEPS_PER_BAR === 0) tok = '--pl-bar-line';
      else if (s % 4 === 0 && stepPx * 4 >= 6) tok = '--pl-beat-line';
      else if (stepPx >= 7) tok = '--pl-step-line';
      if (!tok) continue;
      c.fillStyle = W.token(tok);
      c.fillRect(Math.round(X(s * TICKS_PER_STEP)), 0, 1, h);
    }
    for (const q of [0, 0.25, 0.5, 0.75, 1]) {
      c.fillStyle = W.token(q === 0.5 ? '--pl-beat-line' : '--pl-step-line');
      c.fillRect(0, Math.round(Y(q)), w, 1);
    }
    const pts = clipPoints(clip);
    if (!pts.length) return;
    // The line: flat to the first point, through every point (each stretch bent by its point's
    // tension), flat from the last point to the clip's end.
    /** @type {{x: number, y: number}[]} */
    const path = [{ x: X(0), y: Y(pts[0].value) }];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      path.push({ x: X(a.tick), y: Y(a.value) });
      const b = pts[i + 1];
      if (b && b.tick > a.tick && a.tension !== 0 && a.value !== b.value) {
        const n = Math.max(2, Math.min(64, Math.round((X(b.tick) - X(a.tick)) / 3)));
        for (let k = 1; k < n; k++) {
          const t = k / n;
          path.push({ x: X(a.tick + (b.tick - a.tick) * t), y: Y(a.value + (b.value - a.value) * autoShape(t, a.tension)) });
        }
      }
    }
    path.push({ x: X(lenTicks), y: Y(pts[pts.length - 1].value) });
    c.beginPath();
    c.moveTo(path[0].x, Y(0));
    for (const p of path) c.lineTo(p.x, p.y);
    c.lineTo(path[path.length - 1].x, Y(0));
    c.closePath();
    c.fillStyle = W.token('--auto-fill');
    c.fill();
    c.beginPath();
    path.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.strokeStyle = W.token('--auto');
    c.lineWidth = W.tokenPx('--auto-line-w', 2);
    c.lineJoin = 'round';
    c.stroke();
    // The rings that bend a stretch, and the points.
    const hv = view.ui.auto.hover;
    const r = W.tokenPx('--auto-point-r', 4.5);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      /** @type {{x: number, y: number}|null} */
      let ring = null;
      if (b && X(b.tick) - X(a.tick) >= MIN_RING_GAP && a.value !== b.value) {
        const t = 0.5;
        ring = { x: X(a.tick + (b.tick - a.tick) * t), y: Y(a.value + (b.value - a.value) * autoShape(t, a.tension)) };
        const hot = !!hv && hv.part === 'bend' && hv.pointId === a.id;
        c.beginPath();
        c.arc(ring.x, ring.y, r - 1, 0, Math.PI * 2);
        c.lineWidth = 1.5;
        c.strokeStyle = W.token(hot ? '--auto-point-hot' : '--auto-handle');
        c.stroke();
      }
      shown.push({ id: a.id, x: X(a.tick), y: Y(a.value), ring });
    }
    for (const p of shown) {
      const hot = !!hv && hv.part === 'point' && hv.pointId === p.id;
      c.beginPath();
      c.arc(p.x, p.y, r, 0, Math.PI * 2);
      c.fillStyle = W.token(hot ? '--auto-point-hot' : '--auto');
      c.fill();
      c.lineWidth = 1;
      c.strokeStyle = W.token('--bg-panel');
      c.stroke();
    }
  }

  /**
   * What is under (x, y) on the canvas (input/surfaces/autoEdit.js AutoHit), or null.
   * @param {number} x
   * @param {number} y
   * @returns {import('../input/surfaces/autoEdit.js').AutoHit|null}
   */
  function hit(x, y) {
    const clip = clipNow();
    if (!clip || !view) return null;
    const size = sharp.size();
    const lenTicks = clip.lengthSteps * TICKS_PER_STEP;
    const span = Math.max(1, size.w - PAD_X * 2);
    const tick = Math.max(0, Math.min(lenTicks, ((x - PAD_X) / span) * lenTicks));
    const value = Math.max(0, Math.min(1, 1 - (y - PAD_Y) / Math.max(1, size.h - PAD_Y * 2)));
    const pts = clipPoints(clip).map((p) => ({ id: p.id, tick: p.tick, value: p.value, tension: p.tension }));
    const snap = view.ui.auto.snap;
    let part = /** @type {'point'|'bend'|'empty'} */ ('empty');
    let pointId = '';
    let best = GRAB * GRAB;
    // The newest drawn on top: look from the end. Points before rings.
    for (let i = shown.length - 1; i >= 0; i--) {
      const p = shown[i];
      const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
      if (d <= best) { best = d; part = 'point'; pointId = p.id; }
    }
    if (part === 'empty') {
      for (const p of shown) {
        if (!p.ring) continue;
        const d = (p.ring.x - x) * (p.ring.x - x) + (p.ring.y - y) * (p.ring.y - y);
        if (d <= best) { best = d; part = 'bend'; pointId = p.id; }
      }
    }
    return { clipId: clip.id, part, pointId, tick, value, snap, lenTicks, points: pts };
  }

  const api = {
    el,
    tools,
    surfaces: [{ name: 'autoEdit', element: sharp.canvas, hit: (/** @type {number} */ x, /** @type {number} */ y) => { const p = sharp.local(x, y); return hit(p.x, p.y); } }],
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    update(song, ui) {
      view = { song, ui };
      const clip = clipNow();
      empty.hidden = !!clip;
      body.hidden = !clip;
      head.classList.toggle('is-unseen', !clip);
      removeBtn.disabled = !clip;
      if (clip) {
        const n = targetName(song, defs, clip.target);
        W.setText(what, (n.owner ? n.owner + ' · ' : '') + n.what);
        W.setClass(what, 'is-gone', !n.here);
        const d = autoTravel(song, defs, clip.target);
        W.setText(axTop, d ? targetText(song, defs, clip.target, autoReal(1, d)) : '');
        W.setText(axMid, d ? targetText(song, defs, clip.target, autoReal(0.5, d)) : '');
        W.setText(axLow, d ? targetText(song, defs, clip.target, autoReal(0, d)) : '');
        lengthBox.update({ value: lengthIndex(clip.lengthSteps), open: ui.openChoice === 'autoEd|length' });
      }
      snapBox.update({ value: Math.max(0, AUTO_SNAPS.findIndex((s) => s.ticks === ui.auto.snap)), open: ui.openChoice === 'autoEd|snap' });
      api.hover(ui);
      sharp.redraw();
    },
    /**
     * The read-out of where the pointer is, and the hot point (nothing else changed).
     * @param {UiState} ui
     * @returns {void}
     */
    hover(ui) {
      const clip = clipNow();
      const hv = ui.auto.hover;
      let text = '';
      if (clip && hv && view) {
        const d = autoTravel(view.song, defs, clip.target);
        const p = hv.pointId ? clip.points[hv.pointId] : null;
        const tick = p ? p.tick : hv.tick;
        const v = p ? p.value : hv.value;
        text = placeText(tick) + (d ? ' · ' + targetText(view.song, defs, clip.target, autoReal(v, d)) : '');
      }
      W.setText(where, text);
      sharp.redraw();
    },
    /**
     * Where the song is inside the clip (a clip tick, or -1: the line is hidden).
     * @param {number} tick
     * @returns {void}
     */
    playhead(tick) {
      const clip = clipNow();
      if (!clip || tick < 0) { play.hidden = true; return; }
      const size = sharp.size();
      const x = xer(size.w, clip.lengthSteps * TICKS_PER_STEP)(tick);
      play.hidden = false;
      play.style.transform = 'translateX(' + Math.round(x) + 'px)';
    },
  };
  return api;
}
