// The one door to the other PCs (build rule 9): host a code, join a code, send, receive, status, close.
// Underneath is PeerJS (lib/peerjs.min.js, loaded the first time online play is used): its free public
// service introduces the PCs, then they talk directly. No game logic lives here: messages from the room
// pass through untouched (only checked against net/protocol.js).
//
// What this file looks after on its own:
// - hello / accept / refuse: versions compared, the room holds at most timing.maxPlayers (the host counts),
//   a friend coming back with the same guestId takes its old place
// - keepalive: a 'ping' every keepaliveMs; nothing heard for timeoutMs means that link is lost
// - a message of maxMessageBytes or more (measured in UTF-8 bytes, as PeerJS measures) goes in pieces
//   ('part'), each piece safely under PeerJS's limit for one JSON message, and is put together on the
//   other side. PeerJS 1.5.4 silently refuses a JSON message of PEER_JSON_LIMIT bytes or more: it only
//   emits an 'error' on the connection. Those errors are counted (status.sendErrors) and never ignored.
// - a new code that is already taken is swapped for another; the host's own code still held by the
//   service is tried again until it is free
// - the friend keeps trying to reach the host again after any loss or bye (a friend may take the code over)
// - both sides get back in touch with the PeerJS service after losing it
// - counts of messages and bytes sent and received, by type (for the traffic numbers)
//
// The PeerJS class can be handed in (options.Peer): net/loopback.js hands in a stand-in that works
// inside one page, so the checks run this very code without a network.

import { PROTOCOL, MSG, PEER_JSON_LIMIT, make, validate, makeCode, peerIdFor } from './protocol.js';

/** @type {Promise<any>|null} */
let peerLoad = null;

/**
 * Load PeerJS (a classic script that sets window.Peer) from lib, once.
 * @returns {Promise<any>}
 */
export function loadPeerJs() {
  const w = /** @type {any} */ (window);
  if (w.Peer) return Promise.resolve(w.Peer);
  if (!peerLoad) {
    peerLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = new URL('../lib/peerjs.min.js', import.meta.url).href;
      s.onload = () => (w.Peer ? resolve(w.Peer) : reject(new Error('PeerJS did not start')));
      s.onerror = () => { peerLoad = null; reject(new Error('lib/peerjs.min.js could not be loaded')); };
      document.head.appendChild(s);
    });
  }
  return peerLoad;
}

/**
 * @typedef {Object} TransportStatus
 * @property {'none'|'host'|'guest'} role
 * @property {string} code          the join code (upper case), '' until known
 * @property {'idle'|'opening'|'open'|'failed'|'closed'} phase
 *           opening: getting the code (host) or finding the room (friend); open: the code is ours (host) or we were let in once (friend)
 * @property {boolean} link         friend: connected to the host right now. host: the code is open
 * @property {boolean} server       in touch with the PeerJS service
 * @property {boolean} everLinked   friend: was let in at least once
 * @property {string} reason        failed: 'unreachable' | 'notFound' | 'full' | 'version' | 'cannotConnect' | 'taken' | 'noPeerJs'
 *                                  friend, link down: 'hostLost' | 'hostLeft'. host resuming its code: 'codeBusy'
 * @property {string} otherVersion  the other side's version (after a refuse or accept)
 * @property {number} peers         host: friends connected now
 * @property {number} sendErrors    connection errors so far (for example a message PeerJS refused as too big)
 * @property {string} lastSendError the type of the last one ('' = none)
 */

/**
 * @typedef {Object} TrafficCount
 * @property {number} count
 * @property {number} bytes   JSON text length
 */

/**
 * @typedef {Object} Traffic
 * @property {TrafficCount} sent
 * @property {TrafficCount} received
 * @property {Object<string, TrafficCount>} sentByType
 * @property {Object<string, TrafficCount>} receivedByType
 * @property {number} sentParts   pieces sent for long messages (each long message is counted once above, under its own type)
 */

/**
 * @typedef {Object} TransportOptions
 * @property {string} version       this game's version (the play-test number)
 * @property {Object} timing        data/net.json
 * @property {any} [Peer]           a PeerJS-like class (the loopback); left out = load lib/peerjs.min.js
 * @property {boolean} [countTraffic] count messages and bytes (traffic()); the checks and the live test page
 *           ask for it, the game does not (it costs a measure of every message)
 */

/**
 * @typedef {Object} Transport
 * @property {(code?: string) => Promise<void>} host      open a room; with a code: open that code again
 * @property {(code: string, info: Object) => Promise<void>} join   info goes to the host in hello ({ name })
 * @property {(to: string, msg: Object) => boolean} send  to a friend's guestId (host) or 'host' (friend)
 * @property {(msg: Object, except?: string) => void} broadcast   host: to every friend (but `except`)
 * @property {(quiet?: boolean) => void} close           leave on purpose (quiet: no bye)
 * @property {() => TransportStatus} status
 * @property {() => Traffic} traffic
 * @property {() => void} resetTraffic
 * @property {(to: string) => number} backlog    bytes given to one connection that have not left this PC yet
 *           (to: a friend's guestId on the host, 'host' on a friend); 0 when unknown
 * @property {() => void} claim     friend whose host is gone: also try to take the code over (becomes host on success)
 * @property {() => void} stopClaim
 * @property {(info: Object, done: (gaveBack: boolean) => void) => boolean} askBack   host whose code someone else holds, friends still in: ask the holder to give it back (finding 5)
 * @property {() => void} retryCode   host waiting for its code: try it again now
 * @property {() => void} dispose
 * @property {((from: string, msg: Object) => void)|null} onMessage      a checked room message
 * @property {((id: string, info: Object, again: boolean) => void)|null} onPeerJoin   host: a friend was let in (again: same guestId as before)
 * @property {((info: Object) => boolean)|null} onReclaim   host: a hello that asks for the code back (info.reclaim, finding 5); true =
 *           it is given back (the hello is let in, and the connection closes when this PC lets go of the code), false = refused at once
 * @property {((id: string, reason: 'left'|'lost', heard?: number) => void)|null} onPeerLeave   host: a friend left or was lost (heard: when it was last heard from)
 * @property {((st: TransportStatus) => void)|null} onStatus
 * @property {{ drop: () => void, guestId: () => string }} debug
 */

/**
 * The length of a string in UTF-8 bytes (what PeerJS measures), without making the bytes.
 * @param {string} text
 * @returns {number}
 */
export function utf8Bytes(text) {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) { n += 4; i += 1; } else n += 3;
    } else n += 3;
  }
  return n;
}

/**
 * An empty traffic count.
 * @returns {Traffic}
 */
function emptyTraffic() {
  return { sent: { count: 0, bytes: 0 }, received: { count: 0, bytes: 0 }, sentByType: {}, receivedByType: {}, sentParts: 0 };
}

/**
 * Add one message to a traffic count.
 * @param {TrafficCount} total
 * @param {Object<string, TrafficCount>} byType
 * @param {string} type
 * @param {number} bytes
 * @returns {void}
 */
function countTraffic(total, byType, type, bytes) {
  total.count += 1;
  total.bytes += bytes;
  if (!byType[type]) byType[type] = { count: 0, bytes: 0 };
  byType[type].count += 1;
  byType[type].bytes += bytes;
}

/**
 * Make a transport.
 * @param {TransportOptions} o
 * @returns {Transport}
 */
export function createTransport(o) {
  const T = /** @type {any} */ (o.timing);
  /** @type {TransportStatus} */
  const st = { role: 'none', code: '', phase: 'idle', link: false, server: false, everLinked: false, reason: '', otherVersion: '', peers: 0, sendErrors: 0, lastSendError: '' };
  const guestId = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  /** @type {any} */ let peer = null;          // the PeerJS object
  /** @type {any} */ let conn = null;          // friend: the live connection to the host
  /** @type {any} */ let attempt = null;       // friend: a connection being tried
  /** @type {Map<string, {conn: any, lastHeard: number, info: Object, via: any}>} host: the friends let in, by guestId (via: the PeerJS object they came in on) */
  const guests = new Map();
  let lastHeard = 0;                          // friend: last time the host was heard
  let closing = false;
  let wantCode = '';
  let busySince = 0;
  let joinFails = 0;
  /** @type {any} */ let retryTimer = 0;
  /** @type {Object} */ let joinInfo = {};
  let partId = 0;
  let traffic = emptyTraffic();
  // Traffic is counted only when asked (the checks): counting means measuring every message again.
  const counting = o.countTraffic === true;
  let claiming = false;                       // friend: also trying to take the code over
  /** @type {any} */ let claimPeer = null;     // the PeerJS object of that try
  /** @type {any[]} */ let keptPeers = [];     // host that lost its code with friends still in: the old PeerJS objects their links run on
  /** @type {any} */ let pokePeer = null;      // host: the short-lived PeerJS object of a poke (askBack)
  /** @type {Set<any>} */
  const timers = new Set();
  // A clock that only goes forward (also inside a worker); Date.now can jump when the PC's clock is set.
  const now = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  // The largest piece, in UTF-8 bytes, for one sent message: from data/net.json, never at PeerJS's limit.
  const maxBytes = Math.min(typeof T.maxMessageBytes === 'number' ? T.maxMessageBytes : 16000, PEER_JSON_LIMIT - 300);
  let lastBeat = now();
  let errorsInSend = 0;

  /** @type {Transport} */
  const api = /** @type {any} */ ({});

  /**
   * Run fn after ms, unless everything is shut down first.
   * @param {number} ms
   * @param {() => void} fn
   * @returns {any}
   */
  function later(ms, fn) {
    const t = setTimeout(() => { timers.delete(t); fn(); }, ms);
    timers.add(t);
    return t;
  }
  /** @returns {void} */
  function emit() { if (api.onStatus) api.onStatus(Object.assign({}, st)); }
  /** @param {Partial<TransportStatus>} p @returns {void} */
  function set(p) { Object.assign(st, p); emit(); }
  /** @param {string} reason @param {Partial<TransportStatus>} [extra] @returns {void} */
  function fail(reason, extra) {
    set(Object.assign({ phase: 'failed', reason, link: false }, extra || {}));
    shutDown();
  }
  /** @returns {void} */
  function shutDown() {
    dropClaim();
    for (const t of timers) clearTimeout(t);
    timers.clear();
    retryTimer = 0;
    const p = peer;
    peer = null; conn = null; attempt = null;
    guests.clear();
    st.peers = 0;
    if (p) try { p.destroy(); } catch (e) { /* already gone */ }
    dropKept();
  }

  /** Let go of the old PeerJS objects kept for friends' links, and of a poke. @returns {void} */
  function dropKept() {
    const list = keptPeers;
    keptPeers = [];
    for (const k of list) try { k.destroy(); } catch (e) { /* already gone */ }
    const q = pokePeer;
    pokePeer = null;
    if (q) try { q.destroy(); } catch (e) { /* already gone */ }
  }
  const keep = setInterval(beat, T.keepaliveMs);

  /**
   * Get the PeerJS class: the one handed in, or the real one from lib.
   * @returns {Promise<any>}
   */
  function getPeer() {
    return o.Peer ? Promise.resolve(o.Peer) : loadPeerJs();
  }

  /**
   * Send one message on one connection, in pieces when it is long.
   * @param {any} c
   * @param {Object} msg
   * @param {{text: string, bytes: number}} [sized]  the message as text, measured already (broadcast)
   * @returns {boolean}
   */
  function rawSend(c, msg, sized) {
    if (!c) return false;
    const text = sized ? sized.text : JSON.stringify(msg);
    const type = /** @type {any} */ (msg).type;
    // A text of under a third of the limit in characters is under it in UTF-8 bytes too (3 bytes a
    // character at most): then the bytes are only measured when traffic is counted.
    const bytes = sized ? sized.bytes : (counting || text.length * 3 >= maxBytes ? utf8Bytes(text) : 0);
    const errorsBefore = errorsInSend;
    try {
      if (bytes < maxBytes) {
        c.send(msg);
      } else {
        partId += 1;
        const pieces = splitText(text, partId);
        for (let i = 0; i < pieces.length; i++) c.send(make.part(partId, i, pieces.length, pieces[i]));
        traffic.sentParts += pieces.length;
      }
    } catch (e) {
      return false;
    }
    // PeerJS does not throw when it refuses a message: it emits 'error' on the connection, right away.
    if (errorsInSend !== errorsBefore) return false;
    if (counting) countTraffic(traffic.sent, traffic.sentByType, type, bytes);
    return true;
  }

  /**
   * Cut a long JSON text into pieces whose whole 'part' message stays under maxBytes in UTF-8.
   * Each piece is measured as it will be sent (escaping in the part can make it longer), and a cut
   * never falls inside a surrogate pair.
   * @param {string} text
   * @param {number} id
   * @returns {string[]}
   */
  function splitText(text, id) {
    /** @type {string[]} */
    const pieces = [];
    // Measured with a count of many digits, so the real (shorter) count can only make it smaller.
    const probe = (/** @type {string} */ piece) => utf8Bytes(JSON.stringify(make.part(id, 99999, 99999, piece)));
    let pos = 0;
    let guess = Math.max(64, Math.floor(maxBytes / 2));
    while (pos < text.length) {
      let n = Math.min(guess, text.length - pos);
      for (;;) {
        let end = pos + n;
        const code = text.charCodeAt(end - 1);
        if (end < text.length && code >= 0xd800 && code <= 0xdbff) end -= 1; // keep a surrogate pair whole
        const piece = text.slice(pos, end);
        const size = probe(piece);
        if (size < maxBytes || end - pos <= 1) {
          pieces.push(piece);
          pos = end;
          // Next guess from what fitted: plain ASCII JSON grows the guess back towards the limit.
          guess = Math.max(64, Math.floor(piece.length * (maxBytes - 64) / Math.max(size, 1)));
          break;
        }
        n = Math.max(1, Math.floor(n * (maxBytes - 64) / size) - 1);
      }
    }
    return pieces;
  }

  /**
   * A connection reported an error (PeerJS: 'message-too-big', 'not-open-yet', ...): count it and show it.
   * @param {any} err
   * @returns {void}
   */
  function connError(err) {
    errorsInSend += 1;
    const type = err && typeof err.type === 'string' ? err.type : 'error';
    set({ sendErrors: st.sendErrors + 1, lastSendError: type });
  }

  /**
   * Turn incoming data into whole messages: put pieces together, check every message.
   * Returns the message, or null while waiting for more pieces or when it is not valid.
   * @param {{ parts: Map<number, string[]> }} box  per connection
   * @param {any} d
   * @returns {Object|null}
   */
  function receive(box, d) {
    if (!validate(d)) return null;
    if (d.type !== MSG.part) {
      if (counting && d.type !== MSG.ping) countTraffic(traffic.received, traffic.receivedByType, d.type, utf8Bytes(JSON.stringify(d)));
      return d;
    }
    if (d.count < 1 || d.count > 100000 || d.index < 0 || d.index >= d.count) return null;
    let list = box.parts.get(d.id);
    if (!list) { list = []; box.parts.set(d.id, list); }
    // Pieces come in order on a reliable connection; anything else is thrown away.
    if (d.index !== list.length) { box.parts.delete(d.id); return null; }
    list.push(d.data);
    if (list.length < d.count) return null;
    box.parts.delete(d.id);
    const text = list.join('');
    let msg = null;
    try { msg = JSON.parse(text); } catch (e) { return null; }
    if (!validate(msg) || msg.type === MSG.part) return null;
    if (counting) countTraffic(traffic.received, traffic.receivedByType, msg.type, utf8Bytes(text));
    return msg;
  }

  /** Keepalive: say we are here, and notice who has gone quiet. @returns {void} */
  function beat() {
    if (closing) return;
    const t = now();
    const late = t - lastBeat > T.keepaliveMs * (typeof T.lateBeats === 'number' ? T.lateBeats : 3);
    lastBeat = t;
    if (late) {
      // This beat itself ran very late (a frozen or hidden tab): the silence may be ours, not theirs.
      // Do not judge anyone now; give everyone a fresh timeout.
      for (const g of guests.values()) g.lastHeard = Math.max(g.lastHeard, t);
      lastHeard = Math.max(lastHeard, t);
    }
    if (st.role === 'host') {
      for (const [id, g] of Array.from(guests.entries())) {
        if (now() - g.lastHeard > T.timeoutMs) { dropGuest(id, 'lost'); continue; }
        rawSend(g.conn, make.ping());
      }
      return;
    }
    if (!conn || !st.link) return;
    if (now() - lastHeard > T.timeoutMs) { linkLost(); return; }
    rawSend(conn, make.ping());
  }

  /**
   * Host: let go of a friend and tell the room.
   * @param {string} id
   * @param {'left'|'lost'} reason
   * @returns {void}
   */
  function dropGuest(id, reason) {
    const g = guests.get(id);
    if (!g) return;
    guests.delete(id);
    try { g.conn.close(); } catch (e) { /* fine */ }
    set({ peers: guests.size });
    if (api.onPeerLeave) api.onPeerLeave(id, reason, g.lastHeard);
  }

  /** Friend: the connection to the host is gone (timeout, or it closed). @returns {void} */
  function linkLost() {
    const c = conn;
    conn = null;
    if (c) try { c.close(); } catch (e) { /* fine */ }
    set({ link: false, reason: 'hostLost' });
    retryConnect();
  }

  /** @returns {Object} */
  function peerOpts() { return { debug: 0 }; }

  // ------------------------------------------------------------------ host

  /**
   * Open a room. With a code: open that code again, waiting while the service still holds it.
   * @param {string} [code]
   * @returns {Promise<void>}
   */
  async function host(code) {
    reset('host');
    wantCode = code || '';
    let Peer;
    try { Peer = await getPeer(); } catch (e) { fail('noPeerJs'); return; }
    if (closing) return;
    openHost(Peer, 0);
  }

  /**
   * One try to get the code from the service.
   * @param {any} Peer
   * @param {number} tries
   * @returns {void}
   */
  function openHost(Peer, tries) {
    const code = wantCode || makeCode();
    let p;
    try { p = new Peer(peerIdFor(code), peerOpts()); } catch (e) { fail('unreachable'); return; }
    peer = p;
    set({ phase: st.phase === 'open' ? 'open' : 'opening', code: wantCode ? code : st.code });
    p.on('open', () => {
      if (p !== peer) return;
      busySince = 0;
      wantCode = code;
      set({ phase: 'open', code, server: true, link: true, reason: st.reason === 'codeBusy' ? '' : st.reason });
    });
    wireHost(p, Peer, tries);
  }

  /**
   * The host's handlers on its PeerJS object (after 'open'): friends coming in, losing and finding the
   * service again, and the code turning out to be held by someone else.
   * @param {any} p
   * @param {any} Peer
   * @param {number} tries
   * @returns {void}
   */
  function wireHost(p, Peer, tries) {
    p.on('connection', (/** @type {any} */ c) => { if (p === peer && !closing) incoming(c, p); });
    p.on('disconnected', () => {
      if (p !== peer || closing) return;
      set({ server: false });
      later(T.serverRetryMs, () => { if (p === peer && !p.destroyed && p.disconnected) try { p.reconnect(); } catch (e) { /* the error handler tries again */ } });
    });
    p.on('error', (/** @type {any} */ err) => {
      if (p !== peer || closing) return;
      const type = err && err.type;
      if (type === 'unavailable-id') {
        // Fable review, finding 5 (Jon: option A): the code went to someone else while this host was away
        // from the service, but friends are still connected through this PeerJS object. It is kept, so
        // their links go on (PeerJS keeps a peer's connections when the service turns its id away on
        // reconnect); the code is tried again with a fresh object.
        const carries = wantCode !== '' && Array.from(guests.values()).some((g) => g.via === p);
        if (carries) { if (keptPeers.indexOf(p) < 0) keptPeers.push(p); } else try { p.destroy(); } catch (e) { /* fine */ }
        if (!wantCode) {
          // A brand-new random code that someone already uses: pick another.
          if (tries + 1 < T.newCodeTries) openHost(Peer, tries + 1); else fail('taken');
          return;
        }
        // Our own code is still held by the service: wait and try again.
        if (!busySince) busySince = now();
        set({ reason: 'codeBusy', server: false });
        // The status listener may have moved on already (an old host landing in a friend's room, item 78).
        if (closing || peer !== p || st.role !== 'host') return;
        // With friends still in, the room goes on: the code is tried for as long as it takes.
        if (now() - busySince > T.codeBusyGiveUpMs && guests.size === 0) { fail('taken'); return; }
        later(T.codeBusyRetryMs, () => { if (!closing && peer === p) openHost(Peer, tries); });
        return;
      }
      if (st.phase === 'opening' && !wantCode) { fail('unreachable'); return; }
      // Trouble with the service after we had the code: keep trying in the background.
      set({ server: false });
      later(T.serverRetryMs, () => {
        if (closing || peer !== p) return;
        if (p.destroyed) openHost(Peer, tries);
        else if (p.disconnected) try { p.reconnect(); } catch (e) { openHost(Peer, tries); }
      });
    });
  }

  /**
   * Host: a new connection. It must say hello; then it is let in, or told why not.
   * @param {any} c
   * @param {any} via  the PeerJS object it came in on
   * @returns {void}
   */
  function incoming(c, via) {
    let myId = '';
    const box = { parts: new Map() };
    const t = later(T.helloTimeoutMs, () => { if (!myId) try { c.close(); } catch (e) { /* fine */ } });
    /** @param {string} reason */
    const refuse = (reason) => {
      rawSend(c, make.refuse(reason, o.version));
      later(typeof T.refuseCloseMs === 'number' ? T.refuseCloseMs : 600, () => { try { c.close(); } catch (e) { /* fine */ } });
    };
    c.on('data', (/** @type {any} */ d) => {
      if (closing) return;
      // Every valid piece on the live connection counts as heard, so a long message does not time out.
      if (myId && validate(d)) {
        const live = guests.get(myId);
        if (live && live.conn === c) live.lastHeard = now();
      }
      const msg = /** @type {any} */ (receive(box, d));
      if (msg === null) return;
      if (!myId) {
        if (msg.type !== MSG.hello) return;
        clearTimeout(t); timers.delete(t);
        if (msg.version !== o.version || msg.protocol !== PROTOCOL) { refuse('version'); return; }
        // Not a player: a host asking for its code back (finding 5). Never counted as a friend (item 102: a
        // poke that stayed connected filled the room, and a host's own poke could reach itself); refused at
        // once unless the room gives the code back.
        if (msg.info && typeof msg.info === 'object' && typeof msg.info.reclaim === 'string') {
          if (api.onReclaim && api.onReclaim(msg.info) === true) rawSend(c, make.accept(o.version));
          else refuse('notYours');
          return;
        }
        const id = msg.guestId;
        // Room full? Friends not heard from lately do not count (they may have reloaded the page).
        let alive = 0;
        for (const [gid, g] of guests) if (gid !== id && now() - g.lastHeard < T.friendAliveMs) alive += 1;
        if (alive >= T.maxPlayers - 1) { refuse('full'); return; }
        for (const [gid, g] of Array.from(guests.entries())) {
          if (gid !== id && guests.size >= T.maxPlayers - 1 && now() - g.lastHeard >= T.friendAliveMs) dropGuest(gid, 'lost');
        }
        const old = guests.get(id);
        const again = !!old;
        if (old && old.conn !== c) try { old.conn.close(); } catch (e) { /* fine */ }
        myId = id;
        guests.set(id, { conn: c, lastHeard: now(), info: msg.info, via });
        rawSend(c, make.accept(o.version));
        set({ peers: guests.size });
        if (api.onPeerJoin) api.onPeerJoin(id, msg.info, again);
        return;
      }
      const g = guests.get(myId);
      if (!g || g.conn !== c) return;
      g.lastHeard = now();
      if (msg.type === MSG.ping) return;
      if (msg.type === MSG.bye) { dropGuest(myId, 'left'); return; }
      if (api.onMessage) api.onMessage(myId, msg);
    });
    c.on('close', () => {
      if (closing || !myId) return;
      const g = guests.get(myId);
      if (g && g.conn === c) dropGuest(myId, 'lost');
    });
    c.on('error', (/** @type {any} */ err) => connError(err));
  }

  /**
   * Host whose code someone else holds now, with friends still in (Fable review, finding 5, Jon's
   * option A): say hello to whoever holds the code, with `info` ({ name, reclaim: the room's id }), from
   * a short-lived PeerJS object of its own. A friend of this room who took the code over while this host
   * was away gives it back and comes back in (net/room.js): its PC lets go of the code, which closes
   * this connection. done(true): closed after the hello was let in; done(false): not reached, refused,
   * or nothing happened within connectTimeoutMs.
   * @param {Object} info
   * @param {(gaveBack: boolean) => void} done
   * @returns {boolean} false when not asked (not a host waiting for its code, or already asking)
   */
  function askBack(info, done) {
    if (closing || st.role !== 'host' || !wantCode || pokePeer) return false;
    const code = wantCode;
    getPeer().then((Peer) => {
      if (closing || st.role !== 'host' || pokePeer) return;
      let q;
      try { q = new Peer(peerOpts()); } catch (e) { done(false); return; }
      pokePeer = q;
      let over = false;
      let letIn = false;
      /** @param {boolean} gave */
      const finish = (gave) => {
        if (over) return;
        over = true;
        if (pokePeer === q) pokePeer = null;
        try { q.destroy(); } catch (e) { /* fine */ }
        done(gave);
      };
      later(T.connectTimeoutMs, () => finish(false));
      q.on('error', () => finish(false));
      q.on('open', () => {
        if (over) return;
        let c;
        try { c = q.connect(peerIdFor(code), { reliable: true, serialization: 'json' }); } catch (e) { finish(false); return; }
        if (!c) { finish(false); return; }
        const box = { parts: new Map() };
        c.on('open', () => { if (!over) rawSend(c, make.hello(o.version, 'back-' + guestId, info)); });
        c.on('data', (/** @type {any} */ d) => {
          const m = /** @type {any} */ (receive(box, d));
          if (m && m.type === MSG.accept) letIn = true;
          else if (m && m.type === MSG.refuse) finish(false);
        });
        c.on('close', () => finish(letIn));
        c.on('error', () => { /* the close or the time limit ends it */ });
      });
    }, () => done(false));
    return true;
  }

  /** Host waiting for its code: try it again now (whoever held it just let go). @returns {void} */
  function retryCode() {
    if (closing || st.role !== 'host' || st.reason !== 'codeBusy' || !wantCode) return;
    getPeer().then((Peer) => { if (!closing && st.role === 'host' && st.reason === 'codeBusy') openHost(Peer, 0); });
  }

  // ------------------------------------------------------------------ friend

  /**
   * Join the room with this code.
   * @param {string} code
   * @param {Object} info  goes to the host in hello
   * @returns {Promise<void>}
   */
  async function join(code, info) {
    reset('guest');
    st.code = code;
    joinInfo = info && typeof info === 'object' ? info : {};
    let Peer;
    try { Peer = await getPeer(); } catch (e) { fail('noPeerJs'); return; }
    if (closing) return;
    startGuestPeer(Peer);
  }

  /**
   * Friend: get in touch with the service.
   * @param {any} Peer
   * @returns {void}
   */
  function startGuestPeer(Peer) {
    let p;
    try { p = new Peer(peerOpts()); } catch (e) { fail('unreachable'); return; }
    peer = p;
    if (st.phase !== 'open') set({ phase: 'opening' });
    p.on('open', () => { if (p !== peer || closing) return; set({ server: true }); if (!conn) connectToHost(); });
    p.on('disconnected', () => {
      if (p !== peer || closing) return;
      set({ server: false });
      later(T.serverRetryMs, () => { if (p === peer && !p.destroyed && p.disconnected) try { p.reconnect(); } catch (e) { /* the error handler tries again */ } });
    });
    p.on('error', (/** @type {any} */ err) => {
      if (p !== peer || closing) return;
      const type = err && err.type;
      if (type === 'peer-unavailable') {
        // The service does not know the host's code (right now).
        attempt = null;
        if (!st.everLinked) fail('notFound'); else retryConnect();
        return;
      }
      if (!st.everLinked && st.phase === 'opening' && !st.server) { fail('unreachable'); return; }
      if (type === 'negotiation-failed' || type === 'webrtc') { attempt = null; noteJoinFail(); return; }
      set({ server: false });
      later(T.serverRetryMs, () => {
        if (closing || peer !== p) return;
        if (p.destroyed) startGuestPeer(Peer);
        else if (p.disconnected) try { p.reconnect(); } catch (e) { startGuestPeer(Peer); }
        else if (!conn) connectToHost();
      });
    });
  }

  /** Friend: one try to reach the host and be let in. @returns {void} */
  function connectToHost() {
    if (closing || !peer || conn || attempt || st.phase === 'failed') return;
    let c;
    try { c = peer.connect(peerIdFor(st.code), { reliable: true, serialization: 'json' }); } catch (e) { noteJoinFail(); return; }
    if (!c) { noteJoinFail(); return; }
    attempt = c;
    let accepted = false;
    const box = { parts: new Map() };
    later(T.connectTimeoutMs, () => {
      if (attempt !== c || accepted) return;
      attempt = null;
      try { c.close(); } catch (e) { /* fine */ }
      noteJoinFail();
    });
    c.on('open', () => { if (attempt === c) rawSend(c, make.hello(o.version, guestId, joinInfo)); });
    c.on('data', (/** @type {any} */ d) => {
      if (closing) return;
      // Every valid piece on the live connection counts as heard, so a long welcome does not time out.
      if (c === conn && validate(d)) lastHeard = now();
      const msg = /** @type {any} */ (receive(box, d));
      if (msg === null) return;
      if (!accepted) {
        if (attempt !== c) return;
        if (msg.type === MSG.refuse) {
          attempt = null;
          fail(msg.reason === 'version' ? 'version' : 'full', { otherVersion: msg.version });
          return;
        }
        if (msg.type !== MSG.accept) return;
        if (msg.version !== o.version || msg.protocol !== PROTOCOL) { attempt = null; fail('version', { otherVersion: msg.version }); return; }
        accepted = true; attempt = null; conn = c; lastHeard = now(); joinFails = 0;
        dropClaim();
        set({ phase: 'open', link: true, everLinked: true, reason: '', otherVersion: msg.version });
        return;
      }
      if (c !== conn) return;
      lastHeard = now();
      if (msg.type === MSG.ping) return;
      if (msg.type === MSG.bye) {
        // The host left on purpose. The room carries on under a friend who takes the same code over
        // (item 78), so this friend keeps trying the code, as after a loss.
        conn = null;
        try { c.close(); } catch (e) { /* fine */ }
        set({ link: false, reason: 'hostLeft' });
        retryConnect();
        return;
      }
      if (api.onMessage) api.onMessage('host', msg);
    });
    c.on('close', () => {
      if (closing) return;
      if (c === conn) {
        conn = null;
        set({ link: false, reason: st.reason === 'hostLeft' ? 'hostLeft' : 'hostLost' });
        retryConnect();
      } else if (c === attempt) {
        attempt = null;
        noteJoinFail();
      }
    });
    c.on('error', (/** @type {any} */ err) => connError(err));
  }

  /**
   * Friend whose host is gone: also try to take the room's code over (item 78). Whichever comes first
   * wins: back in as a friend (the claim stops), or the code is ours (this transport becomes the
   * host of the same code, status.role 'host', and the friends' retries land here).
   * @returns {void}
   */
  function claim() {
    if (closing || st.role !== 'guest' || st.link || !st.code || claiming) return;
    claiming = true;
    tryClaim();
  }

  /** One try to get the code. @returns {void} */
  function tryClaim() {
    if (!claiming || closing || st.role !== 'guest' || st.link) { claiming = false; return; }
    getPeer().then((Peer) => {
      if (!claiming || closing || st.role !== 'guest' || st.link || claimPeer) return;
      let cp;
      try { cp = new Peer(peerIdFor(st.code), peerOpts()); } catch (e) { later(T.takeoverRetryMs || 1000, tryClaim); return; }
      claimPeer = cp;
      cp.on('open', () => {
        if (cp !== claimPeer) return;
        if (!claiming || closing || st.role !== 'guest' || st.link) { dropClaim(); return; }
        becomeHost(cp, Peer);
      });
      cp.on('error', () => {
        if (cp !== claimPeer) return;
        // Most often 'unavailable-id': the code is still held (the old host, or the service has not let go).
        dropClaim();
        claiming = true;
        later(T.takeoverRetryMs || 1000, tryClaim);
      });
    }, () => { claiming = false; });
  }

  /** Let go of a claim being tried. @returns {void} */
  function dropClaim() {
    const cp = claimPeer;
    claimPeer = null;
    claiming = false;
    if (cp) try { cp.destroy(); } catch (e) { /* fine */ }
  }

  /**
   * The claim got the code: stop being a friend, host it.
   * @param {any} cp
   * @param {any} Peer
   * @returns {void}
   */
  function becomeHost(cp, Peer) {
    claimPeer = null;
    claiming = false;
    for (const t of timers) clearTimeout(t);
    timers.clear();
    retryTimer = 0;
    const gp = peer;
    peer = cp;
    conn = null;
    attempt = null;
    if (gp) try { gp.destroy(); } catch (e) { /* fine */ }
    wantCode = st.code;
    busySince = 0;
    joinFails = 0;
    guests.clear();
    Object.assign(st, { role: 'host', phase: 'open', link: true, server: true, reason: '', peers: 0 });
    wireHost(cp, Peer, 0);
    emit();
  }

  /** @returns {void} */
  function noteJoinFail() {
    if (!st.everLinked && ++joinFails >= T.joinTries) { fail('cannotConnect'); return; }
    retryConnect();
  }

  /** Friend: try again a little later (forever once we were let in, until this player leaves). @returns {void} */
  function retryConnect() {
    if (closing || st.role !== 'guest' || st.phase === 'failed' || retryTimer) return;
    retryTimer = later(T.reconnectDelayMs, () => {
      retryTimer = 0;
      if (closing || conn) return;
      if (!peer || peer.destroyed) { getPeer().then((P) => { if (!closing && !conn) startGuestPeer(P); }); return; }
      if (peer.disconnected) { try { peer.reconnect(); } catch (e) { /* tried again below */ } retryConnect(); return; }
      attempt = null;
      connectToHost();
    });
  }

  // ------------------------------------------------------------------ both

  /** @param {'host'|'guest'} role @returns {void} */
  function reset(role) {
    closing = false;
    shutDown();
    busySince = 0; joinFails = 0;
    Object.assign(st, { role, code: '', phase: 'opening', link: false, server: false, everLinked: false, reason: '', otherVersion: '', peers: 0, sendErrors: 0, lastSendError: '' });
    emit();
  }

  Object.assign(api, {
    host,
    join,
    /**
     * Friend: what the next hello says about this player (protocol 12: the room and how far it got,
     * so a rejoin can get only what it missed). Kept for every try to get back in.
     * @param {Object} info
     * @returns {void}
     */
    setJoinInfo(info) { if (info && typeof info === 'object') joinInfo = info; },
    /** @param {string} to @param {Object} msg */
    send(to, msg) {
      if (st.role === 'guest') return st.link ? rawSend(conn, msg) : false;
      const g = guests.get(to);
      return g ? rawSend(g.conn, msg) : false;
    },
    /** @param {Object} msg @param {string} [except] */
    broadcast(msg, except) {
      if (st.role !== 'host') return;
      // Turned into text and measured once for every friend (item 78).
      /** @type {{text: string, bytes: number}|undefined} */
      let sized;
      for (const [id, g] of guests) {
        if (id === except) continue;
        if (!sized) { const text = JSON.stringify(msg); sized = { text, bytes: counting || text.length * 3 >= maxBytes ? utf8Bytes(text) : 0 }; }
        rawSend(g.conn, msg, sized);
      }
    },
    claim,
    stopClaim: dropClaim,
    askBack,
    retryCode,
    /** @param {boolean} [quiet] */
    close(quiet) {
      if (st.role === 'none') return;
      if (!quiet) {
        if (conn) rawSend(conn, make.bye());
        for (const g of guests.values()) rawSend(g.conn, make.bye());
      }
      closing = true;
      dropClaim();
      const p = peer;
      peer = null; conn = null; attempt = null;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      retryTimer = 0;
      const conns = Array.from(guests.values()).map((g) => g.conn);
      guests.clear();
      const kept = keptPeers.concat(pokePeer ? [pokePeer] : []);
      keptPeers = [];
      pokePeer = null;
      // Give the bye a moment to leave before the connections close.
      setTimeout(() => {
        for (const c of conns) try { c.close(); } catch (e) { /* fine */ }
        if (p) try { p.destroy(); } catch (e) { /* fine */ }
        for (const k of kept) try { k.destroy(); } catch (e) { /* fine */ }
      }, quiet ? 0 : (typeof T.byeCloseMs === 'number' ? T.byeCloseMs : 300));
      Object.assign(st, { role: 'none', phase: 'closed', link: false, server: false, reason: '', peers: 0 });
      emit();
    },
    /** @param {string} to */
    backlog(to) {
      const c = st.role === 'guest' ? conn : (guests.get(to) || /** @type {any} */ ({})).conn;
      if (!c) return 0;
      // RTCDataChannel's own queue, plus what PeerJS holds back before it (counted as full messages).
      const dc = c.dataChannel;
      const queued = dc && typeof dc.bufferedAmount === 'number' ? dc.bufferedAmount : 0;
      const held = typeof c.bufferSize === 'number' ? c.bufferSize * maxBytes : 0;
      return queued + held;
    },
    status: () => Object.assign({}, st),
    traffic: () => JSON.parse(JSON.stringify(traffic)),
    resetTraffic: () => { traffic = emptyTraffic(); },
    dispose() { clearInterval(keep); },
    onMessage: null,
    onPeerJoin: null,
    onReclaim: null,
    onPeerLeave: null,
    onStatus: null,
    debug: {
      /** The connection breaks now on this side, as if the cable was pulled (the other side sees it close). */
      drop() { if (st.role === 'guest' && conn) linkLost(); },
      guestId: () => guestId,
    },
  });
  return api;
}
