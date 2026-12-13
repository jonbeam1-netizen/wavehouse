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
// Batch 1, in the Browser (opts preview): a click on a sound plays it (data-action soundPreview,
// appBrowser.js); a double-click or the small load button beside it loads it; a drag still does
// what it did. Each Browser list has its own search box (opts queryKey: 'kits', 'samplers',
// 'bank'; ui.browserQuery), the synth sounds keep the one shared with the instrument's list. Its
// words are in data/hints.json.
// Item 149 stage 3: kits marked shelf 'old' (data/presets.json) sit under an "Older kits" heading
// at the bottom of the list, folded until it is clicked (ui.olderKitsOpen, both kit lists). A search
// shows the older kits it finds even when folded. A kit id that left the list ("was") lights the kit
// that replaced it.

import * as W from './widgets/index.js';
import { iconSvg } from './drumIcons.js';
import { ACTION_PRESET_LOAD, ACTION_PRESET_FAV, ACTION_PRESET_SEARCH, ACTION_SOUND_PREVIEW, ACTION_BROWSER_SEARCH, ACTION_KITS_OLDER } from '../input/actions.js';

/** @typedef {import('../song/song.js').Preset} Preset */
/** @typedef {import('../uiState.js').UiState} UiState */

/** The kind filter that shows this player's favourites. */
export const FAV_TAG = '*fav';

/**
 * The presets a kind filter shows, in file order; with `ui`, also narrowed by the search text
 * and, for the Favourites kind, to this player's favourites. Item 81: with `ui`, also narrowed to
 * the style picked (ui.presetGenre, a preset pack) when the list has sounds with a style, and the
 * search text finds a sound by its name, its kind or its style ("trap bass").
 * @param {Preset[]} presets
 * @param {string} tag   '' for all
 * @param {UiState} [ui]
 * @param {string} [queryKey]   batch 1: the Browser's own search box this list reads (ui.browserQuery)
 *                              instead of the synth sounds' one
 * @returns {Preset[]}
 */
export function presetsForTag(presets, tag, ui, queryKey) {
  const su = ui && ui.synthUi ? ui.synthUi : null;
  const own = ui && queryKey && ui.browserQuery ? /** @type {any} */ (ui.browserQuery)[queryKey] : undefined;
  const typed = typeof own === 'string' ? own : su && su.query ? su.query : '';
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const favs = su ? su.favourites || [] : [];
  // The style filter only narrows a list that has styles (the synth sounds), and never a list
  // with its own search box.
  const genre = ui && !queryKey && ui.presetGenre && presets.some((p) => p.genre) ? ui.presetGenre : '';
  return presets.filter((p) => {
    if (tag === FAV_TAG) { if (!favs.includes(p.id)) return false; } else if (tag && p.tag !== tag) return false;
    if (genre && p.genre !== genre) return false;
    if (!words.length) return true;
    // Name, kind and style; the style both as its id and as its name, with and without signs
    // ("lofi", "lo-fi", "dnb", "drum bass").
    const style = p.genre ? p.genre + ' ' + (p.genreName || '') + ' ' + (p.genreName || '').replace(/[^A-Za-z0-9 ]/g, '') : '';
    const text = (p.name + ' ' + p.tag + ' ' + style).toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/**
 * A search box of a sound list. With a key it is one of the Browser's own boxes (batch 1).
 * @param {string} [queryKey]   'kits', 'samplers' or 'bank'; left out: the synth sounds' box
 * @param {Object<string, any>} [words]   data/hints.json "screen" (its placeholder)
 * @returns {HTMLInputElement}
 */
export function createSearchBox(queryKey, words) {
  const search = /** @type {HTMLInputElement} */ (W.el('input', 'text-field sound-search'));
  search.dataset.hint = 'browser.search';
  search.type = 'search';
  // Item 91: the words say what the box finds: the synth sounds by name, kind or style; the other
  // lists by name or kind; My sounds by name only.
  // Item 144: the built-in sounds' box finds drum hits by their style too ("trap kick").
  const key = !queryKey || queryKey === 'bank' ? 'browser.searchHolder' : queryKey === 'mine' ? 'browser.searchHolderName' : 'browser.searchHolderKind';
  const fallback = !queryKey || queryKey === 'bank' ? 'Name, kind or style' : queryKey === 'mine' ? 'Search by name' : 'Name or kind';
  search.placeholder = words && typeof words[key] === 'string' ? words[key] : fallback;
  search.setAttribute('aria-label', search.placeholder);
  if (queryKey) { search.dataset.live = ACTION_BROWSER_SEARCH; search.dataset.id = queryKey; }
  else search.dataset.live = ACTION_PRESET_SEARCH;
  return search;
}

/**
 * The text a search box should show: what is typed in it now.
 * @param {UiState} ui
 * @param {string} [queryKey]
 * @returns {string}
 */
function queryOf(ui, queryKey) {
  if (queryKey) return ui.browserQuery ? /** @type {any} */ (ui.browserQuery)[queryKey] || '' : '';
  return ui.synthUi && ui.synthUi.query ? ui.synthUi.query : '';
}

/**
 * @param {{presets: Preset[], layout: 'grid'|'column', kinds?: boolean, search?: boolean, bank?: boolean,
 *          preview?: boolean, queryKey?: string, words?: Object<string, any>, genres?: {id: string, name: string, short?: string}[]}} opts
 *        grid: sounds in columns (the instrument's preset list); column: one per line (the Browser).
 *        kinds: show the filter by kind (default true; off for the drum kits, which are one kind)
 *        search: show the search box (default: the same as kinds, or true with a queryKey)
 *        bank: the items are built-in sounds of the sound bank (a symbol, no star)
 *        preview: the Browser's way (batch 1): a click plays the sound, a double-click or the load
 *                 button loads it
 *        queryKey: the Browser's own search box this list reads ('kits', 'samplers', 'bank')
 *        words: data/hints.json "screen"
 *        genres: item 81: the styles of the preset packs (Defs.presets.genres). With any, a second
 *                row of filters shows under the kinds: All styles, then one per style
 * @returns {{el: HTMLElement, update: (ui: UiState, currentId: string) => number}}   update says how many show
 */
export function createSoundList(opts) {
  const presets = opts.presets;
  const withKinds = opts.kinds !== false;
  const withSearch = opts.search === undefined ? (withKinds || !!opts.queryKey) : opts.search;
  const tags = [...new Set(presets.map((p) => p.tag).filter(Boolean))];
  const root = W.el('div', 'sound-list sound-list-' + opts.layout + (withKinds ? '' : ' no-kinds'));
  /** @param {string} key @param {string} fallback @returns {string} */
  const say = (key, fallback) => (opts.words && typeof opts.words[key] === 'string' ? opts.words[key] : fallback);
  // Item 143: in the Browser (opts.preview) the two filter rows are small chips in one box, each row
  // led by a small word (Kind, Style), so Favourites is its star alone and "All styles" is All.
  const compact = !!opts.preview && withKinds;
  // (Its chips say the kinds in small letters with a capital, FX in capitals: narrower than all capitals.)
  /** @param {string} t @returns {string} */
  const kindLabel = (t) => (!compact ? t : t.length <= 2 ? t.toUpperCase() : t.charAt(0).toUpperCase() + t.slice(1));
  const tabs = W.createTabs({ group: 'presetTag', tabs: [{ id: '', label: 'All' }, { id: FAV_TAG, label: compact ? '★' : '★ Favourites' }, ...tags.map((t) => ({ id: t, label: kindLabel(t) }))] });
  tabs.el.classList.add('sound-kinds');
  tabs.el.hidden = !withKinds;
  // Item 81: the styles (the preset packs), a second row that narrows together with the kinds.
  const genres = withKinds && opts.genres ? opts.genres.filter((g) => presets.some((p) => p.genre === g.id)) : [];
  const styles = W.createTabs({ group: 'presetGenre', tabs: [{ id: '', label: compact ? 'All' : 'All styles' }, ...genres.map((g) => ({ id: g.id, label: compact && g.short ? g.short : g.name }))] });
  styles.el.classList.add('sound-kinds', 'sound-styles');
  styles.el.hidden = genres.length === 0;
  if (compact) {
    root.classList.add('has-filter-chips');
    tabs.el.prepend(W.el('span', 'sound-filter-label', say('browser.filterKind', 'Kind')));
    styles.el.prepend(W.el('span', 'sound-filter-label', say('browser.filterStyle', 'Style')));
    const fav = tabs.el.querySelector('[data-id="' + FAV_TAG + '"]');
    if (fav) fav.setAttribute('aria-label', 'Favourites');
    const allStyles = styles.el.querySelector('[data-id=""]');
    if (allStyles) allStyles.setAttribute('aria-label', 'All styles');
    for (const g of genres) {
      const b = styles.el.querySelector('[data-id="' + g.id + '"]');
      if (b && g.short && g.short !== g.name) b.setAttribute('aria-label', g.name);
    }
  }
  const search = createSearchBox(opts.queryKey, opts.words);
  search.hidden = !withSearch;
  const none = W.el('p', 'empty-note');
  none.hidden = true;
  const items = W.el('div', 'sound-items');
  // Item 149: the older kits, under a heading that folds them.
  const olderCount = presets.filter((p) => p.shelf === 'old').length;
  const older = W.el('div', 'sound-items sound-items-older');
  const olderHead = /** @type {HTMLButtonElement} */ (W.el('button', 'sound-older'));
  olderHead.type = 'button';
  olderHead.dataset.action = ACTION_KITS_OLDER;
  olderHead.dataset.hint = 'browser.olderKits';
  const olderMark = W.el('span', 'sound-older-mark', '▸');
  olderHead.append(olderMark, W.el('span', 'sound-older-name', 'Older kits'), W.el('span', 'sound-older-count', '· ' + olderCount));
  olderHead.hidden = olderCount === 0;
  older.hidden = true;
  // On screen: the kits of today first, the older ones under their heading.
  const inOrder = presets.filter((p) => p.shelf !== 'old').concat(presets.filter((p) => p.shelf === 'old'));
  /** @type {Map<string, {cell: HTMLElement, load: HTMLElement, fav: HTMLElement}>} */
  const byId = new Map();
  for (const p of presets) {
    const cell = W.el('div', 'sound-cell');
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'sound-item'));
    b.type = 'button';
    b.dataset.id = p.id;
    b.dataset.sound = p.id;
    if (opts.preview) {
      // The Browser: a click plays it, a double-click loads it (the words: data/hints.json).
      b.dataset.action = ACTION_SOUND_PREVIEW;
      b.dataset.dblaction = ACTION_PRESET_LOAD;
      b.dataset.hint = (opts.bank ? 'browser.bankSound|' : 'browser.sound|') + p.name;
    } else {
      b.dataset.action = ACTION_PRESET_LOAD;
      b.dataset.hint = opts.bank
        ? p.name + ': click to give it to the selected sampler (or the picked pad of the selected kit). Drag it onto a sampler, onto a pad row of a kit, or onto empty space for a new sampler.'
        : p.name + ': click to load it on the selected instrument. Drag it onto an instrument in the sequencer to change that instrument’s sound, or onto the sequencer’s last line for a new instrument.';
    }
    if (opts.bank) { b.classList.add('is-bank'); b.append(iconSvg('sound', 'sound-icon')); }
    b.append(W.el('span', 'sound-name', p.name), W.el('span', 'sound-tag', p.tag));
    const fav = /** @type {HTMLButtonElement} */ (W.el('button', 'sound-fav', '★'));
    fav.type = 'button';
    fav.dataset.action = ACTION_PRESET_FAV;
    fav.dataset.id = p.id;
    if (opts.preview) {
      // The load button: the same as a double-click (always there, dim until the pointer is near).
      const load = /** @type {HTMLButtonElement} */ (W.el('button', 'sound-load'));
      load.type = 'button';
      load.dataset.action = ACTION_PRESET_LOAD;
      load.dataset.id = p.id;
      load.dataset.hint = (opts.bank ? 'browser.loadBank|' : 'browser.load|') + p.name;
      load.setAttribute('aria-label', 'Load ' + p.name);
      load.append(iconSvg('load', 'sound-load-icon'));
      cell.append(b, load, fav);
    } else cell.append(b, fav);
    fav.hidden = !!opts.bank;
    byId.set(p.id, { cell, load: b, fav });
    (p.shelf === 'old' ? older : items).append(cell);
  }
  root.append(search, tabs.el, styles.el, items, olderHead, older, none);

  return {
    el: root,
    update(ui, currentId) {
      const su = ui.synthUi || { query: '', favourites: [] };
      const favs = su.favourites || [];
      if (withKinds) tabs.update({ selected: ui.presetTag });
      if (genres.length) styles.update({ selected: ui.presetGenre || '' });
      // The box keeps what is being typed; it is only set from outside when it differs (cleared).
      const typed = queryOf(ui, opts.queryKey);
      if (withSearch && document.activeElement !== search && search.value !== typed) search.value = typed;
      const filtered = withSearch || !!opts.queryKey;
      const shown = new Set(presetsForTag(presets, withKinds ? ui.presetTag : '', filtered ? ui : undefined, opts.queryKey).map((p) => p.id));
      // Item 84: every second line that shows is a touch lighter (counted over the lines a search left).
      let nth = 0;
      // Item 149: the older kits show when their heading is open, or when a search finds them.
      const searching = filtered && typed.trim() !== '';
      const olderOpen = !!ui.olderKitsOpen || searching;
      const olderShown = presets.filter((p) => p.shelf === 'old' && shown.has(p.id)).length;
      olderHead.hidden = olderCount === 0 || (searching && olderShown === 0);
      older.hidden = !olderOpen || olderShown === 0;
      W.setText(olderMark, olderOpen ? '▾' : '▸');
      olderHead.setAttribute('aria-expanded', olderOpen ? 'true' : 'false');
      W.setClass(olderHead, 'is-open', olderOpen);
      for (const p of inOrder) {
        const it = /** @type {{cell: HTMLElement, load: HTMLElement, fav: HTMLElement}} */ (byId.get(p.id));
        it.cell.hidden = !shown.has(p.id);
        W.setClass(it.cell, 'is-alt', shown.has(p.id) && (p.shelf !== 'old' || olderOpen) && nth++ % 2 === 1);
        const isFav = favs.includes(p.id);
        W.setClass(it.load, 'is-current', p.id === currentId || (!!currentId && Array.isArray(p.was) && p.was.includes(currentId)));
        W.setClass(it.load, 'is-dragged', !!ui.soundDrag && ui.soundDrag.sound === p.id);
        if (opts.preview) W.setClass(it.load, 'is-previewing', ui.previewId === p.id);
        W.setClass(it.fav, 'is-on', isFav);
        it.fav.dataset.hint = isFav ? 'Take ' + p.name + ' out of your favourites' : 'Add ' + p.name + ' to your favourites';
        it.fav.setAttribute('aria-pressed', isFav ? 'true' : 'false');
      }
      // A Browser list without a box of its own (the built-in sounds' groups) says nothing when empty.
      none.hidden = shown.size > 0 || (!!opts.queryKey && !withSearch);
      if (shown.size === 0) {
        W.setText(none, withKinds && ui.presetTag === FAV_TAG && !su.query
          ? 'No favourites yet. Click the star beside a sound to keep it here.'
          : opts.words && typeof opts.words['browser.noMatch'] === 'string' ? opts.words['browser.noMatch'] : 'No sound with that name here.');
      }
      return shown.size;
    },
  };
}
