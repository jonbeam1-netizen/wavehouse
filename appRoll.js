// The part of app.js for the Piano roll: what its actions mean (notes added, moved, resized,
// removed, picked; the velocity lane; copy and paste; the arrow keys; its scroll and zoom).
// Split out of appPatterns.js only to keep each file readable; appPatterns.js hands the actions it
// does not know here.
//
// The piano roll shows the pattern of the selected track at the current pattern number. A track
// gets its pattern at a number the first time a note is put there: patternAdd (with the slot) and
// the first noteAdd go in one batch, so it is one undo step. Many notes changed at once are one
// batch; a drag is one gesture.

import { TICKS_PER_STEP, STEPS_PER_BAR } from './song/song.js';
import { patternAt } from './view/patterns.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/song.js').Pattern} Pattern */
/** @typedef {import('./song/song.js').Edit} Edit */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./uiState.js').UiState} UiState */

/** Velocity of a new note. */
const NEW_VEL = 0.8;
/** Zoom limits (CSS px per step). */
const ROLL_ZOOM = { min: 4, max: 90 };

/**
 * @typedef {Object} RollDeps
 * @property {Defs} defs
 * @property {import('./song/store.js').Store} store
 * @property {import('./song/sessionStore.js').SessionStore} sessionStore
 * @property {UiState} ui
 * @property {(kind: string, arg?: string) => void} redraw
 * @property {(text: string, error?: boolean) => void} say
 * @property {() => Track|null} selected
 * @property {(edits: Edit[], gesture?: string) => boolean} send
 * @property {(trackId: string, edits: Edit[]) => {id: string, isNew: boolean, lengthSteps: number}} patternFor
 * @property {(patternId: string, lengthSteps: number, endTick: number, edits: Edit[]) => void} growTo
 * @property {(trackId: string, patternId: string) => void} launchIfPlaying
 * @property {(trackId: string, pitch: number, vel: number) => void} audition
 * @property {(t: Track) => {lo: number, hi: number}} pitchRange
 * @property {() => number} position          the song step the sound thread is at now
 * @property {(step: number) => void} playFrom   sets where in the pattern Play starts in Pattern mode (ui.patternFrom),
 *                                             and jumps there at once while the pattern plays
 */

/**
 * @param {RollDeps} deps
 */
export function createRollActions(deps) {
  const { defs, store, ui, redraw, selected, send, patternFor, growTo, launchIfPlaying, audition, pitchRange } = deps;
  const pads = defs.drums.pads.length;
  /** Fractions of a row the wheel has scrolled, kept until they make a whole row. */
  let rollRowRest = 0;

  /** @returns {boolean} the piano roll shows and the player is working in it (keys act on its notes) */
  function active() {
    return ui.focus === 'roll' && ui.panes.includes('pianoroll');
  }

  /** @returns {Pattern|null} the pattern the piano roll shows */
  function shown() {
    const t = selected();
    return t ? patternAt(store.song, t.id, ui.pattern) : null;
  }

  /** Scrolls the piano roll so the pattern's notes (or middle C) are in view. @returns {void} */
  function centre() {
    const t = selected();
    if (!t) return;
    const p = patternAt(store.song, t.id, ui.pattern);
    const notes = p ? Object.values(p.notes) : [];
    if (t.kind === 'drums') { ui.roll.drumTop = 0; return; }
    if (!notes.length) { ui.roll.scrollY = 72; return; }
    const hi = Math.max(...notes.map((n) => n.pitch));
    ui.roll.scrollY = Math.min(127, hi + 6);
  }

  /**
   * @param {any} a  rollAdd { pitch, start }
   * @returns {void}
   */
  function rollAdd(a) {
    const t = selected();
    if (!t) return;
    const r = pitchRange(t);
    const pitch = Math.max(r.lo, Math.min(r.hi, a.pitch));
    /** @type {Edit[]} */
    const edits = [];
    const pat = patternFor(t.id, edits);
    const id = store.newId();
    const length = Math.max(1, ui.roll.lastLength);
    edits.push({ op: 'noteAdd', patternId: pat.id, note: { id, start: Math.max(0, a.start), length, pitch, vel: NEW_VEL } });
    growTo(pat.id, pat.lengthSteps, a.start + length, edits);
    if (!send(edits, a.gesture)) return;
    ui.roll.sel = new Set([id]);
    ui.focus = 'roll';
    audition(t.id, pitch, NEW_VEL);
    if (pat.isNew) launchIfPlaying(t.id, pat.id);
  }

  /**
   * @param {any} a  rollMove { origin, dStart, dPitch, gesture }
   * @returns {void}
   */
  function rollMove(a) {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!t || !p) return;
    const origin = a.origin.filter((/** @type {any} */ o) => p.notes[o.id]);
    if (!origin.length) return;
    const r = pitchRange(t);
    // Keep the group together at the edges: the whole move stops where the first note would.
    let dStart = a.dStart;
    let dPitch = a.dPitch;
    for (const o of origin) {
      dStart = Math.max(dStart, -o.start);
      dPitch = Math.max(Math.min(dPitch, r.hi - o.pitch), r.lo - o.pitch);
    }
    /** @type {Edit[]} */
    const edits = origin.map((/** @type {any} */ o) => ({ op: 'noteSet', patternId: p.id, noteId: o.id, changes: { start: o.start + dStart, pitch: o.pitch + dPitch } }));
    growTo(p.id, p.lengthSteps, Math.max(...origin.map((/** @type {any} */ o) => o.start + dStart + o.length)), edits);
    const before = p.notes[origin[0].id].pitch;
    send(edits, a.gesture);
    ui.roll.lastLength = origin[0].length;
    ui.focus = 'roll';
    if (origin.length === 1 && origin[0].pitch + dPitch !== before && a.phase !== 'end') audition(t.id, origin[0].pitch + dPitch, p.notes[origin[0].id].vel);
  }

  /**
   * @param {any} a  rollResize { origin, dLength, gesture }
   * @returns {void}
   */
  function rollResize(a) {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!t || !p) return;
    const min = Math.max(1, Math.min(ui.roll.snap, TICKS_PER_STEP));
    const origin = a.origin.filter((/** @type {any} */ o) => p.notes[o.id]);
    /** @type {Edit[]} */
    const edits = origin.map((/** @type {any} */ o) => ({ op: 'noteSet', patternId: p.id, noteId: o.id, changes: { length: Math.max(min, o.length + a.dLength) } }));
    if (!edits.length) return;
    growTo(p.id, p.lengthSteps, Math.max(...origin.map((/** @type {any} */ o) => o.start + Math.max(min, o.length + a.dLength))), edits);
    send(edits, a.gesture);
    ui.roll.lastLength = Math.max(min, origin[0].length + a.dLength);
    ui.focus = 'roll';
  }

  /**
   * Removes notes of the shown pattern.
   * @param {string[]} ids
   * @returns {void}
   */
  function removeNotes(ids) {
    const p = shown();
    if (!p) return;
    send(ids.filter((id) => p.notes[id]).map((id) => ({ op: 'noteRemove', patternId: p.id, noteId: id })));
    for (const id of ids) ui.roll.sel.delete(id);
  }

  /**
   * @param {any} a  rollSelect { ids, add, toggle }
   * @returns {void}
   */
  function rollSelect(a) {
    const sel = ui.roll.sel;
    if (a.toggle) { for (const id of a.ids) { if (sel.has(id)) sel.delete(id); else sel.add(id); } }
    else if (a.add) for (const id of a.ids) sel.add(id);
    else ui.roll.sel = new Set(a.ids);
    const p = shown();
    if (p && a.ids.length === 1 && p.notes[a.ids[0]]) ui.roll.lastLength = p.notes[a.ids[0]].length;
    ui.focus = 'roll';
    redraw('roll');
  }

  /**
   * @param {any} a  velSet { changes, gesture }
   * @returns {void}
   */
  function velSet(a) {
    const p = shown();
    if (!p) return;
    send(a.changes.filter((/** @type {any} */ c) => p.notes[c.id] && p.notes[c.id].vel !== c.vel)
      .map((/** @type {any} */ c) => ({ op: 'noteSet', patternId: p.id, noteId: c.id, changes: { vel: c.vel } })), a.gesture);
    ui.focus = 'roll';
  }

  /**
   * Copies the picked notes (times kept relative to the first one).
   * @returns {boolean}
   */
  function copy() {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!t || !p || !ui.roll.sel.size) return false;
    const notes = [...ui.roll.sel].map((id) => p.notes[id]).filter(Boolean);
    if (!notes.length) return false;
    const first = Math.min(...notes.map((n) => n.start));
    const end = Math.max(...notes.map((n) => n.start + n.length));
    // The copy covers whole beats, so a paste lands on the grid the way it was copied.
    const beat = 4 * TICKS_PER_STEP;
    const span = Math.max(beat, Math.ceil((end - first) / beat) * beat);
    ui.clipboard = { notes: notes.map((n) => ({ start: n.start - first, length: n.length, pitch: n.pitch, vel: n.vel })), span, from: p.id, kind: t.kind };
    ui.pasteAt = first + span;
    return true;
  }

  /**
   * Pastes the copied notes at the paste point (right after what was copied, then after each paste).
   * @returns {void}
   */
  function paste() {
    const t = selected();
    const clip = /** @type {any} */ (ui.clipboard);
    if (!t || !clip) return;
    // Synth notes on a drum track would all land on one pad: say so instead.
    if (clip.kind && clip.kind !== t.kind) {
      deps.say(clip.kind === 'synth' ? 'Those notes are from a synth: they cannot go on a drum track.' : 'Those are drum hits: they cannot go on a synth track.', true);
      return;
    }
    const r = pitchRange(t);
    /** @type {Edit[]} */
    const edits = [];
    const pat = patternFor(t.id, edits);
    // Into the pattern it came from: right after the last paste. Into another pattern: at the bar
    // at the piano roll's left edge, so it lands where the player is looking.
    const barTicks = STEPS_PER_BAR * TICKS_PER_STEP;
    const at = pat.id === clip.from ? (ui.pasteAt || 0) : Math.floor(Math.max(0, ui.roll.scrollX) / STEPS_PER_BAR) * barTicks;
    clip.from = pat.id;
    /** @type {string[]} */
    const ids = [];
    let end = 0;
    for (const n of clip.notes) {
      const id = store.newId();
      ids.push(id);
      const start = at + n.start;
      end = Math.max(end, start + n.length);
      edits.push({ op: 'noteAdd', patternId: pat.id, note: { id, start, length: n.length, pitch: Math.max(r.lo, Math.min(r.hi, n.pitch)), vel: n.vel } });
    }
    growTo(pat.id, pat.lengthSteps, end, edits);
    if (!send(edits)) return;
    ui.roll.sel = new Set(ids);
    ui.pasteAt = at + clip.span;
    ui.focus = 'roll';
    if (pat.isNew) launchIfPlaying(t.id, pat.id);
  }

  /**
   * Arrow keys: move the picked notes by the snap, a semitone, or an octave.
   * @param {number} dTicks
   * @param {number} dRows
   * @returns {void}
   */
  function nudge(dTicks, dRows) {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!t || !p || !ui.roll.sel.size) return;
    const origin = [...ui.roll.sel].map((id) => p.notes[id]).filter(Boolean).map((n) => ({ id: n.id, start: n.start, pitch: n.pitch, length: n.length }));
    rollMove({ origin, dStart: dTicks, dPitch: dRows, phase: 'end', gesture: undefined });
  }

  /**
   * Scrolls or zooms the piano roll.
   * @param {any} a  viewChange { view: 'roll', dx, dy, zoom, anchor }
   * @returns {void}
   */
  function viewChange(a) {
    const r = ui.roll;
    if (a.zoom !== 1) {
      const z = Math.max(ROLL_ZOOM.min, Math.min(ROLL_ZOOM.max, r.zoomX * a.zoom));
      r.scrollX = Math.max(0, a.anchor - (a.anchor - r.scrollX) * (r.zoomX / z));
      r.zoomX = z;
    }
    r.scrollX = Math.max(0, r.scrollX + a.dx);
    rollRowRest += a.dy;
    const whole = Math.trunc(rollRowRest);
    rollRowRest -= whole;
    const t = selected();
    if (t && t.kind === 'drums') r.drumTop = Math.max(0, Math.min(pads - 1, r.drumTop - whole));
    else r.scrollY = Math.max(12, Math.min(127, r.scrollY + whole));
    redraw('roll');
  }

  /**
   * Handles the actions of this part. Returns false for the ones it does not know, and for the
   * shared shortcuts (copy, paste, the arrow keys...) while the player is not working in the roll.
   * @param {string} type
   * @param {any} a
   * @returns {boolean}
   */
  function handle(type, a) {
    switch (type) {
      case A.ACTION_ROLL_ADD: rollAdd(a); return true;
      case A.ACTION_ROLL_SELECT: rollSelect(a); return true;
      case A.ACTION_ROLL_BOX: ui.roll.box = a.box; redraw('roll'); return true;
      case A.ACTION_ROLL_MOVE: rollMove(a); return true;
      case A.ACTION_ROLL_RESIZE: rollResize(a); return true;
      case A.ACTION_ROLL_REMOVE: removeNotes(a.ids); ui.focus = 'roll'; return true;
      case A.ACTION_VEL_SET: velSet(a); return true;
      case A.ACTION_VIEW_CHANGE: if (a.view !== 'roll') return false; viewChange(a); return true;
      case A.ACTION_TAB_SELECT:
        if (a.group === 'snap') { ui.roll.snap = Math.max(1, Number(a.id) || 24); redraw('roll'); return true; }
        return false;
      case A.ACTION_COPY: if (!active()) return false; copy(); return true;
      case A.ACTION_PASTE:
        if (!active() && !(ui.clipboard && ui.panes.includes('pianoroll') && ui.focus !== 'playlist' && ui.focus !== 'clips')) return false;
        paste();
        return true;
      case A.ACTION_DUPLICATE: if (!active()) return false; if (copy()) paste(); return true;
      case A.ACTION_SELECT_ALL: {
        if (ui.focus === 'playlist' || ui.focus === 'clips' || !ui.panes.includes('pianoroll')) return false;
        const p = shown();
        if (p) { ui.roll.sel = new Set(Object.keys(p.notes)); ui.focus = 'roll'; redraw('roll'); }
        return true;
      }
      case A.ACTION_NUDGE_LEFT: if (!active()) return false; nudge(-ui.roll.snap, 0); return true;
      case A.ACTION_NUDGE_RIGHT: if (!active()) return false; nudge(ui.roll.snap, 0); return true;
      case A.ACTION_NUDGE_UP: if (!active()) return false; nudge(0, selected() && /** @type {Track} */ (selected()).kind === 'drums' ? -1 : 1); return true;
      case A.ACTION_NUDGE_DOWN: if (!active()) return false; nudge(0, selected() && /** @type {Track} */ (selected()).kind === 'drums' ? 1 : -1); return true;
      case A.ACTION_NUDGE_UP_OCTAVE: if (!active()) return false; nudge(0, 12); return true;
      case A.ACTION_NUDGE_DOWN_OCTAVE: if (!active()) return false; nudge(0, -12); return true;
      default: return false;
    }
  }

  /**
   * Delete: the picked notes, when the piano roll is where the player is working.
   * @returns {boolean} true when something was removed here
   */
  function deleteSelection() {
    if (active() && ui.roll.sel.size) { removeNotes([...ui.roll.sel]); return true; }
    return false;
  }

  /**
   * After every song change: forget picked notes that are gone.
   * @returns {void}
   */
  function afterEdit() {
    const p = shown();
    for (const id of [...ui.roll.sel]) if (!p || !p.notes[id]) ui.roll.sel.delete(id);
  }

  return { handle, deleteSelection, afterEdit, active, centre };
}
