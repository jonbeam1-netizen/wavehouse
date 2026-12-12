// The part of app.js for the sequencer's step rows: painting steps, the menus, the row tools
// (fill, clear, shift, copy and paste, even spread, humanize, row length), the lane under the grid
// and the step rows of synth tracks. Split out of appPatterns.js only to keep each file readable;
// appPatterns.js hands the actions it does not know here.
//
// A row is a track and a pitch (drums: 36 + pad index). Every tool works on the steps you can see:
// the shown grid (ui.seqGrid ticks per step; the grid is only a way of looking, it is not in the
// song) and the row's own steps (up to the end of the picked pattern, or up to the row's own loop
// length when it has one). A synth's own line is such a row too, while it shows steps (the key
// its notes share, C4 for an empty part). The song changes only through edits that exist: noteAdd,
// noteRemove, noteSet, rowSet (and patternAdd in a song that has no pattern at all). One use of a
// tool is one change (a batch), so it is one undo step; one drag is one gesture, so it is one too.

import { TICKS_PER_STEP, DRUM_BASE_PITCH, hasRowLength, playsKeys, noteValues } from './song/song.js';
import { patternAt, shownStepsAt, pickedRow, rowExtent, synthRows, noteName, addRowPitch } from './view/patterns.js';
import { LANES } from './view/seqLane.js';
import { seqViewport } from './view/sequencerPane.js';
import { evenSpread } from './input/paramMath.js';
import { HUMANIZE_AMOUNTS, SEQ_GRIDS, SEQ_DEFAULT_PITCH, euclidSpan } from './uiState.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/song.js').Pattern} Pattern */
/** @typedef {import('./song/song.js').Note} Note */
/** @typedef {import('./song/song.js').Edit} Edit */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./uiState.js').UiState} UiState */

/** Velocity of a new step. */
const NEW_VEL = 0.8;
/** The lowest velocity Humanize gives a hit, so a hit never turns silent by accident. */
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
 * @property {(trackId: string, edits: Edit[]) => {id: string, trackId: string, isNew: boolean, lengthSteps: number}} patternFor
 * @property {(trackId: string, patternId: string) => void} launchIfPlaying
 * @property {(trackId: string, pitch: number, vel: number) => void} audition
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

  /** @returns {number} how many 16th steps the picked pattern shows */
  function shownSteps() {
    return shownStepsAt(store.song, ui);
  }

  /** @returns {number} ticks per shown step */
  function grid() {
    return SEQ_GRIDS.some((g) => g.id === ui.seqGrid) ? ui.seqGrid : TICKS_PER_STEP;
  }

  /**
   * True when a pitch can be a row of this track.
   * @param {Track} t
   * @param {number} pitch
   * @returns {boolean}
   */
  function validPitch(t, pitch) {
    if (!Number.isInteger(pitch)) return false;
    if (t.kind === 'drums') return pitch >= DRUM_BASE_PITCH && pitch < DRUM_BASE_PITCH + defs.drums.pads.length;
    return pitch >= 0 && pitch <= 127;
  }

  /**
   * The row an action is about: the one it names, or the picked row.
   * @param {any} a   { track?, pitch? } (from a button, as strings) or { trackId?, pitch? }
   * @returns {{t: Track, pitch: number}|null}
   */
  function rowOf(a) {
    let trackId = a.track || a.trackId;
    let pitch = Number(a.pitch);
    if (!trackId) {
      const picked = pickedRow(store.song, ui);
      if (!picked) return null;
      trackId = picked.trackId;
      pitch = picked.pitch;
    }
    const t = store.song.tracks[trackId];
    if (!t || !validPitch(t, pitch)) return null;
    return { t, pitch };
  }

  /**
   * How many ticks of a row are its own (tools and painting stay inside them).
   * @param {Pattern|null} p
   * @param {number} pitch
   * @returns {number}
   */
  function limitOf(p, pitch) {
    return rowExtent(p, pitch, shownSteps()).ticks;
  }

  /**
   * The hits of a row that are its own: on this pitch, before the row's end.
   * @param {Pattern|null} p
   * @param {number} pitch
   * @returns {Note[]}
   */
  function rowNotes(p, pitch) {
    if (!p) return [];
    const limit = limitOf(p, pitch);
    return Object.values(p.notes).filter((n) => n.pitch === pitch && n.start < limit);
  }

  /**
   * @param {Track} t
   * @param {number} pitch
   * @returns {string} the row's name, for a note to the player
   */
  function rowName(t, pitch) {
    if (t.kind !== 'drums') return noteName(pitch);
    const p = defs.drums.pads[pitch - DRUM_BASE_PITCH];
    return p ? p.name : 'Pad ' + (pitch - DRUM_BASE_PITCH + 1);
  }

  /**
   * Keeps a step row of a synth track on screen (also when its last note goes).
   * @param {Track} t
   * @param {number} pitch
   * @returns {void}
   */
  function keepRow(t, pitch) {
    if (!playsKeys(t.kind)) return;
    const rows = ui.seqRows[t.id] || (ui.seqRows[t.id] = []);
    if (!rows.includes(pitch)) rows.push(pitch);
  }

  /**
   * Makes a row the picked one (the lane and the shortcuts follow it).
   * @param {Track} t
   * @param {number} pitch
   * @returns {void}
   */
  function pick(t, pitch) {
    ui.focus = 'seq';
    const before = pickedRow(store.song, ui);
    if (t.kind === 'drums') ui.pad[t.id] = pitch - DRUM_BASE_PITCH;
    else { ui.seqPitch[t.id] = pitch; keepRow(t, pitch); }
    if (ui.selectedTrack !== t.id) deps.select(t.id);
    const after = pickedRow(store.song, ui);
    if (!before || !after || before.trackId !== after.trackId || before.pitch !== after.pitch) { redraw('seq'); redraw('inst'); }
  }

  /**
   * How long a new step is: a drum hit is always one 16th (it plays out by itself); a synth note
   * is one shown step long.
   * @param {Track} t
   * @returns {number} ticks
   */
  function stepLength(t) {
    return t.kind === 'drums' ? TICKS_PER_STEP : grid();
  }

  /**
   * A step of the grid painted on or off.
   * @param {any} a   stepSet { trackId, pitch, tick, grid, on, phase, gesture }
   * @returns {void}
   */
  function stepSet(a) {
    const t = store.song.tracks[a.trackId];
    const pitch = Number(a.pitch);
    const g = Number(a.grid) || grid();
    if (!t || !validPitch(t, pitch) || !(a.tick >= 0)) return;
    // The row a press lands on becomes the picked row.
    if (a.phase === 'start') pick(t, pitch);
    keepRow(t, pitch);
    const cell = Math.floor(a.tick / g);
    const p = patternAt(store.song, t.id, ui.pattern);
    // Every note that starts inside the shown step counts as that step, also one that is not on
    // the shown grid: painting never puts a second note on top, rubbing out takes what is there.
    const there = rowNotes(p, pitch).filter((n) => Math.floor(n.start / g) === cell);
    /** @type {Edit[]} */
    const edits = [];
    if (a.on) {
      if (there.length) return;
      const pat = deps.patternFor(t.id, edits);
      const start = cell * g;
      const length = stepLength(t);
      // Item 78: checked again where the change is applied, so a friend's step on the same spot at
      // the same moment never stacks a second note.
      edits.push({ op: 'noteAdd', patternId: pat.id, trackId: pat.trackId, note: { id: store.newId(), start, length, pitch, vel: NEW_VEL }, ifFree: { from: start, to: start + g, how: 'starts' } });
      // A step past the pattern's own end makes it longer (whole bars) in the same change, so the
      // step sounds: deps.send fits the pattern to what is in it (item 66, patternFit.js).
      if (deps.send(edits, a.gesture)) {
        deps.audition(t.id, pitch, NEW_VEL);
        if (pat.isNew) deps.launchIfPlaying(t.id, pat.id);
      }
    } else if (p) {
      for (const n of there) edits.push({ op: 'noteRemove', patternId: p.id, trackId: p.trackId, noteId: n.id });
      deps.send(edits, a.gesture);
    }
  }

  /**
   * Edits that make a row hold exactly the wanted steps: hits on other steps go, missing ones are
   * added, and a hit that stays keeps everything it had.
   * @param {Track} t
   * @param {number} pitch
   * @param {(cell: number) => boolean} wanted
   * @param {boolean} keepOthers   leave hits on steps that are not wanted (Fill only adds)
   * @returns {{edits: Edit[], pat: {id: string, isNew: boolean, lengthSteps: number}|null}}
   */
  function shapeRow(t, pitch, wanted, keepOthers) {
    const g = grid();
    const p = patternAt(store.song, t.id, ui.pattern);
    const limit = limitOf(p, pitch);
    /** @type {Edit[]} */
    const edits = [];
    const has = new Set();
    for (const n of rowNotes(p, pitch)) {
      const c = Math.floor(n.start / g);
      if (wanted(c) || keepOthers) has.add(c);
      else if (p) edits.push({ op: 'noteRemove', patternId: p.id, trackId: p.trackId, noteId: n.id });
    }
    /** @type {number[]} */
    const add = [];
    for (let c = 0; c * g < limit; c++) if (wanted(c) && !has.has(c)) add.push(c);
    if (!add.length) return { edits, pat: null };
    /** @type {Edit[]} */
    const first = [];
    const pat = deps.patternFor(t.id, first);
    edits.unshift(...first);
    const length = stepLength(t);
    for (const c of add) edits.push({ op: 'noteAdd', patternId: pat.id, trackId: pat.trackId, note: { id: store.newId(), start: c * g, length, pitch, vel: NEW_VEL } });
    return { edits, pat };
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
   * Moves every hit of a row one shown step left or right; a hit pushed off one end comes back in
   * at the other (the end is the row's own length when it has one).
   * @param {Track} t
   * @param {number} pitch
   * @param {number} dir   -1 or 1
   * @returns {void}
   */
  function shift(t, pitch, dir) {
    const p = patternAt(store.song, t.id, ui.pattern);
    const notes = rowNotes(p, pitch);
    if (!p || !notes.length) return;
    const span = limitOf(p, pitch);
    /** @type {Edit[]} */
    const edits = notes.map((n) => {
      const start = (((n.start + dir * grid()) % span) + span) % span;
      return { op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: n.id, changes: { start } };
    });
    deps.send(edits);
  }

  /**
   * Copies a row's hits.
   * @param {Track} t
   * @param {number} pitch
   * @returns {void}
   */
  function copyRow(t, pitch) {
    const p = patternAt(store.song, t.id, ui.pattern);
    const notes = rowNotes(p, pitch);
    ui.seqClip = {
      hits: notes.map((n) => Object.assign({ start: n.start, length: n.length, vel: n.vel }, noteValues(n))),
      ticks: limitOf(p, pitch),
    };
    deps.say('Copied ' + rowName(t, pitch) + ': ' + notes.length + (notes.length === 1 ? ' hit' : ' hits') + '. Paste it on any row, in any pattern.');
  }

  /**
   * Pastes the copied row over a row: what was on the row goes, the copied hits come in (the ones
   * that fit before the row's end).
   * @param {Track} t
   * @param {number} pitch
   * @returns {void}
   */
  function pasteRow(t, pitch) {
    const clip = ui.seqClip;
    if (!clip) { deps.say('Nothing copied yet. Copy a row first.', true); return; }
    const p = patternAt(store.song, t.id, ui.pattern);
    const limit = limitOf(p, pitch);
    /** @type {Edit[]} */
    const edits = [];
    const fits = clip.hits.filter((h) => h.start < limit);
    /** @type {{id: string, isNew: boolean, lengthSteps: number}|null} */
    let pat = null;
    if (fits.length) pat = deps.patternFor(t.id, edits);
    if (p) for (const n of rowNotes(p, pitch)) edits.push({ op: 'noteRemove', patternId: p.id, trackId: p.trackId, noteId: n.id });
    if (pat) {
      for (const h of fits) {
        // A drum hit pasted on a synth row (or the other way) takes the length a new step has there.
        const length = t.kind === 'drums' ? TICKS_PER_STEP : h.length;
        edits.push({ op: 'noteAdd', patternId: pat.id, trackId: pat.trackId, note: Object.assign({ id: store.newId(), start: h.start, length, pitch, vel: h.vel }, noteValues(h)) });
      }
    }
    if (deps.send(edits) && pat && pat.isNew) deps.launchIfPlaying(t.id, pat.id);
  }

  /**
   * Small random changes to the velocities of a row, around what they are now.
   * (Chance is fine here: it runs once, and what it gave is stored as normal edits.)
   * @param {Track} t
   * @param {number} pitch
   * @returns {void}
   */
  function humanize(t, pitch) {
    const p = patternAt(store.song, t.id, ui.pattern);
    const notes = rowNotes(p, pitch);
    if (!p || !notes.length) return;
    const amount = HUMANIZE_AMOUNTS[ui.seqHumanize] || HUMANIZE_AMOUNTS[0];
    /** @type {Edit[]} */
    const edits = [];
    for (const n of notes) {
      const vel = Math.round(Math.min(1, Math.max(MIN_VEL, n.vel + (Math.random() * 2 - 1) * amount)) * 1000) / 1000;
      if (vel !== n.vel) edits.push({ op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: n.id, changes: { vel } });
    }
    deps.send(edits);
  }

  /**
   * Sets a row's own loop length, or takes it away.
   * @param {Track} t
   * @param {number} pitch
   * @param {number} steps      16th steps; 0, or as long as the pattern or more, clears it
   * @param {string} [gesture]
   * @returns {void}
   */
  function setRowLength(t, pitch, steps, gesture) {
    const shown = shownSteps();
    const want = steps >= 1 && steps < shown ? Math.round(steps) : 0;
    const p = patternAt(store.song, t.id, ui.pattern);
    if (!p && !want) return;
    /** @type {Edit[]} */
    const edits = [];
    const pat = p ? { id: p.id, trackId: p.trackId, isNew: false } : deps.patternFor(t.id, edits);
    const now = p && hasRowLength(p, pitch) ? p.rowSteps[pitch] : 0;
    if (p && now === want) return;
    edits.push({ op: 'rowSet', patternId: pat.id, trackId: pat.trackId, pitch, steps: want });
    if (deps.send(edits, gesture) && pat.isNew) deps.launchIfPlaying(t.id, pat.id);
  }

  /**
   * Takes a step row of a synth track away, with the notes on it.
   * @param {Track} t
   * @param {number} pitch
   * @returns {void}
   */
  function removeRow(t, pitch) {
    if (!playsKeys(t.kind)) return;
    const p = patternAt(store.song, t.id, ui.pattern);
    if (p) deps.send(Object.values(p.notes).filter((n) => n.pitch === pitch).map((n) => ({ op: 'noteRemove', patternId: p.id, trackId: p.trackId, noteId: n.id })));
    ui.seqRows[t.id] = (ui.seqRows[t.id] || []).filter((x) => x !== pitch);
  }

  /**
   * One use of a row tool.
   * @param {any} a   seqRowTool { tool, track?, pitch?, n? }
   * @returns {void}
   */
  function rowTool(a) {
    const row = rowOf(a);
    if (!row) return;
    const { t, pitch } = row;
    if (a.tool !== 'remove') pick(t, pitch);
    let close = true;
    switch (a.tool) {
      case 'fill': {
        const n = Math.max(1, Math.round(Number(a.n)) || 4);
        keepRow(t, pitch);
        sendRow(t, shapeRow(t, pitch, (c) => c % n === 0, true));
        break;
      }
      case 'clear': keepRow(t, pitch); sendRow(t, shapeRow(t, pitch, () => false, false)); break;
      case 'euclid': {
        const cells = Math.ceil(limitOf(patternAt(store.song, t.id, ui.pattern), pitch) / grid());
        const span = euclidSpan(ui.seqEuclid.span, cells);
        const spread = evenSpread(Math.min(span, ui.seqEuclid.hits), span, ui.seqEuclid.rotate);
        sendRow(t, shapeRow(t, pitch, (c) => spread[c % span], false));
        break;
      }
      case 'shiftLeft': shift(t, pitch, -1); close = false; break;
      case 'shiftRight': shift(t, pitch, 1); close = false; break;
      case 'copy': copyRow(t, pitch); break;
      case 'paste': keepRow(t, pitch); pasteRow(t, pitch); break;
      case 'humanize': humanize(t, pitch); close = false; break;
      case 'lengthClear': setRowLength(t, pitch, 0); close = false; break;
      case 'remove': removeRow(t, pitch); break;
      default: return;
    }
    if (close && ui.seqMenu) ui.seqMenu = null;
    redraw('seq');
  }

  /**
   * The lane under the grid: per-step values drawn for a row.
   * @param {any} a   seqLaneSet { lane, trackId, pitch, grid, values: [{step, value}], phase, gesture }
   * @returns {void}
   */
  function laneSet(a) {
    const t = store.song.tracks[a.trackId];
    const kind = LANES[a.lane];
    const pitch = Number(a.pitch);
    const g = Number(a.grid) || grid();
    if (!t || !kind || !validPitch(t, pitch)) return;
    ui.focus = 'seq';
    const p = patternAt(store.song, t.id, ui.pattern);
    if (!p || !Array.isArray(a.values)) return;
    /** @type {Map<number, number>} */
    const want = new Map(a.values.map((/** @type {any} */ v) => [v.step, v.value]));
    /** @type {Edit[]} */
    const edits = [];
    for (const n of rowNotes(p, pitch)) {
      const height = want.get(Math.floor(n.start / g));
      if (height === undefined) continue;
      const all = kind.write(n, height, g);
      /** @type {Object<string, number>} */
      const changes = {};
      for (const [k, v] of Object.entries(all)) if (/** @type {any} */ (n)[k] !== v) changes[k] = v;
      if (Object.keys(changes).length) edits.push({ op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: n.id, changes });
    }
    deps.send(edits, a.gesture);
  }

  /**
   * How many shown steps the row of the open row menu has (for the even spread over "the row").
   * @returns {number}
   */
  function menuRowCells() {
    const m = ui.seqMenu;
    if (!m || m.pitch < 0) return 16;
    return Math.ceil(limitOf(patternAt(store.song, m.trackId, ui.pattern), m.pitch) / grid());
  }

  /**
   * A number of the sequencer's own was changed (scope 'seq'): the grid, the numbers of the row
   * menu, the pitch an "add row" line offers. The row length in the menu is the one that changes
   * the song.
   * @param {string} param
   * @param {number} value
   * @param {string} [gesture]
   * @returns {void}
   */
  function seqNumber(param, value, gesture) {
    const v = Math.round(value);
    if (param === 'grid') {
      const g = SEQ_GRIDS[Math.max(0, Math.min(SEQ_GRIDS.length - 1, v))];
      ui.seqGrid = g.id;
      ui.seqHover = null;
    } else if (param === 'humanize') {
      ui.seqHumanize = Math.max(0, Math.min(HUMANIZE_AMOUNTS.length - 1, v));
    } else if (param === 'rowLen') {
      // The stepper counts 16th steps from 1; its last place is "the pattern" (no own length).
      const row = ui.seqMenu ? rowOf({ track: ui.seqMenu.trackId, pitch: ui.seqMenu.pitch }) : null;
      if (row) setRowLength(row.t, row.pitch, v + 1, gesture);
    } else if (param.startsWith('addPitch:')) {
      ui.seqAddPitch[param.slice(9)] = Math.max(0, Math.min(127, v));
    } else if (param.startsWith('euclid')) {
      const e = ui.seqEuclid;
      if (param === 'euclidSpan') e.span = Math.max(0, v);
      const span = euclidSpan(e.span, menuRowCells());
      if (param === 'euclidHits') e.hits = v;
      if (param === 'euclidRotate') e.rotate = ((v % span) + span) % span;
      e.hits = Math.max(0, Math.min(span, e.hits));
      e.rotate = Math.max(0, Math.min(span - 1, e.rotate));
    }
    redraw('seq');
  }

  /**
   * Opens a synth track into step rows, or folds it again (a drum track's fold is in appPatterns.js).
   * An opened track with no row yet gets one, so there is something to paint on.
   * @param {Track} t
   * @returns {void}
   */
  function toggleOpen(t) {
    if (ui.seqOpen.has(t.id)) ui.seqOpen.delete(t.id);
    else {
      ui.seqOpen.add(t.id);
      if (!synthRows(store.song, ui, t.id).length) keepRow(t, SEQ_DEFAULT_PITCH);
    }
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
      case A.ACTION_STEP_SET: stepSet(a); return true;
      case A.ACTION_VIEW_CHANGE: {
        // Item 112: the scroll strip (toStart) or Shift + wheel (dx), in px of the grid.
        if (a.view !== 'seq') return false;
        const to = typeof a.toStart === 'number' && isFinite(a.toStart) ? a.toStart : seqViewport.scrollX + (Number(a.dx) || 0);
        ui.seqScrollX = Math.round(Math.max(0, Math.min(seqViewport.total - seqViewport.visible, to)));
        ui.seqScrollAsk += 1;
        redraw('seq');
        return true;
      }
      case A.ACTION_SEQ_MENU: {
        const t = store.song.tracks[a.track];
        if (!t) return true;
        const pitch = Number(a.pitch);
        const isRow = pitch >= 0 && validPitch(t, pitch);
        const want = isRow ? pitch : -1;
        // Item 124: an instrument's own menu may also open from its window's title bar (from: the window).
        const from = !isRow && typeof a.from === 'string' ? a.from : '';
        const same = ui.seqMenu && ui.seqMenu.trackId === t.id && ui.seqMenu.pitch === want && (ui.seqMenu.from || '') === from;
        ui.seqMenu = same ? null : { trackId: t.id, pitch: want, page: 'main', from };
        if (isRow) pick(t, pitch);
        else if (ui.selectedTrack !== t.id) deps.select(t.id);
        redraw('seq');
        redraw('header');
        return true;
      }
      case A.ACTION_SEQ_MENU_PAGE:
        if (ui.seqMenu) { ui.seqMenu.page = a.page === 'euclid' ? 'euclid' : 'main'; seqNumber('euclidSpan', ui.seqEuclid.span); }
        return true;
      case A.ACTION_SEQ_ROW_TOOL: rowTool(a); return true;
      case A.ACTION_SEQ_SHIFT_LEFT: if (active()) rowTool({ tool: 'shiftLeft' }); return true;
      case A.ACTION_SEQ_SHIFT_RIGHT: if (active()) rowTool({ tool: 'shiftRight' }); return true;
      case A.ACTION_SEQ_LANE_SET: laneSet(a); return true;
      case A.ACTION_SEQ_LANE_TOGGLE: ui.seqLaneOpen = !ui.seqLaneOpen; redraw('seq'); return true;
      case A.ACTION_SEQ_ROW_END: {
        const row = rowOf(a);
        if (row) { if (a.phase === 'start') pick(row.t, row.pitch); setRowLength(row.t, row.pitch, Number(a.steps) || 0, a.gesture); }
        return true;
      }
      case A.ACTION_SEQ_ROW_PLAY: {
        const row = rowOf(a);
        if (row) { pick(row.t, row.pitch); deps.audition(row.t.id, row.pitch, NEW_VEL); }
        return true;
      }
      case A.ACTION_SEQ_ROW_ADD: {
        const t = store.song.tracks[a.track];
        if (!t || !playsKeys(t.kind)) return true;
        const pitch = addRowPitch(store.song, ui, t.id);
        keepRow(t, pitch);
        delete ui.seqAddPitch[t.id];
        pick(t, pitch);
        redraw('seq');
        return true;
      }
      case A.ACTION_TAB_SELECT:
        if (a.group !== 'seqLane') return false;
        if (LANES[a.id]) { ui.seqLane = a.id; ui.seqLaneOpen = true; redraw('seq'); }
        return true;
      case A.ACTION_SURFACE_HOVER:
        if (a.surface === 'sequencer') { ui.seqHover = a.target || null; redraw('seqHover'); return true; }
        if (a.surface === 'seqLane') { ui.seqLaneHover = a.target || null; redraw('seqHover'); return true; }
        return false;
      case A.ACTION_PARAM_CHANGE:
        if (!a.target || a.target.scope !== 'seq') return false;
        // Item 111: a pick from the grid's drop list closes it.
        if (a.via === 'list') ui.openChoice = '';
        seqNumber(a.target.param, a.value, a.gesture);
        return true;
      case A.ACTION_CHOICE_OPEN: {
        // Item 111: the grid's drop list (the row menu's steppers have none).
        if (!a.target || a.target.scope !== 'seq') return false;
        const key = a.target.scope + '|' + a.target.param;
        ui.openChoice = ui.openChoice === key ? '' : key;
        redraw('seq');
        return true;
      }
      default: return false;
    }
  }

  /**
   * After every song change: close the menu when its track is gone, and forget the screen's own
   * notes about tracks that are gone.
   * @returns {void}
   */
  function afterEdit() {
    const tracks = store.song.tracks;
    if (ui.seqMenu && !tracks[ui.seqMenu.trackId]) { ui.seqMenu = null; redraw('seq'); }
    for (const id of [...ui.seqOpen]) if (!tracks[id]) ui.seqOpen.delete(id);
    for (const id of Object.keys(ui.seqRows)) if (!tracks[id]) delete ui.seqRows[id];
  }

  return { handle, afterEdit, active, pick, rowTool, toggleOpen };
}
