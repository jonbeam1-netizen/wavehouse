// What presses on a scroll strip mean (items 106, 107, 112: view/widgets/scrollStrip.js, the thin
// bar above the ruler of the Playlist, the Sequencer and the Piano roll). FL's way:
//   drag the thumb                   scroll through the time
//   click beside the thumb           the thumb jumps there (centred on the pointer), then drags on
//   drag an end of the thumb         zoom: more or less of the time shows (Playlist and Piano roll;
//                                    the other end stays put)
//   wheel over the strip             scroll sideways
// Every move is one viewChange { view, toStart, toVisible? } in the view's own units; the view's
// own actions (appPlaylist.js, appRoll.js, appSeq.js) keep it in range.

import { ACTION_VIEW_CHANGE } from '../actions.js';

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */
/** @typedef {import('../../view/widgets/scrollStrip.js').ScrollStripHit} ScrollStripHit */

/**
 * @param {SurfaceContext} ctx
 * @param {string} view
 * @param {number} toStart
 * @param {number} [toVisible]
 * @returns {void}
 */
function go(ctx, view, toStart, toVisible) {
  /** @type {Object<string, any>} */
  const a = { view, dx: 0, dy: 0, zoom: 1, anchor: 0, toStart: Math.max(0, toStart) };
  if (toVisible !== undefined) a.toVisible = toVisible;
  ctx.emit(ACTION_VIEW_CHANGE, a);
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const scrollStripHandler = {
  press(ctx, hit) {
    const h = /** @type {ScrollStripHit|null} */ (hit);
    ctx.state.drag = null;
    if (!h) return;
    const room = Math.max(0, h.total - h.visible);
    if (h.part === 'thumbStart' || h.part === 'thumbEnd') {
      ctx.state.drag = { kind: h.part, view: h.view, x0: h.x, start0: h.start, end0: h.start + h.visible, unitsPerPx: 1 / Math.max(1e-9, h.pxPerUnit), minVisible: h.visible / 16 };
      return;
    }
    let start0 = h.start;
    if (h.part === 'track') {
      // A click beside the thumb: it jumps so its middle is under the pointer.
      start0 = Math.min(room, Math.max(0, (h.x - h.thumbW / 2) * h.perPx));
      go(ctx, h.view, start0);
    }
    ctx.state.drag = { kind: 'thumb', view: h.view, x0: h.x, start0, perPx: h.perPx, room, last: start0 };
  },

  move(ctx, hit) {
    const h = /** @type {ScrollStripHit|null} */ (hit);
    const d = ctx.state.drag;
    if (!h || !d) return;
    const dx = h.x - d.x0;
    if (d.kind === 'thumb') {
      const to = Math.min(d.room, Math.max(0, d.start0 + dx * d.perPx));
      if (to === d.last) return;
      d.last = to;
      go(ctx, d.view, to);
      return;
    }
    if (d.kind === 'thumbStart') {
      const a = Math.max(0, Math.min(d.end0 - d.minVisible, d.start0 + dx * d.unitsPerPx));
      go(ctx, d.view, a, d.end0 - a);
      return;
    }
    const b = Math.max(d.start0 + d.minVisible, d.end0 + dx * d.unitsPerPx);
    go(ctx, d.view, d.start0, b - d.start0);
  },

  release(ctx) { ctx.state.drag = null; },
  cancel(ctx) { ctx.state.drag = null; },

  wheel(ctx, hit, w) {
    const h = /** @type {ScrollStripHit|null} */ (hit);
    if (!h) return;
    // Up / left goes back in time. A notch (about 100 px) moves about a tenth of what shows.
    const turn = Math.abs(w.dx) > Math.abs(w.dy) ? w.dx : w.dy;
    const to = Math.min(Math.max(0, h.total - h.visible), Math.max(0, h.start + (turn / 1000) * h.visible));
    go(ctx, h.view, to);
  },
};
