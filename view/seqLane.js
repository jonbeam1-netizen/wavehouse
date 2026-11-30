// The lane under the sequencer's grid: one bar per step that has a hit, for the picked pad row.
// Today the bars are velocities; LANES below is where another per-step value gets its name, how it
// is read from a hit and how it is written as text, so the same lane can show it later.
// A head cell (which value, which row, the value under the pointer) and one canvas, registered as
// the 'seqLane' surface (input/surfaces/seqLane.js gives drags their meaning). It only draws.

import * as W from './widgets/index.js';

/** @typedef {import('../song/song.js').Track} Track */

/**
 * A per-step value the lane can show.
 * @typedef {Object} LaneKind
 * @property {string} label
 * @property {string} hint                    what a drag does, for the tooltip
 * @property {(value: number) => string} text  the value in words (0..1 in)
 */

/** @type {Object<string, LaneKind>} */
export const LANES = {
  vel: {
    label: 'Velocity',
    hint: 'Drag a bar to set how hard that hit plays. Drag across to draw several. Right-drag (or Shift + drag) draws a straight ramp.',
    text: (value) => Math.round(value * 100) + '%',
  },
};

/**
 * What the lane shows.
 * @typedef {Object} LaneState
 * @property {string} kind                    a key of LANES
 * @property {Track|null} track               the picked row's track, or null when no row is picked
 * @property {number} pad
 * @property {string} padName
 * @property {Map<number, number>|null} values   step -> value (0..1) for the steps with a hit
 * @property {number} steps                   steps shown
 * @property {number} own                     steps of the track's own pattern (bars past it are dimmed)
 * @property {number} cell                    CSS px per step
 * @property {boolean} quiet                  the track is muted (or not the soloed one)
 */

/**
 * @returns {{head: HTMLElement, wrap: HTMLElement, marker: HTMLElement,
 *            surface: {name: string, element: HTMLElement, hit: (x: number, y: number) => any},
 *            update: (state: LaneState) => void, hover: (step: number|null) => void}}
 */
export function createSeqLane() {
  const head = W.el('div', 'seq-lane-head');
  const title = W.el('span', 'seq-lane-title');
  const rowName = W.el('span', 'seq-lane-row');
  const readout = W.el('span', 'seq-lane-value');
  // Two lines, so it still fits when a short pane makes the lane low: what the lane shows and the
  // value under the pointer, then the row it belongs to.
  const first = W.el('div', 'seq-lane-line');
  first.append(title, readout);
  head.append(first, rowName);

  const wrap = W.el('div', 'seq-lanewrap');
  const sharp = W.createSharpCanvas('seq-lane-canvas', (c, w, h) => draw(c, w, h));
  const marker = W.el('div', 'play-marker seq-marker');
  marker.hidden = true;
  wrap.append(sharp.canvas, marker);

  /** @type {LaneState|null} */
  let shown = null;
  /** @type {number|null} */
  let hoverStep = null;

  /**
   * The room a bar may use inside the lane: a little air above the tallest bar and below the base.
   * @param {number} h
   * @returns {{top: number, height: number}}
   */
  function span(h) {
    const top = Math.max(3, Math.round(h * 0.1));
    const bottom = 2;
    return { top, height: Math.max(1, h - top - bottom) };
  }

  /**
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function draw(c, w, h) {
    const s = shown;
    if (!s) return;
    const cell = s.cell;
    const gap = W.tokenPx('--seq-step-gap', 2);
    const sp = span(h);
    c.fillStyle = W.token('--seq-lane-bg');
    c.fillRect(0, 0, w, h);
    // The same beat groups as the grid above, so a bar lines up with its step by eye.
    c.fillStyle = W.token('--seq-lane-alt');
    for (let g = 1; g * 4 < s.steps; g += 2) c.fillRect(g * 4 * cell, 0, Math.min(4, s.steps - g * 4) * cell, h);
    // Guides at half and full.
    c.fillStyle = W.token('--seq-lane-guide');
    c.fillRect(0, sp.top, s.steps * cell, 1);
    c.fillRect(0, sp.top + Math.round(sp.height / 2), s.steps * cell, 1);
    const barW = W.tokenPx('--seq-bar-line-w', 2);
    c.fillStyle = W.token('--seq-bar-line');
    for (let st = 16; st < s.steps; st += 16) c.fillRect(st * cell - Math.floor(barW / 2), 0, barW, h);
    if (!s.track || !s.values) return;
    const color = W.token('--track-' + s.track.color);
    const quiet = W.tokenNumber('--seq-quiet-alpha', 0.4);
    const body = W.tokenNumber('--seq-lane-bar-alpha', 0.55);
    for (const [step, value] of s.values) {
      if (step >= s.steps) continue;
      const x = step * cell + gap;
      const bw = Math.max(2, cell - gap * 2);
      const bh = Math.max(2, Math.round(sp.height * value));
      const y = sp.top + sp.height - bh;
      const dim = s.quiet || step >= s.own ? quiet : 1;
      const hot = step === hoverStep;
      c.globalAlpha = dim * (hot ? 1 : body);
      c.fillStyle = color;
      c.fillRect(x, y, bw, bh);
      // A bright cap marks the exact height.
      c.globalAlpha = dim;
      c.fillStyle = hot ? W.token('--text-1') : color;
      c.fillRect(x, y, bw, 2);
    }
    c.globalAlpha = 1;
  }

  /** Writes the value under the pointer into the head. @returns {void} */
  function drawReadout() {
    const s = shown;
    const kind = s ? LANES[s.kind] : null;
    const v = s && s.values && hoverStep !== null ? s.values.get(hoverStep) : undefined;
    W.setText(readout, kind && v !== undefined ? kind.text(v) : '');
  }

  /**
   * What is under (x, y) on the lane.
   * @param {number} x
   * @param {number} y
   * @returns {import('../input/surfaces/seqLane.js').LaneHit|null}
   */
  function hit(x, y) {
    const s = shown;
    if (!s || !s.track || !s.values) return null;
    const sp = span(sharp.size().h);
    /** @type {Object<number, number>} */
    const values = {};
    for (const [step, value] of s.values) values[step] = value;
    return {
      lane: s.kind, trackId: s.track.id, pad: s.pad,
      step: Math.max(0, Math.min(s.steps - 1, Math.floor(x / s.cell))),
      value: Math.max(0, Math.min(1, 1 - (y - sp.top) / sp.height)),
      values,
    };
  }

  return {
    head,
    wrap,
    marker,
    surface: { name: 'seqLane', element: sharp.canvas, hit },
    update(state) {
      shown = state;
      const kind = LANES[state.kind] || LANES.vel;
      W.setText(title, kind.label);
      W.setText(rowName, state.track ? state.padName : 'Pick a drum row');
      W.setClass(head, 'is-empty', !state.track);
      head.title = state.track ? kind.label + ' of ' + state.padName + '. ' + kind.hint : 'Click a step or a pad name: the lane shows that row.';
      head.style.setProperty('--track-color', state.track ? 'var(--track-' + state.track.color + ')' : 'transparent');
      sharp.canvas.style.width = state.steps * state.cell + 'px';
      drawReadout();
      sharp.redraw();
    },
    hover(step) {
      if (step === hoverStep) return;
      hoverStep = step;
      drawReadout();
      sharp.redraw();
    },
  };
}
