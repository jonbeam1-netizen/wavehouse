// A stand-in for PeerJS that works inside one page, for the check page (tools/net-check.html).
// createLoopback() gives a small "network": transports made from it are the real net/transport.js,
// handed a fake Peer class, so the checks run the very same connection code without any network.
//
// The fake keeps the parts of PeerJS that net/transport.js uses: new Peer(id?, opts), events 'open',
// 'connection', 'error' ({ type: 'unavailable-id' | 'peer-unavailable' }), peer.connect(id),
// peer.destroy(); connections with events 'open', 'data', 'close' and send(), close().
// Messages travel as JSON text (a copy, as over the wire), in order per direction, after a delay with
// jitter (a seeded random, so a run can be repeated). A link can be cut and restored.
// Item 78: each label (player) can also have its own extra delay and its own bandwidth, its links can
// stall (nothing arrives, nothing is lost, as on a frozen network; what waits arrives in order when
// it moves again), and it can lose the join-code service (its id is let go, as when the service times
// a dead PC out: another PC may then take that id, and this one gets 'unavailable-id' on reconnect).

import { createTransport, utf8Bytes } from './transport.js';
import { PEER_JSON_LIMIT } from './protocol.js';

/**
 * A small seeded random number maker (mulberry32): the same seed gives the same numbers.
 * @param {number} seed
 * @returns {() => number}  numbers in 0..1
 */
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A tiny event list: on(name, fn), emit(name, arg).
 */
class Events {
  constructor() {
    /** @type {Map<string, Function[]>} */
    this.handlers = new Map();
  }

  /**
   * @param {string} name
   * @param {Function} fn
   * @returns {void}
   */
  on(name, fn) {
    const list = this.handlers.get(name) || [];
    list.push(fn);
    this.handlers.set(name, list);
  }

  /**
   * @param {string} name
   * @param {any} [arg]
   * @returns {void}
   */
  emit(name, arg) {
    for (const fn of this.handlers.get(name) || []) fn(arg);
  }
}

/**
 * @typedef {Object} LoopbackOptions
 * @property {number} [delayMs]    one-way delay
 * @property {number} [jitterMs]   extra random delay, 0..jitterMs
 * @property {number} [seed]
 */

/**
 * @typedef {Object} Loopback
 * @property {(o: import('./transport.js').TransportOptions, label: string) => import('./transport.js').Transport} createTransport
 *           a real transport on this loopback; `label` names it for cut() and restore()
 * @property {(label: string) => void} cut        every link of that transport breaks, and new ones fail, until restore
 * @property {(label: string) => void} restore
 * @property {(delayMs: number, jitterMs: number) => void} setDelay
 * @property {() => number} inFlight              messages on their way right now
 * @property {() => Object<string, number>} inFlightByType  the same, counted per message type
 * @property {() => number} tooBig                messages refused as too big (as PeerJS would), so far
 * @property {(bytesPerSec: number) => void} setBandwidth   each direction of each link moves at most this
 *           many bytes a second (0 = no limit, the default); what waits shows as the end's
 *           dataChannel.bufferedAmount, as on a real connection
 * @property {(label: string) => any} peerClass   the fake PeerJS class itself (for checks of the loopback)
 * @property {(label: string, o: {delayMs?: number, bandwidth?: number}) => void} setLink  this label's own
 *           extra one-way delay (added to every message to or from it) and bandwidth (bytes a second each
 *           way on each of its links; 0 = only the shared one)
 * @property {(label: string, on: boolean) => void} stall   its links stop moving (true) or move again (false)
 * @property {(label: string, on: boolean) => void} service  false: the service loses it (its ids are let go,
 *           'disconnected'; reconnect and new peers fail until true again)
 */

/**
 * Make a loopback network.
 * @param {LoopbackOptions} [options]
 * @returns {Loopback}
 */
export function createLoopback(options) {
  const opts = options || {};
  let delayMs = typeof opts.delayMs === 'number' ? opts.delayMs : 30;
  let jitterMs = typeof opts.jitterMs === 'number' ? opts.jitterMs : 0;
  const rand = seededRandom(typeof opts.seed === 'number' ? opts.seed : 1);
  /** @type {Map<string, any>} peers by id */
  const registry = new Map();
  /** @type {Set<string>} labels whose links are cut */
  const cutLabels = new Set();
  /** @type {Set<any>} every open or opening connection end */
  const ends = new Set();
  let inFlight = 0;
  /** @type {Map<string, number>} messages on their way right now, by message type */
  const flying = new Map();
  let autoId = 0;
  let tooBig = 0;
  /** bytes a second per direction of a link, 0 = no limit */
  let bandwidth = 0;
  /** @type {Map<string, {delayMs: number, bandwidth: number}>} per label */
  const links = new Map();
  /** @type {Set<string>} labels whose links stall */
  const stalled = new Set();
  /** @type {Set<string>} labels the service has lost */
  const noService = new Set();

  /**
   * The bandwidth of a link between two labels: the smallest one set (0 = none set).
   * @param {string} a
   * @param {string} b
   * @returns {number}
   */
  function bandwidthOf(a, b) {
    let bw = bandwidth;
    for (const l of [a, b]) {
      const x = links.get(l);
      if (x && x.bandwidth > 0) bw = bw > 0 ? Math.min(bw, x.bandwidth) : x.bandwidth;
    }
    return bw;
  }

  /**
   * Extra delay on a link between two labels.
   * @param {string} a
   * @param {string} b
   * @returns {number}
   */
  function extraDelay(a, b) {
    let d = 0;
    for (const l of [a, b]) { const x = links.get(l); if (x) d += x.delayMs; }
    return d;
  }

  /**
   * Count one message of this type as on its way (n = 1) or as no longer on its way (n = -1).
   * @param {string} type
   * @param {number} n
   * @returns {void}
   */
  function fly(type, n) {
    inFlight += n;
    const left = (flying.get(type) || 0) + n;
    if (left > 0) flying.set(type, left);
    else flying.delete(type);
  }

  /** @returns {number} one trip's delay */
  function tripMs() { return delayMs + rand() * jitterMs; }

  /**
   * True when a link between these two labels is cut.
   * @param {string} a
   * @param {string} b
   * @returns {boolean}
   */
  function isCut(a, b) { return cutLabels.has(a) || cutLabels.has(b); }

  /** One end of a connection. */
  class End extends Events {
    /**
     * @param {any} ownerPeer
     * @param {string} remoteId
     */
    constructor(ownerPeer, remoteId) {
      super();
      this.owner = ownerPeer;
      this.peer = remoteId;
      /** @type {End|null} */
      this.other = null;
      this.open = false;
      this.closed = false;
      this.lastDeliver = 0;
      /** when this end's "wire" is free again (ms, Date.now() time), with a bandwidth set */
      this.wireFree = 0;
      /** A real connection's data channel: bufferedAmount is what waits to go out on the wire. */
      const end = this;
      this.dataChannel = {
        get bufferedAmount() {
          const bw = end.other ? bandwidthOf(end.owner.label, end.other.owner.label) : bandwidth;
          if (bw <= 0) return 0;
          return Math.max(0, Math.round(((end.wireFree - Date.now()) * bw) / 1000));
        },
      };
      /** @type {{t: number, text: string, type: string}[]} messages on their way to the other end, in order */
      this.queue = [];
      /** @type {any} */
      this.pumpTimer = 0;
      ends.add(this);
    }

    /**
     * Send data to the other end, as JSON text, in order, after the delay.
     * One queue per direction and one timer for its head, so nothing can overtake
     * (separate timers per message could fire out of order when the browser bunches them).
     * @param {any} data
     * @returns {void}
     */
    send(data) {
      const other = this.other;
      if (!this.open || this.closed || !other) return;
      if (isCut(this.owner.label, other.owner.label)) return;
      const text = JSON.stringify(data);
      // Exactly like PeerJS 1.5.4's JSON channel: too big = an 'error' on this connection, nothing sent, no throw.
      if (utf8Bytes(text) >= PEER_JSON_LIMIT) {
        tooBig += 1;
        this.emit('error', { type: 'message-too-big' });
        return;
      }
      // With a bandwidth, a message first waits for the wire (behind what was sent before it).
      let leaves = Date.now();
      const bw = bandwidthOf(this.owner.label, other.owner.label);
      if (bw > 0) {
        this.wireFree = Math.max(Date.now(), this.wireFree) + (utf8Bytes(text) * 1000) / bw;
        leaves = this.wireFree;
      }
      const t = Math.max(leaves + tripMs() + extraDelay(this.owner.label, other.owner.label), this.lastDeliver);
      this.lastDeliver = t;
      const type = data && typeof data.type === 'string' ? data.type : '?';
      this.queue.push({ t, text, type });
      fly(type, 1);
      this.schedulePump();
    }

    /** Set the timer for the first message on its way. @returns {void} */
    schedulePump() {
      if (this.pumpTimer || this.queue.length === 0) return;
      this.pumpTimer = setTimeout(() => this.pump(), Math.max(0, this.queue[0].t - Date.now()));
    }

    /** Hand over every message whose time has come, in order. @returns {void} */
    pump() {
      this.pumpTimer = 0;
      const nowMs = Date.now();
      const other0 = this.other;
      if (other0 && (stalled.has(this.owner.label) || stalled.has(other0.owner.label))) {
        // A stalled link: nothing arrives yet; look again a little later.
        if (this.queue.length > 0) this.pumpTimer = setTimeout(() => this.pump(), 20);
        return;
      }
      while (this.queue.length > 0 && this.queue[0].t <= nowMs) {
        const item = /** @type {{t: number, text: string, type: string}} */ (this.queue.shift());
        fly(item.type, -1);
        const other = this.other;
        if (other && !other.closed && !this.closed) other.emit('data', JSON.parse(item.text));
      }
      this.schedulePump();
    }

    /** Throw away what is on its way (the link closed). @returns {void} */
    dropQueue() {
      for (const item of this.queue) fly(item.type, -1);
      this.queue = [];
      if (this.pumpTimer) { clearTimeout(this.pumpTimer); this.pumpTimer = 0; }
    }

    /** Close both ends (the other one after the delay). @returns {void} */
    close() {
      if (this.closed) return;
      this.closed = true;
      this.open = false;
      ends.delete(this);
      this.dropQueue();
      setTimeout(() => this.emit('close'), 0);
      const other = this.other;
      if (other) other.dropQueue();
      if (other && !other.closed) {
        setTimeout(() => {
          if (other.closed) return;
          other.closed = true;
          other.open = false;
          ends.delete(other);
          other.dropQueue();
          other.emit('close');
        }, tripMs());
      }
    }
  }

  /**
   * Make the fake Peer class for one label.
   * @param {string} label
   * @returns {any}
   */
  function peerClassFor(label) {
    return class FakePeer extends Events {
      /**
       * @param {any} [idOrOpts]
       */
      constructor(idOrOpts) {
        super();
        this.label = label;
        this.destroyed = false;
        this.disconnected = false;
        this.id = typeof idOrOpts === 'string' ? idOrOpts : 'loop-' + (++autoId);
        if (noService.has(label)) {
          this.disconnected = true;
          setTimeout(() => this.emit('error', { type: 'network' }), 0);
          return;
        }
        if (registry.has(this.id)) {
          setTimeout(() => this.emit('error', { type: 'unavailable-id' }), 0);
          return;
        }
        registry.set(this.id, this);
        setTimeout(() => { if (!this.destroyed) this.emit('open', this.id); }, 0);
      }

      /**
       * Connect to another peer by id.
       * @param {string} targetId
       * @returns {End}
       */
      connect(targetId) {
        const a = new End(this, targetId);
        setTimeout(() => {
          if (this.destroyed || a.closed) return;
          if (noService.has(label) || this.disconnected) { ends.delete(a); this.emit('error', { type: 'network' }); return; }
          const target = registry.get(targetId);
          if (!target || target.destroyed) { ends.delete(a); this.emit('error', { type: 'peer-unavailable' }); return; }
          if (isCut(this.label, target.label)) { a.close(); return; }
          const b = new End(target, this.id);
          a.other = b;
          b.other = a;
          b.open = true;
          target.emit('connection', b);
          setTimeout(() => {
            if (a.closed || b.closed) return;
            a.open = true;
            b.emit('open');
            a.emit('open');
          }, tripMs());
        }, tripMs());
        return a;
      }

      /** Get back in touch with the service (after service(label, false)). @returns {void} */
      reconnect() {
        if (this.destroyed) return;
        setTimeout(() => {
          if (this.destroyed) return;
          if (noService.has(label)) { this.emit('error', { type: 'network' }); return; }
          const holder = registry.get(this.id);
          if (holder && holder !== this) { this.emit('error', { type: 'unavailable-id' }); return; }
          registry.set(this.id, this);
          const was = this.disconnected;
          this.disconnected = false;
          if (was) this.emit('open', this.id);
        }, 0);
      }

      /** Close every connection of this peer and give up its id. @returns {void} */
      destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        if (registry.get(this.id) === this) registry.delete(this.id);
        for (const e of Array.from(ends)) if (e.owner === this) e.close();
      }
    };
  }

  return {
    createTransport(o, label) {
      return createTransport(Object.assign({ countTraffic: true }, o, { Peer: peerClassFor(label) }));
    },
    cut(label) {
      cutLabels.add(label);
      for (const e of Array.from(ends)) {
        if (e.other && (e.owner.label === label || e.other.owner.label === label)) e.close();
      }
    },
    restore(label) { cutLabels.delete(label); },
    setDelay(d, j) { delayMs = d; jitterMs = j; },
    setBandwidth(b) { bandwidth = Math.max(0, b || 0); },
    setLink(label, lo) {
      const x = links.get(label) || { delayMs: 0, bandwidth: 0 };
      if (lo && typeof lo.delayMs === 'number') x.delayMs = Math.max(0, lo.delayMs);
      if (lo && typeof lo.bandwidth === 'number') x.bandwidth = Math.max(0, lo.bandwidth);
      links.set(label, x);
    },
    stall(label, on) {
      if (on) { stalled.add(label); return; }
      stalled.delete(label);
      for (const e of Array.from(ends)) if (e.queue.length > 0 && !e.pumpTimer) e.schedulePump();
    },
    service(label, on) {
      if (on) { noService.delete(label); return; }
      noService.add(label);
      for (const [id, peer] of Array.from(registry.entries())) {
        if (peer.label !== label) continue;
        registry.delete(id);
        peer.disconnected = true;
        setTimeout(() => { if (!peer.destroyed) peer.emit('disconnected'); }, 0);
      }
    },
    inFlight: () => inFlight,
    inFlightByType: () => Object.fromEntries(flying),
    tooBig: () => tooBig,
    peerClass: (label) => peerClassFor(label),
  };
}
