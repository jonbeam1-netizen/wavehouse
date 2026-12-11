// What the pointer means on the piano roll (item 92: the FL Studio way).
//
// On a note:
//   press                      it is heard and becomes the last note touched: new notes take its
//                              length, velocity, pan and release. The Draw and Paint tools do not
//                              pick it (a press on a note that is not picked lets go of the picked
//                              ones); the Select tool picks it
//   Ctrl or Shift + click      add it to, or take it from, the picked ones
//   drag its middle            move it (the picked notes, when it is one of them) in time and pitch
//   Shift + drag its middle    a copy follows the pointer (of the picked notes, when it is one of
//                              them); the originals stay
//   Shift or Ctrl pressed      during a drag: Shift keeps the pitch (moves only in time), Ctrl keeps
//     after the press          the time (moves only in pitch)
//   drag its left or right end change where it starts, or how long it is (both ends: Jon's item 19)
//   double-click               the note properties box (for all the picked notes, when it is one of them)
//   right press, right-drag    rub out: the note under the pointer, and every note the drag passes
// On empty space:
//   Draw tool   press          put a note there; keep the button down and drag to move it before
//                              letting go. While notes are picked, the press only lets go of them
//   Paint tool  press and drag lay notes one after another along the way (same rule while notes are picked)
//   Shift + drag (Draw, Paint) put a note there and drag out its length
//   Select tool drag           a box: the notes in it become the picked ones (Shift: added to them);
//                              a press without a drag lets go of the picked notes
//   Ctrl + drag (any tool)     the same box; Ctrl + Shift + drag adds to the picked notes
// Item 110, the tools the playlist has too (on notes or empty space, Ctrl still boxes):
//   Mute tool   click a note   mute it, or unmute it (a picked note: all the picked ones); drag on
//                              across notes: each one passed gets the same (song format 16)
//   Slice tool  click a note   cut it in two there (on the snap; Alt: anywhere); drag: a slice line,
//                              every note it crosses is cut where it crosses
//   Playback    press and hold hear the row under the pointer; drag up or down to run over the rows
//   right-drag                 rub out every note the drag passes
//   right press held still,    a slice line: every note it crosses is cut in two there (on the snap;
//     then dragged             Alt: anywhere)
// The keys at the side:
//   press                      hear that note (drag along the keys to run over them)
//   Ctrl + click               pick every note of that pitch (drag up or down: of the pitches passed;
//                              Ctrl + Shift adds to the picked notes)
//   middle-drag                rows taller (down) or shorter (up), round the key pressed
// The ruler:
//   click                      set where Play starts in the pattern; drag to scroll sideways
//   Ctrl + drag                pick the notes that start in the span (Ctrl + Shift: add them)
// Everywhere:
//   Alt while dragging         ignore the snap (move, resize, draw and slice freely)
//   middle-drag                scroll both ways
//   wheel                      scroll up and down; Shift + wheel sideways; Ctrl + wheel zooms in time
//                              at the pointer; the wheel over the ruler zooms too (Jon's item 75);
//                              Alt + wheel over empty space (or Ctrl + Shift + wheel) makes the rows
//                              taller or shorter
//   Alt + wheel over a note    the lane's value (velocity unless the lane shows another) up or down;
//                              Ctrl + Alt: in small steps
//   Shift + Alt + wheel        nudge the note under the pointer (or the picked notes) in time by the grid
//   Escape during a drag       puts everything back (inside the same undo step)
//   Ctrl + right-drag          zoom to the area dragged over (FL)
//   Ctrl + right click         back to the view before that zoom; with none, the whole pattern shows,
//                              and the next Ctrl + right click goes back
//
// The view's hit(x, y) returns a RollHit (below). Moves and resizes are sent relative to where
// the notes were when the drag began (origin), so the app can make each move one exact edit. One
// whole drag is one undo step (one gesture string).

import {
  ACTION_ROLL_ADD, ACTION_ROLL_SELECT, ACTION_ROLL_BOX, ACTION_ROLL_MOVE, ACTION_ROLL_RESIZE,
  ACTION_ROLL_RESIZE_START, ACTION_ROLL_REMOVE, ACTION_ROLL_PAINT, ACTION_ROLL_PLAY_FROM,
  ACTION_NOTE_ON, ACTION_NOTE_OFF, ACTION_VIEW_CHANGE, ACTION_POINTER_AT, ACTION_SURFACE_HOVER,
  ACTION_ROLL_GRAB, ACTION_ROLL_COPY, ACTION_ROLL_VALUE_STEP, ACTION_ROLL_WHEEL_NUDGE, ACTION_ROLL_SLICE,
  ACTION_ROLL_PROPS, ACTION_ZOOM_AREA, ACTION_UNZOOM, ACTION_ROLL_MUTE,
} from '../actions.js';
import { TICKS_PER_STEP } from '../../song/song.js';

/**
 * @typedef {Object} RollHit
 * @property {'note'|'noteStart'|'noteEnd'|'empty'|'key'|'ruler'|'none'} part
 * @property {string} [id]             the note under the pointer
 * @property {number} tick             time under the pointer, in ticks from the pattern start (>= 0)
 * @property {number} pitch            the row under the pointer (a pitch; drums: 36 + pad)
 * @property {number} x
 * @property {number} y
 * @property {number} snap             ticks (1 = off)
 * @property {number} zoomX            CSS px per step
 * @property {number} rowH             CSS px per row
 * @property {number} areaH            CSS px of the note rows on screen (for keeping the scroll in range)
 * @property {number} rowsAbove        how many rows (with fractions) lie between the top row and the pointer
 * @property {number} top              CSS px from the canvas top to the first row (the ruler's height)
 * @property {'draw'|'paint'|'mute'|'slice'|'select'|'play'} tool
 * @property {{id: string, x: number, y: number, w: number, h: number}[]} rects   the notes on screen
 * @property {Object<string, {start: number, length: number, pitch: number, mute?: boolean}>} notes
 * @property {Set<string>} sel         the picked notes
 * @property {string[]} fresh          the notes the press in progress has just drawn
 */

/** @typedef {import('../surfaces.js').SurfaceContext} SurfaceContext */

/** Ticks in one step (the song's own number). */
const TPS = TICKS_PER_STEP;

/**
 * How the piano roll's mouse feels: data/tuning.json "input" > "pianoRoll" (rule 6; its "about" says
 * what each number does). The game hands them over at the start (setRollTuning, from startInput);
 * these are used only by a page that does not (a check or tool page).
 */
const ROLL_DEFAULTS = Object.freeze({
  wheelX: 0.3, wheelY: 0.4, zoomPerNotch: 1.15, wheelNotchPx: 100, dragPx: 3, resizePx: 2,
  eraseStepPx: 4, holdMs: 350, rowZoomPerPx: 0.01, wheelJoinMs: 700,
});
/** @type {typeof ROLL_DEFAULTS} */
let N = ROLL_DEFAULTS;

/**
 * The feel numbers of the piano roll's mouse (data/tuning.json "input" > "pianoRoll"); a number left
 * out (or not a positive number) keeps its default.
 * @param {any} t
 * @returns {void}
 */
export function setRollTuning(t) {
  /** @type {any} */
  const next = Object.assign({}, ROLL_DEFAULTS);
  if (t && typeof t === 'object') {
    for (const k of Object.keys(ROLL_DEFAULTS)) if (typeof t[k] === 'number' && Number.isFinite(t[k]) && t[k] > 0) next[k] = t[k];
  }
  N = Object.freeze(next);
}

/**
 * Zoom per wheel pixel: one notch is zoomPerNotch in or out; a trackpad's small steps add up the same.
 * @returns {number}
 */
function zoomPerPx() { return Math.log(N.zoomPerNotch) / N.wheelNotchPx; }

/**
 * @param {RollHit} h
 * @returns {boolean} the pointer is on a note (its middle or an end)
 */
function onNote(h) {
  return !!h.id && (h.part === 'note' || h.part === 'noteStart' || h.part === 'noteEnd');
}

/**
 * The notes a wheel or a double-click works on: the one under the pointer, or every picked note
 * when it is one of them.
 * @param {RollHit} h
 * @returns {string[]}
 */
function notesFor(h) {
  const id = /** @type {string} */ (h.id);
  return h.sel.has(id) ? [...h.sel] : [id];
}

/**
 * Whole wheel steps from a turn: a mouse notch is one step, a trackpad's small movements add up.
 * Up (away from the player) is +.
 * @param {SurfaceContext} ctx
 * @param {string} key
 * @param {number} turn   wheel pixels (+ down)
 * @returns {number}
 */
function wheelSteps(ctx, key, turn) {
  const rest = ctx.state.wheelRest || (ctx.state.wheelRest = {});
  if (Math.abs(turn) >= N.wheelNotchPx / 2) { rest[key] = 0; return -Math.sign(turn); }
  rest[key] = (rest[key] || 0) - turn / N.wheelNotchPx;
  const steps = Math.trunc(rest[key]);
  rest[key] -= steps;
  return steps;
}

/**
 * One undo step for a run of wheel turns on the same notes.
 * @param {SurfaceContext} ctx
 * @param {string} key
 * @returns {string} the gesture
 */
function wheelGesture(ctx, key) {
  const now = performance.now();
  const g = ctx.state.wheelG;
  if (g && g.key === key && now - g.at < N.wheelJoinMs) { g.at = now; return g.gesture; }
  ctx.state.wheelG = { key, at: now, gesture: ctx.newGesture() };
  return ctx.state.wheelG.gesture;
}

/**
 * The notes of the pitches from one row to another (the keys dragged with Ctrl), with the ones
 * picked before when it adds.
 * @param {SurfaceContext} ctx
 * @param {RollHit} h
 * @param {any} d
 * @returns {void}
 */
function pickPitches(ctx, h, d) {
  const lo = Math.min(d.from, d.to);
  const hi = Math.max(d.from, d.to);
  const ids = new Set(d.base);
  for (const [id, n] of Object.entries(h.notes)) if (n.pitch >= lo && n.pitch <= hi) ids.add(id);
  ctx.emit(ACTION_ROLL_SELECT, { ids: [...ids], add: false });
}

/**
 * Where a slice line cuts each note it crosses: on the note's row, the place the line is at the
 * row's middle (the line's end, when it ends inside the row); on the snap unless Alt is held.
 * @param {RollHit} h       the hit at the line's end
 * @param {{x0: number, y0: number, x1: number, y1: number}} line
 * @param {boolean} free
 * @returns {{id: string, tick: number}[]}
 */
function sliceCuts(h, line, free) {
  /** @type {{id: string, tick: number}[]} */
  const cuts = [];
  const dy = line.y1 - line.y0;
  for (const r of h.rects) {
    const n = h.notes[r.id];
    if (!n) continue;
    const mid = r.y + r.h / 2;
    const t = Math.abs(dy) < 1e-6 ? 1 : Math.min(1, Math.max(0, (mid - line.y0) / dy));
    const x = line.x0 + (line.x1 - line.x0) * t;
    const y = line.y0 + dy * t;
    if (y < r.y || y >= r.y + r.h || x < r.x || x > r.x + r.w) continue;
    const raw = h.tick + ((x - h.x) / h.zoomX) * TPS;
    const tick = free || h.snap <= 1 ? Math.round(raw) : Math.round(raw / h.snap) * h.snap;
    if (tick > n.start && tick < n.start + n.length) cuts.push({ id: r.id, tick });
  }
  return cuts;
}

/**
 * Item 110: the Mute tool reaches notes: the first one met decides mute or unmute for the whole drag.
 * @param {SurfaceContext} ctx
 * @param {RollHit} h
 * @param {any} d      the mute drag
 * @param {string[]} ids
 * @returns {void}
 */
function muteFrom(ctx, h, d, ids) {
  const fresh = ids.filter((id) => !d.done.has(id) && h.notes[id]);
  if (!fresh.length) return;
  if (d.mute === null) d.mute = !h.notes[fresh[0]].mute;
  for (const id of fresh) d.done.add(id);
  ctx.emit(ACTION_ROLL_MUTE, { ids: fresh, mute: d.mute, gesture: d.gesture });
}

/**
 * Rounds a tick distance to the snap.
 * @param {number} ticks
 * @param {number} snap
 * @returns {number}
 */
function snapDelta(ticks, snap) {
  return Math.round(ticks / snap) * snap;
}

/**
 * Tells the room where this player points (in steps and rows, so it lands right on every screen),
 * only when it moved by a quarter step or a row.
 * @param {SurfaceContext} ctx
 * @param {string} surface
 * @param {{step: number, row: number, trackId?: string, pad?: number}|null} at
 * @returns {void}
 */
export function pointerAt(ctx, surface, at) {
  const last = ctx.state.at;
  if (!at) { if (last) { ctx.state.at = null; ctx.emit(ACTION_POINTER_AT, { surface, step: -1, row: -1 }); } return; }
  if (last && Math.abs(last.step - at.step) < 0.25 && last.row === at.row && last.trackId === at.trackId && last.pad === at.pad) return;
  ctx.state.at = at;
  ctx.emit(ACTION_POINTER_AT, Object.assign({ surface }, at));
}

/**
 * Tells the view what is under the pointer (for the cursor, the lit row and key, the outline of
 * the note pointed at, and the picture of the note a press would draw), only when it changed.
 * @param {SurfaceContext} ctx
 * @param {RollHit|null} h
 * @returns {void}
 */
function showHover(ctx, h) {
  const on = h && h.part !== 'none' ? h : null;
  const start = on ? Math.floor(on.tick / on.snap) * on.snap : 0;
  const key = on ? on.part + '|' + (on.id || '') + '|' + on.pitch + '|' + start : '';
  if (key === (ctx.state.hoverKey || '')) return;
  ctx.state.hoverKey = key;
  ctx.emit(ACTION_SURFACE_HOVER, { surface: 'pianoRoll', target: on ? { part: on.part, id: on.id || '', pitch: on.pitch, start } : null });
}

/**
 * The notes a drag works on, as they are now.
 * @param {RollHit} h
 * @param {string[]} ids
 * @returns {{id: string, start: number, pitch: number, length: number}[]}
 */
function originOf(h, ids) {
  return ids.filter((n) => h.notes[n]).map((n) => ({ id: n, start: h.notes[n].start, pitch: h.notes[n].pitch, length: h.notes[n].length }));
}

/**
 * The note whose box holds a point, topmost first (the last drawn).
 * @param {{id: string, x: number, y: number, w: number, h: number}[]} rects
 * @param {number} x
 * @param {number} y
 * @returns {string}  its id, or ''
 */
function noteAt(rects, x, y) {
  for (let i = rects.length - 1; i >= 0; i--) {
    const r = rects[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y < r.y + r.h) return r.id;
  }
  return '';
}

/**
 * Sends the drag's current state: a move, or a resize at either end.
 * @param {SurfaceContext} ctx
 * @param {any} d
 * @param {'start'|'move'|'end'} phase
 * @param {number} dTicks
 * @param {number} dPitch
 * @returns {void}
 */
function sendDrag(ctx, d, phase, dTicks, dPitch) {
  if (d.kind === 'move') ctx.emit(ACTION_ROLL_MOVE, { origin: d.origin, dStart: dTicks, dPitch, phase, gesture: d.gesture });
  else if (d.kind === 'copy') ctx.emit(ACTION_ROLL_COPY, { origin: d.origin, dStart: dTicks, dPitch, phase, gesture: d.gesture });
  else if (d.kind === 'resizeEnd' || d.kind === 'drawLen') ctx.emit(ACTION_ROLL_RESIZE, { origin: d.origin, dLength: dTicks, free: !!d.free, phase, gesture: d.gesture });
  else ctx.emit(ACTION_ROLL_RESIZE_START, { origin: d.origin, dStart: dTicks, free: !!d.free, phase, gesture: d.gesture });
}

/**
 * A scroll or zoom of the roll.
 * @param {SurfaceContext} ctx
 * @param {RollHit} h
 * @param {Object<string, number>} change   any of dx (steps), dy (rows), zoom, anchor (step), zoomY
 * @returns {void}
 */
function view(ctx, h, change) {
  ctx.emit(ACTION_VIEW_CHANGE, Object.assign({ view: 'roll', dx: 0, dy: 0, zoom: 1, anchor: 0, zoomY: 1, anchorPitch: h.pitch, rowsAbove: h.rowsAbove, areaH: h.areaH }, change));
}

/** @type {import('../surfaces.js').SurfaceHandler} */
export const pianoRollHandler = {
  press(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    ctx.state.drag = null;
    ctx.state.lastPart = h ? h.part : '';
    if (!h || h.part === 'none') return;
    const { shift, ctrl } = ctx.mods;
    if (h.part === 'key') {
      if (ctrl) {
        // Ctrl + click on a key: every note of that pitch is picked (a drag along the keys: of
        // every pitch passed). Ctrl + Shift adds them to the picked ones.
        const d = { kind: 'keyPick', from: h.pitch, to: h.pitch, base: shift ? [...h.sel] : [] };
        ctx.state.drag = d;
        pickPitches(ctx, h, d);
        return;
      }
      ctx.state.drag = { kind: 'key', pitch: h.pitch };
      ctx.emit(ACTION_NOTE_ON, { pitch: h.pitch, vel: 0.8, via: 'pointer', exact: true });
      return;
    }
    if (h.part === 'ruler') {
      // Ctrl + drag: a span of time whose notes get picked; a plain drag scrolls.
      ctx.state.drag = { kind: 'ruler', x0: h.x, lastX: h.x, tick: h.tick, snap: h.snap, moved: false, span: ctrl, add: shift, ids: [] };
      return;
    }
    // Item 110: the playlist's other tools, on notes and empty space alike (Ctrl still boxes).
    if (!ctrl && (h.part === 'empty' || onNote(h))) {
      if (h.tool === 'play') {
        // Hear the row under the pointer, as the keys at the side do.
        ctx.state.drag = { kind: 'key', pitch: h.pitch };
        ctx.emit(ACTION_NOTE_ON, { pitch: h.pitch, vel: 0.8, via: 'pointer', exact: true });
        return;
      }
      if (h.tool === 'slice') {
        ctx.state.drag = { kind: 'sliceTool', x0: h.x, y0: h.y, last: h, moved: false, gesture: ctx.newGesture() };
        return;
      }
      if (h.tool === 'mute') {
        // The first note met says which way: a muted one unmutes, a playing one mutes.
        const d = { kind: 'mute', mute: /** @type {boolean|null} */ (null), done: new Set(), x: h.x, y: h.y, gesture: ctx.newGesture() };
        ctx.state.drag = d;
        if (onNote(h)) muteFrom(ctx, h, d, notesFor(h));
        return;
      }
    }
    if (h.part === 'empty') {
      if (ctrl || h.tool === 'select') {
        // A box to pick notes. Shift (Ctrl + Shift) keeps the ones already picked.
        ctx.state.drag = { kind: 'box', x0: h.x, y0: h.y, moved: false, add: shift, ids: [] };
        return;
      }
      const gesture = ctx.newGesture();
      const start = ctx.mods.alt ? Math.round(h.tick) : Math.floor(h.tick / h.snap) * h.snap;
      if (shift) {
        // Shift + drag: a note here, and the drag draws its length (one undo step).
        if (h.sel.size) ctx.emit(ACTION_ROLL_SELECT, { ids: [], add: false });
        ctx.emit(ACTION_ROLL_ADD, { pitch: h.pitch, start, gesture });
        ctx.state.drag = { kind: 'drawLen', x0: h.x, y0: h.y, zoomX: h.zoomX, rowH: h.rowH, snap: h.snap, origin: null, gesture, moved: false, toggle: '', last: 0, lastP: 0, fresh: true };
        return;
      }
      // While notes are picked, a press on empty space only lets go of them. So a click "away"
      // never drops a note nobody asked for.
      if (h.sel.size) {
        ctx.emit(ACTION_ROLL_SELECT, { ids: [], add: false });
        return;
      }
      if (h.tool === 'paint') {
        ctx.state.drag = { kind: 'paint', gesture };
        ctx.emit(ACTION_ROLL_PAINT, { pitch: h.pitch, tick: h.tick, phase: 'start', gesture });
        return;
      }
      // Draw: the note is there at once; dragging on moves it, and the two are one undo step.
      ctx.emit(ACTION_ROLL_ADD, { pitch: h.pitch, start, gesture });
      ctx.state.drag = { kind: 'move', x0: h.x, y0: h.y, zoomX: h.zoomX, rowH: h.rowH, snap: h.snap, origin: null, gesture, moved: false, toggle: '', last: 0, lastP: 0, fresh: true, shift0: false, ctrl0: false };
      return;
    }
    // A note: its middle moves (Shift: a copy), its ends resize.
    const id = /** @type {string} */ (h.id);
    const picked = h.sel.has(id);
    const copying = shift && !ctrl && h.part === 'note';
    const add = shift || ctrl;
    if (!picked && !add) {
      // The Select tool picks the note. Draw and Paint do not (the FL way): they let go of the
      // picked notes and work on this one alone.
      if (h.tool === 'select') ctx.emit(ACTION_ROLL_SELECT, { ids: [id], add: false });
      else if (h.sel.size) ctx.emit(ACTION_ROLL_SELECT, { ids: [], add: false });
    }
    // It is heard, and new notes are made like it from now on.
    ctx.emit(ACTION_ROLL_GRAB, { id });
    // What the drag works on: the picked notes when the note is one of them, else this note (with
    // Ctrl or Shift on an end: the picked ones and this one).
    const ids = picked ? [...h.sel] : (add && !copying ? [...h.sel, id] : [id]);
    const grab = h.notes[id];
    ctx.state.drag = {
      kind: copying ? 'copy' : h.part === 'noteEnd' ? 'resizeEnd' : h.part === 'noteStart' ? 'resizeStart' : 'move',
      x0: h.x, y0: h.y, zoomX: h.zoomX, rowH: h.rowH, snap: h.snap,
      origin: originOf(h, ids), grab: grab ? { start: grab.start, end: grab.start + grab.length } : null,
      gesture: '', moved: false, toggle: add ? id : '', last: 0, lastP: 0,
      // Shift or Ctrl held from the press mean copy or pick; pressed later, they lock the direction.
      shift0: shift, ctrl0: ctrl,
    };
  },

  move(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    const d = ctx.state.drag;
    if (!d || !h) return;
    if (d.kind === 'ruler') {
      if (!d.moved && Math.abs(h.x - d.x0) < N.dragPx) return;
      d.moved = true;
      if (d.span) {
        // The span, on the snap (Alt: anywhere): the notes that start inside it.
        const at = (/** @type {number} */ t) => (ctx.mods.alt || d.snap <= 1 ? Math.round(t) : Math.round(t / d.snap) * d.snap);
        const a = at(Math.min(d.tick, h.tick));
        const b = at(Math.max(d.tick, h.tick));
        d.ids = Object.keys(h.notes).filter((n) => h.notes[n].start >= a && h.notes[n].start < b);
        const xOf = (/** @type {number} */ t) => h.x + ((t - h.tick) / TPS) * h.zoomX;
        ctx.emit(ACTION_ROLL_BOX, { box: { x0: xOf(a), y0: h.top, x1: xOf(b), y1: h.top + h.areaH } });
        return;
      }
      const dx = h.x - d.lastX;
      d.lastX = h.x;
      if (dx) view(ctx, h, { dx: -dx / h.zoomX });
      return;
    }
    if (d.kind === 'key') {
      // Running over the keys: each new key sounds as the last one stops.
      if (h.pitch === d.pitch) return;
      ctx.emit(ACTION_NOTE_OFF, { pitch: d.pitch, via: 'pointer', exact: true });
      d.pitch = h.pitch;
      ctx.emit(ACTION_NOTE_ON, { pitch: h.pitch, vel: 0.8, via: 'pointer', exact: true });
      return;
    }
    if (d.kind === 'keyPick') {
      if (h.pitch === d.to) return;
      d.to = h.pitch;
      pickPitches(ctx, h, d);
      return;
    }
    if (d.kind === 'paint') {
      ctx.emit(ACTION_ROLL_PAINT, { pitch: h.pitch, tick: h.tick, phase: 'move', gesture: d.gesture });
      return;
    }
    if (d.kind === 'sliceTool') {
      d.last = h;
      if (!d.moved && Math.hypot(h.x - d.x0, h.y - d.y0) < N.dragPx) return;
      d.moved = true;
      ctx.emit(ACTION_ROLL_SLICE, { phase: 'move', line: { x0: d.x0, y0: d.y0, x1: h.x, y1: h.y } });
      return;
    }
    if (d.kind === 'mute') {
      // Every note the pointer passed since the last move, not only the one it is on now.
      const dist = Math.hypot(h.x - d.x, h.y - d.y);
      const n = Math.max(1, Math.ceil(dist / N.eraseStepPx));
      /** @type {string[]} */
      const ids = [];
      for (let i = 1; i <= n; i++) {
        const id = noteAt(h.rects, d.x + ((h.x - d.x) * i) / n, d.y + ((h.y - d.y) * i) / n);
        if (id && !d.done.has(id)) ids.push(id);
      }
      d.x = h.x;
      d.y = h.y;
      if (ids.length) muteFrom(ctx, h, d, ids);
      return;
    }
    const resize = d.kind === 'resizeEnd' || d.kind === 'resizeStart' || d.kind === 'drawLen';
    const slack = resize ? N.resizePx : N.dragPx;
    if (!d.moved && Math.abs(h.x - d.x0) < slack && (resize || Math.abs(h.y - d.y0) < slack)) return;
    const first = !d.moved;
    d.moved = true;
    if (d.kind === 'box') {
      const box = { x0: Math.min(d.x0, h.x), y0: Math.min(d.y0, h.y), x1: Math.max(d.x0, h.x), y1: Math.max(d.y0, h.y) };
      d.ids = h.rects.filter((r) => r.x < box.x1 && r.x + r.w > box.x0 && r.y < box.y1 && r.y + r.h > box.y0).map((r) => r.id);
      ctx.emit(ACTION_ROLL_BOX, { box });
      return;
    }
    if (first && !d.fresh) d.gesture = ctx.newGesture();
    // A note just drawn: the drag moves it, or draws its length (the app says which notes the press drew).
    if (!d.origin) d.origin = originOf(h, h.fresh);
    if (!d.origin.length) return;
    const phase = first ? 'start' : 'move';
    const raw = ((h.x - d.x0) / d.zoomX) * TPS;
    const free = ctx.mods.alt || d.snap <= 1;
    d.free = free;
    if (d.kind === 'move' || d.kind === 'copy') {
      let dTicks = free ? Math.round(raw) : snapDelta(raw, d.snap);
      let dPitch = Math.round((d.y0 - h.y) / d.rowH);
      // FL's locks: Shift pressed after the press keeps the pitch, Ctrl keeps the time.
      if (ctx.mods.shift && !d.shift0) dPitch = 0;
      if (ctx.mods.ctrl && !d.ctrl0) dTicks = 0;
      if (!first && dTicks === d.last && dPitch === d.lastP) return;
      d.last = dTicks;
      d.lastP = dPitch;
      sendDrag(ctx, d, phase, dTicks, dPitch);
      return;
    }
    if (d.kind === 'drawLen') {
      // The new note's end goes to the grid line nearest the pointer (Alt: to the pointer).
      const o = d.origin[0];
      const end = free ? Math.round(h.tick) : Math.round(h.tick / d.snap) * d.snap;
      const dTicks = end - (o.start + o.length);
      if (!first && dTicks === d.last) return;
      d.last = dTicks;
      sendDrag(ctx, d, phase, dTicks, 0);
      return;
    }
    // A resize: the end that was grabbed goes to the grid line nearest the pointer; the other
    // picked notes change by the same amount.
    const edge = d.grab ? (d.kind === 'resizeEnd' ? d.grab.end : d.grab.start) : 0;
    const dTicks = (free ? Math.round(edge + raw) : snapDelta(edge + raw, d.snap)) - edge;
    if (!first && dTicks === d.last) return;
    d.last = dTicks;
    sendDrag(ctx, d, phase, dTicks, 0);
  },

  release(ctx) {
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (!d) return;
    if (d.kind === 'key') { ctx.emit(ACTION_NOTE_OFF, { pitch: d.pitch, via: 'pointer', exact: true }); return; }
    if (d.kind === 'keyPick') return;
    if (d.kind === 'ruler') {
      if (d.span && d.moved) {
        ctx.emit(ACTION_ROLL_SELECT, { ids: d.ids, add: d.add });
        ctx.emit(ACTION_ROLL_BOX, { box: null });
        return;
      }
      // A click (no drag): Play starts here, on the grid line at or before the pointer.
      if (!d.moved) {
        const grid = d.snap >= TPS && d.snap % TPS === 0 ? d.snap : TPS;
        ctx.emit(ACTION_ROLL_PLAY_FROM, { step: (Math.floor(d.tick / grid) * grid) / TPS });
      }
      return;
    }
    if (d.kind === 'paint') { ctx.emit(ACTION_ROLL_PAINT, { pitch: -1, tick: 0, phase: 'end', gesture: d.gesture }); return; }
    if (d.kind === 'mute') return;
    if (d.kind === 'sliceTool') {
      // A click cuts the note under the pointer there; a drag cuts every note the line crosses.
      const h = /** @type {RollHit} */ (d.last);
      const line = d.moved ? { x0: d.x0, y0: d.y0, x1: h.x, y1: h.y } : { x0: d.x0, y0: d.y0, x1: d.x0, y1: d.y0 };
      ctx.emit(ACTION_ROLL_SLICE, { phase: 'end', cuts: sliceCuts(h, line, ctx.mods.alt), gesture: d.gesture });
      return;
    }
    if (d.kind === 'box') {
      if (d.moved) {
        ctx.emit(ACTION_ROLL_SELECT, { ids: d.ids, add: d.add });
        ctx.emit(ACTION_ROLL_BOX, { box: null });
      } else if (!d.add) {
        ctx.emit(ACTION_ROLL_SELECT, { ids: [], add: false });
      }
      return;
    }
    if (d.moved && d.origin && d.origin.length) sendDrag(ctx, d, 'end', d.last, d.lastP);
    else if (d.fresh) ctx.emit(ACTION_ROLL_MOVE, { origin: [], dStart: 0, dPitch: 0, phase: 'end', gesture: d.gesture });
    else if (d.toggle) ctx.emit(ACTION_ROLL_SELECT, { ids: [d.toggle], toggle: true });
  },

  cancel(ctx) {
    const z = ctx.state.erase;
    if (z && z.mode === 'zoom') { ctx.state.erase = null; if (z.moved) ctx.emit(ACTION_ROLL_BOX, { box: null }); }
    const d = ctx.state.drag;
    ctx.state.drag = null;
    if (!d) return;
    if (d.kind === 'key') ctx.emit(ACTION_NOTE_OFF, { pitch: d.pitch, via: 'pointer', exact: true });
    if ((d.kind === 'box' || (d.kind === 'ruler' && d.span)) && d.moved) ctx.emit(ACTION_ROLL_BOX, { box: null });
    if (d.kind === 'paint') ctx.emit(ACTION_ROLL_PAINT, { pitch: -1, tick: 0, phase: 'end', gesture: d.gesture });
    if (d.kind === 'sliceTool') ctx.emit(ACTION_ROLL_SLICE, { phase: 'cancel' });
    // Escape mid-drag puts the notes back where they were, inside the same undo step (copies go).
    if (d.kind === 'copy' && d.moved) ctx.emit(ACTION_ROLL_COPY, { origin: d.origin, dStart: 0, dPitch: 0, phase: 'cancel', gesture: d.gesture });
    else if (d.moved && d.origin && d.origin.length && (d.kind === 'move' || d.kind === 'resizeEnd' || d.kind === 'resizeStart' || d.kind === 'drawLen')) sendDrag(ctx, d, 'end', 0, 0);
    else if (d.fresh) ctx.emit(ACTION_ROLL_MOVE, { origin: [], dStart: 0, dPitch: 0, phase: 'end', gesture: d.gesture });
  },

  doublePress(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    // Only a note opens its properties. The second click of a note just drawn (the first click was
    // on empty space) is a plain click on it, as is a double-click anywhere else.
    if (!h || !onNote(h) || ctx.state.lastPart === 'empty') return false;
    ctx.state.drag = null;
    ctx.state.lastPart = h.part;
    ctx.emit(ACTION_ROLL_PROPS, { id: h.id });
    return true;
  },

  secondaryPress(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    ctx.state.erase = null;
    // FL's zoom: Ctrl + right-drag zooms to the area, Ctrl + right click zooms back out.
    if (ctx.mods.ctrl && h && h.part !== 'none' && h.part !== 'key') {
      ctx.state.erase = { mode: 'zoom', x0: h.x, y0: h.y, tick0: h.tick, pitch0: h.pitch, last: h, moved: false, gone: new Set() };
      return;
    }
    if (!h || h.part === 'none' || h.part === 'key' || h.part === 'ruler') return;
    // On a note: rub out at once. On empty space: wait for the first move: a quick drag rubs out
    // along the way, a press held still first draws a slice line.
    const e = { gesture: ctx.newGesture(), x: h.x, y: h.y, x0: h.x, y0: h.y, gone: new Set(), mode: h.id ? 'erase' : 'wait', t0: performance.now(), last: h };
    ctx.state.erase = e;
    if (h.id) { e.gone.add(h.id); ctx.emit(ACTION_ROLL_REMOVE, { ids: [h.id], gesture: e.gesture }); }
  },

  secondaryMove(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    const e = ctx.state.erase;
    if (!e || !h) return;
    if (e.mode === 'zoom') {
      e.last = h;
      if (!e.moved && Math.hypot(h.x - e.x0, h.y - e.y0) < N.dragPx) return;
      e.moved = true;
      ctx.emit(ACTION_ROLL_BOX, { box: { x0: Math.min(e.x0, h.x), y0: Math.min(e.y0, h.y), x1: Math.max(e.x0, h.x), y1: Math.max(e.y0, h.y) } });
      return;
    }
    if (e.mode === 'wait') {
      if (Math.hypot(h.x - e.x0, h.y - e.y0) < N.dragPx) return;
      e.mode = performance.now() - e.t0 >= N.holdMs ? 'slice' : 'erase';
    }
    if (e.mode === 'slice') {
      e.last = h;
      ctx.emit(ACTION_ROLL_SLICE, { phase: 'move', line: { x0: e.x0, y0: e.y0, x1: h.x, y1: h.y } });
      return;
    }
    // Every note the pointer passed since the last move, not only the one it is on now.
    const dist = Math.hypot(h.x - e.x, h.y - e.y);
    const n = Math.max(1, Math.ceil(dist / N.eraseStepPx));
    /** @type {string[]} */
    const ids = [];
    for (let i = 1; i <= n; i++) {
      const id = noteAt(h.rects, e.x + ((h.x - e.x) * i) / n, e.y + ((h.y - e.y) * i) / n);
      if (id && !e.gone.has(id)) { e.gone.add(id); ids.push(id); }
    }
    e.x = h.x;
    e.y = h.y;
    if (ids.length) ctx.emit(ACTION_ROLL_REMOVE, { ids, gesture: e.gesture });
  },

  secondaryRelease(ctx) {
    const e = ctx.state.erase;
    ctx.state.erase = null;
    if (e && e.mode === 'zoom') {
      if (!e.moved) { ctx.emit(ACTION_UNZOOM, { view: 'roll' }); return; }
      ctx.emit(ACTION_ROLL_BOX, { box: null });
      const h = /** @type {RollHit} */ (e.last);
      ctx.emit(ACTION_ZOOM_AREA, {
        view: 'roll', fromStep: Math.max(0, Math.min(e.tick0, h.tick) / TPS), toStep: Math.max(e.tick0, h.tick) / TPS,
        pitchA: Math.min(e.pitch0, h.pitch), pitchB: Math.max(e.pitch0, h.pitch),
      });
      return;
    }
    if (!e || e.mode !== 'slice') return;
    const h = /** @type {RollHit} */ (e.last);
    const line = { x0: e.x0, y0: e.y0, x1: h.x, y1: h.y };
    ctx.emit(ACTION_ROLL_SLICE, { phase: 'end', cuts: sliceCuts(h, line, ctx.mods.alt), gesture: e.gesture });
  },

  hover(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    showHover(ctx, h);
    pointerAt(ctx, 'pianoRoll', h && h.part !== 'none' && h.part !== 'ruler' && h.part !== 'key' ? { step: h.tick / TPS, row: h.pitch } : null);
  },

  wheel(ctx, hit, w) {
    const h = /** @type {RollHit|null} */ (hit);
    if (!h) return;
    // Shift turns a wheel sideways in some browsers, so take whichever way it moved.
    const turn = Math.abs(w.dy) >= Math.abs(w.dx) ? w.dy : w.dx;
    if (w.alt && w.shift && !w.ctrl) {
      // Shift + Alt: nudge the note under the pointer (the picked ones when it is one of them; over
      // empty space the picked notes) by the grid. Wheel down (as Shift + wheel scrolls): later.
      const ids = onNote(h) ? notesFor(h) : [...h.sel];
      if (ids.length) {
        const steps = wheelSteps(ctx, 'nudge', turn);
        if (steps) ctx.emit(ACTION_ROLL_WHEEL_NUDGE, { ids, steps: -steps, gesture: wheelGesture(ctx, 'nudge|' + ids.join(',')) });
        return;
      }
    }
    if (w.alt && !w.shift && onNote(h)) {
      // Alt (Ctrl + Alt: small steps) over a note: its value in the lane (velocity unless the lane
      // shows another), wheel up = more.
      const ids = notesFor(h);
      const steps = wheelSteps(ctx, 'value', turn);
      if (steps) ctx.emit(ACTION_ROLL_VALUE_STEP, { ids, steps, fine: w.ctrl, gesture: wheelGesture(ctx, 'value|' + ids.join(',')) });
      return;
    }
    if (w.alt || (w.ctrl && w.shift)) {
      view(ctx, h, { zoomY: Math.exp(-turn * zoomPerPx()) });
      return;
    }
    // Ctrl, or the wheel over the ruler (item 75, no key needed): zoom in time round the pointer.
    if (w.ctrl || h.part === 'ruler') {
      view(ctx, h, { zoom: Math.exp(-turn * zoomPerPx()), anchor: h.tick / TPS });
      return;
    }
    const sideways = w.shift ? turn : w.dx;
    const upDown = w.shift ? 0 : w.dy;
    // A wheel notch (about 100 px) moves about three rows, or a beat and a half sideways.
    view(ctx, h, { dx: (sideways / h.zoomX) * N.wheelX, dy: (-upDown / h.rowH) * N.wheelY });
  },

  // Item 64: a pinch zooms round the point between the fingers: in time with their sideways spread,
  // the rows with their up-down spread (as Ctrl + wheel and Alt + wheel).
  pinch(ctx, hit, z) {
    const h = /** @type {RollHit|null} */ (hit);
    if (!h || h.part === 'none' || h.part === 'key') return;
    if (z.scaleX !== 1) view(ctx, h, { zoom: z.scaleX, anchor: h.tick / TPS });
    if (z.scaleY !== 1 && h.part !== 'ruler') view(ctx, h, { zoomY: z.scaleY });
  },

  panPress(ctx, hit) {
    const h = /** @type {RollHit|null} */ (hit);
    // A middle-drag that starts on the keys changes the row height round the key pressed.
    ctx.state.panKeys = h && h.part === 'key' ? { pitch: h.pitch, px: h.rowsAbove * h.rowH } : null;
  },

  pan(ctx, hit, d) {
    const h = /** @type {RollHit|null} */ (hit);
    if (!h) return;
    const k = ctx.state.panKeys;
    if (k) {
      if (d.dy) view(ctx, h, { zoomY: Math.exp(d.dy * N.rowZoomPerPx), anchorPitch: k.pitch, rowsAbove: k.px / h.rowH });
      return;
    }
    // The notes follow the hand.
    view(ctx, h, { dx: -d.dx / h.zoomX, dy: d.dy / h.rowH });
  },
};
