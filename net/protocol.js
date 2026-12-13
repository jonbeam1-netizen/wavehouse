// Every message the players' PCs send each other, in this one file (build rule 9).
// Messages are plain objects with a `type`, sent as JSON. All players' versions are compared on
// hello (the play-test number and PROTOCOL below); a different one is refused.
//
// Who sends what:
//   connection (net/transport.js): hello, accept, refuse, ping, bye, part
//   the room (net/room.js):        welcome, song, players, edit, sop, ord, sord, refused,
//                                  presence, check, needSong, open, opened, openRefused (item 132),
//                                  handback (item 102),
//                                  players' own sounds: soundsOk, sndHave, sndWant, sndNone, sndPart
//
// The host holds the true order. A friend sends its edits (edit) and session ops (sop) to the host;
// the host numbers them and sends them to everyone, the sender too (ord, sord). An edit the host
// cannot apply goes back to its sender only as `refused`.

import { hashValue } from '../song/hash.js';

/** Raised when a message changes shape; every player must have the same one (the play-test number is checked too).
 *  2: song format 2 (edits carry swing shares, note chance and repeat, row lengths: the rowSet op).
 *  3: song format 3 (placements carry offsetSteps, name and color; placeSet may change those and
 *     patternId; markers: the markerAdd, markerRemove and markerSet ops).
 *  4: song format 4, the FL way. Patterns hold every instrument: note and row edits (noteAdd,
 *     noteRemove, noteSet, rowSet) name pattern + track; patternAdd / patternRestore carry parts
 *     and an index; new ops patternMove and patternDup; patternSet may set color. Placements name
 *     a lane (placeAdd, placeSet). trackRestore carries parts. The clip grid is gone: no slotSet
 *     op, and the session op `launch` (one per track) became `pick` (one pattern for the room);
 *     session mode 'jam' became 'pattern'.
 *  5: song format 5, the mixer the FL way. New ops mixSet, mixFxPut, mixFxRemove, mixFxMove,
 *     mixFxSet, mixFxParam; trackSet may set `mixer`; songSet has no 'masterVolume' any more and
 *     fxAdd / fxRemove / fxMove / fxSet no 'master' chain (the master is mixer track 0). The song in
 *     welcome / song carries `mixer` instead of `master`. A player on protocol 4 or older is
 *     refused on hello.
 *  6: song format 6, the sampler. Tracks of kind 'sampler' carry `sound`; every track carries
 *     `sound` and `padSounds`. New op padSound; trackSet may set `sound`; patchLoad may carry
 *     `sound` and `padSounds`. Built-in sounds are never sent: every PC makes them itself, and
 *     an edit only names a sound ({ kind: 'builtin', id }). A player on protocol 5 or older is
 *     refused on hello.
 *  7: song format 7, players' own sound files. New ops soundAdd, soundRemove, soundSet (the
 *     song's table of loaded sounds, song.sounds); a SoundRef may be { kind: 'file', id }. The song
 *     in welcome / song carries `sounds`. A player in the players list carries `sounds` (takes
 *     sounds from friends). New messages soundsOk, sndHave, sndWant, sndNone, sndPart carry a
 *     sound's samples once, in pieces, to the friends who agree (net/README.md, "Sounds"). A player
 *     on protocol 6 or older is refused on hello.
 *  8: song format 8, mixer routes. New ops mixRouteSet, mixRouteRemove, mixRouteOnly (song/edits.js
 *     defines their fields; they travel in `edit` / `ord` like every other edit). Every mixer track
 *     in the song of welcome / song carries `routes` (a late joiner gets them with the song). A
 *     route that would close a loop is refused when the host applies it, in the host's true order,
 *     so two friends who each add a route that is fine alone but closes a loop together end with
 *     the same song: the second one in the host's order comes back `refused` to its sender. A
 *     player on protocol 7 or older is refused on hello.
 *  9: song format 9, the pan law and more values per note. songSet may set 'panLaw' ('old' or
 *     'even'); noteAdd / noteSet (and every pattern or part in patternAdd, patternRestore,
 *     trackRestore) carry a note's pan, release and slide. The song in welcome / song carries
 *     `panLaw`. No new message. A player on protocol 8 or older is refused on hello (it would play
 *     the notes without their pan, release and slide, and every pan with the old law).
 * 10: song format 10, automation. New ops autoAdd, autoRemove, autoRestore, autoSet, autoPointAdd,
 *     autoPointRemove, autoPointSet (song/edits.js defines their fields); a block (placeAdd,
 *     placeSet) may name an automation clip. They travel in `edit` / `ord` like every edit (a point
 *     dragged sends every step, as a block does; never thinned). The song in welcome / song carries
 *     `autos`, so a late joiner gets every clip and point. The automated values themselves are
 *     never sent: every PC's sound thread works them out from the song and the play position. A
 *     player on protocol 9 or older is refused on hello (its songs could not hold the clips).
 * 11: song format 11, the arpeggiator (item 69). New op arpSet { trackId, key, value } (a knob of it
 *     is thinned on the network like any knob); every track in trackAdd / trackRestore and in the
 *     song of welcome / song carries `arp`. The arp's notes are never sent: every PC's sound thread
 *     plays them from the song's notes (and each player's own live keys stay on their own PC, as
 *     before). A player on protocol 10 or older is refused on hello (it would play the notes
 *     without the arp).
 * 12: item 78 stage 2 (song format 12). The sender of an edit gets a small `ack` (seq, its lid)
 *     instead of its whole edit back; the others get the `ord` as before. A friend coming back says
 *     in its hello which room it was in (`info.room`, the host's room id) and how far it got
 *     (`info.seq`): the host then sends a `catchup` with only the stream messages it missed (or the
 *     whole song in a `welcome` when it has not kept them all, or the room is another one). The
 *     welcome and the catchup say how many edits the host got from this player (`got`), so the
 *     friend knows exactly which of its waiting edits reached the host. New edit op patternFit and
 *     the `ifFree` field of noteAdd / placeAdd (song/edits.js); `play` carries who pressed it
 *     (`by`, filled in by the host); every track carries `preset` (the name of its sound), and solo
 *     is no longer part of the song (each player's own). A player on protocol 11 or older is
 *     refused on hello.
 * 13: song format 13 (batch 5b). New op curveSet { trackId, index, shape } (a drag of a drawn
 *     curve is thinned like an LFO shape); every synth in trackAdd / trackRestore / patchLoad and in
 *     the song of welcome / song carries `curves`. The new synth knobs (Key track, Pos spread) are
 *     ordinary params. A player on protocol 12 or older is refused on hello (it would refuse the
 *     curves and hear routes from the new sources as nothing).
 * 14: song format 14 (batch 4, item 17 E). New op laneSet { lane, key: 'muted', value }: a playlist
 *     lane's mute is part of the song, shared by the room and undone like any edit; the song of
 *     welcome / song carries `lanes`. A player on protocol 13 or older is refused on hello (it would
 *     refuse the mute and play a muted lane's blocks).
 * 15: song format 15 (the last FL playlist bits). placeAdd / placeSet carry a block's `muted`
 *     (FL's mute tool), laneSet may set a lane's `name` and `color`; every block in the song of
 *     welcome / song carries `muted`, and lanes may carry a name and a colour. Inserting, deleting,
 *     cloning and moving lanes travel as batches of those edits. No new message. A player on
 *     protocol 14 or older is refused on hello (it would refuse the new keys and play muted blocks).
 * 16: song format 16 (items 108 and 110). noteAdd / noteSet carry a note's `semis` (per-step pitch)
 *     and `mute`; every note in the song of welcome / song carries both. No new message. A player
 *     on protocol 15 or older is refused on hello (it would refuse the new keys and play muted notes).
 * 17: song format 17 (item 118, effect sound versions). An effect (fxAdd, mixFxPut, the song of
 *     welcome / song) may carry the hidden param "gen" in its params; mixFxParam / fxSet may set it
 *     (the window's "Update to the new sound"). No new message. A player on protocol 16 or older
 *     is refused on hello (it would drop "gen" and play a new distortion with the old sound).
 * 18: song format 18 (item 126, a pattern length set by hand). patternSet may set `fixedSteps`
 *     (whole steps, or null = Auto), sent in a batch with the patternFit that makes the pattern that
 *     long; patternAdd and every pattern in the song of welcome / song carry it. No new message. A
 *     player on protocol 17 or older is refused on hello (it would refuse the new key, and refit a
 *     pattern set by hand to what is in it).
 * 19: item 132, opening a song while in a room. The room's song has a generation id (`gen`, new for
 *     every song opened in the room): welcome, catchup and song carry it, a friend's hello info names
 *     the one it had, and every friend's edit and sop carry the gen they were made on. The host drops
 *     an edit or sop of another gen (made on the song before an open, still on its way), so nothing of
 *     the old song ever lands on the new one. New messages: open (friend -> host: open this song for
 *     the room), opened (host -> everyone: the room's new song, at stream number seq, by whom) and
 *     openRefused. The song format is unchanged. A player on protocol 18 or older is refused on hello.
 * 20: song format 19 (item 134: envelopes and LFOs). New synth params (an LFO's longer Length list,
 *     Bar lock, Direction, Loop from, Delay and Rise as note lengths; an envelope's Tempo switch with
 *     its stage times as note lengths, Restart in legato) travel as ordinary paramSet / patchLoad
 *     params. New op macroName { trackId, macro, name }; patchLoad (and its undo) on a synth may
 *     carry `macroNames`, and a synth in trackAdd / trackRestore and in the song of welcome / song
 *     may carry them. No new message. A player on protocol 19 or older is refused on hello (it would
 *     drop the new params and play an LFO on a new Length as another one).
 * 21: item 102 (Fable review finding 5, the edge case: a third friend claims the code first) and song
 *     format 20 (item 96, blocks at finer places). welcome and catchup carry `line`: the ids of the rooms
 *     this room came from by takeover (newest first, at most LINE_MAX), so a host by takeover of a host
 *     by takeover still gives the code back to the first room's host. placeAdd / placeSet and every
 *     block in the song of welcome / song may carry `startFine`, `lengthFine` and `offsetFine` (whole
 *     ticks 0..23 past the whole steps; left out = 0). New message handback (host by takeover ->
 *     everyone, just before it gives the code back: wait before taking the code over). A player on protocol 20 or older
 *     is refused on hello (it would drop the fine places and hear blocks a part of a step off).
 * 22: song format 21 (item 145, own drums). A pad's Drum value (paramSet, patchLoad, the song of
 *     welcome / song) may name the new layered drum types at the end of the list, and no pad or
 *     sampler names a sound of the recorded Acoustic Kit. No new message. A player on protocol 21
 *     or older is refused on hello (it would refuse the new drum types, and still play the
 *     recorded kit).
 * 23: song format 22 (item 149, sixteen pads, regrouped). A drum note's pitch (noteAdd, noteSet, the
 *     song of welcome / song) is 36 + the pad's place among 16 pads in their new order, and drum
 *     params (paramSet, patchLoad, trackAdd) name the four new pads (kick2, snare2, cymbal2,
 *     perc2). No new message. A player on protocol 22 or older is refused on hello (its drum notes
 *     would land on other pads). */
export const PROTOCOL = 23;

/** Item 102: at most this many room ids in a welcome's or catchup's `line` (a takeover of a takeover...). */
export const LINE_MAX = 8;

/** PeerJS 1.5.4 refuses (silently, with only an 'error' event) one JSON message of this many UTF-8 bytes
 *  or more. net/transport.js sends long messages in pieces under it; net/loopback.js refuses like PeerJS. */
export const PEER_JSON_LIMIT = 16300;

/**
 * The version string players compare on hello: the play-test number plus a short fingerprint of the
 * loaded data files (the Defs). Two PCs with the same play-test number but different data files then
 * refuse each other as 'version' instead of jamming with different sounds and limits.
 * The screens show the part before '#'.
 * @param {string} playtest
 * @param {Object} defs
 * @returns {string}
 */
export function versionTag(playtest, defs) {
  return playtest + '#' + hashValue(defs).slice(0, 8);
}

/** Join codes: 4 characters, no look-alikes (no I, L, O, 0, 1). */
export const CODE_LENGTH = 4;
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** The PeerJS id of the host is this prefix plus the code in lower case. */
export const PEER_PREFIX = 'wavehouse-';

/** The host's player id (and the tag in the ids it makes). Friends get 'g1', 'g2', ... */
export const HOST_ID = 'h';

/**
 * A new random join code. Math.random is fine here: this is not song data.
 * @returns {string}
 */
export function makeCode() {
  let s = '';
  for (let i = 0; i < CODE_LENGTH; i++) s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return s;
}

/**
 * What the player typed, made into a code: upper case, only allowed characters, at most 4.
 * @param {string} text
 * @returns {string}
 */
export function cleanCode(text) {
  let s = '';
  for (const ch of String(text || '').toUpperCase()) if (CODE_ALPHABET.includes(ch) && s.length < CODE_LENGTH) s += ch;
  return s;
}

/**
 * True for a complete, clean code.
 * @param {any} code
 * @returns {boolean}
 */
export function isCode(code) {
  return typeof code === 'string' && code.length === CODE_LENGTH && cleanCode(code) === code;
}

/**
 * The host's PeerJS id for a code.
 * @param {string} code
 * @returns {string}
 */
export function peerIdFor(code) {
  return PEER_PREFIX + code.toLowerCase();
}

/**
 * A player name made safe: a string, no control characters, spaces tidied, cut to maxLength.
 * Empty becomes the fallback.
 * @param {any} name
 * @param {number} maxLength
 * @param {string} fallback
 * @returns {string}
 */
export function cleanName(name, maxLength, fallback) {
  if (typeof name !== 'string') return fallback;
  let s = '';
  for (const ch of name) {
    const c = ch.codePointAt(0) || 0;
    s += c < 32 || (c >= 127 && c < 160) ? ' ' : ch;
  }
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length > maxLength) s = s.slice(0, maxLength).trim();
  return s === '' ? fallback : s;
}

// ---------------------------------------------------------------- the messages
// Field kinds: 'number', 'string', 'boolean', 'object' (a plain object), 'array'.
const FIELDS = {
  // -- connection (net/transport.js)
  /** friend -> host, first thing on a new connection: which version I run, who I am (guestId stays the same
   *  through reconnects in one page), and the room's info about me ({ name }) */
  hello: { protocol: 'number', version: 'string', guestId: 'string', info: 'object' },
  /** host -> friend: you are let in (the room's welcome follows) */
  accept: { protocol: 'number', version: 'string' },
  /** host -> friend: you are not let in. reason 'full' (maxPlayers already) or 'version' (another play-test
   *  number or protocol); version is the host's, so the friend can say which */
  refuse: { reason: 'string', version: 'string' },
  /** both ways, every keepalive: still here */
  ping: {},
  /** both ways: I am leaving on purpose (do not wait for me) */
  bye: {},
  /** both ways: one piece of a message too long to send whole. id names the message, data is a slice of its JSON */
  part: { id: 'number', index: 'number', count: 'number', data: 'string' },

  // -- the room (net/room.js)
  /** host -> friend, after accept (and after every reconnect): your player id (also the tag for the ids you
   *  make), everyone in the room, the whole song and session, the last stream number, the host's song position,
   *  the room's id (protocol 12: said again in the hello of a rejoin) and how many edits the host got from you
   *  (-1: not known, a new room); line (protocol 21, item 102): the ids of the rooms this room came from by
   *  takeover, newest first (empty for a room opened by its host) */
  welcome: { you: 'string', players: 'array', song: 'object', session: 'object', seq: 'number', position: 'number', room: 'string', got: 'number', gen: 'string', line: 'array' },
  /** host -> friend coming back to the same room (protocol 12): instead of the whole song, the stream messages
   *  (`ord` and `sord`) after the seq its hello named, the session, the fingerprint of the song after them,
   *  and how many edits the host got from this player. A friend whose song does not end with that
   *  fingerprint asks for the whole song. Only sent when the friend's hello names the room's song now (gen). */
  catchup: { you: 'string', players: 'array', session: 'object', seq: 'number', position: 'number', missed: 'array', hash: 'string', room: 'string', got: 'number', gen: 'string', line: 'array' },
  /** host -> the friend whose edit it is (protocol 12): your edit `lid` is number seq in the true order
   *  (the others get the whole `ord`) */
  ack: { seq: 'number', lid: 'number' },
  /** host -> friend: the whole song again (after needSong), at stream number seq */
  song: { players: 'array', song: 'object', session: 'object', seq: 'number', position: 'number', gen: 'string' },
  /** host -> everyone: who is in the room now (sent when someone comes, goes or comes back) */
  players: { players: 'array' },
  /** friend -> host: an edit of mine; lid is my own number for it; gen: the room's song it was made on
   *  (protocol 19: the host drops it when another song was opened since) */
  edit: { lid: 'number', edit: 'object', gen: 'string' },
  /** friend -> host: a session op of mine (play, stop, pick, seek, loopSet); gen as in edit */
  sop: { op: 'object', gen: 'string' },
  /** host -> everyone: edit number seq in the true order, made by player `from` (lid: their number for it, 0 for the host) */
  ord: { seq: 'number', from: 'string', lid: 'number', edit: 'object' },
  /** host -> everyone: session op number seq in the true order (same counter as ord) */
  sord: { seq: 'number', from: 'string', op: 'object' },
  /** host -> one friend: your edit `lid` does not fit the song on the host; take it back */
  refused: { lid: 'number' },
  /** friend -> host (from ''), host -> others (from = the player): a player's pointer and place, for drawing */
  presence: { from: 'string', p: 'object' },
  /** host -> everyone, now and then: the fingerprints of the song and session after stream number seq */
  check: { seq: 'number', hash: 'string', shash: 'string' },
  /** friend -> host: my fingerprint was different, send me the whole song */
  needSong: {},
  /** friend -> host (item 132): open this song for the whole room (the host checks it like a song file) */
  open: { song: 'object' },
  /** host -> everyone (item 132): the room's song is this one now, opened by player `by`, at stream number
   *  seq, with a new gen and a fresh session (stopped). Undo, redo and waiting edits start over. */
  opened: { seq: 'number', gen: 'string', by: 'string', song: 'object', session: 'object' },
  /** host -> one friend (item 132): the song it asked to open did not pass the checks */
  openRefused: {},
  /** host by takeover -> everyone (protocol 21, item 102), just before it gives the code back to the host of
   *  room `room` (a room its room came from): when the link goes, do not hurry to take the code over (wait
   *  longer than usual), so that host gets it; keep trying to get back in, which lands in its room */
  handback: { room: 'string' },

  // -- players' own sounds (net/room.js; song format 7). Only canonical samples travel (16-bit,
  //    engine/sounds/pcm.js), never a file to decode, and only for sounds in the song's table.
  /** friend -> host, after every welcome and when it changes: whether I take sounds from friends */
  soundsOk: { on: 'boolean' },
  /** friend -> host: I hold the samples of these sounds (ids of the song's table), so the host can ask me */
  sndHave: { ids: 'array' },
  /** both ways: please send me the samples of these sounds */
  sndWant: { ids: 'array' },
  /** both ways: I cannot send these (I do not have them, or this room does not share sounds) */
  sndNone: { ids: 'array' },
  /** both ways: one piece of a sound's samples. at = where the piece starts (bytes), total = the
   *  sound's whole size in bytes (it must equal the table's `bytes`), data = the piece as base64.
   *  Pieces of one sound come in order, from one sender; anything else drops the transfer. */
  sndPart: { id: 'string', at: 'number', total: 'number', data: 'string' },
};

/** The message type names, to spell them once. */
export const MSG = Object.freeze({
  hello: 'hello', accept: 'accept', refuse: 'refuse', ping: 'ping', bye: 'bye', part: 'part',
  welcome: 'welcome', catchup: 'catchup', ack: 'ack', song: 'song', players: 'players', edit: 'edit', sop: 'sop', ord: 'ord', sord: 'sord',
  refused: 'refused', presence: 'presence', check: 'check', needSong: 'needSong',
  open: 'open', opened: 'opened', openRefused: 'openRefused', handback: 'handback',
  soundsOk: 'soundsOk', sndHave: 'sndHave', sndWant: 'sndWant', sndNone: 'sndNone', sndPart: 'sndPart',
});

/**
 * Whether a received value is a message we know, with every field of the right kind.
 * @param {any} m
 * @returns {boolean}
 */
export function validate(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
  if (typeof m.type !== 'string' || !Object.prototype.hasOwnProperty.call(FIELDS, m.type)) return false;
  const f = /** @type {Object<string, string>} */ (FIELDS[/** @type {keyof typeof FIELDS} */ (m.type)]);
  for (const key of Object.keys(f)) {
    const want = f[key];
    const v = m[key];
    if (want === 'object') { if (!v || typeof v !== 'object' || Array.isArray(v)) return false; }
    else if (want === 'array') { if (!Array.isArray(v)) return false; }
    else if (want === 'number') { if (typeof v !== 'number' || !Number.isFinite(v)) return false; }
    else if (typeof v !== want) return false;
  }
  return true;
}

/** Makers: one per message, so the fields are always complete. */
export const make = {
  /** @param {string} version @param {string} guestId @param {Object} info */
  hello: (version, guestId, info) => ({ type: MSG.hello, protocol: PROTOCOL, version, guestId, info }),
  /** @param {string} version */
  accept: (version) => ({ type: MSG.accept, protocol: PROTOCOL, version }),
  /** @param {string} reason @param {string} version */
  refuse: (reason, version) => ({ type: MSG.refuse, reason, version }),
  ping: () => ({ type: MSG.ping }),
  bye: () => ({ type: MSG.bye }),
  /** @param {number} id @param {number} index @param {number} count @param {string} data */
  part: (id, index, count, data) => ({ type: MSG.part, id, index, count, data }),
  /** @param {string} you @param {Object[]} players @param {Object} song @param {Object} session @param {number} seq @param {number} position @param {string} room @param {number} got @param {string} gen @param {string[]} line */
  welcome: (you, players, song, session, seq, position, room, got, gen, line) => ({ type: MSG.welcome, you, players, song, session, seq, position, room, got, gen, line }),
  /** @param {string} you @param {Object[]} players @param {Object} session @param {number} seq @param {number} position @param {Object[]} missed @param {string} hash @param {string} room @param {number} got @param {string} gen @param {string[]} line */
  catchup: (you, players, session, seq, position, missed, hash, room, got, gen, line) => ({ type: MSG.catchup, you, players, session, seq, position, missed, hash, room, got, gen, line }),
  /** @param {number} seq @param {number} lid */
  ack: (seq, lid) => ({ type: MSG.ack, seq, lid }),
  /** @param {Object[]} players @param {Object} song @param {Object} session @param {number} seq @param {number} position @param {string} gen */
  song: (players, song, session, seq, position, gen) => ({ type: MSG.song, players, song, session, seq, position, gen }),
  /** @param {Object[]} players */
  players: (players) => ({ type: MSG.players, players }),
  /** @param {number} lid @param {Object} edit @param {string} gen */
  edit: (lid, edit, gen) => ({ type: MSG.edit, lid, edit, gen }),
  /** @param {Object} op @param {string} gen */
  sop: (op, gen) => ({ type: MSG.sop, op, gen }),
  /** @param {number} seq @param {string} from @param {number} lid @param {Object} edit */
  ord: (seq, from, lid, edit) => ({ type: MSG.ord, seq, from, lid, edit }),
  /** @param {number} seq @param {string} from @param {Object} op */
  sord: (seq, from, op) => ({ type: MSG.sord, seq, from, op }),
  /** @param {number} lid */
  refused: (lid) => ({ type: MSG.refused, lid }),
  /** @param {string} from @param {Object} p */
  presence: (from, p) => ({ type: MSG.presence, from, p }),
  /** @param {number} seq @param {string} hash @param {string} shash */
  check: (seq, hash, shash) => ({ type: MSG.check, seq, hash, shash }),
  needSong: () => ({ type: MSG.needSong }),
  /** @param {Object} song */
  open: (song) => ({ type: MSG.open, song }),
  /** @param {number} seq @param {string} gen @param {string} by @param {Object} song @param {Object} session */
  opened: (seq, gen, by, song, session) => ({ type: MSG.opened, seq, gen, by, song, session }),
  openRefused: () => ({ type: MSG.openRefused }),
  /** @param {string} room */
  handback: (room) => ({ type: MSG.handback, room }),
  /** @param {boolean} on */
  soundsOk: (on) => ({ type: MSG.soundsOk, on }),
  /** @param {string[]} ids */
  sndHave: (ids) => ({ type: MSG.sndHave, ids }),
  /** @param {string[]} ids */
  sndWant: (ids) => ({ type: MSG.sndWant, ids }),
  /** @param {string[]} ids */
  sndNone: (ids) => ({ type: MSG.sndNone, ids }),
  /** @param {string} id @param {number} at @param {number} total @param {string} data */
  sndPart: (id, at, total, data) => ({ type: MSG.sndPart, id, at, total, data }),
};
