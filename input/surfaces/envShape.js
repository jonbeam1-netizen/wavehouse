// What the pointer means on the envelope picture (a drawing surface). The attack, decay and release
// parts can be bent by dragging them up or down; this file turns that into paramChange actions on
// the part's bend param (env1.attackCurve...), so a bend is an ordinary knob edit: one undo step
// per drag, sent to friends like any knob. It never draws and never reads a device.
//
//   drag a part up or down   bend it (up makes it bulge upwards; Shift = fine)
//   double-click a part      make it straight again
//
// Item 134: the synth's envelope (view/widgets/envelope.js createTimedEnvelope) also has points:
//   drag the peak            the attack time
//   drag the end of the hold the hold time
//   drag the end of the decay the decay time (across) and the sustain level (up and down)
//   drag the end of release  the release time
//   Shift = a quarter of the pointer's way. While the times are note lengths, a time lands on the
//   nearest length of the list. A point drag is one undo step (its edits share one gesture).
//   right-click the picture  its menu (the view names the action in the hit: `menu`)
//
// The view's hit(x, y) must always return an EnvHit (below); `stage` is '' when the pointer is
// not over a part that bends.

import { clamp } from '../paramMath.js';
import { ACTION_PARAM_CHANGE, ACTION_SURFACE_HOVER } from '../actions.js';

/**
 * The index of the length in `beats` nearest to `want` (beats).
 * @param {number[]} beats
 * @param {number} want
 * @returns {number}
 */
function nearestBeat(beats, want) {
  let best = 0;
  for (let i = 1; i < beats.length; i++) if (Math.abs(beats[i] - want) < Math.abs(beats[best] - want)) best = i;
  return best;
}

/**
 * @param {SurfaceContext} ctx
 * @param {string} scope
 * @param {string} param
 * @param {number} value
 * @param {'start'|'move'|'end'} phase
 * @param {string} gesture
 * @returns {void}
 */
function sendParam(ctx, scope, param, value, phase, gesture) {
  ctx.emit(ACTION_PARAM_CHANGE, { target: { scope, param }, value, phase, gesture, via: 'drag' });
}

/**
 * @typedef {Object} EnvHit
 * @property {string} scope    whose envelope (a track id)
 * @property {string} env      which envelope ('env1'...)
 * @property {''|'attack'|'decay'|'release'} stage
 * @property {number} bend     that part's bend now (-1..1)
 * @property {string} param    the bend's param id
 * @property {number} y        pointer height on the picture, CSS px from its top
 * @property {number} height   the picture's height in CSS px
 * @property {'point'|'bend'|''} [part]   item 134: a point (times, sustain) or a bend
 * @property {number} [x]            item 134: pointer across, CSS px from the picture's left
 * @property {number} [pxPerMs]      CSS px per ms on the picture
 * @property {{param: string, value: number, min: number, max: number, beats?: number[], beatMs?: number}} [time]
 *           the point's time: its param now (ms, or an index into `beats` when the times are note lengths)
 * @property {{param: string, value: number}} [sus]   the decay point's sustain param
 * @property {{action: string, data: Object<string, string>}} [menu]   a right click opens this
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
    if (h && h.part === 'point' && h.time) {
      const t = h.time;
      // A time in ms where the drag starts from (a note length is turned into ms at the tempo now).
      const ms0 = t.beats ? (t.beats[Math.round(t.value)] || 0) * (t.beatMs || 500) : t.value;
      ctx.state.drag = {
        kind: 'point', scope: h.scope, x: h.x || 0, y: h.y, ms0, time: t, last: t.value,
        sus: h.sus || null, sus0: h.sus ? h.sus.value : 0, lastSus: h.sus ? h.sus.value : 0,
        pxPerMs: Math.max(1e-6, h.pxPerMs || 1), height: Math.max(20, h.height), gesture: ctx.newGesture(), moved: false,
      };
      return;
    }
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
    if (d.kind === 'point') {
      const f = ctx.fine ? FINE : 1;
      const ms = Math.max(0, d.ms0 + (((h.x || 0) - d.x) * f) / d.pxPerMs);
      const t = d.time;
      const value = t.beats ? nearestBeat(t.beats, ms / (t.beatMs || 500)) : clamp(Math.round(ms * 10) / 10, t.min, t.max);
      const phase = d.moved ? 'move' : 'start';
      if (value !== d.last) {
        d.last = value;
        sendParam(ctx, d.scope, t.param, value, phase, d.gesture);
        d.moved = true;
      }
      if (d.sus) {
        const sus = clamp(Math.round((d.sus0 + ((d.y - h.y) * f) / d.height) * 1000) / 1000, 0, 1);
        if (sus !== d.lastSus) {
          d.lastSus = sus;
          sendParam(ctx, d.scope, d.sus.param, sus, d.moved ? 'move' : 'start', d.gesture);
          d.moved = true;
        }
      }
      return;
    }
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
    if (d && d.kind === 'point') {
      if (d.moved) {
        sendParam(ctx, d.scope, d.time.param, d.last, 'end', d.gesture);
        if (d.sus) sendParam(ctx, d.scope, d.sus.param, d.lastSus, 'end', d.gesture);
      }
      return;
    }
    if (d && d.moved) send(ctx, d, d.last, 'end');
  },

  cancel(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (d && d.kind === 'point') {
      // Escape mid-drag puts the times back, inside the same undo step.
      if (d.moved) {
        sendParam(ctx, d.scope, d.time.param, d.time.value, 'end', d.gesture);
        if (d.sus) sendParam(ctx, d.scope, d.sus.param, d.sus0, 'end', d.gesture);
      }
      return;
    }
    if (d && d.moved) send(ctx, d, d.last, 'end');
  },

  secondaryPress(ctx, hit) {
    const h = /** @type {EnvHit|null} */ (hit);
    if (h && h.menu) ctx.emit(h.menu.action, Object.assign({}, h.menu.data));
  },

  doublePress(ctx, hit) {
    const h = /** @type {EnvHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h || !h.stage || h.part === 'point' || h.bend === 0) return;
    send(ctx, { scope: h.scope, param: h.param, gesture: ctx.newGesture() }, 0, 'end');
  },

  hover(ctx, hit, surfaceName) {
    const h = /** @type {EnvHit|null} */ (hit);
    // Item 134: a point is 'p:attack', a bend dot 'b:decay' (the sampler's picture: the stage alone).
    const stage = h && h.stage ? (h.part === 'point' ? 'p:' : h.part === 'bend' ? 'b:' : '') + h.stage : '';
    const key = stage ? h.env + ':' + stage : '';
    if (key === ctx.state.hoverKey) return;
    ctx.state.hoverKey = key;
    ctx.emit(ACTION_SURFACE_HOVER, { surface: surfaceName, target: key ? { env: h ? h.env : '', stage } : null });
  },
};
