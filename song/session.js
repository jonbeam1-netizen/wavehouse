// The session: what is playing right now. Shared by the whole room, never saved, never undone.
// applySession(session, op) changes the session in place and returns true, or returns false and
// changes nothing when the op is not valid. Same style as edits.js.
//
// There are two ways of playing:
//   'pattern'  one pattern alone, looping at its own length, with every instrument that has notes
//              in it. Which pattern: session.patternId, lined up to the song step session.patternAt.
//   'song'     the playlist.
// Which pattern a player has picked on screen and which way their Play button starts is that
// player's own (uiState.js), never in here: the session only holds what the room hears.
//
// THE OPS
//   play     mode: 'pattern'|'song', fromStep (whole number, 0 or more), by (who pressed it: a
//            player id, '' alone; in a room the host fills it in)   starts playing. In pattern mode
//            only that player's pattern picks switch what plays (item 78): the others browse freely.
//   stop     (no fields)            stops playing and forgets the pattern that was playing
//   pick     patternId, atStep      the pattern that pattern mode plays, and the song step its
//            first pass starts on. While it plays: an atStep still to come switches there (the
//            old pattern plays until then), an atStep already reached joins in as if it had
//            started then. patternId '' = no pattern (silence from atStep; atStep may then be
//            left out = 0, at once).
//   seek     step                    sets fromStep (where play starts / the play head jumps to)
//   loopSet  on, startStep, endStep  endStep is kept at least startStep + 1
//
// The session does not see the song, so pick only checks that the id is an id string. A pattern
// that is not in the song (it was removed) simply plays nothing.

/**
 * @typedef {Object} Session
 * @property {boolean} playing
 * @property {'pattern'|'song'} mode
 * @property {number} fromStep
 * @property {string} patternId    the pattern that pattern mode plays ('' none)
 * @property {number} patternAt    the song step that pattern's first pass starts on
 * @property {{ on: boolean, startStep: number, endStep: number }} loop
 * @property {string} by           who pressed Play ('' alone, or nobody known)
 */

/**
 * @typedef {Object<string, any>} SessionOp
 */

import { MAX_SONG_STEPS, MAX_ID_LENGTH, STEPS_PER_BAR, isNumber, clamp } from './song.js';

/** Every session op name. */
export const SESSION_OP = Object.freeze({
  play: 'play',
  stop: 'stop',
  pick: 'pick',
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
 * A new session: stopped, pattern mode, no pattern picked, loop off over the first 4 bars.
 * @returns {Session}
 */
export function createSession() {
  return {
    playing: false,
    mode: 'pattern',
    fromStep: 0,
    patternId: '',
    patternAt: 0,
    loop: { on: false, startStep: 0, endStep: 4 * STEPS_PER_BAR },
    by: '',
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
  if (op.op === SESSION_OP.pick && op.patternId === '' && op.atStep === undefined) return Object.assign({}, op, { atStep: 0 });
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
    if (op.mode !== 'pattern' && op.mode !== 'song') return false;
    const from = op.fromStep === undefined ? session.fromStep : stepOf(op.fromStep);
    if (from === null) return false;
    session.playing = true;
    session.mode = op.mode;
    session.fromStep = from;
    session.by = typeof op.by === 'string' && op.by.length <= MAX_ID_LENGTH ? op.by : '';
    return true;
  }
  if (op.op === SESSION_OP.stop) {
    session.playing = false;
    session.patternId = '';
    session.patternAt = 0;
    session.by = '';
    return true;
  }
  if (op.op === SESSION_OP.pick) {
    if (op.patternId !== '' && !isId(op.patternId)) return false;
    // Left out with '', atStep means "at once" (step 0, which is always in the past).
    const at = op.patternId === '' && op.atStep === undefined ? 0 : stepOf(op.atStep);
    if (at === null) return false;
    session.patternId = op.patternId;
    session.patternAt = at;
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
