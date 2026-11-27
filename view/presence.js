// Other players' pointers drawn over a pane: a small dot and their name in their colour. The pane
// turns each player's musical place (step, pitch or row) into pixels with its own zoom and scroll,
// so the pointer lands on the same note on every screen. A thin DOM layer: no canvas repaint.

import { el } from './widgets/dom.js';

/**
 * @typedef {Object} PresenceDot
 * @property {string} id      player id
 * @property {string} name
 * @property {number} color   0..11
 * @property {number} x       CSS px in the layer
 * @property {number} y
 */

/** @returns {{el: HTMLElement, update: (dots: PresenceDot[]) => void}} */
export function createPresenceLayer() {
  const root = el('div', 'presence-layer');
  /** @type {Map<string, HTMLElement>} */
  const shown = new Map();
  return {
    el: root,
    update(dots) {
      const ids = new Set(dots.map((d) => d.id));
      for (const [id, node] of shown) if (!ids.has(id)) { node.remove(); shown.delete(id); }
      for (const d of dots) {
        let node = shown.get(d.id);
        if (!node) {
          node = el('div', 'presence-dot');
          node.append(el('span', 'presence-name'));
          shown.set(d.id, node);
          root.append(node);
        }
        node.style.setProperty('--player-color', 'var(--track-' + d.color + ')');
        node.style.transform = 'translate(' + Math.round(d.x) + 'px,' + Math.round(d.y) + 'px)';
        const label = /** @type {HTMLElement} */ (node.firstChild);
        if (label.textContent !== d.name) label.textContent = d.name;
      }
    },
  };
}
