// The players for the net checks: each with its own store, session store, loopback transport and room,
// plus a "mirror" song and session that apply every change the listeners hear (as the engine would),
// so the checks can see that listeners stay in step.

import { createSong, createTrack, createPattern, createEffect } from '../../song/song.js';
import { buildDefs } from '../../song/defs.js';
import { applyEdit } from '../../song/edits.js';
import { applySession } from '../../song/session.js';
import { createStore } from '../../song/store.js';
import { createSessionStore } from '../../song/sessionStore.js';
import { hashSong, hashValue } from '../../song/hash.js';
import { createRoom } from '../../net/room.js';
import { MSG } from '../../net/protocol.js';
import { fixtureRaw } from '../songcheck/fixtureDefs.js';

/**
 * The song-check fixture with room for bigger bursts, and both drawn curves of the real data
 * (song format 13: the fixture itself has only the velocity curve).
 * @returns {any}
 */
function netRaw() {
  const raw = JSON.parse(JSON.stringify(fixtureRaw));
  raw.synthParams.sources.push({ id: 'notec', name: 'Note (curve)' });
  raw.synthParams.curves.push({ id: 'note', name: 'Note curve', source: 'notec', input: 'note', points: [{ x: 0, y: 0, curve: 0 }, { x: 1, y: 1, curve: 0 }] });
  return Object.assign(raw, { limits: { maxTracks: 16, maxPatterns: 64, maxNotesPerPattern: 4096, maxEffects: 4, bpmMin: 40, bpmMax: 240 } });
}
export const netDefs = buildDefs(netRaw());

/** The version every player runs in the checks. */
export const VERSION = 'check-1';

/**
 * A plain JSON copy.
 * @param {any} v
 * @returns {any}
 */
export function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

/**
 * The host's starting song (format 4): instruments T1 (synth), T2 (drums), T3 (synth); patterns P1..P3,
 * each one thing for the whole song (P3 is empty); note N0 of T1 in P1; P1 placed on lane 0.
 * @returns {Object}
 */
export function startSong() {
  const s = createSong(netDefs);
  /** @param {Object} e */
  const must = (e) => { if (applyEdit(s, e, netDefs) === null) throw new Error('start edit refused ' + JSON.stringify(e)); };
  must({ op: 'trackAdd', track: createTrack(netDefs, 'synth', 'T1', 'Lead', 0) });
  must({ op: 'trackAdd', track: createTrack(netDefs, 'drums', 'T2', 'Drums', 1) });
  must({ op: 'trackAdd', track: createTrack(netDefs, 'synth', 'T3', 'Pad', 2) });
  must({ op: 'fxAdd', trackId: 'T1', fx: createEffect(netDefs, 'delay', 'F1') });
  must({ op: 'patternAdd', pattern: createPattern('P1', 'One', 16) });
  must({ op: 'patternAdd', pattern: createPattern('P2', 'Beat', 16) });
  must({ op: 'patternAdd', pattern: createPattern('P3', '', 32) });
  must({ op: 'noteAdd', patternId: 'P1', trackId: 'T1', note: { id: 'N0', start: 0, length: 24, pitch: 60, vel: 0.8 } });
  must({ op: 'placeAdd', placement: { id: 'L0', patternId: 'P1', lane: 0, startStep: 0 } });
  return s;
}

/**
 * @typedef {Object} Player
 * @property {string} label
 * @property {any} store
 * @property {any} ss
 * @property {any} transport
 * @property {any} room
 * @property {() => Object} mirror
 * @property {() => Object} mirrorSession
 * @property {string[]} mirrorErrors
 * @property {{from: string, noteId: string}[]} flashes
 * @property {{from: string, p: Object}[]} presences
 * @property {Object[]} opsHeard   session ops in the order this player heard them
 * @property {any} lastStatus
 * @property {Object} defs
 * @property {any[]} replaceMetas   the meta of every session replace this player heard
 * @property {number} beatPhase     where in the keepalive cycle this player's keepalives fall, in ms
 * @property {any} shelf           its store of sound samples, or null
 */

/**
 * Make one player on a loopback.
 * @param {any} loop
 * @param {string} label
 * @param {Object} timing
 * @param {{ song?: Object, version?: string, name?: string, defs?: Object, getPosition?: () => number, sounds?: any, acceptSounds?: boolean }} [o]
 *        sounds: the player's store of sound samples (soundShelf.js; players' own sounds, song format 7)
 * @returns {Player}
 */
export function makePlayer(loop, label, timing, o) {
  const opts = o || {};
  const defs = opts.defs || netDefs;
  const store = createStore({ song: opts.song || createSong(defs), defs, playerTag: 'p' });
  const ss = createSessionStore();
  const transport = loop.createTransport({ version: opts.version || VERSION, timing }, label);
  // Where in the keepalive cycle this player's "still here" messages fall (its transport's timer starts now).
  const beatPhase = Math.round(performance.now() % /** @type {any} */ (timing).keepaliveMs);
  const room = createRoom({ store, sessionStore: ss, defs, version: opts.version || VERSION, timing, transport,
    me: { name: opts.name || label }, keepLog: true, getPosition: opts.getPosition || (() => 0),
    sounds: opts.sounds, acceptSounds: opts.acceptSounds === true });
  let mirror = clone(store.song);
  let mirrorSession = clone(ss.session);
  /** @type {Player} */
  const p = {
    label, store, ss, transport, room, defs, beatPhase, shelf: opts.sounds || null,
    replaceMetas: [],
    mirror: () => mirror,
    mirrorSession: () => mirrorSession,
    mirrorErrors: [],
    flashes: [],
    presences: [],
    opsHeard: [],
    lastStatus: null,
  };
  store.subscribe((e) => {
    if (e === null) { mirror = clone(store.song); return; }
    if (applyEdit(mirror, clone(e), defs) === null) p.mirrorErrors.push(e.op);
  });
  ss.subscribe((op, meta) => {
    if (op === null) { mirrorSession = clone(ss.session); p.replaceMetas.push(meta); return; }
    p.opsHeard.push(clone(op));
    if (!applySession(mirrorSession, clone(op))) p.mirrorErrors.push('session ' + op.op);
  });
  room.onNoteFlash = (from, n) => p.flashes.push({ from, noteId: n.noteId });
  room.onPresence = (from, pr) => p.presences.push({ from, p: pr });
  room.onStatus = (s) => { p.lastStatus = s; };
  return p;
}

/**
 * Wait until a condition holds (checked every 25 ms), or throw after timeoutMs.
 * @param {() => boolean} cond
 * @param {number} timeoutMs
 * @param {string|(() => string)} what   (a function: worked out only when it times out)
 * @returns {Promise<void>}
 */
export async function waitFor(cond, timeoutMs, what) {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out waiting for ' + (typeof what === 'function' ? what() : what));
    await sleep(25);
  }
}

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * How many messages are on their way, the keepalives ('ping') left out.
 * @param {any} loop
 * @returns {number}
 */
export function workInFlight(loop) {
  const by = loop.inFlightByType();
  let n = 0;
  for (const type of Object.keys(by)) if (type !== MSG.ping) n += by[type];
  return n;
}

/**
 * Wait until nothing is on its way and nothing waits: no messages in flight, no knob values held,
 * no unconfirmed edits, for a few polls in a row.
 * Keepalives do not count: they carry nothing, a transport only notes that it heard one, and they never
 * stop. (Counting them made this wait fail now and then: players made at different moments send their
 * keepalives at different moments, and then there is always one on its way.)
 * @param {any} loop
 * @param {Player[]} players
 * @returns {Promise<void>}
 */
export async function settle(loop, players) {
  let calm = 0;
  const start = Date.now();
  // What stood in the way, poll by poll, for the message when it does not settle.
  let polls = 0;
  let bestCalm = 0;
  /** @type {Object<string, number>} */
  const blockedBy = {};
  /** @param {string} k */
  const blame = (k) => { blockedBy[k] = (blockedBy[k] || 0) + 1; };
  while (calm < 4) {
    const quiet = workInFlight(loop) === 0 && players.every((p) => p.room.debug.held() === 0 && p.store.pendingCount() === 0);
    polls += 1;
    if (!quiet) {
      const by = loop.inFlightByType();
      const types = Object.keys(by).filter((t) => t !== MSG.ping).sort();
      if (types.length > 0) blame('in flight: ' + types.join('+'));
      for (const p of players) {
        if (p.room.debug.held() > 0) blame(p.label + ' holds knob values');
        if (p.store.pendingCount() > 0) blame(p.label + ' has unconfirmed edits');
      }
    }
    calm = quiet ? calm + 1 : 0;
    bestCalm = Math.max(bestCalm, calm);
    if (Date.now() - start > 8000) {
      throw new Error('did not settle (in flight, keepalives left out: ' + workInFlight(loop) + '). ' + JSON.stringify({
        polls, bestCalmRun: bestCalm, blockedBy,
        players: players.map((p) => ({ label: p.label, seq: p.room.debug.seq(), held: p.room.debug.held(),
          pending: p.store.pendingCount(), song: hashSong(p.store.song), session: hashValue(p.ss.session),
          link: p.room.status().link, reason: p.room.status().reason, beatPhase: p.beatPhase })),
      }));
    }
    await sleep(30);
  }
}

/**
 * The song you get by applying the host's ordered list to the song it started from.
 * @param {Player} host
 * @returns {{ song: Object, session: Object, refused: number }}
 */
export function replayHostLog(host) {
  const log = host.room.debug.log();
  let song = clone(log.start);
  let session = clone(log.startSession);
  let refused = 0;
  for (const e of log.entries) {
    // Item 132: a song opened in the room replaces the song and the session.
    if (e.kind === 'song') { song = clone(e.song); session = clone(e.session); }
    else if (e.kind === 'edit') { if (applyEdit(song, clone(e.edit), host.defs) === null) refused += 1; }
    else if (!applySession(session, clone(e.op))) refused += 1;
  }
  return { song, session, refused };
}

/**
 * A short text saying whether every player has the same song and session, the host's replay too,
 * and every mirror is in step. True when all match.
 * @param {Player} host
 * @param {Player[]} players  everyone, the host included
 * @returns {true|string}
 */
export function allEqual(host, players) {
  const want = hashSong(host.store.song);
  const wantS = hashValue(host.ss.session);
  const replay = replayHostLog(host);
  if (replay.refused > 0) return 'the host log has ' + replay.refused + ' entries that do not replay';
  if (hashSong(replay.song) !== want) return 'replay of the host log differs from the host song';
  if (hashValue(replay.session) !== wantS) return 'replay of the host log differs from the host session';
  for (const p of players) {
    if (hashSong(p.store.song) !== want) return p.label + ' song differs';
    if (hashValue(p.ss.session) !== wantS) return p.label + ' session differs';
    if (hashSong(p.mirror()) !== want) return p.label + ' mirror (what its listeners heard) differs';
    if (hashValue(p.mirrorSession()) !== wantS) return p.label + ' session mirror differs';
    if (p.mirrorErrors.length > 0) return p.label + ' mirror could not apply: ' + p.mirrorErrors.slice(0, 3).join(', ');
  }
  return true;
}
