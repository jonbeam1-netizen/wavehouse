// The Effects page of the synth window: the track's own effects, shown where the sound is made.
// On the left the chain as a list, in the order the sound runs through it: drag a line to move an
// effect, switch it on or off, click its name to bring its module into view, remove it. On the
// right the effects rack itself (view/fxRack.js, the very same component as in the Mixer; this
// page only gives it a place and lays its modules out one under the other, each in one row).
// Nothing here is new in the song: it is the track's `effects`, edited by the same actions.
// Under the rack one line says that these are the instrument's own effects and that its mixer
// track's slots come after them, with a button that shows that strip in the mixer
// (view/mixRoute.js createMixNote).
//
// Item 134 (B6): "+ Add" sits at the top of the chain list (its list of effects opens under it; the
// rack's own Add button is not shown on this page), and each line ends in that effect's Mix knob and
// a small meter of the level coming out of it (meter.fxv, when the sound thread reports it for that
// effect). A line is moved by its grip, as before.

import * as W from '../widgets/index.js';
import { ACTION_FX_SHOW, ACTION_FX_REMOVE, ACTION_FX_ADD_OPEN, ACTION_FX_ADD, ACTION_CANCEL } from '../../input/actions.js';
import { createMixNote } from '../mixRoute.js';
import { feel } from '../../feel.js';

/** How fast a line's meter falls back (its full height a second); data/tuning.json feel.fxLineFall wins. */
const METER_FALL = 1.6;

/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../uiState.js').UiState} UiState */

/**
 * @param {{defs: Defs}} ctx
 * @returns {{el: HTMLElement, slot: HTMLElement, update: (song: Song, ui: UiState, trackId: string) => void, meter: (m: any, now: number) => void}}
 *          slot: where the window puts the rack; meter: the lines' level meters, at screen rate
 */
export function createFxPage(ctx) {
  const types = ctx.defs.effects.types;
  const root = W.el('div', 'synth-page page-fx');
  const side = W.el('aside', 'fxl');
  const head = W.el('div', 'fxl-head');
  const addBtn = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn fxl-add', '+ Add'));
  addBtn.type = 'button';
  addBtn.dataset.action = ACTION_FX_ADD_OPEN;
  addBtn.dataset.hint = 'fx.add';
  head.append(W.el('h3', 'blk-title', 'Chain'), W.el('span', 'panel-hint', 'top to bottom'), addBtn);
  // The list of effects to add, under the button.
  const pop = W.el('div', 'fxl-pop');
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const typeList = W.el('div', 'fx-types');
  for (const [id, type] of Object.entries(types)) {
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'fx-type', type.name));
    b.type = 'button';
    b.dataset.action = ACTION_FX_ADD;
    b.dataset.kind = id;
    typeList.append(b);
  }
  pop.append(backdrop, typeList);
  const list = W.el('div', 'fxl-list');
  const empty = W.el('p', 'empty-note', 'No effects yet. Add one with + Add.');
  side.append(head, pop, list, empty);
  // The rack goes into its own box, so the line about the mixer track stays under it.
  const box = W.el('div', 'fx-slot');
  const slot = W.el('div', 'fx-slot-rack');
  const note = createMixNote();
  box.append(slot, note.el);
  root.append(side, box);

  /** @type {{id: string, el: HTMLElement, power: any, num: HTMLElement, mix: any, mixDef: any, scope: string, fill: HTMLElement, level: number, at: number}[]} */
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
          grip.dataset.hint = 'Drag to move this effect in the chain';
          const num = W.el('span', 'fxl-num');
          const power = W.createToggle({ def: { id: 'on', name: name + ' on', kind: 'toggle', min: 0, max: 1 }, scope, look: 'power' });
          const show = /** @type {HTMLButtonElement} */ (W.el('button', 'fxl-name', name));
          show.type = 'button';
          show.dataset.action = ACTION_FX_SHOW;
          show.dataset.chain = trackId;
          show.dataset.id = fx.id;
          show.dataset.hint = 'Show ' + name + ' in the rack';
          const remove = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn', '×'));
          remove.type = 'button';
          remove.dataset.action = ACTION_FX_REMOVE;
          remove.dataset.chain = trackId;
          remove.dataset.id = fx.id;
          remove.dataset.hint = 'Remove this effect (undo brings it back)';
          remove.setAttribute('aria-label', 'Remove ' + name);
          // Item 134 (B6): its Mix knob and a small meter of what comes out of it, at the line's end.
          const mixDef = type ? type.params.find((d) => d.id === 'mix') : undefined;
          const mix = mixDef ? W.createKnob({ def: mixDef, scope, size: 'sm', label: 'Mix' }) : null;
          if (mix) mix.el.classList.add('fxl-mix');
          const meter = W.el('span', 'fxl-meter');
          meter.dataset.hint = 'fx.meter';
          const fill = W.el('span', 'fxl-meter-fill');
          meter.append(fill);
          el.append(grip, num, power.el, show, remove);
          if (mix) el.append(mix.el);
          el.append(meter);
          return { id: fx.id, el, power, num, mix, mixDef, scope, fill, level: 0, at: 0 };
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
        if (it.mix) it.mix.update({ value: fx.params.mix, active: ui.activeKey === it.scope + '|mix', off: !fx.on });
        W.setClass(it.el, 'is-off', !fx.on);
        W.setClass(it.el, 'is-dragging', mine && d.id === fx.id);
        const target = mine && d.over === i && d.id !== fx.id;
        W.setClass(it.el, 'is-drop-before', target && from > i);
        W.setClass(it.el, 'is-drop-after', target && from < i);
        W.setClass(it.el, 'is-shown', !!ui.fxFocus && ui.fxFocus.chain === trackId && ui.fxFocus.id === fx.id);
      });
      empty.hidden = fxList.length > 0;
      const full = fxList.length >= ctx.defs.limits.maxEffects;
      addBtn.disabled = full;
      addBtn.dataset.chain = trackId;
      for (const b of typeList.querySelectorAll('button')) /** @type {HTMLElement} */ (b).dataset.chain = trackId;
      pop.hidden = ui.fxAddOpen !== trackId;
      note.update(song, trackId);
    },
    meter(m, now) {
      const fxv = m && m.fxv ? m.fxv : {};
      for (const it of items) {
        const v = fxv[it.id];
        const out = v ? Math.min(1, Math.max(0, Number(v[1]) || 0)) : 0;
        const dt = it.at ? Math.max(0, now - it.at) / 1000 : 0;
        it.at = now;
        const level = Math.max(out, it.level - feel('fxLineFall', METER_FALL) * dt);
        // A meter at rest (or one that hardly moved) is left as it is: no style written every frame.
        if (Math.abs(level - it.level) < 0.002 && (level !== 0 || it.level === 0)) continue;
        it.level = level;
        it.fill.style.transform = 'scaleY(' + level.toFixed(3) + ')';
        W.setClass(it.fill, 'is-hot', out >= 0.99);
      }
    },
  };
}
