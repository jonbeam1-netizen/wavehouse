// The part of app.js for patterns and the play modes: pattern numbers and lengths, what Space
// plays, and the helpers the three song panes share. The panes' own actions live next door:
// appSeq.js (sequencer), appRoll.js (piano roll), appPlaylist.js (playlist). Split out of app.js
// only to keep each file readable; app.js hands every action here first.
//
// Pattern numbers: "Pattern N" is slot N - 1 of every track. A track gets its pattern at a number
// the first time a note is put there: patternAdd (with the slot) and the first noteAdd go in one
// batch, so it is one undo step. Many notes changed at once are one batch; a drag is one gesture.
//
// Play modes: Pattern loops the current pattern number (a jam where every track that has the
// number is launched; switching numbers while playing switches on the next bar). Song plays the
// playlist from its play start, with the loop when it is on.

import { createPattern, nextBarStep, TICKS_PER_STEP, STEPS_PER_BAR, DRUM_BASE_PITCH, MAX_SLOTS } from './song/song.js';
import { patternAt, lengthAt } from './view/patterns.js';
import { createSeqActions } from './appSeq.js';
import { createRollActions } from './appRoll.js';
import { createPlaylistActions } from './appPlaylist.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Song} Song */
/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/song.js').Pattern} Pattern */
/** @typedef {import('./song/song.js').Edit} Edit */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./uiState.js').UiState} UiState */

/** How long a note sounds when it is put in or moved (ms), so you hear what you wrote. */
const AUDITION_MS = 180;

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
 * @property {() => void} fitPanes          closes the oldest panes when the window is full
 * @property {(text: string, error?: boolean) => void} say   a short note to the player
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
    return store.request(edits.length === 1 ? edits[0] : { op: 'batch', edits }, { gesture });
  }

  /**
   * The pattern of a track at the current number, made in the same change when it is missing.
   * @param {string} trackId
   * @param {Edit[]} edits      the patternAdd goes in here when the pattern is new
   * @returns {{id: string, isNew: boolean, lengthSteps: number}}
   */
  function patternFor(trackId, edits) {
    const p = patternAt(store.song, trackId, ui.pattern);
    if (p) return { id: p.id, isNew: false, lengthSteps: p.lengthSteps };
    const id = store.newId();
    const len = lengthAt(store.song, ui.pattern, ui.patternLen);
    edits.push({ op: 'patternAdd', pattern: createPattern(id, trackId, 'Pattern ' + (ui.pattern + 1), len), slot: ui.pattern });
    return { id, isNew: true, lengthSteps: len };
  }

  /**
   * A pattern made just now joins in at once when the pattern number is playing.
   * @param {string} trackId
   * @param {string} patternId
   * @returns {void}
   */
  function launchIfPlaying(trackId, patternId) {
    const s = sessionStore.session;
    if (s.playing && s.mode === 'jam' && ui.playMode === 'pattern') sessionStore.request({ op: 'launch', trackId, patternId, atStep: ui.patternStart });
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
    setTimeout(() => engine.noteOff(trackId, pitch), AUDITION_MS);
    const t = store.song.tracks[trackId];
    if (t && t.kind === 'drums') deps.flashPad(trackId, pitch, vel);
  }

  /**
   * A patternSet that makes the pattern long enough for notes up to endTick, whole bars.
   * @param {string} patternId
   * @param {number} lengthSteps   its length now
   * @param {number} endTick
   * @param {Edit[]} edits
   * @returns {void}
   */
  function growTo(patternId, lengthSteps, endTick, edits) {
    const needed = Math.ceil(endTick / (STEPS_PER_BAR * TICKS_PER_STEP)) * STEPS_PER_BAR;
    if (needed > lengthSteps) edits.push({ op: 'patternSet', patternId, key: 'lengthSteps', value: needed });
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
  const seq = createSeqActions({ defs, store, ui, redraw, select: deps.select, say: deps.say, send, patternFor, growTo, launchIfPlaying, audition });
  // The piano roll (appRoll.js) and the playlist (appPlaylist.js) too.
  const roll = createRollActions({
    defs, store, sessionStore, ui, redraw, say: deps.say, selected, send, patternFor, growTo, launchIfPlaying, audition,
    pitchRange, position: deps.position, playFrom,
  });
  const playlist = createPlaylistActions({
    defs, store, sessionStore, ui, redraw, say: deps.say, select: deps.select, send, position: deps.position,
    // A double-click on a block: its pattern number becomes the current one, and the piano roll opens on it.
    openRoll: (trackId, slot) => { setPattern(slot); rollOpen(trackId); },
  });

  // ---------------------------------------------------------------- play modes

  /**
   * Launches every track's pattern at the current number (tracks without one stop) at a step.
   * @param {number} atStep
   * @returns {void}
   */
  function launchAll(atStep) {
    for (const id of store.song.trackOrder) {
      const p = patternAt(store.song, id, ui.pattern);
      sessionStore.request({ op: 'launch', trackId: id, patternId: p ? p.id : '', atStep });
    }
  }

  /** Space: play the current mode, or stop. @returns {void} */
  function playToggle() {
    const s = sessionStore.session;
    if (s.playing) { sessionStore.request({ op: 'stop' }); redraw('top'); redraw('panes'); return; }
    ui.playingMode = ui.playMode;
    // Pattern and Clips both start the jam with the current pattern number on every track; in
    // Clips each clip then goes its own way (appMix.js), in Pattern the number switches them all.
    // The jam starts where the song's play start is (the clips are launched right there), so
    // starting or stopping a jam never moves where Song will start.
    if (ui.playMode === 'pattern' || ui.playMode === 'clips') {
      const start = s.fromStep;
      // Pattern mode can start part way into the pattern (the play start on the piano roll's
      // ruler): the clips are lined up that many steps earlier. Where that would be before the
      // song's first step, the jam itself starts a pattern length later instead.
      const len = lengthAt(store.song, ui.pattern, ui.patternLen);
      const from = ui.playMode === 'pattern' ? Math.max(0, Math.min(len - 1, Math.round(ui.patternFrom) || 0)) : 0;
      let at = start - from;
      let jamStart = start;
      while (at < 0) { at += len; jamStart += len; }
      ui.patternStart = at;
      launchAll(at);
      // Said again right before the jam starts: while nothing plays, every session change clears it.
      ui.playingMode = ui.playMode;
      sessionStore.request({ op: 'play', mode: 'jam', fromStep: jamStart });
      // A running jam keeps its own time, so this only puts the song's play start back.
      if (jamStart !== start) sessionStore.request({ op: 'seek', step: start });
    } else {
      sessionStore.request({ op: 'play', mode: 'song', fromStep: s.fromStep });
    }
    redraw('top');
  }

  /**
   * Sets where in the pattern Play starts in Pattern mode (a click on the piano roll's ruler),
   * and jumps there at once while the pattern number is playing.
   * @param {number} step   16th steps from the start of the pattern
   * @returns {void}
   */
  function playFrom(step) {
    const len = lengthAt(store.song, ui.pattern, ui.patternLen);
    const from = Math.max(0, Math.min(len - 1, Math.round(step) || 0));
    ui.patternFrom = from;
    const s = sessionStore.session;
    if (s.playing && s.mode === 'jam' && ui.playMode === 'pattern') {
      let at = Math.ceil(deps.position()) - from;
      while (at < 0) at += len;
      ui.patternStart = at;
      launchAll(at);
    }
    redraw('panes');
  }

  /**
   * Picks a pattern number. While the pattern number plays, the switch happens on the next bar.
   * @param {number} n
   * @returns {void}
   */
  function setPattern(n) {
    const next = Math.max(0, Math.min(MAX_SLOTS - 1, Math.round(n)));
    if (next === ui.pattern) return;
    ui.pattern = next;
    ui.roll.sel.clear();
    // The piano roll follows the pattern number: show the new pattern's notes.
    if (ui.panes.includes('pianoroll')) roll.centre();
    const s = sessionStore.session;
    if (s.playing && s.mode === 'jam' && ui.playMode === 'pattern') {
      const at = nextBarStep(Math.ceil(deps.position()));
      ui.patternStart = at;
      launchAll(at);
    }
    redraw('panes');
  }

  /**
   * Sets the length of the current pattern number on every track that has it (one undo step), and
   * for patterns made there later.
   * @param {number} steps
   * @returns {void}
   */
  function setLength(steps) {
    ui.patternLen[ui.pattern] = steps;
    /** @type {Edit[]} */
    const edits = [];
    for (const id of store.song.trackOrder) {
      const p = patternAt(store.song, id, ui.pattern);
      if (p && p.lengthSteps !== steps) edits.push({ op: 'patternSet', patternId: p.id, key: 'lengthSteps', value: steps });
    }
    if (!send(edits)) redraw('panes');
  }

  // ---------------------------------------------------------------- sequencer

  /**
   * Opens the piano roll on a track's pattern at the current number.
   * @param {string} trackId
   * @returns {void}
   */
  function rollOpen(trackId) {
    if (!store.song.tracks[trackId]) return;
    if (ui.selectedTrack !== trackId) deps.select(trackId);
    if (!ui.panes.includes('pianoroll')) ui.panes.push('pianoroll');
    if (ui.instOpen && ui.instMode === 'over') ui.instOpen = false;
    ui.roll.sel.clear();
    roll.centre();
    deps.fitPanes();
    ui.focus = 'roll';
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
      case A.ACTION_SEQ_FOLD: {
        // A drum track starts open and can be folded; a synth track starts folded and can be opened.
        const t = store.song.tracks[a.id];
        if (t && t.kind === 'synth') seq.toggleOpen(t);
        else if (ui.seqFolded.has(a.id)) ui.seqFolded.delete(a.id);
        else ui.seqFolded.add(a.id);
        redraw('seq');
        return true;
      }
      case A.ACTION_ROLL_OPEN: rollOpen(a.trackId); return true;
      case A.ACTION_TAB_SELECT:
        if (a.group === 'patLen') { setLength(Number(a.id)); return true; }
        if (a.group === 'playMode') {
          if (a.id === ui.playMode) return true;
          // The tab only chooses what Play and Space start next. It never stops the music (that is
          // the whole room's): what plays now is marked on its own tab (view/topBar.js).
          ui.playMode = a.id === 'song' || a.id === 'clips' ? a.id : 'pattern';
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
   * After every song change: forget picked notes and blocks that are gone.
   * @returns {void}
   */
  function afterEdit() {
    roll.afterEdit();
    playlist.afterEdit();
    seq.afterEdit();
  }

  return { handle, deleteSelection, afterEdit };
}
