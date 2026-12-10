// Item 66: a pattern is as long as what is in it (the FL way). Its length is the end of its last
// note (or of a row's own loop length), rounded up to whole bars, at least one bar. It grows and
// shrinks by itself as notes and hits are added, removed, moved or made longer.
//
// No song format or net protocol change: the length is the pattern's lengthSteps as before, set by
// the patternSet edit that already exists, sent INSIDE the same change as the note edits (one
// batch), so one undo takes both back and friends get both at once.
//
// Blocks on the playlist: a block as long as the pattern was (never stretched, never trimmed from
// the left) follows the new length, as placeSet edits in the same change; it stops at the next
// block on its lane. A block the player stretched or trimmed keeps its own length.
//
// What is not fitted: recording (appRecord.js) writes notes inside the pattern's length and never
// changes it; removing an instrument (trackRemove) leaves the length until the next note edit.
//
// Root glue (rule 3): reads the song, never changes it; app code sends what it returns.

import { TICKS_PER_STEP, STEPS_PER_BAR, MAX_PATTERN_STEPS, MAX_SONG_STEPS, placementOffset } from './song/song.js';

/** @typedef {import('./song/song.js').Song} Song */
/** @typedef {import('./song/song.js').Edit} Edit */

const BAR_TICKS = STEPS_PER_BAR * TICKS_PER_STEP;

/** The note ops that change what is in a pattern. */
const NOTE_OPS = new Set(['noteAdd', 'noteRemove', 'noteSet', 'rowSet']);

/**
 * A light copy of what decides a pattern's length: every note's start and length, and every row's
 * own loop length, by instrument.
 * @typedef {Object<string, {notes: Map<string, {start: number, length: number}>, rows: Map<string, number>}>} Shape
 */

/**
 * @param {any} parts   a pattern's parts (or a patternAdd's)
 * @returns {Shape}
 */
function shapeOf(parts) {
  /** @type {Shape} */
  const out = {};
  for (const tid of Object.keys(parts || {})) {
    const part = parts[tid] || {};
    const notes = new Map();
    for (const n of Object.values(part.notes || {})) {
      const note = /** @type {any} */ (n);
      notes.set(String(note.id), { start: Number(note.start) || 0, length: Number(note.length) || 1 });
    }
    const rows = new Map();
    for (const [k, v] of Object.entries(part.rowSteps || {})) rows.set(k, Number(v) || 0);
    out[tid] = { notes, rows };
  }
  return out;
}

/**
 * @param {Shape} shape
 * @param {string} trackId
 * @returns {{notes: Map<string, {start: number, length: number}>, rows: Map<string, number>}}
 */
function partOf(shape, trackId) {
  if (!shape[trackId]) shape[trackId] = { notes: new Map(), rows: new Map() };
  return shape[trackId];
}

/**
 * The length a pattern of this shape gets: its content's end, whole bars, at least one bar.
 * @param {Shape} shape
 * @returns {number} steps
 */
function fittedLength(shape) {
  let end = 0;
  for (const part of Object.values(shape)) {
    for (const n of part.notes.values()) end = Math.max(end, n.start + n.length);
    for (const steps of part.rows.values()) end = Math.max(end, steps * TICKS_PER_STEP);
  }
  const bars = Math.max(1, Math.ceil(end / BAR_TICKS));
  return Math.min(MAX_PATTERN_STEPS, bars * STEPS_PER_BAR);
}

/**
 * How long a pattern is by what is in it (whole bars, at least one).
 * @param {any} pattern   a song pattern
 * @returns {number} steps
 */
export function contentLength(pattern) {
  return fittedLength(shapeOf(pattern ? pattern.parts : {}));
}

/**
 * The edits to send along with some edits, so every pattern they touch gets the length of what is
 * in it afterwards, and the blocks that followed its old length follow the new one. Empty when
 * nothing changes. The edits are not applied: what they do to the notes is worked out on a light
 * copy (an edit that would be refused makes the whole batch refused anyway).
 * @param {Song} song
 * @param {Edit[]} edits
 * @returns {Edit[]}
 */
export function fitEdits(song, edits) {
  /** @type {Map<string, Shape>} */
  const shapes = new Map();
  /** Patterns added by these edits (they have no blocks yet), with the length they were added at. */
  /** @type {Map<string, number>} */
  const added = new Map();
  /** @type {Set<string>} */
  const touched = new Set();
  /** @param {Edit[]} list */
  const walk = (list) => {
    for (const e of list) {
      const ed = /** @type {any} */ (e);
      if (!ed || typeof ed.op !== 'string') continue;
      if (ed.op === 'batch' && Array.isArray(ed.edits)) { walk(ed.edits); continue; }
      if (ed.op === 'patternAdd' && ed.pattern && typeof ed.pattern.id === 'string') {
        shapes.set(ed.pattern.id, shapeOf(ed.pattern.parts));
        added.set(ed.pattern.id, Number(ed.pattern.lengthSteps) || STEPS_PER_BAR);
        continue;
      }
      if (ed.op === 'patternSet' && ed.key === 'lengthSteps') {
        // A length asked for outright in the same change wins: nothing is fitted for it.
        touched.delete(ed.patternId);
        shapes.delete(ed.patternId);
        added.delete(ed.patternId);
        continue;
      }
      if (!NOTE_OPS.has(ed.op) || typeof ed.patternId !== 'string' || typeof ed.trackId !== 'string') continue;
      // A note's velocity, chance, pan... do not change where it ends: such an edit fits nothing
      // (so an older pattern longer than its notes keeps its length until its notes change).
      const moves = ed.op !== 'noteSet' || (ed.changes && (typeof ed.changes.start === 'number' || typeof ed.changes.length === 'number'));
      let shape = shapes.get(ed.patternId);
      if (!shape) {
        const p = song.patterns[ed.patternId];
        if (!p) continue;
        shape = shapeOf(p.parts);
        shapes.set(ed.patternId, shape);
      }
      if (moves) touched.add(ed.patternId);
      const part = partOf(shape, ed.trackId);
      if (ed.op === 'noteAdd' && ed.note) part.notes.set(String(ed.note.id), { start: Number(ed.note.start) || 0, length: Number(ed.note.length) || 1 });
      else if (ed.op === 'noteRemove') part.notes.delete(String(ed.noteId));
      else if (ed.op === 'noteSet' && ed.changes) {
        const n = part.notes.get(String(ed.noteId));
        if (n) {
          if (typeof ed.changes.start === 'number') n.start = ed.changes.start;
          if (typeof ed.changes.length === 'number') n.length = ed.changes.length;
        }
      } else if (ed.op === 'rowSet') {
        const steps = Number(ed.steps) || 0;
        if (steps > 0) part.rows.set(String(ed.pitch), steps); else part.rows.delete(String(ed.pitch));
      }
    }
  };
  walk(edits);
  /** @type {Edit[]} */
  const out = [];
  for (const pid of touched) {
    const shape = shapes.get(pid);
    if (!shape) continue;
    const want = fittedLength(shape);
    const isNew = added.has(pid);
    const old = isNew ? /** @type {number} */ (added.get(pid)) : song.patterns[pid].lengthSteps;
    if (want === old) continue;
    out.push({ op: 'patternSet', patternId: pid, key: 'lengthSteps', value: want });
    if (isNew) continue;
    // Blocks that were as long as the pattern follow it (up to the next block on their lane).
    for (const pl of Object.values(song.placements)) {
      if (pl.patternId !== pid || pl.lengthSteps !== old || placementOffset(pl) !== 0) continue;
      let room = MAX_SONG_STEPS - pl.startStep;
      for (const q of Object.values(song.placements)) {
        if (q.id !== pl.id && q.lane === pl.lane && q.startStep >= pl.startStep + pl.lengthSteps) room = Math.min(room, q.startStep - pl.startStep);
      }
      const len = Math.max(1, Math.min(want, room));
      if (len !== pl.lengthSteps) out.push({ op: 'placeSet', placementId: pl.id, changes: { lengthSteps: len } });
    }
  }
  return out;
}
