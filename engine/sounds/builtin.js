// The built-in sounds of the sound bank (data/sounds.json), made from our own engine: one hit of
// the drum machine, or one note of a synth preset, rendered straight from the instrument (no
// sound thread, no mixer, no effects). The same samples on every PC: nothing here uses chance or a
// clock, the instruments' noise comes from fixed seeds, and the rate is fixed (data/tuning.json
// engine.sounds.rate), whatever the PC's sound card runs at.
//
// After rendering: the tail is cut where the sound stays silent for good (with a short fade), it
// is scaled so its loudest sample is engine.sounds.peak, and a sound whose two sides are the same
// is kept as one channel. Pure work, no DOM and no audio: it runs in the sound worker
// (engine/sounds/soundWorker.js), or on the page when module workers are missing.
import { makeParamMap } from '../dsp/paramMap.js';
import { makeSlots } from '../dsp/slots.js';
import { SynthShared, SynthTrack } from '../dsp/synthTrack.js';
import { DrumTrack } from '../dsp/drums.js';
import { createSong, createTrack } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').SoundDef} SoundDef */
/** @typedef {import('../tables/builder.js').BuiltTable} BuiltTable */

/**
 * What making a sound needs.
 * @typedef {Object} MakeEnv
 * @property {Defs} defs
 * @property {any} numbers                         data/tuning.json "engine"
 * @property {(index: number) => BuiltTable|null} tableAt   a wavetable by its index (built on demand)
 * @property {BuiltTable|null} sub                 the sub oscillator's shapes
 */

/**
 * A made sound: its rate and its samples (1 or 2 channels).
 * @typedef {Object} MadeSound
 * @property {number} rate
 * @property {Float32Array[]} channels
 * @property {number} peak
 */

/** Used when data/tuning.json has no engine.sounds. */
const FALLBACK = Object.freeze({ rate: 48000, peak: 0.89, silentBelow: 0.0001, tailFadeMs: 5, maxSeconds: 4 });

/**
 * The wavetables a built-in sound needs (synth sounds: every oscillator's table of its preset).
 * @param {SoundDef} def
 * @param {Defs} defs
 * @returns {number[]}
 */
export function tablesForSound(def, defs) {
  const make = def && def.make ? /** @type {any} */ (def.make) : {};
  if (make.from !== 'synth') return [];
  const preset = defs.presets.synth.find((p) => p.id === make.preset);
  /** @type {number[]} */
  const out = [];
  for (let o = 1; o <= 3; o++) {
    const id = 'osc' + o + '.table';
    const v = preset && typeof preset.params[id] === 'number' ? preset.params[id] : (defs.synth.byId[id] ? defs.synth.byId[id].default : 0);
    out.push(Math.round(v));
  }
  return out;
}

/**
 * Runs an instrument for up to `frames` samples in small blocks, letting the key go at `offAt`
 * (-1 = never), and stops early once nothing sounds.
 * @param {{noteOff: (p: number) => void, render: (l: Float32Array, r: Float32Array, n: number, at: number) => number, activeCount: () => number}} inst
 * @param {number} pitch
 * @param {number} offAt
 * @param {number} frames
 * @param {number} block
 * @returns {Float32Array[]}
 */
function run(inst, pitch, offAt, frames, block) {
  const L = new Float32Array(frames);
  const R = new Float32Array(frames);
  const tL = new Float32Array(block);
  const tR = new Float32Array(block);
  let made = frames;
  for (let pos = 0; pos < frames; pos += block) {
    let n = Math.min(block, frames - pos);
    tL.fill(0);
    tR.fill(0);
    let cur = 0;
    if (offAt >= pos && offAt < pos + n) {
      const o = offAt - pos;
      if (o > 0) inst.render(tL, tR, o, 0);
      inst.noteOff(pitch);
      cur = o;
    }
    if (cur < n) inst.render(tL, tR, n - cur, cur);
    L.set(tL.subarray(0, n), pos);
    R.set(tR.subarray(0, n), pos);
    if (pos + n > offAt && inst.activeCount() === 0) { made = pos + n; break; }
  }
  return [L.slice(0, made), R.slice(0, made)];
}

/**
 * The tail cut, the scaling and the one-channel check (see the top of this file).
 * @param {Float32Array[]} chans   left, right
 * @param {any} sn                 engine.sounds
 * @param {number} rate
 * @returns {MadeSound}
 */
export function finishSound(chans, sn, rate) {
  const [L, R] = chans;
  let last = 0;
  for (let i = L.length - 1; i >= 0; i--) {
    if (Math.abs(L[i]) > sn.silentBelow || Math.abs(R[i]) > sn.silentBelow) { last = i + 1; break; }
  }
  const fade = Math.max(1, Math.round((sn.tailFadeMs * rate) / 1000));
  const len = Math.max(2, Math.min(L.length, last + fade));
  const out = [L.slice(0, len), R.slice(0, len)];
  // A short fade over the very end, so the cut never clicks.
  for (const d of out) for (let i = Math.max(0, len - fade); i < len; i++) d[i] *= (len - 1 - i) / fade;
  let peak = 0;
  for (const d of out) for (let i = 0; i < len; i++) { const a = d[i] < 0 ? -d[i] : d[i]; if (a > peak) peak = a; }
  if (peak > 1e-9) {
    const g = sn.peak / peak;
    for (const d of out) for (let i = 0; i < len; i++) d[i] *= g;
    peak = sn.peak;
  }
  let same = true;
  for (let i = 0; i < len && same; i++) if (out[0][i] !== out[1][i]) same = false;
  return { rate, channels: same ? [out[0]] : out, peak };
}

/**
 * Makes one built-in sound. Throws when its recipe names a drum or preset the data does not have.
 * @param {SoundDef} def
 * @param {MakeEnv} env
 * @returns {MadeSound}
 */
export function makeBuiltin(def, env) {
  const defs = env.defs;
  const numbers = env.numbers;
  const sn = Object.assign({}, FALLBACK, numbers.sounds || {});
  const rate = sn.rate;
  const make = /** @type {any} */ (def.make || {});
  const block = numbers.modBlock || 32;
  const seconds = typeof make.maxSeconds === 'number' && make.maxSeconds > 0 ? Math.min(30, make.maxSeconds) : sn.maxSeconds;
  const frames = Math.max(block, Math.round(seconds * rate));
  const vel = typeof make.vel === 'number' ? Math.max(0, Math.min(1, make.vel)) : 1;
  const song = createSong(defs);
  if (make.from === 'drum') {
    const pad = defs.drums.pads.findIndex((p) => p.id === make.pad);
    if (pad < 0) throw new Error('sound ' + def.id + ': no drum pad ' + make.pad);
    applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'drums', 'b', 'B', 0) }, defs);
    // make.drum: the pad plays that drum type instead of its own (item 61). Left out: as before.
    if (typeof make.drum === 'string') {
      const type = (defs.drums.types || []).findIndex((t) => t.id === make.drum);
      if (type < 0) throw new Error('sound ' + def.id + ': no drum type ' + make.drum);
      applyEdit(song, { op: 'paramSet', trackId: 'b', param: make.pad + '.type', value: type }, defs);
    }
    const params = make.params && typeof make.params === 'object' ? make.params : {};
    for (const key of Object.keys(params)) applyEdit(song, { op: 'paramSet', trackId: 'b', param: make.pad + '.' + key, value: params[key] }, defs);
    const drums = new DrumTrack('b', rate, numbers, defs.drums, block);
    drums.load(song.tracks.b);
    drums.noteOn(36 + pad, vel);
    return finishSound(run(drums, 36 + pad, -1, frames, block), sn, rate);
  }
  if (make.from === 'synth') {
    const preset = defs.presets.synth.find((p) => p.id === make.preset);
    if (!preset) throw new Error('sound ' + def.id + ': no synth preset ' + make.preset);
    applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'synth', 'b', 'B', 0) }, defs);
    if (applyEdit(song, { op: 'patchLoad', trackId: 'b', params: preset.params || {}, mods: preset.mods || [], lfos: preset.lfos, curves: preset.curves }, defs) === null) {
      throw new Error('sound ' + def.id + ': the preset could not be loaded');
    }
    const shared = new SynthShared(rate, numbers, defs.synth.wavetables.length);
    for (const index of tablesForSound(def, defs)) {
      if (index >= 0 && index < shared.tables.length && !shared.tables[index]) shared.tables[index] = env.tableAt(index);
    }
    shared.sub = env.sub;
    shared.bpm = 120;
    const map = makeParamMap(defs.synth.params);
    const synth = new SynthTrack('b', shared, map, makeSlots(map, defs.synth));
    synth.load(song.tracks.b, true);
    const pitch = typeof make.pitch === 'number' ? Math.max(0, Math.min(127, Math.round(make.pitch))) : 60;
    synth.noteOn(pitch, vel);
    const holdMs = typeof make.holdMs === 'number' ? Math.max(0, make.holdMs) : 300;
    return finishSound(run(synth, pitch, Math.min(frames - 1, Math.round((holdMs * rate) / 1000)), frames, block), sn, rate);
  }
  throw new Error('sound ' + def.id + ': unknown recipe');
}
