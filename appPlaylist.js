// The part of app.js for the Playlist (the song timeline): what its actions mean (blocks painted,
// picked, moved, stretched, removed; the play start and the loop on its ruler; its scroll and
// zoom). Split out of appPatterns.js only to keep each file readable; appPatterns.js hands the
// actions it does not know here.
//
// A block is a placement of a pattern on its track's row. The song changes only through edits
// that exist (placeAdd, placeRemove, placeSet); play start and loop go through the session store.

import { STEPS_PER_BAR } from './song/song.js';
import { patternAt } from './view/patterns.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Edit} Edit */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./uiState.js').UiState} UiState */

/** Zoom limits (CSS px per step). */
const PLAYLIST_ZOOM = { min: 1.2, max: 40 };

/**
 * @typedef {Object} PlaylistDeps
 * @property {Defs} defs
 * @property {import('./song/store.js').Store} store
 * @property {import('./song/sessionStore.js').SessionStore} sessionStore
 * @property {UiState} ui
 * @property {(kind: string, arg?: string) => void} redraw
 * @property {(text: string, error?: boolean) => void} say
 * @property {(trackId: string) => void} select
 * @property {(edits: Edit[], gesture?: string) => boolean} send
 * @property {() => number} position          the song step the sound thread is at now
 */

/**
 * @param {PlaylistDeps} deps
 */
export function createPlaylistActions(deps) {
  const { store, sessionStore, ui, redraw, send } = deps;
  /** Fractions of a row the wheel has scrolled, kept until they make a whole row. */
  let playlistRowRest = 0;

  /** @returns {boolean} the playlist shows and the player is working in it */
  function active() {
    return ui.focus === 'playlist' && ui.panes.includes('playlist');
  }

  /**
   * Scrolls or zooms the playlist.
   * @param {any} a  viewChange { view: 'playlist', dx, dy, zoom, anchor }
   * @returns {void}
   */
  function viewChange(a) {
    const pl = ui.playlist;
    if (a.zoom !== 1) {
      const z = Math.max(PLAYLIST_ZOOM.min, Math.min(PLAYLIST_ZOOM.max, pl.zoomX * a.zoom));
      pl.scrollX = Math.max(0, a.anchor - (a.anchor - pl.scrollX) * (pl.zoomX / z));
      pl.zoomX = z;
    }
    pl.scrollX = Math.max(0, pl.scrollX + a.dx);
    playlistRowRest += a.dy;
    const whole = Math.trunc(playlistRowRest);
    playlistRowRest -= whole;
    pl.scrollY = Math.max(0, Math.min(Math.max(0, store.song.trackOrder.length - 1), pl.scrollY + whole));
    redraw('playlist');
  }

  /**
   * Paints the current pattern number on a track (or on every track that has it) at a step.
   * @param {any} a  placePaint { trackId, step }
   * @returns {void}
   */
  function placePaint(a) {
    const ids = ui.playlist.paintAll ? store.song.trackOrder : [a.trackId];
    /** @type {Edit[]} */
    const edits = [];
    for (const id of ids) {
      const p = patternAt(store.song, id, ui.pattern);
      if (!p) continue;
      // Not on top of a block that is already there.
      const busy = Object.values(store.song.placements).some((x) => x.trackId === id && a.step < x.startStep + x.lengthSteps && a.step + p.lengthSteps > x.startStep);
      if (busy) continue;
      edits.push({ op: 'placeAdd', placement: { id: store.newId(), patternId: p.id, trackId: id, startStep: a.step, lengthSteps: p.lengthSteps } });
    }
    ui.focus = 'playlist';
    if (edits.length === 1) ui.playlist.sel = edits[0].placement.id;
    send(edits);
  }

  /**
   * Handles the actions of this part. Returns false for the ones it does not know, and for the
   * shared shortcuts (copy, paste, the arrow keys...) while the player is not working in the playlist.
   * @param {string} type
   * @param {any} a
   * @returns {boolean}
   */
  function handle(type, a) {
    switch (type) {
      case A.ACTION_VIEW_CHANGE: if (a.view !== 'playlist') return false; viewChange(a); return true;
      case A.ACTION_PLACE_PAINT: placePaint(a); return true;
      case A.ACTION_PLACE_SELECT: ui.playlist.sel = a.id || ''; ui.focus = 'playlist'; redraw('playlist'); return true;
      case A.ACTION_PLACE_MOVE: {
        const p = store.song.placements[a.id];
        if (p) store.request({ op: 'placeSet', placementId: a.id, changes: { startStep: Math.max(0, a.origin.startStep + a.dStep) } }, { gesture: a.gesture });
        return true;
      }
      case A.ACTION_PLACE_RESIZE: {
        const p = store.song.placements[a.id];
        if (p) store.request({ op: 'placeSet', placementId: a.id, changes: { lengthSteps: Math.max(STEPS_PER_BAR, a.origin.lengthSteps + a.dLength) } }, { gesture: a.gesture });
        return true;
      }
      case A.ACTION_PLACE_REMOVE:
        if (store.song.placements[a.id]) store.request({ op: 'placeRemove', placementId: a.id });
        if (ui.playlist.sel === a.id) ui.playlist.sel = '';
        return true;
      case A.ACTION_SONG_SEEK:
        sessionStore.request({ op: 'seek', step: a.step });
        // Playing the song: start again from the new place.
        if (sessionStore.session.playing && sessionStore.session.mode === 'song') sessionStore.request({ op: 'play', mode: 'song', fromStep: a.step });
        redraw('playlist');
        return true;
      case A.ACTION_LOOP_SET:
        sessionStore.request({ op: 'loopSet', on: true, startStep: a.startStep, endStep: a.endStep });
        redraw('playlist');
        return true;
      case A.ACTION_LOOP_TOGGLE: {
        const l = sessionStore.session.loop;
        sessionStore.request({ op: 'loopSet', on: !l.on, startStep: l.startStep, endStep: l.endStep });
        redraw('playlist');
        return true;
      }
      case A.ACTION_PAINT_ALL_TOGGLE: ui.playlist.paintAll = !ui.playlist.paintAll; redraw('playlist'); return true;
      default: return false;
    }
  }

  /**
   * Delete: the picked block, when the playlist is where the player is working.
   * @returns {boolean} true when something was removed here
   */
  function deleteSelection() {
    if (active() && ui.playlist.sel && store.song.placements[ui.playlist.sel]) {
      store.request({ op: 'placeRemove', placementId: ui.playlist.sel });
      ui.playlist.sel = '';
      return true;
    }
    return false;
  }

  /**
   * After every song change: forget a picked block that is gone.
   * @returns {void}
   */
  function afterEdit() {
    if (ui.playlist.sel && !store.song.placements[ui.playlist.sel]) ui.playlist.sel = '';
  }

  return { handle, deleteSelection, afterEdit, active };
}
