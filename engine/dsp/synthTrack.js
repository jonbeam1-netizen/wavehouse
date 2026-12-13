// One synth track in the sound thread: its knobs (smoothed, so a turn never zippers), its mod
// routes, its drawn LFO shapes, which wavetable each oscillator plays, and its voices (who plays
// which note, mono and legato, and who gets stolen when there are too many).
// Everything here that makes memory runs from message handlers (a param change, a new patch),
// never from render(), which only reads.
import { SynthVoice, lfoRead } from './synthVoice.js';
import { toKnob, fromKnob, shapeCurve, KIND_NUMBER } from './paramMap.js';
import { OSC_COUNT } from './slots.js';
import { FILTER_COMB, FILTER_COMB_HOLLOW } from './filter.js';
import { halfbandTaps } from './fx/common.js';
import { RandomBank } from './randomSource.js';
import { panGainLeft, panGainRight } from '../../song/song.js';

/** @typedef {import('./paramMap.js').ParamMap} ParamMap */
/** @typedef {import('./slots.js').Slots} Slots */
/** @typedef {import('../tables/builder.js').BuiltTable} BuiltTable */
/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../song/song.js').Mod} Mod */
/** @typedef {import('../../song/song.js').LfoShape} LfoShape */

const MODE_POLY = 0;
const MODE_LEGATO = 2;
const LFO_FREE = 0;
const LFO_ONCE = 2;
/** 16th steps in a beat (the song's steps). */
const STEPS_PER_BEAT = 4;
/** Glide "only when notes overlap". */
const GLIDE_OVERLAP = 1;

/**
 * Things every synth track in the sound thread shares: scratch buffers (one voice is made at a
 * time, so they can be shared), the wavetables, the tempo and the tuning numbers.
 */
export class SynthShared {
  /**
   * @param {number} sampleRate
   * @param {any} numbers      data/tuning.json "engine"
   * @param {number} tableCount how many wavetables data/wavetables.json lists
   */
  constructor(sampleRate, numbers, tableCount) {
    this.sampleRate = sampleRate;
    this.numbers = numbers;
    const n = numbers.modBlock;
    this.block = n;
    this.b1L = new Float32Array(n); this.b1R = new Float32Array(n);
    this.b2L = new Float32Array(n); this.b2R = new Float32Array(n);
    this.dL = new Float32Array(n); this.dR = new Float32Array(n);
    this.tmpL = new Float32Array(n); this.tmpR = new Float32Array(n);
    this.dryL = new Float32Array(n); this.dryR = new Float32Array(n);
    // Warped oscillators and their FM source run at twice the rate, or four times at the High
    // quality: room for 4 x a block.
    this.modBuf = new Float32Array(n * 4);
    this.os2L = new Float32Array(n * 4); this.os2R = new Float32Array(n * 4);
    this.warpTaps = halfbandTaps(numbers.warpHalfbandTaps, numbers.warpHalfbandBeta);
    this.g3 = new Float64Array(3);
    /** @type {import('./filter.js').FilterContext} */
    this.filterContext = {
      sampleRate,
      minHz: numbers.filterMinHz,
      maxHz: sampleRate * numbers.filterMaxShare,
      driveMax: numbers.filterDriveMax,
      combMinHz: numbers.combMinHz,
      vowels: numbers.vowels,
      shelfMaxDb: numbers.shelfMaxDb || 18,
      peakMaxQ: numbers.peakMaxQ || 8,
      shelfMaxQ: numbers.shelfMaxQ || 4,
      phaserMinOct: numbers.phaserMinOct === undefined ? 0.3 : numbers.phaserMinOct,
      phaserMaxOct: numbers.phaserMaxOct || 2,
      formantCenter: numbers.formantCenter || 1000,
    };
    this.combLength = Math.ceil(sampleRate / numbers.combMinHz) + 4;
    /** @type {(BuiltTable|null)[]} by wavetable index */
    this.tables = [];
    for (let i = 0; i < tableCount; i++) this.tables.push(null);
    /** @type {BuiltTable|null} */
    this.sub = null;
    this.bpm = 120;
    // Item 134 (an LFO's bar lock): where the song is at the start of the small block being made
    // (16th steps), how far it moves per sample, and whether it plays. The processor sets them
    // before every small block; a preview (nothing plays) leaves playing false.
    this.songStep = 0;
    this.sps = 0;
    this.playing = false;
    /** @type {number[]} wavetables some track wants that are not here yet */
    this.need = [];
  }
}

export class SynthTrack {
  /**
   * @param {string} id
   * @param {SynthShared} shared
   * @param {ParamMap} map
   * @param {Slots} S
   */
  constructor(id, shared, map, S) {
    this.id = id;
    this.shared = shared;
    this.map = map;
    this.S = S;
    const count = map.count;
    /** real values after smoothing */
    this.base = new Float64Array(count);
    /** knob positions after smoothing */
    this.knob = new Float64Array(count);
    /** where each knob is heading */
    this.goal = new Float64Array(count);
    this.moving = new Uint8Array(count);
    const n = shared.numbers;
    this.smoothCoef = 1 - Math.exp(-shared.block / ((n.smoothMs * shared.sampleRate) / 1000));
    // A MIDI keyboard's pitch bend (-1..1) and mod wheel (0..1), this player's own performance
    // (item 57 B): where the hand put them, and where they are now after a short glide (so a wheel's
    // steps never zip). bendSemis: the semitones every voice is bent by right now.
    this.liveCoef = 1 - Math.exp(-shared.block / (((n.liveSmoothMs === undefined ? 8 : n.liveSmoothMs) * shared.sampleRate) / 1000));
    this.bendGoal = 0;
    this.bendNow = 0;
    this.bendSemis = 0;
    this.wheelGoal = 0;
    this.wheelNow = 0;
    this.swapStep = shared.block / Math.max(1, (n.tableSwapMs * shared.sampleRate) / 1000);

    // Mod routes, sorted by target: targets[t] is a param slot, its routes run from
    // targetStart[t] to targetStart[t + 1].
    this.targets = new Int32Array(0);
    this.targetStart = new Int32Array(1);
    this.routeSrc = new Int32Array(0);
    this.routeAmt = new Float64Array(0);
    this.targetCount = 0;
    // What a route may have on top (song Mod.curve, via, way). routesPlain says none has any, and
    // then the voices use the plain sum they always did.
    this.routeExp = new Float64Array(0);
    this.routeVia = new Int32Array(0);
    this.routeWay = new Uint8Array(0);
    this.routesPlain = true;
    /** 1 for a source whose values swing both ways (-1..1), 0 for one that only goes up (0..1) */
    this.srcBi = new Uint8Array(S.sourceIds.length);

    this.lfoTables = [];
    for (let l = 0; l < this.S.lfo.length; l++) this.lfoTables.push(new Float32Array(n.lfoTableSize + 1));
    /** the drawn curves (song format 13) as lookup tables, the same way as the LFO shapes */
    this.curveTables = [];
    for (let c = 0; c < this.S.srcCurve.length; c++) this.curveTables.push(new Float32Array(n.lfoTableSize + 1));
    for (let c = 0; c < this.S.srcCurve.length; c++) this.setCurve(c, undefined);
    this.lfoFree = new Float64Array(this.S.lfo.length);
    /** item 134: 1 while a Free tempo LFO with Bar lock sits on the song's bars (lfoFree follows the song) */
    this.lfoLocked = new Uint8Array(this.S.lfo.length);
    /** item 134: an envelope on Tempo: 1, and its four stage times in ms for this block (attack, hold, decay, release) */
    this.envSyncOn = new Uint8Array(this.S.env.length);
    this.envSyncMs = new Float64Array(this.S.env.length * 4);
    // LFOs set to "Shared": one phase and one value for every note of the track.
    this.lfoShared = new Uint8Array(this.S.lfo.length);
    this.lfoSharedPhase = new Float64Array(this.S.lfo.length);
    this.lfoSharedVal = new Float64Array(this.S.lfo.length);
    this.lfoSharedAge = new Float64Array(this.S.lfo.length);
    this.lfoSharedFresh = new Uint8Array(this.S.lfo.length).fill(1);
    /** the random sources set to "All notes" */
    this.rnd = new RandomBank(this.S.rnd.length, 1009 + id.length * 17);
    for (let r = 0; r < this.rnd.count; r++) this.rnd.restart(r, 0);
    /** which envelope shapes the volume, and the quality choice (0 draft, 1 normal, 2 high) */
    this.ampEnv = 0;
    this.quality = 1;
    this.envExp = new Float64Array(this.S.env.length * 3).fill(1);

    /** @type {(BuiltTable|null)[]} */
    this.oscTable = [null, null, null];
    /** @type {(BuiltTable|null)[]} a table waiting to take over once the old one has faded out */
    this.oscPending = [null, null, null];
    this.oscDuck = new Float64Array(OSC_COUNT).fill(1);

    /** @type {SynthVoice[]} */
    this.voices = [];
    const pool = n.maxVoicesPerTrack + n.spareVoices;
    for (let i = 0; i < pool; i++) this.voices.push(new SynthVoice(count, i + 1 + id.length * 31, S, shared.warpTaps));
    /** notes held down, for mono and legato (the last one sounds) */
    this.held = new Int32Array(128);
    this.heldCount = 0;
    this.lastPitch = -1;
    /** the song's pan law is the even one (song format 9; the processor sets it) */
    this.panEven = false;
    this.nextOrder = 0;
    this.problems = 0;
    this.stealSamples = (n.stealFadeMs * shared.sampleRate) / 1000;
    this.panicSamples = (n.panicFadeMs * shared.sampleRate) / 1000;
  }

  /**
   * Takes over a track from the song: params, mods and LFO shapes.
   * @param {Track} track
   * @param {boolean} snap  true: jump straight to the values (a new track); false: glide there
   * @returns {void}
   */
  load(track, snap) {
    const map = this.map;
    for (let i = 0; i < map.count; i++) {
      const def = map.defs[i];
      const raw = track.params ? track.params[def.id] : undefined;
      const v = typeof raw === 'number' && Number.isFinite(raw) ? raw : def.default;
      this.setSlot(i, v, snap);
    }
    this.setMods(track.mods || []);
    for (let l = 0; l < this.S.lfo.length; l++) this.setLfo(l, track.lfos ? track.lfos[l] : undefined);
    for (let c = 0; c < this.curveTables.length; c++) this.setCurve(c, track.curves ? track.curves[c] : undefined);
    this.afterParams();
  }

  /**
   * @param {number} i
   * @param {number} value
   * @param {boolean} snap
   * @returns {void}
   */
  setSlot(i, value, snap) {
    const map = this.map;
    if (map.kind[i] === KIND_NUMBER) {
      const k = toKnob(map, i, value);
      this.goal[i] = k;
      if (snap) {
        this.knob[i] = k;
        this.base[i] = value < map.min[i] ? map.min[i] : value > map.max[i] ? map.max[i] : value;
        this.moving[i] = 0;
      } else this.moving[i] = 1;
    } else {
      // Choices and switches jump: there is nothing in between to glide through.
      this.base[i] = Math.round(value);
      this.knob[i] = toKnob(map, i, value);
      this.goal[i] = this.knob[i];
    }
  }

  /**
   * One param changed (the fast path for a knob turn).
   * @param {string} id
   * @param {number} value
   * @returns {void}
   */
  setParam(id, value) {
    const i = this.map.index[id];
    if (i === undefined || !Number.isFinite(value)) return;
    this.setSlot(i, value, false);
    if (this.map.kind[i] !== KIND_NUMBER) this.afterParams();
  }

  /** After a choice or switch changes: wavetables, comb lines and the other things choices decide. @returns {void} */
  afterParams() {
    this.checkTables();
    const B = this.base;
    const S = this.S;
    const V = S.voice;
    const amp = V.ampEnv >= 0 ? Math.round(B[V.ampEnv]) : 0;
    this.ampEnv = amp >= 0 && amp < S.env.length ? amp : 0;
    this.quality = V.quality >= 0 ? Math.round(B[V.quality]) : 1;
    for (let l = 0; l < S.lfo.length; l++) {
      const on = S.lfo[l].shared >= 0 && B[S.lfo[l].shared] >= 0.5 ? 1 : 0;
      if (on && !this.lfoShared[l]) { this.lfoSharedPhase[l] = B[S.lfo[l].phase] >= 1 ? 0 : B[S.lfo[l].phase]; this.lfoSharedAge[l] = 0; this.lfoSharedFresh[l] = 1; }
      this.lfoShared[l] = on;
    }
    // Which sources swing both ways: LFOs set to bipolar, the note, and every random.
    this.srcBi.fill(0);
    for (let l = 0; l < S.lfo.length; l++) if (S.srcLfo[l] >= 0 && B[S.lfo[l].polarity] === 0) this.srcBi[S.srcLfo[l]] = 1;
    if (S.srcNote >= 0) this.srcBi[S.srcNote] = 1;
    if (S.srcBend >= 0) this.srcBi[S.srcBend] = 1;
    if (S.srcRand >= 0) this.srcBi[S.srcRand] = 1;
    if (S.srcRand2 >= 0) this.srcBi[S.srcRand2] = 1;
    for (let r = 0; r < S.srcRnd.length; r++) if (S.srcRnd[r] >= 0) this.srcBi[S.srcRnd[r]] = 1;
    let comb = false;
    for (let f = 0; f < 2; f++) {
      const t = this.base[this.S.filter[f].type];
      if (t === FILTER_COMB || t === FILTER_COMB_HOLLOW) comb = true;
    }
    if (comb) {
      for (const v of this.voices) for (const st of v.filters) st.ensureComb(this.shared.combLength);
    }
  }

  /**
   * Does this oscillator need its wavetable? An oscillator that is off still needs it when another
   * one takes FM or ring mod from it.
   * @param {number} o
   * @returns {boolean}
   */
  wantsTable(o) {
    if (this.base[this.S.osc[o].on] >= 0.5) return true;
    for (let other = 0; other < OSC_COUNT; other++) {
      const X = this.S.osc[other];
      if (other === o || this.base[X.on] < 0.5) continue;
      if (this.base[X.warp] === 6 && this.base[X.fmFrom] === o) return true;
      if (X.ringMode >= 0 && this.base[X.ringMode] !== 0 && this.base[X.ringFrom] === o) return true;
    }
    return false;
  }

  /**
   * Batch 1 (a browser preview waits for its tables): true while an oscillator that needs a
   * wavetable has none yet.
   * @returns {boolean}
   */
  missingTables() {
    for (let o = 0; o < OSC_COUNT; o++) if (this.wantsTable(o) && !this.oscTable[o]) return true;
    return false;
  }

  /**
   * Sees which wavetable each switched-on oscillator wants. A table that is here takes over (after
   * a short fade if notes are playing, so it never clicks); one that is not is asked for.
   * @returns {void}
   */
  checkTables() {
    const sh = this.shared;
    const playing = this.activeCount() > 0;
    for (let o = 0; o < OSC_COUNT; o++) {
      const O = this.S.osc[o];
      if (!this.wantsTable(o)) continue;
      const index = this.base[O.table];
      const table = index >= 0 && index < sh.tables.length ? sh.tables[index] : null;
      if (!table) {
        if (index >= 0 && index < sh.tables.length && sh.need.indexOf(index) < 0) sh.need.push(index);
        continue;
      }
      if (table === this.oscTable[o]) { this.oscPending[o] = null; continue; }
      if (this.oscTable[o] && playing) this.oscPending[o] = table;
      else { this.oscTable[o] = table; this.oscPending[o] = null; this.oscDuck[o] = 1; }
    }
  }

  /**
   * @param {Mod[]} mods
   * @returns {void}
   */
  setMods(mods) {
    /** @type {{src: number, target: number, amount: number, exp: number, via: number, way: number}[]} */
    const routes = [];
    let plain = true;
    for (const m of mods) {
      if (!m) continue;
      const src = this.S.sourceIds.indexOf(m.source);
      const target = this.map.index[m.target];
      if (src < 0 || target === undefined || !this.map.canMod[target]) continue;
      if (!Number.isFinite(m.amount) || m.amount === 0) continue;
      // Batch 5a (item 28 I): a route switched off is skipped, so it costs nothing and moves nothing.
      if (m.on === false) continue;
      // The extras a route may have. Left out or at their plain value, the route is summed as always.
      const curve = Number.isFinite(m.curve) ? Math.max(-1, Math.min(1, m.curve)) : 0;
      const via = typeof m.via === 'string' && m.via !== '' ? this.S.sourceIds.indexOf(m.via) : -1;
      const way = m.way === 'one' ? 1 : m.way === 'two' ? 2 : 0;
      if (curve !== 0 || via >= 0 || way !== 0) plain = false;
      routes.push({ src, target, amount: Math.max(-1, Math.min(1, m.amount)), exp: curve === 0 ? 1 : Math.pow(2, curve * 3), via, way });
    }
    routes.sort((a, b) => a.target - b.target);
    const targets = [];
    const starts = [];
    for (let r = 0; r < routes.length; r++) {
      if (r === 0 || routes[r].target !== routes[r - 1].target) { targets.push(routes[r].target); starts.push(r); }
    }
    starts.push(routes.length);
    this.targets = Int32Array.from(targets);
    this.targetStart = Int32Array.from(starts);
    this.routeSrc = Int32Array.from(routes.map((r) => r.src));
    this.routeAmt = Float64Array.from(routes.map((r) => r.amount));
    this.routeExp = Float64Array.from(routes.map((r) => r.exp));
    this.routeVia = Int32Array.from(routes.map((r) => r.via));
    this.routeWay = Uint8Array.from(routes.map((r) => r.way));
    this.routesPlain = plain;
    this.targetCount = targets.length;
  }

  /**
   * Draws an LFO shape into its lookup table (the same curve maths the screens draw).
   * @param {number} index
   * @param {LfoShape|undefined} shape
   * @returns {void}
   */
  setLfo(index, shape) {
    drawShape(this.lfoTables[index], shape, [{ x: 0, y: 0, curve: 0 }, { x: 0.5, y: 1, curve: 0 }, { x: 1, y: 0, curve: 0 }]);
  }

  /**
   * Draws a drawn curve (song format 13: velocity or note) into its lookup table. Left out: a
   * straight line from 0 to 1.
   * @param {number} index
   * @param {LfoShape|undefined} shape
   * @returns {void}
   */
  setCurve(index, shape) {
    drawShape(this.curveTables[index], shape, [{ x: 0, y: 0, curve: 0 }, { x: 1, y: 1, curve: 0 }]);
  }

  /**
   * An LFO's speed when it is locked to the tempo.
   * @param {number} beatsIndex  the "Length" choice
   * @returns {number} Hz
   */
  syncHz(beatsIndex) {
    const list = this.shared.numbers.lfoSyncBeats;
    const beats = list[Math.max(0, Math.min(list.length - 1, Math.round(beatsIndex)))];
    return this.shared.bpm / 60 / beats;
  }

  /**
   * Item 134: the beats a note-length choice stands for (data/tuning.json lists; 0 when the list
   * is missing).
   * @param {number[]|undefined} list
   * @param {number} index
   * @returns {number}
   */
  beatsOf(list, index) {
    if (!list || list.length === 0) return 0;
    return list[Math.max(0, Math.min(list.length - 1, Math.round(index)))];
  }

  /**
   * How long an LFO waits after a note starts, in samples: its Delay in ms, or (item 134) as a note
   * length while its Tempo and its hidden beatTimes are on.
   * @param {number} l
   * @returns {number}
   */
  lfoDelaySamples(l) {
    const L = this.S.lfo[l];
    const B = this.base;
    const sr = this.shared.sampleRate;
    if (L.beatTimes >= 0 && B[L.beatTimes] >= 0.5 && B[L.sync] >= 0.5) {
      return (this.beatsOf(this.shared.numbers.lfoTimeBeats, B[L.delayBeats]) * 60 * sr) / Math.max(1, this.shared.bpm);
    }
    return L.delay >= 0 ? (B[L.delay] * sr) / 1000 : 0;
  }

  /**
   * How long an LFO takes to fade in after its delay, in samples (0 = no fade): its Rise in ms (off
   * at half a millisecond or less), or (item 134) as a note length (see lfoDelaySamples).
   * @param {number} l
   * @returns {number}
   */
  lfoRiseSamples(l) {
    const L = this.S.lfo[l];
    const B = this.base;
    const sr = this.shared.sampleRate;
    if (L.beatTimes >= 0 && B[L.beatTimes] >= 0.5 && B[L.sync] >= 0.5) {
      return (this.beatsOf(this.shared.numbers.lfoTimeBeats, B[L.riseBeats]) * 60 * sr) / Math.max(1, this.shared.bpm);
    }
    const rise = B[L.rise];
    return rise > 0.5 ? (rise * sr) / 1000 : 0;
  }

  /**
   * Item 134: where an LFO in Envelope mode goes when its phase has run past the end (p > 1). While a
   * key is held and its Loop from is below the end, it jumps back into [loopStart, 1); else it
   * stays at the end.
   * @param {number} l
   * @param {number} p
   * @param {boolean} held
   * @returns {number}
   */
  onceEnd(l, p, held) {
    const L = this.S.lfo[l];
    const from = L.loopStart >= 0 ? this.base[L.loopStart] : 1;
    if (!held || !(from < 0.9999)) return 1;
    const span = 1 - from;
    return from + ((p - 1) % span);
  }

  /** @returns {number} voices sounding (including ones fading out) */
  activeCount() {
    let c = 0;
    for (const v of this.voices) if (v.active) c++;
    return c;
  }

  /** @returns {SynthVoice|null} the most recently started voice that still sounds (for the mod display) */
  newestVoice() {
    let best = null;
    for (const v of this.voices) if (v.active && !v.leaving && (!best || v.order > best.order)) best = v;
    return best;
  }

  /** @returns {SynthVoice|null} the mono voice: sounding and not being faded out */
  monoVoice() {
    for (const v of this.voices) if (v.active && !v.leaving) return v;
    return null;
  }

  /** @returns {SynthVoice} a voice to start a note on */
  freeVoice() {
    let best = null;
    for (const v of this.voices) {
      if (!v.active) return v;
      if (v.leaving && (!best || v.fade < best.fade)) best = v;
    }
    // Every voice is busy fading out: reuse the quietest one (rare: only with very fast playing).
    return best || this.voices[0];
  }

  /**
   * @param {number} pitch
   * @param {number} vel
   * @param {number} [pan]     the note's own pan, -1..1 (song format 9; left out = 0, the middle)
   * @param {number} [rel]     its release time, times the envelopes' own (left out = 1)
   * @param {number} [slideMs] its slide (left out or 0 = none): it starts at the pitch of the note
   *                           before it on this instrument and glides to its own in that time,
   *                           whatever the Glide knob and "Glide when" say
   * @returns {void}
   */
  noteOn(pitch, vel, pan, rel, slideMs) {
    const B = this.base;
    const mode = B[this.S.voice.mode];
    const own = slideMs !== undefined && slideMs > 0 && this.lastPitch >= 0;
    const glideMs = own ? /** @type {number} */ (slideMs) : 0;
    const glide = own || B[this.S.voice.glide] > 0.5;
    const p = pan === undefined ? 0 : pan;
    const panL = p === 0 ? 1 : panGainLeft(p, this.panEven);
    const panR = p === 0 ? 1 : panGainRight(p, this.panEven);
    const release = rel !== undefined && rel > 0 ? rel : 1;
    // Glide "only when notes overlap": slide only if a key is still held when this one comes.
    let slide = true;
    if (!own && this.S.voice.glideMode >= 0 && B[this.S.voice.glideMode] === GLIDE_OVERLAP) {
      slide = false;
      if (mode === MODE_POLY) { for (const v of this.voices) if (v.active && v.gate && !v.leaving) { slide = true; break; } }
      else slide = this.heldCount > 0;
    }
    this.restartShared();
    if (mode === MODE_POLY) {
      // The same key again: the old note fades out quickly, a new one starts.
      for (const v of this.voices) if (v.active && !v.leaving && v.pitch === pitch) v.fadeOut(this.stealSamples);
      const limit = Math.max(1, Math.min(this.shared.numbers.maxVoicesPerTrack, Math.round(B[this.S.voice.voices])));
      let sounding = 0;
      for (const v of this.voices) if (v.active && !v.leaving) sounding++;
      while (sounding >= limit) {
        const victim = this.pickVictim();
        if (!victim) break;
        victim.fadeOut(this.stealSamples, true);
        sounding--;
      }
      const v = this.freeVoice();
      v.noteValues(panL, panR, release, true);
      v.start(this, pitch, vel, glide && slide && this.lastPitch >= 0 ? this.lastPitch : pitch, glideMs);
    } else {
      const wasHeld = this.heldCount > 0;
      this.forget(pitch);
      if (this.heldCount < this.held.length) this.held[this.heldCount++] = pitch;
      let v = this.monoVoice();
      // Coming from poly mode, extra voices may still sound: fade all but one.
      for (const other of this.voices) if (other !== v && other.active && !other.leaving) other.fadeOut(this.stealSamples);
      if (v) {
        v.noteValues(panL, panR, release, false);
        if (mode === MODE_LEGATO && wasHeld && v.gate) { v.retarget(this, pitch, slide, glideMs); v.restartEnvs(this); }
        else v.retrigger(this, pitch, vel, slide, glideMs);
      } else {
        v = this.freeVoice();
        v.noteValues(panL, panR, release, true);
        v.start(this, pitch, vel, glide && slide && this.lastPitch >= 0 ? this.lastPitch : pitch, glideMs);
      }
    }
    this.lastPitch = pitch;
  }

  /**
   * A note is about to start: shared LFOs set to Retrig or Envelope, and shared random sources, start
   * again if no other note sounds (the first note of a phrase). Free ones keep running.
   * @returns {void}
   */
  restartShared() {
    let any = false;
    for (let l = 0; l < this.lfoShared.length && !any; l++) if (this.lfoShared[l]) any = true;
    for (let r = 0; r < this.rnd.count && !any; r++) if (this.base[this.S.rnd[r].each] >= 0.5) any = true;
    if (!any) return;
    for (const v of this.voices) if (v.active && v.gate && !v.leaving) return;
    const B = this.base;
    for (let l = 0; l < this.lfoShared.length; l++) {
      const L = this.S.lfo[l];
      if (!this.lfoShared[l] || B[L.mode] === LFO_FREE) continue;
      this.lfoSharedPhase[l] = B[L.phase] >= 1 ? 0 : B[L.phase];
      this.lfoSharedAge[l] = 0;
      this.lfoSharedFresh[l] = 1;
    }
  }

  /**
   * Works out the value of every shared LFO for this block and moves it on (the same steps a
   * voice takes for an LFO of its own: shape, polarity, delay, rise, smoothing).
   * @param {number} n
   * @returns {void}
   */
  sharedLfos(n) {
    const B = this.base;
    const sr = this.shared.sampleRate;
    for (let l = 0; l < this.lfoShared.length; l++) {
      if (!this.lfoShared[l]) continue;
      const L = this.S.lfo[l];
      const mode = B[L.mode];
      const table = this.lfoTables[l];
      const size = table.length - 1;
      let ph = this.lfoSharedPhase[l];
      if (mode === LFO_FREE) { ph = this.lfoFree[l] + B[L.phase]; ph -= Math.floor(ph); }
      const y = lfoRead(table, size, ph, L.dir >= 0 ? B[L.dir] : 0);
      let v = B[L.polarity] === 0 ? y * 2 - 1 : y;
      const age = this.lfoSharedAge[l];
      const delay = this.lfoDelaySamples(l);
      if (age < delay) v = 0;
      else {
        const riseS = this.lfoRiseSamples(l);
        if (riseS > 0) { const r = (age - delay) / riseS; if (r < 1) v *= r; }
      }
      const smooth = L.smooth >= 0 ? B[L.smooth] : 0;
      if (smooth > 0.001 && !this.lfoSharedFresh[l]) {
        const a = 1 - Math.exp(-n / Math.max(1, (smooth * this.shared.numbers.lfoSmoothMaxMs * sr) / 1000));
        v = this.lfoSharedVal[l] + (v - this.lfoSharedVal[l]) * a;
      }
      this.lfoSharedFresh[l] = 0;
      this.lfoSharedVal[l] = v;
      this.lfoSharedAge[l] = age + n;
      if (mode !== LFO_FREE && age >= delay) {
        const hz = B[L.sync] >= 0.5 ? this.syncHz(B[L.beats]) : B[L.rate];
        let p = ph + (hz * n) / sr;
        if (mode === LFO_ONCE) { if (p > 1) p = this.onceEnd(l, p, this.anyHeld()); } else if (p >= 1) p -= Math.floor(p);
        this.lfoSharedPhase[l] = p;
      }
    }
    for (let r = 0; r < this.rnd.count; r++) {
      const R = this.S.rnd[r];
      if (B[R.each] < 0.5) continue;
      const hz = B[R.sync] >= 0.5 ? this.syncHz(B[R.beats]) : B[R.rate];
      this.rnd.advance(r, B[R.kind], (hz * n) / sr);
    }
  }

  /** @returns {boolean} a key of this track is held (a voice sounds with its gate open) */
  anyHeld() {
    for (const v of this.voices) if (v.active && v.gate && !v.leaving) return true;
    return false;
  }

  /**
   * @param {number} pitch
   * @returns {void}
   */
  noteOff(pitch) {
    const mode = this.base[this.S.voice.mode];
    if (mode === MODE_POLY) {
      for (const v of this.voices) if (v.active && v.gate && !v.leaving && v.pitch === pitch) v.release();
      this.forget(pitch);
      return;
    }
    this.forget(pitch);
    const v = this.monoVoice();
    if (!v || v.pitch !== pitch) return;
    if (this.heldCount > 0) {
      // Back to the key still held down.
      const back = this.held[this.heldCount - 1];
      if (mode === MODE_LEGATO) v.retarget(this, back, true); else v.retrigger(this, back, v.vel, true);
      this.lastPitch = back;
    } else v.release();
  }

  /**
   * Takes a key out of the held list.
   * @param {number} pitch
   * @returns {void}
   */
  forget(pitch) {
    let w = 0;
    for (let r = 0; r < this.heldCount; r++) if (this.held[r] !== pitch) this.held[w++] = this.held[r];
    this.heldCount = w;
  }

  /** @returns {SynthVoice|null} the voice to steal: a released one (the quietest) before a held one (the oldest) */
  pickVictim() {
    let best = null;
    let bestReleased = false;
    for (const v of this.voices) {
      if (!v.active || v.leaving) continue;
      const released = !v.gate;
      if (!best) { best = v; bestReleased = released; continue; }
      if (released && !bestReleased) { best = v; bestReleased = true; continue; }
      if (released === bestReleased) {
        if (released ? v.lvl[this.ampEnv] < best.lvl[this.ampEnv] : v.order < best.order) best = v;
      }
    }
    return best;
  }

  /**
   * The pitch bend of a MIDI keyboard (item 57 B): every voice of the track moves by value x the
   * track's pitch bend range, and the mod source 'bend' follows.
   * @param {number} value  -1..1
   * @returns {void}
   */
  setBend(value) {
    this.bendGoal = value;
  }

  /**
   * The mod wheel of a MIDI keyboard (item 57 B): the mod source 'modwheel'.
   * @param {number} value  0..1
   * @returns {void}
   */
  setModWheel(value) {
    this.wheelGoal = value;
  }

  /** Every note fades out quickly (stop, panic). @returns {void} */
  allOff() {
    for (const v of this.voices) if (v.active) v.fadeOut(this.panicSamples);
    this.heldCount = 0;
  }

  /**
   * Makes one block of this track into outL / outR (added).
   * @param {Float32Array} outL
   * @param {Float32Array} outR
   * @param {number} n    samples (a whole small block, or part of one when a note starts inside it)
   * @param {number} at   where in outL / outR to start
   * @returns {number} voices still sounding
   */
  render(outL, outR, n, at) {
    const map = this.map;
    const B = this.base;
    // Knob smoothing, in knob units so an 'exp' knob glides the way it turns.
    const coef = n === this.shared.block ? this.smoothCoef : Math.min(1, this.smoothCoef * n / this.shared.block);
    for (let i = 0; i < map.count; i++) {
      if (this.moving[i] === 0) continue;
      let k = this.knob[i] + (this.goal[i] - this.knob[i]) * coef;
      if (Math.abs(this.goal[i] - k) < 1e-6) { k = this.goal[i]; this.moving[i] = 0; }
      this.knob[i] = k;
      B[i] = fromKnob(map, i, k);
    }
    for (let e = 0; e < this.S.env.length; e++) {
      const S = this.S.env[e];
      this.envExp[e * 3] = Math.pow(2, B[S.attackCurve] * 3);
      this.envExp[e * 3 + 1] = Math.pow(2, B[S.decayCurve] * 3);
      this.envExp[e * 3 + 2] = Math.pow(2, B[S.releaseCurve] * 3);
    }
    // Item 134: an envelope on Tempo has its stage times as note lengths, worked out from the
    // tempo every block (a tempo change follows at once).
    const sh = this.shared;
    const nums = sh.numbers;
    const msPerBeat = 60000 / Math.max(1, sh.bpm);
    for (let e = 0; e < this.S.env.length; e++) {
      const E = this.S.env[e];
      const on = E.sync >= 0 && B[E.sync] >= 0.5 ? 1 : 0;
      this.envSyncOn[e] = on;
      if (!on) continue;
      const list = nums.envSyncBeats;
      this.envSyncMs[e * 4] = this.beatsOf(list, B[E.attackBeats]) * msPerBeat;
      this.envSyncMs[e * 4 + 1] = this.beatsOf(list, B[E.holdBeats]) * msPerBeat;
      this.envSyncMs[e * 4 + 2] = this.beatsOf(list, B[E.decayBeats]) * msPerBeat;
      this.envSyncMs[e * 4 + 3] = this.beatsOf(list, B[E.releaseBeats]) * msPerBeat;
    }
    const sr = sh.sampleRate;
    // Item 134 (Bar lock): while the song plays, a tempo LFO with Bar lock takes its place in its
    // cycle from the song position at the end of this piece (so its cycles start on the bar);
    // stopped, it runs on freely from there.
    const songAt = sh.playing && sh.sps > 0 ? sh.songStep + (at + n) * sh.sps : -1;
    for (let l = 0; l < this.S.lfo.length; l++) {
      const S = this.S.lfo[l];
      const sync = B[S.sync] >= 0.5;
      if (songAt >= 0 && sync && S.anchor >= 0 && B[S.anchor] >= 0.5) {
        const steps = this.beatsOf(nums.lfoSyncBeats, B[S.beats]) * STEPS_PER_BEAT;
        const p = steps > 0 ? songAt / steps : 0;
        this.lfoFree[l] = p - Math.floor(p);
        this.lfoLocked[l] = B[S.mode] === LFO_FREE ? 1 : 0;
        continue;
      }
      this.lfoLocked[l] = 0;
      const hz = sync ? this.syncHz(B[S.beats]) : B[S.rate];
      const p = this.lfoFree[l] + (hz * n) / sr;
      this.lfoFree[l] = p - Math.floor(p);
    }
    for (let o = 0; o < OSC_COUNT; o++) {
      const swap = this.swapStep * n / this.shared.block;
      if (this.oscPending[o]) {
        this.oscDuck[o] -= swap;
        if (this.oscDuck[o] <= 0) {
          this.oscDuck[o] = 0;
          this.oscTable[o] = this.oscPending[o];
          this.oscPending[o] = null;
        }
      } else if (this.oscDuck[o] < 1) {
        this.oscDuck[o] = Math.min(1, this.oscDuck[o] + swap);
      }
    }
    this.sharedLfos(n);
    // The keyboard's pitch bend and mod wheel glide to where the hand put them.
    if (this.bendNow !== this.bendGoal || this.wheelNow !== this.wheelGoal) {
      const c = n === this.shared.block ? this.liveCoef : Math.min(1, this.liveCoef * n / this.shared.block);
      this.bendNow += (this.bendGoal - this.bendNow) * c;
      this.wheelNow += (this.wheelGoal - this.wheelNow) * c;
      if (Math.abs(this.bendGoal - this.bendNow) < 1e-5) this.bendNow = this.bendGoal;
      if (Math.abs(this.wheelGoal - this.wheelNow) < 1e-5) this.wheelNow = this.wheelGoal;
    }
    this.bendSemis = this.S.voice.bendRange >= 0 ? this.bendNow * B[this.S.voice.bendRange] : 0;
    let sounding = 0;
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i];
      if (!v.active) continue;
      v.render(this, outL, outR, n, at);
      if (v.active) sounding++;
    }
    return sounding;
  }
}

/**
 * Draws a shape of points (an LFO shape or a drawn curve) into a lookup table, the same curve maths
 * the screens draw.
 * @param {Float32Array|undefined} table
 * @param {LfoShape|undefined} shape
 * @param {{x: number, y: number, curve: number}[]} fallback   used when the shape has no points
 * @returns {void}
 */
function drawShape(table, shape, fallback) {
  if (!table) return;
  const size = table.length - 1;
  const pts = shape && Array.isArray(shape.points) && shape.points.length > 0
    ? shape.points : fallback;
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
