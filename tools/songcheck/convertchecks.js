// Song checks for the converter (song/convert.js): songs saved by play-tests 0.001, 0.002 and 0.003
// (song formats 1, 2 and 3, tools/oldsongs/fixtures.js) and by the test builds between 0.003 and
// 0.004 (formats 4, 5 and 6) are brought up to today's format, pass clean + validate, convert to
// the same hash every time, and come out mapped the way song/convert.js says. Run with the game's
// real data files. No view, no sound. (That they SOUND the same is tools/engine-check.html,
// group "convert", against the old engines' recorded sound.)

import { FORMAT, MAX_NAME_LENGTH, createSong, createTrack, createPattern, panGainLeft, panGainRight, defaultArp } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { hashSong, canonicalString } from '../../song/hash.js';
import { cleanSong, openAnySong, songRefusal } from '../../song/validate.js';
import { convertSong, convertedName, convertedNote, CONVERT_STEPS, CONVERT_TEXT } from '../../song/convert.js';
import { oldSong1, oldSong2, oldSong3, masterFollower3 } from '../oldsongs/fixtures.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('./checks.js').CheckResult} CheckResult */

const GROUP = '13. Old songs converted (play-tests 0.001 to 0.005 and the builds after it, song formats 1 to 9)';

/**
 * A deep copy of plain data.
 * @param {any} v
 * @returns {any}
 */
function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

/** Item 149: the 12 drum pads of format 21 and older, and the 16 of format 22, in their order (pitch 36 + place). */
const OLD_PADS = ['kick', 'snare', 'clap', 'rim', 'hatClosed', 'hatOpen', 'tomLow', 'tomMid', 'tomHigh', 'cymbal', 'bell', 'shaker'];
const NEW_PADS = ['kick', 'kick2', 'snare', 'snare2', 'clap', 'rim', 'hatClosed', 'shaker', 'hatOpen', 'tomLow', 'tomMid', 'tomHigh', 'cymbal', 'cymbal2', 'bell', 'perc2'];

/**
 * Item 149: a format 21 (or older) drum pitch as the same pad's pitch in format 22.
 * @param {number} pitch
 * @returns {number}
 */
function pitch22(pitch) {
  const id = OLD_PADS[pitch - 36];
  return id === undefined ? pitch : 36 + NEW_PADS.indexOf(id);
}

/**
 * Item 149: a converted song's drum notes and drum row lengths moved back to the pitches of format 21
 * (the 12 pads in their old order), and its drum tracks without the knobs of the 4 new pads when they
 * are at their defaults (one at another value is kept, so a compare then fails), so it can be
 * compared with an older song. Changed in place.
 * @param {any} song
 * @param {Defs} defs
 * @returns {any}
 */
function padsBack(song, defs) {
  for (const t of Object.values(/** @type {Object<string, any>} */ (song.tracks || {}))) {
    if (t.kind !== 'drums' || !t.params) continue;
    for (const k of Object.keys(t.params)) {
      const id = k.split('.')[0];
      const def = defs.drums.byId[k];
      if (!OLD_PADS.includes(id) && NEW_PADS.includes(id) && def && t.params[k] === def.default) delete t.params[k];
    }
  }
  /** @param {number} p @returns {number} */
  const back = (p) => { const id = NEW_PADS[p - 36]; const i = OLD_PADS.indexOf(id); return id === undefined || i < 0 ? p : 36 + i; };
  for (const pat of Object.values(/** @type {Object<string, any>} */ (song.patterns || {}))) {
    for (const tid of Object.keys(pat.parts || {})) {
      if (!song.tracks[tid] || song.tracks[tid].kind !== 'drums') continue;
      const part = pat.parts[tid];
      for (const n of Object.values(/** @type {Object<string, any>} */ (part.notes || {}))) n.pitch = back(n.pitch);
      /** @type {Object<string, number>} */
      const rows = {};
      for (const k of Object.keys(part.rowSteps || {})) rows[String(back(Number(k)))] = part.rowSteps[k];
      if (part.rowSteps) part.rowSteps = rows;
    }
  }
  return song;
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
 * A song of format 8 (the builds after 0.005) made from today's: no pan law, and notes without
 * their own pan, release and slide.
 * @param {any} song   a song of today's format
 * @returns {any}
 */
function asFormat8(song) {
  const raw = asFormat9(song);
  raw.format = 8;
  delete raw.panLaw;
  for (const p of Object.values(raw.patterns)) {
    for (const part of Object.values(/** @type {any} */ (p).parts)) {
      for (const n of Object.values(/** @type {any} */ (part).notes)) { delete n.pan; delete n.release; delete n.slide; }
    }
  }
  return raw;
}

/**
 * A song of format 9 (the builds after 0.005, before automation) made from today's: no automation clips.
 * @param {any} song   a song of today's format
 * @returns {any}
 */
function asFormat9(song) {
  const raw = asFormat10(song);
  raw.format = 9;
  delete raw.autos;
  return raw;
}

/**
 * A song of format 10 (play-test 0.006, before the arpeggiator) made from today's: no `arp` on any track.
 * @param {any} song   a song of today's format
 * @returns {any}
 */
function asFormat10(song) {
  const raw = asFormat11(song);
  raw.format = 10;
  for (const t of Object.values(raw.tracks)) delete /** @type {any} */ (t).arp;
  return raw;
}

/**
 * A converted song's tracks without the knobs added since the old song was recorded (they come in at
 * their defaults, which changes nothing: batch 5b's Pos spread and Key track, for one).
 * @param {any} tracks   the converted song's tracks (changed in place)
 * @param {any} raw      the old raw song
 * @returns {any}
 */
function withoutNewKnobs(tracks, raw) {
  for (const id of Object.keys(tracks)) {
    const was = raw.tracks[id] && raw.tracks[id].params ? raw.tracks[id].params : null;
    if (!was) continue;
    for (const p of Object.keys(tracks[id].params)) if (!(p in was)) delete tracks[id].params[p];
  }
  return tracks;
}

/**
 * Song format 19 (item 134): a converted song's synths without the knobs it added, after making
 * sure each came in at the value that changes nothing (its "missing" value, else its default). A
 * synth with a macro name, or an added knob at another value, fails. Changed in place.
 * @param {any} song   the converted song (a copy)
 * @param {any} raw    the old raw song
 * @param {Defs} defs
 * @returns {string}   '' when all is well, else what is wrong
 */
function withoutItem134(song, raw, defs) {
  for (const id of Object.keys(song.tracks)) {
    const t = song.tracks[id];
    if (t.kind !== 'synth') continue;
    if (t.macroNames !== undefined) return 'track ' + id + ' got macro names';
    const was = raw.tracks[id] && raw.tracks[id].params ? raw.tracks[id].params : {};
    for (const p of Object.keys(t.params)) {
      if (p in was) continue;
      const def = defs.synth.byId[p];
      if (!def || t.params[p] !== (def.missing !== undefined ? def.missing : def.default)) return 'added knob ' + p + ' of ' + id + ' is ' + t.params[p];
      delete t.params[p];
    }
  }
  return '';
}

/**
 * A converted song's copy without the curves format 13 added (for comparing with an older raw song).
 * @param {any} song
 * @returns {any}
 */
function withoutCurves(song) {
  const out = clone(song);
  for (const t of Object.values(out.tracks)) delete /** @type {any} */ (t).curves;
  return out;
}

/**
 * A song of format 13 (batch 5b, before batch 4) made from today's: no `lanes` (a playlist lane had
 * no data of its own, so nothing could be muted).
 * @param {any} song   a song of today's format
 * @returns {any}
 */
function asFormat13(song) {
  const raw = asFormat14(song);
  raw.format = 13;
  delete raw.lanes;
  return raw;
}

/**
 * A converted song's effects without what format 17 added (item 118): the sound version an older
 * effect keeps (gen 1), and a distortion's new knobs at their defaults (bias 0, low cut 20 Hz = off,
 * Auto gain on; item 118b: a delay's Low cut and a compressor's SC low cut at 20 Hz, Listen off). An effect with anything else keeps them, so a compare then fails. Changed in place.
 * @param {any} song
 * @returns {any}
 */
function withoutEffectGen(song) {
  /** @param {any} fx */
  const strip = (fx) => {
    if (!fx || !fx.params) return;
    if (fx.params.gen === 1) delete fx.params.gen;
    if (fx.type === 'distortion') {
      if (fx.params.bias === 0) delete fx.params.bias;
      if (fx.params.lowCut === 20) delete fx.params.lowCut;
      if (fx.params.auto === 1) delete fx.params.auto;
    }
    // Item 118b: the delay's and the compressor's knobs of sound version 2, at their defaults.
    if (fx.type === 'delay' && fx.params.lowCut === 20) delete fx.params.lowCut;
    if (fx.type === 'compressor') {
      if (fx.params.scCut === 20) delete fx.params.scCut;
      if (fx.params.listen === 0) delete fx.params.listen;
    }
  };
  for (const t of Object.values(song.tracks || {})) for (const fx of /** @type {any} */ (t).effects || []) strip(fx);
  for (const m of song.mixer || []) for (const fx of /** @type {any} */ (m).slots || []) strip(fx);
  return song;
}

/**
 * A song of format 15 (play-test 0.007, before per-step pitch and note mute) made from today's: no
 * `semis` and no `mute` on any note.
 * @param {any} song   a song of today's format
 * @returns {any}
 */
function asFormat15(song) {
  const raw = clone(song);
  raw.format = 15;
  withoutEffectGen(raw);
  for (const p of Object.values(raw.patterns || {})) {
    // Song format 18 (item 126): Auto.
    if (/** @type {any} */ (p).fixedSteps === null) delete /** @type {any} */ (p).fixedSteps;
    for (const part of Object.values(/** @type {any} */ (p).parts || {})) {
      for (const n of Object.values(/** @type {any} */ (part).notes || {})) { delete n.semis; delete n.mute; }
    }
  }
  return raw;
}

/**
 * A converted song's notes without the values format 16 added, when those are the defaults (semis 0,
 * mute false); a note with anything else keeps them, so a compare then fails. Changed in place.
 * @param {any} song
 * @returns {any}
 */
function withoutNoteSemis(song) {
  for (const p of Object.values(song.patterns || {})) {
    // Song format 18 (item 126): a pattern that is Auto (as every older one) is compared without it.
    if (/** @type {any} */ (p).fixedSteps === null) delete /** @type {any} */ (p).fixedSteps;
    for (const part of Object.values(/** @type {any} */ (p).parts || {})) {
      for (const n of Object.values(/** @type {any} */ (part).notes || {})) {
        if (n.semis === 0) delete n.semis;
        if (n.mute === false) delete n.mute;
      }
    }
  }
  return song;
}

/**
 * A song of format 14 (batch 4, before block mute and lane names) made from today's: no `muted` on
 * any block, and a lane holds only its mute.
 * @param {any} song   a song of today's format
 * @returns {any}
 */
function asFormat14(song) {
  const raw = asFormat15(song);
  raw.format = 14;
  for (const p of Object.values(raw.placements || {})) delete /** @type {any} */ (p).muted;
  /** @type {Object<string, any>} */
  const lanes = {};
  for (const [k, l] of Object.entries(raw.lanes || {})) if (l && /** @type {any} */ (l).muted === true) lanes[k] = { muted: true };
  raw.lanes = lanes;
  return raw;
}

/**
 * A song of format 12 (builds after item 78, before batch 5b) made from today's: no `curves` on any
 * track (the drawn velocity and note curves were not in the song).
 * @param {any} song   a song of today's format
 * @returns {any}
 */
function asFormat12(song) {
  const raw = asFormat13(song);
  raw.format = 12;
  for (const t of Object.values(raw.tracks)) delete /** @type {any} */ (t).curves;
  return raw;
}

/**
 * A song of format 11 (builds after play-test 0.006, before item 78) made from today's: no `preset` on any
 * track (the name of an instrument's sound was not in the song).
 * @param {any} song   a song of today's format
 * @returns {any}
 */
function asFormat11(song) {
  const raw = asFormat12(song);
  raw.format = 11;
  for (const t of Object.values(raw.tracks)) delete /** @type {any} */ (t).preset;
  return raw;
}

/**
 * A converted song's tracks without the arp format 11 added, when it is the default (Off, every
 * setting at its start value); a track with anything else keeps it, so a compare then fails.
 * @param {any} tracks
 * @param {Defs} defs
 * @returns {any}
 */
function withoutArpDefaults(tracks, defs) {
  const out = clone(tracks);
  const plain = JSON.stringify(defaultArp(defs));
  for (const t of Object.values(out)) if (JSON.stringify(/** @type {any} */ (t).arp) === plain) delete /** @type {any} */ (t).arp;
  // Format 12 (item 78): the sound's name comes in empty from an older song.
  for (const t of Object.values(out)) if (JSON.stringify(/** @type {any} */ (t).preset) === '{"id":"","name":""}') delete /** @type {any} */ (t).preset;
  // Format 13 (batch 5b): the drawn curves come in as straight lines on a synth, none elsewhere.
  const straight = JSON.stringify({ points: [{ x: 0, y: 0, curve: 0 }, { x: 1, y: 1, curve: 0 }] });
  for (const t of Object.values(out)) {
    const c = /** @type {any} */ (t).curves;
    if (Array.isArray(c) && c.every((x) => JSON.stringify(x) === straight)) delete /** @type {any} */ (t).curves;
  }
  return out;
}

/**
 * A song of format 7 (play-tests 0.004 and 0.005) made from today's: also no routes on any mixer track.
 * @param {any} song   a song of today's format
 * @returns {any}
 */
function asFormat7(song) {
  const raw = asFormat8(song);
  raw.format = 7;
  for (const mt of raw.mixer) delete mt.routes;
  return raw;
}

/**
 * A converted song's notes without the values format 9 added, when those are the defaults
 * (pan 0, release 1, slide 0); a note with anything else keeps them, so a compare then fails.
 * @param {any} patterns
 * @returns {any}
 */
function withoutNoteDefaults(patterns) {
  const out = clone(patterns);
  for (const p of Object.values(out)) {
    // Song format 18 (item 126): Auto.
    if (/** @type {any} */ (p).fixedSteps === null) delete /** @type {any} */ (p).fixedSteps;
    for (const part of Object.values(/** @type {any} */ (p).parts)) {
      for (const n of Object.values(/** @type {any} */ (part).notes)) {
        if (n.pan === 0 && n.release === 1 && n.slide === 0) { delete n.pan; delete n.release; delete n.slide; }
        // Song format 16: plays at its own pitch, and plays.
        if (n.semis === 0 && n.mute === false) { delete n.semis; delete n.mute; }
      }
    }
  }
  return out;
}

/**
 * Run the converter checks.
 * @param {Defs} defs   the game's real defs
 * @param {any} [song7]  tools/oldsongs/song7.json (a format 7 song with mixer tracks, slots, pans and a
 *                       mute, whose sound before routes is recorded), when the page could read it
 * @param {any} [song8]  tools/oldsongs/song8.json (a format 8 song with pans everywhere and a sampler,
 *                       whose sound before format 9 is recorded), when the page could read it
 * @param {any} [song9]  tools/oldsongs/song9.json (a format 9 song with the even pan law and notes with
 *                       their own pan, release and slide, whose sound before format 10 is recorded)
 * @param {any} [song10] tools/oldsongs/song10.json (a format 10 song with automation, whose sound before
 *                       format 11 is recorded)
 * @param {any} [song11] tools/oldsongs/song11.json (a format 11 song with arps on and two solos)
 * @param {any} [song12] tools/oldsongs/song12.json (a format 12 song with routes from Velocity and Note
 *                       and unison stacks, whose sound before format 13 is recorded)
 * @param {any} [song13] tools/oldsongs/song13.json (a format 13 song with drawn curves and blocks of one
 *                       pattern over each other, whose sound before format 14 is recorded)
 * @param {any} [song14] tools/oldsongs/song14.json (a format 14 song with two muted lanes, whose sound
 *                       before format 15 is recorded)
 * @param {any} [song15] tools/oldsongs/song15.json (a format 15 song with a muted block, whose sound
 *                       before format 16 is recorded)
 * @param {any} [song17] tools/oldsongs/song17.json (a format 17 song with a pattern made 3 beats long,
 *                       whose sound before format 18 is recorded)
 * @param {any} [song18] tools/oldsongs/song18.json (a format 18 song with tempo LFOs, Delay and Rise, a
 *                       Once LFO and a looping volume envelope, whose sound before format 19 is recorded)
 * @param {any} [song19] tools/oldsongs/song19.json (a format 19 song with blocks trimmed at odd steps and a
 *                       block over one of its pattern, whose sound before format 20 is recorded)
 * @param {any} [song20] tools/oldsongs/song20.json (song19.json as format 20 with its kit's pads on the
 *                       recorded Acoustic Kit's sounds, taken out of the game in item 145)
 * @param {any} [song21] tools/oldsongs/song21.json (a format 21 song with notes on all 12 pads in their old
 *                       order, whose sound before item 149's 16 regrouped pads is recorded)
 * @returns {CheckResult[]}
 */
export function runConvertChecks(defs, song7, song8, song9, song10, song11, song12, song13, song14, song15, song17, song18, song19, song20, song21) {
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
            const pitch = s.tracks[p.trackId] && s.tracks[p.trackId].kind === 'drums' ? pitch22(n.pitch) : n.pitch;
            return m && m.start === n.start && m.length === n.length && m.pitch === pitch && m.vel === n.vel &&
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
    return Object.keys(p1.parts).join() === 'kit,bass' && p1.lengthSteps === 16 && p1.parts.kit.rowSteps[String(pitch22(42))] === 3 &&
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
      k1.parts.kit.rowSteps[String(pitch22(42))] === 3 && s.markers.m1.step === 32 && s.markers.m2.name === 'Break' || JSON.stringify(k1);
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
    const out = /** @type {any} */ (CONVERT_STEPS)[7](clone(raw), defs, { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 });
    const conv = convertSong(raw, defs);
    if (!conv || !out) return 'not converted';
    const ok = out.format === 8 && conv.from === 7 && conv.raw.format === FORMAT && JSON.stringify(raw) === before && JSON.stringify(out.mixer[0].routes) === '[]' &&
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
    // On its way it passed format 8 to 9 as well: it keeps the old pan law.
    applyEdit(s, { op: 'songSet', key: 'panLaw', value: 'old' }, defs);
    return o.converted.from === 7 && o.song.name === 'Late night (from 0.005)' && hashSong(o.song) === hashSong(s) && songRefusal(asFormat7(s)) === 'old' || o.song.name;
  });
  check('the recorded format 7 song (tools/oldsongs/song7.json: mixer tracks, slots, pans, a muted mixer track) converts and keeps every mixer setting and slot', () => {
    if (!song7) return 'tools/oldsongs/song7.json could not be read';
    const raw = clone(song7);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    // Format 17: its distortion keeps sound version 1 (compared without it, as the file had none).
    const asIs = withoutEffectGen(clone(s));
    for (let m = 0; m < s.mixer.length; m++) {
      const a = Object.assign({}, asIs.mixer[m]);
      delete a.routes;
      if (JSON.stringify(a) !== JSON.stringify(raw.mixer[m])) return 'mixer ' + m + ' changed';
      if (JSON.stringify(s.mixer[m].routes) !== (m === 0 ? '[]' : '[{"to":0,"amount":1}]')) return 'mixer ' + m + ' routes ' + JSON.stringify(s.mixer[m].routes);
    }
    // A knob added to an instrument after this song was recorded (item 57: the synth's Bend range)
    // comes in at its default, which changes nothing; every knob the song had keeps its value. The
    // arp of format 11 comes in Off. (Item 118b: an instrument's own effects keep sound version 1 too.)
    const tracks = withoutArpDefaults(asIs.tracks, defs);
    for (const id of Object.keys(tracks)) {
      const was = raw.tracks[id] ? raw.tracks[id].params : {};
      for (const p of Object.keys(tracks[id].params)) {
        if (p in was) continue;
        const def = tracks[id].kind === 'synth' ? defs.synth.byId[p] : tracks[id].kind === 'drums' ? defs.drums.byId[p] : null;
        if (!def || tracks[id].params[p] !== (def.missing !== undefined ? def.missing : def.default)) return 'added knob ' + p + ' is not at its default';
        delete tracks[id].params[p];
      }
    }
    return s.format === FORMAT && s.panLaw === 'old' && s.trackOrder.join() === raw.trackOrder.join() && s.mixer[4].mute === true && s.tracks.lead.mixer === 4 && canonicalString(tracks) === canonicalString(raw.tracks) &&
      JSON.stringify(withoutNoteDefaults(padsBack(clone(s), defs).patterns)) === JSON.stringify(raw.patterns) || 'something else changed';
  });

  // Song format 8 to 9 (item 58): the pan law and more values per note.
  check('format 8 to 9: the song gets the old pan law; every note gets pan 0, release 1, slide 0; nothing else changes', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'a', 'A', 2) }, defs);
    applyEdit(s, { op: 'patternAdd', pattern: createPattern('p', 'P', 16) }, defs);
    applyEdit(s, { op: 'noteAdd', patternId: 'p', trackId: 'a', note: { id: 'n', start: 24, length: 48, pitch: 60, vel: 0.7, chance: 0.5, repeat: 2 } }, defs);
    applyEdit(s, { op: 'mixSet', mixer: 2, key: 'pan', value: -0.6 }, defs);
    const raw = asFormat8(s);
    const before = JSON.stringify(raw);
    const conv = convertSong(raw, defs);
    if (!conv) return 'not converted';
    const out = /** @type {any} */ (CONVERT_STEPS)[8](clone(raw), defs, { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 });
    const n = out.patterns.p.parts.a.notes.n;
    const ok = out.format === 9 && conv.from === 8 && conv.raw.format === FORMAT && out.panLaw === 'old' && JSON.stringify(raw) === before && n.pan === 0 && n.release === 1 && n.slide === 0 &&
      n.chance === 0.5 && n.repeat === 2 && typeof CONVERT_STEPS[8] === 'function';
    const back = asFormat8(out);
    return ok && JSON.stringify(back) === before || JSON.stringify({ law: out.panLaw, n });
  });
  check('format 8 opens converted as a new copy and comes out the same song as today\'s with the old pan law (hash for hash)', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Routed' }, defs);
    applyEdit(s, { op: 'trackAdd', track: Object.assign(createTrack(defs, 'drums', 'k', 'K', 1), { mixer: 1, pan: 0.4 }) }, defs);
    applyEdit(s, { op: 'patternAdd', pattern: createPattern('p', '', 16) }, defs);
    applyEdit(s, { op: 'noteAdd', patternId: 'p', trackId: 'k', note: { id: 'n', start: 0, length: 6, pitch: 36, vel: 1 } }, defs);
    applyEdit(s, { op: 'mixRouteSet', mixer: 1, to: 2, amount: 0.5 }, defs);
    const o = openAnySong(asFormat8(s), defs, '0.005');
    if (!o.song || !o.converted) return 'did not open converted: ' + o.reason;
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Routed (from 0.005)' }, defs);
    applyEdit(s, { op: 'songSet', key: 'panLaw', value: 'old' }, defs);
    return o.converted.from === 8 && o.song.name === 'Routed (from 0.005)' && hashSong(o.song) === hashSong(s) && songRefusal(asFormat8(s)) === 'old' || o.song.name;
  });
  check('the recorded format 8 song (tools/oldsongs/song8.json: pans on instruments, mixer tracks, the master, drum pads, oscillators and a sampler, routes) converts and keeps everything', () => {
    if (!song8) return 'tools/oldsongs/song8.json could not be read';
    const raw = clone(song8);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    const notes = Object.values(s.patterns).flatMap((/** @type {any} */ p) => Object.values(p.parts).flatMap((/** @type {any} */ part) => Object.values(part.notes)));
    if (!notes.every((/** @type {any} */ n) => n.pan === 0 && n.release === 1 && n.slide === 0)) return 'a note is not at the defaults';
    // Every knob the song had keeps its value (a knob added since, like the synth's Bend range, is at its default).
    for (const id of Object.keys(raw.tracks)) {
      for (const p of Object.keys(raw.tracks[id].params)) if (s.tracks[id].params[p] !== raw.tracks[id].params[p]) return 'track ' + id + ' knob ' + p;
      for (const key of ['pan', 'volume', 'mixer', 'mute', 'solo']) if (s.tracks[id][key] !== raw.tracks[id][key]) return 'track ' + id + ' ' + key;
    }
    return s.format === FORMAT && s.panLaw === 'old' && o.converted.from === 8 && JSON.stringify(s.autos) === '{}' && JSON.stringify(withoutEffectGen(clone(s)).mixer) === JSON.stringify(raw.mixer) &&
      JSON.stringify(withoutNoteDefaults(padsBack(clone(s), defs).patterns)) === JSON.stringify(raw.patterns) && JSON.stringify(Object.values(s.placements).map((/** @type {any} */ p) => { const c = Object.assign({}, p); delete c.muted; return c; })) === JSON.stringify(Object.values(raw.placements)) && notes.length > 40 || 'something else changed';
  });
  check('the pan laws: in the middle both give exactly 1 and 1; the old one is the balance of format 8; the even one keeps left² + right² the same everywhere', () => {
    for (const even of [false, true]) if (panGainLeft(0, even) !== 1 || panGainRight(0, even) !== 1) return 'middle, even ' + even;
    for (let i = -20; i <= 20; i++) {
      const p = i / 20;
      if (panGainLeft(p, false) !== (p > 0 ? 1 - p : 1) || panGainRight(p, false) !== (p < 0 ? 1 + p : 1)) return 'old law at ' + p;
      const l = panGainLeft(p, true), r = panGainRight(p, true);
      if (Math.abs(l * l + r * r - 2) > 1e-12 || l < 0 || r < 0) return 'even law at ' + p + ': ' + l + ', ' + r;
      if ((p < 0 && !(l > r)) || (p > 0 && !(r > l))) return 'even law side at ' + p;
    }
    return panGainLeft(1, true) === 0 && panGainRight(-1, true) === 0 && Math.abs(panGainRight(1, true) - Math.SQRT2) < 1e-12 && panGainLeft(2, true) === 0 || 'edges';
  });
  check('the pan law is a named edit with undo; an unknown law is refused; cleanSong keeps it, and a format 9 song without one gets the even law', () => {
    const s = createSong(defs);
    const undo = applyEdit(s, { op: 'songSet', key: 'panLaw', value: 'old' }, defs);
    if (s.panLaw !== 'old' || !undo || undo.value !== 'even') return 'set: ' + JSON.stringify(undo);
    if (applyEdit(s, { op: 'songSet', key: 'panLaw', value: 'loud' }, defs) !== null || applyEdit(s, { op: 'songSet', key: 'panLaw', value: 1 }, defs) !== null) return 'unknown law taken';
    const kept = cleanSong(clone(s), defs);
    applyEdit(s, undo, defs);
    const bare = clone(s);
    delete bare.panLaw;
    const fresh = cleanSong(bare, defs);
    return s.panLaw === 'even' && !!kept && kept.panLaw === 'old' && !!fresh && fresh.panLaw === 'even' || JSON.stringify([s.panLaw, kept && kept.panLaw, fresh && fresh.panLaw]);
  });
  check('a note\'s pan, release and slide: clamped, left out = the defaults, wrong type refused, undo puts them back', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'a', 'A', 2) }, defs);
    applyEdit(s, { op: 'patternAdd', pattern: createPattern('p', 'P', 16) }, defs);
    applyEdit(s, { op: 'noteAdd', patternId: 'p', trackId: 'a', note: { id: 'n', start: 0, length: 24, pitch: 60 } }, defs);
    const n = s.patterns.p.parts.a.notes.n;
    if (n.pan !== 0 || n.release !== 1 || n.slide !== 0) return 'defaults ' + JSON.stringify(n);
    const undo = applyEdit(s, { op: 'noteSet', patternId: 'p', trackId: 'a', noteId: 'n', changes: { pan: -3, release: 9, slide: 5000 } }, defs);
    if (n.pan !== -1 || n.release !== 4 || n.slide !== 1000) return 'clamped ' + JSON.stringify(n);
    if (applyEdit(s, { op: 'noteSet', patternId: 'p', trackId: 'a', noteId: 'n', changes: { pan: 'left' } }, defs) !== null) return 'a word for a pan was taken';
    if (applyEdit(s, { op: 'noteAdd', patternId: 'p', trackId: 'a', note: { id: 'm', start: 0, length: 24, pitch: 61, slide: null } }, defs) !== null) return 'a null slide was taken';
    applyEdit(s, /** @type {any} */ (undo), defs);
    applyEdit(s, { op: 'noteSet', patternId: 'p', trackId: 'a', noteId: 'n', changes: { release: 0.1 } }, defs);
    return n.pan === 0 && n.slide === 0 && n.release === 0.25 || JSON.stringify(n);
  });
  // Song format 9 to 10 (item 58): automation.
  check('format 9 to 10: the song gets an empty table of automation clips; nothing else changes', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'a', 'A', 2) }, defs);
    applyEdit(s, { op: 'patternAdd', pattern: createPattern('p', 'P', 16) }, defs);
    applyEdit(s, { op: 'noteAdd', patternId: 'p', trackId: 'a', note: { id: 'n', start: 24, length: 48, pitch: 60, pan: 0.5, slide: 30 } }, defs);
    applyEdit(s, { op: 'placeAdd', placement: { id: 'l', patternId: 'p', lane: 1, startStep: 16 } }, defs);
    const raw = asFormat9(s);
    const before = JSON.stringify(raw);
    const out = /** @type {any} */ (CONVERT_STEPS)[9](clone(raw), defs, { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 });
    const conv = convertSong(raw, defs);
    if (!conv || !out) return 'not converted';
    const back = clone(out);
    back.format = 9;
    delete back.autos;
    return out.format === 10 && conv.from === 9 && JSON.stringify(out.autos) === '{}' && JSON.stringify(raw) === before && JSON.stringify(back) === before || JSON.stringify(Object.keys(out));
  });
  check('format 9 opens converted as a new copy and comes out the same song as today\'s (hash for hash)', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Slides' }, defs);
    applyEdit(s, { op: 'trackAdd', track: Object.assign(createTrack(defs, 'synth', 'a', 'A', 2), { mixer: 3 }) }, defs);
    applyEdit(s, { op: 'patternAdd', pattern: createPattern('p', '', 16) }, defs);
    applyEdit(s, { op: 'noteAdd', patternId: 'p', trackId: 'a', note: { id: 'n', start: 0, length: 6, pitch: 50, release: 2 } }, defs);
    const o = openAnySong(asFormat9(s), defs, '0.005');
    if (!o.song || !o.converted) return 'did not open converted: ' + o.reason;
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Slides (from 0.005)' }, defs);
    return o.converted.from === 9 && o.song.name === 'Slides (from 0.005)' && hashSong(o.song) === hashSong(s) && songRefusal(asFormat9(s)) === 'old' || o.song.name;
  });
  check('the recorded format 9 song (tools/oldsongs/song9.json: the even pan law, notes with their own pan, release and slide) converts and keeps everything', () => {
    if (!song9) return 'tools/oldsongs/song9.json could not be read';
    const raw = clone(song9);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    const same = padsBack(clone(s), defs);
    delete same.autos;
    same.format = 9;
    same.name = raw.name;
    delete same.lanes;
    for (const p of Object.values(/** @type {Object<string, any>} */ (same.placements || {}))) delete p.muted;
    withoutNoteSemis(same);
    withoutEffectGen(same);
    same.tracks = withoutNewKnobs(withoutArpDefaults(same.tracks, defs), raw);
    const notes = Object.values(s.patterns).flatMap((/** @type {any} */ p) => Object.values(p.parts).flatMap((/** @type {any} */ part) => Object.values(part.notes)));
    return s.format === FORMAT && o.converted.from === 9 && JSON.stringify(s.autos) === '{}' && s.panLaw === 'even' && hashSong(same) === hashSong(raw) &&
      notes.some((/** @type {any} */ n) => n.slide > 0) && notes.some((/** @type {any} */ n) => n.pan !== 0) || 'something changed';
  });
  // ---- format 10 -> 11 (item 69: the arpeggiator)
  check('format 10 -> 11: every instrument gets its arp, Off with every setting at its default; nothing else changes; raw is left alone', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'a', 'A', 2) }, defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'K', 3) }, defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'm', 'M', 4) }, defs);
    const raw = asFormat10(s);
    const before = JSON.stringify(raw);
    const out = /** @type {any} */ (CONVERT_STEPS)[10](clone(raw), defs, { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 });
    const conv = convertSong(raw, defs);
    if (!conv || !out) return 'not converted';
    const plain = JSON.stringify(defaultArp(defs));
    const back = clone(out);
    back.format = 10;
    for (const t of Object.values(back.tracks)) delete /** @type {any} */ (t).arp;
    return out.format === 11 && conv.from === 10 && Object.values(out.tracks).every((/** @type {any} */ t) => JSON.stringify(t.arp) === plain) &&
      JSON.parse(plain).mode === 0 && JSON.stringify(raw) === before && JSON.stringify(back) === before || JSON.stringify(Object.keys(out));
  });
  check('format 10 opens converted as a new copy, named after play-test 0.006, and comes out the same song as today\'s (hash for hash)', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Arps later' }, defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'a', 'A', 2) }, defs);
    applyEdit(s, { op: 'patternAdd', pattern: createPattern('p', '', 16) }, defs);
    applyEdit(s, { op: 'noteAdd', patternId: 'p', trackId: 'a', note: { id: 'n', start: 0, length: 96, pitch: 50 } }, defs);
    const o = openAnySong(asFormat10(s), defs);
    if (!o.song || !o.converted) return 'did not open converted: ' + o.reason;
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Arps later (from 0.006)' }, defs);
    return o.converted.from === 10 && o.song.name === 'Arps later (from 0.006)' && hashSong(o.song) === hashSong(s) && songRefusal(asFormat10(s)) === 'old' || o.song.name;
  });
  check('the recorded format 10 song (tools/oldsongs/song10.json: song9.json with automation clips) converts and keeps everything, every arp Off', () => {
    if (!song10) return 'tools/oldsongs/song10.json could not be read';
    const raw = clone(song10);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    const same = padsBack(clone(s), defs);
    same.format = 10;
    same.name = raw.name;
    delete same.lanes;
    for (const p of Object.values(/** @type {Object<string, any>} */ (same.placements || {}))) delete p.muted;
    withoutNoteSemis(same);
    withoutEffectGen(same);
    same.tracks = withoutNewKnobs(withoutArpDefaults(same.tracks, defs), raw);
    const arpsOff = Object.values(s.tracks).every((/** @type {any} */ t) => t.arp && t.arp.mode === 0);
    return raw.format === 10 && s.format === FORMAT && o.converted.from === 10 && arpsOff && Object.keys(s.autos).length > 0 && hashSong(same) === hashSong(raw) || 'something changed';
  });
  // ---- format 11 -> 12 (item 78: the sound's name in the song; solo is each player's own)
  check('format 11 -> 12: every instrument gets an empty sound name; every solo (instruments and mixer tracks) comes in off; nothing else changes; raw is left alone', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'a', 'A', 2) }, defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'K', 3) }, defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'm', 'M', 4) }, defs);
    const raw = asFormat11(s);
    raw.tracks.a.solo = true;
    raw.mixer[2].solo = true;
    const before = JSON.stringify(raw);
    const out = /** @type {any} */ (CONVERT_STEPS)[11](clone(raw), defs, { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 });
    const conv = convertSong(raw, defs);
    if (!conv || !out) return 'not converted';
    const back = clone(out);
    back.format = 11;
    for (const t of Object.values(back.tracks)) delete /** @type {any} */ (t).preset;
    back.tracks.a.solo = true;
    back.mixer[2].solo = true;
    return out.format === 12 && conv.from === 11 && Object.values(out.tracks).every((/** @type {any} */ t) => JSON.stringify(t.preset) === '{"id":"","name":""}' && t.solo === false) &&
      out.mixer.every((/** @type {any} */ m) => m.solo === false) && JSON.stringify(raw) === before && JSON.stringify(back) === before || JSON.stringify(Object.keys(out));
  });
  check('format 11 opens converted as a new copy, named after play-test 0.006 (format 11 was never published past it), and comes out the same song as today\'s (hash for hash)', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Names later' }, defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'a', 'A', 2) }, defs);
    applyEdit(s, { op: 'arpSet', trackId: 'a', key: 'mode', value: 2 }, defs);
    const o = openAnySong(asFormat11(s), defs);
    if (!o.song || !o.converted) return 'did not open converted: ' + o.reason;
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Names later (from 0.006)' }, defs);
    return o.converted.from === 11 && o.song.name === 'Names later (from 0.006)' && hashSong(o.song) === hashSong(s) && songRefusal(asFormat11(s)) === 'old' || o.song.name;
  });
  check('the recorded format 11 song (tools/oldsongs/song11.json: song10.json with arps on and two solos) converts and keeps everything, every solo off, every sound name empty', () => {
    if (!song11) return 'tools/oldsongs/song11.json could not be read';
    const raw = clone(song11);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    const hadSolo = Object.values(raw.tracks).some((/** @type {any} */ t) => t.solo) && raw.mixer.some((/** @type {any} */ m) => m.solo);
    const soloOff = Object.values(s.tracks).every((/** @type {any} */ t) => !t.solo) && s.mixer.every((/** @type {any} */ m) => !m.solo);
    const arpsOn = Object.values(s.tracks).some((/** @type {any} */ t) => t.arp && t.arp.mode !== 0);
    const same = padsBack(clone(s), defs);
    same.format = 11;
    same.name = raw.name;
    delete same.lanes;
    for (const p of Object.values(/** @type {Object<string, any>} */ (same.placements || {}))) delete p.muted;
    withoutNoteSemis(same);
    withoutEffectGen(same);
    for (const id of Object.keys(same.tracks)) { delete same.tracks[id].preset; same.tracks[id].solo = raw.tracks[id].solo; }
    withoutNewKnobs(same.tracks, raw);
    same.mixer.forEach((/** @type {any} */ m, /** @type {number} */ n) => { m.solo = raw.mixer[n].solo; });
    return raw.format === 11 && s.format === FORMAT && o.converted.from === 11 && hadSolo && soloOff && arpsOn &&
      Object.values(s.tracks).every((/** @type {any} */ t) => JSON.stringify(t.preset) === '{"id":"","name":""}') && hashSong(withoutCurves(same)) === hashSong(raw) || 'something changed';
  });
  check('format 12 -> 13 gives every synth the straight velocity and note curves (no sound change) and the other instruments none, and changes nothing else', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'a', 'A', 2) }, defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'K', 3) }, defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'm', 'M', 4) }, defs);
    applyEdit(s, { op: 'modAdd', trackId: 'a', mod: { id: 'v1', source: 'vel', target: 'filter1.cutoff', amount: 0.5 } }, defs);
    const raw = asFormat12(s);
    const before = JSON.stringify(raw);
    const out = /** @type {any} */ (CONVERT_STEPS)[12](clone(raw), defs, { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 });
    const conv = convertSong(raw, defs);
    if (!conv || !out) return 'not converted';
    const straight = JSON.stringify({ points: [{ x: 0, y: 0, curve: 0 }, { x: 1, y: 1, curve: 0 }] });
    const n = defs.synth.curves.length;
    const back = clone(out);
    back.format = 12;
    for (const t of Object.values(back.tracks)) delete /** @type {any} */ (t).curves;
    return out.format === 13 && conv.from === 12 && n === 2 && out.tracks.a.curves.length === n && out.tracks.a.curves.every((/** @type {any} */ c) => JSON.stringify(c) === straight) &&
      out.tracks.k.curves.length === 0 && out.tracks.m.curves.length === 0 && JSON.stringify(raw) === before && JSON.stringify(back) === before &&
      hashSong(/** @type {any} */ (cleanSong(clone(conv.raw), defs))) === hashSong(s) || JSON.stringify(out.tracks.a.curves);
  });
  check('format 12 opens converted as a new copy, named after play-test 0.006, and comes out the same song as today\'s (hash for hash)', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Curves later' }, defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'a', 'A', 2) }, defs);
    const o = openAnySong(asFormat12(s), defs);
    if (!o.song || !o.converted) return 'did not open converted: ' + o.reason;
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Curves later (from 0.006)' }, defs);
    return o.converted.from === 12 && o.song.name === 'Curves later (from 0.006)' && hashSong(o.song) === hashSong(s) && songRefusal(asFormat12(s)) === 'old' || o.song.name;
  });
  check('the recorded format 12 song (tools/oldsongs/song12.json: song11.json with sound names, routes from Velocity and Note, unison stacks) converts and keeps everything, every synth with straight curves', () => {
    if (!song12) return 'tools/oldsongs/song12.json could not be read';
    const raw = clone(song12);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    const straight = JSON.stringify({ points: [{ x: 0, y: 0, curve: 0 }, { x: 1, y: 1, curve: 0 }] });
    const curvesOk = Object.values(s.tracks).every((/** @type {any} */ t) => t.kind === 'synth' ? t.curves.length === 2 && t.curves.every((/** @type {any} */ c) => JSON.stringify(c) === straight) : t.curves.length === 0);
    const routes = Object.values(s.tracks).some((/** @type {any} */ t) => t.mods.some((/** @type {any} */ m) => m.source === 'vel')) &&
      Object.values(s.tracks).some((/** @type {any} */ t) => t.mods.some((/** @type {any} */ m) => m.source === 'note'));
    const same = padsBack(clone(s), defs);
    same.format = 12;
    same.name = raw.name;
    delete same.lanes;
    for (const p of Object.values(/** @type {Object<string, any>} */ (same.placements || {}))) delete p.muted;
    withoutNoteSemis(same);
    withoutEffectGen(same);
    for (const id of Object.keys(same.tracks)) delete same.tracks[id].curves;
    // Batch 5a (inside format 13): every converted route is on, as it always sounded.
    const allOn = Object.values(s.tracks).every((/** @type {any} */ t) => t.mods.every((/** @type {any} */ m) => m.on === true));
    for (const id of Object.keys(same.tracks)) for (const m of same.tracks[id].mods) delete m.on;
    withoutNewKnobs(same.tracks, raw);
    return raw.format === 12 && s.format === FORMAT && o.converted.from === 12 && curvesOk && routes && allOn && hashSong(same) === hashSong(raw) || 'something changed';
  });
  check('format 13 -> 14 gives the song `lanes: {}` (no lane muted: every block plays as before) and changes nothing else', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'a', 'A', 2) }, defs);
    applyEdit(s, { op: 'patternAdd', pattern: createPattern('p', 'P', 16, 0) }, defs);
    applyEdit(s, { op: 'placeAdd', placement: { id: 'b1', patternId: 'p', lane: 3, startStep: 0 } }, defs);
    const raw = asFormat13(s);
    const before = JSON.stringify(raw);
    const out = /** @type {any} */ (CONVERT_STEPS)[13](clone(raw), defs, { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 });
    const conv = convertSong(raw, defs);
    if (!conv || !out) return 'not converted';
    const back = clone(out);
    back.format = 13;
    delete back.lanes;
    return out.format === 14 && conv.from === 13 && JSON.stringify(out.lanes) === '{}' && JSON.stringify(raw) === before && JSON.stringify(back) === before &&
      hashSong(/** @type {any} */ (cleanSong(clone(conv.raw), defs))) === hashSong(s) || JSON.stringify(out.lanes);
  });
  check('format 13 opens converted as a new copy, named after play-test 0.006, and comes out the same song as today\'s (hash for hash); a song of format 14 keeps its muted lanes', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Lanes later' }, defs);
    const o = openAnySong(asFormat13(s), defs);
    if (!o.song || !o.converted) return 'did not open converted: ' + o.reason;
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Lanes later (from 0.006)' }, defs);
    const m = createSong(defs);
    applyEdit(m, { op: 'laneSet', lane: 2, key: 'muted', value: true }, defs);
    applyEdit(m, { op: 'laneSet', lane: 31, key: 'muted', value: true }, defs);
    const kept = openAnySong(clone(m), defs);
    return o.converted.from === 13 && o.song.name === 'Lanes later (from 0.006)' && hashSong(o.song) === hashSong(s) && songRefusal(asFormat13(s)) === 'old' &&
      !!kept.song && kept.converted === null && JSON.stringify(kept.song.lanes) === '{"2":{"muted":true},"31":{"muted":true}}' || JSON.stringify([o.song.name, kept.song && kept.song.lanes]);
  });
  check('the recorded format 13 song (tools/oldsongs/song13.json: song12.json with drawn curves and blocks of one pattern over each other) converts and keeps everything, no lane muted', () => {
    if (!song13) return 'tools/oldsongs/song13.json could not be read';
    const raw = clone(song13);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    const same = padsBack(clone(s), defs);
    same.format = 13;
    same.name = raw.name;
    delete same.lanes;
    let played = true;
    for (const p of Object.values(/** @type {Object<string, any>} */ (same.placements))) { if (p.muted !== false) played = false; delete p.muted; }
    withoutNoteSemis(same);
    withoutEffectGen(same);
    const knobs = withoutItem134(same, raw, defs);
    if (knobs) return knobs;
    // Batch 5a: a route left without `on` opens switched on (`on: true`); the file had none.
    let allOn = true;
    for (const t of Object.values(/** @type {Object<string, any>} */ (same.tracks))) {
      for (const m of t.mods || []) { if (m.on !== true) allOn = false; delete m.on; }
    }
    const overlaps = !!s.placements.o1 && !!s.placements.o2;
    return raw.format === 13 && s.format === FORMAT && o.converted.from === 13 && JSON.stringify(s.lanes) === '{}' && overlaps && allOn && played && hashSong(same) === hashSong(raw) || 'something changed';
  });
  check('format 14 -> 15 gives every block `muted: false` (every block plays as before), keeps the muted lanes as they are, and changes nothing else', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'a', 'A', 2) }, defs);
    applyEdit(s, { op: 'patternAdd', pattern: createPattern('p', 'P', 16, 0) }, defs);
    applyEdit(s, { op: 'placeAdd', placement: { id: 'b1', patternId: 'p', lane: 3, startStep: 0 } }, defs);
    applyEdit(s, { op: 'placeAdd', placement: { id: 'b2', patternId: 'p', lane: 5, startStep: 16, name: 'Two', color: 4 } }, defs);
    applyEdit(s, { op: 'laneSet', lane: 5, key: 'muted', value: true }, defs);
    const raw = asFormat14(s);
    const before = JSON.stringify(raw);
    const out = /** @type {any} */ (CONVERT_STEPS)[14](clone(raw), defs, { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 });
    const conv = convertSong(raw, defs);
    if (!conv || !out) return 'not converted';
    const back = clone(out);
    back.format = 14;
    for (const p of Object.values(/** @type {Object<string, any>} */ (back.placements))) delete p.muted;
    withoutNoteSemis(back);
    withoutEffectGen(back);
    return out.format === 15 && conv.from === 14 && out.placements.b1.muted === false && out.placements.b2.muted === false &&
      JSON.stringify(out.lanes) === '{"5":{"muted":true}}' && JSON.stringify(raw) === before && JSON.stringify(back) === before &&
      hashSong(/** @type {any} */ (cleanSong(clone(conv.raw), defs))) === hashSong(s) || JSON.stringify(out.placements);
  });
  check('format 14 opens converted as a new copy, named after play-test 0.006, the same song as today\'s (hash for hash); a song of format 15 keeps its muted blocks and its lanes\' names and colours', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Names later' }, defs);
    const o = openAnySong(asFormat14(s), defs);
    if (!o.song || !o.converted) return 'did not open converted: ' + o.reason;
    applyEdit(s, { op: 'songSet', key: 'name', value: 'Names later (from 0.006)' }, defs);
    const m = createSong(defs);
    applyEdit(m, { op: 'patternAdd', pattern: createPattern('p', 'P', 16, 0) }, defs);
    applyEdit(m, { op: 'placeAdd', placement: { id: 'b1', patternId: 'p', lane: 2, startStep: 0, muted: true } }, defs);
    applyEdit(m, { op: 'laneSet', lane: 2, key: 'name', value: 'Hats' }, defs);
    applyEdit(m, { op: 'laneSet', lane: 31, key: 'color', value: 11 }, defs);
    const kept = openAnySong(clone(m), defs);
    return o.converted.from === 14 && o.song.name === 'Names later (from 0.006)' && hashSong(o.song) === hashSong(s) && songRefusal(asFormat14(s)) === 'old' &&
      !!kept.song && kept.converted === null && kept.song.placements.b1.muted === true && JSON.stringify(kept.song.lanes) === '{"2":{"name":"Hats"},"31":{"color":11}}' ||
      JSON.stringify([o.song.name, kept.song && kept.song.lanes]);
  });
  check('the recorded format 14 song (tools/oldsongs/song14.json: song13.json with lanes 2 and 6 muted) converts and keeps everything: every block plays, the muted lanes stay muted', () => {
    if (!song14) return 'tools/oldsongs/song14.json could not be read';
    const raw = clone(song14);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    const same = padsBack(clone(s), defs);
    same.format = 14;
    same.name = raw.name;
    let played = true;
    for (const p of Object.values(/** @type {Object<string, any>} */ (same.placements))) { if (p.muted !== false) played = false; delete p.muted; }
    withoutNoteSemis(same);
    withoutEffectGen(same);
    const knobs = withoutItem134(same, raw, defs);
    if (knobs) return knobs;
    return raw.format === 14 && s.format === FORMAT && o.converted.from === 14 && JSON.stringify(s.lanes) === '{"2":{"muted":true},"6":{"muted":true}}' && played &&
      hashSong(same) === hashSong(raw) || 'something changed: ' + JSON.stringify(s.lanes);
  });
  check('the recorded format 15 song (tools/oldsongs/song15.json: song14.json with block c1 muted) converts and keeps everything: every note plays at its own pitch, the muted block stays muted', () => {
    if (!song15) return 'tools/oldsongs/song15.json could not be read';
    const raw = clone(song15);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    let plain = 0;
    let notes = 0;
    for (const p of Object.values(/** @type {Object<string, any>} */ (s.patterns))) {
      for (const part of Object.values(/** @type {Object<string, any>} */ (p.parts))) {
        for (const n of Object.values(/** @type {Object<string, any>} */ (part.notes))) { notes++; if (n.semis === 0 && n.mute === false) plain++; }
      }
    }
    const same = padsBack(asFormat15(s), defs);
    same.name = raw.name;
    const knobs = withoutItem134(same, raw, defs);
    if (knobs) return knobs;
    // Format 17 (item 118): its distortion keeps the sound it had (sound version 1).
    const dist = s.mixer.flatMap((/** @type {any} */ m) => m.slots).filter((/** @type {any} */ f) => f && f.type === 'distortion');
    if (!dist.length || !dist.every((/** @type {any} */ f) => f.params.gen === 1)) return 'its distortion did not keep sound version 1';
    return raw.format === 15 && s.format === FORMAT && o.converted.from === 15 && notes > 0 && plain === notes && s.placements.c1.muted === true &&
      hashSong(same) === hashSong(raw) || 'something changed: ' + plain + ' of ' + notes + ' notes plain';
  });
  check('the recorded format 17 song (tools/oldsongs/song17.json: song15.json opened by the format 17 code, pattern "Keys" made 3 beats long) converts and keeps everything: every pattern Auto with its length kept', () => {
    if (!song17) return 'tools/oldsongs/song17.json could not be read';
    const raw = clone(song17);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    const pats = Object.values(/** @type {Object<string, any>} */ (s.patterns));
    const auto = pats.every((p) => p.fixedSteps === null && p.lengthSteps === raw.patterns[p.id].lengthSteps);
    const same = padsBack(clone(s), defs);
    same.name = raw.name;
    same.format = 17;
    for (const p of Object.values(/** @type {Object<string, any>} */ (same.patterns))) delete p.fixedSteps;
    // Item 118b came without a format of its own: an older delay or compressor opens with its new
    // knobs at their defaults (and the sound version each keeps); both sides compared without them.
    withoutEffectGen(same);
    const knobs = withoutItem134(same, raw, defs);
    if (knobs) return knobs;
    const rawBare = withoutEffectGen(clone(raw));
    return raw.format === 17 && s.format === FORMAT && o.converted.from === 17 && pats.length > 0 && auto && s.patterns.pk.lengthSteps === 12 &&
      hashSong(same) === hashSong(rawBare) || 'something changed';
  });
  check('the recorded format 18 song (tools/oldsongs/song18.json: tempo LFOs on a dotted and a triplet length, Delay and Rise, a Shared Once LFO, a looping volume envelope) converts and keeps everything: Delay and Rise stay in ms, every new knob at the value that changes nothing', () => {
    if (!song18) return 'tools/oldsongs/song18.json could not be read';
    const raw = clone(song18);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    const synths = Object.values(/** @type {Object<string, any>} */ (s.tracks)).filter((t) => t.kind === 'synth');
    const ms = synths.length === 3 && synths.every((t) => [1, 2, 3, 4, 5, 6].every((l) => t.params['lfo' + l + '.beatTimes'] === 0 && t.params['lfo' + l + '.loopStart'] === 1 &&
      t.params['lfo' + l + '.dir'] === 0 && t.params['lfo' + l + '.anchor'] === 0) && [1, 2, 3, 4].every((e) => t.params['env' + e + '.sync'] === 0 && t.params['env' + e + '.retrig'] === 0));
    const same = padsBack(clone(s), defs);
    same.name = raw.name;
    same.format = 18;
    const knobs = withoutItem134(same, raw, defs);
    if (knobs) return knobs;
    return raw.format === 18 && s.format === FORMAT && o.converted.from === 18 && ms && s.tracks.lead.params['lfo2.beats'] === 12 && s.tracks.pad.params['voice.ampEnv'] === 1 &&
      hashSong(same) === hashSong(raw) || 'something changed';
  });
  check('format 18 -> 19 fills in only the synth knobs with a "missing" value (an LFO\'s beatTimes: 0) and changes nothing else; a new synth has beatTimes on', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'a', 'A', 0) }, defs);
    const raw = clone(s);
    raw.format = 18;
    for (const k of Object.keys(raw.tracks.a.params)) if (k.endsWith('.beatTimes')) delete raw.tracks.a.params[k];
    const before = JSON.stringify(raw);
    const out = /** @type {any} */ (CONVERT_STEPS)[18](clone(raw), defs, { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 });
    const filled = Object.keys(out.tracks.a.params).filter((k) => !(k in raw.tracks.a.params));
    const back = clone(out);
    back.format = 18;
    for (const k of filled) delete back.tracks.a.params[k];
    return out.format === 19 && filled.length === defs.synth.lfoCount && filled.every((k) => k.endsWith('.beatTimes') && out.tracks.a.params[k] === 0) &&
      s.tracks.a.params['lfo1.beatTimes'] === 1 && JSON.stringify(raw) === before && JSON.stringify(back) === before || JSON.stringify(filled);
  });
  check('the recorded format 19 song (tools/oldsongs/song19.json: blocks trimmed from the left at odd steps, a block over one of its pattern, an automation block trimmed) converts and keeps everything: no block gets a part of a step', () => {
    if (!song19) return 'tools/oldsongs/song19.json could not be read';
    const raw = clone(song19);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    const fine = Object.values(/** @type {Object<string, any>} */ (s.placements)).filter((p) => 'startFine' in p || 'lengthFine' in p || 'offsetFine' in p);
    const same = padsBack(clone(s), defs);
    same.name = raw.name;
    same.format = 19;
    return raw.format === 19 && s.format === FORMAT && o.converted.from === 19 && fine.length === 0 && Object.keys(s.placements).length === Object.keys(raw.placements).length &&
      hashSong(same) === hashSong(raw) || 'something changed';
  });
  check('format 19 -> 20 leaves out any stray part-of-a-step field of a block (format 19 had none) and changes nothing else', () => {
    const s = createSong(defs);
    const raw = clone(s);
    raw.format = 19;
    raw.placements = { a: { id: 'a', patternId: 'p', lane: 0, startStep: 3, lengthSteps: 4, offsetSteps: 1, name: '', color: -1, muted: false } };
    const before = JSON.stringify(raw);
    const stray = clone(raw);
    stray.placements.a.startFine = 7;
    stray.placements.a.lengthFine = 'x';
    stray.placements.a.offsetFine = 3;
    const out = /** @type {any} */ (CONVERT_STEPS)[19](clone(raw), defs, { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 });
    const out2 = /** @type {any} */ (CONVERT_STEPS)[19](stray, defs, { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 });
    const back = clone(out);
    back.format = 19;
    const back2 = clone(out2);
    back2.format = 19;
    return out.format === 20 && JSON.stringify(raw) === before && JSON.stringify(back) === before && JSON.stringify(back2) === before || JSON.stringify(out2.placements);
  });
  check('the recorded format 20 song (tools/oldsongs/song20.json: its kit\'s twelve pads on the Acoustic Kit\'s sounds, ac-*) opens converted, every pad back on its own drum: the song is song19.json once more', () => {
    if (!song20) return 'tools/oldsongs/song20.json could not be read';
    if (!song19) return 'tools/oldsongs/song19.json could not be read';
    const raw = clone(song20);
    const before = JSON.stringify(raw);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    const o19 = openAnySong(clone(song19), defs);
    const s19 = /** @type {any} */ (o19.song);
    if (!s19) return 'song19.json did not open';
    const same = clone(s);
    same.name = s19.name;
    same.tracks.kit.preset = clone(s19.tracks.kit.preset);
    const acBefore = Object.keys(raw.tracks.kit.padSounds).filter((k) => String(raw.tracks.kit.padSounds[k].id).startsWith('ac-')).length;
    return raw.format === 20 && o.converted.from === 20 && s.format === FORMAT && acBefore === 12 && JSON.stringify(s.tracks.kit.padSounds) === '{}' &&
      JSON.stringify(raw) === before && hashSong(same) === hashSong(s19) || JSON.stringify(s.tracks.kit.padSounds);
  });
  check('format 20 -> 21 drops only the Acoustic Kit\'s sounds (builtin ac-*): a pad on another sound keeps it, a sampler on an ac-* sound gets none, nothing else changes', () => {
    const s = createSong(defs);
    const raw = clone(s);
    raw.format = 20;
    raw.tracks = {
      k: { id: 'k', kind: 'drums', params: { 'kick.level': 0.5 }, padSounds: { kick: { kind: 'builtin', id: 'ac-kick' }, snare: { kind: 'builtin', id: 'kick' }, rim: { kind: 'file', id: 'ac-0123' } } },
      m: { id: 'm', kind: 'sampler', params: {}, sound: { kind: 'builtin', id: 'ac-china' }, padSounds: {} },
      n: { id: 'n', kind: 'sampler', params: {}, sound: { kind: 'builtin', id: 'keys-pluck' }, padSounds: {} },
    };
    raw.trackOrder = ['k', 'm', 'n'];
    const before = JSON.stringify(raw);
    const out = /** @type {any} */ (CONVERT_STEPS)[20](clone(raw), defs, { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 });
    const want = clone(raw);
    want.format = 21;
    delete want.tracks.k.padSounds.kick;
    want.tracks.m.sound = null;
    return JSON.stringify(raw) === before && JSON.stringify(out) === JSON.stringify(want) || JSON.stringify(out.tracks);
  });
  // Item 149 (song format 22): 16 pads, regrouped. The 12 pads of format 21 in their old order.
  const PADS_21 = ['kick', 'snare', 'clap', 'rim', 'hatClosed', 'hatOpen', 'tomLow', 'tomMid', 'tomHigh', 'cymbal', 'bell', 'shaker'];
  const padIds = defs.drums.pads.map((p) => p.id);
  check('item 149: the recorded format 21 song (tools/oldsongs/song21.json: notes on all 12 pads, row lengths, pad names, a pad sound, pad knobs) opens converted: every drum note and row length is on the SAME pad (by id) at its new pitch; names, sounds and knobs stay with their pads; the 4 new pads get their defaults; other tracks untouched', () => {
    if (!song21) return 'tools/oldsongs/song21.json could not be read';
    const raw = clone(song21);
    const before = JSON.stringify(raw);
    const o = openAnySong(raw, defs);
    const s = /** @type {any} */ (o.song);
    if (!s || !o.converted) return 'did not open converted: ' + o.reason;
    /** @type {string[]} */
    const bad = [];
    let moved = 0;
    for (const pid of Object.keys(raw.patterns)) {
      for (const tid of Object.keys(raw.patterns[pid].parts || {})) {
        const was = raw.patterns[pid].parts[tid];
        const now = s.patterns[pid] && s.patterns[pid].parts[tid];
        if (!now) { bad.push(pid + '/' + tid + ' lost'); continue; }
        const drums = raw.tracks[tid].kind === 'drums';
        for (const nid of Object.keys(was.notes)) {
          const a = was.notes[nid], b = now.notes[nid];
          if (!b) { bad.push(pid + '/' + tid + '/' + nid + ' lost'); continue; }
          const want = drums ? 36 + padIds.indexOf(PADS_21[a.pitch - 36]) : a.pitch;
          if (b.pitch !== want) bad.push(pid + '/' + tid + '/' + nid + ' ' + a.pitch + '->' + b.pitch + ' (want ' + want + ')');
          if (drums && b.pitch !== a.pitch) moved++;
          const rest = clone(b); rest.pitch = a.pitch;
          if (JSON.stringify(rest) !== JSON.stringify(a)) bad.push(pid + '/' + nid + ' changed beyond its pitch');
        }
        for (const k of Object.keys(was.rowSteps || {})) {
          const want = drums ? String(36 + padIds.indexOf(PADS_21[Number(k) - 36])) : k;
          if (now.rowSteps[want] !== was.rowSteps[k]) bad.push(pid + '/' + tid + ' row ' + k + ' -> ' + want + ' lost');
        }
        if (Object.keys(now.rowSteps || {}).length !== Object.keys(was.rowSteps || {}).length) bad.push(pid + '/' + tid + ' row count');
      }
    }
    const kitWas = raw.tracks.kit, kitNow = s.tracks.kit;
    for (const k of Object.keys(kitWas.params)) if (kitNow.params[k] !== kitWas.params[k]) bad.push('param ' + k);
    for (const id of ['kick2', 'snare2', 'cymbal2', 'perc2']) {
      for (const d of defs.drums.params) if (d.id.startsWith(id + '.') && kitNow.params[d.id] !== d.default) bad.push('new pad param ' + d.id);
    }
    if (JSON.stringify(kitNow.padNames) !== JSON.stringify(kitWas.padNames)) bad.push('pad names ' + JSON.stringify(kitNow.padNames));
    if (JSON.stringify(kitNow.padSounds) !== JSON.stringify(kitWas.padSounds)) bad.push('pad sounds ' + JSON.stringify(kitNow.padSounds));
    return raw.format === 21 && o.converted.from === 21 && s.format === FORMAT && FORMAT === 22 && padIds.length === 16 && moved > 0 && bad.length === 0 &&
      JSON.stringify(raw) === before || (bad.slice(0, 8).join('; ') + ' (moved ' + moved + ')');
  });
  check('item 149: the 21 -> 22 step on its own: a drum note on each old pad moves to that pad\'s new pitch (kick 36 stays, snare 37 -> 38, shaker 47 -> 43 ...), a synth\'s notes and a part with no notes are untouched, the raw song is not changed', () => {
    const s = createSong(defs);
    const raw = clone(s);
    raw.format = 21;
    raw.tracks = { k: { id: 'k', kind: 'drums', params: {} }, y: { id: 'y', kind: 'synth', params: {} } };
    raw.trackOrder = ['k', 'y'];
    /** @type {any} */
    const notes = {};
    for (let i = 0; i < 12; i++) notes['n' + i] = { id: 'n' + i, start: i * 24, length: 24, pitch: 36 + i, vel: 0.8 };
    raw.patterns = { p: { id: 'p', parts: { k: { notes, rowSteps: { 37: 4, 47: 3 } }, y: { notes: { a: { id: 'a', start: 0, length: 24, pitch: 37, vel: 1 } }, rowSteps: { 37: 2 } } } } };
    const before = JSON.stringify(raw);
    const out = /** @type {any} */ (CONVERT_STEPS)[21](clone(raw), defs, { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 });
    const got = Object.keys(notes).map((k) => out.patterns.p.parts.k.notes[k].pitch);
    const want = PADS_21.map((id) => 36 + padIds.indexOf(id));
    return JSON.stringify(raw) === before && out.format === 22 && JSON.stringify(got) === JSON.stringify(want) && JSON.stringify(want) === JSON.stringify([36, 38, 40, 41, 42, 44, 45, 46, 47, 48, 50, 43]) &&
      JSON.stringify(out.patterns.p.parts.k.rowSteps) === JSON.stringify({ 38: 4, 43: 3 }) && out.patterns.p.parts.y.notes.a.pitch === 37 && out.patterns.p.parts.y.rowSteps[37] === 2 ||
      JSON.stringify({ got, rows: out.patterns.p.parts.k.rowSteps });
  });
  check('item 149: a format 22 song with notes on the 4 new pads (13 to 16) and their knobs and names survives save and open unchanged', () => {
    const s = createSong(defs);
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'Kit', 0) }, defs);
    applyEdit(s, { op: 'patternAdd', pattern: createPattern('p', 'P', 16) }, defs);
    const ok = [];
    for (let i = 0; i < 16; i++) ok.push(applyEdit(s, { op: 'noteAdd', patternId: 'p', trackId: 'k', note: { id: 'n' + i, start: i * 24, length: 24, pitch: 36 + i, vel: 0.9 } }, defs) !== null);
    ok.push(applyEdit(s, { op: 'paramSet', trackId: 'k', param: 'perc2.tune', value: 5 }, defs) !== null);
    ok.push(applyEdit(s, { op: 'padName', trackId: 'k', pad: 'cymbal2', name: 'Bell ride' }, defs) !== null);
    const again = cleanSong(JSON.parse(JSON.stringify(s)), defs);
    const n = again ? Object.keys(again.patterns.p.parts.k.notes).length : 0;
    return ok.every(Boolean) && !!again && n === 16 && hashSong(again) === hashSong(s) && again.tracks.k.params['perc2.tune'] === 5 && again.tracks.k.padNames.cymbal2 === 'Bell ride' ||
      JSON.stringify({ ok, n });
  });
  check('a song of today\'s format is not converted (openAnySong opens it as it is)', () => {
    const s = createSong(defs);
    const o = openAnySong(clone(s), defs);
    return !!o.song && o.converted === null && hashSong(o.song) === hashSong(s) && o.song.name === s.name;
  });
  return list;
}
