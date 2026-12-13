// Checks for the numbered mixer tracks of song format 5 (stage 2a), on sound made into memory
// (never the speakers):
//   - an instrument on an empty mixer track at 0 dB sounds exactly as on the master,
//   - two instruments sharing a mixer track go through its slots in slot order: an effect in slot 3
//     and one in slot 8 (as the screens count) sound different when they swap places,
//   - a slot's mix: 0 is exactly the effect switched off, 0.5 is exactly half way, 1 is all of it,
//   - an effect in a master slot,
//   - mute and solo on mixer tracks (a solo also silences what plays straight into the master),
//   - a pump in a mixer slot following another mixer track, a compressor in a slot reporting its
//     turn-down, and the per-mixer-track meters.
// The renders are also fingerprinted. mixtracks.recorded.json holds the fingerprints as the engine
// of stage 2a made them (the first engine with mixer tracks), so a later change that alters how a
// mixer track sounds shows up. Re-record only on purpose (GAME.debug.engineCheck.mixPrints()).

import { createSong, createTrack, createSlotEffect } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { fingerprint, compareFingerprints } from './oldsong.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {import('../../engine/messages.js').TimedEvent} TimedEvent */
/** @typedef {(group: string, name: string, pass: boolean, detail: string) => void} Record */

const G = 'Mixer tracks (song format 5)';
const RATE = 48000;
const SECONDS = 1.6;
/** A plain tone that holds (no random start, so every render is the same). */
const TONE = { 'osc1.pos': 0, 'osc1.random': 0, 'env1.attack': 2, 'env1.release': 60 };

/**
 * A song: a synth 'a', a drum track 'd' and a second synth 'b', each on the mixer track given (or
 * left out), at full volume.
 * @param {Defs} defs
 * @param {Object<string, number>} routes   track id -> mixer number; a track not named is left out
 * @returns {Song}
 */
function songOf(defs, routes) {
  const song = createSong(defs);
  let i = 0;
  for (const id of ['a', 'd', 'b']) {
    if (!(id in routes)) continue;
    const t = createTrack(defs, id === 'd' ? 'drums' : 'synth', id, id, i);
    if (id !== 'd') Object.assign(t.params, TONE);
    t.volume = 1;
    if (applyEdit(song, { op: 'trackAdd', track: t, index: i }, defs) === null) throw new Error('trackAdd refused');
    if (routes[id] !== 0 && applyEdit(song, { op: 'trackSet', trackId: id, key: 'mixer', value: routes[id] }, defs) === null) throw new Error('trackSet mixer refused');
    i++;
  }
  return song;
}

/**
 * Apply an edit or throw.
 * @param {Song} song
 * @param {Object} edit
 * @param {Defs} defs
 * @returns {void}
 */
function must(song, edit, defs) {
  if (applyEdit(song, edit, defs) === null) throw new Error('edit refused: ' + JSON.stringify(edit).slice(0, 120));
}

/**
 * A slot effect with some params set.
 * @param {Defs} defs
 * @param {string} type
 * @param {string} id
 * @param {Object<string, number>} params
 * @param {Object} [extra]   on, mix, link
 * @returns {any}
 */
function slotFx(defs, type, id, params, extra) {
  const fx = createSlotEffect(defs, type, id);
  if (!fx) throw new Error('no effect type ' + type);
  Object.assign(fx.params, params);
  return Object.assign(fx, extra || {});
}

/**
 * The notes: a held chord on 'a', a line on 'b', a beat on 'd' (whichever are in the song).
 * @returns {TimedEvent[]}
 */
function events() {
  /** @type {TimedEvent[]} */
  const ev = [];
  for (const p of [48, 55, 60]) {
    ev.push({ time: 0.05, type: 'noteOn', trackId: 'a', pitch: p, vel: 0.5 });
    ev.push({ time: 1.1, type: 'noteOff', trackId: 'a', pitch: p });
  }
  for (const [p, t] of [[67, 0.1], [72, 0.6]]) {
    ev.push({ time: t, type: 'noteOn', trackId: 'b', pitch: p, vel: 0.4 });
    ev.push({ time: t + 0.35, type: 'noteOff', trackId: 'b', pitch: p });
  }
  // The kick and the clap (item 149 regrouped the pads: the clap was 38 when this was recorded, now 40).
  for (let k = 0; k < 6; k++) ev.push({ time: 0.1 + k * 0.25, type: 'noteOn', trackId: 'd', pitch: k % 2 === 0 ? 36 : 40, vel: 0.9 });
  return ev.sort((x, y) => x.time - y.time);
}

/**
 * The biggest difference between two renders, both channels.
 * @param {AudioBuffer} x
 * @param {AudioBuffer} y
 * @returns {number}
 */
function maxDiff(x, y) {
  let m = 0;
  for (let ch = 0; ch < 2; ch++) {
    const a = x.getChannelData(ch), b = y.getChannelData(ch);
    for (let i = 0; i < Math.min(a.length, b.length); i++) { const d = Math.abs(a[i] - b[i]); if (d > m) m = d; }
  }
  return m;
}

/**
 * The biggest difference between a render and half way between two others.
 * @param {AudioBuffer} half
 * @param {AudioBuffer} x
 * @param {AudioBuffer} y
 * @returns {number}
 */
function halfDiff(half, x, y) {
  let m = 0;
  for (let ch = 0; ch < 2; ch++) {
    const h = half.getChannelData(ch), a = x.getChannelData(ch), b = y.getChannelData(ch);
    for (let i = 0; i < h.length; i++) { const d = Math.abs(h[i] - (a[i] + b[i]) / 2); if (d > m) m = d; }
  }
  return m;
}

/**
 * RMS of the left channel between two times.
 * @param {AudioBuffer} b
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
function rms(b, from, to) {
  const d = b.getChannelData(0);
  let s = 0;
  const a = Math.round(from * b.sampleRate), z = Math.min(d.length, Math.round(to * b.sampleRate));
  for (let i = a; i < z; i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.max(1, z - a));
}

/**
 * @param {AudioBuffer} b
 * @returns {number}
 */
function peakOf(b) {
  let m = 0;
  for (let ch = 0; ch < 2; ch++) for (const v of b.getChannelData(ch)) { const a = v > 0 ? v : -v; if (a > m) m = a; }
  return m;
}

/**
 * Runs the checks, and returns today's fingerprints (for a new recording).
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {Record} record
 * @param {(text: string) => void} say
 * @returns {Promise<Object<string, any>>}
 */
export async function checkMixerTracks(engine, defs, record, say) {
  /** @type {Object<string, any>} */
  const prints = {};
  /** @type {string[]} */
  const problems = [];
  /**
   * Render a song with the notes; remember its fingerprint under a name.
   * @param {string} name
   * @param {Song} song
   * @param {TimedEvent[]} [extra]
   * @returns {Promise<{buffer: AudioBuffer, meters: any[]}>}
   */
  const render = async (name, song, extra) => {
    const r = await engine.renderOfflineDetailed(defs, song, events().concat(extra || []).sort((x, y) => x.time - y.time), SECONDS, RATE);
    problems.push(...r.problems);
    if (name) prints[name] = fingerprint(r.buffer);
    return r;
  };

  // ---- an empty mixer track at 0 dB changes nothing
  say('Mixer tracks: routing…');
  const onMaster = await render('', songOf(defs, { a: 0, d: 0 }));
  const onTrack = await render('', songOf(defs, { a: 3, d: 3 }));
  const routeDiff = maxDiff(onMaster.buffer, onTrack.buffer);
  record(G, 'Two instruments on an empty mixer track at 0 dB sound exactly as on the master', routeDiff === 0 && peakOf(onMaster.buffer) > 0.01, 'biggest difference ' + routeDiff + ', peak ' + peakOf(onMaster.buffer).toFixed(3));
  const busMeters = onTrack.meters.filter((m) => m.frames > 0.2 * RATE && m.frames < 1.0 * RATE);
  const m3 = Math.max(...busMeters.map((m) => (m.mixL ? m.mixL[3] : 0)));
  const m1 = Math.max(...busMeters.map((m) => (m.mixL ? m.mixL[1] : 0)));
  const sameAsMaster = busMeters.every((m) => m.mixL[0] === m.master[0] && m.mixR[0] === m.master[1]);
  record(G, 'The meters report each mixer track: mixer 3 (fed) moves, mixer 1 (nothing routed) stays at 0, index 0 is the master', m3 > 0.01 && m1 === 0 && sameAsMaster &&
    busMeters.length > 0 && busMeters[0].mixL.length === defs.limits.mixerTracks + 1,
  'mixer 3 peak ' + m3.toFixed(3) + ', mixer 1 peak ' + m1 + ', ' + (busMeters[0] ? busMeters[0].mixL.length : 0) + ' entries');

  // ---- two instruments sharing a mixer track, effects in slot 3 and slot 8: the order matters
  say('Mixer tracks: slot order…');
  // gen 1: the distortion's sound version these renders were recorded with (item 118 made a new
  // distortion version 2; version 1 must stay exactly as recorded).
  const dist = (/** @type {string} */ id) => slotFx(defs, 'distortion', id, { mode: 1, drive: 0.85, mix: 1, gen: 1 });
  const filt = (/** @type {string} */ id) => slotFx(defs, 'filter', id, { mode: 1, cutoff: 600, res: 0.7, mix: 1 });
  const shared = songOf(defs, { a: 1, d: 1 });
  must(shared, { op: 'mixFxPut', mixer: 1, slot: 2, effect: dist('s3') }, defs);
  must(shared, { op: 'mixFxPut', mixer: 1, slot: 7, effect: filt('s8') }, defs);
  const sharedR = await render('shared', shared);
  const swapped = songOf(defs, { a: 1, d: 1 });
  must(swapped, { op: 'mixFxPut', mixer: 1, slot: 2, effect: filt('s3') }, defs);
  must(swapped, { op: 'mixFxPut', mixer: 1, slot: 7, effect: dist('s8') }, defs);
  const swappedR = await render('swapped', swapped);
  const orderDiff = maxDiff(sharedR.buffer, swappedR.buffer);
  record(G, 'Two instruments share mixer track 1 with a distortion in slot 3 and a filter in slot 8; swapping the two changes the sound', orderDiff > 0.02 && peakOf(sharedR.buffer) > 0.01,
    'biggest difference ' + orderDiff.toFixed(4) + ' (distortion first: peak ' + peakOf(sharedR.buffer).toFixed(3) + ', filter first: ' + peakOf(swappedR.buffer).toFixed(3) + ')');
  // The swap made by a mixFxMove edit while it plays is the same sound as the swapped song from then on.
  const gapped = songOf(defs, { a: 1, d: 1 });
  must(gapped, { op: 'mixFxPut', mixer: 1, slot: 2, effect: dist('s3') }, defs);
  must(gapped, { op: 'mixFxPut', mixer: 1, slot: 5, effect: filt('s8') }, defs);
  const gappedR = await render('', gapped);
  const gapDiff = maxDiff(sharedR.buffer, gappedR.buffer);
  record(G, 'Gaps between slots do not matter: the same two effects in slots 3 and 6 sound exactly as in slots 3 and 8', gapDiff === 0, 'biggest difference ' + gapDiff);

  // ---- a slot's mix: 0 = off, 0.5 = half way, 1 = all of it
  say('Mixer tracks: slot mix…');
  const withMix = (/** @type {number|null} */ mix) => {
    const s = songOf(defs, { a: 2 });
    must(s, { op: 'mixFxPut', mixer: 2, slot: 0, effect: slotFx(defs, 'distortion', 'mx', { mode: 2, drive: 0.9, mix: 1, gen: 1 }, mix === null ? { on: false } : { mix }) }, defs);
    return s;
  };
  const offR = await render('mixOff', withMix(null));
  const mix0R = await render('mix0', withMix(0));
  const mixHalfR = await render('mix05', withMix(0.5));
  const mix1R = await render('mix1', withMix(1));
  const d0 = maxDiff(offR.buffer, mix0R.buffer);
  record(G, 'A slot\'s mix at 0 is exactly the effect switched off', d0 === 0, 'biggest difference ' + d0);
  const plainR = await render('', songOf(defs, { a: 2 }));
  record(G, '... and exactly the mixer track with nothing in that slot', maxDiff(plainR.buffer, mix0R.buffer) === 0, 'biggest difference ' + maxDiff(plainR.buffer, mix0R.buffer));
  const dh = halfDiff(mixHalfR.buffer, mix0R.buffer, mix1R.buffer);
  const d1 = maxDiff(mix1R.buffer, mix0R.buffer);
  record(G, 'A slot\'s mix at 0.5 is half way between the dry sound and the effect, sample by sample; at 1 it is all effect', dh < 1e-5 && d1 > 0.02,
    'off from half way ' + dh.toExponential(1) + ', all effect differs from dry by ' + d1.toFixed(3));
  // Turning the mix while it plays glides (no click).
  const turned = withMix(0);
  const turnR = await render('', turned, [{ time: 0.5, type: 'edit', edit: { op: 'mixFxSet', fxId: 'mx', key: 'mix', value: 1 } }]);
  let jump = 0;
  const td = turnR.buffer.getChannelData(0);
  for (let i = Math.round(0.49 * RATE); i < Math.round(0.53 * RATE); i++) jump = Math.max(jump, Math.abs(td[i] - td[i - 1]));
  let calm = 0;
  const cd = mix1R.buffer.getChannelData(0);
  for (let i = Math.round(0.6 * RATE); i < Math.round(0.9 * RATE); i++) calm = Math.max(calm, Math.abs(cd[i] - cd[i - 1]));
  record(G, 'Turning a slot\'s mix from 0 to 1 while it plays does not click', jump <= calm * 1.5 + 0.002 && turnR.meters.length > 0, 'biggest step ' + jump.toFixed(4) + ', steady with all of it ' + calm.toFixed(4));

  // ---- an effect in a master slot
  say('Mixer tracks: master slots…');
  const master = songOf(defs, { a: 0, d: 2 });
  must(master, { op: 'mixFxPut', mixer: 0, slot: 4, effect: slotFx(defs, 'utility', 'mf', { gain: -12, mix: 1 }) }, defs);
  // gen 1: the compressor's sound version this render was recorded with (item 118b made a new one).
  must(master, { op: 'mixFxPut', mixer: 2, slot: 9, effect: slotFx(defs, 'compressor', 'mc', { threshold: -40, ratio: 8, knee: 0, attack: 1, release: 80, makeup: 0, mix: 1, gen: 1 }) }, defs);
  const masterR = await render('masterSlot', master);
  const noMasterFx = songOf(defs, { a: 0, d: 2 });
  must(noMasterFx, { op: 'mixFxPut', mixer: 2, slot: 9, effect: slotFx(defs, 'compressor', 'mc', { threshold: -40, ratio: 8, knee: 0, attack: 1, release: 80, makeup: 0, mix: 1, gen: 1 }) }, defs);
  const noMasterR = await render('', noMasterFx);
  // After the effect's own short fade in, the whole mix is 12 dB lower (a quarter).
  const ratio = rms(masterR.buffer, 0.2, 1.4) / rms(noMasterR.buffer, 0.2, 1.4);
  record(G, 'A utility at -12 dB in master slot 5 turns the whole mix down by 12 dB', Math.abs(ratio - Math.pow(10, -12 / 20)) < 0.005, 'level ' + ratio.toFixed(4) + ' of the mix without it (-12 dB = 0.2512)');
  const gr = Math.min(...masterR.meters.map((m) => (m.gr && typeof m.gr.mc === 'number' ? m.gr.mc : 1)));
  record(G, 'A compressor in a mixer slot reports how far it turns down (the meter the windows read)', gr < 0.7, 'smallest gain ' + gr.toFixed(3));

  // ---- mute and solo on mixer tracks
  say('Mixer tracks: mute and solo…');
  const muted = songOf(defs, { a: 1, d: 2, b: 0 });
  must(muted, { op: 'mixSet', mixer: 1, key: 'mute', value: true }, defs);
  const mutedR = await render('muteMix', muted);
  const byTrack = songOf(defs, { a: 1, d: 2, b: 0 });
  must(byTrack, { op: 'trackSet', trackId: 'a', key: 'mute', value: true }, defs);
  const byTrackR = await render('', byTrack);
  record(G, 'Muting mixer track 1 silences the instrument on it, exactly like muting the instrument', maxDiff(mutedR.buffer, byTrackR.buffer) === 0 && peakOf(mutedR.buffer) > 0.01,
    'biggest difference ' + maxDiff(mutedR.buffer, byTrackR.buffer));
  const solo = songOf(defs, { a: 1, d: 2, b: 0 });
  must(solo, { op: 'mixSet', mixer: 2, key: 'solo', value: true }, defs);
  const soloR = await render('soloMix', solo);
  const onlyDrums = songOf(defs, { a: 1, d: 2, b: 0 });
  must(onlyDrums, { op: 'trackSet', trackId: 'a', key: 'mute', value: true }, defs);
  must(onlyDrums, { op: 'trackSet', trackId: 'b', key: 'mute', value: true }, defs);
  const onlyDrumsR = await render('', onlyDrums);
  record(G, 'Soloing mixer track 2 leaves only what plays into it: the other mixer tracks and the instruments straight on the master go silent', maxDiff(soloR.buffer, onlyDrumsR.buffer) === 0 && peakOf(soloR.buffer) > 0.01,
    'biggest difference ' + maxDiff(soloR.buffer, onlyDrumsR.buffer));
  const both = songOf(defs, { a: 1, d: 2, b: 0 });
  must(both, { op: 'mixSet', mixer: 2, key: 'solo', value: true }, defs);
  must(both, { op: 'trackSet', trackId: 'd', key: 'mute', value: true }, defs);
  const bothR = await render('', both);
  record(G, 'An instrument is heard only when its own mute and solo AND its mixer track\'s allow it (a muted instrument on the soloed mixer track is silent)', peakOf(bothR.buffer) === 0, 'peak ' + peakOf(bothR.buffer));
  const masterMute = songOf(defs, { a: 1, d: 0 });
  must(masterMute, { op: 'mixSet', mixer: 0, key: 'mute', value: true }, defs);
  const masterMuteR = await render('', masterMute);
  record(G, 'Muting the master silences everything', peakOf(masterMuteR.buffer) === 0, 'peak ' + peakOf(masterMuteR.buffer));

  // ---- a pump in a mixer slot follows another mixer track
  say('Mixer tracks: pump following a mixer track…');
  const pumpSong = (/** @type {string} */ link) => {
    const s = songOf(defs, { a: 1, d: 2 });
    must(s, { op: 'mixSet', mixer: 2, key: 'mute', value: true }, defs);
    must(s, { op: 'mixFxPut', mixer: 1, slot: 0, effect: slotFx(defs, 'pump', 'pp', { depth: 1, attack: 1, release: 80, threshold: -40, mix: 1 }, { link }) }, defs);
    return s;
  };
  const followed = await render('pumpLinked', pumpSong('2'));
  const under = (rms(followed.buffer, 0.36, 0.38) + rms(followed.buffer, 0.86, 0.88)) / 2;
  const between = (rms(followed.buffer, 0.30, 0.34) + rms(followed.buffer, 0.80, 0.84)) / 2;
  record(G, 'A pump in a slot of mixer track 1 that follows mixer track 2 (muted, drums on it) ducks the synth under each hit', under < between * 0.5 && between > 0.005,
    'under a hit ' + under.toFixed(4) + ', between hits ' + between.toFixed(4) + ' (link "2" = mixer track 2, its level after its slots and before its fader)');

  record(G, 'No problems reported by the sound thread in these renders', problems.length === 0, problems.slice(0, 3).join(' | ') || 'none');

  // ---- the recorded fingerprints
  try {
    const res = await fetch(new URL('./mixtracks.recorded.json', import.meta.url), { cache: 'no-store' });
    if (!res.ok) throw new Error('mixtracks.recorded.json could not be read');
    const then = await res.json();
    const names = Object.keys(then.prints || {});
    const bad = names.filter((n) => !prints[n] || !compareFingerprints(prints[n], then.prints[n]).same);
    const exact = names.filter((n) => prints[n] && compareFingerprints(prints[n], then.prints[n]).exact).length;
    record(G, 'Every recorded mixer-track sound is the same as when it was recorded (' + names.length + ' renders)', bad.length === 0 && names.length >= 9,
      exact + ' bit for bit' + (bad.length ? '; different: ' + bad.join(', ') : ''));
  } catch (err) {
    record(G, 'Every recorded mixer-track sound is the same as when it was recorded', false, String(err));
  }
  return prints;
}
