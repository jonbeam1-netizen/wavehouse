// Recording what you play, the metronome and the count-in (item 57 A and C): what their buttons
// mean, and the notes played while recording turned into ordinary note edits. Part of app.js
// (it makes this with createRecorder and asks it first about these actions).
//
// What is whose:
//   - the metronome, the count-in, "snap while recording" and the MIDI keyboard are this player's
//     own settings (save.js), never in the song, never sent;
//   - the record button's state (armed) is this player's own screen state (uiState.recArmed);
//   - a recorded note is a plain noteAdd edit into the picked pattern for the picked instrument, so
//     it undoes like any other note (one take, while nothing else is edited in between, is one undo
//     step: its edits share a gesture) and friends see it appear.
//
// How a note is placed: the note is played at once (it sounds as usual); its message to the sound
// thread carries a tag, and the sound thread answers where in the song the player heard the music
// when the key went down and when it came up (engine/messages.js MSG_NOTE_AT, counted from what the
// speakers were playing, so the time the message took and the speakers' delay do not move it). When
// both answers are in, recordTools.js works out the note and it is added. Loop recording over a
// pattern adds notes, it never takes any away.

import { recordedNote, heldSteps } from './recordTools.js';
import { TICKS_PER_STEP } from './song/song.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./song/store.js').Store} Store */
/** @typedef {import('./uiState.js').UiState} UiState */

/**
 * @typedef {Object} RecorderDeps
 * @property {Defs} defs
 * @property {Store} store
 * @property {import('./song/sessionStore.js').SessionStore} sessionStore
 * @property {any} engine
 * @property {UiState} ui
 * @property {any} settings
 * @property {(s: any) => void} saveSettings
 * @property {(kind: string, arg?: string) => void} redraw
 * @property {(text: string, error?: boolean) => void} say
 */

/**
 * One note being recorded.
 * @typedef {Object} Take
 * @property {string} trackId
 * @property {string} patternId
 * @property {string} kind
 * @property {number} pitch
 * @property {number} vel
 * @property {import('./recordTools.js').PlayedAt} at   where the music was (its loop too, in song mode)
 * @property {string} gesture
 * @property {number} onTime     performance.now() when it went down
 * @property {number} offTime    when it came up (0 = still held)
 * @property {number|null} onStep   where the sound thread heard it go down (null = no answer yet)
 * @property {number|null} offStep  where it came up (null = no answer yet, NaN = not while playing)
 * @property {boolean} released
 */

/** Beats in a bar (4/4). */
const BEATS_PER_BAR = 4;

/**
 * @param {RecorderDeps} deps
 */
export function createRecorder(deps) {
  const { store, sessionStore, engine, ui, settings, redraw } = deps;
  /** @type {Map<number, Take>} */
  const takes = new Map();
  let nextTag = 1;
  /** the gesture the notes of this take share ('' = start a new one with the next note) */
  let gesture = '';
  /** the take could not be written (the pattern is full): said once per take */
  let fullSaid = false;
  /** when the music last stopped (for a key let go after the stop) */
  let stoppedAt = 0;

  engine.setClick(!!settings.metronome);
  engine.onNoteAt = (/** @type {any} */ at) => noteAt(at);
  // Play and stop (this player's, a friend's): the next note starts a new take.
  sessionStore.subscribe(() => transport(sessionStore.session.playing));

  /** @returns {boolean} notes played now are recorded */
  function recording() {
    return ui.recArmed && sessionStore.session.playing;
  }

  /**
   * A note was started on an instrument: when recording, it gets a tag for the sound thread.
   * @param {{id: string, kind: string}} track
   * @param {number} pitch   the pitch that sounds (a kit: the pad's pitch)
   * @param {number} vel
   * @returns {number|undefined}
   */
  function noteOn(track, pitch, vel) {
    if (!recording()) return undefined;
    if (!ui.patternId || !store.song.patterns[ui.patternId]) {
      deps.say('Pick a pattern to record into.', true);
      return undefined;
    }
    const s = sessionStore.session;
    if (!gesture) { gesture = 'rec-' + store.newId(); fullSaid = false; }
    const tag = nextTag++;
    takes.set(tag, {
      trackId: track.id, patternId: ui.patternId, kind: track.kind, pitch, vel,
      at: {
        mode: s.mode, patternAt: s.patternAt, startStep: s.fromStep,
        loop: s.mode === 'song' && s.loop ? { on: !!s.loop.on, startStep: s.loop.startStep, endStep: s.loop.endStep } : null,
      },
      gesture, onTime: performance.now(), offTime: 0, onStep: null, offStep: null, released: false,
    });
    return tag;
  }

  /**
   * The key of a recorded note came up (its noteOff carries the same tag).
   * @param {number|undefined} tag
   * @returns {void}
   */
  function noteOff(tag) {
    const t = tag === undefined ? undefined : takes.get(tag);
    if (!t) return;
    t.released = true;
    t.offTime = performance.now();
    finish(tag);
  }

  /**
   * The sound thread said where a tagged note was heard.
   * @param {{tag: number, on: boolean, step: number, playing: boolean}} at
   * @returns {void}
   */
  function noteAt(at) {
    const t = takes.get(at.tag);
    if (!t) return;
    if (at.on) t.onStep = at.playing ? at.step : NaN;
    else t.offStep = at.playing ? at.step : NaN;
    finish(at.tag);
  }

  /**
   * Writes a take once everything about it is known.
   * @param {number} tag
   * @returns {void}
   */
  function finish(tag) {
    const t = takes.get(tag);
    if (!t || !t.released || t.onStep === null || t.offStep === null) return;
    takes.delete(tag);
    if (!Number.isFinite(t.onStep)) return;
    const song = store.song;
    let held = Number.isFinite(t.offStep) ? heldSteps(song, deps.defs, t.trackId, /** @type {number} */ (t.onStep), /** @type {number} */ (t.offStep), t.at.loop || null) : NaN;
    if (!Number.isFinite(held)) {
      // Let go after the music stopped: as long as it was held until the stop.
      const end = stoppedAt > t.onTime ? Math.min(stoppedAt, t.offTime) : t.offTime;
      held = ((end - t.onTime) / 1000) * (Math.max(1, song.bpm) / 60) * BEATS_PER_BAR;
    }
    const grid = settings.recSnap ? (ui.roll && ui.roll.snap > 1 ? ui.roll.snap : TICKS_PER_STEP) : 1;
    const note = recordedNote(song, deps.defs, { trackId: t.trackId, patternId: t.patternId, pitch: t.pitch, vel: t.vel, onStep: /** @type {number} */ (t.onStep), held }, t.at, grid);
    if (!note) return;
    const ok = store.request({
      op: 'noteAdd', patternId: t.patternId, trackId: t.trackId,
      note: { id: store.newId(), start: note.start, length: note.length, pitch: note.pitch, vel: note.vel },
    }, { gesture: t.gesture });
    if (!ok && !fullSaid) { fullSaid = true; deps.say('This pattern cannot take more notes for this instrument.', true); }
  }

  /**
   * The music stopped (or started again): the next note starts a new take; keys still held keep
   * their place and get their length when they come up.
   * @param {boolean} playing
   * @returns {void}
   */
  function transport(playing) {
    gesture = '';
    if (!playing) stoppedAt = performance.now();
  }

  /**
   * Right before Play starts the music: the count-in, when recording is armed (item 57 C).
   * @returns {void}
   */
  function beforePlay() {
    gesture = '';
    if (ui.recArmed && !sessionStore.session.playing && settings.countIn > 0) engine.countIn(settings.countIn * BEATS_PER_BAR);
  }

  /**
   * The buttons by the transport.
   * @param {string} type
   * @param {any} a
   * @returns {boolean} true when the action was one of these
   */
  function handle(type, a) {
    switch (type) {
      case A.ACTION_REC_TOGGLE:
        ui.recArmed = !ui.recArmed;
        gesture = '';
        redraw('top');
        return true;
      case A.ACTION_METRONOME_TOGGLE:
        settings.metronome = !settings.metronome;
        deps.saveSettings(settings);
        engine.setClick(settings.metronome);
        redraw('top');
        return true;
      case A.ACTION_COUNT_IN_STEP: {
        // Off, 1 bar, 2 bars, round again ({ dir: '-1' } goes the other way). Item 105: the
        // recording menu names the bars ({ bars: '0'|'1'|'2' }) and closes.
        const back = !!a && a.dir === '-1';
        const now = settings.countIn === 1 || settings.countIn === 2 ? settings.countIn : 0;
        const want = a && a.bars !== undefined ? Number(a.bars) : NaN;
        settings.countIn = /** @type {0|1|2} */ (want === 0 || want === 1 || want === 2 ? want : (now + (back ? 2 : 1)) % 3);
        if (a && a.bars !== undefined && ui.menu === /** @type {any} */ ('rec')) ui.menu = '';
        deps.saveSettings(settings);
        redraw('top');
        return true;
      }
      case A.ACTION_REC_SNAP_TOGGLE:
        settings.recSnap = !settings.recSnap;
        if (a && a.from === 'menu' && ui.menu === /** @type {any} */ ('rec')) ui.menu = '';
        // Item 95: the playlist's "Main" snap follows this button.
        ui.recSnap = settings.recSnap;
        deps.saveSettings(settings);
        redraw('top');
        redraw('playlist');
        return true;
      default:
        return false;
    }
  }

  return {
    handle, noteOn, noteOff, noteAt, transport, beforePlay, recording,
    /** @returns {number} notes waiting for the sound thread's answer or their key (checks) */
    waiting: () => takes.size,
  };
}
