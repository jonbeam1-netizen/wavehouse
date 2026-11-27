// A modulation source chip (an envelope, an LFO, a macro, velocity...). The player drags it onto
// a knob to assign it; the input layer sees data-mod-source and sends modDrag and modAssign.
// It shows how many knobs the source already moves, and an optional small activity light.

import { el, setText, setClass } from './dom.js';

/**
 * @typedef {Object} ModChipState
 * @property {number} [count]      how many targets this source moves now
 * @property {boolean} [dragging]  this chip is being dragged
 * @property {number} [level]      0..1, the source's output now (drawn as a small bar), undefined = none
 */

/**
 * Builds a modulation source chip.
 * @param {{source: {id: string, name: string}}} opts
 * @returns {{el: HTMLElement, update: (state: ModChipState) => void}}
 */
export function createModChip(opts) {
  const root = el('div', 'modchip');
  root.dataset.modSource = opts.source.id;
  root.title = 'Drag ' + opts.source.name + ' onto a knob to modulate it';
  const grip = el('span', 'modchip-grip');
  grip.setAttribute('aria-hidden', 'true');
  const name = el('span', 'modchip-name', opts.source.name);
  const level = el('span', 'modchip-level');
  const count = el('span', 'modchip-count');
  root.append(grip, name, level, count);

  return {
    el: root,
    update(state) {
      const n = state.count || 0;
      setText(count, n ? String(n) : '');
      setClass(root, 'has-targets', n > 0);
      setClass(root, 'is-dragging', !!state.dragging);
      if (state.level === undefined) level.style.display = 'none';
      else {
        level.style.display = '';
        level.style.setProperty('--level', Math.min(1, Math.max(0, state.level)).toFixed(3));
      }
    },
  };
}
