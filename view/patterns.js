// Patterns, read from the song. A pattern is one thing for the whole song and holds a part per
// instrument (song format 4). "Pattern N" is the N-th pattern of song.patternOrder, counted from 1;
// a pattern with a name of its own shows that name instead. Pure helpers (they only read the song),
// plus the small drawing helpers for the note pictures the sequencer and the playlist show.
//
// The picked pattern is the player's own (uiState.patternId, with its number uiState.pattern kept
// in step by appPatterns.js). The windows read one instrument's part of it with patternAt (a
// PartView: the part's notes and row lengths with the pattern's id and length).

import { STEPS_PER_BAR, TICKS_PER_STEP, DRUM_BASE_PITCH, rowLengthSteps, hasRowLength, placementPatternStep, partView, patternLabel, contentSteps } from '../song/song.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').PartView} Pattern */
/** @typedef {import('../song/song.js').Placement} Placement */
/** @typedef {import('../song/song.js').Note} Note */

/** Ticks in one beat (a quarter note) and in one bar. */
export const BEAT_TICKS = 4 * TICKS_PER_STEP;
export const BAR_TICKS = STEPS_PER_BAR * TICKS_PER_STEP;

/** Length (steps) a new pattern gets when nothing else says. */
export const DEFAULT_PATTERN_STEPS = STEPS_PER_BAR;

/** The pitch the steps of a synth's own line play when it has no notes yet (C4). */
export const STEP_PITCH = 60;
/** The longest a note may be and still count as a plain step (the widest step the grid offers, a 1/8 triplet). */
const PLAIN_MAX_TICKS = 32;
/** The thinnest band (px) an instrument gets in a pattern's picture before the bands are laid over each other. */
const MIN_BAND = 3;
/** The tallest a drum hit is drawn in a note picture (px). */
const MAX_HIT_H = 5;

/**
 * The id of the pattern at a pattern number (its place in the song's list, from 0), or ''.
 * @param {Song} song
 * @param {number} n
 * @returns {string}
 */
export function patternIdAt(song, n) {
  return song.patternOrder[n] || '';
}

/**
 * What a track plays in the pattern at a pattern number: a PartView (with empty notes when the
 * instrument has nothing in it yet), or null when there is no pattern at that number (or no such
 * track).
 * @param {Song} song
 * @param {string} trackId
 * @param {number} n
 * @returns {Pattern|null}
 */
export function patternAt(song, trackId, n) {
  const id = patternIdAt(song, n);
  return id ? partView(song, id, trackId) : null;
}

/**
 * What a pattern is called on screen: its own name, else "Pattern N" by its place in the list.
 * @param {Song} song
 * @param {string} patternId
 * @returns {string}  '' when the pattern is not in the song
 */
export function patternName(song, patternId) {
  return patternLabel(song, patternId);
}

/**
 * The colour of a pattern as a CSS value: its own (one of the track colours), or the default
 * pattern colour.
 * @param {{color: number}|null|undefined} pattern
 * @returns {string}  a var(--...) for stylesheets
 */
export function patternTint(pattern) {
  return 'var(' + patternToken(pattern) + ')';
}

/**
 * The same as a theme value name, for canvas code (W.token).
 * @param {{color: number}|null|undefined} pattern
 * @returns {string}
 */
export function patternToken(pattern) {
  return pattern && pattern.color >= 0 ? '--track-' + pattern.color : '--pattern-default';
}

/**
 * How many instruments have notes in a pattern (0 = an empty pattern).
 * @param {Song} song
 * @param {string} patternId
 * @returns {number}
 */
export function partsWithNotes(song, patternId) {
  const pattern = song.patterns[patternId];
  if (!pattern) return 0;
  let count = 0;
  for (const id of song.trackOrder) {
    const part = pattern.parts[id];
    if (part && Object.keys(part.notes).length) count++;
  }
  return count;
}

/**
 * How many blocks on the playlist play a pattern.
 * @param {Song} song
 * @param {string} patternId
 * @returns {number}
 */
export function blocksOf(song, patternId) {
  let n = 0;
  for (const p of Object.values(song.placements)) if (p.patternId === patternId) n++;
  return n;
}

/**
 * The length (steps) of the pattern at a number, or (when there is none) what the player chose
 * for it, or one bar.
 * @param {Song} song
 * @param {number} n
 * @param {Object<number, number>} chosen   uiState.patternLen
 * @returns {number}
 */
export function lengthAt(song, n, chosen) {
  const pattern = song.patterns[patternIdAt(song, n)];
  return (pattern && pattern.lengthSteps) || chosen[n] || DEFAULT_PATTERN_STEPS;
}

/**
 * Item 66: how many 16th steps the sequencer shows for the picked pattern: the pattern's own length
 * (what is in it, or set by hand, item 126; its notes past a length set by hand still show), or
 * more when the player asked to see more bars (uiState.seqShow). Steps past
 * the pattern's end are drawn fainter; a hit put there makes the pattern longer.
 * @param {Song} song
 * @param {{pattern: number, patternLen: Object<number, number>, seqShow?: number}} ui
 * @returns {number}
 */
export function shownStepsAt(song, ui) {
  const shown = Math.max(lengthAt(song, ui.pattern, ui.patternLen), Math.round(ui.seqShow || 0));
  // Item 126: a pattern set shorter by hand than its notes still shows them (past its end, fainter).
  const pattern = song.patterns[patternIdAt(song, ui.pattern)];
  return pattern && typeof pattern.fixedSteps === 'number' ? Math.max(shown, contentSteps(pattern)) : shown;
}

/**
 * What a synth's own line shows in the sequencer for a part: step buttons while the part holds
 * only plain steps (nothing, or notes of one pitch that are each no longer than a step), else a
 * small picture of its notes (it was written in the piano roll).
 * @param {{notes: Object<string, Note>}|null} part
 * @returns {{steps: boolean, pitch: number}}  pitch: the key the steps play
 */
export function synthLine(part) {
  let pitch = -1;
  if (part) {
    for (const n of Object.values(part.notes)) {
      if (pitch < 0) pitch = n.pitch;
      if (n.pitch !== pitch || n.length > PLAIN_MAX_TICKS) return { steps: false, pitch };
    }
  }
  return { steps: true, pitch: pitch < 0 ? STEP_PITCH : pitch };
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
 * The picked step row of the sequencer, on the selected instrument. A drum kit that is open: the
 * selected pad. A synth opened into step rows: the row picked last (else its first row). A synth
 * that is not opened: its own line, while that shows steps. The lane under the grid and the row
 * shortcuts work on it.
 * @param {Song} song
 * @param {{selectedTrack: string, pattern: number, pad: Object<string, number>, seqKitOpen: Set<string>,
 *          seqOpen: Set<string>, seqRows: Object<string, number[]>, seqPitch: Object<string, number>}} ui
 * @returns {{trackId: string, pitch: number}|null}
 */
export function pickedRow(song, ui) {
  const t = song.tracks[ui.selectedTrack];
  if (!t) return null;
  if (t.kind === 'drums') return ui.seqKitOpen.has(t.id) ? { trackId: t.id, pitch: DRUM_BASE_PITCH + (ui.pad[t.id] || 0) } : null;
  if (!ui.seqOpen.has(t.id)) {
    const line = synthLine(patternAt(song, t.id, ui.pattern));
    return line.steps ? { trackId: t.id, pitch: line.pitch } : null;
  }
  const rows = synthRows(song, ui, t.id);
  if (!rows.length) return null;
  const want = ui.seqPitch[t.id];
  return { trackId: t.id, pitch: rows.includes(want) ? want : rows[0] };
}

/**
 * A pattern's notes by pitch, each list in time order, for drawing the step rows.
 * @param {Pattern|null} pattern
 * @returns {Map<number, Note[]>}
 */
export function notesByPitch(pattern) {
  /** @type {Map<number, Note[]>} */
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
 * @param {number} steps    how many 16th steps the pattern shows
 * @returns {{ticks: number, looped: boolean}}  looped: the row has a loop length shorter than what is shown
 */
export function rowExtent(pattern, pitch, steps) {
  const own = pattern ? rowLengthSteps(pattern, pitch) : steps;
  const looped = !!pattern && hasRowLength(pattern, pitch) && own < Math.min(steps, pattern.lengthSteps);
  return { ticks: (looped ? own : steps) * TICKS_PER_STEP, looped };
}

/**
 * The patterns the picked blocks of the playlist may play instead: every pattern of the song, in
 * the song's order (any pattern can sit on any lane). Null when nothing is picked.
 * @param {Song} song
 * @param {Set<string>} picked   placement ids
 * @returns {{ids: string[], names: string[]}|null}
 */
export function blockPatternChoices(song, picked) {
  let any = false;
  for (const id of picked) if (song.placements[id]) { any = true; break; }
  if (!any) return null;
  const ids = song.patternOrder.filter((id) => !!song.patterns[id]);
  return { ids, names: ids.map((id) => patternName(song, id)) };
}

/**
 * Where inside a pattern the music is right now, from the sound thread's meter: in Pattern mode
 * while that pattern is the one looping, in Song mode while a block of it lies under the song
 * position. Null while the pattern is not sounding.
 * @param {Song} song
 * @param {import('../engine/messages.js').Meter|null} m
 * @param {string} patternId
 * @returns {number|null}  16th steps from the pattern's start, with fractions
 */
export function playingStep(song, m, patternId) {
  const pat = patternId ? song.patterns[patternId] : null;
  if (!m || !m.playing || !pat) return null;
  const len = Math.max(1, pat.lengthSteps);
  if (m.mode === 'song') {
    for (const p of Object.values(song.placements)) {
      if (p.patternId !== patternId || m.step < p.startStep || m.step >= p.startStep + p.lengthSteps) continue;
      // A block trimmed from the left starts part way into its pattern (its offsetSteps).
      return placementPatternStep(p, len, m.step);
    }
    return null;
  }
  const l = m.pattern;
  if (!l || !l.on || l.patternId !== patternId) return null;
  return (((m.step - l.atStep) % len) + len) % len;
}

/**
 * Which pattern a track is playing right now and where inside it, from the sound thread's
 * meter: in Song mode the first block under the song position whose pattern has a part for the
 * track, in Pattern mode the pattern that is looping. (The drum panel lights its pads with it.)
 * @param {Song} song
 * @param {import('../engine/messages.js').Meter|null} m
 * @param {string} trackId
 * @returns {{pattern: Pattern, step: number}|null}
 */
export function playingPattern(song, m, trackId) {
  if (!m || !m.playing || !song.tracks[trackId]) return null;
  if (m.mode === 'song') {
    for (const p of Object.values(song.placements)) {
      if (m.step < p.startStep || m.step >= p.startStep + p.lengthSteps) continue;
      const whole = song.patterns[p.patternId];
      if (!whole || !whole.parts[trackId]) continue;
      const pat = partView(song, p.patternId, trackId);
      // A block trimmed from the left starts part way into its pattern (its offsetSteps).
      return pat ? { pattern: pat, step: placementPatternStep(p, pat.lengthSteps, m.step) } : null;
    }
    return null;
  }
  const l = m.pattern;
  if (!l || !l.on || !l.patternId) return null;
  const pat = partView(song, l.patternId, trackId);
  if (!pat) return null;
  const len = pat.lengthSteps;
  return { pattern: pat, step: (((m.step - l.atStep) % len) + len) % len };
}

/**
 * Draws a small picture of one instrument's notes into a box: drums as marks on a line per drum
 * that is hit, synths as short bars between the lowest and highest note.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{notes: Object<string, Note>}} pattern   a part, or a PartView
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
    // One line per drum that is hit (not per drum of the kit), so a beat on three drums fills
    // the box with three clear lines instead of three thin ones among nine empty.
    const used = [...new Set(notes.map((n) => n.pitch))].sort((a, b) => a - b);
    const rows = Math.max(1, Math.min(Math.max(1, pads), used.length));
    const rh = Math.min(MAX_HIT_H, box.h / rows);
    const top = box.y + (box.h - rh * rows) / 2;
    const w = Math.max(1.5, Math.min(3, TICKS_PER_STEP * perTick * 0.6));
    for (const n of notes) {
      const x = box.x + n.start * perTick;
      if (x > box.x + box.w) continue;
      ctx.fillRect(x, top + used.indexOf(n.pitch) * rh, w, Math.max(1, rh - (rh >= 3 ? 1 : 0.5)));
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
  const thick = Math.max(1.5, Math.min(rh, 3));
  for (const n of notes) {
    const x = box.x + n.start * perTick;
    if (x > box.x + box.w) continue;
    const w = Math.max(1.5, Math.min(box.x + box.w - x, n.length * perTick - 0.5));
    const y = box.y + (top - n.pitch - 0.5) * rh;
    ctx.fillRect(x, Math.max(box.y, Math.min(box.y + box.h - thick, y)), w, thick);
  }
}

/**
 * Draws a small picture of everything a pattern holds: every instrument that has notes in it, in
 * the song's order, each in its own colour. Each instrument gets a band of its own, one under the
 * other (drums as hits, synths as their notes); when the box is too low for that, the instruments
 * are laid over each other instead.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Song} song
 * @param {import('../song/song.js').Pattern} pattern
 * @param {{x: number, y: number, w: number, h: number}} box
 * @param {number} steps      how many steps the box's width stands for
 * @param {(trackColor: number) => string} colorOf   an instrument's colour (0..11) as a canvas colour
 * @param {number} pads       pad count (drums)
 * @returns {number} how many instruments were drawn (0 = the pattern is empty)
 */
export function drawPatternPicture(ctx, song, pattern, box, steps, colorOf, pads) {
  /** @type {string[]} */
  const ids = [];
  for (const id of song.trackOrder) {
    const part = pattern.parts[id];
    if (part && Object.keys(part.notes).length) ids.push(id);
  }
  if (!ids.length) return 0;
  const bandH = box.h / ids.length;
  const banded = bandH >= MIN_BAND;
  ids.forEach((id, i) => {
    const t = song.tracks[id];
    const band = banded ? { x: box.x, y: box.y + i * bandH, w: box.w, h: Math.max(1, bandH - (ids.length > 1 ? 1 : 0)) } : box;
    drawNotesPicture(ctx, pattern.parts[id], band, steps, colorOf(t.color), t.kind === 'drums', pads);
  });
  return ids.length;
}

/**
 * The row at the top of the piano roll: the highest pitch shown (a synth track) or the first pad
 * shown (a drum track), kept in range so the last row can always be scrolled to and no empty
 * room shows past the first or the last row.
 * A synth's roll that was asked to show a span of keys (roll.fit, set when a pattern is opened)
 * puts that span in the middle of the rows there really are on screen.
 * @param {{scrollY: number, drumTop: number, rowH: number, fit?: {lo: number, hi: number}|null}} roll   uiState.roll
 * @param {boolean} drums
 * @param {number} pads      how many pads a drum track has
 * @param {number} areaH     CSS px of the note rows on screen
 * @returns {number}
 */
export function rollTopRow(roll, drums, pads, areaH) {
  const rows = Math.max(1, Math.floor(areaH / Math.max(1, Math.round(roll.rowH))));
  if (drums) return Math.max(0, Math.min(Math.max(0, pads - rows), Math.round(roll.drumTop)));
  let top = Math.round(roll.scrollY);
  if (roll.fit) {
    // The highest key a few rows under the top; when the whole span fits, it sits in the middle.
    const spare = rows - (roll.fit.hi - roll.fit.lo + 1);
    top = roll.fit.hi + (spare > 0 ? Math.max(2, Math.floor(spare / 2)) : 2);
  }
  return Math.max(Math.min(127, rows - 1), Math.min(127, top));
}
