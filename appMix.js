// The part of app.js for the Mixer, the effects racks and the Clips pane. Split out of app.js only
// to keep each file readable; app.js hands every action here (after appPatterns.js). The mixer's
// strips and the effects live in appMixer.js (this file hands them on); the clips are here.
//
// Clips are the session's jam mode: pressing a clip launches it on the next bar (from the meter's
// song position); pressing a playing or waiting clip stops it on the next bar. Starting a clip
// while stopped starts playback (the clip launched at the play start) and switches Play to Clips.

import { nextBarStep } from './song/song.js';
import * as A from './input/actions.js';
import { createMixerActions, fxScope } from './appMixer.js';

export { fxScope };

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
 * @param {MixDeps} deps
 */
export function createMixActions(deps) {
  const { store, sessionStore, ui, redraw } = deps;
  // The mixer's strips and the effects (appMixer.js).
  const mixer = createMixerActions({ defs: deps.defs, store, ui, redraw, select: deps.select });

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
    if (mixer.handle(type, a)) return true;
    switch (type) {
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

  return { handle, fxEdit: mixer.fxEdit };
}
