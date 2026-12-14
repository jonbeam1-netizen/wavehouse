// Reads a value a player typed for a control: "440", "1.2k", "1.2 khz", "12 ms", "0.5 s", "50%",
// "-6 db", "+7 st", "-12 ct", "L30", "R 15", "C", a choice by its name or its number, "on" / "off",
// a key by its note name ("C4", "f#2", "Bb3": the sampler's root key) or its number.
// The other way round is view/widgets/format.js; the two agree on what a unit means: a '%' value
// is a fraction (typed 50 is 0.5), 'ms' and 's' are read in either unit, 'Hz' takes k for thousand.
// Pure: no DOM, no song.

import { rangeOf, snapValue } from './paramMath.js';

/**
 * What the reader needs to know about the control (a ParamDef has all of it).
 * @typedef {Object} TextDef
 * @property {string} [id]
 * @property {'number'|'choice'|'toggle'} [kind]
 * @property {number} [min]
 * @property {number} [max]
 * @property {number} [default]
 * @property {string} [curve]     'gain': the value is a gain typed in dB
 * @property {string} [unit]
 * @property {string[]} [choices]
 * @property {number} [step]
 */

/**
 * The number at the start of a text, with a comma or a point, a real minus sign or a plain one.
 * @param {string} s
 * @returns {{n: number, rest: string}|null}
 */
function leadingNumber(s) {
  const m = /^([+\-−]?\s*(?:\d+[.,]?\d*|[.,]\d+))\s*(.*)$/.exec(s);
  if (!m) return null;
  const n = parseFloat(m[1].replace(/\s+/g, '').replace('−', '-').replace(',', '.'));
  return Number.isFinite(n) ? { n, rest: m[2].trim().toLowerCase() } : null;
}

/**
 * The value a typed text means for this control, in real units, kept inside its range; null when
 * the text cannot be read.
 * @param {string} text
 * @param {TextDef} def
 * @returns {number|null}
 */
export function parseTyped(text, def) {
  const s = String(text || '').trim();
  if (!s) return null;
  const low = s.toLowerCase();
  const { min, max } = rangeOf(/** @type {any} */ (def));
  const fit = (/** @type {number} */ v) => snapValue(Math.min(max, Math.max(min, v)), /** @type {any} */ (def));

  if (def.kind === 'toggle') {
    if (/^(on|1|yes|true)$/.test(low)) return 1;
    if (/^(off|0|no|false)$/.test(low)) return 0;
    return null;
  }
  if (def.kind === 'choice') {
    const list = (def.choices || []).map((c) => c.toLowerCase());
    let i = list.indexOf(low);
    // A signed list (Octave: "-3" ... "+3"): a bare number typed means the plus one ("1" is "+1").
    if (i < 0 && /^\d/.test(low)) i = list.indexOf('+' + low);
    if (i < 0) i = list.findIndex((c) => c.startsWith(low));
    if (i < 0) i = list.findIndex((c) => c.includes(low));
    if (i >= 0) return fit(min + i);
    // A plain number counts the choices from 1, as the lists show them.
    const num = /^\d+$/.test(low) ? Number(low) : NaN;
    return Number.isFinite(num) && num >= 1 && num <= list.length ? fit(min + num - 1) : null;
  }

  const unit = def.unit || '';
  // Pan reads as left, centre, right.
  if (!unit && def.id && /(^|\.)pan$/.test(def.id)) {
    if (/^c(entre|enter)?$/.test(low)) return fit(0);
    const m = /^([lr])\s*(\d+(?:[.,]\d+)?)$/.exec(low);
    if (m) return fit((m[1] === 'l' ? -1 : 1) * parseFloat(m[2].replace(',', '.')) / 100);
  }
  // A key (the sampler's root key) reads a note name: C4 = 60, sharps with #, flats with b.
  if (!unit && def.id && /(^|\.)root$/.test(def.id)) {
    const m = /^([a-g])\s*([#b♯♭]?)\s*(-?\d+)$/.exec(low);
    if (m) {
      const base = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[/** @type {'c'} */ (m[1])];
      const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
      return fit((Number(m[3]) + 1) * 12 + base + acc);
    }
  }
  const got = leadingNumber(s);
  if (!got) {
    if (def.curve === 'gain' && /^[-−]?\s*(inf|∞)/.test(low)) return fit(0);
    return null;
  }
  const { n, rest } = got;
  // A gain (a mixer fader) is typed in dB.
  if (def.curve === 'gain') return fit(Math.pow(10, n / 20));
  switch (unit) {
    case 'Hz':
      return fit(/^k/.test(rest) ? n * 1000 : n);
    case 'ms':
      return fit(/^s/.test(rest) ? n * 1000 : n);
    case 's':
      return fit(/^ms/.test(rest) ? n / 1000 : n);
    case '%':
      return fit(n / 100);
    default:
      // A unitless value that goes both ways from -1 to 1 may be typed as a percentage.
      return fit(rest === '%' ? n / 100 : n);
  }
}
