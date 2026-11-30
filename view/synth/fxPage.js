// The Effects page of the synth window: the track's own effects, shown where the sound is made.
// On the left the chain as a list, in the order the sound runs through it: drag a line to move an
// effect, switch it on or off, click its name to bring its module into view, remove it. On the
// right the effects rack itself (view/fxRack.js, the very same component as in the Mixer; this
// page only gives it a place and lays its modules out one under the other, each in one row).
// Nothing here is new in the song: it is the track's `effects`, edited by the same actions.
// Under the rack one line says that these are the instrument's own effects and that its mixer
// track's slots come after them, with a button that shows that strip in the mixer
// (view/mixRoute.js createMixNote).

import * as W from '../widgets/index.js';
import { ACTION_FX_SHOW, ACTION_FX_REMOVE } from '../../input/actions.js';
import { createMixNote } from '../mixRoute.js';

/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../uiState.js').UiState} UiState */

/**
 * @param {{defs: Defs}} ctx
 * @returns {{el: HTMLElement, slot: HTMLElement, update: (song: Song, ui: UiState, trackId: string) => void}}
 *          slot: where the window puts the rack
 */
export function createFxPage(ctx) {
  const types = ctx.defs.effects.types;
  const root = W.el('div', 'synth-page page-fx');
  const side = W.el('aside', 'fxl');
  const head = W.el('div', 'fxl-head');
  head.append(W.el('h3', 'blk-title', 'Chain'), W.el('span', 'panel-hint', 'top to bottom'));
  const list = W.el('div', 'fxl-list');
  const empty = W.el('p', 'empty-note', 'No effects yet. Add one on the right.');
  side.append(head, list, empty);
  // The rack goes into its own box, so the line about the mixer track stays under it.
  const box = W.el('div', 'fx-slot');
  const slot = W.el('div', 'fx-slot-rack');
  const note = createMixNote();
  box.append(slot, note.el);
  root.append(side, box);

  /** @type {{id: string, el: HTMLElement, power: any, num: HTMLElement}[]} */
  let items = [];
  let key = '';

  return {
    el: root,
    slot,
    update(song, ui, trackId) {
      const t = song.tracks[trackId];
      const fxList = t ? t.effects : [];
      const k = trackId + '#' + fxList.map((f) => f.id + ':' + f.type).join('|');
      if (k !== key) {
        key = k;
        items = fxList.map((fx) => {
          const type = types[fx.type];
          const name = type ? type.name : fx.type;
          const scope = 'fx:' + trackId + ':' + fx.id;
          const el = W.el('div', 'fxl-item');
          el.dataset.dragItem = fx.id;
          el.dataset.dragGroup = 'fx:' + trackId;
          const grip = W.el('span', 'fx-grip');
          grip.dataset.dragHandle = '1';
          grip.title = 'Drag to move this effect in the chain';
          grip.dataset.hint = grip.title;
          const num = W.el('span', 'fxl-num');
          const power = W.createToggle({ def: { id: 'on', name: name + ' on', kind: 'toggle', min: 0, max: 1 }, scope, look: 'power' });
          const show = /** @type {HTMLButtonElement} */ (W.el('button', 'fxl-name', name));
          show.type = 'button';
          show.dataset.action = ACTION_FX_SHOW;
          show.dataset.chain = trackId;
          show.dataset.id = fx.id;
          show.title = 'Show ' + name + ' in the rack';
          const remove = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn', '×'));
          remove.type = 'button';
          remove.dataset.action = ACTION_FX_REMOVE;
          remove.dataset.chain = trackId;
          remove.dataset.id = fx.id;
          remove.title = 'Remove this effect (undo brings it back)';
          remove.setAttribute('aria-label', 'Remove ' + name);
          el.append(grip, num, power.el, show, remove);
          return { id: fx.id, el, power, num };
        });
        list.replaceChildren(...items.map((x) => x.el));
      }
      const d = ui.itemDrag;
      const mine = !!d && d.group === 'fx:' + trackId;
      const from = mine ? fxList.findIndex((x) => x.id === d.id) : -1;
      items.forEach((it, i) => {
        const fx = fxList[i];
        if (!fx) return;
        it.el.dataset.dragIndex = String(i);
        W.setText(it.num, String(i + 1));
        it.power.update({ value: fx.on ? 1 : 0 });
        W.setClass(it.el, 'is-off', !fx.on);
        W.setClass(it.el, 'is-dragging', mine && d.id === fx.id);
        const target = mine && d.over === i && d.id !== fx.id;
        W.setClass(it.el, 'is-drop-before', target && from > i);
        W.setClass(it.el, 'is-drop-after', target && from < i);
        W.setClass(it.el, 'is-shown', !!ui.fxFocus && ui.fxFocus.chain === trackId && ui.fxFocus.id === fx.id);
      });
      empty.hidden = fxList.length > 0;
      note.update(song, trackId);
    },
  };
}
