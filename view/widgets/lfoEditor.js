// The LFO shape editor: a canvas with a grid, the shape's points and its bent segments. It draws,
// and it answers hit(x, y) ("what is under this spot") for the input layer. Register it with
// input.registerSurface({ name: 'lfoShape', element: editor.canvas, hit: editor.hit }); the
// meaning of drags lives in input/surfaces/lfoShape.js.

import { el, token, tokenNumber } from './dom.js';
import { createSharpCanvas } from './canvas.js';
import { clamp, lfoValueAt, shapeCurve } from '../../input/paramMath.js';

/** @typedef {import('../../input/surfaces/lfoShape.js').LfoShape} LfoShape */
/** @typedef {import('../../input/surfaces/lfoShape.js').LfoHit} LfoHit */

/**
 * @typedef {Object} LfoEditorState
 * @property {LfoShape} shape
 * @property {{part: string, at: number}|null} [hover]   from surfaceHover actions
 * @property {number|null} [phase]                       0..1 where the LFO is now, null = hide
 * @property {boolean} [off]
 * @property {number} [grid]      batch 5a: grid cells across (left out = the editor's own gridX)
 * @property {string} [tool]      batch 5a: the tool in the hand ('point', 'step', 'rampUp', 'rampDown')
 * @property {number} [cell]      batch 5a: the cell under the pointer while a drawing tool is in the hand (-1 = none)
 */

/** Space around the drawing, and how near (px) the pointer must be to grab a point or a line. */
const PAD = 9;
const GRAB_POINT = 8;
const GRAB_LINE = 7;

/**
 * Builds an LFO shape editor.
 * @param {{scope: string, index: number, gridX?: number, gridY?: number}} opts
 * @returns {{el: HTMLElement, canvas: HTMLCanvasElement, hit: (x: number, y: number) => LfoHit,
 *            update: (state: LfoEditorState) => void}}
 */
export function createLfoEditor(opts) {
  const gridX = opts.gridX || 8;
  const gridY = opts.gridY || 4;
  const root = el('div', 'display lfo-editor');
  /** @type {LfoEditorState} */
  let state = { shape: { points: [{ x: 0, y: 0, curve: 0 }, { x: 1, y: 1, curve: 0 }] } };

  /**
   * @param {number} w
   * @param {number} h
   * @returns {{px: (u: number) => number, py: (v: number) => number, iw: number, ih: number}}
   */
  function frame(w, h) {
    const iw = Math.max(1, w - PAD * 2);
    const ih = Math.max(1, h - PAD * 2);
    return { px: (u) => PAD + u * iw, py: (v) => PAD + (1 - v) * ih, iw, ih };
  }

  const sharp = createSharpCanvas('display-canvas', (ctx, w, h) => {
    const f = frame(w, h);
    const pts = state.shape.points;
    const mod = token('--mod');
    const paint = state.tool === 'step' || state.tool === 'rampUp' || state.tool === 'rampDown';
    // A drawing tool has no use for the point and bend marks: it paints whole cells.
    const hover = paint ? null : state.hover || null;
    const cols = Math.max(1, Math.round(state.grid || gridX));

    // The cell a drawing tool would paint, under the grid lines.
    if (paint && typeof state.cell === 'number' && state.cell >= 0 && state.cell < cols) {
      const x0 = f.px(state.cell / cols);
      ctx.fillStyle = token('--shape-cell');
      ctx.fillRect(x0, PAD, f.px((state.cell + 1) / cols) - x0, h - PAD * 2);
    }

    // Grid: the chosen steps across (beats by default), quarter levels up, the middle line a little brighter.
    ctx.lineWidth = tokenNumber('--draw-grid-w', 1);
    ctx.strokeStyle = token('--display-grid');
    ctx.beginPath();
    for (let i = 0; i <= cols; i++) { const x = Math.round(f.px(i / cols)) + 0.5; ctx.moveTo(x, PAD); ctx.lineTo(x, h - PAD); }
    for (let i = 0; i <= gridY; i++) { const y = Math.round(f.py(i / gridY)) + 0.5; ctx.moveTo(PAD, y); ctx.lineTo(w - PAD, y); }
    ctx.stroke();
    ctx.strokeStyle = token('--display-grid-strong');
    ctx.beginPath();
    const mid = Math.round(f.py(0.5)) + 0.5;
    ctx.moveTo(PAD, mid); ctx.lineTo(w - PAD, mid);
    ctx.stroke();

    // The shape, sampled one pixel at a time so bent segments are smooth.
    /** @returns {void} */
    const trace = () => {
      ctx.beginPath();
      const n = Math.max(2, Math.ceil(f.iw));
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const x = f.px(u);
        const y = f.py(lfoValueAt(state.shape, u));
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    };
    trace();
    ctx.lineTo(f.px(1), f.py(0));
    ctx.lineTo(f.px(0), f.py(0));
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, PAD, 0, h - PAD);
    grad.addColorStop(0, token('--mod-fill'));
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fill();
    trace();
    ctx.strokeStyle = mod;
    ctx.lineWidth = tokenNumber('--draw-curve-w', 1.6);
    ctx.lineJoin = 'round';
    ctx.stroke();

    // The hovered segment: drawn brighter, with a small handle at its middle that says "bend me".
    if (hover && hover.part === 'segment' && pts[hover.at + 1]) {
      const a = pts[hover.at];
      const b = pts[hover.at + 1];
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const x = f.px(a.x + (b.x - a.x) * t);
        const y = f.py(a.y + (b.y - a.y) * shapeCurve(t, a.curve));
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = token('--mod-bright');
      ctx.lineWidth = tokenNumber('--draw-hover-w', 2.6);
      ctx.stroke();
      const mx = f.px((a.x + b.x) / 2);
      const my = f.py(a.y + (b.y - a.y) * shapeCurve(0.5, a.curve));
      ctx.beginPath();
      ctx.moveTo(mx, my - 4); ctx.lineTo(mx + 4, my); ctx.lineTo(mx, my + 4); ctx.lineTo(mx - 4, my);
      ctx.closePath();
      ctx.fillStyle = token('--mod-bright');
      ctx.fill();
    }

    // Where the LFO is now.
    if (state.phase !== undefined && state.phase !== null) {
      const x = Math.round(f.px(state.phase)) + 0.5;
      ctx.strokeStyle = token('--text-3');
      ctx.lineWidth = tokenNumber('--draw-grid-w', 1);
      ctx.beginPath();
      ctx.moveTo(x, PAD); ctx.lineTo(x, h - PAD);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, f.py(lfoValueAt(state.shape, state.phase)), 3, 0, Math.PI * 2);
      ctx.fillStyle = token('--text-1');
      ctx.fill();
    }

    // The points. The hovered one is filled and larger. While a drawing tool is in the hand they
    // cannot be grabbed, so they are only small dots and a stair reads as a stair.
    const bg = token('--display-bg');
    if (paint) {
      ctx.fillStyle = mod;
      for (const p of pts) { ctx.beginPath(); ctx.arc(f.px(p.x), f.py(p.y), 1.6, 0, Math.PI * 2); ctx.fill(); }
      return;
    }
    pts.forEach((p, i) => {
      const on = hover && hover.part === 'point' && hover.at === i;
      ctx.beginPath();
      ctx.arc(f.px(p.x), f.py(p.y), on ? 4.6 : 3.4, 0, Math.PI * 2);
      ctx.fillStyle = on ? mod : bg;
      ctx.fill();
      ctx.lineWidth = tokenNumber('--draw-curve-w', 1.6);
      ctx.strokeStyle = on ? token('--mod-bright') : mod;
      ctx.stroke();
    });
  });
  sharp.canvas.dataset.hint = 'lfo.shape';
  root.append(sharp.canvas);
  sharp.canvas.classList.add('is-surface');

  /**
   * What is under a spot, in screen pixels from the canvas's top left (what the input layer
   * measures); a panel drawn smaller than it is laid out is taken into account here.
   * @param {number} sx
   * @param {number} sy
   * @returns {LfoHit}
   */
  function hit(sx, sy) {
    const { x, y } = sharp.local(sx, sy);
    const { w, h } = sharp.size();
    const f = frame(w, h);
    const pts = state.shape.points;
    const u = clamp((x - PAD) / f.iw, 0, 1);
    const v = clamp(1 - (y - PAD) / f.ih, 0, 1);
    /** @type {LfoHit} */
    const base = { scope: opts.scope, index: opts.index, shape: state.shape, part: 'empty', at: -1, u, v };
    let best = -1;
    let bestD = GRAB_POINT;
    pts.forEach((p, i) => {
      const d = Math.hypot(f.px(p.x) - x, f.py(p.y) - y);
      if (d <= bestD) { bestD = d; best = i; }
    });
    if (best >= 0) return Object.assign(base, { part: 'point', at: best });
    for (let i = 0; i < pts.length - 1; i++) {
      if (u >= pts[i].x && u <= pts[i + 1].x) {
        const d = Math.abs(f.py(lfoValueAt(state.shape, u)) - y);
        if (d <= GRAB_LINE) return Object.assign(base, { part: 'segment', at: i });
        break;
      }
    }
    return base;
  }

  return {
    el: root,
    canvas: sharp.canvas,
    hit,
    update(next) {
      state = next;
      root.classList.toggle('is-off', !!next.off);
      const paint = next.tool === 'step' || next.tool === 'rampUp' || next.tool === 'rampDown';
      root.classList.toggle('is-paint', paint);
      // The hint bar says what a press does with the tool in the hand (data/hints.json).
      const hint = paint ? 'shape.' + next.tool : 'lfo.shape';
      if (sharp.canvas.dataset.hint !== hint) sharp.canvas.dataset.hint = hint;
      sharp.redraw();
    },
  };
}
