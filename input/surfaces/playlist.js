// What the pointer means on the playlist (the song timeline):
//   click the ruler            set where Song mode starts playing (on a bar)
//   drag along the ruler       set the loop region (whole bars)
//   click an empty row         paint the current pattern number there (on a bar)
//   press a block              pick it; drag to move it (by bars); drag its right edge to lengthen it
//   right-click a block        remove it
//   wheel                      scroll up and down; Shift + wheel sideways; Ctrl + wheel zooms in time
//
// The view's hit(x, y) returns a PlaylistHit (below).

import {
  ACTION_SONG_SEEK, ACTION_LOOP_SET, ACTION_PLACE_PAINT, ACTION_PLACE_SELECT, ACTION_PLACE_MOVE,
  ACTION_PLACE_RESIZE, ACTION_PLACE_REMOVE, ACTION_VIEW_CHANGE,
} from '../actions.js';
import { pointerAt } from './pianoRoll.js';

/**
 * @typedef {Object} PlaylistHit
 * @property {'ruler'|'block'|'blockEnd'|'row'|'none'} part
 * @property {string} [trackId]
 * @property {string} [placementId]
 * @property {{startStep: number, lengthSteps: number}} [origin]   the block as it is now
 * @property {number} step     song step under the pointer (fractions)
 * @property {number} x
 * @property {number} zoomX    CSS px per step
 * @property {number} rowH     CSS px per track row
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

const BAR = 16;
const DRAG_PX = 4;

/**
 * @param {number} step
 * @returns {number}  the bar the step is in, as its first step
 */
function barOf(step) {
  return Math.max(0, Math.floor(step / BAR) * BAR);
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const playlistHandler = {
  press(ctx, hit) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h || h.part === 'none') return;
    if (h.part === 'ruler') {
      ctx.state.drag = { kind: 'ruler', x0: h.x, step0: h.step, moved: false };
      return;
    }
    if (h.part === 'row') {
      ctx.emit(ACTION_PLACE_SELECT, { id: '' });
      if (h.trackId) ctx.emit(ACTION_PLACE_PAINT, { trackId: h.trackId, step: barOf(h.step) });
      return;
    }
    ctx.emit(ACTION_PLACE_SELECT, { id: h.placementId });
    ctx.state.drag = { kind: h.part === 'blockEnd' ? 'resize' : 'move', id: h.placementId, origin: h.origin, x0: h.x, zoomX: h.zoomX, moved: false, gesture: '', last: 0 };
  },

  move(ctx, hit) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    const d = ctx.state.drag;
    if (!d || !h) return;
    if (!d.moved && Math.abs(h.x - d.x0) < DRAG_PX) return;
    const first = !d.moved;
    d.moved = true;
    if (d.kind === 'ruler') {
      const a = barOf(Math.min(d.step0, h.step));
      const b = barOf(Math.max(d.step0, h.step)) + BAR;
      ctx.emit(ACTION_LOOP_SET, { startStep: a, endStep: b, phase: first ? 'start' : 'move' });
      d.loop = { a, b };
      return;
    }
    if (first) d.gesture = ctx.newGesture();
    const dSteps = Math.round((h.x - d.x0) / d.zoomX / BAR) * BAR;
    if (!first && dSteps === d.last) return;
    d.last = dSteps;
    const phase = first ? 'start' : 'move';
    if (d.kind === 'move') ctx.emit(ACTION_PLACE_MOVE, { id: d.id, origin: d.origin, dStep: dSteps, phase, gesture: d.gesture });
    else ctx.emit(ACTION_PLACE_RESIZE, { id: d.id, origin: d.origin, dLength: dSteps, phase, gesture: d.gesture });
  },

  release(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (!d) return;
    if (d.kind === 'ruler') {
      if (d.moved && d.loop) ctx.emit(ACTION_LOOP_SET, { startStep: d.loop.a, endStep: d.loop.b, phase: 'end' });
      else ctx.emit(ACTION_SONG_SEEK, { step: barOf(d.step0) });
      return;
    }
    if (!d.moved) return;
    if (d.kind === 'move') ctx.emit(ACTION_PLACE_MOVE, { id: d.id, origin: d.origin, dStep: d.last, phase: 'end', gesture: d.gesture });
    else ctx.emit(ACTION_PLACE_RESIZE, { id: d.id, origin: d.origin, dLength: d.last, phase: 'end', gesture: d.gesture });
  },

  cancel(ctx) { ctx.state.drag = null; },

  secondaryPress(ctx, hit) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    if (h && (h.part === 'block' || h.part === 'blockEnd') && h.placementId) ctx.emit(ACTION_PLACE_REMOVE, { id: h.placementId });
  },

  hover(ctx, hit) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    pointerAt(ctx, 'playlist', h && (h.part === 'row' || h.part === 'block' || h.part === 'blockEnd') ? { step: h.step, row: -1, trackId: h.trackId || '' } : null);
  },

  wheel(ctx, hit, w) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    if (!h) return;
    if (w.ctrl) {
      ctx.emit(ACTION_VIEW_CHANGE, { view: 'playlist', dx: 0, dy: 0, zoom: w.dy < 0 ? 1.15 : 1 / 1.15, anchor: h.step });
      return;
    }
    const sideways = w.shift ? w.dy || w.dx : w.dx;
    const upDown = w.shift ? 0 : w.dy;
    ctx.emit(ACTION_VIEW_CHANGE, { view: 'playlist', dx: sideways / h.zoomX, dy: upDown / h.rowH, zoom: 1, anchor: 0 });
  },
};
