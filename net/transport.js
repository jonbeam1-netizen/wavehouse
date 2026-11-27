// The one door to the other PCs (build rule 9): host a code, join a code, send, receive, status, close.
// Underneath is PeerJS (lib/peerjs.min.js, loaded the first time online play is used): its free public
// service introduces the PCs, then they talk directly. No game logic lives here: messages from the room
// pass through untouched (only checked against net/protocol.js).
//
// What this file looks after on its own:
// - hello / accept / refuse: versions compared, the room holds at most timing.maxPlayers (the host counts),
//   a friend coming back with the same guestId takes its old place
// - keepalive: a 'ping' every keepaliveMs; nothing heard for timeoutMs means that link is lost
// - a message longer than chunkBytes goes in pieces ('part') and is put together on the other side
// - a new code that is already taken is swapped for another; the host's own code still held by the
//   service is tried again until it is free
// - the friend keeps trying to reach the host again after any loss, until the host says bye
// - both sides get back in touch with the PeerJS service after losing it
// - counts of messages and bytes sent and received, by type (for the traffic numbers)
//
// The PeerJS class can be handed in (options.Peer): net/loopback.js hands in a stand-in that works
// inside one page, so the checks run this very code without a network.

import { PROTOCOL, MSG, make, validate, makeCode, peerIdFor } from './protocol.js';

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
 */

/**
 * @typedef {Object} TransportOptions
 * @property {string} version       this game's version (the play-test number)
 * @property {Object} timing        data/net.json
 * @property {any} [Peer]           a PeerJS-like class (the loopback); left out = load lib/peerjs.min.js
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
 * @property {() => void} dispose
 * @property {((from: string, msg: Object) => void)|null} onMessage      a checked room message
 * @property {((id: string, info: Object, again: boolean) => void)|null} onPeerJoin   host: a friend was let in (again: same guestId as before)
 * @property {((id: string, reason: 'left'|'lost') => void)|null} onPeerLeave        host: a friend left or was lost
 * @property {((st: TransportStatus) => void)|null} onStatus
 * @property {{ drop: () => void, guestId: () => string }} debug
 */

/**
 * An empty traffic count.
 * @returns {Traffic}
 */
function emptyTraffic() {
  return { sent: { count: 0, bytes: 0 }, received: { count: 0, bytes: 0 }, sentByType: {}, receivedByType: {} };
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
  const st = { role: 'none', code: '', phase: 'idle', link: false, server: false, everLinked: false, reason: '', otherVersion: '', peers: 0 };
  const guestId = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  /** @type {any} */ let peer = null;          // the PeerJS object
  /** @type {any} */ let conn = null;          // friend: the live connection to the host
  /** @type {any} */ let attempt = null;       // friend: a connection being tried
  /** @type {Map<string, {conn: any, lastHeard: number, info: Object}>} host: the friends let in, by guestId */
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
  /** @type {Set<any>} */
  const timers = new Set();
  const now = () => Date.now();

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
    for (const t of timers) clearTimeout(t);
    timers.clear();
    retryTimer = 0;
    const p = peer;
    peer = null; conn = null; attempt = null;
    guests.clear();
    st.peers = 0;
    if (p) try { p.destroy(); } catch (e) { /* already gone */ }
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
   * @returns {boolean}
   */
  function rawSend(c, msg) {
    if (!c) return false;
    const text = JSON.stringify(msg);
    const type = /** @type {any} */ (msg).type;
    try {
      if (text.length <= T.chunkBytes) {
        c.send(msg);
      } else {
        partId += 1;
        const count = Math.ceil(text.length / T.chunkBytes);
        for (let i = 0; i < count; i++) {
          c.send(make.part(partId, i, count, text.slice(i * T.chunkBytes, (i + 1) * T.chunkBytes)));
        }
      }
    } catch (e) {
      return false;
    }
    countTraffic(traffic.sent, traffic.sentByType, type, text.length);
    return true;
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
      if (d.type !== MSG.ping) countTraffic(traffic.received, traffic.receivedByType, d.type, JSON.stringify(d).length);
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
    countTraffic(traffic.received, traffic.receivedByType, msg.type, text.length);
    return msg;
  }

  /** Keepalive: say we are here, and notice who has gone quiet. @returns {void} */
  function beat() {
    if (closing) return;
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
    if (api.onPeerLeave) api.onPeerLeave(id, reason);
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
    p.on('connection', (/** @type {any} */ c) => { if (p === peer && !closing) incoming(c); });
    p.on('disconnected', () => {
      if (p !== peer || closing) return;
      set({ server: false });
      later(T.serverRetryMs, () => { if (p === peer && !p.destroyed && p.disconnected) try { p.reconnect(); } catch (e) { /* the error handler tries again */ } });
    });
    p.on('error', (/** @type {any} */ err) => {
      if (p !== peer || closing) return;
      const type = err && err.type;
      if (type === 'unavailable-id') {
        try { p.destroy(); } catch (e) { /* fine */ }
        if (!wantCode) {
          // A brand-new random code that someone already uses: pick another.
          if (tries + 1 < T.newCodeTries) openHost(Peer, tries + 1); else fail('taken');
          return;
        }
        // Our own code is still held by the service: wait and try again.
        if (!busySince) busySince = now();
        set({ reason: 'codeBusy', server: false });
        if (now() - busySince > T.codeBusyGiveUpMs) { fail('taken'); return; }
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
   * @returns {void}
   */
  function incoming(c) {
    let myId = '';
    const box = { parts: new Map() };
    const t = later(T.helloTimeoutMs, () => { if (!myId) try { c.close(); } catch (e) { /* fine */ } });
    /** @param {string} reason */
    const refuse = (reason) => {
      rawSend(c, make.refuse(reason, o.version));
      later(600, () => { try { c.close(); } catch (e) { /* fine */ } });
    };
    c.on('data', (/** @type {any} */ d) => {
      if (closing) return;
      const msg = /** @type {any} */ (receive(box, d));
      if (msg === null) return;
      if (!myId) {
        if (msg.type !== MSG.hello) return;
        clearTimeout(t); timers.delete(t);
        if (msg.version !== o.version || msg.protocol !== PROTOCOL) { refuse('version'); return; }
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
        guests.set(id, { conn: c, lastHeard: now(), info: msg.info });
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
    c.on('error', () => { /* the close handler or the keepalive sees it */ });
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
    if (closing || !peer || conn || attempt || st.phase === 'failed' || st.reason === 'hostLeft') return;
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
        set({ phase: 'open', link: true, everLinked: true, reason: '', otherVersion: msg.version });
        return;
      }
      if (c !== conn) return;
      lastHeard = now();
      if (msg.type === MSG.ping) return;
      if (msg.type === MSG.bye) {
        conn = null;
        try { c.close(); } catch (e) { /* fine */ }
        set({ link: false, reason: 'hostLeft' });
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
    c.on('error', () => { /* the close handler or the timeout sees it */ });
  }

  /** @returns {void} */
  function noteJoinFail() {
    if (!st.everLinked && ++joinFails >= T.joinTries) { fail('cannotConnect'); return; }
    retryConnect();
  }

  /** Friend: try again a little later (forever once we were let in, until the host says bye). @returns {void} */
  function retryConnect() {
    if (closing || st.role !== 'guest' || st.phase === 'failed' || st.reason === 'hostLeft' || retryTimer) return;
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
    Object.assign(st, { role, code: '', phase: 'opening', link: false, server: false, everLinked: false, reason: '', otherVersion: '', peers: 0 });
    emit();
  }

  Object.assign(api, {
    host,
    join,
    /** @param {string} to @param {Object} msg */
    send(to, msg) {
      if (st.role === 'guest') return st.link ? rawSend(conn, msg) : false;
      const g = guests.get(to);
      return g ? rawSend(g.conn, msg) : false;
    },
    /** @param {Object} msg @param {string} [except] */
    broadcast(msg, except) {
      if (st.role !== 'host') return;
      for (const [id, g] of guests) if (id !== except) rawSend(g.conn, msg);
    },
    /** @param {boolean} [quiet] */
    close(quiet) {
      if (st.role === 'none') return;
      if (!quiet) {
        if (conn) rawSend(conn, make.bye());
        for (const g of guests.values()) rawSend(g.conn, make.bye());
      }
      closing = true;
      const p = peer;
      peer = null; conn = null; attempt = null;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      retryTimer = 0;
      const conns = Array.from(guests.values()).map((g) => g.conn);
      guests.clear();
      // Give the bye a moment to leave before the connections close.
      setTimeout(() => {
        for (const c of conns) try { c.close(); } catch (e) { /* fine */ }
        if (p) try { p.destroy(); } catch (e) { /* fine */ }
      }, quiet ? 0 : 300);
      Object.assign(st, { role: 'none', phase: 'closed', link: false, server: false, reason: '', peers: 0 });
      emit();
    },
    status: () => Object.assign({}, st),
    traffic: () => JSON.parse(JSON.stringify(traffic)),
    resetTraffic: () => { traffic = emptyTraffic(); },
    dispose() { clearInterval(keep); },
    onMessage: null,
    onPeerJoin: null,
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
