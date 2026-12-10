// The Routes page of the synth window: every modulation route of the track as one table, one
// route a line:
//   source | curve | depth | way | target | x second source | on | remove
// Rows are kept by route id and updated in place, so a depth drag in a row is never cut short by
// a redraw. The list can be shown in the order the routes were made, by source or by target; that
// is only how this player looks at it, the song's own order never changes.
//
// On / off: a route has no switch of its own in the song. "Off" sets its depth to 0 and this PC
// remembers the depth it had; "on" puts it back. A friend in the room sees the depth go to 0.
//
// Scopes and actions the input layer reports back (appSynth.js and app.js turn them into edits):
//   'mod:<trackId>'       param = route id, value = depth (-1..1)          -> modSet amount
//   'modsrc:<trackId>'    param = route id, value = source index           -> modSet source
//   'modvia:<trackId>'    param = route id, value = 0 (none) or source index + 1  -> modSet via
//   'modcurve:<trackId>'  param = route id, value = curve (-1..1)          -> modSet curve
//   'synthui'             param = 'modSort', value = 0, 1 or 2             -> this player's own
//   modTargetOpen { id }  open the target list of a route; modTarget { id, param } pick from it
//   modWay { id }         switch a route between one way and two ways
//   modOnOff { id }       switch a route off or on

import * as W from '../widgets/index.js';
import { paramTitle, groupTitle } from './layout.js';
import { bipolarSources, effectiveWay } from './modMath.js';
import {
  ACTION_MOD_SELECT, ACTION_MOD_REMOVE, ACTION_MOD_WAY, ACTION_MOD_TARGET_OPEN, ACTION_MOD_TARGET, ACTION_CANCEL, ACTION_MOD_ONOFF,
} from '../../input/actions.js';

/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Mod} Mod */
/** @typedef {import('../../uiState.js').UiState} UiState */

const SORTS = ['Added', 'Source', 'Target'];
/** Width of the name in a route's source boxes (the grid columns in synth.css make room for it). */
const SOURCE_W = '7.1rem';

/**
 * @param {{defs: Defs}} ctx
 * @returns {{el: HTMLElement, menus: HTMLElement, update: (t: Track, ui: UiState) => void}}
 *          menus: the target list (it floats; the window keeps it outside anything that clips)
 */
export function createModArea(ctx) {
  const defs = ctx.defs;
  const sources = defs.synth.sources;
  const targets = defs.synth.params.filter((d) => d.mod && d.kind === 'number');
  const root = W.el('div', 'synth-page page-routes');

  const bar = W.el('div', 'routes-bar');
  const count = W.el('span', 'panel-tag');
  const sort = W.createChoice({
    def: { id: 'modSort', name: 'Sort the list', kind: 'choice', min: 0, max: SORTS.length - 1, default: 0, choices: SORTS, hint: 'The order the routes are listed in. Only how you see them: nothing in the song changes.' },
    scope: 'synthui', list: false, width: '4rem', label: undefined,
  });
  const sortBox = W.el('span', 'mod-sort');
  sortBox.append(W.el('span', 'bar-caption', 'Sort'), sort.el);
  const hint = W.el('span', 'panel-hint', 'Drag a source’s handle onto a knob to add a route · Alt + drag a knob to set its depth · Delete removes the picked route');
  const routesTitle = W.el('h3', 'blk-title', 'Routes');
  // Item 60: what a route is, in plain words (data/hints.json "blk.routes").
  routesTitle.dataset.hint = 'blk.routes|Routes';
  bar.append(routesTitle, count, sortBox, hint);

  const table = W.el('div', 'mod-matrix');
  const head = W.el('div', 'mod-row mod-row-head');
  const headCell = (/** @type {string} */ text, /** @type {string} */ title) => { const s = W.el('span', '', text); if (title) { s.dataset.hint = title; } return s; };
  head.append(
    headCell('Source', 'What moves the knob'),
    headCell('Curve', 'Bends the source before it is used: middle = as it is, left = it rises fast and flattens, right = it stays low and shoots up late.'),
    headCell('Depth', 'How far the knob is moved'),
    headCell('Way', 'One way = the knob only moves one way from where it stands. Two ways = it swings to both sides.'),
    headCell('Target', 'The knob that is moved. Click it to pick another.'),
    headCell('× Second', 'An optional second source. Its value scales the first: at 0 the route does nothing, at full it works fully. Example: Macro 1 as second source turns an LFO’s wobble up and down.'),
    headCell('On', 'Switches the route off without losing it: its depth goes to 0 and comes back when you switch it on.'),
    headCell('', ''),
  );
  const empty = W.el('p', 'empty-note routes-empty', 'No routes yet. Drag a source’s handle (in the band below) onto a knob, or right-click a knob and pick “Modulate with”.');
  const list = W.el('div', 'mod-rows');
  const scroll = W.el('div', 'routes-scroll');
  scroll.append(list, empty);
  table.append(head, scroll);
  root.append(bar, table);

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
    const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'menu-item', def.name));
    btn.type = 'button';
    btn.dataset.action = ACTION_MOD_TARGET;
    btn.dataset.param = def.id;
    if (def.hint) btn.dataset.hint = def.hint;
    targetButtons.push(btn);
    block.append(btn);
  }
  sheet.append(sheetTitle, cols);
  pop.append(backdrop, sheet);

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
   * One row of the table, built once per route.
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
      // Wide enough for the longest source name ("Note rand 2") beside the list's arrow.
      scope: 'modsrc:' + trackId, list: true, width: SOURCE_W,
    });
    const via = W.createChoice({
      def: { id: m.id, name: 'Second source', kind: 'choice', min: 0, max: viaChoices.length - 1, default: 0, choices: viaChoices },
      scope: 'modvia:' + trackId, list: true, width: SOURCE_W,
    });
    const target = /** @type {HTMLButtonElement} */ (W.el('button', 'choice-name mod-target'));
    target.type = 'button';
    target.dataset.action = ACTION_MOD_TARGET_OPEN;
    target.dataset.id = m.id;
    target.dataset.hint = 'Pick another knob for this route';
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
    const on = /** @type {HTMLButtonElement} */ (W.el('button', 'toggle toggle-power mod-on'));
    on.type = 'button';
    on.dataset.action = ACTION_MOD_ONOFF;
    on.dataset.id = m.id;
    const icon = W.svg('svg', { class: 'toggle-icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' });
    icon.append(W.svg('path', { d: 'M5.2 4.4a5 5 0 1 0 5.6 0' }), W.svg('line', { x1: 8, y1: 2.6, x2: 8, y2: 7.6 }));
    on.append(icon);
    const remove = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn mod-remove', '×'));
    remove.type = 'button';
    remove.dataset.action = ACTION_MOD_REMOVE;
    remove.dataset.id = m.id;
    remove.dataset.hint = 'Remove this route';
    remove.setAttribute('aria-label', 'Remove this route');
    el.append(src.el, curve.el, depth.el, way, target, via.el, on, remove);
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
        way.dataset.hint = (two ? 'The knob swings to both sides of where it stands.' : 'The knob only moves one way from where it stands.') + ' Click to switch.';
        W.setClass(way, 'is-set', mod.way === 'one' || mod.way === 'two');
        const isOn = mod.amount !== 0;
        W.setClass(on, 'is-on', isOn);
        on.setAttribute('aria-pressed', isOn ? 'true' : 'false');
        on.dataset.hint = isOn ? 'Switch this route off (its depth is kept for when you switch it on again)' : 'Switch this route on again';
        W.setClass(el, 'is-route-off', !isOn);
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
    el: root,
    menus: pop,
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
      // Kept in its place while not needed, so the hint beside it never moves (item 51).
      W.setClass(sortBox, 'is-unseen', t.mods.length < 2);
      sort.update({ value: su.modSort || 0 });
      W.setText(count, t.mods.length + ' / ' + defs.synth.maxMods);
      // The target list, under the route it was opened from.
      const open = su.modTarget ? t.mods.find((m) => m.id === su.modTarget) : null;
      const row = open ? rows.get(open.id) : null;
      pop.hidden = !open || !row;
      if (open && row) {
        for (const btn of targetButtons) { btn.dataset.id = open.id; W.setClass(btn, 'is-current', btn.dataset.param === open.target); }
        const src = sources.find((s) => s.id === open.source);
        W.setText(sheetTitle, (src ? src.name : open.source) + ' → pick a target');
        const a = row.targetBtn.getBoundingClientRect();
        const box = sheet.getBoundingClientRect();
        const below = a.bottom + 2 + box.height <= window.innerHeight - 4;
        sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, a.left)) + 'px';
        sheet.style.top = (below ? a.bottom + 2 : Math.max(4, Math.min(a.top - 2 - box.height, window.innerHeight - box.height - 4))) + 'px';
      }
    },
  };
}
