// What the pointer means on the LFO shape editor (a drawing surface). The input layer tracks the
// pointer and calls these functions; this file turns that into lfoShapeChange actions, each with a
// complete LfoShape (ARCHITECTURE.md, "The song"). It never draws and never reads a device.
//
// With the Point tool (as before batch 5a):
//   drag a point             move it (the first and last point only move up and down)
//   drag a segment up/down   bend that segment's curve
//   double-click empty space or a segment   add a point there
//   double-click a point, or right-click it remove it (not the first or last point)
//   Snap on: a point moved or added lands on the nearest grid line across.
// With a drawing tool (batch 5a, item 28 H), press and drag across the grid's cells:
//   Step        each cell the pointer passes becomes a level line at the pointer's height
//   Ramp up     each cell becomes a line from the bottom up to the pointer's height
//   Ramp down   each cell becomes a line from the pointer's height down to the bottom
//   The whole drag is one undo step. Right-click a point still removes it.
// Item 134 (B8), the hand habits sound designers know:
//   Shift + drag on empty space or a line   draws steps, whatever tool is in the hand (Shift on a
//                                           point still moves it finely)
//   Alt held                                snaps, as if Snap were on: points land on the grid
//                                           across and up, steps on the grid up
// Item 134 (B2): an LFO in Envelope mode has a loop-back marker on its lower edge:
//   drag it                                 where the tail loops back from (lfoN.loopStart)
//   double-click it                         no loop (1)
//
// The view's hit(x, y) must return an LfoHit (below) or null. A shape's point i bends the segment
// from point i to point i + 1 (input/paramMath.js, shapeCurve).

import { clamp, lfoValueAt } from '../paramMath.js';
import { paintCell, cellAt, snapX } from '../shapeTools.js';
import { ACTION_LFO_SHAPE_CHANGE, ACTION_SURFACE_HOVER, ACTION_PARAM_CHANGE } from '../actions.js';

/**
 * A height on the grid up (the nearest line).
 * @param {number} v
 * @param {number} rows
 * @returns {number}
 */
function snapY(v, rows) {
  const n = Math.max(1, Math.round(rows));
  return clamp(Math.round(v * n) / n, 0, 1);
}

/**
 * Snap is on for this press: the Snap button, or Alt held (item 134).
 * @param {SurfaceContext} ctx
 * @param {LfoHit} h
 * @returns {boolean}
 */
function snapping(ctx, h) {
  return !!h.snap || !!(ctx.mods && ctx.mods.alt);
}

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
 * @property {'point'|'segment'|'empty'|'loop'} part   'loop': the loop-back marker (item 134)
 * @property {number} at           point index, or the index of the point that starts the segment
 * @property {number} u            0..1 across, under the pointer (clamped)
 * @property {number} v            0..1 up, under the pointer (clamped)
 * @property {string} [tool]       batch 5a: 'point' (left out), 'step', 'rampUp' or 'rampDown'
 * @property {number} [grid]       batch 5a: grid cells across (left out = 8)
 * @property {boolean} [snap]      batch 5a: the Point tool's points land on the grid's lines
 * @property {number} [gridY]      item 134: grid cells up (left out = 4)
 * @property {string} [loopParam]  item 134: the param the loop-back marker sets ('lfo1.loopStart')
 * @property {number} [loopAt]     item 134: the loop-back point now (Escape mid-drag puts it back)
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
 * @param {LfoHit} h
 * @returns {boolean} a drawing tool (not the Point tool) is in the hand
 */
function painting(h) {
  return h.tool === 'step' || h.tool === 'rampUp' || h.tool === 'rampDown';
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

/**
 * A drawing tool paints the cells from the last one it painted to the one under the pointer, the
 * heights in between taken on a straight line, so a quick sweep leaves no cell out.
 * @param {any} drag
 * @param {number} u
 * @param {number} v
 * @returns {void}
 */
function paintTo(drag, u, v) {
  const grid = drag.grid;
  const cell = cellAt(u, grid);
  const from = drag.lastCell < 0 ? cell : drag.lastCell;
  const fromV = drag.lastCell < 0 ? v : drag.lastV;
  const dir = cell >= from ? 1 : -1;
  const count = Math.abs(cell - from);
  for (let k = 0; k <= count; k++) {
    const c = from + dir * k;
    // The cell painted last is painted again only when the pointer is still in it (a new height).
    if (c === drag.lastCell && c !== cell) continue;
    const h = count === 0 ? v : fromV + (v - fromV) * (k / count);
    const next = paintCell(drag.shape, drag.tool, c, grid, h);
    if (next) drag.shape = next;
  }
  drag.lastCell = cell;
  drag.lastV = v;
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const lfoShapeHandler = {
  press(ctx, hit) {
    const h = /** @type {LfoHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h) return;
    if (h.part === 'loop' && h.loopParam) {
      ctx.state.drag = { kind: 'loop', hit: h, gesture: ctx.newGesture(), moved: false, last: -1 };
      return;
    }
    // Shift + drag away from a point draws steps with any tool (item 134, B8).
    const shiftSteps = !!(ctx.mods && ctx.mods.shift) && !painting(h) && h.part !== 'point';
    if (painting(h) || shiftSteps) {
      const drag = {
        kind: 'paint', hit: h, shape: cloneShape(h.shape), start: cloneShape(h.shape), gesture: ctx.newGesture(), moved: true,
        tool: shiftSteps ? 'step' : /** @type {string} */ (h.tool), grid: Math.max(1, Math.round(h.grid || 8)), lastCell: -1, lastV: h.v,
        rows: Math.max(1, Math.round(h.gridY || 4)), snap: snapping(ctx, h),
      };
      ctx.state.drag = drag;
      paintTo(drag, h.u, h.v);
      emitShape(ctx, h, drag.shape, 'start', drag.gesture);
      return;
    }
    if (h.part === 'empty') return;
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
    if (drag.kind === 'loop') {
      let u = clamp(h.u, 0, 1);
      if (snapping(ctx, drag.hit)) u = snapX(u, drag.hit.grid || 8);
      u = Math.round(u * 1000) / 1000;
      if (u === drag.last) return;
      drag.last = u;
      ctx.emit(ACTION_PARAM_CHANGE, { target: { scope: drag.hit.scope, param: drag.hit.loopParam }, value: u, phase: drag.moved ? 'move' : 'start', gesture: drag.gesture, via: 'drag' });
      drag.moved = true;
      return;
    }
    if (drag.kind === 'paint') {
      drag.snap = drag.snap || !!(ctx.mods && ctx.mods.alt);
      paintTo(drag, h.u, drag.snap ? snapY(h.v, drag.rows) : h.v);
      emitShape(ctx, drag.hit, drag.shape, 'move', drag.gesture);
      return;
    }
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
      const snapNow = snapping(ctx, drag.hit) && !ctx.fine;
      p.y = clamp(startP.y + (v - drag.hit.v), 0, 1);
      if (snapNow) p.y = snapY(p.y, drag.hit.gridY || 4);
      if (i === 0) p.x = 0;
      else if (i === last) p.x = 1;
      else {
        // A point of a jump (two points at the same x, batch 5a) may stay on its partner's x.
        const lo = pts[i - 1].x + Math.min(MIN_GAP, Math.max(0, startP.x - drag.start.points[i - 1].x));
        const hi = pts[i + 1].x - Math.min(MIN_GAP, Math.max(0, drag.start.points[i + 1].x - startP.x));
        let x = startP.x + (u - drag.hit.u);
        if (snapNow) x = snapX(x, drag.hit.grid || 8);
        p.x = clamp(x, lo, Math.max(lo, hi));
      }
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
    if (drag && drag.kind === 'loop') {
      if (drag.moved) ctx.emit(ACTION_PARAM_CHANGE, { target: { scope: drag.hit.scope, param: drag.hit.loopParam }, value: drag.last, phase: 'end', gesture: drag.gesture, via: 'drag' });
      return;
    }
    if (drag && drag.moved) emitShape(ctx, drag.hit, drag.shape, 'end', drag.gesture);
  },

  cancel(ctx) {
    const drag = ctx.state.drag;
    ctx.state.drag = null;
    if (drag && drag.kind === 'loop') {
      if (drag.moved) ctx.emit(ACTION_PARAM_CHANGE, { target: { scope: drag.hit.scope, param: drag.hit.loopParam }, value: drag.hit.loopAt === undefined ? 1 : drag.hit.loopAt, phase: 'end', gesture: drag.gesture, via: 'drag' });
      return;
    }
    // Escape mid-drag puts the shape back the way it was, inside the same undo step.
    if (drag && drag.moved) emitShape(ctx, drag.hit, drag.start, 'end', drag.gesture);
  },

  doublePress(ctx, hit) {
    const h = /** @type {LfoHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h) return;
    if (h.part === 'loop') {
      if (h.loopParam) ctx.emit(ACTION_PARAM_CHANGE, { target: { scope: h.scope, param: h.loopParam }, value: 1, phase: 'end', gesture: ctx.newGesture(), via: 'reset' });
      return;
    }
    // A drawing tool: a quick second click paints its cell once more (its own undo step).
    if (painting(h)) {
      const drag = { shape: cloneShape(h.shape), tool: /** @type {string} */ (h.tool), grid: Math.max(1, Math.round(h.grid || 8)), lastCell: -1, lastV: h.v };
      paintTo(drag, h.u, h.v);
      emitShape(ctx, h, drag.shape, 'end', ctx.newGesture());
      return;
    }
    const snap = snapping(ctx, h);
    const u = snap ? snapX(h.u, h.grid || 8) : h.u;
    if (h.part === 'point') removePoint(ctx, h);
    else if (h.part === 'segment') addPoint(ctx, h, u, lfoValueAt(h.shape, u));
    else addPoint(ctx, h, u, snap ? snapY(h.v, h.gridY || 4) : h.v);
  },

  secondaryPress(ctx, hit) {
    const h = /** @type {LfoHit|null} */ (hit);
    if (h && h.part === 'point') removePoint(ctx, h);
  },

  hover(ctx, hit, surfaceName) {
    const h = /** @type {LfoHit|null} */ (hit);
    // A drawing tool shows the cell under the pointer, so the key changes from cell to cell.
    const cell = h && painting(h) ? cellAt(h.u, h.grid || 8) : -1;
    const key = h ? (h.curve ? 'c' : 'l') + h.index + ':' + h.part + ':' + h.at + ':' + cell : '';
    if (key === ctx.state.hoverKey) return;
    ctx.state.hoverKey = key;
    ctx.emit(ACTION_SURFACE_HOVER, {
      surface: surfaceName,
      target: h ? { scope: h.scope, index: h.index, curve: !!h.curve, part: h.part, at: h.at, cell } : null,
    });
  },
};
