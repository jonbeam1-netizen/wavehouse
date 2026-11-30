// What the pointer means on the sequencer's grid:
//   left press on a step         put a hit there, or take it away (the step toggles)
//   left-drag                    paint more steps the same way as the first one
//   right press on a step        rub the hit out
//   right-drag                   rub out along the way
//   press a synth's note picture open the piano roll on it
// One whole drag is one undo step. The step under the pointer is reported for highlighting.
//
// The view's hit(x, y) returns a SeqHit (below) or null.

import { ACTION_STEP_SET, ACTION_ROLL_OPEN, ACTION_SURFACE_HOVER } from '../actions.js';
import { pointerAt } from './pianoRoll.js';

/**
 * @typedef {Object} SeqHit
 * @property {'cell'|'notes'|'none'} part
 * @property {string} trackId
 * @property {number} pad      pad index (cells)
 * @property {number} step     step index (cells)
 * @property {boolean} on      the cell has a hit now
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/**
 * Tells the view which step is under the pointer, only when it changed.
 * @param {SurfaceContext} ctx
 * @param {SeqHit|null} h
 * @returns {void}
 */
function showHover(ctx, h) {
  const cell = h && h.part === 'cell' ? h : null;
  const key = cell ? cell.trackId + '|' + cell.pad + '|' + cell.step : '';
  if (key === (ctx.state.hoverKey || '')) return;
  ctx.state.hoverKey = key;
  ctx.emit(ACTION_SURFACE_HOVER, { surface: 'sequencer', target: cell ? { trackId: cell.trackId, pad: cell.pad, step: cell.step } : null });
}

/**
 * Starts a paint (on) or rub-out (off) drag on a step.
 * @param {SurfaceContext} ctx
 * @param {SeqHit} h
 * @param {boolean} on
 * @returns {void}
 */
function begin(ctx, h, on) {
  const drag = { on, gesture: ctx.newGesture(), done: new Set([h.trackId + '|' + h.pad + '|' + h.step]), last: { trackId: h.trackId, pad: h.pad, step: h.step } };
  ctx.state.drag = drag;
  showHover(ctx, h);
  ctx.emit(ACTION_STEP_SET, { trackId: h.trackId, pad: h.pad, step: h.step, on, phase: 'start', gesture: drag.gesture });
}

/**
 * Carries the drag on to the step under the pointer.
 * @param {SurfaceContext} ctx
 * @param {SeqHit|null} h
 * @returns {void}
 */
function carryOn(ctx, h) {
  showHover(ctx, h);
  const drag = ctx.state.drag;
  if (!drag || !h || h.part !== 'cell') return;
  // A fast drag skips cells between two pointer moves: along one row, fill them in too.
  const last = drag.last;
  const from = last && last.trackId === h.trackId && last.pad === h.pad ? last.step : h.step;
  const dir = h.step >= from ? 1 : -1;
  for (let s = from; dir > 0 ? s <= h.step : s >= h.step; s += dir) {
    const key = h.trackId + '|' + h.pad + '|' + s;
    if (drag.done.has(key)) continue;
    drag.done.add(key);
    // app.js skips a cell that is already the way the drag makes it.
    ctx.emit(ACTION_STEP_SET, { trackId: h.trackId, pad: h.pad, step: s, on: drag.on, phase: 'move', gesture: drag.gesture });
  }
  drag.last = { trackId: h.trackId, pad: h.pad, step: h.step };
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const sequencerHandler = {
  press(ctx, hit) {
    const h = /** @type {SeqHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h) return;
    if (h.part === 'notes') { ctx.emit(ACTION_ROLL_OPEN, { trackId: h.trackId }); return; }
    if (h.part !== 'cell') return;
    // The first step decides the drag: paint hits where there were none, or rub them out.
    begin(ctx, h, !h.on);
  },

  move(ctx, hit) { carryOn(ctx, /** @type {SeqHit|null} */ (hit)); },

  release(ctx) { ctx.state.drag = null; },

  // The right button always rubs out, on the step pressed and along the drag.
  secondaryPress(ctx, hit) {
    const h = /** @type {SeqHit|null} */ (hit);
    ctx.state.drag = null;
    if (h && h.part === 'cell') begin(ctx, h, false);
  },

  secondaryMove(ctx, hit) { carryOn(ctx, /** @type {SeqHit|null} */ (hit)); },

  secondaryRelease(ctx) { ctx.state.drag = null; },

  hover(ctx, hit) {
    const h = /** @type {SeqHit|null} */ (hit);
    showHover(ctx, h);
    pointerAt(ctx, 'sequencer', h ? { step: h.step + 0.5, row: -1, trackId: h.trackId, pad: h.pad } : null);
  },

  cancel(ctx) { ctx.state.drag = null; },
};
