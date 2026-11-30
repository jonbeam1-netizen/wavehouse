// What the pointer means on the lane under the sequencer's grid (one bar per step that has a hit,
// for the picked row; the bars are velocities, chances, repeats or small time shifts, whichever
// the lane shows: every one of them is a value from 0 to 1 here, app.js knows what it stands for):
//   left press on a bar            set it to the height under the pointer
//   left-drag across               draw: every bar passed takes the pointer's height
//   right-drag, or Shift + drag    a ramp: a straight line from where the drag began to the pointer;
//                                  bars the line no longer covers go back to what they were
//   Escape                         puts every bar back
// One drag is one undo step.
//
// The view's hit(x, y) returns a LaneHit (below), or null when no row is picked.

import { ACTION_SEQ_LANE_SET, ACTION_SURFACE_HOVER } from '../actions.js';

/**
 * @typedef {Object} LaneHit
 * @property {string} lane       which per-step value the lane shows ('vel', 'chance', 'repeat', 'shift')
 * @property {string} trackId
 * @property {number} pitch      the row (drums: 36 + pad index)
 * @property {number} grid       ticks per shown step
 * @property {number} step       the shown step under the pointer (clamped to the row)
 * @property {number} value      0..1, the height under the pointer
 * @property {Object<number, number>} values   step -> the value it has now (steps with a hit only)
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/**
 * @param {number} v
 * @returns {number} v held between 0 and 1
 */
function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

/**
 * Tells the view which step of the lane is under the pointer, only when it changed.
 * @param {SurfaceContext} ctx
 * @param {LaneHit|null} h
 * @returns {void}
 */
function showHover(ctx, h) {
  const key = h ? String(h.step) : '';
  if (key === (ctx.state.hoverKey || '')) return;
  ctx.state.hoverKey = key;
  ctx.emit(ACTION_SURFACE_HOVER, { surface: 'seqLane', target: h ? { step: h.step } : null });
}

/**
 * @param {SurfaceContext} ctx
 * @param {LaneHit} h
 * @param {'draw'|'ramp'} mode
 * @returns {void}
 */
function begin(ctx, h, mode) {
  ctx.state.drag = {
    mode, lane: h.lane, trackId: h.trackId, pitch: h.pitch, grid: h.grid, gesture: ctx.newGesture(),
    step0: h.step, value0: h.value, lastStep: h.step, lastValue: h.value,
    orig: Object.assign({}, h.values), set: new Map(), started: false,
  };
  update(ctx, h);
}

/**
 * Works out the bars this move changes and sends them.
 * @param {SurfaceContext} ctx
 * @param {LaneHit|null} h
 * @returns {void}
 */
function update(ctx, h) {
  const d = ctx.state.drag;
  if (!d || !h) return;
  /** @type {Map<number, number>} what to send now: step -> value */
  const out = new Map();
  if (d.mode === 'ramp') {
    const lo = Math.min(d.step0, h.step);
    const hi = Math.max(d.step0, h.step);
    // Bars the line covered before and does not cover now go back to what they were.
    for (const s of [...d.set.keys()]) {
      if (s < lo || s > hi) { d.set.delete(s); out.set(s, d.orig[s]); }
    }
    for (let s = lo; s <= hi; s++) {
      if (d.orig[s] === undefined) continue;
      const t = h.step === d.step0 ? 1 : (s - d.step0) / (h.step - d.step0);
      const v = clamp01(d.value0 + (h.value - d.value0) * t);
      d.set.set(s, v);
      out.set(s, v);
    }
  } else {
    // Draw: every bar between the last pointer place and this one, so a fast drag skips none.
    const from = d.lastStep;
    const dir = h.step >= from ? 1 : -1;
    for (let s = from; dir > 0 ? s <= h.step : s >= h.step; s += dir) {
      if (d.orig[s] === undefined) continue;
      const t = h.step === from ? 1 : (s - from) / (h.step - from);
      const v = clamp01(d.lastValue + (h.value - d.lastValue) * t);
      d.set.set(s, v);
      out.set(s, v);
    }
  }
  d.lastStep = h.step;
  d.lastValue = h.value;
  if (!out.size) return;
  const phase = d.started ? 'move' : 'start';
  d.started = true;
  ctx.emit(ACTION_SEQ_LANE_SET, {
    lane: d.lane, trackId: d.trackId, pitch: d.pitch, grid: d.grid, phase, gesture: d.gesture,
    values: [...out].map(([step, value]) => ({ step, value })),
  });
}

/**
 * Ends the drag; with `back`, every bar it touched goes back to what it was (the same undo step).
 * @param {SurfaceContext} ctx
 * @param {boolean} back
 * @returns {void}
 */
function finish(ctx, back) {
  const d = ctx.state.drag;
  ctx.state.drag = null;
  if (!d || !d.started) return;
  const values = back
    ? [...d.set.keys()].map((step) => ({ step, value: d.orig[step] }))
    : [];
  ctx.emit(ACTION_SEQ_LANE_SET, { lane: d.lane, trackId: d.trackId, pitch: d.pitch, grid: d.grid, phase: 'end', gesture: d.gesture, values });
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const seqLaneHandler = {
  press(ctx, hit) {
    const h = /** @type {LaneHit|null} */ (hit);
    ctx.state.drag = null;
    if (h) begin(ctx, h, ctx.mods.shift ? 'ramp' : 'draw');
  },
  move(ctx, hit) {
    const h = /** @type {LaneHit|null} */ (hit);
    showHover(ctx, h);
    update(ctx, h);
  },
  release(ctx) { finish(ctx, false); },

  secondaryPress(ctx, hit) {
    const h = /** @type {LaneHit|null} */ (hit);
    ctx.state.drag = null;
    if (h) begin(ctx, h, 'ramp');
  },
  secondaryMove(ctx, hit) {
    const h = /** @type {LaneHit|null} */ (hit);
    showHover(ctx, h);
    update(ctx, h);
  },
  secondaryRelease(ctx) { finish(ctx, false); },

  hover(ctx, hit) { showHover(ctx, /** @type {LaneHit|null} */ (hit)); },
  cancel(ctx) { finish(ctx, true); },
};
