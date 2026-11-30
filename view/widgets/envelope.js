// The envelope display: draws attack, hold, decay, sustain and release, with the curve amounts.
// Stage widths follow the square root of their times, so a 2 ms attack is still visible next to a
// 4 s release. The curves use the same shapeCurve as the LFO (input/paramMath.js).

import { el, token, tokenNumber } from './dom.js';
import { createSharpCanvas } from './canvas.js';
import { shapeCurve } from '../../input/paramMath.js';

/**
 * Times in ms, sustain 0..1, curves -1..1.
 * @typedef {Object} EnvelopeState
 * @property {number} attack
 * @property {number} hold
 * @property {number} decay
 * @property {number} sustain
 * @property {number} release
 * @property {number} [attackCurve]
 * @property {number} [decayCurve]
 * @property {number} [releaseCurve]
 * @property {boolean} [off]
 * @property {number|null} [level]   0..1, the envelope's output now (null = nothing sounding)
 */

/**
 * Builds an envelope display.
 * @returns {{el: HTMLElement, update: (state: EnvelopeState) => void}}
 */
export function createEnvelope() {
  const root = el('div', 'display envelope');
  /** @type {EnvelopeState} */
  let env = { attack: 10, hold: 0, decay: 300, sustain: 0.6, release: 400 };

  const sharp = createSharpCanvas('display-canvas', (ctx, w, h) => {
    const pad = 6;
    const top = pad + 2;
    const bottom = h - pad;
    const usableH = bottom - top;
    const grid = token('--display-grid');
    const line = token('--mod');
    const fillTop = token('--mod-fill');

    // Stage widths: square root of the time, plus a fixed width for the sustain plateau.
    const tw = (/** @type {number} */ ms) => Math.sqrt(Math.max(0, ms));
    const parts = [tw(env.attack), tw(env.hold), tw(env.decay), 0, tw(env.release)];
    const plateauShare = 0.16;
    const sum = parts.reduce((a, b) => a + b, 0) || 1;
    const usableW = w - pad * 2;
    const scale = (usableW * (1 - plateauShare)) / sum;
    const widths = parts.map((p) => p * scale);
    widths[3] = usableW * plateauShare;

    const xs = [pad];
    for (const wd of widths) xs.push(xs[xs.length - 1] + wd);
    const yOf = (/** @type {number} */ level) => bottom - level * usableH;

    // Grid: quarter levels, and a faint line at each stage boundary.
    ctx.strokeStyle = grid;
    ctx.lineWidth = tokenNumber('--draw-grid-w', 1);
    ctx.beginPath();
    for (let q = 1; q < 4; q++) { const y = Math.round(top + (usableH * q) / 4) + 0.5; ctx.moveTo(pad, y); ctx.lineTo(w - pad, y); }
    for (let i = 1; i < xs.length - 1; i++) { const x = Math.round(xs[i]) + 0.5; ctx.moveTo(x, top); ctx.lineTo(x, bottom); }
    ctx.stroke();

    // The curve: rise, hold, fall to sustain, plateau, release. Traced twice: once closed along the
    // bottom for the soft fill, once open for the line.
    const s = Math.min(1, Math.max(0, env.sustain));
    const steps = 40;
    /** @returns {void} */
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(xs[0], yOf(0));
      for (let i = 1; i <= steps; i++) { const t = i / steps; ctx.lineTo(xs[0] + widths[0] * t, yOf(shapeCurve(t, env.attackCurve || 0))); }
      ctx.lineTo(xs[2], yOf(1));
      for (let i = 1; i <= steps; i++) { const t = i / steps; ctx.lineTo(xs[2] + widths[2] * t, yOf(1 + (s - 1) * shapeCurve(t, env.decayCurve || 0))); }
      ctx.lineTo(xs[4], yOf(s));
      for (let i = 1; i <= steps; i++) { const t = i / steps; ctx.lineTo(xs[4] + widths[4] * t, yOf(s - s * shapeCurve(t, env.releaseCurve || 0))); }
    };
    trace();
    ctx.lineTo(xs[0], yOf(0));
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, top, 0, bottom);
    grad.addColorStop(0, fillTop);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fill();

    trace();
    ctx.strokeStyle = line;
    ctx.lineWidth = tokenNumber('--draw-curve-w', 1.6);
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Small nodes where the stages meet.
    ctx.fillStyle = token('--display-bg');
    ctx.strokeStyle = line;
    ctx.lineWidth = tokenNumber('--draw-point-w', 1.4);
    for (const [x, y] of [[xs[1], yOf(1)], [xs[3], yOf(s)], [xs[4], yOf(s)]]) {
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Where the envelope is now (from the sound thread): a level line with a dot at the edge.
    if (env.level !== undefined && env.level !== null) {
      const y = yOf(Math.min(1, Math.max(0, env.level)));
      ctx.strokeStyle = token('--mod-dim');
      ctx.lineWidth = tokenNumber('--draw-grid-w', 1);
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(pad, y); ctx.lineTo(w - pad, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = token('--mod-bright');
      ctx.beginPath();
      ctx.arc(w - pad, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  root.append(sharp.canvas);

  return {
    el: root,
    update(state) {
      env = state;
      root.classList.toggle('is-off', !!state.off);
      sharp.redraw();
    },
  };
}
