// Item 87: the top bar's tempo box, the FL way. The whole beats per minute and the hundredths are
// two drag zones: dragging up or down on the whole part moves 1 BPM per few pixels (steady, the
// same at any tempo), on the hundredths 0.01 BPM; the wheel over the whole part is 1 BPM a notch,
// over the hundredths (or with Shift) 0.01. A double-click types a value (Enter keeps it, Escape
// puts the old one back); Ctrl+click goes back to 120. The pixels per step are the input layer's
// (data/keymap.json "drag" stepPixels); what one step is worth is said here on each zone
// (data-drag-step, data-wheel-step, data-wheel-fine), so the input layer stays general.
// Nothing here listens to the mouse: input/pointer.js does (build rule 8).

import * as W from './widgets/index.js';
import { markControl, markValue } from './widgets/dom.js';

/** @typedef {import('./widgets/dom.js').ParamDef} ParamDef */

/**
 * @param {{def: ParamDef, scope: string, unit: string}} opts
 * @returns {{el: HTMLElement, update: (state: {value: number, active?: boolean}) => void}}
 */
export function createTempoBox(opts) {
  const { def, scope } = opts;
  const root = W.el('div', 'numbox tempo-box');
  const field = W.el('span', 'tempo-field');
  /**
   * @param {string} cls
   * @param {string} step   BPM per drag step and per wheel notch
   * @param {string} hint   data/hints.json key
   * @returns {HTMLElement}
   */
  const zone = (cls, step, hint) => {
    const z = W.el('span', 'tempo-zone ' + cls);
    markControl(z, 'number', def, scope);
    z.dataset.dragStep = step;
    z.dataset.wheelStep = step;
    z.dataset.wheelFine = '0.01';
    z.dataset.typeIn = '1';
    z.dataset.hint = hint;
    return z;
  };
  const whole = zone('tempo-whole', '1', 'top.tempo.whole');
  const frac = zone('tempo-frac', '0.01', 'top.tempo.frac');
  // The field to type in: on top of the two zones, seen only while it has the keyboard.
  const input = /** @type {HTMLInputElement} */ (W.el('input', 'numbox-input tempo-input'));
  input.type = 'text';
  input.inputMode = 'decimal';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.tabIndex = -1;
  input.setAttribute('aria-label', def.name);
  markControl(input, 'number', def, scope);
  input.dataset.hint = 'top.tempo.type';
  field.append(whole, W.el('span', 'tempo-dot', '.'), frac, input);
  root.append(field, W.el('span', 'numbox-unit', opts.unit));

  return {
    el: root,
    update(state) {
      const v = Math.round(state.value * 100) / 100;
      const text = v.toFixed(2);
      const [w, f] = text.split('.');
      W.setText(whole, w);
      W.setText(frac, f);
      for (const z of [whole, frac, input]) markValue(z, v);
      if (document.activeElement !== input) {
        if (input.value !== text) input.value = text;
        // Escape while typing puts this text back (input/keyboard.js).
        input.defaultValue = text;
      }
      W.setClass(root, 'is-active', !!state.active);
      W.setClass(root, 'is-typing', document.activeElement === input);
    },
  };
}
