// The sequencer, inside the sound thread (build rule 4: timing comes from the sound clock).
// Each block of sound it works out which notes start and end inside the block, to the sample,
// and puts them in each track's event list. The tracks then make their sound in pieces split at
// those samples.
//   jam mode:  each track plays its launched clip, looping at the clip's own length, lined up to
//              the clip's atStep. A launch for a later step waits for it; for an earlier step it
//              joins in as if it had started then. patternId '' stops the track at atStep.
//   song mode: the placements on the timeline; with the loop on it goes round between the loop's
//              start and end. A placement plays its pattern lined up to its start minus its
//              offsetSteps (a block trimmed from the left starts part way into the pattern), and
//              only the hits from its own start up to its own end: a block can be shorter than
//              its pattern, and a note that would have started before the block does not sound.
// It reads the song live, so a note that is edited while it plays is picked up at once. Every
// note it starts is remembered until it has been ended, so no note can get stuck: a removed note,
// a removed pattern, a stop, a seek, a loop wrap or a clip change all end the notes they leave.
// Song positions are in steps (16th notes), with fractions.
//
// What one note turns into (all worked out here, per block, from the song as it is right now):
//   row length  a pattern may give a pitch (a drum pad, a key) its own loop length, pattern.rowSteps.
//               That row's notes then come round every so many steps for the whole pattern pass,
//               starting again when the pattern itself starts again; notes at or past the row's
//               length do not play. A note of such a row ends at the latest when it comes round again.
//   chance      a note with chance under 1 is rolled once per time it comes round. The roll is not
//               random: it is worked out from the note's id and the song step it lands on
//               (chanceRoll), so every PC in a room, a second listen and a WAV export all get the
//               same hits. All the repeats of a note share its one roll.
//   repeat      a note with repeat 2..4 is hit that many times, evenly spread over one step (a roll).
//               On a synth each hit ends when the next begins; the last one takes what is left of
//               the note (song.js repeatHitLength).
//   swing       per track: the song's amount times the track's share times the most the data allows
//               (limits.swingMaxSteps). It moves where things land, last of all (song.js
//               swingPosition): on 16ths stay, off 16ths are late, positions in between move in
//               proportion, note ends too.
// A note's start is in ticks and is placed to the sample wherever it is: on a step, on a 32nd or a
// triplet, or shifted a few ticks off the grid.
import { TICKS_PER_STEP, swingPosition, repeatHitLength } from '../../song/song.js';
import { DEFAULT_LIMITS, SWING_MAX_STEPS_CAP } from '../../song/defs.js';

/** @typedef {import('../../song/song.js').Song} Song */

/** How far back (in steps) a stretch looks for notes that swing and repeats have pushed into it:
 *  a repeat starts less than one step after its note, and swing delays by less than one step. */
const LOOK_BACK = 2;

/**
 * The roll for one coming-round of a note with chance: a number from 0 up to (not including) 1,
 * worked out from the note's id and the tick of the song it lands on (before swing). The note
 * plays when the roll is under its chance. Whole-number maths only (the same on every browser).
 * @param {string} noteId
 * @param {number} tick   the song position in ticks, a whole number
 * @returns {number}
 */
export function chanceRoll(noteId, tick) {
  let h = 0x811c9dc5;
  for (let i = 0; i < noteId.length; i++) {
    h ^= noteId.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  const t = tick > 0 ? tick : 0;
  const high = Math.floor(t / 4294967296);
  h ^= t - high * 4294967296;
  h = Math.imul(h, 0x01000193);
  h ^= high;
  // A final stir, so neighbouring ticks and ids give unrelated rolls.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** The notes one track should start or end in the current block, in sample order. */
export class EventList {
  /**
   * @param {number} size  most events in one block
   */
  constructor(size) {
    this.offset = new Int32Array(size);
    this.pitch = new Int32Array(size);
    this.vel = new Float32Array(size);
    this.on = new Uint8Array(size);
    this.count = 0;
    /** how far the track has got through the list while making the block */
    this.next = 0;
  }

  /**
   * Adds an event, keeping the list in sample order (an event at the same sample goes after).
   * @param {number} offset
   * @param {boolean} on
   * @param {number} pitch
   * @param {number} vel
   * @returns {void}
   */
  add(offset, on, pitch, vel) {
    if (this.count >= this.offset.length) return;
    let i = this.count++;
    while (i > 0 && this.offset[i - 1] > offset) {
      this.offset[i] = this.offset[i - 1];
      this.pitch[i] = this.pitch[i - 1];
      this.vel[i] = this.vel[i - 1];
      this.on[i] = this.on[i - 1];
      i--;
    }
    this.offset[i] = offset;
    this.pitch[i] = pitch;
    this.vel[i] = vel;
    this.on[i] = on ? 1 : 0;
  }

  /**
   * Adds an event in sample order, before any event already at the same sample. Used for a note
   * that ends where another begins: the end must come first, or it would end the new note too.
   * @param {number} offset
   * @param {boolean} on
   * @param {number} pitch
   * @param {number} vel
   * @returns {void}
   */
  addBefore(offset, on, pitch, vel) {
    if (this.count >= this.offset.length) return;
    let i = this.count++;
    while (i > 0 && this.offset[i - 1] >= offset) {
      this.offset[i] = this.offset[i - 1];
      this.pitch[i] = this.pitch[i - 1];
      this.vel[i] = this.vel[i - 1];
      this.on[i] = this.on[i - 1];
      i--;
    }
    this.offset[i] = offset;
    this.pitch[i] = pitch;
    this.vel[i] = vel;
    this.on[i] = on ? 1 : 0;
  }
}

/** What the sequencer keeps for one track. */
export class SeqTrack {
  /**
   * @param {number} events  most events in one block
   * @param {number} held    most notes sounding at once from the sequencer
   */
  constructor(events, held) {
    this.events = new EventList(events);
    /** the clip playing in jam mode ('' none) and the step it is lined up to */
    this.clip = '';
    this.clipAt = 0;
    /** end every remembered note at the start of the next block */
    this.cut = false;
    /** a clip joined late: start its notes from this step that are still sounding (NaN: none) */
    this.catchFrom = NaN;
    /** what the meter last showed for this track (so the launched map is only rebuilt on a change) */
    this.shownPid = '';
    this.shownAt = 0;
    this.shownOn = false;
    /** a launch waiting for its step */
    this.hasNext = false;
    this.next = '';
    this.nextAt = 0;
    // Notes started and not yet ended: pitch, note id, pattern id, the step its row pass started
    // on (the pattern pass, plus whole turns of the row for a row with its own length), the step
    // it must end by at the latest, which hit of a repeated note it is and out of how many, and
    // the block and sample it started in (so its end never lands on or before its own start).
    this.hPitch = new Int32Array(held);
    /** @type {string[]} */
    this.hNote = new Array(held).fill('');
    /** @type {string[]} */
    this.hPat = new Array(held).fill('');
    this.hBase = new Float64Array(held);
    this.hCut = new Float64Array(held);
    this.hSeg = new Int32Array(held);
    this.hSegs = new Int32Array(held);
    this.hBlock = new Float64Array(held);
    this.hOn = new Int32Array(held);
    this.hCount = 0;
    /** scratch for a late join: which held notes the new clip keeps */
    this.kept = new Uint8Array(held);
  }

  /**
   * @param {number} pitch
   * @param {string} noteId
   * @param {string} patternId
   * @param {number} base    the step the note's row pass started on
   * @param {number} cut     the step it must end by at the latest
   * @param {number} seg     which hit of a repeated note (0 for a plain note)
   * @param {number} segs    how many hits the note had when it started (1 for a plain note)
   * @param {number} block   the number of the block it starts in
   * @param {number} on      the sample of that block it starts on
   * @returns {void}
   */
  hold(pitch, noteId, patternId, base, cut, seg, segs, block, on) {
    if (this.hCount >= this.hPitch.length) return;
    const i = this.hCount++;
    this.hPitch[i] = pitch;
    this.hNote[i] = noteId;
    this.hPat[i] = patternId;
    this.hBase[i] = base;
    this.hCut[i] = cut;
    this.hSeg[i] = seg;
    this.hSegs[i] = segs;
    this.hBlock[i] = block;
    this.hOn[i] = on;
  }

  /**
   * Moves one remembered note to another place in the lists (closing a gap).
   * @param {number} from
   * @param {number} to
   * @returns {void}
   */
  move(from, to) {
    this.hPitch[to] = this.hPitch[from];
    this.hNote[to] = this.hNote[from];
    this.hPat[to] = this.hPat[from];
    this.hBase[to] = this.hBase[from];
    this.hCut[to] = this.hCut[from];
    this.hSeg[to] = this.hSeg[from];
    this.hSegs[to] = this.hSegs[from];
    this.hBlock[to] = this.hBlock[from];
    this.hOn[to] = this.hOn[from];
  }

  /**
   * Ends every remembered note at this sample of the block.
   * @param {number} offset
   * @returns {void}
   */
  releaseAll(offset) {
    for (let i = 0; i < this.hCount; i++) this.events.add(offset, false, this.hPitch[i], 0);
    this.hCount = 0;
  }

  /**
   * Notes must end by this step at the latest (the clip is being swapped out).
   * @param {number} step
   * @returns {void}
   */
  cutAll(step) {
    for (let i = 0; i < this.hCount; i++) if (this.hCut[i] > step) this.hCut[i] = step;
  }
}

/**
 * The track entries the sequencer works with (the sound thread's own list).
 * @typedef {Object} SeqEntry
 * @property {string} id
 * @property {SeqTrack} seq
 */

export class Sequencer {
  /**
   * @param {number} sampleRate
   * @param {number} [swingMaxSteps]  how late (in steps) full swing makes an off 16th: Defs.limits.swingMaxSteps
   */
  constructor(sampleRate, swingMaxSteps) {
    this.sr = sampleRate;
    const late = typeof swingMaxSteps === 'number' && swingMaxSteps >= 0 ? swingMaxSteps : DEFAULT_LIMITS.swingMaxSteps;
    /** how late (in steps) an off 16th is at full swing */
    this.swingMax = Math.min(late, SWING_MAX_STEPS_CAP);
    /** counts the blocks made, so a note knows whether it started in the block being made */
    this.blockNo = 0;
    this.playing = false;
    /** @type {'jam'|'song'} */
    this.mode = 'jam';
    /** the song position, in steps */
    this.pos = 0;
    /** steps per sample at the current tempo */
    this.sps = 0;
    /** position at the start of the current block (for effects that follow the beat) */
    this.blockStep = 0;
    /** end every note at the start of the next block (stop, seek, new song) */
    this.flush = false;
    /** samples in the current block */
    this.frames = 128;
    /** the beat clock while stopped (steps) */
    this.free = 0;
    // Scratch for a late join (made once, reused): the notes it would catch up.
    const most = 256;
    this.catchPitch = new Int32Array(most);
    this.catchVel = new Float32Array(most);
    /** @type {string[]} */
    this.catchNote = new Array(most).fill('');
    this.catchBase = new Float64Array(most);
    this.catchStart = new Float64Array(most);
    this.catchCut = new Float64Array(most);
    this.catchSeg = new Int32Array(most);
    this.catchSegs = new Int32Array(most);
    this.catchKept = new Uint8Array(most);
    this.catchCount = 0;
    /** the meter's launched map, kept until something in it changes */
    /** @type {Object<string, {patternId: string, atStep: number, on: boolean}>} */
    this.launchedMap = {};
    this.launchedCount = -1;
    this.launchedDirty = true;
  }

  /**
   * How late (in steps) the off 16ths of one track are right now: the song's swing amount, times
   * the track's share of it, times the most the data allows. A track saved before shares existed
   * takes all of it.
   * @param {Song} song
   * @param {string} trackId
   * @returns {number}
   */
  swingOf(song, trackId) {
    const amount = song.swing;
    if (!(amount > 0)) return 0;
    const track = song.tracks[trackId];
    const share = track && typeof track.swing === 'number' ? track.swing : 1;
    const late = amount * share * this.swingMax;
    if (!(late > 0)) return 0;
    return late < SWING_MAX_STEPS_CAP ? late : SWING_MAX_STEPS_CAP;
  }

  /**
   * Where a remembered note started, in steps before swing (worked out from the note as it is
   * now, so a note that is moved while it sounds is followed).
   * @param {SeqTrack} s
   * @param {number} i
   * @param {{start: number}} note
   * @returns {number}
   */
  heldStart(s, i, note) {
    const segs = s.hSegs[i];
    return s.hBase[i] + note.start / TICKS_PER_STEP + (segs > 1 ? s.hSeg[i] / segs : 0);
  }

  /**
   * A track was made: it picks up its launched clip from the session.
   * @param {SeqEntry} entry
   * @param {any} session
   * @returns {void}
   */
  addTrack(entry, session) {
    const l = session.launched && session.launched[entry.id];
    if (l) { entry.seq.clip = l.patternId; entry.seq.clipAt = l.atStep; }
  }

  /**
   * A session op has just been applied to the session.
   * @param {any} op
   * @param {any} session
   * @param {Map<string, SeqEntry>} entries
   * @param {Song} song
   * @returns {void}
   */
  onSession(op, session, entries, song) {
    if (op.op === 'play') {
      this.playing = true;
      this.mode = session.mode;
      this.pos = session.fromStep;
      this.flush = true;
    } else if (op.op === 'stop') {
      this.playing = false;
      this.flush = true;
      for (const e of entries.values()) { e.seq.clip = ''; e.seq.hasNext = false; e.seq.catchFrom = NaN; }
    } else if (op.op === 'seek') {
      // A running jam keeps its own time (every clip is lined up to it, for the whole room): a seek
      // then only changes where Song mode will start, which the session already holds.
      if (this.playing && this.mode === 'jam') return;
      this.pos = session.fromStep;
      if (this.playing) this.flush = true;
    } else if (op.op === 'launch') {
      const e = entries.get(op.trackId);
      const l = session.launched[op.trackId];
      if (!e || !l) return;
      this.launch(e, l.patternId, l.atStep, song);
    }
  }

  /**
   * Starts, swaps or stops one track's clip.
   *   not playing: the clip is simply remembered.
   *   a step still to come: it waits for that step (the old clip plays until then).
   *   a step already reached or a little past (the asker's view of the time is always a bit old):
   *     the track joins in as if it had started on that step. Notes of the new clip that should
   *     have started since then and are still sounding start now; the old clip's notes end now.
   *     The same clip launched again on the same beat grid changes nothing at all.
   * Note-offs are never written here: they are asked for with the track's `cut` flag and carried
   * out at the start of the next block, after the block's event list has been cleared.
   * @param {SeqEntry} e
   * @param {string} patternId   '' stops the track
   * @param {number} at
   * @param {Song} song
   * @returns {void}
   */
  launch(e, patternId, at, song) {
    const s = e.seq;
    if (!this.playing) {
      s.clip = patternId;
      s.clipAt = at;
      s.hasNext = false;
      s.catchFrom = NaN;
      return;
    }
    if (at > this.pos) {
      if (s.clip !== '') { s.hasNext = true; s.next = patternId; s.nextAt = at; }
      else { s.clip = patternId; s.clipAt = at; s.hasNext = false; }
      return;
    }
    s.hasNext = false;
    const pattern = patternId !== '' ? song.patterns[patternId] : undefined;
    if (pattern && patternId === s.clip && pattern.lengthSteps > 0) {
      const turns = (at - s.clipAt) / pattern.lengthSteps;
      if (Math.abs(turns - Math.round(turns)) < 1e-9) { s.clipAt = at; return; }
    }
    s.clip = patternId;
    s.clipAt = at;
    if (pattern) {
      // Catch up at most one pass of the pattern: a launch from long ago only needs its ringing
      // notes. The catch-up also ends the old clip's notes (keeping any the new clip has too).
      s.catchFrom = Math.max(at, this.pos - pattern.lengthSteps);
      s.cut = false;
    } else {
      s.catchFrom = NaN;
      s.cut = true;
    }
  }

  /**
   * A late join: the new clip's notes from `lo` until the start of this stretch that are still
   * sounding should be playing now. A note the track is already playing with the same pitch and
   * start step is kept as it is (so nothing doubles at the join); every other old note ends, then
   * the missing new notes start, all at the start of the stretch.
   * @param {Song} song
   * @param {SeqEntry} e
   * @param {string} patternId
   * @param {number} start
   * @param {number} lo
   * @param {number} a
   * @param {number} off
   * @param {number} swing
   * @returns {void}
   */
  catchUp(song, e, patternId, start, lo, a, off, swing) {
    const s = e.seq;
    const at = Math.min(this.frames - 1, Math.max(0, Math.floor(off)));
    // The notes (with their chance, repeats and row lengths) that started in [lo, a) and still sound at a.
    this.catchCount = 0;
    this.scan(song, e, patternId, start, lo, a, a, off, swing, Infinity, -Infinity, true);
    const found = this.catchCount;
    const old = s.hCount;
    for (let i = 0; i < old; i++) s.kept[i] = 0;
    for (let c = 0; c < found; c++) {
      for (let i = 0; i < old; i++) {
        if (s.kept[i] || s.hPitch[i] !== this.catchPitch[c]) continue;
        const hp = song.patterns[s.hPat[i]];
        const hn = hp ? hp.notes[s.hNote[i]] : undefined;
        if (!hn || Math.abs(this.heldStart(s, i, hn) - this.catchStart[c]) > 1e-6) continue;
        // The same note is already sounding: it now belongs to the new clip.
        s.kept[i] = 1;
        s.hPat[i] = patternId;
        s.hNote[i] = this.catchNote[c];
        s.hBase[i] = this.catchBase[c];
        s.hCut[i] = this.catchCut[c];
        s.hSeg[i] = this.catchSeg[c];
        s.hSegs[i] = this.catchSegs[c];
        this.catchKept[c] = 1;
        break;
      }
    }
    // Old notes that are not part of the new clip end first...
    let w = 0;
    for (let i = 0; i < old; i++) {
      if (!s.kept[i]) { s.events.add(at, false, s.hPitch[i], 0); continue; }
      if (w !== i) s.move(i, w);
      w++;
    }
    s.hCount = w;
    // ...then the new clip's missing notes start.
    for (let c = 0; c < found; c++) {
      if (this.catchKept[c]) continue;
      s.events.add(at, true, this.catchPitch[c], this.catchVel[c]);
      s.hold(this.catchPitch[c], this.catchNote[c], patternId, this.catchBase[c], this.catchCut[c],
        this.catchSeg[c], this.catchSegs[c], this.blockNo, at);
    }
  }

  /**
   * Takes over a whole session in one step (late join, a resend). Nothing restarts when nothing
   * audible changes: same play state and mode, the position within a quarter of a step, the same
   * clips on the same steps.
   * @param {any} session
   * @param {number|undefined} position   where to play from if it is playing (else session.fromStep)
   * @param {Map<string, SeqEntry>} entries
   * @param {Song} song
   * @returns {void}
   */
  replaceSession(session, position, entries, song) {
    const finite = typeof position === 'number' && Number.isFinite(position);
    if (session.playing) {
      const start = finite ? position : session.fromStep;
      if (!this.playing || this.mode !== session.mode) {
        this.playing = true;
        this.mode = session.mode;
        this.pos = start;
        this.flush = true;
      } else if (finite && Math.abs(position - this.pos) > 0.25) {
        this.pos = position;
        this.flush = true;
      }
    } else if (this.playing) {
      this.playing = false;
      this.flush = true;
    }
    for (const e of entries.values()) {
      const l = session.launched ? session.launched[e.id] : undefined;
      const pid = l ? l.patternId : '';
      const at = l ? l.atStep : 0;
      const s = e.seq;
      const nowPid = s.hasNext ? s.next : s.clip;
      const nowAt = s.hasNext ? s.nextAt : s.clipAt;
      if (pid === nowPid && (pid === '' || at === nowAt)) continue;
      this.launch(e, pid, at, song);
    }
    this.launchedDirty = true;
  }

  /**
   * Works out the notes of one block into every track's event list.
   * @param {Song} song
   * @param {any} session
   * @param {SeqEntry[]} list
   * @param {Map<string, SeqEntry>} entries
   * @param {number} frames
   * @returns {void}
   */
  run(song, session, list, entries, frames) {
    for (let t = 0; t < list.length; t++) { list[t].seq.events.count = 0; list[t].seq.events.next = 0; }
    this.frames = frames;
    this.blockNo += 1;
    this.sps = (Math.max(1, song.bpm) / 60) * 4 / this.sr;
    // Releases asked for between blocks (stop, seek, a clip swapped at once) happen here, after the
    // lists are cleared, so they always reach the instruments.
    for (let t = 0; t < list.length; t++) {
      const s = list[t].seq;
      if (this.flush || s.cut) s.releaseAll(0);
      s.cut = false;
    }
    this.flush = false;
    if (!this.playing) {
      // Not playing: a beat clock of its own keeps going, so a beat pump still pumps under live notes.
      this.blockStep = this.free;
      this.free += frames * this.sps;
      if (this.free > 1e6) this.free -= 1e6;
      return;
    }
    const loop = session.loop;
    let s0 = this.pos;
    if (this.mode === 'song' && loop && loop.on && s0 >= loop.endStep) {
      s0 = loop.startStep;
      for (let t = 0; t < list.length; t++) list[t].seq.releaseAll(0);
    }
    this.blockStep = s0;
    const end = s0 + frames * this.sps;
    if (this.mode === 'song' && loop && loop.on && end > loop.endStep && s0 < loop.endStep) {
      const wrapAt = (loop.endStep - s0) / this.sps;
      this.window(song, list, entries, s0, loop.endStep, 0);
      for (let t = 0; t < list.length; t++) list[t].seq.releaseAll(Math.min(frames - 1, Math.floor(wrapAt)));
      const rest = end - loop.endStep;
      this.window(song, list, entries, loop.startStep, loop.startStep + rest, wrapAt);
      this.pos = loop.startStep + rest;
    } else {
      this.window(song, list, entries, s0, end, 0);
      this.pos = end;
    }
  }

  /**
   * One stretch of song time [a, b) that starts at sample `off` of the block.
   * @param {Song} song
   * @param {SeqEntry[]} list
   * @param {Map<string, SeqEntry>} entries
   * @param {number} a
   * @param {number} b
   * @param {number} off
   * @returns {void}
   */
  window(song, list, entries, a, b, off) {
    if (this.mode === 'jam') {
      for (let t = 0; t < list.length; t++) {
        const e = list[t];
        const s = e.seq;
        const swing = this.swingOf(song, e.id);
        if (s.hasNext && s.nextAt < b) {
          this.clipNotes(song, e, s.clip, s.clipAt, a, Math.max(a, s.nextAt), a, off, swing, Infinity, -Infinity);
          s.cutAll(s.nextAt);
          this.endNotes(song, e, a, b, off, swing);
          s.clip = s.next;
          s.clipAt = s.nextAt;
          s.hasNext = false;
          this.clipNotes(song, e, s.clip, s.clipAt, Math.max(a, s.clipAt), b, a, off, swing, Infinity, -Infinity);
        } else if (s.catchFrom === s.catchFrom) {
          // Joined late: notes since the clip's step that are still sounding start now.
          this.catchUp(song, e, s.clip, s.clipAt, s.catchFrom, a, off, swing);
          s.catchFrom = NaN;
          this.clipNotes(song, e, s.clip, s.clipAt, a, b, a, off, swing, Infinity, -Infinity);
        } else {
          this.clipNotes(song, e, s.clip, s.clipAt, a, b, a, off, swing, Infinity, -Infinity);
        }
      }
    } else {
      for (const id in song.placements) {
        const pl = song.placements[id];
        const e = entries.get(pl.trackId);
        if (!e) continue;
        const plEnd = pl.startStep + pl.lengthSteps;
        if (plEnd <= a - LOOK_BACK || pl.startStep >= b) continue;
        // The pattern is lined up to the block's start minus its offset (a block trimmed from the
        // left); only what lies between the block's own start and end plays.
        const offset = pl.offsetSteps > 0 ? pl.offsetSteps : 0;
        this.clipNotes(song, e, pl.patternId, pl.startStep - offset, a, b, a, off, this.swingOf(song, e.id), plEnd, pl.startStep);
      }
    }
    for (let t = 0; t < list.length; t++) this.endNotes(song, list[t], a, b, off, this.swingOf(song, list[t].id));
  }

  /**
   * Starts the notes of one looping pattern that land in [lo, hi).
   * @param {Song} song
   * @param {SeqEntry} e
   * @param {string} patternId
   * @param {number} start    the step the pattern's first pass starts on
   * @param {number} lo
   * @param {number} hi
   * @param {number} a        the start of the stretch (offsets count from here)
   * @param {number} off
   * @param {number} swing
   * @param {number} until    no pass of the pattern starts a note at or after this step (a placement's end)
   * @param {number} since    no note starts before this step (a placement's own start; -Infinity for a clip)
   * @returns {void}
   */
  clipNotes(song, e, patternId, start, lo, hi, a, off, swing, until, since) {
    this.scan(song, e, patternId, start, lo, hi, a, off, swing, until, since, false);
  }

  /**
   * Goes through every hit of one looping pattern that lands in [lo, hi) once swing is applied:
   * every pass of the pattern, every turn of a row with its own length, every repeat of a note,
   * leaving out the coming-rounds a note's chance says no to. A hit that lands before `a` (a late
   * join) only counts while it is still sounding at `a`.
   *   collect false: each hit is started (an event on its sample) and remembered until it ends.
   *   collect true:  each hit is only listed in the catch-up scratch (see catchUp).
   * @param {Song} song
   * @param {SeqEntry} e
   * @param {string} patternId
   * @param {number} start    the step the pattern's first pass starts on (for a placement with an
   *                          offset this is before the placement's own start)
   * @param {number} lo
   * @param {number} hi
   * @param {number} a        the start of the stretch (offsets count from here)
   * @param {number} off
   * @param {number} swing    how late this track's off 16ths are, in steps
   * @param {number} until    no pass of the pattern starts a note at or after this step (a placement's end)
   * @param {number} since    no note whose place before swing is earlier than this step starts, nor
   *                          any of its repeats (a placement's own start; -Infinity for a clip)
   * @param {boolean} collect
   * @returns {void}
   */
  scan(song, e, patternId, start, lo, hi, a, off, swing, until, since, collect) {
    if (patternId === '' || hi <= lo) return;
    const pattern = song.patterns[patternId];
    if (!pattern) return;
    const len = pattern.lengthSteps;
    if (!(len > 0)) return;
    const from = Math.max(lo, start);
    if (from >= hi) return;
    // Swing and repeats move a hit later, so look a little earlier than the stretch.
    const early = from - LOOK_BACK;
    const k0 = Math.max(0, Math.floor((early - start) / len));
    const k1 = Math.floor((hi - start) / len);
    const s = e.seq;
    const notes = pattern.notes;
    const rows = pattern.rowSteps;
    for (let k = k0; k <= k1; k++) {
      const base = start + k * len;
      const passEnd = base + len;
      for (const nid in notes) {
        const note = notes[nid];
        const local = note.start / TICKS_PER_STEP;
        // The row's own loop length, when it has one that is shorter than the pattern.
        let row = len;
        let ownRow = false;
        if (rows) {
          const r = rows[note.pitch];
          if (r >= 1 && r < len) { row = r; ownRow = true; }
        }
        if (local >= row) continue;
        const chance = note.chance;
        const segs = note.repeat > 1 ? note.repeat : 1;
        // The first turn of the row that can still reach this stretch.
        let turn = Math.floor((early - base - local) / row);
        if (turn < 0) turn = 0;
        for (; ; turn++) {
          const rowBase = base + turn * row;
          const g0 = rowBase + local;
          // Written so that a broken number (NaN) ends the loop too.
          if (!(g0 < passEnd && g0 < until && g0 < hi)) break;
          // Cut off by the left edge of its block: it does not sound (and takes no roll).
          if (g0 < since) continue;
          if (chance < 1 && chanceRoll(nid, Math.round(g0 * TICKS_PER_STEP)) >= chance) continue;
          // A note of a row with its own length ends at the latest when it comes round again.
          let cut = until;
          if (ownRow) {
            const again = swingPosition(g0 + row < passEnd ? g0 + row : passEnd + local, swing);
            if (again < cut) cut = again;
          }
          for (let seg = 0; seg < segs; seg++) {
            const g = seg === 0 ? g0 : g0 + seg / segs;
            if (g >= until) break;
            const t = swingPosition(g, swing);
            if (t < from || t >= hi) continue;
            // A hit from before this stretch (a late join) only starts if it is still sounding.
            if (t < a) {
              let end = swingPosition(g + repeatHitLength(note.length, segs, seg) / TICKS_PER_STEP, swing);
              if (end > cut) end = cut;
              if (end <= a) continue;
            }
            if (collect) {
              const c = this.catchCount;
              if (c >= this.catchPitch.length) return;
              this.catchPitch[c] = note.pitch;
              this.catchVel[c] = note.vel;
              this.catchNote[c] = nid;
              this.catchBase[c] = rowBase;
              this.catchStart[c] = g;
              this.catchCut[c] = cut;
              this.catchSeg[c] = seg;
              this.catchSegs[c] = segs;
              this.catchKept[c] = 0;
              this.catchCount = c + 1;
            } else {
              const offset = Math.min(this.frames - 1, Math.max(0, Math.floor(off + (t - a) / this.sps)));
              s.events.add(offset, true, note.pitch, note.vel);
              s.hold(note.pitch, nid, patternId, rowBase, cut, seg, segs, this.blockNo, offset);
            }
          }
        }
      }
    }
  }

  /**
   * Ends remembered notes whose end falls before b (or that no longer exist).
   * @param {Song} song
   * @param {SeqEntry} e
   * @param {number} a
   * @param {number} b
   * @param {number} off
   * @param {number} swing
   * @returns {void}
   */
  endNotes(song, e, a, b, off, swing) {
    const s = e.seq;
    let w = 0;
    for (let i = 0; i < s.hCount; i++) {
      const pattern = song.patterns[s.hPat[i]];
      const note = pattern ? pattern.notes[s.hNote[i]] : undefined;
      // A note that is gone, or whose pitch was changed, ends now.
      let end = -Infinity;
      if (note && note.pitch === s.hPitch[i]) {
        const length = repeatHitLength(note.length, s.hSegs[i], s.hSeg[i]);
        end = swingPosition(this.heldStart(s, i, note) + length / TICKS_PER_STEP, swing);
      }
      if (end > s.hCut[i]) end = s.hCut[i];
      let keep = end >= b;
      if (!keep) {
        const at = end <= a ? Math.floor(off) : Math.floor(off + (end - a) / this.sps);
        let offset = Math.min(this.frames - 1, Math.max(0, at));
        // A note never ends on or before the sample it started on: one sample later, or (at the
        // very end of the block) at the start of the next block.
        if (s.hBlock[i] === this.blockNo && offset <= s.hOn[i]) {
          if (s.hOn[i] + 1 < this.frames) offset = s.hOn[i] + 1;
          else keep = true;
        }
        // The end goes before anything else on its sample, so a note that starts where this one
        // ends (the same key again, the next hit of a roll) is not ended along with it.
        if (!keep) s.events.addBefore(offset, false, s.hPitch[i], 0);
      }
      if (keep) {
        if (w !== i) s.move(i, w);
        w++;
      }
    }
    s.hCount = w;
  }

  /**
   * The launched clips for the meter: { patternId, atStep, on }. A clip waiting for its step has
   * on: false. A track that has stopped is left out.
   * @param {SeqEntry[]} list
   * @returns {Object<string, {patternId: string, atStep: number, on: boolean}>}
   */
  launched(list) {
    // Made again only when something in it changed (the meter is sent about 30 times a second).
    let changed = this.launchedDirty || list.length !== this.launchedCount;
    for (let t = 0; t < list.length; t++) {
      const s = list[t].seq;
      let pid = '';
      let at = 0;
      let on = false;
      if (s.hasNext && s.next !== '') { pid = s.next; at = s.nextAt; }
      else if (s.clip !== '') { pid = s.clip; at = s.clipAt; on = this.playing && this.mode === 'jam' && this.pos >= s.clipAt; }
      if (pid !== s.shownPid || at !== s.shownAt || on !== s.shownOn) {
        s.shownPid = pid; s.shownAt = at; s.shownOn = on;
        changed = true;
      }
    }
    if (!changed) return this.launchedMap;
    /** @type {Object<string, {patternId: string, atStep: number, on: boolean}>} */
    const out = {};
    for (const e of list) {
      const s = e.seq;
      if (s.shownPid !== '') out[e.id] = { patternId: s.shownPid, atStep: s.shownAt, on: s.shownOn };
    }
    this.launchedMap = out;
    this.launchedCount = list.length;
    this.launchedDirty = false;
    return out;
  }
}
