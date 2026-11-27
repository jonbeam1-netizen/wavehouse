// The part of app.js for the Mixer, the effects racks and the Clips pane. Split out of app.js only
// to keep each file readable; app.js hands every action here (after appPatterns.js).
//
// Clips are the session's jam mode: pressing a clip launches it on the next bar (from the meter's
// song position); pressing a playing or waiting clip stops it on the next bar. Starting a clip
// while stopped starts playback (the clip launched at the play start) and switches Play to Clips.

import { createEffect, nextBarStep } from './song/song.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Effect} Effect */
/** @typedef {import('./uiState.js').UiState} UiState */

/**
 * @typedef {Object} MixDeps
 * @property {import('./song/song.js').Defs} defs
 * @property {import('./song/store.js').Store} store
 * @property {import('./song/sessionStore.js').SessionStore} sessionStore
 * @property {UiState} ui
 * @property {(kind: string, arg?: string) => void} redraw
 * @property {() => number} position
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
 * @param {MixDeps} deps
 */
export function createMixActions(deps) {
  const { defs, store, sessionStore, ui, redraw } = deps;

  /**
   * The effects of a chain.
   * @param {string} chain
   * @returns {Effect[]|null}
   */
  function chainOf(chain) {
    if (chain === 'master') return store.song.master.effects;
    const t = store.song.tracks[chain];
    return t ? t.effects : null;
  }

  /**
   * The tracks a pump on this chain may follow, in the order its choice lists them after "the beat".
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
    return { op: 'fxSet', trackId: s.chain, fxId: s.fxId, key: param, value: v };
  }

  // ---------------------------------------------------------------- clips

  /**
   * The step a clip starts on now: the next bar while jamming; else the session starts.
   * @returns {number|null}  null when playback has to start (see startJam)
   */
  function launchStep() {
    const s = sessionStore.session;
    if (s.playing && s.mode === 'jam') return nextBarStep(Math.ceil(deps.position()));
    return null;
  }

  /**
   * Launches clips; when nothing plays (or the song plays), starts a jam with them at step 0.
   * @param {{trackId: string, patternId: string}[]} list
   * @returns {void}
   */
  function launch(list) {
    const at = launchStep();
    ui.playMode = 'clips';
    if (at === null) {
      if (sessionStore.session.playing) sessionStore.request({ op: 'stop' });
      // The jam starts at the song's play start (so it is not moved), with the clips launched there.
      const start = sessionStore.session.fromStep;
      ui.patternStart = start;
      ui.playingMode = 'clips';
      for (const l of list) sessionStore.request({ op: 'launch', trackId: l.trackId, patternId: l.patternId, atStep: start });
      sessionStore.request({ op: 'play', mode: 'jam', fromStep: start });
    } else {
      for (const l of list) sessionStore.request({ op: 'launch', trackId: l.trackId, patternId: l.patternId, atStep: at });
    }
    redraw('top');
    redraw('clips');
  }

  /**
   * Stops clips on the next bar.
   * @param {string[]} trackIds
   * @returns {void}
   */
  function stop(trackIds) {
    const s = sessionStore.session;
    if (!s.playing) return;
    const at = nextBarStep(Math.ceil(deps.position()));
    for (const id of trackIds) sessionStore.request({ op: 'launch', trackId: id, patternId: '', atStep: at });
    redraw('clips');
  }

  /**
   * Handles the actions of this part. Returns false for the ones it does not know.
   * @param {string} type
   * @param {any} a
   * @returns {boolean}
   */
  function handle(type, a) {
    switch (type) {
      case A.ACTION_STRIP_SELECT:
        ui.mixerSel = a.id;
        if (a.id !== 'master' && store.song.tracks[a.id] && ui.selectedTrack !== a.id) deps.select(a.id);
        redraw('mixer');
        return true;
      case A.ACTION_FX_ADD_OPEN: ui.fxAddOpen = ui.fxAddOpen === a.chain ? '' : a.chain; redraw('fx'); return true;
      case A.ACTION_FX_ADD: {
        ui.fxAddOpen = '';
        const list = chainOf(a.chain);
        if (!list || list.length >= defs.limits.maxEffects) { redraw('fx'); return true; }
        const fx = createEffect(defs, a.kind, store.newId());
        if (fx) store.request({ op: 'fxAdd', trackId: a.chain, fx });
        redraw('fx');
        return true;
      }
      case A.ACTION_FX_REMOVE: store.request({ op: 'fxRemove', trackId: a.chain, fxId: a.id }); return true;
      case A.ACTION_ITEM_DRAG: ui.itemDrag = a.phase === 'end' ? null : a; redraw('fx'); return true;
      case A.ACTION_ITEM_DROP: {
        if (!a.group.startsWith('fx:')) return true;
        const chain = a.group.slice(3);
        const list = chainOf(chain) || [];
        const from = list.findIndex((f) => f.id === a.id);
        if (from >= 0 && from !== a.index) store.request({ op: 'fxMove', trackId: chain, fxId: a.id, index: a.index });
        return true;
      }
      case A.ACTION_CLIP_LAUNCH: {
        const t = store.song.tracks[a.track];
        const pid = t ? t.slots[Number(a.n)] : '';
        if (!t || !pid) return true;
        const l = sessionStore.session.launched[t.id];
        if (sessionStore.session.playing && l && l.patternId === pid) stop([t.id]);
        else launch([{ trackId: t.id, patternId: pid }]);
        return true;
      }
      case A.ACTION_CLIP_ROW: {
        const n = Number(a.n);
        launch(store.song.trackOrder.map((id) => ({ trackId: id, patternId: store.song.tracks[id].slots[n] || '' })));
        return true;
      }
      case A.ACTION_CLIP_STOP: stop([a.track]); return true;
      case A.ACTION_CLIP_STOP_ALL: stop(Object.keys(sessionStore.session.launched)); return true;
      default: return false;
    }
  }

  return { handle, fxEdit };
}
