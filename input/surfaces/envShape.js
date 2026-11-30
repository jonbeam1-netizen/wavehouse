// What the pointer means on the envelope picture (a drawing surface). The attack, decay and release
// parts can be bent by dragging them up or down; this file turns that into paramChange actions on
// the part's bend param (env1.attackCurve...), so a bend is an ordinary knob edit: one undo step
// per drag, sent to friends like any knob. It never draws and never reads a device.
//
//   drag a part up or down   bend it (up makes it bulge upwards; Shift = fine)
//   double-click a part      make it straight again
//
// The view's hit(x, y) must always return an EnvHit (below); `stage` is '' when the pointer is
// not over a part that bends.

import { clamp } from '../paramMath.js';
import { ACTION_PARAM_CHANGE, ACTION_SURFACE_HOVER } from '../actions.js';

/**
 * @typedef {Object} EnvHit
 * @property {string} scope    whose envelope (a track id)
 * @property {string} env      which envelope ('env1'...)
 * @property {''|'attack'|'decay'|'release'} stage
 * @property {number} bend     that part's bend now (-1..1)
 * @property {string} param    the bend's param id
 * @property {number} y        pointer height on the picture, CSS px from its top
 * @property {number} height   the picture's height in CSS px
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/** How much one full height of drag bends a part, and how much less with Shift. */
const BEND_PER_HEIGHT = 2.4;
const FINE = 0.25;

/**
 * @param {SurfaceContext} ctx
 * @param {any} drag
 * @param {number} value
 * @param {'start'|'move'|'end'} phase
 * @returns {void}
 */
function send(ctx, drag, value, phase) {
  ctx.emit(ACTION_PARAM_CHANGE, { target: { scope: drag.scope, param: drag.param }, value, phase, gesture: drag.gesture, via: 'drag' });
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const envShapeHandler = {
  press(ctx, hit) {
    const h = /** @type {EnvHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h || !h.stage) return;
    // The attack rises, so a bulge upwards is a bend below zero there; decay and release fall.
    ctx.state.drag = {
      scope: h.scope, param: h.param, y: h.y, bend: h.bend, last: h.bend, height: Math.max(20, h.height),
      sign: h.stage === 'attack' ? -1 : 1, gesture: ctx.newGesture(), moved: false,
    };
  },

  move(ctx, hit) {
    const d = ctx.state.drag;
    const h = /** @type {EnvHit|null} */ (hit);
    if (!d || !h) return;
    const up = (d.y - h.y) / d.height;
    const value = clamp(d.bend + d.sign * up * BEND_PER_HEIGHT * (ctx.fine ? FINE : 1), -1, 1);
    if (value === d.last) return;
    d.last = value;
    send(ctx, d, value, d.moved ? 'move' : 'start');
    d.moved = true;
  },

  release(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (d && d.moved) send(ctx, d, d.last, 'end');
  },

  cancel(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (d && d.moved) send(ctx, d, d.last, 'end');
  },

  doublePress(ctx, hit) {
    const h = /** @type {EnvHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h || !h.stage || h.bend === 0) return;
    send(ctx, { scope: h.scope, param: h.param, gesture: ctx.newGesture() }, 0, 'end');
  },

  hover(ctx, hit, surfaceName) {
    const h = /** @type {EnvHit|null} */ (hit);
    const key = h && h.stage ? h.env + ':' + h.stage : '';
    if (key === ctx.state.hoverKey) return;
    ctx.state.hoverKey = key;
    ctx.emit(ACTION_SURFACE_HOVER, { surface: surfaceName, target: key ? { env: h ? h.env : '', stage: h ? h.stage : '' } : null });
  },
};
