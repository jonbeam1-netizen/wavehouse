// What the pointer means on the LFO shape editor (a drawing surface). The input layer tracks the
// pointer and calls these functions; this file turns that into lfoShapeChange actions, each with a
// complete LfoShape (ARCHITECTURE.md, "The song"). It never draws and never reads a device.
//
//   drag a point             move it (the first and last point only move up and down)
//   drag a segment up/down   bend that segment's curve
//   double-click empty space or a segment   add a point there
//   double-click a point, or right-click it remove it (not the first or last point)
//
// The view's hit(x, y) must return an LfoHit (below) or null. A shape's point i bends the segment
// from point i to point i + 1 (input/paramMath.js, shapeCurve).

import { clamp, lfoValueAt } from '../paramMath.js';
import { ACTION_LFO_SHAPE_CHANGE, ACTION_SURFACE_HOVER } from '../actions.js';

/**
 * @typedef {{x: number, y: number, curve: number}} LfoPoint
 * @typedef {{points: LfoPoint[]}} LfoShape
 */

/**
 * What the LFO editor's hit(x, y) returns.
 * @typedef {Object} LfoHit
 * @property {string} scope        whose LFO (a track id)
 * @property {number} index        which LFO (0 based), or which drawn curve when `curve` is true
 * @property {boolean} [curve]      a drawn velocity or note curve (song format 13), not an LFO
 * @property {LfoShape} shape      the shape as drawn now (read only)
 * @property {'point'|'segment'|'empty'} part
 * @property {number} at           point index, or the index of the point that starts the segment
 * @property {number} u            0..1 across, under the pointer (clamped)
 * @property {number} v            0..1 up, under the pointer (clamped)
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/** The most points a shape may have, and the smallest gap between two points. */
const MAX_POINTS = 64;
const MIN_GAP = 0.002;
/** How much one full height of drag bends a curve. */
const BEND_PER_HEIGHT = 2;

/**
 * @param {LfoShape} shape
 * @returns {LfoShape}
 */
function cloneShape(shape) {
  return { points: shape.points.map((p) => ({ x: p.x, y: p.y, curve: p.curve || 0 })) };
}

/**
 * @param {SurfaceContext} ctx
 * @param {LfoHit} hit
 * @param {LfoShape} shape
 * @param {'start'|'move'|'end'} phase
 * @param {string} gesture
 * @returns {void}
 */
function emitShape(ctx, hit, shape, phase, gesture) {
  ctx.emit(ACTION_LFO_SHAPE_CHANGE, {
    target: hit.curve ? { scope: hit.scope, index: hit.index, curve: true } : { scope: hit.scope, index: hit.index },
    shape: cloneShape(shape),
    phase,
    gesture,
  });
}

/**
 * Adds a point at (u, v) as one undo step.
 * @param {SurfaceContext} ctx
 * @param {LfoHit} hit
 * @param {number} u
 * @param {number} v
 * @returns {void}
 */
function addPoint(ctx, hit, u, v) {
  const shape = cloneShape(hit.shape);
  if (shape.points.length >= MAX_POINTS) return;
  if (shape.points.some((p) => Math.abs(p.x - u) < MIN_GAP)) return;
  const i = shape.points.findIndex((p) => p.x > u);
  if (i <= 0) return;
  // The new point keeps the bend of the segment it splits, so the line looks about the same.
  const curve = shape.points[i - 1].curve;
  shape.points.splice(i, 0, { x: u, y: clamp(v, 0, 1), curve });
  emitShape(ctx, hit, shape, 'end', ctx.newGesture());
}

/**
 * Removes point `at` as one undo step. The first and last points stay.
 * @param {SurfaceContext} ctx
 * @param {LfoHit} hit
 * @returns {void}
 */
function removePoint(ctx, hit) {
  const n = hit.shape.points.length;
  if (hit.at <= 0 || hit.at >= n - 1) return;
  const shape = cloneShape(hit.shape);
  shape.points.splice(hit.at, 1);
  emitShape(ctx, hit, shape, 'end', ctx.newGesture());
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const lfoShapeHandler = {
  press(ctx, hit) {
    const h = /** @type {LfoHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h || h.part === 'empty') return;
    const shape = cloneShape(h.shape);
    if (h.part === 'point') {
      ctx.state.drag = { kind: 'point', hit: h, shape, start: cloneShape(h.shape), gesture: '', moved: false };
    } else {
      const a = shape.points[h.at];
      const b = shape.points[h.at + 1];
      ctx.state.drag = {
        kind: 'bend', hit: h, shape, start: cloneShape(h.shape), gesture: '', moved: false,
        startCurve: a.curve, startV: h.v, falling: b ? b.y < a.y : false,
      };
    }
  },

  move(ctx, hit) {
    const drag = ctx.state.drag;
    const h = /** @type {LfoHit|null} */ (hit);
    if (!drag || !h) return;
    const pts = drag.shape.points;
    const i = drag.hit.at;
    if (drag.kind === 'point') {
      const last = pts.length - 1;
      const fine = ctx.fine ? 0.25 : 1;
      // Fine (Shift) moves the point a quarter of the pointer's way, from where it was pressed.
      const u = drag.hit.u + (h.u - drag.hit.u) * fine;
      const v = drag.hit.v + (h.v - drag.hit.v) * fine;
      const p = pts[i];
      const startP = drag.start.points[i];
      p.y = clamp(startP.y + (v - drag.hit.v), 0, 1);
      if (i === 0) p.x = 0;
      else if (i === last) p.x = 1;
      else p.x = clamp(startP.x + (u - drag.hit.u), pts[i - 1].x + MIN_GAP, pts[i + 1].x - MIN_GAP);
    } else {
      // Dragging up bends the line upward on screen. Which way that is in curve numbers depends on
      // whether the segment rises or falls (see shapeCurve).
      const dv = (h.v - drag.startV) * (ctx.fine ? 0.25 : 1);
      const sign = drag.falling ? 1 : -1;
      pts[i].curve = clamp(drag.startCurve + sign * dv * BEND_PER_HEIGHT, -1, 1);
    }
    const phase = drag.moved ? 'move' : 'start';
    if (!drag.moved) drag.gesture = ctx.newGesture();
    drag.moved = true;
    emitShape(ctx, drag.hit, drag.shape, phase, drag.gesture);
  },

  release(ctx) {
    const drag = ctx.state.drag;
    ctx.state.drag = null;
    if (drag && drag.moved) emitShape(ctx, drag.hit, drag.shape, 'end', drag.gesture);
  },

  cancel(ctx) {
    const drag = ctx.state.drag;
    ctx.state.drag = null;
    // Escape mid-drag puts the shape back the way it was, inside the same undo step.
    if (drag && drag.moved) emitShape(ctx, drag.hit, drag.start, 'end', drag.gesture);
  },

  doublePress(ctx, hit) {
    const h = /** @type {LfoHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h) return;
    if (h.part === 'point') removePoint(ctx, h);
    else if (h.part === 'segment') addPoint(ctx, h, h.u, lfoValueAt(h.shape, h.u));
    else addPoint(ctx, h, h.u, h.v);
  },

  secondaryPress(ctx, hit) {
    const h = /** @type {LfoHit|null} */ (hit);
    if (h && h.part === 'point') removePoint(ctx, h);
  },

  hover(ctx, hit, surfaceName) {
    const h = /** @type {LfoHit|null} */ (hit);
    const key = h ? (h.curve ? 'c' : 'l') + h.index + ':' + h.part + ':' + h.at : '';
    if (key === ctx.state.hoverKey) return;
    ctx.state.hoverKey = key;
    ctx.emit(ACTION_SURFACE_HOVER, {
      surface: surfaceName,
      target: h ? { scope: h.scope, index: h.index, curve: !!h.curve, part: h.part, at: h.at } : null,
    });
  },
};
