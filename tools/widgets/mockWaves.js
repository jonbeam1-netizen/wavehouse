// Made-up wavetables for the control gallery, worked out from simple formulas. Not the game's
// wavetables (the engine owner makes those from data/wavetables.json).

const FRAMES = 32;
const SIZE = 256;
const TAU = Math.PI * 2;

/**
 * Scales a frame so its loudest sample is 1.
 * @param {Float32Array} f
 * @returns {Float32Array}
 */
function normalize(f) {
  let peak = 0;
  for (let i = 0; i < f.length; i++) peak = Math.max(peak, Math.abs(f[i]));
  if (peak > 0) for (let i = 0; i < f.length; i++) f[i] /= peak;
  return f;
}

/**
 * A frame from harmonic amplitudes.
 * @param {(h: number) => number} amp   amplitude of harmonic h (1 based)
 * @param {number} count
 * @returns {Float32Array}
 */
function additive(amp, count) {
  const f = new Float32Array(SIZE);
  for (let h = 1; h <= count; h++) {
    const a = amp(h);
    if (!a) continue;
    for (let i = 0; i < SIZE; i++) f[i] += a * Math.sin((TAU * h * i) / SIZE);
  }
  return normalize(f);
}

/** @type {Array<(k: number) => Float32Array>} one generator per family; k runs 0..1 through the table */
const FAMILIES = [
  // Basic shapes: sine, then more and more of a saw.
  (k) => additive((h) => (h === 1 ? 1 : k * k / h), 1 + Math.round(k * 40)),
  // Glass saw: a saw whose upper harmonics come and go.
  (k) => additive((h) => (1 / h) * (0.5 + 0.5 * Math.cos(h * (0.3 + k * 1.7))), 48),
  // Pulse walk: a pulse that narrows.
  (k) => {
    const width = 0.5 - k * 0.44;
    const f = new Float32Array(SIZE);
    for (let i = 0; i < SIZE; i++) {
      const p = i / SIZE;
      const edge = Math.min(Math.abs(p - width), Math.abs(p), Math.abs(1 - p)) * 40;
      f[i] = (p < width ? 1 : -1) * Math.min(1, edge);
    }
    return normalize(f);
  },
  // Hollow reed: odd harmonics with a moving peak.
  (k) => additive((h) => (h % 2 ? Math.exp(-Math.pow((h - (3 + k * 18)) / 4, 2)) + 0.6 / h : 0), 40),
  // Soft fold: a sine pushed harder and harder into folding.
  (k) => {
    const drive = 1 + k * 5;
    const f = new Float32Array(SIZE);
    for (let i = 0; i < SIZE; i++) f[i] = Math.sin(drive * Math.sin((TAU * i) / SIZE));
    return normalize(f);
  },
  // Bell: a few partials whose balance turns over.
  (k) => additive((h) => ({ 1: 1 - k * 0.6, 3: 0.5, 5: 0.2 + k * 0.6, 7: k * 0.5, 11: k * k * 0.4 })[h] || 0, 12),
];

/** @type {Map<number, Float32Array[]>} */
const cache = new Map();

/**
 * The frames of wavetable number `index` (one of the gallery's names).
 * @param {number} index
 * @returns {Float32Array[]}
 */
export function tableFrames(index) {
  const hit = cache.get(index);
  if (hit) return hit;
  const make = FAMILIES[index % FAMILIES.length];
  const frames = [];
  for (let i = 0; i < FRAMES; i++) frames.push(make(i / (FRAMES - 1)));
  cache.set(index, frames);
  return frames;
}
