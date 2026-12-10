// Small helpers the widgets share: making elements, and writing the data attributes that tell the
// input layer what a control is (input/controls.js reads them). Nothing here listens to devices.

import { rangeOf } from '../../input/paramMath.js';

/**
 * The parts of a ParamDef the widgets use (ARCHITECTURE.md, "Defs").
 * @typedef {Object} ParamDef
 * @property {string} id
 * @property {string} name
 * @property {string} [group]
 * @property {'number'|'choice'|'toggle'} kind
 * @property {number} [min]
 * @property {number} [max]
 * @property {number} [default]
 * @property {string} [curve]
 * @property {string} [unit]
 * @property {string[]} [choices]
 * @property {{name: string, items: number[]}[]} [choiceGroups]   choices listed under captions (drum types)
 * @property {boolean} [mod]
 * @property {number} [step]
 * @property {string} [hint]   a plain explanation, shown as the control's tooltip
 */

/**
 * Makes an element with a class and optional text.
 * @param {string} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElement}
 */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Makes an SVG element with attributes.
 * @param {string} tag
 * @param {Object<string, string|number>} [attrs]
 * @returns {SVGElement}
 */
export function svg(tag, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/**
 * Writes the attributes that tell the input layer what this control is and what it changes.
 * @param {HTMLElement} node
 * @param {'knob'|'fader'|'toggle'|'choice'|'number'} control
 * @param {ParamDef} def
 * @param {string} scope       whose param (a track id, 'song', 'master')
 * @param {string} [curve]     overrides def.curve (the mixer fader uses 'gain')
 * @returns {void}
 */
export function markControl(node, control, def, scope, curve) {
  const r = rangeOf(def);
  const d = node.dataset;
  d.control = control;
  d.scope = scope;
  d.param = def.id;
  d.kind = def.kind;
  d.min = String(r.min);
  d.max = String(r.max);
  if (def.default !== undefined) d.default = String(def.default);
  d.curve = curve || def.curve || 'lin';
  if (def.step) d.step = String(def.step);
  if (def.mod) d.mod = '1';
}

/**
 * Writes the shown value, which the input layer starts its next drag from.
 * @param {HTMLElement} node
 * @param {number} value
 * @returns {void}
 */
export function markValue(node, value) {
  const s = String(value);
  if (node.dataset.value !== s) node.dataset.value = s;
}

/**
 * Sets text only when it changed (cheap to call on every frame).
 * @param {Node} node
 * @param {string} text
 * @returns {void}
 */
export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

/**
 * Turns a class on or off only when it changed.
 * @param {Element} node
 * @param {string} name
 * @param {boolean} on
 * @returns {void}
 */
export function setClass(node, name, on) {
  if (node.classList.contains(name) !== on) node.classList.toggle(name, on);
}

/** Theme values read so far, kept until the theme changes (clearTokens). */
/** @type {Map<string, string>} */
const tokenCache = new Map();

/**
 * Reads a theme value (a CSS variable on :root), for drawing on canvas in the same colours as the
 * page. Values are remembered until the theme changes: view/theme.js calls clearTokens() and
 * redraws every canvas, so a new theme shows at once. A value that points at another one
 * (var(--accent)) comes back worked out.
 * @param {string} name   e.g. '--accent'
 * @returns {string}
 */
export function token(name) {
  let v = tokenCache.get(name);
  if (v === undefined) {
    v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    tokenCache.set(name, v);
  }
  return v;
}

/**
 * Forgets every theme value read so far (the theme changed).
 * @returns {void}
 */
export function clearTokens() {
  tokenCache.clear();
}

/**
 * A theme value that is a plain number (a line width in px, an opacity).
 * @param {string} name
 * @param {number} fallback   used when the value is missing or not a number
 * @returns {number}
 */
export function tokenNumber(name, fallback) {
  const n = parseFloat(token(name));
  return Number.isFinite(n) ? n : fallback;
}

/**
 * A theme value that is a length, in CSS px now: '1.5rem' follows the window like the rest of the
 * page, '2px' and a bare number are px.
 * @param {string} name
 * @param {number} fallback   px, used when the value is missing
 * @returns {number}
 */
export function tokenPx(name, fallback) {
  const raw = token(name);
  const n = parseFloat(raw);
  if (!Number.isFinite(n)) return fallback;
  if (raw.endsWith('rem')) return n * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
  return n;
}
