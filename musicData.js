// The scales and chord shapes of the piano roll (data/scales.json, data/chords.json), read once at
// start-up by dataLoader.js and kept here, plus the small pure sums that go with them. The piano
// roll's screens and its actions both read this, so a note drawn with "snap to scale" lands on the
// row the screen showed. No DOM, no sound, no song changes.

/**
 * @typedef {Object} Scale
 * @property {string} id
 * @property {string} name
 * @property {number[]} steps   semitones above the key note that belong to the scale
 */

/**
 * @typedef {Object} Chord
 * @property {string} id
 * @property {string} name
 * @property {string} short     a short name, for a button
 * @property {number[]} steps   semitones above the clicked note
 */

/** The data, filled in by setMusic. A game without the files still works: no scales, no chords. */
/** @type {{keys: string[], scales: Scale[], chords: Chord[]}} */
export const music = {
  keys: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'],
  scales: [],
  chords: [],
};

/**
 * A list of { id, name, steps } with only the usable entries (whole steps from 0 up).
 * @param {any} list
 * @param {number} most   the highest step allowed
 * @returns {{id: string, name: string, short: string, steps: number[]}[]}
 */
function cleanShapes(list, most) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    if (!item || typeof item.id !== 'string' || typeof item.name !== 'string' || !Array.isArray(item.steps) || seen.has(item.id)) continue;
    const steps = [...new Set(item.steps.filter((/** @type {any} */ s) => Number.isInteger(s) && s >= 0 && s <= most))].sort((a, b) => a - b);
    if (!steps.length) continue;
    seen.add(item.id);
    out.push({ id: item.id, name: item.name, short: typeof item.short === 'string' && item.short ? item.short : item.name, steps });
  }
  return out;
}

/**
 * Takes the two data files as they were parsed.
 * @param {any} scalesFile   data/scales.json
 * @param {any} chordsFile   data/chords.json
 * @returns {void}
 */
export function setMusic(scalesFile, chordsFile) {
  music.scales = cleanShapes(scalesFile && scalesFile.scales, 11);
  music.chords = cleanShapes(chordsFile && chordsFile.chords, 36);
}

/**
 * @param {string} id
 * @returns {Scale|null}
 */
export function scaleById(id) {
  return music.scales.find((s) => s.id === id) || null;
}

/**
 * @param {string} id
 * @returns {Chord|null}
 */
export function chordById(id) {
  return music.chords.find((c) => c.id === id) || null;
}

/**
 * True when a pitch belongs to the scale in this key (always true with no scale).
 * @param {number} pitch
 * @param {number} key        0..11, C = 0
 * @param {Scale|null} scale
 * @returns {boolean}
 */
export function inScale(pitch, key, scale) {
  if (!scale) return true;
  return scale.steps.includes((((pitch - key) % 12) + 12) % 12);
}

/**
 * The scale note nearest to a pitch (the pitch itself when it is in the scale; the lower one when
 * two are as near).
 * @param {number} pitch
 * @param {number} key
 * @param {Scale|null} scale
 * @returns {number}
 */
export function nearestInScale(pitch, key, scale) {
  if (!scale || inScale(pitch, key, scale)) return pitch;
  for (let d = 1; d < 12; d++) {
    if (pitch - d >= 0 && inScale(pitch - d, key, scale)) return pitch - d;
    if (pitch + d <= 127 && inScale(pitch + d, key, scale)) return pitch + d;
  }
  return pitch;
}

/**
 * The pitch a number of scale notes above (or below) a pitch. With no scale it is semitones.
 * A pitch that is not in the scale first goes to the next scale note in that direction.
 * @param {number} pitch
 * @param {number} degrees    how many scale notes up (negative: down)
 * @param {number} key
 * @param {Scale|null} scale
 * @returns {number}  may leave 0..127: the caller clamps
 */
export function scaleShift(pitch, degrees, key, scale) {
  if (!scale) return pitch + degrees;
  let p = pitch;
  const dir = degrees < 0 ? -1 : 1;
  for (let left = Math.abs(degrees); left > 0; left--) {
    let tries = 0;
    do { p += dir; tries++; } while (!inScale(p, key, scale) && tries < 12);
  }
  return p;
}
