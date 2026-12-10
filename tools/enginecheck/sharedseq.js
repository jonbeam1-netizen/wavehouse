// Checks of what song format 4 brought to the sequencer, straight on the Sequencer class (no sound
// is made, so they are exact and cheap): one pattern that holds a part for several instruments,
// blocks on free playlist lanes (two patterns at once, the same pattern over itself: item 73, top
// plays first, lanes that otherwise mean nothing to the sound), empty and missing patterns, a pattern or an instrument removed while it
// plays, and offset / short / long blocks, chance, repeat, swing shares and row lengths inside a
// shared pattern. Also what pattern mode does with ONE picked pattern for every instrument: a pick
// that waits for its step, a late pick that catches up, the same pattern picked again, '' and stop.
// Part of tools/engine-check.html; seqcheck.js runs it (and lends it its runSequencer).
import { createSong, createTrack, createPattern, TICKS_PER_STEP } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { chanceRoll } from '../../engine/seq/sequencer.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {{track: string, sample: number, on: boolean, pitch: number, vel: number}} SeqEvent */
/** @typedef {(defs: Defs, song: Song, steps: any[], blocks: number, rate?: number) => {events: SeqEvent[], seq: any, session: any, held: number}} Runner */

const BLOCK = 128;
/** Samples a step at 120 bpm and 48 kHz. */
const S = 6000;

/**
 * A song with a drum track 'kit' and two synth tracks 'bass' and 'lead', and no patterns yet.
 * @param {Defs} defs
 * @returns {Song}
 */
function trio(defs) {
  const song = createSong(defs);
  must(defs, song, [
    { op: 'trackAdd', track: createTrack(defs, 'drums', 'kit', 'Kit', 0) },
    { op: 'trackAdd', track: createTrack(defs, 'synth', 'bass', 'Bass', 1) },
    { op: 'trackAdd', track: createTrack(defs, 'synth', 'lead', 'Lead', 2) },
  ]);
  return song;
}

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
 * A new empty pattern edit.
 * @param {string} id
 * @param {number} lengthSteps
 * @returns {any}
 */
function pat(id, lengthSteps) {
  return { op: 'patternAdd', pattern: createPattern(id, '', lengthSteps) };
}

/**
 * A note edit: one instrument's note inside a pattern. Positions and lengths are in steps here.
 * @param {string} patternId
 * @param {string} trackId
 * @param {string} id
 * @param {number} step
 * @param {number} steps    how long (drums: any small number)
 * @param {number} pitch
 * @param {Object} [more]   chance, repeat
 * @returns {any}
 */
function n(patternId, trackId, id, step, steps, pitch, more) {
  return { op: 'noteAdd', patternId, trackId, note: Object.assign({ id, start: Math.round(step * TICKS_PER_STEP), length: Math.round(steps * TICKS_PER_STEP), pitch, vel: 0.8 }, more || {}) };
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

const PLAY_SONG = { block: 0, op: { op: 'play', mode: 'song', fromStep: 0 } };
const PLAY_PATTERN = { block: 0, op: { op: 'play', mode: 'pattern', fromStep: 0 } };

/**
 * A pick, as a step for the runner.
 * @param {number} block
 * @param {string} patternId
 * @param {number} atStep
 * @returns {any}
 */
function pickAt(block, patternId, atStep) {
  return { block, op: { op: 'pick', patternId, atStep } };
}

/**
 * The first block that starts at or after this step.
 * @param {number} step
 * @returns {number}
 */
function at(step) {
  return Math.ceil((step * S) / BLOCK);
}

/**
 * How many whole blocks fit before this step (a run this long ends just before the step).
 * @param {number} step
 * @returns {number}
 */
function upTo(step) {
  return Math.floor((step * S) / BLOCK);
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
 * Compares found samples with wanted ones (given in steps): the same count, each within one sample.
 * @param {number[]} found
 * @param {number[]} wantSteps
 * @returns {{ok: boolean, text: string}}
 */
function match(found, wantSteps) {
  let worst = 0;
  let ok = found.length === wantSteps.length;
  for (let i = 0; i < Math.min(found.length, wantSteps.length); i++) worst = Math.max(worst, Math.abs(found[i] - wantSteps[i] * S));
  if (worst > 1.0001) ok = false;
  return { ok, text: found.length + ' of ' + wantSteps.length + (ok ? '' : ' (found at steps ' + found.slice(0, 12).map((x) => (x / S).toFixed(3)).join(', ') + '; want ' + wantSteps.slice(0, 12).join(', ') + ')') };
}

/**
 * Several match results as one.
 * @param {Object<string, {ok: boolean, text: string}>} parts
 * @param {boolean} [extra]       something else that must hold
 * @param {string} [extraText]
 * @returns {{ok: boolean, text: string}}
 */
function all(parts, extra, extraText) {
  let ok = extra === undefined ? true : extra;
  /** @type {string[]} */
  const text = [];
  for (const key of Object.keys(parts)) {
    if (!parts[key].ok) ok = false;
    text.push(key + ': ' + parts[key].text);
  }
  if (extraText) text.push(extraText);
  return { ok, text: text.join('; ') };
}

/**
 * Every event as text, in the order the sequencer gave them: "track:sample:on:pitch:vel".
 * @param {SeqEvent[]} events
 * @returns {string[]}
 */
function textOf(events) {
  return events.map((e) => e.track + ':' + e.sample + ':' + (e.on ? 'on' : 'off') + ':' + e.pitch + ':' + e.vel);
}

/**
 * The song most checks here use: one pattern 'pa' of 8 steps with a part for all three instruments.
 *   kit:  pad 36 on steps 0 and 4, pad 37 on step 2
 *   bass: key 36 from step 0 for 2 steps, key 38 from step 4 for 3 steps
 *   lead: key 72 on step 1 for 1 step, key 74 on step 6 for 1.5 steps
 * @param {Defs} defs
 * @returns {Song}
 */
function shared(defs) {
  return must(defs, trio(defs), [
    pat('pa', 8),
    n('pa', 'kit', 'k1', 0, 0.25, 36), n('pa', 'kit', 'k2', 4, 0.25, 36), n('pa', 'kit', 'k3', 2, 0.25, 37),
    n('pa', 'bass', 'b1', 0, 2, 36), n('pa', 'bass', 'b2', 4, 3, 38),
    n('pa', 'lead', 'l1', 1, 1, 72), n('pa', 'lead', 'l2', 6, 1.5, 74),
  ]);
}

/**
 * What two passes of `shared` must give, from step 0.
 * @param {SeqEvent[]} events
 * @returns {Object<string, {ok: boolean, text: string}>}
 */
function sharedTwoPasses(events) {
  return {
    'kick': match(samplesOf(events, 'kit', true, 36), [0, 4, 8, 12]),
    'snare': match(samplesOf(events, 'kit', true, 37), [2, 10]),
    'bass starts': match(samplesOf(events, 'bass', true), [0, 4, 8, 12]),
    'bass ends': match(samplesOf(events, 'bass', false), [2, 7, 10, 15]),
    'lead starts': match(samplesOf(events, 'lead', true), [1, 6, 9, 14]),
    'lead ends': match(samplesOf(events, 'lead', false), [2, 7.5, 10, 15.5]),
  };
}

/**
 * Runs every check. `record` is page.js's result collector.
 * @param {(group: string, name: string, pass: boolean, detail: string) => void} record
 * @param {Defs} defs
 * @param {Runner} run     seqcheck.js runSequencer
 * @returns {void}
 */
export function checkSharedPatterns(record, defs, run) {
  const g = 'Shared patterns and lanes (song format 4)';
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

  // ---- one pattern, several instruments
  check('Pattern mode: one pattern with a drum part and two synth parts, each instrument plays its own part', () => {
    const r = run(defs, shared(defs), [PLAY_PATTERN, pickAt(0, 'pa', 0)], upTo(15.9));
    const pitches = (/** @type {string} */ t) => [...new Set(r.events.filter((e) => e.track === t).map((e) => e.pitch))].sort().join(' ');
    const own = pitches('kit') === '36 37' && pitches('bass') === '36 38' && pitches('lead') === '72 74';
    return all(sharedTwoPasses(r.events), own && r.held === 0, own ? 'no instrument played another one\'s notes' : 'AN INSTRUMENT PLAYED ANOTHER ONE\'S NOTES');
  });
  check('Song mode: a block of that pattern plays every instrument\'s part, the very same starts and ends as pattern mode', () => {
    const blocks = upTo(15.9);
    const a = run(defs, shared(defs), [PLAY_PATTERN, pickAt(0, 'pa', 0)], blocks);
    const b = run(defs, must(defs, shared(defs), [blk('b1', 'pa', 5, 0, 16)]), [PLAY_SONG], blocks);
    const same = textOf(a.events).join() === textOf(b.events).join();
    return all(sharedTwoPasses(b.events), same && b.held === 0, same ? 'the same ' + b.events.length + ' events as pattern mode' : 'DIFFERENT from pattern mode');
  });
  check('An instrument with no part in the pattern stays silent; a note added to it while playing makes its part and plays', () => {
    const song = must(defs, shared(defs), [{ op: 'noteRemove', patternId: 'pa', trackId: 'lead', noteId: 'l1' }, { op: 'noteRemove', patternId: 'pa', trackId: 'lead', noteId: 'l2' }]);
    const gone = !song.patterns.pa.parts.lead;
    const r = run(defs, song, [PLAY_PATTERN, pickAt(0, 'pa', 0), { block: at(9.3), edit: n('pa', 'lead', 'new', 3, 1, 79) }], upTo(15.9));
    return all({ 'lead starts': match(samplesOf(r.events, 'lead', true), [11]), 'lead ends': match(samplesOf(r.events, 'lead', false), [12]), 'kick': match(samplesOf(r.events, 'kit', true, 36), [0, 4, 8, 12]) },
      gone && r.held === 0, gone ? 'the part was gone before the note came' : 'THE EMPTY PART WAS KEPT');
  });

  // ---- pattern mode: one picked pattern for every instrument
  check('Pattern mode: a pick for a later step waits for it, then every instrument switches on that step (a note held over it ends there)', () => {
    const song = must(defs, shared(defs), [
      n('pa', 'bass', 'over', 6.5, 4, 41),
      pat('pb', 8), n('pb', 'kit', 'x', 1, 0.25, 38), n('pb', 'lead', 'y', 0, 2, 80),
    ]);
    const r = run(defs, song, [PLAY_PATTERN, pickAt(0, 'pa', 0), pickAt(at(2.5), 'pb', 8)], upTo(15.9));
    return all({
      'old kick (until step 8)': match(samplesOf(r.events, 'kit', true, 36), [0, 4]),
      'new drum (from step 8)': match(samplesOf(r.events, 'kit', true, 38), [9]),
      'bass starts': match(samplesOf(r.events, 'bass', true), [0, 4, 6.5]),
      'bass ends (the held note at step 8)': match(samplesOf(r.events, 'bass', false), [2, 7, 8]),
      'old lead': match(samplesOf(r.events, 'lead', true, 72), [1]),
      'new lead': match(samplesOf(r.events, 'lead', true, 80), [8]),
    }, r.held === 0);
  });
  check('Pattern mode: a pick for a step already gone joins in on the beat: a note still ringing starts at once, finished ones do not, the next ones are on time', () => {
    const song = must(defs, trio(defs), [
      pat('pa', 8), n('pa', 'kit', 'k1', 0, 0.25, 36), n('pa', 'kit', 'k2', 4, 0.25, 36),
      n('pa', 'bass', 'long', 0, 6, 36), n('pa', 'lead', 'short', 1, 1, 72), n('pa', 'lead', 'next', 5, 1, 74),
    ]);
    const join = at(2.5);
    const r = run(defs, song, [PLAY_PATTERN, pickAt(join, 'pa', 0)], upTo(7.9));
    const caught = samplesOf(r.events, 'bass', true);
    const okCatch = caught.length === 1 && caught[0] === join * BLOCK;
    return all({
      'kick (the one at step 0 is over)': match(samplesOf(r.events, 'kit', true), [4]),
      'bass ends': match(samplesOf(r.events, 'bass', false), [6]),
      'lead starts (the one at step 1 is over)': match(samplesOf(r.events, 'lead', true), [5]),
    }, okCatch && r.held === 0, 'the ringing bass note started ' + caught.length + ' time(s), at sample ' + caught.join(', ') + ' (the join is at ' + join * BLOCK + ')');
  });
  check('Pattern mode: the same pattern picked again on the same beat grid changes nothing at all', () => {
    const blocks = upTo(23.9);
    const a = run(defs, shared(defs), [PLAY_PATTERN, pickAt(0, 'pa', 0)], blocks);
    const b = run(defs, shared(defs), [PLAY_PATTERN, pickAt(0, 'pa', 0), pickAt(at(8.2), 'pa', 8), pickAt(at(13.7), 'pa', 0)], blocks);
    const same = textOf(a.events).join() === textOf(b.events).join();
    return { ok: same && a.events.length > 30 && b.held === 0, text: a.events.length + ' events, with the picks again ' + (same ? 'the same' : 'DIFFERENT') };
  });
  check('Pattern mode: switching late to another pattern ends the old notes and catches up the new ones, on every instrument', () => {
    const song = must(defs, shared(defs), [
      n('pa', 'bass', 'drone', 0, 8, 30),
      pat('pb', 8), n('pb', 'lead', 'pad', 0, 7, 81), n('pb', 'kit', 'x', 5, 0.25, 39),
    ]);
    const sw = at(9.5);
    const r = run(defs, song, [PLAY_PATTERN, pickAt(0, 'pa', 0), pickAt(sw, 'pb', 8)], upTo(15.9));
    const droneEnds = samplesOf(r.events, 'bass', false, 30);
    const padStarts = samplesOf(r.events, 'lead', true, 81);
    const ok = droneEnds.length === 2 && droneEnds[1] === sw * BLOCK && padStarts.length === 1 && padStarts[0] === sw * BLOCK
      && samplesOf(r.events, 'kit', true, 36).every((x) => x < sw * BLOCK);
    return all({ 'new drum': match(samplesOf(r.events, 'kit', true, 39), [13]), 'old kick': match(samplesOf(r.events, 'kit', true, 36), [0, 4, 8]) }, ok && r.held === 0,
      'the old held note ended at ' + droneEnds.join(', ') + ' and the new held note started at ' + padStarts.join(', ') + ' (the switch is at sample ' + sw * BLOCK + ')');
  });
  check("Pattern mode: '' is silence from its step for every instrument, and stop ends every note", () => {
    const song = must(defs, shared(defs), [n('pa', 'bass', 'drone', 0, 8, 30)]);
    const quiet = run(defs, song, [PLAY_PATTERN, pickAt(0, 'pa', 0), pickAt(at(2.5), '', 4)], upTo(15.9));
    const lastStart = Math.max(...quiet.events.filter((e) => e.on).map((e) => e.sample));
    const droneEnd = samplesOf(quiet.events, 'bass', false, 30);
    // Stopped a little after step 1: the bass drone, the first bass note and the first lead note are sounding.
    const stopAt = at(1.3);
    const stopped = run(defs, must(defs, shared(defs), [n('pa', 'bass', 'drone', 0, 8, 30)]), [PLAY_PATTERN, pickAt(0, 'pa', 0), { block: stopAt, op: { op: 'stop' } }], upTo(15.9));
    const afterStop = stopped.events.filter((e) => e.sample > stopAt * BLOCK).length;
    const endsAtStop = stopped.events.filter((e) => !e.on && e.sample === stopAt * BLOCK).length;
    const ok = lastStart < 4 * S && droneEnd.length === 1 && Math.abs(droneEnd[0] - 4 * S) <= 1 && quiet.held === 0 && quiet.seq.picked() === null
      && afterStop === 0 && endsAtStop === 3 && stopped.held === 0 && stopped.seq.pat === '' && stopped.session.patternId === '';
    return { ok, text: "'' for step 4: the last note start at step " + (lastStart / S).toFixed(2) + ', the held note ended at step ' + droneEnd.map((x) => (x / S).toFixed(2)).join(', ')
      + '; stop: ' + endsAtStop + ' notes ended on the stop, ' + afterStop + ' events after it, the pattern is forgotten: ' + (stopped.seq.pat === '') };
  });

  // ---- nothing to play: silence, no error, no stuck note
  check('An empty pattern in pattern mode: silence, no error, and the time still runs', () => {
    const song = must(defs, shared(defs), [pat('pe', 8)]);
    const r = run(defs, song, [PLAY_PATTERN, pickAt(0, 'pe', 0)], upTo(8));
    const shown = r.seq.picked();
    const ok = r.events.length === 0 && r.held === 0 && Math.abs(r.seq.pos - upTo(8) * BLOCK / S) < 1e-6 && !!shown && shown.patternId === 'pe' && shown.on === true;
    return { ok, text: r.events.length + ' events, position ' + r.seq.pos.toFixed(3) + ' steps, meter pattern ' + JSON.stringify(shown) };
  });
  check('A block of an empty pattern plays nothing and does not disturb the block beside it', () => {
    const alone = run(defs, must(defs, shared(defs), [blk('b1', 'pa', 1, 0, 16)]), [PLAY_SONG], upTo(15.9));
    const beside = run(defs, must(defs, shared(defs), [pat('pe', 8), blk('e1', 'pe', 0, 0, 16), blk('b1', 'pa', 1, 0, 16), blk('e2', 'pe', 2, 4, 4)]), [PLAY_SONG], upTo(15.9));
    const only = run(defs, must(defs, shared(defs), [pat('pe', 8), blk('e1', 'pe', 0, 0, 16)]), [PLAY_SONG], upTo(15.9));
    const same = textOf(alone.events).join() === textOf(beside.events).join();
    return { ok: same && alone.events.length > 20 && only.events.length === 0 && beside.held === 0, text: 'only empty blocks: ' + only.events.length + ' events; with a real block beside them: ' + beside.events.length + ' events, ' + (same ? 'the same as without the empty blocks' : 'DIFFERENT') };
  });
  /** Two patterns: 'px' (a long bass note, a lead note later) and 'py' (kicks on steps 0 and 2 of 8). */
  const twoPatterns = () => must(defs, trio(defs), [
    pat('px', 16), n('px', 'bass', 'long', 0, 6, 36), n('px', 'lead', 'later', 4, 1, 72),
    pat('py', 8), n('py', 'kit', 'k1', 0, 0.25, 36), n('py', 'kit', 'k2', 2, 0.25, 36),
  ]);
  check('A block whose pattern is removed while it plays: its notes end at once, nothing of it comes any more, the other block goes on', () => {
    const song = must(defs, twoPatterns(), [blk('bx', 'px', 0, 0, 16), blk('by', 'py', 1, 0, 16)]);
    const cut = at(3.3);
    const r = run(defs, song, [PLAY_SONG, { block: cut, edit: { op: 'patternRemove', patternId: 'px' } }], upTo(15.9));
    const ends = samplesOf(r.events, 'bass', false);
    const ok = ends.length === 1 && ends[0] === cut * BLOCK && samplesOf(r.events, 'bass', true).length === 1 && samplesOf(r.events, 'lead', true).length === 0 && !song.placements.bx;
    return all({ 'the other block\'s kicks': match(samplesOf(r.events, 'kit', true), [0, 2, 8, 10]) }, ok && r.held === 0, 'the held note ended at sample ' + ends.join(', ') + ' (removed at ' + cut * BLOCK + '), lead notes after it: ' + samplesOf(r.events, 'lead', true).length);
  });
  check('The picked pattern is removed while it plays in pattern mode: its notes end at once, silence after, no error', () => {
    const cut = at(3.3);
    const r = run(defs, twoPatterns(), [PLAY_PATTERN, pickAt(0, 'px', 0), { block: cut, edit: { op: 'patternRemove', patternId: 'px' } }], upTo(20));
    const ends = samplesOf(r.events, 'bass', false);
    const ok = r.events.length === 2 && ends.length === 1 && ends[0] === cut * BLOCK && r.held === 0;
    return { ok, text: r.events.length + ' events (one start, one end), the note ended at sample ' + ends.join(', ') + ' (removed at ' + cut * BLOCK + ')' };
  });
  check('An instrument removed while its part plays: its notes end at once, the other instruments go on (pattern mode and song mode)', () => {
    const cut = at(1.3);
    const edit = { block: cut, edit: { op: 'trackRemove', trackId: 'bass' } };
    const songA = must(defs, shared(defs), []);
    const a = run(defs, songA, [PLAY_PATTERN, pickAt(0, 'pa', 0), edit], upTo(15.9));
    const songB = must(defs, shared(defs), [blk('b1', 'pa', 0, 0, 16)]);
    const b = run(defs, songB, [PLAY_SONG, edit], upTo(15.9));
    /** @param {{events: SeqEvent[], held: number}} r @param {Song} song */
    const look = (r, song) => {
      const ends = samplesOf(r.events, 'bass', false);
      const ok = samplesOf(r.events, 'bass', true).length === 1 && ends.length === 1 && ends[0] === cut * BLOCK && r.held === 0 && !song.patterns.pa.parts.bass && !!song.patterns.pa.parts.kit;
      return all({ 'kick': match(samplesOf(r.events, 'kit', true, 36), [0, 4, 8, 12]), 'lead starts': match(samplesOf(r.events, 'lead', true), [1, 6, 9, 14]), 'lead ends': match(samplesOf(r.events, 'lead', false), [2, 7.5, 10, 15.5]) },
        ok, 'bass ended at sample ' + ends.join(', ') + ' (removed at ' + cut * BLOCK + ')');
    };
    const pa = look(a, songA);
    const sa = look(b, songB);
    return { ok: pa.ok && sa.ok, text: 'pattern mode: ' + pa.text + ' | song mode: ' + sa.text };
  });
  check('A pattern picked that is not in the song: silence, no error; a real pattern picked after it starts on its step', () => {
    const r = run(defs, shared(defs), [PLAY_PATTERN, pickAt(0, 'ghost', 0), pickAt(at(4.2), 'pa', 8)], upTo(15.9));
    const before = r.events.filter((e) => e.sample < 8 * S - 1).length;
    const ghost = run(defs, shared(defs), [PLAY_PATTERN, pickAt(0, 'ghost', 0)], upTo(8));
    return all({ 'kick': match(samplesOf(r.events, 'kit', true, 36), [8, 12]), 'bass starts': match(samplesOf(r.events, 'bass', true), [8, 12]) },
      before === 0 && ghost.events.length === 0 && ghost.held === 0, before + ' events before step 8; a missing pattern alone: ' + ghost.events.length + ' events');
  });

  // ---- lanes
  check('Two different patterns at the same time on different lanes both play (also when both hold a part of the same instrument)', () => {
    const song = must(defs, twoPatterns(), [
      pat('pz', 4), n('pz', 'kit', 'z', 1, 0.25, 38), n('pz', 'bass', 'zb', 2, 1, 50),
      blk('bx', 'px', 0, 0, 16), blk('by', 'py', 9, 0, 16), blk('bz', 'pz', 30, 0, 8),
    ]);
    const r = run(defs, song, [PLAY_SONG], upTo(15.9));
    return all({
      'kicks of one pattern': match(samplesOf(r.events, 'kit', true, 36), [0, 2, 8, 10]),
      'drum of the other': match(samplesOf(r.events, 'kit', true, 38), [1, 5]),
      'bass of the first': match(samplesOf(r.events, 'bass', true, 36), [0]),
      'bass of the third': match(samplesOf(r.events, 'bass', true, 50), [2, 6]),
      'lead': match(samplesOf(r.events, 'lead', true), [4]),
    }, r.held === 0);
  });
  // Item 73, top plays first.
  check('Item 73: the SAME pattern on two and on three lanes over the same stretch: every note is started once, exactly as one block alone', () => {
    const once = run(defs, must(defs, shared(defs), [blk('b1', 'pa', 0, 0, 16)]), [PLAY_SONG], upTo(17));
    const twice = run(defs, must(defs, shared(defs), [blk('b1', 'pa', 0, 0, 16), blk('b2', 'pa', 1, 0, 16)]), [PLAY_SONG], upTo(17));
    const thrice = run(defs, must(defs, shared(defs), [blk('b3', 'pa', 5, 0, 16), blk('b1', 'pa', 2, 0, 16), blk('b2', 'pa', 9, 0, 16)]), [PLAY_SONG], upTo(17));
    const want = textOf(once.events).join();
    const ok = textOf(twice.events).join() === want && textOf(thrice.events).join() === want && once.events.length > 20 && twice.held === 0 && thrice.held === 0;
    return { ok, text: 'one block: ' + once.events.length + ' events, two: ' + twice.events.length + ', three: ' + thrice.events.length + (ok ? ', each the very same events' : ', NOT the same') };
  });
  check('Item 73: the same pattern on two lanes, the second block 3 steps later and longer: the top block plays all of its stretch, the lower one only after it, lined up to its own start; a held note of the lower block is cut where the top block begins', () => {
    const first = run(defs, must(defs, shared(defs), [blk('b1', 'pa', 0, 0, 16)]), [PLAY_SONG], upTo(30));
    const both = run(defs, must(defs, shared(defs), [blk('b1', 'pa', 0, 0, 16), blk('b2', 'pa', 1, 3, 24)]), [PLAY_SONG], upTo(30));
    const oneLane = run(defs, must(defs, shared(defs), [blk('b1', 'pa', 4, 0, 16), blk('b2', 'pa', 4, 3, 24)]), [PLAY_SONG], upTo(30));
    // The other way round: the later block on top; the first plays only steps 0 to 3, and its bass
    // key from step 0 (2 steps) ends by itself, before the top block starts.
    const under = run(defs, must(defs, shared(defs), [blk('b1', 'pa', 1, 0, 16), blk('b2', 'pa', 0, 3, 24)]), [PLAY_SONG], upTo(30));
    // A long note of the lower block is cut where the top block begins: the lower block from step 0,
    // the top one from step 1; the bass key on step 0 (2 steps) ends at step 1.
    const cut = run(defs, must(defs, shared(defs), [blk('b1', 'pa', 1, 0, 16), blk('b2', 'pa', 0, 1, 15)]), [PLAY_SONG], upTo(18));
    const firstText = textOf(first.events);
    const bothText = textOf(both.events);
    return all({
      'kicks, first on top': match(samplesOf(both.events, 'kit', true, 36), [0, 4, 8, 12, 19, 23]),
      'kicks, second on top': match(samplesOf(under.events, 'kit', true, 36), [0, 3, 7, 11, 15, 19, 23]),
      'bass ends, lower block cut': match(samplesOf(cut.events, 'bass', false, 36).slice(0, 1), [1]),
    }, firstText.every((t) => bothText.includes(t)) && textOf(oneLane.events).join() === bothText.join() && both.held === 0 && under.held === 0 && cut.held === 0,
    'both on one lane (the earlier start wins) ' + (textOf(oneLane.events).join() === bothText.join() ? 'the same' : 'DIFFERENT'));
  });
  check('Item 73: three blocks of one pattern, partly over each other on lanes 0, 1 and 2: each stretch plays from the highest block there, never twice', () => {
    // Lane 0 from step 8 for 8; lane 1 from step 0 for 12; lane 2 from step 4 for 20. Pattern pa is 8 steps, kick on 0 and 4.
    const r = run(defs, must(defs, shared(defs), [blk('t0', 'pa', 0, 8, 8), blk('t1', 'pa', 1, 0, 12), blk('t2', 'pa', 2, 4, 20)]), [PLAY_SONG], upTo(26));
    // Lane 1 plays 0..8 (kicks 0, 4), lane 0 plays 8..16 (kicks 8, 12), lane 2 plays 16..24 lined up to step 4 (kicks 16, 20).
    return all({ 'kicks': match(samplesOf(r.events, 'kit', true, 36), [0, 4, 8, 12, 16, 20]) }, r.held === 0);
  });
  check('Lanes never change what plays as long as blocks of one pattern keep their order from the top (item 73): the same blocks on other lanes give the very same events', () => {
    /** @param {number[]} lanes */
    const make = (lanes) => must(defs, twoPatterns(), [
      pat('pz', 4), n('pz', 'kit', 'z', 1, 0.25, 38, { chance: 0.6 }), n('pz', 'bass', 'zb', 2, 1, 50, { repeat: 2 }),
      { op: 'songSet', key: 'swing', value: 0.6 },
      blk('bx', 'px', lanes[0], 0, 16), blk('by', 'py', lanes[1], 2, 12, 3), blk('bz', 'pz', lanes[2], 1, 14), blk('bz2', 'pz', lanes[3], 6, 5, 1),
    ]);
    const base = textOf(run(defs, make([0, 1, 2, 3]), [PLAY_SONG], upTo(17)).events).join();
    const top = defs.limits.maxLanes - 1;
    const others = [[3, 2, 0, 1], [0, 0, 0, 0], [top, 7, 12, top]].map((lanes) => textOf(run(defs, make(lanes), [PLAY_SONG], upTo(17)).events).join());
    // Moving a block to another lane while it plays changes nothing either.
    const moved = textOf(run(defs, make([0, 1, 2, 3]), [PLAY_SONG, { block: at(4.4), edit: { op: 'placeSet', placementId: 'bx', changes: { lane: 20 } } }, { block: at(7.1), edit: { op: 'placeSet', placementId: 'bz', changes: { lane: 0 } } }], upTo(17)).events).join();
    const ok = others.every((t) => t === base) && moved === base && base.split(',').length > 20;
    return { ok, text: base.split(',').length + ' events; lanes swapped, all on one lane, on the last lane: ' + others.map((t) => (t === base ? 'the same' : 'DIFFERENT')).join(', ') + '; a block moved to another lane while playing: ' + (moved === base ? 'the same' : 'DIFFERENT') };
  });

  // ---- offset, short and long blocks with two instruments in the pattern
  /** An 8-step pattern: kit pads on steps 0 (36), 2 (37) and 6 (38); bass keys on step 1 (40, 1 step) and step 5 (43, 2 steps). */
  const duo = () => must(defs, trio(defs), [
    pat('pa', 8), n('pa', 'kit', 'a', 0, 0.25, 36), n('pa', 'kit', 'b', 2, 0.25, 37), n('pa', 'kit', 'c', 6, 0.25, 38),
    n('pa', 'bass', 'd', 1, 1, 40), n('pa', 'bass', 'e', 5, 2, 43),
  ]);
  check('A block with an offset (12 steps from step 16, starting 5 steps into an 8-step pattern): both instruments start part way in and wrap round together', () => {
    const r = run(defs, must(defs, duo(), [blk('b1', 'pa', 2, 16, 12, 5)]), [PLAY_SONG], upTo(31));
    return all({
      'pad on step 0': match(samplesOf(r.events, 'kit', true, 36), [19, 27]),
      'pad on step 2': match(samplesOf(r.events, 'kit', true, 37), [21]),
      'pad on step 6': match(samplesOf(r.events, 'kit', true, 38), [17, 25]),
      'bass key on step 1': match(samplesOf(r.events, 'bass', true, 40), [20]),
      'bass key on step 5 (right on the block\'s start)': match(samplesOf(r.events, 'bass', true, 43), [16, 24]),
      'bass ends': match(samplesOf(r.events, 'bass', false), [18, 21, 26]),
    }, r.held === 0);
  });
  check('A block shorter than its pattern (6 steps of 8): both instruments play only that part, and the held bass note ends with the block', () => {
    const r = run(defs, must(defs, duo(), [blk('b1', 'pa', 0, 0, 6)]), [PLAY_SONG], upTo(20));
    return all({
      'drums': match(samplesOf(r.events, 'kit', true), [0, 2]),
      'bass starts': match(samplesOf(r.events, 'bass', true), [1, 5]),
      'bass ends (the second at the block\'s end, step 6)': match(samplesOf(r.events, 'bass', false), [2, 6]),
    }, r.held === 0);
  });
  check('A block longer than its pattern (20 steps of an 8-step pattern, from step 2): the pattern repeats for both instruments and the last pass is cut at the block\'s end', () => {
    const r = run(defs, must(defs, duo(), [blk('b1', 'pa', 0, 2, 20)]), [PLAY_SONG], upTo(30));
    return all({
      'pad on step 0': match(samplesOf(r.events, 'kit', true, 36), [2, 10, 18]),
      'pad on step 2': match(samplesOf(r.events, 'kit', true, 37), [4, 12, 20]),
      'pad on step 6': match(samplesOf(r.events, 'kit', true, 38), [8, 16]),
      'bass starts': match(samplesOf(r.events, 'bass', true), [3, 7, 11, 15, 19]),
      'bass ends': match(samplesOf(r.events, 'bass', false), [4, 9, 12, 17, 20]),
    }, r.held === 0);
  });

  // ---- chance, repeat, swing and row lengths inside a shared pattern
  check('Chance inside a shared pattern: each instrument\'s hits are the ones chanceRoll(note id, tick) gives, the same on a second run and in pattern mode', () => {
    // One step long. The kit and the bass have a note with the SAME id (ids only differ inside a part).
    const make = () => must(defs, trio(defs), [
      pat('pa', 1), n('pa', 'kit', 'c', 0, 0.25, 36, { chance: 0.5 }), n('pa', 'bass', 'c', 0, 0.5, 40, { chance: 0.5 }), n('pa', 'lead', 'other', 0, 0.5, 72, { chance: 0.3 }),
      blk('b1', 'pa', 0, 0, 64),
    ]);
    /** @param {string} id @param {number} chance */
    const want = (id, chance) => { const out = []; for (let s = 0; s < 64; s++) if (chanceRoll(id, s * TICKS_PER_STEP) < chance) out.push(s); return out; };
    const a = run(defs, make(), [PLAY_SONG], upTo(63.9));
    const b = run(defs, make(), [PLAY_SONG], upTo(63.9));
    const p = run(defs, make(), [PLAY_PATTERN, pickAt(0, 'pa', 0)], upTo(63.9));
    const again = textOf(a.events).join() === textOf(b.events).join() && textOf(a.events).join() === textOf(p.events).join();
    const wc = want('c', 0.5);
    const wo = want('other', 0.3);
    return all({ 'kit': match(samplesOf(a.events, 'kit', true), wc), 'bass (same note id, so the same rolls)': match(samplesOf(a.events, 'bass', true), wc), 'lead': match(samplesOf(a.events, 'lead', true), wo) },
      again && wc.length > 16 && wc.length < 48 && wo.length > 6 && wc.join() !== wo.join() && a.held === 0, 'a second run and pattern mode ' + (again ? 'the same' : 'DIFFERENT'));
  });
  check('Repeat inside a shared pattern: a drum roll of 3 and a synth roll of 2 in one pattern, each on its own instrument', () => {
    const song = must(defs, trio(defs), [
      pat('pa', 8), n('pa', 'kit', 'r', 0, 0.25, 36, { repeat: 3 }), n('pa', 'kit', 'p', 4, 0.25, 37),
      n('pa', 'bass', 'r', 2, 2, 40, { repeat: 2 }), n('pa', 'lead', 'p', 2, 1, 72),
      blk('b1', 'pa', 0, 0, 8),
    ]);
    const r = run(defs, song, [PLAY_SONG], upTo(12));
    return all({
      'drum roll': match(samplesOf(r.events, 'kit', true, 36), [0, 1 / 3, 2 / 3]),
      'plain drum': match(samplesOf(r.events, 'kit', true, 37), [4]),
      'bass roll starts': match(samplesOf(r.events, 'bass', true), [2, 2.5]),
      'bass roll ends': match(samplesOf(r.events, 'bass', false), [2.5, 4]),
      'lead (no roll)': match(samplesOf(r.events, 'lead', true), [2]),
    }, r.held === 0);
  });
  check('Swing inside a shared pattern: song amount 0.8, shares 1 / 0.5 / 0 on three instruments of ONE pattern, each lands on its own place (pattern mode and song mode)', () => {
    const make = () => must(defs, trio(defs), [
      pat('pa', 4),
      n('pa', 'kit', 'a', 1, 0.25, 36), n('pa', 'kit', 'b', 3, 0.25, 36), n('pa', 'kit', 'c', 2, 0.25, 37),
      n('pa', 'bass', 'a', 1, 0.5, 40), n('pa', 'bass', 'b', 3, 0.5, 40),
      n('pa', 'lead', 'a', 1, 0.5, 72),
      { op: 'songSet', key: 'swing', value: 0.8 },
      { op: 'trackSet', trackId: 'bass', key: 'swing', value: 0.5 },
      { op: 'trackSet', trackId: 'lead', key: 'swing', value: 0 },
      blk('b1', 'pa', 0, 0, 4),
    ]);
    /** @param {SeqEvent[]} events */
    const look = (events) => all({
      'share 1': match(samplesOf(events, 'kit', true, 36), [1 + 0.8 * late, 3 + 0.8 * late]),
      'on the beat': match(samplesOf(events, 'kit', true, 37), [2]),
      'share 0.5': match(samplesOf(events, 'bass', true), [1 + 0.4 * late, 3 + 0.4 * late]),
      'share 0': match(samplesOf(events, 'lead', true), [1]),
    });
    const s = look(run(defs, make(), [PLAY_SONG], upTo(3.95)).events);
    const p = look(run(defs, make(), [PLAY_PATTERN, pickAt(0, 'pa', 0)], upTo(3.95)).events);
    return { ok: s.ok && p.ok && late > 0.01, text: 'song mode: ' + s.text + ' | pattern mode: ' + p.text };
  });
  check('Row lengths inside a shared pattern: a row length set for one instrument\'s row does not touch the same row number of another instrument', () => {
    // All three have a note of pitch 36 on step 0 of an 8-step pattern. The kit's row loops every 3 steps, the lead's every 2, the bass has none.
    const song = must(defs, trio(defs), [
      pat('pa', 8), n('pa', 'kit', 'a', 0, 0.25, 36), n('pa', 'bass', 'a', 0, 1, 36), n('pa', 'lead', 'a', 0, 1, 36),
      { op: 'rowSet', patternId: 'pa', trackId: 'kit', pitch: 36, steps: 3 },
      { op: 'rowSet', patternId: 'pa', trackId: 'lead', pitch: 36, steps: 2 },
      blk('b1', 'pa', 0, 0, 16),
    ]);
    const r = run(defs, song, [PLAY_SONG], upTo(15.9));
    const p = run(defs, song, [PLAY_PATTERN, pickAt(0, 'pa', 0)], upTo(15.9));
    const same = textOf(r.events).join() === textOf(p.events).join();
    return all({
      'kit (every 3 steps, starting again with the pattern)': match(samplesOf(r.events, 'kit', true), [0, 3, 6, 8, 11, 14]),
      'bass (no row length: with the pattern)': match(samplesOf(r.events, 'bass', true), [0, 8]),
      'lead (every 2 steps)': match(samplesOf(r.events, 'lead', true), [0, 2, 4, 6, 8, 10, 12, 14]),
    }, same && r.held === 0, 'pattern mode ' + (same ? 'the same' : 'DIFFERENT'));
  });

  // ---- what the meter is told
  check('The meter\'s mode and pattern: none, waiting (on: false), sounding (on: true), a waiting switch, \'\' and stop, and a pick kept while the song plays', () => {
    /** @param {any[]} steps @param {number} step */
    const shownAt = (steps, step) => { const r = run(defs, shared(defs), steps, upTo(step)); return { mode: r.seq.mode, playing: r.seq.playing, pattern: r.seq.picked() }; };
    const text = (/** @type {any} */ x) => JSON.stringify(x.pattern);
    const base = [PLAY_PATTERN, pickAt(at(0.5), 'pa', 4)];
    const none = shownAt([PLAY_PATTERN], 2);
    const waiting = shownAt(base, 3);
    const sounding = shownAt(base, 6);
    const next = shownAt(base.concat([pickAt(at(6.5), 'pa', 13)]), 9);
    const after = shownAt(base.concat([pickAt(at(6.5), 'pa', 13)]), 15);
    const silent = shownAt(base.concat([pickAt(at(6.5), '', 0)]), 9);
    const stopped = shownAt(base.concat([{ block: at(6.5), op: { op: 'stop' } }]), 9);
    const inSong = shownAt([PLAY_SONG, pickAt(at(1), 'pa', 0)], 6);
    const is = (/** @type {any} */ x, /** @type {string} */ id, /** @type {number} */ step, /** @type {boolean} */ on) => !!x.pattern && x.pattern.patternId === id && x.pattern.atStep === step && x.pattern.on === on;
    const ok = none.pattern === null && none.mode === 'pattern' && none.playing
      && is(waiting, 'pa', 4, false) && is(sounding, 'pa', 4, true) && sounding.mode === 'pattern'
      && is(next, 'pa', 13, false) && is(after, 'pa', 13, true)
      && silent.pattern === null && stopped.pattern === null && stopped.playing === false
      && inSong.mode === 'song' && is(inSong, 'pa', 0, false);
    return { ok, text: 'none ' + text(none) + ', waiting ' + text(waiting) + ', sounding ' + text(sounding) + ', a waiting switch ' + text(next) + ', after it ' + text(after)
      + ", '' " + text(silent) + ', stop ' + text(stopped) + ', picked while the song plays: mode ' + inSong.mode + ' ' + text(inSong) };
  });
}
