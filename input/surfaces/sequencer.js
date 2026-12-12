// What the pointer means on the sequencer's grid:
//   left press on a step         put a hit there, or take it away (the step toggles)
//   left-drag                    paint more steps the same way as the first one
//   right press on a step        rub the hit out
//   right-drag                   rub out along the way
//   drag a row's end marker      set that row's own loop length (right click on it: loop with the
//                                pattern again; Escape during the drag: back to what it was)
//   press a folded kit's line    open the kit, as its arrow does (item 127)
//   press an opened kit's or synth's own line (the band over its rows)   fold it again
//   (a synth's picture of its notes does nothing: its piano roll button opens the piano roll)
// One whole drag is one undo step. The step under the pointer is reported for highlighting.
//   Shift + wheel, or a sideways wheel   scroll through the bars (item 112, as the playlist); the
//                                plain wheel scrolls the rows up and down as the page does
//
// On the ruler above it (seqRulerHandler, item 126):
//   drag the end handle          the pattern is as many beats long as you like (Shift: steps): its
//                                length is set by hand (song format 18), the playlist's blocks
//                                that were as long as it follow. Right click: back to Auto (as
//                                long as what is in it). Escape during the drag: back to what it
//                                was. One whole drag is one undo step.
//
// A step past a row's own loop length is a ghost: a picture of the step that will play there. The
// view's hit() already answers with the real step behind it, so painting on a ghost paints the
// step it is a picture of.
//
// The view's hit(x, y) returns a SeqHit (below) or null.

import { ACTION_STEP_SET, ACTION_SEQ_FOLD, ACTION_SURFACE_HOVER, ACTION_SEQ_ROW_END, ACTION_VIEW_CHANGE, ACTION_PATTERN_LENGTH } from '../actions.js';
import { pointerAt } from './pianoRoll.js';

/**
 * @typedef {Object} SeqHit
 * @property {'cell'|'notes'|'fold'|'rowEnd'|'none'} part   fold: a line that opens or folds (on: it is open)
 * @property {string} trackId   '' when the pointer is on no row
 * @property {number} pitch     the row (drums: 36 + pad index); -1 on a track's own row
 * @property {number} tick      where the real step under the pointer starts, in ticks (cells)
 * @property {number} grid      ticks per shown step
 * @property {number} col       which shown cell the pointer is over (for the highlight)
 * @property {boolean} on       the step has a hit now
 * @property {boolean} ghost    the pointer is on a ghost step (tick is the real step it shows)
 * @property {number} limit     where the row's real steps end, in ticks
 * @property {number} endStep   the 16th-step line nearest the pointer (for dragging a row's end)
 * @property {number} own       the row's stored loop length in steps, 0 when it has none (rowEnd)
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/** Ticks in one 16th step. */
const TPS = 24;

/**
 * Tells the view which step is under the pointer, only when it changed.
 * @param {SurfaceContext} ctx
 * @param {SeqHit|null} h
 * @returns {void}
 */
function showHover(ctx, h) {
  const on = h && (h.part === 'cell' || h.part === 'rowEnd' || h.part === 'fold' || h.part === 'notes') ? h : null;
  // Item 127: a whole line (open or fold it; a synth's notes picture) is one place, whatever the column.
  const strip = !on ? '' : on.part === 'fold' ? (on.on ? 'close' : 'open') : on.part === 'notes' ? 'notes' : '';
  const key = on ? on.trackId + '|' + on.pitch + '|' + (strip ? strip : on.col) + '|' + on.part : '';
  if (key === (ctx.state.hoverKey || '')) return;
  ctx.state.hoverKey = key;
  ctx.emit(ACTION_SURFACE_HOVER, { surface: 'sequencer', target: on ? { trackId: on.trackId, pitch: on.pitch, col: on.col, end: on.part === 'rowEnd', strip } : null });
}

/**
 * Starts a paint (on) or rub-out (off) drag on a step.
 * @param {SurfaceContext} ctx
 * @param {SeqHit} h
 * @param {boolean} on
 * @returns {void}
 */
function begin(ctx, h, on) {
  const drag = { kind: 'paint', on, gesture: ctx.newGesture(), done: new Set([h.trackId + '|' + h.pitch + '|' + h.tick]), last: { trackId: h.trackId, pitch: h.pitch, col: h.col } };
  ctx.state.drag = drag;
  showHover(ctx, h);
  ctx.emit(ACTION_STEP_SET, { trackId: h.trackId, pitch: h.pitch, tick: h.tick, grid: h.grid, on, phase: 'start', gesture: drag.gesture });
}

/**
 * Carries the drag on to the step under the pointer.
 * @param {SurfaceContext} ctx
 * @param {SeqHit|null} h
 * @returns {void}
 */
function carryOn(ctx, h) {
  const drag = ctx.state.drag;
  if (drag && drag.kind === 'end') {
    // The end marker follows the pointer along the 16th-step lines, whatever row it is over.
    if (!h || h.endStep === drag.last) return;
    drag.last = h.endStep;
    ctx.emit(ACTION_SEQ_ROW_END, { trackId: drag.trackId, pitch: drag.pitch, steps: h.endStep, phase: drag.moved ? 'move' : 'start', gesture: drag.gesture });
    drag.moved = true;
    return;
  }
  showHover(ctx, h);
  if (!drag || !h || h.part !== 'cell') return;
  // A fast drag skips cells between two pointer moves: along one row they are painted too. Only
  // the cell under the pointer is known exactly (the others are worked out from it), which is
  // right for every cell of a row that has no ghost steps and close enough for one that has.
  const last = drag.last;
  const sameRow = last && last.trackId === h.trackId && last.pitch === h.pitch;
  const from = sameRow ? last.col : h.col;
  const dir = h.col >= from ? 1 : -1;
  for (let c = from; dir > 0 ? c <= h.col : c >= h.col; c += dir) {
    // A cell between the two pointer places: the same row, shifted from the cell we know.
    const tick = h.tick + (c - h.col) * h.grid;
    if (c !== h.col && (tick < 0 || tick >= h.limit || h.ghost)) continue;
    const key = h.trackId + '|' + h.pitch + '|' + tick;
    if (drag.done.has(key)) continue;
    drag.done.add(key);
    // app.js skips a cell that is already the way the drag makes it.
    ctx.emit(ACTION_STEP_SET, { trackId: h.trackId, pitch: h.pitch, tick, grid: h.grid, on: drag.on, phase: 'move', gesture: drag.gesture });
  }
  drag.last = { trackId: h.trackId, pitch: h.pitch, col: h.col };
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const sequencerHandler = {
  press(ctx, hit) {
    const h = /** @type {SeqHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h) return;
    if (h.part === 'fold') { ctx.emit(ACTION_SEQ_FOLD, { id: h.trackId }); return; }
    if (h.part === 'rowEnd') {
      ctx.state.drag = { kind: 'end', trackId: h.trackId, pitch: h.pitch, gesture: ctx.newGesture(), last: -1, own: h.own, moved: false };
      return;
    }
    if (h.part !== 'cell') return;
    // The first step decides the drag: paint hits where there were none, or rub them out.
    begin(ctx, h, !h.on);
  },

  move(ctx, hit) { carryOn(ctx, /** @type {SeqHit|null} */ (hit)); },

  release(ctx) { ctx.state.drag = null; },

  // The right button always rubs out, on the step pressed and along the drag. On a row's end
  // marker it takes the row's own length away.
  secondaryPress(ctx, hit) {
    const h = /** @type {SeqHit|null} */ (hit);
    ctx.state.drag = null;
    if (h && h.part === 'rowEnd') { ctx.emit(ACTION_SEQ_ROW_END, { trackId: h.trackId, pitch: h.pitch, steps: 0, phase: 'end', gesture: ctx.newGesture() }); return; }
    if (h && h.part === 'cell') begin(ctx, h, false);
  },

  secondaryMove(ctx, hit) { carryOn(ctx, /** @type {SeqHit|null} */ (hit)); },

  secondaryRelease(ctx) { ctx.state.drag = null; },

  hover(ctx, hit) {
    const h = /** @type {SeqHit|null} */ (hit);
    showHover(ctx, h);
    const onRow = h && h.trackId ? h : null;
    pointerAt(ctx, 'sequencer', onRow ? { step: (onRow.col + 0.5) * onRow.grid / TPS, row: -1, trackId: onRow.trackId, pad: onRow.pitch < 0 ? -1 : onRow.pitch - 36 } : null);
  },

  // Item 112: Shift + wheel (or a sideways wheel) scrolls through the bars, in px; the plain wheel is
  // left to the page, which scrolls the rows.
  wheel(ctx, hit, w) {
    const sideways = w.shift ? (Math.abs(w.dy) > Math.abs(w.dx) ? w.dy : w.dx) : w.dx;
    if (!sideways || w.ctrl || w.alt || (!w.shift && Math.abs(w.dx) <= Math.abs(w.dy))) return false;
    ctx.emit(ACTION_VIEW_CHANGE, { view: 'seq', dx: sideways, dy: 0, zoom: 1, anchor: 0 });
    return true;
  },

  cancel(ctx) {
    const drag = ctx.state.drag;
    ctx.state.drag = null;
    // Escape while dragging a row's end: its length goes back, inside the same undo step.
    if (drag && drag.kind === 'end' && drag.moved) ctx.emit(ACTION_SEQ_ROW_END, { trackId: drag.trackId, pitch: drag.pitch, steps: drag.own, phase: 'end', gesture: drag.gesture });
  },
};

/**
 * @typedef {Object} SeqRulerHit
 * @property {'end'|'none'} part   on the end handle, or elsewhere on the ruler
 * @property {number} at           the pointer's place in 16th steps (not rounded)
 * @property {number} length       the picked pattern's length now, in 16th steps
 * @property {number} fixed        its length set by hand, or 0 when it is Auto
 */

/** Item 126: one beat, in 16th steps (the end handle snaps to beats; Shift: to steps). */
const BEAT_STEPS = 4;

/**
 * Item 126: the sequencer's ruler: its end handle sets the picked pattern's length (in the song).
 * @type {import('../surfaces.js').SurfaceHandler}
 */
export const seqRulerHandler = {
  press(ctx, hit) {
    const h = /** @type {SeqRulerHit|null} */ (hit);
    ctx.state.drag = h && h.part === 'end' ? { from: h.fixed, last: h.length, moved: false, gesture: ctx.newGesture() } : null;
  },

  move(ctx, hit) {
    const h = /** @type {SeqRulerHit|null} */ (hit);
    const drag = ctx.state.drag;
    if (!drag || !h) return;
    const unit = ctx.mods.shift ? 1 : BEAT_STEPS;
    const steps = Math.max(unit, Math.round(h.at / unit) * unit);
    if (steps === drag.last) return;
    drag.last = steps;
    drag.moved = true;
    ctx.emit(ACTION_PATTERN_LENGTH, { steps, gesture: drag.gesture });
  },

  release(ctx) { ctx.state.drag = null; },

  secondaryPress(ctx, hit) {
    const h = /** @type {SeqRulerHit|null} */ (hit);
    ctx.state.drag = null;
    if (h && h.part === 'end') ctx.emit(ACTION_PATTERN_LENGTH, { steps: 0, gesture: ctx.newGesture() });
  },

  cancel(ctx) {
    const drag = ctx.state.drag;
    ctx.state.drag = null;
    if (drag && drag.moved) ctx.emit(ACTION_PATTERN_LENGTH, { steps: drag.from, gesture: drag.gesture });
  },
};
