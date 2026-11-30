// Values with units, the way a sound designer reads them: 440 Hz, 1.25 kHz, 12.5 ms, 1.20 s,
// -6.0 dB, 50 %, +7 st, -12 ct. Values come in real units (ARCHITECTURE.md); '%' values are
// fractions (0.5 shows as 50 %). Pure functions, no DOM.

/** @typedef {import('./dom.js').ParamDef} ParamDef */

/** A real minus sign: lines up with the plus in tabular numbers. */
const MINUS = '−';

/** Note names, for a key (the sampler's root key reads as "C4"). */
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/**
 * A number with about three significant digits, never in scientific notation.
 * @param {number} v
 * @returns {string}
 */
function sig3(v) {
  const a = Math.abs(v);
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

/**
 * Uses a real minus sign, and drops "-0".
 * @param {string} s
 * @returns {string}
 */
function minus(s) {
  if (/^-0(\.0+)?$/.test(s)) return s.slice(1);
  return s.replace('-', MINUS);
}

/**
 * Splits a value into the number and its unit, for drawing the unit dimmer.
 * @param {number} value
 * @param {{id?: string, unit?: string, kind?: string, choices?: string[], step?: number}} def
 * @param {{gainDb?: boolean}} [opts]  gainDb: the value is a gain (0..1.5) to show in dB
 * @returns {{num: string, unit: string}}
 */
export function formatParts(value, def, opts) {
  if (def.kind === 'toggle') return { num: value >= 0.5 ? 'On' : 'Off', unit: '' };
  if (def.kind === 'choice') {
    const list = def.choices || [];
    const i = Math.round(value);
    return { num: list[i] !== undefined ? list[i] : String(i), unit: '' };
  }
  const unit = def.unit || '';
  // Pan (a unitless -1..1 param called pan) reads as left, centre, right.
  if (!unit && def.id && /(^|\.)pan$/.test(def.id)) {
    const p = Math.round(value * 100);
    if (p === 0) return { num: 'C', unit: '' };
    return { num: (p < 0 ? 'L' : 'R') + Math.abs(p), unit: '' };
  }
  // A key (a unitless param called root: the sampler's root key) reads as a note name, 60 = C4.
  if (!unit && def.id && /(^|\.)root$/.test(def.id)) {
    const k = Math.round(value);
    return { num: NOTES[((k % 12) + 12) % 12] + (Math.floor(k / 12) - 1), unit: '' };
  }
  if (opts && opts.gainDb) {
    if (value <= 0.00001) return { num: MINUS + '∞', unit: 'dB' };
    return { num: signed(20 * Math.log10(value), 1), unit: 'dB' };
  }
  switch (unit) {
    case 'Hz':
      if (Math.abs(value) >= 1000) return { num: minus(sig3(value / 1000)), unit: 'kHz' };
      return { num: minus(sig3(value)), unit: 'Hz' };
    case 'ms':
      if (Math.abs(value) >= 1000) return { num: minus((value / 1000).toFixed(2)), unit: 's' };
      return { num: minus(sig3(value)), unit: 'ms' };
    case 's':
      if (Math.abs(value) < 1) return { num: minus(sig3(value * 1000)), unit: 'ms' };
      return { num: minus(value.toFixed(2)), unit: 's' };
    case 'dB':
      return { num: signed(value, 1), unit: 'dB' };
    case '%':
      return { num: minus((value * 100).toFixed(Math.abs(value) < 0.1 && value !== 0 ? 1 : 0)), unit: '%' };
    case 'st':
      return { num: signed(value, Number.isInteger(value) ? 0 : 1), unit: 'st' };
    case 'ct':
      return { num: signed(value, 0), unit: 'ct' };
    case 'x':
      return { num: minus(sig3(value)), unit: 'x' };
    default:
      // A param that moves in whole steps (unison voices) shows whole numbers.
      if (def.step && Number.isInteger(def.step)) return { num: minus(value.toFixed(0)), unit: '' };
      return { num: minus(sig3(value)), unit: '' };
  }
}

/**
 * A number with a + or - sign (0 has none).
 * @param {number} v
 * @param {number} digits
 * @returns {string}
 */
function signed(v, digits) {
  const s = v.toFixed(digits);
  if (Number(s) === 0) return (0).toFixed(digits);
  return v > 0 ? '+' + s : MINUS + s.slice(1);
}

/**
 * A value with its unit as one string, e.g. "1.25 kHz".
 * @param {number} value
 * @param {{id?: string, unit?: string, kind?: string, choices?: string[], step?: number}} def
 * @param {{gainDb?: boolean}} [opts]
 * @returns {string}
 */
export function formatValue(value, def, opts) {
  const p = formatParts(value, def, opts);
  return p.unit ? p.num + ' ' + p.unit : p.num;
}
