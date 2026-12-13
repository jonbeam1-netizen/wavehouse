// The engine check page. Silent: every sound is made into memory with OfflineAudioContext
// (engine.renderOffline) and never reaches the speakers. It plays every preset, turns knobs,
// steals voices, glides, pushes every filter and warp to the edge and checks every wavetable.
// Results show on the page and on window.GAME.debug.engineCheck.
import { loadData } from '../../dataLoader.js';
import { createSong, createTrack, createEffect, createPattern } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { Engine } from '../../engine/engine.js';
import { fft } from '../../engine/tables/builder.js';
import { makeSlots } from '../../engine/dsp/slots.js';
import { makeParamMap } from '../../engine/dsp/paramMap.js';
import * as QA from './audit.js';
import { checkSeqFeatures } from './seqcheck.js';
import { chanceRoll } from '../../engine/seq/sequencer.js';
import { cleanSong, songRefusal, REFUSAL_TEXT } from '../../song/validate.js';
import { checkSoundprints } from './soundprint.js';
import { checkSynthRound } from './synthcheck.js';
import { checkMixRound } from './mixcheck.js';
import { checkSharedSound } from './sharedsound.js';
import { checkMixerTracks } from './mixtracks.js';
import { checkSampler } from './samplercheck.js';
import { checkFileSounds } from './filesoundcheck.js';
import { checkKitSamples } from './kitsamplecheck.js';
import { checkConvertedSound } from './convertcheck.js';
import { checkRoutes } from './routecheck.js';
import { checkLive } from './livecheck.js';
import { checkNoteValues } from './notecheck.js';
import { checkAutomation } from './autocheck.js';
import { checkDrumTypes } from './drumtypecheck.js';
import { checkDrumLayers } from './drumlayercheck.js';
import { checkNewEffects } from './newfxcheck.js';
import { checkSquash } from './squashcheck.js';
import { checkItem118 } from './item118check.js';
import { checkItem118b } from './item118bcheck.js';
import { checkArp, renderArpDemos } from './arpcheck.js';
import { checkCurves } from './curvecheck.js';
import { checkPacks } from './packcheck.js';
import { checkLanes } from './lanecheck.js';
import { checkStems } from './stemcheck.js';
import { checkItem134 } from './item134check.js';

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

/**
 * The whole page takes minutes. While working on one part, the address can name the groups to run:
 * tools/engine-check.html?mute=1&only=seq (several with commas). Without it, everything runs.
 *   data, prints, synth, tables, presets, edits, voices, mono, edges, mods, effects, pump, mix,
 *   old (only the old-song checks of the mix group), drums, seq (everything about the sequencer),
 *   seqfast (only the sequencer checks that make no sound), shared (the shared-pattern sound
 *   checks), mixer (the numbered mixer tracks of song format 5), sampler (the sampler and the sound
 *   bank of song format 6), convert (old songs of play-tests 0.001 to 0.005, converted, against the
 *   old engines' recorded sound), routes (mixer routes of song format 8), notes (song format 9: the
 *   pan law and a note's pan, release and slide), auto (song format 10: automation), newfx (the
 *   effects of item 62 and the master limiter's switch and ceiling), squash (Band Squash, item 71),
 *   curves (song format 13: drawn velocity and note curves, Key track, Pos spread), lanes (song
 *   format 14: a muted playlist lane, in play, with item 73's overlaps, automation and the WAV export),
 *   packs (the preset packs by style, item 81), fx118 (the effects' sound version 2, item 118),
 *   fx118b (reverb, delay, compressor and EQ version 2, item 118b), item134 (envelope and LFO settings,
 *   song format 19), kitsamples (the recorded sounds of the Acoustic kit, item 123; also run by sampler), wav,
 *   session, quality.
 * @type {string[]}
 */
const ONLY = (new URLSearchParams(location.search).get('only') || '').split(',').map((s) => s.trim()).filter((s) => s !== '');

/**
 * Whether a group of checks runs (see ONLY).
 * @param {string} group
 * @returns {boolean}
 */
function want(group) {
  return ONLY.length === 0 || ONLY.includes(group);
}

/** @type {Result[]} */
const results = [];
let status = 'Starting…';
let done = false;

/** @type {any} */ (window).GAME = {
  debug: {
    engineCheck: {
      results,
      /** @returns {{done: boolean, only: string[], passed: number, failed: number, failures: Result[]}} */
      summary: () => ({ done, only: ONLY, passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass).length, failures: results.filter((r) => !r.pass) }),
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
  // The engine finds every envelope, LFO and macro the data lists, and each one is a mod source.
  let slotsOk = true;
  let counts = '';
  try {
    const S = makeSlots(makeParamMap(sp.params), sp);
    counts = S.env.length + ' envelopes, ' + S.lfo.length + ' LFOs, ' + S.macro.length + ' macros, ' + S.sourceIds.length + ' sources';
    slotsOk = S.lfo.length === sp.lfoCount && S.macro.length === sp.macroCount
      && [...S.srcEnv, ...S.srcLfo, ...S.srcMacro, S.srcVel, S.srcNote, S.srcRand].every((i) => i >= 0)
      && S.lfo.every((l) => l.delay >= 0 && l.smooth >= 0);
  } catch (err) {
    slotsOk = false;
    counts = String(err);
  }
  record(g, 'Envelopes, LFOs, macros and sources all found from the data', slotsOk, counts);
  /** @type {string[]} */
  const bad = [];
  for (const p of defs.presets.synth) {
    for (const k of Object.keys(p.params)) if (!sp.byId[k]) bad.push(p.id + ':' + k);
    for (const m of p.mods || []) if (!sp.byId[m.target] || !sp.byId[m.target].mod) bad.push(p.id + ':mod ' + m.target);
  }
  record(g, 'Preset params and mod targets exist', bad.length === 0, bad.length ? bad.slice(0, 6).join(', ') : defs.presets.synth.length + ' presets');
  const init = defs.presets.synth.find((p) => p.id === 'init');
  // Item 72: Init is a bare saw on oscillator 1: everything else off, no movement.
  const ip = init ? /** @type {any} */ (init.params) : {};
  const sawKey = !!init && !!raw.wavetables.tables[ip['osc1.table']] &&
    raw.wavetables.tables[ip['osc1.table']].keys.some((/** @type {any} */ k) => Math.abs(k.at - ip['osc1.pos']) < 1e-9 && k.wave.type === 'saw');
  const bare = !!init && ip['osc1.on'] === 1 && ip['osc2.on'] === 0 && ip['osc3.on'] === 0 && ip['sub.on'] === 0 && ip['noise.on'] === 0 &&
    ip['filter1.on'] === 0 && ip['filter2.on'] === 0 && ip['osc1.unison'] === 1 && ip['osc1.warp'] === 0 && ip['osc1.warp2'] === 0 &&
    ip['env1.attack'] === 0 && ip['env1.sustain'] === 1 && (init.mods || []).length === 0 && sawKey;
  record(g, 'Init is a bare saw: oscillator 1 on a saw frame, the rest off, no filter, no unison, no warp, an instant full envelope, no routes', bare, init ? JSON.stringify(ip).slice(0, 160) : 'missing');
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
  await checkInitSaw(engine, defs);
  // Item 81: the sounds of the preset packs are checked once, in their own group (packcheck.js).
  for (const preset of defs.presets.synth) {
    if (preset.genre) continue;
    status = 'Preset ' + preset.name + '…';
    draw();
    // The envelope that shapes the volume (envelope 1 unless the preset picks another).
    const ampRelease = 'env' + (1 + Math.round(Number(preset.params['voice.ampEnv']) || 0)) + '.release';
    const release = Number(preset.params[ampRelease] !== undefined ? preset.params[ampRelease] : defs.synth.byId[ampRelease].default);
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
 * Item 72: Init plays a clean saw at the note's pitch: its harmonics fall as 1/n (even ones
 * too, so not a square), it starts at once, holds its level, and stops soon after the key.
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkInitSaw(engine, defs) {
  const g = 'Presets';
  const init = defs.presets.synth.find((p) => p.id === 'init');
  if (!init) { record(g, 'Init plays a clean saw', false, 'no init preset'); return; }
  for (const pitch of [45, 69]) {
    const song = songWith(defs, init);
    const r = await engine.renderOfflineDetailed(defs, song, chord([pitch], 0, 1), 1.5);
    const buf = r.buffer;
    const sr = buf.sampleRate;
    const f = hz(pitch);
    const found = pitchIn(buf, 0.2, 0.9);
    // Harmonic amplitudes by a DFT at k * f over a whole number of periods.
    const d = buf.getChannelData(0);
    const a0 = Math.round(0.2 * sr);
    const n = Math.round((Math.floor(0.6 * f) * sr) / f);
    /** @type {number[]} */
    const amps = [];
    for (let k = 1; k <= 8; k++) {
      let re = 0;
      let im = 0;
      const w = (2 * Math.PI * k * f) / sr;
      for (let i = 0; i < n; i++) { re += d[a0 + i] * Math.cos(w * i); im += d[a0 + i] * Math.sin(w * i); }
      amps.push(Math.hypot(re, im) / n);
    }
    const ratios = amps.map((a) => a / amps[0]);
    const worst = ratios.reduce((m, x, i) => Math.max(m, Math.abs(x * (i + 1) - 1)), 0);
    // Level: the same at 0.25 s and at 0.9 s (full sustain); silent soon after the key.
    const early = rmsIn(buf, 0.2, 0.3);
    const late = rmsIn(buf, 0.85, 0.95);
    const tail = stats(buf, 1.1, 1.5);
    const start = rmsIn(buf, 0, 0.005);
    const drift = 20 * Math.log10(late / early);
    const pass = Math.abs(found / f - 1) < 0.002 && worst < 0.12 && Math.abs(drift) < 0.2 && tail.peak < 1e-4 && start > 0.5 * early && r.problems.length === 0;
    record(g, 'Init plays a clean saw at the right pitch (MIDI ' + pitch + '): harmonics 1/n, instant start, full sustain, a short release', pass,
      found.toFixed(2) + ' Hz (want ' + f.toFixed(2) + '); harmonic x n: ' + ratios.map((x, i) => (x * (i + 1)).toFixed(2)).join(' ') +
      '; level ' + drift.toFixed(2) + ' dB over the hold; tail peak ' + tail.peak.toExponential(1) + '; first 5 ms ' + (start / early).toFixed(2) + ' of the hold');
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

/**
 * The newer mod sources (the last envelope, LFO and macro) and the LFO delay and smoothing.
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkMoreMods(engine, defs) {
  const g = 'Modulation';
  status = 'More modulation…';
  draw();
  const sp = defs.synth;
  const lastEnv = 'env' + Math.max(...sp.sources.filter((s) => /^env\d+$/.test(s.id)).map((s) => Number(s.id.slice(3))));
  const lastLfo = 'lfo' + sp.lfoCount;
  const lastMacro = 'macro' + sp.macroCount;
  const sine = { 'osc1.pos': 0, 'osc1.random': 0, 'osc1.level': 0.3, 'env1.release': 50 };
  const plain = await engine.renderOffline(defs, songWith(defs, { params: sine }), chord([60], 0, 0.6), 0.7);
  for (const [src, extra] of /** @type {[string, Object<string, number>][]} */ ([[lastEnv, { [lastEnv + '.attack']: 200, [lastEnv + '.sustain']: 1 }], [lastLfo, { [lastLfo + '.rate']: 3 }], [lastMacro, { [lastMacro]: 1 }]])) {
    const patch = { params: { ...sine, ...extra }, mods: [{ id: 'm1', source: src, target: 'osc1.level', amount: 0.6 }] };
    const r = await engine.renderOffline(defs, songWith(defs, patch), chord([60], 0, 0.6), 0.7);
    const d = difference(plain, r);
    record(g, src + ' moves its target', d > 0.005, 'difference ' + d.toFixed(4));
  }
  // LFO delay: an LFO on the level does nothing for its first 300 ms.
  const lfo = (/** @type {Object<string, number>} */ more) => ({ params: { ...sine, 'lfo1.rate': 6, ...more }, mods: [{ id: 'm1', source: 'lfo1', target: 'osc1.level', amount: 0.5 }] });
  const delayed = await engine.renderOffline(defs, songWith(defs, lfo({ 'lfo1.delay': 300 })), chord([60], 0, 0.8), 0.9);
  const a = stats(delayed, 0.05, 0.12).peak, b = stats(delayed, 0.2, 0.28).peak;
  const c = Math.max(stats(delayed, 0.4, 0.5).peak, stats(delayed, 0.5, 0.6).peak) - Math.min(stats(delayed, 0.4, 0.5).peak, stats(delayed, 0.5, 0.6).peak);
  const moving = Math.abs(stats(delayed, 0.45, 0.47).peak - stats(delayed, 0.53, 0.55).peak);
  record(g, 'LFO delay: still at first, moving after', Math.abs(a - b) < 0.003 && moving > 0.01, 'first ' + a.toFixed(3) + ' / ' + b.toFixed(3) + ', later it moves by ' + moving.toFixed(3) + (c ? '' : ''));
  // LFO smooth: a square LFO's corners are rounded, so the level steps get smaller.
  const square = { points: [{ x: 0, y: 1, curve: 0 }, { x: 0.5, y: 1, curve: 0 }, { x: 0.5, y: 0, curve: 0 }, { x: 1, y: 0, curve: 0 }] };
  const sq = (/** @type {number} */ smooth) => ({ params: { ...sine, 'lfo1.rate': 4, 'lfo1.smooth': smooth }, mods: [{ id: 'm1', source: 'lfo1', target: 'osc1.level', amount: 0.5 }], lfos: [square] });
  const hard = await engine.renderOffline(defs, songWith(defs, sq(0)), chord([60], 0, 0.6), 0.7);
  const soft = await engine.renderOffline(defs, songWith(defs, sq(0.6)), chord([60], 0, 0.6), 0.7);
  // Right after the square's drop (at 0.125 s) the hard one is already down, the smoothed one is not yet.
  const hardDrop = stats(hard, 0.13, 0.14).peak, softDrop = stats(soft, 0.13, 0.14).peak;
  record(g, 'LFO smooth rounds the corners', softDrop > hardDrop + 0.01, 'just after the drop: hard ' + hardDrop.toFixed(3) + ', smoothed ' + softDrop.toFixed(3));
}

// ------------------------------------------------------------------ effects, drums, sequencer, export

/**
 * A song with tracks given as plain makers.
 * @param {Defs} defs
 * @param {{id: string, kind: 'synth'|'drums', params?: Object<string, number>, effects?: any[]}[]} tracks
 * @param {any[]} [masterEffects]
 * @returns {Song}
 */
function songOf(defs, tracks, masterEffects) {
  const song = createSong(defs);
  tracks.forEach((t, i) => {
    const track = createTrack(defs, t.kind, t.id, t.id, i);
    Object.assign(track.params, t.params || {});
    track.effects = t.effects || [];
    if (applyEdit(song, { op: 'trackAdd', track, index: i }, defs) === null) throw new Error('trackAdd refused for ' + t.id);
  });
  // The master's effects go into its mixer slots, in order (song format 5).
  if (masterEffects) masterEffects.forEach((fx, i) => { song.mixer[0].slots[i] = Object.assign({ mix: 1 }, fx); });
  return song;
}

/**
 * An effect of a type with some params changed.
 * @param {Defs} defs
 * @param {string} type
 * @param {string} id
 * @param {Object<string, number>} [params]
 * @param {boolean} [on]
 * @returns {any}
 */
function fxOf(defs, type, id, params, on) {
  const fx = createEffect(defs, type, id);
  if (!fx) throw new Error('no effect type ' + type);
  Object.assign(fx.params, params || {});
  if (on === false) fx.on = false;
  return fx;
}

/**
 * The biggest sample difference between two renders (both channels).
 * @param {AudioBuffer} x
 * @param {AudioBuffer} y
 * @returns {number}
 */
function maxDifference(x, y) {
  let m = 0;
  for (let ch = 0; ch < 2; ch++) {
    const a = x.getChannelData(ch);
    const b = y.getChannelData(ch);
    for (let i = 0; i < Math.min(a.length, b.length); i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  }
  return m;
}

/**
 * RMS of the left channel between two times.
 * @param {AudioBuffer} buffer
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
function rmsIn(buffer, from, to) {
  const d = buffer.getChannelData(0);
  const a = Math.round(from * buffer.sampleRate);
  const b = Math.min(d.length, Math.round(to * buffer.sampleRate));
  let s = 0;
  for (let i = a; i < b; i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.max(1, b - a));
}

/**
 * Sample positions where sound starts after silence (each at least `gap` samples after the last sound).
 * @param {AudioBuffer} buffer
 * @param {number} gap
 * @param {number} [floor]
 * @returns {number[]}
 */
function onsets(buffer, gap, floor) {
  const d = buffer.getChannelData(0);
  const e = buffer.getChannelData(1);
  const f = floor || 1e-6;
  /** @type {number[]} */
  const out = [];
  let lastSound = -Infinity;
  for (let i = 0; i < d.length; i++) {
    if (Math.abs(d[i]) > f || Math.abs(e[i]) > f) {
      if (i - lastSound > gap) out.push(i);
      lastSound = i;
    }
  }
  return out;
}

/** The test effects: each type with settings that make it clearly work. */
const FX_SETTINGS = {
  distortion: { drive: 0.8, mode: 0 },
  filter: { cutoff: 800, res: 0.5 },
  eq: { lowGain: 6, midGain: -6, highGain: 6 },
  delay: { sync: 0, time: 250, feedback: 0.5, mix: 0.5, pingpong: 1 },
  reverb: { mix: 0.5, decay: 1.5, size: 0.7 },
  pump: { depth: 0.8 },
  compressor: { threshold: -30, ratio: 6, makeup: 6 },
  utility: { gain: -3, width: 1.5, pan: 0.3 },
  chorus: { mix: 0.5 },
  flanger: { feedback: 0.7 },
  phaser: { feedback: 0.6 },
  crusher: { bits: 6, rate: 8000 },
  tape: { drive: 0.6, wow: 0.5, flutter: 0.5 },
  limiter: { gain: 12 },
  clipper: { gain: 12 },
  squash: { mix: 0.6 },
};

/** A param jump per type (from, to) for the no-click check. */
const FX_JUMPS = {
  distortion: ['output', -12],
  filter: ['cutoff', 300],
  eq: ['midGain', 12],
  delay: ['time', 60],
  reverb: ['size', 1],
  pump: ['depth', 0.2],
  compressor: ['threshold', -45],
  utility: ['gain', -12],
  chorus: ['mix', 1],
  flanger: ['feedback', -0.8],
  phaser: ['freq', 3000],
  crusher: ['mix', 0.3],
  tape: ['tone', 2000],
  limiter: ['ceiling', -12],
  clipper: ['soft', 1],
  squash: ['mix', 1],
};

/**
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkEffects(engine, defs) {
  const g = 'Effects';
  const types = Object.keys(defs.effects.types);
  record(g, 'Effect types in the data', types.length >= 8 && types.every((t) => Object.prototype.hasOwnProperty.call(FX_SETTINGS, t)), types.join(', '));
  const pluck = { 'osc1.random': 0, 'env1.decay': 250, 'env1.sustain': 0, 'env1.release': 80 };
  const sine = { 'osc1.pos': 0, 'osc1.random': 0, 'env1.release': 60 };
  for (const type of types) {
    status = 'Effect ' + type + '…';
    draw();
    const settings = /** @type {any} */ (FX_SETTINGS)[type] || {};
    const events = chord([48, 55, 60], 0, 0.25, 0.9);
    const song = songOf(defs, [{ id: TRACK, kind: 'synth', params: pluck, effects: [fxOf(defs, type, 'fx1', settings)] }]);
    const r = await engine.renderOfflineDetailed(defs, song, events, 4.5);
    const s = stats(r.buffer);
    const tail = rmsIn(r.buffer, 4.3, 4.5);
    record(g, type + ': finite, bounded, the tail dies away', s.finite && s.peak < 1 && s.peak > 0.01 && tail < 1e-4,
      'peak ' + s.peak.toFixed(3) + ', end ' + tail.toExponential(1));

    // Off means off: bit for bit the same as no effect at all.
    const off = songOf(defs, [{ id: TRACK, kind: 'synth', params: pluck, effects: [fxOf(defs, type, 'fx1', settings, false)] }]);
    const none = songOf(defs, [{ id: TRACK, kind: 'synth', params: pluck, effects: [] }]);
    const a = await engine.renderOffline(defs, off, events, 0.6);
    const b = await engine.renderOffline(defs, none, events, 0.6);
    const diff = maxDifference(a, b);
    record(g, type + ': switched off is exactly bypassed', diff === 0, 'biggest difference ' + diff);

    // A big knob jump while a pure tone plays does not click.
    const jump = /** @type {any} */ (FX_JUMPS)[type];
    const toneSong = () => songOf(defs, [{ id: TRACK, kind: 'synth', params: sine, effects: [fxOf(defs, type, 'fx1', type === 'delay' || type === 'reverb' ? settings : {})] }]);
    const steadyEv = chord([60], 0, 0.8);
    const steady = stats(await engine.renderOffline(defs, toneSong(), steadyEv, 0.9), 0.15, 0.75);
    const jumpEv = chord([60], 0, 0.8);
    jumpEv.push({ time: 0.4, type: 'edit', edit: { op: 'fxSet', trackId: TRACK, fxId: 'fx1', key: jump[0], value: jump[1] } });
    const jumped = stats(await engine.renderOffline(defs, toneSong(), jumpEv, 0.9), 0.15, 0.75);
    record(g, type + ': ' + jump[0] + ' jump does not click', jumped.finite && jumped.maxStep <= steady.maxStep * 2 + 0.002,
      'biggest step ' + jumped.maxStep.toFixed(4) + ' vs steady ' + steady.maxStep.toFixed(4));
  }

  status = 'Effects all together…';
  draw();
  // As many types as an instrument may hold on the instrument (the first eight: every type there
  // was before item 62); the rest of the types in the master's slots after its reverb and compressor.
  const most = defs.limits.maxEffects;
  const all = types.slice(0, most).map((t, i) => fxOf(defs, t, 'all' + i, /** @type {any} */ (FX_SETTINGS)[t]));
  const masterFx = [fxOf(defs, 'reverb', 'm1', { mix: 0.3 }), fxOf(defs, 'compressor', 'm2', {})]
    .concat(types.slice(most).map((t, i) => fxOf(defs, t, 'mall' + i, /** @type {any} */ (FX_SETTINGS)[t])));
  const together = songOf(defs, [{ id: TRACK, kind: 'synth', params: pluck, effects: all }], masterFx);
  const rt = await engine.renderOfflineDetailed(defs, together, chord([48, 55, 60, 67], 0, 0.3, 1), 5);
  const st = stats(rt.buffer);
  const endT = rmsIn(rt.buffer, 4.8, 5);
  record(g, 'Every type in one chain, plus a master chain', st.finite && st.peak < 1 && st.peak > 0.005 && endT < 1e-4,
    'peak ' + st.peak.toFixed(3) + ', end ' + endT.toExponential(1));

  // Adding, moving and removing effects while a tone plays.
  const base = songOf(defs, [{ id: TRACK, kind: 'synth', params: sine, effects: [fxOf(defs, 'eq', 'e1', { midGain: 6 }), fxOf(defs, 'utility', 'u1', { gain: -3 })] }]);
  const steady2 = stats(await engine.renderOffline(defs, base, chord([60], 0, 1.2), 1.3), 0.15, 1.1);
  const changes = chord([60], 0, 1.2);
  changes.push({ time: 0.3, type: 'edit', edit: { op: 'fxAdd', trackId: TRACK, fx: fxOf(defs, 'distortion', 'd1', { drive: 0.5 }), index: 1 } });
  changes.push({ time: 0.55, type: 'edit', edit: { op: 'fxMove', trackId: TRACK, fxId: 'u1', index: 0 } });
  changes.push({ time: 0.8, type: 'edit', edit: { op: 'fxRemove', trackId: TRACK, fxId: 'd1' } });
  changes.push({ time: 0.9, type: 'edit', edit: { op: 'fxSet', trackId: TRACK, fxId: 'e1', key: 'on', value: false } });
  const rc = await engine.renderOfflineDetailed(defs, songOf(defs, [{ id: TRACK, kind: 'synth', params: sine, effects: [fxOf(defs, 'eq', 'e1', { midGain: 6 }), fxOf(defs, 'utility', 'u1', { gain: -3 })] }]), changes, 1.3);
  const sc = stats(rc.buffer, 0.15, 1.1);
  record(g, 'Add, move, remove and switch off effects while playing', sc.finite && sc.peak < 1 && sc.maxStep <= steady2.maxStep * 3 + 0.003 && rc.problems.length === 0,
    'biggest step ' + sc.maxStep.toFixed(4) + ' vs steady ' + steady2.maxStep.toFixed(4) + (rc.problems.length ? ', ' + rc.problems.join('; ') : ''));
}

/**
 * Pump with the beat, and ducking under a linked track.
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkPump(engine, defs) {
  const g = 'Pump';
  status = 'Pump…';
  draw();
  const pad = { 'osc1.pos': 0, 'osc1.random': 0, 'env1.attack': 1, 'env1.release': 60 };
  // 120 bpm, a quarter note is 0.5 s: just after each beat it is down, just before the next it is back.
  const beat = songOf(defs, [{ id: TRACK, kind: 'synth', params: pad, effects: [fxOf(defs, 'pump', 'p1', { depth: 0.8, rate: 2, release: 300 })] }]);
  const rb = await engine.renderOffline(defs, beat, chord([60], 0, 2.2), 2.3);
  const down = (rmsIn(rb, 1.005, 1.03) + rmsIn(rb, 1.505, 1.53)) / 2;
  const up = (rmsIn(rb, 1.42, 1.49) + rmsIn(rb, 1.92, 1.99)) / 2;
  record(g, 'With the beat: down after each beat, back before the next', down < up * 0.5 && up > 0.01, 'after the beat ' + down.toFixed(4) + ', before the next ' + up.toFixed(4));

  // Ducking under a kick on another track, every half second.
  const kicks = [];
  for (let i = 0; i < 4; i++) kicks.push({ time: 0.5 + i * 0.5, type: 'noteOn', trackId: 'kick', pitch: 36, vel: 1 });
  const linkedFx = fxOf(defs, 'pump', 'p1', { depth: 0.9, attack: 2, release: 150, threshold: -30 });
  linkedFx.link = 'kick';
  const side = songOf(defs, [
    { id: 'kick', kind: 'drums', params: { 'kit.volume': 0.8 } },
    { id: TRACK, kind: 'synth', params: pad, effects: [linkedFx] },
  ]);
  // The kick track itself is muted in the mix so only the pad is measured; it still drives the pump.
  side.tracks.kick.mute = true;
  const rs = await engine.renderOffline(defs, side, [...chord([60], 0, 2.4), ...kicks], 2.5);
  const sDown = (rmsIn(rs, 1.01, 1.05) + rmsIn(rs, 1.51, 1.55)) / 2;
  const sUp = (rmsIn(rs, 0.4, 0.48) + rmsIn(rs, 1.4, 1.48)) / 2;
  record(g, 'Linked to a kick track: ducks under each kick', sDown < sUp * 0.5 && sUp > 0.01, 'under the kick ' + sDown.toFixed(4) + ', between kicks ' + sUp.toFixed(4));
}

/**
 * Every pad of every kit, velocity, and the closed hat cutting the open hat.
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkDrums(engine, defs) {
  const g = 'Drums';
  const pads = defs.drums.pads;
  record(g, 'Pads and kits in the data', pads.length >= 12 && defs.presets.drums.length >= 8, pads.length + ' pads, ' + defs.presets.drums.length + ' kits');
  const gap = 0.6;
  for (const kit of defs.presets.drums) {
    status = 'Kit ' + kit.name + '…';
    draw();
    const song = songOf(defs, [{ id: 'kit', kind: 'drums' }]);
    // Item 123: with the kit's pad sounds (a kit without them, as before).
    if (applyEdit(song, { op: 'patchLoad', trackId: 'kit', params: kit.params, padSounds: /** @type {any} */ (kit).padSounds || {} }, defs) === null) { record(g, kit.name, false, 'patchLoad refused'); continue; }
    /** @type {TimedEvent[]} */
    const events = pads.map((p, i) => ({ time: i * gap, type: 'noteOn', trackId: 'kit', pitch: 36 + i, vel: 0.9 }));
    // Item 123: a kit on recorded sounds rings longer (its cymbals up to 3.6 s): more time to fall silent.
    const len = pads.length * gap + (/** @type {any} */ (kit).padSounds ? 5 : 2);
    const r = await engine.renderOfflineDetailed(defs, song, events, len);
    const s = stats(r.buffer);
    /** @type {string[]} */
    const quietPads = [];
    // Over most of the pad's own gap: a swell (item 61) grows for a while before it is loud.
    pads.forEach((p, i) => { if (stats(r.buffer, i * gap, i * gap + gap - 0.05).peak < 0.005) quietPads.push(p.id); });
    const tail = rmsIn(r.buffer, len - 0.2, len);
    record(g, kit.name + ': all ' + pads.length + ' pads sound, finite, bounded, then silent', s.finite && s.peak < 1 && quietPads.length === 0 && tail < 1e-4,
      'peak ' + s.peak.toFixed(3) + (quietPads.length ? ', silent: ' + quietPads.join(' ') : '') + ', end ' + tail.toExponential(1));
  }
  const open = pads.findIndex((p) => p.id === 'hatOpen');
  const closed = pads.findIndex((p) => p.id === 'hatClosed');
  const ringing = await engine.renderOffline(defs, songOf(defs, [{ id: 'kit', kind: 'drums' }]), [{ time: 0, type: 'noteOn', trackId: 'kit', pitch: 36 + open, vel: 1 }], 0.6);
  const choked = await engine.renderOffline(defs, songOf(defs, [{ id: 'kit', kind: 'drums', params: { 'hatClosed.level': 0 } }]),
    [{ time: 0, type: 'noteOn', trackId: 'kit', pitch: 36 + open, vel: 1 }, { time: 0.1, type: 'noteOn', trackId: 'kit', pitch: 36 + closed, vel: 1 }], 0.6);
  const ring = rmsIn(ringing, 0.15, 0.3);
  const cut = rmsIn(choked, 0.15, 0.3);
  record(g, 'Closed hat cuts the open hat', cut < ring * 0.05 && ring > 0.001, 'open hat ringing ' + ring.toFixed(4) + ', after the closed hat ' + cut.toExponential(1));
  const soft = await engine.renderOffline(defs, songOf(defs, [{ id: 'kit', kind: 'drums' }]), [{ time: 0, type: 'noteOn', trackId: 'kit', pitch: 37, vel: 0.2 }], 0.4);
  const hard = await engine.renderOffline(defs, songOf(defs, [{ id: 'kit', kind: 'drums' }]), [{ time: 0, type: 'noteOn', trackId: 'kit', pitch: 37, vel: 1 }], 0.4);
  const ps = stats(soft).peak, ph = stats(hard).peak;
  record(g, 'Velocity matters', ph > ps * 2, 'snare peak at velocity 0.2: ' + ps.toFixed(3) + ', at 1: ' + ph.toFixed(3));
}

/**
 * A drum track 'kit' and one pattern 'p1' with its kicks (pad 0) at the given steps.
 * @param {Defs} defs
 * @param {number[]} steps
 * @param {number} lengthSteps
 * @param {number} [bpm]
 * @param {number} [swing]
 * @returns {Song}
 */
function kickSong(defs, steps, lengthSteps, bpm, swing) {
  const song = songOf(defs, [{ id: 'kit', kind: 'drums', params: { 'kick.decay': 0.15, 'kit.decay': 0.5 } }]);
  if (bpm) song.bpm = bpm;
  if (swing) song.swing = swing;
  const pattern = createPattern('p1', 'Beat', lengthSteps);
  /** @type {Object<string, any>} */
  const notes = {};
  for (const s of steps) notes['n' + s] = { id: 'n' + s, start: s * 24, length: 6, pitch: 36, vel: 1 };
  pattern.parts.kit = { notes, rowSteps: {} };
  if (applyEdit(song, { op: 'patternAdd', pattern }, defs) === null) throw new Error('patternAdd refused');
  return song;
}

/**
 * Compares found onsets with expected sample positions.
 * @param {number[]} found
 * @param {number[]} want
 * @param {number} tol
 * @returns {{ok: boolean, worst: number, text: string}}
 */
function matchOnsets(found, want, tol) {
  let worst = 0;
  let ok = found.length === want.length;
  for (let i = 0; i < want.length; i++) {
    const f = found[i];
    if (f === undefined) { ok = false; continue; }
    worst = Math.max(worst, Math.abs(f - want[i]));
  }
  if (worst > tol) ok = false;
  return { ok, worst, text: 'found ' + found.length + ' of ' + want.length + ', worst ' + worst + ' samples off' + (found.length !== want.length ? ' (found at ' + found.slice(0, 8).join(', ') + ')' : '') };
}

/**
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkSequencer(engine, defs) {
  const g = 'Sequencer';
  status = 'Sequencer…';
  draw();
  const rate = 48000;
  const step = (60 / 120 / 4) * rate; // 6000 samples a step at 120 bpm
  const tol = 2;
  const play = (/** @type {'song'|'pattern'} */ mode, /** @type {number} */ from) => ({ time: 0, type: 'session', op: { op: 'play', mode, fromStep: from } });

  // Song mode: a placement of a 16-step pattern from step 0, kicks on every beat.
  const song1 = kickSong(defs, [0, 4, 8, 12], 16);
  applyEdit(song1, { op: 'placeAdd', placement: { id: 'pl1', patternId: 'p1', lane: 0, startStep: 0, lengthSteps: 32 } }, defs);
  const r1 = await engine.renderOffline(defs, song1, [play('song', 0)], 32 * step / rate);
  const want1 = [0, 4, 8, 12, 16, 20, 24, 28].map((s) => Math.round(s * step) + 1);
  const m1 = matchOnsets(onsets(r1, 2000), want1, tol);
  record(g, 'Song mode: notes start on the sample', m1.ok, m1.text);

  // Full swing: the second 16th of each pair is late by the most the data allows (a triplet feel).
  const late = defs.limits.swingMaxSteps;
  const song2 = kickSong(defs, [0, 1, 2, 3], 4, 120, 1);
  applyEdit(song2, { op: 'placeAdd', placement: { id: 'pl1', patternId: 'p1', lane: 0, startStep: 0, lengthSteps: 4 } }, defs);
  const r2 = await engine.renderOffline(defs, song2, [play('song', 0)], 4 * step / rate);
  const want2 = [0, 1 + late, 2, 3 + late].map((s) => Math.round(s * step) + 1);
  const m2 = matchOnsets(onsets(r2, 400), want2, tol);
  record(g, 'Swing moves every second 16th late (full swing, in the sound)', m2.ok, m2.text);

  // Pattern mode: a pick for step 16 waits for it.
  const song3 = kickSong(defs, [0, 4, 8, 12], 16);
  const r3 = await engine.renderOffline(defs, song3, [
    play('pattern', 0),
    { time: 0.1, type: 'session', op: { op: 'pick', patternId: 'p1', atStep: 16 } },
  ], 28 * step / rate);
  const m3 = matchOnsets(onsets(r3, 2000), [16, 20, 24].map((s) => Math.round(s * step) + 1), tol);
  record(g, 'Pattern mode: a pick waits for its step', m3.ok, m3.text);

  // Pattern mode: a pick for a step already gone joins in as if it had started then.
  const r4 = await engine.renderOffline(defs, kickSong(defs, [0, 4, 8, 12], 16), [
    play('pattern', 0),
    { time: 0.3, type: 'session', op: { op: 'pick', patternId: 'p1', atStep: 0 } },
  ], 14 * step / rate);
  const m4 = matchOnsets(onsets(r4, 2000), [4, 8, 12].map((s) => Math.round(s * step) + 1), tol);
  record(g, 'Pattern mode: a pick in the past joins in on the beat', m4.ok, m4.text);

  // Pattern mode: patternId '' is silence from its step.
  const r5 = await engine.renderOfflineDetailed(defs, kickSong(defs, [0, 4, 8, 12], 16), [
    play('pattern', 0),
    { time: 0, type: 'session', op: { op: 'pick', patternId: 'p1', atStep: 0 } },
    { time: 0.2, type: 'session', op: { op: 'pick', patternId: '', atStep: 8 } },
  ], 16 * step / rate);
  const m5 = matchOnsets(onsets(r5.buffer, 2000), [0, 4].map((s) => Math.round(s * step) + 1), tol);
  const lastMeter = r5.meters[r5.meters.length - 1];
  record(g, "Pattern mode: patternId '' is silence from its step", m5.ok && !!lastMeter && lastMeter.pattern === null, m5.text + ', meter pattern: ' + JSON.stringify(lastMeter ? lastMeter.pattern : '?'));

  // The meter: a waiting pattern shows on: false, a playing one on: true.
  const r6 = await engine.renderOfflineDetailed(defs, kickSong(defs, [0], 16), [
    play('pattern', 0),
    { time: 0.05, type: 'session', op: { op: 'pick', patternId: 'p1', atStep: 8 } },
  ], 12 * step / rate);
  const waiting = r6.meters.find((m) => m.step > 2 && m.step < 7);
  const going = r6.meters.find((m) => m.step > 9);
  record(g, 'Meter: the picked pattern, step, playing, mode', !!waiting && !!going && !!waiting.pattern && waiting.pattern.patternId === 'p1' && waiting.pattern.atStep === 8 && waiting.pattern.on === false
    && !!going.pattern && going.pattern.patternId === 'p1' && going.pattern.on === true && going.playing && going.mode === 'pattern',
    'waiting ' + JSON.stringify(waiting && waiting.pattern) + ', playing ' + JSON.stringify(going && going.pattern) + ', mode ' + (going ? going.mode : '?') + ', step ' + (going ? going.step.toFixed(2) : '?'));

  // Song mode loop: round between step 0 and 8.
  const song7 = kickSong(defs, [0, 4], 8);
  applyEdit(song7, { op: 'placeAdd', placement: { id: 'pl1', patternId: 'p1', lane: 0, startStep: 0, lengthSteps: 64 } }, defs);
  const r7 = await engine.renderOffline(defs, song7, [
    { time: 0, type: 'session', op: { op: 'loopSet', on: true, startStep: 0, endStep: 8 } },
    play('song', 0),
  ], 24 * step / rate);
  const m7 = matchOnsets(onsets(r7, 2000), [0, 4, 8, 12, 16, 20].map((s) => Math.round(s * step) + 1), tol);
  record(g, 'Song loop wraps on time', m7.ok, m7.text);

  // Edits while playing: a note added ahead is played, a removed one is not.
  const song8 = kickSong(defs, [0, 12], 16);
  applyEdit(song8, { op: 'placeAdd', placement: { id: 'pl1', patternId: 'p1', lane: 0, startStep: 0, lengthSteps: 16 } }, defs);
  const r8 = await engine.renderOffline(defs, song8, [
    play('song', 0),
    { time: 0.3, type: 'edit', edit: { op: 'noteAdd', patternId: 'p1', trackId: 'kit', note: { id: 'new', start: 8 * 24, length: 6, pitch: 36, vel: 1 } } },
    { time: 0.3, type: 'edit', edit: { op: 'noteRemove', patternId: 'p1', trackId: 'kit', noteId: 'n12' } },
  ], 16 * step / rate);
  const m8 = matchOnsets(onsets(r8, 2000), [0, 8].map((s) => Math.round(s * step) + 1), tol);
  record(g, 'Notes edited while playing are picked up', m8.ok, m8.text);

  // Tempo change while playing: 120 then 60 bpm from step 8.
  const song9 = kickSong(defs, [0, 4, 8, 12], 16);
  applyEdit(song9, { op: 'placeAdd', placement: { id: 'pl1', patternId: 'p1', lane: 0, startStep: 0, lengthSteps: 16 } }, defs);
  const r9 = await engine.renderOffline(defs, song9, [
    play('song', 0),
    { time: (7 * step) / rate, type: 'edit', edit: { op: 'songSet', key: 'bpm', value: 60 } },
  ], (8 * step + 8 * step * 2) / rate);
  const f9 = onsets(r9, 2000);
  const gapAfter = f9.length >= 4 ? f9[3] - f9[2] : 0;
  record(g, 'Tempo change while playing', f9.length === 4 && Math.abs(gapAfter - 8 * step) <= 128, 'gap after the change ' + gapAfter + ' samples (want ' + 8 * step + ')');

  // No stuck notes: long synth notes, then stop / pattern removed / note shortened / song replaced.
  /** @type {[string, (song: Song) => TimedEvent[]][]} */
  const cases = [
    ['stop', () => [{ time: 0.5, type: 'session', op: { op: 'stop' } }]],
    ['pattern removed', () => [{ time: 0.5, type: 'edit', edit: { op: 'patternRemove', patternId: 'lp' } }]],
    ['note shortened', () => [{ time: 0.5, type: 'edit', edit: { op: 'noteSet', patternId: 'lp', trackId: TRACK, noteId: 'long', changes: { length: 24 } } }]],
    ['track removed', () => [{ time: 0.5, type: 'edit', edit: { op: 'trackRemove', trackId: TRACK } }]],
    ['seek', () => [{ time: 0.5, type: 'session', op: { op: 'seek', step: 40 } }]],
  ];
  for (const [name, more] of cases) {
    const song = songOf(defs, [{ id: TRACK, kind: 'synth', params: { 'env1.release': 100 } }]);
    const pattern = createPattern('lp', 'Long', 32);
    pattern.parts[TRACK] = { notes: { long: { id: 'long', start: 0, length: 32 * 24, pitch: 60, vel: 0.8, chance: 1, repeat: 1 } }, rowSteps: {} };
    applyEdit(song, { op: 'patternAdd', pattern }, defs);
    applyEdit(song, { op: 'placeAdd', placement: { id: 'pl', patternId: 'lp', lane: 0, startStep: 0, lengthSteps: 32 } }, defs);
    const r = await engine.renderOfflineDetailed(defs, song, [play('song', 0), ...more(song)], 1.5);
    const end = rmsIn(r.buffer, 1.2, 1.5);
    const before = rmsIn(r.buffer, 0.3, 0.45);
    record(g, 'No stuck note: ' + name, before > 0.01 && end < 1e-5, 'playing ' + before.toFixed(3) + ', after ' + end.toExponential(1));
  }

  // Live notes still work while the sequencer plays.
  const songL = kickSong(defs, [0], 16);
  applyEdit(songL, { op: 'placeAdd', placement: { id: 'pl1', patternId: 'p1', lane: 0, startStep: 0, lengthSteps: 16 } }, defs);
  const rl = await engine.renderOffline(defs, songL, [play('song', 0), { time: 0.5, type: 'noteOn', trackId: 'kit', pitch: 37, vel: 1 }], 1);
  record(g, 'Live drum hits while playing', stats(rl, 0.5, 0.6).peak > 0.01, 'peak of the live hit ' + stats(rl, 0.5, 0.6).peak.toFixed(3));
}

/**
 * The sequencer features in the real sound (the sound thread, rendered silently into memory):
 * the numbers in checkSeqFeatures come from the sequencer alone, these from what it makes.
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkSeqSound(engine, defs) {
  const g = 'Sequencer features (sound)';
  const rate = 48000;
  const tol = 2;
  /** @type {TimedEvent} */
  const play = { time: 0, type: 'session', op: { op: 'play', mode: 'song', fromStep: 0 } };
  /** @type {(song: Song, id: string, steps: number) => void} */
  const place = (song, id, steps) => { if (applyEdit(song, { op: 'placeAdd', placement: { id: 'pl-' + id, patternId: id, lane: 0, startStep: 0, lengthSteps: steps } }, defs) === null) throw new Error('placeAdd refused'); };
  /** @type {(song: Song, edit: any) => void} */
  const must = (song, edit) => { if (applyEdit(song, edit, defs) === null) throw new Error('edit refused: ' + JSON.stringify(edit)); };

  // A roll: one kick with repeat 2 at 40 bpm (a step is 18000 samples, so the hits are 9000 apart).
  const slow = (60 / 40 / 4) * rate;
  const roll = kickSong(defs, [0, 2], 4, 40);
  must(roll, { op: 'noteSet', patternId: 'p1', trackId: 'kit', noteId: 'n0', changes: { repeat: 2 } });
  place(roll, 'p1', 4);
  const rr = await engine.renderOffline(defs, roll, [play], 4 * slow / rate);
  const mr = matchOnsets(onsets(rr, 400), [0, 0.5, 2].map((s) => Math.round(s * slow) + 1), tol);
  record(g, 'Repeat 2 on a drum hit: two hits half a step apart', mr.ok, mr.text);

  // A row length: the kick row loops every 3 steps inside an 8-step pattern.
  const step = (60 / 120 / 4) * rate;
  const rows = kickSong(defs, [0], 8);
  must(rows, { op: 'rowSet', patternId: 'p1', trackId: 'kit', pitch: 36, steps: 3 });
  place(rows, 'p1', 16);
  const rw = await engine.renderOffline(defs, rows, [play], 16 * step / rate);
  const mw = matchOnsets(onsets(rw, 2000), [0, 3, 6, 8, 11, 14].map((s) => Math.round(s * step) + 1), tol);
  record(g, 'Row length 3 in an 8-step pattern: hits on steps 0 3 6, then 8 11 14', mw.ok, mw.text);

  // Chance: the hits in the sound are the ones the roll says, and two renders are the same.
  const dice = kickSong(defs, [0], 1);
  must(dice, { op: 'noteSet', patternId: 'p1', trackId: 'kit', noteId: 'n0', changes: { chance: 0.5 } });
  place(dice, 'p1', 32);
  /** @type {number[]} */
  const wantSteps = [];
  for (let s = 0; s < 32; s++) if (chanceRoll('n0', s * 24) < 0.5) wantSteps.push(s);
  const d1 = await engine.renderOffline(defs, dice, [play], 32 * step / rate);
  const d2 = await engine.renderOffline(defs, JSON.parse(JSON.stringify(dice)), [play], 32 * step / rate);
  const md = matchOnsets(onsets(d1, 2000), wantSteps.map((s) => Math.round(s * step) + 1), tol);
  const diff = maxDifference(d1, d2);
  record(g, 'Chance 0.5: the hits in the sound are the ones the roll gives, and a second render is the same', md.ok && wantSteps.length > 4 && wantSteps.length < 28 && diff === 0,
    md.text + ' (' + wantSteps.length + ' of 32 steps), difference between two renders ' + diff);

  // WAV export with chance, repeat, swing and a row length: twice gives the same bytes.
  const mix = kickSong(defs, [0, 1, 2, 3, 5, 6], 8);
  must(mix, { op: 'songSet', key: 'swing', value: 0.7 });
  must(mix, { op: 'noteSet', patternId: 'p1', trackId: 'kit', noteId: 'n1', changes: { chance: 0.5 } });
  must(mix, { op: 'noteSet', patternId: 'p1', trackId: 'kit', noteId: 'n3', changes: { chance: 0.3, repeat: 3 } });
  must(mix, { op: 'noteAdd', patternId: 'p1', trackId: 'kit', note: { id: 'sn', start: 30, length: 6, pitch: 37, vel: 1, chance: 0.6 } });
  must(mix, { op: 'rowSet', patternId: 'p1', trackId: 'kit', pitch: 37, steps: 5 });
  place(mix, 'p1', 32);
  const w1 = new Uint8Array(await (await engine.renderWav(defs, mix, { sampleRate: 44100, bits: 16, tailSeconds: 0.5 })).arrayBuffer());
  const w2 = new Uint8Array(await (await engine.renderWav(defs, JSON.parse(JSON.stringify(mix)), { sampleRate: 44100, bits: 16, tailSeconds: 0.5 })).arrayBuffer());
  let differ = w1.length === w2.length ? 0 : -1;
  let loud = 0;
  if (differ === 0) for (let i = 44; i < w1.length; i++) { if (w1[i] !== w2[i]) differ++; if (w1[i] !== 0) loud++; }
  record(g, 'WAV export with swing, chance, repeat and a row length: two exports are the same, byte for byte', differ === 0 && loud > 1000, w1.length + ' bytes, ' + (differ < 0 ? 'different lengths' : differ + ' bytes differ'));

  // The same key twice in a row on a synth: the second note is held, not cut off as it starts.
  const twice = songOf(defs, [{ id: TRACK, kind: 'synth', params: { 'osc1.pos': 0, 'osc1.random': 0, 'env1.release': 30 } }]);
  const pat = createPattern('tw', 'Twice', 8);
  must(twice, { op: 'patternAdd', pattern: pat });
  must(twice, { op: 'noteAdd', patternId: 'tw', trackId: TRACK, note: { id: 'a', start: 0, length: 48, pitch: 60, vel: 0.8 } });
  must(twice, { op: 'noteAdd', patternId: 'tw', trackId: TRACK, note: { id: 'b', start: 48, length: 96, pitch: 60, vel: 0.8 } });
  place(twice, 'tw', 8);
  const tw = await engine.renderOffline(defs, twice, [play], 8 * step / rate);
  const first = rmsIn(tw, 0.5 * step / rate, 1.5 * step / rate);
  const second = rmsIn(tw, 4 * step / rate, 5.5 * step / rate);
  const after = rmsIn(tw, 7 * step / rate, 8 * step / rate);
  record(g, 'The same key twice in a row: the second note sounds for its whole length', first > 0.01 && second > first * 0.5 && after < first * 0.05,
    'first note ' + first.toFixed(4) + ', second note (steps 4 to 5.5) ' + second.toFixed(4) + ', after it ' + after.toExponential(1));

  // Old songs (format 3 or older) are not opened any more: a song written the format 1 way is
  // refused with the plain reason. The same music written the format 4 way (and saved without the
  // fields a song may leave out) sounds exactly like the same song made today.
  const today = kickSong(defs, [0, 3, 4, 6], 8);
  place(today, 'p1', 8);
  const oldRaw = JSON.parse(JSON.stringify(today));
  oldRaw.format = 1;
  delete oldRaw.patternOrder;
  delete oldRaw.markers;
  for (const id of Object.keys(oldRaw.tracks)) { delete oldRaw.tracks[id].swing; oldRaw.tracks[id].slots = ['p1']; }
  for (const pid of Object.keys(oldRaw.patterns)) {
    const old = oldRaw.patterns[pid];
    old.trackId = 'kit';
    old.notes = old.parts.kit.notes;
    delete old.parts;
    delete old.color;
    for (const nid of Object.keys(old.notes)) { delete old.notes[nid].chance; delete old.notes[nid].repeat; }
  }
  for (const id of Object.keys(oldRaw.placements)) { oldRaw.placements[id].trackId = 'kit'; delete oldRaw.placements[id].lane; }
  const refused = cleanSong(oldRaw, defs) === null && songRefusal(oldRaw) === 'old' && REFUSAL_TEXT.old.length > 10;
  // The format 4 song as a file may hold it: no swing share, no chance, no repeat, no row lengths, no block extras.
  const bare = JSON.parse(JSON.stringify(today));
  for (const id of Object.keys(bare.tracks)) delete bare.tracks[id].swing;
  for (const pid of Object.keys(bare.patterns)) {
    delete bare.patterns[pid].parts.kit.rowSteps;
    for (const nid of Object.keys(bare.patterns[pid].parts.kit.notes)) { delete bare.patterns[pid].parts.kit.notes[nid].chance; delete bare.patterns[pid].parts.kit.notes[nid].repeat; }
  }
  for (const id of Object.keys(bare.placements)) { delete bare.placements[id].offsetSteps; delete bare.placements[id].name; delete bare.placements[id].color; }
  const opened = cleanSong(bare, defs);
  if (opened === null) { record(g, 'An old-format song is refused, and the same music as a format 4 song sounds the same', false, 'the format 4 song was refused'); return; }
  const o1 = await engine.renderOffline(defs, today, [play], 8 * step / rate);
  const o2 = await engine.renderOffline(defs, opened, [play], 8 * step / rate);
  const mo = matchOnsets(onsets(o2, 2000), [0, 3, 4, 6].map((s) => Math.round(s * step) + 1), tol);
  record(g, 'An old-format song (format 1) is refused by cleanSong alone (the open paths convert it: group "convert"); the same music as a format 4 song opens and sounds the same: same hits, no difference in the sound',
    refused && mo.ok && maxDifference(o1, o2) === 0, 'the old file: ' + (refused ? 'refused ("' + REFUSAL_TEXT.old + '")' : 'NOT refused as old') + '; ' + mo.text + ', difference ' + maxDifference(o1, o2));
}

/**
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkWav(engine, defs) {
  const g = 'WAV export';
  status = 'WAV export…';
  draw();
  const song = kickSong(defs, [0, 4, 8, 12], 16);
  applyEdit(song, { op: 'placeAdd', placement: { id: 'pl1', patternId: 'p1', lane: 0, startStep: 0, lengthSteps: 16 } }, defs);
  for (const [rate, bits] of [[44100, 16], [48000, 24]]) {
    const blob = await engine.renderWav(defs, song, { sampleRate: rate, bits, tailSeconds: 1 });
    const buf = await blob.arrayBuffer();
    const v = new DataView(buf);
    const text = (/** @type {number} */ at) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
    const frames = Math.round((16 * 0.125 + 1) * rate);
    const bytes = bits / 8;
    const ok = text(0) === 'RIFF' && text(8) === 'WAVE' && text(12) === 'fmt ' && text(36) === 'data'
      && v.getUint32(4, true) === buf.byteLength - 8 && v.getUint16(20, true) === 1 && v.getUint16(22, true) === 2
      && v.getUint32(24, true) === rate && v.getUint16(34, true) === bits && v.getUint32(40, true) === frames * 2 * bytes
      && buf.byteLength === 44 + frames * 2 * bytes;
    let loud = 0;
    for (let i = 44; i + bytes <= buf.byteLength && i < 44 + rate * 2 * bytes; i += bytes) {
      const s = bits === 16 ? v.getInt16(i, true) : ((v.getUint8(i) | (v.getUint8(i + 1) << 8) | (v.getInt8(i + 2) << 16)));
      loud = Math.max(loud, Math.abs(s));
    }
    record(g, bits + ' bit, ' + rate + ' Hz: header and length right, has sound', ok && loud > 100, buf.byteLength + ' bytes, ' + frames + ' frames, loudest sample ' + loud);
  }
}

/**
 * A song with one synth track 'syn' (a patch given) and patterns: 'long' (one note held for 64
 * steps), 'short' (a 2-step note at the start of 16 steps) and 'eight' (an 8-step note at the start).
 * @param {Defs} defs
 * @param {Object<string, number>} params
 * @returns {Song}
 */
function heldSong(defs, params) {
  const song = songOf(defs, [{ id: 'syn', kind: 'synth', params: Object.assign({ 'osc1.pos': 0, 'osc1.random': 0, 'env1.release': 100 }, params) }]);
  const make = (/** @type {string} */ id, /** @type {number} */ len, /** @type {number} */ noteSteps, /** @type {number} */ pitch) => {
    const p = createPattern(id, id, len);
    p.parts.syn = { notes: { n: { id: 'n', start: 0, length: noteSteps * 24, pitch, vel: 0.8, chance: 1, repeat: 1 } }, rowSteps: {} };
    applyEdit(song, { op: 'patternAdd', pattern: p }, defs);
  };
  make('long', 64, 64, 60);
  make('short', 16, 2, 67);
  make('eight', 16, 8, 64);
  return song;
}

/**
 * Stuck notes, whole sessions, seek while a pattern plays, late picks, batches and the panic.
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkSessionFixes(engine, defs) {
  const g = 'Session and notes';
  status = 'Session and notes…';
  draw();
  const stepS = 0.125; // seconds per step at 120 bpm
  const playPattern = { time: 0, type: 'session', op: { op: 'play', mode: 'pattern', fromStep: 0 } };
  /** @param {string} pid @param {number} at @param {number} time @returns {TimedEvent} */
  const pick = (pid, at, time) => ({ time, type: 'session', op: { op: 'pick', patternId: pid, atStep: at } });
  const modes = /** @type {[number, string][]} */ ([[0, 'poly'], [1, 'mono'], [2, 'legato']]);

  for (const [mode, name] of modes) {
    // A pick whose step has already passed, while a long note is held: the long note must end.
    const r1 = await engine.renderOfflineDetailed(defs, heldSong(defs, { 'voice.mode': mode }),
      [playPattern, pick('long', 0, 0), pick('short', 4, 8 * stepS)], 3.4);
    const gap = rmsIn(r1.buffer, 1.3, 2.4);
    const after = rmsIn(r1.buffer, 3.0, 3.4);
    record(g, name + ': a late pick ends the held note (and it does not come back)', gap < 1e-5 && after < 1e-5 && rmsIn(r1.buffer, 0.2, 0.9) > 0.005,
      'held ' + rmsIn(r1.buffer, 0.2, 0.9).toFixed(3) + ', after the pick ' + gap.toExponential(1) + ', after the next note ' + after.toExponential(1));
    // A '' pick with its step already passed: the sound stops at once.
    const r2 = await engine.renderOfflineDetailed(defs, heldSong(defs, { 'voice.mode': mode }),
      [playPattern, pick('long', 0, 0), pick('', 4, 8 * stepS)], 2);
    const stopped = rmsIn(r2.buffer, 1.3, 2);
    const last = r2.meters[r2.meters.length - 1];
    record(g, name + ": a late '' pick stops the pattern", stopped < 1e-5 && last && last.voices === 0, 'after ' + stopped.toExponential(1) + ', voices at the end ' + (last ? last.voices : '?'));
    // Stop while notes are held, then nothing is left.
    const r3 = await engine.renderOfflineDetailed(defs, heldSong(defs, { 'voice.mode': mode }),
      [playPattern, pick('long', 0, 0), { time: 0.8, type: 'session', op: { op: 'stop' } }], 1.6);
    const l3 = r3.meters[r3.meters.length - 1];
    record(g, name + ': after stop nothing is held', rmsIn(r3.buffer, 1.1, 1.6) < 1e-5 && l3 && l3.voices === 0, 'after ' + rmsIn(r3.buffer, 1.1, 1.6).toExponential(1) + ', voices ' + (l3 ? l3.voices : '?'));
  }

  // The general guard: a run of session ops, then stop. Afterwards no voice may still sound.
  for (const [mode, name] of modes) {
    const ops = [
      playPattern, pick('long', 0, 0), pick('eight', 0, 0.3), pick('long', 2, 0.45), pick('short', 4, 0.6),
      { time: 0.7, type: 'session', op: { op: 'seek', step: 30 } },
      { time: 0.8, type: 'sessionAll', session: { playing: true, mode: 'song', fromStep: 0, patternId: '', patternAt: 0, loop: { on: true, startStep: 0, endStep: 8 } }, position: 3 },
      { time: 1.0, type: 'session', op: { op: 'play', mode: 'pattern', fromStep: 0 } }, pick('long', 0, 1.05), pick('', 0, 1.2),
      pick('eight', 0, 1.3), { time: 1.5, type: 'session', op: { op: 'stop' } },
    ];
    const song = heldSong(defs, { 'voice.mode': mode });
    applyEdit(song, { op: 'placeAdd', placement: { id: 'pl', patternId: 'long', lane: 0, startStep: 0, lengthSteps: 64 } }, defs);
    const r = await engine.renderOfflineDetailed(defs, song, /** @type {TimedEvent[]} */ (ops), 2.3);
    const l = r.meters[r.meters.length - 1];
    record(g, name + ': after any run of session ops and a stop, no voice is left sounding', rmsIn(r.buffer, 1.9, 2.3) < 1e-5 && l && l.voices === 0,
      'after ' + rmsIn(r.buffer, 1.9, 2.3).toExponential(1) + ', voices ' + (l ? l.voices : '?'));
  }

  // replaceSession: playing in song mode from position 8 (kicks every 4 steps).
  const rate = 48000;
  const step = 6000;
  const kicks = () => {
    const s = kickSong(defs, [0, 4, 8, 12], 16);
    applyEdit(s, { op: 'placeAdd', placement: { id: 'pl1', patternId: 'p1', lane: 0, startStep: 0, lengthSteps: 32 } }, defs);
    return s;
  };
  const whole = { playing: true, mode: 'song', fromStep: 0, patternId: '', patternAt: 0, loop: { on: false, startStep: 0, endStep: 64 } };
  const ra = await engine.renderOffline(defs, kicks(), [{ time: 0, type: 'sessionAll', session: whole, position: 8 }], 10 * step / rate);
  const ma = matchOnsets(onsets(ra, 2000), [1, 4 * step + 1, 8 * step + 1], 2);
  record(g, 'replaceSession plays from the position given', ma.ok, ma.text);
  // The same session again while it plays, with the position it is at: nothing changes at all.
  const plain = await engine.renderOffline(defs, kicks(), [{ time: 0, type: 'session', op: { op: 'play', mode: 'song', fromStep: 0 } }], 12 * step / rate);
  const again = await engine.renderOffline(defs, kicks(), [
    { time: 0, type: 'session', op: { op: 'play', mode: 'song', fromStep: 0 } },
    { time: 4 * stepS, type: 'sessionAll', session: whole, position: 4 },
  ], 12 * step / rate);
  const diff = maxDifference(plain, again);
  record(g, 'replaceSession with nothing new does not glitch', diff === 0, 'biggest difference ' + diff);
  // Starting the sound thread into a playing pattern at a position (what start() does for a late joiner).
  const patSong = kickSong(defs, [0, 4, 8, 12], 16);
  const rb = await engine.renderOffline(defs, patSong, [], 10 * step / rate, undefined, {
    session: { playing: true, mode: 'pattern', fromStep: 0, patternId: 'p1', patternAt: 0, loop: whole.loop }, position: 6,
  });
  const mb = matchOnsets(onsets(rb, 2000), [2 * step + 1, 6 * step + 1], 2);
  record(g, 'Starting into a playing room begins at the position given', mb.ok, mb.text);
  // start() adds the time starting up took: here 1 s at 120 bpm = 8 steps.
  const probe = new Engine({ muted: true, volume: 0 });
  probe.session = { playing: true, mode: 'pattern', fromStep: 0, patternId: '', patternAt: 0, loop: whole.loop };
  probe.startPosition = { position: 10, at: performance.now() - 1000 };
  const p = /** @type {number} */ (probe.positionNow(/** @type {any} */ ({ bpm: 120 })));
  record(g, 'start() adds the start-up time to the position', Math.abs(p - 18) < 0.2, 'position 10 given 1 s ago at 120 bpm: ' + p.toFixed(2) + ' (want 18)');

  // Seek while a pattern plays: the pattern keeps its time.
  const patKicks = () => {
    const s = kickSong(defs, [0, 4, 8, 12], 16);
    return s;
  };
  const kitPick = { time: 0, type: 'session', op: { op: 'pick', patternId: 'p1', atStep: 0 } };
  const noSeek = await engine.renderOffline(defs, patKicks(), [playPattern, kitPick], 16 * step / rate);
  const seekRes = await engine.renderOfflineDetailed(defs, patKicks(), [playPattern, kitPick, { time: 0.3, type: 'session', op: { op: 'seek', step: 40 } }], 16 * step / rate);
  const seekDiff = maxDifference(noSeek, seekRes.buffer);
  const lastSeek = seekRes.meters[seekRes.meters.length - 1];
  record(g, 'A seek while a pattern plays does not move the pattern', seekDiff === 0 && lastSeek && lastSeek.step > 10, 'biggest difference ' + seekDiff + ', step at the end ' + (lastSeek ? lastSeek.step.toFixed(1) : '?'));

  // Picks a little late: the same pattern again changes nothing; another pattern joins without a double.
  const kitAt = (/** @type {string} */ pid, /** @type {number} */ at, /** @type {number} */ time) => ({ time, type: 'session', op: { op: 'pick', patternId: pid, atStep: at } });
  const same = await engine.renderOffline(defs, patKicks(), [playPattern, kitPick, kitAt('p1', 8, 8.2 * stepS)], 16 * step / rate);
  record(g, 'The same pattern picked 0.2 steps late changes nothing', maxDifference(noSeek, same) === 0, 'biggest difference ' + maxDifference(noSeek, same));
  const two = kickSong(defs, [0, 4, 8, 12], 16);
  const other = createPattern('p2', 'Other', 16);
  other.parts.kit = { notes: { a: { id: 'a', start: 0, length: 6, pitch: 36, vel: 1, chance: 1, repeat: 1 }, b: { id: 'b', start: 2 * 24, length: 6, pitch: 36, vel: 1, chance: 1, repeat: 1 } }, rowSteps: {} };
  applyEdit(two, { op: 'patternAdd', pattern: other }, defs);
  const late = await engine.renderOffline(defs, two, [playPattern, kitPick, kitAt('p2', 8, 9.5 * stepS)], 20 * step / rate);
  const ml = matchOnsets(onsets(late, 2000), [0, 4, 8, 10].map((s) => s * step + 1), 2);
  record(g, 'Another pattern picked 1.5 steps late joins on its grid (no cut, no double)', ml.ok, ml.text);
  // A long note in a pattern picked late starts once, late, and keeps going.
  const lateLong = await engine.renderOfflineDetailed(defs, heldSong(defs, {}), [playPattern, pick('eight', 8, 9.5 * stepS)], 15 * stepS);
  const lo = onsets(lateLong.buffer, 2000, 1e-4);
  const joinAt = lo[0] / rate / stepS;
  record(g, 'A long note in a pattern picked late starts once, at the pick', lo.length === 1 && joinAt >= 9.4 && joinAt <= 9.7 && rmsIn(lateLong.buffer, 13 * stepS, 15 * stepS) > 0.005,
    lo.length + ' start(s), at step ' + (lo.length ? joinAt.toFixed(2) : '-'));

  // Batches: note-only batches are picked up; a batch with a knob change applies it.
  const bs = heldSong(defs, {});
  const batchNotes = { op: 'batch', edits: [{ op: 'noteSet', patternId: 'short', trackId: 'syn', noteId: 'n', changes: { start: 4 * 24 } }, { op: 'noteAdd', patternId: 'short', trackId: 'syn', note: { id: 'm', start: 8 * 24, length: 24, pitch: 72, vel: 0.8 } }] };
  const rbn = await engine.renderOffline(defs, bs, [playPattern, { time: 0, type: 'edit', edit: batchNotes }, pick('short', 0, 0.02)], 12 * stepS);
  const ob = onsets(rbn, 1500, 1e-4).map((x) => Math.round(x / rate / stepS));
  record(g, 'A batch of note edits is picked up while playing', JSON.stringify(ob) === JSON.stringify([4, 8]), 'notes started at steps ' + ob.join(', '));
  const bk = heldSong(defs, {});
  const batchKnob = { op: 'batch', edits: [{ op: 'noteAdd', patternId: 'short', trackId: 'syn', note: { id: 'm', start: 4 * 24, length: 24, pitch: 72, vel: 0.8 } }, { op: 'paramSet', trackId: 'syn', param: 'osc1.level', value: 0.1 }] };
  const loud = await engine.renderOffline(defs, heldSong(defs, {}), [playPattern, pick('long', 0, 0)], 1);
  const soft = await engine.renderOffline(defs, bk, [playPattern, pick('long', 0, 0), { time: 0.1, type: 'edit', edit: batchKnob }], 1);
  record(g, 'A batch with a knob change applies the knob', rmsIn(soft, 0.6, 0.9) < rmsIn(loud, 0.6, 0.9) * 0.3, 'level ' + rmsIn(loud, 0.6, 0.9).toFixed(3) + ' -> ' + rmsIn(soft, 0.6, 0.9).toFixed(3));

  // The panic: sequenced, live and drum notes all stop, and mono key lists are cleared.
  const ps = heldSong(defs, { 'voice.mode': 1 });
  applyEdit(ps, { op: 'trackAdd', track: createTrack(defs, 'drums', 'kit', 'Kit', 1) }, defs);
  const pan = await engine.renderOfflineDetailed(defs, ps, [
    playPattern, pick('long', 0, 0),
    { time: 0.2, type: 'noteOn', trackId: 'syn', pitch: 64, vel: 0.8 },
    { time: 0.25, type: 'noteOn', trackId: 'kit', pitch: 36 + 9, vel: 1 },
    { time: 0.4, type: 'allOff' },
    { time: 0.8, type: 'noteOn', trackId: 'syn', pitch: 67, vel: 0.8 },
    { time: 1.0, type: 'noteOff', trackId: 'syn', pitch: 67 },
  ], 1.6);
  const quietAfterPanic = rmsIn(pan.buffer, 0.45, 0.75);
  const quietAtEnd = rmsIn(pan.buffer, 1.3, 1.6);
  record(g, 'allNotesOff silences sequenced, live and drum notes and clears held keys', quietAfterPanic < 1e-5 && quietAtEnd < 1e-5,
    'after the panic ' + quietAfterPanic.toExponential(1) + ', after the next note ' + quietAtEnd.toExponential(1));
}

/** The aliasing floors the check holds the engine to (dB of unwanted against wanted; lower is cleaner). */
const ALIAS_FLOORS = {
  tables: -70,
  warps: { Off: -80, Sync: -36, Bend: -45, Squeeze: -50, Mirror: -45, Fold: -44, FM: -30 },
  fmFromSine: -75,
  unison16: -80,
  unison16Sync: -55,
  distortion: { Soft: -78, Hard: -50, Fold: -44, Tube: -75 },
  glide: -70,
};

/**
 * Guards for the quality pass: loudness, aliasing, clicks, DC and the defaults.
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<void>}
 */
async function checkQuality(engine, defs) {
  const T = QA.TARGETS;
  let g = 'Loudness';
  status = 'Loudness…';
  draw();
  for (const p of defs.presets.synth) {
    if (p.genre) continue;   // item 81: the preset packs have their own group (packcheck.js), the same rule
    const m = await QA.presetLoudness(engine, defs, p);
    const target = /** @type {any} */ (T)[p.tag];
    record(g, p.name + ' (' + p.tag + ') near ' + target + ' LUFS', Math.abs(m.single - target) <= T.window && m.peak < -1,
      'single note ' + m.single.toFixed(1) + ', chord ' + m.chord.toFixed(1) + ' LUFS, chord peak ' + m.peak.toFixed(1) + ' dBFS');
  }
  for (const k of defs.presets.drums) {
    const m = await QA.kitLoudness(engine, defs, k);
    record(g, k.name + ': kick near ' + T.kick + ' LUFS, beat peak under ' + (T.kitPeak + 0.5) + ' dBFS', Math.abs(m.kick - T.kick) <= T.window && m.peak <= T.kitPeak + 0.5,
      'kick ' + m.kick.toFixed(1) + ' LUFS, beat ' + m.beat.toFixed(1) + ' LUFS, peak ' + m.peak.toFixed(1) + ' dBFS');
  }
  status = 'A busy 8-track song…';
  draw();
  const eight = await QA.eightTracks(engine, defs);
  record(g, 'A busy 8-track song does not live on the safety limiter', eight.limitedShare <= 0.1 && eight.deepestDb >= -4,
    eight.loud.toFixed(1) + ' LUFS, peak ' + eight.peak.toFixed(1) + ' dBFS, limiter working ' + (eight.limitedShare * 100).toFixed(0) + '% of the time, deepest ' + eight.deepestDb.toFixed(1) + ' dB');

  g = 'Aliasing';
  status = 'Aliasing…';
  draw();
  const a = await QA.aliasBattery(engine, defs, true);
  const worstTable = Math.max(...Object.values(a.tables).map((x) => Math.max(...x)));
  record(g, 'Every wavetable at C6 and C7 below ' + ALIAS_FLOORS.tables + ' dB', worstTable <= ALIAS_FLOORS.tables, 'worst ' + worstTable.toFixed(1) + ' dB');
  for (const w of Object.keys(ALIAS_FLOORS.warps)) {
    const v = Math.max(...a.warps[w]);
    const floor = /** @type {any} */ (ALIAS_FLOORS.warps)[w];
    record(g, 'Warp ' + w + ' at 80% (C5 and C6) below ' + floor + ' dB', v <= floor, 'C5 ' + a.warps[w][0].toFixed(1) + ', C6 ' + a.warps[w][1].toFixed(1) + ' dB');
  }
  record(g, 'FM from a sine below ' + ALIAS_FLOORS.fmFromSine + ' dB', a.fmFromSine <= ALIAS_FLOORS.fmFromSine, a.fmFromSine.toFixed(1) + ' dB');
  record(g, 'Unison 16 below ' + ALIAS_FLOORS.unison16 + ' dB', a.unison16 <= ALIAS_FLOORS.unison16, a.unison16.toFixed(1) + ' dB');
  record(g, 'Unison 16 with Sync below ' + ALIAS_FLOORS.unison16Sync + ' dB', a.unison16Sync <= ALIAS_FLOORS.unison16Sync, a.unison16Sync.toFixed(1) + ' dB');
  for (const m of Object.keys(ALIAS_FLOORS.distortion)) {
    const floor = /** @type {any} */ (ALIAS_FLOORS.distortion)[m];
    record(g, 'Distortion ' + m + ' (drive 80%) below ' + floor + ' dB', a.distortion[m] <= floor, a.distortion[m].toFixed(1) + ' dB');
  }
  const glide = Math.max(a.glideSaw, a.glideSquare);
  record(g, 'A slow glide over 3 octaves below ' + ALIAS_FLOORS.glide + ' dB', glide <= ALIAS_FLOORS.glide, 'saw ' + a.glideSaw.toFixed(1) + ', square ' + a.glideSquare.toFixed(1) + ' dB');

  g = 'Clicks and DC';
  status = 'Clicks and DC…';
  draw();
  /** @type {string[]} */
  const clicky = [];
  let worstStart = 0, worstEnd = 0;
  for (const p of defs.presets.synth) {
    if (p.genre) continue;   // item 81: see packcheck.js
    const c = await QA.presetClicks(engine, defs, p);
    worstStart = Math.max(worstStart, c.start);
    worstEnd = Math.max(worstEnd, c.end);
    if (c.start > 1.6 || c.end > 1.2) clicky.push(p.name + ' ' + c.start.toFixed(2) + '/' + c.end.toFixed(2));
  }
  record(g, 'No click at note start or end on any preset (attack 0, release 1 ms)', clicky.length === 0,
    'worst start ' + worstStart.toFixed(2) + ' (allowed 1.6), worst end ' + worstEnd.toFixed(2) + ' (allowed 1.2) times the sound\'s own steepest step' + (clicky.length ? '; ' + clicky.join(', ') : ''));
  const dc = await QA.dcBattery(engine, defs);
  for (const k of Object.keys(dc)) record(g, 'No DC after ' + k, dc[k] < 0.02, (dc[k] * 100).toFixed(2) + '% of the sound\'s RMS');

  g = 'Defaults';
  const sp = defs.synth.byId;
  record(g, 'The synth param defaults (what every preset builds on) are filtered, not a raw buzz (a new synth track starts from Init, item 72)', sp['filter1.on'].default === 1 && sp['filter1.cutoff'].default <= 6000 && sp['osc1.unison'].default === 1,
    'filter 1 on at ' + sp['filter1.cutoff'].default + ' Hz, envelope ' + sp['env1.attack'].default + '/' + sp['env1.decay'].default + '/' + sp['env1.sustain'].default + '/' + sp['env1.release'].default);
  const initKit = defs.presets.drums.find((k) => k.id === 'kit-init');
  record(g, 'A new drum track gets the balanced default kit', !!initKit && Object.keys(initKit.params).length === 0, 'Init Kit is the defaults (checked for loudness above)');
  /** @type {string[]} */
  const firsts = [];
  for (const tag of ['bass', 'lead', 'keys', 'pad', 'pluck', 'fx']) {
    const first = defs.presets.synth.find((p) => p.tag === tag);
    firsts.push(tag + ': ' + (first ? first.name : 'none'));
  }
  record(g, 'Every tag starts with a real sound (not Init)', defs.presets.synth.filter((p) => p.tag === 'keys')[0].id !== 'init' && firsts.every((f) => !f.endsWith('none')), firsts.join(', '));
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
    const say = (/** @type {string} */ text) => { status = text; draw(); };
    if (want('data')) checkData(data.raw, defs);
    if (want('prints')) {
      say('Same sound as before…');
      await checkSoundprints(record, data);
    }
    if (want('synth')) {
      say('Synth and drum round…');
      /** @type {any} */ (window).GAME.debug.engineCheck.costs = checkSynthRound(record, data).costs;
    }
    if (want('tables')) {
      say('Wavetables…');
      await checkTables(engine, data.raw);
    }
    if (want('presets')) await checkPresets(engine, defs);
    // Item 81: the preset packs by style (data/presetPacks/). Their demos for the ear: tools/preset-demos.html.
    if (want('packs')) await checkPacks(engine, data, record, say);
    if (want('edits')) await checkEdits(engine, defs);
    if (want('voices')) await checkVoices(engine, defs);
    if (want('mono')) await checkMono(engine, defs);
    if (want('edges')) await checkExtremes(engine, defs);
    if (want('mods')) await checkMoreMods(engine, defs);
    if (want('effects')) await checkEffects(engine, defs);
    if (want('pump')) await checkPump(engine, defs);
    if (want('newfx')) {
      say('Effects of item 62…');
      /** @type {any} */ (window).GAME.debug.engineCheck.newFxCosts = await checkNewEffects(engine, data, record);
    }
    if (want('fx118')) {
      say('Effects, item 118…');
      /** @type {any} */ (window).GAME.debug.engineCheck.fx118Costs = await checkItem118(engine, data, record);
    }
    if (want('fx118b')) {
      say('Effects, item 118b…');
      await checkItem118b(engine, data, record);
    }
    if (want('squash')) {
      say('Band Squash (item 71)…');
      /** @type {any} */ (window).GAME.debug.engineCheck.squashCost = await checkSquash(engine, data, record);
    }
    if (want('mix') || want('old')) await checkMixRound(engine, defs, record, say, !want('mix'));
    if (want('mixer')) {
      const prints = await checkMixerTracks(engine, defs, record, say);
      // The text for mixtracks.recorded.json, for re-recording on purpose.
      /** @type {any} */ (window).GAME.debug.engineCheck.mixPrints = () => JSON.stringify({
        about: 'Fingerprints of the mixer-track renders of tools/enginecheck/mixtracks.js, recorded with the engine of stage 2a (song format 5). Re-record only on purpose.',
        prints,
      });
    }
    if (want('routes')) await checkRoutes(engine, defs, record, say);
    if (want('notes')) await checkNoteValues(engine, defs, record, say);
    if (want('auto')) await checkAutomation(engine, defs, record, say);
    // Item 69: the arpeggiator. Its WAVs for the ear: GAME.debug.engineCheck.arpDemos() (by hand).
    /** @type {any} */ (window).GAME.debug.engineCheck.arpDemos = () => renderArpDemos(engine, data);
    if (want('arp')) await checkArp(engine, data, record, say);
    // Batch 5b (song format 13): drawn velocity and note curves, Key track, Pos spread.
    if (want('curves')) await checkCurves(engine, data, record, say);
    // Item 134 (song format 19): envelope and LFO settings, straight on a synth track in the page.
    if (want('item134')) {
      say('Envelopes and LFOs (item 134)…');
      checkItem134(record, data);
    }
    // Batch 4 (song format 14): a muted playlist lane.
    if (want('lanes')) await checkLanes(engine, defs, record, say);
    // Batch 6: Export WAV, each mixer track as its own file.
    if (want('stems')) await checkStems(engine, defs, record, say);
    if (want('live')) {
      say('Record, MIDI keyboard, metronome…');
      await checkLive(engine, data, record);
    }
    if (want('drums')) {
      await checkDrums(engine, defs);
      say('Drum types of item 61…');
      const prints = await checkDrumTypes(record, data);
      // The text for drumprint.recorded.json, for re-recording on purpose.
      /** @type {any} */ (window).GAME.debug.engineCheck.drumPrints = () => JSON.stringify(Object.assign({
        about: 'Fingerprints of the drum types and kits of item 61 (tools/enginecheck/drumtypecheck.js), recorded with the engine that added them. Re-record only on purpose.',
      }, prints));
    }
    // Item 145: the layered drum voice and the audition page's candidates (also ?only=drumlayers).
    if (want('drums') || want('drumlayers')) {
      say('Layered drums of item 145…');
      /** @type {any} */ (window).GAME.debug.engineCheck.drumLayerCosts = await checkDrumLayers(record, data);
    }
    if (want('sampler')) {
      say('Sampler and sound bank…');
      const got = await checkSampler(record, data, engine);
      // The text for samplerprint.recorded.json, for re-recording on purpose.
      /** @type {any} */ (window).GAME.debug.engineCheck.samplerPrints = () => JSON.stringify({
        about: 'Fingerprints of the sampler renders of tools/enginecheck/samplercheck.js, recorded with the engine of stage 3a (song format 6). Re-record only on purpose.',
        prints: got.prints,
        chain: got.chain,
      });
    }
    // Item 123: the recorded sounds of the Acoustic kit.
    if (want('sampler') || want('kitsamples')) {
      say('Acoustic kit…');
      await checkKitSamples(record, data, engine);
    }
    if (want('sampler') || want('files')) {
      say('Loaded sounds…');
      await checkFileSounds(record, data, engine);
    }
    if (want('seq')) await checkSequencer(engine, defs);
    if (want('seq') || want('seqfast')) {
      say('Sequencer features…');
      checkSeqFeatures(record, defs);
    }
    if (want('seq')) await checkSeqSound(engine, defs);
    if (want('seq') || want('shared')) {
      say('Shared patterns and lanes…');
      await checkSharedSound(engine, defs, record);
    }
    if (want('convert')) await checkConvertedSound(engine, defs, record, say);
    if (want('wav')) await checkWav(engine, defs);
    if (want('session')) await checkSessionFixes(engine, defs);
    if (want('quality')) await checkQuality(engine, defs);
    status = (ONLY.length ? 'Only ' + ONLY.join(', ') + ': done in ' : 'Done in ') + ((performance.now() - t0) / 1000).toFixed(1) + ' s.';
  } catch (err) {
    record('Run', 'The check ran to the end', false, err instanceof Error ? err.message + ' ' + (err.stack || '') : String(err));
    status = 'Stopped by an error.';
  }
  done = true;
  draw();
}

run();
