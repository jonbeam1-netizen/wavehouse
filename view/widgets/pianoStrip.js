// A piano keyboard strip that shows held notes, and which keys the PC keyboard plays right now
// (a thin bar above them). It only draws; notes come from noteOn / noteOff actions.
// Note names use C4 = 60.

import { el, token } from './dom.js';
import { createSharpCanvas } from './canvas.js';

/** Which of the 12 notes in an octave are black keys. */
const BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];

/**
 * @typedef {Object} PianoState
 * @property {number[]} held          pitches held now
 * @property {number} [pcBase]        lowest pitch the PC keyboard plays
 * @property {number} [pcSpan]        how many semitones the PC keyboard covers
 */

/**
 * Builds a piano strip.
 * @param {{low?: number, high?: number}} [opts]   pitch range shown (default 36..96)
 * @returns {{el: HTMLElement, update: (state: PianoState) => void}}
 */
export function createPianoStrip(opts) {
  const low = (opts && opts.low) || 36;
  const high = (opts && opts.high) || 96;
  const root = el('div', 'piano-strip');
  /** @type {PianoState} */
  let state = { held: [] };

  // Lay out white keys evenly; black keys sit on the line between two white keys.
  /** @type {{pitch: number, black: boolean, slot: number}[]} */
  const keys = [];
  let whites = 0;
  for (let p = low; p <= high; p++) {
    const black = BLACK[p % 12];
    keys.push({ pitch: p, black, slot: black ? whites : whites++ });
  }

  const sharp = createSharpCanvas('piano-canvas', (ctx, w, h) => {
    const band = 4;
    const top = band + 2;
    const kh = h - top;
    const ww = w / whites;
    const held = new Set(state.held);
    const accent = token('--accent');
    const white = token('--key-white');
    const whiteEdge = token('--key-edge');
    const black = token('--key-black');

    for (const k of keys) {
      if (k.black) continue;
      const x = k.slot * ww;
      ctx.fillStyle = held.has(k.pitch) ? accent : white;
      ctx.fillRect(x + 0.5, top, ww - 1, kh);
      if (k.pitch % 12 === 0 && ww >= 11) {
        ctx.fillStyle = held.has(k.pitch) ? token('--accent-ink') : whiteEdge;
        ctx.font = '600 ' + Math.min(10, Math.max(8, ww * 0.5)) + 'px ' + token('--font-ui');
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('C' + (Math.floor(k.pitch / 12) - 1), x + ww / 2, h - 2);
      }
    }
    const bw = ww * 0.62;
    for (const k of keys) {
      if (!k.black) continue;
      const x = k.slot * ww - bw / 2;
      ctx.fillStyle = held.has(k.pitch) ? accent : black;
      ctx.fillRect(x, top, bw, kh * 0.6);
    }

    // The PC keyboard's range.
    if (state.pcBase !== undefined) {
      const span = state.pcSpan || 29;
      const xOf = (/** @type {number} */ p) => {
        const k = keys.find((q) => q.pitch === p);
        if (!k) return p < low ? 0 : w;
        return k.black ? k.slot * ww : k.slot * ww + (p === state.pcBase ? 0 : ww);
      };
      const x0 = xOf(state.pcBase);
      const x1 = xOf(state.pcBase + span - 1);
      ctx.fillStyle = token('--text-3');
      ctx.fillRect(x0, 0, Math.max(2, x1 - x0), band - 1);
    }
  });
  root.append(sharp.canvas);

  return {
    el: root,
    update(next) {
      state = next;
      sharp.redraw();
    },
  };
}
