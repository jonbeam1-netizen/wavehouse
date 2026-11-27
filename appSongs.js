// The part of app.js for whole songs and online play: new song, the browser library (open, remove,
// Continue), song files (save, open), WAV export, the song's name, and the room (host, join, leave,
// presence). Split out of app.js only to keep each file readable; app.js hands its actions here.
//
// Autosave rules (songFiles.js header): flush BEFORE the store gets another song, setId AFTER it,
// and remember the open song with saveLastSongId so Continue can open it on the next visit.
// Online (net/room.js): one transport for the visit; a room is made with this player's name, and
// made again when the name changes while not in a room. Joining: flush, join, and when the host's
// song has arrived (the first time the room says "in"), setId(a new library id), so a friend's
// copy of the song is kept under its own name in this browser and never overwrites one of ours.

import { createSong, createTrack, copyPlain } from './song/song.js';
import { applyEdit } from './song/edits.js';
import { makeDownload, readFile } from './songFiles.js';
import { saveLastSongId, savePlayerName } from './save.js';
import { createTransport } from './net/transport.js';
import { createRoom } from './net/room.js';
import { cleanCode, isCode } from './net/protocol.js';
import { closePopovers, fitPanes, paneRoom } from './uiState.js';
import { startDownload } from './view/download.js';
import { roomWords } from './view/dialogs.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Song} Song */
/** @typedef {import('./uiState.js').UiState} UiState */

/** The sounds a new song starts with: a synth to play and a kit to beat on. */
const START_SYNTH = 'kite-pluck';
const START_KIT = 'punch-box';

/** How long a short note to the player stays (ms). */
const MESSAGE_MS = 6000;

/** Plain words for each reason a song could not be opened (songFiles.js OpenResult.error). */
const OPEN_WORDS = {
  notAFile: 'That file is not a Wavehouse song.',
  newer: 'That song was made with a newer Wavehouse. Open it with the newest page.',
  broken: 'That song file is damaged and could not be opened.',
  tooBig: 'That file is too big to be a song.',
  missing: 'That song is no longer saved in this browser.',
  unavailable: 'Songs cannot be kept in this browser (private window or storage blocked).',
};

/**
 * @typedef {Object} SongDeps
 * @property {any} defs
 * @property {import('./song/store.js').Store} store
 * @property {import('./song/sessionStore.js').SessionStore} sessionStore
 * @property {import('./engine/engine.js').Engine} engine
 * @property {UiState} ui
 * @property {import('./save.js').Settings} settings
 * @property {(kind: string, arg?: string) => void} redraw
 * @property {(id: string) => void} select
 * @property {() => number} position
 * @property {import('./songFiles.js').Library} library
 * @property {import('./songFiles.js').Autosave} autosave
 * @property {Object} filesConfig   data/files.json
 * @property {Object} netTiming     data/net.json
 * @property {string} version       the play-test number
 */

/**
 * @param {SongDeps} deps
 */
export function createSongActions(deps) {
  const { defs, store, sessionStore, engine, ui, settings, redraw, library, autosave } = deps;

  /**
   * A short note to the player, shown for a few seconds.
   * @param {string} text
   * @param {boolean} [error]
   * @returns {void}
   */
  function say(text, error) {
    const at = performance.now();
    ui.message = { text, error: !!error, at };
    redraw('toast');
    setTimeout(() => { if (ui.message && ui.message.at === at) { ui.message = null; redraw('toast'); } }, MESSAGE_MS);
  }

  /** @returns {boolean} true while this player is in a room (hosting or joined) */
  function inRoom() {
    return !!ui.online && ui.online.role !== 'none';
  }

  // ---------------------------------------------------------------- whole songs

  /**
   * Remembers the song open now under a library id: autosave saves there, Continue opens it.
   * @param {string} id
   * @returns {void}
   */
  function adopt(id) {
    autosave.setId(id);
    ui.songId = id;
    settings.lastSongId = id;
    saveLastSongId(id);
  }

  /**
   * The workspace a song opens into: the Playlist and the Sequencer, the browser when it fits,
   * the instrument docked under them in a tall window (else closed: a track's open button or the
   * Instrument toggle shows it), so the first look is the workspace, not only the synth.
   * @returns {void}
   */
  function freshLayout() {
    ui.screen = 'work';
    closePopovers(ui);
    ui.browserOpen = ui.room.w >= 1100;
    ui.panes = ['playlist', 'sequencer'];
    ui.instMode = 'docked';
    ui.instOpen = paneRoom(ui.room) >= 4;
    fitPanes(ui);
  }

  /**
   * Puts a whole song in the store (undo starts empty), saved under `id` from now on.
   * Called from a click, so the sound may start.
   * @param {Song} song
   * @param {string} id
   * @returns {void}
   */
  function openSong(song, id) {
    // The song open now is saved first, so nothing of it is lost.
    autosave.flush();
    if (sessionStore.session.playing) sessionStore.request({ op: 'stop' });
    store.replace(song);
    adopt(id);
    ui.pattern = 0;
    ui.patch = {};
    for (const tid of song.trackOrder) if (song.tracks[tid].kind === 'synth') ui.patch[tid] = { id: '', name: 'Sound', changed: false };
    ui.held.clear();
    ui.presence.clear();
    freshLayout();
    engine.start(defs, store.song, sessionStore.session);
    deps.select(song.trackOrder[0] || '');
    redraw('all');
  }

  /**
   * A track with a built-in sound loaded, added straight into a song being built.
   * @param {Song} song
   * @param {'synth'|'drums'} kind
   * @param {string} soundId
   * @param {number} color
   * @returns {{id: string, name: string, preset: any}}
   */
  function startTrack(song, kind, soundId, color) {
    const list = kind === 'synth' ? defs.presets.synth : defs.presets.drums;
    const preset = list.find((/** @type {any} */ p) => p.id === soundId) || list[0];
    const id = store.newId();
    const name = preset ? preset.name : (kind === 'synth' ? 'Synth 1' : 'Drums 1');
    applyEdit(song, { op: 'trackAdd', track: createTrack(defs, kind, id, name, color) }, defs);
    if (preset) {
      const edit = kind === 'synth'
        ? { op: 'patchLoad', trackId: id, params: copyPlain(preset.params), mods: copyPlain(preset.mods || []), lfos: copyPlain(preset.lfos || []) }
        : { op: 'patchLoad', trackId: id, params: copyPlain(preset.params) };
      applyEdit(song, edit, defs);
    }
    return { id, name, preset };
  }

  /** A new song: one synth track and one drum track with good sounds. @returns {void} */
  function newSong() {
    if (inRoom()) { say('Leave the room first to start another song (the room plays the song that is open).', true); return; }
    const song = createSong(defs);
    const synth = startTrack(song, 'synth', START_SYNTH, 0);
    startTrack(song, 'drums', START_KIT, 3);
    openSong(song, library.newId());
    if (synth.preset) ui.patch[synth.id] = { id: synth.preset.id, name: synth.preset.name, changed: false };
    redraw('all');
  }

  /**
   * Opens a song from the browser library.
   * @param {string} id
   * @returns {Promise<void>}
   */
  async function openFromLibrary(id) {
    if (inRoom()) { say('Leave the room first to open another song.', true); return; }
    const r = await library.load(id, defs);
    if (!r.song) { say(/** @type {any} */ (OPEN_WORDS)[r.error] || 'That song could not be opened.', true); return; }
    openSong(r.song, id);
  }

  /** Lists the songs saved in this browser into the Open dialog. @returns {Promise<void>} */
  async function refreshLibrary() {
    ui.library = { list: ui.library.list, available: library.available, loading: true };
    redraw('top');
    const list = await library.list();
    ui.library = { list, available: library.available, loading: false };
    redraw('top');
  }

  /**
   * @param {string} id
   * @returns {Promise<void>}
   */
  async function removeFromLibrary(id) {
    // The first click asks, the second removes.
    if (ui.confirmRemove !== id) { ui.confirmRemove = id; redraw('top'); return; }
    ui.confirmRemove = '';
    if (id === ui.songId) { say('That song is open now, so it stays. Open another song first to remove it.', true); redraw('top'); return; }
    await library.remove(id);
    if (settings.lastSongId === id) { ui.lastSongName = ''; }
    await refreshLibrary();
  }

  /** Continue: the song open last time. @returns {Promise<void>} */
  async function continueSong() {
    if (!settings.lastSongId) { newSong(); return; }
    await openFromLibrary(settings.lastSongId);
  }

  /** Save to a file: a download of the song. @returns {void} */
  function saveFile() {
    const d = makeDownload(store.song, deps.version);
    startDownload(d.name, d.blob);
    closePopovers(ui);
    say('Saved to your downloads as “' + d.name + '”.');
    redraw('top');
  }

  /**
   * Open a song file the player picked.
   * @param {File|null} file
   * @returns {Promise<void>}
   */
  async function openFile(file) {
    closePopovers(ui);
    redraw('top');
    if (!file) return;
    if (inRoom()) { say('Leave the room first to open another song.', true); return; }
    const r = await readFile(file, defs, deps.filesConfig);
    if (!r.song) { say(/** @type {any} */ (OPEN_WORDS)[r.error] || 'That file could not be opened.', true); return; }
    // A file opened becomes a new song in this browser's library (its own id).
    openSong(r.song, library.newId());
    say('Opened “' + (r.song.name || file.name) + '”.');
  }

  /** Export WAV with the choices in the dialog; it renders silently beside the live sound. @returns {Promise<void>} */
  async function exportWav() {
    if (ui.exporting === 'working') return;
    const s = sessionStore.session;
    const loop = (ui.tabs.wavRange || 'song') === 'loop';
    const bits = ui.tabs.wavBits === '24' ? 24 : 16;
    const sampleRate = ui.tabs.wavRate === '44100' ? 44100 : 48000;
    const placed = Object.keys(store.song.placements).length > 0;
    if (!loop && !placed) { ui.exporting = 'The playlist is empty: put some patterns in it first, or export the loop.'; redraw('top'); return; }
    ui.exporting = 'working';
    redraw('top');
    try {
      // The song is copied, so changes made while it works do not leak in half way.
      const song = copyPlain(store.song);
      const options = loop ? { fromStep: s.loop.startStep, toStep: s.loop.endStep, bits, sampleRate } : { bits, sampleRate };
      const blob = await engine.renderWav(defs, song, options);
      const base = (song.name || 'song').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'song';
      startDownload(base + (loop ? ' (loop)' : '') + '.wav', blob);
      ui.exporting = 'done';
    } catch (err) {
      ui.exporting = 'The export did not work: ' + (err instanceof Error ? err.message : String(err));
    }
    redraw('top');
  }

  // ---------------------------------------------------------------- online

  /** @type {import('./net/transport.js').Transport|null} */
  let transport = null;
  /** @type {import('./net/room.js').Room|null} */
  let room = null;
  let roomName = '';
  /** The song of this join has arrived (so it got its own library id). */
  let joinedSong = false;

  /** @returns {import('./net/room.js').Room} a room with this player's name */
  function ensureRoom() {
    const name = ui.playerName || 'Player';
    if (room && roomName === name) return room;
    if (!transport) transport = createTransport({ version: deps.version, timing: deps.netTiming });
    roomName = name;
    room = createRoom({
      store, sessionStore, defs, version: deps.version, timing: deps.netTiming, transport,
      me: { name }, getPosition: deps.position,
    });
    room.onStatus = onRoomStatus;
    room.onPresence = onPresence;
    room.onNoteFlash = onNoteFlash;
    return room;
  }

  /**
   * The room changed (players, link, a reason).
   * @param {any} s  RoomStatus
   * @returns {void}
   */
  function onRoomStatus(s) {
    const before = ui.online;
    ui.online = s;
    // A friend's song arrived for the first time in this join: keep it under its own id.
    if (s.role === 'guest' && s.link && !joinedSong) {
      joinedSong = true;
      adopt(library.newId());
      if (ui.screen !== 'work') freshLayout();
      engine.start(defs, store.song, sessionStore.session);
      if (!store.song.tracks[ui.selectedTrack]) deps.select(store.song.trackOrder[0] || '');
      redraw('all');
    }
    // Players who left lose their pointers.
    for (const id of [...ui.presence.keys()]) if (!s.players.some((/** @type {any} */ p) => p.id === id)) ui.presence.delete(id);
    // Problems and changes worth telling once, as a note (the Online panel says them too).
    if (s.reason && (!before || before.reason !== s.reason) && ui.menu !== 'online') {
      const w = roomWords(s, deps.version);
      if (w) say(w, ['unreachable', 'notFound', 'full', 'version', 'cannotConnect', 'taken', 'noPeerJs', 'badSong', 'hostLost'].includes(s.reason));
    }
    // The host closed the room: the note above says so; leave too, so the top bar no longer
    // shows a room that is gone (the song stays).
    if (s.role === 'guest' && s.reason === 'hostLeft') setTimeout(() => { if (room && room.status().reason === 'hostLeft') leave(); }, 0);
    redraw('top');
    redraw('title');
    redraw('tracks');
    redraw('presence');
  }

  /**
   * Another player's place and pointer.
   * @param {string} id
   * @param {any} p
   * @returns {void}
   */
  function onPresence(id, p) {
    const pl = ui.online ? ui.online.players.find((/** @type {any} */ x) => x.id === id) : null;
    const was = ui.presence.get(id);
    ui.presence.set(id, { name: pl ? pl.name : 'Friend', color: pl ? pl.color : 0, p, at: performance.now() });
    redraw('presence');
    if (!was || !was.p || was.p.sel !== p.sel) redraw('tracks');
  }

  /**
   * A friend added a note: it flashes in their colour for a moment.
   * @param {string} id
   * @param {{trackId: string, patternId: string, noteId: string}} n
   * @returns {void}
   */
  function onNoteFlash(id, n) {
    const pl = ui.online ? ui.online.players.find((/** @type {any} */ x) => x.id === id) : null;
    ui.noteFlash.set(n.noteId, { color: pl ? pl.color : 0, at: performance.now() });
    redraw('roll');
    setTimeout(() => {
      const f = ui.noteFlash.get(n.noteId);
      if (f && performance.now() - f.at >= 1150) ui.noteFlash.delete(n.noteId);
      redraw('roll');
    }, 1250);
  }

  /** Host the song that is open (from the title screen: a new song). @returns {void} */
  function host() {
    if (ui.screen !== 'work') newSong();
    const r = ensureRoom();
    joinedSong = true;
    ui.menu = 'online';
    r.host().catch(() => { /* the status says what went wrong */ });
    redraw('top');
  }

  /** Join a friend's room by the code typed. @returns {void} */
  function join() {
    const code = cleanCode(ui.joinCode);
    if (!isCode(code)) { say('Type the 4-character code your friend sees, then press Join.', true); redraw('title'); return; }
    // The song open now is saved before the host's song replaces it.
    autosave.flush();
    const r = ensureRoom();
    joinedSong = false;
    ui.presence.clear();
    if (ui.screen === 'work') ui.menu = 'online';
    r.join(code).catch(() => { /* the status says what went wrong */ });
    redraw('top');
    redraw('title');
  }

  /** Leave the room; the song stays. @returns {void} */
  function leave() {
    if (room) room.leave();
    ui.presence.clear();
    ui.noteFlash.clear();
    redraw('all');
  }

  /**
   * This player's place and pointer, for the others (in musical steps and rows, not pixels).
   * @param {any} a  pointerAt { surface, step, row, trackId?, pad? }
   * @returns {void}
   */
  function pointerAt(a) {
    if (!room || !inRoom()) return;
    room.setPresence({
      sel: ui.selectedTrack,
      panes: ui.panes.join(','),
      view: a.surface,
      trackId: a.trackId || ui.selectedTrack,
      pattern: ui.pattern,
      step: Math.round(a.step * 100) / 100,
      row: a.row,
      pad: typeof a.pad === 'number' ? a.pad : -1,
    });
  }

  /** The selected track changed: tell the others (a pointer that left the panes stays away). @returns {void} */
  function selectionChanged() {
    if (!room || !inRoom()) return;
    room.setPresence({ sel: ui.selectedTrack, panes: ui.panes.join(','), view: '', trackId: ui.selectedTrack, pattern: ui.pattern, step: -1, row: -1, pad: -1 });
  }

  /**
   * Handles the actions of this part. Returns false for the ones it does not know.
   * @param {string} type
   * @param {any} a
   * @returns {boolean}
   */
  function handle(type, a) {
    switch (type) {
      case A.ACTION_NEW_SONG: newSong(); return true;
      case A.ACTION_MENU: {
        const id = String(a.id || '');
        ui.confirmRemove = '';
        ui.menu = ui.menu === id ? '' : /** @type {any} */ (id);
        if (id === 'export' && ui.exporting !== 'working') ui.exporting = '';
        if (ui.menu === 'open') refreshLibrary();
        redraw('top');
        return true;
      }
      case A.ACTION_SONG_RENAME_START: ui.renamingSong = true; redraw('top'); return true;
      case A.ACTION_SONG_RENAME: {
        ui.renamingSong = false;
        const name = String(a.value || '').trim().slice(0, 64);
        if (name && name !== store.song.name) store.request({ op: 'songSet', key: 'name', value: name });
        redraw('top');
        return true;
      }
      case A.ACTION_CONTINUE_SONG: continueSong(); return true;
      case A.ACTION_LIBRARY_OPEN: closePopovers(ui); openFromLibrary(String(a.id)); redraw('top'); return true;
      case A.ACTION_LIBRARY_REMOVE: removeFromLibrary(String(a.id)); return true;
      case A.ACTION_SAVE_FILE: saveFile(); return true;
      case A.ACTION_OPEN_FILE: openFile(a.file || null); return true;
      case A.ACTION_EXPORT_WAV: exportWav(); return true;
      case A.ACTION_PLAYER_NAME: {
        const name = String(a.value || '').replace(/\s+/g, ' ').trim().slice(0, 24);
        ui.playerName = name;
        settings.playerName = name;
        savePlayerName(name);
        redraw('top');
        redraw('title');
        return true;
      }
      case A.ACTION_JOIN_CODE: ui.joinCode = cleanCode(String(a.value || '')).slice(0, 4); redraw('top'); redraw('title'); return true;
      case A.ACTION_HOST: host(); return true;
      case A.ACTION_JOIN: join(); return true;
      case A.ACTION_LEAVE: leave(); return true;
      case A.ACTION_COPY_CODE: {
        const code = ui.online ? ui.online.code : '';
        if (!code) return true;
        const done = () => say('Code ' + code + ' copied.');
        try {
          navigator.clipboard.writeText(code).then(done, () => say('Could not copy: the code is ' + code + '.'));
        } catch (err) {
          say('Could not copy: the code is ' + code + '.');
        }
        return true;
      }
      case A.ACTION_POINTER_AT: pointerAt(a); return true;
      default: return false;
    }
  }

  return {
    handle,
    selectionChanged,
    /** @returns {import('./net/room.js').Room|null} */
    room: () => room,
    say,
  };
}
