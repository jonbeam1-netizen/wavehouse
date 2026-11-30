// The drum machine: small drum voices of our own, made from a few plain parts (no samples):
//   a body (a sine with a pitch drop, and a second sine for snares),
//   a noise or "metal" source (six square waves at uneven ratios) through one filter,
//   a short click at the start (the snap),
//   each with its own fading level.
// Every pad has the same params; each kind of drum reads tone, snap and color its own way (the
// names the panel shows for them per drum are in data/drumParams.json "padLabels"):
//   kick   tone: pitch drop depth   snap: click   color: how long the drop lasts
//   snare  tone: noise brightness   snap: click   color: noise against body
//   clap   tone: brightness         snap: gaps between the claps   color: tail length
//   rim    tone: brightness         snap: click   color: noise
//   hats, cymbal  tone: brightness  snap: click   color: metal against noise
//   toms   tone: pitch drop depth   snap: click   color: noise
//   bell   tone: brightness         snap: -       color: length
//   shaker tone: brightness         snap: how fast it starts   color: -
// A hit costs a small part of one synth voice.
//
// On top of those, per pad (all default to "as it always was"):
//   type       which drum the pad plays (any of the pads' own drums),
//   drive      soft clipping of the pad's own sound,
//   sweep      extra pitch sweep in semitones (from that far above or below, down or up to the
//              note) and sweepTime, how long it takes,
//   group, cuts, selfCut   choke groups: a hit silences every ringing pad whose group is the
//              number this pad cuts; selfCut makes a pad silence its own older hits. A kit's closed
//              hat cuts group 1 and its open hat is in group 1, which is the old fixed rule.
//   velPitch, velDecay, velTone   how much a softer hit changes pitch, length and tone (a full
//              hit always sounds as the knobs say).
//
// A pad may instead play a sound from the sound bank (song format 6: track.padSounds), as a
// one-shot: a SampleHit below, using the pad's level, pan, tune (and the kit's), decay (under 1 it
// shortens the sound with a fade; the sound is never longer than it is), drive, velocity to pitch
// and length, and its choke groups. A pad without a sound entry plays exactly as before.
import { makeParamMap } from './paramMap.js';
import { softClip } from './filter.js';
import { readAt, levelFor } from './soundBank.js';
import { soundKey, panGainLeft, panGainRight } from '../../song/song.js';

/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../song/song.js').ParamDef} ParamDef */

const SINE_SIZE = 2048;
const LOW = 0;
const BAND = 1;
const HIGH = 2;
const NOISE_SCALE = 1 / 2147483648;
const OFF = 1e-4;

/** One sine table for every drum voice. */
const SINE = new Float32Array(SINE_SIZE + 1);
for (let i = 0; i <= SINE_SIZE; i++) SINE[i] = Math.sin((2 * Math.PI * i) / SINE_SIZE);

/**
 * The per-sample factor that brings a level down to a thousandth (-60 dB) in `ms`.
 * @param {number} ms
 * @param {number} sr
 * @returns {number}
 */
function decayCoef(ms, sr) {
  return Math.exp(Math.log(0.001) / Math.max(1, (ms * sr) / 1000));
}

/** One drum hit. */
class DrumVoice {
  /**
   * @param {number} seed
   */
  constructor(seed) {
    this.active = false;
    this.pad = -1;
    this.order = 0;
    this.age = 0;
    this.att = 0;
    this.attLen = 1;
    // body
    this.ph1 = 0; this.f1 = 0; this.ph2 = 0; this.f2 = 0; this.body2 = 0; this.bodyAmp = 1;
    this.sweep = 0; this.pe = 0; this.peCoef = 0;
    this.envB = 0; this.coefB = 0; this.envB2 = 0; this.coefB2 = 0;
    // noise / metal through one filter
    this.nAmp = 0; this.envN = 0; this.coefN = 0; this.noiseMix = 1; this.metalMix = 0;
    this.mCount = 0;
    this.mPh = new Float64Array(6);
    this.mF = new Float64Array(6);
    this.mode = HIGH; this.g = 0.5; this.k = 1; this.ic1 = 0; this.ic2 = 0;
    this.bursts = 0; this.burstLen = 1; this.burstVal = 0; this.burstCoef = 0;
    // click
    this.clickAmp = 0; this.envC = 0; this.coefC = 0;
    this.rng = (seed * 2654435761) | 1;
    this.gL = 0; this.gR = 0;
    this.choke = 0;
    this.chokeStep = 0;
    /** the choke group this hit is in (0 = none) */
    this.group = 0;
    /** soft clipping of this hit: 0 = none, else the gain before the clip and the gain after */
    this.push = 0; this.after = 1;
    /** the metal tones' share of the pitch sweep (0 = they stay put) */
    this.mSweep = 0;
  }

  /**
   * @param {number} sr
   * @param {number} hz
   * @param {number} q   damping (2 = gentle, small = narrow)
   * @param {number} mode
   * @returns {void}
   */
  setFilter(sr, hz, q, mode) {
    this.g = Math.tan((Math.PI * Math.min(Math.max(hz, 20), sr * 0.45)) / sr);
    this.k = q;
    this.mode = mode;
    this.ic1 = 0;
    this.ic2 = 0;
  }

  /**
   * Adds this hit into the buffers.
   * @param {Float32Array} outL
   * @param {Float32Array} outR
   * @param {number} at
   * @param {number} n
   * @returns {void}
   */
  render(outL, outR, at, n) {
    let ph1 = this.ph1, ph2 = this.ph2, pe = this.pe, envB = this.envB, envB2 = this.envB2;
    let envN = this.envN, envC = this.envC, burst = this.burstVal;
    let ic1 = this.ic1, ic2 = this.ic2, rng = this.rng, age = this.age, att = this.att;
    let choke = this.choke;
    const g = this.g, k = this.k;
    const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2;
    const burstEnd = this.bursts * this.burstLen;
    const mCount = this.mCount;
    for (let i = 0; i < n; i++) {
      let out = 0;
      if (envB > OFF) {
        ph1 += this.f1 * (1 + this.sweep * pe);
        ph1 -= ph1 | 0;
        pe *= this.peCoef;
        let x = ph1 * SINE_SIZE;
        let i0 = x | 0;
        let s = SINE[i0] + (SINE[i0 + 1] - SINE[i0]) * (x - i0);
        out += s * envB * this.bodyAmp;
        envB *= this.coefB;
        if (this.body2 > 0) {
          ph2 += this.f2;
          ph2 -= ph2 | 0;
          x = ph2 * SINE_SIZE;
          i0 = x | 0;
          s = SINE[i0] + (SINE[i0 + 1] - SINE[i0]) * (x - i0);
          out += s * envB2 * this.body2;
          envB2 *= this.coefB2;
        }
      }
      rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
      const noise = rng * NOISE_SCALE;
      let e = envN;
      if (age < burstEnd) {
        // Clap: a few short bursts first, then the tail.
        if (age % this.burstLen === 0) burst = 1;
        e = burst;
        burst *= this.burstCoef;
      } else envN *= this.coefN;
      if (e > OFF && this.nAmp > 0) {
        let src = noise * this.noiseMix;
        if (mCount > 0) {
          let m = 0;
          if (this.mSweep !== 0) {
            // A swept metal pad: its tones start off pitch and settle (the body is silent, so
            // the sweep's own fade is moved on here).
            const bend = 1 + this.mSweep * pe;
            if (envB <= OFF) pe *= this.peCoef;
            for (let j = 0; j < mCount; j++) {
              let p = this.mPh[j] + this.mF[j] * bend;
              p -= p | 0;
              this.mPh[j] = p;
              m += p < 0.5 ? 1 : -1;
            }
          } else {
            for (let j = 0; j < mCount; j++) {
              let p = this.mPh[j] + this.mF[j];
              p -= p | 0;
              this.mPh[j] = p;
              m += p < 0.5 ? 1 : -1;
            }
          }
          src += m * (this.metalMix / mCount);
        }
        const v3 = src - ic2;
        const v1 = a1 * ic1 + a2 * v3;
        const v2 = ic2 + a2 * ic1 + a3 * v3;
        ic1 = 2 * v1 - ic1;
        ic2 = 2 * v2 - ic2;
        const y = this.mode === LOW ? v2 : this.mode === BAND ? v1 * k : src - k * v1 - v2;
        out += y * e * this.nAmp;
      }
      if (envC > OFF) {
        out += noise * envC * this.clickAmp;
        envC *= this.coefC;
      }
      if (this.push !== 0) out = softClip(out * this.push) * this.after;
      if (att < this.attLen) { out *= att / this.attLen; att++; }
      if (this.chokeStep > 0) { choke -= this.chokeStep; if (choke < 0) choke = 0; out *= choke; }
      outL[at + i] += out * this.gL;
      outR[at + i] += out * this.gR;
      age++;
    }
    this.ph1 = ph1; this.ph2 = ph2; this.pe = pe; this.envB = envB; this.envB2 = envB2;
    this.envN = envN; this.envC = envC; this.burstVal = burst;
    this.ic1 = Math.abs(ic1) > 1e-20 ? ic1 : 0;
    this.ic2 = Math.abs(ic2) > 1e-20 ? ic2 : 0;
    if (!(this.ic1 === this.ic1) || !(this.ic2 === this.ic2)) { this.ic1 = 0; this.ic2 = 0; }
    this.rng = rng; this.age = age; this.att = att; this.choke = choke;
    const noiseDone = age >= burstEnd && (envN <= OFF || this.nAmp === 0);
    if ((envB <= OFF && noiseDone && envC <= OFF) || (this.chokeStep > 0 && choke <= 0)) this.active = false;
  }
}

/** One hit of a pad that plays a sound from the sound bank. */
class SampleHit {
  constructor() {
    this.active = false;
    this.pad = -1;
    this.order = 0;
    this.group = 0;
    this.choke = 1;
    this.chokeStep = 0;
    /** @type {Float32Array[]|null} the level of the sound being read */
    this.chans = null;
    /** read position in samples of that level, and how far it moves per output sample */
    this.x = 0;
    this.step = 1;
    /** where the sound ends, in samples of that level */
    this.end = 0;
    this.age = 0;
    this.edge = 1;
    /** Decay under 1: full level until fadeFrom output samples, silent at fadeTo */
    this.fadeFrom = Infinity;
    this.fadeTo = Infinity;
    this.gL = 0; this.gR = 0;
    this.push = 0; this.after = 1;
  }

  /**
   * Adds this hit into the buffers.
   * @param {Float32Array} outL
   * @param {Float32Array} outR
   * @param {number} at
   * @param {number} n
   * @returns {void}
   */
  render(outL, outR, at, n) {
    const chans = /** @type {Float32Array[]} */ (this.chans);
    const c0 = chans[0];
    const c1 = chans.length > 1 ? chans[1] : chans[0];
    let x = this.x, age = this.age, choke = this.choke;
    const step = this.step, end = this.end, edge = this.edge;
    for (let i = 0; i < n; i++) {
      if (x >= end) { this.active = false; break; }
      let l = readAt(c0, x);
      let r = c1 === c0 ? l : readAt(c1, x);
      let e = age < edge ? age / edge : 1;
      const rem = (end - x) / step;
      if (rem < edge) e *= rem / edge;
      if (age >= this.fadeFrom) e *= age >= this.fadeTo ? 0 : 1 - (age - this.fadeFrom) / (this.fadeTo - this.fadeFrom);
      if (this.push !== 0) { l = softClip(l * this.push) * this.after; r = softClip(r * this.push) * this.after; }
      if (this.chokeStep > 0) { choke -= this.chokeStep; if (choke < 0) choke = 0; e *= choke; }
      outL[at + i] += l * e * this.gL;
      outR[at + i] += r * e * this.gR;
      x += step;
      age++;
    }
    this.x = x; this.age = age; this.choke = choke;
    if (age >= this.fadeTo || (this.chokeStep > 0 && choke <= 0)) this.active = false;
  }
}

export class DrumTrack {
  /**
   * @param {string} id
   * @param {number} sampleRate
   * @param {any} numbers                    data/tuning.json "engine"
   * @param {{pads: {id: string, name: string}[], params: ParamDef[]}} drumDefs   Defs.drums
   * @param {number} block
   * @param {import('./soundBank.js').SoundBank} [bank]   the sound bank, for pads that play a sound
   */
  constructor(id, sampleRate, numbers, drumDefs, block, bank) {
    this.id = id;
    this.sr = sampleRate;
    /** the song's pan law is the even one (song format 9; the processor sets it) */
    this.panEven = false;
    /** the pan of the note being hit (song format 9), added to its pad's pan */
    this.notePan = 0;
    this.numbers = numbers;
    this.dn = numbers.drums;
    this.map = makeParamMap(drumDefs.params);
    this.base = new Float64Array(this.map.count);
    this.pads = drumDefs.pads.map((p) => p.id);
    /** @type {any[]} each pad's natural numbers from tuning.json (null for a pad it does not know) */
    this.models = this.pads.map((p) => this.dn.pads[p] || null);
    // Each pad's natural gain, and the whole drum machine's output level (both in tuning.json).
    const out = Math.pow(10, (this.dn.outputDb || 0) / 20);
    this.padGain = this.models.map((m) => (m && typeof m.gainDb === 'number' ? Math.pow(10, m.gainDb / 20) : 1) * out);
    /** @type {Object<string, number>[]} */
    this.padSlots = this.pads.map((p) => {
      /** @type {Object<string, number>} */
      const s = {};
      for (const key of ['level', 'pan', 'tune', 'decay', 'tone', 'snap', 'color', 'type', 'drive', 'sweep', 'sweepTime',
        'group', 'cuts', 'selfCut', 'velPitch', 'velDecay', 'velTone']) {
        const i = this.map.index[p + '.' + key];
        s[key] = i === undefined ? -1 : i;
      }
      return s;
    });
    /** @param {string} key @returns {number} */
    const kit = (key) => { const i = this.map.index['kit.' + key]; return i === undefined ? -1 : i; };
    this.kitSlots = { volume: kit('volume'), tune: kit('tune'), decay: kit('decay'), drive: kit('drive') };
    this.bellRatios = [1, this.dn.bellRatio];
    this.openHat = this.pads.indexOf('hatOpen');
    this.closedHat = this.pads.indexOf('hatClosed');
    /** @type {DrumVoice[]} */
    this.voices = [];
    // A few spare voices: when every voice is busy, the oldest hit fades out on its own voice
    // while the new hit starts on a spare one (so a stolen hit never stops with a step).
    const pool = this.dn.voicesPerTrack + (this.dn.spareVoices || 0);
    for (let i = 0; i < pool; i++) this.voices.push(new DrumVoice(i + 7));
    this.nextOrder = 0;
    this.problems = 0;
    this.driveNow = 0;
    this.volNow = -1;
    this.block = block;
    /** @type {import('./soundBank.js').SoundBank|null} */
    this.bank = bank || null;
    /** per pad: the key of the bank sound it plays, or '' (its drum voice) */
    this.padKeys = this.pads.map(() => '');
    /** @type {SampleHit[]} */
    this.hits = [];
    if (this.bank) for (let i = 0; i < this.dn.voicesPerTrack + (this.dn.spareVoices || 0); i++) this.hits.push(new SampleHit());
    const sn = numbers.sampler || {};
    this.edgeSamples = Math.max(1, ((typeof sn.edgeMs === 'number' ? sn.edgeMs : 0.5) * sampleRate) / 1000);
    this.decayKnee = typeof sn.padDecayKnee === 'number' ? sn.padDecayKnee : 0.7;
    this.maxStep = typeof sn.maxStep === 'number' ? sn.maxStep : 64;
  }

  /**
   * @param {number} slot
   * @param {number} fallback
   * @returns {number}
   */
  get(slot, fallback) {
    return slot >= 0 ? this.base[slot] : fallback;
  }

  /**
   * @param {Track} track
   * @returns {void}
   */
  load(track) {
    for (let i = 0; i < this.map.count; i++) {
      const def = this.map.defs[i];
      const v = track.params ? track.params[def.id] : undefined;
      this.base[i] = typeof v === 'number' && Number.isFinite(v) ? v : def.default;
    }
    if (this.volNow < 0) this.volNow = this.get(this.kitSlots.volume, 0.8);
    // Pads that play a bank sound (asked for now when the bank does not have it yet).
    const ps = track.padSounds && typeof track.padSounds === 'object' ? track.padSounds : {};
    for (let p = 0; p < this.pads.length; p++) {
      const key = Object.prototype.hasOwnProperty.call(ps, this.pads[p]) ? soundKey(ps[this.pads[p]]) : '';
      this.padKeys[p] = this.bank ? key : '';
      if (this.bank && key !== '') this.bank.want(key);
    }
  }

  /**
   * A pad or kit knob. It is read at the next hit (and volume and drive glide), so it never clicks.
   * @param {string} id
   * @param {number} value
   * @returns {void}
   */
  setParam(id, value) {
    const i = this.map.index[id];
    if (i !== undefined && Number.isFinite(value)) this.base[i] = value;
  }

  /** @returns {number} */
  activeCount() {
    let c = 0;
    for (const v of this.voices) if (v.active) c++;
    for (const h of this.hits) if (h.active) c++;
    return c;
  }

  /**
   * Hits the pad `pitch - 36`.
   * @param {number} pitch
   * @param {number} vel
   * @param {number} [pan]   the note's own pan, -1..1, on top of the pad's (song format 9; left out = 0).
   *                         A hit has no release and no slide: a note's release and slide do nothing here.
   * @returns {void}
   */
  noteOn(pitch, vel, pan) {
    this.notePan = pan === undefined ? 0 : pan;
    const pad = pitch - 36;
    if (pad < 0 || pad >= this.pads.length) return;
    // A pad that plays a sound from the bank.
    if (this.padKeys[pad] !== '') { this.hitSound(pad, vel); return; }
    if (!this.models[this.typeOf(pad)]) return;
    this.chokeFor(pad);
    let voice = null;
    for (const v of this.voices) if (!v.active) { voice = v; break; }
    if (!voice) {
      // No spare voice left either (very fast playing): the hit that has faded the most is reused.
      voice = this.voices[0];
      for (const v of this.voices) if (v.chokeStep > 0 && (voice.chokeStep === 0 || v.choke < voice.choke)) voice = v;
      if (voice.chokeStep === 0) for (const v of this.voices) if (v.order < voice.order) voice = v;
    }
    this.trigger(voice, pad, Math.max(0, Math.min(1, vel)));
  }

  /**
   * Before a pad's hit: its choke groups, and room when every voice is busy. Drum hits and bank
   * sound hits are treated alike (with no sound hits ringing this is exactly the old rule).
   * @param {number} pad
   * @returns {void}
   */
  chokeFor(pad) {
    const chokeSamples = (this.dn.chokeMs * this.sr) / 1000;
    const hits = this.hits;
    // Choke groups: this hit silences every ringing hit of another pad whose group is the one
    // this pad cuts (a closed hat cutting the open hat), and its own older hits if set to.
    const cuts = this.cutsOf(pad);
    if (cuts > 0) {
      for (const v of this.voices) if (v.active && v.pad !== pad && v.group === cuts && v.chokeStep === 0) { v.choke = 1; v.chokeStep = 1 / chokeSamples; }
      for (const h of hits) if (h.active && h.pad !== pad && h.group === cuts && h.chokeStep === 0) { h.choke = 1; h.chokeStep = 1 / chokeSamples; }
    }
    const S = this.padSlots[pad];
    if (S.selfCut >= 0 && this.base[S.selfCut] >= 0.5) {
      for (const v of this.voices) if (v.active && v.pad === pad && v.chokeStep === 0) { v.choke = 1; v.chokeStep = 1 / chokeSamples; }
      for (const h of hits) if (h.active && h.pad === pad && h.chokeStep === 0) { h.choke = 1; h.chokeStep = 1 / chokeSamples; }
    }
    // Every voice busy: the oldest hit (it has faded the most) fades out quickly.
    let sounding = 0;
    for (const v of this.voices) if (v.active && v.chokeStep === 0) sounding++;
    for (const h of hits) if (h.active && h.chokeStep === 0) sounding++;
    if (sounding >= this.dn.voicesPerTrack) {
      /** @type {DrumVoice|SampleHit|null} */
      let oldest = null;
      for (const v of this.voices) if (v.active && v.chokeStep === 0 && (!oldest || v.order < oldest.order)) oldest = v;
      for (const h of hits) if (h.active && h.chokeStep === 0 && (!oldest || h.order < oldest.order)) oldest = h;
      if (oldest) { oldest.choke = 1; oldest.chokeStep = 1 / chokeSamples; }
    }
  }

  /**
   * One hit of a pad that plays a bank sound. A sound that is not in the bank (yet) is silence.
   * @param {number} pad
   * @param {number} velIn
   * @returns {void}
   */
  hitSound(pad, velIn) {
    const sound = this.bank ? this.bank.get(this.padKeys[pad]) : null;
    if (!sound || sound.frames < 2) return;
    this.chokeFor(pad);
    let h = null;
    for (const x of this.hits) if (!x.active) { h = x; break; }
    if (!h) {
      // No spare left (very fast playing): the hit that has faded the most is reused.
      h = this.hits[0];
      for (const x of this.hits) if (x.chokeStep > 0 && (h.chokeStep === 0 || x.choke < h.choke)) h = x;
      if (h.chokeStep === 0) for (const x of this.hits) if (x.order < h.order) h = x;
    }
    const vel = Math.max(0, Math.min(1, velIn));
    const S = this.padSlots[pad];
    const K = this.kitSlots;
    const soft = vel - 1;
    const st = this.get(S.tune, 0) + this.get(K.tune, 0) + this.get(S.velPitch, 0) * soft * this.dn.velPitchSt;
    let step = (sound.rate / this.sr) * Math.pow(2, st / 12);
    if (step > this.maxStep) step = this.maxStep;
    const k = levelFor(step, sound.levels.length);
    h.chans = sound.levels[k];
    h.step = step / (1 << k);
    h.end = h.chans[0].length;
    h.x = 0;
    h.age = 0;
    h.edge = this.edgeSamples;
    let dm = this.get(S.decay, 1) * this.get(K.decay, 1);
    const velDecay = this.get(S.velDecay, 0);
    if (velDecay !== 0) dm *= Math.max(0.1, 1 + velDecay * soft * this.dn.velDecayRange);
    // Decay under 1 shortens the sound: full level, then a fade to nothing at the shorter end.
    if (dm < 1) {
      const len = sound.frames / step;
      h.fadeTo = Math.max(2, len * dm);
      h.fadeFrom = h.fadeTo * this.decayKnee;
    } else { h.fadeFrom = Infinity; h.fadeTo = Infinity; }
    const drive = this.get(S.drive, 0);
    if (drive > 1e-4) { h.push = 1 + drive * this.dn.driveMax; h.after = 1 / Math.sqrt(h.push); } else { h.push = 0; h.after = 1; }
    const level = this.get(S.level, 0.8) * (0.2 + 0.8 * vel) * Math.pow(10, (this.dn.outputDb || 0) / 20);
    const pan = Math.max(-1, Math.min(1, this.notePan !== 0 ? this.get(S.pan, 0) + this.notePan : this.get(S.pan, 0)));
    h.gL = level * panGainLeft(pan, this.panEven);
    h.gR = level * panGainRight(pan, this.panEven);
    h.active = true;
    h.pad = pad;
    h.order = this.nextOrder++;
    h.group = this.groupOf(pad);
    h.choke = 1;
    h.chokeStep = 0;
  }

  /**
   * The drum a pad plays: a pad index (its own unless the pad was set to another drum type).
   * @param {number} pad
   * @returns {number}
   */
  typeOf(pad) {
    const slot = this.padSlots[pad].type;
    if (slot < 0) return pad;
    const t = Math.round(this.base[slot]);
    return t >= 0 && t < this.pads.length ? t : pad;
  }

  /**
   * The choke group a pad is in (0 = none). Without the param in the data: the open hat is in group 1.
   * @param {number} pad
   * @returns {number}
   */
  groupOf(pad) {
    const slot = this.padSlots[pad].group;
    return slot >= 0 ? Math.round(this.base[slot]) : (pad === this.openHat ? 1 : 0);
  }

  /**
   * The choke group a pad cuts (0 = none). Without the param in the data: the closed hat cuts group 1.
   * @param {number} pad
   * @returns {number}
   */
  cutsOf(pad) {
    const slot = this.padSlots[pad].cuts;
    return slot >= 0 ? Math.round(this.base[slot]) : (pad === this.closedHat ? 1 : 0);
  }

  /** Drum hits play out by themselves: letting go of the key does nothing. @returns {void} */
  noteOff() {}

  /** Every hit fades out quickly. @returns {void} */
  allOff() {
    const steps = 1 / ((this.numbers.panicFadeMs * this.sr) / 1000);
    for (const v of this.voices) if (v.active && v.chokeStep === 0) { v.choke = 1; v.chokeStep = steps; }
    for (const h of this.hits) if (h.active && h.chokeStep === 0) { h.choke = 1; h.chokeStep = steps; }
  }

  /**
   * A short noise click at the start of a hit.
   * @param {DrumVoice} v
   * @param {number} amount
   * @param {number} ms
   * @returns {void}
   */
  click(v, amount, ms) {
    v.clickAmp = amount;
    v.envC = 1;
    v.coefC = decayCoef(ms, this.sr);
  }

  /**
   * Sets up the square waves of the "metal" source.
   * @param {DrumVoice} v
   * @param {number[]} ratios
   * @param {number} base  Hz
   * @returns {void}
   */
  metal(v, ratios, base) {
    v.mCount = Math.min(6, ratios.length);
    for (let j = 0; j < v.mCount; j++) { v.mF[j] = Math.min(0.45, (base * ratios[j]) / this.sr); v.mPh[j] = (j * 0.37) % 1; }
  }

  /**
   * Sets a voice up for one hit of a pad.
   * @param {DrumVoice} v
   * @param {number} pad
   * @param {number} vel
   * @returns {void}
   */
  trigger(v, pad, vel) {
    const sr = this.sr;
    const type = this.typeOf(pad);
    const m = this.models[type];
    const S = this.padSlots[pad];
    const K = this.kitSlots;
    // How much a softer hit changes things (0 at a full hit, -1 at the softest).
    const soft = vel - 1;
    const velTone = this.get(S.velTone, 0);
    let tone = this.get(S.tone, 0.5);
    if (velTone !== 0) tone = Math.max(0, Math.min(1, tone + velTone * soft * this.dn.velToneRange));
    const snap = this.get(S.snap, 0.5);
    const color = this.get(S.color, 0.5);
    const velPitch = this.get(S.velPitch, 0);
    const pitchMul = velPitch !== 0
      ? Math.pow(2, (this.get(S.tune, 0) + this.get(K.tune, 0) + velPitch * soft * this.dn.velPitchSt) / 12)
      : Math.pow(2, (this.get(S.tune, 0) + this.get(K.tune, 0)) / 12);
    const velDecay = this.get(S.velDecay, 0);
    let dm = this.get(S.decay, 1) * this.get(K.decay, 1);
    if (velDecay !== 0) dm *= Math.max(0.1, 1 + velDecay * soft * this.dn.velDecayRange);
    const bright = 0.7 + 0.6 * vel;
    const hz = (m.hz || 100) * pitchMul;
    v.active = true;
    v.pad = pad;
    v.order = this.nextOrder++;
    v.age = 0;
    v.att = 0;
    v.attLen = Math.max(1, (this.dn.attackMs * sr) / 1000);
    v.choke = 1;
    v.chokeStep = 0;
    v.ph1 = 0; v.ph2 = 0; v.pe = 1; v.sweep = 0; v.peCoef = 0;
    v.f1 = hz / sr; v.f2 = 0; v.body2 = 0; v.bodyAmp = 1;
    v.envB = 0; v.coefB = 0; v.envB2 = 0; v.coefB2 = 0;
    v.nAmp = 0; v.envN = 0; v.coefN = 0; v.noiseMix = 1; v.metalMix = 0; v.mCount = 0;
    v.bursts = 0; v.burstLen = 1; v.burstVal = 0; v.burstCoef = 0;
    v.clickAmp = 0; v.envC = 0; v.coefC = 0;
    v.group = this.groupOf(pad);
    v.mSweep = 0;
    const model = m.model;
    const click = (m.clickMs || 2);
    if (model === 'kick') {
      v.envB = 1; v.coefB = decayCoef(m.decayMs * dm, sr);
      v.sweep = (m.sweep - 1) * (0.3 + tone * 1.4);
      v.peCoef = decayCoef(m.sweepMs * (0.5 + color), sr);
      this.click(v, snap * 0.7, click);
    } else if (model === 'snare') {
      v.envB = 1; v.coefB = decayCoef(m.bodyMs * dm, sr);
      v.bodyAmp = 1 - color * 0.6;
      v.f2 = (hz * m.ratio) / sr; v.body2 = 0.6 * v.bodyAmp; v.envB2 = 1; v.coefB2 = decayCoef(m.bodyMs * 0.7 * dm, sr);
      v.sweep = 0.3; v.peCoef = decayCoef(12, sr);
      v.nAmp = 0.35 + color * 0.65; v.envN = 1; v.coefN = decayCoef(m.decayMs * dm, sr);
      v.setFilter(sr, m.noiseHz * (0.5 + tone) * bright, 1.2, HIGH);
      this.click(v, snap * 0.3, click);
    } else if (model === 'clap') {
      v.nAmp = 1; v.envN = 1; v.coefN = decayCoef(m.decayMs * dm * (0.5 + color), sr);
      v.bursts = m.bursts; v.burstLen = Math.max(1, Math.round((m.burstMs * (0.6 + snap * 0.8) * sr) / 1000));
      v.burstCoef = decayCoef(m.burstMs * 1.5, sr);
      v.setFilter(sr, m.noiseHz * (0.6 + tone * 0.8) * bright, 0.8, BAND);
    } else if (model === 'rim') {
      v.envB = 1; v.coefB = decayCoef(m.decayMs * dm, sr); v.bodyAmp = 0.7;
      v.nAmp = 0.3 + color * 0.4; v.envN = 1; v.coefN = decayCoef(15 * dm, sr);
      v.setFilter(sr, m.noiseHz * (0.5 + tone) * bright, 1, BAND);
      this.click(v, snap * 0.6, click);
    } else if (model === 'hat' || model === 'cymbal') {
      this.metal(v, this.dn.metalRatios, hz * (0.85 + tone * 0.3));
      v.metalMix = model === 'hat' ? 0.3 + color * 0.7 : 0.5 + color * 0.5;
      v.noiseMix = 1 - color * 0.6;
      v.nAmp = model === 'hat' ? 0.6 : 0.5; v.envN = 1; v.coefN = decayCoef(m.decayMs * dm, sr);
      v.setFilter(sr, m.noiseHz * (model === 'hat' ? 0.6 + tone * 0.6 : 0.7 + tone * 0.6) * bright, model === 'hat' ? 1 : 1.2, HIGH);
      this.click(v, snap * 0.3, click);
    } else if (model === 'tom') {
      v.envB = 1; v.coefB = decayCoef(m.decayMs * dm, sr);
      v.sweep = m.sweep * (0.5 + tone); v.peCoef = decayCoef(m.sweepMs, sr);
      v.nAmp = color * 0.3; v.envN = 1; v.coefN = decayCoef(60 * dm, sr);
      v.setFilter(sr, (1500 + tone * 2000) * bright, 1.4, LOW);
      this.click(v, snap * 0.4, click);
    } else if (model === 'bell') {
      this.metal(v, this.bellRatios, hz);
      v.noiseMix = 0; v.metalMix = 1;
      v.nAmp = 1.2; v.envN = 1; v.coefN = decayCoef(m.decayMs * dm * (0.6 + color * 0.8), sr);
      v.setFilter(sr, hz * 2 * (0.7 + tone * 0.6), 0.5, BAND);
    } else if (model === 'shaker') {
      v.nAmp = 0.7; v.envN = 1; v.coefN = decayCoef(m.decayMs * dm, sr);
      v.attLen = Math.max(1, (m.attackMs * (1.5 - snap) * sr) / 1000);
      v.setFilter(sr, m.noiseHz * (0.6 + tone * 0.6) * bright, 1.1, HIGH);
    }
    // The pad's extra pitch sweep: the body (and the metal tones) start that many semitones off
    // and settle on the note. A drum with no sweep of its own gets a plain one.
    const sweepSt = this.get(S.sweep, 0);
    const sweepTime = this.get(S.sweepTime, 1);
    if (sweepSt !== 0) {
      const extra = Math.pow(2, sweepSt / 12) - 1;
      if (v.peCoef === 0) v.peCoef = decayCoef(this.dn.sweepMs * sweepTime, sr);
      else if (sweepTime !== 1) v.peCoef = Math.pow(v.peCoef, 1 / sweepTime);
      v.sweep += extra;
      if (v.mCount > 0) v.mSweep = extra;
    } else if (sweepTime !== 1 && v.peCoef > 0) v.peCoef = Math.pow(v.peCoef, 1 / sweepTime);
    const drive = this.get(S.drive, 0);
    if (drive > 1e-4) { v.push = 1 + drive * this.dn.driveMax; v.after = 1 / Math.sqrt(v.push); } else { v.push = 0; v.after = 1; }
    // Each kind of drum has its own natural gain (tuning.json), so the default kit is balanced.
    const level = this.get(S.level, 0.8) * (0.2 + 0.8 * vel) * this.padGain[type];
    const pan = Math.max(-1, Math.min(1, this.notePan !== 0 ? this.get(S.pan, 0) + this.notePan : this.get(S.pan, 0)));
    v.gL = level * panGainLeft(pan, this.panEven);
    v.gR = level * panGainRight(pan, this.panEven);
  }

  /**
   * Makes one block of every hit into outL / outR (added), then the kit's drive and volume.
   * @param {Float32Array} outL
   * @param {Float32Array} outR
   * @param {number} n
   * @param {number} at
   * @returns {number} hits still sounding
   */
  render(outL, outR, n, at) {
    let sounding = 0;
    for (const v of this.voices) {
      if (!v.active) continue;
      v.render(outL, outR, at, n);
      if (v.active) sounding++;
    }
    for (const h of this.hits) {
      if (!h.active) continue;
      h.render(outL, outR, at, n);
      if (h.active) sounding++;
    }
    const share = Math.min(1, n / Math.max(1, (this.numbers.smoothMs * this.sr) / 1000));
    const vol0 = this.volNow;
    const drive0 = this.driveNow;
    this.volNow += (this.get(this.kitSlots.volume, 0.8) - this.volNow) * share;
    this.driveNow += (this.get(this.kitSlots.drive, 0) - this.driveNow) * share;
    const dv = (this.volNow - vol0) / n;
    const dd = (this.driveNow - drive0) / n;
    let vol = vol0, drive = drive0;
    for (let i = at; i < at + n; i++) {
      vol += dv;
      drive += dd;
      let l = outL[i], r = outR[i];
      if (drive > 1e-4) {
        const push = 1 + drive * 5;
        const after = 1 / Math.sqrt(push);
        l = softClip(l * push) * after;
        r = softClip(r * push) * after;
      }
      outL[i] = l * vol;
      outR[i] = r * vol;
    }
    return sounding;
  }
}
