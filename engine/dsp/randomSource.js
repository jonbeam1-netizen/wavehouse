// The random modulation sources ("Random 1", "Random 2"...): a few slow generators that are worked
// out once per small block, like the LFOs. Each voice has a bank of its own (kind "Each note") and
// each track has one more (kind "All notes"). Four kinds:
//   Steps   jumps to a new random value on every tick,
//   Smooth  glides from one random value to the next,
//   Orbit   a small chaos formula (the "logistic map"): it almost repeats, then breaks away,
//   Drift   a random walk that is pulled gently back to the middle: it wanders and never settles.
// A tick comes `rate` times a second (or once per tempo length). Values run from -1 to 1.
// Nothing here makes memory after the bank is made.

export const RND_STEPS = 0;
export const RND_SMOOTH = 1;
export const RND_ORBIT = 2;
export const RND_DRIFT = 3;

/** The chaos formula's number: just under 4, where it never settles into a loop. */
const ORBIT_R = 3.92;
/** Drift: how much of the last place is kept at each tick, and how big a step is. */
const DRIFT_KEEP = 0.82;
const DRIFT_STEP = 0.75;

export class RandomBank {
  /**
   * @param {number} count  how many generators
   * @param {number} seed   start of this bank's own random numbers
   */
  constructor(count, seed) {
    this.count = count;
    this.phase = new Float64Array(count);
    this.prev = new Float64Array(count);
    this.next = new Float64Array(count);
    this.orbit = new Float64Array(count);
    /** the value now, -1..1 */
    this.value = new Float64Array(count);
    this.rng = (Math.imul(seed | 0, 747796405) + 2891336453) | 1;
  }

  /** @returns {number} a random number 0..1 from this bank's own sequence */
  random() {
    let x = this.rng;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rng = x;
    return (x >>> 0) / 4294967296;
  }

  /**
   * Starts generator r again (a new note).
   * @param {number} r
   * @param {number} kind
   * @returns {void}
   */
  restart(r, kind) {
    this.phase[r] = 0;
    this.orbit[r] = 0.1 + 0.8 * this.random();
    this.prev[r] = this.random() * 2 - 1;
    this.next[r] = kind === RND_ORBIT ? this.orbit[r] * 2 - 1 : this.random() * 2 - 1;
    this.value[r] = kind === RND_STEPS ? this.next[r] : this.prev[r];
  }

  /**
   * Moves generator r on and works out its value.
   * @param {number} r
   * @param {number} kind
   * @param {number} ticks  how many ticks this block covers (rate x seconds; mostly far under 1)
   * @returns {void}
   */
  advance(r, kind, ticks) {
    let p = this.phase[r] + (ticks > 0 ? ticks : 0);
    let guard = 0;
    while (p >= 1 && guard < 8) {
      p -= 1;
      guard++;
      this.prev[r] = this.next[r];
      if (kind === RND_ORBIT) {
        let x = this.orbit[r];
        x = ORBIT_R * x * (1 - x);
        // Rounding could park it on 0 or 1 for ever: nudge it back in.
        if (!(x > 0.0001 && x < 0.9999)) x = 0.1 + 0.8 * this.random();
        this.orbit[r] = x;
        this.next[r] = x * 2 - 1;
      } else if (kind === RND_DRIFT) {
        let v = this.next[r] * DRIFT_KEEP + (this.random() * 2 - 1) * DRIFT_STEP;
        if (v > 1) v = 2 - v; else if (v < -1) v = -2 - v;
        this.next[r] = v;
      } else {
        this.next[r] = this.random() * 2 - 1;
      }
    }
    if (p >= 1) p -= Math.floor(p);
    this.phase[r] = p;
    if (kind === RND_STEPS) this.value[r] = this.next[r];
    else if (kind === RND_ORBIT) this.value[r] = this.prev[r] + (this.next[r] - this.prev[r]) * p;
    else {
      const w = p * p * (3 - 2 * p);
      this.value[r] = this.prev[r] + (this.next[r] - this.prev[r]) * w;
    }
  }
}
