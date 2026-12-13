// Item 146: the pad's Drum picker. A panel that opens from the Drum box next to the pad's name (fixed
// to the screen at its usual size: the instrument window keeps it outside its scaled stage, like the
// sound picker, view/soundPicker.js). At the left the kinds of sound (Kicks, Snares, ... Effects:
// the headings of the Browser's Drum hits list, data/sounds.json "kinds"), each with how many drums
// it holds; at the right the drums of the kind shown, grouped by style with the kit's own style
// first, the pad's drum marked. The style captions stay at the top of the list while it scrolls.
// A search box finds drums by name, kind or style (then the list is grouped by kind, each drum with
// its style). A click picks (one undo step, the same edit as the old Drum list) and closes it; Up /
// Down step through the list; Escape or a click beside it closes it. It opens on the kind of sound
// the pad plays now. What it lists and in which order: view/drumPickList.js.

import * as W from './widgets/index.js';
import { iconSvg } from './drumIcons.js';
import { padName } from './soundBank.js';
import { padTypeOf } from '../song/song.js';
import { drumKinds, drumPickGroups, drumKindCounts, kindOfType, kitStyleOf, styleName } from './drumPickList.js';
import { ACTION_CANCEL, ACTION_DRUM_PICK, ACTION_DRUM_PICK_KIND, ACTION_DRUM_PICK_FIND, ACTION_DRUM_PICK_STEP } from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** The gap between the box it opens from and the panel, and from the screen's edges (px). */
const GAP = 3;
const EDGE = 4;

/**
 * @param {{defs: Defs}} ctx
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState, anchor: DOMRect|null) => void}}
 */
export function createDrumPicker(ctx) {
  const defs = ctx.defs;
  const types = defs.drums.types;
  const kinds = drumKinds(defs);
  const pop = W.el('div', 'dpk-pop');
  pop.hidden = true;
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet dpk-sheet');
  sheet.setAttribute('role', 'dialog');

  // ---- the head: what it is for, and the search box ----
  const title = W.el('p', 'menu-title dpk-title');
  const search = /** @type {HTMLInputElement} */ (W.el('input', 'text-field dpk-search'));
  search.type = 'search';
  search.placeholder = 'Name, kind or style';
  search.setAttribute('aria-label', 'Find a drum by name, kind or style');
  search.dataset.live = ACTION_DRUM_PICK_FIND;
  search.dataset.arrows = ACTION_DRUM_PICK_STEP;
  search.dataset.escape = ACTION_CANCEL;
  search.dataset.hint = 'Find a drum by name, kind or style (all the words typed). Up and Down pick the one above or below; Esc closes.';
  const head = W.el('div', 'dpk-head');
  head.append(title, search);

  // ---- the kinds, at the left ----
  const kindCol = W.el('div', 'dpk-kinds');
  kindCol.setAttribute('role', 'tablist');
  const kindButtons = kinds.map((k) => {
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'dpk-kind'));
    b.type = 'button';
    b.dataset.action = ACTION_DRUM_PICK_KIND;
    b.dataset.kind = k.id;
    b.setAttribute('role', 'tab');
    // The symbol of the first drum of that kind (a kick for Kicks, a cymbal for Rides).
    const first = types.findIndex((_, i) => kindOfType(defs, i) === k.id);
    const icon = iconSvg(first >= 0 ? types[first].icon : 'sound', 'dpk-kind-icon');
    const count = W.el('span', 'dpk-kind-count');
    b.append(icon, W.el('span', 'dpk-kind-name', k.name), count);
    b.dataset.hint = k.name + ': show these drums';
    kindCol.append(b);
    return { b, count, id: k.id, name: k.name };
  });

  // ---- the drums of the kind shown (or the search's results) ----
  const list = W.el('div', 'dpk-list');
  list.setAttribute('role', 'listbox');
  const none = W.el('p', 'dpk-none');
  none.hidden = true;
  /** One button per drum type, made once and moved between groups. @type {HTMLButtonElement[]} */
  const items = types.map((t, i) => {
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'dpk-item'));
    b.type = 'button';
    b.dataset.action = ACTION_DRUM_PICK;
    b.dataset.index = String(i);
    b.setAttribute('role', 'option');
    b.append(iconSvg(t.icon, 'dpk-item-icon'), W.el('span', 'dpk-item-name', t.name), W.el('span', 'dpk-item-style', styleName(defs, t.style)));
    b.dataset.hint = t.name + ' (' + styleName(defs, t.style) + '): click to put it on this pad';
    return b;
  });

  const body = W.el('div', 'dpk-body');
  const right = W.el('div', 'dpk-right');
  right.append(list, none);
  body.append(kindCol, right);
  const foot = W.el('p', 'dpk-foot', 'Click a drum to put it on the pad · ↑ ↓ step through the list · Esc closes');
  sheet.append(head, body, foot);
  pop.append(backdrop, sheet);

  /** What the list was last filled for (kind, search, first style), so it is built once per change. */
  let filled = '';
  /** The pad the panel was last opened for ('' = closed), so it is focused and scrolled once. */
  let openFor = '';
  /** The drum marked last, so the list scrolls to it only when it changes. */
  let shownCurrent = -1;

  /**
   * Scrolls the list (only the list: never the window round it) so a drum shows below its caption.
   * @param {HTMLElement} item
   * @param {boolean} middle   put it in the middle (on opening) instead of just into sight
   * @returns {void}
   */
  function bringIntoView(item, middle) {
    const box = list.getBoundingClientRect();
    const r = item.getBoundingClientRect();
    const group = item.closest('.dpk-group');
    const cap = group ? group.querySelector('.dpk-cap') : null;
    const capH = cap ? cap.getBoundingClientRect().height : 0;
    const top = r.top - box.top + list.scrollTop;
    if (middle) list.scrollTop = Math.max(0, top - (box.height - r.height) / 2);
    else if (r.top < box.top + capH) list.scrollTop = Math.max(0, top - capH - 2);
    else if (r.bottom > box.bottom) list.scrollTop = top + r.height - box.height + 2;
  }

  return {
    el: pop,
    update(song, ui, anchor) {
      const m = ui.drumPick;
      const t = m ? song.tracks[m.trackId] : null;
      const open = !!m && !!t && t.kind === 'drums' && !!anchor && m.pad >= 0 && m.pad < defs.drums.pads.length;
      pop.hidden = !open;
      if (!open || !m || !t || !anchor) { openFor = ''; shownCurrent = -1; return; }
      const current = padTypeOf(t, defs, m.pad);
      const patch = ui.patch[t.id];
      const firstStyle = kitStyleOf(defs, patch ? patch.id : '') || (types[current] ? types[current].style : '');
      W.setText(title, 'Pad ' + (m.pad + 1) + ' · ' + padName(t, defs, m.pad, song) + ': its drum');

      // The list, built again only when what it shows changed.
      const key = m.kind + '|' + m.query + '|' + firstStyle;
      const got = drumPickGroups(defs, { kind: m.kind, query: m.query, firstStyle });
      if (key !== filled) {
        filled = key;
        list.textContent = '';
        for (const g of got.groups) {
          const box = W.el('div', 'dpk-group');
          const grid = W.el('div', 'dpk-grid');
          for (const i of g.items) grid.append(items[i]);
          box.append(W.el('p', 'dpk-cap', g.caption), grid);
          list.append(box);
        }
        list.scrollTop = 0;
        shownCurrent = -1;
        W.setClass(list, 'is-search', got.search);
        none.hidden = got.order.length > 0;
        W.setText(none, got.search ? 'No drum matches “' + m.query.trim() + '”.' : 'No drums of this kind.');
      }

      // The kinds: the one shown lit (none while searching), how many each holds (or matches), and
      // a dot on the kind of the pad's drum.
      const counts = drumKindCounts(defs, m.query);
      const kindNow = kindOfType(defs, current);
      for (const k of kindButtons) {
        const n = counts[k.id] || 0;
        W.setText(k.count, String(n));
        const on = !got.search && k.id === m.kind;
        W.setClass(k.b, 'is-on', on);
        k.b.setAttribute('aria-selected', on ? 'true' : 'false');
        W.setClass(k.b, 'has-current', k.id === kindNow);
        W.setClass(k.b, 'is-empty', n === 0);
        k.b.dataset.hint = got.search ? k.name + ': ' + n + ' match' + (n === 1 ? '' : 'es') + '. Click to show all ' + k.name.toLowerCase() + ' (the search is emptied)' : k.name + ': show these drums';
      }
      items.forEach((b, i) => {
        W.setClass(b, 'is-current', i === current);
        b.setAttribute('aria-selected', i === current ? 'true' : 'false');
      });

      // The search box shows the text typed (emptied on opening and when a kind is clicked).
      if (document.activeElement !== search && search.value !== m.query) search.value = m.query;

      // Under the box it was opened from, its right edge at the box's (the box sits at the right of
      // the pad's head); above the box when there is no room below; inside the screen always.
      const box = sheet.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const left = Math.max(EDGE, Math.min(vw - box.width - EDGE, anchor.right - box.width));
      const below = anchor.bottom + GAP;
      const above = anchor.top - GAP - box.height;
      const top = below + box.height <= vh - EDGE ? below : above >= EDGE ? above : Math.max(EDGE, vh - box.height - EDGE);
      sheet.style.left = Math.round(left) + 'px';
      sheet.style.top = Math.round(top) + 'px';

      const padKey = t.id + '|' + m.pad;
      const opening = padKey !== openFor;
      if (opening) {
        openFor = padKey;
        search.value = m.query;
        search.focus({ preventScroll: true });
      }
      // The pad's drum in sight: in the middle on opening, just into sight after a step.
      if (current !== shownCurrent && got.order.includes(current)) {
        bringIntoView(items[current], opening || shownCurrent < 0);
      }
      shownCurrent = current;
    },
  };
}
