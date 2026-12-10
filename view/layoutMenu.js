// The Layout menu of the top bar: the built-in layouts (data/layouts.json), the player's own
// layouts (kept on this PC with the settings), "save current as", and the tile helpers. It only
// draws from the uiState; appWindows.js does the work. Switching a layout is instant.

import * as W from './widgets/index.js';
import {
  ACTION_CANCEL, ACTION_LAYOUT_APPLY, ACTION_LAYOUT_DRAFT, ACTION_LAYOUT_SAVE, ACTION_LAYOUT_RENAME_START,
  ACTION_LAYOUT_RENAME, ACTION_LAYOUT_REMOVE, ACTION_LAYOUT_RESET, ACTION_WIN_TILE,
} from '../input/actions.js';

/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * @param {string} cls
 * @param {string} text
 * @param {string} action
 * @param {string} [title]
 * @returns {HTMLButtonElement}
 */
function button(cls, text, action, title) {
  const b = /** @type {HTMLButtonElement} */ (W.el('button', cls, text));
  b.type = 'button';
  b.dataset.action = action;
  if (title) { b.dataset.hint = title; b.setAttribute('aria-label', title); }
  return b;
}

/**
 * @param {{layouts: {id: string, name: string, about?: string}[]}} ctx   the built-in layouts
 * @returns {{el: HTMLElement, update: (ui: UiState) => void}}
 */
export function createLayoutMenu(ctx) {
  const root = W.el('div', 'menu-pop menu-layout');
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet layout-sheet');
  root.append(backdrop, sheet);
  root.hidden = true;

  // The built-in layouts.
  /** @type {Map<string, HTMLButtonElement>} */
  const builtIn = new Map();
  const builtList = W.el('div', 'layout-list');
  for (const l of ctx.layouts) {
    const b = button('menu-item layout-item', '', ACTION_LAYOUT_APPLY, l.about || l.name);
    b.dataset.id = l.id;
    b.append(W.el('span', 'layout-tick'), W.el('span', 'layout-name', l.name), W.el('span', 'layout-about', l.about || ''));
    builtIn.set(l.id, b);
    builtList.append(b);
  }

  // The player's own.
  const ownTitle = W.el('p', 'menu-title', 'Your layouts');
  const ownList = W.el('div', 'layout-list');
  const ownNone = W.el('p', 'empty-note layout-none', 'None yet. Arrange the windows, type a name below and save.');
  const draft = /** @type {HTMLInputElement} */ (W.el('input', 'text-field layout-draft'));
  draft.dataset.hint = 'layout.name';
  draft.type = 'text';
  draft.spellcheck = false;
  draft.autocomplete = 'off';
  draft.maxLength = 28;
  draft.placeholder = 'Name';
  draft.dataset.change = ACTION_LAYOUT_DRAFT;
  draft.dataset.enter = ACTION_LAYOUT_SAVE;
  draft.setAttribute('aria-label', 'Name for the layout');
  const save = button('pill-btn layout-save', 'Save current as…', ACTION_LAYOUT_SAVE, 'Keep the windows as they are now, under this name');
  const saveRow = W.el('div', 'layout-save-row');
  saveRow.append(draft, save);

  // Tidy the desk.
  const gather = button('menu-item', 'Bring all into view', ACTION_WIN_TILE, 'Every open window back onto the desk as an ordinary window');
  gather.dataset.how = 'gather';
  const cascade = button('menu-item', 'Cascade', ACTION_WIN_TILE, 'The open windows one behind the other, each a step further in');
  cascade.dataset.how = 'cascade';
  const reset = button('menu-item', 'Reset to Default', ACTION_LAYOUT_RESET, 'Back to the tidy default layout');

  sheet.append(
    W.el('p', 'menu-title', 'Layouts'), builtList,
    W.el('div', 'menu-rule'), ownTitle, ownList, ownNone, saveRow,
    W.el('div', 'menu-rule'), gather, cascade, reset,
  );

  let ownKey = '';
  let wasOpen = false;

  return {
    el: root,
    update(ui) {
      const open = ui.menu === 'layout';
      root.hidden = !open;
      if (!open) { wasOpen = false; return; }
      const now = ui.win.layout;
      for (const [id, b] of builtIn) {
        W.setClass(b, 'is-current', id === now);
        b.setAttribute('aria-pressed', id === now ? 'true' : 'false');
      }
      const own = ui.ownLayouts || [];
      const key = JSON.stringify([own, now, ui.layoutRenaming]);
      if (key !== ownKey) {
        ownKey = key;
        ownList.replaceChildren(...own.map((name) => {
          const row = W.el('div', 'layout-row');
          if (ui.layoutRenaming === name) {
            const f = /** @type {HTMLInputElement} */ (W.el('input', 'text-field layout-rename'));
            f.type = 'text';
            f.spellcheck = false;
            f.maxLength = 28;
            f.value = name;
            f.defaultValue = name;
            f.dataset.change = ACTION_LAYOUT_RENAME;
            f.dataset.id = name;
            f.setAttribute('aria-label', 'New name for ' + name);
            row.append(f);
            // Put the cursor in the field (a view may move focus; it reads no device).
            queueMicrotask(() => { f.focus(); f.select(); });
            return row;
          }
          const b = button('menu-item layout-item', '', ACTION_LAYOUT_APPLY, 'Switch to ' + name);
          b.dataset.id = 'own:' + name;
          b.append(W.el('span', 'layout-tick'), W.el('span', 'layout-name', name));
          W.setClass(b, 'is-current', now === 'own:' + name);
          const ren = button('icon-btn', '✎', ACTION_LAYOUT_RENAME_START, 'Rename ' + name);
          ren.dataset.id = name;
          const del = button('icon-btn', '×', ACTION_LAYOUT_REMOVE, 'Remove ' + name);
          del.dataset.id = name;
          row.append(b, ren, del);
          return row;
        }));
      }
      ownNone.hidden = own.length > 0;
      // The name field starts with what was typed last; while the menu is open it is the player's.
      if (!wasOpen) { draft.value = ui.layoutDraft || ''; draft.defaultValue = draft.value; }
      wasOpen = true;
    },
  };
}
