// Recording what you play (item 57 A), the plain maths: where a note played live lands in the
// picked pattern, snapped or not, and how long it is. Pure functions with no clock and no device,
// so the song check proves them (tools/songcheck, group "Recording"). appRecord.js uses them.
//
// The sound thread says where in the song a note was heard (song steps, with fractions; see
// engine/messages.js MSG_NOTE_AT). From that:
//   - swing is taken back out (song/song.js unswingPosition), so a note played on a swung off 16th
//     is written on the off 16th, where the sequencer plays it at that same moment;
//   - Pattern mode: the place counts from the pattern's start (the step its first pass is lined up
//     to, session.patternAt), round the pattern's loop, so every pass adds into the same pattern;
//   - Song mode: the place inside a block of the picked pattern under the play marker (the block's
//     offset counts); with no such block, the song position round the pattern's loop;
//   - a note played a little before a counted-in start (up to EARLY_STEPS) lands on the start.

import { swingDelaySteps, unswingPosition, placementPatternStep, placeStart, placeEnd, TICKS_PER_STEP, isTrackKind } from './song/song.js';

/** @typedef {import('./song/song.js').Song} Song */
/** @typedef {import('./song/song.js').Defs} Defs */

/** How early (steps) a note may come before a counted-in start and still be taken as on the start. */
export const EARLY_STEPS = 2;

/** The shortest recorded note, in ticks (a quick tap still shows in the piano roll). */
export const MIN_TICKS = 6;

/**
 * @typedef {Object} PlayedAt   where the music was when a note was played
 * @property {string} mode        'pattern' | 'song'
 * @property {number} patternAt   pattern mode: the song step the pattern's first pass is lined up to
 * @property {number} startStep   where the play started (a note before it, from the count-in, is early)
 * @property {{on: boolean, startStep: number, endStep: number}|null} [loop]   song mode: the session's
 *           loop (a note inside it is never early, even before the start: the loop went round)
 */

/**
 * The song step a note belongs to, or NaN when it came too early (in the count-in, more than
 * EARLY_STEPS before the start).
 * @param {number} step       as the sound thread heard it
 * @param {PlayedAt} at
 * @returns {number}
 */
export function takeStep(step, at) {
  if (!Number.isFinite(step)) return NaN;
  if (step >= at.startStep) return step;
  const loop = at.mode === 'song' ? at.loop : null;
  if (loop && loop.on && step >= loop.startStep && step < loop.endStep) return step;
  return at.startStep - step <= EARLY_STEPS ? at.startStep : NaN;
}

/**
 * Where a note heard at a song step lands in a pattern, in ticks from the pattern's start
 * (0 up to, not including, the pattern's length), or NaN when there is no such pattern.
 * @param {Song} song
 * @param {Defs} defs
 * @param {string} trackId     the instrument (its swing counts)
 * @param {string} patternId   the picked pattern
 * @param {number} step        song steps, as heard (from takeStep)
 * @param {PlayedAt} at
 * @returns {number}
 */
export function patternTick(song, defs, trackId, patternId, step, at) {
  const pattern = song.patterns[patternId];
  if (!pattern || !Number.isFinite(step)) return NaN;
  const len = pattern.lengthSteps;
  if (!(len > 0)) return NaN;
  const straight = song.tracks[trackId] ? unswingPosition(step, swingDelaySteps(song, trackId, defs)) : step;
  let rel = straight;
  if (at.mode === 'pattern') rel = straight - at.patternAt;
  else {
    for (const id of Object.keys(song.placements)) {
      const pl = song.placements[id];
      if (pl.patternId === patternId && straight >= placeStart(pl) && straight < placeEnd(pl)) {
        rel = placementPatternStep(pl, len, straight);
        break;
      }
    }
  }
  const inLoop = ((rel % len) + len) % len;
  return inLoop * TICKS_PER_STEP;
}

/**
 * A tick put on the grid (the nearest line), kept inside the pattern: a note snapped onto the
 * pattern's end goes to its start (the next pass begins there).
 * @param {number} tick
 * @param {number} grid        ticks (1 or less = no snapping)
 * @param {number} lenTicks    the pattern's length in ticks
 * @returns {number} whole ticks
 */
export function snapTick(tick, grid, lenTicks) {
  let t = grid > 1 ? Math.round(tick / grid) * grid : Math.round(tick);
  if (lenTicks > 0) t = ((t % lenTicks) + lenTicks) % lenTicks;
  return t;
}

/**
 * How long a recorded note is, in whole ticks: from the steps it was held (as heard, swing taken
 * out of both ends), at least MIN_TICKS, at most the pattern's length. A drum hit is one step
 * (drums play the same however long a note is; one step is what the sequencer writes).
 * @param {number} heldSteps   off minus on, in straight steps (may be anything; NaN = unknown)
 * @param {string} kind        the instrument's kind
 * @param {number} lenTicks
 * @returns {number}
 */
export function noteLength(heldSteps, kind, lenTicks) {
  if (kind === 'drums') return Math.min(TICKS_PER_STEP, Math.max(1, lenTicks));
  const t = Number.isFinite(heldSteps) ? Math.round(heldSteps * TICKS_PER_STEP) : MIN_TICKS;
  return Math.max(MIN_TICKS, Math.min(Math.max(MIN_TICKS, lenTicks), t));
}

/**
 * Steps held, on the straight grid, between two heard song steps of one instrument. A song loop
 * that went round in between (the off comes before the on) adds the loop's length.
 * @param {Song} song
 * @param {Defs} defs
 * @param {string} trackId
 * @param {number} on
 * @param {number} off
 * @param {{on: boolean, startStep: number, endStep: number}|null} loop   the session's loop in song mode, else null
 * @returns {number}
 */
export function heldSteps(song, defs, trackId, on, off, loop) {
  const d = song.tracks[trackId] ? swingDelaySteps(song, trackId, defs) : 0;
  let held = unswingPosition(off, d) - unswingPosition(on, d);
  if (held < 0 && loop && loop.on && loop.endStep > loop.startStep) held += loop.endStep - loop.startStep;
  return held;
}

/**
 * The note a take writes: its start (snapped when asked) and length, or null when it cannot be
 * placed (no such pattern, or it came too early).
 * @param {Song} song
 * @param {Defs} defs
 * @param {{trackId: string, patternId: string, pitch: number, vel: number, onStep: number, held: number}} take
 *        held: steps held (heldSteps), NaN when unknown
 * @param {PlayedAt} at
 * @param {number} grid   ticks to snap the start to (1 or less = true timing)
 * @returns {{start: number, length: number, pitch: number, vel: number}|null}
 */
export function recordedNote(song, defs, take, at, grid) {
  const track = song.tracks[take.trackId];
  const pattern = song.patterns[take.patternId];
  if (!track || !pattern || !isTrackKind(track.kind)) return null;
  const step = takeStep(take.onStep, at);
  if (!Number.isFinite(step)) return null;
  const lenTicks = pattern.lengthSteps * TICKS_PER_STEP;
  const tick = patternTick(song, defs, take.trackId, take.patternId, step, at);
  if (!Number.isFinite(tick)) return null;
  // A note that came early (the count-in) is shorter by what was before the start.
  const held = Number.isFinite(take.held) ? take.held - (step - take.onStep) : NaN;
  return {
    start: snapTick(tick, grid, lenTicks),
    length: noteLength(held, track.kind, lenTicks),
    pitch: Math.max(0, Math.min(127, Math.round(take.pitch))),
    vel: Math.max(0.01, Math.min(1, take.vel)),
  };
}
