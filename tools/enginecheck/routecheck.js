// Checks for mixer routes (song format 8: a mixer track sent into other mixer tracks and / or the
// master, each route with an amount), on sound made into memory (never the speakers):
//   - a track routed only into another sounds exactly as the instrument played straight into that one,
//   - a route at 0.5 is exactly half, sample for sample (the same as the fader at 0.5),
//   - a track into the master and another at once is the sum of the two ways,
//   - a chain of three tracks is exactly the three tracks' slots one after the other,
//   - mute, no route left (silence), and solo in every case of song/routes.js,
//   - adding, removing and switching routes while playing glides (no click), also a route turned
//     round at once (1 into 2 taken out, 2 into 1 made),
//   - what the routing costs with all 16 mixer tracks in one chain.
// Part of tools/engine-check.html (group "routes"; ?only=routes runs it alone).

import { createSong, createTrack, createSlotEffect } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {import('../../engine/messages.js').TimedEvent} TimedEvent */
/** @typedef {(group: string, name: string, pass: boolean, detail: string) => void} Record */

const G = 'Mixer routes (song format 8)';
const RATE = 48000;
const SECONDS = 1.6;
/** A plain tone that holds (no random start, so every render is the same). */
const TONE = { 'osc1.pos': 0, 'osc1.random': 0, 'env1.attack': 2, 'env1.release': 60 };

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
 * A song: a synth 'a', a drum track 'd' and a second synth 'b', each on the mixer track given (a
 * track not named is left out), at the volume given (left out = 0.5, so sums stay under the limiter).
 * @param {Defs} defs
 * @param {Object<string, number>} on   track id -> mixer number
 * @param {number} [volume]
 * @returns {Song}
 */
function songOf(defs, on, volume) {
  const song = createSong(defs);
  let i = 0;
  for (const id of ['a', 'd', 'b']) {
    if (!(id in on)) continue;
    const t = createTrack(defs, id === 'd' ? 'drums' : 'synth', id, id, i);
    if (id !== 'd') Object.assign(t.params, TONE);
    t.volume = volume === undefined ? 0.5 : volume;
    must(song, { op: 'trackAdd', track: t, index: i }, defs);
    if (on[id] !== 0) must(song, { op: 'trackSet', trackId: id, key: 'mixer', value: on[id] }, defs);
    i++;
  }
  return song;
}

/**
 * A slot effect with some params set.
 * @param {Defs} defs
 * @param {string} type
 * @param {string} id
 * @param {Object<string, number>} params
 * @returns {any}
 */
function slotFx(defs, type, id, params) {
  const fx = createSlotEffect(defs, type, id);
  if (!fx) throw new Error('no effect type ' + type);
  Object.assign(fx.params, params);
  return fx;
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
    ev.push({ time: 1.4, type: 'noteOff', trackId: 'a', pitch: p });
  }
  for (const [p, t] of [[67, 0.1], [72, 0.6]]) {
    ev.push({ time: t, type: 'noteOn', trackId: 'b', pitch: p, vel: 0.4 });
    ev.push({ time: t + 0.35, type: 'noteOff', trackId: 'b', pitch: p });
  }
  for (let k = 0; k < 6; k++) ev.push({ time: 0.1 + k * 0.25, type: 'noteOn', trackId: 'd', pitch: k % 2 === 0 ? 36 : 38, vel: 0.9 });
  return ev;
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
 * The biggest difference between a render and the sum of two others.
 * @param {AudioBuffer} sum
 * @param {AudioBuffer} x
 * @param {AudioBuffer} y
 * @returns {number}
 */
function sumDiff(sum, x, y) {
  let m = 0;
  for (let ch = 0; ch < 2; ch++) {
    const s = sum.getChannelData(ch), a = x.getChannelData(ch), b = y.getChannelData(ch);
    for (let i = 0; i < s.length; i++) { const d = Math.abs(s[i] - (a[i] + b[i])); if (d > m) m = d; }
  }
  return m;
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
 * The biggest jump from one sample to the next (left channel) between two times.
 * @param {AudioBuffer} b
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
function biggestStep(b, from, to) {
  const d = b.getChannelData(0);
  let m = 0;
  for (let i = Math.max(1, Math.round(from * RATE)); i < Math.min(d.length, Math.round(to * RATE)); i++) m = Math.max(m, Math.abs(d[i] - d[i - 1]));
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
  const a = Math.round(from * RATE), z = Math.min(d.length, Math.round(to * RATE));
  for (let i = a; i < z; i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.max(1, z - a));
}

/**
 * Runs the checks.
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {Record} record
 * @param {(text: string) => void} say
 * @returns {Promise<void>}
 */
export async function checkRoutes(engine, defs, record, say) {
  /** @type {string[]} */
  const problems = [];
  /**
   * @param {Song} song
   * @param {TimedEvent[]} [extra]
   * @param {number} [seconds]
   * @returns {Promise<AudioBuffer>}
   */
  const render = async (song, extra, seconds) => {
    const r = await engine.renderOfflineDetailed(defs, song, events().concat(extra || []).sort((x, y) => x.time - y.time), seconds || SECONDS, RATE);
    problems.push(...r.problems);
    return r.buffer;
  };
  /**
   * @param {string} name
   * @param {AudioBuffer} x
   * @param {AudioBuffer} y
   * @returns {void}
   */
  const same = (name, x, y) => {
    const d = maxDiff(x, y);
    record(G, name, d === 0 && peakOf(x) > 0.005, 'biggest difference ' + d + ', peak ' + peakOf(x).toFixed(3));
  };

  // ---- a track routed only into another
  say('Mixer routes: one track into another…');
  const dist = (/** @type {string} */ id) => slotFx(defs, 'distortion', id, { mode: 1, drive: 0.7, mix: 1 });
  const filt = (/** @type {string} */ id) => slotFx(defs, 'filter', id, { mode: 1, cutoff: 900, res: 0.5, mix: 1 });
  const util = (/** @type {string} */ id) => slotFx(defs, 'utility', id, { gain: -4, pan: 0.3 });
  const viaOne = songOf(defs, { a: 1, d: 1 });
  must(viaOne, { op: 'mixRouteOnly', mixer: 1, to: 2 }, defs);
  must(viaOne, { op: 'mixFxPut', mixer: 2, slot: 0, effect: dist('r1') }, defs);
  const straight = songOf(defs, { a: 2, d: 2 });
  must(straight, { op: 'mixFxPut', mixer: 2, slot: 0, effect: dist('r1') }, defs);
  same('Mixer track 1 routed only into mixer track 2 (a distortion in its slot) sounds exactly as the instruments played straight into 2', await render(viaOne), await render(straight));

  // ---- a route at 0.5
  say('Mixer routes: amount…');
  const half = songOf(defs, { a: 1, d: 1 });
  must(half, { op: 'mixRouteSet', mixer: 1, to: 0, amount: 0.5 }, defs);
  const faderHalf = songOf(defs, { a: 1, d: 1 });
  must(faderHalf, { op: 'mixSet', mixer: 1, key: 'volume', value: 0.5 }, defs);
  same('A route at 0.5 into the master is exactly the fader at 0.5, sample for sample', await render(half), await render(faderHalf));
  const halfInto = songOf(defs, { a: 1 });
  must(halfInto, { op: 'mixRouteOnly', mixer: 1, to: 3, amount: 0.5 }, defs);
  must(halfInto, { op: 'mixFxPut', mixer: 3, slot: 0, effect: filt('r2') }, defs);
  const halfFader = songOf(defs, { a: 1 });
  must(halfFader, { op: 'mixRouteOnly', mixer: 1, to: 3 }, defs);
  must(halfFader, { op: 'mixSet', mixer: 1, key: 'volume', value: 0.5 }, defs);
  must(halfFader, { op: 'mixFxPut', mixer: 3, slot: 0, effect: filt('r2') }, defs);
  same('A route at 0.5 into another mixer track (a filter there) is exactly the sender\'s fader at 0.5', await render(halfInto), await render(halfFader));

  // ---- into the master and another at once
  say('Mixer routes: two ways at once…');
  const both = songOf(defs, { a: 1, d: 1 }, 0.3);
  must(both, { op: 'mixRouteSet', mixer: 1, to: 2 }, defs);
  must(both, { op: 'mixFxPut', mixer: 2, slot: 0, effect: filt('r3') }, defs);
  const wayMaster = songOf(defs, { a: 1, d: 1 }, 0.3);
  const wayTwo = songOf(defs, { a: 2, d: 2 }, 0.3);
  must(wayTwo, { op: 'mixFxPut', mixer: 2, slot: 0, effect: filt('r3') }, defs);
  const bothR = await render(both);
  const sd = sumDiff(bothR, await render(wayMaster), await render(wayTwo));
  record(G, 'A track into the master and into another mixer track at once is the sum of the two ways (the dry one and the filtered one)', sd < 2e-6 && peakOf(bothR) > 0.01 && peakOf(bothR) < 0.9,
    'biggest difference from the sum ' + sd.toExponential(1) + ', peak ' + peakOf(bothR).toFixed(3));

  // ---- a chain of three
  say('Mixer routes: a chain…');
  const chain = songOf(defs, { a: 1, d: 1 });
  must(chain, { op: 'mixRouteOnly', mixer: 1, to: 2 }, defs);
  must(chain, { op: 'mixRouteOnly', mixer: 2, to: 3 }, defs);
  must(chain, { op: 'mixFxPut', mixer: 1, slot: 4, effect: dist('c1') }, defs);
  must(chain, { op: 'mixFxPut', mixer: 2, slot: 0, effect: filt('c2') }, defs);
  must(chain, { op: 'mixFxPut', mixer: 3, slot: 9, effect: util('c3') }, defs);
  const oneTrack = songOf(defs, { a: 4, d: 4 });
  must(oneTrack, { op: 'mixFxPut', mixer: 4, slot: 0, effect: dist('c1') }, defs);
  must(oneTrack, { op: 'mixFxPut', mixer: 4, slot: 1, effect: filt('c2') }, defs);
  must(oneTrack, { op: 'mixFxPut', mixer: 4, slot: 2, effect: util('c3') }, defs);
  same('A chain of three (1 into 2 into 3, an effect on each) is exactly the three effects in one mixer track\'s slots', await render(chain), await render(oneTrack));
  // The same chain made with the tracks the other way round (3 into 2 into 1): the order of mixing follows the routes.
  const back = songOf(defs, { a: 3, d: 3 });
  must(back, { op: 'mixRouteOnly', mixer: 3, to: 2 }, defs);
  must(back, { op: 'mixRouteOnly', mixer: 2, to: 1 }, defs);
  must(back, { op: 'mixFxPut', mixer: 3, slot: 4, effect: dist('c1') }, defs);
  must(back, { op: 'mixFxPut', mixer: 2, slot: 0, effect: filt('c2') }, defs);
  must(back, { op: 'mixFxPut', mixer: 1, slot: 9, effect: util('c3') }, defs);
  same('... and the same chain the other way round (3 into 2 into 1) too: each track is mixed after the tracks routed into it', await render(back), await render(oneTrack));

  // ---- mute and no route
  say('Mixer routes: mute, no route…');
  const muted = songOf(defs, { a: 1, d: 2 });
  must(muted, { op: 'mixRouteOnly', mixer: 1, to: 2 }, defs);
  must(muted, { op: 'mixSet', mixer: 1, key: 'mute', value: true }, defs);
  const drumsOnly = songOf(defs, { a: 1, d: 2 });
  must(drumsOnly, { op: 'trackSet', trackId: 'a', key: 'mute', value: true }, defs);
  same('A muted mixer track sends nothing anywhere (1 muted, routed into 2: only what plays into 2 is heard)', await render(muted), await render(drumsOnly));
  const nowhere = songOf(defs, { a: 1, d: 2 });
  must(nowhere, { op: 'mixRouteRemove', mixer: 1, to: 0 }, defs);
  same('A mixer track with no route left is silent (the rest plays on)', await render(nowhere), await render(drumsOnly));
  const muted2 = songOf(defs, { a: 1, d: 2 });
  must(muted2, { op: 'mixRouteOnly', mixer: 1, to: 2 }, defs);
  must(muted2, { op: 'mixSet', mixer: 2, key: 'mute', value: true }, defs);
  const mutedR = await render(muted2);
  record(G, 'Muting the track others are routed into silences them too (1 into 2, 2 muted: silence)', peakOf(mutedR) === 0, 'peak ' + peakOf(mutedR));

  // ---- solo
  say('Mixer routes: solo…');
  // a on 1 and b on 3, both routed only into 2; the drums play into 2 itself.
  const shared = (/** @type {number} */ solo) => {
    const s = songOf(defs, { a: 1, d: 2, b: 3 });
    must(s, { op: 'mixRouteOnly', mixer: 1, to: 2 }, defs);
    must(s, { op: 'mixRouteOnly', mixer: 3, to: 2 }, defs);
    must(s, { op: 'mixFxPut', mixer: 2, slot: 0, effect: filt('s2') }, defs);
    if (solo > 0) must(s, { op: 'mixSet', mixer: solo, key: 'solo', value: true }, defs);
    return s;
  };
  const sharedMuted = (/** @type {string[]} */ ids) => {
    const s = shared(0);
    for (const id of ids) must(s, { op: 'trackSet', trackId: id, key: 'mute', value: true }, defs);
    return s;
  };
  same('Solo the track others are routed into (2): everything that goes into it is heard, as with no solo', await render(shared(2)), await render(shared(0)));
  same('Solo a track that is routed through another (1 into 2): only its sound, through 2\'s filter (the drums on 2 and track 3 are shut)', await render(shared(1)), await render(sharedMuted(['d', 'b'])));
  same('Solo the other sender (3): only track 3\'s sound through 2', await render(shared(3)), await render(sharedMuted(['d', 'a'])));
  // a on 1 into the master and into 2 (a filter); the drums on 2; b on 3. Solo 1: both of 1's ways are heard, the drums on 2 are not, 3 is not.
  const twoWays = (/** @type {boolean} */ solo, /** @type {string[]} */ mutes) => {
    const s = songOf(defs, { a: 1, d: 2, b: 3 }, 0.3);
    must(s, { op: 'mixRouteSet', mixer: 1, to: 2, amount: 0.6 }, defs);
    must(s, { op: 'mixFxPut', mixer: 2, slot: 0, effect: filt('t2') }, defs);
    if (solo) must(s, { op: 'mixSet', mixer: 1, key: 'solo', value: true }, defs);
    for (const id of mutes) must(s, { op: 'trackSet', trackId: id, key: 'mute', value: true }, defs);
    return s;
  };
  same('Solo a track that goes into the master and into another: both ways stay open, the other track\'s own instruments are shut', await render(twoWays(true, [])), await render(twoWays(false, ['d', 'b'])));
  // A chain 1 into 2 into 3; the drums on 3. Solo 2: 1's sound (it feeds 2) and 2's go on through 3; the drums on 3 are shut.
  const chainSolo = (/** @type {boolean} */ solo, /** @type {string[]} */ mutes) => {
    const s = songOf(defs, { a: 1, d: 3, b: 2 }, 0.3);
    must(s, { op: 'mixRouteOnly', mixer: 1, to: 2 }, defs);
    must(s, { op: 'mixRouteOnly', mixer: 2, to: 3 }, defs);
    must(s, { op: 'mixFxPut', mixer: 3, slot: 0, effect: dist('k3') }, defs);
    if (solo) must(s, { op: 'mixSet', mixer: 2, key: 'solo', value: true }, defs);
    for (const id of mutes) must(s, { op: 'trackSet', trackId: id, key: 'mute', value: true }, defs);
    return s;
  };
  same('Solo the middle of a chain (1 into 2 into 3, solo 2): what feeds 2 and what 2 sends on is heard; what plays into 3 directly is shut', await render(chainSolo(true, [])), await render(chainSolo(false, ['d'])));
  // With only routes into the master, solo is as before routes (the recorded fingerprints of the mixer group prove it bit for bit too).
  const plainSolo = songOf(defs, { a: 1, d: 2, b: 0 });
  must(plainSolo, { op: 'mixSet', mixer: 2, key: 'solo', value: true }, defs);
  const plainOnly = songOf(defs, { a: 1, d: 2, b: 0 });
  must(plainOnly, { op: 'trackSet', trackId: 'a', key: 'mute', value: true }, defs);
  must(plainOnly, { op: 'trackSet', trackId: 'b', key: 'mute', value: true }, defs);
  same('With only routes into the master a mixer solo is as before routes: the soloed track only, the instruments on the master shut', await render(plainSolo), await render(plainOnly));

  // ---- while playing: no clicks
  say('Mixer routes: changes while playing…');
  const tone = () => songOf(defs, { a: 1 }, 0.5);
  const steady = await render(tone());
  // The steady tone twice as loud (both ways from the start) makes twice the steps: the louder part is
  // measured against that.
  const twice = tone();
  must(twice, { op: 'mixRouteSet', mixer: 1, to: 2 }, defs);
  const calm = Math.max(biggestStep(steady, 0.3, 1.3), biggestStep(await render(twice), 0.3, 1.3));
  const withEdits = (/** @type {Object[]} */ list) => list.map((e, i) => ({ time: 0.3 + i * 0.25, type: 'edit', edit: e }));
  const added = tone();
  const addedR = await render(added, withEdits([
    { op: 'mixRouteSet', mixer: 1, to: 2 },
    { op: 'mixRouteRemove', mixer: 1, to: 2 },
    { op: 'mixRouteOnly', mixer: 1, to: 3 },
    { op: 'mixRouteSet', mixer: 1, to: 3, amount: 0.2 },
  ]));
  const jump = biggestStep(addedR, 0.25, 1.35);
  const louder = rms(addedR, 0.4, 0.53) / rms(steady, 0.4, 0.53);
  const quieter = rms(addedR, 1.2, 1.35) / rms(steady, 1.2, 1.35);
  record(G, 'Adding a route, taking it out, switching to "into 3 only" and turning a route down while it plays: no click (no step bigger than the tone itself makes)',
    jump <= calm * 1.5 + 0.002 && Math.abs(louder - 2) < 0.02 && Math.abs(quieter - 0.2) < 0.02,
    'biggest step ' + jump.toFixed(4) + ', the steady tone (at its louder level) ' + calm.toFixed(4) + '; with a second route ' + louder.toFixed(3) + 'x (2 expected), turned down ' + quieter.toFixed(3) + 'x (0.2 expected)');
  // A route turned round at once (1 into 2 out, 2 into 1 in), while 1's way out still fades: no click, no bad number.
  const turned = songOf(defs, { a: 1, b: 2 }, 0.4);
  must(turned, { op: 'mixRouteSet', mixer: 1, to: 2 }, defs);
  const turnedR = await render(turned, [
    { time: 0.5, type: 'edit', edit: { op: 'batch', edits: [{ op: 'mixRouteRemove', mixer: 1, to: 2 }, { op: 'mixRouteSet', mixer: 2, to: 1 }] } },
    { time: 0.51, type: 'edit', edit: { op: 'mixSet', mixer: 2, key: 'solo', value: true } },
  ]);
  let finite = true;
  for (let ch = 0; ch < 2; ch++) for (const v of turnedR.getChannelData(ch)) if (!Number.isFinite(v)) finite = false;
  const steadyTurned = biggestStep(await render(songOf(defs, { a: 1, b: 2 }, 0.4)), 0.3, 1.3);
  const turnJump = biggestStep(turnedR, 0.45, 0.6);
  record(G, 'A route turned round while it plays (1 into 2 out, 2 into 1 in, then a solo): no bad number, no click', finite && turnJump <= steadyTurned * 1.5 + 0.004 && peakOf(turnedR) > 0.01,
    'biggest step ' + turnJump.toFixed(4) + ', steady ' + steadyTurned.toFixed(4));

  record(G, 'No problems reported by the sound thread in these renders', problems.length === 0, problems.slice(0, 3).join(' | ') || 'none');

  // ---- what the routing costs: all 16 mixer tracks in one chain
  say('Mixer routes: cost of a 16-track chain…');
  const count = defs.limits.mixerTracks;
  const plain = songOf(defs, { a: count, d: count });
  const long = songOf(defs, { a: count, d: count });
  for (let k = count; k >= 2; k--) must(long, { op: 'mixRouteOnly', mixer: k, to: k - 1 }, defs);
  // Every track also sends a little into the master (two routes each: the slower way).
  const wide = songOf(defs, { a: count, d: count });
  for (let k = count; k >= 2; k--) { must(wide, { op: 'mixRouteSet', mixer: k, to: k - 1 }, defs); must(wide, { op: 'mixRouteSet', mixer: k, to: 0, amount: 0.1 }, defs); }
  const secs = 6;
  /** @param {Song} s @returns {Promise<number>} */
  const timed = async (s) => {
    let best = Infinity;
    for (let k = 0; k < 2; k++) {
      const r = await engine.renderOfflineDetailed(defs, s, events(), secs, RATE);
      const m = r.meters.length ? r.meters[r.meters.length - 1] : null;
      if (m && typeof m.busyMs === 'number') best = Math.min(best, m.busyMs);
    }
    return best;
  };
  const tPlain = await timed(plain);
  const tLong = await timed(long);
  const tWide = await timed(wide);
  const blocks = secs * RATE / 128;
  const perBlock = (/** @type {number} */ ms) => (ms / blocks * 1000).toFixed(2);
  record(G, 'What routing costs: the sound thread\'s time per 128-sample block, one mixer track against all 16 in one chain (measured, not a limit)',
    Number.isFinite(tPlain) && Number.isFinite(tLong) && Number.isFinite(tWide),
    'one track ' + perBlock(tPlain) + ' us, 16 chained ' + perBlock(tLong) + ' us, 16 chained and each also into the master ' + perBlock(tWide) + ' us (a block lasts ' + (128 / RATE * 1e6).toFixed(0) + ' us)');
}
