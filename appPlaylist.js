// The part of app.js for the Playlist (the song timeline): what its actions mean. Blocks painted,
// picked, moved, stretched and trimmed from either edge, split, copied, pasted, duplicated,
// renamed, recoloured, pointed at another pattern or given a copy of their own; markers; the play
// start and the loop on the ruler; scroll and zoom. Split out of appPatterns.js only to keep each
// file readable; appPatterns.js hands the actions it does not know here.
//
// A block is a placement of a pattern on its track's row (ARCHITECTURE.md, "Playlist features").
// The song changes only through edits that exist (placeAdd, placeRemove, placeSet, patternAdd,
// markerAdd, markerRemove, markerSet); the play start and the loop go through the session store.
// One drag is one gesture and one tool use is one batch, so each is one undo step.
//
// Two blocks of one track never overlap: the edits do not check that, so everything here does.
// A move that would land on another block stops at the nearest free place; an edge stops at its
// neighbour; a paste or a duplicate leaves out the blocks that have no room and says so.

import { STEPS_PER_BAR, MAX_SLOTS, MAX_SONG_STEPS, TRACK_COLORS, placementOffset, copyPlain } from './song/song.js';
import { patternAt, slotsUsed, blockPatternChoices } from './view/patterns.js';
import { playlistViewport } from './view/playlistPane.js';
import { PL_SNAPS, PL_TOOLS, PL_ZOOM } from './uiState.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Edit} Edit */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./song/song.js').Placement} Placement */
/** @typedef {import('./uiState.js').UiState} UiState */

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
 * @property {(trackId: string, slot: number) => void} openRoll   opens the piano roll on a track's pattern number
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
  const { store, sessionStore, ui, redraw, send } = deps;
  /** Fractions of a row the wheel has scrolled, kept until they make a whole row. */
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
    if (!list.length) deps.say(what + ': pick a block first (click it, or drag a box with the Select tool).', true);
    return list;
  }

  /**
   * The stretches of a track that blocks take up, leaving some blocks out.
   * @param {string} trackId
   * @param {Set<string>} except
   * @returns {{a: number, b: number}[]}
   */
  function taken(trackId, except) {
    const out = [];
    for (const p of Object.values(store.song.placements)) {
      if (p.trackId === trackId && !except.has(p.id)) out.push({ a: p.startStep, b: p.startStep + p.lengthSteps });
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
    pl.scrollY = clamp(Math.round(pl.scrollY), 0, Math.max(0, store.song.trackOrder.length - 1));
  }

  /**
   * Scrolls or zooms the playlist.
   * @param {any} a  viewChange { view: 'playlist', dx, dy, zoom, anchor, zoomY? }
   * @returns {void}
   */
  function viewChange(a) {
    const pl = ui.playlist;
    if (a.zoom && a.zoom !== 1) {
      const z = clamp(pl.zoomX * a.zoom, PL_ZOOM.zoomX.min, PL_ZOOM.zoomX.max);
      // The step under the pointer stays under the pointer.
      pl.scrollX = Math.max(0, a.anchor - (a.anchor - pl.scrollX) * (pl.zoomX / z));
      pl.zoomX = z;
    }
    if (a.zoomY && a.zoomY !== 1) pl.rowH = clamp(pl.rowH * a.zoomY, PL_ZOOM.rowH.min, PL_ZOOM.rowH.max);
    pl.scrollX += a.dx || 0;
    rowRest += a.dy || 0;
    const whole = Math.trunc(rowRest);
    rowRest -= whole;
    pl.scrollY += whole;
    keepInRange();
    redraw('playlist');
  }

  /** @returns {number} the song step the last block ends on (0 for an empty playlist) */
  function songEnd() {
    let end = 0;
    for (const p of Object.values(store.song.placements)) end = Math.max(end, p.startStep + p.lengthSteps);
    return end;
  }

  /** Zooms and scrolls so the whole song shows, from its first bar. @returns {void} */
  function fit() {
    const width = Math.max(120, playlistViewport.w - playlistViewport.namesW);
    const steps = Math.max(FIT_MIN_BARS * STEPS_PER_BAR, songEnd());
    ui.playlist.zoomX = width / (steps * (1 + FIT_AIR));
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
    if (param === 'snap') pl.snap = PL_SNAPS[clamp(Math.round(value), 0, PL_SNAPS.length - 1)].id;
    else if (param === 'zoomX') {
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
   * Paints the current pattern number on a track (or on every track that has it) at a step. A
   * block that would run into the next one is cut short to fit; a start inside a block paints nothing.
   * @param {any} a  placePaint { trackId, step, gesture? }
   * @returns {void}
   */
  function placePaint(a) {
    const ids = ui.playlist.paintAll ? store.song.trackOrder : [a.trackId];
    const step = clamp(Math.round(a.step), 0, MAX_SONG_STEPS - 1);
    /** @type {Edit[]} */
    const edits = [];
    /** @type {string[]} */
    const made = [];
    let none = 0;
    for (const id of ids) {
      const p = patternAt(store.song, id, ui.pattern);
      if (!p) { none++; continue; }
      let length = p.lengthSteps;
      let blocked = false;
      for (const t of taken(id, new Set())) {
        if (step >= t.a && step < t.b) blocked = true;
        else if (t.a > step) length = Math.min(length, t.a - step);
      }
      if (blocked) continue;
      const pid = store.newId();
      made.push(pid);
      edits.push({ op: 'placeAdd', placement: { id: pid, patternId: p.id, trackId: id, startStep: step, lengthSteps: length } });
    }
    ui.focus = 'playlist';
    ui.playlist.fresh = [];
    if (!edits.length) {
      // Nothing to paint with: say why, once per click (a painted-over block needs no words).
      if (none === ids.length) {
        const t = store.song.tracks[a.trackId];
        deps.say(ui.playlist.paintAll
          ? 'Pattern ' + (ui.pattern + 1) + ' has no notes on any track yet. Write some in the sequencer or the piano roll first.'
          : (t ? t.name : 'This track') + ' has nothing at Pattern ' + (ui.pattern + 1) + ' yet. Write some notes there first, or pick another pattern number at the left.', true);
      }
      redraw('playlist');
      return;
    }
    if (send(edits, a.gesture)) ui.playlist.fresh = made;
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
    // Picking a block picks its track too, so the sequencer and the piano roll follow.
    if (ids.length === 1 && !a.toggle && !a.add) {
      const p = store.song.placements[ids[0]];
      if (p && ui.selectedTrack !== p.trackId) deps.select(p.trackId);
    }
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
   * How far a group of blocks may move: the asked distance when every block lands on free room,
   * else the nearest distance on the way back to where they were that does.
   * @param {Origin[]} origin
   * @param {number} want
   * @returns {number}
   */
  function freeMove(origin, want) {
    const moving = new Set(origin.map((o) => o.id));
    /** @type {Map<string, {a: number, b: number}[]>} */
    const others = new Map();
    for (const o of origin) {
      const p = store.song.placements[o.id];
      if (!others.has(p.trackId)) others.set(p.trackId, taken(p.trackId, moving));
    }
    let lo = -Infinity;
    for (const o of origin) lo = Math.max(lo, -o.startStep);
    let d = Math.max(lo, Math.round(want));
    const dir = d > 0 ? -1 : 1;
    for (; d !== 0; d += dir) {
      let ok = true;
      for (const o of origin) {
        const list = /** @type {{a: number, b: number}[]} */ (others.get(store.song.placements[o.id].trackId));
        if (o.startStep + d + o.lengthSteps > MAX_SONG_STEPS || !free(list, o.startStep + d, o.startStep + d + o.lengthSteps)) { ok = false; break; }
      }
      if (ok) break;
    }
    return d;
  }

  /**
   * @param {any} a  placeMove { origin, dStep, phase, gesture }
   * @returns {void}
   */
  function placeMove(a) {
    const origin = alive(a.origin);
    if (!origin.length) return;
    const d = freeMove(origin, Number(a.dStep) || 0);
    /** @type {Edit[]} */
    const edits = [];
    for (const o of origin) {
      if (store.song.placements[o.id].startStep !== o.startStep + d) edits.push({ op: 'placeSet', placementId: o.id, changes: { startStep: o.startStep + d } });
    }
    ui.focus = 'playlist';
    send(edits, a.gesture);
  }

  /**
   * Stretches or shortens blocks from one edge. Each block goes as far as it can: down to one
   * step, and up to its neighbour. The start edge trims the block from the left: the pattern
   * keeps its place in time, so the block gets a start offset into it.
   * @param {any} a  placeResize { origin, edge, dStep, phase, gesture }
   * @returns {void}
   */
  function placeResize(a) {
    const origin = alive(a.origin);
    if (!origin.length) return;
    const want = Math.round(Number(a.dStep) || 0);
    const unit = Math.max(1, Math.round(Number(a.unit) || 1));
    /** @type {Edit[]} */
    const edits = [];
    for (const o of origin) {
      const p = store.song.placements[o.id];
      const pat = store.song.patterns[p.patternId];
      // An edge dragged up to (or past) the block's other edge stops one grid step short of it,
      // so the block never shrinks to a sliver that is off the grid.
      let d = want;
      if (a.edge === 'start') while (d > 0 && o.lengthSteps - d < 1) d -= unit;
      else while (d < 0 && o.lengthSteps + d < 1) d += unit;
      const others = taken(p.trackId, new Set([o.id]));
      const end = o.startStep + o.lengthSteps;
      /** @type {Object<string, number>} */
      const changes = {};
      if (a.edge === 'start') {
        // Not past the block before it, not before the song's first step, not past its own end.
        let lo = 0;
        for (const t of others) if (t.b <= o.startStep && t.b > lo) lo = t.b;
        const start = clamp(o.startStep + d, lo, end - 1);
        const offset = pat ? (((o.offsetSteps + start - o.startStep) % pat.lengthSteps) + pat.lengthSteps) % pat.lengthSteps : 0;
        if (p.startStep !== start) changes.startStep = start;
        if (p.lengthSteps !== end - start) changes.lengthSteps = end - start;
        if (placementOffset(p) !== offset) changes.offsetSteps = offset;
      } else {
        // Not into the block after it.
        let hi = MAX_SONG_STEPS;
        for (const t of others) if (t.a >= end && t.a < hi) hi = t.a;
        const length = clamp(o.lengthSteps + d, 1, hi - o.startStep);
        if (p.lengthSteps !== length) changes.lengthSteps = length;
      }
      if (Object.keys(changes).length) edits.push({ op: 'placeSet', placementId: o.id, changes });
    }
    ui.focus = 'playlist';
    send(edits, a.gesture);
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
    if (!send(list.map((id) => ({ op: 'placeRemove', placementId: id })), gesture)) redraw('playlist');
  }

  // ---------------------------------------------------------------- tools

  /**
   * The edits that cut one block in two at a song step (none when the step is not inside it).
   * @param {Placement} p
   * @param {number} step
   * @returns {Edit[]}
   */
  function cut(p, step) {
    const c = Math.round(step) - p.startStep;
    if (!(c > 0 && c < p.lengthSteps)) return [];
    const pat = store.song.patterns[p.patternId];
    const len = pat ? pat.lengthSteps : 1;
    return [
      { op: 'placeSet', placementId: p.id, changes: { lengthSteps: c } },
      {
        op: 'placeAdd',
        placement: {
          id: store.newId(), patternId: p.patternId, trackId: p.trackId, startStep: p.startStep + c, lengthSteps: p.lengthSteps - c,
          offsetSteps: (placementOffset(p) + c) % len, name: p.name || '', color: typeof p.color === 'number' ? p.color : -1,
        },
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
    const first = Math.min(...list.map((p) => p.startStep));
    const end = Math.max(...list.map((p) => p.startStep + p.lengthSteps));
    ui.playlist.clip = {
      blocks: list.map((p) => ({
        trackId: p.trackId, patternId: p.patternId, at: p.startStep - first, lengthSteps: p.lengthSteps,
        offsetSteps: placementOffset(p), name: p.name || '', color: typeof p.color === 'number' ? p.color : -1,
      })),
      span: end - first,
    };
    ui.playlist.pasteAt = null;
    return true;
  }

  /**
   * Puts copied blocks in at a step, each on its own track. Blocks without room (or whose track
   * or pattern is gone) are left out. The new blocks are the picked ones afterwards.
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
    /** @type {Map<string, {a: number, b: number}[]>} */
    const rooms = new Map();
    let left = 0;
    for (const b of clip.blocks) {
      const pat = store.song.patterns[b.patternId];
      if (!store.song.tracks[b.trackId] || !pat || pat.trackId !== b.trackId) { left++; continue; }
      if (!rooms.has(b.trackId)) rooms.set(b.trackId, taken(b.trackId, new Set()));
      const room = /** @type {{a: number, b: number}[]} */ (rooms.get(b.trackId));
      const start = at + b.at;
      if (start + b.lengthSteps > MAX_SONG_STEPS || !free(room, start, start + b.lengthSteps)) { left++; continue; }
      room.push({ a: start, b: start + b.lengthSteps });
      const id = store.newId();
      made.push(id);
      edits.push({ op: 'placeAdd', placement: { id, patternId: b.patternId, trackId: b.trackId, startStep: start, lengthSteps: b.lengthSteps, offsetSteps: b.offsetSteps, name: b.name, color: b.color } });
    }
    ui.focus = 'playlist';
    if (left) deps.say(what + ': ' + left + (left === 1 ? ' block was' : ' blocks were') + ' left out (no room there, or the track is gone).', !edits.length);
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
    ui.playlist.pasteAt = { at: at + Math.max(1, clip.span), from };
    redraw('playlist');
  }

  /**
   * Copies the picked blocks to right after themselves (the next grid line after their end).
   * @returns {void}
   */
  function duplicate() {
    const list = pickedOrSay('Duplicate');
    if (!list.length) return;
    const first = Math.min(...list.map((p) => p.startStep));
    const end = Math.max(...list.map((p) => p.startStep + p.lengthSteps));
    const u = Math.max(1, ui.playlist.snap);
    const span = Math.max(u, Math.ceil((end - first) / u) * u);
    const keep = ui.playlist.clip;
    const keepAt = ui.playlist.pasteAt;
    copy();
    putIn(/** @type {import('./uiState.js').PlaylistClip} */ (ui.playlist.clip), first + span, 'Duplicate');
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
    const origin = picked().map((p) => ({ id: p.id, startStep: p.startStep, lengthSteps: p.lengthSteps, offsetSteps: placementOffset(p) }));
    if (origin.length) placeMove({ origin, dStep: dSteps, phase: 'end', gesture: undefined });
  }

  /** Puts the loop round the picked blocks and switches it on. @returns {void} */
  function loopToPicked() {
    const list = pickedOrSay('Loop');
    if (!list.length) return;
    const a = Math.min(...list.map((p) => p.startStep));
    const b = Math.max(...list.map((p) => p.startStep + p.lengthSteps));
    sessionStore.request({ op: 'loopSet', on: true, startStep: a, endStep: b });
    ui.focus = 'playlist';
    redraw('playlist');
  }

  /**
   * Gives the picked blocks patterns of their own: a copy of each pattern at a new pattern
   * number. Blocks of one pattern number (on any track) stay together at the new number.
   * @returns {void}
   */
  function unique() {
    const list = pickedOrSay('Own copy');
    if (!list.length) return;
    const song = store.song;
    let next = slotsUsed(song);
    /** @type {Map<string, number>} what the copies are grouped by -> the new pattern number */
    const numbers = new Map();
    /** @type {Map<string, string>} old pattern id -> new pattern id */
    const copies = new Map();
    /** @type {Edit[]} */
    const edits = [];
    for (const p of list) {
      const pat = song.patterns[p.patternId];
      const t = song.tracks[p.trackId];
      if (!pat || !t) continue;
      if (!copies.has(pat.id)) {
        const slot = t.slots.indexOf(pat.id);
        const group = slot >= 0 ? 'n' + slot : 'p' + pat.id;
        if (!numbers.has(group)) numbers.set(group, next++);
        const n = /** @type {number} */ (numbers.get(group));
        if (n >= MAX_SLOTS) { deps.say('Own copy: every pattern number is in use.', true); return; }
        const id = store.newId();
        const copy = copyPlain(pat);
        copy.id = id;
        copy.name = 'Pattern ' + (n + 1);
        copy.notes = {};
        for (const note of Object.values(pat.notes)) { const nid = store.newId(); copy.notes[nid] = Object.assign({}, note, { id: nid }); }
        copies.set(pat.id, id);
        edits.push({ op: 'patternAdd', pattern: copy, slot: n });
      }
      edits.push({ op: 'placeSet', placementId: p.id, changes: { patternId: copies.get(pat.id) } });
    }
    ui.focus = 'playlist';
    if (!send(edits)) return;
    const made = [...numbers.values()].map((n) => 'Pattern ' + (n + 1));
    deps.say((list.length === 1 ? 'The block now plays a copy of its own: ' : 'The blocks now play copies of their own: ') + made.join(', ') + '. Changing it leaves the other blocks alone.');
  }

  /**
   * Points the picked blocks at another pattern of their track.
   * @param {number} index   a place in patternChoices().ids
   * @param {string} [gesture]
   * @returns {void}
   */
  function setPattern(index, gesture) {
    const c = blockPatternChoices(store.song, ui.playlist.picked);
    if (!c || !c.ids.length) return;
    const pid = c.ids[clamp(index, 0, c.ids.length - 1)];
    ui.focus = 'playlist';
    if (!send(picked().filter((p) => p.patternId !== pid).map((p) => ({ op: 'placeSet', placementId: p.id, changes: { patternId: pid } })), gesture)) redraw('playlist');
  }

  /**
   * Opens a block's pattern in the piano roll.
   * @param {string} id
   * @returns {void}
   */
  function open(id) {
    const p = store.song.placements[id];
    const t = p ? store.song.tracks[p.trackId] : null;
    if (!p || !t) return;
    const slot = t.slots.indexOf(p.patternId);
    if (slot < 0) { deps.say('This block’s pattern has no pattern number, so the piano roll cannot show it.', true); return; }
    deps.openRoll(t.id, slot);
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
      case A.ACTION_PLACE_SELECT: placeSelect(a); return true;
      case A.ACTION_PLACE_BOX: pl.box = a.box || null; redraw('playlist'); return true;
      case A.ACTION_PLACE_MOVE: placeMove(a); return true;
      case A.ACTION_PLACE_RESIZE: placeResize(a); return true;
      case A.ACTION_PLACE_REMOVE: remove(a.ids || (a.id ? [a.id] : []), a.gesture); return true;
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
        if (!pl.picked.size) deps.say('Pick a block first (click it, or drag a box with the Select tool): the menu works on the picked blocks.', true);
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
        sessionStore.request({ op: 'loopSet', on: true, startStep: a.startStep, endStep: a.endStep });
        ui.focus = 'playlist';
        redraw('playlist');
        return true;
      case A.ACTION_LOOP_TOGGLE: {
        const l = sessionStore.session.loop;
        sessionStore.request({ op: 'loopSet', on: !l.on, startStep: l.startStep, endStep: l.endStep });
        redraw('playlist');
        return true;
      }
      case A.ACTION_PAINT_ALL_TOGGLE: pl.paintAll = !pl.paintAll; redraw('playlist'); return true;
      case A.ACTION_TAB_SELECT:
        if (a.group !== 'plTool') return false;
        pl.tool = PL_TOOLS.some((t) => t.id === a.id) ? a.id : 'draw';
        pl.hover = null;
        redraw('playlist');
        return true;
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
        redraw('clips');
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
      case A.ACTION_NUDGE_LEFT: if (!active()) return false; nudge(-Math.max(1, pl.snap)); return true;
      case A.ACTION_NUDGE_RIGHT: if (!active()) return false; nudge(Math.max(1, pl.snap)); return true;
      case A.ACTION_NUDGE_LEFT_FINE: if (!active()) return false; nudge(-1); return true;
      case A.ACTION_NUDGE_RIGHT_FINE: if (!active()) return false; nudge(1); return true;
      default: return false;
    }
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

  return { handle, deleteSelection, afterEdit, active };
}
