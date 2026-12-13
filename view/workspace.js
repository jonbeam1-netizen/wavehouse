// The workspace: a desk of free floating windows.
//
//   top bar (fixed): transport, the pattern picker, tempo, the window buttons, the Layout menu,
//                    undo, meters, your output
//   column at the left (fixed, can be hidden): the sound browser (our built-in sounds, the song's
//                    loaded sounds)
//   the desk: Playlist, Sequencer, Piano roll, Mixer, Keyboard and the instrument windows,
//             each a window that is moved, resized, laid over the others, maximised and closed
//   the tray (fixed, along the bottom): a small bar for every instrument that is not open
//
// Where the windows are is not decided here: the window manager (windows.js) keeps that in
// uiState.win, view/windowArea.js draws the frames, and this file puts each pane in its frame,
// tells a pane when its window changed size, and passes main.js's redraws on to the panes that
// show. A hidden window is never drawn, and neither are other players' pointers in it.
//
// What stays fixed, and why:
//   - The column at the left: the sound browser, so a sound can always be dragged onto a window.
//     (Item 56: the Tracks column that sat above the sounds is gone, its code is in
//     archive/tracks-column/. The sequencer adds, picks, mutes, solos, turns up, opens, renames,
//     colours and removes instruments.)
//   - The tray. Its height never changes, so the desk under the windows never changes size when
//     an instrument is shrunk or opened.
//
// Item 64, phone mode (ctx.phone): the same parts, one window at a time, full screen, with the phone
// bar (view/phoneBar.js) along the foot to pick it; the sound browser shows over the desk on its own
// tab, the tray is left out (the Instrument tab shows the picked track's). view/phone.css.
//
// The keyboard: there is one piano strip. It sits in the foot of the picked track's instrument
// window; with the Keyboard window open it sits there instead. Never two keyboards.

import * as W from './widgets/index.js';
import { createTopBar } from './topBar.js';
import { createBrowserPane } from './browserPane.js';
import { createInstrumentPanel } from './instrumentPanel.js';
import { createWindowArea } from './windowArea.js';
import { createInstTray } from './instTray.js';
import { paramTitle } from './synth/layout.js';
import { createSequencerPane } from './sequencerPane.js';
import { createPianoRollPane } from './pianoRollPane.js';
import { createPlaylistPane } from './playlistPane.js';
import { playingStep, patternName } from './patterns.js';
import { createMixerPane } from './mixerPane.js';
import { createAutoPane } from './autoPane.js';
import { createControlMenus } from './synth/controlMenu.js';
import { clipTickAt } from './autoView.js';
import { soundEntry, dropOutcome } from './soundBank.js';
import { createPhoneBar } from './phoneBar.js';
import { createScope } from './scope.js';
import { createFxWindow } from './fxWindow.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */
/** @typedef {import('./topBar.js').BarStatus} BarStatus */
/** @typedef {import('../song/session.js').Session} Session */

/** Notes the piano strip shows (C1 to C7). */
const PIANO_LOW = 24;
const PIANO_HIGH = 96;

/**
 * @param {{defs: Defs, lfoSyncBeats: number[], name: string, playtest: string, date: string, windows: any, hints?: any, keymap?: any, phone?: boolean}} ctx
 *        windows: data/layouts.json (the windows there are, their names and keys)
 *        hints: data/hints.json (the hint bar's words, item 59)
 *        keymap: data/keymap.json (batch 6: the shortcut help screen)
 */
export function createWorkspace(ctx) {
  const defs = ctx.defs;
  const config = ctx.windows;
  /** @type {Map<string, import('../windows.js').WinDef>} */
  const winDefs = new Map((config.windows || []).map((/** @type {any} */ d) => [d.id, d]));
  const root = W.el('div', 'ws');
  const top = createTopBar(ctx);
  // Words of the screens that live in data/hints.json ("screen"): items 60, 66 to 68, batch 1.
  const screen = (ctx.hints && ctx.hints.screen) || {};
  const browser = createBrowserPane({ defs, screen });
  const area = createWindowArea();
  // Item 119: the scope behind the windows, the desk's first child (under every window).
  const scope = createScope();
  area.el.prepend(scope.el);
  const seq = createSequencerPane({ defs, screen });
  const roll = createPianoRollPane({ defs, screen, phone: !!ctx.phone });
  const playlist = createPlaylistPane({ defs, screen, phone: !!ctx.phone });
  const mixer = createMixerPane({ defs });
  // Item 58: the Automation window, and the control menu of the controls outside the instrument
  // windows (the mixer's, the sequencer's), whose "Automate" makes an automation clip.
  const autoPane = createAutoPane({ defs });
  const deskMenus = createControlMenus({ defs, desk: true });
  const strip = W.createPianoStrip({ low: PIANO_LOW, high: PIANO_HIGH });
  const tray = createInstTray({ meterMs: config.barMeterMs || 110 });

  /**
   * @param {string} id
   * @returns {import('../windows.js').WinDef}
   */
  function defOf(id) {
    return winDefs.get(id) || { id, title: id, min: [16, 8], home: [0.1, 0.1, 0.8, 0.8] };
  }

  // Each pane in its frame. The pane only fills the box it is given.
  area.add(defOf('playlist'), { el: playlist.el, tools: playlist.tools, barTools: playlist.barTools });
  // (The sequencer takes sounds dragged from the browser itself: its pane marks where they may land.)
  area.add(defOf('sequencer'), { el: seq.el, tools: seq.tools });
  area.add(defOf('pianoroll'), { el: roll.el, tools: roll.tools });
  area.add(defOf('mixer'), { el: mixer.el, tools: mixer.tools, toolsInBar: true });
  area.add(defOf('automation'), { el: autoPane.el, tools: autoPane.tools });
  // The Keyboard window: the piano strip's home while it is open.
  const keysBox = W.el('div', 'keys-pane');
  area.add(defOf('keys'), { el: keysBox });
  // Where the piano strip waits while neither the Keyboard window nor an instrument window has it.
  const pianoRest = W.el('div', 'piano-rest');
  pianoRest.hidden = true;
  pianoRest.append(strip.el);

  // ---- the instrument windows: an instrument panel is made the first time its window opens ----
  /** @type {string[]} */
  const instIds = [];
  for (const d of config.windows || []) {
    if (d.kind !== 'instrument') continue;
    instIds.push(d.id);
    for (let n = 2; n <= (config.maxInstruments || 1); n++) instIds.push(d.id + n);
  }
  /** @type {Map<string, ReturnType<typeof createInstrumentPanel>>} */
  const instPanels = new Map();

  // ---- the effect windows (item 116): an effect window's pane is made the first time it opens ----
  /** @type {string[]} */
  const fxIds = [];
  for (const d of config.windows || []) {
    if (d.kind !== 'effect') continue;
    fxIds.push(d.id);
    for (let n = 2; n <= (config.maxEffectWindows || 1); n++) fxIds.push(d.id + n);
  }
  /** @type {Map<string, ReturnType<typeof createFxWindow>>} */
  const fxPanes = new Map();

  /**
   * The pane of an effect window, made when first asked for.
   * @param {string} winId
   * @returns {ReturnType<typeof createFxWindow>}
   */
  function fxPane(winId) {
    let p = fxPanes.get(winId);
    if (p) return p;
    p = createFxWindow({ defs, tuning: /** @type {any} */ (ctx).tuning });
    const base = defOf(fxIds[0]);
    area.add(Object.assign({}, base, { id: winId }), { el: p.el });
    fxPanes.set(winId, p);
    // Item 118b: the EQ picture's draggable dots.
    for (const s of p.surfaces) {
      surfaces.push(s);
      if (api.onSurface) api.onSurface(s);
    }
    return p;
  }

  /**
   * Runs something for every effect window that shows, with the effect it shows.
   * @param {UiState} ui
   * @param {(p: ReturnType<typeof createFxWindow>, fxId: string, winId: string) => void} fn
   * @returns {void}
   */
  function eachFx(ui, fn) {
    for (const id of fxIds) {
      if (!shown(ui, id)) continue;
      fn(fxPane(id), (ui.win.fx && ui.win.fx[id]) || '', id);
    }
  }
  /** Surfaces of panes made so far; main.js registers them with the input layer. */
  /** @type {import('../input/surfaces.js').Surface[]} */
  const surfaces = [{ name: 'piano', element: strip.canvas, hit: strip.hit }, ...seq.surfaces, ...roll.surfaces, ...playlist.surfaces, ...autoPane.surfaces];

  /**
   * The instrument panel of a window, made when first asked for.
   * @param {string} winId
   * @returns {ReturnType<typeof createInstrumentPanel>}
   */
  function instPanel(winId) {
    let p = instPanels.get(winId);
    if (p) return p;
    p = createInstrumentPanel({ defs, lfoSyncBeats: ctx.lfoSyncBeats, tuning: /** @type {any} */ (ctx).tuning, layouts: config, screen, phone: !!ctx.phone });
    p.setWin(winId);
    const base = defOf(instIds[0]);
    area.add(Object.assign({}, base, { id: winId }), { el: p.el, ownBar: true });
    instPanels.set(winId, p);
    for (const s of p.surfaces) {
      surfaces.push(s);
      if (api.onSurface) api.onSurface(s);
    }
    return p;
  }

  const side = W.el('div', 'ws-side');
  side.append(browser.el);
  const main = W.el('div', 'ws-main');
  main.append(side, area.el);
  const body = W.el('div', 'ws-body');
  body.append(main, tray.el, pianoRest);

  // The pictures that follow the pointer while a modulation chip or a sound is dragged.
  const ghost = W.el('div', 'modchip modchip-ghost');
  ghost.hidden = true;
  const soundGhost = W.el('div', 'sound-ghost');
  soundGhost.hidden = true;
  // A short note to the player (a file that would not open, storage not available...).
  const toast = W.el('div', 'toast');
  toast.setAttribute('role', 'status');
  toast.hidden = true;
  // Item 64: the phone bar, in phone mode only.
  const phoneBar = ctx.phone ? createPhoneBar({ screen }) : null;
  if (phoneBar) root.classList.add('is-phone');
  root.append(top.el, body, ...(phoneBar ? [phoneBar.el] : []), ghost, soundGhost, toast, deskMenus.el);

  /**
   * @param {UiState} ui
   * @param {string} id
   * @returns {boolean} the window shows
   */
  function shown(ui, id) {
    const w = ui.win.wins[id];
    return !!w && w.shown;
  }

  /**
   * @param {UiState} ui
   * @returns {void}
   */
  function drawToast(ui) {
    const m = ui.message;
    toast.hidden = !m;
    if (!m) return;
    W.setText(toast, m.text);
    W.setClass(toast, 'is-error', m.error);
  }

  /**
   * Other players: their pointers in the song windows, in their colours. A window that is hidden
   * shows none.
   * @param {UiState} ui
   * @returns {void}
   */
  function drawPresence(ui) {
    /** @type {any[]} */
    const inRoll = [];
    /** @type {any[]} */
    const inList = [];
    /** @type {any[]} */
    const inSeq = [];
    for (const [id, pr] of ui.presence) {
      const p = pr.p || {};
      if (!(p.step >= 0)) continue;
      const base = { id, name: pr.name, color: pr.color, step: p.step };
      // The piano roll shows the friend's pointer only when it is on the same pattern.
      if (p.view === 'pianoRoll' && p.trackId === ui.selectedTrack && p.pattern === ui.pattern) inRoll.push(Object.assign(base, { row: p.row }));
      // On the playlist the row is the lane the friend points at.
      if (p.view === 'playlist' && p.row >= 0) inList.push(Object.assign(base, { row: p.row }));
      if (p.view === 'sequencer' && p.pattern === ui.pattern) inSeq.push(Object.assign(base, { trackId: p.trackId, pad: typeof p.pad === 'number' ? p.pad : -1 }));
    }
    if (shown(ui, 'pianoroll')) roll.presence(inRoll);
    if (shown(ui, 'playlist')) playlist.presence(inList);
    if (shown(ui, 'sequencer')) seq.presence(inSeq);
  }

  // ---- the instrument windows ----

  /**
   * What an instrument window sees of the uiState. The window of the picked track sees it as it
   * is. Another one (a pinned window) sees it with the menus, lists and picks closed: those belong
   * to the picked track, because a press in a window picks its track first. Each window gets the
   * "what is under the pointer" only when the pointer is in it (the hint bar in the top bar reads
   * the whole of it).
   * @param {UiState} ui
   * @param {string} winId
   * @param {string} trackId
   * @returns {UiState}
   */
  function viewFor(ui, winId, trackId) {
    const su = /** @type {any} */ (ui).synthUi;
    const picked = trackId === ui.selectedTrack;
    const hoverHere = !su || !su.hover || !su.hover.win || su.hover.win === winId;
    // The control being moved belongs to the window of its track (its scope names the track).
    const activeHere = !ui.activeKey || picked || (!!trackId && ui.activeKey.includes(trackId));
    if (picked && hoverHere) return ui;
    const q = Object.create(ui);
    if (!activeHere) q.activeKey = '';
    if (su) {
      const qs = Object.create(su);
      if (!hoverHere) qs.hover = null;
      if (!picked) Object.assign(qs, { ctlMenu: null, blockMenu: null, modTarget: '', lfoMenu: -1, padPick: '', padRename: -1, bandMenu: '', macroRename: '' });
      q.synthUi = qs;
    }
    if (!picked) Object.assign(q, { presetOpen: false, selectedMod: '', lfoHover: null });
    return q;
  }

  /**
   * Runs something for every instrument window that shows.
   * @param {UiState} ui
   * @param {(p: ReturnType<typeof createInstrumentPanel>, view: UiState, winId: string, picked: boolean) => void} fn
   * @returns {void}
   */
  function eachInst(ui, fn) {
    for (const id of instIds) {
      const slot = ui.win.inst.slots[id];
      if (!shown(ui, id) || !slot) continue;
      const p = instPanel(id);
      p.setTrack(slot.trackId);
      fn(p, viewFor(ui, id, slot.trackId), id, slot.trackId === ui.selectedTrack);
    }
  }

  const inst = {
    /** @param {Song} song @param {UiState} ui */
    update(song, ui) { eachInst(ui, (p, v) => p.update(song, v)); deskMenus.update(song, ui, root); },
    /** @param {Song} song @param {UiState} ui */
    header(song, ui) { eachInst(ui, (p, v) => p.header(song, v)); deskMenus.update(song, ui, root); },
    /** @param {Song} song @param {UiState} ui */
    fx(song, ui) { eachInst(ui, (p, v) => p.fx(song, v)); },
    /** @param {Song} song @param {UiState} ui @param {string} id */
    param(song, ui, id) { eachInst(ui, (p, v) => p.param(song, v, id)); },
    /** @param {Song} song @param {UiState} ui */
    mods(song, ui) { eachInst(ui, (p, v) => p.mods(song, v)); },
    /** @param {Song} song @param {UiState} ui */
    lfos(song, ui) { eachInst(ui, (p, v) => p.lfos(song, v)); },
    /** @param {Song} song @param {UiState} ui */
    tables(song, ui) { eachInst(ui, (p, v) => p.tables(song, v)); },
  };

  /**
   * The one keyboard: in the Keyboard window when that is open, else in the foot of the picked
   * track's instrument window, else nowhere on screen (the PC keys still play).
   * @param {UiState} ui
   * @returns {void}
   */
  function placePiano(ui) {
    /** @type {HTMLElement} */
    let home = pianoRest;
    if (shown(ui, 'keys')) home = keysBox;
    else {
      for (const id of instIds) {
        const slot = ui.win.inst.slots[id];
        if (shown(ui, id) && slot && slot.trackId && slot.trackId === ui.selectedTrack) { home = instPanel(id).pianoSlot; break; }
      }
    }
    if (strip.el.parentElement !== home) home.append(strip.el);
  }

  /**
   * What each window shows, after its name in the title bar.
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function drawTitles(song, ui) {
    const t = song.tracks[ui.selectedTrack];
    // The sequencer and the piano roll always say which pattern they show: the picked one.
    const pat = patternName(song, ui.patternId) || 'No pattern';
    area.title('playlist', song.name || 'Untitled');
    area.title('sequencer', pat);
    area.title('pianoroll', t ? t.name + ' · ' + pat : pat);
    // The mixer says which strip is picked (its slots show beside the strips).
    const mt = song.mixer[ui.mixerSel];
    area.title('mixer', !mt || ui.mixerSel === 0 ? 'Master' : 'Mixer track ' + ui.mixerSel + (mt.name ? ' · ' + mt.name : ''));
    area.title('keys', t ? t.name : '');
    const clip = song.autos && ui.auto.clipId ? song.autos[ui.auto.clipId] : null;
    area.title('automation', clip ? clip.name || 'Clip' : '');
    // Each effect window says which effect it shows and where it sits (item 116).
    eachFx(ui, (p, fxId, id) => area.title(id, p.title(song, fxId)));
  }

  /**
   * One pane, drawn again (its window was shown, or changed size).
   * @param {string} id
   * @param {Song} song
   * @param {UiState} ui
   * @param {Session} session
   * @returns {void}
   */
  function drawPane(id, song, ui, session) {
    if (id === 'sequencer') seq.update(song, ui);
    else if (id === 'pianoroll') roll.update(song, ui);
    else if (id === 'playlist') playlist.update(song, ui, session);
    else if (id === 'mixer') mixer.update(song, ui);
    else if (id === 'keys') drawPiano(ui);
    else if (id === 'automation') autoPane.update(song, ui);
    else if (fxIds.includes(id)) fxPane(id).update(song, ui, (ui.win.fx && ui.win.fx[id]) || '');
    else if (instIds.includes(id)) {
      const slot = ui.win.inst.slots[id];
      if (!slot) return;
      const p = instPanel(id);
      p.setTrack(slot.trackId);
      p.update(song, viewFor(ui, id, slot.trackId));
    }
  }

  /**
   * Puts the column, the frames, the keyboard and the tray where the uiState says. A pane whose
   * window changed size (or was just shown) is drawn again; nothing else is.
   * @param {Song} song
   * @param {UiState} ui
   * @param {Session} session
   * @param {boolean} [quiet]   the caller draws every pane itself afterwards
   * @returns {void}
   */
  function layout(song, ui, session, quiet) {
    side.hidden = !ui.browserOpen;
    W.setClass(main, 'has-side', ui.browserOpen);
    // Instrument windows that show need their panel (and frame) before the frames are placed.
    for (const id of instIds) if (shown(ui, id)) instPanel(id);
    for (const id of fxIds) if (shown(ui, id)) fxPane(id);
    const resized = area.apply(ui.win);
    placePiano(ui);
    tray.update(song, ui);
    drawTitles(song, ui);
    if (!quiet) for (const id of resized) drawPane(id, song, ui, session);
  }

  /**
   * @param {UiState} ui
   * @returns {void}
   */
  function drawGhosts(ui) {
    const md = ui.modDrag;
    if (!md) ghost.hidden = true;
    else {
      const src = defs.synth.sources.find((s) => s.id === md.source);
      const def = md.over ? defs.synth.byId[md.over.param] : null;
      // Over a control that takes no modulation, the chip says so.
      const no = !!md.over && !!md.over.no;
      W.setText(ghost, (src ? src.name : md.source) + (def ? (no ? '  ✕  ' + paramTitle(def) + ' cannot be modulated' : '  →  ' + paramTitle(def)) : ''));
      W.setClass(ghost, 'is-no', no);
      ghost.hidden = false;
      ghost.style.transform = 'translate(' + (md.x + 12) + 'px,' + (md.y + 14) + 'px)';
    }
    const sd = ui.soundDrag;
    if (!sd) soundGhost.hidden = true;
    else {
      const e = soundEntry(defs, sd.sound, shownSong || undefined);
      // Where it would land (view/soundBank.js, the same answer the drop acts on): an instrument of
      // its kind, a sampler, one pad of a kit, or a new instrument.
      const over = typeof sd.over === 'string' ? sd.over : '';
      const out = over && shownSong ? dropOutcome(shownSong, defs, sd.sound, over) : null;
      const onto = out && out.trackId && shownSong ? shownSong.tracks[out.trackId] : null;
      const where = !out ? '' : out.act === 'pad' && onto ? 'pad ' + (out.pad + 1) + ' of ' + onto.name : onto ? onto.name : out.kind === 'sampler' ? 'new sampler' : 'new instrument';
      W.setText(soundGhost, (e ? e.name : sd.sound) + (where ? '  →  ' + where : ''));
      W.setClass(soundGhost, 'is-over', !!over);
      soundGhost.hidden = false;
      soundGhost.style.transform = 'translate(' + (sd.x + 12) + 'px,' + (sd.y + 14) + 'px)';
    }
    // The sequencer lights the line the sound would land on.
    if (shownSong && shown(ui, 'sequencer')) seq.touch(shownSong, ui);
  }

  /** Item 64: the screen size phone mode's sizes were last read at. */
  let phoneRoom = '';

  /** The song the workspace last drew (the pictures that follow the pointer need its names). */
  /** @type {Song|null} */
  let shownSong = null;

  /**
   * @param {UiState} ui
   * @returns {void}
   */
  function drawPiano(ui) {
    const held = [];
    for (const [pitch, trackId] of ui.held) if (trackId === ui.selectedTrack) held.push(pitch);
    strip.update({ held, pcBase: ui.pcBase, pcSpan: 29, pcKeys: ui.pcKeys });
  }

  const api = {
    el: root,
    surfaces,
    /** Item 119: the scope behind the windows (main.js gives it its source and its meters). */
    scope,
    /** Called with the surfaces of an instrument window made later. Set by main.js. */
    onSurface: /** @type {((s: import('../input/surfaces.js').Surface) => void)|null} */ (null),
    /**
     * The desk's size now, with the column shown or hidden as the uiState says (read by
     * appWindows.js right before a layout is applied, so its places fit the desk as it will be).
     * @param {UiState} ui
     * @returns {{w: number, h: number, rem: number}}
     */
    deskSize(ui) {
      side.hidden = !ui.browserOpen;
      W.setClass(main, 'has-side', ui.browserOpen);
      return area.measure();
    },
    /**
     * Calls back when the desk changes size (the browser window, the column beside it).
     * @param {(area: {w: number, h: number, rem: number}) => void} fn
     * @returns {void}
     */
    onDesk(fn) { area.onResize = fn; },
    /**
     * Everything.
     * @param {Song} song
     * @param {UiState} ui
     * @param {BarStatus} status
     * @param {Session} session
     * @returns {void}
     */
    update(song, ui, status, session) {
      shownSong = song;
      // Item 64: some of phone mode's sizes depend on the screen's width (view/phone.css): turned
      // round, they are read afresh.
      if (phoneBar && ui.room.w + 'x' + ui.room.h !== phoneRoom) { phoneRoom = ui.room.w + 'x' + ui.room.h; W.clearTokens(); }
      layout(song, ui, session, true);
      if (shown(ui, 'sequencer')) seq.update(song, ui);
      if (shown(ui, 'pianoroll')) roll.update(song, ui);
      if (shown(ui, 'playlist')) playlist.update(song, ui, session);
      if (shown(ui, 'mixer')) mixer.update(song, ui);
      if (shown(ui, 'automation')) autoPane.update(song, ui);
      eachFx(ui, (p, fxId) => p.update(song, ui, fxId));
      drawToast(ui);
      drawPresence(ui);
      top.update(song, ui, status);
      scope.setOn(!!status.scope);
      if (phoneBar) phoneBar.update(ui);
      if (ui.browserOpen) browser.update(song, ui);
      inst.update(song, ui);
      drawPiano(ui);
      drawGhosts(ui);
    },
    /** The hint bar (item 59). @param {Song} song @param {UiState} ui */
    hint(song, ui) { top.hint(song, ui); },
    /** The hint bar itself, for GAME.debug.hints and the check pages. */
    hintBar: top.hintBar,
    /** @param {Song} song @param {UiState} ui @param {BarStatus} status */
    top(song, ui, status) { top.update(song, ui, status); scope.setOn(!!status.scope); if (phoneBar) phoneBar.update(ui); drawTitles(song, ui); },
    /** @param {Song} song @param {UiState} ui */
    tracks(song, ui) {
      tray.update(song, ui);
      // The instruments' lines: which window is open, which friend is on which instrument.
      if (shown(ui, 'sequencer')) seq.touch(song, ui);
    },
    /** @param {Song} song @param {UiState} ui @param {string} id */
    row(song, ui, id) {
      tray.update(song, ui);
      // The same instrument's light and knobs on its line in the sequencer, set in place.
      if (shown(ui, 'sequencer')) seq.touch(song, ui);
    },
    /** @param {Song} song @param {UiState} ui */
    browser(song, ui) { if (ui.browserOpen) browser.update(song, ui); },
    /** @param {Song} song @param {UiState} ui @param {Session} session */
    layout(song, ui, session) { layout(song, ui, session); },
    /** @param {Song} song @param {UiState} ui */
    seq(song, ui) { shownSong = song; if (shown(ui, 'sequencer')) seq.update(song, ui); drawTitles(song, ui); },
    /** The step under the pointer in the sequencer. @param {UiState} ui */
    seqHover(ui) { if (shown(ui, 'sequencer')) seq.hover(ui); },
    /** @param {Song} song @param {UiState} ui */
    roll(song, ui) { if (shown(ui, 'pianoroll')) roll.update(song, ui); },
    /** What is under the pointer in the piano roll (nothing else changed). @param {UiState} ui */
    rollHover(ui) { if (shown(ui, 'pianoroll')) roll.hover(ui); },
    /** @param {Song} song @param {UiState} ui @param {Session} session */
    playlist(song, ui, session) { if (shown(ui, 'playlist')) playlist.update(song, ui, session); },
    /** What is under the pointer in the playlist (nothing else changed). @param {UiState} ui */
    playlistHover(ui) { if (shown(ui, 'playlist')) playlist.hover(ui); },
    /** The Automation window (item 58). @param {Song} song @param {UiState} ui */
    auto(song, ui) { if (shown(ui, 'automation')) autoPane.update(song, ui); drawTitles(song, ui); },
    /** What is under the pointer in the Automation window. @param {UiState} ui */
    autoHover(ui) { if (shown(ui, 'automation')) autoPane.hover(ui); },
    /** The mixer, and the effect windows (their effects sit in its slots). @param {Song} song @param {UiState} ui */
    mixer(song, ui) {
      if (shown(ui, 'mixer')) mixer.update(song, ui);
      eachFx(ui, (p, fxId) => p.update(song, ui, fxId));
      drawTitles(song, ui);
    },
    /** @param {Song} song @param {UiState} ui */
    /** The effects racks (the mixer's and the instrument windows'). @param {Song} song @param {UiState} ui */
    fx(song, ui) {
      if (shown(ui, 'mixer')) mixer.update(song, ui);
      eachFx(ui, (p, fxId) => p.update(song, ui, fxId));
      inst.fx(song, ui);
    },
    /** @param {UiState} ui */
    toast(ui) { drawToast(ui); },
    /** @param {UiState} ui */
    presence(ui) { drawPresence(ui); },
    inst,
    /** @param {UiState} ui */
    piano(ui) { drawPiano(ui); },
    /** @param {UiState} ui */
    ghost(ui) { drawGhosts(ui); },
    /**
     * The meters, at screen rate. Only windows that show draw their live pictures; a shrunk
     * instrument has only the small meter of its bar, fed at a modest rate.
     * @param {import('../engine/messages.js').Meter} m
     * @param {Song} song
     * @param {UiState} ui
     * @param {number} now
     * @param {number} fromStep   where play starts
     * @returns {void}
     */
    meter(m, song, ui, now, fromStep) {
      top.meter(m, now, fromStep, song.bpm);
      tray.meter(m.tracks || {}, now);
      if (shown(ui, 'sequencer')) seq.meter(m.tracks || {}, now);
      const sources = Array.isArray(m.sources) ? m.sources : [];
      eachInst(ui, (p, v, id, picked) => p.live(song, v, sources, now, m, picked));
      // Play markers: thin layers moved over the canvases, which are not repainted for them. The
      // sequencer and the piano roll show theirs while the picked pattern is sounding: looping
      // alone in Pattern mode, or under the song position in Song mode.
      const at = shown(ui, 'sequencer') || shown(ui, 'pianoroll') ? playingStep(song, m, ui.patternId) : null;
      if (shown(ui, 'sequencer')) seq.marker(at);
      if (shown(ui, 'pianoroll')) roll.playhead(at);
      if (shown(ui, 'playlist')) playlist.playhead(m.playing && m.mode === 'song' ? m.step : null);
      if (shown(ui, 'mixer')) mixer.meter(m, now);
      eachFx(ui, (p) => p.live(m, song, now));
      // Where the song is inside the clip on show in the Automation window.
      if (shown(ui, 'automation')) autoPane.playhead(m.playing && m.mode === 'song' && ui.auto.clipId ? clipTickAt(song, ui.auto.clipId, m.step) : -1);
    },
  };
  return api;
}
