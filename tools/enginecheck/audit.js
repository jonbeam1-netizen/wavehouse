// The quality audit: renders (silent) and measures loudness, aliasing, clicks, DC and preset
// sanity. Used by the engine check (as guards) and run by hand for the full numbers.
import { createSong, createTrack, createPattern, createEffect } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { loudness, peakDb, spectrum, aliasRatio, maxJump, dcOffset, shareAbove } from './measure.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../engine/engine.js').Engine} Engine */

export const RATE = 48000;
const T = 't';

/**
 * A song with one track carrying a preset (synth or drums).
 * @param {Defs} defs
 * @param {'synth'|'drums'} kind
 * @param {any} preset   {params, mods?, lfos?}
 * @param {Object<string, number>} [over]   params set on top
 * @returns {any}
 */
export function presetSong(defs, kind, preset, over) {
  const song = createSong(defs);
  applyEdit(song, { op: 'trackAdd', track: createTrack(defs, kind, T, 'x', 0) }, defs);
  const params = Object.assign({}, preset.params || {}, over || {});
  // Item 123: a kit brings its pad sounds (the Acoustic Kit's recorded drums); one without, as before.
  const edit = kind === 'synth' ? { op: 'patchLoad', trackId: T, params, mods: preset.mods || [], lfos: preset.lfos }
    : kind === 'drums' && preset.padSounds ? { op: 'patchLoad', trackId: T, params, padSounds: preset.padSounds } : { op: 'patchLoad', trackId: T, params };
  if (applyEdit(song, edit, defs) === null) throw new Error('patchLoad refused');
  return song;
}

/**
 * Notes on the test track.
 * @param {number[]} pitches
 * @param {number} on
 * @param {number} off
 * @param {number} vel
 * @returns {any[]}
 */
export function notes(pitches, on, off, vel) {
  const out = [];
  for (const p of pitches) {
    out.push({ time: on, type: 'noteOn', trackId: T, pitch: p, vel });
    out.push({ time: off, type: 'noteOff', trackId: T, pitch: p });
  }
  return out;
}

/**
 * The value a param of a preset has (its own, else the default).
 * @param {Defs} defs
 * @param {any} preset
 * @param {string} id
 * @returns {number}
 */
export function valueOf(defs, preset, id) {
  return preset.params[id] !== undefined ? preset.params[id] : defs.synth.byId[id].default;
}

/**
 * Loudness of one synth preset: a single note and a 3-note chord at velocity 0.8, measured over
 * the last 0.6 s of a hold that is long enough for the attack to finish.
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {any} preset
 * @returns {Promise<{single: number, chord: number, peak: number}>}
 */
export async function presetLoudness(engine, defs, preset) {
  const bass = preset.tag === 'bass';
  const attack = valueOf(defs, preset, 'env1.attack') / 1000;
  const hold = Math.max(1, attack + 0.8);
  const from = hold - 0.6;
  // Plucks, keys and bells fade while held: measure them from the start of the note instead.
  const decays = valueOf(defs, preset, 'env1.sustain') < 0.3;
  const a = decays ? 0.01 : from;
  const b = decays ? 0.3 : hold;
  const one = await engine.renderOffline(defs, presetSong(defs, 'synth', preset), notes([bass ? 36 : 60], 0, hold, 0.8), hold + 0.05);
  const three = await engine.renderOffline(defs, presetSong(defs, 'synth', preset), notes(bass ? [36, 43, 48] : [57, 60, 64], 0, hold, 0.8), hold + 0.05);
  return { single: loudness(one, a, b), chord: loudness(three, a, b), peak: peakDb(three) };
}

/**
 * The loudness each kind of preset aims for (single note, velocity 0.8, LUFS), and the window the
 * engine check allows around it. Kits aim their kick at kick (so a kick and a bass sit together),
 * and a one-bar beat must peak below kitPeak dBFS.
 */
export const TARGETS = { bass: -22, lead: -22.5, keys: -23, pluck: -23, pad: -24, fx: -24, kick: -22.5, kitPeak: -5.5, window: 2 };

/**
 * A standard one-bar beat for a kit, at 120 bpm: kick on 1 and 3, snare on 2 and 4, closed hats
 * on every 8th, an open hat on the last 8th.
 * @param {Defs} defs
 * @param {any} kit
 * @returns {any}
 */
export function beatSong(defs, kit) {
  const song = presetSong(defs, 'drums', kit);
  const pads = defs.drums.pads.map((p) => p.id);
  const pitch = (/** @type {string} */ id) => 36 + pads.indexOf(id);
  const p = createPattern('beat', 'Beat', 16);
  /** @type {Object<string, any>} */
  const beat = {};
  let k = 0;
  const add = (/** @type {number} */ step, /** @type {string} */ pad, /** @type {number} */ vel) => { beat['n' + k] = { id: 'n' + k, start: step * 24, length: 12, pitch: pitch(pad), vel }; k++; };
  add(0, 'kick', 0.9); add(8, 'kick', 0.9); add(4, 'snare', 0.85); add(12, 'snare', 0.85);
  for (let s = 0; s < 14; s += 2) add(s, 'hatClosed', 0.6);
  add(14, 'hatOpen', 0.6);
  p.parts[T] = { notes: beat, rowSteps: {} };
  if (applyEdit(song, { op: 'patternAdd', pattern: p }, defs) === null) throw new Error('patternAdd refused');
  if (applyEdit(song, { op: 'placeAdd', placement: { id: 'pl', patternId: 'beat', lane: 0, startStep: 0, lengthSteps: 16 } }, defs) === null) throw new Error('placeAdd refused');
  return song;
}

/**
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {any} kit
 * @returns {Promise<{beat: number, peak: number, kick: number}>}
 */
export async function kitLoudness(engine, defs, kit) {
  const r = await engine.renderOffline(defs, beatSong(defs, kit), [{ time: 0, type: 'session', op: { op: 'play', mode: 'song', fromStep: 0 } }], 2.2);
  const kick = await engine.renderOffline(defs, presetSong(defs, 'drums', kit), [{ time: 0, type: 'noteOn', trackId: T, pitch: 36, vel: 0.9 }], 0.6);
  return { beat: loudness(r, 0, 2), peak: peakDb(r), kick: loudness(kick, 0, 0.3) };
}

/**
 * Aliasing of one steady note: dB of the energy between overtones against the overtones.
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {Object<string, number>} params
 * @param {number} pitch
 * @param {number} [spreadCents]  unison spread either side (widens each overtone's band)
 * @param {any[]} [effects]
 * @returns {Promise<number>}
 */
export async function aliasOf(engine, defs, params, pitch, spreadCents, effects) {
  const base = { 'osc1.random': 0, 'env1.attack': 1, 'env1.sustain': 1, 'env1.release': 20, 'voice.level': 0.5 };
  const song = presetSong(defs, 'synth', { params: Object.assign(base, params) });
  if (effects) song.tracks[T].effects = effects;
  const r = await engine.renderOffline(defs, song, notes([pitch], 0, 0.5, 0.8), 0.5);
  const size = 8192;
  const f = 440 * Math.pow(2, (pitch - 69) / 12);
  const c = spreadCents ? Math.pow(2, spreadCents / 1200) : 1;
  return aliasRatio(spectrum(r, 0.2, size), RATE, size, f / c, f * c);
}

/**
 * Aliasing along a slow glide (C5 to C8 over 3 s): the worst short-frame figure.
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {Object<string, number>} params
 * @returns {Promise<number>}
 */
export async function glideAlias(engine, defs, params) {
  const base = { 'osc1.random': 0, 'env1.attack': 1, 'env1.sustain': 1, 'env1.release': 20, 'voice.mode': 2, 'voice.glide': 3000, 'voice.level': 0.5 };
  const song = presetSong(defs, 'synth', { params: Object.assign(base, params) });
  const ev = [
    { time: 0, type: 'noteOn', trackId: T, pitch: 72, vel: 0.8 },
    { time: 0.2, type: 'noteOn', trackId: T, pitch: 108, vel: 0.8 },
    { time: 3.4, type: 'noteOff', trackId: T, pitch: 108 },
    { time: 3.4, type: 'noteOff', trackId: T, pitch: 72 },
  ];
  const r = await engine.renderOffline(defs, song, ev, 3.4);
  const size = 2048;
  let worst = -200;
  for (let t = 0.3; t < 3.1; t += 0.1) {
    // The pitch at the middle of the frame, and how far it moves across the frame.
    const mid = t + size / RATE / 2;
    const semi = 72 + Math.min(36, Math.max(0, ((mid - 0.2) / 3) * 36));
    const f = 440 * Math.pow(2, (semi - 69) / 12);
    const drift = Math.pow(2, (36 / 3) * (size / RATE) / 12 / 2);
    worst = Math.max(worst, aliasRatio(spectrum(r, t, size), RATE, size, f / drift, f * drift, 3));
  }
  return worst;
}

/**
 * Clicks at the start and end of a note with the shortest attack and release. A click is a jump
 * bigger than the sound right next to it makes: the first millisecond of the note is compared with
 * the next 20 ms, and the moment of release with the 20 ms before it. 1 or less is clean.
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {any} preset
 * @returns {Promise<{start: number, end: number}>}
 */
export async function presetClicks(engine, defs, preset) {
  const over = { 'env1.attack': 0, 'env1.release': 1, 'env1.hold': 0 };
  const sus = valueOf(defs, preset, 'env1.sustain');
  if (sus < 0.2) over['env1.sustain'] = 0.5;
  const r = await engine.renderOffline(defs, presetSong(defs, 'synth', preset, over), notes([60], 0.1, 0.5, 1), 0.7);
  const ms = 0.001;
  const startRef = maxJump(r, 0.1 + ms, 0.1 + 21 * ms);
  const endRef = maxJump(r, 0.5 - 20 * ms, 0.5);
  return {
    start: startRef > 0 ? maxJump(r, 0.1 - ms, 0.1 + ms) / startRef : 0,
    end: endRef > 0 ? maxJump(r, 0.5, 0.5 + 3 * ms) / endRef : 0,
  };
}

/**
 * The DC left in a sound, as a share of its RMS, for a few patches known to make DC.
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<Object<string, number>>}
 */
export async function dcBattery(engine, defs) {
  /** @type {Object<string, number>} */
  const out = {};
  /** @param {string} label @param {Object<string, number>} params @param {any} [fx] */
  const one = async (label, params, fx) => {
    const song = presetSong(defs, 'synth', { params: Object.assign({ 'osc1.random': 0, 'env1.attack': 2, 'env1.sustain': 1, 'env1.release': 30 }, params) });
    if (fx) song.tracks[T].effects = [fx];
    const r = await engine.renderOffline(defs, song, notes([48], 0, 0.6, 0.8), 0.6);
    const s = r.getChannelData(0);
    let q = 0;
    for (let i = 9600; i < 28800; i++) q += s[i] * s[i];
    out[label] = dcOffset(r, 0.2, 0.6) / Math.max(1e-9, Math.sqrt(q / 19200));
  };
  for (const m of [2, 4]) {
    const fx = createEffect(defs, 'distortion', 'x');
    Object.assign(/** @type {any} */ (fx).params, { mode: m, drive: 0.9 });
    await one('distortion ' + DISTORTIONS[m], { 'osc1.pos': 0 }, fx);
  }
  await one('warp FM', { 'osc1.warp': 6, 'osc1.warpAmt': 0.7, 'osc1.fmFrom': 0 });
  await one('warp Squeeze', { 'osc1.warp': 3, 'osc1.warpAmt': 0.8 });
  await one('warp Fold on Growl Fold', { 'osc1.table': 11, 'osc1.pos': 1, 'osc1.warp': 5, 'osc1.warpAmt': 0.6 });
  await one('filter Dirty low', { 'filter1.on': 1, 'filter1.type': 8, 'filter1.cutoff': 800, 'filter1.res': 0.9, 'filter1.drive': 1 });
  await one('filter Comb', { 'filter1.on': 1, 'filter1.type': 6, 'filter1.cutoff': 200, 'filter1.res': 0.95 });
  return out;
}

/**
 * @param {Engine} engine
 * @param {Defs} defs
 * @returns {Promise<any>}
 */
export async function eightTracks(engine, defs) {
  const presets = defs.presets.synth;
  const pick = (/** @type {string} */ tag, /** @type {number} */ n) => presets.filter((p) => p.tag === tag)[n] || presets[1];
  const song = createSong(defs);
  const parts = [
    ['drums', defs.presets.drums[1], null],
    ['synth', pick('bass', 0), [36, 36, 43, 41]],
    ['synth', pick('lead', 0), [72, 74, 76, 79]],
    ['synth', pick('pad', 0), [[60, 64, 67], [60, 64, 67], [57, 60, 64], [55, 59, 62]]],
    ['synth', pick('keys', 0), [[64, 67, 72], [62, 65, 69]]],
    ['synth', pick('pluck', 0), [67, 72, 76, 72, 67, 72, 79, 76]],
    ['synth', pick('pad', 1), [[48, 55], [48, 55], [45, 52], [43, 50]]],
    ['synth', pick('keys', 1), [[60, 64], [62, 65]]],
  ];
  /** @type {any[]} */
  const events = [{ time: 0, type: 'session', op: { op: 'play', mode: 'song', fromStep: 0 } }];
  parts.forEach(([kind, preset, line], i) => {
    const id = 'tr' + i;
    applyEdit(song, { op: 'trackAdd', track: createTrack(defs, /** @type {any} */ (kind), id, id, i) }, defs);
    applyEdit(song, kind === 'synth' ? { op: 'patchLoad', trackId: id, params: preset.params, mods: preset.mods, lfos: preset.lfos } : { op: 'patchLoad', trackId: id, params: preset.params }, defs);
    if (kind === 'drums') {
      // The standard beat (beatSong), as this track's part of a pattern of its own.
      const beat = createPattern('beat' + i, 'Beat', 16);
      beat.parts[id] = beatSong(defs, preset).patterns.beat.parts[T];
      if (applyEdit(song, { op: 'patternAdd', pattern: beat }, defs) === null) throw new Error('patternAdd refused');
      if (applyEdit(song, { op: 'placeAdd', placement: { id: 'pl' + i, patternId: beat.id, lane: i, startStep: 0, lengthSteps: 64 } }, defs) === null) throw new Error('placeAdd refused');
      return;
    }
    const p = createPattern('p' + i, id, 64);
    /** @type {Object<string, any>} */
    const lineNotes = {};
    const items = /** @type {any[]} */ (line);
    const len = 64 / items.length;
    items.forEach((item, k) => {
      const chord = Array.isArray(item) ? item : [item];
      chord.forEach((pitch, j) => { lineNotes['n' + k + '_' + j] = { id: 'n' + k + '_' + j, start: k * len * 24, length: len * 24 - 6, pitch, vel: 0.8 }; });
    });
    p.parts[id] = { notes: lineNotes, rowSteps: {} };
    if (applyEdit(song, { op: 'patternAdd', pattern: p }, defs) === null) throw new Error('patternAdd refused');
    if (applyEdit(song, { op: 'placeAdd', placement: { id: 'pl' + i, patternId: p.id, lane: i, startStep: 0, lengthSteps: 64 } }, defs) === null) throw new Error('placeAdd refused');
  });
  const r = await engine.renderOfflineDetailed(defs, song, events, 8);
  const limits = r.meters.map((m) => m.limit);
  const limited = limits.filter((x) => x < 0.98).length / Math.max(1, limits.length);
  const deepest = Math.min(...limits);
  return { loud: loudness(r.buffer, 1, 8), peak: peakDb(r.buffer), limitedShare: limited, deepestDb: 20 * Math.log10(deepest) };
}

/**
 * How different two renders are: the RMS of the difference against the RMS of the first, in dB.
 * @param {AudioBuffer} a
 * @param {AudioBuffer} b
 * @returns {number}
 */
export function differenceDb(a, b) {
  let num = 0, den = 0;
  for (let ch = 0; ch < 2; ch++) {
    const x = a.getChannelData(ch), y = b.getChannelData(ch);
    for (let i = 0; i < x.length; i++) { const d = x[i] - y[i]; num += d * d; den += x[i] * x[i]; }
  }
  if (den <= 0) return num > 0 ? 0 : -200;
  return 10 * Math.log10(Math.max(1e-30, num) / den);
}

/**
 * The sanity numbers for one preset.
 *   tail: seconds from letting go until the sound is 80 dB below its peak
 *   deadMods: mod routes that change nothing (more than 60 dB below the sound)
 *   deadParams: params set away from the default that change nothing
 *   range: loudness and the share of energy above 8 kHz for C1, C3, C5, C7 at velocity 0.1 and 1
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {any} preset
 * @returns {Promise<any>}
 */
export async function presetSanity(engine, defs, preset) {
  const pitch = preset.tag === 'bass' ? 36 : 60;
  const hold = Math.max(0.6, valueOf(defs, preset, 'env1.attack') / 1000 + 0.3);
  const release = valueOf(defs, preset, 'env1.release') / 1000;
  const len = hold + release + 1;
  const ref = await engine.renderOffline(defs, presetSong(defs, 'synth', preset), notes([pitch], 0, hold, 0.8), len);
  const peak = Math.pow(10, peakDb(ref) / 20);
  const d = ref.getChannelData(0);
  let last = 0;
  for (let i = d.length - 1; i >= 0; i--) if (Math.abs(d[i]) > peak * 1e-4) { last = i; break; }
  const tail = last / RATE - hold;
  const short = hold + 0.3;
  const base = await engine.renderOffline(defs, presetSong(defs, 'synth', preset), notes([pitch], 0, hold, 0.8), short);
  /** @type {string[]} */
  const deadMods = [];
  for (const m of preset.mods || []) {
    const without = { ...preset, mods: preset.mods.filter((x) => x !== m) };
    const r = await engine.renderOffline(defs, presetSong(defs, 'synth', without), notes([pitch], 0, hold, 0.8), short);
    if (differenceDb(base, r) < -60) deadMods.push(m.source + '>' + m.target);
  }
  /** @type {string[]} */
  const deadParams = [];
  for (const id of Object.keys(preset.params)) {
    const def = defs.synth.byId[id];
    if (!def || preset.params[id] === def.default || id.startsWith('macro')) continue;
    const params = { ...preset.params };
    delete params[id];
    const r = await engine.renderOffline(defs, presetSong(defs, 'synth', { ...preset, params }), notes([pitch], 0, hold, 0.8), short);
    if (differenceDb(base, r) < -60) deadParams.push(id);
  }
  /** @type {any[]} */
  const range = [];
  for (const p of [24, 48, 72, 96]) {
    for (const vel of [0.1, 1]) {
      const r = await engine.renderOffline(defs, presetSong(defs, 'synth', preset), notes([p], 0, hold, vel), hold);
      const size = 4096;
      const from = Math.max(0, Math.min(hold - size / RATE, 0.15));
      range.push({ pitch: p, vel, lufs: loudness(r, 0.02, hold), high: shareAbove(spectrum(r, from, size), RATE, size, 8000), peak: peakDb(r) });
    }
  }
  return { tail, deadMods, deadParams, range };
}

/** The warp modes in the order of the osc warp choice. */
export const WARPS = ['Off', 'Sync', 'Bend', 'Squeeze', 'Mirror', 'Fold', 'FM'];
/** The distortion characters in order. */
export const DISTORTIONS = ['Soft', 'Hard', 'Fold', 'Crush', 'Tube'];

/**
 * Every aliasing figure the audit reports (dB, more negative is cleaner).
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {boolean} [tables]  also every wavetable at C6 and C7
 * @returns {Promise<Object<string, any>>}
 */
export async function aliasBattery(engine, defs, tables) {
  /** @type {Object<string, any>} */
  const out = {};
  if (tables) {
    out.tables = {};
    for (let i = 0; i < defs.synth.wavetables.length; i++) {
      const p = { 'osc1.table': i, 'osc1.pos': 0.5 };
      out.tables[defs.synth.wavetables[i].name] = [await aliasOf(engine, defs, p, 84), await aliasOf(engine, defs, p, 96)];
    }
  }
  out.warps = {};
  for (let w = 0; w < WARPS.length; w++) {
    const p = { 'osc1.table': 0, 'osc1.pos': 0.6667, 'osc1.warp': w, 'osc1.warpAmt': 0.8, 'osc1.fmFrom': 0 };
    out.warps[WARPS[w]] = [await aliasOf(engine, defs, p, 72), await aliasOf(engine, defs, p, 84)];
  }
  out.fmFromSine = await aliasOf(engine, defs, { 'osc1.pos': 0, 'osc1.warp': 6, 'osc1.warpAmt': 0.5, 'osc1.fmFrom': 1, 'osc2.on': 1, 'osc2.level': 0, 'osc2.pos': 0 }, 84);
  out.unison16 = await aliasOf(engine, defs, { 'osc1.unison': 16, 'osc1.detune': 0.5 }, 84, 30);
  out.unison16Sync = await aliasOf(engine, defs, { 'osc1.unison': 16, 'osc1.detune': 0.5, 'osc1.warp': 1, 'osc1.warpAmt': 0.5 }, 72, 30);
  out.distortion = {};
  for (let m = 0; m < DISTORTIONS.length; m++) {
    const fx = createEffect(defs, 'distortion', 'd');
    Object.assign(/** @type {any} */ (fx).params, { mode: m, drive: 0.8 });
    out.distortion[DISTORTIONS[m]] = await aliasOf(engine, defs, { 'osc1.pos': 0 }, 84, 0, [fx]);
  }
  out.glideSaw = await glideAlias(engine, defs, { 'osc1.pos': 0.6667 });
  out.glideSquare = await glideAlias(engine, defs, { 'osc1.pos': 1 });
  return out;
}

export { loudness, peakDb, spectrum, aliasRatio, maxJump, dcOffset, shareAbove, createEffect };
