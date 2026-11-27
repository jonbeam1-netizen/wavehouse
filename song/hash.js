// hashSong(song): a short fingerprint of the song, used by the replay check and (stage 9) to
// see whether two players have the same song. Key order does not matter (keys are sorted) and
// numbers are always written the same way. No crypto API, so it also runs in the sound thread.

/** @typedef {import('./song.js').Song} Song */

/**
 * Write any JSON-like value as one canonical string: object keys sorted, numbers through
 * String() (the same on every browser), -0 written as 0, undefined fields left out.
 * @param {any} value
 * @returns {string}
 */
export function canonicalString(value) {
  if (value === null || value === undefined) return 'null';
  const type = typeof value;
  if (type === 'number') {
    if (!Number.isFinite(value)) return 'null';
    return value === 0 ? '0' : String(value);
  }
  if (type === 'boolean') return value ? 'true' : 'false';
  if (type === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    const parts = [];
    for (let i = 0; i < value.length; i++) parts.push(canonicalString(value[i]));
    return '[' + parts.join(',') + ']';
  }
  if (type === 'object') {
    const keys = Object.keys(value).sort();
    const parts = [];
    for (const key of keys) {
      if (value[key] === undefined) continue;
      parts.push(JSON.stringify(key) + ':' + canonicalString(value[key]));
    }
    return '{' + parts.join(',') + '}';
  }
  return 'null';
}

/**
 * 32-bit FNV-1a over the UTF-16 code units of a string, from a given start value.
 * @param {string} text
 * @param {number} seed
 * @returns {number}  unsigned 32-bit
 */
function fnv1a(text, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * An unsigned 32-bit number as 8 hex digits.
 * @param {number} n
 * @returns {string}
 */
function hex8(n) {
  return ('00000000' + (n >>> 0).toString(16)).slice(-8);
}

/**
 * Hash any JSON-like value: two FNV-1a runs with different start values, 16 hex digits.
 * Two runs make a chance match between different songs far less likely than one 32-bit hash.
 * @param {any} value
 * @returns {string}
 */
export function hashValue(value) {
  const text = canonicalString(value);
  return hex8(fnv1a(text, 0x811c9dc5)) + hex8(fnv1a(text, 0x9e3779b9));
}

/**
 * Fingerprint of a song.
 * @param {Song} song
 * @returns {string}  16 hex digits
 */
export function hashSong(song) {
  return hashValue(song);
}
