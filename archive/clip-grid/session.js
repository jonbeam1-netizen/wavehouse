// The session: what is playing right now. Shared by the whole room, never saved, never undone.
// applySession(session, op) changes the session in place and returns true, or returns false and
// changes nothing when the op is not valid. Same style as edits.js.
//
// THE OPS
//   play     mode: 'jam'|'song', fromStep (whole number, 0 or more)   starts playing
//   stop     (no fields)            stops playing and stops every launched clip
//   launch   trackId, patternId, atStep (the song step it starts on). patternId '' stops that
//            track's clip at atStep: launched[trackId] becomes { patternId: '', atStep }.
//            (For '' atStep may be left out = 0, at once.)
//   seek     step                    sets fromStep (where play starts / the play head jumps to)
//   loopSet  on, startStep, endStep  endStep is kept at least startStep + 1
//
// The session does not see the song, so launch only checks that the ids are id strings.
// The asker (app.js) checks that the pattern belongs to the track.

/**
 * @typedef {Object} Launch
 * @property {string} patternId
 * @property {number} atStep
 */

/**
 * @typedef {Object} Session
 * @property {boolean} playing
 * @property {'jam'|'song'} mode
 * @property {number} fromStep
 * @property {Object<string, Launch>} launched
 * @property {{ on: boolean, startStep: number, endStep: number }} loop
 */

/**
 * @typedef {Object<string, any>} SessionOp
 */

import { MAX_SONG_STEPS, MAX_ID_LENGTH, STEPS_PER_BAR, isNumber, clamp } from './song.js';

/** Every session op name. */
export const SESSION_OP = Object.freeze({
  play: 'play',
  stop: 'stop',
  launch: 'launch',
  seek: 'seek',
  loopSet: 'loopSet',
});

/**
 * A usable id string.
 * @param {any} v
 * @returns {boolean}
 */
function isId(v) {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_ID_LENGTH && v !== '__proto__';
}

/**
 * A step number, rounded and clamped, or null when not a number.
 * @param {any} v
 * @returns {number|null}
 */
function stepOf(v) {
  if (!isNumber(v)) return null;
  return clamp(Math.round(v), 0, MAX_SONG_STEPS);
}

/**
 * A new session: stopped, jam mode, nothing launched, loop off over the first 4 bars.
 * @returns {Session}
 */
export function createSession() {
  return {
    playing: false,
    mode: 'jam',
    fromStep: 0,
    launched: {},
    loop: { on: false, startStep: 0, endStep: 4 * STEPS_PER_BAR },
  };
}

/**
 * The same op with every field that would be taken from this PC's session filled in, so applying it
 * gives the same result on every PC (a play without fromStep would otherwise keep each PC's own).
 * Anything that is not a known op comes back as it is (applySession then refuses it).
 * @param {Session} session
 * @param {any} op
 * @returns {any}
 */
export function resolveSessionOp(session, op) {
  if (op === null || typeof op !== 'object' || Array.isArray(op)) return op;
  if (op.op === SESSION_OP.play && op.fromStep === undefined) return Object.assign({}, op, { fromStep: session.fromStep });
  if (op.op === SESSION_OP.launch && op.patternId === '' && op.atStep === undefined) return Object.assign({}, op, { atStep: 0 });
  return op;
}

/**
 * Apply one session op in place.
 * @param {Session} session
 * @param {SessionOp} op
 * @returns {boolean}  false (and no change) when the op is not valid
 */
export function applySession(session, op) {
  if (op === null || typeof op !== 'object' || Array.isArray(op)) return false;
  if (op.op === SESSION_OP.play) {
    if (op.mode !== 'jam' && op.mode !== 'song') return false;
    const from = op.fromStep === undefined ? session.fromStep : stepOf(op.fromStep);
    if (from === null) return false;
    session.playing = true;
    session.mode = op.mode;
    session.fromStep = from;
    return true;
  }
  if (op.op === SESSION_OP.stop) {
    session.playing = false;
    session.launched = {};
    return true;
  }
  if (op.op === SESSION_OP.launch) {
    if (!isId(op.trackId)) return false;
    if (op.patternId !== '' && !isId(op.patternId)) return false;
    // patternId '' stops the track at atStep, so the entry stays (with '') for the sequencer to see.
    // Left out, atStep means "at once" (step 0, which is always in the past).
    const at = op.patternId === '' && op.atStep === undefined ? 0 : stepOf(op.atStep);
    if (at === null) return false;
    session.launched[op.trackId] = { patternId: op.patternId, atStep: at };
    return true;
  }
  if (op.op === SESSION_OP.seek) {
    const step = stepOf(op.step);
    if (step === null) return false;
    session.fromStep = step;
    return true;
  }
  if (op.op === SESSION_OP.loopSet) {
    if (typeof op.on !== 'boolean') return false;
    const start = stepOf(op.startStep);
    const end = stepOf(op.endStep);
    if (start === null || end === null) return false;
    const startStep = Math.min(start, MAX_SONG_STEPS - 1);
    session.loop = { on: op.on, startStep, endStep: Math.max(end, startStep + 1) };
    return true;
  }
  return false;
}
