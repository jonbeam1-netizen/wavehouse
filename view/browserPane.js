// The Browser: a narrow column at the left with our built-in sounds. Synth sounds by kind (the same
// list as the instrument's preset list), and the drum kits once the drum machine exists (stage 5).

import * as W from './widgets/index.js';
import { createSoundList } from './soundList.js';
import { ACTION_PANE_TOGGLE } from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * @param {{defs: Defs}} ctx
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState) => void}}
 */
export function createBrowserPane(ctx) {
  const root = W.el('aside', 'browser-pane');
  root.setAttribute('aria-label', 'Browser');
  const head = W.el('div', 'pane-head');
  const close = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn', '×'));
  close.type = 'button';
  close.dataset.action = ACTION_PANE_TOGGLE;
  close.dataset.id = 'browser';
  close.title = 'Hide the browser';
  close.setAttribute('aria-label', 'Hide the browser');
  head.append(W.el('span', 'pane-title', 'Browser'), W.el('span', 'topbar-spacer'), close);

  const body = W.el('div', 'browser-body');
  const synthHead = W.el('p', 'browser-caption', 'Synth sounds');
  const list = createSoundList({ presets: ctx.defs.presets.synth, layout: 'column' });
  const drumsHead = W.el('p', 'browser-caption', 'Drum kits');
  const kits = createSoundList({ presets: ctx.defs.presets.drums || [], layout: 'column', kinds: false });
  const hint = W.el('p', 'empty-note browser-hint', 'Click a sound to load it on the selected instrument (a kit on a drum kit, a synth sound on a synth; otherwise you get a new instrument). Drag it onto an instrument in the sequencer to change its sound, or onto the sequencer’s last line for a new instrument.');
  body.append(synthHead, list.el, drumsHead, kits.el, hint);
  root.append(head, body);

  return {
    el: root,
    update(song, ui) {
      const t = song.tracks[ui.selectedTrack];
      const patch = t ? ui.patch[t.id] : null;
      list.update(ui, patch && t && t.kind === 'synth' ? patch.id : '');
      kits.update(ui, patch && t && t.kind === 'drums' ? patch.id : '');
    },
  };
}
