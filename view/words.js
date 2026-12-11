// Words shown to players that live in data/words.json (item 78): the room's status lines and the short
// notes about undo and changes taken back. main.js hands the file over once at the start (setWords);
// before that, or when a line is missing, the key itself is shown, so a missing line is easy to spot.

/** @type {any} */
let words = { room: {}, notes: {} };

/**
 * The words file (data/words.json), once at the start.
 * @param {any} data
 * @returns {void}
 */
export function setWords(data) {
  if (!data || typeof data !== 'object') return;
  words = { room: data.room && typeof data.room === 'object' ? data.room : {}, notes: data.notes && typeof data.notes === 'object' ? data.notes : {} };
}

/**
 * One line, with {name} places filled in.
 * @param {'room'|'notes'} part
 * @param {string} key
 * @param {Object<string, string|number>} [fill]
 * @returns {string}
 */
export function word(part, key, fill) {
  const table = words[part] || {};
  let text = typeof table[key] === 'string' ? table[key] : key;
  if (fill) for (const k of Object.keys(fill)) text = text.split('{' + k + '}').join(String(fill[k]));
  return text;
}

/**
 * True when the words file has this line.
 * @param {'room'|'notes'} part
 * @param {string} key
 * @returns {boolean}
 */
export function hasWord(part, key) {
  const table = words[part] || {};
  return typeof table[key] === 'string';
}
