// The checks for songFiles.js: song files, the browser library (IndexedDB) and autosave.
// They use their own database (CHECK_DB) and delete it at the end, so a real saved song is never touched.

import {
  songToFileText, songFromFileText, songFileName, makeDownload, readFile, openLibrary, createAutosave,
  FILE_KIND, FILE_EXT, LIBRARY_DB,
} from '../../songFiles.js';
import { createSong, createTrack, createPattern, createEffect, FORMAT } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { hashSong } from '../../song/hash.js';
import { createStore } from '../../song/store.js';
import { fixtureDefs as defs } from '../songcheck/fixtureDefs.js';

/** The database the checks use (never the real one). */
export const CHECK_DB = 'wavehouse-songs-check';

/**
 * @typedef {Object} FilesResult
 * @property {string} name
 * @property {boolean} pass
 * @property {string} detail
 */

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/**
 * Throw when a condition is false.
 * @param {boolean} cond
 * @param {string} msg
 * @returns {void}
 */
function ok(cond, msg) { if (!cond) throw new Error(msg); }

/**
 * A song with a bit of everything.
 * @param {string} name
 * @returns {Object}
 */
function sampleSong(name) {
  const s = createSong(defs);
  /** @param {Object} e */
  const must = (e) => { if (applyEdit(s, e, defs) === null) throw new Error('fixture edit refused'); };
  must({ op: 'songSet', key: 'name', value: name });
  must({ op: 'trackAdd', track: createTrack(defs, 'synth', 'A', 'Lead', 1) });
  must({ op: 'trackAdd', track: createTrack(defs, 'drums', 'B', 'Drums', 2) });
  must({ op: 'fxAdd', trackId: 'A', fx: createEffect(defs, 'delay', 'f1') });
  must({ op: 'fxSet', trackId: 'A', fxId: 'f1', key: 'link', value: 'B' });
  must({ op: 'patternAdd', pattern: createPattern('P1', 'A', 'One', 16), slot: 0 });
  must({ op: 'noteAdd', patternId: 'P1', note: { id: 'n1', start: 0, length: 24, pitch: 60, vel: 0.8 } });
  must({ op: 'placeAdd', placement: { id: 'L1', patternId: 'P1', startStep: 0, lengthSteps: 32 } });
  return s;
}

/**
 * Delete a database and wait for it.
 * @param {string} name
 * @returns {Promise<boolean>}
 */
function deleteDb(name) {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
      req.onblocked = () => resolve(false);
    } catch (err) {
      resolve(false);
    }
  });
}

/**
 * The names of the databases this origin has (where the browser can say).
 * @returns {Promise<string[]|null>}
 */
async function dbNames() {
  try {
    const list = await /** @type {any} */ (indexedDB).databases();
    return list.map((d) => d.name);
  } catch (err) {
    return null;
  }
}

/**
 * Run every check.
 * @param {(r: FilesResult) => void} onResult
 * @returns {Promise<FilesResult[]>}
 */
export async function runFilesChecks(onResult) {
  /** @type {FilesResult[]} */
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
  };

  // ---- song files
  await check('file text round trip keeps the hash; the header says what it is', () => {
    const s = sampleSong('Round trip');
    const text = songToFileText(s, { playtest: '0.042', savedAt: Date.UTC(2026, 10, 27, 12, 0, 0) });
    const head = JSON.parse(text);
    ok(head.kind === FILE_KIND && head.format === FORMAT && head.playtest === '0.042' && head.name === 'Round trip' && head.savedAt === '2026-11-27T12:00:00.000Z', 'header ' + text.slice(0, 120));
    const back = songFromFileText(text, defs);
    return back.error === '' && hashSong(back.song) === hashSong(s) || back.error;
  });
  await check('a bare song (no header) opens too', () => {
    const s = sampleSong('Bare');
    const back = songFromFileText(JSON.stringify(s), defs);
    return back.error === '' && hashSong(back.song) === hashSong(s);
  });
  await check('bad files: not a file, newer, broken, too big', () => {
    const s = sampleSong('x');
    const cases = [
      [42, 'notAFile'], ['hello', 'notAFile'], ['[]', 'notAFile'], ['{"kind":"other"}', 'notAFile'], ['null', 'notAFile'],
      [JSON.stringify({ kind: FILE_KIND, format: FORMAT + 1, song: s }), 'newer'],
      [JSON.stringify({ kind: FILE_KIND, format: 1, song: Object.assign({}, s, { format: FORMAT + 1 }) }), 'newer'],
      [JSON.stringify({ kind: FILE_KIND, format: 1, song: 'nope' }), 'broken'],
      [JSON.stringify({ kind: FILE_KIND, format: 1, song: { tracks: [] } }), 'broken'],
    ];
    for (const [text, want] of cases) {
      const r = songFromFileText(text, defs);
      if (r.error !== want || r.song !== null) return 'for ' + String(text).slice(0, 40) + ' got "' + r.error + '"';
    }
    const big = songFromFileText(songToFileText(s, { playtest: '1' }), defs, { maxFileBytes: 100 });
    return big.error === 'tooBig' || big.error;
  });
  await check('a damaged song in a file is repaired on opening', () => {
    const s = sampleSong('Damaged');
    s.tracks.A.params['filter1.cutoff'] = 1e9;
    s.placements.L9 = { id: 'L9', patternId: 'nope', trackId: 'A', startStep: 0, lengthSteps: 4 };
    const r = songFromFileText(songToFileText(s, { playtest: '1' }), defs);
    return r.error === '' && r.song.tracks.A.params['filter1.cutoff'] === 20000 && !r.song.placements.L9;
  });
  await check('file names are safe', () => {
    const cases = [
      ['My Song: Remix?', 'My Song Remix' + FILE_EXT], ['', 'song' + FILE_EXT], [undefined, 'song' + FILE_EXT],
      ['CON', 'CON-song' + FILE_EXT], ['a/b\\c', 'a b c' + FILE_EXT], ['trailing...', 'trailing' + FILE_EXT],
      ['x'.repeat(200), 'x'.repeat(60) + FILE_EXT], ['tab\there\u0007', 'tab here' + FILE_EXT],
    ];
    for (const [input, want] of cases) {
      const got = songFileName(input);
      if (got !== want) return JSON.stringify(input) + ' gave ' + got;
    }
    return true;
  });
  await check('makeDownload gives a name and a blob that opens again', async () => {
    const s = sampleSong('Down load');
    const d = makeDownload(s, '0.007');
    ok(d.name === 'Down load' + FILE_EXT, 'name ' + d.name);
    const back = songFromFileText(await d.blob.text(), defs);
    return back.error === '' && hashSong(back.song) === hashSong(s) && d.blob.type === 'application/json';
  });
  await check('readFile: a picked file opens; nothing or a too-big file is refused', async () => {
    const s = sampleSong('Picked');
    const file = new File([songToFileText(s, { playtest: '1' })], 'Picked' + FILE_EXT);
    const r = await readFile(file, defs);
    ok(r.error === '' && hashSong(r.song) === hashSong(s), 'open ' + r.error);
    ok((await readFile(null, defs)).error === 'notAFile', 'null');
    ok((await readFile(new File(['not json'], 'x.txt'), defs)).error === 'notAFile', 'text file');
    return (await readFile(file, defs, { maxFileBytes: 10 })).error === 'tooBig';
  });

  // ---- the library
  await deleteDb(CHECK_DB);
  let clock = 1000;
  const lib = await openLibrary({ dbName: CHECK_DB, playtest: '0.009', now: () => clock });
  await check('the library opens (a separate check database, not ' + LIBRARY_DB + ')', () => lib.available === true || lib.lastError);
  await check('save and list: newest first, with name and size', async () => {
    clock = 1000; ok(await lib.save('a', sampleSong('Alpha')), 'save a');
    clock = 3000; ok(await lib.save('b', sampleSong('Bravo')), 'save b');
    clock = 2000; ok(await lib.save('c', sampleSong('Charlie')), 'save c');
    const list = await lib.list();
    ok(list.map((e) => e.id).join() === 'b,c,a', 'order ' + list.map((e) => e.id).join());
    return list[0].name === 'Bravo' && list[0].savedAt === 3000 && list.every((e) => e.bytes > 100) || JSON.stringify(list);
  });
  await check('load gives the same song; a missing id says missing', async () => {
    const s = sampleSong('Charlie');
    const r = await lib.load('c', defs);
    ok(r.error === '' && hashSong(r.song) === hashSong(s), 'load ' + r.error);
    return (await lib.load('zzz', defs)).error === 'missing';
  });
  await check('saving the same id again overwrites it (no second entry)', async () => {
    clock = 5000;
    const s = sampleSong('Alpha two');
    ok(await lib.save('a', s), 'save');
    const list = await lib.list();
    ok(list.length === 3 && list[0].id === 'a' && list[0].name === 'Alpha two', JSON.stringify(list));
    return hashSong((await lib.load('a', defs)).song) === hashSong(s);
  });
  await check('the saved song is a snapshot: changing the song after save does not change what was saved', async () => {
    const s = sampleSong('Snap');
    const h = hashSong(s);
    const p = lib.save('snap', s);
    s.name = 'changed right after';
    await p;
    return hashSong((await lib.load('snap', defs)).song) === h;
  });
  await check('remove', async () => {
    ok(await lib.remove('b'), 'remove');
    const list = await lib.list();
    return !list.some((e) => e.id === 'b') && (await lib.load('b', defs)).error === 'missing';
  });
  await check('newId gives different ids', () => {
    const ids = new Set();
    for (let i = 0; i < 200; i++) ids.add(lib.newId());
    return ids.size === 200;
  });

  // ---- autosave
  await check('autosave: a burst of edits is saved once, a short while after the last', async () => {
    const store = createStore({ song: sampleSong('Auto'), defs });
    const auto = createAutosave({ library: lib, store, id: 'auto', delayMs: 80, maxWaitMs: 2000 });
    for (let i = 0; i < 5; i++) { store.request({ op: 'songSet', key: 'bpm', value: 100 + i }); await sleep(20); }
    ok(auto.status().saves === 0 && auto.status().dirty, 'saved too early');
    await sleep(250);
    const st = auto.status();
    auto.dispose();
    ok(st.saves === 1 && !st.dirty, 'saves ' + st.saves);
    return hashSong((await lib.load('auto', defs)).song) === hashSong(store.song);
  });
  await check('autosave: while changes keep coming it still saves (max wait)', async () => {
    const store = createStore({ song: sampleSong('Long drag'), defs });
    const auto = createAutosave({ library: lib, store, id: 'drag', delayMs: 100, maxWaitMs: 250 });
    for (let i = 0; i < 20; i++) { store.request({ op: 'paramSet', trackId: 'A', param: 'osc1.level', value: i / 20 }, { gesture: 'g' }); await sleep(40); }
    const during = auto.status().saves;
    await auto.flush();
    auto.dispose();
    return during >= 2 || 'saves during the drag: ' + during;
  });
  await check('autosave: flush saves at once; with nothing changed it saves nothing', async () => {
    const store = createStore({ song: sampleSong('Flush'), defs });
    const auto = createAutosave({ library: lib, store, id: 'flush', delayMs: 5000, maxWaitMs: 10000 });
    store.request({ op: 'songSet', key: 'name', value: 'Flushed' });
    ok(await auto.flush(), 'flush');
    ok(auto.status().saves === 1 && !auto.status().dirty, 'not saved');
    ok(await auto.flush(), 'empty flush');
    const n = auto.status().saves;
    auto.dispose();
    ok(n === 1, 'empty flush saved');
    return (await lib.load('flush', defs)).song.name === 'Flushed';
  });
  await check('autosave: setId saves the newly opened song under its new id; the old one is kept', async () => {
    const store = createStore({ song: sampleSong('First'), defs });
    const auto = createAutosave({ library: lib, store, id: 'first', delayMs: 50, maxWaitMs: 1000 });
    store.request({ op: 'songSet', key: 'bpm', value: 90 });
    await auto.flush();
    store.replace(sampleSong('Second'));
    auto.setId('second');
    await sleep(200);
    auto.dispose();
    const a = (await lib.load('first', defs)).song;
    const b = (await lib.load('second', defs)).song;
    return a.name === 'First' && a.bpm === 90 && b && b.name === 'Second' || JSON.stringify([a && a.name, b && b.name]);
  });

  await check('autosave: a failed save keeps the changes as unsaved, keeps the reason, and tries again', async () => {
    let calls = 0;
    const flaky = {
      available: true,
      lastError: '',
      async save() { calls += 1; if (calls === 1) { flaky.lastError = 'full'; return false; } flaky.lastError = ''; return true; },
    };
    const store = createStore({ song: sampleSong('Flaky'), defs });
    const auto = createAutosave({ library: /** @type {any} */ (flaky), store, id: 'flaky', delayMs: 30, maxWaitMs: 1000, retryMs: 150 });
    store.request({ op: 'songSet', key: 'bpm', value: 98 });
    await sleep(90);
    const failed = auto.status();
    ok(calls === 1 && failed.dirty && failed.lastError === 'full' && failed.saves === 0, 'after the failure: ' + JSON.stringify(failed));
    await sleep(250);
    const st = auto.status();
    auto.dispose();
    return calls === 2 && !st.dirty && st.lastError === '' && st.saves === 1 || JSON.stringify(st);
  });

  // ---- no IndexedDB
  await check('no IndexedDB: the library says so, and nothing throws', async () => {
    const none = await openLibrary({ indexedDB: null });
    ok(none.available === false, 'available');
    ok((await none.list()).length === 0 && (await none.save('x', sampleSong('x'))) === false, 'list/save');
    ok((await none.load('x', defs)).error === 'unavailable' && (await none.remove('x')) === false, 'load/remove');
    const store = createStore({ song: sampleSong('Solo'), defs });
    const auto = createAutosave({ library: none, store, id: 'x', delayMs: 10, maxWaitMs: 50 });
    store.request({ op: 'songSet', key: 'bpm', value: 99 });
    await sleep(60);
    const flushed = await auto.flush();
    const st = auto.status();
    auto.dispose();
    return st.available === false && st.lastError === 'unavailable' && flushed === true && st.saves === 0 || JSON.stringify(st);
  });
  await check('blocked IndexedDB (throws on open, or never answers): falls back quietly', async () => {
    const throws = await openLibrary({ indexedDB: { open() { throw new Error('SecurityError'); } } });
    const t0 = Date.now();
    const hangs = await openLibrary({ indexedDB: { open() { return {}; } }, config: { openTimeoutMs: 150 } });
    const ms = Date.now() - t0;
    return throws.available === false && hangs.available === false && ms < 2000 || ms;
  });

  // ---- tidy up
  lib.close();
  await check('the check database is deleted afterwards', async () => {
    ok(await deleteDb(CHECK_DB), 'delete failed');
    const names = await dbNames();
    if (names === null) return true;
    return !names.includes(CHECK_DB) || 'still there: ' + names.join();
  });
  return results;
}
