// Checks of the sequencer features (swing shares, chance, repeats, row lengths, off-grid starts)
// and of the playlist features (blocks shorter than their pattern, trimmed from the left, split)
// straight on the sequencer, without making any sound: the same Sequencer class the sound thread
// uses is run block by block here, and the notes it starts and ends are compared, to the sample,
// with where they should be. Part of tools/engine-check.html (page.js runs it and adds a few
// checks on rendered sound).
import { createSong, createTrack, createPattern, TICKS_PER_STEP, swingPosition, FORMAT } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { createSession, applySession } from '../../song/session.js';
import { cleanSong, songRefusal, REFUSAL_TEXT } from '../../song/validate.js';
import { Sequencer, SeqTrack, chanceRoll } from '../../engine/seq/sequencer.js';
import { checkSharedPatterns } from './sharedseq.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Song} Song */

/**
 * One note start or end the sequencer asked for.
 * @typedef {Object} SeqEvent
 * @property {string} track
 * @property {number} sample   counted from the start of the run
 * @property {boolean} on
 * @property {number} pitch
 * @property {number} vel
 * @property {number} [semis]  a drum hit's own tuning (song format 16)
 */

/**
 * Something to do at the start of a block: a session op, or an edit to the song.
 * @typedef {Object} SeqStep
 * @property {number} block
 * @property {any} [op]
 * @property {any} [edit]
 * @property {{session: any, position: number}} [join]   take over a whole session (a late join)
 */

const BLOCK = 128;

/**
 * Runs the sequencer over a song for a number of blocks and returns every event, in order.
 * @param {Defs} defs
 * @param {Song} song
 * @param {SeqStep[]} steps
 * @param {number} blocks
 * @param {number} [rate]
 * @returns {{events: SeqEvent[], seq: Sequencer, session: any, held: number}}
 */
export function runSequencer(defs, song, steps, blocks, rate) {
  const sr = rate || 48000;
  const seq = new Sequencer(sr, defs.limits.swingMaxSteps);
  const session = createSession();
  /** @type {Map<string, {id: string, seq: SeqTrack}>} */
  const entries = new Map();
  /** @type {{id: string, seq: SeqTrack}[]} */
  const list = [];
  for (const id of song.trackOrder) {
    const entry = { id, seq: new SeqTrack(256, 256) };
    entries.set(id, entry);
    list.push(entry);
  }
  /** @type {SeqEvent[]} */
  const events = [];
  for (let b = 0; b < blocks; b++) {
    for (const step of steps) {
      if (step.block !== b) continue;
      if (step.op) {
        if (!applySession(session, step.op)) throw new Error('session op refused: ' + JSON.stringify(step.op));
        seq.onSession(step.op, session, entries, song);
      }
      if (step.edit && applyEdit(song, step.edit, defs) === null) throw new Error('edit refused: ' + JSON.stringify(step.edit));
      if (step.join) {
        Object.assign(session, JSON.parse(JSON.stringify(step.join.session)));
        seq.replaceSession(session, step.join.position, entries, song);
      }
    }
    seq.run(song, session, list, entries, BLOCK);
    for (const entry of list) {
      const ev = entry.seq.events;
      for (let i = 0; i < ev.count; i++) {
        events.push({ track: entry.id, sample: b * BLOCK + ev.offset[i], on: ev.on[i] === 1, pitch: ev.pitch[i], vel: ev.vel[i], semis: ev.semis[i] });
      }
    }
  }
  let held = 0;
  for (const entry of list) held += entry.seq.hCount;
  return { events, seq, session, held };
}

/**
 * The lane a check's block goes on: one lane per pattern, the way the playlist would show them.
 * Lanes mean nothing to the sound (the shared-pattern checks prove that).
 * @param {string} patternId
 * @returns {number}
 */
function laneOf(patternId) {
  if (patternId === 'pk') return 0;
  if (patternId === 'ps') return 1;
  if (patternId === 'pk2') return 2;
  return 3;
}

/**
 * A song with a drum track 'kit' and a synth track 'syn', and two patterns: 'pk' (the checks put
 * only the kit's notes in it) and 'ps' (only the synth's).
 * @param {Defs} defs
 * @param {number} kitSteps
 * @param {number} synSteps
 * @returns {Song}
 */
function twoTrackSong(defs, kitSteps, synSteps) {
  const song = createSong(defs);
  const must = (/** @type {any} */ edit) => { if (applyEdit(song, edit, defs) === null) throw new Error('edit refused: ' + JSON.stringify(edit).slice(0, 120)); };
  must({ op: 'trackAdd', track: createTrack(defs, 'drums', 'kit', 'Kit', 0) });
  must({ op: 'trackAdd', track: createTrack(defs, 'synth', 'syn', 'Syn', 1) });
  must({ op: 'patternAdd', pattern: createPattern('pk', 'Beat', kitSteps) });
  must({ op: 'patternAdd', pattern: createPattern('ps', 'Line', synSteps) });
  return song;
}

/**
 * Applies edits that must all work.
 * @param {Defs} defs
 * @param {Song} song
 * @param {any[]} edits
 * @returns {Song}
 */
function withEdits(defs, song, edits) {
  for (const edit of edits) if (applyEdit(song, edit, defs) === null) throw new Error('edit refused: ' + JSON.stringify(edit).slice(0, 160));
  return song;
}

/**
 * A drum note edit.
 * @param {string} id
 * @param {number} tick
 * @param {number} pitch
 * @param {Object} [more]   chance, repeat, length
 * @returns {any}
 */
function hit(id, tick, pitch, more) {
  return { op: 'noteAdd', patternId: 'pk', trackId: 'kit', note: Object.assign({ id, start: tick, length: 6, pitch, vel: 1 }, more || {}) };
}

/**
 * A synth note edit.
 * @param {string} id
 * @param {number} tick
 * @param {number} length
 * @param {number} pitch
 * @param {Object} [more]
 * @returns {any}
 */
function key(id, tick, length, pitch, more) {
  return { op: 'noteAdd', patternId: 'ps', trackId: 'syn', note: Object.assign({ id, start: tick, length, pitch, vel: 0.8 }, more || {}) };
}

const PLAY_SONG = { block: 0, op: { op: 'play', mode: 'song', fromStep: 0 } };

/**
 * A placement edit from step 0.
 * @param {string} patternId
 * @param {number} lengthSteps
 * @returns {any}
 */
function place(patternId, lengthSteps) {
  return { op: 'placeAdd', placement: { id: 'pl-' + patternId, patternId, lane: laneOf(patternId), startStep: 0, lengthSteps } };
}

/**
 * The samples of the note starts (or ends) of one track and pitch.
 * @param {SeqEvent[]} events
 * @param {string} track
 * @param {boolean} on
 * @param {number} [pitch]
 * @returns {number[]}
 */
function samplesOf(events, track, on, pitch) {
  return events.filter((e) => e.track === track && e.on === on && (pitch === undefined || e.pitch === pitch)).map((e) => e.sample);
}

/**
 * Compares found samples with wanted ones (given in steps).
 * @param {number[]} found
 * @param {number[]} wantSteps
 * @param {number} samplesPerStep
 * @returns {{ok: boolean, text: string}}
 */
function match(found, wantSteps, samplesPerStep) {
  let worst = 0;
  let ok = found.length === wantSteps.length;
  for (let i = 0; i < Math.min(found.length, wantSteps.length); i++) worst = Math.max(worst, Math.abs(found[i] - wantSteps[i] * samplesPerStep));
  // One sample is the finest the sound has: a start may round down to the sample before.
  if (worst > 1.0001) ok = false;
  return { ok, text: found.length + ' of ' + wantSteps.length + ', worst ' + worst.toFixed(2) + ' samples off' + (ok ? '' : ' (found ' + found.slice(0, 10).join(', ') + '; want ' + wantSteps.slice(0, 10).map((s) => Math.round(s * samplesPerStep)).join(', ') + ')') };
}

/**
 * Checks that a run made exactly these starts and ends, in this order, each within one sample,
 * and that nothing is left remembered. `want` reads like "on@0 off@6000 on@6000 off@12000".
 * @param {{events: SeqEvent[], held: number}} r
 * @param {string} want
 * @returns {{ok: boolean, text: string}}
 */
function inOrder(r, want) {
  const text = r.events.map((e) => (e.on ? 'on' : 'off') + '@' + e.sample).join(' ');
  const parts = want.split(' ');
  let ok = parts.length === r.events.length && r.held === 0;
  for (let i = 0; ok && i < parts.length; i++) {
    const [kind, sample] = parts[i].split('@');
    if (kind !== (r.events[i].on ? 'on' : 'off') || Math.abs(Number(sample) - r.events[i].sample) > 1) ok = false;
  }
  return { ok, text: text + (ok ? '' : ' (want ' + want + ')') };
}

/**
 * How many blocks cover this many steps at 120 bpm and 48 kHz (6000 samples a step), plus one.
 * @param {number} steps
 * @param {number} [samplesPerStep]
 * @returns {number}
 */
function blocksFor(steps, samplesPerStep) {
  return Math.ceil((steps * (samplesPerStep || 6000)) / BLOCK) + 1;
}

/**
 * Runs every check. `record` is page.js's result collector.
 * @param {(group: string, name: string, pass: boolean, detail: string) => void} record
 * @param {Defs} defs
 * @returns {void}
 */
export function checkSeqFeatures(record, defs) {
  const g = 'Sequencer features';
  const S = 6000; // samples a step at 120 bpm, 48 kHz
  const late = defs.limits.swingMaxSteps;
  /**
   * @param {string} name
   * @param {() => {ok: boolean, text: string}} fn
   */
  const check = (name, fn) => {
    try {
      const r = fn();
      record(g, name, r.ok, r.text);
    } catch (err) {
      record(g, name, false, 'threw: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  // ---- song format 16: per-step pitch (item 108) and note mute (item 110)
  check('Per-step pitch and mute: a kit hit keeps its pad and carries its semis; a synth note plays and ends at pitch + semis; a muted note never plays', () => {
    const song = withEdits(defs, twoTrackSong(defs, 4, 4), [
      hit('a', 0, 36, { semis: -5 }), hit('b', 24, 37), hit('c', 48, 36, { mute: true }),
      key('d', 0, 12, 60, { semis: 7 }), key('e', 48, 12, 62, { semis: 3, mute: true }),
      place('pk', 4), place('ps', 4),
    ]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(4));
    const kit = r.events.filter((e) => e.track === 'kit' && e.on).map((e) => e.pitch + '/' + e.semis).join(' ');
    const syn = r.events.filter((e) => e.track === 'syn').map((e) => (e.on ? 'on ' : 'off ') + e.pitch + '/' + e.semis).join(' ');
    return { ok: kit === '36/-5 37/0' && syn === 'on 67/0 off 67/0', text: 'kit: ' + kit + '; synth: ' + syn };
  });

  // ---- off-grid starts and finer steps (no format change: a start is in ticks)
  check('Starts off the grid land on their sample: tiny shifts, 1/32 steps, triplets', () => {
    const ticks = [0, 5, 8, 12, 16, 29, 36, 43, 47];
    const song = withEdits(defs, twoTrackSong(defs, 4, 4), ticks.map((t) => hit('n' + t, t, 36)).concat([place('pk', 4)]));
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(4));
    return match(samplesOf(r.events, 'kit', true), ticks.map((t) => t / TICKS_PER_STEP), S);
  });

  // ---- swing
  check('Swing at full: every off 16th is late by the most the data allows (' + late.toFixed(4) + ' of a step)', () => {
    const song = withEdits(defs, twoTrackSong(defs, 8, 4), [0, 1, 2, 3, 4, 5, 6, 7].map((s) => hit('n' + s, s * 24, 36)).concat([place('pk', 8), { op: 'songSet', key: 'swing', value: 1 }]));
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(8));
    return match(samplesOf(r.events, 'kit', true), [0, 1 + late, 2, 3 + late, 4, 5 + late, 6, 7 + late], S);
  });
  check('Swing amount scales the delay; amount 0 changes nothing', () => {
    const make = (/** @type {number} */ amount) => withEdits(defs, twoTrackSong(defs, 4, 4), [0, 1, 2, 3].map((s) => hit('n' + s, s * 24, 36)).concat([place('pk', 4), { op: 'songSet', key: 'swing', value: amount }]));
    const half = match(samplesOf(runSequencer(defs, make(0.5), [PLAY_SONG], blocksFor(4)).events, 'kit', true), [0, 1 + late / 2, 2, 3 + late / 2], S);
    const none = match(samplesOf(runSequencer(defs, make(0), [PLAY_SONG], blocksFor(4)).events, 'kit', true), [0, 1, 2, 3], S);
    return { ok: half.ok && none.ok, text: 'half: ' + half.text + '; none: ' + none.text };
  });
  check('Swing share per track: effective swing = song amount x track share (1, 0.5 and 0)', () => {
    const song = twoTrackSong(defs, 4, 4);
    withEdits(defs, song, [
      { op: 'trackAdd', track: createTrack(defs, 'drums', 'kit2', 'Kit 2', 2) },
      { op: 'patternAdd', pattern: createPattern('pk2', 'Beat 2', 4) },
      hit('a', 24, 36), hit('b', 72, 36),
      { op: 'noteAdd', patternId: 'pk2', trackId: 'kit2', note: { id: 'c', start: 24, length: 6, pitch: 36, vel: 1 } },
      key('d', 24, 12, 60),
      place('pk', 4), place('pk2', 4), place('ps', 4),
      { op: 'songSet', key: 'swing', value: 0.8 },
      { op: 'trackSet', trackId: 'kit2', key: 'swing', value: 0.5 },
      { op: 'trackSet', trackId: 'syn', key: 'swing', value: 0 },
    ]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(4));
    const full = match(samplesOf(r.events, 'kit', true), [1 + 0.8 * late, 3 + 0.8 * late], S);
    const half = match(samplesOf(r.events, 'kit2', true), [1 + 0.4 * late], S);
    const none = match(samplesOf(r.events, 'syn', true), [1], S);
    return { ok: full.ok && half.ok && none.ok, text: 'share 1: ' + full.text + '; share 0.5: ' + half.text + '; share 0: ' + none.text };
  });
  check('Swing between the 16ths: the delay grows towards the off 16th and shrinks after it (order kept)', () => {
    const ticks = [0, 6, 12, 16, 24, 30, 36, 40, 47];
    const song = withEdits(defs, twoTrackSong(defs, 2, 4), ticks.map((t) => hit('n' + t, t, 36)).concat([place('pk', 2), { op: 'songSet', key: 'swing', value: 1 }]));
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(2));
    const want = ticks.map((t) => { const p = t / 24; return p < 1 ? p * (1 + late) : 1 + late + (p - 1) * (1 - late); });
    const same = ticks.every((t, i) => Math.abs(swingPosition(t / 24, late) - want[i]) < 1e-12);
    const m = match(samplesOf(r.events, 'kit', true), want, S);
    return { ok: m.ok && same, text: m.text + (same ? '' : '; swingPosition disagrees') };
  });
  check('Swing moves note ends too (a synth note from one off 16th to the next on 16th)', () => {
    const song = withEdits(defs, twoTrackSong(defs, 4, 4), [key('a', 24, 24, 60), key('b', 48, 24, 62), place('ps', 4), { op: 'songSet', key: 'swing', value: 1 }]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(4));
    const on = match(samplesOf(r.events, 'syn', true), [1 + late, 2], S);
    const off = match(samplesOf(r.events, 'syn', false), [2, 3 + late], S);
    return { ok: on.ok && off.ok && r.held === 0, text: 'starts: ' + on.text + '; ends: ' + off.text };
  });
  check('Swing in pattern mode is the same as in song mode', () => {
    const song = withEdits(defs, twoTrackSong(defs, 4, 4), [0, 1, 2, 3].map((s) => hit('n' + s, s * 24, 36)).concat([{ op: 'songSet', key: 'swing', value: 1 }]));
    const r = runSequencer(defs, song, [
      { block: 0, op: { op: 'play', mode: 'pattern', fromStep: 0 } },
      { block: 0, op: { op: 'pick', patternId: 'pk', atStep: 0 } },
    ], Math.floor((7.9 * S) / BLOCK));
    return match(samplesOf(r.events, 'kit', true), [0, 1 + late, 2, 3 + late, 4, 5 + late, 6, 7 + late], S);
  });

  // ---- old songs. Songs of format 3 or older are not opened any more (song format 4 changed what a
  // pattern is, and there is no converter). So the two old-song checks became: the old file is
  // refused with the plain reason, and the same music written as a song of today's format still starts
  // and ends its notes on the samples the old song did.
  check('A format 1 song is refused by cleanSong alone (the open paths convert it), and the same music as a song of the current format plays exactly as it did: starts and ends on the same samples', () => {
    const raw = {
      format: 1, name: 'Old', bpm: 120, swing: 0, trackOrder: ['kit', 'syn'],
      tracks: {
        kit: { id: 'kit', name: 'Kit', kind: 'drums', color: 0, volume: 0.8, pan: 0, mute: false, solo: false, params: {}, mods: [], lfos: [], effects: [], slots: ['pk'] },
        syn: { id: 'syn', name: 'Syn', kind: 'synth', color: 1, volume: 0.8, pan: 0, mute: false, solo: false, params: {}, effects: [], slots: ['ps'] },
      },
      patterns: {
        pk: { id: 'pk', trackId: 'kit', name: 'Beat', lengthSteps: 4, notes: { a: { id: 'a', start: 0, length: 6, pitch: 36, vel: 1 }, b: { id: 'b', start: 24, length: 6, pitch: 37, vel: 1 }, c: { id: 'c', start: 60, length: 6, pitch: 36, vel: 1 } } },
        ps: { id: 'ps', trackId: 'syn', name: 'Line', lengthSteps: 8, notes: { d: { id: 'd', start: 12, length: 36, pitch: 60, vel: 0.8 }, e: { id: 'e', start: 96, length: 48, pitch: 64, vel: 0.8 } } },
      },
      placements: { l1: { id: 'l1', patternId: 'pk', trackId: 'kit', startStep: 0, lengthSteps: 8 }, l2: { id: 'l2', patternId: 'ps', trackId: 'syn', startStep: 0, lengthSteps: 8 } },
      master: { volume: 1, effects: [] },
    };
    const refused = cleanSong(raw, defs) === null && songRefusal(raw) === 'old' && REFUSAL_TEXT.old.length > 10;
    // The same music the way of today's format: the same tracks, pattern ids, note ids, lengths and blocks.
    const now = {
      format: FORMAT, name: 'Old', bpm: 120, swing: 0, trackOrder: ['kit', 'syn'],
      tracks: {
        kit: { id: 'kit', name: 'Kit', kind: 'drums', color: 0, volume: 0.8, pan: 0, mute: false, solo: false, params: {}, effects: [] },
        syn: { id: 'syn', name: 'Syn', kind: 'synth', color: 1, volume: 0.8, pan: 0, mute: false, solo: false, params: {}, effects: [] },
      },
      patternOrder: ['pk', 'ps'],
      patterns: {
        pk: { id: 'pk', name: 'Beat', lengthSteps: 4, parts: { kit: { notes: raw.patterns.pk.notes } } },
        ps: { id: 'ps', name: 'Line', lengthSteps: 8, parts: { syn: { notes: raw.patterns.ps.notes } } },
      },
      placements: { l1: { id: 'l1', patternId: 'pk', lane: 0, startStep: 0, lengthSteps: 8 }, l2: { id: 'l2', patternId: 'ps', lane: 1, startStep: 0, lengthSteps: 8 } },
      markers: {},
      mixer: [{ volume: 1, slots: [] }],
    };
    const song = cleanSong(now, defs);
    if (song === null) return { ok: false, text: 'the song of today\'s format was refused' };
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(10));
    const kit = match(samplesOf(r.events, 'kit', true), [0, 1, 2.5, 4, 5, 6.5], S);
    const on = match(samplesOf(r.events, 'syn', true), [0.5, 4], S);
    const off = match(samplesOf(r.events, 'syn', false), [2, 6], S);
    return { ok: refused && kit.ok && on.ok && off.ok && r.held === 0,
      text: 'the old file: ' + (refused ? 'refused ("' + REFUSAL_TEXT.old + '")' : 'NOT refused as old (' + songRefusal(raw) + ')') + '; drums: ' + kit.text + '; synth starts: ' + on.text + '; synth ends: ' + off.text };
  });
  check('A format 1 song with swing is refused; the same swing written the current way (0.2 of a step as a share of the most allowed) is still 0.2 of a step late', () => {
    const raw = {
      format: 1, name: 'Old swing', bpm: 120, swing: 0.2, trackOrder: ['kit'],
      tracks: { kit: { id: 'kit', name: 'Kit', kind: 'drums', params: {}, effects: [], slots: [] } },
      patterns: { pk: { id: 'pk', trackId: 'kit', name: 'Beat', lengthSteps: 4, notes: { a: { id: 'a', start: 0, length: 6, pitch: 36, vel: 1 }, b: { id: 'b', start: 24, length: 6, pitch: 36, vel: 1 }, c: { id: 'c', start: 72, length: 6, pitch: 36, vel: 1 } } } },
      placements: { l1: { id: 'l1', patternId: 'pk', trackId: 'kit', startStep: 0, lengthSteps: 4 } },
      master: { volume: 1, effects: [] },
    };
    const refused = cleanSong(raw, defs) === null && songRefusal(raw) === 'old';
    const now = {
      format: FORMAT, name: 'Old swing', bpm: 120, swing: 0.2 / late, trackOrder: ['kit'],
      tracks: { kit: { id: 'kit', name: 'Kit', kind: 'drums', params: {}, effects: [] } },
      patternOrder: ['pk'],
      patterns: { pk: { id: 'pk', name: 'Beat', lengthSteps: 4, parts: { kit: { notes: raw.patterns.pk.notes } } } },
      placements: { l1: { id: 'l1', patternId: 'pk', lane: 0, startStep: 0, lengthSteps: 4 } },
      markers: {},
      mixer: [{ volume: 1, slots: [] }],
    };
    const song = cleanSong(now, defs);
    if (song === null) return { ok: false, text: 'the song of today\'s format was refused' };
    const m = match(samplesOf(runSequencer(defs, song, [PLAY_SONG], blocksFor(4)).events, 'kit', true), [0, 1.2, 3.2], S);
    return { ok: refused && m.ok, text: 'the old file: ' + (refused ? 'refused' : 'NOT refused as old') + '; ' + m.text };
  });

  // ---- same key again, right after
  check('The same key twice in a row: the first ends before the second starts, on the same sample', () => {
    const song = withEdits(defs, twoTrackSong(defs, 4, 4), [key('a', 0, 24, 60), key('b', 24, 24, 60), place('ps', 4)]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(4));
    return inOrder(r, 'on@0 off@6000 on@6000 off@12000');
  });

  // ---- repeats
  check('Repeat on a drum hit: 2, 3 and 4 hits evenly spread inside one step', () => {
    const song = withEdits(defs, twoTrackSong(defs, 8, 4), [hit('a', 0, 36, { repeat: 2 }), hit('b', 48, 36, { repeat: 3 }), hit('c', 96, 36, { repeat: 4 }), hit('d', 144, 36), place('pk', 8)]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(8));
    return match(samplesOf(r.events, 'kit', true), [0, 0.5, 2, 2 + 1 / 3, 2 + 2 / 3, 4, 4.25, 4.5, 4.75, 6], S);
  });
  check('Repeat with swing: each hit of the roll is moved by the swing rule', () => {
    const song = withEdits(defs, twoTrackSong(defs, 2, 4), [hit('a', 24, 36, { repeat: 4 }), place('pk', 2), { op: 'songSet', key: 'swing', value: 1 }]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(2));
    return match(samplesOf(r.events, 'kit', true), [1, 1.25, 1.5, 1.75].map((p) => swingPosition(p, late)), S);
  });
  check('Repeat on a synth note: the same key again, each hit ends as the next begins, the last takes the rest', () => {
    const song = withEdits(defs, twoTrackSong(defs, 4, 4), [key('a', 0, 48, 60, { repeat: 2 }), place('ps', 4)]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(4));
    return inOrder(r, 'on@0 off@3000 on@3000 off@12000');
  });
  check('Repeat on a short synth note: every hit is as long as the note', () => {
    const song = withEdits(defs, twoTrackSong(defs, 4, 4), [key('a', 24, 6, 60, { repeat: 3 }), place('ps', 4)]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(4));
    return inOrder(r, 'on@6000 off@7500 on@8000 off@9500 on@10000 off@11500');
  });

  // ---- row lengths
  check('Row length: a 3-step kick row loops against a 16-step pattern and starts again with it', () => {
    const song = withEdits(defs, twoTrackSong(defs, 16, 4), [hit('k', 0, 36), hit('s', 96, 37), hit('late', 120, 36), place('pk', 32), { op: 'rowSet', patternId: 'pk', trackId: 'kit', pitch: 36, steps: 3 }]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(32));
    const kick = match(samplesOf(r.events, 'kit', true, 36), [0, 3, 6, 9, 12, 15, 16, 19, 22, 25, 28, 31], S);
    const snare = match(samplesOf(r.events, 'kit', true, 37), [4, 20], S);
    return { ok: kick.ok && snare.ok, text: 'kick (the note at step 5 is past the row, silent): ' + kick.text + '; snare (pattern length): ' + snare.text };
  });
  check('Row lengths against each other: 3 against 5 in one 16-step pattern (pattern mode)', () => {
    const song = withEdits(defs, twoTrackSong(defs, 16, 4), [hit('k', 24, 36), hit('s', 0, 37), { op: 'rowSet', patternId: 'pk', trackId: 'kit', pitch: 36, steps: 3 }, { op: 'rowSet', patternId: 'pk', trackId: 'kit', pitch: 37, steps: 5 }]);
    const r = runSequencer(defs, song, [
      { block: 0, op: { op: 'play', mode: 'pattern', fromStep: 0 } },
      { block: 0, op: { op: 'pick', patternId: 'pk', atStep: 0 } },
    ], Math.floor((19.5 * S) / BLOCK));
    const kick = match(samplesOf(r.events, 'kit', true, 36), [1, 4, 7, 10, 13, 17], S);
    const snare = match(samplesOf(r.events, 'kit', true, 37), [0, 5, 10, 15, 16], S);
    return { ok: kick.ok && snare.ok, text: 'kick: ' + kick.text + '; snare: ' + snare.text };
  });
  check('Row length as long as the pattern or longer changes nothing; clearing it while playing goes back to the pattern', () => {
    const long = withEdits(defs, twoTrackSong(defs, 4, 4), [hit('k', 0, 36), hit('k2', 72, 36), place('pk', 8), { op: 'rowSet', patternId: 'pk', trackId: 'kit', pitch: 36, steps: 4 }]);
    const a = match(samplesOf(runSequencer(defs, long, [PLAY_SONG], blocksFor(8)).events, 'kit', true), [0, 3, 4, 7], S);
    const short = withEdits(defs, twoTrackSong(defs, 8, 4), [hit('k', 0, 36), place('pk', 16), { op: 'rowSet', patternId: 'pk', trackId: 'kit', pitch: 36, steps: 2 }]);
    // Cleared just after step 5: the hit at step 6 no longer comes, the next is the pattern's own at step 8.
    const b = match(samplesOf(runSequencer(defs, short, [PLAY_SONG, { block: Math.ceil((5.2 * S) / BLOCK), edit: { op: 'rowSet', patternId: 'pk', trackId: 'kit', pitch: 36, steps: 0 } }], blocksFor(16)).events, 'kit', true), [0, 2, 4, 8], S);
    return { ok: a.ok && b.ok, text: 'long row: ' + a.text + '; cleared while playing: ' + b.text };
  });
  check('Row length on a synth key: a note longer than its row ends when the row comes round again', () => {
    const song = withEdits(defs, twoTrackSong(defs, 4, 8), [key('a', 0, 96, 60), place('ps', 8), { op: 'rowSet', patternId: 'ps', trackId: 'syn', pitch: 60, steps: 3 }]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(12));
    return inOrder(r, 'on@0 off@18000 on@18000 off@36000 on@36000 off@48000');
  });
  check('Row length with repeat and swing together', () => {
    const song = withEdits(defs, twoTrackSong(defs, 8, 4), [hit('k', 24, 36, { repeat: 2 }), place('pk', 8), { op: 'rowSet', patternId: 'pk', trackId: 'kit', pitch: 36, steps: 3 }, { op: 'songSet', key: 'swing', value: 1 }]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(8));
    return match(samplesOf(r.events, 'kit', true), [1, 1.5, 4, 4.5, 7, 7.5].map((p) => swingPosition(p, late)), S);
  });

  // ---- chance
  check('chanceRoll: always from 0 up to 1, the same for the same note and tick, evenly spread', () => {
    let sum = 0;
    let low = 0;
    let bad = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const roll = chanceRoll('h-' + (i % 37), i * 24);
      if (!(roll >= 0 && roll < 1) || roll !== chanceRoll('h-' + (i % 37), i * 24)) bad++;
      sum += roll;
      if (roll < 0.25) low++;
    }
    // One note coming round every 16 steps (the usual case): still evenly spread.
    let sameNote = 0;
    for (let k = 0; k < 4000; k++) if (chanceRoll('g1-204', k * 16 * 24) < 0.5) sameNote++;
    const big = chanceRoll('x', 5e12) !== chanceRoll('x', 5e12 + 4294967296);
    const mean = sum / n;
    return { ok: bad === 0 && Math.abs(mean - 0.5) < 0.02 && Math.abs(low / n - 0.25) < 0.02 && Math.abs(sameNote / 4000 - 0.5) < 0.04 && big,
      text: 'mean ' + mean.toFixed(4) + ', under 0.25: ' + (100 * low / n).toFixed(1) + '%, one note over 4000 passes at 0.5: ' + (100 * sameNote / 4000).toFixed(1) + '%, bad ' + bad };
  });
  /** A 1-step clip with one note at chance c, placed for `steps` steps. */
  const chanceSong = (/** @type {number} */ c, /** @type {number} */ steps, /** @type {Object} */ more) =>
    withEdits(defs, twoTrackSong(defs, 1, 4), [hit('c1', 0, 36, Object.assign({ chance: c }, more || {})), place('pk', steps)]);
  /** The steps (rounded) a run's kick hits landed on. */
  const stepsHit = (/** @type {SeqEvent[]} */ events, /** @type {number} */ samplesPerStep) => samplesOf(events, 'kit', true).map((s) => Math.round((s / samplesPerStep) * 100) / 100);
  check('Chance 1 always plays, chance 0 never, chance 0.5 about half the time', () => {
    const all = samplesOf(runSequencer(defs, chanceSong(1, 64, {}), [PLAY_SONG], blocksFor(64)).events, 'kit', true).length;
    const none = samplesOf(runSequencer(defs, chanceSong(0, 64, {}), [PLAY_SONG], blocksFor(64)).events, 'kit', true).length;
    const half = samplesOf(runSequencer(defs, chanceSong(0.5, 256, {}), [PLAY_SONG], blocksFor(256)).events, 'kit', true).length;
    return { ok: all === 64 && none === 0 && half > 96 && half < 160, text: 'chance 1: ' + all + ' of 64, chance 0: ' + none + ', chance 0.5: ' + half + ' of 256' };
  });
  check('Chance is the same every time: twice on one sequencer, and on a second one', () => {
    const song = chanceSong(0.5, 128, {});
    const n = blocksFor(128);
    const first = runSequencer(defs, song, [PLAY_SONG, { block: n, op: { op: 'stop' } }, { block: n + 1, op: { op: 'play', mode: 'song', fromStep: 0 } }], 2 * n + 1);
    const pass1 = first.events.filter((e) => e.on && e.sample < n * BLOCK).map((e) => e.sample);
    const pass2 = first.events.filter((e) => e.on && e.sample >= (n + 1) * BLOCK).map((e) => e.sample - (n + 1) * BLOCK);
    const other = samplesOf(runSequencer(defs, JSON.parse(JSON.stringify(song)), [PLAY_SONG], n).events, 'kit', true);
    const same = pass1.length > 20 && pass1.join() === pass2.join() && pass1.join() === other.join();
    return { ok: same, text: pass1.length + ' hits of 128; second play ' + (pass1.join() === pass2.join() ? 'the same' : 'DIFFERENT') + '; second sequencer ' + (pass1.join() === other.join() ? 'the same' : 'DIFFERENT') };
  });
  check('Chance is the same on a PC with another sample rate (44.1 kHz against 48 kHz): the same steps are hit', () => {
    const a = stepsHit(runSequencer(defs, chanceSong(0.4, 128, {}), [PLAY_SONG], blocksFor(128), 48000).events, 6000);
    const b = stepsHit(runSequencer(defs, chanceSong(0.4, 128, {}), [PLAY_SONG], blocksFor(128, 5512.5), 44100).events, 5512.5);
    return { ok: a.length > 20 && a.join() === b.join(), text: a.length + ' and ' + b.length + ' hits, ' + (a.join() === b.join() ? 'on the same steps' : 'on DIFFERENT steps') };
  });
  check('Chance for a friend who joins late (pattern mode): from the join on, the same hits as the host', () => {
    const launch = { op: 'pick', patternId: 'pk', atStep: 0 };
    const song = withEdits(defs, twoTrackSong(defs, 4, 4), [hit('c1', 0, 36, { chance: 0.5 }), hit('c2', 48, 37, { chance: 0.5 })]);
    const n = blocksFor(256);
    const host = runSequencer(defs, song, [{ block: 0, op: { op: 'play', mode: 'pattern', fromStep: 0 } }, { block: 0, op: launch }], n);
    // The friend's sound thread starts 100.3 steps in, with the session and the host's position.
    const session = { playing: true, mode: 'pattern', fromStep: 0, patternId: 'pk', patternAt: 0, loop: { on: false, startStep: 0, endStep: 16 } };
    const friend = runSequencer(defs, JSON.parse(JSON.stringify(song)), [{ block: 0, join: { session, position: 100.3 } }], blocksFor(256 - 100.3));
    const hostSteps = host.events.filter((e) => e.on).map((e) => e.pitch + ':' + Math.round(e.sample / S)).filter((t) => Number(t.split(':')[1]) > 100.3);
    const friendSteps = friend.events.filter((e) => e.on).map((e) => e.pitch + ':' + Math.round((e.sample + 100.3 * S) / S));
    const m = Math.min(hostSteps.length, friendSteps.length);
    const same = m > 20 && Math.abs(hostSteps.length - friendSteps.length) <= 1 && hostSteps.slice(0, m).join() === friendSteps.slice(0, m).join();
    return { ok: same, text: 'host ' + hostSteps.length + ' hits after step 100.3, friend ' + friendSteps.length + ', ' + (same ? 'the same steps' : 'DIFFERENT: ' + hostSteps.slice(0, 6).join(' ') + ' / ' + friendSteps.slice(0, 6).join(' ')) };
  });
  check('Chance in a looped stretch of the song: every time round gives the same hits', () => {
    const song = chanceSong(0.5, 64, {});
    const r = runSequencer(defs, song, [{ block: 0, op: { op: 'loopSet', on: true, startStep: 0, endStep: 32 } }, PLAY_SONG], blocksFor(96));
    const steps = stepsHit(r.events, S);
    const round = (/** @type {number} */ k) => steps.filter((s) => s >= k * 32 && s < (k + 1) * 32).map((s) => s - k * 32).join();
    return { ok: round(0).length > 0 && round(0) === round(1) && round(1) === round(2), text: 'hits per round: ' + [0, 1, 2].map((k) => round(k).split(',').length).join(', ') + (round(0) === round(1) ? ', the same steps' : ', DIFFERENT steps') };
  });
  check('Chance and repeat: one roll for the whole roll (all its hits or none)', () => {
    const r = runSequencer(defs, chanceSong(0.5, 128, { repeat: 4 }), [PLAY_SONG], blocksFor(128));
    const steps = stepsHit(r.events, S);
    /** @type {Object<string, number>} */
    const perStep = {};
    for (const s of steps) perStep[Math.floor(s + 0.001)] = (perStep[Math.floor(s + 0.001)] || 0) + 1;
    const counts = Object.keys(perStep).map((k) => perStep[k]);
    return { ok: counts.length > 20 && counts.length < 108 && counts.every((c) => c === 4), text: counts.length + ' of 128 steps played, each with ' + (counts.every((c) => c === 4) ? '4 hits' : 'a MIXED number of hits') };
  });
  check('Chance with a row length: each time the row comes round is rolled on its own', () => {
    const song = withEdits(defs, twoTrackSong(defs, 64, 4), [hit('c1', 0, 36, { chance: 0.5 }), place('pk', 64), { op: 'rowSet', patternId: 'pk', trackId: 'kit', pitch: 36, steps: 1 }]);
    const n = samplesOf(runSequencer(defs, song, [PLAY_SONG], blocksFor(64)).events, 'kit', true).length;
    return { ok: n > 16 && n < 48, text: n + ' of 64 turns played' };
  });

  // ---- nothing stuck
  check('Everything at once, looped, then stop: every started note is ended', () => {
    const song = twoTrackSong(defs, 16, 16);
    /** @type {any[]} */
    const edits = [];
    for (let i = 0; i < 16; i++) {
      edits.push(key('n' + i, i * 24 + (i % 3) * 5, 12 + (i % 5) * 20, 60 + (i % 4), { chance: i % 2 ? 0.6 : 1, repeat: 1 + (i % 4) }));
      edits.push(hit('h' + i, i * 24 + (i % 2) * 7, 36 + (i % 3), { chance: 0.7, repeat: 1 + (i % 3) }));
    }
    edits.push(place('ps', 64), place('pk', 64), { op: 'rowSet', patternId: 'ps', trackId: 'syn', pitch: 61, steps: 5 }, { op: 'rowSet', patternId: 'ps', trackId: 'syn', pitch: 62, steps: 3 },
      { op: 'rowSet', patternId: 'pk', trackId: 'kit', pitch: 37, steps: 7 }, { op: 'songSet', key: 'swing', value: 0.9 }, { op: 'trackSet', trackId: 'syn', key: 'swing', value: 0.7 });
    withEdits(defs, song, edits);
    const n = blocksFor(80);
    const r = runSequencer(defs, song, [{ block: 0, op: { op: 'loopSet', on: true, startStep: 4, endStep: 27 } }, PLAY_SONG, { block: n - 3, op: { op: 'stop' } }], n);
    // Walk the synth's events in order: a start while the key sounds is a retrigger (fine); an end needs a sounding key.
    /** @type {Object<number, number>} */
    const sounding = {};
    let strayEnds = 0;
    let lastSample = 0;
    let order = true;
    for (const e of r.events) {
      if (e.track !== 'syn') continue;
      if (e.sample < lastSample) order = false;
      lastSample = e.sample;
      if (e.on) sounding[e.pitch] = 1;
      else if (sounding[e.pitch]) sounding[e.pitch] = 0;
      else strayEnds++;
    }
    const left = Object.keys(sounding).filter((p) => sounding[Number(p)] === 1).length;
    const starts = samplesOf(r.events, 'syn', true).length;
    return { ok: left === 0 && r.held === 0 && starts > 40 && order, text: starts + ' synth notes started, ' + left + ' keys left sounding, ' + r.held + ' still remembered' + (order ? '' : ', events out of order') + ', ends without a sounding key: ' + strayEnds };
  });

  checkPlaylistFeatures(record, defs);
  checkSharedPatterns(record, defs, runSequencer);
}

/**
 * A placement edit anywhere on the timeline.
 * @param {string} id
 * @param {string} patternId
 * @param {number} startStep
 * @param {number} lengthSteps
 * @param {number} [offsetSteps]
 * @returns {any}
 */
function block(id, patternId, startStep, lengthSteps, offsetSteps) {
  /** @type {any} */
  const placement = { id, patternId, lane: laneOf(patternId), startStep, lengthSteps };
  if (offsetSteps !== undefined) placement.offsetSteps = offsetSteps;
  return { op: 'placeAdd', placement };
}

/**
 * Every event of one track as text, in the order the sequencer gave them: "sample:on:pitch:vel".
 * @param {SeqEvent[]} events
 * @param {string} track
 * @returns {string[]}
 */
function eventText(events, track) {
  return events.filter((e) => e.track === track).map((e) => e.sample + ':' + (e.on ? 'on' : 'off') + ':' + e.pitch + ':' + e.vel);
}

/**
 * The playlist features that came with song format 3, on the sequencer itself: a block (placement) shorter
 * than its pattern, shorter than a bar, trimmed from the left (offsetSteps), and split in two.
 * @param {(group: string, name: string, pass: boolean, detail: string) => void} record
 * @param {Defs} defs
 * @returns {void}
 */
export function checkPlaylistFeatures(record, defs) {
  const g = 'Playlist features (short, trimmed and split blocks)';
  const S = 6000; // samples a step at 120 bpm, 48 kHz
  const late = defs.limits.swingMaxSteps;
  /**
   * @param {string} name
   * @param {() => {ok: boolean, text: string}} fn
   */
  const check = (name, fn) => {
    try {
      const r = fn();
      record(g, name, r.ok, r.text);
    } catch (err) {
      record(g, name, false, 'threw: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  check('A block shorter than its pattern plays only that part, and a held synth note ends with the block', () => {
    const song = withEdits(defs, twoTrackSong(defs, 16, 16), [
      hit('a', 0, 36), hit('b', 96, 36), hit('c', 192, 36), hit('d', 288, 36),
      key('k', 96, 96, 60), key('k2', 240, 24, 62),
      block('b1', 'pk', 0, 6), block('b2', 'ps', 0, 6),
    ]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(20));
    const kit = match(samplesOf(r.events, 'kit', true), [0, 4], S);
    const on = match(samplesOf(r.events, 'syn', true), [4], S);
    const off = match(samplesOf(r.events, 'syn', false), [6], S);
    return { ok: kit.ok && on.ok && off.ok && r.held === 0, text: 'drums: ' + kit.text + '; synth starts: ' + on.text + '; synth ends (at the block\'s end, step 6): ' + off.text };
  });
  check('A block shorter than a bar, off the bar lines: 3 steps from step 5', () => {
    const song = withEdits(defs, twoTrackSong(defs, 16, 4), [0, 1, 2, 3, 4].map((s) => hit('n' + s, s * 24, 36)).concat([block('b1', 'pk', 5, 3)]));
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(26));
    return match(samplesOf(r.events, 'kit', true), [5, 6, 7], S);
  });
  check('A one-step block plays one step of its pattern', () => {
    const song = withEdits(defs, twoTrackSong(defs, 16, 4), [hit('a', 0, 36), hit('b', 12, 37), hit('c', 24, 38), block('b1', 'pk', 9, 1)]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(26));
    const first = match(samplesOf(r.events, 'kit', true, 36), [9], S);
    const second = match(samplesOf(r.events, 'kit', true, 37), [9.5], S);
    return { ok: first.ok && second.ok && samplesOf(r.events, 'kit', true, 38).length === 0, text: 'on the step: ' + first.text + '; a 32nd later: ' + second.text + '; the next step: ' + samplesOf(r.events, 'kit', true, 38).length + ' hits' };
  });
  check('offsetSteps: the block starts part way into the pattern and wraps round to the pattern\'s start', () => {
    // An 8-step pattern with hits on steps 0, 2 and 6; a 12-step block from song step 16 that starts 5 steps in.
    const song = withEdits(defs, twoTrackSong(defs, 8, 4), [hit('a', 0, 36), hit('b', 48, 37), hit('c', 144, 38), block('b1', 'pk', 16, 12, 5)]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(32));
    const a = match(samplesOf(r.events, 'kit', true, 36), [19, 27], S);
    const b = match(samplesOf(r.events, 'kit', true, 37), [21], S);
    const c = match(samplesOf(r.events, 'kit', true, 38), [17, 25], S);
    return { ok: a.ok && b.ok && c.ok, text: 'step 0 of the pattern: ' + a.text + '; step 2: ' + b.text + '; step 6: ' + c.text };
  });
  check('offsetSteps longer than the pattern counts round the loop (offset 21 in an 8-step pattern = 5)', () => {
    const make = (/** @type {number} */ offset) => withEdits(defs, twoTrackSong(defs, 8, 4), [hit('a', 0, 36), hit('b', 48, 37), hit('c', 144, 38), block('b1', 'pk', 16, 12, offset)]);
    const five = eventText(runSequencer(defs, make(5), [PLAY_SONG], blocksFor(32)).events, 'kit');
    const big = eventText(runSequencer(defs, make(21), [PLAY_SONG], blocksFor(32)).events, 'kit');
    return { ok: five.length === 10 && five.join() === big.join(), text: five.length + ' and ' + big.length + ' events, ' + (five.join() === big.join() ? 'the same' : 'DIFFERENT') };
  });
  // Item 96, song format 20: a block's start, length and offset may have a part of a step (ticks).
  /**
   * @param {any} fields   startStep, lengthSteps and the fine ones
   * @returns {any}
   */
  const fineBlock = (fields) => ({ op: 'placeAdd', placement: Object.assign({ id: 'f1', patternId: 'pk', lane: laneOf('pk') }, fields) });
  check('Item 96: a block that starts on a part of a step (16 and 1/3) plays its pattern from there, to the sample', () => {
    const song = withEdits(defs, twoTrackSong(defs, 8, 4), [hit('a', 0, 36), hit('b', 48, 37), fineBlock({ startStep: 16, startFine: 8, lengthSteps: 4 })]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(26));
    const a = match(samplesOf(r.events, 'kit', true, 36), [16 + 1 / 3], S);
    const b = match(samplesOf(r.events, 'kit', true, 37), [18 + 1 / 3], S);
    return { ok: a.ok && b.ok, text: 'step 0 of the pattern: ' + a.text + '; step 2: ' + b.text };
  });
  check('Item 96: a block that ends on a part of a step (2 and 1/2 steps long) stops there: a note on its end does not start', () => {
    const song = withEdits(defs, twoTrackSong(defs, 8, 4), [hit('a', 0, 36), hit('b', 48, 37), hit('c', 60, 38), fineBlock({ startStep: 16, lengthSteps: 2, lengthFine: 12 })]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(26));
    const a = match(samplesOf(r.events, 'kit', true, 36), [16], S);
    const b = match(samplesOf(r.events, 'kit', true, 37), [18], S);
    const c = samplesOf(r.events, 'kit', true, 38).length;
    return { ok: a.ok && b.ok && c === 0, text: 'step 0: ' + a.text + '; step 2: ' + b.text + '; the note on its end (step 2.5) started ' + c + ' times' };
  });
  check('Item 96: a block trimmed from the left by a part of a step (offset 1/2 step) starts that far into its pattern', () => {
    const song = withEdits(defs, twoTrackSong(defs, 8, 4), [hit('a', 12, 36), hit('b', 0, 37), hit('c', 48, 38), fineBlock({ startStep: 16, lengthSteps: 4, offsetFine: 12 })]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(26));
    const a = match(samplesOf(r.events, 'kit', true, 36), [16], S);
    const b = samplesOf(r.events, 'kit', true, 37).length;
    const c = match(samplesOf(r.events, 'kit', true, 38), [17.5], S);
    return { ok: a.ok && b === 0 && c.ok, text: 'the note half a step in: ' + a.text + '; the note before the trim started ' + b + ' times; step 2: ' + c.text };
  });
  check('Left trim: a note that starts before the block\'s start does not sound, nor its later repeats; a note right on the start does', () => {
    const song = withEdits(defs, twoTrackSong(defs, 8, 8), [
      hit('roll', 36, 36, { repeat: 4 }),   // step 1.5: two of its four hits would land at or after the trim
      hit('just', 47, 38),                  // one tick before the trim
      hit('on', 48, 37),                    // right on it
      key('long', 0, 192, 60),              // held across the trim
      key('at', 48, 24, 62),
      block('b1', 'pk', 16, 6, 2), block('b2', 'ps', 16, 6, 2),
    ]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(30));
    const kit = eventText(r.events, 'kit').filter((t) => t.includes(':on:')).map((t) => t.split(':')[2]).join();
    const at = match(samplesOf(r.events, 'kit', true, 37), [16], S);
    const synOn = match(samplesOf(r.events, 'syn', true), [16], S);
    const synOff = match(samplesOf(r.events, 'syn', false), [17], S);
    const held = samplesOf(r.events, 'syn', true, 60).length;
    return { ok: kit === '37' && at.ok && synOn.ok && synOff.ok && held === 0 && r.held === 0,
      text: 'drum pitches started: ' + (kit || 'none') + ' (want only 37); on the start: ' + at.text + '; synth starts: ' + synOn.text + '; the held note started ' + held + ' times' };
  });
  check('Left trim with swing: hits keep their swing, and one that belongs before the block stays out', () => {
    // A 4-step pattern with hits on steps 1 and 3 (off 16ths) and 2; a 4-step block from song step 16 that starts 2 steps in.
    const song = withEdits(defs, twoTrackSong(defs, 4, 4), [hit('a', 24, 36), hit('b', 72, 36), hit('c', 48, 37), block('b1', 'pk', 16, 4, 2), { op: 'songSet', key: 'swing', value: 1 }]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(26));
    const off = match(samplesOf(r.events, 'kit', true, 36), [17 + late, 19 + late], S);
    const on = match(samplesOf(r.events, 'kit', true, 37), [16], S);
    return { ok: off.ok && on.ok, text: 'off 16ths: ' + off.text + '; on the start: ' + on.text };
  });
  check('A placement without offsetSteps (kept from before blocks could be trimmed) plays exactly as before', () => {
    const make = () => withEdits(defs, twoTrackSong(defs, 4, 8), [hit('a', 0, 36), hit('b', 24, 37), hit('c', 60, 36), key('d', 12, 36, 60), key('e', 96, 48, 64), block('l1', 'pk', 0, 8), block('l2', 'ps', 0, 8)]);
    const now = make();
    const old = make();
    for (const id of Object.keys(old.placements)) {
      const pl = /** @type {any} */ (old.placements[id]);
      delete pl.offsetSteps; delete pl.name; delete pl.color;
    }
    const a = runSequencer(defs, now, [PLAY_SONG], blocksFor(10));
    const b = runSequencer(defs, old, [PLAY_SONG], blocksFor(10));
    const kit = match(samplesOf(b.events, 'kit', true), [0, 1, 2.5, 4, 5, 6.5], S);
    const on = match(samplesOf(b.events, 'syn', true), [0.5, 4], S);
    const off = match(samplesOf(b.events, 'syn', false), [2, 6], S);
    const same = eventText(a.events, 'kit').join() === eventText(b.events, 'kit').join() && eventText(a.events, 'syn').join() === eventText(b.events, 'syn').join();
    return { ok: kit.ok && on.ok && off.ok && same && b.held === 0, text: 'drums: ' + kit.text + '; synth starts: ' + on.text + '; synth ends: ' + off.text + '; with and without the field ' + (same ? 'the same' : 'DIFFERENT') };
  });
  /**
   * A busy song for the split checks: swing, chance, repeats and row lengths on both tracks, and
   * nothing sounding at step 14 of either pattern (so a cut there goes between the notes).
   * @param {any[]} blocks   the placements
   * @returns {Song}
   */
  const busy = (blocks) => {
    /** @type {any[]} */
    const edits = [];
    for (let i = 0; i < 16; i++) {
      if (i === 13) continue;
      edits.push(hit('h' + i, i * 24 + (i % 2) * 7, 36 + (i % 3), Object.assign({ repeat: 1 + (i % 3) }, i % 4 === 1 ? { chance: 0.7 } : {})));
    }
    edits.push(key('s0', 0, 48, 60), key('s1', 72, 36, 62, { repeat: 2 }), key('s2', 144, 72, 64), key('s3', 228, 48, 65, { chance: 0.6 }),
      key('s4', 288, 45, 67), key('s5', 336, 24, 69, { chance: 0.5, repeat: 3 }), key('s6', 360, 24, 71));
    edits.push({ op: 'rowSet', patternId: 'pk', trackId: 'kit', pitch: 37, steps: 7 }, { op: 'rowSet', patternId: 'ps', trackId: 'syn', pitch: 60, steps: 5 },
      { op: 'songSet', key: 'swing', value: 0.9 }, { op: 'trackSet', trackId: 'syn', key: 'swing', value: 0.7 });
    return withEdits(defs, twoTrackSong(defs, 16, 16), edits.concat(blocks));
  };
  check('Splitting a block: the two parts play exactly what the unsplit block played (same events on the same samples)', () => {
    const n = blocksFor(52);
    const whole = runSequencer(defs, busy([block('k', 'pk', 8, 40), block('s', 'ps', 8, 40)]), [PLAY_SONG], n);
    // Cut 14 steps in (song step 22): the left part keeps its start, the right part starts 14 steps into the pattern.
    const split = runSequencer(defs, busy([block('k', 'pk', 8, 14), block('k2', 'pk', 22, 26, 14), block('s', 'ps', 8, 14), block('s2', 'ps', 22, 26, 14)]), [PLAY_SONG], n);
    const kitSame = eventText(whole.events, 'kit').join() === eventText(split.events, 'kit').join();
    const synSame = eventText(whole.events, 'syn').join() === eventText(split.events, 'syn').join();
    const count = eventText(whole.events, 'kit').length + eventText(whole.events, 'syn').length;
    return { ok: kitSame && synSame && count > 100 && split.held === 0, text: count + ' events; drums ' + (kitSame ? 'the same' : 'DIFFERENT') + ', synth ' + (synSame ? 'the same' : 'DIFFERENT') };
  });
  check('Splitting twice (the last part\'s offset is longer than the pattern) still plays the same', () => {
    const n = blocksFor(52);
    const whole = runSequencer(defs, busy([block('k', 'pk', 8, 40), block('s', 'ps', 8, 40)]), [PLAY_SONG], n);
    const split = runSequencer(defs, busy([
      block('k', 'pk', 8, 14), block('k2', 'pk', 22, 16, 14), block('k3', 'pk', 38, 10, 30),
      block('s', 'ps', 8, 14), block('s2', 'ps', 22, 16, 14), block('s3', 'ps', 38, 10, 30),
    ]), [PLAY_SONG], n);
    const kitSame = eventText(whole.events, 'kit').join() === eventText(split.events, 'kit').join();
    const synSame = eventText(whole.events, 'syn').join() === eventText(split.events, 'syn').join();
    return { ok: kitSame && synSame && split.held === 0, text: 'drums ' + (kitSame ? 'the same' : 'DIFFERENT') + ', synth ' + (synSame ? 'the same' : 'DIFFERENT') };
  });
  check('A cut through a held note: the note ends at the cut and is not started again in the right part', () => {
    const song = withEdits(defs, twoTrackSong(defs, 8, 8), [key('long', 0, 192, 60), block('a', 'ps', 0, 4), block('b', 'ps', 4, 4, 4)]);
    const r = runSequencer(defs, song, [PLAY_SONG], blocksFor(10));
    return inOrder(r, 'on@0 off@24000');
  });
  check('Dragging a block\'s left edge to the right is the same as starting later: what is left plays where it was', () => {
    // The same 8-step pattern twice: untouched from step 8, and trimmed by 3 steps (start 11, 3 steps shorter, offset 3).
    const notes = [hit('a', 0, 36), hit('b', 72, 37), hit('c', 96, 38), hit('d', 168, 36)];
    const whole = runSequencer(defs, withEdits(defs, twoTrackSong(defs, 8, 4), notes.concat([block('b1', 'pk', 8, 8)])), [PLAY_SONG], blocksFor(20));
    const cut = runSequencer(defs, withEdits(defs, twoTrackSong(defs, 8, 4), notes.concat([block('b1', 'pk', 11, 5, 3)])), [PLAY_SONG], blocksFor(20));
    const want = eventText(whole.events, 'kit').filter((t) => Number(t.split(':')[0]) >= 11 * S - 1);
    const got = eventText(cut.events, 'kit');
    return { ok: got.length === 6 && got.join() === want.join(), text: got.length + ' events after the trim, ' + (got.join() === want.join() ? 'the same as the untouched block from step 11 on' : 'DIFFERENT: ' + got.join(' ') + ' / ' + want.join(' ')) };
  });
  check('Trimming, moving and re-pointing a block while it plays: every started note is ended', () => {
    const song = busy([block('k', 'pk', 0, 64), block('s', 'ps', 0, 64)]);
    withEdits(defs, song, [
      { op: 'patternAdd', pattern: createPattern('ps2', 'Other', 8) },
      { op: 'noteAdd', patternId: 'ps2', trackId: 'syn', note: { id: 'o1', start: 0, length: 150, pitch: 72, vel: 0.8 } },
      { op: 'noteAdd', patternId: 'ps2', trackId: 'syn', note: { id: 'o2', start: 96, length: 90, pitch: 74, vel: 0.8, repeat: 2 } },
    ]);
    const at = (/** @type {number} */ step) => Math.ceil((step * S) / BLOCK);
    const n = blocksFor(70);
    const r = runSequencer(defs, song, [
      PLAY_SONG,
      { block: at(5.3), edit: { op: 'placeSet', placementId: 's', changes: { startStep: 6, lengthSteps: 58, offsetSteps: 6 } } },
      { block: at(9.1), edit: { op: 'placeSet', placementId: 's', changes: { offsetSteps: 11 } } },
      { block: at(13.6), edit: { op: 'placeSet', placementId: 's', changes: { patternId: 'ps2' } } },
      { block: at(18.2), edit: { op: 'placeSet', placementId: 's', changes: { lengthSteps: 14 } } },
      { block: at(24.4), edit: { op: 'placeSet', placementId: 's', changes: { startStep: 22, lengthSteps: 30, offsetSteps: 3, patternId: 'ps' } } },
      { block: at(31.7), edit: { op: 'placeSet', placementId: 'k', changes: { startStep: 33, lengthSteps: 9, offsetSteps: 1 } } },
      { block: at(40.2), edit: { op: 'placeRemove', placementId: 's' } },
    ], n);
    /** @type {Object<number, number>} */
    const sounding = {};
    for (const e of r.events) {
      if (e.track !== 'syn') continue;
      if (e.on) sounding[e.pitch] = 1;
      else sounding[e.pitch] = 0;
    }
    const left = Object.keys(sounding).filter((p) => sounding[Number(p)] === 1).length;
    const starts = samplesOf(r.events, 'syn', true).length;
    const lastKit = Math.max(...samplesOf(r.events, 'kit', true));
    return { ok: left === 0 && r.held === 0 && starts > 10 && lastKit < 42 * S, text: starts + ' synth notes started, ' + left + ' keys left sounding, ' + r.held + ' still remembered; the last drum hit at step ' + (lastKit / S).toFixed(2) + ' (the drum block now ends at 42)' };
  });
  check('The song loop over a trimmed block: every time round gives the same hits', () => {
    const song = busy([block('k', 'pk', 2, 30, 9), block('s', 'ps', 4, 20, 3)]);
    const r = runSequencer(defs, song, [{ block: 0, op: { op: 'loopSet', on: true, startStep: 0, endStep: 32 } }, PLAY_SONG], blocksFor(96));
    const round = (/** @type {number} */ k) => r.events.filter((e) => e.on && e.sample >= k * 32 * S && e.sample < (k + 1) * 32 * S).map((e) => ({ what: e.track + ':' + e.pitch, at: e.sample - k * 32 * S }));
    const alike = (/** @type {{what: string, at: number}[]} */ x, /** @type {{what: string, at: number}[]} */ y) => x.length === y.length && x.every((e, i) => e.what === y[i].what && Math.abs(e.at - y[i].at) <= 1);
    const same = alike(round(0), round(1)) && alike(round(1), round(2));
    return { ok: same && round(0).length > 20, text: round(0).length + ' hits per round, ' + (same ? 'the same each time' : 'DIFFERENT') };
  });
}
