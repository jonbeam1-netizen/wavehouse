// The phone bar (item 64, phone mode part 2): a row of tabs along the foot of the screen, one per
// window: Sequencer, Piano roll, Playlist, Mixer, Instrument (the picked track's), Browser. A tap
// shows that window alone, full screen (the action phoneTab { id }; appWindows.js). The tab on show
// is lit. Each tab keeps its place and size, so nothing moves when another one is picked.
// Words: data/hints.json, screen "phone.tab.<id>". Looks: view/phone.css, theme group "Phone".
// The symbols are our own line drawings on a 20 x 20 grid.

import * as W from './widgets/index.js';
import { ACTION_PHONE_TAB, ACTION_COPY, ACTION_PASTE, ACTION_DUPLICATE } from '../input/actions.js';

/** The tabs, in order, with their symbols (SVG path text) and the words used when hints.json has none. */
const TABS = [
  // Rows of steps: three rows of small squares.
  { id: 'sequencer', label: 'Sequencer', icon: 'M3 4.5h3v3H3zM8.5 4.5h3v3h-3zM14 4.5h3v3h-3zM3 12.5h3v3H3zM14 12.5h3v3h-3zM8.5 8.5h3v3h-3z' },
  // Notes on a grid: bars of different lengths at different heights.
  { id: 'pianoroll', label: 'Piano roll', icon: 'M2.5 3.5v13M2.5 5h6v2.5h-6zM7 9h7v2.5H7zM11.5 13h6v2.5h-6z' },
  // Blocks on lanes.
  { id: 'playlist', label: 'Playlist', icon: 'M2.5 4h7v3.5h-7zM11 4h6.5v3.5H11zM5.5 12.5h9v3.5h-9zM2 10h16' },
  // Two faders.
  { id: 'mixer', label: 'Mixer', icon: 'M6 2.5v15M14 2.5v15M3.5 11h5v3h-5zM11.5 5.5h5v3h-5z' },
  // A wave in a box.
  { id: 'instrument', label: 'Instrument', icon: 'M2.5 3.5h15v13h-15zM5 10c1.4-4 2.8-4 4.2 0s2.8 4 4.2 0' },
  // A list with a search lens.
  { id: 'browser', label: 'Browser', icon: 'M2.5 4.5h8M2.5 8.5h6M2.5 12.5h5M13.5 9.5a3 3 0 1 0 0 6a3 3 0 1 0 0-6zM15.7 15.2l2.3 2.3' },
];

/**
 * @param {{screen?: Object<string, any>}} ctx   screen: data/hints.json "screen" (the words)
 * @returns {{el: HTMLElement, update: (ui: import('../uiState.js').UiState) => void}}
 */
export function createPhoneBar(ctx) {
  const words = ctx.screen || {};
  const el = W.el('nav', 'phone-bar');
  el.setAttribute('aria-label', typeof words['phone.bar'] === 'string' ? words['phone.bar'] : 'Windows');
  /** @type {Map<string, HTMLButtonElement>} */
  const tabs = new Map();
  for (const t of TABS) {
    const label = typeof words['phone.tab.' + t.id] === 'string' ? words['phone.tab.' + t.id] : t.label;
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'phone-tab'));
    b.type = 'button';
    b.dataset.action = ACTION_PHONE_TAB;
    b.dataset.id = t.id;
    const s = W.svg('svg', { class: 'phone-tab-icon', viewBox: '0 0 20 20', 'aria-hidden': 'true' });
    s.append(W.svg('path', { d: t.icon }));
    b.append(s, W.el('span', 'phone-tab-name', label));
    tabs.set(t.id, b);
    el.append(b);
  }
  let shown = '';
  return {
    el,
    update(ui) {
      if (ui.phoneTab === shown) return;
      shown = ui.phoneTab;
      for (const [id, b] of tabs) {
        W.setClass(b, 'is-on', id === shown);
        b.setAttribute('aria-pressed', id === shown ? 'true' : 'false');
      }
    },
  };
}

/**
 * Item 64: Copy, Paste and Duplicate as buttons, for the piano roll's and the playlist's tool rows in
 * phone mode (a phone has no Ctrl+C). They send the same actions as the keys, which act in the window
 * in front: the one on show.
 * @param {Object<string, any>|undefined} screen   data/hints.json "screen"
 * @param {string} cls   the class of the pane's own clusters
 * @returns {HTMLElement}
 */
export function createEditButtons(screen, cls) {
  const words = screen || {};
  const say = (/** @type {string} */ key, /** @type {string} */ dflt) => (typeof words[key] === 'string' ? words[key] : dflt);
  const c = W.el('span', cls + ' phone-edit');
  for (const [action, key, dflt] of [[ACTION_COPY, 'copy', 'Copy'], [ACTION_PASTE, 'paste', 'Paste'], [ACTION_DUPLICATE, 'duplicate', 'Dup']]) {
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn phone-edit-btn', say('phone.' + key, dflt)));
    b.type = 'button';
    b.dataset.action = action;
    b.dataset.hint = 'phone.' + key + '|' + say('phone.' + key + 'Hint', dflt);
    b.setAttribute('aria-label', say('phone.' + key + 'Hint', dflt));
    c.append(b);
  }
  return c;
}
