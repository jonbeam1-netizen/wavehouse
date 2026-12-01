// What the pointer means on the automation editor's line (item 58, song format 10). The input layer
// tracks the pointer and calls these functions; this file turns that into autoPoint actions. It never
// draws and never reads a device.
//
//   press on empty space        a new point there (on the grid unless Alt is held), and keep the
//                               button down to move it straight away (one undo step)
//   drag a point                move it in time (not past its neighbours) and up and down; Shift moves
//                               it a quarter of the pointer's way; Alt leaves the grid
//   drag a stretch's handle     (the small ring in the middle of a stretch) up or down: bend it
//   double-click the handle     straight again
//   right click a point         remove it
//
// The view's hit(x, y) must return an AutoHit (below) or null.

import { ACTION_AUTO_POINT, ACTION_AUTO_HOVER } from '../actions.js';

/**
 * What the automation editor's hit(x, y) returns.
 * @typedef {Object} AutoHit
 * @property {string} clipId
 * @property {'point'|'bend'|'empty'} part
 * @property {string} pointId      the point under the pointer, or the one that starts the stretch of a handle
 * @property {number} tick         the clip's tick under the pointer (not snapped, 0..lenTicks)
 * @property {number} value        0..1 under the pointer (clamped)
 * @property {number} snap         the grid in ticks (1 = none)
 * @property {number} lenTicks     the clip's length in ticks
 * @property {{id: string, tick: number, value: number, tension: number}[]} points   the line's points, in order
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/** How much one full height of drag bends a stretch. */
const BEND_PER_HEIGHT = 2;

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * A tick on the grid (Alt: as it is), inside 0..len.
 * @param {SurfaceContext} ctx
 * @param {AutoHit} h
 * @param {number} tick
 * @returns {number}
 */
function snapTick(ctx, h, tick) {
  const g = ctx.mods && ctx.mods.alt ? 1 : Math.max(1, h.snap);
  return clamp(Math.round(tick / g) * g, 0, h.lenTicks);
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const autoEditHandler = {
  press(ctx, hit) {
    const h = /** @type {AutoHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h) return;
    const gesture = ctx.newGesture();
    if (h.part === 'empty') {
      const tick = snapTick(ctx, h, h.tick);
      // The new point keeps the bend of the stretch it splits.
      let tension = 0;
      for (const p of h.points) if (p.tick <= tick) tension = p.tension;
      ctx.emit(ACTION_AUTO_POINT, { clipId: h.clipId, what: 'add', tick, value: h.value, tension, phase: 'start', gesture });
      // The neighbours it may not pass.
      let lo = 0;
      let hi = h.lenTicks;
      for (const p of h.points) { if (p.tick <= tick && p.tick > lo) lo = p.tick; if (p.tick >= tick && p.tick < hi) hi = p.tick; }
      ctx.state.drag = { kind: 'point', hit: h, pointId: '', lo, hi, startTick: tick, startValue: h.value, gesture, moved: true };
      return;
    }
    const i = h.points.findIndex((p) => p.id === h.pointId);
    if (i < 0) return;
    const p = h.points[i];
    if (h.part === 'point') {
      const lo = i > 0 ? h.points[i - 1].tick : 0;
      const hi = i < h.points.length - 1 ? h.points[i + 1].tick : h.lenTicks;
      ctx.state.drag = { kind: 'point', hit: h, pointId: p.id, lo, hi, startTick: p.tick, startValue: p.value, gesture, moved: false };
    } else {
      const next = h.points[i + 1];
      ctx.state.drag = { kind: 'bend', hit: h, pointId: p.id, startTension: p.tension, startV: h.value, falling: !!next && next.value < p.value, gesture, moved: false };
    }
  },

  move(ctx, hit) {
    const drag = ctx.state.drag;
    const h = /** @type {AutoHit|null} */ (hit);
    if (!drag || !h) return;
    const fine = ctx.fine ? 0.25 : 1;
    const phase = drag.moved ? 'move' : 'start';
    drag.moved = true;
    if (drag.kind === 'point') {
      const tick = clamp(snapTick(ctx, h, drag.startTick + (h.tick - drag.hit.tick) * fine), drag.lo, drag.hi);
      const value = clamp(drag.startValue + (h.value - drag.hit.value) * fine, 0, 1);
      ctx.emit(ACTION_AUTO_POINT, { clipId: drag.hit.clipId, what: 'move', pointId: drag.pointId, tick, value, phase, gesture: drag.gesture });
    } else {
      // Dragging up bends the line upward on screen; which way that is in tension depends on
      // whether the stretch rises or falls (the shape is t to a power).
      const dv = (h.value - drag.startV) * fine;
      const sign = drag.falling ? 1 : -1;
      const tension = clamp(drag.startTension + sign * dv * BEND_PER_HEIGHT, -1, 1);
      ctx.emit(ACTION_AUTO_POINT, { clipId: drag.hit.clipId, what: 'bend', pointId: drag.pointId, tension, phase, gesture: drag.gesture });
    }
  },

  release(ctx) {
    const drag = ctx.state.drag;
    ctx.state.drag = null;
    if (drag) ctx.emit(ACTION_AUTO_POINT, { clipId: drag.hit.clipId, what: 'end', pointId: drag.pointId, phase: 'end', gesture: drag.gesture });
  },

  cancel(ctx) {
    const drag = ctx.state.drag;
    ctx.state.drag = null;
    if (drag) ctx.emit(ACTION_AUTO_POINT, { clipId: drag.hit.clipId, what: 'end', pointId: drag.pointId, phase: 'end', gesture: drag.gesture });
  },

  doublePress(ctx, hit) {
    const h = /** @type {AutoHit|null} */ (hit);
    ctx.state.drag = null;
    if (h && h.part === 'bend') ctx.emit(ACTION_AUTO_POINT, { clipId: h.clipId, what: 'flat', pointId: h.pointId, tension: 0, phase: 'end', gesture: ctx.newGesture() });
  },

  secondaryPress(ctx, hit) {
    const h = /** @type {AutoHit|null} */ (hit);
    if (h && h.part === 'point') ctx.emit(ACTION_AUTO_POINT, { clipId: h.clipId, what: 'remove', pointId: h.pointId, phase: 'end', gesture: ctx.newGesture() });
  },

  hover(ctx, hit) {
    const h = /** @type {AutoHit|null} */ (hit);
    const key = h ? h.part + ':' + h.pointId + ':' + Math.round(h.tick) + ':' + h.value.toFixed(3) : '';
    if (key === ctx.state.hoverKey) return;
    ctx.state.hoverKey = key;
    ctx.emit(ACTION_AUTO_HOVER, { hit: h ? { part: h.part, pointId: h.pointId, tick: h.tick, value: h.value } : null });
  },
};
