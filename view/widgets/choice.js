// A choice: a stepper (arrows either side of the current name) with a drop list for long lists
// such as wavetables and filter types. Whether the list is open is the caller's state (uiState in
// the game): clicking the name sends choiceOpen, clicking beside the open list sends cancel, and
// picking an item sends a paramChange. It only draws.

import { el, markControl, markValue, setText, setClass } from './dom.js';
import { ACTION_CHOICE_OPEN, ACTION_CANCEL } from '../../input/actions.js';

/** @typedef {import('./dom.js').ParamDef} ParamDef */

/**
 * @typedef {Object} ChoiceState
 * @property {number} value        index into def.choices
 * @property {boolean} [open]      the drop list is showing
 * @property {boolean} [off]
 */

/**
 * Builds a choice control.
 * @param {{def: ParamDef, scope: string, label?: string, list?: boolean, width?: string, inline?: boolean}} opts
 *        list: has a drop list (default: when there are more than 4 choices).
 *        label: a small caption above. width: CSS width of the name.
 *        inline: the open list sits in the page instead of floating (the gallery's state board).
 * @returns {{el: HTMLElement, update: (state: ChoiceState) => void}}
 */
export function createChoice(opts) {
  const { def, scope } = opts;
  const choices = def.choices || [];
  const hasList = opts.list !== undefined ? opts.list : choices.length > 4;

  const root = el('div', 'choice' + (opts.inline ? ' choice-inline' : ''));
  markControl(root, 'choice', def, scope);
  if (def.hint) root.title = def.hint;
  if (opts.label) root.append(el('span', 'choice-caption', opts.label));

  const box = el('div', 'choice-box');
  const prev = /** @type {HTMLButtonElement} */ (el('button', 'choice-step', '‹'));
  prev.type = 'button';
  prev.dataset.choiceStep = '-1';
  prev.setAttribute('aria-label', 'Previous ' + def.name);
  prev.tabIndex = -1;
  const next = /** @type {HTMLButtonElement} */ (el('button', 'choice-step', '›'));
  next.type = 'button';
  next.dataset.choiceStep = '1';
  next.setAttribute('aria-label', 'Next ' + def.name);
  next.tabIndex = -1;

  const name = /** @type {HTMLButtonElement} */ (el('button', 'choice-name'));
  name.type = 'button';
  name.setAttribute('aria-label', def.name);
  if (opts.width) { name.style.width = opts.width; name.style.minWidth = opts.width; }
  const nameText = el('span', 'choice-name-text');
  name.append(nameText);
  if (hasList) {
    name.dataset.action = ACTION_CHOICE_OPEN;
    name.dataset.scope = scope;
    name.dataset.param = def.id;
    name.setAttribute('aria-haspopup', 'listbox');
    name.append(el('span', 'choice-caret'));
  }
  box.append(prev, name, next);
  root.append(box);

  /** @type {HTMLElement[]} */
  const items = [];
  const pop = el('div', 'choice-pop');
  if (hasList) {
    if (!opts.inline) {
      // A see-through cover behind the list: a click anywhere else closes it.
      const backdrop = el('div', 'choice-backdrop');
      backdrop.dataset.action = ACTION_CANCEL;
      pop.append(backdrop);
    }
    const list = el('div', 'choice-list' + (choices.length > 12 ? ' is-long' : ''));
    // A long list runs down the first column, then the second, so numbers read in order.
    list.style.setProperty('--rows', String(Math.ceil(choices.length / 2)));
    list.setAttribute('role', 'listbox');
    choices.forEach((text, i) => {
      const item = /** @type {HTMLButtonElement} */ (el('button', 'choice-item'));
      item.type = 'button';
      item.dataset.choiceIndex = String(i);
      item.setAttribute('role', 'option');
      item.append(el('span', 'choice-item-num', String(i + 1).padStart(2, '0')), el('span', 'choice-item-text', text));
      items.push(item);
      list.append(item);
    });
    pop.append(list);
    root.append(pop);
  }

  return {
    el: root,
    update(state) {
      const i = Math.round(state.value);
      setText(nameText, choices[i] !== undefined ? choices[i] : String(i));
      markValue(root, i);
      const open = hasList && !!state.open;
      setClass(root, 'is-open', open);
      setClass(root, 'is-off', !!state.off);
      if (hasList) name.setAttribute('aria-expanded', open ? 'true' : 'false');
      items.forEach((item, k) => {
        setClass(item, 'is-current', k === i);
        item.setAttribute('aria-selected', k === i ? 'true' : 'false');
      });
    },
  };
}
