// The online play checks: 1 host + 3 friends on the loopback transport, one page, no network, no sound.
// runNetChecks(timing, onResult) runs them in order and returns { results, traffic }.

import { createLoopback } from '../../net/loopback.js';
import { hashSong, hashValue } from '../../song/hash.js';
import { PROTOCOL, make } from '../../net/protocol.js';
import { FORMAT, createTrack } from '../../song/song.js';
import { routeReaches } from '../../song/routes.js';
import { makePlayer, startSong, waitFor, settle, sleep, allEqual, replayHostLog, clone, netDefs } from './rig.js';
import { runMoreChecks } from './more.js';
import { runSoundChecks } from './soundchecks.js';
import { runItem78Checks } from './item78.js';
import { runItem132Checks } from './item132.js';

/**
 * @typedef {Object} NetResult
 * @property {string} name
 * @property {boolean} pass
 * @property {string} detail
 */

/**
 * Throws with a message when a condition is false (inside a check: the check then fails with it).
 * @param {any} cond
 * @param {string} msg
 * @returns {void}
 */
function ok(cond, msg) {
  if (!cond) throw new Error(msg);
}

/**
 * A seeded random (mulberry32), so a run does the same edits each time.
 * @param {number} seed
 * @returns {() => number}
 */
function seeded(seed) {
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
 * Run `count` actions spread over `ms`, each at a random moment; resolves when all have run.
 * @param {() => number} rnd
 * @param {number} count
 * @param {number} ms
 * @param {(i: number) => void} act
 * @returns {Promise<void>}
 */
function spread(rnd, count, ms, act) {
  const times = [];
  for (let i = 0; i < count; i++) times.push(rnd() * ms);
  times.sort((a, b) => a - b);
  return new Promise((resolve) => {
    let done = 0;
    times.forEach((t, i) => setTimeout(() => {
      try { act(i); } finally { done += 1; if (done === count) resolve(); }
    }, t));
    if (count === 0) resolve();
  });
}

/**
 * Run every net check.
 * @param {Object} timing  data/net.json with shorter waits for the checks
 * @param {(r: NetResult) => void} onResult
 * @returns {Promise<{ results: NetResult[], traffic: Object[], extra: Object[] }>}
 */
export async function runNetChecks(timing, onResult) {
  /** @type {NetResult[]} */
  const results = [];
  /**
   * @param {string} name
   * @param {() => Promise<true|string>|true|string} fn
   */
  const check = async (name, fn) => {
    let pass = false;
    let detail = '';
    try {
      const r = await fn();
      pass = r === true;
      if (!pass) detail = String(r);
    } catch (err) {
      detail = 'threw: ' + (err && err.message ? err.message : String(err));
    }
    const res = { name, pass, detail };
    results.push(res);
    onResult(res);
    return pass;
  };

  // ?only=78 runs only the item 78 checks (quicker while working on them).
  const only = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('only') : null;
  if (only === '78') {
    const extra78 = [];
    await runItem78Checks(timing, check, extra78);
    return { results, traffic: [], extra: extra78 };
  }
  // ?only=132 runs only the item 132 checks (opening a song while in a room).
  if (only === '132') {
    const extra132 = [];
    await runItem132Checks(timing, check, extra132);
    return { results, traffic: [], extra: extra132 };
  }

  const rnd = seeded(7);
  const loop = createLoopback({ delayMs: 40, jitterMs: 40, seed: 3 });
  const host = makePlayer(loop, 'h', timing, { song: startSong(), name: 'Host' });
  const g1 = makePlayer(loop, 'g1', timing, { name: 'Ana' });
  const g2 = makePlayer(loop, 'g2', timing, { name: '  Bo\u0007b   the\tgreat drummer of the night ' });
  const g3 = makePlayer(loop, 'g3', timing, { name: 'Cy' });
  let everyone = [host, g1, g2, g3];
  const guests = () => everyone.filter((p) => p !== host);
  /** @type {Object[]} */
  const traffic = [];
  const extra = [];

  // ---- joining
  await check('host opens a room and gets a code', async () => {
    await host.room.host();
    await waitFor(() => host.room.status().phase === 'open', 2000, 'host open');
    const s = host.room.status();
    return /^[A-Z2-9]{4}$/.test(s.code) && s.role === 'host' && s.me === 'h' || JSON.stringify(s);
  });
  const code = host.room.status().code;

  await check('three friends join; everyone gets the whole song', async () => {
    for (const g of [g1, g2, g3]) await g.room.join(code);
    await waitFor(() => [g1, g2, g3].every((g) => g.room.status().link), 3000, 'friends in');
    await settle(loop, everyone);
    return allEqual(host, everyone);
  });

  await check('players: 4, colours all different, names cleaned, ids are the tags', () => {
    const list = host.room.status().players;
    if (list.length !== 4) return 'players ' + list.length;
    const colors = new Set(list.map((p) => p.color));
    if (colors.size !== 4) return 'colours ' + JSON.stringify(list);
    const bob = list.find((p) => p.id === g2.room.status().me);
    if (!bob || bob.name !== 'Bo b the great drumm') return 'name "' + (bob && bob.name) + '"';
    for (const p of everyone) {
      const st = p.room.status();
      if (p.store.playerTag() !== st.me) return p.label + ' tag ' + p.store.playerTag() + ' vs ' + st.me;
      if (st.players.length !== 4) return p.label + ' sees ' + st.players.length + ' players';
    }
    const tags = new Set(everyone.map((p) => p.store.playerTag()));
    return tags.size === 4 || 'tags not unique';
  });

  await check('a wrong version is refused, with the host\'s version in the message', async () => {
    const odd = makePlayer(loop, 'odd', timing, { version: 'check-0' });
    await odd.room.join(code);
    await waitFor(() => odd.transport.status().phase === 'failed', 3000, 'refuse');
    const s = odd.room.status();
    odd.transport.dispose();
    return s.reason === 'version' && s.otherVersion === 'check-1' || JSON.stringify(s);
  });

  await check('a fifth player is told the room is full', async () => {
    const five = makePlayer(loop, 'five', timing);
    await five.room.join(code);
    await waitFor(() => five.transport.status().phase === 'failed', 3000, 'refuse');
    const s = five.room.status();
    five.transport.dispose();
    return s.reason === 'full' && host.room.status().players.length === 4 || JSON.stringify(s);
  });

  await check('this play-test speaks net protocol 23 and song format 22 (hello and accept carry the protocol; the song carries routes, its pan law, its automation clips, every instrument\'s arp, the name of its sound, every synth\'s drawn curves, the lanes\' mutes, names and colours, every block\'s mute, and every note\'s semis and mute; item 118: an effect\'s sound version; item 126: every pattern\'s length set by hand or Auto; item 149: every kit\'s 16 pads)', () => {
    return PROTOCOL === 23 && FORMAT === 22 && make.hello('v', 'g', {}).protocol === 23 && make.accept('v').protocol === 23
      && host.store.song.format === 22 && g1.store.song.format === 22
      && g1.store.song.trackOrder.every((/** @type {string} */ id) => g1.store.song.tracks[id].kind !== 'drums' || g1.store.song.tracks[id].params['perc2.type'] !== undefined)
      && g1.store.song.trackOrder.every((/** @type {string} */ id) => g1.store.song.tracks[id].kind !== 'synth' || g1.store.song.tracks[id].params['lfo1.beatTimes'] !== undefined)
      && Object.values(g1.store.song.patterns).every((/** @type {any} */ p) => p.fixedSteps === null || typeof p.fixedSteps === 'number')
      && Object.values(g1.store.song.patterns).every((/** @type {any} */ p) => Object.values(p.parts).every((/** @type {any} */ part) => Object.values(part.notes).every((/** @type {any} */ n) => typeof n.semis === 'number' && typeof n.mute === 'boolean')))
      && Object.values(g1.store.song.placements).every((/** @type {any} */ p) => typeof p.muted === 'boolean') && !!g1.store.song.lanes && typeof g1.store.song.lanes === 'object'
      && g1.store.song.trackOrder.every((/** @type {string} */ id) => Array.isArray(g1.store.song.tracks[id].curves) && g1.store.song.tracks[id].curves.length === (g1.store.song.tracks[id].kind === 'synth' ? 2 : 0))
      && g1.store.song.trackOrder.every((/** @type {string} */ id) => !!g1.store.song.tracks[id].preset) && Array.isArray(g1.store.song.mixer) && !('master' in g1.store.song)
      && !!g1.store.song.autos && typeof g1.store.song.autos === 'object'
      && g1.store.song.trackOrder.every((/** @type {string} */ id) => !!g1.store.song.tracks[id].arp)
      && g1.store.song.panLaw === host.store.song.panLaw && (g1.store.song.panLaw === 'even' || g1.store.song.panLaw === 'old')
      && g1.store.song.mixer.every((/** @type {any} */ mt, /** @type {number} */ n) => JSON.stringify(mt.routes) === (n === 0 ? '[]' : '[{"to":0,"amount":1}]')) || 'protocol ' + PROTOCOL + ', format ' + FORMAT;
  });

  await check('a player on net protocol 7 (play-test 0.005, before mixer routes) is refused like another version, even with the same play-test number', async () => {
    const old = makePlayer(loop, 'old7', timing);
    // Its hello says protocol 7: every hello sent while it joins is changed on its way out.
    const realStringify = JSON.stringify;
    /** @type {any} */ (JSON).stringify = function (/** @type {any} */ v, /** @type {any[]} */ ...rest) {
      if (v && typeof v === 'object' && v.type === 'hello') v = Object.assign({}, v, { protocol: 7 });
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
    return s.reason === 'version' && host.room.status().players.length === 4 || JSON.stringify(s);
  });

  await check('a player on net protocol 9 (the builds before automation) is refused like another version, even with the same play-test number', async () => {
    const old = makePlayer(loop, 'old9', timing);
    // Its hello says protocol 9: every hello sent while it joins is changed on its way out.
    const realStringify = JSON.stringify;
    /** @type {any} */ (JSON).stringify = function (/** @type {any} */ v, /** @type {any[]} */ ...rest) {
      if (v && typeof v === 'object' && v.type === 'hello') v = Object.assign({}, v, { protocol: 9 });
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
    return s.reason === 'version' && host.room.status().players.length === 4 || JSON.stringify(s);
  });

  await check('a player on net protocol 10 (play-test 0.006, before the arpeggiator) is refused like another version, even with the same play-test number', async () => {
    const old = makePlayer(loop, 'old10', timing);
    // Its hello says protocol 10: every hello sent while it joins is changed on its way out.
    const realStringify = JSON.stringify;
    /** @type {any} */ (JSON).stringify = function (/** @type {any} */ v, /** @type {any[]} */ ...rest) {
      if (v && typeof v === 'object' && v.type === 'hello') v = Object.assign({}, v, { protocol: 10 });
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
    return s.reason === 'version' && host.room.status().players.length === 4 || JSON.stringify(s);
  });

  await check('item 149: a player on net protocol 22 (12 pads in the old order: its drum notes would land on other pads) is refused like another version, even with the same play-test number', async () => {
    const old = makePlayer(loop, 'old22', timing);
    // Its hello says protocol 22: every hello sent while it joins is changed on its way out.
    const realStringify = JSON.stringify;
    /** @type {any} */ (JSON).stringify = function (/** @type {any} */ v, /** @type {any[]} */ ...rest) {
      if (v && typeof v === 'object' && v.type === 'hello') v = Object.assign({}, v, { protocol: 22 });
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
    return s.reason === 'version' && host.room.status().players.length === 4 || JSON.stringify(s);
  });

  await check('a player on net protocol 12 (the builds before the drawn velocity and note curves) is refused like another version, even with the same play-test number', async () => {
    const old = makePlayer(loop, 'old12', timing);
    // Its hello says protocol 12: every hello sent while it joins is changed on its way out.
    const realStringify = JSON.stringify;
    /** @type {any} */ (JSON).stringify = function (/** @type {any} */ v, /** @type {any[]} */ ...rest) {
      if (v && typeof v === 'object' && v.type === 'hello') v = Object.assign({}, v, { protocol: 12 });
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
    return s.reason === 'version' && host.room.status().players.length === 4 || JSON.stringify(s);
  });

  await check('a player on net protocol 14 (the builds before block mute and lane names) is refused like another version, even with the same play-test number', async () => {
    const old = makePlayer(loop, 'old14', timing);
    // Its hello says protocol 14: every hello sent while it joins is changed on its way out.
    const realStringify = JSON.stringify;
    /** @type {any} */ (JSON).stringify = function (/** @type {any} */ v, /** @type {any[]} */ ...rest) {
      if (v && typeof v === 'object' && v.type === 'hello') v = Object.assign({}, v, { protocol: 14 });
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
    return s.reason === 'version' && host.room.status().players.length === 4 || JSON.stringify(s);
  });

  await check('a player on net protocol 19 (play-test 0.009, before item 134\'s envelope and LFO settings) is refused like another version, even with the same play-test number', async () => {
    const old = makePlayer(loop, 'old19', timing);
    // Its hello says protocol 19: every hello sent while it joins is changed on its way out.
    const realStringify = JSON.stringify;
    /** @type {any} */ (JSON).stringify = function (/** @type {any} */ v, /** @type {any[]} */ ...rest) {
      if (v && typeof v === 'object' && v.type === 'hello') v = Object.assign({}, v, { protocol: 19 });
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
    return s.reason === 'version' && host.room.status().players.length === 4 || JSON.stringify(s);
  });

  await check('LFO settings and macro names travel (format 19, item 134): a friend sets an LFO to Back and forth, another turns its hidden beatTimes off and names a macro, the host loads a patch with macro names on the other synth; every PC ends the same; undo comes back to every PC', async () => {
    const synths = host.store.song.trackOrder.filter((t) => host.store.song.tracks[t].kind === 'synth');
    if (synths.length < 2) return 'not two synths in the song';
    const a = synths[0];
    const b = synths[1];
    const before = hashSong(host.store.song);
    ok(g1.store.request({ op: 'paramSet', trackId: a, param: 'lfo1.dir', value: 2 }), 'g1 dir');
    ok(g2.store.request({ op: 'paramSet', trackId: a, param: 'lfo1.beatTimes', value: 0 }), 'g2 beatTimes');
    ok(g2.store.request({ op: 'macroName', trackId: a, macro: 'macro1', name: 'Wobble' }), 'g2 name');
    const tb0 = host.store.song.tracks[b];
    const pl = { op: 'patchLoad', trackId: b, params: Object.assign({}, tb0.params, { 'lfo1.dir': 1 }), mods: tb0.mods, lfos: tb0.lfos, curves: tb0.curves, macroNames: { macro2: 'Air' } };
    ok(host.store.request(JSON.parse(JSON.stringify(pl))), 'host patch');
    await settle(loop, everyone);
    const h = hashSong(host.store.song);
    const same = [g1, g2, g3].every((p) => hashSong(p.store.song) === h);
    const ta = g3.store.song.tracks[a];
    const tb = g3.store.song.tracks[b];
    const got = ta.params['lfo1.dir'] === 2 && ta.params['lfo1.beatTimes'] === 0 && !!ta.macroNames && ta.macroNames.macro1 === 'Wobble' &&
      tb.params['lfo1.dir'] === 1 && !!tb.macroNames && tb.macroNames.macro2 === 'Air';
    host.store.undo();
    await settle(loop, everyone);
    g2.store.undo();
    await settle(loop, everyone);
    g2.store.undo();
    await settle(loop, everyone);
    g1.store.undo();
    await settle(loop, everyone);
    const back = [host, g1, g2, g3].every((p) => hashSong(p.store.song) === before);
    return same && got && back || JSON.stringify({ same, got, back, a: ta.macroNames, b: tb.macroNames });
  });

  await check('a block on a part of a step travels (format 20, item 96): a friend puts one in at 1/3 step, another drags it by 1/4 step (one gesture, every step sent) and trims it by 1/6 step; every PC ends the same; undo comes back to every PC', async () => {
    const pid = host.store.song.patternOrder[0];
    if (!pid) return 'no pattern in the song';
    const before = hashSong(host.store.song);
    // Lane 30 is empty in the check song: nothing to run into.
    ok(g1.store.request({ op: 'placeAdd', placement: { id: 'f96', patternId: pid, lane: 30, startStep: 40, startFine: 8, lengthSteps: 4 }, ifFree: true }), 'g1 add');
    await settle(loop, everyone);
    ok(g2.store.request({ op: 'placeSet', placementId: 'f96', changes: { startStep: 40, startFine: 14 } }, { gesture: 'g96' }), 'g2 move 1');
    ok(g2.store.request({ op: 'placeSet', placementId: 'f96', changes: { startStep: 40, startFine: 20 } }, { gesture: 'g96' }), 'g2 move 2');
    await settle(loop, everyone);
    ok(g2.store.request({ op: 'placeSet', placementId: 'f96', changes: { startStep: 41, startFine: 0, lengthSteps: 3, lengthFine: 20, offsetFine: 4 } }), 'g2 trim');
    await settle(loop, everyone);
    const h = hashSong(host.store.song);
    const same = [g1, g2, g3].every((p) => hashSong(p.store.song) === h);
    const f = /** @type {any} */ (g3.store.song.placements.f96);
    const got = !!f && f.startStep === 41 && !('startFine' in f) && f.lengthSteps === 3 && f.lengthFine === 20 && f.offsetFine === 4;
    g2.store.undo();
    await settle(loop, everyone);
    const f2 = /** @type {any} */ (host.store.song.placements.f96);
    const moved = !!f2 && f2.startStep === 40 && f2.startFine === 20 && !('lengthFine' in f2) && !('offsetFine' in f2);
    g2.store.undo();
    await settle(loop, everyone);
    const f3 = /** @type {any} */ (g1.store.song.placements.f96);
    const placed = !!f3 && f3.startFine === 8;
    g1.store.undo();
    await settle(loop, everyone);
    const back = [host, g1, g2, g3].every((p) => hashSong(p.store.song) === before);
    return same && got && moved && placed && back || JSON.stringify({ same, got, moved, placed, back, f, f2, f3 });
  });

  await check('a pattern length set by hand travels (format 18, item 126): a friend drags a pattern\'s end to 3 beats (one gesture, every step sent), a friend\'s note past the end does not make it longer, the friend\'s undo goes back to Auto on every PC', async () => {
    const pid = host.store.song.patternOrder[0];
    if (!pid) return 'no pattern in the song';
    const was = host.store.song.patterns[pid].lengthSteps;
    const tid = Object.keys(host.store.song.patterns[pid].parts)[0] || host.store.song.trackOrder[0];
    /** @param {number|null} v */
    const len = (v) => ({ op: 'batch', edits: [{ op: 'patternSet', patternId: pid, key: 'fixedSteps', value: v }, { op: 'patternFit', patternId: pid }] });
    ok(g1.store.request(len(20), { gesture: 'g126' }), 'g1 20');
    ok(g1.store.request(len(16), { gesture: 'g126' }), 'g1 16');
    ok(g1.store.request(len(12), { gesture: 'g126' }), 'g1 12');
    await settle(loop, everyone);
    ok(g2.store.request({ op: 'batch', edits: [{ op: 'noteAdd', patternId: pid, trackId: tid, note: { id: 'n126', start: 600, length: 24, pitch: 60 } }, { op: 'patternFit', patternId: pid }] }), 'g2 note');
    await settle(loop, everyone);
    const h = hashSong(host.store.song);
    const same = [g1, g2, g3].every((p) => hashSong(p.store.song) === h);
    const p3 = g3.store.song.patterns[pid];
    const set = p3.fixedSteps === 12 && p3.lengthSteps === 12;
    g2.store.undo();
    await settle(loop, everyone);
    g1.store.undo();
    await settle(loop, everyone);
    const back = [host, g1, g2, g3].every((p) => p.store.song.patterns[pid].fixedSteps === null && p.store.song.patterns[pid].lengthSteps === was);
    const sameEnd = [g1, g2, g3].every((p) => hashSong(p.store.song) === hashSong(host.store.song));
    return same && set && back && sameEnd || JSON.stringify({ same, set, back, sameEnd, was, now: { f: p3.fixedSteps, l: p3.lengthSteps } });
  });

  await check('lane mute travels (format 14): a friend mutes a playlist lane, another mutes and unmutes one, the host mutes one; every PC ends the same; undo is each player\'s own and comes back to every PC', async () => {
    const start = JSON.stringify(host.store.song.lanes);
    ok(g1.store.request({ op: 'laneSet', lane: 1, key: 'muted', value: true }), 'g1 mute');
    ok(g2.store.request({ op: 'laneSet', lane: 2, key: 'muted', value: true }), 'g2 mute');
    ok(g2.store.request({ op: 'laneSet', lane: 2, key: 'muted', value: false }), 'g2 unmute');
    ok(host.store.request({ op: 'laneSet', lane: 0, key: 'muted', value: true }), 'host mute');
    await settle(loop, everyone);
    const h = hashSong(host.store.song);
    const same = [g1, g2, g3].every((p) => hashSong(p.store.song) === h);
    const lanes = JSON.stringify(g3.store.song.lanes);
    const want = '{"0":{"muted":true},"1":{"muted":true}}';
    g1.store.undo();
    await settle(loop, everyone);
    const afterUndo = JSON.stringify(g2.store.song.lanes);
    host.store.undo();
    await settle(loop, everyone);
    const back = [host, g1, g2, g3].every((p) => JSON.stringify(p.store.song.lanes) === start);
    const sameEnd = [g1, g2, g3].every((p) => hashSong(p.store.song) === hashSong(host.store.song));
    return same && lanes === want && afterUndo === '{"0":{"muted":true}}' && back && sameEnd || JSON.stringify({ same, lanes, afterUndo, back, sameEnd, start });
  });

  await check('block mute, lane names and colours, and a lane inserted travel (format 15): a friend puts a block in, another mutes it, the host names and colours a lane, a friend inserts a lane above it (one batch); every PC ends the same; undo is each player\'s own and comes back to every PC', async () => {
    let pid = host.store.song.patternOrder[0];
    if (!pid) {
      ok(host.store.request({ op: 'patternAdd', pattern: { id: 'pmute', name: 'Mute me', lengthSteps: 16 } }), 'pattern');
      await settle(loop, everyone);
      pid = 'pmute';
    }
    const start = hashSong(host.store.song);
    ok(g1.store.request({ op: 'placeAdd', placement: { id: 'bm1', patternId: pid, lane: 4, startStep: 512 } }), 'g1 block');
    await settle(loop, everyone);
    ok(g2.store.request({ op: 'placeSet', placementId: 'bm1', changes: { muted: true } }), 'g2 mute');
    ok(host.store.request({ op: 'laneSet', lane: 4, key: 'name', value: 'Hats' }), 'host name');
    ok(host.store.request({ op: 'laneSet', lane: 4, key: 'color', value: 6 }), 'host colour');
    await settle(loop, everyone);
    const mid = [host, g1, g2, g3].every((p) => p.store.song.placements.bm1 && p.store.song.placements.bm1.muted === true && JSON.stringify(p.store.song.lanes[4]) === '{"name":"Hats","color":6}');
    // A lane inserted above lane 4, the way the playlist does it: every block from lane 4 down and
    // every lane's own data move down one, in one batch.
    /** @type {any[]} */
    const edits = [];
    for (const [id, p] of Object.entries(g3.store.song.placements)) if (/** @type {any} */ (p).lane >= 4 && /** @type {any} */ (p).lane < 31) edits.push({ op: 'placeSet', placementId: id, changes: { lane: /** @type {any} */ (p).lane + 1 } });
    edits.push({ op: 'laneSet', lane: 4, key: 'name', value: '' }, { op: 'laneSet', lane: 4, key: 'color', value: -1 }, { op: 'laneSet', lane: 5, key: 'name', value: 'Hats' }, { op: 'laneSet', lane: 5, key: 'color', value: 6 });
    ok(g3.store.request({ op: 'batch', edits }), 'g3 insert');
    await settle(loop, everyone);
    const h = hashSong(host.store.song);
    const same = [g1, g2, g3].every((p) => hashSong(p.store.song) === h);
    const moved = g1.store.song.placements.bm1.lane === 5 && JSON.stringify(g2.store.song.lanes[5]) === '{"name":"Hats","color":6}' && !g2.store.song.lanes[4];
    g2.store.undo();
    await settle(loop, everyone);
    const unmuted = [host, g1, g2, g3].every((p) => p.store.song.placements.bm1.muted === false);
    // One after the other (undos of edits on the same lane, sent at once, would land in any order).
    g3.store.undo();
    await settle(loop, everyone);
    host.store.undo();
    host.store.undo();
    await settle(loop, everyone);
    g1.store.undo();
    await settle(loop, everyone);
    const back = [host, g1, g2, g3].every((p) => hashSong(p.store.song) === start);
    return mid && same && moved && unmuted && back || JSON.stringify({ mid, same, moved, unmuted, back });
  });

  await check('drawn curves travel (format 13): a friend drags a synth\'s velocity curve (every step thinned like an LFO shape), another draws its note curve and routes "Velocity (curve)"; every PC ends the same, undo is the friend\'s own', async () => {
    const syn = host.store.song.trackOrder.find((t) => host.store.song.tracks[t].kind === 'synth');
    if (!syn) return 'no synth in the room\'s song';
    const start = JSON.stringify(host.store.song.tracks[syn].curves);
    for (let v = 0; v < 6; v++) {
      ok(g1.store.request({ op: 'curveSet', trackId: syn, index: 0, shape: { points: [{ x: 0, y: 0, curve: 0.1 * v }, { x: 0.5, y: 0.2 + v / 20, curve: 0 }, { x: 1, y: 1, curve: 0 }] } }, { gesture: 'g1-curve' }), 'vel ' + v);
    }
    ok(g2.store.request({ op: 'curveSet', trackId: syn, index: 1, shape: { points: [{ x: 0, y: 1, curve: 0 }, { x: 1, y: 0, curve: -0.5 }] } }), 'note');
    ok(g2.store.request({ op: 'modAdd', trackId: syn, mod: { id: 'g2-velc', source: 'velc', target: 'filter1.cutoff', amount: 0.3 } }), 'route');
    await settle(loop, everyone);
    const h = hashSong(host.store.song);
    const same = [g1, g2, g3].every((p) => hashSong(p.store.song) === h);
    const c = host.store.song.tracks[syn].curves;
    const dragged = c[0].points.length === 3 && Math.abs(c[0].points[1].y - 0.45) < 1e-9 && Math.abs(c[0].points[0].curve - 0.5) < 1e-9;
    const drawn = c[1].points.length === 2 && c[1].points[0].y === 1;
    const routed = host.store.song.tracks[syn].mods.some((/** @type {any} */ m) => m.source === 'velc');
    g1.store.undo();
    await settle(loop, everyone);
    const backVel = JSON.stringify(host.store.song.tracks[syn].curves[0]) === JSON.stringify(JSON.parse(start)[0]);
    const keptNote = host.store.song.tracks[syn].curves[1].points[0].y === 1;
    g2.store.undo();
    g2.store.undo();
    await settle(loop, everyone);
    const back = JSON.stringify(host.store.song.tracks[syn].curves) === start && !host.store.song.tracks[syn].mods.some((/** @type {any} */ m) => m.source === 'velc');
    const sameEnd = [g1, g2, g3].every((p) => hashSong(p.store.song) === hashSong(host.store.song));
    return same && dragged && drawn && routed && backVel && keptNote && back && sameEnd || JSON.stringify({ same, dragged, drawn, routed, backVel, keptNote, back, sameEnd });
  });

  await check('batch 5a: a route\'s switch travels: one friend adds a route, another switches it off (its depth kept) while the first turns its depth; every PC ends the same; undo is each friend\'s own', async () => {
    const syn = host.store.song.trackOrder.find((t) => host.store.song.tracks[t].kind === 'synth');
    if (!syn) return 'no synth in the room\'s song';
    const mods0 = host.store.song.tracks[syn].mods;
    if (!g1.store.request({ op: 'modAdd', trackId: syn, mod: { id: 'g1-sw', source: 'lfo2', target: 'osc1.level', amount: 0.3 } })) {
      return 'the route was refused: ' + mods0.length + ' routes on the synth, ids ' + mods0.map((/** @type {any} */ x) => x.id).join(',').slice(0, 200);
    }
    await settle(loop, everyone);
    ok(g2.store.request({ op: 'modSet', trackId: syn, modId: 'g1-sw', key: 'on', value: false }), 'off');
    ok(g1.store.request({ op: 'modSet', trackId: syn, modId: 'g1-sw', key: 'amount', value: 0.6 }), 'depth');
    await settle(loop, everyone);
    const m = () => host.store.song.tracks[syn].mods.find((/** @type {any} */ x) => x.id === 'g1-sw');
    const h = hashSong(host.store.song);
    const same = [g1, g2, g3].every((p) => hashSong(p.store.song) === h);
    const offKept = !!m() && m().on === false && m().amount === 0.6;
    g2.store.undo();
    await settle(loop, everyone);
    const onAgain = !!m() && m().on === true && m().amount === 0.6;
    g1.store.undo();
    g1.store.undo();
    await settle(loop, everyone);
    const gone = !m();
    const sameEnd = [g1, g2, g3].every((p) => hashSong(p.store.song) === hashSong(host.store.song));
    return same && offKept && onAgain && gone && sameEnd || JSON.stringify({ same, offKept, onAgain, gone, sameEnd, m: m() });
  });

  await check('arp edits travel: a friend switches an instrument\'s arp on and drags its gate, another picks a chord; every PC ends the same, undo is the friend\'s own', async () => {
    const syn = host.store.song.trackOrder.find((t) => host.store.song.tracks[t].kind === 'synth');
    if (!syn) return 'no synth in the room\'s song';
    ok(g1.store.request({ op: 'arpSet', trackId: syn, key: 'mode', value: 3 }), 'mode');
    const local = g1.store.song.tracks[syn].arp.mode;
    for (let v = 0; v < 8; v++) ok(g1.store.request({ op: 'arpSet', trackId: syn, key: 'gate', value: 0.2 + v / 10 }, { gesture: 'g1-gate' }), 'gate ' + v);
    ok(g2.store.request({ op: 'arpSet', trackId: syn, key: 'chord', value: 2 }), 'chord');
    await settle(loop, everyone);
    const h = hashSong(host.store.song);
    const same = [g1, g2, g3].every((p) => hashSong(p.store.song) === h);
    const a = Object.assign({}, host.store.song.tracks[syn].arp);
    g1.store.undo();
    await settle(loop, everyone);
    const after = Object.assign({}, host.store.song.tracks[syn].arp);
    const sameAfter = [g1, g2, g3].every((p) => hashSong(p.store.song) === hashSong(host.store.song));
    // Put it back to Off for the checks after this one.
    g1.store.undo();
    g2.store.undo();
    await settle(loop, everyone);
    const off = Object.assign({}, host.store.song.tracks[syn].arp);
    return local === 3 && same && a.mode === 3 && Math.abs(a.gate - 0.9) < 1e-9 && a.chord === 2 && sameAfter && Math.abs(after.gate - 0.5) < 1e-9 && after.mode === 3 && after.chord === 2 && off.mode === 0 && off.chord === 0
      || JSON.stringify({ local, syn, same, a, after, off });
  });

  await check('sampler edits travel: a friend adds a sampler and gives it a sound, another turns its knob, a third gives a kit pad a sound; only names travel, every PC ends the same', async () => {
    const id = g1.store.newId();
    const kit = host.store.song.trackOrder.find((t) => host.store.song.tracks[t].kind === 'drums');
    ok(g1.store.request({ op: 'trackAdd', track: createTrack(netDefs, 'sampler', id, 'Net sampler', 5) }), 'add');
    ok(g1.store.request({ op: 'trackSet', trackId: id, key: 'sound', value: { kind: 'builtin', id: 'thud' } }), 'sound');
    await settle(loop, everyone);
    for (let v = 0; v < 10; v++) ok(g2.store.request({ op: 'paramSet', trackId: id, param: 'play.start', value: v / 20 }, { gesture: 'g2-start' }), 'knob ' + v);
    ok(g3.store.request({ op: 'padSound', trackId: /** @type {string} */ (kit), pad: 'snare', sound: { kind: 'builtin', id: 'tone' } }), 'pad');
    await settle(loop, everyone);
    const h = hashSong(host.store.song);
    const all = [g1, g2, g3].every((p) => hashSong(p.store.song) === h);
    const t = host.store.song.tracks[id];
    const tidy = !!t && !!t.sound && t.sound.id === 'thud' && t.params['play.start'] === 0.45 && host.store.song.tracks[/** @type {string} */ (kit)].padSounds.snare.id === 'tone';
    // Take the sampler away again, so the checks after this one see the room they expect.
    ok(g1.store.request({ op: 'trackRemove', trackId: id }), 'remove');
    ok(g3.store.request({ op: 'padSound', trackId: /** @type {string} */ (kit), pad: 'snare', sound: null }), 'pad back');
    await settle(loop, everyone);
    return all && tidy || 'all the same: ' + all + ', sampler: ' + JSON.stringify(t && t.sound);
  });

  await check('mixer edits travel: a friend routes an instrument, sets a mixer track, fills, moves and turns slots; every PC ends with the same mixer', async () => {
    const mt = g1.store.song.mixer.length - 1;
    const id = g1.store.newId();
    const t0 = g1.store.song.trackOrder[0];
    ok(g1.store.request({ op: 'trackSet', trackId: t0, key: 'mixer', value: mt }), 'route');
    ok(g1.store.request({ op: 'mixSet', mixer: mt, key: 'name', value: 'Net bus' }), 'name');
    ok(g1.store.request({ op: 'mixFxPut', mixer: mt, slot: 0, effect: { id, type: 'delay', on: true, mix: 0.5, params: {}, link: '' } }), 'put');
    ok(g2.store.request({ op: 'mixSet', mixer: 0, key: 'volume', value: 0.9 }), 'master');
    ok(g1.store.request({ op: 'mixFxMove', mixer: mt, from: 0, to: 4, fxId: id }), 'move');
    await settle(loop, everyone);
    // A third friend turns a knob of the effect in its new slot (a drag: thinned on the way).
    for (let v = 0; v < 20; v++) ok(g3.store.request({ op: 'mixFxParam', fxId: id, param: 'time', value: 100 + v * 50 }, { gesture: 'g3-time' }), 'knob ' + v);
    await settle(loop, everyone);
    const h = hashSong(host.store.song);
    const all = [g1, g2, g3].every((p) => hashSong(p.store.song) === h);
    const m = host.store.song.mixer[mt];
    return all && host.store.song.tracks[t0].mixer === mt && m.name === 'Net bus' && m.slots[4] !== null && m.slots[4].id === id && m.slots[0] === null &&
      host.store.song.mixer[0].volume === 0.9 && m.slots[4].params.time === 1050 || 'all the same: ' + all + ', slot 4: ' + JSON.stringify(m.slots[4]).slice(0, 80);
  });

  await check('mixer routes travel: a friend routes mixer track 1 into 2 as well, another turns that route\'s amount (a drag), a third sends 3 into 2 only, the host takes 4 out of the master; every PC ends the same', async () => {
    ok(g1.store.request({ op: 'mixRouteSet', mixer: 1, to: 2 }), 'route');
    await settle(loop, everyone);
    for (let v = 0; v < 15; v++) ok(g2.store.request({ op: 'mixRouteSet', mixer: 1, to: 2, amount: (20 - v) / 40 }, { gesture: 'g2-route' }), 'amount ' + v);
    ok(g3.store.request({ op: 'mixRouteOnly', mixer: 3, to: 2 }), 'only');
    ok(host.store.request({ op: 'mixRouteRemove', mixer: 4, to: 0 }), 'remove');
    await settle(loop, everyone);
    const h = hashSong(host.store.song);
    const all = [g1, g2, g3].every((p) => hashSong(p.store.song) === h && p.mirrorErrors.length === 0);
    const m = host.store.song.mixer;
    return all && JSON.stringify(m[1].routes) === '[{"to":0,"amount":1},{"to":2,"amount":0.15}]' && JSON.stringify(m[3].routes) === '[{"to":2,"amount":1}]' &&
      JSON.stringify(m[4].routes) === '[]' || 'all the same: ' + all + ', routes ' + JSON.stringify(m.slice(1, 5).map((x) => x.routes));
  });

  await check('the pan law and a note\'s pan, release and slide travel: a friend switches the song to the old law, another adds a note with all three, a third draws its pan (a drag); every PC ends the same', async () => {
    ok(g1.store.request({ op: 'songSet', key: 'panLaw', value: 'old' }), 'law');
    ok(g2.store.request({ op: 'noteAdd', patternId: 'P1', trackId: 'T1', note: { id: 'N58', start: 48, length: 24, pitch: 64, vel: 0.7, pan: 0.3, release: 2, slide: 90 } }), 'note');
    await settle(loop, everyone);
    for (let v = 0; v < 12; v++) ok(g3.store.request({ op: 'noteSet', patternId: 'P1', trackId: 'T1', noteId: 'N58', changes: { pan: -v / 12 } }, { gesture: 'g3-pan' }), 'pan ' + v);
    ok(host.store.request({ op: 'noteSet', patternId: 'P1', trackId: 'T1', noteId: 'N0', changes: { release: 0.5, slide: 30 } }), 'host');
    await settle(loop, everyone);
    const h = hashSong(host.store.song);
    const all = [g1, g2, g3].every((p) => hashSong(p.store.song) === h && p.mirrorErrors.length === 0);
    const notes = host.store.song.patterns.P1.parts.T1.notes;
    const n = notes.N58, n0 = notes.N0;
    return all && host.store.song.panLaw === 'old' && n.pan === -11 / 12 && n.release === 2 && n.slide === 90 && n0.release === 0.5 && n0.slide === 30 && n0.pan === 0 ||
      'all the same: ' + all + ', law ' + host.store.song.panLaw + ', ' + JSON.stringify(n) + ' ' + JSON.stringify(n0);
  });

  await check('automation travels: a friend makes a clip on an instrument\'s cutoff with its block, another adds a point and drags it (every step sent), a third bends a stretch, the host places the clip again and makes a clip on the master fader; every PC ends the same', async () => {
    const target = { kind: 'param', id: 'T1', sub: '', param: 'filter1.cutoff' };
    ok(g1.store.request({ op: 'batch', edits: [
      { op: 'autoAdd', auto: { id: 'AU1', name: 'Cutoff', lengthSteps: 16, target, points: { ap1: { id: 'ap1', tick: 0, value: 0.2 }, ap2: { id: 'ap2', tick: 384, value: 0.8 } } } },
      { op: 'placeAdd', placement: { id: 'AB1', patternId: 'AU1', lane: 5, startStep: 0, lengthSteps: 32 } },
    ] }), 'clip');
    await settle(loop, everyone);
    ok(g2.store.request({ op: 'autoPointAdd', autoId: 'AU1', point: { id: 'ap3', tick: 96, value: 0.5 } }, { gesture: 'g2-pt' }), 'point');
    for (let v = 0; v < 10; v++) ok(g2.store.request({ op: 'autoPointSet', autoId: 'AU1', pointId: 'ap3', changes: { tick: 96 + v * 12, value: 0.5 + v / 40 } }, { gesture: 'g2-pt' }), 'drag ' + v);
    ok(g3.store.request({ op: 'autoPointSet', autoId: 'AU1', pointId: 'ap1', changes: { tension: 0.6 } }), 'bend');
    ok(host.store.request({ op: 'placeAdd', placement: { id: 'AB2', patternId: 'AU1', lane: 5, startStep: 48, lengthSteps: 16 } }), 'again');
    ok(host.store.request({ op: 'autoAdd', auto: { id: 'AU2', lengthSteps: 8, target: { kind: 'mix', id: '0', sub: '', param: 'volume' }, points: { m1: { id: 'm1', tick: 0, value: 0.9 } } } }), 'master');
    await settle(loop, everyone);
    const h = hashSong(host.store.song);
    const all = [g1, g2, g3].every((p) => hashSong(p.store.song) === h && p.mirrorErrors.length === 0);
    const a = host.store.song.autos.AU1;
    return all && !!a && a.points.ap3.tick === 204 && a.points.ap3.value === 0.725 && a.points.ap1.tension === 0.6 && host.store.song.placements.AB2.patternId === 'AU1' &&
      !!host.store.song.autos.AU2 || 'all the same: ' + all + ', ' + JSON.stringify(a);
  });

  await check('two friends at once close a loop (5 into 6 and 6 into 5, each fine alone): the host takes the first it gets, refuses the other; every PC ends the same', async () => {
    const before = [g1, g2].map((p) => p.store.pendingCount());
    // Both ask in the same moment, before either has heard of the other's.
    ok(g1.store.request({ op: 'mixRouteSet', mixer: 5, to: 6 }), 'g1 ask');
    ok(g2.store.request({ op: 'mixRouteSet', mixer: 6, to: 5 }), 'g2 ask');
    ok(g1.store.song.mixer[5].routes.length === 2 && g2.store.song.mixer[6].routes.length === 2, 'each sees its own at once');
    await settle(loop, everyone);
    const h = hashSong(host.store.song);
    const all = [g1, g2, g3].every((p) => hashSong(p.store.song) === h && p.mirrorErrors.length === 0);
    const m = host.store.song.mixer;
    const five = m[5].routes.some((r) => r.to === 6);
    const six = m[6].routes.some((r) => r.to === 5);
    const pending = [g1, g2].map((p) => p.store.pendingCount());
    // Take the one that won away again, so the later checks see the room they expect.
    if (five) ok(g1.store.request({ op: 'mixRouteRemove', mixer: 5, to: 6 }), 'tidy');
    if (six) ok(g2.store.request({ op: 'mixRouteRemove', mixer: 6, to: 5 }), 'tidy');
    await settle(loop, everyone);
    return all && five !== six && pending.join() === before.join() && allEqual(host, everyone) === true ||
      'all the same: ' + all + ', 5 into 6: ' + five + ', 6 into 5: ' + six + ', waiting ' + pending.join();
  });

  await check('the same with a longer loop and four players at once (7 into 8, 8 into 9, 9 into 7, and the host 9 into 8): every PC ends the same and without a loop', async () => {
    ok(g1.store.request({ op: 'mixRouteSet', mixer: 7, to: 8 }), 'a');
    ok(g2.store.request({ op: 'mixRouteSet', mixer: 8, to: 9 }), 'b');
    ok(g3.store.request({ op: 'mixRouteSet', mixer: 9, to: 7 }), 'c');
    ok(host.store.request({ op: 'mixRouteSet', mixer: 9, to: 8, amount: 0.5 }), 'd');
    await settle(loop, everyone);
    const eq = allEqual(host, everyone);
    const s = host.store.song;
    const loopLeft = [7, 8, 9].some((k) => routeReaches(s, k, k));
    const made = [[7, 8], [8, 9], [9, 7], [9, 8]].filter(([a, b]) => s.mixer[a].routes.some((r) => r.to === b)).map((x) => x.join('>'));
    // Back to every track into the master only.
    for (const k of [7, 8, 9]) ok(host.store.request({ op: 'mixRouteOnly', mixer: k, to: 0, amount: 1 }), 'tidy ' + k);
    await settle(loop, everyone);
    return eq === true && !loopLeft && made.length >= 2 && allEqual(host, everyone) === true || 'equal: ' + eq + ', routes made: ' + made.join(' ');
  });

  // ---- bursts with all four
  // Everyone writes into the SAME pattern (P1): the host and g2 for T1, g1 for T3, g3 for the drums.
  /** @type {Object<string, {trackId: string, pitch: () => number}>} */
  const seat = {
    h: { trackId: 'T1', pitch: () => 40 + Math.floor(rnd() * 40) },
    g1: { trackId: 'T3', pitch: () => 40 + Math.floor(rnd() * 40) },
    g2: { trackId: 'T1', pitch: () => 40 + Math.floor(rnd() * 40) },
    g3: { trackId: 'T2', pitch: () => 36 + Math.floor(rnd() * 2) },
  };
  /**
   * How many notes a pattern holds, every instrument together.
   * @param {any} song
   * @param {string} patternId
   * @returns {number}
   */
  const notesIn = (song, patternId) => {
    let n = 0;
    const p = song.patterns[patternId];
    for (const id of Object.keys(p ? p.parts : {})) n += Object.keys(p.parts[id].notes).length;
    return n;
  };
  await check('burst: all four add different notes to the same pattern at once, for three instruments (40 notes)', async () => {
    for (const p of everyone) p.flashes.length = 0;
    for (const p of everyone) p.transport.resetTraffic();
    const t0 = Date.now();
    await Promise.all(everyone.map((p) => spread(rnd, 10, 400, () => {
      const s = seat[p.label];
      p.store.request({ op: 'noteAdd', patternId: 'P1', trackId: s.trackId, note: { id: p.store.newId(), start: Math.floor(rnd() * 380), length: 12, pitch: s.pitch() } });
    })));
    await settle(loop, everyone);
    traffic.push(sumTraffic(everyone, Date.now() - t0, 'different notes, 4 players, 10 notes each'));
    const eq = allEqual(host, everyone);
    if (eq !== true) return eq;
    const parts = host.store.song.patterns.P1.parts;
    const n = notesIn(host.store.song, 'P1');
    // 40 new ones, plus N0 of the room's start and N58 of the song format 9 check above.
    if (n !== 42) return 'notes in P1: ' + n;
    return Object.keys(parts.T1.notes).length === 22 && Object.keys(parts.T2.notes).length === 10 && Object.keys(parts.T3.notes).length === 10
      || 'per instrument: ' + Object.keys(parts).map((id) => id + ' ' + Object.keys(parts[id].notes).length).join(', ');
  });

  await check('note flash: each player saw the 30 notes of the others, none of its own', () => {
    for (const p of everyone) {
      const me = p.room.status().me;
      if (p.flashes.length !== 30) return p.label + ' flashes ' + p.flashes.length;
      if (p.flashes.some((f) => f.from === me)) return p.label + ' flashed its own note';
    }
    return true;
  });

  await check('burst: all four change the same note at once; the host\'s last one wins everywhere', async () => {
    await Promise.all(everyone.map((p) => spread(rnd, 8, 300, () => {
      p.store.request({ op: 'noteSet', patternId: 'P1', trackId: 'T1', noteId: 'N0', changes: { pitch: 30 + Math.floor(rnd() * 60), start: Math.floor(rnd() * 100) } });
    })));
    await settle(loop, everyone);
    const eq = allEqual(host, everyone);
    if (eq !== true) return eq;
    const log = host.room.debug.log().entries.filter((e) => e.kind === 'edit' && e.edit.op === 'noteSet');
    const last = log[log.length - 1].edit.changes.pitch;
    return g3.store.song.patterns.P1.parts.T1.notes.N0.pitch === last || 'final pitch is not the last in the host order';
  });

  await check('burst: all four drag the same knob (gestures); one value everywhere, the host\'s last', async () => {
    for (const p of everyone) p.transport.resetTraffic();
    const t0 = Date.now();
    await Promise.all(everyone.map((p, k) => spread(rnd, 40, 600, (i) => {
      p.store.request({ op: 'paramSet', trackId: 'T1', param: 'filter1.cutoff', value: 100 + k * 1000 + i * 10 }, { gesture: 'drag-' + p.label });
    })));
    await settle(loop, everyone);
    const ms = Date.now() - t0;
    const eq = allEqual(host, everyone);
    if (eq !== true) return eq;
    traffic.push(sumTraffic(everyone, ms, 'same knob, 4 players, 40 values each'));
    const log = host.room.debug.log().entries.filter((e) => e.kind === 'edit' && e.edit.op === 'paramSet' && e.edit.param === 'filter1.cutoff');
    return host.store.song.tracks.T1.params['filter1.cutoff'] === log[log.length - 1].edit.value || 'final value';
  });

  await check('no friend needed the whole song again during the two bursts (hash checks all matched)', () => {
    for (const t of traffic) {
      const by = /** @type {any} */ (t).byType;
      if (by.needSong || by.song) return t.what + ': ' + (by.needSong ? by.needSong.count : 0) + ' resyncs';
      if (!by.check) return t.what + ': no hash check was sent';
    }
    return true;
  });

  await check('the capped knob stream: a 1 second drag of 100 values sends about 25 and ends on the last value', async () => {
    g1.transport.resetTraffic();
    for (let i = 0; i < 100; i++) {
      g1.store.request({ op: 'paramSet', trackId: 'T3', param: 'osc1.level', value: i / 100 }, { gesture: 'g1-level' });
      await sleep(10);
    }
    g1.store.request({ op: 'paramSet', trackId: 'T3', param: 'osc1.level', value: 0.995 }, { gesture: 'g1-level' });
    await settle(loop, everyone);
    const sent = (g1.transport.traffic().sentByType.edit || { count: 0 }).count;
    extra.push({ name: 'knob drag messages sent', count: sent });
    const eq = allEqual(host, everyone);
    if (eq !== true) return eq;
    if (sent > 40 || sent < 10) return 'sent ' + sent + ' edit messages for 101 values';
    return everyone.every((p) => p.store.song.tracks.T3.params['osc1.level'] === 0.995) || 'last value missing';
  });

  await check('burst: a friend removes a pattern while the three others write notes into it (their late notes are refused, nothing is left over)', async () => {
    ok(host.store.request({ op: 'patternAdd', pattern: { id: 'PX', name: 'Doomed', lengthSteps: 16 } }), 'add');
    ok(host.store.request({ op: 'placeAdd', placement: { id: 'LX', patternId: 'PX', lane: 2, startStep: 16 } }), 'place');
    await settle(loop, everyone);
    await Promise.all([
      sleep(150).then(() => { g2.store.request({ op: 'patternRemove', patternId: 'PX' }); }),
      ...[host, g1, g3].map((p) => spread(rnd, 12, 400, () => {
        const s = seat[p.label];
        if (p.store.song.patterns.PX) p.store.request({ op: 'noteAdd', patternId: 'PX', trackId: s.trackId, note: { id: p.store.newId(), start: Math.floor(rnd() * 380), length: 12, pitch: s.pitch() } });
      })),
    ]);
    await settle(loop, everyone);
    const eq = allEqual(host, everyone);
    if (eq !== true) return eq;
    const s = host.store.song;
    return !s.patterns.PX && !s.patternOrder.includes('PX') && !s.placements.LX || 'the pattern or its block is still there';
  });

  await check('...and the friend who removed it undoes: the pattern is back for everyone with the notes that reached the host before it went, and its block', async () => {
    ok(g2.store.undo(), 'undo');
    await settle(loop, everyone);
    const eq = allEqual(host, everyone);
    if (eq !== true) return eq;
    const s = g3.store.song;
    if (!s.patterns.PX || !s.placements.LX || s.placements.LX.lane !== 2) return 'pattern or block not back';
    ok(g2.store.request({ op: 'patternRemove', patternId: 'PX' }), 'tidy up');
    await settle(loop, everyone);
    return allEqual(host, everyone);
  });

  await check('burst: all four change the pattern list at once (add empty, duplicate, move, rename, recolour, resize) and move blocks between lanes', async () => {
    await Promise.all(everyone.map((p, k) => spread(rnd, 8, 400, (i) => {
      const order = p.store.song.patternOrder;
      const pick = order[Math.floor(rnd() * order.length)];
      const edits = [
        { op: 'patternAdd', pattern: { id: p.store.newId() } },
        { op: 'patternDup', patternId: 'P1', newId: p.store.newId() },
        { op: 'patternMove', patternId: pick, index: Math.floor(rnd() * order.length) },
        { op: 'patternSet', patternId: pick, key: 'name', value: p.label + ' ' + i },
        { op: 'patternSet', patternId: 'P2', key: 'color', value: (k + i) % 12 },
        { op: 'patternSet', patternId: 'P2', key: 'lengthSteps', value: 16 * (1 + (i % 4)) },
        { op: 'placeAdd', placement: { id: p.store.newId(), patternId: pick, lane: k, startStep: 16 * i } },
        { op: 'placeSet', placementId: 'L0', changes: { lane: (k + i) % 4 } },
      ];
      p.store.request(edits[(i + k) % edits.length]);
    })));
    await settle(loop, everyone);
    const eq = allEqual(host, everyone);
    if (eq !== true) return eq;
    const s = host.store.song;
    if (s.patternOrder.length !== Object.keys(s.patterns).length || new Set(s.patternOrder).size !== s.patternOrder.length) return 'the pattern list and the patterns differ';
    return s.patternOrder.length > 3 || 'no pattern was added';
  });

  await check('burst: the host removes an instrument while two friends edit it (their late edits are refused; its part is gone from every pattern, the patterns stay)', async () => {
    await Promise.all([
      spread(rnd, 1, 1, () => {}).then(() => sleep(150)).then(() => { host.store.request({ op: 'trackRemove', trackId: 'T3' }); }),
      spread(rnd, 20, 400, () => {
        if (g1.store.song.tracks.T3) g1.store.request({ op: 'noteAdd', patternId: 'P3', trackId: 'T3', note: { id: g1.store.newId(), start: Math.floor(rnd() * 700), length: 24, pitch: 60 } });
      }),
      spread(rnd, 20, 400, (i) => {
        if (g2.store.song.tracks.T3) g2.store.request({ op: 'paramSet', trackId: 'T3', param: 'amp.attack', value: i * 20 }, { gesture: 'g2-attack' });
      }),
      spread(rnd, 10, 400, () => { g3.store.request({ op: 'noteAdd', patternId: 'P2', trackId: 'T2', note: { id: g3.store.newId(), start: Math.floor(rnd() * 380), length: 6, pitch: 36 } }); }),
    ]);
    await settle(loop, everyone);
    const eq = allEqual(host, everyone);
    if (eq !== true) return eq;
    const s = g1.store.song;
    if (s.tracks.T3) return 'the instrument is still there';
    if (!s.patterns.P3 || !s.patterns.P1) return 'a pattern went with the instrument';
    return !Object.keys(s.patterns).some((id) => s.patterns[id].parts.T3) || 'a part of the removed instrument is left in a pattern';
  });

  await check('burst with undo and redo in it', async () => {
    await Promise.all([
      spread(rnd, 15, 500, (i) => {
        if (i % 3 === 2) g3.store.undo();
        else if (i % 5 === 4) g3.store.redo();
        else g3.store.request({ op: 'noteAdd', patternId: 'P1', trackId: 'T1', note: { id: g3.store.newId(), start: i * 10, length: 6, pitch: 50 } });
      }),
      spread(rnd, 15, 500, (i) => { g1.store.request({ op: 'trackSet', trackId: 'T1', key: 'volume', value: i / 15 }, { gesture: 'vol' }); }),
      spread(rnd, 10, 500, (i) => { if (i % 2) g2.store.undo(); else g2.store.request({ op: 'songSet', key: 'bpm', value: 100 + i }); }),
      spread(rnd, 10, 500, (i) => { host.store.request({ op: 'noteAdd', patternId: 'P2', trackId: 'T2', note: { id: host.store.newId(), start: i * 12, length: 6, pitch: 37 } }); }),
    ]);
    await settle(loop, everyone);
    return allEqual(host, everyone);
  });

  await check('session ops from all four arrive in one order everywhere', async () => {
    for (const p of everyone) p.opsHeard.length = 0;
    await Promise.all(everyone.map((p, k) => spread(rnd, 6, 300, (i) => {
      const ops = [
        { op: 'pick', patternId: 'P1', atStep: 16 * (i + 1) },
        { op: 'seek', step: k * 10 + i },
        { op: 'loopSet', on: i % 2 === 0, startStep: k * 4, endStep: 64 + i },
        { op: 'play', mode: i % 2 ? 'pattern' : 'song', fromStep: i },
        { op: 'pick', patternId: i % 2 ? '' : 'P2', atStep: 32 },
        { op: 'stop' },
      ];
      p.ss.request(ops[(i + k) % ops.length]);
    })));
    await settle(loop, everyone);
    const eq = allEqual(host, everyone);
    if (eq !== true) return eq;
    const want = JSON.stringify(host.opsHeard);
    if (host.opsHeard.length !== 24) return 'host heard ' + host.opsHeard.length + ' ops';
    return everyone.every((p) => JSON.stringify(p.opsHeard) === want) || 'a player heard the ops in another order';
  });

  await check('presence goes out at a capped rate, and the newest arrives', async () => {
    for (const p of everyone) p.presences.length = 0;
    for (let i = 0; i < 30; i++) { g1.room.setPresence({ trackId: 'T1', view: 'roll', x: i, y: 2 * i }); await sleep(10); }
    await sleep(300);
    await settle(loop, everyone);
    const me = g1.room.status().me;
    for (const p of [host, g2, g3]) {
      const mine = p.presences.filter((x) => x.from === me);
      if (mine.length === 0 || mine.length > 8) return p.label + ' got ' + mine.length;
      if (mine[mine.length - 1].p.x !== 29) return p.label + ' last x ' + mine[mine.length - 1].p.x;
    }
    return g1.presences.every((x) => x.from !== me) || 'g1 got its own presence back';
  });

  await check('a friend whose song went wrong asks for it again (hash check) and is put right', async () => {
    g2.store.song.bpm = 77; // a bug stand-in: changed behind everyone's back
    host.room.debug.check();
    await waitFor(() => g2.room.status().reason === 'resynced', 3000, 'resync');
    await settle(loop, everyone);
    return allEqual(host, everyone);
  });

  // ---- leaving, late joining, cuts
  await check('a friend leaving is announced to everyone', async () => {
    g3.room.leave();
    g3.transport.dispose();
    await waitFor(() => host.room.status().players.length === 3 && g1.room.status().players.length === 3, 3000, 'leave seen');
    everyone = [host, g1, g2];
    return host.room.status().reason === 'playerLeft' || host.room.status().reason;
  });

  // The late joiner's keepalives fall half way between the others' (the others were all made at the same
  // moment, so theirs go out together). That is the hardest case for settle(): with two sets of keepalives
  // a "nothing at all on its way" moment of a few polls in a row never comes.
  {
    const k = /** @type {any} */ (timing).keepaliveMs;
    await sleep((((host.beatPhase + k / 2 - performance.now()) % k) + k) % k);
  }
  const g4 = makePlayer(loop, 'g4', timing, { name: 'Dee' });
  await check('a late joiner in the middle of a burst ends up equal (new id g4, a free colour)', async () => {
    const burst = Promise.all([host, g1, g2].map((p) => spread(rnd, 12, 600, () => {
      p.store.request({ op: 'noteAdd', patternId: 'P1', trackId: 'T1', note: { id: p.store.newId(), start: Math.floor(rnd() * 380), length: 12, pitch: 70 } });
      p.store.request({ op: 'paramSet', trackId: 'T1', param: 'osc1.level', value: rnd() }, { gesture: 'lvl-' + p.label });
    })));
    await sleep(200);
    await g4.room.join(code);
    await burst;
    await waitFor(() => g4.room.status().link, 3000, 'g4 in');
    everyone = [host, g1, g2, g4];
    await settle(loop, everyone);
    const eq = allEqual(host, everyone);
    if (eq !== true) return eq;
    const st = g4.room.status();
    const colors = new Set(st.players.map((p) => p.color));
    return st.me === 'g4' && colors.size === st.players.length && st.players.length === 4 || JSON.stringify(st.players);
  });

  await check('the late joiner got the song\'s pan law and the notes\' pan, release and slide with the song', () => {
    const s = g4.store.song;
    const n = s.patterns.P1 && s.patterns.P1.parts.T1 ? s.patterns.P1.parts.T1.notes.N58 : null;
    return s.panLaw === 'old' && !!n && n.pan === -11 / 12 && n.release === 2 && n.slide === 90 || JSON.stringify({ law: s.panLaw, n });
  });

  await check('the late joiner got the automation clips, their points and their blocks with the song', () => {
    const s = g4.store.song;
    const a = s.autos ? s.autos.AU1 : null;
    return !!a && Object.keys(a.points).length === 3 && a.points.ap3.tick === 204 && !!s.autos.AU2 && !!s.placements.AB1 && s.placements.AB2.startStep === 48 &&
      hashSong(s) === hashSong(host.store.song) || JSON.stringify(s.autos);
  });

  await check('the late joiner got the mixer routes with the song (1 into the master and 2, 3 into 2 only, 4 into nothing)', () => {
    const m = g4.store.song.mixer;
    return JSON.stringify(m[1].routes) === '[{"to":0,"amount":1},{"to":2,"amount":0.15}]' && JSON.stringify(m[3].routes) === '[{"to":2,"amount":1}]' &&
      JSON.stringify(m[4].routes) === '[]' && JSON.stringify(m[0].routes) === '[]' || JSON.stringify(m.slice(0, 5).map((x) => x.routes));
  });

  await check('a cut link: the friend keeps editing alone, comes back, gets the song again, and its edits made while away go to everyone (item 78; none lost)', async () => {
    const burst = Promise.all([
      spread(rnd, 20, 900, () => { host.store.request({ op: 'noteAdd', patternId: 'P2', trackId: 'T2', note: { id: host.store.newId(), start: Math.floor(rnd() * 380), length: 6, pitch: 37 } }); }),
      spread(rnd, 20, 900, () => { g1.store.request({ op: 'noteAdd', patternId: 'P1', trackId: 'T1', note: { id: g1.store.newId(), start: Math.floor(rnd() * 380), length: 6, pitch: 55 } }); }),
    ]);
    await sleep(150);
    loop.cut('g1');
    await waitFor(() => g1.room.status().reason === 'hostLost', 3000, 'g1 sees the loss');
    const lost = g1.room.status();
    await sleep(400);
    loop.restore('g1');
    await burst;
    await waitFor(() => g1.room.status().link && g1.room.status().reason === 'resynced', 5000, 'g1 back');
    await settle(loop, everyone);
    const eq = allEqual(host, everyone);
    if (eq !== true) return eq;
    const back = g1.room.status();
    if (lost.link || lost.phase === 'failed') return 'while lost: ' + JSON.stringify(lost);
    const mine = Object.keys(host.store.song.patterns.P1.parts.T1.notes).filter((id) => id.indexOf(g1.store.playerTag() + '-') === 0).length;
    if (mine < 20) return 'the host has ' + mine + ' of g1\'s 20 notes';
    return back.dropped === 0 && back.back > 0 || 'dropped ' + back.dropped + ', back ' + back.back;
  });

  await check('the host drops: friends keep the song, play solo, keep trying; back in when it returns', async () => {
    loop.cut('h');
    await waitFor(() => [g1, g2, g4].every((g) => g.room.status().reason === 'hostLost'), 4000, 'friends see the loss');
    const st = g2.room.status();
    const soloOk = g2.store.request({ op: 'songSet', key: 'name', value: 'solo edit' }) && g2.store.pendingCount() === 1 && g2.store.song.name === 'solo edit';
    const sessOk = g2.ss.request({ op: 'seek', step: 3 }) && g2.ss.session.fromStep === 3;
    await sleep(300);
    loop.restore('h');
    await waitFor(() => [g1, g2, g4].every((g) => g.room.status().link), 6000, 'friends back');
    await settle(loop, everyone);
    const eq = allEqual(host, everyone);
    if (eq !== true) return eq;
    if (st.phase === 'failed') return 'friend gave up';
    if (host.room.status().role !== 'host') return 'the host is no longer the host (the code was kept: nobody could take it)';
    if (host.store.song.name !== 'solo edit') return 'the edit made while away did not reach the host';
    return soloOk && sessOk || 'solo editing did not work while the host was lost';
  });

  await check('the host leaves on purpose: the first friend takes the room over on the same code, the others land back in, with the same ids and colours (item 78)', async () => {
    const before = hashSong(host.store.song);
    const list = host.room.status().players.filter((p) => !p.host);
    const colours = JSON.stringify(list.map((p) => [p.name, p.id, p.color]));
    // The first friend in the list takes over (the list's order follows who came in last).
    const first = [g1, g2, g4].find((g) => g.room.status().me === list[0].id);
    if (!first) return 'no first friend';
    const rest = [g1, g2, g4].filter((g) => g !== first);
    host.room.leave();
    await waitFor(() => first.room.status().role === 'host' && first.room.status().reason === 'tookOver', 4000, first.label + ' takes over');
    if (first.room.status().code !== code) return 'another code: ' + first.room.status().code;
    await waitFor(() => rest.every((g) => g.room.status().link), 6000, 'the others land in');
    await settle(loop, [g1, g2, g4]);
    const eq = allEqual(first, [g1, g2, g4]);
    if (eq !== true) return eq;
    if (hashSong(first.store.song) !== before) return 'the song changed';
    // Everyone but the one who took over keeps their id and colour.
    const now = JSON.stringify(first.room.status().players.filter((p) => p.id !== 'h').map((p) => [p.name, p.id, p.color]).sort());
    const want = JSON.stringify(JSON.parse(colours).filter((p) => p[1] !== list[0].id).sort());
    if (now !== want) return 'players ' + now + ' (were ' + colours + ')';
    // The room goes on: an edit by a friend reaches everyone.
    ok(rest[0].store.request({ op: 'songSet', key: 'bpm', value: 111 }), 'edit');
    await settle(loop, [g1, g2, g4]);
    return [g1, g2, g4].every((g) => g.store.song.bpm === 111) || 'the edit did not travel';
  });

  await check('any player can host the song again under a new code; ids stay unique', async () => {
    await g1.room.host();
    await waitFor(() => g1.room.status().phase === 'open', 2000, 'g1 hosting');
    const code2 = g1.room.status().code;
    g2.room.leave();
    await g2.room.join(code2);
    await waitFor(() => g2.room.status().link, 3000, 'g2 in');
    await settle(loop, [g1, g2]);
    const a = g1.store.newId();
    const b = g2.store.newId();
    const ids = new Set();
    for (const p of Object.values(g1.store.song.patterns)) for (const part of Object.values(/** @type {any} */ (p).parts)) for (const id of Object.keys(part.notes)) ids.add(id);
    if (ids.has(a) || ids.has(b) || a === b) return 'id clash: ' + a + ' ' + b;
    return allEqual(g1, [g1, g2]);
  });

  // Tidy up: leave everything, stop every keepalive.
  for (const p of [host, g1, g2, g3, g4]) { p.room.leave(); p.transport.dispose(); }

  // The checks added after the review (real data files, a big song, joining while playing, ...).
  await runMoreChecks(timing, check, extra);

  // Players' own sounds (song format 7, net protocol 7).
  await runSoundChecks(timing, check, extra);

  // Item 78: dragging together, blips, the host gone and taken over, notes said, the last pattern.
  await runItem78Checks(timing, check, extra);

  // Item 132: opening a song while in a room (net protocol 19).
  await runItem132Checks(timing, check, extra);

  return { results, traffic, extra };
}

/**
 * Add up the traffic of every player's transport.
 * @param {any[]} players
 * @param {number} ms
 * @param {string} what
 * @returns {Object}
 */
function sumTraffic(players, ms, what) {
  let count = 0;
  let bytes = 0;
  /** @type {Object<string, {count: number, bytes: number}>} */
  const byType = {};
  for (const p of players) {
    const t = p.transport.traffic();
    count += t.sent.count;
    bytes += t.sent.bytes;
    for (const k of Object.keys(t.sentByType)) {
      byType[k] = byType[k] || { count: 0, bytes: 0 };
      byType[k].count += t.sentByType[k].count;
      byType[k].bytes += t.sentByType[k].bytes;
    }
  }
  const sec = ms / 1000;
  return { what, seconds: Math.round(sec * 100) / 100, messages: count, bytes, messagesPerSec: Math.round(count / sec), bytesPerSec: Math.round(bytes / sec), byType };
}

export { clone, replayHostLog, hashValue };
