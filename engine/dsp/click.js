// The metronome's click (item 57 C), made by our own engine: a short tone that drops quickly, with
// a lower body under it, louder and higher on the first beat of a bar. Each player's own: it is
// never in the song, never sent to friends, never in a WAV export (an offline render starts with the
// click off). The numbers are in data/tuning.json "engine.click".
//
// The sound thread tells it where in the block a beat falls (trigger), then adds the click into the
// block it is making (render), after the master stage, so the master's effects and limiter never
// touch it. No allocation after the start.

/**
 * @typedef {Object} ClickNumbers   data/tuning.json "engine.click"
 * @property {number} hz            the tone of a plain beat
 * @property {number} accentHz      the tone of the first beat of a bar
 * @property {number} bodyHz        the lower tone under both (at half the level)
 * @property {number} decayMs       how long it takes to fall to a tenth
 * @property {number} level         loudness of a plain beat (0..1)
 * @property {number} accentLevel   loudness of the first beat of a bar
 * @property {number} attackMs      the very short rise, so it never clicks hard
 */

/** The most beats one block can hold (a block is 128 samples; even 1000 BPM is far below this). */
const MAX_TRIGGERS = 8;

/** Used when data/tuning.json has no "click". */
const DEFAULTS = { hz: 1320, accentHz: 1980, bodyHz: 660, decayMs: 26, level: 0.2, accentLevel: 0.3, attackMs: 0.5 };

export class Click {
  /**
   * @param {number} sampleRate
   * @param {Partial<ClickNumbers>} [numbers]
   */
  constructor(sampleRate, numbers) {
    const n = Object.assign({}, DEFAULTS, numbers || {});
    this.sr = sampleRate;
    this.n = n;
    /** per sample: what the level is multiplied by (falls to a tenth in decayMs) */
    this.fall = Math.pow(0.1, 1 / Math.max(1, (n.decayMs * sampleRate) / 1000));
    this.attack = Math.max(1, Math.round((n.attackMs * sampleRate) / 1000));
    /** the click sounding now */
    this.env = 0;
    this.age = 0;
    this.phase = 0;
    this.phase2 = 0;
    this.step = 0;
    this.step2 = 0;
    this.gain = 0;
    /** beats due in the block being made: sample offset and accent */
    this.at = new Int32Array(MAX_TRIGGERS);
    this.accent = new Uint8Array(MAX_TRIGGERS);
    this.count = 0;
    /** clicks started since the start (for checks) */
    this.started = 0;
  }

  /**
   * A beat falls on this sample of the block being made.
   * @param {number} offset   0..127
   * @param {boolean} accent  the first beat of a bar
   * @returns {void}
   */
  trigger(offset, accent) {
    if (this.count >= MAX_TRIGGERS) return;
    this.at[this.count] = Math.max(0, Math.floor(offset));
    this.accent[this.count] = accent ? 1 : 0;
    this.count++;
  }

  /**
   * Starts one click now.
   * @param {boolean} accent
   * @returns {void}
   */
  start(accent) {
    const n = this.n;
    const tau = 2 * Math.PI / this.sr;
    this.step = (accent ? n.accentHz : n.hz) * tau;
    this.step2 = n.bodyHz * tau;
    this.gain = accent ? n.accentLevel : n.level;
    this.phase = 0;
    this.phase2 = 0;
    this.env = 1;
    this.age = 0;
    this.started++;
  }

  /** @returns {boolean} a click is sounding or due in this block */
  busy() {
    return this.count > 0 || this.env > 1e-4;
  }

  /**
   * Adds the clicks of this block into L and R, and forgets the block's beats.
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} frames
   * @returns {void}
   */
  render(L, R, frames) {
    if (!this.busy()) { this.count = 0; return; }
    let next = 0;
    for (let i = 0; i < frames; i++) {
      while (next < this.count && this.at[next] <= i) { this.start(this.accent[next] === 1); next++; }
      if (this.env <= 1e-4) continue;
      const rise = this.age < this.attack ? this.age / this.attack : 1;
      const s = (Math.sin(this.phase) + 0.5 * Math.sin(this.phase2)) * this.env * rise * this.gain;
      L[i] += s;
      R[i] += s;
      this.phase += this.step;
      this.phase2 += this.step2;
      if (this.phase > 6.283185307179586) this.phase -= 6.283185307179586;
      if (this.phase2 > 6.283185307179586) this.phase2 -= 6.283185307179586;
      this.env *= this.fall;
      this.age++;
    }
    // A beat on the very last sample (or later, never expected) still starts.
    while (next < this.count) { this.start(this.accent[next] === 1); next++; }
    this.count = 0;
  }

  /** Silence at once (a new song, the panic). @returns {void} */
  reset() {
    this.env = 0;
    this.count = 0;
  }
}
