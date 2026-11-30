// Checks for automation (song format 10, item 58), on sound made into memory (never the speakers):
//   on time      - a clip that steps the master fader at three song steps makes exactly the same
//                  samples as the same song with the fader set by edits at the very same blocks
//                  (bit for bit): the value is put in place at the first block at or after its step,
//                  timed by the sound thread's own clock,
//   the knob     - the meter reports the value the line has at the block's step (a knob on a synth,
//                  an instrument's pan, an instrument's own effect, a mixer slot), nothing before the
//                  first block, the end value held after the last; a knob turned by hand wins until
//                  the line moves again; a jump back before the first block gives the knob's own value
//                  back; Pattern mode plays no automation (values stay where Song mode left them),
//   WAV export   - a clip that pulls the master fader down makes the export silent from there on,
//                  while the part before it is the same as without the clip,
//   the cost     - the sound thread's time per 128-sample block with 16 automated controls moving.
// Part of tools/engine-check.html (group "auto"; ?only=auto).

import { createSong, createTrack, createPattern, createEffect, createSlotEffect, TICKS_PER_STEP } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { autoLines, autoValueAt, autoTravel, autoReal, cleanTarget } from '../../song/auto.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {import('../../engine/messages.js').TimedEvent} TimedEvent */
/** @typedef {(group: string, name: string, pass: boolean, detail: string) => void} Record */

const G = 'Automation (song format 10)';
const RATE = 48000;
const BLOCK = 128;
/** A plain held tone (no random start, so every render is the same). */
const TONE = { 'osc1.pos': 0, 'osc1.random': 0, 'env1.attack': 2, 'env1.release': 60 };
const T = TICKS_PER_STEP;

/**
 * Apply an edit or throw.
 * @param {Song} song
 * @param {Object} edit
 * @param {Defs} defs
 * @returns {void}
 */
function must(song, edit, defs) {
  if (applyEdit(song, edit, defs) === null) throw new Error('edit refused: ' + JSON.stringify(edit).slice(0, 140));
}

/**
 * A song at 120 BPM with a synth 'a' holding one long tone in pattern 'p' (on the playlist from the start).
 * @param {Defs} defs
 * @param {number} steps   how long the pattern's block is
 * @returns {Song}
 */
function toneSong(defs, steps) {
  const song = createSong(defs);
  const t = createTrack(defs, 'synth', 'a', 'A', 0);
  Object.assign(t.params, TONE);
  t.volume = 0.5;
  must(song, { op: 'trackAdd', track: t }, defs);
  must(song, { op: 'patternAdd', pattern: createPattern('p', 'P', 64) }, defs);
  must(song, { op: 'noteAdd', patternId: 'p', trackId: 'a', note: { id: 'n', start: 0, length: 64 * T, pitch: 57, vel: 0.8 } }, defs);
  must(song, { op: 'placeAdd', placement: { id: 'bp', patternId: 'p', lane: 0, startStep: 0, lengthSteps: steps } }, defs);
  return song;
}

/**
 * @param {number} seconds
 * @returns {TimedEvent[]}
 */
function playSong(seconds) {
  return [
    { time: 0, type: 'session', op: { op: 'play', mode: 'song', fromStep: 0 } },
    { time: seconds, type: 'session', op: { op: 'stop' } },
  ];
}

/**
 * Steps per sample at a tempo.
 * @param {number} bpm
 * @returns {number}
 */
function spsOf(bpm) {
  return (bpm / 60) * 4 / RATE;
}

/**
 * RMS (dB) of both channels of some samples.
 * @param {Float32Array[]} ch
 * @param {number} a   first frame
 * @param {number} b   last frame (not included)
 * @returns {number}
 */
function rmsDb(ch, a, b) {
  let sum = 0;
  let n = 0;
  for (const d of ch) for (let i = Math.max(0, a); i < Math.min(d.length, b); i++) { sum += d[i] * d[i]; n++; }
  return 10 * Math.log10(sum / Math.max(1, n) + 1e-20);
}

/**
 * The samples of a 16-bit WAV file, per channel.
 * @param {ArrayBuffer} buf
 * @returns {{rate: number, ch: Float32Array[]}}
 */
function readWav(buf) {
  const v = new DataView(buf);
  let p = 12;
  let channels = 2;
  let rate = RATE;
  while (p + 8 <= v.byteLength) {
    const id = String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
    const size = v.getUint32(p + 4, true);
    if (id === 'fmt ') { channels = v.getUint16(p + 10, true); rate = v.getUint32(p + 12, true); }
    if (id === 'data') {
      const frames = Math.floor(size / (2 * channels));
      const ch = [];
      for (let c = 0; c < channels; c++) ch.push(new Float32Array(frames));
      for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) ch[c][i] = v.getInt16(p + 8 + (i * channels + c) * 2, true) / 32768;
      return { rate, ch };
    }
    p += 8 + size + (size % 2);
  }
  return { rate, ch: [] };
}

/**
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {Record} record
 * @param {(text: string) => void} say
 * @returns {Promise<void>}
 */
export async function checkAutomation(engine, defs, record, say) {
  // ---- on time: a stepped master fader, against edits at the same blocks ----
  say('Automation: on time…');
  {
    const song = toneSong(defs, 32);
    const target = { kind: 'mix', id: '0', sub: '', param: 'volume' };
    // Song steps 4..12: 0.3 from 4, a jump to 0.9 at 6, a jump to 0.6 at 9, held after 12.
    must(song, { op: 'autoAdd', auto: { id: 'k', name: 'Master', lengthSteps: 8, target, points: {
      a: { id: 'a', tick: 0, value: 0.3 }, b: { id: 'b', tick: 2 * T, value: 0.3 }, c: { id: 'c', tick: 2 * T, value: 0.9 },
      d: { id: 'd', tick: 5 * T, value: 0.9 }, e: { id: 'e', tick: 5 * T, value: 0.6 },
    } } }, defs);
    must(song, { op: 'placeAdd', placement: { id: 'bk', patternId: 'k', lane: 1, startStep: 4, lengthSteps: 8 } }, defs);
    const seconds = 2.4;
    const a = await engine.renderOfflineDetailed(defs, song, playSong(seconds - 0.2), seconds, RATE);
    // The same song without the clip, the fader set by edits at the first block at or after each step.
    const plain = JSON.parse(JSON.stringify(song));
    must(plain, { op: 'autoRemove', autoId: 'k' }, defs);
    const travel = /** @type {any} */ (autoTravel(song, defs, /** @type {any} */ (cleanTarget(target))));
    const sps = spsOf(song.bpm);
    /** @type {TimedEvent[]} */
    const ev = playSong(seconds - 0.2);
    for (const [step, n] of [[4, 0.3], [6, 0.9], [9, 0.6]]) {
      const frame = Math.ceil(step / sps / BLOCK) * BLOCK;
      ev.push({ time: frame / RATE, type: 'edit', edit: { op: 'mixSet', mixer: 0, key: 'volume', value: autoReal(n, travel) } });
    }
    ev.sort((x, y) => x.time - y.time);
    const b = await engine.renderOfflineDetailed(defs, plain, ev, seconds, RATE);
    let same = true;
    let worst = 0;
    for (let c = 0; c < 2; c++) {
      const x = a.buffer.getChannelData(c), y = b.buffer.getChannelData(c);
      for (let i = 0; i < x.length; i++) { const d = Math.abs(x[i] - y[i]); if (d > 0) same = false; if (d > worst) worst = d; }
    }
    const ch = [a.buffer.getChannelData(0), a.buffer.getChannelData(1)];
    const lv = (/** @type {number} */ s0, /** @type {number} */ s1) => rmsDb(ch, Math.round(s0 / sps), Math.round(s1 / sps));
    const levels = [lv(2, 3.8), lv(4.5, 5.8), lv(6.5, 8.8), lv(9.5, 11.8), lv(12.5, 15)];
    const steps = levels[1] < levels[0] - 10 && levels[2] > levels[1] + 15 && levels[3] < levels[2] - 4 && Math.abs(levels[4] - levels[3]) < 0.5;
    record(G, 'A clip that steps the master fader at song steps 4, 6 and 9 makes exactly the samples of the same song with the fader set by edits at the first block at or after each step (timed by the sound thread)',
      same && steps && a.problems.length === 0 && b.problems.length === 0,
      (same ? 'bit for bit' : 'differs by up to ' + worst.toExponential(2)) + '; levels before, 0.3, 0.9, 0.6, held: ' + levels.map((x) => x.toFixed(1)).join(' / ') + ' dB' +
      (a.problems.length + b.problems.length ? '; problems: ' + a.problems.concat(b.problems).join('; ') : ''));
  }

  // ---- the knob: what the meter reports, step by step ----
  say('Automation: the knobs…');
  {
    const song = toneSong(defs, 64);
    const cut = defs.synth.params.find((d) => d.id === 'filter1.cutoff') || defs.synth.params.find((d) => d.kind === 'number' && d.curve === 'exp');
    must(song, { op: 'fxAdd', trackId: 'a', fx: createEffect(defs, 'delay', 'fd') }, defs);
    must(song, { op: 'mixFxPut', mixer: 0, slot: 0, effect: createSlotEffect(defs, 'delay', 'sd') }, defs);
    const targets = [
      { kind: 'param', id: 'a', sub: '', param: cut ? cut.id : 'x' },
      { kind: 'track', id: 'a', sub: '', param: 'pan' },
      { kind: 'fx', id: 'a', sub: 'fd', param: 'feedback' },
      { kind: 'slot', id: 'sd', sub: '', param: 'time' },
    ];
    targets.forEach((target, i) => {
      // A rising line over steps 8..16 (bent for the cutoff), held after.
      must(song, { op: 'autoAdd', auto: { id: 'k' + i, lengthSteps: 8, target, points: {
        a: { id: 'a', tick: 0, value: 0.1 + i * 0.05, tension: i === 0 ? 0.5 : 0 }, b: { id: 'b', tick: 8 * T, value: 0.9 - i * 0.1 },
      } } }, defs);
      must(song, { op: 'placeAdd', placement: { id: 'b' + i, patternId: 'k' + i, lane: 1 + i, startStep: 8, lengthSteps: 8 } }, defs);
    });
    const lines = autoLines(song);
    const sps = spsOf(song.bpm);
    const stepTime = (/** @type {number} */ s) => s / sps / RATE;
    /** @type {TimedEvent[]} */
    const ev = [
      { time: 0, type: 'session', op: { op: 'play', mode: 'song', fromStep: 0 } },
      // Step 20 (held): the cutoff turned by hand.
      { time: stepTime(20), type: 'edit', edit: { op: 'paramSet', trackId: 'a', param: cut ? cut.id : 'x', value: 500 } },
      // Step 24: back to step 2 (before the first block), then on into the blocks again.
      { time: stepTime(24), type: 'session', op: { op: 'seek', step: 2 } },
      { time: stepTime(24) + stepTime(14), type: 'session', op: { op: 'stop' } },
      // Pattern mode from there: no automation moves.
      { time: stepTime(24) + stepTime(15), type: 'session', op: { op: 'pick', patternId: 'p', atStep: 0 } },
      { time: stepTime(24) + stepTime(15), type: 'session', op: { op: 'play', mode: 'pattern', fromStep: 0 } },
    ];
    const seconds = stepTime(24) + stepTime(22);
    const r = await engine.renderOfflineDetailed(defs, song, ev, seconds, RATE);
    const back = BLOCK * sps; // the meter's step is where the next block starts; the value is the one at the last block's start
    let worst = 0;
    let inside = 0;
    let before = 0;
    let beforeBad = 0;
    let held = 0;
    let heldBad = '';
    let manual = 0;
    let manualBad = 0;
    let again = 0;
    let pattern = 0;
    let patternBad = 0;
    let patternFirst = '';
    let phase = 0; // 0 first pass, 1 after the seek, 2 pattern mode
    let lastStep = -1;
    for (const m of r.meters) {
      if (!m.playing) continue;
      if (m.mode === 'pattern') {
        // Pattern mode: the values stay where Song mode left them (held, as after a stop).
        phase = 2;
        pattern++;
        const now = JSON.stringify(m.auto || []);
        if (patternFirst === '') patternFirst = now; else if (now !== patternFirst) patternBad++;
        continue;
      }
      if (lastStep >= 0 && m.step < lastStep - 1) phase = 1;
      lastStep = m.step;
      const at = m.step - back;
      const got = new Map((m.auto || []).map((/** @type {any} */ x) => [x.kind, x.value]));
      if (at < 8 - 1e-9) { before++; if (got.size) beforeBad++; continue; }
      if (phase === 0 && at >= 20 + 0.25 && at < 23.9) {
        // After the knob was turned by hand while the line holds: the hand's value stands.
        manual++;
        if (got.has('param') || got.size !== 3) manualBad++;
        continue;
      }
      if (at >= 16 && at < 20) {
        held++;
        for (const L of lines) {
          const v = autoReal(autoValueAt(L, 16), /** @type {any} */ (autoTravel(song, defs, L.target)));
          if (got.get(L.target.kind) !== v) heldBad = L.target.kind + ' ' + got.get(L.target.kind) + ' vs ' + v;
        }
        continue;
      }
      if (at >= 8 && at < 16) {
        if (phase === 1) again++;
        else inside++;
        for (const L of lines) {
          const travel = /** @type {any} */ (autoTravel(song, defs, L.target));
          const want = autoReal(autoValueAt(L, at), travel);
          const v = got.get(L.target.kind);
          const d = v === undefined ? Infinity : Math.abs(v - want) / Math.max(1e-9, travel.max - travel.min);
          if (d > worst) worst = d;
        }
      }
    }
    record(G, 'The meter reports each automated control (a synth knob on a bent line, an instrument\'s pan, its own effect, a mixer slot) at the line\'s value for the step of its block',
      inside > 5 && worst < 1e-6 && r.problems.length === 0, inside + ' meters inside the blocks, largest difference ' + worst.toExponential(2) + ' of the travel' + (r.problems.length ? '; ' + r.problems.join('; ') : ''));
    record(G, 'Before the first block nothing moves; after the last the end value is held; a knob turned by hand while it holds keeps the hand\'s value',
      before > 3 && beforeBad === 0 && held > 3 && heldBad === '' && manual > 3 && manualBad === 0,
      'before ' + before + ' (' + beforeBad + ' wrong), held ' + held + (heldBad ? ' (' + heldBad + ')' : '') + ', after the hand ' + manual + ' (' + manualBad + ' wrong)');
    record(G, 'A jump back before the first block, then on into it: the line moves the controls again; Pattern mode moves nothing (the values stay where Song mode left them)',
      again > 5 && pattern > 3 && patternBad === 0 && patternFirst !== '[]' && patternFirst !== '', 'inside again ' + again + ', pattern mode meters ' + pattern + ' (' + patternBad + ' with automation)');
  }

  // ---- WAV export ----
  say('Automation: WAV export…');
  {
    const song = toneSong(defs, 24);
    const plain = JSON.parse(JSON.stringify(song));
    must(song, { op: 'autoAdd', auto: { id: 'k', lengthSteps: 4, target: { kind: 'mix', id: '0', sub: '', param: 'volume' }, points: { a: { id: 'a', tick: 0, value: 0 } } } }, defs);
    must(song, { op: 'placeAdd', placement: { id: 'bk', patternId: 'k', lane: 1, startStep: 12, lengthSteps: 4 } }, defs);
    const opts = { fromStep: 0, toStep: 24, tailSeconds: 0.3, sampleRate: 48000, bits: 16 };
    const wa = readWav(await (await engine.renderWav(defs, song, opts)).arrayBuffer());
    const wb = readWav(await (await engine.renderWav(defs, plain, opts)).arrayBuffer());
    const sps = spsOf(song.bpm);
    const f = (/** @type {number} */ s) => Math.round(s / sps);
    let firstSame = wa.ch.length === 2 && wb.ch.length === 2;
    for (let c = 0; c < 2 && firstSame; c++) for (let i = 0; i < f(11.9); i++) if (wa.ch[c][i] !== wb.ch[c][i]) { firstSame = false; break; }
    const quiet = rmsDb(wa.ch, f(13), f(23));
    const loud = rmsDb(wb.ch, f(13), f(23));
    record(G, 'WAV export follows automation: a clip pulling the master fader to 0 at step 12 makes the file silent from there on (held after its block); before it, the file is the same as without the clip',
      firstSame && quiet < -90 && loud > -40, 'before step 12 ' + (firstSame ? 'the same samples' : 'DIFFERENT') + '; steps 13 to 23: ' + quiet.toFixed(1) + ' dB with the clip, ' + loud.toFixed(1) + ' dB without');
  }

  // ---- the cost ----
  say('Automation: the cost…');
  {
    const song = toneSong(defs, 64);
    const plain = JSON.parse(JSON.stringify(song));
    const params = defs.synth.params.filter((d) => d.kind === 'number' && d.mod).slice(0, 12);
    const targets = params.map((d) => ({ kind: 'param', id: 'a', sub: '', param: d.id })).concat([
      { kind: 'track', id: 'a', sub: '', param: 'pan' }, { kind: 'track', id: 'a', sub: '', param: 'volume' },
      { kind: 'mix', id: '0', sub: '', param: 'pan' }, { kind: 'mix', id: '1', sub: '', param: 'volume' },
    ]);
    targets.forEach((target, i) => {
      must(song, { op: 'autoAdd', auto: { id: 'c' + i, lengthSteps: 16, target, points: { a: { id: 'a', tick: 0, value: 0.3 }, b: { id: 'b', tick: 16 * T, value: 0.7, tension: 0.3 } } } }, defs);
      must(song, { op: 'placeAdd', placement: { id: 'q' + i, patternId: 'c' + i, lane: 1 + (i % 30), startStep: 0, lengthSteps: 64 } }, defs);
    });
    const seconds = 4;
    /** @param {Song} s */
    const busy = async (s) => {
      const r = await engine.renderOfflineDetailed(defs, s, playSong(seconds), seconds, RATE);
      const last = r.meters[r.meters.length - 1];
      return last ? (last.busyMs * 1000) / (last.frames / BLOCK) : NaN;
    };
    // Each twice, the faster kept (an offline render shares the PC with everything else).
    const without = Math.min(await busy(plain), await busy(plain));
    const withAuto = Math.min(await busy(song), await busy(song));
    record(G, 'The cost: ' + targets.length + ' automated controls moving all the time', Number.isFinite(withAuto) && withAuto - without < 60,
      'time per 128-sample block ' + without.toFixed(1) + ' us without automation, ' + withAuto.toFixed(1) + ' us with ' + targets.length + ' moving controls (a block lasts 2667 us)');
  }
}
