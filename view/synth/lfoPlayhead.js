// Where an LFO is in its shape right now, for the playhead on the LFO editor. The sound thread only
// reports the LFO's output value (meter.sources), not its phase, so the phase is worked out here:
// it runs on at the LFO's own speed (Hz, or its length in beats at the song tempo) and is pulled
// back to the nearest point of the shape that matches the reported value, so it cannot drift.
// Pure maths with a little memory per LFO; no DOM.

import { lfoValueAt } from '../../input/paramMath.js';

/** Samples looked at when matching the reported value to the shape. */
const SEARCH = 160;
/** How close (in shape height) a match must be. */
const MATCH = 0.03;

/**
 * @typedef {Object} LfoClock
 * @property {(opts: {shape: {points: any[]}, value: number|null, polarity: number, rate: number,
 *                    sync: boolean, beats: number, bpm: number, now: number, dir?: number}) => number|null} step
 *           value: the LFO's output from the meter (null when nothing sounds); polarity: 0 = bipolar
 *           (-1..1), 1 = unipolar (0..1); beats: length in beats when synced; dir (item 134): 0 forward,
 *           1 backward, 2 back and forth. Returns where in the drawn shape the LFO reads now (0..1),
 *           or null to hide the playhead.
 */

/** @returns {LfoClock} */
export function createLfoClock() {
  let phase = 0;
  let last = 0;
  let running = false;

  return {
    step(o) {
      if (o.value === null || !Number.isFinite(o.value)) {
        running = false;
        last = o.now;
        return null;
      }
      const dt = running ? Math.min(0.1, Math.max(0, (o.now - last) / 1000)) : 0;
      if (!running) phase = 0;
      running = true;
      last = o.now;
      const hz = o.sync ? (o.bpm / 60) / Math.max(1e-6, o.beats) : o.rate;
      phase = (phase + dt * hz) % 1;
      // Item 134: Direction reads the shape at x = p, 1 - p, or forward then back within a cycle.
      const dir = o.dir || 0;
      const xOf = (/** @type {number} */ p) => (dir === 1 ? 1 - p : dir === 2 ? (p < 0.5 ? 2 * p : 2 - 2 * p) : p);
      const pOf = (/** @type {number} */ x) => (dir === 1 ? 1 - x : dir === 2 ? (phase < 0.5 ? x / 2 : 1 - x / 2) : x);
      const at = xOf(phase);
      // The height in the shape that the reported value means.
      const y = o.polarity === 0 ? (o.value + 1) / 2 : o.value;
      // Of the places where the shape has that height, take the one nearest the running phase
      // (going round the end), so a shape that passes a height twice keeps the right one.
      let best = -1;
      let bestD = 2;
      for (let i = 0; i <= SEARCH; i++) {
        const x = i / SEARCH;
        if (Math.abs(lfoValueAt(o.shape, x) - y) > MATCH) continue;
        const d = Math.min(Math.abs(x - at), 1 - Math.abs(x - at));
        if (d < bestD) { bestD = d; best = x; }
      }
      if (best >= 0 && bestD < 0.25) phase = pOf(best);
      return xOf(phase);
    },
  };
}
