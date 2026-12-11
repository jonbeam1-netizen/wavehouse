// Checks of batch 4 (item 17 E, song format 14): a muted playlist lane. Part of tools/engine-check.html
// (group "lanes"; ?only=lanes runs it alone). Every render is offline and never reaches the speakers.
// The song is tools/oldsongs/song13.json opened the way the game opens it (converted to format 14):
// five instruments on lanes 0 to 4, automation clips on lanes 5 to 7, and two blocks of patterns that
// also lie on higher lanes (lane 8: the bass's pattern under lane 1's; lane 9: the kit's under lane 0's).
//   - A muted lane sounds exactly like the same song with that lane's blocks taken away (bit for bit):
//     patterns, automation clips, and the top-plays-first rule of item 73 (a muted top lane counts as
//     not there, so the block of the same pattern under it plays that stretch).
//   - The WAV export follows the mute the same way (byte for byte).
//   - Every lane muted is silence; an empty lane muted changes nothing.
//   - Muting while the song plays (a laneSet arriving in the sound thread) changes nothing before it
//     and stops the lane's blocks after it.
// The recorded sound of song13.json before format 14 (group "convert", f13-lanes) proves that a song
// with no lane muted sounds as before.
// Song format 15 (FL's mute tool), group "Block mute" in the same run: a muted block sounds exactly like
// the song without it (bit for bit; a pattern's block, with item 73's rule, and an automation clip's
// block), a block muted while the song plays changes nothing before the edit, and the WAV export leaves
// muted blocks out byte for byte, its length too (the song's end is the last block that plays). The
// recorded sound of song14.json before format 15 (group "convert", f14-blocks) proves that a converted
// song (every block muted: false) sounds as before.

import { openAnySong } from '../../song/validate.js';
import { applyEdit } from '../../song/edits.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {(group: string, name: string, ok: boolean, detail: string) => void} Record */

const G = 'Lane mute (batch 4)';
const GB = 'Block mute (song format 15)';
const SECONDS = 9;
const STOP_AT = 8.5;

/**
 * Largest difference between two renders, both channels (Infinity when their lengths differ).
 * @param {AudioBuffer} x
 * @param {AudioBuffer} y
 * @param {number} [from]   first frame looked at
 * @param {number} [to]     last frame (not included)
 * @returns {number}
 */
function maxDiff(x, y, from, to) {
  if (x.length !== y.length || x.numberOfChannels !== y.numberOfChannels) return Infinity;
  const a0 = from || 0;
  const b0 = Math.min(x.length, to === undefined ? x.length : to);
  let worst = 0;
  for (let ch = 0; ch < x.numberOfChannels; ch++) {
    const a = x.getChannelData(ch);
    const b = y.getChannelData(ch);
    for (let i = a0; i < b0; i++) {
      const d = Math.abs(a[i] - b[i]);
      if (d > worst) worst = d;
    }
  }
  return worst;
}

/**
 * Peak of a render, both channels.
 * @param {AudioBuffer} x
 * @returns {number}
 */
function peak(x) {
  let p = 0;
  for (let ch = 0; ch < x.numberOfChannels; ch++) {
    const a = x.getChannelData(ch);
    for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > p) p = v; }
  }
  return p;
}

/**
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {Record} record
 * @param {(text: string) => void} say
 * @returns {Promise<void>}
 */
export async function checkLanes(engine, defs, record, say) {
  const res = await fetch(new URL('../oldsongs/song13.json', import.meta.url), { cache: 'no-store' });
  if (!res.ok) { record(G, 'tools/oldsongs/song13.json can be read', false, 'HTTP ' + res.status); return; }
  const raw = await res.json();
  /** @returns {any} the song, converted to today's format (a fresh copy each time) */
  const fresh = () => openAnySong(JSON.parse(JSON.stringify(raw)), defs).song;
  const base = fresh();
  if (!base) { record(G, 'song13.json opens', false, 'refused'); return; }
  /**
   * @param {any} s
   * @param {any[]} edits
   * @returns {any}
   */
  const edit = (s, edits) => {
    for (const e of edits) if (applyEdit(s, e, defs) === null) throw new Error('refused ' + JSON.stringify(e));
    return s;
  };
  /** @param {number[]} lanes @returns {any} the song with these lanes muted */
  const muted = (lanes) => edit(fresh(), lanes.map((lane) => ({ op: 'laneSet', lane, key: 'muted', value: true })));
  /** @param {number[]} lanes @returns {any} the song with these lanes' blocks taken away */
  const without = (lanes) => {
    const s = fresh();
    return edit(s, Object.keys(s.placements).filter((id) => lanes.includes(s.placements[id].lane)).map((id) => ({ op: 'placeRemove', placementId: id })));
  };
  const play = [
    { time: 0, type: 'session', op: { op: 'play', mode: 'song', fromStep: 0 } },
    { time: STOP_AT, type: 'session', op: { op: 'stop' } },
  ];
  /**
   * @param {any} s
   * @param {any[]} [more]  timed events on top of play and stop
   * @returns {Promise<AudioBuffer>}
   */
  const render = async (s, more) => {
    const r = await engine.renderOfflineDetailed(defs, s, play.concat(more || []).sort((a, b) => a.time - b.time), SECONDS);
    if (r.problems.length) throw new Error('problems: ' + r.problems.join('; '));
    return r.buffer;
  };
  const lanesOf = (/** @type {string[]} */ ids) => ids.map((id) => base.placements[id] ? base.placements[id].lane : -1).join(',');
  record(G, 'The song: the bass\'s pattern on lane 1 with the same pattern under it on lane 8 (item 73), automation on lane 7, nothing muted',
    lanesOf(['c1', 'c2', 'o1', 'au3b', 'au4b']) === '1,1,8,7,7' && base.placements.c2.patternId === base.placements.o1.patternId && JSON.stringify(base.lanes) === '{}',
    'lanes ' + lanesOf(['c1', 'c2', 'o1', 'au3b', 'au4b']) + ', song.lanes ' + JSON.stringify(base.lanes));

  try {
    say('Lane mute: the song as it is…');
    const all = await render(base);
    say('Lane mute: lane 1 muted, and taken away…');
    const m1 = await render(muted([1]));
    const w1 = await render(without([1]));
    const d1 = maxDiff(m1, w1);
    // Lane 8's block plays the stretch lane 1's block of the same pattern played (steps 24 to 32):
    // the song with lane 8 taken away as well must differ there.
    const w18 = await render(without([1, 8]));
    const d18 = maxDiff(m1, w18);
    record(G, 'A muted lane sounds exactly like the song without its blocks, and a block of the same pattern lower down plays where the muted top block was (item 73: a muted top lane counts as not there)',
      d1 === 0 && maxDiff(all, m1) > 0.01 && d18 > 0.01 && peak(m1) > 0.05,
      'muted vs taken away: ' + (d1 === 0 ? 'bit for bit' : 'differs by ' + d1.toExponential(2)) + '; vs the song as it is: ' + maxDiff(all, m1).toFixed(3) +
      '; vs lane 8 also taken away: ' + d18.toFixed(3) + ' (lane 8 is heard); peak ' + peak(m1).toFixed(3));

    say('Lane mute: the lower lane muted…');
    const m8 = await render(muted([8]));
    const w8 = await render(without([8]));
    record(G, 'Muting the lower block\'s lane changes nothing where the top block plays and silences the rest of it, exactly like taking it away',
      maxDiff(m8, w8) === 0 && maxDiff(all, m8) > 0.001, 'muted vs taken away: ' + (maxDiff(m8, w8) === 0 ? 'bit for bit' : maxDiff(m8, w8).toExponential(2)) + '; vs the song as it is: ' + maxDiff(all, m8).toFixed(4));

    say('Lane mute: automation on a muted lane…');
    const m7 = await render(muted([7]));
    const w7 = await render(without([7]));
    record(G, 'Automation clips on a muted lane move nothing, exactly like taking their blocks away',
      maxDiff(m7, w7) === 0 && maxDiff(all, m7) > 0.001, 'muted vs taken away: ' + (maxDiff(m7, w7) === 0 ? 'bit for bit' : maxDiff(m7, w7).toExponential(2)) + '; vs the song as it is: ' + maxDiff(all, m7).toFixed(4));

    say('Lane mute: an empty lane, and every lane…');
    const empty = await render(muted([20]));
    const lanesUsed = [...new Set(Object.values(base.placements).map((/** @type {any} */ p) => p.lane))];
    const none = await render(muted(lanesUsed));
    record(G, 'Muting an empty lane changes nothing; muting every lane with blocks is silence',
      maxDiff(all, empty) === 0 && peak(none) === 0, 'empty lane muted: ' + (maxDiff(all, empty) === 0 ? 'bit for bit' : maxDiff(all, empty).toExponential(2)) + '; every lane muted (' + lanesUsed.join(',') + '): peak ' + peak(none));

    say('Lane mute: muting while it plays…');
    const at = 3;
    const live = await render(base, [
      { time: at, type: 'edit', edit: { op: 'laneSet', lane: 1, key: 'muted', value: true } },
      { time: 6, type: 'edit', edit: { op: 'laneSet', lane: 1, key: 'muted', value: false } },
    ]);
    const cut = Math.floor((at - 0.01) * 48000);
    const before = maxDiff(all, live, 0, cut);
    const after = maxDiff(all, live, cut);
    record(G, 'A lane muted while the song plays (the edit reaches the sound thread) changes nothing before it and quiets the lane after it; unmuted again, it plays on',
      before === 0 && after > 0.01, 'before the edit: ' + (before === 0 ? 'bit for bit' : before.toExponential(2)) + '; after: differs by ' + after.toFixed(3));

    say('Lane mute: the WAV export…');
    const wavM = new Uint8Array(await (await engine.renderWav(defs, muted([1, 7]), { tailSeconds: 1 })).arrayBuffer());
    const wavW = new Uint8Array(await (await engine.renderWav(defs, without([1, 7]), { tailSeconds: 1 })).arrayBuffer());
    const wavA = new Uint8Array(await (await engine.renderWav(defs, fresh(), { tailSeconds: 1 })).arrayBuffer());
    let same = wavM.length === wavW.length;
    for (let i = 0; same && i < wavM.length; i++) if (wavM[i] !== wavW[i]) same = false;
    let differs = wavM.length !== wavA.length;
    for (let i = 0; !differs && i < wavM.length; i++) if (wavM[i] !== wavA[i]) differs = true;
    record(G, 'The WAV export leaves out a muted lane\'s blocks (patterns and automation): byte for byte the WAV of the song without them',
      same && differs && wavM.length > 44, wavM.length + ' bytes; muted vs taken away: ' + (same ? 'the same' : 'DIFFERENT') + '; vs nothing muted: ' + (differs ? 'differs' : 'THE SAME'));
  } catch (err) {
    record(G, 'Lane mute renders', false, String(err && /** @type {any} */ (err).message || err));
  }

  // ---- song format 15: muted blocks ----
  /** @param {string[]} ids @returns {any} the song with these blocks muted */
  const mutedBlocks = (ids) => edit(fresh(), ids.map((id) => ({ op: 'placeSet', placementId: id, changes: { muted: true } })));
  /** @param {string[]} ids @returns {any} the song with these blocks taken away */
  const withoutBlocks = (ids) => edit(fresh(), ids.map((id) => ({ op: 'placeRemove', placementId: id })));
  try {
    say('Block mute: the bass\'s blocks on lane 1…');
    const all = await render(base);
    const lane1 = Object.keys(base.placements).filter((id) => base.placements[id].lane === 1);
    const mb = await render(mutedBlocks(lane1));
    const wb = await render(withoutBlocks(lane1));
    const wbo = await render(withoutBlocks(lane1.concat(['o1'])));
    record(GB, 'Muted blocks sound exactly like the song without them, and a block of the same pattern lower down plays where a muted top block was (item 73: a muted block counts as not there)',
      maxDiff(mb, wb) === 0 && maxDiff(all, mb) > 0.01 && maxDiff(mb, wbo) > 0.01,
      'muted vs taken away: ' + (maxDiff(mb, wb) === 0 ? 'bit for bit' : maxDiff(mb, wb).toExponential(2)) + '; vs the song as it is: ' + maxDiff(all, mb).toFixed(3) + '; vs lane 8\'s block also taken away: ' + maxDiff(mb, wbo).toFixed(3));

    say('Block mute: an automation block…');
    const autoIds = Object.keys(base.placements).filter((id) => base.autos && base.autos[base.placements[id].patternId] && base.placements[id].lane === 7);
    const ma = await render(mutedBlocks(autoIds));
    const wa = await render(withoutBlocks(autoIds));
    record(GB, 'A muted automation block moves nothing, exactly like taking it away',
      autoIds.length > 0 && maxDiff(ma, wa) === 0 && maxDiff(all, ma) > 0.001, autoIds.length + ' blocks; muted vs taken away: ' + (maxDiff(ma, wa) === 0 ? 'bit for bit' : maxDiff(ma, wa).toExponential(2)) + '; vs the song as it is: ' + maxDiff(all, ma).toFixed(4));

    say('Block mute: muting while it plays…');
    const at = 3;
    const live = await render(base, lane1.map((id) => ({ time: at, type: 'edit', edit: { op: 'placeSet', placementId: id, changes: { muted: true } } })));
    const cut = Math.floor((at - 0.01) * 48000);
    const before = maxDiff(all, live, 0, cut);
    const after = maxDiff(all, live, cut);
    record(GB, 'Blocks muted while the song plays (the edits reach the sound thread) change nothing before it and are quiet after it',
      before === 0 && after > 0.01, 'before the edit: ' + (before === 0 ? 'bit for bit' : before.toExponential(2)) + '; after: differs by ' + after.toFixed(3));

    say('Block mute: the WAV export…');
    // The block that ends last is muted too, so the song's end comes earlier.
    let lastId = '';
    let lastEnd = -1;
    for (const id of Object.keys(base.placements)) {
      const p = base.placements[id];
      if (p.startStep + p.lengthSteps > lastEnd) { lastEnd = p.startStep + p.lengthSteps; lastId = id; }
    }
    const ids = [...new Set(lane1.concat(autoIds, [lastId]))];
    const wavM = new Uint8Array(await (await engine.renderWav(defs, mutedBlocks(ids), { tailSeconds: 1 })).arrayBuffer());
    const wavW = new Uint8Array(await (await engine.renderWav(defs, withoutBlocks(ids), { tailSeconds: 1 })).arrayBuffer());
    const wavA = new Uint8Array(await (await engine.renderWav(defs, fresh(), { tailSeconds: 1 })).arrayBuffer());
    let same = wavM.length === wavW.length;
    for (let i = 0; same && i < wavM.length; i++) if (wavM[i] !== wavW[i]) same = false;
    let differs = wavM.length !== wavA.length;
    for (let i = 0; !differs && i < wavM.length; i++) if (wavM[i] !== wavA[i]) differs = true;
    record(GB, 'The WAV export leaves muted blocks out (patterns and automation; the song ends at the last block that plays): byte for byte the WAV of the song without them',
      same && differs && wavM.length > 44, wavM.length + ' bytes (' + wavA.length + ' with nothing muted); muted vs taken away: ' + (same ? 'the same' : 'DIFFERENT') + '; vs nothing muted: ' + (differs ? 'differs' : 'THE SAME'));
  } catch (err) {
    record(GB, 'Block mute renders', false, String(err && /** @type {any} */ (err).message || err));
  }
}
