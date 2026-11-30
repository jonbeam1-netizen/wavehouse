// Song checks for item 57 A, recording what you play (with the game's real data files):
//   - the maths of recordTools.js: swing taken back out, where a note lands in Pattern mode (every
//     pass into the same pattern) and in Song mode (inside a block of the picked pattern, its
//     offset counted), snapping, lengths, a note just before a counted-in start, a song loop;
//   - appRecord.js with a stand-in sound engine: a recorded take turns into plain noteAdd edits
//     into the picked pattern for the picked instrument, notes already there stay (loop recording
//     adds), one take is one undo step, nothing is written before the sound thread has answered or
//     while Record is off, and a friend who gets the same edits ends with the same song (hash).
// No sound, no screens. Part of tools/song-check.html.

import { createSong, createTrack, createPattern, swingPosition, unswingPosition, TICKS_PER_STEP } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { createStore } from '../../song/store.js';
import { createSessionStore } from '../../song/sessionStore.js';
import { hashSong } from '../../song/hash.js';
import { patternTick, snapTick, noteLength, takeStep, heldSteps, recordedNote, EARLY_STEPS, MIN_TICKS } from '../../recordTools.js';
import { createRecorder } from '../../appRecord.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {{group: string, name: string, pass: boolean, detail: string}} CheckResult */

const GROUP = '15. Recording what you play (item 57)';

/**
 * A song with a synth 's' and a kit 'k', one pattern 'p1' of 2 bars and one 'p2' of 1 bar.
 * @param {Defs} defs
 * @returns {import('../../song/song.js').Song}
 */
function songOf(defs) {
  const song = createSong(defs);
  for (const id of [...song.patternOrder]) applyEdit(song, { op: 'patternRemove', patternId: id }, defs);
  for (const id of [...song.trackOrder]) applyEdit(song, { op: 'trackRemove', trackId: id }, defs);
  applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'synth', 's', 'Synth', 0), index: 0 }, defs);
  applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'Kit', 1), index: 1 }, defs);
  applyEdit(song, { op: 'patternAdd', pattern: createPattern('p1', '', 32, -1) }, defs);
  applyEdit(song, { op: 'patternAdd', pattern: createPattern('p2', '', 16, -1) }, defs);
  return song;
}

/**
 * @param {Defs} defs
 * @returns {CheckResult[]}
 */
export function runRecordChecks(defs) {
  /** @type {CheckResult[]} */
  const list = [];
  /**
   * @param {string} name
   * @param {() => boolean|string} fn
   * @returns {void}
   */
  const check = (name, fn) => {
    let pass = false;
    let detail = '';
    try {
      const got = fn();
      pass = got === true;
      if (!pass) detail = typeof got === 'string' ? got : 'returned ' + String(got);
    } catch (err) {
      detail = 'threw: ' + (err instanceof Error ? err.message : String(err));
    }
    list.push({ group: GROUP, name, pass, detail });
  };
  const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 1e-6;
  const pat = { mode: 'pattern', patternAt: 16, startStep: 16, loop: null };

  check('swing taken back out: unswingPosition undoes swingPosition (every swing amount, every place in a pair)', () => {
    for (const d of [0, 0.1, 0.2, 0.3333]) {
      for (let p = 0; p < 8; p += 0.0625) {
        const back = unswingPosition(swingPosition(p, d), d);
        if (!near(back, p)) return 'd ' + d + ', p ' + p + ' came back as ' + back;
      }
    }
    return true;
  });

  check('Pattern mode: a note lands where it was played in the pattern, and every pass lands in the same pattern', () => {
    const song = songOf(defs);
    const a = patternTick(song, defs, 's', 'p1', 16 + 5.5, pat);
    const b = patternTick(song, defs, 's', 'p1', 16 + 32 * 3 + 5.5, pat);
    const c = patternTick(song, defs, 's', 'p2', 16 + 20, pat);
    return a === 5.5 * TICKS_PER_STEP && b === a && c === 4 * TICKS_PER_STEP || [a, b, c].join(' / ');
  });

  check('Song mode: inside a block of the picked pattern its place counts from the block (its offset too); with no block, round the pattern\'s loop', () => {
    const song = songOf(defs);
    applyEdit(song, { op: 'placeAdd', placement: { id: 'b1', patternId: 'p2', lane: 0, startStep: 32, lengthSteps: 16, offsetSteps: 4 } }, defs);
    const at = { mode: 'song', patternAt: 0, startStep: 0, loop: null };
    const inBlock = patternTick(song, defs, 's', 'p2', 40, at);
    const noBlock = patternTick(song, defs, 's', 'p2', 70, at);
    return inBlock === 12 * TICKS_PER_STEP && noBlock === 6 * TICKS_PER_STEP || inBlock + ' / ' + noBlock;
  });

  check('swing: a note played on a swung off 16th is written on the off 16th', () => {
    const song = songOf(defs);
    applyEdit(song, { op: 'songSet', key: 'swing', value: 0.8 }, defs);
    const d = 0.8 * defs.limits.swingMaxSteps;
    const heard = 16 + swingPosition(3, d);
    const tick = patternTick(song, defs, 's', 'p1', heard, pat);
    return near(tick, 3 * TICKS_PER_STEP) || String(tick);
  });

  check('snap: to the nearest line of the grid; a note snapped onto the pattern\'s end goes to its start; grid 1 keeps true timing', () => {
    const a = snapTick(70, 24, 768);
    const b = snapTick(760, 24, 768);
    const c = snapTick(70.4, 1, 768);
    const d = snapTick(200, 96, 768);
    return a === 72 && b === 0 && c === 70 && d === 192 || [a, b, c, d].join(' / ');
  });

  check('length: as long as it was held, at least ' + MIN_TICKS + ' ticks, at most the pattern; a drum hit is one step', () => {
    const a = noteLength(2.5, 'synth', 768);
    const b = noteLength(0.01, 'synth', 768);
    const c = noteLength(99, 'synth', 768);
    const d = noteLength(3, 'drums', 768);
    const e = noteLength(NaN, 'sampler', 768);
    return a === 60 && b === MIN_TICKS && c === 768 && d === TICKS_PER_STEP && e === MIN_TICKS || [a, b, c, d, e].join(' / ');
  });

  check('a note up to ' + EARLY_STEPS + ' steps before a counted-in start lands on the start; earlier it is not written; inside a song loop it is never early', () => {
    const a = takeStep(15, pat);
    const b = takeStep(13.5, pat);
    const loopAt = { mode: 'song', patternAt: 0, startStep: 40, loop: { on: true, startStep: 32, endStep: 64 } };
    const c = takeStep(33, loopAt);
    return a === 16 && Number.isNaN(b) && c === 33 || [a, b, c].join(' / ');
  });

  check('held over a song loop going round: the loop\'s length is added', () => {
    const song = songOf(defs);
    const h = heldSteps(song, defs, 's', 62, 34, { on: true, startStep: 32, endStep: 64 });
    return near(h, 4) || String(h);
  });

  check('recordedNote puts it all together (an early note is shorter by what came before the start)', () => {
    const song = songOf(defs);
    const n = recordedNote(song, defs, { trackId: 's', patternId: 'p1', pitch: 64, vel: 0.7, onStep: 15, held: 3 }, pat, 1);
    const k = recordedNote(song, defs, { trackId: 'k', patternId: 'p1', pitch: 38, vel: 1, onStep: 16 + 4.1, held: 0.2 }, pat, 24);
    const none = recordedNote(song, defs, { trackId: 's', patternId: 'gone', pitch: 64, vel: 0.7, onStep: 20, held: 1 }, pat, 1);
    return !!n && n.start === 0 && n.length === 48 && n.pitch === 64 && n.vel === 0.7 && !!k && k.start === 96 && k.length === 24 && none === null || JSON.stringify([n, k, none]);
  });

  // ---- appRecord.js with a stand-in engine: the edits a take makes.
  /**
   * A recorder over a real store and session store, with a stand-in sound engine.
   * @returns {any}
   */
  function rig() {
    const song = songOf(defs);
    applyEdit(song, { op: 'noteAdd', patternId: 'p1', trackId: 's', note: { id: 'old', start: 0, length: 24, pitch: 60, vel: 0.8 } }, defs);
    const friendStart = JSON.parse(JSON.stringify(song));
    const store = createStore({ song, defs, playerTag: 'r' });
    /** @type {any[]} */
    const sent = [];
    store.subscribe((edit, meta) => { if (edit && meta.local && !meta.undo) sent.push(edit); });
    const sessionStore = createSessionStore();
    const engine = { setClick: () => {}, countIn: (/** @type {number} */ b) => { engine.asked = b; }, onNoteAt: (/** @type {any} */ x) => {}, asked: 0 };
    const ui = /** @type {any} */ ({ recArmed: false, patternId: 'p1', roll: { snap: 24 } });
    const settings = { metronome: false, countIn: 1, recSnap: false };
    const rec = createRecorder({ defs, store, sessionStore, engine, ui, settings, saveSettings: () => {}, redraw: () => {}, say: () => {} });
    sessionStore.request({ op: 'pick', patternId: 'p1', atStep: 16 });
    return { store, sessionStore, engine, ui, settings, rec, sent, friendStart };
  }
  const notesOf = (/** @type {any} */ store) => Object.values(store.song.patterns.p1.parts.s ? store.song.patterns.p1.parts.s.notes : {});

  check('Record off, or the music stopped: notes played are not recorded (no tag, no edit)', () => {
    const r = rig();
    const t1 = r.rec.noteOn({ id: 's', kind: 'synth' }, 64, 0.8);
    r.ui.recArmed = true;
    const t2 = r.rec.noteOn({ id: 's', kind: 'synth' }, 64, 0.8);
    return t1 === undefined && t2 === undefined && notesOf(r.store).length === 1 || 'tags ' + t1 + ' / ' + t2;
  });

  /** One rig shared by the take checks: Record on, playing in Pattern mode from step 16. */
  const r0 = rig();
  r0.ui.recArmed = true;
  r0.rec.beforePlay();
  r0.sessionStore.request({ op: 'play', mode: 'pattern', fromStep: 16 });
  check('a take: each note is one noteAdd into the picked pattern for the instrument, written only once the sound thread answered and the key came up; the note already there stays', () => {
    const r = r0;
    const a = r.rec.noteOn({ id: 's', kind: 'synth' }, 67, 0.5);
    r.engine.onNoteAt({ tag: a, on: true, step: 16 + 8.25, playing: true });
    const before = notesOf(r.store).length;
    r.rec.noteOff(a);
    const afterKeyUp = notesOf(r.store).length;
    r.engine.onNoteAt({ tag: a, on: false, step: 16 + 10.25, playing: true });
    const n = /** @type {any} */ (notesOf(r.store).find((x) => /** @type {any} */ (x).pitch === 67));
    return r.engine.asked === 4 && before === 1 && afterKeyUp === 1 && notesOf(r.store).length === 2 && !!n && n.start === 8.25 * 24 && n.length === 48 && n.vel === 0.5 && !!r.store.song.patterns.p1.parts.s.notes.old
      || JSON.stringify({ asked: r.engine.asked, before, afterKeyUp, n });
  });

  check('loop recording: a second pass adds its notes (with snap on, on the grid); nothing is taken away', () => {
    const r = r0;
    r.settings.recSnap = true;
    const b = r.rec.noteOn({ id: 's', kind: 'synth' }, 69, 0.9);
    r.engine.onNoteAt({ tag: b, on: true, step: 16 + 32 + 3.1, playing: true });
    r.engine.onNoteAt({ tag: b, on: false, step: 16 + 32 + 4.1, playing: true });
    r.rec.noteOff(b);
    const n = /** @type {any} */ (notesOf(r.store).find((x) => /** @type {any} */ (x).pitch === 69));
    return notesOf(r.store).length === 3 && !!n && n.start === 72 && n.length === 24 || JSON.stringify(notesOf(r.store));
  });

  check('a friend who gets the same edits ends with the same song (hash for hash)', () => {
    const r = r0;
    const friend = createStore({ song: JSON.parse(JSON.stringify(r.friendStart)), defs, playerTag: 'f' });
    for (const e of r.sent) friend.applyRemote(JSON.parse(JSON.stringify(e)));
    const mine = hashSong(r.store.song);
    const theirs = hashSong(friend.song);
    return r.sent.length === 2 && r.sent.every((/** @type {any} */ e) => e.op === 'noteAdd') && mine === theirs || JSON.stringify({ sent: r.sent.length, mine, theirs });
  });

  check('one take is one undo step (both notes go, the old note stays); redo puts both back', () => {
    const r = r0;
    r.store.undo();
    const undone = notesOf(r.store).length;
    r.store.redo();
    return undone === 1 && notesOf(r.store).length === 3 || 'after undo ' + undone + ', after redo ' + notesOf(r.store).length;
  });

  check('a key let go after the music stopped: the note is written as long as it was held until the stop; a note whose start came while stopped is not written', () => {
    const r = rig();
    r.ui.recArmed = true;
    r.sessionStore.request({ op: 'play', mode: 'pattern', fromStep: 16 });
    const c = r.rec.noteOn({ id: 's', kind: 'synth' }, 72, 0.6);
    r.engine.onNoteAt({ tag: c, on: true, step: 16 + 2, playing: true });
    r.sessionStore.request({ op: 'stop' });
    r.engine.onNoteAt({ tag: c, on: false, step: 0, playing: false });
    r.rec.noteOff(c);
    const d = r.rec.noteOn({ id: 's', kind: 'synth' }, 74, 0.6);
    const written = /** @type {any} */ (notesOf(r.store).find((x) => /** @type {any} */ (x).pitch === 72));
    return !!written && written.start === 48 && written.length >= MIN_TICKS && d === undefined || JSON.stringify({ written, d });
  });

  return list;
}
