// A piano keyboard strip that shows held notes, and which keys the PC keyboard plays right now
// (a thin bar above them, and batch 1: the PC key's letter on each key it plays, small and dim). It draws, and answers hit(x, y) so it can be registered as the 'piano'
// surface (input/surfaces/piano.js) to be played with the pointer. Note names use C4 = 60.

import { el, token } from './dom.js';
import { createSharpCanvas } from './canvas.js';

/** Which of the 12 notes in an octave are black keys. */
const BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];
/** Height of the PC keyboard band above the keys, and the gap under it (CSS px). */
const BAND = 4;
const TOP = BAND + 2;
/** Black keys are this share of a white key's width and of the key height. */
const BLACK_W = 0.62;
const BLACK_H = 0.6;

/**
 * @typedef {Object} PianoState
 * @property {number[]} held          pitches held now
 * @property {number} [pcBase]        lowest pitch the PC keyboard plays
 * @property {number} [pcSpan]        how many semitones the PC keyboard covers
 * @property {{offset: number, label: string}[]} [pcKeys]   the PC key's letter for each key it plays,
 *                                    by semitones over pcBase (data/keymap.json through the input layer)
 */

/**
 * Builds a piano strip.
 * @param {{low?: number, high?: number}} [opts]   pitch range shown (default 36..96)
 * @returns {{el: HTMLElement, canvas: HTMLCanvasElement, update: (state: PianoState) => void,
 *            hit: (x: number, y: number) => {pitch: number, depth: number}|null}}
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
    const kh = h - TOP;
    const ww = w / whites;
    const held = new Set(state.held);
    const accent = token('--accent');
    const white = token('--key-white');
    const whiteEdge = token('--key-edge');
    const black = token('--key-black');

    // The PC key's letter on each key it plays (only when the keys are wide enough to read it).
    /** @type {Map<number, string>} */
    const letters = new Map();
    if (state.pcBase !== undefined && state.pcKeys && ww >= 9) {
      for (const pk of state.pcKeys) letters.set(state.pcBase + pk.offset, pk.label);
    }
    const cFont = Math.min(10, Math.max(8, ww * 0.5));
    const letterFont = Math.min(9, Math.max(7, ww * 0.45));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    for (const k of keys) {
      if (k.black) continue;
      const x = k.slot * ww;
      ctx.fillStyle = held.has(k.pitch) ? accent : white;
      ctx.fillRect(x + 0.5, TOP, ww - 1, kh);
      const named = k.pitch % 12 === 0 && ww >= 11;
      if (named) {
        ctx.fillStyle = held.has(k.pitch) ? token('--accent-ink') : whiteEdge;
        ctx.font = '600 ' + cFont + 'px ' + token('--font-ui');
        ctx.fillText('C' + (Math.floor(k.pitch / 12) - 1), x + ww / 2, h - 2);
      }
      const letter = letters.get(k.pitch);
      if (letter) {
        // Above the C's name where there is one, else at the foot of the key.
        ctx.fillStyle = held.has(k.pitch) ? token('--accent-ink') : token('--key-pc-label');
        ctx.font = '500 ' + letterFont + 'px ' + token('--font-ui');
        ctx.fillText(letter, x + ww / 2, h - 2 - (named ? cFont + 1 : 0));
      }
    }
    const bw = ww * BLACK_W;
    for (const k of keys) {
      if (!k.black) continue;
      const x = k.slot * ww - bw / 2;
      ctx.fillStyle = held.has(k.pitch) ? accent : black;
      ctx.fillRect(x, TOP, bw, kh * BLACK_H);
      const letter = letters.get(k.pitch);
      if (letter && bw >= 6) {
        ctx.fillStyle = held.has(k.pitch) ? token('--accent-ink') : token('--key-pc-label-black');
        ctx.font = '500 ' + Math.min(letterFont, Math.max(6, bw * 0.75)) + 'px ' + token('--font-ui');
        ctx.fillText(letter, x + bw / 2, TOP + kh * BLACK_H - 1);
      }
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
      ctx.fillRect(x0, 0, Math.max(2, x1 - x0), BAND - 1);
    }
  });
  sharp.canvas.dataset.hint = 'piano.keys';
  root.append(sharp.canvas);
  sharp.canvas.classList.add('is-surface');

  /**
   * Which key is under a spot, in screen pixels from the canvas's top left (what the input layer
   * measures), and how far down it. A strip drawn smaller than it is laid out (in the foot of a
   * scaled synth window) is taken into account here.
   * @param {number} sx
   * @param {number} sy
   * @returns {{pitch: number, depth: number}|null}
   */
  function hit(sx, sy) {
    const { x, y } = sharp.local(sx, sy);
    const { w, h } = sharp.size();
    if (!w || !h || y < 0 || y > h || x < 0 || x > w) return null;
    const kh = h - TOP;
    const ww = w / whites;
    const depth = Math.max(0, Math.min(1, (y - TOP) / kh));
    // Black keys sit on top, so they win in their upper part.
    if (y - TOP < kh * BLACK_H) {
      const bw = ww * BLACK_W;
      for (const k of keys) {
        if (k.black && Math.abs(x - k.slot * ww) <= bw / 2) return { pitch: k.pitch, depth: depth / BLACK_H };
      }
    }
    const slot = Math.min(whites - 1, Math.max(0, Math.floor(x / ww)));
    const k = keys.find((q) => !q.black && q.slot === slot);
    return k ? { pitch: k.pitch, depth } : null;
  }

  return {
    el: root,
    canvas: sharp.canvas,
    hit,
    update(next) {
      state = next;
      sharp.redraw();
    },
  };
}
