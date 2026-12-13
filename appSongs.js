// The part of app.js for whole songs and online play: new song, the browser library (open, remove,
// Continue), song files (save, open), WAV export, the song's name, and the room (host, join, leave,
// presence). Split out of app.js only to keep each file readable; app.js hands its actions here.
//
// Autosave rules (songFiles.js header): flush BEFORE the store gets another song, setId AFTER it,
// and remember the open song with saveLastSongId so Continue can open it on the next visit.
// Online (net/room.js): a room (with its own transport) is made with this player's name, and made
// again, after leaving the old one and letting go of its transport, only when the name changed while
// not in a room. The version compared with friends is versionTag (play-test number plus a
// fingerprint of the data files). Joining: when the host's song has arrived (the first time the
// room says "in"), setId(a new library id), so a friend's copy of the song is kept under its own
// name in this browser and never overwrites one of ours (main.js saves the song open before, just
// before the host's song replaces it). A failed join or host, and a host who left, are said once
// (ui.onlineNote, shown on the title screen or as a note) and the room is left, so the player can
// simply try again or start a song.
// Item 132: in a room, New song, Open (the library) and Open file open the song FOR THE ROOM: it goes
// through room.openSong (the host swaps and sends it to everyone; a friend asks the host), and every
// PC, the opener's too, keeps the room's new song under a new library id (a new copy, so the room's
// changes never save over a song of the library). Joining another room stays refused while in one.

import { createSong, createTrack, createPattern, copyPlain, patternIsEmpty, presetById } from './song/song.js';
import { createSession } from './song/session.js';
import { applyEdit } from './song/edits.js';
import { REFUSAL_TEXT } from './song/validate.js';
import { CONVERT_TEXT, convertedNote } from './song/convert.js';
import { makeDownload, readFile, collectSounds, soundsFromFile, distinctNames } from './songFiles.js';
import { saveLastSongId, savePlayerName } from './save.js';
import { createTransport } from './net/transport.js';
import { createRoom } from './net/room.js';
import { cleanCode, isCode, versionTag } from './net/protocol.js';
import { closePopovers, patchOf } from './uiState.js';
import { startDownload } from './view/download.js';
import { roomWords } from './view/dialogs.js';
import { word } from './view/words.js';
import { PATTERN_COLOR_ORDER } from './appPatterns.js';
import * as A from './input/actions.js';
import { feel } from './feel.js';

/** @typedef {import('./song/song.js').Song} Song */
/** @typedef {import('./uiState.js').UiState} UiState */

/** The sounds a new song starts with: a synth to play and a kit to beat on. The synth starts on
 *  the bare saw Init patch (items 72 and 122), like + Synth does. */
const START_SYNTH = 'init';
// Item 149 stage 3: the fresh 16-pad Init Kit (Jon's answer to the plan).
const START_KIT = 'allround-16';

/** How long a short note to the player stays (ms). */
const MESSAGE_MS = 6000;

/** Plain words for each reason a song could not be opened (songFiles.js OpenResult.error). */
/**
 * A name made safe for a file: no characters a file system refuses, spaces tidied, at most `max` letters.
 * @param {string} name
 * @param {number} max
 * @returns {string}
 */
export function safeFileName(name, max) {
  return String(name || '').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

const OPEN_WORDS = {
  notAFile: 'That file is not a Wavehouse song.',
  newer: 'That song was made with a newer Wavehouse. Open it with the newest page.',
  old: REFUSAL_TEXT.old,
  failed: CONVERT_TEXT.failed,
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
 * @property {() => void} freshLayout   shows the workspace with its floating windows (appWindows.js)
 * @property {import('./soundShelf.js').Shelf} [sounds]   players' own sounds on this PC (stage 4a)
 * @property {() => number|undefined} sessionPosition   the host's play position that came with the
 *                                   last whole session (a join), for starting the sound late
 * @property {() => void} [soundsMoved]   the room's players or its loaded sounds moved (appSounds.js
 *                                   refreshes what the screens show)
 */

/** Room reasons that mean the room could not be opened or joined (said, then the room is left). */
const FAILED = ['unreachable', 'notFound', 'full', 'version', 'cannotConnect', 'taken', 'noPeerJs', 'badSong'];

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
    setTimeout(() => { if (ui.message && ui.message.at === at) { ui.message = null; redraw('toast'); } }, feel('messageMs', MESSAGE_MS));
  }

  /** @returns {boolean} true while this player is in a room (hosting or joined; not a failed try) */
  function inRoom() {
    const o = ui.online;
    return !!o && o.role !== 'none' && o.phase !== 'failed' && o.phase !== 'closed';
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
   * The workspace a song opens into: the floating windows as this PC was left (per size class of
   * the browser window), or the tidy default layout the first time (appWindows.js).
   * @returns {void}
   */
  function freshLayout() {
    deps.freshLayout();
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
    // A new song starts from the top: stopped, play start at 0, the loop as a new session has it,
    // and the piano roll and playlist scrolled home. (Never in a room: there a song opens for everyone through openForRoom, item 132.)
    if (sessionStore.session.playing) sessionStore.request({ op: 'stop' });
    const fresh = createSession();
    sessionStore.request({ op: 'seek', step: 0 });
    sessionStore.request({ op: 'loopSet', on: fresh.loop.on, startStep: fresh.loop.startStep, endStep: fresh.loop.endStep });
    store.replace(song);
    adopt(id);
    resetSongView(song);
    ui.onlineNote = null;
    freshLayout();
    engine.start(defs, store.song, sessionStore.session);
    deps.select(song.trackOrder[0] || '');
    redraw('all');
  }

  /**
   * The screens' own state for a song just opened: scrolled home, nothing picked, solos off, the
   * instruments' sound names from the song. (Not the floating windows: openSong sets those.)
   * @param {Song} song
   * @returns {void}
   */
  function resetSongView(song) {
    Object.assign(ui.roll, { scrollX: 0, scrollY: 72, fit: null, drumTop: 0, box: null });
    ui.roll.sel.clear();
    Object.assign(ui.playlist, { scrollX: 0, scrollY: 0, picked: new Set(), fresh: [], box: null, hover: null });
    ui.patternStart = 0;
    ui.patternLen = {};
    ui.seqKitOpen.clear();
    ui.mixerSel = 0;
    ui.mixerSlot = -1;
    ui.focus = '';
    ui.pasteAt = 0;
    ui.playingMode = '';
    ui.pattern = 0;
    ui.patternId = song.patternOrder[0] || '';
    // The names of the instruments' sounds are in the song (format 12); solos are this player's own
    // and start off for every song opened.
    ui.patch = {};
    for (const tid of song.trackOrder) ui.patch[tid] = patchOf(song.tracks[tid]);
    ui.solo = { tracks: new Set(), mixer: new Set() };
    ui.held.clear();
    ui.presence.clear();
  }

  /** Item 132: a note to show when this player's own open comes back from the room (a converted song). */
  let openNote = '';

  /**
   * Item 132: in a room, open this song for everyone (it replaces the room's song on every PC).
   * The host's swap happens at once; a friend's when the host sends it back (onOpened either way).
   * @param {Song} song
   * @param {string} [note]  said instead of the usual note when it is open (an old song converted)
   * @returns {void}
   */
  function openForRoom(song, note) {
    const r = room;
    if (!r) return;
    openNote = note || '';
    const host = !!ui.online && ui.online.role === 'host';
    if (!r.openSong(song)) {
      openNote = '';
      say(host ? 'That song could not be opened for the room.' : 'You are not connected to the host right now: open it again when you are back in.', true);
      return;
    }
    if (!host) say('Opening “' + (song.name || 'the song') + '” for the room…');
  }

  /**
   * Item 132: the room's song was swapped for another (opened by anyone, here already). main.js saved
   * the song before (its store.replace saves first); the new one is kept under a new library id.
   * @param {{by: string, name: string, mine: boolean, missed: boolean}} o
   * @returns {void}
   */
  function onOpened(o) {
    adopt(library.newId());
    resetSongView(store.song);
    if (typeof engine.allNotesOff === 'function') engine.allNotesOff();
    deps.select(store.song.trackOrder[0] || '');
    const name = '“' + (o.name || 'a song') + '”';
    if (o.mine) {
      say(openNote || 'Opened ' + name + ' for the room.');
      openNote = '';
    } else if (o.missed) {
      say('The room opened ' + name + ' while you were away.');
    } else {
      const pl = ui.online ? ui.online.players.find((/** @type {any} */ x) => x.id === o.by) : null;
      say((pl ? pl.name : 'A friend') + ' opened ' + name + '.');
    }
    if (deps.soundsMoved) deps.soundsMoved();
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
    const preset = presetById(list, soundId) || list[0];
    const id = store.newId();
    const name = preset ? preset.name : (kind === 'synth' ? 'Synth 1' : 'Drums 1');
    applyEdit(song, { op: 'trackAdd', track: createTrack(defs, kind, id, name, color) }, defs);
    if (preset) {
      const named = { id: preset.id, name: preset.name };
      const edit = kind === 'synth'
        ? { op: 'patchLoad', trackId: id, params: copyPlain(preset.params), mods: copyPlain(preset.mods || []), lfos: copyPlain(preset.lfos || []), curves: copyPlain(preset.curves || []), macroNames: copyPlain(preset.macroNames || {}), preset: named }
        : { op: 'patchLoad', trackId: id, params: copyPlain(preset.params), padNames: copyPlain(preset.padNames || {}), padSounds: copyPlain(preset.padSounds || {}), preset: named };
      applyEdit(song, edit, defs);
    }
    return { id, name, preset };
  }

  /** A new song: one synth track and one drum track with good sounds, and an empty first pattern. @returns {void} */
  function newSong() {
    const song = createSong(defs);
    const synth = startTrack(song, 'synth', START_SYNTH, 0);
    const kit = startTrack(song, 'drums', START_KIT, 3);
    // "Pattern 1" is there from the start (empty), so it can be picked, written in and placed at once.
    applyEdit(song, { op: 'patternAdd', pattern: createPattern(store.newId(), '', undefined, PATTERN_COLOR_ORDER[0]) }, defs);
    // Item 132: in a room the new song is the room's (onOpened sets up the screens when it is open).
    if (inRoom()) { openForRoom(song, 'Started a new song for the room.'); return; }
    openSong(song, library.newId());
    if (synth.preset) ui.patch[synth.id] = { id: synth.preset.id, name: synth.preset.name, changed: false };
    // The kit's name shows on its bar in the instrument tray, and it is marked in the browser.
    if (kit.preset) ui.patch[kit.id] = { id: kit.preset.id, name: kit.preset.name, changed: false };
    redraw('all');
  }

  /**
   * Opens a song from the browser library.
   * @param {string} id
   * @returns {Promise<void>}
   */
  async function openFromLibrary(id) {
    const r = await library.load(id, defs);
    if (!r.song) { say(/** @type {any} */ (OPEN_WORDS)[r.error] || 'That song could not be opened.', true); return; }
    // Item 132: in a room it opens for everyone, as a new copy (the library's song is never saved over).
    if (inRoom()) {
      openForRoom(r.song, r.converted ? convertedNote(r.converted.oldName, r.song.name, r.converted.from, r.converted.report, r.converted.playtest) : '');
      return;
    }
    if (r.converted) {
      // Made with an older play-test: it opens as a new copy, so the old one is never saved over.
      openSong(r.song, library.newId());
      say(convertedNote(r.converted.oldName, r.song.name, r.converted.from, r.converted.report, r.converted.playtest));
      return;
    }
    openSong(r.song, id);
  }

  /**
   * In a room the room's song stays open: say so where the player is (the title screen too).
   * @param {string} what   e.g. 'open another song'
   * @returns {void}
   */
  function refuseInRoom(what) {
    const text = 'You are in a room: leave it first (Online ▸ Leave) to ' + what + '.';
    ui.onlineNote = { text, error: true };
    say(text, true);
    redraw('title');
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
    // ---- stage 4a: sounds no saved song (and not the open one) uses any more are let go of.
    if (deps.sounds) {
      const keep = new Set(Object.keys(store.song.sounds || {}));
      for (const e of await library.list()) for (const sid of e.sounds || []) keep.add(sid);
      if (library.available) await deps.sounds.prune(keep);
    }
    // ---- end stage 4a
    await refreshLibrary();
  }

  /** Continue: the song open last time. @returns {Promise<void>} */
  async function continueSong() {
    if (!settings.lastSongId) { newSong(); return; }
    await openFromLibrary(settings.lastSongId);
  }

  /** Save to a file: a download of the song, with its own sounds inside (stage 4a). @returns {Promise<void>} */
  async function saveFile() {
    const got = await collectSounds(store.song, deps.sounds);
    const d = makeDownload(store.song, deps.version, got.sounds);
    startDownload(d.name, d.blob);
    closePopovers(ui);
    say('Saved to your downloads as “' + d.name + '”.' + (got.missing.length > 0 ? ' ' + got.missing.length + ' loaded sound' + (got.missing.length === 1 ? ' is' : 's are') + ' not on this PC, so the file does not carry ' + (got.missing.length === 1 ? 'it' : 'them') + '.' : ''));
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
    const r = await readFile(file, defs, deps.filesConfig);
    if (!r.song) { say(/** @type {any} */ (OPEN_WORDS)[r.error] || 'That file could not be opened.', true); return; }
    // ---- stage 4a: the file's own sounds, each checked against the song's table, kept on this PC first.
    const got = await soundsFromFile(r.fileSounds, r.song);
    if (deps.sounds) for (const sid of Object.keys(got.sounds)) await deps.sounds.receive(sid, r.song.sounds[sid], got.sounds[sid]);
    const lacking = got.bad.length + got.missing.length;
    // ---- end stage 4a
    // Item 132: in a room it opens for everyone (its sounds reach the friends who take sounds).
    if (inRoom()) {
      const note = r.converted ? convertedNote(r.converted.oldName, r.song.name, r.converted.from, r.converted.report, r.converted.playtest)
        : lacking > 0 ? 'Opened “' + (r.song.name || file.name) + '” for the room. ' + lacking + ' of its loaded sounds ' + (lacking === 1 ? 'was' : 'were') + ' missing or damaged in the file.' : '';
      openForRoom(r.song, note);
      return;
    }
    // A file opened becomes a new song in this browser's library (its own id).
    openSong(r.song, library.newId());
    if (r.converted) { say(convertedNote(r.converted.oldName, r.song.name, r.converted.from, r.converted.report, r.converted.playtest)); return; }
    say('Opened “' + (r.song.name || file.name) + '”.' + (lacking > 0 ? ' ' + lacking + ' of its loaded sounds ' + (lacking === 1 ? 'was' : 'were') + ' missing or damaged in the file.' : ''), lacking > 0);
  }

  /** Export WAV with the choices in the dialog; it renders silently beside the live sound. @returns {Promise<void>} */
  async function exportWav() {
    if (ui.exporting === 'working') return;
    const s = sessionStore.session;
    const range = ui.tabs.wavRange || 'song';
    const loop = range === 'loop';
    const bits = ui.tabs.wavBits === '24' ? 24 : 16;
    const sampleRate = ui.tabs.wavRate === '44100' ? 44100 : 48000;
    const placed = Object.keys(store.song.placements).length > 0;
    if (range === 'song' && !placed) { ui.exporting = 'The playlist is empty: put some patterns in it first, or export this pattern.'; redraw('top'); return; }
    /** @type {{song: Song, options: any, label: string}|null} */
    let job = null;
    if (range === 'pattern') {
      const times = [2, 4, 8].includes(Number(ui.tabs.wavRepeat)) ? Number(ui.tabs.wavRepeat) : 4;
      job = patternJob(ui.pattern, times);
      if (!job) { ui.exporting = 'Pattern ' + (ui.pattern + 1) + ' has no notes on any instrument yet.'; redraw('top'); return; }
      job.options.bits = bits;
      job.options.sampleRate = sampleRate;
    } else {
      // The song is copied, so changes made while it works do not leak in half way.
      job = { song: copyPlain(store.song), options: loop ? { fromStep: s.loop.startStep, toStep: s.loop.endStep, bits, sampleRate } : { bits, sampleRate }, label: loop ? ' (loop)' : '' };
    }
    ui.exporting = 'working';
    ui.stemFiles = [];
    stemBlobs = [];
    redraw('top');
    try {
      const song = job.song;
      const base = safeFileName(store.song.name || 'song', 60) || 'song';
      if (ui.tabs.wavSplit === 'stems') {
        await exportStems(song, job.options, base + job.label);
        return;
      }
      const blob = await engine.renderWav(defs, song, job.options);
      startDownload(base + job.label + '.wav', blob);
      ui.exporting = 'done';
    } catch (err) {
      ui.exporting = 'The export did not work: ' + (err instanceof Error ? err.message : String(err));
    }
    redraw('top');
  }

  /** @type {{name: string, blob: Blob}[]} batch 6: the stems of the last stem export (ui.stemFiles names them) */
  let stemBlobs = [];

  /**
   * Batch 6: each mixer track as its own WAV, the FL way. A stem is what the place puts into the master after its
   * own fader and pan (master effects, fader and limiter are left off, so the stems add up to the mix before the
   * master); an instrument that plays straight into the master is a stem of its own. Silent ones are skipped.
   * They are saved one after another, and each keeps a save button in the dialog (a browser may ask once
   * whether this page may save several files, or save only the first).
   * @param {Song} song
   * @param {any} options
   * @param {string} base   the song's file name with the range's label
   * @returns {Promise<void>}
   */
  async function exportStems(song, options, base) {
    const cfg = /** @type {any} */ (deps.filesConfig || {}).stems || {};
    const silentPeak = typeof cfg.silentPeak === 'number' ? cfg.silentPeak : 0.00001;
    const maxRenderBytes = typeof cfg.renderMB === 'number' ? cfg.renderMB * 1e6 : undefined;
    const r = await engine.renderStems(defs, song, Object.assign({}, options, { silentPeak, maxRenderBytes }));
    const kept = r.stems.filter((st) => !!st.blob);
    const names = distinctNames(kept.map((st) => {
      let name = '';
      if (st.tap.kind === 'track') { const t = song.tracks[st.tap.id || '']; name = t ? t.name : 'Instrument'; }
      else { const k = st.tap.mixer || 0; const mt = song.mixer[k]; name = (mt && mt.name) || 'Mixer track ' + k; }
      return safeFileName(name, 40) || 'Track';
    }));
    kept.forEach((st, i) => {
      const file = base + ' - ' + names[i] + '.wav';
      stemBlobs.push({ name: file, blob: st.blob });
      ui.stemFiles.push({ name: file, seconds: st.seconds });
    });
    if (stemBlobs.length === 0) { ui.exporting = 'Every mixer track was silent: nothing to save.'; redraw('top'); return; }
    ui.exporting = 'stems';
    redraw('top');
    saveStems(-1);
  }

  /**
   * Saves one stem of the last stem export, or all of them one after another (-1).
   * @param {number} which
   * @returns {void}
   */
  function saveStems(which) {
    const cfg = /** @type {any} */ (deps.filesConfig || {}).stems || {};
    const STEM_GAP_MS = typeof cfg.gapMs === 'number' ? cfg.gapMs : 400;
    const list = which >= 0 ? stemBlobs.slice(which, which + 1) : stemBlobs.slice();
    list.forEach((s, i) => setTimeout(() => startDownload(s.name, s.blob), i * STEM_GAP_MS));
  }

  /**
   * What "this pattern, repeated N times" renders: a copy of the song (never the real one) whose
   * playlist is replaced, with the song's own edits, by the pattern placed back to back on one
   * lane. A block plays every instrument that has notes in the pattern.
   * @param {number} n       the pattern's number (its place in the song's list)
   * @param {number} times
   * @returns {{song: Song, options: any, label: string}|null}  null when there is no such pattern or it has no notes
   */
  function patternJob(n, times) {
    const song = copyPlain(store.song);
    const p = song.patterns[song.patternOrder[n] || ''];
    if (!p || patternIsEmpty(p)) return null;
    for (const id of Object.keys(song.placements)) applyEdit(song, { op: 'placeRemove', placementId: id }, defs);
    const total = p.lengthSteps * times;
    applyEdit(song, { op: 'placeAdd', placement: { id: 'wav-1', patternId: p.id, lane: 0, startStep: 0, lengthSteps: total } }, defs);
    return { song, options: { fromStep: 0, toStep: total }, label: ' (pattern ' + (n + 1) + ' x' + times + ')' };
  }

  // ---------------------------------------------------------------- online

  /** @type {import('./net/transport.js').Transport|null} */
  let transport = null;
  /** @type {import('./net/room.js').Room|null} */
  let room = null;
  let roomName = '';
  /** The song of this join has arrived (so it got its own library id). */
  let joinedSong = false;
  /** Connection errors already told about. */
  let netErrorsTold = 0;
  /** The version friends compare: the play-test number and the data files' fingerprint. */
  const version = versionTag(deps.version, defs);

  /**
   * The room to host or join with. While in a room it is kept as it is (a new name is used next
   * time). A room made for an old name is left and its transport let go before the new one.
   * @returns {import('./net/room.js').Room}
   */
  function ensureRoom() {
    const name = ui.playerName || 'Player';
    if (room && (roomName === name || inRoom())) return room;
    if (room) {
      room.leave();
      if (transport) transport.dispose();
    }
    transport = createTransport({ version, timing: deps.netTiming });
    roomName = name;
    room = createRoom({
      store, sessionStore, defs, version, timing: deps.netTiming, transport,
      me: { name }, getPosition: deps.position,
      // stage 4a: players' own sounds travel through the room to those who take them.
      sounds: deps.sounds, acceptSounds: settings.acceptSounds === 'yes',
    });
    room.onStatus = onRoomStatus;
    room.onPresence = onPresence;
    room.onNoteFlash = onNoteFlash;
    // Item 78: own changes taken back (refused by the host, or no longer fitting): one short note.
    room.onLost = (n) => { if (ui.screen === 'work') say(n === 1 ? word('notes', 'lost') : word('notes', 'lostMany', { n }), false); };
    // stage 4b: a piece came or went, a sound arrived, a transfer was dropped.
    room.onSounds = () => { if (deps.soundsMoved) deps.soundsMoved(); };
    // Item 132: a song opened in the room (by anyone), and a friend's open the host could not take.
    room.onOpened = onOpened;
    room.onOpenRefused = () => { openNote = ''; say('The host could not open that song.', true); };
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
      ui.onlineNote = null;
      adopt(library.newId());
      if (ui.screen !== 'work') freshLayout();
      // Joined from the title screen: the sound starts now, with the room's session, at the
      // host's play position (main.js already handed it over when the sound was running).
      engine.start(defs, store.song, sessionStore.session, deps.sessionPosition());
      redraw('all');
    }
    // Players who left lose their pointers.
    for (const id of [...ui.presence.keys()]) if (!s.players.some((/** @type {any} */ p) => p.id === id)) ui.presence.delete(id);
    // Problems and changes worth telling once: kept for the title screen and the Online panel, and
    // a note in the workspace (unless the Online panel, which says it too, is open).
    if (s.reason && (!before || before.reason !== s.reason)) {
      const w = roomWords(s, deps.version);
      const bad = FAILED.includes(s.reason) || s.reason === 'hostLost' || s.reason === 'outOfStep' || s.reason === 'codeLost';
      if (w) {
        ui.onlineNote = { text: w, error: bad };
        if (ui.screen === 'work' && ui.menu !== 'online') say(w, bad);
      }
    }
    // A message the connection refused: a quiet note is enough (the check repairs the song).
    if ((s.netErrors || 0) > netErrorsTold) {
      netErrorsTold = s.netErrors;
      if (ui.screen === 'work') say('A message to the room did not get through (' + s.netErrors + ' so far). If things look different from your friends, leave and join again.');
    }
    // A failed try: it was said above; leave too, so nothing shows a room that is not there, and New
    // song, Continue, Host and Join simply work again. (A host who left is no longer an end: a friend
    // takes the room over on the same code, item 78.)
    const failed = s.phase === 'failed';
    if (failed && s.role !== 'none') setTimeout(() => { const now = room ? room.status() : null; if (now && now.role !== 'none' && now.phase === 'failed') leave(); }, 0);
    redraw('top');
    redraw('title');
    redraw('tracks');
    redraw('presence');
    // Who takes sounds, whether the room shares them: the marks follow.
    if (deps.soundsMoved) deps.soundsMoved();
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

  /**
   * On the way into a room: while "take sounds friends load?" is not answered, it is asked first
   * (ui.agree; appSounds.js goes on with the same way in after the answer). Asked once, ever.
   * @param {'host'|'join'} then
   * @returns {boolean} true when the question is asked now (the way in waits for the answer)
   */
  function askSoundsFirst(then) {
    if (settings.acceptSounds === 'yes' || settings.acceptSounds === 'no' || !deps.sounds) return false;
    ui.agree = { then };
    redraw('title');
    redraw('top');
    return true;
  }

  /** Host the song that is open (from the title screen: a new song). @returns {void} */
  function host() {
    if (!inRoom() && askSoundsFirst('host')) return;
    ui.onlineNote = null;
    // From the title screen: a new song to host (refused, and said, while still in a room).
    if (ui.screen !== 'work') newSong();
    if (ui.screen !== 'work' || inRoom()) { redraw('title'); return; }
    const r = ensureRoom();
    joinedSong = true;
    ui.menu = 'online';
    r.host().catch(() => { /* the status says what went wrong */ });
    redraw('top');
  }

  /** Join a friend's room by the code typed. @returns {void} */
  function join() {
    const code = cleanCode(ui.joinCode);
    if (!isCode(code)) {
      const text = 'Type the 4-character code your friend sees, then press Join.';
      ui.onlineNote = { text, error: true };
      say(text, true);
      redraw('title');
      return;
    }
    if (inRoom()) { refuseInRoom('join another room'); return; }
    if (askSoundsFirst('join')) return;
    ui.onlineNote = null;
    // The song open now is saved (main.js saves it again right before the host's song replaces it).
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
    netErrorsTold = 0;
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
        // Item 114: the sequencer's pattern list is drawn by the sequencer.
        if (id === 'patterns-seq' || ui.menu === /** @type {any} */ ('patterns-seq')) redraw('seq');
        ui.menu = ui.menu === id ? '' : /** @type {any} */ (id);
        if (id === 'export' && ui.exporting !== 'working') {
          ui.exporting = '';
          ui.stemFiles = [];
          stemBlobs = [];
          // With an empty playlist (friends who jam in Pattern mode), the pattern is the useful choice.
          const placed = Object.keys(store.song.placements).length > 0;
          if (!placed && (ui.tabs.wavRange || 'song') === 'song') ui.tabs.wavRange = 'pattern';
          if (placed && !ui.tabs.wavRange) ui.tabs.wavRange = 'song';
        }
        if (ui.menu === 'open') refreshLibrary();
        // Batch 6: the help screen opens with an empty search.
        if (id === 'help') ui.helpQuery = '';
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
      case A.ACTION_STEM_SAVE: saveStems(a.id === 'all' ? -1 : Number(a.id)); return true;
      case A.ACTION_HELP_SEARCH: ui.helpQuery = String(a.value || '').slice(0, 40); redraw('top'); return true;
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
      case A.ACTION_LEAVE: ui.onlineNote = null; leave(); return true;
      case A.ACTION_REJOIN: {
        // Out of step with the host: leave, and join again with the same code.
        const code = ui.online ? ui.online.code : '';
        leave();
        ui.joinCode = code;
        join();
        return true;
      }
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
