// The full synth panel: every synth param of Defs on one panel, built once from the param list
// (view/synth/layout.js groups it) and then only updated. Sections: the oscillators with their
// wavetable picture (it shows the wave after its warps), sub, noise, the filters with their
// response picture, the envelopes with live curves you can bend by dragging, the LFOs with the
// shape editor and the shape library, the random sources, macros, voice settings with a scope,
// and the modulation area (view/synth/modArea.js). It reads the song and the uiState and never
// changes them: every control carries data attributes and the input layer reports what the
// player does.
//
// How a section is laid out: inside a section, controls that belong together sit in a small
// named group ("Unison", "Warp", "Ring"...), so a sound designer finds a control by its group
// first and its name second. The groups are named here; which params exist, their ranges, names
// and tooltips all come from data/synthParams.json. A param the data file has that no group
// below names still shows, at the end of its section.
//
// Updating is targeted so a knob drag stays cheap: param(track, ui, id) updates the controls of
// one param and the displays of its group; mods() the rings and the matrix; live() the moving
// parts (live dots, playheads, chip levels, the scope) at screen rate.

import * as W from '../widgets/index.js';
import { toNorm, fromNorm, clamp, lfoValueAt } from '../../input/paramMath.js';
import { groupParams, groupTitle, leaf } from './layout.js';
import { createModArea } from './modArea.js';
import { createLfoClock } from './lfoPlayhead.js';
import { warpedValue, isWarped } from './warpMath.js';
import { filterGain } from './filterMath.js';
import { bipolarSources, routeTravel } from './modMath.js';
import {
  ACTION_CANCEL, ACTION_LFO_MENU, ACTION_LFO_SHAPE_LOAD, ACTION_LFO_SHAPE_SAVE, ACTION_LFO_SHAPE_DROP,
} from '../../input/actions.js';

/** @typedef {import('../widgets/dom.js').ParamDef} ParamDef */
/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../uiState.js').UiState} UiState */
/** @typedef {import('./layout.js').Group} Group */

/**
 * @typedef {Object} SynthPanelCtx
 * @property {Defs} defs
 * @property {number[]} lfoSyncBeats   beats per LFO length choice (data/tuning.json engine.lfoSyncBeats)
 * @property {any} [tuning]            data/tuning.json "engine" (the warp and filter numbers the pictures need)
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
 * @property {(track: Track, ui: UiState, sources: number[], now: number, bpm: number, scope?: any) => void} live
 */

/** How many knob columns each kind of section uses (sections laid out by the plain rule). */
const COLS = { sub: 2, noise: 3, macros: 4 };
/** Knob size per kind of section. */
const SIZE = { macros: 'md' };
/** A choice with more entries than this gets a drop list. */
const LIST_AT = 4;
/** The sample rate the filter picture is worked out for (the curve barely differs at others). */
const PICTURE_RATE = 48000;

/** Used when the caller hands no tuning numbers (the control gallery): the values of data/tuning.json. */
const DEFAULT_TUNING = {
  syncMaxRatio: 8, bendMax: 16, squeezeMin: 0.02, foldMaxGain: 6, fmMaxDepth: 1.5, stepsMaxBits: 6, warpDriveMax: 8, crushMaxBits: 8,
  filterMinHz: 12, filterMaxShare: 0.45, combMinHz: 25, shelfMaxDb: 18, peakMaxQ: 8, shelfMaxQ: 4, phaserMinOct: 0.3, phaserMaxOct: 2,
  formantCenter: 1000, vowels: [[300, 870, 2240], [570, 840, 2410], [730, 1090, 2440], [530, 1840, 2480], [270, 2290, 3010]],
};

/**
 * @param {SynthPanelCtx} ctx
 * @returns {SynthPanel}
 */
export function createSynthPanel(ctx) {
  const defs = ctx.defs;
  const E = Object.assign({}, DEFAULT_TUNING, ctx.tuning || {});
  const sources = defs.synth.sources;
  const byId = defs.synth.byId;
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

  // ---- the controls ----

  /**
   * What a control may be told on top of its param.
   * @typedef {Object} Extra
   * @property {(t: Track) => boolean} [dim]    also dim it when this is true (it does nothing right now)
   * @property {(t: Track) => string} [name]    a name that follows other settings
   * @property {(t: Track) => string} [hint]
   */

  /**
   * A knob for a number param.
   * @param {ParamDef} def
   * @param {'sm'|'md'|'lg'} size
   * @param {Extra} [x]
   * @returns {HTMLElement}
   */
  function knob(def, size, x) {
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
      const over = !!md && !!md.over && md.over.param === def.id;
      w.update({
        value: t.params[def.id],
        mod: routes.length ? clamp(sum, -1, 1) : null,
        live: live === undefined ? null : live,
        ring: pick ? { scope: 'mod:' + t.id, id: pick.id, amount: pick.amount, name: src ? src.name : pick.source } : null,
        ringActive: !!pick && ui.activeKey === 'mod:' + t.id + '|' + pick.id,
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
   * A choice for a choice param.
   * @param {ParamDef} def
   * @param {{caption?: boolean, width?: string}} [opts]
   * @param {Extra} [x]
   * @returns {HTMLElement}
   */
  function choice(def, opts, x) {
    const n = (def.choices || []).length;
    const w = W.createChoice({
      def, scope: '', list: n > LIST_AT, label: opts && opts.caption ? def.name : undefined,
      width: opts && opts.width,
    });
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
    if (def.kind === 'toggle') return toggle(def, 'pill');
    if (def.kind === 'choice') return choice(def, { caption: true }, x);
    return knob(def, size || 'sm', x);
  }

  /**
   * A small named group of controls inside a section. Params the data file does not have are
   * skipped; a group with nothing in it is not made.
   * @param {string} caption
   * @param {Group} g
   * @param {string[]} leaves              which params, by the part of their id after the dot
   * @param {Set<ParamDef>} used           filled with the params placed
   * @param {Object<string, Extra>} [extras]  by leaf
   * @param {string} [hint]                tooltip of the caption
   * @returns {HTMLElement|null}
   */
  function subGroup(caption, g, leaves, used, extras, hint) {
    /** @type {HTMLElement[]} */
    const items = [];
    for (const name of leaves) {
      const def = g.params.find((d) => leaf(d) === name);
      if (!def || used.has(def)) continue;
      used.add(def);
      items.push(control(def, extras ? extras[name] : undefined));
    }
    if (!items.length) return null;
    const box = W.el('div', 'sub-group');
    const cap = W.el('span', 'sub-cap', caption);
    if (hint) cap.title = hint;
    const row = W.el('div', 'sub-items');
    row.append(...items);
    box.append(cap, row);
    return box;
  }

  /**
   * Builds the plain body of a section: the toggles (besides the power switch) as pills, the
   * choices in a row with captions, the numbers as a knob grid.
   * @param {Group} g
   * @param {ParamDef[]} params   the params left to place
   * @param {Object<string, Extra>} [extras]  by param id
   * @returns {HTMLElement[]}
   */
  function body(g, params, extras) {
    /** @type {HTMLElement[]} */
    const out = [];
    const toggles = params.filter((d) => d.kind === 'toggle');
    const choices = params.filter((d) => d.kind === 'choice');
    const numbers = params.filter((d) => d.kind === 'number');
    const x = extras || {};
    if (toggles.length || choices.length) {
      out.push(W.group('choice-row', [
        ...toggles.map((def) => toggle(def, 'pill')),
        ...choices.map((def) => choice(def, { caption: true }, x[def.id])),
      ]));
    }
    if (numbers.length) {
      const grid = W.group('knob-grid', numbers.map((def) => knob(def, /** @type {any} */ (SIZE)[g.kind] || 'sm', x[def.id])));
      grid.style.setProperty('--cols', String(/** @type {any} */ (COLS)[g.kind] || Math.min(6, Math.max(2, numbers.length))));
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
   * A small chip for a modulation source, if the source exists (env, LFO and random heads).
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

  // ---- the wave an oscillator (or the sub) makes, for the pictures of FM and ring ----

  /**
   * One cycle of oscillator `index` (0 based; the index after the last is the sub) as a function
   * of phase, and its pitch in semitones against the note, or null when its table is not here yet.
   * @param {Track} t
   * @param {UiState} ui
   * @param {number} index
   * @returns {{wave: (p: number) => number, semis: number}|null}
   */
  function sourceWave(t, ui, index) {
    const oscs = groups.filter((x) => x.kind === 'osc');
    const g = oscs[index];
    if (!g) {
      const shape = Math.round(t.params['sub.shape'] || 0);
      const semis = (Math.round(t.params['sub.octave'] === undefined ? 1 : t.params['sub.octave']) - 2) * 12;
      /** @param {number} p @returns {number} */
      const wave = (p) => (shape === 0 ? Math.sin(2 * Math.PI * p) : shape === 1 ? 1 - 4 * Math.abs(p - 0.5) : shape === 2 ? 2 * p - 1 : p < 0.5 ? 1 : -1);
      return { wave, semis };
    }
    const frames = ui.tables[Math.round(t.params[g.id + '.table'] || 0)];
    if (!frames || !frames.length) return null;
    const pos = clamp(now(t, g.id + '.pos') || 0, 0, 1) * (frames.length - 1);
    const fa = frames[Math.floor(pos)];
    const fb = frames[Math.min(frames.length - 1, Math.floor(pos) + 1)];
    const ft = pos - Math.floor(pos);
    /** @param {number} p @returns {number} */
    const wave = (p) => {
      const x = p * (fa.length - 1);
      const i = Math.floor(x);
      const a = fa[i] + ((fa[i + 1] === undefined ? fa[i] : fa[i + 1]) - fa[i]) * (x - i);
      const b = fb[i] + ((fb[i + 1] === undefined ? fb[i] : fb[i + 1]) - fb[i]) * (x - i);
      return a + (b - a) * ft;
    };
    return { wave, semis: pitchOf(t, g.id) };
  }

  /**
   * An oscillator's pitch against the note, in semitones.
   * @param {Track} t
   * @param {string} id   'osc1'...
   * @returns {number}
   */
  function pitchOf(t, id) {
    return (Math.round(t.params[id + '.octave'] === undefined ? 3 : t.params[id + '.octave']) - 3) * 12
      + Math.round(t.params[id + '.semi'] || 0) + (t.params[id + '.fine'] || 0) / 100;
  }

  // ---- the sections ----

  /**
   * An oscillator: wavetable choice in the head, the picture with a 2D / 3D switch, then its
   * groups: tone, pitch, unison, warp, ring, start.
   * @param {Group} g
   * @returns {HTMLElement}
   */
  function buildOsc(g) {
    const id = (/** @type {string} */ k) => g.id + '.' + k;
    const has = (/** @type {string} */ k) => byId[id(k)] !== undefined;
    const tableDef = g.params.find((d) => leaf(d) === 'table' && d.kind === 'choice');
    const posDef = g.params.find((d) => leaf(d) === 'pos');
    const tools = tableDef ? [choice(tableDef, { width: '8.5rem' })] : [];
    const { panel, rest } = section(g, { title: 'OSC ' + g.index, tools });
    const display = W.createWaveDisplay({ mode: 'stack' });
    const tabGroup = 'wave-' + g.id;
    const view = W.createTabs({ group: tabGroup, tabs: [{ id: 'wave', label: '2D' }, { id: 'table', label: '3D' }], look: 'segment' });
    const note = W.el('span', 'wave-note');
    /** @param {Track} t @param {UiState} ui */
    const draw = (t, ui) => {
      const idx = tableDef ? Math.round(t.params[tableDef.id]) : 0;
      const pos = posDef ? now(t, posDef.id) : 0;
      const mode = (ui.tabs[tabGroup] || 'table') === 'table' ? 'stack' : 'single';
      view.update({ selected: mode === 'stack' ? 'table' : 'wave' });
      // The warps, so the picture is the wave as it sounds.
      const warp = has('warp') ? Math.round(t.params[id('warp')]) : 0;
      const ring = has('ringMode') ? Math.round(t.params[id('ringMode')]) : 0;
      const fmSrc = warp === 6 ? sourceWave(t, ui, Math.round(t.params[id('fmFrom')] || 0)) : null;
      const ringSrc = ring ? sourceWave(t, ui, Math.round(t.params[id('ringFrom')] || 0)) : null;
      const own = pitchOf(t, g.id);
      const spec = {
        mode: warp, amt: has('warpAmt') ? now(t, id('warpAmt')) : 0,
        mode2: has('warp2') ? Math.round(t.params[id('warp2')]) : 0, amt2: has('warp2Amt') ? now(t, id('warp2Amt')) : 0,
        fm: fmSrc ? fmSrc.wave : null, fmRatio: fmSrc ? Math.pow(2, (fmSrc.semis - own) / 12) : 1,
        ring, ringAmt: has('ringAmt') ? now(t, id('ringAmt')) : 0,
        ringWave: ringSrc ? ringSrc.wave : null, ringRatio: ringSrc ? Math.pow(2, (ringSrc.semis - own) / 12) : 1,
      };
      const warped = isWarped(spec);
      W.setText(note, warped ? 'after warp' : '');
      display.update({
        frames: ui.tables[idx] || [], position: posDef ? toNorm(pos, posDef) : 0, mode, off: off(t, rest[0] || g.params[0]),
        shape: warped ? (wave, p) => warpedValue(wave, p, spec, E) : null,
      });
    };
    bindGroup(g.id, draw);
    tableUpdaters.push(draw);
    // The picture follows modulation of its own position and warp amounts.
    const moving = ['pos', 'warpAmt', 'warp2Amt', 'ringAmt'].map(id);
    let wasLive = false;
    liveUpdaters.push((t, ui) => {
      const isLive = moving.some((p) => liveVals.has(p));
      if (isLive || wasLive) draw(t, ui);
      wasLive = isLive;
    });

    /** @type {Set<ParamDef>} */
    const used = new Set(tableDef ? [tableDef] : []);
    const solo = (/** @type {Track} */ t) => Math.round(t.params[id('unison')] || 1) < 2;
    const noWarp = (/** @type {Track} */ t) => Math.round(t.params[id('warp')] || 0) === 0;
    const noWarp2 = (/** @type {Track} */ t) => Math.round(t.params[id('warp2')] || 0) === 0;
    const noRing = (/** @type {Track} */ t) => Math.round(t.params[id('ringMode')] || 0) === 0;
    const parts = [
      subGroup('Tone', g, ['pos', 'level', 'pan'], used),
      subGroup('Pitch', g, ['octave', 'semi', 'fine'], used),
      subGroup('Unison', g, ['unison', 'detune', 'blend', 'width', 'uniBias', 'uniMode', 'uniRange'], used, {
        detune: { dim: solo }, blend: { dim: solo }, width: { dim: solo }, uniBias: { dim: solo }, uniMode: { dim: solo }, uniRange: { dim: solo },
      }, 'Copies of the oscillator played together. Blend is how loud the outer copies are; Width is how far they are spread left to right.'),
      subGroup('Warp', g, ['warp', 'warpAmt', 'fmFrom', 'warp2', 'warp2Amt'], used, {
        warpAmt: { dim: noWarp }, fmFrom: { dim: (t) => Math.round(t.params[id('warp')] || 0) !== 6 }, warp2Amt: { dim: noWarp2 },
      }, 'Bends the wave. Warp 2 reshapes it once more, after the first.'),
      subGroup('Ring', g, ['ringMode', 'ringFrom', 'ringAmt'], used, { ringFrom: { dim: noRing }, ringAmt: { dim: noRing } },
        'Multiplies this oscillator by another one.'),
      subGroup('Start', g, ['phase', 'random', 'out'], used),
    ].filter(Boolean);
    const groupsBox = W.el('div', 'sub-groups');
    groupsBox.append(.../** @type {HTMLElement[]} */ (parts));
    const left = rest.filter((d) => !used.has(d));
    panel.body.append(W.group('wave-wrap', [display.el, view.el, note]), groupsBox, ...body(g, left));
    return panel.el;
  }

  /**
   * The envelopes: one panel, a tab per envelope (as many as the data file has), each with its
   * live curve (drag a stage up or down to bend it), its knobs and a chip to drag in the head.
   * @param {Group[]} envGroups
   * @returns {HTMLElement}
   */
  function buildEnvs(envGroups) {
    const strip = W.createTabs({ group: 'env', tabs: envGroups.map((g, i) => ({ id: String(i), label: String(g.index) })) });
    const note = W.el('span', 'panel-tag', 'Volume');
    note.title = 'This envelope shapes the volume of every note (set under Voice, Volume env).';
    const chips = W.el('span', 'head-chips');
    const panel = W.createPanel({ title: 'Envelope', tools: [note, strip.el, chips], className: 'sec sec-env' });
    all.push((t, ui) => {
      strip.update({ selected: String(ui.envTab) });
      note.hidden = ui.envTab !== Math.round(t.params['voice.ampEnv'] || 0);
    });
    envGroups.forEach((g, i) => {
      const page = W.el('div', 'env-page');
      const display = W.createEnvelope();
      display.el.title = 'Drag the attack, decay or release part up or down to bend it. Double-click to make it straight.';
      const p = (/** @type {string} */ k) => g.id + '.' + k;
      const srcIndex = sources.findIndex((s) => s.id === g.id);
      const chip = headChip(g.id);
      let level = /** @type {number|null} */ (null);
      /** @param {Track} t @param {UiState} ui */
      const draw = (t, ui) => {
        const h = ui.synthUi && ui.synthUi.envHover;
        display.update({
          attack: t.params[p('attack')] || 0, hold: t.params[p('hold')] || 0, decay: t.params[p('decay')] || 0,
          sustain: t.params[p('sustain')] || 0, release: t.params[p('release')] || 0,
          attackCurve: t.params[p('attackCurve')] || 0, decayCurve: t.params[p('decayCurve')] || 0,
          releaseCurve: t.params[p('releaseCurve')] || 0, level,
          loop: (t.params[p('loop')] || 0) >= 0.5,
          hover: h && h.env === g.id ? h.stage : '',
        });
      };
      bindGroup(g.id, draw);
      lfoUpdaters.push(draw);
      liveUpdaters.push((t, ui, s) => {
        if (ui.envTab !== i) return;
        const next = srcIndex >= 0 && s.length ? s[srcIndex] : null;
        if (next === level || (next !== null && level !== null && Math.abs(next - level) < 0.004)) return;
        level = next;
        draw(t, ui);
      });
      all.push((t, ui) => {
        page.hidden = ui.envTab !== i;
        chip.forEach((c) => { c.hidden = ui.envTab !== i; });
      });
      // The bends are dragged on the curve itself (input/surfaces/envShape.js).
      surfaces.push({
        name: 'envShape', element: display.canvas,
        hit: (x, y) => {
          const h = display.hit(x, y);
          return { scope, env: g.id, stage: h ? h.stage : '', bend: h ? h.bend : 0, param: h ? p(h.stage + 'Curve') : '', y, height: display.canvas.clientHeight || 60 };
        },
      });
      chips.append(...chip);
      /** @type {Set<ParamDef>} */
      const used = new Set();
      const times = subGroup('Shape', g, ['attack', 'hold', 'decay', 'sustain', 'release'], used);
      const bends = subGroup('Bend', g, ['attackCurve', 'decayCurve', 'releaseCurve', 'loop'], used, undefined,
        'How each part is bent. You can also drag the parts on the picture.');
      const groupsBox = W.el('div', 'sub-groups');
      if (times) groupsBox.append(times);
      if (bends) groupsBox.append(bends);
      page.append(display.el, groupsBox, ...body(g, g.params.filter((d) => !used.has(d))));
      panel.body.append(page);
    });
    return panel.el;
  }

  /**
   * A small picture of an LFO shape for the shape list.
   * @param {{points: any[]}} shape
   * @returns {SVGElement}
   */
  function shapeIcon(shape) {
    const n = 24;
    let d = '';
    for (let i = 0; i <= n; i++) d += (i ? 'L' : 'M') + ((i / n) * 30 + 1).toFixed(1) + ' ' + (13 - lfoValueAt(/** @type {any} */ (shape), i / n) * 12).toFixed(1);
    const icon = W.svg('svg', { class: 'shape-icon', viewBox: '0 0 32 14', 'aria-hidden': 'true' });
    icon.append(W.svg('path', { d }));
    return icon;
  }

  /**
   * The LFO shape list: our built-in shapes (data/lfoShapes.json), the player's own, and "save".
   * One list for the panel, opened from the LFO that is showing.
   * @returns {{el: HTMLElement, update: (t: Track, ui: UiState) => void}}
   */
  function buildShapeMenu() {
    const pop = W.el('div', 'seq-menu-pop lfo-shape-pop');
    pop.hidden = true;
    const backdrop = W.el('div', 'choice-backdrop');
    backdrop.dataset.action = ACTION_CANCEL;
    const sheet = W.el('div', 'menu-sheet lfo-shape-sheet');
    const title = W.el('p', 'menu-title');
    const builtIn = W.el('div', 'shape-grid');
    const built = (defs.synth.lfoShapes || []).map((sh) => {
      const b = /** @type {HTMLButtonElement} */ (W.el('button', 'shape-item'));
      b.type = 'button';
      b.dataset.action = ACTION_LFO_SHAPE_LOAD;
      b.dataset.shape = sh.id;
      b.title = 'Put this shape into the LFO (one undo step)';
      b.append(shapeIcon(sh), W.el('span', 'shape-name', sh.name));
      builtIn.append(b);
      return b;
    });
    const ownTitle = W.el('p', 'menu-title', 'My shapes');
    const ownGrid = W.el('div', 'shape-grid');
    const ownNote = W.el('p', 'menu-note', 'Shapes you save are kept in this browser, for every song.');
    const save = /** @type {HTMLButtonElement} */ (W.el('button', 'menu-item', 'Save this LFO’s shape to My shapes'));
    save.type = 'button';
    save.dataset.action = ACTION_LFO_SHAPE_SAVE;
    sheet.append(title, builtIn, W.el('div', 'menu-rule'), ownTitle, ownGrid, ownNote, save);
    pop.append(backdrop, sheet);
    let ownKey = '';
    return {
      el: pop,
      update(t, ui) {
        const su = ui.synthUi;
        const index = su ? su.lfoMenu : -1;
        pop.hidden = index < 0;
        if (index < 0) return;
        W.setText(title, 'LFO ' + (index + 1) + ' · shapes');
        for (const b of built) b.dataset.index = String(index);
        save.dataset.index = String(index);
        const own = (su && su.myShapes) || [];
        const key = own.map((/** @type {any} */ s) => s.id).join('|') + '#' + index;
        if (key !== ownKey) {
          ownKey = key;
          ownGrid.replaceChildren(...own.map((/** @type {any} */ sh) => {
            const cell = W.el('div', 'shape-own');
            const b = /** @type {HTMLButtonElement} */ (W.el('button', 'shape-item'));
            b.type = 'button';
            b.dataset.action = ACTION_LFO_SHAPE_LOAD;
            b.dataset.shape = sh.id;
            b.dataset.own = '1';
            b.dataset.index = String(index);
            b.append(shapeIcon(sh), W.el('span', 'shape-name', sh.name));
            const x = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn', '×'));
            x.type = 'button';
            x.dataset.action = ACTION_LFO_SHAPE_DROP;
            x.dataset.shape = sh.id;
            x.title = 'Remove this shape from My shapes';
            cell.append(b, x);
            return cell;
          }));
        }
        ownGrid.hidden = own.length === 0;
        W.setText(ownNote, own.length ? 'Kept in this browser, for every song.' : 'None yet. Shapes you save are kept in this browser, for every song.');
        // Under the button it was opened from; above when there is no room below.
        const anchor = root.querySelector('.lfo-page:not([hidden]) .lfo-shapes-btn');
        if (anchor) {
          const a = anchor.getBoundingClientRect();
          const box = sheet.getBoundingClientRect();
          const below = a.bottom + 2 + box.height <= window.innerHeight - 4;
          sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, a.left)) + 'px';
          sheet.style.top = (below ? a.bottom + 2 : Math.max(4, a.top - 2 - box.height)) + 'px';
        }
      },
    };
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
      liveUpdaters.push((t, ui, s, at, bpm) => {
        if (ui.lfoTab !== i) return;
        const beatsIdx = Math.round(t.params[id('beats')] || 0);
        const next = clock.step({
          shape: t.lfos[i] || { points: [] }, value: srcIndex >= 0 && s.length ? s[srcIndex] : null,
          polarity: Math.round(t.params[id('polarity')] || 0), rate: liveVals.get(id('rate')) || t.params[id('rate')] || 1,
          sync: syncOn(t), beats: ctx.lfoSyncBeats[beatsIdx] || 1, bpm, now: at,
        });
        if (next === phase) return;
        phase = next;
        draw(t, ui);
      });
      // The editor's scope is the track, set when the panel is shown (the input layer reads it from hit()).
      surfaces.push({ name: 'lfoShape', element: editor.canvas, hit: (x, y) => Object.assign(editor.hit(x, y), { scope }) });
      const shapes = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn lfo-shapes-btn', 'Shapes ▾'));
      shapes.type = 'button';
      shapes.dataset.action = ACTION_LFO_MENU;
      shapes.dataset.index = String(i);
      shapes.title = 'Load one of our shapes or one of your own into this LFO, or save this one';
      /** @type {Set<ParamDef>} */
      const used = new Set();
      // Rate means nothing while the LFO follows the tempo, and the length nothing while it does not.
      const speed = subGroup('Speed', g, ['sync', 'rate', 'beats'], used, { rate: { dim: syncOn }, beats: { dim: (t) => !syncOn(t) } });
      const start = subGroup('Start', g, ['mode', 'phase', 'delay', 'rise'], used);
      const out = subGroup('Output', g, ['polarity', 'smooth', 'shared'], used);
      const groupsBox = W.el('div', 'sub-groups');
      for (const part of [speed, start, out]) if (part) groupsBox.append(part);
      const tools = W.el('div', 'lfo-tools');
      tools.append(shapes);
      page.append(W.group('lfo-wrap', [editor.el, tools]), groupsBox, ...body(g, g.params.filter((d) => !used.has(d))));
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
   * The filters: the response picture on top, both filters side by side under it, the routing
   * between them in the head.
   * @param {Group[]} filterGroups
   * @param {Group|undefined} routing
   * @returns {HTMLElement}
   */
  function buildFilters(filterGroups, routing) {
    const tools = routing ? routing.params.map((def) => choice(def, { width: '5.6rem' })) : [];
    const panel = W.createPanel({ title: 'Filters', tools, className: 'sec sec-filters' });
    const curve = W.createFilterCurve();
    curve.el.title = 'What each filter does to every pitch, low on the left, high on the right. Above the middle line is louder, below is quieter. Gold is filter 1, blue is filter 2.';
    const extraNames = defs.synth.filterExtraNames || {};
    /** @param {Track} t */
    const drawCurve = (t) => {
      curve.update({
        curves: filterGroups.map((g, i) => {
          const v = (/** @type {string} */ k) => now(t, g.id + '.' + k);
          const type = Math.round(t.params[g.id + '.type'] || 0);
          const cutoff = v('cutoff'), res = v('res'), extra = byId[g.id + '.extra'] ? v('extra') : 0, mix = v('mix');
          return {
            gain: (hz) => filterGain(type, cutoff, res, extra, mix, hz, PICTURE_RATE, E),
            cutoff, on: (t.params[g.id + '.on'] || 0) >= 0.5, tone: i === 0 ? 'a' : 'b',
          };
        }),
      });
    };
    const cols = W.el('div', 'filter-cols');
    let wasLive = false;
    liveUpdaters.push((t) => {
      const isLive = filterGroups.some((g) => ['cutoff', 'res', 'extra', 'mix'].some((k) => liveVals.has(g.id + '.' + k)));
      if (isLive || wasLive) drawCurve(t);
      wasLive = isLive;
    });
    for (const g of filterGroups) {
      const onDef = g.params.find((d) => leaf(d) === 'on' && d.kind === 'toggle');
      const typeDef = g.params.find((d) => leaf(d) === 'type' && d.kind === 'choice');
      const col = W.el('div', 'filter-col filter-col-' + g.index);
      const head = W.el('div', 'sub-head');
      if (onDef) head.append(toggle(onDef, 'power', groupTitle(g.id) + ' on'));
      head.append(W.el('span', 'sub-title', groupTitle(g.id)));
      if (typeDef) head.append(choice(typeDef, { width: '6.4rem' }));
      if (onDef) bindGroup(g.id, (t) => col.classList.toggle('is-off', t.params[onDef.id] < 0.5));
      bindGroup(g.id, drawCurve);
      const typeOf = (/** @type {Track} */ t) => String(Math.round(t.params[g.id + '.type'] || 0));
      // The extra knob is named after what it does on the chosen type, and dimmed on types that ignore it.
      const extras = {
        [g.id + '.extra']: {
          dim: (/** @type {Track} */ t) => !extraNames[typeOf(t)],
          name: (/** @type {Track} */ t) => extraNames[typeOf(t)] || 'Shape',
        },
      };
      const grid = body(g, g.params.filter((d) => d !== onDef && d !== typeDef), extras);
      for (const part of grid) part.style.setProperty('--cols', '6');
      col.append(head, ...grid);
      cols.append(col);
    }
    if (routing) bindGroup(routing.id, drawCurve);
    panel.body.append(curve.el, cols);
    return panel.el;
  }

  /**
   * The random sources: one panel, each source in its own column with a chip to drag.
   * @param {Group[]} rndGroups
   * @returns {HTMLElement}
   */
  function buildRandoms(rndGroups) {
    const panel = W.createPanel({ title: 'Random', className: 'sec sec-rnd' });
    const cols = W.el('div', 'rnd-cols');
    for (const g of rndGroups) {
      const id = (/** @type {string} */ k) => g.id + '.' + k;
      const syncOn = (/** @type {Track} */ t) => (t.params[id('sync')] || 0) >= 0.5;
      const col = W.el('div', 'rnd-col');
      const head = W.el('div', 'sub-head');
      head.append(W.el('span', 'sub-title', 'Random ' + g.index), ...headChip(g.id));
      /** @type {Set<ParamDef>} */
      const used = new Set();
      const row = subGroup('', g, ['kind', 'each', 'sync', 'rate', 'beats'], used, { rate: { dim: syncOn }, beats: { dim: (t) => !syncOn(t) } });
      col.append(head);
      if (row) col.append(row);
      col.append(...body(g, g.params.filter((d) => !used.has(d))));
      cols.append(col);
    }
    panel.body.append(cols);
    return panel.el;
  }

  /**
   * The voice settings and the scope.
   * @param {Group} g
   * @returns {HTMLElement}
   */
  function buildVoice(g) {
    const { panel, rest } = section(g);
    const scopeView = W.createScope();
    scopeView.el.title = 'The wave this track is making right now.';
    /** @type {Set<ParamDef>} */
    const used = new Set();
    const noGlide = (/** @type {Track} */ t) => (t.params['voice.glide'] || 0) < 0.5;
    const parts = [
      subGroup('Notes', g, ['mode', 'voices', 'velocity'], used, { voices: { dim: (t) => Math.round(t.params['voice.mode'] || 0) !== 0 } }),
      subGroup('Glide', g, ['glide', 'glideCurve', 'glideMode'], used, { glideCurve: { dim: noGlide }, glideMode: { dim: noGlide } }),
      subGroup('Output', g, ['level', 'ampEnv', 'quality'], used),
    ].filter(Boolean);
    const groupsBox = W.el('div', 'sub-groups');
    groupsBox.append(.../** @type {HTMLElement[]} */ (parts));
    panel.body.append(W.group('scope-wrap', [scopeView.el], 'Scope'), groupsBox, ...body(g, rest.filter((d) => !used.has(d))));
    scopeDraw = (samples) => scopeView.update({ samples });
    return panel.el;
  }

  /** @type {(samples: any) => void} */
  let scopeDraw = () => {};

  /**
   * Any other group (sub, noise, macros, and groups added to the data file later).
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
  const rndGroups = groups.filter((g) => g.kind === 'rnd');
  let filtersDone = false;
  let lfosDone = false;
  let envsDone = false;
  let rndDone = false;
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
    } else if (g.kind === 'rnd') {
      if (!rndDone) grid.append(buildRandoms(rndGroups));
      rndDone = true;
    } else if (g.kind === 'voice') grid.append(buildVoice(g));
    else grid.append(buildPlain(g));
  }
  const modArea = createModArea({ defs });
  grid.append(modArea.el);
  const shapeMenu = buildShapeMenu();
  root.append(grid, shapeMenu.el);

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
   * Works out the live (modulated) value of every knob that has a route, the way the voice does
   * (curve, second source and way included).
   * @param {Track} t
   * @param {number[]} s   meter.sources
   * @returns {void}
   */
  function computeLive(t, s) {
    liveVals.clear();
    if (!s.length) return;
    const bi = bipolarSources(sources, t);
    /** @type {Map<string, number>} */
    const sums = new Map();
    for (const m of t.mods) sums.set(m.target, (sums.get(m.target) || 0) + routeTravel(m, s, sources, bi));
    for (const [param, add2] of sums) {
      const def = byId[param];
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
      shapeMenu.update(t, ui);
    },
    param(t, ui, id) {
      const def = byId[id];
      for (const fn of byParam.get(id) || []) fn(t, ui);
      if (def) for (const fn of byGroup.get(def.group) || []) fn(t, ui);
      // A switch, a choice or a whole-number knob (unison) may dim or rename its neighbours.
      if (def && (def.kind !== 'number' || def.step)) for (const p of defs.synth.params) if (p.group === def.group && p.id !== id) for (const fn of byParam.get(p.id) || []) fn(t, ui);
      // The volume tag on the envelopes follows the voice's choice.
      if (id === 'voice.ampEnv') for (const fn of all) fn(t, ui);
    },
    mods(t, ui) {
      for (const k of knobs) k.update(t, ui);
      modArea.update(t, ui);
    },
    lfos(t, ui) {
      for (const fn of lfoUpdaters) fn(t, ui);
      shapeMenu.update(t, ui);
    },
    tables(t, ui) { for (const fn of tableUpdaters) fn(t, ui); },
    live(t, ui, s, at, bpm, scopeSamples) {
      computeLive(t, s);
      const has = liveVals.size > 0;
      // Knobs with a route move their live dot; when sound stops, every dot goes away once.
      if (has || hadLive) for (const k of knobs) if (has ? t.mods.some((m) => m.target === k.def.id) : true) k.update(t, ui);
      hadLive = has;
      for (const fn of liveUpdaters) fn(t, ui, s, at, bpm);
      modArea.live(t, ui, s);
      scopeDraw(scopeSamples || null);
    },
  };
}
