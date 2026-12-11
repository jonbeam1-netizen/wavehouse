// The scroll strip (items 106, 107, 112): a thin bar above a time ruler. Its thumb shows which part
// of the time is in view (its width: how much shows, its place: where you are), and the player drags
// through the time with it. The Playlist, the Sequencer and the Piano roll each have one, so all
// three scroll the same way.
//
// It only draws. input/surfaces/scrollStrip.js gives presses their meaning (the strip is a surface
// named 'scrollStrip'; its hit says which view it belongs to). The light under the pointer is CSS
// (:hover), so nothing is redrawn while the pointer moves.
//
// The thumb is placed in percent of the strip, so a window resize needs no redraw. A thumb never
// gets narrower than --scroll-strip-min (px), so it stays easy to grab in a long song.

import { el, tokenPx } from './dom.js';

/**
 * What the strip shows, in the view's own units (song steps, pattern steps, px...).
 * @typedef {Object} ScrollSpan
 * @property {number} start     the first unit in view
 * @property {number} visible   how many units are in view
 * @property {number} total     how many units the strip stands for (it grows to hold start + visible)
 */

/**
 * What is under the pointer on a strip.
 * @typedef {Object} ScrollStripHit
 * @property {string} view       which view the strip scrolls ('playlist', 'roll', 'seq')
 * @property {'thumb'|'thumbStart'|'thumbEnd'|'track'} part
 * @property {number} x          px from the strip's left edge
 * @property {number} start      the span when the pointer was there
 * @property {number} visible
 * @property {number} total
 * @property {number} thumbX     the thumb's left edge (px)
 * @property {number} thumbW     the thumb's width (px)
 * @property {number} perPx      units per px of thumb travel
 * @property {number} pxPerUnit  px of strip per unit (for zooming by an end of the thumb)
 * @property {number} w          the strip's width (px)
 * @property {boolean} zoom      the thumb's ends zoom (drag an end: more or less shows)
 */

/**
 * @param {string} view                    the view the strip scrolls (said in every hit)
 * @param {{zoom?: boolean, hint?: string}} [opts]   zoom: the thumb's ends can be dragged to zoom
 * @returns {{el: HTMLElement, update: (span: ScrollSpan) => void, surface: {name: string, element: HTMLElement, hit: (x: number, y: number) => ScrollStripHit|null}}}
 */
export function createScrollStrip(view, opts) {
  const zoom = !!(opts && opts.zoom);
  const root = el('div', 'scroll-strip');
  root.dataset.hint = (opts && opts.hint) || 'scroll.strip';
  root.dataset.noMenu = '1';
  const thumb = el('div', 'scroll-strip-thumb');
  thumb.dataset.hint = zoom ? 'scroll.thumbZoom' : 'scroll.thumb';
  if (zoom) {
    const a = el('span', 'scroll-strip-end scroll-strip-end-start');
    const b = el('span', 'scroll-strip-end scroll-strip-end-end');
    a.dataset.hint = b.dataset.hint = 'scroll.thumbEnd';
    thumb.append(a, b);
  }
  root.append(thumb);
  /** @type {ScrollSpan} */
  let span = { start: 0, visible: 1, total: 1 };
  let key = '';

  /**
   * @param {ScrollSpan} s
   * @returns {{total: number, frac: number, part: number}} the span made safe: the share in view
   *   (part, 0..1) and where the thumb sits along its travel (frac, 0..1)
   */
  function shares(s) {
    const visible = Math.max(1e-6, s.visible);
    const total = Math.max(s.total, s.start + visible, visible);
    const part = Math.min(1, visible / total);
    const room = total - visible;
    const frac = room > 1e-9 ? Math.min(1, Math.max(0, s.start / room)) : 0;
    return { total, frac, part };
  }

  /**
   * Shows a span. Only a change touches the page.
   * @param {ScrollSpan} s
   * @returns {void}
   */
  function update(s) {
    span = { start: s.start, visible: s.visible, total: s.total };
    const { frac, part } = shares(span);
    const k = frac.toFixed(5) + '|' + part.toFixed(5);
    if (k === key) return;
    key = k;
    const width = 'max(var(--scroll-strip-min), ' + (part * 100).toFixed(4) + '%)';
    thumb.style.width = width;
    thumb.style.left = 'calc((100% - ' + width + ') * ' + frac.toFixed(5) + ')';
    root.classList.toggle('is-full', part >= 0.9999);
  }

  /**
   * @param {number} x
   * @param {number} y
   * @returns {ScrollStripHit|null}
   */
  function hit(x, y) {
    const w = root.clientWidth;
    if (!(w > 0)) return null;
    const { total, frac, part } = shares(span);
    const minW = tokenPx('--scroll-strip-min', 24);
    const thumbW = Math.min(w, Math.max(minW, part * w));
    const thumbX = (w - thumbW) * frac;
    const travel = Math.max(1, w - thumbW);
    const grab = Math.min(tokenPx('--scroll-strip-grab', 6), thumbW / 4);
    /** @type {ScrollStripHit['part']} */
    let where = 'track';
    if (x >= thumbX && x <= thumbX + thumbW) {
      where = zoom && x < thumbX + grab ? 'thumbStart' : zoom && x > thumbX + thumbW - grab ? 'thumbEnd' : 'thumb';
    }
    void y;
    return {
      view, part: where, x, start: span.start, visible: span.visible, total, thumbX, thumbW,
      perPx: (total - span.visible) / travel, pxPerUnit: w / total, w, zoom,
    };
  }

  return { el: root, update, surface: { name: 'scrollStrip', element: root, hit } };
}
