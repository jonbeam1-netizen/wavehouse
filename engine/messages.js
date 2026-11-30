// Every message between the engine on the page, the sound thread and the table worker, in one place.
// All sides import this file, so a name can never be spelled two ways.

/** The name the sound thread's processor is registered under. */
export const PROCESSOR_NAME = 'wavehouse-processor';

// ------------------------------------------------------------------ page -> sound thread

/** One song edit, already accepted by the store. Carries { edit }. */
export const MSG_EDIT = 'edit';

/** A whole new song (open, late join). Carries { song }. */
export const MSG_SONG = 'song';

/** One session op (play, stop, pick...). Carries { op }. */
export const MSG_SESSION = 'session';

/**
 * A whole session at once (late join, a resend). Carries { session, position }: if the session is
 * playing, the sequencer plays from `position` (a finite number of steps) or else session.fromStep.
 */
export const MSG_SESSION_ALL = 'sessionAll';

/** Play a note now. Carries { trackId, pitch, vel }. */
export const MSG_NOTE_ON = 'noteOn';

/** Let a note go. Carries { trackId, pitch }. */
export const MSG_NOTE_OFF = 'noteOff';

/** Fade every sounding note out quickly. Carries nothing. */
export const MSG_ALL_OFF = 'allOff';

/** A built wavetable. Carries { index, table: BuiltTable } (the numbers are transferred). */
export const MSG_TABLE = 'table';

/** Which track's mod sources the meter should carry. Carries { trackId } ('' for none). */
export const MSG_WATCH = 'watch';

/**
 * A sound for the sound bank. Carries { key, sound: { rate, peak, levels: Float32Array[][] } }
 * (key "builtin:<id>", later "file:<id>"; levels[0] = the sound's own 1 or 2 channels, then
 * copies at half the rate each). Every array is handed over (transferred), not copied.
 */
export const MSG_SOUND_ADD = 'soundAdd';

/** The sound bank forgets a sound (notes playing it play on). Carries { key }. */
export const MSG_SOUND_FORGET = 'soundForget';

// ------------------------------------------------------------------ sound thread -> page

/** About 30 times a second: levels and load. Carries a Meter. */
export const MSG_METER = 'meter';

/** The song uses wavetables the sound thread does not have yet. Carries { indices: number[] }. */
export const MSG_NEED_TABLES = 'needTables';

/** Something the sound thread could not do (an edit it refused). Carries { text }. */
export const MSG_PROBLEM = 'problem';

/**
 * Tracks want sounds the bank does not have (each key asked once until it arrives or is
 * forgotten). Carries { keys: string[] }. Until a sound arrives, notes that need it are silent.
 */
export const MSG_NEED_SOUNDS = 'needSounds';

// ------------------------------------------------------------------ page <-> table worker

/** Page to worker: build one table. Carries { job, recipe, sizes }. */
export const MSG_BUILD_TABLE = 'buildTable';

/** Worker to page: one table is built. Carries { job, table: BuiltTable|null, error? }. */
export const MSG_TABLE_BUILT = 'tableBuilt';

// ------------------------------------------------------------------ page <-> sound worker

/** Page to sound worker, once: what it needs. Carries { defs, wavetables, tuning }. */
export const MSG_SOUND_INIT = 'soundInit';

/** Page to sound worker: make one built-in sound. Carries { job, id }. */
export const MSG_MAKE_SOUND = 'makeSound';

/**
 * Page to sound worker: make a player's own sound ready for the bank (its levels). Carries
 * { job, key, pcm: { rate, channels, frames, data: Int16Array } } (engine/sounds/pcm.js; the
 * samples are transferred). Answered with MSG_SOUND_MADE (id = key).
 */
export const MSG_MAKE_FILE_SOUND = 'makeFileSound';

/**
 * Sound worker to page: one sound is made. Carries { job, id, sound: {rate, peak, hash, levels}|null,
 * error? } (the arrays are transferred).
 */
export const MSG_SOUND_MADE = 'soundMade';

/**
 * What the sound thread reports about itself.
 * @typedef {Object} Meter
 * @property {string} type
 * @property {number[]} master        loudest left and right sample since the last meter (after the
 *                                    safety limiter, before the page's volume and mute)
 * @property {Object<string, number>} tracks  loudest sample per track id (the louder of left and right)
 * @property {Object<string, number>} tracksL  the same for the left side alone, after the fader and the pan
 * @property {Object<string, number>} tracksR  and for the right side
 * @property {Object<string, number>} gr      per compressor (by effect id, every chain: instruments' own
 *                                    effects and every mixer slot, the master's too): the smallest gain
 *                                    it used since the last meter (1 = it did not turn down)
 * @property {number[]} mixL          per mixer track by number (index 0 = the master, then 1..16): the
 *                                    loudest left sample since the last meter, after its fader and pan
 *                                    (the master's: after the limiter, the same as master[0])
 * @property {number[]} mixR          the same for the right side
 * @property {number} step            song position of the sequencer, in steps with fractions
 * @property {boolean} playing
 * @property {'pattern'|'song'} mode   the picked pattern alone, or the song from the playlist
 * @property {{patternId: string, atStep: number, on: boolean}|null} pattern
 *                                    the pattern that pattern mode plays and the song step its first pass
 *                                    is lined up to; on is false while it waits for its step (or the
 *                                    song plays). null when there is none.
 * @property {number} voices          notes sounding right now, all tracks
 * @property {number} load            share of real time the sound thread spent working (0.5 = half)
 * @property {number} limit           smallest gain the safety limiter used since the last meter (1 = untouched)
 * @property {number} busyMs          total working time since the start (for speed tests)
 * @property {number} frames          total frames made since the start
 * @property {number} problems        voices that went bad (NaN) and were reset, since the start
 * @property {number[]} sources       mod source values of the newest voice on the watched track, in
 *                                    Defs.synth.sources order; empty when nothing sounds or nothing is watched
 * @property {number[]} [reads]       a watched sampler: where each of its sounding notes reads its sound
 *                                    now, as shares of the whole sound (0..1); empty otherwise (stage 3b)
 * @property {Float32Array} scope    the newest stretch of the watched track's output (left and right
 *                                    mixed, after its effects, oldest sample first), for the scope on
 *                                    its panel; empty when nothing is watched
 */

/**
 * One thing to do at a set time in an offline render (engine.renderOffline).
 * @typedef {Object} TimedEvent
 * @property {number} time      seconds from the start
 * @property {'noteOn'|'noteOff'|'edit'|'allOff'|'session'|'sessionAll'} type
 * @property {Object} [session]  a whole session (sessionAll)
 * @property {number} [position] where to play from (sessionAll)
 * @property {string} [trackId]
 * @property {number} [pitch]
 * @property {number} [vel]
 * @property {Object} [edit]
 * @property {Object} [op]      a session op (play, stop, pick, seek, loopSet)
 */
