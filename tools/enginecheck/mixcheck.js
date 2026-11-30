// Checks for the mixer and effects round: the music of an old song still sounds the same, and every
// setting that was added does what its name says, measured on sound made into memory (never the
// speakers).
//   - an old-format song file is refused with the plain reason (old songs are not opened since
//     song format 4), and the same music written as a format 4 song "sounds the same", checked
//     twice against recordings made before the settings were added: the effects and the mixer
//     alone over test signals (fxprint.js; nothing but effect and mixer code can make it fail),
//     and the whole song with its synths and drums (oldsong.js; it hears every part of the engine),
//   - mix on the EQ, the pump and the utility; widths of the EQ's low and high band,
//   - the compressor's knee, its "listen to" (sidechain) and its gain-reduction meter,
//   - the reverb's low cut and high cut,
//   - the utility's mono, invert and swap,
//   - a left and a right level per track, and the master limiter's report.
// The EQ is also measured against the maths its picture is drawn with (input/fxMath.js).

import { createSong, createTrack, createEffect, slotEffects, FORMAT, panGainLeft, panGainRight } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { cleanSong, songRefusal, REFUSAL_TEXT } from '../../song/validate.js';
import { eqShape, eqCurveDb, reductionDb } from '../../input/fxMath.js';
import { oldSongRaw, sameSongNow, oldSongEvents, fingerprint, compareFingerprints, OLD_SONG_SECONDS } from './oldsong.js';
import { fxFingerprint } from './fxprint.js';
import { EffectChain } from '../../engine/dsp/fx/chain.js';
import { TrackStrip, MasterStage } from '../../engine/dsp/mixer.js';
import { SynthShared } from '../../engine/dsp/synthTrack.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {import('../../engine/messages.js').TimedEvent} TimedEvent */
/** @typedef {(group: string, name: string, pass: boolean, detail: string) => void} Record */

const G = 'Mixer and effects';
const T = 't1';
/** A plain steady tone, and a note that holds. */
const SINE = { 'osc1.pos': 0, 'osc1.random': 0, 'env1.attack': 2, 'env1.release': 60 };

/**
 * A song with tracks at full volume and centre pan, so a track's meter is what its effects put out.
 * @param {Defs} defs
 * @param {{id: string, kind: 'synth'|'drums', params?: Object<string, number>, effects?: any[], pan?: number, mute?: boolean}[]} tracks
 * @returns {Song}
 */
function songOf(defs, tracks) {
  const song = createSong(defs);
  song.mixer[0].volume = 1;
  tracks.forEach((t, i) => {
    const track = createTrack(defs, t.kind, t.id, t.id, i);
    Object.assign(track.params, t.params || {});
    track.volume = 1;
    track.pan = t.pan || 0;
    track.mute = !!t.mute;
    track.effects = t.effects || [];
    if (applyEdit(song, { op: 'trackAdd', track, index: i }, defs) === null) throw new Error('trackAdd refused for ' + t.id);
  });
  return song;
}

/**
 * @param {Defs} defs
 * @param {string} type
 * @param {string} id
 * @param {Object<string, number>} [params]
 * @param {string} [link]
 * @returns {any}
 */
function fx(defs, type, id, params, link) {
  const e = createEffect(defs, type, id);
  if (!e) throw new Error('no effect type ' + type);
  Object.assign(e.params, params || {});
  if (link) e.link = link;
  return e;
}

/**
 * One held note.
 * @param {number} pitch
 * @param {number} on
 * @param {number} off
 * @param {string} [trackId]
 * @returns {TimedEvent[]}
 */
function note(pitch, on, off, trackId) {
  return [
    { time: on, type: 'noteOn', trackId: trackId || T, pitch, vel: 0.9 },
    { time: off, type: 'noteOff', trackId: trackId || T, pitch },
  ];
}

/**
 * RMS of one channel between two times.
 * @param {AudioBuffer} b
 * @param {number} from
 * @param {number} to
 * @param {number} [ch]
 * @returns {number}
 */
function rms(b, from, to, ch) {
  const d = b.getChannelData(ch || 0);
  const a = Math.round(from * b.sampleRate);
  const z = Math.min(d.length, Math.round(to * b.sampleRate));
  let s = 0;
  for (let i = a; i < z; i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.max(1, z - a));
}

/**
 * The loudest sample of one channel between two times.
 * @param {AudioBuffer} b
 * @param {number} from
 * @param {number} to
 * @param {number} ch
 * @returns {number}
 */
function peak(b, from, to, ch) {
  const d = b.getChannelData(ch);
  let m = 0;
  for (let i = Math.round(from * b.sampleRate); i < Math.min(d.length, Math.round(to * b.sampleRate)); i++) m = Math.max(m, Math.abs(d[i]));
  return m;
}

/**
 * The biggest difference between two renders, or between two channels of one, from a time on.
 * @param {Float32Array} a
 * @param {Float32Array} b
 * @param {number} [from]  samples
 * @param {number} [sign]  -1 to compare a with minus b
 * @returns {number}
 */
function diff(a, b, from, sign) {
  let m = 0;
  const s = sign === -1 ? -1 : 1;
  for (let i = from || 0; i < Math.min(a.length, b.length); i++) m = Math.max(m, Math.abs(a[i] - s * b[i]));
  return m;
}

/**
 * The biggest jump from one sample to the next between two times (clicks show here).
 * @param {AudioBuffer} b
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
function maxStep(b, from, to) {
  let m = 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = Math.round(from * b.sampleRate) + 1; i < Math.min(d.length, Math.round(to * b.sampleRate)); i++) m = Math.max(m, Math.abs(d[i] - d[i - 1]));
  }
  return m;
}

/**
 * @param {number} x
 * @returns {number}
 */
function db(x) {
  return 20 * Math.log10(Math.max(1e-12, x));
}

/**
 * @param {number} midi
 * @returns {number}
 */
function hz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {Record} record
 * @param {(text: string) => void} say   shows what is being checked
 * @param {boolean} [oldOnly]   only the old-song checks at the top (page.js ?only=old)
 * @returns {Promise<void>}
 */
export async function checkMixRound(engine, defs, record, say, oldOnly) {
  /**
   * A tone through one chain of effects.
   * @param {any[]} effects
   * @param {number} pitch
   * @param {number} [seconds]
   * @param {TimedEvent[]} [extra]
   * @returns {Promise<{buffer: AudioBuffer, meters: any[], problems: string[]}>}
   */
  const tone = (effects, pitch, seconds, extra) => {
    const len = seconds || 0.8;
    return engine.renderOfflineDetailed(defs, songOf(defs, [{ id: T, kind: 'synth', params: SINE, effects }]), [...note(pitch, 0, len - 0.1), ...(extra || [])], len);
  };

  // ---- an old song sounds the same
  say('An old song…');
  try {
    const then = await (await fetch(new URL('./oldsong.recorded.json', import.meta.url))).json();
    // The old file itself (song format 1) is not opened any more, and says why in plain words.
    const old = oldSongRaw();
    const reason = songRefusal(old);
    record(G, 'An old-format song file (format 1) is refused by cleanSong alone with the plain reason (the open paths convert it: group "convert")', cleanSong(old, defs) === null && reason === 'old' && typeof REFUSAL_TEXT.old === 'string' && REFUSAL_TEXT.old.length > 10,
      'cleanSong: ' + (cleanSong(old, defs) === null ? 'refused' : 'OPENED') + ', reason "' + reason + '": ' + (reason ? REFUSAL_TEXT[reason] : '(none)'));
    // The same music written the way of today's format (5): this is what the recordings are compared with.
    const song = cleanSong(sameSongNow(), defs);
    if (!song) throw new Error('the format ' + FORMAT + ' song with the old music could not be opened');
    const eq = song.tracks.bass.effects.find((e) => e.type === 'eq');
    record(G, 'The same music as a song of today\'s format opens, and its effects get the new settings at values that change nothing',
      !!eq && eq.params.mix === 1 && eq.params.lowWidth === 1 && song.tracks.bass.effects.find((e) => e.type === 'compressor').params.knee === 6
      && slotEffects(song.mixer[0]).find((e) => e.type === 'reverb').params.lowCut === 20 && slotEffects(song.mixer[0]).find((e) => e.type === 'utility').params.swap === 0
      && song.tracks.bass.effects.find((e) => e.type === 'pump').link === 'drums' && song.trackOrder.join() === 'bass,keys,drums',
      'format ' + song.format + ', EQ mix ' + (eq ? eq.params.mix : '?') + ', the bass pump listens to "' + song.tracks.bass.effects.find((e) => e.type === 'pump').link + '"');
    // The effects and the mixer alone, over test signals: no instrument takes part.
    const fxThen = await (await fetch(new URL('./fxprint.recorded.json', import.meta.url))).json();
    const numbers = (await (await fetch(new URL('../../data/tuning.json', import.meta.url))).json()).engine;
    const fc = compareFingerprints(fxFingerprint({ EffectChain, TrackStrip, MasterStage, SynthShared }, song, numbers), fxThen);
    record(G, 'The effects and the mixer alone treat the old song\'s music exactly as before the new settings (all eight effect types, a linked pump, a master chain, the limiter)', fc.same,
      fc.exact ? 'every sample the same, bit for bit (fingerprint ' + fxThen.hash + ')'
        : 'not bit for bit; biggest difference between stored samples ' + fc.worst.toExponential(2) + (fc.same ? ' (rounding of another PC or browser)' : ''));
    // The whole old song, synths and drums included.
    const r = await engine.renderOfflineDetailed(defs, song, oldSongEvents(), OLD_SONG_SECONDS);
    const c = compareFingerprints(fingerprint(r.buffer), then);
    record(G, 'The whole old song\'s music as a song of today\'s format (synths, drums, effects, mixer) sounds exactly as the old song did when it was recorded', c.same && r.problems.length === 0,
      c.exact ? 'every sample the same, bit for bit (fingerprint ' + then.hash + ')'
        : 'not bit for bit; biggest difference between stored samples ' + c.worst.toExponential(2)
          + (c.same ? ' (rounding of another PC or browser)' : fc.same ? '. The effects and the mixer alone are unchanged (the check above), so a synth or the drum machine now sounds different in an old song' : ''));
  } catch (err) {
    record(G, 'An old song sounds exactly as it did before the new settings', false, String(err));
  }
  if (oldOnly) return;

  // ---- EQ: mix, widths, and the picture's maths
  say('EQ mix and widths…');
  const plain = await tone([], 83);
  const eqOff = await tone([fx(defs, 'eq', 'e', { midGain: 12, mix: 0 })], 83);
  const d0 = Math.max(diff(plain.buffer.getChannelData(0), eqOff.buffer.getChannelData(0)), diff(plain.buffer.getChannelData(1), eqOff.buffer.getChannelData(1)));
  record(G, 'EQ: mix at 0% is the sound without the EQ, exactly', d0 === 0, 'biggest difference ' + d0);
  const base = rms(plain.buffer, 0.3, 0.6);
  for (const mix of [0.5, 1]) {
    const p = { midFreq: 1000, midGain: 12, midWidth: 1, mix };
    const r = await tone([fx(defs, 'eq', 'e', p)], 83);
    const got = db(rms(r.buffer, 0.3, 0.6) / base);
    const want = eqCurveDb(eqShape(Object.assign({}, defs.effects.types.eq.params.reduce((o, d) => { o[d.id] = d.default; return o; }, /** @type {any} */ ({})), p), 48000), hz(83));
    record(G, 'EQ: +12 dB at 1 kHz with the mix at ' + Math.round(mix * 100) + '% lifts a 988 Hz tone as its picture says', Math.abs(got - want) < 0.3,
      'measured ' + got.toFixed(2) + ' dB, picture ' + want.toFixed(2) + ' dB');
  }
  const defaults = defs.effects.types.eq.params.reduce((o, d) => { o[d.id] = d.default; return o; }, /** @type {any} */ ({}));
  /** @type {number[]} */
  const lows = [];
  const plainLow = rms((await tone([], 67)).buffer, 0.3, 0.6);
  for (const width of [0.4, 1, 3]) {
    const p = { lowFreq: 200, lowGain: 12, lowWidth: width };
    const r = await tone([fx(defs, 'eq', 'e', p)], 67);
    const got = db(rms(r.buffer, 0.3, 0.6) / plainLow);
    const want = eqCurveDb(eqShape(Object.assign({}, defaults, p), 48000), hz(67));
    lows.push(got);
    record(G, 'EQ: low band +12 dB at 200 Hz, width ' + width + ': a 392 Hz tone is lifted as its picture says', Math.abs(got - want) < 0.3,
      'measured ' + got.toFixed(2) + ' dB, picture ' + want.toFixed(2) + ' dB');
  }
  record(G, 'EQ: a wider low band reaches further up (392 Hz is lifted more)', lows[0] < lows[1] - 0.5 && lows[1] < lows[2] - 0.5, lows.map((x) => x.toFixed(2)).join(' < ') + ' dB');
  /** @type {number[]} */
  const highs = [];
  const plainHigh = rms((await tone([], 84)).buffer, 0.3, 0.6);
  for (const width of [0.4, 3]) {
    const p = { highFreq: 2500, highGain: -12, highWidth: width };
    const r = await tone([fx(defs, 'eq', 'e', p)], 84);
    const got = db(rms(r.buffer, 0.3, 0.6) / plainHigh);
    const want = eqCurveDb(eqShape(Object.assign({}, defaults, p), 48000), hz(84));
    highs.push(got);
    record(G, 'EQ: high band -12 dB at 2.5 kHz, width ' + width + ': a 1047 Hz tone is cut as its picture says', Math.abs(got - want) < 0.3,
      'measured ' + got.toFixed(2) + ' dB, picture ' + want.toFixed(2) + ' dB');
  }
  record(G, 'EQ: a wider high band reaches further down (1047 Hz is cut more)', highs[1] < highs[0] - 0.5, highs.map((x) => x.toFixed(2)).join(' and ') + ' dB');

  // ---- pump: mix
  say('Pump mix…');
  const pumpAt = async (/** @type {number} */ mix) => (await tone([fx(defs, 'pump', 'p', { depth: 1, rate: 2, release: 300, shape: 0, mix })], 60, 2.3)).buffer;
  const noPump = (await tone([], 60, 2.3)).buffer;
  const p0 = await pumpAt(0);
  const dp = diff(noPump.getChannelData(0), p0.getChannelData(0));
  record(G, 'Pump: mix at 0% is the sound without the pump, exactly', dp === 0, 'biggest difference ' + dp);
  const full = rms(noPump, 1.004, 1.012);
  const half = rms(await pumpAt(0.5), 1.004, 1.012) / full;
  const whole = rms(await pumpAt(1), 1.004, 1.012) / full;
  record(G, 'Pump: full depth right after the beat is near silence at 100% mix and about half level at 50%', whole < 0.1 && half > 0.42 && half < 0.6,
    'level after the beat: ' + whole.toFixed(3) + ' at 100%, ' + half.toFixed(3) + ' at 50%');

  // ---- compressor: knee, gain-reduction meter, sidechain
  say('Compressor knee, meter and sidechain…');
  const steady = await tone([], 60, 1.2);
  const inPeak = Math.max(...steady.meters.filter((m) => m.frames > 0.5 * 48000 && m.frames < 1.0 * 48000).map((m) => m.tracks[T] || 0));
  const inDb = db(inPeak);
  /**
   * The compressor's own report late in the note (its smallest gain), and the sound's peak then.
   * @param {Object<string, number>} params
   * @returns {Promise<{gr: number, out: number}>}
   */
  const comp = async (params) => {
    // A quick release, so the louder start of the note is forgotten by the time it is measured.
    const r = await tone([fx(defs, 'compressor', 'c', Object.assign({ attack: 0.1, release: 60, makeup: 0, mix: 1 }, params))], 60, 1.2);
    const late = r.meters.filter((m) => m.frames > 0.6 * 48000 && m.frames < 1.0 * 48000);
    return { gr: Math.min(...late.map((m) => (m.gr && typeof m.gr.c === 'number' ? m.gr.c : NaN))), out: peak(r.buffer, 0.7, 1.0, 0) };
  };
  const hard = await comp({ threshold: inDb, ratio: 4, knee: 0 });
  const soft = await comp({ threshold: inDb, ratio: 4, knee: 12 });
  const softWant = Math.pow(10, -(0.75 * 12 / 8) / 20);
  record(G, 'Compressor: a tone that just reaches the threshold is left alone with no knee', hard.gr > 0.995, 'smallest gain ' + hard.gr.toFixed(4));
  record(G, 'Compressor: the same tone with a 12 dB knee is already turned down (1.1 dB at ratio 4)', Math.abs(soft.gr - softWant) < 0.02,
    'smallest gain ' + soft.gr.toFixed(4) + ', the knee formula says ' + softWant.toFixed(4));
  const deep = await comp({ threshold: inDb - 12, ratio: 4, knee: 0 });
  const deepWant = Math.pow(10, -9 / 20);
  record(G, 'Compressor: 12 dB over the threshold at ratio 4 is turned down by 9 dB', Math.abs(reductionDb(deep.gr) - 9) < 0.5,
    'meter says ' + reductionDb(deep.gr).toFixed(2) + ' dB (gain ' + deep.gr.toFixed(3) + ', expected ' + deepWant.toFixed(3) + ')');
  record(G, 'Compressor: the gain-reduction meter matches what the sound did', Math.abs(deep.out / inPeak - deep.gr) < 0.04,
    'sound peak fell to ' + (deep.out / inPeak).toFixed(3) + ' of what came in, the meter says ' + deep.gr.toFixed(3));

  /** @type {TimedEvent[]} */
  const kicks = [];
  for (let i = 0; i < 4; i++) kicks.push({ time: 0.5 + i * 0.5, type: 'noteOn', trackId: 'kick', pitch: 36, vel: 1 });
  /**
   * A pad with a compressor, next to a muted kick track.
   * @param {string} link
   * @returns {Promise<{buffer: AudioBuffer, meters: any[], problems: string[]}>}
   */
  const ducked = (link) => engine.renderOfflineDetailed(defs, songOf(defs, [
    { id: 'kick', kind: 'drums', mute: true },
    { id: T, kind: 'synth', params: SINE, effects: [fx(defs, 'compressor', 'c', { threshold: -30, ratio: 20, knee: 0, attack: 1, release: 120, makeup: 0, mix: 1 }, link)] },
  ]), [...note(60, 0, 2.4), ...kicks], 2.5);
  const own = await ducked('');
  const side = await ducked('kick');
  const under = (/** @type {AudioBuffer} */ b) => (rms(b, 1.01, 1.04) + rms(b, 1.51, 1.54)) / 2;
  const between = (/** @type {AudioBuffer} */ b) => (rms(b, 0.42, 0.48) + rms(b, 1.42, 1.48)) / 2;
  record(G, 'Compressor listening to a kick track (muted in the mix): the pad ducks under each kick and comes back', under(side.buffer) < between(side.buffer) * 0.5 && between(side.buffer) > 0.01,
    'under the kick ' + under(side.buffer).toFixed(4) + ', between kicks ' + between(side.buffer).toFixed(4));
  record(G, 'Compressor listening to itself: the kick track does not move it', Math.abs(under(own.buffer) / between(own.buffer) - 1) < 0.05,
    'under the kick ' + under(own.buffer).toFixed(4) + ', between kicks ' + between(own.buffer).toFixed(4));
  const sideGr = Math.min(...side.meters.map((m) => (m.gr && typeof m.gr.c === 'number' ? m.gr.c : 1)));
  const restGr = Math.max(...side.meters.filter((m) => m.frames > 0.42 * 48000 && m.frames < 0.48 * 48000).map((m) => (m.gr ? m.gr.c : 0)));
  record(G, 'Compressor listening to a kick: its meter shows the ducking, and rest between kicks', sideGr < 0.5 && restGr > 0.95,
    'smallest gain under a kick ' + sideGr.toFixed(3) + ', between kicks ' + restGr.toFixed(3));

  // ---- reverb: low cut and high cut
  say('Reverb cuts…');
  const wetOnly = { mix: 1, decay: 1.5, size: 0.6, damp: 20000 };
  const lowFull = rms((await tone([fx(defs, 'reverb', 'r', wetOnly)], 36, 1.2)).buffer, 0.4, 1.0);
  const lowCut = rms((await tone([fx(defs, 'reverb', 'r', Object.assign({ lowCut: 1000 }, wetOnly))], 36, 1.2)).buffer, 0.4, 1.0);
  record(G, 'Reverb: a low cut at 1 kHz takes a 65 Hz note out of the reverb', lowCut < lowFull * 0.1 && lowFull > 0.005,
    'reverb level ' + lowFull.toFixed(4) + ' without, ' + lowCut.toFixed(5) + ' with the cut');
  const highFull = rms((await tone([fx(defs, 'reverb', 'r', wetOnly)], 108, 1.2)).buffer, 0.4, 1.0);
  const highCut = rms((await tone([fx(defs, 'reverb', 'r', Object.assign({ highCut: 1000 }, wetOnly))], 108, 1.2)).buffer, 0.4, 1.0);
  record(G, 'Reverb: a high cut at 1 kHz takes a 4.2 kHz note out of the reverb', highCut < highFull * 0.15 && highFull > 0.002,
    'reverb level ' + highFull.toFixed(4) + ' without, ' + highCut.toFixed(5) + ' with the cut');
  const dryKept = rms((await tone([fx(defs, 'reverb', 'r', { mix: 0, lowCut: 1000, highCut: 1000 })], 36, 0.8)).buffer, 0.3, 0.6) / rms((await tone([], 36, 0.8)).buffer, 0.3, 0.6);
  record(G, 'Reverb: the cuts leave the dry sound alone', Math.abs(dryKept - 1) < 0.01, 'dry level with both cuts: ' + dryKept.toFixed(4) + ' of the sound without a reverb');

  // ---- utility: mono, invert, swap, mix
  say('Utility switches…');
  const from = Math.round(0.2 * 48000);
  const right = fx(defs, 'utility', 'u1', { pan: 1 });
  const rightOnly = (await tone([right], 60)).buffer;
  record(G, 'Utility: pan fully right leaves the left side silent (the starting point of the next checks)', peak(rightOnly, 0.2, 0.6, 0) < 1e-6 && peak(rightOnly, 0.2, 0.6, 1) > 0.01,
    'left ' + peak(rightOnly, 0.2, 0.6, 0).toExponential(1) + ', right ' + peak(rightOnly, 0.2, 0.6, 1).toFixed(3));
  const mono = (await tone([right, fx(defs, 'utility', 'u2', { mono: 1 })], 60)).buffer;
  const monoDiff = diff(mono.getChannelData(0), mono.getChannelData(1), from);
  record(G, 'Utility: mono makes left and right the same, at half of the one-sided sound', monoDiff < 1e-7 && Math.abs(peak(mono, 0.2, 0.6, 0) / peak(rightOnly, 0.2, 0.6, 1) - 0.5) < 0.01,
    'left and right differ by ' + monoDiff.toExponential(1) + ', level ' + (peak(mono, 0.2, 0.6, 0) / peak(rightOnly, 0.2, 0.6, 1)).toFixed(3));
  const swapped = (await tone([right, fx(defs, 'utility', 'u2', { swap: 1 })], 60)).buffer;
  record(G, 'Utility: swap puts the right side on the left', peak(swapped, 0.2, 0.6, 1) < 1e-6 && diff(swapped.getChannelData(0), rightOnly.getChannelData(1), from) < 1e-7,
    'left ' + peak(swapped, 0.2, 0.6, 0).toFixed(3) + ', right ' + peak(swapped, 0.2, 0.6, 1).toExponential(1));
  const centre = (await tone([], 60)).buffer;
  const invL = (await tone([fx(defs, 'utility', 'u', { invertL: 1 })], 60)).buffer;
  const invR = (await tone([fx(defs, 'utility', 'u', { invertR: 1 })], 60)).buffer;
  record(G, 'Utility: invert left turns the left side upside down and leaves the right', diff(invL.getChannelData(0), centre.getChannelData(0), from, -1) < 1e-7 && diff(invL.getChannelData(1), centre.getChannelData(1), from) < 1e-7,
    'left + original ' + diff(invL.getChannelData(0), centre.getChannelData(0), from, -1).toExponential(1) + ', right - original ' + diff(invL.getChannelData(1), centre.getChannelData(1), from).toExponential(1));
  record(G, 'Utility: invert right turns the right side upside down and leaves the left', diff(invR.getChannelData(1), centre.getChannelData(1), from, -1) < 1e-7 && diff(invR.getChannelData(0), centre.getChannelData(0), from) < 1e-7,
    'right + original ' + diff(invR.getChannelData(1), centre.getChannelData(1), from, -1).toExponential(1));
  const utilOff = (await tone([fx(defs, 'utility', 'u', { gain: -12, pan: 0.5, width: 0, mix: 0 })], 60)).buffer;
  const du = Math.max(diff(utilOff.getChannelData(0), centre.getChannelData(0)), diff(utilOff.getChannelData(1), centre.getChannelData(1)));
  record(G, 'Utility: mix at 0% is the sound without the utility, exactly', du === 0, 'biggest difference ' + du);
  const utilHalf = rms((await tone([fx(defs, 'utility', 'u', { gain: -36, mix: 0.5 })], 60)).buffer, 0.3, 0.6) / rms(centre, 0.3, 0.6);
  record(G, 'Utility: mix at 50% is half way between the sound and the changed sound', Math.abs(utilHalf - (0.5 + 0.5 * Math.pow(10, -36 / 20))) < 0.01, 'level ' + utilHalf.toFixed(3) + ' with the gain at -36 dB');
  const flips = [];
  for (const key of ['swap', 'invertL', 'mono']) flips.push({ time: 0.3 + flips.length * 0.1, type: /** @type {'edit'} */ ('edit'), edit: { op: 'fxSet', trackId: T, fxId: 'u', key, value: 1 } });
  flips.push({ time: 0.6, type: /** @type {'edit'} */ ('edit'), edit: { op: 'fxSet', trackId: T, fxId: 'u', key: 'swap', value: 0 } });
  const flipped = await tone([fx(defs, 'utility', 'u', { pan: 0.4 })], 60, 0.9, flips);
  const calm = maxStep((await tone([fx(defs, 'utility', 'u', { pan: 0.4 })], 60, 0.9)).buffer, 0.15, 0.75);
  record(G, 'Utility: flipping swap, invert and mono while a tone plays does not click', maxStep(flipped.buffer, 0.15, 0.75) <= calm * 2 + 0.002 && flipped.problems.length === 0,
    'biggest step ' + maxStep(flipped.buffer, 0.15, 0.75).toFixed(4) + ' vs steady ' + calm.toFixed(4));

  // ---- the meters: left and right per track, and the limiter's report
  say('Left and right meters, limiter…');
  /**
   * The loudest left and right level a track's meter showed.
   * @param {number} pan
   * @returns {Promise<number[]>}
   */
  const sides = async (pan) => {
    const r = await engine.renderOfflineDetailed(defs, songOf(defs, [{ id: T, kind: 'synth', params: SINE, pan }]), note(60, 0, 0.5), 0.6);
    return [Math.max(...r.meters.map((m) => (m.tracksL && m.tracksL[T]) || 0)), Math.max(...r.meters.map((m) => (m.tracksR && m.tracksR[T]) || 0))];
  };
  const left = await sides(-1);
  const mid = await sides(0);
  const part = await sides(0.5);
  record(G, 'A track panned fully left shows on the left meter only', left[0] > 0.01 && left[1] < 1e-6, 'left ' + left[0].toFixed(3) + ', right ' + left[1].toExponential(1));
  record(G, 'A centred track shows the same on both meters', mid[0] > 0.01 && Math.abs(mid[0] - mid[1]) < 1e-6, 'left ' + mid[0].toFixed(3) + ', right ' + mid[1].toFixed(3));
  // A new song turns pans by the even-loudness law (song format 9): half right is left x0.541, right x1.307.
  const wantHalf = panGainLeft(0.5, true) / panGainRight(0.5, true);
  record(G, 'A track panned half right shows the left side at ' + wantHalf.toFixed(3) + ' of the right (the even-loudness pan law of a new song)', Math.abs(part[0] / part[1] - wantHalf) < 0.02, 'left ' + part[0].toFixed(3) + ', right ' + part[1].toFixed(3));
  const loud = songOf(defs, [{ id: T, kind: 'synth', params: SINE }]);
  loud.mixer[0].volume = 1.5;
  loud.tracks[T].volume = 1.5;
  const lr = await engine.renderOfflineDetailed(defs, loud, [60, 64, 67, 72].flatMap((p) => note(p, 0, 0.5)), 0.7);
  const quiet = await engine.renderOfflineDetailed(defs, songOf(defs, [{ id: T, kind: 'synth', params: SINE }]), note(60, 0, 0.5), 0.7);
  const loudLimit = Math.min(...lr.meters.map((m) => m.limit));
  const quietLimit = Math.min(...quiet.meters.map((m) => m.limit));
  record(G, 'The master limiter says when it is working (the mixer lights its sign from this)', loudLimit < 0.9 && quietLimit === 1 && peak(lr.buffer, 0, 0.7, 0) <= 0.981,
    'smallest gain: loud mix ' + loudLimit.toFixed(3) + ', quiet mix ' + quietLimit + '; loud mix peak ' + peak(lr.buffer, 0, 0.7, 0).toFixed(3));
}
