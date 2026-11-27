// Turns a wavetable recipe (data/wavetables.json) into a playable table. Pure maths, no DOM and no
// audio, so it runs in the table worker (engine/tables/tableWorker.js) and on check pages alike.
//
// A built table holds `levels` copies of `frames` single-cycle waves of `size` samples, plus one
// repeated sample at the end of each wave (so the oscillator can read i and i + 1 without a wrap).
// Level 0 has the most overtones; each next level keeps half as many. A high note reads a higher
// level, so its overtones never pass half the sample rate (that is what "band-limited" means here).
// Sample i of frame f at level l is data[((l * frames) + f) * (size + 1) + i].

/**
 * @typedef {Object} BuiltTable
 * @property {string} id
 * @property {number} frames
 * @property {number} size
 * @property {number} levels
 * @property {Float32Array} data
 */

/**
 * The numbers the builder needs (data/tuning.json, "tables").
 * @typedef {Object} TableSizes
 * @property {number} size        samples per wave, a power of two
 * @property {number} frames      waves per table when a recipe does not say
 * @property {number} oversample  how much finer a formula is drawn before it is turned into overtones
 */

const TWO_PI = Math.PI * 2;

/** @type {Map<number, {cos: Float64Array, sin: Float64Array, rev: Uint32Array}>} */
const fftCache = new Map();

/**
 * Twiddle numbers and the bit-reversed order for one FFT size, made once and kept.
 * @param {number} n  a power of two
 * @returns {{cos: Float64Array, sin: Float64Array, rev: Uint32Array}}
 */
function fftSetup(n) {
  let s = fftCache.get(n);
  if (s) return s;
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((TWO_PI * i) / n);
    sin[i] = Math.sin((TWO_PI * i) / n);
  }
  const bits = Math.round(Math.log2(n));
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  s = { cos, sin, rev };
  fftCache.set(n, s);
  return s;
}

/**
 * A plain radix-2 FFT, in place. Forward uses e^(-i...), inverse uses e^(+i...) and does not divide by n.
 * @param {Float64Array} re
 * @param {Float64Array} im
 * @param {boolean} inverse
 * @returns {void}
 */
export function fft(re, im, inverse) {
  const n = re.length;
  const { cos, sin, rev } = fftSetup(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const stride = n / len;
    for (let start = 0; start < n; start += len) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * stride];
        const wi = sign * sin[k * stride];
        const a = start + k;
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

/**
 * A small seeded random number maker (the same seed always gives the same table).
 * @param {number} seed
 * @returns {() => number} numbers from 0 to 1
 */
function seeded(seed) {
  let a = (seed | 0) + 0x6d2b79f5;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A recipe number that may move across the table: a plain number stays put, a list is spread evenly
 * from the first frame to the last, and the frames in between blend the two nearest entries.
 * @param {number|number[]|undefined} value
 * @param {number} morph    0 at the first frame, 1 at the last
 * @param {number} fallback
 * @returns {number}
 */
export function valueAt(value, morph, fallback) {
  if (typeof value === 'number') return value;
  if (!Array.isArray(value) || value.length === 0) return fallback;
  if (value.length === 1) return value[0];
  const x = Math.min(1, Math.max(0, morph)) * (value.length - 1);
  const i = Math.min(value.length - 2, Math.floor(x));
  const t = x - i;
  return value[i] + (value[i + 1] - value[i]) * t;
}

/**
 * The size of overtone h for the plain shapes (before tilt and cut).
 * @param {string} base
 * @param {number} h
 * @returns {number}
 */
function baseAmp(base, h) {
  if (base === 'square') return h % 2 === 1 ? 1 / h : 0;
  if (base === 'flat') return 1;
  return 1 / h;
}

/**
 * Fills one spectrum from a 'wave' description: cos and sin parts of each overtone 1..half-1.
 * @param {any} wave
 * @param {Float64Array} c   cos parts (index = overtone number)
 * @param {Float64Array} s   sin parts
 * @returns {void}
 */
function waveSpectrum(wave, c, s) {
  const top = c.length - 1;
  c.fill(0);
  s.fill(0);
  const type = wave && typeof wave.type === 'string' ? wave.type : 'sine';
  if (type === 'sine') {
    s[1] = 1;
  } else if (type === 'saw') {
    for (let h = 1; h < top; h++) s[h] = 1 / h;
  } else if (type === 'square') {
    for (let h = 1; h < top; h += 2) s[h] = 1 / h;
  } else if (type === 'triangle') {
    for (let h = 1; h < top; h += 2) s[h] = (((h - 1) / 2) % 2 === 0 ? 1 : -1) / (h * h);
  } else if (type === 'pulse') {
    const w = typeof wave.width === 'number' ? wave.width : 0.5;
    for (let h = 1; h < top; h++) {
      c[h] = Math.sin(TWO_PI * h * w) / h;
      s[h] = (1 - Math.cos(TWO_PI * h * w)) / h;
    }
  } else if (type === 'partials') {
    for (const p of Array.isArray(wave.partials) ? wave.partials : []) {
      const h = Math.round(p[0]);
      if (h >= 1 && h < top) s[h] += p[1];
    }
  } else if (type === 'formants') {
    const base = typeof wave.base === 'string' ? wave.base : 'saw';
    const floor = typeof wave.floor === 'number' ? wave.floor : 0.1;
    const peaks = Array.isArray(wave.peaks) ? wave.peaks : [];
    for (let h = 1; h < top; h++) {
      let lift = floor;
      for (const p of peaks) {
        const d = (h - p[0]) / Math.max(0.1, p[1]);
        lift += p[2] * Math.exp(-d * d);
      }
      s[h] = baseAmp(base, h) * lift;
    }
  } else if (type === 'random') {
    const rnd = seeded(typeof wave.seed === 'number' ? wave.seed : 1);
    const count = Math.min(top - 1, typeof wave.count === 'number' ? wave.count : 32);
    const slope = typeof wave.slope === 'number' ? wave.slope : 1;
    for (let h = 1; h <= count; h++) {
      const r = rnd();
      s[h] = ((r * r) / Math.pow(h, slope)) * (rnd() < 0.5 ? -1 : 1);
    }
    s[1] += 0.5;
  }
  shapeSpectrum(c, s, wave && wave.tilt, wave && wave.cut, 0);
  if (wave && wave.phases === 'spread') {
    // Turn every overtone by its own fixed angle. The sound stays the same, but the wave gets fewer
    // tall spikes, so it can be louder after the peak is made 1.
    const rnd = seeded(typeof wave.seed === 'number' ? wave.seed : 7);
    for (let h = 2; h < top; h++) {
      const a = Math.hypot(c[h], s[h]);
      const angle = rnd() * TWO_PI;
      c[h] = a * Math.sin(angle);
      s[h] = a * Math.cos(angle);
    }
  }
}

/**
 * Tilts and rolls off a spectrum in place.
 * @param {Float64Array} c
 * @param {Float64Array} s
 * @param {number|number[]|undefined} tilt   dB per octave (above 0 = brighter)
 * @param {number|number[]|undefined} cut    overtone number where a gentle roll-off starts
 * @param {number} morph
 * @returns {void}
 */
function shapeSpectrum(c, s, tilt, cut, morph) {
  const t = valueAt(tilt, morph, 0);
  const k = valueAt(cut, morph, 0);
  if (t === 0 && k <= 0) return;
  for (let h = 1; h < c.length; h++) {
    let g = 1;
    if (t !== 0) g *= Math.pow(10, (t * Math.log2(h)) / 20);
    if (k > 0) { const r = h / k; g /= Math.sqrt(1 + r * r * r * r); }
    c[h] *= g;
    s[h] *= g;
  }
}

/**
 * A plain shape at phase p (0..1), for formulas.
 * @param {string} base
 * @param {number} p
 * @returns {number}
 */
function shapeAt(base, p) {
  if (base === 'saw') return 2 * p - 1;
  if (base === 'tri') return p < 0.5 ? 4 * p - 1 : 3 - 4 * p;
  if (base === 'square') return p < 0.5 ? 1 : -1;
  return Math.sin(TWO_PI * p);
}

/**
 * Folds a number back into -1..1 like a triangle (a wavefolder).
 * @param {number} y
 * @returns {number}
 */
function fold(y) {
  let z = (y + 1) * 0.25;
  z -= Math.floor(z);
  return 1 - Math.abs(4 * z - 2);
}

/**
 * One frame of a formula, drawn as samples: x is 0..1 across one cycle.
 * @param {any} f       the formula
 * @param {number} morph
 * @param {Float64Array} out
 * @returns {void}
 */
function formulaWave(f, morph, out) {
  const n = out.length;
  const type = f.type;
  const base = typeof f.base === 'string' ? f.base : 'sine';
  if (type === 'pulse') {
    const w = valueAt(f.width, morph, 0.5);
    for (let i = 0; i < n; i++) out[i] = i / n < w ? 1 : -1;
  } else if (type === 'fm') {
    const r = Math.round(valueAt(f.ratio, morph, 1));
    const index = valueAt(f.index, morph, 1);
    const r2 = Math.round(valueAt(f.ratio2, morph, 1));
    const index2 = valueAt(f.index2, morph, 0);
    for (let i = 0; i < n; i++) {
      const x = i / n;
      out[i] = Math.sin(TWO_PI * x + index * Math.sin(TWO_PI * r * x + index2 * Math.sin(TWO_PI * r2 * x)));
    }
  } else if (type === 'fold') {
    const gain = valueAt(f.gain, morph, 1);
    const bias = valueAt(f.bias, morph, 0);
    for (let i = 0; i < n; i++) out[i] = fold(Math.sin((TWO_PI * i) / n) * gain + bias);
  } else if (type === 'drive') {
    const drive = Math.max(0.01, valueAt(f.drive, morph, 1));
    const bias = valueAt(f.bias, morph, 0);
    for (let i = 0; i < n; i++) out[i] = Math.tanh(shapeAt(base, i / n) * drive + bias);
  } else if (type === 'steps') {
    const levels = Math.max(1, valueAt(f.levels, morph, 16));
    const hold = Math.max(1, Math.round(valueAt(f.hold, morph, 64)));
    const q = levels / 2;
    for (let i = 0; i < n; i++) {
      const x = Math.floor((i / n) * hold) / hold;
      out[i] = Math.round(shapeAt(base, x) * q) / q;
    }
  } else if (type === 'sync') {
    const ratio = Math.max(1, valueAt(f.ratio, morph, 1));
    const win = valueAt(f.window, morph, 0);
    for (let i = 0; i < n; i++) {
      const x = i / n;
      const p = x * ratio;
      out[i] = shapeAt(base, p - Math.floor(p)) * Math.pow(1 - x, win);
    }
  } else {
    for (let i = 0; i < n; i++) out[i] = Math.sin((TWO_PI * i) / n);
  }
}

/**
 * Builds one table from its recipe.
 * @param {any} recipe
 * @param {TableSizes} sizes
 * @returns {BuiltTable}
 */
export function buildTable(recipe, sizes) {
  const size = sizes.size;
  const half = size / 2;
  const levels = Math.round(Math.log2(half)) + 1;
  const frames = Math.max(1, Math.round(typeof recipe.frames === 'number' ? recipe.frames : sizes.frames));
  const stride = size + 1;
  const data = new Float32Array(levels * frames * stride);

  const c = new Float64Array(half + 1);
  const s = new Float64Array(half + 1);
  const re = new Float64Array(size);
  const im = new Float64Array(size);

  // Spectra of the key frames, worked out once.
  const keys = Array.isArray(recipe.keys) ? recipe.keys.slice().sort((a, b) => a.at - b.at) : [];
  const keySpectra = keys.map((k) => {
    const kc = new Float64Array(half + 1);
    const ks = new Float64Array(half + 1);
    waveSpectrum(k.wave, kc, ks);
    return { at: k.at, c: kc, s: ks };
  });
  const over = Math.max(1, sizes.oversample | 0);
  const drawn = new Float64Array(size * over);
  const dre = new Float64Array(size * over);
  const dim = new Float64Array(size * over);

  for (let f = 0; f < frames; f++) {
    const morph = frames > 1 ? f / (frames - 1) : 0;
    c.fill(0);
    s.fill(0);
    if (recipe.formula) {
      formulaWave(recipe.formula, morph, drawn);
      const m = drawn.length;
      for (let i = 0; i < m; i++) { dre[i] = drawn[i]; dim[i] = 0; }
      fft(dre, dim, false);
      for (let h = 1; h < half; h++) {
        c[h] = (2 * dre[h]) / m;
        s[h] = (-2 * dim[h]) / m;
      }
    } else if (keySpectra.length > 0) {
      // Blend the two key frames around this frame, overtone by overtone.
      let k1 = 0;
      while (k1 < keySpectra.length - 1 && keySpectra[k1 + 1].at < morph) k1++;
      const a = keySpectra[k1];
      const b = keySpectra[Math.min(keySpectra.length - 1, k1 + 1)];
      const span = b.at - a.at;
      const t = span > 0 ? Math.min(1, Math.max(0, (morph - a.at) / span)) : 0;
      for (let h = 1; h < half; h++) {
        c[h] = a.c[h] + (b.c[h] - a.c[h]) * t;
        s[h] = a.s[h] + (b.s[h] - a.s[h]) * t;
      }
    } else {
      s[1] = 1;
    }
    const post = recipe.post || {};
    shapeSpectrum(c, s, post.tilt, post.cut, morph);
    c[0] = 0;
    s[0] = 0;

    // Every level: keep only the overtones that level may have, then turn back into samples.
    let scale = 1;
    for (let l = 0; l < levels; l++) {
      const keep = l === 0 ? half - 1 : half >> l;
      re.fill(0);
      im.fill(0);
      for (let h = 1; h <= keep; h++) {
        re[h] = (c[h] * size) / 2;
        im[h] = (-s[h] * size) / 2;
        re[size - h] = re[h];
        im[size - h] = -im[h];
      }
      fft(re, im, true);
      if (l === 0) {
        // Every frame peaks at 1 at its fullest level, and the other levels share that scale,
        // so a note does not jump in loudness when it moves to another level.
        let peak = 0;
        for (let i = 0; i < size; i++) peak = Math.max(peak, Math.abs(re[i] / size));
        scale = peak > 1e-9 ? 1 / peak : 0;
      }
      const start = (l * frames + f) * stride;
      for (let i = 0; i < size; i++) data[start + i] = (re[i] / size) * scale;
      data[start + size] = data[start];
    }
  }
  return { id: String(recipe.id), frames, size, levels, data };
}
