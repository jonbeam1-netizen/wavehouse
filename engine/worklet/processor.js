// The sound thread (build rule 5). It runs off the page thread, so a busy screen cannot make the
// sound crackle. It keeps its own copy of the song and changes it only with the same applyEdit the
// store uses, so both copies always agree. Per block of sound it:
//   1. carries out timed events (offline renders) - and, later, the sequencer,
//   2. makes every track (synth voices, then the track's effects, volume, pan, mute and solo),
//   3. runs the master stage (master effects, master volume, safety limiter),
//   4. now and then tells the page the levels and how busy it is.
import {
  PROCESSOR_NAME, MSG_EDIT, MSG_SONG, MSG_SESSION, MSG_NOTE_ON, MSG_NOTE_OFF, MSG_ALL_OFF, MSG_TABLE,
  MSG_METER, MSG_NEED_TABLES, MSG_PROBLEM,
} from '../messages.js';
import { applyEdit } from '../../song/edits.js';
import { applySession, createSession } from '../../song/session.js';
import { makeParamMap } from '../dsp/paramMap.js';
import { makeSlots } from '../dsp/slots.js';
import { SynthShared, SynthTrack } from '../dsp/synthTrack.js';
import { TrackStrip, MasterStage } from '../dsp/mixer.js';

/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../tables/builder.js').BuiltTable} BuiltTable */
/** @typedef {import('../messages.js').TimedEvent} TimedEvent */

const HAS_PERFORMANCE = typeof performance !== 'undefined' && typeof performance.now === 'function';

/** @returns {number} real time in milliseconds */
function clockMs() {
  return HAS_PERFORMANCE ? performance.now() : Date.now();
}

/**
 * One track as the sound thread keeps it.
 * @typedef {Object} TrackEntry
 * @property {string} id
 * @property {TrackStrip} strip
 * @property {SynthTrack|null} synth   null for kinds that make no sound yet (drums: stage 5)
 */

/**
 * Everything the processor is started with (AudioWorkletNode processorOptions).
 * @typedef {Object} StartOptions
 * @property {Defs} defs
 * @property {Song} song
 * @property {any} [session]
 * @property {any} numbers                     data/tuning.json "engine"
 * @property {Object<string, BuiltTable>} tables  by wavetable index
 * @property {BuiltTable} sub
 * @property {TimedEvent[]} [events]          offline renders only
 */

class WavehouseProcessor extends AudioWorkletProcessor {
  /**
   * @param {{processorOptions: StartOptions}} options
   */
  constructor(options) {
    super();
    const o = options.processorOptions;
    /** @type {Defs} */
    this.defs = o.defs;
    /** @type {Song} */
    this.song = o.song;
    this.session = o.session || createSession();
    this.numbers = o.numbers;
    this.block = o.numbers.modBlock;
    this.map = makeParamMap(o.defs.synth.params);
    this.S = makeSlots(this.map);
    this.shared = new SynthShared(sampleRate, o.numbers, o.defs.synth.wavetables.length);
    this.shared.sub = o.sub || null;
    for (const key of Object.keys(o.tables || {})) {
      const index = Number(key);
      if (index >= 0 && index < this.shared.tables.length) this.shared.tables[index] = o.tables[key];
    }
    this.shared.bpm = this.song.bpm;
    this.master = new MasterStage(sampleRate, 128, o.numbers.trackFadeMs, o.numbers.limiter);
    this.master.set(this.song.master.volume, this.song.master.effects);
    this.master.volume = this.master.goal;

    /** @type {Map<string, TrackEntry>} */
    this.entries = new Map();
    /** @type {TrackEntry[]} the order tracks are made in (removed ones fade out at the end) */
    this.list = [];
    this.trackL = new Float32Array(this.block);
    this.trackR = new Float32Array(this.block);
    this.spare = new Float32Array(128);

    /** @type {{frame: number, event: TimedEvent}[]} */
    this.events = (o.events || [])
      .map((event) => ({ frame: Math.max(0, Math.round(event.time * sampleRate)), event }))
      .sort((a, b) => a.frame - b.frame);
    this.nextEvent = 0;

    this.frames = 0;
    this.busyMs = 0;
    this.windowBusy = 0;
    this.windowStart = -1;
    this.meterFrames = Math.max(128, Math.round(sampleRate / o.numbers.meterHz));
    this.sinceMeter = 0;
    this.voices = 0;
    this.problems = 0;
    /** @type {{type: string, master: number[], tracks: Object<string, number>, step: number, playing: boolean, launched: Object, voices: number, load: number, limit: number, busyMs: number, frames: number, problems: number}} */
    this.meter = {
      type: MSG_METER, master: [0, 0], tracks: {}, step: 0, playing: false, launched: {},
      voices: 0, load: 0, limit: 1, busyMs: 0, frames: 0, problems: 0,
    };

    this.syncTracks(true);
    this.reportNeed();
    this.port.onmessage = (event) => this.onMessage(event.data);
  }

  /**
   * @param {any} msg
   * @returns {void}
   */
  onMessage(msg) {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === MSG_NOTE_ON) this.noteOn(msg.trackId, msg.pitch, msg.vel);
    else if (msg.type === MSG_NOTE_OFF) this.noteOff(msg.trackId, msg.pitch);
    else if (msg.type === MSG_ALL_OFF) this.allOff();
    else if (msg.type === MSG_EDIT) this.edit(msg.edit);
    else if (msg.type === MSG_SONG) this.replaceSong(msg.song);
    else if (msg.type === MSG_SESSION) applySession(this.session, msg.op);
    else if (msg.type === MSG_TABLE) this.addTable(msg.index, msg.table);
    this.reportNeed();
  }

  /**
   * Things done at a set time (offline renders): the same as the page's messages.
   * @param {TimedEvent} e
   * @returns {void}
   */
  runEvent(e) {
    if (e.type === 'noteOn') this.noteOn(e.trackId || '', e.pitch || 60, e.vel === undefined ? 0.8 : e.vel);
    else if (e.type === 'noteOff') this.noteOff(e.trackId || '', e.pitch || 60);
    else if (e.type === 'allOff') this.allOff();
    else if (e.type === 'edit') this.edit(e.edit);
  }

  /** Asks the page for wavetables some track wants. @returns {void} */
  reportNeed() {
    if (this.shared.need.length === 0) return;
    this.port.postMessage({ type: MSG_NEED_TABLES, indices: this.shared.need.slice() });
    this.shared.need.length = 0;
  }

  /**
   * @param {number} index
   * @param {BuiltTable} table
   * @returns {void}
   */
  addTable(index, table) {
    if (!table || !(index >= 0 && index < this.shared.tables.length)) return;
    this.shared.tables[index] = table;
    for (const entry of this.list) if (entry.synth) entry.synth.checkTables();
  }

  /**
   * @param {string} trackId
   * @param {number} pitch
   * @param {number} vel
   * @returns {void}
   */
  noteOn(trackId, pitch, vel) {
    const entry = this.entries.get(trackId);
    if (!entry || !entry.synth || entry.strip.dying) return;
    const p = Math.max(0, Math.min(127, Math.round(Number(pitch) || 0)));
    const v = Math.max(0, Math.min(1, Number.isFinite(vel) ? vel : 0.8));
    entry.synth.noteOn(p, v);
  }

  /**
   * @param {string} trackId
   * @param {number} pitch
   * @returns {void}
   */
  noteOff(trackId, pitch) {
    const entry = this.entries.get(trackId);
    if (!entry || !entry.synth) return;
    entry.synth.noteOff(Math.max(0, Math.min(127, Math.round(Number(pitch) || 0))));
  }

  /** @returns {void} */
  allOff() {
    for (const entry of this.list) if (entry.synth) entry.synth.allOff();
  }

  /**
   * Applies one edit to the sound thread's copy of the song, then brings the sound in line.
   * @param {any} edit
   * @returns {void}
   */
  edit(edit) {
    if (!edit || typeof edit.op !== 'string') return;
    let undo = null;
    try {
      undo = applyEdit(this.song, edit, this.defs);
    } catch (err) {
      undo = null;
    }
    if (undo === null) {
      // The page's store accepted it, so this copy has drifted: say so (the page can resend the song).
      this.port.postMessage({ type: MSG_PROBLEM, text: 'edit refused by the sound thread: ' + edit.op });
      return;
    }
    const song = this.song;
    const op = edit.op;
    const track = typeof edit.trackId === 'string' ? song.tracks[edit.trackId] : undefined;
    const entry = typeof edit.trackId === 'string' ? this.entries.get(edit.trackId) : undefined;
    if (op === 'paramSet') {
      // The fast path for a knob turn: one number, read back from the song (already clamped).
      if (entry && entry.synth && track) entry.synth.setParam(edit.param, track.params[edit.param]);
    } else if (op === 'trackSet') {
      this.updateStrips();
    } else if (op === 'songSet') {
      this.shared.bpm = song.bpm;
      this.master.set(song.master.volume, song.master.effects);
    } else if (op === 'patchLoad') {
      if (entry && entry.synth && track) entry.synth.load(track, false);
    } else if (op === 'modAdd' || op === 'modRemove' || op === 'modSet') {
      if (entry && entry.synth && track) entry.synth.setMods(track.mods);
    } else if (op === 'lfoSet') {
      if (entry && entry.synth && track) entry.synth.setLfo(Math.round(edit.index), track.lfos[Math.round(edit.index)]);
    } else if (op === 'fxAdd' || op === 'fxRemove' || op === 'fxMove' || op === 'fxSet') {
      if (edit.trackId === 'master') this.master.set(song.master.volume, song.master.effects);
      else this.updateStrips();
    } else if (op === 'trackAdd' || op === 'trackRemove' || op === 'trackRestore' || op === 'trackMove' || op === 'batch') {
      this.syncTracks(false);
    }
    // Pattern, note, slot and placement edits change nothing that sounds yet (the sequencer comes later).
  }

  /**
   * @param {Song} song
   * @returns {void}
   */
  replaceSong(song) {
    if (!song || typeof song !== 'object' || !song.tracks) return;
    this.song = song;
    this.shared.bpm = song.bpm;
    this.master.set(song.master.volume, song.master.effects);
    this.syncTracks(false);
  }

  /** @returns {boolean} */
  anySolo() {
    for (const id of this.song.trackOrder) if (this.song.tracks[id] && this.song.tracks[id].solo) return true;
    return false;
  }

  /** Volume, pan, mute, solo and effects of every track, from the song. @returns {void} */
  updateStrips() {
    const solo = this.anySolo();
    for (const id of this.song.trackOrder) {
      const entry = this.entries.get(id);
      if (entry) entry.strip.set(this.song.tracks[id], solo, false);
    }
  }

  /**
   * Brings the track list in line with the song: new tracks are made, kept ones re-read,
   * removed ones fade out and are then dropped.
   * @param {boolean} snap  the very first time: no gliding
   * @returns {void}
   */
  syncTracks(snap) {
    const song = this.song;
    const solo = this.anySolo();
    /** @type {TrackEntry[]} */
    const list = [];
    /** @type {Set<string>} */
    const seen = new Set();
    for (const id of song.trackOrder) {
      const track = song.tracks[id];
      if (!track) continue;
      seen.add(id);
      let entry = this.entries.get(id);
      const fresh = !entry || entry.strip.dying || (track.kind === 'synth') !== !!entry.synth;
      if (fresh) {
        entry = {
          id,
          strip: new TrackStrip(sampleRate, this.block, this.numbers.trackFadeMs),
          synth: track.kind === 'synth' ? new SynthTrack(id, this.shared, this.map, this.S) : null,
        };
        this.entries.set(id, entry);
        if (entry.synth) entry.synth.load(track, true);
        entry.strip.set(track, solo, true);
      } else if (entry) {
        if (entry.synth) entry.synth.load(track, snap);
        entry.strip.set(track, solo, snap);
      }
      if (entry) list.push(entry);
    }
    for (const entry of this.list) {
      if (seen.has(entry.id) && this.entries.get(entry.id) === entry) continue;
      if (entry.strip.gone()) continue;
      // Gone from the song: fade out, then drop.
      entry.strip.dying = true;
      entry.strip.goal = 0;
      if (entry.synth) entry.synth.allOff();
      if (this.entries.get(entry.id) === entry) this.entries.delete(entry.id);
      list.push(entry);
    }
    this.list = list;
  }

  /**
   * @param {Float32Array[][]} inputs
   * @param {Float32Array[][]} outputs
   * @returns {boolean}
   */
  process(inputs, outputs) {
    const t0 = clockMs();
    if (this.windowStart < 0) this.windowStart = t0;
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const L = out[0];
    const R = out.length > 1 ? out[1] : this.spare;
    const frames = L.length;
    L.fill(0);
    R.fill(0);
    const tL = this.trackL;
    const tR = this.trackR;
    let voices = 0;

    for (let at = 0; at < frames; at += this.block) {
      const n = Math.min(this.block, frames - at);
      // Timed events that fall inside this small block start at its beginning.
      while (this.nextEvent < this.events.length && this.events[this.nextEvent].frame < this.frames + at + n) {
        this.runEvent(this.events[this.nextEvent].event);
        this.nextEvent++;
      }
      // The sequencer will run here (stage 5), from the same sound clock.
      for (let t = 0; t < this.list.length; t++) {
        const entry = this.list[t];
        const strip = entry.strip;
        if (strip.gone()) continue;
        if (!entry.synth) continue;
        if (entry.synth.activeCount() === 0 && strip.chain.effects.length === 0) {
          // Silent: nothing to mix, so the strip may jump to its settings without a click.
          entry.synth.render(tL, tR, n);
          strip.gain = strip.goal; strip.panL = strip.goalL; strip.panR = strip.goalR;
          continue;
        }
        tL.fill(0, 0, n);
        tR.fill(0, 0, n);
        voices += entry.synth.render(tL, tR, n);
        strip.mix(tL, tR, n, L, R, at);
      }
    }
    this.master.process(L, R, 0, frames);
    if (out.length > 2) for (let ch = 2; ch < out.length; ch++) out[ch].fill(0);

    this.frames += frames;
    this.voices = Math.round(voices / Math.max(1, Math.ceil(frames / this.block)));
    const took = clockMs() - t0;
    this.busyMs += took;
    this.windowBusy += took;
    this.sinceMeter += frames;
    if (this.sinceMeter >= this.meterFrames) this.sendMeter();
    return true;
  }

  /** @returns {void} */
  sendMeter() {
    const m = this.meter;
    const audioMs = (this.sinceMeter / sampleRate) * 1000;
    m.master[0] = this.master.peakL;
    m.master[1] = this.master.peakR;
    /** @type {Object<string, number>} */
    const tracks = {};
    let problems = 0;
    for (const entry of this.list) {
      if (!entry.strip.dying) tracks[entry.id] = entry.strip.peak;
      entry.strip.peak = 0;
      if (entry.synth) problems += entry.synth.problems;
    }
    m.tracks = tracks;
    m.voices = this.voices;
    m.load = audioMs > 0 ? this.windowBusy / audioMs : 0;
    m.limit = this.master.lowestGain;
    m.busyMs = this.busyMs;
    m.frames = this.frames;
    m.problems = problems;
    m.playing = this.session.playing;
    m.launched = this.session.launched;
    this.port.postMessage(m);
    this.master.peakL = 0;
    this.master.peakR = 0;
    this.master.lowestGain = 1;
    this.windowBusy = 0;
    this.sinceMeter = 0;
  }
}

registerProcessor(PROCESSOR_NAME, WavehouseProcessor);
