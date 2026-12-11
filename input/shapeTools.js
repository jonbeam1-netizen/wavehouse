// The drawing tools of the shape editor (batch 5a, item 28 H), as pure maths on a shape of points
// (the LFO shape format: { points: { x, y, curve }[] }, ARCHITECTURE.md "The song"). Used by the
// input layer while a pointer paints (input/surfaces/lfoShape.js) and by app code for the helper
// buttons (appSynth.js). No DOM, no devices, no song edits: each function hands back a new shape,
// or null when the result would not fit (more points than a shape may have).
//
// Steps and ramps need no new data: two points at the same x make a sudden jump (the song accepts
// points with equal x; the screens and the sound thread both draw the later one from there on).

import { clamp, lfoValueAt } from './paramMath.js';
import { MAX_LFO_POINTS } from '../song/song.js';

/**
 * @typedef {{x: number, y: number, curve: number}} Pt
 * @typedef {{points: Pt[]}} Shape
 */

/** The most points a shape may have: the song's own limit (song/song.js MAX_LFO_POINTS), never a second copy of it. */
export const SHAPE_MAX_POINTS = MAX_LFO_POINTS;

/** The tools a pointer can draw with. 'point' is the editor as it was before batch 5a. */
export const SHAPE_TOOLS = ['point', 'step', 'rampUp', 'rampDown'];

/**
 * @param {Pt} p
 * @returns {Pt}
 */
function pt(p) {
  return { x: p.x, y: p.y, curve: p.curve || 0 };
}

/**
 * The tidy form of a list of points: equal neighbours become one (keeping the later one's bend,
 * which is the one that bends what follows), a point in the middle of a flat stretch and the middle
 * of three points at the same x are dropped. The first and last points always stay.
 * @param {Pt[]} pts
 * @returns {Pt[]}
 */
export function tidyPoints(pts) {
  /** @type {Pt[]} */
  const out = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && last.x === p.x && last.y === p.y) { last.curve = p.curve || 0; continue; }
    out.push(pt(p));
  }
  for (let i = out.length - 2; i >= 1; i--) {
    const a = out[i - 1];
    const p = out[i];
    const b = out[i + 1];
    const flat = a.y === p.y && p.y === b.y && a.x < p.x && p.x < b.x;
    const upright = a.x === p.x && p.x === b.x;
    if (flat || upright) {
      // In a flat stretch the dropped point's bend did nothing; keep the earlier point's (it bends
      // a level line, so nothing shows either way).
      out.splice(i, 1);
    }
  }
  if (out.length === 1) out.push({ x: 1, y: out[0].y, curve: 0 });
  out[0].x = 0;
  out[out.length - 1].x = 1;
  return out;
}

/**
 * The height just right of x: the last point standing exactly at x when there is one (after a jump),
 * otherwise the line's height there.
 * @param {Shape} shape
 * @param {number} x
 * @returns {number}
 */
function heightAfter(shape, x) {
  const pts = shape.points;
  for (let i = pts.length - 1; i >= 0; i--) if (pts[i].x === x) return pts[i].y;
  return lfoValueAt(shape, x);
}

/**
 * Replaces the stretch from a to b with a straight line from ya to yb (a step when ya === yb, a ramp
 * otherwise). Left and right of the stretch the shape stays as it was; where it does not meet the
 * new line, a jump joins them.
 * @param {Shape} shape
 * @param {number} a    0..1
 * @param {number} b    a..1
 * @param {number} ya   0..1
 * @param {number} yb   0..1
 * @returns {Shape|null}   null when the result would have too many points
 */
export function paintSpan(shape, a, b, ya, yb) {
  const pts = shape.points;
  if (!pts.length || !(b > a)) return null;
  const y0 = clamp(ya, 0, 1);
  const y1 = clamp(yb, 0, 1);
  /** @type {Pt[]} */
  const out = [];
  for (const p of pts) if (p.x < a) out.push(pt(p));
  // Where the shape arrives at a (the first point at a, or the line's height): the left part keeps
  // its bend, which is exact because a bend is a power curve and a cut piece of it is the same curve.
  if (a > 0) {
    const at = pts.find((p) => p.x === a);
    out.push({ x: a, y: at ? at.y : lfoValueAt(shape, a), curve: 0 });
  }
  out.push({ x: a, y: y0, curve: 0 }, { x: b, y: y1, curve: 0 });
  if (b < 1) {
    // Where the shape leaves b: its bend is the one of the stretch b sits in.
    let k = 0;
    for (let i = 0; i < pts.length; i++) if (pts[i].x <= b) k = i;
    out.push({ x: b, y: heightAfter(shape, b), curve: pts[k].curve || 0 });
    for (const p of pts) if (p.x > b) out.push(pt(p));
  }
  const tidy = tidyPoints(out);
  return tidy.length > SHAPE_MAX_POINTS ? null : { points: tidy };
}

/**
 * Which cell of a grid of `grid` cells x falls in.
 * @param {number} x      0..1
 * @param {number} grid   cells across
 * @returns {number}
 */
export function cellAt(x, grid) {
  const n = Math.max(1, Math.round(grid));
  return Math.max(0, Math.min(n - 1, Math.floor(clamp(x, 0, 1) * n)));
}

/**
 * Paints one grid cell with a tool: 'step' a level line at height v; 'rampUp' a line from the
 * bottom up to v; 'rampDown' from v down to the bottom.
 * @param {Shape} shape
 * @param {string} tool
 * @param {number} cell
 * @param {number} grid
 * @param {number} v      0..1
 * @returns {Shape|null}
 */
export function paintCell(shape, tool, cell, grid, v) {
  const n = Math.max(1, Math.round(grid));
  const a = cell / n;
  const b = (cell + 1) / n;
  if (tool === 'rampUp') return paintSpan(shape, a, b, 0, v);
  if (tool === 'rampDown') return paintSpan(shape, a, b, v, 0);
  return paintSpan(shape, a, b, v, v);
}

/**
 * x on the grid (the nearest line).
 * @param {number} x
 * @param {number} grid
 * @returns {number}
 */
export function snapX(x, grid) {
  const n = Math.max(1, Math.round(grid));
  return clamp(Math.round(x * n) / n, 0, 1);
}

/**
 * Upside down. Exact: each stretch keeps its bend.
 * @param {Shape} shape
 * @returns {Shape}
 */
export function invertShape(shape) {
  return { points: shape.points.map((p) => ({ x: p.x, y: 1 - p.y, curve: p.curve || 0 })) };
}

/**
 * Back to front. A stretch that started slow now ends slow: its bend is turned the other way (close
 * to the mirror image; a bend is a power curve and its mirror image is not quite one). Flipping
 * twice gives the shape back exactly.
 * @param {Shape} shape
 * @returns {Shape}
 */
export function flipShape(shape) {
  const pts = shape.points;
  const n = pts.length;
  /** @type {Pt[]} */
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const before = i > 0 ? pts[i - 1].curve || 0 : 0;
    out.push({ x: 1 - pts[i].x, y: pts[i].y, curve: i > 0 ? (before === 0 ? 0 : -before) : 0 });
  }
  out[0].x = 0;
  out[n - 1].x = 1;
  return { points: out };
}

/**
 * The shape squeezed into the first half, and its back-to-front copy in the second half (a rise
 * becomes a rise and fall). Null when it would have too many points.
 * @param {Shape} shape
 * @returns {Shape|null}
 */
export function mirrorShape(shape) {
  const back = flipShape(shape).points;
  const out = [
    ...shape.points.map((p) => ({ x: p.x / 2, y: p.y, curve: p.curve || 0 })),
    ...back.map((p) => ({ x: 0.5 + p.x / 2, y: p.y, curve: p.curve || 0 })),
  ];
  const tidy = tidyPoints(out);
  return tidy.length > SHAPE_MAX_POINTS ? null : { points: tidy };
}

/**
 * A level line at height y (Clear).
 * @param {number} y
 * @returns {Shape}
 */
export function flatShape(y) {
  const v = clamp(y, 0, 1);
  return { points: [{ x: 0, y: v, curve: 0 }, { x: 1, y: v, curve: 0 }] };
}

/**
 * How many steps a shape has: the stretches between jumps that are level (a stair drawn with Step
 * counts each tread). 0 for a shape without level stretches.
 * @param {Shape} shape
 * @returns {number}
 */
export function stepCount(shape) {
  const pts = shape.points;
  let n = 0;
  for (let i = 0; i < pts.length - 1; i++) if (pts[i + 1].x > pts[i].x && pts[i + 1].y === pts[i].y) n++;
  return n;
}
