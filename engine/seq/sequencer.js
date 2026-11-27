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
    /** scratch for a late join: which held notes the new clip keeps */
    this.kept = new Uint8Array(held);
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
    // Scratch for a late join (made once, reused): the notes it would catch up.
    const most = 256;
    this.catchPitch = new Int32Array(most);
    this.catchVel = new Float32Array(most);
    /** @type {string[]} */
    this.catchNote = new Array(most).fill('');
    this.catchBase = new Float64Array(most);
    this.catchStart = new Float64Array(most);
    this.catchKept = new Uint8Array(most);
    /** the meter's launched map, kept until something in it changes */
    /** @type {Object<string, {patternId: string, atStep: number, on: boolean}>} */
    this.launchedMap = {};
    this.launchedCount = -1;
    this.launchedDirty = true;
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
    const pattern = song.patterns[patternId];
    let found = 0;
    if (pattern && pattern.lengthSteps > 0) {
      const len = pattern.lengthSteps;
      const from = Math.max(lo, start);
      const k0 = Math.max(0, Math.floor((from - 1 - start) / len));
      const k1 = Math.floor((a - start) / len);
      for (let k = k0; k <= k1 && found < this.catchPitch.length; k++) {
        const base = start + k * len;
        for (const nid in pattern.notes) {
          const note = pattern.notes[nid];
          const local = note.start / TICKS_PER_STEP;
          if (local >= len) continue;
          const g = base + local;
          const t = Sequencer.swing(g, swing);
          if (t < from || t >= a) continue;
          if (Sequencer.swing(g + note.length / TICKS_PER_STEP, swing) <= a) continue;
          if (found >= this.catchPitch.length) break;
          this.catchPitch[found] = note.pitch;
          this.catchVel[found] = note.vel;
          this.catchNote[found] = nid;
          this.catchBase[found] = base;
          this.catchStart[found] = g;
          this.catchKept[found] = 0;
          found++;
        }
      }
    }
    const old = s.hCount;
    for (let i = 0; i < old; i++) s.kept[i] = 0;
    for (let c = 0; c < found; c++) {
      for (let i = 0; i < old; i++) {
        if (s.kept[i] || s.hPitch[i] !== this.catchPitch[c]) continue;
        const hp = song.patterns[s.hPat[i]];
        const hn = hp ? hp.notes[s.hNote[i]] : undefined;
        if (!hn || Math.abs(s.hBase[i] + hn.start / TICKS_PER_STEP - this.catchStart[c]) > 1e-6) continue;
        // The same note is already sounding: it now belongs to the new clip.
        s.kept[i] = 1;
        s.hPat[i] = patternId;
        s.hNote[i] = this.catchNote[c];
        s.hBase[i] = this.catchBase[c];
        s.hCut[i] = Infinity;
        this.catchKept[c] = 1;
        break;
      }
    }
    // Old notes that are not part of the new clip end first...
    let w = 0;
    for (let i = 0; i < old; i++) {
      if (!s.kept[i]) { s.events.add(at, false, s.hPitch[i], 0); continue; }
      if (w !== i) {
        s.hPitch[w] = s.hPitch[i]; s.hNote[w] = s.hNote[i]; s.hPat[w] = s.hPat[i];
        s.hBase[w] = s.hBase[i]; s.hCut[w] = s.hCut[i];
      }
      w++;
    }
    s.hCount = w;
    // ...then the new clip's missing notes start.
    for (let c = 0; c < found; c++) {
      if (this.catchKept[c]) continue;
      s.events.add(at, true, this.catchPitch[c], this.catchVel[c]);
      s.hold(this.catchPitch[c], this.catchNote[c], patternId, this.catchBase[c], Infinity);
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
        } else if (s.catchFrom === s.catchFrom) {
          // Joined late: notes since the clip's step that are still sounding start now.
          this.catchUp(song, e, s.clip, s.clipAt, s.catchFrom, a, off, swing);
          s.catchFrom = NaN;
          this.clipNotes(song, e, s.clip, s.clipAt, a, b, a, off, swing, Infinity);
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
        // A note from before this stretch (a late join) only starts if it is still sounding.
        if (t < a && Sequencer.swing(g + note.length / TICKS_PER_STEP, swing) <= a) continue;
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
