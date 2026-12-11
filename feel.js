// The game's feel numbers outside the sound engine and the pointer surfaces: how long a message or
// a flash stays, how a meter holds its peak, how the playlist fits the song (data/tuning.json
// "feel", rule 6; its "about" says what each number does). main.js hands them over once at the
// start (setFeel); the screens and the app files read one with feel(key, fallback) when they need it.
// A page that never hands them over (a check or tool page) gets the fallbacks, which are the same
// numbers as the data file.

/** @type {Object<string, any>} */
let values = {};

/**
 * Keeps data/tuning.json "feel" for feel().
 * @param {any} t
 * @returns {void}
 */
export function setFeel(t) {
  values = t && typeof t === 'object' ? t : {};
}

/**
 * One feel number: the data file's, or the fallback when it is left out or is not a number of 0 or more.
 * @param {string} key
 * @param {number} fallback
 * @returns {number}
 */
export function feel(key, fallback) {
  const v = values[key];
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;
}
