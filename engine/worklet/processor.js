// The sound thread (build rule 5). It runs off the page thread, so a busy screen cannot make the
// sound crackle. It keeps its own copy of the song and changes it only with the same applyEdit the
// store uses, so both copies always agree. Per block of sound (128 samples) it:
//   1. lets the sequencer work out which notes start and end inside the block, to the sample,
//   2. per small block (32 samples), per instrument: the instrument (synth voices or drum hits), made
//      in pieces split at those samples, then its own effects, volume, pan, mute and solo, added into
//      its mixer track's bus (or straight into the master sum for mixer 0),
//   3. per numbered mixer track that has sound (or a tail), in an order where every track comes
//      after the tracks routed into it: its slots 1..10, then its fader, pan and mute, added into
//      every mixer track it is routed to and / or the master sum, times each route's level (song
//      format 8; a mixer solo opens and closes routes, song/routes.js),
//   4. the master stage (the master's slots, its fader and pan, the safety limiter),
//      (every pan of 2 to 4, and a note's own pan inside the instruments, turns by the song's pan
//      law, song format 9: this.panEven, from song.panLaw, see lawSet),
//   5. this player's own metronome click and count-in (item 57 C), after the master stage,
//      (batch 1: a sound clicked in the browser is heard through engine/dsp/preview.js, added into
//      the master sum before the master stage),
//   6. now and then tells the page the levels, where the song is and how busy it is.
// Automation (song format 10, item 58; song/auto.js): before the instruments of each 128-sample
// block, while the song plays in Song mode, every control that has an automation clip on the
// playlist is put where the clip's line is at the block's first sample (autoBlock). The value is
// written into this thread's copy of the song and handed to the instrument, strip or effect the same
// way an edit would be (it glides there as a knob turn does), but only when it changes; the song's
// own value of that control (what the knob was set to by hand) is kept aside and put back when the
// play position goes back before the first block of that control. A real edit that changes such a
// control (a player turning the knob) wins: from then on the hand's value stands until the line moves
// again (autoManual). The values on show travel to the page in the meter (`auto`), so knobs move with
// them. Every PC works out the same from the same song and position, so nothing about it is sent.
import {
  PROCESSOR_NAME, MSG_EDIT, MSG_SONG, MSG_SESSION, MSG_NOTE_ON, MSG_NOTE_OFF, MSG_ALL_OFF, MSG_TABLE,
  MSG_METER, MSG_NEED_TABLES, MSG_PROBLEM, MSG_WATCH, MSG_SESSION_ALL, MSG_SOUND_ADD, MSG_SOUND_FORGET, MSG_NEED_SOUNDS,
  MSG_BEND, MSG_MOD_WHEEL, MSG_CLICK, MSG_COUNT_IN, MSG_NOTE_AT, MSG_PREVIEW, MSG_PREVIEW_STOP, MSG_WATCH_FX,
} from '../messages.js';
import { FX_WATCH } from '../dsp/fx/chain.js';
import { Previewer } from '../dsp/preview.js';
import { Click } from '../dsp/click.js';
import { SoundBank } from '../dsp/soundBank.js';
import { SamplerTrack } from '../dsp/sampler.js';
import { applyEdit } from '../../song/edits.js';
import { slotEffects, panIsEven, arpOn } from '../../song/song.js';
import { mixerRoutes, mixerOrder, soloPaths, routeOpen, soloLetsIn } from '../../song/routes.js';
import { applySession, createSession } from '../../song/session.js';
import { makeParamMap } from '../dsp/paramMap.js';
import { makeSlots } from '../dsp/slots.js';
import { SynthShared, SynthTrack } from '../dsp/synthTrack.js';
import { DrumTrack } from '../dsp/drums.js';
import { TrackStrip, MasterStage, MixBus } from '../dsp/mixer.js';
import { Sequencer, SeqTrack, EventList } from '../seq/sequencer.js';
import { Arp, FROM_LIVE, arpEvents } from '../seq/arp.js';
import { autoLines, autoValueAt, autoTravel, autoReal, autoSongValue, autoEffect } from '../../song/auto.js';

/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../tables/builder.js').BuiltTable} BuiltTable */
/** @typedef {import('../messages.js').TimedEvent} TimedEvent */
/** @typedef {import('../dsp/fx/common.js').FxEnv} FxEnv */
/** @typedef {import('../dsp/fx/common.js').FxBlock} FxBlock */
/** @typedef {import('../../song/routes.js').SoloPaths} SoloPaths */

const HAS_PERFORMANCE = typeof performance !== 'undefined' && typeof performance.now === 'function';

/** How many samples of the watched track go to the page with each meter, for the scope on its panel. */
const SCOPE_SIZE = 2048;

/** Steps in a beat and in a bar (4/4; ARCHITECTURE.md "Time"). */
const BEAT_STEPS = 4;
const BAR_STEPS = 16;

/** Edits that only change notes, patterns or placements: the sequencer reads those live. */
const NOTE_OPS = new Set(['noteAdd', 'noteRemove', 'noteSet', 'patternAdd', 'patternRemove', 'patternRestore',
  'patternSet', 'patternMove', 'patternDup', 'rowSet', 'placeAdd', 'placeRemove', 'placeSet', 'laneSet',
  'autoAdd', 'autoRemove', 'autoRestore', 'autoSet', 'autoPointAdd', 'autoPointRemove', 'autoPointSet']);

/** Edits after which the automation lines are worked out again (clips, their points and blocks). */
const AUTO_OPS = new Set(['autoAdd', 'autoRemove', 'autoRestore', 'autoSet', 'autoPointAdd', 'autoPointRemove', 'autoPointSet',
  'placeAdd', 'placeRemove', 'placeSet', 'laneSet', 'patternRemove', 'patternRestore']);

/** An arpeggiator's time and chord lists when the Defs have none (item 69): 16ths, Auto. */
const NO_ARP = Object.freeze({ times: [1], chords: [[]] });

/** No effects (a mixer track's fader moved by automation keeps its slots as they are). */
const NO_FX = Object.freeze([]);
/** The effect types with a gain-reduction meter (each has a `lowest`: its smallest gain since the meter last read it). */
const GR_TYPES = new Set(['compressor', 'limiter', 'clipper']);

/**
 * One automated control as the sound thread keeps it.
 * @typedef {Object} AutoState
 * @property {import('../../song/auto.js').AutoLine} line
 * @property {boolean} on       a value from automation stands on the control now
 * @property {number} base      the control's own value (the song's), put back when automation lets go
 * @property {number} wrote     the value automation wrote last
 * @property {number} want      the line's height (0..1) written last, NaN for none
 * @property {boolean} fresh    work it out again at the next block, whatever it was (play, seek)
 * @property {{kind: string, id: string, sub: string, param: string, value: number}} out   what the meter carries
 */

/**
 * True when an edit (or one inside a batch) changes clips, points or blocks.
 * @param {any} edit
 * @returns {boolean}
 */
function touchesAuto(edit) {
  if (!edit || typeof edit.op !== 'string') return false;
  if (edit.op === 'batch') return Array.isArray(edit.edits) && edit.edits.some(touchesAuto);
  return AUTO_OPS.has(edit.op);
}

/** @returns {number} real time in milliseconds */
function clockMs() {
  return HAS_PERFORMANCE ? performance.now() : Date.now();
}

/**
 * One track as the sound thread keeps it.
 * @typedef {Object} TrackEntry
 * @property {string} id
 * @property {'synth'|'drums'|'sampler'} kind
 * @property {SynthTrack|DrumTrack|SamplerTrack} inst
 * @property {TrackStrip} strip
 * @property {SeqTrack} seq
 * @property {Arp} arp           its arpeggiator (item 69): keeps count of the held notes, and plays them while on
 * @property {EventList} play    the events the instrument plays this block: the sequencer's, or the arp's
 * @property {number} mixer      the mixer track it plays into (0 = straight into the master sum)
 * @property {number} level     loudest sample after its effects, before its volume, in the small block before
 * @property {number} levelNow   the same for the small block being made
 * @property {Float64Array} dc    the DC blocker's memory (left in, left out, right in, right out)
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
 * @property {string} [watch]
 * @property {Object<string, any>} [sounds]   sounds for the bank at the start, by key (MSG_SOUND_ADD's sound)
 * @property {StemTap[]} [stems]              offline stem renders only (batch 6): stem i is written to output
 *   channels 2 + 2i and 3 + 2i, beside the full mix on channels 0 and 1
 */

/**
 * One stem of a stem render (batch 6): what one place puts into the master sum, after its own fader and pan,
 * before the master's effects, fader and limiter. Sound a mixer track sends into another mixer track is in that
 * other track's stem, so the stems add up to the master sum exactly.
 * @typedef {Object} StemTap
 * @property {string} kind      'track': an instrument that plays straight into the master; 'bus': a numbered
 *   mixer track; 'sum': the whole master sum before the master stage (for checks)
 * @property {string} [id]      the track id ('track')
 * @property {number} [mixer]   the mixer track number ('bus')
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
    this.S = makeSlots(this.map, o.defs.synth);
    this.shared = new SynthShared(sampleRate, o.numbers, o.defs.synth.wavetables.length);
    this.shared.sub = o.sub || null;
    for (const key of Object.keys(o.tables || {})) {
      const index = Number(key);
      if (index >= 0 && index < this.shared.tables.length) this.shared.tables[index] = o.tables[key];
    }
    this.shared.bpm = this.song.bpm;
    // The sound bank: what samplers and kit pads play (song format 6).
    this.bank = new SoundBank();
    for (const key of Object.keys(o.sounds || {})) this.bank.add(key, /** @type {any} */ (o.sounds)[key]);
    /** @type {FxEnv} */
    // The song's pan law (format 9): the strips read it from fxEnv, the instruments from their own panEven.
    this.fxEnv = { sampleRate, block: this.block, fx: o.numbers.fx, filterContext: this.shared.filterContext, panEven: panIsEven(this.song) };
    this.master = new MasterStage(this.fxEnv, o.numbers.trackFadeMs, o.numbers.limiter);
    this.masterSet();
    this.master.volume = this.master.goal;
    this.master.panL = this.master.goalL;
    this.master.panR = this.master.goalR;
    this.master.limitOn = this.master.limitGoal;
    this.master.threshold = this.master.goalThreshold;
    this.master.ceiling = this.master.goalCeiling;

    // The numbered mixer tracks, all made now (index 0 is the master stage above). One with
    // nothing routed to it and nothing ringing costs a check per small block.
    const mixCount = Math.max(0, Math.round(o.defs.limits.mixerTracks || 0));
    /** @type {(MixBus|null)[]} */
    this.buses = [null];
    for (let k = 1; k <= mixCount; k++) this.buses.push(new MixBus(this.fxEnv, o.numbers.trackFadeMs, k, o.numbers.routeFadeMs));
    /** @type {number[]} the numbered mixer tracks in the order they are mixed: each after every track routed into it */
    this.order = [];
    for (let k = 1; k <= mixCount; k++) this.order.push(k);
    /** @type {SoloPaths} where a mixer solo lets sound through (song/routes.js) */
    this.paths = soloPaths(this.song);
    /** a route turned round waits for the old way to fade out; then the order is worked out again */
    this.reorder = false;

    /** @type {Map<string, TrackEntry>} */
    this.entries = new Map();
    /** @type {TrackEntry[]} the order tracks are made in (removed ones fade out at the end) */
    this.list = [];
    this.dcCoef = 1 - (2 * Math.PI * o.numbers.dcBlockHz) / sampleRate;
    // Batch 6, stem renders: which output channel pair each tapped place writes to (-1: none).
    /** @type {Map<string, number>} */
    this.stemTrack = new Map();
    /** @type {number[]} by mixer number */
    this.stemBus = [];
    for (let k = 0; k <= mixCount; k++) this.stemBus.push(-1);
    this.stemSum = -1;
    this.stemCount = 0;
    const stems = Array.isArray(o.stems) ? o.stems : [];
    for (let i = 0; i < stems.length; i++) {
      const st = stems[i];
      const ch = 2 + 2 * i;
      if (st.kind === 'track' && typeof st.id === 'string') this.stemTrack.set(st.id, ch);
      else if (st.kind === 'bus' && typeof st.mixer === 'number' && st.mixer >= 1 && st.mixer <= mixCount) this.stemBus[st.mixer] = ch;
      else if (st.kind === 'sum') this.stemSum = ch;
    }
    this.stemCount = stems.length;
    /** the master sum of one small block before a tapped place added to it */
    this.stemBeforeL = new Float32Array(this.block);
    this.stemBeforeR = new Float32Array(this.block);
    this.trackL = new Float32Array(this.block);
    this.trackR = new Float32Array(this.block);
    this.spare = new Float32Array(128);
    this.seqer = new Sequencer(sampleRate, o.defs.limits.swingMaxSteps);
    // Item 109: an export plays to its end and stops; only live play goes back to bar 1 by itself.
    this.seqer.songWraps = !o.offline;

    // Item 57 C: this player's metronome and count-in (never in the song, off in offline renders).
    this.click = new Click(sampleRate, o.numbers.click);
    this.clickOn = false;
    /** a count-in asked for the next play: beats, and the frame it was asked at */
    this.countArm = 0;
    this.countArmFrame = 0;
    /** @type {{op: string, mode: string, fromStep: number}|null} the play held back while the count-in clicks */
    this.countHeld = null;
    /** the frame the held play starts on (a block boundary), a beat in samples, steps per sample */
    this.countEnd = 0;
    this.countBeat = 0;
    this.countSps = 0;
    /** how long (samples) a count-in asked for waits for its play */
    this.countWait = Math.max(0, ((o.numbers.countInWaitMs === undefined ? 3000 : o.numbers.countInWaitMs) * sampleRate) / 1000);
    /** the next count-in beat to click (0 based), how many there are, the frame of the first */
    this.countNext = 0;
    this.countBeats = 0;
    this.countFirst = 0;
    /** the audio context's frame when this thread made its first sample (its clock vs. ours) */
    this.ctxFrame0 = 0;
    /** our frame where the sequencer's position (seqer.pos) is: the end of the block worked out last */
    this.seqEndFrame = 0;
    /** how far back (samples) a note's `heard` frame may lie and still be believed */
    this.noteBack = ((o.numbers.noteAtMaxBackMs === undefined ? 500 : o.numbers.noteAtMaxBackMs) * sampleRate) / 1000;

    /** @type {FxBlock} filled in again for every small block */
    this.fxBlock = {
      bpm: this.song.bpm,
      beatStep: 0,
      stepsPerSample: 0,
      levelOf: (id) => {
        const e = this.entries.get(id);
        return e ? e.level : 0;
      },
    };
    /** @type {FxBlock} the same for the mixer's slots: their links name a mixer track by number ('1'..'16') */
    this.mixBlock = {
      bpm: this.song.bpm,
      beatStep: 0,
      stepsPerSample: 0,
      levelOf: (id) => {
        const k = +id;
        const bus = k >= 1 && k < this.buses.length ? this.buses[k] : null;
        return bus ? bus.level : 0;
      },
    };
    this.mixersSet(true, true);

    /** @type {{frame: number, event: TimedEvent}[]} */
    this.events = (o.events || [])
      .map((event) => ({ frame: Math.max(0, Math.round(event.time * sampleRate)), event }))
      .sort((a, b) => a.frame - b.frame);
    this.nextEvent = 0;

    this.frames = 0;
    this.busyMs = 0;
    this.windowBusy = 0;
    this.meterFrames = Math.max(128, Math.round(sampleRate / o.numbers.meterHz));
    this.sinceMeter = 0;
    /** @type {any} the meter message, reused */
    this.meter = {
      type: MSG_METER, master: [0, 0], tracks: {}, tracksL: {}, tracksR: {}, gr: {}, bands: {}, fxv: {}, step: 0, playing: false, mode: 'pattern', pattern: null,
      voices: 0, load: 0, limit: 1, busyMs: 0, frames: 0, problems: 0, sources: [], reads: [], countIn: 0, clicks: 0, previews: 0, previewPeak: 0,
      // Per mixer track by number (0 = the master, the same as `master`): loudest left and right
      // sample after its fader and pan.
      mixL: new Array(mixCount + 1).fill(0), mixR: new Array(mixCount + 1).fill(0),
    };
    /** the track whose mod sources go into the meter ('' for none) */
    this.watched = typeof o.watch === 'string' ? o.watch : '';
    /** @type {number[]} reused for meter.sources */
    this.meterSources = [];
    /** @type {number[]} reused for meter.reads (a watched sampler's reading places) */
    this.meterReads = [];
    // The scope: the newest SCOPE_SIZE samples of the watched track (left and right mixed, after
    // its effects), kept in a ring and copied out in order with each meter.
    this.scopeRing = new Float32Array(SCOPE_SIZE);
    this.scopeAt = 0;
    this.scopeOut = new Float32Array(SCOPE_SIZE);
    this.scopeNone = new Float32Array(0);
    this.meterTracksDirty = true;
    this.meterFxDirty = true;

    /** @type {AutoState[]} the controls automation may move (song/auto.js autoLines) */
    this.autoList = [];
    /** @type {any[]} reused for meter.auto: the values automation holds the controls at now */
    this.autoOut = [];
    this.meter.auto = this.autoOut;
    this.autoBuild();

    // Batch 1: sounds clicked in the browser, heard before they are loaded (never in the song).
    this.previewer = new Previewer(sampleRate, (kind, id) => this.instFor(kind, id), this.bank);

    this.syncTracks(true);
    // A room that is already playing: start at the position the page worked out (it includes the
    // time starting up took), else at the session's own fromStep.
    if (this.session.playing) this.seqer.replaceSession(this.session, o.position, this.entries, this.song);
    this.reportNeed();
    this.port.onmessage = (event) => this.onMessage(event.data);
  }

  /**
   * @param {any} msg
   * @returns {void}
   */
  onMessage(msg) {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === MSG_NOTE_ON) this.noteOn(msg.trackId, msg.pitch, msg.vel, msg.tag, msg.heard);
    else if (msg.type === MSG_NOTE_OFF) this.noteOff(msg.trackId, msg.pitch, msg.tag, msg.heard);
    else if (msg.type === MSG_BEND || msg.type === MSG_MOD_WHEEL) this.live(msg.type, msg.trackId, msg.value);
    else if (msg.type === MSG_CLICK) this.clickOn = msg.on === true;
    else if (msg.type === MSG_COUNT_IN) this.armCountIn(msg.beats);
    else if (msg.type === MSG_ALL_OFF) this.allOff();
    else if (msg.type === MSG_EDIT) this.edit(msg.edit);
    else if (msg.type === MSG_SONG) this.replaceSong(msg.song);
    else if (msg.type === MSG_SESSION) this.sessionOp(msg.op);
    else if (msg.type === MSG_SESSION_ALL) this.replaceSession(msg.session, msg.position);
    else if (msg.type === MSG_TABLE) this.addTable(msg.index, msg.table);
    else if (msg.type === MSG_WATCH) this.watched = typeof msg.trackId === 'string' ? msg.trackId : '';
    else if (msg.type === MSG_WATCH_FX) {
      // Item 116: the effects whose window is open (their in and out levels go with the meter), and
      // item 134 the chains of the synth windows on their Effects page. At most 64: two peak reads a
      // block each, so even a full set costs next to nothing (it was 16, which ran out with several
      // windows open).
      FX_WATCH.clear();
      const ids = Array.isArray(msg.ids) ? msg.ids.slice(0, 64) : [];
      for (const id of ids) if (typeof id === 'string' && id) FX_WATCH.set(id, new Float64Array(2));
      this.meter.fxv = {};
    }
    else if (msg.type === MSG_SOUND_ADD) this.bank.add(msg.key, msg.sound);
    else if (msg.type === MSG_SOUND_FORGET) this.forgetSound(msg.key);
    else if (msg.type === MSG_PREVIEW) { this.previewer.start(msg, this.fxEnv.panEven === true); this.reportNeed(); }
    else if (msg.type === MSG_PREVIEW_STOP) this.previewer.stop();
    this.reportNeed();
  }

  /**
   * The bank forgets a sound. Tracks that still use it ask for it again (notes playing it play on).
   * @param {any} key
   * @returns {void}
   */
  forgetSound(key) {
    if (typeof key !== 'string') return;
    this.bank.forget(key);
    for (const entry of this.list) {
      if (entry.strip.dying) continue;
      const track = this.song.tracks[entry.id];
      if (track && (entry.kind === 'sampler' || entry.kind === 'drums')) entry.inst.load(track, false);
    }
  }

  /**
   * Things done at a set time (offline renders): the same as the page's messages.
   * @param {TimedEvent} e
   * @returns {void}
   */
  runEvent(e) {
    if (e.type === 'noteOn') this.noteOn(e.trackId || '', e.pitch || 60, e.vel === undefined ? 0.8 : e.vel, e.tag, e.heard);
    else if (e.type === 'noteOff') this.noteOff(e.trackId || '', e.pitch || 60, e.tag, e.heard);
    else if (e.type === 'bend') this.live(MSG_BEND, e.trackId || '', e.value);
    else if (e.type === 'modWheel') this.live(MSG_MOD_WHEEL, e.trackId || '', e.value);
    else if (e.type === 'click') this.clickOn = e.on === true;
    else if (e.type === 'countIn') this.armCountIn(e.beats);
    else if (e.type === 'allOff') this.allOff();
    else if (e.type === 'edit') this.edit(e.edit);
    else if (e.type === 'session') this.sessionOp(e.op);
    else if (e.type === 'sessionAll') this.replaceSession(e.session, e.position);
  }

  /**
   * A session op (play, stop, pick, seek, loopSet): kept in the session, then the sequencer acts.
   * @param {any} op
   * @returns {void}
   */
  sessionOp(op) {
    if (!op || typeof op !== 'object') return;
    // A count-in under way ends with a stop or another play (other ops only change what the held
    // play finds when it starts). A count-in asked for is used by the next play only.
    if (this.countHeld && (op.op === 'stop' || op.op === 'play')) this.countHeld = null;
    const beats = op.op === 'play' && this.countArm > 0 && this.frames - this.countArmFrame <= this.countWait ? this.countArm : 0;
    if (op.op === 'play') this.countArm = 0;
    if (!applySession(this.session, op)) return;
    // A play from somewhere, or a jump: every automated control takes the line's value there.
    if (op.op === 'play' || op.op === 'seek') this.autoFresh();
    if (beats > 0 && !this.seqer.playing) { this.startCountIn(op, beats); return; }
    this.seqer.onSession(op, this.session, this.entries, this.song);
  }

  /**
   * A count-in is asked for the next play (item 57 C).
   * @param {any} beats
   * @returns {void}
   */
  armCountIn(beats) {
    this.countArm = Math.max(0, Math.min(16, Math.round(Number(beats) || 0)));
    this.countArmFrame = this.frames;
  }

  /**
   * Holds a play back for a count-in: the clicks are laid out so that the music starts on a block
   * boundary exactly one beat after the last click (the first click lands a little after now).
   * @param {any} op       the play op (already in the session)
   * @param {number} beats
   * @returns {void}
   */
  startCountIn(op, beats) {
    const spb = (sampleRate * 60) / Math.max(1, this.song.bpm);
    const total = beats * spb;
    const blocks = Math.ceil(total / 128) * 128;
    this.countHeld = { op: 'play', mode: op.mode === 'song' ? 'song' : 'pattern', fromStep: Number(op.fromStep) || 0 };
    this.countEnd = this.frames + blocks;
    this.countBeat = spb;
    this.countSps = BEAT_STEPS / spb;
    this.countBeats = beats;
    this.countNext = 0;
    this.countFirst = this.frames + (blocks - total);
  }

  /**
   * The count-in's clicks that fall in the block starting at `frame`, and the held play once its
   * frame has come (before the sequencer runs, so the music starts on that very sample).
   * @param {number} frame
   * @param {number} frames
   * @returns {void}
   */
  countInBlock(frame, frames) {
    if (!this.countHeld) return;
    if (frame >= this.countEnd) {
      const held = this.countHeld;
      this.countHeld = null;
      this.seqer.onSession(held, { mode: held.mode, fromStep: held.fromStep }, this.entries, this.song);
      return;
    }
    while (this.countNext < this.countBeats) {
      const at = this.countFirst + this.countNext * this.countBeat;
      if (at >= frame + frames) break;
      this.click.trigger(Math.max(0, at - frame), this.countNext % (BAR_STEPS / BEAT_STEPS) === 0);
      this.countNext++;
    }
  }

  /**
   * The metronome's beats inside the music of the block the sequencer just worked out: every beat
   * of the song (in pattern mode counted from the pattern's own start), the first of a bar marked.
   * @returns {void}
   */
  metronomeBlock() {
    const q = this.seqer;
    if (!this.clickOn || !q.playing || !(q.sps > 0)) return;
    const base = q.mode === 'pattern' && q.pat !== '' ? q.patAt : 0;
    // Item 109: the stretch the song went round in (the loop region, or the whole song).
    if (q.wrapAt >= 0 && q.loopB > q.loopA) {
      this.beatsIn(q.blockStep, q.loopB, 0, base);
      this.beatsIn(q.loopA, q.pos, q.wrapAt, base);
    } else this.beatsIn(q.blockStep, q.pos, 0, base);
  }

  /**
   * Clicks for the beats in [a, b) of the song, a stretch that starts at sample `off` of the block.
   * @param {number} a
   * @param {number} b
   * @param {number} off
   * @param {number} base   the step the bars count from
   * @returns {void}
   */
  beatsIn(a, b, off, base) {
    const sps = this.seqer.sps;
    // Half open: a beat exactly on b belongs to the next stretch, which starts at this same b.
    let k = Math.ceil((a - base) / BEAT_STEPS);
    for (let p = base + k * BEAT_STEPS; p < b; k++, p = base + k * BEAT_STEPS) {
      this.click.trigger(off + (p - a) / sps, ((k % 4) + 4) % 4 === 0);
    }
  }

  /**
   * Where the music a player hears was at the frame `heard` (item 57 A): the song position (steps)
   * at the end of the block worked out last (the start of the next), moved back by the samples
   * since then. During a count-in it
   * counts towards the start (the start minus the steps still to come). NaN while nothing plays.
   * @param {any} heard
   * @returns {number}
   */
  positionHeard(heard) {
    const q = this.seqer;
    const sps = ((Math.max(1, this.song.bpm) / 60) * BEAT_STEPS) / sampleRate;
    let now = NaN;
    if (this.countHeld) now = this.countHeld.fromStep - (this.countEnd - this.seqEndFrame) * sps;
    else if (q.playing) {
      now = q.pos;
      // The song goes round (its loop region, or the whole song: item 109) at the start of the next block.
      if (q.mode === 'song' && q.loopB > q.loopA && now >= q.loopB) now = q.loopA + (now - q.loopB);
    }
    if (!Number.isFinite(now)) return NaN;
    // `heard` is a frame of the audio context's clock; this.frames counts from this thread's start.
    const back = typeof heard === 'number' && Number.isFinite(heard) ? this.seqEndFrame + this.ctxFrame0 - heard : -1;
    return back >= 0 && back <= this.noteBack ? now - back * sps : now;
  }

  /**
   * Answers a tagged live note: where it was played (MSG_NOTE_AT).
   * @param {any} tag
   * @param {boolean} on
   * @param {any} heard
   * @returns {void}
   */
  noteAt(tag, on, heard) {
    if (typeof tag !== 'number' || !Number.isFinite(tag)) return;
    const step = this.positionHeard(heard);
    const playing = Number.isFinite(step);
    this.port.postMessage({ type: MSG_NOTE_AT, tag, on, step: playing ? step : 0, playing });
  }

  /**
   * A live controller of one instrument (pitch bend, the mod wheel; item 57 B): a synth plays it,
   * the other kinds ignore it.
   * @param {string} type   MSG_BEND or MSG_MOD_WHEEL
   * @param {any} trackId
   * @param {any} value
   * @returns {void}
   */
  live(type, trackId, value) {
    const entry = typeof trackId === 'string' ? this.entries.get(trackId) : undefined;
    if (!entry || !(entry.inst instanceof SynthTrack)) return;
    const v = Number(value);
    if (!Number.isFinite(v)) return;
    if (type === MSG_BEND) entry.inst.setBend(Math.max(-1, Math.min(1, v)));
    else entry.inst.setModWheel(Math.max(0, Math.min(1, v)));
  }

  /**
   * A whole session at once (late join, a resend), with where to play from if it is playing.
   * @param {any} session
   * @param {number} [position]
   * @returns {void}
   */
  replaceSession(session, position) {
    if (!session || typeof session !== 'object') return;
    const fresh = createSession();
    // Take only the known fields, each checked, so a bad message cannot break the sequencer.
    if (typeof session.playing === 'boolean') fresh.playing = session.playing;
    if (session.mode === 'pattern' || session.mode === 'song') fresh.mode = session.mode;
    if (Number.isFinite(session.fromStep)) fresh.fromStep = Math.max(0, session.fromStep);
    if (session.loop && typeof session.loop === 'object') fresh.loop = session.loop;
    if (typeof session.patternId === 'string' && Number.isFinite(session.patternAt)) {
      fresh.patternId = session.patternId;
      fresh.patternAt = Math.max(0, session.patternAt);
    }
    this.session = fresh;
    this.countHeld = null;
    this.countArm = 0;
    this.autoFresh();
    this.seqer.replaceSession(fresh, position, this.entries, this.song);
  }

  /** Asks the page for wavetables some track wants. @returns {void} */
  reportNeed() {
    if (this.bank.need.length > 0) {
      this.port.postMessage({ type: MSG_NEED_SOUNDS, keys: this.bank.need.slice() });
      this.bank.need.length = 0;
    }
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
    for (const entry of this.list) if (entry.inst instanceof SynthTrack) entry.inst.checkTables();
    this.previewer.tableArrived();
  }

  /**
   * @param {string} trackId
   * @param {number} pitch
   * @param {number} vel
   * @param {number} [tag]     answer with where it was played (item 57 A)
   * @param {number} [heard]   the frame the player was hearing when the key went down
   * @returns {void}
   */
  noteOn(trackId, pitch, vel, tag, heard) {
    if (tag !== undefined) this.noteAt(tag, true, heard);
    const entry = this.entries.get(trackId);
    if (!entry || entry.strip.dying) return;
    const p = Math.max(0, Math.min(127, Math.round(Number(pitch) || 0)));
    const v = Math.max(0, Math.min(1, Number.isFinite(vel) ? vel : 0.8));
    // Item 69: with the arp on, the key goes to the arp (played from the start of the next block);
    // with it off, straight to the instrument as before, and the arp only counts it as held.
    if (this.arpPlays(entry)) { entry.arp.queue(true, p, v); return; }
    entry.inst.noteOn(p, v);
    if (entry.kind !== 'drums') entry.arp.hold(p, v, 0, 1, FROM_LIVE);
  }

  /**
   * Is this track's arpeggiator on (a synth or sampler whose arp Direction is not Off)?
   * @param {TrackEntry} entry
   * @returns {boolean}
   */
  arpPlays(entry) {
    const track = this.song.tracks[entry.id];
    return !!track && arpOn(track) && !entry.strip.dying;
  }

  /**
   * @param {string} trackId
   * @param {number} pitch
   * @param {number} [tag]     answer with where it was let go (item 57 A)
   * @param {number} [heard]
   * @returns {void}
   */
  noteOff(trackId, pitch, tag, heard) {
    if (tag !== undefined) this.noteAt(tag, false, heard);
    const entry = this.entries.get(trackId);
    if (!entry) return;
    const p = Math.max(0, Math.min(127, Math.round(Number(pitch) || 0)));
    if (this.arpPlays(entry)) { entry.arp.queue(false, p, 0); return; }
    entry.inst.noteOff(p);
    if (entry.kind !== 'drums') entry.arp.release(p, FROM_LIVE);
  }

  /**
   * The panic: every sounding note of every track (sequenced, live, drums) fades out over a few ms,
   * and every list of held notes is emptied (the sequencer's, and the mono and legato key lists).
   * Reverb and delay tails ring out as usual. If the room is still playing, the next notes still come.
   * @returns {void}
   */
  allOff() {
    for (const entry of this.list) {
      entry.inst.allOff();
      entry.seq.hCount = 0;
      entry.seq.cut = false;
      entry.seq.catchFrom = NaN;
      entry.seq.events.count = 0;
      entry.seq.events.next = 0;
      entry.arp.clear();
    }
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
    if (this.afterEdit(edit)) {
      // Tracks came or went somewhere in it: bring the whole list in line once.
      this.syncTracks(false);
    }
    // A control automation holds that the edit changed (a player turned it by hand): the hand wins.
    this.autoManual();
    if (touchesAuto(edit)) this.autoBuild();
  }

  // ---------------------------------------------------------------- automation (song format 10)

  /**
   * Works out the automation lines again (clips, points or blocks changed, a new song). A control
   * that keeps a line keeps its state; one that lost every block gets its own value back.
   * @returns {void}
   */
  autoBuild() {
    const lines = autoLines(this.song);
    /** @type {Map<string, AutoState>} */
    const old = new Map();
    for (const st of this.autoList) old.set(st.line.key, st);
    /** @type {AutoState[]} */
    const list = [];
    for (const line of lines) {
      let st = old.get(line.key);
      if (st) { old.delete(line.key); st.line = line; st.fresh = true; }
      else {
        const t = line.target;
        st = { line, on: false, base: NaN, wrote: NaN, want: NaN, fresh: true, out: { kind: t.kind, id: t.id, sub: t.sub, param: t.param, value: 0 } };
      }
      list.push(st);
    }
    for (const st of old.values()) if (st.on) { this.autoWrite(st, st.base); st.on = false; }
    this.autoList = list;
  }

  /** Every automated control takes the line's value at the next block (a play, a jump). @returns {void} */
  autoFresh() {
    for (let i = 0; i < this.autoList.length; i++) this.autoList[i].fresh = true;
  }

  /**
   * After a real edit: a control whose value is no longer the one automation wrote was changed by
   * hand (or its instrument or effect went away). The hand's value stands until the line moves.
   * @returns {void}
   */
  autoManual() {
    for (let i = 0; i < this.autoList.length; i++) {
      const st = this.autoList[i];
      if (!st.on) continue;
      const cur = autoSongValue(this.song, st.line.target);
      if (cur !== st.wrote) { st.on = false; st.base = cur; }
    }
  }

  /**
   * Puts every automated control where its line is at a song step (once per 128-sample block, before
   * the instruments). Writes only what changed.
   * @param {number} step
   * @returns {void}
   */
  autoBlock(step) {
    const list = this.autoList;
    for (let i = 0; i < list.length; i++) {
      const st = list[i];
      const w = autoValueAt(st.line, step);
      if (Number.isNaN(w)) {
        // Before the first block: the control's own value.
        if (st.fresh || !Number.isNaN(st.want)) {
          st.fresh = false;
          st.want = NaN;
          if (st.on) { this.autoWrite(st, st.base); st.on = false; }
        }
        continue;
      }
      if (!st.fresh && w === st.want) continue;
      st.fresh = false;
      st.want = w;
      const travel = autoTravel(this.song, this.defs, st.line.target);
      if (!travel) continue;
      if (!st.on) {
        const cur = autoSongValue(this.song, st.line.target);
        if (Number.isNaN(cur)) continue;
        st.base = cur;
        st.on = true;
      }
      const v = autoReal(w, travel);
      this.autoWrite(st, v);
      st.wrote = autoSongValue(this.song, st.line.target);
    }
  }

  /**
   * Writes a value into this thread's copy of the song and hands it to what makes the sound, the
   * way the matching edit would (afterEdit). Nothing is made new here.
   * @param {AutoState} st
   * @param {number} v   real units
   * @returns {void}
   */
  autoWrite(st, v) {
    if (Number.isNaN(v)) return;
    const t = st.line.target;
    const song = this.song;
    if (t.kind === 'param' || t.kind === 'track') {
      const track = Object.prototype.hasOwnProperty.call(song.tracks, t.id) ? song.tracks[t.id] : null;
      if (!track) return;
      const entry = this.entries.get(t.id);
      if (t.kind === 'param') {
        track.params[t.param] = v;
        if (entry) entry.inst.setParam(t.param, v);
      } else {
        /** @type {any} */ (track)[t.param] = v;
        if (entry) entry.strip.set(track, this.anySolo(), false, false, this.heldBySolo(entry.mixer));
      }
      return;
    }
    if (t.kind === 'mix') {
      const k = Number(t.id);
      const mt = Array.isArray(song.mixer) ? song.mixer[k] : null;
      if (!mt) return;
      /** @type {any} */ (mt)[t.param] = v;
      if (k === 0) this.master.setLevels(mt.volume, mt.pan, mt.mute);
      else if (k < this.buses.length) /** @type {MixBus} */ (this.buses[k]).set(mt, /** @type {any} */ (NO_FX), false, false);
      return;
    }
    const fx = autoEffect(song, t);
    if (!fx || !fx.params) return;
    fx.params[t.param] = v;
    const link = typeof fx.link === 'string' ? fx.link : '';
    if (t.kind === 'fx') {
      const entry = this.entries.get(t.id);
      if (entry) entry.strip.chain.setParams(fx.id, fx.params, link);
    } else {
      const k = this.slotOf(fx.id);
      if (k === 0) this.master.chain.setParams(fx.id, fx.params, link);
      else if (k > 0 && k < this.buses.length) /** @type {MixBus} */ (this.buses[k]).strip.chain.setParams(fx.id, fx.params, link);
    }
  }

  /**
   * The master stage from the song's mixer track 0 (its fader, pan, mute and slots).
   * @returns {void}
   */
  masterSet() {
    const mt = Array.isArray(this.song.mixer) ? this.song.mixer[0] : null;
    if (!mt) { this.master.set(1, []); this.master.setLimiter(true, undefined); return; }
    this.master.set(mt.volume, slotEffects(mt), mt.pan, mt.mute);
    // The safety limiter's switch and ceiling (item 62): left out of the song = on, today's ceiling.
    this.master.setLimiter(mt.limiter, mt.ceiling);
  }

  /**
   * Every numbered mixer track from the song (fader, pan, mute, solo, and the slots when asked).
   * @param {boolean} snap
   * @param {boolean} reload  also reload the slots
   * @returns {void}
   */
  mixersSet(snap, reload) {
    const mixer = Array.isArray(this.song.mixer) ? this.song.mixer : [];
    for (let k = 1; k < this.buses.length; k++) {
      const bus = /** @type {MixBus} */ (this.buses[k]);
      const mt = mixer[k];
      if (mt) bus.set(mt, reload ? slotEffects(mt) : [], snap, reload);
      else bus.set({ name: '', color: -1, volume: 0, pan: 0, mute: true, solo: false, slots: [], routes: [] }, [], snap, true);
    }
    this.routesSet(snap);
  }

  /**
   * Every numbered mixer track's routes from the song, with the mixer solo applied to them, and the
   * order the mixer tracks are mixed in. Worked out when routes or solos change, never per block.
   * @param {boolean} snap   no gliding (the start, a new song)
   * @returns {void}
   */
  routesSet(snap) {
    const song = this.song;
    this.paths = soloPaths(song);
    const paths = this.paths;
    const count = this.buses.length;
    for (let k = 1; k < count; k++) {
      const routes = mixerRoutes(song, k).filter((r) => r.to >= 0 && r.to < count && r.to !== k);
      const open = routes.map((r) => routeOpen(paths, k, r.to));
      /** @type {MixBus} */ (this.buses[k]).setRoutes(routes, open, snap);
    }
    this.reorder = false;
    // The order of mixing follows every route the sound thread still plays, fading-out ones too.
    let order = this.orderOf((r) => true);
    if (order === null) {
      // A route was turned round (1 into 2 taken out, 2 into 1 made) while the old way still fades
      // out: the new routes that would close the circle wait, silent, until it has faded; then the
      // order is worked out again (see process) and they fade in.
      order = this.orderOf((r) => r.dying || r.gain !== 0);
      if (order !== null) {
        const place = this.placesOf(order);
        for (let k = 1; k < count; k++) {
          for (const r of /** @type {MixBus} */ (this.buses[k]).routes) {
            if (!r.dying && r.gain === 0 && r.to >= 1 && place[r.to] <= place[k]) { r.held = true; r.goal = 0; }
          }
        }
        this.reorder = true;
      } else {
        // Never expected: the song's own routes have no loop. Follow them and drop what fades the other way.
        order = mixerOrder(song).filter((k) => k >= 1 && k < count);
        const place = this.placesOf(order);
        for (let k = 1; k < count; k++) /** @type {MixBus} */ (this.buses[k]).dropBackward(place);
      }
    }
    this.order = order;
  }

  /**
   * The numbered mixer tracks in an order where each comes after every track routed into it, over
   * the sound thread's routes that `use` picks (lowest number first where it does not matter), or
   * null when those routes go round in a circle.
   * @param {(r: import('../dsp/mixer.js').BusRoute) => boolean} use
   * @returns {number[]|null}
   */
  orderOf(use) {
    const count = this.buses.length;
    /** @type {number[]} */
    const waiting = [];
    for (let k = 0; k < count; k++) waiting.push(0);
    for (let k = 1; k < count; k++) {
      for (const r of /** @type {MixBus} */ (this.buses[k]).routes) if (r.to >= 1 && r.to < count && use(r)) waiting[r.to] += 1;
    }
    /** @type {number[]} */
    const order = [];
    /** @type {boolean[]} */
    const done = [];
    for (let k = 0; k < count; k++) done.push(false);
    while (order.length < count - 1) {
      let next = -1;
      for (let k = 1; k < count; k++) if (!done[k] && waiting[k] === 0) { next = k; break; }
      if (next < 0) return null;
      done[next] = true;
      order.push(next);
      for (const r of /** @type {MixBus} */ (this.buses[next]).routes) if (r.to >= 1 && r.to < count && use(r)) waiting[r.to] -= 1;
    }
    return order;
  }

  /**
   * By mixer number, its place in an order of mixing (1 = first; 0 for the master).
   * @param {number[]} order
   * @returns {number[]}
   */
  placesOf(order) {
    /** @type {number[]} */
    const place = [];
    for (let k = 0; k < this.buses.length; k++) place.push(0);
    order.forEach((k, i) => { place[k] = i + 1; });
    return place;
  }

  /**
   * True while some mixer track still has a route fading out.
   * @returns {boolean}
   */
  anyRouteDying() {
    for (let k = 1; k < this.buses.length; k++) {
      for (const r of /** @type {MixBus} */ (this.buses[k]).routes) if (r.dying) return true;
    }
    return false;
  }

  /**
   * True when a mixer solo holds back an instrument that plays into mixer track `k` (it is heard
   * only when k is soloed or feeds a soloed track; straight into the master it is held while any
   * mixer track is soloed).
   * @param {number} k
   * @returns {boolean}
   */
  heldBySolo(k) {
    return !soloLetsIn(this.paths, k);
  }

  /**
   * The slots of one mixer track (0 = the master) read again from the song.
   * @param {number} k
   * @returns {void}
   */
  mixerSlotsSet(k) {
    if (k === 0) { this.masterSet(); return; }
    const bus = k >= 1 && k < this.buses.length ? this.buses[k] : null;
    const mt = Array.isArray(this.song.mixer) ? this.song.mixer[k] : null;
    if (bus && mt) bus.strip.chain.load(slotEffects(mt));
  }

  /**
   * The mixer track an instrument plays into, as this sound thread has it (0 when the number
   * points nowhere).
   * @param {Track} track
   * @returns {number}
   */
  mixerOf(track) {
    const k = track && typeof track.mixer === 'number' ? track.mixer : 0;
    return k >= 1 && k < this.buses.length ? k : 0;
  }

  /**
   * Brings the sound in line with one edit that has already been applied to the song. A batch is
   * handled edit by edit, so a batch of note moves (dragging notes) costs nothing here, and a batch
   * that changes one track's knobs only touches that track.
   * @param {any} edit
   * @returns {boolean} true when tracks were added, removed or moved (the caller resyncs the list)
   */
  afterEdit(edit) {
    if (!edit || typeof edit.op !== 'string') return false;
    const song = this.song;
    const op = edit.op;
    if (op === 'batch') {
      let resync = false;
      if (Array.isArray(edit.edits)) for (const e of edit.edits) if (this.afterEdit(e)) resync = true;
      return resync;
    }
    if (op === 'trackAdd' || op === 'trackRemove' || op === 'trackRestore' || op === 'trackMove') return true;
    // Notes, patterns and placements are read live by the sequencer.
    if (NOTE_OPS.has(op)) return false;
    const track = typeof edit.trackId === 'string' ? song.tracks[edit.trackId] : undefined;
    const entry = typeof edit.trackId === 'string' ? this.entries.get(edit.trackId) : undefined;
    const synth = entry && entry.inst instanceof SynthTrack ? entry.inst : null;
    if (op === 'paramSet') {
      // The fast path for a knob turn: one number, read back from the song (already clamped).
      if (entry && track) entry.inst.setParam(edit.param, track.params[edit.param]);
    } else if (op === 'trackSet') {
      // Volume, pan, mute, solo: levels only (a solo touches every track's level). The mixer
      // track it plays into: from the next small block on its sound goes there.
      if (edit.key === 'mixer' && entry && track) entry.mixer = this.mixerOf(track);
      // A sampler's sound: new notes play the new one (and it is asked for if the bank lacks it).
      if (edit.key === 'sound') { if (entry && track && entry.kind === 'sampler') entry.inst.load(track, false); return false; }
      this.updateStrips(false);
    } else if (op === 'songSet') {
      this.shared.bpm = song.bpm;
      if (edit.key === 'panLaw') this.lawSet();
    } else if (op === 'mixSet') {
      // A fader, pan, mute or solo of a mixer track (a solo opens and closes routes and holds back
      // the instruments whose sound does not pass through a soloed track).
      if (edit.mixer === 0) this.masterSet();
      else this.mixersSet(false, false);
      if (edit.key === 'solo') this.updateStrips(false);
    } else if (op === 'mixRouteSet' || op === 'mixRouteRemove' || op === 'mixRouteOnly') {
      // Where a mixer track goes (song format 8): new routes fade in, gone ones fade out, and the
      // solo state follows the new routes.
      this.routesSet(false);
      if (this.paths.any) this.updateStrips(false);
    } else if (op === 'mixFxPut' || op === 'mixFxRemove' || op === 'mixFxMove') {
      this.mixerSlotsSet(Math.round(edit.mixer));
      if (op === 'mixFxMove' && edit.toMixer !== undefined && edit.toMixer !== edit.mixer) this.mixerSlotsSet(Math.round(edit.toMixer));
      this.meterFxDirty = true;
    } else if (op === 'mixFxSet' || op === 'mixFxParam') {
      const at = this.slotOf(edit.fxId);
      if (at >= 0) this.mixerSlotsSet(at);
    } else if (op === 'patchLoad' || op === 'padSound') {
      if (entry && track) entry.inst.load(track, false);
    } else if (op === 'modAdd' || op === 'modRemove' || op === 'modSet') {
      if (synth && track) synth.setMods(track.mods);
    } else if (op === 'lfoSet') {
      if (synth && track) synth.setLfo(Math.round(edit.index), track.lfos[Math.round(edit.index)]);
    } else if (op === 'curveSet') {
      if (synth && track && track.curves) synth.setCurve(Math.round(edit.index), track.curves[Math.round(edit.index)]);
    } else if (op === 'fxAdd' || op === 'fxRemove' || op === 'fxMove' || op === 'fxSet') {
      if (entry && track) entry.strip.chain.load(track.effects);
      if (op === 'fxAdd' || op === 'fxRemove') this.meterFxDirty = true;
    }
    return false;
  }

  /**
   * The mixer track whose slots hold this effect id, or -1.
   * @param {any} fxId
   * @returns {number}
   */
  slotOf(fxId) {
    const mixer = Array.isArray(this.song.mixer) ? this.song.mixer : [];
    for (let k = 0; k < mixer.length; k++) {
      for (const fx of mixer[k].slots) if (fx && fx.id === fxId) return k;
    }
    return -1;
  }

  /**
   * @param {Song} song
   * @returns {void}
   */
  replaceSong(song) {
    if (!song || typeof song !== 'object' || !song.tracks) return;
    this.song = song;
    this.shared.bpm = song.bpm;
    this.fxEnv.panEven = panIsEven(song);
    this.masterSet();
    this.mixersSet(false, true);
    this.seqer.flush = true;
    this.syncTracks(false);
    this.meterFxDirty = true;
    // A whole new song: its own values stand until its automation moves them.
    this.autoList = [];
    this.autoBuild();
  }

  /**
   * The song's pan law changed (song format 9): every pan of the mixer and of the instruments' own
   * notes turns by the new one from now on (the levels glide there, so nothing clicks).
   * @returns {void}
   */
  lawSet() {
    this.fxEnv.panEven = panIsEven(this.song);
    for (const entry of this.list) entry.inst.panEven = this.fxEnv.panEven === true;
    this.masterSet();
    this.mixersSet(false, false);
    this.updateStrips(false);
  }

  /** @returns {boolean} */
  anySolo() {
    for (const id of this.song.trackOrder) if (this.song.tracks[id] && this.song.tracks[id].solo) return true;
    return false;
  }

  /**
   * Volume, pan, mute and solo of every track (and their effects too, when asked), from the song.
   * @param {boolean} effects
   * @returns {void}
   */
  updateStrips(effects) {
    const solo = this.anySolo();
    for (const id of this.song.trackOrder) {
      const entry = this.entries.get(id);
      if (entry) entry.strip.set(this.song.tracks[id], solo, false, effects, this.heldBySolo(entry.mixer));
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
    const sq = this.numbers.seq;
    /** @type {TrackEntry[]} */
    const list = [];
    /** @type {Set<string>} */
    const seen = new Set();
    for (const id of song.trackOrder) {
      const track = song.tracks[id];
      if (!track || (track.kind !== 'synth' && track.kind !== 'drums' && track.kind !== 'sampler')) continue;
      seen.add(id);
      let entry = this.entries.get(id);
      if (!entry || entry.strip.dying || entry.kind !== track.kind) {
        const inst = /** @type {SynthTrack|SamplerTrack|DrumTrack} */ (this.instFor(track.kind, id));
        const seqTrack = new SeqTrack(sq.maxEvents, sq.maxHeld);
        entry = {
          id, kind: track.kind, inst,
          strip: new TrackStrip(this.fxEnv, this.numbers.trackFadeMs),
          seq: seqTrack,
          arp: new Arp(sampleRate, sq.maxEvents, id),
          play: seqTrack.events,
          mixer: this.mixerOf(track),
          level: 0, levelNow: 0, dc: new Float64Array(4),
        };
        this.entries.set(id, entry);
        entry.inst.panEven = this.fxEnv.panEven === true;
        entry.inst.load(track, true);
        entry.strip.set(track, solo, true, true, this.heldBySolo(entry.mixer));
        this.seqer.addTrack(entry, this.session);
      } else {
        entry.mixer = this.mixerOf(track);
        entry.inst.panEven = this.fxEnv.panEven === true;
        entry.inst.load(track, snap);
        entry.strip.set(track, solo, snap, true, this.heldBySolo(entry.mixer));
      }
      list.push(entry);
    }
    for (const entry of this.list) {
      if (seen.has(entry.id) && this.entries.get(entry.id) === entry) continue;
      if (entry.strip.gone()) continue;
      // Gone from the song: fade out, then drop.
      entry.strip.dying = true;
      entry.strip.goal = 0;
      entry.inst.allOff();
      entry.seq.hCount = 0;
      entry.arp.clear();
      if (this.entries.get(entry.id) === entry) this.entries.delete(entry.id);
      list.push(entry);
    }
    this.list = list;
    // The meter's per-track objects are made again only now, when the track list changes.
    this.meterTracksDirty = true;
    this.meterFxDirty = true;
  }

  /**
   * A new instrument of a kind (a track of the song, or a browser preview).
   * @param {string} kind   'synth', 'sampler' or 'drums'
   * @param {string} id
   * @returns {SynthTrack|SamplerTrack|DrumTrack|null}   null for another kind
   */
  instFor(kind, id) {
    if (kind === 'synth') return new SynthTrack(id, this.shared, this.map, this.S);
    if (kind === 'sampler') return new SamplerTrack(id, sampleRate, this.numbers, this.defs, this.bank, this.shared, this.block);
    if (kind === 'drums') return new DrumTrack(id, sampleRate, this.numbers, this.defs.drums, this.block, this.bank);
    return null;
  }

  /**
   * Item 69: what each instrument plays this block. A drum kit, and a synth or sampler with its arp
   * Off, play the sequencer's events as they are (the arp only keeps count of the held notes); one
   * with its arp on plays the arp's notes, made from those events and the live keys. Switching the
   * arp on or off hands the held notes over without leaving any stuck.
   * @param {number} frames
   * @returns {void}
   */
  arpBlock(frames) {
    const list = this.list;
    const arpDefs = this.defs.arp || NO_ARP;
    for (let t = 0; t < list.length; t++) {
      const entry = list[t];
      const ev = entry.seq.events;
      if (entry.kind === 'drums') { entry.play = ev; continue; }
      entry.play = arpEvents(entry.arp, ev, this.arpPlays(entry) ? this.song.tracks[entry.id].arp : null, frames, this.seqer.sps, arpDefs);
    }
  }

  /**
   * Makes one small block of one track into trackL / trackR: the instrument in pieces split at
   * the sequencer's events, then its effects.
   * @param {TrackEntry} entry
   * @param {number} at  start of this small block in the 128-sample block
   * @param {number} n
   * @returns {boolean} false when the track was silent and skipped
   */
  makeTrack(entry, at, n) {
    const inst = entry.inst;
    const ev = entry.play;
    const chain = entry.strip.chain;
    const hasEvents = ev.next < ev.count && ev.offset[ev.next] < at + n;
    const synth = inst instanceof SynthTrack;
    const dcQuiet = !synth || (Math.abs(entry.dc[1]) < 1e-7 && Math.abs(entry.dc[3]) < 1e-7);
    if (!hasEvents && inst.activeCount() === 0 && dcQuiet && (chain.empty() || chain.asleep())) {
      // Nothing sounds and nothing starts: keep the knobs gliding, skip the rest. The DC blocker
      // starts clean next time, so nothing leaks out before the next note.
      if (synth) { inst.render(this.trackL, this.trackR, n, 0); entry.dc.fill(0); }
      return false;
    }
    const tL = this.trackL;
    const tR = this.trackR;
    tL.fill(0, 0, n);
    tR.fill(0, 0, n);
    let cur = at;
    while (ev.next < ev.count && ev.offset[ev.next] < at + n) {
      const i = ev.next;
      const o = Math.max(cur, ev.offset[i]);
      if (o > cur) { inst.render(tL, tR, o - cur, cur - at); cur = o; }
      if (ev.on[i]) inst.noteOn(ev.pitch[i], ev.vel[i], ev.pan[i], ev.rel[i], ev.slide[i], ev.semis[i]); else inst.noteOff(ev.pitch[i]);
      ev.next++;
    }
    if (cur < at + n) inst.render(tL, tR, at + n - cur, cur - at);
    // Synth warps and pushed filters can make DC; drum hits are short and are left as they are.
    if (synth) this.dcBlock(entry, tL, tR, n);
    if (!chain.empty()) chain.process(tL, tR, n, this.fxBlock);
    return true;
  }

  /**
   * Takes any DC (a steady offset) out of a track, below about 5 Hz. Some warps (Squeeze, Fold with
   * a bias) and pushed filters make DC, which wastes headroom and thumps when notes start and stop.
   * @param {TrackEntry} entry
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} n
   * @returns {void}
   */
  dcBlock(entry, L, R, n) {
    const r = this.dcCoef;
    const s = entry.dc;
    let xl = s[0], yl = s[1], xr = s[2], yr = s[3];
    for (let i = 0; i < n; i++) {
      const a = L[i], b = R[i];
      yl = a - xl + r * yl; xl = a;
      yr = b - xr + r * yr; xr = b;
      L[i] = yl;
      R[i] = yr;
    }
    s[0] = xl; s[1] = Math.abs(yl) > 1e-20 ? yl : 0; s[2] = xr; s[3] = Math.abs(yr) > 1e-20 ? yr : 0;
  }

  /**
   * @param {Float32Array[][]} inputs
   * @param {Float32Array[][]} outputs
   * @returns {boolean}
   */
  process(inputs, outputs) {
    const t0 = clockMs();
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const L = out[0];
    const R = out.length > 1 ? out[1] : this.spare;
    const frames = L.length;
    // The audio context's clock against ours (for where a live note was heard, item 57 A).
    if (typeof currentFrame === 'number') this.ctxFrame0 = currentFrame - this.frames;
    L.fill(0);
    R.fill(0);
    if (out.length > 2) for (let ch = 2; ch < out.length; ch++) out[ch].fill(0);
    const stemOn = this.stemCount > 0 && out.length > 2;
    const tL = this.trackL;
    const tR = this.trackR;

    // Session ops due in this block (offline renders: play, stop...) come before the sequencer.
    while (this.nextEvent < this.events.length && this.events[this.nextEvent].frame < this.frames + frames
      && (this.events[this.nextEvent].event.type === 'session' || this.events[this.nextEvent].event.type === 'sessionAll')) {
      this.runEvent(this.events[this.nextEvent].event);
      this.nextEvent++;
    }
    // A counted-in play starts on its block (item 57 C), before the sequencer works the block out.
    this.countInBlock(this.frames, frames);
    this.seqer.run(this.song, this.session, this.list, this.entries, frames);
    this.arpBlock(frames);
    this.seqEndFrame = this.frames + frames;
    // Automation follows the song position (Song mode only: clips live on the playlist).
    if (this.autoList.length > 0 && this.seqer.playing && this.seqer.mode === 'song') this.autoBlock(this.seqer.blockStep);
    this.metronomeBlock();
    const ctx = this.fxBlock;
    ctx.bpm = this.song.bpm;
    ctx.stepsPerSample = this.seqer.sps;
    const mctx = this.mixBlock;
    mctx.bpm = ctx.bpm;
    mctx.stepsPerSample = ctx.stepsPerSample;
    const buses = this.buses;

    for (let at = 0; at < frames; at += this.block) {
      const n = Math.min(this.block, frames - at);
      // Other timed events that fall inside this small block start at its beginning.
      while (this.nextEvent < this.events.length && this.events[this.nextEvent].frame < this.frames + at + n) {
        this.runEvent(this.events[this.nextEvent].event);
        this.nextEvent++;
      }
      ctx.beatStep = this.seqer.blockStep + at * this.seqer.sps;
      mctx.beatStep = ctx.beatStep;
      // Item 134: where the song is, for an LFO's Bar lock (SynthShared).
      this.shared.songStep = ctx.beatStep;
      this.shared.sps = this.seqer.sps;
      this.shared.playing = this.seqer.playing;
      for (let k = 1; k < buses.length; k++) /** @type {MixBus} */ (buses[k]).fed = false;
      for (let t = 0; t < this.list.length; t++) {
        const entry = this.list[t];
        const strip = entry.strip;
        entry.levelNow = 0;
        if (strip.gone()) continue;
        const made = this.makeTrack(entry, at, n);
        if (entry.id === this.watched) this.scopeWrite(made, n);
        if (!made) { strip.skip(); continue; }
        let peak = 0;
        for (let i = 0; i < n; i++) {
          const a = tL[i] > 0 ? tL[i] : -tL[i];
          const b = tR[i] > 0 ? tR[i] : -tR[i];
          if (a > peak) peak = a;
          if (b > peak) peak = b;
        }
        entry.levelNow = peak;
        if (entry.mixer === 0) {
          const sc = stemOn ? this.stemTrack.get(entry.id) : undefined;
          if (sc !== undefined) this.stemBefore(L, R, at, n);
          strip.mix(tL, tR, n, L, R, at);
          if (sc !== undefined) this.stemAfter(out, sc, L, R, at, n);
        } else {
          // Into its mixer track's bus (cleared by the first instrument that feeds it).
          const bus = /** @type {MixBus} */ (buses[entry.mixer]);
          bus.feed(n);
          strip.mix(tL, tR, n, bus.busL, bus.busR, 0);
        }
      }
      // The numbered mixer tracks, after every instrument, each after the tracks routed into it:
      // slots, fader, pan, then into the places it is routed to.
      const order = this.order;
      for (let j = 0; j < order.length; j++) {
        const sc = stemOn ? this.stemBus[order[j]] : -1;
        if (sc >= 0) this.stemBefore(L, R, at, n);
        /** @type {MixBus} */ (buses[order[j]]).process(n, L, R, at, mctx, buses);
        if (sc >= 0) this.stemAfter(out, sc, L, R, at, n);
      }
      if (stemOn && this.stemSum >= 0 && this.stemSum + 1 < out.length) {
        out[this.stemSum].set(L.subarray(at, at + n), at);
        out[this.stemSum + 1].set(R.subarray(at, at + n), at);
      }
      // Levels for sidechain pumps: what each track (and mixer track) made in this small block, read in the next.
      for (let t = 0; t < this.list.length; t++) this.list[t].level = this.list[t].levelNow;
      for (let k = 1; k < buses.length; k++) { const b = /** @type {MixBus} */ (buses[k]); b.level = b.levelNow; }
      if (this.previewer.list.length > 0) this.previewer.mix(L, R, at, n);
      this.master.process(L, R, at, n, mctx);
    }
    // This player's click, after the master stage (its effects and limiter never touch it).
    this.click.render(L, R, frames);
    // A route that waited for a turned-round one to fade out may now be mixed in its place.
    if (this.reorder && !this.anyRouteDying()) this.routesSet(false);

    this.frames += frames;
    const took = clockMs() - t0;
    this.busyMs += took;
    this.windowBusy += took;
    this.sinceMeter += frames;
    if (this.sinceMeter >= this.meterFrames) this.sendMeter();
    return true;
  }

  /**
   * Stem renders (batch 6): keeps the master sum of this small block before a tapped place adds to it.
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at
   * @param {number} n
   * @returns {void}
   */
  stemBefore(L, R, at, n) {
    this.stemBeforeL.set(L.subarray(at, at + n));
    this.stemBeforeR.set(R.subarray(at, at + n));
  }

  /**
   * Stem renders: what the tapped place added to the master sum goes into its own channel pair.
   * @param {Float32Array[]} out
   * @param {number} ch   the stem's left channel
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at
   * @param {number} n
   * @returns {void}
   */
  stemAfter(out, ch, L, R, at, n) {
    if (ch + 1 >= out.length) return;
    const oL = out[ch], oR = out[ch + 1], bL = this.stemBeforeL, bR = this.stemBeforeR;
    for (let i = 0; i < n; i++) {
      oL[at + i] += L[at + i] - bL[i];
      oR[at + i] += R[at + i] - bR[i];
    }
  }

  /**
   * Writes how far each compressor, limiter and soft clipper of a chain turned down since the last meter (its smallest
   * gain, 1 = not at all) into `out` by effect id, and starts each one's count again. A Band Squash puts its
   * per-band lift and cut (dB) into the meter's `bands` instead (item 71).
   * @param {import('../dsp/fx/chain.js').EffectChain} chain
   * @param {Object<string, number>} out
   * @returns {void}
   */
  meterGr(chain, out) {
    const slots = chain.slots;
    for (let k = 0; k < slots.length; k++) {
      const slot = slots[k];
      // Band Squash (item 71): per band, the most it lifted and turned down (dB), into `bands`.
      if (slot.type === 'squash' && !slot.removing) { this.meter.bands[slot.id] = slot.proc.readMeter(); continue; }
      if (!GR_TYPES.has(slot.type) || slot.removing) continue;
      out[slot.id] = slot.target > 0 ? slot.proc.lowest : 1;
      slot.proc.lowest = 1;
    }
  }

  /**
   * Adds the small block just made (in trackL / trackR) to the scope's ring; silence when the
   * track was skipped.
   * @param {boolean} made
   * @param {number} n
   * @returns {void}
   */
  scopeWrite(made, n) {
    const ring = this.scopeRing;
    let p = this.scopeAt;
    if (made) {
      const tL = this.trackL, tR = this.trackR;
      for (let i = 0; i < n; i++) { ring[p] = (tL[i] + tR[i]) * 0.5; p = (p + 1) & (SCOPE_SIZE - 1); }
    } else {
      for (let i = 0; i < n; i++) { ring[p] = 0; p = (p + 1) & (SCOPE_SIZE - 1); }
    }
    this.scopeAt = p;
  }

  /** @returns {void} */
  sendMeter() {
    const m = this.meter;
    const audioMs = (this.sinceMeter / sampleRate) * 1000;
    m.master[0] = this.master.peakL;
    m.master[1] = this.master.peakR;
    // The meter object and its parts are reused: posting copies them, so they can be filled again.
    // Only when the track list changed is the per-track object made new (old ids must not linger).
    if (this.meterTracksDirty) { m.tracks = {}; m.tracksL = {}; m.tracksR = {}; this.meterTracksDirty = false; }
    // The same for the compressors' turn-down, made new when an effect came or went.
    if (this.meterFxDirty) { m.gr = {}; m.bands = {}; this.meterFxDirty = false; }
    const tracks = m.tracks;
    const tracksL = m.tracksL;
    const tracksR = m.tracksR;
    let problems = 0;
    let voices = 0;
    for (const entry of this.list) {
      const strip = entry.strip;
      if (!strip.dying) {
        tracks[entry.id] = strip.peak;
        tracksL[entry.id] = strip.peakL;
        tracksR[entry.id] = strip.peakR;
        this.meterGr(strip.chain, m.gr);
      }
      strip.peak = 0;
      strip.peakL = 0;
      strip.peakR = 0;
      problems += entry.inst.problems;
      voices += entry.inst.activeCount();
    }
    this.meterGr(this.master.chain, m.gr);
    // The mixer tracks: their own levels (after the fader and pan) and their compressors.
    m.mixL[0] = this.master.peakL;
    m.mixR[0] = this.master.peakR;
    for (let k = 1; k < this.buses.length; k++) {
      const strip = /** @type {MixBus} */ (this.buses[k]).strip;
      m.mixL[k] = strip.peakL;
      m.mixR[k] = strip.peakR;
      strip.peak = 0;
      strip.peakL = 0;
      strip.peakR = 0;
      this.meterGr(strip.chain, m.gr);
    }
    // Item 116: each open effect window's in and out levels, then their count starts again.
    if (FX_WATCH.size > 0) {
      for (const [id, w] of FX_WATCH) { m.fxv[id] = [w[0], w[1]]; w[0] = 0; w[1] = 0; }
    }
    m.voices = voices;
    m.load = audioMs > 0 ? this.windowBusy / audioMs : 0;
    m.limit = this.master.lowestGain;
    m.busyMs = this.busyMs;
    m.frames = this.frames;
    m.problems = problems;
    // Stopped: the step is where play will start.
    m.step = this.seqer.playing ? this.seqer.pos : this.session.fromStep;
    m.playing = this.seqer.playing;
    m.mode = this.seqer.playing ? this.seqer.mode : this.session.mode;
    m.pattern = this.seqer.picked();
    m.countIn = this.countHeld ? Math.max(0, (this.countEnd - this.frames) * this.countSps) : 0;
    // The controls automation holds now, with their values (the knobs on screen follow them).
    const autoOut = this.autoOut;
    autoOut.length = 0;
    for (let i = 0; i < this.autoList.length; i++) {
      const st = this.autoList[i];
      if (!st.on) continue;
      st.out.value = st.wrote;
      autoOut.push(st.out);
    }
    m.clicks = this.click.started;
    m.previews = this.previewer.count;
    m.previewPeak = this.previewer.peak;
    this.previewer.peak = 0;
    const sources = this.meterSources;
    sources.length = 0;
    const watched = this.watched ? this.entries.get(this.watched) : undefined;
    if (watched && watched.inst instanceof SynthTrack) {
      const v = watched.inst.newestVoice();
      if (v) for (let i = 0; i < v.src.length; i++) sources[i] = v.src[i];
    }
    m.sources = sources;
    // A watched sampler: where each of its notes is reading its sound (only read, never changed).
    const reads = this.meterReads;
    reads.length = 0;
    if (watched && watched.inst instanceof SamplerTrack) watched.inst.readPlaces(reads);
    m.reads = reads;
    // The scope's samples, oldest first (posting copies them, so the array is reused).
    if (watched) {
      const ring = this.scopeRing;
      const out = this.scopeOut;
      const at = this.scopeAt;
      for (let i = 0; i < SCOPE_SIZE; i++) out[i] = ring[(at + i) & (SCOPE_SIZE - 1)];
      m.scope = out;
    } else m.scope = this.scopeNone;
    this.port.postMessage(m);
    this.master.peakL = 0;
    this.master.peakR = 0;
    this.master.lowestGain = 1;
    this.windowBusy = 0;
    this.sinceMeter = 0;
  }
}

registerProcessor(PROCESSOR_NAME, WavehouseProcessor);
