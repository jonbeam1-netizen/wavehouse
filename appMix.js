// The part of app.js for the Mixer and the effects racks. Split out of app.js only to keep each
// file readable; app.js hands every action here (after appPatterns.js). The mixer's strips and the
// effects live in appMixer.js (this file hands them on).
//
// The Clips pane used to live here too. The clip grid was taken out with song format 4 (a pattern
// is now one thing for the whole song); its code is kept in archive/clip-grid/.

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
 * @property {(id: string) => void} [showWindow]   shows a window and brings it to the front
 * @property {(fxId: string) => void} [openEffect]  item 116: opens a mixer slot's effect in its window
 */

/**
 * @param {MixDeps} deps
 */
export function createMixActions(deps) {
  const { store, ui, redraw } = deps;
  // The mixer's strips and slots, the instruments' effects (appMixer.js).
  const mixer = createMixerActions({ defs: deps.defs, store, ui, redraw, select: deps.select, showWindow: deps.showWindow, openEffect: deps.openEffect });

  /**
   * Handles the actions of this part. Returns false for the ones it does not know.
   * @param {string} type
   * @param {any} a
   * @returns {boolean}
   */
  function handle(type, a) {
    return mixer.handle(type, a);
  }

  return { handle, fxEdit: mixer.fxEdit, slotEdit: mixer.slotEdit, routeEdit: mixer.routeEdit };
}
