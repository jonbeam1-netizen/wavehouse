// The sampler: one sound of the sound bank (engine/dsp/soundBank.js), shaped by the params of
// data/samplerParams.json and played across the keys. Per voice, per small block:
//   1. the volume envelope (delay, attack, hold, decay, sustain, release, with bends: the same
//      maths as the synth's envelopes), the mod envelope and the LFO move on,
//   2. the pitch (the key from the root key, coarse, fine, the mod envelope and the LFO) says how
//      fast the sound is read; the level of the sound nearest to that speed is read (so pitching up
//      does not fold harsh tones back down), with 4-point interpolation,
//   3. per sample: the play range (start, end, reverse), the loop (forward with a crossfade, or
//      back and forth), and short fades at every edge so nothing clicks: the start of a note, its
//      end point, a loop's jump, a stolen or cut note,
//   4. the filter (the synth's own filter types), then the volume and pan, ramped over the block.
// Everything that makes memory runs in the constructor or in message handlers (load, setParam),
// never in render().
import { makeParamMap, shapeCurve } from './paramMap.js';
import { FilterState, runFilter } from './filter.js';
import { readAt, levelFor } from './soundBank.js';
import { soundKey, panGainLeft, panGainRight } from '../../song/song.js';

/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('./soundBank.js').SoundBank} SoundBank */
/** @typedef {import('./soundBank.js').BankSound} BankSound */
/** @typedef {import('./filter.js').FilterContext} FilterContext */

const ST_IDLE = 0;
const ST_DELAY = 1;
const ST_ATTACK = 2;
const ST_HOLD = 3;
const ST_DECAY = 4;
const ST_SUSTAIN = 5;
const ST_RELEASE = 6;

const LOOP_OFF = 0;
const LOOP_FORWARD = 1;
const LOOP_PINGPONG = 2;

/** A loop shorter than this many samples is played as no loop. */
const MIN_LOOP = 8;

/** The numbers the sampler uses when data/tuning.json leaves them out. */
const FALLBACK = Object.freeze({
  maxVoicesPerTrack: 32, spareVoices: 8, outputDb: -6, edgeMs: 0.5, loopMinXfadeMs: 4, maxStep: 64, normaliseMaxDb: 40,
});

/**
 * An envelope with a delay stage: the synth's envelope maths (engine/dsp/synthVoice.js
 * advanceEnvelopes), worked out once per small block.
 */
class Env {
  constructor() {
    this.stage = ST_IDLE;
    this.t = 0;
    this.lvl = 0;
    this.from = 0;
    /** the note's release time, times the envelope's own (song format 9; 1 = as set) */
    this.relScale = 1;
  }

  /**
   * @param {boolean} delayed
   * @returns {void}
   */
  start(delayed) {
    this.stage = delayed ? ST_DELAY : ST_ATTACK;
    this.t = 0;
    this.lvl = 0;
    this.from = 0;
  }

  /** @returns {void} */
  release() {
    if (this.stage === ST_IDLE || this.stage === ST_RELEASE) return;
    // Let go while still waiting: the note never sounded.
    if (this.stage === ST_DELAY) { this.stage = ST_IDLE; this.lvl = 0; return; }
    this.stage = ST_RELEASE;
    this.from = this.lvl;
    this.t = 0;
  }

  /**
   * Moves the envelope on by n samples.
   * @param {number} n
   * @param {number} perMs   samples in a millisecond
   * @param {Float64Array} B  the track's params
   * @param {Int32Array} s   slots: delay, attack, hold, decay, sustain, release, attack bend, decay bend, release bend
   * @returns {void}
   */
  advance(n, perMs, B, s) {
    let st = this.stage;
    if (st === ST_IDLE) return;
    let t = this.t;
    let lvl = this.lvl;
    if (st === ST_DELAY) {
      const dur = B[s[0]] * perMs;
      t = dur > 1 ? t + n / dur : 1;
      if (t >= 1) { st = ST_ATTACK; t = 0; }
    } else if (st === ST_ATTACK) {
      const dur = B[s[1]] * perMs;
      t = dur > 1 ? t + n / dur : 1;
      if (t >= 1) { lvl = 1; st = ST_HOLD; t = 0; } else {
        const e = Math.pow(2, B[s[6]] * 3);
        lvl = this.from + (1 - this.from) * (e === 1 ? t : Math.pow(t, e));
      }
    } else if (st === ST_HOLD) {
      const dur = B[s[2]] * perMs;
      t = dur > 1 ? t + n / dur : 1;
      lvl = 1;
      if (t >= 1) { st = ST_DECAY; t = 0; }
    } else if (st === ST_DECAY) {
      const sus = B[s[4]];
      const dur = B[s[3]] * perMs;
      t = dur > 1 ? t + n / dur : 1;
      if (t >= 1) { lvl = sus; st = ST_SUSTAIN; t = 0; } else {
        const e = Math.pow(2, B[s[7]] * 3);
        lvl = 1 + (sus - 1) * (e === 1 ? t : Math.pow(t, e));
      }
    } else if (st === ST_SUSTAIN) {
      lvl = B[s[4]];
    } else {
      const dur = B[s[5]] * perMs * this.relScale;
      t = dur > 1 ? t + n / dur : 1;
      if (t >= 1) { lvl = 0; st = ST_IDLE; t = 0; } else {
        const e = Math.pow(2, B[s[8]] * 3);
        lvl = this.from * (1 - (e === 1 ? t : Math.pow(t, e)));
      }
    }
    this.stage = st;
    this.t = t;
    this.lvl = lvl < 0 ? 0 : lvl;
  }
}

/** One note of a sampler. */
class SamplerVoice {
  constructor() {
    this.active = false;
    this.gate = false;
    this.leaving = false;
    this.pitch = 0;
    this.vel = 0;
    this.order = 0;
    /** @type {BankSound|null} the sound this note plays (kept even if the bank forgets it) */
    this.sound = null;
    // The play range and the loop, in samples of the sound, worked out when the note starts.
    // The voice always moves forward through "play space" q from S to E; a reversed note reads
    // the sound at S + E - 1 - q.
    this.S = 0; this.E = 0; this.LS = 0; this.LE = 0; this.X = 0;
    this.loop = LOOP_OFF;
    this.reverse = false;
    this.q = 0;
    this.dir = 1;
    this.ended = false;
    /** output samples since the note started sounding (for the edge fade and Fade in) */
    this.age = 0;
    /** samples since the note started (for the LFO's delay) */
    this.lfoAge = 0;
    this.lfoPhase = 0;
    this.velGain = 1;
    this.gainPrev = 0;
    this.panLPrev = 1;
    this.panRPrev = 1;
    /** the note's own pan, -1..1, added to the pan the envelope and LFO give (song format 9) */
    this.notePan = 0;
    /** a slide (song format 9): semitones still to go to the note's own pitch, and how many go per sample */
    this.slideSt = 0;
    this.slideStep = 0;
    /** a quick fade-out (a stolen, cut or panicked note): 1 down to 0 */
    this.fade = 1;
    this.fadeStep = 0;
    this.amp = new Env();
    this.menv = new Env();
    this.filter = new FilterState();
  }

  /**
   * @param {number} samples
   * @returns {void}
   */
  fadeOut(samples) {
    if (!this.active) return;
    this.leaving = true;
    this.gate = false;
    const step = 1 / Math.max(1, samples);
    if (step > this.fadeStep) this.fadeStep = step;
  }

  /** @returns {void} */
  release() {
    this.gate = false;
    this.amp.release();
    this.menv.release();
  }
}

export class SamplerTrack {
  /**
   * @param {string} id
   * @param {number} sampleRate
   * @param {any} numbers                data/tuning.json "engine"
   * @param {Defs} defs
   * @param {SoundBank} bank
   * @param {{bpm: number, filterContext: FilterContext}} shared   the tempo and the filters' numbers (SynthShared)
   * @param {number} block
   */
  constructor(id, sampleRate, numbers, defs, bank, shared, block) {
    this.id = id;
    this.sr = sampleRate;
    this.numbers = numbers;
    this.sn = Object.assign({}, FALLBACK, numbers.sampler || {});
    this.bank = bank;
    this.shared = shared;
    this.map = makeParamMap(defs.sampler.params);
    this.filterTypes = defs.sampler.filterTypes.slice();
    this.shapes = defs.synth.lfoShapes || [];
    this.syncBeats = numbers.lfoSyncBeats || [1];
    /** @param {string} key @returns {number} */
    const s = (key) => { const i = this.map.index[key]; return i === undefined ? -1 : i; };
    this.P = {
      start: s('play.start'), end: s('play.end'), reverse: s('play.reverse'), fadeIn: s('play.fadeIn'), fadeOut: s('play.fadeOut'),
      gain: s('play.gain'), normalise: s('play.normalise'), oneShot: s('play.oneShot'),
      loop: s('loop.mode'), loopStart: s('loop.start'), loopEnd: s('loop.end'), xfade: s('loop.xfade'),
      root: s('pitch.root'), coarse: s('pitch.coarse'), fine: s('pitch.fine'), keys: s('pitch.keys'),
      menvPitch: s('menv.toPitch'), menvCutoff: s('menv.toCutoff'), menvPan: s('menv.toPan'), menvVol: s('menv.toVolume'),
      lfoShape: s('lfo.shape'), lfoRate: s('lfo.rate'), lfoSync: s('lfo.sync'), lfoBeats: s('lfo.beats'), lfoDelay: s('lfo.delay'), lfoRise: s('lfo.rise'),
      lfoPitch: s('lfo.toPitch'), lfoCutoff: s('lfo.toCutoff'), lfoPan: s('lfo.toPan'), lfoVol: s('lfo.toVolume'),
      filterOn: s('filter.on'), filterType: s('filter.type'), cutoff: s('filter.cutoff'), res: s('filter.res'), drive: s('filter.drive'), key: s('filter.key'),
      voices: s('voice.voices'), cut: s('voice.cut'), velocity: s('voice.velocity'),
    };
    // A slot that is missing from the data reads this spare slot (always 0).
    this.spare = this.map.count;
    this.base = new Float64Array(this.map.count + 1);
    for (const k of Object.keys(this.P)) if (/** @type {any} */ (this.P)[k] < 0) /** @type {any} */ (this.P)[k] = this.spare;
    /** @param {string} g @returns {Int32Array} */
    const env = (g) => Int32Array.from(['delay', 'attack', 'hold', 'decay', 'sustain', 'release', 'attackCurve', 'decayCurve', 'releaseCurve']
      .map((k) => { const i = s(g + '.' + k); return i < 0 ? this.spare : i; }));
    this.ampSlots = env('amp');
    this.menvSlots = env('menv');
    this.lfoTable = new Float32Array((numbers.lfoTableSize || 512) + 1);
    this.lfoShapeNow = -1;
    /** @type {SamplerVoice[]} */
    this.voices = [];
    const pool = this.sn.maxVoicesPerTrack + this.sn.spareVoices;
    for (let i = 0; i < pool; i++) this.voices.push(new SamplerVoice());
    this.vL = new Float32Array(block);
    this.vR = new Float32Array(block);
    this.dryL = new Float32Array(block);
    this.dryR = new Float32Array(block);
    this.g3 = new Float64Array(3);
    this.key = '';
    this.nextOrder = 0;
    /** the song's pan law is the even one (song format 9; the processor sets it) */
    this.panEven = false;
    /** the last key a note started on (a slide starts there), -1 = none yet */
    this.lastPitch = -1;
    this.problems = 0;
    this.stealSamples = ((numbers.stealFadeMs || 6) * sampleRate) / 1000;
    this.panicSamples = ((numbers.panicFadeMs || 30) * sampleRate) / 1000;
  }

  /**
   * Takes over a track from the song: its params and its sound.
   * @param {Track} track
   * @returns {void}
   */
  load(track) {
    for (let i = 0; i < this.map.count; i++) {
      const def = this.map.defs[i];
      const v = track.params ? track.params[def.id] : undefined;
      this.base[i] = typeof v === 'number' && Number.isFinite(v) ? v : def.default;
    }
    this.base[this.spare] = 0;
    this.key = soundKey(track.sound);
    this.bank.want(this.key);
    this.makeLfoTable();
  }

  /**
   * One param changed (a knob turn). Read at the next small block.
   * @param {string} id
   * @param {number} value
   * @returns {void}
   */
  setParam(id, value) {
    const i = this.map.index[id];
    if (i === undefined || !Number.isFinite(value)) return;
    this.base[i] = value;
    if (i === this.P.lfoShape) this.makeLfoTable();
  }

  /** Draws the chosen LFO shape into the lookup table (the synth's maths). @returns {void} */
  makeLfoTable() {
    const index = Math.round(this.base[this.P.lfoShape]);
    if (index === this.lfoShapeNow) return;
    this.lfoShapeNow = index;
    const shape = this.shapes[index];
    const pts = shape && Array.isArray(shape.points) && shape.points.length > 1
      ? shape.points : [{ x: 0, y: 0, curve: 0 }, { x: 0.5, y: 1, curve: 0 }, { x: 1, y: 0, curve: 0 }];
    const table = this.lfoTable;
    const size = table.length - 1;
    let seg = 0;
    for (let j = 0; j <= size; j++) {
      const x = j / size;
      let y;
      if (x <= pts[0].x) y = pts[0].y;
      else {
        while (seg < pts.length - 2 && x > pts[seg + 1].x) seg++;
        const a = pts[seg];
        const b = pts[Math.min(pts.length - 1, seg + 1)];
        const span = b.x - a.x;
        const t = span > 0 ? (x - a.x) / span : 1;
        y = x >= b.x && seg + 1 >= pts.length - 1 ? b.y : a.y + (b.y - a.y) * shapeCurve(t, a.curve || 0);
      }
      table[j] = Number.isFinite(y) ? Math.max(0, Math.min(1, y)) : 0;
    }
  }

  /** @returns {number} notes sounding (fading ones too) */
  activeCount() {
    let c = 0;
    for (const v of this.voices) if (v.active) c++;
    return c;
  }

  /**
   * Where each sounding note is reading its sound right now, as a share of the whole sound (0..1),
   * for the moving lines on the sampler's wave picture (the meter of the watched track, stage 3b).
   * Only reads the voices: it changes nothing that is heard.
   * @param {number[]} out   emptied, then filled; reused by the caller
   * @returns {void}
   */
  readPlaces(out) {
    out.length = 0;
    for (const v of this.voices) {
      if (!v.active || v.ended || !v.sound) continue;
      const F = v.sound.frames;
      if (!(F > 0)) continue;
      const x = v.reverse ? v.S + v.E - 1 - v.q : v.q;
      out.push(x < 0 ? 0 : x > F ? 1 : x / F);
    }
  }

  /**
   * @param {number} pitch
   * @param {number} vel
   * @param {number} [pan]     the note's own pan, -1..1 (song format 9; left out = 0)
   * @param {number} [rel]     its release time, times the envelopes' own (left out = 1)
   * @param {number} [slideMs] its slide (left out or 0 = none): it starts at the pitch of the note
   *                           before it and glides to its own in that time (only while the sampler
   *                           plays keys: with Keys off every note has the same pitch)
   * @returns {void}
   */
  noteOn(pitch, vel, pan, rel, slideMs) {
    const from = this.lastPitch;
    this.lastPitch = pitch;
    const sound = this.bank.get(this.key);
    // A sound that is not in the bank (yet): silence, and the next note after it arrives plays.
    if (!sound) return;
    const B = this.base;
    const P = this.P;
    if (B[P.cut] >= 0.5) {
      for (const v of this.voices) if (v.active && !v.leaving) v.fadeOut(this.stealSamples);
    } else if (B[P.oneShot] < 0.5) {
      // The same key again: the old note fades out quickly (as on the synth).
      for (const v of this.voices) if (v.active && !v.leaving && v.pitch === pitch) v.fadeOut(this.stealSamples);
    }
    const limit = Math.max(1, Math.min(this.sn.maxVoicesPerTrack, Math.round(B[P.voices])));
    let sounding = 0;
    for (const v of this.voices) if (v.active && !v.leaving) sounding++;
    while (sounding >= limit) {
      let oldest = null;
      for (const v of this.voices) if (v.active && !v.leaving && (!oldest || v.order < oldest.order)) oldest = v;
      if (!oldest) break;
      oldest.fadeOut(this.stealSamples);
      sounding--;
    }
    let voice = null;
    for (const v of this.voices) if (!v.active) { voice = v; break; }
    if (!voice) {
      // Every voice busy fading out (very fast playing): the quietest one is reused.
      voice = this.voices[0];
      for (const v of this.voices) if (v.fade < voice.fade) voice = v;
    }
    this.start(voice, pitch, vel, sound);
    if (!voice.active || voice.pitch !== pitch) return;
    const r = rel !== undefined && rel > 0 ? rel : 1;
    voice.amp.relScale = r;
    voice.menv.relScale = r;
    voice.notePan = pan === undefined ? 0 : pan;
    const samples = slideMs !== undefined && slideMs > 0 ? (slideMs * this.sr) / 1000 : 0;
    if (samples >= 16 && from >= 0 && from !== pitch && B[P.keys] >= 0.5) {
      voice.slideSt = from - pitch;
      voice.slideStep = voice.slideSt / samples;
    }
  }

  /**
   * Sets a voice up for one note.
   * @param {SamplerVoice} v
   * @param {number} pitch
   * @param {number} vel
   * @param {BankSound} sound
   * @returns {void}
   */
  start(v, pitch, vel, sound) {
    const B = this.base;
    const P = this.P;
    const F = sound.frames;
    const clamp01 = (/** @type {number} */ x) => (x < 0 ? 0 : x > 1 ? 1 : x);
    const S = Math.floor(clamp01(B[P.start]) * F);
    const E = Math.floor(clamp01(B[P.end]) * F);
    if (E - S < 2) return;
    let mode = Math.round(B[P.loop]);
    let la = clamp01(B[P.loopStart]) * F;
    let lb = clamp01(B[P.loopEnd]) * F;
    if (lb < la) { const t = la; la = lb; lb = t; }
    la = la < S ? S : la > E ? E : la;
    lb = lb < S ? S : lb > E ? E : lb;
    // A loop needs room; and a one-shot plays once (it ignores letting go, so a loop would never end).
    if (lb - la < MIN_LOOP || B[P.oneShot] >= 0.5) mode = LOOP_OFF;
    const reverse = B[P.reverse] >= 0.5;
    // In play space a reversed loop is mirrored too.
    const LS = reverse ? S + E - lb : la;
    const LE = reverse ? S + E - la : lb;
    let X = 0;
    if (mode === LOOP_FORWARD) {
      const L = LE - LS;
      const least = (this.sn.loopMinXfadeMs * sound.rate) / 1000;
      X = Math.min(L * 0.5, Math.max(least, clamp01(B[P.xfade]) * L * 0.5));
    }
    v.active = true;
    v.gate = true;
    v.leaving = false;
    v.pitch = pitch;
    v.vel = vel;
    v.order = this.nextOrder++;
    v.sound = sound;
    v.S = S; v.E = E; v.LS = LS; v.LE = LE; v.X = X;
    v.loop = mode === LOOP_FORWARD || mode === LOOP_PINGPONG ? mode : LOOP_OFF;
    v.reverse = reverse;
    v.q = S;
    v.dir = 1;
    v.ended = false;
    v.age = 0;
    v.lfoAge = 0;
    v.lfoPhase = 0;
    const sens = B[P.velocity];
    v.velGain = 1 - (sens < 0 ? 0 : sens > 1 ? 1 : sens) * (1 - vel);
    v.gainPrev = 0;
    v.panLPrev = 1;
    v.panRPrev = 1;
    v.notePan = 0;
    v.slideSt = 0;
    v.slideStep = 0;
    v.amp.relScale = 1;
    v.menv.relScale = 1;
    v.fade = 1;
    v.fadeStep = 0;
    v.amp.start(B[this.ampSlots[0]] > 0);
    v.menv.start(B[this.menvSlots[0]] > 0);
    v.filter.reset();
  }

  /**
   * @param {number} pitch
   * @returns {void}
   */
  noteOff(pitch) {
    // One shot: the sound plays to its end whatever the note's length.
    if (this.base[this.P.oneShot] >= 0.5) return;
    for (const v of this.voices) if (v.active && v.gate && !v.leaving && v.pitch === pitch) v.release();
  }

  /** Every note fades out quickly (stop, panic). @returns {void} */
  allOff() {
    for (const v of this.voices) if (v.active) v.fadeOut(this.panicSamples);
  }

  /**
   * The LFO's value for a voice at the start of this block (-1..1), then moves it on.
   * @param {SamplerVoice} v
   * @param {number} n
   * @returns {number}
   */
  lfoValue(v, n) {
    const B = this.base;
    const P = this.P;
    const table = this.lfoTable;
    const size = table.length - 1;
    let x = v.lfoPhase * size;
    if (x >= size) x = size - 0.0001;
    const i0 = x | 0;
    let val = (table[i0] + (table[i0 + 1] - table[i0]) * (x - i0)) * 2 - 1;
    const delay = (B[P.lfoDelay] * this.sr) / 1000;
    if (v.lfoAge < delay) val = 0;
    else {
      const rise = (B[P.lfoRise] * this.sr) / 1000;
      if (rise > 1) { const r = (v.lfoAge - delay) / rise; if (r < 1) val *= r; }
    }
    let hz = B[P.lfoRate];
    if (B[P.lfoSync] >= 0.5) {
      const list = this.syncBeats;
      const beats = list[Math.max(0, Math.min(list.length - 1, Math.round(B[P.lfoBeats])))];
      hz = this.shared.bpm / 60 / beats;
    }
    if (v.lfoAge >= delay) {
      const p = v.lfoPhase + (hz * n) / this.sr;
      v.lfoPhase = p - Math.floor(p);
    }
    v.lfoAge += n;
    return val;
  }

  /**
   * Makes one block of every note into outL / outR (added).
   * @param {Float32Array} outL
   * @param {Float32Array} outR
   * @param {number} n
   * @param {number} at
   * @returns {number} notes still sounding
   */
  render(outL, outR, n, at) {
    let sounding = 0;
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i];
      if (!v.active) continue;
      this.renderVoice(v, outL, outR, n, at);
      if (v.active) sounding++;
    }
    return sounding;
  }

  /**
   * One note, one block.
   * @param {SamplerVoice} v
   * @param {Float32Array} outL
   * @param {Float32Array} outR
   * @param {number} n
   * @param {number} at
   * @returns {void}
   */
  renderVoice(v, outL, outR, n, at) {
    const B = this.base;
    const P = this.P;
    const sr = this.sr;
    const sound = /** @type {BankSound} */ (v.sound);
    const perMs = sr / 1000;
    const waiting = v.amp.stage === ST_DELAY;
    v.amp.advance(n, perMs, B, this.ampSlots);
    v.menv.advance(n, perMs, B, this.menvSlots);
    const lfo = this.lfoValue(v, n);
    if (waiting) return;
    const m = v.menv.lvl;
    const ampLvl = v.amp.lvl;
    const finished = v.amp.stage === ST_IDLE;

    // How fast the sound is read, and which level of it.
    const keys = B[P.keys] >= 0.5;
    const root = B[P.root];
    let st = (keys ? v.pitch - root : 0) + B[P.coarse] + B[P.fine] / 100 + B[P.menvPitch] * m + B[P.lfoPitch] * lfo;
    // A slide (song format 9): from the note before, in a straight line, block by block.
    if (v.slideSt !== 0) {
      st += v.slideSt;
      const left = v.slideSt - v.slideStep * n;
      v.slideSt = (v.slideSt > 0) === (left > 0) && left !== 0 ? left : 0;
    }
    let step = (sound.rate / sr) * Math.pow(2, st / 12);
    if (step > this.sn.maxStep) step = this.sn.maxStep;
    const k = levelFor(step, sound.levels.length);
    const scale = 1 / (1 << k);
    const chans = sound.levels[k];
    const c0 = chans[0];
    const c1 = chans.length > 1 ? chans[1] : chans[0];

    // Volume and pan for the end of this block (ramped from where the last block ended).
    let vol = Math.pow(10, (B[P.gain] + this.sn.outputDb) / 20) * v.velGain * ampLvl;
    if (B[P.normalise] >= 0.5 && sound.peak > 1e-9) vol *= Math.min(1 / sound.peak, Math.pow(10, this.sn.normaliseMaxDb / 20));
    const mv = B[P.menvVol];
    if (mv !== 0) vol *= mv > 0 ? 1 - mv * (1 - m) : 1 + mv * m;
    const lv = B[P.lfoVol];
    if (lv !== 0) { const y = (lfo + 1) * 0.5; vol *= lv > 0 ? 1 - lv * (1 - y) : 1 + lv * y; }
    if (finished) vol = 0;
    let pan = B[P.menvPan] * m + B[P.lfoPan] * lfo;
    if (v.notePan !== 0) pan += v.notePan;
    pan = pan < -1 ? -1 : pan > 1 ? 1 : pan;
    const panL = panGainLeft(pan, this.panEven);
    const panR = panGainRight(pan, this.panEven);

    // Per sample: read, loop, fade at the edges.
    const vL = this.vL;
    const vR = this.vR;
    const S = v.S, E = v.E, LS = v.LS, LE = v.LE, X = v.X;
    const RS = S + E - 1;
    const loop = v.loop;
    const reverse = v.reverse;
    const edge = Math.max(1, (this.sn.edgeMs * sr) / 1000);
    const fadeIn = (B[P.fadeIn] * sr) / 1000;
    const fadeOutLen = (B[P.fadeOut] * sr) / 1000;
    const loopLen = LE - LS - X;
    let q = v.q;
    let dir = v.dir;
    let age = v.age;
    let fade = v.fade;
    const fadeStep = v.fadeStep;
    let i = 0;
    for (; i < n; i++) {
      if (v.ended) break;
      let x = reverse ? RS - q : q;
      let l = readAt(c0, x * scale);
      let r = c1 === c0 ? l : readAt(c1, x * scale);
      if (loop === LOOP_FORWARD && X > 0 && q >= LE - X) {
        // Blend into the stretch after the loop start, so the jump lands on what is already playing.
        const w = (q - (LE - X)) / X;
        const q2 = q - (LE - X) + LS;
        x = reverse ? RS - q2 : q2;
        const l2 = readAt(c0, x * scale);
        const r2 = c1 === c0 ? l2 : readAt(c1, x * scale);
        l = l + (l2 - l) * w;
        r = r + (r2 - r) * w;
      }
      let e = age < edge ? age / edge : 1;
      if (fadeIn > 1 && age < fadeIn) e *= age / fadeIn;
      if (loop === LOOP_OFF) {
        const rem = (E - q) / step;
        if (rem < edge) e *= rem > 0 ? rem / edge : 0;
        if (fadeOutLen > 1 && rem < fadeOutLen) e *= rem > 0 ? rem / fadeOutLen : 0;
      }
      if (fadeStep > 0) { fade -= fadeStep; if (fade < 0) fade = 0; e *= fade; }
      vL[i] = l * e;
      vR[i] = r * e;
      age++;
      q += step * dir;
      if (loop === LOOP_FORWARD) {
        if (q >= LE) q = LS + X + ((q - LE) % loopLen);
      } else if (loop === LOOP_PINGPONG) {
        if (dir > 0 && q >= LE) { q = LE - (q - LE); dir = -1; if (q < LS) q = LS; }
        else if (dir < 0 && q <= LS) { q = LS + (LS - q); dir = 1; if (q > LE) q = LE; }
      } else if (q >= E) v.ended = true;
    }
    for (; i < n; i++) { vL[i] = 0; vR[i] = 0; }
    v.q = q;
    v.dir = dir;
    v.age = age;
    v.fade = fade;

    // The filter, on this note alone.
    if (B[P.filterOn] >= 0.5) {
      const ti = Math.round(B[P.filterType]);
      const type = ti >= 0 && ti < this.filterTypes.length ? this.filterTypes[ti] : 0;
      const cutoff = B[P.cutoff] * Math.pow(2, (B[P.key] * (v.pitch - root) + B[P.menvCutoff] * m + B[P.lfoCutoff] * lfo) / 12);
      runFilter(v.filter, type, vL, vR, n, cutoff, B[P.res], B[P.drive], 1, this.shared.filterContext, this.dryL, this.dryR, this.g3, 0);
    }

    // Volume and pan, ramped across the block, into the track.
    const g0 = v.gainPrev;
    const dg = (vol - g0) / n;
    const pl0 = v.panLPrev, pr0 = v.panRPrev;
    const dpl = (panL - pl0) / n, dpr = (panR - pr0) / n;
    let bad = false;
    for (let j = 0; j < n; j++) {
      const g = g0 + dg * (j + 1);
      const a = vL[j] * g * (pl0 + dpl * (j + 1));
      const b = vR[j] * g * (pr0 + dpr * (j + 1));
      if (!(a === a) || !(b === b)) { bad = true; break; }
      outL[at + j] += a;
      outR[at + j] += b;
    }
    v.gainPrev = vol;
    v.panLPrev = panL;
    v.panRPrev = panR;
    if (bad || !(q === q)) {
      // A bad number (it should never happen): the note is dropped, quietly, and counted.
      this.problems++;
      v.active = false;
      v.filter.reset();
      return;
    }
    if (v.ended || finished || (fadeStep > 0 && fade <= 0)) v.active = false;
  }
}
