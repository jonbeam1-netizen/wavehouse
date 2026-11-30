// The filter response picture: how loud each frequency comes out, from 20 Hz to 20 kHz (left to
// right, in octaves) and from -36 to +24 dB (bottom to top). It draws one curve per filter it is
// given; the caller works the curves out from the real filter formulas (view/synth/filterMath.js).

import { el, token, tokenNumber } from './dom.js';
import { createSharpCanvas } from './canvas.js';

/**
 * @typedef {Object} FilterCurveState
 * @property {{gain: (hz: number) => number, cutoff: number, on: boolean, tone: 'a'|'b'}[]} curves
 *           gain: frequency in Hz -> a plain factor (1 = unchanged); cutoff: where its marker goes;
 *           on: drawn bright (switched on) or faint; tone: which of the two curve colours
 * @property {boolean} [off]
 */

const MIN_HZ = 20;
const MAX_HZ = 20000;
const TOP_DB = 24;
const BOTTOM_DB = -36;

/**
 * Builds a filter response display.
 * @returns {{el: HTMLElement, update: (state: FilterCurveState) => void}}
 */
export function createFilterCurve() {
  const root = el('div', 'display filter-curve');
  /** @type {FilterCurveState} */
  let state = { curves: [] };

  const sharp = createSharpCanvas('display-canvas', (ctx, w, h) => {
    const pad = 6;
    const iw = Math.max(1, w - pad * 2);
    const ih = Math.max(1, h - pad * 2);
    const xOf = (/** @type {number} */ hz) => pad + (Math.log(hz / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ)) * iw;
    const yOf = (/** @type {number} */ db) => pad + ((TOP_DB - Math.max(BOTTOM_DB, Math.min(TOP_DB, db))) / (TOP_DB - BOTTOM_DB)) * ih;

    // Grid: 100 Hz, 1 kHz, 10 kHz; every 12 dB, the 0 dB line a little brighter.
    ctx.lineWidth = tokenNumber('--draw-grid-w', 1);
    ctx.strokeStyle = token('--display-grid');
    ctx.beginPath();
    for (const hz of [100, 1000, 10000]) { const x = Math.round(xOf(hz)) + 0.5; ctx.moveTo(x, pad); ctx.lineTo(x, h - pad); }
    for (let db = BOTTOM_DB + 12; db < TOP_DB; db += 12) { if (db === 0) continue; const y = Math.round(yOf(db)) + 0.5; ctx.moveTo(pad, y); ctx.lineTo(w - pad, y); }
    ctx.stroke();
    ctx.strokeStyle = token('--display-grid-strong');
    ctx.beginPath();
    const y0 = Math.round(yOf(0)) + 0.5;
    ctx.moveTo(pad, y0); ctx.lineTo(w - pad, y0);
    ctx.stroke();
    ctx.fillStyle = token('--text-3');
    ctx.font = token('--fs-2xs') + ' ' + token('--font-ui');
    ctx.textBaseline = 'bottom';
    for (const [hz, text] of /** @type {[number, string][]} */ ([[100, '100'], [1000, '1k'], [10000, '10k']])) ctx.fillText(text, xOf(hz) + 3, h - pad);

    const n = Math.max(8, Math.ceil(iw / 2));
    // Faint curves first, so a switched-on filter is drawn over a switched-off one.
    const order = state.curves.slice().sort((a, b) => Number(a.on) - Number(b.on));
    for (const c of order) {
      const color = token(c.tone === 'b' ? '--filter-curve-b' : '--filter-curve-a');
      /** @returns {void} */
      const trace = () => {
        ctx.beginPath();
        for (let i = 0; i <= n; i++) {
          const hz = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, i / n);
          const g = c.gain(hz);
          const y = yOf(20 * Math.log10(g > 1e-6 ? g : 1e-6));
          if (i === 0) ctx.moveTo(pad, y); else ctx.lineTo(pad + (i / n) * iw, y);
        }
      };
      ctx.globalAlpha = c.on ? 1 : tokenNumber('--filter-curve-off', 0.3);
      if (c.on) {
        trace();
        ctx.lineTo(w - pad, h - pad);
        ctx.lineTo(pad, h - pad);
        ctx.closePath();
        ctx.fillStyle = token(c.tone === 'b' ? '--filter-fill-b' : '--filter-fill-a');
        ctx.fill();
      }
      trace();
      ctx.strokeStyle = color;
      ctx.lineWidth = tokenNumber('--draw-curve-w', 1.6);
      ctx.lineJoin = 'round';
      ctx.stroke();
      // A small mark at the cutoff.
      const cx = xOf(Math.max(MIN_HZ, Math.min(MAX_HZ, c.cutoff)));
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(cx, pad + 5); ctx.lineTo(cx - 3.5, pad); ctx.lineTo(cx + 3.5, pad); ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  });
  root.append(sharp.canvas);

  return {
    el: root,
    update(next) {
      state = next;
      root.classList.toggle('is-off', !!next.off);
      sharp.redraw();
    },
  };
}
