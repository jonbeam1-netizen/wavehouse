// The sequencer, inside the sound thread (build rule 4: timing comes from the sound clock).
// Each block of sound it works out which notes start and end inside the block, to the sample,
// and puts them in each track's event list. The tracks then make their sound in pieces split at
// those samples.
//   jam mode:  each track plays its launched clip, looping at the clip's own length, lined up to
//              the clip's atStep. A launch for a later step waits for it; for an earlier step it
//              joins in as if it had started then. patternId '' stops the track at atStep.
//   song mode: the placements on the timeline; with the loop on it goes round between the loop's
//              start and end.
// It reads the song live, so a note that is edited while it plays is picked up at once. Every
// note it starts is remembered until it has been ended, so no note can get stuck: a removed note,
// a removed pattern, a stop, a seek, a loop wrap or a clip change all end the notes they leave.
// Song positions are in steps (16th notes), with fractions.
import { TICKS_PER_STEP } from '../../song/song.js';

/** @typedef {import('../../song/song.js').Song} Song */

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
    /** a launch waiting for its step */
    this.hasNext = false;
    this.next = '';
    this.nextAt = 0;
    // Notes started and not yet ended: pitch, note id, pattern id, the step its pattern pass
    // started on, and the step it must end by at the latest.
    this.hPitch = new Int32Array(held);
    /** @type {string[]} */
    this.hNote = new Array(held).fill('');
    /** @type {string[]} */
    this.hPat = new Array(held).fill('');
    this.hBase = new Float64Array(held);
    this.hCut = new Float64Array(held);
    this.hCount = 0;
  }

  /**
   * @param {number} pitch
   * @param {string} noteId
   * @param {string} patternId
   * @param {number} base
   * @param {number} cut
   * @returns {void}
   */
  hold(pitch, noteId, patternId, base, cut) {
    if (this.hCount >= this.hPitch.length) return;
    const i = this.hCount++;
    this.hPitch[i] = pitch;
    this.hNote[i] = noteId;
    this.hPat[i] = patternId;
    this.hBase[i] = base;
    this.hCut[i] = cut;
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
   */
  constructor(sampleRate) {
    this.sr = sampleRate;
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
  }

  /**
   * Where a step lands once swing is applied: every second 16th is late by `swing` of a step, and
   * the time in between stretches and squeezes to match, so note lengths swing too.
   * @param {number} g
   * @param {number} swing
   * @returns {number}
   */
  static swing(g, swing) {
    if (swing <= 0) return g;
    const pair = Math.floor(g / 2) * 2;
    const p = g - pair;
    return pair + (p < 1 ? p * (1 + swing) : 1 + swing + (p - 1) * (1 - swing));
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
   * @returns {void}
   */
  onSession(op, session, entries) {
    if (op.op === 'play') {
      this.playing = true;
      this.mode = session.mode;
      this.pos = session.fromStep;
      this.flush = true;
    } else if (op.op === 'stop') {
      this.playing = false;
      this.flush = true;
      for (const e of entries.values()) { e.seq.clip = ''; e.seq.hasNext = false; }
    } else if (op.op === 'seek') {
      this.pos = session.fromStep;
      this.flush = true;
    } else if (op.op === 'launch') {
      const e = entries.get(op.trackId);
      const l = session.launched[op.trackId];
      if (!e || !l) return;
      const s = e.seq;
      if (this.playing && l.atStep > this.pos && s.clip !== '') {
        s.hasNext = true;
        s.next = l.patternId;
        s.nextAt = l.atStep;
      } else {
        // At once: whatever this track was playing ends now.
        if (this.playing) s.releaseAll(0);
        s.clip = l.patternId;
        s.clipAt = l.atStep;
        s.hasNext = false;
      }
    }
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
    this.sps =(Math.max(1, song.bpm) / 60) * 4 / this.sr;
    if (this.flush) {
      for (let t = 0; t < list.length; t++) list[t].seq.releaseAll(0);
      this.flush = false;
    }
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
    const swing = song.swing || 0;
    if (this.mode === 'jam') {
      for (let t = 0; t < list.length; t++) {
        const e = list[t];
        const s = e.seq;
        if (s.hasNext && s.nextAt < b) {
          this.clipNotes(song, e, s.clip, s.clipAt, a, Math.max(a, s.nextAt), a, off, swing, Infinity);
          s.cutAll(s.nextAt);
          this.endNotes(song, e, a, b, off, swing);
          s.clip = s.next;
          s.clipAt = s.nextAt;
          s.hasNext = false;
          this.clipNotes(song, e, s.clip, s.clipAt, Math.max(a, s.clipAt), b, a, off, swing, Infinity);
        } else {
          this.clipNotes(song, e, s.clip, s.clipAt, a, b, a, off, swing, Infinity);
        }
      }
    } else {
      for (const id in song.placements) {
        const pl = song.placements[id];
        const e = entries.get(pl.trackId);
        if (!e) continue;
        const plEnd = pl.startStep + pl.lengthSteps;
        if (plEnd <= a - 1 || pl.startStep >= b) continue;
        this.clipNotes(song, e, pl.patternId, pl.startStep, a, b, a, off, swing, plEnd);
      }
    }
    for (let t = 0; t < list.length; t++) this.endNotes(song, list[t], a, b, off, swing);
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
   * @returns {void}
   */
  clipNotes(song, e, patternId, start, lo, hi, a, off, swing, until) {
    if (patternId === '' || hi <= lo) return;
    const pattern = song.patterns[patternId];
    if (!pattern) return;
    const len = pattern.lengthSteps;
    if (!(len > 0)) return;
    const from = Math.max(lo, start);
    if (from >= hi) return;
    // Swing moves a note up to 0.75 of a step later, so look a little earlier than the stretch.
    const k0 = Math.max(0, Math.floor((from - 1 - start) / len));
    const k1 = Math.floor((hi - start) / len);
    const s = e.seq;
    const notes = pattern.notes;
    for (let k = k0; k <= k1; k++) {
      const base = start + k * len;
      for (const nid in notes) {
        const note = notes[nid];
        const local = note.start / TICKS_PER_STEP;
        if (local >= len) continue;
        const g = base + local;
        if (g >= until) continue;
        const t = Sequencer.swing(g, swing);
        if (t < from || t >= hi) continue;
        const offset = Math.min(this.frames - 1, Math.max(0, Math.floor(off + (t - a) / this.sps)));
        s.events.add(offset, true, note.pitch, note.vel);
        s.hold(note.pitch, nid, patternId, base, until);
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
      if (note && note.pitch === s.hPitch[i]) end = Sequencer.swing(s.hBase[i] + (note.start + note.length) / TICKS_PER_STEP, swing);
      if (end > s.hCut[i]) end = s.hCut[i];
      if (end < b) {
        const at = end <= a ? Math.floor(off) : Math.floor(off + (end - a) / this.sps);
        const offset = Math.min(this.frames - 1, Math.max(0, at));
        s.events.add(offset, false, s.hPitch[i], 0);
      } else {
        if (w !== i) {
          s.hPitch[w] = s.hPitch[i]; s.hNote[w] = s.hNote[i]; s.hPat[w] = s.hPat[i];
          s.hBase[w] = s.hBase[i]; s.hCut[w] = s.hCut[i];
        }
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
    /** @type {Object<string, {patternId: string, atStep: number, on: boolean}>} */
    const out = {};
    for (const e of list) {
      const s = e.seq;
      if (s.hasNext && s.next !== '') out[e.id] = { patternId: s.next, atStep: s.nextAt, on: false };
      else if (s.clip !== '') out[e.id] = { patternId: s.clip, atStep: s.clipAt, on: this.playing && this.mode === 'jam' && this.pos >= s.clipAt };
    }
    return out;
  }
}
