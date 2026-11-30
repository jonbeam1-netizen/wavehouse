// The part of app.js for the sequencer's pad rows: the row menu, the row tools (fill, clear, shift,
// copy and paste, even spread, humanize) and the lane under the grid. Split out of appPatterns.js
// only to keep each file readable; appPatterns.js hands the actions it does not know here.
//
// Every tool works on the steps you can see (the pattern number's length) and changes the song with
// edits that already exist: noteAdd, noteRemove, noteSet, and patternAdd when the track has no
// pattern at this number yet. One use of a tool is one change (a batch), so it is one undo step;
// one drag in the lane is one gesture, so it is one undo step too.

import { TICKS_PER_STEP, DRUM_BASE_PITCH } from './song/song.js';
import { patternAt, lengthAt, pickedRow } from './view/patterns.js';
import { evenSpread } from './input/paramMath.js';
import { EUCLID_SPANS, HUMANIZE_AMOUNTS } from './uiState.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/song.js').Pattern} Pattern */
/** @typedef {import('./song/song.js').Note} Note */
/** @typedef {import('./song/song.js').Edit} Edit */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./uiState.js').UiState} UiState */

/** Velocity of a hit a row tool puts in. */
const NEW_VEL = 0.8;
/** The lowest value the lane or Humanize gives a hit, so a hit never turns silent by accident. */
const MIN_VEL = 0.02;

/**
 * @typedef {Object} SeqDeps
 * @property {Defs} defs
 * @property {import('./song/store.js').Store} store
 * @property {UiState} ui
 * @property {(kind: string, arg?: string) => void} redraw
 * @property {(trackId: string) => void} select
 * @property {(text: string, error?: boolean) => void} say
 * @property {(edits: Edit[], gesture?: string) => boolean} send
 * @property {(trackId: string, edits: Edit[]) => {id: string, isNew: boolean, lengthSteps: number}} patternFor
 * @property {(patternId: string, lengthSteps: number, endTick: number, edits: Edit[]) => void} growTo
 * @property {(trackId: string, patternId: string) => void} launchIfPlaying
 */

/**
 * @param {SeqDeps} deps
 */
export function createSeqActions(deps) {
  const { defs, store, ui, redraw } = deps;

  /** @returns {boolean} the sequencer shows and the player is working in it (keys act on its picked row) */
  function active() {
    return ui.focus === 'seq' && ui.panes.includes('sequencer');
  }

  /** @returns {number} how many steps the current pattern number shows */
  function shownSteps() {
    return lengthAt(store.song, ui.pattern, ui.patternLen);
  }

  /**
   * The pad row an action is about: the one it names, or the picked row.
   * @param {any} a   { track?, pad? }
   * @returns {{t: Track, pad: number}|null}
   */
  function rowOf(a) {
    let trackId = a.track;
    let pad = Number(a.pad);
    if (!trackId) {
      const picked = pickedRow(store.song, ui);
      if (!picked) return null;
      trackId = picked.trackId;
      pad = picked.pad;
    }
    const t = store.song.tracks[trackId];
    if (!t || t.kind !== 'drums' || !(pad >= 0) || pad >= defs.drums.pads.length) return null;
    return { t, pad };
  }

  /**
   * The hits of a pad row that can be seen: on this pad, before the end of the shown steps.
   * @param {Pattern|null} p
   * @param {number} pad
   * @param {number} steps
   * @returns {Note[]}
   */
  function rowNotes(p, pad, steps) {
    if (!p) return [];
    const pitch = DRUM_BASE_PITCH + pad;
    return Object.values(p.notes).filter((n) => n.pitch === pitch && Math.floor(n.start / TICKS_PER_STEP) < steps);
  }

  /**
   * @param {string} trackId
   * @param {number} pad
   * @returns {string} the pad's name, for a note to the player
   */
  function padName(trackId, pad) {
    const p = defs.drums.pads[pad];
    return p ? p.name : 'Pad ' + (pad + 1);
  }

  /**
   * Makes a pad row the picked one (the lane and the shortcuts follow it).
   * @param {Track} t
   * @param {number} pad
   * @returns {void}
   */
  function pick(t, pad) {
    ui.focus = 'seq';
    const changed = (ui.pad[t.id] || 0) !== pad || ui.selectedTrack !== t.id;
    ui.pad[t.id] = pad;
    if (ui.selectedTrack !== t.id) deps.select(t.id);
    if (changed) { redraw('seq'); redraw('inst'); }
  }

  /**
   * Edits that make a row hold exactly the wanted hits: hits on other steps go, missing ones are
   * added, and a hit that stays keeps its velocity.
   * @param {Track} t
   * @param {number} pad
   * @param {(step: number) => boolean} wanted
   * @param {boolean} keepOthers   leave hits on steps that are not wanted (Fill only adds)
   * @returns {{edits: Edit[], pat: {id: string, isNew: boolean, lengthSteps: number}|null, added: number, removed: number}}
   */
  function shapeRow(t, pad, wanted, keepOthers) {
    const steps = shownSteps();
    const p = patternAt(store.song, t.id, ui.pattern);
    /** @type {Edit[]} */
    const edits = [];
    const has = new Set();
    let removed = 0;
    for (const n of rowNotes(p, pad, steps)) {
      const s = Math.floor(n.start / TICKS_PER_STEP);
      if (wanted(s) || keepOthers) has.add(s);
      else if (p) { edits.push({ op: 'noteRemove', patternId: p.id, noteId: n.id }); removed++; }
    }
    /** @type {number[]} */
    const add = [];
    for (let s = 0; s < steps; s++) if (wanted(s) && !has.has(s)) add.push(s);
    if (!add.length) return { edits, pat: null, added: 0, removed };
    /** @type {Edit[]} */
    const first = [];
    const pat = deps.patternFor(t.id, first);
    edits.unshift(...first);
    const pitch = DRUM_BASE_PITCH + pad;
    for (const s of add) edits.push({ op: 'noteAdd', patternId: pat.id, note: { id: store.newId(), start: s * TICKS_PER_STEP, length: TICKS_PER_STEP, pitch, vel: NEW_VEL } });
    // A hit past this pattern's own end makes it longer (whole bars), so the hit sounds.
    deps.growTo(pat.id, pat.lengthSteps, (add[add.length - 1] + 1) * TICKS_PER_STEP, edits);
    return { edits, pat, added: add.length, removed };
  }

  /**
   * Sends a row change made by shapeRow.
   * @param {Track} t
   * @param {ReturnType<typeof shapeRow>} made
   * @returns {void}
   */
  function sendRow(t, made) {
    if (deps.send(made.edits) && made.pat && made.pat.isNew) deps.launchIfPlaying(t.id, made.pat.id);
  }

  /**
   * Moves every hit of a row one step left or right; a hit pushed off one end comes back in at
   * the other.
   * @param {Track} t
   * @param {number} pad
   * @param {number} dir   -1 or 1
   * @returns {void}
   */
  function shift(t, pad, dir) {
    const steps = shownSteps();
    const p = patternAt(store.song, t.id, ui.pattern);
    const notes = rowNotes(p, pad, steps);
    if (!p || !notes.length) return;
    const span = steps * TICKS_PER_STEP;
    let end = 0;
    /** @type {Edit[]} */
    const edits = notes.map((n) => {
      const start = (((n.start + dir * TICKS_PER_STEP) % span) + span) % span;
      end = Math.max(end, start + TICKS_PER_STEP);
      return { op: 'noteSet', patternId: p.id, noteId: n.id, changes: { start } };
    });
    deps.growTo(p.id, p.lengthSteps, end, edits);
    deps.send(edits);
  }

  /**
   * Copies a row's hits.
   * @param {Track} t
   * @param {number} pad
   * @returns {void}
   */
  function copyRow(t, pad) {
    const steps = shownSteps();
    const notes = rowNotes(patternAt(store.song, t.id, ui.pattern), pad, steps);
    ui.seqClip = { hits: notes.map((n) => ({ start: n.start, length: n.length, vel: n.vel })), steps };
    deps.say('Copied ' + padName(t.id, pad) + ': ' + notes.length + (notes.length === 1 ? ' hit' : ' hits') + '. Paste it on any pad row, in any pattern number.');
  }

  /**
   * Pastes the copied row over a row: what was on the row goes, the copied hits come in (the ones
   * that fit before the end of this pattern number).
   * @param {Track} t
   * @param {number} pad
   * @returns {void}
   */
  function pasteRow(t, pad) {
    const clip = ui.seqClip;
    if (!clip) { deps.say('Nothing copied yet. Copy a row first.', true); return; }
    const steps = shownSteps();
    const p = patternAt(store.song, t.id, ui.pattern);
    /** @type {Edit[]} */
    const edits = [];
    const fits = clip.hits.filter((h) => Math.floor(h.start / TICKS_PER_STEP) < steps);
    /** @type {{id: string, isNew: boolean, lengthSteps: number}|null} */
    let pat = null;
    if (fits.length) pat = deps.patternFor(t.id, edits);
    if (p) for (const n of rowNotes(p, pad, steps)) edits.push({ op: 'noteRemove', patternId: p.id, noteId: n.id });
    const pitch = DRUM_BASE_PITCH + pad;
    let end = 0;
    if (pat) {
      for (const h of fits) {
        end = Math.max(end, h.start + h.length);
        edits.push({ op: 'noteAdd', patternId: pat.id, note: { id: store.newId(), start: h.start, length: h.length, pitch, vel: h.vel } });
      }
      deps.growTo(pat.id, pat.lengthSteps, Math.min(end, steps * TICKS_PER_STEP), edits);
    }
    if (deps.send(edits) && pat && pat.isNew) deps.launchIfPlaying(t.id, pat.id);
  }

  /**
   * Small random changes to the velocities of a row, around what they are now.
   * (Chance is fine here: it runs once, and what it gave is stored as normal edits.)
   * @param {Track} t
   * @param {number} pad
   * @returns {void}
   */
  function humanize(t, pad) {
    const p = patternAt(store.song, t.id, ui.pattern);
    const notes = rowNotes(p, pad, shownSteps());
    if (!p || !notes.length) return;
    const amount = HUMANIZE_AMOUNTS[ui.seqHumanize] || HUMANIZE_AMOUNTS[0];
    /** @type {Edit[]} */
    const edits = [];
    for (const n of notes) {
      const vel = Math.round(Math.min(1, Math.max(MIN_VEL, n.vel + (Math.random() * 2 - 1) * amount)) * 1000) / 1000;
      if (vel !== n.vel) edits.push({ op: 'noteSet', patternId: p.id, noteId: n.id, changes: { vel } });
    }
    deps.send(edits);
  }

  /**
   * One use of a row tool.
   * @param {any} a   seqRowTool { tool, track?, pad?, n? }
   * @returns {void}
   */
  function rowTool(a) {
    const row = rowOf(a);
    if (!row) return;
    const { t, pad } = row;
    pick(t, pad);
    let close = true;
    switch (a.tool) {
      case 'fill': {
        const n = Math.max(1, Math.round(Number(a.n)) || 4);
        sendRow(t, shapeRow(t, pad, (s) => s % n === 0, true));
        break;
      }
      case 'clear': sendRow(t, shapeRow(t, pad, () => false, false)); break;
      case 'euclid': {
        const span = EUCLID_SPANS[ui.seqEuclid.span] || 16;
        const spread = evenSpread(ui.seqEuclid.hits, span, ui.seqEuclid.rotate);
        sendRow(t, shapeRow(t, pad, (s) => spread[s % span], false));
        break;
      }
      case 'shiftLeft': shift(t, pad, -1); close = false; break;
      case 'shiftRight': shift(t, pad, 1); close = false; break;
      case 'copy': copyRow(t, pad); break;
      case 'paste': pasteRow(t, pad); break;
      case 'humanize': humanize(t, pad); close = false; break;
      default: return;
    }
    if (close && ui.seqMenu) ui.seqMenu = null;
    redraw('seq');
  }

  /**
   * The lane under the grid: per-step values drawn for a pad row.
   * @param {any} a   seqLaneSet { lane, trackId, pad, values: [{step, value}], phase, gesture }
   * @returns {void}
   */
  function laneSet(a) {
    const t = store.song.tracks[a.trackId];
    if (!t || t.kind !== 'drums' || a.lane !== 'vel') return;
    ui.focus = 'seq';
    const p = patternAt(store.song, t.id, ui.pattern);
    if (!p || !Array.isArray(a.values)) return;
    const pitch = DRUM_BASE_PITCH + a.pad;
    /** @type {Map<number, number>} */
    const want = new Map(a.values.map((/** @type {any} */ v) => [v.step, v.value]));
    /** @type {Edit[]} */
    const edits = [];
    for (const n of Object.values(p.notes)) {
      if (n.pitch !== pitch) continue;
      const value = want.get(Math.floor(n.start / TICKS_PER_STEP));
      if (value === undefined) continue;
      const vel = Math.round(Math.min(1, Math.max(MIN_VEL, value)) * 1000) / 1000;
      if (vel !== n.vel) edits.push({ op: 'noteSet', patternId: p.id, noteId: n.id, changes: { vel } });
    }
    deps.send(edits, a.gesture);
  }

  /**
   * A number of the row menu was changed (they are this player's own, not part of the song).
   * @param {string} param
   * @param {number} value
   * @returns {void}
   */
  function menuNumber(param, value) {
    const e = ui.seqEuclid;
    const v = Math.round(value);
    if (param === 'euclidSpan') e.span = Math.max(0, Math.min(EUCLID_SPANS.length - 1, v));
    const span = EUCLID_SPANS[e.span] || 16;
    if (param === 'euclidHits') e.hits = v;
    if (param === 'euclidRotate') e.rotate = ((v % span) + span) % span;
    e.hits = Math.max(0, Math.min(span, e.hits));
    e.rotate = Math.max(0, Math.min(span - 1, e.rotate));
    if (param === 'humanize') ui.seqHumanize = Math.max(0, Math.min(HUMANIZE_AMOUNTS.length - 1, v));
    redraw('seq');
  }

  /**
   * Handles the actions of this part. Returns false for the ones it does not know.
   * @param {string} type
   * @param {any} a
   * @returns {boolean}
   */
  function handle(type, a) {
    switch (type) {
      case A.ACTION_SEQ_MENU: {
        const row = rowOf(a);
        if (!row) return true;
        const same = ui.seqMenu && ui.seqMenu.trackId === row.t.id && ui.seqMenu.pad === row.pad;
        ui.seqMenu = same ? null : { trackId: row.t.id, pad: row.pad, page: 'main' };
        pick(row.t, row.pad);
        redraw('seq');
        return true;
      }
      case A.ACTION_SEQ_MENU_PAGE:
        if (ui.seqMenu) { ui.seqMenu.page = a.page === 'euclid' ? 'euclid' : 'main'; redraw('seq'); }
        return true;
      case A.ACTION_SEQ_ROW_TOOL: rowTool(a); return true;
      case A.ACTION_SEQ_SHIFT_LEFT: if (active()) rowTool({ tool: 'shiftLeft' }); return true;
      case A.ACTION_SEQ_SHIFT_RIGHT: if (active()) rowTool({ tool: 'shiftRight' }); return true;
      case A.ACTION_SEQ_LANE_SET: laneSet(a); return true;
      case A.ACTION_SEQ_LANE_TOGGLE: ui.seqLaneOpen = !ui.seqLaneOpen; redraw('seq'); return true;
      case A.ACTION_SURFACE_HOVER:
        if (a.surface === 'sequencer') { ui.seqHover = a.target || null; redraw('seqHover'); return true; }
        if (a.surface === 'seqLane') { ui.seqLaneHover = a.target || null; redraw('seqHover'); return true; }
        return false;
      case A.ACTION_PARAM_CHANGE:
        if (!a.target || a.target.scope !== 'seq') return false;
        menuNumber(a.target.param, a.value);
        return true;
      default: return false;
    }
  }

  /**
   * After every song change: close the row menu when its track is gone.
   * @returns {void}
   */
  function afterEdit() {
    if (ui.seqMenu && !store.song.tracks[ui.seqMenu.trackId]) { ui.seqMenu = null; redraw('seq'); }
  }

  return { handle, afterEdit, active, pick, rowTool };
}
