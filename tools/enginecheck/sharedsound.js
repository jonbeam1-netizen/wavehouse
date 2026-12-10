// What song format 4 brought, checked in the real sound (the sound thread, rendered silently into
// memory): one pattern with a drum part and two synth parts in pattern mode and from a block,
// lanes that mean nothing to the sound, the same pattern on two lanes at once (item 73: the top
// lane plays it, once), nothing to play
// (an empty pattern, a pattern that is not in the song), an instrument removed while its part
// plays, and the meter's mode and pattern. The exact note starts and ends of all of this are
// checked without sound in sharedseq.js; here it is what comes out of the instruments.
// Part of tools/engine-check.html (page.js runs it).
import { createSong, createTrack, createPattern } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {import('../../engine/messages.js').TimedEvent} TimedEvent */
/** @typedef {(group: string, name: string, pass: boolean, detail: string) => void} Record */

const G = 'Shared patterns and lanes (sound)';
const RATE = 48000;
/** Samples a step at 120 bpm, and seconds a step. */
const STEP = 6000;
const STEP_S = 0.125;
/** A plain steady tone that starts the same way every time (no random phase). */
const TONE = { 'osc1.pos': 0, 'osc1.random': 0, 'env1.attack': 2, 'env1.release': 60 };
/** A short kick, so every hit shows as a start after silence. */
const KICK = { 'kick.decay': 0.15, 'kit.decay': 0.5 };

/**
 * Applies edits that must all work.
 * @param {Defs} defs
 * @param {Song} song
 * @param {any[]} edits
 * @returns {Song}
 */
function must(defs, song, edits) {
  for (const edit of edits) if (applyEdit(song, edit, defs) === null) throw new Error('edit refused: ' + JSON.stringify(edit).slice(0, 160));
  return song;
}

/**
 * A song with a drum track 'kit' and two synth tracks 'bass' and 'lead' (plain tones), no patterns.
 * @param {Defs} defs
 * @returns {Song}
 */
function trio(defs) {
  const song = createSong(defs);
  const kit = createTrack(defs, 'drums', 'kit', 'Kit', 0);
  Object.assign(kit.params, KICK);
  const bass = createTrack(defs, 'synth', 'bass', 'Bass', 1);
  Object.assign(bass.params, TONE);
  const lead = createTrack(defs, 'synth', 'lead', 'Lead', 2);
  Object.assign(lead.params, TONE);
  return must(defs, song, [{ op: 'trackAdd', track: kit }, { op: 'trackAdd', track: bass }, { op: 'trackAdd', track: lead }]);
}

/**
 * A new empty pattern edit.
 * @param {string} id
 * @param {number} lengthSteps
 * @returns {any}
 */
function pat(id, lengthSteps) {
  return { op: 'patternAdd', pattern: createPattern(id, '', lengthSteps) };
}

/**
 * A note edit; position and length in steps.
 * @param {string} patternId
 * @param {string} trackId
 * @param {string} id
 * @param {number} step
 * @param {number} steps
 * @param {number} pitch
 * @param {Object} [more]
 * @returns {any}
 */
function n(patternId, trackId, id, step, steps, pitch, more) {
  return { op: 'noteAdd', patternId, trackId, note: Object.assign({ id, start: Math.round(step * 24), length: Math.round(steps * 24), pitch, vel: 0.8 }, more || {}) };
}

/**
 * A block (placement) edit.
 * @param {string} id
 * @param {string} patternId
 * @param {number} lane
 * @param {number} startStep
 * @param {number} lengthSteps
 * @param {number} [offsetSteps]
 * @returns {any}
 */
function blk(id, patternId, lane, startStep, lengthSteps, offsetSteps) {
  /** @type {any} */
  const placement = { id, patternId, lane, startStep, lengthSteps };
  if (offsetSteps !== undefined) placement.offsetSteps = offsetSteps;
  return { op: 'placeAdd', placement };
}

/**
 * The notes of the shared pattern 'pa' (8 steps): kicks on steps 0 and 4, a bass key for the first
 * 3 steps and one from step 4 for 2, a lead key on step 1 and one on step 6.
 * @returns {any[]}
 */
function sharedNotes() {
  return [
    pat('pa', 8),
    n('pa', 'kit', 'k1', 0, 0.25, 36), n('pa', 'kit', 'k2', 4, 0.25, 36),
    n('pa', 'bass', 'b1', 0, 3, 40), n('pa', 'bass', 'b2', 4, 2, 43),
    n('pa', 'lead', 'l1', 1, 1, 72), n('pa', 'lead', 'l2', 6, 1.5, 76),
  ];
}

/** @type {TimedEvent} */
const PLAY_SONG = { time: 0, type: 'session', op: { op: 'play', mode: 'song', fromStep: 0 } };
/** @type {TimedEvent} */
const PLAY_PATTERN = { time: 0, type: 'session', op: { op: 'play', mode: 'pattern', fromStep: 0 } };

/**
 * A pick as a timed event.
 * @param {number} time
 * @param {string} patternId
 * @param {number} atStep
 * @returns {TimedEvent}
 */
function pick(time, patternId, atStep) {
  return { time, type: 'session', op: { op: 'pick', patternId, atStep } };
}

/**
 * The biggest sample difference between two renders (both channels), from a time on.
 * @param {AudioBuffer} x
 * @param {AudioBuffer} y
 * @param {number} [from]  seconds
 * @returns {number}
 */
function maxDifference(x, y, from) {
  let m = x.length === y.length ? 0 : Infinity;
  const start = Math.round((from || 0) * RATE);
  for (let ch = 0; ch < 2; ch++) {
    const a = x.getChannelData(ch);
    const b = y.getChannelData(ch);
    for (let i = start; i < Math.min(a.length, b.length); i++) { const d = Math.abs(a[i] - b[i]); if (d > m) m = d; }
  }
  return m;
}

/**
 * RMS of both channels between two times.
 * @param {AudioBuffer} buffer
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
function rmsIn(buffer, from, to) {
  let s = 0;
  let count = 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = buffer.getChannelData(ch);
    const a = Math.round(from * RATE);
    const b = Math.min(d.length, Math.round(to * RATE));
    for (let i = a; i < b; i++) { s += d[i] * d[i]; count++; }
  }
  return Math.sqrt(s / Math.max(1, count));
}

/**
 * The loudest sample of a render.
 * @param {AudioBuffer} buffer
 * @returns {number}
 */
function peakOf(buffer) {
  let m = 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = buffer.getChannelData(ch);
    for (let i = 0; i < d.length; i++) { const a = d[i] > 0 ? d[i] : -d[i]; if (!(a <= m)) m = a; }
  }
  return m;
}

/**
 * The steps (to a hundredth) where sound starts after at least `gap` samples of silence.
 * @param {AudioBuffer} buffer
 * @param {number} gap
 * @returns {number[]}
 */
function onsetSteps(buffer, gap) {
  const d = buffer.getChannelData(0);
  const e = buffer.getChannelData(1);
  /** @type {number[]} */
  const out = [];
  let lastSound = -Infinity;
  for (let i = 0; i < d.length; i++) {
    if (Math.abs(d[i]) > 1e-6 || Math.abs(e[i]) > 1e-6) {
      if (i - lastSound > gap) out.push(Math.round((i / STEP) * 100) / 100);
      lastSound = i;
    }
  }
  return out;
}

/**
 * The loudest level the meters showed for one track over a render.
 * @param {any[]} meters
 * @param {string} trackId
 * @returns {number}
 */
function loudest(meters, trackId) {
  let m = 0;
  for (const meter of meters) if (meter.tracks && meter.tracks[trackId] > m) m = meter.tracks[trackId];
  return m;
}

/**
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {Record} record
 * @returns {Promise<void>}
 */
export async function checkSharedSound(engine, defs, record) {
  /**
   * @param {string} name
   * @param {() => Promise<{ok: boolean, text: string}>} fn
   */
  const check = async (name, fn) => {
    try {
      const r = await fn();
      record(G, name, r.ok, r.text);
    } catch (err) {
      record(G, name, false, 'threw: ' + (err instanceof Error ? err.message : String(err)));
    }
  };
  const twoBars = 16 * STEP_S;

  await check('One pattern with a drum part and two synth parts: every instrument sounds, and a block of it in song mode is the same sound as pattern mode, bit for bit', async () => {
    const a = await engine.renderOfflineDetailed(defs, must(defs, trio(defs), sharedNotes()), [PLAY_PATTERN, pick(0, 'pa', 0)], twoBars);
    const b = await engine.renderOfflineDetailed(defs, must(defs, trio(defs), sharedNotes().concat([blk('b1', 'pa', 4, 0, 16)])), [PLAY_SONG], twoBars);
    const levels = ['kit', 'bass', 'lead'].map((id) => loudest(a.meters, id));
    const levelsB = ['kit', 'bass', 'lead'].map((id) => loudest(b.meters, id));
    const diff = maxDifference(a.buffer, b.buffer);
    const problems = a.problems.concat(b.problems);
    return { ok: diff === 0 && levels.every((x) => x > 0.01) && levelsB.every((x) => x > 0.01) && problems.length === 0,
      text: 'levels kit / bass / lead: ' + levels.map((x) => x.toFixed(3)).join(' / ') + '; pattern mode against the block: biggest difference ' + diff + (problems.length ? '; ' + problems.join('; ') : '') };
  });

  await check('Lanes never change the sound: the same blocks on other lanes render bit for bit the same', async () => {
    /** @param {number[]} lanes */
    const make = (lanes) => must(defs, trio(defs), sharedNotes().concat([
      pat('pb', 4), n('pb', 'kit', 'x', 2, 0.25, 36), n('pb', 'lead', 'y', 0, 2, 79),
      blk('b1', 'pa', lanes[0], 0, 16), blk('b2', 'pb', lanes[1], 2, 10, 1), blk('b3', 'pb', lanes[2], 9, 6),
    ]));
    const base = await engine.renderOffline(defs, make([0, 1, 2]), [PLAY_SONG], twoBars);
    const top = defs.limits.maxLanes - 1;
    const swapped = await engine.renderOffline(defs, make([top, 0, 0]), [PLAY_SONG], twoBars);
    const one = await engine.renderOffline(defs, make([7, 7, 7]), [PLAY_SONG], twoBars);
    const d1 = maxDifference(base, swapped);
    const d2 = maxDifference(base, one);
    return { ok: d1 === 0 && d2 === 0 && peakOf(base) > 0.01, text: 'peak ' + peakOf(base).toFixed(3) + '; on other lanes: biggest difference ' + d1 + '; all on one lane: ' + d2 };
  });

  // Item 73, top plays first: the same pattern over itself plays once, from the highest lane.
  await check('Item 73: the same pattern on two lanes, the second block 2 steps later and longer: the top block plays its stretch, the lower one only where the top one has ended (also the other way round)', async () => {
    const make = (/** @type {number} */ laneA, /** @type {number} */ laneB) => must(defs, trio(defs), [
      pat('pk', 16), n('pk', 'kit', 'k1', 0, 0.25, 36), n('pk', 'kit', 'k2', 8, 0.25, 36),
      blk('b1', 'pk', laneA, 0, 16), blk('b2', 'pk', laneB, 2, 32),
    ]);
    const top = onsetSteps(await engine.renderOffline(defs, make(0, 1), [PLAY_SONG], 36 * STEP_S), 2000);
    const under = onsetSteps(await engine.renderOffline(defs, make(1, 0), [PLAY_SONG], 36 * STEP_S), 2000);
    return { ok: top.join() === '0,8,18,26' && under.join() === '0,2,10,18,26',
      text: 'first block on top: kicks on steps ' + top.join(', ') + ' (want 0, 8, 18, 26); second block on top: ' + under.join(', ') + ' (want 0, 2, 10, 18, 26)' };
  });

  await check('Item 73: the same pattern on two and on three lanes over the very same stretch sounds bit for bit like one block, nothing sticks, and the WAV export is byte for byte the same', async () => {
    const make = (/** @type {number} */ copies) => {
      const edits = [
        pat('pk', 16), n('pk', 'kit', 'k1', 0, 0.25, 36), n('pk', 'kit', 'k2', 8, 0.25, 36),
        n('pk', 'bass', 'b1', 2, 4, 45), n('pk', 'bass', 'b2', 10, 4, 48),
      ];
      for (let c = 0; c < copies; c++) edits.push(blk('b' + c, 'pk', 3 - c, 0, 16));
      return must(defs, trio(defs), edits);
    };
    const once = await engine.renderOfflineDetailed(defs, make(1), [PLAY_SONG], 20 * STEP_S);
    const twice = await engine.renderOfflineDetailed(defs, make(2), [PLAY_SONG], 20 * STEP_S);
    const thrice = await engine.renderOfflineDetailed(defs, make(3), [PLAY_SONG], 20 * STEP_S);
    const d2 = maxDifference(once.buffer, twice.buffer);
    const d3 = maxDifference(once.buffer, thrice.buffer);
    const last = thrice.meters[thrice.meters.length - 1];
    const opts = { tailSeconds: 0.5 };
    const w1 = new Uint8Array(await (await engine.renderWav(defs, make(1), opts)).arrayBuffer());
    const w3 = new Uint8Array(await (await engine.renderWav(defs, make(3), opts)).arrayBuffer());
    let same = w1.length === w3.length;
    for (let i = 0; same && i < w1.length; i++) if (w1[i] !== w3[i]) same = false;
    const ok = d2 === 0 && d3 === 0 && peakOf(once.buffer) > 0.01 && !!last && last.voices === 0 && twice.problems.length === 0 && thrice.problems.length === 0 && same && w1.length > 1000;
    return { ok, text: 'peak ' + peakOf(once.buffer).toFixed(3) + '; two blocks against one: biggest difference ' + d2 + '; three: ' + d3
      + '; voices at the end ' + (last ? last.voices : '?') + '; WAV of three blocks against one: ' + (same ? 'the same ' + w1.length + ' bytes' : 'DIFFERENT') };
  });

  await check('Item 73: two DIFFERENT patterns over the same stretch on two lanes both play (the top lane silences only its own pattern)', async () => {
    const make = (/** @type {boolean} */ both) => must(defs, trio(defs), [
      pat('pk', 16), n('pk', 'kit', 'k1', 0, 0.25, 36), n('pk', 'kit', 'k2', 8, 0.25, 36),
      pat('pq', 16), n('pq', 'kit', 'q1', 4, 0.25, 36), n('pq', 'kit', 'q2', 12, 0.25, 36),
      blk('b1', 'pk', 0, 0, 16),
    ].concat(both ? [blk('b2', 'pq', 1, 0, 16)] : []));
    const one = onsetSteps(await engine.renderOffline(defs, make(false), [PLAY_SONG], 18 * STEP_S), 2000);
    const two = onsetSteps(await engine.renderOffline(defs, make(true), [PLAY_SONG], 18 * STEP_S), 2000);
    return { ok: one.join() === '0,8' && two.join() === '0,4,8,12', text: 'one pattern: kicks on steps ' + one.join(', ') + '; two patterns: ' + two.join(', ') + ' (want 0, 4, 8, 12)' };
  });

  await check('Nothing to play is silence without an error: a pattern that is not in the song, an empty pattern, a block of an empty pattern (and the time still runs)', async () => {
    const song = () => must(defs, trio(defs), sharedNotes().concat([pat('pe', 8), blk('e1', 'pe', 0, 0, 16)]));
    const a = await engine.renderOfflineDetailed(defs, song(), [PLAY_PATTERN, pick(0, 'ghost', 0), pick(0.5, 'pe', 0)], 1);
    const b = await engine.renderOfflineDetailed(defs, song(), [PLAY_SONG], 1);
    const lastA = a.meters[a.meters.length - 1];
    const lastB = b.meters[b.meters.length - 1];
    const early = a.meters.find((m) => m.frames > 0.1 * RATE && m.frames < 0.45 * RATE);
    const ok = peakOf(a.buffer) === 0 && peakOf(b.buffer) === 0 && a.problems.length === 0 && b.problems.length === 0
      && !!lastA && lastA.step > 6 && lastA.voices === 0 && !!lastA.pattern && lastA.pattern.patternId === 'pe' && lastA.pattern.on === true
      && !!early && !!early.pattern && early.pattern.patternId === 'ghost'
      && !!lastB && lastB.step > 6 && lastB.mode === 'song';
    return { ok, text: 'pattern mode: peak ' + peakOf(a.buffer) + ', step at the end ' + (lastA ? lastA.step.toFixed(2) : '?') + ', meter pattern ' + JSON.stringify(lastA ? lastA.pattern : null)
      + '; block of an empty pattern: peak ' + peakOf(b.buffer) + ', step at the end ' + (lastB ? lastB.step.toFixed(2) : '?') + (a.problems.concat(b.problems).length ? '; ' + a.problems.concat(b.problems).join('; ') : '') };
  });

  await check('An instrument removed while its part of the shared pattern plays: its note ends, the others go on as if it had never been there', async () => {
    const notes = () => [
      pat('pa', 8), n('pa', 'kit', 'k1', 0, 0.25, 36), n('pa', 'kit', 'k2', 4, 0.25, 36),
      n('pa', 'bass', 'long', 0, 8, 40), n('pa', 'lead', 'l1', 6, 1, 72),
    ];
    const events = [PLAY_PATTERN, pick(0, 'pa', 0)];
    const cut = await engine.renderOfflineDetailed(defs, must(defs, trio(defs), notes()), events.concat([{ time: 0.3, type: 'edit', edit: { op: 'trackRemove', trackId: 'bass' } }]), 24 * STEP_S);
    // The same song with nothing in the bass part at all.
    const without = await engine.renderOfflineDetailed(defs, must(defs, trio(defs), notes().concat([{ op: 'noteRemove', patternId: 'pa', trackId: 'bass', noteId: 'long' }])), events, 24 * STEP_S);
    const playing = rmsIn(cut.buffer, 0.1, 0.28);
    const quietOnly = rmsIn(without.buffer, 0.1, 0.28);
    // From step 8 on (0.7 s after the removal) only the kit and the lead are left.
    const from = 8 * STEP_S;
    const rest = rmsIn(without.buffer, from, 24 * STEP_S);
    const diff = maxDifference(cut.buffer, without.buffer, from);
    const last = cut.meters[cut.meters.length - 1];
    const ok = playing > quietOnly * 1.5 && rest > 0.005 && diff < rest * 1e-3 && cut.problems.length === 0 && !!last && !('bass' in last.tracks) && loudest(cut.meters.slice(-20), 'kit') > 0.01;
    return { ok, text: 'with the bass note ' + playing.toFixed(4) + ' (without it ' + quietOnly.toFixed(4) + '); from step 8 on the biggest difference from the song without a bass part is ' + diff.toExponential(1)
      + ' (the sound there is ' + rest.toFixed(4) + ')' + (cut.problems.length ? '; ' + cut.problems.join('; ') : '') };
  });

  await check('Chance, repeat, swing shares and a row length in one shared pattern: a second render is the same, bit for bit, in pattern mode and from a block', async () => {
    const make = () => must(defs, trio(defs), [
      pat('pa', 8),
      n('pa', 'kit', 'c', 0, 0.25, 36, { chance: 0.6 }), n('pa', 'kit', 'r', 3, 0.25, 36, { repeat: 3 }), n('pa', 'kit', 'd', 5, 0.25, 36, { chance: 0.5 }),
      n('pa', 'bass', 'c', 1, 1, 40, { chance: 0.6 }), n('pa', 'bass', 'r', 4, 2, 43, { repeat: 2 }),
      n('pa', 'lead', 'a', 0, 0.5, 72), n('pa', 'lead', 'b', 3, 0.5, 76, { chance: 0.4 }),
      { op: 'rowSet', patternId: 'pa', trackId: 'lead', pitch: 72, steps: 3 },
      { op: 'songSet', key: 'swing', value: 0.7 },
      { op: 'trackSet', trackId: 'bass', key: 'swing', value: 0.5 },
      { op: 'trackSet', trackId: 'lead', key: 'swing', value: 0 },
      blk('b1', 'pa', 3, 0, 32),
    ]);
    const s1 = await engine.renderOffline(defs, make(), [PLAY_SONG], 4);
    const s2 = await engine.renderOffline(defs, make(), [PLAY_SONG], 4);
    const p1 = await engine.renderOffline(defs, make(), [PLAY_PATTERN, pick(0, 'pa', 0)], 4);
    const d1 = maxDifference(s1, s2);
    const d2 = maxDifference(s1, p1);
    return { ok: d1 === 0 && d2 === 0 && peakOf(s1) > 0.01, text: 'peak ' + peakOf(s1).toFixed(3) + '; a second render: biggest difference ' + d1 + '; pattern mode against the block: ' + d2 };
  });

  await check('The meter\'s mode and pattern in the sound thread: the song playing, a pattern picked meanwhile, pattern mode, a waiting switch, stop', async () => {
    const song = must(defs, trio(defs), sharedNotes().concat([pat('pb', 8), n('pb', 'kit', 'x', 0, 0.25, 36), blk('b1', 'pa', 0, 0, 64)]));
    /** @type {TimedEvent[]} */
    const events = [
      PLAY_SONG,
      pick(0.5, 'pa', 0),
      { time: 1.0, type: 'session', op: { op: 'play', mode: 'pattern', fromStep: 0 } },
      pick(1.5, 'pb', 32),
      { time: 2.0, type: 'session', op: { op: 'stop' } },
    ];
    const r = await engine.renderOfflineDetailed(defs, song, events, 2.5);
    /** @param {number} from @param {number} to */
    const at = (from, to) => r.meters.find((m) => m.frames > from * RATE && m.frames < to * RATE);
    const m1 = at(0.15, 0.45), m2 = at(0.65, 0.95), m3 = at(1.15, 1.45), m4 = at(1.65, 1.95), m5 = at(2.15, 2.5);
    const show = (/** @type {any} */ m) => (m ? m.mode + (m.playing ? ' playing ' : ' stopped ') + JSON.stringify(m.pattern) : 'no meter');
    const is = (/** @type {any} */ m, /** @type {string} */ id, /** @type {number} */ step, /** @type {boolean} */ on) => !!m && !!m.pattern && m.pattern.patternId === id && m.pattern.atStep === step && m.pattern.on === on;
    const ok = !!m1 && m1.mode === 'song' && m1.playing && m1.pattern === null
      && !!m2 && m2.mode === 'song' && is(m2, 'pa', 0, false)
      && !!m3 && m3.mode === 'pattern' && m3.playing && is(m3, 'pa', 0, true)
      && !!m4 && m4.mode === 'pattern' && is(m4, 'pb', 32, false)
      && !!m5 && m5.playing === false && m5.pattern === null && m5.mode === 'pattern';
    return { ok, text: [m1, m2, m3, m4, m5].map(show).join(' | ') };
  });
}
