// The part of app.js for the Mixer window, the instruments' effects racks and the link between an
// instrument and its mixer track (appMix.js hands every action here first). What the actions mean:
//
//   Strips    The mixer shows the master and the 16 numbered mixer tracks, always (song.mixer). A
//             click picks a strip: its 10 slots show beside the strips (uiState.mixerSel, a mixer
//             number). Picking an instrument anywhere picks its mixer track too (app.js select).
//             A right click on a strip opens its menu: its name (to type) and its colour. A
//             double-click on a strip's name opens the same menu with the name ready to type.
//   Faders    A strip's fader and pan have the scope 'mix:<n>' (app.js turns them into mixSet).
//   Light     A strip's light is its mute and solo. A click mutes or unmutes the mixer track. A
//             right click (or Ctrl + click) solos it alone among the mixer tracks (the others go
//             off), the same on a soloed one takes it out; Shift with it adds it to
//             the solos or takes out one. The master's light only mutes (it has no solo).
//   Slots     A click on an empty slot opens the list of effect types to put there; a click on a
//             full slot picks it (uiState.mixerSlot) and opens its effect in its own window (item 116:
//             an effect window, windows.js wm.fx; its controls have the same scope as before). A slot's menu: replace (the list
//             again; the new effect takes the old one's place), remove, move up, move down. A slot
//             dragged onto another slot of its strip moves there (into a gap) or swaps (with a full
//             one); dropped on another strip it moves into that mixer track's first empty slot
//             (Ctrl held: a copy goes there). Every slot edit names the effect by its id (fxId), so
//             it lands on the right effect even when a friend moved it in the meantime.
//             A slot's controls have the scope 'slot:<fxId>': 'on', 'slotMix' (the slot's "how
//             much", its mix field; the effect's own Mix knob stays the param 'mix'), 'link' (a pump
//             or a compressor following another mixer track: the choice lists the numbered mixer
//             tracks except its own) and the effect's own params (mixFxSet, mixFxParam).
//   Routes    The number box on an instrument's line in the sequencer and in the instrument
//             window's bar is a control with the scope 'track:<id>' and the param 'mixer' (a
//             trackSet, in app.js). Its menu: "next free mixer track", "show in mixer", and every
//             mixer track by number and name. Alt + click on the box shows its strip in the mixer.
//   Mixer routes (step 53b; song/routes.js). With a mixer track picked, the foot of every other
//             strip says whether the picked track goes into it: an arrow (it does not yet), or a
//             knob (it does: how much). A click on the arrow adds that route (mixRouteSet: it goes
//             there as well as where it goes now, at 100 %). Its right click menu: "Route to this
//             track" and "Route to this track only" (mixRouteOnly); on a knob: "Route to this
//             track only" and "Remove this route" (mixRouteRemove; the last one may go: the track
//             then goes nowhere). A route that would close a loop is never offered (routeRefusal):
//             its arrow is dimmed and does nothing. The knob is a control with the scope
//             'route:<from>:<to>' (routeEdit turns it into a mixRouteSet; one undo step per drag).
//   Solo off  takes every instrument and every mixer track out of solo (solo is each player's own since item 78: never in the song, never sent, never undone).
//   Keys      Shift+M mutes the picked instrument, Shift+S solos it alone, Alt+Shift+S adds it to
//             the solos, Shift+U is "Solo off" (data/keymap.json).
//   Effects   (an instrument's own, 'fx:<trackId>:<fxId>'; the synth's Effects page and the drum
//             rack) duplicate, copy, paste, copy to another instrument (the effect's menu), drag by
//             the handle to reorder. A pump's "Follow" and a compressor's "Listen to" are a link to
//             another instrument (fxSet key 'link'; '' = the beat for a pump, its own sound for a
//             compressor).
//
// Everything that changes the song goes through store.request, so it undoes, replays and travels
// to friends like every other edit.

import { createEffect, createSlotEffect, copyPlain } from './song/song.js';
import { routeOf, canRoute, mixerRoutes } from './song/routes.js';
import * as A from './input/actions.js';
import { findSlot, slotFollowable, nextFreeMixer } from './view/mixRoute.js';

export { findSlot, slotFollowable, nextFreeMixer };

/** @typedef {import('./song/song.js').Effect} Effect */
/** @typedef {import('./uiState.js').UiState} UiState */

/**
 * @typedef {Object} MixerDeps
 * @property {import('./song/song.js').Defs} defs
 * @property {import('./song/store.js').Store} store
 * @property {UiState} ui
 * @property {(kind: string, arg?: string) => void} redraw
 * @property {(trackId: string) => void} select
 * @property {(id: string) => void} [showWindow]   shows a window and brings it to the front
 * @property {(fxId: string) => void} [openEffect]  item 116: opens a mixer slot's effect in its own window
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
   * The effects of an instrument.
   * @param {string} chain   a track id
   * @returns {Effect[]|null}
   */
  function chainOf(chain) {
    const t = store.song.tracks[chain];
    return t ? t.effects : null;
  }

  /**
   * Asks the store for an edit, when there is one.
   * @param {Object|null} edit
   * @returns {boolean} the edit was made
   */
  function ask(edit) {
    return edit ? store.request(edit) : false;
  }

  /**
   * The instruments an effect on this chain may listen to, in the order its choice lists them
   * after its first entry ("the beat" for a pump, "this track" for a compressor).
   * @param {string} chain
   * @returns {string[]}
   */
  function followable(chain) {
    return store.song.trackOrder.filter((id) => id !== chain);
  }

  /**
   * A knob, choice or switch of an instrument's effect: the fxSet edit for it (or null when nothing
   * changes).
   * @param {string} scope   'fx:<trackId>:<fxId>'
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
    return { op: 'fxSet', trackId: s.chain, fxId: s.fxId, key: param, value: v };
  }

  /**
   * A knob, choice or switch of an effect in a mixer slot: the mixFxSet or mixFxParam edit for it
   * (or null when nothing changes).
   * @param {string} scope   'slot:<fxId>'
   * @param {string} param   'on', 'slotMix' (the slot's own "how much"), 'link' or a param id of its type
   * @param {number} value
   * @returns {Object|null}
   */
  function slotEdit(scope, param, value) {
    if (!scope.startsWith('slot:')) return null;
    const fxId = scope.slice(5);
    const at = findSlot(store.song, fxId);
    if (!at) return null;
    const fx = at.fx;
    if (param === 'on') {
      const v = value >= 0.5;
      return v === fx.on ? null : { op: 'mixFxSet', fxId, key: 'on', value: v };
    }
    if (param === 'slotMix') return value === fx.mix ? null : { op: 'mixFxSet', fxId, key: 'mix', value };
    if (param === 'link') {
      const i = Math.round(value);
      const n = i <= 0 ? 0 : slotFollowable(store.song, at.mixer)[i - 1] || 0;
      const v = n ? String(n) : '';
      return v === (fx.link || '') ? null : { op: 'mixFxSet', fxId, key: 'link', value: v };
    }
    return value === fx.params[param] ? null : { op: 'mixFxParam', fxId, param, value };
  }

  /**
   * A route knob at the foot of a strip: the mixRouteSet edit for its new amount (or null when
   * nothing changes, or the route is not there any more).
   * @param {string} scope   'route:<from>:<to>'
   * @param {string} param   'amount'
   * @param {number} value   0..1
   * @returns {Object|null}
   */
  function routeEdit(scope, param, value) {
    if (!scope.startsWith('route:') || param !== 'amount') return null;
    const parts = scope.slice(6).split(':');
    const from = mixerOf(parts[0]);
    const to = mixerOf(parts[1]);
    const r = from > 0 && to >= 0 ? routeOf(store.song, from, to) : null;
    if (!r || !Number.isFinite(value)) return null;
    const amount = Math.min(1, Math.max(0, value));
    return amount === r.amount ? null : { op: 'mixRouteSet', mixer: from, to, amount };
  }

  /**
   * The route an action names: from the picked mixer track (a numbered one) into another strip.
   * Null when the action does not name the picked track (the pick changed since), or no strip.
   * @param {any} a   { from, to }
   * @returns {{from: number, to: number}|null}
   */
  function routeOfAction(a) {
    const from = mixerOf(a.from);
    const to = mixerOf(a.to);
    if (from <= 0 || to < 0 || from === to || from !== ui.mixerSel) return null;
    return { from, to };
  }

  /**
   * A copy of an effect for an instrument, under a new id. A link the new home cannot have (to
   * itself, or to an instrument that is gone) is left out.
   * @param {{type: string, on: boolean, params: Object<string, number>, link?: string}} fx
   * @param {string} chain   where it is going
   * @returns {Effect}
   */
  function copyFor(fx, chain) {
    const link = typeof fx.link === 'string' && fx.link !== '' && fx.link !== chain && store.song.tracks[fx.link] ? fx.link : '';
    return { id: store.newId(), type: fx.type, on: fx.on !== false, params: copyPlain(fx.params), link };
  }

  /**
   * True when an instrument can take one more effect.
   * @param {string} chain
   * @returns {boolean}
   */
  function hasRoom(chain) {
    const list = chainOf(chain);
    return !!list && list.length < defs.limits.maxEffects;
  }

  /**
   * The edit that puts an effect into an instrument's chain.
   * @param {string} chain
   * @param {Effect} fx
   * @param {number} [index]   its place in the list (left out = the end)
   * @returns {Object}
   */
  function addEdit(chain, fx, index) {
    return index === undefined ? { op: 'fxAdd', trackId: chain, fx } : { op: 'fxAdd', trackId: chain, fx, index };
  }

  /**
   * One of the effect shortcuts of an instrument's rack (see the top of this file).
   * @param {any} a   the fxTool action
   * @returns {void}
   */
  function fxTool(a) {
    const list = chainOf(a.chain) || [];
    const at = list.findIndex((f) => f.id === a.id);
    const fx = at >= 0 ? list[at] : null;
    if (a.tool === 'duplicate') {
      if (fx && hasRoom(a.chain)) ask(addEdit(a.chain, copyFor(fx, a.chain), at + 1));
    } else if (a.tool === 'copy') {
      if (fx) ui.fxClip = { type: fx.type, name: defs.effects.types[fx.type] ? defs.effects.types[fx.type].name : fx.type, on: fx.on, params: copyPlain(fx.params), link: fx.link || '' };
    } else if (a.tool === 'paste') {
      // After the effect whose menu asked, or at the end (the rack's own Paste).
      if (ui.fxClip && defs.effects.types[ui.fxClip.type] && hasRoom(a.chain)) ask(addEdit(a.chain, copyFor(ui.fxClip, a.chain), at >= 0 ? at + 1 : undefined));
    } else if (a.tool === 'copyTo') {
      if (fx && a.to !== a.chain && hasRoom(a.to)) ask(addEdit(a.to, copyFor(fx, a.to)));
    }
    ui.fxMenu = null;
    redraw('fx');
  }

  // ---------------------------------------------------------------- mute and solo

  /**
   * A press on an instrument's solo button (or its key): alone, or added to the others.
   * @param {string} trackId
   * @param {boolean} add   Ctrl was held: leave the other solos as they are
   * @returns {void}
   */
  function soloPress(trackId, add) {
    // Item 78: solo is this player's own (ui.solo): never in the song, never sent, never undone.
    const song = store.song;
    if (!song.tracks[trackId]) return;
    const solos = ui.solo.tracks;
    if (add || solos.has(trackId)) {
      if (solos.has(trackId)) solos.delete(trackId); else solos.add(trackId);
    } else {
      solos.clear();
      solos.add(trackId);
    }
    soloChanged();
  }

  /** The solos changed: the sound thread and the screens hear of it (main.js 'solo'). @returns {void} */
  function soloChanged() {
    redraw('solo');
    redraw('seq');
    redraw('mixer');
  }

  /**
   * A solo on a mixer strip's light (right click, Ctrl + click): that mixer track alone among the
   * numbered mixer tracks, or (Shift) added to the others. The master has none.
   * @param {number} n
   * @param {boolean} add
   * @returns {void}
   */
  function mixSoloPress(n, add) {
    const mixer = store.song.mixer;
    const mt = mixer[n];
    if (!mt || n === 0) return;
    const solos = ui.solo.mixer;
    if (add || solos.has(n)) {
      if (solos.has(n)) solos.delete(n); else solos.add(n);
    } else {
      solos.clear();
      solos.add(n);
    }
    soloChanged();
  }

  /** Takes every instrument and every mixer track out of solo (this player's own solos). @returns {void} */
  function soloClear() {
    if (ui.solo.tracks.size === 0 && ui.solo.mixer.size === 0) return;
    ui.solo.tracks.clear();
    ui.solo.mixer.clear();
    soloChanged();
  }

  // ---------------------------------------------------------------- strips and slots

  /**
   * A mixer number from an action field.
   * @param {any} v
   * @returns {number}   -1 when it is not a mixer track of the song
   */
  function mixerOf(v) {
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n < store.song.mixer.length ? n : -1;
  }

  /**
   * A slot number from an action field.
   * @param {any} v
   * @returns {number}   -1 when it is not a slot
   */
  function slotOf(v) {
    const s = Number(v);
    return Number.isInteger(s) && s >= 0 && s < defs.limits.mixerSlots ? s : -1;
  }

  /**
   * Picks a strip (its slots show); another strip forgets the picked slot.
   * @param {number} n
   * @returns {void}
   */
  function pickStrip(n) {
    if (n < 0) return;
    if (ui.mixerSel !== n) { ui.mixerSlot = -1; ui.routePop = null; }
    ui.mixerSel = n;
  }

  /**
   * Moves an effect inside its strip: into a gap, or swapped with the effect there. The picked
   * slot follows the effect it showed.
   * @param {number} n
   * @param {number} from
   * @param {number} to
   * @returns {void}
   */
  function moveSlot(n, from, to) {
    const mt = store.song.mixer[n];
    const fx = mt ? mt.slots[from] : null;
    if (!fx || to < 0 || to >= mt.slots.length || to === from) return;
    const other = mt.slots[to];
    if (!store.request({ op: 'mixFxMove', mixer: n, from, to, fxId: fx.id })) return;
    if (ui.mixerSel === n && ui.mixerSlot === from) ui.mixerSlot = to;
    else if (ui.mixerSel === n && ui.mixerSlot === to && other) ui.mixerSlot = from;
  }

  /**
   * A slot dropped on another strip: the effect moves into that mixer track's first empty slot
   * (one undo step), or with Ctrl a copy goes there and the effect stays.
   * @param {number} n      the strip it came from
   * @param {string} fxId
   * @param {number} to     the strip it was dropped on
   * @param {boolean} copy
   * @returns {void}
   */
  function slotToStrip(n, fxId, to, copy) {
    const at = findSlot(store.song, fxId);
    const target = store.song.mixer[to];
    if (!at || at.mixer !== n || !target || to === n) return;
    const free = target.slots.findIndex((f) => !f);
    if (free < 0) return;
    if (copy) {
      const fx = at.fx;
      // A link to the mixer track it now sits on (or to the master) is left out.
      const link = fx.link && fx.link !== String(to) ? fx.link : '';
      store.request({ op: 'mixFxPut', mixer: to, slot: free, effect: { id: store.newId(), type: fx.type, on: fx.on, mix: fx.mix, params: copyPlain(fx.params), link } });
    } else if (store.request({ op: 'mixFxMove', mixer: n, from: at.slot, to: free, toMixer: to, fxId })) {
      if (ui.mixerSel === n && ui.mixerSlot === at.slot) ui.mixerSlot = -1;
    }
  }

  /**
   * Puts the type picked in the open list into its slot, or in place of the effect there.
   * @param {string} kind
   * @returns {void}
   */
  function slotPut(kind) {
    const p = ui.slotPop;
    ui.slotPop = null;
    if (!p || p.kind !== 'types' || !defs.effects.types[kind]) return;
    const mt = store.song.mixer[p.mixer];
    const there = mt ? mt.slots[p.slot] : null;
    if (!mt) return;
    if (p.mode === 'replace') {
      if (there && there.type !== kind) store.request({ op: 'mixFxSet', fxId: there.id, key: 'type', value: kind });
    } else if (!there) {
      const effect = createSlotEffect(defs, kind, store.newId());
      if (effect && store.request({ op: 'mixFxPut', mixer: p.mixer, slot: p.slot, effect })) {
        pickStrip(p.mixer);
        // Item 116: a new effect opens in its own window at once (as a plugin does in FL).
        if (deps.openEffect) deps.openEffect(effect.id);
      }
    }
    ui.mixerSel = p.mixer;
    ui.mixerSlot = p.slot;
  }

  /**
   * A tool of a slot's menu.
   * @param {any} a   { tool, mixer, slot }
   * @returns {void}
   */
  function slotTool(a) {
    const n = mixerOf(a.mixer);
    const s = slotOf(a.slot);
    ui.slotPop = null;
    const mt = n >= 0 ? store.song.mixer[n] : null;
    const fx = mt && s >= 0 ? mt.slots[s] : null;
    if (!fx) return;
    if (a.tool === 'replace') ui.slotPop = { kind: 'types', mixer: n, slot: s, mode: 'replace' };
    else if (a.tool === 'remove') {
      if (store.request({ op: 'mixFxRemove', mixer: n, slot: s, fxId: fx.id }) && ui.mixerSel === n && ui.mixerSlot === s) ui.mixerSlot = -1;
    } else if (a.tool === 'up') moveSlot(n, s, s - 1);
    else if (a.tool === 'down') moveSlot(n, s, s + 1);
    // Item 118: an effect of an older song takes today's sound (its window's button; undo goes back).
    else if (a.tool === 'newSound' && /** @type {any} */ (fx.params).gen !== undefined && /** @type {any} */ (fx.params).gen < 2) {
      store.request({ op: 'mixFxParam', fxId: fx.id, param: 'gen', value: 2 });
    }
  }

  /**
   * Plays an instrument into a mixer track. While that instrument is the picked one, the mixer's
   * picked strip follows it.
   * @param {string} trackId
   * @param {number} n
   * @returns {void}
   */
  function route(trackId, n) {
    const t = store.song.tracks[trackId];
    if (!t || n < 0) return;
    if (t.mixer !== n) store.request({ op: 'trackSet', trackId, key: 'mixer', value: n });
    if (ui.selectedTrack === trackId) pickStrip(n);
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
        const scope = String(target.scope);
        if (a.via !== 'click' || target.param !== 'solo') return false;
        if (scope.startsWith('track:')) { ui.activeKey = ''; soloPress(scope.slice(6), !!(a.mods && a.mods.ctrl)); return true; }
        if (scope.startsWith('mix:')) { ui.activeKey = ''; mixSoloPress(Number(scope.slice(4)), !!(a.mods && a.mods.ctrl)); return true; }
        return false;
      }
      case A.ACTION_SOLO_CLEAR: soloClear(); return true;
      case A.ACTION_MUTE_PICKED: {
        const t = store.song.tracks[ui.selectedTrack];
        if (t) store.request({ op: 'trackSet', trackId: t.id, key: 'mute', value: !t.mute });
        return true;
      }
      case A.ACTION_SOLO_PICKED: soloPress(ui.selectedTrack, false); return true;
      case A.ACTION_SOLO_ADD_PICKED: soloPress(ui.selectedTrack, true); return true;

      // ---- strips
      case A.ACTION_STRIP_SELECT:
        pickStrip(mixerOf(a.mixer));
        redraw('mixer');
        return true;
      case A.ACTION_STRIP_MENU: {
        const n = mixerOf(a.mixer);
        ui.stripMenu = n < 0 || ui.stripMenu === n ? -1 : n;
        ui.stripRenaming = -1;
        ui.routePop = null;
        redraw('mixer');
        return true;
      }
      case A.ACTION_STRIP_RENAME_START: {
        // The strip's menu, with its name field ready to type in. The master keeps its name.
        const n = mixerOf(a.mixer);
        ui.stripMenu = n > 0 ? n : -1;
        ui.stripRenaming = n > 0 ? n : -1;
        redraw('mixer');
        return true;
      }
      case A.ACTION_STRIP_RENAME: {
        const n = mixerOf(a.mixer);
        const name = String(a.value || '').trim();
        // The field (in the strip's menu) reports when it loses focus, also after Escape closed
        // it: only the one open counts. The menu stays open (a colour may be clicked next); Enter
        // and Escape close it (the field sends cancel after them).
        const open = n > 0 && (ui.stripRenaming === n || ui.stripMenu === n);
        if (ui.stripRenaming === n) ui.stripRenaming = -1;
        if (open && name !== store.song.mixer[n].name) store.request({ op: 'mixSet', mixer: n, key: 'name', value: name });
        redraw('mixer');
        return true;
      }
      case A.ACTION_STRIP_LIGHT: {
        // A click mutes or unmutes; Ctrl + click solos (Shift too: adds to the solos).
        const n = mixerOf(a.mixer);
        const mods = a.mods || {};
        if (n > 0 && mods.ctrl) mixSoloPress(n, !!mods.shift);
        else if (n >= 0) store.request({ op: 'mixSet', mixer: n, key: 'mute', value: !store.song.mixer[n].mute });
        redraw('mixer');
        return true;
      }
      case A.ACTION_STRIP_SOLO: {
        // A right click on the light: solo (Shift: add to the solos). The master has no solo.
        const n = mixerOf(a.mixer);
        if (n > 0) mixSoloPress(n, !!(a.mods && a.mods.shift));
        redraw('mixer');
        return true;
      }
      case A.ACTION_STRIP_COLOR: {
        const n = mixerOf(a.mixer);
        ui.stripMenu = -1;
        const c = Number(a.color);
        if (n >= 0 && Number.isInteger(c) && c !== store.song.mixer[n].color) store.request({ op: 'mixSet', mixer: n, key: 'color', value: c });
        redraw('mixer');
        return true;
      }
      case A.ACTION_MIX_SHOW: {
        const t = a.track !== undefined ? store.song.tracks[a.track] : null;
        const n = t ? t.mixer : mixerOf(a.mixer);
        ui.routeMenu = null;
        if (n < 0) return true;
        pickStrip(n);
        if (deps.showWindow) deps.showWindow('mixer');
        redraw('mixer');
        redraw('seq');
        redraw('header');
        return true;
      }

      // ---- routes between mixer tracks, at the foot of the strips
      case A.ACTION_STRIP_ROUTE_ADD: {
        const r = routeOfAction(a);
        ui.routePop = null;
        // Never a refused edit: a route that would close a loop is not asked for (its arrow is dimmed).
        if (r && !routeOf(store.song, r.from, r.to) && canRoute(store.song, r.from, r.to)) store.request({ op: 'mixRouteSet', mixer: r.from, to: r.to });
        redraw('mixer');
        return true;
      }
      case A.ACTION_STRIP_ROUTE_ONLY: {
        const r = routeOfAction(a);
        ui.routePop = null;
        const routes = r ? mixerRoutes(store.song, r.from) : [];
        const already = routes.length === 1 && !!r && routes[0].to === r.to;
        if (r && !already && canRoute(store.song, r.from, r.to)) store.request({ op: 'mixRouteOnly', mixer: r.from, to: r.to });
        redraw('mixer');
        return true;
      }
      case A.ACTION_STRIP_ROUTE_REMOVE: {
        const r = routeOfAction(a);
        ui.routePop = null;
        if (r && routeOf(store.song, r.from, r.to)) store.request({ op: 'mixRouteRemove', mixer: r.from, to: r.to });
        redraw('mixer');
        return true;
      }
      case A.ACTION_STRIP_ROUTE_MENU: {
        // Opens only where there is something to offer: a route that is there, or one that may be made.
        const r = routeOfAction(a);
        const p = ui.routePop;
        const usable = !!r && (!!routeOf(store.song, r.from, r.to) || canRoute(store.song, r.from, r.to));
        ui.routePop = !r || !usable || (p && p.from === r.from && p.to === r.to) ? null : r;
        ui.stripMenu = -1;
        ui.stripRenaming = -1;
        redraw('mixer');
        return true;
      }
      // A click on a route knob that was no drag: the pick stays (nothing else happens).
      case A.ACTION_STRIP_ROUTE_KNOB: return true;
      // The strips scrolled: the lines of the picked track's routes are drawn again.
      case A.ACTION_STRIPS_SCROLL: redraw('mixer'); return true;

      // ---- slots
      case A.ACTION_SLOT_PICK: {
        const n = mixerOf(a.mixer);
        const s = slotOf(a.slot);
        if (n < 0 || s < 0) return true;
        pickStrip(n);
        const there = /** @type {any} */ (store.song.mixer[n].slots[s]);
        // Item 116: a full slot's controls open in the effect's own window.
        if (there) { ui.mixerSlot = s; ui.slotPop = null; if (deps.openEffect) deps.openEffect(there.id); }
        else {
          const p = ui.slotPop;
          ui.slotPop = p && p.kind === 'types' && p.mixer === n && p.slot === s ? null : { kind: 'types', mixer: n, slot: s, mode: 'put' };
        }
        redraw('mixer');
        return true;
      }
      case A.ACTION_SLOT_TYPES: {
        const n = mixerOf(a.mixer);
        const s = slotOf(a.slot);
        const p = ui.slotPop;
        const mode = a.mode === 'replace' ? 'replace' : 'put';
        ui.slotPop = n < 0 || s < 0 || (p && p.kind === 'types' && p.mixer === n && p.slot === s) ? null : { kind: 'types', mixer: n, slot: s, mode };
        redraw('mixer');
        return true;
      }
      case A.ACTION_SLOT_PUT: slotPut(String(a.kind)); redraw('mixer'); return true;
      case A.ACTION_SLOT_MENU: {
        const n = mixerOf(a.mixer);
        const s = slotOf(a.slot);
        const p = ui.slotPop;
        const full = n >= 0 && s >= 0 && !!store.song.mixer[n].slots[s];
        ui.slotPop = !full || (p && p.kind === 'menu' && p.mixer === n && p.slot === s) ? null : { kind: 'menu', mixer: n, slot: s, mode: 'put' };
        if (full) pickStrip(n);
        redraw('mixer');
        return true;
      }
      case A.ACTION_SLOT_TOOL: slotTool(a); redraw('mixer'); return true;
      case A.ACTION_SLOT_CLOSE: ui.mixerSlot = -1; redraw('mixer'); return true;

      // ---- the number box that links an instrument to its mixer track
      case A.ACTION_ROUTE_MENU: {
        const m = ui.routeMenu;
        const from = String(a.from || '');
        ui.routeMenu = !store.song.tracks[a.track] || (m && m.trackId === a.track && m.from === from) ? null : { trackId: a.track, from };
        redraw('seq');
        redraw('header');
        return true;
      }
      case A.ACTION_ROUTE_SET: {
        ui.routeMenu = null;
        const n = a.mixer === 'free' ? nextFreeMixer(store.song) : mixerOf(a.mixer);
        if (a.mixer === 'free' && n === 0) { redraw('seq'); redraw('header'); return true; }
        route(String(a.track), n);
        redraw('seq');
        redraw('header');
        redraw('mixer');
        return true;
      }

      // ---- an instrument's own effects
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
        if (chainOf(a.chain)) ask({ op: 'fxRemove', trackId: a.chain, fxId: a.id });
        redraw('fx');
        return true;
      case A.ACTION_FX_TOGGLE: {
        const fx = (chainOf(a.chain) || []).find((f) => f.id === a.id);
        if (fx) ask({ op: 'fxSet', trackId: a.chain, fxId: a.id, key: 'on', value: !fx.on });
        return true;
      }
      case A.ACTION_FX_SHOW: {
        if (!(chainOf(a.chain) || []).some((f) => f.id === a.id)) return true;
        if (ui.selectedTrack !== a.chain) deps.select(a.chain);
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

      // ---- dragging: an instrument's effect in its rack, a slot in the mixer
      case A.ACTION_ITEM_DRAG: ui.itemDrag = a.phase === 'end' ? null : a; redraw('fx'); return true;
      case A.ACTION_ITEM_DROP: {
        const group = String(a.group);
        if (group.startsWith('slots:')) {
          const n = mixerOf(group.slice(6));
          if (n < 0) return true;
          if (a.index < 0 && a.zone !== undefined && a.zone !== null) { slotToStrip(n, String(a.id), mixerOf(a.zone), !!a.copy); return true; }
          const at = findSlot(store.song, String(a.id));
          if (at && at.mixer === n) moveSlot(n, at.slot, slotOf(a.index));
          return true;
        }
        if (!group.startsWith('fx:')) return true;
        const chain = group.slice(3);
        const list = chainOf(chain) || [];
        const from = list.findIndex((f) => f.id === a.id);
        if (from >= 0 && a.index >= 0 && from !== a.index) ask({ op: 'fxMove', trackId: chain, fxId: a.id, index: a.index });
        return true;
      }
      default: return false;
    }
  }

  return { handle, fxEdit, slotEdit, routeEdit };
}
