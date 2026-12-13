// The part of app.js for the Playlist (the song timeline): what its actions mean. Blocks painted,
// picked, moved, stretched and trimmed from either edge, split, copied, pasted, duplicated,
// renamed, recoloured, pointed at another pattern or given a copy of their own; markers; the play
// start and the loop on the ruler; scroll and zoom. Split out of appPatterns.js only to keep each
// file readable; appPatterns.js hands the actions it does not know here.
//
// A block is a placement of a pattern on a lane (song format 4): lanes are free, any pattern can
// sit on any lane, and a block plays every instrument that has notes in its pattern. A click on
// empty space puts the picked pattern there, an empty one too. A press on a block makes its
// pattern the picked one everywhere (appPatterns.js pickPattern).
// The song changes only through edits that exist (placeAdd, placeRemove, placeSet, patternDup,
// markerAdd, markerRemove, markerSet, laneSet: a lane's mute, batch 4, its name and colour, format 15);
// the play start and the loop go through the session store.
//
// Song format 15, the last FL playlist bits: a block can be muted (placeSet muted: the Mute tool,
// Right Alt + click, Alt+M / Alt+Shift+M, the lane menu's "Mute all clips"); a lane has a name and a
// colour of its own and a menu (FL's track menu: rename, colour, mute or unmute its clips, insert
// one, delete, clone, move up or down). Inserting, deleting, cloning and moving lanes are one batch
// of placeSet (lane), placeAdd, placeRemove and laneSet edits: one undo step, shared with friends.
// Ctrl + right-drag zooms to an area; Ctrl + right click zooms back (ui.playlist.unzoom).
//
// Item 95, the tool row: the magnet's menu picks the snap (ui.playlist.snap, a PL_SNAPS id; what it
// means: uiState.plSnapRule); the tools are Draw, Paint, Mute, Slice, Select and Playback. The
// Playback tool plays the song from a step while the button is held (plAudition): a session play,
// so friends in the room hear it too, as with Play; when it is let go the music stops and the play
// start goes back to where it was.
// One drag is one gesture and one tool use is one batch, so each is one undo step.
//
// Item 66, the FL way of clicking: a press on a block (Draw tool) picks its pattern and its length
// without picking the block (ui.playlist.brush); finishing an edge drag sets the brush's length too;
// a click on empty space puts the brush's pattern down at the brush's length (a pattern the brush
// does not hold: its whole length). Shift + drag on a block carries a copy (placeCopy): a faint
// picture shows where it would land (ui.playlist.ghost) and it is put there when the button is let go.
//
// Two blocks on one lane never overlap: the edits do not check that, so everything here does.
// A move that would land on another block stops at the nearest free place (first along the lane
// it was dragged to, then lane by lane back towards where it came from); an edge stops at its
// neighbour; a paste or a duplicate leaves out the blocks that have no room and says so.
//
// Item 96, song format 20: a block may start, end and begin inside its pattern on a part of a step
// (the triplet and part-step snaps: 1/6, 1/4, 1/3, 1/2 step, 1/6 and 1/3 beat). Everything here counts
// a block's place in ticks (24 to a step: placeStartTicks and its kin in song.js) and writes it with
// placeFields, so a part of a step never drifts by a rounding error. The actions bring places in steps,
// which may have a fraction (a block's place as the input layer read it, or a snap's line).
//
// The same pattern may lie over itself on any lanes (item 73): where it does, only the block on the
// highest lane plays that stretch ("top plays first", song.js placementSpans, worked out by the
// sequencer); the playlist draws the quiet part of a lower block dimmed and hatched
// (view/playlistPane.js). Nothing here refuses it.
//
// Automation clips (item 58, song format 10) have blocks too: the same placements, moved, stretched,
// trimmed, split, copied and pasted the same way (a block loops its clip as it loops a pattern). A
// press on a clip's block makes that clip the one the Draw tool puts down (uiState.paintAuto) and
// the one the Automation window shows; a press on a pattern's block goes back to the pattern. A
// double-click opens the clip in the Automation window. Removing a clip's last block removes the
// clip with it (one undo step): a clip lives only on the playlist. "Own copy" gives a clip's
// block a copy of its clip.

import {
  STEPS_PER_BAR, MAX_SONG_STEPS, TICKS_PER_STEP, TRACK_COLORS, MAX_NAME_LENGTH, blockClip, clipLengthSteps, isAutoClip, laneInfo, laneLabel,
  placeStart, placeEnd, placeLength, placeStartTicks, placeLengthTicks, placeEndTicks, placeOffsetTicks, placeFields, placementOffset,
} from './song/song.js';
import { blockPatternChoices } from './view/patterns.js';
import { playlistViewport } from './view/playlistPane.js';
import { PL_SNAPS, PL_SNAP_CHOICES, PL_TOOLS, PL_ZOOM, brushLength, followPage, plSnapRule } from './uiState.js';
import * as A from './input/actions.js';
import { batchOf } from './song/edits.js';
import { feel } from './feel.js';

/** @typedef {import('./song/song.js').Edit} Edit */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./song/song.js').Placement} Placement */
/** @typedef {import('./uiState.js').UiState} UiState */

/** Ticks in a step (song format 20: blocks sit on ticks). */
const T = TICKS_PER_STEP;
/** The last tick a block may reach. */
const MAX_TICKS = MAX_SONG_STEPS * TICKS_PER_STEP;

/**
 * Steps (maybe with a fraction, as an action brings them) as whole ticks.
 * @param {number} steps
 * @returns {number}
 */
function tk(steps) {
  return Math.round((Number(steps) || 0) * T);
}

/**
 * A new block's place for a placeAdd, from ticks: whole steps, and a part of a step only where there is one.
 * @param {{start: number, length: number, offset?: number}} t
 * @returns {Object<string, number>}
 */
function addFields(t) {
  const f = placeFields(t);
  for (const k of ['startFine', 'lengthFine', 'offsetFine']) if (!f[k]) delete f[k];
  if (f.offsetSteps === 0 && f.offsetFine === undefined) delete f.offsetSteps;
  return f;
}

/**
 * The placeSet changes that put a block where the ticks say: only the fields that change.
 * @param {Placement} p
 * @param {{start?: number, length?: number, offset?: number}} t
 * @returns {Object<string, number>}
 */
function changesTo(p, t) {
  const want = placeFields(t);
  /** @type {Object<string, number>} */
  const out = {};
  /** @type {any} */
  const q = p;
  for (const k of Object.keys(want)) {
    const now = k === 'offsetSteps' ? placementOffset(p) : typeof q[k] === 'number' ? q[k] : 0;
    if (now !== want[k]) out[k] = want[k];
  }
  return out;
}

/** The bars a fitted playlist always shows at least. */
const FIT_MIN_BARS = 4;
/** Air after the song's end when it is fitted, as a share of its length. */
const FIT_AIR = 0.06;

/**
 * A block as a drag began with it.
 * @typedef {Object} Origin
 * @property {string} id
 * @property {number} startStep
 * @property {number} lengthSteps
 * @property {number} offsetSteps
 * @property {number} lane
 */

/**
 * @typedef {Object} PlaylistDeps
 * @property {Defs} defs
 * @property {import('./song/store.js').Store} store
 * @property {import('./song/sessionStore.js').SessionStore} sessionStore
 * @property {UiState} ui
 * @property {(kind: string, arg?: string) => void} redraw
 * @property {(text: string, error?: boolean) => void} say
 * @property {(trackId: string) => void} select
 * @property {(edits: Edit[], gesture?: string) => boolean} send
 * @property {() => number} position          the song step the sound thread is at now
 * @property {(patternId: string) => boolean} pickPattern   makes a pattern the picked one everywhere
 * @property {(trackId: string, patternId: string) => void} openRoll   picks a pattern and opens the piano roll on an instrument in it
 * @property {(id: string) => void} [showWindow]   shows a floating window (the Automation window, item 58)
 */

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * @param {PlaylistDeps} deps
 */
export function createPlaylistActions(deps) {
  const { defs, store, sessionStore, ui, redraw, send } = deps;
  /** How many lanes the playlist has. */
  const lanes = Math.max(1, defs.limits.maxLanes || 1);
  /** Fractions of a lane the wheel has scrolled, kept until they make a whole lane. */
  let rowRest = 0;

  /** @returns {boolean} the playlist shows and the player is working in it (keys act on its blocks) */
  function active() {
    return ui.focus === 'playlist' && ui.panes.includes('playlist');
  }

  /** @returns {Placement[]} the picked blocks that are still in the song */
  function picked() {
    const out = [];
    for (const id of ui.playlist.picked) { const p = store.song.placements[id]; if (p) out.push(p); }
    return out;
  }

  /**
   * The picked blocks, or a note to the player when there are none.
   * @param {string} what   what was asked for, for the note ("Split")
   * @returns {Placement[]}
   */
  function pickedOrSay(what) {
    const list = picked();
    if (!list.length) deps.say(what + ': pick a block first (Ctrl+click it, or drag a box with the Select tool).', true);
    return list;
  }

  /**
   * The stretches of a lane that blocks take up (in ticks), leaving some blocks out.
   * @param {number} lane
   * @param {Set<string>} except
   * @returns {{a: number, b: number}[]}
   */
  function taken(lane, except) {
    const out = [];
    for (const p of Object.values(store.song.placements)) {
      if (p.lane === lane && !except.has(p.id)) out.push({ a: placeStartTicks(p), b: placeEndTicks(p) });
    }
    return out;
  }

  /**
   * @param {{a: number, b: number}[]} list
   * @param {number} a
   * @param {number} b
   * @returns {boolean} the stretch [a, b) is free of every stretch in the list
   */
  function free(list, a, b) {
    for (const t of list) if (a < t.b && b > t.a) return false;
    return true;
  }

  // ---------------------------------------------------------------- view

  /** Keeps the scroll and zoom numbers inside what makes sense. @returns {void} */
  function keepInRange() {
    const pl = ui.playlist;
    pl.zoomX = clamp(pl.zoomX, PL_ZOOM.zoomX.min, PL_ZOOM.zoomX.max);
    pl.rowH = clamp(pl.rowH, PL_ZOOM.rowH.min, PL_ZOOM.rowH.max);
    pl.scrollX = clamp(pl.scrollX, 0, MAX_SONG_STEPS);
    // The lanes scroll until the last one sits at the bottom of the window.
    pl.scrollY = clamp(Math.round(pl.scrollY), 0, Math.max(0, lanes - Math.max(1, playlistViewport.rows)));
  }

  /**
   * Scrolls or zooms the playlist.
   * @param {any} a  viewChange { view: 'playlist', dx, dy, zoom, anchor, zoomY? }
   * @returns {void}
   */
  function viewChange(a) {
    const pl = ui.playlist;
    // Items 106, 107: the scroll strip says where the view starts (toStart), and, from an end of its
    // thumb, how many steps show (toVisible: the zoom).
    if (typeof a.toStart === 'number' && isFinite(a.toStart)) {
      if (typeof a.toVisible === 'number' && a.toVisible > 0) {
        const width = Math.max(1, playlistViewport.w);
        pl.zoomX = clamp(width / a.toVisible, PL_ZOOM.zoomX.min, PL_ZOOM.zoomX.max);
      }
      pl.scrollX = Math.max(0, a.toStart);
      ui.followHeld.playlist = true;
      keepInRange();
      redraw('playlist');
      return;
    }
    if (a.zoom && a.zoom !== 1) {
      const z = clamp(pl.zoomX * a.zoom, PL_ZOOM.zoomX.min, PL_ZOOM.zoomX.max);
      // The step under the pointer stays under the pointer.
      pl.scrollX = Math.max(0, a.anchor - (a.anchor - pl.scrollX) * (pl.zoomX / z));
      pl.zoomX = z;
    }
    if (a.zoomY && a.zoomY !== 1) pl.rowH = clamp(pl.rowH * a.zoomY, PL_ZOOM.rowH.min, PL_ZOOM.rowH.max);
    // Batch 2 (item 22 H): a hand on the time (scroll or zoom sideways) and following waits while the
    // play marker is away (see follow).
    if ((a.dx || 0) !== 0 || (a.zoom && a.zoom !== 1)) ui.followHeld.playlist = true;
    pl.scrollX += a.dx || 0;
    rowRest += a.dy || 0;
    const whole = Math.trunc(rowRest);
    rowRest -= whole;
    pl.scrollY += whole;
    keepInRange();
    redraw('playlist');
  }

  /**
   * Batch 2 (item 22 H): follow the play marker. While the song plays and Follow is on, the playlist
   * turns its page when the marker leaves the view. After the player scrolled or zoomed sideways by
   * hand it waits until the marker is on view again (or the next Play), so a hand is never fought.
   * @param {number|null} step   the song step playing now (null: the song is not playing)
   * @param {boolean} started    Play was just pressed
   * @returns {boolean} the view moved
   */
  function follow(step, started) {
    if (started) ui.followHeld.playlist = false;
    if (!ui.follow || step === null) return false;
    const pl = ui.playlist;
    const to = followPage(step, pl.scrollX, playlistViewport.w / pl.zoomX, STEPS_PER_BAR);
    if (to === null) { ui.followHeld.playlist = false; return false; }
    if (ui.followHeld.playlist) return false;
    pl.scrollX = to;
    keepInRange();
    redraw('playlist');
    return true;
  }

  /** @returns {number} the song step the last block ends on (0 for an empty playlist) */
  function songEnd() {
    let end = 0;
    for (const p of Object.values(store.song.placements)) end = Math.max(end, placeEnd(p));
    return end;
  }

  /** Zooms and scrolls so the whole song shows, from its first bar. @returns {void} */
  function fit() {
    const width = Math.max(120, playlistViewport.w - playlistViewport.namesW);
    const steps = Math.max(feel('plFitMinBars', FIT_MIN_BARS) * STEPS_PER_BAR, songEnd());
    ui.playlist.zoomX = width / (steps * (1 + feel('plFitAir', FIT_AIR)));
    ui.playlist.scrollX = 0;
    ui.playlist.scrollY = 0;
    keepInRange();
    redraw('playlist');
  }

  /**
   * One of the playlist's own numbers was changed (scope 'pl'): its snap, its zoom, the pattern of
   * the picked blocks.
   * @param {string} param
   * @param {number} value
   * @param {string} [gesture]
   * @returns {void}
   */
  function plNumber(param, value, gesture) {
    const pl = ui.playlist;
    if (param === 'zoomX') {
      // The middle of what shows stays in the middle.
      const width = Math.max(120, playlistViewport.w - playlistViewport.namesW);
      const mid = pl.scrollX + width / pl.zoomX / 2;
      pl.zoomX = clamp(value, PL_ZOOM.zoomX.min, PL_ZOOM.zoomX.max);
      pl.scrollX = Math.max(0, mid - width / pl.zoomX / 2);
    } else if (param === 'rowH') pl.rowH = clamp(value, PL_ZOOM.rowH.min, PL_ZOOM.rowH.max);
    else if (param === 'blockPattern') { setPattern(Math.round(value), gesture); return; }
    keepInRange();
    redraw('playlist');
  }

  // ---------------------------------------------------------------- painting, picking

  /**
   * Puts the picked pattern on a lane at a step (an empty pattern too). A block that would run
   * into the next one on the lane is cut short to fit; a start inside a block puts nothing.
   * @param {any} a  placePaint { lane, step, gesture? }
   * @returns {void}
   */
  function placePaint(a) {
    const lane = Math.round(Number(a.lane));
    // Ticks (item 96: a snap finer than a step puts a block on a part of a step).
    const step = clamp(tk(a.step), 0, MAX_TICKS - 1);
    ui.focus = 'playlist';
    ui.playlist.fresh = [];
    // Item 58: the last block pressed was an automation clip's: the Draw tool puts that clip down.
    const clip = ui.paintAuto && store.song.autos ? store.song.autos[ui.paintAuto] : null;
    if (clip) {
      if (!(lane >= 0 && lane < lanes)) { redraw('playlist'); return; }
      let len = tk(brushLength(ui.playlist, clip.id, clip.lengthSteps));
      for (const t of taken(lane, new Set())) {
        if (step >= t.a && step < t.b) { redraw('playlist'); return; }
        if (t.a > step) len = Math.min(len, t.a - step);
      }
      // A block is at least one step long: too little room before the next block puts nothing.
      if (len < T) { redraw('playlist'); return; }
      const cid = store.newId();
      if (send([{ op: 'placeAdd', placement: Object.assign({ id: cid, patternId: clip.id, lane }, addFields({ start: step, length: len })) }], a.gesture)) ui.playlist.fresh = [cid];
      return;
    }
    const p = store.song.patterns[ui.patternId];
    if (!p || !(lane >= 0 && lane < lanes)) {
      if (!p) deps.say('There is no pattern to place yet. Press + in the pattern list for a new one.', true);
      redraw('playlist');
      return;
    }
    // Item 66: as long as the block last clicked or resized, when that was a block of this pattern.
    let length = tk(brushLength(ui.playlist, p.id, p.lengthSteps));
    for (const t of taken(lane, new Set())) {
      if (step >= t.a && step < t.b) { redraw('playlist'); return; }
      if (t.a > step) length = Math.min(length, t.a - step);
    }
    if (length < T) { redraw('playlist'); return; }
    const id = store.newId();
    // Item 78: checked again where the change is applied (a friend's block there at the same moment).
    if (send([{ op: 'placeAdd', placement: Object.assign({ id, patternId: p.id, lane }, addFields({ start: step, length })), ifFree: true }], a.gesture)) ui.playlist.fresh = [id];
  }

  /**
   * Item 92: Shift + drag on empty space with the Draw tool paints a run of the brush along a lane,
   * back to back (FL's paint drag). Every slot of the brush's length, counted from the anchor, that
   * the stretch [from, to] touches gets a block when the whole slot is free; the slots before the
   * song's first step, and those a block already covers in part, are left out. One gesture, one undo step.
   * @param {any} a  placePaintRun { lane, anchor, from, to, gesture }
   * @returns {void}
   */
  function placePaintRun(a) {
    const lane = Math.round(Number(a.lane));
    if (!(lane >= 0 && lane < lanes)) return;
    const anchor = tk(a.anchor);
    const clip = ui.paintAuto && store.song.autos ? store.song.autos[ui.paintAuto] : null;
    const pat = clip ? null : store.song.patterns[ui.patternId];
    const id = clip ? clip.id : pat ? pat.id : '';
    if (!id) return;
    const len = Math.max(1, tk(brushLength(ui.playlist, id, clip ? clip.lengthSteps : /** @type {any} */ (pat).lengthSteps)));
    const from = Math.floor((tk(a.from) - anchor) / len);
    const to = Math.floor((tk(a.to) - anchor) / len);
    const room = taken(lane, new Set());
    /** @type {Edit[]} */
    const edits = [];
    for (let k = from; k <= to; k++) {
      const start = anchor + k * len;
      if (start < 0 || start + len > MAX_TICKS || !free(room, start, start + len)) continue;
      room.push({ a: start, b: start + len });
      edits.push({ op: 'placeAdd', placement: Object.assign({ id: store.newId(), patternId: id, lane }, addFields({ start, length: len })), ifFree: true });
    }
    ui.focus = 'playlist';
    send(edits, a.gesture);
  }

  /**
   * Item 92: cuts blocks where a right-click-and-hold knife crossed them (one undo step).
   * @param {any} a  placeSlice { cuts: [{id, step}], gesture }
   * @returns {void}
   */
  function placeSlice(a) {
    /** @type {Edit[]} */
    const edits = [];
    const done = new Set();
    for (const c of Array.isArray(a.cuts) ? a.cuts : []) {
      const p = c && store.song.placements[c.id];
      if (!p || done.has(p.id)) continue;
      done.add(p.id);
      edits.push(...cut(p, Number(c.step)));
    }
    ui.focus = 'playlist';
    if (!send(edits, a.gesture)) redraw('playlist');
  }

  /**
   * The edits that put every lane where `to` says: its blocks, and what it holds of its own (mute,
   * name, colour). to(lane) is the lane's new number, or -1 when it goes (its blocks are removed).
   * A lane that nothing moves to ends at a new lane's start values. `more` adds blocks or own data
   * after the move (a clone).
   * @param {(lane: number) => number} to
   * @param {Map<number, {muted: boolean, name: string, color: number}>} [own]   more own data, by new lane
   * @returns {Edit[]}
   */
  function relane(to, own) {
    const song = store.song;
    /** @type {Edit[]} */
    const edits = [];
    for (const p of Object.values(song.placements)) {
      const n = to(p.lane);
      if (n < 0) edits.push({ op: 'placeRemove', placementId: p.id });
      else if (n !== p.lane) edits.push({ op: 'placeSet', placementId: p.id, changes: { lane: n } });
    }
    /** @type {Map<number, {muted: boolean, name: string, color: number}>} */
    const want = new Map();
    for (let i = 0; i < lanes; i++) {
      const n = to(i);
      if (n >= 0 && n < lanes) want.set(n, laneInfo(song, i));
    }
    if (own) for (const [n, info] of own) want.set(n, info);
    const blank = { muted: false, name: '', color: -1 };
    for (let i = 0; i < lanes; i++) {
      const now = laneInfo(song, i);
      const next = want.get(i) || blank;
      for (const key of /** @type {('muted'|'name'|'color')[]} */ (['muted', 'name', 'color'])) {
        if (now[key] !== next[key]) edits.push({ op: 'laneSet', lane: i, key, value: next[key] });
      }
    }
    return edits;
  }

  /**
   * True when a lane has nothing at all: no block and nothing of its own.
   * @param {number} lane
   * @returns {boolean}
   */
  function laneEmpty(lane) {
    const info = laneInfo(store.song, lane);
    if (info.muted || info.name || info.color >= 0) return false;
    return !Object.values(store.song.placements).some((p) => p.lane === lane);
  }

  /**
   * Sends a lane change as one undo step.
   * @param {Edit[]} edits
   * @returns {boolean}
   */
  function sendLanes(edits) {
    if (!edits.length) return false;
    // batchOf: more than one batch's worth (a lane removed from a full playlist) goes as batches in one batch.
    const ok = store.request(batchOf(edits));
    if (!ok) deps.say('That did not fit in this song.', true);
    redraw('playlist');
    return !!ok;
  }

  /** Item 92: the lane a Shift + wheel over the names is moving, followed while the wheel turns on. */
  let laneFollow = { row: -1, lane: -1, at: -Infinity };
  /** How long after a notch the next one still moves the same lane (ms). */
  const LANE_FOLLOW_MS = 800;

  /**
   * Item 92: Shift + wheel over a lane's name moves the lane up or down: its blocks, its mute, and
   * (song format 15) its name and colour trade places with the next lane's (FL's reorder of tracks).
   * While the wheel turns on over the same name, the lane that moved goes on moving. One notch, one
   * undo step; friends get the edits as usual.
   * @param {any} a  laneMove { lane, dir }
   * @returns {void}
   */
  function laneMove(a) {
    const row = Math.round(Number(a.lane));
    const dir = Number(a.dir) > 0 ? 1 : -1;
    if (!(row >= 0 && row < lanes)) return;
    const t = performance.now();
    const lane = laneFollow.row === row && t - laneFollow.at < feel('laneFollowMs', LANE_FOLLOW_MS) ? laneFollow.lane : row;
    const other = lane + dir;
    ui.focus = 'playlist';
    if (other < 0 || other >= lanes) { laneFollow = { row, lane, at: t }; return; }
    laneFollow = { row, lane: other, at: t };
    const edits = relane((x) => (x === lane ? other : x === other ? lane : x));
    if (!edits.length) return;
    if (!store.request(edits.length === 1 ? edits[0] : { op: 'batch', edits })) redraw('playlist');
  }

  /**
   * One item of a lane's menu (FL's track menu).
   * @param {any} a  laneTool { lane, tool }
   * @returns {void}
   */
  function laneTool(a) {
    const lane = Math.round(Number(a.lane));
    if (!(lane >= 0 && lane < lanes)) return;
    ui.focus = 'playlist';
    const last = lanes - 1;
    const label = laneLabel(store.song, lane);
    let close = true;
    switch (a.tool) {
      case 'muteClips':
      case 'unmuteClips': {
        const value = a.tool === 'muteClips';
        const edits = Object.values(store.song.placements).filter((p) => p.lane === lane && (p.muted === true) !== value)
          .map((p) => ({ op: 'placeSet', placementId: p.id, changes: { muted: value } }));
        if (edits.length) sendLanes(edits);
        else deps.say(label + ': ' + (value ? 'no block to mute.' : 'no muted block.'));
        close = false;
        break;
      }
      case 'insert':
        if (!laneEmpty(last)) { deps.say('The last track (' + laneLabel(store.song, last) + ') is in use, so there is no room to insert one.', true); break; }
        sendLanes(relane((x) => (x >= lane ? x + 1 : x)));
        break;
      case 'delete':
        sendLanes(relane((x) => (x === lane ? -1 : x > lane ? x - 1 : x)));
        break;
      case 'clone': {
        if (lane >= last || !laneEmpty(last)) { deps.say('The last track (' + laneLabel(store.song, last) + ') is in use, so there is no room for a clone.', true); break; }
        const edits = relane((x) => (x > lane ? x + 1 : x), new Map([[lane + 1, laneInfo(store.song, lane)]]));
        for (const p of Object.values(store.song.placements)) {
          if (p.lane !== lane) continue;
          edits.push({
            op: 'placeAdd',
            placement: Object.assign({ id: store.newId(), patternId: p.patternId, lane: lane + 1 },
              addFields({ start: placeStartTicks(p), length: placeLengthTicks(p), offset: placeOffsetTicks(p) }),
              { name: p.name || '', color: typeof p.color === 'number' ? p.color : -1, muted: p.muted === true }),
          });
        }
        sendLanes(edits);
        break;
      }
      case 'up':
      case 'down': {
        const other = lane + (a.tool === 'up' ? -1 : 1);
        if (other < 0 || other > last) break;
        if (sendLanes(relane((x) => (x === lane ? other : x === other ? lane : x))) && ui.plMenu && ui.plMenu.kind === 'lane') {
          // The menu goes with its lane.
          ui.plMenu = { kind: 'lane', lane: other };
        }
        close = false;
        break;
      }
      default: return;
    }
    if (close) ui.plMenu = null;
    redraw('playlist');
  }

  /**
   * Mutes or unmutes blocks (song format 15). One gesture is one undo step.
   * @param {string[]} ids
   * @param {boolean} value
   * @param {string} [gesture]
   * @returns {void}
   */
  function muteBlocks(ids, value, gesture) {
    ui.focus = 'playlist';
    const edits = ids.map((id) => store.song.placements[id]).filter((p) => p && (p.muted === true) !== value)
      .map((p) => ({ op: 'placeSet', placementId: p.id, changes: { muted: value } }));
    if (!edits.length) return;
    if (!send(edits, gesture)) redraw('playlist');
  }

  /** @returns {{zoomX: number, rowH: number, scrollX: number, scrollY: number}} the view as it is now */
  function viewNow() {
    const pl = ui.playlist;
    return { zoomX: pl.zoomX, rowH: pl.rowH, scrollX: pl.scrollX, scrollY: pl.scrollY };
  }

  /**
   * FL's Ctrl + right-drag: zoom to the area dragged over (steps and lanes). The view before is kept
   * for the next Ctrl + right click (the first one, when several zooms follow each other).
   * @param {any} a  zoomArea { view: 'playlist', fromStep, toStep, laneA, laneB }
   * @returns {void}
   */
  function zoomArea(a) {
    const pl = ui.playlist;
    if (!pl.unzoom) pl.unzoom = viewNow();
    const from = Math.max(0, Number(a.fromStep) || 0);
    const to = Math.max(from + 1, Number(a.toStep) || 0);
    const width = Math.max(120, playlistViewport.w - playlistViewport.namesW);
    pl.zoomX = width / (to - from);
    pl.scrollX = from;
    const laneA = clamp(Math.round(Number(a.laneA) || 0), 0, lanes - 1);
    const laneB = clamp(Math.round(Number(a.laneB) || 0), laneA, lanes - 1);
    const rowsH = Math.max(PL_ZOOM.rowH.min, playlistViewport.h - (playlistViewport.rulerH || 0));
    pl.rowH = rowsH / (laneB - laneA + 1);
    pl.scrollY = laneA;
    ui.followHeld.playlist = true;
    ui.focus = 'playlist';
    keepInRange();
    redraw('playlist');
  }

  /**
   * FL's Ctrl + right click: back to the view before the last zoom to an area; with none, the whole
   * song shows (fit), and the next one comes back.
   * @returns {void}
   */
  function unzoom() {
    const pl = ui.playlist;
    ui.focus = 'playlist';
    if (pl.unzoom) {
      Object.assign(pl, pl.unzoom);
      pl.unzoom = null;
      keepInRange();
      redraw('playlist');
      return;
    }
    pl.unzoom = viewNow();
    fit();
  }

  /**
   * @param {any} a  placeSelect { ids, add, toggle }
   * @returns {void}
   */
  function placeSelect(a) {
    const pl = ui.playlist;
    const ids = (Array.isArray(a.ids) ? a.ids : []).filter((/** @type {string} */ id) => store.song.placements[id]);
    if (a.toggle) { for (const id of ids) { if (pl.picked.has(id)) pl.picked.delete(id); else pl.picked.add(id); } }
    else if (a.add) for (const id of ids) pl.picked.add(id);
    else pl.picked = new Set(ids);
    ui.focus = 'playlist';
    if (ui.plMenu && ui.plMenu.kind === 'block' && !pl.picked.size) ui.plMenu = null;
    redraw('playlist');
  }

  // ---------------------------------------------------------------- moving and stretching

  /**
   * The blocks of an origin list that are still in the song.
   * @param {any} list
   * @returns {Origin[]}
   */
  function alive(list) {
    return (Array.isArray(list) ? list : []).filter((/** @type {Origin} */ o) => o && store.song.placements[o.id]);
  }

  /**
   * How far a group of blocks may move, in time and in lanes: the asked distances when every
   * block lands on free room. Else, on the lanes asked for, the nearest distance in time on the
   * way back to where they were that does; and when there is none, the same one lane nearer to
   * where they came from, and so on (where they came from is always free).
   * @param {Origin[]} origin
   * @param {number} want       steps (a fraction too)
   * @param {number} wantLane   lanes
   * @param {boolean} [copies]  the blocks are copies: the originals stay and are in the way (where
   *                            they came from is then not free, and the answer may not be either)
   * @returns {{d: number, dLane: number}}   d in ticks
   */
  function freeMove(origin, want, wantLane, copies) {
    const moving = copies ? new Set() : new Set(origin.map((o) => o.id));
    /** @type {Map<number, {a: number, b: number}[]>} */
    const others = new Map();
    /**
     * @param {number} lane
     * @returns {{a: number, b: number}[]}
     */
    const room = (lane) => {
      let list = others.get(lane);
      if (!list) { list = taken(lane, moving); others.set(lane, list); }
      return list;
    };
    // The whole group stays on the lanes there are, and after the song's first step.
    let lo = -Infinity;
    let laneLo = -Infinity;
    let laneHi = Infinity;
    for (const o of origin) {
      lo = Math.max(lo, -tk(o.startStep));
      laneLo = Math.max(laneLo, -o.lane);
      laneHi = Math.min(laneHi, lanes - 1 - o.lane);
    }
    const d0 = Math.max(lo, tk(want));
    // The way back goes in the largest part of a step the asked distance is made of (whole steps, or
    // the snap's part of one), so a block that has to stop short still lands on the grid.
    let by = 1;
    for (const g of [T, T / 2, T / 3, T / 4, T / 6]) if (d0 % g === 0) { by = g; break; }
    let dLane = clamp(Math.round(wantLane) || 0, laneLo, laneHi);
    const laneDir = dLane > 0 ? -1 : 1;
    for (;;) {
      const dir = d0 > 0 ? -by : by;
      for (let d = d0; ; d += dir) {
        let ok = true;
        for (const o of origin) {
          const a = tk(o.startStep) + d;
          const b = a + tk(o.lengthSteps);
          if (b > MAX_TICKS || !free(room(o.lane + dLane), a, b)) { ok = false; break; }
        }
        if (ok) return { d, dLane };
        if (d === 0) break;
      }
      if (dLane === 0) return { d: 0, dLane: 0 };
      dLane += laneDir;
    }
  }

  /**
   * @param {any} a  placeMove { origin, dStep, dLane, phase, gesture }
   * @returns {void}
   */
  function placeMove(a) {
    const origin = alive(a.origin).map((/** @type {any} */ o) => Object.assign({}, o, { lane: typeof o.lane === 'number' ? o.lane : store.song.placements[o.id].lane }));
    if (!origin.length) return;
    const to = freeMove(origin, Number(a.dStep) || 0, Number(a.dLane) || 0);
    /** @type {Edit[]} */
    const edits = [];
    for (const o of origin) {
      const p = store.song.placements[o.id];
      /** @type {Object<string, number>} */
      const changes = changesTo(p, { start: tk(o.startStep) + to.d });
      if (p.lane !== o.lane + to.dLane) changes.lane = o.lane + to.dLane;
      if (Object.keys(changes).length) edits.push({ op: 'placeSet', placementId: o.id, changes });
    }
    ui.focus = 'playlist';
    send(edits, a.gesture);
  }

  /**
   * Stretches or shortens blocks from one edge. Each block goes as far as it can: down to one
   * step (a block is never shorter, song format 20 too), and up to its neighbour. The start edge trims the block from the left: the pattern
   * keeps its place in time, so the block gets a start offset into it.
   * @param {any} a  placeResize { origin, edge, dStep, phase, gesture }
   * @returns {void}
   */
  function placeResize(a) {
    const origin = alive(a.origin);
    if (!origin.length) return;
    const want = tk(a.dStep);
    const unit = Math.max(1, tk(Number(a.unit) || 1));
    const least = T;
    /** @type {Edit[]} */
    const edits = [];
    for (const o of origin) {
      const p = store.song.placements[o.id];
      // A pattern or (item 58) an automation clip: the block loops it at its length.
      const clipLen = clipLengthSteps(store.song, p.patternId);
      const patT = clipLen > 0 ? clipLen * T : 0;
      const oStart = tk(o.startStep);
      const oLen = tk(o.lengthSteps);
      // An edge dragged up to (or past) the block's other edge stops one grid step short of it,
      // so the block never shrinks to a sliver that is off the grid.
      let d = want;
      if (a.edge === 'start') while (d > 0 && oLen - d < least) d -= unit;
      else while (d < 0 && oLen + d < least) d += unit;
      const others = taken(p.lane, new Set([o.id]));
      const end = oStart + oLen;
      /** @type {Object<string, number>} */
      let changes = {};
      if (a.edge === 'start') {
        // Not past the block before it, not before the song's first step, not past its own end.
        let lo = 0;
        for (const t of others) if (t.b <= oStart && t.b > lo) lo = t.b;
        const start = clamp(oStart + d, lo, end - least);
        const offset = patT ? (((tk(o.offsetSteps) + start - oStart) % patT) + patT) % patT : 0;
        changes = changesTo(p, { start, length: end - start, offset });
      } else {
        // Not into the block after it.
        let hi = MAX_TICKS;
        for (const t of others) if (t.a >= end && t.a < hi) hi = t.a;
        const length = clamp(oLen + d, least, hi - oStart);
        changes = changesTo(p, { length });
      }
      if (Object.keys(changes).length) edits.push({ op: 'placeSet', placementId: o.id, changes });
    }
    ui.focus = 'playlist';
    send(edits, a.gesture);
    // Item 66: the grabbed block's new length is what the next click on empty space puts down.
    const grabbed = a.phase === 'end' && typeof a.grab === 'string' ? store.song.placements[a.grab] : null;
    if (grabbed) ui.playlist.brush = { patternId: grabbed.patternId, lengthSteps: placeLength(grabbed) };
  }

  /**
   * Where Shift-dragged copies of blocks would land: the asked distances when every copy finds free
   * room (the originals stay, so they are in the way), else the nearest free place on the way back,
   * as a move finds it. Null when there is no free place.
   * @param {Origin[]} origin
   * @param {number} dStep
   * @param {number} dLane
   * @returns {{d: number, dLane: number}|null}   d in ticks
   */
  function copyPlace(origin, dStep, dLane) {
    const to = freeMove(origin, dStep, dLane, true);
    for (const o of origin) {
      const a = tk(o.startStep) + to.d;
      const len = tk(o.lengthSteps);
      if (o.lane + to.dLane < 0 || o.lane + to.dLane >= lanes || a < 0 || a + len > MAX_TICKS) return null;
      if (!free(taken(o.lane + to.dLane, new Set()), a, a + len)) return null;
    }
    return to;
  }

  /**
   * Shift + drag on a block (item 66): while it lasts, a faint picture of the copies where they
   * would land; when the button is let go they go there (one undo step; the originals stay). The
   * copies of picked blocks are the picked ones afterwards, so the next Shift-drag copies them on.
   * @param {any} a  placeCopy { origin, dStep, dLane, phase, gesture }
   * @returns {void}
   */
  function placeCopy(a) {
    const pl = ui.playlist;
    const origin = alive(a.origin).map((/** @type {any} */ o) => {
      const p = store.song.placements[o.id];
      return Object.assign({}, o, { lane: typeof o.lane === 'number' ? o.lane : p.lane });
    });
    ui.focus = 'playlist';
    const to = origin.length && a.phase !== 'cancel' ? copyPlace(origin, Number(a.dStep) || 0, Number(a.dLane) || 0) : null;
    if (a.phase !== 'end') {
      pl.ghost = to ? origin.map((o) => {
        const p = store.song.placements[o.id];
        return { lane: o.lane + to.dLane, startStep: (tk(o.startStep) + to.d) / T, lengthSteps: tk(o.lengthSteps) / T, patternId: p.patternId };
      }) : null;
      redraw('playlist');
      return;
    }
    pl.ghost = null;
    if (!to) { redraw('playlist'); return; }
    /** @type {Edit[]} */
    const edits = [];
    /** @type {string[]} */
    const made = [];
    for (const o of origin) {
      const p = store.song.placements[o.id];
      const id = store.newId();
      made.push(id);
      edits.push({
        op: 'placeAdd',
        placement: Object.assign({ id, patternId: p.patternId, lane: o.lane + to.dLane },
          addFields({ start: tk(o.startStep) + to.d, length: tk(o.lengthSteps), offset: placeOffsetTicks(p) }),
          { name: p.name || '', color: typeof p.color === 'number' ? p.color : -1, muted: p.muted === true }),
      });
    }
    const wasPicked = origin.every((o) => pl.picked.has(o.id));
    if (send(edits, a.gesture) && wasPicked) pl.picked = new Set(made);
    redraw('playlist');
  }

  /**
   * Removes blocks.
   * @param {string[]} ids
   * @param {string} [gesture]
   * @returns {void}
   */
  function remove(ids, gesture) {
    const list = (Array.isArray(ids) ? ids : []).filter((id) => store.song.placements[id]);
    for (const id of list) ui.playlist.picked.delete(id);
    ui.focus = 'playlist';
    // Item 58: an automation clip whose every block goes goes with them (it lives only on the
    // playlist); autoRemove takes its blocks along, so they are not removed one by one.
    const song = store.song;
    const going = new Set(list);
    /** @type {Set<string>} */
    const clips = new Set();
    for (const id of list) {
      const cid = song.placements[id].patternId;
      if (!isAutoClip(song, cid) || clips.has(cid)) continue;
      if (Object.values(song.placements).every((p) => p.patternId !== cid || going.has(p.id))) clips.add(cid);
    }
    /** @type {Edit[]} */
    const edits = list.filter((id) => !clips.has(song.placements[id].patternId)).map((id) => ({ op: 'placeRemove', placementId: id }));
    for (const cid of clips) edits.push({ op: 'autoRemove', autoId: cid });
    if (!send(edits, gesture)) redraw('playlist');
  }

  // ---------------------------------------------------------------- tools

  /**
   * The edits that cut one block in two at a song step (none when the step is not inside it).
   * @param {Placement} p
   * @param {number} step
   * @returns {Edit[]}
   */
  function cut(p, step) {
    const s = placeStartTicks(p);
    const n = placeLengthTicks(p);
    const c = tk(step) - s;
    // Both parts at least one step long (a block never is shorter).
    if (!(c >= T && n - c >= T)) return [];
    const len = Math.max(1, clipLengthSteps(store.song, p.patternId)) * T;
    return [
      { op: 'placeSet', placementId: p.id, changes: changesTo(p, { length: c }) },
      {
        op: 'placeAdd',
        placement: Object.assign({ id: store.newId(), patternId: p.patternId, lane: p.lane },
          addFields({ start: s + c, length: n - c, offset: (placeOffsetTicks(p) + c) % len }),
          { name: p.name || '', color: typeof p.color === 'number' ? p.color : -1, muted: p.muted === true }),
      },
    ];
  }

  /**
   * Cuts the picked blocks at the play start (every block there when none is picked).
   * @returns {void}
   */
  function splitAtStart() {
    const at = sessionStore.session.fromStep;
    const list = ui.playlist.picked.size ? picked() : Object.values(store.song.placements);
    /** @type {Edit[]} */
    const edits = [];
    for (const p of list) edits.push(...cut(p, at));
    ui.focus = 'playlist';
    if (!edits.length) { deps.say('Split: put the play start inside a block first (click the ruler there), or use the Split tool and click the block.', true); return; }
    send(edits);
  }

  /** Copies the picked blocks. @returns {boolean} */
  function copy() {
    const list = picked();
    if (!list.length) return false;
    // Ticks, kept as steps with a fraction (item 96).
    const first = Math.min(...list.map((p) => placeStartTicks(p)));
    const end = Math.max(...list.map((p) => placeEndTicks(p)));
    ui.playlist.clip = {
      blocks: list.map((p) => ({
        lane: p.lane, patternId: p.patternId, at: (placeStartTicks(p) - first) / T, lengthSteps: placeLengthTicks(p) / T,
        offsetSteps: placeOffsetTicks(p) / T, name: p.name || '', color: typeof p.color === 'number' ? p.color : -1, muted: p.muted === true,
      })),
      span: (end - first) / T,
    };
    ui.playlist.pasteAt = null;
    return true;
  }

  /**
   * Puts copied blocks in at a step, each on its own lane. Blocks without room (or whose pattern
   * is gone) are left out. The new blocks are the picked ones afterwards.
   * @param {import('./uiState.js').PlaylistClip} clip
   * @param {number} at
   * @param {string} what   for the note to the player ("Paste")
   * @returns {boolean} true when at least one block went in
   */
  function putIn(clip, at, what) {
    /** @type {Edit[]} */
    const edits = [];
    /** @type {string[]} */
    const made = [];
    /** @type {Map<number, {a: number, b: number}[]>} */
    const rooms = new Map();
    let left = 0;
    for (const b of clip.blocks) {
      const pat = blockClip(store.song, b.patternId);
      if (!pat || !(b.lane >= 0 && b.lane < lanes)) { left++; continue; }
      if (!rooms.has(b.lane)) rooms.set(b.lane, taken(b.lane, new Set()));
      const room = /** @type {{a: number, b: number}[]} */ (rooms.get(b.lane));
      const start = tk(at) + tk(b.at);
      const len = tk(b.lengthSteps);
      if (start + len > MAX_TICKS || !free(room, start, start + len)) { left++; continue; }
      room.push({ a: start, b: start + len });
      const id = store.newId();
      made.push(id);
      edits.push({
        op: 'placeAdd',
        placement: Object.assign({ id, patternId: b.patternId, lane: b.lane }, addFields({ start, length: len, offset: tk(b.offsetSteps) }),
          { name: b.name, color: b.color, muted: b.muted === true }),
      });
    }
    ui.focus = 'playlist';
    if (left) deps.say(what + ': ' + left + (left === 1 ? ' block was' : ' blocks were') + ' left out (no room there, or the pattern is gone).', !edits.length);
    if (!send(edits)) return false;
    ui.playlist.picked = new Set(made);
    return true;
  }

  /**
   * Pastes the copied blocks at the play start, then right after each paste (until the play
   * start is moved).
   * @returns {void}
   */
  function paste() {
    const clip = ui.playlist.clip;
    if (!clip) { deps.say('Nothing copied yet. Pick blocks and press Ctrl+C first.', true); return; }
    const from = sessionStore.session.fromStep;
    const next = ui.playlist.pasteAt;
    const at = next && next.from === from ? next.at : from;
    putIn(clip, at, 'Paste');
    ui.playlist.pasteAt = { at: (tk(at) + Math.max(T, tk(clip.span))) / T, from };
    redraw('playlist');
  }

  /**
   * Copies the picked blocks to right after themselves (the next grid line after their end).
   * @returns {void}
   */
  function duplicate() {
    const list = pickedOrSay('Duplicate');
    if (!list.length) return;
    const first = Math.min(...list.map((p) => placeStartTicks(p)));
    const end = Math.max(...list.map((p) => placeEndTicks(p)));
    const u = Math.max(1, tk(plSnapRule(ui.playlist, ui).unit));
    const span = Math.max(u, Math.ceil((end - first) / u) * u);
    const keep = ui.playlist.clip;
    const keepAt = ui.playlist.pasteAt;
    copy();
    putIn(/** @type {import('./uiState.js').PlaylistClip} */ (ui.playlist.clip), (first + span) / T, 'Duplicate');
    // Duplicate does not touch what Ctrl+C copied.
    ui.playlist.clip = keep;
    ui.playlist.pasteAt = keepAt;
    redraw('playlist');
  }

  /**
   * Arrow keys: move the picked blocks by the snap (or one step).
   * @param {number} dSteps
   * @returns {void}
   */
  function nudge(dSteps) {
    const origin = picked().map((p) => ({ id: p.id, startStep: placeStartTicks(p) / T, lengthSteps: placeLengthTicks(p) / T, offsetSteps: placeOffsetTicks(p) / T, lane: p.lane }));
    if (origin.length) placeMove({ origin, dStep: dSteps, dLane: 0, phase: 'end', gesture: undefined });
  }

  /** Puts the loop round the picked blocks and switches it on. @returns {void} */
  function loopToPicked() {
    const list = pickedOrSay('Loop');
    if (!list.length) return;
    // The loop sits on whole steps: round a block on a part of a step outwards.
    const a = Math.floor(Math.min(...list.map((p) => placeStart(p))));
    const b = Math.ceil(Math.max(...list.map((p) => placeEnd(p))));
    sessionStore.request({ op: 'loopSet', on: true, startStep: a, endStep: b });
    ui.focus = 'playlist';
    redraw('playlist');
  }

  /**
   * Gives the picked blocks patterns of their own: a copy of each pattern (every instrument's
   * notes, one patternDup edit), put right after it in the song's list. Blocks of one pattern
   * stay together on its copy.
   * @returns {void}
   */
  function unique() {
    const list = pickedOrSay('Own copy');
    if (!list.length) return;
    const song = store.song;
    /** @type {Map<string, string>} old pattern id -> new pattern id */
    const copies = new Map();
    /** @type {Edit[]} */
    const edits = [];
    for (const p of list) {
      // Item 58: a clip's block gets a copy of its clip (same line, its own from now on).
      const own = song.autos ? song.autos[p.patternId] : null;
      if (own) {
        if (!copies.has(own.id)) {
          const id = store.newId();
          copies.set(own.id, id);
          /** @type {any} */
          const copy = JSON.parse(JSON.stringify(own));
          copy.id = id;
          copy.name = (own.name || 'Clip').slice(0, 58) + ' (own)';
          edits.push({ op: 'autoAdd', auto: copy });
        }
        edits.push({ op: 'placeSet', placementId: p.id, changes: { patternId: copies.get(own.id) } });
        continue;
      }
      const pat = song.patterns[p.patternId];
      if (!pat) continue;
      if (!copies.has(pat.id)) {
        if (song.patternOrder.length + copies.size >= defs.limits.maxPatterns) { deps.say('Own copy: the song cannot hold more patterns.', true); return; }
        const id = store.newId();
        copies.set(pat.id, id);
        edits.push({ op: 'patternDup', patternId: pat.id, newId: id });
      }
      edits.push({ op: 'placeSet', placementId: p.id, changes: { patternId: copies.get(pat.id) } });
    }
    ui.focus = 'playlist';
    if (!send(edits)) return;
    deps.say(list.length === 1 ? 'The block now plays a copy of its own. Changing it leaves the other blocks alone.'
      : 'The blocks now play copies of their own. Changing them leaves the other blocks alone.');
  }

  /**
   * Points the picked blocks at another pattern of the song.
   * @param {number} index   a place in patternChoices().ids
   * @param {string} [gesture]
   * @returns {void}
   */
  function setPattern(index, gesture) {
    const c = blockPatternChoices(store.song, ui.playlist.picked);
    if (!c || !c.ids.length) return;
    const pid = c.ids[clamp(index, 0, c.ids.length - 1)];
    ui.focus = 'playlist';
    // An automation clip's block keeps its clip (item 58).
    if (!send(picked().filter((p) => p.patternId !== pid && !isAutoClip(store.song, p.patternId)).map((p) => ({ op: 'placeSet', placementId: p.id, changes: { patternId: pid } })), gesture)) redraw('playlist');
  }

  /**
   * Opens a block's pattern in the piano roll: on the picked instrument when it has notes in the
   * pattern, else on the first instrument that has, else on the picked one.
   * @param {string} id
   * @returns {void}
   */
  function open(id) {
    const p = store.song.placements[id];
    // Item 58: an automation clip's block opens its clip in the Automation window.
    if (p && isAutoClip(store.song, p.patternId)) {
      ui.auto.clipId = p.patternId;
      ui.auto.hover = null;
      ui.paintAuto = p.patternId;
      if (deps.showWindow) deps.showWindow('automation');
      redraw('auto');
      return;
    }
    const pat = p ? store.song.patterns[p.patternId] : null;
    if (!p || !pat) return;
    const first = store.song.trackOrder.find((tid) => !!pat.parts[tid]) || '';
    const trackId = pat.parts[ui.selectedTrack] ? ui.selectedTrack : (first || ui.selectedTrack || store.song.trackOrder[0] || '');
    if (!store.song.tracks[trackId]) { deps.pickPattern(pat.id); return; }
    deps.openRoll(trackId, pat.id);
  }

  /**
   * One use of a block tool (the block menu's buttons).
   * @param {any} a  placeTool { tool }
   * @returns {void}
   */
  function tool(a) {
    let close = true;
    switch (a.tool) {
      case 'split': splitAtStart(); break;
      case 'loop': loopToPicked(); close = false; break;
      case 'duplicate': duplicate(); break;
      case 'unique': unique(); close = false; break;
      case 'open': { const list = picked(); if (list.length) open(list[0].id); break; }
      case 'remove': remove([...ui.playlist.picked]); break;
      default: return;
    }
    if (close && ui.plMenu) ui.plMenu = null;
    redraw('playlist');
  }

  // ---------------------------------------------------------------- markers

  /**
   * Adds a marker at a step (left out: at the play start).
   * @param {any} a  markerAdd { step? }
   * @returns {void}
   */
  function markerAdd(a) {
    const step = clamp(Math.round(a.step === undefined ? sessionStore.session.fromStep : Number(a.step) || 0), 0, MAX_SONG_STEPS);
    const markers = store.song.markers || {};
    // One marker per step: a second one there would only hide the first.
    const there = Object.values(markers).find((m) => m.step === step);
    ui.focus = 'playlist';
    if (there) { ui.plMenu = { kind: 'marker', id: there.id }; redraw('playlist'); return; }
    const id = store.newId();
    let n = Object.keys(markers).length + 1;
    const names = new Set(Object.values(markers).map((m) => m.name));
    while (names.has('Marker ' + n)) n++;
    if (!store.request({ op: 'markerAdd', marker: { id, step, name: 'Marker ' + n } })) deps.say('No more markers fit in this song.', true);
  }

  // ---------------------------------------------------------------- the actions

  /**
   * Handles the actions of this part. Returns false for the ones it does not know, and for the
   * shared shortcuts (copy, paste, the arrow keys...) while the player is not working in the playlist.
   * @param {string} type
   * @param {any} a
   * @returns {boolean}
   */
  function handle(type, a) {
    const pl = ui.playlist;
    switch (type) {
      case A.ACTION_VIEW_CHANGE: if (a.view !== 'playlist') return false; viewChange(a); return true;
      case A.ACTION_PLAYLIST_FIT: fit(); return true;
      case A.ACTION_PLACE_PAINT: placePaint(a); return true;
      case A.ACTION_PLACE_PICK: {
        // A press on a block: the pattern it plays is the picked pattern everywhere. An automation
        // clip's block (item 58): the Draw tool puts that clip down, and the Automation window shows it.
        const p = store.song.placements[a.id];
        if (p && isAutoClip(store.song, p.patternId)) {
          ui.paintAuto = p.patternId;
          if (ui.auto.clipId !== p.patternId) { ui.auto.clipId = p.patternId; ui.auto.hover = null; redraw('auto'); }
          redraw('playlist');
        } else if (p) { ui.paintAuto = ''; deps.pickPattern(p.patternId); }
        // Item 66: its pattern (or clip) and its length are what the next click on empty space puts down.
        if (p) { ui.playlist.brush = { patternId: p.patternId, lengthSteps: placeLength(p) }; redraw('playlist'); }
        return true;
      }
      case A.ACTION_PLACE_SELECT: placeSelect(a); return true;
      case A.ACTION_PLACE_BOX: pl.box = a.box || null; redraw('playlist'); return true;
      case A.ACTION_PLACE_MOVE: placeMove(a); return true;
      case A.ACTION_PLACE_RESIZE: placeResize(a); return true;
      case A.ACTION_PLACE_COPY: placeCopy(a); return true;
      case A.ACTION_PLACE_REMOVE: remove(a.ids || (a.id ? [a.id] : []), a.gesture); return true;
      case A.ACTION_PLACE_PAINT_RUN: placePaintRun(a); return true;
      case A.ACTION_PLACE_KNIFE: pl.knife = a.knife || null; redraw('playlist'); return true;
      case A.ACTION_PLACE_SLICE: placeSlice(a); return true;
      case A.ACTION_LANE_MOVE: laneMove(a); return true;
      case A.ACTION_PLACE_MUTE: {
        const ids = Array.isArray(a.ids) ? a.ids : [];
        const value = a.value === 'toggle' ? !ids.every((/** @type {string} */ id) => store.song.placements[id] && store.song.placements[id].muted === true) : a.value === true;
        muteBlocks(ids, value, a.gesture);
        return true;
      }
      case A.ACTION_PLACE_MUTE_PICKED: {
        if (!active()) return false;
        const list = pickedOrSay(a.value === false ? 'Unmute' : 'Mute');
        if (list.length) muteBlocks(list.map((p) => p.id), a.value !== false);
        return true;
      }
      case A.ACTION_LANE_PICK: {
        const lane = Math.round(Number(a.lane));
        if (lane >= 0 && lane < lanes) pl.lane = lane;
        ui.focus = 'playlist';
        return true;
      }
      case A.ACTION_LANE_MENU: {
        const lane = Math.round(Number(a.lane));
        if (!(lane >= 0 && lane < lanes)) return true;
        pl.lane = lane;
        ui.plMenu = ui.plMenu && ui.plMenu.kind === 'lane' && ui.plMenu.lane === lane ? null : { kind: 'lane', lane };
        ui.openChoice = '';
        ui.focus = 'playlist';
        redraw('playlist');
        return true;
      }
      case A.ACTION_LANE_RENAME: {
        // A double-click on a lane's name names that lane; F2 (no lane given) the lane under the
        // pointer on the timeline, else the one whose name was clicked last, while the playlist is
        // where the player works.
        let lane = a.lane === undefined ? NaN : Math.round(Number(a.lane));
        if (!Number.isFinite(lane)) {
          if (!active()) return false;
          lane = pl.hover && pl.hover.lane >= 0 ? pl.hover.lane : pl.lane;
        }
        if (!(lane >= 0 && lane < lanes)) return true;
        pl.lane = lane;
        ui.plMenu = { kind: 'lane', lane, naming: true };
        ui.openChoice = '';
        ui.focus = 'playlist';
        // The lane is brought into view, so its menu can sit under its name.
        if (lane < pl.scrollY || lane >= pl.scrollY + Math.max(1, playlistViewport.rows)) { pl.scrollY = lane; keepInRange(); }
        redraw('playlist');
        return true;
      }
      case A.ACTION_LANE_NAME: {
        const lane = Math.round(Number(a.lane));
        if (!(lane >= 0 && lane < lanes)) return true;
        const name = String(a.value === undefined ? '' : a.value).trim().slice(0, MAX_NAME_LENGTH);
        if (laneInfo(store.song, lane).name !== name) store.request({ op: 'laneSet', lane, key: 'name', value: name });
        return true;
      }
      case A.ACTION_LANE_COLOR: {
        const lane = Math.round(Number(a.lane));
        const color = clamp(Math.round(Number(a.color)), -1, TRACK_COLORS - 1);
        if (lane >= 0 && lane < lanes && laneInfo(store.song, lane).color !== color) store.request({ op: 'laneSet', lane, key: 'color', value: color });
        redraw('playlist');
        return true;
      }
      case A.ACTION_LANE_TOOL: laneTool(a); return true;
      case A.ACTION_ZOOM_AREA: if (a.view !== 'playlist') return false; zoomArea(a); return true;
      case A.ACTION_UNZOOM: if (a.view !== 'playlist') return false; unzoom(); return true;
      case A.ACTION_PLACE_SPLIT: {
        const p = store.song.placements[a.id];
        ui.focus = 'playlist';
        if (p) send(cut(p, Number(a.step)));
        return true;
      }
      case A.ACTION_PLACE_SPLIT_AT_START: if (!active()) return false; splitAtStart(); return true;
      case A.ACTION_LOOP_TO_PICKED: if (!active()) return false; loopToPicked(); return true;
      case A.ACTION_PLACE_OPEN: open(a.id); return true;
      case A.ACTION_PLACE_MENU:
        ui.plMenu = ui.plMenu && ui.plMenu.kind === 'block' ? null : (pl.picked.size ? { kind: 'block' } : null);
        if (!pl.picked.size) deps.say('Pick a block first (Ctrl+click it, or drag a box with the Select tool): the menu works on the picked blocks.', true);
        ui.openChoice = '';
        ui.focus = 'playlist';
        redraw('playlist');
        return true;
      case A.ACTION_PLACE_TOOL: tool(a); return true;
      case A.ACTION_PLACE_NAME: {
        const name = String(a.value === undefined ? '' : a.value).trim();
        send(picked().filter((p) => (p.name || '') !== name).map((p) => ({ op: 'placeSet', placementId: p.id, changes: { name } })));
        return true;
      }
      case A.ACTION_PLACE_COLOR: {
        const color = clamp(Math.round(Number(a.color)), -1, TRACK_COLORS - 1);
        if (!send(picked().filter((p) => p.color !== color).map((p) => ({ op: 'placeSet', placementId: p.id, changes: { color } })))) redraw('playlist');
        return true;
      }
      case A.ACTION_MARKER_ADD: markerAdd(a); return true;
      case A.ACTION_MARKER_MOVE:
        if (store.song.markers && store.song.markers[a.id]) store.request({ op: 'markerSet', markerId: a.id, changes: { step: clamp(Math.round(Number(a.step) || 0), 0, MAX_SONG_STEPS) } }, { gesture: a.gesture });
        ui.focus = 'playlist';
        return true;
      case A.ACTION_MARKER_REMOVE:
        if (store.song.markers && store.song.markers[a.id]) store.request({ op: 'markerRemove', markerId: a.id });
        if (ui.plMenu && ui.plMenu.kind === 'marker' && ui.plMenu.id === a.id) ui.plMenu = null;
        redraw('playlist');
        return true;
      case A.ACTION_MARKER_MENU:
        ui.plMenu = ui.plMenu && ui.plMenu.kind === 'marker' && ui.plMenu.id === a.id ? null : { kind: 'marker', id: a.id };
        ui.focus = 'playlist';
        redraw('playlist');
        return true;
      case A.ACTION_MARKER_NAME: {
        const m = store.song.markers ? store.song.markers[a.id] : null;
        const name = String(a.value === undefined ? '' : a.value).trim();
        if (m && m.name !== name) store.request({ op: 'markerSet', markerId: m.id, changes: { name } });
        return true;
      }
      case A.ACTION_SONG_SEEK: {
        // A click on a marker plays from the marker.
        const m = a.marker && store.song.markers ? store.song.markers[a.marker] : null;
        const step = m ? m.step : Number(a.step) || 0;
        sessionStore.request({ op: 'seek', step });
        // Playing the song: carry on from the new place.
        if (sessionStore.session.playing && sessionStore.session.mode === 'song') sessionStore.request({ op: 'play', mode: 'song', fromStep: step });
        if (ui.plMenu && ui.plMenu.kind === 'marker') ui.plMenu = null;
        ui.focus = 'playlist';
        redraw('playlist');
        return true;
      }
      case A.ACTION_LOOP_SET:
        // A drag on the ruler turns the loop on; Escape mid-drag puts back what was (on: false too).
        sessionStore.request({ op: 'loopSet', on: a.on !== false, startStep: a.startStep, endStep: a.endStep });
        ui.focus = 'playlist';
        redraw('playlist');
        return true;
      case A.ACTION_LANE_MUTE: {
        // Batch 4 (item 17 E): the light before a lane's name mutes or unmutes it, for the whole
        // room (laneSet is a song edit: shared, one undo step). Any click toggles; no solo.
        const lane = Number(a.lane);
        if (!Number.isInteger(lane)) return true;
        store.request({ op: 'laneSet', lane, key: 'muted', value: !laneInfo(store.song, lane).muted });
        ui.focus = 'playlist';
        redraw('playlist');
        return true;
      }
      case A.ACTION_LOOP_TOGGLE: {
        // Item 109: off = no loop region (the song plays through and goes back to bar 1 after its
        // last bar). On = a region over the whole song (bar 1 to the end of its last bar with
        // blocks; 4 bars in an empty song), shown on the ruler, to drag smaller.
        const l = sessionStore.session.loop;
        if (l.on) sessionStore.request({ op: 'loopSet', on: false, startStep: l.startStep, endStep: l.endStep });
        else {
          const end = Math.ceil(songEnd() / STEPS_PER_BAR) * STEPS_PER_BAR;
          sessionStore.request({ op: 'loopSet', on: true, startStep: 0, endStep: end > 0 ? end : 4 * STEPS_PER_BAR });
        }
        redraw('playlist');
        return true;
      }

      case A.ACTION_TAB_SELECT:
        if (a.group !== 'plTool') return false;
        pl.tool = PL_TOOLS.some((t) => t.id === a.id) ? a.id : 'draw';
        pl.hover = null;
        redraw('playlist');
        return true;
      // Item 95: the magnet opens and closes the snap menu; a pick in it sets the snap.
      case A.ACTION_PL_SNAP_MENU:
        ui.openChoice = ui.openChoice === 'pl|snap' ? '' : 'pl|snap';
        redraw('playlist');
        return true;
      case A.ACTION_PL_SNAP: {
        const id = String(a.id || '');
        const s = PL_SNAPS.find((q) => !q.sep && q.id === id);
        if (!s) return true;
        if (!PL_SNAP_CHOICES.includes(s)) {
          // Not a choice (since song format 20, item 96, every snap of the menu is one): the menu stays open.
          deps.say(s.label + ': this snap cannot be used.', true);
          return true;
        }
        pl.snap = id;
        ui.openChoice = '';
        redraw('playlist');
        return true;
      }
      case A.ACTION_PL_AUDITION: audition(Number(a.step)); return true;
      case A.ACTION_SURFACE_HOVER:
        if (a.surface !== 'playlist') return false;
        pl.hover = a.target || null;
        redraw('playlistHover');
        return true;
      case A.ACTION_PARAM_CHANGE:
        if (!a.target || a.target.scope !== 'pl' || a.target.param === 'clipStart') return false;
        if (a.via === 'list') ui.openChoice = '';
        plNumber(a.target.param, a.value, a.gesture);
        return true;
      case A.ACTION_CHOICE_OPEN: {
        if (!a.target || a.target.scope !== 'pl') return false;
        const key = a.target.scope + '|' + a.target.param;
        ui.openChoice = ui.openChoice === key ? '' : key;
        redraw('playlist');
        return true;
      }
      // The shared shortcuts, while the playlist is where the player is working.
      case A.ACTION_COPY:
        if (!active()) return false;
        if (copy()) deps.say('Copied ' + ui.playlist.clip.blocks.length + (ui.playlist.clip.blocks.length === 1 ? ' block' : ' blocks') + '. Ctrl+V pastes at the play start.');
        return true;
      case A.ACTION_PASTE: if (!active()) return false; paste(); return true;
      case A.ACTION_DUPLICATE: if (!active()) return false; duplicate(); return true;
      case A.ACTION_SELECT_ALL:
        if (!active()) return false;
        pl.picked = new Set(Object.keys(store.song.placements));
        redraw('playlist');
        return true;
      case A.ACTION_NUDGE_LEFT: if (!active()) return false; nudge(-plSnapRule(pl, ui).unit); return true;
      case A.ACTION_NUDGE_RIGHT: if (!active()) return false; nudge(plSnapRule(pl, ui).unit); return true;
      case A.ACTION_NUDGE_LEFT_FINE: if (!active()) return false; nudge(-1); return true;
      case A.ACTION_NUDGE_RIGHT_FINE: if (!active()) return false; nudge(1); return true;
      default: return false;
    }
  }

  /**
   * Item 95, the Playback tool: the song plays from a step while the button is held (a step below
   * 0: it was let go, the music stops and the play start goes back to where it was before).
   * @param {number} step
   * @returns {void}
   */
  function audition(step) {
    const pl = ui.playlist;
    const s = sessionStore.session;
    if (!(step >= 0)) {
      if (!pl.audition) return;
      const back = pl.audition.fromStep;
      pl.audition = null;
      sessionStore.request({ op: 'stop' });
      sessionStore.request({ op: 'seek', step: back });
      redraw('top');
      redraw('playlist');
      return;
    }
    if (!pl.audition) pl.audition = { fromStep: s.fromStep };
    sessionStore.request({ op: 'play', mode: 'song', fromStep: Math.max(0, Math.floor(step)) });
    ui.focus = 'playlist';
    redraw('top');
    redraw('playlist');
  }

  /**
   * Delete: the picked blocks, when the playlist is where the player is working.
   * @returns {boolean} true when something was removed here
   */
  function deleteSelection() {
    if (!active() || !picked().length) return false;
    remove([...ui.playlist.picked]);
    return true;
  }

  /**
   * After every song change: forget picked blocks that are gone, and close a menu whose blocks or
   * marker are gone.
   * @returns {void}
   */
  function afterEdit() {
    const pl = ui.playlist;
    for (const id of [...pl.picked]) if (!store.song.placements[id]) pl.picked.delete(id);
    pl.fresh = pl.fresh.filter((id) => store.song.placements[id]);
    const m = ui.plMenu;
    if (m && ((m.kind === 'block' && !pl.picked.size) || (m.kind === 'marker' && !(store.song.markers && store.song.markers[m.id])))) { ui.plMenu = null; redraw('playlist'); }
    keepInRange();
  }

  return { handle, deleteSelection, afterEdit, active, follow };
}
