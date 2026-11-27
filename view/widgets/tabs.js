// A tab strip. Each tab is a button with data-action="tabSelect", data-group and data-id, so a
// click arrives as { type: 'tabSelect', group, id }. Which tab is selected is the caller's state.

import { el, setClass } from './dom.js';
import { ACTION_TAB_SELECT } from '../../input/actions.js';

/**
 * Builds a tab strip.
 * @param {{group: string, tabs: {id: string, label: string}[], look?: 'line'|'segment'}} opts
 *        line: an underline under the chosen tab (section tabs); segment: joined buttons (modes).
 * @returns {{el: HTMLElement, update: (state: {selected: string}) => void}}
 */
export function createTabs(opts) {
  const root = el('div', 'tabs tabs-' + (opts.look || 'line'));
  root.setAttribute('role', 'tablist');
  /** @type {Map<string, HTMLElement>} */
  const buttons = new Map();
  for (const t of opts.tabs) {
    const b = /** @type {HTMLButtonElement} */ (el('button', 'tab', t.label));
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.dataset.action = ACTION_TAB_SELECT;
    b.dataset.group = opts.group;
    b.dataset.id = t.id;
    buttons.set(t.id, b);
    root.append(b);
  }
  return {
    el: root,
    update(state) {
      for (const [id, b] of buttons) {
        const on = id === state.selected;
        setClass(b, 'is-selected', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      }
    },
  };
}
