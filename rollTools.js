// The piano roll's note tools as plain sums: each takes notes of one pattern and gives back the
// edits that do the job (noteSet, noteAdd, noteRemove: edits that exist), and which notes should
// be the picked ones afterwards. Nothing here touches the song, the screen or the sound;
// appRoll.js sends what comes back as one batch, so each use of a tool is one undo step.

import { ROLL_MIN_NOTE } from './uiState.js';
import { noteValues } from './song/song.js';

/** @typedef {import('./song/song.js').Note} Note */
/** @typedef {import('./song/song.js').Edit} Edit */

/**
 * What a tool gives back.
 * @typedef {Object} ToolResult
 * @property {Edit[]} edits
 * @property {string[]|null} select   the notes to pick afterwards, or null to leave the picked ones as they are
 */

/** Notes that start within this many ticks of each other are one chord (a 32nd note). */
const CHORD_TICKS = 12;

/**
 * A noteSet for the fields that really change, or null when none does.
 * @param {string} patternId
 * @param {Note} n
 * @param {Object<string, number>} want
 * @returns {Edit|null}
 */
function setNote(patternId, n, want) {
  /** @type {Object<string, number>} */
  const changes = {};
  for (const [k, v] of Object.entries(want)) if (/** @type {any} */ (n)[k] !== v) changes[k] = v;
  return Object.keys(changes).length ? { op: 'noteSet', patternId, noteId: n.id, changes } : null;
}

/**
 * The notes in time order, then low to high.
 * @param {Note[]} notes
 * @returns {Note[]}
 */
function inOrder(notes) {
  return notes.slice().sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

/**
 * The notes as chords: notes that start together (within a 32nd of the first) are one group.
 * Each group is low to high.
 * @param {Note[]} notes
 * @returns {Note[][]}
 */
export function chordGroups(notes) {
  /** @type {Note[][]} */
  const groups = [];
  for (const n of inOrder(notes)) {
    const g = groups[groups.length - 1];
    if (g && n.start - g[0].start <= CHORD_TICKS) g.push(n);
    else groups.push([n]);
  }
  for (const g of groups) g.sort((a, b) => a.pitch - b.pitch);
  return groups;
}

/**
 * Quantize: every start goes to the nearest grid line. With `ends`, every end does too (a note
 * is never left shorter than one grid step); without, lengths stay as they are.
 * @param {string} patternId
 * @param {Note[]} notes
 * @param {number} grid    ticks
 * @param {boolean} ends
 * @returns {ToolResult}
 */
export function quantize(patternId, notes, grid, ends) {
  /** @type {Edit[]} */
  const edits = [];
  for (const n of notes) {
    const start = Math.max(0, Math.round(n.start / grid) * grid);
    let length = n.length;
    if (ends) {
      const end = Math.round((n.start + n.length) / grid) * grid;
      length = end - start >= 1 ? end - start : grid;
    }
    const e = setNote(patternId, n, { start, length });
    if (e) edits.push(e);
  }
  return { edits, select: null };
}

/**
 * Legato: every note is held until the next one starts (notes that start together count as one;
 * the last ones keep their length).
 * @param {string} patternId
 * @param {Note[]} notes
 * @returns {ToolResult}
 */
export function legato(patternId, notes) {
  const starts = [...new Set(notes.map((n) => n.start))].sort((a, b) => a - b);
  /** @type {Edit[]} */
  const edits = [];
  for (const n of notes) {
    const next = starts.find((s) => s > n.start);
    if (next === undefined) continue;
    const e = setNote(patternId, n, { length: next - n.start });
    if (e) edits.push(e);
  }
  return { edits, select: null };
}

/**
 * Flip in time: the notes play back to front inside the stretch they cover.
 * @param {string} patternId
 * @param {Note[]} notes
 * @returns {ToolResult}
 */
export function flipTime(patternId, notes) {
  if (!notes.length) return { edits: [], select: null };
  const lo = Math.min(...notes.map((n) => n.start));
  const hi = Math.max(...notes.map((n) => n.start + n.length));
  /** @type {Edit[]} */
  const edits = [];
  for (const n of notes) {
    const e = setNote(patternId, n, { start: lo + hi - (n.start + n.length) });
    if (e) edits.push(e);
  }
  return { edits, select: null };
}

/**
 * Flip in pitch: the notes turn upside down between their lowest and highest row.
 * @param {string} patternId
 * @param {Note[]} notes
 * @returns {ToolResult}
 */
export function flipPitch(patternId, notes) {
  if (!notes.length) return { edits: [], select: null };
  const lo = Math.min(...notes.map((n) => n.pitch));
  const hi = Math.max(...notes.map((n) => n.pitch));
  /** @type {Edit[]} */
  const edits = [];
  for (const n of notes) {
    const e = setNote(patternId, n, { pitch: lo + hi - n.pitch });
    if (e) edits.push(e);
  }
  return { edits, select: null };
}

/**
 * Chop: every note longer than one grid step is cut into pieces one grid step long, counted from
 * where the note starts. A last piece too short to be a note stays with the piece before it.
 * @param {string} patternId
 * @param {Note[]} notes
 * @param {number} grid          ticks
 * @param {() => string} newId
 * @returns {ToolResult}  select: every piece
 */
export function chop(patternId, notes, grid, newId) {
  /** @type {Edit[]} */
  const edits = [];
  /** @type {string[]} */
  const select = [];
  for (const n of notes) {
    select.push(n.id);
    if (n.length <= grid) continue;
    /** @type {number[]} */
    const cuts = [];
    for (let at = grid; at < n.length; at += grid) if (n.length - at >= ROLL_MIN_NOTE) cuts.push(at);
    if (!cuts.length) continue;
    edits.push({ op: 'noteSet', patternId, noteId: n.id, changes: { length: cuts[0] } });
    for (let i = 0; i < cuts.length; i++) {
      const id = newId();
      const end = i + 1 < cuts.length ? cuts[i + 1] : n.length;
      edits.push({ op: 'noteAdd', patternId, note: Object.assign({ id, start: n.start + cuts[i], length: end - cuts[i], pitch: n.pitch, vel: n.vel }, noteValues(n)) });
      select.push(id);
    }
  }
  return { edits, select };
}

/**
 * Glue: the notes of one pitch become one note, from where the first starts to where the last
 * ends. A pitch with a single note is left alone.
 * @param {string} patternId
 * @param {Note[]} notes
 * @returns {ToolResult}  select: the notes that are left
 */
export function glue(patternId, notes) {
  /** @type {Map<number, Note[]>} */
  const rows = new Map();
  for (const n of inOrder(notes)) {
    const row = rows.get(n.pitch);
    if (row) row.push(n); else rows.set(n.pitch, [n]);
  }
  /** @type {Edit[]} */
  const edits = [];
  /** @type {string[]} */
  const select = [];
  for (const row of rows.values()) {
    select.push(row[0].id);
    if (row.length < 2) continue;
    const end = Math.max(...row.map((n) => n.start + n.length));
    const e = setNote(patternId, row[0], { length: end - row[0].start });
    if (e) edits.push(e);
    for (let i = 1; i < row.length; i++) edits.push({ op: 'noteRemove', patternId, noteId: row[i].id });
  }
  return { edits, select };
}

/**
 * Strum: the notes of each chord start one after another instead of together, `amount` ticks
 * apart, from the lowest up (or from the highest down). Where they end stays as it was.
 * @param {string} patternId
 * @param {Note[]} notes
 * @param {number} amount   ticks between two notes of a chord
 * @param {boolean} down    highest note first
 * @returns {ToolResult}
 */
export function strum(patternId, notes, amount, down) {
  /** @type {Edit[]} */
  const edits = [];
  for (const g of chordGroups(notes)) {
    if (g.length < 2) continue;
    const first = g[0].start;
    const order = down ? g.slice().reverse() : g;
    order.forEach((n, i) => {
      const end = n.start + n.length;
      const start = Math.min(first + i * amount, end - ROLL_MIN_NOTE);
      const e = setNote(patternId, n, { start: Math.max(0, start), length: end - Math.max(0, start) });
      if (e) edits.push(e);
    });
  }
  return { edits, select: null };
}

/**
 * Arpeggiate: each chord becomes a run of single notes, one per `step`, for as long as the chord
 * lasted, through its notes in the order asked (and the same notes again higher, for more octaves).
 * @param {string} patternId
 * @param {Note[]} notes
 * @param {number} step          ticks from one note of the run to the next
 * @param {'up'|'down'|'updown'} dir
 * @param {number} octaves       1..3
 * @param {number} top           the highest pitch allowed
 * @param {() => string} newId
 * @returns {ToolResult}  select: the notes of the runs
 */
export function arpeggiate(patternId, notes, step, dir, octaves, top, newId) {
  /** @type {Edit[]} */
  const edits = [];
  /** @type {string[]} */
  const select = [];
  for (const g of chordGroups(notes)) {
    /** @type {{pitch: number, vel: number}[]} */
    const up = [];
    for (let o = 0; o < octaves; o++) {
      for (const n of g) {
        const pitch = n.pitch + 12 * o;
        if (pitch <= top && !up.some((u) => u.pitch === pitch)) up.push({ pitch, vel: n.vel });
      }
    }
    up.sort((a, b) => a.pitch - b.pitch);
    // One note alone is not a chord: left as it is.
    if (up.length < 2) { for (const n of g) select.push(n.id); continue; }
    const downward = up.slice().reverse();
    const run = dir === 'down' ? downward : dir === 'updown' ? up.concat(downward.slice(1, -1)) : up;
    const start = g[0].start;
    const end = Math.max(...g.map((n) => n.start + n.length));
    for (const n of g) edits.push({ op: 'noteRemove', patternId, noteId: n.id });
    for (let k = 0, at = start; at < end; k++, at += step) {
      const length = Math.min(step, end - at);
      if (k > 0 && length < ROLL_MIN_NOTE) break;
      const id = newId();
      const tone = run[k % run.length];
      edits.push({ op: 'noteAdd', patternId, note: { id, start: at, length, pitch: tone.pitch, vel: tone.vel } });
      select.push(id);
    }
  }
  return { edits, select };
}
