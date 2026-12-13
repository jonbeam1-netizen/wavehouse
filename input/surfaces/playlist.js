// What the pointer means on the playlist (the song timeline).
//
// On the lanes (the FL way, item 66, and item 92: the FL mouse):
//   Draw tool, click empty space     put the picked pattern there (snapped; an empty pattern too), as
//                                    long as the block last clicked or resized when that was a block of
//                                    this pattern, else the pattern's whole length (uiState brush);
//                                    keep the button down and drag to move the new block (one undo step).
//                                    While blocks are picked, a click on empty space only lets go
//                                    of them, so a click "away" never drops a block.
//   Draw tool, Shift + drag on empty space   paint a run: copies of the brush back to back along the
//                                    lane, wherever the drag goes (FL's paint drag; one undo step)
//   Select tool, drag on empty space draw a box: the blocks in it are picked. With any tool,
//                                    Ctrl + drag does the same, and Ctrl + Shift + drag adds to the
//                                    picked ones (with the Select tool Shift + drag adds too)
//   Paint tool, press and drag on empty space   paint a run: copies of the brush back to back along
//                                    the lane, wherever the drag goes (FL's Paint tool; one undo step)
//   Slice tool, click a block        cut it in two at the pointer (snapped)
//   Slice tool, drag                 a straight up-and-down cut line at the pointer's place (snapped):
//                                    let go and every block it crosses is cut there (one undo step);
//                                    Shift + drag: a slanted line, each block cut where it crosses it
//   Playback tool, press and hold    the song plays from there (snapped) while the button is held, and
//                                    stops when it is let go; dragging plays from where the pointer
//                                    goes (scrub). The play start stays where it was
//   Draw tool, press a block         its pattern becomes the picked pattern everywhere, and its pattern
//                                    and length are what the next click on empty space puts down. It
//                                    does not pick the block (other picked blocks are let go)
//   Select tool, press a block       pick it, and its pattern becomes the picked pattern everywhere
//   Ctrl (+ Shift) or Shift click a block   only adds it to, or takes it from, the picked blocks
//   drag a block                     move it (all the picked blocks when it is one of them) in time
//                                    (snapped) and up or down to other lanes
//   Shift + drag a block             a copy of it (of the picked blocks when it is one of them) follows
//                                    the pointer and lands where the button is let go; the originals stay
//   drag a block's left or right edge   stretch or shorten the picked blocks from that edge
//                                    (the left edge trims the start: what plays stays where it is); the
//                                    grabbed block's new length is what the next click puts down.
//                                    Shift + drag an edge: the same, and the picked blocks stay as they are
//   Alt while dragging               snap to single steps instead of the snap choice
// Snap (item 95, the magnet's menu): the hit carries the snap in force (snap: steps, snapMode):
//   'grid'    a click lands in the cell it is in, a drag on the nearest line (Bar, Beat, Step,
//             Cell, Main, (none) = single steps)
//   'line'    a click and a drag both land on the nearest line drawn at the zoom (Line)
//   'events'  the start or end of another block when one is near (snapPull px), else single steps
//   'markers' a marker (or the song's start) when one is near, else single steps
//   double-click a block             open its pattern in the piano roll
//   right-click a block              remove it; keep the button down and drag to rub out more: every
//                                    block the pointer's path crosses, however fast (one undo step)
//   right-click and hold on empty space, then drag   a knife: let go and every block the line
//                                    crosses is cut there (snapped; Alt: single steps; one undo step)
//   Shift + Alt + wheel over a block nudge it (the picked blocks when it is one of them) by the snap
// Muting blocks (song format 15, FL's mute tool; a muted block is grey and does not play):
//   Mute tool, click a block         mute it, or unmute it; keep the button down and drag: every block
//                                    the pointer passes gets the same (one undo step). Ctrl + drag still
//                                    draws a box, a right click still removes
//   double right-click empty space   picks the Mute tool (FL)
//   Right Alt + click a block        mute the picked blocks (or this one), or unmute them when it is muted
//                                    (FL's "mute selected"); Alt+M and Alt+Shift+M do it from the keys
// Zooming (FL):
//   Ctrl + right-drag                zoom to the area dragged over
//   Ctrl + right click (no drag)     back to the view before that zoom; with none, the whole song shows,
//                                    and the next Ctrl + right click goes back
//   Ctrl + Shift + right click a block   zoom to that block
// On the ruler (item 79, the FL way; item 109 made it simpler; items 128, 129: three bands, the
// markers' flags on top, the loop lane under them, the bar numbers at the foot):
//   click or drag on the bar numbers   move the play start (it follows the pointer); never the loop
//   click                            set where Song mode starts playing (snapped); a click outside
//                                    the loop region also clears the loop (it switches off)
//   drag along it outside the loop   draw a new loop region (snapped)
//   drag the loop's left or right end   move that end (to the nearest grid line; the loop stays at
//                                    least one grid step long)
//   drag inside the loop             move the whole loop, its length kept (snapped)
//   (every drag turns the loop on; Alt: single steps; Escape mid-drag puts it back)
//   right click on the loop region   clear the loop (item 109)
//   double-click                     clear the loop: it switches off (item 92, FL's "delete the time
//                                    selection"); markers are added with the + Marker button or Alt+T
//   The region only shows (and is only there to grab) while the loop is on. With the loop off, Song
//   mode plays the whole song and goes back to bar 1 after its last bar (engine/seq/sequencer.js).
// The Select tool (item 109, FL's time selection): a box dragged over the lanes also makes the time
//   it spans the loop region (snapped), and turns the loop on.
//   a marker: click plays from it, drag moves it, double-click opens its menu, right-click removes it
// Everywhere:
//   wheel                            scroll up and down; Shift + wheel sideways; Ctrl + wheel zooms
//                                    in time at the pointer; Alt + wheel makes the rows taller or shorter
//   middle button drag               scroll
// The lane names (view/playlistPane.js; input/pointer.js data-wheel-action): Shift + wheel over a
// name moves the lane up or down.
//
// The view's hit(x, y) returns a PlaylistHit (below). Moves and resizes are sent relative to where
// the blocks were when the drag began (origin), so appPlaylist.js can make each step one exact
// edit and keep blocks on one lane from ever overlapping.

import {
  ACTION_SONG_SEEK, ACTION_LOOP_SET, ACTION_PLACE_PAINT, ACTION_PLACE_PICK, ACTION_PLACE_SELECT, ACTION_PLACE_BOX, ACTION_PLACE_MOVE, ACTION_PLACE_COPY,
  ACTION_PLACE_RESIZE, ACTION_PLACE_REMOVE, ACTION_PLACE_SPLIT, ACTION_PLACE_OPEN, ACTION_MARKER_MOVE,
  ACTION_MARKER_REMOVE, ACTION_MARKER_MENU, ACTION_VIEW_CHANGE, ACTION_SURFACE_HOVER,
  ACTION_PLACE_PAINT_RUN, ACTION_PLACE_KNIFE, ACTION_PLACE_SLICE, ACTION_PLACE_MUTE, ACTION_TAB_SELECT,
  ACTION_ZOOM_AREA, ACTION_UNZOOM, ACTION_PL_AUDITION,
} from '../actions.js';
import { pointerAt } from './pianoRoll.js';
import { placeStart, placeEnd, placeLength, placeOffset } from '../../song/song.js';
import { idsOnStroke, crossings } from '../pathHit.js';

/**
 * @typedef {Object} PlaylistHit
 * @property {'ruler'|'loopStart'|'loopEnd'|'loop'|'scrub'|'marker'|'block'|'blockStart'|'blockEnd'|'row'|'none'} part
 *                                    on the ruler: 'loopStart' / 'loopEnd' grab an end of the loop
 *                                    region, 'loop' is inside it, 'ruler' is the rest
 * @property {number} lane             the lane under the pointer (0 = "Track 1"), -1 for none
 * @property {string} [placementId]    the block under the pointer
 * @property {string} [markerId]       the marker under the pointer
 * @property {number} step             song step under the pointer (fractions, 0 or more)
 * @property {number} x
 * @property {number} y
 * @property {number} zoomX            CSS px per step
 * @property {number} rowH             CSS px per lane
 * @property {number} snap             steps the snap in force snaps to (item 95: uiState.plSnapRule)
 * @property {'grid'|'line'|'events'|'markers'} [snapMode]   how it snaps (see the top of this file)
 * @property {number[]} [markerSteps]  where the markers are (the Markers snap)
 * @property {number} [markerStep]     where the marker under the pointer is
 * @property {number} [snapPull]       px: how near a block end or a marker pulls (Events, Markers)
 * @property {'draw'|'paint'|'mute'|'slice'|'select'|'play'} tool
 * @property {{id: string, x: number, y: number, w: number, h: number}[]} blocks   the blocks on screen
 * @property {Object<string, import('../../song/song.js').Placement>} placements   every block of the song (song format 20: read their places with placeStart and its kin)
 * @property {Set<string>} picked      the picked blocks
 * @property {string[]} fresh          the blocks the press in progress has just painted
 * @property {{on: boolean, startStep: number, endStep: number}} [loop]   the loop region (on the ruler)
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/**
 * How the playlist's mouse feels: data/tuning.json "input" > "playlist" (rule 6; its "about" says what
 * each number does). The game hands them over at the start (setPlaylistTuning, from startInput); these
 * are used only by a page that does not (a check or tool page).
 *   dragPx     pixels the pointer must move before a press becomes a drag
 *   wheelX, wheelY   how much of the wheel's pixels become scrolling (a notch is about 100 px)
 *   zoomPerPx  how fast the wheel zooms: the zoom doubles about every 350 px of wheel
 *   holdMs     item 92: how long the right button must be held still on empty space before a drag is a knife
 *   nudgePx    pixels of wheel that make one nudge
 */
const PL_DEFAULTS = Object.freeze({ dragPx: 3, wheelX: 0.5, wheelY: 0.012, zoomPerPx: 0.002, holdMs: 350, nudgePx: 100 });
/** @type {typeof PL_DEFAULTS} */
let N = PL_DEFAULTS;

/**
 * The feel numbers of the playlist's mouse (data/tuning.json "input" > "playlist"); a number left out
 * (or not a positive number) keeps its default.
 * @param {any} t
 * @returns {void}
 */
export function setPlaylistTuning(t) {
  /** @type {any} */
  const next = Object.assign({}, PL_DEFAULTS);
  if (t && typeof t === 'object') {
    for (const k of Object.keys(PL_DEFAULTS)) if (typeof t[k] === 'number' && Number.isFinite(t[k]) && t[k] > 0) next[k] = t[k];
  }
  N = Object.freeze(next);
}

/** @returns {number} now, in ms (the pointer's own clock; nothing here times sound) */
function now() {
  return performance.now();
}

/**
 * The snap a press works with, taken from the hit when the press began (item 95).
 * @typedef {Object} SnapSpec
 * @property {number} u           steps between grid lines (item 96: a part of a step for blocks, with a
 *                                part-step or triplet snap; the ruler, the loop and markers: whole steps)
 * @property {string} mode        'grid' | 'line' | 'events' | 'markers'
 * @property {number[]|null} pts  the places that pull (Events, Markers), else null
 * @property {number} zoomX       px per step
 * @property {number} pull        px: how near a place pulls
 */

/**
 * @param {PlaylistHit} h
 * @param {Set<string>} [except]   blocks that do not pull (the ones being moved)
 * @param {number} [exceptMarker]  a marker step that does not pull (the marker being moved)
 * @param {boolean} [blocks]        for blocks (item 96, song format 20): a snap finer than a step is
 *                                  kept; otherwise (the ruler, the loop, markers) single steps at the finest
 * @returns {SnapSpec}
 */
function snapOf(h, except, exceptMarker, blocks) {
  const mode = h.snapMode || 'grid';
  /** @type {number[]|null} */
  let pts = null;
  if (mode === 'events') {
    pts = [0];
    for (const id of Object.keys(h.placements)) {
      if (except && except.has(id)) continue;
      const p = h.placements[id];
      pts.push(placeStart(p), placeEnd(p));
    }
  } else if (mode === 'markers') {
    pts = [0];
    let skipped = false;
    for (const m of h.markerSteps || []) {
      if (!skipped && m === exceptMarker) { skipped = true; continue; }
      pts.push(m);
    }
  }
  const u = blocks ? (h.snap > 0 ? h.snap : 1) : Math.max(1, h.snap || 1);
  return { u, mode, pts, zoomX: h.zoomX, pull: h.snapPull || 12 };
}

/**
 * The step size in use: the snap's, or single steps while Alt is held or with Events / Markers.
 * @param {SurfaceContext} ctx
 * @param {SnapSpec} sp
 * @returns {number}
 */
function unit(ctx, sp) {
  return ctx.mods.alt || sp.pts ? 1 : sp.u;
}

/**
 * The place that pulls a step to it (Events, Markers), or null when none is near enough.
 * @param {SnapSpec} sp
 * @param {number} step
 * @returns {number|null}
 */
function pulled(sp, step) {
  if (!sp.pts) return null;
  let best = null;
  let gap = Infinity;
  for (const p of sp.pts) {
    const d = Math.abs(p - step);
    if (d < gap) { gap = d; best = p; }
  }
  return best !== null && gap * sp.zoomX <= sp.pull ? best : null;
}

/**
 * Where a step lands with the snap: 'floor' for a click (the cell it is in), 'round' for a drag
 * (the nearest line). Line rounds both; Events and Markers take a near place, else single steps;
 * Alt: single steps.
 * @param {SurfaceContext} ctx
 * @param {SnapSpec} sp
 * @param {number} step
 * @param {'floor'|'round'} how
 * @returns {number}
 */
function land(ctx, sp, step, how) {
  if (!ctx.mods.alt) {
    const p = pulled(sp, step);
    if (p !== null) return p;
  }
  const u = unit(ctx, sp);
  if (how === 'floor' && (ctx.mods.alt || sp.mode !== 'line')) return floorTo(step, u);
  return roundTo(step, u);
}

/**
 * @param {number} step
 * @param {number} u
 * @returns {number} the grid line at or before the step
 */
function floorTo(step, u) {
  // A hair of give, so a line a part of a step lands on (1/3 step) is not lost to rounding.
  return Math.max(0, Math.floor(step / u + 1e-9) * u);
}

/**
 * @param {number} step
 * @param {number} u
 * @returns {number} the nearest grid line
 */
function roundTo(step, u) {
  return Math.max(0, Math.round(step / u) * u);
}

/** The parts of the ruler (item 79: the loop region's ends and inside are parts of their own). */
const RULER_PARTS = new Set(['ruler', 'loopStart', 'loopEnd', 'loop', 'scrub']);

/**
 * @param {PlaylistHit|null} h
 * @returns {boolean} the pointer is on the ruler (not on a marker)
 */
function onRuler(h) {
  return !!h && RULER_PARTS.has(h.part);
}

/**
 * The loop region a ruler drag makes, from where it began to where the pointer is now.
 * @param {SurfaceContext} ctx
 * @param {any} d   the ruler drag
 * @param {PlaylistHit} h
 * @returns {{a: number, b: number}}
 */
function loopOf(ctx, d, h) {
  const sp = d.sp;
  const u = unit(ctx, sp);
  const o = d.orig;
  if (d.grab === 'start') {
    // The grabbed end goes to the nearest grid line; the other end stays.
    const a = Math.min(land(ctx, sp, o.startStep + (h.step - d.step0), 'round'), o.endStep - u);
    return { a: Math.max(0, a), b: o.endStep };
  }
  if (d.grab === 'end') {
    const b = Math.max(land(ctx, sp, o.endStep + (h.step - d.step0), 'round'), o.startStep + u);
    return { a: o.startStep, b };
  }
  if (d.grab === 'move') {
    const len = o.endStep - o.startStep;
    const a = land(ctx, sp, o.startStep + (h.step - d.step0), 'round');
    return { a, b: a + len };
  }
  // A new region, from the grid line before the lower end to the one after the higher end.
  const hi = Math.max(d.step0, h.step);
  const a = land(ctx, sp, Math.min(d.step0, h.step), 'floor');
  const near = ctx.mods.alt ? null : pulled(sp, hi);
  const b = Math.max(a + u, near !== null ? near : Math.ceil(hi / u) * u);
  return { a, b };
}

/**
 * The blocks an action starts from, as they are now.
 * @param {string[]} ids
 * @param {PlaylistHit} h
 * @returns {{id: string, startStep: number, lengthSteps: number, offsetSteps: number, lane: number}[]}
 */
function originOf(ids, h) {
  return ids.filter((id) => h.placements[id]).map((id) => {
    const p = h.placements[id];
    // Item 96: with a part of a step where the block has one (steps with a fraction).
    return { id, startStep: placeStart(p), lengthSteps: placeLength(p), offsetSteps: placeOffset(p), lane: p.lane };
  });
}

/**
 * Tells the screens what is under the pointer, only when it changed (for the cursor, the outline
 * round a block, the cut line of the Split tool and the place read-out).
 * @param {SurfaceContext} ctx
 * @param {PlaylistHit|null} h
 * @returns {void}
 */
function showHover(ctx, h) {
  /** @type {{part: string, id: string, markerId: string, lane: number, step: number}|null} */
  let target = null;
  if (h && h.part !== 'none') {
    const sp = snapOf(h, undefined, undefined, !onRuler(h));
    // The Slice tool cuts at the nearest grid line (and its line shows on empty space too); the
    // ruler and an empty row read the grid line a click would land on; a block reads the step the
    // pointer is in.
    const step = h.tool === 'slice' && (h.part.startsWith('block') || h.part === 'row') ? land(ctx, sp, h.step, 'round')
      : onRuler(h) || h.part === 'row' ? land(ctx, sp, h.step, 'floor') : floorTo(h.step, 1);
    target = { part: h.part, id: h.placementId || '', markerId: h.markerId || '', lane: h.lane, step };
  }
  const key = target && h ? h.tool + '|' + target.part + '|' + target.id + '|' + target.markerId + '|' + target.lane + '|' + target.step : '';
  if (ctx.state.hoverKey === key) return;
  ctx.state.hoverKey = key;
  ctx.emit(ACTION_SURFACE_HOVER, { surface: 'playlist', target });
}

/**
 * How far the drag has gone, in steps: the grabbed edge (or the grabbed block's start) lands on
 * the grid, so a block that sat off the grid comes onto it.
 * @param {SurfaceContext} ctx
 * @param {any} d   the drag
 * @param {PlaylistHit} h
 * @returns {number}
 */
function dragSteps(ctx, d, h) {
  const raw = (h.x - d.x0) / d.zoomX;
  // Item 95, Events / Markers: a moved block's start or its end lands on a place that pulls,
  // whichever is nearer; with none near, single steps.
  if (!ctx.mods.alt && d.sp.pts && d.len > 0) {
    const a = pulled(d.sp, d.ref + raw);
    const b = pulled(d.sp, d.ref + d.len + raw);
    const da = a === null ? Infinity : Math.abs(a - (d.ref + raw));
    const db = b === null ? Infinity : Math.abs(b - (d.ref + d.len + raw));
    if (a !== null && da <= db) return a - d.ref;
    if (b !== null) return b - d.len - d.ref;
  }
  return land(ctx, d.sp, d.ref + raw, 'round') - d.ref;
}

/**
 * How many lanes up or down the drag has gone.
 * @param {any} d   the drag
 * @param {PlaylistHit} h
 * @returns {number}
 */
function dragLanes(d, h) {
  return d.rowH > 0 ? Math.round((h.y - d.y0) / d.rowH) : 0;
}

/**
 * The Mute tool touched blocks: the first one decides whether the drag mutes or unmutes (the other
 * way from how it is), and every block touched after it gets the same, once.
 * @param {SurfaceContext} ctx
 * @param {any} d   the mute drag
 * @param {PlaylistHit} h
 * @param {string[]} ids
 * @returns {void}
 */
function muteTouch(ctx, d, h, ids) {
  const fresh = ids.filter((id) => !d.done.has(id) && h.placements[id]);
  if (!fresh.length) return;
  if (d.value === null) d.value = h.placements[fresh[0]].muted !== true;
  for (const id of fresh) d.done.add(id);
  ctx.emit(ACTION_PLACE_MUTE, { ids: fresh, value: d.value, gesture: d.gesture });
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const playlistHandler = {
  press(ctx, hit) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    ctx.state.drag = null;
    ctx.state.painted = false;
    if (!h || h.part === 'none') return;
    let add = ctx.mods.shift || ctx.mods.ctrl;
    if (onRuler(h)) {
      // Item 79: an end of the loop region is grabbed, or its inside (the whole region moves), or
      // the rest of the ruler (a new region is drawn). Without a drag it is a click: the play start.
      // Items 128, 129: the band of bar numbers (scrub) only moves the play start, by click or drag.
      const grab = h.part === 'scrub' ? 'scrub' : h.part === 'loopStart' ? 'start' : h.part === 'loopEnd' ? 'end' : h.part === 'loop' ? 'move' : 'draw';
      const orig = h.loop ? { on: h.loop.on, startStep: h.loop.startStep, endStep: h.loop.endStep } : { on: false, startStep: 0, endStep: 1 };
      ctx.state.drag = { kind: 'ruler', grab, orig, x0: h.x, step0: h.step, sp: snapOf(h), moved: false, loop: null };
      return;
    }
    if (h.part === 'marker') {
      // The marker being moved does not pull itself (Markers snap).
      ctx.state.drag = { kind: 'marker', id: h.markerId, x0: h.x, sp: snapOf(h, undefined, h.markerStep), moved: false, gesture: '', last: -1 };
      return;
    }
    // FL's "mute selected": Right Alt + click on a block mutes the picked blocks (this one alone when
    // it is not among them), or unmutes them when the clicked one is muted. One undo step.
    if (ctx.mods.altR) {
      const id = h.placementId;
      const own = id ? h.placements[id] : null;
      if (id && own) ctx.emit(ACTION_PLACE_MUTE, { ids: h.picked.has(id) ? [...h.picked] : [id], value: own.muted !== true, gesture: ctx.newGesture() });
      return;
    }
    // Item 95, the Playback tool: the song plays from here while the button is held (Ctrl keeps the box).
    if (h.tool === 'play' && !ctx.mods.ctrl) {
      const sp = snapOf(h);
      const at = land(ctx, sp, h.step, 'floor');
      ctx.state.drag = { kind: 'play', sp, at, x0: h.x, y0: h.y, moved: false };
      ctx.emit(ACTION_PL_AUDITION, { step: at });
      return;
    }
    // Item 95, the Slice tool: a click on a block cuts it there; a drag draws a cut line, straight up
    // and down at the press (Shift: slanted), and every block it crosses is cut when it is let go.
    if (h.tool === 'slice' && !ctx.mods.ctrl && (h.part === 'row' || h.part.startsWith('block'))) {
      const sp = snapOf(h, undefined, undefined, true);
      const step = land(ctx, sp, h.step, 'round');
      ctx.state.drag = {
        kind: 'slice', sp, step, xs: h.x + (step - h.step) * h.zoomX, x0: h.x, y0: h.y, slant: ctx.mods.shift,
        id: h.placementId || '', moved: false, cuts: [], gesture: '',
      };
      return;
    }
    // The Mute tool (song format 15): a click mutes or unmutes a block; a drag gives every block the
    // pointer passes the same (the first block touched decides which). Ctrl keeps the box.
    if (h.tool === 'mute' && !add) {
      const d = { kind: 'mute', x: h.x, y: h.y, x0: h.x, y0: h.y, value: /** @type {boolean|null} */ (null), done: new Set(), gesture: ctx.newGesture(), moved: false };
      ctx.state.drag = d;
      if (h.placementId) muteTouch(ctx, d, h, [h.placementId]);
      return;
    }
    if (h.part === 'row') {
      // Item 92: Shift + drag with the Draw tool paints a run of the brush along the lane (FL's
      // paint drag); a Shift click alone paints one block.
      // Item 95: the Paint tool does it without Shift (FL's Paint tool).
      if ((ctx.mods.shift && !ctx.mods.ctrl && h.tool === 'draw') || (h.tool === 'paint' && !ctx.mods.ctrl)) {
        if (!(h.lane >= 0)) return;
        if (h.picked.size) ctx.emit(ACTION_PLACE_SELECT, { ids: [] });
        const gesture = ctx.newGesture();
        const at = land(ctx, snapOf(h, undefined, undefined, true), h.step, 'floor');
        ctx.emit(ACTION_PLACE_PAINT, { lane: h.lane, step: at, gesture });
        ctx.state.painted = true;
        ctx.state.drag = { kind: 'run', lane: h.lane, anchor: at, x0: h.x, y0: h.y, gesture, moved: false, from: at, to: at };
        return;
      }
      if (add || h.tool === 'select') {
        // A box to pick blocks with. Without a drag it only lets go of the picked ones. Ctrl + Shift
        // (and Shift with the Select tool) adds to the picked blocks.
        ctx.state.drag = { kind: 'box', x0: h.x, y0: h.y, moved: false, add: ctx.mods.shift, ids: [], time: h.tool === 'select', step0: h.step, step1: h.step, sp: snapOf(h) };
        return;
      }
      // A click "away" lets go of the picked blocks and does nothing else.
      if (h.picked.size) { ctx.emit(ACTION_PLACE_SELECT, { ids: [] }); return; }
      if ((h.tool !== 'draw' && h.tool !== 'paint') || !(h.lane >= 0)) return;
      // Painting: the block goes in at once; dragging on moves it, and the two are one undo step.
      const gesture = ctx.newGesture();
      const sp = snapOf(h, undefined, undefined, true);
      const at = land(ctx, sp, h.step, 'floor');
      ctx.emit(ACTION_PLACE_PAINT, { lane: h.lane, step: at, gesture });
      ctx.state.painted = true;
      ctx.state.drag = { kind: 'move', x0: h.x, y0: h.y, zoomX: h.zoomX, rowH: h.rowH, sp, ref: at, len: 0, origin: null, gesture, moved: false, toggle: '', only: '', last: 0, lastLane: 0, fresh: true };
      return;
    }
    const id = /** @type {string} */ (h.placementId);
    const isPicked = h.picked.has(id);
    // Shift + drag on a block's body carries a copy (a Shift click without a drag still adds it to,
    // or takes it from, the picked blocks).
    const copying = ctx.mods.shift && !ctx.mods.ctrl && h.part === 'block';
    // Item 92: Shift + drag on an edge resizes like a plain edge drag, and leaves the picked blocks
    // as they are (FL's resize in Draw mode).
    const keepPicked = ctx.mods.shift && !ctx.mods.ctrl && h.part !== 'block';
    if (keepPicked) add = false;
    if (!isPicked && !add && !keepPicked) {
      // The Select tool picks the block. The Draw tool does not (the FL way): it lets go of the
      // picked blocks, so the next click on empty space puts a block down.
      if (h.tool === 'select') ctx.emit(ACTION_PLACE_SELECT, { ids: [id] });
      else if (h.picked.size) ctx.emit(ACTION_PLACE_SELECT, { ids: [] });
    }
    // A plain press on a block: the pattern it plays is the picked pattern from now on, and its
    // pattern and length are what the next click on empty space puts down.
    if (!add) ctx.emit(ACTION_PLACE_PICK, { id });
    // What moves: every picked block when this one is among them, else this block (with Ctrl, the
    // picked ones and this one).
    const ids = isPicked ? [...h.picked] : (add && !copying ? [...h.picked, id] : [id]);
    const origin = originOf(ids, h);
    const own = h.placements[id];
    const kind = copying ? 'copy' : h.part === 'block' ? 'move' : 'resize';
    const edge = h.part === 'blockStart' ? 'start' : 'end';
    ctx.state.drag = {
      kind, edge, x0: h.x, y0: h.y, zoomX: h.zoomX, rowH: h.rowH, origin, gesture: '', moved: false, last: 0, lastLane: 0,
      // Item 95: the blocks being moved or stretched do not pull (Events).
      sp: snapOf(h, new Set(ids), undefined, true),
      // The step the grabbed thing sits on: it is what lands on the grid.
      ref: own ? (kind === 'resize' && edge === 'end' ? placeEnd(own) : placeStart(own)) : 0,
      len: own && kind !== 'resize' ? placeLength(own) : 0,
      grab: id,
      toggle: add ? id : '',
      // Let go without a drag on one of several picked blocks: only that one stays picked.
      only: !add && !keepPicked && isPicked && h.picked.size > 1 ? id : '',
    };
  },

  move(ctx, hit) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    const d = ctx.state.drag;
    if (!d || !h) return;
    if (d.kind === 'mute') {
      // Every block on the path since the last move, however fast the hand went.
      const ids = idsOnStroke(d.x, d.y, h.x, h.y, h.blocks);
      d.x = h.x;
      d.y = h.y;
      muteTouch(ctx, d, h, ids);
      return;
    }
    if (d.kind === 'play') {
      // Scrub: the song plays from where the pointer is now, each time it reaches another snap step.
      const at = land(ctx, d.sp, h.step, 'floor');
      if (at === d.at) return;
      d.at = at;
      d.moved = true;
      ctx.emit(ACTION_PL_AUDITION, { step: at });
      return;
    }
    if (d.kind === 'slice') {
      if (!d.moved && Math.hypot(h.x - d.x0, h.y - d.y0) < N.dragPx) return;
      if (!d.moved) d.gesture = ctx.newGesture();
      d.moved = true;
      /** @type {{id: string, step: number}[]} */
      const cuts = [];
      let x1 = d.xs;
      if (d.slant) {
        // Slanted: each block is cut where the line crosses it (the middle of its part inside it).
        x1 = h.x;
        const seen = new Set();
        for (const c of crossings(d.x0, d.y0, h.x, h.y, h.blocks)) {
          const p = h.placements[c.id];
          if (!p || seen.has(c.id)) continue;
          seen.add(c.id);
          const step = land(ctx, d.sp, h.step + (c.x - h.x) / h.zoomX, 'round');
          if (step > placeStart(p) && step < placeEnd(p)) cuts.push({ id: c.id, step });
        }
      } else {
        const ya = Math.min(d.y0, h.y);
        const yb = Math.max(d.y0, h.y);
        for (const b of h.blocks) {
          const p = h.placements[b.id];
          if (!p || b.y > yb || b.y + b.h < ya) continue;
          if (d.step > placeStart(p) && d.step < placeEnd(p)) cuts.push({ id: b.id, step: d.step });
        }
      }
      d.cuts = cuts;
      ctx.emit(ACTION_PLACE_KNIFE, { knife: { x0: d.slant ? d.x0 : d.xs, y0: d.y0, x1, y1: h.y, cuts } });
      return;
    }
    if (!d.moved && Math.abs(h.x - d.x0) < N.dragPx && ((d.kind !== 'box' && d.kind !== 'move' && d.kind !== 'copy') || Math.abs(h.y - d.y0) < N.dragPx)) return;
    const first = !d.moved;
    d.moved = true;
    const phase = first ? 'start' : 'move';
    if (d.kind === 'ruler' && d.grab === 'scrub') {
      // Items 128, 129: the play start follows the pointer along the bar numbers.
      const at = land(ctx, d.sp, h.step, 'floor');
      if (at === d.at) return;
      d.at = at;
      ctx.emit(ACTION_SONG_SEEK, { step: at });
      return;
    }
    if (d.kind === 'ruler') {
      const { a, b } = loopOf(ctx, d, h);
      if (d.loop && d.loop.a === a && d.loop.b === b) return;
      d.loop = { a, b };
      ctx.emit(ACTION_LOOP_SET, { startStep: a, endStep: b, phase });
      return;
    }
    if (d.kind === 'run') {
      // Item 92: the run covers every stretch the pointer has been over since the press (going back
      // removes nothing, as a brush does not), on the lane it began on.
      const at = Math.floor(h.step);
      const from = Math.min(d.from, at);
      const to = Math.max(d.to, at);
      if (from === d.from && to === d.to && !first) return;
      d.from = from;
      d.to = to;
      ctx.emit(ACTION_PLACE_PAINT_RUN, { lane: d.lane, anchor: d.anchor, from, to, gesture: d.gesture });
      return;
    }
    if (d.kind === 'marker') {
      const step = land(ctx, d.sp, h.step, 'round');
      if (first) d.gesture = ctx.newGesture();
      if (step === d.last) return;
      d.last = step;
      ctx.emit(ACTION_MARKER_MOVE, { id: d.id, step, phase, gesture: d.gesture });
      return;
    }
    if (d.kind === 'box') {
      d.step1 = h.step;
      const box = { x0: Math.min(d.x0, h.x), y0: Math.min(d.y0, h.y), x1: Math.max(d.x0, h.x), y1: Math.max(d.y0, h.y) };
      d.ids = h.blocks.filter((r) => r.x < box.x1 && r.x + r.w > box.x0 && r.y < box.y1 && r.y + r.h > box.y0).map((r) => r.id);
      ctx.emit(ACTION_PLACE_BOX, { box });
      return;
    }
    if (first && !d.fresh) d.gesture = ctx.newGesture();
    // A block just painted: it is what the drag moves.
    if (!d.origin) d.origin = originOf(h.fresh, h);
    if (!d.origin.length) return;
    const dStep = dragSteps(ctx, d, h);
    const dLane = d.kind === 'move' || d.kind === 'copy' ? dragLanes(d, h) : 0;
    if (!first && dStep === d.last && dLane === d.lastLane) return;
    d.last = dStep;
    d.lastLane = dLane;
    if (d.kind === 'move') ctx.emit(ACTION_PLACE_MOVE, { origin: d.origin, dStep, dLane, phase, gesture: d.gesture });
    else if (d.kind === 'copy') ctx.emit(ACTION_PLACE_COPY, { origin: d.origin, dStep, dLane, phase, gesture: d.gesture });
    else ctx.emit(ACTION_PLACE_RESIZE, { origin: d.origin, edge: d.edge, dStep, unit: unit(ctx, d.sp), phase, gesture: d.gesture, grab: d.grab });
  },

  release(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (!d || d.kind === 'mute') return;
    if (d.kind === 'play') { ctx.emit(ACTION_PL_AUDITION, { step: -1 }); return; }
    if (d.kind === 'slice') {
      if (d.moved) {
        ctx.emit(ACTION_PLACE_KNIFE, { knife: null });
        if (d.cuts.length) ctx.emit(ACTION_PLACE_SLICE, { cuts: d.cuts, gesture: d.gesture });
      } else if (d.id) ctx.emit(ACTION_PLACE_SPLIT, { id: d.id, step: d.step });
      return;
    }
    if (d.kind === 'ruler' && d.grab === 'scrub') {
      if (!d.moved) ctx.emit(ACTION_SONG_SEEK, { step: land(ctx, d.sp, d.step0, 'floor') });
      return;
    }
    if (d.kind === 'ruler') {
      if (d.moved && d.loop) ctx.emit(ACTION_LOOP_SET, { startStep: d.loop.a, endStep: d.loop.b, phase: 'end' });
      else {
        ctx.emit(ACTION_SONG_SEEK, { step: land(ctx, d.sp, d.step0, 'floor') });
        // Item 109: a click on the ruler outside the loop region clears the loop.
        if (d.grab === 'draw' && d.orig.on) ctx.emit(ACTION_LOOP_SET, { startStep: d.orig.startStep, endStep: d.orig.endStep, on: false, phase: 'end' });
      }
      return;
    }
    if (d.kind === 'marker') {
      if (d.moved) ctx.emit(ACTION_MARKER_MOVE, { id: d.id, step: d.last, phase: 'end', gesture: d.gesture });
      else ctx.emit(ACTION_SONG_SEEK, { marker: d.id });
      return;
    }
    if (d.kind === 'box') {
      if (d.moved) {
        ctx.emit(ACTION_PLACE_SELECT, { ids: d.ids, add: d.add });
        ctx.emit(ACTION_PLACE_BOX, { box: null });
        // Item 109, FL's time selection: the Select tool's box also sets the loop region to the time
        // it spans (snapped outwards), and turns the loop on.
        if (d.time) {
          const u = unit(ctx, d.sp);
          const a = land(ctx, d.sp, Math.min(d.step0, d.step1), 'floor');
          const b = Math.max(a + u, Math.ceil(Math.max(d.step0, d.step1) / u) * u);
          ctx.emit(ACTION_LOOP_SET, { startStep: a, endStep: b, phase: 'end' });
        }
      } else if (!d.add) ctx.emit(ACTION_PLACE_SELECT, { ids: [] });
      return;
    }
    if (d.moved && d.origin && d.origin.length) {
      if (d.kind === 'move') ctx.emit(ACTION_PLACE_MOVE, { origin: d.origin, dStep: d.last, dLane: d.lastLane, phase: 'end', gesture: d.gesture });
      else if (d.kind === 'copy') ctx.emit(ACTION_PLACE_COPY, { origin: d.origin, dStep: d.last, dLane: d.lastLane, phase: 'end', gesture: d.gesture });
      else ctx.emit(ACTION_PLACE_RESIZE, { origin: d.origin, edge: d.edge, dStep: d.last, unit: unit(ctx, d.sp), phase: 'end', gesture: d.gesture, grab: d.grab });
    } else if (d.toggle) {
      ctx.emit(ACTION_PLACE_SELECT, { ids: [d.toggle], toggle: true });
    } else if (d.only) {
      ctx.emit(ACTION_PLACE_SELECT, { ids: [d.only] });
    }
  },

  cancel(ctx) {
    // Escape during a right-drag: the knife is put away and cuts nothing (what was rubbed out stays
    // rubbed out, one undo step).
    const rub = ctx.state.rub;
    ctx.state.rub = null;
    if (rub && rub.mode === 'knife') ctx.emit(ACTION_PLACE_KNIFE, { knife: null });
    if (rub && rub.mode === 'zoom' && rub.moved) ctx.emit(ACTION_PLACE_BOX, { box: null });
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (!d) return;
    // Item 95: the Playback tool stops; a Slice line is put away and cuts nothing.
    if (d.kind === 'play') { ctx.emit(ACTION_PL_AUDITION, { step: -1 }); return; }
    if (d.kind === 'slice') { if (d.moved) ctx.emit(ACTION_PLACE_KNIFE, { knife: null }); return; }
    // Escape mid-drag on the ruler: the loop region goes back to what it was (on or off).
    if (d.kind === 'ruler' && d.moved && d.grab !== 'scrub') {
      ctx.emit(ACTION_LOOP_SET, { startStep: d.orig.startStep, endStep: d.orig.endStep, on: d.orig.on, phase: 'end' });
      return;
    }
    if (d.kind === 'box' && d.moved) ctx.emit(ACTION_PLACE_BOX, { box: null });
    // Escape mid-drag puts the blocks back where they were, inside the same undo step.
    if (d.moved && d.origin && d.origin.length) {
      if (d.kind === 'move') ctx.emit(ACTION_PLACE_MOVE, { origin: d.origin, dStep: 0, dLane: 0, phase: 'end', gesture: d.gesture });
      else if (d.kind === 'copy') ctx.emit(ACTION_PLACE_COPY, { origin: d.origin, dStep: 0, dLane: 0, phase: 'cancel', gesture: d.gesture });
      else if (d.kind === 'resize') ctx.emit(ACTION_PLACE_RESIZE, { origin: d.origin, edge: d.edge, dStep: 0, phase: 'end', gesture: d.gesture });
    }
  },

  doublePress(ctx, hit) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    if (!h) return;
    // Item 92, FL's "delete the time selection": a double-click anywhere on the ruler clears the
    // loop (it switches off; the first click has set the play start, as any click does).
    if (onRuler(h)) {
      if (h.loop && h.part !== 'scrub') ctx.emit(ACTION_LOOP_SET, { startStep: h.loop.startStep, endStep: h.loop.endStep, on: false, phase: 'end' });
      return;
    }
    if (h.part === 'marker' && h.markerId) { ctx.emit(ACTION_MARKER_MENU, { id: h.markerId }); return; }
    // Two quick clicks on empty space are two clicks: the first let go of the picked blocks (or
    // painted), the second paints.
    if (h.part === 'row' && h.tool !== 'play' && h.tool !== 'slice') { playlistHandler.press(ctx, hit); ctx.state.drag = null; return; }
    // Item 95: a second press of the Playback or Slice tool is a press of its own (play again, cut).
    if (h.tool === 'play' || h.tool === 'slice') { playlistHandler.press(ctx, hit); return; }
    // The second click of a paint (a block that was not there a moment ago) is not "open it".
    if (h.placementId && !ctx.state.painted && h.tool !== 'slice' && h.tool !== 'play') ctx.emit(ACTION_PLACE_OPEN, { id: h.placementId });
    ctx.state.painted = false;
  },

  secondaryPress(ctx, hit) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    // Item 109: a right click on the loop region (or one of its ends) clears the loop.
    if (h && !ctx.mods.ctrl && h.loop && (h.part === 'loop' || h.part === 'loopStart' || h.part === 'loopEnd')) {
      ctx.state.rub = null;
      ctx.emit(ACTION_LOOP_SET, { startStep: h.loop.startStep, endStep: h.loop.endStep, on: false, phase: 'end' });
      return;
    }
    // FL's zoom: Ctrl + right-drag zooms to the area; Ctrl + right click without a drag zooms back
    // out; Ctrl + Shift + right click on a block zooms to that block.
    if (ctx.mods.ctrl && h) {
      if (ctx.mods.shift && h.placementId && h.placements[h.placementId]) {
        const p = h.placements[h.placementId];
        ctx.state.rub = null;
        ctx.emit(ACTION_ZOOM_AREA, { view: 'playlist', fromStep: placeStart(p), toStep: placeEnd(p), laneA: p.lane, laneB: p.lane });
        return;
      }
      ctx.state.rub = { mode: 'zoom', x0: h.x, y0: h.y, step0: h.step, lane0: Math.max(0, h.lane), last: h, moved: false, gesture: '', gone: new Set() };
      return;
    }
    // One right-drag is one undo step, however many blocks it rubs out or cuts.
    // mode: 'rub' rubs out what the path crosses; 'wait' (pressed on empty space) becomes a knife
    // when the button was held still for holdMs (N.holdMs) before the drag, else it rubs out (item 92).
    ctx.state.rub = { gesture: ctx.newGesture(), gone: new Set(), mode: 'rub', x0: h ? h.x : 0, y0: h ? h.y : 0, x: h ? h.x : 0, y: h ? h.y : 0, t0: now(), cuts: [] };
    if (!h) return;
    if (h.part === 'marker' && h.markerId) { ctx.emit(ACTION_MARKER_REMOVE, { id: h.markerId }); return; }
    if (h.placementId) {
      ctx.state.rub.gone.add(h.placementId);
      ctx.emit(ACTION_PLACE_REMOVE, { ids: [h.placementId], gesture: ctx.state.rub.gesture });
      return;
    }
    if (h.part === 'row') ctx.state.rub.mode = 'wait';
  },

  secondaryMove(ctx, hit) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    const rub = ctx.state.rub;
    if (!h || !rub) return;
    if (rub.mode === 'zoom') {
      rub.last = h;
      if (!rub.moved && Math.hypot(h.x - rub.x0, h.y - rub.y0) < N.dragPx) return;
      rub.moved = true;
      ctx.emit(ACTION_PLACE_BOX, { box: { x0: Math.min(rub.x0, h.x), y0: Math.min(rub.y0, h.y), x1: Math.max(rub.x0, h.x), y1: Math.max(rub.y0, h.y) } });
      return;
    }
    if (rub.mode === 'wait') {
      if (Math.hypot(h.x - rub.x0, h.y - rub.y0) < N.dragPx) return;
      rub.mode = now() - rub.t0 >= N.holdMs ? 'knife' : 'rub';
    }
    if (rub.mode === 'knife') {
      // Each block the line from the press to the pointer crosses is cut where the line crosses
      // it (the middle of the part of the line inside it), at the nearest grid line.
      const sp = snapOf(h, undefined, undefined, true);
      /** @type {{id: string, step: number}[]} */
      const cuts = [];
      const seen = new Set();
      for (const c of crossings(rub.x0, rub.y0, h.x, h.y, h.blocks)) {
        const p = h.placements[c.id];
        if (!p || seen.has(c.id)) continue;
        seen.add(c.id);
        const step = land(ctx, sp, h.step + (c.x - h.x) / h.zoomX, 'round');
        if (step > placeStart(p) && step < placeEnd(p)) cuts.push({ id: c.id, step });
      }
      rub.cuts = cuts;
      ctx.emit(ACTION_PLACE_KNIFE, { knife: { x0: rub.x0, y0: rub.y0, x1: h.x, y1: h.y, cuts } });
      return;
    }
    // Rubbing out: every block on the path from the last place to this one, however fast the
    // hand went (the pointer's events come far apart on a quick drag).
    const ids = idsOnStroke(rub.x, rub.y, h.x, h.y, h.blocks).filter((id) => !rub.gone.has(id) && h.placements[id]);
    rub.x = h.x;
    rub.y = h.y;
    if (!ids.length) return;
    for (const id of ids) rub.gone.add(id);
    ctx.emit(ACTION_PLACE_REMOVE, { ids: [...new Set(ids)], gesture: rub.gesture });
  },

  secondaryRelease(ctx) {
    const rub = ctx.state.rub;
    ctx.state.rub = null;
    if (rub && rub.mode === 'zoom') {
      if (!rub.moved) { ctx.emit(ACTION_UNZOOM, { view: 'playlist' }); return; }
      ctx.emit(ACTION_PLACE_BOX, { box: null });
      const h = /** @type {PlaylistHit} */ (rub.last);
      const lane1 = h.lane >= 0 ? h.lane : rub.lane0;
      ctx.emit(ACTION_ZOOM_AREA, {
        view: 'playlist', fromStep: Math.max(0, Math.min(rub.step0, h.step)), toStep: Math.max(rub.step0, h.step),
        laneA: Math.min(rub.lane0, lane1), laneB: Math.max(rub.lane0, lane1),
      });
      return;
    }
    if (!rub || rub.mode !== 'knife') return;
    ctx.emit(ACTION_PLACE_KNIFE, { knife: null });
    if (rub.cuts.length) ctx.emit(ACTION_PLACE_SLICE, { cuts: rub.cuts, gesture: rub.gesture });
  },

  secondaryDouble(ctx, hit) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    // FL: a double right-click on empty space picks the Mute tool. On a block the second right
    // press is a plain one (it removes what is there now).
    if (!h || h.part !== 'row' || ctx.mods.ctrl) return false;
    ctx.state.rub = null;
    ctx.emit(ACTION_TAB_SELECT, { group: 'plTool', id: 'mute' });
    return true;
  },

  hover(ctx, hit) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    showHover(ctx, h);
    pointerAt(ctx, 'playlist', h && h.part !== 'none' && !onRuler(h) && h.part !== 'marker' ? { step: h.step, row: h.lane } : null);
  },

  wheel(ctx, hit, w) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    if (!h) return;
    // Shift turns a wheel sideways in some browsers, so take whichever way it moved.
    const turn = Math.abs(w.dy) >= Math.abs(w.dx) ? w.dy : w.dx;
    // Item 92: Shift + Alt over a block nudges it (the picked blocks when it is among them) by the
    // snap, a notch a time, later when the wheel turns up; each notch is one undo step, like an arrow key.
    if (w.shift && w.alt && !w.ctrl && h.placementId) {
      const rest = (ctx.state.nudgeRest || 0) + -turn / N.nudgePx;
      const notches = Math.trunc(rest);
      ctx.state.nudgeRest = rest - notches;
      const id = h.placementId;
      const ids = h.picked.has(id) ? [...h.picked] : [id];
      const u = Math.max(1, h.snap);
      if (notches) ctx.emit(ACTION_PLACE_MOVE, { origin: originOf(ids, h), dStep: notches * u, dLane: 0, phase: 'end', gesture: ctx.newGesture() });
      return;
    }
    ctx.state.nudgeRest = 0;
    if (w.alt || (w.ctrl && w.shift)) {
      ctx.emit(ACTION_VIEW_CHANGE, { view: 'playlist', dx: 0, dy: 0, zoom: 1, anchor: 0, zoomY: Math.exp(-turn * N.zoomPerPx) });
      return;
    }
    // Ctrl, or the wheel over the ruler and its markers (item 75, no key needed): zoom in time
    // round the pointer.
    if (w.ctrl || onRuler(h) || h.part === 'marker') {
      ctx.emit(ACTION_VIEW_CHANGE, { view: 'playlist', dx: 0, dy: 0, zoom: Math.exp(-turn * N.zoomPerPx), anchor: h.step });
      return;
    }
    const sideways = w.shift ? turn : w.dx;
    const upDown = w.shift ? 0 : w.dy;
    // A wheel notch (about 100 px) moves about a lane, or half a notch's width sideways.
    ctx.emit(ACTION_VIEW_CHANGE, { view: 'playlist', dx: (sideways / h.zoomX) * N.wheelX, dy: upDown * N.wheelY, zoom: 1, anchor: 0 });
  },

  // Item 64: a pinch zooms round the point between the fingers: in time with their sideways spread,
  // the lanes' height with their up-down spread (as Ctrl + wheel and Alt + wheel).
  pinch(ctx, hit, z) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    if (!h) return;
    if (z.scaleX !== 1) ctx.emit(ACTION_VIEW_CHANGE, { view: 'playlist', dx: 0, dy: 0, zoom: z.scaleX, anchor: h.step });
    if (z.scaleY !== 1) ctx.emit(ACTION_VIEW_CHANGE, { view: 'playlist', dx: 0, dy: 0, zoom: 1, anchor: 0, zoomY: z.scaleY });
  },

  pan(ctx, hit, d) {
    const h = /** @type {PlaylistHit|null} */ (hit);
    if (!h) return;
    // The timeline follows the hand.
    ctx.emit(ACTION_VIEW_CHANGE, { view: 'playlist', dx: -d.dx / h.zoomX, dy: -d.dy / h.rowH, zoom: 1, anchor: 0 });
  },
};
