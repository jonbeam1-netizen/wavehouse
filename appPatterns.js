// The part of app.js for patterns and the play modes: which pattern is picked, the pattern list's
// tools (new, rename, colour, duplicate, reorder, delete), pattern lengths, what Space plays, and
// the helpers the three song panes share. The panes' own actions live next door: appSeq.js
// (sequencer), appRoll.js (piano roll), appPlaylist.js (playlist). Split out of app.js only to keep
// each file readable; app.js hands every action here first.
//
// Patterns (song format 4): a pattern is one thing for the whole song and holds every instrument.
// "Pattern N" is the N-th pattern of song.patternOrder.
//
// THE PICKED PATTERN is this player's own: ui.patternId (the truth) and ui.pattern (its number,
// kept in step after every song change by syncPicked). There is one of it, and everything follows
// it: the top bar's picker, the playlist's pattern list, the sequencer and the piano roll. It is
// changed in one place only, pickPattern, whoever asks: the picker's arrows and list, a click in
// the pattern list, a press on a block of the playlist, a new or a duplicated pattern.
// A song normally always has a pattern (a new song starts with an empty "Pattern 1", and deleting
// the last one leaves a fresh empty one). Should a song have none, the first note written makes
// one (patternFor), in the same batch, so that is one undo step.
// Many notes changed at once are one batch; a drag is one gesture.
//
// Play modes (the player's own choice, ui.playMode): Pattern loops the picked pattern alone, with
// every instrument that has notes in it (session op `pick` says which pattern and where it is
// lined up; picking another pattern while it plays switches on the next bar). Song plays the
// playlist from its play start, with the loop when it is on.

import { createPattern, nextBarStep, TICKS_PER_STEP, STEPS_PER_BAR, DRUM_BASE_PITCH, TRACK_COLORS, MAX_PATTERN_STEPS, playsKeys } from './song/song.js';
import { lengthAt, patternName, blocksOf, playingStep } from './view/patterns.js';
import { createSeqActions } from './appSeq.js';
import { createRollActions } from './appRoll.js';
import { createPlaylistActions } from './appPlaylist.js';
import { fitEdits } from './patternFit.js';
import * as A from './input/actions.js';
import { feel } from './feel.js';

/** @typedef {import('./song/song.js').Song} Song */
/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/song.js').Pattern} Pattern */
/** @typedef {import('./song/song.js').Edit} Edit */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./uiState.js').UiState} UiState */

/** How long a note sounds when it is put in or moved (ms), so you hear what you wrote. */
const AUDITION_MS = 180;

/**
 * The order new patterns take their colours in (indexes into the 12 track colours), so patterns
 * made one after another are easy to tell apart on the playlist. A pattern's colour is its own
 * (pattern.color); the player can change it in the pattern's menu.
 */
export const PATTERN_COLOR_ORDER = [6, 9, 2, 5, 10, 7, 1, 4, 8, 11, 0, 3];

/**
 * The colour a new pattern gets: the first of PATTERN_COLOR_ORDER no pattern of the song has yet;
 * when all are taken, they go round again.
 * @param {Song} song
 * @returns {number}
 */
export function nextPatternColor(song) {
  const used = new Set(song.patternOrder.map((id) => song.patterns[id].color));
  for (const c of PATTERN_COLOR_ORDER) if (c < TRACK_COLORS && !used.has(c)) return c;
  return PATTERN_COLOR_ORDER[song.patternOrder.length % PATTERN_COLOR_ORDER.length] % TRACK_COLORS;
}

/**
 * @typedef {Object} PatternDeps
 * @property {Defs} defs
 * @property {import('./song/store.js').Store} store
 * @property {import('./song/sessionStore.js').SessionStore} sessionStore
 * @property {import('./engine/engine.js').Engine} engine
 * @property {UiState} ui
 * @property {(kind: string, arg?: string) => void} redraw
 * @property {() => number} position          the song step the sound thread is at now
 * @property {(trackId: string) => void} select
 * @property {(trackId: string, pitch: number, vel: number) => void} flashPad
 * @property {(id: string) => void} showWindow   shows a floating window and brings it to the front
 * @property {(text: string, error?: boolean) => void} say   a short note to the player
 * @property {() => void} [beforePlay]   right before Play starts the music from a stop (item 57: the
 *           count-in, when recording is armed)
 * @property {() => ({me: string, ids: string[]}|null)} [roomIds]   in a room: this player's id and everyone's
 */

/**
 * @param {PatternDeps} deps
 */
export function createPatternActions(deps) {
  const { defs, store, sessionStore, engine, ui, redraw } = deps;
  const pads = defs.drums.pads.length;
  /** @returns {Track|null} */
  function selected() {
    return store.song.tracks[ui.selectedTrack] || null;
  }

  /**
   * Sends edits as one change: a single edit as it is, several as a batch.
   * @param {Edit[]} edits
   * @param {string} [gesture]
   * @returns {boolean}
   */
  function send(edits, gesture) {
    if (!edits.length) return false;
    // Item 66: a pattern is as long as what is in it; the length (and the blocks that follow it)
    // go in the same change as the notes, so one undo takes both back.
    const all = edits.concat(fitEdits(store.song, edits));
    return store.request(all.length === 1 ? all[0] : { op: 'batch', edits: all }, { gesture });
  }

  /**
   * The picked pattern, for edits to an instrument's notes in it (they name the pattern and the
   * track). In a song with no pattern at all, one is made in the same change.
   * @param {string} trackId
   * @param {Edit[]} edits      the patternAdd goes in here when the pattern is new
   * @returns {{id: string, trackId: string, isNew: boolean, lengthSteps: number}}
   */
  function patternFor(trackId, edits) {
    const pattern = ui.patternId ? store.song.patterns[ui.patternId] : null;
    if (pattern) return { id: pattern.id, trackId, isNew: false, lengthSteps: pattern.lengthSteps };
    const id = store.newId();
    // Item 66: a pattern is as long as what is in it; the notes of this change fit it (send).
    const len = STEPS_PER_BAR;
    // At the end of the song's list: after this change it is the picked pattern (syncPicked).
    edits.push({ op: 'patternAdd', pattern: createPattern(id, '', len, nextPatternColor(store.song)) });
    ui.pattern = store.song.patternOrder.length;
    return { id, trackId, isNew: true, lengthSteps: len };
  }

  /**
   * A pattern made just now is the one that plays, at once, when pattern mode is playing.
   * @param {string} trackId
   * @param {string} patternId
   * @returns {void}
   */
  function launchIfPlaying(trackId, patternId) {
    void trackId;
    const s = sessionStore.session;
    if (s.playing && s.mode === 'pattern' && ui.playMode === 'pattern' && s.patternId !== patternId && steering()) sessionStore.request({ op: 'pick', patternId, atStep: ui.patternStart });
  }

  /**
   * Item 78: in pattern mode, only the player who pressed Play switches what plays; the others pick
   * patterns to look at and edit without changing the music. Alone, or when that player is no longer
   * in the room, anyone steers.
   * @returns {boolean}
   */
  function steering() {
    const r = deps.roomIds ? deps.roomIds() : null;
    if (!r) return true;
    const by = sessionStore.session.by;
    return by === r.me || !r.ids.includes(by);
  }

  /** Who presses Play now (the session keeps it): this player's id in a room, '' alone. @returns {string} */
  function myId() {
    const r = deps.roomIds ? deps.roomIds() : null;
    return r ? r.me : '';
  }

  /**
   * Keeps the picked pattern right after a song change: it stays the picked one when others are
   * added, removed or moved around it (only its number follows). When it is gone, the pattern
   * that now sits at its number is picked (the last one when it was the last).
   * @returns {boolean} true when the number or the pattern changed
   */
  function syncPicked() {
    const order = store.song.patternOrder;
    const wasN = ui.pattern;
    const wasId = ui.patternId;
    const at = ui.patternId ? order.indexOf(ui.patternId) : -1;
    if (at >= 0) ui.pattern = at;
    else {
      ui.pattern = Math.max(0, Math.min(order.length - 1, Math.round(ui.pattern) || 0));
      ui.patternId = order[ui.pattern] || '';
    }
    return ui.pattern !== wasN || ui.patternId !== wasId;
  }

  /**
   * Plays a note for a moment, so a note put in or moved is heard.
   * @param {string} trackId
   * @param {number} pitch
   * @param {number} vel
   * @returns {void}
   */
  function audition(trackId, pitch, vel) {
    if (engine.info().status !== 'running') return;
    engine.noteOn(trackId, pitch, vel);
    setTimeout(() => engine.noteOff(trackId, pitch), feel('auditionMs', AUDITION_MS));
    const t = store.song.tracks[trackId];
    if (t && t.kind === 'drums') deps.flashPad(trackId, pitch, vel);
  }

  /**
   * The lowest and highest row a note may be on for this track.
   * @param {Track} t
   * @returns {{lo: number, hi: number}}
   */
  function pitchRange(t) {
    return t.kind === 'drums' ? { lo: DRUM_BASE_PITCH, hi: DRUM_BASE_PITCH + pads - 1 } : { lo: 0, hi: 127 };
  }

  // The sequencer's row tools and its lane (appSeq.js) use the helpers above.
  const seq = createSeqActions({ defs, store, ui, redraw, select: deps.select, say: deps.say, send, patternFor, launchIfPlaying, audition });
  // The piano roll (appRoll.js) and the playlist (appPlaylist.js) too.
  const roll = createRollActions({
    defs, store, sessionStore, ui, redraw, say: deps.say, selected, select: deps.select, send, patternFor, launchIfPlaying, audition,
    pitchRange, position: deps.position, playFrom,
  });
  const playlist = createPlaylistActions({
    defs, store, sessionStore, ui, redraw, say: deps.say, select: deps.select, send, position: deps.position,
    pickPattern,
    // A double-click on a block: its pattern becomes the picked one, and the piano roll opens on it.
    openRoll: (trackId, patternId) => { pickPattern(patternId); rollOpen(trackId); },
    // Item 58: a double-click on an automation clip's block opens the Automation window.
    showWindow: (id) => deps.showWindow(id),
  });

  // ---------------------------------------------------------------- play modes

  /**
   * Says which pattern pattern mode plays: the picked one, lined up to a step ('' in a song with
   * no pattern: silence).
   * @param {number} atStep
   * @returns {void}
   */
  function launchAll(atStep) {
    sessionStore.request({ op: 'pick', patternId: ui.patternId, atStep });
  }

  /** Space: play the current mode, or stop. @returns {void} */
  function playToggle() {
    const s = sessionStore.session;
    if (s.playing) { sessionStore.request({ op: 'stop' }); redraw('top'); redraw('panes'); return; }
    ui.playingMode = ui.playMode;
    if (deps.beforePlay) deps.beforePlay();
    // Pattern mode loops the picked pattern, with every instrument in it. It starts where the
    // song's play start is (the pattern is lined up right there), so starting or stopping it never
    // moves where Song will start.
    if (ui.playMode === 'pattern') {
      const start = s.fromStep;
      // Pattern mode can start part way into the pattern (the play start on the piano roll's
      // ruler): the pattern is lined up that many steps earlier. Where that would be before the
      // song's first step, playing itself starts a pattern length later instead.
      const len = lengthAt(store.song, ui.pattern, ui.patternLen);
      const from = Math.max(0, Math.min(len - 1, Math.round(ui.patternFrom) || 0));
      let at = start - from;
      let playStart = start;
      while (at < 0) { at += len; playStart += len; }
      ui.patternStart = at;
      launchAll(at);
      // Said again right before it starts: while nothing plays, every session change clears it.
      ui.playingMode = ui.playMode;
      sessionStore.request({ op: 'play', mode: 'pattern', fromStep: playStart, by: myId() });
      // A running pattern keeps its own time, so this only puts the song's play start back.
      if (playStart !== start) sessionStore.request({ op: 'seek', step: start });
    } else {
      sessionStore.request({ op: 'play', mode: 'song', fromStep: s.fromStep, by: myId() });
    }
    redraw('top');
  }

  /**
   * Sets where in the pattern Play starts in Pattern mode (a click on the piano roll's ruler),
   * and jumps there at once while the pattern is playing.
   * @param {number} step   16th steps from the start of the pattern
   * @returns {void}
   */
  function playFrom(step) {
    const len = lengthAt(store.song, ui.pattern, ui.patternLen);
    const from = Math.max(0, Math.min(len - 1, Math.round(step) || 0));
    ui.patternFrom = from;
    const s = sessionStore.session;
    if (s.playing && s.mode === 'pattern' && ui.playMode === 'pattern' && steering()) {
      let at = Math.ceil(deps.position()) - from;
      while (at < 0) at += len;
      ui.patternStart = at;
      launchAll(at);
    }
    redraw('panes');
  }

  // ---------------------------------------------------------------- the picked pattern

  /**
   * Picks a pattern. The one place the picked pattern changes: the top bar, the pattern list, the
   * sequencer and the piano roll all draw from it. While pattern mode plays, the music switches
   * to it on the next bar.
   * @param {string} id   a pattern id
   * @returns {boolean} true when it is the picked pattern now
   */
  function pickPattern(id) {
    const n = store.song.patternOrder.indexOf(id);
    if (n < 0) return false;
    // A pattern picked: the playlist's Draw tool puts patterns down again (not an automation clip, item 58).
    if (ui.paintAuto) { ui.paintAuto = ''; redraw('playlist'); }
    if (id === ui.patternId && n === ui.pattern) return true;
    ui.pattern = n;
    ui.patternId = id;
    ui.roll.sel.clear();
    ui.seqHover = null;
    // A row menu belongs to the pattern it was opened in.
    if (ui.seqMenu && ui.seqMenu.pitch >= 0) ui.seqMenu = null;
    // Where Play starts inside the pattern stays inside the new one.
    ui.patternFrom = Math.max(0, Math.min(store.song.patterns[id].lengthSteps - 1, ui.patternFrom || 0));
    // The piano roll follows the picked pattern: its notes come into view.
    roll.centre();
    const s = sessionStore.session;
    if (s.playing && s.mode === 'pattern' && ui.playMode === 'pattern' && steering()) {
      const at = nextBarStep(Math.ceil(deps.position()));
      ui.patternStart = at;
      launchAll(at);
    }
    redraw('top');
    redraw('panes');
    return true;
  }

  /**
   * Picks a pattern by its number (its place in the song's list), kept inside the list.
   * @param {number} n
   * @returns {void}
   */
  function setPattern(n) {
    const order = store.song.patternOrder;
    if (!order.length) return;
    pickPattern(order[Math.max(0, Math.min(order.length - 1, Math.round(n) || 0))]);
  }

  /**
   * A new, empty pattern at the end of the list, picked at once. Empty, it is one bar long; it
   * grows with what is put in it (item 66).
   * @returns {void}
   */
  function newPattern() {
    const song = store.song;
    if (song.patternOrder.length >= defs.limits.maxPatterns) { deps.say('The song cannot hold more patterns.', true); return; }
    const id = store.newId();
    if (!store.request({ op: 'patternAdd', pattern: createPattern(id, '', STEPS_PER_BAR, nextPatternColor(song)) })) return;
    pickPattern(id);
  }

  /**
   * One use of a tool of the pattern menu.
   * @param {any} a   patternTool { tool, id }
   * @returns {void}
   */
  function patternTool(a) {
    const song = store.song;
    const p = song.patterns[a.id];
    if (!p) return;
    const at = song.patternOrder.indexOf(p.id);
    const name = patternName(song, p.id);
    switch (a.tool) {
      case 'duplicate': {
        if (song.patternOrder.length >= defs.limits.maxPatterns) { deps.say('The song cannot hold more patterns.', true); return; }
        const newId = store.newId();
        // A copy with every instrument's notes, right after the one it copies. It keeps the
        // colour: the name says which is which ("... 2"), and the player can recolour it.
        const edits = [{ op: 'patternDup', patternId: p.id, newId, name: p.name ? p.name + ' 2' : '' }];
        if (!send(edits)) return;
        ui.patMenu = null;
        pickPattern(newId);
        break;
      }
      case 'up': case 'down': {
        const to = at + (a.tool === 'up' ? -1 : 1);
        if (to < 0 || to >= song.patternOrder.length) return;
        store.request({ op: 'patternMove', patternId: p.id, index: to });
        break;
      }
      case 'delete': {
        const blocks = blocksOf(song, p.id);
        /** @type {Edit[]} */
        const edits = [{ op: 'patternRemove', patternId: p.id }];
        // A song keeps a pattern to work in: deleting the last one leaves a fresh, empty one.
        const last = song.patternOrder.length === 1;
        const freshId = last ? store.newId() : '';
        if (last) edits.push({ op: 'patternAdd', pattern: createPattern(freshId, '', STEPS_PER_BAR, p.color) });
        ui.patMenu = null;
        if (!send(edits)) return;
        if (last) pickPattern(freshId);
        deps.say('Deleted ' + name + (blocks ? ' and its ' + blocks + (blocks === 1 ? ' block' : ' blocks') + ' on the playlist' : '') + '. Undo (Ctrl+Z) brings it back.');
        break;
      }
      default: return;
    }
    redraw('top');
    redraw('panes');
  }

  /**
   * Item 66: how many steps the sequencer shows at least (this player's view, never in the song).
   * The pattern's own length is what is in it (patternFit.js); steps past its end are shown
   * fainter, and a hit put there makes the pattern longer. Item 126: set by dragging the end handle
   * on the ruler, to any beat (or step); 0 = the pattern's own length.
   * @param {number} steps
   * @returns {void}
   */
  function setShown(steps) {
    ui.seqShow = Math.max(0, Math.min(MAX_PATTERN_STEPS, Math.round(steps) || 0));
    redraw('panes');
  }

  /**
   * Item 126: the picked pattern's length set by hand (the end handle on the sequencer's ruler), or
   * back to Auto (0). One song edit: the length set by hand and the fit that makes the pattern that
   * long (the blocks that were as long as it follow), so one undo takes both back and friends get
   * both at once. With no pattern yet, one is made in the same change.
   * @param {number} steps   16th steps; 0 = Auto
   * @param {string} [gesture]
   * @returns {void}
   */
  function setLength(steps, gesture) {
    const want = steps >= 1 ? Math.max(1, Math.min(MAX_PATTERN_STEPS, Math.round(steps))) : null;
    const now = ui.patternId ? store.song.patterns[ui.patternId] : null;
    if (!now && want === null) return;
    if (now && (now.fixedSteps === undefined ? null : now.fixedSteps) === want) return;
    /** @type {Edit[]} */
    const edits = [];
    const pat = patternFor('', edits);
    edits.push({ op: 'patternSet', patternId: pat.id, key: 'fixedSteps', value: want });
    edits.push({ op: 'patternFit', patternId: pat.id });
    store.request({ op: 'batch', edits }, { gesture });
  }

  // ---------------------------------------------------------------- sequencer

  /**
   * Opens the piano roll on an instrument inside the picked pattern.
   * @param {string} trackId
   * @returns {void}
   */
  function rollOpen(trackId) {
    if (!store.song.tracks[trackId]) return;
    if (ui.selectedTrack !== trackId) deps.select(trackId);
    // The piano roll's window shows and comes to the front.
    deps.showWindow('pianoroll');
    ui.roll.sel.clear();
    roll.centre();
    ui.focus = 'roll';
    ui.seqMenu = null;
    redraw('all');
  }

  // ---------------------------------------------------------------- the actions

  /**
   * Handles the actions of this part. Returns false for the ones it does not know.
   * @param {string} type
   * @param {any} a
   * @returns {boolean}
   */
  function handle(type, a) {
    switch (type) {
      case A.ACTION_PLAY_TOGGLE: if (ui.screen === 'work') playToggle(); return true;
      case A.ACTION_STOP:
        sessionStore.request({ op: 'stop' });
        sessionStore.request({ op: 'seek', step: 0 });
        redraw('top');
        redraw('panes');
        return true;
      case A.ACTION_PATTERN_SELECT: setPattern(Number(a.n)); return true;
      case A.ACTION_PATTERN_STEP: setPattern(ui.pattern + (Number(a.dir) < 0 ? -1 : 1)); return true;
      case A.ACTION_PATTERN_PICK:
        // From the top bar's list: the list closes.
        if (String(ui.menu).startsWith('patterns')) ui.menu = '';
        pickPattern(String(a.id || ''));
        redraw('top');
        redraw('seq');
        return true;
      case A.ACTION_PATTERN_NEW:
        if (String(ui.menu).startsWith('patterns')) ui.menu = '';
        newPattern();
        redraw('top');
        redraw('seq');
        return true;
      case A.ACTION_PATTERN_MENU: {
        // The top bar's picker always means the picked pattern; a row of the list names its own.
        // Item 114: the sequencer's picker ('seq') means the picked pattern too.
        const from = a.from === 'bar' || a.from === 'seq' ? a.from : 'list';
        const id = from !== 'list' ? ui.patternId : String(a.id || '');
        if (!store.song.patterns[id]) return true;
        const same = !!ui.patMenu && ui.patMenu.id === id && ui.patMenu.from === from;
        ui.patMenu = same ? null : { id, from };
        ui.menu = '';
        ui.openChoice = '';
        redraw('top');
        redraw('playlist');
        redraw('seq');
        return true;
      }
      case A.ACTION_PATTERN_NAME: {
        const p = store.song.patterns[a.id];
        const name = String(a.value === undefined ? '' : a.value).trim();
        if (p && (p.name || '') !== name) store.request({ op: 'patternSet', patternId: p.id, key: 'name', value: name });
        return true;
      }
      case A.ACTION_PATTERN_COLOR: {
        const p = store.song.patterns[a.id];
        const color = Math.max(-1, Math.min(TRACK_COLORS - 1, Math.round(Number(a.color))));
        if (p && Number.isFinite(color) && p.color !== color) store.request({ op: 'patternSet', patternId: p.id, key: 'color', value: color });
        return true;
      }
      case A.ACTION_PATTERN_TOOL: patternTool(a); return true;
      // Item 80: Clone (top bar, Ctrl+Shift+C) is Duplicate on the picked pattern.
      case A.ACTION_PATTERN_CLONE: patternTool({ tool: 'duplicate', id: ui.patternId }); return true;
      // The pattern list of the playlist: a pattern dragged to another place in the list.
      case A.ACTION_ITEM_DRAG:
        if (a.group !== 'patterns') return false;
        ui.itemDrag = a.phase === 'end' ? null : a;
        redraw('playlist');
        return true;
      case A.ACTION_ITEM_DROP: {
        if (a.group !== 'patterns') return false;
        const index = Number(a.index);
        const from = store.song.patternOrder.indexOf(a.id);
        if (from >= 0 && index >= 0 && index !== from) store.request({ op: 'patternMove', patternId: a.id, index });
        return true;
      }
      case A.ACTION_SEQ_FOLD: {
        // A drum kit and a synth both start folded to one line and can be opened.
        const t = store.song.tracks[a.id];
        if (t && t.kind === 'synth') seq.toggleOpen(t);
        else if (ui.seqKitOpen.has(a.id)) ui.seqKitOpen.delete(a.id);
        else ui.seqKitOpen.add(a.id);
        ui.seqHover = null;
        ui.seqMenu = null;
        redraw('seq');
        return true;
      }
      case A.ACTION_ROLL_OPEN: rollOpen(a.trackId || a.track || a.id); return true;
      case A.ACTION_SEQ_SHOW: setShown(Number(a.steps)); return true;
      case A.ACTION_PATTERN_LENGTH: setLength(Number(a.steps) || 0, a.gesture); return true;
      case A.ACTION_TAB_SELECT:
        if (a.group === 'playMode') {
          if (a.id === ui.playMode) return true;
          // The tab only chooses what Play and Space start next. It never stops the music (that is
          // the whole room's): what plays now is marked on its own tab (view/topBar.js).
          ui.playMode = a.id === 'song' ? 'song' : 'pattern';
          redraw('top');
          redraw('panes');
          return true;
        }
        return roll.handle(type, a) || playlist.handle(type, a) || seq.handle(type, a);
      // The shared shortcuts go to the pane the player is working in: the sequencer's picked row,
      // the piano roll's notes or the playlist's blocks. Each part says no while it is not the one.
      case A.ACTION_COPY:
        if (seq.active()) seq.rowTool({ tool: 'copy' });
        else if (!roll.handle(type, a)) playlist.handle(type, a);
        return true;
      case A.ACTION_PASTE:
        if (seq.active()) seq.rowTool({ tool: 'paste' });
        else if (!roll.handle(type, a)) playlist.handle(type, a);
        return true;
      default: return roll.handle(type, a) || playlist.handle(type, a) || seq.handle(type, a);
    }
  }

  /**
   * Delete: the picked notes or blocks, when that is where the player is working.
   * @returns {boolean} true when something was removed here
   */
  function deleteSelection() {
    return roll.deleteSelection() || playlist.deleteSelection();
  }

  /**
   * After every song change: keep the picked pattern right, and forget menus, picked notes and
   * blocks that are gone.
   * @returns {void}
   */
  function afterEdit() {
    if (syncPicked()) { ui.roll.sel.clear(); redraw('top'); redraw('panes'); }
    if (ui.patMenu && !store.song.patterns[ui.patMenu.id]) { ui.patMenu = null; redraw('top'); redraw('playlist'); }
    roll.afterEdit();
    playlist.afterEdit();
    seq.afterEdit();
  }

  /**
   * Batch 2 (item 22 H): the Playlist and the Piano roll follow the play marker (their follow).
   * @param {import('./engine/messages.js').Meter} m   the newest meter of the sound thread
   * @param {boolean} started   Play was just pressed
   * @returns {boolean} a view moved
   */
  function follow(m, started) {
    const a = playlist.follow(m.playing && m.mode === 'song' ? m.step : null, started);
    const b = roll.follow(playingStep(store.song, m, ui.patternId), started);
    return a || b;
  }

  return { handle, deleteSelection, afterEdit, pickPattern, centreRoll: roll.centre, follow };
}
