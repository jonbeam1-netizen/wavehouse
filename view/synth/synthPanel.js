// The full synth panel: every synth param of Defs on one panel, built once from the param list
// (view/synth/layout.js groups it) and then only updated. Sections: the oscillators with their
// wavetable displays, sub, noise, the filters with their routing, the envelopes with live curve
// displays, the LFOs with the shape editor, macros, voice settings, and the modulation area
// (view/synth/modArea.js). It reads the song and the uiState and never changes them: every
// control carries data attributes and the input layer reports what the player does.
//
// Updating is targeted so a knob drag stays cheap: param(track, ui, id) updates the controls of
// one param and the displays of its group; mods() the rings and the matrix; live() the moving
// parts (live dots, playheads, chip levels) at screen rate.

import * as W from '../widgets/index.js';
import { toNorm, fromNorm, clamp } from '../../input/paramMath.js';
import { groupParams, groupTitle, leaf } from './layout.js';
import { createModArea } from './modArea.js';
import { createLfoClock } from './lfoPlayhead.js';

/** @typedef {import('../widgets/dom.js').ParamDef} ParamDef */
/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../uiState.js').UiState} UiState */
/** @typedef {import('./layout.js').Group} Group */

/**
 * @typedef {Object} SynthPanelCtx
 * @property {Defs} defs
 * @property {number[]} lfoSyncBeats   beats per LFO length choice (data/tuning.json engine.lfoSyncBeats)
 */

/**
 * @typedef {Object} SynthPanel
 * @property {HTMLElement} el
 * @property {HTMLElement} chips   the modulation source chips (the instrument header shows them)
 * @property {{name: string, element: HTMLElement, hit: (x: number, y: number) => any}[]} surfaces
 * @property {(track: Track, ui: UiState, bpm: number) => void} show      update everything
 * @property {(track: Track, ui: UiState, id: string) => void} param     one param and its group
 * @property {(track: Track, ui: UiState) => void} mods                   rings, chips, matrix
 * @property {(track: Track, ui: UiState) => void} lfos                   the LFO editors
 * @property {(track: Track, ui: UiState) => void} tables                 the wavetable displays
 * @property {(track: Track, ui: UiState, sources: number[], now: number, bpm: number) => void} live
 */

/** How many knob columns each kind of section uses. */
const COLS = { osc: 6, sub: 2, noise: 3, filter: 3, env: 4, lfo: 5, macros: 4, voice: 4 };
/** Knob size per kind of section. */
const SIZE = { macros: 'md' };
/** A choice with more entries than this gets a drop list. */
const LIST_AT = 4;

/**
 * @param {SynthPanelCtx} ctx
 * @returns {SynthPanel}
 */
export function createSynthPanel(ctx) {
  const defs = ctx.defs;
  const sources = defs.synth.sources;
  const groups = groupParams(defs.synth.params);
  const root = W.el('div', 'synth-panel');
  /** @type {{name: string, element: HTMLElement, hit: (x: number, y: number) => any}[]} */
  const surfaces = [];

  // ---- bindings ----
  /** @type {Map<string, Array<(t: Track, ui: UiState) => void>>} param id -> updaters */
  const byParam = new Map();
  /** @type {Map<string, Array<(t: Track, ui: UiState) => void>>} group id -> updaters */
  const byGroup = new Map();
  /** @type {Array<(t: Track, ui: UiState) => void>} every updater */
  const all = [];
  /** @type {{def: ParamDef, update: (t: Track, ui: UiState) => void}[]} */
  const knobs = [];
  /** @type {Array<(t: Track, ui: UiState) => void>} */
  const lfoUpdaters = [];
  /** @type {Array<(t: Track, ui: UiState) => void>} */
  const tableUpdaters = [];
  /** @type {Array<(t: Track, ui: UiState, src: number[], now: number, bpm: number) => void>} */
  const liveUpdaters = [];
  /** Live (modulated) values by param id, from the last meter. */
  /** @type {Map<string, number>} */
  const liveVals = new Map();
  /** The track id the controls' data-scope says now. */
  let scope = '';

  /**
   * @param {Map<string, Array<Function>>} map
   * @param {string} key
   * @param {(t: Track, ui: UiState) => void} fn
   * @returns {void}
   */
  function add(map, key, fn) {
    let list = map.get(key);
    if (!list) { list = []; map.set(key, list); }
    list.push(fn);
  }

  /**
   * @param {string} paramId
   * @param {string} groupId
   * @param {(t: Track, ui: UiState) => void} fn
   * @returns {void}
   */
  function bindParam(paramId, groupId, fn) {
    add(byParam, paramId, fn);
    all.push(fn);
  }

  /**
   * An updater for a group's displays, run when any param of the group changes.
   * @param {string} groupId
   * @param {(t: Track, ui: UiState) => void} fn
   * @returns {void}
   */
  function bindGroup(groupId, fn) {
    add(byGroup, groupId, fn);
    all.push(fn);
  }

  /**
   * Is the section of this param switched off?
   * @param {Track} t
   * @param {ParamDef} def
   * @returns {boolean}
   */
  function off(t, def) {
    const on = def.group + '.on';
    return def.id !== on && defs.synth.byId[on] !== undefined && t.params[on] < 0.5;
  }

  // ---- the controls ----

  /**
   * A knob for a number param.
   * @param {ParamDef} def
   * @param {'sm'|'md'|'lg'} size
   * @param {(t: Track) => boolean} [dim]  also dim it when this is true (rate while synced)
   * @returns {HTMLElement}
   */
  function knob(def, size, dim) {
    const w = W.createKnob({ def, scope: '', size });
    /** @param {Track} t @param {UiState} ui */
    const update = (t, ui) => {
      const routes = t.mods.filter((m) => m.target === def.id);
      let sum = 0;
      for (const m of routes) sum += m.amount;
      const pick = routes.find((m) => m.id === ui.selectedMod) || routes[routes.length - 1] || null;
      const src = pick ? sources.find((s) => s.id === pick.source) : null;
      const md = ui.modDrag;
      const live = liveVals.get(def.id);
      w.update({
        value: t.params[def.id],
        mod: routes.length ? clamp(sum, -1, 1) : null,
        live: live === undefined ? null : live,
        ring: pick ? { scope: 'mod:' + t.id, id: pick.id, amount: pick.amount, name: src ? src.name : pick.source } : null,
        ringActive: !!pick && ui.activeKey === 'mod:' + t.id + '|' + pick.id,
        active: ui.activeKey === t.id + '|' + def.id,
        dropReady: !!md && def.mod,
        drop: !!md && !!md.over && md.over.param === def.id,
        off: off(t, def) || (dim ? dim(t) : false),
      });
    };
    bindParam(def.id, def.group, update);
    knobs.push({ def, update });
    return w.el;
  }

  /**
   * A choice for a choice param.
   * @param {ParamDef} def
   * @param {{caption?: boolean, width?: string}} [opts]
   * @param {(t: Track) => boolean} [dim]
   * @returns {HTMLElement}
   */
  function choice(def, opts, dim) {
    const n = (def.choices || []).length;
    const w = W.createChoice({
      def, scope: '', list: n > LIST_AT, label: opts && opts.caption ? def.name : undefined,
      width: opts && opts.width,
    });
    bindParam(def.id, def.group, (t, ui) => w.update({
      value: t.params[def.id],
      open: ui.openChoice === t.id + '|' + def.id,
      off: off(t, def) || (dim ? dim(t) : false),
    }));
    return w.el;
  }

  /**
   * A toggle for a toggle param.
   * @param {ParamDef} def
   * @param {'power'|'pill'} look
   * @param {string} [label]
   * @returns {HTMLElement}
   */
  function toggle(def, look, label) {
    const w = W.createToggle({ def, scope: '', look, label: label || def.name });
    bindParam(def.id, def.group, (t) => w.update({ value: t.params[def.id] }));
    return w.el;
  }

  /**
   * Builds the usual body of a section: the toggles (besides the power switch) as pills, the
   * choices in a row with captions, the numbers as a knob grid.
   * @param {Group} g
   * @param {ParamDef[]} params   the params left to place
   * @param {Object<string, (t: Track) => boolean>} [dims]  param id -> when to dim it
   * @returns {HTMLElement[]}
   */
  function body(g, params, dims) {
    /** @type {HTMLElement[]} */
    const out = [];
    const toggles = params.filter((d) => d.kind === 'toggle');
    const choices = params.filter((d) => d.kind === 'choice');
    const numbers = params.filter((d) => d.kind === 'number');
    const d = dims || {};
    if (toggles.length || choices.length) {
      out.push(W.group('choice-row', [
        ...toggles.map((def) => toggle(def, 'pill')),
        ...choices.map((def) => choice(def, { caption: true }, d[def.id])),
      ]));
    }
    if (numbers.length) {
      const grid = W.group('knob-grid', numbers.map((def) => knob(def, /** @type {any} */ (SIZE)[g.kind] || 'sm', d[def.id])));
      grid.style.setProperty('--cols', String(/** @type {any} */ (COLS)[g.kind] || 4));
      out.push(grid);
    }
    return out;
  }

  /**
   * A section panel with its power switch (a '.on' toggle) in the head.
   * @param {Group} g
   * @param {{title?: string, tag?: string, tools?: HTMLElement[], className?: string}} [opts]
   * @returns {{panel: ReturnType<typeof W.createPanel>, rest: ParamDef[]}}
   */
  function section(g, opts) {
    const o = opts || {};
    const onDef = g.params.find((d) => leaf(d) === 'on' && d.kind === 'toggle');
    const power = onDef ? { el: toggle(onDef, 'power', groupTitle(g.id) + ' on') } : undefined;
    const panel = W.createPanel({
      title: o.title || groupTitle(g.id), power, tag: o.tag, tools: o.tools,
      className: 'sec sec-' + g.kind + (o.className ? ' ' + o.className : ''),
    });
    if (onDef) bindGroup(g.id, (t) => panel.update({ on: t.params[onDef.id] >= 0.5 }));
    return { panel, rest: g.params.filter((d) => d !== onDef) };
  }

  /**
   * A small chip for a modulation source, if the source exists (env and LFO heads).
   * @param {string} id
   * @returns {HTMLElement[]}
   */
  function headChip(id) {
    const src = sources.find((s) => s.id === id);
    if (!src) return [];
    const chip = W.createModChip({ source: src });
    const i = sources.indexOf(src);
    liveUpdaters.push((t, ui, s) => chip.update({
      count: t.mods.filter((m) => m.source === id).length,
      dragging: !!ui.modDrag && ui.modDrag.source === id,
      level: s.length ? Math.min(1, Math.abs(s[i])) : 0,
    }));
    all.push((t, ui) => chip.update({ count: t.mods.filter((m) => m.source === id).length, dragging: !!ui.modDrag && ui.modDrag.source === id, level: 0 }));
    return [chip.el];
  }

  // ---- the sections ----

  /**
   * An oscillator: wavetable choice in the head, the display with a 2D / 3D switch, the rest.
   * @param {Group} g
   * @returns {HTMLElement}
   */
  function buildOsc(g) {
    const tableDef = g.params.find((d) => leaf(d) === 'table' && d.kind === 'choice');
    const posDef = g.params.find((d) => leaf(d) === 'pos');
    const tools = tableDef ? [choice(tableDef, { width: '8.5rem' })] : [];
    const { panel, rest } = section(g, { title: 'OSC ' + g.index, tools });
    const display = W.createWaveDisplay({ mode: 'stack' });
    const tabGroup = 'wave-' + g.id;
    const view = W.createTabs({ group: tabGroup, tabs: [{ id: 'wave', label: '2D' }, { id: 'table', label: '3D' }], look: 'segment' });
    /** @param {Track} t @param {UiState} ui */
    const draw = (t, ui) => {
      const idx = tableDef ? Math.round(t.params[tableDef.id]) : 0;
      const live = posDef ? liveVals.get(posDef.id) : undefined;
      const pos = posDef ? (live !== undefined ? live : t.params[posDef.id]) : 0;
      const mode = (ui.tabs[tabGroup] || 'table') === 'table' ? 'stack' : 'single';
      view.update({ selected: mode === 'stack' ? 'table' : 'wave' });
      display.update({ frames: ui.tables[idx] || [], position: posDef ? toNorm(pos, posDef) : 0, mode, off: off(t, rest[0] || g.params[0]) });
    };
    bindGroup(g.id, draw);
    tableUpdaters.push(draw);
    if (posDef) liveUpdaters.push((t, ui) => { if (liveVals.has(posDef.id)) draw(t, ui); });
    const params = rest.filter((d) => d !== tableDef);
    const parts = body(g, params);
    panel.body.append(W.group('wave-wrap', [display.el, view.el]), ...parts);
    return panel.el;
  }

  /**
   * The envelopes: one panel, a tab per envelope (as many as the data file has), each with its
   * live curve display and knobs, and a chip to drag in the head. Envelope 1 shapes the volume.
   * @param {Group[]} envGroups
   * @returns {HTMLElement}
   */
  function buildEnvs(envGroups) {
    const strip = W.createTabs({ group: 'env', tabs: envGroups.map((g, i) => ({ id: String(i), label: String(g.index) })) });
    const note = W.el('span', 'panel-tag', 'Volume');
    const chips = W.el('span', 'head-chips');
    const panel = W.createPanel({ title: 'Envelope', tools: [note, strip.el, chips], className: 'sec sec-env' });
    all.push((t, ui) => {
      strip.update({ selected: String(ui.envTab) });
      // The first envelope is the one that shapes the volume of every note.
      note.hidden = ui.envTab !== 0;
    });
    envGroups.forEach((g, i) => {
      const page = W.el('div', 'env-page');
      const display = W.createEnvelope();
      const p = (/** @type {string} */ k) => g.id + '.' + k;
      const srcIndex = sources.findIndex((s) => s.id === g.id);
      const chip = headChip(g.id);
      let level = /** @type {number|null} */ (null);
      /** @param {Track} t */
      const draw = (t) => display.update({
        attack: t.params[p('attack')] || 0, hold: t.params[p('hold')] || 0, decay: t.params[p('decay')] || 0,
        sustain: t.params[p('sustain')] || 0, release: t.params[p('release')] || 0,
        attackCurve: t.params[p('attackCurve')] || 0, decayCurve: t.params[p('decayCurve')] || 0,
        releaseCurve: t.params[p('releaseCurve')] || 0, level,
      });
      bindGroup(g.id, draw);
      liveUpdaters.push((t, ui, s) => {
        if (ui.envTab !== i) return;
        const next = srcIndex >= 0 && s.length ? s[srcIndex] : null;
        if (next === level || (next !== null && level !== null && Math.abs(next - level) < 0.004)) return;
        level = next;
        draw(t);
      });
      all.push((t, ui) => {
        page.hidden = ui.envTab !== i;
        chip.forEach((c) => { c.hidden = ui.envTab !== i; });
      });
      chips.append(...chip);
      page.append(display.el, ...body(g, g.params));
      panel.body.append(page);
    });
    return panel.el;
  }

  /**
   * The LFOs: one panel, a tab per LFO, each with the shape editor and its settings.
   * @param {Group[]} lfoGroups
   * @returns {HTMLElement}
   */
  function buildLfos(lfoGroups) {
    const strip = W.createTabs({ group: 'lfo', tabs: lfoGroups.map((g, i) => ({ id: String(i), label: String(g.index) })) });
    const chips = W.el('span', 'head-chips');
    const panel = W.createPanel({ title: 'LFO', tools: [strip.el, chips], className: 'sec sec-lfo' });
    all.push((t, ui) => strip.update({ selected: String(ui.lfoTab) }));
    lfoGroups.forEach((g, i) => {
      const page = W.el('div', 'lfo-page');
      const editor = W.createLfoEditor({ scope: '', index: i, gridX: 8, gridY: 4 });
      const clock = createLfoClock();
      let phase = /** @type {number|null} */ (null);
      const srcIndex = sources.findIndex((s) => s.id === g.id);
      const chip = headChip(g.id);
      /** @param {Track} t @param {UiState} ui */
      const draw = (t, ui) => {
        const h = ui.lfoHover && ui.lfoHover.index === i ? ui.lfoHover : null;
        editor.update({ shape: t.lfos[i] || { points: [] }, hover: h, phase });
      };
      lfoUpdaters.push(draw);
      all.push(draw);
      const id = (/** @type {string} */ k) => g.id + '.' + k;
      const syncOn = (/** @type {Track} */ t) => t.params[id('sync')] >= 0.5;
      liveUpdaters.push((t, ui, s, now, bpm) => {
        if (ui.lfoTab !== i) return;
        const beatsIdx = Math.round(t.params[id('beats')] || 0);
        const next = clock.step({
          shape: t.lfos[i] || { points: [] }, value: srcIndex >= 0 && s.length ? s[srcIndex] : null,
          polarity: Math.round(t.params[id('polarity')] || 0), rate: liveVals.get(id('rate')) || t.params[id('rate')] || 1,
          sync: syncOn(t), beats: ctx.lfoSyncBeats[beatsIdx] || 1, bpm, now,
        });
        if (next === phase) return;
        phase = next;
        draw(t, ui);
      });
      // The editor's scope is the track, set when the panel is shown (the input layer reads it from hit()).
      surfaces.push({ name: 'lfoShape', element: editor.canvas, hit: (x, y) => Object.assign(editor.hit(x, y), { scope }) });
      // Rate means nothing while the LFO follows the tempo, and the length nothing while it does not.
      const dims = { [id('rate')]: syncOn, [id('beats')]: (/** @type {Track} */ t) => !syncOn(t) };
      page.append(editor.el, W.group('lfo-settings', body(g, g.params, dims)));
      all.push((t, ui) => {
        page.hidden = ui.lfoTab !== i;
        chip.forEach((c) => { c.hidden = ui.lfoTab !== i; });
      });
      chips.append(...chip);
      panel.body.append(page);
    });
    return panel.el;
  }

  /**
   * The filters: both filters side by side in one panel, the routing between them in the head.
   * @param {Group[]} filterGroups
   * @param {Group|undefined} routing
   * @returns {HTMLElement}
   */
  function buildFilters(filterGroups, routing) {
    const tools = routing ? routing.params.map((def) => choice(def, { width: '5.6rem' })) : [];
    const panel = W.createPanel({ title: 'Filters', tools, className: 'sec sec-filters' });
    const cols = W.el('div', 'filter-cols');
    for (const g of filterGroups) {
      const onDef = g.params.find((d) => leaf(d) === 'on' && d.kind === 'toggle');
      const typeDef = g.params.find((d) => leaf(d) === 'type' && d.kind === 'choice');
      const col = W.el('div', 'filter-col');
      const head = W.el('div', 'sub-head');
      if (onDef) head.append(toggle(onDef, 'power', groupTitle(g.id) + ' on'));
      head.append(W.el('span', 'sub-title', groupTitle(g.id)));
      if (typeDef) head.append(choice(typeDef, { width: '5.6rem' }));
      if (onDef) bindGroup(g.id, (t) => col.classList.toggle('is-off', t.params[onDef.id] < 0.5));
      col.append(head, ...body(g, g.params.filter((d) => d !== onDef && d !== typeDef)));
      cols.append(col);
    }
    panel.body.append(cols);
    return panel.el;
  }

  /**
   * Any other group (sub, noise, macros, voice, and groups added to the data file later).
   * @param {Group} g
   * @returns {HTMLElement}
   */
  function buildPlain(g) {
    const { panel, rest } = section(g);
    panel.body.append(...body(g, rest));
    return panel.el;
  }

  // ---- put it together, in file order ----
  const grid = W.el('div', 'synth-grid');
  const filterGroups = groups.filter((g) => g.kind === 'filter');
  const routing = groups.find((g) => g.kind === 'filters');
  const lfoGroups = groups.filter((g) => g.kind === 'lfo');
  const envGroups = groups.filter((g) => g.kind === 'env');
  let filtersDone = false;
  let lfosDone = false;
  let envsDone = false;
  for (const g of groups) {
    if (g.kind === 'osc') grid.append(buildOsc(g));
    else if (g.kind === 'env') {
      if (!envsDone) grid.append(buildEnvs(envGroups));
      envsDone = true;
    } else if (g.kind === 'filter' || g.kind === 'filters') {
      if (!filtersDone) grid.append(buildFilters(filterGroups, routing));
      filtersDone = true;
    } else if (g.kind === 'lfo') {
      if (!lfosDone) grid.append(buildLfos(lfoGroups));
      lfosDone = true;
    } else grid.append(buildPlain(g));
  }
  const modArea = createModArea({ defs });
  grid.append(modArea.el);
  root.append(grid);

  /**
   * Points every control at this track (their data-scope), when the shown track changes.
   * @param {string} trackId
   * @returns {void}
   */
  function rescope(trackId) {
    if (trackId === scope) return;
    for (const node of root.querySelectorAll('[data-scope]')) {
      const d = /** @type {HTMLElement} */ (node).dataset;
      if (d.scope === scope) d.scope = trackId;
    }
    scope = trackId;
  }

  /**
   * Works out the live (modulated) value of every knob that has a route.
   * @param {Track} t
   * @param {number[]} s   meter.sources
   * @returns {void}
   */
  function computeLive(t, s) {
    liveVals.clear();
    if (!s.length) return;
    /** @type {Map<string, number>} */
    const sums = new Map();
    for (const m of t.mods) {
      const i = sources.findIndex((x) => x.id === m.source);
      if (i < 0 || !Number.isFinite(s[i])) continue;
      sums.set(m.target, (sums.get(m.target) || 0) + m.amount * s[i]);
    }
    for (const [param, add2] of sums) {
      const def = defs.synth.byId[param];
      if (!def || def.kind !== 'number') continue;
      liveVals.set(param, fromNorm(clamp(toNorm(t.params[param], def) + add2, 0, 1), def));
    }
  }

  let hadLive = false;

  return {
    el: root,
    chips: modArea.chips,
    surfaces,
    show(t, ui) {
      rescope(t.id);
      for (const fn of all) fn(t, ui);
      modArea.update(t, ui);
    },
    param(t, ui, id) {
      const def = defs.synth.byId[id];
      for (const fn of byParam.get(id) || []) fn(t, ui);
      if (def) for (const fn of byGroup.get(def.group) || []) fn(t, ui);
      // A section's power switch dims every control of the section.
      if (def && leaf(def) === 'on') for (const p of defs.synth.params) if (p.group === def.group) for (const fn of byParam.get(p.id) || []) fn(t, ui);
      // An LFO's tempo switch dims its rate or its length.
      if (def && leaf(def) === 'sync') for (const p of defs.synth.params) if (p.group === def.group) for (const fn of byParam.get(p.id) || []) fn(t, ui);
    },
    mods(t, ui) {
      for (const k of knobs) k.update(t, ui);
      modArea.update(t, ui);
    },
    lfos(t, ui) { for (const fn of lfoUpdaters) fn(t, ui); },
    tables(t, ui) { for (const fn of tableUpdaters) fn(t, ui); },
    live(t, ui, s, now, bpm) {
      computeLive(t, s);
      const has = liveVals.size > 0;
      // Knobs with a route move their live dot; when sound stops, every dot goes away once.
      if (has || hadLive) for (const k of knobs) if (has ? t.mods.some((m) => m.target === k.def.id) : true) k.update(t, ui);
      hadLive = has;
      for (const fn of liveUpdaters) fn(t, ui, s, now, bpm);
      modArea.live(t, ui, s);
    },
  };
}

