// The modulation area of the synth panel: a chip for every source (drag it onto a knob), and the
// matrix: every route of the track with its source, target, depth and a remove button. Rows are
// kept by route id and updated in place, so a depth drag in a row is never cut short by a redraw.
//
// Scopes the input layer reports back (app.js turns them into edits):
//   'mod:<trackId>'     param = route id, value = depth (-1..1)        -> modSet amount
//   'modsrc:<trackId>'  param = route id, value = source index          -> modSet source

import * as W from '../widgets/index.js';
import { paramTitle } from './layout.js';
import { ACTION_MOD_SELECT, ACTION_MOD_REMOVE } from '../../input/actions.js';

/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Mod} Mod */
/** @typedef {import('../../uiState.js').UiState} UiState */

/**
 * @param {{defs: Defs}} ctx
 * @returns {{el: HTMLElement, chips: HTMLElement, update: (t: Track, ui: UiState) => void, live: (t: Track, ui: UiState, s: number[]) => void}}
 */
export function createModArea(ctx) {
  const defs = ctx.defs;
  const sources = defs.synth.sources;
  const hint = W.el('span', 'panel-hint', 'Drag a knob’s outer ring to set the depth · Delete removes the picked route');
  const count = W.el('span', 'panel-tag');
  const panel = W.createPanel({ title: 'Modulation', tools: [hint, count], className: 'sec sec-mod' });

  const chips = W.el('div', 'chips');
  const chipWidgets = sources.map((src) => {
    const c = W.createModChip({ source: src });
    chips.append(c.el);
    return c;
  });

  const matrix = W.el('div', 'mod-matrix');
  const head = W.el('div', 'mod-row mod-row-head');
  head.append(W.el('span', '', 'Source'), W.el('span', '', ''), W.el('span', '', 'Target'), W.el('span', '', 'Depth'), W.el('span', '', ''));
  const empty = W.el('p', 'empty-note', 'No routes yet. Drag a source chip (at the top of the panel) onto a knob.');
  const list = W.el('div', 'mod-rows');
  matrix.append(head, list, empty);
  // The chips live in the instrument's sticky header (instrumentPanel.js), so they are always in
  // reach of every knob while the panel scrolls; the matrix stays here.
  panel.body.append(matrix);

  /** Choice def for a route's source: one entry per source, in Defs order. */
  const sourceChoices = sources.map((s) => s.name);

  /**
   * @typedef {Object} Row
   * @property {HTMLElement} el
   * @property {(m: Mod, t: Track, ui: UiState) => void} update
   */
  /** @type {Map<string, Row>} by route id */
  const rows = new Map();
  let rowsTrack = '';

  /**
   * One row of the matrix, built once per route.
   * @param {Mod} m
   * @param {string} trackId
   * @returns {Row}
   */
  function makeRow(m, trackId) {
    const el = W.el('div', 'mod-row');
    el.dataset.action = ACTION_MOD_SELECT;
    el.dataset.id = m.id;
    const src = W.createChoice({
      def: { id: m.id, name: 'Source', kind: 'choice', min: 0, max: sourceChoices.length - 1, default: 0, choices: sourceChoices },
      scope: 'modsrc:' + trackId, list: true, width: '5.4rem',
    });
    const target = W.el('span', 'mod-target');
    const depth = W.createFader({
      def: { id: m.id, name: 'Depth', kind: 'number', min: -1, max: 1, default: 0, curve: 'lin', unit: '%' },
      scope: 'mod:' + trackId, orient: 'h', label: 'Depth',
    });
    const remove = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn mod-remove', '×'));
    remove.type = 'button';
    remove.dataset.action = ACTION_MOD_REMOVE;
    remove.dataset.id = m.id;
    remove.title = 'Remove this route';
    remove.setAttribute('aria-label', 'Remove this route');
    el.append(src.el, W.el('span', 'mod-arrow', '→'), target, depth.el, remove);
    return {
      el,
      update(mod, t, ui) {
        const i = Math.max(0, sources.findIndex((s) => s.id === mod.source));
        src.update({ value: i, open: ui.openChoice === 'modsrc:' + t.id + '|' + mod.id });
        const def = defs.synth.byId[mod.target];
        W.setText(target, def ? paramTitle(def) : mod.target);
        depth.update({ value: mod.amount, active: ui.activeKey === 'mod:' + t.id + '|' + mod.id });
        W.setClass(el, 'is-selected', ui.selectedMod === mod.id);
      },
    };
  }

  return {
    el: panel.el,
    chips,
    update(t, ui) {
      // A different track: start the rows again (their scopes name the track).
      if (rowsTrack !== t.id) {
        for (const r of rows.values()) r.el.remove();
        rows.clear();
        rowsTrack = t.id;
      }
      const ids = new Set(t.mods.map((m) => m.id));
      for (const [id, r] of rows) if (!ids.has(id)) { r.el.remove(); rows.delete(id); }
      t.mods.forEach((m, i) => {
        let r = rows.get(m.id);
        if (!r) { r = makeRow(m, t.id); rows.set(m.id, r); }
        // Keep the song's order without moving rows that are already in place.
        if (list.children[i] !== r.el) list.insertBefore(r.el, list.children[i] || null);
        r.update(m, t, ui);
      });
      empty.hidden = t.mods.length > 0;
      head.hidden = t.mods.length === 0;
      W.setText(count, t.mods.length + ' / ' + defs.synth.maxMods);
      chipWidgets.forEach((c, i) => c.update({
        count: t.mods.filter((m) => m.source === sources[i].id).length,
        dragging: !!ui.modDrag && ui.modDrag.source === sources[i].id,
        level: 0,
      }));
    },
    live(t, ui, s) {
      chipWidgets.forEach((c, i) => c.update({
        count: t.mods.filter((m) => m.source === sources[i].id).length,
        dragging: !!ui.modDrag && ui.modDrag.source === sources[i].id,
        level: s.length ? Math.min(1, Math.abs(s[i])) : 0,
      }));
    },
  };
}
