// Item 92: the boxes a straight stroke of the pointer passes through. A fast drag gives the input
// layer only a few pointer events, far apart; the blocks between two of them must not be missed
// (a right-drag rubs out every block on its path, a knife cuts every block it crosses). Pure maths,
// no page or song access, so any surface can use it.

/**
 * @typedef {Object} Rect
 * @property {number} x
 * @property {number} y
 * @property {number} w
 * @property {number} h
 */

/**
 * The part of the stroke from (x0, y0) to (x1, y1) that lies inside a box (edges count), as
 * fractions of the stroke (Liang-Barsky). Null when the stroke misses the box.
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {Rect} r
 * @returns {{t0: number, t1: number}|null}
 */
export function clipStroke(x0, y0, x1, y1, r) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [x0 - r.x, r.x + r.w - x0, y0 - r.y, r.y + r.h - y0];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
      continue;
    }
    const t = q[i] / p[i];
    if (p[i] < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
    else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return { t0, t1 };
}

/**
 * The ids of the boxes the stroke passes through, in the order given.
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {(Rect & {id: string})[]} rects
 * @returns {string[]}
 */
export function idsOnStroke(x0, y0, x1, y1, rects) {
  const out = [];
  for (const r of rects) if (clipStroke(x0, y0, x1, y1, r)) out.push(r.id);
  return out;
}

/**
 * Where the stroke crosses each box it passes through: the x of the middle of the part inside it
 * (a straight up-and-down knife crosses every box at its own x).
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {(Rect & {id: string})[]} rects
 * @returns {{id: string, x: number}[]}
 */
export function crossings(x0, y0, x1, y1, rects) {
  const out = [];
  for (const r of rects) {
    const c = clipStroke(x0, y0, x1, y1, r);
    if (c) out.push({ id: r.id, x: x0 + (x1 - x0) * ((c.t0 + c.t1) / 2) });
  }
  return out;
}
