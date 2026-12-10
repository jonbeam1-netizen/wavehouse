// The envelope display: draws attack, hold, decay, sustain and release, with the curve amounts.
// Stage widths follow the square root of their times, so a 2 ms attack is still visible next to a
// 4 s release. The curves use the same shapeCurve as the LFO (input/paramMath.js).
// An envelope with a delay (the sampler's) is given `delay`: a flat stretch at nothing before the
// attack, drawn with a faint band. Without it the picture is exactly as before.
// The three bent stages (attack, decay, release) can be grabbed: hit(x, y) says which stage is
// under a spot, and input/surfaces/envShape.js turns a drag up or down into that stage's bend.

import { el, token, tokenNumber } from './dom.js';
import { createSharpCanvas } from './canvas.js';
import { shapeCurve } from '../../input/paramMath.js';

/**
 * Times in ms, sustain 0..1, curves -1..1.
 * @typedef {Object} EnvelopeState
 * @property {number} [delay]       ms of silence before the attack (the sampler's envelopes)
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
 * @property {boolean} [loop]        it starts again after the decay while a key is held
 * @property {string} [hover]        the stage under the pointer: 'attack', 'decay', 'release' or ''
 */

/**
 * Builds an envelope display.
 * @returns {{el: HTMLElement, canvas: HTMLCanvasElement, hit: (x: number, y: number) => {stage: string, bend: number}|null,
 *            local: (x: number, y: number) => {x: number, y: number}, size: () => {w: number, h: number},
 *            update: (state: EnvelopeState) => void}}
 */
export function createEnvelope() {
  const root = el('div', 'display envelope');
  /** @type {EnvelopeState} */
  let env = { attack: 10, hold: 0, decay: 300, sustain: 0.6, release: 400 };
  const pad = 6;

  /**
   * Where the stages start and how wide they are, for a canvas this wide.
   * @param {number} w
   * @returns {{xs: number[], widths: number[]}}
   */
  function layout(w) {
    // Stage widths: square root of the time, plus a fixed width for the sustain plateau.
    const tw = (/** @type {number} */ ms) => Math.sqrt(Math.max(0, ms));
    const parts = [tw(env.attack), tw(env.hold), tw(env.decay), 0, tw(env.release)];
    const lead = tw(env.delay || 0);
    const plateauShare = 0.16;
    const sum = parts.reduce((a, b) => a + b, 0) + lead || 1;
    const usableW = w - pad * 2;
    const scale = (usableW * (1 - plateauShare)) / sum;
    const widths = parts.map((p) => p * scale);
    widths[3] = usableW * plateauShare;
    // The delay sits before the attack: every stage starts that much later.
    const xs = [pad + lead * scale];
    for (const wd of widths) xs.push(xs[xs.length - 1] + wd);
    return { xs, widths };
  }

  const sharp = createSharpCanvas('display-canvas', (ctx, w, h) => {
    const top = pad + 2;
    const bottom = h - pad;
    const usableH = bottom - top;
    const grid = token('--display-grid');
    const line = token('--mod');
    const fillTop = token('--mod-fill');
    const { xs, widths } = layout(w);
    const yOf = (/** @type {number} */ level) => bottom - level * usableH;

    // The stage under the pointer: a soft band, so it is clear what a drag will bend.
    const hov = env.hover === 'attack' ? 0 : env.hover === 'decay' ? 2 : env.hover === 'release' ? 4 : -1;
    if (hov >= 0) {
      ctx.fillStyle = token('--env-hover');
      ctx.fillRect(xs[hov], top, Math.max(widths[hov], 3), usableH);
    }

    // The delay: a faint band before the attack, with the line flat at nothing.
    if (xs[0] > pad + 0.5) {
      ctx.fillStyle = token('--env-delay');
      ctx.fillRect(pad, top, xs[0] - pad, usableH);
    }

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
      ctx.moveTo(pad, yOf(0));
      ctx.lineTo(xs[0], yOf(0));
      for (let i = 1; i <= steps; i++) { const t = i / steps; ctx.lineTo(xs[0] + widths[0] * t, yOf(shapeCurve(t, env.attackCurve || 0))); }
      ctx.lineTo(xs[2], yOf(1));
      for (let i = 1; i <= steps; i++) { const t = i / steps; ctx.lineTo(xs[2] + widths[2] * t, yOf(1 + (s - 1) * shapeCurve(t, env.decayCurve || 0))); }
      ctx.lineTo(xs[4], yOf(s));
      for (let i = 1; i <= steps; i++) { const t = i / steps; ctx.lineTo(xs[4] + widths[4] * t, yOf(s - s * shapeCurve(t, env.releaseCurve || 0))); }
    };
    trace();
    ctx.lineTo(pad, yOf(0));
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

    // A looping envelope: an arrow from the end of the decay back to the start.
    if (env.loop) {
      const y = top + 1;
      ctx.strokeStyle = token('--mod-bright');
      ctx.lineWidth = tokenNumber('--draw-point-w', 1.4);
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(xs[3], yOf(s)); ctx.lineTo(xs[3], y); ctx.lineTo(xs[0] + 4, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(xs[0], y); ctx.lineTo(xs[0] + 5, y - 3); ctx.lineTo(xs[0] + 5, y + 3); ctx.closePath();
      ctx.fillStyle = token('--mod-bright');
      ctx.fill();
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
  sharp.canvas.dataset.hint = 'env.shape';
  root.append(sharp.canvas);

  /**
   * The bent stage under a spot of the canvas, with its bend now, or null. The spot is in screen
   * pixels from the canvas's top left (what the input layer measures); a panel drawn smaller than
   * it is laid out is taken into account here.
   * @param {number} sx
   * @param {number} sy
   * @returns {{stage: string, bend: number}|null}
   */
  function hit(sx, sy) {
    const { x, y } = sharp.local(sx, sy);
    const { w, h } = sharp.size();
    if (y < 0 || y > h) return null;
    const { xs, widths } = layout(w);
    // A very short stage is still easy to grab: every stage is at least a few px wide here.
    const grab = (/** @type {number} */ i) => x >= xs[i] - 3 && x <= xs[i] + Math.max(widths[i], 6) + 3;
    if (grab(4) && x >= xs[4]) return { stage: 'release', bend: env.releaseCurve || 0 };
    if (grab(0) && x <= xs[1] + 3) return { stage: 'attack', bend: env.attackCurve || 0 };
    if (grab(2)) return { stage: 'decay', bend: env.decayCurve || 0 };
    return null;
  }

  return {
    el: root,
    canvas: sharp.canvas,
    hit,
    /** A spot in screen pixels from the canvas's top left, as the canvas's own CSS pixels. */
    local: sharp.local,
    /** The picture's box in its own CSS pixels. */
    size: sharp.size,
    update(state) {
      env = state;
      root.classList.toggle('is-off', !!state.off);
      root.classList.toggle('can-bend', !!state.hover);
      sharp.redraw();
    },
  };
}
