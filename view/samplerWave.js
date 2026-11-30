// The sampler's wave picture: the sound it plays, large, with the sampler's marks on it. It only
// draws; input/surfaces/waveMarks.js turns presses, drags and the wheel into actions (it reads
// hit(x, y) from here).
//
// From top to bottom:
//   ruler      the time of the sound (at its own pitch), and the Start and End tags
//   the wave   bright where it plays (between Start and End), dim outside; the loop tinted, its
//              crossfade shaded; the fades drawn as ramps with a round handle at the top; a moving
//              line where each sounding note is reading (thin layers over the canvas, moved
//              without redrawing it)
//   loop band  the loop as a bar along the bottom, with its kind (forward, back and forth)
// When the sound plays backwards, the tag where it starts (End) carries the arrow, and the picture
// says so. The wave is drawn as loud as it plays: Gain and Normalise change its height.
// Zoom and scroll are this player's own (uiState.waveView): the picture shows the shares
// view.from .. view.to of the sound.
// Without a sound to draw (stage 4) the picture says why, in words over it (`say`): a file being
// read, a loaded sound on its way (with how much has arrived), or one this PC does not have (the
// sentence why, and a button that fixes it where one exists). A file dropped from the PC on the
// picture is loaded into the sampler (the panel marks the picture as a place that takes one).

import * as W from './widgets/index.js';

/** @typedef {import('../input/surfaces/waveMarks.js').WaveHit} WaveHit */

/**
 * What the picture shows.
 * @typedef {Object} WaveState
 * @property {string} scope          the track id (hit() hands it on)
 * @property {{rate: number, frames: number, channels: Float32Array[]}|null} sound
 * @property {'ready'|'making'|'none'|'reading'|'missing'|'coming'} status
 * @property {{title: string, text: string, pct: number, fix: {text: string, action: string, on?: string}|null}|null} [say]
 *           the words over the picture when it has no sound to draw (reading, missing, coming)
 * @property {number} start          shares of the sound (0..1)
 * @property {number} end
 * @property {boolean} reverse
 * @property {number} fadeIn         ms
 * @property {number} fadeOut        ms
 * @property {number} gainDb
 * @property {boolean} normalise
 * @property {number} loop           0 off, 1 forward, 2 back and forth
 * @property {boolean} oneShot
 * @property {number} loopStart
 * @property {number} loopEnd
 * @property {number} xfade          0..1 (a share of half the loop)
 * @property {{from: number, to: number}} view
 * @property {string} hot            the mark under the pointer or being dragged ('' none)
 * @property {Object<string, number>} resets   start values by part
 */

/** Height of the ruler and of the loop band, and how near a mark must be to grab it (own px). */
const RULER_H = 15;
const LOOP_H = 14;
const FADE_LANE = 16;
const GRAB = 6;

/** The param of each mark. */
export const WAVE_PARAMS = Object.freeze({
  start: 'play.start', end: 'play.end', loopStart: 'loop.start', loopEnd: 'loop.end', fadeIn: 'play.fadeIn', fadeOut: 'play.fadeOut',
});

/** @type {WeakMap<object, {mono: Float32Array, peak: number}>} a sound's channels mixed to one, made once */
const mixed = new WeakMap();

/**
 * @param {{channels: Float32Array[]}} sound
 * @returns {{mono: Float32Array, peak: number}}
 */
function monoOf(sound) {
  let m = mixed.get(sound);
  if (m) return m;
  const ch = sound.channels;
  const n = ch.length ? ch[0].length : 0;
  const mono = new Float32Array(n);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (const c of ch) v += c[i];
    v /= Math.max(1, ch.length);
    mono[i] = v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  m = { mono, peak };
  mixed.set(sound, m);
  return m;
}

/**
 * A time as text for the ruler.
 * @param {number} s   seconds
 * @param {number} step
 * @returns {string}
 */
function timeText(s, step) {
  if (s < 1 && step < 1) return Math.round(s * 1000) + ' ms';
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
  return s.toFixed(digits) + ' s';
}

/**
 * @returns {{el: HTMLElement, canvas: HTMLCanvasElement, hit: (x: number, y: number) => WaveHit|null,
 *            update: (state: WaveState) => void, reads: (shares: number[]) => void}}
 */
export function createWavePicture() {
  const root = W.el('div', 'display smp-wave');
  const heads = W.el('div', 'smp-reads');
  /** @type {HTMLElement[]} */
  const lines = [];
  /** @type {WaveState|null} */
  let st = null;

  /**
   * Where a share of the sound is across the picture (own px).
   * @param {number} share
   * @param {number} w
   * @returns {number}
   */
  function xOf(share, w) {
    if (!st) return 0;
    const span = Math.max(1e-6, st.view.to - st.view.from);
    return ((share - st.view.from) / span) * w;
  }

  /**
   * The places of the marks (shares), as the sound plays them: the loop held inside Start..End.
   * @returns {{a: number, b: number, la: number, lb: number, looping: boolean, lenMs: number,
   *            fadeInAt: number, fadeOutAt: number, inAnchor: number, outAnchor: number, inDir: number, outDir: number}}
   */
  function places() {
    const s = /** @type {WaveState} */ (st);
    const a = s.start;
    const b = s.end;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    let la = Math.min(s.loopStart, s.loopEnd);
    let lb = Math.max(s.loopStart, s.loopEnd);
    la = Math.min(hi, Math.max(lo, la));
    lb = Math.min(hi, Math.max(lo, lb));
    const looping = s.loop > 0 && !s.oneShot && lb - la > 0.0005;
    const lenMs = s.sound ? (s.sound.frames / s.sound.rate) * 1000 : 1000;
    // A note starts at Start (at End when reversed): the fade in grows from there, the fade out
    // ends where the note ends.
    const inAnchor = s.reverse ? hi : lo;
    const outAnchor = s.reverse ? lo : hi;
    const inDir = s.reverse ? -1 : 1;
    const outDir = s.reverse ? 1 : -1;
    return {
      a, b, la, lb, looping, lenMs, inAnchor, outAnchor, inDir, outDir,
      fadeInAt: inAnchor + inDir * (s.fadeIn / lenMs),
      fadeOutAt: outAnchor + outDir * (s.fadeOut / lenMs),
    };
  }

  const sharp = W.createSharpCanvas('display-canvas', (c, w, h) => {
    const s = st;
    c.fillStyle = W.token('--display-bg');
    c.fillRect(0, 0, w, h);
    if (!s) return;
    const top = RULER_H;
    const bottom = Math.max(top + 10, h - LOOP_H);
    const mid = (top + bottom) / 2;
    const half = (bottom - top) / 2 - 2;
    const font = getComputedStyle(root).fontFamily || 'sans-serif';
    const size = Math.max(9, W.tokenPx('--smp-wave-font', 10.5));
    c.font = '600 ' + size + 'px ' + font;
    c.textBaseline = 'middle';

    // The ruler: its ground and a tick every so often, in time of the sound at its own pitch.
    c.fillStyle = W.token('--smp-ruler-bg');
    c.fillRect(0, 0, w, top);
    c.fillRect(0, bottom, w, h - bottom);
    if (!s.sound) {
      c.fillStyle = W.token('--text-3');
      c.textAlign = 'center';
      // Missing, coming or reading: the words are over the picture (say); a flat line under them.
      if (s.status === 'missing' || s.status === 'coming' || s.status === 'reading') {
        c.strokeStyle = s.status === 'missing' ? W.token('--own-missing') : W.token('--display-grid');
        c.lineWidth = 1;
        c.setLineDash([4, 4]);
        c.beginPath();
        c.moveTo(4, Math.round(mid) + 0.5);
        c.lineTo(w - 4, Math.round(mid) + 0.5);
        c.stroke();
        c.setLineDash([]);
        return;
      }
      c.fillText(s.status === 'making' ? 'Making the sound…' : 'No sound picked. Pick one with the sound box above, or load one from your PC.', w / 2, mid, w - 16);
      return;
    }
    const p = places();
    const secs = s.sound.frames / s.sound.rate;
    const span = s.view.to - s.view.from;
    const steps = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5];
    const shown = span * secs;
    const tick = steps.find((t) => (t / shown) * w >= 70) || 5;
    c.fillStyle = W.token('--smp-ruler');
    c.strokeStyle = W.token('--display-grid');
    c.lineWidth = 1;
    c.textAlign = 'left';
    c.beginPath();
    for (let t = Math.ceil((s.view.from * secs) / tick) * tick; t <= s.view.to * secs + 1e-9; t += tick) {
      const x = Math.round(xOf(t / secs, w)) + 0.5;
      c.moveTo(x, top);
      c.lineTo(x, bottom);
      if (x + 3 < w - 30) c.fillText(timeText(t, tick), x + 3, top / 2 + 0.5);
    }
    c.stroke();
    c.strokeStyle = W.token('--display-grid-strong');
    c.beginPath();
    c.moveTo(0, Math.round(mid) + 0.5);
    c.lineTo(w, Math.round(mid) + 0.5);
    c.stroke();

    // The loop: tinted, with its crossfade shaded at the end of a forward loop.
    if (p.looping) {
      const x1 = xOf(p.la, w);
      const x2 = xOf(p.lb, w);
      c.fillStyle = W.token('--smp-loop-fill');
      c.fillRect(x1, top, x2 - x1, bottom - top);
      if (s.loop === 1 && s.xfade > 0) {
        const xw = (x2 - x1) * s.xfade * 0.5;
        const g = c.createLinearGradient(x2 - xw, 0, x2, 0);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, W.token('--smp-xfade'));
        c.fillStyle = g;
        c.fillRect(x2 - xw, top, xw, bottom - top);
      }
    }

    // The wave, one column per pixel: the loudest and softest sample in it. Bright where it plays.
    const { mono, peak } = monoOf(s.sound);
    const F = mono.length;
    const k = Math.pow(10, s.gainDb / 20) * (s.normalise && peak > 0 ? 1 / peak : 1);
    const lo = Math.min(p.a, p.b);
    const hi = Math.max(p.a, p.b);
    const bright = W.token('--smp-wave');
    const dim = W.token('--smp-wave-dim');
    const cols = Math.max(1, Math.floor(w));
    for (let i = 0; i < cols; i++) {
      const s0 = s.view.from + (i / cols) * span;
      const s1 = s.view.from + ((i + 1) / cols) * span;
      const a = Math.max(0, Math.floor(s0 * F));
      const b = Math.min(F, Math.max(a + 1, Math.floor(s1 * F)));
      if (a >= F) break;
      let mn = 1;
      let mx = -1;
      // From the last sample of the column before, so the columns join up when zoomed in close.
      for (let j = a > 0 ? a - 1 : a; j < b; j++) { const v = mono[j]; if (v < mn) mn = v; if (v > mx) mx = v; }
      if (mx < mn) continue;
      const yTop = mid - Math.min(1, mx * k) * half;
      const yBot = mid - Math.max(-1, mn * k) * half;
      const centre = (s0 + s1) / 2;
      c.fillStyle = centre >= lo && centre <= hi ? bright : dim;
      c.fillRect(i, yTop, 1, Math.max(1, yBot - yTop));
    }

    // Outside the part that plays: a shade over the wave.
    c.fillStyle = W.token('--smp-outside');
    const xl = xOf(lo, w);
    const xr = xOf(hi, w);
    if (xl > 0) c.fillRect(0, top, Math.min(w, xl), bottom - top);
    if (xr < w) c.fillRect(Math.max(0, xr), top, w - Math.max(0, xr), bottom - top);

    const hot = W.token('--smp-hot');
    // The fades: a ramp from nothing at the note's start (or end) to full, with a round handle.
    const fadeLine = (/** @type {number} */ anchor, /** @type {number} */ at, /** @type {boolean} */ on, /** @type {string} */ part) => {
      const xa = xOf(anchor, w);
      const xb = xOf(at, w);
      c.strokeStyle = s.hot === part ? hot : W.token('--smp-fade');
      c.globalAlpha = on ? 1 : 0.4;
      c.lineWidth = W.tokenNumber('--draw-curve-w', 1.6);
      c.beginPath();
      c.moveTo(xa, bottom);
      c.lineTo(xb, top + FADE_LANE / 2);
      c.stroke();
      c.fillStyle = W.token('--display-bg');
      c.beginPath();
      c.arc(xb, top + FADE_LANE / 2, s.hot === part ? 4.5 : 3.5, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.globalAlpha = 1;
    };
    fadeLine(p.inAnchor, p.fadeInAt, true, 'fadeIn');
    // A fade out only works on a sound that does not loop.
    fadeLine(p.outAnchor, p.fadeOutAt, !p.looping, 'fadeOut');

    // Start and End: a line the whole height, a tag in the ruler on the side that plays.
    const tag = (/** @type {number} */ share, /** @type {string} */ text, /** @type {boolean} */ right, /** @type {string} */ part) => {
      const x = Math.round(xOf(share, w)) + 0.5;
      const isHot = s.hot === part;
      const col = isHot ? hot : W.token('--smp-mark');
      c.strokeStyle = col;
      c.lineWidth = isHot ? 2 : 1.4;
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, bottom);
      c.stroke();
      const tw = c.measureText(text).width + 8;
      const tx = right ? x : x - tw;
      c.fillStyle = col;
      c.fillRect(tx, 0, tw, top - 1);
      c.fillStyle = W.token('--smp-mark-ink');
      c.textAlign = 'left';
      c.fillText(text, tx + 4, top / 2);
    };
    // The tag where the sound starts carries the arrow of the way it plays.
    const startFirst = p.a <= p.b;
    tag(p.a, s.reverse ? 'Start' : '▶ Start', startFirst, 'start');
    tag(p.b, s.reverse ? 'End ◀' : 'End', !startFirst, 'end');

    // The loop's marks and its bar along the bottom.
    if (p.looping) {
      const x1 = Math.round(xOf(p.la, w)) + 0.5;
      const x2 = Math.round(xOf(p.lb, w)) + 0.5;
      const loopCol = W.token('--smp-loop');
      for (const [x, part] of /** @type {[number, string][]} */ ([[x1, 'loopStart'], [x2, 'loopEnd']])) {
        c.strokeStyle = s.hot === part ? hot : loopCol;
        c.lineWidth = s.hot === part ? 2 : 1.2;
        c.setLineDash([3, 3]);
        c.beginPath();
        c.moveTo(x, top);
        c.lineTo(x, bottom);
        c.stroke();
        c.setLineDash([]);
      }
      c.fillStyle = loopCol;
      c.fillRect(x1, bottom + 2, Math.max(2, x2 - x1), h - bottom - 4);
      // Grips at both ends of the bar.
      c.fillStyle = W.token('--smp-loop-ink');
      c.fillRect(x1 + 1, bottom + 4, 2, h - bottom - 8);
      c.fillRect(x2 - 3, bottom + 4, 2, h - bottom - 8);
      const label = s.loop === 2 ? 'Loop ⇄ back and forth' : 'Loop ⟳';
      c.textAlign = 'center';
      c.fillText(label, (x1 + x2) / 2, bottom + (h - bottom) / 2 + 0.5, Math.max(10, x2 - x1 - 10));
    } else {
      c.fillStyle = W.token('--text-3');
      c.textAlign = 'left';
      c.fillText(s.oneShot ? 'One shot: plays to the end, never loops' : 'No loop', 6, bottom + (h - bottom) / 2 + 0.5, w - 12);
    }

    // Played backwards: said in words at the right of the bottom strip, under where a note starts.
    if (s.reverse) {
      c.fillStyle = W.token('--smp-mark');
      c.textAlign = 'right';
      c.fillText('◀ plays backwards, from End to Start', w - 6, bottom + (h - bottom) / 2 + 0.5, Math.max(10, w * 0.45));
    }

    // Zoomed in: say how far, at the top right.
    if (span < 0.999) {
      c.fillStyle = W.token('--smp-ruler');
      c.textAlign = 'right';
      c.fillText('×' + (1 / span).toFixed(1) + '  · double-click: whole sound', w - 4, top + 9);
    }
  });
  // The words over the picture when it has no sound to draw, with a button that fixes it.
  const say = W.el('div', 'smp-wave-say');
  const sayTitle = W.el('p', 'smp-wave-say-title');
  const sayText = W.el('p', 'smp-wave-say-text');
  const sayBar = W.el('div', 'own-bar');
  const sayFix = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn smp-wave-fix'));
  sayFix.type = 'button';
  say.append(sayTitle, sayText, sayBar, sayFix);
  say.hidden = true;
  root.append(sharp.canvas, heads, say);

  /**
   * @param {number} sx
   * @param {number} sy
   * @returns {WaveHit|null}
   */
  function hit(sx, sy) {
    if (!st) return null;
    const { x, y } = sharp.local(sx, sy);
    const { w, h } = sharp.size();
    if (!w || !h || x < -2 || x > w + 2 || y < 0 || y > h) return null;
    const span = st.view.to - st.view.from;
    const share = Math.min(1, Math.max(0, st.view.from + (x / Math.max(1, w)) * span));
    const base = {
      scope: st.scope, part: /** @type {WaveHit['part']} */ ('wave'), param: '', value: 0, reset: 0, share, anchor: 0, dir: 1, lenMs: 1000,
      x, w, from: st.view.from, to: st.view.to,
    };
    if (!st.sound) return base;
    const p = places();
    base.lenMs = p.lenMs;
    const near = (/** @type {number} */ s) => Math.abs(xOf(s, w) - x);
    /** @type {{part: string, d: number}[]} */
    const cands = [];
    const top = RULER_H;
    const bottom = h - LOOP_H;
    // The fade handles sit in a lane at the top of the wave.
    if (y >= top - 2 && y <= top + FADE_LANE + 2) {
      cands.push({ part: 'fadeIn', d: near(p.fadeInAt) - 2 });
      cands.push({ part: 'fadeOut', d: near(p.fadeOutAt) - 2 });
    }
    // On the loop band the loop's marks come first.
    const loopFirst = y >= bottom - 4;
    if (p.looping) {
      cands.push({ part: 'loopStart', d: near(p.la) - (loopFirst ? 3 : 0) });
      cands.push({ part: 'loopEnd', d: near(p.lb) - (loopFirst ? 3 : 0) });
    }
    cands.push({ part: 'start', d: near(st.start) - (loopFirst ? 0 : 1) });
    cands.push({ part: 'end', d: near(st.end) - (loopFirst ? 0 : 1) });
    let best = null;
    for (const cand of cands) if (cand.d <= GRAB && (!best || cand.d < best.d)) best = cand;
    if (!best) return base;
    const part = /** @type {WaveHit['part']} */ (best.part);
    const param = /** @type {any} */ (WAVE_PARAMS)[part];
    const value = part === 'start' ? st.start : part === 'end' ? st.end : part === 'loopStart' ? st.loopStart
      : part === 'loopEnd' ? st.loopEnd : part === 'fadeIn' ? st.fadeIn : st.fadeOut;
    return Object.assign(base, {
      part, param, value, reset: st.resets[part] || 0,
      anchor: part === 'fadeIn' ? p.inAnchor : p.outAnchor, dir: part === 'fadeIn' ? p.inDir : p.outDir,
    });
  }

  return {
    el: root,
    canvas: sharp.canvas,
    hit,
    /** @param {WaveState} state */
    update(state) {
      st = state;
      const w = !state.sound && state.say ? state.say : null;
      say.hidden = !w;
      if (w) {
        W.setText(sayTitle, w.title);
        W.setText(sayText, w.text);
        sayText.hidden = !w.text;
        sayBar.hidden = state.status !== 'coming';
        sayBar.style.setProperty('--own-pct', String(w.pct / 100));
        sayFix.hidden = !w.fix;
        if (w.fix) {
          W.setText(sayFix, w.fix.text);
          sayFix.dataset.action = w.fix.action;
          if (w.fix.on) sayFix.dataset.on = w.fix.on; else delete sayFix.dataset.on;
        }
      }
      root.classList.toggle('is-missing', state.status === 'missing');
      root.classList.toggle('is-hot', !!state.hot);
      root.classList.toggle('is-zoomed', state.view.to - state.view.from < 0.999);
      sharp.redraw();
    },
    /**
     * The moving lines: where each sounding note reads its sound now (shares). Only the thin
     * layers move; the wave is not drawn again.
     * @param {number[]} shares
     * @returns {void}
     */
    reads(shares) {
      const list = st && st.sound ? shares : [];
      const { w } = sharp.size();
      while (lines.length < list.length) { const l = W.el('div', 'smp-read'); heads.append(l); lines.push(l); }
      for (let i = 0; i < lines.length; i++) {
        const on = i < list.length && w > 0;
        const x = on ? xOf(list[i], w) : -10;
        const show = on && x >= 0 && x <= w;
        if (lines[i].hidden === show) lines[i].hidden = !show;
        if (show) lines[i].style.transform = 'translateX(' + x.toFixed(1) + 'px)';
      }
    },
  };
}
