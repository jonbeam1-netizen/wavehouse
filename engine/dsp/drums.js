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
// Item 61 added more drum types (data/drumParams.json "types", numbers in tuning.json), each a
// model of its own or one of the above with other numbers:
//   boom   (long boom)   tone: punch (start jump)  snap: click   color: glide down into the note
//   punch  (punch kick)  tone: pitch drop depth    snap: beater tick   color: knock
//   snap   (finger snap) tone: brightness          snap: click   color: high body tone
//   clap   (room clap)   as the clap, more claps and a longer room
//   snare  (crack)       as the snare, tuned up with a ringing shell
//   dusty  (dusty hat)   tone: brightness          snap: click   color: grain (a lower sample rate)
//   ride                 tone: brightness          snap: stick   color: the bell's ping
//   cymbal (crash)       as the cymbal, with metal ratios of its own
//   hand   (conga, bongo) tone: pitch drop         snap: slap    color: muted to open
//   cowbell              tone: brightness          snap: click   color: length
//   clave                tone: a lower second tone (wood block)   snap: click   color: length
//   tamb   (tambourine)  tone: brightness          snap: gaps between the jingles   color: tail
//   swell                tone: how bright it ends  snap: -       color: metal against noise;
//                        decay sets how long it grows
// They use a few extra parts of a voice (a slow glide of the body, a noise swell with a moving
// filter, a sample-and-hold grain); the first twelve never switch those on, so they play exactly
// as before.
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
// Item 145: a drum type whose numbers say { model: 'layered', recipe } is played by the layered
// voice of drumLayers.js instead (its own pool of voices; the old models above are untouched, so a
// kit without a layered type plays exactly as before). The pad knobs work on it the same way.
//
// A pad may instead play a sound from the sound bank (song format 6: track.padSounds), as a
// one-shot: a SampleHit below, using the pad's level, pan, tune (and the kit's), decay (under 1 it
// shortens the sound with a fade; the sound is never longer than it is), drive, velocity to pitch
// and length, and its choke groups. A pad without a sound entry plays exactly as before.
import { makeParamMap } from './paramMap.js';
import { softClip } from './filter.js';
import { readAt, levelFor, layerFor } from './soundBank.js';
import { soundKey, panGainLeft, panGainRight } from '../../song/song.js';
import { LayeredVoice, compileRecipe, startHit, renderHit, makeScratch } from './drumLayers.js';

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
    // Parts only the newer drum types use (item 61); off, the voice plays exactly as before.
    /** a slow bend of the body into its note: its size (0 = none), level and fade */
    this.glide = 0; this.ge = 0; this.geCoef = 0;
    /** the noise grows for this many samples first (a swell), its filter moving by fMul every 16 */
    this.riseEnd = 0; this.fMul = 1; this.fHz = 0; this.fK = 0; this.fMax = 0;
    /** keeps every hold-th sample (a grainy, lower sample rate; 0 or 1 = off) */
    this.hold = 0; this.held = 0;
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
    let choke = this.choke, ge = this.ge, held = this.held;
    const k = this.k;
    let g = this.g;
    let a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2;
    const burstEnd = this.bursts * this.burstLen;
    const riseEnd = this.riseEnd;
    const mCount = this.mCount;
    const hold = this.hold;
    for (let i = 0; i < n; i++) {
      let out = 0;
      if (envB > OFF) {
        if (this.glide !== 0) {
          // A long boom: the body also slides slowly down into its note.
          ph1 += this.f1 * (1 + this.sweep * pe) * (1 + this.glide * ge);
          ge *= this.geCoef;
        } else ph1 += this.f1 * (1 + this.sweep * pe);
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
      } else if (age < riseEnd) {
        // A swell: the noise grows (and its filter opens) until riseEnd, then fades quickly.
        const r = age / riseEnd;
        e = r * r;
        if (this.fMul !== 1 && (age & 15) === 0) {
          this.fHz *= this.fMul;
          g = Math.tan(this.fK * Math.min(this.fHz, this.fMax));
          a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2;
        }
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
      if (hold > 1) {
        // A dusty hat: every hold-th sample is kept (a lower sample rate, with its grain).
        if (age % hold === 0) held = out;
        out = held;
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
    this.ge = ge; this.held = held; this.g = g;
    const noiseDone = age >= burstEnd && age >= riseEnd && (envN <= OFF || this.nAmp === 0);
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

/**
 * Item 147: a drum type id turned into a whole number (FNV-1a, 32 bits), the stable part of a
 * layered hit's variation seed.
 * @param {string} id
 * @returns {number}
 */
function idKey(id) {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h | 0;
}

export class DrumTrack {
  /**
   * @param {string} id
   * @param {number} sampleRate
   * @param {any} numbers                    data/tuning.json "engine"
   * @param {{pads: {id: string, name: string}[], types?: {id: string}[], params: ParamDef[]}} drumDefs   Defs.drums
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
    /** song format 16: the hit's own tuning in semitones (the sequencer's Pitch lane), on top of the pad's */
    this.noteSemis = 0;
    this.numbers = numbers;
    this.dn = numbers.drums;
    this.map = makeParamMap(drumDefs.params);
    this.base = new Float64Array(this.map.count);
    this.pads = drumDefs.pads.map((p) => p.id);
    // Every drum type a pad can play (a pad's "type" is an index into this): the pads' own drums
    // first, then the extra types of item 61 (Defs made before it have only the pads').
    const types = drumDefs.types && drumDefs.types.length ? drumDefs.types.map((t) => t.id) : this.pads;
    /** @type {any[]} each drum type's natural numbers from tuning.json (null for one it does not know) */
    this.models = types.map((p) => (Object.prototype.hasOwnProperty.call(this.dn.pads, p) && typeof this.dn.pads[p] === 'object' ? this.dn.pads[p] : null));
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
    // Item 145: the layered types' recipes, and voices for them only when the kit has one.
    const ln = this.dn.layered && typeof this.dn.layered === 'object' ? this.dn.layered : {};
    const book = this.dn.recipes && typeof this.dn.recipes === 'object' ? this.dn.recipes : {};
    /** @type {(import('./drumLayers.js').CompiledRecipe|null)[]} */
    this.recipes = this.models.map((m) => {
      if (!m || m.model !== 'layered') return null;
      const r = typeof m.recipe === 'string' ? (Object.prototype.hasOwnProperty.call(book, m.recipe) ? book[m.recipe] : null) : m.recipe;
      return compileRecipe(r, ln);
    });
    const maxLayers = typeof ln.maxLayers === 'number' ? ln.maxLayers : 8;
    /** @type {LayeredVoice[]} */
    this.layered = [];
    if (this.recipes.some((r) => r !== null)) for (let i = 0; i < pool; i++) this.layered.push(new LayeredVoice(maxLayers));
    this.scratch = this.layered.length ? makeScratch(Math.max(128, block), maxLayers) : null;
    this.maxLayers = maxLayers;
    /** layered hits so far: each hit's variation seed */
    this.hitCount = 0;
    // Item 147: a layered hit's variation is seeded from its type's id (hashed), never from its
    // place in the list, so a sound varies the same way wherever the list puts it (the game, the
    // audition sheet and the checks agree). Old (non-layered) drums never read this.
    /** @type {Int32Array} each drum type's seed key: its id hashed */
    this.typeKeys = Int32Array.from(types, idKey);
    /** @type {import('./drumLayers.js').HitSetup} reused for every layered hit */
    this.setup = { sr: sampleRate, vel: 1, tone: 0.5, snap: 0.5, color: 0.5, pitchMul: 1, dm: 1, sweepSt: 0, sweepTime: 1,
      sweepMs: typeof this.dn.sweepMs === 'number' ? this.dn.sweepMs : 40, seed: 0, push: 0, after: 1,
      driveMax: typeof ln.satDriveMax === 'number' ? ln.satDriveMax : 8 };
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
    for (const v of this.layered) if (v.active) c++;
    return c;
  }

  /**
   * Hits the pad `pitch - 36`.
   * @param {number} pitch
   * @param {number} vel
   * @param {number} [pan]   the note's own pan, -1..1, on top of the pad's (song format 9; left out = 0).
   *                         A hit has no release and no slide: a note's release and slide do nothing here.
   * @param {number} [rel]   unused (a hit has no release)
   * @param {number} [slide] unused (a hit does not slide)
   * @param {number} [semis] the hit's own tuning in semitones, on top of the pad's (song format 16; left out = 0)
   * @returns {void}
   */
  noteOn(pitch, vel, pan, rel, slide, semis) {
    this.notePan = pan === undefined ? 0 : pan;
    this.noteSemis = semis === undefined || !Number.isFinite(semis) ? 0 : semis;
    const pad = pitch - 36;
    if (pad < 0 || pad >= this.pads.length) return;
    // A pad that plays a sound from the bank.
    if (this.padKeys[pad] !== '') { this.hitSound(pad, vel); return; }
    if (!this.models[this.typeOf(pad)]) return;
    // Item 145: a layered type plays on its own voices.
    const layeredType = this.typeOf(pad);
    if (this.models[layeredType].model === 'layered') {
      if (this.recipes[layeredType]) this.hitLayered(pad, layeredType, Math.max(0, Math.min(1, vel)));
      return;
    }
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
      for (const v of this.layered) if (v.active && v.pad !== pad && v.group === cuts && v.chokeStep === 0) { v.choke = 1; v.chokeStep = 1 / chokeSamples; }
    }
    const S = this.padSlots[pad];
    if (S.selfCut >= 0 && this.base[S.selfCut] >= 0.5) {
      for (const v of this.voices) if (v.active && v.pad === pad && v.chokeStep === 0) { v.choke = 1; v.chokeStep = 1 / chokeSamples; }
      for (const h of hits) if (h.active && h.pad === pad && h.chokeStep === 0) { h.choke = 1; h.chokeStep = 1 / chokeSamples; }
      for (const v of this.layered) if (v.active && v.pad === pad && v.chokeStep === 0) { v.choke = 1; v.chokeStep = 1 / chokeSamples; }
    }
    // Every voice busy: the oldest hit (it has faded the most) fades out quickly.
    let sounding = 0;
    for (const v of this.voices) if (v.active && v.chokeStep === 0) sounding++;
    for (const h of hits) if (h.active && h.chokeStep === 0) sounding++;
    for (const v of this.layered) if (v.active && v.chokeStep === 0) sounding++;
    if (sounding >= this.dn.voicesPerTrack) {
      /** @type {DrumVoice|SampleHit|LayeredVoice|null} */
      let oldest = null;
      for (const v of this.voices) if (v.active && v.chokeStep === 0 && (!oldest || v.order < oldest.order)) oldest = v;
      for (const h of hits) if (h.active && h.chokeStep === 0 && (!oldest || h.order < oldest.order)) oldest = h;
      for (const v of this.layered) if (v.active && v.chokeStep === 0 && (!oldest || v.order < oldest.order)) oldest = v;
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
    const whole = this.bank ? this.bank.get(this.padKeys[pad]) : null;
    if (!whole || whole.frames < 2) return;
    const vel = Math.max(0, Math.min(1, velIn));
    // Item 123: a recorded drum with velocity layers plays the layer for this velocity, at its own
    // recorded loudness (moved a little inside the layer); any other sound is one sound made softer.
    let sound = whole;
    let velGain = 0.2 + 0.8 * vel;
    if (whole.layers) {
      const pick = layerFor(whole.layers, vel, typeof this.dn.layerSpanDb === 'number' ? this.dn.layerSpanDb : 3);
      sound = pick.sound;
      velGain = pick.gain;
      if (sound.frames < 2) return;
    }
    this.chokeFor(pad);
    let h = null;
    for (const x of this.hits) if (!x.active) { h = x; break; }
    if (!h) {
      // No spare left (very fast playing): the hit that has faded the most is reused.
      h = this.hits[0];
      for (const x of this.hits) if (x.chokeStep > 0 && (h.chokeStep === 0 || x.choke < h.choke)) h = x;
      if (h.chokeStep === 0) for (const x of this.hits) if (x.order < h.order) h = x;
    }
    const S = this.padSlots[pad];
    const K = this.kitSlots;
    const soft = vel - 1;
    const st = this.get(S.tune, 0) + this.get(K.tune, 0) + this.get(S.velPitch, 0) * soft * this.dn.velPitchSt + this.noteSemis;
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
    const level = this.get(S.level, 0.8) * velGain * Math.pow(10, (this.dn.outputDb || 0) / 20);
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
   * Item 145: one hit of a pad whose drum type is layered (drumLayers.js), with every pad knob
   * read as for the old drums.
   * @param {number} pad
   * @param {number} type
   * @param {number} vel   0..1
   * @returns {void}
   */
  hitLayered(pad, type, vel) {
    const rec = /** @type {import('./drumLayers.js').CompiledRecipe} */ (this.recipes[type]);
    this.chokeFor(pad);
    let voice = null;
    for (const v of this.layered) if (!v.active) { voice = v; break; }
    if (!voice) {
      // No spare voice left (very fast playing): the hit that has faded the most is reused.
      voice = this.layered[0];
      for (const v of this.layered) if (v.chokeStep > 0 && (voice.chokeStep === 0 || v.choke < voice.choke)) voice = v;
      if (voice.chokeStep === 0) for (const v of this.layered) if (v.order < voice.order) voice = v;
    }
    const S = this.padSlots[pad];
    const K = this.kitSlots;
    const soft = vel - 1;
    const s = this.setup;
    s.vel = vel;
    const velTone = this.get(S.velTone, 0);
    s.tone = this.get(S.tone, 0.5);
    if (velTone !== 0) s.tone = Math.max(0, Math.min(1, s.tone + velTone * soft * this.dn.velToneRange));
    s.snap = this.get(S.snap, 0.5);
    s.color = this.get(S.color, 0.5);
    s.pitchMul = Math.pow(2, (this.get(S.tune, 0) + this.get(K.tune, 0) + this.get(S.velPitch, 0) * soft * this.dn.velPitchSt + this.noteSemis) / 12);
    let dm = this.get(S.decay, 1) * this.get(K.decay, 1);
    const velDecay = this.get(S.velDecay, 0);
    if (velDecay !== 0) dm *= Math.max(0.1, 1 + velDecay * soft * this.dn.velDecayRange);
    s.dm = dm;
    s.sweepSt = this.get(S.sweep, 0);
    s.sweepTime = this.get(S.sweepTime, 1);
    s.seed = (Math.imul(this.hitCount, 7919) + Math.imul(this.typeKeys[type], 104729) + 1) | 0;
    this.hitCount++;
    const drive = this.get(S.drive, 0);
    if (drive > 1e-4) { s.push = 1 + drive * this.dn.driveMax; s.after = 1 / Math.sqrt(s.push); } else { s.push = 0; s.after = 1; }
    const gain = startHit(voice, rec, s);
    voice.pad = pad;
    voice.order = this.nextOrder++;
    voice.group = this.groupOf(pad);
    voice.choke = 1;
    voice.chokeStep = 0;
    const level = this.get(S.level, 0.8) * gain * this.padGain[type];
    const pan = Math.max(-1, Math.min(1, this.notePan !== 0 ? this.get(S.pan, 0) + this.notePan : this.get(S.pan, 0)));
    voice.gL = level * panGainLeft(pan, this.panEven);
    voice.gR = level * panGainRight(pan, this.panEven);
  }

  /**
   * The drum a pad plays: an index into the drum types (its own unless the pad was set to another).
   * @param {number} pad
   * @returns {number}
   */
  typeOf(pad) {
    const slot = this.padSlots[pad].type;
    if (slot < 0) return pad;
    const t = Math.round(this.base[slot]);
    return t >= 0 && t < this.models.length ? t : pad;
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
    for (const v of this.layered) if (v.active && v.chokeStep === 0) { v.choke = 1; v.chokeStep = steps; }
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
      ? Math.pow(2, (this.get(S.tune, 0) + this.get(K.tune, 0) + velPitch * soft * this.dn.velPitchSt + this.noteSemis) / 12)
      : Math.pow(2, (this.get(S.tune, 0) + this.get(K.tune, 0) + this.noteSemis) / 12);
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
    v.glide = 0; v.ge = 0; v.geCoef = 0;
    v.riseEnd = 0; v.fMul = 1; v.fHz = 0;
    v.hold = 0; v.held = 0;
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
      this.metal(v, m.ratios || this.dn.metalRatios, hz * (0.85 + tone * 0.3));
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
    } else this.triggerMore(v, m, model, { tone, snap, color, dm, hz, bright, click });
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
    // A drum type with saturation of its own (the long boom) adds it to the pad's drive.
    if (typeof m.sat === 'number' && m.sat > 0) { v.push = (v.push || 1) + m.sat; v.after = 1 / Math.sqrt(v.push); }
    // Each kind of drum has its own natural gain (tuning.json), so the default kit is balanced.
    const level = this.get(S.level, 0.8) * (0.2 + 0.8 * vel) * this.padGain[type];
    const pan = Math.max(-1, Math.min(1, this.notePan !== 0 ? this.get(S.pan, 0) + this.notePan : this.get(S.pan, 0)));
    v.gL = level * panGainLeft(pan, this.panEven);
    v.gR = level * panGainRight(pan, this.panEven);
  }

  /**
   * Sets a voice up for one hit of the drum types added in item 61 (the models the first twelve
   * do not use; see the list at the top of this file). Every number comes from tuning.json.
   * @param {DrumVoice} v
   * @param {any} m          the type's numbers
   * @param {string} model
   * @param {{tone: number, snap: number, color: number, dm: number, hz: number, bright: number, click: number}} k
   *        the pad's knobs as this hit reads them, its decay multiple, pitch (Hz), brightness from
   *        velocity and click length (ms)
   * @returns {void}
   */
  triggerMore(v, m, model, k) {
    const sr = this.sr;
    const { tone, snap, color, dm, hz, bright, click } = k;
    if (model === 'boom') {
      // A long, deep boom: a sine with a short jump at the start, a slow glide down into its note
      // and saturation of its own (m.sat), so it is heard on small speakers too.
      v.envB = 1; v.coefB = decayCoef(m.decayMs * dm, sr);
      v.sweep = (m.sweep - 1) * (0.2 + tone * 1.6);
      v.peCoef = decayCoef(m.sweepMs, sr);
      v.glide = Math.pow(2, (color * m.glideSt) / 12) - 1;
      v.ge = 1; v.geCoef = decayCoef(m.glideMs, sr);
      this.click(v, snap * 0.5, click);
    } else if (model === 'punch') {
      // A club kick in layers: a sine with a fast deep drop, a short knock above it, and the
      // beater's tick of band-filtered noise on top.
      v.envB = 1; v.coefB = decayCoef(m.decayMs * dm, sr);
      v.sweep = (m.sweep - 1) * (0.3 + tone * 1.4);
      v.peCoef = decayCoef(m.sweepMs, sr);
      v.f2 = (hz * m.ratio) / sr; v.body2 = color * 0.8; v.envB2 = 1; v.coefB2 = decayCoef(m.knockMs * dm, sr);
      v.nAmp = snap * 0.6; v.envN = 1; v.coefN = decayCoef(m.tickMs, sr);
      v.setFilter(sr, m.noiseHz * bright, 0.9, BAND);
      this.click(v, snap * 0.3, click);
    } else if (model === 'snap') {
      // A finger snap: one sharp burst of narrow, ringing noise over a short high tone.
      v.envB = 1; v.coefB = decayCoef(m.bodyMs * dm, sr); v.bodyAmp = color * 0.6;
      v.nAmp = 1; v.envN = 1; v.coefN = decayCoef(m.decayMs * dm, sr);
      v.setFilter(sr, m.noiseHz * (0.6 + tone * 0.8) * bright, 0.45, BAND);
      this.click(v, snap * 0.8, click);
    } else if (model === 'dusty') {
      // A dusty hat: metal and noise through a softer band, kept at a lower sample rate for grain.
      this.metal(v, m.ratios || this.dn.metalRatios, hz * (0.85 + tone * 0.3));
      v.metalMix = 0.45; v.noiseMix = 0.8;
      v.nAmp = 0.8; v.envN = 1; v.coefN = decayCoef(m.decayMs * dm, sr);
      v.setFilter(sr, m.noiseHz * (0.6 + tone * 0.6) * bright, 1.4, BAND);
      v.hold = 1 + Math.round((color * m.holdMax * sr) / 48000);
      this.click(v, snap * 0.3, click);
    } else if (model === 'ride') {
      // A ride: a long, even metal wash, the tick of the stick, and the ping of its bell (two
      // sines) under it.
      this.metal(v, m.ratios, hz * (0.85 + tone * 0.3));
      v.metalMix = 0.75; v.noiseMix = 0.35;
      v.nAmp = 0.5; v.envN = 1; v.coefN = decayCoef(m.decayMs * dm, sr);
      v.setFilter(sr, m.noiseHz * (0.7 + tone * 0.6) * bright, 1.2, HIGH);
      v.f1 = (hz * m.pingRatio) / sr; v.envB = 1; v.coefB = decayCoef(m.pingMs * dm, sr); v.bodyAmp = color * 0.35;
      v.f2 = (hz * m.pingRatio * m.pingRatio2) / sr; v.body2 = color * 0.2; v.envB2 = 1; v.coefB2 = decayCoef(m.pingMs * 0.6 * dm, sr);
      this.click(v, snap * 0.4, click);
    } else if (model === 'hand') {
      // A hand drum: a tuned skin that drops a little in pitch, an overtone above it, and the
      // slap of the hand.
      const open = 0.4 + color * 1.2;
      v.envB = 1; v.coefB = decayCoef(m.decayMs * dm * open, sr);
      v.sweep = m.sweep * (0.3 + tone * 1.4); v.peCoef = decayCoef(m.sweepMs, sr);
      v.f2 = (hz * m.ratio) / sr; v.body2 = 0.35; v.envB2 = 1; v.coefB2 = decayCoef(m.decayMs * 0.35 * dm * open, sr);
      v.nAmp = snap * 0.7; v.envN = 1; v.coefN = decayCoef(m.slapMs, sr);
      v.setFilter(sr, m.noiseHz * bright, 0.8, BAND);
    } else if (model === 'cowbell') {
      // A cowbell: two square tones through a band filter; a quick drop just after the strike
      // (one "burst" down to m.ring), then the ring.
      this.metal(v, m.ratios, hz);
      v.noiseMix = 0; v.metalMix = 1;
      v.nAmp = 1; v.envN = m.ring; v.coefN = decayCoef(m.decayMs * dm * (0.5 + color), sr);
      v.bursts = 1; v.burstLen = Math.max(1, Math.round((m.strikeMs * sr) / 1000));
      v.burstCoef = Math.pow(m.ring, 1 / v.burstLen);
      v.setFilter(sr, hz * m.bandRatio * (0.7 + tone * 0.6), 0.7, BAND);
      this.click(v, snap * 0.3, click);
    } else if (model === 'clave') {
      // A clave: a short, pure high tone; tone adds a lower second tone (a hollow wood block).
      v.envB = 1; v.coefB = decayCoef(m.decayMs * dm * (0.5 + color), sr);
      v.f2 = (hz * m.ratio) / sr; v.body2 = tone * 0.7; v.envB2 = 1; v.coefB2 = decayCoef(m.decayMs * 1.2 * dm * (0.5 + color), sr);
      this.click(v, snap * 0.4, click);
    } else if (model === 'tamb') {
      // A tambourine: high metal jingles and noise, shaken in a few quick bursts, then their tail.
      this.metal(v, m.ratios, hz * (0.85 + tone * 0.3));
      v.metalMix = 0.7; v.noiseMix = 0.6;
      v.nAmp = 0.6; v.envN = 1; v.coefN = decayCoef(m.decayMs * dm * (0.5 + color), sr);
      v.bursts = m.bursts; v.burstLen = Math.max(1, Math.round((m.burstMs * (0.6 + snap * 0.8) * sr) / 1000));
      v.burstCoef = decayCoef(m.burstMs * 1.5, sr);
      v.setFilter(sr, m.noiseHz * (0.7 + tone * 0.6) * bright, 1, HIGH);
    } else if (model === 'swell') {
      // A swell: noise and metal that grow louder and brighter for the rise (decay sets its
      // length), then stop short, like a cymbal played backwards.
      this.metal(v, m.ratios || this.dn.metalRatios, hz);
      v.metalMix = color * 0.8; v.noiseMix = 1 - color * 0.5;
      v.nAmp = 0.7; v.envN = 1; v.coefN = decayCoef(m.decayMs, sr);
      v.riseEnd = Math.max(16, Math.round((m.riseMs * dm * sr) / 1000));
      const top = m.topHz * (0.5 + tone) * bright;
      v.setFilter(sr, m.startHz, 1.1, BAND);
      v.fHz = m.startHz; v.fK = Math.PI / sr; v.fMax = sr * 0.45;
      v.fMul = Math.pow(top / m.startHz, 16 / v.riseEnd);
    }
    // A type may ask for a softer start than the usual fade-in (very sharp hits: no click).
    if (typeof m.attackMs === 'number') v.attLen = Math.max(1, (m.attackMs * sr) / 1000);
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
    if (this.layered.length) {
      const sc = /** @type {import('./drumLayers.js').HitScratch} */ (this.scratch);
      if (sc.mix.length < n) this.scratch = makeScratch(n, this.maxLayers);
      for (const v of this.layered) {
        if (!v.active) continue;
        renderHit(v, outL, outR, at, n, this.sr, /** @type {import('./drumLayers.js').HitScratch} */ (this.scratch));
        if (v.active) sounding++;
      }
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
