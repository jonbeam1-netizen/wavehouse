// The synth window's controls and how they stay in step with the song. Every page and zone of the
// window (soundPage.js, modBand.js, mixPage.js, setupPage.js) asks this one binder for its knobs,
// faders, choices and switches, so a param shown in two places (an oscillator's level on the Sound
// page and on the Mix page) is one more control on the same list, and all of them carry the same
// hand habits: the modulation ring, the drop marks, the dimming of a block that is switched off.
//
// Updating is targeted so a knob drag stays cheap:
//   param id  -> the controls of that param       (bindParam)
//   group id  -> the displays of that group       (bindGroup: a picture, a block's on / off look)
//   everything                                    (all)
// The lists for the moving parts (live dots, playheads, pictures that follow modulation) are
// liveUpdaters, lfoUpdaters and tableUpdaters, as before.
//
// The sampler's window (view/samplerPanel.js) asks a binder of its own for its controls, so they
// have the same hand habits: it hands the sampler's params as `set` (they take no modulation, so
// no ring shows, and there are no sources).

import * as W from '../widgets/index.js';
import { clamp } from '../../input/paramMath.js';
import { groupParams, leaf } from './layout.js';
import { bipolarSources, effectiveWay } from './modMath.js';

/** @typedef {import('../widgets/dom.js').ParamDef} ParamDef */
/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../uiState.js').UiState} UiState */
/** @typedef {import('./layout.js').Group} Group */

/**
 * What a control may be told on top of its param.
 * @typedef {Object} Extra
 * @property {(t: Track) => boolean} [dim]    also dim it when this is true (it does nothing right now)
 * @property {(t: Track) => string} [name]    a name that follows other settings
 * @property {string[]} [names]               every name `name` may give (the knob is as wide as the longest)
 * @property {(t: Track) => string} [hint]
 * @property {string} [label]                 a fixed short name in place of the param's own
 */

/** Used when the caller hands no tuning numbers (the control gallery): the values of data/tuning.json. */
const DEFAULT_TUNING = {
  syncMaxRatio: 8, bendMax: 16, squeezeMin: 0.02, foldMaxGain: 6, fmMaxDepth: 1.5, stepsMaxBits: 6, warpDriveMax: 8, crushMaxBits: 8,
  filterMinHz: 12, filterMaxShare: 0.45, combMinHz: 25, shelfMaxDb: 18, peakMaxQ: 8, shelfMaxQ: 4, phaserMinOct: 0.3, phaserMaxOct: 2,
  formantCenter: 1000, vowels: [[300, 870, 2240], [570, 840, 2410], [730, 1090, 2440], [530, 1840, 2480], [270, 2290, 3010]],
};

/** A choice with more entries than this gets a drop list. */
const LIST_AT = 4;

/**
 * @param {{defs: Defs, lfoSyncBeats: number[], tuning?: any,
 *          set?: {params: ParamDef[], byId: Object<string, ParamDef>, sources?: {id: string, name: string}[]}}} ctx
 *        set: the params the controls are for (default: the synth's, with its modulation sources)
 */
export function createBinder(ctx) {
  const defs = ctx.defs;
  const E = Object.assign({}, DEFAULT_TUNING, ctx.tuning || {});
  const set = ctx.set || defs.synth;
  const sources = set.sources || [];
  const byId = set.byId;
  const groups = groupParams(set.params);

  /** @type {Map<string, Array<(t: Track, ui: UiState) => void>>} param id -> updaters */
  const byParam = new Map();
  /** @type {Map<string, Array<(t: Track, ui: UiState) => void>>} group id -> updaters */
  const byGroup = new Map();
  /** @type {Array<(t: Track, ui: UiState) => void>} every updater */
  const all = [];
  /** @type {{def: ParamDef, update: (t: Track, ui: UiState) => void}[]} every control that shows modulation */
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
  /** @type {{name: string, element: HTMLElement, hit: (x: number, y: number) => any}[]} */
  const surfaces = [];
  /** The track id the controls' data-scope says now, and that track (item 134: a picture's hit()
   *  hands the input layer the values a drag starts from). */
  const state = { scope: '', track: /** @type {Track|null} */ (null) };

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
   * @param {(t: Track, ui: UiState) => void} fn
   * @returns {void}
   */
  function bindParam(paramId, fn) {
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
    return def.id !== on && byId[on] !== undefined && t.params[on] < 0.5;
  }

  /**
   * A param's value now: where modulation has it, if it is being modulated, else the knob.
   * @param {Track} t
   * @param {string} id
   * @returns {number}
   */
  function now(t, id) {
    const live = liveVals.get(id);
    return live !== undefined ? live : t.params[id];
  }

  /**
   * What a control with routes shows of them: the summed depth, and the route a ring drag or an
   * Alt + drag changes (the one picked last, else the newest).
   * @param {Track} t
   * @param {UiState} ui
   * @param {ParamDef} def
   * @returns {{mod: number|null, range: number[]|null, ring: {scope: string, id: string, amount: number, name: string}|null, ringActive: boolean}}
   *          range (item 134): how far below and above its place the routes can take the knob, in
   *          knob travel ([lo, hi]): a one-way route reaches one side, a two-way route both
   */
  function routesOf(t, ui, def) {
    if (!def.mod) return { mod: null, range: null, ring: null, ringActive: false };
    let sum = 0;
    let lo = 0;
    let hi = 0;
    let count = 0;
    /** @type {boolean[]|null} */
    let bi = null;
    /** @type {import('../../song/song.js').Mod|null} */
    let last = null;
    /** @type {import('../../song/song.js').Mod|null} */
    let picked = null;
    let onCount = 0;
    for (const m of t.mods) {
      if (m.target !== def.id) continue;
      // A route switched off (batch 5a) moves nothing, so it adds nothing to the knob's sweep; Alt + drag
      // can still pick it.
      if (m.on !== false) {
        sum += m.amount;
        onCount++;
        if (!bi) bi = bipolarSources(sources, t);
        const two = effectiveWay(m, !!bi[sources.findIndex((x) => x.id === m.source)]) === 'two';
        if (two) { lo -= Math.abs(m.amount); hi += Math.abs(m.amount); } else if (m.amount < 0) lo += m.amount; else hi += m.amount;
      }
      count++;
      last = m;
      if (m.id === ui.selectedMod) picked = m;
    }
    const pick = picked || last;
    if (!count || !pick) return { mod: null, range: null, ring: null, ringActive: false };
    const src = sources.find((s) => s.id === pick.source);
    return {
      mod: onCount ? clamp(sum, -1, 1) : null,
      range: onCount ? [clamp(lo, -1, 0), clamp(hi, 0, 1)] : null,
      ring: { scope: 'mod:' + t.id, id: pick.id, amount: pick.amount, name: src ? src.name : pick.source },
      ringActive: ui.activeKey === 'mod:' + t.id + '|' + pick.id,
    };
  }

  /**
   * A knob for a number param. Size 'box' (item 134): the knob drawn as a number box, its value
   * always shown and no dial; it still takes drags, modulation drops and its menu like any knob.
   * @param {ParamDef} def
   * @param {'sm'|'md'|'lg'|'box'} [size]
   * @param {Extra} [x]
   * @returns {HTMLElement}
   */
  function knob(def, size, x) {
    const w = W.createKnob({ def, scope: '', size: size || 'sm', label: x && x.label ? x.label : undefined, names: x && x.names ? x.names : undefined });
    /** @param {Track} t @param {UiState} ui */
    const update = (t, ui) => {
      const r = routesOf(t, ui, def);
      const md = ui.modDrag;
      const live = liveVals.get(def.id);
      const over = !!md && !!md.over && md.over.param === def.id;
      w.update({
        value: t.params[def.id],
        mod: r.mod,
        modRange: r.range,
        live: live === undefined ? null : live,
        ring: r.ring,
        ringActive: r.ringActive,
        active: ui.activeKey === t.id + '|' + def.id,
        dropReady: !!md && !!def.mod,
        drop: over && !!def.mod,
        noDrop: over && !def.mod,
        off: off(t, def) || (x && x.dim ? x.dim(t) : false),
        name: x && x.name ? x.name(t) : undefined,
        hint: x && x.hint ? x.hint(t) : undefined,
      });
    };
    bindParam(def.id, update);
    knobs.push({ def, update });
    return w.el;
  }

  /**
   * A fader for a number param (the Mix page's levels). It takes modulation like a knob.
   * @param {ParamDef} def
   * @param {{orient?: 'h'|'v', label?: string}} [opts]
   * @param {Extra} [x]
   * @returns {HTMLElement}
   */
  function fader(def, opts, x) {
    const w = W.createFader({ def, scope: '', orient: (opts && opts.orient) || 'v', label: (opts && opts.label) || def.name });
    /** @param {Track} t @param {UiState} ui */
    const update = (t, ui) => {
      const r = routesOf(t, ui, def);
      const md = ui.modDrag;
      w.update({
        value: t.params[def.id], active: ui.activeKey === t.id + '|' + def.id,
        off: off(t, def) || (x && x.dim ? x.dim(t) : false),
        mod: r.mod, ring: r.ring,
        dropReady: !!md && !!def.mod, drop: !!md && !!md.over && md.over.param === def.id && !!def.mod,
      });
    };
    bindParam(def.id, update);
    knobs.push({ def, update });
    return w.el;
  }

  /**
   * A choice for a choice param.
   * @param {ParamDef} def
   * @param {{caption?: boolean|string, width?: string, list?: boolean, compact?: boolean}} [opts]
   *        caption: its name above (true) or another short name; compact: no step arrows (the
   *        wheel, the arrow keys and the list still step it)
   * @param {Extra} [x]
   * @returns {HTMLElement}
   */
  function choice(def, opts, x) {
    const o = opts || {};
    const n = (def.choices || []).length;
    const w = W.createChoice({
      def, scope: '', list: o.list !== undefined ? o.list : n > LIST_AT,
      label: o.caption === true ? def.name : o.caption || undefined, width: o.width,
    });
    if (o.compact) w.el.classList.add('choice-compact');
    bindParam(def.id, (t, ui) => w.update({
      value: t.params[def.id],
      open: ui.openChoice === t.id + '|' + def.id,
      off: off(t, def) || (x && x.dim ? x.dim(t) : false),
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
    bindParam(def.id, (t) => w.update({ value: t.params[def.id] }));
    return w.el;
  }

  /**
   * The right control for a param: a knob, a choice with its name above, or a pill switch.
   * @param {ParamDef} def
   * @param {Extra} [x]
   * @param {'sm'|'md'|'lg'} [size]
   * @returns {HTMLElement}
   */
  function control(def, x, size) {
    if (def.kind === 'toggle') return toggle(def, 'pill', x && x.label);
    if (def.kind === 'choice') return choice(def, { caption: (x && x.label) || true }, x);
    return knob(def, size || 'sm', x);
  }

  /**
   * The controls of some params of a group, by the part of their id after the dot. Params the
   * data file does not have are skipped.
   * @param {Group} g
   * @param {string[]} leaves
   * @param {Set<ParamDef>} [used]            filled with the params placed
   * @param {Object<string, Extra>} [extras]  by leaf
   * @param {'sm'|'md'|'lg'} [size]
   * @returns {HTMLElement[]}
   */
  function controls(g, leaves, used, extras, size) {
    /** @type {HTMLElement[]} */
    const out = [];
    for (const name of leaves) {
      const def = g.params.find((d) => leaf(d) === name);
      if (!def || (used && used.has(def))) continue;
      if (used) used.add(def);
      out.push(control(def, extras ? extras[name] : undefined, size));
    }
    return out;
  }

  /**
   * A drag handle for a modulation source: grab it and drop it on a knob. It shows how many
   * knobs the source moves and, while sound plays, how far out the source is.
   * @param {string} id          a source id
   * @param {string} [text]      shown beside the grip ('' = the grip alone)
   * @returns {HTMLElement|null} null when the Defs have no such source
   */
  function handle(id, text) {
    const src = sources.find((s) => s.id === id);
    if (!src) return null;
    const index = sources.indexOf(src);
    const el = W.el('span', 'src-handle' + (text ? ' has-text' : ''));
    el.dataset.modSource = id;
    el.dataset.hint = 'Drag ' + src.name + ' onto a knob to modulate it';
    const grip = W.el('span', 'src-grip');
    grip.setAttribute('aria-hidden', 'true');
    el.append(grip);
    if (text) el.append(W.el('span', 'src-handle-text', text));
    const count = W.el('span', 'src-count');
    const level = W.el('span', 'src-level');
    el.append(count, level);
    let shown = -1;
    /** @param {Track} t @param {UiState} ui */
    const update = (t, ui) => {
      let n = 0;
      for (const m of t.mods) if (m.source === id) n++;
      W.setText(count, n ? String(n) : '');
      W.setClass(el, 'has-targets', n > 0);
      W.setClass(el, 'is-dragging', !!ui.modDrag && ui.modDrag.source === id);
    };
    all.push(update);
    handleUpdaters.push(update);
    liveUpdaters.push((t, ui, s) => {
      const v = s.length ? Math.min(1, Math.abs(s[index] || 0)) : 0;
      const q = Math.round(v * 40);
      if (q === shown) return;
      shown = q;
      level.style.setProperty('--level', (q / 40).toFixed(3));
    });
    return el;
  }

  /** @type {Array<(t: Track, ui: UiState) => void>} the handles' counts (they follow the routes) */
  const handleUpdaters = [];

  /**
   * Points every control under these roots at this track (their data-scope), when the shown track changes.
   * @param {HTMLElement[]} roots
   * @param {string} trackId
   * @returns {void}
   */
  function rescope(roots, trackId) {
    if (trackId === state.scope) return;
    for (const root of roots) {
      for (const node of root.querySelectorAll('[data-scope]')) {
        const d = /** @type {HTMLElement} */ (node).dataset;
        if (d.scope === state.scope) d.scope = trackId;
      }
    }
    state.scope = trackId;
  }

  return {
    defs, E, sources, byId, groups, surfaces, liveVals, state,
    lfoSyncBeats: ctx.lfoSyncBeats,
    all, knobs, lfoUpdaters, tableUpdaters, liveUpdaters, handleUpdaters, byParam, byGroup,
    bindParam, bindGroup, off, now, knob, fader, choice, toggle, control, controls, handle, rescope,
    /**
     * A group of the data file by its id ('osc1', 'voice'), or undefined.
     * @param {string} id
     * @returns {Group|undefined}
     */
    group: (id) => groups.find((g) => g.id === id),
    /**
     * A param's def by group and leaf, or undefined.
     * @param {string} groupId
     * @param {string} name
     * @returns {ParamDef|undefined}
     */
    def: (groupId, name) => byId[groupId + '.' + name],
  };
}

/** @typedef {ReturnType<typeof createBinder>} Binder */
