// Net checks for item 78 (the two reviews: network, shared editing). 1 host + 3 friends on the loopback:
// - four players dragging for 10 s (a knob, one note, one automation point, a group of notes), with the
//   numbers printed: messages and bytes a second, take-back steps, waiting edits, round trip;
// - link blips of 3 s and 8 s (the link stalls) while a friend keeps editing: nothing is lost;
// - the host cut for 20 s (links and the join-code service): the first friend takes the code over, the
//   others land in its room, the old host lands there too when it is back, with its own edits;
// - an own change that no longer fits is said (room.onLost);
// - two friends deleting the last two patterns at once: the host adds an empty one.
// Stage 2 (net protocol 12):
// - the sender of an edit hears a small ack, the others the edit;
// - a friend back after a blip gets only what it missed (catchup), or the whole song when it was
//   away for longer than the host keeps (welcome);
// - who pressed Play is in the session (session.by), filled in by the host for a friend's Play.

import { createLoopback } from '../../net/loopback.js';
import { hashSong } from '../../song/hash.js';
import { makePlayer, startSong, waitFor, settle, sleep, allEqual, netDefs } from './rig.js';
import { applyEdit } from '../../song/edits.js';

/**
 * Throws when a condition is false.
 * @param {any} cond
 * @param {string} msg
 * @returns {void}
 */
function ok(cond, msg) { if (!cond) throw new Error(msg); }

/**
 * The start song for the drag test: startSong() plus three notes of T3 in P1 (a group) and an
 * automation clip AU1 with two points.
 * @returns {Object}
 */
export function dragSong() {
  const s = startSong();
  /** @param {Object} e */
  const must = (e) => { if (applyEdit(/** @type {any} */ (s), e, netDefs) === null) throw new Error('start edit refused ' + JSON.stringify(e)); };
  for (let i = 1; i <= 3; i++) must({ op: 'noteAdd', patternId: 'P1', trackId: 'T3', note: { id: 'N' + i, start: i * 24, length: 12, pitch: 60 + i, vel: 0.8 } });
  must({ op: 'autoAdd', auto: { id: 'AU1', name: 'Cut', lengthSteps: 16, target: { kind: 'param', id: 'T1', sub: '', param: 'filter1.cutoff' },
    points: { ap1: { id: 'ap1', tick: 0, value: 0.2 }, ap2: { id: 'ap2', tick: 384, value: 0.8 } } } });
  return s;
}

/**
 * Four players drag at once for `ms` (60 steps a second each). Measures what crosses the network.
 * Uses only what every version of the room has, so the same scenario can be measured on older code.
 * @param {Object} timing
 * @param {number} ms
 * @returns {Promise<Object>}  the numbers, and `equal` (true or why not)
 */
export async function dragScenario(timing, ms) {
  const loop = createLoopback({ delayMs: 40, jitterMs: 40, seed: 78 });
  const host = makePlayer(loop, 'h', timing, { song: dragSong(), name: 'Host' });
  const a = makePlayer(loop, 'a', timing, { name: 'Ana' });
  const b = makePlayer(loop, 'b', timing, { name: 'Bo' });
  const c = makePlayer(loop, 'c', timing, { name: 'Cy' });
  const all = [host, a, b, c];
  try {
    await host.room.host();
    await waitFor(() => host.room.status().phase === 'open', 2000, 'open');
    const code = host.room.status().code;
    for (const g of [a, b, c]) await g.room.join(code);
    await waitFor(() => [a, b, c].every((g) => g.room.status().link), 4000, 'in');
    await settle(loop, all);
    // Take-backs: every put-back or take-back of a waiting edit a friend's listeners hear. Ana also sends
    // an edit that is not a drag now and then (the round-trip marker); Bo and Cy only drag.
    /** @type {Object<string, number>} */
    const takeBacks = { Ana: 0, Bo: 0, Cy: 0 };
    for (const [g, n] of /** @type {[any, string][]} */ ([[a, 'Ana'], [b, 'Bo'], [c, 'Cy']])) g.store.subscribe((e, m) => { if (m && m.rebase) takeBacks[n] += 1; });
    // Round trip of Ana's marker edits (an edit that is not a drag), every 500 ms.
    /** @type {Map<number, number>} */
    const sentAt = new Map();
    /** @type {number[]} */
    const rtts = [];
    const send0 = a.transport.send;
    a.transport.send = (to, msg) => {
      const m = /** @type {any} */ (msg);
      if (m.type === 'edit' && m.edit && m.edit.op === 'songSet' && m.edit.key === 'name') sentAt.set(m.lid, Date.now());
      return send0(to, msg);
    };
    const recv0 = a.transport.onMessage;
    a.transport.onMessage = (from, msg) => {
      const m = /** @type {any} */ (msg);
      // Net protocol 12: the sender hears a small ack for its own edit (before: the whole edit back as an ord).
      if ((m.type === 'ack' || (m.type === 'ord' && m.from === a.room.status().me)) && sentAt.has(m.lid)) { rtts.push(Date.now() - /** @type {number} */ (sentAt.get(m.lid))); sentAt.delete(m.lid); }
      if (recv0) recv0(from, msg);
    };
    for (const p of all) p.transport.resetTraffic();
    let waitingMax = 0;
    const t0 = Date.now();
    let step = 0;
    await new Promise((resolve) => {
      const timer = setInterval(() => {
        const t = Date.now() - t0;
        if (t >= ms) { clearInterval(timer); resolve(null); return; }
        step += 1;
        const w = Math.sin(step / 20);
        host.store.request({ op: 'paramSet', trackId: 'T1', param: 'filter1.cutoff', value: Math.round(2000 + 1500 * w) }, { gesture: 'h-knob' });
        a.store.request({ op: 'noteSet', patternId: 'P1', trackId: 'T1', noteId: 'N0', changes: { start: (step * 6) % 360, pitch: 55 + (step % 12) } }, { gesture: 'a-note' });
        b.store.request({ op: 'autoPointSet', autoId: 'AU1', pointId: 'ap1', changes: { tick: (step * 4) % 300, value: Math.round(500 + 400 * w) / 1000 } }, { gesture: 'b-point' });
        const d = (step * 3) % 240;
        c.store.request({ op: 'batch', edits: [1, 2, 3].map((i) => ({ op: 'noteSet', patternId: 'P1', trackId: 'T3', noteId: 'N' + i, changes: { start: i * 24 + d } })) }, { gesture: 'c-group' });
        if (step % 30 === 0) a.store.request({ op: 'songSet', key: 'name', value: 'rt' + step });
        for (const g of [a, b, c]) waitingMax = Math.max(waitingMax, g.store.pendingCount());
      }, 1000 / 60);
    });
    const dragMs = Date.now() - t0;
    // The counts cover the drag itself; then everything settles.
    let messages = 0;
    let bytes = 0;
    /** @type {Object<string, number>} */
    const byType = {};
    let friendEdits = 0;
    for (const p of all) {
      const tr = p.transport.traffic();
      messages += tr.sent.count;
      bytes += tr.sent.bytes;
      for (const k of Object.keys(tr.sentByType)) byType[k] = (byType[k] || 0) + tr.sentByType[k].count;
      if (p !== host) friendEdits += (tr.sentByType.edit || { count: 0 }).count;
    }
    const hostBytes = host.transport.traffic().sent.bytes;
    await settle(loop, all);
    const sec = dragMs / 1000;
    return {
      seconds: Math.round(sec * 10) / 10,
      steps: step * 4,
      messagesPerSec: Math.round(messages / sec),
      bytesPerSec: Math.round(bytes / sec),
      hostBytesPerSec: Math.round(hostBytes / sec),
      friendEditsPerSec: Math.round(friendEdits / sec),
      byType,
      takeBacks,
      waitingMax,
      roundTripMs: { count: rtts.length, average: rtts.length ? Math.round(rtts.reduce((x, y) => x + y, 0) / rtts.length) : -1, max: rtts.length ? Math.max(...rtts) : -1 },
      equal: allEqual(host, all),
    };
  } finally {
    for (const p of all) { p.room.leave(); p.transport.dispose(); }
  }
}

/**
 * Run the item 78 checks.
 * @param {Object} timing
 * @param {(name: string, fn: () => any) => Promise<boolean>} check
 * @param {Object[]} extra
 * @returns {Promise<void>}
 */
export async function runItem78Checks(timing, check, extra) {
  const T = /** @type {any} */ (timing);

  await check('item 78: four players drag for 10 s (a knob, one note, one automation point, a group of three notes): every step is thinned to 25 a second, nothing is taken back needlessly, every PC ends the same', async () => {
    const r = /** @type {any} */ (await dragScenario(timing, 10000));
    extra.push(Object.assign({ name: 'item 78: four players dragging for 10 s (loopback 40 ms + up to 40 ms each way)' }, r));
    if (r.equal !== true) return r.equal;
    if (r.messagesPerSec > 450) return 'messages a second ' + r.messagesPerSec;
    if (r.friendEditsPerSec > 3 * 25 + 5) return 'friend edit messages a second ' + r.friendEditsPerSec;
    if (r.takeBacks.Bo + r.takeBacks.Cy > 400) return 'take-back steps ' + JSON.stringify(r.takeBacks);
    if (r.waitingMax > 12) return 'waiting edits up to ' + r.waitingMax;
    if (r.roundTripMs.count < 10 || r.roundTripMs.max > 600) return 'round trip ' + JSON.stringify(r.roundTripMs);
    return true;
  });

  await check('Fable review finding 2: a fast note drag over two bar lines (the pattern grows twice; a stretched block is as long as the pattern only in between, so it follows only the second time), by a friend and by the host: both PCs end on the same song at once, no song resend needed', async () => {
    for (const who of ['friend', 'host']) {
      const loop2 = createLoopback({ delayMs: 40, jitterMs: 0, seed: 2 });
      const s = startSong();
      if (applyEdit(/** @type {any} */ (s), { op: 'placeAdd', placement: { id: 'LS', patternId: 'P1', lane: 3, startStep: 0, lengthSteps: 32 } }, netDefs) === null) throw new Error('start edit refused');
      const h2 = makePlayer(loop2, 'h', timing, { song: s, name: 'Host' });
      const a2 = makePlayer(loop2, 'a', timing, { name: 'Ana' });
      const two = [h2, a2];
      try {
        await h2.room.host();
        await waitFor(() => h2.room.status().phase === 'open', 2000, 'open');
        await a2.room.join(h2.room.status().code);
        await waitFor(() => a2.room.status().link, 4000, 'in');
        await settle(loop2, two);
        const asked = () => (a2.transport.traffic().sentByType.needSong || { count: 0 }).count;
        const asked0 = asked();
        const p = who === 'friend' ? a2 : h2;
        // What the piano roll sends per drag step (appPatterns.js send): the note, then the fit. Three steps
        // within one send gap: the first goes at once; the second (bar 2) and the third (bar 3) would be thinned to one.
        for (const start of [200, 400, 800]) {
          ok(p.store.request({ op: 'batch', edits: [{ op: 'noteSet', patternId: 'P1', trackId: 'T1', noteId: 'N0', changes: { start } }, { op: 'patternFit', patternId: 'P1' }] }, { gesture: 'drag' }), 'step ' + start);
        }
        await settle(loop2, two);
        const lens = two.map((x) => x.label + ' P1 ' + x.store.song.patterns.P1.lengthSteps + ' LS ' + x.store.song.placements.LS.lengthSteps).join(', ');
        const eq = allEqual(h2, two);
        if (eq !== true) return who + ' drags: ' + eq + ' (' + lens + ')';
        if (asked() !== asked0) return who + ' drags: the friend had to ask for the whole song (' + lens + ')';
        if (h2.store.song.placements.LS.lengthSteps !== 48) return who + ' drags: ' + lens;
      } finally {
        for (const x of two) { x.room.leave(); x.transport.dispose(); }
      }
    }
    return true;
  });

  await check('Fable review finding 5 (Jon: option A): the host loses the join-code service while one friend is cut off and takes the code over; another friend stays connected. Back, the host keeps its room and that friend (never reset, never a friend itself); the friend who took the code gives it back and comes in again with its own edit; every PC ends the same', async () => {
    const loop5 = createLoopback({ delayMs: 40, jitterMs: 10, seed: 55 });
    const h5 = makePlayer(loop5, 'h', timing, { song: startSong(), name: 'Host' });
    const a5 = makePlayer(loop5, 'a', timing, { name: 'Ana' });
    const b5 = makePlayer(loop5, 'b', timing, { name: 'Bo' });
    const three = [h5, a5, b5];
    /** @type {string[]} */
    const hostRoles = [];
    let bOut = 0;
    try {
      await h5.room.host();
      await waitFor(() => h5.room.status().phase === 'open', 2000, 'open');
      const code = h5.room.status().code;
      await a5.room.join(code);
      await waitFor(() => a5.room.status().link, 4000, 'Ana in');
      await b5.room.join(code);
      await waitFor(() => b5.room.status().link, 4000, 'Bo in');
      await settle(loop5, three);
      const onH = h5.room.onStatus;
      h5.room.onStatus = (s) => { if (hostRoles[hostRoles.length - 1] !== s.role) hostRoles.push(s.role); if (onH) onH(s); };
      const onB = b5.room.onStatus;
      b5.room.onStatus = (s) => { if (!s.link) bOut += 1; if (onB) onB(s); };
      // The host's PC loses the service (its code is let go) and Ana's links break: Ana takes the code over.
      loop5.service('h', false);
      loop5.cut('a');
      await waitFor(() => a5.room.status().role === 'host', 6000, 'Ana takes the code over');
      // Meanwhile everyone edits: Ana in her own room, the host and Bo in theirs.
      ok(a5.store.request({ op: 'noteAdd', patternId: 'P2', trackId: 'T2', note: { id: a5.store.newId(), start: 24, length: 6, pitch: 36 } }), 'Ana edit');
      ok(h5.store.request({ op: 'songSet', key: 'bpm', value: 131 }), 'host edit');
      ok(b5.store.request({ op: 'songSet', key: 'name', value: 'Bo was here' }), 'Bo edit');
      // Back: the host finds its code held by Ana.
      loop5.restore('a');
      loop5.service('h', true);
      await waitFor(() => a5.room.status().role === 'guest' && a5.room.status().link && h5.room.status().role === 'host' && h5.room.status().server, 15000,
        'Ana back in the host\'s room (Ana ' + a5.room.status().role + ', host ' + h5.room.status().role + ' ' + h5.room.status().reason + ')');
      await settle(loop5, three);
      const eq = allEqual(h5, three);
      if (eq !== true) return eq;
      const s = h5.store.song;
      const anaNote = Object.values(/** @type {any} */ (s).patterns.P2.parts.T2 ? s.patterns.P2.parts.T2.notes : {}).some((n) => /** @type {any} */ (n).start === 24);
      if (s.bpm !== 131 || s.name !== 'Bo was here' || !anaNote) return 'edits: bpm ' + s.bpm + ', name ' + s.name + ', Ana\'s note ' + anaNote;
      if (hostRoles.some((r) => r !== 'host')) return 'the host was not host all along: ' + hostRoles.join(' > ');
      if (bOut > 0) return 'Bo lost the room ' + bOut + ' time(s)';
      if (h5.room.status().players.length !== 3) return 'players ' + h5.room.status().players.map((p) => p.name).join(', ');
      return true;
    } finally {
      for (const x of three) { x.room.leave(); x.transport.dispose(); }
    }
  });

  /**
   * Item 102 (finding 5, the edge case): the host loses the service while Ana is cut off and takes the code
   * over; Cy loses the host too and lands in Ana's room; Bo stays with the host. Back, the host asks Ana
   * for the code; the moment Ana lets go, the host's PC is without the service for a second (as when the
   * real service is slow to let a code go), so Cy, who lost Ana, could take the code first.
   * @param {boolean} cyHearsHandback  false: Cy never hears Ana's handback (only the room line can help)
   * @param {number} seed
   * @returns {Promise<true|string>}
   */
  const thirdFriendRace = async (cyHearsHandback, seed) => {
    const lp = createLoopback({ delayMs: 40, jitterMs: 10, seed });
    const h = makePlayer(lp, 'h', timing, { song: startSong(), name: 'Host' });
    const a = makePlayer(lp, 'a', timing, { name: 'Ana' });
    const b = makePlayer(lp, 'b', timing, { name: 'Bo' });
    const c = makePlayer(lp, 'c', timing, { name: 'Cy' });
    const four = [h, a, b, c];
    /** @type {string[]} */
    const hostRoles = [];
    let bOut = 0;
    let cyHosted = 0;
    let armed = false;
    let tell = () => '';
    try {
      await h.room.host();
      await waitFor(() => h.room.status().phase === 'open', 2000, 'open');
      const code = h.room.status().code;
      for (const g of [a, b, c]) {
        await g.room.join(code);
        await waitFor(() => g.room.status().link, 4000, g.label + ' in');
      }
      await settle(lp, four);
      // What each PC went through (said when the check fails).
      /** @type {string[]} */
      const story = [];
      const t0 = Date.now();
      for (const x of four) {
        const was = x.room.onStatus;
        let last = '';
        x.room.onStatus = (st) => {
          const host = (st.players.find((p) => p.host) || { name: '-' }).name;
          const sp = /** @type {any} */ (x.store.song).patterns.P2;
          const has = !!sp && !!sp.parts.T2 && Object.values(sp.parts.T2.notes).some((n) => /** @type {any} */ (n).start === 24);
          const now = st.role + '/' + st.reason + '/' + (st.link ? 'in' : 'out') + '/' + host + (has ? '/note' : '');
          if (now !== last) { last = now; story.push((Date.now() - t0) + ' ' + x.label + ' ' + now); }
          if (was) was(st);
        };
      }
      tell = () => story.slice(-40).join('; ');
      const onH = h.room.onStatus;
      h.room.onStatus = (st) => { if (hostRoles[hostRoles.length - 1] !== st.role) hostRoles.push(st.role); if (onH) onH(st); };
      const onB = b.room.onStatus;
      b.room.onStatus = (st) => { if (!st.link) bOut += 1; if (onB) onB(st); };
      const onC = c.room.onStatus;
      c.room.onStatus = (st) => { if (st.role === 'host' && st.reason === 'tookOver') cyHosted += 1; if (onC) onC(st); };
      if (!cyHearsHandback) {
        const recvC = c.transport.onMessage;
        c.transport.onMessage = (from, msg) => { if (/** @type {any} */ (msg).type !== 'handback' && recvC) recvC(from, msg); };
      }
      // The moment Ana leaves her side to give the code back, the host's PC is without the service for 1 s.
      const onA = a.room.onStatus;
      a.room.onStatus = (st) => {
        if (armed && st.role === 'guest') { armed = false; lp.service('h', false); setTimeout(() => lp.service('h', true), 1000); }
        if (onA) onA(st);
      };
      lp.service('h', false);
      lp.cut('a');
      await waitFor(() => a.room.status().role === 'host', 6000, 'Ana takes the code over');
      ok(a.store.request({ op: 'noteAdd', patternId: 'P2', trackId: 'T2', note: { id: a.store.newId(), start: 24, length: 6, pitch: 36 } }), 'Ana edit');
      lp.restore('a');
      // Cy loses the host and lands in Ana's room (she holds the code).
      lp.cut('c');
      await sleep(300);
      lp.restore('c');
      await waitFor(() => c.room.status().link && c.room.status().players.some((p) => p.host && p.name === 'Ana'), 8000, 'Cy in Ana\'s room');
      ok(h.store.request({ op: 'songSet', key: 'bpm', value: 133 }), 'host edit');
      ok(b.store.request({ op: 'songSet', key: 'name', value: 'Bo stayed' }), 'Bo edit');
      armed = true;
      lp.service('h', true);
      await waitFor(() => h.room.status().role === 'host' && h.room.status().server && [a, b, c].every((g) => g.room.status().role === 'guest' && g.room.status().link) &&
        h.room.status().players.length === 4, 25000, () =>
        'everyone in the host\'s room (host ' + h.room.status().role + ' ' + h.room.status().reason + ', ' + [a, b, c].map((g) => g.label + ' ' + g.room.status().role + (g.room.status().link ? ' in' : ' out') +
          ' with ' + (g.room.status().players.find((p) => p.host) || { name: '-' }).name).join(', ') + '); ' + tell());
      await settle(lp, four);
      const eq = allEqual(h, four);
      if (eq !== true) return eq;
      const s = /** @type {any} */ (h.store.song);
      const anaNote = Object.values(s.patterns.P2.parts.T2 ? s.patterns.P2.parts.T2.notes : {}).some((n) => /** @type {any} */ (n).start === 24);
      if (s.bpm !== 133 || s.name !== 'Bo stayed' || !anaNote) return 'edits: bpm ' + s.bpm + ', name ' + s.name + ', Ana\'s note ' + anaNote + '; ' + tell();
      if (hostRoles.some((r) => r !== 'host')) return 'the host was not host all along: ' + hostRoles.join(' > ');
      if (bOut > 0) return 'Bo lost the room ' + bOut + ' time(s)';
      if (cyHearsHandback && cyHosted > 0) return 'Cy took the code over although Ana said she gives it back';
      if (!cyHearsHandback && cyHosted === 0) return 'the race did not happen (Cy never took the code), so the room line was not tried';
      return true;
    } finally {
      for (const x of four) { x.room.leave(); x.transport.dispose(); }
    }
  };

  await check('item 102 (finding 5, the edge case): a third friend who had landed in the room of the friend who took the code over does not take the code when that friend gives it back to the host (handback: it waits); everyone ends in the host\'s room, the host and Bo never left it, every PC the same', async () => thirdFriendRace(true, 102));

  await check('item 102, belt and braces: the third friend never hears the handback and takes the code over first; it came from that room by way of the first taker (the room line in its welcome), so it gives the code back to the host too; everyone ends in the host\'s room, every PC the same', async () => thirdFriendRace(false, 1021));

  const loop = createLoopback({ delayMs: 40, jitterMs: 40, seed: 7878 });
  const host = makePlayer(loop, 'h', timing, { song: startSong(), name: 'Host' });
  const a = makePlayer(loop, 'a', timing, { name: 'Ana' });
  const b = makePlayer(loop, 'b', timing, { name: 'Bo' });
  const c = makePlayer(loop, 'c', timing, { name: 'Cy' });
  const all = [host, a, b, c];
  let lostA = 0;
  a.room.onLost = (n) => { lostA += n; };
  await host.room.host();
  await waitFor(() => host.room.status().phase === 'open', 2000, 'open');
  const code = host.room.status().code;
  for (const g of [a, b, c]) await g.room.join(code);
  await waitFor(() => [a, b, c].every((g) => g.room.status().link), 4000, 'in');
  await settle(loop, all);
  let noteN = 0;
  let notePattern = 'P2';
  /**
   * A new note by this player (in notePattern on the drums), its id.
   * @param {any} p
   * @returns {string}
   */
  const note = (p) => {
    const id = p.store.newId();
    noteN += 1;
    ok(p.store.request({ op: 'noteAdd', patternId: notePattern, trackId: 'T2', note: { id, start: (noteN * 6) % 96, length: 6, pitch: 36 + (noteN % 2) } }), 'note ' + p.label);
    return id;
  };
  // What Bo hears when it gets back in (net protocol 12: catchup, or the whole song in a welcome).
  /** @type {{type: string, bytes: number, missed: number}[]} */
  const backIn = [];
  const recvB = b.transport.onMessage;
  b.transport.onMessage = (from, msg) => {
    const m = /** @type {any} */ (msg);
    if (m.type === 'catchup' || m.type === 'welcome') backIn.push({ type: m.type, bytes: JSON.stringify(m).length, missed: Array.isArray(m.missed) ? m.missed.length : -1 });
    if (recvB) recvB(from, msg);
  };
  const songBytes = () => JSON.stringify(host.store.song).length;

  /**
   * The ids of these notes the given song lacks.
   * @param {any} song
   * @param {string[]} ids
   * @returns {string[]}
   */
  const missing = (song, ids) => ids.filter((id) => { const pt = song.patterns[notePattern]; return !pt || !pt.parts.T2 || !pt.parts.T2.notes[id]; });

  for (const blip of [3000, 8000]) {
    await check('item 78: a ' + (blip / 1000) + ' s link blip while a friend keeps editing (and dragging a knob): back in, every change made reaches everyone, none lost', async () => {
      /** @type {string[]} */
      const ids = [];
      const t0 = Date.now();
      backIn.length = 0;
      loop.stall('b', true);
      let k = 0;
      while (Date.now() - t0 < blip) {
        ids.push(note(b));
        for (let i = 0; i < 5; i++) b.store.request({ op: 'paramSet', trackId: 'T3', param: 'osc1.level', value: (k++ % 100) / 100 }, { gesture: 'b-blip' + blip });
        if (k % 20 === 0) note(a);
        await sleep(100);
      }
      const last = (k - 1) % 100 / 100;
      loop.stall('b', false);
      await waitFor(() => b.room.status().link, 8000, 'b back');
      await settle(loop, all);
      const eq = allEqual(host, all);
      if (eq !== true) return eq;
      const gone = missing(host.store.song, ids);
      if (gone.length) return gone.length + ' of ' + ids.length + ' notes missing on the host';
      const st = b.room.status();
      const got = backIn[backIn.length - 1];
      extra.push({ name: 'item 78: ' + (blip / 1000) + ' s blip', notesMade: ids.length, reason: st.reason, dropped: st.dropped, back: st.back,
        backIn: got ? got.type + ' of ' + got.bytes + ' bytes (' + got.missed + ' missed changes); the whole song is ' + songBytes() + ' bytes' : 'nothing' });
      if (host.store.song.tracks.T3.params['osc1.level'] !== last) return 'the knob ended at ' + host.store.song.tracks.T3.params['osc1.level'] + ', not ' + last;
      if (!got || (st.reason !== 'linkBack' && got.type !== 'catchup')) return 'back in with ' + JSON.stringify(backIn);
      return st.dropped === 0 || 'dropped ' + st.dropped;
    });
  }

  await check('item 78 (net protocol 12): a friend away longer than the host keeps changes gets the whole song again, and nothing is lost', async () => {
    const keep = T.missedKeepMax;
    T.missedKeepMax = 5;
    try {
      backIn.length = 0;
      /** @type {string[]} */
      const ids = [];
      loop.stall('b', true);
      const t0 = Date.now();
      while (Date.now() - t0 < 3000) {
        ids.push(note(b));
        note(a);
        await sleep(150);
      }
      loop.stall('b', false);
      await waitFor(() => b.room.status().link, 8000, 'b back');
      await settle(loop, all);
      const eq = allEqual(host, all);
      if (eq !== true) return eq;
      const gone = missing(host.store.song, ids);
      if (gone.length) return gone.length + ' of ' + ids.length + ' notes missing on the host';
      const got = backIn[backIn.length - 1];
      extra.push({ name: 'item 78: away too long (host keeps 5 changes)', backIn: got ? got.type + ' of ' + got.bytes + ' bytes' : 'nothing', dropped: b.room.status().dropped });
      return (!!got && got.type === 'welcome' && b.room.status().dropped === 0) || 'back in with ' + JSON.stringify(backIn) + ', dropped ' + b.room.status().dropped;
    } finally {
      T.missedKeepMax = keep;
    }
  });

  await check('item 78 (net protocol 12): the sender of an edit hears a small ack, the other friends hear the edit', async () => {
    await settle(loop, all);
    /** @type {Object<string, string[]>} */
    const heard = { a: [], b: [] };
    let ackBytes = 0;
    let ordBytes = 0;
    for (const p of [a, b]) {
      const r0 = p.transport.onMessage;
      p.transport.onMessage = (from, msg) => {
        const m = /** @type {any} */ (msg);
        if (m.type === 'ack' || m.type === 'ord') {
          heard[p.label].push(m.type);
          if (m.type === 'ack') ackBytes = JSON.stringify(m).length; else ordBytes = JSON.stringify(m).length;
        }
        if (r0) r0(from, msg);
      };
      p.unhook = () => { p.transport.onMessage = r0; };
    }
    ok(a.store.request({ op: 'noteAdd', patternId: notePattern, trackId: 'T2', note: { id: a.store.newId(), start: 90, length: 6, pitch: 40, vel: 0.5 } }), 'note');
    await settle(loop, all);
    for (const p of [a, b]) /** @type {any} */ (p).unhook();
    extra.push({ name: 'item 78: an edit\'s answer to its sender', ackBytes, ordBytesToOthers: ordBytes });
    const eq = allEqual(host, all);
    if (eq !== true) return eq;
    return (heard.a.join() === 'ack' && heard.b.join() === 'ord' && ackBytes > 0 && ackBytes < 60 && a.store.pendingCount() === 0) ||
      JSON.stringify(heard) + ', ack ' + ackBytes + ' bytes, waiting ' + a.store.pendingCount();
  });

  await check('item 78: who pressed Play is in the session for everyone (session.by); the host fills it in for a friend', async () => {
    const me = c.room.status().me;
    ok(c.ss.request({ op: 'play', mode: 'pattern' }), 'play');
    await settle(loop, all);
    const by = all.map((p) => p.ss.session.by);
    ok(host.ss.request({ op: 'stop' }), 'stop');
    await settle(loop, all);
    const after = all.map((p) => p.ss.session.by);
    return (by.every((x) => x === me) && after.every((x) => x === '')) || 'by ' + by.join() + ' (me ' + me + '), after stop ' + after.join();
  });

  await check('item 78: an own change that no longer fits (a friend removed the note first) is taken back and said (room.onLost)', async () => {
    ok(host.store.request({ op: 'noteAdd', patternId: 'P1', trackId: 'T1', note: { id: 'X1', start: 0, length: 6, pitch: 62 } }), 'add');
    await settle(loop, all);
    lostA = 0;
    loop.setLink('a', { delayMs: 250 });
    ok(b.store.request({ op: 'noteRemove', patternId: 'P1', trackId: 'T1', noteId: 'X1' }), 'remove');
    await sleep(30);
    ok(a.store.request({ op: 'noteSet', patternId: 'P1', trackId: 'T1', noteId: 'X1', changes: { pitch: 64 } }), 'change');
    await settle(loop, all);
    loop.setLink('a', { delayMs: 0 });
    const eq = allEqual(host, all);
    if (eq !== true) return eq;
    return lostA === 1 || 'onLost said ' + lostA;
  });

  await check('item 78: two friends delete the last two patterns at once: the host adds an empty one, every PC ends with it', async () => {
    const order = host.store.song.patternOrder.slice();
    for (const id of order.slice(2)) ok(host.store.request({ op: 'patternRemove', patternId: id }), 'remove ' + id);
    await settle(loop, all);
    const [x, y] = host.store.song.patternOrder;
    loop.setLink('a', { delayMs: 120 });
    ok(a.store.request({ op: 'patternRemove', patternId: x }), 'a');
    ok(b.store.request({ op: 'patternRemove', patternId: y }), 'b');
    await settle(loop, all);
    loop.setLink('a', { delayMs: 0 });
    const eq = allEqual(host, all);
    if (eq !== true) return eq;
    const list = host.store.song.patternOrder;
    return list.length === 1 && list[0] !== x && list[0] !== y || 'patterns ' + list.join();
  });

  await check('item 78: the host cut for 20 s (links and the join-code service): the first friend takes the code over, the others land in, edits made meanwhile reach everyone; the old host lands in too, with its own', async () => {
    /** @type {string[]} */
    const friendIds = [];
    /** @type {string[]} */
    const hostIds = [];
    notePattern = host.store.song.patternOrder[0];
    const t0 = Date.now();
    loop.cut('h');
    loop.service('h', false);
    let tookAt = -1;
    let allInAt = -1;
    while (Date.now() - t0 < 20000) {
      for (const g of [a, b, c]) friendIds.push(note(g));
      if (hostIds.length < 6) hostIds.push(note(host));
      if (tookAt < 0 && a.room.status().role === 'host') tookAt = Date.now() - t0;
      if (allInAt < 0 && tookAt >= 0 && b.room.status().link && c.room.status().link) allInAt = Date.now() - t0;
      await sleep(400);
    }
    /** @type {string[]} */
    const trail = [];
    let lastT = '';
    const ts0 = host.transport.onStatus;
    host.transport.onStatus = (t) => {
      trail.push((Date.now() - t0) + ' T ' + t.role + '/' + t.phase + '/' + t.reason + '/' + (t.server ? 's' : '-') + '/' + (t.link ? 'L' : '-'));
      if (ts0) ts0(t);
    };
    const watch = setInterval(() => {
      const t = host.transport.status();
      const r = host.room.status();
      const k = r.role + '/' + r.phase + '/' + r.reason + ' t:' + t.role + '/' + t.phase + '/' + t.reason + '/' + (t.server ? 's' : '-');
      if (k !== lastT) { trail.push((Date.now() - t0) + ' ' + k); lastT = k; }
    }, 20);
    /** @type {string[]} */
    const rebases = [];
    const rb0 = host.store.rebaseOnto;
    host.store.rebaseOnto = (next, more) => {
      const r = rb0(next, more);
      rebases.push('extra ' + (more ? more.length : 0) + ' dropped ' + JSON.stringify(r.extraDropped.map((i) => more && more[i])).slice(0, 600) + ' pend-dropped ' + r.dropped.length);
      return r;
    };
    loop.restore('h');
    loop.service('h', true);
    try {
      await waitFor(() => host.room.status().role === 'guest' && host.room.status().link, 15000, 'the old host lands in');
    } catch (err) {
      clearInterval(watch);
      host.transport.onStatus = ts0;
      const s = host.room.status();
      return 'the old host did not land in: room ' + JSON.stringify({ role: s.role, phase: s.phase, link: s.link, reason: s.reason, server: s.server }) +
        ' trail ' + trail.slice(0, 60).join(' | ') + ' took over at ' + tookAt + ' others in at ' + allInAt + ' a: ' + JSON.stringify({ role: a.room.status().role, reason: a.room.status().reason });
    }
    clearInterval(watch);
    host.transport.onStatus = ts0;
    const backAt = Date.now() - t0;
    await settle(loop, all);
    const eq = allEqual(a, all);
    extra.push({ name: 'item 78: host cut 20 s', tookOverMs: tookAt, othersInMs: allInAt, oldHostInMs: backAt, newHost: a.room.status().role,
      players: a.room.status().players.map((p) => p.name + ':' + p.id), oldHostDropped: host.room.status().dropped, oldHostBack: host.room.status().back });
    if (eq !== true) return eq;
    if (tookAt < 0 || allInAt < 0) return 'takeover ' + tookAt + ' / others in ' + allInAt;
    if (a.room.status().code !== code) return 'the code changed';
    const goneF = missing(a.store.song, friendIds);
    const goneH = missing(a.store.song, hostIds);
    if (goneF.length || goneH.length) return 'missing: ' + goneF.length + ' friend notes, ' + goneH.length + ' of the old host\'s';
    host.store.rebaseOnto = rb0;
    return host.room.status().dropped === 0 || 'old host dropped ' + host.room.status().dropped + ': ' + rebases.join(' || ') + ' trail ' + trail.join(' | ');
  });

  await check('item 78: after the takeover the room works as before: an edit by the old host (now a friend) reaches everyone', async () => {
    ok(host.store.request({ op: 'songSet', key: 'bpm', value: 133 }), 'edit');
    await settle(loop, all);
    return all.every((p) => p.store.song.bpm === 133) && hashSong(host.store.song) === hashSong(a.store.song) || 'not everywhere';
  });

  for (const p of all) { p.room.leave(); p.transport.dispose(); }
}
