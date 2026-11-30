// A small scope: the wave a track is making right now. The sound thread sends a short stretch of
// the track's output with each meter (about 30 times a second); this only draws it. The picture
// starts where the wave crosses the middle going up, so a steady note stands still.

import { el, token, tokenNumber } from './dom.js';
import { createSharpCanvas } from './canvas.js';

/**
 * @typedef {Object} ScopeState
 * @property {Float32Array|number[]|null} samples   the newest stretch, oldest first (null or empty = silence)
 * @property {boolean} [off]
 */

/**
 * Builds a scope.
 * @returns {{el: HTMLElement, update: (state: ScopeState) => void}}
 */
export function createScope() {
  const root = el('div', 'display scope');
  /** @type {ScopeState} */
  let state = { samples: null };
  /** The loudest sample lately, so a quiet sound still fills some of the height (it falls slowly). */
  let scale = 0.25;

  const sharp = createSharpCanvas('display-canvas', (ctx, w, h) => {
    const pad = 5;
    const mid = h / 2;
    ctx.strokeStyle = token('--display-grid');
    ctx.lineWidth = tokenNumber('--draw-grid-w', 1);
    ctx.beginPath();
    ctx.moveTo(pad, Math.round(mid) + 0.5); ctx.lineTo(w - pad, Math.round(mid) + 0.5);
    ctx.stroke();
    const s = state.samples;
    if (!s || s.length < 8) return;
    // Show half of what came; start at an upward crossing found in the first half.
    const show = s.length >> 1;
    let start = 0;
    let peak = 0;
    for (let i = 0; i < s.length; i++) { const a = s[i] < 0 ? -s[i] : s[i]; if (a > peak) peak = a; }
    if (peak < 1e-5) return;
    for (let i = 1; i < show; i++) if (s[i - 1] <= 0 && s[i] > 0) { start = i; break; }
    scale = Math.max(peak, scale * 0.92, 0.02);
    const amp = (h - pad * 2) / 2 / scale;
    const n = Math.max(2, Math.floor(w - pad * 2));
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const x = (i / n) * (show - 1);
      const i0 = Math.floor(x);
      const v = s[start + i0] + ((s[start + Math.min(show - 1, i0 + 1)] || 0) - s[start + i0]) * (x - i0);
      const y = mid - v * amp;
      if (i === 0) ctx.moveTo(pad, y); else ctx.lineTo(pad + i, y);
    }
    ctx.strokeStyle = token('--scope-line');
    ctx.lineWidth = tokenNumber('--draw-curve-w', 1.6);
    ctx.lineJoin = 'round';
    ctx.stroke();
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
