// Checks of the arpeggiator (item 69, song format 11). Part of tools/engine-check.html (group "arp";
// ?only=arp runs it alone).
//   Without sound: the same Sequencer and Arp classes the sound thread uses are run block by block
//   (arpEvents, the function the sound thread calls per instrument), and the notes the instrument is
//   asked to play are compared, to the sample, with where they should be: the clock at several
//   tempos and Times, every Direction, Gate, Range, Repeat, Slide, Chord, live keys, the arp switched
//   on and off while notes are held, stop, and that every note started is also ended.
//   With sound: an arp renders exactly like the same notes written in the piano roll; live keys and
//   Stop leave nothing ringing; an instrument whose arp is Off renders bit for bit as before.
// renderArpDemos(engine, data) makes WAVs for the ear (run by hand; see the bottom of this file).

import { createSong, createTrack, createPattern, TICKS_PER_STEP, arpOn } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { createSession, applySession } from '../../song/session.js';
import { Sequencer, SeqTrack } from '../../engine/seq/sequencer.js';
import { Arp, arpEvents, FROM_LIVE } from '../../engine/seq/arp.js';
import { encodeWav } from '../../engine/wav.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {(group: string, name: string, ok: boolean, detail: string) => void} Record */

const G = 'Arpeggiator';
const BLOCK = 128;
const SR = 48000;

/**
 * One note the instrument was asked to start or end.
 * @typedef {Object} PlayEvent
 * @property {number} sample
 * @property {boolean} on
 * @property {number} pitch
 * @property {number} vel
 * @property {number} slide
 */

/**
 * Something done at the start of a block: a session op, an edit, or a live key.
 * @typedef {Object} Step
 * @property {number} block
 * @property {any} [op]
 * @property {any} [edit]
 * @property {{on: boolean, pitch: number, vel?: number}} [live]
 */

/**
 * Runs the sequencer and the synth's arp over a song, block by block, the way the sound thread does
 * (engine/worklet/processor.js: seqer.run, then arpEvents per instrument; a live key goes to the arp
 * while it is on, else straight to the instrument, which here is an event at the block's start).
 * @param {Defs} defs
 * @param {Song} song
 * @param {Step[]} steps
 * @param {number} blocks
 * @returns {{events: PlayEvent[], arp: Arp}}
 */
export function runArp(defs, song, steps, blocks) {
  const seq = new Sequencer(SR, defs.limits.swingMaxSteps);
  const session = createSession();
  const entry = { id: 'syn', seq: new SeqTrack(256, 256) };
  const entries = new Map([['syn', entry]]);
  const list = [entry];
  const arp = new Arp(SR, 256, 'syn');
  /** @type {PlayEvent[]} */
  const events = [];
  for (let b = 0; b < blocks; b++) {
    const track = song.tracks.syn;
    for (const step of steps) {
      if (step.block !== b) continue;
      if (step.op) {
        if (!applySession(session, step.op)) throw new Error('session op refused: ' + JSON.stringify(step.op));
        seq.onSession(step.op, session, entries, song);
      }
      if (step.edit && applyEdit(song, step.edit, defs) === null) throw new Error('edit refused: ' + JSON.stringify(step.edit));
      if (step.live) {
        const v = step.live.vel === undefined ? 0.8 : step.live.vel;
        if (arpOn(track)) arp.queue(step.live.on, step.live.pitch, v);
        else if (step.live.on) { events.push({ sample: b * BLOCK, on: true, pitch: step.live.pitch, vel: v, slide: 0 }); arp.hold(step.live.pitch, v, 0, 1, FROM_LIVE); }
        else { events.push({ sample: b * BLOCK, on: false, pitch: step.live.pitch, vel: 0, slide: 0 }); arp.release(step.live.pitch, FROM_LIVE); }
      }
    }
    seq.run(song, session, list, entries, BLOCK);
    const play = arpEvents(arp, entry.seq.events, arpOn(track) ? track.arp : null, BLOCK, seq.sps, defs.arp);
    for (let i = 0; i < play.count; i++) {
      events.push({ sample: b * BLOCK + play.offset[i], on: play.on[i] === 1, pitch: play.pitch[i], vel: play.vel[i], slide: play.slide[i] });
    }
  }
  return { events, arp };
}

/**
 * A song with one synth 'syn' and one pattern 'p' of `steps` steps holding these notes (each from
 * step `start` for `len` steps), its arp set as given.
 * @param {Defs} defs
 * @param {{pitch: number, start?: number, len: number, vel?: number}[]} notes
 * @param {Object<string, number>} arp     arp settings (left out = the defaults)
 * @param {number} [bpm]
 * @param {number} [steps]
 * @returns {Song}
 */
export function arpSong(defs, notes, arp, bpm, steps) {
  const song = createSong(defs);
  const must = (/** @type {any} */ edit) => { if (applyEdit(song, edit, defs) === null) throw new Error('edit refused: ' + JSON.stringify(edit).slice(0, 160)); };
  must({ op: 'trackAdd', track: createTrack(defs, 'synth', 'syn', 'Syn', 1) });
  must({ op: 'patternAdd', pattern: createPattern('p', 'Arp', steps || 64) });
  must({ op: 'songSet', key: 'bpm', value: bpm || 120 });
  const total = steps || 64;
  notes.forEach((n, i) => must({ op: 'noteAdd', patternId: 'p', trackId: 'syn', note: { id: 'n' + i, start: Math.round((n.start || 0) * TICKS_PER_STEP), length: Math.round(Math.min(n.len, total - (n.start || 0)) * TICKS_PER_STEP), pitch: n.pitch, vel: n.vel === undefined ? 0.8 : n.vel } }));
  for (const key of Object.keys(arp)) must({ op: 'arpSet', trackId: 'syn', key, value: arp[key] });
  return song;
}

/** Plays pattern 'p' from step 0. */
const PLAY = [{ block: 0, op: { op: 'play', mode: 'pattern', fromStep: 0 } }, { block: 0, op: { op: 'pick', patternId: 'p', atStep: 0 } }];

/**
 * Blocks needed for this many steps at this tempo.
 * @param {number} steps
 * @param {number} bpm
 * @returns {number}
 */
function blocksFor(steps, bpm) {
  return Math.ceil((steps * SR * 60) / (bpm * 4) / BLOCK) + 2;
}

/**
 * Every pitch started still gets its end, and no end comes without a start (no stuck notes).
 * @param {PlayEvent[]} events
 * @returns {string}  '' when balanced, else what is wrong
 */
function unbalanced(events) {
  /** @type {Map<number, number>} */
  const open = new Map();
  for (const e of events) {
    const n = open.get(e.pitch) || 0;
    if (e.on) open.set(e.pitch, n + 1);
    else if (n > 0) open.set(e.pitch, n - 1);
  }
  const left = [...open].filter(([, n]) => n > 0).map(([p, n]) => p + ' x' + n);
  return left.length ? 'still sounding: ' + left.join(', ') : '';
}

/**
 * @param {PlayEvent[]} events
 * @returns {number[]}
 */
function onPitches(events) {
  return events.filter((e) => e.on).map((e) => e.pitch);
}

/**
 * @param {PlayEvent[]} events
 * @returns {number[]}
 */
function onSamples(events) {
  return events.filter((e) => e.on).map((e) => e.sample);
}

/**
 * Runs every check.
 * @param {Engine} engine
 * @param {{defs: Defs}} data
 * @param {Record} record
 * @param {(text: string) => void} say
 * @returns {Promise<void>}
 */
export async function checkArp(engine, data, record, say) {
  const defs = data.defs;
  const A = defs.arp;
  /**
   * @param {string} name
   * @param {() => {ok: boolean, text: string}} fn
   */
  const check = (name, fn) => {
    try {
      const r = fn();
      record(G, name, r.ok, r.text);
    } catch (err) {
      record(G, name, false, 'threw: ' + (err instanceof Error ? err.message + ' ' + (err.stack || '') : String(err)));
    }
  };
  const timeIndex = (/** @type {string} */ name) => A.byId.time.choices.indexOf(name);
  const chordIndex = (/** @type {string} */ name) => A.byId.chord.choices.indexOf(name);
  const C = [{ pitch: 60, len: 64 }, { pitch: 64, len: 64 }, { pitch: 67, len: 64 }];
  say('Arpeggiator…');

  check('The data: Direction, Time, Gate, Range, Repeat, Slide and Chord, every one with a hint; Off first; Time in steps; Chord: Auto then the shapes of chords.json', () => {
    const ids = A.params.map((p) => p.id).join(',');
    const hints = A.params.filter((p) => !p.hint).map((p) => p.id);
    const ok = ids === 'mode,time,gate,range,repeat,slide,chord' && hints.length === 0 && A.byId.mode.choices[0] === 'Off' && A.byId.mode.default === 0 &&
      A.times.length === A.byId.time.choices.length && A.chords.length === A.byId.chord.choices.length && A.chords[0].length === 0 && A.byId.chord.choices[0] === 'Auto' && A.chords.length > 5;
    return { ok, text: ids + '; no hint: ' + (hints.join(',') || 'none') + '; times ' + A.byId.time.choices.join(' ') + '; chords ' + A.chords.length };
  });

  // ---- the clock, to the sample
  for (const bpm of [120, 90, 137, 175]) {
    for (const t of ['1/16', '1/8 T', '1/32', '1/4']) {
      check('Ticks land on their sample: ' + bpm + ' bpm, Time ' + t + ', 4 bars, no drift', () => {
        const ti = timeIndex(t);
        if (ti < 0) return { ok: false, text: 'no Time ' + t };
        const rate = A.times[ti];
        const song = arpSong(defs, C, { mode: 1, time: ti, gate: 0.5 }, bpm, 64);
        const r = runArp(defs, song, PLAY, blocksFor(64, bpm));
        const perStep = (SR * 60) / (bpm * 4);
        const got = onSamples(r.events);
        const count = Math.floor(64 / rate - 1e-9) + 1;
        let worst = 0;
        let exact = 0;
        for (let k = 0; k < Math.min(count, got.length); k++) {
          const want = k * rate * perStep;
          const d = got[k] - want;
          worst = Math.max(worst, Math.abs(d));
          if (got[k] === Math.floor(want + 1e-6)) exact += 1;
        }
        // Ticks on whole samples land exactly; others on the sample they fall in (never later than it).
        // (The pattern loops at step 64: the chord starts again there, and so does the arp.)
        const ok = got.length >= count && exact === count && worst < 1;
        return { ok, text: got.length + ' of ' + count + ' ticks, ' + exact + ' on floor(k x ' + (rate * perStep).toFixed(3) + ' samples), worst ' + worst.toFixed(3) + ' samples' + (ok ? '' : ' (got ' + got.slice(0, 6).join(', ') + ')') };
      });
    }
  }

  check('The arp starts on the sample its first note starts, wherever that is (a chord at step 3 and a quarter)', () => {
    const song = arpSong(defs, C.map((n) => ({ pitch: n.pitch, start: 3.25, len: 8 })), { mode: 1, time: timeIndex('1/16') }, 120, 16);
    const r = runArp(defs, song, PLAY, blocksFor(16, 120));
    const got = onSamples(r.events).slice(0, 4);
    const want = [19500, 25500, 31500, 37500];
    return { ok: got.join() === want.join(), text: got.join(', ') + ' (want ' + want.join(', ') + ')' };
  });

  // ---- directions
  /** @type {[string, number, number[]][]} */
  const dirs = [
    ['Up', 1, [60, 64, 67, 60, 64, 67, 60, 64]],
    ['Down', 2, [67, 64, 60, 67, 64, 60, 67, 64]],
    ['Up-down', 3, [60, 64, 67, 64, 60, 64, 67, 64]],
    ['Up-down+ (the ends twice)', 4, [60, 64, 67, 67, 64, 60, 60, 64]],
  ];
  for (const [name, mode, want] of dirs) {
    check('Direction ' + name + ' on a held C major chord', () => {
      const song = arpSong(defs, C, { mode }, 120, 16);
      const got = onPitches(runArp(defs, song, PLAY, blocksFor(8, 120)).events).slice(0, want.length);
      return { ok: got.join() === want.join(), text: got.join(' ') + (got.join() === want.join() ? '' : ' (want ' + want.join(' ') + ')') };
    });
  }
  check('Direction Random: only held notes, never the same twice in a row, and the same notes on a second run (every PC and every WAV agree)', () => {
    const song1 = arpSong(defs, [{ pitch: 60, len: 64 }, { pitch: 62, len: 64 }, { pitch: 64, len: 64 }, { pitch: 67, len: 64 }, { pitch: 69, len: 64 }], { mode: 5 }, 120, 64);
    const song2 = arpSong(defs, [{ pitch: 60, len: 64 }, { pitch: 62, len: 64 }, { pitch: 64, len: 64 }, { pitch: 67, len: 64 }, { pitch: 69, len: 64 }], { mode: 5 }, 120, 64);
    const a = onPitches(runArp(defs, song1, PLAY, blocksFor(32, 120)).events);
    const b = onPitches(runArp(defs, song2, PLAY, blocksFor(32, 120)).events);
    const allowed = new Set([60, 62, 64, 67, 69]);
    let repeats = 0;
    for (let i = 1; i < a.length; i++) if (a[i] === a[i - 1]) repeats++;
    const kinds = new Set(a).size;
    const ok = a.length >= 30 && a.join() === b.join() && a.every((p) => allowed.has(p)) && repeats === 0 && kinds === 5;
    return { ok, text: a.slice(0, 16).join(' ') + '…; ' + kinds + ' different notes, ' + repeats + ' repeats in a row, second run ' + (a.join() === b.join() ? 'the same' : 'DIFFERENT') };
  });

  // ---- gate, range, repeat, slide, chord
  for (const gate of [0.25, 0.5, 1]) {
    check('Gate ' + Math.round(gate * 100) + '%: each arp note ends that share of its step after it starts' + (gate === 1 ? ' (on the sample the next one starts, the end first)' : ''), () => {
      const song = arpSong(defs, C, { mode: 1, time: timeIndex('1/16'), gate }, 120, 16);
      const ev = runArp(defs, song, PLAY, blocksFor(8, 120)).events.filter((e) => e.sample < 6000 * 8);
      let ok = true;
      let worst = 0;
      const lines = [];
      for (let i = 0; i < ev.length; i++) {
        const e = ev[i];
        if (!e.on) continue;
        const off = ev.slice(i + 1).find((x) => !x.on && x.pitch === e.pitch);
        if (!off) continue;
        const d = off.sample - e.sample - gate * 6000;
        worst = Math.max(worst, Math.abs(d));
        if (lines.length < 3) lines.push(e.sample + '-' + off.sample);
        if (gate === 1) {
          const next = ev.findIndex((x, j) => j > i && x.on);
          const offAt = ev.indexOf(off);
          if (next >= 0 && !(offAt < next && ev[next].sample === off.sample)) ok = false;
        }
      }
      ok = ok && worst < 1;
      return { ok, text: lines.join(', ') + '…; worst ' + worst.toFixed(2) + ' samples off' };
    });
  }
  check('Range 2: the held notes, then the same an octave up', () => {
    const song = arpSong(defs, C, { mode: 1, range: 2 }, 120, 16);
    const got = onPitches(runArp(defs, song, PLAY, blocksFor(8, 120)).events).slice(0, 8);
    const want = [60, 64, 67, 72, 76, 79, 60, 64];
    return { ok: got.join() === want.join(), text: got.join(' ') };
  });
  check('Range 4 with Down: four octaves from the top', () => {
    const song = arpSong(defs, [{ pitch: 48, len: 64 }], { mode: 2, range: 4 }, 120, 16);
    const got = onPitches(runArp(defs, song, PLAY, blocksFor(6, 120)).events).slice(0, 5);
    const want = [84, 72, 60, 48, 84];
    return { ok: got.join() === want.join(), text: got.join(' ') };
  });
  check('Repeat 3: each note three times before the next', () => {
    const song = arpSong(defs, C, { mode: 1, repeat: 3 }, 120, 16);
    const got = onPitches(runArp(defs, song, PLAY, blocksFor(12, 120)).events).slice(0, 10);
    const want = [60, 60, 60, 64, 64, 64, 67, 67, 67, 60];
    return { ok: got.join() === want.join(), text: got.join(' ') };
  });
  check('Repeat 8 (the most) with Up-down', () => {
    const song = arpSong(defs, [{ pitch: 60, len: 64 }, { pitch: 67, len: 64 }], { mode: 3, repeat: 8 }, 120, 32);
    const got = onPitches(runArp(defs, song, PLAY, blocksFor(20, 120)).events).slice(0, 17);
    const want = [60, 60, 60, 60, 60, 60, 60, 60, 67, 67, 67, 67, 67, 67, 67, 67, 60];
    return { ok: got.join() === want.join(), text: got.join(' ') };
  });
  check('Slide 50% at 1/8: every arp note but the first glides from the one before for half a step of 1/8 (125 ms at 120 bpm)', () => {
    const song = arpSong(defs, C, { mode: 1, time: timeIndex('1/8'), slide: 0.5 }, 120, 16);
    const ons = runArp(defs, song, PLAY, blocksFor(8, 120)).events.filter((e) => e.on);
    const slides = ons.slice(0, 4).map((e) => e.slide);
    const ok = slides[0] === 0 && slides.slice(1).every((s) => Math.abs(s - 125) < 1e-6);
    return { ok, text: slides.map((s) => s.toFixed(3)).join(', ') + ' ms' };
  });
  check('Slide 0: no arp note slides', () => {
    const song = arpSong(defs, C, { mode: 1 }, 120, 16);
    const ons = runArp(defs, song, PLAY, blocksFor(8, 120)).events.filter((e) => e.on);
    return { ok: ons.length > 4 && ons.every((e) => e.slide === 0), text: ons.length + ' notes' };
  });
  check('Chord Minor on one held C: C, E flat, G; with Range 2 up to the G an octave higher', () => {
    const ci = chordIndex('Minor');
    if (ci < 0) return { ok: false, text: 'no Minor in chords.json' };
    const song = arpSong(defs, [{ pitch: 60, len: 64 }], { mode: 1, chord: ci, range: 2 }, 120, 16);
    const got = onPitches(runArp(defs, song, PLAY, blocksFor(8, 120)).events).slice(0, 7);
    const want = [60, 63, 67, 72, 75, 79, 60];
    return { ok: got.join() === want.join(), text: got.join(' ') };
  });
  check('Chord on two held notes: the shape on each, every pitch once, in order', () => {
    const ci = chordIndex('Power (5th)');
    if (ci < 0) return { ok: false, text: 'no Power (5th) in chords.json' };
    const song = arpSong(defs, [{ pitch: 60, len: 64 }, { pitch: 67, len: 64 }], { mode: 1, chord: ci }, 120, 16);
    const got = onPitches(runArp(defs, song, PLAY, blocksFor(4, 120)).events).slice(0, 4);
    const want = [60, 67, 74, 60];
    return { ok: got.join() === want.join(), text: got.join(' ') };
  });
  check('Velocity: each arp note plays with the velocity of the held note it comes from', () => {
    const song = arpSong(defs, [{ pitch: 60, len: 64, vel: 0.3 }, { pitch: 64, len: 64, vel: 0.9 }], { mode: 1 }, 120, 16);
    const ons = runArp(defs, song, PLAY, blocksFor(4, 120)).events.filter((e) => e.on).slice(0, 2);
    const ok = Math.abs(ons[0].vel - 0.3) < 1e-6 && Math.abs(ons[1].vel - 0.9) < 1e-6;
    return { ok, text: ons.map((e) => e.pitch + '@' + e.vel.toFixed(2)).join(' ') };
  });
  check('A new chord where the last one ends starts the arp again from its first note, on that sample', () => {
    const song = arpSong(defs, [{ pitch: 60, len: 8 }, { pitch: 64, len: 8 }, { pitch: 62, start: 8, len: 8 }, { pitch: 65, start: 8, len: 8 }], { mode: 1, time: timeIndex('1/8') }, 120, 16);
    const ev = runArp(defs, song, PLAY, blocksFor(16, 120)).events.filter((e) => e.on).slice(0, 8);
    // The sequencer may put the new chord one sample early (its own rounding); the arp follows it.
    const got = ev.map((e) => e.pitch + '@' + Math.round(e.sample / 6000)).join(' ');
    const want = '60@0 64@2 60@4 64@6 62@8 65@10 62@12 65@14';
    const spacing = ev.length === 8 ? ev[5].sample - ev[4].sample : -1;
    return { ok: got === want && spacing === 12000, text: got + ', samples ' + ev.slice(4).map((e) => e.sample).join(' ') };
  });
  check('Notes leave and join while the arp plays: the walk follows, the clock keeps going', () => {
    const song = arpSong(defs, [{ pitch: 60, len: 16 }, { pitch: 64, len: 4 }, { pitch: 67, start: 2, len: 14 }], { mode: 1 }, 120, 16);
    const ev = runArp(defs, song, PLAY, blocksFor(8, 120)).events.filter((e) => e.on).slice(0, 8);
    const got = ev.map((e) => e.pitch + '@' + e.sample / 6000).join(' ');
    // Steps 0, 1: C E. Step 2: G joins (C E G, index 2 = G). Step 3: C. Step 4: E is gone (C G): index 1 = G.
    const want = '60@0 64@1 67@2 60@3 67@4 60@5 67@6 60@7';
    return { ok: got === want, text: got + (got === want ? '' : ' (want ' + want + ')') };
  });

  // ---- live keys, switching, stop, no stuck notes
  check('Live keys with the arp on: the arp starts at the block after the key, plays the held keys, and ends when they are let go', () => {
    const song = arpSong(defs, [], { mode: 1, time: timeIndex('1/16') }, 120, 16);
    const steps = [{ block: 10, live: { on: true, pitch: 60 } }, { block: 10, live: { on: true, pitch: 72 } }, { block: 400, live: { on: false, pitch: 60 } }, { block: 400, live: { on: false, pitch: 72 } }];
    const r = runArp(defs, song, steps, 500);
    const ons = r.events.filter((e) => e.on);
    const first = ons[0] ? ons[0].sample : -1;
    const spacing = ons.length > 1 ? ons[1].sample - ons[0].sample : -1;
    const lastOff = r.events.length ? r.events[r.events.length - 1] : null;
    const wrong = unbalanced(r.events);
    const ok = first === 1280 && spacing === 6000 && onPitches(r.events).slice(0, 4).join() === '60,72,60,72' && !wrong && !!lastOff && lastOff.sample === 400 * 128 && r.arp.hCount === 0;
    return { ok, text: 'first at ' + first + ', every ' + spacing + ', ' + ons.length + ' notes, the last end at ' + (lastOff ? lastOff.sample : '-') + (wrong ? '; ' + wrong : '') };
  });
  check('Live keys with the arp Off go straight through, untouched', () => {
    const song = arpSong(defs, [], {}, 120, 16);
    const r = runArp(defs, song, [{ block: 3, live: { on: true, pitch: 62 } }, { block: 9, live: { on: false, pitch: 62 } }], 20);
    const got = r.events.map((e) => (e.on ? 'on' : 'off') + e.pitch + '@' + e.sample).join(' ');
    return { ok: got === 'on62@384 off62@1152' && r.arp.hCount === 0, text: got };
  });
  check('Stop while a chord arps: the arp note ends, nothing else starts, nothing stays held', () => {
    const song = arpSong(defs, C, { mode: 1, gate: 1 }, 120, 64);
    const stopAt = 250;
    const r = runArp(defs, song, PLAY.concat([{ block: stopAt, op: { op: 'stop' } }]), stopAt + 200);
    const after = r.events.filter((e) => e.on && e.sample >= stopAt * BLOCK);
    const wrong = unbalanced(r.events);
    return { ok: after.length === 0 && !wrong && r.arp.hCount === 0 && !r.arp.running, text: r.events.filter((e) => e.on).length + ' notes before the stop, ' + after.length + ' after' + (wrong ? '; ' + wrong : '') };
  });
  check('Stop while a live key is held: the arp keeps playing the key (it is still down), and stops when it is let go', () => {
    const song = arpSong(defs, C, { mode: 1 }, 120, 64);
    const steps = PLAY.concat([{ block: 20, live: { on: true, pitch: 50 } }, { block: 200, op: { op: 'stop' } }, { block: 400, live: { on: false, pitch: 50 } }]);
    const r = runArp(defs, song, steps, 600);
    const between = onPitches(r.events.filter((e) => e.sample >= 201 * BLOCK && e.sample < 400 * BLOCK));
    const after = r.events.filter((e) => e.on && e.sample >= 400 * BLOCK);
    const wrong = unbalanced(r.events);
    const ok = between.length > 3 && between.every((p) => p === 50) && after.length === 0 && !wrong;
    return { ok, text: between.length + ' notes of the held key between stop and let go, ' + after.length + ' after' + (wrong ? '; ' + wrong : '') };
  });
  check('The arp switched on while a chord sounds: the chord ends, the arp takes it over on the same sample; switched off: the chord sounds again by itself; nothing is stuck', () => {
    const song = arpSong(defs, C, {}, 120, 64);
    const steps = PLAY.concat([{ block: 100, edit: { op: 'arpSet', trackId: 'syn', key: 'mode', value: 1 } }, { block: 300, edit: { op: 'arpSet', trackId: 'syn', key: 'mode', value: 0 } }, { block: 500, op: { op: 'stop' } }]);
    const r = runArp(defs, song, steps, 600);
    const at100 = r.events.filter((e) => e.sample === 100 * BLOCK).map((e) => (e.on ? '+' : '-') + e.pitch).join(' ');
    const at300 = r.events.filter((e) => e.sample === 300 * BLOCK).map((e) => (e.on ? '+' : '-') + e.pitch).join(' ');
    const wrong = unbalanced(r.events);
    const ok = at100 === '-60 -64 -67 +60' && /^-\d+ \+60 \+64 \+67$/.test(at300) && !wrong;
    return { ok, text: 'on: ' + at100 + '; off: ' + at300 + (wrong ? '; ' + wrong : '') };
  });
  check('A long run at 175 bpm with every setting changing: every note started is ended', () => {
    const song = arpSong(defs, C.concat([{ pitch: 72, start: 16, len: 20 }]), { mode: 3, time: timeIndex('1/16 T'), gate: 0.8, range: 3, repeat: 2, slide: 0.3 }, 175, 64);
    const steps = PLAY.concat([
      { block: 200, edit: { op: 'arpSet', trackId: 'syn', key: 'time', value: timeIndex('1/32') } },
      { block: 400, edit: { op: 'arpSet', trackId: 'syn', key: 'mode', value: 5 } },
      { block: 500, edit: { op: 'arpSet', trackId: 'syn', key: 'gate', value: 1 } },
      { block: 600, edit: { op: 'arpSet', trackId: 'syn', key: 'chord', value: 1 } },
      { block: 700, op: { op: 'stop' } },
    ]);
    const r = runArp(defs, song, steps, 800);
    const wrong = unbalanced(r.events);
    return { ok: !wrong && r.events.length > 50, text: r.events.length + ' events' + (wrong ? '; ' + wrong : '') };
  });

  // ---- with sound
  say('Arpeggiator: rendering…');
  await checkArpSound(engine, defs, record);
}

/**
 * A synth song for rendering (the default synth with a short release), its pattern played from 0.
 * @param {Defs} defs
 * @param {{pitch: number, start?: number, len: number, vel?: number}[]} notes
 * @param {Object<string, number>} arp
 * @returns {Song}
 */
function soundSong(defs, notes, arp) {
  return arpSong(defs, notes, arp, 120, 32);
}

/**
 * The sum of squares of a buffer between two samples (both channels).
 * @param {AudioBuffer} b
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
function energy(b, from, to) {
  let sum = 0;
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch);
    for (let i = Math.max(0, from); i < Math.min(d.length, to); i++) sum += d[i] * d[i];
  }
  return sum;
}

/**
 * The largest difference between two buffers' samples.
 * @param {AudioBuffer} a
 * @param {AudioBuffer} b
 * @returns {number}
 */
function maxDiff(a, b) {
  let worst = a.length === b.length ? 0 : Infinity;
  for (let ch = 0; ch < Math.min(a.numberOfChannels, b.numberOfChannels); ch++) {
    const x = a.getChannelData(ch);
    const y = b.getChannelData(ch);
    for (let i = 0; i < Math.min(x.length, y.length); i++) { const d = Math.abs(x[i] - y[i]); if (d > worst) worst = d; }
  }
  return worst;
}

/**
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {Record} record
 * @returns {Promise<void>}
 */
async function checkArpSound(engine, defs, record) {
  const play = (/** @type {number} */ stopAt) => [
    { time: 0, type: 'session', op: { op: 'pick', patternId: 'p', atStep: 0 } },
    { time: 0, type: 'session', op: { op: 'play', mode: 'pattern', fromStep: 0 } },
    { time: stopAt, type: 'session', op: { op: 'stop' } },
  ];
  const ti8 = defs.arp.byId.time.choices.indexOf('1/8');
  const C = [{ pitch: 60, len: 16 }, { pitch: 64, len: 16 }, { pitch: 67, len: 16 }];
  /**
   * An arped song against the same notes written out: the notes the instrument is asked to play
   * (each within one sample: the sequencer rounds a written note's place its own way, the arp counts
   * from the chord's first sample) and the rendered loudness (within 0.05 dB).
   * @param {string} name
   * @param {Song} arpedSong
   * @param {Song} writtenSong
   * @returns {Promise<void>}
   */
  const sameAsWritten = async (name, arpedSong, writtenSong) => {
    try {
      const PLAY_STEPS = [{ block: 0, op: { op: 'play', mode: 'pattern', fromStep: 0 } }, { block: 0, op: { op: 'pick', patternId: 'p', atStep: 0 } }, { block: Math.floor(1.9 * SR / BLOCK), op: { op: 'stop' } }];
      const ea = runArp(defs, JSON.parse(JSON.stringify(arpedSong)), PLAY_STEPS, Math.ceil(2.5 * SR / BLOCK)).events;
      const ew = runArp(defs, JSON.parse(JSON.stringify(writtenSong)), PLAY_STEPS, Math.ceil(2.5 * SR / BLOCK)).events;
      let worst = ea.length === ew.length ? 0 : Infinity;
      for (let i = 0; i < Math.min(ea.length, ew.length); i++) {
        if (ea[i].on !== ew[i].on || ea[i].pitch !== ew[i].pitch || Math.abs(ea[i].vel - ew[i].vel) > 1e-6) { worst = Infinity; break; }
        worst = Math.max(worst, Math.abs(ea[i].sample - ew[i].sample));
      }
      const arped = await engine.renderOffline(defs, arpedSong, play(1.9), 2.5, SR);
      const written = await engine.renderOffline(defs, writtenSong, play(1.9), 2.5, SR);
      const d = maxDiff(arped, written);
      const la = 10 * Math.log10(energy(arped, 0, arped.length) + 1e-20);
      const lw = 10 * Math.log10(energy(written, 0, written.length) + 1e-20);
      record(G, name, worst <= 1 && Math.abs(la - lw) < 0.05 && energy(arped, 0, arped.length) > 1e-3,
        ea.length + ' note starts and ends, each within ' + worst + ' sample of the written ones; loudness ' + (la - lw).toFixed(4) + ' dB apart' +
        (d === 0 ? ', bit for bit the same' : ', largest sample difference ' + d.toExponential(2) + ' (the one-sample places)'));
    } catch (err) {
      record(G, name, false, 'threw: ' + (err instanceof Error ? err.message : String(err)));
    }
  };
  // Up at 1/8, gate 50%: C E G C E G C E over one bar = notes of 1 step each, every 2 steps.
  const seq8 = [60, 64, 67, 60, 64, 67, 60, 64];
  await sameAsWritten('A held chord arped (Up, 1/8, Gate 50%) plays the same notes as the notes written in the piano roll, and sounds the same',
    soundSong(defs, C, { mode: 1, time: ti8, gate: 0.5 }), soundSong(defs, seq8.map((p, k) => ({ pitch: p, start: 2 * k, len: 1 })), {}));
  try {
    // The same song with the arp Off, and with no arp at all in the song: the same sound.
    const song = soundSong(defs, C, {});
    const off = await engine.renderOffline(defs, song, play(1.9), 2.5, SR);
    const bare = JSON.parse(JSON.stringify(song));
    delete bare.tracks.syn.arp;
    const none = await engine.renderOffline(defs, bare, play(1.9), 2.5, SR);
    const d = maxDiff(off, none);
    record(G, 'An instrument whose arp is Off sounds bit for bit like one without an arp', d === 0 && energy(off, 0, off.length) > 1, d === 0 ? 'bit for bit the same' : 'largest difference ' + d.toExponential(2));
  } catch (err) {
    record(G, 'An instrument whose arp is Off sounds as before', false, 'threw: ' + (err instanceof Error ? err.message : String(err)));
  }
  try {
    // Live keys held for a second, the arp on, while stopped: sound while held, silence a second after.
    const song = soundSong(defs, [], { mode: 3, time: defs.arp.byId.time.choices.indexOf('1/16') });
    const ev = [
      { time: 0.2, type: 'noteOn', trackId: 'syn', pitch: 57, vel: 0.9 },
      { time: 0.21, type: 'noteOn', trackId: 'syn', pitch: 64, vel: 0.9 },
      { time: 1.2, type: 'noteOff', trackId: 'syn', pitch: 57 },
      { time: 1.2, type: 'noteOff', trackId: 'syn', pitch: 64 },
    ];
    const b = await engine.renderOffline(defs, song, ev, 3, SR);
    const held = energy(b, 0.3 * SR, 1.1 * SR);
    const tail = energy(b, 2.4 * SR, 3 * SR);
    record(G, 'Live keys through the arp (stopped, the clock of its own): it plays while they are held and is silent after they are let go', held > 1 && tail < 1e-6,
      'energy while held ' + held.toFixed(1) + ', in the last 0.6 s ' + tail.toExponential(2));
  } catch (err) {
    record(G, 'Live keys through the arp', false, 'threw: ' + (err instanceof Error ? err.message : String(err)));
  }
  try {
    // Stop while the arp plays the song's chord, and the panic while live keys arp: silent after.
    const song = soundSong(defs, [{ pitch: 60, len: 32 }, { pitch: 63, len: 32 }], { mode: 1, gate: 1 });
    const b = await engine.renderOffline(defs, song, play(0.9), 2.5, SR);
    const tail = energy(b, 1.9 * SR, 2.5 * SR);
    const song2 = soundSong(defs, [], { mode: 1 });
    const b2 = await engine.renderOffline(defs, song2, [{ time: 0.1, type: 'noteOn', trackId: 'syn', pitch: 60 }, { time: 0.8, type: 'allOff' }], 2.5, SR);
    const tail2 = energy(b2, 1.9 * SR, 2.5 * SR);
    record(G, 'Stop, and the panic while live keys are held: the arp falls silent and nothing rings on', tail < 1e-6 && tail2 < 1e-6 && energy(b, 0, SR) > 1,
      'after stop ' + tail.toExponential(2) + ', after the panic ' + tail2.toExponential(2));
  } catch (err) {
    record(G, 'Stop and the panic silence the arp', false, 'threw: ' + (err instanceof Error ? err.message : String(err)));
  }
  // The sampler arps too.
  const smp = soundSong(defs, C, {});
  smp.tracks.syn = Object.assign(createTrack(defs, 'sampler', 'syn', 'Smp', 2), { arp: Object.assign({}, smp.tracks.syn.arp, { mode: 1, time: ti8 }) });
  const smpWritten = soundSong(defs, seq8.map((p, k) => ({ pitch: p, start: 2 * k, len: 1 })), {});
  smpWritten.tracks.syn = createTrack(defs, 'sampler', 'syn', 'Smp', 2);
  await sameAsWritten('The sampler arps too: a held chord plays and sounds like the same notes written out', smp, smpWritten);
}

// ------------------------------------------------------------------ demos for the ear

/**
 * WAVs for the ear (reference/shots/arp/): a held chord (C minor 7, two bars) through every
 * Direction, and a bassline with Slide. Run by hand from the page's console:
 *   (await import('/tools/enginecheck/arpcheck.js')).renderArpDemos(engine, data)
 * @param {Engine} engine
 * @param {{defs: Defs}} data
 * @returns {Promise<Object<string, string>>}  base64 WAV (16 bit) by name
 */
export async function renderArpDemos(engine, data) {
  const defs = data.defs;
  const A = defs.arp;
  const ti = (/** @type {string} */ n) => A.byId.time.choices.indexOf(n);
  /** @type {Object<string, string>} */
  const out = {};
  const pluck = (defs.presets.synth.find((p) => /pluck/i.test(p.name)) || defs.presets.synth[0]);
  const bass = (defs.presets.synth.find((p) => /bass/i.test(p.name)) || defs.presets.synth[0]);
  /**
   * @param {string} name
   * @param {Song} song
   * @param {number} seconds
   */
  const render = async (name, song, seconds) => {
    const ev = [
      { time: 0, type: 'session', op: { op: 'pick', patternId: 'p', atStep: 0 } },
      { time: 0, type: 'session', op: { op: 'play', mode: 'pattern', fromStep: 0 } },
      { time: seconds - 1, type: 'session', op: { op: 'stop' } },
    ];
    const b = await engine.renderOffline(defs, song, ev, seconds, SR);
    const wav = new Uint8Array(encodeWav([b.getChannelData(0), b.getChannelData(1)], b.sampleRate, 16));
    let s = '';
    for (let i = 0; i < wav.length; i += 0x8000) s += String.fromCharCode.apply(null, /** @type {any} */ (wav.subarray(i, i + 0x8000)));
    out[name] = btoa(s);
  };
  const chord = [{ pitch: 48, len: 32 }, { pitch: 55, len: 32 }, { pitch: 58, len: 32 }, { pitch: 63, len: 32 }];
  const names = A.byId.mode.choices;
  for (let mode = 1; mode < names.length; mode++) {
    const song = arpSong(defs, chord, { mode, time: ti('1/16'), gate: 0.6, range: 2 }, 120, 32);
    if (pluck) applyEdit(song, { op: 'patchLoad', trackId: 'syn', params: pluck.params, mods: pluck.mods, lfos: pluck.lfos }, defs);
    await render('chord-' + names[mode].replace(/[^A-Za-z]+/g, '-').replace(/-$/, '').toLowerCase(), song, 5);
  }
  {
    const song = arpSong(defs, chord, { mode: 3, time: ti('1/8 T'), gate: 0.5, repeat: 2 }, 120, 32);
    if (pluck) applyEdit(song, { op: 'patchLoad', trackId: 'syn', params: pluck.params, mods: pluck.mods, lfos: pluck.lfos }, defs);
    await render('chord-triplets-repeat2', song, 5);
  }
  {
    const ci = A.byId.chord.choices.indexOf('Minor 7th');
    const song = arpSong(defs, [{ pitch: 45, len: 16 }, { pitch: 41, start: 16, len: 16 }], { mode: 1, time: ti('1/16'), gate: 0.5, chord: ci < 0 ? 0 : ci, range: 2 }, 120, 32);
    if (pluck) applyEdit(song, { op: 'patchLoad', trackId: 'syn', params: pluck.params, mods: pluck.mods, lfos: pluck.lfos }, defs);
    await render('one-key-chord-minor7', song, 5);
  }
  {
    // A bassline: two held notes an octave apart per bar, the arp Up-down with Slide.
    const line = [{ pitch: 36, len: 8 }, { pitch: 48, len: 8 }, { pitch: 39, start: 8, len: 8 }, { pitch: 46, start: 8, len: 8 },
      { pitch: 41, start: 16, len: 8 }, { pitch: 48, start: 16, len: 8 }, { pitch: 34, start: 24, len: 8 }, { pitch: 46, start: 24, len: 8 }];
    const song = arpSong(defs, line, { mode: 3, time: ti('1/16'), gate: 1, slide: 0.6 }, 120, 32);
    if (bass) applyEdit(song, { op: 'patchLoad', trackId: 'syn', params: bass.params, mods: bass.mods, lfos: bass.lfos }, defs);
    await render('bassline-slide', song, 5);
    const dry = arpSong(defs, line, { mode: 3, time: ti('1/16'), gate: 1, slide: 0 }, 120, 32);
    if (bass) applyEdit(dry, { op: 'patchLoad', trackId: 'syn', params: bass.params, mods: bass.mods, lfos: bass.lfos }, defs);
    await render('bassline-no-slide', dry, 5);
  }
  return out;
}
