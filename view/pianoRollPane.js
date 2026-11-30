// The Piano roll pane: the notes of one pattern (the selected track at the current pattern number)
// on a canvas: piano keys down the side (drum patterns: pad names), a ruler with bars and beats,
// the grid, the notes in the track's colour (picked ones lit), and a velocity lane underneath.
// Pointer meaning lives in input/surfaces/pianoRoll.js and velocity.js; this file draws and answers
// hit(x, y). The playhead is a thin layer over both canvases, moved without repainting the notes.

import * as W from './widgets/index.js';
import { createSharpCanvas } from './widgets/canvas.js';
import { patternAt, lengthAt } from './patterns.js';
import { TICKS_PER_STEP, STEPS_PER_BAR, DRUM_BASE_PITCH } from '../song/song.js';
import { SNAPS } from '../uiState.js';
import { createPresenceLayer } from './presence.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** Which notes of an octave are black keys. */
const BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Pixels from a note's right end that grab its length instead of the note. */
const EDGE = 6;

/** @returns {number} */
function remPx() {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

/**
 * @param {{defs: Defs}} ctx
 */
export function createPianoRollPane(ctx) {
  const pads = ctx.defs.drums.pads;
  const title = W.el('span', 'roll-title');
  const snaps = W.createTabs({ group: 'snap', tabs: SNAPS, look: 'segment' });
  const snapCaption = W.el('span', 'bar-caption', 'Snap');
  const tools = [title, snapCaption, snaps.el];

  const body = W.el('div', 'roll');
  const rollBox = W.el('div', 'roll-main');
  const velBox = W.el('div', 'roll-vel');
  const head = W.el('div', 'play-marker roll-head');
  head.hidden = true;
  const empty = W.el('p', 'empty-note roll-empty', 'Pick a track to write notes for it.');

  /** @type {{song: Song, ui: UiState, trackId: string, drums: boolean, len: number}|null} */
  let view = null;
  let keysW = 40;
  let rulerH = 18;
  /** @type {{id: string, x: number, y: number, w: number, h: number}[]} */
  let rects = [];
  /** @type {{id: string, x: number}[]} */
  let bars = [];

  const roll = createSharpCanvas('roll-canvas', (c, w, h) => drawRoll(c, w, h));
  const vel = createSharpCanvas('roll-canvas', (c, w, h) => drawVel(c, w, h));
  const others = createPresenceLayer();
  rollBox.append(roll.canvas, others.el);
  velBox.append(vel.canvas);
  body.append(rollBox, velBox, head, empty);

  /**
   * @returns {{zoomX: number, rowH: number, scrollX: number, top: number}} the view numbers in use
   */
  function v() {
    const r = /** @type {any} */ (view).ui.roll;
    return { zoomX: r.zoomX, rowH: r.rowH, scrollX: r.scrollX, top: view && view.drums ? r.drumTop : r.scrollY };
  }

  /**
   * The y of the top of a note row.
   * @param {number} pitch
   * @returns {number}
   */
  function yOf(pitch) {
    const n = v();
    const row = view && view.drums ? pitch - DRUM_BASE_PITCH - n.top : n.top - pitch;
    return rulerH + row * n.rowH;
  }

  /**
   * The pitch of the row at y.
   * @param {number} y
   * @returns {number}
   */
  function pitchAt(y) {
    const n = v();
    const row = Math.floor((y - rulerH) / n.rowH);
    if (view && view.drums) return DRUM_BASE_PITCH + Math.max(0, Math.min(pads.length - 1, n.top + row));
    return Math.max(0, Math.min(127, n.top - row));
  }

  /**
   * @param {number} tick
   * @returns {number}
   */
  function xOf(tick) {
    const n = v();
    return keysW + (tick / TICKS_PER_STEP - n.scrollX) * n.zoomX;
  }

  /**
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function drawRoll(c, w, h) {
    rects = [];
    if (!view) return;
    const { song, ui, trackId, drums, len } = view;
    const t = song.tracks[trackId];
    const n = v();
    const p = patternAt(song, trackId, ui.pattern);
    const color = W.token('--track-' + t.color);

    // Rows.
    const rowsShown = Math.ceil((h - rulerH) / n.rowH) + 1;
    for (let i = 0; i < rowsShown; i++) {
      const pitch = drums ? DRUM_BASE_PITCH + n.top + i : n.top - i;
      if (drums ? pitch - DRUM_BASE_PITCH >= pads.length : pitch < 0) break;
      const y = rulerH + i * n.rowH;
      const dark = !drums && BLACK[pitch % 12];
      c.fillStyle = dark ? W.token('--display-bg') : W.token('--bg-inset');
      c.fillRect(keysW, y, w - keysW, n.rowH);
      if (!drums && pitch % 12 === 0) { c.fillStyle = W.token('--display-grid-strong'); c.fillRect(keysW, y + n.rowH - 1, w - keysW, 1); }
      if (drums) { c.fillStyle = W.token('--display-grid'); c.fillRect(keysW, y + n.rowH - 1, w - keysW, 1); }
    }

    // Time grid: steps, beats, bars; past the pattern's end, shaded.
    const firstStep = Math.floor(n.scrollX);
    const lastStep = Math.ceil(n.scrollX + (w - keysW) / n.zoomX);
    for (let s = firstStep; s <= lastStep; s++) {
      const x = Math.round(keysW + (s - n.scrollX) * n.zoomX);
      if (x < keysW) continue;
      const bar = s % STEPS_PER_BAR === 0;
      const beat = s % 4 === 0;
      if (!beat && n.zoomX < 9) continue;
      c.fillStyle = bar ? W.token('--line-3') : beat ? W.token('--display-grid-strong') : W.token('--display-grid');
      c.fillRect(x, rulerH, 1, h - rulerH);
    }
    const endX = xOf(len * TICKS_PER_STEP);
    if (endX < w) { c.fillStyle = W.token('--shade-past-end'); c.fillRect(Math.max(keysW, endX), rulerH, w - Math.max(keysW, endX), h - rulerH); }

    // Notes.
    if (p) {
      for (const note of Object.values(p.notes)) {
        const x = xOf(note.start);
        const y = yOf(note.pitch);
        const nw = Math.max(3, (note.length / TICKS_PER_STEP) * n.zoomX - 1);
        if (x + nw < keysW || x > w || y + n.rowH < rulerH || y > h) continue;
        const sel = ui.roll.sel.has(note.id);
        c.globalAlpha = 0.5 + 0.5 * note.vel;
        c.fillStyle = color;
        c.fillRect(x, y + 1, nw, n.rowH - 2);
        c.globalAlpha = 1;
        if (sel) {
          c.strokeStyle = W.token('--text-1');
          c.lineWidth = 1.5;
          c.strokeRect(x + 0.75, y + 1.75, nw - 1.5, n.rowH - 3.5);
        }
        // The grip for the length: a darker strip at the right end.
        c.fillStyle = W.token('--note-grip');
        c.fillRect(x + nw - Math.min(4, nw / 3), y + 1, Math.min(4, nw / 3), n.rowH - 2);
        // A friend just added this note: a ring in their colour for a moment.
        const fl = ui.noteFlash.get(note.id);
        if (fl && performance.now() - fl.at < 1200) {
          c.strokeStyle = W.token('--track-' + fl.color);
          c.lineWidth = 2;
          c.strokeRect(x - 1.5, y - 0.5, nw + 3, n.rowH + 1);
        }
        rects.push({ id: note.id, x, y, w: nw, h: n.rowH });
      }
    }

    // The selection box.
    if (ui.roll.box) {
      const b = ui.roll.box;
      c.strokeStyle = W.token('--accent');
      c.setLineDash([4, 3]);
      c.lineWidth = 1;
      c.strokeRect(b.x0 + 0.5, b.y0 + 0.5, b.x1 - b.x0, b.y1 - b.y0);
      c.setLineDash([]);
      c.fillStyle = W.token('--accent-fill');
      c.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    }

    // Keys (or pad names) down the side.
    c.fillStyle = W.token('--bg-panel');
    c.fillRect(0, rulerH, keysW, h - rulerH);
    const font = Math.max(9, Math.min(11, n.rowH - 2));
    c.font = '600 ' + font + 'px ' + W.token('--font-ui');
    c.textBaseline = 'middle';
    for (let i = 0; i < rowsShown; i++) {
      const pitch = drums ? DRUM_BASE_PITCH + n.top + i : n.top - i;
      if (drums ? pitch - DRUM_BASE_PITCH >= pads.length : pitch < 0) break;
      const y = rulerH + i * n.rowH;
      if (drums) {
        c.fillStyle = W.token('--bg-raised');
        c.fillRect(0, y + 0.5, keysW - 1, n.rowH - 1);
        c.fillStyle = W.token('--text-2');
        c.textAlign = 'left';
        const pad = pads[pitch - DRUM_BASE_PITCH];
        c.fillText(pad ? pad.name : '', 4, y + n.rowH / 2, keysW - 6);
      } else {
        const black = BLACK[pitch % 12];
        c.fillStyle = black ? W.token('--key-black') : W.token('--key-white');
        c.fillRect(0, y + 0.5, black ? keysW * 0.62 : keysW - 1, n.rowH - 1);
        if (pitch % 12 === 0 && n.rowH >= 9) {
          c.fillStyle = W.token('--key-edge');
          c.textAlign = 'right';
          c.fillText(NOTE_NAMES[0] + (Math.floor(pitch / 12) - 1), keysW - 4, y + n.rowH / 2);
        }
      }
    }

    // Ruler: bar numbers.
    c.fillStyle = W.token('--bg-panel-head');
    c.fillRect(0, 0, w, rulerH);
    c.fillStyle = W.token('--line-1');
    c.fillRect(0, rulerH - 1, w, 1);
    c.fillStyle = W.token('--text-2');
    c.textAlign = 'left';
    c.font = '600 ' + Math.round(rulerH * 0.55) + 'px ' + W.token('--font-ui');
    for (let s = Math.ceil(n.scrollX / STEPS_PER_BAR) * STEPS_PER_BAR; s <= lastStep; s += STEPS_PER_BAR) {
      const x = keysW + (s - n.scrollX) * n.zoomX;
      if (x < keysW) continue;
      c.fillRect(x, rulerH * 0.45, 1, rulerH * 0.55);
      c.fillText(String(s / STEPS_PER_BAR + 1), x + 3, rulerH / 2);
    }
  }

  /**
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function drawVel(c, w, h) {
    bars = [];
    if (!view) return;
    const { song, ui, trackId } = view;
    const t = song.tracks[trackId];
    const p = patternAt(song, trackId, ui.pattern);
    c.fillStyle = W.token('--bg-panel');
    c.fillRect(0, 0, keysW, h);
    c.fillStyle = W.token('--text-3');
    c.font = '600 ' + 10 + 'px ' + W.token('--font-ui');
    c.textBaseline = 'top';
    c.textAlign = 'left';
    c.fillText('VEL', 4, 4);
    c.fillStyle = W.token('--display-grid');
    c.fillRect(keysW, Math.round(h / 2) + 0.5, w - keysW, 1);
    if (!p) return;
    const color = W.token('--track-' + t.color);
    const pad = 3;
    for (const note of Object.values(p.notes)) {
      const x = xOf(note.start);
      if (x < keysW - 2 || x > w) continue;
      const bh = (h - pad * 2) * note.vel;
      c.fillStyle = color;
      c.globalAlpha = ui.roll.sel.size && !ui.roll.sel.has(note.id) ? 0.45 : 1;
      c.fillRect(x, h - pad - bh, 3, bh);
      c.fillRect(x - 2, h - pad - bh, 7, 2);
      c.globalAlpha = 1;
      bars.push({ id: note.id, x: x + 1.5 });
    }
  }

  /**
   * What is under (x, y) on the note canvas.
   * @param {number} x
   * @param {number} y
   * @returns {import('../input/surfaces/pianoRoll.js').RollHit|null}
   */
  function hit(x, y) {
    if (!view) return null;
    const { song, ui, trackId } = view;
    const n = v();
    const p = patternAt(song, trackId, ui.pattern);
    /** @type {Object<string, {start: number, length: number, pitch: number}>} */
    const notes = {};
    if (p) for (const note of Object.values(p.notes)) notes[note.id] = note;
    const tick = Math.max(0, (n.scrollX + (x - keysW) / n.zoomX) * TICKS_PER_STEP);
    const base = { tick, pitch: pitchAt(y), x, y, snap: ui.roll.snap, zoomX: n.zoomX, rowH: n.rowH, rects, notes, sel: ui.roll.sel };
    if (y < rulerH) return Object.assign(base, { part: /** @type {'ruler'} */ ('ruler') });
    if (x < keysW) return Object.assign(base, { part: /** @type {'key'} */ ('key') });
    for (let i = rects.length - 1; i >= 0; i--) {
      const r = rects[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y < r.y + r.h) {
        const end = x >= r.x + r.w - Math.min(EDGE, r.w / 3);
        return Object.assign(base, { part: /** @type {'note'|'noteEnd'} */ (end ? 'noteEnd' : 'note'), id: r.id });
      }
    }
    return Object.assign(base, { part: /** @type {'empty'} */ ('empty') });
  }

  /**
   * What is under (x, y) on the velocity lane.
   * @param {number} x
   * @param {number} y
   * @returns {import('../input/surfaces/velocity.js').VelHit|null}
   */
  function velHit(x, y) {
    if (!view) return null;
    const { h } = vel.size();
    return { x, v: Math.max(0, Math.min(1, (h - 3 - y) / Math.max(1, h - 6))), bars };
  }

  return {
    tools,
    el: body,
    surfaces: [
      { name: 'pianoRoll', element: roll.canvas, hit },
      { name: 'velocity', element: vel.canvas, hit: velHit },
    ],
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    update(song, ui) {
      const t = song.tracks[ui.selectedTrack];
      snaps.update({ selected: String(ui.roll.snap) });
      if (!t) {
        view = null;
        empty.hidden = false;
        W.setText(title, '');
        roll.redraw();
        vel.redraw();
        return;
      }
      empty.hidden = true;
      const rem = remPx();
      keysW = Math.round((t.kind === 'drums' ? 5.2 : 2.8) * rem);
      rulerH = Math.round(1.3 * rem);
      view = { song, ui, trackId: t.id, drums: t.kind === 'drums', len: lengthAt(song, ui.pattern, ui.patternLen) };
      W.setText(title, t.name + ' · Pattern ' + (ui.pattern + 1));
      title.style.setProperty('--track-color', 'var(--track-' + t.color + ')');
      roll.redraw();
      vel.redraw();
    },
    /**
     * What is under the pointer changed (nothing else did).
     * @param {UiState} ui
     * @returns {void}
     */
    hover(ui) { void ui; },
    /**
     * Other players' pointers on this pattern.
     * @param {{id: string, name: string, color: number, step: number, row: number}[]} list
     * @returns {void}
     */
    presence(list) {
      if (!view) { others.update([]); return; }
      const w = rollBox.clientWidth;
      const h = rollBox.clientHeight;
      others.update(list.map((p) => ({ id: p.id, name: p.name, color: p.color, x: xOf(p.step * TICKS_PER_STEP), y: yOf(p.row) + v().rowH / 2 }))
        .filter((d) => d.x >= keysW && d.x <= w && d.y >= rulerH && d.y <= h));
    },
    /**
     * The playhead, in steps from the pattern start (null hides it).
     * @param {number|null} step
     * @returns {void}
     */
    playhead(step) {
      if (step === null || !view) { head.hidden = true; return; }
      const x = keysW + (step - view.ui.roll.scrollX) * view.ui.roll.zoomX;
      if (x < keysW || x > body.clientWidth) { head.hidden = true; return; }
      head.hidden = false;
      head.style.transform = 'translateX(' + x + 'px)';
    },
  };
}
