// What the pointer means on a small keyboard that picks one key (the sampler's root key strip,
// view/samplerPanel.js): a press sets the key, a drag along the keys moves it (one undo step for the
// whole drag), Escape puts it back. The key is an ordinary param, so it is a paramChange like a
// knob. It never draws and never reads a device.
//
// The view's hit(x, y) returns { scope, param, pitch, value } (pitch: the key under the pointer, or
// -1 off the keys; value: the param now), or null.

import { ACTION_PARAM_CHANGE } from '../actions.js';

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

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
export const keyPickHandler = {
  press(ctx, hit) {
    ctx.state.drag = null;
    if (!hit || !(hit.pitch >= 0)) return;
    const d = { scope: hit.scope, param: hit.param, v0: hit.value, last: hit.pitch, gesture: ctx.newGesture() };
    ctx.state.drag = d;
    send(ctx, d, hit.pitch, 'start');
  },

  move(ctx, hit) {
    const d = ctx.state.drag;
    if (!d || !hit || !(hit.pitch >= 0) || hit.pitch === d.last) return;
    d.last = hit.pitch;
    send(ctx, d, hit.pitch, 'move');
  },

  release(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (d) send(ctx, d, d.last, 'end');
  },

  cancel(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (d) send(ctx, d, d.v0, 'end');
  },
};
