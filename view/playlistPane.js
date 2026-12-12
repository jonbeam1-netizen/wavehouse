// The Playlist pane: the song over time.
//
// How it is laid out:
//
//   the pattern list   | corner: bar.beat.step | ruler: markers above; bar numbers, the loop and
//   (view/             |                       |   the play start below
//   patternList.js):   | lane names:           | the lanes with their blocks; one canvas, the
//   every pattern, the | "Track 1" ... (as     |   'playlist' surface (input/surfaces/playlist.js
//   picked one marked  | many as the song has  |   gives presses their meaning)
//                      | lanes: limits.maxLanes)|
//
// Lanes are free: any pattern can sit on any lane. What a lane holds of its own is in song.lanes:
// its mute (format 14), its name and colour (format 15; "Track N" and no colour when it has none).
// A right click on a lane's name opens its menu (FL's track menu, view/playlistMenu.js), a
// double-click names it. A muted block (format 15, FL's mute tool) is drawn grey. A click on empty space puts the picked pattern there, also an empty one. A
// press on a block makes its pattern the picked one everywhere.
//
// The timeline is not a scrolling box: it draws the part of the song that uiState.playlist says is
// in view (scrollX in steps, the first lane, zoomX px per step, rowH px per lane), so it can zoom
// about the pointer and never draws blocks that are out of sight.
//
// What a block shows: its colour (its own, or its pattern's), a strip with its name (its own, or
// its pattern's), a small picture of everything it really plays (every instrument that has notes
// in its pattern, each in a band of its own colour; a block trimmed from the left starts part way
// into its pattern), and a line wherever its pattern starts again. A block of an empty pattern
// shows an empty body. Blocks of the picked pattern have a bright line along the top. Where blocks
// of the same pattern lie over each other in time, only the one on the highest lane plays (item 73,
// top plays first): the quiet part of a lower block is dimmed and hatched. Picked blocks are brighter with a light edge; while you work in another pane
// the edge is grey, because the keys do not act on them then.
//
// A block of an automation clip (item 58, song format 10) is drawn in the automation colour
// (--auto, or the block's own colour): a strip with the clip's name, and under it the clip's line,
// laid down again wherever the clip starts again, with a shade under it. Blocks of the clip the
// Automation window shows have the bright line along the top.
//
// Item 95, the tool row (FL's order, our own symbols, view/toolIcons.js): the magnet (its menu
// picks the snap, data/playlistSnap.json: Main, Line, Cell, (none), step and beat sizes, Bar,
// Events, Markers; the name of the snap in force beside it), then Draw, Paint, Mute, Slice, Select
// and Playback. Each button's name, what it does and its mouse moves are in data/hints.json
// ("tabSelect:plTool:<id>", "pl.snapMenu", "pl.snap.<id>"), shown in the hint bar on hover. The
// row is built so a piano roll row can be made the same way later (one button per tool).
//
// The play marker, the outline and grips round the block pointed at, the cut line of the Slice
// tool and the picture of the block a click would paint are thin layers over the canvas, moved
// without repainting the blocks. Every colour and size comes from the theme (--pl-* in
// data/themes/default.json).

import { createEditButtons } from './phoneBar.js';
import * as W from './widgets/index.js';
import { drawPatternPicture, blockPatternChoices, patternName, patternToken, patternTint } from './patterns.js';
import { STEPS_PER_BAR, TICKS_PER_STEP, placementOffset, placementQuiet, laneMuted, placementSilent, laneInfo, laneLabel } from '../song/song.js';
import { sortedPoints, autoShape } from '../song/auto.js';
import { PL_SNAPS, PL_TOOLS, PL_ZOOM, PL_GRID, brushLength, plSnapRule, plGridStep } from '../uiState.js';
import { toolIcon, createToolButtons } from './toolIcons.js';
import {
  ACTION_PL_SNAP_MENU, ACTION_PL_SNAP, ACTION_CANCEL, ACTION_LOOP_TOGGLE, ACTION_PLACE_MENU, ACTION_MARKER_ADD, ACTION_PLAYLIST_FIT, ACTION_COMPACT_TOGGLE, ACTION_FOLLOW_TOGGLE, ACTION_LANE_MUTE, ACTION_LANE_MOVE,
  ACTION_LANE_PICK, ACTION_LANE_MENU, ACTION_LANE_RENAME,
} from '../input/actions.js';
import { createPresenceLayer } from './presence.js';
import { createPlaylistMenu } from './playlistMenu.js';
import { createPatternList } from './patternList.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../song/song.js').Placement} Placement */
/** @typedef {import('../uiState.js').UiState} UiState */
/** @typedef {import('../song/session.js').Session} Session */

/**
 * The size of the timeline on screen (CSS px), measured whenever it is drawn, and how many whole
 * lanes fit under its ruler. appPlaylist.js reads it for "zoom to fit", for zooming about the
 * middle and for how far the lanes can scroll.
 */
export const playlistViewport = { w: 0, h: 0, namesW: 0, rows: 1, rulerH: 0 };

/** Steps in a beat. */
const BEAT = 4;
/** Pixels at each end of a block that grab that end instead of the block. */
const EDGE = 8;
/** A block narrower than this is all "middle": its ends are grabbed just outside it instead. */
const NARROW = 22;
/** Pixels outside each end of a narrow block that still grab that end. */
const OUTSIDE = 6;
/** The narrowest a block is drawn, however short it is. */
const MIN_BLOCK_W = 3;
/** The least room (px) a bar number needs. */
const MIN_NUMBER_GAP = 30;
/** Items 106, 107: bars of room the scroll strip keeps after the last block, and the least it stands for. */
const STRIP_AIR_BARS = 4;
const MIN_STRIP_BARS = 8;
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
 * A song step as bar . beat . step, counted from 1.
 * @param {number} step
 * @returns {string}
 */
function placeText(step) {
  const s = Math.max(0, Math.floor(step));
  return (Math.floor(s / STEPS_PER_BAR) + 1) + '.' + (Math.floor((s % STEPS_PER_BAR) / BEAT) + 1) + '.' + ((s % BEAT) + 1);
}

/**
 * Item 95: the tool row: the magnet with its snap menu, then one button per mouse tool, each with
 * its own symbol (view/toolIcons.js). Every button is a plain button with a data-action, so the
 * input layer needs nothing new; the hint bar finds its words by the action (data/hints.json).
 * Nothing in it changes size: the snap's name sits in a box as wide as its longest name.
 * @returns {{el: HTMLElement, update: (tool: string, snap: string, open: boolean) => void}}
 */
function createToolRow() {
  const row = W.el('div', 'pl-tool-row');
  row.setAttribute('role', 'toolbar');
  row.setAttribute('aria-label', 'Playlist tools');

  // The magnet: its menu picks the snap. The name of the snap in force sits beside the symbol.
  const snap = W.el('div', 'pl-snap');
  const magnet = /** @type {HTMLButtonElement} */ (W.el('button', 'pl-tool pl-snap-btn'));
  magnet.type = 'button';
  magnet.dataset.action = ACTION_PL_SNAP_MENU;
  magnet.dataset.hint = 'pl.snapMenu';
  magnet.setAttribute('aria-label', 'Snap');
  magnet.setAttribute('aria-haspopup', 'menu');
  const nameStack = W.el('span', 'pl-snap-name');
  const nameText = W.el('span', 'pl-snap-name-text');
  nameStack.append(nameText);
  // Every name lies, unseen, in the same place as the one shown: the longest sets the width.
  for (const q of PL_SNAPS) if (!q.sep) { const g = W.el('span', 'pl-snap-name-ghost', q.label); g.setAttribute('aria-hidden', 'true'); nameStack.append(g); }
  magnet.append(toolIcon('snap'), nameStack, W.el('span', 'choice-caret'));
  const pop = W.el('div', 'pl-snap-pop');
  pop.hidden = true;
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const list = W.el('div', 'pl-snap-list');
  list.setAttribute('role', 'menu');
  /** @type {Map<string, HTMLElement>} */
  const items = new Map();
  for (const q of PL_SNAPS) {
    if (q.sep) { list.append(W.el('div', 'pl-snap-sep')); continue; }
    const item = /** @type {HTMLButtonElement} */ (W.el('button', 'pl-snap-item'));
    item.type = 'button';
    item.dataset.action = ACTION_PL_SNAP;
    item.dataset.id = q.id;
    item.dataset.hint = 'pl.snap.' + q.id;
    item.setAttribute('role', 'menuitemradio');
    // Too fine for where blocks can sit in the song (whole 16th steps): shown, not pickable.
    if (q.fine) { item.classList.add('is-fine'); item.setAttribute('aria-disabled', 'true'); }
    item.append(W.el('span', 'pl-snap-dot'), W.el('span', 'pl-snap-label', q.label));
    items.set(q.id, item);
    list.append(item);
  }
  pop.append(backdrop, list);
  snap.append(magnet, pop);

  // Item 110: the tool buttons are shared with the piano roll (view/toolIcons.js).
  const tools = createToolButtons(PL_TOOLS, 'plTool');
  row.append(snap, tools.el);

  let shown = '';
  return {
    el: row,
    update(tool, snapId, open) {
      const key = tool + '|' + snapId + '|' + open;
      if (key === shown) return;
      shown = key;
      tools.update(tool);
      const cur = PL_SNAPS.find((q) => !q.sep && q.id === snapId);
      W.setText(nameText, cur ? cur.label : '');
      for (const [id, item] of items) {
        W.setClass(item, 'is-current', id === snapId);
        item.setAttribute('aria-checked', id === snapId ? 'true' : 'false');
      }
      pop.hidden = !open;
      W.setClass(snap, 'is-open', open);
      magnet.setAttribute('aria-expanded', open ? 'true' : 'false');
    },
  };
}

/**
 * @param {{defs: Defs, screen?: Object<string, string>, phone?: boolean}} ctx   screen: words of the screens (data/hints.json "screen"); phone: item 64, phone mode
 */
export function createPlaylistPane(ctx) {
  const pads = ctx.defs.drums.pads.length;
  const lanes = Math.max(1, ctx.defs.limits.maxLanes || 1);

  // ---- head tools: the snap and the mouse tools, the block menu, markers, the loop, zoom ----
  const toolRow = createToolRow();
  const blockBtn = button('pill-btn pl-head-btn pl-block-btn', 'Block', ACTION_PLACE_MENU, 'The picked blocks: name, colour, which pattern they play, a copy of their own, split, loop, duplicate');
  const markerBtn = button('pill-btn pl-head-btn', '+ Marker', ACTION_MARKER_ADD, 'Add a marker at the play start (or Alt+T). Click a marker to play from it, drag it to move it, double-click it to name it, right click removes it.');
  // The same switch as the top bar's Loop (batch 2): its words are in data/hints.json ("loopToggle").
  const loopBtn = button('pill-btn pl-head-btn', 'Loop', ACTION_LOOP_TOGGLE);
  // Batch 2 (item 22 H): follow the play marker (the same switch as the Piano roll's); its words are
  // in data/hints.json ("followToggle").
  const followBtn = button('pill-btn pl-head-btn follow-btn', 'Follow', ACTION_FOLLOW_TOGGLE);
  const spacer = W.el('span', 'pl-tools-space');
  const zoomX = W.createFader({
    def: { id: 'zoomX', name: 'Zoom in time', kind: 'number', min: PL_ZOOM.zoomX.min, max: PL_ZOOM.zoomX.max, default: PL_ZOOM.zoomX.start, curve: 'exp', unit: '' },
    scope: 'pl', orient: 'h', label: 'Zoom in time',
  });
  zoomX.el.classList.add('pl-zoom');
  zoomX.el.dataset.hint = 'Zoom in time (also the wheel over the ruler, or Ctrl + wheel over the timeline; double-click to reset)';
  const zoomY = W.createFader({
    def: { id: 'rowH', name: 'Row height', kind: 'number', min: PL_ZOOM.rowH.min, max: PL_ZOOM.rowH.max, default: PL_ZOOM.rowH.start, curve: 'lin', unit: '' },
    scope: 'pl', orient: 'h', label: 'Row height',
  });
  zoomY.el.classList.add('pl-zoom');
  zoomY.el.dataset.hint = 'Taller or shorter lanes (also Alt + wheel over the timeline; double-click to reset)';
  const fitBtn = button('pill-btn pl-head-btn', 'Fit', ACTION_PLAYLIST_FIT, 'Zoom so the whole song shows');
  // The zoom controls stay together when the head wraps.
  const zooms = W.el('div', 'pl-zooms');
  zooms.append(W.el('span', 'pl-zoom-mark', '↔'), zoomX.el, W.el('span', 'pl-zoom-mark', '↕'), zoomY.el, fitBtn);
  // Item 74: Compact (the same switch as the Sequencer's): its words are in data/hints.json.
  const compactBtn = button('pill-btn pl-head-btn compact-btn', 'Compact', ACTION_COMPACT_TOGGLE);
  // Item 91: what belongs together sits in a shaded cluster (the other windows' look): the tools
  // and the snap | Block, Marker, Loop | Follow | the zooms and Fit | Compact.
  /** @param {string} cls @param {HTMLElement[]} kids @returns {HTMLElement} */
  const cluster = (cls, kids) => { const c = W.el('span', 'pl-cluster ' + cls); c.append(...kids); return c; };
  const zoomCluster = cluster('pl-cluster-zoom', [zooms]);
  const viewCluster = cluster('pl-cluster-view', [compactBtn]);
  // Item 1 of the tidy list (Jon, a): on the PC the zooms and Compact ride at the right of the
  // window's title bar, so the tool row fits one line in the default desk; in phone mode the title
  // bar is hidden, so they stay at the end of the tool row.
  const tools = [
    cluster('pl-cluster-tools', [toolRow.el]),
    cluster('pl-cluster-edit', [blockBtn, markerBtn, loopBtn]),
    cluster('pl-cluster-follow', [followBtn]),
  ];
  /** @type {HTMLElement[]} */
  const barTools = [];
  if (ctx.phone) tools.push(spacer, zoomCluster, viewCluster);
  else barTools.push(zoomCluster, viewCluster);
  // Item 64: on a phone, Copy, Paste and Duplicate as buttons (there are no Ctrl keys).
  if (ctx.phone) tools.splice(2, 0, createEditButtons(ctx.screen, 'pl-cluster pl-cluster-clip'));

  // ---- body ----
  const body = W.el('div', 'playlist');
  // No browser menu anywhere in the playlist: right click removes.
  body.dataset.noMenu = '1';
  // The pattern list: every pattern of the song, the picked one marked.
  const patterns = createPatternList();
  const side = W.el('div', 'pl-side');
  side.append(patterns.el);

  const main = W.el('div', 'pl-main');
  const corner = W.el('div', 'pl-corner');
  const where = W.el('span', 'pl-where');
  where.dataset.hint = 'Bar . beat . step under the pointer';
  corner.append(where);
  const names = W.el('div', 'pl-names');
  const area = W.el('div', 'pl-area');
  const head = W.el('div', 'play-marker pl-head');
  head.hidden = true;
  // The layers over the rows (clipped to them, so nothing shows over the ruler).
  const over = W.el('div', 'pl-over');
  const glow = W.el('div', 'pl-block-glow');
  glow.append(W.el('span', 'pl-grip pl-grip-start'), W.el('span', 'pl-grip pl-grip-end'));
  const cutLine = W.el('div', 'pl-cut');
  const preview = W.el('div', 'pl-preview');
  glow.hidden = cutLine.hidden = preview.hidden = true;
  over.append(preview, glow, cutLine);
  const menu = createPlaylistMenu(ctx.screen);

  /** @type {{song: Song, ui: UiState, session: Session}|null} */
  let view = null;
  /** The numbers the timeline is drawn with, worked out at every update (see measure). */
  const geo = { rulerH: 28, rowH: 30, zoomX: 7, scrollX: 0, scrollY: 0 };
  /** The blocks on screen, in the order they were drawn. */
  /** @type {{id: string, x: number, y: number, w: number, h: number}[]} */
  let blocks = [];
  /** The markers' flags on screen. */
  /** @type {{id: string, x: number, y: number, w: number, h: number}[]} */
  let flags = [];

  const sharp = W.createSharpCanvas('pl-canvas', (c, w, h) => draw(c, w, h));
  const others = createPresenceLayer();
  sharp.canvas.dataset.hint = 'pl.grid';
  // Item 79: a bright bar on the end of the loop region under the pointer (it can be dragged).
  const loopGrip = W.el('div', 'pl-loop-grip');
  loopGrip.hidden = true;
  // Item 120: a light over the bar of the ruler under the pointer, or over the loop region.
  const rulerGlow = W.el('div', 'pl-ruler-glow');
  rulerGlow.hidden = true;
  area.append(sharp.canvas, over, rulerGlow, loopGrip, head, others.el);
  // Items 106, 107: the scroll strip above the ruler (drag through the song; its thumb's ends zoom).
  const strip = W.createScrollStrip('playlist', { zoom: true });
  main.append(corner, strip.el, names, area);
  body.append(side, main, menu.el);

  /** Works out the numbers the timeline is drawn with from the screens' state and the theme. @returns {void} */
  function measure() {
    if (!view) return;
    const pl = view.ui.playlist;
    geo.rulerH = Math.round(W.tokenPx('--pl-ruler-h', 28));
    geo.rowH = Math.max(1, Math.round(pl.rowH));
    geo.zoomX = pl.zoomX;
    geo.scrollX = pl.scrollX;
    geo.scrollY = pl.scrollY;
  }

  /**
   * @param {number} step
   * @returns {number} the x of a song step on the canvas
   */
  function xOf(step) {
    return (step - geo.scrollX) * geo.zoomX;
  }

  /**
   * @param {number} index   a lane (0 = "Track 1")
   * @returns {number} the y of the top of that lane on the canvas
   */
  function yOfRow(index) {
    return geo.rulerH + (index - geo.scrollY) * geo.rowH;
  }

  /**
   * How many steps apart lines or numbers must be to keep a gap of at least `gap` px: 1 step,
   * a beat, a bar, then 2, 4, 8... bars.
   * @param {number} gap
   * @returns {number}
   */
  function stride(gap) {
    return plGridStep(geo.zoomX, gap);
  }

  /**
   * What a block is called on screen: its own name, else its pattern's.
   * @param {Song} song
   * @param {Placement} pmt
   * @param {boolean} long   room for the long form ("Pattern 3" instead of "3")
   * @returns {string}
   */
  function blockLabel(song, pmt, long) {
    if (pmt.name) return pmt.name;
    const clip = song.autos ? song.autos[pmt.patternId] : null;
    if (clip) return clip.name || 'Automation';
    const pat = song.patterns[pmt.patternId];
    if (pat && pat.name) return pat.name;
    const n = song.patternOrder.indexOf(pmt.patternId);
    return n < 0 ? '' : (long ? 'Pattern ' + (n + 1) : String(n + 1));
  }

  /**
   * Item 73, top plays first: for every block that lies under a block of the same pattern on a
   * higher lane, the stretches where it is quiet (song.js placementQuiet, the same rule the
   * sequencer plays by). A block on a muted lane (song format 14) is quiet all through and counts
   * as not there, so the block under it is not marked where it plays in its place.
   * @param {Song} song
   * @returns {Map<string, number[][]>} placement id -> [[startStep, endStep], ...]
   */
  function quietBlocks(song) {
    /** @type {Map<string, Placement[]>} */
    const byPattern = new Map();
    for (const p of Object.values(song.placements)) {
      if (!song.patterns[p.patternId] || placementSilent(song, p)) continue;
      const list = byPattern.get(p.patternId);
      if (list) list.push(p); else byPattern.set(p.patternId, [p]);
    }
    /** @type {Map<string, number[][]>} */
    const out = new Map();
    for (const list of byPattern.values()) {
      if (list.length < 2) continue;
      for (const p of list) {
        const quiet = placementQuiet(p, list);
        if (quiet.length) out.set(p.id, quiet);
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- drawing

  /**
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function draw(c, w, h) {
    blocks = [];
    flags = [];
    playlistViewport.w = w;
    playlistViewport.h = h;
    if (!view) return;
    const { song, ui, session } = view;
    const pl = ui.playlist;
    const font = W.token('--font-ui');
    const rulerH = geo.rulerH;
    const rowH = geo.rowH;
    const firstStep = Math.floor(geo.scrollX);
    const lastStep = geo.scrollX + w / geo.zoomX;
    const lineW = W.tokenPx('--pl-grid-line-w', 1);
    const rowsBottom = Math.min(h, yOfRow(lanes));
    playlistViewport.rows = Math.max(1, Math.floor((h - rulerH) / rowH));
    playlistViewport.rulerH = rulerH;

    // ---- lanes ----
    c.fillStyle = W.token('--bg-panel');
    c.fillRect(0, rulerH, w, h - rulerH);
    for (let i = geo.scrollY; i < lanes; i++) {
      const y = yOfRow(i);
      if (y > h) break;
      c.fillStyle = i % 2 ? W.token('--pl-row-alt') : W.token('--pl-row');
      c.fillRect(0, y, w, rowH);
      c.fillStyle = W.token('--pl-lane-line');
      c.fillRect(0, y + rowH - 1, w, 1);
    }
    if (rowsBottom > rulerH) {
      // Every other bar a shade lighter (every other group of bars when zoomed far out).
      const group = Math.max(STEPS_PER_BAR, stride(PL_GRID.lineGapPx * 2));
      c.fillStyle = W.token('--pl-bar-alt');
      for (let s = Math.floor(firstStep / (group * 2)) * group * 2 + group; s < lastStep; s += group * 2) {
        c.fillRect(xOf(s), rulerH, group * geo.zoomX, rowsBottom - rulerH);
      }
      // Lines: steps and beats when there is room, bars, and a stronger line every fourth bar.
      const every = stride(PL_GRID.lineGapPx);
      for (let s = Math.ceil(firstStep / every) * every; s <= lastStep; s += every) {
        const x = Math.round(xOf(s));
        if (s % (STEPS_PER_BAR * 4) === 0) c.fillStyle = W.token('--pl-bar4-line');
        else if (s % STEPS_PER_BAR === 0) c.fillStyle = W.token('--pl-bar-line');
        else if (s % BEAT === 0) c.fillStyle = W.token('--pl-beat-line');
        else c.fillStyle = W.token('--pl-step-line');
        c.fillRect(x, rulerH, lineW, rowsBottom - rulerH);
      }
    }
    // The loop region, faint over the rows.
    const loop = session.loop;
    if (loop.on) {
      const a = Math.max(0, xOf(loop.startStep));
      const b = Math.min(w, xOf(loop.endStep));
      if (b > a) { c.fillStyle = W.token('--loop-wash'); c.fillRect(a, rulerH, b - a, h - rulerH); }
    }
    // Markers and the play start: thin lines down the rows.
    const markers = Object.values(song.markers || {}).sort((p, q) => p.step - q.step);
    c.fillStyle = W.token('--pl-marker-line');
    for (const m of markers) { const x = Math.round(xOf(m.step)); if (x >= 0 && x <= w) c.fillRect(x, rulerH, 1, h - rulerH); }
    const startX = Math.round(xOf(session.fromStep));
    if (startX >= 0 && startX <= w) { c.fillStyle = W.token('--pl-start-line'); c.fillRect(startX, rulerH, 1, h - rulerH); }

    // ---- blocks ----
    const look = {
      gap: W.tokenPx('--pl-block-gap', 2), radius: W.tokenPx('--pl-block-radius', 3), edgeW: W.tokenPx('--pl-block-edge-w', 1),
      pickedW: W.tokenPx('--pl-picked-line-w', 2), headH: Math.round(W.tokenPx('--pl-block-head-h', 13)),
      fontPx: Math.round(W.tokenPx('--pl-block-font', 11)), bg: W.token('--pl-block-bg'), fill: W.tokenNumber('--pl-block-fill', 0.26),
      head: W.tokenNumber('--pl-block-head', 0.6), edge: W.tokenNumber('--pl-block-edge', 0.85),
      text: W.token('--pl-block-text'), picked: W.token(ui.focus === 'playlist' ? '--pl-block-picked' : '--pl-block-picked-idle'),
      pickedFill: W.token('--pl-block-picked-fill'), repeat: W.token('--block-repeat-line'),
      current: W.token('--pl-block-current'), currentW: W.tokenPx('--pl-block-current-w', 2),
      quietWash: W.token('--pl-block-quiet-wash'), quietHatch: W.token('--pl-block-quiet-hatch'),
      quietGap: Math.max(3, W.tokenPx('--pl-block-quiet-hatch-gap', 7)), quietEdge: W.token('--pl-block-quiet-edge'),
      emptyText: W.token('--pl-block-empty-text'), patternId: ui.patternId,
      // Batch 4: a block on a muted lane is dimmed all over by the same wash as a quiet stretch.
      mutedWash: W.token('--pl-block-quiet-wash'),
      // Song format 15: a muted block is drawn grey (FL's mute tool).
      mutedFilter: 'grayscale(' + W.tokenNumber('--pl-block-muted-gray', 1) + ') brightness(' + W.tokenNumber('--pl-block-muted-bright', 0.62) + ')',
    };
    const quietMap = quietBlocks(song);
    c.save();
    c.beginPath();
    c.rect(0, rulerH, w, h - rulerH);
    c.clip();
    // The picked blocks are drawn last, so their light edge is never under a neighbour.
    /** @type {Placement[]} */
    const list = [];
    for (const pmt of Object.values(song.placements)) if (!pl.picked.has(pmt.id)) list.push(pmt);
    for (const pmt of Object.values(song.placements)) if (pl.picked.has(pmt.id)) list.push(pmt);
    for (const pmt of list) {
      const pat = song.patterns[pmt.patternId];
      const clip = !pat && song.autos ? song.autos[pmt.patternId] : null;
      if (!pat && !clip) continue;
      const y = yOfRow(pmt.lane) + look.gap;
      const x = xOf(pmt.startStep);
      const bw = Math.max(MIN_BLOCK_W, pmt.lengthSteps * geo.zoomX - 1);
      const bh = rowH - look.gap * 2;
      if (x + bw < 0 || x > w || y + bh < rulerH || y > h) continue;
      // A block plays every instrument of its pattern, so no single instrument's mute dims it. A
      // muted block (song format 15) is drawn grey all through, its picked edge too.
      if (pmt.muted === true) { c.save(); c.filter = look.mutedFilter; }
      if (clip) drawAutoBlock(c, song, clip, pmt, { x, y, w: bw, h: bh }, look, pl.picked.has(pmt.id), font, ui.auto.clipId);
      else drawBlock(c, song, pmt, { x, y, w: bw, h: bh }, look, quietMap.get(pmt.id) || null, pl.picked.has(pmt.id), font);
      if (pmt.muted === true) c.restore();
      // Batch 4 (item 17 E): the lane is muted: its blocks (patterns and automation clips) do not
      // play, so the whole block is dimmed, name and all.
      if (laneMuted(song, pmt.lane)) {
        c.save();
        box(c, x, y, bw, bh, look.radius);
        c.fillStyle = look.mutedWash;
        c.fill();
        c.restore();
      }
      blocks.push({ id: pmt.id, x, y, w: bw, h: bh });
    }
    // Item 66: a Shift-drag's copies, faint, where they would land when the button is let go.
    if (pl.ghost) {
      for (const g of pl.ghost) {
        const pat = song.patterns[g.patternId];
        const clip = !pat && song.autos ? song.autos[g.patternId] : null;
        const y = yOfRow(g.lane) + look.gap;
        const x = xOf(g.startStep);
        const bw = Math.max(MIN_BLOCK_W, g.lengthSteps * geo.zoomX - 1);
        const bh = rowH - look.gap * 2;
        if (x + bw < 0 || x > w || y + bh < rulerH || y > h) continue;
        c.globalAlpha = W.tokenNumber('--pl-copy-alpha', 0.45);
        c.fillStyle = pat ? W.token(patternToken(pat)) : clip && clip.color >= 0 ? W.token('--track-' + clip.color) : W.token('--auto');
        box(c, x, y, bw, bh, look.radius);
        c.fill();
        c.globalAlpha = 1;
        c.strokeStyle = W.token('--pl-copy-line');
        c.setLineDash([4, 3]);
        c.lineWidth = 1;
        box(c, Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(bw) - 1, Math.round(bh) - 1, look.radius);
        c.stroke();
        c.setLineDash([]);
      }
    }
    // The selection box.
    if (pl.box) {
      const b = pl.box;
      c.fillStyle = W.token('--accent-fill');
      c.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      c.strokeStyle = W.token('--accent');
      c.setLineDash([4, 3]);
      c.lineWidth = 1;
      c.strokeRect(Math.round(b.x0) + 0.5, Math.round(b.y0) + 0.5, Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0));
      c.setLineDash([]);
    }
    // Item 92: the knife of a right-click-and-hold drag, and a cut line on each block where it
    // would be cut when the button is let go.
    if (pl.knife) {
      const k = pl.knife;
      c.strokeStyle = W.token('--pl-cut-line');
      c.lineWidth = 2;
      for (const cutAt of k.cuts) {
        const r = blocks.find((q) => q.id === cutAt.id);
        if (!r) continue;
        const x = Math.round(xOf(cutAt.step));
        c.beginPath();
        c.moveTo(x, r.y);
        c.lineTo(x, r.y + r.h);
        c.stroke();
      }
      c.lineWidth = 1;
      c.setLineDash([4, 3]);
      c.beginPath();
      c.moveTo(k.x0, k.y0);
      c.lineTo(k.x1, k.y1);
      c.stroke();
      c.setLineDash([]);
    }
    c.restore();

    drawRuler(c, w, markers, startX, font);
  }

  /**
   * One block.
   * @param {CanvasRenderingContext2D} c
   * @param {Song} song
   * @param {Placement} pmt
   * @param {{x: number, y: number, w: number, h: number}} r
   * @param {any} look
   * @param {number[][]|null} quiet  item 73: the stretches (song steps) where a block of the same
   *                           pattern on a higher lane plays instead, so this one is quiet
   * @param {boolean} isPicked
   * @param {string} font
   * @returns {void}
   */
  function drawBlock(c, song, pmt, r, look, quiet, isPicked, font) {
    const pat = song.patterns[pmt.patternId];
    // The block's own colour, else its pattern's.
    const color = typeof pmt.color === 'number' && pmt.color >= 0 ? W.token('--track-' + pmt.color) : W.token(patternToken(pat));
    const strength = 1;
    const headH = Math.min(look.headH, Math.max(0, r.h - 6));
    c.save();
    box(c, r.x, r.y, r.w, r.h, look.radius);
    c.clip();
    c.fillStyle = look.bg;
    c.fillRect(r.x, r.y, r.w, r.h);
    c.globalAlpha = look.fill * strength;
    c.fillStyle = color;
    c.fillRect(r.x, r.y, r.w, r.h);
    c.globalAlpha = look.head * strength;
    c.fillRect(r.x, r.y, r.w, headH);
    if (isPicked) { c.globalAlpha = 1; c.fillStyle = look.pickedFill; c.fillRect(r.x, r.y, r.w, r.h); }
    // The notes it plays: the pattern laid down again and again from where the block starts in it.
    const len = Math.max(1, pat.lengthSteps);
    const offset = placementOffset(pmt) % len;
    const bodyY = r.y + headH + 1;
    const bodyH = r.h - headH - 3;
    let drawn = 0;
    if (bodyH >= 3) {
      for (let s = -offset; s < pmt.lengthSteps; s += len) {
        const px = r.x + s * geo.zoomX;
        if (px + len * geo.zoomX < 0 || px > playlistViewport.w) continue;
        c.globalAlpha = strength;
        // Everything the pattern holds: every instrument that has notes in it, in its own colour.
        drawn = drawPatternPicture(c, song, pat, { x: px + 1, y: bodyY, w: len * geo.zoomX - 2, h: bodyH }, len, (n) => W.token('--track-' + n), pads);
        // Where the pattern starts again.
        if (s > 0) { c.globalAlpha = 1; c.fillStyle = look.repeat; c.fillRect(Math.round(px), r.y + headH, 1, r.h - headH); }
      }
      // An empty pattern: say so, when there is room (it is a real block; it plays nothing yet).
      if (!drawn && r.w > 54 && bodyH >= 9) {
        const left = Math.max(r.x, 0);
        c.globalAlpha = 1;
        c.fillStyle = look.emptyText;
        c.font = '500 ' + Math.min(look.fontPx, bodyH) + 'px ' + font;
        c.textBaseline = 'middle';
        c.textAlign = 'left';
        c.fillText('empty', left + 5, bodyY + bodyH / 2, Math.max(0, r.x + r.w - left - 8));
      }
    }
    // Item 73: the stretches a block of the same pattern on a higher lane plays instead: dimmed,
    // with slanted lines and a thin line where the quiet part begins and ends.
    if (quiet) {
      c.globalAlpha = 1;
      for (const q of quiet) {
        const qx0 = Math.max(r.x, r.x + (q[0] - pmt.startStep) * geo.zoomX);
        const qx1 = Math.min(r.x + r.w, r.x + (q[1] - pmt.startStep) * geo.zoomX);
        if (!(qx1 > qx0)) continue;
        c.fillStyle = look.quietWash;
        c.fillRect(qx0, r.y, qx1 - qx0, r.h);
        c.save();
        c.beginPath();
        c.rect(qx0, r.y, qx1 - qx0, r.h);
        c.clip();
        c.strokeStyle = look.quietHatch;
        c.lineWidth = 1;
        c.beginPath();
        // Lines at 45 degrees, lined up to the canvas so neighbouring stretches meet.
        const g = look.quietGap;
        for (let lx = Math.floor((qx0 - r.h) / g) * g; lx < qx1; lx += g) {
          c.moveTo(lx + 0.5, r.y + r.h);
          c.lineTo(lx + r.h + 0.5, r.y);
        }
        c.stroke();
        c.restore();
        c.fillStyle = look.quietEdge;
        if (q[0] > pmt.startStep) c.fillRect(Math.round(qx0), r.y, 1, r.h);
        if (q[1] < pmt.startStep + pmt.lengthSteps) c.fillRect(Math.round(qx1) - 1, r.y, 1, r.h);
      }
    }
    // Its name, on the strip.
    c.globalAlpha = 1;
    if (r.w > 12 && headH >= 8) {
      const left = Math.max(r.x, 0);
      c.fillStyle = look.text;
      c.font = '650 ' + Math.min(look.fontPx, headH - 1) + 'px ' + font;
      c.textBaseline = 'middle';
      c.textAlign = 'left';
      c.fillText(blockLabel(song, pmt, r.w > 78), left + 5, r.y + headH / 2 + 0.5, Math.max(0, r.x + r.w - left - 8));
    }
    c.restore();
    // Its edge: the colour, or the light edge of a picked block.
    c.globalAlpha = isPicked ? 1 : look.edge * strength;
    c.strokeStyle = isPicked ? look.picked : color;
    c.lineWidth = isPicked ? look.pickedW : look.edgeW;
    const inset = c.lineWidth / 2;
    box(c, r.x + inset, r.y + inset, r.w - inset * 2, r.h - inset * 2, look.radius);
    c.stroke();
    c.globalAlpha = 1;
    // A block of the picked pattern: a bright line along its top, over its edge.
    if (pmt.patternId === look.patternId && r.w > 6) {
      c.fillStyle = look.current;
      c.fillRect(r.x + 2, r.y, r.w - 4, look.currentW);
    }
  }

  /**
   * One block of an automation clip (item 58): its colour, a strip with its name, and the clip's
   * line, looped like a pattern from where the block starts in it.
   * @param {CanvasRenderingContext2D} c
   * @param {Song} song
   * @param {any} clip
   * @param {Placement} pmt
   * @param {{x: number, y: number, w: number, h: number}} r
   * @param {any} look
   * @param {boolean} isPicked
   * @param {string} font
   * @param {string} shownClip   the clip the Automation window shows
   * @returns {void}
   */
  function drawAutoBlock(c, song, clip, pmt, r, look, isPicked, font, shownClip) {
    const color = typeof pmt.color === 'number' && pmt.color >= 0 ? W.token('--track-' + pmt.color) : W.token('--auto');
    const headH = Math.min(look.headH, Math.max(0, r.h - 6));
    c.save();
    box(c, r.x, r.y, r.w, r.h, look.radius);
    c.clip();
    c.fillStyle = W.token('--auto-block-bg');
    c.fillRect(r.x, r.y, r.w, r.h);
    c.globalAlpha = look.head;
    c.fillStyle = color;
    c.fillRect(r.x, r.y, r.w, headH);
    c.globalAlpha = 1;
    if (isPicked) { c.fillStyle = look.pickedFill; c.fillRect(r.x, r.y, r.w, r.h); }
    // The line, pass by pass.
    const len = Math.max(1, clip.lengthSteps);
    const offset = placementOffset(pmt) % len;
    const bodyY = r.y + headH + 3;
    const bodyH = r.h - headH - 6;
    const pts = sortedPoints(clip);
    if (bodyH >= 3 && pts.length) {
      const Y = (/** @type {number} */ v) => bodyY + (1 - v) * bodyH;
      const passW = len * geo.zoomX;
      for (let s = -offset; s < pmt.lengthSteps; s += len) {
        const px = r.x + s * geo.zoomX;
        if (px + passW < 0 || px > playlistViewport.w) continue;
        const X = (/** @type {number} */ tick) => px + (tick / (len * TICKS_PER_STEP)) * passW;
        /** @type {{x: number, y: number}[]} */
        const path = [{ x: px, y: Y(pts[0].value) }];
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i];
          path.push({ x: X(a.tick), y: Y(a.value) });
          const b = pts[i + 1];
          if (b && b.tick > a.tick && a.tension !== 0 && a.value !== b.value) {
            const n = Math.max(2, Math.min(24, Math.round((X(b.tick) - X(a.tick)) / 4)));
            for (let k = 1; k < n; k++) path.push({ x: X(a.tick + (b.tick - a.tick) * (k / n)), y: Y(a.value + (b.value - a.value) * autoShape(k / n, a.tension)) });
          }
        }
        path.push({ x: px + passW, y: Y(pts[pts.length - 1].value) });
        c.beginPath();
        c.moveTo(path[0].x, bodyY + bodyH);
        for (const p of path) c.lineTo(p.x, p.y);
        c.lineTo(path[path.length - 1].x, bodyY + bodyH);
        c.closePath();
        c.fillStyle = W.token('--auto-fill');
        c.fill();
        c.beginPath();
        path.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
        c.strokeStyle = color;
        c.lineWidth = Math.max(1, W.tokenPx('--auto-line-w', 2) / 2 + 0.5);
        c.stroke();
        if (s > 0) { c.fillStyle = look.repeat; c.fillRect(Math.round(px), r.y + headH, 1, r.h - headH); }
      }
    }
    if (r.w > 12 && headH >= 8) {
      const left = Math.max(r.x, 0);
      c.fillStyle = look.text;
      c.font = '650 ' + Math.min(look.fontPx, headH - 1) + 'px ' + font;
      c.textBaseline = 'middle';
      c.textAlign = 'left';
      c.fillText(blockLabel(song, pmt, true), left + 5, r.y + headH / 2 + 0.5, Math.max(0, r.x + r.w - left - 8));
    }
    c.restore();
    c.globalAlpha = isPicked ? 1 : look.edge;
    c.strokeStyle = isPicked ? look.picked : color;
    c.lineWidth = isPicked ? look.pickedW : look.edgeW;
    const inset = c.lineWidth / 2;
    box(c, r.x + inset, r.y + inset, r.w - inset * 2, r.h - inset * 2, look.radius);
    c.stroke();
    c.globalAlpha = 1;
    if (clip.id === shownClip && r.w > 6) {
      c.fillStyle = look.current;
      c.fillRect(r.x + 2, r.y, r.w - 4, look.currentW);
    }
  }

  /**
   * Items 128, 129: the ruler's three bands, top to bottom: the markers' flags (0..flagY), the loop
   * lane (flagY..loopY, half of what is under the flags) and the play-position band (loopY..the
   * ruler's foot: bar numbers, beat ticks and the play start's mark). Nothing of one sits in another.
   * @returns {{flagY: number, loopY: number}}
   */
  function rulerBands() {
    const rulerH = geo.rulerH;
    const flagY = Math.min(Math.round(W.tokenPx('--pl-flag-band-h', 17)), Math.round(rulerH * 0.4));
    return { flagY, loopY: flagY + Math.round((rulerH - flagY) / 2) };
  }

  /**
   * The ruler: markers in its top band, the loop in the band under them, and bar numbers, beat ticks
   * and the play start in its bottom band (items 128, 129).
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {import('../song/song.js').Marker[]} markers   in time order
   * @param {number} startX    the x of the play start
   * @param {string} font
   * @returns {void}
   */
  function drawRuler(c, w, markers, startX, font) {
    if (!view) return;
    const { session } = view;
    const rulerH = geo.rulerH;
    const { flagY: bandY, loopY } = rulerBands();
    const startH = W.tokenPx('--pl-start-h', 8);
    const lastStep = geo.scrollX + w / geo.zoomX;
    c.fillStyle = W.token('--pl-ruler-bg');
    c.fillRect(0, 0, w, rulerH);
    // Item 91: the marker lane, the upper part where the flags sit, is a band of its own.
    c.fillStyle = W.token('--pl-marker-band');
    c.fillRect(0, 0, w, bandY);
    c.fillStyle = W.token('--pl-marker-band-line');
    c.fillRect(0, bandY - 1, w, 1);
    // Items 128, 129: the loop lane, a band of its own between the flags and the bar numbers.
    c.fillStyle = W.token('--pl-loop-lane');
    c.fillRect(0, bandY, w, loopY - bandY);
    c.fillStyle = W.token('--pl-marker-band-line');
    c.fillRect(0, loopY - 1, w, 1);
    // The loop region: a band in the loop lane, with a solid cap at each end. Item 109: only while
    // the loop is on (off, there is no region: the song plays through and goes round at its end).
    const loop = session.loop;
    if (loop.on && loop.endStep > loop.startStep) {
      const a = xOf(loop.startStep);
      const b = xOf(loop.endStep);
      if (b > 0 && a < w) {
        c.fillStyle = W.token('--pl-loop');
        c.globalAlpha = W.tokenNumber('--pl-loop-band', 0.3);
        c.fillRect(a, bandY, b - a, loopY - 1 - bandY);
        c.globalAlpha = 1;
        c.fillRect(a, bandY, b - a, 2);
        c.fillRect(Math.round(a), bandY, 2, loopY - 1 - bandY);
        c.fillRect(Math.round(b) - 2, bandY, 2, loopY - 1 - bandY);
      }
    }
    // Ticks and numbers.
    const size = W.tokenPx('--pl-ruler-font', 11);
    const tick = stride(PL_GRID.lineGapPx);
    const numbered = Math.max(STEPS_PER_BAR, stride(MIN_NUMBER_GAP));
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    for (let s = Math.ceil(Math.floor(geo.scrollX) / tick) * tick; s <= lastStep; s += tick) {
      const x = Math.round(xOf(s));
      const bar = s % STEPS_PER_BAR === 0;
      c.fillStyle = W.token('--pl-ruler-tick');
      // Item 91: every fourth bar a stronger line, the ruler's whole height.
      if (s % (STEPS_PER_BAR * 4) === 0) {
        c.fillStyle = W.token('--pl-ruler-bar4');
        c.fillRect(x, 0, 1, rulerH);
        c.fillStyle = W.token('--pl-ruler-tick');
      } else if (bar) c.fillRect(x, loopY, 1, rulerH - loopY);
      else if (s % BEAT === 0) c.fillRect(x, rulerH - 5, 1, 5);
      else c.fillRect(x, rulerH - 3, 1, 3);
      if (bar && s % numbered === 0) {
        c.fillStyle = W.token('--pl-ruler-text');
        c.font = '700 ' + Math.round(size) + 'px ' + font;
        c.fillText(String(s / STEPS_PER_BAR + 1), x + 4, loopY + (rulerH - startH - loopY) / 2 + 1);
      } else if (!bar && s % BEAT === 0 && BEAT * geo.zoomX >= size * 2.6) {
        c.fillStyle = W.token('--pl-ruler-text-dim');
        c.font = '500 ' + Math.round(size * 0.88) + 'px ' + font;
        c.fillText(String((s % STEPS_PER_BAR) / BEAT + 1), x + 4, loopY + (rulerH - startH - loopY) / 2 + 1);
      }
    }
    // Markers: a flag with the name, on a pole down to the rows.
    const mSize = Math.round(W.tokenPx('--pl-marker-font', 10));
    c.font = '650 ' + mSize + 'px ' + font;
    const flagH = Math.max(8, bandY - 2);
    for (const m of markers) {
      const x = Math.round(xOf(m.step));
      const label = m.name || 'Marker';
      const fw = Math.min(140, Math.ceil(c.measureText(label).width) + 9);
      if (x + fw < 0 || x > w) continue;
      c.fillStyle = W.token('--pl-marker-flag');
      c.fillRect(x, 1, 2, rulerH - 1);
      box(c, x, 1, fw, flagH, 2);
      c.fill();
      c.fillStyle = W.token('--pl-marker-text');
      c.fillText(label, x + 5, 1 + flagH / 2 + 0.5, fw - 7);
      flags.push({ id: m.id, x, y: 0, w: fw, h: flagH + 2 });
    }
    // The play start: a mark that points down at the rows.
    if (startX >= -6 && startX <= w + 6) {
      c.fillStyle = W.token('--pl-start');
      c.beginPath();
      c.moveTo(startX + 0.5, rulerH);
      c.lineTo(startX - 5.5, rulerH - 8);
      c.lineTo(startX + 6.5, rulerH - 8);
      c.closePath();
      c.fill();
    }
    c.fillStyle = W.token('--line-1');
    c.fillRect(0, rulerH - 1, w, 1);
  }

  // ---------------------------------------------------------------- what is where

  /**
   * What is under (x, y) on the canvas.
   * @param {number} x
   * @param {number} y
   * @returns {import('../input/surfaces/playlist.js').PlaylistHit|null}
   */
  function hit(x, y) {
    if (!view) return null;
    const { song, ui } = view;
    const pl = ui.playlist;
    const step = Math.max(0, geo.scrollX + x / geo.zoomX);
    // Item 95: the snap in force (the magnet's menu), and what Events and Markers pull to.
    const rule = plSnapRule(pl, ui);
    /** @type {import('../input/surfaces/playlist.js').PlaylistHit} */
    const base = {
      part: 'none', lane: -1, step, x, y, zoomX: geo.zoomX, rowH: geo.rowH, snap: rule.unit, snapMode: rule.mode, snapPull: PL_GRID.pullPx,
      markerSteps: Object.values(song.markers || {}).map((m) => m.step), tool: pl.tool,
      blocks, placements: song.placements, picked: pl.picked, fresh: pl.fresh,
    };
    if (y < geo.rulerH) {
      // The newest flag is drawn on top, so look from the end.
      for (let i = flags.length - 1; i >= 0; i--) {
        const f = flags[i];
        if (x >= f.x - 4 && x <= f.x + f.w + 1 && y <= f.h) {
          const m = song.markers ? song.markers[f.id] : null;
          return Object.assign(base, { part: /** @type {'marker'} */ ('marker'), markerId: f.id, markerStep: m ? m.step : undefined });
        }
      }
      // Item 79: the loop region's ends are grabbed a few px either side of them; inside it, the
      // whole region is moved (a narrow region keeps a third of itself for each end). Items 128,
      // 129: only in the loop lane; the band of bar numbers under it is the play position's.
      const loop = view.session.loop;
      const lane = y < rulerBands().loopY;
      const a = xOf(loop.startStep);
      const b = xOf(loop.endStep);
      const grab = W.tokenPx('--pl-loop-grab', 6);
      const inner = Math.min(grab, (b - a) / 3);
      /** @type {'ruler'|'loopStart'|'loopEnd'|'loop'|'scrub'} */
      let part = lane ? 'ruler' : 'scrub';
      // Item 109: the region is there to grab only while the loop is on (it is only drawn then).
      if (lane && loop.on && loop.endStep > loop.startStep) {
        if (x >= a - grab && x < a + inner) part = 'loopStart';
        else if (x > b - inner && x <= b + grab) part = 'loopEnd';
        else if (x >= a + inner && x <= b - inner) part = 'loop';
      }
      return Object.assign(base, { part, loop: { on: loop.on, startStep: loop.startStep, endStep: loop.endStep } });
    }
    const row = Math.floor((y - geo.rulerH) / geo.rowH) + geo.scrollY;
    const lane = row >= 0 && row < lanes ? row : -1;
    base.lane = lane;
    // Blocks, the ones drawn last (the picked ones) first. Inside a block its ends grab the edge;
    // a narrow block is all middle, and its ends are grabbed just outside it.
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i];
      if (y < b.y || y > b.y + b.h || x < b.x || x > b.x + b.w) continue;
      const zone = b.w < NARROW ? 0 : Math.min(EDGE, b.w / 4);
      const part = x < b.x + zone ? 'blockStart' : x > b.x + b.w - zone ? 'blockEnd' : 'block';
      return Object.assign(base, { part: /** @type {any} */ (part), placementId: b.id });
    }
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i];
      if (b.w >= NARROW || y < b.y || y > b.y + b.h) continue;
      if (x >= b.x - OUTSIDE && x < b.x) return Object.assign(base, { part: /** @type {'blockStart'} */ ('blockStart'), placementId: b.id });
      if (x > b.x + b.w && x <= b.x + b.w + OUTSIDE) return Object.assign(base, { part: /** @type {'blockEnd'} */ ('blockEnd'), placementId: b.id });
    }
    return Object.assign(base, { part: /** @type {'row'|'none'} */ (lane >= 0 ? 'row' : 'none') });
  }

  /**
   * The layers that follow the pointer: the outline and grips of the block pointed at, the cut
   * line of the Slice tool, the picture of the block a click would paint, the cursor and the
   * place read-out.
   * @param {UiState} ui
   * @returns {void}
   */
  function drawHover(ui) {
    const pl = ui.playlist;
    const hv = pl.hover;
    const song = view ? view.song : null;
    const b = hv && hv.id ? blocks.find((q) => q.id === hv.id) : null;
    const onBlock = !!b && !!hv && hv.part.startsWith('block');
    const splitting = onBlock && pl.tool === 'slice';
    over.style.top = geo.rulerH + 'px';
    glow.hidden = !onBlock || splitting;
    if (b && onBlock && !splitting) {
      glow.style.transform = 'translate(' + Math.round(b.x) + 'px,' + Math.round(b.y - geo.rulerH) + 'px)';
      glow.style.width = Math.round(b.w) + 'px';
      glow.style.height = Math.round(b.h) + 'px';
      W.setClass(glow, 'is-start', !!hv && hv.part === 'blockStart');
      W.setClass(glow, 'is-end', !!hv && hv.part === 'blockEnd');
      // A narrow block has no room for grips: its ends are grabbed just outside it.
      W.setClass(glow, 'is-narrow', b.w < NARROW);
    }
    // The Slice tool: a line where the cut would be, when it is inside the block.
    const p = b && song ? song.placements[b.id] : null;
    const cutOk = splitting && !!p && !!hv && hv.step > p.startStep && hv.step < p.startStep + p.lengthSteps;
    cutLine.hidden = !cutOk;
    if (b && hv && cutOk) {
      cutLine.style.transform = 'translate(' + Math.round(xOf(hv.step)) + 'px,' + Math.round(b.y - geo.rulerH) + 'px)';
      cutLine.style.height = Math.round(b.h) + 'px';
    }
    // The Draw tool over empty space: the block a click would paint (nothing while blocks are
    // picked, because a click then only lets go of them).
    let painting = false;
    // Item 92: not while the knife is out, nor where a block now lies (a paint run went over it).
    const covered = !!song && !!hv && Object.values(song.placements).some((q) => q.lane === hv.lane && q.startStep <= hv.step && hv.step < q.startStep + q.lengthSteps);
    if (song && hv && hv.part === 'row' && (pl.tool === 'draw' || pl.tool === 'paint') && !pl.picked.size && !pl.knife && !covered) {
      // Item 58: the Draw tool puts down an automation clip when one of its blocks was pressed last.
      const auto = ui.paintAuto && song.autos ? song.autos[ui.paintAuto] : null;
      const pat = auto ? { id: auto.id, lengthSteps: auto.lengthSteps, color: auto.color, name: auto.name, parts: {} } : song.patterns[ui.patternId];
      const ti = hv.lane;
      if (pat && ti >= 0) {
        // Item 66: as long as the block last clicked or resized, when it was a block of this pattern.
        let length = brushLength(pl, pat.id, pat.lengthSteps);
        for (const q of Object.values(song.placements)) if (q.lane === ti && q.startStep > hv.step) length = Math.min(length, q.startStep - hv.step);
        painting = true;
        const gap = W.tokenPx('--pl-block-gap', 2);
        preview.style.transform = 'translate(' + Math.round(xOf(hv.step)) + 'px,' + Math.round(yOfRow(ti) - geo.rulerH + gap) + 'px)';
        preview.style.width = Math.max(MIN_BLOCK_W, Math.round(length * geo.zoomX - 1)) + 'px';
        preview.style.height = Math.round(geo.rowH - gap * 2) + 'px';
        // The picture of the block a click would put there carries the picked pattern's colour and name.
        preview.style.setProperty('--track-color', auto ? (auto.color >= 0 ? 'var(--track-' + auto.color + ')' : 'var(--auto)') : patternTint(/** @type {any} */ (pat)));
        W.setText(preview, length * geo.zoomX > 60 ? (auto ? auto.name : patternName(song, pat.id)) : '');
      }
    }
    preview.hidden = !painting;
    // Item 120: the bar of the ruler under the pointer (a click plays from there), or the loop
    // region (a drag moves it), lit. Only set when what is pointed at changes.
    let gx = 0;
    let gw = 0;
    let gy = 0;
    let loopLit = false;
    const bands = rulerBands();
    let gh = 0;
    if (hv && view && (hv.part === 'ruler' || hv.part === 'scrub')) {
      const bar = Math.floor(hv.step / STEPS_PER_BAR) * STEPS_PER_BAR;
      gx = xOf(bar);
      gw = Math.max(6, STEPS_PER_BAR * geo.zoomX);
      // Items 128, 129: lit in the band it is in (the loop lane, or the play position's band).
      gy = hv.part === 'ruler' ? bands.flagY : bands.loopY;
      gh = hv.part === 'ruler' ? bands.loopY - bands.flagY : geo.rulerH - bands.loopY;
    } else if (hv && view && hv.part === 'loop') {
      const l = view.session.loop;
      gx = xOf(l.startStep);
      gw = (l.endStep - l.startStep) * geo.zoomX;
      gy = bands.flagY;
      gh = bands.loopY - bands.flagY;
      loopLit = true;
    }
    rulerGlow.hidden = gw <= 0;
    if (gw > 0) {
      rulerGlow.style.transform = 'translate(' + Math.round(gx) + 'px,' + gy + 'px)';
      rulerGlow.style.width = Math.round(gw) + 'px';
      rulerGlow.style.height = gh + 'px';
      W.setClass(rulerGlow, 'is-loop', loopLit);
    }
    // Item 79: the end of the loop region that a drag would move.
    const edge = hv && view && (hv.part === 'loopStart' || hv.part === 'loopEnd') ? (hv.part === 'loopStart' ? view.session.loop.startStep : view.session.loop.endStep) : -1;
    loopGrip.hidden = edge < 0;
    if (edge >= 0) {
      loopGrip.style.height = (bands.loopY - bands.flagY) + 'px';
      loopGrip.style.transform = 'translate(' + Math.round(xOf(edge)) + 'px,' + bands.flagY + 'px)';
    }
    let cursor = '';
    if (hv) {
      if (pl.tool === 'mute' && hv.part.startsWith('block')) cursor = 'pointer';
      // Item 95: the Playback tool plays from anywhere on the lanes; the Slice tool cuts anywhere.
      else if (pl.tool === 'play' && (hv.part === 'row' || hv.part.startsWith('block'))) cursor = 'pointer';
      else if (pl.tool === 'slice' && hv.part === 'row') cursor = 'crosshair';
      else if (hv.part === 'blockStart' || hv.part === 'blockEnd') cursor = splitting ? 'crosshair' : 'ew-resize';
      else if (hv.part === 'block') cursor = splitting ? 'crosshair' : 'grab';
      else if (hv.part === 'loopStart' || hv.part === 'loopEnd') cursor = 'ew-resize';
      else if (hv.part === 'loop') cursor = 'grab';
      else if (hv.part === 'marker' || hv.part === 'ruler' || hv.part === 'scrub') cursor = 'pointer';
      else if (hv.part === 'row' && pl.tool === 'select') cursor = 'crosshair';
    }
    sharp.canvas.style.cursor = cursor;
    W.setText(where, hv && hv.part !== 'none' ? placeText(hv.step) : '');
  }

  // ---------------------------------------------------------------- the DOM parts

  /** The lane names, rebuilt only when what shows changed. */
  let namesKey = '';
  /**
   * The names of the lanes in view: their own (song format 15), else "Track 1", "Track 2"... with
   * their own colour as a strip down the left and a tint. Batch 4 (item 17 E, song format 14):
   * before the name, the lane's light, the FL way: lit while the lane's blocks play, dark while it
   * is muted; a click mutes or unmutes it for everyone in the room. A right click on the name opens
   * the lane's menu (FL's track menu); a double-click names the lane.
   * @param {Song} song
   * @returns {void}
   */
  function drawNames(song) {
    const key = geo.scrollY + '|' + geo.rowH + '|' + lanes + '|' + JSON.stringify(song && song.lanes ? song.lanes : {});
    if (key === namesKey) return;
    namesKey = key;
    const rows = [];
    for (let i = geo.scrollY; i < lanes; i++) {
      const info = laneInfo(song, i);
      const off = info.muted;
      const label = laneLabel(song, i);
      const row = W.el('div', 'pl-name');
      row.style.height = geo.rowH + 'px';
      row.dataset.hint = 'pl.lane|' + label;
      // Item 92: Shift + wheel over the name moves the lane up or down (input/pointer.js).
      row.dataset.wheelAction = ACTION_LANE_MOVE;
      row.dataset.wheelShift = '1';
      row.dataset.lane = String(i);
      // Song format 15: a click picks the lane (F2 renames it), a double-click names it, a right
      // click opens its menu.
      row.dataset.action = ACTION_LANE_PICK;
      row.dataset.dblaction = ACTION_LANE_RENAME;
      row.dataset.context = ACTION_LANE_MENU;
      W.setClass(row, 'is-alt', i % 2 === 1);
      W.setClass(row, 'is-muted', off);
      W.setClass(row, 'is-colored', info.color >= 0);
      W.setClass(row, 'is-named', !!info.name);
      if (info.color >= 0) row.style.setProperty('--lane-color', 'var(--track-' + info.color + ')');
      const light = button('pl-light', '', ACTION_LANE_MUTE);
      light.dataset.lane = String(i);
      light.dataset.hint = (off ? 'pl.laneMuted' : 'pl.laneMute') + '|' + label;
      light.setAttribute('aria-label', (off ? 'Unmute' : 'Mute') + ' ' + label);
      light.setAttribute('aria-pressed', off ? 'true' : 'false');
      W.setClass(light, 'is-on', off);
      const text = W.el('span', 'pl-name-text', label);
      text.title = label;
      row.append(light, text);
      rows.push(row);
    }
    names.replaceChildren(...rows);
  }

  /**
   * The screen box of a lane's name (for its menu), or the top of the names when it is out of view.
   * @param {number} lane
   * @returns {{left: number, top: number, bottom: number}}
   */
  function laneAnchor(lane) {
    const row = names.querySelector('[data-lane="' + lane + '"]');
    const r = (row instanceof HTMLElement ? row : names).getBoundingClientRect();
    return { left: r.left, top: r.top, bottom: row ? r.bottom : r.top };
  }

  /**
   * What the block menu needs to know about the picked blocks.
   * @param {Song} song
   * @param {UiState} ui
   * @returns {import('./playlistMenu.js').BlockInfo|null}
   */
  function blockInfo(song, ui) {
    /** @type {Placement[]} */
    const list = [];
    for (const id of ui.playlist.picked) { const p = song.placements[id]; if (p) list.push(p); }
    if (!list.length) return null;
    const first = list[0];
    const sameName = list.every((p) => (p.name || '') === (first.name || ''));
    const sameColor = list.every((p) => p.color === first.color);
    const choices = blockPatternChoices(song, ui.playlist.picked);
    const samePattern = list.every((p) => p.patternId === first.patternId);
    const quietMap = quietBlocks(song);
    return {
      count: list.length,
      name: sameName ? first.name || '' : '',
      label: blockLabel(song, Object.assign({}, first, { name: '' }), true),
      color: sameColor ? (typeof first.color === 'number' ? first.color : -1) : -2,
      patternColor: samePattern ? patternTint(song.patterns[first.patternId]) : '',
      patterns: choices ? choices.names : null,
      pattern: choices && samePattern ? choices.ids.indexOf(first.patternId) : -1,
      quiet: list.some((p) => quietMap.has(p.id)),
    };
  }

  return {
    tools,
    barTools,
    el: body,
    surfaces: [{ name: 'playlist', element: sharp.canvas, hit }, strip.surface],
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @param {Session} session
     * @returns {void}
     */
    update(song, ui, session) {
      view = { song, ui, session };
      measure();
      const pl = ui.playlist;
      // The corner is exactly as tall as the strip and the ruler are drawn (whole px), so names and
      // lanes line up.
      main.style.gridTemplateRows = Math.round(W.tokenPx('--scroll-strip-h', 12)) + 'px ' + geo.rulerH + 'px minmax(0, 1fr)';
      // Items 106, 107: the strip stands for the song and a few bars after its last block, and
      // always holds what is in view.
      const shownW = playlistViewport.w > 0 ? playlistViewport.w : area.clientWidth;
      let end = 0;
      for (const p of Object.values(song.placements)) end = Math.max(end, p.startStep + p.lengthSteps);
      const visible = Math.max(1, shownW / geo.zoomX);
      strip.update({ start: geo.scrollX, visible, total: Math.max(end + STRIP_AIR_BARS * STEPS_PER_BAR, MIN_STRIP_BARS * STEPS_PER_BAR) });
      patterns.update(song, ui);
      drawNames(song);
      toolRow.update(pl.tool, pl.snap, ui.openChoice === 'pl|snap');
      zoomX.update({ value: pl.zoomX });
      zoomY.update({ value: pl.rowH });
      W.setClass(loopBtn, 'is-on', session.loop.on);
      loopBtn.setAttribute('aria-pressed', session.loop.on ? 'true' : 'false');
      W.setClass(followBtn, 'is-on', !!ui.follow);
      followBtn.setAttribute('aria-pressed', ui.follow ? 'true' : 'false');
      W.setClass(body, 'is-compact', !!ui.compact);
      W.setClass(compactBtn, 'is-on', !!ui.compact);
      compactBtn.setAttribute('aria-pressed', ui.compact ? 'true' : 'false');
      const info = blockInfo(song, ui);
      W.setText(blockBtn, info && info.count > 1 ? info.count + ' blocks' : 'Block');
      W.setClass(blockBtn, 'is-ready', !!info);
      W.setClass(blockBtn, 'is-open', !!ui.plMenu && ui.plMenu.kind === 'block');
      sharp.redraw();
      drawHover(ui);

      // The menu: under the Block button, or under the marker's flag.
      const m = ui.plMenu;
      if (m && m.kind === 'block' && info) {
        menu.update(ui, { kind: 'block', anchor: blockBtn.getBoundingClientRect(), block: info });
      } else if (m && m.kind === 'marker' && song.markers && song.markers[m.id]) {
        const f = flags.find((q) => q.id === m.id);
        const box0 = sharp.canvas.getBoundingClientRect();
        const left = box0.left + (f ? Math.max(0, f.x) : 0);
        const top = box0.top + (f ? f.h : geo.rulerH);
        menu.update(ui, { kind: 'marker', anchor: { left, top, bottom: top }, marker: { id: m.id, name: song.markers[m.id].name, place: placeText(song.markers[m.id].step) } });
      } else if (m && m.kind === 'lane' && m.lane >= 0 && m.lane < lanes) {
        const info = laneInfo(song, m.lane);
        const count = Object.values(song.placements).filter((p) => p.lane === m.lane).length;
        const mutedCount = Object.values(song.placements).filter((p) => p.lane === m.lane && p.muted === true).length;
        menu.update(ui, {
          kind: 'lane', anchor: laneAnchor(m.lane),
          lane: { lane: m.lane, number: m.lane + 1, name: info.name, label: laneLabel(song, m.lane), color: info.color, blocks: count, muted: mutedCount, first: m.lane === 0, last: m.lane === lanes - 1, naming: !!m.naming },
        });
      } else menu.update(ui, null);
    },
    /**
     * What is under the pointer changed (nothing else did).
     * @param {UiState} ui
     * @returns {void}
     */
    hover(ui) { if (view) drawHover(ui); },
    /**
     * Other players' pointers on the timeline.
     * @param {{id: string, name: string, color: number, step: number, row: number}[]} list   row: the lane
     * @returns {void}
     */
    presence(list) {
      if (!view) { others.update([]); return; }
      others.update(list.map((p) => ({ id: p.id, name: p.name, color: p.color, x: xOf(p.step), y: yOfRow(p.row) + geo.rowH / 2 }))
        .filter((d) => d.x >= 0 && d.x <= area.clientWidth && d.y >= geo.rulerH && d.y <= area.clientHeight));
    },
    /**
     * The playhead at a song step (null hides it).
     * @param {number|null} step
     * @returns {void}
     */
    playhead(step) {
      if (step === null || !view) { head.hidden = true; return; }
      const x = xOf(step);
      if (x < 0 || x > area.clientWidth) { head.hidden = true; return; }
      head.hidden = false;
      head.style.transform = 'translateX(' + x + 'px)';
    },
  };
}
