// The Sequencer pane: every instrument of the song, for the picked pattern. One line per
// instrument, and under it the rows it branches out into:
//
//   an instrument's own line   its light (mute), solo, volume and pan, its name (a click opens its
//                              instrument window), a button for its piano roll, and at the right:
//                                - step buttons, while its part of the pattern holds only plain
//                                  steps (a synth: nothing yet, or notes of one key no longer than
//                                  a step), or
//                                - a small picture of its notes, when they were written in the
//                                  piano roll (a click on the picture opens the piano roll there)
//   a drum kit                 opens into a row per drum under its line (the arrow folds it to the
//                              one line, which then shows a picture of all its hits)
//   a synth                    can be opened into a step row per key (its menu), with a line to add one
//   a sampler                  works like a synth (steps play its root key... the row's key); its
//                              line carries the sampler symbol, so it is told apart at a glance
//   the last line              + Synth, + Drums, + Sampler; a sound dragged from the browser onto it
//                              (or onto empty space) becomes a new instrument, onto an instrument it
//                              replaces that instrument's sound, a built-in sound onto a sampler is
//                              its sound, onto a kit's pad row that pad plays it (view/soundBank.js
//                              says which). The line or row the drop would land on is lit.
// Every drum row shows the symbol of its drum (view/drumIcons.js), the same as in the drum panel and
// the drum piano roll; a pad that plays a sound of the bank shows the sound symbol and its name.
// Players' own sounds (stage 4): a sampler's line, a kit's line and a pad row whose loaded sound is
// not on this PC carry the "no sound here" mark (with the sentence why as its hint); one on its way
// shows how much has arrived; one being read from a file says so. A sound file dragged from the PC
// onto a sampler's line, a kit's line (its picked pad) or a pad row loads it there; onto the last
// line or empty space it makes a new sampler (view/ownSounds.js takesFile; input/fileDrop.js).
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
// The names column is DOM; the steps are one canvas. The play marker, the box round the step
// under the pointer and the mark of a sound being dropped are thin layers over the canvas, moved
// without repainting the steps. Every colour and size comes from the theme (--seq-* in
// data/themes/default.json).
//
// Every instrument's line has its mixer number box between the pan knob and the name
// (.seq-mix-slot, --seq-mix-slot-w wide; view/mixRoute.js): the mixer track it plays into, "M" for
// the master. Its menu opens under it (uiState.routeMenu with from 'seq').
//
// The sequencer is where instruments are added, picked, muted, soloed, turned up or down, opened,
// renamed, coloured and removed (item 56: the Tracks column at the left of the desk is gone; its
// code is in archive/tracks-column/). What the column also showed is on the instrument's name:
// the name is lit (--seq-name-open) while the instrument's window is open; a thin level line runs
// along its foot (--seq-meter-h; fed at screen rate by meter()); a dot in a friend's colour sits at
// its right end while that friend has this instrument picked. All three are set in place, so
// nothing beside the name moves.

import * as W from './widgets/index.js';
import {
  patternAt, shownStepsAt, drawNotesPicture, notesByPitch, rowExtent, pickedRow, synthRows, synthLine, noteName,
  addRowPitch, BEAT_TICKS, BAR_TICKS,
} from './patterns.js';
import { TICKS_PER_STEP, DRUM_BASE_PITCH, RANGES, DEFAULTS, hasRowLength, playsKeys } from '../song/song.js';
import { iconSvg, padIcon, kindIcon } from './drumIcons.js';
import { padName, dropOutcome, padSoundOf } from './soundBank.js';
import { soundMark, trackMark, createMark, takesFile } from './ownSounds.js';
import { SEQ_GRIDS, euclidSpan } from '../uiState.js';
import { evenSpread } from '../input/paramMath.js';
import { createPresenceLayer } from './presence.js';
import { createSeqLane, LANES } from './seqLane.js';
import { createSeqMenu } from './seqMenu.js';
import { createPatternPicker } from './patternList.js';
import { createMixBox, createRouteMenu } from './mixRoute.js';
import { instWindowOf } from '../windows.js';
import {
  ACTION_TRACK_SELECT, ACTION_TRACK_ADD, ACTION_SEQ_FOLD, ACTION_PAD_PLAY, ACTION_SEQ_MENU,
  ACTION_SEQ_LANE_TOGGLE, ACTION_COMPACT_TOGGLE, ACTION_SEQ_ROW_PLAY, ACTION_SEQ_ROW_ADD, ACTION_INSTRUMENT_OPEN, ACTION_ROLL_OPEN,
} from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').PartView} Pattern */
/** @typedef {import('../song/song.js').Note} Note */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** Room at the right end of the grid for the end markers of rows that loop with the pattern (px). */
const END_PAD = 10;
/** Room kept free at the right for a scrollbar, when working out how wide a step can be (px). */
const SCROLLBAR = 14;

/** A canvas only for measuring words (item 60: the empty rows' words wrap or shorten to fit). */
const measurer = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));

/**
 * Words broken into lines no wider than a width (a word longer than the width gets a line alone).
 * @param {CanvasRenderingContext2D} c   its font set
 * @param {string} text
 * @param {number} maxW
 * @returns {string[]}
 */
function wrapWords(c, text, maxW) {
  /** @type {string[]} */
  const lines = [];
  let line = '';
  for (const wd of text.split(' ')) {
    const next = line ? line + ' ' + wd : wd;
    if (line && c.measureText(next).width > maxW) { lines.push(line); line = wd; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * The longest of a few ways of saying a thing that fits a width whole (the last when none fits).
 * @param {CanvasRenderingContext2D} c   its font set
 * @param {string[]} ways   from the longest to the shortest
 * @param {number} maxW
 * @returns {string}
 */
function fitting(c, ways, maxW) {
  for (const t of ways) if (c.measureText(t).width <= maxW) return t;
  return ways[ways.length - 1];
}
/** How near the pointer must be to a row's end marker to take hold of it (px). */
const END_GRAB = 5;
/** The narrowest a hit is drawn, however late it starts in its cell (px). */
const MIN_HIT = 5;
/** Every note name, for the pitch stepper of a synth track's "add row" line. */
const PITCH_NAMES = Array.from({ length: 128 }, (_, p) => noteName(p));
/** An instrument's volume and pan as ParamDefs, so the kit's knobs can show them. */
const VOLUME = { id: 'volume', name: 'Volume', kind: /** @type {'number'} */ ('number'), min: RANGES.volume.min, max: RANGES.volume.max, default: DEFAULTS.trackVolume, curve: 'lin', unit: '' };
const PAN = { id: 'pan', name: 'Pan', kind: /** @type {'number'} */ ('number'), min: RANGES.pan.min, max: RANGES.pan.max, default: 0, curve: 'lin', unit: '' };
const MUTE = { id: 'mute', name: 'Mute', kind: /** @type {'toggle'} */ ('toggle'), min: 0, max: 1, default: 0 };
const SOLO = { id: 'solo', name: 'Solo', kind: /** @type {'toggle'} */ ('toggle'), min: 0, max: 1, default: 0 };

/**
 * @typedef {Object} Row
 * @property {string} trackId              '' for the last line (add an instrument)
 * @property {'track'|'row'|'add'|'new'} kind   an instrument's own line, a step row under it, a synth's
 *                                         "add a row" line, the last line (add an instrument)
 * @property {boolean} steps               it is painted with steps: every 'row', and an instrument's
 *                                         own line while that shows step buttons
 * @property {number} pitch                the pitch its steps play (drums: 36 + pad index), else -1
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
 * What the grid needs to know about an instrument in the picked pattern.
 * @typedef {Object} TrackInfo
 * @property {Pattern|null} pattern        its part of the picked pattern
 * @property {number} own                  ticks of the pattern's own length (what is shown when there is none)
 * @property {Map<number, Note[]>} byPitch
 * @property {Map<number, RowInfo>} rows   by pitch, for the pitches that have notes or a row
 * @property {number} hidden               notes kept past the end, over all its rows
 * @property {boolean} quiet               muted, or another instrument is soloed
 * @property {boolean} open                opened into step rows under its line
 * @property {boolean} steps               its own line shows step buttons
 * @property {number} stepPitch            the key those steps play
 * @property {number} count                how many notes it has in the pattern
 * @property {number} top                  y of its own line
 * @property {number} bottom               y under its last row
 */

/**
 * The knobs and switches of one instrument's line, kept so they can be set without rebuilding
 * the line (a rebuild would cut a knob drag short).
 * @typedef {Object} LineControls
 * @property {HTMLElement} line
 * @property {{el: HTMLElement, update: (state: {value: number}) => void}} mute
 * @property {{el: HTMLElement, update: (state: {value: number}) => void}} solo
 * @property {{el: HTMLElement, update: (state: {value: number, active?: boolean}) => void}} volume
 * @property {{el: HTMLElement, update: (state: {value: number, active?: boolean}) => void}} pan
 * @property {ReturnType<typeof createMixBox>} mix   its mixer number box
 * @property {HTMLButtonElement} name      its name (a click opens the instrument)
 * @property {ReturnType<typeof W.createMeter>} meter   the thin level line along the name's foot
 * @property {HTMLElement} friends         the dots of friends who have this instrument picked
 * @property {string} friendsKey           who those dots are, as last drawn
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
  if (title) { b.dataset.hint = title; b.setAttribute('aria-label', title); }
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
 * The small picture on the "open the piano roll" button: a few notes on rows.
 * @returns {SVGElement}
 */
function rollIcon() {
  const s = W.svg('svg', { viewBox: '0 0 14 12', 'aria-hidden': 'true', class: 'seq-roll-icon' });
  s.append(
    W.svg('rect', { x: 1, y: 1.5, width: 5, height: 2.2, rx: 0.6 }),
    W.svg('rect', { x: 5, y: 5, width: 6, height: 2.2, rx: 0.6 }),
    W.svg('rect', { x: 8.5, y: 8.5, width: 4.5, height: 2.2, rx: 0.6 }),
  );
  return s;
}

/**
 * @param {{defs: Defs, screen?: Object<string, string|string[]>}} ctx   screen: words of the screens (data/hints.json "screen")
 */
/**
 * Item 112: what the sequencer's grid shows sideways, in px (written by the pane, read by appSeq.js
 * for a wheel turn): scrollX the first px in view, visible how many px show, total the whole grid.
 */
export const seqViewport = { scrollX: 0, visible: 1, total: 1 };

export function createSequencerPane(ctx) {
  const pads = ctx.defs.drums.pads;
  /** Words of the screens (data/hints.json "screen"), with the word used when the file has none. */
  const screen = ctx.screen || {};
  /** @param {string} key @param {string} fallback @returns {string} */
  const word = (key, fallback) => (typeof screen[key] === 'string' ? screen[key] : fallback);
  /**
   * A few ways of saying one thing, from the longest to the shortest (item 60).
   * @type {(key: string, fallback: string[]) => string[]}
   */
  const ways = (key, fallback) => (Array.isArray(screen[key]) && screen[key].length ? screen[key].map(String) : fallback);
  const maxTracks = ctx.defs.limits.maxTracks;

  // ---- head tools: which pattern, its length, grid, swing, the hidden-notes hint, the lane switch ----
  // Item 114: the picked pattern's name is the top bar's pattern picker (arrows, a click opens the
  // list of the song's patterns, right click its menu), without the New / Clone buttons.
  const picker = createPatternPicker('seq');
  const chip = picker.el;
  chip.classList.add('seq-pattern-picker');
  // Item 66: a pattern is as long as what is in it (whole bars). The read-out says how long it is
  // now. Item 126: how far the grid goes is the end handle on the ruler (dragged to any beat), so
  // hits can be painted into the next beats and bars: the pattern grows to take them.
  const lenCaption = W.el('span', 'bar-caption', word('seq.length', 'Length'));
  const lenAuto = W.el('span', 'seq-len-auto');
  lenAuto.dataset.hint = 'seq.len';
  const gridCaption = W.el('span', 'bar-caption', 'Grid');
  const gridBox = W.createChoice({
    def: { id: 'grid', name: 'Grid', kind: 'choice', min: 0, max: SEQ_GRIDS.length - 1, choices: SEQ_GRIDS.map((g) => g.label) },
    // Item 111: the arrows step it; a click on the value drops the list of every grid.
    scope: 'seq', list: true, width: '3.9rem',
  });
  gridBox.el.classList.add('seq-grid-box');
  gridBox.el.dataset.hint = 'How fine the steps are shown and painted: 16ths, 32nds or triplets (T). The notes stay where they are; a note between the shown steps is drawn later in its cell.';
  const swingCaption = W.el('span', 'bar-caption', 'Swing');
  const swing = W.createFader({
    def: { id: 'swing', name: 'Swing', kind: 'number', min: 0, max: 1, default: 0, curve: 'lin', unit: '%' },
    scope: 'song', orient: 'h', label: 'Swing',
  });
  swing.el.classList.add('seq-swing');
  swing.el.dataset.hint = 'Swing for the whole song: how late every second 16th plays. Each instrument takes a share of it (its menu).';
  const hiddenHint = W.el('span', 'seq-hidden-hint');
  hiddenHint.dataset.hint = 'These notes sit after the end of the pattern (or of their row). They are kept in the song, but not shown and not played. Change a note of the pattern (it then grows to hold them) or make the row longer to get them back.';
  // The hint is also the room between the tools and the Lane button: it is always there (empty when
  // no note is hidden), so its words never move anything (item 51).
  const laneBtn = button('pill-btn seq-lane-btn', 'Lane', ACTION_SEQ_LANE_TOGGLE, 'Show or hide the lane under the steps (velocity, pitch)');
  // Item 74: Compact (the same switch as the Playlist's): its words are in data/hints.json.
  const compactBtn = button('pill-btn compact-btn', 'Compact', ACTION_COMPACT_TOGGLE);
  // Item 91: the tools in shaded clusters, as in the top bar: how long the pattern is, how its time
  // is cut (grid and swing), and the view switches.
  const tools = [chip, W.toolCluster([lenCaption, lenAuto]), W.toolCluster([gridCaption, gridBox.el, swingCaption, swing.el]),
    hiddenHint, W.toolCluster([laneBtn, compactBtn], 'tool-cluster-end')];

  // ---- body ----
  const body = W.el('div', 'seq');
  // No browser menu anywhere in the sequencer: right click rubs out or opens the tools.
  body.dataset.noMenu = '1';
  // A sound dragged from the browser and dropped anywhere here that is not an instrument: a new instrument.
  body.dataset.dropZone = 'sequencer';
  const scroll = W.el('div', 'seq-scroll');
  const inner = W.el('div', 'seq-inner');
  const corner = W.el('div', 'seq-corner');
  const where = W.el('span', 'seq-where');
  where.dataset.hint = 'Bar . beat . step under the pointer';
  corner.append(W.el('span', 'seq-corner-caption', 'Instruments'), where);
  const rulerWrap = W.el('div', 'seq-rulerwrap');
  const names = W.el('div', 'seq-names');
  const gridWrap = W.el('div', 'seq-gridwrap');
  /** @type {Row[]} */
  let rows = [];
  /** 16th steps the picked pattern shows, and the same in ticks. */
  let steps = 16;
  let total = 16 * TICKS_PER_STEP;
  /** Item 126: the picked pattern's length in 16th steps (where the end handle sits), and its length
   *  set by hand (0 = Auto). */
  let patSteps = 16;
  let patFixed = 0;
  /** Ticks per shown step, px per shown step, px per tick. */
  let grid = TICKS_PER_STEP;
  let cellW = 20;
  let ppt = 20 / TICKS_PER_STEP;
  let namesW = 0;
  /** Item 60: the width the empty rows' words may take (the grid on show), and the last line's words in lines. */
  let textRoom = 200;
  /** @type {string[]} */
  let newLines = [];
  /** @type {Song|null} */
  let shownSong = null;
  /** @type {UiState|null} */
  let shownUi = null;
  /** @type {Map<string, TrackInfo>} */
  let info = new Map();

  const ruler = W.createSharpCanvas('seq-ruler', (c, w, h) => drawRuler(c, w, h));
  const rulerMarker = W.el('div', 'play-marker seq-marker seq-marker-ruler');
  rulerMarker.hidden = true;
  // Item 126: the end handle: drag it to show as many beats as you like (seqRulerHandler).
  const endHandle = W.el('div', 'seq-end-handle');
  endHandle.dataset.hint = 'seq.end';
  rulerWrap.append(ruler.canvas, rulerMarker, endHandle);

  const sharp = W.createSharpCanvas('seq-canvas', (c, w, h) => draw(c, w, h));
  const hoverBox = W.el('div', 'seq-hover');
  hoverBox.hidden = true;
  const marker = W.el('div', 'play-marker seq-marker');
  marker.hidden = true;
  const others = createPresenceLayer();
  // While a sound is dragged, each instrument's rows are a place to drop it (see drawDrop).
  const dropZones = W.el('div', 'seq-drop-zones');
  sharp.canvas.dataset.hint = 'seq.grid';
  ruler.canvas.dataset.hint = 'seq.ruler';
  gridWrap.append(sharp.canvas, hoverBox, marker, others.el, dropZones);

  const lane = createSeqLane();
  const menu = createSeqMenu(screen);
  // The menu of an instrument's mixer number box.
  const routeMenu = createRouteMenu();
  const mixers = ctx.defs.limits.mixerTracks;
  // Three bands, each a row of "stays put at the left" + "scrolls sideways": the top band also
  // stays at the top and the bottom band at the bottom of the scrolling area.
  const top = W.el('div', 'seq-band seq-band-top');
  top.append(corner, rulerWrap);
  const mid = W.el('div', 'seq-band seq-band-mid');
  // Where a dragged sound would land: a lit band over the names and the grid.
  const dropMark = W.el('div', 'seq-drop-mark');
  dropMark.hidden = true;
  const dropText = W.el('span', 'seq-drop-text');
  dropMark.append(dropText);
  mid.append(names, gridWrap, dropMark);
  const bottom = W.el('div', 'seq-band seq-band-bottom');
  bottom.append(lane.head, lane.wrap);
  inner.append(top, mid, bottom);
  scroll.append(inner);
  // Item 112: the scroll strip above the ruler (the same as the Playlist's and the Piano roll's), in
  // place of the browser's scroll bar at the bottom that nobody found. It starts where the grid does.
  const strip = W.createScrollStrip('seq');
  body.append(strip.el, scroll, menu.el, routeMenu.el);
  let stripMargins = '';
  /** The last scroll ask of uiState that was carried out (seqScrollAsk). */
  let askDone = 0;
  /** Shows where the grid is scrolled on the strip, and tells appSeq.js. @returns {void} */
  function syncStrip() {
    const bar = Math.max(0, scroll.offsetWidth - scroll.clientWidth);
    const m = Math.round(namesW) + '|' + bar;
    if (m !== stripMargins) {
      stripMargins = m;
      strip.el.style.marginLeft = Math.round(namesW) + 'px';
      strip.el.style.marginRight = bar + 'px';
    }
    seqViewport.scrollX = scroll.scrollLeft;
    seqViewport.visible = Math.max(1, scroll.clientWidth - namesW);
    seqViewport.total = Math.max(seqViewport.visible, scroll.scrollWidth - namesW);
    strip.update({ start: seqViewport.scrollX, visible: seqViewport.visible, total: seqViewport.total });
  }
  scroll.addEventListener('scroll', syncStrip, { passive: true });
  new ResizeObserver(syncStrip).observe(scroll);

  /**
   * @param {Track} t
   * @param {number} pitch
   * @returns {string} what the row is called
   */
  function rowName(t, pitch) {
    if (t.kind !== 'drums') return noteName(pitch);
    const pad = pitch - DRUM_BASE_PITCH;
    // The name the player gave the pad, else the bank sound or the drum it plays.
    return pads[pad] ? padName(t, ctx.defs, pad, shownSong || undefined) : 'Pad ' + (pad + 1);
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

  /**
   * The row with step buttons for a track and a pitch (a step row, or the instrument's own line).
   * @param {string} trackId
   * @param {number} pitch
   * @returns {Row|null}
   */
  function stepRow(trackId, pitch) {
    return rows.find((q) => q.steps && q.trackId === trackId && q.pitch === pitch) || null;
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
    // Every other beat a shade lighter, like the steps' two tones under it (item 67).
    c.fillStyle = W.token('--seq-ruler-alt');
    for (let t = BEAT_TICKS; t < total; t += BEAT_TICKS * 2) c.fillRect(Math.round(t * ppt), 0, Math.round(Math.min(BEAT_TICKS, total - t) * ppt), h);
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
      offEdge: W.token('--seq-step-edge'), litEdge: W.token('--seq-step-lit-edge'), stepH: W.tokenNumber('--seq-step-h', 0.68),
      gap: W.tokenPx('--seq-step-gap', 2), gapX: W.tokenPx('--seq-step-gap-x', 1), ratio: W.tokenNumber('--seq-step-ratio', 0.6),
      radius: W.tokenPx('--seq-step-radius', 2),
      onBase: W.tokenNumber('--seq-step-on-base', 0.42), quiet: W.tokenNumber('--seq-quiet-alpha', 0.4),
      ghost: W.tokenNumber('--seq-ghost-alpha', 0.3), cut: W.token('--seq-step-cut'),
      stripe: W.tokenPx('--seq-chance-stripe', 4),
    };
    const gridW = total * ppt;
    const picked = pickedRow(song, ui);
    const hv = ui.seqHover;
    const fontPx = Math.round(W.tokenPx('--seq-ruler-font', 11));
    const font = W.token('--font-ui');
    // The even spread being set in the row menu, shown on its row before it is applied.
    const m = ui.seqMenu && ui.seqMenu.pitch >= 0 && ui.seqMenu.page === 'euclid' ? ui.seqMenu : null;

    for (const r of rows) {
      if (r.kind === 'new') {
        // The last line: where a new instrument goes.
        c.fillStyle = W.token('--seq-new-row');
        c.fillRect(0, r.y, w, r.h);
        c.fillStyle = W.token('--text-3');
        c.font = '500 ' + fontPx + 'px ' + font;
        c.textBaseline = 'middle';
        const lineH = Math.round(fontPx * 1.35);
        const top = r.y + r.h / 2 - ((newLines.length - 1) * lineH) / 2;
        newLines.forEach((line, i) => c.fillText(line, 10, top + i * lineH));
        continue;
      }
      const t = song.tracks[r.trackId];
      const ti = info.get(r.trackId);
      if (!t || !ti) continue;
      const color = W.token('--track-' + t.color);
      if (r.steps) {
        drawStepRow(c, r, t, ti, color, look, picked, hv, m, ui, gridW);
        if (r.kind === 'track') { c.fillStyle = W.token('--seq-row-line'); c.fillRect(0, r.y + r.h - 1, w, 1); }
        continue;
      }
      c.fillStyle = W.token('--seq-track-row');
      c.fillRect(0, r.y, w, r.h);
      if (r.kind === 'add') continue;
      c.fillStyle = W.token('--seq-row-line');
      c.fillRect(0, r.y + r.h - 1, w, 1);
      // An instrument's own line without step buttons. Opened into rows: nothing to add here (a
      // click folds it, item 127). Else a picture of its notes (a kit's: a click opens the kit).
      if (ti.open) continue;
      c.fillStyle = W.token('--seq-picture-bg');
      box(c, 2, r.y + 3, gridW - 4, r.h - 7, look.radius);
      c.fill();
      c.strokeStyle = W.token('--seq-picture-line');
      c.lineWidth = 1;
      box(c, 2.5, r.y + 3.5, gridW - 5, r.h - 8, look.radius);
      c.stroke();
      if (ti.pattern && ti.count) {
        c.globalAlpha = ti.quiet ? look.quiet : 1;
        drawNotesPicture(c, ti.pattern, { x: 5, y: r.y + 6, w: gridW - 10, h: r.h - 13 }, steps, color, t.kind === 'drums', pads.length);
        c.globalAlpha = 1;
      } else {
        c.fillStyle = W.token('--text-3');
        c.font = '500 ' + fontPx + 'px ' + font;
        c.textBaseline = 'middle';
        // Item 60: the longest way of saying it that fits the grid on show, whole.
        const said = t.kind === 'drums'
          ? ways('seq.noHits', ['No hits in this pattern yet. Click here to open the kit and paint steps.', 'No hits yet'])
          : ways('seq.clickRoll', ['No notes yet. The piano roll button by the name writes them.', 'Piano roll']);
        c.fillText(fitting(c, said, Math.min(textRoom, gridW - 16)), 10, r.y + r.h / 2);
      }
    }
    // Beat lines (faint) and bar lines (strong) over everything, in the gutter between two steps:
    // with the steps' two tones they make every beat and bar readable at a glance (item 67).
    const barW = W.tokenPx('--seq-bar-line-w', 2);
    const last = rows.length ? rows[rows.length - 1] : null;
    const linesEnd = last && last.kind === 'new' ? last.y : h;
    c.fillStyle = W.token('--seq-beat-line');
    for (let t = BEAT_TICKS; t < total; t += BEAT_TICKS) if (t % BAR_TICKS !== 0) c.fillRect(Math.round(t * ppt), 0, 1, linesEnd);
    c.fillStyle = W.token('--seq-bar-line');
    for (let t = BAR_TICKS; t < total; t += BAR_TICKS) c.fillRect(Math.round(t * ppt) - Math.floor(barW / 2), 0, barW, linesEnd);
  }

  /**
   * One row of step buttons: a drum's row, a synth's row for one key, or a synth's own line.
   * @param {CanvasRenderingContext2D} c
   * @param {Row} r
   * @param {Track} t
   * @param {TrackInfo} ti
   * @param {string} color
   * @param {any} look
   * @param {{trackId: string, pitch: number}|null} picked
   * @param {any} hv        uiState.seqHover
   * @param {any} m         the open row menu while it shows the even spread, else null
   * @param {UiState} ui
   * @param {number} gridW
   * @returns {void}
   */
  function drawStepRow(c, r, t, ti, color, look, picked, hv, m, ui, gridW) {
    const cells = Math.ceil(total / grid);
    // The row behind the steps: every other beat a shade lighter.
    const ri = rowInfo(ti, r.pitch);
    for (let b = 0; b * BEAT_TICKS < total; b++) {
      c.fillStyle = b % 2 ? look.beatB : look.beatA;
      c.fillRect(b * BEAT_TICKS * ppt, r.y, Math.min(BEAT_TICKS, total - b * BEAT_TICKS) * ppt, r.h);
    }
    const isPicked = !!picked && picked.trackId === t.id && picked.pitch === r.pitch;
    if (isPicked) { c.fillStyle = W.token('--seq-row-picked'); c.fillRect(0, r.y, gridW, r.h); }
    // Item 76: each step stands up (taller than it is wide), centred in its row; on a tall line it
    // is made shorter rather than thinner than the theme's ratio.
    const sw = cellW - look.gapX * 2;
    const sh = Math.max(4, Math.min(Math.round((r.h - look.gap * 2) * look.stepH), Math.round(sw / Math.max(0.1, look.ratio))));
    const y = r.y + Math.round((r.h - sh) / 2);
    // Off steps: two tones that take turns every beat (4 steps of 1/16), so the beats read at a
    // glance; a thin light edge on top. Past the pattern's own end, and past the row's own length
    // (where the ghosts go), one faint tone.
    for (let col = 0; col < cells; col++) {
      const tick = col * grid;
      const out = tick >= ti.own || tick >= ri.limit;
      c.fillStyle = out ? look.outside : (Math.floor(tick / BEAT_TICKS) % 2 ? look.offB : look.offA);
      box(c, col * cellW + look.gapX, y, sw, sh, look.radius);
      c.fill();
      if (!out) { c.fillStyle = look.offEdge; c.fillRect(col * cellW + look.gapX + 1, y, sw - 2, 1); }
    }
    const previewing = !!m && m.trackId === t.id && m.pitch === r.pitch;
    // Hits, each where it really starts; then, for a row with its own length, faint copies of
    // them all the way to the end of the pattern: what will play there.
    for (const n of ri.notes) {
      if (n.start >= ri.limit) continue;
      const strength = (ti.quiet || n.start >= ti.own ? look.quiet : 1) * (previewing ? 0.45 : 1);
      drawHit(c, n, n.start, y, sh, color, strength, look, playsKeys(t.kind));
      if (ri.looped) for (let at = n.start + ri.limit; at < total; at += ri.limit) drawHit(c, n, at, y, sh, color, strength * look.ghost, look, false);
    }
    if (previewing) {
      const span = euclidSpan(ui.seqEuclid.span, Math.ceil(ri.limit / grid));
      const spread = evenSpread(Math.min(span, ui.seqEuclid.hits), span, ui.seqEuclid.rotate);
      c.strokeStyle = W.token('--seq-preview');
      c.lineWidth = 2;
      for (let col = 0; col * grid < ri.limit; col++) {
        if (!spread[col % span]) continue;
        box(c, col * cellW + look.gapX + 1, y + 1, sw - 2, sh - 2, look.radius);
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
    let x = cx + look.gapX + late;
    let sw = cellW - look.gapX * 2 - late;
    if (sw < MIN_HIT) { sw = MIN_HIT; x = cx + cellW - look.gapX - MIN_HIT; }
    // Item 110: a note muted in the piano roll is drawn grey here too (kept, never played).
    if (n.mute) color = W.token('--roll-note-muted');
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
      const end = Math.min(total, at + n.length) * ppt - look.gapX;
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
    // Lit: a bright edge along its top, so an on step reads at once, also a soft one (item 67).
    c.fillStyle = look.litEdge;
    c.fillRect(x + 1, y + 1, Math.max(0, sw - 2), 1);
    c.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- layout

  /**
   * Works out the rows (every instrument, and the rows of open ones) in px, and what each
   * instrument holds in the picked pattern.
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function layout(song, ui) {
    // A step is as wide as the theme says, but in a narrow pane it gets narrower (down to the
    // theme's smallest), so a whole bar of 16ths stays in view next to the names.
    const widest = Math.round(W.tokenPx('--seq-cell-w', 18));
    const narrowest = Math.min(widest, Math.round(W.tokenPx('--seq-cell-min-w', 14)));
    // The names column's width: the theme's own for Compact on or off (item 74).
    const room = scroll.clientWidth - Math.round(W.tokenPx(ui.compact ? '--seq-names-w-compact' : '--seq-names-w', 200)) - END_PAD - SCROLLBAR;
    cellW = room > 0 ? Math.max(narrowest, Math.min(widest, Math.floor(room / 16))) : widest;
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
      const open = t.kind === 'drums' ? ui.seqKitOpen.has(id) : ui.seqOpen.has(id);
      // A synth that is not opened into rows paints steps on its own line, while its part is plain steps.
      const line = playsKeys(t.kind) && !open ? synthLine(p) : { steps: false, pitch: -1 };
      /** @type {TrackInfo} */
      const ti = {
        pattern: p, own: p ? p.lengthSteps * TICKS_PER_STEP : total, byPitch: notesByPitch(p), rows: new Map(), hidden: 0,
        quiet: t.mute || (anySolo && !t.solo), open, steps: line.steps, stepPitch: line.pitch,
        count: p ? Object.keys(p.notes).length : 0, top: y, bottom: y,
      };
      info.set(id, ti);
      for (const pitch of ti.byPitch.keys()) ti.hidden += rowInfo(ti, pitch).hidden;
      rows.push({ trackId: id, kind: 'track', steps: line.steps, pitch: line.steps ? line.pitch : -1, y, h: tr });
      y += tr;
      if (open) {
        const pitches = t.kind === 'drums' ? pads.map((_, i) => DRUM_BASE_PITCH + i) : synthRows(song, ui, id);
        for (const pitch of pitches) { rows.push({ trackId: id, kind: 'row', steps: true, pitch, y, h: pr }); y += pr; }
        if (playsKeys(t.kind)) { rows.push({ trackId: id, kind: 'add', steps: false, pitch: -1, y, h: pr + 4 }); y += pr + 4; }
      }
      ti.bottom = y;
    }
    // The last line: add an instrument. Its words wrap within the part of the grid on show, and the
    // line grows to hold them (item 60), so they read whole in a narrow window. Only the window's
    // width changes it, never an edit.
    const fontPx = Math.round(W.tokenPx('--seq-ruler-font', 11));
    measurer.font = '500 ' + fontPx + 'px ' + W.token('--font-ui');
    textRoom = Math.max(40, Math.min(room > 0 ? room : 1e6, Math.ceil(total * ppt) + END_PAD) - 16);
    newLines = wrapWords(measurer, word('seq.newRow', 'Drag a sound from the browser to here for a new instrument, or onto an instrument to change its sound.'), textRoom);
    const lineH = Math.round(fontPx * 1.35);
    const nh = Math.max(Math.round(W.tokenPx('--seq-row-new-h', 26)), newLines.length * lineH + 8);
    rows.push({ trackId: '', kind: 'new', steps: false, pitch: -1, y, h: nh });
    const rowsEnd = y;
    y += nh;
    const width = Math.ceil(total * ppt) + END_PAD + 'px';
    sharp.canvas.style.width = width;
    sharp.canvas.style.height = Math.max(1, y) + 'px';
    // The play marker and the lines it crosses end with the last instrument.
    marker.style.height = Math.max(1, rowsEnd) + 'px';
    ruler.canvas.style.width = width;
    // Item 126: the handle sits at the pattern's end (the grid may go further: notes past it).
    endHandle.style.left = Math.round(patSteps * TICKS_PER_STEP * ppt) + 'px';
  }

  /**
   * Item 126: what is under (x, y) on the ruler: its end handle, or elsewhere.
   * @param {number} x
   * @param {number} y
   * @returns {import('../input/surfaces/sequencer.js').SeqRulerHit}
   */
  function rulerHit(x, y) {
    const endX = patSteps * TICKS_PER_STEP * ppt;
    const grab = W.tokenPx('--seq-end-grab', 7);
    return { part: x >= endX - grab && x <= endX + END_PAD ? 'end' : 'none', at: x / ppt / TICKS_PER_STEP, length: patSteps, fixed: patFixed };
  }

  /**
   * Item 126: the LENGTH read-out: "Auto · 1 bar" while the pattern is as long as what is in it,
   * else the length set by hand: "3 beats", "2 bars", "2.5 bars", "13 steps".
   * @param {number} len   16th steps
   * @param {boolean} fixed
   * @returns {string}
   */
  function lengthText(len, fixed) {
    const unit = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many) => n + ' ' + (n === 1 ? word('seq.' + one, one) : word('seq.' + many, many));
    if (!fixed) return word('seq.auto', 'Auto') + ' · ' + unit(Math.max(1, Math.round(len / 16)), 'bar', 'bars');
    if (len % 16 === 0) return unit(len / 16, 'bar', 'bars');
    if (len % 4 !== 0) return len + ' ' + word('seq.steps', 'steps');
    if (len < 16) return unit(len / 4, 'beat', 'beats');
    return String(Math.round((len / 16) * 100) / 100) + ' ' + word('seq.bars', 'bars');
  }

  /** The names column, rebuilt only when what it shows changed. */
  let namesKey = '';
  /** The pitch steppers of the "add row" lines, by track id. */
  /** @type {Map<string, {el: HTMLElement, update: (state: {value: number}) => void}>} */
  let addBoxes = new Map();
  /** The knobs and switches of every instrument's line, by track id. */
  /** @type {Map<string, LineControls>} */
  let controls = new Map();
  /** The buttons of the last line. */
  /** @type {HTMLButtonElement[]} */
  let addButtons = [];

  /**
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function drawNames(song, ui) {
    const picked = pickedRow(song, ui);
    const key = JSON.stringify([picked, ui.seqMenu && [ui.seqMenu.trackId, ui.seqMenu.pitch], ui.fileHover, ui.ownSounds.busy, song.trackOrder.map((id) => {
      const t = song.tracks[id];
      const ti = /** @type {TrackInfo} */ (info.get(id));
      const m = trackMark(ui, t, ctx.defs);
      return [id, t.name, t.color, t.kind, t.swing, ti.open, ti.hidden, ti.quiet, ti.steps, ti.stepPitch, ti.count > 0, m ? m.short + m.pads : ''];
    }), rows.map((r) => {
      if (!r.trackId || r.kind !== 'row') return r.kind + r.h;
      const ri = rowInfo(/** @type {TrackInfo} */ (info.get(r.trackId)), r.pitch);
      // The name is in the key too: a drum pad can be renamed or set to another drum, or a sound.
      const rt = song.tracks[r.trackId];
      const pm = rt.kind === 'drums' ? soundMark(ui, padSoundOf(rt, ctx.defs, r.pitch - DRUM_BASE_PITCH)) : null;
      return [r.pitch, r.h, ri.hidden, ri.looped ? ri.limit : 0, rowName(rt, r.pitch), rt.kind === 'drums' ? padIcon(rt, ctx.defs, r.pitch - DRUM_BASE_PITCH) : '', pm ? pm.short : ''];
    })]);
    if (key !== namesKey) {
      namesKey = key;
      names.replaceChildren();
      addBoxes = new Map();
      controls = new Map();
      addButtons = [];
      for (const r of rows) names.append(nameLine(song, ui, r, picked));
      // The places a dragged sound can be dropped on an instrument: its line and the rows under it,
      // and each pad row of an open kit on its own (a pad can play a sound of the bank).
      const zones = song.trackOrder.map((id) => {
        const ti = /** @type {TrackInfo} */ (info.get(id));
        const z = W.el('div', 'seq-drop-zone');
        z.dataset.dropZone = 'seq:' + id;
        z.style.top = ti.top + 'px';
        z.style.height = ti.bottom - ti.top + 'px';
        return z;
      });
      for (const r of rows) {
        const rt = r.trackId ? song.tracks[r.trackId] : null;
        if (!rt || rt.kind !== 'drums' || r.kind !== 'row') continue;
        const z = W.el('div', 'seq-drop-zone');
        z.dataset.dropZone = 'pad:' + rt.id + ':' + (r.pitch - DRUM_BASE_PITCH);
        z.style.top = r.y + 'px';
        z.style.height = r.h + 'px';
        zones.push(z);
      }
      dropZones.replaceChildren(...zones);
    }
    for (const [id, boxEl] of addBoxes) boxEl.update({ value: addRowPitch(song, ui, id) });
    drawControls(song, ui);
  }

  /**
   * Sets the lights, the knobs and the picked mark of every instrument's line, in place.
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function drawControls(song, ui) {
    for (const [id, c] of controls) {
      const t = song.tracks[id];
      if (!t) continue;
      const scope = 'track:' + id;
      c.mute.update({ value: t.mute ? 1 : 0 });
      c.solo.update({ value: t.solo ? 1 : 0 });
      c.volume.update({ value: t.volume, active: ui.activeKey === scope + '|volume' });
      c.pan.update({ value: t.pan, active: ui.activeKey === scope + '|pan' });
      c.volume.el.dataset.hint = t.name + '’s own volume: ' + W.formatValue(t.volume, VOLUME, { gainDb: true }) + '. It comes before its mixer track’s fader. Drag up or down; double-click for the start value.';
      c.pan.el.dataset.hint = t.name + '’s own pan: ' + W.formatValue(t.pan, PAN) + '. It comes before its mixer track’s pan. Drag up or down; double-click for the centre.';
      c.mix.update(song, ui, id);
      c.mute.el.dataset.hint = t.mute ? t.name + ' is muted. Click to hear it again.' : 'Lit: ' + t.name + ' plays. Click to mute it.';
      W.setClass(c.line, 'is-selected', ui.selectedTrack === id);
      W.setClass(c.line, 'is-muted', t.mute);
      // The name is lit while the instrument's window is open.
      const open = instWindowOf(ui.win, id) !== '';
      W.setClass(c.name, 'is-open', open);
      const say = t.name + (t.kind === 'sampler' ? ' (a sampler)' : '') + (open ? ': its window is open; click to bring it to the front.' : ': click to open this instrument.') + ' Right click for its menu.';
      if (c.name.dataset.hint !== say) { c.name.dataset.hint = say; c.name.setAttribute('aria-label', say); }
      // Friends who have this instrument picked: a dot in each one's colour.
      const here = [...ui.presence.values()].filter((pr) => pr.p && pr.p.sel === id);
      const fk = here.map((pr) => pr.color + pr.name).join('|');
      if (fk !== c.friendsKey) {
        c.friendsKey = fk;
        c.friends.replaceChildren(...here.map((pr) => {
          const d = W.el('span', 'friend-dot');
          d.style.setProperty('--player-color', 'var(--track-' + pr.color + ')');
          d.dataset.hint = pr.name + ' is on this instrument';
          return d;
        }));
        W.setClass(c.name, 'has-friends', here.length > 0);
      }
    }
    const full = song.trackOrder.length >= maxTracks;
    for (const b of addButtons) b.disabled = full;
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
    const row = W.el('div', 'seq-name seq-name-' + r.kind);
    row.style.height = r.h + 'px';
    if (r.kind === 'new') {
      // The last line: add an instrument.
      const addSynth = button('pill-btn seq-new-btn', '+ Synth', ACTION_TRACK_ADD, 'Add a synth instrument');
      addSynth.dataset.kind = 'synth';
      const addDrums = button('pill-btn seq-new-btn', '+ Drums', ACTION_TRACK_ADD, 'Add a drum kit');
      addDrums.dataset.kind = 'drums';
      const addSampler = button('pill-btn seq-new-btn', '+ Sampler', ACTION_TRACK_ADD, 'Add a sampler: one sound you shape, played across the keys');
      addSampler.dataset.kind = 'sampler';
      addButtons = [addSynth, addDrums, addSampler];
      const count = W.el('span', 'seq-new-count', song.trackOrder.length + ' / ' + maxTracks);
      count.dataset.hint = song.trackOrder.length + ' of at most ' + maxTracks + ' instruments';
      row.append(addSynth, addDrums, addSampler, count);
      // A sound file from the PC dropped here: a new sampler with it.
      takesFile(row, 'seq-new', '', '-1');
      W.setClass(row, 'is-file-over', ui.fileHover === 'seq-new');
      return row;
    }
    const t = song.tracks[r.trackId];
    const ti = /** @type {TrackInfo} */ (info.get(r.trackId));
    row.style.setProperty('--track-color', 'var(--track-' + t.color + ')');
    // A sound dropped on any line of an instrument lands on that instrument.
    row.dataset.dropZone = 'seq:' + t.id;
    const menuOpen = !!ui.seqMenu && ui.seqMenu.trackId === t.id && (ui.seqMenu.pitch === r.pitch || (r.kind === 'track' && ui.seqMenu.pitch === ti.stepPitch && ti.steps));

    if (r.kind === 'track') {
      row.dataset.action = ACTION_TRACK_SELECT;
      row.dataset.id = t.id;
      // Right click on the instrument's line opens its own menu.
      row.dataset.context = ACTION_SEQ_MENU;
      row.dataset.track = t.id;
      row.dataset.pitch = '-1';
      W.setClass(row, 'is-menu', menuOpen);
      W.setClass(row, 'is-quiet', ti.quiet);
      W.setClass(row, 'has-notes', ti.count > 0);
      // The controls at the left are one block of a fixed width, so the names of all lines (and the
      // drum names under a kit) start in one column.
      const ctl = W.el('span', 'seq-ctl');
      // The arrow: a drum kit folds to one line and opens into a row per drum. A synth has it
      // only while it is opened into step rows (its menu opens it).
      if (t.kind === 'drums' || ti.open) {
        const fold = button('icon-btn seq-fold', ti.open ? '▾' : '▸', ACTION_SEQ_FOLD, ti.open ? (t.kind === 'drums' ? 'Fold the kit to one line' : 'Fold the step rows') : 'Open the kit: a row for every drum');
        fold.dataset.id = t.id;
        ctl.append(fold);
      } else ctl.append(W.el('span', 'seq-fold-space'));
      const scope = 'track:' + t.id;
      const mute = W.createToggle({ def: MUTE, scope, look: 'square', tone: 'mute', label: 'Mute' });
      mute.el.classList.add('seq-light');
      const solo = W.createToggle({ def: SOLO, scope, look: 'square', tone: 'solo', label: 'Solo' });
      solo.el.dataset.hint = 'Solo: hear only ' + t.name + ' (Ctrl + click adds it to the solos)';
      const volume = W.createKnob({ def: VOLUME, scope, size: 'sm', label: 'Volume' });
      volume.el.classList.add('seq-knob');
      const pan = W.createKnob({ def: PAN, scope, size: 'sm', label: 'Pan' });
      pan.el.classList.add('seq-knob');
      // A right click on them opens the control menu (its "Automate" makes an automation clip; item 58).
      volume.el.dataset.controlMenu = 'desk';
      pan.el.dataset.controlMenu = 'desk';
      // The mixer track it plays into.
      const mixSlot = W.el('span', 'seq-mix-slot');
      const mix = createMixBox({ mixers, from: 'seq', compact: true });
      mixSlot.append(mix.el);
      const name = button('seq-track-name', '', ACTION_INSTRUMENT_OPEN, t.name + (t.kind === 'sampler' ? ' (a sampler)' : '') + ': click to open this instrument. Right click for its menu.');
      name.dataset.id = t.id;
      // The text in a span of its own, so it is cut short with "..." beside the meter and the dots.
      name.append(W.el('span', 'seq-track-name-text', t.name));
      // How loud it plays now: a thin line along the foot of the name.
      const meter = W.createMeter({ channels: 1, orient: 'h' });
      meter.el.classList.add('seq-meter');
      // Friends on this instrument: dots at the right end of the name.
      const friends = W.el('span', 'seq-friends');
      name.append(meter.el, friends);
      // Item 83: every line carries the symbol of its kind just before its name (a wave for a synth, a
      // pad for a drum kit, a wave between marks for a sampler), so the kinds are told apart at a
      // glance. (A sampler's symbol used to sit in the arrow's place; it moved here.)
      name.prepend(kindIcon(t.kind, 'seq-kind-icon'));
      W.setClass(row, 'is-sampler', t.kind === 'sampler');
      ctl.append(mute.el, solo.el, volume.el, pan.el, mixSlot);
      // Item 115: the select strip: a click only makes this the instrument the keyboard plays (and
      // lights it); it opens nothing.
      const pick = button('seq-select', '', ACTION_TRACK_SELECT, 'Pick ' + t.name + ' to play it on the keyboard (opens nothing)');
      pick.dataset.id = t.id;
      row.append(pick, ctl, name);
      controls.set(t.id, { line: row, mute, solo, volume, pan, mix, name, meter, friends, friendsKey: '' });
      // Players' own sounds: the "no sound here" mark (or how far it has come), a file being read,
      // and a sound file from the PC dropped here (a sampler's sound, or a kit's picked pad).
      lineMarks(row, ui, t, t.kind === 'sampler' ? 'smp:' + t.id : 'pad:' + t.id + ':');
      if (t.kind === 'sampler' || t.kind === 'drums') {
        takesFile(row, 'seq:' + t.id, t.id, t.kind === 'drums' ? 'picked' : '-1');
        W.setClass(row, 'is-file-over', ui.fileHover === 'seq:' + t.id);
      }
      // Notes past the end of the pattern: kept, not shown. Say so on the instrument's own line
      // when its rows cannot (a folded kit, a synth's picture).
      if (ti.hidden && !ti.open) row.append(hiddenBadge(ti.hidden));
      if (t.swing < 1) {
        const share = W.el('span', 'seq-swing-badge', Math.round(t.swing * 100) + '%');
        share.dataset.hint = 'This instrument takes ' + Math.round(t.swing * 100) + '% of the song’s swing. Its menu changes it.';
        row.append(share);
      }
      const roll = button('icon-btn seq-roll-btn', '', ACTION_ROLL_OPEN, 'Piano roll: write ' + t.name + '’s notes for this pattern');
      roll.dataset.trackId = t.id;
      roll.append(rollIcon());
      const more = button('icon-btn seq-row-menu', '⋯', ACTION_SEQ_MENU, 'Menu for ' + t.name + ': piano roll, step tools, name, colour, swing, remove');
      more.dataset.track = t.id;
      more.dataset.pitch = '-1';
      row.append(roll, more);
      return row;
    }

    if (r.kind === 'add') {
      // A synth's last line while it is opened: pick a pitch, add a step row for it.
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
    W.setClass(row, 'is-black-key', playsKeys(t.kind) && name.includes('#'));
    // Right click anywhere on the row's name opens the row tools.
    row.dataset.context = ACTION_SEQ_MENU;
    row.dataset.track = t.id;
    row.dataset.pitch = String(r.pitch);
    // The full name in the tooltip, for a name cut short in a narrow column.
    const play = button('seq-pad-name', name, t.kind === 'drums' ? ACTION_PAD_PLAY : ACTION_SEQ_ROW_PLAY, name + ': click to hear it and pick the row. Right click for the row tools.');
    if (t.kind === 'drums') {
      const pad = r.pitch - DRUM_BASE_PITCH;
      play.dataset.pad = String(pad);
      // The drum's symbol (the sound symbol for a pad that plays a sound of the bank).
      const icon = padIcon(t, ctx.defs, pad);
      play.prepend(iconSvg(icon, 'seq-drum-icon'));
      W.setClass(row, 'has-sound', icon === 'sound');
      // A sound dropped on this row goes to this pad (from the browser, or a file from the PC).
      row.dataset.dropZone = 'pad:' + t.id + ':' + pad;
      takesFile(row, 'padrow:' + t.id + ':' + pad, t.id, String(pad));
      W.setClass(row, 'is-file-over', ui.fileHover === 'padrow:' + t.id + ':' + pad);
    }
    play.dataset.pitch = String(r.pitch);
    play.dataset.track = t.id;
    row.append(play);
    if (t.kind === 'drums') {
      const pad = r.pitch - DRUM_BASE_PITCH;
      padMark(row, ui, t, pad);
    }
    if (ri.looped) {
      const len = W.el('span', 'seq-len-badge', String(ri.limit / TICKS_PER_STEP));
      len.dataset.hint = 'This row loops every ' + ri.limit / TICKS_PER_STEP + ' steps, against the rest of the pattern. Drag its end marker, or use the row tools, to change it.';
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
   * The marks of players' own sounds on an instrument's line: a file being read for it, else the
   * "no sound here" mark (or how far the sound has come) with its words.
   * @param {HTMLElement} row
   * @param {UiState} ui
   * @param {Track} t
   * @param {string} place   the place key a load for this line has ('smp:<id>', or 'pad:<id>:' for any pad)
   * @returns {void}
   */
  function lineMarks(row, ui, t, place) {
    const busy = ui.ownSounds.busy;
    if (busy && (busy === place || (place.endsWith(':') && busy.startsWith(place)))) {
      const r = W.el('span', 'own-reading', 'Reading…');
      r.dataset.hint = 'Reading a sound file for ' + t.name;
      row.append(r);
      return;
    }
    const m = trackMark(ui, t, ctx.defs);
    if (!m) return;
    const mark = createMark('seq-own-mark', false);
    mark.set(t.kind === 'drums' && m.kind === 'missing' ? Object.assign({}, m, { short: m.pads === 1 ? '1 pad silent' : m.pads + ' pads silent' }) : m);
    row.append(mark.el);
    W.setClass(row, 'is-own-missing', m.kind === 'missing');
  }

  /**
   * The mark of a pad row whose loaded sound is not here (or on its way), or a file being read for it.
   * @param {HTMLElement} row
   * @param {UiState} ui
   * @param {Track} t
   * @param {number} pad
   * @returns {void}
   */
  function padMark(row, ui, t, pad) {
    if (ui.ownSounds.busy === 'pad:' + t.id + ':' + pad) {
      row.append(W.el('span', 'own-reading', 'Reading…'));
      return;
    }
    const m = soundMark(ui, padSoundOf(t, ctx.defs, pad));
    if (!m) return;
    const mark = createMark('seq-own-mark', false);
    mark.set(m);
    row.append(mark.el);
    W.setClass(row, 'is-own-missing', m.kind === 'missing');
  }

  /**
   * A small mark for notes that sit past the end of the pattern or of their row.
   * @param {number} n
   * @returns {HTMLElement}
   */
  function hiddenBadge(n) {
    const b = W.el('span', 'seq-hidden-badge', '+' + n);
    b.dataset.hint = n + (n === 1 ? ' note sits' : ' notes sit') + ' past the end: kept, but not shown and not played. Choose a longer pattern (Bars) or row to get ' + (n === 1 ? 'it' : 'them') + ' back.';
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
    if (!r.steps) {
      if (r.kind !== 'track' || x >= total * ppt) return none;
      // Item 127: a drum kit's folded line opens the kit (as its arrow does), and the line of an
      // opened kit or synth, over its rows, folds it again. A synth's picture of its notes does
      // nothing: only its piano roll button opens the piano roll.
      if (t.kind === 'drums' || ti.open) return Object.assign(none, { part: 'fold', trackId: t.id, on: ti.open });
      return Object.assign(none, { part: 'notes', trackId: t.id });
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
    const r = hv ? stepRow(hv.trackId, hv.pitch) : null;
    const onStep = !!r && !!hv && !hv.end;
    // Item 127: a line that opens or folds a kit (or a synth's rows) is lit whole under the pointer.
    const fold = hv && hv.strip && hv.strip !== 'notes' ? rows.find((q) => q.kind === 'track' && q.trackId === hv.trackId) || null : null;
    hoverBox.hidden = !onStep && !fold;
    W.setClass(hoverBox, 'is-line', !!fold);
    if (r && hv && onStep) {
      hoverBox.style.transform = 'translate(' + hv.col * cellW + 'px,' + r.y + 'px)';
      hoverBox.style.width = cellW + 'px';
      hoverBox.style.height = r.h + 'px';
    } else if (fold) {
      hoverBox.style.transform = 'translate(0px,' + fold.y + 'px)';
      hoverBox.style.width = Math.round(total * ppt) + 'px';
      hoverBox.style.height = fold.h + 'px';
    }
    // A row's end marker can be dragged sideways.
    sharp.canvas.style.cursor = hv && hv.end ? 'ew-resize' : fold ? 'pointer' : '';
    const col = onStep && hv ? hv.col : ui.seqLaneHover ? ui.seqLaneHover.step : -1;
    const tick = col * grid;
    W.setText(where, col >= 0 ? (Math.floor(tick / BAR_TICKS) + 1) + '.' + (Math.floor((tick % BAR_TICKS) / BEAT_TICKS) + 1) + '.' + (Math.floor((tick % BEAT_TICKS) / grid) + 1) : '');
    // The lane lights the bar of the step pointed at, on the lane itself or on the picked row above.
    const picked = shownSong ? pickedRow(shownSong, ui) : null;
    const onPicked = onStep && !!hv && !!picked && hv.trackId === picked.trackId && hv.pitch === picked.pitch;
    lane.hover(ui.seqLaneHover ? ui.seqLaneHover.step : hv && onPicked ? hv.col : null);
  }

  /**
   * Where a sound being dragged from the browser would land, lit: the instrument it would go on
   * (its line and its rows), or the last line for a new instrument.
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function drawDrop(song, ui) {
    const sd = ui.soundDrag;
    W.setClass(body, 'is-sound-drag', !!sd);
    const over = sd && typeof sd.over === 'string' ? sd.over : '';
    const here = over === 'sequencer' || over.startsWith('seq:') || over.startsWith('pad:');
    dropMark.hidden = !here;
    if (!sd || !here) return;
    // What the drop would do (the same answer app.js acts on): onto an instrument, onto one pad of
    // a kit, or a new instrument on the last line.
    const out = dropOutcome(song, ctx.defs, sd.sound, over);
    const ti = out && out.trackId ? info.get(out.trackId) : null;
    const padRow = out && out.act === 'pad' ? rows.find((q) => q.trackId === out.trackId && q.kind === 'row' && q.pitch === DRUM_BASE_PITCH + out.pad) : null;
    const onto = !!out && out.act !== 'new' && !!ti;
    const last = rows[rows.length - 1];
    const y = padRow ? padRow.y : onto && ti ? ti.top : last ? last.y : 0;
    const h = padRow ? padRow.h : onto && ti ? ti.bottom - ti.top : last ? last.h : 0;
    dropMark.style.top = y + 'px';
    dropMark.style.height = h + 'px';
    W.setClass(dropMark, 'is-new', !onto);
    W.setClass(dropMark, 'is-pad', !!padRow);
    W.setText(dropText, out ? out.text : '');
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
    surfaces: [{ name: 'sequencer', element: sharp.canvas, hit }, { name: 'seqRuler', element: rulerWrap, hit: rulerHit }, lane.surface, strip.surface],
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    update(song, ui) {
      shownSong = song;
      shownUi = ui;
      steps = shownStepsAt(song, ui);
      const pat = song.patterns[ui.patternId] || null;
      picker.update(song, ui);
      patSteps = pat ? pat.lengthSteps : steps;
      patFixed = pat && typeof pat.fixedSteps === 'number' ? pat.fixedSteps : 0;
      W.setText(lenAuto, lengthText(patSteps, patFixed > 0));
      W.setClass(body, 'is-compact', !!ui.compact);
      W.setClass(compactBtn, 'is-on', !!ui.compact);
      compactBtn.setAttribute('aria-pressed', ui.compact ? 'true' : 'false');
      layout(song, ui);
      gridBox.update({ value: Math.max(0, SEQ_GRIDS.findIndex((g) => g.id === grid)), open: ui.openChoice === 'seq|grid' });
      swing.update({ value: song.swing || 0, active: ui.activeKey === 'song|swing' });
      drawNames(song, ui);
      namesW = names.getBoundingClientRect().width;
      // Item 112: a scroll strip drag or a sideways wheel asked for a place.
      if (ui.seqScrollAsk !== askDone) {
        askDone = ui.seqScrollAsk;
        scroll.scrollLeft = ui.seqScrollX;
      }
      syncStrip();

      // Notes past the end of the pattern or of their row: a plain hint, so nothing is lost without a word.
      let hidden = 0;
      for (const ti of info.values()) hidden += ti.hidden;
      W.setText(hiddenHint, hidden ? hidden + (hidden === 1 ? ' note' : ' notes') + ' hidden past the end' : '');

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
        // A synth's own line is called by the instrument and the key its steps play.
        const laneName = t && picked ? (playsKeys(t.kind) && ti && ti.steps ? t.name + ' · ' + noteName(picked.pitch) : rowName(t, picked.pitch)) : '';
        lane.update({
          kind: LANES[ui.seqLane] ? ui.seqLane : 'vel', track: t || null, pitch: picked ? picked.pitch : -1,
          rowName: laneName, values,
          grid, ticks: total, limit: ri ? ri.limit : total, own: ti ? ti.own : total, ppt,
          width: Math.ceil(total * ppt) + END_PAD, quiet: !!ti && ti.quiet,
        });
      }

      // The menu, under the line it belongs to.
      const m = ui.seqMenu;
      const mt = m ? song.tracks[m.trackId] : null;
      const mti = mt ? info.get(mt.id) : null;
      const mi = m ? rows.findIndex((q) => q.trackId === m.trackId && (m.pitch < 0 ? q.kind === 'track' : q.steps && q.pitch === m.pitch)) : -1;
      // (An instrument's menu opened from its own window is drawn there: view/instrumentPanel.js.)
      if (m && !m.from && mt && mti && mi >= 0) {
        const ri = m.pitch >= 0 ? rowInfo(mti, m.pitch) : null;
        const onLine = rows[mi].kind === 'track';
        menu.update(ui, {
          trackId: mt.id, trackName: mt.name, kind: mt.kind, color: mt.color,
          rowName: m.pitch >= 0 ? (onLine ? mt.name + ' · ' + noteName(m.pitch) : rowName(mt, m.pitch)) : '',
          synth: playsKeys(mt.kind), canRemoveRow: playsKeys(mt.kind) && !onLine,
          lineSteps: mti.steps, linePitch: mti.stepPitch, open: mti.open,
          shownSteps: steps, rowSteps: ri && ri.looped ? ri.limit / TICKS_PER_STEP : 0,
          rowCells: ri ? Math.ceil(ri.limit / grid) : 16, trackSwing: typeof mt.swing === 'number' ? mt.swing : 1,
          anchor: names.children[mi] ? names.children[mi].getBoundingClientRect() : null,
        });
      } else menu.update(ui, null);

      // The menu of a mixer number box, under the box that asked.
      const rm = ui.routeMenu;
      const rc = rm && rm.from === 'seq' ? controls.get(rm.trackId) : undefined;
      routeMenu.update(song, ui, 'seq', rc ? rc.mix.el.getBoundingClientRect() : null);

      ruler.redraw();
      sharp.redraw();
      drawHover(ui);
      drawDrop(song, ui);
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
     * An instrument's knob moved, or a sound is being dragged over the pane (nothing else changed):
     * the knobs and lights are set and the drop mark is moved, without repainting the steps.
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    touch(song, ui) {
      if (shownSong !== song) return;
      drawControls(song, ui);
      drawDrop(song, ui);
    },
    /**
     * The thin level line on every instrument's name, at screen rate (from the sound thread's meter).
     * @param {Object<string, number>} peaks   by track id
     * @param {number} now
     * @returns {void}
     */
    meter(peaks, now) {
      for (const [id, c] of controls) c.meter.update({ peaks: [peaks[id] || 0], now });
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
     * The play marker: where the picked pattern is now, while it sounds (looping alone in Pattern
     * mode, or under the song position in Song mode). The time comes from the sound thread's
     * meter, never from the frame rate.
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
