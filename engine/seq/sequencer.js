// The sequencer, inside the sound thread (build rule 4: timing comes from the sound clock).
// Each block of sound it works out which notes start and end inside the block, to the sample,
// and puts them in each track's event list. The tracks then make their sound in pieces split at
// those samples.
// A pattern is one thing for the whole song and holds a part per instrument (pattern.parts, by
// track id). Playing a pattern means: every track that has a part in it plays that part.
//   pattern mode: one pattern alone (the session's patternId), looping at the pattern's own
//              length, lined up to the session's patternAt. A pick for a later step waits for it
//              (the old pattern plays until then); for an earlier step every track joins in as if
//              it had started then. patternId '' = silence from that step. An empty pattern, or
//              one that is not in the song any more, plays nothing (the time still runs).
//   song mode: the placements (blocks) on the playlist, whatever lane they sit on; with the loop
//              on it goes round between the loop's start and end. A block plays every instrument
//              that has a part in its pattern, lined up to the block's start minus its
//              offsetSteps (a block trimmed from the left starts part way into the pattern), and
//              only the hits from its own start up to its own end: a block can be shorter than
//              its pattern (it plays only that part), longer (the pattern repeats inside it), and
//              a note that would have started before the block does not sound. A block of an
//              empty pattern plays nothing.
//              Overlaps (item 73, "top plays first"): blocks of different patterns always all
//              play. Blocks of the SAME pattern never double: where they overlap in time only the
//              one on the highest lane plays (song.js placementOutranks / placementSpans); the
//              lower one is quiet for that stretch only, and a note of it that started before
//              the stretch is cut where the stretch begins. WAV export runs this same code.
//              Lane mute (song format 14, song.js laneMuted): a block on a muted lane does not
//              play and does not count in the rule above, so the block of the same pattern under
//              it plays that stretch. A note already sounding when its lane is muted ends at its
//              own end. Block mute (song format 15, song.js placementSilent): a muted block is
//              the same as a block on a muted lane: it does not play and does not count.
// It reads the song live, so a note that is edited while it plays is picked up at once. Every
// note it starts is remembered until it has been ended, so no note can get stuck: a removed note,
// a removed pattern, a removed instrument, a stop, a seek, a loop wrap or a pattern switch all end
// the notes they leave.
// Song positions are in steps (16th notes), with fractions.
//
// What one note turns into (all worked out here, per block, from the song as it is right now, per
// instrument inside the shared pattern):
//   row length  a part may give a pitch (a drum pad, a key) its own loop length, part.rowSteps.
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
//   pan, release, slide   (song format 9) travel with the note's start to the instrument, which
//               plays them (a note's own pan on top of its instrument's, its release time scaled,
//               a slide from the note before). A note's end carries the defaults (0, 1, 0).
//   semis, mute (song format 16) a muted note never plays. A synth or sampler note plays at
//               pitch + semis (that is the pitch it is held and ended by); a drum hit keeps its pad
//               and carries semis to the kit, which tunes that hit by it.
//   swing       per track: the song's amount times the track's share times the most the data allows
//               (limits.swingMaxSteps). It moves where things land, last of all (song.js
//               swingPosition): on 16ths stay, off 16ths are late, positions in between move in
//               proportion, note ends too.
// A note's start is in ticks and is placed to the sample wherever it is: on a step, on a 32nd or a
// triplet, or shifted a few ticks off the grid.
import { TICKS_PER_STEP, STEPS_PER_BAR, swingPosition, repeatHitLength, placementSpans, placementSilent, placeStart, placeEnd, placeOffset } from '../../song/song.js';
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
    /** song format 9: the note's own pan (-1..1), release scale and slide (ms); 0, 1, 0 for an end */
    this.pan = new Float64Array(size);
    this.rel = new Float64Array(size);
    this.slide = new Float64Array(size);
    /** song format 16: a drum hit's own tuning in semitones (0 for everything else) */
    this.semis = new Float64Array(size);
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
   * @param {number} [pan]     the note's own pan (left out = 0)
   * @param {number} [rel]     its release scale (left out = 1)
   * @param {number} [slide]   its slide in ms (left out = 0)
   * @param {number} [semis]   a drum hit's own tuning (left out = 0)
   * @returns {void}
   */
  add(offset, on, pitch, vel, pan, rel, slide, semis) {
    if (this.count >= this.offset.length) return;
    let i = this.count++;
    while (i > 0 && this.offset[i - 1] > offset) {
      this.shift(i);
      i--;
    }
    this.put(i, offset, on, pitch, vel, pan, rel, slide, semis);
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
      this.shift(i);
      i--;
    }
    this.put(i, offset, on, pitch, vel, 0, 1, 0, 0);
  }

  /**
   * Moves event i - 1 up to i.
   * @param {number} i
   * @returns {void}
   */
  shift(i) {
    this.offset[i] = this.offset[i - 1];
    this.pitch[i] = this.pitch[i - 1];
    this.vel[i] = this.vel[i - 1];
    this.on[i] = this.on[i - 1];
    this.pan[i] = this.pan[i - 1];
    this.rel[i] = this.rel[i - 1];
    this.slide[i] = this.slide[i - 1];
    this.semis[i] = this.semis[i - 1];
  }

  /**
   * Writes event i.
   * @param {number} i
   * @param {number} offset
   * @param {boolean} on
   * @param {number} pitch
   * @param {number} vel
   * @param {number|undefined} pan
   * @param {number|undefined} rel
   * @param {number|undefined} slide
   * @param {number|undefined} [semis]
   * @returns {void}
   */
  put(i, offset, on, pitch, vel, pan, rel, slide, semis) {
    this.offset[i] = offset;
    this.pitch[i] = pitch;
    this.vel[i] = vel;
    this.on[i] = on ? 1 : 0;
    this.pan[i] = pan === undefined ? 0 : pan;
    this.rel[i] = rel === undefined ? 1 : rel;
    this.slide[i] = slide === undefined ? 0 : slide;
    this.semis[i] = semis === undefined ? 0 : semis;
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
    /** end every remembered note at the start of the next block */
    this.cut = false;
    /** the pattern was joined late: start its notes from this step that are still sounding (NaN: none) */
    this.catchFrom = NaN;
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
    /** scratch for a late join: which held notes the new pattern keeps */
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
   * Notes must end by this step at the latest (the pattern is being swapped out).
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
    /** @type {'pattern'|'song'} */
    this.mode = 'pattern';
    /** the pattern playing in pattern mode ('' none) and the step its first pass is lined up to */
    this.pat = '';
    this.patAt = 0;
    /** a pick waiting for its step */
    this.hasNext = false;
    this.nextPat = '';
    this.nextAt = 0;
    /** the song position, in steps */
    this.pos = 0;
    /** steps per sample at the current tempo */
    this.sps = 0;
    /** position at the start of the current block (for effects that follow the beat) */
    this.blockStep = 0;
    /** the sample of the current block where a song loop went round to its start (-1: it did not);
        the metronome follows the music over the wrap (item 57) */
    this.wrapAt = -1;
    /** item 109: the stretch Song mode went round in during the current block ([loopA, loopB) steps;
        loopB 0: none): the loop region while the loop is on, else the whole song (FL's way) */
    this.loopA = 0;
    this.loopB = 0;
    /** item 109: Song mode goes back to bar 1 after the last bar with blocks when the loop is off.
        Only the live sound thread turns this on (engine/worklet/processor.js); offline renders (an
        export plays to its end and stops) and the checks that drive a Sequencer leave it off */
    this.songWraps = false;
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
    this.catchPan = new Float64Array(most);
    this.catchRel = new Float64Array(most);
    this.catchSlide = new Float64Array(most);
    this.catchSemis = new Float64Array(most);
    /** @type {string[]} */
    this.catchNote = new Array(most).fill('');
    this.catchBase = new Float64Array(most);
    this.catchStart = new Float64Array(most);
    this.catchCut = new Float64Array(most);
    this.catchSeg = new Int32Array(most);
    this.catchSegs = new Int32Array(most);
    this.catchKept = new Uint8Array(most);
    this.catchCount = 0;
    /** what the meter last carried about the picked pattern, kept until something in it changes */
    /** @type {{patternId: string, atStep: number, on: boolean}|null} */
    this.shown = null;
    // Scratch for song mode (item 73), made once and reused: the blocks that reach the stretch,
    // the blocks of their patterns, and the stretches of one block that sound.
    /** @type {any[]} */
    this.act = [];
    /** @type {any[]} */
    this.rivals = [];
    /** @type {number[]} */
    this.spans = [];
    /** @type {number[]} */
    this.cover = [];
  }

  /**
   * The note a remembered note stands for, as it is in the song right now (undefined when the
   * note, its instrument's part or its pattern is gone).
   * @param {Song} song
   * @param {string} trackId
   * @param {string} patternId
   * @param {string} noteId
   * @returns {import('../../song/song.js').Note|undefined}
   */
  noteOf(song, trackId, patternId, noteId) {
    const pattern = song.patterns[patternId];
    const part = pattern ? pattern.parts[trackId] : undefined;
    return part ? part.notes[noteId] : undefined;
  }

  /**
   * Song format 16: the pitch a note is played, held and ended at. A synth or sampler note plays
   * semis up or down (within 0..127); a drum hit keeps its pad (the kit tunes it, see scan).
   * @param {boolean} drums
   * @param {import('../../song/song.js').Note} note
   * @returns {number}
   */
  playedPitch(drums, note) {
    const semis = note.semis || 0;
    if (drums || semis === 0) return note.pitch;
    const p = note.pitch + semis;
    return p < 0 ? 0 : p > 127 ? 127 : p;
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
   * A track was made. Nothing to pick up: the pattern that plays is the same for every track, so
   * a new track simply joins in with the next note it has.
   * @param {SeqEntry} entry
   * @param {any} session
   * @returns {void}
   */
  addTrack(entry, session) {
    void entry;
    void session;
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
      this.pat = '';
      this.patAt = 0;
      this.hasNext = false;
      for (const e of entries.values()) e.seq.catchFrom = NaN;
    } else if (op.op === 'seek') {
      // A running pattern keeps its own time (it is lined up to it, for the whole room): a seek
      // then only changes where Song mode will start, which the session already holds.
      if (this.playing && this.mode === 'pattern') return;
      this.pos = session.fromStep;
      if (this.playing) this.flush = true;
    } else if (op.op === 'pick') {
      this.pick(session.patternId, session.patternAt, entries, song);
    }
  }

  /**
   * Starts, swaps or stops the pattern that pattern mode plays, for every track at once.
   *   not playing (or the song plays): the pattern is simply remembered.
   *   a step still to come: it waits for that step (the old pattern plays until then).
   *   a step already reached or a little past (the asker's view of the time is always a bit old):
   *     every track joins in as if the pattern had started on that step. Notes of the new pattern
   *     that should have started since then and are still sounding start now; the old pattern's
   *     notes end now. The same pattern picked again on the same beat grid changes nothing at all.
   * Note-offs are never written here: they are asked for with each track's `cut` flag and carried
   * out at the start of the next block, after the block's event list has been cleared.
   * @param {string} patternId   '' = no pattern
   * @param {number} at
   * @param {Map<string, SeqEntry>} entries
   * @param {Song} song
   * @returns {void}
   */
  pick(patternId, at, entries, song) {
    if (!this.playing || this.mode !== 'pattern') {
      this.pat = patternId;
      this.patAt = at;
      this.hasNext = false;
      for (const e of entries.values()) e.seq.catchFrom = NaN;
      return;
    }
    if (at > this.pos) {
      if (this.pat !== '') { this.hasNext = true; this.nextPat = patternId; this.nextAt = at; }
      else { this.pat = patternId; this.patAt = at; this.hasNext = false; }
      return;
    }
    this.hasNext = false;
    const pattern = patternId !== '' ? song.patterns[patternId] : undefined;
    if (pattern && patternId === this.pat && pattern.lengthSteps > 0) {
      const turns = (at - this.patAt) / pattern.lengthSteps;
      if (Math.abs(turns - Math.round(turns)) < 1e-9) { this.patAt = at; return; }
    }
    this.pat = patternId;
    this.patAt = at;
    for (const e of entries.values()) {
      const s = e.seq;
      if (pattern) {
        // Catch up at most one pass of the pattern: a pick from long ago only needs its ringing
        // notes. The catch-up also ends the old pattern's notes (keeping any the new one has too).
        s.catchFrom = Math.max(at, this.pos - pattern.lengthSteps);
        s.cut = false;
      } else {
        s.catchFrom = NaN;
        s.cut = true;
      }
    }
  }

  /**
   * A late join: the new pattern's notes (this track's part) from `lo` until the start of this stretch that are still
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
        const hn = this.noteOf(song, e.id, s.hPat[i], s.hNote[i]);
        if (!hn || Math.abs(this.heldStart(s, i, hn) - this.catchStart[c]) > 1e-6) continue;
        // The same note is already sounding: it now belongs to the new pattern.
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
    // Old notes that are not part of the new pattern end first...
    let w = 0;
    for (let i = 0; i < old; i++) {
      if (!s.kept[i]) { s.events.add(at, false, s.hPitch[i], 0); continue; }
      if (w !== i) s.move(i, w);
      w++;
    }
    s.hCount = w;
    // ...then the new pattern's missing notes start.
    for (let c = 0; c < found; c++) {
      if (this.catchKept[c]) continue;
      s.events.add(at, true, this.catchPitch[c], this.catchVel[c], this.catchPan[c], this.catchRel[c], this.catchSlide[c], this.catchSemis[c]);
      s.hold(this.catchPitch[c], this.catchNote[c], patternId, this.catchBase[c], this.catchCut[c],
        this.catchSeg[c], this.catchSegs[c], this.blockNo, at);
    }
  }

  /**
   * Takes over a whole session in one step (late join, a resend). Nothing restarts when nothing
   * audible changes: same play state and mode, the position within a quarter of a step, the same
   * pattern on the same step.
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
    const pid = typeof session.patternId === 'string' ? session.patternId : '';
    const at = pid !== '' && typeof session.patternAt === 'number' ? session.patternAt : 0;
    const nowPid = this.hasNext ? this.nextPat : this.pat;
    const nowAt = this.hasNext ? this.nextAt : this.patAt;
    if (pid === nowPid && (pid === '' || at === nowAt)) return;
    this.pick(pid, at, entries, song);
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
    // Releases asked for between blocks (stop, seek, a pattern swapped at once) happen here, after the
    // lists are cleared, so they always reach the instruments.
    for (let t = 0; t < list.length; t++) {
      const s = list[t].seq;
      if (this.flush || s.cut) s.releaseAll(0);
      s.cut = false;
    }
    this.flush = false;
    this.wrapAt = -1;
    if (!this.playing) {
      // Not playing: a beat clock of its own keeps going, so a beat pump still pumps under live notes.
      this.blockStep = this.free;
      this.free += frames * this.sps;
      if (this.free > 1e6) this.free -= 1e6;
      return;
    }
    // Item 109: Song mode goes round the loop region while the loop is on, else round the whole song
    // (from bar 1 to the end of the last bar with blocks), as FL does.
    this.songSpan(song, session);
    const la = this.loopA;
    const lb = this.loopB;
    let s0 = this.pos;
    if (lb > la && s0 >= lb) {
      s0 = la;
      for (let t = 0; t < list.length; t++) list[t].seq.releaseAll(0);
    }
    this.blockStep = s0;
    const end = s0 + frames * this.sps;
    if (lb > la && end > lb && s0 < lb) {
      const wrapAt = (lb - s0) / this.sps;
      this.wrapAt = wrapAt;
      this.window(song, list, entries, s0, lb, 0);
      for (let t = 0; t < list.length; t++) list[t].seq.releaseAll(Math.min(frames - 1, Math.floor(wrapAt)));
      const rest = end - lb;
      this.window(song, list, entries, la, la + rest, wrapAt);
      this.pos = la + rest;
    } else {
      this.window(song, list, entries, s0, end, 0);
      this.pos = end;
    }
  }

  /**
   * Item 109: the stretch Song mode goes round in (loopA, loopB): the loop region while the loop is
   * on; else, when songWraps, bar 1 to the end of the last bar with blocks (none in an empty song);
   * nothing in pattern mode.
   * @param {Song} song
   * @param {any} session
   * @returns {void}
   */
  songSpan(song, session) {
    this.loopA = 0;
    this.loopB = 0;
    if (this.mode !== 'song') return;
    const loop = session.loop;
    if (loop && loop.on) { this.loopA = loop.startStep; this.loopB = loop.endStep; return; }
    if (!this.songWraps) return;
    let last = 0;
    const all = song.placements;
    for (const id in all) { const end = placeEnd(all[id]); if (end > last) last = end; }
    if (last > 0) this.loopB = Math.ceil(last / STEPS_PER_BAR) * STEPS_PER_BAR;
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
    if (this.mode === 'pattern') {
      // The switch to a waiting pattern happens for every track on the same step.
      const swap = this.hasNext && this.nextAt < b;
      const old = this.pat;
      const oldAt = this.patAt;
      if (swap) {
        this.pat = this.nextPat;
        this.patAt = this.nextAt;
        this.hasNext = false;
      }
      for (let t = 0; t < list.length; t++) {
        const e = list[t];
        const s = e.seq;
        const swing = this.swingOf(song, e.id);
        if (swap) {
          this.clipNotes(song, e, old, oldAt, a, Math.max(a, this.patAt), a, off, swing, Infinity, -Infinity);
          s.cutAll(this.patAt);
          this.endNotes(song, e, a, b, off, swing);
          this.clipNotes(song, e, this.pat, this.patAt, Math.max(a, this.patAt), b, a, off, swing, Infinity, -Infinity);
        } else if (s.catchFrom === s.catchFrom) {
          // Joined late: notes since the pattern's step that are still sounding start now.
          this.catchUp(song, e, this.pat, this.patAt, s.catchFrom, a, off, swing);
          s.catchFrom = NaN;
          this.clipNotes(song, e, this.pat, this.patAt, a, b, a, off, swing, Infinity, -Infinity);
        } else {
          this.clipNotes(song, e, this.pat, this.patAt, a, b, a, off, swing, Infinity, -Infinity);
        }
      }
    } else {
      // The blocks that reach this stretch. A block on a muted lane (song format 14) or a muted
      // block (format 15) does not play.
      const act = this.act;
      let na = 0;
      for (const id in song.placements) {
        const pl = song.placements[id];
        // Song format 20: a block may start and end on a part of a step (placeStart / placeEnd).
        if (placeEnd(pl) <= a - LOOK_BACK || placeStart(pl) >= b) continue;
        if (!song.patterns[pl.patternId]) continue;
        if (placementSilent(song, pl)) continue;
        act[na++] = pl;
      }
      if (na > 0) {
        // Every block of their patterns, wherever it is (one higher up that starts later still cuts
        // a long note short where it begins). A block on a muted lane counts as not there: the
        // block of the same pattern under it plays that stretch.
        const rivals = this.rivals;
        let nr = 0;
        for (const id in song.placements) {
          const q = song.placements[id];
          if (placementSilent(song, q)) continue;
          for (let i = 0; i < na; i++) if (act[i].patternId === q.patternId) { rivals[nr++] = q; break; }
        }
        const spans = this.spans;
        for (let i = 0; i < na; i++) {
          const pl = act[i];
          // Alone with its pattern (the usual case) this is the block's own start and end.
          const n = placementSpans(pl, rivals, nr, spans, this.cover);
          // The pattern is lined up to the block's start minus its offset (a block trimmed from the
          // left); only what lies inside the stretches of the block that sound plays. Every
          // instrument that has a part in the pattern plays it; the lane does not matter for that.
          const offset = placeOffset(pl);
          const pattern = song.patterns[pl.patternId];
          for (let k = 0; k < n; k++) {
            const from = spans[2 * k];
            const until = spans[2 * k + 1];
            if (until <= a - LOOK_BACK || from >= b) continue;
            for (const trackId in pattern.parts) {
              const e = entries.get(trackId);
              if (!e) continue;
              this.clipNotes(song, e, pl.patternId, placeStart(pl) - offset, a, b, a, off, this.swingOf(song, trackId), until, from);
            }
          }
        }
        for (let i = 0; i < na; i++) act[i] = null;
        for (let i = 0; i < nr; i++) rivals[i] = null;
      }
    }
    for (let t = 0; t < list.length; t++) this.endNotes(song, list[t], a, b, off, this.swingOf(song, list[t].id));
  }

  /**
   * Starts the notes of one track's part of one looping pattern that land in [lo, hi).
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
   * @param {number} since    no note starts before this step (a placement's own start; -Infinity in pattern mode)
   * @returns {void}
   */
  clipNotes(song, e, patternId, start, lo, hi, a, off, swing, until, since) {
    this.scan(song, e, patternId, start, lo, hi, a, off, swing, until, since, false);
  }

  /**
   * Goes through every hit of one track's part of one looping pattern that lands in [lo, hi) once
   * swing is applied (a track with no part in the pattern has no hits):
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
   *                          any of its repeats (a placement's own start; -Infinity in pattern mode)
   * @param {boolean} collect
   * @returns {void}
   */
  scan(song, e, patternId, start, lo, hi, a, off, swing, until, since, collect) {
    if (patternId === '' || hi <= lo) return;
    const pattern = song.patterns[patternId];
    if (!pattern) return;
    // This instrument's part of the pattern: no part, nothing to play.
    const part = pattern.parts[e.id];
    if (!part) return;
    const len = pattern.lengthSteps;
    if (!(len > 0)) return;
    const from = Math.max(lo, start);
    if (from >= hi) return;
    // Swing and repeats move a hit later, so look a little earlier than the stretch.
    const early = from - LOOK_BACK;
    const k0 = Math.max(0, Math.floor((early - start) / len));
    const k1 = Math.floor((hi - start) / len);
    const s = e.seq;
    const notes = part.notes;
    const rows = part.rowSteps;
    const track = song.tracks[e.id];
    const drums = !!track && track.kind === 'drums';
    for (let k = k0; k <= k1; k++) {
      const base = start + k * len;
      const passEnd = base + len;
      for (const nid in notes) {
        const note = notes[nid];
        // Song format 16: a muted note never plays.
        if (note.mute) continue;
        const pitch = this.playedPitch(drums, note);
        const tune = drums ? note.semis || 0 : 0;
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
              this.catchPitch[c] = pitch;
              this.catchSemis[c] = tune;
              this.catchVel[c] = note.vel;
              this.catchPan[c] = note.pan || 0;
              this.catchRel[c] = note.release > 0 ? note.release : 1;
              this.catchSlide[c] = note.slide || 0;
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
              s.events.add(offset, true, pitch, note.vel, note.pan || 0, note.release > 0 ? note.release : 1, note.slide || 0, tune);
              s.hold(pitch, nid, patternId, rowBase, cut, seg, segs, this.blockNo, offset);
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
    const track = song.tracks[e.id];
    const drums = !!track && track.kind === 'drums';
    let w = 0;
    for (let i = 0; i < s.hCount; i++) {
      const note = this.noteOf(song, e.id, s.hPat[i], s.hNote[i]);
      // A note that is gone (or its part, or its pattern), whose pitch was changed, or that was
      // muted (song format 16), ends now.
      let end = -Infinity;
      if (note && !note.mute && this.playedPitch(drums, note) === s.hPitch[i]) {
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
   * The picked pattern for the meter: { patternId, atStep, on }, or null when pattern mode has no
   * pattern. A pattern waiting for its step is the one given, with on: false; on is true while it
   * is the one sounding. The same object comes back until something in it changes.
   * @returns {{patternId: string, atStep: number, on: boolean}|null}
   */
  picked() {
    let pid = '';
    let at = 0;
    let on = false;
    if (this.hasNext && this.nextPat !== '') { pid = this.nextPat; at = this.nextAt; }
    else if (this.pat !== '') { pid = this.pat; at = this.patAt; on = this.playing && this.mode === 'pattern' && this.pos >= this.patAt; }
    if (pid === '') { this.shown = null; return null; }
    const was = this.shown;
    if (was && was.patternId === pid && was.atStep === at && was.on === on) return was;
    this.shown = { patternId: pid, atStep: at, on };
    return this.shown;
  }
}
