// The Arp section of an instrument window (item 69): the arpeggiator of a synth or a sampler.
// Direction buttons along the top, then the step time, the note length, the octaves, the repeats,
// the glide and the chord. Every control's scope is 'arp:<trackId>': app.js turns a change into
// one arpSet edit. Its knobs and choices are the same widgets as everywhere, so the right-click
// menu, typing a value and Ctrl + click back to the start value work on them too. It only draws.
// The settings and their hints come from data/arp.json (song/defs.js buildArpDefs).

import * as W from './widgets/index.js';

/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** The tab group of the direction buttons; the track id follows after a colon. */
export const ARP_TAB_GROUP = 'arp';

/**
 * Builds the Arp section.
 * @param {Defs} defs
 * @param {{knobSize?: 'sm'|'md'}} [opts]
 * @returns {{el: HTMLElement, update: (t: Track, ui: UiState) => void}}
 */
export function createArpSection(defs, opts) {
  const o = opts || {};
  const a = defs.arp;
  const root = W.el('div', 'arp-sec');
  if (!a || !a.byId.mode) return { el: root, update() {} };
  const modeDef = a.byId.mode;

  // ---- the direction buttons
  const dir = W.createTabs({
    group: ARP_TAB_GROUP,
    look: 'segment',
    tabs: (modeDef.choices || []).map((name, i) => ({ id: String(i), label: name })),
  });
  dir.el.classList.add('arp-dir');
  if (modeDef.hint) { dir.el.title = modeDef.hint; dir.el.dataset.hint = modeDef.hint; }
  const dirButtons = /** @type {HTMLElement[]} */ (Array.from(dir.el.querySelectorAll('[data-group]')));

  // ---- the knobs and choices
  /** @type {{id: string, update: (t: Track, ui: UiState, scope: string, off: boolean) => void}[]} */
  const parts = [];
  /**
   * @param {string} id
   * @returns {HTMLElement|null}
   */
  function control(id) {
    const def = a.byId[id];
    if (!def) return null;
    if (def.kind === 'choice') {
      const w = W.createChoice({ def, scope: '', label: def.name, list: (def.choices || []).length > 4, width: id === 'chord' ? '7.2rem' : '4.6rem' });
      parts.push({ id, update: (t, ui, scope, off) => w.update({ value: t.arp[id], open: ui.openChoice === scope + '|' + id, off }) });
      return w.el;
    }
    const w = W.createKnob({ def, scope: '', size: o.knobSize || 'sm' });
    parts.push({ id, update: (t, ui, scope, off) => w.update({ value: t.arp[id], active: ui.activeKey === scope + '|' + id, off }) });
    return w.el;
  }
  const row = W.el('div', 'arp-row');
  for (const id of ['time', 'gate', 'range', 'repeat', 'slide', 'chord']) {
    const c = control(id);
    if (c) row.append(c);
  }
  root.append(dir.el, row);

  let scopeNow = '';
  return {
    el: root,
    update(t, ui) {
      const scope = 'arp:' + t.id;
      if (scope !== scopeNow) {
        scopeNow = scope;
        for (const node of /** @type {HTMLElement[]} */ (Array.from(root.querySelectorAll('[data-scope]')))) node.dataset.scope = scope;
        for (const btn of dirButtons) btn.dataset.group = ARP_TAB_GROUP + ':' + t.id;
      }
      const arp = t.arp;
      if (!arp) return;
      const off = !(arp.mode > 0);
      dir.update({ selected: String(Math.round(arp.mode)) });
      W.setClass(root, 'is-off', off);
      for (const p of parts) p.update(t, ui, scope, off);
    },
  };
}
