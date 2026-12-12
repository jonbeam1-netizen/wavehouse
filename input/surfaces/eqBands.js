// What the pointer means on an EQ's picture in its effect window (item 118b, a drawing surface).
// The three band dots can be dragged; this file turns that into paramChange actions on the band's
// knobs (lowFreq, lowGain, lowWidth...), so a drag is an ordinary knob edit: one undo step per
// drag, sent to friends like any knob. It never draws and never reads a device.
//
//   drag a dot left / right   its frequency (Shift: fine)
//   drag a dot up / down      its gain (Shift: fine)
//   wheel over a dot          its width (up: narrower, down: wider; quick turns are one undo step)
//   double-click a dot        its gain back to 0 dB
//
// The view's hit(x, y) gives an EqBandHit (view/fxPictures.js); band is '' when no dot is near.

import { clamp, snapValue } from '../paramMath.js';
import { ACTION_PARAM_CHANGE } from '../actions.js';

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/** How much slower a drag or the wheel is with Shift held. */
const FINE = 0.2;
/** The picture runs from 20 Hz to 20 kHz: its width is this many e-folds of frequency. */
const SPAN = Math.log(1000);
/** Width change per wheel notch (a factor), and how close wheel turns must be to share an undo step. */
const WHEEL_FACTOR = 1.15;
const WHEEL_JOIN_MS = 600;

/**
 * @param {SurfaceContext} ctx
 * @param {string} scope
 * @param {string} param
 * @param {number} value
 * @param {'start'|'move'|'end'} phase
 * @param {string} gesture
 * @param {string} via
 * @returns {void}
 */
function send(ctx, scope, param, value, phase, gesture, via) {
  ctx.emit(ACTION_PARAM_CHANGE, { target: { scope, param }, value, phase, gesture, via });
}

/**
 * A value inside its knob's range, snapped as the knob snaps it.
 * @param {number} v
 * @param {any} def
 * @returns {number}
 */
function fit(v, def) {
  return snapValue(clamp(v, def.min, def.max), def);
}

/**
 * A drag ends: its last values close the undo step.
 * @param {SurfaceContext} ctx
 * @returns {void}
 */
function finish(ctx) {
  const d = ctx.state.drag;
  ctx.state.drag = null;
  if (!d || !d.moved) return;
  send(ctx, d.scope, d.band + 'Freq', d.lastFreq, 'end', d.gesture, 'drag');
  send(ctx, d.scope, d.band + 'Gain', d.lastGain, 'end', d.gesture, 'drag');
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const eqBandsHandler = {
  press(ctx, hit) {
    ctx.state.drag = null;
    if (!hit || !hit.band || !hit.defs) return;
    ctx.state.drag = {
      scope: hit.scope, band: hit.band, defs: hit.defs, x: hit.x, y: hit.y,
      freq: hit.freq, gain: hit.gain, lastFreq: hit.freq, lastGain: hit.gain,
      w: Math.max(40, hit.w), h: Math.max(20, hit.h), dbSpan: hit.dbSpan,
      gesture: ctx.newGesture(), moved: false,
    };
  },

  move(ctx, hit) {
    const d = ctx.state.drag;
    if (!d || !hit) return;
    const k = ctx.fine ? FINE : 1;
    const freq = fit(d.freq * Math.exp(((hit.x - d.x) / d.w) * SPAN * k), d.defs.freq);
    const gain = fit(d.gain - ((hit.y - d.y) / d.h) * d.dbSpan * k, d.defs.gain);
    if (freq === d.lastFreq && gain === d.lastGain) return;
    const phase = d.moved ? 'move' : 'start';
    if (freq !== d.lastFreq) send(ctx, d.scope, d.band + 'Freq', freq, phase, d.gesture, 'drag');
    if (gain !== d.lastGain) send(ctx, d.scope, d.band + 'Gain', gain, phase, d.gesture, 'drag');
    d.lastFreq = freq;
    d.lastGain = gain;
    d.moved = true;
  },

  release(ctx) {
    finish(ctx);
  },

  cancel(ctx) {
    finish(ctx);
  },

  doublePress(ctx, hit) {
    ctx.state.drag = null;
    if (!hit || !hit.band || !hit.defs) return false;
    if (hit.gain !== 0) send(ctx, hit.scope, hit.band + 'Gain', fit(0, hit.defs.gain), 'end', ctx.newGesture(), 'drag');
    return true;
  },

  wheel(ctx, hit, wh) {
    if (!hit || !hit.band || !hit.defs) return false;
    const now = performance.now();
    const key = hit.scope + '|' + hit.band;
    const last = ctx.state.wheel;
    // Quick turns on the same dot build on the value just sent and share one undo step.
    const joined = last && last.key === key && now - last.at < WHEEL_JOIN_MS;
    const base = joined ? last.value : hit.width;
    const notches = -wh.dy / 100;
    const value = fit(base * Math.pow(WHEEL_FACTOR, -notches * (ctx.fine || wh.shift ? FINE : 1)), hit.defs.width);
    const gesture = joined ? last.gesture : ctx.newGesture();
    ctx.state.wheel = { key, at: now, value, gesture };
    if (value !== base) send(ctx, hit.scope, hit.band + 'Width', value, 'end', gesture, 'wheel');
    return true;
  },
};
