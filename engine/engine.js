// The sound engine, page side. It starts the sound thread (engine/worklet/processor.js), sends it
// messages and owns the master volume and mute. It knows nothing about the screens (build rule 3).
import { PROCESSOR_NAME, MSG_TEST_NOTE, MSG_NOTE_DONE } from './messages.js';

/** @typedef {import('./messages.js').TestNote} TestNote */

/**
 * What the engine can tell the rest of the game about itself.
 * @typedef {Object} EngineInfo
 * @property {'off'|'starting'|'running'|'failed'} status
 * @property {boolean} muted
 * @property {number} volume
 * @property {number} sampleRate      0 until the engine has started
 * @property {number} notesStarted    test notes sent to the sound thread
 * @property {number} notesFinished   test notes the sound thread reported as finished
 * @property {number} lastNotePeak    loudest sample the sound thread made for the last finished note
 * @property {string} error           why starting failed, or ''
 */

/** Seconds the master volume takes to glide to a new value (so mute never clicks). */
const VOLUME_GLIDE = 0.015;

export class Engine {
  /**
   * @param {{muted: boolean, volume: number}} options
   */
  constructor(options) {
    /** @type {AudioContext|null} */
    this.context = null;
    /** @type {AudioWorkletNode|null} */
    this.node = null;
    /** @type {GainNode|null} */
    this.master = null;
    /** @type {AnalyserNode|null} listens after the master volume: what actually goes to the speakers */
    this.meter = null;
    /** @type {Float32Array|null} */
    this.meterBuffer = null;
    /** @type {Promise<void>|null} */
    this.starting = null;
    /** @type {EngineInfo} */
    this.state = {
      status: 'off', muted: options.muted, volume: options.volume, sampleRate: 0,
      notesStarted: 0, notesFinished: 0, lastNotePeak: 0, error: '',
    };
    /** @type {(info: EngineInfo) => void} called whenever something in info() changes */
    this.onChange = () => {};
  }

  /** @returns {EngineInfo} a copy, safe to keep */
  info() {
    return { ...this.state };
  }

  /**
   * Starts the sound. Browsers only allow this after a click or key press, so call it from one.
   * Safe to call again: it starts once.
   * @returns {Promise<void>}
   */
  start() {
    if (!this.starting) this.starting = this.startOnce();
    return this.starting;
  }

  /** @returns {Promise<void>} */
  async startOnce() {
    this.state.status = 'starting';
    this.onChange(this.info());
    try {
      const context = new AudioContext({ latencyHint: 'interactive' });
      this.context = context;
      await context.audioWorklet.addModule(new URL('./worklet/processor.js', import.meta.url));
      const node = new AudioWorkletNode(context, PROCESSOR_NAME, { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      const master = context.createGain();
      master.gain.value = this.targetGain();
      const meter = context.createAnalyser();
      meter.fftSize = 2048;
      node.connect(master);
      master.connect(meter);
      master.connect(context.destination);
      node.port.onmessage = (event) => this.onThreadMessage(event.data);
      this.node = node;
      this.master = master;
      this.meter = meter;
      this.meterBuffer = new Float32Array(meter.fftSize);
      if (context.state !== 'running') await context.resume();
      this.state.sampleRate = context.sampleRate;
      this.state.status = 'running';
    } catch (err) {
      this.state.status = 'failed';
      this.state.error = err instanceof Error ? err.message : String(err);
    }
    this.onChange(this.info());
  }

  /**
   * @param {{type: string, peak?: number}} msg
   * @returns {void}
   */
  onThreadMessage(msg) {
    if (msg.type === MSG_NOTE_DONE) {
      this.state.notesFinished++;
      this.state.lastNotePeak = typeof msg.peak === 'number' ? msg.peak : 0;
      this.onChange(this.info());
    }
  }

  /** @returns {number} the master volume the speakers should get right now */
  targetGain() {
    return this.state.muted ? 0 : this.state.volume;
  }

  /** @returns {void} */
  applyGain() {
    if (this.context && this.master) {
      this.master.gain.setTargetAtTime(this.targetGain(), this.context.currentTime, VOLUME_GLIDE);
    }
  }

  /**
   * @param {boolean} muted
   * @returns {void}
   */
  setMuted(muted) {
    this.state.muted = muted;
    this.applyGain();
    this.onChange(this.info());
  }

  /**
   * @param {number} volume 0 to 1
   * @returns {void}
   */
  setVolume(volume) {
    this.state.volume = Math.min(1, Math.max(0, volume));
    this.applyGain();
    this.onChange(this.info());
  }

  /**
   * Plays one plain test note through the sound thread. Starts the engine first if needed.
   * @param {TestNote} note
   * @returns {Promise<boolean>} false when the engine could not start
   */
  async playTestNote(note) {
    await this.start();
    if (this.state.status !== 'running' || !this.node) return false;
    this.node.port.postMessage({ type: MSG_TEST_NOTE, note });
    this.state.notesStarted++;
    this.onChange(this.info());
    return true;
  }

  /**
   * The loudest sample going to the speakers in the last moment (after volume and mute). For checks.
   * @returns {number}
   */
  outputPeakNow() {
    if (!this.meter || !this.meterBuffer) return 0;
    this.meter.getFloatTimeDomainData(this.meterBuffer);
    let peak = 0;
    for (let i = 0; i < this.meterBuffer.length; i++) {
      const size = Math.abs(this.meterBuffer[i]);
      if (size > peak) peak = size;
    }
    return peak;
  }
}
