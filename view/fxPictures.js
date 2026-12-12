// The live pictures of the effect windows (item 118). One canvas; what it shows depends on the
// effect type. Our own look: the display's dark ground, a faint grid, the accent colour for the
// curve. The maths are in input/fxMath.js (no DOM there).
//
// Drawn again only when a knob changed, or when the sound moves something the picture shows (the
// in and out levels of meter.fxv, a compressor's turn-down, a pump's beat, a sweep's phase). While
// no sound flows (and the song is stopped) nothing moves, so nothing is drawn.
//
// Item 118b: the EQ's three band dots can be dragged. This file only says what is under the
// pointer (hit); input/surfaces/eqBands.js turns a drag or a wheel into knob changes.

import * as W from './widgets/index.js';
import {
  distPictureOut, compOutDb, filterPictureDb, pumpPictureCurve,
  eqShape, eqCurveDb, eqFreqPos, eqPosFreq, reductionDb,
} from '../input/fxMath.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Effect} Effect */

/**
 * What the sound is doing now, from the meter.
 * @typedef {Object} FxLive
 * @property {number} inPeak     loudest sample into the effect since the last meter
 * @property {number} outPeak    loudest sample out of it
 * @property {number} gr         a compressor's, limiter's or clipper's smallest gain (1 = none)
 * @property {ArrayLike<number>|undefined} bands   Band Squash: lift and cut (dB) per band
 * @property {number} step       where the song is (16th steps)
 * @property {boolean} playing
 * @property {number} bpm
 */

/** The levels the meters show: from this many dB below full scale up to 0. */
const FLOOR_DB = -60;
/** How fast a level shown falls back (dB a second) once the sound gets quieter. */
const FALL_DB = 24;
/** Below this the sound counts as silent (nothing on the picture moves). */
const QUIET = 1e-5;
/** The frequencies with a line and a number on a frequency picture. */
const MARKS = [[100, '100'], [1000, '1k'], [10000, '10k']];
/** Points along a curve. */
const POINTS = 120;

/** Effect types whose picture shows the levels of the sound flowing through. */
const LEVEL_TYPES = new Set(['distortion', 'compressor', 'limiter', 'clipper', 'tape', 'utility', 'crusher', 'pump', 'filter', 'eq', 'reverb', 'delay', 'squash']);
/** Effect types whose picture keeps moving while sound flows (a sweep). */
const SWEEP_TYPES = new Set(['chorus', 'flanger', 'phaser']);

/**
 * dB of a level (FLOOR_DB at silence).
 * @param {number} v
 * @returns {number}
 */
function dbOf(v) {
  return v > 0 ? Math.max(FLOOR_DB, 20 * Math.log10(v)) : FLOOR_DB;
}

/**
 * What is under the pointer on an EQ's picture (item 118b), for input/surfaces/eqBands.js.
 * @typedef {Object} EqBandHit
 * @property {string} scope      the effect's control scope ('slot:' + its id)
 * @property {''|'low'|'mid'|'high'} band   the band whose dot is under the pointer ('' none)
 * @property {{freq: any, gain: any, width: any}|null} defs   that band's param defs
 * @property {number} freq       its frequency, gain and width now
 * @property {number} gain
 * @property {number} width
 * @property {number} x          the pointer, CSS px from the picture's top left
 * @property {number} y
 * @property {number} w          the curve's width and height (CSS px)
 * @property {number} h
 * @property {number} dbSpan     dB from the picture's top to its bottom
 */

/** How near a dot the pointer must be to take it (CSS px). */
const DOT_REACH = 12;

/**
 * @param {{tuning: any, defs: any}} ctx   tuning: data/tuning.json "engine"
 * @returns {{el: HTMLElement, canvas: HTMLCanvasElement, hit: (x: number, y: number) => EqBandHit|null, setType: (type: string) => void, update: (fx: Effect, song: Song) => void, live: (l: FxLive, now: number) => void}}
 */
export function createFxPicture(ctx) {
  const fxNum = (ctx.tuning && ctx.tuning.fx) || {};
  const d2 = fxNum.distortion2 || { driveDb: 40, foldDb: 22, rectifyDb: 18, fuzzExtraDb: 12, biasMax: 0.6, tubeNeg: 0.6, fuzzNeg: 0.45 };
  const crushBits = fxNum.crushBits || [16, 3];
  let type = '';
  /** @type {Effect|null} */
  let fx = null;
  let bpm = 120;
  let paramKey = '';
  /** The levels on show (dB), each falling back at a steady pace. */
  const shown = { inDb: FLOOR_DB, outDb: FLOOR_DB, grDb: 0 };
  /** @type {FxLive|null} */
  let lastLive = null;
  let lastNow = 0;
  let liveKey = '';
  /** A sweep's phase (0..1 of its cycle), moved on while sound flows. */
  let phase = 0;
  /** Item 118b: where the EQ's band dots were last drawn (CSS px), and the curve's size. */
  const eqDots = { low: [0, 0], mid: [0, 0], high: [0, 0], w: 0, h: 0, dbSpan: 40 };

  const sharp = W.createSharpCanvas('fxw-canvas', (c, w, h) => draw(c, w, h));
  sharp.canvas.setAttribute('aria-hidden', 'true');
  const wrap = W.el('div', 'fxw-picture');
  wrap.append(sharp.canvas);

  // ---------------------------------------------------------------- drawing helpers

  /**
   * The ground and a faint grid of nx by ny cells.
   * @param {CanvasRenderingContext2D} c
   * @param {number} x
   * @param {number} y
   * @param {number} w
   * @param {number} h
   * @param {number} nx
   * @param {number} ny
   * @returns {void}
   */
  function grid(c, x, y, w, h, nx, ny) {
    c.lineWidth = W.tokenNumber('--draw-grid-w', 1);
    c.strokeStyle = W.token('--display-grid');
    c.beginPath();
    for (let i = 1; i < nx; i++) { const gx = Math.round(x + (w * i) / nx) + 0.5; c.moveTo(gx, y); c.lineTo(gx, y + h); }
    for (let j = 1; j < ny; j++) { const gy = Math.round(y + (h * j) / ny) + 0.5; c.moveTo(x, gy); c.lineTo(x + w, gy); }
    c.stroke();
  }

  /**
   * A line through points, stroked in the curve colour, optionally filled down to a base line.
   * @param {CanvasRenderingContext2D} c
   * @param {number[]} xs
   * @param {number[]} ys
   * @param {number|null} fillTo
   * @returns {void}
   */
  function curve(c, xs, ys, fillTo) {
    c.beginPath();
    for (let i = 0; i < xs.length; i++) { if (i === 0) c.moveTo(xs[i], ys[i]); else c.lineTo(xs[i], ys[i]); }
    c.lineWidth = W.tokenNumber('--fxw-curve-w', 2);
    c.lineJoin = 'round';
    c.strokeStyle = W.token(fx && fx.on ? '--fx-curve' : '--fx-curve-off');
    c.stroke();
    if (fillTo !== null) {
      c.lineTo(xs[xs.length - 1], fillTo);
      c.lineTo(xs[0], fillTo);
      c.closePath();
      c.fillStyle = W.token('--fx-curve-fill');
      c.fill();
    }
  }

  /**
   * Small words in a corner.
   * @param {CanvasRenderingContext2D} c
   * @param {string} text
   * @param {number} x
   * @param {number} y
   * @param {CanvasTextAlign} [align]
   * @param {string} [color]
   * @returns {void}
   */
  function words(c, text, x, y, align, color) {
    c.font = W.tokenPx('--fxw-font', 11) + 'px ' + W.token('--font-ui');
    c.fillStyle = W.token(color || '--text-3');
    c.textAlign = align || 'left';
    c.textBaseline = 'top';
    c.fillText(text, x, y);
  }

  /**
   * Two upright meters (in, out) at the right edge, 0 dB at the top, FLOOR_DB at the bottom.
   * @param {CanvasRenderingContext2D} c
   * @param {number} x
   * @param {number} y
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function inOut(c, x, y, w, h) {
    const bw = Math.max(4, Math.floor((w - 6) / 2));
    const label = W.tokenPx('--fxw-font', 11) + 4;
    const top = y + label, mh = h - label;
    for (const [k, db, text] of [[0, shown.inDb, 'In'], [1, shown.outDb, 'Out']]) {
      const bx = x + /** @type {number} */ (k) * (bw + 6);
      c.fillStyle = W.token('--display-grid');
      c.fillRect(bx, top, bw, mh);
      const f = (/** @type {number} */ (db) - FLOOR_DB) / -FLOOR_DB;
      if (f > 0) {
        c.fillStyle = W.token(/** @type {number} */ (db) > -1 ? '--meter-high' : '--meter-low');
        c.fillRect(bx, top + mh * (1 - f), bw, mh * f);
      }
      words(c, /** @type {string} */ (text), bx + bw / 2, y, 'center');
    }
  }

  /**
   * A frequency axis's lines and numbers.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function freqGrid(c, w, h) {
    c.lineWidth = W.tokenNumber('--draw-grid-w', 1);
    c.strokeStyle = W.token('--display-grid');
    c.beginPath();
    for (const [hz] of MARKS) { const x = Math.round(eqFreqPos(/** @type {number} */ (hz)) * w) + 0.5; c.moveTo(x, 0); c.lineTo(x, h); }
    c.stroke();
    for (const [hz, text] of MARKS) words(c, String(text), eqFreqPos(/** @type {number} */ (hz)) * w + 3, h - W.tokenPx('--fxw-font', 11) - 3);
  }

  // ---------------------------------------------------------------- the pictures

  /**
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function draw(c, w, h) {
    c.fillStyle = W.token('--display-bg');
    c.fillRect(0, 0, w, h);
    if (!fx) return;
    const p = fx.params;
    const pad = 6;
    const meterW = LEVEL_TYPES.has(type) ? 44 : 0;
    const pw = w - meterW - (meterW ? pad : 0);
    if (type === 'distortion' || type === 'tape' || type === 'clipper') drawShaper(c, pw, h, p);
    else if (type === 'eq' || type === 'filter') drawResponse(c, pw, h, p);
    else if (type === 'delay') drawDelay(c, pw, h, p);
    else if (type === 'reverb') drawReverb(c, pw, h, p);
    else if (type === 'compressor' || type === 'limiter') drawDynamics(c, pw, h, p);
    else if (type === 'pump') drawPump(c, pw, h, p);
    else if (SWEEP_TYPES.has(type)) drawSweep(c, w, h, p);
    else if (type === 'crusher') drawCrusher(c, pw, h, p);
    else if (type === 'squash') drawSquash(c, pw, h, p);
    else if (type === 'utility') drawUtility(c, pw, h, p);
    if (meterW) inOut(c, w - meterW, pad, meterW, h - 2 * pad);
  }

  /**
   * What goes in (across) against what comes out (up): a distortion's curve, tape's, a clipper's.
   * A line marks how loud the sound going in is right now.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @param {Object<string, number>} p
   * @returns {void}
   */
  function drawShaper(c, w, h, p) {
    const s = Math.min(w, h) - 8;
    const x0 = 4, y0 = (h - s) / 2;
    grid(c, x0, y0, s, s, 4, 4);
    const X = (/** @type {number} */ v) => x0 + ((v + 1) / 2) * s;
    const Y = (/** @type {number} */ v) => y0 + s - ((Math.max(-1.1, Math.min(1.1, v)) + 1.1) / 2.2) * s;
    // The straight line: what would come out with no effect.
    c.strokeStyle = W.token('--display-grid-strong');
    c.setLineDash([3, 3]);
    c.beginPath(); c.moveTo(X(-1), Y(-1)); c.lineTo(X(1), Y(1)); c.stroke();
    c.setLineDash([]);
    /** @type {(x: number) => number} */
    let f;
    if (type === 'distortion') f = (x) => distPictureOut(p, x, d2, crushBits);
    else if (type === 'tape') {
      const g = Math.pow(10, ((p.drive || 0) * ((fxNum.tape && fxNum.tape.driveMaxDb) || 18)) / 20);
      f = (x) => Math.tanh(g * x) / Math.tanh(g);
    } else {
      const g = Math.pow(10, (p.gain || 0) / 20);
      const k = 1 - (p.soft || 0) * ((fxNum.clipper && fxNum.clipper.kneeMax) || 0.75);
      const out = Math.pow(10, (p.output || 0) / 20);
      f = (x) => {
        const a = Math.abs(g * x);
        const y = a <= k ? a : k >= 1 ? 1 : k + (1 - k) * Math.tanh((a - k) / (1 - k));
        return Math.sign(x) * Math.min(1, y) * out;
      };
    }
    const xs = [], ys = [];
    for (let i = 0; i <= POINTS; i++) { const x = -1 + (2 * i) / POINTS; xs.push(X(x)); ys.push(Y(f(x))); }
    curve(c, xs, ys, null);
    // Where the sound is right now.
    const at = Math.min(1, Math.pow(10, shown.inDb / 20));
    if (shown.inDb > FLOOR_DB + 0.5) {
      c.fillStyle = W.token('--fx-band-dot');
      for (const sgn of [-1, 1]) {
        c.beginPath();
        c.arc(X(sgn * at), Y(f(sgn * at)), W.tokenNumber('--fx-band-dot-r', 2.5) + 1, 0, Math.PI * 2);
        c.fill();
      }
    }
    words(c, 'in →', x0 + s - 4, y0 + s - W.tokenPx('--fxw-font', 11) - 3, 'right');
    words(c, '↑ out', x0 + 4, y0 + 3);
    // Beside the curve: what it is, in numbers.
    const lx = x0 + s + 14;
    if (lx < w - 40) {
      const line = W.tokenPx('--fxw-font', 11) + 6;
      const lines = shaperWords(p);
      lines.push('in ' + levelWords(shown.inDb) + ' · out ' + levelWords(shown.outDb));
      lines.forEach((t, i) => words(c, t, lx, y0 + 2 + i * line, 'left', i === 0 ? '--text-1' : '--text-3'));
    }
  }

  /**
   * A level in words.
   * @param {number} db
   * @returns {string}
   */
  function levelWords(db) {
    return db <= FLOOR_DB + 0.5 ? '–' : db.toFixed(1) + ' dB';
  }

  /**
   * What a shaping effect is set to, in a few short lines.
   * @param {Object<string, number>} p
   * @returns {string[]}
   */
  function shaperWords(p) {
    if (type === 'distortion') {
      const def = ctx.defs.effects.types.distortion.byId.mode;
      const mode = Math.round(p.mode || 0);
      const name = def && def.choices ? def.choices[mode] || '' : '';
      if (mode === 3) return [name, 'drive ' + Math.round((p.drive || 0) * 100) + '%'];
      const top = mode === 2 ? d2.foldDb : mode === 5 ? d2.rectifyDb : d2.driveDb;
      const db = (p.drive || 0) * top + (mode === 6 ? d2.fuzzExtraDb : 0);
      const out = [name, 'drive +' + db.toFixed(1) + ' dB'];
      if (p.bias) out.push('bias ' + (p.bias > 0 ? '+' : '') + Math.round(p.bias * 100) + '%');
      if (p.gen !== undefined && p.gen < 2) out.push('older sound');
      else out.push(p.auto >= 0.5 ? 'Auto gain on' : 'Auto gain off');
      return out;
    }
    if (type === 'tape') return ['Tape', 'drive ' + Math.round((p.drive || 0) * 100) + '%'];
    return ['Soft clipper', 'input +' + (+p.gain || 0).toFixed(1) + ' dB', 'softness ' + Math.round((p.soft || 0) * 100) + '%'];
  }

  /**
   * An EQ's or filter's response over 20 Hz to 20 kHz.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @param {Object<string, number>} p
   * @returns {void}
   */
  function drawResponse(c, w, h, p) {
    const top = type === 'eq' ? 20 : 24, bottom = type === 'eq' ? -20 : -48;
    const Y = (/** @type {number} */ db) => ((top - Math.max(bottom, Math.min(top, db))) / (top - bottom)) * h;
    freqGrid(c, w, h);
    c.strokeStyle = W.token('--display-grid');
    c.beginPath();
    for (let db = bottom + 12; db < top; db += 12) { const y = Math.round(Y(db)) + 0.5; c.moveTo(0, y); c.lineTo(w, y); }
    c.stroke();
    c.strokeStyle = W.token('--display-grid-strong');
    c.beginPath(); c.moveTo(0, Math.round(Y(0)) + 0.5); c.lineTo(w, Math.round(Y(0)) + 0.5); c.stroke();
    const xs = [], ys = [];
    const shape = type === 'eq' ? eqShape(p) : null;
    const mode = Math.round(p.mode || 0);
    const mix = p.mix >= 0 ? Math.min(1, p.mix) : 1;
    for (let i = 0; i <= POINTS; i++) {
      const pos = i / POINTS;
      const hz = eqPosFreq(pos);
      let db;
      if (shape) db = eqCurveDb(shape, hz);
      else {
        // The filter's mix blends its sound with the dry one (shown as levels added).
        const g = Math.pow(10, filterPictureDb(mode, p.cutoff, p.res, hz) / 20);
        db = 20 * Math.log10(Math.max(1e-6, 1 - mix + mix * g));
      }
      xs.push(pos * w); ys.push(Y(db));
    }
    curve(c, xs, ys, Y(0));
    // A dot on each EQ band, a line at the filter's cutoff.
    c.fillStyle = W.token(fx && fx.on ? '--fx-band-dot' : '--text-3');
    if (shape) {
      eqDots.w = w; eqDots.h = h; eqDots.dbSpan = top - bottom;
      for (const [band, hz] of /** @type {[string, number][]} */ ([['low', p.lowFreq], ['mid', p.midFreq], ['high', p.highFreq]])) {
        const dx = eqFreqPos(hz) * w, dy = Y(eqCurveDb(shape, hz));
        /** @type {any} */ (eqDots)[band] = [dx, dy];
        c.beginPath();
        c.arc(dx, dy, W.tokenNumber('--fx-band-dot-r', 2.5) + 1, 0, Math.PI * 2);
        c.fill();
      }
    } else {
      const x = eqFreqPos(Math.max(20, Math.min(20000, p.cutoff))) * w;
      c.fillRect(Math.round(x), 0, 1, h);
    }
    words(c, '+' + top + ' dB', 4, 3);
  }

  /**
   * A delay's echoes on a time line: each echo a bar as loud as it is; with ping-pong they take
   * turns above (left) and below (right) the middle.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @param {Object<string, number>} p
   * @returns {void}
   */
  function drawDelay(c, w, h, p) {
    const list = fxNum.delaySyncBeats || [];
    const beats = list[Math.max(0, Math.min(list.length - 1, Math.round(p.beats || 0)))] || 0.5;
    const ms = p.sync >= 0.5 ? (beats * 60000) / Math.max(1, bpm) : p.time;
    const fb = Math.max(0, Math.min(1, p.feedback || 0)) * (fxNum.delayMaxFeedback || 0.97);
    const echoes = 8;
    const span = ms * (echoes + 0.5);
    grid(c, 0, 0, w, h, echoes, 2);
    const mid = h / 2;
    const ping = p.pingpong >= 0.5;
    const bw = Math.max(2, Math.min(10, (w / (echoes + 1)) * 0.25));
    // The sound itself, dim, at the start.
    c.fillStyle = W.token('--display-grid-strong');
    c.fillRect(2, mid - (h / 2 - 4), bw, h - 8);
    const wet = Math.min(1, 2 * Math.max(0, p.mix || 0));
    let a = 1;
    c.fillStyle = W.token(fx && fx.on ? '--fx-curve' : '--fx-curve-off');
    for (let k = 1; k <= echoes; k++) {
      const x = (k * ms / span) * w;
      const bh = (h / 2 - 4) * a * Math.max(0.05, wet);
      // Higher echoes lose their top (damping): drawn a little thinner.
      const tw = Math.max(1.5, bw * (1 - 0.06 * k));
      if (!ping) c.fillRect(x, mid - bh, tw, 2 * bh);
      else if (k % 2 === 1) c.fillRect(x, mid - bh, tw, bh);
      else c.fillRect(x, mid, tw, bh);
      a *= fb;
    }
    c.strokeStyle = W.token('--display-grid-strong');
    c.beginPath(); c.moveTo(0, Math.round(mid) + 0.5); c.lineTo(w, Math.round(mid) + 0.5); c.stroke();
    const text = (p.sync >= 0.5 ? beatsName(p) + ' · ' : '') + Math.round(ms) + ' ms' + (ping ? ' · ping-pong (left above, right below)' : '');
    words(c, text, 4, 3);
  }

  /**
   * The delay's tempo length in words ("1/8 dot").
   * @param {Object<string, number>} p
   * @returns {string}
   */
  function beatsName(p) {
    const def = ctx.defs.effects.types.delay && ctx.defs.effects.types.delay.byId.beats;
    const ch = def && def.choices ? def.choices : [];
    return ch[Math.max(0, Math.min(ch.length - 1, Math.round(p.beats || 0)))] || '';
  }

  /**
   * A reverb's decay: the pre-delay, then the tail falling 60 dB over its decay time.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @param {Object<string, number>} p
   * @returns {void}
   */
  function drawReverb(c, w, h, p) {
    const decay = Math.max(0.05, p.decay || 1);
    const pre = Math.max(0, p.predelay || 0) / 1000;
    const span = pre + decay * 1.15;
    grid(c, 0, 0, w, h, 6, 4);
    const X = (/** @type {number} */ t) => (t / span) * w;
    const Y = (/** @type {number} */ db) => (Math.max(-60, Math.min(0, db)) / -60) * (h - 8) + 4;
    // The early part builds up over a time that grows with Size.
    const build = 0.01 + 0.06 * (p.size || 0);
    const xs = [X(0), X(pre)], ys = [Y(-60), Y(-60)];
    for (let i = 0; i <= POINTS; i++) {
      const t = pre + (i / POINTS) * (span - pre);
      const since = t - pre;
      const rise = since < build ? -60 + 60 * (since / build) : 0;
      xs.push(X(t)); ys.push(Y(Math.min(rise, -60 * (since / decay))));
    }
    curve(c, xs, ys, h);
    words(c, decay.toFixed(decay < 10 ? 1 : 0) + ' s to fade 60 dB · pre-delay ' + Math.round(pre * 1000) + ' ms', 4, 3);
  }

  /**
   * A compressor's or limiter's curve, level in against level out (dB), with a dot where the
   * sound is right now.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @param {Object<string, number>} p
   * @returns {void}
   */
  function drawDynamics(c, w, h, p) {
    const s = Math.min(w, h);
    const x0 = (w - s) / 2, y0 = (h - s) / 2;
    const lo = -60;
    grid(c, x0, y0, s, s, 5, 5);
    const X = (/** @type {number} */ db) => x0 + ((db - lo) / -lo) * s;
    const Y = (/** @type {number} */ db) => y0 + s - ((Math.max(lo, Math.min(0, db)) - lo) / -lo) * s;
    c.strokeStyle = W.token('--display-grid-strong');
    c.setLineDash([3, 3]);
    c.beginPath(); c.moveTo(X(lo), Y(lo)); c.lineTo(X(0), Y(0)); c.stroke();
    c.setLineDash([]);
    /** @type {(db: number) => number} */
    const f = type === 'compressor'
      ? (db) => compOutDb(db, p.threshold, p.ratio, p.knee) + (p.makeup || 0)
      : (db) => Math.min(db + (p.gain || 0), p.ceiling);
    const xs = [], ys = [];
    for (let i = 0; i <= POINTS; i++) { const db = lo + (-lo * i) / POINTS; xs.push(X(db)); ys.push(Y(f(db))); }
    curve(c, xs, ys, null);
    const thr = type === 'compressor' ? p.threshold : p.ceiling - (p.gain || 0);
    c.fillStyle = W.token('--text-3');
    c.fillRect(Math.round(X(thr)), y0, 1, s);
    if (shown.inDb > FLOOR_DB + 0.5) {
      c.fillStyle = W.token('--fx-band-dot');
      c.beginPath();
      c.arc(X(shown.inDb), Y(f(shown.inDb)), W.tokenNumber('--fx-band-dot-r', 2.5) + 1.5, 0, Math.PI * 2);
      c.fill();
    }
    words(c, type === 'compressor' ? 'threshold ' + Math.round(p.threshold) + ' dB · ' + (+p.ratio).toFixed(1) + ':1' : 'ceiling ' + (+p.ceiling).toFixed(1) + ' dB', x0 + 4, y0 + 3);
  }

  /**
   * The pump's duck over one cycle of its rate, the beat running over it while the song plays. A
   * pump that follows another track shows how far it ducks right now instead.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @param {Object<string, number>} p
   * @returns {void}
   */
  function drawPump(c, w, h, p) {
    grid(c, 0, 0, w, h, 4, 4);
    const depth = Math.max(0, Math.min(1, p.depth || 0));
    const Y = (/** @type {number} */ g) => 4 + (1 - g) * (h - 8);
    if (fx && fx.link) {
      const duck = Math.max(0, shown.inDb - shown.outDb);
      const g = Math.pow(10, -duck / 20);
      c.fillStyle = W.token(fx.on ? '--fx-curve' : '--fx-curve-off');
      c.fillRect(0, Y(1), w, Y(g) - Y(1));
      words(c, 'follows mixer track ' + fx.link + ' · ducking ' + duck.toFixed(1) + ' dB now', 4, h - W.tokenPx('--fxw-font', 11) - 4);
      return;
    }
    const beatsList = fxNum.pumpBeats || [0.25, 0.5, 1, 2, 4];
    const beats = beatsList[Math.max(0, Math.min(beatsList.length - 1, Math.round(p.rate || 0)))];
    const cycleMs = (beats * 60000) / Math.max(1, bpm);
    const rel = Math.max(1, p.release || 1);
    const xs = [], ys = [];
    for (let i = 0; i <= POINTS; i++) {
      const t = i / POINTS;
      const r = Math.min(1, (t * cycleMs) / rel);
      xs.push(t * w); ys.push(Y(1 - depth * (1 - pumpPictureCurve(r, p.shape || 0))));
    }
    curve(c, xs, ys, h);
    if (lastLive && lastLive.playing) {
      const cycleSteps = beats * 4;
      const ph = ((lastLive.step % cycleSteps) + cycleSteps) % cycleSteps / cycleSteps;
      c.fillStyle = W.token('--text-1');
      c.fillRect(Math.round(ph * w), 0, 2, h);
    }
    words(c, 'one cycle · ' + Math.round(cycleMs) + ' ms', 4, 3);
  }

  /**
   * A chorus's, flanger's or phaser's sweep: its LFO over two cycles, a line where it is now.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @param {Object<string, number>} p
   * @returns {void}
   */
  function drawSweep(c, w, h, p) {
    grid(c, 0, 0, w, h, 8, 4);
    const depth = Math.max(0, Math.min(1, p.depth || 0));
    const spread = Math.max(0, Math.min(1, p.spread || 0));
    const mid = h / 2;
    const amp = (h / 2 - 6) * Math.max(0.04, depth);
    for (const [side, off, color] of [[0, 0, '--fx-curve'], [1, spread * 0.25, '--text-3']]) {
      const xs = [], ys = [];
      for (let i = 0; i <= POINTS; i++) {
        const t = i / POINTS;
        xs.push(t * w);
        ys.push(mid - amp * Math.sin(2 * Math.PI * (2 * t + /** @type {number} */ (off))));
      }
      c.beginPath();
      for (let i = 0; i < xs.length; i++) { if (i === 0) c.moveTo(xs[i], ys[i]); else c.lineTo(xs[i], ys[i]); }
      c.lineWidth = side === 0 ? W.tokenNumber('--fxw-curve-w', 2) : 1;
      c.strokeStyle = W.token(fx && fx.on ? /** @type {string} */ (color) : '--fx-curve-off');
      c.stroke();
    }
    // The sweep's place right now (it runs on while sound flows).
    const x = (phase / 2) * w;
    c.fillStyle = W.token('--text-1');
    c.fillRect(Math.round(x), 0, 2, h);
    const stages = type === 'phaser' ? ' · ' + ((fxNum.phaser && fxNum.phaser.stages) || [2, 4, 6, 8, 12])[Math.round(p.stages || 0)] + ' stages' : '';
    words(c, (+p.rate).toFixed(2) + ' Hz · left (bright) and right (dim)' + stages, 4, 3);
  }

  /**
   * A bit crusher: a smooth wave and what is left of it (its steps and its held samples).
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @param {Object<string, number>} p
   * @returns {void}
   */
  function drawCrusher(c, w, h, p) {
    grid(c, 0, 0, w, h, 8, 4);
    const mid = h / 2, amp = h / 2 - 6;
    const steps = Math.pow(2, Math.max(1, Math.min(16, Math.round(p.bits || 8))) - 1);
    // One cycle of a 220 Hz wave, held at the crusher's rate.
    const sr = 48000, hz = 220;
    const hold = Math.max(1, sr / Math.max(100, p.rate || sr));
    const n = Math.round(sr / hz);
    c.strokeStyle = W.token('--display-grid-strong');
    c.beginPath();
    for (let i = 0; i <= POINTS; i++) { const x = (i / POINTS) * w; const y = mid - amp * Math.sin((2 * Math.PI * i) / POINTS); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); }
    c.stroke();
    const xs = [], ys = [];
    let held = 0, next = 0;
    for (let i = 0; i <= n; i++) {
      if (i >= next) { held = Math.round(Math.sin((2 * Math.PI * i) / n) * steps) / steps; next += hold; }
      const x = (i / n) * w;
      if (xs.length) { xs.push(x); ys.push(ys[ys.length - 1]); }
      xs.push(x); ys.push(mid - amp * held);
    }
    curve(c, xs, ys, null);
    words(c, Math.round(p.bits) + ' bits · ' + (p.rate >= 1000 ? (p.rate / 1000).toFixed(1) + ' kHz' : Math.round(p.rate) + ' Hz'), 4, 3);
  }

  /**
   * Band Squash: its three bands across the frequencies, each with how much it lifts (up) and cuts
   * (down) right now.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @param {Object<string, number>} p
   * @returns {void}
   */
  function drawSquash(c, w, h, p) {
    freqGrid(c, w, h);
    const edges = [0, eqFreqPos(p.lowCross), eqFreqPos(p.highCross), 1];
    const mid = h / 2;
    const range = 24;
    const b = lastLive && lastLive.bands ? lastLive.bands : null;
    for (let k = 0; k < 3; k++) {
      const x0 = edges[k] * w, x1 = edges[k + 1] * w;
      c.fillStyle = W.token('--display-grid');
      c.fillRect(x0 + 1, 4, x1 - x0 - 2, h - 8);
      const lift = b ? Math.max(0, b[2 * k]) : 0;
      const cut = b ? Math.max(0, b[2 * k + 1]) : 0;
      c.fillStyle = W.token('--fx-lift');
      c.fillRect(x0 + 4, mid - (lift / range) * (mid - 6), x1 - x0 - 8, (lift / range) * (mid - 6));
      c.fillStyle = W.token('--fx-cut');
      c.fillRect(x0 + 4, mid, x1 - x0 - 8, (cut / range) * (mid - 6));
      words(c, ['Low', 'Mid', 'High'][k], (x0 + x1) / 2, 6, 'center', '--text-2');
    }
    c.fillStyle = W.token('--fx-curve');
    for (const e of [edges[1], edges[2]]) c.fillRect(Math.round(e * w) - 1, 0, 2, h);
    c.strokeStyle = W.token('--display-grid-strong');
    c.beginPath(); c.moveTo(0, Math.round(mid) + 0.5); c.lineTo(w, Math.round(mid) + 0.5); c.stroke();
  }

  /**
   * Utility: where the sound sits left to right, and how wide it is.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @param {Object<string, number>} p
   * @returns {void}
   */
  function drawUtility(c, w, h, p) {
    grid(c, 0, 0, w, h, 4, 2);
    const mid = w / 2;
    const width = p.mono >= 0.5 ? 0 : Math.max(0, Math.min(2, p.width));
    const pan = Math.max(-1, Math.min(1, p.pan || 0));
    const half = (w / 2 - 8) * width / 2;
    const centre = mid + pan * (w / 2 - 8) * (1 - width / 4);
    const g = Math.pow(10, (p.gain || 0) / 20);
    const bh = Math.min(h - 12, (h - 12) * Math.min(1, g));
    c.fillStyle = W.token('--fx-curve-fill');
    c.fillRect(centre - half, (h - bh) / 2, Math.max(2, 2 * half), bh);
    c.fillStyle = W.token(fx && fx.on ? '--fx-curve' : '--fx-curve-off');
    c.fillRect(Math.round(centre) - 1, (h - bh) / 2, 2, bh);
    words(c, 'L', 4, h / 2 - 6);
    words(c, 'R', w - 4, h / 2 - 6, 'right');
    const swap = p.swap >= 0.5 ? ' · swapped' : '';
    words(c, (p.mono >= 0.5 ? 'mono' : 'width ' + Math.round(width * 100) + '%') + swap, 4, 3);
  }

  /** @type {Object<string, any>} the EQ's param defs by id */
  const eqDefs = {};
  const eqType = ctx.defs && ctx.defs.effects && ctx.defs.effects.types.eq;
  if (eqType) for (const d of eqType.params) eqDefs[d.id] = d;

  return {
    el: wrap,
    canvas: sharp.canvas,
    /**
     * Item 118b: the EQ band dot under (x, y), CSS px from the canvas's top left (null when the
     * picture is not an EQ's).
     * @param {number} x
     * @param {number} y
     * @returns {EqBandHit|null}
     */
    hit(x, y) {
      if (type !== 'eq' || !fx || !eqDots.w) return null;
      // The window may be drawn scaled (panels scale as one): back to the canvas's own pixels.
      const r = sharp.canvas.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) { x *= sharp.canvas.clientWidth / r.width; y *= sharp.canvas.clientHeight / r.height; }
      /** @type {''|'low'|'mid'|'high'} */
      let band = '';
      let best = DOT_REACH * DOT_REACH;
      for (const b of /** @type {('low'|'mid'|'high')[]} */ (['low', 'mid', 'high'])) {
        const d = eqDots[b];
        const dd = (d[0] - x) * (d[0] - x) + (d[1] - y) * (d[1] - y);
        if (dd <= best) { best = dd; band = b; }
      }
      const p = fx.params;
      const ids = band ? { freq: band + 'Freq', gain: band + 'Gain', width: band + 'Width' } : null;
      return {
        scope: 'slot:' + fx.id, band,
        defs: ids ? { freq: eqDefs[ids.freq], gain: eqDefs[ids.gain], width: eqDefs[ids.width] } : null,
        freq: ids ? p[ids.freq] : 0, gain: ids ? p[ids.gain] : 0, width: ids ? (p[ids.width] > 0 ? p[ids.width] : 1) : 1,
        x, y, w: eqDots.w, h: eqDots.h, dbSpan: eqDots.dbSpan,
      };
    },
    /** @param {string} t */
    setType(t) {
      type = t;
      paramKey = '';
      wrap.dataset.type = t;
      wrap.dataset.hint = HINTS[t] || '';
    },
    update(f, song) {
      fx = f;
      bpm = song.bpm;
      const k = (f.on ? 1 : 0) + '|' + (f.link || '') + '|' + bpm + '|' + Object.keys(f.params).map((id) => f.params[id]).join('|');
      if (k === paramKey) return;
      paramKey = k;
      sharp.redraw();
    },
    live(l, now) {
      const dt = lastNow ? Math.min(0.2, (now - lastNow) / 1000) : 0;
      lastNow = now;
      lastLive = l;
      const fall = FALL_DB * dt;
      const inDb = dbOf(l.inPeak), outDb = dbOf(l.outPeak);
      shown.inDb = inDb >= shown.inDb ? inDb : Math.max(inDb, shown.inDb - fall);
      shown.outDb = outDb >= shown.outDb ? outDb : Math.max(outDb, shown.outDb - fall);
      shown.grDb = reductionDb(l.gr);
      const flowing = l.inPeak > QUIET || l.outPeak > QUIET;
      if (SWEEP_TYPES.has(type) && flowing && fx) phase = (phase + dt * Math.max(0, fx.params.rate || 0)) % 2;
      // Drawn again only when something it shows moved.
      const k = shown.inDb.toFixed(1) + '|' + shown.outDb.toFixed(1)
        + (type === 'pump' && l.playing ? '|' + l.step.toFixed(2) : '')
        + (SWEEP_TYPES.has(type) && flowing ? '|' + phase.toFixed(3) : '')
        + (type === 'squash' && l.bands ? '|' + Array.from(l.bands).map((v) => v.toFixed(1)).join(',') : '');
      if (k === liveKey) return;
      liveKey = k;
      sharp.redraw();
    },
  };
}

/** What each picture shows, for the hint bar. */
const HINTS = {
  distortion: 'The distortion’s curve: what goes in (across) against what comes out (up); the dashed line is no change. The dots show how loud the sound is right now; the bars at the right are the level in and out.',
  tape: 'The tape’s curve: what goes in (across) against what comes out (up); the bars at the right are the level in and out.',
  clipper: 'The clipper’s curve: what goes in (across) against what comes out (up); flat at the top is where it clips.',
  eq: 'What this EQ does from 20 Hz to 20 kHz (lines at 100 Hz, 1 kHz and 10 kHz; top and bottom are ±20 dB). The dots are the three bands: drag one left or right for its frequency, up or down for its gain (Shift: fine); the wheel over it changes its width; double-click puts it back to 0 dB.',
  filter: 'The shape of the filter from 20 Hz to 20 kHz (a picture of its shape; the line is the cutoff).',
  delay: 'The echoes on a time line: each bar an echo, as loud as it is.',
  reverb: 'How the reverb fades: the pre-delay, then the tail falling 60 dB over its decay time.',
  compressor: 'The compressor’s curve: level in (across) against level out (up), from -60 dB to 0. The dot is where the sound is now.',
  limiter: 'The limiter’s curve: level in (across) against level out (up). Nothing goes above the ceiling.',
  pump: 'The pump over one cycle of its rate: the dip on the beat and how it comes back up. The line runs with the song.',
  chorus: 'The chorus’s sweep over two cycles, left and right; the line is where it is now.',
  flanger: 'The flanger’s sweep over two cycles, left and right; the line is where it is now.',
  phaser: 'The phaser’s sweep over two cycles, left and right; the line is where it is now.',
  crusher: 'A smooth wave (grey) and what the bit crusher leaves of it: its steps and its held samples.',
  squash: 'The three bands and how much each lifts (up) and turns down (down) right now; the lines are the splits.',
  utility: 'Where the sound sits from left to right, and how wide it is.',
};
