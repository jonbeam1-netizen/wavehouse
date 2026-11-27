// Makes the wavetables for the voice count test. They are plain maths shapes of our own, only there
// so the test reads as much memory as the real synth will. They are not the game's wavetables.

/** @typedef {import('./messages.js').TestTable} TestTable */

/**
 * How loud overtone h is in table `table`, as the wave morphs from 0 to 1.
 * @param {number} table  which of the test tables
 * @param {number} h      overtone number, 1 is the note itself
 * @param {number} morph  0 to 1 across the frames
 * @returns {number}
 */
function overtoneLevel(table, h, morph) {
  const kind = table % 3;
  if (kind === 0) return (1 / h) * (h % 2 === 1 ? 1 : 1 - morph);
  if (kind === 1) {
    const distance = h - (2 + morph * 14);
    return (1 / h) * (1 + 3 * Math.exp(-(distance * distance) / 8));
  }
  return (1 / h) * Math.sin(Math.PI * h * (0.5 - 0.4 * morph));
}

/**
 * @param {number} count   how many tables
 * @param {number} frames  waves per table (2 or more)
 * @param {number} size    samples per wave, a power of two
 * @returns {TestTable[]}
 */
export function makeTestTables(count, frames, size) {
  const half = size / 2;
  const levels = Math.round(Math.log2(half)) + 1;
  const stride = size + 1;
  const mask = size - 1;
  const sine = new Float32Array(size);
  for (let n = 0; n < size; n++) sine[n] = Math.sin((2 * Math.PI * n) / size);

  /** @type {TestTable[]} */
  const tables = [];
  const sum = new Float64Array(size);
  for (let t = 0; t < count; t++) {
    const data = new Float32Array(levels * frames * stride);
    for (let f = 0; f < frames; f++) {
      const morph = frames > 1 ? f / (frames - 1) : 0;
      sum.fill(0);
      // Add overtones one at a time. Each time the count reaches a power of two, that is one level.
      let level = levels - 1;
      for (let h = 1; h <= half; h++) {
        const amount = overtoneLevel(t, h, morph);
        if (amount !== 0) {
          for (let n = 0; n < size; n++) sum[n] += amount * sine[(h * n) & mask];
        }
        if (h === (half >> level)) {
          const start = (level * frames + f) * stride;
          for (let n = 0; n < size; n++) data[start + n] = sum[n];
          data[start + size] = sum[0];
          level--;
        }
      }
      // Make every frame the same loudness: scale all its levels by the peak of the fullest one.
      let peak = 0;
      for (let n = 0; n < size; n++) peak = Math.max(peak, Math.abs(sum[n]));
      const scale = peak > 0 ? 1 / peak : 1;
      for (let l = 0; l < levels; l++) {
        const start = (l * frames + f) * stride;
        for (let n = 0; n <= size; n++) data[start + n] *= scale;
      }
    }
    tables.push({ frames, size, levels, data });
  }
  return tables;
}
