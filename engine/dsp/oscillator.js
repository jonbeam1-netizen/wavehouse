// The wavetable oscillator's inner loops: read every unison copy of one oscillator for one block
// and add it into a stereo buffer. One loop per warp mode, so the choice is made once per block
// and not once per sample. These loops are where most of the synth's time goes, so they stay plain:
// typed arrays, no calls that cannot be inlined, no objects made.
//
// The phase step glides from its old value to its new one across the block, sample by sample, so
// a glide or vibrato is a smooth curve and not a staircase (a staircase adds faint unwanted tones).
// Hard sync gets a small correction at the moment the wave restarts (a "polyBLEP"), which takes
// out most of the harsh folded-back tones that a sudden jump makes.

export const WARP_OFF = 0;
export const WARP_SYNC = 1;
export const WARP_BEND = 2;
export const WARP_SQUEEZE = 3;
export const WARP_MIRROR = 4;
export const WARP_FOLD = 5;
export const WARP_FM = 6;
export const WARP_PINCH = 7;
export const WARP_STEPS = 8;
export const WARP_SINEFOLD = 9;
export const WARP_DRIVE = 10;

/** The second warp (it reshapes the level after the first one). */
export const WARP2_OFF = 0;
export const WARP2_FOLD = 1;
export const WARP2_SINEFOLD = 2;
export const WARP2_DRIVE = 3;
export const WARP2_CRUSH = 4;

const HALF_PI = Math.PI / 2;

/**
 * Reads one point of a wave, blending two neighbouring frames.
 * @param {Float32Array} data
 * @param {number} w0     start of frame A
 * @param {number} w1     start of frame B
 * @param {number} morph  0 = frame A, 1 = frame B
 * @param {number} x      position in samples, 0 <= x < size
 * @returns {number}
 */
function tap(data, w0, w1, morph, x) {
  const i0 = x | 0;
  const fr = x - i0;
  const a0 = data[w0 + i0];
  const a = a0 + (data[w0 + i0 + 1] - a0) * fr;
  const b0 = data[w1 + i0];
  const b = b0 + (data[w1 + i0 + 1] - b0) * fr;
  return a + (b - a) * morph;
}

/** Just under 1, so a phase can never read past the end of a wave. */
const ALMOST_ONE = 0.9999999;

/**
 * Folds a number back into -1..1 like a triangle.
 * @param {number} y
 * @returns {number}
 */
function fold(y) {
  let z = (y + 1) * 0.25;
  z -= Math.floor(z);
  return 1 - Math.abs(4 * z - 2);
}

/**
 * A soft clipper (the same curve as the filter's): stays at +-1 past +-3.
 * @param {number} x
 * @returns {number}
 */
function clip(x) {
  if (x > 3) return 1;
  if (x < -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

/**
 * The number a warp mode's loop needs, from its Amount knob (0..1). One place, so the voice, the
 * checks and the picture on screen (view/synth/warpMath.js keeps a copy) agree.
 * @param {number} mode  WARP_ number
 * @param {number} amt   0..1
 * @param {any} E        data/tuning.json "engine"
 * @returns {number}
 */
export function warpNumber(mode, amt, E) {
  if (mode === WARP_SYNC) return 1 + amt * (E.syncMaxRatio - 1);
  if (mode === WARP_BEND || mode === WARP_PINCH) return 1 + amt * (E.bendMax - 1);
  if (mode === WARP_SQUEEZE) return 0.5 - amt * (0.5 - E.squeezeMin);
  if (mode === WARP_MIRROR) return amt;
  if (mode === WARP_FOLD || mode === WARP_SINEFOLD) return 1 + amt * (E.foldMaxGain - 1);
  if (mode === WARP_FM) return amt * E.fmMaxDepth;
  if (mode === WARP_STEPS) return Math.max(2, Math.round(Math.pow(2, E.stepsMaxBits * (1 - amt))));
  if (mode === WARP_DRIVE) return 1 + amt * (E.warpDriveMax - 1);
  return 0;
}

/**
 * The same for the second warp.
 * @param {number} mode2  WARP2_ number
 * @param {number} amt    0..1
 * @param {any} E
 * @returns {number}
 */
export function warp2Number(mode2, amt, E) {
  if (mode2 === WARP2_FOLD || mode2 === WARP2_SINEFOLD) return 1 + amt * (E.foldMaxGain - 1);
  if (mode2 === WARP2_DRIVE) return 1 + amt * (E.warpDriveMax - 1);
  if (mode2 === WARP2_CRUSH) return Math.pow(2, E.crushMaxBits - amt * (E.crushMaxBits - 1)) * 0.5;
  return 0;
}

/**
 * Where a warp reads the wave: phase in, phase out (both 0..1). Modes that reshape the level
 * instead (Mirror, Fold, Sine fold, Drive) and FM (which needs the other oscillator) give p back.
 * @param {number} mode
 * @param {number} warp   from warpNumber
 * @param {number} p      0..1
 * @returns {number}
 */
export function warpPhase(mode, warp, p) {
  if (mode === WARP_SYNC) { const q = p * warp; return q - Math.floor(q); }
  if (mode === WARP_BEND) return p / (warp - (warp - 1) * p);
  if (mode === WARP_SQUEEZE) return p < warp ? (p * 0.5) / warp : 0.5 + ((p - warp) * 0.5) / (1 - warp);
  if (mode === WARP_PINCH) {
    // Both halves are bent towards the middle of the wave.
    if (p < 0.5) { const u = 2 * p; return (0.5 * u) / (warp - (warp - 1) * u); }
    const u = 2 - 2 * p;
    return 1 - (0.5 * u) / (warp - (warp - 1) * u);
  }
  if (mode === WARP_STEPS) return (Math.floor(p * warp) + 0.5) / warp;
  return p;
}

/**
 * What a level-reshaping warp does to one sample.
 * @param {number} mode
 * @param {number} warp
 * @param {number} s
 * @returns {number}
 */
export function warpLevel(mode, warp, s) {
  if (mode === WARP_FOLD) return fold(s * warp);
  if (mode === WARP_SINEFOLD) return Math.sin(s * warp * HALF_PI);
  if (mode === WARP_DRIVE) return clip(s * warp) / clip(warp);
  return s;
}

/**
 * What the second warp does to one sample.
 * @param {number} mode2
 * @param {number} warp2  from warp2Number
 * @param {number} s
 * @returns {number}
 */
export function warp2Level(mode2, warp2, s) {
  if (mode2 === WARP2_FOLD) return fold(s * warp2);
  if (mode2 === WARP2_SINEFOLD) return Math.sin(s * warp2 * HALF_PI);
  if (mode2 === WARP2_DRIVE) return clip(s * warp2) / clip(warp2);
  if (mode2 === WARP2_CRUSH) return Math.round(s * warp2) / warp2;
  return s;
}

/**
 * Adds `count` unison copies of one oscillator into outL / outR.
 * @param {number} mode       WARP_ number
 * @param {number} warp       the mode's number, worked out by the voice: sync ratio, bend strength,
 *                            squeeze width, mirror mix, fold gain or FM depth
 * @param {Float32Array} data the table
 * @param {number} w0         start of frame A at the chosen level
 * @param {number} w1         start of frame B
 * @param {number} morph
 * @param {number} size       samples per wave
 * @param {number} count      unison copies
 * @param {number} base       where this oscillator's copies start in the arrays below
 * @param {Float64Array} phase
 * @param {Float64Array} step    phase step at the start of the block
 * @param {Float64Array} stepTo  phase step at the end of the block
 * @param {Float32Array} gainL
 * @param {Float32Array} gainR
 * @param {number} amp           extra gain for this call (used when two levels are blended)
 * @param {Float32Array} outL
 * @param {Float32Array} outR
 * @param {number} n
 * @param {Float32Array} modBuf  the FM source, one number per sample (FM only)
 * @returns {void}
 */
export function readCopies(mode, warp, data, w0, w1, morph, size, count, base, phase, step, stepTo, gainL, gainR, amp, outL, outR, n, modBuf) {
  // Hard sync: the jump the wave makes when it restarts (the same for every copy this block).
  let jumpHalf = 0;
  if (mode === WARP_SYNC) {
    const endQ = warp - Math.floor(warp);
    jumpHalf = 0.5 * (tap(data, w0, w1, morph, 0) - tap(data, w0, w1, morph, (endQ < ALMOST_ONE ? endQ : ALMOST_ONE) * size));
  }
  for (let c = base; c < base + count; c++) {
    let p = phase[c];
    let st = step[c];
    const dst = (stepTo[c] - st) / n;
    const gl = gainL[c] * amp;
    const gr = gainR[c] * amp;
    if (mode === WARP_OFF) {
      for (let i = 0; i < n; i++) {
        const x = p * size;
        const i0 = x | 0;
        const fr = x - i0;
        const a0 = data[w0 + i0];
        const a = a0 + (data[w0 + i0 + 1] - a0) * fr;
        const b0 = data[w1 + i0];
        const b = b0 + (data[w1 + i0 + 1] - b0) * fr;
        const s = a + (b - a) * morph;
        outL[i] += s * gl;
        outR[i] += s * gr;
        st += dst;
        p += st;
        if (p >= 1) p -= 1;
      }
    } else if (mode === WARP_SYNC) {
      for (let i = 0; i < n; i++) {
        let q = p * warp;
        q -= q | 0;
        let s = tap(data, w0, w1, morph, (q < ALMOST_ONE ? q : ALMOST_ONE) * size);
        // polyBLEP: smooth the restart jump over the samples either side of it.
        if (p < st) { const t = p / st; s += jumpHalf * (t + t - t * t - 1); }
        else if (p > 1 - st) { const t = (p - 1) / st; s += jumpHalf * (t * t + t + t + 1); }
        outL[i] += s * gl;
        outR[i] += s * gr;
        st += dst;
        p += st;
        if (p >= 1) p -= 1;
      }
    } else if (mode === WARP_BEND) {
      const k = warp - 1;
      for (let i = 0; i < n; i++) {
        // q = p / (p + c (1 - p)): starts slow and ends fast; stays inside 0..1.
        const q = p / (warp - k * p);
        const s = tap(data, w0, w1, morph, (q < ALMOST_ONE ? q : ALMOST_ONE) * size);
        outL[i] += s * gl;
        outR[i] += s * gr;
        st += dst;
        p += st;
        if (p >= 1) p -= 1;
      }
    } else if (mode === WARP_SQUEEZE) {
      const kA = 0.5 / warp;
      const kB = 0.5 / (1 - warp);
      for (let i = 0; i < n; i++) {
        const q = p < warp ? p * kA : 0.5 + (p - warp) * kB;
        const s = tap(data, w0, w1, morph, (q < ALMOST_ONE ? q : ALMOST_ONE) * size);
        outL[i] += s * gl;
        outR[i] += s * gr;
        st += dst;
        p += st;
        if (p >= 1) p -= 1;
      }
    } else if (mode === WARP_MIRROR) {
      for (let i = 0; i < n; i++) {
        let q = p < 0.5 ? 2 * p : 2 - 2 * p;
        if (q > ALMOST_ONE) q = ALMOST_ONE;
        const a = tap(data, w0, w1, morph, p * size);
        const b = tap(data, w0, w1, morph, q * size);
        const s = a + (b - a) * warp;
        outL[i] += s * gl;
        outR[i] += s * gr;
        st += dst;
        p += st;
        if (p >= 1) p -= 1;
      }
    } else if (mode === WARP_FOLD) {
      for (let i = 0; i < n; i++) {
        const s = fold(tap(data, w0, w1, morph, p * size) * warp);
        outL[i] += s * gl;
        outR[i] += s * gr;
        st += dst;
        p += st;
        if (p >= 1) p -= 1;
      }
    } else if (mode === WARP_FM) {
      for (let i = 0; i < n; i++) {
        let q = p + warp * modBuf[i];
        q -= Math.floor(q);
        const s = tap(data, w0, w1, morph, (q < ALMOST_ONE ? q : ALMOST_ONE) * size);
        outL[i] += s * gl;
        outR[i] += s * gr;
        st += dst;
        p += st;
        if (p >= 1) p -= 1;
      }
    } else if (mode === WARP_PINCH) {
      const k = warp - 1;
      for (let i = 0; i < n; i++) {
        let q;
        if (p < 0.5) { const u = 2 * p; q = (0.5 * u) / (warp - k * u); } else { const u = 2 - 2 * p; q = 1 - (0.5 * u) / (warp - k * u); }
        const s = tap(data, w0, w1, morph, (q < ALMOST_ONE ? q : ALMOST_ONE) * size);
        outL[i] += s * gl;
        outR[i] += s * gr;
        st += dst;
        p += st;
        if (p >= 1) p -= 1;
      }
    } else if (mode === WARP_STEPS) {
      const inv = 1 / warp;
      for (let i = 0; i < n; i++) {
        const q = (((p * warp) | 0) + 0.5) * inv;
        const s = tap(data, w0, w1, morph, (q < ALMOST_ONE ? q : ALMOST_ONE) * size);
        outL[i] += s * gl;
        outR[i] += s * gr;
        st += dst;
        p += st;
        if (p >= 1) p -= 1;
      }
    } else if (mode === WARP_SINEFOLD) {
      const k = warp * HALF_PI;
      for (let i = 0; i < n; i++) {
        const s = Math.sin(tap(data, w0, w1, morph, p * size) * k);
        outL[i] += s * gl;
        outR[i] += s * gr;
        st += dst;
        p += st;
        if (p >= 1) p -= 1;
      }
    } else {
      // Drive: a soft clip, brought back so a full wave still peaks at 1.
      const norm = 1 / clip(warp);
      for (let i = 0; i < n; i++) {
        const s = clip(tap(data, w0, w1, morph, p * size) * warp) * norm;
        outL[i] += s * gl;
        outR[i] += s * gr;
        st += dst;
        p += st;
        if (p >= 1) p -= 1;
      }
    }
    phase[c] = p;
  }
}

/**
 * The same as readCopies with a second warp after the first (two warps stacked). One loop for
 * every pair of modes, so it is a little slower than the loops above; it only runs for an
 * oscillator whose Warp 2 is on.
 * @param {number} mode       WARP_ number (may be WARP_OFF)
 * @param {number} warp
 * @param {number} mode2      WARP2_ number, not off
 * @param {number} warp2      from warp2Number
 * @param {Float32Array} data
 * @param {number} w0
 * @param {number} w1
 * @param {number} morph
 * @param {number} size
 * @param {number} count
 * @param {number} base
 * @param {Float64Array} phase
 * @param {Float64Array} step
 * @param {Float64Array} stepTo
 * @param {Float32Array} gainL
 * @param {Float32Array} gainR
 * @param {number} amp
 * @param {Float32Array} outL
 * @param {Float32Array} outR
 * @param {number} n
 * @param {Float32Array} modBuf
 * @returns {void}
 */
export function readCopiesShaped(mode, warp, mode2, warp2, data, w0, w1, morph, size, count, base, phase, step, stepTo, gainL, gainR, amp, outL, outR, n, modBuf) {
  let jumpHalf = 0;
  if (mode === WARP_SYNC) {
    const endQ = warp - Math.floor(warp);
    jumpHalf = 0.5 * (tap(data, w0, w1, morph, 0) - tap(data, w0, w1, morph, (endQ < ALMOST_ONE ? endQ : ALMOST_ONE) * size));
  }
  for (let c = base; c < base + count; c++) {
    let p = phase[c];
    let st = step[c];
    const dst = (stepTo[c] - st) / n;
    const gl = gainL[c] * amp;
    const gr = gainR[c] * amp;
    for (let i = 0; i < n; i++) {
      let q = p;
      if (mode === WARP_FM) { q = p + warp * modBuf[i]; q -= Math.floor(q); } else if (mode !== WARP_OFF) q = warpPhase(mode, warp, p);
      let s = tap(data, w0, w1, morph, (q < ALMOST_ONE ? q : ALMOST_ONE) * size);
      if (mode === WARP_SYNC) {
        if (p < st) { const t = p / st; s += jumpHalf * (t + t - t * t - 1); } else if (p > 1 - st) { const t = (p - 1) / st; s += jumpHalf * (t * t + t + t + 1); }
      } else if (mode === WARP_MIRROR) {
        let m = p < 0.5 ? 2 * p : 2 - 2 * p;
        if (m > ALMOST_ONE) m = ALMOST_ONE;
        s += (tap(data, w0, w1, morph, m * size) - s) * warp;
      } else if (mode === WARP_FOLD || mode === WARP_SINEFOLD || mode === WARP_DRIVE) s = warpLevel(mode, warp, s);
      s = warp2Level(mode2, warp2, s);
      outL[i] += s * gl;
      outR[i] += s * gr;
      st += dst;
      p += st;
      if (p >= 1) p -= 1;
    }
    phase[c] = p;
  }
}

/**
 * Reads one plain copy into a mono buffer (the FM source and the sub oscillator). The step glides
 * from st0 to st1 across the block.
 * @param {Float32Array} data
 * @param {number} w0
 * @param {number} w1
 * @param {number} morph
 * @param {number} size
 * @param {number} p      start phase
 * @param {number} st0    phase step at the start of the block
 * @param {number} st1    phase step at the end
 * @param {Float32Array} out
 * @param {number} n
 * @returns {number} the phase after the block
 */
export function readMono(data, w0, w1, morph, size, p, st0, st1, out, n) {
  let st = st0;
  const dst = (st1 - st0) / n;
  for (let i = 0; i < n; i++) {
    out[i] = tap(data, w0, w1, morph, p * size);
    st += dst;
    p += st;
    if (p >= 1) p -= 1;
  }
  return p;
}
