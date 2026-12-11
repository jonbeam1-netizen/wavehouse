// A real online test over PeerJS (the public join-code service), for two or three tabs or PCs.
// It uses the REAL data files and a realistic song (6 synth tracks with full params, a drum track,
// a few hundred notes). The host starts the room playing from step 48.
// Tab 1: net-live.html?mute=1&host=1          (shows the code)
// Tab 2: net-live.html?mute=1&join=CODE&n=1
// Tab 3: net-live.html?mute=1&join=CODE&n=2   (a second join while the room plays)
// Each side makes one big paste (hundreds of notes in one edit). The page shows this tab's song hash,
// the host's from its last check, and how many times this tab asked for the whole song again.
// No sound on this page.

import { createStore } from '../../song/store.js';
import { createSessionStore } from '../../song/sessionStore.js';
import { hashSong, hashValue } from '../../song/hash.js';
import { createSong } from '../../song/song.js';
import { createTransport } from '../../net/transport.js';
import { createRoom } from '../../net/room.js';
import { versionTag } from '../../net/protocol.js';
import { loadRealDefs, bigSong } from '../netcheck/more.js';

/**
 * @param {string} text
 * @returns {void}
 */
function line(text) {
  const p = document.createElement('p');
  p.className = 'sc-note';
  p.textContent = new Date().toISOString().slice(11, 19) + '  ' + text;
  /** @type {HTMLElement} */ (document.getElementById('log')).appendChild(p);
}

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** @returns {Promise<void>} */
async function main() {
  const q = new URLSearchParams(location.search);
  const asHost = q.get('host') === '1';
  const code = q.get('join') || '';
  const n = q.get('n') || '1';
  const timing = await (await fetch(new URL('../../data/net.json', import.meta.url), { cache: 'no-store' })).json();
  const defs = await loadRealDefs();
  const version = versionTag('live-2', defs);
  const store = createStore({ song: asHost ? bigSong(defs, 0.15) : createSong(defs), defs, playerTag: 'p' });
  const ss = createSessionStore();
  const transport = createTransport({ version, timing, countTraffic: true });
  const started = performance.now();
  // The host's play head: from step 48, 8 steps a second.
  const getPosition = () => (ss.session.playing ? ss.session.fromStep + (performance.now() - started) / 125 : ss.session.fromStep);
  const room = createRoom({ store, sessionStore: ss, defs, version, timing, transport, me: { name: asHost ? 'Host tab' : 'Friend tab ' + n }, getPosition });
  /** @type {string} */
  let hostHash = '';
  let hostSessionHash = '';
  let checksSeen = 0;
  let checksMatched = 0;
  /** @type {any[]} */
  const replaceMetas = [];
  ss.subscribe((op, meta) => { if (op === null) replaceMetas.push(meta); });
  const statusEl = /** @type {HTMLElement} */ (document.getElementById('status'));
  const summary = () => {
    const s = room.status();
    const t = transport.traffic();
    return { role: s.role, code: s.code, phase: s.phase, link: s.link, reason: s.reason, me: s.me,
      players: s.players.map((p) => p.id + ':' + p.name + ':c' + p.color), seq: s.seq, waiting: s.waiting, netErrors: s.netErrors,
      myHash: hashSong(store.song), hostHashAtLastCheck: hostHash, sessionHash: hashValue(ss.session), hostSessionHash,
      checksSeen, checksMatched, askedForSong: (t.sentByType.needSong || { count: 0 }).count,
      songsReceived: (t.receivedByType.song || { count: 0 }).count, welcomeBytes: (t.receivedByType.welcome || { bytes: 0 }).bytes,
      sentParts: t.sentParts, notes: Object.values(store.song.patterns).reduce((k, p) => k + Object.keys(/** @type {any} */ (p).notes).length, 0),
      session: ss.session, positionAtJoin: replaceMetas.length ? replaceMetas[replaceMetas.length - 1].position : null };
  };
  const show = () => { statusEl.textContent = JSON.stringify(summary(), null, 1); };
  room.onStatus = (s) => { show(); line('status ' + s.phase + ' link=' + s.link + ' reason=' + s.reason + ' players=' + s.players.length); };
  // Watch the host's check messages, to show the host's hash on the friend's side too.
  const passOn = transport.onMessage;
  transport.onMessage = (from, msg) => {
    const m = /** @type {any} */ (msg);
    if (m.type === 'check') {
      hostHash = m.hash;
      hostSessionHash = m.shash;
      checksSeen += 1;
      if (passOn) passOn(from, msg);
      if (store.confirmedHash() === m.hash && hashValue(ss.session) === m.shash) checksMatched += 1;
      return;
    }
    if (passOn) passOn(from, msg);
  };
  const w = /** @type {any} */ (window);
  w.GAME = w.GAME || {};
  w.GAME.debug = w.GAME.debug || {};
  w.GAME.debug.netLive = { summary, leave: () => { room.leave(); transport.dispose(); } };

  if (asHost) {
    line('hosting a ' + Math.round(JSON.stringify(store.song).length / 1024) + ' KB song (real data files, version ' + version + ')...');
    await room.host();
    ss.request({ op: 'play', mode: 'song', fromStep: 48 });
  } else if (code) {
    line('joining ' + code + ' (version ' + version + ')...');
    await room.join(code);
  } else { line('add &host=1 or &join=CODE to the address'); return; }

  // Wait until someone is here, then make one big paste.
  const start = Date.now();
  while (Date.now() - start < 60000) {
    const s = room.status();
    if (s.phase === 'failed') { line('failed: ' + s.reason); show(); return; }
    if (asHost ? s.players.length >= 2 : s.link) break;
    await sleep(250);
  }
  const target = asHost ? 'P0-0' : 'P' + n + '-1';
  /** @type {Object[]} */
  const edits = [];
  for (let i = 0; i < 300; i++) edits.push({ op: 'noteAdd', patternId: target, trackId: asHost ? 'T0' : 'T' + n, note: { id: store.newId(), start: (i * 12) % 1500, length: 12, pitch: 48 + (i % 24), vel: 0.8 } });
  const ok = store.request({ op: 'batch', edits });
  line('big paste: 300 notes into ' + target + ' (' + Math.round(JSON.stringify(edits).length / 1024) + ' KB) ' + (ok ? 'made' : 'REFUSED'));
  setInterval(show, 1000);
  show();
}

main();
