// The preset bar of the instrument window: the current patch name (with a mark once it was changed
// since loading), previous / next, the sound list (the same one as the Browser pane, with search
// and favourites), Init, A / B compare and Random.
//   A / B   two versions of the sound side by side: the button flips between them. The first flip
//           copies what you have to the other side, so you can change one and compare.
//   Random  turns the knobs to random places inside safe ranges (data/randomize.json). One undo step.
// The sampler's bar is the same with its own presets, without the kinds filter, A / B and Random
// (opts kinds: false, extras: false).
// Batch 3 (item 22 L): "Save preset" keeps the sound as it is now in My sounds, on this PC (it asks
// for a name first; appMine.js). The words: data/hints.json "screen" mine.saveBar.

import * as W from './widgets/index.js';
import { createSoundList } from './soundList.js';
import {
  ACTION_PRESET_OPEN, ACTION_PRESET_STEP, ACTION_PATCH_INIT, ACTION_CANCEL, ACTION_PATCH_AB, ACTION_PATCH_RANDOM,
  ACTION_MINE_ASK,
} from '../input/actions.js';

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
  if (title) { b.dataset.hint = title; b.setAttribute('aria-label', title); }
  return b;
}

/**
 * @param {{presets: Preset[], kinds?: boolean, extras?: boolean, words?: Object<string, any>, genres?: {id: string, name: string}[]}} ctx
 *        kinds: the list's filter by kind (default on); extras: A / B and Random (default on);
 *        words: data/hints.json "screen"; genres: item 81: the styles of the preset packs, for the list's style filter
 * @returns {{el: HTMLElement, update: (ui: UiState, trackId: string) => void}}
 */
export function createPresetBrowser(ctx) {
  const root = W.el('div', 'preset-bar');

  const prev = button('choice-step', '‹', ACTION_PRESET_STEP, 'Previous preset (of the ones the list shows)');
  prev.dataset.dir = '-1';
  const next = button('choice-step', '›', ACTION_PRESET_STEP, 'Next preset (of the ones the list shows)');
  next.dataset.dir = '1';
  const name = button('choice-name preset-name', '', ACTION_PRESET_OPEN, 'Browse presets');
  const nameText = W.el('span', 'choice-name-text');
  const changed = W.el('span', 'preset-changed', '•');
  changed.dataset.hint = 'Changed since it was loaded';
  name.append(nameText, changed, W.el('span', 'choice-caret'));
  const box = W.el('div', 'choice-box preset-box');
  box.append(prev, name, next);
  const init = button('pill-btn', 'Init', ACTION_PATCH_INIT, 'Start from the plain starting patch');
  const ab = button('pill-btn preset-ab', '', ACTION_PATCH_AB);
  const abA = W.el('span', 'ab-side', 'A');
  const abB = W.el('span', 'ab-side', 'B');
  ab.append(abA, abB);
  const random = button('pill-btn', 'Random', ACTION_PATCH_RANDOM, 'Turn the knobs to random places inside safe ranges (routes and LFO shapes stay). One undo step.');
  const w = ctx.words || {};
  const mine = button('pill-btn preset-mine', typeof w['mine.saveBar'] === 'string' ? w['mine.saveBar'] : 'Save preset', ACTION_MINE_ASK);
  mine.dataset.hint = 'mine.saveBar';
  const extras = ctx.extras !== false;
  ab.hidden = !extras;
  random.hidden = !extras;

  const pop = W.el('div', 'preset-pop');
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'preset-sheet');
  const list = createSoundList({ presets: ctx.presets, layout: 'grid', kinds: ctx.kinds !== false, search: ctx.kinds !== false, genres: ctx.genres });
  sheet.append(list.el);
  pop.append(backdrop, sheet);
  root.append(W.el('span', 'bar-caption', 'Preset'), box, init, ab, random, mine, pop);

  return {
    el: root,
    update(ui, trackId) {
      const patch = ui.patch[trackId] || { id: '', name: 'Init', changed: false };
      mine.dataset.id = trackId;
      W.setText(nameText, patch.name);
      changed.hidden = !patch.changed;
      pop.hidden = !ui.presetOpen;
      W.setClass(root, 'is-open', ui.presetOpen);
      const state = ui.synthUi && ui.synthUi.ab ? ui.synthUi.ab[trackId] : null;
      const side = state ? state.side : 'a';
      W.setClass(abA, 'is-on', side === 'a');
      W.setClass(abB, 'is-on', side === 'b');
      ab.dataset.hint = 'Compare two versions of this sound. You hear ' + side.toUpperCase() + ' now; click for ' + (side === 'a' ? 'B' : 'A')
        + (state && state.other ? '.' : ' (it starts as a copy of this one).');
      ab.setAttribute('aria-label', ab.dataset.hint);
      if (ui.presetOpen) list.update(ui, patch.id);
    },
  };
}
