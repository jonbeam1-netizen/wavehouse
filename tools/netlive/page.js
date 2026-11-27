// A real online test over PeerJS (the public join-code service), for two tabs or two PCs.
// Tab 1: net-live.html?mute=1&host=1   (shows the code)
// Tab 2: net-live.html?mute=1&join=CODE
// Once both are in, each side makes a few edits; the page then shows both song hashes (this one, and
// the host's from its last check message) so you can see they agree. No sound on this page.

import { createStore } from '../../song/store.js';
import { createSessionStore } from '../../song/sessionStore.js';
import { hashSong } from '../../song/hash.js';
import { createSong } from '../../song/song.js';
import { createTransport } from '../../net/transport.js';
import { createRoom } from '../../net/room.js';
import { netDefs, startSong } from '../netcheck/rig.js';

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
  const timing = await (await fetch(new URL('../../data/net.json', import.meta.url), { cache: 'no-store' })).json();
  const store = createStore({ song: asHost ? startSong() : createSong(netDefs), defs: netDefs, playerTag: 'p' });
  const ss = createSessionStore();
  const transport = createTransport({ version: 'live-1', timing });
  const room = createRoom({ store, sessionStore: ss, defs: netDefs, version: 'live-1', timing, transport, me: { name: asHost ? 'Host tab' : 'Friend tab' } });
  /** @type {string} */
  let hostHash = '';
  let edits = 0;
  const statusEl = /** @type {HTMLElement} */ (document.getElementById('status'));
  const show = () => {
    const s = room.status();
    statusEl.textContent = JSON.stringify({ role: s.role, code: s.code, phase: s.phase, link: s.link, reason: s.reason,
      me: s.me, players: s.players.map((p) => p.id + ':' + p.name + ':c' + p.color), seq: s.seq, waiting: s.waiting,
      myHash: hashSong(store.song), hostHashAtLastCheck: hostHash, notesInP1: store.song.patterns.P1 ? Object.keys(store.song.patterns.P1.notes).length : 0 });
  };
  room.onStatus = (s) => { show(); line('status ' + s.phase + ' link=' + s.link + ' reason=' + s.reason + ' players=' + s.players.length); };
  room.onNoteFlash = (from, n) => line('note from ' + from + ': ' + n.noteId);
  // Watch the host's check messages, to show the host's hash on the friend's side too.
  const passOn = transport.onMessage;
  transport.onMessage = (from, msg) => {
    if (/** @type {any} */ (msg).type === 'check') hostHash = /** @type {any} */ (msg).hash;
    if (passOn) passOn(from, msg);
  };
  const w = /** @type {any} */ (window);
  w.GAME = w.GAME || {};
  w.GAME.debug = w.GAME.debug || {};
  w.GAME.debug.netLive = { status: () => room.status(), hash: () => hashSong(store.song), hostHash: () => hostHash, edits: () => edits,
    traffic: () => transport.traffic(), leave: () => { room.leave(); transport.dispose(); } };

  if (asHost) { line('hosting...'); await room.host(); }
  else if (code) { line('joining ' + code + '...'); await room.join(code); }
  else { line('add &host=1 or &join=CODE to the address'); return; }

  // Wait until the other side is here, then make a few edits each way.
  const start = Date.now();
  while (Date.now() - start < 60000) {
    const s = room.status();
    if (s.phase === 'failed') { line('failed: ' + s.reason); show(); return; }
    if (asHost ? s.players.length >= 2 : s.link) break;
    await sleep(250);
  }
  line('both in; making 4 edits here');
  for (let i = 0; i < 3; i++) {
    store.request({ op: 'noteAdd', patternId: 'P1', note: { id: store.newId(), start: i * 24 + (asHost ? 0 : 12), length: 12, pitch: asHost ? 60 + i : 48 + i } });
    edits += 1;
    await sleep(150);
  }
  store.request({ op: 'paramSet', trackId: 'T1', param: 'filter1.cutoff', value: asHost ? 1234 : 4321 });
  edits += 1;
  if (asHost) { await sleep(2500); room.debug.check(); }
  setInterval(show, 500);
  show();
}

main();
