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
 * @property {boolean} [mod]
 * @property {number} [step]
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

/**
 * Reads a design token (a CSS variable on :root), for drawing on canvas in the same colours as
 * the page. Read once per draw, so a change of theme shows at the next draw.
 * @param {string} name   e.g. '--accent'
 * @returns {string}
 */
export function token(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
