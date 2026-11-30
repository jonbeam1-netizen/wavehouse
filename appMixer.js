// The part of app.js for the Mixer's strips and the effects racks (appMix.js hands every action
// here first; the Clips pane stays in appMix.js). What the actions mean:
//
//   Strips    a click picks a strip (its effects show in the rack) and its track; the picked
//             strip is always the picked track's, or the master's after a click on it. A double-click
//             on the name renames the track there; the strip's menu recolours and moves it;
//             dragging a strip by its name puts the track in a new place (the track list follows:
//             both show song.trackOrder).
//   Solo      a click on S solos that track alone (the other solos go off; one undo step). A click
//             on a lit S takes it out of solo. Ctrl + click adds a track to the solos or takes it
//             out, without touching the others. "Solo off" clears them all.
//   Keys      Shift+M mutes the picked track, Shift+S solos it alone, Alt+Shift+S adds it to the
//             solos, Shift+U clears every solo (data/keymap.json).
//   Effects   a click on an effect's name on a strip switches it on or off, a double-click shows
//             it in the rack. In the rack: duplicate, copy, paste, copy to another track (the
//             effect's menu), drag by the handle to reorder, or drop it on a mixer strip to move
//             it to that track (Ctrl held: copy it there).
//   Listening the pump's "Follow" and the compressor's "Listen to" are a link to another track
//             (fxSet key 'link'; '' = the beat for a pump, its own sound for a compressor).
//
// Everything that changes the song goes through store.request, so it undoes, replays and travels
// to friends like every other edit.
//
// Stage 2a (song format 5): the master's effects are now the slots of mixer track 0. Until the
// mixer window gets its slot column (stage 2b), the master strip's rack still shows them as one
// list, and the helpers below (addEdit, removeEdit, setEdit, moveEdit) turn its list actions into
// the mixer edits (mixFxPut, mixFxRemove, mixFxSet, mixFxParam). A master effect cannot follow a
// track any more (a slot follows a mixer track by number): its link choice does nothing yet.

import { createEffect, copyPlain, slotEffects, DEFAULTS } from './song/song.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Effect} Effect */
/** @typedef {import('./uiState.js').UiState} UiState */

/**
 * @typedef {Object} MixerDeps
 * @property {import('./song/song.js').Defs} defs
 * @property {import('./song/store.js').Store} store
 * @property {UiState} ui
 * @property {(kind: string, arg?: string) => void} redraw
 * @property {(trackId: string) => void} select
 */

/**
 * The chain id and effect id from a rack control's scope 'fx:<chain>:<fxId>'.
 * @param {string} scope
 * @returns {{chain: string, fxId: string}|null}
 */
export function fxScope(scope) {
  if (!scope.startsWith('fx:')) return null;
  const rest = scope.slice(3);
  const i = rest.lastIndexOf(':');
  return i > 0 ? { chain: rest.slice(0, i), fxId: rest.slice(i + 1) } : null;
}

/**
 * @param {MixerDeps} deps
 */
export function createMixerActions(deps) {
  const { defs, store, ui, redraw } = deps;

  /**
   * The effects of a chain.
   * @param {string} chain   a track id or 'master'
   * @returns {Effect[]|null}
   */
  function chainOf(chain) {
    if (chain === 'master') return slotEffects(store.song.mixer[0]);
    const t = store.song.tracks[chain];
    return t ? t.effects : null;
  }

  /**
   * Asks the store for an edit, when there is one.
   * @param {Object|null} edit
   * @returns {void}
   */
  function ask(edit) {
    if (edit) store.request(edit);
  }

  /**
   * The edit that puts an effect into a chain: fxAdd for a track; for the master, mixFxPut into
   * the first empty slot after the effect at list place index-1 (or the first empty one).
   * @param {string} chain
   * @param {Effect} fx
   * @param {number} [index]   its place in the list (left out = the end)
   * @returns {Object|null}
   */
  function addEdit(chain, fx, index) {
    if (chain !== 'master') return index === undefined ? { op: 'fxAdd', trackId: chain, fx } : { op: 'fxAdd', trackId: chain, fx, index };
    const slots = store.song.mixer[0].slots;
    let from = 0;
    if (index !== undefined && index > 0) {
      const before = chainOf('master')[index - 1];
      if (before) from = slots.indexOf(before) + 1;
    } else if (index === undefined) {
      // At the end: after the last full slot.
      for (let s = 0; s < slots.length; s++) if (slots[s]) from = s + 1;
    }
    let slot = -1;
    for (let s = from; s < slots.length && slot < 0; s++) if (!slots[s]) slot = s;
    for (let s = 0; s < slots.length && slot < 0; s++) if (!slots[s]) slot = s;
    if (slot < 0) return null;
    const effect = { id: fx.id, type: fx.type, on: fx.on !== false, mix: DEFAULTS.slotMix, params: copyPlain(fx.params), link: '' };
    return { op: 'mixFxPut', mixer: 0, slot, effect };
  }

  /**
   * The edit that takes an effect out of a chain.
   * @param {string} chain
   * @param {string} fxId
   * @returns {Object|null}
   */
  function removeEdit(chain, fxId) {
    if (chain !== 'master') return { op: 'fxRemove', trackId: chain, fxId };
    const slot = store.song.mixer[0].slots.findIndex((f) => !!f && f.id === fxId);
    return slot < 0 ? null : { op: 'mixFxRemove', mixer: 0, slot, fxId };
  }

  /**
   * The edit that sets one thing of an effect ('on', 'link' or a param id).
   * @param {string} chain
   * @param {string} fxId
   * @param {string} key
   * @param {any} value
   * @returns {Object|null}
   */
  function setEdit(chain, fxId, key, value) {
    if (chain !== 'master') return { op: 'fxSet', trackId: chain, fxId, key, value };
    if (key === 'on') return { op: 'mixFxSet', fxId, key: 'on', value };
    if (key === 'link') return null;
    return { op: 'mixFxParam', fxId, param: key, value };
  }

  /**
   * The edit that moves an effect to another place in its chain. For the master: the effects
   * keep the slots that are full, in the new order (one batch, one undo step).
   * @param {string} chain
   * @param {string} fxId
   * @param {number} index
   * @returns {Object|null}
   */
  function moveEdit(chain, fxId, index) {
    if (chain !== 'master') return { op: 'fxMove', trackId: chain, fxId, index };
    const slots = store.song.mixer[0].slots;
    const list = chainOf('master');
    const from = list.findIndex((f) => f.id === fxId);
    if (from < 0 || index < 0 || index >= list.length || from === index) return null;
    const order = list.slice();
    const [fx] = order.splice(from, 1);
    order.splice(index, 0, fx);
    const places = [];
    for (let s = 0; s < slots.length; s++) if (slots[s]) places.push(s);
    /** @type {Object[]} */
    const edits = places.map((s) => ({ op: 'mixFxRemove', mixer: 0, slot: s, fxId: /** @type {any} */ (slots[s]).id }));
    order.forEach((f, i) => edits.push({ op: 'mixFxPut', mixer: 0, slot: places[i], effect: copyPlain(f) }));
    return { op: 'batch', edits };
  }

  /**
   * The tracks an effect on this chain may listen to, in the order its choice lists them after
   * its first entry ("the beat" for a pump, "this track" for a compressor).
   * @param {string} chain
   * @returns {string[]}
   */
  function followable(chain) {
    return store.song.trackOrder.filter((id) => id !== chain);
  }

  /**
   * A knob, choice or switch of an effect: the fxSet edit for it (or null when nothing changes).
   * @param {string} scope
   * @param {string} param
   * @param {number} value
   * @returns {Object|null}
   */
  function fxEdit(scope, param, value) {
    const s = fxScope(scope);
    if (!s) return null;
    const fx = (chainOf(s.chain) || []).find((f) => f.id === s.fxId);
    if (!fx) return null;
    let v;
    if (param === 'on') v = value >= 0.5;
    else if (param === 'link') { const i = Math.round(value); v = i <= 0 ? '' : followable(s.chain)[i - 1] || ''; }
    else v = value;
    const now = param === 'on' ? fx.on : param === 'link' ? (fx.link || '') : fx.params[param];
    if (now === v) return null;
    return setEdit(s.chain, s.fxId, param, v);
  }

  /**
   * A copy of an effect for a chain, under a new id. A link the new home cannot have (to itself,
   * or to a track that is gone) is left out.
   * @param {{type: string, on: boolean, params: Object<string, number>, link?: string}} fx
   * @param {string} chain   where it is going
   * @returns {Effect}
   */
  function copyFor(fx, chain) {
    const link = chain !== 'master' && typeof fx.link === 'string' && fx.link !== '' && fx.link !== chain && store.song.tracks[fx.link] ? fx.link : '';
    return { id: store.newId(), type: fx.type, on: fx.on !== false, params: copyPlain(fx.params), link };
  }

  /**
   * True when a chain can take one more effect.
   * @param {string} chain
   * @returns {boolean}
   */
  function hasRoom(chain) {
    if (chain === 'master') return store.song.mixer[0].slots.some((f) => !f);
    const list = chainOf(chain);
    return !!list && list.length < defs.limits.maxEffects;
  }

  /**
   * One of the effect shortcuts (see the top of this file).
   * @param {any} a   the fxTool action
   * @returns {void}
   */
  function fxTool(a) {
    const list = chainOf(a.chain) || [];
    const at = list.findIndex((f) => f.id === a.id);
    const fx = at >= 0 ? list[at] : null;
    if (a.tool === 'duplicate') {
      if (fx && hasRoom(a.chain)) ask(addEdit(a.chain, copyFor(fx, a.chain), at + 1));
      ui.fxMenu = null;
    } else if (a.tool === 'copy') {
      if (fx) ui.fxClip = { type: fx.type, name: defs.effects.types[fx.type] ? defs.effects.types[fx.type].name : fx.type, on: fx.on, params: copyPlain(fx.params), link: fx.link || '' };
      ui.fxMenu = null;
    } else if (a.tool === 'paste') {
      if (ui.fxClip && defs.effects.types[ui.fxClip.type] && hasRoom(a.chain)) {
        // After the effect whose menu asked, or at the end (the rack's own Paste).
        ask(addEdit(a.chain, copyFor(ui.fxClip, a.chain), at >= 0 ? at + 1 : undefined));
      }
      ui.fxMenu = null;
    } else if (a.tool === 'copyTo') {
      if (fx && a.to !== a.chain && hasRoom(a.to)) ask(addEdit(a.to, copyFor(fx, a.to)));
      ui.fxMenu = null;
    }
    redraw('fx');
  }

  /**
   * An effect dropped on a mixer strip: it moves to the end of that track's chain (one undo
   * step), or with Ctrl held a copy goes there and the effect stays.
   * @param {string} from   the chain it came from
   * @param {string} fxId
   * @param {string} to     the strip's chain
   * @param {boolean} copy
   * @returns {void}
   */
  function fxToStrip(from, fxId, to, copy) {
    const fx = (chainOf(from) || []).find((f) => f.id === fxId);
    if (!fx || to === from || !hasRoom(to)) return;
    const add = addEdit(to, copyFor(fx, to));
    const remove = removeEdit(from, fxId);
    if (!add) return;
    if (copy) store.request(add);
    else if (remove) store.request({ op: 'batch', edits: [add, remove] });
  }

  // ---------------------------------------------------------------- mute and solo

  /**
   * A press on a solo button (or its key): alone, or added to the others.
   * @param {string} trackId
   * @param {boolean} add   Ctrl was held: leave the other solos as they are
   * @returns {void}
   */
  function soloPress(trackId, add) {
    const song = store.song;
    const t = song.tracks[trackId];
    if (!t) return;
    if (add || t.solo) {
      store.request({ op: 'trackSet', trackId, key: 'solo', value: !t.solo });
      return;
    }
    /** @type {Object[]} */
    const edits = [];
    for (const id of song.trackOrder) if (id !== trackId && song.tracks[id].solo) edits.push({ op: 'trackSet', trackId: id, key: 'solo', value: false });
    edits.push({ op: 'trackSet', trackId, key: 'solo', value: true });
    store.request(edits.length === 1 ? edits[0] : { op: 'batch', edits });
  }

  /** Takes every track out of solo, as one undo step. @returns {void} */
  function soloClear() {
    const song = store.song;
    const edits = song.trackOrder.filter((id) => song.tracks[id].solo).map((id) => ({ op: 'trackSet', trackId: id, key: 'solo', value: false }));
    if (edits.length) store.request(edits.length === 1 ? edits[0] : { op: 'batch', edits });
  }

  /**
   * Handles the actions of this part. Returns false for the ones it does not know.
   * @param {string} type
   * @param {any} a
   * @returns {boolean}
   */
  function handle(type, a) {
    switch (type) {
      case A.ACTION_PARAM_CHANGE: {
        // Only a click on a solo button is ours: every other control goes on to app.js.
        const target = a.target || {};
        if (a.via !== 'click' || target.param !== 'solo' || !String(target.scope).startsWith('track:')) return false;
        ui.activeKey = '';
        soloPress(String(target.scope).slice(6), !!(a.mods && a.mods.ctrl));
        return true;
      }
      case A.ACTION_SOLO_CLEAR: soloClear(); return true;
      case A.ACTION_MUTE_PICKED: {
        const t = store.song.tracks[ui.selectedTrack];
        if (t) store.request({ op: 'trackSet', trackId: t.id, key: 'mute', value: !t.mute });
        return true;
      }
      case A.ACTION_SOLO_PICKED: soloPress(ui.selectedTrack, false); return true;
      case A.ACTION_SOLO_ADD_PICKED: soloPress(ui.selectedTrack, true); return true;

      case A.ACTION_TRACK_SELECT:
        // A track picked anywhere else takes the mixer off the master strip (not ours to finish:
        // app.js goes on to pick the track).
        if (ui.mixerSel === 'master') { ui.mixerSel = ''; redraw('mixer'); }
        return false;
      case A.ACTION_STRIP_SELECT:
        ui.mixerSel = a.id;
        if (a.id !== 'master' && store.song.tracks[a.id] && ui.selectedTrack !== a.id) deps.select(a.id);
        redraw('mixer');
        return true;
      case A.ACTION_STRIP_MENU:
        if (!store.song.tracks[a.id]) return true;
        ui.stripMenu = ui.stripMenu === a.id ? '' : a.id;
        ui.stripRenaming = '';
        redraw('mixer');
        return true;
      case A.ACTION_STRIP_RENAME_START:
        if (!store.song.tracks[a.id]) return true;
        ui.stripMenu = '';
        ui.stripRenaming = a.id;
        redraw('mixer');
        return true;
      case A.ACTION_STRIP_RENAME: {
        const name = String(a.value || '').trim();
        const t = store.song.tracks[a.id];
        // The field reports when it loses focus, also after Escape closed it: only the one open counts.
        const open = ui.stripRenaming === a.id;
        if (open) ui.stripRenaming = '';
        if (open && t && name && name !== t.name) store.request({ op: 'trackSet', trackId: t.id, key: 'name', value: name });
        redraw('mixer');
        return true;
      }
      case A.ACTION_STRIP_MOVE: {
        const order = store.song.trackOrder;
        const from = order.indexOf(a.id);
        const to = from + (Number(a.dir) < 0 ? -1 : 1);
        if (from >= 0 && to >= 0 && to < order.length) store.request({ op: 'trackMove', trackId: a.id, index: to });
        redraw('mixer');
        return true;
      }

      case A.ACTION_FX_ADD_OPEN: ui.fxAddOpen = ui.fxAddOpen === a.chain ? '' : a.chain; redraw('fx'); return true;
      case A.ACTION_FX_ADD: {
        ui.fxAddOpen = '';
        if (!hasRoom(a.chain)) { redraw('fx'); return true; }
        const fx = createEffect(defs, a.kind, store.newId());
        if (fx) ask(addEdit(a.chain, fx));
        redraw('fx');
        return true;
      }
      case A.ACTION_FX_REMOVE:
        ui.fxMenu = null;
        ask(removeEdit(a.chain, a.id));
        redraw('fx');
        return true;
      case A.ACTION_FX_TOGGLE: {
        const fx = (chainOf(a.chain) || []).find((f) => f.id === a.id);
        if (fx) ask(setEdit(a.chain, a.id, 'on', !fx.on));
        return true;
      }
      case A.ACTION_FX_SHOW: {
        if (!(chainOf(a.chain) || []).some((f) => f.id === a.id)) return true;
        ui.mixerSel = a.chain;
        if (a.chain !== 'master' && ui.selectedTrack !== a.chain) deps.select(a.chain);
        ui.fxFocus = { chain: a.chain, id: a.id, at: performance.now() };
        redraw('fx');
        return true;
      }
      case A.ACTION_FX_MENU: {
        const m = ui.fxMenu;
        ui.fxMenu = m && m.chain === a.chain && m.id === a.id ? null : { chain: a.chain, id: a.id, page: 'main' };
        redraw('fx');
        return true;
      }
      case A.ACTION_FX_MENU_PAGE:
        if (ui.fxMenu) ui.fxMenu = Object.assign({}, ui.fxMenu, { page: a.page === 'copyTo' ? 'copyTo' : 'main' });
        redraw('fx');
        return true;
      case A.ACTION_FX_TOOL: fxTool(a); return true;

      case A.ACTION_ITEM_DRAG: ui.itemDrag = a.phase === 'end' ? null : a; redraw('fx'); return true;
      case A.ACTION_ITEM_DROP: {
        const group = String(a.group);
        if (group === 'strips') {
          // A strip dropped on another strip's place: the track moves there.
          const from = store.song.trackOrder.indexOf(a.id);
          if (from >= 0 && a.index >= 0 && from !== a.index) store.request({ op: 'trackMove', trackId: a.id, index: a.index });
          return true;
        }
        if (!group.startsWith('fx:')) return true;
        const chain = group.slice(3);
        if (a.index < 0 && a.zone) { fxToStrip(chain, a.id, String(a.zone), !!a.copy); return true; }
        const list = chainOf(chain) || [];
        const from = list.findIndex((f) => f.id === a.id);
        if (from >= 0 && a.index >= 0 && from !== a.index) ask(moveEdit(chain, a.id, a.index));
        return true;
      }
      default: return false;
    }
  }

  return { handle, fxEdit };
}
