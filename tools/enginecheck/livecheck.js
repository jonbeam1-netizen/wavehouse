// Checks for item 57 (record what you play, a MIDI keyboard, the metronome and count-in), on sound
// made into memory, never the speakers:
//   - the metronome: a click on every beat while the music plays, the first of each bar louder,
//     silence while stopped and with it off; never in a WAV export;
//   - the count-in: that many clicks, then the music starts exactly one beat after the last click
//     (a drum hit on step 0 lands on that sample); the meter says how much count-in is left;
//   - where a tagged live note was heard: the song position at the next block, or at the frame the
//     player was hearing (moved back by the samples since then), during a count-in before the start;
//   - pitch bend: bend 1 with a range of 2 sounds exactly like the note two semitones up, straight
//     from a synth track and through the sound thread's message; range 0 changes nothing;
//   - the mod wheel and pitch bend as mod sources: a route from the wheel turns a knob.
// Part of tools/engine-check.html (group "live"; ?only=live runs it alone).

import { createSong, createTrack, createPattern } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { SynthTrack } from '../../engine/dsp/synthTrack.js';
import { makeBench, runTrack, eventsOf } from './soundprint.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {(group: string, name: string, pass: boolean, detail: string) => void} Record */

const G = 'Record, MIDI keyboard, metronome (item 57)';
const RATE = 48000;
/** A beat at 120 BPM, in samples. */
const BEAT = RATE / 2;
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
 * A song at 120 BPM with a kit 'k' (a kick on step 0 of the first pattern, nothing else) and a
 * synth 's' playing a plain tone.
 * @param {Defs} defs
 * @returns {{song: Song, pid: string}}
 */
function songOf(defs) {
  const song = createSong(defs);
  for (const id of [...song.trackOrder]) must(song, { op: 'trackRemove', trackId: id }, defs);
  must(song, { op: 'songSet', key: 'bpm', value: 120 }, defs);
  must(song, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'Kit', 0), index: 0 }, defs);
  const s = createTrack(defs, 'synth', 's', 'Synth', 1);
  Object.assign(s.params, TONE);
  must(song, { op: 'trackAdd', track: s, index: 1 }, defs);
  const pid = 'p1';
  if (!song.patterns[pid]) must(song, { op: 'patternAdd', pattern: createPattern(pid, '', 16, -1) }, defs);
  return { song, pid };
}

/**
 * The first sample (from `from`) whose size is over `level`, or -1.
 * @param {Float32Array} ch
 * @param {number} from
 * @param {number} to
 * @param {number} level
 * @returns {number}
 */
function onset(ch, from, to, level) {
  for (let i = Math.max(0, from); i < Math.min(ch.length, to); i++) if (Math.abs(ch[i]) > level) return i;
  return -1;
}

/**
 * The loudest sample in [from, to).
 * @param {Float32Array} ch
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
function peak(ch, from, to) {
  let p = 0;
  for (let i = Math.max(0, from); i < Math.min(ch.length, to); i++) p = Math.max(p, Math.abs(ch[i]));
  return p;
}

/**
 * @param {Engine} engine
 * @param {any} data      from dataLoader.js loadData()
 * @param {Record} record
 * @returns {Promise<void>}
 */
export async function checkLive(engine, data, record) {
  const defs = data.defs;

  // ---- the metronome (the music starts on the block at frame P0: an offline render runs the
  // session ops due at the very start of a block before the sequencer, as the sound thread does
  // with messages that arrive between blocks)
  const P0 = 1280;
  {
    const { song, pid } = songOf(defs);
    const play = [{ time: 0, type: 'session', op: { op: 'pick', patternId: pid, atStep: 0 } }, { time: P0 / RATE, type: 'session', op: { op: 'play', mode: 'pattern', fromStep: 0 } }];
    const on = await engine.renderOfflineDetailed(defs, song, [{ time: 0, type: 'click', on: true }, ...play], 2.2, RATE);
    const L = on.buffer.getChannelData(0);
    const starts = [0, 1, 2, 3, 4].map((k) => onset(L, P0 + k * BEAT - 4, P0 + k * BEAT + 400, 0.02));
    const ok = starts.every((s, k) => s >= P0 + k * BEAT && s <= P0 + k * BEAT + 8);
    const at = (/** @type {number} */ k) => peak(L, P0 + k * BEAT, P0 + k * BEAT + 2000);
    const accent = at(0) > at(1) * 1.2 && at(4) > at(1) * 1.2;
    const quietBetween = peak(L, P0 + BEAT / 2, P0 + BEAT - 50) < 1e-4 && peak(L, 0, P0) === 0;
    record(G, 'metronome on, playing: a click starts on every beat (to the sample), the first of a bar louder, silence between', ok && accent && quietBetween,
      'click starts ' + starts.join(', ') + ' (beats every ' + BEAT + ' from ' + P0 + '); first ' + at(0).toFixed(3) + ', second ' + at(1).toFixed(3) + ', between ' + peak(L, P0 + BEAT / 2, P0 + BEAT - 50).toExponential(1));
    const off = await engine.renderOfflineDetailed(defs, song, play, 1.2, RATE);
    const stopped = await engine.renderOfflineDetailed(defs, song, [{ time: 0, type: 'click', on: true }], 1.2, RATE);
    const pOff = peak(off.buffer.getChannelData(0), 0, off.buffer.length);
    const pStopped = peak(stopped.buffer.getChannelData(0), 0, stopped.buffer.length);
    record(G, 'metronome off: no click while playing; metronome on: no click while stopped', pOff === 0 && pStopped === 0, 'off ' + pOff + ', stopped ' + pStopped);
    const clicks = on.meters.length ? on.meters[on.meters.length - 1].clicks : -1;
    record(G, 'the meter counts the clicks (5 in 2.2 s at 120 BPM)', clicks === 5, String(clicks));
    // Song mode over a loop going round: the click follows the music across the wrap.
    const loopSong = songOf(defs).song;
    const loopEvents = [
      { time: 0, type: 'click', on: true },
      { time: 0, type: 'session', op: { op: 'loopSet', on: true, startStep: 0, endStep: 6 } },
      { time: P0 / RATE, type: 'session', op: { op: 'play', mode: 'song', fromStep: 0 } },
    ];
    const lp = await engine.renderOfflineDetailed(defs, loopSong, loopEvents, 1.6, RATE);
    const LL = lp.buffer.getChannelData(0);
    // 6 steps = 0.75 s: beats at 0 (bar), 0.5 s (step 4), then the loop goes round at 0.75 s (step 0 again: a bar).
    const want = [0, BEAT, 1.5 * BEAT, 2.5 * BEAT].map((x) => P0 + x);
    const lStarts = want.map((at) => onset(LL, at - 4, at + 400, 0.02));
    record(G, 'song mode with a loop: a click on every beat, and on the loop\'s start each time it goes round', lStarts.every((s, k) => s >= want[k] && s <= want[k] + 8), lStarts.join(', ') + ' (wanted ' + want.join(', ') + ')');
  }

  // ---- the count-in
  {
    const { song, pid } = songOf(defs);
    must(song, { op: 'noteAdd', patternId: pid, trackId: 'k', note: { id: 'kick', start: 0, length: 24, pitch: 36, vel: 1 } }, defs);
    const at = 1280;
    const events = [
      { time: 0, type: 'session', op: { op: 'pick', patternId: pid, atStep: 0 } },
      { time: 1000 / RATE, type: 'countIn', beats: 4 },
      { time: at / RATE, type: 'session', op: { op: 'play', mode: 'pattern', fromStep: 0 } },
    ];
    const r = await engine.renderOfflineDetailed(defs, song, events, 2.4, RATE);
    const L = r.buffer.getChannelData(0);
    const clicks = [0, 1, 2, 3].map((k) => onset(L, at + k * BEAT - 4, at + k * BEAT + 400, 0.02));
    const music = at + 4 * BEAT;
    const kick = onset(L, music - 2000, music + 2000, 0.01);
    const clicksOk = clicks.every((s, k) => s >= at + k * BEAT && s <= at + k * BEAT + 8);
    record(G, 'count-in of 4 beats: four clicks a beat apart, then the music starts exactly one beat after the last (the kick on step 0 lands on that sample)',
      clicksOk && kick >= music && kick <= music + 8, 'clicks ' + clicks.join(', ') + ', kick at ' + kick + ' (wanted ' + music + ')');
    const early = r.meters.find((m) => m.frames > at + BEAT && m.frames < at + 2 * BEAT);
    const late = r.meters.find((m) => m.frames > music + 2000);
    record(G, 'during the count-in the meter says how many steps are left and that the music is not playing yet; afterwards it plays',
      !!early && early.countIn > 8 && early.countIn < 14 && !early.playing && !!late && late.countIn === 0 && late.playing,
      JSON.stringify({ early: early && [early.countIn, early.playing], late: late && [late.countIn, late.playing] }));
    // A count-in asked for and then a stop: nothing plays, nothing clicks after the stop.
    const stopEvents = [...events, { time: (at + 1.5 * BEAT) / RATE, type: 'session', op: { op: 'stop' } }];
    const s = await engine.renderOfflineDetailed(defs, song, stopEvents, 2.4, RATE);
    const after = peak(s.buffer.getChannelData(0), at + 2 * BEAT - 50, s.buffer.length);
    record(G, 'a stop during the count-in ends it: no more clicks, the music never starts', after < 1e-4, 'after the stop ' + after.toExponential(1));
    // Without a count-in asked for, play starts at once (as before item 57).
    const plain = await engine.renderOfflineDetailed(defs, song, [events[0], events[2]], 0.5, RATE);
    const k0 = onset(plain.buffer.getChannelData(0), 0, 4000, 0.01);
    record(G, 'no count-in asked: the music starts at once', k0 >= at && k0 <= at + 8, 'kick at ' + k0);
  }

  // ---- where a tagged live note was heard
  {
    const { song, pid } = songOf(defs);
    const sps = 8 / RATE;
    const events = [
      { time: 0, type: 'session', op: { op: 'pick', patternId: pid, atStep: 0 } },
      { time: 0, type: 'session', op: { op: 'play', mode: 'pattern', fromStep: 0 } },
      { time: 24000 / RATE, type: 'noteOn', trackId: 's', pitch: 60, vel: 0.8, tag: 1 },
      { time: 24000 / RATE, type: 'noteOn', trackId: 's', pitch: 64, vel: 0.8, tag: 2, heard: 12000 },
      { time: 36000 / RATE, type: 'noteOff', trackId: 's', pitch: 60, tag: 1, heard: 30000 },
      { time: 40000 / RATE, type: 'session', op: { op: 'stop' } },
      { time: 42000 / RATE, type: 'noteOff', trackId: 's', pitch: 64, tag: 2 },
    ];
    const r = await engine.renderOfflineDetailed(defs, song, events, 1, RATE);
    const a = r.notesAt;
    // The event runs inside the block of frame 24000 (23936..24063): the next block starts at 24064.
    const ok = a.length === 4
      && a[0].tag === 1 && a[0].on && Math.abs(a[0].step - 24064 * sps) < 1e-6
      && a[1].tag === 2 && Math.abs(a[1].step - 12000 * sps) < 1e-6
      && a[2].tag === 1 && !a[2].on && Math.abs(a[2].step - 30000 * sps) < 1e-6
      && a[3].tag === 2 && !a[3].playing;
    record(G, 'a tagged note is answered with where it was heard: the next block\'s place, or the frame the player heard (moved back), and "not playing" after a stop', ok,
      JSON.stringify(a.map((x) => [x.tag, x.on, Number(x.step.toFixed(4)), x.playing])));
    const c = await engine.renderOfflineDetailed(defs, song, [
      { time: 0, type: 'session', op: { op: 'pick', patternId: pid, atStep: 0 } },
      { time: 0, type: 'countIn', beats: 4 },
      { time: 1280 / RATE, type: 'session', op: { op: 'play', mode: 'pattern', fromStep: 0 } },
      { time: (1280 + 3 * BEAT) / RATE, type: 'noteOn', trackId: 's', pitch: 60, vel: 0.8, tag: 7, heard: 1280 + 3 * BEAT },
    ], 2, RATE);
    const n = c.notesAt[0];
    record(G, 'during a count-in a note is answered before the start: one beat before it, the start minus 4 steps', !!n && n.playing && Math.abs(n.step + 4) < 1e-6, JSON.stringify(n));
  }

  // ---- pitch bend and the mod wheel, straight from a synth track
  {
    const bench = makeBench(data);
    /**
     * A synth with a patch, a bend and a wheel set before the note, one note from 0.1 s.
     * @param {Object} params
     * @param {any[]} mods
     * @param {number} bend
     * @param {number} wheel
     * @param {number} pitch
     * @returns {Float32Array}
     */
    const render = (params, mods, bend, wheel, pitch) => {
      const song = createSong(defs);
      must(song, { op: 'trackAdd', track: createTrack(defs, 'synth', 't1', 'Check', 0), index: 0 }, defs);
      must(song, { op: 'patchLoad', trackId: 't1', params: Object.assign({}, TONE, params), mods, lfos: undefined }, defs);
      const track = new SynthTrack('t1', bench.shared, bench.map, bench.S);
      track.load(song.tracks.t1, true);
      track.setBend(bend);
      track.setModWheel(wheel);
      return runTrack(track, eventsOf([[pitch, 0.8, 0.1, 0.5]]), Math.round(0.7 * RATE), bench.numbers.modBlock).L;
    };
    const diff = (/** @type {Float32Array} */ x, /** @type {Float32Array} */ y) => { let d = 0; for (let i = 0; i < x.length; i++) d = Math.max(d, Math.abs(x[i] - y[i])); return d; };
    const up = render({ 'voice.bendRange': 2 }, [], 1, 0, 60);
    const two = render({ 'voice.bendRange': 2 }, [], 0, 0, 62);
    const down = render({ 'voice.bendRange': 12 }, [], -1, 0, 60);
    const octave = render({ 'voice.bendRange': 12 }, [], 0, 0, 48);
    const none = render({ 'voice.bendRange': 0 }, [], 1, 0, 60);
    const plain = render({ 'voice.bendRange': 0 }, [], 0, 0, 60);
    const loud = peak(two, 0, two.length);
    record(G, 'pitch bend: up all the way with a range of 2 is the note 2 semitones up; down with 12 is an octave down; with a range of 0 nothing changes (sample for sample)',
      loud > 0.01 && diff(up, two) < 1e-5 && diff(down, octave) < 1e-5 && diff(none, plain) === 0,
      'differences ' + [diff(up, two), diff(down, octave), diff(none, plain)].map((x) => x.toExponential(1)).join(', ') + ', level ' + loud.toFixed(3));
    const route = [{ id: 'm1', source: 'modwheel', target: 'osc1.level', amount: -1 }];
    const wheelDown = render({}, route, 0, 0, 60);
    const wheelUp = render({}, route, 0, 1, 60);
    const routeBend = [{ id: 'm2', source: 'bend', target: 'osc1.level', amount: -1 }];
    const bendRest = render({ 'voice.bendRange': 0 }, routeBend, 0, 0, 60);
    const bendUp = render({ 'voice.bendRange': 0 }, routeBend, 1, 0, 60);
    const pd = peak(wheelDown, 0, wheelDown.length);
    const pu = peak(wheelUp, 0, wheelUp.length);
    record(G, 'the mod wheel and pitch bend as mod sources: a route from the wheel (or the bend) down to the oscillator\'s level silences it when moved, and does nothing at rest',
      pd > 0.01 && pu < pd * 0.05 && diff(bendRest, plain) < 1e-6 && peak(bendUp, 0, bendUp.length) < pd * 0.05,
      'wheel at rest ' + pd.toFixed(3) + ', up ' + pu.toFixed(4) + '; bend up ' + peak(bendUp, 0, bendUp.length).toFixed(4));
  }

  // ---- pitch bend through the sound thread's own message
  {
    const { song } = songOf(defs);
    must(song, { op: 'paramSet', trackId: 's', param: 'voice.bendRange', value: 2 }, defs);
    const bent = await engine.renderOffline(defs, song, [
      { time: 0, type: 'bend', trackId: 's', value: 1 },
      { time: 0.1, type: 'noteOn', trackId: 's', pitch: 60, vel: 0.8 },
    ], 0.5, RATE);
    const straight = await engine.renderOffline(defs, song, [{ time: 0.1, type: 'noteOn', trackId: 's', pitch: 62, vel: 0.8 }], 0.5, RATE);
    const x = bent.getChannelData(0);
    const y = straight.getChannelData(0);
    let d = 0;
    for (let i = 0; i < x.length; i++) d = Math.max(d, Math.abs(x[i] - y[i]));
    record(G, 'through the sound thread: a bend message on the synth, then a note, sounds like the note 2 semitones up', peak(y, 0, y.length) > 0.01 && d < 1e-4, 'difference ' + d.toExponential(1));
  }

  // ---- never in a WAV export
  {
    const { song, pid } = songOf(defs);
    must(song, { op: 'placeAdd', placement: { id: 'b', patternId: pid, lane: 0, startStep: 0, lengthSteps: 16 } }, defs);
    engine.setClick(true);
    const blob = await engine.renderWav(defs, song, { tailSeconds: 0.2 });
    engine.setClick(false);
    const bytes = new Int16Array((await blob.arrayBuffer()).slice(44));
    let loudest = 0;
    for (let i = 0; i < bytes.length; i++) loudest = Math.max(loudest, Math.abs(bytes[i]));
    record(G, 'the metronome is never in a WAV export (on for this player, an empty song exports silent)', loudest === 0, 'loudest sample ' + loudest);
  }
}
