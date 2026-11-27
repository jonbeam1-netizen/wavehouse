// The sound thread of the voice count test. It plays a stand-in synth voice: not the real synth, but
// the same kind and amount of work the real one will do for each note:
//   3 wavetable oscillators, each with unison copies (detuned, spread left to right, morphing between
//   two waves), a sub oscillator, noise, 2 filters in stereo and a volume envelope.
// It also measures itself: how much real time it needs for each second of sound.
import { PROCESSOR_NAME, MSG_SET, MSG_METER } from './messages.js';

/** @typedef {import('./messages.js').TestTable} TestTable */
/** @typedef {import('./messages.js').VoiceNumbers} VoiceNumbers */

const TWO_PI = Math.PI * 2;
const SINE_SIZE = 2048;
const HAS_PERFORMANCE = typeof performance !== 'undefined' && typeof performance.now === 'function';

/** @returns {number} real time in milliseconds */
function clockMs() {
  return HAS_PERFORMANCE ? performance.now() : Date.now();
}

/**
 * @param {number} x
 * @returns {number} the part after the decimal point
 */
function fraction(x) {
  return x - Math.floor(x);
}

/** One note of the stand-in synth. */
class StandInVoice {
  /**
   * @param {number} index     which voice this is (only used to vary the starting points)
   * @param {number} midi      the note
   * @param {number} unison    copies of each oscillator
   * @param {TestTable[]} tables
   * @param {VoiceNumbers} numbers
   */
  constructor(index, midi, unison, tables, numbers) {
    const total = tables.length * unison;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    /** where each oscillator copy is in its cycle, 0 to 1 */
    this.phase = new Float64Array(total);
    /** how far each copy moves per sample */
    this.step = new Float64Array(total);
    this.gainL = new Float32Array(total);
    this.gainR = new Float32Array(total);
    /** where each copy's level starts in its table's data */
    this.levelStart = new Int32Array(total);

    for (let o = 0; o < tables.length; o++) {
      const table = tables[o];
      const stride = table.size + 1;
      const fullOvertones = table.size / 2;
      for (let u = 0; u < unison; u++) {
        const i = o * unison + u;
        const spread = unison > 1 ? (u / (unison - 1)) * 2 - 1 : 0;
        const f = freq * Math.pow(2, (spread * numbers.detuneCents + o * 3) / 1200);
        this.step[i] = f / sampleRate;
        this.phase[i] = fraction(i * 0.6180339887 + index * 0.137);
        const angle = ((spread * numbers.panSpread + 1) * Math.PI) / 4;
        const gain = 1 / (Math.sqrt(unison) * tables.length);
        this.gainL[i] = Math.cos(angle) * gain;
        this.gainR[i] = Math.sin(angle) * gain;
        // Pick the level whose overtones all fit under half the sample rate for this pitch.
        const fits = sampleRate / (2 * f);
        let level = 0;
        while ((fullOvertones >> level) > fits && level < table.levels - 1) level++;
        this.levelStart[i] = level * table.frames * stride;
      }
    }

    this.subPhase = fraction(index * 0.31);
    this.subStep = freq / 2 / sampleRate;
    this.noiseState = ((index + 1) * 2654435761) | 1;
    this.lfoPhase = fraction(index * 0.21);
    /** filter memory: filter 1 left, filter 1 right, filter 2 left, filter 2 right (2 numbers each) */
    this.filterState = new Float64Array(8);
    this.envelope = 0;
    this.envelopeStep = 1 / Math.max(1, numbers.attackSeconds * sampleRate);
  }
}

class VoiceCountProcessor extends AudioWorkletProcessor {
  /**
   * @param {{processorOptions: {tables: TestTable[], voice: VoiceNumbers, voices: number, unison: number, meterSeconds: number}}} options
   */
  constructor(options) {
    super();
    const o = options.processorOptions;
    /** @type {TestTable[]} */
    this.tables = o.tables;
    /** @type {VoiceNumbers} */
    this.numbers = o.voice;
    /** @type {StandInVoice[]} */
    this.voices = [];
    this.unison = 1;
    this.epoch = 0;
    this.sine = new Float32Array(SINE_SIZE + 1);
    for (let n = 0; n <= SINE_SIZE; n++) this.sine[n] = Math.sin((TWO_PI * n) / SINE_SIZE);
    this.bufL = new Float32Array(128);
    this.bufR = new Float32Array(128);
    this.spare = new Float32Array(128);

    // the measuring window
    this.windowFrames = Math.max(128, Math.round(o.meterSeconds * sampleRate));
    this.framesDone = 0;
    this.windowStart = -1;
    this.busyMs = 0;
    this.worstMs = 0;

    this.setVoices(o.voices, o.unison);
    this.port.onmessage = (event) => this.onMessage(event.data);
  }

  /**
   * @param {{type: string, voices?: number, unison?: number, epoch?: number}} msg
   * @returns {void}
   */
  onMessage(msg) {
    if (msg.type !== MSG_SET) return;
    this.setVoices(msg.voices || 0, msg.unison || 1);
    this.epoch = msg.epoch || 0;
    // start a fresh window, so the next report only covers the new setting
    this.framesDone = 0;
    this.windowStart = -1;
    this.busyMs = 0;
    this.worstMs = 0;
  }

  /**
   * @param {number} count
   * @param {number} unison
   * @returns {void}
   */
  setVoices(count, unison) {
    const notes = this.numbers.notes;
    this.unison = Math.max(1, unison | 0);
    this.voices = [];
    for (let i = 0; i < count; i++) {
      this.voices.push(new StandInVoice(i, notes[i % notes.length], this.unison, this.tables, this.numbers));
    }
  }

  /**
   * One low-pass filter over a block, in place.
   * @param {Float32Array} buf
   * @param {number} n       samples in the block
   * @param {Float64Array} state
   * @param {number} at      where this filter's two numbers sit in state
   * @param {number} hz      cutoff
   * @param {number} q       resonance
   * @returns {void}
   */
  lowPass(buf, n, state, at, hz, q) {
    const g = Math.tan((Math.PI * Math.min(hz, sampleRate * 0.45)) / sampleRate);
    const k = 1 / q;
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    let s1 = state[at];
    let s2 = state[at + 1];
    for (let i = 0; i < n; i++) {
      const v3 = buf[i] - s2;
      const v1 = a1 * s1 + a2 * v3;
      const v2 = s2 + a2 * s1 + a3 * v3;
      s1 = 2 * v1 - s1;
      s2 = 2 * v2 - s2;
      buf[i] = v2;
    }
    state[at] = s1;
    state[at + 1] = s2;
  }

  /**
   * Makes one block of one voice and adds it to the output.
   * @param {StandInVoice} v
   * @param {number} n
   * @param {Float32Array} outL
   * @param {Float32Array} outR
   * @param {number} gain
   * @returns {void}
   */
  renderVoice(v, n, outL, outR, gain) {
    const L = this.bufL;
    const R = this.bufR;
    const numbers = this.numbers;
    const unison = this.unison;
    L.fill(0, 0, n);
    R.fill(0, 0, n);

    // a slow wobble, worked out once per block: it moves the wavetable position and the filter
    v.lfoPhase += (numbers.lfoHz * n) / sampleRate;
    if (v.lfoPhase >= 1) v.lfoPhase -= 1;
    const lfo = Math.sin(v.lfoPhase * TWO_PI);

    // the 3 wavetable oscillators and their unison copies
    for (let o = 0; o < this.tables.length; o++) {
      const table = this.tables[o];
      const data = table.data;
      const size = table.size;
      const stride = size + 1;
      const position = (0.5 + 0.5 * lfo * (o === 1 ? -1 : 1)) * (table.frames - 1);
      let frame = position | 0;
      if (frame > table.frames - 2) frame = table.frames - 2;
      const morph = position - frame;
      for (let u = 0; u < unison; u++) {
        const c = o * unison + u;
        const w0 = v.levelStart[c] + frame * stride;
        const w1 = w0 + stride;
        const step = v.step[c];
        const gl = v.gainL[c];
        const gr = v.gainR[c];
        let phase = v.phase[c];
        for (let i = 0; i < n; i++) {
          const x = phase * size;
          const i0 = x | 0;
          const between = x - i0;
          const a0 = data[w0 + i0];
          const a = a0 + (data[w0 + i0 + 1] - a0) * between;
          const b0 = data[w1 + i0];
          const b = b0 + (data[w1 + i0 + 1] - b0) * between;
          const s = a + (b - a) * morph;
          L[i] += s * gl;
          R[i] += s * gr;
          phase += step;
          if (phase >= 1) phase -= 1;
        }
        v.phase[c] = phase;
      }
    }

    // the sub oscillator and the noise
    const sine = this.sine;
    const subLevel = numbers.subLevel;
    const noiseLevel = numbers.noiseLevel * 4.656612873077393e-10;
    let subPhase = v.subPhase;
    let noise = v.noiseState;
    for (let i = 0; i < n; i++) {
      const x = subPhase * SINE_SIZE;
      const i0 = x | 0;
      const sub = sine[i0] + (sine[i0 + 1] - sine[i0]) * (x - i0);
      noise ^= noise << 13;
      noise ^= noise >>> 17;
      noise ^= noise << 5;
      const m = sub * subLevel + noise * noiseLevel;
      L[i] += m;
      R[i] += m;
      subPhase += v.subStep;
      if (subPhase >= 1) subPhase -= 1;
    }
    v.subPhase = subPhase;
    v.noiseState = noise;

    // the 2 filters, left and right
    const cutoff1 = numbers.filter1Hz * Math.pow(2, lfo * numbers.filter1LfoOctaves);
    this.lowPass(L, n, v.filterState, 0, cutoff1, numbers.filter1Q);
    this.lowPass(R, n, v.filterState, 2, cutoff1, numbers.filter1Q);
    this.lowPass(L, n, v.filterState, 4, numbers.filter2Hz, numbers.filter2Q);
    this.lowPass(R, n, v.filterState, 6, numbers.filter2Hz, numbers.filter2Q);

    // the volume envelope, then into the output
    let envelope = v.envelope;
    const envelopeStep = v.envelopeStep;
    for (let i = 0; i < n; i++) {
      if (envelope < 1) {
        envelope += envelopeStep;
        if (envelope > 1) envelope = 1;
      }
      const g = envelope * gain;
      outL[i] += L[i] * g;
      outR[i] += R[i] * g;
    }
    v.envelope = envelope;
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
    const outL = out[0];
    const outR = out.length > 1 ? out[1] : this.spare;
    const n = outL.length;
    const count = this.voices.length;
    const gain = this.numbers.level / Math.sqrt(Math.max(1, count));
    for (let i = 0; i < count; i++) this.renderVoice(this.voices[i], n, outL, outR, gain);

    const t1 = clockMs();
    const took = t1 - t0;
    this.busyMs += took;
    if (took > this.worstMs) this.worstMs = took;
    this.framesDone += n;
    if (this.framesDone >= this.windowFrames) {
      this.port.postMessage({
        type: MSG_METER, epoch: this.epoch, voices: count, unison: this.unison,
        audioMs: (this.framesDone / sampleRate) * 1000, wallMs: t1 - this.windowStart,
        busyMs: this.busyMs, worstMs: this.worstMs, clock: HAS_PERFORMANCE ? 'performance' : 'date',
      });
      this.framesDone = 0;
      this.windowStart = t1;
      this.busyMs = 0;
      this.worstMs = 0;
    }
    return true;
  }
}

registerProcessor(PROCESSOR_NAME, VoiceCountProcessor);
