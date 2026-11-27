// The session store: what is playing right now (song/session.js), for one player.
// Same idea as the song store, without undo: request(op) for this player's ops, applyRemote(op)
// for ops from the room, subscribe(fn) to hear every change in order. app.js passes every op on
// to engine.applySession by subscribing.
//
// Online as a guest (setForward(true); the room does this), this player's ops are NOT applied
// at once: they are checked, handed to onLocalOp (the room sends them to the host) and applied
// when they come back in the host's order. Play and stop are for the whole room, so every PC must
// apply the same ops in the same order; a guest's play button reacts one round trip later.
// Solo and on the host, ops apply at once and then go to onLocalOp (the host's room sends them on).

/** @typedef {import('./session.js').Session} Session */
/** @typedef {import('./session.js').SessionOp} SessionOp */

/**
 * @typedef {Object} SessionMeta
 * @property {boolean} local      true when this player asked for it
 * @property {boolean} [replace]  the whole session was replaced (op is null)
 * @property {string} [from]      the player who asked for it (ops from the room)
 */

/** @typedef {(op: SessionOp|null, meta: SessionMeta) => void} SessionListener */

/**
 * @typedef {Object} SessionStore
 * @property {Session} session                                  read only for everyone else
 * @property {(op: SessionOp) => boolean} request               false when the op is not valid
 * @property {(op: SessionOp, meta?: {from?: string, local?: boolean}) => boolean} applyRemote
 * @property {(session: Session) => void} replace
 * @property {(fn: SessionListener) => (() => void)} subscribe
 * @property {((op: SessionOp) => void)|null} onLocalOp         set by the room: called for every op this player asked for
 * @property {(on: boolean) => void} setForward                 guest mode: send ops instead of applying them
 * @property {() => boolean} isForwarding
 */

import { createSession, applySession } from './session.js';
import { copyPlain } from './song.js';

/**
 * Make the session store.
 * @param {{ session?: Session }} [options]
 * @returns {SessionStore}
 */
export function createSessionStore(options) {
  /** @type {Session} */
  let session = options && options.session ? options.session : createSession();
  let forward = false;
  /** @type {SessionListener[]} */
  const listeners = [];

  /**
   * Tell every listener in order; if one throws, the rest still hear it, then the first error is thrown.
   * @param {SessionOp|null} op
   * @param {SessionMeta} meta
   * @returns {void}
   */
  function notify(op, meta) {
    let firstError = null;
    for (const fn of listeners.slice()) {
      try {
        fn(op, meta);
      } catch (err) {
        if (firstError === null) firstError = err;
      }
    }
    if (firstError !== null) throw firstError;
  }

  /** @type {SessionStore} */
  const api = {
    get session() { return session; },
    onLocalOp: null,

    request(op) {
      if (forward) {
        // Check it on a copy, so a bad op is refused here and never sent.
        if (!applySession(copyPlain(session), op)) return false;
        if (api.onLocalOp) api.onLocalOp(copyPlain(op));
        return true;
      }
      if (!applySession(session, op)) return false;
      try {
        notify(copyPlain(op), { local: true });
      } finally {
        if (api.onLocalOp) api.onLocalOp(copyPlain(op));
      }
      return true;
    },

    applyRemote(op, meta) {
      if (!applySession(session, op)) return false;
      const m = meta || {};
      /** @type {SessionMeta} */
      const out = { local: m.local === true };
      if (typeof m.from === 'string') out.from = m.from;
      notify(copyPlain(op), out);
      return true;
    },

    replace(next) {
      session = next;
      notify(null, { local: true, replace: true });
    },

    subscribe(fn) {
      listeners.push(fn);
      return () => {
        const i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    },

    setForward(on) { forward = on === true; },
    isForwarding: () => forward,
  };
  return api;
}
