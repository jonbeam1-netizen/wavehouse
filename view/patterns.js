// Pattern numbers, read from the song. "Pattern N" is slot N - 1 of every track (track.slots), so a
// pattern number is just a slot index shown counted from 1. Each track has its own pattern there,
// or none yet. Pure helpers (they only read the song), plus one small drawing helper for the
// note pictures the sequencer and the playlist show.

import { STEPS_PER_BAR, TICKS_PER_STEP, DRUM_BASE_PITCH, rowLengthSteps, hasRowLength, placementPatternStep } from '../song/song.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Pattern} Pattern */

/** Ticks in one beat (a quarter note) and in one bar. */
export const BEAT_TICKS = 4 * TICKS_PER_STEP;
export const BAR_TICKS = STEPS_PER_BAR * TICKS_PER_STEP;

/** Length (steps) a new pattern gets when nothing else says. */
export const DEFAULT_PATTERN_STEPS = STEPS_PER_BAR;

/**
 * The pattern a track has at a pattern number, or null.
 * @param {Song} song
 * @param {string} trackId
 * @param {number} slot
 * @returns {Pattern|null}
 */
export function patternAt(song, trackId, slot) {
  const t = song.tracks[trackId];
  if (!t) return null;
  const id = t.slots[slot];
  return id ? song.patterns[id] || null : null;
}

/**
 * How many tracks have notes at this pattern number.
 * @param {Song} song
 * @param {number} slot
 * @returns {number}
 */
export function tracksWithNotes(song, slot) {
  let n = 0;
  for (const id of song.trackOrder) {
    const p = patternAt(song, id, slot);
    if (p && Object.keys(p.notes).length) n++;
  }
  return n;
}

/**
 * The highest pattern number used by any track, plus one (0 when none).
 * @param {Song} song
 * @returns {number}
 */
export function slotsUsed(song) {
  let n = 0;
  for (const id of song.trackOrder) n = Math.max(n, song.tracks[id].slots.length);
  return n;
}

/**
 * The length (steps) of a pattern number: the longest pattern there, or what the player chose for
 * new patterns there, or one bar.
 * @param {Song} song
 * @param {number} slot
 * @param {Object<number, number>} chosen   uiState.patternLen
 * @returns {number}
 */
export function lengthAt(song, slot, chosen) {
  let len = 0;
  for (const id of song.trackOrder) {
    const p = patternAt(song, id, slot);
    if (p) len = Math.max(len, p.lengthSteps);
  }
  return len || chosen[slot] || DEFAULT_PATTERN_STEPS;
}

/** Note names, for the step rows of a synth track. */
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/**
 * A pitch as a note name: 60 -> "C4".
 * @param {number} pitch
 * @returns {string}
 */
export function noteName(pitch) {
  return NOTE_NAMES[((pitch % 12) + 12) % 12] + (Math.floor(pitch / 12) - 1);
}

/**
 * The step rows a synth track shows at a pattern number when it is opened in the sequencer: one
 * for every pitch its pattern uses, plus the rows the player added by hand, highest first.
 * @param {Song} song
 * @param {{pattern: number, seqRows: Object<string, number[]>}} ui
 * @param {string} trackId
 * @returns {number[]} pitches
 */
export function synthRows(song, ui, trackId) {
  const set = new Set(ui.seqRows[trackId] || []);
  const p = patternAt(song, trackId, ui.pattern);
  if (p) for (const n of Object.values(p.notes)) set.add(n.pitch);
  return [...set].sort((x, y) => y - x);
}

/**
 * The pitch a synth track's "add row" line offers: the one the player set there, else the first
 * free key above its highest row (C4 for a track with no rows).
 * @param {Song} song
 * @param {{pattern: number, seqRows: Object<string, number[]>, seqAddPitch: Object<string, number>}} ui
 * @param {string} trackId
 * @returns {number}
 */
export function addRowPitch(song, ui, trackId) {
  const rows = synthRows(song, ui, trackId);
  const set = ui.seqAddPitch[trackId];
  if (typeof set === 'number' && !rows.includes(set)) return set;
  let p = rows.length ? rows[0] + 1 : 60;
  while (p <= 127 && rows.includes(p)) p++;
  return Math.min(127, p);
}

/**
 * The picked step row of the sequencer: on the selected track, while its rows are open. For a
 * drum track it is the selected pad; for a synth track the row picked last (else its first row).
 * The lane under the grid and the row shortcuts work on it.
 * @param {Song} song
 * @param {{selectedTrack: string, pattern: number, pad: Object<string, number>, seqFolded: Set<string>,
 *          seqOpen: Set<string>, seqRows: Object<string, number[]>, seqPitch: Object<string, number>}} ui
 * @returns {{trackId: string, pitch: number}|null}
 */
export function pickedRow(song, ui) {
  const t = song.tracks[ui.selectedTrack];
  if (!t) return null;
  if (t.kind === 'drums') return ui.seqFolded.has(t.id) ? null : { trackId: t.id, pitch: DRUM_BASE_PITCH + (ui.pad[t.id] || 0) };
  if (!ui.seqOpen.has(t.id)) return null;
  const rows = synthRows(song, ui, t.id);
  if (!rows.length) return null;
  const want = ui.seqPitch[t.id];
  return { trackId: t.id, pitch: rows.includes(want) ? want : rows[0] };
}

/**
 * A pattern's notes by pitch, each list in time order, for drawing the step rows.
 * @param {Pattern|null} pattern
 * @returns {Map<number, import('../song/song.js').Note[]>}
 */
export function notesByPitch(pattern) {
  /** @type {Map<number, import('../song/song.js').Note[]>} */
  const rows = new Map();
  if (pattern) {
    for (const n of Object.values(pattern.notes)) {
      let row = rows.get(n.pitch);
      if (!row) { row = []; rows.set(n.pitch, row); }
      row.push(n);
    }
    for (const row of rows.values()) row.sort((x, y) => x.start - y.start);
  }
  return rows;
}

/**
 * How many ticks of a row are its own: up to the end of the shown steps, or up to the row's own
 * loop length when it has a shorter one. Notes at or past this are kept in the song, but neither
 * shown as real steps nor played.
 * @param {Pattern|null} pattern
 * @param {number} pitch
 * @param {number} steps    how many 16th steps the pattern number shows
 * @returns {{ticks: number, looped: boolean}}  looped: the row has a loop length shorter than what is shown
 */
export function rowExtent(pattern, pitch, steps) {
  const own = pattern ? rowLengthSteps(pattern, pitch) : steps;
  const looped = !!pattern && hasRowLength(pattern, pitch) && own < Math.min(steps, pattern.lengthSteps);
  return { ticks: (looped ? own : steps) * TICKS_PER_STEP, looped };
}

/**
 * The patterns the picked blocks of the playlist may play instead: the patterns of their track
 * that have a pattern number, in number order. Null when nothing is picked or the picked blocks
 * are on more than one track.
 * @param {Song} song
 * @param {Set<string>} picked   placement ids
 * @returns {{trackId: string, ids: string[], numbers: number[]}|null}  numbers: each pattern's number, counted from 0
 */
export function blockPatternChoices(song, picked) {
  let trackId = '';
  for (const id of picked) {
    const p = song.placements[id];
    if (!p) continue;
    if (trackId && p.trackId !== trackId) return null;
    trackId = p.trackId;
  }
  const t = trackId ? song.tracks[trackId] : null;
  if (!t) return null;
  /** @type {string[]} */
  const ids = [];
  /** @type {number[]} */
  const numbers = [];
  t.slots.forEach((id, n) => { if (id && song.patterns[id]) { ids.push(id); numbers.push(n); } });
  return { trackId, ids, numbers };
}

/**
 * Which pattern of a track is playing right now and where inside it, from the sound thread's
 * meter: in Song mode the block under the song position, in Pattern (jam) mode the launched clip.
 * @param {Song} song
 * @param {import('../engine/messages.js').Meter|null} m
 * @param {string} trackId
 * @returns {{pattern: Pattern, step: number}|null}
 */
export function playingPattern(song, m, trackId) {
  if (!m || !m.playing || !song.tracks[trackId]) return null;
  if (m.mode === 'song') {
    for (const p of Object.values(song.placements)) {
      if (p.trackId !== trackId || m.step < p.startStep || m.step >= p.startStep + p.lengthSteps) continue;
      const pat = song.patterns[p.patternId];
      // A block trimmed from the left starts part way into its pattern (its offsetSteps).
      return pat ? { pattern: pat, step: placementPatternStep(p, pat.lengthSteps, m.step) } : null;
    }
    return null;
  }
  const l = m.launched && m.launched[trackId];
  if (!l || !l.on || !l.patternId) return null;
  const pat = song.patterns[l.patternId];
  if (!pat) return null;
  const len = pat.lengthSteps;
  return { pattern: pat, step: (((m.step - l.atStep) % len) + len) % len };
}

/**
 * Draws a small picture of a pattern's notes into a box: drums as dots per pad, synths as short
 * bars between the lowest and highest note.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Pattern} pattern
 * @param {{x: number, y: number, w: number, h: number}} box
 * @param {number} steps      how many steps the box's width stands for
 * @param {string} color
 * @param {boolean} drums
 * @param {number} pads       pad count (drums)
 * @returns {void}
 */
export function drawNotesPicture(ctx, pattern, box, steps, color, drums, pads) {
  const notes = Object.values(pattern.notes);
  if (!notes.length) return;
  const perTick = box.w / (steps * TICKS_PER_STEP);
  ctx.fillStyle = color;
  if (drums) {
    const rows = Math.max(1, pads);
    const rh = box.h / rows;
    for (const n of notes) {
      const x = box.x + n.start * perTick;
      if (x > box.x + box.w) continue;
      const y = box.y + (n.pitch - DRUM_BASE_PITCH) * rh;
      ctx.fillRect(x, y, Math.max(1.5, Math.min(3, TICKS_PER_STEP * perTick * 0.6)), Math.max(1, rh - 0.5));
    }
    return;
  }
  let lo = 127;
  let hi = 0;
  for (const n of notes) { lo = Math.min(lo, n.pitch); hi = Math.max(hi, n.pitch); }
  const span = Math.max(12, hi - lo + 1);
  const mid = (lo + hi) / 2;
  const top = mid + span / 2;
  const rh = Math.max(1, box.h / span);
  for (const n of notes) {
    const x = box.x + n.start * perTick;
    if (x > box.x + box.w) continue;
    const w = Math.max(1.5, Math.min(box.x + box.w - x, n.length * perTick - 0.5));
    const y = box.y + (top - n.pitch - 0.5) * rh;
    ctx.fillRect(x, Math.max(box.y, y), w, Math.max(1.5, Math.min(rh, 3)));
  }
}

/**
 * The row at the top of the piano roll: the highest pitch shown (a synth track) or the first pad
 * shown (a drum track), kept in range so the last row can always be scrolled to and no empty
 * room shows past the first or the last row.
 * @param {{scrollY: number, drumTop: number, rowH: number}} roll   uiState.roll
 * @param {boolean} drums
 * @param {number} pads      how many pads a drum track has
 * @param {number} areaH     CSS px of the note rows on screen
 * @returns {number}
 */
export function rollTopRow(roll, drums, pads, areaH) {
  const rows = Math.max(1, Math.floor(areaH / Math.max(1, Math.round(roll.rowH))));
  if (drums) return Math.max(0, Math.min(Math.max(0, pads - rows), Math.round(roll.drumTop)));
  return Math.max(Math.min(127, rows - 1), Math.min(127, Math.round(roll.scrollY)));
}
