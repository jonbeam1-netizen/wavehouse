// A canvas that stays sharp at any window size, screen density and panel scale. The canvas fills
// its box (set by CSS), and is redrawn when the box changes size. Drawing code works in the
// canvas's own CSS pixels.
//
// A panel may be drawn smaller than it is laid out (the synth window scales its inside with the
// CSS "zoom" property, view/instrumentPanel.js). Then one CSS pixel of the canvas is less than one
// CSS pixel of the screen, so two things are looked after here:
//   - the bitmap is made as large as the canvas really is on the screen, in device pixels (the
//     browser tells: the "device-pixel-content-box" of a ResizeObserver), so it is never a bigger
//     picture squeezed small, which would be blurred;
//   - local(x, y) turns a spot measured on the screen (what the input layer hands to hit(x, y))
//     into the canvas's own CSS pixels.

import { el } from './dom.js';

/**
 * @typedef {Object} SharpCanvas
 * @property {HTMLCanvasElement} canvas
 * @property {() => void} redraw      draw now (call after the data changed)
 * @property {() => {w: number, h: number}} size   the box in the canvas's own CSS pixels
 * @property {(x: number, y: number) => {x: number, y: number}} local   a spot in screen pixels from
 *           the canvas's top left, as the canvas's own CSS pixels (the same spot when nothing is scaled)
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
  /** The box in the canvas's own CSS pixels. */
  let w = 0;
  let h = 0;
  /** The box in device pixels as the browser reports it, or 0 when it does not say. */
  let dw = 0;
  let dh = 0;

  /** @returns {void} */
  function redraw() {
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    let pw = Math.round(w * dpr);
    let ph = Math.round(h * dpr);
    let sx = dpr;
    let sy = dpr;
    // Drawn at another size than it is laid out (a scaled panel): the bitmap is as large as the
    // canvas is on the screen. A canvas that is not scaled is drawn exactly as it always was.
    if (dw && dh && (Math.abs(dw - w * dpr) >= 1 || Math.abs(dh - h * dpr) >= 1)) {
      pw = dw;
      ph = dh;
      sx = pw / w;
      sy = ph / h;
    }
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.clearRect(0, 0, w, h);
    draw(ctx, w, h);
  }

  /**
   * @param {number} x
   * @param {number} y
   * @returns {{x: number, y: number}}
   */
  function local(x, y) {
    if (!w || !h) return { x, y };
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return { x, y };
    return { x: x * w / r.width, y: y * h / r.height };
  }

  /**
   * The box changed: its own size, or the size it is drawn at.
   * @param {ResizeObserverEntry[]} entries
   * @returns {void}
   */
  function onBox(entries) {
    const entry = entries[entries.length - 1];
    const box = entry.contentRect;
    const dev = entry.devicePixelContentBoxSize && entry.devicePixelContentBoxSize[0];
    const nw = dev ? dev.inlineSize : 0;
    const nh = dev ? dev.blockSize : 0;
    if (box.width === w && box.height === h && nw === dw && nh === dh) return;
    w = box.width;
    h = box.height;
    dw = nw;
    dh = nh;
    redraw();
  }

  // The box size comes from the layout, so watch it rather than guess it. Two watchers: one for
  // the box itself, one for its size in device pixels, which also changes when only the scale
  // does (the same box, drawn smaller). A browser that cannot watch device pixels throws: then
  // the first watcher alone is how it was before.
  new ResizeObserver(onBox).observe(canvas);
  try { new ResizeObserver(onBox).observe(canvas, { box: 'device-pixel-content-box' }); } catch (e) { /* not known here */ }

  const sharp = { canvas, redraw, size: () => ({ w, h }), local };
  if (typeof WeakRef === 'function') made.add(new WeakRef(sharp));
  return sharp;
}
