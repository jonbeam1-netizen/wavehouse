// What the pointer means on the piano roll:
//   press empty space          add a note there (snapped; it takes the length of the last note touched);
//                              keep the button down and drag to move the new note (one undo step)
//   Shift or Ctrl + drag on empty space   draw a box: the notes in it are added to the selection
//   press a note               select it (Shift or Ctrl click adds it to or takes it from the selection)
//   drag a note                move the selection in time and pitch (snapped)
//   drag a note's right edge   change the length of the selection
//   right-click a note         remove it
//   press a key at the side    hear that note
//   drag on the ruler          scroll sideways
//   wheel                      scroll up and down; Shift + wheel sideways; Ctrl + wheel zooms in time
//
// The view's hit(x, y) returns a RollHit (below). Moves and resizes are sent relative to where
// the notes were when the drag began (origin), so app.js can make each move one exact edit.

import {
  ACTION_ROLL_ADD, ACTION_ROLL_SELECT, ACTION_ROLL_BOX, ACTION_ROLL_MOVE, ACTION_ROLL_RESIZE,
  ACTION_ROLL_REMOVE, ACTION_NOTE_ON, ACTION_NOTE_OFF, ACTION_VIEW_CHANGE, ACTION_POINTER_AT,
} from '../actions.js';

/**
 * @typedef {Object} RollHit
 * @property {'note'|'noteEnd'|'empty'|'key'|'ruler'|'none'} part
 * @property {string} [id]             the note under the pointer
 * @property {number} tick             time under the pointer, in ticks from the pattern start (>= 0)
 * @property {number} pitch            the row under the pointer (a pitch; drums: 36 + pad)
 * @property {number} x
 * @property {number} y
 * @property {number} snap             ticks
 * @property {number} zoomX            CSS px per step
 * @property {number} rowH             CSS px per row
 * @property {{id: string, x: number, y: number, w: number, h: number}[]} rects   the notes on screen
 * @property {Object<string, {start: number, length: number, pitch: number}>} notes
 * @property {Set<string>} sel
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/** Ticks in one step. */
const TPS = 24;
/** How much of the wheel's pixels become scrolling (a notch is about 100 px). */
const WHEEL_X = 0.3;
const WHEEL_Y = 0.4;
/** Pixels the pointer must move before a press becomes a drag. */
const DRAG_PX = 3;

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
      ctx.state.drag = { kind: 'pan', lastX: h.x };
      return;
    }
    if (h.part === 'empty') {
      if (add) {
        // Shift or Ctrl on empty space: draw a box to pick notes.
        ctx.state.drag = { kind: 'empty', x0: h.x, y0: h.y, tick: h.tick, pitch: h.pitch, snap: h.snap, moved: false, add, ids: [] };
        return;
      }
      // A press on empty space puts a note there at once; dragging on moves the new note, and the
      // two are one undo step (the same gesture).
      const gesture = ctx.newGesture();
      ctx.emit(ACTION_ROLL_ADD, { pitch: h.pitch, start: Math.floor(h.tick / h.snap) * h.snap, gesture });
      ctx.state.drag = { kind: 'move', x0: h.x, y0: h.y, zoomX: h.zoomX, rowH: h.rowH, snap: h.snap, origin: null, gesture, moved: false, toggle: '', last: 0, lastP: 0, fresh: true };
      return;
    }
    const id = /** @type {string} */ (h.id);
    const selected = h.sel.has(id);
    if (!selected && !add) ctx.emit(ACTION_ROLL_SELECT, { ids: [id], add: false });
    // What moves: the whole selection when the note is part of it, else this note.
    const ids = selected ? [...h.sel] : (add ? [...h.sel, id] : [id]);
    const origin = ids.filter((n) => h.notes[n]).map((n) => ({ id: n, start: h.notes[n].start, pitch: h.notes[n].pitch, length: h.notes[n].length }));
    ctx.state.drag = {
      kind: h.part === 'noteEnd' ? 'resize' : 'move', x0: h.x, y0: h.y, zoomX: h.zoomX, rowH: h.rowH, snap: h.snap,
      origin, gesture: '', moved: false, toggle: add ? id : '', last: 0, lastP: 0,
    };
  },

  move(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    const d = ctx.state.drag;
    if (!d || !h) return;
    if (d.kind === 'pan') {
      const dx = h.x - d.lastX;
      d.lastX = h.x;
      if (dx) ctx.emit(ACTION_VIEW_CHANGE, { view: 'roll', dx: -dx / h.zoomX, dy: 0, zoom: 1, anchor: 0 });
      return;
    }
    if (d.kind === 'key') return;
    if (!d.moved && Math.abs(h.x - d.x0) < DRAG_PX && Math.abs(h.y - d.y0) < DRAG_PX) return;
    const first = !d.moved;
    d.moved = true;
    if (d.kind === 'empty') {
      const box = { x0: Math.min(d.x0, h.x), y0: Math.min(d.y0, h.y), x1: Math.max(d.x0, h.x), y1: Math.max(d.y0, h.y) };
      d.ids = h.rects.filter((r) => r.x < box.x1 && r.x + r.w > box.x0 && r.y < box.y1 && r.y + r.h > box.y0).map((r) => r.id);
      ctx.emit(ACTION_ROLL_BOX, { box });
      return;
    }
    if (first && !d.fresh) d.gesture = ctx.newGesture();
    // A note just put in: it is the picked one now (app.js picks a new note).
    if (!d.origin) d.origin = [...h.sel].filter((n) => h.notes[n]).map((n) => ({ id: n, start: h.notes[n].start, pitch: h.notes[n].pitch, length: h.notes[n].length }));
    if (!d.origin.length) return;
    const phase = first ? 'start' : 'move';
    const dTicks = snapDelta(((h.x - d.x0) / d.zoomX) * TPS, d.snap);
    if (d.kind === 'move') {
      const dPitch = Math.round((d.y0 - h.y) / d.rowH);
      if (!first && dTicks === d.last && dPitch === d.lastP) return;
      d.last = dTicks;
      d.lastP = dPitch;
      ctx.emit(ACTION_ROLL_MOVE, { origin: d.origin, dStart: dTicks, dPitch, phase, gesture: d.gesture });
    } else {
      if (!first && dTicks === d.last) return;
      d.last = dTicks;
      ctx.emit(ACTION_ROLL_RESIZE, { origin: d.origin, dLength: dTicks, phase, gesture: d.gesture });
    }
  },

  release(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (!d) return;
    if (d.kind === 'key') { ctx.emit(ACTION_NOTE_OFF, { pitch: d.pitch, via: 'pointer', exact: true }); return; }
    if (d.kind === 'empty') {
      if (d.moved) {
        ctx.emit(ACTION_ROLL_SELECT, { ids: d.ids, add: d.add });
        ctx.emit(ACTION_ROLL_BOX, { box: null });
      } else {
        ctx.emit(ACTION_ROLL_ADD, { pitch: d.pitch, start: Math.floor(d.tick / d.snap) * d.snap });
      }
      return;
    }
    if (d.moved) {
      if (d.kind === 'move') ctx.emit(ACTION_ROLL_MOVE, { origin: d.origin, dStart: d.last, dPitch: d.lastP, phase: 'end', gesture: d.gesture });
      else ctx.emit(ACTION_ROLL_RESIZE, { origin: d.origin, dLength: d.last, phase: 'end', gesture: d.gesture });
    } else if (d.toggle) {
      ctx.emit(ACTION_ROLL_SELECT, { ids: [d.toggle], toggle: true });
    }
  },

  cancel(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (!d) return;
    if (d.kind === 'key') ctx.emit(ACTION_NOTE_OFF, { pitch: d.pitch, via: 'pointer', exact: true });
    if (d.kind === 'empty' && d.moved) ctx.emit(ACTION_ROLL_BOX, { box: null });
    // Escape mid-drag puts the notes back where they were, inside the same undo step.
    if (d.moved && d.kind === 'move') ctx.emit(ACTION_ROLL_MOVE, { origin: d.origin, dStart: 0, dPitch: 0, phase: 'end', gesture: d.gesture });
    if (d.moved && d.kind === 'resize') ctx.emit(ACTION_ROLL_RESIZE, { origin: d.origin, dLength: 0, phase: 'end', gesture: d.gesture });
  },

  secondaryPress(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    if (h && (h.part === 'note' || h.part === 'noteEnd') && h.id) ctx.emit(ACTION_ROLL_REMOVE, { ids: [h.id] });
  },

  hover(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    pointerAt(ctx, 'pianoRoll', h && h.part !== 'none' && h.part !== 'ruler' && h.part !== 'key' ? { step: h.tick / TPS, row: h.pitch } : null);
  },

  wheel(ctx, hit, w) {
    const h = /** @type {RollHit|null} */ (hit);
    if (!h) return;
    if (w.ctrl) {
      ctx.emit(ACTION_VIEW_CHANGE, { view: 'roll', dx: 0, dy: 0, zoom: w.dy < 0 ? 1.15 : 1 / 1.15, anchor: h.tick / TPS });
      return;
    }
    const sideways = w.shift ? w.dy || w.dx : w.dx;
    const upDown = w.shift ? 0 : w.dy;
    // A wheel notch (about 100 px) moves about three rows, or a beat and a half sideways.
    ctx.emit(ACTION_VIEW_CHANGE, { view: 'roll', dx: (sideways / h.zoomX) * WHEEL_X, dy: (-upDown / h.rowH) * WHEEL_Y, zoom: 1, anchor: 0 });
  },
};
