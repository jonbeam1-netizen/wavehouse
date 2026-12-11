// The lane under the sequencer's grid: one bar per step that has a hit, for the picked row. It
// shows one per-step value at a time, chosen with the tabs in its head: velocity or pitch (item
// 108; chance, repeat and shift stay in the song and in this table, only their tabs went). LANES below is where each value gets its name, how it is read from a note, how a
// drawn height is written back, and how it reads as text; one more entry is one more lane. The
// piano roll's lane (view/rollLane.js) uses the same table and also offers pan, release and slide
// (song format 9).
// A head cell (the tabs, the row, the value under the pointer) and one canvas, registered as the
// 'seqLane' surface (input/surfaces/seqLane.js gives drags their meaning). It only draws.

import * as W from './widgets/index.js';
import { BEAT_TICKS, BAR_TICKS } from './patterns.js';
import { RANGES, DEFAULTS } from '../song/song.js';
import { feel } from '../feel.js';

/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Note} Note */

/** The lowest velocity the lane gives a hit, so a hit never turns silent by accident. */
export const MIN_VEL = 0.02;

/**
 * A per-step value the lane can show. Heights are 0..1 everywhere outside this table.
 * @typedef {Object} LaneKind
 * @property {string} label
 * @property {string} hint                              what it is, for the tooltip
 * @property {number} blocks                            0 for a smooth bar, else how many whole blocks tall a full bar is
 * @property {number} [mid]                             a value that swings both ways: the height of its middle
 *                                                      (the default), which bars are drawn up or down from
 * @property {boolean} [keysOnly]                       does nothing on a drum kit (a hit has no release or slide)
 * @property {(note: Note, grid: number) => number} read    the note's value as a height
 * @property {(note: Note, height: number, grid: number) => Object<string, number>} write
 *           the noteSet changes that give the note this height
 * @property {(height: number) => string} text
 */

/**
 * @param {number} v
 * @returns {string}
 */
function percent(v) {
  return Math.round(v * 100) + '%';
}

/**
 * @param {number} v
 * @returns {number} v held between 0 and 1
 */
function unit(v) {
  return Math.min(1, Math.max(0, v));
}

/** How near (as a height) the middle a drawn pan or release snaps onto it, so the default is easy to hit. */
const MID_SNAP = 0.03;

/** The release lane: the middle is 1x, the top the longest (RANGES.release.max), the bottom the shortest. */
const REL_OCTAVES = Math.log2(RANGES.release.max) - Math.log2(RANGES.release.min);

/** Item 108: semitones from the Pitch lane's middle line to its top (and to its bottom). */
const PITCH_LANE_SEMIS = 12;

/** Slides shorter than this (ms) are drawn as no slide. */
const SLIDE_MIN_MS = 5;

/** @type {Object<string, LaneKind>} */
export const LANES = {
  vel: {
    label: 'Velocity',
    hint: 'How hard each hit plays.',
    blocks: 0,
    read: (note) => note.vel,
    write: (note, height) => ({ vel: Math.round(Math.min(1, Math.max(MIN_VEL, height)) * 1000) / 1000 }),
    text: percent,
  },
  chance: {
    label: 'Chance',
    hint: 'How often each hit plays: 100% always, 50% about every other time round.',
    blocks: 0,
    read: (note) => (typeof note.chance === 'number' ? note.chance : 1),
    write: (note, height) => ({ chance: Math.round(Math.min(1, Math.max(0, height)) * 100) / 100 }),
    text: percent,
  },
  repeat: {
    label: 'Repeat',
    hint: 'How many times each hit is played inside its step (a roll): 1 to 4.',
    blocks: 4,
    read: (note) => (note.repeat || 1) / 4,
    write: (note, height) => ({ repeat: Math.min(4, Math.max(1, Math.ceil(height * 4))) }),
    text: (height) => '×' + Math.min(4, Math.max(1, Math.round(height * 4))),
  },
  shift: {
    label: 'Shift',
    hint: 'How late each hit plays inside its own step: 0% on the step, up to just before the next one.',
    blocks: 0,
    read: (note, grid) => (note.start % grid) / grid,
    write: (note, height, grid) => ({ start: Math.floor(note.start / grid) * grid + Math.min(grid - 1, Math.max(0, Math.round(height * grid))) }),
    text: (height) => '+' + percent(height),
  },
  // Item 108, song format 16: how many semitones each hit plays up or down, FL's per-step pitch. The
  // middle line is the note as it is; the lane reaches an octave each way (the song keeps up to 2).
  pitch: {
    label: 'Pitch',
    hint: 'How many semitones each hit plays up or down: the middle line is as it is, the top an octave up, the bottom an octave down.',
    blocks: 0,
    mid: 0.5,
    read: (note) => unit(0.5 + (typeof note.semis === 'number' ? note.semis : 0) / (2 * PITCH_LANE_SEMIS)),
    write: (note, height) => ({ semis: Math.round((unit(height) - 0.5) * 2 * PITCH_LANE_SEMIS) }),
    text: (height) => {
      const st = Math.round((unit(height) - 0.5) * 2 * PITCH_LANE_SEMIS);
      return st === 0 ? '0 st' : (st > 0 ? '+' : '−') + Math.abs(st) + ' st';
    },
  },
  // Song format 9: values the piano roll's lane offers too.
  pan: {
    label: 'Pan',
    hint: 'Where each note sits, on top of its instrument’s own pan: the middle line is the middle, up is right, down is left.',
    blocks: 0,
    mid: 0.5,
    read: (note) => unit(((typeof note.pan === 'number' ? note.pan : DEFAULTS.notePan) + 1) / 2),
    write: (note, height) => ({ pan: Math.abs(height - 0.5) < MID_SNAP ? 0 : Math.round((unit(height) * 2 - 1) * 100) / 100 }),
    text: (height) => {
      const p = Math.round((unit(height) * 2 - 1) * 100);
      return Math.abs(height - 0.5) < MID_SNAP || p === 0 ? 'Mid' : (p < 0 ? 'L ' : 'R ') + Math.abs(p);
    },
  },
  release: {
    label: 'Release',
    hint: 'How long each note rings on after it ends, times its instrument’s own release: the middle line is as set, the top 4 times longer, the bottom a quarter. Kits: a hit has no release.',
    blocks: 0,
    mid: 0.5,
    keysOnly: true,
    read: (note) => unit(0.5 + Math.log2(typeof note.release === 'number' && note.release > 0 ? note.release : DEFAULTS.noteRelease) / REL_OCTAVES),
    write: (note, height) => ({
      release: Math.abs(height - 0.5) < MID_SNAP ? 1 : Math.round(Math.pow(2, (unit(height) - 0.5) * REL_OCTAVES) * 100) / 100,
    }),
    text: (height) => '×' + (Math.abs(height - 0.5) < MID_SNAP ? 1 : Math.pow(2, (unit(height) - 0.5) * REL_OCTAVES)).toFixed(2),
  },
  slide: {
    label: 'Slide',
    hint: 'Each note glides in from the pitch of the note before it on its instrument: no bar, no slide; a taller bar, a longer glide (up to a second). Kits: a hit does not slide.',
    blocks: 0,
    keysOnly: true,
    read: (note) => unit(Math.sqrt((typeof note.slide === 'number' ? note.slide : DEFAULTS.noteSlide) / RANGES.slide.max)),
    write: (note, height) => {
      const ms = Math.round(RANGES.slide.max * unit(height) * unit(height));
      return { slide: ms < feel('seqSlideMinMs', SLIDE_MIN_MS) ? 0 : ms };
    },
    text: (height) => {
      const ms = Math.round(RANGES.slide.max * unit(height) * unit(height));
      return ms < feel('seqSlideMinMs', SLIDE_MIN_MS) ? 'Off' : ms + ' ms';
    },
  },
};

/** The lanes in the order of their tabs. */
export const LANE_ORDER = ['vel', 'pitch'];

/**
 * What the lane shows.
 * @typedef {Object} LaneState
 * @property {string} kind                    a key of LANES
 * @property {Track|null} track               the picked row's track, or null when no row is picked
 * @property {number} pitch
 * @property {string} rowName
 * @property {Map<number, number>|null} values   shown cell -> height (0..1) for the cells with a hit
 * @property {number} grid                    ticks per shown step
 * @property {number} ticks                   ticks the pattern number shows
 * @property {number} limit                   ticks of the row that are its own (bars are drawn up to here)
 * @property {number} own                     ticks of the track's own pattern (bars past it are dimmed)
 * @property {number} ppt                     CSS px per tick
 * @property {number} width                   CSS px of the grid (the lane is as wide)
 * @property {boolean} quiet                  the track is muted (or not the soloed one)
 */

/**
 * @returns {{head: HTMLElement, wrap: HTMLElement, marker: HTMLElement,
 *            surface: {name: string, element: HTMLElement, hit: (x: number, y: number) => any},
 *            update: (state: LaneState) => void, hover: (step: number|null) => void}}
 */
export function createSeqLane() {
  const head = W.el('div', 'seq-lane-head');
  const tabs = W.createTabs({ group: 'seqLane', tabs: LANE_ORDER.map((id) => ({ id, label: LANES[id].label })), look: 'line' });
  tabs.el.classList.add('seq-lane-tabs');
  for (const b of tabs.el.querySelectorAll('[data-id]')) {
    const el = /** @type {HTMLElement} */ (b);
    el.dataset.hint = LANES[el.dataset.id || 'vel'].hint;
  }
  const rowName = W.el('span', 'seq-lane-row');
  const readout = W.el('span', 'seq-lane-value');
  // The tabs, then one line: the row the lane belongs to and the value under the pointer.
  const info = W.el('div', 'seq-lane-line');
  info.append(rowName, readout);
  head.append(tabs.el, info);

  const wrap = W.el('div', 'seq-lanewrap');
  const sharp = W.createSharpCanvas('seq-lane-canvas', (c, w, h) => draw(c, w, h));
  const marker = W.el('div', 'play-marker seq-marker');
  marker.hidden = true;
  sharp.canvas.dataset.hint = 'seq.lane';
  wrap.append(sharp.canvas, marker);

  /** @type {LaneState|null} */
  let shown = null;
  /** @type {number|null} */
  let hoverStep = null;

  /**
   * The room a bar may use inside the lane: a little air above the tallest bar and below the base.
   * @param {number} h
   * @returns {{top: number, height: number}}
   */
  function span(h) {
    const top = Math.max(3, Math.round(h * 0.1));
    const bottom = 2;
    return { top, height: Math.max(1, h - top - bottom) };
  }

  /**
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function draw(c, w, h) {
    const s = shown;
    if (!s) return;
    const kind = LANES[s.kind] || LANES.vel;
    const cell = s.grid * s.ppt;
    // The bars line up with the steps above them (item 76: the air at a step's sides).
    const gap = W.tokenPx('--seq-step-gap-x', 1);
    const sp = span(h);
    const gridW = s.ticks * s.ppt;
    c.fillStyle = W.token('--seq-lane-bg');
    c.fillRect(0, 0, w, h);
    // The same beat groups as the grid above, so a bar lines up with its step by eye.
    c.fillStyle = W.token('--seq-lane-alt');
    for (let t = BEAT_TICKS; t < s.ticks; t += BEAT_TICKS * 2) c.fillRect(t * s.ppt, 0, Math.min(BEAT_TICKS, s.ticks - t) * s.ppt, h);
    // Guides: half and full for a smooth value, one line per block for a counted one.
    c.fillStyle = W.token('--seq-lane-guide');
    const lines = kind.blocks || 2;
    for (let i = 0; i < lines; i++) c.fillRect(0, sp.top + Math.round((sp.height * i) / lines), gridW, 1);
    // Item 108: a value that swings both ways (Pitch) has a brighter middle line; its bars grow from it.
    const midY = kind.mid !== undefined ? sp.top + sp.height - Math.round(sp.height * kind.mid) : -1;
    if (midY >= 0) { c.fillStyle = W.token('--roll-lane-mid'); c.fillRect(0, midY, gridW, 1); }
    const barW = W.tokenPx('--seq-bar-line-w', 2);
    c.fillStyle = W.token('--seq-bar-line');
    for (let t = BAR_TICKS; t < s.ticks; t += BAR_TICKS) c.fillRect(t * s.ppt - Math.floor(barW / 2), 0, barW, h);
    // Past the row's own length nothing is its own: the grid shows ghosts there, the lane stays dark.
    if (s.limit < s.ticks) { c.fillStyle = W.token('--seq-ghost-shade'); c.fillRect(s.limit * s.ppt, 0, (s.ticks - s.limit) * s.ppt, h); }
    if (!s.track || !s.values) return;
    const color = W.token('--track-' + s.track.color);
    const quiet = W.tokenNumber('--seq-quiet-alpha', 0.4);
    const body = W.tokenNumber('--seq-lane-bar-alpha', 0.55);
    for (const [step, value] of s.values) {
      const x = step * cell + gap;
      const bw = Math.max(2, cell - gap * 2);
      const vy = sp.top + sp.height - Math.max(2, Math.round(sp.height * value));
      const from = midY >= 0 ? midY : sp.top + sp.height;
      const y = Math.min(vy, from);
      const bh = Math.max(2, Math.abs(from - vy));
      const dim = s.quiet || step * s.grid >= s.own ? quiet : 1;
      const hot = step === hoverStep;
      c.globalAlpha = dim * (hot ? 1 : body);
      c.fillStyle = color;
      c.fillRect(x, y, bw, bh);
      // A counted value reads as stacked blocks: cut the bar where one block ends.
      if (kind.blocks) {
        c.globalAlpha = 1;
        c.fillStyle = W.token('--seq-lane-bg');
        for (let i = 1; i < kind.blocks; i++) {
          const cut = sp.top + sp.height - Math.round((sp.height * i) / kind.blocks);
          if (cut > y) c.fillRect(x, cut, bw, 1);
        }
      }
      // A bright cap marks the exact height (for a bar below the middle line: at its foot).
      c.globalAlpha = dim;
      c.fillStyle = hot ? W.token('--text-1') : color;
      c.fillRect(x, midY >= 0 && vy > midY ? y + bh - 2 : y, bw, 2);
    }
    c.globalAlpha = 1;
  }

  /** Writes the value under the pointer into the head. @returns {void} */
  function drawReadout() {
    const s = shown;
    const kind = s ? LANES[s.kind] : null;
    const v = s && s.values && hoverStep !== null ? s.values.get(hoverStep) : undefined;
    W.setText(readout, kind && v !== undefined ? kind.text(v) : '');
  }

  /**
   * What is under (x, y) on the lane.
   * @param {number} x
   * @param {number} y
   * @returns {import('../input/surfaces/seqLane.js').LaneHit|null}
   */
  function hit(x, y) {
    const s = shown;
    if (!s || !s.track || !s.values) return null;
    const sp = span(sharp.size().h);
    /** @type {Object<number, number>} */
    const values = {};
    for (const [step, value] of s.values) values[step] = value;
    const cells = Math.max(1, Math.ceil(s.limit / s.grid));
    return {
      lane: s.kind, trackId: s.track.id, pitch: s.pitch, grid: s.grid,
      step: Math.max(0, Math.min(cells - 1, Math.floor(x / (s.grid * s.ppt)))),
      value: Math.max(0, Math.min(1, 1 - (y - sp.top) / sp.height)),
      values,
    };
  }

  return {
    head,
    wrap,
    marker,
    surface: { name: 'seqLane', element: sharp.canvas, hit },
    update(state) {
      shown = state;
      const kind = LANES[state.kind] || LANES.vel;
      tabs.update({ selected: LANES[state.kind] ? state.kind : 'vel' });
      W.setText(rowName, state.track ? state.rowName : 'Pick a row');
      W.setClass(head, 'is-empty', !state.track);
      rowName.dataset.hint = state.track
        ? kind.label + ' of ' + state.rowName + '. ' + kind.hint + ' Drag a bar to set it, drag across to draw several, right-drag (or Shift + drag) for a straight ramp.'
        : 'Click a step or a row name: the lane shows that row.';
      head.style.setProperty('--track-color', state.track ? 'var(--track-' + state.track.color + ')' : 'transparent');
      sharp.canvas.style.width = state.width + 'px';
      drawReadout();
      sharp.redraw();
    },
    hover(step) {
      if (step === hoverStep) return;
      hoverStep = step;
      drawReadout();
      sharp.redraw();
    },
  };
}
