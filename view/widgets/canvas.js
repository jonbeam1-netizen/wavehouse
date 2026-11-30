// A canvas that stays sharp at any window size and screen density. The canvas fills its box (set
// by CSS), and is redrawn when the box changes size. Drawing code works in CSS pixels.

import { el } from './dom.js';

/**
 * @typedef {Object} SharpCanvas
 * @property {HTMLCanvasElement} canvas
 * @property {() => void} redraw      draw now (call after the data changed)
 * @property {() => {w: number, h: number}} size   the box in CSS pixels
 */

/**
 * Every canvas made here that is still alive, so a change of theme can redraw them all. Held
 * weakly: a canvas that was thrown away drops out on its own.
 * @type {Set<WeakRef<SharpCanvas>>}
 */
const made = new Set();

/**
 * Redraws every sharp canvas that is on the page (the theme changed).
 * @returns {void}
 */
export function redrawAllCanvases() {
  for (const ref of [...made]) {
    const c = ref.deref();
    if (!c) { made.delete(ref); continue; }
    if (c.canvas.isConnected) c.redraw();
  }
}

/**
 * @param {string} className
 * @param {(ctx: CanvasRenderingContext2D, w: number, h: number) => void} draw
 * @returns {SharpCanvas}
 */
export function createSharpCanvas(className, draw) {
  const canvas = /** @type {HTMLCanvasElement} */ (el('canvas', className));
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  let w = 0;
  let h = 0;

  /** @returns {void} */
  function redraw() {
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    draw(ctx, w, h);
  }

  // The box size comes from the layout, so watch it rather than guess it.
  const watcher = new ResizeObserver((entries) => {
    const box = entries[entries.length - 1].contentRect;
    if (box.width === w && box.height === h) return;
    w = box.width;
    h = box.height;
    redraw();
  });
  watcher.observe(canvas);

  const sharp = { canvas, redraw, size: () => ({ w, h }) };
  if (typeof WeakRef === 'function') made.add(new WeakRef(sharp));
  return sharp;
}
