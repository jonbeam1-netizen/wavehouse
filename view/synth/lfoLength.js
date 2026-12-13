// Item 134 (B2): an LFO's tempo length shown the way sound designers know it: ONE rate knob that
// turns through the straight lengths (8 bars ... 1/64), and Triplet and Dotted buttons beside it.
// In the song it stays one choice, lfoN.beats, whose list grew at its end only (so its order is not
// by length); these pure functions turn that list into a base length plus "tri" / "dot", and back.
// No DOM; used by the band (view/synth/modBand.js) and by appSynth.js (the edits).

/**
 * @typedef {Object} LengthBase
 * @property {string} name      the straight length's name ('1/4', '1 bar')
 * @property {number} beats     its length in beats (for the order)
 * @property {number} straight  its index in the choice list
 * @property {number} tri       the index of its triplet, -1 when the list has none
 * @property {number} dot       the index of its dotted one, -1 when the list has none
 */

/**
 * A straight length's name in beats: '8 bars' = 32, '1 bar' = 4, '1/4' = 1, '1/64' = 0.0625.
 * @param {string} name
 * @returns {number}
 */
function beatsOf(name) {
  const bars = /^(\d+)\s*bars?$/.exec(name);
  if (bars) return Number(bars[1]) * 4;
  const frac = /^(\d+)\/(\d+)$/.exec(name);
  if (frac) return (Number(frac[1]) / Number(frac[2])) * 4;
  return 0;
}

/**
 * The straight lengths of a choice list, longest first (the knob turns from slow to fast).
 * @param {string[]} names   lfoN.beats choices
 * @returns {LengthBase[]}
 */
export function lengthBases(names) {
  /** @type {LengthBase[]} */
  const out = [];
  names.forEach((n, i) => {
    if (/ (dot|tri)$/.test(n)) return;
    out.push({ name: n, beats: beatsOf(n), straight: i, tri: names.indexOf(n + ' tri'), dot: names.indexOf(n + ' dot') });
  });
  return out.sort((a, b) => b.beats - a.beats);
}

/**
 * Which base length and which kind a choice index is.
 * @param {string[]} names
 * @param {number} index
 * @returns {{base: number, kind: ''|'tri'|'dot'}}   base: index into lengthBases(names)
 */
export function lengthParts(names, index) {
  const bases = lengthBases(names);
  const name = names[Math.round(index)] || '';
  const kind = / tri$/.test(name) ? 'tri' : / dot$/.test(name) ? 'dot' : '';
  const plain = name.replace(/ (dot|tri)$/, '');
  const base = Math.max(0, bases.findIndex((b) => b.name === plain));
  return { base, kind };
}

/**
 * The choice index of a base length with a kind; a kind the list does not have for that length
 * gives the straight one.
 * @param {string[]} names
 * @param {number} base
 * @param {''|'tri'|'dot'} kind
 * @returns {number}
 */
export function lengthIndex(names, base, kind) {
  const bases = lengthBases(names);
  const b = bases[Math.max(0, Math.min(bases.length - 1, Math.round(base)))];
  if (!b) return 0;
  if (kind === 'tri' && b.tri >= 0) return b.tri;
  if (kind === 'dot' && b.dot >= 0) return b.dot;
  return b.straight;
}
