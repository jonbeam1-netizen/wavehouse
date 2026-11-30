// Pattern numbers, read from the song. "Pattern N" is slot N - 1 of every track (track.slots), so a
// pattern number is just a slot index shown counted from 1. Each track has its own pattern there,
// or none yet. Pure helpers (they only read the song), plus one small drawing helper for the
// note pictures the sequencer and the playlist show.

import { STEPS_PER_BAR, TICKS_PER_STEP, DRUM_BASE_PITCH } from '../song/song.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Pattern} Pattern */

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

/**
 * The picked pad row of the sequencer: the selected pad of the selected drum track, while its pads
 * are open (not folded). The lane under the grid and the row shortcuts work on it.
 * @param {Song} song
 * @param {{selectedTrack: string, pad: Object<string, number>, seqFolded: Set<string>}} ui
 * @returns {{trackId: string, pad: number}|null}
 */
export function pickedRow(song, ui) {
  const t = song.tracks[ui.selectedTrack];
  if (!t || t.kind !== 'drums' || ui.seqFolded.has(t.id)) return null;
  return { trackId: t.id, pad: ui.pad[t.id] || 0 };
}

/**
 * A drum pattern's hits by pad and step, for drawing the step rows: pad -> step -> the loudest
 * velocity there. Hits at or past `steps` are not in it; they are counted in `hidden` (by pad).
 * @param {Pattern|null} pattern
 * @param {number} steps   how many steps are shown
 * @returns {{rows: Map<number, Map<number, number>>, hidden: Map<number, number>, hiddenTotal: number}}
 */
export function padHits(pattern, steps) {
  /** @type {Map<number, Map<number, number>>} */
  const rows = new Map();
  /** @type {Map<number, number>} */
  const hidden = new Map();
  let hiddenTotal = 0;
  if (pattern) {
    for (const n of Object.values(pattern.notes)) {
      const pad = n.pitch - DRUM_BASE_PITCH;
      const step = Math.floor(n.start / TICKS_PER_STEP);
      if (step >= steps) { hidden.set(pad, (hidden.get(pad) || 0) + 1); hiddenTotal++; continue; }
      let row = rows.get(pad);
      if (!row) { row = new Map(); rows.set(pad, row); }
      row.set(step, Math.max(row.get(step) || 0, n.vel));
    }
  }
  return { rows, hidden, hiddenTotal };
}

/**
 * How many of a pattern's notes start at or past the end of the shown steps (kept in the song,
 * not shown and not played until the pattern is made longer again).
 * @param {Pattern|null} pattern
 * @param {number} steps
 * @returns {number}
 */
export function hiddenNotes(pattern, steps) {
  if (!pattern) return 0;
  let n = 0;
  for (const note of Object.values(pattern.notes)) if (Math.floor(note.start / TICKS_PER_STEP) >= steps) n++;
  return n;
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
      return pat ? { pattern: pat, step: (m.step - p.startStep) % pat.lengthSteps } : null;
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
