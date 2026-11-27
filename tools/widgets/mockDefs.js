// Made-up ParamDefs for the control gallery. They have the shape of the real ones (ARCHITECTURE.md,
// "Defs") but are not the game's params: the engine owner writes those in data/synthParams.json.

/** @typedef {import('../../view/widgets/dom.js').ParamDef} ParamDef */

/** Original wavetable names, made up for the gallery. */
export const WAVETABLES = [
  'Basic Shapes', 'Glass Saw', 'Pulse Walk', 'Hollow Reed', 'Tin Choir', 'Soft Fold', 'Iron Bell',
  'Dust Organ', 'Rubber Bass', 'Sharp Vowels', 'Clock Harmonics', 'Wire Pluck', 'Night Pad',
  'Bitten Square', 'Bright Steps', 'Warm Tape', 'Sync Ladder', 'Cloud Formant', 'Granite', 'Slow Bloom',
];

export const WARPS = ['Off', 'Bend', 'Squeeze', 'Mirror', 'Sync', 'Fold'];
export const FILTER_TYPES = ['Low 12', 'Low 24', 'High 12', 'High 24', 'Band', 'Notch', 'Comb', 'Vowel'];
export const SYNC_RATES = ['1/32', '1/16', '1/8', '1/4', '1/2', '1 bar', '2 bars', '4 bars'];

/**
 * @param {string} id
 * @param {string} name
 * @param {number} min
 * @param {number} max
 * @param {number} def
 * @param {string} unit
 * @param {Partial<ParamDef>} [more]
 * @returns {ParamDef}
 */
function num(id, name, min, max, def, unit, more) {
  return Object.assign({ id, name, group: id.split('.')[0], kind: 'number', min, max, default: def, curve: 'lin', unit, mod: true }, more || {});
}

/**
 * @param {string} id
 * @param {string} name
 * @param {string[]} choices
 * @param {number} def
 * @returns {ParamDef}
 */
function choice(id, name, choices, def) {
  return { id, name, group: id.split('.')[0], kind: 'choice', min: 0, max: choices.length - 1, default: def, curve: 'lin', unit: '', choices, mod: false };
}

/**
 * @param {string} id
 * @param {string} name
 * @param {number} def
 * @returns {ParamDef}
 */
function toggle(id, name, def) {
  return { id, name, group: id.split('.')[0], kind: 'toggle', min: 0, max: 1, default: def, curve: 'lin', unit: '', mod: false };
}

/** @type {ParamDef[]} */
const params = [];
for (const n of [1, 2, 3]) {
  const o = 'osc' + n;
  params.push(
    toggle(o + '.on', 'On', n === 3 ? 0 : 1),
    choice(o + '.table', 'Wavetable', WAVETABLES, [1, 2, 12][n - 1]),
    num(o + '.pos', 'Position', 0, 1, 0, '%'),
    choice(o + '.warp', 'Warp', WARPS, 0),
    num(o + '.warpAmt', 'Warp', 0, 1, 0, '%'),
    num(o + '.unison', 'Unison', 1, 16, 1, '', { step: 1, mod: false }),
    num(o + '.detune', 'Detune', 0, 1, 0.2, '%'),
    num(o + '.blend', 'Blend', 0, 1, 0.75, '%'),
    num(o + '.pitch', 'Pitch', -24, 24, 0, 'st', { step: 1 }),
    num(o + '.fine', 'Fine', -100, 100, 0, 'ct'),
    num(o + '.phase', 'Phase', 0, 1, 0, '%'),
    num(o + '.pan', 'Pan', -1, 1, 0, '%'),
    num(o + '.level', 'Level', 0, 1, 0.75, '%'),
  );
}
params.push(
  toggle('sub.on', 'Sub', 1),
  choice('sub.octave', 'Octave', ['−2', '−1', '0'], 1),
  choice('sub.shape', 'Shape', ['Sine', 'Round', 'Square'], 0),
  num('sub.level', 'Level', 0, 1, 0.5, '%'),
  toggle('noise.on', 'Noise', 0),
  num('noise.color', 'Colour', -1, 1, 0, '%'),
  num('noise.level', 'Level', 0, 1, 0.25, '%'),
);
for (const n of [1, 2]) {
  const f = 'filter' + n;
  params.push(
    toggle(f + '.on', 'On', n === 1 ? 1 : 0),
    choice(f + '.type', 'Type', FILTER_TYPES, n === 1 ? 1 : 2),
    num(f + '.cutoff', 'Cutoff', 20, 20000, 1200, 'Hz', { curve: 'exp' }),
    num(f + '.reso', 'Reso', 0, 1, 0.2, '%'),
    num(f + '.drive', 'Drive', 0, 24, 0, 'dB'),
    num(f + '.key', 'Key', 0, 1, 0, '%'),
    num(f + '.env', 'Env', -1, 1, 0, '%'),
    num(f + '.mix', 'Mix', 0, 1, 1, '%'),
  );
}
for (const n of [1, 2, 3]) {
  const e = 'env' + n;
  params.push(
    num(e + '.attack', 'Attack', 0, 10000, n === 1 ? 4 : 120, 'ms', { curve: 'exp' }),
    num(e + '.hold', 'Hold', 0, 5000, 0, 'ms', { curve: 'exp' }),
    num(e + '.decay', 'Decay', 1, 20000, n === 1 ? 600 : 1400, 'ms', { curve: 'exp' }),
    num(e + '.sustain', 'Sustain', 0, 1, n === 1 ? 0.7 : 0.2, '%'),
    num(e + '.release', 'Release', 1, 20000, n === 1 ? 300 : 2200, 'ms', { curve: 'exp' }),
    num(e + '.attackCurve', 'A Curve', -1, 1, -0.3, '', { mod: false }),
    num(e + '.decayCurve', 'D Curve', -1, 1, 0.5, '', { mod: false }),
    num(e + '.releaseCurve', 'R Curve', -1, 1, 0.5, '', { mod: false }),
  );
}
params.push(num('amp.vel', 'Velocity', 0, 1, 0.5, '%'), num('amp.volume', 'Volume', -48, 6, -6, 'dB'));
for (const n of [1, 2, 3, 4]) {
  const l = 'lfo' + n;
  params.push(
    num(l + '.rate', 'Rate', 0.01, 50, 2, 'Hz', { curve: 'exp' }),
    choice(l + '.sync', 'Sync', SYNC_RATES, 3),
    num(l + '.smooth', 'Smooth', 0, 1, 0, '%'),
    num(l + '.phase', 'Phase', 0, 1, 0, '%'),
    num(l + '.delay', 'Delay', 0, 5000, 0, 'ms', { curve: 'exp' }),
  );
}
for (const n of [1, 2, 3, 4]) params.push(num('macro' + n, 'Macro ' + n, 0, 1, 0, '%', { mod: false }));

/** The synth's made-up params, and a lookup by id. */
export const SYNTH = {
  params,
  /** @type {Object<string, ParamDef>} */
  byId: Object.fromEntries(params.map((p) => [p.id, p])),
  sources: [
    { id: 'env2', name: 'Env 2' }, { id: 'env3', name: 'Env 3' },
    { id: 'lfo1', name: 'LFO 1' }, { id: 'lfo2', name: 'LFO 2' }, { id: 'lfo3', name: 'LFO 3' }, { id: 'lfo4', name: 'LFO 4' },
    { id: 'macro1', name: 'Macro 1' }, { id: 'macro2', name: 'Macro 2' }, { id: 'macro3', name: 'Macro 3' }, { id: 'macro4', name: 'Macro 4' },
    { id: 'vel', name: 'Velocity' }, { id: 'note', name: 'Note' }, { id: 'random', name: 'Random' },
  ],
};

/** Song and mixer params (not synth params; made up the same way). */
export const SONG = {
  bpm: num('bpm', 'Tempo', 40, 300, 120, '', { step: 0.01, mod: false }),
  swing: num('swing', 'Swing', 0, 0.75, 0, '%', { mod: false }),
  volume: num('volume', 'Volume', 0, 1.5, 1, '', { mod: false }),
  pan: num('pan', 'Pan', -1, 1, 0, '%', { mod: false }),
  mute: toggle('mute', 'Mute', 0),
  solo: toggle('solo', 'Solo', 0),
};

/** Mock mixer tracks. color is a track colour index (0..11). */
export const TRACKS = [
  { id: 't1', name: 'Drums', color: 0 },
  { id: 't2', name: 'Bass', color: 6 },
  { id: 't3', name: 'Lead', color: 2 },
  { id: 't4', name: 'Pads', color: 8 },
  { id: 't5', name: 'Keys', color: 4 },
];

export const TRACK_COLOR_NAMES = ['Coral', 'Tangerine', 'Mustard', 'Lime', 'Green', 'Teal', 'Sky', 'Blue', 'Violet', 'Orchid', 'Rose', 'Stone'];
