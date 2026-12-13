// The checks for songFiles.js: song files, the browser library (IndexedDB) and autosave.
// They use their own database (CHECK_DB) and delete it at the end, so a real saved song is never touched.

import {
  songToFileText, songFromFileText, songFileName, makeDownload, readFile, openLibrary, createAutosave,
  FILE_KIND, FILE_EXT, LIBRARY_DB, collectSounds, soundsFromFile, distinctNames,
} from '../../songFiles.js';
import { openShelf, shelveSound, soundStates, SOUND_TEXT } from '../../soundShelf.js';
import { entryForPcm, pcmBytes, toBase64, fromBase64, canonicalFromChannels, pcmToChannels, bytesMatch } from '../../engine/sounds/pcm.js';
import { makeTestPcm } from './testSound.js';
import { createSong, createTrack, createPattern, createEffect, createSlotEffect, FORMAT } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { hashSong } from '../../song/hash.js';
import { REFUSAL_TEXT } from '../../song/validate.js';
import { CONVERT_TEXT, convertedNote } from '../../song/convert.js';
import { createStore } from '../../song/store.js';
import { fixtureDefs as defs } from '../songcheck/fixtureDefs.js';
import {
  cleanPreset, presetFromTrack, mineToText, mineFromText, readPresetFile, loadMine, saveMine, freeMineName,
  mineFileName, MINE_KEY, MINE_FILE_EXT,
} from '../../myPresets.js';

/** The database the checks use (never the real one). */
export const CHECK_DB = 'wavehouse-songs-check';
/** The sounds database the checks use (never the real one). */
export const CHECK_SOUNDS_DB = 'wavehouse-sounds-check';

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
  // One pattern for both instruments (with a colour and a row length), an empty pattern, blocks on two lanes.
  must({ op: 'patternAdd', pattern: createPattern('P1', 'One', 16, 5) });
  must({ op: 'patternAdd', pattern: createPattern('P2', '', 32) });
  must({ op: 'noteAdd', patternId: 'P1', trackId: 'A', note: { id: 'n1', start: 0, length: 24, pitch: 60, vel: 0.8 } });
  must({ op: 'noteAdd', patternId: 'P1', trackId: 'B', note: { id: 'n1', start: 24, length: 6, pitch: 36, vel: 1, chance: 0.5, repeat: 2 } });
  must({ op: 'rowSet', patternId: 'P1', trackId: 'B', pitch: 36, steps: 3 });
  must({ op: 'placeAdd', placement: { id: 'L1', patternId: 'P1', lane: 0, startStep: 0, lengthSteps: 32 } });
  must({ op: 'placeAdd', placement: { id: 'L2', patternId: 'P2', lane: 3, startStep: 16, offsetSteps: 4, name: 'Gap', color: 2 } });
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
      [JSON.stringify({ kind: FILE_KIND, format: FORMAT, song: Object.assign({}, s, { format: FORMAT + 1 }) }), 'newer'],
      [JSON.stringify({ kind: FILE_KIND, format: FORMAT, song: 'nope' }), 'broken'],
      [JSON.stringify({ kind: FILE_KIND, format: FORMAT, song: { format: FORMAT, tracks: [] } }), 'broken'],
    ];
    for (const [text, want] of cases) {
      const r = songFromFileText(text, defs);
      if (r.error !== want || r.song !== null) return 'for ' + String(text).slice(0, 40) + ' got "' + r.error + '"';
    }
    const big = songFromFileText(songToFileText(s, { playtest: '1' }), defs, { maxFileBytes: 100 });
    return big.error === 'tooBig' || big.error;
  });
  await check('a song made with an older play-test (format 4, 3, 2, 1 or none) opens converted (before the converter it was refused)', () => {
    const s = sampleSong('Old');
    const old3 = { format: 3, name: 'Old', bpm: 120, swing: 0, trackOrder: ['A'], tracks: { A: Object.assign({}, s.tracks.A, { slots: ['P1'] }) },
      patterns: { P1: { id: 'P1', trackId: 'A', name: 'One', lengthSteps: 16, notes: {}, rowSteps: {} } },
      placements: { L1: { id: 'L1', patternId: 'P1', trackId: 'A', startStep: 0, lengthSteps: 16 } }, markers: {}, master: { volume: 1, effects: [] } };
    // A format 4 song: the song of today with the master where it was before the mixer.
    const old4 = Object.assign(JSON.parse(JSON.stringify(s)), { format: 4, master: { volume: 1, effects: [] } });
    delete old4.mixer;
    const cases = [
      JSON.stringify({ kind: FILE_KIND, format: 4, song: old4 }),
      JSON.stringify(old4),
      JSON.stringify({ kind: FILE_KIND, format: 3, song: old3 }),
      JSON.stringify(old3),
      JSON.stringify({ kind: FILE_KIND, format: 2, song: Object.assign({}, old3, { format: 2 }) }),
      JSON.stringify({ kind: FILE_KIND, format: 1, song: Object.assign({}, old3, { format: 1 }) }),
      JSON.stringify({ kind: FILE_KIND, format: FORMAT, song: Object.assign({}, old3, { format: undefined }) }),
    ];
    const from = [4, 4, 3, 3, 2, 1, 1];
    for (let i = 0; i < cases.length; i++) {
      const r = songFromFileText(cases[i], defs);
      if (r.error !== '' || r.song === null || !r.converted || r.converted.from !== from[i] || r.song.format !== FORMAT) return 'for ' + cases[i].slice(0, 50) + ' got "' + r.error + '"';
    }
    // The old refusal sentence stays for recorded edit lists of an older format.
    return REFUSAL_TEXT.old === 'This song was made with an older play-test and cannot be opened in this one.' || REFUSAL_TEXT.old;
  });
  await check('a song file keeps every part of the song: both instruments in one pattern, the empty pattern, colours, row lengths, lanes, the mixer', () => {
    const s = sampleSong('Whole');
    applyEdit(s, { op: 'trackSet', trackId: 'A', key: 'mixer', value: 2 }, defs);
    applyEdit(s, { op: 'mixSet', mixer: 2, key: 'name', value: 'Bus' }, defs);
    applyEdit(s, { op: 'mixFxPut', mixer: 2, slot: 3, effect: Object.assign(createSlotEffect(defs, 'delay', 'mx1'), { mix: 0.4 }) }, defs);
    applyEdit(s, { op: 'mixFxPut', mixer: 0, slot: 1, effect: createSlotEffect(defs, 'delay', 'mx2') }, defs);
    const r = songFromFileText(songToFileText(s, { playtest: '1' }), defs);
    if (r.error !== '' || hashSong(r.song) !== hashSong(s)) return 'hash differs: ' + r.error;
    const p = r.song.patterns.P1;
    return r.song.patternOrder.join() === 'P1,P2' && p.color === 5 && !!p.parts.A.notes.n1 && p.parts.B.notes.n1.repeat === 2 && p.parts.B.rowSteps['36'] === 3
      && Object.keys(r.song.patterns.P2.parts).length === 0 && r.song.placements.L2.lane === 3 && r.song.placements.L2.offsetSteps === 4
      && r.song.placements.L2.name === 'Gap' && r.song.placements.L2.color === 2 && r.song.tracks.A.mixer === 2 && r.song.mixer[2].name === 'Bus'
      && r.song.mixer[2].slots[3].mix === 0.4 && r.song.mixer[2].slots[2] === null && r.song.mixer[0].slots[1].id === 'mx2' || JSON.stringify(r.song.patterns);
  });
  await check('a format 6 file keeps a sampler with its sound and params, and a kit pad that plays a bank sound; a sound the play-test does not know is dropped on opening', () => {
    const s = sampleSong('Sampler');
    applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'sampler', 'S1', 'Chop', 4) }, defs);
    applyEdit(s, { op: 'trackSet', trackId: 'S1', key: 'sound', value: { kind: 'builtin', id: 'thud' } }, defs);
    applyEdit(s, { op: 'paramSet', trackId: 'S1', param: 'loop.mode', value: 2 }, defs);
    applyEdit(s, { op: 'padSound', trackId: 'B', pad: 'snare', sound: { kind: 'builtin', id: 'tone' } }, defs);
    const r = songFromFileText(songToFileText(s, { playtest: '1' }), defs);
    if (r.error !== '' || hashSong(r.song) !== hashSong(s)) return 'hash differs: ' + r.error;
    const raw = JSON.parse(songToFileText(s, { playtest: '1' }));
    raw.song.tracks.S1.sound = { kind: 'builtin', id: 'not-in-this-play-test' };
    const r2 = songFromFileText(JSON.stringify(raw), defs);
    return r.song.tracks.S1.kind === 'sampler' && r.song.tracks.S1.sound.id === 'thud' && r.song.tracks.S1.params['loop.mode'] === 2
      && r.song.tracks.B.padSounds.snare.id === 'tone' && r2.error === '' && r2.song.tracks.S1.sound === null || JSON.stringify(r2.song && r2.song.tracks.S1);
  });
  await check('a damaged song in a file is repaired on opening', () => {
    const s = sampleSong('Damaged');
    s.tracks.A.params['filter1.cutoff'] = 1e9;
    s.placements.L9 = { id: 'L9', patternId: 'nope', lane: 0, startStep: 0, lengthSteps: 4 };
    s.patterns.P1.parts.GONE = { notes: { x: { id: 'x', start: 0, length: 6, pitch: 60 } }, rowSteps: {} };
    const r = songFromFileText(songToFileText(s, { playtest: '1' }), defs);
    return r.error === '' && r.song.tracks.A.params['filter1.cutoff'] === 20000 && !r.song.placements.L9 && !r.song.patterns.P1.parts.GONE && !!r.song.patterns.P1.parts.A;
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
  await check('stem file names never meet (Fable review, finding 8): "Bass", "bass", "Bass (2)" give three different names, case ignored', () => {
    const got = distinctNames(['Bass', 'bass', 'Bass (2)', 'Lead', 'Bass']);
    const low = got.map((n) => n.toLowerCase());
    ok(new Set(low).size === got.length, 'the same name twice: ' + got.join(' | '));
    return got[0] === 'Bass' && got[3] === 'Lead' || got.join(' | ');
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
  await check('a song kept in the library by play-test 0.003 (format 3) loads converted; its entry stays in the library exactly as it was', async () => {
    const s = sampleSong('Old');
    const old3 = { format: 3, name: 'Kept', bpm: 120, swing: 0, trackOrder: ['A'], tracks: { A: Object.assign({}, s.tracks.A, { slots: ['P1'] }) },
      patterns: { P1: { id: 'P1', trackId: 'A', name: 'Pattern 1', lengthSteps: 16, notes: { n1: { id: 'n1', start: 0, length: 6, pitch: 60, vel: 1, chance: 1, repeat: 1 } }, rowSteps: {} } },
      placements: { L1: { id: 'L1', patternId: 'P1', trackId: 'A', startStep: 0, lengthSteps: 16, offsetSteps: 0, name: '', color: -1 } }, markers: {}, master: { volume: 1, effects: [] } };
    // Stored the way 0.003's library.save stored it: the song file's text under 'songs', a summary under 'meta'.
    const text = JSON.stringify({ kind: FILE_KIND, format: 3, playtest: '0.003', name: 'Kept', savedAt: new Date(1000).toISOString(), song: old3 });
    const db = await new Promise((resolve, reject) => { const req = indexedDB.open(CHECK_DB); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
    await new Promise((resolve, reject) => {
      const tx = /** @type {IDBDatabase} */ (db).transaction(['songs', 'meta'], 'readwrite');
      tx.objectStore('songs').put({ id: 'old3', text });
      tx.objectStore('meta').put({ id: 'old3', name: 'Kept', savedAt: 1000, bytes: text.length });
      tx.oncomplete = () => resolve(null); tx.onerror = () => reject(tx.error);
    });
    /** @type {IDBDatabase} */ (db).close();
    const r = await lib.load('old3', defs);
    ok(r.error === '' && !!r.song && !!r.converted && r.converted.from === 3 && r.song.name === 'Kept (from 0.003)', 'load: ' + r.error);
    const again = await lib.load('old3', defs);
    ok(hashSong(again.song) === hashSong(r.song), 'a second load converts to another song');
    const entry = (await lib.list()).find((e) => e.id === 'old3');
    // The entry is untouched: loading never writes (the screens open the copy under a new id).
    const db2 = await new Promise((resolve, reject) => { const req = indexedDB.open(CHECK_DB); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
    const rec = await new Promise((resolve, reject) => { const g = /** @type {IDBDatabase} */ (db2).transaction('songs', 'readonly').objectStore('songs').get('old3'); g.onsuccess = () => resolve(g.result); g.onerror = () => reject(g.error); });
    /** @type {IDBDatabase} */ (db2).close();
    ok(!!entry && entry.name === 'Kept' && entry.savedAt === 1000, 'entry ' + JSON.stringify(entry));
    const kept = /** @type {any} */ (rec).text === text;
    ok(await lib.remove('old3'), 'clean up');
    return kept || 'the stored text changed';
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

  // ---- players' own sounds (song format 7)
  const pcmA = makeTestPcm(0.5, 44100, 2, 7);
  const pcmB = makeTestPcm(10, 48000, 2, 9); // the biggest a sound can be: 10 s of stereo at 48000 = 1.92 MB
  const madeA = await entryForPcm(pcmA, 'Test A');
  const madeB = await entryForPcm(pcmB, 'Test B');
  /**
   * A sample song that plays both test sounds: a kit pad plays A, a sampler plays B.
   * @returns {any}
   */
  const songWithSounds = () => {
    const s = sampleSong('With sounds');
    /** @param {Object} e */
    const must = (e) => { if (applyEdit(s, e, defs) === null) throw new Error('fixture edit refused ' + JSON.stringify(e).slice(0, 80)); };
    must({ op: 'soundAdd', id: madeA.id, sound: madeA.entry });
    must({ op: 'soundAdd', id: madeB.id, sound: madeB.entry });
    must({ op: 'padSound', trackId: 'B', pad: 'kick', sound: { kind: 'file', id: madeA.id } });
    must({ op: 'trackAdd', track: Object.assign(createTrack(defs, 'sampler', 'C', 'Mine', 3), { sound: { kind: 'file', id: madeB.id } }) });
    return s;
  };
  await check('the canonical form: a test sound gets a 64-digit SHA-256 whose start is its id; the same samples give the same id, others another', async () => {
    const again = await entryForPcm(makeTestPcm(0.5, 44100, 2, 7), 'Another name');
    const other = await entryForPcm(makeTestPcm(0.5, 44100, 2, 8), 'Test A');
    ok(/^[0-9a-f]{64}$/.test(madeA.entry.hash) && madeA.id === madeA.entry.hash.slice(0, 32), 'hash ' + madeA.entry.hash);
    ok(again.id === madeA.id && other.id !== madeA.id, 'ids');
    ok(madeA.entry.bytes === 0.5 * 44100 * 2 * 2 && madeB.entry.bytes === 1920000, 'bytes ' + madeA.entry.bytes + ' ' + madeB.entry.bytes);
    // The rate and channels are part of what is hashed: the same numbers at another rate are another sound.
    const otherRate = await entryForPcm(Object.assign({}, pcmA, { rate: 48000 }), 'x');
    return otherRate.id !== madeA.id;
  });
  await check('the canonical form from decoded numbers: equal sides become mono, too long or too big is refused with a plain sentence, 96000 is brought down to 48000', () => {
    const left = new Float32Array(1000).map((_, i) => Math.sin(i / 10) * 0.5);
    const mono = canonicalFromChannels([left, left.slice()], 44100, defs.limits);
    ok(mono.pcm !== null && mono.pcm.channels === 1 && mono.pcm.frames === 1000, 'mono');
    // Back to numbers and in again gives the very same samples.
    const back = canonicalFromChannels(pcmToChannels(/** @type {any} */ (mono.pcm)), 44100, defs.limits);
    ok(back.pcm !== null && back.pcm.data.every((v, i) => v === /** @type {any} */ (mono.pcm).data[i]), 'not the same after a round trip');
    const long = canonicalFromChannels([new Float32Array(44100 * 12 + 50)], 44100, defs.limits);
    ok(long.pcm === null && long.refusal === 'This file is 12 seconds long. A sound can be at most 10 seconds: shorten it and load it again.', long.refusal);
    const hi = canonicalFromChannels([new Float32Array(96000).map((_, i) => Math.sin(i / 20))], 96000, defs.limits);
    ok(hi.pcm !== null && hi.pcm.rate === 48000 && hi.pcm.frames === 48000 && hi.resampledFrom === 96000, 'resample ' + JSON.stringify(hi.pcm && hi.pcm.frames));
    const small = canonicalFromChannels([new Float32Array(30000)], 48000, { maxSoundSeconds: 10, maxSoundBytes: 50000 });
    ok(small.pcm === null && /too big as a sound/.test(small.refusal), small.refusal);
    const empty = canonicalFromChannels([new Float32Array(0)], 48000, defs.limits);
    const slow = canonicalFromChannels([new Float32Array(100)], 4000, defs.limits);
    return empty.refusal === 'This file has no sound in it.' && /at least 8000/.test(slow.refusal) || empty.refusal + ' / ' + slow.refusal;
  });
  await check('base64: bytes come back exactly (every length 0..7 and a big sound); junk is refused', () => {
    for (let n = 0; n < 8; n++) {
      const b = new Uint8Array(n).map((_, i) => (i * 97 + 13) & 255);
      const back = fromBase64(toBase64(b));
      ok(back !== null && back.length === n && back.every((v, i) => v === b[i]), 'length ' + n);
    }
    const big = pcmBytes(pcmB);
    const back = fromBase64(toBase64(big));
    ok(back !== null && back.length === big.length && back.every((v, i) => v === big[i]), 'big');
    return fromBase64('abc') === null && fromBase64('ab$=') === null && fromBase64(5) === null && fromBase64('====') === null;
  });
  await check('a song file carries its sounds: the round trip gives the same song and the same samples, checked against the table', async () => {
    const s = songWithSounds();
    const text = songToFileText(s, { playtest: '1' }, { [madeA.id]: pcmBytes(pcmA), [madeB.id]: pcmBytes(pcmB), notInSong: new Uint8Array(4) });
    const head = JSON.parse(text);
    ok(Object.keys(head.sounds).sort().join() === [madeA.id, madeB.id].sort().join(), 'the sounds section: ' + Object.keys(head.sounds).join());
    const r = songFromFileText(text, defs);
    ok(r.error === '' && r.song !== null && hashSong(r.song) === hashSong(s), 'song ' + r.error);
    const got = await soundsFromFile(r.fileSounds, /** @type {any} */ (r.song));
    ok(got.bad.length === 0 && got.missing.length === 0, JSON.stringify(got.bad) + JSON.stringify(got.missing));
    const a = got.sounds[madeA.id];
    const b = got.sounds[madeB.id];
    return a.length === madeA.entry.bytes && b.length === 1920000 && a.every((v, i) => v === pcmBytes(pcmA)[i]) && b.every((v, i) => v === pcmBytes(pcmB)[i]);
  });
  await check('the size a sound adds to a song file: base64, about a third more than its samples (10 s of stereo: 1.92 MB of samples, about 2.56 MB of text)', () => {
    const s = songWithSounds();
    const plain = songToFileText(s, { playtest: '1' }).length;
    const withB = songToFileText(s, { playtest: '1' }, { [madeB.id]: pcmBytes(pcmB) }).length;
    const added = withB - plain;
    return added > 2560000 && added < 2560100 || 'added ' + added;
  });
  await check('a tampered sound in a file is refused (left out: missing), and the song still opens; a sound left out of the file is missing', async () => {
    const s = songWithSounds();
    const bytesA = pcmBytes(pcmA).slice();
    bytesA[1001] ^= 1; // one bit
    const text = songToFileText(s, { playtest: '1' }, { [madeA.id]: bytesA });
    const r = songFromFileText(text, defs);
    ok(r.song !== null, 'the song did not open');
    const got = await soundsFromFile(r.fileSounds, /** @type {any} */ (r.song));
    ok(got.bad.join() === madeA.id && got.missing.join() === madeB.id && Object.keys(got.sounds).length === 0, JSON.stringify([got.bad, got.missing]));
    // Junk in place of a sound, a sound too long for its entry, a section that is not an object.
    const junk = JSON.parse(text);
    junk.sounds[madeA.id] = 'not base64!';
    junk.sounds[madeB.id] = toBase64(new Uint8Array(1920000 + 30));
    const r2 = songFromFileText(JSON.stringify(junk), defs);
    const got2 = await soundsFromFile(r2.fileSounds, /** @type {any} */ (r2.song));
    const r3 = songFromFileText(JSON.stringify(Object.assign(junk, { sounds: [1, 2] })), defs);
    const got3 = await soundsFromFile(r3.fileSounds, /** @type {any} */ (r3.song));
    return got2.bad.length === 2 && got3.missing.length === 2 && r3.song !== null;
  });
  await check('a song file of format 6 (made before players\' own sounds) opens converted, with an empty table of sounds and the same music', () => {
    const s = sampleSong('Six');
    const six = Object.assign(JSON.parse(JSON.stringify(s)), { format: 6 });
    delete six.sounds;
    const a = songFromFileText(JSON.stringify({ kind: FILE_KIND, format: 6, song: six }), defs);
    const b = songFromFileText(JSON.stringify(six), defs);
    // On its way it passed format 8 to 9 as well: it keeps the old pan law.
    const same = !!a.song && JSON.stringify(Object.assign({}, a.song, { name: '' })) === JSON.stringify(Object.assign({}, s, { name: '', panLaw: 'old' }));
    return a.error === '' && b.error === '' && !!a.converted && a.converted.from === 6 && same && a.song.name === 'Six (from 0.003)' || a.error + ' ' + b.error;
  });
  await check('a song file of format 7 (play-tests 0.004 and 0.005, made before mixer routes) opens converted: every mixer track into the master, the same music, named after the play-test in its header', () => {
    const s = sampleSong('Seven');
    const seven = Object.assign(JSON.parse(JSON.stringify(s)), { format: 7 });
    for (const mt of seven.mixer) delete mt.routes;
    const a = songFromFileText(JSON.stringify({ kind: FILE_KIND, format: 7, playtest: '0.005', name: 'Seven', song: seven }), defs);
    const b = songFromFileText(JSON.stringify(seven), defs);
    // On its way it passed format 8 to 9 as well: it keeps the old pan law.
    const same = !!a.song && JSON.stringify(Object.assign({}, a.song, { name: '' })) === JSON.stringify(Object.assign({}, s, { name: '', panLaw: 'old' }));
    const routes = !!a.song && a.song.mixer.every((/** @type {any} */ mt, /** @type {number} */ n) => JSON.stringify(mt.routes) === (n === 0 ? '[]' : '[{"to":0,"amount":1}]'));
    return a.error === '' && b.error === '' && !!a.converted && a.converted.from === 7 && same && routes && a.song.name === 'Seven (from 0.005)' &&
      !!b.song && b.song.name === 'Seven (from 0.004)' || a.error + ' ' + b.error + ' ' + (a.song && a.song.name);
  });
  await check('the recorded format 7 song (tools/oldsongs/song7.json, mixer tracks with slots, pans and a mute) opens from a song file, converted, with every mixer setting kept', async () => {
    const res = await fetch(new URL('../oldsongs/song7.json', import.meta.url), { cache: 'no-store' });
    if (!res.ok) return 'song7.json could not be read';
    const raw = await res.json();
    const r = songFromFileText(JSON.stringify({ kind: FILE_KIND, format: 7, playtest: '0.005', name: raw.name, song: raw }), defs);
    const s = /** @type {any} */ (r.song);
    if (!s || !r.converted) return 'not opened converted: ' + r.error;
    const kept = s.mixer.every((/** @type {any} */ mt, /** @type {number} */ n) => {
      const a = Object.assign({}, mt);
      delete a.routes;
      // The check defs have fewer mixer tracks and slots than the game's: compare what both have.
      const b = raw.mixer[n];
      return a.volume === b.volume && a.pan === b.pan && a.mute === b.mute && a.name === b.name;
    });
    return kept && s.name === 'Mixed down (from 0.005)' && s.format === FORMAT || 'kept ' + kept + ', ' + s.name;
  });
  await check('a song file of format 8 (the builds after 0.005, made before the pan law) opens converted: the old pan law, every note in the middle with its own release and no slide, the same music', () => {
    const s = sampleSong('Eight');
    const eight = Object.assign(JSON.parse(JSON.stringify(s)), { format: 8 });
    delete eight.panLaw;
    for (const p of Object.values(eight.patterns)) for (const part of Object.values(/** @type {any} */ (p).parts)) for (const n of Object.values(/** @type {any} */ (part).notes)) { delete n.pan; delete n.release; delete n.slide; }
    const a = songFromFileText(JSON.stringify({ kind: FILE_KIND, format: 8, playtest: '0.005', name: 'Eight', song: eight }), defs);
    const same = !!a.song && JSON.stringify(Object.assign({}, a.song, { name: '' })) === JSON.stringify(Object.assign({}, s, { name: '', panLaw: 'old' }));
    return a.error === '' && !!a.converted && a.converted.from === 8 && same && a.song.name === 'Eight (from 0.005)' && a.song.panLaw === 'old' || a.error + ' ' + (a.song && a.song.name);
  });
  await check('the recorded format 8 song (tools/oldsongs/song8.json, pans everywhere, a sampler, a route) opens from a song file, converted, with the old pan law and every pan kept', async () => {
    const res = await fetch(new URL('../oldsongs/song8.json', import.meta.url), { cache: 'no-store' });
    if (!res.ok) return 'song8.json could not be read';
    const raw = await res.json();
    const r = songFromFileText(JSON.stringify({ kind: FILE_KIND, format: 8, playtest: '0.005', name: raw.name, song: raw }), defs);
    const s = /** @type {any} */ (r.song);
    if (!s || !r.converted) return 'not opened converted: ' + r.error;
    // The check defs have fewer mixer tracks than the game's: compare what both have.
    const kept = s.mixer.every((/** @type {any} */ mt, /** @type {number} */ n) => mt.pan === raw.mixer[n].pan && mt.volume === raw.mixer[n].volume) &&
      s.trackOrder.every((/** @type {string} */ id) => s.tracks[id].pan === raw.tracks[id].pan);
    return kept && s.panLaw === 'old' && s.name === 'Panned about (from 0.005)' && s.format === FORMAT || 'kept ' + kept + ', ' + s.name + ', ' + s.panLaw;
  });
  await check('a song file of format 9 (the builds after 0.005, made before automation) opens converted: no automation clips, the same music', () => {
    const s = sampleSong('Nine');
    const nine = Object.assign(JSON.parse(JSON.stringify(s)), { format: 9 });
    delete nine.autos;
    const a = songFromFileText(JSON.stringify({ kind: FILE_KIND, format: 9, playtest: '0.005', name: 'Nine', song: nine }), defs);
    const same = !!a.song && JSON.stringify(Object.assign({}, a.song, { name: '' })) === JSON.stringify(Object.assign({}, s, { name: '' }));
    return a.error === '' && !!a.converted && a.converted.from === 9 && same && a.song.name === 'Nine (from 0.005)' && JSON.stringify(a.song.autos) === '{}' || a.error + ' ' + (a.song && a.song.name);
  });
  await check('the recorded format 9 song (tools/oldsongs/song9.json, the even pan law, notes with their own pan, release and slide) opens from a song file, converted, with every note value kept', async () => {
    const res = await fetch(new URL('../oldsongs/song9.json', import.meta.url), { cache: 'no-store' });
    if (!res.ok) return 'song9.json could not be read';
    const raw = await res.json();
    const r = songFromFileText(JSON.stringify({ kind: FILE_KIND, format: 9, playtest: '0.005', name: raw.name, song: raw }), defs);
    const s = /** @type {any} */ (r.song);
    if (!s || !r.converted) return 'not opened converted: ' + r.error;
    const n = s.patterns.b2 && s.patterns.b2.parts.bass ? s.patterns.b2.parts.bass.notes.b2c : null;
    return s.panLaw === 'even' && !!n && n.slide === 250 && n.release === 0.5 && n.pan === 0.4 && s.name === 'Even and sliding (from 0.005)' && s.format === FORMAT || JSON.stringify(n) + ' ' + s.name;
  });
  // Item 69: the arpeggiator (song format 11).
  await check('a song file of format 10 (play-test 0.006, made before the arpeggiator) opens converted: every arp Off, the same music', () => {
    const s = sampleSong('Ten');
    const ten = Object.assign(JSON.parse(JSON.stringify(s)), { format: 10 });
    for (const t of Object.values(ten.tracks)) delete /** @type {any} */ (t).arp;
    const a = songFromFileText(JSON.stringify({ kind: FILE_KIND, format: 10, playtest: '0.006', name: 'Ten', song: ten }), defs);
    const same = !!a.song && JSON.stringify(Object.assign({}, a.song, { name: '' })) === JSON.stringify(Object.assign({}, s, { name: '' }));
    return a.error === '' && !!a.converted && a.converted.from === 10 && same && a.song.name === 'Ten (from 0.006)' &&
      Object.values(a.song.tracks).every((/** @type {any} */ t) => t.arp && t.arp.mode === 0) || a.error + ' ' + (a.song && a.song.name);
  });
  await check('the recorded format 10 song (tools/oldsongs/song10.json, four automation clips) opens from a song file, converted, with every clip kept and every arp Off', async () => {
    const res = await fetch(new URL('../oldsongs/song10.json', import.meta.url), { cache: 'no-store' });
    if (!res.ok) return 'song10.json could not be read';
    const raw = await res.json();
    const r = songFromFileText(JSON.stringify({ kind: FILE_KIND, format: 10, playtest: '0.006', name: raw.name, song: raw }), defs);
    const s = /** @type {any} */ (r.song);
    if (!s || !r.converted) return 'not opened converted: ' + r.error;
    return Object.keys(s.autos).length === Object.keys(raw.autos).length && Object.values(s.tracks).every((/** @type {any} */ t) => t.arp.mode === 0) &&
      s.name === 'Moving parts (from 0.006)' && s.format === FORMAT || s.name;
  });
  await check('a song file with arps on keeps every setting through saving and opening', () => {
    const s = sampleSong('Arps');
    const ids = Object.keys(s.tracks).filter((id) => s.tracks[id].kind !== 'drums');
    if (!ids.length) return 'the sample song has no synth or sampler';
    for (const id of ids) s.tracks[id].arp = { mode: 4, time: 3, gate: 0.3, range: 3, repeat: 2, slide: 0.4, chord: 2 };
    const a = songFromFileText(songToFileText(s, { playtest: '0.042' }), defs);
    return a.error === '' && !!a.song && ids.every((id) => JSON.stringify(a.song.tracks[id].arp) === JSON.stringify(s.tracks[id].arp)) || a.error + ' ' + (a.song && JSON.stringify(a.song.tracks[ids[0]].arp));
  });
  await check('a song file with automation keeps every clip, point and block through saving and opening', () => {
    const s = sampleSong('Moving');
    s.autos.AX = { id: 'AX', name: 'Sweep', color: 3, lengthSteps: 32, target: { kind: 'mix', id: '1', sub: '', param: 'pan' },
      points: { p1: { id: 'p1', tick: 0, value: 0, tension: 0.5 }, p2: { id: 'p2', tick: 700, value: 1, tension: 0 } } };
    s.placements.BX = { id: 'BX', patternId: 'AX', lane: 1, startStep: 16, lengthSteps: 64, offsetSteps: 4, name: '', color: -1, muted: false };
    const text = songToFileText(s, { playtest: '0.042' });
    const a = songFromFileText(text, defs);
    return a.error === '' && !!a.song && JSON.stringify(a.song.autos) === JSON.stringify(s.autos) && JSON.stringify(a.song.placements.BX) === JSON.stringify(s.placements.BX) || a.error;
  });
  await check('an old song file opens as "<name> (from <play-test>)", taking the play-test its header names (0.002 saved format 3 too); the sentence names it and the clip grid', () => {
    const s = sampleSong('Old');
    const old3 = { format: 3, name: 'Night drive', bpm: 120, swing: 0, trackOrder: ['A'], tracks: { A: Object.assign({}, s.tracks.A, { slots: ['P1', '', 'P1'] }) },
      patterns: { P1: { id: 'P1', trackId: 'A', name: 'Pattern 1', lengthSteps: 16, notes: { n1: { id: 'n1', start: 0, length: 6, pitch: 60, vel: 1 } }, rowSteps: {} } },
      placements: { L1: { id: 'L1', patternId: 'P1', trackId: 'A', startStep: 4, lengthSteps: 16 } }, markers: {}, master: { volume: 0.5, effects: [] } };
    const a = songFromFileText(JSON.stringify({ kind: FILE_KIND, format: 3, playtest: '0.002', name: 'Night drive', song: old3 }), defs);
    const b = songFromFileText(JSON.stringify(old3), defs);
    if (!a.song || !b.song || !a.converted || !b.converted) return a.error + ' ' + b.error;
    const note = convertedNote(a.converted.oldName, a.song.name, a.converted.from, a.converted.report, a.converted.playtest);
    return a.song.name === 'Night drive (from 0.002)' && b.song.name === 'Night drive (from 0.003)' && a.converted.report.clips === 2 &&
      note.includes('play-test 0.002') && note.includes('2 clips are kept as patterns') && a.song.placements.L1.lane === 0 && a.song.mixer[0].volume === 0.5 || a.song.name + ' / ' + note;
  });
  await check('a damaged old song file is refused with a sentence that says why ("failed"), never half opened', () => {
    const cases = [
      JSON.stringify({ kind: FILE_KIND, format: 3, song: { format: 3, tracks: 7, trackOrder: [] } }),
      JSON.stringify({ kind: FILE_KIND, format: 2, song: { format: 2, tracks: {}, trackOrder: 'A' } }),
      JSON.stringify({ kind: FILE_KIND, format: 1, song: { format: 1, name: 'x' } }),
    ];
    for (const text of cases) {
      const r = songFromFileText(text, defs);
      if (r.error !== 'failed' || r.song !== null) return 'for ' + text.slice(0, 60) + ' got "' + r.error + '"';
    }
    return CONVERT_TEXT.failed.startsWith('This song from an older play-test') || CONVERT_TEXT.failed;
  });
  const shelf = await openShelf({ dbName: CHECK_SOUNDS_DB });
  await check('the sound shelf opens (its own check database) and keeps a sound across a reopen', async () => {
    ok(shelf.available, 'not available');
    await shelf.keep(madeA.id, madeA.entry, pcmA);
    ok(shelf.has(madeA.id), 'not kept');
    const again = await openShelf({ dbName: CHECK_SOUNDS_DB });
    ok(again.has(madeA.id), 'not there after a reopen');
    const pcm = await again.pcm(madeA.id, madeA.entry);
    again.close();
    return !!pcm && pcm.frames === pcmA.frames && pcm.channels === 2 && pcm.data.every((v, i) => v === pcmA.data[i]);
  });
  await check('the shelf takes bytes from elsewhere only when they match the table (size and SHA-256); a wrong one is not kept', async () => {
    const wrong = pcmBytes(pcmB).slice();
    wrong[5] ^= 128;
    ok(await shelf.receive(madeB.id, madeB.entry, wrong) === false && !shelf.has(madeB.id), 'a wrong sound was kept');
    ok(await shelf.receive(madeB.id, madeB.entry, pcmBytes(pcmB).slice(0, 100)) === false, 'a short one was kept');
    ok(await shelf.receive(madeB.id, madeB.entry, pcmBytes(pcmB)) === true && shelf.has(madeB.id), 'the right one was not kept');
    return await bytesMatch(madeB.id, madeB.entry, /** @type {Uint8Array} */ (await shelf.read(madeB.id)));
  });
  await check('collectSounds takes what the shelf has; a song file made from it opens whole; soundStates says here / missing', async () => {
    const s = songWithSounds();
    const got = await collectSounds(s, shelf);
    ok(Object.keys(got.sounds).length === 2 && got.missing.length === 0, 'collect');
    const d = makeDownload(s, '1', got.sounds);
    const r = await readFile(new File([d.blob], d.name), defs);
    ok(r.song !== null && hashSong(r.song) === hashSong(s), 'readFile');
    const back = await soundsFromFile(r.fileSounds, /** @type {any} */ (r.song));
    ok(back.bad.length === 0 && Object.keys(back.sounds).length === 2, 'sounds');
    const states = soundStates(s, { has: (id) => id === madeA.id }, null, '');
    ok(states.length === 2 && states.find((x) => x.id === madeA.id).state === 'here', 'here');
    const b = states.find((x) => x.id === madeB.id);
    return b.state === 'missing' && b.why === 'noRoom' && b.users.length === 1 && b.seconds === 10 || JSON.stringify(b);
  });
  await check('shelveSound: a new sound gives one soundAdd, the same sound again gives none; a full song refuses with a sentence', async () => {
    const s = sampleSong('Shelve');
    const first = await shelveSound(shelf, s, defs.limits, pcmA, 'Kick');
    ok(first.refusal === '' && first.edit !== null && first.id === madeA.id, 'first');
    ok(applyEdit(s, first.edit, defs) !== null, 'its edit');
    const second = await shelveSound(shelf, s, defs.limits, pcmA, 'Kick again');
    ok(second.refusal === '' && second.edit === null && second.id === madeA.id, 'second');
    const full = await shelveSound(shelf, s, Object.assign({}, defs.limits, { maxSounds: 1 }), pcmB, 'B');
    const heavy = await shelveSound(shelf, s, Object.assign({}, defs.limits, { maxSoundsTotalBytes: 100000 }), pcmB, 'B');
    return full.refusal === SOUND_TEXT.songFull && heavy.refusal === SOUND_TEXT.songFullBytes;
  });
  await check('the library lists a saved song\'s sounds; prune lets go of sounds no song keeps', async () => {
    const s = songWithSounds();
    ok(await lib.save('withsounds', s), 'save');
    const entry = (await lib.list()).find((e) => e.id === 'withsounds');
    ok(!!entry && entry.sounds.slice().sort().join() === [madeA.id, madeB.id].sort().join(), 'entry ' + JSON.stringify(entry));
    const gone = await shelf.prune(new Set([madeA.id]));
    ok(gone === 1 && shelf.has(madeA.id) && !shelf.has(madeB.id), 'prune ' + gone);
    const again = await openShelf({ dbName: CHECK_SOUNDS_DB });
    const ids = again.ids();
    again.close();
    await lib.remove('withsounds');
    return ids.join() === madeA.id || ids.join();
  });
  await check('no IndexedDB: the shelf keeps sounds for this visit only, and says so', async () => {
    const none = await openShelf({ indexedDB: null });
    await none.keep(madeA.id, madeA.entry, pcmA);
    const pcm = await none.pcm(madeA.id, madeA.entry);
    return none.available === false && none.has(madeA.id) && !!pcm && pcm.frames === pcmA.frames;
  });
  shelf.close();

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

  // ---- batch 3 (item 22 L): the player's own presets (myPresets.js). Never trusted: every preset,
  // from storage or from a file, passes the song's own rules or is left out.
  await check('batch 3: an instrument saved as my preset keeps every param, its routes and LFO shapes; its file text reads back the same', () => {
    const s = createSong(defs);
    ok(applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'S', 'Lead', 1) }, defs) !== null, 'trackAdd');
    ok(applyEdit(s, { op: 'paramSet', trackId: 'S', param: 'filter1.cutoff', value: 1234 }, defs) !== null, 'paramSet');
    s.tracks.S.mods = [{ id: 'm1', source: 'lfo1', target: 'filter1.cutoff', amount: 0.5, curve: 0, via: '', way: '' }];
    const made = presetFromTrack(s.tracks.S, '  My  Lead\n ', defs, { id: 'abc1', tag: 'lead', now: Date.UTC(2026, 11, 10) });
    ok(!!made.preset && !made.soundLeft, 'made');
    const p = /** @type {any} */ (made.preset);
    ok(p.name === 'My Lead' && p.kind === 'synth' && p.tag === 'lead' && p.id === 'abc1' && p.savedAt === '2026-12-10T00:00:00.000Z', JSON.stringify([p.name, p.tag, p.id, p.savedAt]));
    ok(JSON.stringify(Object.keys(p.params).sort()) === JSON.stringify(Object.keys(s.tracks.S.params).sort()) && p.params['filter1.cutoff'] === 1234, 'params');
    ok(p.mods.length === 1 && p.mods[0].target === 'filter1.cutoff' && p.lfos.length === s.tracks.S.lfos.length, 'mods/lfos');
    const text = mineToText([p], true);
    const back = mineFromText(text, defs);
    return back.error === '' && back.refused === 0 && JSON.stringify(back.presets[0]) === JSON.stringify(p) || JSON.stringify(back).slice(0, 300);
  });
  await check('item 135: a sound kept in My sounds keeps its drawn Velocity and Note curves (file text reads back the same); plain curves and old sounds without curves are kept as before', () => {
    const s = createSong(defs);
    ok(applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'S', 'Lead', 1) }, defs) !== null, 'trackAdd');
    const plain = presetFromTrack(s.tracks.S, 'Plain', defs);
    ok(!!plain.preset && !('curves' in /** @type {any} */ (plain.preset)), 'plain curves are left out: ' + JSON.stringify(plain.preset && /** @type {any} */ (plain.preset).curves));
    const n = (defs.synth.curves || []).length;
    // The check's defs (fixtureDefs) have one curve; the game's have two (Velocity, Note): every one is drawn.
    ok(n >= 1, 'the synth has a drawn curve (' + n + ')');
    ok(applyEdit(s, { op: 'curveSet', trackId: 'S', index: 0, shape: { points: [{ x: 0, y: 0 }, { x: 0.5, y: 0.8, curve: -0.4 }, { x: 1, y: 1 }] } }, defs) !== null, 'curveSet velocity');
    if (n > 1) ok(applyEdit(s, { op: 'curveSet', trackId: 'S', index: 1, shape: { points: [{ x: 0, y: 1 }, { x: 1, y: 0.2 }] } }, defs) !== null, 'curveSet note');
    const drawn = JSON.stringify(s.tracks.S.curves);
    const made = /** @type {any} */ (presetFromTrack(s.tracks.S, 'Drawn', defs).preset);
    ok(!!made && JSON.stringify(made.curves) === drawn, 'kept: ' + JSON.stringify(made && made.curves).slice(0, 200));
    const back = mineFromText(mineToText([made], true), defs);
    ok(back.error === '' && JSON.stringify(/** @type {any} */ (back.presets[0]).curves) === drawn, 'read back');
    // Loaded onto another synth (the edit a load makes: patchLoad with the preset's curves).
    ok(applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'T', 'Other', 2) }, defs) !== null, 'trackAdd T');
    ok(applyEdit(s, { op: 'patchLoad', trackId: 'T', params: made.params, mods: made.mods, lfos: made.lfos, curves: made.curves || [] }, defs) !== null, 'patchLoad');
    ok(JSON.stringify(s.tracks.T.curves) === drawn, 'loaded: ' + JSON.stringify(s.tracks.T.curves).slice(0, 200));
    // An old sound (saved before item 135: no curves) still opens, with the plain curves.
    const old = /** @type {any} */ (cleanPreset({ id: 'old1', name: 'Old', kind: 'synth', params: {}, mods: [], lfos: [] }, defs));
    const bad = cleanPreset({ name: 'Bad', kind: 'synth', params: {}, curves: 'up' }, defs);
    const samplerCurves = cleanPreset({ name: 'Smp', kind: 'sampler', params: {}, curves: [{ points: [] }] }, defs);
    return !!old && !('curves' in old) && bad === null && samplerCurves === null || JSON.stringify({ old: !!old && Object.keys(old), bad, samplerCurves });
  });
  await check('batch 3: a sampler preset keeps a built-in sound; a sound file loaded into a song stays there (the preset keeps the settings)', () => {
    const t = createTrack(defs, 'sampler', 'M', 'Smp', 0);
    t.sound = { kind: 'builtin', id: 'thud' };
    const a = presetFromTrack(t, 'Thud one', defs);
    t.sound = { kind: 'file', id: 'f1' };
    const b = presetFromTrack(t, 'File one', defs);
    return !!a.preset && !!a.preset.sound && a.preset.sound.id === 'thud' && !a.soundLeft && !!b.preset && b.preset.sound === null && b.soundLeft
      && a.preset.mods.length === 0 || JSON.stringify([a, b]).slice(0, 300);
  });
  await check('batch 3: what the song would refuse is refused (bad kind, a text where a number goes, a route from nowhere, a sampler with routes, a sound file, no name)', () => {
    const good = { name: 'Ok', kind: 'synth', params: { 'osc1.level': 0.5 } };
    const bad = [
      null, 'text', [], { name: 'X', kind: 'drums', params: {} }, { name: 'X', kind: 'synth', params: { 'osc1.level': 'loud' } },
      { name: 'X', kind: 'synth', params: {}, mods: [{ id: 'm', source: 'nowhere', target: 'osc1.level', amount: 1 }] },
      { name: 'X', kind: 'sampler', params: {}, mods: [{ id: 'm', source: 'lfo1', target: 'x', amount: 1 }] },
      { name: 'X', kind: 'sampler', params: {}, sound: { kind: 'file', id: 'f1' } },
      { name: 'X', kind: 'sampler', params: {}, sound: { kind: 'builtin', id: 'not-a-sound' } },
      { name: '   ', kind: 'synth', params: {} }, { kind: 'synth', params: {} }, { name: 'X', kind: 'synth', params: [1, 2] },
      { name: 'X', kind: 'synth', params: {}, lfos: 'up' },
    ];
    const refused = bad.map((b) => cleanPreset(b, defs) === null);
    return !!cleanPreset(good, defs) && refused.every(Boolean) || JSON.stringify(refused);
  });
  await check('batch 3: params out of range are brought into range, unknown ones left out, missing ones get their default; long names are cut', () => {
    const p = cleanPreset({ name: 'N'.repeat(90), kind: 'synth', params: { 'osc1.level': 7, 'no.such.param': 3, __proto__: { x: 1 } } }, defs);
    ok(!!p, 'kept');
    const q = /** @type {any} */ (p);
    return q.params['osc1.level'] === 1 && !('no.such.param' in q.params) && q.params['amp.attack'] === 5 && q.name.length === 40 || JSON.stringify(q).slice(0, 300);
  });
  await check('batch 3: a presets file that is not one is refused with its reason (broken, not presets, newer, empty); a mixed one keeps the good and counts the rest', () => {
    const one = /** @type {any} */ (cleanPreset({ name: 'A', kind: 'synth', params: {} }, defs));
    const r1 = mineFromText('{not json', defs);
    const r2 = mineFromText(JSON.stringify({ kind: 'wavehouse-song', format: 12 }), defs);
    const r3 = mineFromText(JSON.stringify({ kind: 'wavehouse-presets', format: 99, presets: [one] }), defs);
    const r4 = mineFromText(JSON.stringify({ kind: 'wavehouse-presets', format: 1, presets: [] }), defs);
    const r5 = mineFromText(JSON.stringify({ kind: 'wavehouse-presets', format: 1, presets: [one, { name: 'B', kind: 'synth', params: { 'osc1.level': 'x' } }, Object.assign({}, one, { name: 'C' }), 5] }), defs);
    const r6 = mineFromText(JSON.stringify(Object.assign({}, one, { id: 'Bad Id!' })), defs);
    const errs = [r1.error, r2.error, r3.error, r4.error].join();
    return errs === 'broken,notPresets,newer,empty' && r5.error === '' && r5.presets.length === 2 && r5.refused === 2 && r5.presets[0].id !== r5.presets[1].id
      && r6.presets.length === 1 && /^[a-z0-9]+$/.test(r6.presets[0].id) || JSON.stringify({ errs, r5: [r5.presets.length, r5.refused], r6: r6.presets.map((p) => p.id) });
  });
  await check('batch 3: a picked file too big, or not a file, is refused before it is read', async () => {
    let read = false;
    const big = await readPresetFile({ size: 9e9, text: async () => { read = true; return '{}'; } }, defs);
    const none = await readPresetFile(null, defs);
    const throws = await readPresetFile({ size: 10, text: async () => { throw new Error('io'); } }, defs);
    const good = await readPresetFile({ size: 100, text: async () => mineToText([/** @type {any} */ (cleanPreset({ name: 'A', kind: 'synth', params: {} }, defs))], true) }, defs);
    return big.error === 'tooBig' && !read && none.error === 'notAFile' && throws.error === 'broken' && good.error === '' && good.presets.length === 1
      || JSON.stringify([big.error, read, none.error, throws.error, good.error]);
  });
  await check('batch 3: kept in its own storage entry and read back; a broken entry, a blocked or full storage fall back quietly', () => {
    /** @type {Object<string, string>} */
    const box = {};
    const store = { getItem: (/** @type {string} */ k) => (k in box ? box[k] : null), setItem: (/** @type {string} */ k, /** @type {string} */ v) => { box[k] = v; } };
    const a = /** @type {any} */ (cleanPreset({ id: 'aa1', name: 'A', kind: 'synth', params: {} }, defs));
    const b = /** @type {any} */ (cleanPreset({ id: 'bb2', name: 'B', kind: 'sampler', params: {}, sound: { kind: 'builtin', id: 'tone' } }, defs));
    ok(saveMine([a, b], store) === '' && MINE_KEY === 'wavehouse.mine.v1' && typeof box[MINE_KEY] === 'string', 'save');
    const back = loadMine(defs, store);
    ok(back.length === 2 && back[0].id === 'aa1' && back[1].sound && back[1].sound.id === 'tone', 'load');
    box[MINE_KEY] = '{broken';
    const broken = loadMine(defs, store);
    const blocked = saveMine([a], { setItem() { throw new Error('QuotaExceededError'); } });
    const tooBig = saveMine([a, b], store, { myPresets: { maxStoreBytes: 100 } });
    const none = loadMine(defs, { getItem() { throw new Error('SecurityError'); } });
    return broken.length === 0 && blocked === 'blocked' && tooBig === 'tooBig' && none.length === 0 || JSON.stringify([broken.length, blocked, tooBig, none.length]);
  });
  await check('batch 3: loading one into a song is a normal preset load: a friend\'s PC without it takes the edit (the whole patch and its name)', () => {
    const p = /** @type {any} */ (cleanPreset({ id: 'abc1', name: 'Friend Bass', kind: 'synth', params: { 'osc1.level': 0.3 } }, defs));
    const friend = createSong(defs);
    ok(applyEdit(friend, { op: 'trackAdd', track: createTrack(defs, 'synth', 'S', 'Lead', 1) }, defs) !== null, 'trackAdd');
    const edit = { op: 'patchLoad', trackId: 'S', params: p.params, mods: p.mods, lfos: p.lfos, preset: { id: 'mine:' + p.id, name: p.name } };
    const undo = applyEdit(friend, JSON.parse(JSON.stringify(edit)), defs);
    const t = friend.tracks.S;
    return undo !== null && t.params['osc1.level'] === 0.3 && t.preset.id === 'mine:abc1' && t.preset.name === 'Friend Bass' || JSON.stringify(t.preset);
  });
  await check('batch 3: a taken name gets a number (per kind); a file name has only safe letters', () => {
    const list = /** @type {any[]} */ ([{ id: 'a', name: 'Bass', kind: 'synth' }, { id: 'b', name: 'Bass 2', kind: 'synth' }, { id: 'c', name: 'Pad', kind: 'sampler' }]);
    return freeMineName(list, 'bass', 'synth') === 'bass 3' && freeMineName(list, 'Bass', 'sampler') === 'Bass' && freeMineName(list, 'Bass', 'synth', 'a') === 'Bass'
      && mineFileName('My <Bass>/1') === 'My Bass1' + MINE_FILE_EXT && mineFileName('???') === 'My sounds' + MINE_FILE_EXT
      || JSON.stringify([freeMineName(list, 'bass', 'synth'), mineFileName('My <Bass>/1')]);
  });

  // ---- tidy up
  lib.close();
  await check('the check database is deleted afterwards', async () => {
    ok(await deleteDb(CHECK_DB), 'delete failed');
    ok(await deleteDb(CHECK_SOUNDS_DB), 'delete of the sounds database failed');
    const names = await dbNames();
    if (names === null) return true;
    return !names.includes(CHECK_DB) && !names.includes(CHECK_SOUNDS_DB) || 'still there: ' + names.join();
  });
  return results;
}
