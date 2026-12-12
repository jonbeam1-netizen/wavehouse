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

/**
 * Play a note now. Carries { trackId, pitch, vel, tag?, heard? }. With a tag (item 57 A, a note
 * being recorded) the sound thread answers MSG_NOTE_AT: where in the song the note was played.
 * heard: the sample frame (of the sound thread's clock) the player was hearing when the key went
 * down, so the answer is where the player heard the music, not where the message arrived.
 */
export const MSG_NOTE_ON = 'noteOn';

/** Let a note go. Carries { trackId, pitch, tag?, heard? } (tag and heard as MSG_NOTE_ON). */
export const MSG_NOTE_OFF = 'noteOff';

/**
 * A live controller of the picked instrument (item 57 B, a MIDI keyboard). Carries { trackId,
 * value }: pitch bend -1..1 (0 = in the middle), the mod wheel 0..1. Each player's own
 * performance: never in the song, never sent to friends. A synth plays it (its pitch bend range,
 * the mod sources 'bend' and 'modwheel'); other instruments keep it and ignore it.
 */
export const MSG_BEND = 'bend';
export const MSG_MOD_WHEEL = 'modWheel';

/** The metronome on or off (item 57 C; each player's own). Carries { on }. */
export const MSG_CLICK = 'click';

/**
 * A count-in for the next play (item 57 C). Carries { beats } (0 = none). The next session op
 * 'play' that arrives within data/tuning.json engine.countInWaitMs is held for that many beats of
 * clicks, then the music starts on a block boundary right after the last click's beat. A stop,
 * another play or a whole session ends it.
 */
export const MSG_COUNT_IN = 'countIn';

/** Fade every sounding note out quickly. Carries nothing. */
export const MSG_ALL_OFF = 'allOff';

/** A built wavetable. Carries { index, table: BuiltTable } (the numbers are transferred). */
export const MSG_TABLE = 'table';

/** Which track's mod sources the meter should carry. Carries { trackId } ('' for none). */
export const MSG_WATCH = 'watch';

/**
 * Item 116: the effects whose window is open. Carries { ids: string[] } (effect ids, a handful at
 * most; [] = none). The meter then carries `fxv`: by effect id, [loudest in, loudest out] since the
 * last meter.
 */
export const MSG_WATCH_FX = 'watchFx';

/**
 * A sound for the sound bank. Carries { key, sound: { rate, peak, levels: Float32Array[][] } }
 * (key "builtin:<id>", later "file:<id>"; levels[0] = the sound's own 1 or 2 channels, then
 * copies at half the rate each). Every array is handed over (transferred), not copied.
 */
export const MSG_SOUND_ADD = 'soundAdd';

/** The sound bank forgets a sound (notes playing it play on). Carries { key }. */
export const MSG_SOUND_FORGET = 'soundForget';

/**
 * Batch 1: hear a sound clicked in the browser before it is loaded. Carries { track, notes, gain,
 * waitMs, maxMs }: track is a whole Track of its own (never in the song, never sent to friends),
 * notes [{ at, len, pitch, vel }] in ms from the start. It plays straight into the master (no
 * mixer track, none of the instrument's effects), at `gain`. A preview that came before fades out
 * at once. It waits up to waitMs for its wavetables or sounds, and is cut (a quick fade) maxMs
 * after it starts.
 */
export const MSG_PREVIEW = 'preview';

/** Cut every preview now (a quick fade). Carries nothing. */
export const MSG_PREVIEW_STOP = 'previewStop';

// ------------------------------------------------------------------ sound thread -> page

/** About 30 times a second: levels and load. Carries a Meter. */
export const MSG_METER = 'meter';

/** The song uses wavetables the sound thread does not have yet. Carries { indices: number[] }. */
export const MSG_NEED_TABLES = 'needTables';

/**
 * Where a tagged live note was played (item 57 A). Carries { tag, on, step, playing }: step is the
 * song position (steps, with fractions) the player was hearing at the moment given by `heard`
 * (or when the message arrived, when there was none); during a count-in it counts on from before
 * the start (the start minus the steps still to come). playing: the music plays or counts in.
 */
export const MSG_NOTE_AT = 'noteAt';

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
 * @property {Object<string, number[]>} [fxv]  item 116: per effect with an open window (MSG_WATCH_FX), by
 *                                    effect id: [loudest sample in, loudest sample out] since the last meter
 * @property {Object<string, Float64Array>} bands  per Band Squash (by effect id, item 71): six numbers,
 *                                    per band (low, mid, high) the most it lifted then the most it turned
 *                                    down since the last meter, both in dB (0 = not at all)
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
 * @property {number} countIn         item 57: steps still to come before a counted-in play starts (0 = no
 *                                    count-in under way)
 * @property {number} clicks          metronome clicks made since the start (for checks)
 * @property {number} previews        batch 1: browser previews made since the start (for checks)
 * @property {number} previewPeak     the loudest preview sample since the last meter (before the master)
 * @property {{kind: string, id: string, sub: string, param: string, value: number}[]} [auto]   item 58 (song
 *                                    format 10): the controls automation holds now and their values in real
 *                                    units (song/auto.js targets); a control not listed shows its own value
 */

/**
 * One thing to do at a set time in an offline render (engine.renderOffline).
 * @typedef {Object} TimedEvent
 * @property {number} time      seconds from the start
 * @property {'noteOn'|'noteOff'|'edit'|'allOff'|'session'|'sessionAll'|'click'|'countIn'|'bend'|'modWheel'} type
 * @property {Object} [session]  a whole session (sessionAll)
 * @property {number} [position] where to play from (sessionAll)
 * @property {string} [trackId]
 * @property {number} [pitch]
 * @property {number} [vel]
 * @property {number} [tag]      noteOn / noteOff: answer with MSG_NOTE_AT (checks of recording)
 * @property {number} [heard]    noteOn / noteOff: the frame the player was hearing
 * @property {boolean} [on]      click: the metronome on or off
 * @property {number} [beats]    countIn
 * @property {number} [value]    bend (-1..1), modWheel (0..1)
 * @property {Object} [edit]
 * @property {Object} [op]      a session op (play, stop, pick, seek, loopSet)
 */
