// The arpeggiator of one synth or sampler (item 69, song format 11), inside the sound thread.
// It sits between the notes an instrument is asked to play (the sequencer's event list of the
// block, and this player's own live keys) and the instrument itself. While its Direction is Off it
// only keeps count of which notes are held, and the instrument gets every note untouched. While it
// is on, the instrument gets the arp's notes instead: one at a time, on the arp's own beat.
//
// Timing (build rule 4): the arp's clock counts in steps of the song grid (16ths) at the song's
// tempo, sample by sample, from the sound clock. It starts on the sample where the first note is
// held (when nothing was held before) and ticks every Time from there, for as long as any note is
// held; letting go of every note stops it (the note sounding ends there). So a chord in the piano
// roll that starts on the beat arps on the beat, a new chord that starts where the last one ends
// starts the arp again on its own first sample, and the same notes give the same arp on every PC
// and in a WAV export.
//
// What one tick does: the held notes (a Chord shape laid on each, and copied up through Range
// octaves) are put in order of pitch; Direction walks that list (Up, Down, Up-down, Up-down+ with
// the ends twice, Random); each note plays Repeat ticks in a row. The note sounds for Gate of the
// tick (100% = it ends on the sample the next one starts, the end first); Slide glides each note
// from the one before for that share of the tick. Velocity, pan and release come from the held
// note it was made from.
// Random is not random: it is worked out from the instrument's id and the tick's number since the
// arp started (chanceRoll), so every PC and every WAV play the same notes.

import { EventList, chanceRoll } from './sequencer.js';

/** Where a held note came from: the song's notes (the sequencer) or this player's live keys. */
export const FROM_SEQ = 0;
export const FROM_LIVE = 1;

/** Directions, by the index of data/arp.json's Direction choice. */
export const ARP_OFF = 0;
export const ARP_UP = 1;
export const ARP_DOWN = 2;
export const ARP_UPDOWN = 3;
export const ARP_UPDOWN_ENDS = 4;
export const ARP_RANDOM = 5;

/** A sample offset worked out from steps is nudged by this little (in samples) against rounding:
 *  a tick that lies exactly on a sample lands on that sample. */
const EDGE = 1e-6;

/** Most notes the arp keeps as held, and most notes in its walk (held x chord x range). */
const MAX_HELD = 128;
const MAX_WALK = 1024;

export class Arp {
  /**
   * @param {number} sampleRate
   * @param {number} events   most events in one block (the size of the arp's own list)
   * @param {string} seedId   the instrument's id (Random is worked out from it)
   */
  constructor(sampleRate, events, seedId) {
    this.sr = sampleRate;
    this.seedId = seedId;
    /** the notes the instrument plays this block while the arp is on (or while it is handed back) */
    this.out = new EventList(events);
    // The held notes, in the order they were pressed.
    this.hPitch = new Int32Array(MAX_HELD);
    this.hVel = new Float32Array(MAX_HELD);
    this.hPan = new Float64Array(MAX_HELD);
    this.hRel = new Float64Array(MAX_HELD);
    this.hFrom = new Uint8Array(MAX_HELD);
    this.hCount = 0;
    // Live keys asked for while the arp is on, played at the start of the next block.
    this.qOn = new Uint8Array(MAX_HELD);
    this.qPitch = new Int32Array(MAX_HELD);
    this.qVel = new Float32Array(MAX_HELD);
    this.qCount = 0;
    // The walk: the notes in the order the Direction plays them, and the held note each came from.
    this.wPitch = new Int32Array(MAX_WALK);
    this.wFrom = new Int32Array(MAX_WALK);
    this.wCount = 0;
    /** the held notes changed since the walk was made */
    this.dirty = true;
    /** what the walk was made with (a change makes it again) */
    this.madeMode = -1;
    this.madeRange = -1;
    this.madeChordIndex = -1;
    /** steps per sample in the block being made */
    this.sps = 1e-9;
    // Scratch for sorting the walk.
    this.sPitch = new Int32Array(MAX_WALK);
    this.sFrom = new Int32Array(MAX_WALK);
    /** true while the arp is on (the instrument gets its notes) */
    this.active = false;
    /** true while the clock runs (a note is held) */
    this.running = false;
    /** the arp's time (steps since it started) at sample 0 of the block being made */
    this.t0 = 0;
    /** the arp's time of its next tick, and how many ticks it made since it started */
    this.nextTick = 0;
    this.ticks = 0;
    /** where in the walk it is, and how many times the note there has played in a row */
    this.index = -1;
    this.repeats = 0;
    /** the note the arp is sounding (-1: none) and the arp time it ends */
    this.sounding = -1;
    this.offAt = 0;
    /** the last walk index played (Random never plays the same one twice in a row) */
    this.last = -1;
  }

  // ------------------------------------------------------------------ the held notes

  /**
   * A note is held.
   * @param {number} pitch
   * @param {number} vel
   * @param {number} pan
   * @param {number} rel
   * @param {number} from   FROM_SEQ or FROM_LIVE
   * @returns {void}
   */
  hold(pitch, vel, pan, rel, from) {
    if (this.hCount >= MAX_HELD) return;
    const i = this.hCount++;
    this.hPitch[i] = pitch;
    this.hVel[i] = vel;
    this.hPan[i] = pan;
    this.hRel[i] = rel;
    this.hFrom[i] = from;
    this.dirty = true;
  }

  /**
   * A note is let go: the first held one of that pitch from that source (or, failing that, from
   * the other source). Nothing when it is not held.
   * @param {number} pitch
   * @param {number} from
   * @returns {boolean} true when a held note was let go
   */
  release(pitch, from) {
    let at = -1;
    for (let i = 0; i < this.hCount; i++) if (this.hPitch[i] === pitch && this.hFrom[i] === from) { at = i; break; }
    if (at < 0) for (let i = 0; i < this.hCount; i++) if (this.hPitch[i] === pitch) { at = i; break; }
    if (at < 0) return false;
    for (let i = at + 1; i < this.hCount; i++) {
      this.hPitch[i - 1] = this.hPitch[i];
      this.hVel[i - 1] = this.hVel[i];
      this.hPan[i - 1] = this.hPan[i];
      this.hRel[i - 1] = this.hRel[i];
      this.hFrom[i - 1] = this.hFrom[i];
    }
    this.hCount -= 1;
    this.dirty = true;
    return true;
  }

  /**
   * A live key while the arp is on: kept for the start of the next block.
   * @param {boolean} on
   * @param {number} pitch
   * @param {number} vel
   * @returns {void}
   */
  queue(on, pitch, vel) {
    if (this.qCount >= MAX_HELD) return;
    const i = this.qCount++;
    this.qOn[i] = on ? 1 : 0;
    this.qPitch[i] = pitch;
    this.qVel[i] = vel;
  }

  /**
   * The arp is off: only keeps count of what the block's events hold and let go.
   * @param {EventList} ev
   * @returns {void}
   */
  follow(ev) {
    this.takeQueue(-1);
    for (let i = 0; i < ev.count; i++) {
      if (ev.on[i]) this.hold(ev.pitch[i], ev.vel[i], ev.pan[i], ev.rel[i], FROM_SEQ);
      else this.release(ev.pitch[i], FROM_SEQ);
    }
  }

  /**
   * Live keys kept in the queue go into the held notes (at sample `c` when the arp is on and
   * running: the clock starts there if nothing was held).
   * @param {number} c   the sample (-1: the arp is off, only count them)
   * @returns {void}
   */
  takeQueue(c) {
    for (let q = 0; q < this.qCount; q++) {
      if (this.qOn[q]) this.input(true, this.qPitch[q], this.qVel[q], 0, 1, FROM_LIVE, c);
      else this.input(false, this.qPitch[q], 0, 0, 1, FROM_LIVE, c);
    }
    this.qCount = 0;
  }

  /**
   * Forgets everything (the panic, a track removed). Nothing is sent to the instrument: the caller
   * silences it.
   * @returns {void}
   */
  clear() {
    this.hCount = 0;
    this.qCount = 0;
    this.running = false;
    this.sounding = -1;
    this.dirty = true;
    this.out.count = 0;
    this.out.next = 0;
  }

  // ------------------------------------------------------------------ switching on and off

  /**
   * The arp is switched on: the notes held so far were sounding in the instrument by themselves,
   * so they end now (sample 0); the arp takes them over and starts its clock here.
   * @returns {void}
   */
  turnOn() {
    this.active = true;
    this.out.count = 0;
    this.out.next = 0;
    for (let i = 0; i < this.hCount; i++) this.out.add(0, false, this.hPitch[i], 0);
    this.running = false;
    this.sounding = -1;
    if (this.hCount > 0) this.start(0, 0);
  }

  /**
   * The arp is switched off: its own note ends, the notes still held sound by themselves again
   * from sample 0, then the block's own events follow as they are.
   * @param {EventList} ev
   * @returns {EventList} the list the instrument plays this block
   */
  turnOff(ev) {
    this.active = false;
    const out = this.out;
    out.count = 0;
    out.next = 0;
    if (this.sounding >= 0) out.add(0, false, this.sounding, 0);
    this.sounding = -1;
    this.running = false;
    this.takeQueue(-1);
    for (let i = 0; i < this.hCount; i++) out.add(0, true, this.hPitch[i], this.hVel[i], this.hPan[i], this.hRel[i], 0);
    for (let i = 0; i < ev.count; i++) {
      out.add(ev.offset[i], ev.on[i] === 1, ev.pitch[i], ev.vel[i], ev.pan[i], ev.rel[i], ev.slide[i], ev.semis[i]);
      if (ev.on[i]) this.hold(ev.pitch[i], ev.vel[i], ev.pan[i], ev.rel[i], FROM_SEQ);
      else this.release(ev.pitch[i], FROM_SEQ);
    }
    return out;
  }

  // ------------------------------------------------------------------ playing

  /**
   * The clock starts at sample c of this block (arp time 0 there).
   * @param {number} c
   * @param {number} sps   steps per sample
   * @returns {void}
   */
  start(c, sps) {
    this.running = true;
    this.t0 = -c * sps;
    this.nextTick = 0;
    this.ticks = 0;
    this.index = -1;
    this.repeats = 0;
    this.last = -1;
  }

  /**
   * One held note in or out, at sample c of the block (c -1: only counted).
   * @param {boolean} on
   * @param {number} pitch
   * @param {number} vel
   * @param {number} pan
   * @param {number} rel
   * @param {number} from
   * @param {number} c
   * @returns {void}
   */
  input(on, pitch, vel, pan, rel, from, c) {
    if (on) {
      const was = this.hCount;
      this.hold(pitch, vel, pan, rel, from);
      if (c >= 0 && was === 0 && this.hCount > 0 && !this.running) this.start(c, this.sps);
      return;
    }
    if (!this.release(pitch, from)) return;
    if (c >= 0 && this.hCount === 0 && this.running) {
      // Every note let go: the arp's note ends now, and the clock stops.
      if (this.sounding >= 0) this.out.add(c, false, this.sounding, 0);
      this.sounding = -1;
      this.running = false;
    }
  }

  /**
   * The sample of this block where an arp time falls (Infinity when it is not in this block).
   * @param {number} time
   * @param {number} from    no earlier than this sample
   * @param {number} frames
   * @returns {number}
   */
  sampleOf(time, from, frames) {
    const s = Math.floor((time - this.t0) / this.sps + EDGE);
    const at = s < from ? from : s;
    return at < frames ? at : Infinity;
  }

  /**
   * Makes the walk again from the held notes and the settings.
   * @param {number} mode
   * @param {number} range    octaves, 1..4
   * @param {number[]} shape  the chord's semitones ([] = Auto: the notes as they are)
   * @returns {void}
   */
  makeWalk(mode, range, shape) {
    // Every note the held ones stand for, with the held note it came from.
    let n = 0;
    const steps = shape.length > 0 ? shape : null;
    const shapeCount = steps ? steps.length : 1;
    for (let o = 0; o < range; o++) {
      for (let h = 0; h < this.hCount; h++) {
        for (let k = 0; k < shapeCount; k++) {
          const p = this.hPitch[h] + (steps ? steps[k] : 0) + 12 * o;
          if (p < 0 || p > 127 || n >= MAX_WALK) continue;
          // One of each pitch (the first held note that makes it).
          let seen = false;
          for (let j = 0; j < n; j++) if (this.sPitch[j] === p) { seen = true; break; }
          if (seen) continue;
          this.sPitch[n] = p;
          this.sFrom[n] = h;
          n++;
        }
      }
    }
    // In order of pitch (insertion sort: a handful of notes).
    for (let i = 1; i < n; i++) {
      const p = this.sPitch[i];
      const f = this.sFrom[i];
      let j = i - 1;
      while (j >= 0 && this.sPitch[j] > p) { this.sPitch[j + 1] = this.sPitch[j]; this.sFrom[j + 1] = this.sFrom[j]; j--; }
      this.sPitch[j + 1] = p;
      this.sFrom[j + 1] = f;
    }
    let w = 0;
    const put = (/** @type {number} */ i) => {
      if (w >= MAX_WALK) return;
      this.wPitch[w] = this.sPitch[i];
      this.wFrom[w] = this.sFrom[i];
      w++;
    };
    if (mode === ARP_DOWN) {
      for (let i = n - 1; i >= 0; i--) put(i);
    } else if (mode === ARP_UPDOWN) {
      // Up, then down without playing the top and the bottom twice: C E G E (then C again).
      for (let i = 0; i < n; i++) put(i);
      for (let i = n - 2; i >= 1; i--) put(i);
    } else if (mode === ARP_UPDOWN_ENDS) {
      // Up, then down with the top and the bottom played twice: C E G G E C.
      for (let i = 0; i < n; i++) put(i);
      for (let i = n - 1; i >= 0; i--) put(i);
    } else {
      for (let i = 0; i < n; i++) put(i);
    }
    this.wCount = w;
    if (this.index >= w) this.index = w > 0 ? this.index % w : -1;
    this.dirty = false;
    this.madeMode = mode;
    this.madeRange = range;
  }

  /**
   * One tick at sample c: the next note of the walk.
   * @param {number} c
   * @param {Object<string, number>} set     the track's arp settings
   * @param {number[][]} chords
   * @param {number} rate    the tick's length in steps
   * @returns {void}
   */
  tick(c, set, chords, rate) {
    const mode = set.mode;
    const range = Math.max(1, Math.min(4, Math.round(set.range) || 1));
    const chord = Math.round(set.chord) || 0;
    const shape = chords[chord] || [];
    if (this.dirty || mode !== this.madeMode || range !== this.madeRange || chord !== this.madeChordIndex) {
      this.madeChordIndex = chord;
      this.makeWalk(mode, range, shape);
    }
    const tickTime = this.nextTick;
    this.nextTick = tickTime + rate;
    const n = this.wCount;
    if (n === 0) return;
    const repeat = Math.max(1, Math.min(8, Math.round(set.repeat) || 1));
    if (this.index < 0 || this.repeats >= repeat) {
      this.repeats = 0;
      if (mode === ARP_RANDOM) {
        let i = Math.floor(chanceRoll(this.seedId, this.ticks) * n);
        if (i >= n) i = n - 1;
        if (n > 1 && i === this.last) i = (i + 1) % n;
        this.index = i;
      } else {
        this.index = (this.index + 1) % n;
      }
    }
    this.repeats += 1;
    this.last = this.index;
    const pitch = this.wPitch[this.index];
    const h = this.wFrom[this.index];
    const vel = h < this.hCount ? this.hVel[h] : 0.8;
    const pan = h < this.hCount ? this.hPan[h] : 0;
    const rel = h < this.hCount ? this.hRel[h] : 1;
    // Slide: a share of the tick, in ms (not on the first note: there is nothing to slide from).
    const share = set.slide > 0 ? set.slide : 0;
    const slideMs = share > 0 && this.ticks > 0 ? (share * rate * 1000) / (this.sps * this.sr) : 0;
    if (this.sounding >= 0) this.out.add(c, false, this.sounding, 0);
    this.out.add(c, true, pitch, vel, pan, rel, slideMs);
    this.sounding = pitch;
    const gate = set.gate > 0 ? Math.min(1, set.gate) : 0.5;
    this.offAt = tickTime + gate * rate;
    this.ticks += 1;
  }

  /**
   * Makes the arp's notes of one block into `out` from the block's events (and the live keys
   * queued since the last block).
   * @param {EventList} ev       the sequencer's events for this track, this block
   * @param {number} frames
   * @param {number} sps         steps per sample at the song's tempo
   * @param {Object<string, number>} set   the track's arp settings (track.arp)
   * @param {{times: number[], chords: number[][]}} arpDefs
   * @returns {EventList}
   */
  run(ev, frames, sps, set, arpDefs) {
    const out = this.out;
    this.sps = sps > 0 ? sps : 1e-9;
    if (!this.active) this.turnOn();
    else { out.count = 0; out.next = 0; }
    const times = arpDefs.times;
    const ti = Math.max(0, Math.min(times.length - 1, Math.round(set.time) || 0));
    const rate = times[ti] > 0 ? times[ti] : 1;
    this.takeQueue(0);
    let c = 0;
    let e = 0;
    for (;;) {
      const inAt = e < ev.count ? Math.max(c, ev.offset[e]) : Infinity;
      const offAt = this.sounding >= 0 && this.running ? this.sampleOf(this.offAt, c, frames) : Infinity;
      const tickAt = this.running ? this.sampleOf(this.nextTick, c, frames) : Infinity;
      if (inAt === Infinity && offAt === Infinity && tickAt === Infinity) break;
      // The end of the arp's note first, then the held notes coming and going, then the tick.
      if (offAt <= inAt && offAt <= tickAt) {
        c = offAt;
        out.add(c, false, this.sounding, 0);
        this.sounding = -1;
      } else if (inAt <= tickAt) {
        c = inAt;
        this.input(ev.on[e] === 1, ev.pitch[e], ev.vel[e], ev.pan[e], ev.rel[e], FROM_SEQ, c);
        e++;
      } else {
        c = tickAt;
        this.tick(c, set, arpDefs.chords, rate);
      }
    }
    this.t0 += frames * this.sps;
    return out;
  }
}

/**
 * What one synth or sampler plays this block (the sound thread and the engine checks both use it).
 *   arp on (set given):   the arp's notes, made from the block's events and the live keys queued.
 *   just switched off:    the arp's note ends, the held notes sound by themselves again, then the
 *                         block's events as they are.
 *   off:                  the block's events as they are (the arp only counts the held notes).
 * @param {Arp} arp
 * @param {EventList} ev                         the sequencer's events for this track, this block
 * @param {Object<string, number>|null} set      the track's arp settings while it is on, else null
 * @param {number} frames
 * @param {number} sps                           steps per sample
 * @param {{times: number[], chords: number[][]}} arpDefs
 * @returns {EventList}
 */
export function arpEvents(arp, ev, set, frames, sps, arpDefs) {
  if (set) return arp.run(ev, frames, sps, set, arpDefs);
  if (arp.active) return arp.turnOff(ev);
  if (ev.count > 0 || arp.qCount > 0) arp.follow(ev);
  return ev;
}
