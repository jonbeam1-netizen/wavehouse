// One note of the synth. Each block (32 samples by default) it:
//   1. moves its envelopes, LFOs and random sources on,
//   2. works out every modulated param from the knob values plus the mod routes,
//   3. makes the 3 oscillators (with unison and warp), the sub and the noise into the filter buses,
//   4. runs the 2 filters (series or parallel),
//   5. adds itself into the track with the volume envelope, smoothly from sample to sample.
// Everything it needs is made when the voice is made: nothing is created while sound is made.
import {
  readCopies, readCopiesShaped, readMono, warpNumber, warp2Number,
  WARP_OFF, WARP_SYNC, WARP_BEND, WARP_SQUEEZE, WARP_MIRROR, WARP_FOLD, WARP_FM,
  WARP_PINCH, WARP_STEPS, WARP_SINEFOLD, WARP_DRIVE, WARP2_OFF,
} from './oscillator.js';
import { FilterState, runFilter } from './filter.js';
import { fromKnob, shapeCurve } from './paramMap.js';
import { RandomBank } from './randomSource.js';
import { OSC_COUNT, MAX_UNISON } from './slots.js';
import { Halfband } from './fx/common.js';

/** @typedef {import('./synthTrack.js').SynthTrack} SynthTrack */

export const STAGE_IDLE = 0;
const STAGE_ATTACK = 1;
const STAGE_HOLD = 2;
const STAGE_DECAY = 3;
const STAGE_SUSTAIN = 4;
const STAGE_RELEASE = 5;

const ROUTE_F1 = 0;
const ROUTE_F2 = 1;
const ROUTE_BOTH = 2;

const LFO_FREE = 0;
const LFO_ONCE = 2;
/** An LFO's Direction (item 134): 1 = backward, 2 = back and forth (0 = forward). */
const DIR_BACK = 1;
const DIR_BOTH = 2;

/** Unison stacks: the choice "Even" spreads the copies around the note, the others stack them. */
const UNI_EVEN = 0;
const RING_OFF = 0;
const RING_AM = 2;

const LN2 = Math.LN2;
const NOISE_SCALE = 1 / 2147483648;

/**
 * 2 to the power x for small x (unison detune), without calling Math.pow for every copy.
 * Good to far better than a hundredth of a cent for |x| up to 0.1.
 * @param {number} x
 * @returns {number}
 */
function exp2Small(x) {
  const e = x * LN2;
  return 1 + e * (1 + e * (0.5 + e * (0.16666666666666666 + e * (0.041666666666666664 + e * 0.008333333333333333))));
}

/**
 * The mip level whose overtones all fit under half the sample rate at this frequency.
 * @param {{size: number, levels: number}} table
 * @param {number} hz      the highest frequency any copy plays, warp included
 * @param {number} sr
 * @returns {number}
 */
function levelFor(table, hz, sr) {
  const fits = sr / (2 * hz);
  const half = table.size >> 1;
  let level = 0;
  while ((half >> level) > fits && level < table.levels - 1) level++;
  return level;
}

/**
 * @param {number} pitch  MIDI note number, fractions allowed
 * @returns {number} Hz
 */
function pitchHz(pitch) {
  return 440 * Math.pow(2, (pitch - 69) / 12);
}

export class SynthVoice {
  /**
   * @param {number} paramCount
   * @param {number} seed   start of this voice's own random numbers
   * @param {import('./slots.js').Slots} S
   * @param {Float64Array} taps  half-band filter taps for warped oscillators
   */
  constructor(paramCount, seed, S, taps) {
    this.envCount = S.env.length;
    this.lfoCount = S.lfo.length;
    this.active = false;
    /** fading out because it was stolen or all notes were stopped */
    this.leaving = false;
    /** the key is still held */
    this.gate = false;
    this.pitch = 60;
    this.vel = 1;
    this.velFactor = 1;
    this.rand = 0;
    /** the second per-note random value, and the random sources of this note (their own numbers,
     *  so the old per-note random and the oscillators' start phases stay what they always were) */
    this.rand2 = 0;
    this.rnd = new RandomBank(S.rnd.length, seed * 7919 + 13);
    /** when the note started, in notes (the oldest note is stolen first) */
    this.order = 0;
    this.pitchNow = 60;
    this.pitchGoal = 60;
    this.glideStep = 0;
    /** a bent glide: where it started, how far along it is (0..1), its step per sample and its bend (0 = straight) */
    this.glideFrom = 60;
    this.glideT = 1;
    this.glideDt = 0;
    this.glideBend = 0;
    /** the note's own pan as a left and a right gain (song format 9), and where the last block
     *  ended (a legato note that changes it glides there); 1 and 1 = the middle, nothing to do */
    this.notePanL = 1;
    this.notePanR = 1;
    this.panPrevL = 1;
    this.panPrevR = 1;
    /** the note's release time, times the envelopes' own (song format 9; 1 = as set) */
    this.relScale = 1;
    this.age = 0;
    this.rng = (seed * 2654435761) | 1;

    this.stage = new Uint8Array(this.envCount);
    this.lvl = new Float64Array(this.envCount);
    this.envT = new Float64Array(this.envCount);
    this.envFrom = new Float64Array(this.envCount);

    this.lfoPhase = new Float64Array(this.lfoCount);
    /** each LFO's output after its smoothing */
    this.lfoSmooth = new Float64Array(this.lfoCount);
    this.src = new Float64Array(S.sourceIds.length);
    /** every param for this note, modulation included */
    this.pv = new Float64Array(paramCount);

    const copies = OSC_COUNT * MAX_UNISON;
    this.phase = new Float64Array(copies);
    this.step = new Float64Array(copies);
    this.ratio = new Float64Array(copies);
    this.gainL = new Float32Array(copies);
    this.gainR = new Float32Array(copies);
    this.cacheUnison = new Int32Array(OSC_COUNT);
    this.cacheCents = new Float64Array(OSC_COUNT);
    this.cacheBlend = new Float64Array(OSC_COUNT);
    this.cacheWidth = new Float64Array(OSC_COUNT);
    this.cachePan = new Float64Array(OSC_COUNT);
    this.cacheBias = new Float64Array(OSC_COUNT);
    /** the stack choice and the detune range the ratios were worked out for */
    this.cacheStack = new Int32Array(OSC_COUNT);
    /** how many semitones above the note each copy of a stack sits (scratch for one oscillator) */
    this.stackSemi = new Float64Array(MAX_UNISON);
    this.levelPrev = new Float64Array(OSC_COUNT);
    this.oscHz = new Float64Array(OSC_COUNT);
    this.fmPhase = new Float64Array(OSC_COUNT);
    this.fmStep = new Float64Array(OSC_COUNT).fill(-1);
    this.fmOver = new Int32Array(OSC_COUNT);
    /** the ring / AM source of each oscillator: one plain copy at the normal rate */
    this.ringPhase = new Float64Array(OSC_COUNT);
    this.ringStep = new Float64Array(OSC_COUNT).fill(-1);
    this.ringOver = new Int32Array(OSC_COUNT);
    /** each copy's phase step at the end of this block (the step glides there from `step`) */
    this.stepTo = new Float64Array(copies);
    this.stepReady = new Uint8Array(OSC_COUNT);
    this.overPrev = new Int32Array(OSC_COUNT);
    this.countPrev = new Int32Array(OSC_COUNT);
    this.phaseSave = new Float64Array(MAX_UNISON);
    /** mip level blending: last exact level, the blend now, the level last block */
    this.exactPrev = new Float64Array(OSC_COUNT);
    this.blendW = new Float64Array(OSC_COUNT);
    this.lvlPrev = new Int32Array(OSC_COUNT);
    /** the half-band filters that bring a warped oscillator back to the normal rate, left and right */
    this.hb = [];
    for (let i = 0; i < OSC_COUNT * 2; i++) this.hb.push(new Halfband(taps));
    /** and the ones before them when the quality is High (four times the rate, down to twice) */
    this.hb4 = [];
    for (let i = 0; i < OSC_COUNT * 2; i++) this.hb4.push(new Halfband(taps));

    this.subPhase = 0;
    this.subStep = -1;
    /** samples into the start fade-in, and its length */
    this.startPos = 0;
    this.startLen = 1;
    this.subLevelPrev = 0;
    this.noiseL =(seed * 1103515245 + 12345) | 1;
    this.noiseR = (seed * 22695477 + 1) | 1;
    this.noiseLp = new Float64Array(2);
    this.noiseLevelPrev = 0;

    this.filters = [new FilterState(), new FilterState()];
    this.fade = 1;
    this.fadeStep = 0;
    /** this fade follows the soft S-curve (a voice stolen for lack of voices) */
    this.fadeSoft = false;
    this.ampPrev = 0;
    /** bus use in the current block */
    this.hasB1 = false;
    this.hasB2 = false;
  }

  /** @returns {number} a random number 0..1 from this voice's own sequence */
  random() {
    let x = this.rng;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rng = x;
    return (x >>> 0) / 4294967296;
  }

  /**
   * Starts a note on a free voice.
   * @param {SynthTrack} track
   * @param {number} pitch
   * @param {number} vel
   * @param {number} fromPitch  where the pitch glides from (the same as pitch for no glide)
   * @param {number} [glideMs]  a note's own slide time (song format 9); left out or 0 = the Glide knob
   * @returns {void}
   */
  start(track, pitch, vel, fromPitch, glideMs) {
    this.rand2 = this.rnd.random() * 2 - 1;
    for (let r = 0; r < this.rnd.count; r++) this.rnd.restart(r, track.base[track.S.rnd[r].kind]);
    const B = track.base;
    const S = track.S;
    this.active = true;
    this.leaving = false;
    this.gate = true;
    this.pitch = pitch;
    this.vel = vel;
    const sens = B[S.voice.velocity];
    this.velFactor = 1 - sens + sens * vel;
    this.rand = this.random() * 2 - 1;
    this.order = track.nextOrder++;
    this.pitchNow = fromPitch;
    this.setGlide(track, pitch, true, glideMs);
    this.age = 0;
    for (let e = 0; e < this.envCount; e++) {
      this.stage[e] = STAGE_ATTACK;
      this.lvl[e] = 0;
      this.envT[e] = 0;
      this.envFrom[e] = 0;
    }
    this.restartLfos(track, true);
    for (let o = 0; o < OSC_COUNT; o++) {
      const start = B[S.osc[o].phase];
      const spread = B[S.osc[o].random];
      for (let c = 0; c < MAX_UNISON; c++) {
        const p = start + spread * this.random();
        this.phase[o * MAX_UNISON + c] = p - Math.floor(p);
      }
      this.cacheUnison[o] = 0;
      this.cacheCents[o] = -1;
      this.levelPrev[o] = 0;
      this.fmPhase[o] = 0;
      this.fmStep[o] = -1;
      this.ringPhase[o] = 0;
      this.ringStep[o] = -1;
      this.cacheStack[o] = -1;
      this.stepReady[o] = 0;
      this.exactPrev[o] = -1e9;
      this.blendW[o] = 0;
      this.lvlPrev[o] = -1;
      this.hb[o * 2].reset();
      this.hb[o * 2 + 1].reset();
      this.hb4[o * 2].reset();
      this.hb4[o * 2 + 1].reset();
    }
    this.subPhase = 0;
    this.subStep = -1;
    this.startPos = 0;
    this.startLen = Math.max(1, (track.shared.numbers.minAttackMs * track.shared.sampleRate) / 1000);
    this.subLevelPrev = 0;
    this.noiseLp[0] = 0;
    this.noiseLp[1] = 0;
    this.noiseLevelPrev = 0;
    this.filters[0].reset();
    this.filters[1].reset();
    this.fade = 1;
    this.fadeStep = 0;
    this.fadeSoft = false;
    this.ampPrev = 0;
    this.fillSources(track, track.shared.block, true);
    this.applyMods(track);
  }

  /**
   * Starts the envelopes again from where they are now (mono mode, or the same voice reused).
   * Starting from the current level is what keeps this from clicking.
   * @param {SynthTrack} track
   * @param {number} pitch
   * @param {number} vel
   * @param {boolean} slide  false: jump to the pitch (glide set to "only when notes overlap")
   * @param {number} [glideMs]  a note's own slide time (song format 9); left out or 0 = the Glide knob
   * @returns {void}
   */
  retrigger(track, pitch, vel, slide, glideMs) {
    const sens = track.base[track.S.voice.velocity];
    this.pitch = pitch;
    this.vel = vel;
    this.velFactor = 1 - sens + sens * vel;
    this.gate = true;
    this.setGlide(track, pitch, slide, glideMs);
    this.age = 0;
    for (let e = 0; e < this.envCount; e++) {
      this.stage[e] = STAGE_ATTACK;
      this.envFrom[e] = this.lvl[e];
      this.envT[e] = 0;
    }
    this.restartLfos(track, false);
  }

  /**
   * Moves to a new pitch without starting the envelopes again (legato).
   * @param {SynthTrack} track
   * @param {number} pitch
   * @param {boolean} slide
   * @param {number} [glideMs]  a note's own slide time (song format 9); left out or 0 = the Glide knob
   * @returns {void}
   */
  retarget(track, pitch, slide, glideMs) {
    this.pitch = pitch;
    this.gate = true;
    this.setGlide(track, pitch, slide, glideMs);
  }

  /**
   * A note's own values (song format 9): its pan (as gains by the song's pan law) and its release
   * scale. A fresh voice starts at the new pan; a voice that goes on (mono, legato) glides there
   * over its next block.
   * @param {number} panL
   * @param {number} panR
   * @param {number} rel
   * @param {boolean} fresh
   * @returns {void}
   */
  noteValues(panL, panR, rel, fresh) {
    this.notePanL = panL;
    this.notePanR = panR;
    if (fresh) { this.panPrevL = panL; this.panPrevR = panR; }
    this.relScale = rel;
  }

  /**
   * @param {SynthTrack} track
   * @param {number} pitch
   * @param {boolean} slide  false: no glide this time
   * @param {number} [glideMs] a note's own slide time (song format 9); left out or 0 = the Glide knob
   * @returns {void}
   */
  setGlide(track, pitch, slide, glideMs) {
    this.pitchGoal = pitch;
    const ms = glideMs !== undefined && glideMs > 0 ? glideMs : track.base[track.S.voice.glide];
    const samples = (ms * track.shared.sampleRate) / 1000;
    if (samples < 16 || this.pitchNow === pitch || !slide) {
      this.pitchNow = pitch;
      this.glideStep = 0;
    } else {
      this.glideStep = (pitch - this.pitchNow) / samples;
      // A bent glide follows a curve from where it is now; a straight one just counts steps.
      const bend = track.S.voice.glideCurve >= 0 ? track.base[track.S.voice.glideCurve] : 0;
      this.glideBend = bend;
      this.glideFrom = this.pitchNow;
      this.glideT = 0;
      this.glideDt = 1 / samples;
    }
  }

  /**
   * @param {SynthTrack} track
   * @param {boolean} fresh   a new note (free LFOs pick up the track's running phase)
   * @returns {void}
   */
  restartLfos(track, fresh) {
    const B = track.base;
    for (let l = 0; l < this.lfoCount; l++) {
      const S = track.S.lfo[l];
      const mode = B[S.mode];
      if (mode === LFO_FREE) {
        if (fresh) {
          const p = track.lfoFree[l] + B[S.phase];
          this.lfoPhase[l] = p - Math.floor(p);
        }
      } else {
        this.lfoPhase[l] = B[S.phase] >= 1 ? 0 : B[S.phase];
      }
    }
  }

  /**
   * Item 134: a legato note (the voice goes on, see retarget) starts again every envelope set to
   * "Restart in legato", from where it is now (as retrigger does), so it never clicks.
   * @param {SynthTrack} track
   * @returns {void}
   */
  restartEnvs(track) {
    const B = track.base;
    for (let e = 0; e < this.envCount; e++) {
      const R = track.S.env[e].retrig;
      if (R < 0 || B[R] < 0.5) continue;
      this.stage[e] = STAGE_ATTACK;
      this.envFrom[e] = this.lvl[e];
      this.envT[e] = 0;
    }
  }

  /** Lets the key go: every envelope moves to its release. @returns {void} */
  release() {
    this.gate = false;
    for (let e = 0; e < this.envCount; e++) {
      if (this.stage[e] !== STAGE_IDLE && this.stage[e] !== STAGE_RELEASE) {
        this.stage[e] = STAGE_RELEASE;
        this.envFrom[e] = this.lvl[e];
        this.envT[e] = 0;
      }
    }
  }

  /**
   * Fades the voice out over a few milliseconds, then frees it (stealing, stopping everything).
   * @param {number} samples
   * @param {boolean} [soft]  fade along a soft S-curve instead of a straight line. Only a voice
   *        stolen because the track ran out of voices asks for it: every other fade (the same key
   *        hit again, stop, a removed track) stays the straight line it always was, so songs made
   *        before keep sounding exactly the same.
   * @returns {void}
   */
  fadeOut(samples, soft) {
    if (!this.active) return;
    // A fade that is already running keeps its shape (changing it half way would jump).
    if (this.fadeStep === 0) this.fadeSoft = !!soft;
    this.leaving = true;
    this.gate = false;
    const step = 1 / Math.max(1, samples);
    if (step > this.fadeStep) this.fadeStep = step;
  }

  /**
   * Values of every modulation source at the start of this block.
   * @param {SynthTrack} track
   * @param {number} n       samples in this block (for the LFO smoothing)
   * @param {boolean} fresh  the note has just started: smoothing starts from the shape itself
   * @returns {void}
   */
  fillSources(track, n, fresh) {
    const B = track.base;
    const S = track.S;
    const src = this.src;
    const sr = track.shared.sampleRate;
    const smoothMax = track.shared.numbers.lfoSmoothMaxMs;
    for (let e = 0; e < this.envCount; e++) if (S.srcEnv[e] >= 0) src[S.srcEnv[e]] = this.lvl[e];
    for (let l = 0; l < this.lfoCount; l++) {
      const L = S.lfo[l];
      if (track.lfoShared[l] !== 0) {
        // One LFO for every note: the track worked its value out for this block.
        this.lfoSmooth[l] = track.lfoSharedVal[l];
        if (S.srcLfo[l] >= 0) src[S.srcLfo[l]] = track.lfoSharedVal[l];
        continue;
      }
      const table = track.lfoTables[l];
      const y = lfoRead(table, table.length - 1, this.lfoPhase[l], L.dir >= 0 ? B[L.dir] : 0);
      let v = B[L.polarity] === 0 ? y * 2 - 1 : y;
      // The delay keeps the LFO silent for a while after the note starts; the rise then fades it in
      // (in ms, or as note lengths: item 134, SynthTrack.lfoDelaySamples).
      const delay = track.lfoDelaySamples(l);
      if (this.age < delay) v = 0;
      else {
        const riseS = track.lfoRiseSamples(l);
        if (riseS > 0) {
          const r = (this.age - delay) / riseS;
          if (r < 1) v *= r;
        }
      }
      // Smoothing rounds the corners off the drawn shape (a simple one-pole on the output).
      const smooth = L.smooth >= 0 ? B[L.smooth] : 0;
      if (smooth > 0.001 && !fresh) {
        const a = 1 - Math.exp(-n / Math.max(1, (smooth * smoothMax * sr) / 1000));
        v = this.lfoSmooth[l] + (v - this.lfoSmooth[l]) * a;
      }
      this.lfoSmooth[l] = v;
      if (S.srcLfo[l] >= 0) src[S.srcLfo[l]] = v;
    }
    for (let m = 0; m < S.macro.length; m++) if (S.srcMacro[m] >= 0) src[S.srcMacro[m]] = B[S.macro[m]];
    if (S.srcVel >= 0) src[S.srcVel] = this.vel;
    const note = (this.pitch - 60) / 60;
    if (S.srcNote >= 0) src[S.srcNote] = note < -1 ? -1 : note > 1 ? 1 : note;
    // The drawn curves (song format 13): the velocity (0..1) or the key (0..127) across, the curve's height out.
    for (let c = 0; c < S.srcCurve.length; c++) {
      if (S.srcCurve[c] < 0) continue;
      const table = track.curveTables[c];
      const size = table.length - 1;
      let x = (S.curveNote[c] !== 0 ? this.pitch / 127 : this.vel) * size;
      if (x < 0) x = 0; else if (x > size - 0.0001) x = size - 0.0001;
      const i0 = x | 0;
      src[S.srcCurve[c]] = table[i0] + (table[i0 + 1] - table[i0]) * (x - i0);
    }
    if (S.srcRand >= 0) src[S.srcRand] = this.rand;
    if (S.srcRand2 >= 0) src[S.srcRand2] = this.rand2;
    if (S.srcBend >= 0) src[S.srcBend] = track.bendNow;
    if (S.srcModWheel >= 0) src[S.srcModWheel] = track.wheelNow;
    for (let r = 0; r < S.rnd.length; r++) {
      if (S.srcRnd[r] >= 0) src[S.srcRnd[r]] = B[S.rnd[r].each] >= 0.5 ? track.rnd.value[r] : this.rnd.value[r];
    }
  }

  /**
   * Every param for this block: the knob values, then each mod route added in knob units
   * (1 = a full turn of the knob), then turned back into real units.
   * @param {SynthTrack} track
   * @returns {void}
   */
  applyMods(track) {
    const pv = this.pv;
    pv.set(track.base);
    const count = track.targetCount;
    if (count === 0) return;
    const targets = track.targets;
    const start = track.targetStart;
    const routeSrc = track.routeSrc;
    const routeAmt = track.routeAmt;
    const knob = track.knob;
    const src = this.src;
    const map = track.map;
    if (!track.routesPlain) { this.applyModsShaped(track); return; }
    for (let t = 0; t < count; t++) {
      const p = targets[t];
      let k = knob[p];
      for (let r = start[t]; r < start[t + 1]; r++) k += routeAmt[r] * src[routeSrc[r]];
      pv[p] = fromKnob(map, p, k);
    }
  }

  /**
   * The same as applyMods for a track where at least one route has a curve, a second source or a
   * set way. A plain route is still added exactly as before.
   * @param {SynthTrack} track
   * @returns {void}
   */
  applyModsShaped(track) {
    const pv = this.pv;
    const targets = track.targets;
    const start = track.targetStart;
    const routeSrc = track.routeSrc;
    const routeAmt = track.routeAmt;
    const routeExp = track.routeExp;
    const routeVia = track.routeVia;
    const routeWay = track.routeWay;
    const bi = track.srcBi;
    const knob = track.knob;
    const src = this.src;
    const map = track.map;
    for (let t = 0; t < track.targetCount; t++) {
      const p = targets[t];
      let k = knob[p];
      for (let r = start[t]; r < start[t + 1]; r++) {
        const si = routeSrc[r];
        let s = src[si];
        const way = routeWay[r];
        // One way: a source that swings both ways is squeezed into 0..1. Two ways: a source that
        // only goes up is stretched to swing both ways.
        if (way === 1) { if (bi[si] !== 0) s = (s + 1) * 0.5; } else if (way === 2) { if (bi[si] === 0) s = s * 2 - 1; }
        const ex = routeExp[r];
        if (ex !== 1) s = s < 0 ? -Math.pow(-s, ex) : Math.pow(s, ex);
        const vi = routeVia[r];
        if (vi >= 0) s *= bi[vi] !== 0 ? (src[vi] + 1) * 0.5 : src[vi];
        k += routeAmt[r] * s;
      }
      pv[p] = fromKnob(map, p, k);
    }
  }

  /**
   * Moves the envelopes on by n samples, using this note's (modulated) times.
   * @param {SynthTrack} track
   * @param {number} n
   * @returns {void}
   */
  advanceEnvelopes(track, n) {
    const pv = this.pv;
    const perMs = track.shared.sampleRate / 1000;
    const exps = track.envExp;
    const B = track.base;
    for (let e = 0; e < this.envCount; e++) {
      const S = track.S.env[e];
      let st = this.stage[e];
      if (st === STAGE_IDLE) continue;
      let t = this.envT[e];
      let lvl = this.lvl[e];
      // Item 134: on Tempo, a stage lasts its note length (worked out by the track this block),
      // scaled the way routes move that stage's knob on this note.
      const sync = track.envSyncOn[e] !== 0;
      if (st === STAGE_ATTACK) {
        const dur = (sync ? syncTime(track.envSyncMs[e * 4], pv[S.attack], B[S.attack]) : pv[S.attack]) * perMs;
        t = dur > 1 ? t + n / dur : 1;
        if (t >= 1) { lvl = 1; st = STAGE_HOLD; t = 0; } else {
          const x = exps[e * 3] === 1 ? t : Math.pow(t, exps[e * 3]);
          lvl = this.envFrom[e] + (1 - this.envFrom[e]) * x;
        }
      } else if (st === STAGE_HOLD) {
        const dur = (sync ? syncTime(track.envSyncMs[e * 4 + 1], pv[S.hold], B[S.hold]) : pv[S.hold]) * perMs;
        t = dur > 1 ? t + n / dur : 1;
        lvl = 1;
        if (t >= 1) { st = STAGE_DECAY; t = 0; }
      } else if (st === STAGE_DECAY) {
        const sus = pv[S.sustain];
        const dur = (sync ? syncTime(track.envSyncMs[e * 4 + 2], pv[S.decay], B[S.decay]) : pv[S.decay]) * perMs;
        t = dur > 1 ? t + n / dur : 1;
        if (t >= 1) {
          lvl = sus; st = STAGE_SUSTAIN; t = 0;
          // A looping envelope starts again from here for as long as the key is held.
          if (S.loop >= 0 && pv[S.loop] >= 0.5 && this.gate) { st = STAGE_ATTACK; this.envFrom[e] = lvl; }
        } else {
          const x = exps[e * 3 + 1] === 1 ? t : Math.pow(t, exps[e * 3 + 1]);
          lvl = 1 + (sus - 1) * x;
        }
      } else if (st === STAGE_SUSTAIN) {
        lvl = pv[S.sustain];
      } else {
        // A note's own release (song format 9) scales every envelope's release time alike.
        const dur = (sync ? syncTime(track.envSyncMs[e * 4 + 3], pv[S.release], B[S.release]) : pv[S.release]) * perMs * this.relScale;
        t = dur > 1 ? t + n / dur : 1;
        if (t >= 1) { lvl = 0; st = STAGE_IDLE; t = 0; } else {
          const x = exps[e * 3 + 2] === 1 ? t : Math.pow(t, exps[e * 3 + 2]);
          lvl = this.envFrom[e] * (1 - x);
        }
      }
      this.stage[e] = st;
      this.envT[e] = t;
      this.lvl[e] = lvl < 0 ? 0 : lvl;
    }
  }

  /**
   * Moves the LFOs on by n samples.
   * @param {SynthTrack} track
   * @param {number} n
   * @returns {void}
   */
  advanceLfos(track, n) {
    const B = track.base;
    const pv = this.pv;
    const sr = track.shared.sampleRate;
    for (let l = 0; l < this.lfoCount; l++) {
      const S = track.S.lfo[l];
      if (track.lfoShared[l] !== 0) continue;
      // Item 134 (Bar lock): a Free tempo LFO sits where the song position puts it.
      if (track.lfoLocked[l] !== 0) {
        const q = track.lfoFree[l] + B[S.phase];
        this.lfoPhase[l] = q - Math.floor(q);
        continue;
      }
      // During its delay a restarting LFO waits at its start; a free one keeps running.
      if (B[S.mode] !== LFO_FREE && this.age < track.lfoDelaySamples(l)) continue;
      const hz = B[S.sync] >= 0.5 ? track.syncHz(B[S.beats]) : pv[S.rate];
      let p = this.lfoPhase[l] + (hz * n) / sr;
      // Once: it stops at the end, or (item 134) jumps back to its Loop from while the key is held.
      if (B[S.mode] === LFO_ONCE) { if (p > 1) p = track.onceEnd(l, p, this.gate); } else if (p >= 1) p -= Math.floor(p);
      this.lfoPhase[l] = p;
    }
    for (let r = 0; r < this.rnd.count; r++) {
      const R = track.S.rnd[r];
      if (B[R.each] >= 0.5 || track.S.srcRnd[r] < 0) continue;
      const hz = B[R.sync] >= 0.5 ? track.syncHz(B[R.beats]) : pv[R.rate];
      this.rnd.advance(r, B[R.kind], (hz * n) / sr);
    }
    this.age += n;
  }

  /**
   * Adds a stereo source into the bus its route names, with a level that moves smoothly from
   * g0 to g1 across the block (so a turned or modulated level never zippers).
   * @param {SynthTrack} track
   * @param {number} route
   * @param {Float32Array} srcL
   * @param {Float32Array} srcR
   * @param {number} g0
   * @param {number} g1
   * @param {number} n
   * @returns {void}
   */
  addToBus(track, route, srcL, srcR, g0, g1, n) {
    const sh = track.shared;
    const parallel = track.base[track.S.routing] >= 0.5;
    const dg = (g1 - g0) / n;
    if (route === ROUTE_F1 || (route === ROUTE_BOTH && !parallel)) {
      const L = sh.b1L, R = sh.b1R;
      let g = g0;
      for (let i = 0; i < n; i++) { g += dg; L[i] += srcL[i] * g; R[i] += srcR[i] * g; }
      this.hasB1 = true;
    } else if (route === ROUTE_F2) {
      const L = sh.b2L, R = sh.b2R;
      let g = g0;
      for (let i = 0; i < n; i++) { g += dg; L[i] += srcL[i] * g; R[i] += srcR[i] * g; }
      this.hasB2 = true;
    } else if (route === ROUTE_BOTH) {
      // Parallel and "both": half into each filter, so two open filters sound like one.
      const L1 = sh.b1L, R1 = sh.b1R, L2 = sh.b2L, R2 = sh.b2R;
      let g = g0 * 0.5;
      const d = dg * 0.5;
      for (let i = 0; i < n; i++) {
        g += d;
        const l = srcL[i] * g, r = srcR[i] * g;
        L1[i] += l; R1[i] += r; L2[i] += l; R2[i] += r;
      }
      this.hasB1 = true;
      this.hasB2 = true;
    } else {
      const L = sh.dL, R = sh.dR;
      let g = g0;
      for (let i = 0; i < n; i++) { g += dg; L[i] += srcL[i] * g; R[i] += srcR[i] * g; }
    }
  }

  /**
   * Reads an oscillator's unison copies when each sits at its own table position (Pos spread,
   * batch 5b): the lowest copy at Position - reach, the highest at Position + reach, the others
   * evenly between (kept inside the table). Each copy goes through the same loop as a whole stack
   * does (count 1), so the cost per copy is the same as without the spread.
   * @param {{data: Float32Array, size: number, frames: number, levels: number}} table
   * @param {number} lvl       the mip level
   * @param {number} toNext    how far to blend towards the next level (0 = this one only)
   * @param {number} pos       Position, 0..1 (modulated)
   * @param {number} reach     how far the outer copies sit from it, as a share of the table
   * @param {number} mode
   * @param {number} warp
   * @param {number} mode2
   * @param {number} warp2
   * @param {number} count
   * @param {number} base      the first copy's index
   * @param {Float32Array} outL
   * @param {Float32Array} outR
   * @param {number} nn        samples (at the oscillator's own rate)
   * @param {Float32Array} modBuf
   * @returns {void}
   */
  readSpread(table, lvl, toNext, pos, reach, mode, warp, mode2, warp2, count, base, outL, outR, nn, modBuf) {
    const frames = table.frames;
    const stride = table.size + 1;
    const shaped = mode2 !== WARP2_OFF;
    for (let c = 0; c < count; c++) {
      let at = pos + reach * ((2 * c) / (count - 1) - 1);
      if (at < 0) at = 0; else if (at > 1) at = 1;
      const position = at * (frames - 1);
      let frame = position | 0;
      if (frame > frames - 2) frame = frames > 1 ? frames - 2 : 0;
      let morph = frames > 1 ? position - frame : 0;
      if (morph > 1) morph = 1;
      const w0 = (lvl * frames + frame) * stride;
      const w1 = frames > 1 ? w0 + stride : w0;
      const k = base + c;
      const first = toNext > 0 ? 1 - toNext : 1;
      const saved = this.phase[k];
      if (shaped) readCopiesShaped(mode, warp, mode2, warp2, table.data, w0, w1, morph, table.size, 1, k,
        this.phase, this.step, this.stepTo, this.gainL, this.gainR, first, outL, outR, nn, modBuf);
      else readCopies(mode, warp, table.data, w0, w1, morph, table.size, 1, k,
        this.phase, this.step, this.stepTo, this.gainL, this.gainR, first, outL, outR, nn, modBuf);
      if (toNext > 0) {
        // The next (fewer overtones) level too, from the same phase.
        this.phase[k] = saved;
        const v0 = w0 + frames * stride;
        const v1 = frames > 1 ? v0 + stride : v0;
        if (shaped) readCopiesShaped(mode, warp, mode2, warp2, table.data, v0, v1, morph, table.size, 1, k,
          this.phase, this.step, this.stepTo, this.gainL, this.gainR, toNext, outL, outR, nn, modBuf);
        else readCopies(mode, warp, table.data, v0, v1, morph, table.size, 1, k,
          this.phase, this.step, this.stepTo, this.gainL, this.gainR, toNext, outL, outR, nn, modBuf);
      }
    }
  }

  /**
   * Works out the unison copies' left and right gains: the middle copy (or two) at full level, the
   * others at the blend level, spread across the width, the whole stack kept at the same loudness.
   * @param {number} o
   * @param {number} count
   * @param {number} blend
   * @param {number} width
   * @param {number} pan
   * @param {number} bias   -1..1: leans the loudness to the lower copies (below 0) or the higher ones
   * @returns {void}
   */
  unisonGains(o, count, blend, width, pan, bias) {
    const base = o * MAX_UNISON;
    let power = 0;
    for (let c = 0; c < count; c++) {
      const middle = count % 2 === 1 ? c === (count - 1) / 2 : c === count / 2 - 1 || c === count / 2;
      let g = count === 1 || middle ? 1 : blend;
      const spread = count > 1 ? (2 * c) / (count - 1) - 1 : 0;
      if (bias !== 0) { g *= 1 + bias * spread; if (g < 0) g = 0; }
      power += g * g;
      let p = pan + spread * width;
      if (p < -1) p = -1; else if (p > 1) p = 1;
      const right = (p + 1) * 0.5;
      this.gainL[base + c] = g * Math.sqrt(1 - right);
      this.gainR[base + c] = g * Math.sqrt(right);
    }
    const norm = power > 0 ? 1 / Math.sqrt(power) : 0;
    for (let c = 0; c < count; c++) {
      this.gainL[base + c] *= norm;
      this.gainR[base + c] *= norm;
    }
  }

  /**
   * Makes one block of this voice and adds it to the track.
   * @param {SynthTrack} track
   * @param {Float32Array} outL
   * @param {Float32Array} outR
   * @param {number} n
   * @param {number} at   where in outL / outR this block starts (notes may start inside a block)
   * @returns {void}
   */
  render(track, outL, outR, n, at) {
    const sh = track.shared;
    const sr = sh.sampleRate;
    const E = sh.numbers;
    const B = track.base;
    const S = track.S;
    const pv = this.pv;

    // 1 and 2: modulation for this block.
    this.advanceEnvelopes(track, n);
    this.fillSources(track, n, false);
    this.advanceLfos(track, n);
    this.applyMods(track);

    if (this.glideStep !== 0) {
      if (this.glideBend !== 0) {
        this.glideT += this.glideDt * n;
        if (this.glideT >= 1) { this.pitchNow = this.pitchGoal; this.glideStep = 0; }
        else this.pitchNow = this.glideFrom + (this.pitchGoal - this.glideFrom) * shapeCurve(this.glideT, this.glideBend);
      } else {
        this.pitchNow += this.glideStep * n;
        if ((this.glideStep > 0 && this.pitchNow >= this.pitchGoal) || (this.glideStep < 0 && this.pitchNow <= this.pitchGoal)) {
          this.pitchNow = this.pitchGoal;
          this.glideStep = 0;
        }
      }
    }

    // 3. sources into the buses.
    sh.b1L.fill(0, 0, n); sh.b1R.fill(0, 0, n);
    sh.b2L.fill(0, 0, n); sh.b2R.fill(0, 0, n);
    sh.dL.fill(0, 0, n); sh.dR.fill(0, 0, n);
    this.hasB1 = false;
    this.hasB2 = false;
    const tmpL = sh.tmpL;
    const tmpR = sh.tmpR;

    for (let o = 0; o < OSC_COUNT; o++) {
      const O = S.osc[o];
      const semiBase = B[O.semi];
      const semi = Math.round(semiBase) + (pv[O.semi] - semiBase);
      // Key tracking off (batch 5b): one fixed pitch whatever the key (and no glide); bend still moves it.
      const key = O.keytrack >= 0 && B[O.keytrack] < 0.5 ? (E.keyOffPitch === undefined ? 60 : E.keyOffPitch) : this.pitchNow;
      this.oscHz[o] = pitchHz(key + track.bendSemis + (B[O.octave] - 3) * 12 + semi + pv[O.fine] / 100);
    }

    for (let o = 0; o < OSC_COUNT; o++) {
      const O = S.osc[o];
      const table = track.oscTable[o];
      if (B[O.on] < 0.5 || !table) { this.levelPrev[o] = 0; continue; }
      const level = pv[O.level] * track.oscDuck[o];
      if (level < 1e-5 && this.levelPrev[o] < 1e-5) { this.levelPrev[o] = level; continue; }

      const base = o * MAX_UNISON;
      let count = Math.round(B[O.unison]);
      if (count < 1) count = 1; else if (count > MAX_UNISON) count = MAX_UNISON;
      // The stack choice (Even, Octaves, Fifths...) and how far a full turn of Detune goes.
      const uniMode = O.uniMode >= 0 ? Math.round(B[O.uniMode]) : UNI_EVEN;
      const uniRange = O.uniRange >= 0 ? Math.round(B[O.uniRange]) : 0;
      const stack = uniMode + uniRange * 16;
      const maxCents = uniRange === 0 ? E.unisonMaxCents : E.unisonRangeCents[uniRange];
      const cents = count > 1 ? pv[O.detune] * maxCents : 0;
      if (count !== this.cacheUnison[o] || cents !== this.cacheCents[o] || stack !== this.cacheStack[o]) {
        if (stack === 0) {
          for (let c = 0; c < count; c++) {
            const spread = count > 1 ? (2 * c) / (count - 1) - 1 : 0;
            this.ratio[base + c] = exp2Small((spread * cents) / 1200);
          }
        } else this.stackRatios(o, count, cents, uniMode, E);
        this.cacheCents[o] = cents;
        this.cacheStack[o] = stack;
      }
      const blend = pv[O.blend], width = pv[O.width], pan = pv[O.pan];
      const bias = O.uniBias >= 0 ? pv[O.uniBias] : 0;
      if (count !== this.cacheUnison[o] || blend !== this.cacheBlend[o] || width !== this.cacheWidth[o] || pan !== this.cachePan[o] || bias !== this.cacheBias[o]) {
        this.unisonGains(o, count, blend, width, pan, bias);
        this.cacheUnison[o] = count;
        this.cacheBlend[o] = blend;
        this.cacheWidth[o] = width;
        this.cachePan[o] = pan;
        this.cacheBias[o] = bias;
      }
      const hz = this.oscHz[o];
      // A warped oscillator runs at twice the sample rate and is filtered back down, which keeps
      // most of the extra overtones a warp makes from folding back as harsh unrelated tones.
      // The quality choice sets how many times: Draft never, Normal twice (as always), High four times.
      let mode = Math.round(B[O.warp]);
      let mode2 = O.warp2 >= 0 ? Math.round(B[O.warp2]) : WARP2_OFF;
      const quality = track.quality;
      const over = mode !== WARP_OFF || mode2 !== WARP2_OFF ? (quality === 1 ? 2 : quality === 0 ? 1 : 4) : 1;
      const rate = sr * over;
      const nn = n * over;
      const baseStep = hz / rate;
      const restart = !this.stepReady[o] || this.overPrev[o] !== over || this.countPrev[o] !== count;
      for (let c = 0; c < count; c++) {
        let st = baseStep * this.ratio[base + c];
        if (st > 0.45) st = 0.45;
        this.stepTo[base + c] = st;
        if (restart) this.step[base + c] = st;
      }
      if (this.overPrev[o] !== over) {
        this.hb[o * 2].reset(); this.hb[o * 2 + 1].reset();
        this.hb4[o * 2].reset(); this.hb4[o * 2 + 1].reset();
      }
      this.stepReady[o] = 1;
      this.overPrev[o] = over;
      this.countPrev[o] = count;

      // The warp mode and the number its loop needs; also how much it raises the overtones,
      // so a higher (band-limited) level can be picked.
      const amt = pv[O.warpAmt];
      let warp = 0;
      let stretch = 1;
      if (amt < 1e-4) mode = WARP_OFF;
      if (mode === WARP_SYNC) { warp = 1 + amt * (E.syncMaxRatio - 1); stretch = warp; }
      else if (mode === WARP_BEND) { warp = 1 + amt * (E.bendMax - 1); stretch = warp; }
      else if (mode === WARP_SQUEEZE) { warp = 0.5 - amt * (0.5 - E.squeezeMin); stretch = 0.5 / warp; }
      else if (mode === WARP_MIRROR) { warp = amt; stretch = 2; }
      else if (mode === WARP_FOLD) { warp = 1 + amt * (E.foldMaxGain - 1); stretch = 1 + (warp - 1) * E.foldStretch; }
      else if (mode === WARP_FM) {
        warp = amt * E.fmMaxDepth;
        stretch = 1 + amt * E.fmStretch;
        if (!this.fmSource(track, o, Math.round(B[O.fmFrom]), nn, over)) mode = WARP_OFF;
      } else if (mode === WARP_PINCH) { warp = warpNumber(mode, amt, E); stretch = warp; }
      else if (mode === WARP_STEPS) { warp = warpNumber(mode, amt, E); stretch = E.stepsStretch; }
      else if (mode === WARP_SINEFOLD) { warp = warpNumber(mode, amt, E); stretch = 1 + (warp - 1) * E.foldStretch; }
      else if (mode === WARP_DRIVE) { warp = warpNumber(mode, amt, E); stretch = 1 + amt * E.warpDriveStretch; }
      // The second warp, stacked on the first: it adds overtones of its own.
      let warp2 = 0;
      if (mode2 !== WARP2_OFF) {
        const amt2 = pv[O.warp2Amt];
        if (amt2 < 1e-4) mode2 = WARP2_OFF;
        else { warp2 = warp2Number(mode2, amt2, E); stretch *= 1 + amt2 * E.warp2Stretch; }
      }
      if (mode !== WARP_OFF || mode2 !== WARP2_OFF) stretch *= E.warpHeadroom;
      const topHz = hz * (count > 1 ? this.ratio[base + count - 1] : 1) * stretch;
      // The mip level, and how far towards the next (fewer overtones) level to blend: the blend
      // starts a little before the switch, so a glide never jumps from one level to the next.
      // Chosen for the normal rate even when running at twice it: the extra room is for what the
      // warp itself adds, and the filter that brings it back down needs a margin to work in.
      const fits = sr / (2 * topHz);
      const exact = Math.log2((table.size >> 1) / fits);
      let lvl = exact > 0 ? Math.ceil(exact) : 0;
      if (lvl > table.levels - 1) lvl = table.levels - 1;
      let toNext = 0;
      if (lvl < table.levels - 1) {
        const zone = E.mipBlend;
        const into = exact - (lvl - zone);
        if (into > 0) toNext = into >= zone ? 1 : into / zone;
      }
      // The blend is only needed while the pitch moves (glide, vibrato). A steady note glides back
      // to reading just its own level (which always fits), so it costs one read, not two.
      const moving = Math.abs(exact - this.exactPrev[o]) > 1e-5;
      this.exactPrev[o] = exact;
      if (moving) this.blendW[o] = toNext;
      else if (this.blendW[o] > 0) {
        const back = this.blendW[o] - n / ((E.mipSettleMs * sr) / 1000);
        this.blendW[o] = back > 0 ? Math.min(back, toNext) : 0;
      }
      if (lvl !== this.lvlPrev[o] && !moving) this.blendW[o] = 0;
      this.lvlPrev[o] = lvl;
      toNext = this.blendW[o];
      const frames = table.frames;
      const stride = table.size + 1;
      let position = pv[O.pos] * (frames - 1);
      if (position < 0) position = 0;
      let frame = position | 0;
      if (frame > frames - 2) frame = frames > 1 ? frames - 2 : 0;
      let morph = frames > 1 ? position - frame : 0;
      if (morph > 1) morph = 1;
      const w0 = (lvl * frames + frame) * stride;
      const w1 = frames > 1 ? w0 + stride : w0;

      const outL = over !== 1 ? sh.os2L : tmpL;
      const outR = over !== 1 ? sh.os2R : tmpR;
      outL.fill(0, 0, nn);
      outR.fill(0, 0, nn);
      const spread = O.posSpread >= 0 && count > 1 ? pv[O.posSpread] : 0;
      if (spread > 1e-5) {
        // Position spread (batch 5b): every unison copy reads its own place in the table, spread
        // evenly around Position. One copy at a time through the same loops: about the same cost.
        this.readSpread(table, lvl, toNext, pv[O.pos], spread * (E.posSpreadMax === undefined ? 0.5 : E.posSpreadMax),
          mode, warp, mode2, warp2, count, base, outL, outR, nn, sh.modBuf);
      } else if (mode2 !== WARP2_OFF) {
        // Two warps stacked: the slower loop that does any pair.
        if (toNext > 0) {
          for (let c = 0; c < count; c++) this.phaseSave[c] = this.phase[base + c];
          readCopiesShaped(mode, warp, mode2, warp2, table.data, w0, w1, morph, table.size, count, base,
            this.phase, this.step, this.stepTo, this.gainL, this.gainR, 1 - toNext, outL, outR, nn, sh.modBuf);
          for (let c = 0; c < count; c++) this.phase[base + c] = this.phaseSave[c];
          const v0 = w0 + frames * stride;
          const v1 = frames > 1 ? v0 + stride : v0;
          readCopiesShaped(mode, warp, mode2, warp2, table.data, v0, v1, morph, table.size, count, base,
            this.phase, this.step, this.stepTo, this.gainL, this.gainR, toNext, outL, outR, nn, sh.modBuf);
        } else {
          readCopiesShaped(mode, warp, mode2, warp2, table.data, w0, w1, morph, table.size, count, base,
            this.phase, this.step, this.stepTo, this.gainL, this.gainR, 1, outL, outR, nn, sh.modBuf);
        }
      } else if (toNext > 0) {
        // Two levels at once: read the first, put the phases back, read the second.
        for (let c = 0; c < count; c++) this.phaseSave[c] = this.phase[base + c];
        readCopies(mode, warp, table.data, w0, w1, morph, table.size, count, base,
          this.phase, this.step, this.stepTo, this.gainL, this.gainR, 1 - toNext, outL, outR, nn, sh.modBuf);
        for (let c = 0; c < count; c++) this.phase[base + c] = this.phaseSave[c];
        const v0 = w0 + frames * stride;
        const v1 = frames > 1 ? v0 + stride : v0;
        readCopies(mode, warp, table.data, v0, v1, morph, table.size, count, base,
          this.phase, this.step, this.stepTo, this.gainL, this.gainR, toNext, outL, outR, nn, sh.modBuf);
      } else {
        readCopies(mode, warp, table.data, w0, w1, morph, table.size, count, base,
          this.phase, this.step, this.stepTo, this.gainL, this.gainR, 1, outL, outR, nn, sh.modBuf);
      }
      for (let c = 0; c < count; c++) this.step[base + c] = this.stepTo[base + c];
      if (over === 4) {
        // Four times the rate: first down to twice (in place: it writes behind where it reads).
        const hl = this.hb4[o * 2], hr = this.hb4[o * 2 + 1];
        const half = n * 2;
        for (let i = 0; i < half; i++) {
          outL[i] = hl.down(outL[2 * i], outL[2 * i + 1]);
          outR[i] = hr.down(outR[2 * i], outR[2 * i + 1]);
        }
      }
      if (over !== 1) {
        const hl = this.hb[o * 2], hr = this.hb[o * 2 + 1];
        for (let i = 0; i < n; i++) {
          tmpL[i] = hl.down(outL[2 * i], outL[2 * i + 1]);
          tmpR[i] = hr.down(outR[2 * i], outR[2 * i + 1]);
        }
      }
      // Ring and AM: the whole oscillator multiplied by one plain copy of another.
      const ringMode = O.ringMode >= 0 ? Math.round(B[O.ringMode]) : RING_OFF;
      if (ringMode !== RING_OFF) {
        const ra = pv[O.ringAmt];
        if (ra > 1e-4 && this.plainSource(track, Math.round(B[O.ringFrom]), n, 1, this.ringPhase, this.ringStep, this.ringOver, o)) {
          const m = sh.modBuf;
          if (ringMode === RING_AM) {
            const keep = 1 - ra * 0.5, depth = ra * 0.5;
            for (let i = 0; i < n; i++) { const w = keep + depth * m[i]; tmpL[i] *= w; tmpR[i] *= w; }
          } else {
            const keep = 1 - ra;
            for (let i = 0; i < n; i++) { const w = keep + ra * m[i]; tmpL[i] *= w; tmpR[i] *= w; }
          }
        }
      }
      this.addToBus(track, Math.round(B[O.out]), tmpL, tmpR, this.levelPrev[o], level, n);
      this.levelPrev[o] = level;
    }

    // The sub oscillator: one plain copy, an octave or two down.
    if (B[S.sub.on] >= 0.5 && sh.sub) {
      const level = pv[S.sub.level];
      if (level > 1e-5 || this.subLevelPrev > 1e-5) {
        const table = sh.sub;
        const hz = pitchHz(this.pitchNow + track.bendSemis + (B[S.sub.octave] - 2) * 12);
        const lvl = levelFor(table, hz, sr);
        const shape = Math.min(table.frames - 1, Math.round(B[S.sub.shape]));
        const w0 = (lvl * table.frames + shape) * (table.size + 1);
        const st = Math.min(0.45, hz / sr);
        if (this.subStep < 0) this.subStep = st;
        this.subPhase = readMono(table.data, w0, w0, 0, table.size, this.subPhase, this.subStep, st, tmpL, n);
        this.subStep = st;
        let p = pv[S.sub.pan];
        p = p < -1 ? -1 : p > 1 ? 1 : p;
        const gl = Math.sqrt((1 - p) * 0.5), gr = Math.sqrt((1 + p) * 0.5);
        for (let i = 0; i < n; i++) { const s = tmpL[i]; tmpL[i] = s * gl; tmpR[i] = s * gr; }
        this.addToBus(track, Math.round(B[S.sub.out]), tmpL, tmpR, this.subLevelPrev, level, n);
      }
      this.subLevelPrev = level;
    } else this.subLevelPrev = 0;

    // Noise, with a tone knob: below 0 darker, above 0 thinner.
    if (B[S.noise.on] >= 0.5) {
      const level = pv[S.noise.level];
      if (level > 1e-5 || this.noiseLevelPrev > 1e-5) {
        const width = B[S.noise.width];
        const color = pv[S.noise.color];
        let a = 0;
        let high = false;
        if (color < -0.01) a = 1 - Math.exp((-2 * Math.PI * Math.min(20000 * Math.pow(2, color * E.noiseDarkOctaves), sr * 0.45)) / sr);
        else if (color > 0.01) { a = 1 - Math.exp((-2 * Math.PI * 20 * Math.pow(2, color * E.noiseBrightOctaves)) / sr); high = true; }
        let nl = this.noiseL, nr = this.noiseR;
        let lpL = this.noiseLp[0], lpR = this.noiseLp[1];
        for (let i = 0; i < n; i++) {
          nl ^= nl << 13; nl ^= nl >>> 17; nl ^= nl << 5;
          nr ^= nr << 13; nr ^= nr >>> 17; nr ^= nr << 5;
          let l = nl * NOISE_SCALE;
          let r = l + (nr * NOISE_SCALE - l) * width;
          if (a > 0) {
            lpL += (l - lpL) * a;
            lpR += (r - lpR) * a;
            if (high) { l -= lpL; r -= lpR; } else { l = lpL; r = lpR; }
          }
          tmpL[i] = l;
          tmpR[i] = r;
        }
        this.noiseL = nl; this.noiseR = nr;
        this.noiseLp[0] = Math.abs(lpL) > 1e-20 ? lpL : 0;
        this.noiseLp[1] = Math.abs(lpR) > 1e-20 ? lpR : 0;
        this.addToBus(track, Math.round(B[S.noise.out]), tmpL, tmpR, this.noiseLevelPrev, level, n);
      }
      this.noiseLevelPrev = level;
    } else this.noiseLevelPrev = 0;

    // 4. the filters.
    const parallel = B[S.routing] >= 0.5;
    const ctx = sh.filterContext;
    const dL = sh.dL, dR = sh.dR;
    const keyCenter = E.keyTrackCenter;
    for (let f = 0; f < 2; f++) {
      const F = S.filter[f];
      const busL = f === 0 ? sh.b1L : sh.b2L;
      const busR = f === 0 ? sh.b1R : sh.b2R;
      const used = f === 0 ? this.hasB1 : this.hasB2;
      if (used && B[F.on] >= 0.5) {
        const key = B[F.key];
        const cutoff = key > 0 ? pv[F.cutoff] * Math.pow(2, ((this.pitchNow + track.bendSemis - keyCenter) / 12) * key) : pv[F.cutoff];
        runFilter(this.filters[f], Math.round(B[F.type]), busL, busR, n, cutoff, pv[F.res], pv[F.drive], pv[F.mix],
          ctx, sh.dryL, sh.dryR, sh.g3, F.extra >= 0 ? pv[F.extra] : 0);
      }
      if (f === 0 && this.hasB1) {
        // Series: filter 1 feeds filter 2. Parallel: filter 1 goes straight out.
        const toL = parallel ? dL : sh.b2L;
        const toR = parallel ? dR : sh.b2R;
        for (let i = 0; i < n; i++) { toL[i] += busL[i]; toR[i] += busR[i]; }
        if (!parallel) this.hasB2 = true;
      } else if (f === 1 && this.hasB2) {
        for (let i = 0; i < n; i++) { dL[i] += busL[i]; dR[i] += busR[i]; }
      }
    }

    // 5. the volume envelope, the note's level and any fade, into the track.
    // Every new note fades in over at least a millisecond or two along a soft S-curve, so even an
    // attack of 0 starts without a click.
    if (this.startPos < this.startLen) {
      const len = this.startLen;
      let pos = this.startPos;
      for (let i = 0; i < n; i++) {
        if (pos >= len) break;
        const k = pos / len;
        const w = k * k * (3 - 2 * k);
        dL[i] *= w;
        dR[i] *= w;
        pos++;
      }
      this.startPos = pos;
    }
    let fadeNow = this.fade - this.fadeStep * n;
    if (fadeNow < 0) fadeNow = 0;
    const ampEnv = track.ampEnv;
    // A voice stolen because the track ran out of voices follows a soft S-curve worked out for
    // every sample: a straight fade has a corner at each end, and a corner on a pure tone is a
    // faint tick. Every other fade is the straight line it always was (see fadeOut).
    const fading = this.fadeStep !== 0 && this.fadeSoft;
    if (fading) {
      let f = this.fade;
      const fs = this.fadeStep;
      for (let i = 0; i < n; i++) {
        f -= fs;
        if (f < 0) f = 0;
        const w = f * f * (3 - 2 * f);
        dL[i] *= w;
        dR[i] *= w;
      }
    }
    // The note's own pan (song format 9), gliding across the block when it changed. A note in the
    // middle (1 and 1) is left alone, so it makes exactly the numbers it made before format 9.
    const pl1 = this.notePanL, pr1 = this.notePanR;
    const pl0 = this.panPrevL, pr0 = this.panPrevR;
    if (pl1 !== 1 || pr1 !== 1 || pl0 !== 1 || pr0 !== 1) {
      const stepL = (pl1 - pl0) / n, stepR = (pr1 - pr0) / n;
      let panL = pl0, panR = pr0;
      for (let i = 0; i < n; i++) {
        panL += stepL;
        panR += stepR;
        dL[i] *= panL;
        dR[i] *= panR;
      }
      this.panPrevL = pl1;
      this.panPrevR = pr1;
    }
    const amp = this.lvl[ampEnv] * this.velFactor * pv[S.voice.level] * E.voiceGain * (fading ? 1 : fadeNow);
    const g0 = this.ampPrev;
    const dg = (amp - g0) / n;
    let g = g0;
    let check = 0;
    for (let i = 0; i < n; i++) {
      g += dg;
      const l = dL[i] * g;
      const r = dR[i] * g;
      check += l * l + r * r;
      outL[at + i] += l;
      outR[at + i] += r;
    }
    if (!(check < 1e6)) {
      // A bad number got in (NaN, Infinity or a runaway). Take this block back out, clean up, stop.
      let gb = g0;
      for (let i = 0; i < n; i++) {
        gb += dg;
        const l = outL[at + i] - dL[i] * gb;
        const r = outR[at + i] - dR[i] * gb;
        outL[at + i] = l > -10 && l < 10 ? l : 0;
        outR[at + i] = r > -10 && r < 10 ? r : 0;
      }
      this.filters[0].reset();
      this.filters[1].reset();
      this.active = false;
      track.problems++;
      return;
    }
    this.ampPrev = amp;
    this.fade = fadeNow;
    if ((this.leaving && fadeNow <= 0) || this.stage[ampEnv] === STAGE_IDLE) this.active = false;
  }

  /**
   * Works out the pitch ratio of every copy of a unison stack (Octaves, Fifths, Major, Minor) or
   * of an even spread with a wide detune range. Runs only when the stack or the detune changes.
   * @param {number} o
   * @param {number} count
   * @param {number} cents   the detune spread, as for the even stack
   * @param {number} uniMode
   * @param {any} E
   * @returns {void}
   */
  stackRatios(o, count, cents, uniMode, E) {
    const base = o * MAX_UNISON;
    const list = uniMode !== UNI_EVEN && E.unisonStacks ? E.unisonStacks[uniMode] : null;
    const semi = this.stackSemi;
    // With fewer copies than the stack has notes, the notes nearest the played one are used.
    let layers = list ? Math.min(count, list.length) : 1;
    if (list) {
      let lo = 0;
      let best = Infinity;
      for (let i = 0; i + layers <= list.length; i++) {
        let far = 0;
        for (let j = 0; j < layers; j++) far = Math.max(far, Math.abs(list[i + j]));
        if (far < best || (far === best && list[i] >= 0)) { best = far; lo = i; }
      }
      for (let c = 0; c < count; c++) {
        const layer = layers > 1 && count > 1 ? Math.round((c * (layers - 1)) / (count - 1)) : 0;
        semi[c] = list[lo + layer];
      }
    } else {
      layers = 1;
      for (let c = 0; c < count; c++) semi[c] = 0;
    }
    for (let c = 0; c < count; c++) {
      const spread = count > 1 ? (2 * c) / (count - 1) - 1 : 0;
      this.ratio[base + c] = Math.pow(2, (semi[c] * 100 + spread * cents) / 1200);
    }
  }

  /**
   * Makes the FM source for oscillator o into the shared modulation buffer: one plain copy of
   * another oscillator (or the sub) at that oscillator's own pitch and table position.
   * @param {SynthTrack} track
   * @param {number} o
   * @param {number} from  0..2 an oscillator, 3 the sub
   * @param {number} n     samples to make (at the oscillator's own rate)
   * @param {number} over  how many times the normal sample rate the oscillator runs at
   * @returns {boolean} false when there is nothing to take FM from
   */
  fmSource(track, o, from, n, over) {
    return this.plainSource(track, from, n, over, this.fmPhase, this.fmStep, this.fmOver, o);
  }

  /**
   * One plain copy of another oscillator (or the sub) into the shared modulation buffer: the
   * source of FM, ring and AM.
   * @param {SynthTrack} track
   * @param {number} from   0..2 an oscillator, 3 the sub
   * @param {number} n
   * @param {number} over
   * @param {Float64Array} phases  where this user keeps its phase, per oscillator
   * @param {Float64Array} steps
   * @param {Int32Array} overs
   * @param {number} o      the oscillator that asks
   * @returns {boolean} false when there is nothing to take it from
   */
  plainSource(track, from, n, over, phases, steps, overs, o) {
    const sh = track.shared;
    const rate = sh.sampleRate * over;
    // The modulating wave is kept to fewer overtones than it could have: each of its overtones
    // makes a whole fan of new tones in the carrier, and the high ones would fold back.
    const fewer = sh.numbers.fmSourceHeadroom;
    let table;
    let hz;
    let w0;
    let w1;
    let morph = 0;
    if (from >= 0 && from < OSC_COUNT) {
      table = track.oscTable[from];
      if (!table) return false;
      hz = this.oscHz[from];
      const frames = table.frames;
      let position = this.pv[track.S.osc[from].pos] * (frames - 1);
      if (position < 0) position = 0;
      let frame = position | 0;
      if (frame > frames - 2) frame = frames > 1 ? frames - 2 : 0;
      morph = frames > 1 ? Math.min(1, position - frame) : 0;
      w0 = (levelFor(table, hz * fewer, rate) * frames + frame) * (table.size + 1);
      w1 = frames > 1 ? w0 + table.size + 1 : w0;
    } else {
      table = sh.sub;
      if (!table) return false;
      hz = pitchHz(this.pitchNow + track.bendSemis + (track.base[track.S.sub.octave] - 2) * 12);
      const shape = Math.min(table.frames - 1, Math.round(track.base[track.S.sub.shape]));
      w0 = (levelFor(table, hz * fewer, rate) * table.frames + shape) * (table.size + 1);
      w1 = w0;
    }
    const st = Math.min(0.45, hz / rate);
    if (overs[o] !== over || steps[o] < 0) steps[o] = st;
    overs[o] = over;
    phases[o] = readMono(table.data, w0, w1, morph, table.size, phases[o], steps[o], st, sh.modBuf, n);
    steps[o] = st;
    return true;
  }
}

/**
 * The value of an LFO's shape at a phase (0..1), read the way its Direction says (item 134):
 * 0 forward, 1 backward (1 - phase), 2 back and forth (forward over the first half of the cycle,
 * backward over the second, so one cycle still takes the time its rate says).
 * @param {Float32Array} table   the shape's lookup table (size + 1 values)
 * @param {number} size          table.length - 1
 * @param {number} ph            the phase, 0..1
 * @param {number} dir
 * @returns {number} 0..1
 */
export function lfoRead(table, size, ph, dir) {
  if (dir === DIR_BACK) ph = 1 - ph;
  else if (dir === DIR_BOTH) ph = ph < 0.5 ? ph * 2 : 2 - ph * 2;
  let x = ph * size;
  if (x >= size) x = size - 0.0001;
  const i0 = x | 0;
  return table[i0] + (table[i0 + 1] - table[i0]) * (x - i0);
}

/**
 * Item 134: a stage time (ms) of an envelope on Tempo. Its note length, times how far this note's
 * routes moved the stage's ms knob from where it stands (pv / base), so modulating a stage time
 * still works; unmoved (or a knob at 0) it is the note length exactly.
 * @param {number} ms     the note length in ms (SynthTrack.envSyncMs)
 * @param {number} now    the stage knob's value on this note (after routes)
 * @param {number} base   the knob's own value
 * @returns {number}
 */
function syncTime(ms, now, base) {
  return now !== base && base > 1e-9 ? ms * (now / base) : ms;
}
