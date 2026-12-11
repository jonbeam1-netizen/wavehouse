// Batch 1 (item 23 G): hearing a sound clicked in the browser before it is loaded, like the
// well-known pattern programs do. The sound thread keeps a small list of previews here. Each one is
// an instrument of its own, made from a whole track the page sent (never in the song, never sent to
// friends), with a few timed notes. It plays straight into the master sum at its own quiet gain: no
// mixer track, none of the instrument's effects (so no tail rings on after the cut), but the master
// stage and the page's own volume and mute still apply.
//
// A new preview fades the ones before it out at once (the instruments' own quick panic fade). A
// preview waits for its wavetables or bank sounds (up to waitMs, then it is dropped), and is cut
// with the same quick fade maxMs after it starts.

import { SynthTrack } from './synthTrack.js';
import { SamplerTrack } from './sampler.js';
import { DrumTrack } from './drums.js';

/** @typedef {import('../../song/song.js').Track} Track */

/** The id the preview instruments go by (no track of a song can have it). */
export const PREVIEW_ID = '~preview';

/** Previews kept at once: the one playing and the ones still fading out. */
const MAX_PREVIEWS = 4;

/**
 * One note of a preview, in samples from its start.
 * @typedef {Object} PreviewNote
 * @property {number} on     sample it starts on
 * @property {number} off    sample it is let go on
 * @property {number} pitch
 * @property {number} vel
 */

/**
 * @typedef {Object} Preview
 * @property {SynthTrack|SamplerTrack|DrumTrack} inst
 * @property {PreviewNote[]} notes
 * @property {number} gain
 * @property {number} t          samples played since it started (counts only once it started)
 * @property {number} waited     samples it waited for its tables or sounds
 * @property {number} waitMax
 * @property {number} end        the sample it is cut on
 * @property {boolean} started
 * @property {boolean} cut       its quick fade has begun (or it was given up)
 * @property {boolean[]} hit     per note: on sent
 * @property {boolean[]} let     per note: off sent
 */

export class Previewer {
  /**
   * @param {number} rate     the sample rate
   * @param {(kind: string, id: string) => (SynthTrack|SamplerTrack|DrumTrack|null)} make   a new instrument of that kind
   * @param {import('./soundBank.js').SoundBank} bank
   */
  constructor(rate, make, bank) {
    this.rate = rate;
    this.make = make;
    this.bank = bank;
    /** @type {Preview[]} */
    this.list = [];
    /** previews started since the beginning (for checks) */
    this.count = 0;
    /** the loudest sample made since the meter last read it */
    this.peak = 0;
    this.bufL = new Float32Array(128);
    this.bufR = new Float32Array(128);
  }

  /**
   * A new preview (MSG_PREVIEW). The ones before it fade out.
   * @param {{track: Track, notes: {at: number, len: number, pitch: number, vel: number}[], gain: number, waitMs: number, maxMs: number}} msg
   * @param {boolean} panEven   the song's pan law (an instrument's own pan follows it)
   * @returns {void}
   */
  start(msg, panEven) {
    this.stop();
    const track = msg && msg.track;
    if (!track || typeof track !== 'object' || !Array.isArray(msg.notes)) return;
    const inst = this.make(String(track.kind), PREVIEW_ID);
    if (!inst) return;
    inst.panEven = panEven;
    inst.load(track, true);
    const ms = (/** @type {any} */ v, /** @type {number} */ d) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
    /** @type {PreviewNote[]} */
    const notes = [];
    for (const n of msg.notes.slice(0, 32)) {
      if (!n || !Number.isFinite(n.pitch)) continue;
      const on = Math.round((ms(n.at, 0) * this.rate) / 1000);
      notes.push({
        on, off: on + Math.max(1, Math.round((ms(n.len, 300) * this.rate) / 1000)),
        pitch: Math.max(0, Math.min(127, Math.round(n.pitch))), vel: Math.max(0, Math.min(1, ms(n.vel, 0.8))),
      });
    }
    while (this.list.length >= MAX_PREVIEWS) this.list.shift();
    this.list.push({
      inst, notes, gain: Math.max(0, Math.min(1, ms(msg.gain, 0.5))), t: 0, waited: 0,
      waitMax: Math.round((ms(msg.waitMs, 3000) * this.rate) / 1000),
      end: Math.round((ms(msg.maxMs, 1500) * this.rate) / 1000),
      started: false, cut: false, hit: notes.map(() => false), let: notes.map(() => false),
    });
    this.count++;
  }

  /** Every preview fades out now (quickly, no click). @returns {void} */
  stop() {
    for (const p of this.list) {
      if (p.cut) continue;
      p.cut = true;
      p.inst.allOff();
    }
  }

  /** A wavetable came: a waiting synth takes it. @returns {void} */
  tableArrived() {
    for (const p of this.list) if (p.inst instanceof SynthTrack) p.inst.checkTables();
  }

  /**
   * Has this preview everything it needs to sound (its wavetables, its bank sounds)?
   * @param {Preview} p
   * @returns {boolean}
   */
  ready(p) {
    const inst = p.inst;
    if (inst instanceof SynthTrack) return !inst.missingTables();
    if (inst instanceof SamplerTrack) return inst.key === '' || !!this.bank.get(inst.key);
    if (inst instanceof DrumTrack) return inst.padKeys.every((k) => k === '' || !!this.bank.get(k));
    return true;
  }

  /**
   * Adds the previews into L / R (the master sum, before the master stage), samples at..at+n.
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at
   * @param {number} n
   * @returns {void}
   */
  mix(L, R, at, n) {
    if (this.bufL.length < n) { this.bufL = new Float32Array(n); this.bufR = new Float32Array(n); }
    const bL = this.bufL;
    const bR = this.bufR;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      if (!p.started) {
        if (p.cut) { this.list.splice(i, 1); continue; }
        if (!this.ready(p)) {
          p.waited += n;
          if (p.waited > p.waitMax) this.list.splice(i, 1);
          continue;
        }
        p.started = true;
      }
      bL.fill(0, 0, n);
      bR.fill(0, 0, n);
      const inst = p.inst;
      // The notes due in this small block, to the sample, as the sequencer's are.
      let cur = 0;
      for (;;) {
        let next = -1;
        let at2 = n;
        for (let k = 0; k < p.notes.length; k++) {
          const note = p.notes[k];
          if (!p.hit[k] && note.on - p.t < at2) { at2 = Math.max(cur, note.on - p.t); next = k * 2; }
          if (!p.let[k] && p.hit[k] && note.off - p.t < at2) { at2 = Math.max(cur, note.off - p.t); next = k * 2 + 1; }
        }
        if (next < 0 || p.cut) break;
        if (at2 > cur) { inst.render(bL, bR, at2 - cur, cur); cur = at2; }
        const k = next >> 1;
        if ((next & 1) === 0) { p.hit[k] = true; inst.noteOn(p.notes[k].pitch, p.notes[k].vel); }
        else { p.let[k] = true; inst.noteOff(p.notes[k].pitch); }
      }
      if (cur < n) inst.render(bL, bR, n - cur, cur);
      p.t += n;
      if (!p.cut && p.t >= p.end) { p.cut = true; inst.allOff(); }
      const g = p.gain;
      let peak = this.peak;
      for (let s = 0; s < n; s++) {
        const a = bL[s] * g;
        const b = bR[s] * g;
        L[at + s] += a;
        R[at + s] += b;
        const m = a > 0 ? a : -a;
        const m2 = b > 0 ? b : -b;
        if (m > peak) peak = m;
        if (m2 > peak) peak = m2;
      }
      this.peak = peak;
      // Cut and quiet, or every note played out: done.
      const allLet = p.let.every(Boolean);
      if ((p.cut || allLet) && inst.activeCount() === 0) this.list.splice(i, 1);
    }
  }
}
