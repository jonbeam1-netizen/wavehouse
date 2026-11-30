// The modulation area of the synth panel: a chip for every source (drag it onto a knob), and the
// matrix: every route of the track on one line:
//   source  x second source (optional: it scales the first)  ->  target  depth  curve  way  remove
// Rows are kept by route id and updated in place, so a depth drag in a row is never cut short by
// a redraw. The list can be shown in the order the routes were made, by source or by target; that
// is only how this player looks at it, the song's own order never changes.
//
// Scopes and actions the input layer reports back (appSynth.js and app.js turn them into edits):
//   'mod:<trackId>'       param = route id, value = depth (-1..1)          -> modSet amount
//   'modsrc:<trackId>'    param = route id, value = source index           -> modSet source
//   'modvia:<trackId>'    param = route id, value = 0 (none) or source index + 1  -> modSet via
//   'modcurve:<trackId>'  param = route id, value = curve (-1..1)          -> modSet curve
//   'synthui'             param = 'modSort', value = 0, 1 or 2             -> this player's own
//   modTargetOpen { id }  open the target list of a route; modTarget { id, param } pick from it
//   modWay { id }         switch a route between one way and two ways

import * as W from '../widgets/index.js';
import { paramTitle, groupTitle } from './layout.js';
import { bipolarSources, effectiveWay } from './modMath.js';
import {
  ACTION_MOD_SELECT, ACTION_MOD_REMOVE, ACTION_MOD_WAY, ACTION_MOD_TARGET_OPEN, ACTION_MOD_TARGET, ACTION_CANCEL,
} from '../../input/actions.js';

/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Mod} Mod */
/** @typedef {import('../../uiState.js').UiState} UiState */

const SORTS = ['Added', 'Source', 'Target'];

/**
 * @param {{defs: Defs}} ctx
 * @returns {{el: HTMLElement, chips: HTMLElement, update: (t: Track, ui: UiState) => void, live: (t: Track, ui: UiState, s: number[]) => void}}
 */
export function createModArea(ctx) {
  const defs = ctx.defs;
  const sources = defs.synth.sources;
  const targets = defs.synth.params.filter((d) => d.mod && d.kind === 'number');
  const hint = W.el('span', 'panel-hint', 'Drag a knob’s outer ring to set the depth · Delete removes the picked route');
  const count = W.el('span', 'panel-tag');
  const sort = W.createChoice({
    def: { id: 'modSort', name: 'Sort the list', kind: 'choice', min: 0, max: SORTS.length - 1, default: 0, choices: SORTS, hint: 'The order the routes are listed in. Only how you see them: nothing in the song changes.' },
    scope: 'synthui', list: false, width: '4rem', label: undefined,
  });
  const sortBox = W.el('span', 'mod-sort');
  sortBox.append(W.el('span', 'bar-caption', 'Sort'), sort.el);
  const panel = W.createPanel({ title: 'Modulation', tools: [hint, sortBox, count], className: 'sec sec-mod' });

  const chips = W.el('div', 'chips');
  const chipWidgets = sources.map((src) => {
    const c = W.createModChip({ source: src });
    chips.append(c.el);
    return c;
  });

  const matrix = W.el('div', 'mod-matrix');
  const head = W.el('div', 'mod-row mod-row-head');
  const headCell = (/** @type {string} */ text, /** @type {string} */ title) => { const s = W.el('span', '', text); if (title) s.title = title; return s; };
  head.append(
    headCell('Source', 'What moves the knob'),
    headCell('× Second', 'An optional second source. Its value scales the first: at 0 the route does nothing, at full it works fully. Example: Macro 1 as second source turns an LFO’s wobble up and down.'),
    headCell('Target', 'The knob that is moved. Click it to pick another.'),
    headCell('Depth', 'How far the knob is moved'),
    headCell('Curve', 'Bends the source before it is used: middle = as it is, left = it rises fast and flattens, right = it stays low and shoots up late.'),
    headCell('Way', 'One way = the knob only moves one way from where it stands. Two ways = it swings to both sides.'),
    headCell('', ''),
  );
  const empty = W.el('p', 'empty-note', 'No routes yet. Drag a source chip (at the top of the panel) onto a knob.');
  const list = W.el('div', 'mod-rows');
  matrix.append(head, list, empty);
  // The chips live in the instrument's sticky header (instrumentPanel.js), so they are always in
  // reach of every knob while the panel scrolls; the matrix stays here.
  panel.body.append(matrix);

  // ---- the target list: every knob that takes modulation, by section ----
  const pop = W.el('div', 'seq-menu-pop mod-target-pop');
  pop.hidden = true;
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet mod-target-sheet');
  const sheetTitle = W.el('p', 'menu-title', 'Target');
  const cols = W.el('div', 'mod-target-groups');
  /** @type {HTMLButtonElement[]} */
  const targetButtons = [];
  /** @type {Map<string, HTMLElement>} group id -> its block */
  const blocks = new Map();
  for (const def of targets) {
    const gid = def.group || '';
    let block = blocks.get(gid);
    if (!block) {
      block = W.el('div', 'mod-target-group');
      block.append(W.el('span', 'sub-cap', groupTitle(gid) || 'Other'));
      blocks.set(gid, block);
      cols.append(block);
    }
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'menu-item', def.name));
    b.type = 'button';
    b.dataset.action = ACTION_MOD_TARGET;
    b.dataset.param = def.id;
    if (def.hint) b.title = def.hint;
    targetButtons.push(b);
    block.append(b);
  }
  sheet.append(sheetTitle, cols);
  pop.append(backdrop, sheet);
  panel.el.append(pop);

  /** Choice def for a route's source: one entry per source, in Defs order. */
  const sourceChoices = sources.map((s) => s.name);
  const viaChoices = ['none', ...sourceChoices];

  /**
   * @typedef {Object} Row
   * @property {HTMLElement} el
   * @property {HTMLElement} targetBtn
   * @property {(m: Mod, t: Track, ui: UiState, bi: boolean[]) => void} update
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
    const via = W.createChoice({
      def: { id: m.id, name: 'Second source', kind: 'choice', min: 0, max: viaChoices.length - 1, default: 0, choices: viaChoices },
      scope: 'modvia:' + trackId, list: true, width: '5.4rem',
    });
    const target = /** @type {HTMLButtonElement} */ (W.el('button', 'choice-name mod-target'));
    target.type = 'button';
    target.dataset.action = ACTION_MOD_TARGET_OPEN;
    target.dataset.id = m.id;
    target.title = 'Pick another knob for this route';
    const targetText = W.el('span', 'choice-name-text');
    target.append(targetText, W.el('span', 'choice-caret'));
    const depth = W.createFader({
      def: { id: m.id, name: 'Depth', kind: 'number', min: -1, max: 1, default: 0, curve: 'lin', unit: '%' },
      scope: 'mod:' + trackId, orient: 'h', label: 'Depth',
    });
    const curve = W.createFader({
      def: { id: m.id, name: 'Curve', kind: 'number', min: -1, max: 1, default: 0, curve: 'lin', unit: '' },
      scope: 'modcurve:' + trackId, orient: 'h', label: 'Curve',
    });
    curve.el.classList.add('mod-curve');
    const way = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn mod-way'));
    way.type = 'button';
    way.dataset.action = ACTION_MOD_WAY;
    way.dataset.id = m.id;
    const remove = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn mod-remove', '×'));
    remove.type = 'button';
    remove.dataset.action = ACTION_MOD_REMOVE;
    remove.dataset.id = m.id;
    remove.title = 'Remove this route';
    remove.setAttribute('aria-label', 'Remove this route');
    el.append(src.el, via.el, target, depth.el, curve.el, way, remove);
    return {
      el,
      targetBtn: target,
      update(mod, t, ui, bi) {
        const i = Math.max(0, sources.findIndex((s) => s.id === mod.source));
        src.update({ value: i, open: ui.openChoice === 'modsrc:' + t.id + '|' + mod.id });
        const vi = mod.via ? sources.findIndex((s) => s.id === mod.via) + 1 : 0;
        via.update({ value: Math.max(0, vi), open: ui.openChoice === 'modvia:' + t.id + '|' + mod.id });
        W.setClass(via.el, 'is-unset', vi <= 0);
        const def = defs.synth.byId[mod.target];
        W.setText(targetText, def ? paramTitle(def) : mod.target);
        depth.update({ value: mod.amount, active: ui.activeKey === 'mod:' + t.id + '|' + mod.id });
        curve.update({ value: mod.curve || 0, active: ui.activeKey === 'modcurve:' + t.id + '|' + mod.id });
        const two = effectiveWay(mod, !!bi[i]) === 'two';
        W.setText(way, two ? '↕ Two ways' : '↑ One way');
        way.title = (two ? 'The knob swings to both sides of where it stands.' : 'The knob only moves one way from where it stands.') + ' Click to switch.';
        W.setClass(way, 'is-set', mod.way === 'one' || mod.way === 'two');
        W.setClass(el, 'is-selected', ui.selectedMod === mod.id);
      },
    };
  }

  /**
   * The routes in the order this player wants to see them.
   * @param {Track} t
   * @param {number} how   0 as made, 1 by source, 2 by target
   * @returns {Mod[]}
   */
  function sorted(t, how) {
    if (!how) return t.mods;
    const srcAt = (/** @type {Mod} */ m) => sources.findIndex((s) => s.id === m.source);
    const tgtAt = (/** @type {Mod} */ m) => targets.findIndex((d) => d.id === m.target);
    return t.mods.slice().sort((a, b) => (how === 1 ? srcAt(a) - srcAt(b) || tgtAt(a) - tgtAt(b) : tgtAt(a) - tgtAt(b) || srcAt(a) - srcAt(b)));
  }

  return {
    el: panel.el,
    chips,
    update(t, ui) {
      const su = ui.synthUi || { modSort: 0, modTarget: '' };
      // A different track: start the rows again (their scopes name the track).
      if (rowsTrack !== t.id) {
        for (const r of rows.values()) r.el.remove();
        rows.clear();
        rowsTrack = t.id;
      }
      const ids = new Set(t.mods.map((m) => m.id));
      for (const [id, r] of rows) if (!ids.has(id)) { r.el.remove(); rows.delete(id); }
      const bi = bipolarSources(sources, t);
      sorted(t, su.modSort || 0).forEach((m, i) => {
        let r = rows.get(m.id);
        if (!r) { r = makeRow(m, t.id); rows.set(m.id, r); }
        // Keep the order without moving rows that are already in place.
        if (list.children[i] !== r.el) list.insertBefore(r.el, list.children[i] || null);
        r.update(m, t, ui, bi);
      });
      empty.hidden = t.mods.length > 0;
      head.hidden = t.mods.length === 0;
      sortBox.hidden = t.mods.length < 2;
      sort.update({ value: su.modSort || 0 });
      W.setText(count, t.mods.length + ' / ' + defs.synth.maxMods);
      chipWidgets.forEach((c, i) => c.update({
        count: t.mods.filter((m) => m.source === sources[i].id).length,
        dragging: !!ui.modDrag && ui.modDrag.source === sources[i].id,
        level: 0,
      }));
      // The target list, under the route it was opened from.
      const open = su.modTarget ? t.mods.find((m) => m.id === su.modTarget) : null;
      const row = open ? rows.get(open.id) : null;
      pop.hidden = !open || !row;
      if (open && row) {
        for (const b of targetButtons) { b.dataset.id = open.id; W.setClass(b, 'is-current', b.dataset.param === open.target); }
        const src = sources.find((s) => s.id === open.source);
        W.setText(sheetTitle, (src ? src.name : open.source) + ' → pick a target');
        const a = row.targetBtn.getBoundingClientRect();
        const box = sheet.getBoundingClientRect();
        const below = a.bottom + 2 + box.height <= window.innerHeight - 4;
        sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, a.left)) + 'px';
        sheet.style.top = (below ? a.bottom + 2 : Math.max(4, Math.min(a.top - 2 - box.height, window.innerHeight - box.height - 4))) + 'px';
      }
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
