// Where the game starts. It joins the parts: settings, the data, the song store, the session store,
// the sound engine, the input layer, app.js and the screens. Each part does one job (build rule 3);
// this file only passes things between them and decides when to redraw.
//
//   input -> app.handle(action) -> store.request(edit) -> store listeners:
//            engine.applyEdit(edit), app.afterEdit(edit) -> redraw(kind) -> the views, once a frame
import { GAME_NAME, PLAYTEST, PLAYTEST_DATE } from './version.js';
import { loadSettings, saveSettings } from './save.js';
import { loadData } from './dataLoader.js';
import { createSong } from './song/song.js';
import { hashSong } from './song/hash.js';
import { createStore } from './song/store.js';
import { createSessionStore } from './song/sessionStore.js';
import { Engine } from './engine/engine.js';
import { startInput } from './input/input.js';
import { createTitleScreen } from './view/titleScreen.js';
import { createWorkspace } from './view/workspace.js';
import { createUiState, fitPanes } from './uiState.js';
import { createApp } from './app.js';
import { openLibrary, createAutosave, FILES_DEFAULTS } from './songFiles.js';
import { roomWords } from './view/dialogs.js';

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
 * Brings the sound thread's copy of the session in line with a whole new session (a friend who
 * joins gets the host's): stop, the loop, every launched clip, then play where it plays.
 * @param {import('./engine/engine.js').Engine} engine
 * @param {import('./song/session.js').Session} s
 * @returns {void}
 */
function sessionToEngine(engine, s) {
  engine.applySession({ op: 'stop' });
  engine.applySession({ op: 'loopSet', on: s.loop.on, startStep: s.loop.startStep, endStep: s.loop.endStep });
  engine.applySession({ op: 'seek', step: s.fromStep });
  for (const id of Object.keys(s.launched)) engine.applySession({ op: 'launch', trackId: id, patternId: s.launched[id].patternId, atStep: s.launched[id].atStep });
  if (s.playing) engine.applySession({ op: 'play', mode: s.mode, fromStep: s.fromStep });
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

  root.replaceChildren();
  const title = createTitleScreen(root, { name: GAME_NAME, playtest: PLAYTEST, date: PLAYTEST_DATE });
  const offInfo = /** @type {any} */ ({ status: 'off', muted: mutedByAddress || settings.muted, error: '' });
  title.update({ mutedByAddress, engine: offInfo, ready: false });

  let data;
  /** @type {any} */ let netTiming = null;
  /** @type {any} */ let filesConfig = null;
  try {
    [data, netTiming, filesConfig] = await Promise.all([loadData(), fetchData('net.json'), fetchData('files.json')]);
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
  const autosave = createAutosave({
    library, store, id: '', config: filesConfig,
    onStatus: (st) => {
      ui.save = { available: st.available, dirty: st.dirty, lastSavedAt: st.lastSavedAt };
      redraw('top');
    },
  });
  // Marked as not saved the moment something changes (the save follows a moment later).
  store.subscribe(() => { if (ui.save.available && !ui.save.dirty) { ui.save = Object.assign({}, ui.save, { dirty: true }); redraw('top'); } });
  // Leaving the page (closing the tab, reloading): save what is not saved yet.
  window.addEventListener('pagehide', () => { autosave.flush(); });
  // Continue: the song open last time, by its name.
  if (settings.lastSongId && library.available) {
    const entry = (await library.list()).find((e) => e.id === settings.lastSongId);
    ui.lastSongName = entry ? (entry.name || 'Untitled') : '';
    if (!entry) settings.lastSongId = '';
  }

  const workspace = createWorkspace({
    defs, lfoSyncBeats: (data.tuning.engine && data.tuning.engine.lfoSyncBeats) || [],
    name: GAME_NAME, playtest: PLAYTEST, date: PLAYTEST_DATE,
  });
  workspace.el.hidden = true;
  root.append(workspace.el);

  // ---- redrawing: app.js says what changed, the views are updated once a frame ----
  const dirty = { kinds: new Set(), params: new Set(), rows: new Set() };
  let frameAsked = false;

  /**
   * @param {string} kind
   * @param {string} [arg]
   * @returns {void}
   */
  function redraw(kind, arg) {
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
    };
  }

  let shownScreen = '';
  let storageNoted = false;
  /** @returns {void} */
  function flush() {
    const k = dirty.kinds;
    const song = store.song;
    if (ui.room.w !== window.innerWidth || ui.room.h !== window.innerHeight) {
      ui.room = { w: window.innerWidth, h: window.innerHeight };
      const before = ui.panes.length;
      fitPanes(ui);
      if (ui.panes.length !== before) k.add('all');
    }
    if (ui.screen !== shownScreen) {
      shownScreen = ui.screen;
      title.el.hidden = ui.screen !== 'title';
      workspace.el.hidden = ui.screen !== 'work';
      document.body.classList.toggle('is-working', ui.screen === 'work');
      k.add('all');
      if (ui.screen === 'work' && !library.available && !storageNoted) {
        storageNoted = true;
        app.say('Songs cannot be kept in this browser (private window or storage blocked). Use Song ▸ Save to a file to keep your work.', false);
      }
    }
    if (ui.screen === 'title' || k.has('title')) {
      const o = ui.online;
      const words = o && (o.role !== 'none' || o.reason) ? roomWords(o, PLAYTEST) : '';
      const bad = !!o && ['unreachable', 'notFound', 'full', 'version', 'cannotConnect', 'taken', 'noPeerJs', 'badSong'].includes(o.reason);
      const note = ui.message && ui.message.error ? ui.message.text : '';
      title.update({
        mutedByAddress, engine: engine.info(), ready: true, lastSong: ui.lastSongName,
        playerName: ui.playerName, joinCode: ui.joinCode,
        online: o && o.role === 'host' ? 'Opening your room…' : (words || note), onlineError: bad || (!words && !!note),
      });
    }
    if (ui.screen === 'work') {
      if (k.has('all')) {
        workspace.update(song, ui, barStatus(), sessionStore.session);
      } else {
        if (k.has('top')) workspace.top(song, ui, barStatus());
        if (k.has('tracks')) workspace.tracks(song, ui);
        else for (const id of dirty.rows) workspace.row(song, ui, id);
        if (k.has('layout')) workspace.layout(ui);
        if (k.has('browser')) workspace.browser(song, ui);
        if (k.has('panes') || k.has('seq')) workspace.seq(song, ui);
        if (k.has('panes') || k.has('roll')) workspace.roll(song, ui);
        if (k.has('panes') || k.has('playlist')) workspace.playlist(song, ui, sessionStore.session);
        if (k.has('inst')) workspace.inst.update(song, ui);
        else {
          if (k.has('header')) workspace.inst.header(song, ui);
          for (const id of dirty.params) workspace.inst.param(song, ui, id);
          if (k.has('mods') || k.has('drag')) workspace.inst.mods(song, ui);
          if (k.has('lfos')) workspace.inst.lfos(song, ui);
          if (k.has('tables')) workspace.inst.tables(song, ui);
        }
        if (k.has('piano')) workspace.piano(ui);
        if (k.has('ghost') || k.has('drag')) workspace.ghost(ui);
        if (k.has('fx')) workspace.fx(song, ui);
        else if (k.has('mixer')) workspace.mixer(song, ui);
        if (k.has('clips') || k.has('panes')) workspace.clips(song, ui);
        if (k.has('toast')) workspace.toast(ui);
        if (k.has('presence') || k.has('panes') || k.has('roll') || k.has('playlist') || k.has('seq') || k.has('layout')) workspace.presence(ui);
      }
    }
    k.clear();
    dirty.params.clear();
    dirty.rows.clear();
  }

  // ---- meters at screen rate: only when a new one came in ----
  /** @type {Meter|null} */
  let lastMeter = null;
  let meterNew = false;
  engine.onMeter = (m) => {
    lastMeter = m;
    meterNew = true;
    askFrame();
  };
  engine.onChange = () => { redraw('title'); redraw('top'); };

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
      workspace.meter(lastMeter, store.song, ui, now, sessionStore.session.fromStep);
    }
  }

  // ---- the parts listen to the stores ----
  const app = createApp({
    defs, store, sessionStore, engine, ui, settings, saveSettings, mutedByAddress, redraw,
    position: () => (lastMeter ? lastMeter.step : 0),
    library, autosave, filesConfig, netTiming, version: PLAYTEST,
  });
  store.subscribe((edit, meta) => {
    if (!edit || meta.replace) engine.replaceSong(store.song);
    else engine.applyEdit(edit);
    app.afterEdit(edit, meta);
  });
  // Play, stop, launch, seek and loop reach the engine only through the session store.
  sessionStore.subscribe((op, meta) => {
    if (op) engine.applySession(op);
    else if (meta && meta.replace) sessionToEngine(engine, sessionStore.session);
    redraw('top');
    redraw('playlist');
    redraw('clips');
  });

  /** The newest actions, for checks (GAME.debug.lastActions). */
  /** @type {any[]} */
  const recent = [];
  const input = startInput(root, (type, action) => {
    recent.push(action || { type });
    if (recent.length > 60) recent.shift();
    app.handle(type, action);
  });
  for (const s of workspace.surfaces) input.registerSurface(s);
  input.ready.then(() => { ui.pcBase = input.octave().base; redraw('piano'); });

  // The window's size decides how many panes fit at once (uiState.js fitPanes). Reading the size
  // is not reading a device, so it lives here in the glue; every redraw checks it too.
  window.addEventListener('resize', () => redraw('all'));
  ui.room = { w: window.innerWidth, h: window.innerHeight };

  redraw('title');

  // Debug helpers live on window.GAME.debug and nowhere else.
  /** @type {any} */ (window).GAME = {
    debug: {
      /** @returns {Object} everything worth knowing at a glance */
      info: () => ({ game: GAME_NAME, playtest: PLAYTEST, date: PLAYTEST_DATE, mutedByAddress, engine: engine.info(), screen: ui.screen, tracks: store.song.trackOrder.length }),
      /** @returns {number} loudest sample going to the speakers right now (0 when muted) */
      outputPeakNow: () => engine.outputPeakNow(),
      /** @returns {import('./engine/engine.js').EngineInfo} */
      engine: () => engine.info(),
      /** @returns {Meter|null} the newest meter from the sound thread */
      meter: () => lastMeter,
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
       * @param {number} [n]
       * @returns {any[]} the newest actions from the input layer (newest last)
       */
      lastActions: (n) => recent.slice(-(n || 20)),
      input,
    },
  };
}

boot();
