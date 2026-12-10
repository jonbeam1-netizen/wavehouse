// The wavetable display. 'single' draws one wave (the frame at the table position, blended between
// its two nearest frames). 'stack' draws the frames one behind the other, leaning back to the
// right, with the current frame lit, so the whole table's movement reads at a glance.
// With a `shape` (state.shape: a function from the plain wave to the wave as it sounds) both
// pictures show the result of the oscillator's warps, not the bare table.

import { el, token, tokenNumber } from './dom.js';
import { createSharpCanvas } from './canvas.js';

/**
 * @typedef {Object} WaveState
 * @property {Float32Array[]} frames     one cycle each, values -1..1
 * @property {number} [position]         0..1 through the table
 * @property {Float32Array} [wave]       draw this wave instead (single mode)
 * @property {'single'|'stack'} [mode]
 * @property {boolean} [off]
 * @property {((wave: (p: number) => number, p: number) => number)|null} [shape]
 *           what the oscillator makes of a wave at phase p (its warps); null = the wave as it is
 */

/**
 * The sample at phase p (0..1) of a frame, read with a straight line between samples.
 * @param {Float32Array} f
 * @param {number} p
 * @returns {number}
 */
function sampleAt(f, p) {
  const n = f.length;
  const x = p * (n - 1);
  const i = Math.floor(x);
  const t = x - i;
  return i + 1 < n ? f[i] * (1 - t) + f[i + 1] * t : f[n - 1];
}

/**
 * Builds a wavetable display.
 * @param {{mode?: 'single'|'stack'}} [opts]
 * @returns {{el: HTMLElement, update: (state: WaveState) => void}}
 */
export function createWaveDisplay(opts) {
  const root = el('div', 'display wave-display');
  /** @type {WaveState} */
  let state = { frames: [], position: 0, mode: (opts && opts.mode) || 'single' };

  const sharp = createSharpCanvas('display-canvas', (ctx, w, h) => {
    const frames = state.frames;
    const pos = Math.min(1, Math.max(0, state.position || 0));
    const accent = token('--accent');
    const grid = token('--display-grid');
    if (state.mode === 'stack' && frames.length > 1) drawStack(ctx, w, h, frames, pos, accent, grid);
    else drawSingle(ctx, w, h, frames, pos, accent, grid);
  });

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} w
   * @param {number} h
   * @param {Float32Array[]} frames
   * @param {number} pos
   * @param {string} accent
   * @param {string} grid
   * @returns {void}
   */
  function drawSingle(ctx, w, h, frames, pos, accent, grid) {
    const pad = 6;
    const mid = h / 2;
    const amp = (h - pad * 2) / 2;
    ctx.strokeStyle = grid;
    ctx.lineWidth = tokenNumber('--draw-grid-w', 1);
    ctx.beginPath();
    ctx.moveTo(pad, Math.round(mid) + 0.5); ctx.lineTo(w - pad, Math.round(mid) + 0.5);
    for (let q = 1; q < 4; q++) { const x = Math.round(pad + ((w - pad * 2) * q) / 4) + 0.5; ctx.moveTo(x, pad); ctx.lineTo(x, h - pad); }
    ctx.stroke();
    if (!frames.length && !state.wave) return;

    // Blend the two frames either side of the position, as the oscillator does.
    const fx = pos * (frames.length - 1);
    const fa = frames[Math.floor(fx)];
    const fb = frames[Math.min(frames.length - 1, Math.floor(fx) + 1)];
    const ft = fx - Math.floor(fx);
    const n = Math.max(2, Math.ceil(w - pad * 2));
    /** @param {number} p @returns {number} */
    const plain = (p) => (state.wave ? sampleAt(state.wave, p) : sampleAt(fa, p) * (1 - ft) + sampleAt(fb, p) * ft);
    const shape = state.shape || null;
    /** @param {number} p @returns {number} */
    const value = (p) => { const v = shape ? shape(plain, p) : plain(p); return v > 1.05 ? 1.05 : v < -1.05 ? -1.05 : v; };

    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const p = i / n;
      const x = pad + p * (w - pad * 2);
      const y = mid - value(p) * amp;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.lineTo(w - pad, mid);
    ctx.lineTo(pad, mid);
    ctx.closePath();
    ctx.fillStyle = token('--accent-fill');
    ctx.fill();
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const p = i / n;
      const x = pad + p * (w - pad * 2);
      const y = mid - value(p) * amp;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = accent;
    ctx.lineWidth = tokenNumber('--draw-curve-w', 1.6);
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} w
   * @param {number} h
   * @param {Float32Array[]} frames
   * @param {number} pos
   * @param {string} accent
   * @param {string} grid
   * @returns {void}
   */
  function drawStack(ctx, w, h, frames, pos, accent, grid) {
    const pad = 6;
    // At most 28 frames are drawn; the current one is always among them.
    const shown = Math.min(28, frames.length);
    const depthX = (w - pad * 2) * 0.22;
    const depthY = (h - pad * 2) * 0.42;
    const waveW = w - pad * 2 - depthX;
    const amp = (h - pad * 2 - depthY) * 0.42;
    const baseY = h - pad - amp;
    const current = Math.round(pos * (frames.length - 1));
    const n = Math.max(2, Math.ceil(waveW / 2));
    const dim = token('--text-3');

    /**
     * @param {Float32Array} f
     * @param {number} k  0 = front, 1 = back
     * @returns {void}
     */
    const shape = state.shape || null;
    const traceAt = (f, k) => {
      const ox = pad + k * depthX;
      const oy = baseY - k * depthY;
      const plain = (/** @type {number} */ p) => sampleAt(f, p);
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const p = i / n;
        const x = ox + p * waveW;
        let v = shape ? shape(plain, p) : plain(p);
        if (v > 1.05) v = 1.05; else if (v < -1.05) v = -1.05;
        const y = oy - v * amp;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    };

    // Back to front, so nearer frames draw over farther ones.
    ctx.lineJoin = 'round';
    for (let s = shown - 1; s >= 0; s--) {
      const idx = Math.round((s / Math.max(1, shown - 1)) * (frames.length - 1));
      const k = s / Math.max(1, shown - 1);
      traceAt(frames[idx], k);
      ctx.globalAlpha = 0.18 + 0.32 * (1 - k);
      ctx.strokeStyle = dim;
      ctx.lineWidth = tokenNumber('--draw-grid-w', 1);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const kc = frames.length > 1 ? current / (frames.length - 1) : 0;
    traceAt(frames[current], kc);
    ctx.strokeStyle = accent;
    ctx.lineWidth = tokenNumber('--draw-front-w', 1.8);
    ctx.stroke();
    // The floor line of the table, so the lean reads as depth.
    ctx.strokeStyle = grid;
    ctx.lineWidth = tokenNumber('--draw-grid-w', 1);
    ctx.beginPath();
    ctx.moveTo(pad, baseY); ctx.lineTo(pad + depthX, baseY - depthY);
    ctx.moveTo(pad + waveW, baseY); ctx.lineTo(w - pad, baseY - depthY);
    ctx.stroke();
  }

  sharp.canvas.dataset.hint = 'osc.wave';
  root.append(sharp.canvas);
  return {
    el: root,
    update(next) {
      state = Object.assign({ mode: state.mode }, next);
      root.classList.toggle('is-off', !!next.off);
      sharp.redraw();
    },
  };
}
