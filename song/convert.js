// convertSong(raw, defs): brings a song saved by an older play-test up to today's song format, as
// plain data, one small step per format number (1 -> 2 -> ... -> 21 -> 22). Plain data in,
// plain data out: no DOM, no audio, no clock. It never changes `raw`. The result is NOT trusted yet:
// the open path puts it through cleanSong (song/validate.js) like any other song.
//
// Which play-test saved which format: 0.001 = format 1, 0.002 = format 2, 0.003 = format 3,
// 0.004 and 0.005 = format 7. Formats 4, 5 and 6 were only ever on the test server between 0.003
// and 0.004; formats 8 and 9 only on test builds after 0.005 (they still said 0.005). 0.006 = format
// 10; formats 11 to 14 only on test builds after 0.006 (they still said 0.006, so FORMAT_PLAYTEST
// names 0.006 for them, as the title screen of the build that saved them did).
//
// The steps (each also says why the song sounds the same afterwards):
//   1 -> 2  swing used to be how late the off 16ths are, in steps (0..0.75). It is now an amount
//           (0..1) of the most the data allows (limits.swingMaxSteps): the old number is divided by
//           that. Track swing shares, note chance and repeat, row lengths: the defaults (nothing
//           to convert). (Taken over from play-test 0.003, where this step lived in validate.js.)
//   2 -> 3  nothing to convert: blocks got an offset, a name and a colour, the song got markers.
//   3 -> 4  the FL way. In format 3 a pattern belonged to one instrument, and "Pattern 2" meant the
//           pattern in clip grid slot 2 of each instrument (track.slots[1]). In format 4 a pattern
//           is one thing for the whole song with a part per instrument. So:
//           - Pattern N: the instruments' patterns of slot N become the parts of ONE song pattern
//             named "Pattern N". A song pattern has one length, so only the patterns of the most
//             common length go in (a tie: the length of the first instrument in the track list).
//             Row lengths cannot stand in for a different length without changing the sound (a
//             row with its own length cuts a long note where the pattern would not, and a row
//             length that does not divide the pattern comes round on other steps), so:
//           - A pattern of another length gets a pattern of its own, named after its instrument
//             ("Kite Pluck 2"), and so does a pattern that sat in no slot ("Kite Pluck Verse").
//           - Blocks: a format 3 block sat on an instrument's row and played that instrument only.
//             A format 4 block plays every instrument of its pattern. A block keeps "Pattern N" only
//             when no other instrument has notes there; otherwise it plays the instrument's own
//             pattern ("Kite Pluck 2", made for it), so no block starts playing an instrument where
//             the old song was silent. Lanes: one per old instrument row, in track order. A block
//             with the default colour gets its instrument's colour, as it was drawn before.
//           - Note ids, starts, lengths, chance, repeat and row lengths are kept as they were (the
//             chance roll is worked out from the note id, so the same hits play).
//           - The clip grid (track.slots) is gone: its clips are kept as the patterns above; how
//             many there were is counted in the report, so the screens can say so.
//   4 -> 5  the mixer. song.master becomes mixer track 0: its volume, and its effects in order from
//           the first slot on (each heard in full, mix 1). Every instrument plays into the master
//           (mixer 0). An instrument's own effects stay its own. One thing cannot be kept exactly:
//           a master effect that followed an INSTRUMENT (a pump that ducks under the kick).
//           A mixer slot can only follow a numbered mixer track, so that instrument now plays
//           into a mixer track of its own (the lowest free number) and the effect follows that.
//           It then hears the instrument after its volume and pan instead of before them, so it
//           may duck a little differently. The report counts these.
//   5 -> 6  every instrument gets `sound: null` and `padSounds: {}` (the sampler came in 6).
//   6 -> 7  the song gets an empty table of players' own sounds (`sounds: {}`).
//   7 -> 8  mixer routes. Every numbered mixer track gets one route, into the master with all of
//           its sound (`routes: [{ to: 0, amount: 1 }]`); the master gets none (`routes: []`).
//           That is exactly where every mixer track went before routes, so the song sounds the
//           same bit for bit (proven on a recorded format 7 song: tools/oldsongs/song7.json,
//           engine-check group "convert").
//   8 -> 9  the pan law and more values per note. The song gets `panLaw: 'old'`, the balance every
//           pan used up to format 8 (a sound in the middle 3 dB louder than one turned fully to one
//           side); new songs get 'even'. Every note gets `pan: 0`, `release: 1` and `slide: 0`: in
//           the middle (only its instrument's pan counts, as before), the instrument's own release,
//           no slide. So the song sounds the same bit for bit (proven on a recorded format 8 song:
//           tools/oldsongs/song8.json, with instrument, mixer, master, drum pad, oscillator and
//           sampler pans and routes, engine-check group "convert").
//   9 -> 10 automation. The song gets an empty table of automation clips (`autos: {}`). Nothing
//           moves by itself, so the song sounds the same bit for bit (proven on a recorded format 9
//           song: tools/oldsongs/song9.json, with the even pan law and notes with their own pan,
//           release and slide, engine-check group "convert").
//   10 -> 11 the arpeggiator (item 69). Every instrument gets `arp`, its arpeggiator's settings, at
//           their defaults: Direction Off. An arp that is off passes every note through untouched,
//           so the song sounds the same bit for bit (proven on a recorded format 10 song:
//           tools/oldsongs/song10.json, with automation, engine-check group "convert").
//   11 -> 12 two players and more (item 78). Every instrument gets `preset: { id: '', name: '' }`
//           (the name of its sound is not known; the screens show none), and every solo, of the
//           instruments and of the mixer tracks, is switched off: solo is each player's own now
//           and never in the song. Notes, knobs, routes and blocks are untouched, so the song
//           sounds the same bit for bit unless it was saved with something soloed: then
//           everything that solo silenced is heard again (solo it again to hear it as before).
//   12 -> 13 the drawn curves (batch 5b). Every synth gets `curves`: the data's starting shapes
//           (straight lines) for the sources "Velocity (curve)" and "Note (curve)"; drums and
//           samplers get `curves: []`. No route of an older song can use those sources (they did
//           not exist), so the song sounds the same bit for bit (proven on a recorded format 12
//           song: tools/oldsongs/song12.json, engine-check group "convert"; song-check group 13).
//   13 -> 14 lane mute (batch 4, item 17 E). The song gets `lanes: {}`: no lane muted, so every
//           block plays as before and the song sounds the same bit for bit (proven on a recorded
//           format 13 song with overlapping blocks of one pattern, item 73: tools/oldsongs/song13.json,
//           engine-check group "convert"; song-check group 13).
//   14 -> 15 block mute and lane names and colours (the last FL playlist bits). Every block gets
//           `muted: false`; the lanes stay as they were (a lane's name and colour are new keys that
//           a format 14 lane does not have: no name, no colour). Every block plays as before, so
//           the song sounds the same bit for bit (proven on a recorded format 14 song with two
//           muted lanes: tools/oldsongs/song14.json, engine-check group "convert"; song-check
//           group 13).
//   15 -> 16 per-step pitch and note mute (items 108 and 110). Every note gets `semis: 0` and
//           `mute: false`: it plays at its own pitch and plays, so the song sounds the same bit for
//           bit (proven on a recorded format 15 song with a muted block: tools/oldsongs/song15.json,
//           engine-check group "convert"; song-check group 13).
//   16 -> 17 effect sound versions (item 118). Every effect (an instrument's own and every mixer
//           slot's) whose type has a param with a "missing" value in data/effectParams.json (today:
//           the distortion's hidden "gen") gets that value when it lacks the param: gen 1, the
//           sound it always had, so the song sounds the same bit for bit (proven on the recorded
//           old songs: engine-check group "convert"; song-check group 13).
//   17 -> 18 a pattern length set by hand (item 126). Every pattern gets `fixedSteps: null` (Auto)
//           and keeps its lengthSteps, so it plays exactly as long as before and the song sounds
//           the same bit for bit (proven on a recorded format 17 song with a pattern made 3 beats
//           long: tools/oldsongs/song17.json, engine-check group "convert"; song-check group 13).
//           Its length is worked out again from what is in it at its next note edit, as before.
//   18 -> 19 envelopes and LFOs closer to what sound designers know (item 134). Every synth param
//           with a "missing" value in data/synthParams.json (today: each LFO's hidden "beatTimes")
//           gets that value when the synth lacks it: 0, so an LFO's Delay and Rise stay in
//           milliseconds even with Tempo on. Every other new param is filled in at its default by
//           cleanSong, and each default is the value that changes nothing (no bar lock, Forward,
//           no loop-back, envelope times in ms, no restart in legato). No macro has a name. The
//           song sounds the same bit for bit (proven on a recorded format 18 song with tempo LFOs on
//           a dotted and a triplet length, Delay and Rise, a Once LFO and a looping volume envelope:
//           tools/oldsongs/song18.json, engine-check group "convert"; song-check group 13).
//   19 -> 20 blocks at finer places (item 96). Nothing changes: a block of a format 19 song sits on
//           whole steps, so it gets no fine ticks (a stray startFine, lengthFine or offsetFine, which
//           format 19 never wrote, is dropped, so the block plays where format 19 played it). The song
//           sounds the same bit for bit (proven on a recorded format 19 song with blocks trimmed from
//           the left at odd steps, short ones, one under a block of the same pattern on a higher lane
//           and an automation block trimmed: tools/oldsongs/song19.json, engine-check group "convert";
//           song-check group 13).
//   20 -> 21 own drums (item 145). The recorded Acoustic Kit (item 123) is gone from the game (its
//           files are in archive/item123-acoustic-kit/): a drum pad whose sound is one of its built-in
//           sounds (a builtin id starting "ac-") loses that sound and plays its own drum again (its
//           Drum type, as a pad with no sound does), instead of the song failing to open. A sampler
//           on one of them gets no sound (sound: null). Every other song sounds the same bit for bit:
//           nothing else changes, and the new layered drum types are only added at the end of the
//           Drum list (proven on the recorded format 19 song and on a format 20 song with the
//           Acoustic Kit: tools/oldsongs/song20.json, engine-check group "convert"; song-check group 13).
//   21 -> 22 sixteen pads, regrouped (item 149). The drum machine went from 12 pads to 16 and its
//           pads were put in a new order, related sounds side by side (PADS_22 below). A drum note's
//           pitch is 36 + its pad's place, so on every drum track each note, and each row length
//           (rowSteps, by pitch), moves to the pitch of the same pad in the new order (PADS_21 ->
//           PADS_22, by pad id: a fixed table, so later changes to the data never change this
//           step). Everything else a pad has is kept by pad id and stays with it: its knobs
//           (track.params "<padId>.<param>"), its name (padNames), its bank sound (padSounds) and the
//           automation of its knobs. The four new pads get their defaults from cleanSong. A note on
//           a pitch that was no pad (none can be: cleanSong drops them) is left as it is. So every
//           hit is played by the same pad with the same settings as before (proven on the recorded
//           format 21 song: tools/oldsongs/song21.json, engine-check group "convert"; song-check
//           group 13).
//
// convertSong gives { raw, from, report } or null when the song is not shaped like a song of its
// format at all. songFiles.js decides what the player is told (CONVERT_TEXT, convertedNote).

/** @typedef {import('./song.js').Defs} Defs */

import { FORMAT, RANGES, DEFAULTS, MAX_ID_LENGTH, MAX_NAME_LENGTH, MAX_PATTERN_STEPS, TRACK_COLORS, clamp, isNumber, defaultArp, defaultCurve } from './song.js';

/**
 * What a conversion did that the player may want to know.
 * @typedef {Object} ConvertReport
 * @property {number} clips          filled clip grid slots of the old song (format 3 or older); the grid is gone,
 *                                   their patterns are kept
 * @property {number} sharedPatterns song patterns "Pattern N" made from the instruments' slot N
 * @property {number} ownPatterns    patterns of one instrument only ("Kite Pluck 2")
 * @property {number} followers      master effects that followed an instrument and now follow its own mixer track
 */

/**
 * The result of convertSong.
 * @typedef {Object} Converted
 * @property {any} raw              the song as plain data of today's format (not cleaned yet)
 * @property {number} from          the format it was saved in
 * @property {ConvertReport} report
 */

/** The play-test that saved each old song format, when the song does not say (formats 2, 4, 5 and
 *  6 were never published: 2 was a build before 0.002, and 4 to 6 builds that still said 0.003).
 *  A song file and a song in the library say which play-test wrote them (their header's
 *  `playtest`); playtestLabel prefers that: 0.002 saved format 3 too. */
export const FORMAT_PLAYTEST = Object.freeze({ 1: '0.001', 2: '0.002', 3: '0.003', 4: '0.003', 5: '0.003', 6: '0.003', 7: '0.004', 8: '0.005', 9: '0.005', 10: '0.006', 11: '0.006', 12: '0.006', 13: '0.006', 14: '0.006', 15: '0.007', 16: '0.007', 17: '0.007', 18: '0.009', 19: '0.010', 20: '0.012', 21: '0.012' });

/** Plain words for the screens. */
export const CONVERT_TEXT = Object.freeze({
  failed: 'This song from an older play-test is damaged, so it could not be brought up to date.',
});

/**
 * A plain object (not null, not an array).
 * @param {any} v
 * @returns {boolean}
 */
function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Own value of an object by key, or undefined (never the prototype's).
 * @param {any} obj
 * @param {string} key
 * @returns {any}
 */
function own(obj, key) {
  return isObj(obj) && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

/**
 * Own keys of an object, or [] for anything else.
 * @param {any} v
 * @returns {string[]}
 */
function keysOf(v) {
  return isObj(v) ? Object.keys(v) : [];
}

/**
 * A list, or [] for anything else.
 * @param {any} v
 * @returns {any[]}
 */
function listOf(v) {
  return Array.isArray(v) ? v : [];
}

/**
 * A deep copy of plain data (JSON values only).
 * @param {any} v
 * @returns {any}
 */
function copy(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

/**
 * A pattern's length in steps the way the edits read it (left out = 16, rounded, 1..1024), or -1
 * when it is not a number (the edits refuse such a pattern).
 * @param {any} p
 * @returns {number}
 */
function lengthOf(p) {
  const v = own(p, 'lengthSteps');
  if (v === undefined) return DEFAULTS.patternSteps;
  if (!isNumber(v)) return -1;
  return clamp(Math.round(v), 1, MAX_PATTERN_STEPS);
}

/**
 * True when a pattern (format 3) or a part has at least one note.
 * @param {any} p
 * @returns {boolean}
 */
function hasNotes(p) {
  return keysOf(own(p, 'notes')).length > 0;
}

/**
 * A name cut to the longest a name may be.
 * @param {string} s
 * @returns {string}
 */
function nameOf(s) {
  return s.length > MAX_NAME_LENGTH ? s.slice(0, MAX_NAME_LENGTH).trimEnd() : s;
}

/**
 * The tracks of a raw song in the order the song opens them (trackOrder first, then any track the
 * order forgot), only those of a kind the old format had, at most limits.maxTracks.
 * @param {any} raw
 * @param {Defs} defs
 * @returns {string[]}
 */
function oldTrackOrder(raw, defs) {
  /** @type {string[]} */
  const out = [];
  /** @type {Set<string>} */
  const seen = new Set();
  const tracks = raw.tracks;
  /** @type {any[]} */
  const ids = listOf(raw.trackOrder).concat(keysOf(tracks));
  for (const id of ids) {
    if (out.length >= defs.limits.maxTracks) break;
    if (typeof id !== 'string' || seen.has(id)) continue;
    const t = own(tracks, id);
    if (t === undefined) continue;
    seen.add(id);
    if (isObj(t) && (t.kind === 'synth' || t.kind === 'drums')) out.push(id);
  }
  return out;
}

/**
 * A pattern id that is not in use yet, made from a wish.
 * @param {string} wish
 * @param {Set<string>} used   ids in use; the new one is added
 * @returns {string}
 */
function freshId(wish, used) {
  let id = wish.slice(0, MAX_ID_LENGTH);
  for (let k = 2; used.has(id); k++) id = (wish.slice(0, MAX_ID_LENGTH - 6) + '-' + k).slice(0, MAX_ID_LENGTH);
  used.add(id);
  return id;
}

// ---------------------------------------------------------------- the steps

/**
 * 1 -> 2: swing in steps becomes an amount of the most the data allows.
 * @param {any} raw
 * @param {Defs} defs
 * @returns {any}
 */
function oneToTwo(raw, defs) {
  const max = defs.limits.swingMaxSteps;
  const old = isNumber(raw.swing) ? Math.max(0, raw.swing) : 0;
  const swing = max > 0 ? clamp(old / max, RANGES.swing.min, RANGES.swing.max) : 0;
  return Object.assign({}, raw, { format: 2, swing });
}

/**
 * 2 -> 3: nothing to convert (the new fields have defaults that change nothing).
 * @param {any} raw
 * @returns {any}
 */
function twoToThree(raw) {
  return Object.assign({}, raw, { format: 3 });
}

/**
 * 3 -> 4: patterns of one instrument become song patterns with parts; blocks go on lanes; the clip
 * grid goes. See the top of this file.
 * @param {any} raw
 * @param {Defs} defs
 * @param {ConvertReport} report
 * @returns {any}
 */
function threeToFour(raw, defs, report) {
  const order = oldTrackOrder(raw, defs);
  const tracks = raw.tracks;
  const lane = new Map(order.map((id, i) => [id, i]));
  // The old patterns that can be opened: an object, a usable length, of a track that is opened.
  /** @type {Map<string, any>} */
  const oldPats = new Map();
  for (const pid of keysOf(raw.patterns)) {
    const p = raw.patterns[pid];
    if (!isObj(p) || typeof p.trackId !== 'string' || !lane.has(p.trackId) || lengthOf(p) < 0) continue;
    oldPats.set(pid, p);
  }
  // Pattern numbers: the first clip grid slot a pattern of the track sits in.
  /** @type {Map<string, number>} */
  const number = new Map();
  /** @type {Map<number, string[]>} slot -> old pattern ids, in track order */
  const groups = new Map();
  let clips = 0;
  for (const tid of order) {
    const slots = listOf(own(tracks[tid], 'slots'));
    for (let slot = 0; slot < slots.length; slot++) {
      const pid = slots[slot];
      if (typeof pid !== 'string' || pid === '' || !oldPats.has(pid) || oldPats.get(pid).trackId !== tid) continue;
      clips += 1;
      if (number.has(pid)) continue;
      number.set(pid, slot);
      if (!groups.has(slot)) groups.set(slot, []);
      /** @type {string[]} */ (groups.get(slot)).push(pid);
    }
  }
  // Which placements play which old pattern (only of patterns that open).
  /** @type {Map<string, number>} */
  const used = new Map();
  for (const lid of keysOf(raw.placements)) {
    const pl = raw.placements[lid];
    const pid = own(pl, 'patternId');
    if (typeof pid === 'string' && oldPats.has(pid)) used.set(pid, (used.get(pid) || 0) + 1);
  }

  const ids = new Set(oldPats.keys());
  /** @type {Object<string, any>} */
  const patterns = {};
  /** @type {string[]} */
  const patternOrder = [];
  /** @type {Map<string, string>} old pattern id -> the song pattern its blocks play */
  const blockPattern = new Map();
  /**
   * A part made from an old pattern: its notes and row lengths, copied as they were.
   * @param {any} p
   * @returns {{notes: any, rowSteps: any}}
   */
  const partOf = (p) => ({ notes: copy(isObj(p.notes) ? p.notes : {}), rowSteps: copy(isObj(p.rowSteps) ? p.rowSteps : {}) });
  /**
   * A pattern of one instrument only, under the old pattern's own id.
   * @param {string} pid
   * @param {string} label   what follows the instrument's name
   * @returns {void}
   */
  const ownPattern = (pid, label) => {
    const p = oldPats.get(pid);
    const t = tracks[p.trackId];
    const tname = typeof t.name === 'string' && t.name !== '' ? t.name : 'Instrument';
    const color = isNumber(t.color) ? clamp(Math.round(t.color), 0, TRACK_COLORS - 1) : -1;
    /** @type {Object<string, any>} */
    const parts = {};
    if (hasNotes(p) || keysOf(p.rowSteps).length > 0) parts[p.trackId] = partOf(p);
    patterns[pid] = { id: pid, name: nameOf(tname + ' ' + label), color, lengthSteps: lengthOf(p), parts };
    patternOrder.push(pid);
    blockPattern.set(pid, pid);
    report.ownPatterns += 1;
  };

  for (const slot of [...groups.keys()].sort((a, b) => a - b)) {
    const members = /** @type {string[]} */ (groups.get(slot));
    // The most common length (a tie: the first instrument's).
    /** @type {Map<number, number>} */
    const counts = new Map();
    for (const pid of members) { const len = lengthOf(oldPats.get(pid)); counts.set(len, (counts.get(len) || 0) + 1); }
    let len = lengthOf(oldPats.get(members[0]));
    for (const [l, c] of counts) if (c > /** @type {number} */ (counts.get(len))) len = l;
    const inside = members.filter((pid) => lengthOf(oldPats.get(pid)) === len);
    const id = freshId('pattern-' + (slot + 1), ids);
    /** @type {Object<string, any>} */
    const parts = {};
    for (const pid of inside) {
      const p = oldPats.get(pid);
      if (hasNotes(p) || keysOf(p.rowSteps).length > 0) parts[p.trackId] = partOf(p);
    }
    patterns[id] = { id, name: 'Pattern ' + (slot + 1), color: -1, lengthSteps: len, parts };
    patternOrder.push(id);
    report.sharedPatterns += 1;
    for (const pid of members) {
      // Another instrument with notes in "Pattern N" would start playing in this pattern's blocks.
      const others = inside.some((q) => q !== pid && hasNotes(oldPats.get(q)));
      if (!inside.includes(pid) || (used.has(pid) && others)) ownPattern(pid, String(slot + 1));
      else blockPattern.set(pid, id);
    }
  }
  // Patterns that sat in no slot: their own pattern, named after the instrument and the old name.
  for (const tid of order) {
    for (const [pid, p] of oldPats) {
      if (p.trackId !== tid || number.has(pid)) continue;
      ownPattern(pid, typeof p.name === 'string' && p.name !== '' ? p.name : 'pattern');
    }
  }

  // Blocks: on the lane of their instrument's row, playing the pattern chosen above.
  /** @type {Object<string, any>} */
  const placements = {};
  for (const lid of keysOf(raw.placements)) {
    const pl = raw.placements[lid];
    if (!isObj(pl) || typeof pl.patternId !== 'string' || !blockPattern.has(pl.patternId)) continue;
    const tid = oldPats.get(pl.patternId).trackId;
    const out = Object.assign({}, copy(pl), { patternId: blockPattern.get(pl.patternId), lane: /** @type {number} */ (lane.get(tid)) });
    delete out.trackId;
    const t = tracks[tid];
    if (!(isNumber(out.color) && out.color >= 0) && isNumber(t.color)) out.color = clamp(Math.round(t.color), 0, TRACK_COLORS - 1);
    placements[lid] = out;
  }

  /** @type {Object<string, any>} */
  const newTracks = {};
  for (const tid of keysOf(tracks)) {
    const t = copy(tracks[tid]);
    if (isObj(t)) delete t.slots;
    newTracks[tid] = t;
  }
  report.clips += clips;
  const out = Object.assign({}, raw, { format: 4, tracks: newTracks, trackOrder: order.slice(), patternOrder, patterns, placements });
  return out;
}

/**
 * 4 -> 5: the master becomes mixer track 0; every instrument plays into it. A master effect that
 * followed an instrument: that instrument gets a mixer track of its own, and the effect follows it.
 * @param {any} raw
 * @param {Defs} defs
 * @param {ConvertReport} report
 * @returns {any}
 */
function fourToFive(raw, defs, report) {
  const master = isObj(raw.master) ? raw.master : {};
  /** @type {Object<string, any>} */
  const tracks = {};
  for (const tid of keysOf(raw.tracks)) {
    const t = copy(raw.tracks[tid]);
    if (isObj(t)) t.mixer = 0;
    tracks[tid] = t;
  }
  const mixerCount = defs.limits.mixerTracks;
  /** @type {any[]} */
  const mixer = [{ volume: own(master, 'volume') }];
  /** @type {Map<string, number>} track id -> its own mixer track */
  const routed = new Map();
  /** @type {any[]} */
  const slots = [];
  for (const fx of listOf(own(master, 'effects'))) {
    if (slots.length >= defs.limits.mixerSlots) break;
    if (!isObj(fx)) continue;
    const slot = Object.assign(copy(fx), { mix: 1, link: '' });
    const link = fx.link;
    if (typeof link === 'string' && link !== '' && isObj(tracks[link])) {
      if (!routed.has(link) && routed.size < mixerCount) {
        const n = routed.size + 1;
        routed.set(link, n);
        tracks[link].mixer = n;
        mixer[n] = { volume: 1 };
      }
      if (routed.has(link)) { slot.link = String(routed.get(link)); report.followers += 1; }
    }
    slots.push(slot);
  }
  mixer[0].slots = slots;
  for (let i = 0; i < mixer.length; i++) if (mixer[i] === undefined) mixer[i] = {};
  const out = Object.assign({}, raw, { format: 5, tracks, mixer });
  delete out.master;
  return out;
}

/**
 * 5 -> 6: every instrument gets no sound of its own and no pad sounds.
 * @param {any} raw
 * @returns {any}
 */
function fiveToSix(raw) {
  /** @type {Object<string, any>} */
  const tracks = {};
  for (const tid of keysOf(raw.tracks)) {
    const t = raw.tracks[tid];
    tracks[tid] = isObj(t) ? Object.assign({}, t, { sound: null, padSounds: {} }) : t;
  }
  return Object.assign({}, raw, { format: 6, tracks });
}

/**
 * 6 -> 7: an empty table of players' own sounds.
 * @param {any} raw
 * @returns {any}
 */
function sixToSeven(raw) {
  return Object.assign({}, raw, { format: 7, sounds: {} });
}

/**
 * 7 -> 8: every numbered mixer track gets one route, into the master with all of its sound; the
 * master gets none. (A mixer list that is not a list is left as it is: cleanSong then makes the
 * default mixer, which has the same routes.)
 * @param {any} raw
 * @returns {any}
 */
function sevenToEight(raw) {
  if (!Array.isArray(raw.mixer)) return Object.assign({}, raw, { format: 8 });
  const mixer = raw.mixer.map((/** @type {any} */ mt, /** @type {number} */ n) =>
    isObj(mt) ? Object.assign({}, mt, { routes: n === 0 ? [] : [{ to: 0, amount: 1 }] }) : mt);
  return Object.assign({}, raw, { format: 8, mixer });
}

/**
 * 8 -> 9: the old pan law, and every note in the middle, with its instrument's own release and no
 * slide. (Parts and notes that are not shaped like ones are left as they are: cleanSong then drops
 * them or gives them the same defaults.)
 * @param {any} raw
 * @returns {any}
 */
function eightToNine(raw) {
  /** @type {any} */
  const patterns = {};
  for (const pid of keysOf(raw.patterns)) {
    const p = raw.patterns[pid];
    if (!isObj(p) || !isObj(p.parts)) { patterns[pid] = p; continue; }
    /** @type {any} */
    const parts = {};
    for (const tid of keysOf(p.parts)) {
      const part = p.parts[tid];
      if (!isObj(part) || !isObj(part.notes)) { parts[tid] = part; continue; }
      /** @type {any} */
      const notes = {};
      for (const nid of keysOf(part.notes)) {
        const n = part.notes[nid];
        notes[nid] = isObj(n) ? Object.assign({}, n, { pan: DEFAULTS.notePan, release: DEFAULTS.noteRelease, slide: DEFAULTS.noteSlide }) : n;
      }
      parts[tid] = Object.assign({}, part, { notes });
    }
    patterns[pid] = Object.assign({}, p, { parts });
  }
  return Object.assign({}, raw, { format: 9, panLaw: DEFAULTS.oldPanLaw, patterns: isObj(raw.patterns) ? patterns : raw.patterns });
}

/**
 * 9 -> 10: an empty table of automation clips (nothing moves by itself).
 * @param {any} raw
 * @returns {any}
 */
function nineToTen(raw) {
  return Object.assign({}, raw, { format: 10, autos: {} });
}

/**
 * 10 -> 11: every instrument's arpeggiator, at its defaults (Off). (Tracks that are not shaped like
 * ones are left as they are: cleanSong then drops them or gives them the same defaults.)
 * @param {any} raw
 * @param {Defs} defs
 * @returns {any}
 */
function tenToEleven(raw, defs) {
  if (!isObj(raw.tracks)) return Object.assign({}, raw, { format: 11 });
  /** @type {any} */
  const tracks = {};
  for (const id of keysOf(raw.tracks)) {
    const t = raw.tracks[id];
    tracks[id] = isObj(t) ? Object.assign({}, t, { arp: defaultArp(defs) }) : t;
  }
  return Object.assign({}, raw, { format: 11, tracks });
}

/**
 * 11 -> 12 (item 78): every instrument's sound name not known (`preset` ''), every solo off (solo is
 * each player's own now, never in the song).
 * @param {any} raw
 * @returns {any}
 */
function elevenToTwelve(raw) {
  /** @type {any} */
  const tracks = {};
  for (const id of keysOf(raw.tracks)) {
    const t = raw.tracks[id];
    tracks[id] = isObj(t) ? Object.assign({}, t, { preset: { id: '', name: '' }, solo: false }) : t;
  }
  const mixer = Array.isArray(raw.mixer) ? raw.mixer.map((/** @type {any} */ m) => (isObj(m) ? Object.assign({}, m, { solo: false }) : m)) : raw.mixer;
  return Object.assign({}, raw, { format: 12, tracks, mixer });
}

/**
 * 12 -> 13 (batch 5b): every synth's drawn curves at the data's starting shapes; other kinds none.
 * (Tracks that are not shaped like ones are left as they are: cleanSong then drops them or gives
 * them the same defaults.)
 * @param {any} raw
 * @param {Defs} defs
 * @returns {any}
 */
function twelveToThirteen(raw, defs) {
  if (!isObj(raw.tracks)) return Object.assign({}, raw, { format: 13 });
  /** @type {any} */
  const tracks = {};
  for (const id of keysOf(raw.tracks)) {
    const t = raw.tracks[id];
    if (!isObj(t)) { tracks[id] = t; continue; }
    const curves = [];
    if (t.kind === 'synth') for (let i = 0; i < (defs.synth.curves || []).length; i++) curves.push(defaultCurve(defs, i));
    tracks[id] = Object.assign({}, t, { curves });
  }
  return Object.assign({}, raw, { format: 13, tracks });
}

/**
 * 13 -> 14 (batch 4, item 17 E): the playlist lanes' own data, none yet (no lane muted).
 * @param {any} raw
 * @returns {any}
 */
function thirteenToFourteen(raw) {
  return Object.assign({}, raw, { format: 14, lanes: {} });
}

/**
 * 14 -> 15 (the last FL playlist bits): every block plays (muted: false); the lanes keep their
 * mutes and have no name or colour of their own yet.
 * @param {any} raw
 * @returns {any}
 */
function fourteenToFifteen(raw) {
  if (!isObj(raw.placements)) return Object.assign({}, raw, { format: 15 });
  /** @type {Object<string, any>} */
  const placements = {};
  for (const id of Object.keys(raw.placements)) {
    const p = raw.placements[id];
    placements[id] = isObj(p) ? Object.assign({}, p, { muted: false }) : p;
  }
  return Object.assign({}, raw, { format: 15, placements });
}

/**
 * 15 -> 16 (items 108 and 110): every note plays at its own pitch (semis: 0) and plays (mute: false).
 * @param {any} raw
 * @returns {any}
 */
function fifteenToSixteen(raw) {
  /** @type {any} */
  const patterns = {};
  for (const pid of keysOf(raw.patterns)) {
    const p = raw.patterns[pid];
    if (!isObj(p) || !isObj(p.parts)) { patterns[pid] = p; continue; }
    /** @type {any} */
    const parts = {};
    for (const tid of keysOf(p.parts)) {
      const part = p.parts[tid];
      if (!isObj(part) || !isObj(part.notes)) { parts[tid] = part; continue; }
      /** @type {any} */
      const notes = {};
      for (const nid of keysOf(part.notes)) {
        const n = part.notes[nid];
        notes[nid] = isObj(n) ? Object.assign({}, n, { semis: DEFAULTS.noteSemis, mute: DEFAULTS.noteMute }) : n;
      }
      parts[tid] = Object.assign({}, part, { notes });
    }
    patterns[pid] = Object.assign({}, p, { parts });
  }
  return Object.assign({}, raw, { format: 16, patterns: isObj(raw.patterns) ? patterns : raw.patterns });
}

/**
 * One stored effect with every param that has a "missing" value filled in with it (when absent).
 * @param {any} fx
 * @param {Defs} defs
 * @returns {any}
 */
function effectWithMissing(fx, defs) {
  if (!isObj(fx) || typeof fx.type !== 'string' || !defs || !defs.effects || !Object.prototype.hasOwnProperty.call(defs.effects.types, fx.type)) return fx;
  /** @type {any} */
  let params = null;
  for (const def of defs.effects.types[fx.type].params) {
    if (def.missing === undefined) continue;
    const had = isObj(fx.params) ? fx.params : {};
    if (Object.prototype.hasOwnProperty.call(had, def.id)) continue;
    if (!params) params = Object.assign({}, had);
    params[def.id] = def.missing;
  }
  return params ? Object.assign({}, fx, { params }) : fx;
}

/**
 * 16 -> 17 (item 118): every effect keeps its sound version (see the top of the file).
 * @param {any} raw
 * @param {Defs} defs
 * @returns {any}
 */
function sixteenToSeventeen(raw, defs) {
  /** @type {any} */
  const tracks = {};
  for (const tid of keysOf(raw.tracks)) {
    const t = raw.tracks[tid];
    tracks[tid] = isObj(t) && Array.isArray(t.effects) ? Object.assign({}, t, { effects: t.effects.map((/** @type {any} */ fx) => effectWithMissing(fx, defs)) }) : t;
  }
  const mixer = Array.isArray(raw.mixer)
    ? raw.mixer.map((/** @type {any} */ mt) => (isObj(mt) && Array.isArray(mt.slots) ? Object.assign({}, mt, { slots: mt.slots.map((/** @type {any} */ fx) => effectWithMissing(fx, defs)) }) : mt))
    : raw.mixer;
  return Object.assign({}, raw, { format: 17, tracks: isObj(raw.tracks) ? tracks : raw.tracks, mixer });
}

/**
 * 17 -> 18 (item 126): every pattern is Auto (fixedSteps null) and keeps its length.
 * @param {any} raw
 * @returns {any}
 */
function seventeenToEighteen(raw) {
  /** @type {any} */
  const patterns = {};
  for (const pid of keysOf(raw.patterns)) {
    const p = raw.patterns[pid];
    patterns[pid] = isObj(p) ? Object.assign({}, p, { fixedSteps: null }) : p;
  }
  return Object.assign({}, raw, { format: 18, patterns: isObj(raw.patterns) ? patterns : raw.patterns });
}

/**
 * 18 -> 19 (item 134): every synth gets its params' "missing" values (see the top of the file).
 * @param {any} raw
 * @param {Defs} defs
 * @returns {any}
 */
function eighteenToNineteen(raw, defs) {
  const list = defs && defs.synth && Array.isArray(defs.synth.params) ? defs.synth.params.filter((d) => d.missing !== undefined) : [];
  /** @type {any} */
  const tracks = {};
  for (const tid of keysOf(raw.tracks)) {
    const t = raw.tracks[tid];
    if (!isObj(t) || t.kind !== 'synth' || !isObj(t.params) || list.length === 0) { tracks[tid] = t; continue; }
    /** @type {any} */
    const params = Object.assign({}, t.params);
    for (const def of list) if (!Object.prototype.hasOwnProperty.call(params, def.id)) params[def.id] = def.missing;
    tracks[tid] = Object.assign({}, t, { params });
  }
  return Object.assign({}, raw, { format: 19, tracks: isObj(raw.tracks) ? tracks : raw.tracks });
}

/**
 * 19 -> 20 (item 96): blocks keep their whole-step places (see the top of the file).
 * @param {any} raw
 * @returns {any}
 */
function nineteenToTwenty(raw) {
  /** @type {any} */
  const placements = {};
  for (const id of keysOf(raw.placements)) {
    const pl = raw.placements[id];
    if (!isObj(pl)) { placements[id] = pl; continue; }
    /** @type {any} */
    const clean = Object.assign({}, pl);
    delete clean.startFine;
    delete clean.lengthFine;
    delete clean.offsetFine;
    placements[id] = clean;
  }
  return Object.assign({}, raw, { format: 20, placements: isObj(raw.placements) ? placements : raw.placements });
}

/**
 * A sound reference to one of the recorded Acoustic Kit's built-in sounds (item 123, taken out in 145).
 * @param {any} ref
 * @returns {boolean}
 */
function isAcousticRef(ref) {
  return isObj(ref) && ref.kind === 'builtin' && typeof ref.id === 'string' && ref.id.startsWith('ac-');
}

/**
 * 20 -> 21 (item 145): pads and samplers on the recorded Acoustic Kit's sounds (see the top of the file).
 * @param {any} raw
 * @returns {any}
 */
function twentyToTwentyOne(raw) {
  /** @type {any} */
  const tracks = {};
  for (const tid of keysOf(raw.tracks)) {
    const t = raw.tracks[tid];
    if (!isObj(t)) { tracks[tid] = t; continue; }
    let out = t;
    if (isObj(t.padSounds) && Object.keys(t.padSounds).some((k) => isAcousticRef(t.padSounds[k]))) {
      /** @type {any} */
      const pads = {};
      for (const k of Object.keys(t.padSounds)) if (!isAcousticRef(t.padSounds[k])) pads[k] = t.padSounds[k];
      out = Object.assign({}, out, { padSounds: pads });
    }
    if (isAcousticRef(t.sound)) out = Object.assign({}, out, { sound: null });
    tracks[tid] = out;
  }
  return Object.assign({}, raw, { format: 21, tracks: isObj(raw.tracks) ? tracks : raw.tracks });
}

/** Item 149: the drum pads of format 21 and older, in their order (pitch 36 + place). Fixed. */
const PADS_21 = Object.freeze(['kick', 'snare', 'clap', 'rim', 'hatClosed', 'hatOpen', 'tomLow', 'tomMid', 'tomHigh', 'cymbal', 'bell', 'shaker']);

/** Item 149: the drum pads of format 22, in their order (pitch 36 + place). Fixed. */
const PADS_22 = Object.freeze(['kick', 'kick2', 'snare', 'snare2', 'clap', 'rim', 'hatClosed', 'shaker', 'hatOpen', 'tomLow', 'tomMid', 'tomHigh', 'cymbal', 'cymbal2', 'bell', 'perc2']);

/**
 * Item 149: a format 21 drum pitch as the same pad's pitch in format 22 (any other pitch as it is).
 * @param {number} pitch
 * @returns {number}
 */
function padPitch22(pitch) {
  if (typeof pitch !== 'number' || !Number.isInteger(pitch)) return pitch;
  const pad = PADS_21[pitch - 36];
  return pad === undefined ? pitch : 36 + PADS_22.indexOf(pad);
}

/**
 * 21 -> 22 (item 149): drum notes and drum row lengths move to their pad's new pitch (see the top of the file).
 * @param {any} raw
 * @returns {any}
 */
function twentyOneToTwentyTwo(raw) {
  /** @type {Object<string, boolean>} */
  const drums = {};
  for (const tid of keysOf(raw.tracks)) if (isObj(raw.tracks[tid]) && raw.tracks[tid].kind === 'drums') drums[tid] = true;
  /** @type {any} */
  const patterns = {};
  for (const pid of keysOf(raw.patterns)) {
    const p = raw.patterns[pid];
    if (!isObj(p) || !isObj(p.parts)) { patterns[pid] = p; continue; }
    /** @type {any} */
    const parts = {};
    for (const tid of Object.keys(p.parts)) {
      const part = p.parts[tid];
      if (!Object.prototype.hasOwnProperty.call(drums, tid) || !isObj(part)) { parts[tid] = part; continue; }
      /** @type {any} */
      const out = Object.assign({}, part);
      if (isObj(part.notes)) {
        /** @type {any} */
        const notes = {};
        for (const nid of Object.keys(part.notes)) {
          const n = part.notes[nid];
          notes[nid] = isObj(n) ? Object.assign({}, n, { pitch: padPitch22(n.pitch) }) : n;
        }
        out.notes = notes;
      }
      if (isObj(part.rowSteps)) {
        /** @type {any} */
        const rows = {};
        for (const k of Object.keys(part.rowSteps)) {
          const pitch = Number(k);
          rows[String(Number.isInteger(pitch) && String(pitch) === k ? padPitch22(pitch) : k)] = part.rowSteps[k];
        }
        out.rowSteps = rows;
      }
      parts[tid] = out;
    }
    patterns[pid] = Object.assign({}, p, { parts });
  }
  return Object.assign({}, raw, { format: 22, patterns: isObj(raw.patterns) ? patterns : raw.patterns });
}

/**
 * The steps by the format they start from.
 * @type {Object<number, (raw: any, defs: Defs, report: ConvertReport) => any>}
 */
export const CONVERT_STEPS = Object.freeze({ 1: oneToTwo, 2: twoToThree, 3: threeToFour, 4: fourToFive, 5: fiveToSix, 6: sixToSeven, 7: sevenToEight, 8: eightToNine, 9: nineToTen, 10: tenToEleven, 11: elevenToTwelve, 12: twelveToThirteen, 13: thirteenToFourteen, 14: fourteenToFifteen, 15: fifteenToSixteen, 16: sixteenToSeventeen, 17: seventeenToEighteen, 18: eighteenToNineteen, 19: nineteenToTwenty, 20: twentyToTwentyOne, 21: twentyOneToTwentyTwo });

/**
 * The format number a raw song says it has (1 when it is left out), or -1 when it is not usable.
 * The same rule as songFormatOf in validate.js (kept here so this file needs nothing of it).
 * @param {any} raw
 * @returns {number}
 */
function formatOf(raw) {
  if (!isObj(raw)) return -1;
  if (raw.format === undefined) return 1;
  if (typeof raw.format !== 'number' || !Number.isInteger(raw.format) || raw.format < 1) return -1;
  return raw.format;
}

/**
 * An older song brought up to today's format, step by step, or null when it is not a song of its
 * format (not shaped like one, or a format this play-test has no steps for). A song that is
 * already of today's format comes back as it is (a copy), with `from` = FORMAT.
 * Never throws, never changes `raw`.
 * @param {any} raw
 * @param {Defs} defs
 * @returns {Converted|null}
 */
export function convertSong(raw, defs) {
  try {
    const from = formatOf(raw);
    if (from < 1 || from > FORMAT) return null;
    /** @type {ConvertReport} */
    const report = { clips: 0, sharedPatterns: 0, ownPatterns: 0, followers: 0 };
    let data = copy(raw);
    if (!isObj(data.tracks) || !Array.isArray(data.trackOrder)) return null;
    for (let f = from; f < FORMAT; f++) {
      const step = CONVERT_STEPS[f];
      if (typeof step !== 'function') return null;
      data = step(data, defs, report);
      if (!isObj(data) || data.format !== f + 1) return null;
    }
    return { raw: data, from, report };
  } catch (err) {
    return null;
  }
}

/**
 * The play-test that saved an old song: the one its file or library header names (a number like
 * "0.002"), else the one that saved its format (FORMAT_PLAYTEST).
 * @param {number} from        the old format
 * @param {any} [playtest]     the header's playtest, if any
 * @returns {string}
 */
export function playtestLabel(from, playtest) {
  if (typeof playtest === 'string' && /^\d{1,3}\.\d{3}$/.test(playtest)) return playtest;
  return /** @type {any} */ (FORMAT_PLAYTEST)[from] || 'an older play-test';
}

/**
 * The name a converted song opens under: its old name and the play-test that saved it,
 * "Night drive (from 0.003)", cut so it fits.
 * @param {any} name
 * @param {number} from        the old format
 * @param {any} [playtest]     the header's playtest, if any (playtestLabel)
 * @returns {string}
 */
export function convertedName(name, from, playtest) {
  const base = typeof name === 'string' && name.trim() !== '' ? name.trim() : 'Song';
  const tail = ' (from ' + playtestLabel(from, playtest) + ')';
  return base.slice(0, Math.max(1, MAX_NAME_LENGTH - tail.length)).trimEnd() + tail;
}

/**
 * The one sentence the player sees after a song was converted.
 * @param {string} oldName
 * @param {string} newName
 * @param {number} from
 * @param {ConvertReport} report
 * @param {any} [playtest]     the header's playtest, if any (playtestLabel)
 * @returns {string}
 */
export function convertedNote(oldName, newName, from, report, playtest) {
  const pt = playtestLabel(from, playtest);
  let s = '“' + (oldName || 'Song') + '” was made with play-test ' + pt + ', so it opened as a new copy, “' + newName + '”; the old one stays as it was.';
  if (report.clips > 0) s += ' The clip grid is gone in this play-test: its ' + report.clips + (report.clips === 1 ? ' clip is' : ' clips are') + ' kept as patterns.';
  if (report.followers > 0) s += ' ' + report.followers + (report.followers === 1 ? ' master effect that followed an instrument now follows its mixer track' : ' master effects that followed an instrument now follow its mixer track') + ', so it may duck a little differently.';
  return s;
}
