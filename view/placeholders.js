// Named places for what later stages build, each showing a calm empty state until then. When a
// stage lands, its view replaces the matching function here (the workspace and the instrument
// panel only call these by name).

import * as W from './widgets/index.js';

/**
 * An empty state: a title and a line saying what will be here.
 * @param {string} title
 * @param {string} text
 * @returns {HTMLElement}
 */
export function emptyState(title, text) {
  const box = W.el('div', 'empty-state');
  box.append(W.el('p', 'empty-title', title), W.el('p', 'empty-text', text));
  return box;
}
