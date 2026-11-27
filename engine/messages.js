// Every message between the engine on the page, the sound thread and the table worker, in one place.
// All sides import this file, so a name can never be spelled two ways.

/** The name the sound thread's processor is registered under. */
export const PROCESSOR_NAME = 'wavehouse-processor';

// ------------------------------------------------------------------ page -> sound thread

/** One song edit, already accepted by the store. Carries { edit }. */
export const MSG_EDIT = 'edit';

/** A whole new song (open, late join). Carries { song }. */
export const MSG_SONG = 'song';

/** One session op (play, stop, launch...). Carries { op }. Stored now, used by the sequencer later. */
export const MSG_SESSION = 'session';

/** Play a note now. Carries { trackId, pitch, vel }. */
export const MSG_NOTE_ON = 'noteOn';

/** Let a note go. Carries { trackId, pitch }. */
export const MSG_NOTE_OFF = 'noteOff';

/** Fade every sounding note out quickly. Carries nothing. */
export const MSG_ALL_OFF = 'allOff';

/** A built wavetable. Carries { index, table: BuiltTable } (the numbers are transferred). */
export const MSG_TABLE = 'table';

// ------------------------------------------------------------------ sound thread -> page

/** About 30 times a second: levels and load. Carries a Meter. */
export const MSG_METER = 'meter';

/** The song uses wavetables the sound thread does not have yet. Carries { indices: number[] }. */
export const MSG_NEED_TABLES = 'needTables';

/** Something the sound thread could not do (an edit it refused). Carries { text }. */
export const MSG_PROBLEM = 'problem';

// ------------------------------------------------------------------ page <-> table worker

/** Page to worker: build one table. Carries { job, recipe, sizes }. */
export const MSG_BUILD_TABLE = 'buildTable';

/** Worker to page: one table is built. Carries { job, table: BuiltTable|null, error? }. */
export const MSG_TABLE_BUILT = 'tableBuilt';

/**
 * What the sound thread reports about itself.
 * @typedef {Object} Meter
 * @property {string} type
 * @property {number[]} master        loudest left and right sample since the last meter (after the
 *                                    safety limiter, before the page's volume and mute)
 * @property {Object<string, number>} tracks  loudest sample per track id
 * @property {number} step            song step of the sequencer (0 until it exists)
 * @property {boolean} playing
 * @property {Object<string, any>} launched
 * @property {number} voices          notes sounding right now, all tracks
 * @property {number} load            share of real time the sound thread spent working (0.5 = half)
 * @property {number} limit           smallest gain the safety limiter used since the last meter (1 = untouched)
 * @property {number} busyMs          total working time since the start (for speed tests)
 * @property {number} frames          total frames made since the start
 * @property {number} problems        voices that went bad (NaN) and were reset, since the start
 */

/**
 * One thing to do at a set time in an offline render (engine.renderOffline).
 * @typedef {Object} TimedEvent
 * @property {number} time      seconds from the start
 * @property {'noteOn'|'noteOff'|'edit'|'allOff'} type
 * @property {string} [trackId]
 * @property {number} [pitch]
 * @property {number} [vel]
 * @property {Object} [edit]
 */
