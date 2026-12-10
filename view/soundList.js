// The list of our built-in sounds, by kind (bass, lead, keys, pad...). One component, used in
// three places: the Browser pane, the preset list of the instrument window and the kit list of
// the drum panel. A click on a sound loads it onto the selected track (data-action presetLoad);
// dragging it (data-sound) onto an instrument's row in the sequencer gives that instrument the
// sound, and onto the sequencer's last line (or empty space there) makes a new instrument with it. The
// star beside a sound marks it as one of this player's favourites (kept in the browser, not in
// the song); the "Favourites" kind shows only those. Typing in the search box narrows the list by
// name. Players cannot load their own files: this lists only what the game comes with.
// The Browser also lists the built-in sounds of the sound bank with it (opts bank: their ids are
// "bank:<id>", they carry a small sound symbol, and have no favourite star).

import * as W from './widgets/index.js';
import { iconSvg } from './drumIcons.js';
import { ACTION_PRESET_LOAD, ACTION_PRESET_FAV, ACTION_PRESET_SEARCH } from '../input/actions.js';

/** @typedef {import('../song/song.js').Preset} Preset */
/** @typedef {import('../uiState.js').UiState} UiState */

/** The kind filter that shows this player's favourites. */
export const FAV_TAG = '*fav';

/**
 * The presets a kind filter shows, in file order; with `ui`, also narrowed by the search text
 * and, for the Favourites kind, to this player's favourites.
 * @param {Preset[]} presets
 * @param {string} tag   '' for all
 * @param {UiState} [ui]
 * @returns {Preset[]}
 */
export function presetsForTag(presets, tag, ui) {
  const su = ui && ui.synthUi ? ui.synthUi : null;
  const query = su && su.query ? su.query.trim().toLowerCase() : '';
  const favs = su ? su.favourites || [] : [];
  return presets.filter((p) => {
    if (tag === FAV_TAG) { if (!favs.includes(p.id)) return false; } else if (tag && p.tag !== tag) return false;
    return !query || p.name.toLowerCase().includes(query);
  });
}

/**
 * @param {{presets: Preset[], layout: 'grid'|'column', kinds?: boolean, search?: boolean, bank?: boolean}} opts
 *        grid: sounds in columns (the instrument's preset list); column: one per line (the Browser).
 *        kinds: show the filter by kind (default true; off for the drum kits, which are one kind)
 *        search: show the search box (default: the same as kinds)
 *        bank: the items are built-in sounds of the sound bank (a symbol, no star)
 * @returns {{el: HTMLElement, update: (ui: UiState, currentId: string) => void}}
 */
export function createSoundList(opts) {
  const presets = opts.presets;
  const withKinds = opts.kinds !== false;
  const withSearch = opts.search === undefined ? withKinds : opts.search;
  const tags = [...new Set(presets.map((p) => p.tag).filter(Boolean))];
  const root = W.el('div', 'sound-list sound-list-' + opts.layout + (withKinds ? '' : ' no-kinds'));
  const tabs = W.createTabs({ group: 'presetTag', tabs: [{ id: '', label: 'All' }, { id: FAV_TAG, label: '★ Favourites' }, ...tags.map((t) => ({ id: t, label: t }))] });
  tabs.el.classList.add('sound-kinds');
  tabs.el.hidden = !withKinds;
  const search = /** @type {HTMLInputElement} */ (W.el('input', 'text-field sound-search'));
  search.dataset.hint = 'browser.search';
  search.type = 'search';
  search.placeholder = 'Search by name';
  search.setAttribute('aria-label', 'Search sounds by name');
  search.dataset.live = ACTION_PRESET_SEARCH;
  search.hidden = !withSearch;
  const none = W.el('p', 'empty-note');
  none.hidden = true;
  const items = W.el('div', 'sound-items');
  /** @type {Map<string, {cell: HTMLElement, load: HTMLElement, fav: HTMLElement}>} */
  const byId = new Map();
  for (const p of presets) {
    const cell = W.el('div', 'sound-cell');
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'sound-item'));
    b.type = 'button';
    b.dataset.action = ACTION_PRESET_LOAD;
    b.dataset.id = p.id;
    b.dataset.sound = p.id;
    b.dataset.hint = opts.bank
      ? p.name + ': click to give it to the selected sampler (or the picked pad of the selected kit). Drag it onto a sampler, onto a pad row of a kit, or onto empty space for a new sampler.'
      : p.name + ': click to load it on the selected instrument. Drag it onto an instrument in the sequencer to change that instrument’s sound, or onto the sequencer’s last line for a new instrument.';
    if (opts.bank) { b.classList.add('is-bank'); b.append(iconSvg('sound', 'sound-icon')); }
    b.append(W.el('span', 'sound-name', p.name), W.el('span', 'sound-tag', p.tag));
    const fav = /** @type {HTMLButtonElement} */ (W.el('button', 'sound-fav', '★'));
    fav.type = 'button';
    fav.dataset.action = ACTION_PRESET_FAV;
    fav.dataset.id = p.id;
    cell.append(b, fav);
    fav.hidden = !!opts.bank;
    byId.set(p.id, { cell, load: b, fav });
    items.append(cell);
  }
  root.append(search, tabs.el, items, none);

  return {
    el: root,
    update(ui, currentId) {
      const su = ui.synthUi || { query: '', favourites: [] };
      const favs = su.favourites || [];
      if (withKinds) tabs.update({ selected: ui.presetTag });
      // The box keeps what is being typed; it is only set from outside when it differs (cleared).
      if (withSearch && document.activeElement !== search && search.value !== (su.query || '')) search.value = su.query || '';
      const shown = new Set(presetsForTag(presets, withKinds ? ui.presetTag : '', withSearch ? ui : undefined).map((p) => p.id));
      for (const p of presets) {
        const it = /** @type {{cell: HTMLElement, load: HTMLElement, fav: HTMLElement}} */ (byId.get(p.id));
        it.cell.hidden = !shown.has(p.id);
        const isFav = favs.includes(p.id);
        W.setClass(it.load, 'is-current', p.id === currentId);
        W.setClass(it.load, 'is-dragged', !!ui.soundDrag && ui.soundDrag.sound === p.id);
        W.setClass(it.fav, 'is-on', isFav);
        it.fav.dataset.hint = isFav ? 'Take ' + p.name + ' out of your favourites' : 'Add ' + p.name + ' to your favourites';
        it.fav.setAttribute('aria-pressed', isFav ? 'true' : 'false');
      }
      none.hidden = shown.size > 0;
      if (shown.size === 0) {
        W.setText(none, withKinds && ui.presetTag === FAV_TAG && !su.query
          ? 'No favourites yet. Click the star beside a sound to keep it here.'
          : 'No sound with that name here.');
      }
    },
  };
}
