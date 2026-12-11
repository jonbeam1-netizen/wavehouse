// More net checks, added after the review: a realistic big song with the REAL data files (messages far
// over PeerJS's 16300-byte limit for one JSON message), joining while the room plays, throwing listeners,
// and a friend that gives up asking for the song when it keeps differing.

import { createLoopback } from '../../net/loopback.js';
import { buildDefs } from '../../song/defs.js';
import { createSong, createTrack, createEffect } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { hashSong, hashValue } from '../../song/hash.js';
import { makePlayer, startSong, waitFor, settle, sleep, allEqual } from './rig.js';

/**
 * The real data files, built into Defs (the same as the game loads).
 * @returns {Promise<Object>}
 */
export async function loadRealDefs() {
  /** @param {string} name */
  const get = async (name) => (await fetch(new URL('../../data/' + name + '.json', import.meta.url), { cache: 'no-store' })).json();
  return buildDefs({
    synthParams: await get('synthParams'), drumParams: await get('drumParams'), effectParams: await get('effectParams'),
    limits: await get('limits'), wavetables: await get('wavetables'), presets: await get('presets'),
    samplerParams: await get('samplerParams'), sounds: await get('sounds'), lfoShapes: await get('lfoShapes'),
  });
}

/**
 * A realistic big song on the real defs: 6 synth tracks and a drum track with full params, effects,
 * 14 patterns with about 3000 notes (each pattern holds one instrument's part here), and blocks on 7 lanes.
 * @param {any} defs
 * @param {number} [scale]  1 = about 3000 notes; 0.15 = a few hundred
 * @returns {Object}
 */
export function bigSong(defs, scale) {
  const k1 = typeof scale === 'number' ? scale : 1;
  const s = createSong(defs);
  /** @param {Object} e */
  const must = (e) => { if (applyEdit(s, e, defs) === null) throw new Error('big song edit refused: ' + JSON.stringify(e).slice(0, 100)); };
  const fxType = Object.keys(defs.effects.types)[0];
  must({ op: 'songSet', key: 'name', value: 'Big song' });
  for (let t = 0; t < 7; t++) {
    const kind = t === 6 ? 'drums' : 'synth';
    const id = 'T' + t;
    must({ op: 'trackAdd', track: createTrack(defs, kind, id, kind + ' ' + t, t) });
    if (fxType) must({ op: 'fxAdd', trackId: id, fx: createEffect(defs, fxType, 'F' + t) });
    for (let k = 0; k < 2; k++) {
      const pid = 'P' + t + '-' + k;
      /** @type {Object<string, Object>} */
      const notes = {};
      const count = Math.round((t === 6 ? 300 : 200) * k1);
      for (let n = 0; n < count; n++) {
        const id2 = pid + 'n' + n;
        notes[id2] = { id: id2, start: (n * 24) % (64 * 24), length: 12 + (n % 5) * 6, pitch: kind === 'drums' ? 36 + (n % Math.max(1, defs.drums.pads.length)) : 36 + (n * 7) % 48, vel: 0.5 + (n % 5) / 10 };
      }
      must({ op: 'patternAdd', pattern: { id: pid, name: 'Part ' + k, lengthSteps: 64, parts: { [id]: { notes } } } });
      must({ op: 'placeAdd', placement: { id: 'L' + t + '-' + k, patternId: pid, lane: t, startStep: k * 64, lengthSteps: 64 } });
    }
  }
  return s;
}

/**
 * Run the extra checks.
 * @param {Object} timing
 * @param {(name: string, fn: () => any) => Promise<void>} check
 * @param {Object[]} extra   notes for the page (sizes)
 * @returns {Promise<void>}
 */
export async function runMoreChecks(timing, check, extra) {
  const defs = await loadRealDefs();
  // The game's own message size (16000 bytes), so the pieces are as big as they really get, and the
  // loopback refuses 16300 bytes or more exactly as PeerJS does.
  const realTiming = Object.assign({}, timing, { maxMessageBytes: 16000 });
  const loop = createLoopback({ delayMs: 30, jitterMs: 30, seed: 11 });
  const song = bigSong(defs);
  const songBytes = JSON.stringify(song).length;
  extra.push({ name: 'big song (real data files)', bytes: songBytes, tracks: song.trackOrder.length,
    notes: Object.values(song.patterns).reduce((n, p) => n + Object.values(/** @type {any} */ (p).parts).reduce((m, part) => m + Object.keys(/** @type {any} */ (part).notes).length, 0), 0) });
  let pos = 77.25;
  const host = makePlayer(loop, 'bh', realTiming, { song, defs, name: 'Big host', getPosition: () => pos });
  const a = makePlayer(loop, 'ba', realTiming, { defs, name: 'A' });
  const b = makePlayer(loop, 'bb', realTiming, { defs, name: 'B' });
  const c = makePlayer(loop, 'bc', realTiming, { defs, name: 'C' });
  let all = [host, a, b];
  const noErrors = () => {
    if (loop.tooBig() > 0) return loop.tooBig() + ' messages were refused as too big';
    for (const p of [host, a, b, c]) if (p.room.status().netErrors > 0) return p.label + ' saw ' + p.room.status().netErrors + ' connection errors';
    return true;
  };

  await check('the loopback refuses one message of 16300 bytes or more exactly like PeerJS 1.5.4 (an error, nothing sent)', async () => {
    const test = createLoopback({ delayMs: 5, jitterMs: 0, seed: 1 });
    const P = test.peerClass('x');
    const p1 = new P('lb-test-1');
    const p2 = new P('lb-test-2');
    /** @type {any[]} */
    const got = [];
    /** @type {any[]} */
    const errors = [];
    p2.on('connection', (/** @type {any} */ c) => c.on('data', (/** @type {any} */ d) => got.push(d)));
    await sleep(20);
    const c = p1.connect('lb-test-2');
    c.on('error', (/** @type {any} */ e) => errors.push(e.type));
    await waitFor(() => c.open, 1000, 'open');
    c.send({ type: 'x', data: 'a'.repeat(16300) });
    c.send({ type: 'x', data: 'b'.repeat(16000) });
    await sleep(60);
    p1.destroy(); p2.destroy();
    return errors.join() === 'message-too-big' && got.length === 1 && got[0].data[0] === 'b' || JSON.stringify({ errors, got: got.length });
  });

  await check('big song (real data, ' + Math.round(songBytes / 1024) + ' KB): two friends join and get all of it', async () => {
    await host.room.host();
    await waitFor(() => host.room.status().phase === 'open', 2000, 'host open');
    const code = host.room.status().code;
    await a.room.join(code);
    await b.room.join(code);
    await waitFor(() => a.room.status().link && b.room.status().link, 8000, 'friends in');
    await settle(loop, all);
    const eq = allEqual(host, all);
    if (eq !== true) return eq;
    const w = host.transport.traffic().sentByType.welcome;
    extra.push({ name: 'big welcome', messages: w.count, bytes: w.bytes, parts: host.transport.traffic().sentParts });
    if (!(w.bytes > 16300 * 4)) return 'welcome only ' + w.bytes + ' bytes: not a big-message test';
    return noErrors();
  });

  await check('big paste by a friend (one batch of 800 notes) while the others edit', async () => {
    /** @type {Object[]} */
    const edits = [];
    for (let i = 0; i < 800; i++) edits.push({ op: 'noteAdd', patternId: 'P1-0', trackId: 'T1', note: { id: a.store.newId(), start: i % 1500, length: 12, pitch: 40 + (i % 40), vel: 0.7 } });
    ok(JSON.stringify(edits).length > 16300 * 2, 'paste too small');
    ok(a.store.request({ op: 'batch', edits }), 'paste refused locally');
    for (let i = 0; i < 20; i++) { b.store.request({ op: 'paramSet', trackId: 'T2', param: Object.keys(defs.synth.byId)[0], value: i / 20 }, { gesture: 'k' }); await sleep(15); }
    await settle(loop, all);
    const eq = allEqual(host, all);
    if (eq !== true) return eq;
    return Object.keys(host.store.song.patterns['P1-0'].parts.T1.notes).length === 1000 && noErrors() === true || noErrors();
  });

  await check('big edit by the host (remove a full track, then undo it: a big trackRestore)', async () => {
    ok(host.store.request({ op: 'trackRemove', trackId: 'T6' }), 'remove');
    await settle(loop, all);
    ok(host.store.undo(), 'undo');
    await settle(loop, all);
    const eq = allEqual(host, all);
    if (eq !== true) return eq;
    return !!a.store.song.tracks.T6 && Object.keys(a.store.song.patterns['P6-0'].parts.T6.notes).length === 300 && noErrors() === true || noErrors();
  });

  await check('a late joiner during a friend\'s big paste ends up equal', async () => {
    /** @type {Object[]} */
    const edits = [];
    for (let i = 0; i < 500; i++) edits.push({ op: 'noteAdd', patternId: 'P3-1', trackId: 'T3', note: { id: b.store.newId(), start: i % 1500, length: 12, pitch: 60, vel: 0.7 } });
    b.store.request({ op: 'batch', edits });
    await c.room.join(host.room.status().code);
    await waitFor(() => c.room.status().link, 8000, 'c in');
    all = [host, a, b, c];
    await settle(loop, all);
    const eq = allEqual(host, all);
    return eq === true ? noErrors() : eq;
  });

  await check('a full resend of the big song puts a friend right', async () => {
    a.store.song.bpm = 61; // a bug stand-in
    host.room.debug.check();
    await waitFor(() => a.room.status().reason === 'resynced', 5000, 'resync');
    await settle(loop, all);
    const eq = allEqual(host, all);
    return eq === true ? noErrors() : eq;
  });

  // ---- joining while the room plays
  await check('the room plays from step 32: a friend joining gets the host\'s session unchanged, and the position beside it', async () => {
    ok(host.ss.request({ op: 'play', mode: 'song', fromStep: 32 }), 'play');
    await settle(loop, all);
    c.room.leave();
    await waitFor(() => host.room.status().players.length === 3, 3000, 'c gone');
    all = [host, a, b];
    c.replaceMetas.length = 0;
    pos = 93.5;
    await c.room.join(host.room.status().code);
    await waitFor(() => c.room.status().link, 8000, 'c back');
    all = [host, a, b, c];
    await settle(loop, all);
    const eq = allEqual(host, all);
    if (eq !== true) return eq;
    const meta = c.replaceMetas[c.replaceMetas.length - 1];
    if (!meta || meta.position !== 93.5) return 'position beside the session: ' + JSON.stringify(meta);
    return c.ss.session.fromStep === 32 && c.ss.session.playing === true || JSON.stringify(c.ss.session);
  });

  await check('...and no friend asks for the song again while it keeps playing; while nothing changes the fingerprint is skipped (item 78), then a change sends one again', async () => {
    for (const p of all) p.transport.resetTraffic();
    await sleep(timing.checkEveryMs * 5);
    const resends = all.reduce((n, p) => n + ((p.transport.traffic().sentByType.needSong || { count: 0 }).count), 0);
    const idle = (host.transport.traffic().sentByType.check || { count: 0 }).count;
    if (idle > 1) return idle + ' checks were sent while nothing changed';
    ok(host.store.request({ op: 'songSet', key: 'swing', value: 0.05 }), 'edit');
    await sleep(timing.checkEveryMs * 2.5);
    const after = (host.transport.traffic().sentByType.check || { count: 0 }).count;
    if (after <= idle) return 'no check after a change';
    return resends === 0 || resends + ' resends';
  });

  await check('a resend while playing does not start a resend loop', async () => {
    b.store.song.swing = 0.123; // a bug stand-in
    host.room.debug.check();
    await waitFor(() => b.room.status().reason === 'resynced', 5000, 'resync');
    for (const p of all) p.transport.resetTraffic();
    await sleep(timing.checkEveryMs * 5);
    const resends = all.reduce((n, p) => n + ((p.transport.traffic().sentByType.needSong || { count: 0 }).count), 0);
    const eq = allEqual(host, all);
    if (eq !== true) return eq;
    return resends === 0 || resends + ' more resends';
  });

  await check('play without fromStep from a friend: every PC ends with the same session', async () => {
    ok(b.ss.request({ op: 'seek', step: 8 }), 'seek');
    await settle(loop, all);
    ok(a.ss.request({ op: 'play', mode: 'pattern' }), 'play');
    await settle(loop, all);
    const eq = allEqual(host, all);
    if (eq !== true) return eq;
    return all.every((p) => p.ss.session.fromStep === 8 && p.ss.session.mode === 'pattern') || 'fromStep differs';
  });

  // ---- listeners that throw
  await check('a throwing listener on the host (inside applyRemote) and on a friend (during a resend) changes nothing for anyone', async () => {
    const boom = () => { const err = new Error('test listener'); /** @type {any} */ (err).testListener = true; throw err; };
    const offH = host.store.subscribe(boom);
    const offB = b.store.subscribe(boom);
    const offS = b.ss.subscribe(boom);
    for (let i = 0; i < 10; i++) {
      a.store.request({ op: 'noteAdd', patternId: 'P0-0', trackId: 'T0', note: { id: a.store.newId(), start: i * 24, length: 12, pitch: 50, vel: 1 } });
      b.store.request({ op: 'noteAdd', patternId: 'P0-1', trackId: 'T0', note: { id: b.store.newId(), start: i * 24, length: 12, pitch: 52, vel: 1 } });
      await sleep(10);
    }
    await settle(loop, all);
    b.store.song.bpm = 62;
    host.room.debug.check();
    await waitFor(() => hashSong(b.store.song) === hashSong(host.store.song), 5000, 'resync with a throwing listener');
    await settle(loop, all);
    offH(); offB(); offS();
    return allEqual(host, all);
  });

  // ---- giving up
  await check('a friend whose song keeps differing stops asking after 3 resyncs and says so', async () => {
    const real = c.store.confirmedHash;
    c.store.confirmedHash = () => 'never-the-same';
    let asked = 0;
    // Nothing changes in the song meanwhile, so the host would skip most fingerprints (item 78): send them.
    const tick = setInterval(() => host.room.debug.check(), timing.checkEveryMs);
    try {
      await waitFor(() => c.room.status().reason === 'outOfStep', 8000, 'outOfStep');
      c.transport.resetTraffic();
      await sleep(timing.checkEveryMs * 4);
      asked = (c.transport.traffic().sentByType.needSong || { count: 0 }).count;
      c.store.confirmedHash = real;
      await waitFor(() => c.room.status().reason !== 'outOfStep', 4000, 'back in step');
    } finally {
      clearInterval(tick);
      c.store.confirmedHash = real;
    }
    return asked === 0 || 'still asked ' + asked + ' times';
  });

  for (const p of [host, a, b, c]) { p.room.leave(); p.transport.dispose(); }
}

/**
 * Throw when a condition is false.
 * @param {boolean} cond
 * @param {string} msg
 * @returns {void}
 */
function ok(cond, msg) { if (!cond) throw new Error(msg); }

export { startSong, hashValue };
