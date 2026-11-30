// What the pointer means on the velocity lane under the piano roll: press near a note's bar to set
// its velocity to that height; drag across many to draw a straight ramp from where the drag began
// to where the pointer is. One drag is one undo step.
//
// The view's hit(x, y) returns a VelHit (below).

import { ACTION_VEL_SET } from '../actions.js';

/**
 * @typedef {Object} VelHit
 * @property {number} x
 * @property {number} v        0..1, the height under the pointer
 * @property {{id: string, x: number}[]} bars   the notes on screen, by their bar's x
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/** How near (px) a press must be to a bar to set it alone. */
const NEAR = 8;

/**
 * Sets the bars between the press and the pointer along a straight line, and sends them all.
 * @param {SurfaceContext} ctx
 * @param {VelHit} h
 * @param {'start'|'move'|'end'} phase
 * @returns {void}
 */
function draw(ctx, h, phase) {
  const d = ctx.state.drag;
  const lo = Math.min(d.x0, h.x);
  const hi = Math.max(d.x0, h.x);
  if (hi - lo < 1) {
    // No width yet: the bar nearest the press.
    let best = null;
    let bestD = NEAR;
    for (const b of h.bars) { const dist = Math.abs(b.x - h.x); if (dist <= bestD) { bestD = dist; best = b; } }
    if (best) d.changes.set(best.id, h.v);
  } else {
    for (const b of h.bars) {
      if (b.x < lo - 1 || b.x > hi + 1) continue;
      const t = (b.x - d.x0) / (h.x - d.x0);
      d.changes.set(b.id, Math.min(1, Math.max(0, d.v0 + (h.v - d.v0) * t)));
    }
  }
  if (!d.changes.size) return;
  ctx.emit(ACTION_VEL_SET, { changes: [...d.changes].map(([id, vel]) => ({ id, vel })), phase, gesture: d.gesture });
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const velocityHandler = {
  press(ctx, hit) {
    const h = /** @type {VelHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h) return;
    ctx.state.drag = { x0: h.x, v0: h.v, changes: new Map(), gesture: ctx.newGesture(), last: h };
    draw(ctx, h, 'start');
  },
  move(ctx, hit) {
    const h = /** @type {VelHit|null} */ (hit);
    if (!ctx.state.drag || !h) return;
    ctx.state.drag.last = h;
    draw(ctx, h, 'move');
  },
  release(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (d && d.changes.size) ctx.emit(ACTION_VEL_SET, { changes: [...d.changes].map(([id, vel]) => ({ id, vel })), phase: 'end', gesture: d.gesture });
  },
  cancel(ctx) { ctx.state.drag = null; },
};
