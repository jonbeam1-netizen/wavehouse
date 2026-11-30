// Checks for players' own sounds in the engine (song format 7, stage 4a). Silent: every sound is made
// into memory. The test sounds are made in code (tools/filescheck/testSound.js), no files.
//   - a loaded sound plays bit for bit like the same samples as a built-in-style bank entry,
//   - the sound worker makes the very same levels as the page would,
//   - through the whole sound thread: it plays when the PC has it; without it the thread asks for
//     "file:<id>" and stays silent,
//   - the decoder (soundShelf.js decodeSoundFile): a WAV keeps its samples exactly, equal sides become
//     mono, 96000 comes down to 48000, a long file is refused with its sentence, junk is refused.
import { createSong, createTrack } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { SynthShared } from '../../engine/dsp/synthTrack.js';
import { SamplerTrack } from '../../engine/dsp/sampler.js';
import { SoundBank } from '../../engine/dsp/soundBank.js';
import { buildLevels } from '../../engine/sounds/levels.js';
import { readyFromPcm, entryForPcm } from '../../engine/sounds/pcm.js';
import { decodeSoundFile, SOUND_TEXT } from '../../soundShelf.js';
import { makeTestPcm, wavFileOf } from '../filescheck/testSound.js';
import { runTrack, eventsOf, PRINT_RATE } from './soundprint.js';

const G = 'Players\' own sounds';

/**
 * @param {Float32Array} d
 * @returns {number}
 */
function rmsOf(d) {
  let s = 0;
  for (let i = 0; i < d.length; i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.max(1, d.length));
}

/**
 * True when two lists of numbers are the same bit for bit.
 * @param {Float32Array} a
 * @param {Float32Array} b
 * @returns {boolean}
 */
function sameBits(a, b) {
  if (a.length !== b.length) return false;
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length);
  const y = new Uint32Array(b.buffer, b.byteOffset, b.length);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/**
 * A song with one sampler 's' playing a loaded sound (and the sound in the table).
 * @param {any} defs
 * @param {string} id
 * @param {any} entry
 * @param {Object<string, number>} params
 * @returns {any}
 */
function songWith(defs, id, entry, params) {
  const song = createSong(defs);
  const must = (/** @type {any} */ e) => { if (applyEdit(song, e, defs) === null) throw new Error('refused ' + JSON.stringify(e).slice(0, 80)); };
  must({ op: 'soundAdd', id, sound: entry });
  must({ op: 'trackAdd', track: createTrack(defs, 'sampler', 's', 'S', 0) });
  must({ op: 'patchLoad', trackId: 's', params, sound: { kind: 'file', id } });
  return song;
}

/**
 * @param {(group: string, name: string, pass: boolean, detail: string) => void} record
 * @param {{defs: any, tuning: any}} data
 * @param {any} engine   an Engine (muted)
 * @returns {Promise<void>}
 */
export async function checkFileSounds(record, data, engine) {
  const defs = data.defs;
  const numbers = data.tuning.engine;
  const sn = numbers.sounds || {};
  const shared = new SynthShared(PRINT_RATE, numbers, defs.synth.wavetables.length);
  shared.bpm = 120;
  const bank = new SoundBank();

  // ---- the same samples, two ways into the bank
  const cases = [
    { name: 'stereo at 44100, looped and pitched', pcm: makeTestPcm(1.5, 44100, 2, 3), params: { 'loop.mode': 1, 'loop.start': 0.2, 'loop.end': 0.6 }, notes: [[60, 0.9, 0, 1.2], [72, 0.7, 0.3, 0.9], [43, 1, 0.5, 1.3]] },
    { name: 'mono at 48000, filtered, reversed', pcm: makeTestPcm(1, 48000, 1, 4), params: { 'play.reverse': 1, 'filter.on': 1, 'filter.cutoff': 1500 }, notes: [[60, 1, 0, 0.8], [67, 0.5, 0.2, 0.6]] },
    { name: 'mono at 22050, two octaves up', pcm: makeTestPcm(0.8, 22050, 1, 5), params: {}, notes: [[84, 1, 0, 0.5], [36, 1, 0.1, 0.6]] },
  ];
  let bad = '';
  const levels = [];
  for (const c of cases) {
    const made = await entryForPcm(c.pcm, c.name);
    const song = songWith(defs, made.id, made.entry, c.params);
    bank.add('file:' + made.id, readyFromPcm(c.pcm, sn));
    // The same samples as a built-in-style entry: numbers -1..1 by hand, levels by hand.
    /** @type {Float32Array[]} */
    const chs = [];
    for (let ch = 0; ch < c.pcm.channels; ch++) {
      const d = new Float32Array(c.pcm.frames);
      for (let i = 0; i < c.pcm.frames; i++) { const v = c.pcm.data[i * c.pcm.channels + ch]; d[i] = v < 0 ? v / 32768 : v / 32767; }
      chs.push(d);
    }
    let peak = 0;
    for (const d of chs) for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
    bank.add('test:same', { rate: c.pcm.rate, peak, levels: buildLevels(chs, sn.levels || 5, sn.levelTaps || 47) });
    const frames = Math.round(1.6 * PRINT_RATE);
    const a = new SamplerTrack('s', PRINT_RATE, numbers, defs, bank, shared, numbers.modBlock);
    a.load(song.tracks.s);
    const keyOk = a.key === 'file:' + made.id;
    const outA = runTrack(a, eventsOf(c.notes), frames, numbers.modBlock);
    const b = new SamplerTrack('s', PRINT_RATE, numbers, defs, bank, shared, numbers.modBlock);
    b.load(song.tracks.s);
    b.key = 'test:same';
    const outB = runTrack(b, eventsOf(c.notes), frames, numbers.modBlock);
    const same = sameBits(outA.L, outB.L) && sameBits(outA.R, outB.R);
    levels.push(rmsOf(outA.L).toFixed(3));
    if (!keyOk || !same || rmsOf(outA.L) < 0.01) bad += c.name + (keyOk ? '' : ' (key ' + a.key + ')') + (same ? '' : ' differs') + '; ';
  }
  record(G, 'A loaded sound plays bit for bit like the very same samples as a built-in-style bank entry (stereo 44100 looped, mono 48000 reversed and filtered, mono 22050 pitched)',
    bad === '', bad || 'the same bit for bit; levels ' + levels.join(', '));

  // ---- the sound worker makes the same levels as the page
  {
    const pcm = makeTestPcm(2, 44100, 2, 6);
    const made = await entryForPcm(pcm, 'Worker');
    const key = 'file:' + made.id;
    const before = engine.soundSource;
    engine.soundSource = async (/** @type {string} */ k) => (k === key ? pcm : null);
    const got = (await engine.soundsFor(defs, [key, 'file:' + 'f'.repeat(32)]))[key];
    engine.soundSource = before;
    const mine = readyFromPcm(pcm, sn);
    let same = !!got && got.levels.length === mine.levels.length && got.rate === mine.rate && got.peak === mine.peak;
    if (same) for (let k = 0; k < mine.levels.length; k++) for (let c = 0; c < mine.levels[k].length; c++) same = same && sameBits(got.levels[k][c], mine.levels[k][c]);
    record(G, 'The sound worker makes a loaded sound\'s levels exactly as the page would (and a sound this PC lacks is left out)', same,
      same ? mine.levels.length + ' levels, ' + mine.levels[0].length + ' channels, the same bit for bit' : 'different: ' + (got ? got.levels.length + ' levels' : 'nothing'));
  }

  // ---- through the whole sound thread
  {
    const pcm = makeTestPcm(1, 48000, 2, 7);
    const made = await entryForPcm(pcm, 'Thread');
    const key = 'file:' + made.id;
    const song = songWith(defs, made.id, made.entry, {});
    const events = [{ time: 0.05, type: 'noteOn', trackId: 's', pitch: 60, vel: 1 }, { time: 0.6, type: 'noteOff', trackId: 's', pitch: 60 }];
    const before = engine.soundSource;
    engine.soundSource = async (/** @type {string} */ k) => (k === key ? pcm : null);
    const withIt = await engine.renderOfflineDetailed(defs, song, /** @type {any} */ (events), 0.8, PRINT_RATE);
    engine.soundSource = null;
    const without = await engine.renderOfflineDetailed(defs, song, /** @type {any} */ (events), 0.8, PRINT_RATE);
    engine.soundSource = before;
    const lvl = rmsOf(withIt.buffer.getChannelData(0));
    const quiet = rmsOf(without.buffer.getChannelData(0));
    const asked = without.problems.some((p) => p.includes(key));
    record(G, 'Through the whole sound thread: a loaded sound the PC has plays; one it lacks is silence, and the sound thread asks for "file:<id>" (which reaches engine.onNeedSound in the game)',
      lvl > 0.01 && withIt.problems.length === 0 && quiet === 0 && asked,
      'level ' + lvl.toFixed(3) + ' with it, ' + quiet + ' without; asked: ' + asked + (withIt.problems.length ? '; problems: ' + withIt.problems.join(' / ') : ''));
  }

  // ---- the decoder
  {
    const limits = defs.limits;
    const orig = makeTestPcm(0.7, 44100, 2, 8);
    const a = await decodeSoundFile(new File([wavFileOf(orig)], 'My kick.wav'), limits);
    const exact = !!a.pcm && a.pcm.rate === 44100 && a.pcm.channels === 2 && a.pcm.frames === orig.frames && a.pcm.data.every((v, i) => v === orig.data[i]);
    const idSame = !!a.pcm && (await entryForPcm(a.pcm, 'x')).id === (await entryForPcm(orig, 'y')).id;
    // Equal sides: one channel.
    const monoSrc = makeTestPcm(0.3, 32000, 1, 9);
    const twin = { rate: 32000, channels: 2, frames: monoSrc.frames, data: new Int16Array(monoSrc.frames * 2) };
    for (let i = 0; i < monoSrc.frames; i++) { twin.data[2 * i] = monoSrc.data[i]; twin.data[2 * i + 1] = monoSrc.data[i]; }
    const m = await decodeSoundFile(new File([wavFileOf(twin)], 'twin.wav'), limits);
    const mono = !!m.pcm && m.pcm.channels === 1 && m.pcm.data.every((v, i) => v === monoSrc.data[i]);
    // 96000: brought down to 48000 by our own filter.
    const hi = await decodeSoundFile(new File([wavFileOf(makeTestPcm(0.5, 96000, 1, 10))], 'hi.wav'), limits);
    const down = !!hi.pcm && hi.pcm.rate === 48000 && hi.pcm.frames === 24000 && hi.resampledFrom === 96000;
    // Too long: refused from the header, with how long it is.
    const long = await decodeSoundFile(new File([wavFileOf(makeTestPcm(12.5, 8000, 1, 11))], 'long.wav'), limits);
    const longOk = long.pcm === null && long.refusal === 'This file is 12.5 seconds long. A sound can be at most 10 seconds: shorten it and load it again.';
    const junk = await decodeSoundFile(new File([new Uint8Array(5000).fill(7)], 'notes.txt'), limits);
    const junkOk = junk.pcm === null && junk.refusal === SOUND_TEXT.notSound;
    record(G, 'Loading a file: a WAV keeps its samples exactly (the same id as the samples themselves), equal sides become mono, 96000 comes down to 48000, a 12.5 s file is refused saying so, a file that is not a sound is refused',
      exact && idSame && a.name === 'My kick' && mono && down && longOk && junkOk,
      JSON.stringify({ exact, idSame, name: a.name, mono, down, long: long.refusal, junk: junk.refusal }));
  }
}
