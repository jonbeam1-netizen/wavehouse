// app.js turns actions (from input/) into store edits, engine calls and uiState changes, and tells
// main.js which parts of the screen to redraw (ARCHITECTURE.md, "Input and views"). It is the only
// place that decides what an action means. The song changes only through store.request(edit);
// play, stop, pick, seek and loop only through the session store.

import { createTrack, copyPlain, TRACK_COLORS, RANGES } from './song/song.js';
import { closePopovers, patchOf } from './uiState.js';
import { createWindowActions } from './appWindows.js';
import { instWindowOf } from './windows.js';
import { presetsForTag } from './view/soundList.js';
import { createPatternActions } from './appPatterns.js';
import { createMixActions } from './appMix.js';
import { createSongActions } from './appSongs.js';
import { createSynthActions } from './appSynth.js';
import { createSamplerActions } from './appSampler.js';
import { createDrumPickActions } from './appDrumPick.js';
import { createSoundActions } from './appSounds.js';
import { createRecorder } from './appRecord.js';
import { createAutoActions } from './appAuto.js';
import { createBrowserActions } from './appBrowser.js';
import { createTapTempo } from './appTap.js';
import { createMineActions } from './appMine.js';
import { createPrefsActions } from './appPrefs.js';
import { soundEntry, dropOutcome } from './view/soundBank.js';
import { DRUM_BASE_PITCH } from './song/song.js';
import * as A from './input/actions.js';
import { word } from './view/words.js';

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
 * @property {ReturnType<typeof import('./windows.js').createWindowManager>} windows   the window manager
 * @property {import('./soundShelf.js').Shelf} [sounds]   players' own sounds on this PC (stage 4a); the
 *           sound actions of appSounds.js are made here when it is given (app.sounds)
 * @property {Object<string, any>} [words]   data/hints.json "screen" (batch 3: My sounds' sentences)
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
  A.ACTION_PLACE_SPLIT_AT_START, A.ACTION_LOOP_TO_PICKED, A.ACTION_TAP_TEMPO, A.ACTION_PATTERN_CLONE,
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
  /** @type {ReturnType<typeof createSamplerActions>|null} the sampler and the sound picker (made below) */
  let samplerActs = null;
  /** @type {any} players' own sounds: loading, the setting, the marks (appSounds.js; made below) */
  let ownSounds = null;
  /** @type {import('./input/midi.js').MidiLayer|null} the MIDI keyboard (the input layer's; main.js hands it over) */
  let midi = null;

  // Item 57: recording what you play, the metronome and the count-in (appRecord.js).
  const rec = createRecorder({
    defs, store, sessionStore, engine, ui, settings, saveSettings: deps.saveSettings, redraw,
    say: (text, error) => { if (songs) songs.say(text, error); },
  });

  /** @returns {Track|null} */
  function selected() {
    return store.song.tracks[ui.selectedTrack] || null;
  }

  /** @returns {boolean} a menu, dialog, drop list or picker is open */
  function popoverOpen() {
    const su = /** @type {any} */ (ui).synthUi;
    if (su && (su.ctlMenu || su.blockMenu)) return true;
    return ui.menu !== '' || ui.fxAddOpen !== '' || ui.openChoice !== '' || ui.presetOpen || ui.seqMenu !== null || ui.rollMenu !== null || ui.plMenu !== null || ui.patMenu !== null
      || ui.slotPop !== null || ui.routeMenu !== null || ui.routePop !== null || ui.stripMenu >= 0 || ui.soundMenu !== null || ui.drumPick !== null || ui.agree !== null || ui.titleSettings
      || ui.mine.ask !== null || ui.mine.renaming !== '';
  }

  /**
   * Asks the engine to report the mod sources of this track, so knobs and playheads move.
   * @param {string} trackId
   * @returns {void}
   */
  function watch(trackId) {
    if (typeof engine.watch === 'function') engine.watch(trackId);
  }

  /**
   * Fetches what the shown instruments draw: the wavetables of the selected synth, the sound of
   * every sampler whose window shows (appSampler.js).
   * @returns {void}
   */
  function ensureTables() {
    if (samplerActs) samplerActs.ensureShown();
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
    const changed = id !== ui.selectedTrack;
    // A MIDI keyboard's wheels play the picked instrument: the one left goes back to rest, the new
    // one takes where the wheels are now (item 57 B).
    if (changed && (ui.liveBend !== 0 || ui.liveWheel !== 0)) {
      if (ui.selectedTrack) { engine.bend(ui.selectedTrack, 0); engine.modWheel(ui.selectedTrack, 0); }
      if (id) { engine.bend(id, ui.liveBend); engine.modWheel(id, ui.liveWheel); }
    }
    ui.selectedTrack = id;
    // The piano roll shows this instrument now: its notes come into view.
    if (changed) { ui.roll.sel.clear(); ui.roll.fresh = []; patterns.centreRoll(); }
    // The mixer picks the mixer track this instrument plays into (as FL Studio does).
    const t = store.song.tracks[id];
    if (changed && t && ui.mixerSel !== t.mixer) { ui.mixerSel = t.mixer; ui.mixerSlot = -1; }
    ui.selectedMod = '';
    ui.presetOpen = false;
    ui.openChoice = '';
    watch(id);
    ensureTables();
    // While an instrument window is open, the picked track's instrument shows in it.
    wins.picked(id);
    redraw('tracks');
    redraw('inst');
    redraw('piano');
    redraw('browser');
    redraw('panes');
    redraw('mixer');
    // The others in the room see which track this player is on.
    if (songs) songs.selectionChanged();
  }

  // ---------------------------------------------------------------- song and tracks

  /**
   * The synth's Init patch (item 72): the preset "init" of data/presets.json, a bare saw on
   * oscillator 1; the param defaults if the data has none.
   * @returns {{id: string, name: string, params: Object<string, number>, mods: any[], lfos: any[], curves: any[]}}
   */
  function initPatch() {
    const p = defs.presets.synth.find((x) => x.id === 'init');
    return p ? { id: 'init', name: p.name || 'Init', params: Object.assign({}, p.params), mods: [], lfos: [], curves: [] } : { id: 'init', name: 'Init', params: {}, mods: [], lfos: [], curves: [] };
  }

  /**
   * Adds a track at the end and selects it. A new sampler plays the data's default built-in sound.
   * @param {'synth'|'drums'|'sampler'} kind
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
    const full = freeName(name || '', kind);
    const id = store.newId();
    const track = createTrack(defs, kind, id, full, color);
    // Item 72: a new synth starts from Init (data/presets.json "init": one plain saw, nothing else).
    if (kind === 'synth') Object.assign(track.params, initPatch().params);
    // Item 78: the name of its sound is in the song (format 12), the same for everyone.
    if (kind === 'synth') track.preset = { id: 'init', name: 'Init' };
    if (kind === 'sampler') track.preset = { id: 'smp-init', name: 'Init Sampler' };
    if (!store.request({ op: 'trackAdd', track }, { gesture })) return false;
    ui.patch[id] = patchOf(store.song.tracks[id]);
    select(id);
    return true;
  }

  /**
   * A name no instrument of the song has yet: the wanted one, numbered when it is taken
   * ("Kite Pluck 2"); without a wanted name "Synth 1", "Drums 1"...
   * @param {string} name   a name to start from (a sound's name), or ''
   * @param {'synth'|'drums'|'sampler'} kind
   * @param {string} [except]   an instrument whose own name does not count as taken
   * @returns {string}
   */
  function freeName(name, kind, except) {
    const song = store.song;
    const names = new Set(song.trackOrder.filter((id) => id !== except).map((id) => song.tracks[id].name));
    if (name && !names.has(name)) return name;
    const base = name || (kind === 'synth' ? 'Synth' : kind === 'sampler' ? 'Sampler' : 'Drums');
    let n = name ? 2 : 1;
    while (names.has(base + ' ' + n)) n++;
    return base + ' ' + n;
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

  // ---------------------------------------------------------------- the floating windows

  // What the windows' actions mean (appWindows.js): show, hide, front, move, resize, layouts, the
  // instrument windows and their tray.
  const wins = createWindowActions({
    ui, windows: deps.windows, store, settings, saveSettings: deps.saveSettings, redraw,
    select: (id) => select(id),
    say: (text, error) => { if (songs) songs.say(text, error); },
  });

  /**
   * @param {string} trackId
   * @returns {boolean} the track's instrument shows somewhere: it is picked, or has a window of its own
   */
  function instShows(trackId) {
    return trackId === ui.selectedTrack || instWindowOf(ui.win, trackId) !== '';
  }

  /**
   * A sound from the browser was dropped (view/soundBank.js dropOutcome says what it does, the
   * same words the screen showed while it was dragged):
   *   on an instrument's rows in the sequencer (zone 'seq:<trackId>') of the same kind (a synth
   *     sound on a synth, a kit on a kit, a sampler preset on a sampler): that instrument gets it;
   *   a built-in sound on a sampler's rows: the sampler plays it;
   *   a built-in sound or a sampler preset on one pad row of a kit ('pad:<trackId>:<pad>'): that
   *     pad plays its sound;
   *   anywhere else (empty space in the sequencer, its last line, another kind): a new instrument
   *     with it (a built-in sound makes a sampler).
   * Each is one undo step.
   * @param {string} soundId
   * @param {string} [zone]
   * @returns {void}
   */
  function soundDrop(soundId, zone) {
    const e = soundEntry(defs, soundId, store.song);
    const out = dropOutcome(store.song, defs, soundId, zone);
    if (!e || !out) return;
    const onto = out.trackId ? store.song.tracks[out.trackId] : null;
    if (out.act === 'patch' && onto) { replaceSound(onto, e.preset); return; }
    if (out.act === 'sound' && onto && e.sound && samplerActs) {
      if (samplerActs.soundOnto(onto, e.sound) && ui.selectedTrack !== onto.id) select(onto.id);
      return;
    }
    if (out.act === 'pad' && onto && e.sound && samplerActs) {
      if (samplerActs.padOnto(onto, out.pad, e.sound)) {
        ui.pad[onto.id] = out.pad;
        if (ui.selectedTrack !== onto.id) select(onto.id);
        redraw('inst');
      }
      return;
    }
    // The new instrument and its sound are one undo step.
    const gesture = 'drop-' + store.newId();
    if (!addTrack(out.kind, e.name, gesture)) {
      if (songs) songs.say('The song cannot hold more instruments.', true);
      return;
    }
    if ((e.kind === 'bank' || e.kind === 'file') && e.sound) {
      const t = selected();
      if (t) store.request({ op: 'batch', edits: [{ op: 'trackSet', trackId: t.id, key: 'sound', value: e.sound }, { op: 'trackSet', trackId: t.id, key: 'preset', value: { id: '', name: 'Init Sampler' } }] }, { gesture });
      if (t) touchPatch(t.id);
      ensureTables();
      return;
    }
    loadPatch(e.preset, gesture);
  }

  /**
   * Gives an instrument another sound (a sound dropped on its row in the sequencer). An instrument
   * that is still called after its sound takes the new sound's name with it. One undo step.
   * @param {Track} t
   * @param {any} preset
   * @returns {void}
   */
  function replaceSound(t, preset) {
    /** @type {Edit[]} */
    const edits = [patchEdit(t, preset)];
    const was = ui.patch[t.id];
    const plain = new RegExp('^(Synth|Drums|Sampler)( \\d+)?$').test(t.name);
    const afterSound = !!was && !!was.name && (t.name === was.name || (t.name.startsWith(was.name + ' ') && /^\d+$/.test(t.name.slice(was.name.length + 1))));
    if (plain || afterSound) {
      const name = freeName(preset.name, t.kind, t.id);
      if (name !== t.name) edits.push({ op: 'trackSet', trackId: t.id, key: 'name', value: name });
    }
    if (!store.request(edits.length === 1 ? edits[0] : { op: 'batch', edits })) return;
    ui.patch[t.id] = { id: preset.id, name: preset.name, changed: false };
    if (ui.selectedTrack !== t.id) select(t.id);
    ui.presetOpen = false;
    ui.selectedMod = '';
    ensureTables();
    redraw('all');
  }

  /**
   * The edit that loads a whole patch onto an instrument (a synth preset, or a drum kit).
   * @param {Track} t
   * @param {{params: Object, mods?: any[], lfos?: any[], curves?: any[], macroNames?: Object<string, string>}} preset
   * @returns {Edit}
   */
  function patchEdit(t, preset) {
    const p = /** @type {any} */ (preset);
    // Item 78: the preset's name goes with it into the song (format 12), so every player sees it.
    const named = { preset: { id: typeof p.id === 'string' ? p.id : '', name: typeof p.name === 'string' ? p.name : '' } };
    // Item 134: the macros' names go with the sound (a sound without names leaves every macro its own name).
    if (t.kind === 'synth') return Object.assign({ op: 'patchLoad', trackId: t.id, params: copyPlain(preset.params), mods: copyPlain(preset.mods || []), lfos: copyPlain(preset.lfos || []), curves: copyPlain(preset.curves || []), macroNames: copyPlain(p.macroNames || {}) }, named);
    // A sampler preset brings its sound (one without a sound keeps the sampler's own).
    if (t.kind === 'sampler') return Object.assign(p.sound ? { op: 'patchLoad', trackId: t.id, params: copyPlain(preset.params), sound: copyPlain(p.sound) } : { op: 'patchLoad', trackId: t.id, params: copyPlain(preset.params) }, named);
    return Object.assign({ op: 'patchLoad', trackId: t.id, params: copyPlain(preset.params), padNames: copyPlain(p.padNames || {}), padSounds: copyPlain(p.padSounds || {}) }, named);
  }

  /**
   * A click on a sound: load it on the selected track when the kinds match, else a new track. A
   * built-in sound of the bank: the selected sampler plays it, or the picked pad of the selected
   * kit; else a new sampler with it.
   * @param {string} id   a preset id, "bank:<id>" or "file:<id>" (view/soundBank.js)
   * @returns {void}
   */
  function loadSound(id) {
    const e = soundEntry(defs, id, store.song);
    if (!e) return;
    const t = selected();
    if ((e.kind === 'bank' || e.kind === 'file') && e.sound && t && samplerActs) {
      if (t.kind === 'sampler') { samplerActs.soundOnto(t, e.sound); redraw('inst'); return; }
      if (t.kind === 'drums') { samplerActs.padOnto(t, ui.pad[t.id] || 0, e.sound); redraw('inst'); return; }
    }
    if (t && t.kind === e.kind) loadPatch(e.preset);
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
    const ok = store.request(patchEdit(t, preset), { gesture });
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
    // A sampler steps through the sampler presets (its list has no kinds).
    const list = t.kind === 'sampler' ? presetsForTag(defs.presets.sampler || [], '', ui) : presetsForTag(defs.presets.synth, ui.presetTag, ui);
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
    // A mixer strip's fader, pan, mute or solo ('mix:<n>', 0 = the master).
    if (scope.startsWith('mix:')) { const mt = song.mixer[Number(scope.slice(4))]; return mt ? /** @type {any} */ (mt)[param] : undefined; }
    if (scope.startsWith('track:')) { const t = song.tracks[scope.slice(6)]; return t ? /** @type {any} */ (t)[param] : undefined; }
    // An instrument's arpeggiator ('arp:<trackId>', item 69).
    if (scope.startsWith('arp:')) { const t = song.tracks[scope.slice(4)]; return t && t.arp ? /** @type {any} */ (t.arp)[param] : undefined; }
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
    else if (scope.startsWith('track:')) { redraw('row', scope.slice(6)); redraw('mixer'); redraw('seq'); if (param === 'mixer') redraw('header'); }
    else if (scope.startsWith('mix:') || scope.startsWith('slot:') || scope.startsWith('route:')) redraw('mixer');
    else if (scope.startsWith('mod:') || scope.startsWith('modsrc:')) redraw('mods');
    else if (scope.startsWith('arp:')) redraw('inst');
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

    // An instrument's effect, or an effect in a mixer slot: a knob, choice or switch (appMixer.js
    // turns it into an fxSet, or a mixFxSet / mixFxParam).
    if (scope.startsWith('fx:') || scope.startsWith('slot:')) {
      const fe = scope.startsWith('fx:') ? mix.fxEdit(scope, param, value) : mix.slotEdit(scope, param, value);
      if (fe) store.request(fe, { gesture: a.gesture });
      else redraw(scope.startsWith('fx:') ? 'fx' : 'mixer');
      if (a.via === 'list') redraw('fx');
      return;
    }

    // A route knob at the foot of a mixer strip ('route:<from>:<to>', param 'amount'): how much
    // of one mixer track goes into another (appMixer.js turns it into a mixRouteSet).
    if (scope.startsWith('route:')) {
      const re = mix.routeEdit(scope, param, value);
      if (re) store.request(re, { gesture: a.gesture });
      else redraw('mixer');
      return;
    }

    // Item 78: a solo switched any other way than a click (a key, a drag over the switches) is this
    // player's own too: never in the song.
    if (param === 'solo' && (scope.startsWith('track:') || scope.startsWith('mix:'))) {
      const on = value >= 0.5;
      if (scope.startsWith('track:')) { if (on) ui.solo.tracks.add(scope.slice(6)); else ui.solo.tracks.delete(scope.slice(6)); }
      else if (Number(scope.slice(4)) > 0) { if (on) ui.solo.mixer.add(Number(scope.slice(4))); else ui.solo.mixer.delete(Number(scope.slice(4))); }
      redraw('solo');
      redraw('seq');
      redraw('mixer');
      return;
    }

    /** @type {Edit|null} */
    let edit = null;
    if (scope === 'song') edit = { op: 'songSet', key: param, value };
    else if (scope.startsWith('mix:')) {
      // A mixer strip's fader, pan, mute or solo (0 = the master), or the master's safety limiter switch and ceiling.
      const v = param === 'mute' || param === 'solo' || param === 'limiter' ? value >= 0.5 : value;
      edit = { op: 'mixSet', mixer: Number(scope.slice(4)), key: param, value: v };
    } else if (scope.startsWith('track:')) {
      const v = param === 'mute' || param === 'solo' ? value >= 0.5 : param === 'mixer' ? Math.round(value) : value;
      edit = { op: 'trackSet', trackId: scope.slice(6), key: param, value: v };
      // The number box of the picked instrument: the mixer's picked strip follows it.
      const trackId = scope.slice(6);
      if (param === 'mixer' && trackId === ui.selectedTrack && store.song.mixer[v]) {
        if (ui.mixerSel !== v) ui.mixerSlot = -1;
        ui.mixerSel = v;
      }
    } else if (scope.startsWith('mod:')) {
      edit = { op: 'modSet', trackId: scope.slice(4), modId: param, key: 'amount', value: Math.min(RANGES.amount.max, Math.max(RANGES.amount.min, value)) };
      ui.selectedMod = param;
    } else if (scope.startsWith('modsrc:')) {
      const src = defs.synth.sources[Math.round(value)];
      if (src) edit = { op: 'modSet', trackId: scope.slice(7), modId: param, key: 'source', value: src.id };
    } else if (scope.startsWith('arp:')) {
      // Item 69: a knob or choice of the instrument's arpeggiator (a choice is stored as its index).
      const def = defs.arp.byId[param];
      if (def && store.song.tracks[scope.slice(4)]) edit = { op: 'arpSet', trackId: scope.slice(4), key: param, value: def.kind === 'number' && !def.step ? value : Math.round(value) };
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
    // Item 134 (B3): an LFO or a random source dragged onto a knob moves it one way, up from where it
    // stands (both ways is the route's own switch). Other sources keep what they give.
    /** @type {any} */
    const mod = { id, source: a.source, target: def.id, amount: NEW_MOD_AMOUNT };
    if (/^(lfo|rnd)\d+$/.test(String(a.source))) mod.way = 'one';
    if (store.request({ op: 'modAdd', trackId: t.id, mod })) {
      ui.selectedMod = id;
      redraw('mods');
    }
  }

  // ---------------------------------------------------------------- notes

  /**
   * Keys held now: the pitch the key or click asked for -> the track and pitch that sound, and the
   * recording tag when the note is being recorded (item 57 A).
   * @type {Map<number, {trackId: string, pitch: number, tag: number|undefined}>}
   */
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
   * runs over the pads in order; a MIDI keyboard's keys from C1 (36) hit the pads in order, and
   * round again above and below. `exact` pitches (the piano roll's keys, the pads) are played as
   * they are. While recording (item 57 A) the note gets a tag, so the sound thread says where it
   * was played and it is written into the picked pattern when its key comes up.
   * @param {number} pitch
   * @param {number} vel
   * @param {boolean} exact
   * @param {string} [via]   'midi' for a MIDI keyboard
   * @param {number} [pad]    item 149: a PC key's own pad (data/keymap.json "pads"; 0 = pad 1)
   * @returns {void}
   */
  function noteOn(pitch, vel, exact, via, pad) {
    const t = selected();
    // Item 26: a key played while the sound engine is still starting (right after New song) is
    // kept by the engine and played the moment it is up, not lost.
    const status = engine.info().status;
    if (!t || (status !== 'running' && status !== 'starting')) return;
    let play = pitch;
    if (t.kind === 'drums' && !exact) {
      const n = defs.drums.pads.length;
      if (!n) return;
      // Item 149: a PC key says its pad (both key rows start on pad 1 with 16 pads); else the
      // pitch counts from C1 (MIDI) or the PC piano's lowest key.
      const from = via === 'midi' ? DRUM_BASE_PITCH : ui.pcBase;
      const at = via !== 'midi' && Number.isInteger(pad) ? /** @type {number} */ (pad) : pitch - from;
      play = DRUM_BASE_PITCH + (((at % n) + n) % n);
    }
    const was = sounding.get(pitch);
    if (was) { engine.noteOff(was.trackId, was.pitch, was.tag); rec.noteOff(was.tag); }
    const tag = rec.noteOn(t, play, vel);
    engine.noteOn(t.id, play, vel, tag);
    sounding.set(pitch, { trackId: t.id, pitch: play, tag });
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
    engine.noteOff(s.trackId, s.pitch, s.tag);
    rec.noteOff(s.tag);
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
    showWindow: (id) => wins.show(id),
    say: (text, error) => { if (songs) songs.say(text, error); },
    beforePlay: () => rec.beforePlay(),
    roomIds: () => {
      const r = songs ? songs.room() : null;
      const st = r ? r.status() : null;
      return st && st.role !== 'none' && st.me ? { me: st.me, ids: st.players.map((p) => p.id) } : null;
    },
  });
  // Item 58: automation clips ("Automate" on a control's menu, the Automation window).
  // Batch 1: the Browser's preview and search boxes (appBrowser.js), and Tap tempo (appTap.js).
  const browserActs = createBrowserActions({ defs, store, engine, ui, settings, saveSettings: deps.saveSettings, redraw, patchEdit: (t, p) => patchEdit(t, p) });
  const tapTempo = createTapTempo({ defs, store, engine, ui, redraw });
  // Batch 3: My sounds, the player's own presets (appMine.js), and Settings' own defaults (appPrefs.js).
  const mine = createMineActions({
    defs, store, ui, redraw, filesConfig: deps.filesConfig, words: deps.words,
    say: (text, error) => { if (songs) songs.say(text, error); },
  });
  /** @type {((n: number) => {octave: number, base: number})|null} the input layer's setOctave (setPiano) */
  let pianoOctave = null;
  const prefs = createPrefsActions({ ui, settings, saveSettings: deps.saveSettings, redraw, piano: () => pianoOctave });

  const autos = createAutoActions({
    defs, store, sessionStore, ui, redraw, position: deps.position,
    showWindow: (id) => wins.show(id),
    say: (text, error) => { if (songs) songs.say(text, error); },
  });
  const mix = createMixActions({ defs, store, sessionStore, ui, redraw, position: deps.position, select, showWindow: (id) => wins.show(id), openEffect: (fxId) => wins.openEffect(fxId) });
  songs = createSongActions({
    defs, store, sessionStore, engine, ui, settings, redraw, select, position: deps.position,
    library: deps.library, autosave: deps.autosave, filesConfig: deps.filesConfig, netTiming: deps.netTiming, version: deps.version,
    sessionPosition: deps.sessionPosition,
    freshLayout: () => wins.fresh(),
    sounds: deps.sounds, // stage 4a: players' own sounds (room, song files)
    // stage 4b: the room tells when sounds move, and the question asked on the way into a room
    soundsMoved: () => { if (ownSounds) ownSounds.roomChanged(); },
  });

  const synthActs = createSynthActions({ defs, store, ui, settings, saveSettings: deps.saveSettings, redraw, selected, ensureTables, act: (type, a) => handle(type, a) });
  // Item 146: the pad's Drum picker.
  const drumPick = createDrumPickActions({ defs, store, ui, redraw, act: (type, a) => handle(type, a) });
  samplerActs = createSamplerActions({
    defs, store, engine, ui, redraw, freeName, select,
    fileSamples: (id) => (ownSounds ? ownSounds.fileSamples(id) : Promise.resolve(null)),
  });
  // Players' own sound files (stage 4): loading, the setting, the marks; its actions come first.
  if (deps.sounds) {
    const sa = samplerActs;
    ownSounds = createSoundActions({
      defs, store, engine, settings, shelf: deps.sounds, room: () => (songs ? songs.room() : null), redraw,
      ui, say: (text, error) => { if (songs) songs.say(text, error); },
      sampler: sa,
      addTrack: (kind, name, gesture) => addTrack(kind, name, gesture),
      goOn: (then) => handle(then === 'host' ? A.ACTION_HOST : A.ACTION_JOIN, { type: then === 'host' ? A.ACTION_HOST : A.ACTION_JOIN }),
      shows: (trackId) => instShows(trackId) && instWindowOf(ui.win, trackId) !== '',
    });
    ownSounds.refresh();
  }

  // ---------------------------------------------------------------- actions

  /**
   * The one action handler (input/input.js calls it).
   * @param {string} type
   * @param {any} a
   * @returns {void}
   */
  function handle(type, a) {
    const action = a || { type };
    // Item 146: while the Drum picker is open, Up and Down step through its list (the arrow keys'
    // nudge shortcuts mean that there; the keys themselves are read by the input layer only).
    if (ui.drumPick && (type === A.ACTION_NUDGE_UP || type === A.ACTION_NUDGE_DOWN)) {
      drumPick.handle(A.ACTION_DRUM_PICK_STEP, { type: A.ACTION_DRUM_PICK_STEP, dir: type === A.ACTION_NUDGE_UP ? '-1' : '1', via: 'key' });
      return;
    }
    // While a menu, dialog or drop list is open, the keyboard's shortcuts do nothing (Escape closes
    // it). Their backdrop already catches the mouse, so these can only come from keys here. A MIDI
    // keyboard still plays (a player tries it out in Settings).
    if (KEY_SHORTCUTS.has(type) && popoverOpen() && action.via !== 'midi') return;
    // Batch 1: Ctrl+S saves the song only where there is one to save (not on the title screen).
    if (type === A.ACTION_SAVE_FILE && action.via === 'key' && ui.screen !== 'work') return;
    if (browserActs.handle(type, action)) return;
    if (tapTempo.handle(type, action)) return;
    if (mine.handle(type, action)) return;
    if (prefs.handle(type, action)) return;
    // Item 57: the record button, the metronome, the count-in, snap while recording.
    if (rec.handle(type, action)) return;
    // Item 58: automation clips and the Automation window (appAuto.js).
    if (autos.handle(type, action)) return;
    // Players' own sound files: loads, the setting, the question on the way into a room (appSounds.js).
    if (ownSounds && ownSounds.handle(type, action)) return;
    // Patterns, notes, the timeline and the play modes first (appPatterns.js).
    if (patterns.handle(type, action)) return;
    // The mixer and effects (appMix.js); songs, files and online play (appSongs.js).
    if (mix.handle(type, action)) return;
    if (songs && songs.handle(type, action)) return;
    // The floating windows, their layouts and the instrument tray (appWindows.js).
    if (wins.handle(type, action)) return;
    // The sampler's and the sound picker's own actions (appSampler.js).
    if (samplerActs && samplerActs.handle(type, action)) return;
    // The synth panel's and the drum panel's own actions (appSynth.js).
    if (synthActs.handle(type, action)) return;
    // Item 146: the pad's Drum picker (appDrumPick.js).
    if (drumPick.handle(type, action)) return;
    switch (type) {
      case A.ACTION_TOGGLE_MUTE:
        if (deps.mutedByAddress) return;
        settings.muted = !settings.muted;
        deps.saveSettings(settings);
        engine.setMuted(settings.muted);
        redraw('title');
        redraw('top');
        return;
      // Item 64: the phone bar's sticky keys, as the input layer latched them (only lit here).
      case A.ACTION_STICKY_MODS:
        ui.sticky = { shift: !!action.shift, ctrl: !!action.ctrl, alt: !!action.alt };
        redraw('top');
        return;
      // Item 74: one Compact switch for the Sequencer and the Playlist, kept on this PC.
      case A.ACTION_COMPACT_TOGGLE:
        ui.compact = !ui.compact;
        settings.compact = ui.compact;
        deps.saveSettings(settings);
        redraw('seq');
        redraw('playlist');
        return;
      // Item 119: the scope behind the windows, this player's own, kept on this PC. The engine
      // listens to the music's left and right only while it is on.
      case A.ACTION_SCOPE_TOGGLE:
        settings.scope = !settings.scope;
        deps.saveSettings(settings);
        engine.scopeListen(settings.scope);
        redraw('top');
        return;
      // Batch 2 (item 22 H): one Follow switch for the Playlist and the Piano roll, kept on this PC.
      case A.ACTION_FOLLOW_TOGGLE:
        ui.follow = !ui.follow;
        settings.follow = ui.follow;
        deps.saveSettings(settings);
        ui.followHeld.playlist = ui.followHeld.roll = false;
        redraw('playlist');
        redraw('roll');
        return;
      case A.ACTION_UNDO: store.undo(); stepNote(); return;
      case A.ACTION_REDO: store.redo(); stepNote(); return;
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

      case A.ACTION_TRACK_ADD: addTrack(action.kind === 'drums' ? 'drums' : action.kind === 'sampler' ? 'sampler' : 'synth'); return;
      case A.ACTION_TRACK_SELECT:
        if (action.id !== ui.selectedTrack && store.song.tracks[action.id]) select(action.id);
        return;
      case A.ACTION_TRACK_REMOVE: removeTrack(action.id); return;
      case A.ACTION_TRACK_RENAME: {
        const name = String(action.value || '').trim();
        const t = store.song.tracks[action.id];
        if (t && name && name !== t.name) store.request({ op: 'trackSet', trackId: t.id, key: 'name', value: name });
        // Item 124: typed on an instrument window's title bar: the bar shows the name again.
        if (ui.instRenaming) { ui.instRenaming = ''; redraw('header'); }
        redraw('row', action.id);
        return;
      }
      case A.ACTION_TRACK_COLOR:
        store.request({ op: 'trackSet', trackId: action.id, key: 'color', value: Number(action.color) });
        redraw('row', action.id);
        return;

      case A.ACTION_TAB_SELECT:
        if (action.group === 'lfo') { ui.lfoTab = Number(action.id) || 0; redraw('inst'); }
        else if (action.group === 'env') { ui.envTab = Number(action.id) || 0; redraw('inst'); }
        // Item 69: an arpeggiator's direction buttons ('arp:<trackId>', the id is the direction's index).
        else if (String(action.group).startsWith('arp:')) {
          const trackId = String(action.group).slice(4);
          const t = store.song.tracks[trackId];
          const v = Number(action.id);
          if (t && t.arp && Number.isFinite(v) && t.arp.mode !== v) store.request({ op: 'arpSet', trackId, key: 'mode', value: v });
          redraw('inst');
        }
        else if (action.group === 'presetTag') { ui.presetTag = action.id || ''; redraw('header'); redraw('browser'); }
        // Item 81: the style filter of the synth sounds (a preset pack: trap, house...).
        else if (action.group === 'presetGenre') { ui.presetGenre = action.id || ''; redraw('header'); redraw('browser'); }
        // Item 58: the song's pan law (Song ▸ Settings). A named edit, so friends get it and undo takes it back.
        else if (action.group === 'panLaw') {
          if ((action.id === 'old' || action.id === 'even') && store.song.panLaw !== action.id) store.request({ op: 'songSet', key: 'panLaw', value: action.id });
          redraw('top');
        }
        else {
          ui.tabs[action.group] = action.id;
          redraw('tables');
          // The export dialog's choices live in the top bar.
          if (String(action.group).startsWith('wav')) redraw('top');
        }
        return;
      case A.ACTION_SOUND_DRAG:
        ui.soundDrag = action.phase === 'end' ? null : action;
        redraw('ghost');
        if (action.phase !== 'move') redraw('browser');
        return;
      case A.ACTION_SOUND_DROP: soundDrop(action.sound, action.zone); return;
      case A.ACTION_CHOICE_OPEN: {
        if (!action.target) return;
        const key = action.target.scope + '|' + action.target.param;
        ui.openChoice = ui.openChoice === key ? '' : key;
        redraw('inst');
        // Effects' choices live in the racks (mixer and instrument window).
        if (String(action.target.scope).startsWith('fx:')) redraw('fx');
        // Item 139: a mixer effect's controls (its slot and its own window) are named slot:….
        else if (String(action.target.scope).startsWith('slot:')) redraw('mixer');
        return;
      }

      case A.ACTION_PARAM_CHANGE: paramChange(action); return;
      case A.ACTION_LFO_SHAPE_CHANGE: {
        const t = store.song.tracks[action.target.scope];
        // The same editor draws the velocity and note curves (song format 13): their target says curve.
        const op = action.target.curve ? 'curveSet' : 'lfoSet';
        if (t && t.kind === 'synth') store.request({ op, trackId: t.id, index: action.target.index, shape: action.shape }, { gesture: action.gesture });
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
      // The title screen's small settings panel (players' own sounds, stage 4).
      case A.ACTION_SETTINGS: ui.titleSettings = !ui.titleSettings; redraw('title'); return;
      case A.ACTION_PRESET_LOAD: loadSound(action.id); return;

      case A.ACTION_PRESET_STEP: stepPreset(Number(action.dir) < 0 ? -1 : 1); return;
      case A.ACTION_PATCH_INIT: loadPatch(initPatch()); return;

      case A.ACTION_NOTE_ON: noteOn(action.pitch, action.vel, !!action.exact, action.via, action.pad); return;
      case A.ACTION_NOTE_OFF: noteOff(action.pitch); return;
      // The piano roll's keys carry the PC keys' letters too (batch 1).
      case A.ACTION_OCTAVE_CHANGE: ui.pcBase = action.base; redraw('piano'); redraw('roll'); return;

      // Item 57 B: a MIDI keyboard. Which one plays is this player's own (Settings).
      case A.ACTION_MIDI_PICK: {
        const id = typeof action.id === 'string' ? action.id : '';
        settings.midiInput = id;
        deps.saveSettings(settings);
        if (midi) midi.use(id);
        if (!id) liveRest();
        redraw('top');
        redraw('title');
        return;
      }
      case A.ACTION_MIDI_STATUS:
        ui.midi = { state: action.state || 'off', devices: Array.isArray(action.devices) ? action.devices : [], choice: String(action.choice || '') };
        redraw('top');
        redraw('title');
        return;
      case A.ACTION_PITCH_BEND: {
        const v = Math.max(-1, Math.min(1, Number(action.value) || 0));
        ui.liveBend = v;
        if (ui.selectedTrack) engine.bend(ui.selectedTrack, v);
        return;
      }
      case A.ACTION_MOD_WHEEL: {
        const v = Math.max(0, Math.min(1, Number(action.value) || 0));
        ui.liveWheel = v;
        if (ui.selectedTrack) engine.modWheel(ui.selectedTrack, v);
        return;
      }
      default: return;
    }
  }

  /**
   * Item 78: after an undo or redo that left something out (a friend changed or removed it since), a
   * short note says so. Nothing is said when the whole step was done.
   * @returns {void}
   */
  function stepNote() {
    const r = store.lastReport();
    if (!r || (r.friend === 0 && r.gone === 0)) return;
    const key = r.done === 0 ? 'Nothing' : r.friend > 0 ? 'Friend' : 'Gone';
    if (songs) songs.say(word('notes', r.kind + key), false);
  }

  // ---------------------------------------------------------------- after every song change

  /**
   * Item 78: an edit that names an instrument's sound (patchLoad with its preset, trackSet preset, a
   * new or restored instrument): its name as the song now holds it, not changed.
   * @param {Edit} edit
   * @returns {void}
   */
  function presetsSeen(edit) {
    const e = /** @type {any} */ (edit);
    if (!e) return;
    if (e.op === 'batch' && Array.isArray(e.edits)) { for (const x of e.edits) presetsSeen(x); return; }
    let id = '';
    if ((e.op === 'patchLoad' && e.preset) || (e.op === 'trackSet' && e.key === 'preset')) id = e.trackId;
    else if ((e.op === 'trackAdd' || e.op === 'trackRestore') && e.track) id = e.track.id;
    else if (e.op === 'trackRemove') { ui.solo.tracks.delete(e.trackId); return; }
    if (id && store.song.tracks[id]) ui.patch[id] = patchOf(store.song.tracks[id]);
  }

  /**
   * Marks the patch of a synth track as changed since it was loaded.
   * @param {string} trackId
   * @returns {void}
   */
  function touchPatch(trackId) {
    const t = store.song.tracks[trackId];
    if (!t || (t.kind !== 'synth' && t.kind !== 'sampler')) return;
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
    switch (edit.op) {
      case 'songSet': redraw('top'); redraw('mixer'); if (edit.key === 'swing') redraw('seq'); return;
      case 'trackSet':
        redraw('row', edit.trackId);
        redraw('mixer');
        // The mixer strips name their instruments; the effects pages say which mixer track follows.
        if (edit.key === 'name' || edit.key === 'color' || edit.key === 'mixer') redraw('fx');
        if (instShows(edit.trackId)) redraw('header');
        // Names, colours, mute and solo show in the sequencer and the playlist too.
        if (edit.key !== 'volume' && edit.key !== 'pan') { redraw('seq'); redraw('playlist'); }
        // A sampler's sound: its window shows the new wave (fetched once).
        if (edit.key === 'sound') { touchPatch(edit.trackId); ensureTables(); if (instShows(edit.trackId)) redraw('inst'); }
        return;
      case 'paramSet':
        touchPatch(edit.trackId);
        if (instShows(edit.trackId)) { redraw('param', edit.param); redraw('header'); }
        if (store.song.tracks[edit.trackId] && store.song.tracks[edit.trackId].kind === 'drums' && instShows(edit.trackId)) redraw('inst');
        if (/^osc\d+\.table$/.test(edit.param)) ensureTables();
        // A pad set to another drum shows that drum's name on its sequencer row.
        if (/\.type$/.test(edit.param)) redraw('seq');
        return;
      case 'arpSet':
        // Item 69: the arp is a setting of the instrument, not of its patch (a preset leaves it alone).
        if (instShows(edit.trackId)) redraw('inst');
        return;
      case 'modAdd': case 'modRemove': case 'modSet':
        touchPatch(edit.trackId);
        if (instShows(edit.trackId)) { redraw('mods'); redraw('header'); }
        return;
      case 'lfoSet': case 'curveSet':
        touchPatch(edit.trackId);
        if (instShows(edit.trackId)) { redraw('lfos'); redraw('header'); }
        return;
      case 'patchLoad':
        if (instShows(edit.trackId)) { redraw('inst'); ensureTables(); }
        // A kit may bring pad names and drum types: the sequencer's rows show them.
        redraw('seq');
        return;
      case 'fxAdd': case 'fxRemove': case 'fxMove': case 'fxSet':
        redraw('fx');
        redraw('mixer');
        return;
      case 'mixSet':
        // A mixer track's name or colour also shows in the number boxes' menus and the effects pages.
        redraw('fx');
        redraw('mixer');
        if (edit.key === 'name' || edit.key === 'color') { redraw('seq'); redraw('header'); }
        return;
      case 'mixFxPut': case 'mixFxRemove': case 'mixFxMove': case 'mixFxSet': case 'mixFxParam':
      case 'mixRouteSet': case 'mixRouteRemove': case 'mixRouteOnly':
        redraw('mixer');
        return;
      case 'noteAdd': case 'noteRemove': case 'noteSet': case 'rowSet':
        // Item 78: notes of another pattern than the one picked here do not show in the sequencer or
        // the piano roll; the playlist draws every pattern's notes in its blocks.
        if (edit.patternId === ui.patternId) { redraw('seq'); redraw('roll'); }
        redraw('playlist');
        return;
      case 'patternAdd': case 'patternRemove':
      case 'patternRestore': case 'patternSet': case 'patternFit': case 'patternMove': case 'patternDup':
      case 'placeAdd': case 'placeRemove': case 'placeSet':
        redraw('panes');
        redraw('auto');
        return;
      case 'laneSet':
        // Batch 4: a lane muted or unmuted (its light, its blocks dimmed; automation on it stops).
        redraw('playlist');
        redraw('auto');
        return;
      case 'batch':
        // Each part says what it changed (a group drag no longer redraws everything).
        if (Array.isArray(edit.edits) && edit.edits.length > 0) { for (const e of edit.edits) if (e && typeof e === 'object') redrawFor(e); return; }
        redraw('all');
        return;
      case 'autoAdd': case 'autoRemove': case 'autoRestore': case 'autoSet':
      case 'autoPointAdd': case 'autoPointRemove': case 'autoPointSet':
        redraw('playlist');
        redraw('auto');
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
      // Back in the room (item 78): the song is the host's with this player's own edits on it again,
      // so what was picked stays picked (the screens leave out what is gone).
      if (!meta.rejoin) {
        ui.roll.sel.clear();
        ui.playlist.picked.clear();
      }
      // The names of the instruments' sounds come with the song (format 12); a name already shown
      // here keeps whether it was changed.
      for (const id of store.song.trackOrder) {
        const now = patchOf(store.song.tracks[id]);
        const was = ui.patch[id];
        ui.patch[id] = was && was.id === now.id && was.name === now.name ? was : now;
      }
      // Solos of instruments that are gone are let go.
      for (const id of Array.from(ui.solo.tracks)) if (!store.song.tracks[id]) ui.solo.tracks.delete(id);
      askSettle();
      redraw('all');
      return;
    }
    // Item 78: a sound's name given (by anyone): the name the song now holds, not changed.
    presetsSeen(edit);
    // An undone patch load leaves a patch nobody named: call it changed.
    if (edit.op === 'patchLoad' && meta.undo) touchPatch(edit.trackId);
    // The same for a sound dropped on an instrument's row (a batch: the patch, and the new name).
    if (edit.op === 'batch' && meta.undo) for (const e of edit.edits || []) if (e && e.op === 'patchLoad') touchPatch(e.trackId);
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
    // The picked slot whose effect is gone (removed, moved away by a friend, undone).
    const strip = store.song.mixer[ui.mixerSel];
    if (!strip) { ui.mixerSel = 0; ui.mixerSlot = -1; redraw('mixer'); }
    else if (ui.mixerSlot >= 0 && !strip.slots[ui.mixerSlot]) { ui.mixerSlot = -1; redraw('mixer'); }
    if (ui.routeMenu && !tracks[ui.routeMenu.trackId]) { ui.routeMenu = null; redraw('seq'); redraw('header'); }
    if (ui.fxAddOpen && !tracks[ui.fxAddOpen]) { ui.fxAddOpen = ''; redraw('fx'); }
    // A new track gets its bar in the instrument tray; a removed one loses bar and window.
    wins.tracksChanged();
    // An effect window whose effect is gone closes (item 116).
    wins.effectsChanged();
    patterns.afterEdit();
    autos.afterEdit();
  }

  /** The wheels of the MIDI keyboard back to rest on the picked instrument. @returns {void} */
  function liveRest() {
    if (ui.liveBend === 0 && ui.liveWheel === 0) return;
    ui.liveBend = 0;
    ui.liveWheel = 0;
    if (ui.selectedTrack) { engine.bend(ui.selectedTrack, 0); engine.modWheel(ui.selectedTrack, 0); }
  }

  /**
   * The input layer's MIDI keyboard (main.js hands it over once the input layer runs): the
   * keyboard picked in Settings plays from now on (asked of the browser only when one was picked).
   * @param {import('./input/midi.js').MidiLayer} layer
   * @returns {void}
   */
  function setMidi(layer) {
    midi = layer;
    if (settings.midiInput) midi.use(settings.midiInput);
  }

  /**
   * Batch 3 (item 22 A): the input layer's piano octave, handed over by main.js once the key map
   * is read; the octave kept in Settings is put on it then.
   * @param {(n: number) => {octave: number, base: number}} setOctave
   * @returns {void}
   */
  function setPiano(setOctave) {
    pianoOctave = setOctave;
    const got = setOctave(settings.pcOctave || 0);
    ui.pcBase = got.base;
    redraw('piano');
    redraw('roll');
  }

  const songActions = songs;
  let followWasPlaying = false;
  /**
   * Batch 2 (item 22 H): every frame with a new meter, the Playlist and the Piano roll follow the
   * play marker (appPatterns.js).
   * @param {import('./engine/messages.js').Meter} m
   * @returns {boolean} a view moved (main.js draws it at once)
   */
  function follow(m) {
    const started = !!m.playing && !followWasPlaying;
    followWasPlaying = !!m.playing;
    return patterns.follow(m, started);
  }

  /**
   * Item 78: the page is going away (the tab closes, reloads or navigates): say goodbye to the room at
   * once, so the others do not wait for the timeout (a friend leaving frees its place; a host leaving
   * hands the room to a friend).
   * @returns {void}
   */
  function goodbye() {
    const r = songActions.room();
    if (r && r.status().role !== 'none') r.leave();
  }

  return { handle, afterEdit, ensureTables, select, say: songActions.say, room: songActions.room, windows: wins, sounds: ownSounds, setMidi, setPiano, mine, recorder: rec, autos, browser: browserActs, tap: tapTempo, goodbye, follow };
}
