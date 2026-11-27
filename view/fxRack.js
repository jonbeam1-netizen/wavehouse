// The effects rack of one chain (a track's effects, or the master's): add an effect from the types
// in Defs.effects, and each effect as a compact module with its on/off, its params as knobs,
// choices and switches built from Defs, a remove button, and a handle to drag it to a new place.
// One component, used in the Mixer pane and in the instrument window.
//
// The pump's "follow": a choice of the beat or any other track by name (fxSet key 'link'). Only the
// params that matter for the chosen way show: following the beat uses the rate and the shape; following
// a track (sidechain) uses the threshold, attack and release. The delay's length shows when it
// follows the tempo, its time when it does not.
//
// Scopes the input layer reports back (app.js turns them into fxSet):
//   'fx:<chain>:<fxId>'   param = a param id of the effect type, 'on', or 'link'

import * as W from './widgets/index.js';
import { ACTION_FX_ADD_OPEN, ACTION_FX_ADD, ACTION_FX_REMOVE, ACTION_CANCEL } from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../song/song.js').Effect} Effect */
/** @typedef {import('../uiState.js').UiState} UiState */

/** Which params of a type show only for one way of working (param id -> when to show it). */
const ONLY_WHEN = {
  pump: {
    rate: (/** @type {any} */ fx) => !fx.link,
    shape: (/** @type {any} */ fx) => !fx.link,
    threshold: (/** @type {any} */ fx) => !!fx.link,
    attack: (/** @type {any} */ fx) => !!fx.link,
    release: (/** @type {any} */ fx) => !!fx.link,
  },
  delay: {
    time: (/** @type {any} */ fx) => !(fx.params.sync >= 0.5),
    beats: (/** @type {any} */ fx) => fx.params.sync >= 0.5,
  },
};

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
  if (title) { b.title = title; b.setAttribute('aria-label', title); }
  return b;
}

/**
 * The chain of effects for a chain id.
 * @param {Song} song
 * @param {string} chain   a track id or 'master'
 * @returns {Effect[]|null}
 */
export function chainOf(song, chain) {
  if (chain === 'master') return song.master.effects;
  const t = song.tracks[chain];
  return t ? t.effects : null;
}

/**
 * @param {{defs: Defs}} ctx
 */
export function createFxRack(ctx) {
  const defs = ctx.defs;
  const types = defs.effects.types;
  const root = W.el('div', 'fx-rack');
  const head = W.el('div', 'fx-head');
  const title = W.el('span', 'pane-title', 'Effects');
  const count = W.el('span', 'panel-tag');
  const addBtn = button('pill-btn fx-add', '+ Add', ACTION_FX_ADD_OPEN, 'Add an effect');
  const pop = W.el('div', 'fx-pop');
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const list = W.el('div', 'fx-types');
  for (const [id, type] of Object.entries(types)) {
    const b = button('fx-type', type.name, ACTION_FX_ADD);
    b.dataset.kind = id;
    list.append(b);
  }
  pop.append(backdrop, list);
  head.append(title, count, W.el('span', 'topbar-spacer'), addBtn, pop);
  const modules = W.el('div', 'fx-modules');
  const empty = W.el('p', 'empty-note', 'No effects yet. Add one: they run in order, top to bottom.');
  root.append(head, modules, empty);

  /**
   * @typedef {Object} Module
   * @property {HTMLElement} el
   * @property {string} key      what the module was built for (rebuilt when the track names change)
   * @property {(fx: Effect, ui: UiState, index: number) => void} update
   */
  /** @type {Map<string, Module>} */
  const built = new Map();
  let shownChain = '';

  /**
   * One effect's module.
   * @param {Effect} fx
   * @param {string} chain
   * @param {Song} song
   * @returns {Module}
   */
  function makeModule(fx, chain, song) {
    const type = types[fx.type];
    const scope = 'fx:' + chain + ':' + fx.id;
    const el = W.el('section', 'fx');
    el.dataset.dragItem = fx.id;
    el.dataset.dragGroup = 'fx:' + chain;
    const top = W.el('div', 'fx-top');
    const grip = W.el('span', 'fx-grip');
    grip.dataset.dragHandle = '1';
    grip.title = 'Drag to move this effect';
    const power = W.createToggle({ def: { id: 'on', name: (type ? type.name : fx.type) + ' on', kind: 'toggle', min: 0, max: 1 }, scope, look: 'power' });
    const name = W.el('span', 'fx-name', type ? type.name : fx.type);
    const remove = button('icon-btn', '×', ACTION_FX_REMOVE, 'Remove this effect (undo brings it back)');
    remove.dataset.chain = chain;
    remove.dataset.id = fx.id;
    top.append(grip, power.el, name, remove);
    const body = W.el('div', 'fx-body');
    /** @type {{id: string, el: HTMLElement, update: (fx: Effect, ui: UiState) => void}[]} */
    const controls = [];
    if (fx.type === 'pump') {
      // Follow the beat, or duck under another track.
      const others = song.trackOrder.filter((id) => id !== chain);
      const def = { id: 'link', name: 'Follow', kind: /** @type {'choice'} */ ('choice'), min: 0, max: others.length, choices: ['The beat', ...others.map((id) => song.tracks[id].name)] };
      const c = W.createChoice({ def, scope, label: 'Follow', list: true, width: '6rem' });
      controls.push({ id: 'link', el: c.el, update: (f, ui) => c.update({ value: Math.max(0, others.indexOf(f.link || '') + 1), open: ui.openChoice === scope + '|link' }) });
    }
    for (const def of type ? type.params : []) {
      if (def.kind === 'number') {
        const k = W.createKnob({ def, scope, size: 'sm' });
        controls.push({ id: def.id, el: k.el, update: (f, ui) => k.update({ value: f.params[def.id], active: ui.activeKey === scope + '|' + def.id }) });
      } else if (def.kind === 'choice') {
        const c = W.createChoice({ def, scope, label: def.name, list: (def.choices || []).length > 4, width: '4.6rem' });
        controls.push({ id: def.id, el: c.el, update: (f, ui) => c.update({ value: f.params[def.id], open: ui.openChoice === scope + '|' + def.id }) });
      } else {
        const t = W.createToggle({ def, scope, look: 'pill' });
        controls.push({ id: def.id, el: t.el, update: (f) => t.update({ value: f.params[def.id] }) });
      }
    }
    const choiceRow = W.el('div', 'choice-row');
    const knobRow = W.el('div', 'fx-knobs');
    for (const c of controls) (c.el.classList.contains('knob') ? knobRow : choiceRow).append(c.el);
    body.append(choiceRow, knobRow);
    el.append(top, body);
    const show = /** @type {any} */ (ONLY_WHEN)[fx.type] || {};
    return {
      el,
      key: fx.type === 'pump' ? song.trackOrder.map((id) => id + song.tracks[id].name).join('|') : '',
      update(f, ui, index) {
        el.dataset.dragIndex = String(index);
        power.update({ value: f.on ? 1 : 0 });
        W.setClass(el, 'is-off', !f.on);
        W.setClass(el, 'is-dragging', !!ui.itemDrag && ui.itemDrag.id === f.id);
        W.setClass(el, 'is-drop', !!ui.itemDrag && ui.itemDrag.over === index && ui.itemDrag.id !== f.id);
        for (const c of controls) {
          const when = show[c.id];
          c.el.hidden = when ? !when(f) : false;
          if (!c.el.hidden) c.update(f, ui);
        }
      },
    };
  }

  return {
    el: root,
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @param {string} chain   a track id or 'master'
     * @returns {void}
     */
    update(song, ui, chain) {
      const fxList = chainOf(song, chain) || [];
      if (chain !== shownChain) {
        for (const m of built.values()) m.el.remove();
        built.clear();
        shownChain = chain;
      }
      W.setText(title, chain === 'master' ? 'Master effects' : 'Effects');
      const ids = new Set(fxList.map((f) => f.id));
      for (const [id, m] of built) if (!ids.has(id)) { m.el.remove(); built.delete(id); }
      const linkKey = song.trackOrder.map((id) => id + song.tracks[id].name).join('|');
      fxList.forEach((fx, i) => {
        let m = built.get(fx.id);
        // A pump's "follow" list names the tracks: build it again when they change.
        if (m && fx.type === 'pump' && m.key !== linkKey) { m.el.remove(); built.delete(fx.id); m = undefined; }
        if (!m) { m = makeModule(fx, chain, song); built.set(fx.id, m); }
        if (modules.children[i] !== m.el) modules.insertBefore(m.el, modules.children[i] || null);
        m.update(fx, ui, i);
      });
      const max = defs.limits.maxEffects;
      W.setText(count, fxList.length + ' / ' + max);
      addBtn.disabled = fxList.length >= max;
      addBtn.dataset.chain = chain;
      for (const b of list.querySelectorAll('button')) /** @type {HTMLElement} */ (b).dataset.chain = chain;
      pop.hidden = ui.fxAddOpen !== chain;
      empty.hidden = fxList.length > 0;
    },
  };
}
