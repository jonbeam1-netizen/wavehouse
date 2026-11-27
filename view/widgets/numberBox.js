// A number box (tempo). Drag it like a knob, or click it and type a value. While it is being typed
// in, updates leave the text alone, so a redraw cannot wipe what the player is typing.

import { el, markControl, markValue, setClass } from './dom.js';

/** @typedef {import('./dom.js').ParamDef} ParamDef */

/**
 * Builds a number box.
 * @param {{def: ParamDef, scope: string, label?: string, unit?: string, digits?: number}} opts
 *        unit: the text after the number (default def.unit). digits: decimals shown (default 2).
 * @returns {{el: HTMLElement, update: (state: {value: number, active?: boolean}) => void}}
 */
export function createNumberBox(opts) {
  const { def, scope } = opts;
  const digits = opts.digits !== undefined ? opts.digits : 2;
  // A div, not a label: a label would turn a click on the unit into typing, skipping the drag.
  const root = el('div', 'numbox');
  if (opts.label) root.append(el('span', 'numbox-caption', opts.label));
  const input = /** @type {HTMLInputElement} */ (el('input', 'numbox-input'));
  input.type = 'text';
  input.inputMode = 'decimal';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', opts.label || def.name);
  markControl(input, 'number', def, scope);
  const unit = el('span', 'numbox-unit', opts.unit !== undefined ? opts.unit : (def.unit || ''));
  root.append(input, unit);

  return {
    el: root,
    update(state) {
      const text = state.value.toFixed(digits);
      markValue(input, state.value);
      if (document.activeElement !== input) {
        if (input.value !== text) input.value = text;
        // Escape while typing puts this text back (input/keyboard.js).
        input.defaultValue = text;
      }
      input.size = Math.max(3, text.length);
      setClass(root, 'is-active', !!state.active);
    },
  };
}
