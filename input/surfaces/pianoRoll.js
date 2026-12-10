// What the pointer means on the piano roll.
//
// On a note (with any tool):
//   press                      pick it (Ctrl or Shift + click adds it to, or takes it from, the picked ones)
//   drag its middle            move the picked notes in time and pitch
//   drag its left or right end change where the picked notes start, or how long they are
//   right press, right-drag    rub out: the note under the pointer, and every note the drag passes
// On empty space:
//   Draw tool   press          put a note there (it takes the length of the last note touched); keep
//                              the button down and drag to move the new note before letting go.
//                              While notes are picked, the press only lets go of them: no note is put in.
//   Paint tool  press and drag lay notes one after another along the way (same rule while notes are picked)
//   Select tool drag           a box: the notes in it become the picked ones (Shift: added to them);
//                              a press without a drag lets go of the picked notes
//   Ctrl + drag (any tool)     the same box
//   Shift + drag (any tool)    a box that adds to the picked notes (a Shift or Ctrl click never puts a note in)
// Everywhere:
//   Alt while dragging         ignore the snap (move, resize and draw freely)
//   press a key at the side    hear that note (drag along the keys to run over them)
//   click the ruler            set where Play starts in the pattern; drag the ruler to scroll sideways
//   middle-drag                scroll both ways
//   wheel                      scroll up and down; Shift + wheel sideways; Ctrl + wheel zooms in time
//                              at the pointer; Alt + wheel (or Ctrl + Shift + wheel) makes the rows
//                              taller or shorter
//   Escape during a drag       puts everything back (inside the same undo step)
//
// The view's hit(x, y) returns a RollHit (below). Moves and resizes are sent relative to where
// the notes were when the drag began (origin), so the app can make each move one exact edit. One
// whole drag is one undo step (one gesture string).

import {
  ACTION_ROLL_ADD, ACTION_ROLL_SELECT, ACTION_ROLL_BOX, ACTION_ROLL_MOVE, ACTION_ROLL_RESIZE,
  ACTION_ROLL_RESIZE_START, ACTION_ROLL_REMOVE, ACTION_ROLL_PAINT, ACTION_ROLL_PLAY_FROM,
  ACTION_NOTE_ON, ACTION_NOTE_OFF, ACTION_VIEW_CHANGE, ACTION_POINTER_AT, ACTION_SURFACE_HOVER,
} from '../actions.js';

/**
 * @typedef {Object} RollHit
 * @property {'note'|'noteStart'|'noteEnd'|'empty'|'key'|'ruler'|'none'} part
 * @property {string} [id]             the note under the pointer
 * @property {number} tick             time under the pointer, in ticks from the pattern start (>= 0)
 * @property {number} pitch            the row under the pointer (a pitch; drums: 36 + pad)
 * @property {number} x
 * @property {number} y
 * @property {number} snap             ticks (1 = off)
 * @property {number} zoomX            CSS px per step
 * @property {number} rowH             CSS px per row
 * @property {number} areaH            CSS px of the note rows on screen (for keeping the scroll in range)
 * @property {number} rowsAbove        how many rows (with fractions) lie between the top row and the pointer
 * @property {'draw'|'paint'|'select'} tool
 * @property {{id: string, x: number, y: number, w: number, h: number}[]} rects   the notes on screen
 * @property {Object<string, {start: number, length: number, pitch: number}>} notes
 * @property {Set<string>} sel         the picked notes
 * @property {string[]} fresh          the notes the press in progress has just drawn
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/** Ticks in one step. */
const TPS = 24;
/** How much of the wheel's pixels become scrolling (a notch is about 100 px). */
const WHEEL_X = 0.3;
const WHEEL_Y = 0.4;
/** Zoom per wheel pixel: one notch (about 100 px) is 15% in or out; a trackpad's small steps add up the same. */
const ZOOM_PER_PX = Math.log(1.15) / 100;
/** Pixels the pointer must move before a press becomes a drag. */
const DRAG_PX = 3;
/** A resize starts sooner: grabbing an end already says what is wanted. */
const RESIZE_PX = 2;
/** A right-drag tests a point every so many pixels, so a fast drag skips no note. */
const ERASE_STEP = 4;

/**
 * Rounds a tick distance to the snap.
 * @param {number} ticks
 * @param {number} snap
 * @returns {number}
 */
function snapDelta(ticks, snap) {
  return Math.round(ticks / snap) * snap;
}

/**
 * Tells the room where this player points (in steps and rows, so it lands right on every screen),
 * only when it moved by a quarter step or a row.
 * @param {SurfaceContext} ctx
 * @param {string} surface
 * @param {{step: number, row: number, trackId?: string, pad?: number}|null} at
 * @returns {void}
 */
export function pointerAt(ctx, surface, at) {
  const last = ctx.state.at;
  if (!at) { if (last) { ctx.state.at = null; ctx.emit(ACTION_POINTER_AT, { surface, step: -1, row: -1 }); } return; }
  if (last && Math.abs(last.step - at.step) < 0.25 && last.row === at.row && last.trackId === at.trackId && last.pad === at.pad) return;
  ctx.state.at = at;
  ctx.emit(ACTION_POINTER_AT, Object.assign({ surface }, at));
}

/**
 * Tells the view what is under the pointer (for the cursor, the lit row and key, the outline of
 * the note pointed at, and the picture of the note a press would draw), only when it changed.
 * @param {SurfaceContext} ctx
 * @param {RollHit|null} h
 * @returns {void}
 */
function showHover(ctx, h) {
  const on = h && h.part !== 'none' ? h : null;
  const start = on ? Math.floor(on.tick / on.snap) * on.snap : 0;
  const key = on ? on.part + '|' + (on.id || '') + '|' + on.pitch + '|' + start : '';
  if (key === (ctx.state.hoverKey || '')) return;
  ctx.state.hoverKey = key;
  ctx.emit(ACTION_SURFACE_HOVER, { surface: 'pianoRoll', target: on ? { part: on.part, id: on.id || '', pitch: on.pitch, start } : null });
}

/**
 * The notes a drag works on, as they are now.
 * @param {RollHit} h
 * @param {string[]} ids
 * @returns {{id: string, start: number, pitch: number, length: number}[]}
 */
function originOf(h, ids) {
  return ids.filter((n) => h.notes[n]).map((n) => ({ id: n, start: h.notes[n].start, pitch: h.notes[n].pitch, length: h.notes[n].length }));
}

/**
 * The note whose box holds a point, topmost first (the last drawn).
 * @param {{id: string, x: number, y: number, w: number, h: number}[]} rects
 * @param {number} x
 * @param {number} y
 * @returns {string}  its id, or ''
 */
function noteAt(rects, x, y) {
  for (let i = rects.length - 1; i >= 0; i--) {
    const r = rects[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y < r.y + r.h) return r.id;
  }
  return '';
}

/**
 * Sends the drag's current state: a move, or a resize at either end.
 * @param {SurfaceContext} ctx
 * @param {any} d
 * @param {'start'|'move'|'end'} phase
 * @param {number} dTicks
 * @param {number} dPitch
 * @returns {void}
 */
function sendDrag(ctx, d, phase, dTicks, dPitch) {
  if (d.kind === 'move') ctx.emit(ACTION_ROLL_MOVE, { origin: d.origin, dStart: dTicks, dPitch, phase, gesture: d.gesture });
  else if (d.kind === 'resizeEnd') ctx.emit(ACTION_ROLL_RESIZE, { origin: d.origin, dLength: dTicks, free: !!d.free, phase, gesture: d.gesture });
  else ctx.emit(ACTION_ROLL_RESIZE_START, { origin: d.origin, dStart: dTicks, free: !!d.free, phase, gesture: d.gesture });
}

/**
 * A scroll or zoom of the roll.
 * @param {SurfaceContext} ctx
 * @param {RollHit} h
 * @param {Object<string, number>} change   any of dx (steps), dy (rows), zoom, anchor (step), zoomY
 * @returns {void}
 */
function view(ctx, h, change) {
  ctx.emit(ACTION_VIEW_CHANGE, Object.assign({ view: 'roll', dx: 0, dy: 0, zoom: 1, anchor: 0, zoomY: 1, anchorPitch: h.pitch, rowsAbove: h.rowsAbove, areaH: h.areaH }, change));
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const pianoRollHandler = {
  press(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h || h.part === 'none') return;
    const add = ctx.mods.shift || ctx.mods.ctrl;
    if (h.part === 'key') {
      ctx.state.drag = { kind: 'key', pitch: h.pitch };
      ctx.emit(ACTION_NOTE_ON, { pitch: h.pitch, vel: 0.8, via: 'pointer', exact: true });
      return;
    }
    if (h.part === 'ruler') {
      ctx.state.drag = { kind: 'ruler', x0: h.x, lastX: h.x, tick: h.tick, snap: h.snap, moved: false };
      return;
    }
    if (h.part === 'empty') {
      if (ctx.mods.ctrl || ctx.mods.shift || h.tool === 'select') {
        // A box to pick notes. Shift keeps the ones already picked.
        ctx.state.drag = { kind: 'box', x0: h.x, y0: h.y, moved: false, add: ctx.mods.shift, ids: [] };
        return;
      }
      // While notes are picked, a press on empty space only lets go of them. So a click "away"
      // never drops a note nobody asked for.
      if (h.sel.size) {
        ctx.emit(ACTION_ROLL_SELECT, { ids: [], add: false });
        return;
      }
      const gesture = ctx.newGesture();
      if (h.tool === 'paint') {
        ctx.state.drag = { kind: 'paint', gesture };
        ctx.emit(ACTION_ROLL_PAINT, { pitch: h.pitch, tick: h.tick, phase: 'start', gesture });
        return;
      }
      // Draw: the note is there at once; dragging on moves it, and the two are one undo step.
      const start = ctx.mods.alt ? Math.round(h.tick) : Math.floor(h.tick / h.snap) * h.snap;
      ctx.emit(ACTION_ROLL_ADD, { pitch: h.pitch, start, gesture });
      ctx.state.drag = { kind: 'move', x0: h.x, y0: h.y, zoomX: h.zoomX, rowH: h.rowH, snap: h.snap, origin: null, gesture, moved: false, toggle: '', last: 0, lastP: 0, fresh: true };
      return;
    }
    // A note: its middle moves, its ends resize.
    const id = /** @type {string} */ (h.id);
    const selected = h.sel.has(id);
    if (!selected && !add) ctx.emit(ACTION_ROLL_SELECT, { ids: [id], add: false });
    // What the drag works on: the picked notes when the note is one of them, else this note.
    const ids = selected ? [...h.sel] : (add ? [...h.sel, id] : [id]);
    const grab = h.notes[id];
    ctx.state.drag = {
      kind: h.part === 'noteEnd' ? 'resizeEnd' : h.part === 'noteStart' ? 'resizeStart' : 'move',
      x0: h.x, y0: h.y, zoomX: h.zoomX, rowH: h.rowH, snap: h.snap,
      origin: originOf(h, ids), grab: grab ? { start: grab.start, end: grab.start + grab.length } : null,
      gesture: '', moved: false, toggle: add ? id : '', last: 0, lastP: 0,
    };
  },

  move(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    const d = ctx.state.drag;
    if (!d || !h) return;
    if (d.kind === 'ruler') {
      if (!d.moved && Math.abs(h.x - d.x0) < DRAG_PX) return;
      d.moved = true;
      const dx = h.x - d.lastX;
      d.lastX = h.x;
      if (dx) view(ctx, h, { dx: -dx / h.zoomX });
      return;
    }
    if (d.kind === 'key') {
      // Running over the keys: each new key sounds as the last one stops.
      if (h.pitch === d.pitch) return;
      ctx.emit(ACTION_NOTE_OFF, { pitch: d.pitch, via: 'pointer', exact: true });
      d.pitch = h.pitch;
      ctx.emit(ACTION_NOTE_ON, { pitch: h.pitch, vel: 0.8, via: 'pointer', exact: true });
      return;
    }
    if (d.kind === 'paint') {
      ctx.emit(ACTION_ROLL_PAINT, { pitch: h.pitch, tick: h.tick, phase: 'move', gesture: d.gesture });
      return;
    }
    const resize = d.kind === 'resizeEnd' || d.kind === 'resizeStart';
    const slack = resize ? RESIZE_PX : DRAG_PX;
    if (!d.moved && Math.abs(h.x - d.x0) < slack && (resize || Math.abs(h.y - d.y0) < slack)) return;
    const first = !d.moved;
    d.moved = true;
    if (d.kind === 'box') {
      const box = { x0: Math.min(d.x0, h.x), y0: Math.min(d.y0, h.y), x1: Math.max(d.x0, h.x), y1: Math.max(d.y0, h.y) };
      d.ids = h.rects.filter((r) => r.x < box.x1 && r.x + r.w > box.x0 && r.y < box.y1 && r.y + r.h > box.y0).map((r) => r.id);
      ctx.emit(ACTION_ROLL_BOX, { box });
      return;
    }
    if (first && !d.fresh) d.gesture = ctx.newGesture();
    // A note just drawn: the drag moves it (the app says which notes the press drew).
    if (!d.origin) d.origin = originOf(h, h.fresh);
    if (!d.origin.length) return;
    const phase = first ? 'start' : 'move';
    const raw = ((h.x - d.x0) / d.zoomX) * TPS;
    const free = ctx.mods.alt || d.snap <= 1;
    d.free = free;
    if (d.kind === 'move') {
      const dTicks = free ? Math.round(raw) : snapDelta(raw, d.snap);
      const dPitch = Math.round((d.y0 - h.y) / d.rowH);
      if (!first && dTicks === d.last && dPitch === d.lastP) return;
      d.last = dTicks;
      d.lastP = dPitch;
      sendDrag(ctx, d, phase, dTicks, dPitch);
      return;
    }
    // A resize: the end that was grabbed goes to the grid line nearest the pointer; the other
    // picked notes change by the same amount.
    const edge = d.grab ? (d.kind === 'resizeEnd' ? d.grab.end : d.grab.start) : 0;
    const dTicks = (free ? Math.round(edge + raw) : snapDelta(edge + raw, d.snap)) - edge;
    if (!first && dTicks === d.last) return;
    d.last = dTicks;
    sendDrag(ctx, d, phase, dTicks, 0);
  },

  release(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (!d) return;
    if (d.kind === 'key') { ctx.emit(ACTION_NOTE_OFF, { pitch: d.pitch, via: 'pointer', exact: true }); return; }
    if (d.kind === 'ruler') {
      // A click (no drag): Play starts here, on the grid line at or before the pointer.
      if (!d.moved) {
        const grid = d.snap >= TPS && d.snap % TPS === 0 ? d.snap : TPS;
        ctx.emit(ACTION_ROLL_PLAY_FROM, { step: (Math.floor(d.tick / grid) * grid) / TPS });
      }
      return;
    }
    if (d.kind === 'paint') { ctx.emit(ACTION_ROLL_PAINT, { pitch: -1, tick: 0, phase: 'end', gesture: d.gesture }); return; }
    if (d.kind === 'box') {
      if (d.moved) {
        ctx.emit(ACTION_ROLL_SELECT, { ids: d.ids, add: d.add });
        ctx.emit(ACTION_ROLL_BOX, { box: null });
      } else if (!d.add) {
        ctx.emit(ACTION_ROLL_SELECT, { ids: [], add: false });
      }
      return;
    }
    if (d.moved && d.origin && d.origin.length) sendDrag(ctx, d, 'end', d.last, d.lastP);
    else if (d.fresh) ctx.emit(ACTION_ROLL_MOVE, { origin: [], dStart: 0, dPitch: 0, phase: 'end', gesture: d.gesture });
    else if (d.toggle) ctx.emit(ACTION_ROLL_SELECT, { ids: [d.toggle], toggle: true });
  },

  cancel(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (!d) return;
    if (d.kind === 'key') ctx.emit(ACTION_NOTE_OFF, { pitch: d.pitch, via: 'pointer', exact: true });
    if (d.kind === 'box' && d.moved) ctx.emit(ACTION_ROLL_BOX, { box: null });
    if (d.kind === 'paint') ctx.emit(ACTION_ROLL_PAINT, { pitch: -1, tick: 0, phase: 'end', gesture: d.gesture });
    // Escape mid-drag puts the notes back where they were, inside the same undo step.
    if (d.moved && d.origin && d.origin.length && (d.kind === 'move' || d.kind === 'resizeEnd' || d.kind === 'resizeStart')) sendDrag(ctx, d, 'end', 0, 0);
    else if (d.fresh) ctx.emit(ACTION_ROLL_MOVE, { origin: [], dStart: 0, dPitch: 0, phase: 'end', gesture: d.gesture });
  },

  secondaryPress(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    ctx.state.erase = null;
    if (!h || h.part === 'none' || h.part === 'key' || h.part === 'ruler') return;
    const e = { gesture: ctx.newGesture(), x: h.x, y: h.y, gone: new Set() };
    ctx.state.erase = e;
    if (h.id) { e.gone.add(h.id); ctx.emit(ACTION_ROLL_REMOVE, { ids: [h.id], gesture: e.gesture }); }
  },

  secondaryMove(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    const e = ctx.state.erase;
    if (!e || !h) return;
    // Every note the pointer passed since the last move, not only the one it is on now.
    const dist = Math.hypot(h.x - e.x, h.y - e.y);
    const n = Math.max(1, Math.ceil(dist / ERASE_STEP));
    /** @type {string[]} */
    const ids = [];
    for (let i = 1; i <= n; i++) {
      const id = noteAt(h.rects, e.x + ((h.x - e.x) * i) / n, e.y + ((h.y - e.y) * i) / n);
      if (id && !e.gone.has(id)) { e.gone.add(id); ids.push(id); }
    }
    e.x = h.x;
    e.y = h.y;
    if (ids.length) ctx.emit(ACTION_ROLL_REMOVE, { ids, gesture: e.gesture });
  },

  secondaryRelease(ctx) { ctx.state.erase = null; },

  hover(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    showHover(ctx, h);
    pointerAt(ctx, 'pianoRoll', h && h.part !== 'none' && h.part !== 'ruler' && h.part !== 'key' ? { step: h.tick / TPS, row: h.pitch } : null);
  },

  wheel(ctx, hit, w) {
    const h = /** @type {RollHit|null} */ (hit);
    if (!h) return;
    // Shift turns a wheel sideways in some browsers, so take whichever way it moved.
    const turn = Math.abs(w.dy) >= Math.abs(w.dx) ? w.dy : w.dx;
    if (w.alt || (w.ctrl && w.shift)) {
      view(ctx, h, { zoomY: Math.exp(-turn * ZOOM_PER_PX) });
      return;
    }
    // Ctrl, or the wheel over the ruler (item 75, no key needed): zoom in time round the pointer.
    if (w.ctrl || h.part === 'ruler') {
      view(ctx, h, { zoom: Math.exp(-turn * ZOOM_PER_PX), anchor: h.tick / TPS });
      return;
    }
    const sideways = w.shift ? turn : w.dx;
    const upDown = w.shift ? 0 : w.dy;
    // A wheel notch (about 100 px) moves about three rows, or a beat and a half sideways.
    view(ctx, h, { dx: (sideways / h.zoomX) * WHEEL_X, dy: (-upDown / h.rowH) * WHEEL_Y });
  },

  pan(ctx, hit, d) {
    const h = /** @type {RollHit|null} */ (hit);
    if (!h) return;
    // The notes follow the hand.
    view(ctx, h, { dx: -d.dx / h.zoomX, dy: d.dy / h.rowH });
  },
};
