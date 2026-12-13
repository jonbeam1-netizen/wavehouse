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

// ---------------------------------------------------------------------------------------------
// Item 134 (B1): the synth's envelope picture, set by grabbing it. Time runs across the picture on
// a real scale (marks in ms or seconds, or in note lengths when the stage times follow the tempo),
// so a stage is as wide as it lasts. Its span is worked out by whoever draws it (auto-fit, or the
// player's zoom); the sustain plateau always takes the same share of the span, as if the key were
// held that long. Four points can be grabbed where the stages meet: the peak (attack time), the end
// of the hold, the end of the decay (decay time and sustain level) and the end of the release; a
// small dot on each slope bends it, as before. hit(x, y) says which; input/surfaces/envShape.js
// turns the drag into knob edits.

/** The share of the span the sustain plateau takes. */
const PLATEAU = 0.15;
/** Nice numbers for a span and for the distance between time marks. */
const NICE = [1, 1.5, 2, 3, 4, 5, 6, 8];
const TICK_NICE = [1, 2, 2.5, 5];

/**
 * The smallest nice number at or above v (1, 1.5, 2, 3, 4, 5, 6, 8 times a power of ten).
 * @param {number} v
 * @returns {number}
 */
export function niceSpan(v) {
  const x = Math.max(1e-6, v);
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  for (const n of NICE) if (n * p >= x - 1e-9) return n * p;
  return 10 * p;
}

/**
 * The span (ms) that shows a whole envelope: attack, hold, decay and release fill 85% of it.
 * @param {{attack: number, hold: number, decay: number, release: number}} e
 * @returns {number}
 */
export function fitSpan(e) {
  const total = Math.max(0, e.attack) + Math.max(0, e.hold) + Math.max(0, e.decay) + Math.max(0, e.release);
  return Math.max(20, niceSpan(total / (1 - PLATEAU)));
}

/**
 * A number of beats as a note length from the bar's start: 1 = "1/4", 1.5 = "3/8", 4 = "1 bar".
 * @param {number} beats
 * @returns {string}
 */
export function beatsText(beats) {
  const whole = beats / 4;
  if (whole >= 1 - 1e-6) {
    const n = Math.round(whole * 100) / 100;
    return n + (n === 1 ? ' bar' : ' bars');
  }
  let num = Math.round(whole * 192);
  let den = 192;
  /** @param {number} a @param {number} b @returns {number} */
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const g = gcd(num, den) || 1;
  num /= g; den /= g;
  return num + '/' + den;
}

/**
 * A time in ms as short text for the marks: "250ms", "1.5s".
 * @param {number} ms
 * @returns {string}
 */
function msText(ms) {
  if (ms >= 1000) return (Math.round(ms / 10) / 100) + 's';
  return (Math.round(ms * 10) / 10) + 'ms';
}

/**
 * Times in ms, sustain 0..1, bends -1..1.
 * @typedef {Object} TimedEnvState
 * @property {number} attack
 * @property {number} hold
 * @property {number} decay
 * @property {number} sustain
 * @property {number} release
 * @property {number} [attackCurve]
 * @property {number} [decayCurve]
 * @property {number} [releaseCurve]
 * @property {number} span          ms across the picture
 * @property {number} [beatMs]      ms per beat when the times are note lengths (the marks are then note lengths); 0 = ms
 * @property {number|null} [level]  0..1, the envelope's output now (null = nothing sounding)
 * @property {boolean} [loop]       it starts again after the decay while a key is held
 * @property {string} [hover]       what is under the pointer: 'p:attack' (a point), 'b:decay' (a bend dot), or ''
 */

/**
 * What is under a spot of the timed envelope.
 * @typedef {Object} TimedEnvHit
 * @property {''|'point'|'bend'} part
 * @property {''|'attack'|'hold'|'decay'|'release'} stage
 * @property {number} bend        the stage's bend now (a bend part)
 * @property {number} x           the spot, CSS px from the picture's left
 * @property {number} y           and from its top
 * @property {number} pxPerMs     CSS px of the picture per ms
 * @property {number} height      the height a level of 0..1 takes, CSS px
 */

/**
 * Builds the synth's envelope picture (item 134).
 * @returns {{el: HTMLElement, canvas: HTMLCanvasElement, hit: (x: number, y: number) => TimedEnvHit,
 *            update: (state: TimedEnvState) => void}}
 */
export function createTimedEnvelope() {
  const root = el('div', 'display envelope env-timed');
  /** @type {TimedEnvState} */
  let env = { attack: 10, hold: 0, decay: 300, sustain: 0.6, release: 400, span: 1000 };
  const pad = 7;
  const top = 6;
  const foot = 12;

  /**
   * Where everything sits on a canvas this big.
   * @param {number} w
   * @param {number} h
   * @returns {{k: number, xs: number[], yOf: (v: number) => number, uh: number, bottom: number}}
   *          xs: start, end of attack, end of hold, end of decay, end of plateau, end of release
   */
  function place(w, h) {
    const uw = Math.max(10, w - pad * 2);
    const k = uw / Math.max(1e-6, env.span);
    const bottom = h - foot;
    const uh = Math.max(8, bottom - top);
    const xs = [pad];
    for (const ms of [env.attack, env.hold, env.decay]) xs.push(xs[xs.length - 1] + Math.max(0, ms) * k);
    xs.push(xs[3] + uw * PLATEAU);
    xs.push(xs[4] + Math.max(0, env.release) * k);
    return { k, xs, yOf: (v) => bottom - Math.min(1, Math.max(0, v)) * uh, uh, bottom };
  }

  const sharp = createSharpCanvas('display-canvas', (ctx, w, h) => {
    const { k, xs, yOf, bottom } = place(w, h);
    const line = token('--mod');
    const s = Math.min(1, Math.max(0, env.sustain));
    const hover = env.hover || '';

    // The time marks: a faint line every nice step, with its time at the foot.
    const beatMs = env.beatMs || 0;
    let step;
    if (beatMs > 0) {
      const beats = env.span / beatMs;
      const opts = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 16, 32, 64];
      step = (opts.find((b) => beats / b <= 7) || 64) * beatMs;
    } else {
      const p = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, env.span / 6))));
      step = (TICK_NICE.find((n) => env.span / (n * p) <= 7) || 10) * p;
    }
    ctx.strokeStyle = token('--display-grid');
    ctx.lineWidth = tokenNumber('--draw-grid-w', 1);
    ctx.beginPath();
    for (let q = 1; q < 4; q++) { const y = Math.round(top + ((bottom - top) * q) / 4) + 0.5; ctx.moveTo(pad, y); ctx.lineTo(w - pad, y); }
    const marks = [];
    for (let t = step; t < env.span * 1.0001 && marks.length < 40; t += step) {
      const x = Math.round(pad + t * k) + 0.5;
      ctx.moveTo(x, top); ctx.lineTo(x, bottom);
      marks.push([x, t]);
    }
    ctx.stroke();
    ctx.strokeStyle = token('--display-grid-strong');
    ctx.beginPath();
    ctx.moveTo(pad, Math.round(bottom) + 0.5); ctx.lineTo(w - pad, Math.round(bottom) + 0.5);
    ctx.stroke();
    ctx.fillStyle = token('--text-3');
    ctx.font = token('--fs-2xs') + ' ' + token('--font-ui');
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'center';
    let lastRight = -1;
    for (const [x, t] of marks) {
      const text = beatMs > 0 ? beatsText(t / beatMs) : msText(t);
      const tw = ctx.measureText(text).width;
      if (x - tw / 2 < lastRight + 4 || x + tw / 2 > w - 1) continue;
      ctx.fillText(text, x, h - 1);
      lastRight = x + tw / 2;
    }
    ctx.textAlign = 'left';

    // The curve, clipped to the picture (a zoomed-in picture shows the start of it).
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad - 4, 0, w - pad * 2 + 8, h);
    ctx.clip();
    const steps = 40;
    /** @returns {void} */
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(xs[0], yOf(0));
      for (let i = 1; i <= steps; i++) { const t = i / steps; ctx.lineTo(xs[0] + (xs[1] - xs[0]) * t, yOf(shapeCurve(t, env.attackCurve || 0))); }
      ctx.lineTo(xs[2], yOf(1));
      for (let i = 1; i <= steps; i++) { const t = i / steps; ctx.lineTo(xs[2] + (xs[3] - xs[2]) * t, yOf(1 + (s - 1) * shapeCurve(t, env.decayCurve || 0))); }
      ctx.lineTo(xs[4], yOf(s));
      for (let i = 1; i <= steps; i++) { const t = i / steps; ctx.lineTo(xs[4] + (xs[5] - xs[4]) * t, yOf(s - s * shapeCurve(t, env.releaseCurve || 0))); }
    };
    trace();
    ctx.lineTo(xs[5], yOf(0));
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, top, 0, bottom);
    grad.addColorStop(0, token('--mod-fill'));
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fill();
    trace();
    ctx.strokeStyle = line;
    ctx.lineWidth = tokenNumber('--draw-curve-w', 1.6);
    ctx.lineJoin = 'round';
    ctx.stroke();
    // The key is let go here: a faint dashed line at the plateau's end.
    ctx.strokeStyle = token('--mod-dim');
    ctx.lineWidth = tokenNumber('--draw-grid-w', 1);
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(Math.round(xs[4]) + 0.5, top); ctx.lineTo(Math.round(xs[4]) + 0.5, bottom);
    ctx.stroke();
    ctx.setLineDash([]);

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

    // The bend dots: the middle of each slope that is wide enough to grab.
    const bendAt = bendDots(xs, yOf, s);
    for (const d of bendAt) {
      const on = hover === 'b:' + d.stage;
      const r = on ? 4.2 : 3;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y - r); ctx.lineTo(d.x + r, d.y); ctx.lineTo(d.x, d.y + r); ctx.lineTo(d.x - r, d.y);
      ctx.closePath();
      ctx.fillStyle = on ? token('--mod-bright') : token('--display-bg');
      ctx.fill();
      ctx.strokeStyle = on ? token('--mod-bright') : line;
      ctx.lineWidth = tokenNumber('--draw-point-w', 1.4);
      ctx.stroke();
    }

    // The points where the stages meet.
    for (const p of pointsOf(xs, yOf, s)) {
      const on = hover === 'p:' + p.stage;
      ctx.beginPath();
      ctx.arc(p.x, p.y, on ? 4.6 : 3.4, 0, Math.PI * 2);
      ctx.fillStyle = on ? line : token('--display-bg');
      ctx.fill();
      ctx.strokeStyle = on ? token('--mod-bright') : line;
      ctx.lineWidth = tokenNumber('--draw-curve-w', 1.6);
      ctx.stroke();
    }
    ctx.restore();

    // Where the envelope is now (from the sound thread): a level line with a dot at the edge.
    if (env.level !== undefined && env.level !== null) {
      const y = yOf(env.level);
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
  sharp.canvas.dataset.hint = 'env.points';
  sharp.canvas.classList.add('is-surface');
  root.append(sharp.canvas);

  /**
   * @param {number[]} xs
   * @param {(v: number) => number} yOf
   * @param {number} s
   * @returns {{stage: 'attack'|'hold'|'decay'|'release', x: number, y: number}[]}
   */
  function pointsOf(xs, yOf, s) {
    return [
      { stage: 'attack', x: xs[1], y: yOf(1) },
      { stage: 'hold', x: xs[2], y: yOf(1) },
      { stage: 'decay', x: xs[3], y: yOf(s) },
      { stage: 'release', x: xs[5], y: yOf(0) },
    ];
  }

  /**
   * @param {number[]} xs
   * @param {(v: number) => number} yOf
   * @param {number} s
   * @returns {{stage: 'attack'|'decay'|'release', x: number, y: number}[]}
   */
  function bendDots(xs, yOf, s) {
    /** @type {{stage: 'attack'|'decay'|'release', x: number, y: number}[]} */
    const out = [];
    if (xs[1] - xs[0] >= 14) out.push({ stage: 'attack', x: (xs[0] + xs[1]) / 2, y: yOf(shapeCurve(0.5, env.attackCurve || 0)) });
    if (xs[3] - xs[2] >= 14 && s < 0.97) out.push({ stage: 'decay', x: (xs[2] + xs[3]) / 2, y: yOf(1 + (s - 1) * shapeCurve(0.5, env.decayCurve || 0)) });
    if (xs[5] - xs[4] >= 14 && s > 0.03) out.push({ stage: 'release', x: (xs[4] + xs[5]) / 2, y: yOf(s - s * shapeCurve(0.5, env.releaseCurve || 0)) });
    return out;
  }

  /**
   * What is under a spot, in screen pixels from the canvas's top left (what the input layer
   * measures); a panel drawn smaller than it is laid out is taken into account here.
   * @param {number} sx
   * @param {number} sy
   * @returns {TimedEnvHit}
   */
  function hit(sx, sy) {
    const { x, y } = sharp.local(sx, sy);
    const { w, h } = sharp.size();
    const { k, xs, yOf, uh } = place(w, h);
    const s = Math.min(1, Math.max(0, env.sustain));
    /** @type {TimedEnvHit} */
    const base = { part: '', stage: '', bend: 0, x, y, pxPerMs: k, height: uh };
    // The nearest point within reach; the peak and the end of the hold share a spot while the
    // hold is 0: left of it is the attack, right of it the hold.
    let best = null;
    let bestD = 9;
    for (const p of pointsOf(xs, yOf, s)) {
      if (p.x > w + 4) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD - 0.01 || (best && Math.abs(d - bestD) < 0.01 && p.stage === 'hold' && x > xs[1])) { bestD = d; best = p; }
    }
    if (best && best.stage === 'hold' && Math.abs(xs[2] - xs[1]) < 1 && x <= xs[1]) best = { stage: 'attack', x: xs[1], y: yOf(1) };
    if (best) return Object.assign(base, { part: 'point', stage: best.stage });
    const curves = { attack: env.attackCurve || 0, decay: env.decayCurve || 0, release: env.releaseCurve || 0 };
    for (const d of bendDots(xs, yOf, s)) {
      if (Math.hypot(d.x - x, d.y - y) <= 8) return Object.assign(base, { part: 'bend', stage: d.stage, bend: curves[d.stage] });
    }
    // Anywhere on a slope, near its line, also bends it.
    /** @type {[('attack'|'decay'|'release'), number, number, (t: number) => number][]} */
    const slopes = [
      ['attack', xs[0], xs[1], (t) => shapeCurve(t, curves.attack)],
      ['decay', xs[2], xs[3], (t) => 1 + (s - 1) * shapeCurve(t, curves.decay)],
      ['release', xs[4], xs[5], (t) => s - s * shapeCurve(t, curves.release)],
    ];
    for (const [stage, a, b, f] of slopes) {
      if (b - a < 6 || x < a || x > b) continue;
      if (Math.abs(yOf(f((x - a) / (b - a))) - y) <= 7) return Object.assign(base, { part: 'bend', stage, bend: curves[stage] });
    }
    return base;
  }

  return {
    el: root,
    canvas: sharp.canvas,
    hit,
    update(state) {
      env = state;
      root.classList.toggle('can-grab', !!state.hover);
      sharp.redraw();
    },
  };
}
