// Song checks for the converter (song/convert.js): songs saved by play-tests 0.001, 0.002 and 0.003
// (song formats 1, 2 and 3, tools/oldsongs/fixtures.js) and by the test builds between 0.003 and
// 0.004 (formats 4, 5 and 6) are brought up to today's format, pass clean + validate, convert to
// the same hash every time, and come out mapped the way song/convert.js says. Run with the game's
// real data files. No view, no sound. (That they SOUND the same is tools/engine-check.html,
// group "convert", against the old engines' recorded sound.)

import { FORMAT, MAX_NAME_LENGTH, createSong, createTrack, createPattern } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { hashSong } from '../../song/hash.js';
import { cleanSong, openAnySong, songRefusal } from '../../song/validate.js';
import { convertSong, convertedName, convertedNote, CONVERT_STEPS, CONVERT_TEXT } from '../../song/convert.js';
import { oldSong1, oldSong2, oldSong3, masterFollower3 } from '../oldsongs/fixtures.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('./checks.js').CheckResult} CheckResult */

const GROUP = '13. Old songs converted (play-tests 0.001 to 0.005, song formats 1 to 7)';

/**
 * A deep copy of plain data.
 * @param {any} v
 * @returns {any}
 */
function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

/**
 * The names of a song's patterns in its order.
 * @param {any} song
 * @returns {string[]}
 */
function names(song) {
  return song.patternOrder.map((/** @type {string} */ id) => song.patterns[id].name);
}

/**
 * A song of format 7 (play-tests 0.004 and 0.005) made from today's: no routes on any mixer track.
 * @param {any} song   a song of today's format
 * @returns {any}
 */
function asFormat7(song) {
  const raw = clone(song);
  raw.format = 7;
  for (const mt of raw.mixer) delete mt.routes;
  return raw;
}

/**
 * Run the converter checks.
 * @param {Defs} defs   the game's real defs
 * @param {any} [song7]  tools/oldsongs/song7.json (a format 7 song with mixer tracks, slots, pans and a
 *                       mute, whose sound before routes is recorded), when the page could read it
 * @returns {CheckResult[]}
 */
export function runConvertChecks(defs, song7) {
  /** @type {CheckResult[]} */
  const list = [];
  /**
   * @param {string} name
   * @param {() => boolean|string} fn   true passes; a string is the detail of a failure
   * @returns {void}
   */
  const check = (name, fn) => {
    let pass = false;
    let detail = '';
    try {
      const got = fn();
      pass = got === true;
      if (!pass) detail = typeof got === 'string' ? got : 'returned ' + String(got);
    } catch (err) {
      detail = 'threw: ' + (err instanceof Error ? err.message : String(err));
    }
    list.push({ group: GROUP, name, pass, detail });
  };
  const fixtures = [['format 1', oldSong1, 1, '0.001'], ['format 2', oldSong2, 2, '0.002'], ['format 3', oldSong3, 3, '0.003'], ['format 3 with a master pump on the kit', masterFollower3, 3, '0.003']];

  check('there is one step for every format from 1 up to today\'s', () => {
    for (let f = 1; f < FORMAT; f++) if (typeof /** @type {any} */ (CONVERT_STEPS)[f] !== 'function') return 'no step from ' + f;
    return Object.keys(CONVERT_STEPS).length === FORMAT - 1 && Object.isFrozen(CONVERT_STEPS);
  });

  for (const [label, make, format, pt] of fixtures) {
    check(label + ': opens converted (openAnySong), as "<name> (from ' + pt + ')", and passes clean + validate unchanged', () => {
      const raw = /** @type {any} */ (make)();
      if (songRefusal(raw) !== 'old' || cleanSong(raw, defs) !== null) return 'cleanSong alone opened the old song';
      const o = openAnySong(raw, defs);
      if (!o.song || !o.converted) return 'not opened: ' + o.reason;
      if (o.converted.from !== format || o.converted.oldName !== raw.name) return 'from ' + o.converted.from + ', old name ' + o.converted.oldName;
      if (o.song.name !== raw.name + ' (from ' + pt + ')') return 'name: ' + o.song.name;
      const again = cleanSong(clone(o.song), defs);
      return o.song.format === FORMAT && again !== null && hashSong(again) === hashSong(o.song) || 'clean again changed the hash';
    });
    check(label + ': converts to the same hash every time, and the old song is never changed', () => {
      const raw = /** @type {any} */ (make)();
      const before = JSON.stringify(raw);
      const a = openAnySong(raw, defs).song;
      const b = openAnySong(/** @type {any} */ (make)(), defs).song;
      const c = convertSong(raw, defs);
      return !!a && !!b && hashSong(a) === hashSong(b) && JSON.stringify(raw) === before && !!c && c.raw !== raw && c.raw.format === FORMAT || 'hashes ' + (a && hashSong(a)) + ' / ' + (b && hashSong(b));
    });
    check(label + ': nothing of the music is lost (every note, every block, every marker, every instrument, all their effects)', () => {
      const raw = /** @type {any} */ (make)();
      const s = /** @type {any} */ (openAnySong(raw, defs).song);
      // Every old note is in at least one song pattern, by its id, with the same start, length, pitch and velocity.
      for (const p of Object.values(/** @type {Object<string, any>} */ (raw.patterns))) {
        for (const n of Object.values(/** @type {Object<string, any>} */ (p.notes))) {
          const found = s.patternOrder.some((/** @type {string} */ id) => {
            const part = s.patterns[id].parts[p.trackId];
            const m = part && part.notes[n.id];
            return m && m.start === n.start && m.length === n.length && m.pitch === n.pitch && m.vel === n.vel &&
              m.chance === (n.chance === undefined ? 1 : n.chance) && m.repeat === (n.repeat === undefined ? 1 : n.repeat);
          });
          if (!found) return 'note ' + n.id + ' of ' + p.id + ' is missing';
        }
      }
      if (Object.keys(s.placements).sort().join() !== Object.keys(raw.placements).sort().join()) return 'blocks: ' + Object.keys(s.placements).join();
      if (Object.keys(s.markers).length !== Object.keys(raw.markers || {}).length) return 'markers';
      if (s.trackOrder.join() !== raw.trackOrder.join()) return 'tracks: ' + s.trackOrder.join();
      for (const tid of s.trackOrder) {
        const t = s.tracks[tid];
        const o = raw.tracks[tid];
        if (t.effects.map((/** @type {any} */ fx) => fx.id).join() !== o.effects.map((/** @type {any} */ fx) => fx.id).join()) return 'effects of ' + tid;
        if (t.volume !== o.volume || t.pan !== o.pan || t.name !== o.name || t.color !== o.color) return 'settings of ' + tid;
        if (t.swing !== (o.swing === undefined ? 1 : o.swing)) return 'swing share of ' + tid;
      }
      return s.bpm === raw.bpm && s.mixer[0].volume === raw.master.volume || 'bpm or master volume';
    });
    check(label + ': every block plays only the instrument of its old row, on that row\'s lane, with its start, length, offset and name', () => {
      const raw = /** @type {any} */ (make)();
      const s = /** @type {any} */ (openAnySong(raw, defs).song);
      for (const [id, pl] of Object.entries(/** @type {Object<string, any>} */ (s.placements))) {
        const old = raw.placements[id];
        const tid = raw.patterns[old.patternId].trackId;
        const parts = Object.keys(s.patterns[pl.patternId].parts);
        if (parts.some((p) => p !== tid)) return 'block ' + id + ' plays ' + parts.join('+') + ' where the old one played ' + tid;
        if (pl.lane !== raw.trackOrder.indexOf(tid)) return 'block ' + id + ' on lane ' + pl.lane;
        if (pl.startStep !== old.startStep || pl.lengthSteps !== old.lengthSteps || pl.offsetSteps !== (old.offsetSteps || 0) || pl.name !== (old.name || '')) return 'block ' + id + ' changed';
        const color = typeof old.color === 'number' && old.color >= 0 ? old.color : raw.tracks[tid].color;
        if (pl.color !== color) return 'block ' + id + ' colour ' + pl.color + ', wanted ' + color;
        // The block's pattern holds the very notes the old one played.
        const part = s.patterns[pl.patternId].parts[tid];
        const oldNotes = Object.keys(raw.patterns[old.patternId].notes).sort().join();
        if ((part ? Object.keys(part.notes).sort().join() : '') !== oldNotes) return 'block ' + id + ' plays other notes';
        if (s.patterns[pl.patternId].lengthSteps !== raw.patterns[old.patternId].lengthSteps) return 'block ' + id + ' pattern length';
      }
      return true;
    });
  }

  check('format 3: the patterns are mapped as song/convert.js says (Pattern N from the clip grid slots, own patterns where needed)', () => {
    const s = /** @type {any} */ (openAnySong(oldSong3(), defs).song);
    const want = 'Pattern 1,Punch Box 1,Low Rope 1,Kite Pluck 1,Pattern 2,Punch Box 2,Low Rope 2,Pattern 3,Glass Pad Verse';
    if (names(s).join() !== want) return names(s).join();
    const byName = (/** @type {string} */ n) => s.patterns[s.patternOrder.find((/** @type {string} */ id) => s.patterns[id].name === n)];
    const p1 = byName('Pattern 1');
    const p2 = byName('Pattern 2');
    const p3 = byName('Pattern 3');
    // Pattern 1: the kit's and the bass's 16-step clip 1 (the lead's is 32 steps: its own pattern).
    return Object.keys(p1.parts).join() === 'kit,bass' && p1.lengthSteps === 16 && p1.parts.kit.rowSteps['42'] === 3 &&
      Object.keys(p2.parts).join() === 'kit,bass' && p2.lengthSteps === 32 && p2.parts.bass.rowSteps['31'] === 8 &&
      Object.keys(p3.parts).join() === 'lead' && p3.lengthSteps === 12 && byName('Kite Pluck 1').lengthSteps === 32 &&
      byName('Glass Pad Verse').lengthSteps === 64 && byName('Punch Box 1').color === 3 && p1.color === -1 &&
      s.placements.e2.patternId === s.patternOrder[7] && s.placements.a1.patternId === s.patternOrder[1] || JSON.stringify(s.placements);
  });
  check('format 3: the clip grid is counted (7 filled slots, one pattern in two), and the player\'s sentence says it is kept as patterns', () => {
    const o = /** @type {any} */ (openAnySong(oldSong3(), defs));
    const r = o.converted.report;
    const note = convertedNote(o.converted.oldName, o.song.name, o.converted.from, r);
    return r.clips === 7 && r.sharedPatterns === 3 && r.ownPatterns === 6 && r.followers === 0 &&
      note.includes('play-test 0.003') && note.includes('new copy') && note.includes('Night drive (from 0.003)') && note.includes('7 clips are kept as patterns') && !note.includes('master effect') || note + ' ' + JSON.stringify(r);
  });
  check('format 3: the master becomes mixer track 0 (volume, effects in slots 1 to 3, heard in full); every instrument plays into it; its own effects and the pump on the kit stay', () => {
    const s = /** @type {any} */ (openAnySong(oldSong3(), defs).song);
    const m = s.mixer[0];
    return m.volume === 0.85 && m.slots.slice(0, 4).map((/** @type {any} */ x) => x && x.id).join() === 'me,mc,mr,' && m.slots.slice(0, 3).every((/** @type {any} */ x) => x.mix === 1 && x.on) &&
      m.slots[1].params.ratio === 2.5 && s.trackOrder.every((/** @type {string} */ t) => s.tracks[t].mixer === 0) && s.tracks.bass.effects[0].link === 'kit' &&
      s.tracks.kit.padNames.snare === 'Crack' && s.mixer.slice(1).every((/** @type {any} */ x) => x.slots.every((/** @type {any} */ y) => y === null)) &&
      s.tracks.bass.sound === null && JSON.stringify(s.tracks.kit.padSounds) === '{}' && JSON.stringify(s.sounds) === '{}' || JSON.stringify(m);
  });
  check('format 3: swing, shares, chance, repeat, row lengths and markers come through as they were', () => {
    const s = /** @type {any} */ (openAnySong(oldSong3(), defs).song);
    const k1 = s.patterns.k1;   // "Punch Box 1" keeps the old pattern's id
    return s.swing === 0.4 && s.tracks.bass.swing === 0.5 && s.tracks.lead.swing === 0 && k1.parts.kit.notes.k1f.repeat === 3 && k1.parts.kit.notes.k1h.chance === 0.6 &&
      k1.parts.kit.rowSteps['42'] === 3 && s.markers.m1.step === 32 && s.markers.m2.name === 'Break' || JSON.stringify(k1);
  });
  check('format 2: Pattern 2 holds the kit and the bass (32 steps); the lead\'s 12-step clip 2 gets its own pattern "Kite Pluck 2"', () => {
    const s = /** @type {any} */ (openAnySong(oldSong2(), defs).song);
    return names(s).join() === 'Pattern 1,Punch Box 1,Low Rope 1,Kite Pluck 1,Pattern 2,Punch Box 2,Low Rope 2,Kite Pluck 2' && s.patterns.l3.name === 'Kite Pluck 2' &&
      s.patterns.l3.lengthSteps === 12 && JSON.stringify(s.markers) === '{}' && s.placements.c3.offsetSteps === 0 || names(s).join();
  });
  check('format 1: swing in steps becomes the same amount of today\'s swing; notes get chance 1 and repeat 1; tracks take all of the swing', () => {
    const s = /** @type {any} */ (openAnySong(oldSong1(), defs).song);
    const want = 0.2 / defs.limits.swingMaxSteps;
    return Math.abs(s.swing - want) < 1e-12 && s.trackOrder.every((/** @type {string} */ t) => s.tracks[t].swing === 1) &&
      Object.values(s.patterns.k1.parts.kit.notes).every((/** @type {any} */ n) => n.chance === 1 && n.repeat === 1) && s.tracks.bass.effects[0].link === 'kit' || String(s.swing);
  });
  check('a master pump that followed an instrument: the kit plays into mixer track 1 and the pump follows "1"; the sentence says it may duck a little differently', () => {
    const o = /** @type {any} */ (openAnySong(masterFollower3(), defs));
    const s = o.song;
    const note = convertedNote(o.converted.oldName, s.name, 3, o.converted.report);
    return s.tracks.kit.mixer === 1 && s.mixer[0].slots[3].type === 'pump' && s.mixer[0].slots[3].link === '1' && s.tracks.bass.mixer === 0 &&
      o.converted.report.followers === 1 && note.includes('duck a little differently') || JSON.stringify(s.mixer[0].slots[3]) + ' ' + note;
  });
  check('a tie in pattern lengths: Pattern N takes the length of the first instrument in the track list', () => {
    const raw = oldSong3();
    raw.tracks.lead.slots = ['l3'];   // slot 1: kit 16, bass 16 (two), lead 12 -> 16; make it a tie:
    raw.tracks.bass.slots = ['b2'];   // kit 16, bass 32, lead 12: all different, the kit (first) wins
    const s = /** @type {any} */ (openAnySong(raw, defs).song);
    const p1 = s.patterns[s.patternOrder[0]];
    return p1.name === 'Pattern 1' && p1.lengthSteps === 16 && Object.keys(p1.parts).join() === 'kit' && s.patterns.b2.name === 'Low Rope 1' && s.patterns.l3.name === 'Kite Pluck 1' || names(s).join();
  });
  check('a pattern no block plays stays only in Pattern N (no extra own pattern is made for it)', () => {
    const raw = oldSong3();
    delete raw.placements.c1; delete raw.placements.c2;   // nothing plays the bass's clip 1 on the playlist now
    const s = /** @type {any} */ (openAnySong(raw, defs).song);
    return !('b1' in s.patterns) && names(s).includes('Punch Box 1') && Object.keys(s.patterns[s.patternOrder[0]].parts).join() === 'kit,bass' || names(s).join();
  });
  check('when no other instrument has notes in Pattern N, the blocks play Pattern N itself', () => {
    const raw = oldSong3();
    raw.patterns.b1.notes = {};   // the bass's clip 1 is empty: Pattern 1 holds only the kit
    const s = /** @type {any} */ (openAnySong(raw, defs).song);
    const p1 = s.patternOrder[0];
    return s.placements.a1.patternId === p1 && s.placements.a3.patternId === p1 && Object.keys(s.patterns[p1].parts).join() === 'kit' &&
      s.placements.c1.patternId === 'b1' && Object.keys(s.patterns.b1.parts).length === 0 || JSON.stringify(s.placements.a1) + names(s).join();
  });
  check('songs of formats 4, 5 and 6 (test builds before 0.004) convert too: the master into mixer 0, a sound field on every instrument, an empty sounds table', () => {
    const today = createSong(defs);
    applyEdit(today, { op: 'trackAdd', track: createTrack(defs, 'synth', 'A', 'Lead', 1) }, defs);
    applyEdit(today, { op: 'patternAdd', pattern: createPattern('P1', 'One', 16, 2) }, defs);
    applyEdit(today, { op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n1', start: 0, length: 24, pitch: 60, vel: 0.8 } }, defs);
    applyEdit(today, { op: 'placeAdd', placement: { id: 'L1', patternId: 'P1', lane: 2, startStep: 4 } }, defs);
    const f6 = clone(today);
    f6.format = 6; delete f6.sounds;
    const f5 = clone(f6);
    f5.format = 5; delete f5.tracks.A.sound; delete f5.tracks.A.padSounds;
    const f4 = clone(f5);
    f4.format = 4; delete f4.tracks.A.mixer; delete f4.mixer;
    f4.master = { volume: 0.7, effects: [{ id: 'm1', type: 'delay', on: true, link: '', params: {} }] };
    for (const [raw, from] of [[f6, 6], [f5, 5], [f4, 4]]) {
      const o = openAnySong(raw, defs);
      if (!o.song || !o.converted || o.converted.from !== from) return 'format ' + from + ': ' + o.reason;
      const s = /** @type {any} */ (o.song);
      if (s.placements.L1.lane !== 2 || s.patterns.P1.parts.A.notes.n1.pitch !== 60 || s.tracks.A.sound !== null) return 'format ' + from + ' lost something';
      if (from === 4 && (s.mixer[0].volume !== 0.7 || s.mixer[0].slots[0].id !== 'm1')) return 'format 4 master';
    }
    return true;
  });
  check('a damaged old song is refused with a sentence that says why, and never half opened; junk inside an old song never throws', () => {
    const bad = [{ format: 3, tracks: 5, trackOrder: [] }, { format: 2, tracks: {}, trackOrder: 'x' }, { format: 1 }];
    for (const raw of bad) {
      const o = openAnySong(raw, defs);
      if (o.song !== null || o.reason !== 'failed') return JSON.stringify(raw) + ' gave ' + o.reason;
    }
    const junk = oldSong3();
    junk.patterns.k1 = 5; junk.patterns.zz = { trackId: 'nobody', notes: {} }; junk.patterns.b1.lengthSteps = 'long';
    junk.tracks.kit.slots = [5, null, 'k2', 'b2', 'k2']; junk.placements.x = 'no'; junk.placements.y = { patternId: 'k1' };
    junk.master = null; junk.tracks.pad = 7;
    const o = openAnySong(junk, defs);
    const s = /** @type {any} */ (o.song);
    return CONVERT_TEXT.failed.length > 30 && !!s && !('k1' in s.patterns) && !('a1' in s.placements) && s.trackOrder.join() === 'kit,bass,lead' &&
      names(s).includes('Pattern 3') && o.converted !== null || (s ? names(s).join() : o.reason);
  });
  check('a long old name is cut so the " (from 0.003)" still fits', () => {
    const long = 'x'.repeat(80);
    const n = convertedName(long, 3);
    return n.length <= MAX_NAME_LENGTH && n.endsWith(' (from 0.003)') && convertedName('', 1) === 'Song (from 0.001)' && convertedName('  Hi  ', 2) === 'Hi (from 0.002)' || n;
  });
  check('format 7 to 8: every numbered mixer track gets one route, into the master at 1; the master none; nothing else changes', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'mixSet', mixer: 3, key: 'pan', value: 0.5 }, defs);
    const raw = asFormat7(s);
    const before = JSON.stringify(raw);
    const conv = convertSong(raw, defs);
    if (!conv) return 'not converted';
    const out = conv.raw;
    const ok = out.format === 8 && conv.from === 7 && JSON.stringify(raw) === before && JSON.stringify(out.mixer[0].routes) === '[]' &&
      out.mixer.slice(1).every((/** @type {any} */ mt) => JSON.stringify(mt.routes) === '[{"to":0,"amount":1}]');
    // Everything but the routes and the format is exactly what it was.
    const back = clone(out);
    back.format = 7;
    for (const mt of back.mixer) delete mt.routes;
    return ok && JSON.stringify(back) === before && typeof CONVERT_STEPS[7] === 'function' || JSON.stringify(out.mixer.slice(0, 2));
  });
  check('format 7 opens converted as a new copy and comes out the same song as today\'s with default routes (hash for hash)', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Late night' }, defs);
    applyEdit(s, { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'a', 'A', 2), { mixer: 2 }) }, defs);
    applyEdit(s, { op: 'mixSet', mixer: 2, key: 'mute', value: true }, defs);
    const o = openAnySong(asFormat7(s), defs, '0.005');
    if (!o.song || !o.converted) return 'did not open converted: ' + o.reason;
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Late night (from 0.005)' }, defs);
    return o.converted.from === 7 && o.song.name === 'Late night (from 0.005)' && hashSong(o.song) === hashSong(s) && songRefusal(asFormat7(s)) === 'old' || o.song.name;
  });
  check('the recorded format 7 song (tools/oldsongs/song7.json: mixer tracks, slots, pans, a muted mixer track) converts and keeps every mixer setting and slot', () => {
    if (!song7) return 'tools/oldsongs/song7.json could not be read';
    const raw = clone(song7);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    for (let m = 0; m < s.mixer.length; m++) {
      const a = Object.assign({}, s.mixer[m]);
      delete a.routes;
      if (JSON.stringify(a) !== JSON.stringify(raw.mixer[m])) return 'mixer ' + m + ' changed';
      if (JSON.stringify(s.mixer[m].routes) !== (m === 0 ? '[]' : '[{"to":0,"amount":1}]')) return 'mixer ' + m + ' routes ' + JSON.stringify(s.mixer[m].routes);
    }
    // A knob added to an instrument after this song was recorded (item 57: the synth's Bend range)
    // comes in at its default, which changes nothing; every knob the song had keeps its value.
    const tracks = clone(s.tracks);
    for (const id of Object.keys(tracks)) {
      const was = raw.tracks[id] ? raw.tracks[id].params : {};
      for (const p of Object.keys(tracks[id].params)) {
        if (p in was) continue;
        const def = tracks[id].kind === 'synth' ? defs.synth.byId[p] : null;
        if (!def || tracks[id].params[p] !== def.default) return 'added knob ' + p + ' is not at its default';
        delete tracks[id].params[p];
      }
    }
    return s.format === 8 && s.trackOrder.join() === raw.trackOrder.join() && s.mixer[4].mute === true && s.tracks.lead.mixer === 4 && JSON.stringify(tracks) === JSON.stringify(raw.tracks) &&
      JSON.stringify(s.patterns) === JSON.stringify(raw.patterns) || 'something else changed';
  });
  check('a song of today\'s format is not converted (openAnySong opens it as it is)', () => {
    const s = createSong(defs);
    const o = openAnySong(clone(s), defs);
    return !!o.song && o.converted === null && hashSong(o.song) === hashSong(s) && o.song.name === s.name;
  });
  return list;
}
