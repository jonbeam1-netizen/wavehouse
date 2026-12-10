// The link between an instrument and its mixer track, as it shows outside the mixer:
//
//   the number box   on every instrument's line in the sequencer and in the instrument window's
//                    bar. It shows the number of the mixer track the instrument plays into ("M" =
//                    straight into the master). It is a control (scope 'track:<id>', param
//                    'mixer'): drag it up or down, turn the wheel over it, or click it and type a
//                    number ("M" or 0 for the master); Ctrl + click sends it back to the master.
//                    Alt + click shows its strip in the mixer. Its small arrow (or a right click)
//                    opens its menu. Both boxes of one instrument always show the same number:
//                    they read the same song.
//   the menu         "next free mixer track", "show in mixer", and every mixer track by number and
//                    name, with the instruments that already play into it. One menu per place
//                    (the sequencer, each instrument window), shown under the box that asked
//                    (uiState.routeMenu says which). It is fixed to the screen, so a box inside the
//                    instrument window's scaled bar still gets its menu at the usual size.
//   the note         one line on the synth's Effects page and under a drum kit's rack: these
//                    effects are the instrument's own; its mixer track's slots come after them. A
//                    button shows that strip in the mixer.
//   route words      where a mixer track sends its sound and which mixer tracks send theirs into
//                    it, in plain words (the strips' hover hints, the foot of the slot column).
//
// It only draws: the input layer reads the data attributes, appMixer.js and app.js do the work.
// Every colour and size is a theme value (the --route-* ones in data/themes/default.json).

import * as W from './widgets/index.js';
import { TRACK_COLORS } from '../song/song.js';
import { mixerRoutes, routeFeeders, routeOf } from '../song/routes.js';
import { ACTION_ROUTE_MENU, ACTION_ROUTE_SET, ACTION_MIX_SHOW, ACTION_CANCEL } from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../uiState.js').UiState} UiState */

/** What the box says for the master. */
export const MASTER_MARK = 'M';

/**
 * A mixer track's colour as a CSS value (the default colour when it has none).
 * @param {Song} song
 * @param {number} n
 * @returns {string}
 */
export function mixerColor(song, n) {
  const mt = song.mixer[n];
  if (n === 0) return 'var(--mx-master-color)';
  return mt && mt.color >= 0 && mt.color < TRACK_COLORS ? 'var(--track-' + mt.color + ')' : 'var(--mx-default-color)';
}

/**
 * What a mixer track is called on screen: "Master", or its number and its name ("3 Bass bus",
 * or "3" while it has none).
 * @param {Song} song
 * @param {number} n
 * @returns {string}
 */
export function mixerWords(song, n) {
  const mt = song.mixer[n];
  if (n === 0) return 'Master';
  return mt && mt.name ? n + ' ' + mt.name : String(n);
}

/**
 * The instruments that play into a mixer track, in the order of the song.
 * @param {Song} song
 * @param {number} n
 * @returns {import('../song/song.js').Track[]}
 */
export function playersOf(song, n) {
  return song.trackOrder.map((id) => song.tracks[id]).filter((t) => t.mixer === n);
}

/* ---- Routes between mixer tracks, in words (the strips' hints, the slot column's foot) ---- */

/**
 * A route's amount as the knob writes it: "100 %", "40 %".
 * @param {number} amount   0..1
 * @returns {string}
 */
export function amountWords(amount) {
  return Math.round(amount * 100) + ' %';
}

/**
 * A mixer track as a place the sound goes: "the master", "mixer track 3 · Reverb" (long) or
 * "3 Reverb" / "3" (short, for lists).
 * @param {Song} song
 * @param {number} n
 * @param {boolean} long
 * @returns {string}
 */
export function placeWords(song, n, long) {
  if (n === 0) return 'the master';
  const mt = song.mixer[n];
  const name = mt && mt.name ? mt.name : '';
  return long ? 'mixer track ' + n + (name ? ' · ' + name : '') : n + (name ? ' ' + name : '');
}

/**
 * A list of places in words: "a", "a and b", "a, b and c".
 * @param {string[]} parts
 * @returns {string}
 */
function listWords(parts) {
  if (parts.length <= 1) return parts.join('');
  return parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
}

/**
 * Where a numbered mixer track sends its sound, in words, with the amount where it is not all of
 * it: "the master", "mixer track 3 · Reverb (40 %)", "the master and mixer tracks 3 Reverb (40 %)
 * and 5".
 * '' when it goes nowhere (no route left).
 * @param {Song} song
 * @param {number} n
 * @returns {string}
 */
export function routeWords(song, n) {
  const routes = mixerRoutes(song, n);
  /** @param {import('../song/routes.js').Route} r @param {boolean} long @returns {string} */
  const one = (r, long) => placeWords(song, r.to, long) + (r.amount < 1 ? ' (' + amountWords(r.amount) + ')' : '');
  if (routes.length <= 1) return routes.length ? one(routes[0], true) : '';
  // Several: "the master and mixer tracks 3 Reverb (40 %) and 5".
  const master = routes.find((r) => r.to === 0);
  const tracks = routes.filter((r) => r.to !== 0);
  const list = (tracks.length === 1 ? 'mixer track ' : 'mixer tracks ') + listWords(tracks.map((r) => one(r, false)));
  return master ? one(master, false) + ' and ' + list : list;
}

/**
 * The mixer tracks routed into one, in words: "2 Lead and 5 (40 %)". '' when none is.
 * @param {Song} song
 * @param {number} n
 * @returns {string}
 */
export function feederWords(song, n) {
  return listWords(routeFeeders(song, n).map((k) => {
    const r = routeOf(song, k, n);
    return placeWords(song, k, false) + (r && r.amount < 1 ? ' (' + amountWords(r.amount) + ')' : '');
  }));
}

/* ---- Pure helpers (appMixer.js uses them too) ---- */

/**
 * Where an effect sits in the mixer, found by its id.
 * @param {import('../song/song.js').Song} song
 * @param {string} fxId
 * @returns {{mixer: number, slot: number, fx: any}|null}
 */
export function findSlot(song, fxId) {
  for (let m = 0; m < song.mixer.length; m++) {
    const slots = song.mixer[m].slots;
    for (let s = 0; s < slots.length; s++) if (slots[s] && /** @type {any} */ (slots[s]).id === fxId) return { mixer: m, slot: s, fx: slots[s] };
  }
  return null;
}

/**
 * The mixer tracks a pump or compressor in a slot of mixer track `mixer` may follow, in the order
 * its choice lists them after its first entry: every numbered mixer track except its own.
 * @param {import('../song/song.js').Song} song
 * @param {number} mixer
 * @returns {number[]}
 */
export function slotFollowable(song, mixer) {
  const out = [];
  for (let n = 1; n < song.mixer.length; n++) if (n !== mixer) out.push(n);
  return out;
}

/**
 * The next free mixer track: the first numbered one that no instrument plays into and that has
 * nothing in its slots; else the first that no instrument plays into; else 0 (none is free).
 * @param {import('../song/song.js').Song} song
 * @returns {number}
 */
export function nextFreeMixer(song) {
  const used = new Set(song.trackOrder.map((id) => song.tracks[id].mixer));
  let loose = 0;
  for (let n = 1; n < song.mixer.length; n++) {
    if (used.has(n)) continue;
    if (song.mixer[n].slots.every((f) => !f)) return n;
    if (!loose) loose = n;
  }
  return loose;
}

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
 * The number box: the number, and a small arrow for its menu.
 * @param {{mixers: number, from: string, compact?: boolean}} opts   mixers: how many numbered mixer
 *        tracks there are; from: where the box sits ('seq', or the instrument window's id, which may
 *        be set later with setFrom); compact: the small look of a sequencer line
 * @returns {{el: HTMLElement, input: HTMLInputElement, setFrom: (from: string) => void,
 *            update: (song: Song, ui: UiState, trackId: string) => void}}
 */
export function createMixBox(opts) {
  const root = W.el('span', 'mixbox' + (opts.compact ? ' mixbox-compact' : ''));
  const choices = [MASTER_MARK];
  for (let n = 1; n <= opts.mixers; n++) choices.push(String(n));
  const def = { id: 'mixer', name: 'Mixer track', kind: /** @type {'choice'} */ ('choice'), min: 0, max: opts.mixers, default: 0, choices };
  const input = /** @type {HTMLInputElement} */ (W.el('input', 'mixbox-input'));
  input.type = 'text';
  input.inputMode = 'numeric';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.maxLength = 6;
  // The input layer reads these: a number box that moves in whole steps, "m" typed means 0, Alt +
  // click shows the strip in the mixer, a right click opens the menu.
  const d = input.dataset;
  d.control = 'number';
  d.param = def.id;
  d.kind = def.kind;
  d.min = '0';
  d.max = String(opts.mixers);
  d.default = '0';
  d.curve = 'lin';
  d.zero = MASTER_MARK.toLowerCase();
  d.altAction = ACTION_MIX_SHOW;
  d.context = ACTION_ROUTE_MENU;
  const more = button('mixbox-more', '▾', ACTION_ROUTE_MENU, 'The list of mixer tracks, the next free one, show it in the mixer');
  root.append(input, more);
  let shownKey = '';

  return {
    el: root,
    input,
    setFrom(from) { input.dataset.from = from; more.dataset.from = from; },
    update(song, ui, trackId) {
      const t = song.tracks[trackId];
      if (!t) return;
      const n = t.mixer;
      input.dataset.scope = 'track:' + t.id;
      input.dataset.track = t.id;
      input.dataset.from = input.dataset.from || opts.from;
      more.dataset.track = t.id;
      more.dataset.from = input.dataset.from;
      const text = n === 0 ? MASTER_MARK : String(n);
      if (input.dataset.value !== String(n)) input.dataset.value = String(n);
      if (document.activeElement !== input) {
        if (input.value !== text) input.value = text;
        // Escape while typing puts this text back (input/keyboard.js).
        input.defaultValue = text;
      }
      root.style.setProperty('--route-color', mixerColor(song, n));
      W.setClass(root, 'is-master', n === 0);
      W.setClass(root, 'is-active', ui.activeKey === 'track:' + t.id + '|mixer');
      const m = ui.routeMenu;
      W.setClass(root, 'is-menu', !!m && m.trackId === t.id && m.from === input.dataset.from);
      const key = t.id + '|' + t.name + '|' + n + '|' + mixerWords(song, n);
      if (key !== shownKey) {
        shownKey = key;
        const where = n === 0 ? 'straight into the master' : 'into mixer track ' + mixerWords(song, n);
        const say = 'Mixer track: ' + t.name + ' plays ' + where + '. Drag up or down, scroll, or click and type a number (M = master). '
          + 'Right click or ▾ for the list. Alt + click shows it in the mixer. Its volume and pan come first; the mixer track’s slots and fader come after.';
        input.dataset.hint = say;
        input.dataset.hint = say;
        input.setAttribute('aria-label', 'Mixer track of ' + t.name);
      }
    },
  };
}

/**
 * The menu of a number box. One per place it can open in.
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState, from: string, anchor: DOMRect|null) => void}}
 */
export function createRouteMenu() {
  const root = W.el('div', 'route-pop');
  root.hidden = true;
  // A see-through cover behind the menu: a click anywhere else closes it.
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet route-menu');
  const title = W.el('p', 'menu-title');
  const free = button('menu-item route-free', '', ACTION_ROUTE_SET);
  free.dataset.mixer = 'free';
  const show = button('menu-item', 'Show in mixer', ACTION_MIX_SHOW, 'Open the mixer with this instrument’s mixer track picked (also: Alt + click on the number)');
  const list = W.el('div', 'route-list');
  sheet.append(title, free, show, W.el('div', 'menu-rule'), list);
  root.append(backdrop, sheet);
  let listKey = '';

  return {
    el: root,
    update(song, ui, from, anchor) {
      const m = ui.routeMenu;
      const t = m ? song.tracks[m.trackId] : null;
      const open = !!m && !!t && m.from === from && !!anchor;
      root.hidden = !open;
      if (!m || !t || !open || !anchor) return;
      W.setText(title, t.name + ' plays into');
      const next = nextFreeMixer(song);
      free.dataset.track = t.id;
      free.disabled = next === 0;
      W.setText(free, next ? 'Next free mixer track (' + next + ')' : 'No free mixer track left');
      show.dataset.track = t.id;
      const key = t.id + '|' + t.mixer + '|' + song.mixer.map((mt, n) => mt.name + '/' + mt.color + '/' + playersOf(song, n).map((p) => p.name).join(',')).join('|');
      if (key !== listKey) {
        listKey = key;
        list.replaceChildren(...song.mixer.map((mt, n) => {
          const b = button('menu-item route-item', '', ACTION_ROUTE_SET);
          b.dataset.track = t.id;
          b.dataset.mixer = String(n);
          b.style.setProperty('--route-color', mixerColor(song, n));
          const players = playersOf(song, n).filter((p) => p.id !== t.id);
          W.setClass(b, 'is-current', n === t.mixer);
          W.setClass(b, 'is-used', players.length > 0 || n === t.mixer);
          const num = W.el('span', 'route-num', n === 0 ? MASTER_MARK : String(n));
          const name = W.el('span', 'route-name', n === 0 ? 'Master' : mt.name || '');
          const who = W.el('span', 'route-who', players.map((p) => p.name).join(', '));
          b.append(num, name, who);
          b.dataset.hint = (n === 0 ? 'Straight into the master' : 'Mixer track ' + mixerWords(song, n)) + (players.length ? ': ' + players.map((p) => p.name).join(', ') + ' play' + (players.length === 1 ? 's' : '') + ' there too' : '');
          return b;
        }));
      }
      // Under the box; above it when there is no room below. Fixed to the screen, at normal size.
      const box = sheet.getBoundingClientRect();
      const gap = 2;
      const below = anchor.bottom + gap + box.height <= window.innerHeight - 4;
      sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, anchor.left)) + 'px';
      sheet.style.top = (below ? anchor.bottom + gap : Math.max(4, anchor.top - gap - box.height)) + 'px';
      // The current mixer track in view in a long list.
      const current = /** @type {HTMLElement|null} */ (list.querySelector('.is-current'));
      if (current && (current.offsetTop < list.scrollTop || current.offsetTop + current.offsetHeight > list.scrollTop + list.clientHeight)) list.scrollTop = current.offsetTop - list.clientHeight / 2;
    },
  };
}

/**
 * The line on an instrument's effects: its mixer track's slots come after these.
 * @returns {{el: HTMLElement, update: (song: Song, trackId: string) => void}}
 */
export function createMixNote() {
  const root = W.el('div', 'route-note');
  const arrow = W.el('span', 'route-note-arrow', '↓');
  arrow.setAttribute('aria-hidden', 'true');
  const text = W.el('span', 'route-note-text');
  const show = button('pill-btn route-note-btn', 'Show in mixer', ACTION_MIX_SHOW, 'Open the mixer with this mixer track picked');
  root.append(arrow, text, show);
  let shown = '';
  return {
    el: root,
    update(song, trackId) {
      const t = song.tracks[trackId];
      root.hidden = !t;
      if (!t) return;
      show.dataset.track = t.id;
      root.style.setProperty('--route-color', mixerColor(song, t.mixer));
      const mt = song.mixer[t.mixer];
      const count = mt ? mt.slots.filter((f) => !!f).length : 0;
      const fx = count === 0 ? 'no effects in its slots yet' : count + (count === 1 ? ' effect' : ' effects') + ' in its slots';
      const say = t.mixer === 0
        ? 'These are ' + t.name + '’s own effects. After them its sound goes straight into the master (' + fx + '). Give it a mixer track of its own with the number box in the bar.'
        : 'These are ' + t.name + '’s own effects. After them its sound goes into mixer track ' + t.mixer + (mt && mt.name ? ' · ' + mt.name : '') + ' (' + fx + ', then its fader).';
      if (say !== shown) { shown = say; W.setText(text, say); }
    },
  };
}
