// Checks of item 134 (song format 19): the envelope and LFO settings, straight on a SynthTrack in the
// page (no sound thread, nothing reaches the speakers). Part of tools/engine-check.html (group
// "item134"; ?only=item134 runs it alone).
//   Old sound unchanged: the presets' fingerprints (group "prints") and the recorded format 18 song
//   (group "convert", f18-lfo) prove that the new settings at their old-song values change nothing.
//   Here each new setting is proven to do what it says:
//   - the LFO Length list grew at its end only, and every " dot" / " tri" length is 1.5x / 2/3 of
//     its plain length;
//   - Direction: a ramp read forward, backward and back and forth;
//   - Loop from (Envelope mode): the tail repeats while the key is held, the end holds after release;
//   - Bar lock: a Free tempo LFO takes its place from the song position while the song plays;
//   - Delay and Rise as note lengths (with beatTimes on), in ms with it off;
//   - an envelope on Tempo: its decay lasts its note length, and follows a tempo change;
//   - Restart in legato: only the envelope set to it starts again on a legato note.

import { createSong, createTrack } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { SynthTrack } from '../../engine/dsp/synthTrack.js';
import { makeBench } from './soundprint.js';

/** @typedef {(group: string, name: string, ok: boolean, detail: string) => void} Record */

const G = 'Envelopes and LFOs (item 134, song format 19)';
const STAGE_ATTACK = 1;
const STAGE_SUSTAIN = 4;

/**
 * A SynthTrack with one patch loaded (snapped: the knobs are there at once).
 * @param {ReturnType<typeof makeBench>} bench
 * @param {Object<string, number>} params
 * @param {any[]} [lfos]
 * @returns {SynthTrack}
 */
function trackWith(bench, params, lfos) {
  const defs = bench.defs;
  const song = createSong(defs);
  applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'synth', 't1', 'Check', 0), index: 0 }, defs);
  if (applyEdit(song, { op: 'patchLoad', trackId: 't1', params, lfos }, defs) === null) throw new Error('patchLoad refused');
  const track = new SynthTrack('t1', bench.shared, bench.map, bench.S);
  track.load(song.tracks.t1, true);
  return track;
}

/**
 * Plays the track on for about this many seconds, in whole small blocks.
 * @param {ReturnType<typeof makeBench>} bench
 * @param {SynthTrack} track
 * @param {number} seconds
 * @returns {void}
 */
function run(bench, track, seconds) {
  const n = bench.numbers.modBlock;
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const blocks = Math.round((seconds * bench.shared.sampleRate) / n);
  for (let b = 0; b < blocks; b++) track.render(L, R, n, 0);
}

/** A ramp from 0 at the start to 1 at the end. */
const RAMP = [{ points: [{ x: 0, y: 0, curve: 0 }, { x: 1, y: 1, curve: 0 }] }];

/**
 * @param {Record} record
 * @param {{defs: any, raw: any, tuning: any}} data
 * @returns {void}
 */
export function checkItem134(record, data) {
  const bench = makeBench(data);
  const defs = bench.defs;
  const sr = bench.shared.sampleRate;
  const S = bench.S;
  const lfoSrc = S.srcLfo[0];
  /** @param {string} name @param {() => (boolean|string)} fn */
  const check = (name, fn) => {
    let ok = false;
    let detail = '';
    try {
      const r = fn();
      ok = r === true;
      detail = r === true ? '' : String(r);
    } catch (e) {
      detail = 'threw: ' + (e && /** @type {any} */ (e).message ? /** @type {any} */ (e).message : e);
    }
    record(G, name, ok, detail);
  };
  /** @param {SynthTrack} t @returns {number} the newest voice's LFO 1 value */
  const lfo1 = (t) => {
    const v = t.newestVoice() || t.voices.find((x) => x.active);
    return v ? v.src[lfoSrc] : NaN;
  };
  const near = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ tol) => Math.abs(a - b) <= tol;
  const base = { 'lfo1.polarity': 1, 'lfo1.sync': 0, 'lfo1.rate': 1, 'lfo1.smooth': 0, 'lfo1.beatTimes': 0 };

  check('the LFO Length list grew at its end only, and every " dot" / " tri" length is 1.5x / 2/3 of its plain one (1 bar to 1/32), 1/64 added', () => {
    const def = defs.synth.byId['lfo1.beats'];
    const beats = bench.numbers.lfoSyncBeats;
    const old = [32, 16, 8, 4, 2, 1, 0.5, 0.25, 0.125, 1.5, 0.75, 0.6666666667, 0.3333333333, 0.1666666667];
    if (def.choices.length !== beats.length) return def.choices.length + ' choices, ' + beats.length + ' lengths';
    if (!old.every((b, i) => beats[i] === b)) return 'the first 14 lengths changed';
    if (defs.synth.byId['rnd1.beats'].choices.length !== 14) return 'the random sources\' list changed';
    /** @type {Object<string, number>} */
    const by = {};
    def.choices.forEach((c, i) => { by[c] = beats[i]; });
    for (const plain of ['1 bar', '1/2', '1/4', '1/8', '1/16', '1/32']) {
      if (!near(by[plain + ' dot'], by[plain] * 1.5, 1e-6)) return plain + ' dot';
      if (!near(by[plain + ' tri'], (by[plain] * 2) / 3, 1e-6)) return plain + ' tri';
    }
    return by['1/64'] === 0.0625 && def.default === 5 || 'default ' + def.default;
  });

  check('Direction: a ramp LFO reads 0.25 forward, 0.75 backward and 0.5 back and forth a quarter of the way through its cycle (and 0.5 again at three quarters back and forth)', () => {
    const got = [];
    for (const dir of [0, 1, 2]) {
      const t = trackWith(bench, Object.assign({}, base, { 'lfo1.mode': 1, 'lfo1.dir': dir }), RAMP);
      t.noteOn(60, 1);
      run(bench, t, 0.25);
      const a = lfo1(t);
      run(bench, t, 0.5);
      got.push([a, lfo1(t)]);
    }
    return near(got[0][0], 0.25, 0.02) && near(got[1][0], 0.75, 0.02) && near(got[2][0], 0.5, 0.03) && near(got[2][1], 0.5, 0.03) && near(got[0][1], 0.75, 0.02) ||
      JSON.stringify(got.map((g) => g.map((x) => x.toFixed(3))));
  });

  check('Loop from (Envelope mode): at 50% the ramp repeats its second half while the key is held (0.7 at 2.2 s), holds its end after release; at 100% (the default) it stops at the end', () => {
    const t = trackWith(bench, Object.assign({}, base, { 'lfo1.mode': 2, 'lfo1.loopStart': 0.5, 'env1.release': 3000 }), RAMP);
    t.noteOn(60, 1);
    run(bench, t, 2.2);
    const held = lfo1(t);
    t.noteOff(60);
    run(bench, t, 0.7);
    const after = lfo1(t);
    const plain = trackWith(bench, Object.assign({}, base, { 'lfo1.mode': 2 }), RAMP);
    plain.noteOn(60, 1);
    run(bench, plain, 2.2);
    const stop = lfo1(plain);
    return defs.synth.byId['lfo1.loopStart'].default === 1 && near(held, 0.7, 0.02) && near(after, 1, 0.001) && near(stop, 1, 0.001) ||
      [held, after, stop].map((x) => x.toFixed(3)).join(' / ');
  });

  check('Bar lock: while the song plays, a Free tempo LFO (1 bar) takes its place from the song position (a quarter in at step 4) and a new note starts there; off, the song position changes nothing', () => {
    const sh = bench.shared;
    const n = bench.numbers.modBlock;
    const sps = ((sh.bpm / 60) * 4) / sr;
    const p = Object.assign({}, base, { 'lfo1.mode': 0, 'lfo1.sync': 1, 'lfo1.beats': 3, 'lfo1.anchor': 1 });
    const t = trackWith(bench, p, RAMP);
    const off = trackWith(bench, Object.assign({}, p, { 'lfo1.anchor': 0 }), RAMP);
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    try {
      sh.playing = true;
      sh.sps = sps;
      sh.songStep = 4;
      t.render(L, R, n, 0);
      off.render(L, R, n, 0);
      const want = (4 + n * sps) / 16;
      const lockOk = near(t.lfoFree[0], want, 1e-9) && t.lfoLocked[0] === 1;
      const offOk = near(off.lfoFree[0], (n * (sh.bpm / 60 / 4)) / sr, 1e-9) && off.lfoLocked[0] === 0;
      t.noteOn(60, 1);
      sh.songStep += n * sps;
      t.render(L, R, n, 0);
      const v = t.newestVoice();
      const voiceOk = !!v && near(v.lfoPhase[0], t.lfoFree[0], 1e-9);
      return lockOk && offOk && voiceOk || JSON.stringify({ lock: t.lfoFree[0], want, off: off.lfoFree[0], voice: v && v.lfoPhase[0] });
    } finally {
      sh.playing = false;
      sh.sps = 0;
      sh.songStep = 0;
    }
  });

  check('Delay and Rise as note lengths: with Tempo and beatTimes on, 1/4 at 120 BPM is 0.5 s (and 1 s at 60 BPM); with beatTimes off they stay the Delay and Rise in ms', () => {
    const quarter = defs.synth.byId['lfo1.delayBeats'].choices.indexOf('1/4');
    const t = trackWith(bench, Object.assign({}, base, { 'lfo1.sync': 1, 'lfo1.beatTimes': 1, 'lfo1.delayBeats': quarter, 'lfo1.riseBeats': quarter, 'lfo1.delay': 300, 'lfo1.rise': 700 }), RAMP);
    const ms = trackWith(bench, Object.assign({}, base, { 'lfo1.sync': 1, 'lfo1.beatTimes': 0, 'lfo1.delayBeats': quarter, 'lfo1.delay': 300, 'lfo1.rise': 700 }), RAMP);
    const fast = [t.lfoDelaySamples(0) / sr, t.lfoRiseSamples(0) / sr];
    bench.shared.bpm = 60;
    const slow = t.lfoDelaySamples(0) / sr;
    bench.shared.bpm = 120;
    const old = [ms.lfoDelaySamples(0) / sr, ms.lfoRiseSamples(0) / sr];
    const offList = trackWith(bench, Object.assign({}, base, { 'lfo1.sync': 1, 'lfo1.beatTimes': 1 }), RAMP);
    return quarter > 0 && near(fast[0], 0.5, 1e-9) && near(fast[1], 0.5, 1e-9) && near(slow, 1, 1e-9) && near(old[0], 0.3, 1e-9) && near(old[1], 0.7, 1e-9) &&
      offList.lfoDelaySamples(0) === 0 && offList.lfoRiseSamples(0) === 0 || JSON.stringify({ fast, slow, old });
  });

  check('an envelope on Tempo: decay 1/4 lasts 0.5 s at 120 BPM (half way at 0.25 s, sustain by 0.55 s) and 1 s at 60 BPM', () => {
    const quarter = defs.synth.byId['env2.decayBeats'].choices.indexOf('1/4');
    const p = { 'env2.sync': 1, 'env2.attackBeats': 0, 'env2.holdBeats': 0, 'env2.decayBeats': quarter, 'env2.decayCurve': 0, 'env2.sustain': 0.2, 'env2.decay': 5000, 'env2.attack': 3000 };
    const t = trackWith(bench, p);
    t.noteOn(60, 1);
    run(bench, t, 0.25);
    const v = /** @type {any} */ (t.newestVoice());
    const half = v.lvl[1];
    run(bench, t, 0.3);
    const sus = v.stage[1] === STAGE_SUSTAIN && near(v.lvl[1], 0.2, 1e-9);
    bench.shared.bpm = 60;
    let slowHalf = NaN;
    try {
      const s = trackWith(bench, p);
      s.noteOn(60, 1);
      run(bench, s, 0.5);
      slowHalf = /** @type {any} */ (s.newestVoice()).lvl[1];
    } finally {
      bench.shared.bpm = 120;
    }
    return quarter === 11 && near(half, 0.6, 0.02) && sus && near(slowHalf, 0.6, 0.02) || JSON.stringify({ half, sus, slowHalf });
  });

  check('Restart in legato: a legato note starts again only the envelope set to it (Env 2 back to its attack, Env 3 stays in sustain)', () => {
    const p = { 'voice.mode': 2, 'env2.retrig': 1, 'env2.attack': 100, 'env2.decay': 100, 'env2.sustain': 0.3, 'env3.attack': 100, 'env3.decay': 100, 'env3.sustain': 0.3 };
    const t = trackWith(bench, p);
    t.noteOn(60, 1);
    run(bench, t, 0.5);
    const v = /** @type {any} */ (t.monoVoice());
    const before = [v.stage[1], v.stage[2]];
    t.noteOn(64, 1);
    const after = [v.stage[1], v.stage[2]];
    const sameVoice = t.monoVoice() === v && v.pitch === 64;
    return before[0] === STAGE_SUSTAIN && before[1] === STAGE_SUSTAIN && after[0] === STAGE_ATTACK && after[1] === STAGE_SUSTAIN && sameVoice ||
      JSON.stringify({ before, after, sameVoice });
  });
}
