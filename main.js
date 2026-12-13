// Where the game starts. It joins the parts: settings, the data, the song store, the session store,
// the sound engine, the input layer, app.js and the screens. Each part does one job (build rule 3);
// this file only passes things between them and decides when to redraw.
//
//   input -> app.handle(action) -> store.request(edit) -> store listeners:
//            engine.applyEdit(edit), app.afterEdit(edit) -> redraw(kind) -> the views, once a frame
import { GAME_NAME, PLAYTEST, PLAYTEST_DATE } from './version.js';
import { loadSettings, saveSettings } from './save.js';
import { applyPrefs } from './appPrefs.js';
import { loadData } from './dataLoader.js';
import { createSong } from './song/song.js';
import { shownSong, autoKey } from './song/auto.js';
import { hashSong } from './song/hash.js';
import { createStore } from './song/store.js';
import { createSessionStore } from './song/sessionStore.js';
import { Engine } from './engine/engine.js';
import { startInput } from './input/input.js';
import { phoneMode } from './input/device.js';
import { createTitleScreen } from './view/titleScreen.js';
import { createWorkspace } from './view/workspace.js';
import { createUiState, SNAPS, soloSong, browserOrderOf } from './uiState.js';
import { createWindowManager, sizeClass } from './windows.js';
import { createApp } from './app.js';
import { openLibrary, createAutosave, FILES_DEFAULTS } from './songFiles.js';
import { roomWords } from './view/dialogs.js';
import { setWords } from './view/words.js';
import { createThemes } from './view/theme.js';
import { openShelf } from './soundShelf.js'; // stage 4a
import { setFeel } from './feel.js';

/**
 * The name of a grid in ticks ("1/16"), as the piano roll's snap list calls it.
 * @param {number} ticks
 * @returns {string}
 */
function snapLabel(ticks) {
  const s = SNAPS.find((x) => Number(x.id) === ticks);
  return s ? s.label : '1/16';
}

/** @typedef {import('./engine/messages.js').Meter} Meter */

/**
 * A short tag for the ids this player makes ("<tag>-<counter>"), different on every PC, so two
 * friends never make the same id (stage 9). Root glue may use chance; song/ may not.
 * @returns {string}
 */
function makePlayerTag() {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  return 'p' + Array.from(bytes, (b) => (b % 36).toString(36)).join('');
}

/**
 * A data file of our own (data/net.json, data/files.json), or null when it cannot be read.
 * @param {string} name
 * @returns {Promise<any>}
 */
async function fetchData(name) {
  try {
    const r = await fetch(new URL('./data/' + name, import.meta.url));
    return r.ok ? await r.json() : null;
  } catch (err) {
    return null;
  }
}

/**
 * Runs one view's redraw; a view that throws is reported and the others still draw, so one broken
 * view can never freeze the whole screen.
 * @param {() => void} fn
 * @returns {void}
 */
function safely(fn) {
  try {
    fn();
  } catch (err) {
    console.error('A view could not redraw:', err);
  }
}

/** @returns {Promise<void>} */
async function boot() {
  const root = document.getElementById('game');
  if (!root) return;

  // ?mute=1 in the address keeps this visit silent from the first moment (build rule 12).
  // It is not saved, so a normal visit afterwards uses the saved setting again.
  const mutedByAddress = new URLSearchParams(location.search).get('mute') === '1';
  const settings = loadSettings();
  const ui = createUiState();

  // The look: the default theme file is applied to the page before anything is drawn. If the file
  // cannot be read, the copy of it in view/style.css still draws the page.
  const themes = createThemes(await fetchData('themes/default.json'));
  themes.apply(null);
  const themeDrift = themes.check();
  if (themeDrift.length) console.warn('Theme: view/style.css and data/themes/default.json differ in ' + themeDrift.length + ' value(s). GAME.debug.theme.check() lists them.');

  root.replaceChildren();
  const title = createTitleScreen(root, { name: GAME_NAME, playtest: PLAYTEST, date: PLAYTEST_DATE });
  const offInfo = /** @type {any} */ ({ status: 'off', muted: mutedByAddress || settings.muted, error: '' });
  title.update({ mutedByAddress, engine: offInfo, ready: false });

  let data;
  /** @type {any} */ let netTiming = null;
  /** @type {any} */ let filesConfig = null;
  /** @type {any} */ let layoutsConfig = null;
  // The hint bar's words (item 59). Without the file the bar stays empty; nothing else needs it.
  /** @type {any} */ let hintsFile = null;
  // Batch 6: the key map for the shortcut help screen; the input layer gets the same copy (fetched
  // once; only when this read failed does the input layer try again on its own).
  /** @type {any} */ let keymapFile = null;
  try {
    let wordsFile = null;
    [data, netTiming, filesConfig, layoutsConfig, hintsFile, wordsFile, keymapFile] = await Promise.all([loadData(), fetchData('net.json'), fetchData('files.json'), fetchData('layouts.json'), fetchData('hints.json'), fetchData('words.json'), fetchData('keymap.json')]);
    // Item 78: the room's words and the notes about undo live in data/words.json.
    setWords(wordsFile);
    // The feel numbers of the screens and the app files (data/tuning.json "feel", rule 6).
    setFeel(data.tuning.feel);
    if (!layoutsConfig) throw new Error('data/layouts.json could not be read');
  } catch (err) {
    title.update({ mutedByAddress, engine: offInfo, ready: false, error: err instanceof Error ? err.message : String(err) });
    return;
  }
  const defs = data.defs;
  if (!filesConfig) filesConfig = Object.assign({}, FILES_DEFAULTS);

  const store = createStore({ song: createSong(defs), defs, playerTag: makePlayerTag() });
  const sessionStore = createSessionStore();
  const engine = new Engine({ muted: mutedByAddress || settings.muted, volume: settings.volume, data: data.engine });

  // Songs kept in this browser, and autosave (songFiles.js). Without storage (a private window)
  // the library says so and everything else still works; the player is told once, quietly.
  const library = await openLibrary({ playtest: PLAYTEST, config: filesConfig });
  ui.save = { available: library.available, dirty: false, lastSavedAt: 0 };
  ui.library = { list: [], available: library.available, loading: false };
  ui.playerName = settings.playerName;
  // Item 74: Compact is this player's own look, kept on this PC.
  ui.compact = settings.compact !== false;
  ui.previewOn = settings.preview !== false;
  // Batch 2 (item 22 H): follow the play marker, this player's own, kept on this PC.
  ui.follow = settings.follow !== false;
  // Item 94: the Browser's folded sections, this player's own, kept on this PC.
  ui.browserFolded = settings.browserFolded.slice();
  // Item 151: the order of its sections, as this player dragged them (the first order when none).
  ui.browserOrder = browserOrderOf(settings.browserOrder);
  // Item 144: the kinds of Drum hits this player opened.
  ui.drumKindsOpen = settings.browserKindsOpen.slice();
  // Batch 3 (items 22 A, C): the snaps and the new note length this player starts with.
  applyPrefs(ui, settings);
  const autosave = createAutosave({
    library, store, id: '', config: filesConfig,
    onStatus: (st) => {
      ui.save = { available: st.available, dirty: st.dirty, lastSavedAt: st.lastSavedAt };
      redraw('top');
    },
  });
  // The song open now is saved right before any whole new song replaces it: one opened here, or
  // the host's song arriving when this player joins a room (net/room.js calls store.replace).
  const replaceSong = store.replace;
  store.replace = (song) => { autosave.flush(); replaceSong(song); };
  // Marked as not saved the moment something changes (the save follows a moment later).
  store.subscribe(() => { if (ui.save.available && !ui.save.dirty) { ui.save = Object.assign({}, ui.save, { dirty: true }); redraw('top'); } });
  // Leaving the page (closing the tab, reloading): save what is not saved yet.
  window.addEventListener('pagehide', () => { autosave.flush(); });
  // Switching away (another tab, the phone's home screen) may be the last chance before the page is
  // thrown away: save then too.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') autosave.flush(); });
  // Continue: the song open last time, by its name.
  if (settings.lastSongId && library.available) {
    const entry = (await library.list()).find((e) => e.id === settings.lastSongId);
    ui.lastSongName = entry ? (entry.name || 'Untitled') : '';
    if (!entry) settings.lastSongId = '';
  }

  // ---- stage 4a: players' own sounds, kept beside the songs (soundShelf.js; IndexedDB).
  const shelf = await openShelf();
  // ---- end stage 4a

  // The floating windows: the manager keeps where each one is in ui.win (windows.js); the
  // workspace draws them. The size class of the browser window picks which remembered layout is used.
  ui.room = { w: window.innerWidth, h: window.innerHeight };
  // Item 64: phone mode, decided once (a small touch screen, or ?phone=1): one window at a time with
  // the phone bar at the foot. The page's root carries the mark, so view/phone.css can follow it.
  ui.phone = phoneMode(window, layoutsConfig.phone);
  document.documentElement.classList.toggle('is-phone', ui.phone);
  // An instrument window takes the smallest and preferred size of the kind of instrument it shows.
  const windows = createWindowManager({ config: layoutsConfig, state: ui.win, kindOf: (id) => (store.song.tracks[id] ? store.song.tracks[id].kind : '') });
  ui.win.cls = sizeClass(layoutsConfig, ui.room);

  const workspace = createWorkspace({
    defs, lfoSyncBeats: (data.tuning.engine && data.tuning.engine.lfoSyncBeats) || [],
    tuning: data.tuning.engine,
    name: GAME_NAME, playtest: PLAYTEST, date: PLAYTEST_DATE,
    windows: layoutsConfig, hints: hintsFile, keymap: keymapFile, phone: ui.phone,
  });
  workspace.el.hidden = true;
  root.append(workspace.el);
  // Item 119: the scope behind the windows reads the music's left and right from the engine; the
  // engine listens only while this player has it on.
  workspace.scope.source = { read: (l, r) => engine.scopeRead(l, r) };
  engine.scopeListen(!!settings.scope);

  // ---- redrawing: app.js says what changed, the views are updated once a frame ----
  const dirty = { kinds: new Set(), params: new Set(), rows: new Set() };
  let frameAsked = false;

  /**
   * @param {string} kind
   * @param {string} [arg]
   * @returns {void}
   */
  function redraw(kind, arg) {
    // Item 78: this player's solos changed: the sound thread hears them at once.
    if (kind === 'solo') { soloToEngine(); return; }
    if (kind === 'param' && arg) dirty.params.add(arg);
    else if (kind === 'row' && arg) dirty.rows.add(arg);
    else dirty.kinds.add(kind);
    askFrame();
  }

  /**
   * Asks for one redraw at the next screen frame. A timer backs the frame up: browsers hold frames
   * back in a hidden or covered window, and the screen should still catch up there.
   * @returns {void}
   */
  function askFrame() {
    if (frameAsked) return;
    frameAsked = true;
    requestAnimationFrame(frame);
    setTimeout(() => frame(performance.now()), 120);
  }

  /** @returns {import('./view/topBar.js').BarStatus} */
  function barStatus() {
    return {
      playing: sessionStore.session.playing, canUndo: store.canUndo(), canRedo: store.canRedo(),
      muted: settings.muted, mutedByAddress, volume: settings.volume, engine: engine.info().status, engineError: engine.info().error,
      metronome: !!settings.metronome, scope: !!settings.scope, countIn: settings.countIn || 0, recSnap: !!settings.recSnap,
      loop: !!sessionStore.session.loop && sessionStore.session.loop.on,
      snapLabel: snapLabel(ui.roll && ui.roll.snap > 1 ? ui.roll.snap : 24),
    };
  }

  let shownScreen = '';
  let storageNoted = false;
  /**
   * Redraws what was asked since the last frame. The list is cleared even when a view throws.
   * @returns {void}
   */
  function flush() {
    try {
      flushViews();
    } catch (err) {
      console.error('The screen could not redraw:', err);
    } finally {
      dirty.kinds.clear();
      dirty.params.clear();
      dirty.rows.clear();
    }
  }

  /** @returns {void} */
  function flushViews() {
    const k = dirty.kinds;
    // Item 58: the knobs and faders automation moves show where it holds them (a copy that shares
    // everything else with the song; the song itself is never changed by it).
    const song = shownSong(soloSong(store.song, ui), ui.autoShown);
    if (ui.room.w !== window.innerWidth || ui.room.h !== window.innerHeight) {
      ui.room = { w: window.innerWidth, h: window.innerHeight };
      // The size class follows the browser window only outside the workspace; in it a live resize
      // only scales the windows and keeps them on the desk (appWindows.js roomChanged).
      app.windows.roomChanged();
      // The desk follows the browser window: read its size now, so the windows are right in this
      // same redraw (the desk also says so itself, a frame later, when it is on screen).
      if (ui.screen === 'work' && shownScreen === 'work') app.windows.deskResized(workspace.deskSize(ui));
      k.add('all');
    }
    if (ui.screen !== shownScreen) {
      shownScreen = ui.screen;
      title.el.hidden = ui.screen !== 'title';
      workspace.el.hidden = ui.screen !== 'work';
      document.body.classList.toggle('is-working', ui.screen === 'work');
      // The workspace has just come on screen: now the desk has a size, and the layout that
      // waited for it is applied before the first picture.
      if (ui.screen === 'work') app.windows.deskResized(workspace.deskSize(ui));
      k.add('all');
      if (ui.screen === 'work' && !library.available && !storageNoted) {
        storageNoted = true;
        app.say('Songs cannot be kept in this browser (private window or storage blocked). Use Song ▸ Save to a file to keep your work.', false);
      }
    }
    if (ui.screen === 'title' || k.has('title')) {
      // Trying to join (or host): the room's words. Otherwise the last thing online play had to say
      // (a failed try), kept until the next try.
      const o = ui.online;
      const trying = !!o && o.role !== 'none' && o.phase !== 'failed';
      const note = ui.onlineNote;
      safely(() => title.update({
        mutedByAddress, engine: engine.info(), ready: true, lastSong: ui.lastSongName,
        playerName: ui.playerName, joinCode: ui.joinCode,
        online: trying ? roomWords(o, PLAYTEST) : note ? note.text : '',
        onlineError: !trying && !!note && note.error,
        ui, maxSoundSeconds: defs.limits.maxSoundSeconds,
      }));
    }
    if (ui.screen === 'work') {
      const w = workspace;
      // Item 116: the sound thread reports the in and out levels of the effects with an open
      // window (nothing is sent while the list stays the same). An effect added, removed or moved
      // (also a friend's edit, also undo) redraws 'fx' or 'mixer': the list is built again then too.
      if (k.has('all') || k.has('layout') || k.has('inst') || k.has('fx') || k.has('mixer')) {
        const open = windows.fx.ids().filter((id) => windows.isShown(id)).map((id) => windows.fx.fxOf(id)).filter((f) => !!f);
        // Item 134 B6: a shown instrument window on its Effects page meters every effect of its track.
        const su = /** @type {any} */ (ui).synthUi;
        if (su && su.page === 'fx') {
          for (const winId of windows.inst.ids()) {
            if (!windows.isShown(winId)) continue;
            const t = song.tracks[windows.inst.trackOf(winId)];
            if (t && t.effects) for (const fx of t.effects) if (fx && fx.id && !open.includes(fx.id)) open.push(fx.id);
          }
        }
        safely(() => engine.watchFx(open));
      }
      if (k.has('all')) {
        safely(() => w.update(song, ui, barStatus(), sessionStore.session));
      } else {
        if (k.has('top')) safely(() => w.top(song, ui, barStatus()));
        if (k.has('tracks')) safely(() => w.tracks(song, ui));
        else for (const id of dirty.rows) safely(() => w.row(song, ui, id));
        if (k.has('layout')) safely(() => w.layout(song, ui, sessionStore.session));
        if (k.has('browser')) safely(() => w.browser(song, ui));
        if (k.has('panes') || k.has('seq')) safely(() => w.seq(song, ui));
        else if (k.has('seqHover')) safely(() => w.seqHover(ui));
        if (k.has('panes') || k.has('roll')) safely(() => w.roll(song, ui));
        else if (k.has('rollHover')) safely(() => w.rollHover(ui));
        if (k.has('panes') || k.has('playlist')) safely(() => w.playlist(song, ui, sessionStore.session));
        else if (k.has('playlistHover')) safely(() => w.playlistHover(ui));
        // Item 58: the Automation window.
        if (k.has('panes') || k.has('auto')) safely(() => w.auto(song, ui));
        else if (k.has('autoHover')) safely(() => w.autoHover(ui));
        if (k.has('inst')) safely(() => w.inst.update(song, ui));
        else {
          if (k.has('header')) safely(() => w.inst.header(song, ui));
          for (const id of dirty.params) safely(() => w.inst.param(song, ui, id));
          if (k.has('mods') || k.has('drag')) safely(() => w.inst.mods(song, ui));
          if (k.has('lfos')) safely(() => w.inst.lfos(song, ui));
          if (k.has('tables')) safely(() => w.inst.tables(song, ui));
        }
        if (k.has('piano')) safely(() => w.piano(ui));
        if (k.has('ghost') || k.has('drag')) safely(() => w.ghost(ui));
        if (k.has('fx')) safely(() => w.fx(song, ui));
        else if (k.has('mixer')) safely(() => w.mixer(song, ui));
        if (k.has('toast')) safely(() => w.toast(ui));
        if (k.has('presence') || k.has('panes') || k.has('roll') || k.has('playlist') || k.has('seq') || k.has('layout')) safely(() => w.presence(ui));
      }
      // The hint bar follows the pointer and the control being moved, so it is asked every redraw
      // (it changes the page only when what it says changed).
      safely(() => w.hint(song, ui));
    }
  }

  // ---- meters at screen rate: only when a new one came in ----
  /** @type {Meter|null} */
  let lastMeter = null;
  let meterNew = false;
  engine.onMeter = (m) => {
    lastMeter = m;
    meterNew = true;
    if (Array.isArray(m.master)) workspace.scope.heard(Math.max(m.master[0] || 0, m.master[1] || 0));
    autoMoved(Array.isArray(m.auto) ? m.auto : []);
    askFrame();
  };
  /** @type {any[]|null} what GAME.debug.autoShow staged in place of the sound thread's report */
  let autoStaged = null;

  /**
   * Item 58: the controls automation holds now (from the sound thread's meter). When one comes,
   * goes or changes value, the screens are asked to draw the controls of that kind again.
   * @param {{kind: string, id: string, sub: string, param: string, value: number}[]} list
   * @param {boolean} [staged]   from GAME.debug.autoShow
   * @returns {void}
   */
  function autoMoved(list, staged) {
    if (autoStaged && !staged) return;
    const before = new Map(ui.autoShown.map((a) => [autoKey(a.target), a.value]));
    const now = list.map((a) => ({ target: /** @type {any} */ ({ kind: a.kind, id: a.id, sub: a.sub, param: a.param }), value: a.value }));
    /** @type {Set<string>} */
    const seen = new Set();
    /** @type {any[]} */
    const changed = [];
    for (const a of now) {
      const key = autoKey(a.target);
      seen.add(key);
      if (before.get(key) !== a.value) changed.push(a.target);
    }
    for (const a of ui.autoShown) if (!seen.has(autoKey(a.target))) changed.push(a.target);
    if (!changed.length) return;
    ui.autoShown = now;
    for (const t of changed) {
      if (t.kind === 'param') {
        redraw('param', t.param);
        const tr = store.song.tracks[t.id];
        if (tr && tr.kind === 'drums') redraw('inst');
      } else if (t.kind === 'track') redraw('row', t.id);
      else if (t.kind === 'fx') redraw('fx');
      else redraw('mixer');
    }
  }
  /** What this player's solos last sent to the sound thread (item 78). */
  let soloSent = { tracks: new Set(), mixer: new Set() };
  let engineWas = '';
  engine.onChange = () => {
    redraw('title');
    redraw('top');
    // Item 78: the sound thread just started from the song (every solo off): this player's solos go on.
    const now = engine.state.status;
    if (now === 'running' && engineWas !== 'running') { soloSent = { tracks: new Set(), mixer: new Set() }; soloToEngine(); }
    engineWas = now;
  };

  /**
   * @param {number} now
   * @returns {void}
   */
  function frame(now) {
    // The frame and its backup timer both call this; only the first one does the work.
    if (!frameAsked) return;
    frameAsked = false;
    flush();
    if (meterNew && lastMeter && ui.screen === 'work') {
      meterNew = false;
      const m = lastMeter;
      // Batch 2 (item 22 H): the Playlist and the Piano roll turn their page to follow the marker,
      // drawn before the markers are placed.
      let paged = false;
      safely(() => { paged = app.follow(m); });
      if (paged) flush();
      safely(() => workspace.meter(m, store.song, ui, now, sessionStore.session.fromStep));
    }
  }

  // ---- the parts listen to the stores ----
  const app = createApp({
    defs, store, sessionStore, engine, ui, settings, saveSettings, mutedByAddress, redraw,
    position: () => (lastMeter ? lastMeter.step : 0),
    library, autosave, filesConfig, netTiming, version: PLAYTEST,
    sessionPosition: () => sessionPosition,
    windows,
    sounds: shelf, // stage 4a
    words: hintsFile && hintsFile.screen ? hintsFile.screen : {}, // batch 3
  });
  // ---- stage 4a/4b: loading sounds, the setting "take sounds from friends", the engine's hook-up and
  // the screens' marks (appSounds.js, made by app.js with the shelf).
  const sounds = app.sounds;
  // ---- end stage 4a
  // The desk tells its size (the browser window, the column beside it): windows stay on it.
  app.windows.setMeasure((u) => workspace.deskSize(u));
  workspace.onDesk((area) => { if (app.windows.deskResized(area)) redraw('all'); });
  // The layout is kept a moment after every change; leaving the page keeps it at once.
  window.addEventListener('pagehide', () => { app.windows.flush(); app.goodbye(); });
  store.subscribe((edit, meta) => {
    if (!edit || meta.replace) engine.replaceSong(store.song);
    else engine.applyEdit(edit);
    app.afterEdit(edit, meta);
    // The sound thread's copy of the song got the song's solos (all off) back: this player's go on again.
    if (!edit || meta.replace || bringsTracks(edit)) soloToEngine();
  });

  /**
   * Item 78: solo is each player's own, never in the song. The sound thread still reads it from its
   * copy of the song: this player's solos are put there (and only there) as solo edits, never through
   * the store, so they are never sent, saved or undone. Exporting a WAV renders the song: no solos.
   * @returns {void}
   */
  function soloToEngine() {
    const song = store.song;
    for (const id of song.trackOrder) {
      const on = ui.solo.tracks.has(id);
      if (on || soloSent.tracks.has(id)) engine.applyEdit({ op: 'trackSet', trackId: id, key: 'solo', value: on });
    }
    for (let n = 1; n < song.mixer.length; n++) {
      const on = ui.solo.mixer.has(n);
      if (on || soloSent.mixer.has(n)) engine.applyEdit({ op: 'mixSet', mixer: n, key: 'solo', value: on });
    }
    soloSent = { tracks: new Set(ui.solo.tracks), mixer: new Set(ui.solo.mixer) };
  }

  /**
   * Whether an edit brings an instrument into the song (its solo starts off in the sound thread's copy).
   * @param {any} edit
   * @returns {boolean}
   */
  function bringsTracks(edit) {
    if (!edit) return false;
    if (edit.op === 'trackAdd' || edit.op === 'trackRestore') return true;
    return edit.op === 'batch' && Array.isArray(edit.edits) && edit.edits.some(bringsTracks);
  }
  // Play, stop, launch, seek and loop reach the engine only through the session store.
  /** The host's play position that came with the last whole session (a join), or undefined. */
  /** @type {number|undefined} */
  let sessionPosition;
  sessionStore.subscribe((op, meta) => {
    if (op) {
      engine.applySession(op);
      // Stop is a panic too: no note may keep sounding after it (local or a friend's).
      if (op.op === 'stop' && typeof engine.allNotesOff === 'function') engine.allNotesOff();
    } else if (meta && meta.replace) {
      // A whole session (a friend joining gets the host's), with where the host's play head is now.
      const pos = /** @type {any} */ (meta).position;
      sessionPosition = typeof pos === 'number' && Number.isFinite(pos) ? pos : undefined;
      engine.replaceSession(sessionStore.session, sessionPosition);
    }
    // A pattern started (or switched) anywhere in the room: the step its first pass is lined up to
    // (the sequencer's marker counts from it). It can be before the play start, when Play starts
    // part way into the pattern.
    const now = sessionStore.session;
    const whole = !op && !!meta && meta.replace === true;
    if ((whole || (op && ((op.op === 'play' && op.mode === 'pattern') || op.op === 'pick'))) && now.patternId !== '') ui.patternStart = now.patternAt;
    if (op && op.op === 'play') ui.playingMode = op.mode === 'song' ? 'song' : 'pattern';
    if (!sessionStore.session.playing) ui.playingMode = '';
    else if (!ui.playingMode) ui.playingMode = sessionStore.session.mode === 'song' ? 'song' : 'pattern';
    redraw('top');
    redraw('playlist');
  });

  /** The newest actions, for checks (GAME.debug.lastActions). */
  /** @type {any[]} */
  const recent = [];
  const input = startInput(root, (type, action) => {
    recent.push(action || { type });
    if (recent.length > 60) recent.shift();
    const focus = ui.focus;
    app.handle(type, action);
    // The picked blocks of the playlist show whether the keys act on them (the pane the player
    // works in), so it is drawn again when that changes.
    if (ui.focus !== focus && (focus === 'playlist' || ui.focus === 'playlist')) redraw('playlist');
  }, { prefs: () => /** @type {any} */ (settings), tuning: data.tuning.input, keymap: keymapFile });
  for (const s of workspace.surfaces) input.registerSurface(s);
  // Item 57 B: the MIDI keyboard picked in Settings plays (asked of the browser only when one was picked).
  app.setMidi(input.midi);
  // An instrument window is built the first time it opens: its drawing surfaces come then.
  workspace.onSurface = (s) => { input.registerSurface(s); };
  input.ready.then(() => {
    ui.pcKeys = input.pcKeys();
    // Batch 3 (item 22 A): the octave kept in Settings goes on the PC piano.
    app.setPiano(input.setOctave);
  });

  // The browser window's size decides the size class of the layouts (windows.js). Reading the size
  // is not reading a device, so it lives here in the glue; every redraw checks it too.
  window.addEventListener('resize', () => redraw('all'));

  redraw('title');
  // A theme applied later (GAME.debug.theme, a theme picker one day): every screen draws again,
  // so sizes that come from the theme are worked out afresh.
  themes.onChange = () => { redraw('title'); redraw('all'); workspace.scope.redrawGrid(); };

  // Debug helpers live on window.GAME.debug and nowhere else.
  /** @type {any} */ (window).GAME = {
    debug: {
      /** @returns {Object} everything worth knowing at a glance */
      info: () => ({ game: GAME_NAME, playtest: PLAYTEST, date: PLAYTEST_DATE, mutedByAddress, engine: engine.info(), screen: ui.screen, tracks: store.song.trackOrder.length, phone: ui.phone }),
      /** Item 64: the phone bar's latched Shift / Ctrl / Alt, as the input layer holds them. */
      sticky: () => Object.assign({}, input.sticky.on),
      /**
       * The hint bar (item 59, view/hintBar.js). hints.now() is what it says now; hints.about(el)
       * what it would say with the pointer over that element; hints.audit() every control, button
       * and hinted element on screen with what it says (those it says nothing about first).
       */
      hints: {
        now: () => workspace.hintBar.resolve(shownSong(soloSong(store.song, ui), ui.autoShown), ui),
        /** @param {Element} el */
        about: (el) => workspace.hintBar.resolve(shownSong(soloSong(store.song, ui), ui.autoShown), ui, workspace.hintBar.hoverOf(el)),
        /** @param {Element} [root] */
        audit: (root) => workspace.hintBar.audit(shownSong(soloSong(store.song, ui), ui.autoShown), ui, root),
        file: () => workspace.hintBar.file,
      },
      /** Batch 3: My sounds (the player's own presets): the list, and read it again from storage. */
      mine: { list: () => app.mine.list(), reload: () => app.mine.reload() },
      /** @returns {number} loudest sample going to the speakers right now (0 when muted) */
      outputPeakNow: () => engine.outputPeakNow(),
      /** @returns {import('./engine/engine.js').EngineInfo} */
      engine: () => engine.info(),
      /** @returns {Meter|null} the newest meter from the sound thread */
      meter: () => lastMeter,
      /**
       * Item 119: the scope behind the windows. test([2, 3]) draws a test figure (two sines in that
       * ratio) in place of the music, test(null) ends it; stats() says how long a drawing takes (ms).
       */
      scope: {
        test: (/** @type {number[]|null} */ ratio) => workspace.scope.test(ratio),
        stats: () => workspace.scope.stats(),
      },
      /**
       * Draws a meter at once as if the sound thread had sent it: the newest real one with these
       * fields over it (test pages and pictures: the master's limiter sign lit, levels on the
       * strips). The next real meter replaces it; nothing is kept.
       * @param {Object} fields   e.g. { limit: 0.7, mixL: [...], mixR: [...] }
       * @returns {void}
       */
      meterShow: (fields) => {
        const m = /** @type {Meter} */ (Object.assign({}, lastMeter || {}, fields));
        if (ui.screen === 'work') safely(() => workspace.meter(m, store.song, ui, performance.now(), sessionStore.session.fromStep));
      },
      /**
       * Item 58: shows controls as if automation held them (the meter's `auto` list), until called
       * with null; meanwhile the sound thread's own reports are not shown. For checks and pictures.
       * @param {{kind: string, id: string, sub: string, param: string, value: number}[]|null} list
       * @returns {void}
       */
      autoShow: (list) => {
        autoStaged = Array.isArray(list) ? list : null;
        autoMoved(autoStaged || (lastMeter && Array.isArray(lastMeter.auto) ? lastMeter.auto : []), true);
      },
      /** @returns {string} the audio context's state ('running', 'suspended'...), or 'none' */
      audioState: () => (engine.context ? engine.context.state : 'none'),
      store,
      sessionStore,
      /** @returns {import('./song/song.js').Song} */
      song: () => store.song,
      /** @returns {string} the song's fingerprint (equal on every PC in a room) */
      hash: () => hashSong(store.song),
      library,
      autosave,
      /** @returns {any} the online room, once one was made */
      room: () => app.room(),
      /** @returns {import('./uiState.js').UiState} */
      ui: () => ui,
      defs: () => defs,
      /**
       * Sends an action as if the player did it, e.g. debug.act('trackAdd', { kind: 'drums' }).
       * @param {string} type
       * @param {Object} [fields]
       * @returns {void}
       */
      act: (type, fields) => app.handle(type, Object.assign({ type }, fields || {})),
      /**
       * @returns {boolean} true when every change asked for has been drawn (no redraw is waiting
       *   for the next frame). Checks wait on this before they click on a canvas that must show
       *   what just changed, instead of sleeping a fixed time (a hidden window draws rarely).
       */
      drawn: () => !frameAsked,
      /**
       * The sampler and the sound bank (stage 3a), until the sampler has its own window.
       * addSampler(soundId?) adds a sampler (picked), optionally on a built-in sound; sound(id) gives
       * a built-in sound's samples ({ rate, peak, hash, channels }); setSound(trackId, id) and
       * padSound(trackId, padId, id or '') are the edits; sounds() lists the built-in sounds.
       */
      sampler: {
        /** @param {string} [soundId] @returns {string} the new track's id ('' when there was no room) */
        addSampler: (soundId) => {
          const before = new Set(store.song.trackOrder);
          app.handle('trackAdd', { type: 'trackAdd', kind: 'sampler' });
          const id = store.song.trackOrder.find((t) => !before.has(t)) || '';
          if (id && soundId) store.request({ op: 'trackSet', trackId: id, key: 'sound', value: { kind: 'builtin', id: soundId } });
          return id;
        },
        /** @param {string} trackId @param {string} soundId @returns {boolean} */
        setSound: (trackId, soundId) => store.request({ op: 'trackSet', trackId, key: 'sound', value: soundId ? { kind: 'builtin', id: soundId } : null }),
        /** @param {string} trackId @param {string} padId @param {string} soundId @returns {boolean} */
        padSound: (trackId, padId, soundId) => store.request({ op: 'padSound', trackId, pad: padId, sound: soundId ? { kind: 'builtin', id: soundId } : null }),
        /** @returns {{id: string, name: string, group: string}[]} */
        sounds: () => defs.sounds.list.map((s) => ({ id: s.id, name: s.name, group: s.group })),
        /** @param {string} id */
        sound: (id) => engine.getSound(defs, id),
      },
      // ---- stage 4a
      /**
       * Players' own sounds (song format 7), until stage 4b has the screens. Every call is what a
       * screen will do:
       *   load(channels, rate, name)  numbers -1..1, one array per channel -> Promise<LoadResult>
       *   loadFile(file)              a File -> Promise<LoadResult> (refusal: the sentence to show)
       *   list()                      every sound of the song and how it stands here (SoundState[])
       *   status()                    { accept, shared, inRoom, kept, transfers }
       *   accept('yes' | 'no' | '')   the setting "take sounds from friends" ('' = not answered)
       *   remove(id) -> '' or why not; rename(id, name)
       *   use(trackId, id)            a sampler plays this loaded sound; pad(trackId, padId, id) a kit pad
       *   shelf                       soundShelf.js itself
       */
      sounds: {
        load: (/** @type {number[][]} */ channels, /** @type {number} */ rate, /** @type {string} */ name) => sounds.loadSamples(channels, rate, name),
        loadFile: (/** @type {File} */ file) => sounds.loadFile(file),
        list: () => sounds.states(),
        status: () => sounds.status(),
        accept: (/** @type {''|'yes'|'no'} */ answer) => sounds.setAccept(answer),
        remove: (/** @type {string} */ id) => sounds.remove(id),
        rename: (/** @type {string} */ id, /** @type {string} */ name) => sounds.rename(id, name),
        use: (/** @type {string} */ trackId, /** @type {string} */ id) => store.request({ op: 'trackSet', trackId, key: 'sound', value: { kind: 'file', id } }),
        pad: (/** @type {string} */ trackId, /** @type {string} */ padId, /** @type {string} */ id) => store.request({ op: 'padSound', trackId, pad: padId, sound: { kind: 'file', id } }),
        shelf,
        actions: sounds,
      },
      // ---- end stage 4a
      /**
       * @param {number} [n]
       * @returns {any[]} the newest actions from the input layer (newest last)
       */
      lastActions: (n) => recent.slice(-(n || 20)),
      input,
      /**
       * The floating windows, for checks. list() gives every window back to front; place(id, {x, y,
       * w, h}) puts one somewhere (CSS px on the desk); show, hide, front, toggle and max do what
       * their names say; layout(id) switches to a built-in layout ('default', 'beat', ...) or
       * 'own:<name>'; instrument(trackId) opens a track's instrument; state() is the raw state
       * (uiState.win); manager is the window manager itself (windows.js).
       */
      windows: {
        list: () => windows.list(),
        state: () => ui.win,
        manager: windows,
        /** @param {string} id @param {{x?: number, y?: number, w?: number, h?: number}} rect */
        place: (id, rect) => { windows.show(id); windows.place(id, rect); app.windows.sync(); redraw('all'); return windows.get(id); },
        /** @param {string} id */
        show: (id) => { app.windows.show(id); },
        /** @param {string} id */
        hide: (id) => { windows.hide(id); app.windows.sync(); redraw('all'); },
        /** @param {string} id */
        front: (id) => { app.handle('winFront', { type: 'winFront', id }); },
        /** @param {string} id */
        toggle: (id) => { app.handle('paneToggle', { type: 'paneToggle', id }); },
        /** @param {string} id */
        max: (id) => { app.handle('winMax', { type: 'winMax', id }); },
        /** @param {string} id */
        layout: (id) => { app.handle('layoutApply', { type: 'layoutApply', id }); },
        /** @param {string} trackId */
        instrument: (trackId) => { app.windows.openInstrument(trackId); },
      },
      /**
       * The look (view/theme.js, view/THEMES.md). theme.apply({ values: { accent: '#4cc2b2' } })
       * tries a theme, theme.set('accent', '#4cc2b2') one value, theme.reset() goes back to the
       * default, theme.names() lists every value with what it colours, theme.check() compares
       * the default file with its copy in view/style.css.
       */
      theme: themes,
    },
  };
}

boot();
