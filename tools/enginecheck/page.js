// The engine check page. Silent: every sound is made into memory with OfflineAudioContext
// (engine.renderOffline) and never reaches the speakers. It plays every preset, turns knobs,
// steals voices, glides, pushes every filter and warp to the edge and checks every wavetable.
// Results show on the page and on window.GAME.debug.engineCheck.
import { loadData } from '../../dataLoader.js';
import { createSong, createTrack } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { Engine } from '../../engine/engine.js';
import { fft } from '../../engine/tables/builder.js';
import { SOURCE_IDS } from '../../engine/dsp/slots.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../engine/messages.js').TimedEvent} TimedEvent */

/**
 * @typedef {Object} Result
 * @property {string} group
 * @property {string} name
 * @property {boolean} pass
 * @property {string} detail
 */

const TRACK = 't1';

/** @type {Result[]} */
const results = [];
let status = 'Starting…';
let done = false;

/** @type {any} */ (window).GAME = {
  debug: {
    engineCheck: {
      results,
      /** @returns {{done: boolean, passed: number, failed: number, failures: Result[]}} */
      summary: () => ({ done, passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass).length, failures: results.filter((r) => !r.pass) }),
    },
  },
};

/**
 * @param {string} group
 * @param {string} name
 * @param {boolean} pass
 * @param {string} detail
 * @returns {void}
 */
function record(group, name, pass, detail) {
  results.push({ group, name, pass, detail });
}

// ------------------------------------------------------------------ measuring a rendered buffer

/**
 * @typedef {Object} Stats
 * @property {boolean} finite
 * @property {number} peak
 * @property {number} tailRms     RMS of the last 0.1 s
 * @property {number} maxStep     the biggest jump from one sample to the next (clicks show up here)
 */

/**
 * @param {AudioBuffer} buffer
 * @param {number} [from]  seconds
 * @param {number} [to]    seconds
 * @returns {Stats}
 */
function stats(buffer, from, to) {
  const sr = buffer.sampleRate;
  const a = Math.max(0, Math.round((from || 0) * sr));
  const b = Math.min(buffer.length, to === undefined ? buffer.length : Math.round(to * sr));
  let finite = true;
  let peak = 0;
  let maxStep = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const d = buffer.getChannelData(ch);
    for (let i = a; i < b; i++) {
      const x = d[i];
      if (!Number.isFinite(x)) { finite = false; continue; }
      const m = Math.abs(x);
      if (m > peak) peak = m;
      if (i > a) { const s = Math.abs(x - d[i - 1]); if (s > maxStep) maxStep = s; }
    }
  }
  const tail = Math.max(0, buffer.length - Math.round(0.1 * sr));
  let sum = 0;
  const d0 = buffer.getChannelData(0);
  for (let i = tail; i < buffer.length; i++) sum += d0[i] * d0[i];
  const tailRms = Math.sqrt(sum / Math.max(1, buffer.length - tail));
  return { finite, peak, tailRms, maxStep };
}

/**
 * The difference between two renders (RMS of the sample-by-sample difference, left channel).
 * @param {AudioBuffer} x
 * @param {AudioBuffer} y
 * @returns {number}
 */
function difference(x, y) {
  const a = x.getChannelData(0);
  const b = y.getChannelData(0);
  const n = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < n; i++) { const d = a[i] - b[i]; sum += d * d; }
  return Math.sqrt(sum / Math.max(1, n));
}

/**
 * The pitch of a plain tone in a window, from how often it crosses zero going up.
 * @param {AudioBuffer} buffer
 * @param {number} from
 * @param {number} to
 * @returns {number} Hz
 */
function pitchIn(buffer, from, to) {
  const sr = buffer.sampleRate;
  const d = buffer.getChannelData(0);
  const a = Math.round(from * sr);
  const b = Math.round(to * sr);
  let first = -1;
  let last = -1;
  let count = 0;
  for (let i = a + 1; i < b; i++) {
    if (d[i - 1] < 0 && d[i] >= 0) {
      const t = i - 1 + d[i - 1] / (d[i - 1] - d[i]);
      if (first < 0) first = t; else count++;
      last = t;
    }
  }
  return count > 0 ? (count * sr) / (last - first) : 0;
}

/**
 * @param {number} midi
 * @returns {number}
 */
function hz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// ------------------------------------------------------------------ making songs

/**
 * A song with one synth track, with a preset (or just a few params) loaded through a real edit.
 * @param {Defs} defs
 * @param {any} preset   {params, mods?, lfos?}
 * @returns {Song}
 */
function songWith(defs, preset) {
  const song = createSong(defs);
  applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'synth', TRACK, 'Check', 0), index: 0 }, defs);
  const ok = applyEdit(song, { op: 'patchLoad', trackId: TRACK, params: preset.params || {}, mods: preset.mods || [], lfos: preset.lfos }, defs);
  if (ok === null) throw new Error('patchLoad refused');
  return song;
}

/**
 * @param {number[]} pitches
 * @param {number} on      seconds
 * @param {number} off     seconds
 * @param {number} [vel]
 * @returns {TimedEvent[]}
 */
function chord(pitches, on, off, vel) {
  /** @type {TimedEvent[]} */
  const events = [];
  for (const p of pitches) {
    events.push({ time: on, type: 'noteOn', trackId: TRACK, pitch: p, vel: vel === undefined ? 0.8 : vel });
    events.push({ time: off, type: 'noteOff', trackId: TRACK, pitch: p });
  }
  return events;
}

/**
 * @param {string} param
 * @param {number} value
 * @param {number} time
 * @returns {TimedEvent}
 */
function paramAt(param, value, time) {
  return { time, type: 'edit', edit: { op: 'paramSet', trackId: TRACK, param, value } };
}

// ------------------------------------------------------------------ the checks

/**
 * @param {any} raw
 * @param {Defs} defs
 * @returns {void}
 */
function checkData(raw, defs) {
  const g = 'Data';
  const sp = defs.synth;
  record(g, 'Synth params load', sp.params.length > 100, sp.params.length + ' params, ' + sp.sources.length + ' sources');
  const tableParam = sp.byId['osc1.table'];
  const names = raw.wavetables.tables.map((t) => t.name);
  const same = !!tableParam && JSON.stringify(tableParam.choices) === JSON.stringify(names);
  record(g, 'Oscillator table list matches wavetables.json', same, names.length + ' tables');
  record(g, 'Mod sources match the engine', JSON.stringify(sp.sources.map((s) => s.id)) === JSON.stringify(SOURCE_IDS), sp.sources.map((s) => s.id).join(' '));
  /** @type {string[]} */
  const bad = [];
  for (const p of defs.presets.synth) {
    for (const k of Object.keys(p.params)) if (!sp.byId[k]) bad.push(p.id + ':' + k);
    for (const m of p.mods || []) if (!sp.byId[m.target] || !sp.byId[m.target].mod) bad.push(p.id + ':mod ' + m.target);
  }
  record(g, 'Preset params and mod targets exist', bad.length === 0, bad.length ? bad.slice(0, 6).join(', ') : defs.presets.synth.length + ' presets');
  const init = defs.presets.synth.find((p) => p.id === 'init');
  record(g, 'An init preset that is just the defaults', !!init && Object.keys(init.params).length === 0, init ? 'found' : 'missing');
}

/**
 * Builds every wavetable (in the worker) and looks at the numbers.
 * @param {Engine} engine
 * @param {any} raw
 * @returns {Promise<void>}
 */
async function checkTables(engine, raw) {
  const g = 'Wavetables';
  await engine.getData();
  const maker = /** @type {any} */ (engine).tables;
  const indices = raw.wavetables.tables.map((/** @type {any} */ t, /** @type {number} */ i) => i);
  const t0 = performance.now();
  const built = await maker.many(indices);
  const sub = await maker.sub();
  const ms = performance.now() - t0;
  record(g, 'All tables build in the worker', Object.keys(built).length === indices.length && !!sub, indices.length + ' tables + sub shapes in ' + ms.toFixed(0) + ' ms');
  const list = indices.map((i) => ({ name: raw.wavetables.tables[i].name, table: built[i] }));
  list.push({ name: 'Sub shapes', table: sub });
  for (const { name, table } of list) {
    const { frames, size, levels, data } = table;
    const stride = size + 1;
    const half = size / 2;
    let finite = true;
    let peakMin = Infinity;
    let peakMax = 0;
    let worstDc = 0;
    for (let f = 0; f < frames; f++) {
      const start = f * stride;
      let peak = 0;
      let sum = 0;
      for (let i = 0; i < size; i++) {
        const x = data[start + i];
        if (!Number.isFinite(x)) finite = false;
        peak = Math.max(peak, Math.abs(x));
        sum += x;
      }
      peakMin = Math.min(peakMin, peak);
      peakMax = Math.max(peakMax, peak);
      worstDc = Math.max(worstDc, Math.abs(sum / size));
    }
    for (let i = 0; i < data.length; i++) if (!Number.isFinite(data[i])) { finite = false; break; }
    // Higher levels must have no overtones above their limit, and fewer than the level below.
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    let leak = 0;
    let fewer = true;
    let prevTop = Infinity;
    const frame = Math.floor(frames / 2);
    for (let l = 0; l < levels; l++) {
      const start = (l * frames + frame) * stride;
      for (let i = 0; i < size; i++) { re[i] = data[start + i]; im[i] = 0; }
      fft(re, im, false);
      const limit = l === 0 ? half - 1 : half >> l;
      let total = 0;
      let above = 0;
      let top = 0;
      for (let h = 1; h < half; h++) {
        const e = re[h] * re[h] + im[h] * im[h];
        total += e;
        if (h > limit) above += e;
        if (e > 1e-9 * size * size) top = h;
      }
      if (total > 0) leak = Math.max(leak, above / total);
      if (top > prevTop) fewer = false;
      prevTop = top;
    }
    const mb = (data.byteLength / 1048576).toFixed(2);
    const pass = finite && peakMax <= 1.001 && peakMin >= 0.5 && worstDc < 1e-3 && leak < 1e-6 && fewer && data.byteLength <= 2.1 * 1048576;
    record(g, name, pass, 'peak ' + peakMin.toFixed(2) + '..' + peakMax.toFixed(3) + ', DC ' + worstDc.toExponential(1)
      + ', leak ' + leak.toExponential(1) + (fewer ? ', levels thin out' : ', LEVELS DO NOT THIN OUT') + ', ' + frames + ' frames x ' + levels + ' levels, ' + mb + ' MB');
  }
}

/**
 * Every preset: a short chord, then silence.
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkPresets(engine, defs) {
  const g = 'Presets';
  for (const preset of defs.presets.synth) {
    status = 'Preset ' + preset.name + '…';
    draw();
    const release = Number(preset.params['env1.release'] !== undefined ? preset.params['env1.release'] : defs.synth.byId['env1.release'].default);
    const hold = 0.8;
    const seconds = Math.min(8, hold + release / 1000 + 0.5);
    const song = songWith(defs, preset);
    const r = await engine.renderOfflineDetailed(defs, song, chord([57, 60, 64], 0, hold), seconds);
    const s = stats(r.buffer, 0, hold);
    const all = stats(r.buffer);
    const problems = r.meters.reduce((m, x) => Math.max(m, x.problems), 0) + r.problems.length;
    const limit = r.meters.reduce((m, x) => Math.min(m, x.limit), 1);
    const pass = all.finite && s.peak > 0.003 && all.peak < 1 && all.tailRms < 1e-4 && problems === 0;
    record(g, preset.name + ' (' + preset.tag + ')', pass, 'peak ' + all.peak.toFixed(3) + ', tail ' + all.tailRms.toExponential(1)
      + ', limiter ' + (20 * Math.log10(limit)).toFixed(1) + ' dB' + (problems ? ', PROBLEMS ' + problems + ' ' + r.problems.join('; ') : ''));
  }
}

/**
 * Knob turns change the sound, glide without clicks, and a table change mid-note does not click.
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkEdits(engine, defs) {
  const g = 'Knob edits';
  status = 'Knob edits…';
  draw();
  const plain = { params: { 'osc1.random': 0, 'env1.release': 50 } };
  const base = await engine.renderOffline(defs, songWith(defs, plain), chord([60], 0, 0.5), 0.7);
  /** @type {[string, number][]} */
  const turns = [['osc1.pos', 0], ['osc1.pos', 1], ['osc1.unison', 5], ['osc1.warp', 1], ['filter1.on', 1], ['osc1.level', 0.2], ['sub.on', 1], ['noise.on', 1]];
  for (const [param, value] of turns) {
    const events = chord([60], 0, 0.5);
    events.push(paramAt(param, value, 0));
    if (param === 'osc1.warp') events.push(paramAt('osc1.warpAmt', 0.6, 0));
    if (param === 'filter1.on') events.push(paramAt('filter1.cutoff', 300, 0));
    const r = await engine.renderOffline(defs, songWith(defs, plain), events, 0.7);
    const d = difference(base, r);
    record(g, 'paramSet ' + param + ' = ' + value + ' changes the sound', d > 0.002, 'difference ' + d.toFixed(4));
  }

  // A sine at a steady level, then the level knob jumps: smoothing must keep it free of clicks.
  const sine = { params: { 'osc1.pos': 0, 'osc1.random': 0, 'env1.release': 50 } };
  const steady = stats(await engine.renderOffline(defs, songWith(defs, sine), chord([60], 0, 0.6), 0.8), 0.1, 0.55);
  const jumpEvents = chord([60], 0, 0.6);
  jumpEvents.push(paramAt('osc1.level', 0.05, 0.3));
  jumpEvents.push(paramAt('voice.level', 1, 0.4));
  const jump = stats(await engine.renderOffline(defs, songWith(defs, sine), jumpEvents, 0.8), 0.1, 0.55);
  record(g, 'Level jumps glide (no zipper or click)', jump.maxStep <= steady.maxStep * 1.6 + 1e-4, 'biggest step ' + jump.maxStep.toFixed(4) + ' vs steady ' + steady.maxStep.toFixed(4));

  const cutEvents = chord([48], 0, 0.6);
  cutEvents.push(paramAt('filter1.cutoff', 200, 0.3));
  const cutSong = { params: { 'osc1.random': 0, 'filter1.on': 1, 'filter1.cutoff': 12000, 'env1.release': 50 } };
  const cutBase = stats(await engine.renderOffline(defs, songWith(defs, cutSong), chord([48], 0, 0.6), 0.8), 0.1, 0.55);
  const cut = stats(await engine.renderOffline(defs, songWith(defs, cutSong), cutEvents, 0.8), 0.1, 0.55);
  record(g, 'Cutoff jump 12 kHz to 200 Hz stays smooth', cut.finite && cut.maxStep <= cutBase.maxStep * 1.6 + 1e-4, 'biggest step ' + cut.maxStep.toFixed(4) + ' vs steady ' + cutBase.maxStep.toFixed(4));

  const swapEvents = chord([60], 0, 0.6);
  swapEvents.push(paramAt('osc1.table', 16, 0.3));
  const swapBase = stats(await engine.renderOffline(defs, songWith(defs, sine), chord([60], 0, 0.6), 0.8), 0.1, 0.55);
  const swap = stats(await engine.renderOffline(defs, songWith(defs, sine), swapEvents, 0.8), 0.1, 0.55);
  record(g, 'Changing the wavetable mid-note does not click', swap.finite && swap.maxStep <= swapBase.maxStep * 1.6 + 1e-4, 'biggest step ' + swap.maxStep.toFixed(4) + ' vs steady ' + swapBase.maxStep.toFixed(4));

  // A mod route really moves its target: an LFO on the level makes the loudness move.
  const trem = { params: { 'osc1.pos': 0, 'osc1.random': 0, 'lfo1.rate': 4, 'env1.release': 50 }, mods: [{ id: 'm1', source: 'lfo1', target: 'osc1.level', amount: 0.5 }] };
  const tr = await engine.renderOffline(defs, songWith(defs, trem), chord([60], 0, 0.6), 0.8);
  // The triangle starts at its bottom: early in the cycle is quiet, the middle of the cycle is loud.
  const quiet = stats(tr, 0.02, 0.05).peak;
  const loud = stats(tr, 0.11, 0.14).peak;
  record(g, 'A mod route moves its target (LFO on level)', Math.abs(loud - quiet) > 0.02, 'peak ' + loud.toFixed(3) + ' then ' + quiet.toFixed(3));
}

/**
 * More notes than the voice limit, fast repeats, all notes off.
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkVoices(engine, defs) {
  const g = 'Voices';
  status = 'Voices…';
  draw();
  const patch = { params: { 'voice.voices': 4, 'osc1.unison': 3, 'env1.release': 400 } };
  /** @type {TimedEvent[]} */
  const events = [];
  for (let i = 0; i < 12; i++) events.push({ time: 0.02 * i, type: 'noteOn', trackId: TRACK, pitch: 48 + i * 2, vel: 0.9 });
  for (let i = 0; i < 12; i++) events.push({ time: 0.6, type: 'noteOff', trackId: TRACK, pitch: 48 + i * 2 });
  const r = await engine.renderOfflineDetailed(defs, songWith(defs, patch), events, 1.4);
  const s = stats(r.buffer);
  const most = r.meters.reduce((m, x) => Math.max(m, x.voices), 0);
  record(g, '12 notes on a 4 voice limit', s.finite && s.peak > 0.01 && s.peak < 1 && s.tailRms < 1e-4 && most <= 4 + 8,
    'most voices seen ' + most + ', peak ' + s.peak.toFixed(3) + ', tail ' + s.tailRms.toExponential(1));

  // The same key hit fast, over and over, and released in between.
  /** @type {TimedEvent[]} */
  const repeat = [];
  for (let i = 0; i < 40; i++) {
    repeat.push({ time: i * 0.015, type: 'noteOn', trackId: TRACK, pitch: 60, vel: 0.8 });
    if (i % 2) repeat.push({ time: i * 0.015 + 0.007, type: 'noteOff', trackId: TRACK, pitch: 60 });
  }
  repeat.push({ time: 0.7, type: 'noteOff', trackId: TRACK, pitch: 60 });
  const rr = await engine.renderOfflineDetailed(defs, songWith(defs, patch), repeat, 1.4);
  const sr = stats(rr.buffer);
  record(g, 'Fast repeats of one key', sr.finite && sr.peak < 1 && sr.tailRms < 1e-4, 'peak ' + sr.peak.toFixed(3) + ', tail ' + sr.tailRms.toExponential(1));

  // Steal clicks: a pure tone on a 1 voice limit, notes changing without release.
  const one = { params: { 'voice.voices': 1, 'osc1.pos': 0, 'osc1.random': 0, 'env1.attack': 5, 'env1.release': 100 } };
  /** @type {TimedEvent[]} */
  const steal = [];
  for (let i = 0; i < 6; i++) steal.push({ time: 0.1 * i, type: 'noteOn', trackId: TRACK, pitch: 60 + (i % 2) * 7, vel: 0.8 });
  steal.push({ time: 0.7, type: 'allOff' });
  const rs = await engine.renderOfflineDetailed(defs, songWith(defs, one), steal, 1.0);
  const ss = stats(rs.buffer);
  const pure = stats(await engine.renderOffline(defs, songWith(defs, one), chord([67], 0, 0.5), 0.7), 0.1, 0.45);
  record(g, 'Stealing fades (no click)', ss.finite && ss.maxStep <= pure.maxStep * 2 + 0.01 && ss.tailRms < 1e-4,
    'biggest step ' + ss.maxStep.toFixed(4) + ' vs a held note ' + pure.maxStep.toFixed(4));

  // A second track added and removed while it plays.
  const song = songWith(defs, { params: {} });
  const second = createTrack(defs, 'synth', 't2', 'Two', 1);
  const add = [
    { time: 0, type: 'edit', edit: { op: 'trackAdd', track: second, index: 1 } },
    { time: 0.01, type: 'noteOn', trackId: 't2', pitch: 64, vel: 0.8 },
    { time: 0.01, type: 'noteOn', trackId: TRACK, pitch: 60, vel: 0.8 },
    { time: 0.3, type: 'edit', edit: { op: 'trackRemove', trackId: 't2' } },
    { time: 0.5, type: 'noteOff', trackId: TRACK, pitch: 60 },
  ];
  const ra = await engine.renderOfflineDetailed(defs, song, /** @type {TimedEvent[]} */ (add), 1.0);
  const sa = stats(ra.buffer);
  record(g, 'Track added and removed while playing', sa.finite && sa.peak > 0.01 && sa.tailRms < 1e-4 && ra.problems.length === 0,
    'peak ' + sa.peak.toFixed(3) + (ra.problems.length ? ', ' + ra.problems.join('; ') : ''));
}

/**
 * Mono, legato and glide.
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkMono(engine, defs) {
  const g = 'Mono, legato, glide';
  status = 'Mono and glide…';
  draw();
  for (const [mode, name] of [[1, 'Mono'], [2, 'Legato']]) {
    const patch = { params: { 'voice.mode': mode, 'voice.glide': 300, 'osc1.pos': 0, 'osc1.random': 0, 'env1.release': 80 } };
    const events = [
      { time: 0, type: 'noteOn', trackId: TRACK, pitch: 48, vel: 0.8 },
      { time: 0.4, type: 'noteOn', trackId: TRACK, pitch: 60, vel: 0.8 },
      { time: 0.9, type: 'noteOff', trackId: TRACK, pitch: 60 },
      { time: 1.2, type: 'noteOff', trackId: TRACK, pitch: 48 },
    ];
    const r = await engine.renderOfflineDetailed(defs, songWith(defs, patch), /** @type {TimedEvent[]} */ (events), 1.6);
    const s = stats(r.buffer);
    const low = pitchIn(r.buffer, 0.15, 0.38);
    const mid = pitchIn(r.buffer, 0.5, 0.58);
    const high = pitchIn(r.buffer, 0.78, 0.88);
    const back = pitchIn(r.buffer, 1.15, 1.19);
    const glides = low > hz(48) * 0.97 && low < hz(48) * 1.03 && mid > low * 1.05 && mid < high * 0.97 && high > hz(60) * 0.97 && high < hz(60) * 1.03;
    record(g, name + ' with glide', s.finite && s.peak < 1 && s.tailRms < 1e-4 && glides,
      'pitch ' + low.toFixed(1) + ' -> ' + mid.toFixed(1) + ' (gliding) -> ' + high.toFixed(1) + ' Hz, back to held key: ' + back.toFixed(1) + ' Hz');
  }
}

/**
 * Every filter type and every warp mode at the edges: nothing may blow up.
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkExtremes(engine, defs) {
  const g = 'Edges';
  const types = defs.synth.byId['filter1.type'].choices || [];
  for (let t = 0; t < types.length; t++) {
    status = 'Filter ' + types[t] + '…';
    draw();
    let worst = 0;
    let finite = true;
    for (const cutoff of [20, 900, 20000]) {
      const patch = { params: { 'osc1.unison': 4, 'filter1.on': 1, 'filter1.type': t, 'filter1.cutoff': cutoff, 'filter1.res': 1, 'filter1.drive': 1, 'filter1.key': 1,
        'filter2.on': 1, 'filter2.type': t, 'filter2.cutoff': 20000 - cutoff + 20, 'filter2.res': 1, 'noise.on': 1, 'noise.level': 1, 'env1.release': 60 } };
      const r = await engine.renderOfflineDetailed(defs, songWith(defs, patch), chord([36, 84, 108], 0, 0.3, 1), 0.5);
      const s = stats(r.buffer);
      if (!s.finite || r.meters.some((m) => m.problems > 0)) finite = false;
      worst = Math.max(worst, s.peak);
    }
    record(g, 'Filter ' + types[t] + ' at resonance 1, drive 1, low to high cutoff', finite && worst < 1, 'peak ' + worst.toFixed(3));
  }
  const warps = defs.synth.byId['osc1.warp'].choices || [];
  for (let w = 1; w < warps.length; w++) {
    status = 'Warp ' + warps[w] + '…';
    draw();
    const patch = { params: { 'osc1.unison': 16, 'osc1.warp': w, 'osc1.warpAmt': 1, 'osc2.on': 1, 'osc3.on': 1, 'osc3.warp': w, 'osc3.warpAmt': 0.5, 'env1.release': 60 },
      mods: [{ id: 'm1', source: 'lfo1', target: 'osc1.warpAmt', amount: -1 }, { id: 'm2', source: 'env2', target: 'osc1.semi', amount: 1 }] };
    const r = await engine.renderOfflineDetailed(defs, songWith(defs, patch), chord([24, 60, 120], 0, 0.3, 1), 0.5);
    const s = stats(r.buffer);
    record(g, 'Warp ' + warps[w] + ' at full amount, unison 16, very low to very high notes', s.finite && s.peak < 1 && s.peak > 0.01 && !r.meters.some((m) => m.problems > 0),
      'peak ' + s.peak.toFixed(3));
  }
  // Every param pushed to its top and its bottom at once.
  for (const end of ['max', 'min']) {
    /** @type {Object<string, number>} */
    const params = {};
    for (const d of defs.synth.params) params[d.id] = end === 'max' ? d.max : d.min;
    params['env1.release'] = 50;
    params['env1.attack'] = 1;
    params['env1.sustain'] = 1;
    params['voice.level'] = 1;
    const r = await engine.renderOfflineDetailed(defs, songWith(defs, { params }), chord([30, 70, 110], 0, 0.3, 1), 0.6);
    const s = stats(r.buffer);
    record(g, 'Every knob at its ' + end, s.finite && s.peak < 1 && !r.meters.some((m) => m.problems > 0), 'peak ' + s.peak.toFixed(3));
  }
}

// ------------------------------------------------------------------ the page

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

/** @returns {void} */
function draw() {
  const root = document.getElementById('game');
  if (!root) return;
  const page = el('main', 'tool');
  page.append(el('h1', '', 'Engine check'));
  page.append(el('p', '', 'Silent: every sound here is made into memory, never to the speakers. Numbers do not prove how it sounds.'));
  const passed = results.filter((r) => r.pass).length;
  const failed = results.length - passed;
  page.append(el('p', 'tool-status', status + (results.length ? '  Passed ' + passed + ', failed ' + failed + '.' : '')));
  const wrap = el('div', 'tool-table-wrap');
  const table = el('table', '');
  const head = el('tr', '');
  for (const t of ['', 'Group', 'Check', 'Numbers']) head.append(el('th', '', t));
  table.append(head);
  for (const r of results) {
    const row = el('tr', '');
    row.append(el('td', r.pass ? 'pass' : 'fail', r.pass ? 'PASS' : 'FAIL'));
    row.append(el('td', '', r.group));
    row.append(el('td', '', r.name));
    row.append(el('td', '', r.detail));
    table.append(row);
  }
  wrap.append(table);
  page.append(wrap);
  root.replaceChildren(page);
}

/** @returns {Promise<void>} */
async function run() {
  draw();
  const t0 = performance.now();
  try {
    const data = await loadData();
    const defs = data.defs;
    const engine = new Engine({ muted: true, volume: 0, data: data.engine });
    checkData(data.raw, defs);
    status = 'Wavetables…';
    draw();
    await checkTables(engine, data.raw);
    await checkPresets(engine, defs);
    await checkEdits(engine, defs);
    await checkVoices(engine, defs);
    await checkMono(engine, defs);
    await checkExtremes(engine, defs);
    status = 'Done in ' + ((performance.now() - t0) / 1000).toFixed(1) + ' s.';
  } catch (err) {
    record('Run', 'The check ran to the end', false, err instanceof Error ? err.message + ' ' + (err.stack || '') : String(err));
    status = 'Stopped by an error.';
  }
  done = true;
  draw();
}

run();
