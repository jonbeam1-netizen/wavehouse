// buildDefs(raw): turns the parsed data files into one Defs object (see ARCHITECTURE.md).
// A pure function: it reads raw and makes fresh objects, it never changes raw.
// It is forgiving: a missing list becomes empty, a missing number gets a sane default, a param
// entry without an id is skipped. That way a half-written data file still loads.

/** @typedef {import('./song.js').ParamDef} ParamDef */
/** @typedef {import('./song.js').Defs} Defs */
/** @typedef {import('./song.js').IdName} IdName */
/** @typedef {import('./song.js').DrumType} DrumType */
/** @typedef {import('./song.js').Preset} Preset */
/** @typedef {import('./song.js').Limits} Limits */

import { clamp, isNumber, copyPlain } from './song.js';

/** Used when the limits file leaves a number out. */
export const DEFAULT_LIMITS = Object.freeze({
  maxTracks: 16,
  maxPatterns: 256,
  maxNotesPerPattern: 1024,
  maxEffects: 8,
  maxLanes: 32,
  mixerTracks: 16,
  mixerSlots: 10,
  bpmMin: 40,
  bpmMax: 240,
  swingMaxSteps: 1 / 3,
  maxSoundSeconds: 10,
  maxSoundBytes: 2000000,
  maxSounds: 32,
  maxSoundsTotalBytes: 32000000,
  maxAutoClips: 256,
  maxAutoPoints: 512,
});

/** The most swingMaxSteps may be: under one step, so a swung note never passes the next step. */
export const SWING_MAX_STEPS_CAP = 0.9;

/**
 * The arpeggiator's settings (item 69) when data/arp.json is not loaded (the song checks build their
 * own small Defs): the same params as the file, without the hints. The real numbers live in the file.
 */
export const DEFAULT_ARP_RAW = Object.freeze({
  times: [{ name: '1/4', steps: 4 }, { name: '1/8', steps: 2 }, { name: '1/16', steps: 1 }, { name: '1/32', steps: 0.5 }],
  params: [
    { id: 'mode', name: 'Direction', kind: 'choice', choices: ['Off', 'Up', 'Down', 'Up-down', 'Up-down+', 'Random'], default: 0 },
    { id: 'time', name: 'Time', kind: 'choice', choices: 'times', default: 2 },
    { id: 'gate', name: 'Gate', kind: 'number', min: 0.05, max: 1, default: 0.5, unit: '%' },
    { id: 'range', name: 'Range', kind: 'number', min: 1, max: 4, default: 1, step: 1 },
    { id: 'repeat', name: 'Repeat', kind: 'number', min: 1, max: 8, default: 1, step: 1, unit: 'x' },
    { id: 'slide', name: 'Slide', kind: 'number', min: 0, max: 1, default: 0, unit: '%' },
    { id: 'chord', name: 'Chord', kind: 'choice', choices: 'chords', default: 0 },
  ],
});

/**
 * The arpeggiator's Defs (item 69): its params (the choices "times" and "chords" filled in from the
 * time list and data/chords.json), the step length of each Time choice, and the semitones of each
 * Chord choice (entry 0, "Auto", is empty: the held notes as they are).
 * @param {any} arpRaw     data/arp.json (left out: DEFAULT_ARP_RAW)
 * @param {any} chordsRaw  data/chords.json (left out: Auto only)
 * @returns {ArpDefs}
 */
export function buildArpDefs(arpRaw, chordsRaw) {
  const a = arpRaw && typeof arpRaw === 'object' && Array.isArray(arpRaw.params) ? arpRaw : DEFAULT_ARP_RAW;
  /** @type {number[]} */
  const times = [];
  /** @type {string[]} */
  const timeNames = [];
  for (const t of listOf(a.times)) {
    if (!t || typeof t !== 'object' || !isNumber(t.steps) || !(t.steps > 0)) continue;
    times.push(t.steps);
    timeNames.push(typeof t.name === 'string' ? t.name : String(t.steps));
  }
  if (times.length === 0) { times.push(1); timeNames.push('1/16'); }
  /** @type {number[][]} */
  const chords = [[]];
  const chordNames = ['Auto'];
  const list = chordsRaw && typeof chordsRaw === 'object' ? listOf(chordsRaw.chords) : [];
  for (const c of list) {
    if (!c || typeof c !== 'object' || !Array.isArray(c.steps)) continue;
    const steps = c.steps.filter((/** @type {any} */ n) => isNumber(n)).map((/** @type {number} */ n) => Math.round(n)).filter((/** @type {number} */ n) => n >= -24 && n <= 36);
    if (steps.length === 0) continue;
    chords.push(steps);
    chordNames.push(typeof c.name === 'string' ? c.name : 'Chord');
  }
  /** @type {ParamDef[]} */
  const params = [];
  /** @type {Object<string, ParamDef>} */
  const byId = {};
  for (const p of listOf(a.params)) {
    if (!p || typeof p !== 'object') continue;
    const choices = p.choices === 'times' ? timeNames : p.choices === 'chords' ? chordNames : p.choices;
    addParam(params, byId, buildParamDef(Object.assign({}, p, { choices }), null, 'arp', false));
  }
  return { params, byId, times, chords };
}

/** Used when the synth file leaves a count out. */
export const DEFAULT_SYNTH_COUNTS = Object.freeze({ lfoCount: 4, macroCount: 8, maxMods: 32 });

const KINDS = ['number', 'choice', 'toggle'];
const CURVES = ['lin', 'exp'];
const UNITS = ['', '%', 'Hz', 'ms', 's', 'dB', 'st', 'ct', 'x'];

/**
 * Safe own-key check (ids like "toString" must not find the prototype).
 * @param {Object} obj
 * @param {string} key
 * @returns {boolean}
 */
function has(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * A list from raw, or an empty list.
 * @param {any} value
 * @returns {any[]}
 */
function listOf(value) {
  return Array.isArray(value) ? value : [];
}

/**
 * A usable id string or null.
 * @param {any} value
 * @returns {string|null}
 */
function idOf(value) {
  if (typeof value !== 'string' || value.length === 0 || value === '__proto__') return null;
  return value;
}

/**
 * A whole number from raw, at least `min`, or the fallback.
 * @param {any} value
 * @param {number} fallback
 * @param {number} min
 * @returns {number}
 */
function countOf(value, fallback, min) {
  if (!isNumber(value)) return fallback;
  return Math.max(min, Math.round(value));
}

/**
 * Clean one param definition. Returns null when it has no usable id.
 * @param {any} raw
 * @param {string|null} idOverride   the full id to use (drum pads), or null to keep raw.id
 * @param {string|null} groupOverride
 * @param {boolean} allowMod          only synth params can be modulation targets
 * @returns {ParamDef|null}
 */
export function buildParamDef(raw, idOverride, groupOverride, allowMod) {
  if (!raw || typeof raw !== 'object') return null;
  const id = idOverride !== null ? idOverride : idOf(raw.id);
  if (id === null) return null;
  const kind = KINDS.includes(raw.kind) ? raw.kind : 'number';
  /** @type {ParamDef} */
  const def = {
    id,
    name: typeof raw.name === 'string' ? raw.name : id,
    group: groupOverride !== null ? groupOverride : (typeof raw.group === 'string' ? raw.group : ''),
    kind,
    min: 0,
    max: 1,
    default: 0,
    curve: CURVES.includes(raw.curve) ? raw.curve : 'lin',
    unit: UNITS.includes(raw.unit) ? raw.unit : '',
    mod: allowMod && raw.mod === true,
  };
  if (kind === 'choice') {
    const choices = listOf(raw.choices).map((c) => String(c));
    if (choices.length === 0) choices.push('-');
    def.choices = choices;
    def.min = 0;
    def.max = choices.length - 1;
    // A default may be given as the index or as the choice's name.
    let d = isNumber(raw.default) ? Math.round(raw.default) : 0;
    if (typeof raw.default === 'string') d = Math.max(0, choices.indexOf(raw.default));
    def.default = clamp(d, def.min, def.max);
    // Captioned groups of the choices for the drop list (the drum types by family): [{name, items}].
    if (Array.isArray(raw.choiceGroups)) def.choiceGroups = copyPlain(raw.choiceGroups);
  } else if (kind === 'toggle') {
    def.min = 0;
    def.max = 1;
    def.default = raw.default === true || (isNumber(raw.default) && raw.default >= 0.5) ? 1 : 0;
  } else {
    let min = isNumber(raw.min) ? raw.min : 0;
    let max = isNumber(raw.max) ? raw.max : 1;
    if (max < min) { const t = min; min = max; max = t; }
    // An 'exp' curve needs a range above zero to make sense for the knob; keep it as given anyway.
    def.min = min;
    def.max = max;
    def.default = clamp(isNumber(raw.default) ? raw.default : min, min, max);
    // An optional step (1 = whole numbers only: unison counts, semitones). The controls honour it.
    if (isNumber(raw.step) && raw.step > 0) def.step = raw.step;
    // Item 118: what a stored effect that never had this param gets (an effect saved before the
    // param existed), when that differs from what a new one gets. Effects' "gen" uses it.
    if (isNumber(raw.missing)) def.missing = clamp(raw.missing, min, max);
  }
  // Item 134: the same for a choice or a switch (a synth saved before the setting existed, such as
  // an LFO's hidden "beatTimes": old sounds keep their Delay and Rise in milliseconds).
  if (kind !== 'number' && isNumber(raw.missing)) def.missing = clamp(Math.round(raw.missing), def.min, def.max);
  // Item 118: a param the controls never show (an effect's sound version, "gen").
  if (raw.hide === true) def.hide = true;
  // An optional plain explanation, shown as the control's tooltip.
  if (typeof raw.hint === 'string' && raw.hint !== '') def.hint = raw.hint;
  return def;
}

/**
 * Add a param to a list and an id map, keeping the first one if an id repeats.
 * @param {ParamDef[]} list
 * @param {Object<string, ParamDef>} byId
 * @param {ParamDef|null} def
 * @returns {void}
 */
function addParam(list, byId, def) {
  if (def === null || has(byId, def.id)) return;
  list.push(def);
  byId[def.id] = def;
}

/**
 * Clean an {id, name} list, skipping entries without an id and repeated ids.
 * @param {any} value
 * @returns {IdName[]}
 */
function idNameList(value) {
  /** @type {IdName[]} */
  const out = [];
  /** @type {Object<string, boolean>} */
  const seen = {};
  for (const item of listOf(value)) {
    if (!item || typeof item !== 'object') continue;
    const id = idOf(item.id);
    if (id === null || has(seen, id)) continue;
    seen[id] = true;
    out.push({ id, name: typeof item.name === 'string' ? item.name : id });
  }
  return out;
}

/**
 * Clean a preset list. Presets are plain data; they are copied, not checked deeply here
 * (a patchLoad edit checks and clamps them when one is loaded).
 * @param {any} value
 * @param {string} kind
 * @param {string} [genre]   the style of a preset pack (item 81): every preset of the list gets it
 * @param {string} [genreName]   that style's name as shown ("Lo-fi"), so a search finds it
 * @returns {Preset[]}
 */
function presetList(value, kind, genre, genreName) {
  /** @type {Preset[]} */
  const out = [];
  for (const item of listOf(value)) {
    if (!item || typeof item !== 'object') continue;
    const id = idOf(item.id);
    if (id === null) continue;
    /** @type {Preset} */
    const preset = {
      id,
      name: typeof item.name === 'string' ? item.name : id,
      kind: typeof item.kind === 'string' ? item.kind : kind,
      tag: typeof item.tag === 'string' ? item.tag : '',
      params: item.params && typeof item.params === 'object' ? copyPlain(item.params) : {},
    };
    if (Array.isArray(item.mods)) preset.mods = copyPlain(item.mods);
    if (Array.isArray(item.lfos)) preset.lfos = copyPlain(item.lfos);
    if (Array.isArray(item.curves)) preset.curves = copyPlain(item.curves);
    if (item.padNames && typeof item.padNames === 'object') preset.padNames = copyPlain(item.padNames);
    // Item 134: a synth preset's own macro names ({macroId: name}).
    if (item.macroNames && typeof item.macroNames === 'object') preset.macroNames = copyPlain(item.macroNames);
    if (item.padSounds && typeof item.padSounds === 'object') preset.padSounds = copyPlain(item.padSounds);
    if (item.sound && typeof item.sound === 'object') preset.sound = copyPlain(item.sound);
    if (genre) { preset.genre = genre; preset.genreName = genreName || genre; }
    // Item 149 stage 3 (drum kits): shelf 'old' = listed under "Older kits"; style = the kit's
    // style ("Trap"); was = kit ids that were taken out of the list and now mean this kit.
    if (item.shelf === 'old') preset.shelf = 'old';
    if (typeof item.style === 'string' && item.style) preset.style = item.style;
    if (Array.isArray(item.was)) preset.was = item.was.filter((/** @type {any} */ x) => typeof x === 'string' && x !== '');
    out.push(preset);
  }
  return out;
}

/**
 * The preset packs by style (item 81, data/presetPacks/): each pack is one style ("genre") with
 * its own synth sounds. A pack without a usable id, or with an id already taken, is left out.
 * @param {any} value   the parsed pack files, in the order of data/presetPacks/index.json
 * Item 143: a pack's "short" is its name on the Browser's small filter chip (the name when left out).
 * @returns {{genres: {id: string, name: string, short: string}[], synth: Preset[]}}
 */
function presetPacks(value) {
  /** @type {{id: string, name: string, short: string}[]} */
  const genres = [];
  /** @type {Preset[]} */
  const synth = [];
  for (const pack of listOf(value)) {
    if (!pack || typeof pack !== 'object') continue;
    const id = idOf(pack.id);
    if (id === null || genres.some((g) => g.id === id)) continue;
    const name = typeof pack.name === 'string' && pack.name !== '' ? pack.name : id;
    genres.push({ id, name, short: typeof pack.short === 'string' && pack.short !== '' ? pack.short : name });
    for (const p of presetList(pack.synth, 'synth', id, name)) synth.push(p);
  }
  return { genres, synth };
}

/**
 * A pad param as one pad has it. Most are the same for every pad; a few differ per pad:
 *   "choices": "drums"        the choices are the drum types' names (the drum type of a pad: the
 *                             pads' own drums, then the extra types), listed by family;
 *                             "pads" (the old word) means the same,
 *   "padDefault": "index"     the default is the drum type the pad plays (its "plays", else the
 *                             type with the pad's own id), as a place in the drum type list,
 *   "padDefaults": {padId: n} the default of the pads named, the plain default for the others.
 * @param {any} p       the raw pad param
 * @param {string} padId
 * @param {string} plays     the id of the drum type the pad starts on
 * @param {IdName[]} types    every drum type (the 12 own types first)
 * @param {{name: string, items: number[]}[]} families   the drum types by family, as indexes
 * @returns {any} raw, or a changed copy of it
 */
function padParamFor(p, padId, plays, types, families) {
  const byPad = p.padDefaults && typeof p.padDefaults === 'object' && has(p.padDefaults, padId);
  const drums = p.choices === 'drums' || p.choices === 'pads';
  if (!drums && p.padDefault !== 'index' && !byPad) return p;
  const copy = Object.assign({}, p);
  if (drums) {
    copy.choices = types.map((x) => x.name);
    if (families.length) copy.choiceGroups = families;
  }
  if (p.padDefault === 'index') copy.default = Math.max(0, types.findIndex((x) => x.id === plays));
  else if (byPad) copy.default = p.padDefaults[padId];
  return copy;
}

/**
 * The id of the drum type a pad starts on: its "plays" in the raw pad list, else the pad's own id.
 * @param {any} rawPads   data/drumParams.json "pads"
 * @param {string} padId
 * @returns {string}
 */
function padPlays(rawPads, padId) {
  for (const item of listOf(rawPads)) {
    if (item && typeof item === 'object' && item.id === padId) return typeof item.plays === 'string' && item.plays ? item.plays : padId;
  }
  return padId;
}

/**
 * A list of LFO shapes from a data file: [{ id, name, points }].
 * @param {any} value
 * @returns {{id: string, name: string, points: any[]}[]}
 */
function shapeList(value) {
  const out = [];
  for (const item of listOf(value)) {
    if (!item || typeof item !== 'object' || !Array.isArray(item.points)) continue;
    const id = idOf(item.id);
    if (id === null) continue;
    out.push({ id, name: typeof item.name === 'string' ? item.name : id, points: copyPlain(item.points) });
  }
  return out;
}

/**
 * The synth's drawn curves (data/synthParams.json "curves"): { id, name, source, input, points }.
 * An entry without an id, a source or at least two points is skipped.
 * @param {any} value
 * @returns {import('./song.js').CurveDef[]}
 */
function curveList(value) {
  const out = [];
  for (const item of listOf(value)) {
    if (!item || typeof item !== 'object' || !Array.isArray(item.points) || item.points.length < 2) continue;
    const id = idOf(item.id);
    const source = idOf(item.source);
    if (id === null || source === null) continue;
    out.push({
      id, name: typeof item.name === 'string' ? item.name : id, source,
      input: item.input === 'note' ? 'note' : 'vel',
      short: typeof item.short === 'string' ? item.short : '',
      low: typeof item.low === 'string' ? item.low : '', across: typeof item.across === 'string' ? item.across : '',
      high: typeof item.high === 'string' ? item.high : '', reset: typeof item.reset === 'string' ? item.reset : '',
      points: item.points.map((/** @type {any} */ p) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0, curve: Number(p.curve) || 0 })),
    });
  }
  return out;
}

/**
 * The built-in sounds of data/sounds.json: { id, name, group, kind, style, browserOnly, root, make }
 * (item 144: style and browserOnly come with the drum hits of the new kits, dataLoader.js), skipping entries
 * without an id and repeated ids. `make` is copied as it is (the engine reads it). `kinds`: the
 * headings of the Browser's Drum hits list in their order (item 150), repeats and entries without
 * an id or name skipped.
 * @param {any} value
 * @param {any} [kindsValue]
 * @returns {{list: import('./song.js').SoundDef[], byId: Object<string, import('./song.js').SoundDef>, kinds: {id: string, name: string}[]}}
 */
function soundList(value, kindsValue) {
  /** @type {import('./song.js').SoundDef[]} */
  const list = [];
  /** @type {Object<string, import('./song.js').SoundDef>} */
  const byId = {};
  for (const item of listOf(value)) {
    if (!item || typeof item !== 'object') continue;
    const id = idOf(item.id);
    if (id === null || has(byId, id)) continue;
    const root = isNumber(item.root) ? clamp(Math.round(item.root), 0, 127) : 60;
    const def = {
      id,
      name: typeof item.name === 'string' ? item.name : id,
      group: typeof item.group === 'string' ? item.group : '',
      kind: typeof item.kind === 'string' ? item.kind : '',
      style: typeof item.style === 'string' ? item.style : '',
      browserOnly: item.browserOnly === true,
      root,
      make: item.make && typeof item.make === 'object' ? copyPlain(item.make) : {},
    };
    list.push(def);
    byId[id] = def;
  }
  /** @type {{id: string, name: string}[]} */
  const kinds = [];
  for (const k of listOf(kindsValue)) {
    const kid = k && typeof k === 'object' ? idOf(k.id) : null;
    if (kid === null || typeof k.name !== 'string' || kinds.some((x) => x.id === kid)) continue;
    kinds.push({ id: kid, name: k.name });
  }
  return { list, byId, kinds };
}

/**
 * The shape editor's grid sizes and the size each page starts with (data/lfoShapes.json "draw").
 * Anything missing or broken falls back to the sizes the editor drew before batch 5a.
 * @param {any} v
 * @returns {{grids: number[], lfoGrid: number, curveGrid: Object<string, number>}}
 */
function drawGrid(v) {
  const d = v && typeof v === 'object' ? v : {};
  const whole = (/** @type {any} */ n) => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 32;
  const grids = Array.isArray(d.grids) ? d.grids.filter(whole) : [];
  const list = grids.length ? grids : [2, 3, 4, 6, 8, 12, 16, 24, 32];
  const pick = (/** @type {any} */ n, /** @type {number} */ dflt) => (list.includes(n) ? n : (list.includes(dflt) ? dflt : list[0]));
  /** @type {Object<string, number>} */
  const curveGrid = {};
  if (d.curveGrid && typeof d.curveGrid === 'object') for (const k of Object.keys(d.curveGrid)) curveGrid[k] = pick(d.curveGrid[k], 8);
  return { grids: list, lfoGrid: pick(d.lfoGrid, 8), curveGrid };
}

/**
 * Build the Defs object from the parsed data files.
 * @param {any} raw  { synthParams, drumParams, samplerParams, sounds, effectParams, limits, wavetables, presets, lfoShapes, randomize,
 *                   presetPacks (item 81: the parsed files of data/presetPacks/, a list) }
 * @returns {Defs}
 */
export function buildDefs(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const sp = r.synthParams && typeof r.synthParams === 'object' ? r.synthParams : {};
  const dp = r.drumParams && typeof r.drumParams === 'object' ? r.drumParams : {};
  const ep = r.effectParams && typeof r.effectParams === 'object' ? r.effectParams : {};
  const lim = r.limits && typeof r.limits === 'object' ? r.limits : {};
  const wt = r.wavetables && typeof r.wavetables === 'object' ? r.wavetables : {};
  const pr = r.presets && typeof r.presets === 'object' ? r.presets : {};
  const ls = r.lfoShapes && typeof r.lfoShapes === 'object' ? r.lfoShapes : {};
  const rz = r.randomize && typeof r.randomize === 'object' ? r.randomize : {};
  const smp = r.samplerParams && typeof r.samplerParams === 'object' ? r.samplerParams : {};
  const snd = r.sounds && typeof r.sounds === 'object' ? r.sounds : {};
  const lfoShapes = shapeList(ls.shapes);
  const ownSynth = presetList(pr.synth, 'synth');
  const packs = presetPacks(r.presetPacks);

  // Sampler. A choice param with "choices": "lfoShapes" offers the built-in LFO shapes by name.
  /** @type {ParamDef[]} */
  const samplerParams = [];
  /** @type {Object<string, ParamDef>} */
  const samplerById = {};
  for (const p of listOf(smp.params)) {
    const raw1 = p && p.choices === 'lfoShapes' ? Object.assign({}, p, { choices: lfoShapes.map((s) => s.name) }) : p;
    addParam(samplerParams, samplerById, buildParamDef(raw1, null, null, false));
  }
  const sounds = soundList(snd.sounds, snd.kinds);

  // Synth.
  /** @type {ParamDef[]} */
  const synthParams = [];
  /** @type {Object<string, ParamDef>} */
  const synthById = {};
  for (const p of listOf(sp.params)) addParam(synthParams, synthById, buildParamDef(p, null, null, true));

  // Drums: every pad gets its own copy of each pad param, "<padId>.<paramId>", grouped by pad.
  const pads = idNameList(dp.pads);
  // Every drum type a pad can play: the 12 drums the first pads were named after first ("padTypes";
  // a pad's Drum value is an index into this list), then the extra types of data/drumParams.json
  // "types" (item 61), each with its symbol. Item 149: the pads were regrouped and grew to 16, but
  // this list is still built from those 12 in their old order, so no drum type number moved. Data
  // without "padTypes" (the song check's own Defs) uses its pads, as before.
  const ownTypes = Array.isArray(dp.padTypes) ? idNameList(dp.padTypes) : pads;
  // Item 146: each type's kind of sound ("kind", the Drum picker's headings) and its style ("style";
  // the types of drumParams.json itself are 'old', the layered ones carry their kit's style).
  const word = (/** @type {any} */ v, /** @type {string} */ dflt) => (typeof v === 'string' && v ? v : dflt);
  const rawOwn = Array.isArray(dp.padTypes) ? dp.padTypes : listOf(dp.pads);
  /** @type {DrumType[]} */
  const drumTypes = ownTypes.map((x) => {
    const raw = rawOwn.find((/** @type {any} */ r) => r && r.id === x.id) || {};
    return { id: x.id, name: x.name, icon: x.id, kind: word(raw.kind, ''), style: word(raw.style, 'old') };
  });
  for (const t of listOf(dp.types)) {
    const id = t && typeof t === 'object' ? idOf(t.id) : null;
    if (id === null || drumTypes.some((x) => x.id === id)) continue;
    drumTypes.push({ id, name: typeof t.name === 'string' ? t.name : id, icon: typeof t.icon === 'string' && t.icon ? t.icon : id, kind: word(t.kind, ''), style: word(t.style, 'old') });
  }
  // Item 146: the styles the Drum picker groups the types by, in its order.
  const drumStyles = idNameList(dp.styles);
  // The families of drum types, for the Drum choice's list (indexes into drumTypes).
  /** @type {{name: string, items: number[]}[]} */
  const families = [];
  for (const f of listOf(dp.families)) {
    if (!f || typeof f !== 'object') continue;
    const items = listOf(f.types).map((id) => drumTypes.findIndex((x) => x.id === id)).filter((i) => i >= 0);
    if (items.length) families.push({ name: typeof f.name === 'string' ? f.name : '', items });
  }
  /** @type {ParamDef[]} */
  const drumParams = [];
  /** @type {Object<string, ParamDef>} */
  const drumById = {};
  for (const pad of pads) {
    for (const p of listOf(dp.padParams)) {
      const rel = p && typeof p === 'object' ? idOf(p.id) : null;
      if (rel === null) continue;
      addParam(drumParams, drumById, buildParamDef(padParamFor(p, pad.id, padPlays(dp.pads, pad.id), drumTypes, families), pad.id + '.' + rel, pad.id, false));
    }
  }
  for (const p of listOf(dp.kitParams)) addParam(drumParams, drumById, buildParamDef(p, null, null, false));

  // Effects.
  /** @type {Object<string, import('./song.js').EffectTypeDef>} */
  const types = {};
  for (const t of listOf(ep.types)) {
    if (!t || typeof t !== 'object') continue;
    const id = idOf(t.id);
    if (id === null || has(types, id)) continue;
    /** @type {ParamDef[]} */
    const params = [];
    /** @type {Object<string, ParamDef>} */
    const byId = {};
    // 'on' is the effect's own switch, so a param may not use that id.
    for (const p of listOf(t.params)) {
      const def = buildParamDef(p, null, null, false);
      if (def !== null && def.id !== 'on') addParam(params, byId, def);
    }
    const name = typeof t.name === 'string' ? t.name : id;
    types[id] = { name, short: typeof t.short === 'string' && t.short ? t.short : name, params, byId };
  }
  // The master's safety limiter (item 62): its switch and its ceiling knob. Without the data: on,
  // and the ceiling of tuning.json engine.limiter (0.98 = -0.1755 dB).
  const ml = ep.masterLimiter && typeof ep.masterLimiter === 'object' ? ep.masterLimiter : {};
  const masterLimiter = {
    on: buildParamDef(ml.on, null, null, false) || /** @type {ParamDef} */ ({ id: 'limiter', name: 'Safety limiter', kind: 'toggle', min: 0, max: 1, default: 1 }),
    ceiling: buildParamDef(ml.ceiling, null, null, false) || /** @type {ParamDef} */ ({ id: 'ceiling', name: 'Ceiling', kind: 'number', min: -12, max: 0, default: -0.1755, curve: 'lin', unit: 'dB' }),
  };

  // Limits.
  let bpmMin = isNumber(lim.bpmMin) && lim.bpmMin > 0 ? lim.bpmMin : DEFAULT_LIMITS.bpmMin;
  let bpmMax = isNumber(lim.bpmMax) && lim.bpmMax > 0 ? lim.bpmMax : DEFAULT_LIMITS.bpmMax;
  if (bpmMax < bpmMin) { const t = bpmMin; bpmMin = bpmMax; bpmMax = t; }
  /** @type {Limits} */
  const limits = {
    maxTracks: countOf(lim.maxTracks, DEFAULT_LIMITS.maxTracks, 1),
    maxPatterns: countOf(lim.maxPatterns, DEFAULT_LIMITS.maxPatterns, 1),
    maxNotesPerPattern: countOf(lim.maxNotesPerPattern, DEFAULT_LIMITS.maxNotesPerPattern, 1),
    maxEffects: countOf(lim.maxEffects, DEFAULT_LIMITS.maxEffects, 0),
    maxLanes: countOf(lim.maxLanes, DEFAULT_LIMITS.maxLanes, 1),
    // The numbered mixer tracks (the master is one more, number 0) and the effect slots each has.
    mixerTracks: countOf(lim.mixerTracks, DEFAULT_LIMITS.mixerTracks, 0),
    mixerSlots: countOf(lim.mixerSlots, DEFAULT_LIMITS.mixerSlots, 0),
    bpmMin,
    bpmMax,
    swingMaxSteps: isNumber(lim.swingMaxSteps)
      ? clamp(lim.swingMaxSteps, 0, SWING_MAX_STEPS_CAP) : DEFAULT_LIMITS.swingMaxSteps,
    // Players' own sound files (song format 7): one sound, and all of a song's sounds together.
    maxSoundSeconds: isNumber(lim.maxSoundSeconds) && lim.maxSoundSeconds > 0 ? lim.maxSoundSeconds : DEFAULT_LIMITS.maxSoundSeconds,
    maxSoundBytes: countOf(lim.maxSoundBytes, DEFAULT_LIMITS.maxSoundBytes, 2),
    maxSounds: countOf(lim.maxSounds, DEFAULT_LIMITS.maxSounds, 0),
    maxSoundsTotalBytes: countOf(lim.maxSoundsTotalBytes, DEFAULT_LIMITS.maxSoundsTotalBytes, 0),
    // Automation (song format 10): clips in one song, points in one clip.
    maxAutoClips: countOf(lim.maxAutoClips, DEFAULT_LIMITS.maxAutoClips, 0),
    maxAutoPoints: countOf(lim.maxAutoPoints, DEFAULT_LIMITS.maxAutoPoints, 2),
  };

  return {
    synth: {
      params: synthParams,
      byId: synthById,
      sources: idNameList(sp.sources),
      wavetables: idNameList(wt.tables),
      lfoCount: countOf(sp.lfoCount, DEFAULT_SYNTH_COUNTS.lfoCount, 0),
      macroCount: countOf(sp.macroCount, DEFAULT_SYNTH_COUNTS.macroCount, 0),
      maxMods: countOf(sp.maxMods, DEFAULT_SYNTH_COUNTS.maxMods, 0),
      // Captions of the filter's extra knob, by filter type index (types not in it ignore the knob).
      filterExtraNames: sp.filterExtraNames && typeof sp.filterExtraNames === 'object' ? copyPlain(sp.filterExtraNames) : {},
      // The built-in LFO shapes (data/lfoShapes.json) and the randomize ranges (data/randomize.json).
      lfoShapes,
      // The shape editor's drawing grid (data/lfoShapes.json "draw", batch 5a): only how a player draws.
      shapeDraw: drawGrid(ls.draw),
      randomize: copyPlain(rz),
      // The drawn curves (song format 13, batch 5b): velocity and note, each feeding its mod source.
      curves: curveList(sp.curves),
    },
    // The sampler's params (data/samplerParams.json), the synth filter type each of its filter
    // choices plays, and the built-in sound a new sampler starts with.
    sampler: {
      params: samplerParams,
      byId: samplerById,
      filterTypes: listOf(smp.filterTypes).filter((n) => isNumber(n)).map((n) => Math.round(n)),
      defaultSound: typeof smp.defaultSound === 'string' ? smp.defaultSound : '',
    },
    sounds,
    // labels: what tone, snap, color and sweep do on each drum type, by pad id (data/drumParams.json).
    // types: every drum type a pad can play (the pads' own first); families: them by family.
    drums: { pads, ownTypes: ownTypes.length, types: drumTypes, families, styles: drumStyles, params: drumParams, byId: drumById, labels: dp.padLabels && typeof dp.padLabels === 'object' ? copyPlain(dp.padLabels) : {} },
    effects: { types, masterLimiter },
    limits,
    // synth: the sounds of data/presets.json, then the preset packs by style (item 81,
    // data/presetPacks/; a pack sound whose id is already taken is left out). genres: the styles.
    presets: { synth: ownSynth.concat(packs.synth.filter((p) => !ownSynth.some((q) => q.id === p.id))), drums: presetList(pr.drums, 'drums'), sampler: presetList(pr.sampler, 'sampler'), genres: packs.genres },
    // The arpeggiator of synths and samplers (item 69, data/arp.json; its Chord choices from data/chords.json).
    arp: buildArpDefs(r.arp, r.chords),
  };
}
