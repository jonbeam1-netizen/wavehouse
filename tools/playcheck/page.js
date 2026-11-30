// The play check page: starts the real game, muted, in a frame and drives it the way a player
// would. It proves that the game starts, takes notes for two instruments in one shared pattern,
// plays that pattern alone and plays the song from the playlist, without one error.
//
// Its second half checks the links between the windows (the one picked pattern), with the real
// screens: it clicks the real buttons and rows, and presses, drags and lets go on the real
// canvases with pointer events, so every step goes through the input layer like a hand would:
//   - a pattern picked in each place (the top bar's +, arrows and list, the playlist's pattern
//     list) shows as picked in all of them, and in the sequencer and the piano roll
//   - an empty pattern is put on a lane by a click; a click on a block picks its pattern everywhere
//   - the same pattern is not put twice over the same stretch by a click
//   - the sequencer has a line for every instrument; a click on a note picture opens the piano roll
//   - a sound dragged from the browser onto an instrument's row changes its sound (one undo
//     step); dropped on the last line it makes a new instrument
// It does not prove how anything looks or sounds.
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
  check('a new song is song format 5 with a first, empty pattern, and the master plus 16 mixer tracks', song().format === 5 && song().patternOrder.length === 1 && Object.keys(song().patterns[song().patternOrder[0]].parts).length === 0
    && song().mixer.length === 17 && song().trackOrder.every((/** @type {string} */ t) => song().tracks[t].mixer === 0),
  JSON.stringify({ format: song().format, order: song().patternOrder, mixer: song().mixer.length }));
  const drums = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'drums');
  const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
  check('the new song has a drum and a synth instrument', !!drums && !!synth);
  const running = await until(() => d.engine().status === 'running', 8000);
  check('the sound engine runs (silently)', running, 'engine status: ' + d.engine().status + ', audio: ' + d.audioState());

  // An empty pattern on the playlist, then the song: nothing may break, nothing sounds.
  d.act('placePaint', { lane: 0, step: 0, gesture: 'pc-empty' });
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

  // Song format 5: both instruments routed into mixer track 1, a delay in its slot 3; the
  // meters report mixer track 1 (and nothing on mixer track 2).
  const routed = d.store.request({ op: 'batch', edits: [
    { op: 'trackSet', trackId: drums, key: 'mixer', value: 1 },
    { op: 'trackSet', trackId: synth, key: 'mixer', value: 1 },
    { op: 'mixFxPut', mixer: 1, slot: 2, effect: { id: d.store.newId(), type: 'delay', on: true, mix: 0.7, params: {}, link: '' } },
  ] });
  d.act('tabSelect', { group: 'playMode', id: 'pattern' });
  d.act('playToggle');
  const bus = { one: 0, two: 0, master: 0 };
  await until(() => {
    const m = d.meter();
    if (m && m.mixL) { bus.one = Math.max(bus.one, m.mixL[1], m.mixR[1]); bus.two = Math.max(bus.two, m.mixL[2], m.mixR[2]); bus.master = Math.max(bus.master, m.mixL[0]); }
    return bus.one > 0.0005 && bus.master > 0.0005;
  }, 6000);
  check('two instruments routed into mixer track 1 with a delay in its slot 3: its meter moves, an unused mixer track stays at 0, the master hears it', routed && bus.one > 0.0005 && bus.two === 0 && bus.master > 0.0005, JSON.stringify(bus));
  check('the speakers stay silent (muted), also through a mixer track', d.outputPeakNow() === 0, String(d.outputPeakNow()));
  d.act('playToggle');
  await until(() => { const m = d.meter(); return !!m && !m.playing; }, 3000);
  d.store.undo();

  // Every built-in layout draws without throwing.
  for (const id of ['sequencer', 'playlist', 'pianoroll', 'mixer']) d.windows.show(id);
  for (const id of ['arrange', 'beat', 'mix', 'default']) { d.act('layoutApply', { id }); await sleep(250); }
  d.act('undo');
  d.act('redo');
  await sleep(300);

  await checkLinks(win, d, { drums, synth, pid });
  check('no window named Clips is left on the desk', !d.windows.list().some((/** @type {any} */ x) => x.id === 'clips'));
  check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
  frame.remove();
  render();
}

/**
 * A press and release of the main button on an element, at a point of the frame's own window
 * (CSS px), as the input layer hears a hand: pointer events on the element under the point.
 * @param {any} win
 * @param {Element} el
 * @param {number} x
 * @param {number} y
 * @returns {void}
 */
function tap(win, el, x, y) {
  const at = { clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true };
  el.dispatchEvent(new win.PointerEvent('pointerdown', at));
  el.dispatchEvent(new win.PointerEvent('pointerup', Object.assign({}, at, { buttons: 0 })));
}

/**
 * A drag with the main button from one element to a point, in a few moves.
 * @param {any} win
 * @param {Element} from
 * @param {number} x1
 * @param {number} y1
 * @returns {Promise<void>}
 */
async function drag(win, from, x1, y1) {
  const r = from.getBoundingClientRect();
  const x0 = r.left + r.width / 2;
  const y0 = r.top + r.height / 2;
  const root = win.document.getElementById('game');
  const ev = (/** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ buttons) =>
    new win.PointerEvent(type, { clientX: x, clientY: y, button: 0, buttons, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true });
  from.dispatchEvent(ev('pointerdown', x0, y0, 1));
  for (const f of [0.1, 0.5, 0.9, 1]) {
    root.dispatchEvent(ev('pointermove', x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, 1));
    await sleep(40);
  }
  root.dispatchEvent(ev('pointerup', x1, y1, 0));
  await sleep(150);
}

/**
 * The links between the windows: one picked pattern, shown everywhere; blocks, lanes, the
 * sequencer's lines, a sound dropped on the sequencer. Driven on the real screens.
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @param {{drums: string, synth: string, pid: string}} ids   the first drum kit, the first synth, pattern 1
 * @returns {Promise<void>}
 */
async function checkLinks(win, d, ids) {
  const doc = win.document;
  const song = () => d.song();
  const ui = () => d.ui();
  /** @param {string} sel @returns {any} */
  const $ = (sel) => doc.querySelector(sel);
  /** @param {string} sel @returns {string} */
  const text = (sel) => { const e = $(sel); return e ? (e.textContent || '').trim() : '(none)'; };
  /** What every place says the picked pattern is. @returns {string[]} */
  const said = () => [
    text('.pat-picker-name .pat-name'),
    text('.pat-list .pat-row.is-picked .pat-name'),
    text('.seq-pattern-chip'),
    text('.roll-pattern-chip'),
  ];
  /**
   * @param {string} name   what the picked pattern is called
   * @param {string} id     its id
   * @returns {boolean} every place shows it, and it is the picked pattern
   */
  const allSay = (name, id) => ui().patternId === id && said().every((t) => t === name);
  /** @param {string} sel @returns {Promise<void>} */
  const click = async (sel) => { const e = $(sel); if (e) e.click(); await sleep(200); };
  /**
   * A point on the playlist's canvas: a lane at a song step.
   * @param {number} lane
   * @param {number} step
   * @returns {{el: Element, x: number, y: number}}
   */
  const onPlaylist = (lane, step) => {
    const el = $('.pl-canvas');
    const r = el.getBoundingClientRect();
    const pl = ui().playlist;
    const rulerH = $('.pl-corner').getBoundingClientRect().height;
    return { el, x: r.left + (step - pl.scrollX) * pl.zoomX + 4, y: r.top + rulerH + (lane - pl.scrollY + 0.5) * Math.round(pl.rowH) };
  };

  d.act('stop');
  d.act('tabSelect', { group: 'playMode', id: 'pattern' });
  d.act('layoutApply', { id: 'default' });
  d.windows.show('pianoroll');
  d.act('placeSelect', { ids: [] });
  await sleep(500);
  const p1 = ids.pid;
  check('pattern 1 shows as picked in the top bar, the pattern list, the sequencer and the piano roll', allSay('Pattern 1', p1), said().join(' | '));

  // A new pattern from the top bar.
  await click('.pat-picker-add');
  const p2 = song().patternOrder[1];
  check('the top bar\'s + makes a new empty pattern and picks it everywhere', song().patternOrder.length === 2 && !!p2 && Object.keys(song().patterns[p2].parts).length === 0 && allSay('Pattern 2', p2), said().join(' | '));
  check('an empty pattern is marked as empty in the pattern list, one with notes is not',
    $('.pat-list .pat-row.is-picked').classList.contains('is-empty') && !$('.pat-list .pat-row').classList.contains('is-empty'));

  // Picking in each place.
  await click('.pat-list .pat-row');
  check('a click in the playlist\'s pattern list picks that pattern everywhere', allSay('Pattern 1', p1), said().join(' | '));
  const arrows = doc.querySelectorAll('.pat-picker-step');
  arrows[1].click();
  await sleep(200);
  check('the top bar\'s arrow steps to the next pattern everywhere', allSay('Pattern 2', p2), said().join(' | '));
  await click('.pat-picker-name');
  const listOpen = ui().menu === 'patterns' && !$('.pat-pop').hidden;
  await click('.pat-sheet .pat-row');
  check('the top bar\'s list drops down and picks a pattern everywhere', listOpen && ui().menu === '' && allSay('Pattern 1', p1), said().join(' | '));

  // The same pattern twice over the same stretch: a click does not do that.
  const before = Object.keys(song().placements).length;
  let at = onPlaylist(1, 0);
  tap(win, at.el, at.x, at.y);
  await sleep(200);
  check('a click does not put the same pattern over itself on another lane (every note would sound twice)',
    Object.keys(song().placements).length === before && !!ui().message && ui().message.error === true, JSON.stringify(ui().message));

  // An empty pattern on a lane, by a click.
  await click('.pat-list .pat-row:nth-child(2)');
  at = onPlaylist(2, 32);
  tap(win, at.el, at.x, at.y);
  await sleep(250);
  const placed = Object.values(song().placements).find((/** @type {any} */ p) => p.patternId === p2);
  check('a click on a lane puts the picked pattern there, an empty one too', !!placed && placed.lane === 2 && placed.startStep === 32, JSON.stringify(Object.values(song().placements)));

  // A click on a block picks its pattern.
  await click('.pat-list .pat-row');
  d.act('placeSelect', { ids: [] });
  await sleep(150);
  const was = ui().patternId;
  at = onPlaylist(2, 34);
  tap(win, at.el, at.x, at.y);
  await sleep(250);
  check('a click on a block picks its pattern everywhere (here: the empty pattern 2)', was === p1 && allSay('Pattern 2', p2) && Object.keys(song().placements).length === before + 1, said().join(' | '));

  // The sequencer: a line for every instrument; a note picture opens the piano roll.
  await click('.pat-list .pat-row');
  d.windows.hide('pianoroll');
  // The kit folded to one line, so every line (and the last one) is in view in the test window.
  if (!ui().seqFolded.has(ids.drums)) d.act('seqFold', { id: ids.drums });
  await sleep(250);
  const lines = doc.querySelectorAll('.seq-name-track');
  check('the sequencer has a line for every instrument, with a light and two knobs each',
    lines.length === song().trackOrder.length && [...lines].every((l) => !!l.querySelector('.seq-light') && l.querySelectorAll('.seq-knob').length === 2), String(lines.length));
  const synthLine = /** @type {any} */ ([...lines].find((l) => /** @type {any} */ (l).dataset.id === ids.synth));
  const canvas = $('.seq-canvas');
  const lr = synthLine.getBoundingClientRect();
  d.act('trackSelect', { id: ids.drums });
  tap(win, canvas, canvas.getBoundingClientRect().left + 40, lr.top + lr.height / 2);
  await sleep(400);
  check('a click on an instrument\'s note picture opens the piano roll on that instrument in the picked pattern',
    d.windows.list().some((/** @type {any} */ w) => w.id === 'pianoroll' && w.shown) && ui().selectedTrack === ids.synth && text('.roll-pattern-chip') === 'Pattern 1'
      && text('.roll-inst .choice-name-text') === song().tracks[ids.synth].name, text('.roll-inst .choice-name-text') + ' / ' + text('.roll-pattern-chip'));
  d.windows.hide('pianoroll');
  await sleep(250);

  // A sound from the browser, dropped on the sequencer.
  const sound = $('.browser-pane .sound-item[data-sound="rubber-sub"]');
  check('the browser shows the sound to drag', !!sound && sound.getBoundingClientRect().height > 0);
  if (sound) {
    const hashBefore = d.hash();
    const nameBefore = song().tracks[ids.synth].name;
    const tracksBefore = song().trackOrder.length;
    const line = /** @type {any} */ ([...doc.querySelectorAll('.seq-name-track')].find((l) => /** @type {any} */ (l).dataset.id === ids.synth));
    const r = line.getBoundingClientRect();
    await drag(win, sound, r.left + r.width * 0.6, r.top + r.height / 2);
    const changed = song().trackOrder.length === tracksBefore && song().tracks[ids.synth].name === 'Rubber Sub' && d.hash() !== hashBefore;
    d.act('undo');
    await sleep(200);
    check('a sound dropped on a synth\'s row gives that synth the sound, and one undo takes it back',
      changed && d.hash() === hashBefore && song().tracks[ids.synth].name === nameBefore, song().tracks[ids.synth].name + ' ' + changed);
    const last = $('.seq-name-new').getBoundingClientRect();
    const sound2 = $('.browser-pane .sound-item[data-sound="rubber-sub"]');
    await drag(win, sound2, last.left + last.width * 0.8, last.top + last.height / 2);
    const added = song().trackOrder.length === tracksBefore + 1 && song().tracks[song().trackOrder[tracksBefore]].name === 'Rubber Sub';
    check('a sound dropped on the sequencer\'s last line makes a new instrument with it', added, song().trackOrder.map((/** @type {string} */ t) => song().tracks[t].name).join(', '));
    const kit = $('.browser-pane .sound-item[data-sound="tight-circuit"]');
    if (kit) {
      const sl = /** @type {any} */ ([...doc.querySelectorAll('.seq-name-track')].find((l) => /** @type {any} */ (l).dataset.id === ids.synth)).getBoundingClientRect();
      const n = song().trackOrder.length;
      kit.scrollIntoView({ block: 'center' });
      await sleep(100);
      await drag(win, kit, sl.left + sl.width * 0.6, sl.top + sl.height / 2);
      check('a drum kit dropped on a synth\'s row does not replace the synth: it makes a new drum kit',
        song().trackOrder.length === n + 1 && song().tracks[ids.synth].kind === 'synth' && song().tracks[song().trackOrder[n]].kind === 'drums', song().trackOrder.map((/** @type {string} */ t) => song().tracks[t].kind).join(', '));
    }
  }

  // Deleting a pattern takes its blocks along; the picked pattern stays a pattern of the song.
  d.act('patternTool', { tool: 'delete', id: p2 });
  await sleep(250);
  check('deleting a pattern takes its blocks off the playlist and leaves a pattern picked',
    !song().patterns[p2] && !Object.values(song().placements).some((/** @type {any} */ p) => p.patternId === p2) && allSayNow(), said().join(' | '));

  /** @returns {boolean} the picked pattern is in the song and every shown place agrees on its name */
  function allSayNow() {
    const id = ui().patternId;
    if (!song().patterns[id]) return false;
    const name = text('.pat-picker-name .pat-name');
    return text('.pat-list .pat-row.is-picked .pat-name') === name && text('.seq-pattern-chip') === name;
  }
}

main().catch((err) => {
  check('the check ran to the end', false, err instanceof Error ? err.message + ' ' + (err.stack || '').slice(0, 300) : String(err));
  render();
});
