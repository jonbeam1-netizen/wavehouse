// Checks for the sampler and the sound bank (song format 6, stage 3a). Silent: every sound is made
// into memory. Four kinds:
//   - the built-in sounds: every one is made, at the right level, and the same on two renders,
//   - fingerprints (samplerprint.recorded.json): every param group of the sampler played straight
//     from the instrument, a kit pad playing a bank sound, and a sampler through the whole sound
//     thread. Recorded with the engine of stage 3a; re-record only on purpose
//     (window.GAME.debug.engineCheck.samplerPrints()),
//   - behaviour: no clicks at a note's start, end, loop jump or steal (the biggest jump from one
//     sample to the next stays small), a looped held note sustains, a sound missing from the bank
//     is silence and plays once it arrives, a sound at another rate keeps its pitch, pitching up
//     does not fold harsh tones down,
//   - the kit: a pad without a sound plays exactly as before, choke groups reach bank sounds.
import { createSong, createTrack, soundKey } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { SynthShared } from '../../engine/dsp/synthTrack.js';
import { SamplerTrack } from '../../engine/dsp/sampler.js';
import { DrumTrack } from '../../engine/dsp/drums.js';
import { SoundBank } from '../../engine/dsp/soundBank.js';
import { createMaker } from '../../engine/sounds/maker.js';
import { buildLevels } from '../../engine/sounds/levels.js';
import { printOf, comparePrints, runTrack, eventsOf, PRINT_RATE } from './soundprint.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('./soundprint.js').Print} Print */

const G = 'Sampler and sound bank';
const GP = 'Sampler fingerprints';

/**
 * A plain sine as a bank sound (levels made like a real one).
 * @param {number} hz
 * @param {number} seconds
 * @param {number} rate
 * @param {number} [amp]
 * @returns {any}
 */
function sineSound(hz, seconds, rate, amp) {
  const n = Math.round(seconds * rate);
  const d = new Float32Array(n);
  const a = amp === undefined ? 0.89 : amp;
  for (let i = 0; i < n; i++) d[i] = a * Math.sin((2 * Math.PI * hz * i) / rate);
  return { rate, peak: a, levels: buildLevels([d], 5, 47) };
}

/**
 * The biggest jump from one sample to the next, both channels, between two sample positions.
 * @param {Float32Array} L
 * @param {Float32Array} R
 * @param {number} [from]
 * @param {number} [to]
 * @returns {number}
 */
function maxJump(L, R, from, to) {
  let m = 0;
  const a = Math.max(1, from || 1);
  const b = Math.min(L.length, to === undefined ? L.length : to);
  for (const d of [L, R]) for (let i = a; i < b; i++) { const s = Math.abs(d[i] - d[i - 1]); if (s > m) m = s; }
  return m;
}

/**
 * @param {Float32Array} d
 * @param {number} from  seconds
 * @param {number} to    seconds
 * @returns {number}
 */
function rms(d, from, to) {
  const a = Math.round(from * PRINT_RATE);
  const b = Math.min(d.length, Math.round(to * PRINT_RATE));
  let s = 0;
  for (let i = a; i < b; i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.max(1, b - a));
}

/**
 * The built-in sounds made from our own drums and synth (item 123: the recorded ones, make.from
 * 'file', are fetched files with their own checks in kitsamplecheck.js).
 * @param {Defs} defs
 * @returns {import('../../song/song.js').SoundDef[]}
 */
function madeSounds(defs) {
  return defs.sounds.list.filter((s) => !s.make || /** @type {any} */ (s.make).from !== 'file');
}

/**
 * Everything the sampler renders need: the defs, a bank with every built-in sound, and the shared parts.
 * @param {{defs: Defs, raw: any, tuning: any}} data
 * @returns {{defs: Defs, numbers: any, bank: SoundBank, shared: SynthShared, make: (id: string) => any, ms: number}}
 */
function makeBench(data) {
  const defs = data.defs;
  const numbers = data.tuning.engine;
  const make = createMaker({ defs, wavetables: data.raw.wavetables, tuning: data.tuning });
  const bank = new SoundBank();
  const t0 = performance.now();
  for (const s of madeSounds(defs)) bank.add('builtin:' + s.id, make(s.id));
  const ms = performance.now() - t0;
  const shared = new SynthShared(PRINT_RATE, numbers, defs.synth.wavetables.length);
  shared.bpm = 120;
  return { defs, numbers, bank, shared, make, ms };
}

/**
 * A sampler track straight from the instrument, with these params and this sound.
 * @param {ReturnType<typeof makeBench>} bench
 * @param {Object<string, number>} params
 * @param {string} soundId   a built-in id, or a bank key starting with "test:"
 * @returns {SamplerTrack}
 */
function sampler(bench, params, soundId) {
  const defs = bench.defs;
  const song = createSong(defs);
  applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'sampler', 's', 'S', 0) }, defs);
  if (applyEdit(song, { op: 'patchLoad', trackId: 's', params }, defs) === null) throw new Error('patchLoad refused');
  const track = new SamplerTrack('s', PRINT_RATE, bench.numbers, defs, bench.bank, bench.shared, bench.numbers.modBlock);
  const t = song.tracks.s;
  if (soundId.startsWith('test:')) { track.load(t); track.key = soundId; } else {
    if (applyEdit(song, { op: 'trackSet', trackId: 's', key: 'sound', value: { kind: 'builtin', id: soundId } }, defs) === null) throw new Error('no sound ' + soundId);
    track.load(t);
  }
  return track;
}

/**
 * Renders a sampler case.
 * @param {ReturnType<typeof makeBench>} bench
 * @param {{params: Object<string, number>, sound: string, notes: number[][], seconds: number}} c
 * @returns {{L: Float32Array, R: Float32Array, track: SamplerTrack}}
 */
function renderCase(bench, c) {
  const track = sampler(bench, c.params, c.sound);
  const out = runTrack(track, eventsOf(c.notes), Math.round(c.seconds * PRINT_RATE), bench.numbers.modBlock);
  return { L: out.L, R: out.R, track };
}

/** The fingerprint cases: one or more per param group. [pitch, vel, on, off] in seconds. */
const CASES = {
  plain: { sound: 'keys-pluck', params: {}, notes: [[60, 0.9, 0, 0.5], [67, 0.6, 0.6, 1.1]], seconds: 1.6 },
  range: { sound: 'pad-swell', params: { 'play.start': 0.15, 'play.end': 0.4 }, notes: [[60, 1, 0, 1.5]], seconds: 1.6 },
  reverse: { sound: 'keys-pluck', params: { 'play.reverse': 1, 'play.fadeIn': 30, 'play.fadeOut': 80 }, notes: [[60, 1, 0, 1.2]], seconds: 1.4 },
  gain: { sound: 'hat-closed', params: { 'play.gain': -6, 'play.normalise': 1, 'play.oneShot': 1 }, notes: [[60, 0.5, 0, 0.01], [60, 1, 0.1, 0.11]], seconds: 0.5 },
  loopForward: { sound: 'pad-swell', params: { 'loop.mode': 1, 'loop.start': 0.3, 'loop.end': 0.42, 'loop.xfade': 0.4, 'amp.release': 300 }, notes: [[60, 0.9, 0, 3]], seconds: 3.5 },
  loopPingPong: { sound: 'reese-stab', params: { 'loop.mode': 2, 'loop.start': 0.2, 'loop.end': 0.35, 'pitch.root': 36 }, notes: [[36, 0.9, 0, 2]], seconds: 2.3 },
  pitchKeys: { sound: 'mallet', params: { 'pitch.root': 72 }, notes: [[48, 1, 0, 0.3], [60, 1, 0.35, 0.65], [84, 1, 0.7, 1], [96, 1, 1.05, 1.35]], seconds: 1.8 },
  pitchFixed: { sound: 'snare', params: { 'pitch.keys': 0, 'pitch.coarse': -5, 'pitch.fine': 30 }, notes: [[40, 1, 0, 0.2], [80, 1, 0.3, 0.5]], seconds: 0.9 },
  envelope: { sound: 'pad-swell', params: { 'amp.delay': 60, 'amp.attack': 120, 'amp.hold': 40, 'amp.decay': 250, 'amp.sustain': 0.4, 'amp.release': 350, 'amp.attackCurve': 0.5, 'amp.decayCurve': -0.8, 'amp.releaseCurve': 0.3 }, notes: [[60, 0.8, 0, 0.8]], seconds: 1.4 },
  menvPitch: { sound: 'keys-pluck', params: { 'menv.attack': 5, 'menv.decay': 150, 'menv.toPitch': 12, 'menv.toVolume': 0.5 }, notes: [[60, 1, 0, 0.5]], seconds: 0.9 },
  lfoPitch: { sound: 'pad-swell', params: { 'lfo.rate': 6, 'lfo.toPitch': 0.5, 'lfo.delay': 100, 'lfo.rise': 200 }, notes: [[60, 0.9, 0, 1.5]], seconds: 1.7 },
  lfoFilter: { sound: 'reese-stab', params: { 'pitch.root': 36, 'filter.on': 1, 'filter.cutoff': 800, 'filter.res': 0.5, 'lfo.sync': 1, 'lfo.beats': 6, 'lfo.toCutoff': 36, 'lfo.shape': 3 }, notes: [[36, 0.9, 0, 1.6]], seconds: 1.8 },
  lfoPan: { sound: 'pad-swell', params: { 'lfo.rate': 2, 'lfo.toPan': 0.8, 'lfo.toVolume': 0.4, 'menv.toPan': -0.3, 'menv.sustain': 0.5 }, notes: [[60, 0.9, 0, 1.5]], seconds: 1.7 },
  cutItself: { sound: 'hat-open', params: { 'voice.cut': 1, 'play.oneShot': 1 }, notes: [[60, 1, 0, 0.01], [62, 1, 0.12, 0.13], [64, 1, 0.24, 0.25]], seconds: 0.9 },
  voicesLimit: { sound: 'keys-pluck', params: { 'voice.voices': 2 }, notes: [[60, 1, 0, 1], [64, 1, 0.1, 1], [67, 1, 0.2, 1], [72, 1, 0.3, 1]], seconds: 1.5 },
};

/** Every filter type of the sampler, each a case of its own. */
const FILTER_TYPES = 9;

/**
 * Today's fingerprints of every case.
 * @param {ReturnType<typeof makeBench>} bench
 * @returns {Object<string, Print>}
 */
function makePrints(bench) {
  /** @type {Object<string, Print>} */
  const out = {};
  for (const id of Object.keys(CASES)) {
    const r = renderCase(bench, /** @type {any} */ (CASES)[id]);
    out[id] = printOf(r.L, r.R);
  }
  for (let t = 0; t < FILTER_TYPES; t++) {
    const r = renderCase(bench, { sound: 'reese-stab', params: { 'pitch.root': 36, 'filter.on': 1, 'filter.type': t, 'filter.cutoff': 900, 'filter.res': 0.6, 'filter.drive': 0.2, 'filter.key': 0.5, 'menv.decay': 300, 'menv.toCutoff': 24 }, notes: [[36, 0.9, 0, 0.8], [43, 0.7, 0.4, 0.9]], seconds: 1.1 });
    out['filter' + t] = printOf(r.L, r.R);
  }
  const kit = renderKit(bench, { snare: 'clap', hatOpen: 'cymbal' }, { 'snare.tune': 3, 'snare.decay': 0.5, 'hatOpen.pan': 0.4, 'hatOpen.level': 0.6 });
  out.kitPads = printOf(kit.L, kit.R);
  return out;
}

/**
 * A kit with some pads playing bank sounds, through a fixed pattern (a closed hat cuts the open one).
 * @param {ReturnType<typeof makeBench>} bench
 * @param {Object<string, string>} padSounds   pad id -> built-in sound id
 * @param {Object<string, number>} params
 * @returns {{L: Float32Array, R: Float32Array}}
 */
function renderKit(bench, padSounds, params) {
  const defs = bench.defs;
  const song = createSong(defs);
  applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'K', 0) }, defs);
  applyEdit(song, { op: 'patchLoad', trackId: 'k', params }, defs);
  for (const pad of Object.keys(padSounds)) {
    if (applyEdit(song, { op: 'padSound', trackId: 'k', pad, sound: { kind: 'builtin', id: padSounds[pad] } }, defs) === null) throw new Error('padSound refused');
  }
  const track = new DrumTrack('k', PRINT_RATE, bench.numbers, defs.drums, bench.numbers.modBlock, bench.bank);
  track.load(song.tracks.k);
  const pads = defs.drums.pads.map((p) => p.id);
  const at = (/** @type {string} */ id) => 36 + pads.indexOf(id);
  const notes = [[at('kick'), 1, 0], [at('snare'), 0.9, 0.25], [at('hatOpen'), 1, 0.5], [at('hatClosed'), 0.8, 0.7], [at('snare'), 0.5, 0.9], [at('kick'), 0.7, 1]];
  return runTrack(track, eventsOf(notes), Math.round(1.6 * PRINT_RATE), bench.numbers.modBlock);
}

/**
 * Runs every sampler check.
 * @param {(group: string, name: string, pass: boolean, detail: string) => void} record
 * @param {{defs: Defs, raw: any, tuning: any, engine: any}} data
 * @param {import('../../engine/engine.js').Engine} engine
 * @returns {Promise<{prints: Object<string, Print>, chain: Print|null, makeMs: number}>}
 */
export async function checkSampler(record, data, engine) {
  const defs = data.defs;
  const bench = makeBench(data);

  // ---- the built-in sounds
  const list = madeSounds(defs);
  const sn = data.tuning.engine.sounds;
  let bad = '';
  for (const s of list) {
    const got = bench.bank.get('builtin:' + s.id);
    if (!got) { bad += s.id + ' missing; '; continue; }
    let peak = 0;
    for (const ch of got.levels[0]) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
    if (Math.abs(peak - sn.peak) > 1e-6 || got.frames < 100 || got.rate !== sn.rate || got.levels.length < 2) bad += s.id + ' peak ' + peak.toFixed(4) + ' frames ' + got.frames + '; ';
  }
  record(G, 'Every built-in sound of data/sounds.json is made from our own drums and synth, at its set loudest level, with its copies for high notes (' + list.length + ' sounds)',
    bad === '' && list.length >= 20, bad || 'made all in ' + bench.ms.toFixed(0) + ' ms on this page (one after another, one core)');
  // Item 150: every drum hit sits under one listed heading of the Browser's Drum hits list.
  const kindIds = (defs.sounds.kinds || []).map((k) => k.id);
  const drumHits = defs.sounds.list.filter((s) => s.group === 'Drums');
  const noKind = drumHits.filter((s) => !kindIds.includes(s.kind)).map((s) => s.id);
  const emptyKinds = kindIds.filter((k) => !drumHits.some((s) => s.kind === k));
  record(G, 'Every drum hit of data/sounds.json has a kind listed in "kinds", and every kind holds a drum hit (item 150)',
    drumHits.length > 0 && noKind.length === 0 && emptyKinds.length === 0,
    'drum hits ' + drumHits.length + ', kinds ' + kindIds.length + (noKind.length ? '; no kind: ' + noKind.join(', ') : '') + (emptyKinds.length ? '; empty: ' + emptyKinds.join(', ') : ''));
  const again = createMaker({ defs, wavetables: data.raw.wavetables, tuning: data.tuning });
  let differ = '';
  /** @type {string[]} */
  const lengths = [];
  for (const s of list) {
    const a = bench.make(s.id);
    const b = again(s.id);
    if (a.hash !== b.hash) differ += s.id + ' ';
    lengths.push(s.id + ' ' + (a.levels[0][0].length / a.rate).toFixed(2) + ' s' + (a.levels[0].length === 2 ? ' stereo' : ''));
  }
  record(G, 'Every built-in sound is the same, bit for bit, on two renders (so every PC makes the same samples)', differ === '', differ ? 'different: ' + differ : lengths.join(', '));

  // ---- fingerprints
  const now = makePrints(bench);
  let then = null;
  try {
    const response = await fetch(new URL('./samplerprint.recorded.json', import.meta.url), { cache: 'no-store' });
    if (response.ok) then = await response.json();
  } catch (err) {
    then = null;
  }
  const recorded = then && then.prints ? then.prints : {};
  for (const id of Object.keys(now)) {
    const c = comparePrints(now[id], recorded[id]);
    record(GP, 'Sampler case "' + id + '" sounds as recorded', c.same, recorded[id] ? (c.exact ? 'the same bit for bit' : 'differs: hash ' + now[id].hash + ' was ' + recorded[id].hash + ', worst ' + c.worst.toExponential(2)) : 'not recorded yet (record on purpose with GAME.debug.engineCheck.samplerPrints())');
  }

  // ---- a sampler through the whole sound thread (the sounds handed over at the start)
  /** @type {Print|null} */
  let chain = null;
  {
    const song = createSong(defs);
    applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'sampler', 's', 'S', 0) }, defs);
    applyEdit(song, { op: 'patchLoad', trackId: 's', params: { 'loop.mode': 1, 'loop.start': 0.3, 'loop.end': 0.45, 'filter.on': 1, 'filter.cutoff': 2500 }, sound: { kind: 'builtin', id: 'pad-swell' } }, defs);
    applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'K', 0) }, defs);
    applyEdit(song, { op: 'padSound', trackId: 'k', pad: 'snare', sound: { kind: 'builtin', id: 'clap' } }, defs);
    const events = [
      { time: 0, type: 'noteOn', trackId: 's', pitch: 60, vel: 0.9 }, { time: 0.05, type: 'noteOn', trackId: 'k', pitch: 36 + defs.drums.pads.findIndex((p) => p.id === 'snare'), vel: 1 },
      { time: 0.6, type: 'noteOn', trackId: 's', pitch: 67, vel: 0.6 }, { time: 1.2, type: 'noteOff', trackId: 's', pitch: 60 }, { time: 1.4, type: 'noteOff', trackId: 's', pitch: 67 },
      // A sound given by an edit while playing: made before the render starts, so it plays at once.
      { time: 1.5, type: 'edit', edit: { op: 'trackSet', trackId: 's', key: 'sound', value: { kind: 'builtin', id: 'bass-stab' } } },
      { time: 1.55, type: 'noteOn', trackId: 's', pitch: 48, vel: 1 }, { time: 1.9, type: 'noteOff', trackId: 's', pitch: 48 },
    ];
    const r = await engine.renderOfflineDetailed(defs, song, /** @type {any} */ (events), 2.4, PRINT_RATE);
    const L = r.buffer.getChannelData(0);
    const R = r.buffer.getChannelData(1);
    chain = printOf(L, R);
    const c = comparePrints(chain, then ? then.chain : undefined);
    const late = rms(L, 1.6, 1.9);
    record(GP, 'A sampler and a kit pad with a bank sound through the whole sound thread sound as recorded (and a sound given by an edit plays at once)',
      c.same && r.problems.length === 0 && late > 0.01,
      (then && then.chain ? (c.exact ? 'the same bit for bit' : 'differs: hash ' + chain.hash + ' was ' + then.chain.hash) : 'not recorded yet') + '; level after the new sound ' + late.toFixed(3) + (r.problems.length ? '; problems: ' + r.problems.join(' / ') : ''));
  }

  // ---- no clicks: a test sine with edges in the middle of its waves
  bench.bank.add('test:sine', sineSound(440, 1, PRINT_RATE));
  // What a jump may be: the sine's own move from one sample to the next, plus the edge fade's step
  // (the whole level spread over the edge fade, data/tuning.json engine.sampler.edgeMs). A click
  // would be a jump of up to the whole level, 0.89.
  const out = 0.89 * Math.pow(10, data.tuning.engine.sampler.outputDb / 20);
  const natural = 2 * out * Math.sin(Math.PI * 440 / PRINT_RATE);
  const edgeSamples = (data.tuning.engine.sampler.edgeMs * PRINT_RATE) / 1000;
  const limit = natural + out / edgeSamples + 0.001;
  /** @param {Object<string, number>} params @param {number[][]} notes @param {number} seconds */
  const jumpOf = (params, notes, seconds) => {
    const r = renderCase(bench, { sound: 'test:sine', params: Object.assign({ 'amp.release': 1, 'voice.velocity': 0 }, params), notes, seconds });
    return { jump: maxJump(r.L, r.R), L: r.L, R: r.R };
  };
  const starts = jumpOf({ 'play.start': 0.3713 }, [[60, 1, 0, 0.2]], 0.3);
  record(G, 'No click when a note starts in the middle of a wave (start point at 37%)', starts.jump < limit, 'biggest jump ' + starts.jump.toFixed(4) + ' (allowed ' + limit.toFixed(4) + ': the sine itself moves up to ' + natural.toFixed(4) + '; a hard start would jump up to ' + out.toFixed(2) + ')');
  const ends = jumpOf({ 'play.end': 0.2219 }, [[60, 1, 0, 0.5]], 0.5);
  record(G, 'No click when a note reaches its end point in the middle of a wave', ends.jump < limit, 'biggest jump ' + ends.jump.toFixed(4));
  const released = jumpOf({ 'amp.release': 1 }, [[60, 1, 0, 0.1237]], 0.3);
  record(G, 'No click when a note is let go with the shortest release', released.jump < limit, 'biggest jump ' + released.jump.toFixed(4));
  const looped = jumpOf({ 'loop.mode': 1, 'loop.start': 0.1003, 'loop.end': 0.1371 }, [[60, 1, 0, 0.8]], 0.9);
  record(G, 'No click at a forward loop\'s jump, even with points mid-wave and no crossfade set (a few ms are always blended)', looped.jump < limit, 'biggest jump ' + looped.jump.toFixed(4));
  const ping = jumpOf({ 'loop.mode': 2, 'loop.start': 0.1003, 'loop.end': 0.1371 }, [[60, 1, 0, 0.8]], 0.9);
  record(G, 'No click where a back-and-forth loop turns round', ping.jump < limit, 'biggest jump ' + ping.jump.toFixed(4));
  const stolen = jumpOf({ 'voice.cut': 1 }, [[60, 1, 0, 0.5], [60, 1, 0.1111, 0.5], [67, 1, 0.2222, 0.5]], 0.6);
  record(G, 'No click when a new note cuts the old one (cuts itself)', stolen.jump < limit * 2, 'biggest jump ' + stolen.jump.toFixed(4) + ' (two notes overlap while the old fades: up to twice a sine\'s move)');
  const limited = jumpOf({ 'voice.voices': 1 }, [[60, 1, 0, 0.5], [64, 1, 0.1111, 0.5]], 0.6);
  record(G, 'No click when a note is stolen because the voices ran out', limited.jump < limit * 2, 'biggest jump ' + limited.jump.toFixed(4));

  // ---- a looped held note sustains
  const held = jumpOf({ 'loop.mode': 1, 'loop.start': 0.2, 'loop.end': 0.6, 'amp.release': 100 }, [[60, 1, 0, 3]], 3.3);
  const early = rms(held.L, 0.1, 0.5);
  const lateHeld = rms(held.L, 2.5, 2.95);
  const after = rms(held.L, 3.2, 3.3);
  record(G, 'A looped note sustains for as long as it is held (3 s from a 1 s sound), then its release ends it', lateHeld > early * 0.9 && after < 0.001,
    'level early ' + early.toFixed(3) + ', after 2.5 s ' + lateHeld.toFixed(3) + ', after the release ' + after.toExponential(1));

  // ---- a sound that is not in the bank
  {
    const track = sampler(bench, {}, 'test:sine');
    track.key = 'test:later';
    bench.bank.want('test:later');
    const asked = bench.bank.need.includes('test:later');
    bench.bank.need.length = 0;
    const first = runTrack(track, eventsOf([[60, 1, 0, 0.1]]), Math.round(0.2 * PRINT_RATE), bench.numbers.modBlock);
    const silent = rms(first.L, 0, 0.2) === 0 && track.problems === 0;
    bench.bank.add('test:later', sineSound(440, 1, PRINT_RATE));
    const second = runTrack(track, eventsOf([[60, 1, 0, 0.1]]), Math.round(0.2 * PRINT_RATE), bench.numbers.modBlock);
    const plays = rms(second.L, 0, 0.1) > 0.15;
    record(G, 'A sound that is not in the bank is asked for once and plays silence without error; once it arrives, the next note plays it', asked && silent && plays,
      'asked ' + asked + ', silent before ' + silent + ', level after ' + rms(second.L, 0, 0.1).toFixed(3));
  }

  // ---- another sample rate keeps its pitch
  {
    bench.bank.add('test:sine441', sineSound(441, 1, 44100));
    const r = renderCase(bench, { sound: 'test:sine441', params: {}, notes: [[60, 1, 0, 0.5]], seconds: 0.5 });
    let crossings = 0;
    const a = Math.round(0.1 * PRINT_RATE), b = Math.round(0.4 * PRINT_RATE);
    for (let i = a + 1; i < b; i++) if (r.L[i - 1] < 0 && r.L[i] >= 0) crossings++;
    const hz = crossings / 0.3;
    const up = renderCase(bench, { sound: 'test:sine441', params: {}, notes: [[72, 1, 0, 0.5]], seconds: 0.5 });
    let c2 = 0;
    for (let i = a + 1; i < b; i++) if (up.L[i - 1] < 0 && up.L[i] >= 0) c2++;
    record(G, 'A sound made at 44100 a second plays at its own pitch on a 48000 engine, and an octave up an octave higher', Math.abs(hz - 441) < 5 && Math.abs(c2 / 0.3 - 882) < 8,
      'root key: ' + hz.toFixed(0) + ' Hz (441), an octave up: ' + (c2 / 0.3).toFixed(0) + ' Hz (882)');
  }

  // ---- pitching up does not fold harsh tones down
  {
    bench.bank.add('test:high', sineSound(10000, 0.5, PRINT_RATE, 0.5));
    const clean = renderCase(bench, { sound: 'test:high', params: {}, notes: [[84, 1, 0, 0.4]], seconds: 0.4 });
    const only = sineSound(10000, 0.5, PRINT_RATE, 0.5);
    only.levels = only.levels.slice(0, 1);
    bench.bank.add('test:highRaw', only);
    const raw = renderCase(bench, { sound: 'test:highRaw', params: {}, notes: [[84, 1, 0, 0.4]], seconds: 0.4 });
    const a = rms(clean.L, 0.05, 0.35);
    const b = rms(raw.L, 0.05, 0.35);
    const db = 20 * Math.log10(Math.max(1e-9, a) / Math.max(1e-9, b));
    record(G, 'Pitching up two octaves: a 10 kHz tone (40 kHz, above what can sound) is filtered away instead of folding back as an 8 kHz tone', db < -30,
      'folded tone ' + db.toFixed(1) + ' dB against reading the sound itself (' + b.toFixed(3) + ' without the copies, ' + a.toExponential(1) + ' with)');
  }

  // ---- the kit
  {
    const plain = renderKit(bench, {}, {});
    const pads = defs.drums.pads.map((p) => p.id);
    const song = createSong(defs);
    applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'K', 0) }, defs);
    const kick = new DrumTrack('k', PRINT_RATE, bench.numbers, defs.drums, bench.numbers.modBlock);
    kick.load(song.tracks.k);
    const notes = [[36, 1, 0], [36 + pads.indexOf('snare'), 0.9, 0.25], [36 + pads.indexOf('hatOpen'), 1, 0.5], [36 + pads.indexOf('hatClosed'), 0.8, 0.7], [36 + pads.indexOf('snare'), 0.5, 0.9], [36, 0.7, 1]];
    const before = runTrack(kick, eventsOf(notes), Math.round(1.6 * PRINT_RATE), bench.numbers.modBlock);
    const same = printOf(plain.L, plain.R).hash === printOf(before.L, before.R).hash;
    record(G, 'A kit whose pads have no sound entry plays exactly as a kit without a sound bank (bit for bit)', same, same ? 'the same' : 'different');
    // Only the kick plays a bank sound: hitting the snare alone is the same as before.
    const kit2 = createSong(defs);
    applyEdit(kit2, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'K', 0) }, defs);
    applyEdit(kit2, { op: 'padSound', trackId: 'k', pad: 'kick', sound: { kind: 'builtin', id: 'kick-long' } }, defs);
    const t2 = new DrumTrack('k', PRINT_RATE, bench.numbers, defs.drums, bench.numbers.modBlock, bench.bank);
    t2.load(kit2.tracks.k);
    const snareOnly = [[36 + pads.indexOf('snare'), 0.9, 0], [36 + pads.indexOf('snare'), 0.5, 0.3]];
    const a = runTrack(t2, eventsOf(snareOnly), Math.round(0.8 * PRINT_RATE), bench.numbers.modBlock);
    const t3 = new DrumTrack('k', PRINT_RATE, bench.numbers, defs.drums, bench.numbers.modBlock);
    t3.load(song.tracks.k);
    const b = runTrack(t3, eventsOf(snareOnly), Math.round(0.8 * PRINT_RATE), bench.numbers.modBlock);
    const kickHit = runTrack(t2, eventsOf([[36, 1, 0]]), Math.round(0.3 * PRINT_RATE), bench.numbers.modBlock);
    const kickJump = maxJump(kickHit.L, kickHit.R, 1, 64);
    record(G, 'A pad with a bank sound plays it; the other pads are untouched', printOf(a.L, a.R).hash === printOf(b.L, b.R).hash && rms(kickHit.L, 0, 0.2) > 0.05 && kickJump < 0.3,
      'snare the same: ' + (printOf(a.L, a.R).hash === printOf(b.L, b.R).hash) + ', kick level ' + rms(kickHit.L, 0, 0.2).toFixed(3) + ', first samples\' biggest jump ' + kickJump.toFixed(3));
    // Choke: the closed hat cuts the open hat, also when the open hat plays a bank sound.
    const chokeSong = createSong(defs);
    applyEdit(chokeSong, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'K', 0) }, defs);
    applyEdit(chokeSong, { op: 'padSound', trackId: 'k', pad: 'hatOpen', sound: { kind: 'builtin', id: 'cymbal' } }, defs);
    const t4 = new DrumTrack('k', PRINT_RATE, bench.numbers, defs.drums, bench.numbers.modBlock, bench.bank);
    t4.load(chokeSong.tracks.k);
    const open = 36 + pads.indexOf('hatOpen');
    const closed = 36 + pads.indexOf('hatClosed');
    const ring = runTrack(t4, eventsOf([[open, 1, 0]]), Math.round(1 * PRINT_RATE), bench.numbers.modBlock);
    const t5 = new DrumTrack('k', PRINT_RATE, bench.numbers, defs.drums, bench.numbers.modBlock, bench.bank);
    t5.load(chokeSong.tracks.k);
    const cut = runTrack(t5, eventsOf([[open, 1, 0], [closed, 0.001, 0.3]]), Math.round(1 * PRINT_RATE), bench.numbers.modBlock);
    const ringing = rms(ring.L, 0.5, 0.9);
    const stopped = rms(cut.L, 0.5, 0.9);
    record(G, 'Choke groups reach a pad that plays a bank sound: the closed hat stops the open hat\'s cymbal sound', ringing > 0.005 && stopped < ringing * 0.05,
      'level after 0.5 s: alone ' + ringing.toFixed(4) + ', cut ' + stopped.toExponential(1));
  }

  // ---- the edits and the bank's messages, straight
  {
    const s = createSong(defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 's', 'S', 0) }, defs);
    const t = s.tracks.s;
    const ok = t.kind === 'sampler' && soundKey(t.sound) === 'builtin:' + defs.sampler.defaultSound && Object.keys(t.params).length === defs.sampler.params.length
      && applyEdit(s, { op: 'trackSet', trackId: 's', key: 'sound', value: { kind: 'builtin', id: 'nope' } }, defs) === null
      && defs.presets.sampler.length >= 6 && defs.presets.sampler.every((p) => p.sound && defs.sounds.byId[p.sound.id]);
    record(G, 'A new sampler starts on the data\'s default sound with every param; an unknown sound is refused; every sampler preset names a built-in sound', ok,
      defs.sampler.params.length + ' params, ' + defs.presets.sampler.length + ' presets, default sound ' + defs.sampler.defaultSound);
  }

  return { prints: now, chain, makeMs: bench.ms };
}
