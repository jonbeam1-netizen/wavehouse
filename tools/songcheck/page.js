// The song check page: runs the checks, shows a pass/fail list, and puts the same results on
// window.GAME.debug.songCheck. No view code, no sound.

import { runChecks } from './checks.js';
import { makeRecording } from './makeRecording.js';
import { runMixChecks } from './mixchecks.js';
import { runConvertChecks } from './convertchecks.js';
import { runRecordChecks } from './recordchecks.js';
import { runAutoChecks } from './autochecks.js';
import { loadData } from '../../dataLoader.js';
import { FORMAT } from '../../song/song.js';

/** @typedef {import('./checks.js').CheckResult} CheckResult */

/**
 * Load recorded.json, or null if it is missing or broken.
 * @returns {Promise<{edits: Object[], hash: string}|null>}
 */
async function loadRecording() {
  try {
    const res = await fetch(new URL('./recorded.json', import.meta.url), { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    return null;
  }
}

/**
 * A new element with a class and text.
 * @param {string} tag
 * @param {string} className
 * @param {string} text
 * @returns {HTMLElement}
 */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * The text for a new recording.json, made from makeRecording.js.
 * @returns {string}
 */
function newRecordingText() {
  const rec = makeRecording();
  return JSON.stringify({
    about: 'Edit replay fixture for tools/song-check.html. Re-record only on purpose, when the song format changes.',
    format: FORMAT,
    hash: rec.hash,
    edits: rec.edits,
  }, null, 1);
}

/**
 * Draw the results.
 * @param {HTMLElement} root
 * @param {CheckResult[]} results
 * @returns {void}
 */
function render(root, results) {
  const passed = results.filter((r) => r.pass).length;
  const failed = results.length - passed;
  root.textContent = '';
  root.appendChild(el('h1', '', 'Wavehouse: song checks'));
  root.appendChild(el('p', failed === 0 ? 'sc-summary sc-pass' : 'sc-summary sc-fail',
    failed === 0 ? 'All ' + passed + ' checks passed.' : failed + ' failed, ' + passed + ' passed.'));

  let group = null;
  /** @type {HTMLElement|null} */
  let ul = null;
  for (const r of results) {
    if (r.group !== group) {
      group = r.group;
      root.appendChild(el('h2', '', group));
      ul = el('ul', 'sc-list', '');
      root.appendChild(ul);
    }
    const li = el('li', r.pass ? 'sc-pass' : 'sc-fail', (r.pass ? 'PASS  ' : 'FAIL  ') + r.name);
    if (!r.pass && r.detail) li.appendChild(el('div', 'sc-detail', r.detail));
    /** @type {HTMLElement} */ (ul).appendChild(li);
  }

  const tools = el('div', 'sc-tools', '');
  const button = /** @type {HTMLButtonElement} */ (el('button', 'button', 'Make a new recording'));
  const out = el('pre', 'sc-out', '');
  button.addEventListener('click', () => {
    // Tool page only (not the game), so a direct listener is fine here.
    out.textContent = newRecordingText();
  });
  tools.appendChild(el('p', 'sc-note', 'Only when the song format changes on purpose: make a new recording, check it, and save it as tools/songcheck/recorded.json.'));
  tools.appendChild(button);
  tools.appendChild(out);
  root.appendChild(tools);
}

/**
 * Run everything and publish the results.
 * @returns {Promise<void>}
 */
async function main() {
  const recorded = await loadRecording();
  // Listener errors made on purpose by the checks are reported by the stores a moment later; count them
  // here and keep them out of the console.
  let reported = 0;
  const onError = (/** @type {ErrorEvent} */ e) => {
    if (e.error && e.error.testListener) { reported += 1; e.preventDefault(); }
  };
  window.addEventListener('error', onError);
  const results = runChecks(recorded);
  await new Promise((r) => setTimeout(r, 50));
  window.removeEventListener('error', onError);
  results.push({ group: '8b. Online undo, listeners, ids, session ops', name: 'the throwing listeners\' errors were reported afterwards (not swallowed)',
    pass: reported === 6, detail: reported === 6 ? '' : 'reported ' + reported + ', expected 6' });
  // The mixer and effects checks run with the game's real data files.
  try {
    const realDefs = (await loadData()).defs;
    results.push(...runMixChecks(realDefs));
    // Old songs of play-tests 0.001 to 0.005, converted (song/convert.js); the recorded format 7 song too.
    let song7 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song7.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song7 = await res.json();
    } catch (err) {
      song7 = null;
    }
    // Item 58: the recorded format 8 song (pans everywhere, a sampler, routes).
    let song8 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song8.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song8 = await res.json();
    } catch (err) {
      song8 = null;
    }
    // Item 58, automation: the recorded format 9 song (the even pan law, notes with pan, release, slide).
    let song9 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song9.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song9 = await res.json();
    } catch (err) {
      song9 = null;
    }
    // Item 69, the arpeggiator: the recorded format 10 song (song9.json with automation clips).
    let song10 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song10.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song10 = await res.json();
    } catch (err) {
      song10 = null;
    }
    let song11 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song11.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song11 = await res.json();
    } catch (e) {
      song11 = null;
    }
    // Batch 5b, the drawn curves: the recorded format 12 song.
    let song12 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song12.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song12 = await res.json();
    } catch (e) {
      song12 = null;
    }
    // Batch 4, lane mute: the recorded format 13 song.
    let song13 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song13.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song13 = await res.json();
    } catch (e) {
      song13 = null;
    }
    // The last FL playlist bits (song format 15): the recorded format 14 song.
    let song14 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song14.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song14 = await res.json();
    } catch (e) {
      song14 = null;
    }
    // Per-step pitch and note mute (song format 16): the recorded format 15 song.
    let song15 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song15.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song15 = await res.json();
    } catch (e) {
      song15 = null;
    }
    // A pattern length set by hand (song format 18, item 126): the recorded format 17 song.
    let song17 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song17.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song17 = await res.json();
    } catch (e) {
      song17 = null;
    }
    // Envelope and LFO settings (song format 19, item 134): the recorded format 18 song.
    let song18 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song18.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song18 = await res.json();
    } catch (e) {
      song18 = null;
    }
    // Blocks at finer places (song format 20, item 96): the recorded format 19 song.
    let song19 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song19.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song19 = await res.json();
    } catch (e) {
      song19 = null;
    }
    // Item 145 (song format 21): the recorded format 20 song with its kit on the Acoustic Kit.
    let song20 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song20.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song20 = await res.json();
    } catch (e) {
      song20 = null;
    }
    // Item 149 (song format 22): the recorded format 21 song with notes on all 12 pads in their old order.
    let song21 = null;
    try {
      const res = await fetch(new URL('../oldsongs/song21.json', import.meta.url), { cache: 'no-store' });
      if (res.ok) song21 = await res.json();
    } catch (e) {
      song21 = null;
    }
    results.push(...runConvertChecks(realDefs, song7, song8, song9, song10, song11, song12, song13, song14, song15, song17, song18, song19, song20, song21));
    // Item 57: recording what you play.
    results.push(...runRecordChecks(realDefs));
    // Item 58: automation (song format 10).
    results.push(...runAutoChecks(realDefs));
  } catch (err) {
    results.push({ group: 'Mixer and effects', name: 'the data files of the game could be read', pass: false, detail: String(err) });
  }
  const passed = results.filter((r) => r.pass).length;
  const summary = { passed, failed: results.length - passed };

  const w = /** @type {any} */ (window);
  w.GAME = w.GAME || {};
  w.GAME.debug = w.GAME.debug || {};
  w.GAME.debug.songCheck = {
    results: () => results.map((r) => Object.assign({}, r)),
    summary,
    failures: () => results.filter((r) => !r.pass),
    /** The hash a new recording would have, and the full text for recorded.json. */
    newRecording: () => newRecordingText(),
    newRecordingHash: () => makeRecording().hash,
  };

  render(/** @type {HTMLElement} */ (document.getElementById('game')), results);
  // ?record=1: the text of a new recording shows at once (for re-recording on purpose from a
  // headless browser that saves the page).
  if (new URLSearchParams(location.search).get('record') === '1') {
    const pre = el('pre', 'sc-out', newRecordingText());
    pre.id = 'recording';
    /** @type {HTMLElement} */ (document.getElementById('game')).appendChild(pre);
  }
}

main();
