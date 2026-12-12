// The net checks for players' own sounds (song format 7, net protocol 7): a host and three friends on
// the loopback with a bandwidth like a home connection, one friend declining sounds. The sounds are
// made in code (tools/filescheck/testSound.js); each player keeps them in a memory shelf (soundShelf.js
// without IndexedDB). Uses the game's real message size and sound numbers (data/net.json).

import { createLoopback } from '../../net/loopback.js';
import { make } from '../../net/protocol.js';
import { createTrack } from '../../song/song.js';
import { hashSong } from '../../song/hash.js';
import { openShelf, shelveSound, soundStates } from '../../soundShelf.js';
import { entryForPcm, pcmBytes, bytesMatch } from '../../engine/sounds/pcm.js';
import { makeTestPcm } from '../filescheck/testSound.js';
import { makePlayer, startSong, waitFor, settle, sleep, allEqual } from './rig.js';

/**
 * @param {any} cond
 * @param {string} msg
 * @returns {void}
 */
function ok(cond, msg) { if (!cond) throw new Error(msg); }

/**
 * Load a sound on one player's PC as the game does: shelved, one soundAdd edit, the room told.
 * @param {any} p
 * @param {any} pcm
 * @param {string} name
 * @returns {Promise<string>} the sound's id
 */
async function load(p, pcm, name) {
  const r = await shelveSound(p.shelf, p.store.song, p.defs.limits, pcm, name);
  ok(r.refusal === '', 'refused: ' + r.refusal);
  if (r.edit) ok(p.store.request(r.edit), 'soundAdd refused on ' + p.label);
  p.room.soundsChanged();
  return r.id;
}

/**
 * True when this player holds exactly the samples the song's table describes.
 * @param {any} p
 * @param {string} id
 * @returns {Promise<boolean>}
 */
async function holds(p, id) {
  if (!p.shelf.has(id)) return false;
  const bytes = await p.shelf.read(id);
  return !!bytes && bytesMatch(id, p.store.song.sounds[id], bytes);
}

/**
 * One edit of this player, sent and waited for until the host's order confirms it: the round trip in ms.
 * @param {any} p
 * @param {Object} edit
 * @returns {Promise<number>}
 */
async function roundTrip(p, edit) {
  const t0 = performance.now();
  ok(p.store.request(edit), 'edit refused');
  while (p.store.pendingCount() > 0) {
    if (performance.now() - t0 > 8000) throw new Error('an edit did not come back within 8 s');
    await sleep(2);
  }
  return performance.now() - t0;
}

/**
 * Run the sound checks.
 * @param {Object} timing   data/net.json with the checks' shorter waits
 * @param {(name: string, fn: () => any) => Promise<any>} check
 * @param {Object[]} extra   notes for the page
 * @returns {Promise<void>}
 */
export async function runSoundChecks(timing, check, extra) {
  // The game's own message size, so sound pieces are as big as they really are (11000 bytes of samples).
  const T = Object.assign({}, timing, { maxMessageBytes: 16000 });
  const loop = createLoopback({ delayMs: 30, jitterMs: 20, seed: 21 });
  // 1 MB a second each way on every link: a modest home connection.
  const BANDWIDTH = 1000000;
  loop.setBandwidth(BANDWIDTH);
  const shelf = () => openShelf({ indexedDB: null });
  const song = startSong();
  const host = makePlayer(loop, 'sh', T, { song, name: 'Host', sounds: await shelf(), acceptSounds: true });
  const ann = makePlayer(loop, 'sa', T, { name: 'Ann', sounds: await shelf(), acceptSounds: true });
  const bo = makePlayer(loop, 'sb', T, { name: 'Bo', sounds: await shelf(), acceptSounds: true });
  const cy = makePlayer(loop, 'sc', T, { name: 'Cy', sounds: await shelf(), acceptSounds: false });
  const room4 = [host, ann, bo, cy];
  const big = makeTestPcm(10, 48000, 2, 5); // 1.92 MB of samples: the biggest a sound may be
  let bigId = '';

  await check('sounds: a host and three friends join; the host\'s players list says who takes sounds (Cy said no)', async () => {
    await host.room.host();
    await waitFor(() => host.room.status().phase === 'open', 2000, 'host open');
    const code = host.room.status().code;
    // One at a time, so the players list is in this order (two hellos on their way at once may arrive
    // either way round: the order is not what this check is about).
    for (const g of [ann, bo, cy]) { await g.room.join(code); await waitFor(() => g.room.status().link, 5000, g.label + ' in'); }
    await settle(loop, room4);
    const flags = host.room.status().players.map((p) => p.name + ':' + p.sounds).join();
    const seen = cy.room.status().players.map((p) => p.name + ':' + p.sounds).join();
    return flags === 'Host:true,Ann:true,Bo:true,Cy:false' && seen === flags && ann.room.status().soundsShared === true || flags + ' / ' + seen;
  });

  await check('sounds: Ann loads a 1.92 MB sound and a sampler plays it; the two who take sounds get it with the same hash, Cy gets the edit and no bytes; edits stay live meanwhile', async () => {
    // Edits before the transfer, for comparison.
    /** @type {number[]} */
    const calm = [];
    for (let i = 0; i < 5; i++) calm.push(await roundTrip(bo, { op: 'noteAdd', patternId: 'P2', trackId: 'T2', note: { id: bo.store.newId(), start: i * 6, length: 6, pitch: 36 } }));
    loop.resetTraffic && loop.resetTraffic();
    for (const p of room4) p.transport.resetTraffic();
    const t0 = performance.now();
    bigId = await load(ann, big, 'Big test');
    const sampler = ann.store.newId();
    ok(ann.store.request({ op: 'trackAdd', track: Object.assign(createTrack(ann.defs, 'sampler', sampler, 'Mine', 2), { sound: { kind: 'file', id: bigId } }) }), 'sampler');
    // While it moves: Bo keeps writing notes, one after another, each waited for.
    /** @type {number[]} */
    const busy = [];
    /** @type {Object<string, number>} */
    const arrived = {};
    let n = 0;
    while (!(arrived.sh && arrived.sb)) {
      if (performance.now() - t0 > 30000) throw new Error('the sound did not arrive within 30 s: ' + JSON.stringify(arrived));
      busy.push(await roundTrip(bo, { op: 'noteAdd', patternId: 'P2', trackId: 'T2', note: { id: bo.store.newId(), start: (n++ % 60) * 6, length: 6, pitch: 37 } }));
      for (const p of [host, bo]) if (!arrived[p.label] && p.shelf.has(bigId)) arrived[p.label] = Math.round(performance.now() - t0);
      await sleep(20);
    }
    await settle(loop, room4);
    const total = Math.round(performance.now() - t0);
    ok(await holds(host, bigId) && await holds(ann, bigId) && await holds(bo, bigId), 'not the same samples everywhere');
    ok(!cy.shelf.has(bigId) && !!cy.store.song.sounds[bigId] && cy.store.song.tracks[sampler].sound.id === bigId, 'Cy: ' + cy.shelf.has(bigId));
    const eq = allEqual(host, room4);
    ok(eq === true, String(eq));
    const st = soundStates(cy.store.song, cy.shelf, cy.room.soundStatus(), 'no').find((x) => x.id === bigId);
    ok(!!st && st.state === 'missing' && st.why === 'declined', 'Cy\'s state ' + JSON.stringify(st));
    const maxBusy = Math.round(Math.max(...busy));
    const maxCalm = Math.round(Math.max(...calm));
    const sent = room4.map((p) => p.label + ' ' + (p.transport.traffic().sentByType.sndPart || { bytes: 0 }).bytes).join(', ');
    extra.push({ name: 'a 1.92 MB sound to three friends (one declines), 1 MB/s links, game numbers', reachedHostMs: arrived.sh, reachedBoMs: arrived.sb, allSettledMs: total,
      editRoundTripMs: { before: maxCalm, duringMax: maxBusy, duringAverage: Math.round(busy.reduce((a, b) => a + b, 0) / busy.length), edits: busy.length }, sndPartBytesSent: sent });
    // Edits stay live: no round trip during the transfer over 400 ms (the loopback's own trip is 30..50 ms each way).
    return maxBusy < 400 || 'an edit took ' + maxBusy + ' ms during the transfer (' + maxCalm + ' ms before)';
  });

  await check('sounds: Cy switches "take sounds" on in the room and gets what it lacks', async () => {
    const t0 = performance.now();
    cy.room.setAcceptSounds(true);
    await waitFor(() => cy.shelf.has(bigId), 20000, 'Cy to get the sound');
    extra.push({ name: 'Cy switched "take sounds" on: the 1.92 MB sound arrived after (ms)', ms: Math.round(performance.now() - t0) });
    await settle(loop, room4);
    const flag = host.room.status().players.find((p) => p.name === 'Cy');
    return await holds(cy, bigId) && !!flag && flag.sounds === true || 'Cy: ' + JSON.stringify(flag);
  });

  const dee = makePlayer(loop, 'sd', T, { name: 'Dee', sounds: await shelf(), acceptSounds: true });
  await check('sounds: a late joiner who takes sounds gets the song first, then the sounds', async () => {
    // Make room: Cy leaves (four players at most).
    cy.room.leave();
    await settle(loop, [host, ann, bo]);
    let songFirst = false;
    dee.room.onStatus = (s) => { if (s.link && !dee.shelf.has(bigId) && dee.store.song.sounds[bigId]) songFirst = true; };
    await dee.room.join(host.room.status().code);
    await waitFor(() => dee.shelf.has(bigId), 20000, 'Dee to get the sound');
    await settle(loop, [host, ann, bo, dee]);
    return songFirst && await holds(dee, bigId) && allEqual(host, [host, ann, bo, dee]) === true;
  });
  const room5 = [host, ann, bo, dee];

  await check('sounds: the host loads a 1.92 MB sound and all three friends (all taking sounds) get it whole; a friend\'s edits stay live meanwhile', async () => {
    const t0 = performance.now();
    const id = await load(host, makeTestPcm(10, 48000, 2, 6), 'Big from the host');
    /** @type {number[]} */
    const busy = [];
    let n = 0;
    while (![ann, bo, dee].every((p) => p.shelf.has(id))) {
      if (performance.now() - t0 > 30000) throw new Error('not everyone had it within 30 s');
      busy.push(await roundTrip(ann, { op: 'noteAdd', patternId: 'P2', trackId: 'T2', note: { id: ann.store.newId(), start: (n++ % 60) * 6, length: 6, pitch: 38 } }));
      await sleep(20);
    }
    const ms = Math.round(performance.now() - t0);
    await settle(loop, room5);
    const maxBusy = Math.round(Math.max(...busy));
    extra.push({ name: 'a 1.92 MB sound from the host to three friends who all take sounds, 1 MB/s links, game numbers', allThreeHaveItMs: ms, editRoundTripMsMax: maxBusy, edits: busy.length });
    return (await Promise.all([ann, bo, dee].map((p) => holds(p, id)))).every(Boolean) && maxBusy < 400 || 'max edit round trip ' + maxBusy;
  });

  await check('sounds: a transfer cut off half way leaves no half sound; after the link is back it comes whole', async () => {
    const pcm = makeTestPcm(4, 44100, 2, 31);
    const id = await load(host, pcm, 'Cut');
    await waitFor(() => bo.room.soundStatus().arriving.some((a) => a.id === id && a.got > 20000), 10000, 'Bo half way');
    loop.cut('sb');
    await waitFor(() => !bo.room.status().link, 5000, 'Bo cut off');
    ok(!bo.shelf.has(id) && bo.room.soundStatus().arriving.length === 0, 'a half sound stayed');
    loop.restore('sb');
    await waitFor(() => bo.room.status().link, 8000, 'Bo back');
    await waitFor(() => bo.shelf.has(id), 15000, 'Bo to get it whole');
    await settle(loop, room5);
    return await holds(bo, id) && await holds(dee, id) && await holds(ann, id);
  });

  await check('sounds: a host that drops mid-transfer leaves no half sound; when it is back everyone gets the sound whole', async () => {
    const pcm = makeTestPcm(6, 48000, 1, 41);
    const id = await load(host, pcm, 'Host drop');
    await waitFor(() => ann.room.soundStatus().arriving.some((a) => a.id === id && a.got > 20000), 10000, 'Ann half way');
    loop.cut('sh');
    await waitFor(() => !ann.room.status().link && !bo.room.status().link, 8000, 'friends lose the host');
    ok([ann, bo, dee].every((p) => !p.shelf.has(id) && p.room.soundStatus().arriving.length === 0), 'a half sound stayed');
    loop.restore('sh');
    await waitFor(() => [ann, bo, dee].every((p) => p.room.status().link), 15000, 'everyone back');
    await waitFor(() => [ann, bo, dee].every((p) => p.shelf.has(id)), 20000, 'everyone to get it');
    await settle(loop, room5);
    return (await Promise.all([ann, bo, dee].map((p) => holds(p, id)))).every(Boolean) && allEqual(host, room5) === true;
  });

  await check('sounds: two friends load the same file at once: one sound in the song (by hash), and everyone ends with it', async () => {
    const pcm = makeTestPcm(1, 22050, 1, 51);
    const [a, b] = await Promise.all([load(ann, pcm, 'From Ann'), load(bo, pcm, 'From Bo')]);
    ok(a === b, 'two ids');
    await waitFor(() => room5.every((p) => p.shelf.has(a)), 15000, 'everyone');
    await settle(loop, room5);
    const names = room5.map((p) => p.store.song.sounds[a] && p.store.song.sounds[a].name);
    return Object.keys(host.store.song.sounds).filter((id) => id === a).length === 1 && new Set(names).size === 1 && allEqual(host, room5) === true || JSON.stringify(names);
  });

  await check('sounds: a wrong sound (its bytes do not match the hash) is dropped and reported by the host, and reaches nobody', async () => {
    // Dee's shelf hands out a changed copy of its own sound.
    const pcm = makeTestPcm(1, 32000, 1, 61);
    const real = dee.shelf;
    const honestRead = real.read;
    // The room reads through the SoundSide it was made with: its read is swapped in place, before the
    // sound is loaded, so the host is sent the changed copy.
    real.read = async (/** @type {string} */ x) => {
      const b = await honestRead(x);
      if (!b || !real.rogueId || x !== real.rogueId) return b;
      const c = b.slice();
      c[333] ^= 4;
      return c;
    };
    real.rogueId = (await entryForPcm(pcm, 'x')).id;
    const id = await load(dee, pcm, 'Rogue');
    await waitFor(() => host.room.soundStatus().problems.some((p) => p.id === id && p.why === 'hash'), 10000, 'the host to notice');
    await sleep(T.soundRetryMs * 2);
    await settle(loop, room5);
    real.read = honestRead;
    const st = host.room.soundStatus();
    return !host.shelf.has(id) && !ann.shelf.has(id) && !bo.shelf.has(id) && st.problems.filter((p) => p.id === id && p.why === 'hash').length >= 1 || JSON.stringify(st.problems);
  });

  await check('sounds: an oversize sound cannot get in: a soundAdd declaring 3 MB is refused by the host, a piece declaring another size than the table drops the transfer, pieces nobody asked for are ignored', async () => {
    // 1. An edit sent straight to the host (past the friend's own checks) declaring 3 MB.
    const fake = 'ab'.repeat(32);
    const before = hashSong(host.store.song);
    dee.transport.send('host', make.edit(999, { op: 'soundAdd', id: fake.slice(0, 32), sound: { name: 'huge', rate: 48000, channels: 2, frames: 750000, bytes: 3000000, hash: fake } }, dee.room.debug.gen()));
    await sleep(300);
    ok(!host.store.song.sounds[fake.slice(0, 32)] && hashSong(host.store.song) === before, 'the 3 MB sound went in');
    // 2. Unasked pieces with a huge size: nothing is kept or even started.
    for (let i = 0; i < 3; i++) dee.transport.send('host', make.sndPart(bigId, 0, 50000000, 'AAAA'));
    await sleep(300);
    ok(host.room.soundStatus().arriving.length === 0, 'an unasked transfer started');
    // 3. Asked, but the pieces say another size than the table: dropped as 'size'.
    const pcm = makeTestPcm(1, 16000, 1, 71);
    const send = dee.transport.send;
    dee.transport.send = (/** @type {string} */ to, /** @type {any} */ msg) => send(to, msg && msg.type === 'sndPart' ? Object.assign({}, msg, { total: msg.total * 2 }) : msg);
    const id = await load(dee, pcm, 'Wrong size');
    await waitFor(() => host.room.soundStatus().problems.some((p) => p.id === id && p.why === 'size'), 10000, 'the host to drop it');
    dee.transport.send = send;
    await sleep(T.soundRetryMs * 2);
    await settle(loop, room5);
    // A friend that sent a wrong sound is not asked for it again: nothing of it is kept anywhere.
    return host.room.soundStatus().arriving.length === 0 && !host.shelf.has(id) && !ann.shelf.has(id) || 'kept after a wrong size';
  });

  for (const p of room5) { p.room.leave(); p.transport.dispose(); }
  cy.transport.dispose();

  // A room whose host does not take sounds: nothing is shared, the loader is told, and can use it alone.
  const loop2 = createLoopback({ delayMs: 20, jitterMs: 10, seed: 22 });
  const h2 = makePlayer(loop2, 'nh', T, { song: startSong(), name: 'No host', sounds: await shelf(), acceptSounds: false });
  const a2 = makePlayer(loop2, 'na', T, { name: 'Ann', sounds: await shelf(), acceptSounds: true });
  const b2 = makePlayer(loop2, 'nb', T, { name: 'Bo', sounds: await shelf(), acceptSounds: true });
  await check('sounds: when the host does not take sounds, no sound is shared in that room (the loader can still use it; friends get the edit, no bytes, and know why)', async () => {
    await h2.room.host();
    await waitFor(() => h2.room.status().phase === 'open', 2000, 'host open');
    for (const g of [a2, b2]) await g.room.join(h2.room.status().code);
    await waitFor(() => [a2, b2].every((g) => g.room.status().link), 5000, 'in');
    await settle(loop2, [h2, a2, b2]);
    ok(a2.room.status().soundsShared === false, 'shared?');
    const id = await load(a2, makeTestPcm(1, 44100, 1, 81), 'Alone');
    await sleep(800);
    await settle(loop2, [h2, a2, b2]);
    ok(a2.shelf.has(id) && !h2.shelf.has(id) && !b2.shelf.has(id) && !!b2.store.song.sounds[id], 'bytes went somewhere');
    const st = soundStates(b2.store.song, b2.shelf, b2.room.soundStatus(), 'yes').find((x) => x.id === id);
    ok(!!st && st.state === 'missing' && st.why === 'notShared', JSON.stringify(st));
    // The host changes its mind: now it fetches the sound and passes it on.
    h2.room.setAcceptSounds(true);
    await waitFor(() => [h2, b2].every((p) => p.shelf.has(id)), 10000, 'shared after the host said yes');
    return allEqual(h2, [h2, a2, b2]);
  });
  for (const p of [h2, a2, b2]) { p.room.leave(); p.transport.dispose(); }
}
