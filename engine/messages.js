// Every message between the engine on the page and the sound thread, in one place.
// Both sides import this file, so a name can never be spelled two ways.

/** The name the sound thread's processor is registered under. */
export const PROCESSOR_NAME = 'wavehouse-processor';

/** Page to sound thread: play one plain test note. Carries a TestNote. */
export const MSG_TEST_NOTE = 'testNote';

/** Sound thread to page: the test note has finished. Carries { peak, frames }. */
export const MSG_NOTE_DONE = 'noteDone';

/**
 * The numbers for the test note (from data/tuning.json).
 * @typedef {Object} TestNote
 * @property {number} frequency       in Hz
 * @property {number} seconds         full length, fades included
 * @property {number} level           loudest point, 0 to 1
 * @property {number} attackSeconds   fade in
 * @property {number} releaseSeconds  fade out
 */
