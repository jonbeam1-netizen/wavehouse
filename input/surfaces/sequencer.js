// What the pointer means on the sequencer: on a drum grid, press a step to put a hit there or take
// it away, and drag across to paint more steps the same way (one undo step for the whole drag);
// on a synth track's note picture, a press opens the piano roll on it.
//
// The view's hit(x, y) returns a SeqHit (below) or null.

import { ACTION_STEP_SET, ACTION_ROLL_OPEN } from '../actions.js';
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

/** @type {import('../surfaces.js').SurfaceHandler} */
export const sequencerHandler = {
  press(ctx, hit) {
    const h = /** @type {SeqHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h) return;
    if (h.part === 'notes') { ctx.emit(ACTION_ROLL_OPEN, { trackId: h.trackId }); return; }
    if (h.part !== 'cell') return;
    // The first step decides the drag: paint hits where there were none, or rub them out.
    const drag = { on: !h.on, gesture: ctx.newGesture(), done: new Set([h.trackId + '|' + h.pad + '|' + h.step]), last: { trackId: h.trackId, pad: h.pad, step: h.step } };
    ctx.state.drag = drag;
    ctx.emit(ACTION_STEP_SET, { trackId: h.trackId, pad: h.pad, step: h.step, on: drag.on, phase: 'start', gesture: drag.gesture });
  },

  move(ctx, hit) {
    const h = /** @type {SeqHit|null} */ (hit);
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
  },

  release(ctx) { ctx.state.drag = null; },

  hover(ctx, hit) {
    const h = /** @type {SeqHit|null} */ (hit);
    pointerAt(ctx, 'sequencer', h ? { step: h.step + 0.5, row: -1, trackId: h.trackId, pad: h.pad } : null);
  },
  cancel(ctx) { ctx.state.drag = null; },
};
