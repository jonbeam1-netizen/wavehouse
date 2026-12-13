// The voice count test page: how many notes of a synth of this size can one PC play at once?
// Two ways of measuring, both with the stand-in voice in processor.js:
//   measure: makes sound into memory as fast as the PC can, never to the speakers (always silent).
//   live check: plays through the speakers the way the game will, adding voices until it gets tight.
import { PLAYTEST } from '../../version.js';
import { loadSettings } from '../../save.js';
import { startInput } from '../../input/input.js';
import { makeTestTables } from './tables.js';
import { PROCESSOR_NAME, MSG_SET, MSG_METER } from './messages.js';
import { loadData } from '../../dataLoader.js';
import { createSong, createTrack, createEffect } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { Engine } from '../../engine/engine.js';

/**
 * @typedef {Object} RealResult
 * @property {number} unison
 * @property {number} voices
 * @property {number} costEach   share of the sound thread one real voice needs
 * @property {number} limit
 * @property {number} safe
 * @property {number} peak
 * @property {number} ratio      real voice cost / stand-in voice cost (0 when the stand-in is not measured)
 * @property {number} wallLoad   the same, timed from the page around the whole render (a cross-check)
 */

/** @typedef {import('./messages.js').Meter} Meter */
/** @typedef {import('./messages.js').TestTable} TestTable */

/**
 * @typedef {Object} QuickResult
 * @property {number} unison
 * @property {number} voices     how many voices were measured
 * @property {number} costEach   share of the sound thread one voice needs (0.01 = 1 percent)
 * @property {number} limit      voices at 100 percent
 * @property {number} safe       voices at the safe load
 * @property {number} peak       loudest sample made (proves it made sound)
 */

/**
 * @typedef {Object} LiveResult
 * @property {number} unison
 * @property {number} cleanVoices   the most voices that ran clean
 * @property {number} cleanLoad     the load at that count
 * @property {string} ended         why the check ended, in plain words
 * @property {{voices: number, load: number, lost: number, worstMs: number}[]} rows
 */

const ACTION_MEASURE = 'measure';
const ACTION_LIVE = 'live:';
const ACTION_STOP = 'stop';
const ACTION_REAL = 'real';
const ACTION_EXTRAS = 'extras';
const ACTION_SAMPLER = 'sampler';
const ACTION_LAYERED = 'layered';

/** @type {Map<number, RealResult>} */
const real = new Map();
/** @type {any} the game's data (loaded the first time the real synth is measured) */
let gameData = null;

/**
 * Item 149: a drum pad's place by its id (the pads were regrouped into 16; the beats name the pads
 * they always played, so a beat costs what it did).
 * @param {string} id
 * @returns {number}
 */
function padAt(id) {
  return Math.max(0, /** @type {any} */ (gameData).defs.drums.pads.findIndex((/** @type {any} */ p) => p.id === id));
}

/** @type {any} filled from data/voiceTest.json */
let cfg = null;
/** @type {TestTable[]|null} */
let tables = null;
/** @type {Map<number, QuickResult>} */
const quick = new Map();
/** @type {Map<number, LiveResult>} */
const live = new Map();
let busy = false;
let stopAsked = false;
let status = 'Press Measure. It is silent and takes about 10 seconds.';
let clockName = '';
/** @type {AudioContext|null} */
let liveContext = null;

const mutedByAddress = new URLSearchParams(location.search).get('mute') === '1';
const muted = mutedByAddress || loadSettings().muted;

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * @param {number} share  0.01 = 1 percent
 * @returns {string}
 */
function percent(share) {
  const p = share * 100;
  return (p < 10 ? p.toFixed(2) : p.toFixed(0)) + '%';
}

/** @returns {TestTable[]} */
function getTables() {
  if (!tables) tables = makeTestTables(cfg.tables.count, cfg.tables.frames, cfg.tables.size);
  return tables;
}

/**
 * @param {BaseAudioContext} context
 * @param {number} voices
 * @param {number} unison
 * @returns {Promise<AudioWorkletNode>}
 */
async function makeNode(context, voices, unison) {
  await context.audioWorklet.addModule(new URL('./processor.js', import.meta.url));
  return new AudioWorkletNode(context, PROCESSOR_NAME, {
    numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
    processorOptions: { tables: getTables(), voice: cfg.voice, voices, unison, meterSeconds: 1 },
  });
}

/**
 * Measures one unison setting without the speakers: makes a few seconds of sound into memory and
 * times it. The first second is left out (the browser is still warming the code up).
 * @param {number} unison
 * @returns {Promise<QuickResult>}
 */
async function measureQuick(unison) {
  const rate = cfg.sampleRate;
  const seconds = cfg.quick.seconds;
  const voices = Math.max(1, Math.round(cfg.quick.oscillatorCopies / (cfg.tables.count * unison)));
  const context = new OfflineAudioContext(2, rate * seconds, rate);
  const node = await makeNode(context, voices, unison);
  /** @type {Meter[]} */
  const meters = [];
  node.port.onmessage = (event) => { if (event.data.type === MSG_METER) meters.push(event.data); };
  node.connect(context.destination);
  const buffer = await context.startRendering();
  for (let i = 0; i < 20 && meters.length < seconds; i++) await wait(50);

  const used = meters.slice(1);
  let wallMs = 0;
  let audioMs = 0;
  for (const m of used) { wallMs += m.wallMs; audioMs += m.audioMs; }
  if (meters.length > 0) clockName = meters[0].clock;
  const load = audioMs > 0 ? wallMs / audioMs : 0;
  const costEach = load / voices;
  const samples = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < samples.length; i++) { const a = Math.abs(samples[i]); if (a > peak) peak = a; }
  const limit = costEach > 0 ? Math.floor(1 / costEach) : 0;
  return { unison, voices, costEach, limit, safe: Math.floor(limit * cfg.safeLoad), peak };
}

/**
 * Measures the real synth (engine/worklet/processor.js) the same way: a heavy patch, as many voices
 * as the stand-in measure uses oscillator copies, rendered into memory (silent). The sound thread
 * times its own work; the first second is left out (warming up).
 * @param {number} unison
 * @param {Object<string, number>} [extra]  params set on top of the heavy patch (batch 5b: Pos spread)
 * @returns {Promise<RealResult>}
 */
async function measureReal(unison, extra) {
  if (!gameData) gameData = await loadData();
  const defs = gameData.defs;
  const rc = cfg.real;
  const voices = Math.max(1, Math.round(cfg.quick.oscillatorCopies / (3 * unison)));
  const perTrack = rc.voicesPerTrack;
  const song = createSong(defs);
  /** @type {import('../../engine/messages.js').TimedEvent[]} */
  const events = [];
  const params = { ...rc.params, 'osc1.unison': unison, 'osc2.unison': unison, 'osc3.unison': unison, ...(extra || {}) };
  for (let t = 0; t * perTrack < voices; t++) {
    const id = 'real' + t;
    applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'synth', id, id, t % 12), index: t }, defs);
    applyEdit(song, { op: 'patchLoad', trackId: id, params, mods: rc.mods }, defs);
    for (let v = 0; v < perTrack && t * perTrack + v < voices; v++) {
      events.push({ time: 0, type: 'noteOn', trackId: id, pitch: 33 + v * 3, vel: 0.8 });
    }
  }
  const engine = new Engine({ muted: true, volume: 0, data: gameData.engine });
  const seconds = cfg.quick.seconds;
  const t0 = performance.now();
  const r = await engine.renderOfflineDetailed(defs, song, events, seconds, cfg.sampleRate);
  const wallMs = performance.now() - t0;
  const meters = r.meters;
  const startAt = meters.findIndex((m) => m.frames >= cfg.sampleRate);
  const first = meters[Math.max(0, startAt)];
  const last = meters[meters.length - 1];
  const audioMs = ((last.frames - first.frames) / cfg.sampleRate) * 1000;
  const load = audioMs > 0 ? (last.busyMs - first.busyMs) / audioMs : 0;
  const costEach = load / voices;
  const samples = r.buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < samples.length; i++) { const a = Math.abs(samples[i]); if (a > peak) peak = a; }
  const limit = costEach > 0 ? Math.floor(1 / costEach) : 0;
  const stand = quick.get(unison);
  return {
    unison, voices, costEach, limit, safe: Math.floor(limit * cfg.safeLoad), peak,
    ratio: stand && stand.costEach > 0 ? costEach / stand.costEach : 0,
    wallLoad: wallMs / (seconds * 1000),
  };
}

/**
 * The share of the sound thread one offline render took, timed by the sound thread itself, the
 * first second left out.
 * @param {any} song
 * @param {any[]} events
 * @param {any} [data]   loadData() result to play with (left out: the game's own)
 * @returns {Promise<number>}
 */
async function loadOf(song, events, data) {
  const engine = new Engine({ muted: true, volume: 0, data: (data || gameData).engine });
  const r = await engine.renderOfflineDetailed((data || gameData).defs, song, events, cfg.quick.seconds, cfg.sampleRate);
  const meters = r.meters;
  const first = meters[Math.max(0, meters.findIndex((m) => m.frames >= cfg.sampleRate))];
  const last = meters[meters.length - 1];
  const audioMs = ((last.frames - first.frames) / cfg.sampleRate) * 1000;
  return audioMs > 0 ? (last.busyMs - first.busyMs) / audioMs : 0;
}

/**
 * What a sampler voice costs (song format 6): a looped built-in sound held on many keys at once,
 * once plain and once with everything a voice can do switched on (the filter, the mod envelope and
 * the LFO to pitch, cutoff and pan). Silent.
 * @returns {Promise<{plain: {voices: number, costEach: number, limit: number, safe: number}, full: {voices: number, costEach: number, limit: number, safe: number}}>}
 */
async function measureSampler() {
  if (!gameData) gameData = await loadData();
  const defs = gameData.defs;
  const tracks = 2;
  const perTrack = 24;
  /** @param {Object<string, number>} params @returns {Promise<{voices: number, costEach: number, limit: number, safe: number}>} */
  const one = async (params) => {
    const song = createSong(defs);
    /** @type {any[]} */
    const events = [];
    for (let t = 0; t < tracks; t++) {
      const id = 'smp' + t;
      applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'sampler', id, id, t) }, defs);
      applyEdit(song, { op: 'patchLoad', trackId: id, params: Object.assign({ 'loop.mode': 1, 'loop.start': 0.3, 'loop.end': 0.6, 'loop.xfade': 0.3, 'voice.voices': 32 }, params), sound: { kind: 'builtin', id: 'pad-swell' } }, defs);
      // Keys from two octaves down to two octaves up, so every level of the sound is read.
      for (let v = 0; v < perTrack; v++) events.push({ time: 0, type: 'noteOn', trackId: id, pitch: 36 + v * 2, vel: 0.8 });
    }
    const load = await loadOf(song, events);
    const voices = tracks * perTrack;
    const costEach = load / voices;
    const limit = costEach > 0 ? Math.floor(1 / costEach) : 0;
    return { voices, costEach, limit, safe: Math.floor(limit * cfg.safeLoad) };
  };
  const plain = await one({});
  const full = await one({ 'filter.on': 1, 'filter.type': 1, 'filter.cutoff': 1500, 'filter.res': 0.4, 'menv.toCutoff': 24, 'lfo.toPitch': 0.3, 'lfo.toCutoff': 12, 'lfo.toPan': 0.5 });
  return { plain, full };
}

/** @type {{plain: any, full: any}|null} the sampler's cost, once measured */
let samplerCost = null;

/** @returns {Promise<void>} */
async function runSampler() {
  if (busy) return;
  busy = true;
  status = 'Measuring the sampler (silent)…';
  draw();
  try {
    samplerCost = await measureSampler();
    status = 'Sampler measured.';
  } catch (err) {
    status = 'The sampler could not be measured: ' + String(err);
  }
  busy = false;
  draw();
}

/**
 * What effects and drums cost: one reverb, one delay, a drum hit, a busy drum pattern.
 * @returns {Promise<Object<string, number>>}
 */
async function measureExtras() {
  if (!gameData) gameData = await loadData();
  const defs = gameData.defs;
  const ex = cfg.extras;
  /** @param {any[]} effects @returns {any} */
  const synthSong = (effects) => {
    const song = createSong(defs);
    const track = createTrack(defs, 'synth', 's', 's', 0);
    Object.assign(track.params, ex.synthParams);
    track.effects = effects;
    applyEdit(song, { op: 'trackAdd', track }, defs);
    return song;
  };
  const notes = [];
  for (let v = 0; v < ex.synthVoices; v++) notes.push({ time: 0, type: 'noteOn', trackId: 's', pitch: 48 + v * 2, vel: 0.7 });
  /** @param {string} type @param {Object<string, number>} params @returns {any} */
  const fx = (type, params) => { const f = createEffect(defs, type, 'fx-' + type); Object.assign(f.params, params); return f; };
  const base = await loadOf(synthSong([]), notes);
  const withReverb = await loadOf(synthSong([fx('reverb', { mix: 0.3 })]), notes);
  const withDelay = await loadOf(synthSong([fx('delay', { feedback: 0.5 })]), notes);
  const withDist = await loadOf(synthSong([fx('distortion', { drive: 0.6 })]), notes);
  const withComp = await loadOf(synthSong([fx('compressor', {})]), notes);

  // Drums: every voice of a drum track ringing at once. Cymbals: the dearest kind of hit
  // (six square waves, noise and a filter), made to ring for the whole measurement.
  const drumSong = () => {
    const song = createSong(defs);
    const track = createTrack(defs, 'drums', 'd', 'd', 1);
    track.params['kit.decay'] = 4;
    applyEdit(song, { op: 'trackAdd', track }, defs);
    return song;
  };
  const hits = [];
  const pool = gameData.engine.tuning.engine.drums.voicesPerTrack;
  for (let i = 0; i < pool; i++) hits.push({ time: 0.9, type: 'noteOn', trackId: 'd', pitch: 36 + 9, vel: 0.8 });
  const ringing = await loadOf(drumSong(), hits);
  const empty = await loadOf(drumSong(), []);

  // A busy pattern: 16th hats, kicks on the beat, snares on 2 and 4, extra percussion, in song mode.
  const busy = drumSong();
  busy.bpm = ex.drumBpm;
  /** @type {Object<string, any>} */
  const pnotes = {};
  let k = 0;
  for (let s = 0; s < 16; s++) {
    const add = (/** @type {number} */ pad) => { pnotes['n' + k] = { id: 'n' + k, start: s * 24, length: 12, pitch: 36 + pad, vel: 0.8 }; k++; };
    add(padAt('hatClosed'));
    if (s % 4 === 0) add(padAt('kick'));
    if (s % 8 === 4) add(padAt('snare'));
    if (s % 3 === 0) add(padAt('shaker'));
    if (s === 14) add(padAt('hatOpen'));
  }
  applyEdit(busy, { op: 'patternAdd', pattern: { id: 'p', name: 'busy', lengthSteps: 16, parts: { d: { notes: pnotes } } } }, defs);
  applyEdit(busy, { op: 'placeAdd', placement: { id: 'pl', patternId: 'p', lane: 0, startStep: 0, lengthSteps: 256 } }, defs);
  const busyLoad = await loadOf(busy, [{ time: 0, type: 'session', op: { op: 'play', mode: 'song', fromStep: 0 } }]);
  return {
    reverb: withReverb - base, delay: withDelay - base, distortion: withDist - base, compressor: withComp - base,
    drumHit: (ringing - empty) / pool, busyDrums: busyLoad, hitsPerBar: k,
  };
}

/** @type {Object<string, number>|null} */
let extras = null;

/**
 * Item 145: what the layered drum voice costs. The test recipes of layeredRecipes.json are loaded as
 * candidate drum types (the audition page's way); for each, every voice of a drum track rings it at
 * once (as "one drum hit while it rings", which rings the old cymbal), and a busy pattern is played
 * on a kit of layered kick, snare, closed and open hat and clap. Silent.
 * @returns {Promise<{unit: number, hits: Object<string, number>, busyOld: number, busyLayered: number}>}
 */
async function measureLayered() {
  if (!gameData) gameData = await loadData();
  const fixture = await (await fetch(new URL('./layeredRecipes.json', import.meta.url))).json();
  const data = await loadData({ drumCandidates: fixture.candidates });
  const defs = data.defs;
  const types = defs.drums.types;
  const pool = data.engine.tuning.engine.drums.voicesPerTrack;
  /** @param {Object<string, number>} params @returns {any} */
  const drumSong = (params) => {
    const song = createSong(defs);
    const track = createTrack(defs, 'drums', 'd', 'd', 1);
    track.params['kit.decay'] = 4;
    Object.assign(track.params, params);
    applyEdit(song, { op: 'trackAdd', track }, defs);
    return song;
  };
  const hits = [];
  for (let i = 0; i < pool; i++) hits.push({ time: 0.9, type: 'noteOn', trackId: 'd', pitch: 36 + 9, vel: 0.8 });
  const empty = await loadOf(drumSong({}), [], data);
  const unit = ((await loadOf(drumSong({}), hits, data)) - empty) / pool;
  /** @type {Object<string, number>} */
  const each = {};
  for (const c of fixture.candidates) {
    const t = types.findIndex((x) => x.id === c.id);
    each[c.id] = ((await loadOf(drumSong({ 'cymbal.type': t }), hits, data)) - empty) / pool;
  }
  // The busy pattern of "effects and drums", old kit and layered kit.
  /** @param {Object<string, number>} params @returns {any} */
  const busySong = (params) => {
    const song = drumSong(params);
    song.bpm = cfg.extras.drumBpm;
    /** @type {Object<string, any>} */
    const pnotes = {};
    let k = 0;
    for (let s = 0; s < 16; s++) {
      const add = (/** @type {number} */ pad) => { pnotes['n' + k] = { id: 'n' + k, start: s * 24, length: 12, pitch: 36 + pad, vel: 0.8 }; k++; };
      add(padAt('hatClosed'));
      if (s % 4 === 0) add(padAt('kick'));
      if (s % 8 === 4) add(padAt('snare'));
      if (s % 3 === 0) add(padAt('clap'));
      if (s === 14) add(padAt('hatOpen'));
    }
    applyEdit(song, { op: 'patternAdd', pattern: { id: 'p', name: 'busy', lengthSteps: 16, parts: { d: { notes: pnotes } } } }, defs);
    applyEdit(song, { op: 'placeAdd', placement: { id: 'pl', patternId: 'p', lane: 0, startStep: 0, lengthSteps: 256 } }, defs);
    return song;
  };
  const play = [{ time: 0, type: 'session', op: { op: 'play', mode: 'song', fromStep: 0 } }];
  const ty = (/** @type {string} */ id) => types.findIndex((x) => x.id === id);
  const busyOld = await loadOf(busySong({}), play, data);
  const busyLayered = await loadOf(busySong({ 'kick.type': ty('t-kick'), 'snare.type': ty('t-snare'), 'clap.type': ty('t-clap'), 'hatClosed.type': ty('t-hat'), 'hatOpen.type': ty('t-hat-open') }), play, data);
  return { unit, hits: each, busyOld, busyLayered };
}

/** @type {{unit: number, hits: Object<string, number>, busyOld: number, busyLayered: number}|null} */
let layeredCost = null;

/** @returns {Promise<void>} */
async function runLayered() {
  if (busy) return;
  busy = true;
  status = 'Measuring the layered drums (silent)…';
  draw();
  try {
    layeredCost = await measureLayered();
    status = 'Layered drums measured.';
  } catch (err) {
    status = 'The layered drums could not be measured: ' + (err instanceof Error ? err.message : String(err));
  }
  busy = false;
  draw();
}

/** @returns {Promise<void>} */
async function runExtras() {
  if (busy) return;
  busy = true;
  status = 'Measuring effects and drums…';
  draw();
  try {
    extras = await measureExtras();
    status = 'Effects and drums measured.';
  } catch (err) {
    status = 'Measuring effects and drums failed: ' + (err instanceof Error ? err.message : String(err));
  }
  busy = false;
  draw();
}

/** @returns {Promise<void>} */
async function runReal() {
  if (busy) return;
  busy = true;
  real.clear();
  for (const unison of cfg.real.unisonChoices) {
    status = 'Measuring the real synth, unison ' + unison + '…';
    draw();
    try {
      real.set(unison, await measureReal(unison));
    } catch (err) {
      status = 'Measuring the real synth failed: ' + (err instanceof Error ? err.message : String(err));
      busy = false;
      draw();
      return;
    }
  }
  status = 'Real synth measured.';
  busy = false;
  draw();
}

/** @returns {Promise<void>} */
async function runMeasure() {
  if (busy) return;
  busy = true;
  quick.clear();
  status = 'Building the test wavetables…';
  draw();
  await wait(30);
  getTables();
  for (const unison of cfg.unisonChoices) {
    status = 'Measuring unison ' + unison + '…';
    draw();
    try {
      quick.set(unison, await measureQuick(unison));
    } catch (err) {
      status = 'Measuring failed: ' + (err instanceof Error ? err.message : String(err));
      busy = false;
      draw();
      return;
    }
  }
  status = 'Measured. The live check is optional: it plays through the speakers the way the game will' + (muted ? ' (muted now).' : '.');
  busy = false;
  draw();
}

/**
 * Sets the voices on the live node and waits for one clean measuring window.
 * @param {AudioWorkletNode} node
 * @param {number} voices
 * @param {number} unison
 * @param {number} epoch
 * @returns {Promise<Meter|null>} null when no answer came (the sound thread is stuck)
 */
function liveStep(node, voices, unison, epoch) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { node.port.onmessage = null; resolve(null); }, 8000);
    node.port.onmessage = (event) => {
      /** @type {Meter} */
      const m = event.data;
      if (m.type !== MSG_METER || m.epoch !== epoch) return;
      clearTimeout(timer);
      node.port.onmessage = null;
      resolve(m);
    };
    node.port.postMessage({ type: MSG_SET, voices, unison, epoch });
  });
}

/**
 * The live check: real sound output, more voices every second, until the sound thread gets tight.
 * @param {number} unison
 * @returns {Promise<void>}
 */
async function runLive(unison) {
  const measured = quick.get(unison);
  if (busy || !measured) return;
  busy = true;
  stopAsked = false;
  const stepSize = Math.max(1, Math.round(measured.limit / cfg.live.steps));
  /** @type {LiveResult} */
  const result = { unison, cleanVoices: 0, cleanLoad: 0, ended: '', rows: [] };
  try {
    const context = new AudioContext({ latencyHint: 'interactive' });
    liveContext = context;
    const node = await makeNode(context, 0, unison);
    const master = context.createGain();
    master.gain.value = muted ? 0 : cfg.live.volume;
    node.connect(master);
    master.connect(context.destination);
    if (context.state !== 'running') await context.resume();

    for (let step = 1; step <= cfg.live.maxSteps; step++) {
      const voices = step * stepSize;
      status = 'Live check, unison ' + unison + ': ' + voices + ' voices…';
      draw();
      const m = await liveStep(node, voices, unison, step);
      if (!m) { result.ended = 'the sound thread stopped answering at ' + voices + ' voices'; break; }
      const load = m.wallMs > 0 ? m.busyMs / m.wallMs : 0;
      const lost = m.wallMs > 0 ? Math.max(0, (m.wallMs - m.audioMs) / m.wallMs) : 0;
      result.rows.push({ voices, load, lost, worstMs: m.worstMs });
      if (lost >= cfg.live.stopLost) { result.ended = 'sound started dropping out at ' + voices + ' voices'; break; }
      if (load >= cfg.live.stopLoad) { result.ended = 'the sound thread was ' + percent(load) + ' busy at ' + voices + ' voices'; break; }
      result.cleanVoices = voices;
      result.cleanLoad = load;
      if (stopAsked) { result.ended = 'stopped by hand'; break; }
      if (step === cfg.live.maxSteps) result.ended = 'reached the end of the check without trouble';
    }
    await liveStep(node, 0, unison, cfg.live.maxSteps + 1);
  } catch (err) {
    result.ended = 'could not run: ' + (err instanceof Error ? err.message : String(err));
  }
  await closeLive();
  live.set(unison, result);
  status = 'Live check, unison ' + unison + ': ran clean up to ' + result.cleanVoices + ' voices (' + result.ended + ').';
  busy = false;
  draw();
}

/** Stops the live sound for good. @returns {Promise<void>} */
async function closeLive() {
  const context = liveContext;
  liveContext = null;
  if (context && context.state !== 'closed') {
    try { await context.close(); } catch (err) { /* already closed */ }
  }
}

// ---------------------------------------------------------------------------------- the screen

/**
 * @param {string} tag
 * @param {string} className
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * @param {string} label
 * @param {string} action
 * @param {boolean} main
 * @param {boolean} disabled
 * @returns {HTMLButtonElement}
 */
function button(label, action, main, disabled) {
  const b = /** @type {HTMLButtonElement} */ (el('button', main ? 'button button-main' : 'button', label));
  b.type = 'button';
  b.disabled = disabled;
  b.setAttribute('data-action', action);
  return b;
}

/** @returns {string} the result as plain text, to copy */
function resultText() {
  const lines = ['Wavehouse voice count test, play-test ' + PLAYTEST];
  lines.push('PC: ' + (navigator.hardwareConcurrency || '?') + ' threads. Sound thread clock: ' + (clockName || 'not known yet') + '.');
  lines.push(navigator.userAgent);
  for (const q of quick.values()) {
    let line = 'Unison ' + q.unison + ': one voice ' + percent(q.costEach) + ', limit ' + q.limit + ' voices, safe ' + q.safe + ' (measured with ' + q.voices + ' voices, peak ' + q.peak.toFixed(3) + ')';
    const l = live.get(q.unison);
    if (l) line += '. Live: clean up to ' + l.cleanVoices + ' at ' + percent(l.cleanLoad) + ', ' + l.ended;
    lines.push(line);
  }
  for (const r of real.values()) {
    lines.push('Real synth, unison ' + r.unison + ' on all 3 oscillators: one voice ' + percent(r.costEach) + ', limit ' + r.limit + ', safe ' + r.safe
      + (r.ratio ? ', ' + r.ratio.toFixed(2) + ' x the stand-in' : '') + ' (measured with ' + r.voices + ' voices, peak ' + r.peak.toFixed(3) + ')');
  }
  if (extras) {
    const e = extras;
    lines.push('One reverb ' + percent(e.reverb) + ', one delay ' + percent(e.delay) + ', one distortion ' + percent(e.distortion) + ', one compressor ' + percent(e.compressor) + '.');
    lines.push('One drum hit while it rings ' + percent(e.drumHit) + '. A busy drum track (' + e.hitsPerBar + ' hits a bar at ' + cfg.extras.drumBpm + ' bpm) ' + percent(e.busyDrums) + '.');
    lines.push('8 tracks each with a reverb and a delay: ' + percent(8 * (e.reverb + e.delay)) + ' of the core before any voices.');
  }
  if (layeredCost) {
    const c = layeredCost;
    lines.push('Layered drums (item 145), one hit while it rings, against an old cymbal hit (' + percent(c.unit) + '): '
      + Object.keys(c.hits).map((id) => id + ' ' + percent(c.hits[id]) + ' = ' + (c.unit > 0 ? (c.hits[id] / c.unit).toFixed(2) : '?') + ' x').join(', ') + '.');
    lines.push('Busy drum track, old kit ' + percent(c.busyOld) + ', layered kick, snare, clap and hats ' + percent(c.busyLayered)
      + (c.busyOld > 0 ? ' (' + (c.busyLayered / c.busyOld).toFixed(2) + ' x)' : '') + '.');
  }
  if (samplerCost) {
    for (const [label, s] of [['plain', samplerCost.plain], ['with filter, mod envelope and LFO', samplerCost.full]]) {
      lines.push('Sampler voice, looped, ' + label + ': one voice ' + percent(s.costEach) + ', limit ' + s.limit + ', safe ' + s.safe + ' (measured with ' + s.voices + ' voices)');
    }
  }
  return lines.join('\n');
}

/** @returns {void} */
function draw() {
  const root = document.getElementById('game');
  if (!root) return;
  const page = el('main', 'tool');
  page.append(el('h1', '', 'Voice count test'));
  page.append(el('p', '', 'How many notes can this PC play at once on a synth of the planned size? A voice is one note. '
    + 'Unison is how many copies of each of the 3 oscillators a note uses. This plays a stand-in voice, not the real synth.'));
  page.append(el('p', '', 'Sound: ' + (mutedByAddress ? 'muted by the address (?mute=1).' : muted ? 'muted (the mute switch on the title screen).' : 'on. The live check plays a quiet chord that gets thicker.')));

  const buttons = el('div', 'tool-buttons');
  buttons.append(button('Measure (silent)', ACTION_MEASURE, true, busy));
  buttons.append(button('Measure the real synth (silent)', ACTION_REAL, false, busy));
  buttons.append(button('Measure effects and drums (silent)', ACTION_EXTRAS, false, busy));
  buttons.append(button('Measure the sampler (silent)', ACTION_SAMPLER, false, busy));
  buttons.append(button('Measure layered drums (silent)', ACTION_LAYERED, false, busy));
  if (liveContext) buttons.append(button('Stop the live check', ACTION_STOP, false, false));
  page.append(buttons);
  page.append(el('p', 'tool-status', status));

  if (quick.size > 0) {
    const wrap = el('div', 'tool-table-wrap');
    const table = el('table', '');
    const head = el('tr', '');
    for (const title of ['Unison', 'One voice costs', 'Limit', 'Safe (' + percent(cfg.safeLoad) + ')', 'Live check', '']) head.append(el('th', '', title));
    table.append(head);
    for (const q of quick.values()) {
      const row = el('tr', '');
      const l = live.get(q.unison);
      row.append(el('td', '', String(q.unison)));
      row.append(el('td', '', percent(q.costEach)));
      row.append(el('td', '', q.limit + ' voices'));
      row.append(el('td', '', q.safe + ' voices'));
      row.append(el('td', '', l ? 'clean up to ' + l.cleanVoices + ' (' + percent(l.cleanLoad) + ')' : 'not run'));
      const cell = el('td', '');
      cell.append(button('Live check', ACTION_LIVE + q.unison, false, busy));
      row.append(cell);
      table.append(row);
    }
    wrap.append(table);
    page.append(wrap);
    page.append(el('p', '', 'The sound runs on one processor core, whatever the PC has. "Limit" is that core completely full. "Safe" leaves room for effects, the screen and other programs.'));
  }
  if (real.size > 0) {
    page.append(el('h2', '', 'The real synth'));
    page.append(el('p', '', 'The game\'s own synth with a heavy patch: 3 oscillators at this unison, sub, noise, both filters on, 6 mod routes.'));
    const wrap = el('div', 'tool-table-wrap');
    const table = el('table', '');
    const head = el('tr', '');
    for (const title of ['Unison', 'One voice costs', 'Limit', 'Safe (' + percent(cfg.safeLoad) + ')', 'Against the stand-in']) head.append(el('th', '', title));
    table.append(head);
    for (const r of real.values()) {
      const row = el('tr', '');
      row.append(el('td', '', String(r.unison)));
      row.append(el('td', '', percent(r.costEach)));
      row.append(el('td', '', r.limit + ' voices'));
      row.append(el('td', '', r.safe + ' voices'));
      row.append(el('td', '', r.ratio ? r.ratio.toFixed(2) + ' x' : 'measure the stand-in first'));
      table.append(row);
    }
    wrap.append(table);
    page.append(wrap);
  }
  if (quick.size > 0 || real.size > 0 || extras || samplerCost || layeredCost) page.append(el('pre', '', resultText()));
  root.replaceChildren(page);
}

/** @returns {Promise<void>} */
async function boot() {
  const root = document.getElementById('game');
  if (!root) return;
  const response = await fetch(new URL('../../data/voiceTest.json', import.meta.url));
  cfg = await response.json();
  draw();
  startInput(root, (action) => {
    if (action === ACTION_MEASURE) runMeasure();
    else if (action === ACTION_REAL) runReal();
    else if (action === ACTION_EXTRAS) runExtras();
    else if (action === ACTION_SAMPLER) runSampler();
    else if (action === ACTION_LAYERED) runLayered();
    else if (action === ACTION_STOP) stopAsked = true;
    else if (action.startsWith(ACTION_LIVE)) runLive(Number(action.slice(ACTION_LIVE.length)));
  });
  window.addEventListener('pagehide', () => { closeLive(); });

  // Debug helpers live on window.GAME.debug and nowhere else.
  /** @type {any} */ (window).GAME = {
    debug: {
      voiceTest: {
        /** @returns {Object} everything measured so far */
        results: () => ({ busy, status, muted, clock: clockName, quick: [...quick.values()], live: [...live.values()], real: [...real.values()] }),
        text: resultText,
        /** @returns {Promise<void>} the stand-in measure, then the real synth (both silent) */
        measureBoth: async () => { await runMeasure(); await runReal(); },
        /** @returns {Promise<void>} everything: stand-in, real synth, effects and drums (all silent) */
        measureAll: async () => { await runMeasure(); await runReal(); await runExtras(); },
        extras: () => extras,
        /** @returns {Promise<any>} item 145: the layered drums' cost (silent) */
        measureLayered: async () => { await runLayered(); return layeredCost; },
        /** @returns {Promise<any>} the sampler's cost (silent) */
        measureSampler: async () => { await runSampler(); return samplerCost; },
        /** batch 5b: the real synth at one unison, with params of its own on top (silent) */
        measureReal: (/** @type {number} */ unison, /** @type {Object<string, number>} */ extra) => measureReal(unison, extra),
      },
    },
  };
}

boot();
