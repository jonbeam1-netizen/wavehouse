// app.js turns actions (from input/) into store edits, engine calls and uiState changes, and tells
// main.js which parts of the screen to redraw (ARCHITECTURE.md, "Input and views"). It is the only
// place that decides what an action means. The song changes only through store.request(edit);
// play, stop, launch, seek and loop only through the session store.

import { createTrack, copyPlain, TRACK_COLORS, RANGES } from './song/song.js';
import { closePopovers, fitPanes, PANES } from './uiState.js';
import { presetsForTag } from './view/soundList.js';
import { createPatternActions } from './appPatterns.js';
import { createMixActions } from './appMix.js';
import { createSongActions } from './appSongs.js';
import { createSynthActions } from './appSynth.js';
import { DRUM_BASE_PITCH } from './song/song.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Song} Song */
/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./song/song.js').Edit} Edit */
/** @typedef {import('./song/store.js').Store} Store */
/** @typedef {import('./uiState.js').UiState} UiState */
/** @typedef {import('./engine/engine.js').Engine} Engine */
/** @typedef {import('./save.js').Settings} Settings */

/**
 * What to redraw: 'all', 'title', 'top', 'tracks', 'row' (arg: track id), 'main', 'inst',
 * 'header', 'param' (arg: param id), 'mods', 'lfos', 'tables', 'piano', 'ghost', 'drag'.
 * @typedef {(kind: string, arg?: string) => void} Redraw
 */

/** @typedef {import('./song/sessionStore.js').SessionStore} SessionStore */

/**
 * @typedef {Object} AppDeps
 * @property {Defs} defs
 * @property {Store} store
 * @property {SessionStore} sessionStore
 * @property {Engine} engine
 * @property {UiState} ui
 * @property {Settings} settings
 * @property {(s: Settings) => void} saveSettings
 * @property {boolean} mutedByAddress
 * @property {Redraw} redraw
 * @property {() => number} position   the song step the sound thread is at now (from the meter)
 * @property {import('./songFiles.js').Library} library
 * @property {import('./songFiles.js').Autosave} autosave
 * @property {Object} filesConfig   data/files.json
 * @property {Object} netTiming     data/net.json
 * @property {string} version       the play-test number
 * @property {() => number|undefined} sessionPosition   the host's play position from the last whole session
 */

/** Actions the keyboard's shortcuts send (ignored while a menu or dialog is open). */
const KEY_SHORTCUTS = new Set([
  A.ACTION_PLAY_TOGGLE, A.ACTION_STOP, A.ACTION_DELETE_SELECTION, A.ACTION_UNDO, A.ACTION_REDO,
  A.ACTION_NOTE_ON, A.ACTION_OCTAVE_CHANGE, A.ACTION_COPY, A.ACTION_PASTE, A.ACTION_DUPLICATE,
  A.ACTION_SELECT_ALL, A.ACTION_NUDGE_LEFT, A.ACTION_NUDGE_RIGHT, A.ACTION_NUDGE_UP, A.ACTION_NUDGE_DOWN,
  A.ACTION_NUDGE_UP_OCTAVE, A.ACTION_NUDGE_DOWN_OCTAVE, A.ACTION_PATTERN_STEP,
  A.ACTION_SEQ_SHIFT_LEFT, A.ACTION_SEQ_SHIFT_RIGHT,
  A.ACTION_NUDGE_LEFT_FINE, A.ACTION_NUDGE_RIGHT_FINE,
  A.ACTION_ROLL_QUANTIZE, A.ACTION_ROLL_LEGATO, A.ACTION_ROLL_CHOP, A.ACTION_ROLL_GLUE, A.ACTION_ROLL_INVERT,
  A.ACTION_PLACE_SPLIT_AT_START, A.ACTION_LOOP_TO_PICKED,
].filter(Boolean));

/** Depth a new modulation route starts with (a quarter turn of the knob). */
const NEW_MOD_AMOUNT = 0.25;

/**
 * @param {AppDeps} deps
 */
export function createApp(deps) {
  const { defs, store, sessionStore, engine, ui, settings, redraw } = deps;
  /** @type {Set<number>} wavetables being fetched for drawing */
  const tablesPending = new Set();
  /** @type {ReturnType<typeof createSongActions>|null} songs, files and online play (made below) */
  let songs = null;

  /** @returns {Track|null} */
  function selected() {
    return store.song.tracks[ui.selectedTrack] || null;
  }

  /** @returns {boolean} a menu, dialog, drop list or picker is open */
  function popoverOpen() {
    const su = /** @type {any} */ (ui).synthUi;
    if (su && (su.ctlMenu || su.blockMenu)) return true;
    return ui.menu !== '' || ui.fxAddOpen !== '' || ui.openChoice !== '' || ui.presetOpen || ui.colorFor !== '' || ui.seqMenu !== null || ui.rollMenu !== null || ui.plMenu !== null;
  }

  /**
   * Asks the engine to report the mod sources of this track, so knobs and playheads move.
   * @param {string} trackId
   * @returns {void}
   */
  function watch(trackId) {
    if (typeof engine.watch === 'function') engine.watch(trackId);
  }

  /** Fetches the wavetables the selected synth shows, for drawing. @returns {void} */
  function ensureTables() {
    const t = selected();
    if (!t || t.kind !== 'synth' || typeof engine.getTable !== 'function') return;
    for (const def of defs.synth.params) {
      if (def.kind !== 'choice' || !/^osc\d+\.table$/.test(def.id)) continue;
      const idx = Math.round(t.params[def.id]);
      if (ui.tables[idx] || tablesPending.has(idx)) continue;
      tablesPending.add(idx);
      engine.getTable(idx).then((table) => {
        tablesPending.delete(idx);
        if (table && Array.isArray(table.frames)) { ui.tables[idx] = table.frames; redraw('tables'); }
      }).catch(() => { tablesPending.delete(idx); });
    }
  }

  /**
   * Selects a track (or none) and points the engine's live report at it.
   * @param {string} id
   * @returns {void}
   */
  function select(id) {
    ui.selectedTrack = id;
    ui.selectedMod = '';
    ui.presetOpen = false;
    ui.openChoice = '';
    watch(id);
    ensureTables();
    redraw('tracks');
    redraw('inst');
    redraw('piano');
    redraw('browser');
    redraw('panes');
    redraw('mixer');
    // The others in the room see which track this player is on.
    if (songs) songs.selectionChanged();
  }

  /**
   * One play/stop/seek op, through the session store (the one place for it).
   * @param {Object} op
   * @returns {void}
   */
  function sessionOp(op) {
    sessionStore.request(op);
    redraw('top');
  }

  // ---------------------------------------------------------------- song and tracks

  /**
   * Adds a track at the end and selects it.
   * @param {'synth'|'drums'} kind
   * @param {string} [name]      a name to start from (a sound's name); numbered if it is taken
   * @param {string} [gesture]   join this to the next edit as one undo step
   * @returns {boolean}
   */
  function addTrack(kind, name, gesture) {
    const song = store.song;
    if (song.trackOrder.length >= defs.limits.maxTracks) return false;
    const used = new Set(song.trackOrder.map((id) => song.tracks[id].color));
    let color = 0;
    while (color < TRACK_COLORS && used.has(color)) color++;
    if (color >= TRACK_COLORS) color = song.trackOrder.length % TRACK_COLORS;
    const names = new Set(song.trackOrder.map((id) => song.tracks[id].name));
    let full = name || '';
    if (!full || names.has(full)) {
      const base = name || (kind === 'synth' ? 'Synth' : 'Drums');
      let n = name ? 2 : 1;
      while (names.has(base + ' ' + n)) n++;
      full = base + ' ' + n;
    }
    const id = store.newId();
    if (!store.request({ op: 'trackAdd', track: createTrack(defs, kind, id, full, color) }, { gesture })) return false;
    if (kind === 'synth') ui.patch[id] = { id: 'init', name: 'Init', changed: false };
    select(id);
    return true;
  }

  /**
   * @param {string} id
   * @returns {void}
   */
  function removeTrack(id) {
    const order = store.song.trackOrder;
    const i = order.indexOf(id);
    if (i < 0) return;
    const next = order[i + 1] || order[i - 1] || '';
    const was = ui.selectedTrack;
    // Move the selection to a neighbour first, so the panel never shows a track that is gone.
    if (was === id) select(next);
    if (!store.request({ op: 'trackRemove', trackId: id }) && was === id) select(id);
  }

  // ---------------------------------------------------------------- panes

  /**
   * Shows or hides a part of the workspace. Opening a docked pane in a window that is full closes
   * the oldest opened one (uiState.js fitPanes), so a small window never gets cramped.
   * @param {string} id   'browser', 'instrument', or a pane id
   * @returns {void}
   */
  function togglePane(id) {
    if (id === 'browser') ui.browserOpen = !ui.browserOpen;
    else if (id === 'instrument') ui.instOpen = !ui.instOpen;
    else if (PANES.some((p) => p.id === id)) {
      const i = ui.panes.indexOf(id);
      if (i >= 0) ui.panes.splice(i, 1);
      else {
        ui.panes.push(id);
        // A pane opened while the instrument covers the panes should be seen: dock it below.
        if (ui.instOpen && ui.instMode === 'over') ui.instOpen = false;
      }
    } else return;
    fitPanes(ui);
    redraw('all');
  }

  /**
   * A sound from the browser was dropped on the tracks or the sequencer: a new track with it.
   * @param {string} soundId
   * @returns {void}
   */
  function soundDrop(soundId) {
    const found = findSound(soundId);
    if (!found) return;
    // The new track and its sound are one undo step.
    const gesture = 'drop-' + store.newId();
    if (!addTrack(found.kind, found.preset.name, gesture)) return;
    loadPatch(found.preset, gesture);
  }

  /**
   * A built-in sound by id: a synth preset or a drum kit.
   * @param {string} id
   * @returns {{kind: 'synth'|'drums', preset: any}|null}
   */
  function findSound(id) {
    const s = defs.presets.synth.find((p) => p.id === id);
    if (s) return { kind: 'synth', preset: s };
    const d = defs.presets.drums.find((p) => p.id === id);
    return d ? { kind: 'drums', preset: d } : null;
  }

  /**
   * A click on a sound: load it on the selected track when the kinds match, else a new track.
   * @param {string} id
   * @returns {void}
   */
  function loadSound(id) {
    const found = findSound(id);
    if (!found) return;
    const t = selected();
    if (t && t.kind === found.kind) loadPatch(found.preset);
    else soundDrop(id);
  }

  // ---------------------------------------------------------------- presets

  /**
   * Loads a whole patch onto the selected track (a synth preset, or a drum kit).
   * @param {{id: string, name: string, params: Object, mods?: any[], lfos?: any[]}} preset
   * @param {string} [gesture]   join it to the edit before (a new track from a dropped sound)
   * @returns {void}
   */
  function loadPatch(preset, gesture) {
    const t = selected();
    if (!t) return;
    const edit = t.kind === 'synth'
      ? { op: 'patchLoad', trackId: t.id, params: copyPlain(preset.params), mods: copyPlain(preset.mods || []), lfos: copyPlain(preset.lfos || []) }
      : { op: 'patchLoad', trackId: t.id, params: copyPlain(preset.params), padNames: copyPlain(/** @type {any} */ (preset).padNames || {}) };
    const ok = store.request(edit, { gesture });
    if (!ok) return;
    ui.patch[t.id] = { id: preset.id, name: preset.name, changed: false };
    ui.presetOpen = false;
    ui.selectedMod = '';
    ensureTables();
    redraw('inst');
    redraw('browser');
  }

  /**
   * @param {number} dir  1 or -1
   * @returns {void}
   */
  function stepPreset(dir) {
    const t = selected();
    if (!t) return;
    const list = presetsForTag(defs.presets.synth, ui.presetTag, ui);
    if (!list.length) return;
    const cur = ui.patch[t.id] ? list.findIndex((p) => p.id === ui.patch[t.id].id) : -1;
    const next = cur < 0 ? (dir > 0 ? 0 : list.length - 1) : (cur + dir + list.length) % list.length;
    loadPatch(list[next]);
  }

  // ---------------------------------------------------------------- controls

  /**
   * The value a control shows now, to skip edits that would change nothing.
   * @param {string} scope
   * @param {string} param
   * @returns {any}
   */
  function current(scope, param) {
    const song = store.song;
    if (scope === 'song') return /** @type {any} */ (song)[param];
    if (scope.startsWith('track:')) { const t = song.tracks[scope.slice(6)]; return t ? /** @type {any} */ (t)[param] : undefined; }
    if (scope.startsWith('mod:') || scope.startsWith('modsrc:')) {
      const t = song.tracks[scope.slice(scope.indexOf(':') + 1)];
      const m = t ? t.mods.find((x) => x.id === param) : null;
      if (!m) return undefined;
      return scope.startsWith('mod:') ? m.amount : defs.synth.sources.findIndex((s) => s.id === m.source);
    }
    const t = song.tracks[scope];
    return t ? t.params[param] : undefined;
  }

  /**
   * Redraws the control(s) of one scope and param (its active look, after a skipped edit).
   * @param {string} scope
   * @param {string} param
   * @returns {void}
   */
  function redrawControl(scope, param) {
    if (scope === 'song' || scope === 'local') { redraw('top'); redraw('mixer'); redraw('seq'); }
    else if (scope.startsWith('track:')) { redraw('row', scope.slice(6)); redraw('mixer'); redraw('seq'); }
    else if (scope.startsWith('mod:') || scope.startsWith('modsrc:')) redraw('mods');
    else redraw('param', param);
  }

  /**
   * A knob, fader, toggle, choice or number box asked for a value.
   * @param {any} a  the paramChange action
   * @returns {void}
   */
  function paramChange(a) {
    const { scope, param } = a.target;
    const key = scope + '|' + param;
    // Remember the control being moved (it shows its value); a ring drag counts as its route.
    ui.activeKey = a.phase === 'end' ? '' : key;
    if (a.via === 'list') ui.openChoice = '';
    const value = a.value;

    if (scope === 'local') {
      if (param === 'volume') {
        settings.volume = Math.min(1, Math.max(0, value));
        deps.saveSettings(settings);
        engine.setVolume(settings.volume);
      }
      redraw('top');
      return;
    }

    // An effect's knob, choice or switch (appMix.js turns it into an fxSet).
    if (scope.startsWith('fx:')) {
      const fe = mix.fxEdit(scope, param, value);
      if (fe) store.request(fe, { gesture: a.gesture });
      else redraw('fx');
      if (a.via === 'list') redraw('fx');
      return;
    }

    /** @type {Edit|null} */
    let edit = null;
    if (scope === 'song') edit = { op: 'songSet', key: param, value };
    else if (scope.startsWith('track:')) {
      const v = param === 'mute' || param === 'solo' ? value >= 0.5 : value;
      edit = { op: 'trackSet', trackId: scope.slice(6), key: param, value: v };
    } else if (scope.startsWith('mod:')) {
      edit = { op: 'modSet', trackId: scope.slice(4), modId: param, key: 'amount', value: Math.min(RANGES.amount.max, Math.max(RANGES.amount.min, value)) };
      ui.selectedMod = param;
    } else if (scope.startsWith('modsrc:')) {
      const src = defs.synth.sources[Math.round(value)];
      if (src) edit = { op: 'modSet', trackId: scope.slice(7), modId: param, key: 'source', value: src.id };
    } else if (store.song.tracks[scope]) {
      edit = { op: 'paramSet', trackId: scope, param, value };
    }

    const now = current(scope, param);
    const same = edit !== null && (edit.value === now || (edit.key === 'source' && Math.round(value) === now));
    if (edit && !same) store.request(edit, { gesture: a.gesture });
    // Nothing changed in the song, but the control's look did (it was let go, or a list closed).
    if (!edit || same) redrawControl(scope, param);
    if (a.via === 'list') redraw('inst');
  }

  /**
   * A modulation chip was dropped on a knob: add a route (or pick the one that is there).
   * @param {any} a
   * @returns {void}
   */
  function modAssign(a) {
    const t = store.song.tracks[a.target.scope];
    const def = defs.synth.byId[a.target.param];
    if (!t || t.kind !== 'synth' || !def || !def.mod) return;
    const there = t.mods.find((m) => m.source === a.source && m.target === def.id);
    if (there) { ui.selectedMod = there.id; redraw('mods'); return; }
    if (t.mods.length >= defs.synth.maxMods) return;
    const id = store.newId();
    if (store.request({ op: 'modAdd', trackId: t.id, mod: { id, source: a.source, target: def.id, amount: NEW_MOD_AMOUNT } })) {
      ui.selectedMod = id;
      redraw('mods');
    }
  }

  // ---------------------------------------------------------------- notes

  /** Keys held now: the pitch the key or click asked for -> the track and pitch that sound. */
  /** @type {Map<number, {trackId: string, pitch: number}>} */
  const sounding = new Map();

  /**
   * Lights a drum pad for a moment in the drum panel.
   * @param {string} trackId
   * @param {number} pitch   36 + pad
   * @returns {void}
   */
  function flashPad(trackId, pitch) {
    const pad = pitch - DRUM_BASE_PITCH;
    if (!ui.padFlash[trackId]) ui.padFlash[trackId] = {};
    ui.padFlash[trackId][pad] = performance.now();
  }

  /**
   * Plays the selected track. On a drum track the keys hit the pads: each row of the PC keyboard
   * runs over the pads in order. `exact` pitches (the piano roll's keys, the pads) are played as
   * they are.
   * @param {number} pitch
   * @param {number} vel
   * @param {boolean} exact
   * @returns {void}
   */
  function noteOn(pitch, vel, exact) {
    const t = selected();
    if (!t || engine.info().status !== 'running') return;
    let play = pitch;
    if (t.kind === 'drums' && !exact) {
      const n = defs.drums.pads.length;
      if (!n) return;
      play = DRUM_BASE_PITCH + ((((pitch - ui.pcBase) % n) + n) % n);
    }
    const was = sounding.get(pitch);
    if (was) engine.noteOff(was.trackId, was.pitch);
    engine.noteOn(t.id, play, vel);
    sounding.set(pitch, { trackId: t.id, pitch: play });
    ui.held.set(play, t.id);
    if (t.kind === 'drums') flashPad(t.id, play);
    redraw('piano');
  }

  /**
   * @param {number} pitch
   * @returns {void}
   */
  function noteOff(pitch) {
    const s = sounding.get(pitch);
    if (!s) return;
    engine.noteOff(s.trackId, s.pitch);
    sounding.delete(pitch);
    ui.held.delete(s.pitch);
    redraw('piano');
  }

  /**
   * A click on a pad (drum panel, or a pad name in the sequencer): pick it and hear it.
   * @param {number} pad
   * @param {string} trackId
   * @returns {void}
   */
  function padPlay(pad, trackId) {
    const t = store.song.tracks[trackId];
    if (!t || t.kind !== 'drums' || !(pad >= 0)) return;
    if (ui.selectedTrack !== t.id) select(t.id);
    ui.pad[t.id] = pad;
    const pitch = DRUM_BASE_PITCH + pad;
    if (engine.info().status === 'running') {
      engine.noteOn(t.id, pitch, 0.9);
      setTimeout(() => engine.noteOff(t.id, pitch), 150);
    }
    flashPad(t.id, pitch);
    redraw('inst');
    // The picked pad is the sequencer's picked row too.
    redraw('seq');
  }

  const patterns = createPatternActions({
    defs, store, sessionStore, engine, ui, redraw, position: deps.position, select, flashPad,
    fitPanes: () => fitPanes(ui),
    say: (text, error) => { if (songs) songs.say(text, error); },
  });
  const mix = createMixActions({ defs, store, sessionStore, ui, redraw, position: deps.position, select });
  songs = createSongActions({
    defs, store, sessionStore, engine, ui, settings, redraw, select, position: deps.position,
    library: deps.library, autosave: deps.autosave, filesConfig: deps.filesConfig, netTiming: deps.netTiming, version: deps.version,
    sessionPosition: deps.sessionPosition,
  });

  const synthActs = createSynthActions({ defs, store, ui, settings, saveSettings: deps.saveSettings, redraw, selected, ensureTables, act: (type, a) => handle(type, a) });

  // ---------------------------------------------------------------- actions

  /**
   * The one action handler (input/input.js calls it).
   * @param {string} type
   * @param {any} a
   * @returns {void}
   */
  function handle(type, a) {
    const action = a || { type };
    // While a menu, dialog or drop list is open, the keyboard's shortcuts do nothing (Escape closes
    // it). Their backdrop already catches the mouse, so these can only come from keys here.
    if (KEY_SHORTCUTS.has(type) && popoverOpen()) return;
    // Patterns, notes, the timeline and the play modes first (appPatterns.js).
    if (patterns.handle(type, action)) return;
    // The mixer, effects and clips (appMix.js); songs, files and online play (appSongs.js).
    if (mix.handle(type, action)) return;
    if (songs && songs.handle(type, action)) return;
    // The synth panel's and the drum panel's own actions (appSynth.js).
    if (synthActs.handle(type, action)) return;
    switch (type) {
      case A.ACTION_TOGGLE_MUTE:
        if (deps.mutedByAddress) return;
        settings.muted = !settings.muted;
        deps.saveSettings(settings);
        engine.setMuted(settings.muted);
        redraw('title');
        redraw('top');
        return;
      case A.ACTION_UNDO: store.undo(); return;
      case A.ACTION_REDO: store.redo(); return;
      case A.ACTION_CANCEL:
        closePopovers(ui);
        redraw('all');
        return;
      case A.ACTION_DELETE_SELECTION: {
        if (ui.focus !== 'mod' && patterns.deleteSelection()) return;
        const t = selected();
        if (t && ui.selectedMod && t.mods.some((m) => m.id === ui.selectedMod)) {
          store.request({ op: 'modRemove', trackId: t.id, modId: ui.selectedMod });
          ui.selectedMod = '';
        }
        return;
      }

      case A.ACTION_TRACK_ADD: addTrack(action.kind === 'drums' ? 'drums' : 'synth'); return;
      case A.ACTION_TRACK_SELECT:
        if (action.id !== ui.selectedTrack && store.song.tracks[action.id]) select(action.id);
        return;
      case A.ACTION_TRACK_REMOVE: removeTrack(action.id); return;
      case A.ACTION_TRACK_RENAME_START:
        if (!store.song.tracks[action.id]) return;
        ui.renaming = action.id;
        redraw('row', action.id);
        return;
      case A.ACTION_TRACK_RENAME: {
        const name = String(action.value || '').trim();
        ui.renaming = '';
        const t = store.song.tracks[action.id];
        if (t && name && name !== t.name) store.request({ op: 'trackSet', trackId: t.id, key: 'name', value: name });
        redraw('row', action.id);
        return;
      }
      case A.ACTION_TRACK_COLOR_OPEN:
        ui.colorFor = ui.colorFor === action.id ? '' : action.id;
        redraw('row', action.id);
        return;
      case A.ACTION_TRACK_COLOR:
        ui.colorFor = '';
        store.request({ op: 'trackSet', trackId: action.id, key: 'color', value: Number(action.color) });
        redraw('row', action.id);
        return;

      case A.ACTION_TAB_SELECT:
        if (action.group === 'lfo') { ui.lfoTab = Number(action.id) || 0; redraw('inst'); }
        else if (action.group === 'env') { ui.envTab = Number(action.id) || 0; redraw('inst'); }
        else if (action.group === 'presetTag') { ui.presetTag = action.id || ''; redraw('header'); redraw('browser'); }
        else {
          ui.tabs[action.group] = action.id;
          redraw('tables');
          // The export dialog's choices live in the top bar.
          if (String(action.group).startsWith('wav')) redraw('top');
        }
        return;
      case A.ACTION_PANE_TOGGLE: togglePane(String(action.id)); return;
      case A.ACTION_INSTRUMENT_OPEN:
        if (store.song.tracks[action.id] && action.id !== ui.selectedTrack) select(action.id);
        ui.instOpen = true;
        fitPanes(ui);
        redraw('all');
        return;
      case A.ACTION_INSTRUMENT_DOCK:
        ui.instMode = ui.instMode === 'docked' ? 'over' : 'docked';
        fitPanes(ui);
        redraw('all');
        return;
      case A.ACTION_PANE_RESIZE:
        ui.paneSize[action.above] = Math.round(action.aboveSize);
        ui.paneSize[action.below] = Math.round(action.belowSize);
        redraw('layout');
        return;
      case A.ACTION_SOUND_DRAG:
        ui.soundDrag = action.phase === 'end' ? null : action;
        redraw('ghost');
        if (action.phase !== 'move') redraw('browser');
        return;
      case A.ACTION_SOUND_DROP: soundDrop(action.sound); return;
      case A.ACTION_CHOICE_OPEN: {
        if (!action.target) return;
        const key = action.target.scope + '|' + action.target.param;
        ui.openChoice = ui.openChoice === key ? '' : key;
        redraw('inst');
        // Effects' choices live in the racks (mixer and instrument window).
        if (String(action.target.scope).startsWith('fx:')) redraw('fx');
        return;
      }

      case A.ACTION_PARAM_CHANGE: paramChange(action); return;
      case A.ACTION_LFO_SHAPE_CHANGE: {
        const t = store.song.tracks[action.target.scope];
        if (t && t.kind === 'synth') store.request({ op: 'lfoSet', trackId: t.id, index: action.target.index, shape: action.shape }, { gesture: action.gesture });
        return;
      }
      case A.ACTION_SURFACE_HOVER:
        if (action.surface === 'lfoShape') { ui.lfoHover = action.target; redraw('lfos'); }
        return;
      case A.ACTION_MOD_DRAG: {
        const before = ui.modDrag;
        ui.modDrag = action.phase === 'end' ? null : action;
        const overChanged = !before || !ui.modDrag || JSON.stringify(before.over) !== JSON.stringify(ui.modDrag.over);
        redraw(overChanged ? 'drag' : 'ghost');
        return;
      }
      case A.ACTION_MOD_ASSIGN: ui.focus = 'mod'; modAssign(action); return;
      case A.ACTION_MOD_SELECT: ui.selectedMod = action.id; ui.focus = 'mod'; redraw('mods'); return;
      case A.ACTION_PAD_PLAY:
        // A pad name in the sequencer names its track; the drum panel's pads do not.
        if (action.track) ui.focus = 'seq';
        padPlay(Number(action.pad), action.track || ui.selectedTrack);
        return;
      case A.ACTION_MOD_REMOVE: {
        const t = selected();
        if (t) store.request({ op: 'modRemove', trackId: t.id, modId: action.id });
        if (ui.selectedMod === action.id) ui.selectedMod = '';
        return;
      }

      case A.ACTION_PRESET_OPEN: ui.presetOpen = !ui.presetOpen; redraw('header'); return;
      case A.ACTION_PRESET_LOAD: loadSound(action.id); return;

      case A.ACTION_PRESET_STEP: stepPreset(Number(action.dir) < 0 ? -1 : 1); return;
      case A.ACTION_PATCH_INIT: loadPatch({ id: 'init', name: 'Init', params: {}, mods: [], lfos: [] }); return;

      case A.ACTION_NOTE_ON: noteOn(action.pitch, action.vel, !!action.exact); return;
      case A.ACTION_NOTE_OFF: noteOff(action.pitch); return;
      case A.ACTION_OCTAVE_CHANGE: ui.pcBase = action.base; redraw('piano'); return;
      default: return;
    }
  }

  // ---------------------------------------------------------------- after every song change

  /**
   * Marks the patch of a synth track as changed since it was loaded.
   * @param {string} trackId
   * @returns {void}
   */
  function touchPatch(trackId) {
    const t = store.song.tracks[trackId];
    if (!t || t.kind !== 'synth') return;
    const p = ui.patch[trackId] || { id: '', name: 'Init', changed: false };
    p.changed = true;
    ui.patch[trackId] = p;
  }

  /**
   * Says what an edit changed on screen.
   * @param {Edit} edit
   * @returns {void}
   */
  function redrawFor(edit) {
    const sel = ui.selectedTrack;
    switch (edit.op) {
      case 'songSet': redraw('top'); redraw('mixer'); if (edit.key === 'swing') redraw('seq'); return;
      case 'trackSet':
        redraw('row', edit.trackId);
        redraw('mixer');
        if (edit.key === 'name' || edit.key === 'color') { redraw('clips'); redraw('fx'); }
        if (edit.trackId === sel) redraw('header');
        // Names, colours, mute and solo show in the sequencer and the playlist too.
        if (edit.key !== 'volume' && edit.key !== 'pan') { redraw('seq'); redraw('playlist'); }
        return;
      case 'paramSet':
        touchPatch(edit.trackId);
        if (edit.trackId === sel) { redraw('param', edit.param); redraw('header'); }
        if (store.song.tracks[edit.trackId] && store.song.tracks[edit.trackId].kind === 'drums' && edit.trackId === sel) redraw('inst');
        if (/^osc\d+\.table$/.test(edit.param)) ensureTables();
        // A pad set to another drum shows that drum's name on its sequencer row.
        if (/\.type$/.test(edit.param)) redraw('seq');
        return;
      case 'modAdd': case 'modRemove': case 'modSet':
        touchPatch(edit.trackId);
        if (edit.trackId === sel) { redraw('mods'); redraw('header'); }
        return;
      case 'lfoSet':
        touchPatch(edit.trackId);
        if (edit.trackId === sel) { redraw('lfos'); redraw('header'); }
        return;
      case 'patchLoad':
        if (edit.trackId === sel) { redraw('inst'); ensureTables(); }
        // A kit may bring pad names and drum types: the sequencer's rows show them.
        redraw('seq');
        return;
      case 'fxAdd': case 'fxRemove': case 'fxMove': case 'fxSet':
        redraw('fx');
        redraw('mixer');
        return;
      case 'noteAdd': case 'noteRemove': case 'noteSet': case 'rowSet': case 'patternAdd': case 'patternRemove':
      case 'patternRestore': case 'patternSet': case 'slotSet': case 'placeAdd': case 'placeRemove': case 'placeSet':
        redraw('panes');
        redraw('clips');
        return;
      default:
        redraw('all');
    }
  }

  /**
   * Called by main.js after every change the store announces (this player's, an undo, a
   * friend's, or a whole new song).
   * @param {Edit|null} edit
   * @param {{local: boolean, undo: boolean, replace?: boolean}} meta
   * @returns {void}
   */
  function afterEdit(edit, meta) {
    redraw('top');
    if (!edit || meta.replace) {
      ui.roll.sel.clear();
      ui.playlist.picked.clear();
      askSettle();
      redraw('all');
      return;
    }
    // An undone patch load leaves a patch nobody named: call it changed.
    if (edit.op === 'patchLoad' && meta.undo) touchPatch(edit.trackId);
    askSettle();
    redrawFor(edit);
  }

  let settleAsked = false;

  /**
   * Asks for the selection clean-up once the current change has settled. Online, a friend's own
   * waiting edits are taken back and put on again around every edit from the host, all inside one
   * call; a track just added is missing for a moment in between. Checking right after the whole
   * call (a microtask) sees the song as it really is.
   * @returns {void}
   */
  function askSettle() {
    if (settleAsked) return;
    settleAsked = true;
    queueMicrotask(settle);
  }

  /**
   * Forgets picks that are gone: the selected track (a neighbour is picked; the instrument window
   * follows it), the picked modulation route, the mixer strip, the open effect list, renaming,
   * the colour picker, and the picked notes and block.
   * @returns {void}
   */
  function settle() {
    settleAsked = false;
    const tracks = store.song.tracks;
    if (ui.selectedTrack && !tracks[ui.selectedTrack]) select(store.song.trackOrder[0] || '');
    else if (!ui.selectedTrack && store.song.trackOrder.length) select(store.song.trackOrder[0]);
    const t = selected();
    if (ui.selectedMod && (!t || !t.mods.some((m) => m.id === ui.selectedMod))) { ui.selectedMod = ''; redraw('mods'); }
    if (ui.mixerSel && ui.mixerSel !== 'master' && !tracks[ui.mixerSel]) { ui.mixerSel = ''; redraw('mixer'); }
    if (ui.fxAddOpen && ui.fxAddOpen !== 'master' && !tracks[ui.fxAddOpen]) { ui.fxAddOpen = ''; redraw('fx'); }
    if (ui.renaming && !tracks[ui.renaming]) ui.renaming = '';
    if (ui.colorFor && !tracks[ui.colorFor]) ui.colorFor = '';
    patterns.afterEdit();
  }

  const songActions = songs;
  return { handle, afterEdit, ensureTables, select, say: songActions.say, room: songActions.room };
}
