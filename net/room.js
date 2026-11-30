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
// - Knob drags are thinned out: per knob (track and param) at most knobSendPerSec values a second go
//   out; a value that waits is replaced by a newer one; the last one always goes out. The local song
//   and screen never wait. Before anything else is sent, the waiting knob values go first.
// - Now and then the host sends a fingerprint of the song and session ('check'); a friend whose
//   fingerprint differs asks for the whole song ('needSong').
// - A friend who loses the host keeps the song and plays solo (the stores go back to solo
//   behaviour); the transport keeps trying. When it gets back in, the friend gets the whole song
//   again; its edits the host never got are dropped (status.reason 'resynced', status.dropped).

import { HOST_ID, MSG, make, cleanName, isCode, cleanCode } from './protocol.js';
import { knobKey, reportLater } from '../song/store.js';
import { resolveSessionOp } from '../song/session.js';
import { hashSong, hashValue } from '../song/hash.js';
import { copyPlain } from '../song/song.js';
import { cleanSong, cleanSession } from '../song/validate.js';

/** @typedef {import('../song/store.js').Store} Store */
/** @typedef {import('../song/sessionStore.js').SessionStore} SessionStore */
/** @typedef {import('../song/song.js').Edit} Edit */
/** @typedef {import('./transport.js').Transport} Transport */
/** @typedef {import('./transport.js').TransportStatus} TransportStatus */

/**
 * @typedef {Object} Player
 * @property {string} id      also the tag of the ids this player makes
 * @property {string} name
 * @property {number} color   0..11, no two the same
 * @property {boolean} host
 */

/**
 * @typedef {Object} RoomStatus
 * @property {'none'|'host'|'guest'} role
 * @property {string} code
 * @property {'idle'|'opening'|'open'|'failed'|'closed'} phase
 * @property {boolean} link        guest: in the room right now (welcomed, host reachable). host: the code is open
 * @property {boolean} server      in touch with the join-code service
 * @property {string} reason       '' or: failed 'unreachable' | 'notFound' | 'full' | 'version' | 'cannotConnect' | 'taken' | 'noPeerJs';
 *                                 guest 'hostLost' (keeps trying) | 'hostLeft' | 'resynced' (got the whole song again) |
 *                                 'badSong' (the host's song did not pass song/validate.js: not joined) |
 *                                 'outOfStep' (the whole song came 3 times and still differs: stopped asking);
 *                                 host 'codeBusy' | 'playerLeft' | 'playerLost'
 * @property {string} otherVersion with reason 'version': the other side's version
 * @property {Player[]} players
 * @property {string} me           this player's id ('' when not in a room)
 * @property {number} dropped      guest: how many of this player's edits were dropped at the last resync
 * @property {number} seq          the last stream number applied
 * @property {number} waiting      guest: own edits not yet confirmed by the host
 * @property {number} netErrors    connection errors so far (a message the connection refused); should stay 0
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
  /** Resyncs in a row whose next check still did not match; at RESYNC_GIVE_UP the friend stops asking. */
  const RESYNC_GIVE_UP = 3;

  /** @type {'none'|'host'|'guest'} */
  let role = 'none';
  let me = '';
  /** @type {Player[]} */
  let players = [];
  let seq = 0;
  let roomReason = '';
  let dropped = 0;

  // Guest.
  let linked = false;          // welcomed and the host reachable
  let wasLinked = false;       // welcomed at least once in this join
  let unsentAtLoss = 0;        // knob values still held (never sent) when the host was lost
  let resyncs = 0;             // whole songs asked for since the last matching check
  let outOfStep = false;       // gave up asking: the songs keep differing
  let offlineEdits = 0;        // edits made while the host was lost
  let waitingSong = false;     // asked for the whole song, not here yet

  // Host.
  /** @type {Map<string, {id: string, color: number, name: string}>} transport guestId -> player */
  const known = new Map();
  /** @type {Map<string, string>} player id -> transport guestId, for the friends in the room now */
  const peerOf = new Map();
  let guestCounter = 0;
  /** @type {any} */ let checkTimer = 0;
  /** @type {{ start: any, entries: Object[] }|null} */
  let log = null;

  // Knob thinning.
  /** @type {Map<string, {edit: Edit, lid: number, order: number, due: number}>} */
  const held = new Map();
  /** @type {Map<string, number>} */
  const lastSent = new Map();
  let heldOrder = 0;
  /** @type {any} */ let heldTimer = 0;

  // Presence.
  /** @type {Object|null} */ let presence = null;
  let presenceLast = 0;
  /** @type {any} */ let presenceTimer = 0;

  /** @type {Room} */
  const api = /** @type {any} */ ({ onStatus: null, onPresence: null, onNoteFlash: null });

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
      seq,
      waiting: store.pendingCount(),
      netErrors: t.sendErrors || 0,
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
      out.push({ id: p.id, name: cleanName(p.name, T.nameMaxLength, 'Player'), color, host: p.host === true });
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
    else if (role === 'guest' && linked) transport.send('host', make.edit(lid, edit));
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
    for (const [key, at] of Array.from(lastSent.entries())) if (t - at > 2000 && !held.has(key)) lastSent.delete(key);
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
   * A knob edit: send now, or hold it until its knob may send again (a newer value replaces it).
   * @param {string} key
   * @param {Edit} edit
   * @param {number} lid
   * @returns {void}
   */
  function knob(key, edit, lid) {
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
    held.set(key, { edit, lid, order: ++heldOrder, due: last + knobGapMs });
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
    if (role === 'guest' && !linked) { offlineEdits += 1; return; }
    const key = knobKey(edit);
    if (key !== null) { knob(key, edit, info.lid); return; }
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
      transport.send('host', make.sop(op));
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
    transport.broadcast(make.ord(seq, from, lid, edit));
    if (log) log.entries.push({ kind: 'edit', seq, from, edit: copyPlain(edit) });
  }

  /**
   * Host: give a session op (already applied here) the next number and send it to everyone.
   * @param {Object} op
   * @param {string} from
   * @returns {void}
   */
  function orderOp(op, from) {
    seq += 1;
    transport.broadcast(make.sord(seq, from, op));
    if (log) log.entries.push({ kind: 'op', seq, from, op: copyPlain(op) });
  }

  /** Host: send the fingerprints. @returns {void} */
  function sendCheck() {
    if (role !== 'host' || peerOf.size === 0) return;
    flushHeld(); // the song must match seq: nothing applied here may still be waiting to go out
    transport.broadcast(make.check(seq, hashSong(store.song), hashValue(sessionStore.session)));
  }

  /**
   * Host: everything needed to join, for one friend.
   * @param {string} guestId
   * @param {string} playerId
   * @returns {void}
   */
  function sendWelcome(guestId, playerId) {
    flushHeld();
    transport.send(guestId, make.welcome(playerId, players, store.song, sessionStore.session, seq, position()));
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
    if (!entry) {
      guestCounter += 1;
      entry = { id: 'g' + guestCounter, color: -1, name: '' };
      known.set(guestId, entry);
    }
    entry.name = cleanName(/** @type {any} */ (info).name, T.nameMaxLength, 'Friend ' + entry.id.slice(1));
    players = players.filter((p) => p.id !== entry.id);
    if (entry.color < 0 || players.some((p) => p.color === entry.color)) entry.color = freeColor();
    players.push({ id: entry.id, name: entry.name, color: entry.color, host: false });
    peerOf.set(entry.id, guestId);
    roomReason = '';
    sendWelcome(guestId, entry.id);
    sendPlayers(guestId);
    emitStatus();
  }

  /**
   * Host: a friend left or was lost.
   * @param {string} guestId
   * @param {'left'|'lost'} why
   * @returns {void}
   */
  function onPeerLeave(guestId, why) {
    if (role !== 'host') return;
    const entry = known.get(guestId);
    if (!entry) return;
    peerOf.delete(entry.id);
    players = players.filter((p) => p.id !== entry.id);
    roomReason = why === 'left' ? 'playerLeft' : 'playerLost';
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
      flushHeld();
      if (!store.applyRemote(msg.edit, { from: pid })) { transport.send(guestId, make.refused(msg.lid)); return; }
      order(msg.edit, pid, msg.lid);
      flashNotes(pid, msg.edit);
    } else if (msg.type === MSG.sop) {
      flushHeld();
      // Filled in on the host before it is applied and sent on, so every PC applies the very same op.
      const op = resolveSessionOp(sessionStore.session, msg.op);
      if (sessionStore.applyRemote(op, { from: pid })) orderOp(op, pid);
    } else if (msg.type === MSG.presence) {
      if (JSON.stringify(msg.p).length > T.presenceMaxBytes) return;
      safeCall(api.onPresence, [pid, msg.p]);
      transport.broadcast(make.presence(pid, msg.p), guestId);
    } else if (msg.type === MSG.needSong) {
      flushHeld();
      transport.send(guestId, make.song(players, store.song, sessionStore.session, seq, position()));
    }
  }

  // ---------------------------------------------------------------- guest

  /**
   * Guest: take over the host's whole song and session (welcome or resend).
   * @param {any} msg
   * @param {number} droppedNow  own edits that did not make it
   * @returns {boolean} false when the song (or session) was not usable; nothing was changed then
   */
  function takeSong(msg, droppedNow) {
    // Never load a bad song, not even from a host: it goes through the same checks as a song file.
    const song = cleanSong(msg.song, o.defs);
    const session = cleanSession(msg.session);
    if (song === null || session === null) return false;
    store.setOnline(false);
    store.replace(song);
    store.setOnline(true);
    held.clear();
    if (heldTimer) { clearTimeout(heldTimer); heldTimer = 0; }
    // Start where the host is now, so clips line up on the same song step.
    // The session stays exactly the host's (it is part of the fingerprint). Where the host's play head
    // is now goes beside it, for this PC's sound to start from.
    const pos = typeof msg.position === 'number' && Number.isFinite(msg.position) ? Math.max(0, msg.position) : 0;
    sessionStore.replace(session, session.playing === true ? { position: pos } : {});
    sessionStore.setForward(true);
    players = cleanPlayers(msg.players);
    seq = msg.seq;
    waitingSong = false;
    dropped = droppedNow;
    return true;
  }

  /**
   * Guest: a message from the host.
   * @param {any} msg
   * @returns {void}
   */
  function guestMessage(msg) {
    if (msg.type === MSG.welcome) {
      // Dropped = edits that were never sent: knob values still held at the loss, and edits made while lost.
      // (Edits sent before the loss are in the host's song if they arrived.)
      const droppedNow = wasLinked ? unsentAtLoss + offlineEdits : 0;
      me = msg.you;
      // Ids: switch to the tag the host handed out, so no two players make the same id.
      // (replace() inside takeSong then moves the id counter past every id with this tag in the host's song.)
      store.setPlayerTag(me);
      if (!takeSong(msg, droppedNow)) {
        // The host's song did not pass the checks: do not join with it.
        api.leave();
        roomReason = 'badSong';
        emitStatus();
        return;
      }
      roomReason = wasLinked ? 'resynced' : '';
      linked = true;
      wasLinked = true;
      unsentAtLoss = 0;
      offlineEdits = 0;
      resyncs = 0;
      outOfStep = false;
      emitStatus();
      return;
    }
    if (!linked) return;
    if (msg.type === MSG.ord) {
      if (msg.seq !== seq + 1) { askForSong(); return; }
      seq = msg.seq;
      if (msg.from === me) {
        store.applyRemote(msg.edit, { from: me, mine: true, lid: msg.lid });
      } else {
        store.applyRemote(msg.edit, { from: msg.from });
        flashNotes(msg.from, msg.edit);
      }
    } else if (msg.type === MSG.sord) {
      if (msg.seq !== seq + 1) { askForSong(); return; }
      seq = msg.seq;
      sessionStore.applyRemote(msg.op, { from: msg.from, local: msg.from === me });
    } else if (msg.type === MSG.refused) {
      store.refuse(msg.lid);
    } else if (msg.type === MSG.players) {
      players = cleanPlayers(msg.players);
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
      if (!takeSong(msg, 0)) { waitingSong = false; return; }
      roomReason = 'resynced';
      emitStatus();
    }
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
    if (role === 'guest' && linked && !t.link) {
      linked = false;
      unsentAtLoss = held.size;
      store.setOnline(false);
      offlineEdits = 0;
      held.clear();
      if (heldTimer) { clearTimeout(heldTimer); heldTimer = 0; }
      sessionStore.setForward(false);
      waitingSong = false;
    }
    emitStatus();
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
    me = '';
    roomReason = '';
    dropped = 0;
    linked = false;
    wasLinked = false;
    unsentAtLoss = 0;
    resyncs = 0;
    outOfStep = false;
    offlineEdits = 0;
    waitingSong = false;
    guestCounter = 0;
    log = null;
    store.setOnline(false);
    sessionStore.setForward(false);
  }

  transport.onStatus = onTransportStatus;
  transport.onPeerJoin = onPeerJoin;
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
      players = [{ id: HOST_ID, name: myName, color: 0, host: true }];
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
      emitStatus();
    },

    status,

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

    debug: {
      /** Host with keepLog: the song at hosting time and every ordered edit and op since. */
      log: () => (log ? copyPlain(log) : null),
      held: () => held.size,
      seq: () => seq,
      /** Send the fingerprints now (host). */
      check: () => sendCheck(),
    },
  });
  return api;
}
