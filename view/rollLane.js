// The lane under the piano roll: one bar per note, at the note's start, for one per-note value at
// a time, chosen with the tabs in its strip: velocity, chance, repeat, and since song format 9
// pan, release and slide (view/seqLane.js LANES says how each value is read from a note, written
// back and shown as text; the piano roll offers the six that belong to a note). Pan and release
// swing both ways: their bars grow up or down from a middle line (the default). The notes of a chord start together, so their bars are fanned
// out side by side, lowest note first, and each can be told apart and grabbed on its own.
// While notes are picked in the roll, only their bars are bright and can be changed.
// A strip (the tabs, a hint, the value under the pointer) and one canvas, registered as the
// 'rollLane' surface (input/surfaces/rollLane.js gives drags their meaning). It only draws.

import * as W from './widgets/index.js';
import { LANES } from './seqLane.js';
import { BEAT_TICKS, BAR_TICKS } from './patterns.js';

/** The lanes in the order of their tabs. */
export const ROLL_LANE_ORDER = ['vel', 'chance', 'repeat', 'pan', 'release', 'slide'];

/**
 * One note's bar.
 * @typedef {Object} LaneBar
 * @property {string} id       the note
 * @property {number} x        CSS px of the note's start on the canvas
 * @property {number} pitch
 * @property {number} value    0..1, the height
 * @property {boolean} picked  the note is one of the picked ones
 * @property {string} name     what the note is called ("C4", a pad's name)
 */

/**
 * What the lane shows.
 * @typedef {Object} RollLaneState
 * @property {string} kind          a key of LANES
 * @property {LaneBar[]} bars       the notes on screen
 * @property {boolean} anyPicked    notes are picked in the roll (only their bars can be changed)
 * @property {string} color         the track's colour
 * @property {number} keysW         CSS px of the keys column (the lane starts after it)
 * @property {number} scrollX       the first step shown
 * @property {number} zoomX         CSS px per step
 * @property {number} lenTicks      where the pattern ends
 * @property {boolean} [drums]      the instrument is a drum kit (release and slide do nothing on it)
 */

/**
 * @returns {{el: HTMLElement, surface: {name: string, element: HTMLElement, hit: (x: number, y: number) => any},
 *            update: (state: RollLaneState|null) => void, hover: (id: string) => void}}
 */
export function createRollLane() {
  const root = W.el('div', 'roll-lane');
  const strip = W.el('div', 'roll-lane-strip');
  const tabs = W.createTabs({ group: 'rollLane', tabs: ROLL_LANE_ORDER.map((id) => ({ id, label: LANES[id].label })), look: 'line' });
  tabs.el.classList.add('roll-lane-tabs');
  for (const b of tabs.el.querySelectorAll('[data-id]')) {
    const el = /** @type {HTMLElement} */ (b);
    el.dataset.hint = LANES[el.dataset.id || 'vel'].hint + ' Drag a bar to set it, drag across to draw several, right-drag (or Shift + drag) for a straight ramp.';
  }
  const hint = W.el('span', 'roll-lane-hint');
  // The note under the pointer: its name (cut short when long) and its value, in one fixed width,
  // so "Kick" or "Closed hat" moves nothing beside it (item 51).
  const readout = W.el('span', 'roll-lane-value');
  const readName = W.el('span', 'roll-lane-value-name');
  const readNum = W.el('span', 'roll-lane-value-num');
  readout.append(readName, readNum);
  strip.append(tabs.el, hint, readout);
  const wrap = W.el('div', 'roll-lane-wrap');
  const sharp = W.createSharpCanvas('roll-canvas roll-lane-canvas', (c, w, h) => draw(c, w, h));
  sharp.canvas.dataset.hint = 'roll.lane';
  wrap.append(sharp.canvas);
  root.append(strip, wrap);

  /** @type {RollLaneState|null} */
  let shown = null;
  /** The bars as drawn: where each one's stem is. */
  /** @type {{id: string, x: number, value: number, free: boolean, name: string}[]} */
  let stems = [];
  let hoverId = '';

  /**
   * The room a bar may use inside the lane: a little air above the tallest bar and below the base.
   * @param {number} h
   * @returns {{top: number, height: number}}
   */
  function span(h) {
    const top = Math.max(4, Math.round(h * 0.12));
    return { top, height: Math.max(1, h - top - 2) };
  }

  /**
   * Works out where each bar's stem goes: notes that start together are fanned out, lowest first.
   * @param {RollLaneState} s
   * @param {number} stemW
   * @returns {void}
   */
  function place(s, stemW) {
    stems = [];
    const bars = s.bars.slice().sort((a, b) => a.x - b.x || a.pitch - b.pitch);
    for (let i = 0; i < bars.length;) {
      let j = i;
      while (j < bars.length && bars[j].x - bars[i].x < 0.75) j++;
      // The room up to the next note's bar, shared by the notes of this chord.
      const room = j < bars.length ? bars[j].x - bars[i].x : stemW * 8;
      const count = j - i;
      const step = count > 1 ? Math.max(1.5, Math.min(stemW + 2, (room - 1) / count)) : 0;
      for (let k = i; k < j; k++) {
        const b = bars[k];
        stems.push({ id: b.id, x: b.x + (k - i) * step, value: b.value, free: !s.anyPicked || b.picked, name: b.name });
      }
      i = j;
    }
  }

  /**
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function draw(c, w, h) {
    const s = shown;
    stems = [];
    c.fillStyle = W.token('--bg-panel');
    c.fillRect(0, 0, w, h);
    if (!s) return;
    const kind = LANES[s.kind] || LANES.vel;
    const sp = span(h);
    const x0 = s.keysW;
    const ppt = s.zoomX / 24;
    const xOf = (/** @type {number} */ tick) => x0 + (tick / 24 - s.scrollX) * s.zoomX;
    c.fillStyle = W.token('--roll-lane-bg');
    c.fillRect(x0, 0, w - x0, h);
    c.save();
    c.beginPath();
    c.rect(x0, 0, w - x0, h);
    c.clip();
    // The same beats and bars as the notes above, so a bar lines up with its note by eye.
    const first = Math.max(0, Math.floor((s.scrollX * 24) / BEAT_TICKS) * BEAT_TICKS);
    const last = (s.scrollX + (w - x0) / s.zoomX) * 24;
    c.fillStyle = W.token('--roll-beat-alt');
    for (let t = first; t <= last; t += BEAT_TICKS) if ((t / BEAT_TICKS) % 2 === 1) c.fillRect(xOf(t), 0, BEAT_TICKS * ppt, h);
    // Guides: half and full for a smooth value, one line per block for a counted one.
    c.fillStyle = W.token('--roll-lane-guide');
    const lines = kind.blocks || 2;
    for (let i = 0; i < lines; i++) c.fillRect(x0, sp.top + Math.round((sp.height * i) / lines), w - x0, 1);
    // A value that swings both ways: its middle line (the default) is drawn brighter, bars grow from it.
    const midY = kind.mid !== undefined ? sp.top + sp.height - Math.round(sp.height * kind.mid) : -1;
    if (midY >= 0) { c.fillStyle = W.token('--roll-lane-mid'); c.fillRect(x0, midY, w - x0, 1); }
    const barW = W.tokenPx('--roll-bar-line-w', 2);
    c.fillStyle = W.token('--roll-bar-line');
    for (let t = Math.ceil((s.scrollX * 24) / BAR_TICKS) * BAR_TICKS; t <= last; t += BAR_TICKS) c.fillRect(Math.round(xOf(t)) - Math.floor(barW / 2), 0, barW, h);
    const endX = xOf(s.lenTicks);
    if (endX < w) { c.fillStyle = W.token('--shade-past-end'); c.fillRect(Math.max(x0, endX), 0, w - Math.max(x0, endX), h); }

    const stemW = W.tokenPx('--roll-lane-stem-w', 3);
    const capH = W.tokenPx('--roll-lane-cap-h', 2);
    const body = W.tokenNumber('--roll-lane-bar-alpha', 0.6);
    const dim = W.tokenNumber('--roll-lane-dim-alpha', 0.28);
    place(s, stemW);
    // On a kit, release and slide do nothing (a hit plays out whole): their bars are drawn faint.
    const idle = !!s.drums && !!kind.keysOnly;
    // Bars that cannot be changed now first, so the free ones lie on top.
    for (const pass of [false, true]) {
      for (const b of stems) {
        if (b.free !== pass) continue;
        const vy = sp.top + sp.height - Math.max(2, Math.round(sp.height * b.value));
        // A bar from the base (or from the middle line, for a value that swings both ways) to its value.
        const from = midY >= 0 ? midY : sp.top + sp.height;
        const y = Math.min(vy, from);
        const bh = Math.max(midY >= 0 ? 1 : 2, Math.abs(from - vy));
        const hot = b.id === hoverId;
        c.globalAlpha = b.free && !idle ? (hot ? 1 : body) : dim;
        c.fillStyle = s.color;
        c.fillRect(b.x, y, stemW, bh);
        // A counted value reads as stacked blocks: cut the bar where one block ends.
        if (kind.blocks) {
          c.globalAlpha = 1;
          c.fillStyle = W.token('--roll-lane-bg');
          for (let i = 1; i < kind.blocks; i++) {
            const cut = sp.top + sp.height - Math.round((sp.height * i) / kind.blocks);
            if (cut > y) c.fillRect(b.x, cut, stemW, 1);
          }
        }
        // A bright cap, a little wider than the stem, marks the exact height and is the handle.
        c.globalAlpha = b.free && !idle ? 1 : dim;
        c.fillStyle = hot && b.free ? W.token('--text-1') : s.color;
        c.fillRect(b.x - 1.5, vy, stemW + 3, capH);
      }
    }
    c.globalAlpha = 1;
    c.restore();
    // The keys column's end, carried on down.
    c.fillStyle = W.token('--line-2');
    c.fillRect(x0 - 1, 0, 1, h);
  }

  /** Writes the note and value under the pointer into the strip. @returns {void} */
  function drawReadout() {
    const s = shown;
    const kind = s ? LANES[s.kind] : null;
    const b = hoverId ? stems.find((x) => x.id === hoverId) : null;
    W.setText(readName, kind && b ? b.name : '');
    W.setText(readNum, kind && b ? kind.text(b.value) : '');
  }

  /**
   * What is under (x, y) on the lane.
   * @param {number} x
   * @param {number} y
   * @returns {import('../input/surfaces/rollLane.js').RollLaneHit|null}
   */
  function hit(x, y) {
    const s = shown;
    if (!s) return null;
    const sp = span(sharp.size().h);
    const half = W.tokenPx('--roll-lane-stem-w', 3) / 2;
    return {
      lane: s.kind, x,
      value: Math.max(0, Math.min(1, 1 - (y - sp.top) / sp.height)),
      bars: stems.map((b) => ({ id: b.id, x: b.x + half, value: b.value, free: b.free })),
    };
  }

  return {
    el: root,
    surface: { name: 'rollLane', element: sharp.canvas, hit },
    update(state) {
      shown = state;
      const kind = state ? LANES[state.kind] || LANES.vel : LANES.vel;
      tabs.update({ selected: state && LANES[state.kind] ? state.kind : 'vel' });
      const idle = !!state && !!state.drums && !!kind.keysOnly;
      W.setText(hint, idle ? 'Does nothing on a kit' : state && state.anyPicked ? 'Picked notes only' : '');
      hint.dataset.hint = idle
        ? 'A drum hit plays out whole: it has no ' + kind.label.toLowerCase() + '. The values are kept with the notes.'
        : state && state.anyPicked
          ? 'While notes are picked, only their ' + kind.label.toLowerCase() + ' bars can be changed. Click empty space in the roll to let go of them.'
          : '';
      sharp.redraw();
      drawReadout();
    },
    hover(id) {
      if (id === hoverId) return;
      hoverId = id;
      sharp.redraw();
      drawReadout();
    },
  };
}
