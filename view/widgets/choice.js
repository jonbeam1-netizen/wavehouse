// A choice: a stepper (arrows either side of the current name) with a drop list for long lists
// such as wavetables and filter types. Whether the list is open is the caller's state (uiState in
// the game): clicking the name sends choiceOpen, clicking beside the open list sends cancel, and
// picking an item sends a paramChange. It only draws.
// Its name is as wide as opts.width, or with no width given as its longest entry: picking another
// entry never changes its size (open list item 51). Item 154: a fixed list of short entries (a
// setting's choices) is never cut to "+..": its name is at least as wide as its longest entry, even
// with a width given or in a tight row. Lists of names that change or run long (instruments,
// patterns, the 280 drums) pass fit: false and are cut with dots when they do not fit.

import { el, markControl, markValue, setText, setClass } from './dom.js';
import { ACTION_CHOICE_OPEN, ACTION_CANCEL } from '../../input/actions.js';

/** @typedef {import('./dom.js').ParamDef} ParamDef */

/**
 * @typedef {Object} ChoiceState
 * @property {number} value        index into def.choices
 * @property {boolean} [open]      the drop list is showing
 * @property {boolean} [off]
 */

/** Longer lists than this are not fitted to their longest entry (item 154). */
const FIT_MAX = 64;

/**
 * Builds a choice control.
 * @param {{def: ParamDef, scope: string, label?: string, list?: boolean, width?: string, inline?: boolean, fit?: boolean}} opts
 *        list: has a drop list (default: when there are more than 4 choices).
 *        label: a small caption above. width: CSS width of the name.
 *        fit: the name is never narrower than its longest entry (default: true for a list without
 *        groups of at most FIT_MAX entries; item 154).
 *        inline: the open list sits in the page instead of floating (the gallery's state board).
 * @returns {{el: HTMLElement, update: (state: ChoiceState) => void}}
 */
export function createChoice(opts) {
  const { def, scope } = opts;
  const choices = def.choices || [];
  const hasList = opts.list !== undefined ? opts.list : choices.length > 4;

  const root = el('div', 'choice' + (opts.inline ? ' choice-inline' : ''));
  markControl(root, 'choice', def, scope);
  // What it does is said by the hint bar (view/hintBar.js, item 59), not a tooltip.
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
  const grouped = Array.isArray(def.choiceGroups) && def.choiceGroups.length > 0;
  const fit = opts.fit !== undefined ? opts.fit : !grouped && choices.length > 0 && choices.length <= FIT_MAX;
  if (opts.width) { name.style.width = opts.width; name.style.minWidth = opts.width; }
  // Item 154: at least as wide as the longest entry (inline, so it wins over a tight row's min-width: 0;
  // a min-width above the width wins, so with a width it is the wider of the two).
  if (fit) name.style.minWidth = 'max-content';
  const nameText = el('span', 'choice-name-text');
  if ((opts.width && !fit) || !choices.length) name.append(nameText);
  else {
    // No width given, or a fitted list (item 154): the box is as wide as its longest entry from the start, and stays so, so
    // picking another entry never pushes what is beside it. Every entry lies, unseen, in the same
    // place as the one shown (a grid of one cell): the widest sets the width.
    const stack = el('span', 'choice-name-stack');
    stack.append(nameText);
    for (const text of choices) {
      const ghost = el('span', 'choice-name-ghost', text);
      ghost.setAttribute('aria-hidden', 'true');
      stack.append(ghost);
    }
    name.append(stack);
  }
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
    // A def with choiceGroups ([{name, items: choice indices}], the drum types) lists its choices
    // under those captions, without numbers.
    const groups = Array.isArray(def.choiceGroups) && def.choiceGroups.length ? def.choiceGroups : null;
    const list = el('div', 'choice-list' + (groups ? ' is-grouped' : choices.length > 12 ? ' is-long' : ''));
    // A long list runs down the first column, then the second, so numbers read in order.
    list.style.setProperty('--rows', String(Math.ceil(choices.length / 2)));
    list.setAttribute('role', 'listbox');
    choices.forEach((text, i) => {
      const item = /** @type {HTMLButtonElement} */ (el('button', 'choice-item'));
      item.type = 'button';
      item.dataset.choiceIndex = String(i);
      item.setAttribute('role', 'option');
      if (!groups) item.append(el('span', 'choice-item-num', String(i + 1).padStart(2, '0')));
      item.append(el('span', 'choice-item-text', text));
      items.push(item);
      if (!groups) list.append(item);
    });
    if (groups) {
      const placed = new Set();
      const addGroup = (/** @type {string} */ caption, /** @type {number[]} */ ids) => {
        const box = el('div', 'choice-group');
        box.append(el('div', 'choice-group-name', caption));
        for (const i of ids) if (items[i] && !placed.has(i)) { placed.add(i); box.append(items[i]); }
        if (box.childElementCount > 1) list.append(box);
      };
      for (const g of groups) addGroup(String(g.name), Array.isArray(g.items) ? g.items : []);
      addGroup('Other', choices.map((_, i) => i));
    }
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
