// The Sequencer pane: one row per track for the current pattern number. A track opens into step
// rows: a drum track one per pad, a synth track one per pitch it uses (plus rows added by hand).
// Folded, a track shows a small picture of its notes, and a press on it opens the piano roll.
//
// How it is laid out (one scrolling area, so everything lines up without any scroll listener):
//
//   corner (stays put)      | ruler: bar numbers and beat ticks (stays at the top, scrolls sideways)
//   names column (stays put | the grid: one canvas, the 'sequencer' surface
//   at the left)            |   (input/surfaces/sequencer.js gives presses their meaning)
//   lane head (stays put)   | the lane: per-step values of the picked row (stays at the bottom)
//
// The scrolled content (.seq-inner) is as wide as the whole grid. That is what keeps the names
// column in place: a part that "stays put" can never leave the box it sits in, so a box only as
// wide as the pane dragged the names away once the grid was scrolled further than that.
//
// Time is in ticks (24 to a 16th step) everywhere here. The grid (uiState.seqGrid ticks per shown
// step: 1/16, 1/32, triplets) only decides how wide a tick is drawn and where a press lands; every
// note is drawn where it really starts, so a note that is not on the shown grid is still seen,
// later in its cell and narrower.
//
// What a step shows: its velocity as a fill from the bottom, a chance under 100% as stripes, a
// repeat as cuts into 2, 3 or 4, a small shift by starting later in its cell. A row with a loop
// length of its own has an end marker; past it, faint copies of its steps show what will play.
//
// The names column (colour, name, mute, solo, fold, row tools) is DOM; the steps are one canvas.
// The play marker and the box round the step under the pointer are thin layers over the canvas,
// moved without repainting the steps. Every colour and size comes from the theme (--seq-* in
// data/themes/default.json).

import * as W from './widgets/index.js';
import {
  patternAt, lengthAt, drawNotesPicture, notesByPitch, rowExtent, pickedRow, synthRows, noteName,
  addRowPitch, BEAT_TICKS, BAR_TICKS,
} from './patterns.js';
import { TICKS_PER_STEP, DRUM_BASE_PITCH, hasRowLength, padLabel } from '../song/song.js';
import { PATTERN_LENGTHS, SEQ_GRIDS, euclidSpan } from '../uiState.js';
import { evenSpread } from '../input/paramMath.js';
import { createPresenceLayer } from './presence.js';
import { createSeqLane, LANES } from './seqLane.js';
import { createSeqMenu } from './seqMenu.js';
import {
  ACTION_PATTERN_STEP, ACTION_TRACK_SELECT, ACTION_SEQ_FOLD, ACTION_PAD_PLAY, ACTION_SEQ_MENU,
  ACTION_SEQ_LANE_TOGGLE, ACTION_SEQ_ROW_PLAY, ACTION_SEQ_ROW_ADD,
} from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Pattern} Pattern */
/** @typedef {import('../song/song.js').Note} Note */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** Room at the right end of the grid for the end markers of rows that loop with the pattern (px). */
const END_PAD = 10;
/** How near the pointer must be to a row's end marker to take hold of it (px). */
const END_GRAB = 5;
/** The narrowest a hit is drawn, however late it starts in its cell (px). */
const MIN_HIT = 5;
/** Every note name, for the pitch stepper of a synth track's "add row" line. */
const PITCH_NAMES = Array.from({ length: 128 }, (_, p) => noteName(p));

/**
 * @typedef {Object} Row
 * @property {string} trackId
 * @property {'track'|'row'|'add'} kind   a track's own line, a step row, a synth track's "add a row" line
 * @property {number} pitch               the step row's pitch (drums: 36 + pad index), else -1
 * @property {number} y
 * @property {number} h
 */

/**
 * What the grid needs to know about a step row, worked out once per update.
 * @typedef {Object} RowInfo
 * @property {Note[]} notes      the row's notes, in time order
 * @property {number} limit      ticks of the row that are its own
 * @property {boolean} looped    it has a loop length shorter than what is shown (ghost steps follow)
 * @property {number} stored     its stored loop length in 16th steps, 0 when it has none
 * @property {number} hidden     notes at or past its end (kept, not shown as real steps, not played)
 */

/**
 * What the grid needs to know about a track at the current pattern number.
 * @typedef {Object} TrackInfo
 * @property {Pattern|null} pattern
 * @property {number} own                  ticks of the pattern's own length (what is shown when it has none)
 * @property {Map<number, Note[]>} byPitch
 * @property {Map<number, RowInfo>} rows   by pitch, for the pitches that have notes or a row
 * @property {number} hidden               notes kept past the end, over all its rows
 * @property {boolean} quiet               muted, or another track is soloed
 * @property {boolean} open                opened into step rows
 */

/**
 * @param {string} cls
 * @param {string} text
 * @param {string} action
 * @param {string} [title]
 * @returns {HTMLButtonElement}
 */
function button(cls, text, action, title) {
  const b = /** @type {HTMLButtonElement} */ (W.el('button', cls, text));
  b.type = 'button';
  b.dataset.action = action;
  if (title) { b.title = title; b.setAttribute('aria-label', title); }
  return b;
}

/**
 * A box with round corners as the current path (a plain box where the browser has no roundRect).
 * @param {CanvasRenderingContext2D} c
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {number|number[]} r
 * @returns {void}
 */
function box(c, x, y, w, h, r) {
  c.beginPath();
  if (typeof c.roundRect === 'function') c.roundRect(x, y, w, h, r);
  else c.rect(x, y, w, h);
}

/**
 * @param {{defs: Defs}} ctx
 */
export function createSequencerPane(ctx) {
  const pads = ctx.defs.drums.pads;

  // ---- head tools: pattern number, length, grid, swing, the hidden-notes hint, the lane switch ----
  const prev = button('choice-step', '‹', ACTION_PATTERN_STEP, 'Previous pattern number');
  prev.dataset.dir = '-1';
  const next = button('choice-step', '›', ACTION_PATTERN_STEP, 'Next pattern number');
  next.dataset.dir = '1';
  const label = W.el('span', 'choice-name pattern-name');
  const picker = W.el('div', 'choice-box pattern-picker');
  picker.append(prev, label, next);
  const lengths = W.createTabs({ group: 'patLen', tabs: PATTERN_LENGTHS, look: 'segment' });
  const lenCaption = W.el('span', 'bar-caption', 'Bars');
  const gridCaption = W.el('span', 'bar-caption', 'Grid');
  const gridBox = W.createChoice({
    def: { id: 'grid', name: 'Grid', kind: 'choice', min: 0, max: SEQ_GRIDS.length - 1, choices: SEQ_GRIDS.map((g) => g.label) },
    scope: 'seq', list: false, width: '3.9rem',
  });
  gridBox.el.classList.add('seq-grid-box');
  gridBox.el.title = 'How fine the steps are shown and painted: 16ths, 32nds or triplets (T). The notes stay where they are; a note between the shown steps is drawn later in its cell.';
  const swingCaption = W.el('span', 'bar-caption', 'Swing');
  const swing = W.createFader({
    def: { id: 'swing', name: 'Swing', kind: 'number', min: 0, max: 1, default: 0, curve: 'lin', unit: '%' },
    scope: 'song', orient: 'h', label: 'Swing',
  });
  swing.el.classList.add('seq-swing');
  swing.el.title = 'Swing for the whole song: how late every second 16th plays. Each track takes a share of it (right click a track’s name).';
  const hiddenHint = W.el('span', 'seq-hidden-hint');
  hiddenHint.title = 'These notes sit after the end of the pattern (or of their row). They are kept in the song, but not shown and not played. Choose a longer pattern (Bars) or row to get them back.';
  const spacer = W.el('span', 'seq-tools-space');
  const laneBtn = button('pill-btn seq-lane-btn', 'Lane', ACTION_SEQ_LANE_TOGGLE, 'Show or hide the lane under the steps (velocity, chance, repeat, shift)');
  const tools = [picker, lenCaption, lengths.el, gridCaption, gridBox.el, swingCaption, swing.el, hiddenHint, spacer, laneBtn];

  // ---- body ----
  const body = W.el('div', 'seq');
  // No browser menu anywhere in the sequencer: right click rubs out or opens the tools.
  body.dataset.noMenu = '1';
  const scroll = W.el('div', 'seq-scroll');
  const inner = W.el('div', 'seq-inner');
  const corner = W.el('div', 'seq-corner');
  const where = W.el('span', 'seq-where');
  where.title = 'Bar . beat . step under the pointer';
  corner.append(where);
  const rulerWrap = W.el('div', 'seq-rulerwrap');
  const names = W.el('div', 'seq-names');
  const gridWrap = W.el('div', 'seq-gridwrap');
  /** @type {Row[]} */
  let rows = [];
  /** 16th steps the pattern number shows, and the same in ticks. */
  let steps = 16;
  let total = 16 * TICKS_PER_STEP;
  /** Ticks per shown step, px per shown step, px per tick. */
  let grid = TICKS_PER_STEP;
  let cellW = 20;
  let ppt = 20 / TICKS_PER_STEP;
  let namesW = 0;
  /** @type {Song|null} */
  let shownSong = null;
  /** @type {UiState|null} */
  let shownUi = null;
  /** @type {Map<string, TrackInfo>} */
  let info = new Map();

  const ruler = W.createSharpCanvas('seq-ruler', (c, w, h) => drawRuler(c, w, h));
  const rulerMarker = W.el('div', 'play-marker seq-marker seq-marker-ruler');
  rulerMarker.hidden = true;
  rulerWrap.append(ruler.canvas, rulerMarker);

  const sharp = W.createSharpCanvas('seq-canvas', (c, w, h) => draw(c, w, h));
  const hoverBox = W.el('div', 'seq-hover');
  hoverBox.hidden = true;
  const marker = W.el('div', 'play-marker seq-marker');
  marker.hidden = true;
  const others = createPresenceLayer();
  gridWrap.append(sharp.canvas, hoverBox, marker, others.el);

  const lane = createSeqLane();
  const menu = createSeqMenu();
  // Three bands, each a row of "stays put at the left" + "scrolls sideways": the top band also
  // stays at the top and the bottom band at the bottom of the scrolling area.
  const top = W.el('div', 'seq-band seq-band-top');
  top.append(corner, rulerWrap);
  const mid = W.el('div', 'seq-band seq-band-mid');
  mid.append(names, gridWrap);
  const bottom = W.el('div', 'seq-band seq-band-bottom');
  bottom.append(lane.head, lane.wrap);
  inner.append(top, mid, bottom);
  scroll.append(inner);
  const empty = W.el('p', 'empty-note seq-empty', 'No tracks yet. Add a synth or a drum track on the left.');
  body.append(scroll, empty, menu.el);

  /**
   * @param {Track} t
   * @param {number} pitch
   * @returns {string} what the row is called
   */
  function rowName(t, pitch) {
    if (t.kind !== 'drums') return noteName(pitch);
    const pad = pitch - DRUM_BASE_PITCH;
    // The name the player gave the pad, else the drum it plays (a pad can play any of the drums).
    return pads[pad] ? padLabel(t, ctx.defs, pad) : 'Pad ' + (pad + 1);
  }

  /**
   * A row's info (made on first asking, for rows that have no notes yet).
   * @param {TrackInfo} ti
   * @param {number} pitch
   * @returns {RowInfo}
   */
  function rowInfo(ti, pitch) {
    let ri = ti.rows.get(pitch);
    if (!ri) {
      const notes = ti.byPitch.get(pitch) || [];
      const ext = rowExtent(ti.pattern, pitch, steps);
      let hidden = 0;
      for (const n of notes) if (n.start >= ext.ticks) hidden++;
      ri = { notes, limit: ext.ticks, looped: ext.looped, stored: ti.pattern && hasRowLength(ti.pattern, pitch) ? ti.pattern.rowSteps[pitch] : 0, hidden };
      ti.rows.set(pitch, ri);
    }
    return ri;
  }

  // ---------------------------------------------------------------- drawing

  /**
   * The ruler: a number at every bar, a tick and a small number at every beat, a short tick at
   * every shown step.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function drawRuler(c, w, h) {
    c.fillStyle = W.token('--seq-ruler-bg');
    c.fillRect(0, 0, w, h);
    const font = W.token('--font-ui');
    const size = W.tokenPx('--seq-ruler-font', 11);
    c.textBaseline = 'middle';
    c.fillStyle = W.token('--seq-ruler-tick');
    for (let t = 0; t < total; t += grid) if (t % BEAT_TICKS !== 0) c.fillRect(Math.round(t * ppt), h - 3, 1, 3);
    const beatW = BEAT_TICKS * ppt;
    for (let t = 0; t < total; t += BEAT_TICKS) {
      if (t % BAR_TICKS === 0) continue;
      const x = Math.round(t * ppt);
      c.fillStyle = W.token('--seq-ruler-tick');
      c.fillRect(x, Math.round(h * 0.45), 1, h);
      if (beatW >= size * 2.4) {
        c.fillStyle = W.token('--seq-ruler-text-dim');
        c.font = '500 ' + Math.round(size * 0.9) + 'px ' + font;
        c.fillText(String((t % BAR_TICKS) / BEAT_TICKS + 1), x + 4, h / 2 + 1);
      }
    }
    const barW = W.tokenPx('--seq-bar-line-w', 2);
    for (let t = 0; t < total; t += BAR_TICKS) {
      const x = Math.round(t * ppt);
      c.fillStyle = W.token('--seq-bar-line');
      if (t > 0) c.fillRect(x - Math.floor(barW / 2), 0, barW, h);
      c.fillStyle = W.token('--seq-ruler-text');
      c.font = '700 ' + Math.round(size) + 'px ' + font;
      c.fillText(String(t / BAR_TICKS + 1), x + 4, h / 2 + 1);
    }
    c.fillStyle = W.token('--line-1');
    c.fillRect(0, h - 1, w, 1);
  }

  /**
   * The grid.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function draw(c, w, h) {
    const song = shownSong;
    const ui = shownUi;
    if (!song || !ui) return;
    // The look, read once per draw.
    const look = {
      beatA: W.token('--seq-beat-a'), beatB: W.token('--seq-beat-b'),
      offA: W.token('--seq-step-off'), offB: W.token('--seq-step-off-alt'), outside: W.token('--seq-step-outside'),
      gap: W.tokenPx('--seq-step-gap', 2), radius: W.tokenPx('--seq-step-radius', 2),
      onBase: W.tokenNumber('--seq-step-on-base', 0.42), quiet: W.tokenNumber('--seq-quiet-alpha', 0.4),
      ghost: W.tokenNumber('--seq-ghost-alpha', 0.3), cut: W.token('--seq-step-cut'),
      stripe: W.tokenPx('--seq-chance-stripe', 4),
    };
    const gridW = total * ppt;
    const cells = Math.ceil(total / grid);
    const picked = pickedRow(song, ui);
    const hv = ui.seqHover;
    // The even spread being set in the row menu, shown on its row before it is applied.
    const m = ui.seqMenu && ui.seqMenu.pitch >= 0 && ui.seqMenu.page === 'euclid' ? ui.seqMenu : null;

    for (const r of rows) {
      const t = song.tracks[r.trackId];
      const ti = info.get(r.trackId);
      if (!t || !ti) continue;
      const color = W.token('--track-' + t.color);
      if (r.kind !== 'row') {
        c.fillStyle = W.token('--seq-track-row');
        c.fillRect(0, r.y, w, r.h);
        if (r.kind === 'add') continue;
        c.fillStyle = W.token('--seq-row-line');
        c.fillRect(0, r.y + r.h - 1, w, 1);
        // A folded track shows a picture of its notes.
        if (!ti.open) {
          c.fillStyle = W.token('--seq-picture-bg');
          box(c, 2, r.y + 3, gridW - 4, r.h - 7, look.radius);
          c.fill();
          if (ti.pattern && Object.keys(ti.pattern.notes).length) {
            c.globalAlpha = ti.quiet ? look.quiet : 1;
            drawNotesPicture(c, ti.pattern, { x: 4, y: r.y + 5, w: gridW - 8, h: r.h - 11 }, steps, color, t.kind === 'drums', pads.length);
            c.globalAlpha = 1;
          } else if (t.kind === 'synth') {
            c.fillStyle = W.token('--text-3');
            c.font = '500 ' + Math.round(W.tokenPx('--seq-ruler-font', 11)) + 'px ' + W.token('--font-ui');
            c.textBaseline = 'middle';
            c.fillText('Click for the piano roll, ▸ for step rows', 10, r.y + r.h / 2);
          }
        }
        continue;
      }

      // A step row. First the beats: every other beat is a shade lighter.
      const ri = rowInfo(ti, r.pitch);
      for (let b = 0; b * BEAT_TICKS < total; b++) {
        c.fillStyle = b % 2 ? look.beatB : look.beatA;
        c.fillRect(b * BEAT_TICKS * ppt, r.y, Math.min(BEAT_TICKS, total - b * BEAT_TICKS) * ppt, r.h);
      }
      const isPicked = !!picked && picked.trackId === t.id && picked.pitch === r.pitch;
      if (isPicked) { c.fillStyle = W.token('--seq-row-picked'); c.fillRect(0, r.y, gridW, r.h); }
      const y = r.y + look.gap;
      const sh = r.h - look.gap * 2;
      const sw = cellW - look.gap * 2;
      // Off steps: dark keys. Past the track's own pattern end, and past the row's own length
      // (where the ghosts go), fainter still.
      for (let col = 0; col < cells; col++) {
        const tick = col * grid;
        c.fillStyle = tick >= ti.own || tick >= ri.limit ? look.outside : (Math.floor(tick / BEAT_TICKS) % 2 ? look.offB : look.offA);
        box(c, col * cellW + look.gap, y, sw, sh, look.radius);
        c.fill();
      }
      const previewing = !!m && m.trackId === t.id && m.pitch === r.pitch;
      // Hits, each where it really starts; then, for a row with its own length, faint copies of
      // them all the way to the end of the pattern: what will play there.
      for (const n of ri.notes) {
        if (n.start >= ri.limit) continue;
        const strength = (ti.quiet || n.start >= ti.own ? look.quiet : 1) * (previewing ? 0.45 : 1);
        drawHit(c, n, n.start, y, sh, color, strength, look, t.kind === 'synth');
        if (ri.looped) for (let at = n.start + ri.limit; at < total; at += ri.limit) drawHit(c, n, at, y, sh, color, strength * look.ghost, look, false);
      }
      if (previewing) {
        const span = euclidSpan(ui.seqEuclid.span, Math.ceil(ri.limit / grid));
        const spread = evenSpread(Math.min(span, ui.seqEuclid.hits), span, ui.seqEuclid.rotate);
        c.strokeStyle = W.token('--seq-preview');
        c.lineWidth = 2;
        for (let col = 0; col * grid < ri.limit; col++) {
          if (!spread[col % span]) continue;
          box(c, col * cellW + look.gap + 1, y + 1, sw - 2, sh - 2, look.radius);
          c.stroke();
        }
      }
      // The end marker: always on a row with its own length; on the picked row and the row
      // pointed at it waits at the end of the pattern, to be dragged in.
      const hot = !!hv && hv.trackId === t.id && hv.pitch === r.pitch;
      if (ri.looped || isPicked || hot) {
        const x = Math.round(ri.looped ? ri.limit * ppt : gridW + 3);
        c.fillStyle = ri.looped ? W.token('--seq-row-end') : W.token('--seq-row-end-idle');
        c.fillRect(x - 1, r.y + 1, 3, r.h - 2);
        c.fillRect(x - 3, r.y + Math.round(r.h / 2) - 3, 7, 6);
      }
    }
    // Bar lines over everything, in the gutter between two steps.
    const barW = W.tokenPx('--seq-bar-line-w', 2);
    c.fillStyle = W.token('--seq-bar-line');
    for (let t = BAR_TICKS; t < total; t += BAR_TICKS) c.fillRect(Math.round(t * ppt) - Math.floor(barW / 2), 0, barW, h);
  }

  /**
   * One hit: the track's colour with an edge, so even a soft hit reads as on at a glance; a
   * bright fill from the bottom for its velocity; stripes when it does not always play; cuts when
   * it is played more than once; later and narrower in its cell when it is shifted.
   * @param {CanvasRenderingContext2D} c
   * @param {Note} n
   * @param {number} at         where to draw it, in ticks (its start, or a ghost's place)
   * @param {number} y
   * @param {number} sh
   * @param {string} color
   * @param {number} strength   0..1
   * @param {any} look
   * @param {boolean} tail      draw how long the note is held (synth notes longer than a shown step)
   * @returns {void}
   */
  function drawHit(c, n, at, y, sh, color, strength, look, tail) {
    const col = Math.floor(at / grid);
    const cx = col * cellW;
    const late = (at - col * grid) * ppt;
    let x = cx + look.gap + late;
    let sw = cellW - look.gap * 2 - late;
    if (sw < MIN_HIT) { sw = MIN_HIT; x = cx + cellW - look.gap - MIN_HIT; }
    c.fillStyle = color;
    c.globalAlpha = strength * look.onBase;
    box(c, x, y, sw, sh, look.radius);
    c.fill();
    c.globalAlpha = strength;
    const lh = Math.max(2, Math.round(sh * n.vel));
    box(c, x, y + sh - lh, sw, lh, lh >= sh - 1 ? look.radius : [0, 0, look.radius, look.radius]);
    c.fill();
    // Held longer than one shown step: a thin line to where it ends.
    if (tail && n.length > grid) {
      const end = Math.min(total, at + n.length) * ppt - look.gap;
      if (end > x + sw) { c.globalAlpha = strength * 0.7; c.fillRect(x + sw, y + Math.round(sh / 2) - 1, end - x - sw, 2); c.globalAlpha = strength; }
    }
    const chance = typeof n.chance === 'number' ? n.chance : 1;
    const repeat = n.repeat || 1;
    if (chance < 1 || repeat > 1) {
      c.save();
      box(c, x, y, sw, sh, look.radius);
      c.clip();
      c.globalAlpha = 1;
      c.fillStyle = look.cut;
      if (chance < 1) {
        // Stripes cut out of the step: the less likely, the wider the gaps.
        const gapW = 1 + (1 - chance) * (look.stripe - 1);
        c.beginPath();
        for (let d = -sh; d < sw + sh; d += look.stripe + 1) {
          c.moveTo(x + d, y + sh);
          c.lineTo(x + d + gapW, y + sh);
          c.lineTo(x + d + gapW + sh, y);
          c.lineTo(x + d + sh, y);
          c.closePath();
        }
        c.fill();
      }
      // A repeat: the step cut into as many parts as it is played.
      for (let i = 1; i < repeat; i++) c.fillRect(Math.round(x + (sw * i) / repeat) - 1, y, 2, sh);
      c.restore();
    }
    c.globalAlpha = strength;
    c.strokeStyle = color;
    c.lineWidth = 1;
    box(c, x + 0.5, y + 0.5, sw - 1, sh - 1, look.radius);
    c.stroke();
    c.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- layout

  /**
   * Works out the rows (tracks, and the step rows of open tracks) in px, and what each track holds.
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function layout(song, ui) {
    cellW = Math.round(W.tokenPx('--seq-cell-w', 18));
    grid = SEQ_GRIDS.some((g) => g.id === ui.seqGrid) ? ui.seqGrid : TICKS_PER_STEP;
    ppt = cellW / grid;
    total = steps * TICKS_PER_STEP;
    const tr = Math.round(W.tokenPx('--seq-row-track-h', 23));
    const pr = Math.round(W.tokenPx('--seq-row-pad-h', 16));
    rows = [];
    info = new Map();
    const anySolo = song.trackOrder.some((id) => song.tracks[id].solo);
    let y = 0;
    for (const id of song.trackOrder) {
      const t = song.tracks[id];
      const p = patternAt(song, id, ui.pattern);
      const open = t.kind === 'drums' ? !ui.seqFolded.has(id) : ui.seqOpen.has(id);
      /** @type {TrackInfo} */
      const ti = { pattern: p, own: p ? p.lengthSteps * TICKS_PER_STEP : total, byPitch: notesByPitch(p), rows: new Map(), hidden: 0, quiet: t.mute || (anySolo && !t.solo), open };
      info.set(id, ti);
      for (const pitch of ti.byPitch.keys()) ti.hidden += rowInfo(ti, pitch).hidden;
      rows.push({ trackId: id, kind: 'track', pitch: -1, y, h: tr });
      y += tr;
      if (!open) continue;
      const pitches = t.kind === 'drums' ? pads.map((_, i) => DRUM_BASE_PITCH + i) : synthRows(song, ui, id);
      for (const pitch of pitches) { rows.push({ trackId: id, kind: 'row', pitch, y, h: pr }); y += pr; }
      if (t.kind === 'synth') { rows.push({ trackId: id, kind: 'add', pitch: -1, y, h: pr + 4 }); y += pr + 4; }
    }
    const width = Math.ceil(total * ppt) + END_PAD + 'px';
    sharp.canvas.style.width = width;
    sharp.canvas.style.height = Math.max(1, y) + 'px';
    // The play marker and the lines it crosses end with the last row.
    marker.style.height = Math.max(1, y) + 'px';
    ruler.canvas.style.width = width;
  }

  /** The names column, rebuilt only when what it shows changed. */
  let namesKey = '';
  /** The pitch steppers of the "add row" lines, by track id. */
  /** @type {Map<string, {el: HTMLElement, update: (state: {value: number}) => void}>} */
  let addBoxes = new Map();
  /**
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function drawNames(song, ui) {
    const picked = pickedRow(song, ui);
    const key = JSON.stringify([ui.selectedTrack, picked, ui.seqMenu && [ui.seqMenu.trackId, ui.seqMenu.pitch], song.trackOrder.map((id) => {
      const t = song.tracks[id];
      const ti = /** @type {TrackInfo} */ (info.get(id));
      return [id, t.name, t.color, t.mute, t.solo, t.kind, t.swing, ti.open, ti.hidden, ti.quiet];
    }), rows.map((r) => {
      if (r.kind !== 'row') return r.kind === 'add' ? 'a' : r.h;
      const ri = rowInfo(/** @type {TrackInfo} */ (info.get(r.trackId)), r.pitch);
      // The row's name is in the key too: a drum pad can be renamed or set to another drum.
      return [r.pitch, r.h, ri.hidden, ri.looped ? ri.limit : 0, rowName(song.tracks[r.trackId], r.pitch)];
    })]);
    if (key !== namesKey) {
      namesKey = key;
      names.replaceChildren();
      addBoxes = new Map();
      for (const r of rows) names.append(nameLine(song, ui, r, picked));
    }
    for (const [id, boxEl] of addBoxes) boxEl.update({ value: addRowPitch(song, ui, id) });
  }

  /**
   * One line of the names column.
   * @param {Song} song
   * @param {UiState} ui
   * @param {Row} r
   * @param {{trackId: string, pitch: number}|null} picked
   * @returns {HTMLElement}
   */
  function nameLine(song, ui, r, picked) {
    const t = song.tracks[r.trackId];
    const ti = /** @type {TrackInfo} */ (info.get(r.trackId));
    const row = W.el('div', 'seq-name seq-name-' + r.kind);
    row.style.height = r.h + 'px';
    row.style.setProperty('--track-color', 'var(--track-' + t.color + ')');
    const menuOpen = !!ui.seqMenu && ui.seqMenu.trackId === t.id && ui.seqMenu.pitch === r.pitch;

    if (r.kind === 'track') {
      row.dataset.action = ACTION_TRACK_SELECT;
      row.dataset.id = t.id;
      // Right click on the track's line opens its own menu (its share of the swing).
      row.dataset.context = ACTION_SEQ_MENU;
      row.dataset.track = t.id;
      row.dataset.pitch = '-1';
      W.setClass(row, 'is-selected', ui.selectedTrack === t.id);
      W.setClass(row, 'is-muted', t.mute);
      W.setClass(row, 'is-menu', menuOpen);
      const fold = button('icon-btn seq-fold', ti.open ? '▾' : '▸', ACTION_SEQ_FOLD, ti.open ? 'Fold the step rows' : t.kind === 'drums' ? 'Open the pads' : 'Open step rows for this synth');
      fold.dataset.id = t.id;
      row.append(fold, W.el('span', 'seq-track-name', t.name));
      // Notes past the end of the pattern: kept, not shown. Say so on the track's own line when
      // its rows cannot (a folded track).
      if (ti.hidden && !ti.open) row.append(hiddenBadge(ti.hidden));
      if (t.swing < 1) {
        const share = W.el('span', 'seq-swing-badge', Math.round(t.swing * 100) + '%');
        share.title = 'This track takes ' + Math.round(t.swing * 100) + '% of the song’s swing. Right click the name to change it.';
        row.append(share);
      }
      const more = button('icon-btn seq-row-menu', '⋯', ACTION_SEQ_MENU, 'Track menu for ' + t.name + ': its share of the swing');
      more.dataset.track = t.id;
      more.dataset.pitch = '-1';
      const scope = 'track:' + t.id;
      const mute = W.createToggle({ def: { id: 'mute', name: 'Mute', kind: 'toggle', min: 0, max: 1 }, scope, look: 'square', tone: 'mute', label: 'Mute' });
      const solo = W.createToggle({ def: { id: 'solo', name: 'Solo', kind: 'toggle', min: 0, max: 1 }, scope, look: 'square', tone: 'solo', label: 'Solo' });
      mute.update({ value: t.mute ? 1 : 0 });
      solo.update({ value: t.solo ? 1 : 0 });
      row.append(more, mute.el, solo.el);
      return row;
    }

    if (r.kind === 'add') {
      // A synth track's last line: pick a pitch, add a step row for it.
      const pitchBox = W.createChoice({
        def: { id: 'addPitch:' + t.id, name: 'Pitch of the new row', kind: 'choice', min: 0, max: 127, choices: PITCH_NAMES },
        scope: 'seq', list: false, width: '2.6rem',
      });
      pitchBox.el.classList.add('seq-add-pitch');
      addBoxes.set(t.id, pitchBox);
      const add = button('pill-btn seq-add-btn', '+ Row', ACTION_SEQ_ROW_ADD, 'Add a step row for this pitch');
      add.dataset.track = t.id;
      row.append(pitchBox.el, add);
      return row;
    }

    const ri = rowInfo(ti, r.pitch);
    const name = rowName(t, r.pitch);
    const isPicked = !!picked && picked.trackId === t.id && picked.pitch === r.pitch;
    W.setClass(row, 'is-picked', isPicked);
    W.setClass(row, 'is-menu', menuOpen);
    W.setClass(row, 'is-muted', ti.quiet);
    W.setClass(row, 'is-black-key', t.kind === 'synth' && name.includes('#'));
    // Right click anywhere on the row's name opens the row tools.
    row.dataset.context = ACTION_SEQ_MENU;
    row.dataset.track = t.id;
    row.dataset.pitch = String(r.pitch);
    // The full name in the tooltip, for a name cut short in a narrow column.
    const play = button('seq-pad-name', name, t.kind === 'drums' ? ACTION_PAD_PLAY : ACTION_SEQ_ROW_PLAY, name + ': click to hear it and pick the row. Right click for the row tools.');
    if (t.kind === 'drums') play.dataset.pad = String(r.pitch - DRUM_BASE_PITCH);
    play.dataset.pitch = String(r.pitch);
    play.dataset.track = t.id;
    row.append(play);
    if (ri.looped) {
      const len = W.el('span', 'seq-len-badge', String(ri.limit / TICKS_PER_STEP));
      len.title = 'This row loops every ' + ri.limit / TICKS_PER_STEP + ' steps, against the rest of the pattern. Drag its end marker, or use the row tools, to change it.';
      row.append(len);
    }
    if (ri.hidden) row.append(hiddenBadge(ri.hidden));
    const more = button('icon-btn seq-row-menu', '⋯', ACTION_SEQ_MENU, 'Row tools for ' + name + ': fill, even spread, shift, copy, paste, length, humanize, clear');
    more.dataset.track = t.id;
    more.dataset.pitch = String(r.pitch);
    row.append(more);
    return row;
  }

  /**
   * A small mark for notes that sit past the end of the pattern or of their row.
   * @param {number} n
   * @returns {HTMLElement}
   */
  function hiddenBadge(n) {
    const b = W.el('span', 'seq-hidden-badge', '+' + n);
    b.title = n + (n === 1 ? ' note sits' : ' notes sit') + ' past the end: kept, but not shown and not played. Choose a longer pattern (Bars) or row to get ' + (n === 1 ? 'it' : 'them') + ' back.';
    return b;
  }

  /**
   * What is under (x, y) on the canvas.
   * @param {number} x
   * @param {number} y
   * @returns {import('../input/surfaces/sequencer.js').SeqHit|null}
   */
  function hit(x, y) {
    if (!shownSong || !shownUi) return null;
    const endStep = Math.max(1, Math.min(steps, Math.round(x / ppt / TICKS_PER_STEP)));
    /** @type {import('../input/surfaces/sequencer.js').SeqHit} */
    const none = { part: 'none', trackId: '', pitch: -1, tick: 0, grid, col: 0, on: false, ghost: false, limit: 0, endStep, own: 0 };
    const r = rows.find((q) => y >= q.y && y < q.y + q.h);
    const t = r ? shownSong.tracks[r.trackId] : null;
    const ti = r ? info.get(r.trackId) : null;
    if (!r || !t || !ti) return none;
    if (r.kind !== 'row') {
      const picture = r.kind === 'track' && !ti.open && x < total * ppt;
      return picture ? Object.assign(none, { part: 'notes', trackId: t.id }) : none;
    }
    const ri = rowInfo(ti, r.pitch);
    const col = Math.floor(x / cellW);
    const base = Object.assign(none, { trackId: t.id, pitch: r.pitch, col, limit: ri.limit, own: ri.stored });
    // The end marker: at the row's own end, or waiting in the margin past the last step.
    const endX = ri.looped ? ri.limit * ppt : total * ppt + 3;
    if (Math.abs(x - endX) <= END_GRAB || x >= total * ppt) return Object.assign(base, { part: 'rowEnd' });
    if (col < 0 || col * grid >= total) return none;
    // A ghost step stands for the real step it is a copy of.
    let tick = col * grid;
    const ghost = ri.looped && tick >= ri.limit;
    if (ghost) tick = Math.floor((tick % ri.limit) / grid) * grid;
    const cell = Math.floor(tick / grid);
    const on = ri.notes.some((n) => n.start < ri.limit && Math.floor(n.start / grid) === cell);
    return Object.assign(base, { part: 'cell', tick, on, ghost });
  }

  /**
   * The box round the step under the pointer, the place in bars and beats, and the lane's bar.
   * @param {UiState} ui
   * @returns {void}
   */
  function drawHover(ui) {
    const hv = ui.seqHover;
    const r = hv ? rows.find((q) => q.kind === 'row' && q.trackId === hv.trackId && q.pitch === hv.pitch) : null;
    const onStep = !!r && !!hv && !hv.end;
    hoverBox.hidden = !onStep;
    if (r && hv && onStep) {
      hoverBox.style.transform = 'translate(' + hv.col * cellW + 'px,' + r.y + 'px)';
      hoverBox.style.width = cellW + 'px';
      hoverBox.style.height = r.h + 'px';
    }
    // A row's end marker can be dragged sideways.
    sharp.canvas.style.cursor = hv && hv.end ? 'ew-resize' : '';
    const col = onStep && hv ? hv.col : ui.seqLaneHover ? ui.seqLaneHover.step : -1;
    const tick = col * grid;
    W.setText(where, col >= 0 ? (Math.floor(tick / BAR_TICKS) + 1) + '.' + (Math.floor((tick % BAR_TICKS) / BEAT_TICKS) + 1) + '.' + (Math.floor((tick % BEAT_TICKS) / grid) + 1) : '');
    // The lane lights the bar of the step pointed at, on the lane itself or on the picked row above.
    const picked = shownSong ? pickedRow(shownSong, ui) : null;
    const onPicked = onStep && !!hv && !!picked && hv.trackId === picked.trackId && hv.pitch === picked.pitch;
    lane.hover(ui.seqLaneHover ? ui.seqLaneHover.step : hv && onPicked ? hv.col : null);
  }

  // ---------------------------------------------------------------- the play marker

  let markerShown = false;
  /** Whether the marker's step was in view at the last move, and where the grid was scrolled to then. */
  let markerInView = false;
  let seenScroll = 0;
  /** The row the end marker was last drawn for because the pointer was on it. */
  let hotRow = '';

  /**
   * Keeps the play marker in view while it plays, without fighting the player: the grid turns the
   * page only when the marker walks out of view by itself. After the player scrolls somewhere
   * else, it is left alone until the marker comes by again.
   * @param {number} x   the marker's left edge on the grid, in px
   * @returns {void}
   */
  function follow(x) {
    const left = scroll.scrollLeft;
    const width = scroll.clientWidth - namesW;
    const inView = x >= left && x + cellW <= left + width;
    const barW = BAR_TICKS * ppt;
    if (!inView && markerInView && left === seenScroll && width > cellW * 2) {
      // Turn the page: the marker's bar goes to the left edge when a whole bar fits, else the step.
      scroll.scrollLeft = width >= barW ? Math.floor(x / barW) * barW : x;
      markerInView = true;
    } else markerInView = inView;
    seenScroll = scroll.scrollLeft;
  }

  return {
    tools,
    el: body,
    surfaces: [{ name: 'sequencer', element: sharp.canvas, hit }, lane.surface],
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    update(song, ui) {
      shownSong = song;
      shownUi = ui;
      steps = lengthAt(song, ui.pattern, ui.patternLen);
      W.setText(label, 'Pattern ' + (ui.pattern + 1));
      lengths.update({ selected: String(steps) });
      layout(song, ui);
      gridBox.update({ value: Math.max(0, SEQ_GRIDS.findIndex((g) => g.id === grid)) });
      swing.update({ value: song.swing || 0, active: ui.activeKey === 'song|swing' });
      drawNames(song, ui);
      const none = song.trackOrder.length === 0;
      empty.hidden = !none;
      scroll.hidden = none;
      namesW = names.getBoundingClientRect().width;

      // Notes past the end of the pattern or of their row: a plain hint, so nothing is lost without a word.
      let hidden = 0;
      for (const ti of info.values()) hidden += ti.hidden;
      W.setText(hiddenHint, hidden ? hidden + (hidden === 1 ? ' note' : ' notes') + ' hidden past the end' : '');
      hiddenHint.hidden = !hidden;

      // The lane: the picked row's values, one per shown step that has a hit.
      const picked = pickedRow(song, ui);
      const t = picked ? song.tracks[picked.trackId] : null;
      const ti = t ? info.get(t.id) : null;
      W.setClass(laneBtn, 'is-on', ui.seqLaneOpen);
      laneBtn.setAttribute('aria-pressed', ui.seqLaneOpen ? 'true' : 'false');
      bottom.hidden = !ui.seqLaneOpen;
      if (ui.seqLaneOpen) {
        const kind = LANES[ui.seqLane] || LANES.vel;
        const ri = t && ti && picked ? rowInfo(ti, picked.pitch) : null;
        /** @type {Map<number, number>|null} */
        let values = null;
        if (ri) {
          values = new Map();
          for (const n of ri.notes) {
            const cell = Math.floor(n.start / grid);
            if (n.start < ri.limit && !values.has(cell)) values.set(cell, kind.read(n, grid));
          }
        }
        lane.update({
          kind: LANES[ui.seqLane] ? ui.seqLane : 'vel', track: t || null, pitch: picked ? picked.pitch : -1,
          rowName: t && picked ? rowName(t, picked.pitch) : '', values,
          grid, ticks: total, limit: ri ? ri.limit : total, own: ti ? ti.own : total, ppt,
          width: Math.ceil(total * ppt) + END_PAD, quiet: !!ti && ti.quiet,
        });
      }

      // The menu, under the line it belongs to.
      const m = ui.seqMenu;
      const mi = m ? rows.findIndex((q) => q.trackId === m.trackId && (m.pitch < 0 ? q.kind === 'track' : q.kind === 'row' && q.pitch === m.pitch)) : -1;
      const mt = m ? song.tracks[m.trackId] : null;
      const mti = mt ? info.get(mt.id) : null;
      if (m && mt && mti && mi >= 0) {
        const ri = m.pitch >= 0 ? rowInfo(mti, m.pitch) : null;
        menu.update(ui, {
          trackName: mt.name, rowName: m.pitch >= 0 ? rowName(mt, m.pitch) : '', synth: mt.kind === 'synth',
          shownSteps: steps, rowSteps: ri && ri.looped ? ri.limit / TICKS_PER_STEP : 0,
          rowCells: ri ? Math.ceil(ri.limit / grid) : 16, trackSwing: typeof mt.swing === 'number' ? mt.swing : 1,
          anchor: names.children[mi] ? names.children[mi].getBoundingClientRect() : null,
        });
      } else menu.update(ui, null);

      ruler.redraw();
      sharp.redraw();
      drawHover(ui);
    },
    /**
     * The step under the pointer changed (nothing else did).
     * @param {UiState} ui
     * @returns {void}
     */
    hover(ui) {
      drawHover(ui);
      // The end marker of the row pointed at shows only while it is pointed at: paint the steps
      // again when the pointer comes to another row, not for every step along one.
      const hv = ui.seqHover;
      const now = hv ? hv.trackId + '|' + hv.pitch : '';
      if (now !== hotRow) { hotRow = now; sharp.redraw(); }
    },
    /**
     * Other players' pointers on the steps.
     * @param {{id: string, name: string, color: number, step: number, trackId: string, pad: number}[]} list
     * @returns {void}
     */
    presence(list) {
      others.update(list.map((p) => {
        const r = rows.find((q) => q.trackId === p.trackId && (p.pad < 0 ? q.kind === 'track' : q.kind === 'row' && q.pitch === DRUM_BASE_PITCH + p.pad))
          || rows.find((q) => q.trackId === p.trackId && q.kind === 'track');
        return r ? { id: p.id, name: p.name, color: p.color, x: p.step * TICKS_PER_STEP * ppt, y: r.y + r.h / 2 } : null;
      }).filter(Boolean));
    },
    /**
     * The play marker: where the current pattern number is now (pattern mode only). The time comes
     * from the sound thread's meter, never from the frame rate.
     * @param {number|null} step   16th step within the pattern (with fractions), or null to hide
     * @returns {void}
     */
    marker(step) {
      const on = step !== null;
      if (on !== markerShown) {
        markerShown = on;
        marker.hidden = rulerMarker.hidden = lane.marker.hidden = !on;
        markerInView = false;
      }
      if (step === null) return;
      // The shown step that is playing.
      const x = Math.floor((step * TICKS_PER_STEP) / grid) * cellW;
      const move = 'translateX(' + x + 'px)';
      if (marker.style.transform === move) return;
      for (const el of [marker, rulerMarker, lane.marker]) { el.style.transform = move; el.style.width = cellW + 'px'; }
      follow(x);
    },
  };
}
