// The Piano roll pane: the notes of one instrument inside the picked pattern (the selected
// instrument's part of it). Its head says both: a box with the instrument's name (its arrows and
// its list switch to another instrument without leaving the window) and the pattern's name.
// With Ghosts on, the other instruments of the same pattern show faintly: other synths' notes
// behind this one's, on their own keys, and what cannot sit on these rows (drum hits in a synth's
// roll, everything else in a drum kit's roll) as marks in a thin strip along the bottom.
//
// How it is laid out:
//
//   corner: bar.beat.step | ruler: bar numbers, beat ticks, the play start, the pattern's end
//   keys (a kit: a tab    | the notes, on rows; one canvas, the 'pianoRoll' surface
//   per drum)             |   (input/surfaces/pianoRoll.js gives presses their meaning)
//   --------------------- lane strip: Velocity | Chance | Repeat tabs, the value pointed at
//   the lane: one bar per note (view/rollLane.js, the 'rollLane' surface)
//
// The roll is not a scrolling box: it draws the part of the pattern that uiState.roll says is in
// view (scrollX in steps, the top row, zoomX px per step, rowH px per row), so it can zoom about
// the pointer and never draws notes that are out of sight.
//
// What a note shows: its velocity as how strong its colour is, a chance under 100% as stripes, a
// repeat as cuts at its start, its name when there is room. Picked notes are bright with a light
// edge. Both ends of a note are darker grips: drag either one to resize it.
// What the rows show: black-key rows darker, an octave line under every C; with a scale chosen,
// rows outside it are shaded and the key note's rows are marked.
// A drum kit's roll (the drum piano roll): one row per pad of the kit, no keys. Each row's tab at the
// left shows the symbol of its drum and its name (view/drumIcons.js: the same symbols as in the
// sequencer and the drum panel; the sound symbol for a pad that plays a sound of the bank); a click
// on a tab plays it. Hits are one-shot marks: a wedge at the hit, its length a faint bar behind it.
//
// The play marker, the lit row and key, the outline round the note pointed at and the picture of
// the note a press would draw are thin layers over the canvas, moved without repainting the
// notes. Every colour and size comes from the theme (--roll-* in data/themes/default.json).

import { createEditButtons } from './phoneBar.js';
import * as W from './widgets/index.js';
import { patternAt, lengthAt, noteName, rollTopRow, patternName, patternTint, BEAT_TICKS, BAR_TICKS } from './patterns.js';
import { TICKS_PER_STEP, STEPS_PER_BAR, DRUM_BASE_PITCH, playsKeys } from '../song/song.js';
import { drawIcon, padIcon } from './drumIcons.js';
import { soundMark } from './ownSounds.js';
import { padSoundOf } from './soundBank.js';
import { padName } from './soundBank.js';
import { SNAPS, ROLL_TOOLS, ROLL_ZOOM } from '../uiState.js';
import { music, scaleById, chordById, inScale, nearestInScale } from '../musicData.js';
import { LANES } from './seqLane.js';
import { createPresenceLayer } from './presence.js';
import { createRollLane, ROLL_LANE_ORDER } from './rollLane.js';
import { createToolButtons } from './toolIcons.js';
import { createRollMenu } from './rollMenu.js';
import { createNoteProps } from './noteProps.js';
import { ACTION_ROLL_MENU, ACTION_ROLL_GHOSTS, ACTION_ROLL_LANE_TOGGLE, ACTION_FOLLOW_TOGGLE } from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Note} Note */
/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** Which notes of an octave are black keys. */
const BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];

/**
 * Batch 1: the letter of the PC key that plays this note now ('' for none).
 * @param {UiState} ui
 * @param {number} pitch
 * @returns {string}
 */
function pcLetter(ui, pitch) {
  const list = ui.pcKeys;
  if (!list || list.length === 0) return '';
  const off = pitch - ui.pcBase;
  for (const k of list) if (k.offset === off) return k.label;
  return '';
}
/** Pixels at each end of a note that grab that end instead of the note. */
const EDGE = 7;
/** A note narrower than this is all "middle": its ends are grabbed just outside it instead. */
const NARROW = 12;
/** Pixels outside each end of a narrow note that still grab that end. */
const OUTSIDE = 5;
/** The narrowest a note is drawn, however short it is. */
const MIN_NOTE_W = 3;
/** The most instruments the ghost strip along the bottom shows, one thin line each. */
const MAX_STRIP = 6;
/** The most notes of a chord the "what a press would draw" picture shows. */
const MAX_PREVIEW = 6;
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
 * @param {number} r
 * @returns {void}
 */
function box(c, x, y, w, h, r) {
  c.beginPath();
  if (typeof c.roundRect === 'function') c.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
  else c.rect(x, y, w, h);
}

/**
 * Batch 2 (item 22 H): how wide the roll's canvas was last drawn and where its time starts (the
 * keys' width), CSS px, so following the play marker knows how many steps are on view.
 */
export const rollViewport = { w: 0, keysW: 0 };

/**
 * @param {{defs: Defs, screen?: Object<string, any>, phone?: boolean}} ctx   screen: data/hints.json "screen" (the note properties box's words); phone: item 64, phone mode
 */
export function createPianoRollPane(ctx) {
  const pads = ctx.defs.drums.pads;

  // ---- head tools: which instrument and pattern, the tool, snap, scale, chord, ghosts, the tools menu, zoom, lane ----
  // The instrument: a stepper with a list, made again whenever the instruments or their names change.
  const instSlot = W.el('div', 'roll-inst');
  instSlot.dataset.hint = 'The instrument whose notes show. The arrows and the list switch to another instrument of the same pattern.';
  /** @type {{el: HTMLElement, update: (state: {value: number, open?: boolean}) => void}|null} */
  let instBox = null;
  let instKey = '';
  const chip = W.el('span', 'pattern-chip roll-pattern-chip');
  const chipName = W.el('span', 'pattern-chip-name');
  chip.append(W.el('span', 'pattern-chip-dot'), chipName);
  chip.dataset.hint = 'The picked pattern. Pick another in the top bar, in the playlist’s pattern list, or by clicking a block on the playlist.';
  const title = W.el('div', 'roll-title');
  title.append(instSlot, chip);
  // Item 110: the playlist's tool buttons (same symbols, same order), group 'rollTool'.
  const toolTabs = createToolButtons(ROLL_TOOLS, 'rollTool');
  toolTabs.el.classList.add('roll-tool-tabs');
  const snapBox = W.createChoice({
    def: { id: 'snap', name: 'Snap', kind: 'choice', min: 0, max: SNAPS.length - 1, choices: SNAPS.map((s) => s.label) },
    scope: 'roll', list: true, width: '4.3rem',
  });
  snapBox.el.classList.add('roll-snap-box');
  snapBox.el.dataset.hint = 'Snap: the grid notes snap to, straight or triplet (T) steps, or off. Hold Alt while dragging to ignore it.';
  const scaleBtn = button('pill-btn roll-head-btn', 'Scale', ACTION_ROLL_MENU, 'Light up a scale in the roll, and snap notes to it');
  scaleBtn.dataset.page = 'scale';
  const chordBtn = button('pill-btn roll-head-btn', 'Chord', ACTION_ROLL_MENU, 'Stamp a whole chord with every note you draw');
  chordBtn.dataset.page = 'chord';
  const ghostBtn = button('pill-btn roll-head-btn', 'Ghosts', ACTION_ROLL_GHOSTS, 'Show the other instruments of this pattern faintly: other synths’ notes behind these, drum hits (or, in a drum kit’s roll, everything else) as marks along the bottom');
  const toolsBtn = button('pill-btn roll-head-btn', 'Tools', ACTION_ROLL_MENU, 'Quantize, legato, chop, glue, flip, strum, arpeggiate, pick all or invert, duplicate');
  toolsBtn.dataset.page = 'tools';
  const zoomX = W.createFader({
    def: { id: 'zoomX', name: 'Zoom in time', kind: 'number', min: ROLL_ZOOM.zoomX.min, max: ROLL_ZOOM.zoomX.max, default: ROLL_ZOOM.zoomX.start, curve: 'exp', unit: '' },
    scope: 'roll', orient: 'h', label: 'Zoom in time',
  });
  zoomX.el.classList.add('roll-zoom');
  zoomX.el.dataset.hint = 'Zoom in time (also the wheel over the ruler, or Ctrl + wheel over the notes; double-click to reset)';
  const zoomY = W.createFader({
    def: { id: 'rowH', name: 'Row height', kind: 'number', min: ROLL_ZOOM.rowH.min, max: ROLL_ZOOM.rowH.max, default: ROLL_ZOOM.rowH.start, curve: 'lin', unit: '' },
    scope: 'roll', orient: 'h', label: 'Row height',
  });
  zoomY.el.classList.add('roll-zoom');
  zoomY.el.dataset.hint = 'Taller or shorter rows (also Alt + wheel over empty space, or a middle-drag on the keys; double-click to reset)';
  // The two zoom faders stay together when the head wraps.
  const zooms = W.el('div', 'roll-zooms');
  zooms.append(W.el('span', 'roll-zoom-mark', '↔'), zoomX.el, W.el('span', 'roll-zoom-mark', '↕'), zoomY.el);
  const laneBtn = button('pill-btn roll-head-btn', 'Lane', ACTION_ROLL_LANE_TOGGLE, 'Show or hide the lane under the notes (velocity, chance, repeat, pan, release, slide)');
  // Batch 2 (item 22 H): follow the play marker (the same switch as the Playlist's); its words are in
  // data/hints.json ("followToggle").
  const followBtn = button('pill-btn roll-head-btn follow-btn', 'Follow', ACTION_FOLLOW_TOGGLE);
  // Item 91: the tools in shaded clusters, as in the top bar: how notes are drawn (tool and snap),
  // which notes (scale and chord), what shows and the tools menu, the zooms, the lane.
  const tools = [title, W.toolCluster([toolTabs.el, snapBox.el]), W.toolCluster([scaleBtn, chordBtn]),
    W.toolCluster([ghostBtn, toolsBtn, followBtn]), W.toolCluster([zooms, laneBtn])];
  // Item 64: on a phone, Copy, Paste and Duplicate as buttons (there are no Ctrl keys).
  if (ctx.phone) tools.splice(2, 0, createEditButtons(ctx.screen, 'tool-cluster'));

  // ---- body ----
  const body = W.el('div', 'roll');
  // No browser menu anywhere in the piano roll: right click rubs out.
  body.dataset.noMenu = '1';
  const rollBox = W.el('div', 'roll-main');
  const head = W.el('div', 'play-marker roll-head');
  head.hidden = true;
  const empty = W.el('p', 'empty-note roll-empty', 'No instrument yet. Add a synth or a drum kit in the sequencer to write notes for it.');
  const where = W.el('span', 'roll-where');
  where.dataset.hint = 'Bar . beat . step under the pointer';
  // The layers over the notes (clipped to the rows, so nothing shows over the keys or the ruler).
  const over = W.el('div', 'roll-over');
  const rowGlow = W.el('div', 'roll-row-glow');
  const noteGlow = W.el('div', 'roll-note-glow');
  noteGlow.append(W.el('span', 'roll-grip roll-grip-start'), W.el('span', 'roll-grip roll-grip-end'));
  /** @type {HTMLElement[]} */
  const previews = [];
  for (let i = 0; i < MAX_PREVIEW; i++) { const p = W.el('div', 'roll-preview'); p.hidden = true; previews.push(p); }
  rowGlow.hidden = true;
  noteGlow.hidden = true;
  // Item 92: the slice line (a right press held still on empty space, then dragged).
  const sliceLine = W.el('div', 'roll-slice');
  sliceLine.hidden = true;
  over.append(rowGlow, ...previews, noteGlow, sliceLine);
  const keyGlow = W.el('div', 'roll-key-glow');
  keyGlow.hidden = true;

  /** @type {{song: Song, ui: UiState, trackId: string, drums: boolean, len: number}|null} */
  let view = null;
  /** The numbers the roll is drawn with, worked out at every update (see measure). */
  const geo = { keysW: 40, rulerH: 18, rowH: 13, zoomX: 22, scrollX: 0, top: 72 };
  /** The notes on screen, in the order they were drawn (the last one is on top). */
  /** @type {{id: string, x: number, y: number, w: number, h: number}[]} */
  let rects = [];
  /** @type {Map<string, {id: string, x: number, y: number, w: number, h: number}>} */
  let rectById = new Map();

  const roll = W.createSharpCanvas('roll-canvas', (c, w, h) => drawRoll(c, w, h));
  const others = createPresenceLayer();
  roll.canvas.dataset.hint = 'roll.grid';
  // Item 120: the ruler lit while the pointer is on it (a drag there scrolls).
  const rulerGlow = W.el('div', 'roll-ruler-glow');
  rulerGlow.hidden = true;
  rollBox.append(roll.canvas, over, keyGlow, rulerGlow, where, others.el);
  const lane = createRollLane();
  const menu = createRollMenu();
  const props = createNoteProps(ctx.screen || {});
  // Item 112 (the same as the Playlist's, items 106, 107): the scroll strip above the ruler, from
  // the keys' right edge: drag through the pattern; its thumb's ends zoom.
  const strip = W.createScrollStrip('roll', { zoom: true });
  let stripLeft = -1;
  body.append(strip.el, rollBox, lane.el, head, empty, menu.el, props.el);

  /**
   * Works out the numbers the roll is drawn with from the screens' state and the theme.
   * @returns {void}
   */
  function measure() {
    if (!view) return;
    const r = view.ui.roll;
    geo.keysW = Math.round(W.tokenPx(view.drums ? '--roll-pads-w' : '--roll-keys-w', view.drums ? 64 : 40));
    geo.rulerH = Math.round(W.tokenPx('--roll-ruler-h', 17));
    // A kit's rows are never lower than the theme says, so each drum's tab (symbol and name) reads.
    geo.rowH = Math.max(view.drums ? Math.round(W.tokenPx('--roll-drum-row-min', 22)) : 1, Math.round(r.rowH));
    geo.zoomX = r.zoomX;
    geo.scrollX = r.scrollX;
    geo.top = rollTopRow(view.drums ? Object.assign({}, r, { rowH: geo.rowH }) : r, view.drums, pads.length, areaH());
  }

  /** @returns {number} CSS px of the note rows on screen */
  function areaH() {
    const h = roll.size().h;
    return h > geo.rulerH ? h - geo.rulerH : 200;
  }

  /**
   * The y of the top of a note row.
   * @param {number} pitch
   * @returns {number}
   */
  function yOf(pitch) {
    const row = view && view.drums ? pitch - DRUM_BASE_PITCH - geo.top : geo.top - pitch;
    return geo.rulerH + row * geo.rowH;
  }

  /**
   * The pitch of the row at y.
   * @param {number} y
   * @returns {number}
   */
  function pitchAt(y) {
    const row = Math.floor((y - geo.rulerH) / geo.rowH);
    if (view && view.drums) return DRUM_BASE_PITCH + Math.max(0, Math.min(pads.length - 1, geo.top + row));
    return Math.max(0, Math.min(127, geo.top - row));
  }

  /**
   * @param {number} tick
   * @returns {number}
   */
  function xOf(tick) {
    return geo.keysW + (tick / TICKS_PER_STEP - geo.scrollX) * geo.zoomX;
  }

  /**
   * What a row is called.
   * @param {number} pitch
   * @returns {string}
   */
  function rowName(pitch) {
    if (!view || !view.drums) return noteName(pitch);
    const t = view.song.tracks[view.trackId];
    const pad = pitch - DRUM_BASE_PITCH;
    // The name the player gave the pad, else the bank sound or the drum it plays.
    return pads[pad] ? padName(t, ctx.defs, pad, view.song) : 'Pad ' + (pad + 1);
  }

  /**
   * The row a drawn note would land on (the same sum appRoll.js does): on the scale when "snap
   * to scale" is on.
   * @param {number} pitch
   * @returns {number}
   */
  function land(pitch) {
    if (!view || view.drums || !view.ui.roll.scaleSnap) return pitch;
    return Math.max(0, Math.min(127, nearestInScale(pitch, view.ui.roll.key, scaleById(view.ui.roll.scale))));
  }

  /**
   * How far apart the grid lines are, in ticks: the snap, made coarser while its lines would be
   * too close together to read.
   * @returns {number}
   */
  function gridTicks() {
    const snap = view ? view.ui.roll.snap : TICKS_PER_STEP;
    let g = snap > 1 ? snap : TICKS_PER_STEP;
    const ppt = geo.zoomX / TICKS_PER_STEP;
    if (g * ppt < 5) g = TICKS_PER_STEP;
    if (g * ppt < 5) g = BEAT_TICKS;
    if (g * ppt < 5) g = BAR_TICKS;
    return g;
  }

  // ---------------------------------------------------------------- drawing

  /**
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function drawRoll(c, w, h) {
    rects = [];
    rectById = new Map();
    if (!view) return;
    measure();
    rollViewport.w = w;
    rollViewport.keysW = geo.keysW;
    const { song, ui, trackId, drums, len } = view;
    const t = song.tracks[trackId];
    if (!t) return;
    const { keysW, rulerH, rowH, zoomX, scrollX, top } = geo;
    const p = patternAt(song, trackId, ui.pattern);
    const color = W.token('--track-' + t.color);
    const font = W.token('--font-ui');
    const scale = drums ? null : scaleById(ui.roll.scale);
    const ppt = zoomX / TICKS_PER_STEP;
    const firstTick = Math.max(0, Math.floor(scrollX * TICKS_PER_STEP));
    const lastTick = (scrollX + (w - keysW) / zoomX) * TICKS_PER_STEP;
    const rowsShown = Math.ceil((h - rulerH) / rowH) + 1;
    /**
     * The pitch of the i-th row from the top, or -1 past the last row.
     * @param {number} i
     * @returns {number}
     */
    const rowPitch = (i) => {
      const pitch = drums ? DRUM_BASE_PITCH + top + i : top - i;
      return (drums ? pitch - DRUM_BASE_PITCH >= pads.length : pitch < 0) ? -1 : pitch;
    };

    // Everything in the rows is clipped to them, so nothing runs under the keys or the ruler.
    c.save();
    c.beginPath();
    c.rect(keysW, rulerH, w - keysW, h - rulerH);
    c.clip();

    // Rows: black-key rows darker; with a scale, rows outside it shaded and the key note marked.
    let rowsEnd = rulerH;
    for (let i = 0; i < rowsShown; i++) {
      const pitch = rowPitch(i);
      if (pitch < 0) break;
      const y = rulerH + i * rowH;
      rowsEnd = y + rowH;
      const dark = drums ? (pitch - DRUM_BASE_PITCH) % 2 === 1 : BLACK[pitch % 12];
      c.fillStyle = dark ? W.token('--roll-row-black') : W.token('--roll-row');
      c.fillRect(keysW, y, w - keysW, rowH);
      if (scale) {
        if (!inScale(pitch, ui.roll.key, scale)) { c.fillStyle = W.token('--roll-row-out'); c.fillRect(keysW, y, w - keysW, rowH); }
        else if ((((pitch - ui.roll.key) % 12) + 12) % 12 === 0) { c.fillStyle = W.token('--roll-row-root'); c.fillRect(keysW, y, w - keysW, rowH); }
      }
      // A line under every row; a stronger one under every C (the octave).
      const octave = !drums && pitch % 12 === 0;
      if (rowH >= 6 || octave) {
        c.fillStyle = octave ? W.token('--roll-octave-line') : W.token('--roll-row-line');
        c.fillRect(keysW, y + rowH - 1, w - keysW, 1);
      }
    }
    // Below the last row there is nothing to write on.
    if (rowsEnd < h) { c.fillStyle = W.token('--bg-panel'); c.fillRect(keysW, rowsEnd, w - keysW, h - rowsEnd); }

    // Beats: every other beat a shade lighter, like the sequencer.
    c.fillStyle = W.token('--roll-beat-alt');
    for (let tk = Math.floor(firstTick / BEAT_TICKS) * BEAT_TICKS; tk <= lastTick; tk += BEAT_TICKS) {
      if ((tk / BEAT_TICKS) % 2 === 1) c.fillRect(xOf(tk), rulerH, BEAT_TICKS * ppt, rowsEnd - rulerH);
    }
    // Grid lines: the snap, then beats, then bars, each stronger than the last.
    const g = gridTicks();
    const lineW = W.tokenPx('--roll-grid-line-w', 1);
    const barW = W.tokenPx('--roll-bar-line-w', 2);
    for (let tk = Math.floor(firstTick / g) * g; tk <= lastTick; tk += g) {
      if (tk % BAR_TICKS === 0) continue;
      c.fillStyle = tk % BEAT_TICKS === 0 ? W.token('--roll-beat-line') : W.token('--roll-grid-line');
      c.fillRect(Math.round(xOf(tk)), rulerH, lineW, rowsEnd - rulerH);
    }
    c.fillStyle = W.token('--roll-bar-line');
    for (let tk = Math.floor(firstTick / BAR_TICKS) * BAR_TICKS; tk <= lastTick; tk += BAR_TICKS) {
      c.fillRect(Math.round(xOf(tk)) - Math.floor(barW / 2), rulerH, barW, rowsEnd - rulerH);
    }

    const gap = rowH >= 9 ? W.tokenPx('--roll-note-gap', 1) : 0.5;
    const radius = W.tokenPx('--roll-note-radius', 2);

    // Ghosts: the other synths of the same pattern, faint, behind this instrument's notes.
    if (ui.roll.ghosts && !drums) {
      c.globalAlpha = W.tokenNumber('--roll-ghost-alpha', 0.22);
      for (const id of song.trackOrder) {
        const other = song.tracks[id];
        if (id === trackId || !playsKeys(other.kind)) continue;
        const gp = patternAt(song, id, ui.pattern);
        if (!gp) continue;
        c.fillStyle = W.token('--track-' + other.color);
        for (const note of Object.values(gp.notes)) {
          const x = xOf(note.start);
          const nw = Math.max(MIN_NOTE_W, note.length * ppt - 1);
          const y = yOf(note.pitch);
          if (x + nw < keysW || x > w || y + rowH < rulerH || y > h) continue;
          box(c, x, y + gap, nw, rowH - gap * 2, radius);
          c.fill();
        }
      }
      c.globalAlpha = 1;
    }

    // Past the pattern's end: shaded, with a line where it ends.
    const endX = xOf(len * TICKS_PER_STEP);
    if (endX < w) {
      const from = Math.max(keysW, endX);
      c.fillStyle = W.token('--shade-past-end');
      c.fillRect(from, rulerH, w - from, h - rulerH);
      if (endX >= keysW) { c.fillStyle = W.token('--roll-end-line'); c.fillRect(Math.round(endX) - 1, rulerH, 2, h - rulerH); }
    }

    // Notes: the picked ones last, so they lie on top and are the first to be grabbed.
    if (p) {
      const look = {
        velMin: W.tokenNumber('--roll-note-vel-min', 0.45), base: W.token('--roll-note-base'), edge: W.token('--roll-note-edge'),
        edgeW: W.tokenPx('--roll-note-edge-w', 1), grip: W.token('--note-grip'), ink: W.token('--roll-note-ink'),
        pickedLine: W.token('--roll-picked-line'), pickedW: W.tokenPx('--roll-picked-line-w', 2), pickedWash: W.token('--roll-picked-wash'),
        cut: W.token('--roll-note-cut'), stripe: W.tokenPx('--seq-chance-stripe', 4),
        hitRatio: W.tokenNumber('--roll-hit-ratio', 0.62), hitMinW: W.tokenPx('--roll-hit-min-w', 5), hitRadius: W.tokenPx('--roll-hit-radius', 2),
        hitOnBase: W.tokenNumber('--roll-hit-on-base', 0.42), hitLit: W.token('--roll-hit-lit-edge'), hitLen: W.tokenNumber('--roll-hit-length-alpha', 0.22),
      };
      const fresh = new Set(ui.roll.fresh);
      const mutedColor = W.token('--roll-note-muted');
      const notes = Object.values(p.notes);
      const lit = (/** @type {Note} */ n) => ui.roll.sel.has(n.id) || fresh.has(n.id);
      for (const pass of [false, true]) {
        for (const note of notes) {
          if (lit(note) !== pass) continue;
          const x = xOf(note.start);
          const y = yOf(note.pitch);
          const nw = Math.max(MIN_NOTE_W, note.length * ppt - 1);
          if (x + nw < keysW || x > w || y + rowH < rulerH || y > h) continue;
          // Item 110: a muted note is drawn grey (it is kept, never played).
          drawNote(c, note, x, y + gap, nw, rowH - gap * 2, note.mute ? mutedColor : color, pass, look, radius, ppt, font, drums);
          // A friend just added this note: a ring in their colour for a moment.
          const fl = ui.noteFlash.get(note.id);
          if (fl && performance.now() - fl.at < 1200) {
            c.strokeStyle = W.token('--track-' + fl.color);
            c.lineWidth = 2;
            c.strokeRect(x - 1.5, y - 0.5, nw + 3, rowH + 1);
          }
          const r = { id: note.id, x, y, w: nw, h: rowH };
          rects.push(r);
          rectById.set(note.id, r);
        }
      }
    }

    // The selection box.
    if (ui.roll.box) {
      const b = ui.roll.box;
      c.fillStyle = W.token('--roll-box-fill');
      c.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      c.strokeStyle = W.token('--roll-box-line');
      c.setLineDash([4, 3]);
      c.lineWidth = 1;
      c.strokeRect(b.x0 + 0.5, b.y0 + 0.5, b.x1 - b.x0, b.y1 - b.y0);
      c.setLineDash([]);
    }
    if (ui.roll.ghosts) drawGhostStrip(c, w, h, ppt);
    c.restore();

    drawKeys(c, h, rowsShown, rowPitch, scale, font);
    drawRuler(c, w, firstTick, lastTick, ppt, font);
    // Item 92: a note properties box that opened before its note was drawn goes beside it now.
    if (props.waiting()) updateProps(ui, song, t);
  }

  /**
   * Item 92: the note properties box, beside its note.
   * @param {UiState} ui
   * @param {Song} song
   * @param {Track} t
   * @returns {void}
   */
  function updateProps(ui, song, t) {
    const pp = patternAt(song, t.id, ui.pattern);
    const np = ui.noteProps;
    const nr = np ? rectById.get(np.id) : null;
    const cr = nr ? roll.canvas.getBoundingClientRect() : null;
    props.update(ui, pp && np && np.trackId === t.id ? {
      notes: pp.notes, kind: t.kind,
      anchor: nr && cr ? new DOMRect(cr.left + nr.x, cr.top + nr.y, nr.w, nr.h) : null,
    } : null);
  }

  /**
   * The ghost strip along the bottom of the rows: the instruments of the same pattern whose notes
   * cannot sit on these rows, one thin line each, in their own colours. In a synth's roll: the
   * drum kits' hits. In a drum kit's roll: every other instrument. It shows when things happen,
   * not which key.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @param {number} ppt   CSS px per tick
   * @returns {void}
   */
  function drawGhostStrip(c, w, h, ppt) {
    if (!view) return;
    const { song, ui, trackId, drums } = view;
    /** @type {{color: string, notes: Note[], hits: boolean}[]} */
    const lines = [];
    for (const id of song.trackOrder) {
      const other = song.tracks[id];
      if (id === trackId || (!drums && other.kind !== 'drums')) continue;
      const gp = patternAt(song, id, ui.pattern);
      const notes = gp ? Object.values(gp.notes) : [];
      if (notes.length && lines.length < MAX_STRIP) lines.push({ color: W.token('--track-' + other.color), notes, hits: other.kind === 'drums' });
    }
    if (!lines.length) return;
    const lineH = Math.round(W.tokenPx('--roll-ghost-line-h', 4));
    const stripH = lines.length * (lineH + 1) + 3;
    const top = h - stripH;
    c.fillStyle = W.token('--roll-ghost-strip-bg');
    c.fillRect(geo.keysW, top, w - geo.keysW, stripH);
    c.fillStyle = W.token('--roll-row-line');
    c.fillRect(geo.keysW, top, w - geo.keysW, 1);
    c.globalAlpha = W.tokenNumber('--roll-ghost-strip-alpha', 0.75);
    lines.forEach((line, i) => {
      const y = top + 2 + i * (lineH + 1);
      c.fillStyle = line.color;
      for (const n of line.notes) {
        const x = xOf(n.start);
        // A drum hit: a mark up to half a step wide, so it reads at a glance; a note: as long as it is held.
        const nw = line.hits ? Math.max(3, Math.min(9, TICKS_PER_STEP * ppt * 0.45)) : Math.max(3, n.length * ppt - 1);
        if (x + nw < geo.keysW || x > w) continue;
        c.fillRect(x, y, nw, lineH);
      }
    });
    c.globalAlpha = 1;
  }

  /**
   * One note.
   * @param {CanvasRenderingContext2D} c
   * @param {Note} note
   * @param {number} x
   * @param {number} y
   * @param {number} nw
   * @param {number} nh
   * @param {string} color
   * @param {boolean} picked
   * @param {any} look
   * @param {number} radius
   * @param {number} ppt      CSS px per tick
   * @param {string} font
   * @param {boolean} drums
   * @returns {void}
   */
  function drawNote(c, note, x, y, nw, nh, color, picked, look, radius, ppt, font, drums) {
    if (drums) { drawHit(c, note, x, y, nw, nh, color, picked, look); return; }
    // A dark base first, so a soft note is a dimmer note, not a see-through one.
    c.fillStyle = look.base;
    box(c, x, y, nw, nh, radius);
    c.fill();
    c.globalAlpha = look.velMin + (1 - look.velMin) * note.vel;
    c.fillStyle = color;
    c.fill();
    c.globalAlpha = 1;
    const chance = typeof note.chance === 'number' ? note.chance : 1;
    const repeat = note.repeat || 1;
    c.save();
    box(c, x, y, nw, nh, radius);
    c.clip();
    if (picked) { c.fillStyle = look.pickedWash; c.fillRect(x, y, nw, nh); }
    if (chance < 1) {
      // Stripes cut out of the note: the less likely, the wider the gaps.
      c.fillStyle = look.cut;
      const gapW = 1 + (1 - chance) * (look.stripe - 1);
      c.beginPath();
      for (let d = -nh; d < nw + nh; d += look.stripe + 1) {
        c.moveTo(x + d, y + nh);
        c.lineTo(x + d + gapW, y + nh);
        c.lineTo(x + d + gapW + nh, y);
        c.lineTo(x + d + nh, y);
        c.closePath();
      }
      c.fill();
    }
    if (repeat > 1) {
      // A roll: the first step of the note cut into as many parts as it is hit.
      c.fillStyle = look.cut;
      const span = Math.min(nw, TICKS_PER_STEP * ppt);
      for (let i = 1; i < repeat; i++) c.fillRect(Math.round(x + (span * i) / repeat) - 1, y, 2, nh);
    }
    // Grips: a darker strip at each end, where the note is resized.
    if (nw >= 18) {
      c.fillStyle = look.grip;
      c.fillRect(x, y, 3, nh);
      c.fillRect(x + nw - 3, y, 3, nh);
    }
    // The note's name, when there is room for it.
    if (!drums && nh >= 10 && nw >= 26) {
      c.fillStyle = look.ink;
      c.font = '600 ' + Math.min(11, Math.round(nh - 2)) + 'px ' + font;
      c.textBaseline = 'middle';
      c.textAlign = 'left';
      c.fillText(noteName(note.pitch), x + 5, y + nh / 2 + 0.5, nw - 8);
    }
    c.restore();
    if (picked) {
      c.strokeStyle = look.pickedLine;
      c.lineWidth = look.pickedW;
      box(c, x + look.pickedW / 2, y + look.pickedW / 2, nw - look.pickedW, nh - look.pickedW, radius);
      c.stroke();
    } else if (nh >= 5) {
      c.strokeStyle = look.edge;
      c.lineWidth = look.edgeW;
      box(c, x + look.edgeW / 2, y + look.edgeW / 2, nw - look.edgeW, nh - look.edgeW, radius);
      c.stroke();
    }
  }

  /**
   * A drum hit in the drum piano roll: a one-shot mark. A drum plays its sound to the end whatever
   * the note's length, so the hit itself is what shows: a short rectangle standing up at its start
   * (items 67 and 76: no triangles, the sequencer's step look), in the kit's colour, filled from
   * the bottom as high as its velocity; the note's length is only a faint bar behind it (its ends
   * can still be dragged). Chance and repeats show as in the sequencer: stripes cut out of the
   * step, and the step cut into as many parts as it is played.
   * @param {CanvasRenderingContext2D} c
   * @param {import('../song/song.js').Note} note
   * @param {number} x
   * @param {number} y
   * @param {number} nw
   * @param {number} nh
   * @param {string} color
   * @param {boolean} picked
   * @param {any} look
   * @returns {void}
   */
  function drawHit(c, note, x, y, nw, nh, color, picked, look) {
    // The length: a faint bar.
    c.globalAlpha = look.hitLen;
    c.fillStyle = color;
    c.fillRect(x, y + nh * 0.3, nw, nh * 0.4);
    c.globalAlpha = 1;
    // The hit: a step standing up, as wide as the theme's ratio of its height.
    const sw = Math.max(look.hitMinW, Math.round(nh * look.hitRatio));
    const sh = nh;
    const r = Math.min(look.hitRadius, sw / 2);
    c.fillStyle = look.base;
    box(c, x, y, sw, sh, r);
    c.fill();
    c.fillStyle = color;
    c.globalAlpha = look.hitOnBase;
    box(c, x, y, sw, sh, r);
    c.fill();
    c.globalAlpha = 1;
    const vel = Math.max(0, Math.min(1, note.vel));
    const lh = Math.max(2, Math.round(sh * vel));
    c.save();
    box(c, x, y, sw, sh, r);
    c.clip();
    c.fillRect(x, y + sh - lh, sw, lh);
    c.restore();
    const chance = typeof note.chance === 'number' ? note.chance : 1;
    const repeat = note.repeat || 1;
    if (chance < 1 || repeat > 1) {
      c.save();
      box(c, x, y, sw, sh, r);
      c.clip();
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
    // Its edge: the kit's colour (the light line when picked), and a lit top edge as in the sequencer.
    c.lineWidth = picked ? look.pickedW : 1;
    c.strokeStyle = picked ? look.pickedLine : color;
    const inset = c.lineWidth / 2;
    box(c, x + inset, y + inset, sw - inset * 2, sh - inset * 2, r);
    c.stroke();
    c.fillStyle = look.hitLit;
    c.fillRect(x + 1, y + 1, Math.max(0, sw - 2), 1);
    if (picked) { c.fillStyle = look.pickedWash; c.fillRect(x + sw, y + nh * 0.3, Math.max(0, nw - sw), nh * 0.4); }
  }

  /**
   * The keys (or pad names) down the side.
   * @param {CanvasRenderingContext2D} c
   * @param {number} h
   * @param {number} rowsShown
   * @param {(i: number) => number} rowPitch
   * @param {import('../musicData.js').Scale|null} scale
   * @param {string} font
   * @returns {void}
   */
  function drawKeys(c, h, rowsShown, rowPitch, scale, font) {
    if (!view) return;
    const { keysW, rulerH, rowH } = geo;
    const { drums, ui } = view;
    c.fillStyle = W.token('--bg-panel');
    c.fillRect(0, rulerH, keysW, h - rulerH);
    const size = Math.max(8, Math.min(W.tokenPx('--roll-key-font', 11), rowH - 2));
    c.font = '600 ' + size + 'px ' + font;
    c.textBaseline = 'middle';
    for (let i = 0; i < rowsShown; i++) {
      const pitch = rowPitch(i);
      if (pitch < 0) break;
      const y = rulerH + i * rowH;
      if (drums) {
        // A tab per drum: its symbol (view/drumIcons.js, the same as in the sequencer and the drum
        // panel) and its name. A pad that plays a sound of the bank has the sound symbol.
        const t = view.song.tracks[view.trackId];
        const pad = pitch - DRUM_BASE_PITCH;
        // A pad whose loaded sound is not on this PC: the "no sound here" symbol, a tinted tab and an
        // edge in the mark's colour (one on its way: the "coming" symbol).
        const own = soundMark(ui, padSoundOf(t, ctx.defs, pad));
        const icon = own ? (own.kind === 'missing' ? 'missing' : 'coming') : padIcon(t, ctx.defs, pad);
        const held = ui.held.get(pitch) === view.trackId;
        c.fillStyle = held ? W.token('--roll-tab-hit') : W.token('--roll-tab-bg');
        c.fillRect(0, y + 0.5, keysW - 1, rowH - 1);
        if (own) {
          c.fillStyle = own.kind === 'missing' ? W.token('--own-missing-fill') : W.token('--own-coming-fill');
          c.fillRect(0, y + 0.5, keysW - 1, rowH - 1);
          c.fillStyle = own.kind === 'missing' ? W.token('--own-missing') : W.token('--own-coming');
          c.fillRect(0, y + 0.5, 3, rowH - 1);
        }
        const is = Math.min(rowH - 4, W.tokenPx('--roll-tab-icon', 16));
        let tx = 5;
        if (is >= 8) {
          const ink = own ? (own.kind === 'missing' ? W.token('--own-missing') : W.token('--own-coming')) : icon === 'sound' ? W.token('--drum-icon-sound') : W.token('--drum-icon');
          drawIcon(c, icon, 4, y + (rowH - is) / 2, is, ink);
          tx = 4 + is + 5;
        }
        if (rowH >= 9) {
          c.fillStyle = W.token('--text-2');
          c.textAlign = 'left';
          c.fillText(rowName(pitch), tx, y + rowH / 2 + 0.5, keysW - tx - 4);
        }
        continue;
      }
      const semi = pitch % 12;
      const black = BLACK[semi];
      // A white key under every row, with a line where two white keys meet (E/F and B/C).
      c.fillStyle = W.token('--key-white');
      c.fillRect(0, y, keysW - 1, rowH);
      if (semi === 0 || semi === 5) { c.fillStyle = W.token('--key-edge'); c.fillRect(0, y + rowH - 1, keysW - 1, 1); }
      if (black) {
        c.fillStyle = W.token('--key-black');
        c.fillRect(0, y, Math.round(keysW * 0.62), rowH);
      }
      const root = !!scale && (((pitch - ui.roll.key) % 12) + 12) % 12 === 0;
      if (scale && !inScale(pitch, ui.roll.key, scale)) { c.fillStyle = W.token('--roll-key-out'); c.fillRect(0, y, keysW - 1, rowH); }
      if (root) { c.fillStyle = W.token('--roll-key-root'); c.fillRect(keysW - 5, y, 4, rowH - 1); }
      // Every C carries its name; with tall rows, every white key does.
      if (rowH >= 8 && (semi === 0 || (rowH >= 15 && !black))) {
        c.fillStyle = semi === 0 ? W.token('--roll-key-ink') : W.token('--key-edge');
        c.textAlign = 'right';
        c.fillText(noteName(pitch), keysW - (root ? 8 : 5), y + rowH / 2 + 0.5);
      }
      // Batch 1: the PC key that plays this note, small and dim at the left of its key.
      const letter = rowH >= 8 ? pcLetter(ui, pitch) : '';
      if (letter) {
        c.fillStyle = W.token(black ? '--key-pc-label-black' : '--key-pc-label');
        c.textAlign = 'left';
        c.font = '500 ' + Math.max(7, size - 2) + 'px ' + font;
        c.fillText(letter, 4, y + rowH / 2 + 0.5);
        c.font = '600 ' + size + 'px ' + font;
      }
    }
    c.fillStyle = W.token('--line-2');
    c.fillRect(keysW - 1, rulerH, 1, h - rulerH);
  }

  /**
   * The ruler: a number at every bar, a tick and a small number at every beat, a short tick at
   * every 16th when there is room; where Play starts, and where the pattern ends.
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} firstTick
   * @param {number} lastTick
   * @param {number} ppt
   * @param {string} font
   * @returns {void}
   */
  function drawRuler(c, w, firstTick, lastTick, ppt, font) {
    if (!view) return;
    const { keysW, rulerH } = geo;
    c.fillStyle = W.token('--roll-ruler-bg');
    c.fillRect(0, 0, w, rulerH);
    c.save();
    c.beginPath();
    c.rect(keysW, 0, w - keysW, rulerH);
    c.clip();
    const size = W.tokenPx('--roll-ruler-font', 11);
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    if (TICKS_PER_STEP * ppt >= 7) {
      c.fillStyle = W.token('--roll-ruler-tick');
      for (let tk = Math.floor(firstTick / TICKS_PER_STEP) * TICKS_PER_STEP; tk <= lastTick; tk += TICKS_PER_STEP) {
        if (tk % BEAT_TICKS !== 0) c.fillRect(Math.round(xOf(tk)), rulerH - 3, 1, 3);
      }
    }
    const beatW = BEAT_TICKS * ppt;
    if (beatW >= 9) {
      for (let tk = Math.floor(firstTick / BEAT_TICKS) * BEAT_TICKS; tk <= lastTick; tk += BEAT_TICKS) {
        if (tk % BAR_TICKS === 0) continue;
        const x = Math.round(xOf(tk));
        c.fillStyle = W.token('--roll-ruler-tick');
        c.fillRect(x, Math.round(rulerH * 0.45), 1, rulerH);
        if (beatW >= size * 2.4) {
          c.fillStyle = W.token('--roll-ruler-text-dim');
          c.font = '500 ' + Math.round(size * 0.9) + 'px ' + font;
          c.fillText(String((tk % BAR_TICKS) / BEAT_TICKS + 1), x + 4, rulerH / 2 + 1);
        }
      }
    }
    const barW = W.tokenPx('--roll-bar-line-w', 2);
    const barPx = BAR_TICKS * ppt;
    const every = barPx < size * 1.8 ? 4 : 1;
    for (let tk = Math.floor(firstTick / BAR_TICKS) * BAR_TICKS; tk <= lastTick; tk += BAR_TICKS) {
      const x = Math.round(xOf(tk));
      c.fillStyle = W.token('--roll-bar-line');
      c.fillRect(x - Math.floor(barW / 2), 0, barW, rulerH);
      if ((tk / BAR_TICKS) % every !== 0) continue;
      c.fillStyle = W.token('--roll-ruler-text');
      c.font = '700 ' + Math.round(size) + 'px ' + font;
      c.fillText(String(tk / BAR_TICKS + 1), x + 4, rulerH / 2 + 1);
    }
    // Where the pattern ends.
    const endX = Math.round(xOf(view.len * TICKS_PER_STEP));
    c.fillStyle = W.token('--roll-end-line');
    c.fillRect(endX - 1, 0, 2, rulerH);
    // Where Play starts in Pattern mode: a small flag (a click on the ruler moves it).
    const sx = Math.round(xOf(Math.min(view.len - 1, Math.max(0, view.ui.patternFrom || 0)) * TICKS_PER_STEP));
    c.fillStyle = W.token('--roll-start-mark');
    c.beginPath();
    c.moveTo(sx, rulerH - 1);
    c.lineTo(sx - 5, rulerH - 8);
    c.lineTo(sx + 5, rulerH - 8);
    c.closePath();
    c.fill();
    c.restore();
    c.fillStyle = W.token('--line-1');
    c.fillRect(0, rulerH - 1, w, 1);
    c.fillStyle = W.token('--line-2');
    c.fillRect(keysW - 1, 0, 1, rulerH);
  }

  // ---------------------------------------------------------------- what is under the pointer

  /**
   * What is under (x, y) on the note canvas.
   * @param {number} x
   * @param {number} y
   * @returns {import('../input/surfaces/pianoRoll.js').RollHit|null}
   */
  function hit(x, y) {
    if (!view) return null;
    // The numbers as they are right now (several wheel turns can arrive between two redraws, and
    // each must zoom about the place the pointer is really on).
    measure();
    const { song, ui, trackId } = view;
    const { keysW, rulerH, rowH, zoomX, scrollX } = geo;
    const p = patternAt(song, trackId, ui.pattern);
    const tick = Math.max(0, (scrollX + (x - keysW) / zoomX) * TICKS_PER_STEP);
    const base = {
      tick, pitch: pitchAt(y), x, y, snap: ui.roll.snap, zoomX, rowH, areaH: areaH(), rowsAbove: Math.max(0, (y - rulerH) / rowH), top: rulerH,
      tool: ui.roll.tool, rects, notes: p ? p.notes : {}, sel: ui.roll.sel, fresh: ui.roll.fresh,
    };
    if (y < rulerH) return Object.assign(base, { part: /** @type {'ruler'|'none'} */ (x >= keysW ? 'ruler' : 'none') });
    if (x < keysW) return Object.assign(base, { part: /** @type {'key'} */ ('key') });
    // On a note: its ends resize, its middle moves. A narrow note is all middle.
    for (let i = rects.length - 1; i >= 0; i--) {
      const r = rects[i];
      if (x < r.x || x > r.x + r.w || y < r.y || y >= r.y + r.h) continue;
      /** @type {'note'|'noteStart'|'noteEnd'} */
      let part = 'note';
      if (r.w >= NARROW) {
        const inner = Math.min(EDGE, r.w / 3);
        if (x >= r.x + r.w - inner) part = 'noteEnd';
        else if (x <= r.x + inner) part = 'noteStart';
      }
      return Object.assign(base, { part, id: r.id });
    }
    // Just outside a narrow note: that end of it (so even a tiny note can be resized).
    for (let i = rects.length - 1; i >= 0; i--) {
      const r = rects[i];
      if (r.w >= NARROW || y < r.y || y >= r.y + r.h) continue;
      if (x > r.x + r.w && x <= r.x + r.w + OUTSIDE) return Object.assign(base, { part: /** @type {'noteEnd'} */ ('noteEnd'), id: r.id });
      if (x < r.x && x >= r.x - OUTSIDE) return Object.assign(base, { part: /** @type {'noteStart'} */ ('noteStart'), id: r.id });
    }
    return Object.assign(base, { part: /** @type {'empty'} */ ('empty') });
  }

  /**
   * The layers that follow the pointer: the lit row and key, the outline and grips of the note
   * pointed at, the picture of the note a press would draw, the cursor, and the place in bars
   * and beats. Nothing is repainted for them.
   * @param {UiState} ui
   * @returns {void}
   */
  function drawHover(ui) {
    const hv = view ? ui.roll.hover : null;
    const { keysW, rulerH, rowH } = geo;
    over.style.left = keysW + 'px';
    over.style.top = rulerH + 'px';
    where.style.width = keysW + 'px';
    where.style.height = rulerH + 'px';
    const onRow = !!hv && hv.part !== 'ruler';
    rulerGlow.hidden = !hv || hv.part !== 'ruler';
    if (!rulerGlow.hidden) { rulerGlow.style.left = keysW + 'px'; rulerGlow.style.height = rulerH + 'px'; }
    const y = hv ? yOf(hv.pitch) : 0;
    rowGlow.hidden = !hv || !onRow || hv.part === 'key';
    keyGlow.hidden = !onRow;
    if (hv && onRow) {
      rowGlow.style.transform = 'translateY(' + (y - rulerH) + 'px)';
      rowGlow.style.height = rowH + 'px';
      keyGlow.style.transform = 'translateY(' + y + 'px)';
      keyGlow.style.height = rowH + 'px';
      keyGlow.style.width = keysW - 1 + 'px';
      keyGlow.style.fontSize = Math.max(9, Math.min(W.tokenPx('--roll-key-font', 11), rowH + 1)) + 'px';
      W.setText(keyGlow, rowName(hv.pitch));
      W.setClass(keyGlow, 'is-pad', !!view && view.drums);
    }
    // The note pointed at: an outline, with the end that would be dragged lit.
    const r = hv && hv.id ? rectById.get(hv.id) : null;
    noteGlow.hidden = !r;
    if (r && hv) {
      noteGlow.style.transform = 'translate(' + (r.x - keysW) + 'px,' + (r.y - rulerH) + 'px)';
      noteGlow.style.width = r.w + 'px';
      noteGlow.style.height = r.h + 'px';
      W.setClass(noteGlow, 'is-start', hv.part === 'noteStart');
      W.setClass(noteGlow, 'is-end', hv.part === 'noteEnd');
      W.setClass(noteGlow, 'is-narrow', r.w < NARROW);
    }
    // What a press would draw: the note (or the chord), on the grid, at the length new notes get.
    const drawing = !!hv && !!view && hv.part === 'empty' && (ui.roll.tool === 'draw' || ui.roll.tool === 'paint') && ui.roll.sel.size === 0 && !ui.roll.box;
    /** @type {number[]} */
    let pitches = [];
    if (drawing && hv && view) {
      const root = land(hv.pitch);
      const chord = view.drums ? null : chordById(ui.roll.chord);
      pitches = chord ? chord.steps.map((s) => root + s).filter((pt) => pt <= 127).slice(0, MAX_PREVIEW) : [root];
    }
    previews.forEach((el, i) => {
      el.hidden = i >= pitches.length;
      if (el.hidden || !hv) return;
      el.style.transform = 'translate(' + (xOf(hv.start) - keysW) + 'px,' + (yOf(pitches[i]) - rulerH) + 'px)';
      el.style.width = Math.max(MIN_NOTE_W, (Math.max(1, ui.roll.lastLength) / TICKS_PER_STEP) * geo.zoomX - 1) + 'px';
      el.style.height = rowH + 'px';
    });
    // The cursor says what a press would do.
    let cursor = '';
    if (hv) {
      if (hv.part === 'noteStart' || hv.part === 'noteEnd') cursor = 'ew-resize';
      else if (hv.part === 'note') cursor = 'move';
      else if (hv.part === 'key' || hv.part === 'ruler') cursor = 'pointer';
      else if (drawing) cursor = 'crosshair';
    }
    roll.canvas.style.cursor = cursor;
    // Where the pointer is, in bars, beats and 16th steps.
    let text = '';
    if (hv && hv.part !== 'key' && hv.part !== 'ruler') {
      const tk = hv.start;
      text = (Math.floor(tk / BAR_TICKS) + 1) + '.' + (Math.floor((tk % BAR_TICKS) / BEAT_TICKS) + 1) + '.' + (Math.floor((tk % BEAT_TICKS) / TICKS_PER_STEP) + 1);
    }
    W.setText(where, text);
    // Item 92: the slice line, from where the right press began to the pointer.
    const sl = view ? ui.roll.slice : null;
    sliceLine.hidden = !sl;
    if (sl) {
      const dx = sl.x1 - sl.x0;
      const dy = sl.y1 - sl.y0;
      sliceLine.style.width = Math.hypot(dx, dy) + 'px';
      sliceLine.style.transform = 'translate(' + (sl.x0 - keysW) + 'px,' + (sl.y0 - rulerH) + 'px) rotate(' + Math.atan2(dy, dx) + 'rad)';
    }
    lane.hover(ui.roll.laneHover || (hv && hv.id ? hv.id : ''));
  }

  return {
    tools,
    el: body,
    surfaces: [
      { name: 'pianoRoll', element: roll.canvas, hit },
      lane.surface,
      strip.surface,
    ],
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    update(song, ui) {
      const t = song.tracks[ui.selectedTrack];
      const r = ui.roll;
      snapBox.update({ value: Math.max(0, SNAPS.findIndex((s) => Number(s.id) === r.snap)), open: ui.openChoice === 'roll|snap' });
      toolTabs.update(r.tool);
      zoomX.update({ value: r.zoomX });
      zoomY.update({ value: r.rowH });
      W.setClass(laneBtn, 'is-on', r.laneOpen);
      laneBtn.setAttribute('aria-pressed', r.laneOpen ? 'true' : 'false');
      W.setClass(followBtn, 'is-on', !!ui.follow);
      followBtn.setAttribute('aria-pressed', ui.follow ? 'true' : 'false');
      W.setClass(ghostBtn, 'is-on', r.ghosts);
      ghostBtn.setAttribute('aria-pressed', r.ghosts ? 'true' : 'false');
      lane.el.hidden = !r.laneOpen || !t;
      // The picked pattern, by name and colour.
      const pat = song.patterns[ui.patternId] || null;
      W.setText(chipName, pat ? patternName(song, pat.id) : 'No pattern');
      chip.style.setProperty('--pattern-color', patternTint(pat));
      // The instrument box: every instrument of the song, in the song's order.
      const ik = song.trackOrder.map((id) => id + ':' + song.tracks[id].name).join('|');
      if (ik !== instKey || !instBox) {
        instKey = ik;
        const namesNow = song.trackOrder.map((id) => song.tracks[id].name);
        instBox = namesNow.length ? W.createChoice({
          def: { id: 'track', name: 'Instrument', kind: 'choice', min: 0, max: namesNow.length - 1, choices: namesNow },
          scope: 'roll', list: true, width: '8.5rem', fit: false,
        }) : null;
        instSlot.replaceChildren(...(instBox ? [instBox.el] : []));
      }
      if (instBox && t) instBox.update({ value: Math.max(0, song.trackOrder.indexOf(t.id)), open: ui.openChoice === 'roll|track' });
      title.style.setProperty('--track-color', t ? 'var(--track-' + t.color + ')' : 'transparent');
      if (!t) {
        view = null;
        empty.hidden = false;
        over.hidden = true;
        keyGlow.hidden = true;
        W.setText(where, '');
        menu.update(ui, null);
        props.update(ui, null);
        lane.update(null);
        roll.redraw();
        return;
      }
      empty.hidden = true;
      over.hidden = false;
      const drums = t.kind === 'drums';
      view = { song, ui, trackId: t.id, drums, len: lengthAt(song, ui.pattern, ui.patternLen) };
      measure();
      // The strip starts where the grid does, and stands for the pattern and a bar after it.
      if (stripLeft !== geo.keysW) { stripLeft = geo.keysW; strip.el.style.marginLeft = geo.keysW + 'px'; }
      const gridW = Math.max(1, (rollViewport.w > 0 ? rollViewport.w : rollBox.clientWidth) - geo.keysW);
      strip.update({ start: geo.scrollX, visible: gridW / geo.zoomX, total: view.len + STEPS_PER_BAR });
      body.style.setProperty('--track-color', 'var(--track-' + t.color + ')');

      // The scale and chord buttons say what is chosen; a drum track has neither.
      const scale = drums ? null : scaleById(r.scale);
      const chord = drums ? null : chordById(r.chord);
      W.setText(scaleBtn, scale ? music.keys[r.key] + ' ' + scale.name : 'Scale');
      W.setClass(scaleBtn, 'is-on', !!scale);
      // A dot on the button while notes snap to the scale.
      W.setClass(scaleBtn, 'is-snap', !!scale && r.scaleSnap);
      W.setText(chordBtn, chord ? 'Chord: ' + chord.short : 'Chord');
      W.setClass(chordBtn, 'is-on', !!chord);
      scaleBtn.disabled = drums;
      chordBtn.disabled = drums;

      roll.redraw();

      // The lane: one bar per note on screen.
      if (r.laneOpen) {
        const kindId = ROLL_LANE_ORDER.includes(r.lane) ? r.lane : 'vel';
        const kind = LANES[kindId];
        const p = patternAt(song, t.id, ui.pattern);
        const w = roll.size().w || 2000;
        /** @type {import('./rollLane.js').LaneBar[]} */
        const bars = [];
        if (p) {
          for (const n of Object.values(p.notes)) {
            const x = xOf(n.start);
            if (x < geo.keysW - 1 || x > w) continue;
            bars.push({ id: n.id, x, pitch: n.pitch, value: kind.read(n, TICKS_PER_STEP), picked: r.sel.has(n.id), name: rowName(n.pitch) });
          }
        }
        lane.update({
          kind: kindId, bars, anyPicked: r.sel.size > 0, color: W.token('--track-' + t.color),
          keysW: geo.keysW, scrollX: geo.scrollX, zoomX: geo.zoomX, lenTicks: view.len * TICKS_PER_STEP, drums,
        });
      }

      // The menu, under the button that opened it.
      const m = ui.rollMenu;
      if (m) {
        const from = m.page === 'scale' ? scaleBtn : m.page === 'chord' ? chordBtn : toolsBtn;
        const g = r.snap > 1 ? r.snap : TICKS_PER_STEP;
        const snapLabel = SNAPS.find((s) => Number(s.id) === g);
        menu.update(ui, { anchor: from.getBoundingClientRect(), picked: r.sel.size, gridLabel: snapLabel ? snapLabel.label : '1/16', drums });
      } else menu.update(ui, null);
      W.setClass(toolsBtn, 'is-open', !!m && m.page === 'tools');
      updateProps(ui, song, t);
      drawHover(ui);
    },
    /**
     * What is under the pointer changed (nothing else did).
     * @param {UiState} ui
     * @returns {void}
     */
    hover(ui) { drawHover(ui); },
    /**
     * Other players' pointers on this pattern.
     * @param {{id: string, name: string, color: number, step: number, row: number}[]} list
     * @returns {void}
     */
    presence(list) {
      if (!view) { others.update([]); return; }
      const w = rollBox.clientWidth;
      const h = rollBox.clientHeight;
      others.update(list.map((p) => ({ id: p.id, name: p.name, color: p.color, x: xOf(p.step * TICKS_PER_STEP), y: yOf(p.row) + geo.rowH / 2 }))
        .filter((d) => d.x >= geo.keysW && d.x <= w && d.y >= geo.rulerH && d.y <= h));
    },
    /**
     * The playhead, in steps from the pattern start (null hides it).
     * @param {number|null} step
     * @returns {void}
     */
    playhead(step) {
      if (step === null || !view) { head.hidden = true; return; }
      const x = geo.keysW + (step - geo.scrollX) * geo.zoomX;
      if (x < geo.keysW || x > body.clientWidth) { head.hidden = true; return; }
      head.hidden = false;
      head.style.transform = 'translateX(' + Math.round(x) + 'px)';
    },
  };
}
