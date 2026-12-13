// The synth panel's and the drum panel's own actions, turned into store edits and uiState changes
// (app.js hands every action here first; handle() says whether it was one of these):
//   the modulation list: a route's curve, second source, way and target, and how the list is sorted,
//   the LFO shape list: load one of our shapes or one of the player's own, save and remove own ones,
//   the preset bar: search, favourites, A / B compare, Random,
//   the envelope picture: which stage is under the pointer (the bend drag itself is a plain paramChange),
//   the drum pads: rename, copy onto another pad, swap with another pad,
//   the synth window: its pages, the tabs of the modulation band, the folded parts of a block,
//     full size, the hint line (what is under the pointer),
//   the hand habits on every control: the right-click menu (modulate with, the routes on this
//     control, reset, type a value, copy and paste a value), a route switched off and on,
//   the block menu of an oscillator or a filter: copy, paste, swap with another, init, each one
//     undo step (a batch of ordinary param and route edits, so it works online),
//   this player's preferences on the Setup page (what a double-click does).
// Everything that changes what is heard is a song edit (undo, friends in the room). What is only
// this player's (favourites, own LFO shapes, the list order, A / B) never goes into the song:
// favourites and own shapes are kept in the one settings save entry (save.js).

import { copyPlain, defaultCurve } from './song/song.js';
import { toNorm, fromNorm, snapValue } from './input/paramMath.js';
import { parseTyped } from './input/paramText.js';
import { SHAPE_TOOLS, flipShape, invertShape, mirrorShape, flatShape } from './input/shapeTools.js';
import { paramInfo } from './view/synth/paramInfo.js';
import { lengthParts, lengthIndex } from './view/synth/lfoLength.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./song/song.js').ParamDef} ParamDef */
/** @typedef {import('./song/store.js').Store} Store */
/** @typedef {import('./song/song.js').Edit} Edit */
/** @typedef {import('./uiState.js').UiState} UiState */

/** The most favourites and own LFO shapes kept. */
const MAX_FAVOURITES = 200;
const MAX_OWN_SHAPES = 24;

/**
 * What this player's synth and drum panels remember (uiState.synthUi). Never sent, never in the song.
 * @typedef {Object} SynthUi
 * @property {number} modSort            how the modulation list is ordered: 0 as made, 1 by source, 2 by target
 * @property {string} modTarget          the route whose target list is open ('' = none)
 * @property {number} lfoMenu            the LFO whose shape list is open (-1 = none)
 * @property {string} query              the search text of the sound lists
 * @property {string[]} favourites       sound ids (a copy of the saved setting)
 * @property {{id: string, name: string, points: any[]}[]} myShapes   own LFO shapes (a copy of the saved setting)
 * @property {Object<string, {side: 'a'|'b', other: any}>} ab   per track: which side sounds, and the other side's patch
 * @property {''|'copy'|'swap'} padPick  a pad tool waiting for the second pad
 * @property {number} padRename          the pad being renamed (-1 = none)
 * @property {{env: string, stage: string}|null} envHover   the envelope stage under the pointer
 * @property {'sound'|'mix'|'fx'|'routes'|'setup'} page   the page of the synth window that shows
 * @property {number} oscTab             which oscillator shows while they are folded into tabs (0 based)
 * @property {number} filterTab          which filter shows while they are folded into tabs
 * @property {string} bandZone           the zone of the folded modulation band open over the page ('' = none)
 * @property {Object<string, boolean>} folds   blocks of the Sound page whose folded controls show, by group id
 * @property {CtlMenu|null} ctlMenu      the open control menu
 * @property {{block: string, page: 'main'|'swap'}|null} blockMenu   the open menu of an oscillator or filter
 * @property {BlockClip|null} blockClip  the copied oscillator or filter
 * @property {boolean} blockRoutes       block copy, swap and init take the modulation routes along
 * @property {{value: number, kind: string, unit: string, name: string}|null} valueClip   the copied value
 * @property {{target: {scope: string, param: string}|null, source: string, hint: string, action: string, id: string, group: string, around: string, label: string, win: string}|null} hover   what the pointer is over (input/pointer.js hoverControl; the hint bar reads it)
 * @property {'reset'|'type'} doubleClick   what a double-click on a knob does (a copy of the saved setting)
 * @property {string} shapeTool          batch 5a: the shape editor's tool ('point', 'step', 'rampUp', 'rampDown')
 * @property {boolean} shapeSnap         batch 5a: the Point tool's points land on the grid
 * @property {Object<string, number>} shapeGrid   batch 5a: grid cells across, by page ('l0' an LFO, 'c0' a drawn curve)
 * @property {Object<string, number>} shapeGridY  item 134: grid cells up, by page
 * @property {Object<string, {span: number, lock: boolean, key: string}>} envZoom   item 134: an envelope picture's
 *           zoom by envelope id: the span shown (ms), kept while `lock` or while the times are still `key`
 * @property {string} bandMenu           item 134: the open menu of an envelope or an LFO ('env:0', 'lfo:2'; '' = none)
 * @property {string} macroRename        item 134: the macro whose name is being typed ('macro3'; '' = none)
 * @property {number} noteTab            item 134: Velocity (0) or Note (1) in the band's right zone
 * @property {{group: string, id: string, over: string}|null} copyDrag   item 134 (B8): an LFO tab
 *                                       being Alt-dragged onto another (null = none)
 * @property {boolean} canUndo
 * @property {boolean} canRedo
 */

/**
 * The control menu: which control, where it was opened, and which page shows.
 * @typedef {Object} CtlMenu
 * @property {string} scope
 * @property {string} param
 * @property {number} x          screen px
 * @property {number} y
 * @property {'main'|'sources'|'type'} page
 * @property {any} def           what the control's own attributes said (used when the Defs do not know it)
 * @property {any} value         and the value it showed
 * @property {boolean} only      opened by a double-click just to type: Enter or Escape closes it
 * @property {boolean} error     the typed text could not be read
 * @property {boolean} desk      opened on a control outside the instrument windows (the mixer, the
 *                               sequencer): the workspace draws it, the instrument windows do not
 */

/**
 * A copied oscillator or filter: its params by the part of the id after the dot, and its routes.
 * @typedef {Object} BlockClip
 * @property {string} kind       'osc' or 'filter'
 * @property {string} name       the block it came from ('osc1')
 * @property {Object<string, number>} params
 * @property {{source: string, leaf: string, amount: number, curve: number, via: string, way: string, on: boolean}[]} mods
 */

/** @returns {SynthUi} */
export function createSynthUi() {
  return {
    modSort: 0, modTarget: '', lfoMenu: -1, query: '', favourites: [], myShapes: [], ab: {}, padPick: '', padRename: -1, envHover: null,
    page: 'sound', oscTab: 0, filterTab: 0, bandZone: '', folds: {}, ctlMenu: null, blockMenu: null, blockClip: null,
    blockRoutes: true, valueClip: null, hover: null, doubleClick: 'reset', shapeTool: 'point', shapeSnap: false, shapeGrid: {},
    shapeGridY: {}, envZoom: {}, bandMenu: '', macroRename: '', noteTab: 0, copyDrag: null,
    canUndo: false, canRedo: false,
  };
}

/**
 * Closes the panels' own lists and tools (Escape, a click beside them).
 * @param {SynthUi|undefined} su
 * @returns {boolean} true when something was open
 */
export function closeSynthUi(su) {
  if (!su) return false;
  const any = su.modTarget !== '' || su.lfoMenu >= 0 || su.padPick !== '' || su.padRename >= 0 || !!su.ctlMenu || !!su.blockMenu || !!su.bandMenu || !!su.macroRename;
  su.bandMenu = '';
  su.macroRename = '';
  su.modTarget = '';
  su.lfoMenu = -1;
  su.padPick = '';
  su.padRename = -1;
  su.ctlMenu = null;
  su.blockMenu = null;
  return any;
}

/**
 * Does a pattern like "osc*.level" or "*.table" fit a param id?
 * @param {string} pattern
 * @param {string} id
 * @returns {boolean}
 */
export function matches(pattern, id) {
  if (pattern === id || pattern === '*') return true;
  if (!pattern.includes('*')) return false;
  const parts = pattern.split('*');
  let at = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (i === 0) { if (!id.startsWith(part)) return false; at = part.length; continue; }
    if (i === parts.length - 1) return part === '' || (id.endsWith(part) && id.length - part.length >= at);
    const found = id.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return true;
}

/**
 * Random values for a synth patch inside the safe ranges of data/randomize.json. For every param
 * the first rule whose "match" fits decides: "skip" leaves it alone, "set" gives it a value,
 * "min" and "max" a range (even along the knob's travel), "choices" the choices allowed, "any"
 * every choice, "on" how often a switch is on. "chance" (0..1) is how often the rule acts at all.
 * A param no rule names stays as it is.
 * @param {ParamDef[]} params
 * @param {Object<string, number>} current
 * @param {any} data      the parsed file ({ rules: [...] })
 * @param {() => number} random   0..1
 * @returns {Object<string, number>} every param, changed or not
 */
export function randomPatch(params, current, data, random) {
  const rules = data && Array.isArray(data.rules) ? data.rules : [];
  /** @type {Object<string, number>} */
  const out = {};
  for (const def of params) {
    const now = typeof current[def.id] === 'number' ? current[def.id] : def.default;
    out[def.id] = now;
    const rule = rules.find((/** @type {any} */ r) => r && typeof r.match === 'string' && matches(r.match, def.id));
    if (!rule || rule.skip) continue;
    if (typeof rule.chance === 'number' && random() >= rule.chance) continue;
    if (typeof rule.set === 'number') { out[def.id] = rule.set; continue; }
    if (def.kind === 'toggle') out[def.id] = random() < (typeof rule.on === 'number' ? rule.on : 0.5) ? 1 : 0;
    else if (def.kind === 'choice') {
      const list = Array.isArray(rule.choices) ? rule.choices.filter((/** @type {any} */ c) => Number.isInteger(c) && c >= def.min && c <= def.max) : null;
      if (list && list.length) out[def.id] = list[Math.floor(random() * list.length)];
      else if (rule.any) out[def.id] = Math.min(def.max, def.min + Math.floor(random() * (def.max - def.min + 1)));
    } else {
      const lo = typeof rule.min === 'number' ? Math.max(def.min, rule.min) : def.min;
      const hi = typeof rule.max === 'number' ? Math.min(def.max, rule.max) : def.max;
      const a = toNorm(lo, def);
      const b = toNorm(hi, def);
      out[def.id] = snapValue(fromNorm(a + (b - a) * random(), def), def);
    }
  }
  return out;
}

/**
 * @param {Object} deps
 * @param {Defs} deps.defs
 * @param {Store} deps.store
 * @param {UiState} deps.ui
 * @param {any} deps.settings
 * @param {(s: any) => void} deps.saveSettings
 * @param {(kind: string, arg?: string) => void} deps.redraw
 * @param {() => Track|null} deps.selected
 * @param {() => void} [deps.ensureTables]
 * @param {(type: string, action: any) => void} [deps.act]   app.js's own handler, for asking for a
 *        plain param change or a new route the way a drag would
 */
export function createSynthActions(deps) {
  const { defs, store, ui, settings, redraw } = deps;
  if (!ui.synthUi) /** @type {any} */ (ui).synthUi = createSynthUi();
  /** @type {SynthUi} */
  const su = /** @type {any} */ (ui).synthUi;
  su.favourites = Array.isArray(settings.favourites) ? settings.favourites.slice() : [];
  su.myShapes = Array.isArray(settings.lfoShapes) ? copyPlain(settings.lfoShapes) : [];
  su.doubleClick = settings.doubleClick === 'type' ? 'type' : 'reset';
  su.blockRoutes = settings.blockRoutes !== false;
  // The window's own undo and redo buttons show whether there is anything to undo.
  su.canUndo = store.canUndo();
  su.canRedo = store.canRedo();
  store.subscribe(() => {
    const u = store.canUndo();
    const r = store.canRedo();
    if (u === su.canUndo && r === su.canRedo) return;
    su.canUndo = u;
    su.canRedo = r;
    redraw('header');
  });

  /** @returns {Track|null} the selected track if it is a synth */
  function synth() {
    const t = deps.selected();
    return t && t.kind === 'synth' ? t : null;
  }

  /** Saves this player's favourites and own shapes. @returns {void} */
  function keep() {
    settings.favourites = su.favourites.slice();
    settings.lfoShapes = copyPlain(su.myShapes);
    deps.saveSettings(settings);
  }

  /**
   * One field of a route.
   * @param {string} trackId
   * @param {string} modId
   * @param {string} key
   * @param {any} value
   * @param {string} [gesture]
   * @returns {void}
   */
  function modSet(trackId, modId, key, value, gesture) {
    const t = store.song.tracks[trackId];
    const m = t ? t.mods.find((x) => x.id === modId) : null;
    if (!m) return;
    ui.selectedMod = modId;
    if (/** @type {any} */ (m)[key] === value) { redraw('mods'); return; }
    store.request({ op: 'modSet', trackId, modId, key, value }, { gesture });
  }

  /**
   * A control of the panels' own scopes asked for a value.
   * @param {any} a  the paramChange action
   * @returns {boolean} true when the scope was one of these
   */
  function paramChange(a) {
    const scope = String(a.target.scope);
    const param = a.target.param;
    if (scope === 'synthui') {
      if (param === 'modSort') su.modSort = Math.max(0, Math.min(2, Math.round(a.value)));
      // Batch 5a: the shape editor's grid on one page ('shapeGrid.l0'), picked from the data's sizes.
      if (String(param).startsWith('shapeGrid.')) {
        const grids = defs.synth.shapeDraw.grids;
        const n = grids[Math.max(0, Math.min(grids.length - 1, Math.round(a.value)))];
        if (a.via === 'list') ui.openChoice = '';
        su.shapeGrid[String(param).slice(10)] = n;
        redraw('lfos');
        return true;
      }
      // Item 134: the grid up of one page ('shapeGridY.l0').
      if (String(param).startsWith('shapeGridY.')) {
        const grids = defs.synth.shapeDraw.gridsY || [1, 2, 3, 4, 6, 8, 12, 16];
        const n = grids[Math.max(0, Math.min(grids.length - 1, Math.round(a.value)))];
        if (a.via === 'list') ui.openChoice = '';
        su.shapeGridY[String(param).slice(11)] = n;
        redraw('lfos');
        return true;
      }
      redraw('mods');
      return true;
    }
    // Item 134 (B2): an LFO's tempo length as the band shows it ('len:<trackId>', param 'lfo1.len',
    // 'lfo1.tri' or 'lfo1.dot'): one paramSet of lfoN.beats (view/synth/lfoLength.js).
    if (scope.startsWith('len:')) {
      const trackId = scope.slice(4);
      const t = store.song.tracks[trackId];
      const m = /^(lfo\d+)\.(len|tri|dot)$/.exec(String(param));
      ui.activeKey = a.phase === 'end' ? '' : scope + '|' + param;
      if (!t || !m) return true;
      const beatsId = m[1] + '.beats';
      const def = defs.synth.byId[beatsId];
      if (!def || !def.choices) return true;
      const names = def.choices;
      const now = lengthParts(names, t.params[beatsId] || 0);
      let next = t.params[beatsId];
      if (m[2] === 'len') next = lengthIndex(names, Math.round(a.value), now.kind);
      else next = lengthIndex(names, now.base, a.value >= 0.5 ? /** @type {'tri'|'dot'} */ (m[2]) : '');
      if (next !== t.params[beatsId]) store.request({ op: 'paramSet', trackId, param: beatsId, value: next }, { gesture: a.gesture });
      else redraw('inst');
      return true;
    }
    if (scope.startsWith('modcurve:')) {
      ui.activeKey = a.phase === 'end' ? '' : scope + '|' + param;
      modSet(scope.slice(9), param, 'curve', Math.max(-1, Math.min(1, a.value)), a.gesture);
      if (a.phase === 'end') redraw('mods');
      return true;
    }
    if (scope.startsWith('modvia:')) {
      if (a.via === 'list') ui.openChoice = '';
      const i = Math.round(a.value) - 1;
      const src = i >= 0 ? defs.synth.sources[i] : null;
      modSet(scope.slice(7), param, 'via', src ? src.id : '', a.gesture);
      redraw('mods');
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- LFO shapes

  /**
   * @param {any} action
   * @returns {void}
   */
  function shapeLoad(action) {
    const t = synth();
    const index = Number(action.index);
    if (!t || !(index >= 0 && index < t.lfos.length)) return;
    const list = action.own ? su.myShapes : (defs.synth.lfoShapes || []);
    const shape = list.find((s) => s.id === action.shape);
    if (!shape) return;
    store.request({ op: 'lfoSet', trackId: t.id, index, shape: { points: copyPlain(shape.points) } });
    su.lfoMenu = -1;
    redraw('lfos');
  }

  /**
   * @param {any} action
   * @returns {void}
   */
  function shapeSave(action) {
    const t = synth();
    const index = Number(action.index);
    if (!t || !t.lfos[index]) return;
    let n = su.myShapes.length + 1;
    while (su.myShapes.some((s) => s.name === 'My shape ' + n)) n++;
    su.myShapes.push({ id: 'own-' + Date.now().toString(36) + '-' + n, name: 'My shape ' + n, points: copyPlain(t.lfos[index].points) });
    if (su.myShapes.length > MAX_OWN_SHAPES) su.myShapes.splice(0, su.myShapes.length - MAX_OWN_SHAPES);
    keep();
    redraw('lfos');
  }

  /**
   * Batch 5a: a helper on a whole LFO shape or drawn curve, one undo step: Clear (a level line at the
   * LFO's rest: the middle when it swings both ways, the bottom when it only goes up), Flip (back to
   * front), Invert (upside down), Mirror (the shape, then itself back to front).
   * @param {any} action
   * @returns {void}
   */
  function shapeDo(action) {
    const t = synth();
    if (!t) return;
    const curve = action.curve === '1' || action.curve === true;
    const list = curve ? t.curves : t.lfos;
    const index = Number(action.index);
    if (!Array.isArray(list) || !(index >= 0 && index < list.length) || !list[index]) return;
    const shape = list[index];
    let next = null;
    if (action.do === 'flip') next = flipShape(shape);
    else if (action.do === 'invert') next = invertShape(shape);
    else if (action.do === 'mirror') next = mirrorShape(shape);
    else if (action.do === 'clear' && !curve) next = flatShape(Math.round(t.params['lfo' + (index + 1) + '.polarity'] || 0) === 1 ? 0 : 0.5);
    if (!next) return;
    store.request({ op: curve ? 'curveSet' : 'lfoSet', trackId: t.id, index, shape: next });
  }

  // ---------------------------------------------------------------- presets

  /**
   * The selected synth's patch as a thing that can be loaded again.
   * @param {Track} t
   * @returns {any}
   */
  function snapshot(t) {
    const meta = ui.patch[t.id] || { id: '', name: 'Init', changed: false };
    return { params: copyPlain(t.params), mods: copyPlain(t.mods), lfos: copyPlain(t.lfos), curves: copyPlain(t.curves || []), macroNames: copyPlain(t.macroNames || {}), meta: { id: meta.id, name: meta.name, changed: meta.changed } };
  }

  /**
   * Item 78: the edits that turn this synth's patch into another one, naming only what differs (each
   * knob, each LFO shape, each drawn curve, each modulation), so a friend's turn of another knob at the same moment is
   * never undone by it. One batch: one change on the network, one undo step.
   * @param {Track} t
   * @param {Object<string, any>} params
   * @param {any[]} mods
   * @param {any[]} lfos
   * @param {any[]} [curves]  the drawn curves (song format 13); left out = as they are
   * @returns {Edit[]}
   */
  function patchEdits(t, params, mods, lfos, curves) {
    const same = (/** @type {any} */ a, /** @type {any} */ b) => JSON.stringify(a) === JSON.stringify(b);
    /** @type {Edit[]} */
    const edits = [];
    for (const key of Object.keys(params)) {
      if (!same(t.params[key], params[key])) edits.push({ op: 'paramSet', trackId: t.id, param: key, value: params[key] });
    }
    for (let i = 0; i < lfos.length && i < t.lfos.length; i++) {
      if (!same(t.lfos[i], lfos[i])) edits.push({ op: 'lfoSet', trackId: t.id, index: i, shape: copyPlain(lfos[i]) });
    }
    const own = t.curves || [];
    for (let i = 0; curves && i < curves.length && i < own.length; i++) {
      if (!same(own[i], curves[i])) edits.push({ op: 'curveSet', trackId: t.id, index: i, shape: copyPlain(curves[i]) });
    }
    const want = new Set(mods.map((m) => m.id));
    for (const m of t.mods) if (!want.has(m.id)) edits.push({ op: 'modRemove', trackId: t.id, modId: m.id });
    mods.forEach((m, i) => {
      const now = t.mods.find((x) => x.id === m.id);
      if (!now) { edits.push({ op: 'modAdd', trackId: t.id, mod: copyPlain(m), index: i }); return; }
      for (const key of ['source', 'target', 'amount', 'curve', 'via', 'way', 'on']) {
        if (m[key] !== undefined && !same(/** @type {any} */ (now)[key], m[key])) edits.push({ op: 'modSet', trackId: t.id, modId: m.id, key, value: m[key] });
      }
    });
    return edits;
  }

  /**
   * Ask for the edits of patchEdits as one change (nothing when the patch is the same already).
   * @param {Edit[]} edits
   * @returns {boolean} false when it was refused
   */
  function requestPatch(edits) {
    if (edits.length === 0) return true;
    return store.request(edits.length === 1 ? edits[0] : { op: 'batch', edits });
  }

  /**
   * Item 134 (B8): one LFO's shape and settings onto another (or one random source's settings onto
   * another), as one change: one undo step, one message to friends. Its routes stay where they are.
   * @param {Track} t
   * @param {string} from   a source id ('lfo1', 'rnd2')
   * @param {string} to
   * @returns {void}
   */
  function copySource(t, from, to) {
    const kind = from.replace(/\d+$/, '');
    if (!from || !to || from === to || to.replace(/\d+$/, '') !== kind || (kind !== 'lfo' && kind !== 'rnd')) return;
    /** @type {Edit[]} */
    const edits = [];
    for (const d of defs.synth.params) {
      if (!d.id.startsWith(from + '.')) continue;
      const other = to + d.id.slice(from.length);
      if (t.params[other] === undefined || t.params[other] === t.params[d.id]) continue;
      edits.push({ op: 'paramSet', trackId: t.id, param: other, value: t.params[d.id] });
    }
    if (kind === 'lfo') {
      const a = Number(from.slice(3)) - 1;
      const b = Number(to.slice(3)) - 1;
      if (t.lfos[a] && t.lfos[b] && JSON.stringify(t.lfos[a]) !== JSON.stringify(t.lfos[b])) edits.push({ op: 'lfoSet', trackId: t.id, index: b, shape: copyPlain(t.lfos[a]) });
    }
    requestPatch(edits);
  }

  /** A / B: keep what sounds now as this side, bring the other side back. @returns {void} */
  function flipAB() {
    const t = synth();
    if (!t) return;
    const state = su.ab[t.id] || { side: 'a', other: null };
    const mine = snapshot(t);
    const other = state.other;
    if (other) {
      const edits = patchEdits(t, other.params, other.mods, other.lfos, other.curves);
      // Item 134: the macros' names go back with their side.
      const names = other.macroNames || {};
      const nowNames = t.macroNames || {};
      for (const id of new Set([...Object.keys(names), ...Object.keys(nowNames)])) {
        if ((names[id] || '') !== (nowNames[id] || '')) edits.push({ op: 'macroName', trackId: t.id, macro: id, name: names[id] || '' });
      }
      // The name goes back too (format 12: in the song, for everyone).
      const name = { id: other.meta.id || '', name: other.meta.name || '' };
      if (!t.preset || t.preset.id !== name.id || t.preset.name !== name.name) edits.push({ op: 'trackSet', trackId: t.id, key: 'preset', value: name });
      if (!requestPatch(edits)) return;
      ui.patch[t.id] = other.meta;
    }
    su.ab[t.id] = { side: state.side === 'a' ? 'b' : 'a', other: mine };
    ui.selectedMod = '';
    if (deps.ensureTables) deps.ensureTables();
    redraw('inst');
  }

  /** Random: the knobs to random places inside the safe ranges. @returns {void} */
  function randomize() {
    const t = synth();
    if (!t) return;
    const params = randomPatch(defs.synth.params, t.params, defs.synth.randomize, Math.random);
    const edits = patchEdits(t, params, t.mods, t.lfos);
    if (edits.length) edits.push({ op: 'trackSet', trackId: t.id, key: 'preset', value: { id: '', name: 'Random' } });
    if (!requestPatch(edits)) return;
    ui.patch[t.id] = { id: '', name: 'Random', changed: false };
    if (deps.ensureTables) deps.ensureTables();
    redraw('inst');
  }

  // ---------------------------------------------------------------- drum pads

  /**
   * Copies pad `from` onto pad `to`, or swaps the two: every pad param (the drum type with
   * them, so the sound really moves) and the pads' own names, as one undo step.
   * @param {Track} t
   * @param {number} from
   * @param {number} to
   * @param {boolean} swap
   * @returns {void}
   */
  function padMove(t, from, to, swap) {
    const pads = defs.drums.pads;
    if (!pads[from] || !pads[to] || from === to) return;
    const a = pads[from].id;
    const b = pads[to].id;
    /** @type {any[]} */
    const edits = [];
    for (const def of defs.drums.params) {
      if (def.group !== a) continue;
      const leafId = def.id.slice(a.length + 1);
      const other = b + '.' + leafId;
      if (!defs.drums.byId[other]) continue;
      const va = t.params[def.id];
      const vb = t.params[other];
      if (va !== vb) {
        edits.push({ op: 'paramSet', trackId: t.id, param: other, value: va });
        if (swap) edits.push({ op: 'paramSet', trackId: t.id, param: def.id, value: vb });
      }
    }
    const names = t.padNames || {};
    const na = names[a] || '';
    const nb = names[b] || '';
    if (na !== nb) {
      edits.push({ op: 'padName', trackId: t.id, pad: b, name: na });
      if (swap) edits.push({ op: 'padName', trackId: t.id, pad: a, name: nb });
    }
    // A pad that plays a bank sound takes its sound along (song format 6).
    const sounds = t.padSounds || {};
    const sa = sounds[a] || null;
    const sb = sounds[b] || null;
    if (JSON.stringify(sa) !== JSON.stringify(sb)) {
      edits.push({ op: 'padSound', trackId: t.id, pad: b, sound: sa });
      if (swap) edits.push({ op: 'padSound', trackId: t.id, pad: a, sound: sb });
    }
    if (edits.length) store.request({ op: 'batch', edits });
  }

  // ---------------------------------------------------------------- the control menu

  /**
   * Asks for a plain value change, the way a click on the control would (one undo step).
   * @param {string} scope
   * @param {string} param
   * @param {number} value
   * @param {string} via
   * @returns {void}
   */
  function setParam(scope, param, value, via) {
    if (deps.act) deps.act(A.ACTION_PARAM_CHANGE, { type: A.ACTION_PARAM_CHANGE, target: { scope, param }, value, phase: 'end', gesture: 'ctl-' + store.newId(), via });
  }

  /**
   * The def and value of the control the menu is open on (the Defs' own where they know the
   * control, else what the control's attributes said).
   * @returns {{def: any, value: number, canMod: boolean, trackId: string}|null}
   */
  function menuControl() {
    const m = su.ctlMenu;
    if (!m) return null;
    const info = paramInfo(store.song, defs, m.scope, m.param);
    if (info) return { def: info.def, value: info.value, canMod: info.canMod, trackId: info.track ? info.track.id : '' };
    return m.def ? { def: m.def, value: Number(m.value) || 0, canMod: false, trackId: '' } : null;
  }

  /**
   * Opens the control menu from a right click (page 'main') or a double-click (page 'type').
   * @param {any} action
   * @param {boolean} typing
   * @returns {void}
   */
  function openCtlMenu(action, typing) {
    if (!action.target) return;
    closeSynthUi(su);
    ui.openChoice = '';
    su.ctlMenu = {
      scope: String(action.target.scope), param: String(action.target.param), x: Number(action.x) || 0, y: Number(action.y) || 0,
      page: typing ? 'type' : 'main', def: action.def || null, value: action.value, only: typing, error: false,
      // Item 58: a control outside the instrument windows (mixer, sequencer): the workspace draws its menu.
      desk: action.desk === true,
    };
    redraw('header');
  }

  /**
   * Switches a route off or on again (batch 5a, item 28 I): one song edit, so it is undone, sent to
   * friends and saved. A route that is off keeps its depth and every other setting.
   * @param {Track} t
   * @param {string} modId
   * @returns {void}
   */
  function modOnOff(t, modId) {
    const m = t.mods.find((x) => x.id === modId);
    if (!m) return;
    modSet(t.id, modId, 'on', m.on === false);
  }

  /**
   * A line of the control menu.
   * @param {any} action
   * @returns {void}
   */
  function ctlDo(action) {
    const m = su.ctlMenu;
    const c = menuControl();
    if (!m || !c) { su.ctlMenu = null; redraw('header'); return; }
    const t = c.trackId ? store.song.tracks[c.trackId] : null;
    switch (action.do) {
      case 'reset':
        su.ctlMenu = null;
        setParam(m.scope, m.param, c.def.default !== undefined ? c.def.default : c.def.min || 0, 'reset');
        break;
      case 'type': m.page = 'type'; m.error = false; break;
      case 'sources': m.page = 'sources'; break;
      case 'back': m.page = 'main'; break;
      case 'copy':
        su.valueClip = { value: c.value, kind: c.def.kind || 'number', unit: c.def.unit || '', name: String(action.name || '') };
        su.ctlMenu = null;
        break;
      case 'paste': {
        const clip = su.valueClip;
        su.ctlMenu = null;
        // A copied number goes onto a number, a choice onto a choice; it is kept inside the range.
        if (clip && clip.kind === (c.def.kind || 'number')) {
          const v = snapValue(Math.min(c.def.max, Math.max(c.def.min, clip.value)), c.def);
          setParam(m.scope, m.param, v, 'type');
        }
        break;
      }
      case 'mod':
        su.ctlMenu = null;
        if (c.canMod && deps.act) deps.act(A.ACTION_MOD_ASSIGN, { type: A.ACTION_MOD_ASSIGN, source: String(action.source), target: { scope: m.scope, param: m.param } });
        break;
      case 'modOff': if (t) modOnOff(t, String(action.id)); break;
      // Item 58: a new automation clip for this control (appAuto.js makes it).
      case 'automate':
        su.ctlMenu = null;
        if (deps.act) deps.act(A.ACTION_AUTO_MAKE, { type: A.ACTION_AUTO_MAKE, scope: m.scope, param: m.param });
        break;
      case 'modRemove':
        if (t) store.request({ op: 'modRemove', trackId: t.id, modId: String(action.id) });
        if (ui.selectedMod === action.id) ui.selectedMod = '';
        break;
      default: break;
    }
    redraw('header');
    redraw('mods');
  }

  /**
   * The text typed for the control the menu is open on.
   * @param {any} action
   * @returns {void}
   */
  function ctlTyped(action) {
    const m = su.ctlMenu;
    const c = menuControl();
    if (!m || m.page !== 'type' || !c) return;
    const text = String(action.value || '');
    // Left as it was (Escape puts the old text back): nothing to do.
    if (text.trim() === String(action.was || '').trim()) { su.ctlMenu = null; redraw('header'); return; }
    const v = parseTyped(text, c.def);
    if (v === null) { m.error = true; redraw('header'); return; }
    su.ctlMenu = null;
    setParam(m.scope, m.param, v, 'type');
    redraw('header');
  }

  // ---------------------------------------------------------------- oscillator and filter blocks

  /**
   * The params of one block ('osc2', 'filter1') and the part of each id after the dot.
   * @param {string} block
   * @returns {{def: ParamDef, leaf: string}[]}
   */
  function blockParams(block) {
    return defs.synth.params.filter((d) => d.group === block).map((def) => ({ def, leaf: def.id.slice(block.length + 1) }));
  }

  /**
   * @param {string} block
   * @returns {string} 'osc' or 'filter'
   */
  function blockKind(block) {
    return block.replace(/[0-9]+$/, '');
  }

  /**
   * One undo step for a block tool; the patch counts as changed.
   * @param {Track} t
   * @param {any[]} edits
   * @returns {void}
   */
  function blockEdit(t, edits) {
    if (!edits.length) return;
    if (!store.request({ op: 'batch', edits })) return;
    const p = ui.patch[t.id] || { id: '', name: 'Init', changed: false };
    p.changed = true;
    ui.patch[t.id] = p;
    ui.selectedMod = '';
    if (deps.ensureTables) deps.ensureTables();
  }

  /**
   * Edits that take every route aimed at a block away.
   * @param {Track} t
   * @param {string} block
   * @returns {any[]}
   */
  function dropRoutes(t, block) {
    return t.mods.filter((m) => m.target.startsWith(block + '.')).map((m) => ({ op: 'modRemove', trackId: t.id, modId: m.id }));
  }

  /**
   * @param {Track} t
   * @param {string} block
   * @returns {void}
   */
  function blockCopy(t, block) {
    /** @type {Object<string, number>} */
    const params = {};
    for (const { def, leaf } of blockParams(block)) params[leaf] = t.params[def.id];
    const mods = t.mods.filter((m) => m.target.startsWith(block + '.')).map((m) => ({
      source: m.source, leaf: m.target.slice(block.length + 1), amount: m.amount,
      curve: /** @type {any} */ (m).curve || 0, via: /** @type {any} */ (m).via || '', way: /** @type {any} */ (m).way || '', on: m.on !== false,
    }));
    su.blockClip = { kind: blockKind(block), name: block, params, mods };
  }

  /**
   * @param {Track} t
   * @param {string} block
   * @returns {void}
   */
  function blockPaste(t, block) {
    const clip = su.blockClip;
    if (!clip || clip.kind !== blockKind(block)) return;
    /** @type {any[]} */
    const edits = [];
    for (const { def, leaf } of blockParams(block)) {
      const v = clip.params[leaf];
      if (typeof v === 'number' && v !== t.params[def.id]) edits.push({ op: 'paramSet', trackId: t.id, param: def.id, value: v });
    }
    if (su.blockRoutes) {
      const gone = dropRoutes(t, block);
      edits.push(...gone);
      let room = defs.synth.maxMods - (t.mods.length - gone.length);
      for (const m of clip.mods) {
        if (room <= 0 || !defs.synth.byId[block + '.' + m.leaf]) continue;
        room--;
        edits.push({ op: 'modAdd', trackId: t.id, mod: { id: store.newId(), source: m.source, target: block + '.' + m.leaf, amount: m.amount, curve: m.curve, via: m.via, way: m.way, on: m.on !== false } });
      }
    }
    blockEdit(t, edits);
  }

  /**
   * @param {Track} t
   * @param {string} a
   * @param {string} b
   * @returns {void}
   */
  function blockSwap(t, a, b) {
    if (a === b || blockKind(a) !== blockKind(b)) return;
    /** @type {any[]} */
    const edits = [];
    for (const { def, leaf } of blockParams(a)) {
      const other = b + '.' + leaf;
      if (!defs.synth.byId[other]) continue;
      const va = t.params[def.id];
      const vb = t.params[other];
      if (va === vb) continue;
      edits.push({ op: 'paramSet', trackId: t.id, param: other, value: va }, { op: 'paramSet', trackId: t.id, param: def.id, value: vb });
    }
    if (su.blockRoutes) {
      for (const m of t.mods) {
        const from = m.target.startsWith(a + '.') ? a : m.target.startsWith(b + '.') ? b : '';
        if (!from) continue;
        const target = (from === a ? b : a) + m.target.slice(from.length);
        if (defs.synth.byId[target]) edits.push({ op: 'modSet', trackId: t.id, modId: m.id, key: 'target', value: target });
      }
    }
    blockEdit(t, edits);
  }

  /**
   * Back to the starting values (its on / off switch stays as it is).
   * @param {Track} t
   * @param {string} block
   * @returns {void}
   */
  function blockInit(t, block) {
    /** @type {any[]} */
    const edits = [];
    for (const { def, leaf } of blockParams(block)) {
      if (leaf === 'on' || def.default === undefined || t.params[def.id] === def.default) continue;
      edits.push({ op: 'paramSet', trackId: t.id, param: def.id, value: def.default });
    }
    if (su.blockRoutes) edits.push(...dropRoutes(t, block));
    blockEdit(t, edits);
  }

  /**
   * A line of the block menu.
   * @param {any} action
   * @returns {void}
   */
  function blockDo(action) {
    const m = su.blockMenu;
    const t = synth();
    if (!m || !t) { su.blockMenu = null; redraw('header'); return; }
    switch (action.do) {
      case 'copy': blockCopy(t, m.block); su.blockMenu = null; break;
      case 'paste': su.blockMenu = null; blockPaste(t, m.block); break;
      case 'swapPage': m.page = 'swap'; break;
      case 'back': m.page = 'main'; break;
      case 'swap': su.blockMenu = null; blockSwap(t, m.block, String(action.with)); break;
      case 'init': su.blockMenu = null; blockInit(t, m.block); break;
      case 'routes':
        su.blockRoutes = !su.blockRoutes;
        settings.blockRoutes = su.blockRoutes;
        deps.saveSettings(settings);
        break;
      default: break;
    }
    redraw('header');
  }

  /**
   * @param {string} type
   * @param {any} action
   * @returns {boolean} true when the action was handled here
   */
  function handle(type, action) {
    switch (type) {
      case A.ACTION_CONTROL_HOVER: {
        const any = !!action.target || !!action.source || !!action.hint || !!action.action || !!action.around;
        su.hover = any ? {
          target: action.target || null, source: String(action.source || ''), hint: String(action.hint || ''),
          action: String(action.action || ''), id: String(action.id || ''), group: String(action.group || ''),
          around: String(action.around || ''), label: String(action.label || ''), win: String(action.win || ''),
        } : null;
        // The hint bar in the top bar (item 59) says what it is.
        redraw('hint');
        return true;
      }
      case A.ACTION_CONTROL_MENU: openCtlMenu(action, false); return true;
      case A.ACTION_CONTROL_TYPE: openCtlMenu(action, true); return true;
      case A.ACTION_CONTROL_DO: ctlDo(action); return true;
      case A.ACTION_CONTROL_TYPED: ctlTyped(action); return true;
      case A.ACTION_BLOCK_MENU: {
        const block = String(action.block || '');
        const same = !!su.blockMenu && su.blockMenu.block === block;
        closeSynthUi(su);
        su.blockMenu = same || !block ? null : { block, page: 'main' };
        redraw('header');
        return true;
      }
      case A.ACTION_BLOCK_DO: blockDo(action); return true;
      case A.ACTION_MOD_ONOFF: {
        const t = synth();
        if (t) modOnOff(t, String(action.id));
        redraw('mods');
        return true;
      }
      case A.ACTION_SYNTH_FOLD: {
        const block = String(action.block || '');
        if (block) su.folds[block] = !su.folds[block];
        redraw('inst');
        return true;
      }
      case A.ACTION_BAND_TAB: {
        const zone = String(action.zone || '');
        const id = Number(action.id) || 0;
        const before = zone === 'env' ? ui.envTab : zone === 'lfo' ? ui.lfoTab : zone === 'note' ? su.noteTab : 0;
        if (zone === 'env') ui.envTab = id;
        if (zone === 'lfo') ui.lfoTab = id;
        // Item 134: Velocity or Note in the zone at the right of the band (this player's own).
        if (zone === 'note') su.noteTab = id;
        // Folded to its tab strip: the click opens that zone over the page; the same tab closes it.
        if (action.fold === '1') su.bandZone = su.bandZone === zone && before === id ? '' : zone;
        if (zone === 'close') su.bandZone = '';
        redraw('inst');
        return true;
      }
      case A.ACTION_TAB_SELECT:
        if (action.group === 'synthPage') {
          su.page = /** @type {any} */ (['sound', 'mix', 'fx', 'routes', 'setup'].includes(action.id) ? action.id : 'sound');
          su.bandZone = '';
        } else if (action.group === 'oscTab') su.oscTab = Number(action.id) || 0;
        else if (action.group === 'filterTab') su.filterTab = Number(action.id) || 0;
        else return false;
        redraw('inst');
        return true;
      case A.ACTION_SETUP_SET:
        if (action.key === 'doubleClick') {
          su.doubleClick = action.value === 'type' ? 'type' : 'reset';
          settings.doubleClick = su.doubleClick;
        } else if (action.key === 'blockRoutes') {
          su.blockRoutes = action.value === '1';
          settings.blockRoutes = su.blockRoutes;
        } else return true;
        deps.saveSettings(settings);
        redraw('inst');
        return true;
      case A.ACTION_CANCEL:
        // Escape with nothing else open closes the zone of the folded band that lies over the page.
        // Not the Escape of a text or number field (item 142): that one only leaves the field.
        if (su.bandZone && !action.field && !su.ctlMenu && !su.blockMenu && !su.bandMenu && !su.macroRename && su.modTarget === '' && su.lfoMenu < 0 && ui.openChoice === '' && !ui.presetOpen && ui.fxAddOpen === '' && !ui.fxMenu) su.bandZone = '';
        return false;
      case A.ACTION_PARAM_CHANGE:
        return !!action.target && paramChange(action);
      case A.ACTION_MOD_WAY: {
        // A ring names its track ('mod:<trackId>', item 134); the Matrix page's button the picked synth.
        const scoped = typeof action.scope === 'string' && action.scope.startsWith('mod:') ? store.song.tracks[action.scope.slice(4)] : null;
        const t = scoped && scoped.kind === 'synth' ? scoped : synth();
        const m = t ? t.mods.find((x) => x.id === action.id) : null;
        if (!t || !m) return true;
        // What it does now (its own setting, or what the source gives), and the other one.
        const src = defs.synth.sources.findIndex((s) => s.id === m.source);
        const sid = src >= 0 ? defs.synth.sources[src].id : '';
        const natural = (/^lfo\d+$/.test(sid) && (t.params[sid + '.polarity'] || 0) === 0) || sid === 'note' || /^rand\d*$/.test(sid) || /^rnd\d+$/.test(sid) ? 'two' : 'one';
        const nowWay = m.way === 'one' || m.way === 'two' ? m.way : natural;
        const next = nowWay === 'two' ? 'one' : 'two';
        // Back at what the source gives anyway: no setting of its own is needed.
        modSet(t.id, m.id, 'way', next === natural ? '' : next);
        redraw('header');
        return true;
      }
      case A.ACTION_MOD_TARGET_OPEN:
        su.modTarget = su.modTarget === action.id ? '' : String(action.id || '');
        ui.selectedMod = String(action.id || '');
        ui.focus = 'mod';
        redraw('mods');
        return true;
      case A.ACTION_MOD_TARGET: {
        const t = synth();
        su.modTarget = '';
        if (t) modSet(t.id, String(action.id), 'target', String(action.param));
        redraw('mods');
        return true;
      }
      case A.ACTION_LFO_MENU: {
        const i = Number(action.index);
        su.lfoMenu = su.lfoMenu === i ? -1 : i;
        redraw('lfos');
        return true;
      }
      case A.ACTION_LFO_SHAPE_LOAD: shapeLoad(action); return true;
      case A.ACTION_LFO_SHAPE_STEP: {
        // Item 134: the next or previous of our shapes, from the one the LFO has (or the first).
        const t = synth();
        const index = Number(action.index);
        const list = defs.synth.lfoShapes || [];
        if (!t || !t.lfos[index] || !list.length) return true;
        const pts = t.lfos[index].points;
        const at = list.findIndex((sh) => sh.points.length === pts.length && sh.points.every((p, k) => Math.abs(p.x - pts[k].x) < 1e-4 && Math.abs(p.y - pts[k].y) < 1e-4 && Math.abs((p.curve || 0) - (pts[k].curve || 0)) < 1e-4));
        const step = Number(action.step) < 0 ? -1 : 1;
        const next = at < 0 ? (step > 0 ? 0 : list.length - 1) : (at + step + list.length) % list.length;
        shapeLoad({ index, shape: list[next].id });
        return true;
      }
      case A.ACTION_ENV_ZOOM: {
        // Item 134: an envelope picture's zoom (this player's own, never in the song).
        const env = String(action.env || '');
        if (!/^env\d+$/.test(env)) return true;
        const z = su.envZoom[env] || { span: 0, lock: false, key: '' };
        const shown = Math.max(1, Number(action.span) || 1000);
        if (action.do === 'in') z.span = Math.max(5, shown / 2);
        else if (action.do === 'out') z.span = Math.min(120000, shown * 2);
        else if (action.do === 'lock') { z.lock = !z.lock; z.span = z.lock ? shown : 0; }
        z.key = String(action.key || '');
        su.envZoom[env] = z;
        redraw('lfos');
        return true;
      }
      case A.ACTION_BAND_MENU: {
        const key = String(action.menu || '');
        const same = su.bandMenu === key;
        closeSynthUi(su);
        su.bandMenu = same ? '' : key;
        redraw('lfos');
        return true;
      }
      case A.ACTION_CURVE_RESET: {
        // Batch 5b: a drawn curve back to its starting shape (one undo step).
        const t = synth();
        const index = Number(action.index);
        if (t && Array.isArray(t.curves) && index >= 0 && index < t.curves.length) {
          store.request({ op: 'curveSet', trackId: t.id, index, shape: defaultCurve(defs, index) });
        }
        return true;
      }
      case A.ACTION_SHAPE_TOOL:
        if (SHAPE_TOOLS.includes(String(action.tool))) su.shapeTool = String(action.tool);
        redraw('lfos');
        return true;
      case A.ACTION_SHAPE_SNAP:
        su.shapeSnap = !su.shapeSnap;
        redraw('lfos');
        return true;
      case A.ACTION_SHAPE_DO: shapeDo(action); return true;
      case A.ACTION_LFO_SHAPE_SAVE: shapeSave(action); return true;
      case A.ACTION_LFO_SHAPE_DROP:
        su.myShapes = su.myShapes.filter((s) => s.id !== action.shape);
        keep();
        redraw('lfos');
        return true;
      case A.ACTION_SURFACE_HOVER:
        if (action.surface !== 'envShape') return false;
        su.envHover = action.target ? { env: action.target.env, stage: action.target.stage } : null;
        redraw('lfos');
        return true;
      case A.ACTION_PRESET_SEARCH:
        su.query = String(action.value || '').slice(0, 40);
        redraw('header');
        redraw('browser');
        redraw('inst');
        return true;
      case A.ACTION_PRESET_FAV: {
        const id = String(action.id || '');
        if (!id) return true;
        const at = su.favourites.indexOf(id);
        if (at >= 0) su.favourites.splice(at, 1);
        else if (su.favourites.length < MAX_FAVOURITES) su.favourites.push(id);
        keep();
        redraw('header');
        redraw('browser');
        redraw('inst');
        return true;
      }
      case A.ACTION_PATCH_AB: flipAB(); return true;
      case A.ACTION_PATCH_RANDOM: randomize(); return true;
      case A.ACTION_PAD_TOOL: {
        const t = deps.selected();
        if (!t || t.kind !== 'drums') return true;
        if (action.tool === 'rename') { su.padPick = ''; su.padRename = Number(action.pad) || 0; } else if (action.tool === 'copy' || action.tool === 'swap') {
          su.padRename = -1;
          su.padPick = su.padPick === action.tool ? '' : action.tool;
        }
        redraw('inst');
        return true;
      }
      // Item 134 (B8): Alt + drag one LFO tab onto another (or one random source onto another).
      case A.ACTION_COPY_DRAG:
        su.copyDrag = action.phase === 'end' ? null : { group: String(action.group || ''), id: String(action.id || ''), over: String(action.over || '') };
        redraw('inst');
        return true;
      case A.ACTION_COPY_DROP: {
        const t = deps.selected();
        su.copyDrag = null;
        if (t && t.kind === 'synth') copySource(t, String(action.from || ''), String(action.to || ''));
        redraw('inst');
        return true;
      }
      // Item 134 (B7): a macro's name, typed in place (a double-click on it opens the box).
      case A.ACTION_MACRO_RENAME_START: {
        const t = deps.selected();
        const id = String(action.macro || '');
        if (!t || t.kind !== 'synth' || !/^macro\d+$/.test(id)) return true;
        closeSynthUi(su);
        su.macroRename = id;
        redraw('inst');
        return true;
      }
      case A.ACTION_MACRO_RENAME: {
        const t = deps.selected();
        const id = String(action.macro || '');
        const was = su.macroRename;
        su.macroRename = '';
        if (t && t.kind === 'synth' && id && was === id) {
          const name = String(action.value || '').trim().slice(0, 24);
          const old = (t.macroNames && t.macroNames[id]) || '';
          if (name !== old) store.request({ op: 'macroName', trackId: t.id, macro: id, name });
        }
        redraw('inst');
        return true;
      }
      case A.ACTION_PAD_RENAME: {
        const t = deps.selected();
        const pad = defs.drums.pads[Number(action.pad)];
        const was = su.padRename;
        su.padRename = -1;
        if (t && t.kind === 'drums' && pad && was >= 0) {
          const name = String(action.value || '').trim().slice(0, 24);
          const old = (t.padNames && t.padNames[pad.id]) || '';
          if (name !== old) store.request({ op: 'padName', trackId: t.id, pad: pad.id, name });
        }
        redraw('inst');
        redraw('seq');
        return true;
      }
      case A.ACTION_PAD_PLAY: {
        // A pad tool is waiting for its second pad (only pads of the drum panel: they name no track).
        if (!su.padPick || action.track) return false;
        const t = deps.selected();
        const tool = su.padPick;
        su.padPick = '';
        if (t && t.kind === 'drums') padMove(t, ui.pad[t.id] || 0, Number(action.pad), tool === 'swap');
        redraw('inst');
        redraw('seq');
        return true;
      }
      default:
        return false;
    }
  }

  return { handle };
}
