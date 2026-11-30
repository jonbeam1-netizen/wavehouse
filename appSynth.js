// The synth panel's and the drum panel's own actions, turned into store edits and uiState changes
// (app.js hands every action here first; handle() says whether it was one of these):
//   the modulation list: a route's curve, second source, way and target, and how the list is sorted,
//   the LFO shape list: load one of our shapes or one of the player's own, save and remove own ones,
//   the preset bar: search, favourites, A / B compare, Random,
//   the envelope picture: which stage is under the pointer (the bend drag itself is a plain paramChange),
//   the drum pads: rename, copy onto another pad, swap with another pad.
// Everything that changes what is heard is a song edit (undo, friends in the room). What is only
// this player's (favourites, own LFO shapes, the list order, A / B) never goes into the song:
// favourites and own shapes are kept in the one settings save entry (save.js).

import { copyPlain } from './song/song.js';
import { toNorm, fromNorm, snapValue } from './input/paramMath.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./song/song.js').ParamDef} ParamDef */
/** @typedef {import('./song/store.js').Store} Store */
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
 */

/** @returns {SynthUi} */
export function createSynthUi() {
  return { modSort: 0, modTarget: '', lfoMenu: -1, query: '', favourites: [], myShapes: [], ab: {}, padPick: '', padRename: -1, envHover: null };
}

/**
 * Closes the panels' own lists and tools (Escape, a click beside them).
 * @param {SynthUi|undefined} su
 * @returns {boolean} true when something was open
 */
export function closeSynthUi(su) {
  if (!su) return false;
  const any = su.modTarget !== '' || su.lfoMenu >= 0 || su.padPick !== '' || su.padRename >= 0;
  su.modTarget = '';
  su.lfoMenu = -1;
  su.padPick = '';
  su.padRename = -1;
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
 */
export function createSynthActions(deps) {
  const { defs, store, ui, settings, redraw } = deps;
  if (!ui.synthUi) /** @type {any} */ (ui).synthUi = createSynthUi();
  /** @type {SynthUi} */
  const su = /** @type {any} */ (ui).synthUi;
  su.favourites = Array.isArray(settings.favourites) ? settings.favourites.slice() : [];
  su.myShapes = Array.isArray(settings.lfoShapes) ? copyPlain(settings.lfoShapes) : [];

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
      redraw('mods');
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

  // ---------------------------------------------------------------- presets

  /**
   * The selected synth's patch as a thing that can be loaded again.
   * @param {Track} t
   * @returns {any}
   */
  function snapshot(t) {
    const meta = ui.patch[t.id] || { id: '', name: 'Init', changed: false };
    return { params: copyPlain(t.params), mods: copyPlain(t.mods), lfos: copyPlain(t.lfos), meta: { id: meta.id, name: meta.name, changed: meta.changed } };
  }

  /** A / B: keep what sounds now as this side, bring the other side back. @returns {void} */
  function flipAB() {
    const t = synth();
    if (!t) return;
    const state = su.ab[t.id] || { side: 'a', other: null };
    const mine = snapshot(t);
    const other = state.other;
    if (other) {
      if (!store.request({ op: 'patchLoad', trackId: t.id, params: other.params, mods: other.mods, lfos: other.lfos })) return;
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
    if (!store.request({ op: 'patchLoad', trackId: t.id, params, mods: copyPlain(t.mods), lfos: copyPlain(t.lfos) })) return;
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
    if (edits.length) store.request({ op: 'batch', edits });
  }

  /**
   * @param {string} type
   * @param {any} action
   * @returns {boolean} true when the action was handled here
   */
  function handle(type, action) {
    switch (type) {
      case A.ACTION_PARAM_CHANGE:
        return !!action.target && paramChange(action);
      case A.ACTION_MOD_WAY: {
        const t = synth();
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
