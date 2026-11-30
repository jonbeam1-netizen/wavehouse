// The play check page: starts the real game, muted, in a frame and drives it through
// window.GAME.debug the way a player would (actions only). It proves that the game starts, takes
// notes for two instruments in one shared pattern, plays that pattern alone and plays the song from
// the playlist, without one error. It does not prove how anything looks or sounds.
// Results show on the page and on window.GAME.debug.playCheck.

/**
 * @typedef {Object} Result
 * @property {string} name
 * @property {boolean} pass
 * @property {string} detail
 */

/** @type {Result[]} */
const results = [];
/** @type {string[]} */
const errors = [];
const w = /** @type {any} */ (window);
w.GAME = w.GAME || {};
w.GAME.debug = w.GAME.debug || {};
w.GAME.debug.playCheck = { done: false, results, errors, summary: { passed: 0, failed: 0 } };

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Waits until a test gives true (or the time runs out).
 * @param {() => boolean} test
 * @param {number} ms
 * @returns {Promise<boolean>}
 */
async function until(test, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    let ok = false;
    try { ok = test(); } catch (err) { ok = false; }
    if (ok) return true;
    await sleep(50);
  }
  return false;
}

/**
 * @param {string} name
 * @param {boolean} pass
 * @param {string} [detail]
 * @returns {void}
 */
function check(name, pass, detail) {
  results.push({ name, pass, detail: pass ? '' : (detail || '') });
}

/**
 * Shows the results.
 * @returns {void}
 */
function render() {
  const root = /** @type {HTMLElement} */ (document.getElementById('game'));
  const passed = results.filter((r) => r.pass).length;
  const failed = results.length - passed;
  root.textContent = '';
  const h = document.createElement('h1');
  h.textContent = 'Wavehouse: play check';
  root.appendChild(h);
  const p = document.createElement('p');
  p.className = failed === 0 ? 'sc-summary sc-pass' : 'sc-summary sc-fail';
  p.textContent = failed === 0 ? 'All ' + passed + ' checks passed.' : failed + ' failed, ' + passed + ' passed.';
  root.appendChild(p);
  const ul = document.createElement('ul');
  ul.className = 'sc-list';
  for (const r of results) {
    const li = document.createElement('li');
    li.className = r.pass ? 'sc-pass' : 'sc-fail';
    li.textContent = (r.pass ? 'PASS  ' : 'FAIL  ') + r.name + (r.detail ? ': ' + r.detail : '');
    ul.appendChild(li);
  }
  root.appendChild(ul);
  Object.assign(w.GAME.debug.playCheck, { done: true, summary: { passed, failed } });
}

/**
 * @returns {Promise<void>}
 */
async function main() {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'width:1400px;height:800px;border:0;position:absolute;left:-3000px;top:0';
  frame.src = '../index.html?mute=1';
  document.body.appendChild(frame);
  await new Promise((r) => frame.addEventListener('load', r, { once: true }));
  const win = /** @type {any} */ (frame.contentWindow);
  win.addEventListener('error', (/** @type {any} */ e) => errors.push('error: ' + (e.message || e)));
  win.addEventListener('unhandledrejection', (/** @type {any} */ e) => errors.push('rejection: ' + (e.reason && e.reason.message ? e.reason.message : e.reason)));
  const warn = win.console.error.bind(win.console);
  win.console.error = (/** @type {any[]} */ ...args) => { errors.push('console.error: ' + args.map(String).join(' ').slice(0, 300)); warn(...args); };

  check('the game starts', await until(() => !!(win.GAME && win.GAME.debug && win.GAME.debug.act), 15000), 'window.GAME.debug never appeared');
  if (!results[0].pass) { render(); return; }
  const d = win.GAME.debug;
  check('it starts muted from the address', d.info().mutedByAddress === true);

  d.act('newSong');
  await sleep(600);
  const song = () => d.song();
  check('a new song is song format 4 with a first, empty pattern', song().format === 4 && song().patternOrder.length === 1 && Object.keys(song().patterns[song().patternOrder[0]].parts).length === 0,
    JSON.stringify({ format: song().format, order: song().patternOrder }));
  const drums = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'drums');
  const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
  check('the new song has a drum and a synth instrument', !!drums && !!synth);
  const running = await until(() => d.engine().status === 'running', 8000);
  check('the sound engine runs (silently)', running, 'engine status: ' + d.engine().status + ', audio: ' + d.audioState());

  // An empty pattern on the playlist, then the song: nothing may break, nothing sounds.
  d.act('placePaint', { trackId: synth, step: 0, gesture: 'pc-empty' });
  await sleep(100);
  check('an empty pattern can be put on the playlist', Object.keys(song().placements).length === 1, JSON.stringify(song().placements));

  // Notes for two instruments in the one shared pattern.
  let g = 0;
  for (const s of [0, 4, 8, 12]) d.act('stepSet', { trackId: drums, pitch: 36, tick: s * 24, grid: 24, on: true, phase: 'start', gesture: 'pc' + (++g) });
  d.act('trackSelect', { id: synth });
  for (const s of [0, 6, 10]) d.act('rollAdd', { pitch: 60 + s, start: s * 24, gesture: 'pc' + (++g) });
  await sleep(200);
  const pid = song().patternOrder[0];
  const parts = song().patterns[pid].parts;
  check('both instruments wrote into the same pattern', song().patternOrder.length === 1 && !!parts[drums] && !!parts[synth]
    && Object.keys(parts[drums].notes).length === 4 && Object.keys(parts[synth].notes).length === 3, JSON.stringify(Object.keys(parts)));
  check('the picked pattern is that pattern', d.ui().patternId === pid && d.ui().pattern === 0, d.ui().patternId + ' / ' + d.ui().pattern);

  // The picked pattern alone, looping.
  d.act('tabSelect', { group: 'playMode', id: 'pattern' });
  d.act('playToggle');
  const patternPlays = await until(() => { const m = d.meter(); return !!m && m.playing && m.mode === 'pattern' && !!m.pattern && m.pattern.patternId === pid && m.pattern.on; }, 5000);
  check('Play in Pattern mode loops the picked pattern', patternPlays, JSON.stringify(d.meter() && { playing: d.meter().playing, mode: d.meter().mode, pattern: d.meter().pattern }));
  const heard = { drums: false, synth: false };
  await until(() => {
    const m = d.meter();
    if (m && m.tracks) { if (m.tracks[drums] > 0.0005) heard.drums = true; if (m.tracks[synth] > 0.0005) heard.synth = true; }
    return heard.drums && heard.synth;
  }, 6000);
  check('both instruments sound from the one pattern (their meters move)', heard.drums && heard.synth, JSON.stringify(heard));
  check('the speakers stay silent (muted)', d.outputPeakNow() === 0, String(d.outputPeakNow()));
  d.act('playToggle');
  check('Stop stops it', await until(() => { const m = d.meter(); return !!m && !m.playing; }, 3000));

  // The song from the playlist.
  d.act('tabSelect', { group: 'playMode', id: 'song' });
  d.act('playToggle');
  const songPlays = await until(() => { const m = d.meter(); return !!m && m.playing && m.mode === 'song'; }, 5000);
  check('Play in Song mode plays the playlist', songPlays);
  const heard2 = { drums: false, synth: false };
  await sleep(300);
  await until(() => {
    const m = d.meter();
    if (m && m.tracks) { if (m.tracks[drums] > 0.0005) heard2.drums = true; if (m.tracks[synth] > 0.0005) heard2.synth = true; }
    return heard2.drums && heard2.synth;
  }, 6000);
  check('the block on the playlist plays every instrument of its pattern', heard2.drums && heard2.synth, JSON.stringify(heard2));
  d.act('stop');
  check('Stop stops the song', await until(() => { const m = d.meter(); return !!m && !m.playing; }, 3000));

  // The windows that are not rebuilt yet must at least draw without throwing.
  for (const id of ['sequencer', 'playlist', 'pianoroll', 'mixer']) d.windows.show(id);
  d.act('layoutApply', { id: 'arrange' });
  await sleep(500);
  d.act('undo');
  d.act('redo');
  await sleep(300);
  check('no window named Clips is left on the desk', !d.windows.list().some((/** @type {any} */ x) => x.id === 'clips'));
  check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
  frame.remove();
  render();
}

main().catch((err) => {
  check('the check ran to the end', false, err instanceof Error ? err.message + ' ' + (err.stack || '').slice(0, 300) : String(err));
  render();
});
