// Every message between the voice count test page and its sound thread, in one place.

/** The name the test's sound thread processor is registered under. */
export const PROCESSOR_NAME = 'wavehouse-voice-count';

/** Page to sound thread: play this many voices with this much unison. Carries { voices, unison, epoch }. */
export const MSG_SET = 'set';

/** Sound thread to page: one measuring window is over. Carries a Meter. */
export const MSG_METER = 'meter';

/**
 * What the sound thread measured over one window.
 * @typedef {Object} Meter
 * @property {string} type
 * @property {number} epoch     the epoch of the last 'set' (0 before any)
 * @property {number} voices
 * @property {number} unison
 * @property {number} audioMs   how much sound was made, in milliseconds of sound
 * @property {number} wallMs    how much real time went by while making it
 * @property {number} busyMs    how much of that real time the sound thread spent working
 * @property {number} worstMs   the slowest single block
 * @property {string} clock     which clock the sound thread has: 'performance' or 'date'
 */

/**
 * One wavetable as plain data: `levels` versions of `frames` single-cycle waves, each `size` samples
 * plus one repeated sample at the end. Level 0 has the most overtones; each next level has half as many
 * (used for higher notes, so they do not sound harsh).
 * Sample i of frame f at level l is data[((l * frames) + f) * (size + 1) + i].
 * @typedef {Object} TestTable
 * @property {number} frames
 * @property {number} size
 * @property {number} levels
 * @property {Float32Array} data
 */

/**
 * The numbers for the stand-in voice (data/voiceTest.json, "voice").
 * @typedef {Object} VoiceNumbers
 * @property {number[]} notes
 * @property {number} detuneCents
 * @property {number} panSpread
 * @property {number} subLevel
 * @property {number} noiseLevel
 * @property {number} filter1Hz
 * @property {number} filter1Q
 * @property {number} filter1LfoOctaves
 * @property {number} filter2Hz
 * @property {number} filter2Q
 * @property {number} lfoHz
 * @property {number} attackSeconds
 * @property {number} level
 */
