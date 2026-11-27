// The list of our built-in sounds, by kind (bass, lead, keys, pad...). One component, used in two
// places: the Browser pane and the preset list of the instrument window. A click on a sound loads
// it onto the selected track (data-action presetLoad); dragging it (data-sound) onto the track list
// or the sequencer makes a new track with it. Players cannot load their own files: this lists only
// what the game comes with.

import * as W from './widgets/index.js';
import { ACTION_PRESET_LOAD } from '../input/actions.js';

/** @typedef {import('../song/song.js').Preset} Preset */
/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * The presets a kind filter shows, in file order.
 * @param {Preset[]} presets
 * @param {string} tag   '' for all
 * @returns {Preset[]}
 */
export function presetsForTag(presets, tag) {
  return tag ? presets.filter((p) => p.tag === tag) : presets;
}

/**
 * @param {{presets: Preset[], layout: 'grid'|'column', kinds?: boolean}} opts
 *        grid: sounds in columns (the instrument's preset list); column: one per line (the Browser).
 *        kinds: show the filter by kind (default true; off for the drum kits, which are one kind)
 * @returns {{el: HTMLElement, update: (ui: UiState, currentId: string) => void}}
 */
export function createSoundList(opts) {
  const presets = opts.presets;
  const withKinds = opts.kinds !== false;
  const tags = [...new Set(presets.map((p) => p.tag).filter(Boolean))];
  const root = W.el('div', 'sound-list sound-list-' + opts.layout + (withKinds ? '' : ' no-kinds'));
  const tabs = W.createTabs({ group: 'presetTag', tabs: [{ id: '', label: 'All' }, ...tags.map((t) => ({ id: t, label: t }))] });
  tabs.el.classList.add('sound-kinds');
  tabs.el.hidden = !withKinds;
  const items = W.el('div', 'sound-items');
  /** @type {Map<string, HTMLElement>} */
  const byId = new Map();
  for (const p of presets) {
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'sound-item'));
    b.type = 'button';
    b.dataset.action = ACTION_PRESET_LOAD;
    b.dataset.id = p.id;
    b.dataset.sound = p.id;
    b.title = p.name + ': click to load on the selected track, drag onto the tracks for a new track';
    b.append(W.el('span', 'sound-name', p.name), W.el('span', 'sound-tag', p.tag));
    byId.set(p.id, b);
    items.append(b);
  }
  root.append(tabs.el, items);

  return {
    el: root,
    update(ui, currentId) {
      if (withKinds) tabs.update({ selected: ui.presetTag });
      for (const p of presets) {
        const b = /** @type {HTMLElement} */ (byId.get(p.id));
        b.hidden = withKinds && !!ui.presetTag && p.tag !== ui.presetTag;
        W.setClass(b, 'is-current', p.id === currentId);
        W.setClass(b, 'is-dragged', !!ui.soundDrag && ui.soundDrag.sound === p.id);
      }
    },
  };
}
