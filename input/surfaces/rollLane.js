// What the pointer means on the lane under the piano roll (one bar per note; the bars are
// velocities, chances or repeats, whichever the lane shows: every one of them is a value from
// 0 to 1 here, the app knows what it stands for):
//   left press near a bar          set it to the height under the pointer
//   left-drag across               draw: every bar passed takes the pointer's height
//   right-drag, or Shift + drag    a ramp: a straight line from where the drag began to the pointer;
//                                  bars the line no longer covers go back to what they were
//   Escape                         puts every bar back
// While notes are picked in the roll, only their bars can be changed: that is how one note of a
// chord is set without touching the others (the view marks which bars are free with `free`).
// One drag is one undo step.
//
// The view's hit(x, y) returns a RollLaneHit (below), or null when there is nothing to show.

import { ACTION_ROLL_LANE_SET, ACTION_SURFACE_HOVER } from '../actions.js';

/**
 * @typedef {Object} RollLaneHit
 * @property {string} lane     which per-note value the lane shows ('vel', 'chance', 'repeat')
 * @property {number} x
 * @property {number} value    0..1, the height under the pointer
 * @property {{id: string, x: number, value: number, free: boolean}[]} bars   the notes on screen, by their bar's x
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/** How near (px) the pointer must be to a bar to take hold of it alone. */
const NEAR = 9;

/**
 * @param {number} v
 * @returns {number} v held between 0 and 1
 */
function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

/**
 * The bar nearest the pointer, within reach.
 * @param {RollLaneHit} h
 * @param {boolean} freeOnly   only bars that can be changed
 * @returns {{id: string, x: number, value: number, free: boolean}|null}
 */
function nearest(h, freeOnly) {
  let best = null;
  let bestD = NEAR;
  for (const b of h.bars) {
    if (freeOnly && !b.free) continue;
    const dist = Math.abs(b.x - h.x);
    if (dist <= bestD) { bestD = dist; best = b; }
  }
  return best;
}

/**
 * Tells the view which note's bar is under the pointer, only when it changed.
 * @param {SurfaceContext} ctx
 * @param {RollLaneHit|null} h
 * @returns {void}
 */
function showHover(ctx, h) {
  const b = h ? nearest(h, false) : null;
  const key = b ? b.id : '';
  if (key === (ctx.state.hoverKey || '')) return;
  ctx.state.hoverKey = key;
  ctx.emit(ACTION_SURFACE_HOVER, { surface: 'rollLane', target: b ? { id: b.id } : null });
}

/**
 * @param {SurfaceContext} ctx
 * @param {RollLaneHit} h
 * @param {'draw'|'ramp'} mode
 * @returns {void}
 */
function begin(ctx, h, mode) {
  /** @type {Object<string, number>} */
  const orig = {};
  for (const b of h.bars) orig[b.id] = b.value;
  ctx.state.drag = {
    mode, lane: h.lane, gesture: ctx.newGesture(), x0: h.x, value0: h.value, lastX: h.x, lastValue: h.value,
    orig, set: new Map(), started: false,
  };
  update(ctx, h);
}

/**
 * Works out the bars this move changes and sends them.
 * @param {SurfaceContext} ctx
 * @param {RollLaneHit|null} h
 * @returns {void}
 */
function update(ctx, h) {
  const d = ctx.state.drag;
  if (!d || !h) return;
  /** @type {Map<string, number>} what to send now: note id -> value */
  const out = new Map();
  if (d.mode === 'ramp') {
    const lo = Math.min(d.x0, h.x);
    const hi = Math.max(d.x0, h.x);
    const inside = new Set();
    for (const b of h.bars) {
      if (!b.free || b.x < lo - 0.5 || b.x > hi + 0.5) continue;
      inside.add(b.id);
      const t = Math.abs(h.x - d.x0) < 1 ? 1 : (b.x - d.x0) / (h.x - d.x0);
      const v = clamp01(d.value0 + (h.value - d.value0) * clamp01(t));
      d.set.set(b.id, v);
      out.set(b.id, v);
    }
    // Bars the line covered before and does not cover now go back to what they were.
    for (const id of [...d.set.keys()]) {
      if (!inside.has(id)) { d.set.delete(id); if (d.orig[id] !== undefined) out.set(id, d.orig[id]); }
    }
  } else {
    // Draw: every bar between the last pointer place and this one, so a fast drag skips none.
    const lo = Math.min(d.lastX, h.x);
    const hi = Math.max(d.lastX, h.x);
    let any = false;
    for (const b of h.bars) {
      if (!b.free || b.x < lo - 0.5 || b.x > hi + 0.5) continue;
      const t = Math.abs(h.x - d.lastX) < 1 ? 1 : (b.x - d.lastX) / (h.x - d.lastX);
      const v = clamp01(d.lastValue + (h.value - d.lastValue) * clamp01(t));
      d.set.set(b.id, v);
      out.set(b.id, v);
      any = true;
    }
    // Nothing passed: the bar within reach follows the pointer up and down.
    if (!any) {
      const b = nearest(h, true);
      if (b) { d.set.set(b.id, h.value); out.set(b.id, h.value); }
    }
  }
  d.lastX = h.x;
  d.lastValue = h.value;
  if (!out.size) return;
  const phase = d.started ? 'move' : 'start';
  d.started = true;
  ctx.emit(ACTION_ROLL_LANE_SET, { lane: d.lane, phase, gesture: d.gesture, values: [...out].map(([id, value]) => ({ id, value })) });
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
  const values = back ? [...d.set.keys()].filter((id) => d.orig[id] !== undefined).map((id) => ({ id, value: d.orig[id] })) : [];
  ctx.emit(ACTION_ROLL_LANE_SET, { lane: d.lane, phase: 'end', gesture: d.gesture, values });
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const rollLaneHandler = {
  press(ctx, hit) {
    const h = /** @type {RollLaneHit|null} */ (hit);
    ctx.state.drag = null;
    if (h) begin(ctx, h, ctx.mods.shift ? 'ramp' : 'draw');
  },
  move(ctx, hit) {
    const h = /** @type {RollLaneHit|null} */ (hit);
    showHover(ctx, h);
    update(ctx, h);
  },
  release(ctx) { finish(ctx, false); },

  secondaryPress(ctx, hit) {
    const h = /** @type {RollLaneHit|null} */ (hit);
    ctx.state.drag = null;
    if (h) begin(ctx, h, 'ramp');
  },
  secondaryMove(ctx, hit) {
    const h = /** @type {RollLaneHit|null} */ (hit);
    showHover(ctx, h);
    update(ctx, h);
  },
  secondaryRelease(ctx) { finish(ctx, false); },

  hover(ctx, hit) { showHover(ctx, /** @type {RollLaneHit|null} */ (hit)); },
  cancel(ctx) { finish(ctx, true); },
};
