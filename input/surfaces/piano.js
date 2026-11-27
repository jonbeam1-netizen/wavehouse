// What the pointer means on the piano keyboard strip: press a key to play it, slide along the keys
// to play the next ones (each new key lets go of the last), let go to stop. Lower on a key plays
// louder, the way a real key is struck harder near its front.
//
// The view's hit(x, y) must return a PianoHit (below) or null.

import { ACTION_NOTE_ON, ACTION_NOTE_OFF } from '../actions.js';

/**
 * @typedef {Object} PianoHit
 * @property {number} pitch   0..127
 * @property {number} depth   0..1, how far down the key the pointer is (0 = back, 1 = front)
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/** Softest and loudest velocity a click can give. */
const VEL_MIN = 0.35;
const VEL_MAX = 1;

/**
 * @param {PianoHit} hit
 * @returns {number}
 */
function velOf(hit) {
  return Math.round((VEL_MIN + (VEL_MAX - VEL_MIN) * Math.max(0, Math.min(1, hit.depth))) * 100) / 100;
}

/**
 * Lets go of the key the pointer holds, if any.
 * @param {SurfaceContext} ctx
 * @returns {void}
 */
function letGo(ctx) {
  if (ctx.state.pitch === undefined || ctx.state.pitch === null) return;
  ctx.emit(ACTION_NOTE_OFF, { pitch: ctx.state.pitch, via: 'pointer' });
  ctx.state.pitch = null;
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const pianoHandler = {
  press(ctx, hit) {
    const h = /** @type {PianoHit|null} */ (hit);
    letGo(ctx);
    if (!h) return;
    ctx.state.pitch = h.pitch;
    ctx.emit(ACTION_NOTE_ON, { pitch: h.pitch, vel: velOf(h), via: 'pointer' });
  },

  move(ctx, hit) {
    const h = /** @type {PianoHit|null} */ (hit);
    if (!h || h.pitch === ctx.state.pitch) return;
    letGo(ctx);
    ctx.state.pitch = h.pitch;
    ctx.emit(ACTION_NOTE_ON, { pitch: h.pitch, vel: velOf(h), via: 'pointer' });
  },

  release(ctx) { letGo(ctx); },
  cancel(ctx) { letGo(ctx); },
  // No doublePress: a quick second press is just another press on a piano.
};
