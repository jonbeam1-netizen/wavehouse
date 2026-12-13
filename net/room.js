// The room: online play on top of a transport (net/transport.js, or the loopback) and the two stores
// (song/store.js, song/sessionStore.js). No DOM. The screens use only the API at the bottom.
//
// HOW IT WORKS
// - The host holds the true order. Every edit and session op goes to the host, which applies it to
//   its own store (an edit that does not fit there is answered with 'refused'), gives it the next
//   number (seq) and sends it to everyone, the sender too ('ord' / 'sord').
// - A friend's own edits show at once: its store keeps them as "waiting" until they come back in
//   the host's order (see song/store.js). A friend's session ops apply when they come back.
// - Ids: every player's store makes ids "<tag>-<n>". The host's tag is 'h'; the host hands each
//   friend its tag in the welcome ('g1', 'g2', ...; a friend coming back gets the same one), and the
//   friend's store switches to it with store.setPlayerTag(tag). Two players never share a tag, and
//   setPlayerTag starts the counter after every id with that tag already in the song.
// - Knob drags and single-thing drags (one note, block, point, marker, LFO shape, or a group of notes
//   or blocks moved together; store.js thinInfo) are thinned out: per key at most knobSendPerSec values a
//   second go out; a value that waits is replaced by a newer one; the last one always goes out. The
//   local song and screen never wait. Before anything else is sent, the waiting values on the same
//   things go first (all of them before an edit that is not thin).
// - Now and then the host sends a fingerprint of the song and session ('check'), only when something
//   was ordered since the last one (and every checkIdleEvery-th time anyway); a friend whose
//   fingerprint differs asks for the whole song ('needSong').
// - A friend who loses the host keeps the song and plays solo; its own edits keep waiting (item 78).
//   When it gets back in it gets the whole song again, its waiting edits go on it again and are sent
//   again; only those that no longer fit are lost (status.reason 'resynced', status.dropped).
// - The host gone (lost, or bye): the first friend of the players list takes the same code over and
//   hosts the room with its copy; the others land back in (see "the host gone" below).
// - Opening a song in the room (item 132): anyone may. The host swaps its song at once and sends it to
//   everyone ('opened', with a new song generation id `gen` and a fresh, stopped session); a friend asks
//   the host to ('open'). Everyone's undo, redo, waiting edits and held knob values start over. Every
//   friend edit and op carries the gen it was made on; the host drops one of another gen, so an edit of
//   the old song still on its way when the song changed never lands on the new one.
// - Players' own sounds (song format 7; net/README.md "Sounds"): the song's table travels in edits
//   like everything else, the samples as their own messages, in pieces, through the host, only to
//   players who take sounds from friends (Player.sounds). See "players' own sounds" below.

import { HOST_ID, MSG, make, cleanName, isCode, cleanCode, LINE_MAX } from './protocol.js';
import { toBase64, fromBase64 } from '../engine/sounds/pcm.js';
import { thinInfo, thingsApart, reportLater } from '../song/store.js';
import { createPattern, STEPS_PER_BAR } from '../song/song.js';
import { resolveSessionOp, createSession } from '../song/session.js';
import { hashSong, hashValue } from '../song/hash.js';
import { copyPlain } from '../song/song.js';
import { cleanSong, cleanSession } from '../song/validate.js';
import { applyEdit } from '../song/edits.js';

/** @typedef {import('../song/store.js').Store} Store */
/** @typedef {import('../song/sessionStore.js').SessionStore} SessionStore */
/** @typedef {import('../song/song.js').Edit} Edit */
/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('./transport.js').Transport} Transport */
/** @typedef {import('./transport.js').TransportStatus} TransportStatus */

/**
 * @typedef {Object} Player
 * @property {string} id      also the tag of the ids this player makes
 * @property {string} name
 * @property {number} color   0..11, no two the same
 * @property {boolean} host
 * @property {boolean} sounds  takes players' own sounds from friends (the host: the room shares sounds at all)
 */

/**
 * What the room needs from this PC's store of sound samples (soundShelf.js in the game, a memory
 * one in the checks). The room never keeps a sound itself: it hands complete pieces to receive(),
 * which checks them (size, SHA-256 against the song's table) before anything is kept or played.
 * @typedef {Object} SoundSide
 * @property {(id: string) => boolean} has      the samples of this sound are on this PC
 * @property {(id: string) => Promise<Uint8Array|null>} read   its canonical sample bytes
 * @property {(id: string, entry: import('../song/song.js').SoundEntry, bytes: Uint8Array) => Promise<boolean>} receive
 *           check and keep; false = not the sound the table describes (dropped)
 */

/**
 * @typedef {Object} RoomStatus
 * @property {'none'|'host'|'guest'} role
 * @property {string} code
 * @property {'idle'|'opening'|'open'|'failed'|'closed'} phase
 * @property {boolean} link        guest: in the room right now (welcomed, host reachable). host: the code is open
 * @property {boolean} server      in touch with the join-code service
 * @property {string} reason       '' or: failed 'unreachable' | 'notFound' | 'full' | 'version' | 'cannotConnect' | 'taken' | 'noPeerJs';
 *                                 guest 'hostLost' (keeps trying) | 'hostLeft' (keeps trying: a friend takes the code over) |
 *                                 'resynced' (got the whole song again) | 'tookOver' (this player hosts the room now, same code) |
 *                                 'codeLost' (an old host that could neither get its code back nor land in the room on it) |
 *                                 'badSong' (the host's song did not pass song/validate.js: not joined) |
 *                                 'outOfStep' (the whole song came 3 times and still differs: stopped asking);
 *                                 host 'codeBusy' | 'playerLeft' | 'playerLost'
 * @property {string} otherVersion with reason 'version': the other side's version
 * @property {Player[]} players
 * @property {string} me           this player's id ('' when not in a room)
 * @property {number} dropped      guest: how many of this player's edits made away from the host no longer fitted
 *                                 its song when back in (item 78: the others were put on it and sent)
 * @property {number} back         guest: how many of this player's own edits went on the host's song again when back in
 * @property {number} seq          the last stream number applied
 * @property {number} waiting      guest: own edits not yet confirmed by the host
 * @property {number} netErrors    connection errors so far (a message the connection refused); should stay 0
 * @property {boolean} acceptSounds this player takes sounds from friends (the setting)
 * @property {boolean} soundsShared the host takes and passes on sounds: loaded sounds reach the friends who
 *                                 take them. False: in this room every loaded sound stays on its own PC
 */

/**
 * @typedef {Object} RoomOptions
 * @property {Store} store
 * @property {SessionStore} sessionStore
 * @property {Object} defs
 * @property {string} version            the play-test number
 * @property {Object} timing             data/net.json
 * @property {Transport} transport
 * @property {{ name: string }} me
 * @property {() => number} [getPosition] host: the song position now, in steps (sent to a friend who joins)
 * @property {boolean} [keepLog]          host: keep every ordered edit and op (for the checks)
 * @property {SoundSide} [sounds]         players' own sounds; left out = this PC never sends or takes any
 * @property {boolean} [acceptSounds]     this player takes sounds from friends (the setting; "not answered" = false)
 */

/**
 * What a sound transfer looks like, for the screens (room.soundStatus()).
 * @typedef {Object} SoundTransfers
 * @property {boolean} accept      this player takes sounds from friends
 * @property {boolean} shared      the room shares sounds (the host takes them)
 * @property {{id: string, got: number, total: number}[]} arriving   samples coming in now
 * @property {{id: string, to: string, sent: number, total: number}[]} sending   to: a player id
 * @property {string[]} waiting    asked for, nothing come yet
 * @property {string[]} failed     tried soundTries times in a row without getting it whole; or the host cannot send it
 * @property {{id: string, why: string, from: string}[]} problems   the newest dropped transfers (why: 'unknown'
 *           (not in the song), 'size' (another size than the table says), 'order', 'length', 'hash', 'unasked')
 */

/**
 * @typedef {Object} Room
 * @property {(code?: string) => Promise<void>} host
 * @property {(code: string) => Promise<void>} join
 * @property {() => void} leave
 * @property {() => RoomStatus} status
 * @property {((s: RoomStatus) => void)|null} onStatus
 * @property {(p: Object) => void} setPresence
 * @property {((playerId: string, p: Object) => void)|null} onPresence
 * @property {((playerId: string, n: {trackId: string, patternId: string, noteId: string}) => void)|null} onNoteFlash
 * @property {(song: Song) => boolean} openSong  item 132: open this song for the whole room (host: at once;
 *           friend: asks the host, the swap comes back as onOpened). False when not in a room (or no link)
 * @property {((o: {by: string, name: string, mine: boolean, missed: boolean}) => void)|null} onOpened
 *           item 132: the room's song was swapped for another, here already (by: the player who opened it;
 *           mine: this player; missed: it was opened while this PC was away and came with the welcome)
 * @property {(() => void)|null} onOpenRefused   item 132: the host could not take the song this friend opened
 * @property {((n: number) => void)|null} onLost   own edits taken back just now: refused by the host, or no
 *           longer fitting under a friend's edit that reached the host first (item 78; a short note)
 * @property {(() => void)|null} onSounds          a sound piece came or went, a sound arrived, or a transfer was dropped
 * @property {(on: boolean) => void} setAcceptSounds
 * @property {() => void} soundsChanged
 * @property {() => void} retrySounds             try again for sounds that did not arrive whole (a screen's button)
 * @property {() => SoundTransfers} soundStatus
 * @property {Object} debug
 */

/** How many colours there are (Player.color is 0..COLORS-1). */
const COLORS = 12;

/**
 * Make a room.
 * @param {RoomOptions} o
 * @returns {Room}
 */
export function createRoom(o) {
  const store = o.store;
  const sessionStore = o.sessionStore;
  const transport = o.transport;
  const T = /** @type {any} */ (o.timing);
  const myName = cleanName(o.me && o.me.name, T.nameMaxLength, 'Player');
  const getPosition = typeof o.getPosition === 'function' ? o.getPosition : () => 0;
  const knobGapMs = 1000 / T.knobSendPerSec;
  const presenceGapMs = 1000 / T.presencePerSec;
  // A clock that only goes forward (also inside a worker).
  const now = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  /** Resyncs in a row whose next check still did not match; at this many the friend stops asking (data/net.json resyncTries). */
  const RESYNC_GIVE_UP = numOr(T.resyncTries, 3);

  /** @type {'none'|'host'|'guest'} */
  let role = 'none';
  let me = '';
  /** @type {Player[]} */
  let players = [];
  let seq = 0;
  let roomReason = '';
  let dropped = 0;
  /** The room's song generation (item 132): new for every song opened in the room; '' when not in one. */
  let gen = '';

  // Guest.
  let linked = false;          // welcomed and the host reachable
  let wasLinked = false;       // welcomed at least once in this join
  let resyncs = 0;             // whole songs asked for since the last matching check
  let outOfStep = false;       // gave up asking: the songs keep differing
  let waitingSong = false;     // asked for the whole song, not here yet
  /** Local numbers of own waiting edits the host never got (made while away, or held at the loss). */
  /** @type {Set<number>} */ const unsent = new Set();
  /** While away: the newest waiting edit of each drag key (thinInfo), so a drag keeps one value. */
  /** @type {Map<string, number>} */ const offlineThin = new Map();
  let backAgain = 0;           // the last time back in: own edits that came back with the song
  /** @type {any} */ let claimTimer = 0;   // first friend: when to start taking over the code
  /** The players of the room as it was when the host was lost (a takeover keeps their names and colours). */
  /** @type {Player[]} */ let lastPlayers = [];
  let myOldId = '';            // a host by takeover: its id as a friend (its tag; never handed to another)
  let landing = false;         // an old host joining the room of the friend who took its code over
  let asking = false;          // a host that kept its room while someone else holds its code: asking for it back (finding 5)
  let giving = 0;              // a host by takeover giving the code back to the room's host: tries to get in so far (0 = not)
  /** A host by takeover: the ids of the rooms its room came from (the room it was a friend in, then that
   *  room's own line: item 102, a takeover of a takeover), newest first; empty for a room opened by its host. */
  /** @type {string[]} */ let tookFrom = [];
  /** Its own recent edits, put on that room's song (alone: made while no friend was there). */
  /** @type {{edit: Edit, alone: boolean}[]} */ let landingEdits = [];
  /** Item 102: a host by takeover that gave the code back: its room's edits, put on the song of the room it
   *  gave the code to when it gets there (it may land in another friend's room first, who took the code
   *  meanwhile and gives it back in turn). */
  /** @type {{room: string, edits: {edit: Edit, alone: boolean}[]}} */ let carry = { room: '', edits: [] };

  // Host.
  /** @type {Map<string, {id: string, color: number, name: string}>} transport guestId -> player */
  const known = new Map();
  /** @type {Map<string, string>} player id -> transport guestId, for the friends in the room now */
  const peerOf = new Map();
  let guestCounter = 0;
  /** @type {any} */ let checkTimer = 0;
  /** @type {{ start: any, entries: Object[] }|null} */
  let log = null;
  let checkedSeq = -1;         // the seq of the last fingerprint sent
  let idleChecks = 0;          // check times skipped since (nothing changed)
  let hadFriends = false;      // a friend was in this room at some point
  /** The host's own recent edits (and all of them while alone): re-applied if it lands in someone else's room. */
  /** @type {{edit: Edit, at: number}[]} */ let ownLog = [];
  let hostTries = 0;           // an old host going back and forth between its code and joining it
  let aloneSince = Infinity;   // host: since when no friend is in the room (Infinity: friends are here)
  let roomId = '';             // host: this room's id (new for every room opened or taken over; protocol 12)
  /** Host: the newest stream messages (ord and sord, as sent), so a friend coming back gets only what it missed. */
  /** @type {any[]} */ let recent = [];
  /** Host: how many edit messages each player of this room sent (so a friend coming back knows which arrived). */
  /** @type {Map<string, number>} */ const gotFrom = new Map();

  // Guest, protocol 12: which of my edits reached the host.
  let myRoom = '';             // the room id of the last welcome
  /** @type {string[]} */ let myLine = [];   // that room's line (the rooms it came from by takeover, item 102)
  let handedBack = false;      // the host said it gives the code back (handback, item 102): wait longer before claiming
  /** My edit messages in the order they went out, from the oldest the host may not have seen yet. */
  /** @type {number[]} */ let sentLog = [];
  let sentBase = 0;            // how many were sent before sentLog[0] (all of those reached the host)

  // Knob thinning (knob values and single-thing drags, thinInfo).
  /** @type {Map<string, {edit: Edit, lid: number, order: number, due: number, things: string[]}>} */
  const held = new Map();
  /** @type {Map<string, number>} */
  const lastSent = new Map();
  let heldOrder = 0;
  /** @type {any} */ let heldTimer = 0;

  // Presence.
  /** @type {Object|null} */ let presence = null;
  let presenceLast = 0;
  /** @type {any} */ let presenceTimer = 0;

  // Players' own sounds (see "players' own sounds" below).
  /** @type {SoundSide|null} */
  const SS = o.sounds || null;
  let myAccept = o.acceptSounds === true;
  /** Bytes of samples in one sndPart: whole groups of 3 (clean base64), and the message under maxMessageBytes. */
  const chunkRaw = Math.max(48, Math.floor(Math.min(numOr(T.soundChunkBytes, 11000), (numOr(T.maxMessageBytes, 16000) - 300) * 0.75) / 3) * 3);
  /** Host: per friend (player id) whether they take sounds, which sounds they hold, what they asked for that the host lacks. */
  /** @type {Map<string, boolean>} */ const friendAccepts = new Map();
  /** @type {Map<string, Set<string>>} */ const friendHas = new Map();
  /** @type {Map<string, Set<string>>} */ const wantsOf = new Map();
  /** Host: sound id -> the friend (player id) asked for its samples. */
  /** @type {Map<string, string>} */ const fetching = new Map();
  /** Samples coming in, by sound id: from = a guestId (host) or 'host' (friend). */
  /** @type {Map<string, {from: string, total: number, got: number, buf: Uint8Array}>} */ const incoming = new Map();
  /** Samples going out (to = a guestId on the host, 'host' on a friend), handed out by the pump. */
  /** @type {{to: string, id: string, bytes: Uint8Array, at: number}[]} */ let outgoing = [];
  /** Sends being prepared (the bytes are being read): "to|id". */
  /** @type {Set<string>} */ const preparing = new Set();
  /** @type {any} */ let pumpTimer = 0;
  let pumpLast = 0;
  let pumpCredit = 0;
  /** Friend: sounds asked of the host, not here yet; sounds announced to the host. */
  /** @type {Set<string>} */ const asked = new Set();
  /** @type {Set<string>} */ const haveSent = new Set();
  /** Failed tries in a row per sound (at soundTries it is not asked again until something changes). */
  /** @type {Map<string, number>} */ const tries = new Map();
  /** @type {{id: string, why: string, from: string}[]} */ let soundProblems = [];
  /** @type {any} */ let soundRetryTimer = 0;

  /** @type {Room} */
  const api = /** @type {any} */ ({ onStatus: null, onPresence: null, onNoteFlash: null, onSounds: null, onLost: null, onOpened: null, onOpenRefused: null });

  // ---------------------------------------------------------------- status

  /** @returns {RoomStatus} */
  function status() {
    const t = transport.status();
    return {
      role,
      code: t.code,
      phase: role === 'none' ? (t.phase === 'failed' ? 'failed' : 'idle') : t.phase,
      link: role === 'guest' ? linked && t.link : t.link,
      server: t.server,
      reason: t.reason !== '' ? t.reason : roomReason,
      otherVersion: t.otherVersion,
      players: players.map((p) => Object.assign({}, p)),
      me,
      dropped,
      back: backAgain,
      seq,
      waiting: store.pendingCount(),
      netErrors: t.sendErrors || 0,
      acceptSounds: myAccept,
      soundsShared: role !== 'none' && hostAccepts(),
    };
  }

  /** @returns {void} */
  function emitStatus() {
    safeCall(api.onStatus, [status()]);
  }

  // ---------------------------------------------------------------- players

  /**
   * Call a screen's hook; its error never stops the room half way (reported a moment later).
   * @param {Function|null} fn
   * @param {any[]} args
   * @returns {void}
   */
  function safeCall(fn, args) {
    if (typeof fn !== 'function') return;
    try {
      fn(...args);
    } catch (err) {
      reportLater(err);
    }
  }

  /**
   * The host's song position for a friend: always a finite number of steps.
   * @returns {number}
   */
  function position() {
    try {
      const p = getPosition();
      return typeof p === 'number' && Number.isFinite(p) ? Math.max(0, p) : 0;
    } catch (err) {
      return 0;
    }
  }

  /**
   * The lowest colour no player in the room has.
   * @param {string} [exceptId]
   * @returns {number}
   */
  function freeColor(exceptId) {
    for (let c = 0; c < COLORS; c++) {
      if (!players.some((p) => p.id !== exceptId && p.color === c)) return c;
    }
    return 0;
  }

  /**
   * Players from a message, checked (guest side).
   * @param {any[]} list
   * @returns {Player[]}
   */
  function cleanPlayers(list) {
    /** @type {Player[]} */
    const out = [];
    for (const p of list) {
      if (!p || typeof p !== 'object' || typeof p.id !== 'string' || p.id === '') continue;
      const color = typeof p.color === 'number' && Number.isFinite(p.color) ? Math.max(0, Math.min(COLORS - 1, Math.round(p.color))) : 0;
      out.push({ id: p.id, name: cleanName(p.name, T.nameMaxLength, 'Player'), color, host: p.host === true, sounds: p.sounds === true });
    }
    return out;
  }

  /** Host: tell every friend who is in the room. @param {string} [except] @returns {void} */
  function sendPlayers(except) {
    transport.broadcast(make.players(players), except);
  }

  // ---------------------------------------------------------------- sending edits

  /**
   * Put this edit out: host = order it now, guest = send it to the host.
   * @param {Edit} edit
   * @param {number} lid
   * @returns {void}
   */
  function sendOut(edit, lid) {
    if (role === 'host') order(edit, me, 0);
    else if (role === 'guest' && linked) sendEdit(lid, edit);
  }

  /**
   * Guest: one edit to the host, remembered in the order it went out (protocol 12, `got`).
   * @param {number} lid
   * @param {Edit} edit
   * @returns {void}
   */
  function sendEdit(lid, edit) {
    if (transport.send('host', make.edit(lid, edit, gen))) sentLog.push(lid);
  }

  /**
   * Guest: the host has seen my edit `lid` (ordered or refused): it and everything sent before it
   * arrived (one connection keeps the order).
   * @param {number} lid
   * @returns {void}
   */
  function seenByHost(lid) {
    const i = sentLog.indexOf(lid);
    if (i < 0) return;
    sentLog.splice(0, i + 1);
    sentBase += i + 1;
  }

  /** Send every waiting knob value now, oldest first. @returns {void} */
  function flushHeld() {
    if (held.size === 0) return;
    const list = Array.from(held.entries()).sort((a, b) => a[1].order - b[1].order);
    held.clear();
    if (heldTimer) { clearTimeout(heldTimer); heldTimer = 0; }
    const t = now();
    for (const [key, h] of list) { sendOut(h.edit, h.lid); lastSent.set(key, t); }
  }

  /** Send the knob values whose time has come, and set the timer for the next. @returns {void} */
  function flushDue() {
    heldTimer = 0;
    const t = now();
    const due = Array.from(held.entries()).filter((e) => e[1].due <= t).sort((a, b) => a[1].order - b[1].order);
    for (const [key, h] of due) { held.delete(key); sendOut(h.edit, h.lid); lastSent.set(key, t); }
    // Forget knobs not moved for a while, so the list stays short.
    for (const [key, at] of Array.from(lastSent.entries())) if (t - at > numOr(T.knobForgetMs, 2000) && !held.has(key)) lastSent.delete(key);
    scheduleHeld();
  }

  /** @returns {void} */
  function scheduleHeld() {
    if (heldTimer || held.size === 0) return;
    let next = Infinity;
    for (const h of held.values()) next = Math.min(next, h.due);
    heldTimer = setTimeout(flushDue, Math.max(0, next - now()));
  }

  /**
   * Send now the held values that touch any of these things (a knob, a note, a block, a point...),
   * oldest first: something about to be sent touches them too, and must come after them.
   * @param {string[]} things
   * @param {string} [exceptKey]  this key's held value stays (the caller replaces it)
   * @returns {void}
   */
  function flushThings(things, exceptKey) {
    if (held.size === 0) return;
    const list = Array.from(held.entries())
      .filter(([key, h]) => key !== exceptKey && h.things.some((x) => things.indexOf(x) >= 0))
      .sort((a, b) => a[1].order - b[1].order);
    const t = now();
    for (const [key, h] of list) { held.delete(key); sendOut(h.edit, h.lid); lastSent.set(key, t); }
  }

  /**
   * A knob edit or a single-thing drag step (thinInfo): send now, or hold it until its key may send
   * again (a newer one with the same key replaces it).
   * @param {{key: string, things: string[]}} thin
   * @param {Edit} edit
   * @param {number} lid
   * @returns {void}
   */
  function knob(thin, edit, lid) {
    const key = thin.key;
    // Another kind of step on the same thing (a note dragged, then resized) goes after the held one.
    flushThings(thin.things, key);
    const h = held.get(key);
    if (h) {
      // The host has no waiting edits, so replacing is always fine there; a guest asks its store.
      if (role === 'host' || store.dropMerged(h.lid, lid)) {
        h.edit = edit;
        h.lid = lid;
        h.order = ++heldOrder;
        return;
      }
      held.delete(key);
      sendOut(h.edit, h.lid);
      lastSent.set(key, now());
    }
    const last = lastSent.get(key);
    if (last === undefined || now() - last >= knobGapMs) {
      sendOut(edit, lid);
      lastSent.set(key, now());
      return;
    }
    held.set(key, { edit, lid, order: ++heldOrder, due: last + knobGapMs, things: thin.things });
    scheduleHeld();
  }

  /**
   * The store's hook: an edit this player made (request, undo, redo).
   * @param {Edit} edit
   * @param {{lid: number}} info
   * @returns {void}
   */
  function onLocalEdit(edit, info) {
    if (role === 'none') return;
    const thin = thinInfo(edit);
    if (role === 'guest' && !linked) {
      // Away from the host: kept as a waiting edit, sent when back in (item 78). A drag while away
      // keeps only its newest value, as the thinning would.
      unsent.add(info.lid);
      if (thin !== null) {
        const before = offlineThin.get(thin.key);
        if (before !== undefined && store.dropMerged(before, info.lid)) unsent.delete(before);
        offlineThin.set(thin.key, info.lid);
      } else offlineThin.clear();
      return;
    }
    if (role === 'host') recordOwn(edit);
    if (thin !== null) { knob(thin, edit, info.lid); return; }
    flushHeld();
    sendOut(edit, info.lid);
  }

  /**
   * The session store's hook: a session op this player asked for.
   * @param {Object} op
   * @returns {void}
   */
  function onLocalOp(op) {
    if (role === 'host') {
      flushHeld();
      orderOp(op, me);
    } else if (role === 'guest' && linked) {
      flushHeld();
      transport.send('host', make.sop(op, gen));
    }
  }

  // ---------------------------------------------------------------- host: the true order

  /**
   * Host: give an edit (already applied here) the next number and send it to everyone.
   * @param {Edit} edit
   * @param {string} from
   * @param {number} lid
   * @returns {void}
   */
  function order(edit, from, lid) {
    seq += 1;
    const msg = make.ord(seq, from, lid, edit);
    // The sender gets a small ack instead of its own edit back (protocol 12); the others the edit.
    const sender = from !== me && lid > 0 ? peerOf.get(from) : undefined;
    transport.broadcast(msg, sender);
    if (sender !== undefined) transport.send(sender, make.ack(seq, lid));
    keepRecent(msg);
    if (log) log.entries.push({ kind: 'edit', seq, from, edit: copyPlain(edit) });
    keepOnePattern();
  }

  /**
   * Host: keep a stream message for friends coming back (at most missedKeepMax of them).
   * @param {any} msg
   * @returns {void}
   */
  function keepRecent(msg) {
    recent.push(msg);
    const max = numOr(T.missedKeepMax, 2000);
    if (recent.length > max) recent.splice(0, recent.length - max);
  }

  /** A new room id. @returns {string} */
  function newRoomId() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  /**
   * Host: a song keeps a pattern to work in (item 78). Each screen keeps it for its own deletes, but
   * two friends deleting the last two at once can still empty the list: the host then adds an empty
   * one, in the order like any edit (nobody's undo step).
   * @returns {void}
   */
  function keepOnePattern() {
    const s = /** @type {any} */ (store.song);
    if (role !== 'host' || !Array.isArray(s.patternOrder) || s.patternOrder.length > 0) return;
    const fresh = { op: 'patternAdd', pattern: createPattern(store.newId(), '', STEPS_PER_BAR) };
    if (store.applyRemote(fresh, { from: me })) order(fresh, me, 0);
  }

  /**
   * Host: remember an own edit for a while (all of them while alone), so if this PC lands in another
   * player's room on the same code (it lost its code to a friend who took over), what that player may
   * not have got is put on their song again.
   * @param {Edit} edit
   * @returns {void}
   */
  function recordOwn(edit) {
    const t = now();
    if (peerOf.size > 0) {
      const keepMs = numOr(T.timeoutMs, 6000) + numOr(T.ownKeepExtraMs, 2000);
      ownLog = ownLog.filter((x) => t - x.at <= keepMs);
    }
    ownLog.push({ edit: copyPlain(edit), at: t });
    if (ownLog.length > numOr(T.awayKeepMax, 3000)) ownLog.shift();
  }

  /**
   * Host: give a session op (already applied here) the next number and send it to everyone.
   * @param {Object} op
   * @param {string} from
   * @returns {void}
   */
  function orderOp(op, from) {
    seq += 1;
    const msg = make.sord(seq, from, op);
    transport.broadcast(msg);
    keepRecent(msg);
    if (log) log.entries.push({ kind: 'op', seq, from, op: copyPlain(op) });
  }

  /**
   * Host: send the fingerprints. Skipped while nothing was ordered since the last one (item 78): the
   * friends' songs cannot have moved then. Every checkIdleEvery-th time it goes out anyway.
   * @param {boolean} [force]
   * @returns {void}
   */
  function sendCheck(force) {
    if (role !== 'host' || peerOf.size === 0) return;
    flushHeld(); // the song must match seq: nothing applied here may still be waiting to go out
    if (force !== true && seq === checkedSeq && ++idleChecks < numOr(T.checkIdleEvery, 10)) return;
    idleChecks = 0;
    checkedSeq = seq;
    transport.broadcast(make.check(seq, hashSong(store.song), hashValue(sessionStore.session)));
  }

  /**
   * Host: everything needed to join, for one friend.
   * @param {string} guestId
   * @param {string} playerId
   * @param {Object} [info]  what the hello said (a friend coming back names its room and place in the stream)
   * @returns {void}
   */
  function sendWelcome(guestId, playerId, info) {
    flushHeld();
    // How many of this player's edits this host has had in this room. A player it has not had in this
    // room yet starts counting here (its next edits are counted from 0).
    if (!gotFrom.has(playerId)) gotFrom.set(playerId, 0);
    const got = /** @type {number} */ (gotFrom.get(playerId));
    const i = /** @type {any} */ (info || {});
    // Coming back to this very room with a place in the stream this host still has: only what it missed.
    const from = typeof i.seq === 'number' && Number.isInteger(i.seq) ? i.seq : -1;
    const covered = from === seq || (recent.length > 0 && recent[0].seq <= from + 1);
    // Item 132: only on the song it had (a song opened while it was away comes whole).
    if (i.room === roomId && roomId !== '' && i.gen === gen && got >= 0 && from >= 0 && from <= seq && covered) {
      const missed = recent.filter((m) => m.seq > from);
      transport.send(guestId, make.catchup(playerId, players, sessionStore.session, seq, position(), missed, hashSong(store.song), roomId, got, gen, tookFrom.slice()));
      return;
    }
    transport.send(guestId, make.welcome(playerId, players, store.song, sessionStore.session, seq, position(), roomId, got, gen, tookFrom.slice()));
  }

  /**
   * Host: a friend was let in by the transport (again = the same page coming back).
   * @param {string} guestId
   * @param {Object} info
   * @returns {void}
   */
  function onPeerJoin(guestId, info) {
    if (role !== 'host') return;
    let entry = known.get(guestId);
    const name = cleanName(/** @type {any} */ (info).name, T.nameMaxLength, '');
    if (!entry) {
      // After a takeover: a player of the room as it was, coming back, gets their id and colour again
      // (by name; the old host gets a friend's id, never 'h').
      const old = lastPlayers.find((p) => p.id !== HOST_ID && p.id !== myOldId && name !== '' && p.name === name &&
        !Array.from(known.values()).some((k) => k.id === p.id));
      if (old) entry = { id: old.id, color: old.color, name: '' };
      else {
        guestCounter += 1;
        entry = { id: 'g' + guestCounter, color: -1, name: '' };
      }
      known.set(guestId, entry);
    }
    hadFriends = true;
    aloneSince = Infinity;
    hostTries = 0;
    entry.name = name !== '' ? name : 'Friend ' + entry.id.slice(1);
    players = players.filter((p) => p.id !== entry.id);
    if (entry.color < 0 || players.some((p) => p.color === entry.color)) entry.color = freeColor();
    // Whether they take sounds: as they last said (they say it again right after the welcome).
    players.push({ id: entry.id, name: entry.name, color: entry.color, host: false, sounds: friendAccepts.get(entry.id) === true });
    forgetFriendSounds(entry.id, guestId);
    peerOf.set(entry.id, guestId);
    roomReason = '';
    sendWelcome(guestId, entry.id, info);
    sendPlayers(guestId);
    emitStatus();
  }

  /**
   * Host: the host of a room asks for its code back (finding 5; the transport never counts it as a
   * player). Given back only by a host by takeover, to the host of a room its room came from: the very
   * room it took the code over from, or (item 102) one that room came from in turn, when a friend of the
   * first taker claimed the code before the room's host got it back.
   * @param {Object} info  the hello's info: { name, reclaim: the asking room's id }
   * @returns {boolean} true: the code is given back
   */
  function onReclaim(info) {
    const ask = /** @type {any} */ (info || {});
    if (role !== 'host' || myOldId === '' || landing || typeof ask.reclaim !== 'string' || ask.reclaim === '') return false;
    if (tookFrom.indexOf(ask.reclaim) < 0) return false;
    giveCodeBack(ask.reclaim);
    return true;
  }

  /**
   * Host: a friend left or was lost.
   * @param {string} guestId
   * @param {'left'|'lost'} why
   * @param {number} [heard]  when the friend was last heard from (the transport's clock)
   * @returns {void}
   */
  function onPeerLeave(guestId, why, heard) {
    if (role !== 'host') return;
    const entry = known.get(guestId);
    if (!entry) return;
    peerOf.delete(entry.id);
    players = players.filter((p) => p.id !== entry.id);
    roomReason = why === 'left' ? 'playerLeft' : 'playerLost';
    // Alone since the last friend was last heard from (a lost link was dead since then, at the most).
    if (peerOf.size === 0) aloneSince = why === 'lost' && typeof heard === 'number' && heard > 0 ? Math.min(now(), heard) : now();
    // Anything half sent to or from them is dropped (no half sound is ever kept); a sound the host was
    // getting from them is asked of another friend who has it.
    forgetFriendSounds(entry.id, guestId);
    hostRefresh();
    sendPlayers();
    emitStatus();
  }

  /**
   * The player id of a transport guestId (host side), or ''.
   * @param {string} guestId
   * @returns {string}
   */
  function playerOf(guestId) {
    const e = known.get(guestId);
    return e && peerOf.get(e.id) === guestId ? e.id : '';
  }

  /**
   * Host: a message from a friend.
   * @param {string} guestId
   * @param {any} msg
   * @returns {void}
   */
  function hostMessage(guestId, msg) {
    const pid = playerOf(guestId);
    if (pid === '') return;
    if (msg.type === MSG.edit) {
      // Item 132: made on a song before the one open now (still on its way when it was swapped): dropped.
      // The friend dropped it too when the new song came; it is not counted in `got` (counted per song).
      if (msg.gen !== gen) return;
      gotFrom.set(pid, (gotFrom.get(pid) || 0) + 1);
      // The host's own held values were applied here before this edit, so they must be ordered first:
      // all of them before an edit that is not a knob or drag step; only those on the same things
      // before one that is (the others give the same song in either order; item 78).
      const thin = thinInfo(msg.edit);
      if (thin === null) flushHeld(); else flushThings(thin.things);
      if (!store.applyRemote(msg.edit, { from: pid })) { transport.send(guestId, make.refused(msg.lid)); return; }
      order(msg.edit, pid, msg.lid);
      flashNotes(pid, msg.edit);
    } else if (msg.type === MSG.sop) {
      if (msg.gen !== gen) return; // item 132: an op on the song before (it may name its patterns)
      flushHeld();
      // Filled in on the host before it is applied and sent on, so every PC applies the very same op.
      let op = resolveSessionOp(sessionStore.session, msg.op);
      // Who pressed Play is the one who sent it (item 78: in pattern mode only they switch patterns).
      if (op && typeof op === 'object' && op.op === 'play') op = Object.assign({}, op, { by: pid });
      if (sessionStore.applyRemote(op, { from: pid })) orderOp(op, pid);
    } else if (msg.type === MSG.presence) {
      if (JSON.stringify(msg.p).length > T.presenceMaxBytes) return;
      safeCall(api.onPresence, [pid, msg.p]);
      transport.broadcast(make.presence(pid, msg.p), guestId);
    } else if (msg.type === MSG.needSong) {
      flushHeld();
      transport.send(guestId, make.song(players, store.song, sessionStore.session, seq, position(), gen));
    } else if (msg.type === MSG.open) {
      // Item 132: a friend opens a song for the room. Checked like a song file; the host swaps and sends it on.
      const song = cleanSong(msg.song, o.defs);
      if (song === null) { transport.send(guestId, make.openRefused()); return; }
      swapSong(song, pid);
    } else {
      hostSoundMessage(guestId, pid, msg);
    }
  }

  /**
   * Host (item 132): the room's song is this one now, for everyone. A new gen (edits of the old song still
   * on their way are dropped when they come), a fresh stopped session, no undo, redo or held values; the
   * stream goes on (the swap has its own number), but friends coming back get the whole song.
   * @param {Song} song   already checked (cleanSong)
   * @param {string} by   the player who opened it
   * @returns {void}
   */
  function swapSong(song, by) {
    held.clear();
    lastSent.clear();
    if (heldTimer) { clearTimeout(heldTimer); heldTimer = 0; }
    ownLog = [];
    recent = [];
    for (const k of Array.from(gotFrom.keys())) gotFrom.set(k, 0);
    gen = newRoomId();
    const session = createSession();
    store.replace(song);
    sessionStore.replace(session, {});
    seq += 1;
    transport.broadcast(make.opened(seq, gen, by, store.song, sessionStore.session));
    if (log) log.entries.push({ kind: 'song', seq, song: copyPlain(store.song), session: copyPlain(sessionStore.session) });
    keepOnePattern();
    // Sounds of the old song half sent are let go; the new song's are fetched from whoever has them.
    outgoing = outgoing.filter((it) => inTable(it.id));
    for (const id of Array.from(incoming.keys())) if (!inTable(id)) incoming.delete(id);
    for (const id of Array.from(fetching.keys())) if (!inTable(id)) fetching.delete(id);
    tries.clear();
    hostRefresh();
    safeCall(api.onOpened, [{ by, name: String(store.song.name || ''), mine: by === me, missed: false }]);
    emitStatus();
  }

  /**
   * Friend (item 132): the room's song changed (opened, or found changed on coming back). Everything of
   * the old song this PC still had going is let go.
   * @returns {void}
   */
  function forgetOldSong() {
    held.clear();
    lastSent.clear();
    if (heldTimer) { clearTimeout(heldTimer); heldTimer = 0; }
    unsent.clear();
    offlineThin.clear();
    sentLog = [];
    sentBase = 0;
    landingEdits = [];
  }

  // ---------------------------------------------------------------- guest

  /**
   * Guest: take over the host's whole song and session (welcome or resend).
   * keep: this player's waiting edits go on the host's song again (rejoin and resend; item 78), with
   * `extra` after them; otherwise (a first join) the song simply replaces this one.
   * @param {any} msg
   * @param {boolean} keep
   * @param {Edit[]} [extra]
   * @param {Song} [ready]  the song, already made here (a catchup: this PC's song with what it missed)
   * @returns {import('../song/store.js').RebaseResult|null} null when the song (or session) was not
   *          usable; nothing was changed then
   */
  function takeSong(msg, keep, extra, ready) {
    // Never load a bad song, not even from a host: it goes through the same checks as a song file.
    const song = ready || cleanSong(msg.song, o.defs);
    const session = cleanSession(msg.session);
    if (song === null || session === null) return null;
    /** @type {import('../song/store.js').RebaseResult} */
    let res = { kept: [], dropped: [], extraDropped: [] };
    if (keep) {
      store.setOnline(true);
      res = store.rebaseOnto(song, extra);
    } else {
      store.setOnline(false);
      store.replace(song);
      store.setOnline(true);
    }
    held.clear();
    offlineThin.clear();
    if (heldTimer) { clearTimeout(heldTimer); heldTimer = 0; }
    // Start where the host is now, so clips line up on the same song step.
    // The session stays exactly the host's (it is part of the fingerprint). Where the host's play head
    // is now goes beside it, for this PC's sound to start from.
    const pos = typeof msg.position === 'number' && Number.isFinite(msg.position) ? Math.max(0, msg.position) : 0;
    sessionStore.replace(session, session.playing === true ? { position: pos } : {});
    sessionStore.setForward(true);
    players = cleanPlayers(msg.players);
    seq = msg.seq;
    gen = msg.gen;
    waitingSong = false;
    return res;
  }

  /**
   * Guest: a message from the host.
   * @param {any} msg
   * @returns {void}
   */
  function guestMessage(msg) {
    if (msg.type === MSG.welcome || msg.type === MSG.catchup) {
      const again = wasLinked || landing;
      me = msg.you;
      // Ids: switch to the tag the host handed out, so no two players make the same id.
      // (takeSong then moves the id counter past every id with this tag in the host's song.)
      store.setPlayerTag(me);
      // Protocol 12: the host says how many of my edit messages it got. Those reached it (each was put in
      // the order or refused), so they are no longer waiting; the others go on its song again.
      // A catchup: this PC's song as the host confirmed it (before anything is let go below), with what it
      // missed on top.
      /** @type {Song|undefined} */
      let ready;
      let offTrack = false;
      if (msg.type === MSG.catchup) {
        const caught = catchUp(msg);
        ready = caught.song;
        offTrack = !caught.same;
      }
      // Item 132: another song was opened in the room while this PC was away: nothing of the old one
      // (waiting edits, an old host's own edits) goes on it; they are counted as lost.
      const swapped = again && gen !== '' && msg.gen !== gen;
      let lostOld = 0;
      if (swapped) {
        lostOld = store.pendingCount();
        ready = undefined;
        offTrack = false;
        forgetOldSong();
      }
      const exact = again && !swapped && msg.got >= 0 && msg.room === myRoom;
      if (exact) {
        const reached = Math.max(0, Math.min(sentLog.length, msg.got - sentBase));
        store.forget(sentLog.slice(0, reached));
      }
      // Back in (item 78): this player's waiting edits (sent but not confirmed, made while away, held at
      // the loss) go on the host's song again, and are sent again. An old host landing in the room of the
      // friend who took over brings its own recent edits the same way.
      let bring = landingEdits;
      if (carry.room !== '' && msg.room === carry.room) {
        // Item 102: in the room this PC gave the code back to at last: its old room's edits go on here.
        if (bring.length === 0) bring = carry.edits;
        carry = { room: '', edits: [] };
      }
      const extra = bring.map((x) => x.edit);
      const res = takeSong(msg, again && !swapped, extra, ready);
      if (res === null) {
        // The host's song did not pass the checks: do not join with it.
        api.leave();
        roomReason = 'badSong';
        emitStatus();
        return;
      }
      myRoom = msg.room;
      myLine = cleanLine(msg.line);
      handedBack = false;
      sentLog = [];
      sentBase = msg.got >= 0 ? msg.got : 0;
      // Counted as lost: the edits the host never got that no longer fit its song. Exactly known since
      // protocol 12; without it (a room taken over), an edit sent before the loss that does not fit any
      // more most likely reached the host already (an added note is there), so only unsent ones count.
      let lostNow = 0;
      for (const lid of res.dropped) if (exact || unsent.has(lid)) lostNow += 1;
      for (const i of res.extraDropped || []) if (bring[i] && bring[i].alone) lostNow += 1;
      dropped = lostNow + lostOld;
      backAgain = res.kept.length;
      roomReason = again ? 'resynced' : '';
      landing = false;
      landingEdits = [];
      giving = 0;
      hostTries = 0;
      linked = true;
      wasLinked = true;
      unsent.clear();
      offlineThin.clear();
      stopClaiming();
      resyncs = 0;
      outOfStep = false;
      for (const p of store.pendingList()) sendEdit(p.lid, p.edit);
      // Sounds after the song: say whether I take them, what I hold, then ask for what I lack.
      guestSoundsStart();
      if (swapped) safeCall(api.onOpened, [{ by: '', name: String(store.song.name || ''), mine: false, missed: true }]);
      emitStatus();
      // A catchup that did not end on the host's fingerprint: the whole song after all.
      if (offTrack) askForSong();
      return;
    }
    if (!linked) return;
    if (msg.type === MSG.ack) {
      // Mine, in the true order (protocol 12): the edit itself is the one waiting here.
      if (msg.seq !== seq + 1) { askForSong(); return; }
      seq = msg.seq;
      seenByHost(msg.lid);
      const mine = store.pendingList().find((p) => p.lid === msg.lid);
      if (!mine) { askForSong(); return; }
      const before = store.lostCount();
      store.applyRemote(copyPlain(mine.edit), { from: me, mine: true, lid: msg.lid });
      if (store.lostCount() > before) safeCall(api.onLost, [store.lostCount() - before]);
      if (touchesSounds(mine.edit)) { dropGoneIncoming(); refreshWants(); }
      return;
    }
    if (msg.type === MSG.ord) {
      if (msg.seq !== seq + 1) { askForSong(); return; }
      seq = msg.seq;
      const before = store.lostCount();
      if (msg.from === me) {
        seenByHost(msg.lid);
        store.applyRemote(msg.edit, { from: me, mine: true, lid: msg.lid });
      } else {
        store.applyRemote(msg.edit, { from: msg.from });
        flashNotes(msg.from, msg.edit);
      }
      // Own waiting edits that no longer fit under this one were taken back: say so (item 78).
      if (store.lostCount() > before) safeCall(api.onLost, [store.lostCount() - before]);
      if (touchesSounds(msg.edit)) { dropGoneIncoming(); refreshWants(); }
    } else if (msg.type === MSG.sord) {
      if (msg.seq !== seq + 1) { askForSong(); return; }
      seq = msg.seq;
      sessionStore.applyRemote(msg.op, { from: msg.from, local: msg.from === me });
    } else if (msg.type === MSG.refused) {
      seenByHost(msg.lid);
      const before = store.lostCount();
      store.refuse(msg.lid);
      if (store.lostCount() > before) safeCall(api.onLost, [store.lostCount() - before]);
    } else if (msg.type === MSG.handback) {
      // Item 102: the host gives the code back to the host of a room it came from. When the link goes,
      // the claim waits (scheduleClaim), so that host gets the code and this PC's tries land there.
      handedBack = true;
    } else if (msg.type === MSG.players) {
      const sharedBefore = hostAccepts();
      players = cleanPlayers(msg.players);
      // The host started sharing sounds: what it could not send before may come now.
      if (!sharedBefore && hostAccepts()) { tries.clear(); refreshWants(); }
      if (sharedBefore && !hostAccepts()) { incoming.clear(); asked.clear(); outgoing = []; }
      emitStatus();
    } else if (msg.type === MSG.presence) {
      if (msg.from !== me) safeCall(api.onPresence, [msg.from, msg.p]);
    } else if (msg.type === MSG.check) {
      if (msg.seq !== seq || waitingSong) return;
      if (store.confirmedHash() === msg.hash && hashValue(sessionStore.session) === msg.shash) {
        resyncs = 0;
        if (outOfStep) { outOfStep = false; roomReason = ''; emitStatus(); }
        return;
      }
      askForSong();
    } else if (msg.type === MSG.song) {
      // A bad resend is ignored: the song kept here stays, and the next check asks again.
      // Knob values not sent yet go out first: the host applies them after this song, so nothing is lost
      // (and edits already sent come back in the stream after it). Nothing is dropped by a resend.
      flushHeld();
      // Own edits not confirmed yet were sent after the host made this song: they go on it again here, and
      // come back confirmed in the stream after it (item 78; before, they were let go). Item 132: unless
      // it is another song than the one they were made on (an 'opened' was missed): then they go.
      const swapped = msg.gen !== gen;
      if (swapped) forgetOldSong();
      const res = takeSong(msg, !swapped);
      if (res === null) { waitingSong = false; return; }
      dropped = 0;
      backAgain = res.kept.length;
      roomReason = 'resynced';
      dropGoneIncoming();
      refreshWants();
      if (swapped) safeCall(api.onOpened, [{ by: '', name: String(store.song.name || ''), mine: false, missed: true }]);
      emitStatus();
    } else if (msg.type === MSG.opened) {
      // Item 132: the room's song is another one now. Stream order holds: everything of the old song came
      // before this. Waiting edits, undo, redo and held values go (store.replace); the session is the
      // host's fresh one.
      // (Its seq is taken as it is: the whole song came, so nothing before it matters any more.)
      const song = cleanSong(msg.song, o.defs);
      const session = cleanSession(msg.session);
      if (song === null || session === null) { askForSong(); return; }
      forgetOldSong();
      store.setOnline(false);
      store.replace(song);
      store.setOnline(true);
      sessionStore.replace(session, {});
      seq = msg.seq;
      gen = msg.gen;
      waitingSong = false;
      resyncs = 0;
      dropped = 0;
      backAgain = 0;
      roomReason = '';
      dropGoneIncoming();
      tries.clear();
      announceHave();
      refreshWants();
      safeCall(api.onOpened, [{ by: msg.by, name: String(song.name || ''), mine: msg.by === me, missed: false }]);
      emitStatus();
    } else if (msg.type === MSG.openRefused) {
      safeCall(api.onOpenRefused, []);
    } else {
      guestSoundMessage(msg);
    }
  }

  /**
   * Guest coming back to the same room (protocol 12): the song as the host confirmed it up to where
   * this PC was, with the edits it missed on top, in their order. `same`: it ends on the host's
   * fingerprint (else the whole song is asked for after all).
   * @param {any} msg   a catchup
   * @returns {{song: Song, same: boolean}}
   */
  function catchUp(msg) {
    const song = store.confirmedSong();
    let same = true;
    for (const m of msg.missed) {
      if (!m || m.type !== MSG.ord) continue; // the session comes whole in the catchup
      if (!m.edit || typeof m.edit !== 'object' || applyEdit(song, copyPlain(m.edit), o.defs) === null) same = false;
    }
    if (same && hashSong(song) !== msg.hash) same = false;
    return { song, same };
  }

  /** Guest: something does not match; ask the host for the whole song (once until it comes). @returns {void} */
  function askForSong() {
    if (waitingSong || outOfStep) return;
    if (resyncs >= RESYNC_GIVE_UP) {
      // The whole song came several times and still does not match: stop asking, say so.
      outOfStep = true;
      roomReason = 'outOfStep';
      emitStatus();
      return;
    }
    resyncs += 1;
    waitingSong = true;
    flushHeld();
    transport.send('host', make.needSong());
  }

  /**
   * Transport status changed. A guest who loses the host goes back to solo behaviour.
   * @param {TransportStatus} t
   * @returns {void}
   */
  function onTransportStatus(t) {
    // The claim got the code: this player hosts the room now (item 78).
    if (role === 'guest' && t.role === 'host') { tookOver(); return; }
    // An old host whose code someone else holds now (a friend took the room over while it was away):
    // it lands in that room as a friend, with its own recent edits.
    // (After the transport is done with this status: never start over inside its own handler.)
    // Fable review, finding 5 (Jon: option A): with friends still connected it keeps its room and its
    // friends instead, and asks whoever holds the code for it back (a friend of this room who took it
    // over gives it back and comes in again; see onPeerJoin). The transport keeps trying the code.
    if (role === 'host' && t.reason === 'codeBusy' && hadFriends && !landing) {
      if (peerOf.size > 0) { askForCode(); emitStatus(); return; }
      landing = true; setTimeout(landAsFriend, 0); return;
    }
    // An old host trying to land that found no room on the code: it hosts the code again (a few times).
    // A host by takeover giving the code back tries to get in a few more times first (the room's host
    // takes the code a moment after it was let go).
    if (role === 'guest' && landing && t.phase === 'failed') {
      if (giving > 0 && giving < numOr(T.takeoverTries, 6)) { giving += 1; setTimeout(joinCodeAgain, numOr(T.reconnectDelayMs, 2000)); return; }
      setTimeout(hostAgain, 0); return;
    }
    if (role === 'guest' && linked && !t.link) {
      linked = false;
      // The waiting edits stay waiting (item 78): sent again when back in. Held knob values were never sent.
      for (const h of held.values()) unsent.add(h.lid);
      held.clear();
      offlineThin.clear();
      if (heldTimer) { clearTimeout(heldTimer); heldTimer = 0; }
      sessionStore.setForward(false);
      lastPlayers = players.map((p) => Object.assign({}, p));
      // The next hello (each try to get back in) names this room and how far this PC got (protocol 12).
      if (typeof transport.setJoinInfo === 'function') transport.setJoinInfo({ name: myName, room: myRoom, seq, gen });
      scheduleClaim();
      waitingSong = false;
      // A sound half here when the host was lost is dropped: it is asked for again after the next welcome.
      incoming.clear();
      outgoing = [];
      preparing.clear();
      asked.clear();
      haveSent.clear();
      safeCall(api.onSounds, []);
    }
    emitStatus();
  }

  // ---------------------------------------------------------------- the host gone: a friend takes over (item 78)
  //
  // When the host is lost (or says bye), the room carries on on the same code. The friends of the room,
  // in the order of the players list, each start trying to take the code over: the first at once
  // (takeoverDelayMs), the next takeoverStepMs later, and so on, while all of them keep trying to get
  // back in. The service holds a code for one PC only, so exactly one gets it: that one hosts the room
  // with its own copy of the song, and the others' tries land in its room; their waiting edits go on
  // its song (see the welcome). A host whose link came back while a friend held its code lands in that
  // room as a friend too, with its own recent edits; if nobody holds the code it hosts it again.

  /** Friend that lost the host: when to start trying to take the code over. @returns {void} */
  function scheduleClaim() {
    stopClaiming();
    const friends = lastPlayers.filter((p) => !p.host);
    const rank = friends.findIndex((p) => p.id === me);
    if (rank < 0) return;
    // Item 102: a host that said it gives the code back (handback): every friend waits as long as the whole
    // list would take, so the room's host gets the code first (a friend claiming at once split the room).
    const late = handedBack ? (friends.length + 1) * numOr(T.takeoverStepMs, 8000) : 0;
    const wait = numOr(T.takeoverDelayMs, 500) + rank * numOr(T.takeoverStepMs, 8000) + late;
    claimTimer = setTimeout(() => {
      claimTimer = 0;
      if (role === 'guest' && !linked && typeof transport.claim === 'function') transport.claim();
    }, wait);
  }

  /** @returns {void} */
  function stopClaiming() {
    if (claimTimer) { clearTimeout(claimTimer); claimTimer = 0; }
    if (typeof transport.stopClaim === 'function') transport.stopClaim();
  }

  /** The claim got the code: host the room with this PC's copy of the song. @returns {void} */
  function tookOver() {
    stopClaiming();
    tookFrom = cleanLine([myRoom].concat(myLine));
    myOldId = me;
    const mine = lastPlayers.find((p) => p.id === me);
    // Own waiting edits are the room's song now; the tag stays this player's own (ids stay unique: the
    // old host's 'h-' ids may still come back with it).
    store.setOnline(false);
    sessionStore.setForward(false);
    role = 'host';
    me = HOST_ID;
    known.clear();
    peerOf.clear();
    guestCounter = 0;
    for (const p of lastPlayers) {
      const n = /^g([0-9]+)$/.exec(p.id);
      if (n) guestCounter = Math.max(guestCounter, Number(n[1]));
    }
    players = [{ id: HOST_ID, name: myName, color: mine ? mine.color : 0, host: true, sounds: !!SS && myAccept }];
    linked = false;
    wasLinked = false;
    waitingSong = false;
    unsent.clear();
    offlineThin.clear();
    held.clear();
    hadFriends = false;
    ownLog = [];
    checkedSeq = -1;
    // Another room now (its stream goes on from this PC's song): friends coming back get the whole song.
    roomId = newRoomId();
    recent = [];
    gotFrom.clear();
    if (o.keepLog) log = { start: copyPlain(store.song), startSession: copyPlain(sessionStore.session), entries: [] };
    if (checkTimer) clearInterval(checkTimer);
    checkTimer = setInterval(sendCheck, T.checkEveryMs);
    // Sounds: start over as a host (friends say again what they hold when they come back).
    friendAccepts.clear(); friendHas.clear(); wantsOf.clear(); fetching.clear();
    incoming.clear(); outgoing = []; preparing.clear(); asked.clear(); haveSent.clear();
    roomReason = 'tookOver';
    emitStatus();
  }

  /**
   * Host that kept its room while someone else holds its code (finding 5): ask the holder for it back,
   * once at a time. When the holder let go, the code is tried again at once.
   * @returns {void}
   */
  function askForCode() {
    if (asking || typeof transport.askBack !== 'function') return;
    asking = transport.askBack({ name: myName, reclaim: roomId }, (gave) => {
      asking = false;
      if (gave && role === 'host') transport.retryCode();
    });
  }

  /**
   * Host by takeover: the host of the room it came from is back with friends and asks for the code
   * (finding 5): let it go and join that room again, with this PC's own edits made meanwhile (as an
   * old host lands: landAsFriend).
   * @param {string} room  the id of the room whose host asks (one of tookFrom)
   * @returns {void}
   */
  function giveCodeBack(room) {
    landing = true;
    // Item 102: the friends of this room are told first (a moment before the links go, as a bye is), so
    // none of them takes the code over before that room's host gets it.
    const friends = Array.from(peerOf.values());
    for (const gid of friends) transport.send(gid, make.handback(room));
    const wait = friends.length ? numOr(T.byeCloseMs, 300) : 0;
    // Item 102: every edit of this room since the takeover goes along (the stream kept for friends coming
    // back, every player's), not only this PC's own: the friends of this room land in that room too, and
    // what they did here is no longer waiting on their PCs (this room confirmed it).
    // (Not counted as lost when they do not fit: most were seen by that room's friends already.)
    const all = recent.filter((m) => m && m.type === MSG.ord && m.edit).map((m) => ({ edit: copyPlain(m.edit), alone: false }));
    setTimeout(() => {
      landAsFriend(all);
      if (role === 'guest' && landing) { giving = 1; carry = { room, edits: all }; }
    }, wait);
  }

  /** Host by takeover giving the code back: one more try to get into the room's host. @returns {void} */
  function joinCodeAgain() {
    if (role !== 'guest' || !landing || giving === 0) return;
    const code = transport.status().code;
    if (!code) { setTimeout(hostAgain, 0); return; }
    transport.join(code, { name: myName }).catch(() => { /* the status says */ });
  }

  /**
   * Old host: its code is held by someone else now; join it as a friend.
   * @param {{edit: Edit, alone: boolean}[]} [given]  the edits to bring (a host by takeover giving the code
   *        back: its room's stream); left out = this PC's own recent edits
   * @returns {void}
   */
  function landAsFriend(given) {
    landing = false;
    const code = transport.status().code;
    if (role !== 'host' || !code) return;
    hostTries += 1;
    if (hostTries > numOr(T.takeoverTries, 6)) { giveUpCode(); return; }
    const since = aloneSince;
    const edits = given || ownLog.map((x) => ({ edit: x.edit, alone: x.at > since }));
    const keepTries = hostTries;
    const keepGen = gen;
    // Leave the host's side quietly (nobody is there to hear a bye), keep the song.
    resetRoom();
    hostTries = keepTries;
    gen = keepGen; // item 132: its edits go on that room's song only if it is still the same song
    role = 'guest';
    landing = true;
    landingEdits = edits;
    emitStatus();
    transport.join(code, { name: myName }).catch(() => { /* the status says */ });
  }

  /** Old host: no room on its code after all: host it again, with the song as it is. @returns {void} */
  function hostAgain() {
    if (!landing) return;
    const code = transport.status().code;
    hostTries += 1;
    if (hostTries > numOr(T.takeoverTries, 6) || !code) { giveUpCode(); return; }
    const keepTries = hostTries;
    landing = false;
    landingEdits = [];
    giving = 0;
    const keepGen = gen;
    api.host(code).catch(() => { /* the status says */ });
    // Item 132: still the same song (friends coming back keep their waiting edits on it).
    if (keepGen !== '') gen = keepGen;
    hostTries = keepTries;
    hadFriends = true;
  }

  /** The code went back and forth too often: stop, keep the song, say so. @returns {void} */
  function giveUpCode() {
    transport.close(true);
    role = 'none';
    resetRoom();
    roomReason = 'codeLost';
    emitStatus();
  }

  // ---------------------------------------------------------------- players' own sounds
  //
  // The host passes every sound on: a friend who loads a file sends its samples to the host only
  // (when the host asks), and the host sends them to every friend who asks. A friend asks the host for
  // each sound of the song's table it lacks, if it takes sounds from friends and the host shares them.
  // Pieces go out from one pump at a capped rate, and never while the connection still holds
  // soundMaxBacklogBytes: edits are sent at once, in between, so jamming stays live. Every complete
  // sound is checked (SoundSide.receive: size and SHA-256) before it is kept; a piece out of order, too
  // long, of another size than the table says, or for a sound nobody asked for drops the transfer.
  // A link that breaks drops what was half here; it is asked for again after the next welcome.

  /**
   * A number from the timing, or a default.
   * @param {any} v
   * @param {number} fallback
   * @returns {number}
   */
  function numOr(v, fallback) {
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback;
  }

  /**
   * Item 102: a room's line as it travels (welcome, catchup): room ids only, no empty ones, no repeats,
   * at most LINE_MAX.
   * @param {any} v
   * @returns {string[]}
   */
  function cleanLine(v) {
    /** @type {string[]} */
    const out = [];
    if (!Array.isArray(v)) return out;
    for (const x of v) {
      if (typeof x !== 'string' || x === '' || x.length > 64 || out.indexOf(x) >= 0) continue;
      out.push(x);
      if (out.length >= LINE_MAX) break;
    }
    return out;
  }

  /** @returns {Object<string, import('../song/song.js').SoundEntry>} the song's table of loaded sounds */
  function table() {
    const t = /** @type {any} */ (store.song).sounds;
    return t && typeof t === 'object' ? t : {};
  }

  /** @param {string} id @returns {boolean} */
  function inTable(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(table(), id);
  }

  /** True when the room passes sounds on (the host takes them). @returns {boolean} */
  function hostAccepts() {
    if (!SS) return false;
    if (role === 'host') return myAccept;
    const h = players.find((p) => p.host);
    return !!h && h.sounds === true;
  }

  /**
   * True when an edit (or a batch) changes the song's table of sounds.
   * @param {any} edit
   * @returns {boolean}
   */
  function touchesSounds(edit) {
    if (!edit || typeof edit !== 'object') return false;
    if (edit.op === 'soundAdd' || edit.op === 'soundRemove') return true;
    return edit.op === 'batch' && Array.isArray(edit.edits) && edit.edits.some(touchesSounds);
  }

  /**
   * Ids from a message: strings only, each once, at most twice the song limit.
   * @param {any[]} list
   * @returns {string[]}
   */
  function cleanIds(list) {
    const cap = 2 * numOr(/** @type {any} */ (o.defs).limits && /** @type {any} */ (o.defs).limits.maxSounds, 32);
    /** @type {string[]} */
    const out = [];
    for (const id of list) {
      if (out.length >= cap) break;
      if (typeof id === 'string' && id.length > 0 && id.length <= 64 && !out.includes(id)) out.push(id);
    }
    return out;
  }

  /**
   * Note a dropped transfer (the newest 20 are kept) and tell the screens.
   * @param {string} id
   * @param {string} why
   * @param {string} from
   * @returns {void}
   */
  function soundProblem(id, why, from) {
    soundProblems.push({ id, why, from });
    if (soundProblems.length > 20) soundProblems = soundProblems.slice(-20);
  }

  /**
   * Send one message to a guestId (host) or to the host (friend).
   * @param {string} to
   * @param {Object} msg
   * @returns {void}
   */
  function sendTo(to, msg) {
    if (role === 'host') transport.send(to, msg);
    else if (role === 'guest' && linked) transport.send('host', msg);
  }

  /**
   * Put a sound's samples in line to go out to `to` (read from the SoundSide first).
   * @param {string} to   a guestId (host) or 'host' (friend)
   * @param {string} id
   * @returns {void}
   */
  function enqueue(to, id) {
    if (!SS) return;
    const key = to + '|' + id;
    // Asked again while it is being sent: the other side dropped what it had, so start again from the top.
    const sending = outgoing.find((it) => it.to === to && it.id === id);
    if (sending) { sending.at = 0; return; }
    if (preparing.has(key)) return;
    preparing.add(key);
    const roleThen = role;
    SS.read(id).then((bytes) => {
      if (!preparing.delete(key) || role !== roleThen) return;
      const entry = table()[id];
      if (!bytes || !entry || bytes.length !== entry.bytes) { sendTo(to, make.sndNone([id])); return; }
      outgoing.push({ to, id, bytes, at: 0 });
      startPump();
    }, () => { preparing.delete(key); sendTo(to, make.sndNone([id])); });
  }

  /** @returns {void} */
  function startPump() {
    if (pumpTimer || outgoing.length === 0) return;
    pumpTimer = setTimeout(pump, 0);
  }

  /** Hand out sound pieces within the rate and the connections' backlog. @returns {void} */
  function pump() {
    pumpTimer = 0;
    const rate = numOr(T.soundBytesPerSec, 1500000);
    const tick = numOr(T.soundTickMs, 20);
    const t = now();
    const dt = pumpLast ? Math.min(250, t - pumpLast) : tick;
    pumpLast = t;
    // Credit for what may be sent now; a pause does not save up more than a quarter second.
    pumpCredit = Math.min(pumpCredit + (rate * dt) / 1000, rate / 4);
    const maxBacklog = numOr(T.soundMaxBacklogBytes, 24576);
    let moved = true;
    while (pumpCredit > 0 && moved && outgoing.length > 0) {
      moved = false;
      for (let i = 0; i < outgoing.length && pumpCredit > 0; i++) {
        const it = outgoing[i];
        // Gone from the song, or the other side is gone: stop sending it.
        const gone = !inTable(it.id) || (role === 'host' ? !known.has(it.to) || playerOf(it.to) === '' : !(role === 'guest' && linked));
        if (gone) { outgoing.splice(i, 1); i -= 1; continue; }
        if (transport.backlog(it.to) > maxBacklog) continue;
        const end = Math.min(it.bytes.length, it.at + chunkRaw);
        const data = toBase64(it.bytes.subarray(it.at, end));
        sendTo(it.to, make.sndPart(it.id, it.at, it.bytes.length, data));
        pumpCredit -= data.length + 80;
        it.at = end;
        moved = true;
        if (it.at >= it.bytes.length) { outgoing.splice(i, 1); i -= 1; }
      }
    }
    safeCall(api.onSounds, []);
    if (outgoing.length > 0) pumpTimer = setTimeout(pump, tick);
    else { pumpLast = 0; pumpCredit = 0; }
  }

  /**
   * One piece of a sound came in.
   * @param {string} from   a guestId (host) or 'host' (friend)
   * @param {any} msg       sndPart
   * @returns {void}
   */
  function receivePart(from, msg) {
    if (!SS) return;
    const id = msg.id;
    const tr = incoming.get(id);
    if (tr && tr.from !== from) return; // another sender of the same sound: the first one goes on
    // Only what this PC asked for, from whom it asked.
    // Pieces nobody asked for (or the rest of a transfer that was dropped) are ignored, quietly.
    const askedHere = role === 'guest' ? asked.has(id) && myAccept : fetching.get(id) === playerOf(from) && myAccept;
    if (!tr && (!askedHere || msg.at !== 0)) return;
    const entry = inTable(id) ? table()[id] : null;
    if (!entry) { failTransfer(id, 'unknown', from); return; }
    if (SS.has(id)) { incoming.delete(id); return; }
    if (!Number.isInteger(msg.total) || msg.total !== entry.bytes || msg.total > o.defs.limits.maxSoundBytes) { failTransfer(id, 'size', from); return; }
    let cur = tr;
    if (!cur) {
      // Room for exactly the size the song's table gives (within the song's limits), nothing more.
      cur = { from, total: msg.total, got: 0, buf: new Uint8Array(msg.total) };
      incoming.set(id, cur);
    }
    if (msg.at !== cur.got) { failTransfer(id, 'order', from); return; }
    const bytes = fromBase64(msg.data);
    if (!bytes || bytes.length === 0 || cur.got + bytes.length > cur.total) { failTransfer(id, 'length', from); return; }
    cur.buf.set(bytes, cur.got);
    cur.got += bytes.length;
    if (cur.got === cur.total) {
      incoming.delete(id);
      finishSound(id, entry, cur.buf, from);
    }
    safeCall(api.onSounds, []);
  }

  /**
   * A sound came in whole: checked and kept by the SoundSide, then passed on (host).
   * @param {string} id
   * @param {import('../song/song.js').SoundEntry} entry
   * @param {Uint8Array} bytes
   * @param {string} from
   * @returns {void}
   */
  function finishSound(id, entry, bytes, from) {
    if (!SS) return;
    const roleThen = role;
    SS.receive(id, entry, bytes).then((good) => {
      if (role !== roleThen) return;
      if (!good) { failTransfer(id, 'hash', from); return; }
      tries.delete(id);
      if (role === 'guest') asked.delete(id);
      else { fetching.delete(id); hostRefresh(); }
      safeCall(api.onSounds, []);
    }, () => failTransfer(id, 'hash', from));
  }

  /**
   * A transfer did not work: drop what came, note why, and try again a while later (at most
   * soundTries times in a row). A wrong sound from a friend is not asked of that friend again.
   * @param {string} id
   * @param {string} why
   * @param {string} from
   * @returns {void}
   */
  function failTransfer(id, why, from) {
    const tr = incoming.get(id);
    if (tr && tr.from === from) incoming.delete(id);
    soundProblem(id, why, from);
    tries.set(id, (tries.get(id) || 0) + 1);
    if (role === 'guest') asked.delete(id);
    else if (role === 'host') {
      const pid = playerOf(from);
      if (fetching.get(id) === pid) fetching.delete(id);
      const set = friendHas.get(pid);
      if (set && why !== 'order') set.delete(id);
    }
    if (!soundRetryTimer) {
      soundRetryTimer = setTimeout(() => {
        soundRetryTimer = 0;
        if (role === 'guest') refreshWants(); else hostRefresh();
      }, numOr(T.soundRetryMs, 1000));
    }
    safeCall(api.onSounds, []);
  }

  /** Drop what is coming in for sounds no longer in the song. @returns {void} */
  function dropGoneIncoming() {
    for (const id of Array.from(incoming.keys())) if (!inTable(id)) incoming.delete(id);
    for (const id of Array.from(asked)) if (!inTable(id)) asked.delete(id);
  }

  /** Friend: ask the host for every sound of the song this PC lacks (when it takes them and the host shares). @returns {void} */
  function refreshWants() {
    if (role !== 'guest' || !linked || !SS || !myAccept || !hostAccepts()) return;
    const max = numOr(T.soundTries, 3);
    const ids = Object.keys(table()).filter((id) => !SS.has(id) && !asked.has(id) && !incoming.has(id) && (tries.get(id) || 0) < max);
    if (ids.length === 0) return;
    for (const id of ids) asked.add(id);
    transport.send('host', make.sndWant(ids));
  }

  /** Friend: tell the host which sounds of the song this PC holds (once each). @returns {void} */
  function announceHave() {
    if (role !== 'guest' || !linked || !SS) return;
    const ids = Object.keys(table()).filter((id) => SS.has(id) && !haveSent.has(id));
    if (ids.length === 0) return;
    for (const id of ids) haveSent.add(id);
    transport.send('host', make.sndHave(ids));
  }

  /** Friend, after every welcome: the setting, what I hold, what I lack. @returns {void} */
  function guestSoundsStart() {
    incoming.clear();
    outgoing = [];
    preparing.clear();
    asked.clear();
    haveSent.clear();
    if (!SS) return;
    transport.send('host', make.soundsOk(myAccept));
    announceHave();
    refreshWants();
  }

  /**
   * Host: forget what was going on with one friend's sounds (they left, or came back).
   * @param {string} pid
   * @param {string} guestId
   * @returns {void}
   */
  function forgetFriendSounds(pid, guestId) {
    friendHas.delete(pid);
    wantsOf.delete(pid);
    outgoing = outgoing.filter((it) => it.to !== guestId);
    for (const key of Array.from(preparing)) if (key.startsWith(guestId + '|')) preparing.delete(key);
    for (const [id, tr] of Array.from(incoming.entries())) if (tr.from === guestId) incoming.delete(id);
    for (const [id, p] of Array.from(fetching.entries())) if (p === pid) fetching.delete(id);
  }

  /**
   * Host: get every sound of the song it lacks from a friend who has it, and send what friends wait for.
   * @returns {void}
   */
  function hostRefresh() {
    if (role !== 'host' || !SS || !myAccept) return;
    const max = numOr(T.soundTries, 3);
    for (const id of Object.keys(table())) {
      if (SS.has(id) || fetching.has(id) || incoming.has(id) || (tries.get(id) || 0) >= max) continue;
      for (const [pid, set] of friendHas) {
        const guestId = peerOf.get(pid);
        if (!guestId || !set.has(id)) continue;
        fetching.set(id, pid);
        transport.send(guestId, make.sndWant([id]));
        break;
      }
    }
    for (const [pid, set] of wantsOf) {
      const guestId = peerOf.get(pid);
      for (const id of Array.from(set)) {
        if (!inTable(id)) { set.delete(id); continue; }
        if (guestId && SS.has(id)) { set.delete(id); enqueue(guestId, id); }
      }
    }
  }

  /**
   * Host: a sound message from a friend.
   * @param {string} guestId
   * @param {string} pid
   * @param {any} msg
   * @returns {void}
   */
  function hostSoundMessage(guestId, pid, msg) {
    if (msg.type === MSG.soundsOk) {
      friendAccepts.set(pid, msg.on === true);
      const p = players.find((x) => x.id === pid);
      if (p) p.sounds = msg.on === true;
      if (msg.on !== true) { outgoing = outgoing.filter((it) => it.to !== guestId); wantsOf.delete(pid); }
      sendPlayers();
      emitStatus();
    } else if (msg.type === MSG.sndHave) {
      if (!SS) return;
      let set = friendHas.get(pid);
      if (!set) { set = new Set(); friendHas.set(pid, set); }
      for (const id of cleanIds(msg.ids)) if (inTable(id)) set.add(id);
      hostRefresh();
    } else if (msg.type === MSG.sndWant) {
      const ids = cleanIds(msg.ids);
      // This room shares no sounds, or the friend said it takes none: nothing is sent.
      if (!SS || !myAccept || friendAccepts.get(pid) !== true) { if (ids.length) transport.send(guestId, make.sndNone(ids)); return; }
      /** @type {string[]} */
      const none = [];
      for (const id of ids) {
        if (!inTable(id)) { none.push(id); continue; }
        if (SS.has(id)) { enqueue(guestId, id); continue; }
        let set = wantsOf.get(pid);
        if (!set) { set = new Set(); wantsOf.set(pid, set); }
        set.add(id);
      }
      if (none.length) transport.send(guestId, make.sndNone(none));
      hostRefresh();
    } else if (msg.type === MSG.sndNone) {
      for (const id of cleanIds(msg.ids)) {
        if (fetching.get(id) === pid) fetching.delete(id);
        const set = friendHas.get(pid);
        if (set) set.delete(id);
      }
      hostRefresh();
    } else if (msg.type === MSG.sndPart) {
      receivePart(guestId, msg);
    }
  }

  /**
   * Friend: a sound message from the host.
   * @param {any} msg
   * @returns {void}
   */
  function guestSoundMessage(msg) {
    if (msg.type === MSG.sndWant) {
      // The host fetches a sound this PC holds (one loaded here): sent whatever this player's own setting.
      /** @type {string[]} */
      const none = [];
      for (const id of cleanIds(msg.ids)) {
        if (SS && SS.has(id) && inTable(id)) enqueue('host', id); else none.push(id);
      }
      if (none.length) transport.send('host', make.sndNone(none));
    } else if (msg.type === MSG.sndNone) {
      // The host cannot send these (the room shares no sounds, or the sound is not in its song).
      for (const id of cleanIds(msg.ids)) { asked.delete(id); tries.set(id, numOr(T.soundTries, 3)); }
      safeCall(api.onSounds, []);
    } else if (msg.type === MSG.sndPart) {
      receivePart('host', msg);
    }
  }

  // ---------------------------------------------------------------- both

  /**
   * Tell the screens about other players' new notes (inside batches too).
   * @param {string} from
   * @param {any} edit
   * @returns {void}
   */
  function flashNotes(from, edit) {
    if (!api.onNoteFlash || !edit || typeof edit !== 'object') return;
    if (edit.op === 'batch' && Array.isArray(edit.edits)) { for (const e of edit.edits) flashNotes(from, e); return; }
    if (edit.op !== 'noteAdd' || !edit.note) return;
    // A note edit names its pattern and its instrument (song format 4).
    if (typeof edit.patternId !== 'string' || !Object.prototype.hasOwnProperty.call(store.song.patterns, edit.patternId)) return;
    if (typeof edit.trackId !== 'string' || !Object.prototype.hasOwnProperty.call(store.song.tracks, edit.trackId)) return;
    safeCall(api.onNoteFlash, [from, { trackId: edit.trackId, patternId: edit.patternId, noteId: edit.note.id }]);
  }

  /**
   * Send this player's presence now (host: to everyone; guest: to the host).
   * @returns {void}
   */
  function sendPresence() {
    presenceTimer = 0;
    if (!presence || role === 'none') return;
    presenceLast = now();
    if (role === 'host') transport.broadcast(make.presence(me, presence));
    else if (linked) transport.send('host', make.presence('', presence));
  }

  /** Forget the room's state (not the song). @returns {void} */
  function resetRoom() {
    if (checkTimer) { clearInterval(checkTimer); checkTimer = 0; }
    if (heldTimer) { clearTimeout(heldTimer); heldTimer = 0; }
    if (presenceTimer) { clearTimeout(presenceTimer); presenceTimer = 0; }
    held.clear();
    lastSent.clear();
    known.clear();
    peerOf.clear();
    players = [];
    seq = 0;
    gen = '';
    me = '';
    roomReason = '';
    dropped = 0;
    linked = false;
    wasLinked = false;
    resyncs = 0;
    outOfStep = false;
    waitingSong = false;
    guestCounter = 0;
    log = null;
    unsent.clear();
    offlineThin.clear();
    backAgain = 0;
    stopClaiming();
    lastPlayers = [];
    myOldId = '';
    tookFrom = [];
    asking = false;
    giving = 0;
    landing = false;
    landingEdits = [];
    carry = { room: '', edits: [] };
    checkedSeq = -1;
    idleChecks = 0;
    hadFriends = false;
    ownLog = [];
    aloneSince = Infinity;
    roomId = '';
    recent = [];
    gotFrom.clear();
    myRoom = '';
    myLine = [];
    handedBack = false;
    sentLog = [];
    sentBase = 0;
    store.setOnline(false);
    sessionStore.setForward(false);
    friendAccepts.clear();
    friendHas.clear();
    wantsOf.clear();
    fetching.clear();
    incoming.clear();
    outgoing = [];
    preparing.clear();
    asked.clear();
    haveSent.clear();
    tries.clear();
    soundProblems = [];
    if (pumpTimer) { clearTimeout(pumpTimer); pumpTimer = 0; }
    if (soundRetryTimer) { clearTimeout(soundRetryTimer); soundRetryTimer = 0; }
    pumpLast = 0;
    pumpCredit = 0;
  }

  transport.onStatus = onTransportStatus;
  transport.onPeerJoin = onPeerJoin;
  transport.onReclaim = onReclaim;
  transport.onPeerLeave = onPeerLeave;
  transport.onMessage = (from, msg) => {
    if (role === 'host') hostMessage(from, msg);
    else if (role === 'guest' && from === 'host') guestMessage(msg);
  };
  store.setOnLocalEdit(onLocalEdit);
  sessionStore.onLocalOp = onLocalOp;

  Object.assign(api, {
    /**
     * Host the song that is open now. With a code: open that code again.
     * @param {string} [code]
     * @returns {Promise<void>}
     */
    async host(code) {
      if (role !== 'none') api.leave();
      resetRoom();
      role = 'host';
      me = HOST_ID;
      store.setPlayerTag(HOST_ID);
      roomId = newRoomId();
      gen = newRoomId();
      players = [{ id: HOST_ID, name: myName, color: 0, host: true, sounds: !!SS && myAccept }];
      if (o.keepLog) log = { start: copyPlain(store.song), startSession: copyPlain(sessionStore.session), entries: [] };
      checkTimer = setInterval(sendCheck, T.checkEveryMs);
      emitStatus();
      await transport.host(code && isCode(cleanCode(code)) ? cleanCode(code) : undefined);
    },

    /**
     * Join a room by its code. The song open now is replaced by the host's.
     * @param {string} code
     * @returns {Promise<void>}
     */
    async join(code) {
      if (role !== 'none') api.leave();
      resetRoom();
      role = 'guest';
      emitStatus();
      await transport.join(cleanCode(code), { name: myName });
    },

    /** Leave on purpose (the host says bye to everyone). The song stays. @returns {void} */
    leave() {
      if (role === 'none') return;
      flushHeld();
      transport.close(false);
      role = 'none';
      resetRoom();
      hostTries = 0;
      emitStatus();
    },

    status,

    /**
     * Item 132: open this song for the whole room. The host swaps at once (onOpened follows right away); a
     * friend sends it to the host and swaps when the host's 'opened' comes back (onOpened then).
     * @param {Song} song   a checked song (a song file or library entry, already converted if old)
     * @returns {boolean} false when not in a room, or a friend away from the host (nothing was sent)
     */
    openSong(song) {
      if (!song || typeof song !== 'object') return false;
      if (role === 'host') {
        const clean = cleanSong(copyPlain(song), o.defs);
        if (clean === null) return false;
        swapSong(clean, me);
        return true;
      }
      if (role === 'guest' && linked) return transport.send('host', make.open(copyPlain(song)));
      return false;
    },

    /**
     * This player's pointer and place, sent at a capped rate (the newest always goes out).
     * @param {Object} p  { trackId, view, x, y, ... } small plain data
     * @returns {void}
     */
    setPresence(p) {
      if (!p || typeof p !== 'object' || Array.isArray(p)) return;
      if (JSON.stringify(p).length > T.presenceMaxBytes) return;
      presence = copyPlain(p);
      if (role === 'none' || presenceTimer) return;
      const wait = presenceLast + presenceGapMs - now();
      if (wait <= 0) sendPresence();
      else presenceTimer = setTimeout(sendPresence, wait);
    },

    /**
     * This player's setting "take sounds from friends" changed: told to the room at once. Switched on
     * in a room, it asks for every sound it lacks. A host that switches it off stops sharing sounds in
     * this room (see net/README.md "Sounds").
     * @param {boolean} on
     * @returns {void}
     */
    setAcceptSounds(on) {
      const was = myAccept;
      myAccept = on === true;
      if (was === myAccept) return;
      tries.clear();
      if (role === 'host') {
        const self = players.find((p) => p.id === me);
        if (self) self.sounds = !!SS && myAccept;
        if (!myAccept) { outgoing = []; incoming.clear(); fetching.clear(); wantsOf.clear(); preparing.clear(); }
        sendPlayers();
        hostRefresh();
      } else if (role === 'guest' && linked) {
        transport.send('host', make.soundsOk(myAccept));
        if (!myAccept) { incoming.clear(); asked.clear(); } else refreshWants();
      }
      safeCall(api.onSounds, []);
      emitStatus();
    },

    /**
     * This PC has new samples of its own (a sound file loaded here, or a song opened with sounds):
     * a friend tells the host it holds them, so the host can fetch them for the others.
     * @returns {void}
     */
    soundsChanged() {
      if (role === 'guest') { announceHave(); refreshWants(); } else if (role === 'host') hostRefresh();
    },

    /**
     * Try again for every sound that did not arrive whole (the screens' "Fetch again" button): the
     * count of tries starts over and what is missing is asked for at once. Senders that sent a
     * wrong sound stay skipped.
     * @returns {void}
     */
    retrySounds() {
      tries.clear();
      if (role === 'guest' && linked) refreshWants();
      else if (role === 'host') hostRefresh();
      safeCall(api.onSounds, []);
    },

    /** @returns {SoundTransfers} */
    soundStatus() {
      /** @type {string[]} */
      const failed = [];
      for (const [id, n] of tries) if (n >= numOr(T.soundTries, 3)) failed.push(id);
      return {
        accept: myAccept,
        shared: role !== 'none' && hostAccepts(),
        arriving: Array.from(incoming.entries()).map(([id, tr]) => ({ id, got: tr.got, total: tr.total })),
        sending: outgoing.map((it) => ({ id: it.id, to: role === 'host' ? playerOf(it.to) : HOST_ID, sent: it.at, total: it.bytes.length })),
        waiting: role === 'guest' ? Array.from(asked).filter((id) => !incoming.has(id)) : Array.from(fetching.keys()).filter((id) => !incoming.has(id)),
        failed,
        problems: soundProblems.slice(),
      };
    },

    debug: {
      /** Host with keepLog: the song at hosting time and every ordered edit and op since. */
      log: () => (log ? copyPlain(log) : null),
      held: () => held.size,
      seq: () => seq,
      /** Item 132: the room's song generation now. */
      gen: () => gen,
      /** Send the fingerprints now (host), changed or not. */
      check: () => sendCheck(true),
    },
  });
  return api;
}
