// The preset bar of the instrument window: the current patch name (with a mark once it was changed
// since loading), previous / next, the sound list (the same one as the Browser pane) and Init.

import * as W from './widgets/index.js';
import { createSoundList } from './soundList.js';
import { ACTION_PRESET_OPEN, ACTION_PRESET_STEP, ACTION_PATCH_INIT, ACTION_CANCEL } from '../input/actions.js';

/** @typedef {import('../song/song.js').Preset} Preset */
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
  if (title) { b.title = title; b.setAttribute('aria-label', title); }
  return b;
}

/**
 * @param {{presets: Preset[]}} ctx
 * @returns {{el: HTMLElement, update: (ui: UiState, trackId: string) => void}}
 */
export function createPresetBrowser(ctx) {
  const root = W.el('div', 'preset-bar');

  const prev = button('choice-step', '‹', ACTION_PRESET_STEP, 'Previous preset');
  prev.dataset.dir = '-1';
  const next = button('choice-step', '›', ACTION_PRESET_STEP, 'Next preset');
  next.dataset.dir = '1';
  const name = button('choice-name preset-name', '', ACTION_PRESET_OPEN, 'Browse presets');
  const nameText = W.el('span', 'choice-name-text');
  const changed = W.el('span', 'preset-changed', '•');
  changed.title = 'Changed since it was loaded';
  name.append(nameText, changed, W.el('span', 'choice-caret'));
  const box = W.el('div', 'choice-box preset-box');
  box.append(prev, name, next);
  const init = button('pill-btn', 'Init', ACTION_PATCH_INIT, 'Start from the plain starting patch');

  const pop = W.el('div', 'preset-pop');
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'preset-sheet');
  const list = createSoundList({ presets: ctx.presets, layout: 'grid' });
  sheet.append(list.el);
  pop.append(backdrop, sheet);
  root.append(W.el('span', 'bar-caption', 'Preset'), box, init, pop);

  return {
    el: root,
    update(ui, trackId) {
      const patch = ui.patch[trackId] || { id: '', name: 'Init', changed: false };
      W.setText(nameText, patch.name);
      changed.hidden = !patch.changed;
      pop.hidden = !ui.presetOpen;
      W.setClass(root, 'is-open', ui.presetOpen);
      if (ui.presetOpen) list.update(ui, patch.id);
    },
  };
}
