// The sound thread (build rule 5). This runs off the main page thread, so a busy screen cannot make
// the sound crackle. For now it can do one thing: play a single plain test note. The synth grows here.
import { PROCESSOR_NAME, MSG_TEST_NOTE, MSG_NOTE_DONE } from '../messages.js';

/** @typedef {import('../messages.js').TestNote} TestNote */

const TWO_PI = Math.PI * 2;

class WavehouseProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    /** @type {TestNote|null} the note that is sounding, or null */
    this.note = null;
    /** frames of the note played so far */
    this.framesDone = 0;
    /** full length of the note in frames */
    this.framesTotal = 0;
    /** where the sine wave is in its cycle, 0 to 1 */
    this.phase = 0;
    /** loudest sample of the note so far (reported back, so a muted test can still prove sound was made) */
    this.peak = 0;
    this.port.onmessage = (event) => this.onMessage(event.data);
  }

  /**
   * @param {{type: string, note?: TestNote}} msg
   * @returns {void}
   */
  onMessage(msg) {
    if (msg.type === MSG_TEST_NOTE && msg.note) {
      this.note = msg.note;
      this.framesDone = 0;
      this.framesTotal = Math.max(1, Math.round(msg.note.seconds * sampleRate));
      this.phase = 0;
      this.peak = 0;
    }
  }

  /**
   * How loud the note is at one moment: a short fade in, a hold, a short fade out (so it never clicks).
   * @param {TestNote} note
   * @param {number} frame
   * @returns {number}
   */
  levelAt(note, frame) {
    const t = frame / sampleRate;
    const left = (this.framesTotal - frame) / sampleRate;
    let gain = 1;
    if (note.attackSeconds > 0 && t < note.attackSeconds) gain = t / note.attackSeconds;
    if (note.releaseSeconds > 0 && left < note.releaseSeconds) gain = Math.min(gain, left / note.releaseSeconds);
    return note.level * gain;
  }

  /**
   * Called by the browser for every small block of sound.
   * @param {Float32Array[][]} inputs
   * @param {Float32Array[][]} outputs
   * @returns {boolean}
   */
  process(inputs, outputs) {
    const out = outputs[0];
    const note = this.note;
    if (!note || out.length === 0) return true;

    const left = out[0];
    const step = note.frequency / sampleRate;
    for (let i = 0; i < left.length; i++) {
      if (this.framesDone >= this.framesTotal) break;
      const sample = Math.sin(this.phase * TWO_PI) * this.levelAt(note, this.framesDone);
      left[i] = sample;
      const size = Math.abs(sample);
      if (size > this.peak) this.peak = size;
      this.phase += step;
      if (this.phase >= 1) this.phase -= 1;
      this.framesDone++;
    }
    for (let ch = 1; ch < out.length; ch++) out[ch].set(left);

    if (this.framesDone >= this.framesTotal) {
      this.port.postMessage({ type: MSG_NOTE_DONE, peak: this.peak, frames: this.framesDone });
      this.note = null;
    }
    return true;
  }
}

registerProcessor(PROCESSOR_NAME, WavehouseProcessor);
