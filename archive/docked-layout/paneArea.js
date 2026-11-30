// The docked panes in the middle of the workspace: Playlist, Sequencer, Piano roll, Clips and
// Mixer, stacked top to bottom in a fixed order. Each can be shown or hidden from the top bar;
// the ones shown share the height, and the splitter at the top of each pane moves the line
// between it and the pane above. Not free-floating windows: everything stays docked, so it works
// in a small window (there, fewer panes are shown at once: uiState.js fitPanes).
// Each pane is a named empty state until its stage builds it (view/placeholders.js).

import * as W from './widgets/index.js';
import { PANES, PANE_DEFAULT_SIZE } from '../uiState.js';
import { PANE_PLACES, emptyState } from './placeholders.js';
import { ACTION_PANE_TOGGLE } from '../input/actions.js';

/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * A pane's frame: a splitter at its top edge, a head with its name and a hide button, a body.
 * @param {string} id
 * @param {string} label
 * @returns {{el: HTMLElement, head: HTMLElement, body: HTMLElement, tools: HTMLElement}}
 */
export function paneFrame(id, label) {
  const el = W.el('section', 'pane pane-' + id);
  el.dataset.pane = id;
  el.setAttribute('aria-label', label);
  const splitter = W.el('div', 'pane-splitter');
  splitter.dataset.splitter = 'v';
  splitter.title = 'Drag to share the height with the pane above';
  const head = W.el('div', 'pane-head');
  const tools = W.el('div', 'pane-tools');
  const close = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn', '×'));
  close.type = 'button';
  close.dataset.action = ACTION_PANE_TOGGLE;
  close.dataset.id = id;
  close.title = 'Hide ' + label;
  close.setAttribute('aria-label', 'Hide ' + label);
  head.append(W.el('span', 'pane-title', label), tools, close);
  const body = W.el('div', 'pane-body');
  el.append(splitter, head, body);
  return { el, head, body, tools };
}

/**
 * @returns {{el: HTMLElement, update: (ui: UiState) => void, frames: Map<string, HTMLElement>,
 *            mount: (id: string, view: {el: HTMLElement, tools?: HTMLElement[]}) => void}}
 */
export function createPaneArea() {
  const root = W.el('div', 'pane-stack');
  /** @type {Map<string, HTMLElement>} */
  const frames = new Map();
  /** @type {Map<string, ReturnType<typeof paneFrame>>} */
  const parts = new Map();
  for (const p of PANES) {
    const f = paneFrame(p.id, p.label);
    const place = /** @type {any} */ (PANE_PLACES)[p.id];
    if (place) f.body.append(emptyState(place.title, place.text));
    // The sequencer takes sounds dragged from the browser (a new track).
    if (p.id === 'sequencer') f.el.dataset.dropZone = 'sequencer';
    frames.set(p.id, f.el);
    parts.set(p.id, f);
    root.append(f.el);
  }
  const none = emptyState('All panes are hidden', 'Show the playlist, sequencer, piano roll, clips or mixer from the top bar.');
  none.classList.add('pane-none');
  root.append(none);

  return {
    el: root,
    frames,
    /**
     * Puts a pane's real view in its frame, in place of the empty state.
     * @param {string} id
     * @param {{el: HTMLElement, tools?: HTMLElement[]}} view
     * @returns {void}
     */
    mount(id, view) {
      const f = parts.get(id);
      if (!f) return;
      f.body.replaceChildren(view.el);
      if (view.tools) f.tools.append(...view.tools);
    },
    update(ui) {
      let shown = 0;
      for (const [id, el] of frames) {
        const on = ui.panes.includes(id);
        el.hidden = !on;
        if (on) shown++;
        el.style.flexGrow = String(ui.paneSize[id] || /** @type {any} */ (PANE_DEFAULT_SIZE)[id] || 200);
      }
      const instDocked = ui.instOpen && ui.instMode === 'docked';
      none.hidden = shown > 0 || instDocked;
    },
  };
}
