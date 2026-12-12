// Item 132 net checks: opening a song while in a room. The host or a friend opens another song; it
// replaces the room's song for everyone (net protocol 19: the open / opened messages and the song's
// generation id `gen` on every friend edit and op). An edit of the old song still on its way when the
// song changes must never land on the new one.

import { createLoopback } from '../../net/loopback.js';
import { make } from '../../net/protocol.js';
import { applyEdit } from '../../song/edits.js';
import { hashSong } from '../../song/hash.js';
import { makePlayer, startSong, waitFor, settle, sleep, allEqual, netDefs } from './rig.js';
import { bigSong } from './more.js';

/**
 * The start song under another name, with one more note, so each opened song is told apart.
 * @param {string} name
 * @param {string} noteId
 * @returns {any}
 */
function namedSong(name, noteId) {
  const s = /** @type {any} */ (startSong());
  /** @param {Object} e */
  const must = (e) => { if (applyEdit(s, e, netDefs) === null) throw new Error('song edit refused ' + JSON.stringify(e)); };
  must({ op: 'songSet', key: 'name', value: name });
  must({ op: 'noteAdd', patternId: 'P1', trackId: 'T1', note: { id: noteId, start: 48, length: 24, pitch: 67, vel: 0.7 } });
  return s;
}

/**
 * Whether any pattern of a song holds this note id.
 * @param {any} song
 * @param {string} id
 * @returns {boolean}
 */
function hasNote(song, id) {
  for (const p of Object.values(song.patterns)) for (const part of Object.values(/** @type {any} */ (p).parts)) if (/** @type {any} */ (part).notes[id]) return true;
  return false;
}

/**
 * Run the item 132 checks.
 * @param {Object} timing
 * @param {(name: string, fn: () => any) => Promise<boolean>} check
 * @param {Object[]} extra
 * @returns {Promise<void>}
 */
export async function runItem132Checks(timing, check, extra) {
  const loop = createLoopback({ delayMs: 40, jitterMs: 40, seed: 132 });
  const host = makePlayer(loop, 'oh', timing, { song: startSong(), name: 'Host' });
  const a = makePlayer(loop, 'oa', timing, { name: 'Ana' });
  const b = makePlayer(loop, 'ob', timing, { name: 'Bo' });
  const all = [host, a, b];
  /** @type {Map<any, any[]>} */
  const opens = new Map();
  for (const p of all) { opens.set(p, []); p.room.onOpened = (x) => /** @type {any[]} */ (opens.get(p)).push(x); }
  const heard = (/** @type {any} */ p) => /** @type {any[]} */ (opens.get(p));
  const clearHeard = () => { for (const p of all) heard(p).length = 0; };
  const names = () => all.map((p) => p.store.song.name);

  try {
    await host.room.host();
    await waitFor(() => host.room.status().phase === 'open', 2000, 'open');
    const code = host.room.status().code;
    await a.room.join(code);
    await b.room.join(code);
    await waitFor(() => a.room.status().link && b.room.status().link, 4000, 'in');
    await settle(loop, all);

    await check('item 132: the host opens a song while in a room: both friends get it, playback stops, undo starts over, everyone hears who opened it', async () => {
      clearHeard();
      host.ss.request({ op: 'play', mode: 'pattern' });
      a.store.request({ op: 'noteAdd', patternId: 'P1', trackId: 'T1', note: { id: a.store.newId(), start: 96, length: 12, pitch: 62, vel: 0.5 } });
      await settle(loop, all);
      if (!host.ss.session.playing) return 'the host did not start playing';
      const genBefore = host.room.debug.gen();
      if (!host.room.openSong(namedSong('Second', 'S2'))) return 'openSong said no';
      await settle(loop, all);
      const eq = allEqual(host, all);
      if (eq !== true) return eq;
      if (names().some((n) => n !== 'Second')) return 'names ' + JSON.stringify(names());
      if (!all.every((p) => hasNote(p.store.song, 'S2'))) return 'the opened song\'s note is missing somewhere';
      if (all.some((p) => p.ss.session.playing)) return 'still playing';
      if (all.some((p) => p.store.canUndo())) return 'undo left over';
      if (host.room.debug.gen() === genBefore || all.some((p) => p.room.debug.gen() !== host.room.debug.gen())) return 'gen ' + all.map((p) => p.room.debug.gen()).join(',');
      for (const p of [a, b]) {
        const h = heard(p);
        if (h.length !== 1 || h[0].by !== 'h' || h[0].name !== 'Second' || h[0].mine || h[0].missed) return p.label + ' heard ' + JSON.stringify(h);
      }
      const hh = heard(host);
      return (hh.length === 1 && hh[0].mine === true) || 'host heard ' + JSON.stringify(hh);
    });

    await check('item 132: a friend opens a song: the host and the other friend get it, the opener hears it as its own', async () => {
      clearHeard();
      const aId = a.room.status().me;
      if (!a.room.openSong(namedSong('Third', 'S3'))) return 'openSong said no';
      // The friend's own song changes only when the host's 'opened' comes back.
      if (a.store.song.name !== 'Second') return 'the friend swapped before the host did';
      await settle(loop, all);
      const eq = allEqual(host, all);
      if (eq !== true) return eq;
      if (names().some((n) => n !== 'Third')) return 'names ' + JSON.stringify(names());
      const hb = heard(b);
      if (hb.length !== 1 || hb[0].by !== aId || hb[0].mine) return 'b heard ' + JSON.stringify(hb);
      const hh = heard(host);
      if (hh.length !== 1 || hh[0].by !== aId || hh[0].mine) return 'host heard ' + JSON.stringify(hh);
      const ha = heard(a);
      return (ha.length === 1 && ha[0].mine === true && ha[0].by === aId) || 'a heard ' + JSON.stringify(ha);
    });

    await check('item 132: a friend\'s edit and play still on their way when the host opens another song never land on the new song (the edit would fit it)', async () => {
      const id = a.store.newId();
      // The note fits the new song too (it has P1 and T1): only the song generation keeps it out.
      a.store.request({ op: 'noteAdd', patternId: 'P1', trackId: 'T1', note: { id, start: 120, length: 12, pitch: 64, vel: 0.5 } });
      a.ss.request({ op: 'play', mode: 'pattern' });
      const inFlight = a.store.pendingCount();
      host.room.openSong(namedSong('Fourth', 'S4'));
      await settle(loop, all);
      await sleep(300);
      await settle(loop, all);
      const eq = allEqual(host, all);
      if (eq !== true) return eq;
      if (inFlight !== 1) return 'the edit was not waiting when the song changed (' + inFlight + ')';
      if (all.some((p) => hasNote(p.store.song, id))) return 'the old song\'s note landed on the new song';
      if (all.some((p) => p.ss.session.playing)) return 'the old song\'s play landed';
      if (names().some((n) => n !== 'Fourth')) return 'names ' + JSON.stringify(names());
      const log = host.room.debug.log();
      const at = log.entries.findIndex((e) => e.kind === 'song' && e.song.name === 'Fourth');
      return log.entries.slice(at + 1).every((e) => !(e.kind === 'edit' && e.edit.op === 'noteAdd' && e.edit.note.id === id)) || 'the host ordered it';
    });

    await check('item 132: an edit sent with an old song generation is dropped by the host (no change, not refused, not counted)', async () => {
      const before = hashSong(host.store.song);
      const logBefore = host.room.debug.log().entries.length;
      a.transport.resetTraffic();
      const refusedBefore = (a.transport.traffic().receivedByType.refused || { count: 0 }).count;
      a.transport.send('host', make.edit(9999, { op: 'songSet', key: 'name', value: 'Old gen' }, 'not-the-gen'));
      await sleep(250);
      await settle(loop, all);
      if (hashSong(host.store.song) !== before) return 'the host song changed';
      if (host.room.debug.log().entries.length !== logBefore) return 'the host ordered something';
      const refusedAfter = (a.transport.traffic().receivedByType.refused || { count: 0 }).count;
      return refusedAfter === refusedBefore || 'it was answered with refused';
    });

    await check('item 132: a friend away while another song is opened comes back on the new song; its edits made away from the room are dropped (counted as lost), not put on it', async () => {
      clearHeard();
      loop.stall('ob', true);
      await waitFor(() => !b.room.status().link, 6000, 'b away');
      const id = b.store.newId();
      b.store.request({ op: 'noteAdd', patternId: 'P1', trackId: 'T1', note: { id, start: 132, length: 12, pitch: 65, vel: 0.5 } });
      host.room.openSong(namedSong('Fifth', 'S5'));
      await sleep(200);
      loop.stall('ob', false);
      await waitFor(() => b.room.status().link, 10000, 'b back');
      await settle(loop, all);
      const eq = allEqual(host, all);
      if (eq !== true) return eq;
      if (names().some((n) => n !== 'Fifth')) return 'names ' + JSON.stringify(names());
      if (all.some((p) => hasNote(p.store.song, id))) return 'the edit made away landed on the new song';
      const hb = heard(b);
      if (hb.length !== 1 || hb[0].missed !== true || hb[0].name !== 'Fifth') return 'b heard ' + JSON.stringify(hb);
      return b.room.status().dropped === 1 || 'dropped ' + b.room.status().dropped;
    });

    await check('item 132: a big song (about 3000 notes, many pieces) opened by a friend reaches everyone, nothing refused as too big', async () => {
      const big = /** @type {any} */ (bigSong(netDefs, 1));
      big.name = 'Big one';
      const bytes = JSON.stringify(big).length;
      if (!a.room.openSong(big)) return 'openSong said no';
      await waitFor(() => all.every((p) => p.store.song.name === 'Big one'), 8000, 'everyone on the big song');
      await settle(loop, all);
      extra.push({ name: 'item 132: a friend opens a big song', bytes });
      const eq = allEqual(host, all);
      if (eq !== true) return eq;
      if (loop.tooBig() > 0) return loop.tooBig() + ' messages refused as too big';
      return all.every((p) => p.room.status().netErrors === 0) || 'connection errors';
    });

    await check('item 132: edits after an open go on normally (the friends\' edits are counted on the new song)', async () => {
      const ida = a.store.newId();
      const idb = b.store.newId();
      a.store.request({ op: 'noteAdd', patternId: 'P0-0', trackId: 'T0', note: { id: ida, start: 4, length: 12, pitch: 61, vel: 0.5 } });
      b.store.request({ op: 'noteAdd', patternId: 'P0-0', trackId: 'T0', note: { id: idb, start: 8, length: 12, pitch: 63, vel: 0.5 } });
      await settle(loop, all);
      const eq = allEqual(host, all);
      if (eq !== true) return eq;
      return (hasNote(host.store.song, ida) && hasNote(host.store.song, idb)) || 'a note is missing';
    });

    await check('item 132: a player on net protocol 18 (before opening songs in a room) is refused like another version', async () => {
      const old = makePlayer(loop, 'old18', timing);
      const realStringify = JSON.stringify;
      /** @type {any} */ (JSON).stringify = function (/** @type {any} */ v, /** @type {any[]} */ ...rest) {
        if (v && typeof v === 'object' && v.type === 'hello') v = Object.assign({}, v, { protocol: 18 });
        return realStringify.call(JSON, v, ...rest);
      };
      try {
        await old.room.join(code);
        await waitFor(() => old.transport.status().phase === 'failed', 3000, 'refuse');
      } finally {
        /** @type {any} */ (JSON).stringify = realStringify;
      }
      const s = old.room.status();
      old.transport.dispose();
      return s.reason === 'version' && host.room.status().players.length === 3 || JSON.stringify(s);
    });

    await check('item 132: not in a room, openSong says no and changes nothing', () => {
      const solo = makePlayer(loop, 'solo', timing);
      const before = hashSong(solo.store.song);
      const r = solo.room.openSong(namedSong('Nope', 'SN'));
      solo.transport.dispose();
      return (r === false && hashSong(solo.store.song) === before) || 'it opened';
    });
  } finally {
    for (const p of all) { p.room.leave(); p.transport.dispose(); }
  }
}
