// The part of app.js for the Piano roll: what its actions mean. Notes drawn, painted, moved,
// resized at either end, rubbed out and picked; the lane under the notes (velocity, chance,
// repeat); the tools (quantize, legato, flip, chop, glue, strum, arpeggiate: the sums are in
// rollTools.js); the chord stamp and the scale; copy and paste; the arrow keys; scroll and zoom.
// Split out of appPatterns.js only to keep each file readable; appPatterns.js hands the actions it
// does not know here.
//
// The piano roll shows one instrument inside the picked pattern: the selected instrument's part
// of it. Its instrument box switches to another instrument (that is selecting it). Many notes
// changed at once are one batch; a drag is one gesture. The song changes only through edits that
// exist: noteAdd, noteRemove, noteSet, patternSet (and patternAdd in a song with no pattern at all).
//
// The key, the scale, the chord, the tool, the snap and the zoom are this player's own
// (uiState.roll): they are not in the song and not sent to friends.
//
// Item 92 (the FL mouse): the last note touched (pressed, its properties set, its value wheeled)
// gives new notes their length, velocity, pan and release (uiState.roll.lastLength, lastVel,
// lastPan, lastRelease: this player's own). Shift-drag copies (rollCopy), Alt + wheel steps the
// lane's value (valueStep), Shift + Alt + wheel nudges (wheelNudge), the slice line cuts notes
// (slice), a double-click opens the note properties box (uiState.noteProps; its values are
// paramChange with scope 'note'). Each is one undo step, sent to friends as plain note edits.

import { TICKS_PER_STEP, STEPS_PER_BAR, MAX_PATTERN_STEPS, RANGES, DEFAULTS, playsKeys, noteValues, notStacked, partView } from './song/song.js';
import { patternAt, rollTopRow } from './view/patterns.js';
import { LANES, MIN_VEL } from './view/seqLane.js';
import { SNAPS, ROLL_TOOLS, ROLL_ZOOM, ROLL_MIN_NOTE, STRUM_AMOUNTS, ARP_DIRS, followPage } from './uiState.js';
import { rollViewport } from './view/pianoRollPane.js';
import { music, scaleById, chordById, nearestInScale, scaleShift } from './musicData.js';
import * as T from './rollTools.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/song.js').Pattern} Pattern */
/** @typedef {import('./song/song.js').Note} Note */
/** @typedef {import('./song/song.js').Edit} Edit */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./uiState.js').UiState} UiState */

/** The lanes the piano roll offers (view/seqLane.js LANES says how each value is read and written). */
const ROLL_LANES = ['vel', 'chance', 'repeat', 'pan', 'release', 'slide'];
/**
 * Item 92: one wheel step of Alt + wheel over a note, per lane: [a step, a small step (Ctrl + Alt)].
 * Release steps are in octaves of its time (it is a times-value); repeat moves by whole hits.
 */
const WHEEL_STEP = { vel: [0.04, 0.01], chance: [0.04, 0.01], pan: [0.04, 0.01], release: [1 / 8, 1 / 32], repeat: [1, 1], slide: [40, 10] };
/** The note properties box's values (scope 'note'), and the lanes the box and the wheel share. */
const PROP_VALUES = ['vel', 'pan', 'release', 'chance', 'repeat', 'slide'];

/**
 * @typedef {Object} RollDeps
 * @property {Defs} defs
 * @property {import('./song/store.js').Store} store
 * @property {import('./song/sessionStore.js').SessionStore} sessionStore
 * @property {UiState} ui
 * @property {(kind: string, arg?: string) => void} redraw
 * @property {(text: string, error?: boolean) => void} say
 * @property {() => Track|null} selected
 * @property {(trackId: string) => void} select   selects an instrument (the roll's instrument box)
 * @property {(edits: Edit[], gesture?: string) => boolean} send
 * @property {(trackId: string, edits: Edit[]) => {id: string, trackId: string, isNew: boolean, lengthSteps: number}} patternFor
 * @property {(trackId: string, patternId: string) => void} launchIfPlaying
 * @property {(trackId: string, pitch: number, vel: number) => void} audition
 * @property {(t: Track) => {lo: number, hi: number}} pitchRange
 * @property {() => number} position          the song step the sound thread is at now
 * @property {(step: number) => void} playFrom   sets where in the pattern Play starts in Pattern mode (ui.patternFrom),
 *                                             and jumps there at once while the pattern plays
 */

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * A per-note value made tidy for the song: inside its range, rounded the way the lane rounds it.
 * @param {string} key   vel, pan, release, chance, repeat or slide
 * @param {number} v
 * @returns {number}
 */
function tidyValue(key, v) {
  switch (key) {
    case 'vel': return Math.round(clamp(v, MIN_VEL, 1) * 1000) / 1000;
    case 'pan': return Math.round(clamp(v, RANGES.notePan.min, RANGES.notePan.max) * 100) / 100;
    case 'release': { const r = Math.round(clamp(v, RANGES.release.min, RANGES.release.max) * 100) / 100; return Math.abs(r - 1) < 0.005 ? 1 : r; }
    case 'chance': return Math.round(clamp(v, RANGES.chance.min, RANGES.chance.max) * 100) / 100;
    case 'repeat': return Math.round(clamp(v, RANGES.repeat.min, RANGES.repeat.max));
    case 'slide': return Math.round(clamp(v, RANGES.slide.min, RANGES.slide.max));
    default: return v;
  }
}

/**
 * The values of a note the note properties box shows (and Reset puts back).
 * @param {Note} n
 * @returns {{vel: number, pan: number, release: number, chance: number, repeat: number, slide: number, start: number, length: number, pitch: number}}
 */
function propsOf(n) {
  return Object.assign({ vel: n.vel, start: n.start, length: n.length, pitch: n.pitch }, noteValues(n));
}

/**
 * @param {RollDeps} deps
 */
export function createRollActions(deps) {
  const { defs, store, ui, redraw, selected, send, patternFor, launchIfPlaying, audition, pitchRange } = deps;
  const pads = defs.drums.pads.length;
  /** Fractions of a row the wheel has scrolled, kept until they make a whole row. */
  let rollRowRest = 0;
  /** CSS px of the note rows on screen, as the roll last told (for keeping the scroll in range). */
  let areaH = 200;
  /** The Paint drag in progress: its gesture, how far apart its notes are, where its first note starts (item 131), the last cell it filled. */
  /** @type {{gesture: string, stride: number, origin: number, last: number|null}|null} */
  let painting = null;
  /** Item 92: the copies a Shift-drag in progress made (original id -> copy id), by its gesture. */
  /** @type {{gesture: string, map: Object<string, string>, picked: boolean}|null} */
  let copying = null;

  /**
   * Item 92: a note touched (pressed, its properties set, its value wheeled) is what new notes are
   * made like: its length, velocity, pan and release. This player's own, not in the song.
   * @param {Note} n
   * @returns {void}
   */
  function remember(n) {
    const v = noteValues(n);
    ui.roll.lastLength = n.length;
    ui.roll.lastVel = n.vel;
    ui.roll.lastPan = v.pan;
    ui.roll.lastRelease = v.release;
  }

  /** @returns {boolean} the piano roll shows and the player is working in it (keys act on its notes) */
  function active() {
    return ui.focus === 'roll' && ui.panes.includes('pianoroll');
  }

  /** @returns {Pattern|null} the pattern the piano roll shows */
  function shown() {
    const t = selected();
    return t ? patternAt(store.song, t.id, ui.pattern) : null;
  }

  /** @returns {number} the grid step in ticks: the snap, or a 16th while the snap is off */
  function grid() {
    return ui.roll.snap > 1 ? ui.roll.snap : TICKS_PER_STEP;
  }

  /**
   * The row a note lands on: inside what the track can play, and on the scale when "snap to
   * scale" is on (synth tracks).
   * @param {Track} t
   * @param {number} pitch
   * @returns {number}
   */
  function land(t, pitch) {
    const r = pitchRange(t);
    let p = clamp(Math.round(pitch), r.lo, r.hi);
    if (playsKeys(t.kind) && ui.roll.scaleSnap) p = clamp(nearestInScale(p, ui.roll.key, scaleById(ui.roll.scale)), r.lo, r.hi);
    return p;
  }

  /** Scrolls the piano roll so the pattern's notes (or middle C) are in view. @returns {void} */
  function centre() {
    const t = selected();
    if (!t) return;
    const p = patternAt(store.song, t.id, ui.pattern);
    const notes = p ? Object.values(p.notes) : [];
    if (t.kind === 'drums') { ui.roll.drumTop = 0; ui.roll.fit = null; return; }
    // The span of keys to show: the notes there are, or the octave above middle C for an empty
    // part. The roll puts it in the middle of the rows it really has on screen (rollTopRow), so
    // this is right also for a window that is not laid out yet.
    const hi = notes.length ? Math.max(...notes.map((n) => n.pitch)) : 72;
    const lo = notes.length ? Math.min(...notes.map((n) => n.pitch)) : 60;
    ui.roll.fit = { lo, hi };
    ui.roll.scrollY = rollTopRow(ui.roll, false, pads, areaH);
  }

  // ---------------------------------------------------------------- notes

  /**
   * Puts a note (or the chord that is chosen, with the note as its lowest) at a place. A row
   * that already has a note there is left alone.
   * @param {Track} t
   * @param {number} rawPitch
   * @param {number} start        ticks
   * @param {string} [gesture]
   * @param {boolean} [strict]    leave out a note that would overlap one of the same row at all
   *                              (painting); else only one that would start inside one
   * @returns {{ids: string[], taken: string}}  the notes put in, and a note that was in the way of the lowest
   */
  function addAt(t, rawPitch, start, gesture, strict) {
    const r = pitchRange(t);
    const root = land(t, rawPitch);
    const chord = playsKeys(t.kind) ? chordById(ui.roll.chord) : null;
    const pitches = chord ? chord.steps.map((s) => root + s).filter((p) => p <= r.hi) : [root];
    const length = Math.max(1, ui.roll.lastLength);
    const at = Math.max(0, Math.min(MAX_PATTERN_STEPS * TICKS_PER_STEP - length, Math.round(start)));
    const p = shown();
    const there = p ? Object.values(p.notes) : [];
    /** @type {Edit[]} */
    const edits = [];
    const pat = patternFor(t.id, edits);
    /** @type {string[]} */
    const ids = [];
    let taken = '';
    // Item 92: the last note touched says the velocity, pan and release (a value at its default is
    // left out, as before).
    const vel = tidyValue('vel', ui.roll.lastVel);
    /** @type {Object<string, number>} */
    const more = {};
    if (ui.roll.lastPan !== DEFAULTS.notePan) more.pan = tidyValue('pan', ui.roll.lastPan);
    if (ui.roll.lastRelease !== DEFAULTS.noteRelease && playsKeys(t.kind)) more.release = tidyValue('release', ui.roll.lastRelease);
    for (const pitch of pitches) {
      const busy = there.find((n) => n.pitch === pitch && n.start < (strict ? at + length : at + 1) && n.start + n.length > at);
      if (busy) { if (pitch === root) taken = busy.id; continue; }
      const id = store.newId();
      ids.push(id);
      // Item 78: the same test again where the change is applied (a friend's note there at the same moment).
      edits.push({ op: 'noteAdd', patternId: pat.id, trackId: pat.trackId, note: Object.assign({ id, start: at, length, pitch, vel }, more), ifFree: { from: at, to: strict ? at + length : at + 1, how: 'covers' } });
    }
    if (!ids.length) return { ids, taken };
    if (!send(edits, gesture)) {
      deps.say('This pattern cannot take more notes.', true);
      return { ids: [], taken: '' };
    }
    for (const e of edits) if (e.op === 'noteAdd') audition(t.id, e.note.pitch, vel);
    if (pat.isNew) launchIfPlaying(t.id, pat.id);
    return { ids, taken };
  }

  /**
   * The Draw tool: a note where the press landed. The drag that follows moves it.
   * @param {any} a  rollAdd { pitch, start, gesture }
   * @returns {void}
   */
  function rollAdd(a) {
    const t = selected();
    if (!t) return;
    const made = addAt(t, a.pitch, a.start, a.gesture, false);
    ui.roll.fresh = made.ids;
    // The place was taken: show the note that is there instead of stacking one on top of it.
    if (!made.ids.length && made.taken) ui.roll.sel = new Set([made.taken]);
    ui.focus = 'roll';
    redraw('roll');
  }

  /**
   * The Paint tool: notes one after another along the drag, each as long as the last note
   * touched, on the row the pointer is on. One drag is one undo step.
   * @param {any} a  rollPaint { pitch, tick, phase, gesture }
   * @returns {void}
   */
  function paint(a) {
    if (a.phase === 'end') {
      painting = null;
      return;
    }
    const t = selected();
    if (!t) return;
    if (!painting || painting.gesture !== a.gesture) {
      const g = grid();
      // Item 131: the first note starts where its picture showed under the pointer (the grid line at
      // or before it, the same sum as the picture's); the next ones follow it, a note's length apart.
      // (They were counted from the pattern's start, so a long note landed left of its picture.)
      const snap = ui.roll.snap > 1 ? ui.roll.snap : 1;
      const origin = Math.floor(Math.max(0, a.tick) / snap) * snap;
      painting = { gesture: a.gesture, stride: Math.max(g, Math.ceil(Math.max(1, ui.roll.lastLength) / g) * g), origin, last: null };
    }
    const cell = Math.floor((Math.max(0, a.tick) - painting.origin) / painting.stride);
    if (painting.last !== null && cell === painting.last) return;
    // Every cell between the last one filled and this one, so a fast drag leaves no gaps.
    const from = painting.last === null ? cell : painting.last + Math.sign(cell - painting.last);
    const dir = cell >= from ? 1 : -1;
    for (let c = from; dir > 0 ? c <= cell : c >= cell; c += dir) {
      const at = painting.origin + c * painting.stride;
      if (at >= 0) addAt(t, a.pitch, at, a.gesture, true);
    }
    painting.last = cell;
    ui.focus = 'roll';
  }

  /**
   * @param {any} a  rollMove { origin, dStart, dPitch, phase, gesture }
   * @returns {void}
   */
  function rollMove(a) {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (a.phase === 'end' && ui.roll.fresh.length) { ui.roll.fresh = []; redraw('roll'); }
    if (!t || !p) return;
    const origin = a.origin.filter((/** @type {any} */ o) => p.notes[o.id]);
    if (!origin.length) return;
    const r = pitchRange(t);
    // Keep the group together at the edges: the whole move stops where the first note would.
    let dStart = a.dStart;
    let dPitch = a.dPitch;
    // One note alone lands on the scale when "snap to scale" is on (a group keeps its shape).
    if (origin.length === 1 && dPitch !== 0) dPitch = land(t, origin[0].pitch + dPitch) - origin[0].pitch;
    for (const o of origin) {
      dStart = Math.max(dStart, -o.start);
      dPitch = Math.max(Math.min(dPitch, r.hi - o.pitch), r.lo - o.pitch);
    }
    /** @type {Edit[]} */
    const edits = [];
    for (const o of origin) {
      const n = p.notes[o.id];
      if (n.start !== o.start + dStart || n.pitch !== o.pitch + dPitch) edits.push({ op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: o.id, changes: { start: o.start + dStart, pitch: o.pitch + dPitch } });
    }
    const before = p.notes[origin[0].id].pitch;
    const vel = p.notes[origin[0].id].vel;
    if (edits.length) {
      send(edits, a.gesture);
    }
    ui.roll.lastLength = origin[0].length;
    ui.focus = 'roll';
    if (origin.length === 1 && origin[0].pitch + dPitch !== before && a.phase !== 'end') audition(t.id, origin[0].pitch + dPitch, vel);
  }

  /**
   * The shortest a resize may leave a note: one grid step (a 16th at most) while it snaps, a 64th
   * while it moves freely.
   * @param {boolean} free
   * @returns {number}
   */
  function minLength(free) {
    return free || ui.roll.snap <= 1 ? ROLL_MIN_NOTE : Math.max(ROLL_MIN_NOTE, Math.min(ui.roll.snap, TICKS_PER_STEP));
  }

  /**
   * The right ends of notes dragged: their lengths change.
   * @param {any} a  rollResize { origin, dLength, free, gesture }
   * @returns {void}
   */
  function rollResize(a) {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!t || !p) return;
    const min = minLength(!!a.free);
    const origin = a.origin.filter((/** @type {any} */ o) => p.notes[o.id]);
    if (!origin.length) return;
    /** @type {Edit[]} */
    const edits = [];
    for (const o of origin) {
      const length = Math.max(Math.min(min, o.length), o.length + a.dLength);
      if (p.notes[o.id].length !== length) edits.push({ op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: o.id, changes: { length } });
    }
    if (edits.length) {
      send(edits, a.gesture);
    }
    ui.roll.lastLength = Math.max(Math.min(min, origin[0].length), origin[0].length + a.dLength);
    ui.focus = 'roll';
    // Item 92: a note drawn with Shift + drag is let go.
    if (a.phase === 'end' && ui.roll.fresh.length) { ui.roll.fresh = []; redraw('roll'); }
  }

  /**
   * The left ends of notes dragged: where they start changes, where they end stays.
   * @param {any} a  rollResizeStart { origin, dStart, free, gesture }
   * @returns {void}
   */
  function rollResizeStart(a) {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!t || !p) return;
    const min = minLength(!!a.free);
    const origin = a.origin.filter((/** @type {any} */ o) => p.notes[o.id]);
    if (!origin.length) return;
    /** @type {Edit[]} */
    const edits = [];
    for (const o of origin) {
      // Not before the start of the pattern, and never shorter than the shortest note.
      const d = clamp(a.dStart, -o.start, Math.max(0, o.length - Math.min(min, o.length)));
      const n = p.notes[o.id];
      if (n.start !== o.start + d || n.length !== o.length - d) edits.push({ op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: o.id, changes: { start: o.start + d, length: o.length - d } });
    }
    if (edits.length) send(edits, a.gesture);
    const first = origin[0];
    ui.roll.lastLength = first.length - clamp(a.dStart, -first.start, Math.max(0, first.length - Math.min(min, first.length)));
    ui.focus = 'roll';
  }

  /**
   * Removes notes of the shown pattern.
   * @param {string[]} ids
   * @param {string} [gesture]   a right-drag rubs out many notes as one undo step
   * @returns {void}
   */
  function removeNotes(ids, gesture) {
    const p = shown();
    if (!p) return;
    send(ids.filter((id) => p.notes[id]).map((id) => ({ op: 'noteRemove', patternId: p.id, trackId: p.trackId, noteId: id })), gesture);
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
    ui.roll.fresh = [];
    const p = shown();
    if (p && a.ids.length === 1 && p.notes[a.ids[0]]) ui.roll.lastLength = p.notes[a.ids[0]].length;
    ui.focus = 'roll';
    redraw('roll');
  }

  /**
   * The lane under the notes: per-note values drawn (velocity, chance, repeat, pan, release or slide).
   * @param {any} a  rollLaneSet { lane, values: [{id, value}], gesture }
   * @returns {void}
   */
  function laneSet(a) {
    const p = shown();
    // The lane that is chosen now says what a height means (the screen that sent the heights
    // may still have been showing the lane chosen a moment before).
    const kind = ROLL_LANES.includes(ui.roll.lane) ? LANES[ui.roll.lane] : null;
    ui.focus = 'roll';
    if (!p || !kind || !Array.isArray(a.values)) return;
    /** @type {Edit[]} */
    const edits = [];
    for (const v of a.values) {
      const n = p.notes[v.id];
      if (!n) continue;
      const all = kind.write(n, v.value, TICKS_PER_STEP);
      /** @type {Object<string, number>} */
      const changes = {};
      for (const [k, val] of Object.entries(all)) if (/** @type {any} */ (n)[k] !== val) changes[k] = val;
      if (Object.keys(changes).length) edits.push({ op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: n.id, changes });
    }
    send(edits, a.gesture);
  }

  // ---------------------------------------------------------------- item 92: the FL mouse

  /**
   * A press on a note: it is heard and it is the last note touched (the Draw and Paint tools do
   * not pick it; input/surfaces/pianoRoll.js picks with the Select tool).
   * @param {any} a  rollGrab { id }
   * @returns {void}
   */
  function grab(a) {
    const t = selected();
    const p = shown();
    const n = p ? p.notes[a.id] : null;
    ui.focus = 'roll';
    if (!t || !n) return;
    remember(n);
    audition(t.id, n.pitch, n.vel);
  }

  /**
   * Shift + drag on notes: at the start, a copy of each note where it is (one undo step with the
   * move that follows); then the copies move as a drag moves notes. The originals stay. Copies of
   * picked notes are the picked ones afterwards (so the next Shift-drag copies them on). Let go
   * where they started, or Escape: the copies go again.
   * @param {any} a  rollCopy { origin, dStart, dPitch, phase, gesture }
   * @returns {void}
   */
  function rollCopy(a) {
    const t = selected();
    const p = shown();
    ui.focus = 'roll';
    if (!t || !p) { copying = null; return; }
    if (!copying || copying.gesture !== a.gesture) {
      if (a.phase === 'cancel') return;
      const origin = a.origin.filter((/** @type {any} */ o) => p.notes[o.id]);
      if (!origin.length) return;
      /** @type {Edit[]} */
      const edits = [];
      /** @type {Object<string, string>} */
      const map = {};
      for (const o of origin) {
        const n = p.notes[o.id];
        const id = store.newId();
        map[o.id] = id;
        edits.push({ op: 'noteAdd', patternId: p.id, trackId: p.trackId, note: /** @type {any} */ (Object.assign({ id, start: o.start, length: o.length, pitch: o.pitch, vel: n.vel }, noteValues(n))) });
      }
      if (!send(edits, a.gesture)) { deps.say('This pattern cannot take more notes.', true); return; }
      const picked = origin.every((/** @type {any} */ o) => ui.roll.sel.has(o.id));
      copying = { gesture: a.gesture, map, picked };
      if (picked) ui.roll.sel = new Set(Object.values(map));
    }
    const c = copying;
    if (a.phase === 'cancel' || (a.phase === 'end' && !a.dStart && !a.dPitch)) {
      const now = shown();
      const gone = Object.values(c.map).filter((id) => !!now && !!now.notes[id]);
      if (now && gone.length) send(gone.map((id) => ({ op: 'noteRemove', patternId: now.id, trackId: now.trackId, noteId: id })), a.gesture);
      // The copies came and went in this one gesture: no undo step that changes nothing is left (Fable review, finding 9).
      store.forgetStep(a.gesture);
      if (c.picked) ui.roll.sel = new Set(Object.keys(c.map));
      copying = null;
      redraw('roll');
      return;
    }
    const moved = a.origin.filter((/** @type {any} */ o) => c.map[o.id]).map((/** @type {any} */ o) => Object.assign({}, o, { id: c.map[o.id] }));
    rollMove({ origin: moved, dStart: a.dStart, dPitch: a.dPitch, phase: a.phase, gesture: a.gesture });
    if (a.phase === 'end') copying = null;
    redraw('roll');
  }

  /**
   * The lane a wheel step changes: the one the lane shows (velocity on a kit for values only keys have).
   * @param {Track} t
   * @returns {string}
   */
  function wheelLane(t) {
    const lane = ROLL_LANES.includes(ui.roll.lane) ? ui.roll.lane : 'vel';
    return LANES[lane] && LANES[lane].keysOnly && !playsKeys(t.kind) ? 'vel' : lane;
  }

  /**
   * Alt + wheel over a note: the lane's value of the notes a step up or down (Ctrl + Alt: a small
   * step). A run of turns is one undo step (the input layer keeps the gesture).
   * @param {any} a  rollValueStep { ids, steps, fine, gesture }
   * @returns {void}
   */
  function valueStep(a) {
    const t = selected();
    const p = shown();
    ui.focus = 'roll';
    if (!t || !p || !Array.isArray(a.ids)) return;
    const lane = wheelLane(t);
    const step = (WHEEL_STEP[/** @type {keyof typeof WHEEL_STEP} */ (lane)] || WHEEL_STEP.vel)[a.fine ? 1 : 0] * (Number(a.steps) || 0);
    /** @type {Edit[]} */
    const edits = [];
    for (const id of a.ids) {
      const n = p.notes[id];
      if (!n) continue;
      const v = propsOf(n);
      const now = /** @type {any} */ (v)[lane];
      const next = tidyValue(lane, lane === 'release' ? now * Math.pow(2, step) : now + step);
      if (next !== now) edits.push({ op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: id, changes: { [lane]: next } });
    }
    if (edits.length) send(edits, a.gesture);
    const first = shown();
    const n = first && a.ids.length ? first.notes[a.ids[0]] : null;
    if (n) remember(n);
    redraw('roll');
  }

  /**
   * Shift + Alt + wheel: the notes nudged in time by the grid (a run of turns is one undo step).
   * @param {any} a  rollWheelNudge { ids, steps, gesture }
   * @returns {void}
   */
  function wheelNudge(a) {
    const p = shown();
    ui.focus = 'roll';
    if (!p || !Array.isArray(a.ids)) return;
    const origin = a.ids.filter((/** @type {string} */ id) => p.notes[id]).map((/** @type {string} */ id) => {
      const n = p.notes[id];
      return { id, start: n.start, pitch: n.pitch, length: n.length };
    });
    if (!origin.length) return;
    rollMove({ origin, dStart: (Number(a.steps) || 0) * grid(), dPitch: 0, phase: 'key', gesture: a.gesture });
    redraw('roll');
  }

  /**
   * Item 110: the Mute tool: notes muted or unmuted (song format 16; a muted note is kept, never
   * played). Each drag is one undo step.
   * @param {any} a  rollMute { ids, mute, gesture }
   * @returns {void}
   */
  function muteNotes(a) {
    ui.focus = 'roll';
    const p = shown();
    if (!p || !Array.isArray(a.ids)) return;
    const mute = a.mute === true;
    /** @type {Edit[]} */
    const edits = [];
    for (const id of a.ids) {
      const n = p.notes[String(id)];
      if (n && n.mute !== mute) edits.push({ op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: n.id, changes: { mute } });
    }
    if (edits.length) send(edits, a.gesture);
    redraw('roll');
  }

  /**
   * The slice line: shown while it is drawn; let go, every note it crossed is cut in two where it
   * crossed (one undo step). The second half keeps all the note's values; a picked note's halves
   * are both picked.
   * @param {any} a  rollSlice { phase, line, cuts, gesture }
   * @returns {void}
   */
  function slice(a) {
    ui.focus = 'roll';
    if (a.phase === 'move') { ui.roll.slice = a.line || null; redraw('rollHover'); return; }
    ui.roll.slice = null;
    const p = shown();
    if (a.phase !== 'end' || !p || !Array.isArray(a.cuts)) { redraw('rollHover'); return; }
    /** @type {Edit[]} */
    const edits = [];
    /** @type {string[]} */
    const picked = [];
    const done = new Set();
    for (const c of a.cuts) {
      const n = p.notes[c.id];
      const at = Math.round(Number(c.tick));
      if (!n || done.has(c.id) || !(at > n.start && at < n.start + n.length)) continue;
      done.add(c.id);
      const id = store.newId();
      edits.push({ op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: n.id, changes: { length: at - n.start } });
      edits.push({ op: 'noteAdd', patternId: p.id, trackId: p.trackId, note: /** @type {any} */ (Object.assign({ id, start: at, length: n.start + n.length - at, pitch: n.pitch, vel: n.vel }, noteValues(n))) });
      if (ui.roll.sel.has(n.id)) picked.push(id);
    }
    if (edits.length) {
      if (send(edits, a.gesture)) for (const id of picked) ui.roll.sel.add(id);
      else deps.say('This pattern cannot take more notes.', true);
    }
    redraw('roll');
  }

  /**
   * A double-click on a note: the note properties box, for that note, or for every picked note
   * when it is one of them (then without its place, length and key, as in FL).
   * @param {any} a  rollProps { id }
   * @returns {void}
   */
  function openProps(a) {
    const t = selected();
    const p = shown();
    const n = p ? p.notes[a.id] : null;
    if (!t || !p || !n) return;
    const ids = ui.roll.sel.has(n.id) ? [...ui.roll.sel].filter((id) => !!p.notes[id]) : [n.id];
    /** @type {Object<string, any>} */
    const before = {};
    for (const id of ids) before[id] = propsOf(p.notes[id]);
    ui.rollMenu = null;
    ui.openChoice = '';
    ui.noteProps = { id: n.id, ids, before, patternId: p.id, trackId: p.trackId };
    remember(n);
    ui.focus = 'roll';
    redraw('roll');
  }

  /** @returns {Pattern|null} the pattern the box's notes are in, while it shows them */
  function propsPattern() {
    const np = ui.noteProps;
    const p = shown();
    return np && p && p.id === np.patternId && p.trackId === np.trackId && p.notes[np.id] ? p : null;
  }

  /**
   * A value of the note properties box changed (scope 'note'): on its notes, as one undo step per
   * drag or typed value.
   * @param {string} param   vel, pan, release, chance, repeat, slide; pitch, start, length (steps)
   * @param {number} value
   * @param {string} [gesture]
   * @returns {void}
   */
  function propsChange(param, value, gesture) {
    const np = ui.noteProps;
    const p = propsPattern();
    const t = selected();
    ui.focus = 'roll';
    if (!np || !p || !t) return;
    /** @type {Edit[]} */
    const edits = [];
    const v = Number(value);
    if (!Number.isFinite(v)) return;
    if (PROP_VALUES.includes(param)) {
      const next = tidyValue(param, v);
      for (const id of np.ids) {
        const n = p.notes[id];
        if (n && /** @type {any} */ (propsOf(n))[param] !== next) edits.push({ op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: id, changes: { [param]: next } });
      }
    } else if (np.ids.length === 1) {
      const n = p.notes[np.id];
      /** @type {Object<string, number>} */
      let changes = {};
      const last = MAX_PATTERN_STEPS * TICKS_PER_STEP;
      // The box's key knob is called 'root' (so it reads as a note name).
      if (param === 'pitch' || param === 'root') { const r = pitchRange(t); changes = { pitch: clamp(Math.round(v), r.lo, r.hi) }; }
      else if (param === 'start') changes = { start: clamp(Math.round(v * TICKS_PER_STEP), 0, last - n.length) };
      else if (param === 'length') changes = { length: clamp(Math.round(v * TICKS_PER_STEP), ROLL_MIN_NOTE, last - n.start) };
      const real = Object.keys(changes).filter((k) => /** @type {any} */ (n)[k] !== changes[k]);
      if (real.length) edits.push({ op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: n.id, changes });
      if (changes.pitch !== undefined && real.length) audition(t.id, changes.pitch, n.vel);
    }
    if (edits.length) send(edits, gesture);
    const now = propsPattern();
    if (now) remember(now.notes[np.id]);
    redraw('roll');
  }

  /**
   * The box's Reset: its notes get back the values they had when it opened (one undo step).
   * @returns {void}
   */
  function propsReset() {
    const np = ui.noteProps;
    const p = propsPattern();
    if (!np || !p) return;
    /** @type {Edit[]} */
    const edits = [];
    for (const id of np.ids) {
      const n = p.notes[id];
      const b = np.before[id];
      if (!n || !b) continue;
      const now = /** @type {any} */ (propsOf(n));
      /** @type {Object<string, number>} */
      const changes = {};
      for (const k of Object.keys(b)) if (now[k] !== b[k]) changes[k] = b[k];
      if (Object.keys(changes).length) edits.push({ op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: id, changes });
    }
    if (edits.length) send(edits);
    const n = p.notes[np.id];
    if (n) remember(n);
    ui.focus = 'roll';
    redraw('roll');
  }

  // ---------------------------------------------------------------- copy, paste, the arrow keys

  /**
   * Copies the picked notes (times kept relative to the first one).
   * @returns {boolean}
   */
  function copy() {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!t || !p || !ui.roll.sel.size) return false;
    const notes = [...ui.roll.sel].map((id) => p.notes[id]).filter(Boolean);
    if (!notes.length) return false;
    const first = Math.min(...notes.map((n) => n.start));
    const end = Math.max(...notes.map((n) => n.start + n.length));
    // The copy covers whole beats, so a paste lands on the grid the way it was copied.
    const beat = 4 * TICKS_PER_STEP;
    const span = Math.max(beat, Math.ceil((end - first) / beat) * beat);
    ui.clipboard = /** @type {any} */ ({
      notes: notes.map((n) => Object.assign({ start: n.start - first, length: n.length, pitch: n.pitch, vel: n.vel }, noteValues(n))),
      span, from: p.id, kind: t.kind,
    });
    ui.pasteAt = first + span;
    return true;
  }

  /**
   * Pastes the copied notes at the paste point (right after what was copied, then after each paste).
   * @returns {void}
   */
  function paste() {
    const t = selected();
    const clip = /** @type {any} */ (ui.clipboard);
    if (!t || !clip) return;
    // Synth notes on a drum track would all land on one pad: say so instead.
    if (clip.kind && (clip.kind === 'drums') !== (t.kind === 'drums')) {
      deps.say(clip.kind !== 'drums' ? 'Those notes are from a synth: they cannot go on a drum track.' : 'Those are drum hits: they cannot go on a synth track.', true);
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
    // Item 100: a copy never lands exactly on top of a note (same pitch, same start): that one is
    // left out, and each add says so (ifFree), so a friend's note there at the same moment counts too.
    const there = pat.isNew ? null : partView(store.song, pat.id, pat.trackId);
    const wanted = clip.notes.map((/** @type {any} */ n) => Object.assign({}, n, { start: at + n.start, pitch: clamp(n.pitch, r.lo, r.hi) }));
    const fresh = notStacked(there ? there.notes : null, wanted);
    if (!fresh.length) { deps.say('Those notes are already there.'); ui.pasteAt = at + clip.span; return; }
    /** @type {string[]} */
    const ids = [];
    for (const n of fresh) {
      const id = store.newId();
      ids.push(id);
      /** @type {any} */
      const note = Object.assign({ id, start: n.start, length: n.length, pitch: n.pitch, vel: n.vel }, noteValues(n));
      edits.push({ op: 'noteAdd', patternId: pat.id, trackId: pat.trackId, note, ifFree: { from: n.start, to: n.start + 1, how: 'starts' } });
    }
    if (!send(edits)) { deps.say(there ? 'Those notes could not go in: the pattern is full, or a friend just put a note there.' : 'This pattern cannot take more notes.', true); return; }
    if (fresh.length < wanted.length) deps.say((wanted.length - fresh.length) + ' of the notes were already there: left out, so no note is doubled.');
    ui.roll.sel = new Set(ids);
    ui.pasteAt = at + clip.span;
    ui.focus = 'roll';
    if (pat.isNew) launchIfPlaying(t.id, pat.id);
  }

  /**
   * Arrow keys: move the picked notes in time, by a row, or by an octave. With "snap to scale"
   * on, one row up or down is the next note of the scale for every picked note.
   * @param {number} dTicks
   * @param {number} dRows
   * @returns {void}
   */
  function nudge(dTicks, dRows) {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    if (!t || !p || !ui.roll.sel.size) return;
    const notes = [...ui.roll.sel].map((id) => p.notes[id]).filter(Boolean);
    const scale = playsKeys(t.kind) && ui.roll.scaleSnap ? scaleById(ui.roll.scale) : null;
    if (scale && Math.abs(dRows) === 1 && !dTicks) {
      const r = pitchRange(t);
      const moved = notes.map((n) => ({ n, pitch: scaleShift(n.pitch, dRows, ui.roll.key, scale) }));
      if (moved.some((m) => m.pitch < r.lo || m.pitch > r.hi)) return;
      send(moved.filter((m) => m.pitch !== m.n.pitch).map((m) => ({ op: 'noteSet', patternId: p.id, trackId: p.trackId, noteId: m.n.id, changes: { pitch: m.pitch } })));
      if (moved.length === 1) audition(t.id, moved[0].pitch, moved[0].n.vel);
      return;
    }
    const origin = notes.map((n) => ({ id: n.id, start: n.start, pitch: n.pitch, length: n.length }));
    rollMove({ origin, dStart: dTicks, dPitch: dRows, phase: 'key', gesture: undefined });
  }

  // ---------------------------------------------------------------- tools

  /**
   * One use of a tool, on the picked notes (on every note of the pattern when none is picked).
   * Each use is one undo step.
   * @param {string} name   see ACTION_ROLL_TOOL
   * @returns {void}
   */
  function tool(name) {
    const t = selected();
    const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
    ui.focus = 'roll';
    if (!t || !p) { deps.say('No notes here yet.'); return; }
    const all = Object.values(p.notes);
    const picked = all.filter((n) => ui.roll.sel.has(n.id));
    const notes = picked.length ? picked : all;
    const g = grid();
    if (name === 'selectAll') { ui.roll.sel = new Set(all.map((n) => n.id)); redraw('roll'); return; }
    if (name === 'invert') { ui.roll.sel = new Set(all.filter((n) => !ui.roll.sel.has(n.id)).map((n) => n.id)); redraw('roll'); return; }
    if (name === 'duplicate') {
      if (!picked.length) deps.say('Pick the notes to duplicate first.');
      else if (copy()) paste();
      return;
    }
    if (!notes.length) { deps.say('No notes here yet.'); return; }
    /** @type {T.ToolResult|null} */
    let res = null;
    let none = 'Nothing to change.';
    switch (name) {
      case 'quantize': res = T.quantize(p.id, notes, g, false); none = 'Every note starts on the grid already.'; break;
      case 'quantizeEnds': res = T.quantize(p.id, notes, g, true); none = 'Every note starts and ends on the grid already.'; break;
      case 'legato': res = T.legato(p.id, notes); none = 'Every note already runs up to the next one.'; break;
      case 'flipTime': res = T.flipTime(p.id, notes); break;
      case 'flipPitch': res = T.flipPitch(p.id, notes); break;
      case 'chop': res = T.chop(p.id, notes, g, () => store.newId()); none = 'No note is longer than one grid step: nothing to chop.'; if (!picked.length) res.select = null; break;
      case 'glue':
        if (picked.length < 2) { deps.say('Pick two or more notes of the same pitch to glue them.'); return; }
        res = T.glue(p.id, picked);
        none = 'Glue joins picked notes of the same pitch: none of the picked ones share a pitch.';
        break;
      case 'strumUp': case 'strumDown': {
        const amount = (STRUM_AMOUNTS[ui.roll.strum] || STRUM_AMOUNTS[0]).ticks;
        res = T.strum(p.id, notes, amount, name === 'strumDown');
        none = 'Strum works on chords: notes that start together.';
        break;
      }
      case 'arp': {
        const dir = (ARP_DIRS[ui.roll.arp.dir] || ARP_DIRS[0]).id;
        const octaves = playsKeys(t.kind) ? clamp(Math.round(ui.roll.arp.octaves) || 1, 1, 3) : 1;
        res = T.arpeggiate(p.id, notes, g, /** @type {any} */ (dir), octaves, pitchRange(t).hi, () => store.newId());
        none = 'Arpeggiate works on chords: notes that start together.';
        if (!picked.length) res.select = null;
        break;
      }
      default: return;
    }
    if (!res.edits.length) { deps.say(none); return; }
    // The tools (rollTools.js) name the pattern; the notes are this track's part of it.
    for (const e of res.edits) e.trackId = p.trackId;
    if (!send(res.edits)) { deps.say('That would be more notes than a pattern can hold.', true); return; }
    if (res.select) ui.roll.sel = new Set(res.select);
    redraw('roll');
  }

  // ---------------------------------------------------------------- the view

  /**
   * Keeps the scroll inside what there is to see (the rows the track has, the longest pattern).
   * @returns {void}
   */
  function keepInRange() {
    const r = ui.roll;
    const t = selected();
    const drums = !!t && t.kind === 'drums';
    const top = rollTopRow(r, drums, pads, areaH);
    if (drums) r.drumTop = top; else r.scrollY = top;
    r.scrollX = clamp(r.scrollX, 0, MAX_PATTERN_STEPS - 4);
  }

  /**
   * Scrolls or zooms the piano roll.
   * @param {any} a  viewChange { view: 'roll', dx, dy, zoom, anchor, zoomY, anchorPitch, rowsAbove, areaH }
   * @returns {void}
   */
  function viewChange(a) {
    const r = ui.roll;
    const t = selected();
    const drums = !!t && t.kind === 'drums';
    if (a.areaH > 0) areaH = a.areaH;
    // The player takes over the scroll: from where the roll stands now.
    if (r.fit) { if (!drums) r.scrollY = rollTopRow(r, false, pads, areaH); r.fit = null; }
    keepInRange();
    // Item 112: the scroll strip says where the view starts (toStart) and, from an end of its thumb,
    // how many steps show (toVisible: the zoom).
    if (typeof a.toStart === 'number' && isFinite(a.toStart)) {
      if (typeof a.toVisible === 'number' && a.toVisible > 0) {
        r.zoomX = clamp(Math.max(1, rollViewport.w - rollViewport.keysW) / a.toVisible, ROLL_ZOOM.zoomX.min, ROLL_ZOOM.zoomX.max);
      }
      r.scrollX = Math.max(0, a.toStart);
      ui.followHeld.roll = true;
      keepInRange();
      redraw('roll');
      return;
    }
    if (a.zoom && a.zoom !== 1) {
      const z = clamp(r.zoomX * a.zoom, ROLL_ZOOM.zoomX.min, ROLL_ZOOM.zoomX.max);
      r.scrollX = Math.max(0, a.anchor - (a.anchor - r.scrollX) * (r.zoomX / z));
      r.zoomX = z;
    }
    if (a.zoomY && a.zoomY !== 1) {
      // The row under the pointer stays under the pointer.
      const before = Math.max(1, Math.round(r.rowH));
      r.rowH = clamp(r.rowH * a.zoomY, ROLL_ZOOM.rowH.min, ROLL_ZOOM.rowH.max);
      const after = Math.max(1, Math.round(r.rowH));
      if (after !== before && typeof a.anchorPitch === 'number' && typeof a.rowsAbove === 'number') {
        const rows = Math.floor((a.rowsAbove * before) / after);
        if (drums) r.drumTop = a.anchorPitch - 36 - rows; else r.scrollY = a.anchorPitch + rows;
      }
    }
    // Batch 2 (item 22 H): a hand on the time (scroll or zoom sideways): following waits while the
    // play marker is away.
    if ((a.dx || 0) !== 0 || (a.zoom && a.zoom !== 1)) ui.followHeld.roll = true;
    r.scrollX = Math.max(0, r.scrollX + (a.dx || 0));
    rollRowRest += a.dy || 0;
    const whole = Math.trunc(rollRowRest);
    rollRowRest -= whole;
    if (drums) r.drumTop -= whole; else r.scrollY += whole;
    keepInRange();
    redraw('roll');
  }

  /** @returns {{zoomX: number, rowH: number, scrollX: number, scrollY: number, drumTop: number}} the view as it is now */
  function viewNow() {
    const r = ui.roll;
    const t = selected();
    keepInRange();
    return { zoomX: r.zoomX, rowH: r.rowH, scrollX: r.scrollX, scrollY: t && t.kind !== 'drums' ? rollTopRow(r, false, pads, areaH) : r.scrollY, drumTop: r.drumTop };
  }

  /**
   * FL's Ctrl + right-drag: zoom to the area dragged over (steps and pitches). The view before is
   * kept for the next Ctrl + right click (the first one, when several zooms follow each other).
   * @param {any} a  zoomArea { view: 'roll', fromStep, toStep, pitchA, pitchB }
   * @returns {void}
   */
  function zoomArea(a) {
    const r = ui.roll;
    const t = selected();
    const drums = !!t && t.kind === 'drums';
    if (!r.unzoom) r.unzoom = viewNow();
    r.fit = null;
    const from = Math.max(0, Number(a.fromStep) || 0);
    const to = Math.max(from + 0.25, Number(a.toStep) || 0);
    const w = Math.max(40, rollViewport.w - rollViewport.keysW);
    r.zoomX = clamp(w / (to - from), ROLL_ZOOM.zoomX.min, ROLL_ZOOM.zoomX.max);
    r.scrollX = from;
    const lo = Math.round(Math.min(Number(a.pitchA), Number(a.pitchB)));
    const hi = Math.round(Math.max(Number(a.pitchA), Number(a.pitchB)));
    if (Number.isFinite(lo) && Number.isFinite(hi)) {
      r.rowH = clamp(areaH / (hi - lo + 1), ROLL_ZOOM.rowH.min, ROLL_ZOOM.rowH.max);
      if (drums) r.drumTop = lo - 36; else r.scrollY = hi;
    }
    ui.followHeld.roll = true;
    ui.focus = 'roll';
    keepInRange();
    redraw('roll');
  }

  /**
   * FL's Ctrl + right click: back to the view before the last zoom to an area; with none, zoom out
   * so the whole pattern shows (and the next one comes back).
   * @returns {void}
   */
  function unzoom() {
    const r = ui.roll;
    const back = r.unzoom;
    ui.focus = 'roll';
    if (back) {
      r.unzoom = null;
      r.fit = null;
      Object.assign(r, back);
    } else {
      r.unzoom = viewNow();
      const t = selected();
      const p = t ? patternAt(store.song, t.id, ui.pattern) : null;
      const steps = Math.max(STEPS_PER_BAR, p ? p.lengthSteps : STEPS_PER_BAR);
      r.zoomX = clamp(Math.max(40, rollViewport.w - rollViewport.keysW) / steps, ROLL_ZOOM.zoomX.min, ROLL_ZOOM.zoomX.max);
      r.scrollX = 0;
      centre();
    }
    keepInRange();
    redraw('roll');
  }

  /**
   * A number of the piano roll's own was changed (scope 'roll'): the snap, the zoom faders, the
   * key and scale, the numbers of its menus. None of them is in the song.
   * @param {string} param
   * @param {number} value
   * @returns {void}
   */
  function rollNumber(param, value) {
    const r = ui.roll;
    const v = Math.round(value);
    if (param === 'track') {
      // The instrument box: another instrument of the same pattern.
      const id = store.song.trackOrder[clamp(v, 0, store.song.trackOrder.length - 1)];
      if (id && id !== ui.selectedTrack) deps.select(id);
      ui.focus = 'roll';
      redraw('roll');
      return;
    }
    if (param === 'snap') r.snap = Math.max(1, Number(SNAPS[clamp(v, 0, SNAPS.length - 1)].id) || TICKS_PER_STEP);
    else if (param === 'zoomX') r.zoomX = clamp(value, ROLL_ZOOM.zoomX.min, ROLL_ZOOM.zoomX.max);
    else if (param === 'rowH') r.rowH = clamp(value, ROLL_ZOOM.rowH.min, ROLL_ZOOM.rowH.max);
    else if (param === 'key') r.key = ((v % 12) + 12) % 12;
    else if (param === 'scale') {
      // The first place of the stepper is "no scale".
      const s = music.scales[v - 1];
      r.scale = s ? s.id : '';
      if (!s) r.scaleSnap = false;
    } else if (param === 'scaleSnap') r.scaleSnap = value >= 0.5 && !!scaleById(r.scale);
    else if (param === 'strum') r.strum = clamp(v, 0, STRUM_AMOUNTS.length - 1);
    else if (param === 'arpDir') r.arp.dir = clamp(v, 0, ARP_DIRS.length - 1);
    else if (param === 'arpOct') r.arp.octaves = clamp(v + 1, 1, 3);
    keepInRange();
    redraw('roll');
  }

  // ---------------------------------------------------------------- the actions

  /**
   * Handles the actions of this part. Returns false for the ones it does not know, and for the
   * shared shortcuts (copy, paste, the arrow keys...) while the player is not working in the roll.
   * @param {string} type
   * @param {any} a
   * @returns {boolean}
   */
  function handle(type, a) {
    switch (type) {
      case A.ACTION_ROLL_ADD: rollAdd(a); return true;
      case A.ACTION_ROLL_PAINT: paint(a); return true;
      case A.ACTION_ROLL_SELECT: rollSelect(a); return true;
      case A.ACTION_ROLL_BOX: ui.roll.box = a.box; ui.focus = 'roll'; redraw('roll'); return true;
      case A.ACTION_ZOOM_AREA: if (a.view !== 'roll') return false; zoomArea(a); return true;
      case A.ACTION_UNZOOM: if (a.view !== 'roll') return false; unzoom(); return true;
      case A.ACTION_ROLL_MOVE: rollMove(a); return true;
      case A.ACTION_ROLL_RESIZE: rollResize(a); return true;
      case A.ACTION_ROLL_RESIZE_START: rollResizeStart(a); return true;
      case A.ACTION_ROLL_REMOVE: removeNotes(a.ids, a.gesture); ui.focus = 'roll'; return true;
      case A.ACTION_ROLL_GRAB: grab(a); return true;
      case A.ACTION_ROLL_COPY: rollCopy(a); return true;
      case A.ACTION_ROLL_VALUE_STEP: valueStep(a); return true;
      case A.ACTION_ROLL_WHEEL_NUDGE: wheelNudge(a); return true;
      case A.ACTION_ROLL_SLICE: slice(a); return true;
      case A.ACTION_ROLL_MUTE: muteNotes(a); return true;
      case A.ACTION_ROLL_PROPS: openProps(a); return true;
      case A.ACTION_ROLL_PROPS_RESET: propsReset(); return true;
      case A.ACTION_ROLL_LANE_SET: laneSet(a); return true;
      // The old name of the lane's action, kept for anything that still sends it.
      case A.ACTION_VEL_SET: laneSet({ lane: 'vel', values: (a.changes || []).map((/** @type {any} */ c) => ({ id: c.id, value: c.vel })), gesture: a.gesture }); return true;
      case A.ACTION_ROLL_LANE_TOGGLE: ui.roll.laneOpen = !ui.roll.laneOpen; redraw('roll'); return true;
      case A.ACTION_ROLL_GHOSTS: ui.roll.ghosts = !ui.roll.ghosts; redraw('roll'); return true;
      case A.ACTION_ROLL_PLAY_FROM: ui.focus = 'roll'; deps.playFrom(Number(a.step) || 0); return true;
      case A.ACTION_ROLL_MENU: {
        const page = a.page === 'scale' || a.page === 'chord' ? a.page : 'tools';
        ui.rollMenu = ui.rollMenu && ui.rollMenu.page === page ? null : { page };
        ui.noteProps = null;
        ui.openChoice = '';
        redraw('roll');
        return true;
      }
      case A.ACTION_ROLL_CHORD:
        ui.roll.chord = chordById(String(a.id || '')) ? String(a.id) : '';
        ui.rollMenu = null;
        redraw('roll');
        return true;
      case A.ACTION_ROLL_TOOL: ui.rollMenu = null; tool(String(a.tool)); redraw('roll'); return true;
      case A.ACTION_ROLL_QUANTIZE: if (!active()) return false; tool('quantize'); return true;
      case A.ACTION_ROLL_LEGATO: if (!active()) return false; tool('legato'); return true;
      case A.ACTION_ROLL_CHOP: if (!active()) return false; tool('chop'); return true;
      case A.ACTION_ROLL_GLUE: if (!active()) return false; tool('glue'); return true;
      case A.ACTION_ROLL_INVERT: if (!active()) return false; tool('invert'); return true;
      case A.ACTION_VIEW_CHANGE: if (a.view !== 'roll') return false; viewChange(a); return true;
      case A.ACTION_SURFACE_HOVER:
        if (a.surface === 'pianoRoll') { ui.roll.hover = a.target || null; redraw('rollHover'); return true; }
        if (a.surface === 'rollLane') { ui.roll.laneHover = a.target ? String(a.target.id) : ''; redraw('rollHover'); return true; }
        return false;
      case A.ACTION_PARAM_CHANGE:
        // Item 92: the note properties box.
        if (a.target && a.target.scope === 'note') { propsChange(String(a.target.param), a.value, a.gesture); return true; }
        if (!a.target || a.target.scope !== 'roll') return false;
        if (a.via === 'list') ui.openChoice = '';
        rollNumber(a.target.param, a.value);
        return true;
      case A.ACTION_CHOICE_OPEN: {
        if (!a.target || a.target.scope !== 'roll') return false;
        const key = a.target.scope + '|' + a.target.param;
        ui.openChoice = ui.openChoice === key ? '' : key;
        redraw('roll');
        return true;
      }
      case A.ACTION_TAB_SELECT:
        if (a.group === 'rollTool') { if (ROLL_TOOLS.some((x) => x.id === a.id)) ui.roll.tool = a.id; ui.focus = 'roll'; redraw('roll'); return true; }
        if (a.group === 'rollLane') { if (ROLL_LANES.includes(a.id)) { ui.roll.lane = a.id; ui.roll.laneOpen = true; } redraw('roll'); return true; }
        return false;
      case A.ACTION_COPY: if (!active()) return false; copy(); return true;
      case A.ACTION_PASTE:
        // Also while the player is somewhere that has nothing to paste (the mixer, the track
        // list): copied notes still go to the piano roll that is on show.
        if (!active() && !(ui.clipboard && ui.panes.includes('pianoroll') && ui.focus !== 'playlist' && ui.focus !== 'clips')) return false;
        paste();
        return true;
      case A.ACTION_DUPLICATE: if (!active()) return false; if (copy()) paste(); return true;
      case A.ACTION_SELECT_ALL: {
        if (ui.focus === 'playlist' || ui.focus === 'clips' || !ui.panes.includes('pianoroll')) return false;
        const p = shown();
        if (p) { ui.roll.sel = new Set(Object.keys(p.notes)); ui.focus = 'roll'; redraw('roll'); }
        return true;
      }
      case A.ACTION_NUDGE_LEFT: if (!active()) return false; nudge(-grid(), 0); return true;
      case A.ACTION_NUDGE_RIGHT: if (!active()) return false; nudge(grid(), 0); return true;
      case A.ACTION_NUDGE_LEFT_FINE: if (!active()) return false; nudge(-fine(), 0); return true;
      case A.ACTION_NUDGE_RIGHT_FINE: if (!active()) return false; nudge(fine(), 0); return true;
      case A.ACTION_NUDGE_UP: if (!active()) return false; nudge(0, selected() && /** @type {Track} */ (selected()).kind === 'drums' ? -1 : 1); return true;
      case A.ACTION_NUDGE_DOWN: if (!active()) return false; nudge(0, selected() && /** @type {Track} */ (selected()).kind === 'drums' ? 1 : -1); return true;
      case A.ACTION_NUDGE_UP_OCTAVE: if (!active()) return false; nudge(0, 12); return true;
      case A.ACTION_NUDGE_DOWN_OCTAVE: if (!active()) return false; nudge(0, -12); return true;
      default: return false;
    }
  }

  /** @returns {number} a small move in time (Shift + arrow): a quarter of the grid step, one tick while the snap is off */
  function fine() {
    return ui.roll.snap > 1 ? Math.max(1, Math.round(ui.roll.snap / 4)) : 1;
  }

  /**
   * Delete: the picked notes, when the piano roll is where the player is working.
   * @returns {boolean} true when something was removed here
   */
  function deleteSelection() {
    if (active() && ui.roll.sel.size) { removeNotes([...ui.roll.sel]); return true; }
    return false;
  }

  /**
   * After every song change: forget picked notes that are gone.
   * @returns {void}
   */
  function afterEdit() {
    const p = shown();
    for (const id of [...ui.roll.sel]) if (!p || !p.notes[id]) ui.roll.sel.delete(id);
    if (ui.roll.fresh.length) ui.roll.fresh = ui.roll.fresh.filter((id) => !!p && !!p.notes[id]);
    // Item 92: the note properties box closes when its note is gone (an undo, a friend rubbed it out).
    if (ui.noteProps && !propsPattern()) ui.noteProps = null;
  }

  /**
   * Batch 2 (item 22 H): follow the play marker, as the playlist does (appPlaylist.js follow): the
   * roll turns its page when the marker leaves the view, and waits after a hand scrolled it away.
   * @param {number|null} step   steps into the picked pattern playing now (null: it is not sounding)
   * @param {boolean} started    Play was just pressed
   * @returns {boolean} the view moved
   */
  function follow(step, started) {
    if (started) ui.followHeld.roll = false;
    if (!ui.follow || step === null || !(rollViewport.w > 0)) return false;
    const r = ui.roll;
    const to = followPage(step, r.scrollX, (rollViewport.w - rollViewport.keysW) / r.zoomX, STEPS_PER_BAR);
    if (to === null) { ui.followHeld.roll = false; return false; }
    if (ui.followHeld.roll) return false;
    r.scrollX = to;
    keepInRange();
    redraw('roll');
    return true;
  }

  return { handle, deleteSelection, afterEdit, active, centre, follow };
}
