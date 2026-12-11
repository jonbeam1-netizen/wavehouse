// What the pointer means on the sampler's wave picture (a drawing surface, view/samplerWave.js).
// The marks on the wave are the sampler's own params, so a drag is an ordinary paramChange: one
// undo step per drag (one gesture), sent to friends like a knob. It never draws and never reads a
// device.
//
//   drag a mark          moves it: Start, End, Loop start, Loop end (shares of the sound), or the
//                        end of a fade (Fade in, Fade out: worked out in ms of the sound at its own
//                        pitch). Shift = fine. Escape puts it back.
//   double-click a mark  puts it back to its start value
//   wheel                zooms the wave in or out round the pointer (Shift + wheel scrolls)
//   drag the wave        scrolls it sideways while zoomed in (also the middle button)
//   double-click the wave  shows the whole sound again
//
// The view's hit(x, y) returns a WaveHit (below), or null outside the picture.

import { ACTION_PARAM_CHANGE, ACTION_SURFACE_HOVER, ACTION_WAVE_VIEW } from '../actions.js';

/**
 * @typedef {Object} WaveHit
 * @property {string} scope       the track id
 * @property {''|'start'|'end'|'loopStart'|'loopEnd'|'fadeIn'|'fadeOut'|'wave'} part   what is under the pointer
 * @property {string} param       the param of that mark ('' for the wave)
 * @property {number} value       its value now
 * @property {number} reset       its start value
 * @property {number} share       the place under the pointer, as a share of the whole sound (0..1, kept inside)
 * @property {number} anchor      a fade: the share it is counted from (Start or End)
 * @property {number} dir         a fade: 1 when it grows to the right of its anchor, -1 to the left
 * @property {number} lenMs       how long the whole sound is (ms), for the fades
 * @property {number} x           the pointer across the picture, in the picture's own px
 * @property {number} w           the picture's width, in its own px
 * @property {number} from        the share shown at the left edge
 * @property {number} to          the share shown at the right edge
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/** Shift makes a mark move this much of the pointer's way. */
const FINE = 0.25;
/** One wheel notch zooms by this factor. */
const ZOOM_STEP = 1.25;

/**
 * The value a mark takes with the pointer at `share`.
 * @param {any} d   the drag
 * @param {number} share
 * @returns {number}
 */
function valueAt(d, share) {
  if (d.fade) return Math.max(0, Math.round(d.dir * (share - d.anchor) * d.lenMs * 10) / 10);
  return Math.min(1, Math.max(0, share));
}

/**
 * @param {SurfaceContext} ctx
 * @param {any} d
 * @param {number} value
 * @param {'start'|'move'|'end'} phase
 * @returns {void}
 */
function send(ctx, d, value, phase) {
  ctx.emit(ACTION_PARAM_CHANGE, { target: { scope: d.scope, param: d.param }, value, phase, gesture: d.gesture, via: 'drag' });
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const waveMarksHandler = {
  press(ctx, hit) {
    const h = /** @type {WaveHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h || !h.part) return;
    if (h.part === 'wave') {
      // Scrolling: only while zoomed in.
      if (h.to - h.from < 0.999) ctx.state.drag = { kind: 'scroll', scope: h.scope, x0: h.x, w: Math.max(1, h.w), span: h.to - h.from, last: 0 };
      return;
    }
    const fade = h.part === 'fadeIn' || h.part === 'fadeOut';
    ctx.state.drag = {
      kind: 'mark', scope: h.scope, param: h.param, v0: h.value, s0: h.share, last: h.value, fade,
      anchor: h.anchor, dir: h.dir, lenMs: h.lenMs, gesture: ctx.newGesture(), moved: false,
    };
  },

  move(ctx, hit) {
    const d = ctx.state.drag;
    const h = /** @type {WaveHit|null} */ (hit);
    if (!d || !h) return;
    if (d.kind === 'scroll') {
      const shift = -((h.x - d.x0) / d.w) * d.span;
      const step = shift - d.last;
      if (Math.abs(step) < 1e-6) return;
      d.last = shift;
      ctx.emit(ACTION_WAVE_VIEW, { scope: d.scope, shift: step });
      return;
    }
    // Fine: a quarter of the pointer's way from where the press began.
    const share = ctx.fine ? d.s0 + (h.share - d.s0) * FINE : h.share;
    const value = valueAt(d, share);
    if (value === d.last && d.moved) return;
    d.last = value;
    send(ctx, d, value, d.moved ? 'move' : 'start');
    d.moved = true;
  },

  release(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (d && d.kind === 'mark' && d.moved) send(ctx, d, d.last, 'end');
  },

  cancel(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    // Escape mid-drag: the mark goes back, inside the same undo step.
    if (d && d.kind === 'mark' && d.moved) send(ctx, d, d.v0, 'end');
  },

  doublePress(ctx, hit) {
    const h = /** @type {WaveHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h || !h.part) return;
    if (h.part === 'wave') { ctx.emit(ACTION_WAVE_VIEW, { scope: h.scope, fit: true }); return; }
    if (h.value !== h.reset) send(ctx, { scope: h.scope, param: h.param, gesture: ctx.newGesture() }, h.reset, 'end');
  },

  wheel(ctx, hit, w) {
    const h = /** @type {WaveHit|null} */ (hit);
    if (!h) return;
    const dy = w.dy || w.dx;
    if (!dy) return;
    if (w.shift) ctx.emit(ACTION_WAVE_VIEW, { scope: h.scope, shift: (dy > 0 ? 0.1 : -0.1) * (h.to - h.from) });
    else ctx.emit(ACTION_WAVE_VIEW, { scope: h.scope, zoom: dy > 0 ? 1 / ZOOM_STEP : ZOOM_STEP, at: h.share });
  },

  // Item 64: a pinch zooms the picture round the point between the fingers (as the wheel).
  pinch(ctx, hit, z) {
    const h = /** @type {WaveHit|null} */ (hit);
    const k = z.scaleX !== 1 ? z.scaleX : z.scale;
    if (!h || k === 1) return;
    ctx.emit(ACTION_WAVE_VIEW, { scope: h.scope, zoom: k, at: h.share });
  },

  pan(ctx, hit, d) {
    const h = /** @type {WaveHit|null} */ (hit);
    if (!h || !d.dx) return;
    ctx.emit(ACTION_WAVE_VIEW, { scope: h.scope, shift: -(d.dx / Math.max(1, h.w)) * (h.to - h.from) });
  },

  hover(ctx, hit, surfaceName) {
    const h = /** @type {WaveHit|null} */ (hit);
    const part = h && h.part && h.part !== 'wave' ? h.part : '';
    const key = part && h ? h.scope + ':' + part : '';
    if (key === ctx.state.hoverKey) return;
    ctx.state.hoverKey = key;
    ctx.emit(ACTION_SURFACE_HOVER, { surface: surfaceName, target: part && h ? { scope: h.scope, part, param: h.param } : null });
  },
};
