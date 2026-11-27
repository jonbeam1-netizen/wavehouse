// The song as plain data: constants, the types, and makers for a new song, track and pattern.
// This file runs on the page and inside the sound thread, so it touches no DOM, audio, clock,
// fetch, Math.random or Date, and imports nothing from outside song/.

/** The song format number. Bump it when the shape of the song changes. */
export const FORMAT = 1;

/** Ticks in one step (a 16th note). 96 ticks to a quarter note. */
export const TICKS_PER_STEP = 24;

/** Steps in one bar (4/4 only for now). */
export const STEPS_PER_BAR = 16;

/** A drum note's pitch is this plus the pad index. */
export const DRUM_BASE_PITCH = 36;

/** Track colours are indexes 0..TRACK_COLORS-1 into the view's palette. */
export const TRACK_COLORS = 12;

/** Longest pattern, in steps (64 bars). A guard so a bad edit cannot make a huge loop. */
export const MAX_PATTERN_STEPS = 64 * STEPS_PER_BAR;

/** Latest step a placement may start on or last, in steps (1000 bars). */
export const MAX_SONG_STEPS = 1000 * STEPS_PER_BAR;

/** Highest clip grid slot index + 1 per track. */
export const MAX_SLOTS = 128;

/** Most placements on the timeline (not in the limits file yet). */
export const MAX_PLACEMENTS = 4096;

/** Most points in one drawn LFO shape. */
export const MAX_LFO_POINTS = 64;

/** Most edits inside one batch. */
export const MAX_BATCH = 4096;

/** Longest name (song, track, pattern). Longer names are cut. */
export const MAX_NAME_LENGTH = 64;

/** Longest id string. */
export const MAX_ID_LENGTH = 64;

/** Range of a few song and track numbers, kept in one place for edits.js and the views. */
export const RANGES = Object.freeze({
  swing: Object.freeze({ min: 0, max: 0.75 }),
  masterVolume: Object.freeze({ min: 0, max: 1.5 }),
  volume: Object.freeze({ min: 0, max: 1.5 }),
  pan: Object.freeze({ min: -1, max: 1 }),
  vel: Object.freeze({ min: 0, max: 1 }),
  pitch: Object.freeze({ min: 0, max: 127 }),
  amount: Object.freeze({ min: -1, max: 1 }),
});

/** Default values for a new song and track. */
export const DEFAULTS = Object.freeze({
  songName: 'New song',
  bpm: 120,
  swing: 0,
  masterVolume: 1,
  trackVolume: 0.8,
  patternSteps: 16,
  noteVel: 0.8,
});

// ---------------------------------------------------------------------------
// Types (JSDoc only). These match ARCHITECTURE.md.

/**
 * @typedef {Object} ParamDef
 * @property {string} id
 * @property {string} name
 * @property {string} group
 * @property {'number'|'choice'|'toggle'} kind
 * @property {number} min
 * @property {number} max
 * @property {number} default
 * @property {'lin'|'exp'} curve
 * @property {''|'%'|'Hz'|'ms'|'s'|'dB'|'st'|'ct'|'x'} unit
 * @property {string[]} [choices]
 * @property {number} [step]   number params only: values snap to this step in the controls (1 = whole numbers)
 * @property {boolean} mod
 */

/**
 * @typedef {Object} IdName
 * @property {string} id
 * @property {string} name
 */

/**
 * @typedef {Object} Preset
 * @property {string} id
 * @property {string} name
 * @property {string} kind
 * @property {string} tag
 * @property {Object<string, number>} params
 * @property {Mod[]} [mods]
 * @property {LfoShape[]} [lfos]
 */

/**
 * @typedef {Object} EffectTypeDef
 * @property {string} name
 * @property {ParamDef[]} params
 * @property {Object<string, ParamDef>} byId
 */

/**
 * @typedef {Object} Limits
 * @property {number} maxTracks
 * @property {number} maxPatterns
 * @property {number} maxNotesPerPattern
 * @property {number} maxEffects
 * @property {number} bpmMin
 * @property {number} bpmMax
 */

/**
 * @typedef {Object} Defs
 * @property {{ params: ParamDef[], byId: Object<string, ParamDef>, sources: IdName[], wavetables: IdName[],
 *              lfoCount: number, macroCount: number, maxMods: number }} synth
 * @property {{ pads: IdName[], params: ParamDef[], byId: Object<string, ParamDef> }} drums
 * @property {{ types: Object<string, EffectTypeDef> }} effects
 * @property {Limits} limits
 * @property {{ synth: Preset[], drums: Preset[] }} presets
 */

/**
 * @typedef {Object} Mod
 * @property {string} id
 * @property {string} source
 * @property {string} target   a synth param id with mod: true
 * @property {number} amount   -1..1
 */

/**
 * @typedef {Object} LfoPoint
 * @property {number} x       0..1
 * @property {number} y       0..1
 * @property {number} curve   -1..1
 */

/**
 * @typedef {Object} LfoShape
 * @property {LfoPoint[]} points   sorted by x, first x = 0, last x = 1
 */

/**
 * @typedef {Object} Effect
 * @property {string} id
 * @property {string} type
 * @property {boolean} on
 * @property {Object<string, number>} params
 * @property {string} link   a track id or '' (only 'pump' uses it: '' = pump with the beat, a track id = duck under that track)
 */

/**
 * @typedef {Object} Note
 * @property {string} id
 * @property {number} start    ticks from the pattern start
 * @property {number} length   ticks, at least 1
 * @property {number} pitch    0..127 (drums: DRUM_BASE_PITCH + pad index)
 * @property {number} vel      0..1
 */

/**
 * @typedef {Object} Pattern
 * @property {string} id
 * @property {string} trackId
 * @property {string} name
 * @property {number} lengthSteps
 * @property {Object<string, Note>} notes
 */

/**
 * @typedef {Object} Placement
 * @property {string} id
 * @property {string} patternId
 * @property {string} trackId
 * @property {number} startStep
 * @property {number} lengthSteps   longer than the pattern = it repeats
 */

/**
 * @typedef {Object} Track
 * @property {string} id
 * @property {string} name
 * @property {'synth'|'drums'} kind
 * @property {number} color    0..11
 * @property {number} volume   0..1.5
 * @property {number} pan      -1..1
 * @property {boolean} mute
 * @property {boolean} solo
 * @property {Object<string, number>} params   every param of its kind, always complete
 * @property {Mod[]} mods                      synth only
 * @property {LfoShape[]} lfos                 synth only, Defs.synth.lfoCount of them
 * @property {Effect[]} effects
 * @property {string[]} slots                  clip grid column: pattern ids, '' is empty. No trailing ''.
 */

/**
 * @typedef {Object} Song
 * @property {number} format
 * @property {string} name
 * @property {number} bpm
 * @property {number} swing
 * @property {string[]} trackOrder
 * @property {Object<string, Track>} tracks
 * @property {Object<string, Pattern>} patterns
 * @property {Object<string, Placement>} placements
 * @property {{ volume: number, effects: Effect[] }} master
 */

/**
 * An edit: { op, ...fields }. See the header of edits.js for every op.
 * @typedef {Object<string, any>} Edit
 */

// ---------------------------------------------------------------------------
// Small pure helpers.

/**
 * Keep a number inside a range.
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * True for a real, finite number (not NaN, not Infinity).
 * @param {any} value
 * @returns {boolean}
 */
export function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Turn a value into the stored number for this param, clamped to its range.
 * 'choice' stores the index of the choice; 'toggle' stores 0 or 1 (true/false are accepted too).
 * @param {ParamDef} def
 * @param {any} value
 * @returns {number|null}  null when the value is not a number at all
 */
export function clampParam(def, value) {
  if (def.kind === 'toggle') {
    if (value === true) return 1;
    if (value === false) return 0;
    if (!isNumber(value)) return null;
    return value >= 0.5 ? 1 : 0;
  }
  if (!isNumber(value)) return null;
  if (def.kind === 'choice') {
    return clamp(Math.round(value), def.min, def.max);
  }
  return clamp(value, def.min, def.max);
}

/**
 * Length of a pattern in ticks.
 * @param {Pattern} pattern
 * @returns {number}
 */
export function patternLengthTicks(pattern) {
  return pattern.lengthSteps * TICKS_PER_STEP;
}

/**
 * Convert steps to ticks.
 * @param {number} steps
 * @returns {number}
 */
export function stepsToTicks(steps) {
  return steps * TICKS_PER_STEP;
}

/**
 * The first step of the bar after (or at) this step. Used to line up clip launches.
 * @param {number} step
 * @returns {number}
 */
export function nextBarStep(step) {
  return Math.ceil(step / STEPS_PER_BAR) * STEPS_PER_BAR;
}

/**
 * The param list a track of this kind uses.
 * @param {Defs} defs
 * @param {'synth'|'drums'} kind
 * @returns {ParamDef[]}
 */
export function paramDefsFor(defs, kind) {
  return kind === 'drums' ? defs.drums.params : defs.synth.params;
}

/**
 * The ParamDef for a param id of a track kind, or null.
 * @param {Defs} defs
 * @param {'synth'|'drums'} kind
 * @param {string} paramId
 * @returns {ParamDef|null}
 */
export function paramDefFor(defs, kind, paramId) {
  const byId = kind === 'drums' ? defs.drums.byId : defs.synth.byId;
  if (typeof paramId !== 'string' || !Object.prototype.hasOwnProperty.call(byId, paramId)) return null;
  return byId[paramId];
}

/**
 * Lowest and highest note pitch allowed on a track of this kind.
 * Drum notes are DRUM_BASE_PITCH + pad index. If there are no pads, max < min.
 * @param {Defs} defs
 * @param {'synth'|'drums'} kind
 * @returns {{ min: number, max: number }}
 */
export function pitchRange(defs, kind) {
  if (kind === 'drums') {
    return { min: DRUM_BASE_PITCH, max: DRUM_BASE_PITCH + defs.drums.pads.length - 1 };
  }
  return { min: RANGES.pitch.min, max: RANGES.pitch.max };
}

/**
 * Pad index of a drum note pitch (may be out of range).
 * @param {number} pitch
 * @returns {number}
 */
export function padIndexOf(pitch) {
  return pitch - DRUM_BASE_PITCH;
}

/**
 * Every param of a kind at its default.
 * @param {ParamDef[]} list
 * @returns {Object<string, number>}
 */
export function defaultParams(list) {
  /** @type {Object<string, number>} */
  const params = {};
  for (const def of list) params[def.id] = def.default;
  return params;
}

/**
 * The default LFO shape: a simple triangle.
 * @returns {LfoShape}
 */
export function defaultLfoShape() {
  return {
    points: [
      { x: 0, y: 0, curve: 0 },
      { x: 0.5, y: 1, curve: 0 },
      { x: 1, y: 0, curve: 0 },
    ],
  };
}

/**
 * Make a deep plain copy of JSON-like data (objects, arrays, strings, numbers, booleans, null).
 * Used so the song and an edit never share an object.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function copyPlain(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    const out = new Array(value.length);
    for (let i = 0; i < value.length; i++) out[i] = copyPlain(value[i]);
    return /** @type {any} */ (out);
  }
  /** @type {Object<string, any>} */
  const out = {};
  for (const key of Object.keys(value)) out[key] = copyPlain(/** @type {any} */ (value)[key]);
  return /** @type {any} */ (out);
}

// ---------------------------------------------------------------------------
// Makers.

/**
 * A new, empty song.
 * @param {Defs} defs
 * @returns {Song}
 */
export function createSong(defs) {
  const limits = defs && defs.limits;
  const bpm = limits ? clamp(DEFAULTS.bpm, limits.bpmMin, limits.bpmMax) : DEFAULTS.bpm;
  return {
    format: FORMAT,
    name: DEFAULTS.songName,
    bpm,
    swing: DEFAULTS.swing,
    trackOrder: [],
    tracks: {},
    patterns: {},
    placements: {},
    master: { volume: DEFAULTS.masterVolume, effects: [] },
  };
}

/**
 * A new track with every param at its default. Not added to any song: send it in a trackAdd edit.
 * @param {Defs} defs
 * @param {'synth'|'drums'} kind
 * @param {string} id
 * @param {string} name
 * @param {number} color  0..11
 * @returns {Track}
 */
export function createTrack(defs, kind, id, name, color) {
  const lfos = [];
  if (kind === 'synth') {
    for (let i = 0; i < defs.synth.lfoCount; i++) lfos.push(defaultLfoShape());
  }
  return {
    id,
    name,
    kind,
    color: clamp(Math.round(isNumber(color) ? color : 0), 0, TRACK_COLORS - 1),
    volume: DEFAULTS.trackVolume,
    pan: 0,
    mute: false,
    solo: false,
    params: defaultParams(paramDefsFor(defs, kind)),
    mods: [],
    lfos,
    effects: [],
    slots: [],
  };
}

/**
 * A new, empty pattern. Not added to any song: send it in a patternAdd edit.
 * @param {string} id
 * @param {string} trackId
 * @param {string} name
 * @param {number} lengthSteps
 * @returns {Pattern}
 */
export function createPattern(id, trackId, name, lengthSteps) {
  const steps = isNumber(lengthSteps) ? lengthSteps : DEFAULTS.patternSteps;
  return {
    id,
    trackId,
    name,
    lengthSteps: clamp(Math.round(steps), 1, MAX_PATTERN_STEPS),
    notes: {},
  };
}

/**
 * A new effect with every param at its default, or null for an unknown type.
 * @param {Defs} defs
 * @param {string} type
 * @param {string} id
 * @returns {Effect|null}
 */
export function createEffect(defs, type, id) {
  const types = defs.effects.types;
  if (!Object.prototype.hasOwnProperty.call(types, type)) return null;
  return { id, type, on: true, params: defaultParams(types[type].params), link: '' };
}
