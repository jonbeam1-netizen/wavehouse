// The part of app.js for patterns, notes and the timeline: what the sequencer, the piano roll and
// the playlist actions mean, and the two play modes. Split out of app.js only to keep each file
// readable; app.js hands every action here first.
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
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Song} Song */
/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/song.js').Pattern} Pattern */
/** @typedef {import('./song/song.js').Edit} Edit */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./uiState.js').UiState} UiState */

/** Velocity of a new note or step. */
const NEW_VEL = 0.8;
/** How long a note sounds when it is put in or moved (ms), so you hear what you wrote. */
const AUDITION_MS = 180;
/** Zoom limits (CSS px per step). */
const ROLL_ZOOM = { min: 4, max: 90 };
const PLAYLIST_ZOOM = { min: 1.2, max: 40 };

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
  /** Fractions of a row the wheel has scrolled, kept until they make a whole row. */
  let rollRowRest = 0;
  let playlistRowRest = 0;

  /** @returns {Track|null} */
  function selected() {
    return store.song.tracks[ui.selectedTrack] || null;
  }

  /** @returns {boolean} the piano roll shows and the player is working in it (keys act on its notes) */
  function rollActive() {
    return ui.focus === 'roll' && ui.panes.includes('pianoroll');
  }

  /** @returns {boolean} the playlist shows and the player is working in it */
  function playlistActive() {
    return ui.focus === 'playlist' && ui.panes.includes('playlist');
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
  const seq = createSeqActions({ defs, store, ui, redraw, select: deps.select, say: deps.say, send, patternFor, growTo, launchIfPlaying });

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
      ui.patternStart = start;
      launchAll(start);
      sessionStore.request({ op: 'play', mode: 'jam', fromStep: start });
    } else {
      sessionStore.request({ op: 'play', mode: 'song', fromStep: s.fromStep });
    }
    redraw('top');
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
    if (ui.panes.includes('pianoroll')) centreRoll();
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
   * A drum step painted on or off.
   * @param {any} a
   * @returns {void}
   */
  function stepSet(a) {
    const t = store.song.tracks[a.trackId];
    if (!t || t.kind !== 'drums') return;
    // The row a press lands on becomes the picked row (the lane and the row shortcuts follow it).
    if (a.phase === 'start') seq.pick(t, a.pad);
    const pitch = DRUM_BASE_PITCH + a.pad;
    const start = a.step * TICKS_PER_STEP;
    const p = patternAt(store.song, t.id, ui.pattern);
    const there = p ? Object.values(p.notes).filter((n) => n.pitch === pitch && Math.floor(n.start / TICKS_PER_STEP) === a.step) : [];
    /** @type {Edit[]} */
    const edits = [];
    if (a.on) {
      if (there.length) return;
      const pat = patternFor(t.id, edits);
      edits.push({ op: 'noteAdd', patternId: pat.id, note: { id: store.newId(), start, length: TICKS_PER_STEP, pitch, vel: NEW_VEL } });
      // The sequencer shows as many steps as the longest pattern at this number: a step past this
      // pattern's own end makes it longer (whole bars), in the same change, so the step sounds.
      growTo(pat.id, pat.lengthSteps, start + TICKS_PER_STEP, edits);
      if (send(edits, a.gesture)) {
        audition(t.id, pitch, NEW_VEL);
        if (pat.isNew) launchIfPlaying(t.id, pat.id);
      }
    } else if (p) {
      for (const n of there) edits.push({ op: 'noteRemove', patternId: p.id, noteId: n.id });
      send(edits, a.gesture);
    }
    if (ui.selectedTrack !== t.id) deps.select(t.id);
  }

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
    centreRoll();
    deps.fitPanes();
    ui.focus = 'roll';
    redraw('all');
  }

  /** Scrolls the piano roll so the pattern's notes (or middle C) are in view. @returns {void} */
  function centreRoll() {
    const t = selected();
    if (!t) return;
    const p = patternAt(store.song, t.id, ui.pattern);
    const notes = p ? Object.values(p.notes) : [];
    if (t.kind === 'drums') { ui.roll.drumTop = 0; return; }
    if (!notes.length) { ui.roll.scrollY = 72; return; }
    const hi = Math.max(...notes.map((n) => n.pitch));
    ui.roll.scrollY = Math.min(127, hi + 6);
  }

  // ---------------------------------------------------------------- piano roll

  /**
   * @param {any} a  rollAdd { pitch, start }
   * @returns {void}
   */
  function rollAdd(a) {
    const t = selected();
    if (!t) return;
    const r = pitchRange(t);
    const pitch = Math.max(r.lo, Math.min(r.hi, a.pitch));
    /** @type {Edit[]} */
    const edits = [];
    const pat = patternFor(t.id, edits);
    const id = store.newId();
    const length = Math.max(1, ui.roll.lastLength);
    edits.push({ op: 'noteAdd', patternId: pat.id, note: { id, start: Math.max(0, a.start), length, pitch, vel: NEW_VEL } });
    growTo(pat.id, pat.lengthSteps, a.start + length, edits);
    if (!send(edits, a.gesture)) return;
    ui.roll.sel = new Set([id]);
    ui.focus = 'roll';
    audition(t.id, pitch, NEW_VEL);
    if (pat.isNew) launchIfPlaying(t.id, pat.id);
  }

  /**
   * @param {any} a  rollMove { origin, dStart, dPitch, gesture }
   * @returns {void}
   */
  function rollMove(a) {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!t || !p) return;
    const origin = a.origin.filter((/** @type {any} */ o) => p.notes[o.id]);
    if (!origin.length) return;
    const r = pitchRange(t);
    // Keep the group together at the edges: the whole move stops where the first note would.
    let dStart = a.dStart;
    let dPitch = a.dPitch;
    for (const o of origin) {
      dStart = Math.max(dStart, -o.start);
      dPitch = Math.max(Math.min(dPitch, r.hi - o.pitch), r.lo - o.pitch);
    }
    /** @type {Edit[]} */
    const edits = origin.map((/** @type {any} */ o) => ({ op: 'noteSet', patternId: p.id, noteId: o.id, changes: { start: o.start + dStart, pitch: o.pitch + dPitch } }));
    growTo(p.id, p.lengthSteps, Math.max(...origin.map((/** @type {any} */ o) => o.start + dStart + o.length)), edits);
    const before = p.notes[origin[0].id].pitch;
    send(edits, a.gesture);
    ui.roll.lastLength = origin[0].length;
    ui.focus = 'roll';
    if (origin.length === 1 && origin[0].pitch + dPitch !== before && a.phase !== 'end') audition(t.id, origin[0].pitch + dPitch, p.notes[origin[0].id].vel);
  }

  /**
   * @param {any} a  rollResize { origin, dLength, gesture }
   * @returns {void}
   */
  function rollResize(a) {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!t || !p) return;
    const min = Math.max(1, Math.min(ui.roll.snap, TICKS_PER_STEP));
    const origin = a.origin.filter((/** @type {any} */ o) => p.notes[o.id]);
    /** @type {Edit[]} */
    const edits = origin.map((/** @type {any} */ o) => ({ op: 'noteSet', patternId: p.id, noteId: o.id, changes: { length: Math.max(min, o.length + a.dLength) } }));
    if (!edits.length) return;
    growTo(p.id, p.lengthSteps, Math.max(...origin.map((/** @type {any} */ o) => o.start + Math.max(min, o.length + a.dLength))), edits);
    send(edits, a.gesture);
    ui.roll.lastLength = Math.max(min, origin[0].length + a.dLength);
    ui.focus = 'roll';
  }

  /**
   * Removes notes of the shown pattern.
   * @param {string[]} ids
   * @returns {void}
   */
  function removeNotes(ids) {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!p) return;
    send(ids.filter((id) => p.notes[id]).map((id) => ({ op: 'noteRemove', patternId: p.id, noteId: id })));
    for (const id of ids) ui.roll.sel.delete(id);
  }

  /**
   * @param {any} a  rollSelect { ids, add, toggle }
   * @returns {void}
   */
  function rollSelect(a) {
    const sel = ui.roll.sel;
    if (a.toggle) { for (const id of a.ids) { if (sel.has(id)) sel.delete(id); else sel.add(id); } }
    else if (a.add) for (const id of a.ids) sel.add(id);
    else ui.roll.sel = new Set(a.ids);
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (p && a.ids.length === 1 && p.notes[a.ids[0]]) ui.roll.lastLength = p.notes[a.ids[0]].length;
    ui.focus = 'roll';
    redraw('roll');
  }

  /**
   * @param {any} a  velSet { changes, gesture }
   * @returns {void}
   */
  function velSet(a) {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!p) return;
    send(a.changes.filter((/** @type {any} */ c) => p.notes[c.id] && p.notes[c.id].vel !== c.vel)
      .map((/** @type {any} */ c) => ({ op: 'noteSet', patternId: p.id, noteId: c.id, changes: { vel: c.vel } })), a.gesture);
    ui.focus = 'roll';
  }

  /**
   * Copies the picked notes (times kept relative to the first one).
   * @returns {boolean}
   */
  function copy() {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!p || !ui.roll.sel.size) return false;
    const notes = [...ui.roll.sel].map((id) => p.notes[id]).filter(Boolean);
    if (!notes.length) return false;
    const first = Math.min(...notes.map((n) => n.start));
    const end = Math.max(...notes.map((n) => n.start + n.length));
    // The copy covers whole beats, so a paste lands on the grid the way it was copied.
    const beat = 4 * TICKS_PER_STEP;
    const span = Math.max(beat, Math.ceil((end - first) / beat) * beat);
    ui.clipboard = { notes: notes.map((n) => ({ start: n.start - first, length: n.length, pitch: n.pitch, vel: n.vel })), span, from: p.id, kind: t.kind };
    ui.pasteAt = first + span;
    return true;
  }

  /**
   * Pastes the copied notes at the paste point (right after what was copied, then after each paste).
   * @returns {void}
   */
  function paste() {
    const t = selected();
    const clip = ui.clipboard;
    if (!t || !clip) return;
    // Synth notes on a drum track would all land on one pad: say so instead.
    if (clip.kind && clip.kind !== t.kind) {
      deps.say(clip.kind === 'synth' ? 'Those notes are from a synth: they cannot go on a drum track.' : 'Those are drum hits: they cannot go on a synth track.', true);
      return;
    }
    const r = pitchRange(t);
    /** @type {Edit[]} */
    const edits = [];
    const pat = patternFor(t.id, edits);
    // Into the pattern it came from: right after the last paste. Into another pattern: at the bar
    // at the piano roll's left edge, so it lands where the player is looking.
    const barTicks = STEPS_PER_BAR * TICKS_PER_STEP;
    const at = pat.id === clip.from ? (ui.pasteAt || 0) : Math.floor(Math.max(0, ui.roll.scrollX) / STEPS_PER_BAR) * barTicks;
    clip.from = pat.id;
    /** @type {string[]} */
    const ids = [];
    let end = 0;
    for (const n of clip.notes) {
      const id = store.newId();
      ids.push(id);
      const start = at + n.start;
      end = Math.max(end, start + n.length);
      edits.push({ op: 'noteAdd', patternId: pat.id, note: { id, start, length: n.length, pitch: Math.max(r.lo, Math.min(r.hi, n.pitch)), vel: n.vel } });
    }
    growTo(pat.id, pat.lengthSteps, end, edits);
    if (!send(edits)) return;
    ui.roll.sel = new Set(ids);
    ui.pasteAt = at + clip.span;
    ui.focus = 'roll';
    if (pat.isNew) launchIfPlaying(t.id, pat.id);
  }

  /**
   * Arrow keys: move the picked notes by the snap, a semitone, or an octave.
   * @param {number} dTicks
   * @param {number} dRows
   * @returns {void}
   */
  function nudge(dTicks, dRows) {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!t || !p || !ui.roll.sel.size) return;
    const origin = [...ui.roll.sel].map((id) => p.notes[id]).filter(Boolean).map((n) => ({ id: n.id, start: n.start, pitch: n.pitch, length: n.length }));
    rollMove({ origin, dStart: dTicks, dPitch: dRows, phase: 'end', gesture: undefined });
  }

  /**
   * Scrolls or zooms the piano roll or the playlist.
   * @param {any} a  viewChange { view, dx, dy, zoom, anchor }
   * @returns {void}
   */
  function viewChange(a) {
    if (a.view === 'roll') {
      const r = ui.roll;
      if (a.zoom !== 1) {
        const z = Math.max(ROLL_ZOOM.min, Math.min(ROLL_ZOOM.max, r.zoomX * a.zoom));
        r.scrollX = Math.max(0, a.anchor - (a.anchor - r.scrollX) * (r.zoomX / z));
        r.zoomX = z;
      }
      r.scrollX = Math.max(0, r.scrollX + a.dx);
      rollRowRest += a.dy;
      const whole = Math.trunc(rollRowRest);
      rollRowRest -= whole;
      const t = selected();
      if (t && t.kind === 'drums') r.drumTop = Math.max(0, Math.min(pads - 1, r.drumTop - whole));
      else r.scrollY = Math.max(12, Math.min(127, r.scrollY + whole));
      redraw('roll');
      return;
    }
    const pl = ui.playlist;
    if (a.zoom !== 1) {
      const z = Math.max(PLAYLIST_ZOOM.min, Math.min(PLAYLIST_ZOOM.max, pl.zoomX * a.zoom));
      pl.scrollX = Math.max(0, a.anchor - (a.anchor - pl.scrollX) * (pl.zoomX / z));
      pl.zoomX = z;
    }
    pl.scrollX = Math.max(0, pl.scrollX + a.dx);
    playlistRowRest += a.dy;
    const whole = Math.trunc(playlistRowRest);
    playlistRowRest -= whole;
    pl.scrollY = Math.max(0, Math.min(Math.max(0, store.song.trackOrder.length - 1), pl.scrollY + whole));
    redraw('playlist');
  }

  // ---------------------------------------------------------------- playlist

  /**
   * Paints the current pattern number on a track (or on every track that has it) at a step.
   * @param {any} a  placePaint { trackId, step }
   * @returns {void}
   */
  function placePaint(a) {
    const ids = ui.playlist.paintAll ? store.song.trackOrder : [a.trackId];
    /** @type {Edit[]} */
    const edits = [];
    for (const id of ids) {
      const p = patternAt(store.song, id, ui.pattern);
      if (!p) continue;
      // Not on top of a block that is already there.
      const busy = Object.values(store.song.placements).some((x) => x.trackId === id && a.step < x.startStep + x.lengthSteps && a.step + p.lengthSteps > x.startStep);
      if (busy) continue;
      edits.push({ op: 'placeAdd', placement: { id: store.newId(), patternId: p.id, trackId: id, startStep: a.step, lengthSteps: p.lengthSteps } });
    }
    ui.focus = 'playlist';
    if (edits.length === 1) ui.playlist.sel = edits[0].placement.id;
    send(edits);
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
      case A.ACTION_SEQ_FOLD:
        if (ui.seqFolded.has(a.id)) ui.seqFolded.delete(a.id); else ui.seqFolded.add(a.id);
        redraw('seq');
        return true;
      case A.ACTION_STEP_SET: stepSet(a); return true;
      case A.ACTION_ROLL_OPEN: rollOpen(a.trackId); return true;
      case A.ACTION_ROLL_ADD: rollAdd(a); return true;
      case A.ACTION_ROLL_SELECT: rollSelect(a); return true;
      case A.ACTION_ROLL_BOX: ui.roll.box = a.box; redraw('roll'); return true;
      case A.ACTION_ROLL_MOVE: rollMove(a); return true;
      case A.ACTION_ROLL_RESIZE: rollResize(a); return true;
      case A.ACTION_ROLL_REMOVE: removeNotes(a.ids); ui.focus = 'roll'; return true;
      case A.ACTION_VEL_SET: velSet(a); return true;
      case A.ACTION_VIEW_CHANGE: viewChange(a); return true;
      case A.ACTION_PLACE_PAINT: placePaint(a); return true;
      case A.ACTION_PLACE_SELECT: ui.playlist.sel = a.id || ''; ui.focus = 'playlist'; redraw('playlist'); return true;
      case A.ACTION_PLACE_MOVE: {
        const p = store.song.placements[a.id];
        if (p) store.request({ op: 'placeSet', placementId: a.id, changes: { startStep: Math.max(0, a.origin.startStep + a.dStep) } }, { gesture: a.gesture });
        return true;
      }
      case A.ACTION_PLACE_RESIZE: {
        const p = store.song.placements[a.id];
        if (p) store.request({ op: 'placeSet', placementId: a.id, changes: { lengthSteps: Math.max(STEPS_PER_BAR, a.origin.lengthSteps + a.dLength) } }, { gesture: a.gesture });
        return true;
      }
      case A.ACTION_PLACE_REMOVE:
        if (store.song.placements[a.id]) store.request({ op: 'placeRemove', placementId: a.id });
        if (ui.playlist.sel === a.id) ui.playlist.sel = '';
        return true;
      case A.ACTION_SONG_SEEK:
        sessionStore.request({ op: 'seek', step: a.step });
        // Playing the song: start again from the new place.
        if (sessionStore.session.playing && sessionStore.session.mode === 'song') sessionStore.request({ op: 'play', mode: 'song', fromStep: a.step });
        redraw('playlist');
        return true;
      case A.ACTION_LOOP_SET:
        sessionStore.request({ op: 'loopSet', on: true, startStep: a.startStep, endStep: a.endStep });
        redraw('playlist');
        return true;
      case A.ACTION_LOOP_TOGGLE: {
        const l = sessionStore.session.loop;
        sessionStore.request({ op: 'loopSet', on: !l.on, startStep: l.startStep, endStep: l.endStep });
        redraw('playlist');
        return true;
      }
      case A.ACTION_PAINT_ALL_TOGGLE: ui.playlist.paintAll = !ui.playlist.paintAll; redraw('playlist'); return true;
      case A.ACTION_TAB_SELECT:
        if (a.group === 'patLen') { setLength(Number(a.id)); return true; }
        if (a.group === 'snap') { ui.roll.snap = Math.max(1, Number(a.id) || 24); redraw('roll'); return true; }
        if (a.group === 'playMode') {
          if (a.id === ui.playMode) return true;
          // The tab only chooses what Play and Space start next. It never stops the music (that is
          // the whole room's): what plays now is marked on its own tab (view/topBar.js).
          ui.playMode = a.id === 'song' || a.id === 'clips' ? a.id : 'pattern';
          redraw('top');
          redraw('panes');
          return true;
        }
        return false;
      case A.ACTION_COPY:
        if (seq.active()) seq.rowTool({ tool: 'copy' });
        else if (rollActive()) copy();
        return true;
      case A.ACTION_PASTE:
        if (seq.active()) seq.rowTool({ tool: 'paste' });
        else if (rollActive() || (ui.clipboard && ui.panes.includes('pianoroll'))) paste();
        return true;
      case A.ACTION_DUPLICATE: if (rollActive() && copy()) paste(); return true;
      case A.ACTION_SELECT_ALL: {
        if (!ui.panes.includes('pianoroll')) return true;
        const t = selected();
        const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
        if (p) { ui.roll.sel = new Set(Object.keys(p.notes)); ui.focus = 'roll'; redraw('roll'); }
        return true;
      }
      case A.ACTION_NUDGE_LEFT: if (rollActive()) nudge(-ui.roll.snap, 0); return true;
      case A.ACTION_NUDGE_RIGHT: if (rollActive()) nudge(ui.roll.snap, 0); return true;
      case A.ACTION_NUDGE_UP: if (rollActive()) nudge(0, selected() && /** @type {Track} */ (selected()).kind === 'drums' ? -1 : 1); return true;
      case A.ACTION_NUDGE_DOWN: if (rollActive()) nudge(0, selected() && /** @type {Track} */ (selected()).kind === 'drums' ? 1 : -1); return true;
      case A.ACTION_NUDGE_UP_OCTAVE: if (rollActive()) nudge(0, 12); return true;
      case A.ACTION_NUDGE_DOWN_OCTAVE: if (rollActive()) nudge(0, -12); return true;
      default: return seq.handle(type, a);
    }
  }

  /**
   * Delete: the picked notes or block, when that is where the player is working.
   * @returns {boolean} true when something was removed here
   */
  function deleteSelection() {
    if (rollActive() && ui.roll.sel.size) { removeNotes([...ui.roll.sel]); return true; }
    if (playlistActive() && ui.playlist.sel && store.song.placements[ui.playlist.sel]) {
      store.request({ op: 'placeRemove', placementId: ui.playlist.sel });
      ui.playlist.sel = '';
      return true;
    }
    return false;
  }

  /**
   * After every song change: forget picked notes and blocks that are gone.
   * @returns {void}
   */
  function afterEdit() {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    for (const id of [...ui.roll.sel]) if (!p || !p.notes[id]) ui.roll.sel.delete(id);
    if (ui.playlist.sel && !store.song.placements[ui.playlist.sel]) ui.playlist.sel = '';
    seq.afterEdit();
  }

  return { handle, deleteSelection, afterEdit };
}
