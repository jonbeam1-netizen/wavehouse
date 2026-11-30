// An on/off control. Three looks: 'power' (a small round switch for a whole section), 'pill' (a
// labelled button with a light), 'square' (one letter, for mute and solo on a mixer strip).
// A click is reported by the input layer as a paramChange to the other value.

import { el, svg, markControl, markValue, setClass } from './dom.js';

/** @typedef {import('./dom.js').ParamDef} ParamDef */

/**
 * Builds a toggle.
 * @param {{def: ParamDef, scope: string, label?: string, look?: 'power'|'pill'|'square', tone?: 'accent'|'mute'|'solo'}} opts
 * @returns {{el: HTMLElement, update: (state: {value: number, off?: boolean}) => void}}
 */
export function createToggle(opts) {
  const look = opts.look || 'pill';
  const root = /** @type {HTMLButtonElement} */ (el('button', 'toggle toggle-' + look + (opts.tone ? ' tone-' + opts.tone : '')));
  root.type = 'button';
  markControl(root, 'toggle', opts.def, opts.scope);
  const label = opts.label || opts.def.name;
  root.setAttribute('aria-label', label);
  root.title = opts.def.hint ? label + ': ' + opts.def.hint : label;

  if (look === 'power') {
    const icon = svg('svg', { class: 'toggle-icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' });
    icon.append(
      svg('path', { d: 'M5.2 4.4a5 5 0 1 0 5.6 0' }),
      svg('line', { x1: 8, y1: 2.6, x2: 8, y2: 7.6 }),
    );
    root.append(icon);
  } else if (look === 'square') {
    root.textContent = label.slice(0, 1).toUpperCase();
  } else {
    root.append(el('span', 'toggle-led'), el('span', 'toggle-text', label));
  }

  return {
    el: root,
    update(state) {
      const on = state.value >= 0.5;
      root.setAttribute('aria-pressed', on ? 'true' : 'false');
      markValue(root, state.value);
      setClass(root, 'is-on', on);
      setClass(root, 'is-off', !!state.off);
    },
  };
}
