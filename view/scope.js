// Item 119: the scope behind the windows. When this player switches it on (the top bar's button
// beside Fullscreen), the empty desk behind the floating windows shows the music as a stereo
// vectorscope: one fine line in the theme's yellow over a faint round graph (a circle, tick marks
// on the rim, a cross through the middle, the L and R diagonals).
//
// The picture is the usual "mid up, side across" view: a sound in the middle of the stereo field
// draws a straight up-and-down line, a wide sound spreads sideways, and a sound only in the left
// (right) leans to the upper left (upper right). Out-of-phase sound lies flat.
//
// It never catches the pointer and lies under every window. It costs as little as it can:
//   - the round graph is drawn once (and again when the desk changes size or the theme changes);
//   - the line is drawn on its own square canvas, only as large as the circle, at most ~60 times a
//     second, only while the scope is on and sound is heard: after a moment of silence it draws a
//     calm dot and stops, and the next meter from the sound thread that has sound in it wakes it;
//   - the browser stops it on its own while the tab is hidden (requestAnimationFrame);
//   - the screen density is capped, so a sharp screen does not make it four times the work.
//
// It reads the music through `source` (set by main.js): the view asks for numbers, the engine never
// knows who draws them. It changes nothing.

import * as W from './widgets/index.js';

/** How many samples are read per side each frame (the engine keeps this many, about 21 ms). */
const SAMPLES = 1024;
/** The least time between two drawings, in ms (about 60 a second, also on a faster screen). */
const FRAME_MS = 15.5;
/** Below this (the loudest point's size), the music counts as silent. */
const SILENT = 0.0015;
/** This long silent, the scope draws its calm dot and stops, in ms. */
const REST_AFTER_MS = 1200;
/** The circle's share of the desk's smaller side. */
const FILL = 0.84;
/** The screen density is capped here (a thin line stays sharp; the work stays small). */
const DPR_MAX = 1.5;
/** The size the loudest point is drawn at, as a share of the circle (the rest is headroom). */
const REACH = 0.9;
/** The quietest level that is still blown up to REACH (quieter music draws smaller). */
const GAIN_FLOOR = 0.3;
/** How fast the size follows quieter music, per frame (louder music is followed at once). */
const RELEASE = 0.985;
/** How many earlier frames fade behind the line (a short glow trail). */
const TRAIL = 2;

/**
 * Where the scope gets its numbers. Set by main.js.
 * @typedef {Object} ScopeSource
 * @property {(left: Float32Array, right: Float32Array) => boolean} read   the latest left and right
 *           samples; false when nothing is listening yet
 */

/**
 * @returns {{
 *   el: HTMLElement,
 *   source: ScopeSource|null,
 *   setOn: (on: boolean) => void,
 *   heard: (peak: number) => void,
 *   resize: () => void,
 *   redrawGrid: () => void,
 *   test: (ratio?: number[]|null) => void,
 *   stats: () => {on: boolean, running: boolean, frames: number, lastMs: number, avgMs: number, maxMs: number, side: number, dpr: number},
 * }}
 */
export function createScope() {
  const el = W.el('div', 'desk-scope');
  el.setAttribute('aria-hidden', 'true');
  el.hidden = true;
  const gridCanvas = /** @type {HTMLCanvasElement} */ (W.el('canvas', 'desk-scope-grid'));
  const lineCanvas = /** @type {HTMLCanvasElement} */ (W.el('canvas', 'desk-scope-line'));
  el.append(gridCanvas, lineCanvas);
  const grid = /** @type {CanvasRenderingContext2D} */ (gridCanvas.getContext('2d'));
  const line = /** @type {CanvasRenderingContext2D} */ (lineCanvas.getContext('2d'));

  const left = new Float32Array(SAMPLES);
  const right = new Float32Array(SAMPLES);
  /** The points of this frame and the TRAIL frames before it, in canvas px (x, y, x, y...). */
  const frames = Array.from({ length: TRAIL + 1 }, () => new Float32Array(SAMPLES * 2));
  /** How many of `frames` hold a drawing (they fill up after a rest). */
  let filled = 0;
  /** Which of `frames` is the newest. */
  let newest = 0;

  let on = false;
  let running = false;
  /** A frame is already asked for (so a quick off and on never starts a second loop). */
  let asked = false;
  let lastDraw = 0;
  let silentSince = 0;
  /** The size the music has had lately (follows louder at once, quieter slowly). */
  let level = 0;
  /** The square's side in CSS px, and the density it is drawn at. */
  let side = 0;
  let dpr = 1;
  /** @type {number[]|null} a test figure (GAME.debug.scope.test) in place of the music */
  let testRatio = null;
  let testStart = 0;
  const stat = { frames: 0, lastMs: 0, sumMs: 0, maxMs: 0 };

  /** @type {{el: HTMLElement, source: ScopeSource|null, setOn: (on: boolean) => void, heard: (peak: number) => void, resize: () => void, redrawGrid: () => void, test: (ratio?: number[]|null) => void, stats: () => any}} */
  const api = {
    el,
    source: null,
    setOn,
    heard,
    resize,
    redrawGrid,
    test,
    stats: () => ({
      on, running, frames: stat.frames, lastMs: stat.lastMs,
      avgMs: stat.frames ? stat.sumMs / stat.frames : 0, maxMs: stat.maxMs, side, dpr,
    }),
  };

  // The desk changes size (the window, the column beside it): the square follows.
  const watch = new ResizeObserver(() => { if (on) resize(); });
  watch.observe(el);

  /**
   * @param {boolean} want
   * @returns {void}
   */
  function setOn(want) {
    if (want === on) return;
    on = want;
    el.hidden = !on;
    if (!on) { running = false; filled = 0; return; }
    resize();
    start();
  }

  /**
   * A meter from the sound thread came in (about 30 a second): wake the scope when there is sound.
   * @param {number} peak   the loudest sample of the master since the last meter
   * @returns {void}
   */
  function heard(peak) {
    if (on && !running && peak > SILENT && !document.hidden) start();
  }

  /** @returns {void} */
  function start() {
    if (running) return;
    running = true;
    silentSince = 0;
    again();
  }

  /** Asks for the next frame, once. @returns {void} */
  function again() {
    if (asked) return;
    asked = true;
    requestAnimationFrame(tick);
  }

  /** Sizes the square to the desk and draws the round graph. @returns {void} */
  function resize() {
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return;
    const s = Math.max(40, Math.floor(Math.min(w, h) * FILL));
    const d = Math.min(DPR_MAX, window.devicePixelRatio || 1);
    if (s === side && d === dpr) return;
    side = s;
    dpr = d;
    for (const c of [gridCanvas, lineCanvas]) {
      c.style.width = s + 'px';
      c.style.height = s + 'px';
      c.width = Math.round(s * d);
      c.height = Math.round(s * d);
    }
    filled = 0;
    redrawGrid();
    if (!running) drawRest();
  }

  /** The round graph: drawn once per size and theme. @returns {void} */
  function redrawGrid() {
    if (!side) return;
    const g = grid;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, side, side);
    const c = side / 2;
    const r = c - 1;
    const strong = W.token('--scope-grid') || 'rgba(255,255,255,0.13)';
    const faint = W.token('--scope-grid-faint') || 'rgba(255,255,255,0.06)';
    g.lineWidth = 1;
    // The rim, and a circle at half size.
    g.strokeStyle = strong;
    g.beginPath();
    g.arc(c, c, r - 0.5, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = faint;
    g.beginPath();
    g.arc(c, c, r / 2, 0, Math.PI * 2);
    g.stroke();
    // Tick marks on the rim: a small one every 5 degrees, a longer one every 30.
    const small = new Path2D();
    const big = new Path2D();
    for (let i = 0; i < 72; i++) {
      const a = i * Math.PI / 36;
      const long = i % 6 === 0;
      const len = long ? Math.max(6, r * 0.045) : Math.max(3, r * 0.02);
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      const p = long ? big : small;
      p.moveTo(c + cx * (r - 0.5), c + cy * (r - 0.5));
      p.lineTo(c + cx * (r - len), c + cy * (r - len));
    }
    g.strokeStyle = faint;
    g.stroke(small);
    g.strokeStyle = strong;
    g.stroke(big);
    // The cross through the middle (mid up and down, side across), and the L and R diagonals.
    g.strokeStyle = strong;
    g.beginPath();
    g.moveTo(c, c - r); g.lineTo(c, c + r);
    g.moveTo(c - r, c); g.lineTo(c + r, c);
    g.stroke();
    g.strokeStyle = faint;
    g.setLineDash([2, 5]);
    const k = r * Math.SQRT1_2;
    g.beginPath();
    g.moveTo(c - k, c - k); g.lineTo(c + k, c + k);
    g.moveTo(c + k, c - k); g.lineTo(c - k, c + k);
    g.stroke();
    g.setLineDash([]);
    // L and R where a sound only in that side would reach, outside the rim's ticks.
    g.fillStyle = strong;
    g.font = Math.round(Math.max(9, Math.min(13, r * 0.035))) + 'px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const t = r - Math.max(16, r * 0.085);
    g.fillText('L', c - t * Math.SQRT1_2, c - t * Math.SQRT1_2);
    g.fillText('R', c + t * Math.SQRT1_2, c - t * Math.SQRT1_2);
    g.fillText('M', c + Math.max(8, r * 0.03), c - t);
    if (!running) drawRest();
  }

  /**
   * Fills left and right with a test figure: two sines in the given ratio, one slowly drifting, so
   * the figure turns as on an old screen. In place of the music (headless runs have no sound).
   * @param {number[]} ratio
   * @param {number} now
   * @returns {void}
   */
  function fillTest(ratio, now) {
    const rate = 48000;
    const base = rate / SAMPLES;
    const t0 = (now - testStart) / 1000;
    const drift = t0 * 0.35;
    for (let i = 0; i < SAMPLES; i++) {
      const t = i / rate;
      left[i] = 0.62 * Math.sin(2 * Math.PI * base * ratio[0] * t);
      right[i] = 0.62 * Math.sin(2 * Math.PI * base * ratio[1] * t + Math.PI / 4 + 2 * Math.PI * drift);
    }
  }

  /**
   * @param {number} now
   * @returns {void}
   */
  function tick(now) {
    asked = false;
    if (!on || !running) { running = false; return; }
    if (now - lastDraw < FRAME_MS) { again(); return; }
    lastDraw = now;
    const t0 = performance.now();
    let got = false;
    if (testRatio) { fillTest(testRatio, now); got = true; }
    else if (api.source) got = api.source.read(left, right);
    // Mid up, side across: m = (L + R) / sqrt 2, s = (R - L) / sqrt 2 (the same size as L and R).
    let peak2 = 0;
    if (got) {
      for (let i = 0; i < SAMPLES; i++) {
        const l = left[i];
        const r = right[i];
        const n = l * l + r * r;
        if (n > peak2) peak2 = n;
      }
    }
    const peak = Math.sqrt(peak2);
    if (peak < SILENT) {
      if (!silentSince) silentSince = now;
      if (now - silentSince > REST_AFTER_MS) {
        running = false;
        level = 0;
        filled = 0;
        drawRest();
        return;
      }
    } else silentSince = 0;
    level = peak > level ? peak : Math.max(peak, level * RELEASE);
    const c = side / 2;
    const r = c - 2;
    const scale = (REACH * r) / Math.max(GAIN_FLOOR, level);
    newest = (newest + 1) % frames.length;
    const pts = frames[newest];
    for (let i = 0, j = 0; i < SAMPLES; i++, j += 2) {
      const l = left[i];
      const rr = right[i];
      let x = (rr - l) * Math.SQRT1_2 * scale;
      let y = (l + rr) * Math.SQRT1_2 * scale;
      // Louder than the circle (a sudden jump before the size caught up): kept on the rim.
      const n = x * x + y * y;
      if (n > r * r) { const f = r / Math.sqrt(n); x *= f; y *= f; }
      pts[j] = c + x;
      pts[j + 1] = c - y;
    }
    filled = Math.min(frames.length, filled + 1);
    drawLine();
    const ms = performance.now() - t0;
    stat.frames++;
    stat.lastMs = ms;
    stat.sumMs += ms;
    if (ms > stat.maxMs) stat.maxMs = ms;
    again();
  }

  /**
   * One path through the points.
   * @param {Float32Array} pts
   * @returns {void}
   */
  function trace(pts) {
    const g = line;
    g.beginPath();
    g.moveTo(pts[0], pts[1]);
    for (let j = 2; j < pts.length; j += 2) g.lineTo(pts[j], pts[j + 1]);
    g.stroke();
  }

  /** The line, its fading trail and its soft glow. @returns {void} */
  function drawLine() {
    const g = line;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, side, side);
    const colour = W.token('--scope-line') || '#e8b24a';
    const width = W.tokenNumber('--scope-line-width', 1);
    const glow = W.tokenNumber('--scope-glow', 0.16);
    g.strokeStyle = colour;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    // The older frames first, fainter the older they are.
    for (let k = filled - 1; k >= 1; k--) {
      g.globalAlpha = 0.28 / k;
      g.lineWidth = width;
      trace(frames[(newest - k + frames.length) % frames.length]);
    }
    const pts = frames[newest];
    if (glow > 0) {
      g.globalAlpha = glow;
      g.lineWidth = width * 3.5;
      trace(pts);
    }
    g.globalAlpha = 0.92;
    g.lineWidth = width;
    trace(pts);
    g.globalAlpha = 1;
  }

  /** Silence: a small calm dot in the middle. @returns {void} */
  function drawRest() {
    if (!side) return;
    const g = line;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, side, side);
    g.globalAlpha = 0.6;
    g.fillStyle = W.token('--scope-line') || '#e8b24a';
    g.beginPath();
    g.arc(side / 2, side / 2, 1.6, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
  }

  /**
   * GAME.debug.scope.test([2, 3]): a test figure in place of the music; test(null) ends it.
   * @param {number[]|null} [ratio]
   * @returns {void}
   */
  function test(ratio) {
    testRatio = ratio === null ? null : (Array.isArray(ratio) && ratio.length === 2 ? ratio : [2, 3]);
    testStart = performance.now();
    stat.frames = 0; stat.sumMs = 0; stat.maxMs = 0;
    if (on) start();
  }

  return api;
}
