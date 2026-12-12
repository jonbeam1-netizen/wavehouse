// What the floating windows' actions mean. app.js hands every action here; this file calls the
// window manager (windows.js, which holds the rules and the state in uiState.win), says what to
// redraw, and keeps the layouts in the one settings save entry (save.js): the layout as it was left,
// per size class of the browser window, and the player's own named layouts. Nothing here is in the
// song and nothing is sent to friends.
//
// The actions (input/actions.js; the header of input/input.js says what the devices do):
//   paneToggle { id }      a window's button or keys: show and front / front / hide
//   winFront { id }        a press inside a window. An instrument window also picks its track, so
//                          everything the press goes on to do is done to that window's track
//   winMove, winResize     a drag of the title bar, an edge or a corner (snapping unless Alt)
//   winMax, winClose, winShrink, winPin
//   instBar { id }, instrumentOpen { id }    open a track's instrument (the tray, a name in the sequencer)
//   synthMax               F: the picked track's instrument takes the whole workspace, or goes back
//   layoutApply, layoutDraft, layoutSave, layoutRenameStart, layoutRename, layoutRemove,
//   layoutReset, winTile { how: 'gather'|'cascade' }
//   fullscreen             item 68: the whole page fills the screen (the Fullscreen API), or goes back
//   fullscreenState { on } the page went into or out of fullscreen (the button, Esc): the button shows it.
//                          The browser window's new size reaches the windows as any resize does (item 63)
//
// uiState.panes and uiState.instOpen are copies of what the manager says, kept here after every
// change, for the code that only asks "does that window show?".
//
// Item 64, phone mode (ui.phone, decided once at start): one window at a time, maximised, picked
// with the phone bar's tabs (phoneTab { id }: sequencer, pianoroll, playlist, mixer, instrument,
// browser). Every way a window opens (its keys, a link such as a block's pattern in the piano roll,
// a name in the sequencer opening its instrument, the Automation window from a clip) becomes a tab
// change, and phoneFit() then hides every other window and maximises that one. The Browser tab
// shows the sound browser over the desk (view/phone.css), so the desk never changes size. Nothing
// of phone mode is saved: the layouts kept for the PC stay as they were.

import * as A from './input/actions.js';
import { closePopovers, dropHiddenFocus } from './uiState.js';
import { sizeClass } from './windows.js';

/** @typedef {import('./uiState.js').UiState} UiState */
/** @typedef {import('./save.js').Settings} Settings */

/**
 * @typedef {Object} WindowDeps
 * @property {UiState} ui
 * @property {ReturnType<typeof import('./windows.js').createWindowManager>} windows
 * @property {import('./song/store.js').Store} store
 * @property {Settings} settings
 * @property {(s: Settings) => void} saveSettings
 * @property {(kind: string, arg?: string) => void} redraw
 * @property {(trackId: string) => void} select    picks a track (app.js)
 * @property {(text: string, error: boolean) => void} say
 */

/**
 * Whose keys they are: Delete, copy, paste and the arrows act in the window in front. The windows
 * that take such keys, and the focus (uiState.focus) each one stands for.
 */
const FOCUS = { playlist: 'playlist', pianoroll: 'roll', sequencer: 'seq' };

/** Item 64: the phone bar's tabs, in order. A window with no tab of its own (automation, keys) may show too. */
export const PHONE_TABS = ['sequencer', 'pianoroll', 'playlist', 'mixer', 'instrument', 'browser'];

/**
 * @param {WindowDeps} deps
 */
export function createWindowActions(deps) {
  const { ui, windows: wm, store, settings, redraw } = deps;
  const config = wm.config;
  /** Reads the desk's size with the column as the uiState says it (view/workspace.js). Set by main.js. */
  /** @type {((ui: UiState) => {w: number, h: number, rem: number})|null} */
  let measure = null;
  /** @type {any} the timer of a save that waits */
  let saveTimer = 0;

  /** @returns {any} the layouts part of the settings, made when missing */
  function saved() {
    const s = /** @type {any} */ (settings);
    if (!s.layouts || typeof s.layouts !== 'object') s.layouts = { current: {}, last: {}, own: [] };
    if (!s.layouts.current || typeof s.layouts.current !== 'object') s.layouts.current = {};
    if (!s.layouts.last || typeof s.layouts.last !== 'object') s.layouts.last = {};
    if (!Array.isArray(s.layouts.own)) s.layouts.own = [];
    return s.layouts;
  }

  /**
   * Item 64, phone mode: the window of the tab on show alone, maximised and in front; every other
   * window hidden (an instrument window shrinks to its bar). The Instrument tab shows the picked
   * track's instrument (opened when it is not). Nothing happens outside phone mode.
   * @returns {void}
   */
  function phoneFit() {
    if (!ui.phone) return;
    const tab = ui.phoneTab;
    ui.browserOpen = tab === 'browser';
    let want = '';
    if (tab === 'instrument') {
      const t = ui.selectedTrack;
      if (store.song.tracks[t]) {
        want = wm.inst.winOf(t) || '';
        if (!want) { wm.inst.open(t); want = wm.inst.winOf(t) || ''; }
      }
    } else if (tab !== 'browser' && wm.get(tab) && !wm.inst.isInst(tab)) want = tab;
    for (const w of wm.list()) {
      if (!w.shown || w.id === want) continue;
      if (wm.inst.isInst(w.id)) wm.inst.shrink(w.id); else wm.hide(w.id);
    }
    if (want) {
      if (!wm.isShown(want)) wm.show(want);
      if (!ui.win.wins[want].max) wm.maximise(want, true);
      wm.front(want);
      focusOn(want);
    }
  }

  /**
   * Item 64: shows a tab of the phone bar (or a window with no tab of its own, such as the
   * Automation window), the way phone mode shows everything: alone and full screen.
   * @param {string} id
   * @returns {void}
   */
  function phoneTab(id) {
    if (!PHONE_TABS.includes(id) && !(wm.get(id) && !wm.inst.isInst(id))) return;
    if (id === ui.phoneTab && id !== 'instrument') { phoneFit(); sync(); redraw('top'); return; }
    ui.phoneTab = id;
    closePopovers(ui);
    phoneFit();
    readDesk();
    changed(true);
  }

  /** Keeps the copies in the uiState in step with the manager. @returns {void} */
  function sync() {
    ui.panes = wm.list().filter((w) => w.shown).map((w) => w.id);
    ui.instOpen = wm.inst.ids().some((id) => wm.isShown(id));
    ui.ownLayouts = saved().own.map((/** @type {any} */ o) => String(o.name));
    dropHiddenFocus(ui);
  }

  /** Writes the layout as it is now into the settings (for this size class), at once. @returns {void} */
  function flush() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
    // Item 64: phone mode keeps no layout (the PC's layouts stay as they were).
    if (ui.phone) return;
    if (ui.screen !== 'work' || !(ui.win.area.w > 0)) return;
    const l = saved();
    l.current[ui.win.cls] = wm.snapshot(ui.browserOpen);
    l.last[ui.win.cls] = ui.win.layout;
    deps.saveSettings(settings);
  }

  /** Saves the layout a moment after the last change. @returns {void} */
  function saveSoon() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = 0; flush(); }, config.saveMs || 500);
  }

  /**
   * After a change of windows: the copies, the screen, the save.
   * @param {boolean} [all]   a window was shown or the column changed: every pane draws again
   * @returns {void}
   */
  function changed(all) {
    phoneFit();
    sync();
    redraw(all ? 'all' : 'layout');
    redraw('top');
    if (!all) { redraw('tracks'); redraw('header'); redraw('piano'); }
    saveSoon();
  }

  /**
   * A window was pressed or came to the front: the keys follow it. An instrument window keeps the
   * focus of its picked modulation route; the mixer and the keyboard take the keys from the editors.
   * @param {string} id
   * @returns {void}
   */
  function focusOn(id) {
    const f = /** @type {any} */ (FOCUS)[id];
    if (f) ui.focus = f;
    else if (!(wm.inst.isInst(id) && ui.focus === 'mod')) ui.focus = '';
  }

  /** The desk as it is right now (the column may just have been shown or hidden). @returns {void} */
  function readDesk() {
    if (measure) wm.setArea(measure(ui));
  }

  /**
   * Applies a layout: the column, the windows, the picked track's instrument.
   * @param {import('./windows.js').Snapshot|null} snap
   * @param {boolean} tiled
   * @param {string} id       what the Layout menu ticks
   * @returns {boolean}
   */
  function applySnap(snap, tiled, id) {
    if (!snap) return false;
    if (typeof snap.browser === 'boolean') ui.browserOpen = snap.browser;
    readDesk();
    wm.apply(snap, { tiled });
    wm.inst.adopt(ui.selectedTrack);
    ui.win.layout = id;
    return true;
  }

  /**
   * @param {string} id   a built-in layout's id, or 'own:<name>'
   * @returns {boolean}
   */
  function applyLayout(id) {
    if (id.startsWith('own:')) {
      const o = saved().own.find((/** @type {any} */ x) => x.name === id.slice(4));
      return !!o && applySnap(o.snap, false, id);
    }
    // Picking a built-in layout picks the size class again, for the browser window as it is now
    // (a live resize never does: see roomChanged). The layout as it was is kept for the old class.
    const cls = sizeClass(config, ui.room);
    if (cls !== ui.win.cls) { flush(); ui.win.cls = cls; }
    return applySnap(wm.builtin(id), true, id);
  }

  /** The layout this size class was left in, or the tidy default. @returns {void} */
  function restore() {
    const l = saved();
    const snap = l.current[ui.win.cls];
    if (snap && snap.wins && Object.keys(snap.wins).length && applySnap(snap, false, typeof l.last[ui.win.cls] === 'string' ? l.last[ui.win.cls] : '')) return;
    applyLayout('default');
  }

  /**
   * Opens a track's instrument window and picks the track.
   * @param {string} trackId
   * @returns {void}
   */
  function openInstrument(trackId) {
    if (!store.song.tracks[trackId]) return;
    if (trackId !== ui.selectedTrack) deps.select(trackId);
    // Item 64: on a phone the instrument is a tab.
    if (ui.phone) { phoneTab('instrument'); return; }
    if (!wm.inst.open(trackId)) deps.say('Every instrument window is pinned. Let one go (its pin) to open another.', false);
    changed(true);
  }

  /**
   * A window's button or keys.
   * @param {string} id
   * @returns {void}
   */
  function toggle(id) {
    // Item 64: on a phone a window's keys or button go to its tab.
    if (ui.phone) { phoneTab(id); return; }
    if (id === 'browser') {
      ui.browserOpen = !ui.browserOpen;
      readDesk();
      changed(true);
      return;
    }
    if (id === 'instrument') {
      const t = ui.selectedTrack;
      if (!store.song.tracks[t]) return;
      const w = wm.inst.winOf(t);
      if (!w) { openInstrument(t); return; }
      if (wm.frontId() !== w) wm.front(w); else wm.inst.shrink(w);
      changed(false);
      return;
    }
    if (!wm.get(id) || wm.inst.isInst(id)) return;
    const did = wm.toggle(id);
    if (did !== 'hidden') focusOn(id);
    changed(did === 'shown');
  }

  return {
    /** @param {(ui: UiState) => {w: number, h: number, rem: number}} fn */
    setMeasure(fn) { measure = fn; },
    flush,
    sync,
    /**
     * Shows a window and brings it to the front (the "open in" links: a block's pattern in the
     * piano roll, a synth row's notes...).
     * @param {string} id
     * @returns {void}
     */
    show(id) {
      if (!wm.get(id)) return;
      // Item 64: on a phone the window becomes the one on show.
      if (ui.phone) { phoneTab(wm.inst.isInst(id) ? 'instrument' : id); return; }
      wm.show(id);
      changed(true);
    },
    toggle,
    openInstrument,
    phoneTab,
    /**
     * Item 116: opens a mixer slot's effect in an effect window (its own, a free one, or the one
     * furthest back) and brings it to the front. On a phone the mixer stays the tab on show.
     * @param {string} fxId
     * @returns {void}
     */
    openEffect(fxId) {
      if (ui.phone || !fxId) return;
      const id = wm.fx.open(fxId);
      if (!id) return;
      focusOn(id);
      changed(false);
    },
    /**
     * The song changed: an effect window whose effect is no longer in any mixer slot closes.
     * @returns {void}
     */
    effectsChanged() {
      /** @type {Set<string>} */
      const have = new Set();
      for (const mt of store.song.mixer) for (const f of mt.slots) if (f) have.add(f.id);
      if (wm.fx.prune((fxId) => have.has(fxId))) { sync(); redraw('layout'); }
    },
    /**
     * A song was opened or started: the workspace shows, with the layout this PC was left in.
     * @returns {void}
     */
    fresh() {
      // A new song started from inside the workspace: the windows stay as they are right now.
      flush();
      ui.screen = 'work';
      closePopovers(ui);
      ui.win.cls = sizeClass(config, ui.room);
      wm.inst.reset();
      restore();
      phoneFit();
      sync();
    },
    /**
     * Another track was picked: while an instrument window is open, the picked track's opens (the
     * open, unpinned one swaps over and its old track shrinks to a bar).
     * @param {string} trackId
     * @returns {void}
     */
    picked(trackId) {
      const first = wm.inst.ids()[0];
      // A layout may have shown the instrument window before any track was picked.
      if (first && wm.isShown(first) && !wm.inst.trackOf(first) && trackId) wm.inst.adopt(trackId);
      else if (!wm.inst.picked(trackId)) { sync(); return; }
      phoneFit();
      sync();
      redraw('layout');
      redraw('top');
      saveSoon();
    },
    /**
     * The song's tracks changed: a new track gets a bar in the tray, a removed one loses its bar
     * and its window.
     * @returns {void}
     */
    tracksChanged() {
      const tracks = store.song.tracks;
      const gone = wm.inst.prune((id) => !!tracks[id]);
      const added = wm.inst.seed(store.song.trackOrder);
      if (gone || added) { sync(); redraw('layout'); redraw('top'); }
    },
    /**
     * The browser window changed size. Outside the workspace the size class simply follows it. In
     * the workspace the size class stays the one picked when the workspace opened (or when the
     * player last picked a layout): a live resize never swaps the layout, closes a window or
     * forgets an instrument. The windows are only scaled and kept on the desk (deskResized), so
     * growing the browser back puts every window back where it was.
     * @returns {void}
     */
    roomChanged() {
      if (ui.screen !== 'work') ui.win.cls = sizeClass(config, ui.room);
    },
    /**
     * The desk changed size (the browser window, the column): windows are pulled back onto it.
     * @param {{w: number, h: number, rem: number}} area
     * @returns {boolean} true when it changed
     */
    deskResized(area) {
      if (!wm.setArea(area)) return false;
      // A layout that waited for the desk's size may just have shown the instrument window.
      const first = wm.inst.ids()[0];
      if (first && wm.isShown(first) && !wm.inst.trackOf(first)) wm.inst.adopt(ui.selectedTrack);
      phoneFit();
      sync();
      return true;
    },
    /**
     * @param {string} type
     * @param {any} a
     * @returns {boolean} true when the action was handled here
     */
    handle(type, a) {
      switch (type) {
        case A.ACTION_PANE_TOGGLE: toggle(String(a.id || '')); return true;
        case A.ACTION_PHONE_TAB: phoneTab(String(a.id || '')); return true;
        case A.ACTION_WIN_FRONT: {
          const id = String(a.id || '');
          // An instrument window is its track: a press in it picks that track.
          const t = wm.inst.isInst(id) ? wm.inst.trackOf(id) : '';
          if (t && t !== ui.selectedTrack && store.song.tracks[t]) deps.select(t);
          focusOn(id);
          if (wm.front(id)) { sync(); redraw('layout'); redraw('top'); redraw('piano'); saveSoon(); }
          return true;
        }
        case A.ACTION_WIN_MOVE:
        case A.ACTION_WIN_RESIZE: {
          const id = String(a.id || '');
          if (a.phase === 'start') wm.dragStart(id, type === A.ACTION_WIN_MOVE ? 'move' : 'resize', String(a.edge || ''));
          if (!ui.win.drag) return true;
          if (a.phase === 'end') {
            wm.dragEnd(!!a.cancel);
            if (!a.cancel) ui.win.layout = '';
            saveSoon();
            redraw('top');
          } else wm.dragBy(Number(a.dx) || 0, Number(a.dy) || 0, !!a.free);
          // Only the frames follow the pointer; a pane is drawn again only when its size changed.
          redraw('layout');
          return true;
        }
        case A.ACTION_WIN_MAX: {
          const id = String(a.id || '');
          if (!wm.isShown(id)) return true;
          wm.maximise(id);
          ui.win.layout = '';
          changed(false);
          return true;
        }
        case A.ACTION_WIN_CLOSE: {
          const id = String(a.id || '');
          if (wm.inst.isInst(id)) wm.inst.close(id);
          else if (wm.fx.isFx(id)) wm.fx.close(id);
          else wm.hide(id);
          ui.win.layout = '';
          changed(false);
          return true;
        }
        case A.ACTION_WIN_SHRINK:
          wm.inst.shrink(String(a.id || ''));
          changed(false);
          return true;
        case A.ACTION_WIN_PIN:
          wm.inst.pin(String(a.id || ''));
          changed(false);
          return true;
        case A.ACTION_INST_RENAME: {
          // Item 124: the name on an instrument window's title bar becomes a text field
          // (view/instrumentPanel.js); typing it sends ACTION_TRACK_RENAME, as the sequencer's menu does.
          const id = String(a.id || '');
          const t = wm.inst.isInst(id) ? wm.inst.trackOf(id) : '';
          ui.instRenaming = t && store.song.tracks[t] ? id : '';
          redraw('header');
          return true;
        }
        case A.ACTION_INST_BAR_CLOSE:
          // Item 121: the × on a bar in the tray closes that instrument's window for good (no bar).
          wm.inst.dropBar(String(a.id || ''));
          changed(false);
          return true;
        case A.ACTION_INST_BAR:
        case A.ACTION_INSTRUMENT_OPEN:
          openInstrument(String(a.id || ''));
          return true;
        case A.ACTION_FULLSCREEN: {
          const doc = document;
          if (doc.fullscreenElement) { doc.exitFullscreen().catch(() => {}); return true; }
          const root = doc.documentElement;
          // A browser may refuse (inside a frame, or without a click): say so instead of nothing.
          const asked = root.requestFullscreen ? root.requestFullscreen() : Promise.reject(new Error('none'));
          asked.catch(() => { deps.say(String(config.fullscreenRefused || ''), true); });
          return true;
        }
        case A.ACTION_FULLSCREEN_STATE:
          ui.fullscreen = !!a.on;
          redraw('top');
          return true;
        case A.ACTION_SYNTH_MAX: {
          // F: the picked track's instrument, as large as it gets, or back to its window.
          const t = ui.selectedTrack;
          if (!store.song.tracks[t]) return true;
          let w = wm.inst.winOf(t);
          if (!w) { wm.inst.open(t); w = wm.inst.winOf(t); if (w) wm.maximise(w, true); changed(true); return true; }
          wm.maximise(w);
          ui.win.layout = '';
          changed(false);
          return true;
        }
        case A.ACTION_LAYOUT_APPLY:
          if (applyLayout(String(a.id || ''))) { ui.menu = ''; changed(true); }
          return true;
        case A.ACTION_LAYOUT_RESET:
          if (applyLayout('default')) { ui.menu = ''; changed(true); }
          return true;
        case A.ACTION_WIN_TILE:
          if (a.how === 'cascade') wm.cascade(); else wm.gather();
          ui.win.layout = '';
          ui.menu = '';
          changed(true);
          return true;
        case A.ACTION_LAYOUT_DRAFT:
          ui.layoutDraft = String(a.value || '').trim().slice(0, 28);
          return true;
        case A.ACTION_LAYOUT_SAVE: {
          const l = saved();
          let name = ui.layoutDraft;
          if (!name) { let n = 1; while (l.own.some((/** @type {any} */ o) => o.name === 'My layout ' + n)) n++; name = 'My layout ' + n; }
          const snap = wm.snapshot(ui.browserOpen);
          const there = l.own.find((/** @type {any} */ o) => o.name === name);
          if (there) there.snap = snap;
          else if (l.own.length >= (config.maxOwn || 12)) { deps.say('That is as many layouts as can be kept. Remove one first.', true); return true; }
          else l.own.push({ name, snap });
          ui.win.layout = 'own:' + name;
          ui.layoutDraft = '';
          ui.menu = '';
          sync();
          flush();
          redraw('top');
          deps.say('Layout kept as “' + name + '”.', false);
          return true;
        }
        case A.ACTION_LAYOUT_RENAME_START:
          ui.layoutRenaming = String(a.id || '');
          redraw('top');
          return true;
        case A.ACTION_LAYOUT_RENAME: {
          const l = saved();
          const from = String(a.id || '');
          const to = String(a.value || '').trim().slice(0, 28);
          const o = l.own.find((/** @type {any} */ x) => x.name === from);
          ui.layoutRenaming = '';
          if (o && to && to !== from && !l.own.some((/** @type {any} */ x) => x.name === to)) {
            o.name = to;
            if (ui.win.layout === 'own:' + from) ui.win.layout = 'own:' + to;
            flush();
          }
          sync();
          redraw('top');
          return true;
        }
        case A.ACTION_LAYOUT_REMOVE: {
          const l = saved();
          const name = String(a.id || '');
          l.own = l.own.filter((/** @type {any} */ x) => x.name !== name);
          if (ui.win.layout === 'own:' + name) ui.win.layout = '';
          sync();
          flush();
          redraw('top');
          return true;
        }
        default: return false;
      }
    },
  };
}
