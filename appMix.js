// The part of app.js for the Mixer, the effects racks and the Clips pane. Split out of app.js only
// to keep each file readable; app.js hands every action here (after appPatterns.js). The mixer's
// strips and the effects live in appMixer.js (this file hands them on); the clips are here.
//
// Clips are the session's jam mode. Pressing a clip launches it; pressing a playing or waiting
// clip stops it; pressing an empty cell stops that track's clip. When that happens is the clips
// pane's start choice (uiState.clips.start): at once (the next 16th), on the next beat, bar, or
// every 2 or 4 bars, counted from the start of the song so every PC in a room lands on the same
// step. Starting a clip while stopped starts playback (the clip launched at the play start) and
// switches Play to Clips. The arrow keys move a cursor over the cells while the clips pane is
// where the player works; Enter presses the cell under it (the cell has the focus).

import * as A from './input/actions.js';
import { createMixerActions, fxScope } from './appMixer.js';
import { slotsUsed } from './view/patterns.js';
import { CLIP_STARTS } from './uiState.js';

export { fxScope };

/** @typedef {import('./song/song.js').Effect} Effect */
/** @typedef {import('./uiState.js').UiState} UiState */

/** Pattern numbers the clip grid always shows (view/clipsPane.js shows the same). */
export const CLIP_MIN_ROWS = 8;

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

  /** @returns {boolean} the clips pane shows and the player is working in it (the arrow keys move its cursor) */
  function active() {
    return ui.focus === 'clips' && ui.panes.includes('clips');
  }

  /**
   * The step something asked for now happens on: the next step of the start choice (the next
   * 16th for "now"), counted from the start of the song.
   * @returns {number}
   */
  function nextStart() {
    const q = ui.clips.start;
    const pos = deps.position();
    return q > 0 ? Math.ceil(pos / q) * q : Math.ceil(pos);
  }

  /**
   * Launches clips; when nothing plays (or the song plays), starts a jam with them at the play start.
   * @param {{trackId: string, patternId: string}[]} list
   * @returns {void}
   */
  function launch(list) {
    const s = sessionStore.session;
    ui.playMode = 'clips';
    if (s.playing && s.mode === 'jam') {
      const at = nextStart();
      for (const l of list) sessionStore.request({ op: 'launch', trackId: l.trackId, patternId: l.patternId, atStep: at });
    } else {
      if (s.playing) sessionStore.request({ op: 'stop' });
      // The jam starts at the song's play start (so it is not moved), with the clips launched there.
      const start = sessionStore.session.fromStep;
      ui.patternStart = start;
      for (const l of list) sessionStore.request({ op: 'launch', trackId: l.trackId, patternId: l.patternId, atStep: start });
      // Said right before the jam starts (while nothing plays, every session change clears it):
      // the top bar then marks Clips, not Pattern, as what is playing.
      ui.playingMode = 'clips';
      sessionStore.request({ op: 'play', mode: 'jam', fromStep: start });
    }
    redraw('top');
    redraw('clips');
  }

  /**
   * Stops clips at the next start point.
   * @param {string[]} trackIds
   * @returns {void}
   */
  function stop(trackIds) {
    const s = sessionStore.session;
    if (!s.playing) return;
    const at = nextStart();
    for (const id of trackIds) if (s.launched[id] && s.launched[id].patternId) sessionStore.request({ op: 'launch', trackId: id, patternId: '', atStep: at });
    redraw('clips');
  }

  /**
   * Moves the clip grid's cursor (the arrow keys).
   * @param {number} dx   tracks
   * @param {number} dy   pattern numbers
   * @returns {void}
   */
  function moveCursor(dx, dy) {
    const order = store.song.trackOrder;
    if (!order.length) return;
    const rows = Math.max(CLIP_MIN_ROWS, slotsUsed(store.song) + 1);
    const c = ui.clips.cursor;
    const col = c ? Math.max(0, order.indexOf(c.trackId)) : 0;
    const n = c ? c.n : 0;
    ui.clips.cursor = {
      trackId: order[Math.max(0, Math.min(order.length - 1, col + (c ? dx : 0)))],
      n: Math.max(0, Math.min(rows - 1, n + (c ? dy : 0))),
    };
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
        if (!t) return true;
        const n = Number(a.n) || 0;
        const pid = t.slots[n] || '';
        ui.focus = 'clips';
        ui.clips.cursor = { trackId: t.id, n };
        const l = sessionStore.session.launched[t.id];
        // An empty cell stops the track's clip, like the track's own stop button.
        if (!pid || (sessionStore.session.playing && l && l.patternId === pid)) { stop([t.id]); redraw('clips'); }
        else launch([{ trackId: t.id, patternId: pid }]);
        return true;
      }
      case A.ACTION_CLIP_ROW: {
        const n = Number(a.n);
        ui.focus = 'clips';
        launch(store.song.trackOrder.map((id) => ({ trackId: id, patternId: store.song.tracks[id].slots[n] || '' })));
        return true;
      }
      case A.ACTION_CLIP_STOP: ui.focus = 'clips'; stop([a.track]); return true;
      case A.ACTION_CLIP_STOP_ALL: ui.focus = 'clips'; stop(Object.keys(sessionStore.session.launched)); return true;
      case A.ACTION_PARAM_CHANGE:
        if (!a.target || a.target.scope !== 'pl' || a.target.param !== 'clipStart') return false;
        if (a.via === 'list') ui.openChoice = '';
        ui.clips.start = CLIP_STARTS[Math.max(0, Math.min(CLIP_STARTS.length - 1, Math.round(a.value)))].id;
        redraw('clips');
        return true;
      // The arrow keys, while the clips pane is where the player is working.
      case A.ACTION_NUDGE_LEFT: if (!active()) return false; moveCursor(-1, 0); return true;
      case A.ACTION_NUDGE_RIGHT: if (!active()) return false; moveCursor(1, 0); return true;
      case A.ACTION_NUDGE_UP: if (!active()) return false; moveCursor(0, -1); return true;
      case A.ACTION_NUDGE_DOWN: if (!active()) return false; moveCursor(0, 1); return true;
      default: return false;
    }
  }

  return { handle, fxEdit: mixer.fxEdit };
}
