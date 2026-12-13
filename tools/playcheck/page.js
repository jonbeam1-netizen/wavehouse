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
//   - item 73: the same pattern may be put over itself by a click (no red note); the lower block's
//     quiet part is drawn dimmed
//   - the sequencer has a line for every instrument; its piano roll button (item 127) opens the piano roll
//   - a sound dragged from the browser onto an instrument's row changes its sound (one undo
//     step); dropped on the last line it makes a new instrument
//   - stage 2b, the mixer: the number box on a sequencer line (a drag, its menu) sets the
//     instrument's mixer track, and the instrument window's bar and the mixer strip show the same
//     number; an effect put into slot 8 of an empty strip and dragged to slot 3; that strip's
//     meters move while the pattern plays; step 53b, routes at the foot of the strips: the arrow,
//     its right click menu, the route knob (drag, undo, double-click), "remove", a dimmed arrow
//     where a route would close a loop, the lines following the pick, the "goes nowhere" sign
//   - stage 3a, the sampler: "+ Sampler" adds one with a line of its own; it plays from the
//     picked pattern; its instrument window has a control for every param
//   - stage 3b, the screens: the sampler's sound picked through the real sound picker (one undo
//     step); its Start mark dragged on the wave in a window drawn smaller than its design size (the
//     pointer lands where the hand is, one undo step); a built-in sound dragged from the browser
//     onto a kit's pad row (that pad plays it, one undo step); the kit's drum piano roll: a click on
//     a drum's tab plays it, a click on its grid puts a hit on that drum's row
//   - stage 4, players' own sound files (checkOwnSounds): samples loaded through GAME.debug.sounds and
//     their wave drawn; the sampler's real "From my PC…" file picker (the file chooser itself is the
//     one thing a check cannot open: the picked file is handed to the real picker element, and the
//     input layer takes it from there), its refusal sentence for a long file; "This song's sounds"
//     in the picker; the browser's loaded sound dragged onto a kit's pad row; a sound file dropped
//     from the PC on a pad row; removing a sound that is used is refused with the reason shown;
//     a friend's sound this PC does not have marked on the pad, its sequencer row, the mixer chip and
//     the sampler's wave; the setting's switch in Settings; the question on the way
//     into a room (and Escape calls it off, no room made); a sampler window smaller than a synth's
//   - item 57 (checkItem57): the top bar's Record, metronome, count-in and Snap buttons clicked;
//     Play with Record on counts in (the bar read-out below zero), then the music starts; PC keys
//     pressed while recording write notes into the picked pattern (one undo step); the metronome's
//     clicks counted; a MIDI keyboard (a stand-in for Web MIDI handed to the input layer: real
//     hardware is not tested) picked in Song > Settings: its notes play with their velocity, the
//     pitch bend and mod wheel reach the picked synth, a note played on it while recording is
//     written with its velocity; "Off" lets go; a browser without Web MIDI says so and nothing breaks
//   - item 58 (checkItem58): a new song uses the even-loudness pan law; Song > Settings, "Pan law":
//     "Old" clicked (one undo step back); the piano roll's lane has Pan, Release and Slide tabs, and
//     a drag drawn across the lane with the real pointer sets every note it passes
//   - item 66 (checkItem66): a pattern is as long as what is in it (grows and shrinks, one undo step,
//     never-stretched blocks follow, stretched ones keep theirs); the sequencer's Show tab; on the
//     playlist with the real pointer: a click on a block picks its pattern and length without picking
//     the block, the next click on empty space puts that length down; an edge drag sets that length;
//     Shift + drag carries a copy (one undo step); Alt while dragging snaps to single steps; a
//     right-drag rubs out several blocks (one undo step); Ctrl+click and the Select tool still pick
//   - item 68 (checkItem68): the top bar's fullscreen button, pressed with the real pointer, asks the
//     browser (a check page's frame may not fill the screen: then the game says so, no error); the
//     page going into and out of fullscreen lights the button and changes its words; its hint
//   - batch 3 (checkBatch3): "Save preset" in a synth window's preset bar asks for a name (Enter
//     keeps it), the sampler's ⋯ menu in the sequencer does too (Save clicked); both show under My sounds
//     in the Browser with their kind's symbol, kept in their own storage entry; a click hears one, its
//     arrow loads it (the whole patch, one undo step, its name in the song); the same name asks to
//     replace; rename (Enter), search, delete asks first (Keep, then Delete), Bring back; Escape calls
//     the question off; one and all saved to a file and that file imported again (names get a number);
//     a file that is not presets, and one with a broken preset in it, are refused or cut, with the
//     reason shown; Settings' own defaults clicked (snaps, new note length, the PC piano's octave, kept)
//   - items 90 and 93 (item90.js): notes drawn across 4 bars and taken away again (piano roll Paint +
//     right-drag, Draw + right-clicks, step sequencer clicks): the pattern and its block are 1 bar
//     again and the engine loops 1 bar; a Draw press past the end dragged on, then undo / redo are
//     exact (that file's header lists them). ?only=item90 runs only those
//   - item 60 (checkItem60): the hint bar says in plain words what a synth part (oscillator, filter,
//     routes) and a modulation source (envelope, LFO, random) is
//   - item 92 (item92roll.js): the piano roll's mouse the FL way, every gesture with real pointer,
//     modifier-key and wheel events (that file's header lists them). ?only=item92 runs only those
//   - item 64 (phone mode, part 2, playcheck/phone.js): the game with ?phone=1 in frames of 390 x 844,
//     844 x 390 and 768 x 1024: the tabs, nothing moving, no sideways scroll, everything reachable,
//     targets and text sizes, the sticky Ctrl and the Copy / Paste / Dup buttons. ?only=phone runs only those
//   - item 146 (item146.js): the pad's Drum picker with real presses and keys: every drum type has a
//     kind; it opens on the pad's kind with the kit's style first; a kind, the search, Down in the
//     search, a pick (one undo step), Escape, a click beside it, the arrows beside the box. ?only=item146
//   - items 151, 144, 143 (item151.js): the Browser's sections in Jon's order, dragged by their caption
//     band into the player's own order (kept, a reload shows it, Escape calls it off, "↺ Order" puts
//     the first order back). ?only=item151
// Before a click on a canvas (or a look at the screen) that must show what just changed, it waits
// until the game has drawn every change (GAME.debug.drawn), not a fixed time: a hidden browser
// window draws only about once a second.
// It does not prove how anything looks or sounds.
// Results show on the page and on window.GAME.debug.playCheck.

import { SAVE_VERSION } from '../../version.js';
import { checkItem92Playlist } from './item92playlist.js';

/** ?only=item92pl runs only the playlist part of item 92 (after the start checks), for quick work on it. */
const ONLY = new URLSearchParams(location.search).get('only') || '';
import { checkItem92Roll } from './item92roll.js';
import { checkFlTrack } from './fltrack.js';
import { checkItem95 } from './item95.js';
import { checkItem124 } from './item124.js';
import { checkItem133 } from './item133.js';
import { checkItem134 } from './item134.js';
import { checkItem146 } from './item146.js';
import { checkItem151, checkItem144, checkItem143 } from './item151.js';
import { checkRealHand } from './realhand.js';
import { handPress, handNotes } from './hand.js';
import { checkItem90And93 } from './item90.js';
import { checkTouch } from './touch.js';
import { checkPhone } from './phone.js';
import { helpSections, helpActionKey } from '../../view/helpScreen.js';
import { checkItem94 } from './item94.js';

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
 * Waits until the game has drawn every change asked for (GAME.debug.drawn), so a click on a
 * canvas or a look at the screen finds what just changed. A hidden browser window draws only now
 * and then: a fixed sleep is not enough there, this waits as long as it takes (up to 5 s).
 * @param {any} d   the game's GAME.debug
 * @returns {Promise<boolean>}
 */
function shown(d) {
  return until(() => d.drawn(), 5000);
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
  // Item 123: the recorded drums (FLAC files) are not fetched at the start. The browser keeps 250
  // resource entries by default (the game's own files fill that): room for the later ones.
  const entriesAtStart = win.performance.getEntriesByType('resource').length;
  win.performance.setResourceTimingBufferSize(20000);
  const flacsAtStart = win.performance.getEntriesByType('resource').filter((/** @type {any} */ e) => /\.flac(\?|$)/.test(e.name)).length;
  check('item 123: no recorded drum file is fetched at the start', flacsAtStart === 0 && entriesAtStart < 250, flacsAtStart + ' fetched (' + entriesAtStart + ' files listed)');
  // ?only=phone: only the item 64 phone mode checks (their own frames).
  if (ONLY === 'phone') {
    check('the PC game is not in phone mode (no ?phone=1, a mouse)', d.info().phone === false && !win.document.querySelector('.phone-bar'));
    frame.remove();
    await checkPhone({ check, sleep, until });
    render();
    return;
  }
  if (ONLY === 'fltrack') {
    await checkFlTrack(win, d, { check, sleep, until, shown });
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }
  // ?only=item90: only the checks of items 90 and 93 (a quick run while working on them).
  if (new URLSearchParams(location.search).get('only') === 'item90') {
    await until(() => d.engine().status === 'running', 8000);
    await checkItem90And93(win, d, { check, sleep, until, shown });
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }
  // ?only=item66: only the checks of items 66 and 126 (a pattern's length: Auto, or set by hand with
  // the sequencer's end handle), then the playlist part that follows them.
  if (ONLY === 'item66') {
    await checkItem66(win, d);
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }
  // ?only=item124: only the checks of items 124 and 125 (the instrument window's title bar, the
  // empty part for moving every window).
  if (ONLY === 'item124') {
    await checkItem124(win, d, { check, sleep, until, shown });
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }
  // ?only=item133: only the checks of item 133 (the modulation ring around a knob is easy to grab).
  if (ONLY === 'item133') {
    await checkItem133(win, d, { check, sleep, until, shown });
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }
  // ?only=item134: only the checks of item 134 part B (the synth window's envelope, LFO and source zones).
  if (ONLY === 'item134') {
    await checkItem134(win, d, { check, sleep, until, shown });
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }
  // ?only=item151: only the checks of the Browser pass (items 151, 144, 143).
  if (ONLY === 'item151') {
    await checkItem151(win, d, { check, sleep, until, shown, press });
    await checkItem144(win, d, { check, sleep, until, shown, press });
    await checkItem143(win, d, { check, sleep, until, shown, press });
    check('every press landed where a real mouse would (nothing lay on top of the button pressed)', handNotes.length === 0, handNotes.length + ': ' + handNotes.slice(0, 24).join(' | '));
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }
  // ?only=item146: only the checks of item 146 (the pad's Drum picker).
  if (ONLY === 'item146') {
    await checkItem146(win, d, { check, sleep, until, shown });
    check('every press landed where a real mouse would (nothing lay on top of the button pressed)', handNotes.length === 0, handNotes.length + ': ' + handNotes.slice(0, 24).join(' | '));
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }
  // ?only=realhand: only the real-mouse cases of the 0.010 fixes (tools/playcheck/realhand.js).
  if (ONLY === 'realhand') {
    await checkRealHand(win, d, { check, sleep, until, shown });
    check('every press landed where a real mouse would (nothing lay on top of the button pressed)', handNotes.length === 0, handNotes.length + ': ' + handNotes.slice(0, 24).join(' | '));
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }
  // ?only=item95: only the checks of item 95 (the playlist's tool row and snap menu).
  if (ONLY === 'item95') {
    await until(() => d.engine().status === 'running', 8000);
    await checkItem95(win, d, { check, sleep, until, shown });
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }
  if (ONLY === 'item92pl') {
    await checkItem92Playlist(win, d, { check, sleep, until, shown });
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }

  d.act('newSong');
  await sleep(600);
  const song = () => d.song();
  check('a new song is song format 22 (no lane muted) with a first, empty pattern (Auto length), no loaded sounds, no automation clips, and the master plus 16 mixer tracks', song().format === 22 && song().patterns[song().patternOrder[0]].fixedSteps === null && JSON.stringify(song().lanes) === '{}' && song().patternOrder.length === 1
    && !!song().autos && Object.keys(song().autos).length === 0
    && !!song().sounds && Object.keys(song().sounds).length === 0 && Object.keys(song().patterns[song().patternOrder[0]].parts).length === 0
    && song().mixer.length === 17 && song().trackOrder.every((/** @type {string} */ t) => song().tracks[t].mixer === 0),
  JSON.stringify({ format: song().format, order: song().patternOrder, mixer: song().mixer.length }));
  const drums = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'drums');
  const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
  check('the new song has a drum and a synth instrument', !!drums && !!synth);
  // Item 149 stage 3: a new song's kit is the fresh 16-pad Init Kit.
  const kitNow = drums ? song().tracks[drums] : null;
  const init16 = d.defs().presets.drums.find((/** @type {any} */ p) => p.id === 'allround-16');
  check('item 149: a new song\'s drum kit is the fresh All-round kit (allround-16), every pad as the kit sets it', !!kitNow && !!init16 && !!kitNow.preset && kitNow.preset.id === 'allround-16'
    && Object.keys(init16.params).every((k) => kitNow.params[k] === init16.params[k]), kitNow && kitNow.preset ? kitNow.preset.id + ' ' + kitNow.preset.name : 'none');
  const running = await until(() => d.engine().status === 'running', 8000);
  check('the sound engine runs (silently)', running, 'engine status: ' + d.engine().status + ', audio: ' + d.audioState());
  // ?only=touch: only the item 64 touch checks (a quick run while working on them).
  if (ONLY === 'touch') {
    await checkTouch(win, d, { check, sleep, until, shown });
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }
  if (ONLY === 'batch6') {
    await checkBatch6(win, d);
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }
  // ?only=item92: only the piano roll's FL mouse checks (a quick run while working on them).
  if (new URLSearchParams(location.search).get('only') === 'item92') {
    await checkItem92Roll(win, d, { check, sleep, until, shown, press });
    check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
    frame.remove();
    render();
    return;
  }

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
  await checkMixer(win, d, { drums, synth, pid });
  await checkSampler(win, d);
  await checkSamplerScreens(win, d, { drums });
  await checkOwnSounds(win, d, { drums });
  await checkSeqJobs(win, d);
  await checkItem57(win, d);
  await checkItem58(win, d);
  await checkItem58Auto(win, d);
  await checkItem66(win, d);
  await checkItem90And93(win, d, { check, sleep, until, shown });
  await checkItem68(win, d);
  await checkItem60(win, d);
  await checkItem74(win, d);
  await checkItem75(win, d);
  await checkItem69And72(win, d);
  await checkBatch1(win, d);
  await checkItem26();
  await checkItem78(win, d);
  await checkBatch2(win, d);
  await checkItem83(win, d);
  await checkItem80(win, d);
  await checkItem94(win, d, { check, shown, press });
  await checkBatch3(win, d);
  await checkBatch4(win, d);
  await checkSustain(win, d);
  await checkPadKeys(win, d);
  await checkBatch5a(win, d);
  await checkItem92Playlist(win, d, { check, sleep, until, shown });
  await checkItem92Roll(win, d, { check, sleep, until, shown, press });
  await checkFlTrack(win, d, { check, sleep, until, shown });
  await checkItem95(win, d, { check, sleep, until, shown });
  await checkItem124(win, d, { check, sleep, until, shown });
  await checkItem133(win, d, { check, sleep, until, shown });
  await checkItem134(win, d, { check, sleep, until, shown });
  await checkItem146(win, d, { check, sleep, until, shown });
  await checkItem151(win, d, { check, sleep, until, shown, press });
  await checkItem144(win, d, { check, sleep, until, shown, press });
  await checkItem143(win, d, { check, sleep, until, shown, press });
  await checkRealHand(win, d, { check, sleep, until, shown });
  await checkBatch6(win, d);
  await checkTouch(win, d, { check, sleep, until, shown });
  // Item 64, phone mode part 2: in frames of their own.
  check('the PC game is not in phone mode (no ?phone=1, a mouse)', d.info().phone === false && !win.document.querySelector('.phone-bar'));
  await checkPhone({ check, sleep, until });
  check('no window named Clips is left on the desk', !d.windows.list().some((/** @type {any} */ x) => x.id === 'clips'));
  check('every press landed where a real mouse would (nothing lay on top of the button pressed)', handNotes.length === 0, handNotes.length + ': ' + handNotes.slice(0, 24).join(' | '));
  check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
  frame.remove();
  render();
}

/**
 * A hand's press on a button: pointer down, mouse down, pointer up, mouse up, then the click the
 * browser makes of them, at the button's middle. As with a real mouse they go to what is on top
 * there (tools/playcheck/hand.js); a button that lay under something else is noted, and the check
 * "every press landed where a real mouse would" at the end lists it.
 * @param {any} win
 * @param {Element} el
 * @returns {void}
 */
function press(win, el) {
  handPress(win, el);
}

/**
 * Batch 1 (items 23 G, 23 D, 26, Ctrl+S, 13 e), driven with the real pointer and keys:
 *   - a click on a sound in the Browser plays it (the sound thread's preview count and its level move,
 *     the speakers stay silent), lights it and changes nothing in the song; a click on another cuts it;
 *     it goes quiet by itself; a double-click and the load button load as before; Settings' switch
 *     turns it off (a click then plays nothing) and on again;
 *   - every Browser list has a search box that narrows it (kits, sampler presets, built-in sounds);
 *   - the PC keys' letters come from the key map (Z on the lowest note, Q an octave up);
 *   - Ctrl+S saves the song (the download is caught here), and the browser's own save box is held back,
 *     also while a text field has the keyboard;
 *   - Tap tempo: four presses of Tap set the tempo once the tapping stops (one undo step); Shift+T taps;
 *   - item 13 e: a press on Undo straight after an edit, then on Redo at once, both work.
 * @param {any} win
 * @param {any} d
 * @returns {Promise<void>}
 */
async function checkBatch1(win, d) {
  const doc = win.document;
  const song = () => d.song();
  const ui = () => d.ui();
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  if (d.sessionStore.session.playing) d.act('playToggle');
  await until(() => !d.meter().playing, 3000);
  d.act('newSong');
  await sleep(600);
  if (!ui().browserOpen) d.act('paneToggle', { id: 'browser' });
  await shown(d);
  const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
  const drums = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'drums');
  d.act('trackSelect', { id: synth });
  await shown(d);
  const item = (/** @type {string} */ id) => /** @type {HTMLElement|null} */ (doc.querySelector('.browser-pane .sound-item[data-id="' + id + '"]'));
  const presets = d.defs().presets;
  const synthId = (presets.synth.find((/** @type {any} */ p) => p.id !== 'init' && p.tag === 'bass') || presets.synth[1]).id;
  const kitId = presets.drums[presets.drums.length - 1].id;
  const bankId = 'bank:' + d.defs().sounds.list[0].id;
  // Item 144: the drum hits fold by kind (all folded at first): open the first sound's kind.
  const bankKind = d.defs().sounds.list[0].kind;
  if (bankKind && !(ui().drumKindsOpen || []).includes(bankKind)) d.act('browserKind', { id: bankKind });

  // ---- 23 G: a click plays it, and nothing else.
  const hash0 = d.hash();
  const count0 = d.meter().previews || 0;
  const el1 = item(synthId);
  if (el1) { el1.scrollIntoView({ block: 'center' }); press(win, el1); }
  let peak = 0;
  const heard = await until(() => { const m = d.meter(); peak = Math.max(peak, m.previewPeak || 0); return (m.previews || 0) > count0 && peak > 0.0005; }, 5000);
  await shown(d);
  check('batch 1: a click on a synth sound in the Browser plays it (the preview count and level move), the speakers stay silent (muted)',
    !!el1 && heard && d.outputPeakNow() === 0, JSON.stringify({ el: !!el1, previews: d.meter().previews, peak, out: d.outputPeakNow() }));
  check('batch 1: the clicked sound is lit while it is heard, and the click changed nothing in the song (no load, no undo step)',
    !!el1 && el1.classList.contains('is-previewing') && d.hash() === hash0 && ui().patch[synth] && ui().patch[synth].id !== synthId, JSON.stringify({ lit: el1 && el1.className, same: d.hash() === hash0 }));
  const kitEl = item(kitId);
  if (kitEl) { kitEl.scrollIntoView({ block: 'center' }); press(win, kitEl); }
  const second = await until(() => (d.meter().previews || 0) > count0 + 1, 3000);
  await shown(d);
  check('batch 1: a click on a drum kit plays it at once (a second preview), the first goes out', second && !!el1 && !el1.classList.contains('is-previewing') && !!kitEl && kitEl.classList.contains('is-previewing'),
    JSON.stringify({ second, previews: d.meter().previews }));
  // Item 123's check (a click on the kit of recorded drums fetches its files) went with the Acoustic Kit
  // (item 145: moved to archive/item123-acoustic-kit/). The last kit is now Stone Hall (layered drums).
  const bankEl = item(bankId);
  if (bankEl) { bankEl.scrollIntoView({ block: 'center' }); press(win, bankEl); }
  peak = 0;
  const bankHeard = await until(() => { const m = d.meter(); peak = Math.max(peak, m.previewPeak || 0); return (m.previews || 0) > count0 + 2 && peak > 0.0005; }, 5000);
  check('batch 1: a click on a built-in sound plays it too', bankHeard, JSON.stringify({ previews: d.meter().previews, peak }));
  // Cut by itself: quiet after about 1.5 s (data/tuning.json preview.maxMs) and the light goes out.
  await sleep(2200);
  let after = 0;
  await until(() => { after = d.meter().previewPeak || 0; return true; }, 10);
  await sleep(300);
  after = Math.max(after, d.meter().previewPeak || 0);
  await shown(d);
  check('batch 1: a preview is cut by itself (quiet about 1.5 s on) and its light goes out', after < 0.0002 && !doc.querySelector('.browser-pane .is-previewing'), 'level ' + after.toFixed(5));
  check('batch 1: three previews later the song is still the same', d.hash() === hash0);

  // Double-click loads (the two clicks also preview; the second click is the load).
  if (el1) { press(win, el1); press(win, el1); }
  await shown(d);
  check('batch 1: a double-click on a synth sound loads it on the selected synth (one undo step)', !!ui().patch[synth] && ui().patch[synth].id === synthId && d.hash() !== hash0,
    JSON.stringify(ui().patch[synth]));
  d.act('undo');
  await shown(d);
  check('batch 1: one undo takes that load back', d.hash() === hash0);
  // The load button.
  d.act('trackSelect', { id: drums });
  await shown(d);
  const loadBtn = /** @type {HTMLElement|null} */ (kitEl && kitEl.parentElement ? kitEl.parentElement.querySelector('.sound-load') : null);
  if (loadBtn) press(win, loadBtn);
  await shown(d);
  check('batch 1: the load button beside a drum kit loads it on the selected kit', !!loadBtn && !!ui().patch[drums] && ui().patch[drums].id === kitId, JSON.stringify(ui().patch[drums]));
  const hint = loadBtn && d.hints ? JSON.stringify(d.hints.about(loadBtn)) : '';
  const hint2 = el1 && d.hints ? JSON.stringify(d.hints.about(el1)) : '';
  check('batch 1: the hint bar says a click hears a sound and a double-click loads it; the load button says it loads', /hear/i.test(hint2) && /Double-click/i.test(hint2) && /Loads it/i.test(hint), hint2.slice(0, 160) + ' / ' + hint.slice(0, 120));
  d.act('undo');

  // Settings: the switch off (a click plays nothing), then on again.
  d.act('menu', { id: 'settings' });
  await shown(d);
  const sw = /** @type {HTMLElement|null} */ ([...doc.querySelectorAll('.topbar .preview-setting .setting-switch')].find((e) => /** @type {any} */ (e).getClientRects().length > 0) || null);
  if (sw) press(win, sw);
  await shown(d);
  const offOk = ui().previewOn === false && !!sw && !sw.classList.contains('is-on');
  d.act('cancel');
  await shown(d);
  const c1 = d.meter().previews || 0;
  if (el1) press(win, el1);
  await sleep(600);
  check('batch 1: Settings, "Hear a sound when you click it" switched off with the real pointer: a click on a sound then plays nothing', offOk && (d.meter().previews || 0) === c1,
    JSON.stringify({ sw: !!sw, on: ui().previewOn, previews: d.meter().previews, c1 }));
  d.act('previewToggle');
  check('batch 1: switched on again (kept in the settings of this PC)', ui().previewOn === true);

  // ---- Search boxes on every Browser list.
  const boxes = [...doc.querySelectorAll('.browser-pane .sound-search')].filter((e) => !/** @type {any} */ (e).hidden);
  check('batch 1: the Browser has a search box for the synth sounds, the drum kits, the sampler presets and the built-in sounds', boxes.length === 4, boxes.length + ' boxes');
  /** @param {HTMLInputElement} box @param {string} text @returns {Promise<void>} */
  const type = async (box, text) => { box.focus(); box.value = text; box.dispatchEvent(new win.Event('input', { bubbles: true })); await shown(d); };
  const visible = (/** @type {string} */ sel) => [...doc.querySelectorAll(sel)].filter((e) => /** @type {any} */ (e).getClientRects().length > 0);
  const kitBox = /** @type {any} */ (doc.querySelector('.browser-pane .sound-search[data-id="kits"]'));
  const kitName = presets.drums[presets.drums.length - 1].name;
  const kitWord = kitName.slice(0, 5).trim().toLowerCase();
  if (kitBox) await type(kitBox, kitName.slice(0, 5));
  const kitsShown = kitBox ? visible('.browser-pane .sound-item[data-id]').filter((e) => presets.drums.some((/** @type {any} */ p) => p.id === /** @type {any} */ (e).dataset.id)) : [];
  check('batch 1: typing in the drum kits\' search box narrows that list to the kits with that name', !!kitBox && kitsShown.length >= 1 && kitsShown.length < presets.drums.length && kitsShown.every((e) => /** @type {any} */ (e).textContent.toLowerCase().includes(kitWord)),
    kitsShown.length + ' of ' + presets.drums.length);
  if (kitBox) await type(kitBox, '');
  // Item 149 stage 3: the fresh kits first, then "Older kits", folded until clicked (both kit lists);
  // a search finds an older kit while folded.
  {
    const fresh = presets.drums.filter((/** @type {any} */ p) => p.shelf !== 'old').map((/** @type {any} */ p) => p.id);
    const older = presets.drums.filter((/** @type {any} */ p) => p.shelf === 'old').map((/** @type {any} */ p) => p.id);
    if (d.ui().olderKitsOpen) d.act('kitsOlder', {});
    await shown(d);
    const list = /** @type {HTMLElement|null} */ (doc.querySelector('.browser-pane .sound-search[data-id="kits"]'));
    const box = list ? /** @type {HTMLElement} */ (list.closest('.sound-list')) : null;
    const head = box ? /** @type {HTMLElement|null} */ (box.querySelector('.sound-older')) : null;
    const ids = (/** @type {string} */ sel) => (box ? [...box.querySelectorAll(sel)].filter((e) => /** @type {any} */ (e).getClientRects().length > 0).map((e) => /** @type {any} */ (e).dataset.id) : []);
    const top = ids('.sound-items:not(.sound-items-older) .sound-item');
    check('item 149: the Browser\'s kits list shows the ' + fresh.length + ' fresh kits, then the "Older kits" heading, the older kits folded', fresh.length === 7 && top.join() === fresh.join()
      && !!head && head.getClientRects().length > 0 && /Older kits/.test(head.textContent || '') && ids('.sound-items-older .sound-item').length === 0, top.join(',') + ' / ' + (head ? head.textContent : 'no heading'));
    if (head) { press(win, head); await shown(d); }
    const opened = ids('.sound-items-older .sound-item');
    check('item 149: a click on "Older kits" shows the ' + older.length + ' older kits under it', older.length === 19 && opened.join() === older.join() && d.ui().olderKitsOpen === true, opened.length + ' shown');
    if (head) { press(win, head); await shown(d); }
    check('item 149: a second click folds them again', ids('.sound-items-older .sound-item').length === 0 && !d.ui().olderKitsOpen);
    if (kitBox) await type(kitBox, 'long boom');
    const found = ids('.sound-item');
    check('item 149: a search finds an older kit while folded ("long boom": Long Boom)', found.join() === 'long-boom', found.join(','));
    if (kitBox) await type(kitBox, '');
  }
  const smpBox = /** @type {any} */ (doc.querySelector('.browser-pane .sound-search[data-id="samplers"]'));
  if (smpBox) await type(smpBox, 'zzqx');
  const smpNone = smpBox ? visible('.browser-pane .sound-list .empty-note').some((e) => /No sound with that name/.test(/** @type {any} */ (e).textContent)) : false;
  check('batch 1: a search with no match in the sampler presets says so', smpNone);
  if (smpBox) await type(smpBox, '');
  const bankBox = /** @type {any} */ (doc.querySelector('.browser-pane .sound-search[data-id="bank"]'));
  const oneShot = d.defs().sounds.list[d.defs().sounds.list.length - 1];
  if (bankBox) await type(bankBox, oneShot.name);
  const bankShown = visible('.browser-pane .sound-item[data-id^="bank:"]');
  check('batch 1: the built-in sounds\' search box finds a sound by its name across both groups', !!bankBox && bankShown.length >= 1 && bankShown.length < d.defs().sounds.list.length && bankShown.some((e) => /** @type {any} */ (e).dataset.id === 'bank:' + oneShot.id),
    bankShown.length + ' shown');
  if (bankBox) await type(bankBox, '');
  bankBox && bankBox.blur();
  // (Item 144: every sound of the kinds that are open, and every one-shot; the other kinds stay folded.)
  const openKinds = ui().drumKindsOpen || [];
  const bankAll = d.defs().sounds.list.filter((/** @type {any} */ s) => !s.kind || openKinds.includes(s.kind)).length;
  check('batch 1: cleared, every list shows all its sounds again (the built-in sounds: those of the open kinds)', visible('.browser-pane .sound-item[data-id^="bank:"]').length === bankAll,
    visible('.browser-pane .sound-item[data-id^="bank:"]').length + ' of ' + bankAll);

  // ---- 23 D: PC key letters.
  const pk = ui().pcKeys || [];
  const at = (/** @type {number} */ o) => (pk.find((/** @type {any} */ k) => k.offset === o) || {}).label;
  check('batch 1: the piano strips get the PC keys\' letters from the key map (Z on the lowest note, S on the next, Q an octave up)', pk.length >= 29 && at(0) === 'Z' && at(1) === 'S' && at(12) === 'Q' && at(28) === 'P', JSON.stringify(pk.slice(0, 14)));

  // ---- Ctrl+S.
  /** @type {string[]} */
  const downloads = [];
  const realClick = win.HTMLAnchorElement.prototype.click;
  win.HTMLAnchorElement.prototype.click = function () { if (this.download) downloads.push(this.download); else realClick.call(this); };
  const ctrlS = (/** @type {EventTarget} */ target) => {
    const ev = new win.KeyboardEvent('keydown', { code: 'KeyS', key: 's', ctrlKey: true, bubbles: true, cancelable: true });
    target.dispatchEvent(ev);
    return ev.defaultPrevented;
  };
  const held = ctrlS(win);
  await until(() => downloads.length >= 1, 4000);
  const inField = kitBox ? (kitBox.focus(), ctrlS(kitBox)) : false;
  await until(() => downloads.length >= 2, 4000);
  if (kitBox) kitBox.blur();
  win.HTMLAnchorElement.prototype.click = realClick;
  check('batch 1: Ctrl+S saves the song to a file (the Song menu\'s Save) and holds back the browser\'s own save box', held && downloads.length >= 1 && /\.json$/i.test(downloads[0] || ''), JSON.stringify({ held, downloads }));
  check('batch 1: Ctrl+S works while a search box has the keyboard too', inField && downloads.length >= 2, JSON.stringify({ inField, downloads }));
  d.act('cancel');

  // ---- Item 86: the time beside the bar position (00:00 at the start, tenths in a wide bar, from the sound clock).
  {
    const timeEl = () => /** @type {HTMLElement|null} */ (doc.querySelector('.topbar .pos-time .readout-value'));
    const timeNow = () => ((timeEl() || {}).textContent || '');
    const secs = (/** @type {string} */ t) => { const m = /^(\d+):(\d\d)(?:\.(\d))?$/.exec(t); return m ? Number(m[1]) * 60 + Number(m[2]) + Number(m[3] || 0) / 10 : NaN; };
    if (d.sessionStore.session.playing) d.act('stop');
    d.store.request({ op: 'songSet', key: 'bpm', value: 120 });
    d.act('songSeek', { step: 0 });
    await sleep(300);
    await shown(d);
    const start = timeNow();
    const inBox = !!timeEl() && !!timeEl().closest('.cl-pos') && !!doc.querySelector('.topbar .cl-pos .readout-fixed-7');
    check('item 86: the time reads 00:00 at the start (00:00.0 in a wide bar), in the same box as the bar position', /^00:00(\.0)?$/.test(start) && inBox, JSON.stringify({ start, inBox }));
    d.act('songSeek', { step: 150 });
    await sleep(300);
    await shown(d);
    const at10 = timeNow();
    check('item 86: with the play start at bar 10 (step 150, 120 BPM) the time reads 00:18 (00:18.7 in a wide bar) while stopped', /^00:18(\.7)?$/.test(at10) && at10.length === start.length, at10);
    d.act('songSeek', { step: 0 });
    d.sessionStore.request({ op: 'play', mode: 'song', fromStep: 0 });
    await until(() => d.meter() && d.meter().playing, 3000);
    // Whole seconds outside the wide band: waits long enough for each reading to have moved on.
    await sleep(1300);
    await shown(d);
    const t1 = timeNow();
    await sleep(1300);
    await shown(d);
    const t2 = timeNow();
    const stepSecs = d.meter() ? (d.meter().step * 15) / 120 : NaN;
    check('item 86: while the song plays the time goes on (and agrees with the sound clock\'s position)', secs(t1) > 0 && secs(t2) > secs(t1) && Math.abs(secs(t2) - stepSecs) < 1.1, JSON.stringify({ t1, t2, stepSecs }));
    d.act('stop');
    await until(() => !d.sessionStore.session.playing, 2000);
    await sleep(300);
    await shown(d);
    const back = timeNow();
    check('item 86: after the stop the time is back at the play start (00:00)', back === start, back);
  }

  // ---- Item 87: the tempo the FL way, with the real pointer and wheel: the whole BPM and the
  // hundredths are two drag zones (6 px a step, data/keymap.json drag.stepPixels).
  {
    const wholeZ = /** @type {HTMLElement|null} */ (doc.querySelector('.topbar .tempo-whole'));
    const fracZ = /** @type {HTMLElement|null} */ (doc.querySelector('.topbar .tempo-frac'));
    const field = /** @type {HTMLInputElement|null} */ (doc.querySelector('.topbar .tempo-input'));
    const bpm = () => song().bpm;
    const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 1e-6;
    d.store.request({ op: 'songSet', key: 'bpm', value: 120 });
    await shown(d);
    const up30 = async (/** @type {HTMLElement} */ z) => { const r = z.getBoundingClientRect(); await drag(win, z, r.left + r.width / 2, r.top + r.height / 2 - 30); await shown(d); };
    const wheel = async (/** @type {HTMLElement} */ z, /** @type {number} */ dy, /** @type {boolean} */ shift) => {
      const r = z.getBoundingClientRect();
      z.dispatchEvent(new win.WheelEvent('wheel', { deltaY: dy, deltaX: 0, deltaMode: 0, shiftKey: shift, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
      await sleep(80);
    };
    const both = !!wholeZ && !!fracZ && !!field && wholeZ.textContent === '120' && fracZ.textContent === '00';
    check('item 87: the tempo shows its whole BPM and its hundredths as two parts ("120" and "00")', both, JSON.stringify({ w: wholeZ && wholeZ.textContent, f: fracZ && fracZ.textContent }));
    if (both && wholeZ && fracZ && field) {
      await up30(wholeZ);
      const afterWhole = bpm();
      check('item 87: dragging the whole number up 30 px adds 5 BPM (1 BPM per 6 px), the hundredths stay', near(afterWhole, 125), String(afterWhole));
      d.store.undo();
      await shown(d);
      check('item 87: that whole drag is one undo step', near(bpm(), 120), String(bpm()));
      await up30(fracZ);
      check('item 87: dragging the hundredths up 30 px adds 0.05 BPM', near(bpm(), 120.05), String(bpm()));
      d.store.undo();
      await shown(d);
      await wheel(wholeZ, -100, false);
      await wheel(wholeZ, -100, false);
      check('item 87: two wheel notches up over the whole number add 2 BPM', near(bpm(), 122), String(bpm()));
      await sleep(700);
      await wheel(wholeZ, -100, true);
      check('item 87: Shift + wheel over the whole number adds 0.01 BPM', near(bpm(), 122.01), String(bpm()));
      await sleep(700);
      await wheel(fracZ, 100, false);
      await wheel(fracZ, 100, false);
      check('item 87: two wheel notches down over the hundredths take 0.02 BPM off', near(bpm(), 121.99), String(bpm()));
      // A single click does not type; a double-click does.
      press(win, wholeZ);
      await sleep(400);
      await shown(d);
      const oneClick = doc.activeElement === field;
      press(win, wholeZ);
      await sleep(60);
      press(win, wholeZ);
      await sleep(80);
      await shown(d);
      const typing = doc.activeElement === field && win.getComputedStyle(field).opacity === '1';
      check('item 87: a single click on the tempo does not type, a double-click opens the field to type in', !oneClick && typing, JSON.stringify({ oneClick, typing }));
      // Typed text: the browser sends "change" when the field loses the keyboard (Enter blurs it); a
      // value set from script does not, so the check sends it as the browser would.
      field.value = '98.5';
      field.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
      field.dispatchEvent(new win.Event('change', { bubbles: true }));
      await sleep(80);
      await shown(d);
      check('item 87: typing 98.5 and Enter sets the tempo to 98.5', near(bpm(), 98.5) && doc.activeElement !== field, String(bpm()));
      press(win, fracZ);
      await sleep(60);
      press(win, fracZ);
      await sleep(80);
      field.value = '200';
      field.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      await sleep(80);
      await shown(d);
      check('item 87: typing 200 and Escape leaves the tempo as it was (the field shows it again)', near(bpm(), 98.5) && doc.activeElement !== field && field.value === '98.50', String(bpm()) + ' ' + field.value);
      await sleep(400);
      const r = wholeZ.getBoundingClientRect();
      const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, buttons: 1, ctrlKey: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true };
      wholeZ.dispatchEvent(new win.PointerEvent('pointerdown', at));
      wholeZ.dispatchEvent(new win.PointerEvent('pointerup', Object.assign({}, at, { buttons: 0 })));
      await sleep(80);
      check('item 87: Ctrl + click on the tempo goes back to 120', near(bpm(), 120), String(bpm()));
    }
    d.store.request({ op: 'songSet', key: 'bpm', value: 120 });
    await shown(d);
  }

  // ---- 23 D: Tap tempo with the real pointer: 4 presses 400 ms apart = 150 BPM, set when they stop.
  const tapBtn = /** @type {HTMLElement|null} */ (doc.querySelector('.topbar .tap-btn'));
  const bpm0 = song().bpm;
  const rect0 = tapBtn ? JSON.stringify(tapBtn.getBoundingClientRect()) : '';
  const row1 = doc.querySelector('.topbar-row-1');
  const fits = !!tapBtn && !!row1 && tapBtn.getBoundingClientRect().right <= row1.getBoundingClientRect().right + 0.5 && row1.scrollWidth <= row1.clientWidth;
  check('batch 1: Tap sits right of the tempo, wholly inside the top bar\'s first row (nothing cut off)', fits && !!tapBtn && !!tapBtn.closest('.tempo-group'),
    JSON.stringify({ tap: tapBtn && Math.round(tapBtn.getBoundingClientRect().right), row: row1 && [row1.scrollWidth, row1.clientWidth], bar: doc.querySelector('.topbar').className }));
  for (let i = 0; i < 4; i++) { if (tapBtn) press(win, tapBtn); if (i < 3) await sleep(400); }
  await shown(d);
  const tapped = ui().tap.bpm;
  const box = /** @type {HTMLInputElement|null} */ (doc.querySelector('.topbar .numbox-input'));
  const showsTap = !!box && Math.abs(parseFloat(box.value) - tapped) < 0.01;
  check('batch 1: four presses of Tap 400 ms apart show about 150 BPM in the tempo box, the button is lit, the song\'s tempo is not set yet', !!tapBtn && Math.abs(tapped - 150) <= 6 && showsTap && tapBtn.classList.contains('is-on') && song().bpm === bpm0,
    JSON.stringify({ tapped, box: box && box.value, bpm: song().bpm }));
  const set = await until(() => song().bpm !== bpm0, 3500);
  await shown(d);
  check('batch 1: after the pause the tempo is set to the tapped tempo, the button goes out, nothing beside it moved', set && Math.abs(song().bpm - tapped) < 0.01 && !!tapBtn && !tapBtn.classList.contains('is-on') && JSON.stringify(tapBtn.getBoundingClientRect()) === rect0,
    JSON.stringify({ bpm: song().bpm, tapped }));
  d.act('undo');
  check('batch 1: one undo takes the tapped tempo back (it was one edit)', song().bpm === bpm0, String(song().bpm));
  const kd = (/** @type {string} */ code, /** @type {boolean} */ shift) => win.dispatchEvent(new win.KeyboardEvent('keydown', { code, key: shift ? code.slice(-1) : code.slice(-1).toLowerCase(), shiftKey: shift, bubbles: true, cancelable: true }));
  kd('KeyT', true);
  check('batch 1: Shift+T taps too', ui().tap.count === 1, JSON.stringify(ui().tap));
  win.dispatchEvent(new win.KeyboardEvent('keyup', { code: 'KeyT', key: 'T', shiftKey: true, bubbles: true }));
  await until(() => ui().tap.count === 0, 3500);
  check('batch 1: a single tap sets nothing', song().bpm === bpm0);

  // ---- 13 e: Undo then Redo pressed at once with the real pointer.
  d.store.request({ op: 'songSet', key: 'bpm', value: 133 });
  await shown(d);
  const undoBtn = /** @type {HTMLElement|null} */ (doc.querySelector('.topbar .tbtn[data-action="undo"]'));
  const redoBtn = /** @type {HTMLElement|null} */ (doc.querySelector('.topbar .tbtn[data-action="redo"]'));
  if (undoBtn) press(win, undoBtn);
  const undone = song().bpm === bpm0;
  if (redoBtn) press(win, redoBtn);
  const redone = song().bpm === 133;
  await shown(d);
  if (undoBtn) press(win, undoBtn);
  await shown(d);
  if (redoBtn) press(win, redoBtn);
  await shown(d);
  check('item 13 e: a press on Undo, then at once on Redo (before the screen was drawn again), both work; again after a draw', undone && redone && song().bpm === 133,
    JSON.stringify({ undone, redone, bpm: song().bpm }));
  d.act('undo');
}

/**
 * Item 26: a PC key pressed while the sound engine is still starting (right after New song in a
 * fresh page) is not lost: it is played the moment the engine is up. Its own frame, so the engine
 * starts from nothing.
 * @returns {Promise<void>}
 */
async function checkItem26() {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'width:1400px;height:800px;border:0;position:absolute;left:-3000px;top:0';
  frame.src = '../index.html?mute=1';
  document.body.appendChild(frame);
  await new Promise((r) => frame.addEventListener('load', r, { once: true }));
  const win = /** @type {any} */ (frame.contentWindow);
  win.addEventListener('error', (/** @type {any} */ e) => errors.push('item 26 frame error: ' + (e.message || e)));
  const ok = await until(() => !!(win.GAME && win.GAME.debug && win.GAME.debug.act), 15000);
  if (!ok) { check('item 26: a second game page starts', false); frame.remove(); return; }
  const d = win.GAME.debug;
  // The key map is in (the input layer hands the piano's letters over then).
  await until(() => (d.ui().pcKeys || []).length > 0, 5000);
  await sleep(300);
  d.act('newSong');
  const status = d.engine().status;
  const key = (/** @type {string} */ type) => win.dispatchEvent(new win.KeyboardEvent(type, { code: 'KeyZ', key: 'z', bubbles: true, cancelable: true }));
  key('keydown');
  await sleep(60);
  key('keyup');
  const t = d.ui().selectedTrack;
  let peak = 0;
  await until(() => { const m = d.meter(); if (m && m.tracks) peak = Math.max(peak, m.tracks[t] || 0); return peak > 0.0005; }, 8000);
  check('item 26: a PC key pressed while the sound engine was still starting (right after New song) is played once it is up, not lost', status === 'starting' && peak > 0.0005,
    JSON.stringify({ status, peak, now: d.engine().status, t, kind: (d.song().tracks[t] || {}).kind, started: d.engine().notesStarted, meter: d.meter() && { v: d.meter().voices, tr: d.meter().tracks, m: d.meter().master }, acts: d.lastActions(6).map((/** @type {any} */ a) => a.type), oct: d.ui().octave }));
  frame.remove();
}

/**
 * Item 56: the Tracks column is gone, and the sequencer's instrument lines do every job it did,
 * driven on the real screen: the column at the left holds only the browser (also from a saved
 * layout); + Synth and + Drums; a click on a line picks it; the light mutes, S solos; the volume
 * knob turns; a click on the name opens the instrument and lights the name; the line's menu
 * renames, colours and removes (undo brings it back); a friend's dot; the level line moves.
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @returns {Promise<void>}
 */
async function checkSeqJobs(win, d) {
  const doc = win.document;
  const song = () => d.song();
  const ui = () => d.ui();
  /** @param {string} id @returns {any} */
  const lineOf = (id) => [...doc.querySelectorAll('.seq-name-track')].find((l) => /** @type {any} */ (l).dataset.id === id) || null;
  /** @param {any} el @param {Object} [opts] @returns {void} */
  const press = (el, opts) => { if (el) el.dispatchEvent(new win.MouseEvent('click', Object.assign({ bubbles: true, cancelable: true }, opts || {}))); };
  /** Waits until the game has drawn, and a little more. @returns {Promise<void>} */
  const settle = async () => { await sleep(150); await shown(d); };
  d.act('stop');
  d.act('layoutApply', { id: 'default' });
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.windows.show('sequencer');
  d.windows.max('sequencer');
  if (!ui().browserOpen) d.act('paneToggle', { id: 'browser' });
  await settle();

  // The column at the left: the browser alone, as tall as the column.
  const side = doc.querySelector('.ws-side');
  const pane = doc.querySelector('.ws-side .browser-pane');
  const sideH = side ? side.getBoundingClientRect().height : 0;
  check('item 56: there is no Tracks column; the column at the left holds only the sound browser, as tall as the column',
    !doc.querySelector('.track-list') && !!side && side.children.length === 1 && !!pane && Math.abs(pane.getBoundingClientRect().height - sideH) < 1 && sideH > 100,
    JSON.stringify({ trackList: !!doc.querySelector('.track-list'), kids: side ? [...side.children].map((k) => k.className) : [], sideH }));

  // A layout saved with the column shown opens with the browser alone in it.
  d.act('layoutDraft', { value: 'pc-item56' });
  d.act('layoutSave');
  d.act('paneToggle', { id: 'browser' });
  await settle();
  const hid = !ui().browserOpen;
  d.act('layoutApply', { id: 'own:pc-item56' });
  await settle();
  const back = doc.querySelector('.ws-side');
  check('a saved layout with the column shown opens cleanly: the column comes back with the browser alone in it',
    hid && ui().browserOpen && !!back && !back.hidden && back.children.length === 1 && !!back.querySelector('.browser-pane'), JSON.stringify({ hid, open: ui().browserOpen }));
  d.act('layoutRemove', { id: 'pc-item56' });
  d.windows.max('sequencer');
  await settle();

  // + Synth and + Drums on the last line (+ Sampler: checkSampler).
  const n0 = song().trackOrder.length;
  press(doc.querySelector('.seq-name-new .seq-new-btn[data-kind="synth"]'));
  await settle();
  const synth = song().trackOrder[n0];
  press(doc.querySelector('.seq-name-new .seq-new-btn[data-kind="drums"]'));
  await settle();
  const kit = song().trackOrder[n0 + 1];
  const count = doc.querySelector('.seq-name-new .seq-new-count');
  check('"+ Synth" and "+ Drums" on the sequencer\'s last line add a synth and a drum kit, each with a line, and the count follows',
    !!synth && !!kit && song().tracks[synth].kind === 'synth' && song().tracks[kit].kind === 'drums' && !!lineOf(synth) && !!lineOf(kit)
      && !!count && (count.textContent || '').startsWith((n0 + 2) + ' / '), JSON.stringify({ n0, now: song().trackOrder.length, count: count && count.textContent }));
  if (!synth || !kit) return;

  // A click on a line picks its instrument.
  press(lineOf(synth));
  await settle();
  check('a click on an instrument\'s line picks it (the line is marked)', ui().selectedTrack === synth && lineOf(synth).classList.contains('is-selected'), ui().selectedTrack);

  // The light mutes, S solos.
  /** @returns {any} the S of the kit's line */
  const soloOf = () => [...lineOf(kit).querySelectorAll('.toggle-square')].find((b) => !b.classList.contains('seq-light'));
  press(lineOf(kit).querySelector('.seq-light'));
  await settle();
  const muted = song().tracks[kit].mute === true && lineOf(kit).classList.contains('is-muted');
  press(lineOf(kit).querySelector('.seq-light'));
  await settle();
  press(soloOf());
  await settle();
  // Item 78: solo is this player's own (ui.solo): the song keeps it off, the screen shows it.
  const soloed = ui().solo.tracks.has(kit) && song().tracks[kit].solo === false && lineOf(synth).classList.contains('is-quiet');
  press(soloOf());
  await settle();
  check('an instrument\'s light mutes it and lights again; S solos it for this player only (the others go quiet, the song keeps solo off) and lets go again',
    muted && soloed && !song().tracks[kit].mute && !ui().solo.tracks.has(kit) && !lineOf(synth).classList.contains('is-quiet'), JSON.stringify({ muted, soloed }));

  // The volume knob turns with a drag; one undo takes it back.
  const vol0 = song().tracks[kit].volume;
  const knob = lineOf(kit).querySelector('.seq-knob');
  const kr = knob.getBoundingClientRect();
  await drag(win, knob, kr.left + kr.width / 2, kr.top + kr.height / 2 + 60);
  await settle();
  const vol1 = song().tracks[kit].volume;
  d.act('undo');
  await settle();
  check('an instrument\'s volume knob turns down with a drag, and one undo takes it back', vol1 < vol0 && song().tracks[kit].volume === vol0, vol0 + ' -> ' + vol1 + ' -> ' + song().tracks[kit].volume);

  // A click on the name opens its window and lights the name; shrunk, the name is plain again.
  press(lineOf(kit).querySelector('.seq-track-name'));
  await settle();
  const slots = ui().win.inst.slots;
  const winId = Object.keys(slots).find((w) => slots[w].trackId === kit && ui().win.wins[w] && ui().win.wins[w].shown) || '';
  const lit = lineOf(kit).querySelector('.seq-track-name').classList.contains('is-open');
  if (winId) d.act('winShrink', { id: winId });
  await settle();
  check('a click on an instrument\'s name opens its window and picks it, the name is lit while it is open and plain once shrunk',
    !!winId && ui().selectedTrack === kit && lit && !lineOf(kit).querySelector('.seq-track-name').classList.contains('is-open'), JSON.stringify({ winId, lit }));
  d.windows.max('sequencer');
  await settle();

  // The line's menu (a right click): rename, colour, remove; undo brings it back.
  lineOf(synth).dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
  const menuOpen = !!ui().seqMenu && ui().seqMenu.trackId === synth && ui().seqMenu.pitch < 0;
  const field = doc.querySelector('.seq-menu .name-field');
  if (field) {
    field.focus();
    field.value = 'Item 56 Lead';
    // A hidden test window has no focus to lose: the field is told it lost it, as the input layer hears it.
    field.dispatchEvent(new win.FocusEvent('focusout', { bubbles: true }));
  }
  await settle();
  const renamed = song().tracks[synth].name === 'Item 56 Lead' && (lineOf(synth).querySelector('.seq-track-name-text').textContent || '') === 'Item 56 Lead';
  if (!ui().seqMenu) { lineOf(synth).dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); await settle(); }
  const color0 = song().tracks[synth].color;
  const swatch = [...doc.querySelectorAll('.seq-menu .pl-swatch')].find((b) => Number(/** @type {any} */ (b).dataset.color) !== color0);
  press(swatch);
  await settle();
  const recoloured = song().tracks[synth].color !== color0;
  check('the line\'s menu (right click) renames the instrument (the line shows the new name) and gives it another colour',
    menuOpen && renamed && recoloured, JSON.stringify({ menuOpen, name: song().tracks[synth].name, color: [color0, song().tracks[synth].color] }));
  if (!ui().seqMenu) { press(lineOf(synth).querySelector('.seq-row-menu')); await settle(); }
  const remove = [...doc.querySelectorAll('.seq-menu button')].find((b) => (b.textContent || '').trim() === 'Remove instrument');
  const n1 = song().trackOrder.length;
  press(remove);
  await settle();
  const gone = song().trackOrder.length === n1 - 1 && !song().tracks[synth] && !lineOf(synth);
  d.act('undo');
  await settle();
  check('"Remove instrument" in the line\'s menu takes it out with its line, and one undo brings both back',
    !!remove && gone && song().trackOrder.length === n1 && !!lineOf(synth), JSON.stringify({ remove: !!remove, gone }));

  // A friend on an instrument: a dot in their colour on its name.
  ui().presence.set('pc-friend', { name: 'Friend', color: 4, p: { sel: kit }, at: 0 });
  win.dispatchEvent(new win.Event('resize'));
  await settle();
  const dots = lineOf(kit).querySelectorAll('.seq-friends .friend-dot').length;
  ui().presence.delete('pc-friend');
  win.dispatchEvent(new win.Event('resize'));
  await settle();
  check('a friend who has an instrument picked shows as a dot on its name, gone when they leave', dots === 1 && lineOf(kit).querySelectorAll('.friend-dot').length === 0, String(dots));

  // The level line on the name moves while the kit plays; the speakers stay silent.
  for (const st of [0, 4, 8, 12]) d.act('stepSet', { trackId: kit, pitch: 36, tick: st * 24, grid: 24, on: true, phase: 'start', gesture: 'pc-56-' + st });
  d.act('tabSelect', { group: 'playMode', id: 'pattern' });
  d.act('playToggle');
  let seen = 0;
  await until(() => {
    const c = lineOf(kit) && lineOf(kit).querySelector('.seq-meter .meter-cover');
    seen = Math.max(seen, c ? Number(/** @type {any} */ (c).style.getPropertyValue('--level')) || 0 : 0);
    return seen > 0.05;
  }, 6000);
  const silent = d.outputPeakNow() === 0;
  d.act('playToggle');
  await until(() => { const m = d.meter(); return !!m && !m.playing; }, 3000);
  check('the thin level line on a playing instrument\'s name moves, and the speakers stay silent', seen > 0.05 && silent, JSON.stringify({ seen, silent }));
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
    text('.seq-pattern-picker .pat-name'),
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
    const rulerH = $('.pl-corner').getBoundingClientRect().bottom - $('.pl-canvas').getBoundingClientRect().top; // the ruler's own height: the corner also holds the scroll strip above it (item 106), the canvas starts under the strip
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

  // Item 73: the same pattern over itself on another lane is put down (no red note); only the top
  // lane plays the overlap, and the lower block's quiet part is drawn dimmed and hatched.
  const before = Object.keys(song().placements).length;
  await shown(d);
  let at = onPlaylist(1, 0);
  const hash73 = d.hash();
  tap(win, at.el, at.x, at.y);
  await sleep(200);
  await shown(d);
  const over = Object.values(song().placements).find((/** @type {any} */ p) => p.lane === 1 && p.startStep === 0 && p.patternId === p1);
  const topBlock = /** @type {any} */ (Object.values(song().placements).find((/** @type {any} */ p) => p.lane < 1 && p.patternId === p1 && p.startStep <= 1 && p.startStep + p.lengthSteps > 3));
  check('item 73: a click puts the same pattern over itself on another lane, with no red note',
    Object.keys(song().placements).length === before + 1 && !!over && !!topBlock && !(ui().message && ui().message.error), JSON.stringify({ over, topBlock, all: Object.values(song().placements), message: ui().message }));
  /**
   * The mean brightness of a few px in the middle of a lane, a little after a step, on the playlist canvas.
   * @param {number} lane
   * @param {number} step
   * @returns {number}
   */
  const lumaAt = (lane, step) => {
    const p = onPlaylist(lane, step);
    const cv = /** @type {HTMLCanvasElement} */ (p.el);
    const r = cv.getBoundingClientRect();
    const k = cv.width / r.width;
    const img = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d')).getImageData(Math.round((p.x - r.left + 6) * k), Math.round((p.y - r.top + 2) * k), Math.round(14 * k), Math.round(6 * k)).data;
    let sum = 0;
    for (let i = 0; i < img.length; i += 4) sum += 0.2126 * img[i] + 0.7152 * img[i + 1] + 0.0722 * img[i + 2];
    return sum / (img.length / 4);
  };
  const lumaTop = topBlock ? lumaAt(topBlock.lane, 1) : 0;
  const lumaLow = lumaAt(1, 1);
  check('item 73: the lower block\'s quiet part is drawn dimmed (darker than the same pattern on the top lane)',
    lumaTop > 5 && lumaLow < lumaTop * 0.8, 'top ' + lumaTop.toFixed(1) + ', lower ' + lumaLow.toFixed(1));
  d.act('undo');
  await shown(d);
  check('item 73: one undo takes it away again', d.hash() === hash73 && Object.keys(song().placements).length === before, String(Object.keys(song().placements).length));

  // An empty pattern on a lane, by a click.
  await click('.pat-list .pat-row:nth-child(2)');
  await shown(d);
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
  // The block put there a moment ago must be on the screen before it can be clicked (a hidden
  // window draws rarely): wait until every change is drawn, not a fixed time.
  await shown(d);
  at = onPlaylist(2, 34);
  tap(win, at.el, at.x, at.y);
  await sleep(50);
  await shown(d);
  check('a click on a block picks its pattern everywhere (here: the empty pattern 2)', was === p1 && allSay('Pattern 2', p2) && Object.keys(song().placements).length === before + 1, said().join(' | '));

  // The sequencer: a line for every instrument; the piano roll button by a name opens the piano roll.
  await click('.pat-list .pat-row');
  d.windows.hide('pianoroll');
  // The kit folded to one line, so every line (and the last one) is in view in the test window.
  if (ui().seqKitOpen.has(ids.drums)) d.act('seqFold', { id: ids.drums });
  await sleep(50);
  await shown(d);
  const lines = doc.querySelectorAll('.seq-name-track');
  check('the sequencer has a line for every instrument, with a light and two knobs each',
    lines.length === song().trackOrder.length && [...lines].every((l) => !!l.querySelector('.seq-light') && l.querySelectorAll('.seq-knob').length === 2), String(lines.length));
  const synthLine = /** @type {any} */ ([...lines].find((l) => /** @type {any} */ (l).dataset.id === ids.synth));
  d.act('trackSelect', { id: ids.drums });
  // Item 127 (Jon's ask): a synth's picture of its notes no longer opens the piano roll; the piano
  // roll button by its name does.
  const rollBtn = synthLine.querySelector('.seq-roll-btn');
  if (rollBtn) press(win, rollBtn);
  await sleep(400);
  check('a click on an instrument\'s piano roll button (by its name) opens the piano roll on that instrument in the picked pattern',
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
    await shown(d);
    await drag(win, sound, r.left + r.width * 0.6, r.top + r.height / 2);
    const changed = song().trackOrder.length === tracksBefore && song().tracks[ids.synth].name === 'Rubber Sub' && d.hash() !== hashBefore;
    d.act('undo');
    await sleep(200);
    check('a sound dropped on a synth\'s row gives that synth the sound, and one undo takes it back',
      changed && d.hash() === hashBefore && song().tracks[ids.synth].name === nameBefore, song().tracks[ids.synth].name + ' ' + changed);
    await shown(d);
    const last = $('.seq-name-new').getBoundingClientRect();
    const sound2 = $('.browser-pane .sound-item[data-sound="rubber-sub"]');
    await drag(win, sound2, last.left + last.width * 0.8, last.top + last.height / 2);
    const added = song().trackOrder.length === tracksBefore + 1 && song().tracks[song().trackOrder[tracksBefore]].name === 'Rubber Sub';
    check('a sound dropped on the sequencer\'s last line makes a new instrument with it', added, song().trackOrder.map((/** @type {string} */ t) => song().tracks[t].name).join(', '));
    // Item 149 stage 3: a fresh kit (the older ones are folded away under "Older kits").
    const kit = $('.browser-pane .sound-item[data-sound="house-16"]');
    if (kit) {
      const sl = /** @type {any} */ ([...doc.querySelectorAll('.seq-name-track')].find((l) => /** @type {any} */ (l).dataset.id === ids.synth)).getBoundingClientRect();
      const n = song().trackOrder.length;
      kit.scrollIntoView({ block: 'center' });
      await sleep(100);
      await shown(d);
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
    return text('.pat-list .pat-row.is-picked .pat-name') === name && text('.seq-pattern-picker .pat-name') === name;
  }
}

/**
 * Stage 2b: the mixer tracks, their slots and the number that links an instrument to its mixer
 * track, on the real screens: the number box on a sequencer line (a drag and its menu), the same
 * number in the instrument window's bar and on the mixer strip, an effect put into slot 8 of an
 * empty strip and dragged to slot 3, and that strip's meters while the pattern plays.
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @param {{drums: string, synth: string, pid: string}} ids
 * @returns {Promise<void>}
 */
async function checkMixer(win, d, ids) {
  const doc = win.document;
  const song = () => d.song();
  const ui = () => d.ui();
  /** @param {string} sel @returns {any} */
  const $ = (sel) => doc.querySelector(sel);
  /** @param {string} trackId @returns {any} the number box of an instrument's line in the sequencer */
  const lineBox = (trackId) => {
    const line = [...doc.querySelectorAll('.seq-name-track')].find((l) => /** @type {any} */ (l).dataset.id === trackId);
    return line ? line.querySelector('.mixbox') : null;
  };
  /** @param {number} n @returns {any} the mixer strip of mixer track n */
  const strip = (n) => doc.querySelectorAll('.mx-strip')[n];

  d.act('stop');
  d.act('layoutApply', { id: 'default' });
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.windows.show('sequencer');
  d.windows.show('mixer');
  if (ui().seqKitOpen.has(ids.drums)) d.act('seqFold', { id: ids.drums });
  await sleep(100);
  await shown(d);
  const box = lineBox(ids.synth);
  check('every instrument\'s line in the sequencer has a mixer number box; a new instrument shows "M" (the master)',
    !!box && doc.querySelectorAll('.seq-name-track .mixbox').length === song().trackOrder.length && box.querySelector('input').value === 'M', box ? box.querySelector('input').value : 'no box');
  if (!box) return;

  // A drag up on the number: whole steps, one undo step for the whole drag.
  const input = box.querySelector('input');
  const r = input.getBoundingClientRect();
  await drag(win, input, r.left + r.width / 2, r.top + r.height / 2 - 14 * 2 - 6);
  const dragged = song().tracks[ids.synth].mixer;
  d.act('undo');
  await sleep(150);
  check('a drag up on the number box plays the instrument into mixer track 2 (or more); one undo puts it back on the master',
    dragged >= 2 && song().tracks[ids.synth].mixer === 0, 'after the drag ' + dragged + ', after undo ' + song().tracks[ids.synth].mixer);

  // Its menu: mixer track 6 from the list.
  box.querySelector('.mixbox-more').click();
  await sleep(200);
  const menuOpen = !!ui().routeMenu && !$('.seq .route-pop').hidden;
  const item = /** @type {any} */ ([...doc.querySelectorAll('.seq .route-item')].find((b) => /** @type {any} */ (b).dataset.mixer === '6'));
  if (item) item.click();
  await sleep(250);
  d.windows.instrument(ids.synth);
  await sleep(100);
  await shown(d);
  const bar = $('.win:not([hidden]) .inst-mixbox input') || $('.inst-mixbox input');
  const s6 = strip(6);
  // Item 54: who plays into a strip shows above the slots of the picked strip (strip 6 is picked:
  // the picked instrument takes the mixer along), and in every strip's hover hint.
  const chips = [...doc.querySelectorAll('.slot-who .mx-chip-name')].map((c) => c.textContent);
  const name = song().tracks[ids.synth].name;
  check('mixer track 6 picked from the number box\'s menu: the line, the instrument window\'s bar, the mixer\'s strip 6 and the instruments above its slots all show it',
    menuOpen && song().tracks[ids.synth].mixer === 6 && lineBox(ids.synth).querySelector('input').value === '6' && !!bar && bar.value === '6'
      && chips.includes(name) && (s6.dataset.hint || '').includes(name) && !s6.classList.contains('is-unused') && strip(7).classList.contains('is-unused'),
    JSON.stringify({ menuOpen, mixer: song().tracks[ids.synth].mixer, bar: bar && bar.value, chips }));
  check('the instrument that is picked takes the mixer along: strip 6 is the picked one, and the window says so',
    ui().mixerSel === 6 && strip(6).classList.contains('is-picked') && /Mixer track 6/.test(($('[data-win="mixer"] .win-sub') || doc.body).textContent || ''), String(ui().mixerSel));

  // An effect into slot 8 of an empty strip, then dragged to slot 3.
  for (const w of d.windows.list()) if (w.shown && /^inst/.test(w.id)) d.windows.hide(w.id);
  d.windows.show('mixer');
  d.windows.max('mixer');
  await sleep(100);
  await shown(d);
  strip(9).click();
  await sleep(200);
  const rows = () => [...doc.querySelectorAll('.slot-list .slot')];
  const add = rows()[7] ? rows()[7].querySelector('.slot-add') : null;
  if (add) add.click();
  await sleep(200);
  const typeBtn = /** @type {any} */ ([...doc.querySelectorAll('.slot-types .slot-type')].find((b) => /** @type {any} */ (b).dataset.kind === 'delay'));
  if (typeBtn) typeBtn.click();
  await sleep(250);
  const s9 = () => song().mixer[9].slots;
  // Item 116: its controls show in its own effect window (the slot list no longer has them).
  const fxWinOf = (/** @type {string} */ id) => Object.keys(ui().win.fx || {}).some((w) => ui().win.fx[w] === id && ui().win.wins[w] && ui().win.wins[w].shown);
  check('a click on empty slot 8 of an empty strip opens the list of effects; Delay goes into slot 8 and opens in its own window with its controls',
    ui().mixerSel === 9 && !!s9()[7] && s9()[7].type === 'delay' && ui().mixerSlot === 7 && fxWinOf(s9()[7].id) && !!$('.fxw .fx-body'),
    s9().map((/** @type {any} */ f) => (f ? f.type : '-')).join(' '));
  const from = rows()[7] ? rows()[7].querySelector('.slot-name') : null;
  const to = rows()[2] ? rows()[2].getBoundingClientRect() : null;
  if (from && to) await drag(win, from, to.left + to.width / 2, to.top + to.height / 2);
  await sleep(200);
  const marks = [...strip(9).querySelectorAll('.mx-mark')].map((m) => (m.classList.contains('is-full') ? 'x' : '-')).join('');
  const movedTo3 = !!s9()[2] && s9()[2].type === 'delay' && s9()[7] === null;
  d.act('undo');
  const undone = !!s9()[7] && s9()[2] === null;
  d.act('redo');
  await sleep(150);
  check('the Delay dragged by its name from slot 8 to slot 3 moves there (one undo step), and strip 9\'s slot marks follow',
    movedTo3 && undone && !!s9()[2] && marks === '--x-------', s9().map((/** @type {any} */ f) => (f ? f.type : '-')).join(' ') + ' | ' + marks + ' | undone ' + undone);

  // That strip's meters while the pattern plays: the drums go into mixer track 9.
  d.act('routeSet', { track: ids.drums, mixer: '9' });
  d.act('tabSelect', { group: 'playMode', id: 'pattern' });
  d.act('playToggle');
  /** @param {any} el @returns {number} */
  const level = (el) => Math.max(0, ...[...el.querySelectorAll('.meter-cover')].map((c) => Number(/** @type {any} */ (c).style.getPropertyValue('--level')) || 0));
  let seen = 0;
  await until(() => { seen = Math.max(seen, level(strip(9))); return seen > 0.05; }, 6000);
  const quiet = level(strip(10));
  d.act('playToggle');
  await until(() => { const m = d.meter(); return !!m && !m.playing; }, 3000);
  check('while the pattern plays, strip 9\'s stereo meter moves (the drums and its Delay) and an unused strip\'s stays down',
    seen > 0.05 && quiet === 0, 'strip 9 ' + seen.toFixed(3) + ', strip 10 ' + quiet);
  check('the speakers stay silent (muted) through the mixer tracks too', d.outputPeakNow() === 0, String(d.outputPeakNow()));

  // Item 54: a strip's light, by real clicks. A click mutes, a right click solos alone, Ctrl +
  // Shift + click adds another to the solos; the tall meter follows the picked strip.
  /** @param {number} n @returns {any} */
  const lightOf = (n) => strip(n).querySelector('.mx-light');
  /** @param {any} el @param {Object} [opts] @returns {void} */
  const press = (el, opts) => { el.dispatchEvent(new win.MouseEvent('click', Object.assign({ bubbles: true, cancelable: true }, opts || {}))); };
  press(lightOf(9));
  await sleep(150);
  const muted = song().mixer[9].mute;
  press(lightOf(9));
  lightOf(10).dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  press(lightOf(11), { ctrlKey: true, shiftKey: true });
  await sleep(150);
  await shown(d);
  // Item 78: mixer solos are this player's own too (ui.solo.mixer); the song keeps them off.
  const solos = Array.from(d.ui().solo.mixer).sort((/** @type {number} */ x, /** @type {number} */ y) => x - y).join(',') + (song().mixer.some((/** @type {any} */ m) => m.solo) ? ' (in the song!)' : '');
  const looks = [9, 10, 12].map((n) => lightOf(n).className).join(' | ');
  const lightsOk = /is-quiet/.test(lightOf(9).className) && /is-solo/.test(lightOf(10).className) && /is-quiet/.test(lightOf(12).className);
  d.act('soloClear');
  check('a strip\'s light by real clicks: a click mutes (again: unmutes), a right click solos it alone, Ctrl + Shift + click adds another; the lights show soloed and dimmed',
    muted && !song().mixer[9].mute && solos === '10,11' && lightsOk, JSON.stringify({ muted, solos, looks }));
  strip(4).click();
  await sleep(150);
  await shown(d);
  const bigNum = ($('.mx-big-num') || {}).textContent;
  check('a click on strip 4 picks it: the tall meter at the left names it and shows its level and pan', bigNum === '4' && ui().mixerSel === 4 && doc.querySelectorAll('.mx-big .mx-big-val-num').length === 2,
    JSON.stringify({ bigNum, sel: ui().mixerSel }));

  // A double-click on a strip's name opens its menu with the name field ready; Enter keeps it.
  const nameEl = strip(4).querySelector('.mx-name');
  nameEl.click();
  nameEl.click();
  await sleep(200);
  await shown(d);
  const field = $('.mx-menu-pop:not([hidden]) .mx-menu-name');
  const focused = !!field && doc.activeElement === field;
  if (field) {
    field.value = 'Bass bus';
    // The field reports its name when it loses focus. A page without focus (a hidden browser
    // window) gets no focus events at all, so here the check sends the one the browser would.
    if (!doc.hasFocus()) field.dispatchEvent(new win.FocusEvent('focusout', { bubbles: true }));
    field.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
  }
  await sleep(200);
  await shown(d);
  const renamed = song().mixer[4].name;
  const closed = ui().stripMenu === -1 && (!$('.mx-menu-pop') || $('.mx-menu-pop').hidden);
  d.act('undo');
  check('a double-click on a strip\'s name opens its menu with the name field ready; a name typed and Enter renames it (written on its side) and closes the menu',
    focused && renamed === 'Bass bus' && closed, JSON.stringify({ field: !!field, focused, renamed, closed }));
  await checkRoutes(win, d);
  d.windows.max('mixer');
}

/**
 * Step 53b: routes between mixer tracks at the foot of the strips, on the real screens: the arrow
 * (a click adds a route), its right click menu ("only"), the route knob (a drag, one undo step, a
 * double-click back to 100 %, a click that keeps the pick), "Remove this route", a dimmed arrow
 * where a route would close a loop, and the lines following the pick.
 * @param {any} win
 * @param {any} d
 * @returns {Promise<void>}
 */
async function checkRoutes(win, d) {
  const doc = win.document;
  const song = () => d.song();
  const ui = () => d.ui();
  /** @param {string} sel @returns {any} */
  const $ = (sel) => doc.querySelector(sel);
  /** @param {number} n @returns {any} */
  const foot = (n) => $('.mx-strip[data-mixer="' + n + '"] .mx-foot');
  /** @param {number} n @returns {string} */
  const routes = (n) => song().mixer[n].routes.map((/** @type {any} */ r) => r.to + ':' + Math.round(r.amount * 100)).join(',');
  /** @returns {any[]} the lines drawn now */
  const lines = () => (win.getComputedStyle($('.mx-lines')).display === 'none' ? [] : [...doc.querySelectorAll('.mx-lines .mx-line')]);
  /** @param {any} el @returns {void} */
  const rightClick = (el) => { const r = el.getBoundingClientRect(); el.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })); };
  const settle = async () => { await sleep(150); await shown(d); };

  $('.mx-strip[data-mixer="2"]').click();
  await settle();
  const arrow5 = foot(5).querySelector('.mx-route-arrow');
  const arrowShown = !!arrow5 && !arrow5.hidden;
  arrow5.click();
  await settle();
  const knob5 = foot(5).querySelector('.mx-route-knob-box');
  const ls = lines();
  // The line into strip 5 ends under the middle of its knob.
  const line5 = ls.find((l) => l.dataset.to === '5');
  const end = line5 ? Number((line5.querySelector('path').getAttribute('d') || '').split(' ').slice(-2)[0]) : NaN;
  const kr = knob5.getBoundingClientRect();
  const lr = $('.mx-lines').getBoundingClientRect();
  const endOk = Math.abs(lr.left + end - (kr.left + kr.width / 2)) < 2;
  check('53b: with mixer track 2 picked, a click on the arrow under strip 5 routes it there as well (one route more, at 100 %); the arrow becomes a knob and a line runs to it',
    arrowShown && routes(2) === '0:100,5:100' && !knob5.hidden && arrow5.hidden && ls.length === 2 && endOk && ui().mixerSel === 2,
    JSON.stringify({ arrowShown, routes: routes(2), lines: ls.length, endOk, sel: ui().mixerSel }));

  // The knob: a drag down turns it down, one undo step; a click keeps the pick; a double-click: 100 %.
  const dial = knob5.querySelector('.knob');
  const r5 = dial.getBoundingClientRect();
  await drag(win, dial, r5.left + r5.width / 2, r5.top + r5.height / 2 + 45);
  await settle();
  const dragged = song().mixer[2].routes.find((/** @type {any} */ r) => r.to === 5).amount;
  d.act('undo');
  const undone = routes(2);
  d.act('redo');
  await settle();
  tap(win, dial, r5.left + r5.width / 2, r5.top + r5.height / 2);
  dial.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  await settle();
  const keptPick = ui().mixerSel === 2;
  await sleep(400);
  tap(win, dial, r5.left + r5.width / 2, r5.top + r5.height / 2);
  await sleep(60);
  tap(win, dial, r5.left + r5.width / 2, r5.top + r5.height / 2);
  await settle();
  const reset = routes(2);
  check('53b: the route knob under strip 5, dragged down, sends less (one undo step); a click on it keeps strip 2 picked; a double-click puts it back to 100 %',
    dragged < 1 && dragged > 0 && undone === '0:100,5:100' && keptPick && reset === '0:100,5:100',
    JSON.stringify({ dragged, undone, keptPick, reset }));

  // The arrow's right click menu: "Route to this track only"; undo brings the others back.
  rightClick(foot(6).querySelector('.mx-route-arrow'));
  await settle();
  const pop = $('.mx-route-pop:not([hidden])');
  const lineTexts = pop ? [...pop.querySelectorAll('.menu-item')].filter((b) => !b.hidden).map((b) => b.textContent).join(' | ') : '';
  const only = pop ? [...pop.querySelectorAll('.menu-item')].find((b) => b.textContent === 'Route to this track only') : null;
  if (only) only.click();
  await settle();
  const onlyRoutes = routes(2);
  const onlyLines = lines().length;
  d.act('undo');
  await settle();
  check('53b: a right click on the arrow under strip 6 opens its menu ("Route to this track", "Route to this track only"); "only" leaves the one route into 6 (one line); undo brings the others back',
    lineTexts === 'Route to this track | Route to this track only' && onlyRoutes === '6:100' && onlyLines === 1 && routes(2) === '0:100,5:100' && !$('.mx-route-pop:not([hidden])'),
    JSON.stringify({ lineTexts, onlyRoutes, onlyLines, after: routes(2) }));

  // The knob's right click menu: "Remove this route".
  rightClick(foot(5).querySelector('.mx-route-knob-box'));
  await settle();
  const pop2 = $('.mx-route-pop:not([hidden])');
  const knobTexts = pop2 ? [...pop2.querySelectorAll('.menu-item')].filter((b) => !b.hidden).map((b) => b.textContent).join(' | ') : '';
  const remove = pop2 ? [...pop2.querySelectorAll('.menu-item')].find((b) => b.textContent === 'Remove this route') : null;
  if (remove) remove.click();
  await settle();
  check('53b: a right click on the knob under strip 5 opens its menu ("Route to this track only", "Remove this route"); "Remove" takes the route away and the arrow comes back',
    knobTexts === 'Route to this track only | Remove this route' && routes(2) === '0:100' && !foot(5).querySelector('.mx-route-arrow').hidden && lines().length === 1,
    JSON.stringify({ knobTexts, routes: routes(2), lines: lines().length }));

  // A loop is never offered: 6 goes into 2, so 2 into 6 shows a dimmed arrow that does nothing.
  d.store.request({ op: 'mixRouteSet', mixer: 6, to: 2 });
  await settle();
  const a6 = foot(6).querySelector('.mx-route-arrow');
  const dimmed = a6.classList.contains('is-refused') && /loop/.test(a6.dataset.hint || '');
  a6.click();
  rightClick(a6);
  await settle();
  const nothing = routes(2) === '0:100' && !$('.mx-route-pop:not([hidden])') && ui().mixerSel === 2;
  d.store.request({ op: 'mixRouteRemove', mixer: 6, to: 2 });
  check('53b: where a route would close a loop (6 already goes into 2) the arrow under strip 6 is dimmed, says why, and a click or right click does nothing',
    dimmed && nothing, JSON.stringify({ dimmed, hint: a6.dataset.hint, routes: routes(2) }));

  // The lines follow the pick; the master picked shows none; a track with no route shows the sign.
  $('.mx-strip[data-mixer="3"]').click();
  await settle();
  const three = lines().length;
  const knobAtMaster = !foot(0).querySelector('.mx-route-knob-box').hidden;
  $('.mx-strip[data-mixer="0"]').click();
  await settle();
  const none = lines().length;
  const arrowsOff = [...doc.querySelectorAll('.mx-route-arrow')].every((a) => a.hidden);
  d.store.request({ op: 'mixRouteRemove', mixer: 3, to: 0 });
  await settle();
  const sign = $('.mx-strip[data-mixer="3"] .mx-nowhere');
  const signShown = !!sign && !sign.hidden && /goes nowhere/.test(sign.dataset.hint || '');
  d.act('undo');
  await settle();
  check('53b: the lines follow the pick (strip 3: one line, into the master\'s knob; the master picked: no lines, no arrows); a track with no route left shows the "goes nowhere" sign',
    three === 1 && knobAtMaster && none === 0 && arrowsOff && signShown && sign.hidden, JSON.stringify({ three, knobAtMaster, none, arrowsOff, signShown }));
}

/**
 * Stage 3a: the sampler, on the real screens. "+ Sampler" on the sequencer's last line adds one on
 * the default sound, it gets a line of its own, it plays notes from the picked pattern (its meter
 * moves while the speakers stay silent), and its instrument window lists its params.
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @returns {Promise<void>}
 */
async function checkSampler(win, d) {
  const doc = win.document;
  const song = () => d.song();
  d.act('stop');
  d.act('layoutApply', { id: 'default' });
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.windows.show('sequencer');
  d.windows.max('sequencer');
  await sleep(100);
  await shown(d);
  const before = song().trackOrder.length;
  const add = doc.querySelector('.seq-name-new .seq-new-btn[data-kind="sampler"]');
  if (add) add.click();
  await sleep(50);
  await shown(d);
  const id = song().trackOrder[before];
  const t = id ? song().tracks[id] : null;
  const def = d.defs().sampler.defaultSound;
  const line = id ? [...doc.querySelectorAll('.seq-name-track')].find((l) => /** @type {any} */ (l).dataset.id === id) : null;
  check('"+ Sampler" on the sequencer\'s last line adds a sampler on the default sound, picks it, and it gets a line of its own',
    !!add && !!t && t.kind === 'sampler' && !!t.sound && t.sound.id === def && d.ui().selectedTrack === id && !!line,
    JSON.stringify({ add: !!add, kind: t && t.kind, sound: t && t.sound, line: !!line }));
  if (!t) return;
  for (const [i, p] of [60, 64, 67].entries()) d.act('rollAdd', { pitch: p, start: i * 96, gesture: 'pc-smp' + i });
  await sleep(100);
  const part = song().patterns[d.ui().patternId].parts[id];
  d.act('tabSelect', { group: 'playMode', id: 'pattern' });
  d.act('playToggle');
  let heard = 0;
  await until(() => { const m = d.meter(); if (m && m.tracks && m.tracks[id] > heard) heard = m.tracks[id]; return heard > 0.0005; }, 6000);
  const silent = d.outputPeakNow() === 0;
  d.act('playToggle');
  await until(() => { const m = d.meter(); return !!m && !m.playing; }, 3000);
  check('the sampler plays its notes from the picked pattern (its meter moves) and the speakers stay silent',
    !!part && Object.keys(part.notes).length === 3 && heard > 0.0005 && silent, JSON.stringify({ notes: part ? Object.keys(part.notes).length : 0, heard, silent }));
  d.windows.max('sequencer');
  d.windows.instrument(id);
  await sleep(100);
  await shown(d);
  const panel = doc.querySelector('.win:not([hidden]) .sampler-panel') || doc.querySelector('.sampler-panel:not([hidden])');
  const controls = panel ? panel.querySelectorAll('[data-scope="' + id + '"]').length : 0;
  check('its instrument window has a control for every sampler param and says "Sampler"',
    !!panel && controls >= d.defs().sampler.params.length && [...doc.querySelectorAll('.inst-kind')].some((k) => (k.textContent || '') === 'Sampler'),
    'controls ' + controls + ' of ' + d.defs().sampler.params.length);
}

/**
 * A drag with the main button from a point to a point (frame px), starting on an element.
 * @param {any} win
 * @param {Element} el
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @returns {Promise<void>}
 */
async function dragAt(win, el, x0, y0, x1, y1) {
  const root = win.document.getElementById('game');
  const ev = (/** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ buttons) =>
    new win.PointerEvent(type, { clientX: x, clientY: y, button: 0, buttons, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true });
  el.dispatchEvent(ev('pointerdown', x0, y0, 1));
  for (const f of [0.1, 0.5, 0.9, 1]) {
    root.dispatchEvent(ev('pointermove', x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, 1));
    await sleep(40);
  }
  root.dispatchEvent(ev('pointerup', x1, y1, 0));
  await sleep(150);
}

/**
 * Stage 3b: the screens of the sampler and of the kit's sounds, on the real screens with pointer
 * events. Runs after checkSampler (a sampler is picked and its window shows).
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @param {{drums: string}} ids
 * @returns {Promise<void>}
 */
async function checkSamplerScreens(win, d, ids) {
  const doc = win.document;
  const song = () => d.song();
  const ui = () => d.ui();
  /** @param {string} sel @returns {any} the first one that shows */
  const shownEl = (sel) => [...doc.querySelectorAll(sel)].find((e) => /** @type {any} */ (e).getClientRects().length > 0) || null;
  const id = ui().selectedTrack;
  const t = () => song().tracks[id];
  if (!t() || t().kind !== 'sampler') { check('stage 3b: a sampler is picked', false); return; }
  const winId = d.windows.list().filter((/** @type {any} */ w) => w.shown && /^inst/.test(w.id)).map((/** @type {any} */ w) => w.id).pop();
  // A window smaller than the sampler's design size: the panel is drawn smaller (zoom), and the
  // pointer must still land where the hand is.
  d.windows.max(winId);
  d.windows.place(winId, { x: 4, y: 4, w: 980, h: 560 });
  await sleep(200);
  await shown(d);
  const frame = shownEl('.inst-window[data-kind="sampler"]');
  const zoom = frame ? Number(win.getComputedStyle(frame).getPropertyValue('--inst-zoom')) || 1 : 1;
  check('the sampler window scales: a window smaller than its design size draws it smaller, with the wave, the marks and every block',
    !!frame && zoom < 1 && zoom >= 0.6 && !!frame.querySelector('.smp-wave canvas') && !!frame.querySelector('.smp-blk-pitch') && !!frame.querySelector('.smp-blk-filter') && !!frame.querySelector('.smp-band'),
    'zoom ' + zoom);

  // The sound picker: open it from the sound box, pick Clap.
  const box = shownEl('.sampler-panel .smp-sound-name');
  if (box) box.click();
  await sleep(100);
  await shown(d);
  const pop = shownEl('.smp-pick-sheet');
  const clap = pop ? pop.querySelector('.smp-pick-item[data-id="clap"]') : null;
  const before = t().sound ? t().sound.id : '';
  if (clap) clap.click();
  await sleep(100);
  const picked = t().sound && t().sound.id === 'clap' && !ui().soundMenu;
  d.act('undo');
  await sleep(50);
  const back = (t().sound ? t().sound.id : '') === before;
  d.act('redo');
  check('the sound box opens the sound picker; a click on Clap makes it the sampler\'s sound and closes the list; one undo takes it back',
    !!box && !!pop && !!clap && picked && back, JSON.stringify({ box: !!box, pop: !!pop, clap: !!clap, picked, back, sound: t().sound }));

  // The Start mark, dragged on the wave to 40% of the sound.
  await until(() => !!ui().sounds.clap, 5000);
  await shown(d);
  const canvas = shownEl('.sampler-panel .smp-wave canvas');
  if (canvas) {
    const r = canvas.getBoundingClientRect();
    const y = r.top + r.height * 0.5;
    const startBefore = t().params['play.start'];
    await dragAt(win, canvas, r.left + 1, y, r.left + r.width * 0.4, y);
    await sleep(100);
    const moved = t().params['play.start'];
    d.act('undo');
    await sleep(50);
    check('dragging the Start mark on the wave (window drawn at ' + zoom.toFixed(2) + ') moves Start to where the pointer is; one undo puts it back',
      Math.abs(moved - 0.4) < 0.02 && t().params['play.start'] === startBefore, JSON.stringify({ moved, after: t().params['play.start'], startBefore }));
  } else check('the wave picture shows', false);

  // A built-in sound dragged from the browser onto a kit's pad row in the sequencer.
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  if (!ui().browserOpen) d.act('paneToggle', { id: 'browser' });
  d.windows.show('sequencer');
  d.windows.max('sequencer');
  if (!ui().seqKitOpen.has(ids.drums)) d.act('seqFold', { id: ids.drums });
  await sleep(200);
  await shown(d);
  const pad = d.defs().drums.pads[3];
  const row = [...doc.querySelectorAll('.seq-name-row')].find((e) => /** @type {any} */ (e).dataset.dropZone === 'pad:' + ids.drums + ':3');
  // (Item 144: the shaker's kind open, as the drum hits fold by kind.)
  const shakerKind = (d.defs().sounds.byId.shaker || { kind: '' }).kind;
  if (shakerKind && !(ui().drumKindsOpen || []).includes(shakerKind)) { d.act('browserKind', { id: shakerKind }); await shown(d); }
  const item = doc.querySelector('.browser-pane .sound-item[data-sound="bank:shaker"]');
  if (item) item.scrollIntoView({ block: 'center' });
  await sleep(100);
  await shown(d);
  const tracksBefore = song().trackOrder.length;
  if (row && item) {
    const rr = row.getBoundingClientRect();
    await drag(win, item, rr.left + rr.width * 0.6, rr.top + rr.height / 2);
  }
  const got = song().tracks[ids.drums].padSounds[pad.id];
  const onPad = !!got && got.id === 'shaker' && song().trackOrder.length === tracksBefore;
  d.act('undo');
  await sleep(50);
  check('a built-in sound dropped from the browser on a kit\'s pad row: that pad plays it (no new instrument); one undo takes it back',
    !!row && !!item && onPad && !song().tracks[ids.drums].padSounds[pad.id], JSON.stringify({ row: !!row, item: !!item, got, n: song().trackOrder.length }));
  d.act('redo');
  await sleep(50);
  await shown(d);
  const marked = [...doc.querySelectorAll('.seq-name-row.has-sound')].some((e) => /** @type {any} */ (e).dataset.dropZone === 'pad:' + ids.drums + ':3');
  check('the pad row playing a built-in sound is marked (the sound symbol), the others show their drum\'s symbol',
    marked && doc.querySelectorAll('.seq-name-row .seq-drum-icon').length >= d.defs().drums.pads.length, String(marked));

  // The kit's drum piano roll: a click on a tab plays that drum, a click on the grid puts a hit there.
  d.act('trackSelect', { id: ids.drums });
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.windows.show('pianoroll');
  d.windows.max('pianoroll');
  await sleep(200);
  await shown(d);
  const rc = shownEl('.roll-canvas');
  if (rc) {
    const r = rc.getBoundingClientRect();
    const css = win.getComputedStyle(doc.documentElement);
    const rem = parseFloat(css.fontSize) || 16;
    const px = (/** @type {string} */ name) => { const v = css.getPropertyValue(name).trim(); const n = parseFloat(v); return v.endsWith('rem') ? n * rem : n; };
    const roll = ui().roll;
    const rulerH = Math.round(px('--roll-ruler-h'));
    const padsW = Math.round(px('--roll-pads-w'));
    const rowH = Math.max(Math.round(px('--roll-drum-row-min')), Math.round(roll.rowH));
    const yOf = (/** @type {number} */ i) => r.top + rulerH + (i - Math.round(roll.drumTop) + 0.5) * rowH;
    tap(win, rc, r.left + 8, yOf(1));
    await sleep(100);
    const heard = d.lastActions(6).some((/** @type {any} */ a) => a.type === 'noteOn' && a.pitch === 37);
    const part = () => song().patterns[ui().patternId].parts[ids.drums];
    const n0 = part() ? Object.keys(part().notes).length : 0;
    tap(win, rc, r.left + padsW + (5 - roll.scrollX) * roll.zoomX + 3, yOf(6));
    await sleep(150);
    const hit = part() ? Object.values(part().notes).find((/** @type {any} */ n) => n.pitch === 42 && n.start === 5 * 24) : null;
    check('the drum piano roll: a click on the Snare tab plays the snare; a click on the grid puts a hit on that drum\'s row',
      heard && !!hit && Object.keys(part().notes).length === n0 + 1, JSON.stringify({ heard, hit: !!hit, n0, rowH }));
  } else check('the drum piano roll shows', false);
  d.windows.hide('pianoroll');
}

/**
 * A small WAV file (16-bit, one channel) of a decaying tone, as a player's own sound file.
 * @param {any} win
 * @param {string} name
 * @param {number} secs
 * @param {number} rate
 * @param {number} freq
 * @returns {any} a File of the game's window
 */
function wavFile(win, name, secs, rate, freq) {
  const n = Math.floor(secs * rate);
  const size = 44 + n * 2;
  const buf = new ArrayBuffer(size);
  const v = new DataView(buf);
  const tag = (/** @type {number} */ o, /** @type {string} */ t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  tag(0, 'RIFF'); v.setUint32(4, size - 8, true); tag(8, 'WAVE'); tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(0.5 * Math.sin(2 * Math.PI * freq * (i / rate)) * Math.exp(-i / rate * 3) * 32000), true);
  return new win.File([buf], name, { type: 'audio/wav' });
}

/**
 * Hands a file to a real file picker element, as the PC's file chooser would.
 * @param {any} win
 * @param {any} input
 * @param {any} file
 * @returns {void}
 */
function pickFile(win, input, file) {
  const dt = new win.DataTransfer();
  dt.items.add(file);
  input.files = dt.files;
  input.dispatchEvent(new win.Event('change', { bubbles: true }));
}

/**
 * Stage 4: players' own sound files, on the real screens. Runs after checkSamplerScreens.
 * @param {any} win
 * @param {any} d
 * @param {{drums: string}} ids
 * @returns {Promise<void>}
 */
async function checkOwnSounds(win, d, ids) {
  const doc = win.document;
  const song = () => d.song();
  const ui = () => d.ui();
  /** @param {string} sel @returns {any} the first one that shows */
  const shownEl = (sel) => [...doc.querySelectorAll(sel)].find((e) => /** @type {any} */ (e).getClientRects().length > 0) || null;
  d.sounds.accept('yes');

  // Samples loaded through the debug door, given to a new sampler: its wave is drawn from the shelf.
  const rate = 24000;
  const tone = Array.from({ length: rate }, (_, i) => Math.sin(i / 7) * Math.exp(-i / 9000) * 0.6);
  const r1 = await d.sounds.load([tone], rate, 'Check Tone');
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('trackAdd', { kind: 'sampler' });
  const smp = ui().selectedTrack;
  d.sounds.use(smp, r1.id);
  d.windows.instrument(smp);
  await until(() => !!ui().sounds['file:' + r1.id], 5000);
  await shown(d);
  check('samples loaded through GAME.debug.sounds go into the song, play on a sampler and its wave is drawn',
    !!r1.id && !r1.refusal && !!song().sounds[r1.id] && !!ui().sounds['file:' + r1.id] && !!shownEl('.sampler-panel .smp-wave canvas') && shownEl('.smp-wave-say') === null,
    JSON.stringify(r1));

  // The sampler's real "From my PC…" picker: a WAV file, read, put in the song and given to the sampler.
  const picker = shownEl('.sampler-panel .smp-own-file');
  const input = picker ? picker.querySelector('input[type=file]') : null;
  const before = Object.keys(song().sounds).length;
  if (input) pickFile(win, input, wavFile(win, 'Check Kick.wav', 0.5, 44100, 70));
  const busySeen = ui().ownSounds.busy === 'smp:' + smp;
  await until(() => !ui().ownSounds.busy && Object.keys(song().sounds).length === before + 1, 8000);
  const kickId = Object.keys(song().sounds).find((id) => song().sounds[id].name === 'Check Kick') || '';
  await until(() => !!ui().sounds['file:' + kickId], 5000);
  await shown(d);
  check('"From my PC…" in the sampler: the picked file is read ("reading…"), goes into the song under its file name and plays on this sampler; its wave shows',
    !!input && busySeen && !!kickId && !!song().tracks[smp].sound && song().tracks[smp].sound.id === kickId && !!ui().sounds['file:' + kickId],
    JSON.stringify({ input: !!input, busySeen, kickId, sound: song().tracks[smp].sound }));
  const undoOne = song().tracks[smp].sound && song().tracks[smp].sound.id;
  d.act('undo');
  await sleep(100);
  check('the loaded file and its use are one undo step', undoOne === kickId && !song().sounds[kickId] && !!song().tracks[smp].sound && song().tracks[smp].sound.id === r1.id,
    JSON.stringify({ sounds: Object.keys(song().sounds).length, sound: song().tracks[smp].sound }));
  d.act('redo');
  await sleep(100);

  // A file that is too long: the exact sentence, where the player is looking.
  if (input) pickFile(win, input, wavFile(win, 'Too Long.wav', 12, 8000, 110));
  await until(() => !ui().ownSounds.busy && !!ui().ownSounds.note, 8000);
  await shown(d);
  const noteEl = shownEl('.sampler-panel .smp-load-note');
  check('a file over 10 seconds is refused with the sentence the code gives, shown in the sampler',
    !!noteEl && /This file is 12 seconds long\. A sound can be at most 10 seconds/.test(noteEl.textContent || '') && noteEl.classList.contains('is-error'),
    noteEl ? noteEl.textContent : '(no note)');

  // The picker lists This song's sounds; picking one is one step and closes the list.
  const box = shownEl('.sampler-panel .smp-sound-name');
  if (box) box.click();
  await sleep(100);
  await shown(d);
  const rows = [...doc.querySelectorAll('.smp-pick-sheet .own-row')];
  const toneBtn = /** @type {any} */ (rows.map((r) => r.querySelector('.own-use-btn')).find((b) => b && b.dataset.id === 'file:' + r1.id));
  const own = shownEl('.smp-pick-sheet .smp-pick-own input[type=file]');
  check('the sound picker shows "This song’s sounds" with every loaded sound, how much of the song is used, and a working "A sound from my PC…"',
    rows.length === Object.keys(song().sounds).length && !!toneBtn && /of 32 sounds/.test((shownEl('.smp-pick-sheet .own-use') || {}).textContent || '') && !!doc.querySelector('.smp-pick-sheet .smp-pick-own input[type=file]'),
    rows.length + ' rows, own ' + !!own);
  // Remove refused while used: the reason under the list.
  const rmUsed = /** @type {any} */ ([...doc.querySelectorAll('.smp-pick-sheet .own-rm')].find((b) => /** @type {any} */ (b).dataset.id === kickId));
  if (rmUsed) rmUsed.click();
  await sleep(100);
  await shown(d);
  const why = shownEl('.smp-pick-sheet .own-why');
  check('removing a sound that is played is refused, and the picker says who plays it',
    !!song().sounds[kickId] && !!why && /still played by/.test(why.textContent || ''), why ? why.textContent : '(none)');
  if (toneBtn) toneBtn.click();
  await sleep(100);
  check('a loaded sound picked from "This song’s sounds" plays on the sampler and the list closes',
    !!song().tracks[smp].sound && song().tracks[smp].sound.id === r1.id && !ui().soundMenu, JSON.stringify(song().tracks[smp].sound));

  // The browser's loaded sound dragged onto a kit's pad row; a file from the PC dropped on another.
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  if (!ui().browserOpen) d.act('paneToggle', { id: 'browser' });
  d.windows.show('sequencer');
  d.windows.max('sequencer');
  if (!ui().seqKitOpen.has(ids.drums)) d.act('seqFold', { id: ids.drums });
  await sleep(200);
  await shown(d);
  const pads = d.defs().drums.pads;
  const row = (/** @type {number} */ n) => /** @type {any} */ ([...doc.querySelectorAll('.seq-name-row')].find((e) => /** @type {any} */ (e).dataset.dropZone === 'pad:' + ids.drums + ':' + n));
  const item = doc.querySelector('.browser-pane .own-use-btn[data-sound="file:' + kickId + '"]');
  if (item) item.scrollIntoView({ block: 'center' });
  await sleep(100);
  await shown(d);
  const r5 = row(5);
  if (item && r5) { const rr = r5.getBoundingClientRect(); await drag(win, item, rr.left + rr.width * 0.6, rr.top + rr.height / 2); }
  const onPad = song().tracks[ids.drums].padSounds[pads[5].id];
  check('a loaded sound dragged from the browser onto a kit’s pad row: that pad plays it',
    !!item && !!r5 && !!onPad && onPad.kind === 'file' && onPad.id === kickId, JSON.stringify({ item: !!item, row: !!r5, onPad }));
  await shown(d);
  const r6 = row(6);
  if (r6) {
    const dt = new win.DataTransfer();
    dt.items.add(wavFile(win, 'Dropped Hit.wav', 0.3, 22050, 300));
    const rr = r6.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: rr.left + 10, clientY: rr.top + rr.height / 2 };
    r6.dispatchEvent(new win.DragEvent('dragover', at));
    const hover = ui().fileHover;
    r6.dispatchEvent(new win.DragEvent('drop', at));
    await until(() => !ui().ownSounds.busy && !!song().tracks[ids.drums].padSounds[pads[6].id], 8000);
    const got = song().tracks[ids.drums].padSounds[pads[6].id];
    check('a sound file dragged from the PC onto a pad row: the row lights while it is over it, and that pad plays the file',
      hover === 'padrow:' + ids.drums + ':6' && ui().fileHover === '' && !!got && got.kind === 'file' && !!song().sounds[got.id] && song().sounds[got.id].name === 'Dropped Hit',
      JSON.stringify({ hover, got }));
  } else check('the kit’s pad rows show', false);

  // A friend's sound this PC does not have: marked on the pad's row, the kit's line, the mixer's chip.
  const h = 'ab'.repeat(32);
  d.store.request({ op: 'soundAdd', id: h.slice(0, 32), sound: { name: 'Friend Snare', rate: 48000, channels: 1, frames: 12000, bytes: 24000, hash: h } });
  d.sounds.pad(ids.drums, pads[7].id, h.slice(0, 32));
  d.sounds.accept('no');
  d.windows.show('mixer');
  // Item 54: the chips show above the slots of the picked strip: the kit's mixer track is picked.
  d.act('stripSelect', { mixer: String(song().tracks[ids.drums].mixer) });
  await sleep(200);
  await shown(d);
  const r7 = row(7);
  const kitLine = /** @type {any} */ ([...doc.querySelectorAll('.seq-name-track')].find((l) => /** @type {any} */ (l).dataset.id === ids.drums));
  const chip = [...doc.querySelectorAll('.mx-chip.is-own-missing')].length > 0;
  check('a friend’s sound this PC does not have: its pad row and the kit’s line carry the “no sound here” mark with the sentence why, and so does the mixer chip',
    !!r7 && r7.classList.contains('is-own-missing') && !!r7.querySelector('.own-mark.is-missing') && /Missing sound/.test(r7.querySelector('.own-mark').dataset.hint)
      && !!kitLine && !!kitLine.querySelector('.own-mark.is-missing') && chip, JSON.stringify({ row: !!r7 && r7.className, line: !!kitLine, chip }));
  // The same on the kit's pad, and in the sampler's wave (with the button that fixes it).
  d.sounds.use(smp, h.slice(0, 32));
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('trackSelect', { id: smp });
  d.windows.instrument(smp);
  await sleep(200);
  await shown(d);
  const say = shownEl('.sampler-panel .smp-wave-say');
  const fix = say ? say.querySelector('.smp-wave-fix') : null;
  // Not in a room, nothing here can fetch it: the words say so, with no button (in a room the button
  // that switches taking sounds on was checked by hand over the real connection).
  check('the sampler on a missing sound (not in a room): its wave says “No sound here” and why, and that loading the file again fills it in',
    !!say && /No sound here/.test(say.textContent || '') && /load it with “From my PC…”/.test(say.textContent || '') && !!fix && fix.hidden, say ? say.textContent : '(none)');

  // Settings: the switch in the Song menu works both ways (from on).
  d.sounds.accept('yes');
  d.act('menu', { id: 'settings' });
  await until(() => !!shownEl('.menu-settings .setting-switch'), 5000);
  const sw = shownEl('.menu-settings .setting-switch');
  if (sw) sw.click();
  await until(() => d.sounds.status().accept === 'no', 3000);
  const off = d.sounds.status().accept;
  // The switch is drawn again before the second click (a hidden window draws only now and then).
  await until(() => !!sw && sw.dataset.on === '1', 5000);
  if (sw) sw.click();
  await until(() => d.sounds.status().accept === 'yes', 3000);
  check('Song ▸ Settings: the switch “Take sounds from friends” turns it off and on',
    !!sw && off === 'no' && d.sounds.status().accept === 'yes', String(off));
  d.act('cancel');

  // The question on the way into a room, while not answered: Escape calls it off, no room is made.
  d.sounds.accept('');
  d.act('menu', { id: 'online' });
  await until(() => !!shownEl('.menu-online .button-main'), 5000);
  const hostBtn = shownEl('.menu-online .button-main');
  if (hostBtn) hostBtn.click();
  await sleep(100);
  await shown(d);
  const ask = shownEl('.topbar .agree-card');
  const asked = !!ask && !!ui().agree && ui().agree.then === 'host' && !!ask.querySelector('.agree-host') && !ask.querySelector('.agree-host').hidden;
  d.act('cancel');
  await sleep(100);
  check('Host while “take sounds” is not answered asks the question first (with the host’s line); Escape calls it off and no room is made',
    asked && !ui().agree && (!ui().online || ui().online.role === 'none'), JSON.stringify({ asked, agree: ui().agree, online: ui().online && ui().online.role }));
  d.sounds.accept('yes');

  // Each kind its own smallest window: a sampler window may be smaller than a synth window.
  const winId = d.windows.list().filter((/** @type {any} */ w) => w.shown && /^inst/.test(w.id)).map((/** @type {any} */ w) => w.id).pop();
  if (winId) {
    const ws = d.windows.place(winId, { x: 4, y: 4, w: 200, h: 120 });
    const sampW = ws.w;
    const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
    d.act('trackSelect', { id: synth });
    await sleep(200);
    const now = d.windows.manager.get(d.windows.list().filter((/** @type {any} */ w) => w.shown && /^inst/.test(w.id)).map((/** @type {any} */ w) => w.id).pop());
    const synthW = d.windows.place(now.id, { x: 4, y: 4, w: 200, h: 120 }).w;
    check('a sampler’s window can be made smaller than a synth’s (each kind has its own smallest size)', sampW > 0 && synthW > sampW, sampW + ' < ' + synthW);
  } else check('the sampler’s window shows', false);
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
}

/**
 * Item 57: record what you play, a MIDI keyboard, the metronome and count-in, on the real screen.
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @returns {Promise<void>}
 */
async function checkItem57(win, d) {
  const doc = win.document;
  const ui = () => d.ui();
  const song = () => d.song();
  const shownEl = (/** @type {string} */ sel) => [...doc.querySelectorAll(sel)].find((e) => /** @type {any} */ (e).getClientRects().length > 0) || null;
  const click = (/** @type {string} */ sel) => { const e = /** @type {any} */ (shownEl(sel)); if (e) e.click(); return !!e; };
  const key = (/** @type {string} */ type, /** @type {string} */ code) => win.dispatchEvent(new win.KeyboardEvent(type, { code, key: code.slice(-1).toLowerCase(), bubbles: true, cancelable: true }));
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  if (d.sessionStore.session.playing) d.act('playToggle');
  await until(() => !d.meter().playing && !(d.meter().countIn > 0), 3000);
  const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
  d.act('trackSelect', { id: synth });
  d.act('tabSelect', { group: 'playMode', id: 'pattern' });
  const pid = ui().patternId;
  const notesOf = () => Object.values(song().patterns[pid] && song().patterns[pid].parts[synth] ? song().patterns[pid].parts[synth].notes : {});

  // The buttons by the transport.
  // This player's saved settings (save.js: the one entry, named after the game and SAVE_VERSION).
  const settingsNow = () => JSON.parse(win.localStorage.getItem('wavehouse.v' + SAVE_VERSION) || '{}');
  await shown(d);
  const recBtn = shownEl('.topbar .rec-btn');
  click('.topbar .rec-btn');
  await shown(d);
  const armed = ui().recArmed && !!recBtn && recBtn.classList.contains('is-armed') && !recBtn.classList.contains('is-recording');
  check('item 57: the Record button by Play and Stop turns recording on (a red dot, not yet recording while stopped)', armed, JSON.stringify({ armed: ui().recArmed, cls: recBtn && recBtn.className }));
  const metro = shownEl('.topbar .metro-btn');
  // This browser keeps the player's settings: start from the metronome off.
  if (settingsNow().metronome) { click('.topbar .metro-btn'); await shown(d); }
  const wasMetro = !!settingsNow().metronome;
  click('.topbar .metro-btn');
  await shown(d);
  check('the metronome button switches the click on (lit) and keeps it in this player\u2019s settings', !!metro && metro.classList.contains('is-lit') && settingsNow().metronome === true && !wasMetro, JSON.stringify({ was: wasMetro, now: settingsNow().metronome }));
  // Item 105: the count-in and Snap sit in the recording menu (the ▾ by Record). The count-in starts
  // from 1 bar, Snap from off.
  /** @param {string} sel @returns {Promise<void>} */
  const fromRecMenu = async (sel) => { click('.topbar .rec-more'); await shown(d); click('.topbar .rec-pop ' + sel); await shown(d); };
  if (settingsNow().countIn !== 1) await fromRecMenu('[data-bars="1"]');
  if (settingsNow().recSnap) await fromRecMenu('[data-action="recSnapToggle"]');
  const words = [];
  for (const bars of ['2', '0', '1']) {
    await fromRecMenu('[data-bars="' + bars + '"]');
    words.push(settingsNow().countIn + (ui().menu === '' ? '' : ' (menu still open)'));
  }
  check('item 105: the recording menu by Record picks the count-in: 2 bars, Off, 1 bar (each kept in the settings, the menu closes)', words.join('|') === '2|0|1', words.join('|'));
  await fromRecMenu('[data-action="recSnapToggle"]');
  check('Snap (while recording) switches on from the recording menu (the ▾ lights) and is kept in the settings', settingsNow().recSnap === true && ui().menu === '' && !!shownEl('.topbar .rec-more.is-lit'), String(settingsNow().recSnap));
  await fromRecMenu('[data-action="recSnapToggle"]');

  // Play with Record on: one bar of count-in (the bar read-out below zero), then the music, the clicks.
  const c0 = d.meter().clicks || 0;
  const before = notesOf().length;
  click('.topbar .tbtn[data-action="playToggle"]');
  const counting = await until(() => d.meter().countIn > 0 && !d.meter().playing, 4000);
  await sleep(200);
  await shown(d);
  const pos = (shownEl('.topbar .readout-value') || {}).textContent || '';
  check('Play with Record on counts in first: the music waits, the bar read-out counts below zero', counting && /^-0\d\.\d\.\d$/.test(pos), JSON.stringify({ counting, pos, m: { c: d.meter().countIn, p: d.meter().playing } }));
  const started = await until(() => d.meter().playing && !(d.meter().countIn > 0), 5000);
  check('after the count-in the music plays and the Record button shows it is recording', started && !!recBtn && recBtn.classList.contains('is-recording'), JSON.stringify({ started, cls: recBtn && recBtn.className }));
  // Two PC keys while recording (Z = C, C = E): each held a moment.
  key('keydown', 'KeyZ');
  await sleep(250);
  key('keyup', 'KeyZ');
  await sleep(150);
  key('keydown', 'KeyC');
  await sleep(250);
  key('keyup', 'KeyC');
  const wrote = await until(() => notesOf().length === before + 2, 4000);
  const fresh = notesOf().slice(before);
  const lens = fresh.map((/** @type {any} */ n) => n.length);
  check('PC keys pressed while recording are written into the picked pattern for the picked instrument, each as long as it was held',
    wrote && fresh.every((/** @type {any} */ n) => n.length >= 6 && n.length <= 24 * 4 && n.vel > 0), JSON.stringify(fresh));
  await until(() => (d.meter().clicks || 0) - c0 >= 6, 5000);
  check('the metronome clicks while the music plays (count-in clicks and beats counted by the sound thread)', (d.meter().clicks || 0) - c0 >= 6, String((d.meter().clicks || 0) - c0));
  check('the speakers stay silent (muted), clicks and all', d.outputPeakNow() === 0, String(d.outputPeakNow()));

  // A MIDI keyboard: stand-ins for Web MIDI handed to the input layer (real hardware is not tested).
  /** @type {any} */
  const fakeIn = { id: 'fk1', name: 'Check Keys 49', state: 'connected', onmidimessage: null };
  const access = { inputs: new Map([['fk1', fakeIn]]), onstatechange: null };
  d.input.midi.setRequest(() => Promise.resolve(access));
  d.act('menu', { id: 'settings' });
  await until(() => !!shownEl('.menu-settings .midi-pick'), 5000);
  const anyRow = [...doc.querySelectorAll('.menu-settings .midi-pick')].find((b) => /** @type {any} */ (b).dataset.id === 'all');
  if (anyRow) /** @type {any} */ (anyRow).click();
  const listening = await until(() => ui().midi.state === 'on' && typeof fakeIn.onmidimessage === 'function', 3000);
  await shown(d);
  const rows = [...doc.querySelectorAll('.menu-settings .midi-pick-name')].map((e) => e.textContent);
  check('Song > Settings > MIDI keyboard: "Any MIDI keyboard" asks for MIDI, lists the keyboard plugged in and listens to it', listening && rows.includes('Check Keys 49'), JSON.stringify({ midi: ui().midi, rows }));
  const started0 = d.engine().notesStarted;
  fakeIn.onmidimessage({ data: new Uint8Array([0x90, 67, 100]) });
  const midiOn = ui().held.get(67) === synth && d.engine().notesStarted === started0 + 1;
  await sleep(200);
  fakeIn.onmidimessage({ data: new Uint8Array([0x80, 67, 0]) });
  const midiOff = !ui().held.has(67);
  const wroteMidi = await until(() => notesOf().some((/** @type {any} */ n) => n.pitch === 67), 4000);
  const midiNote = /** @type {any} */ (notesOf().find((/** @type {any} */ n) => n.pitch === 67));
  check('a MIDI key plays the picked instrument (even with Settings open) and, while recording, is written with its own velocity (100 of 127)',
    midiOn && midiOff && wroteMidi && !!midiNote && Math.abs(midiNote.vel - 100 / 127) < 1e-6, JSON.stringify({ midiOn, midiOff, midiNote }));
  fakeIn.onmidimessage({ data: new Uint8Array([0xe0, 0x7f, 0x7f]) });
  fakeIn.onmidimessage({ data: new Uint8Array([0xb0, 1, 127]) });
  const wheels = ui().liveBend === 1 && ui().liveWheel === 1;
  fakeIn.onmidimessage({ data: new Uint8Array([0xe0, 0, 0x40]) });
  fakeIn.onmidimessage({ data: new Uint8Array([0xb0, 1, 0]) });
  check('the pitch bend (all the way up, then the middle) and the mod wheel reach the picked instrument', wheels && ui().liveBend === 0 && ui().liveWheel === 0, JSON.stringify({ bend: ui().liveBend, wheel: ui().liveWheel }));
  // A take is one undo step (Settings closed first: while a menu is open the keys' undo does nothing).
  const all = notesOf().length;
  d.act('cancel');
  d.act('playToggle');
  await until(() => !d.meter().playing, 3000);
  d.act('undo');
  const afterUndo = notesOf().length;
  d.act('redo');
  check('Stop; Undo takes the whole take back at once (the PC keys and the MIDI note), Redo puts it back', afterUndo === before && notesOf().length === all, JSON.stringify({ before, all, afterUndo, redo: notesOf().length }));
  // Off: the keyboard is let go and no longer listened to.
  d.act('menu', { id: 'settings' });
  await until(() => !!shownEl('.menu-settings .midi-pick'), 5000);
  fakeIn.onmidimessage({ data: new Uint8Array([0x90, 72, 90]) });
  const offRow = [...doc.querySelectorAll('.menu-settings .midi-pick')].find((b) => /** @type {any} */ (b).dataset.id === '');
  if (offRow) /** @type {any} */ (offRow).click();
  await sleep(100);
  check('"Off" stops listening and lets go of a key still held', ui().midi.state === 'off' && fakeIn.onmidimessage === null && !ui().held.has(72) && settingsNow().midiInput === '', JSON.stringify({ midi: ui().midi.state, held: [...ui().held.keys()], saved: settingsNow().midiInput }));
  // A browser without Web MIDI: it says so, nothing breaks.
  d.input.midi.setRequest(null);
  const had = Object.getOwnPropertyDescriptor(win.navigator, 'requestMIDIAccess');
  Object.defineProperty(win.navigator, 'requestMIDIAccess', { value: undefined, configurable: true });
  d.act('midiPick', { id: 'all' });
  await shown(d);
  const say = (shownEl('.menu-settings .midi-say') || {}).textContent || '';
  check('a browser without MIDI: picking a keyboard says it works in Chrome and Edge, and nothing breaks', ui().midi.state === 'unavailable' && /Chrome and Edge/.test(say), JSON.stringify({ state: ui().midi.state, say }));
  d.act('midiPick', { id: '' });
  if (had) Object.defineProperty(win.navigator, 'requestMIDIAccess', had); else delete win.navigator.requestMIDIAccess;
  d.act('cancel');
  // Back as it was: Record off, metronome off (this browser keeps settings), nothing playing.
  click('.topbar .rec-btn');
  if (settingsNow().metronome) click('.topbar .metro-btn');
  if (settingsNow().recSnap) d.act('recSnapToggle');
  await shown(d);
  check('Record and the metronome off again; this player\u2019s MIDI choice is back to none', !ui().recArmed && !settingsNow().metronome && settingsNow().midiInput === '', JSON.stringify(settingsNow()));
}

main().catch((err) => {
  check('the check ran to the end', false, err instanceof Error ? err.message + ' ' + (err.stack || '').slice(0, 300) : String(err));
  render();
});

/**
 * Item 58: the song's pan law in Song > Settings and the piano roll's lane for a note's pan,
 * release and slide, on the real screens: the "Old" / "Even loudness" choice clicked (a named edit,
 * one undo step); the lane's Pan, Release and Slide tabs clicked and a drag drawn across the lane
 * with the real pointer (every note passed takes the height: one undo step each).
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @returns {Promise<void>}
 */
async function checkItem58(win, d) {
  const doc = win.document;
  const ui = () => d.ui();
  const song = () => d.song();
  const shownEl = (/** @type {string} */ sel) => [...doc.querySelectorAll(sel)].find((e) => /** @type {any} */ (e).getClientRects().length > 0) || null;
  const click = (/** @type {string} */ sel) => { const e = /** @type {any} */ (shownEl(sel)); if (e) e.click(); return !!e; };
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  if (d.sessionStore.session.playing) d.act('playToggle');

  // The pan law: a new song keeps the loudness even; Song > Settings switches it, undo takes it back.
  d.act('newSong');
  await sleep(600);
  check('item 58: a new song uses the even-loudness pan law', song().panLaw === 'even', String(song().panLaw));
  d.act('menu', { id: 'settings' });
  await shown(d);
  const said = () => { const e = shownEl('.menu-settings .pan-law-say'); return e ? e.textContent || '' : ''; };
  const before = said();
  const clicked = click('.menu-settings .pan-law-tabs [data-id="old"]');
  await shown(d);
  const oldNow = song().panLaw === 'old' && said() !== before && said().startsWith('Old');
  // Undo waits while a menu is open (as for every menu): close it, undo, open it again.
  d.act('menu', { id: 'settings' });
  d.act('undo');
  d.act('menu', { id: 'settings' });
  await shown(d);
  check('item 58: Song > Settings, Pan law: "Old" clicked switches the song to the old law and says what it means; one undo puts it back', clicked && oldNow && song().panLaw === 'even' && said().startsWith('Even'),
    JSON.stringify({ clicked, oldNow, law: song().panLaw, said: said().slice(0, 30) }));
  d.act('menu', { id: 'settings' });

  // The lane under the piano roll: three notes on the synth, the lane open on each new tab.
  const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
  d.act('trackSelect', { id: synth });
  let g = 0;
  for (const s of [0, 4, 8]) d.act('rollAdd', { pitch: 60 + s, start: s * 24, gesture: 'pc58-' + (++g) });
  d.windows.show('pianoroll');
  if (!ui().roll.laneOpen) d.act('rollLaneToggle');
  await shown(d);
  const pid = ui().patternId;
  const notes = () => Object.values(song().patterns[pid].parts[synth].notes);
  const tabs = [...doc.querySelectorAll('.roll-lane-tabs [data-id]')].map((e) => /** @type {any} */ (e).dataset.id).join(',');
  check('item 58: the piano roll\'s lane has the tabs Velocity, Chance, Repeat, Pan, Release, Slide', tabs === 'vel,chance,repeat,pan,release,slide', tabs);
  /**
   * The lane's tab clicked, then a drag across the whole lane at a height (0 = the bottom, 1 = the top).
   * @param {string} lane
   * @param {number} height
   * @returns {Promise<boolean>} the tab was there
   */
  const drawAt = async (lane, height) => {
    const ok = click('.roll-lane-tabs [data-id="' + lane + '"]');
    await shown(d);
    const canvas = shownEl('.roll-lane-canvas');
    if (!canvas) return false;
    const r = canvas.getBoundingClientRect();
    const y = r.top + r.height * (1 - height) + (height > 0.5 ? 2 : -2);
    await dragAt(win, canvas, r.left + 2, y, r.right - 4, y);
    await shown(d);
    return ok && ui().roll.lane === lane;
  };
  const panOk = await drawAt('pan', 0.85);
  const pans = notes().map((/** @type {any} */ n) => n.pan);
  d.act('undo');
  await shown(d);
  const back = notes().every((/** @type {any} */ n) => n.pan === 0);
  check('item 58: the Pan lane: a drag across it high up turns every note it passes to the right; one undo puts them all back in the middle', panOk && pans.length === 3 && pans.every((p) => p > 0.4) && back,
    JSON.stringify({ panOk, pans, back }));
  const relOk = await drawAt('release', 0.95);
  const rels = notes().map((/** @type {any} */ n) => n.release);
  check('item 58: the Release lane: a drag across it near the top makes every note ring about 3 to 4 times as long', relOk && rels.every((x) => x > 2.5 && x <= 4), JSON.stringify(rels));
  const slideOk = await drawAt('slide', 0.5);
  const slides = notes().map((/** @type {any} */ n) => n.slide);
  check('item 58: the Slide lane: a drag across it half way up gives every note a slide of about a quarter second', slideOk && slides.every((x) => x > 150 && x < 400), JSON.stringify(slides));
  // Hovering a bar shows its value in the read-out (the lane is on Slide).
  const num = shownEl('.roll-lane-value-num');
  check('item 58: the lane\'s read-out is there for the value under the pointer', !!num, '');
  d.act('tabSelect', { group: 'rollLane', id: 'vel' });
  if (ui().roll.laneOpen) d.act('rollLaneToggle');
  d.windows.hide('pianoroll');
}

/**
 * Item 58, automation, on the real screens: a right click on a mixer fader opens its menu with
 * "Automate"; a click there makes a clip and its block and opens the Automation window; a click on
 * the editor's line adds a point, a right click on it removes it, undo; a double-click on the block
 * opens it; while the song plays the fader follows the clip (the song's own value never changes),
 * and after Stop it holds; a hand on the fader takes it back.
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @returns {Promise<void>}
 */
async function checkItem58Auto(win, d) {
  const doc = win.document;
  const ui = () => d.ui();
  const song = () => d.song();
  const shownEl = (/** @type {string} */ sel) => [...doc.querySelectorAll(sel)].find((e) => /** @type {any} */ (e).getClientRects().length > 0) || null;
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  if (d.sessionStore.session.playing) d.act('playToggle');
  await until(() => !d.meter().playing, 3000);
  d.act('newSong');
  await sleep(600);
  d.sessionStore.request({ op: 'seek', step: 0 });
  d.windows.show('mixer');
  d.act('stripSelect', { mixer: '1' });
  await shown(d);

  // A right click on mixer track 1's fader: the control menu, with Automate.
  const fader = shownEl('.mx-strip[data-mixer="1"] .mx-fader');
  if (fader) {
    const r = fader.getBoundingClientRect();
    fader.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
  }
  await shown(d);
  const autoBtn = shownEl('.ctl-menu [data-do="automate"]');
  check('item 58 automation: a right click on a mixer fader opens its menu, with "Automate"', !!fader && !!autoBtn && !!ui().synthUi.ctlMenu && ui().synthUi.ctlMenu.desk === true,
    JSON.stringify({ fader: !!fader, btn: !!autoBtn, menu: ui().synthUi.ctlMenu }));
  if (autoBtn) /** @type {any} */ (autoBtn).click();
  await shown(d);
  const clipId = ui().auto.clipId;
  const clip = () => (song().autos || {})[clipId];
  const block = Object.values(song().placements).find((/** @type {any} */ p) => p.patternId === clipId);
  const winShown = d.windows.list().some((/** @type {any} */ w) => w.id === 'automation' && w.shown);
  check('item 58 automation: "Automate" makes a clip named after the fader, with two points and a block on the playlist at the play start, and opens the Automation window',
    !!clip() && /fader/i.test(clip().name) && Object.keys(clip().points).length === 2 && !!block && block.startStep === 0 && winShown && !ui().synthUi.ctlMenu,
    JSON.stringify({ clip: clip(), block, winShown }));
  if (!clip()) return;
  d.windows.place('automation', { x: 0, y: 0, w: 900, h: 380 });
  await shown(d);
  // The canvas learns its size from the browser a moment later (slow in a hidden test browser).
  await sleep(1500);

  // A click on the line's empty space adds a point; a right click on it removes it; undo brings it back.
  const canvas = shownEl('.auto-canvas');
  let added = false;
  let removed = false;
  let back = false;
  if (canvas) {
    const r = canvas.getBoundingClientRect();
    const x = r.left + r.width * 0.5;
    const y = r.top + r.height * 0.2;
    await dragAt(win, canvas, x, y, x, y);
    await shown(d);
    added = Object.keys(clip().points).length === 3 && Object.values(clip().points).some((/** @type {any} */ p) => p.value > 0.7 && p.tick > 100 && p.tick < 300);
    canvas.dispatchEvent(new win.PointerEvent('pointerdown', { clientX: x, clientY: y, button: 2, buttons: 2, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true }));
    doc.getElementById('game').dispatchEvent(new win.PointerEvent('pointerup', { clientX: x, clientY: y, button: 2, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true }));
    await shown(d);
    removed = Object.keys(clip().points).length === 2;
    d.act('undo');
    await shown(d);
    back = Object.keys(clip().points).length === 3;
  }
  check('item 58 automation: a click on the editor\'s line adds a point where it was clicked; a right click on it removes it; one undo brings it back', !!canvas && added && removed && back,
    JSON.stringify({ canvas: !!canvas, added, removed, back, points: clip() && clip().points }));

  // A fade: the first point at the bottom, the last at the top (any point between taken out);
  // while the song plays the fader follows.
  const pts = Object.values(clip().points).sort((/** @type {any} */ a, /** @type {any} */ b) => a.tick - b.tick);
  /** @type {any[]} */
  const fade = [
    { op: 'autoPointSet', autoId: clipId, pointId: pts[0].id, changes: { value: 0 } },
    { op: 'autoPointSet', autoId: clipId, pointId: pts[pts.length - 1].id, changes: { value: 1 } },
  ];
  for (const p of pts.slice(1, -1)) fade.push({ op: 'autoPointRemove', autoId: clipId, pointId: p.id });
  d.store.request({ op: 'batch', edits: fade });
  const own = song().mixer[1].volume;
  d.act('tabSelect', { group: 'playMode', id: 'song' });
  d.act('playToggle');
  await until(() => d.meter().playing && d.meter().step > 6, 6000);
  const held = () => ui().autoShown.find((/** @type {any} */ a) => a.target.kind === 'mix' && a.target.id === '1');
  const during = held();
  const label = shownEl('.mx-big .mx-big-val-num');
  const text = label ? label.textContent : '';
  check('item 58 automation: while the song plays the fader follows the clip (the meter carries its value, the mixer shows it); the song\'s own fader value never changes',
    !!during && during.value > 0 && during.value < 1.5 && Math.abs(during.value - own) > 1e-6 && song().mixer[1].volume === own && !!text && text !== '0.0 dB',
    JSON.stringify({ during, own, text }));
  d.act('playToggle');
  await until(() => !d.meter().playing, 3000);
  await sleep(300);
  const after = held();
  check('item 58 automation: after Stop the fader holds where the clip left it', !!after, JSON.stringify(ui().autoShown));
  // A hand on the fader takes it back.
  d.act('paramChange', { target: { scope: 'mix:1', param: 'volume' }, value: 0.5, phase: 'end', gesture: 'pc-auto-hand' });
  await until(() => !held(), 2000);
  check('item 58 automation: the fader moved by hand after that keeps the hand\'s value (automation lets go)', !held() && song().mixer[1].volume === 0.5, JSON.stringify(ui().autoShown));

  // A double-click on the clip's block in the playlist opens it in the Automation window.
  d.act('cancel');
  ui().auto.clipId = '';
  d.act('placeOpen', { id: block ? block.id : '' });
  await shown(d);
  check('item 58 automation: opening the clip\'s block (a double-click) shows its clip in the Automation window', ui().auto.clipId === clipId, ui().auto.clipId);
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('tabSelect', { group: 'playMode', id: 'pattern' });
}

/**
 * Item 69, the arpeggiator: the real Setup page of the synth window, a click on a direction
 * button, a live key that keeps sounding through the arp, its silence after the key, undo.
 * Item 72: Init and a new synth instrument are the bare saw of data/presets.json "init".
 * @param {any} win
 * @param {any} d
 * @returns {Promise<void>}
 */
async function checkItem69And72(win, d) {
  const doc = win.document;
  const song = () => d.song();
  const shownEl = (/** @type {string} */ sel) => [...doc.querySelectorAll(sel)].find((e) => /** @type {any} */ (e).getClientRects().length > 0) || null;
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  if (d.sessionStore.session.playing) d.act('playToggle');
  await until(() => !d.meter().playing, 3000);
  d.act('newSong');
  await sleep(600);
  const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
  d.act('trackSelect', { id: synth });
  d.windows.instrument(synth);
  await shown(d);
  const setupBtn = /** @type {any} */ (shownEl('.page-btn[data-id="setup"]'));
  if (setupBtn) setupBtn.click();
  await shown(d);
  const up = /** @type {any} */ (shownEl('.arp-dir .tab[data-id="1"]'));
  if (up) up.click();
  await shown(d);
  const arp = () => song().tracks[synth].arp;
  check('item 69: the synth window\'s Setup page shows the Arp; a click on "Up" switches it on (an arpSet edit) and the button shows it',
    !!up && arp().mode === 1 && !!shownEl('.arp-dir .tab.is-selected[data-id="1"]') && !shownEl('.arp-sec.is-off'), JSON.stringify({ up: !!up, arp: arp() }));
  // A live key held with the arp on: the synth keeps sounding; after the key it falls silent.
  d.act('noteOn', { pitch: 60, vel: 0.8 });
  let peak = 0;
  await until(() => { const m = d.meter(); if (m && m.tracks) peak = Math.max(peak, m.tracks[synth] || 0); return peak > 0.0005; }, 3000);
  await sleep(500);
  d.act('noteOff', { pitch: 60 });
  const quiet = await until(() => { const m = d.meter(); return !!m && !!m.tracks && (m.tracks[synth] || 0) < 0.0002; }, 4000);
  check('item 69: a key held with the arp on sounds through the arp, and the synth falls silent after it is let go', arp().mode === 1 && peak > 0.0005 && quiet, 'peak ' + peak.toFixed(4) + ', quiet ' + quiet);
  const wasOn = arp().mode === 1;
  d.act('undo');
  check('item 69: one undo switches the arp off again', wasOn && arp().mode === 0, JSON.stringify(arp()));

  // Item 72: Init loads the bare saw (the preset "init" of the data); a new synth starts as it.
  const init = d.defs().presets.synth.find((/** @type {any} */ x) => x.id === 'init');
  const matches = (/** @type {string} */ id) => !!init && Object.keys(init.params).every((k) => song().tracks[id].params[k] === d.defs().synth.byId[k].default || song().tracks[id].params[k] === init.params[k]) &&
    Object.keys(init.params).every((k) => Math.abs(song().tracks[id].params[k] - init.params[k]) < 1e-9);
  d.act('patchInit');
  await shown(d);
  check('item 72: Init sets the synth to the bare saw (osc 1 a saw, the rest off, no filter, no routes)', matches(synth) && song().tracks[synth].mods.length === 0 && song().tracks[synth].params['filter1.on'] === 0,
    JSON.stringify({ f1: song().tracks[synth].params['filter1.on'], mods: song().tracks[synth].mods.length }));
  const before = song().trackOrder.length;
  d.act('trackAdd', { kind: 'synth' });
  await shown(d);
  const added = song().trackOrder[song().trackOrder.length - 1];
  check('item 72: a newly added synth instrument starts as Init (the bare saw), and says Init', song().trackOrder.length === before + 1 && matches(added) && d.ui().patch[added] && d.ui().patch[added].id === 'init',
    JSON.stringify({ added, f1: song().tracks[added] && song().tracks[added].params['filter1.on'] }));
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
}

/**
 * Item 66: the playlist clicks the FL way and patterns as long as what is in them. The playlist
 * parts are driven with real pointer events on its canvas (through the input layer).
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @returns {Promise<void>}
 */
async function checkItem66(win, d) {
  const doc = win.document;
  const ui = () => d.ui();
  const song = () => d.song();
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  if (d.sessionStore.session.playing) d.act('playToggle');
  await until(() => !d.meter().playing, 3000);
  d.act('newSong');
  await sleep(600);
  const drums = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'drums');
  const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
  const pid = song().patternOrder[0];
  const len = () => song().patterns[pid].lengthSteps;
  const blocks = () => Object.values(song().placements);
  let g = 0;

  // (c) A pattern is as long as what is in it.
  check('item 66: a new, empty pattern is one bar long', len() === 16, String(len()));
  d.windows.place('sequencer', { x: 0, y: 0, w: 1100, h: 380 });
  await shown(d);
  d.act('seqShow', { steps: 32 });
  await shown(d);
  const tab = !!doc.querySelector('.pane-sequencer .seq-end-handle');
  check('item 66 / 126: the sequencer\'s end handle set to two bars shows two bars, the pattern stays one bar and its head says "Auto · 1 bar"',
    tab && ui().seqShow === 32 && len() === 16 && /Auto · 1 bar/.test((doc.querySelector('.seq-len-auto') || {}).textContent || ''),
    JSON.stringify({ tab: !!tab, show: ui().seqShow, len: len(), head: (doc.querySelector('.seq-len-auto') || {}).textContent }));
  // Two blocks of the pattern: one never stretched (follows), one stretched to half a bar (keeps).
  d.store.request({ op: 'batch', edits: [
    { op: 'placeAdd', placement: { id: 'i66-a', patternId: pid, lane: 0, startStep: 0, lengthSteps: 16 } },
    { op: 'placeAdd', placement: { id: 'i66-b', patternId: pid, lane: 1, startStep: 0, lengthSteps: 8 } },
  ] });
  const hash0 = d.hash();
  d.act('stepSet', { trackId: drums, pitch: 36, tick: 20 * 24, grid: 24, on: true, phase: 'start', gesture: 'i66-' + (++g) });
  await shown(d);
  const grew = len() === 32 && song().placements['i66-a'].lengthSteps === 32 && song().placements['i66-b'].lengthSteps === 8;
  const head2 = (doc.querySelector('.seq-len-auto') || {}).textContent || '';
  d.act('undo');
  await shown(d);
  check('item 66: a hit in bar 2 makes the pattern 2 bars; the never-stretched block follows, the stretched one keeps its length; one undo takes all of it back',
    grew && /2 bars/.test(head2) && d.hash() === hash0 && len() === 16, JSON.stringify({ grew, head2, len: len(), back: d.hash() === hash0 }));
  d.act('redo');
  d.act('stepSet', { trackId: drums, pitch: 36, tick: 20 * 24, grid: 24, on: false, phase: 'start', gesture: 'i66-' + (++g) });
  await shown(d);
  check('item 66: taking the bar-2 hit away again shrinks the pattern to 1 bar, and the following block with it',
    len() === 16 && song().placements['i66-a'].lengthSteps === 16 && song().placements['i66-b'].lengthSteps === 8, JSON.stringify({ len: len(), a: song().placements['i66-a'], b: song().placements['i66-b'] }));
  d.act('trackSelect', { id: synth });
  d.act('rollAdd', { pitch: 60, start: 40 * 24, gesture: 'i66-' + (++g) });
  const rollGrew = len() === 48;
  const nid = Object.keys(song().patterns[pid].parts[synth].notes)[0];
  d.act('rollMove', { origin: [{ id: nid, start: 40 * 24, pitch: 60, length: song().patterns[pid].parts[synth].notes[nid].length }], dStart: -36 * 24, dPitch: 0, phase: 'end', gesture: 'i66-' + (++g) });
  check('item 66: a piano roll note in bar 3 makes the pattern 3 bars; moved back into bar 1 it is 1 bar again (rounded up to whole bars)',
    rollGrew && len() === 16, JSON.stringify({ rollGrew, len: len(), note: song().patterns[pid].parts[synth].notes[nid] }));
  const nl = song().patterns[pid].parts[synth].notes[nid].length;
  d.act('rollResize', { origin: [{ id: nid, start: 4 * 24, length: nl }], dLength: 14 * 24 - nl, free: true, phase: 'end', gesture: 'i66-' + (++g) });
  check('item 66: a note made longer past the bar line counts to its end (step 4, 14 steps long: 2 bars)',
    len() === 32 && song().patterns[pid].parts[synth].notes[nid].length === 14 * 24, JSON.stringify({ len: len(), note: song().patterns[pid].parts[synth].notes[nid] }));
  d.act('rollRemove', { ids: [nid], gesture: 'i66-' + (++g) });
  // Item 126: the end handle with the real pointer sets the pattern's length by hand.
  d.act('seqShow', { steps: 0 });
  await shown(d);
  {
    const handle = /** @type {any} */ (doc.querySelector('.pane-sequencer .seq-end-handle'));
    const gameRoot = doc.getElementById('game');
    const hr = handle.getBoundingClientRect();
    const rl = handle.parentElement.getBoundingClientRect().left;
    const hx = hr.left + hr.width / 2;
    const hy = hr.top + hr.height / 2;
    const stepPx = (hx - 1 - rl) / len();
    const ev = (/** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ b, /** @type {number} */ bs) =>
      new win.PointerEvent(type, { clientX: x, clientY: hy, button: b, buttons: bs, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true });
    const before = d.hash();
    const len0 = len();
    handle.dispatchEvent(ev('pointerdown', hx, 0, 1));
    for (const f of [0.3, 0.7, 1]) { gameRoot.dispatchEvent(ev('pointermove', hx + (rl + 12 * stepPx - hx) * f, 0, 1)); await sleep(40); }
    gameRoot.dispatchEvent(ev('pointerup', rl + 12 * stepPx, 0, 0));
    await shown(d);
    const p126 = song().patterns[pid];
    const head126 = (doc.querySelector('.seq-len-auto') || {}).textContent || '';
    const set126 = len0 === 16 && p126.fixedSteps === 12 && len() === 12 && song().placements['i66-a'].lengthSteps === 12 && song().placements['i66-b'].lengthSteps === 8 && /3 beats/.test(head126);
    const hr2 = handle.getBoundingClientRect();
    const moved = Math.abs((hr2.left + hr2.width / 2 - 1 - rl) - 12 * stepPx) < 2;
    d.act('undo');
    await shown(d);
    const undone = d.hash() === before && song().patterns[pid].fixedSteps === null && len() === 16 && song().placements['i66-a'].lengthSteps === 16;
    check('item 126: the sequencer\'s end handle dragged with the pointer to 3 beats makes the pattern 3 beats long by hand ("3 beats"), the block that followed it follows, the stretched one keeps; the handle sits at the new end; one undo takes the whole drag back to Auto',
      set126 && moved && undone, JSON.stringify({ len0, fixed: p126.fixedSteps, len: p126.lengthSteps, head126, moved, undone, a: song().placements['i66-a'].lengthSteps }));
    d.act('redo');
    await shown(d);
    d.act('stepSet', { trackId: drums, pitch: 36, tick: 20 * 24, grid: 24, on: true, phase: 'start', gesture: 'i66-' + (++g) });
    await shown(d);
    const kept = len() === 12 && song().patterns[pid].fixedSteps === 12;
    const hr3 = handle.getBoundingClientRect();
    const hx3 = hr3.left + hr3.width / 2;
    handle.dispatchEvent(ev('pointerdown', hx3, 2, 2));
    gameRoot.dispatchEvent(ev('pointerup', hx3, 2, 0));
    await shown(d);
    const auto = song().patterns[pid].fixedSteps === null && len() === 32 && /Auto · 2 bars/.test((doc.querySelector('.seq-len-auto') || {}).textContent || '');
    check('item 126: with a length set by hand a hit past the end does not make the pattern longer; a right click on the end handle goes back to Auto (2 bars, for that hit)',
      kept && auto, JSON.stringify({ kept, auto, len: len(), fixed: song().patterns[pid].fixedSteps }));
    d.act('stepSet', { trackId: drums, pitch: 36, tick: 20 * 24, grid: 24, on: false, phase: 'start', gesture: 'i66-' + (++g) });
    await shown(d);
  }
  d.windows.hide('sequencer');

  // The playlist, with the real pointer.
  d.store.request({ op: 'batch', edits: blocks().map((/** @type {any} */ p) => ({ op: 'placeRemove', placementId: p.id })) });
  d.windows.place('playlist', { x: 0, y: 0, w: 1200, h: 460 });
  d.act('tabSelect', { group: 'plTool', id: 'draw' });
  // Snap to the beat (item 95: the magnet's menu).
  d.act('plSnap', { id: 'beat' });
  d.act('playlistFit');
  await shown(d);
  ui().playlist.zoomX = 8;
  ui().playlist.scrollX = 0;
  ui().playlist.scrollY = 0;
  d.act('viewChange', { view: 'playlist', dx: 0, dy: 0, zoom: 1, anchor: 0 });
  await shown(d);
  await sleep(300);
  const el = /** @type {any} */ (doc.querySelector('.pl-canvas'));
  /**
   * A point on the playlist's canvas: a lane at a song step (a little inside the step).
   * @param {number} lane
   * @param {number} step
   * @returns {{x: number, y: number}}
   */
  const at = (lane, step) => {
    const r = el.getBoundingClientRect();
    const pl = ui().playlist;
    const rulerH = doc.querySelector('.pl-corner').getBoundingClientRect().bottom - doc.querySelector('.pl-canvas').getBoundingClientRect().top; // the ruler's own height: the corner also holds the scroll strip above it (item 106), the canvas starts under the strip
    return { x: r.left + (step - pl.scrollX) * pl.zoomX + 3, y: r.top + rulerH + (lane - pl.scrollY + 0.5) * Math.round(pl.rowH) };
  };
  const root = doc.getElementById('game');
  /**
   * A pointer event as the input layer hears it.
   * @param {string} type
   * @param {{x: number, y: number}} p
   * @param {any} [more]   button, buttons, shiftKey, ctrlKey, altKey
   * @returns {any}
   */
  const pev = (type, p, more) => new win.PointerEvent(type, Object.assign({ clientX: p.x, clientY: p.y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true }, more || {}));
  /**
   * A drag with the pointer from one place to another, in a few moves, with modifier keys held.
   * @param {{x: number, y: number}} a
   * @param {{x: number, y: number}} b
   * @param {any} [mods]
   * @returns {Promise<void>}
   */
  const dragPl = async (a, b, mods) => {
    el.dispatchEvent(pev('pointerdown', a, mods));
    for (const f of [0.2, 0.5, 0.8, 1]) {
      root.dispatchEvent(pev('pointermove', { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, mods));
      await sleep(40);
    }
    root.dispatchEvent(pev('pointerup', b, Object.assign({}, mods || {}, { buttons: 0 })));
    await sleep(120);
    await shown(d);
  };
  /** @param {{x: number, y: number}} p @param {any} [mods] @returns {Promise<void>} */
  const click = async (p, mods) => {
    el.dispatchEvent(pev('pointerdown', p, mods));
    root.dispatchEvent(pev('pointerup', p, Object.assign({}, mods || {}, { buttons: 0 })));
    await sleep(120);
    await shown(d);
  };
  // A two-bar pattern, put down by a click: its whole length.
  d.act('stepSet', { trackId: drums, pitch: 38, tick: 20 * 24, grid: 24, on: true, phase: 'start', gesture: 'i66-' + (++g) });
  d.act('patternPick', { id: pid });
  await shown(d);
  await click(at(0, 0));
  const first = blocks().find((/** @type {any} */ p) => p.lane === 0 && p.startStep === 0);
  check('item 66: a click on an empty lane puts the picked pattern down at its whole length (2 bars)', !!first && first.lengthSteps === 32, JSON.stringify(blocks()));
  // Its right edge dragged in to 12 steps: the next click puts 12 steps down.
  await shown(d);
  await dragPl(at(0, 31.2), at(0, 11.6));
  const cut = first ? song().placements[first.id] : null;
  check('item 66: dragging a block\'s right edge (real pointer) makes it shorter, and that length is what the next click puts down',
    !!cut && cut.lengthSteps === 12 && ui().playlist.brush.patternId === pid && ui().playlist.brush.lengthSteps === 12, JSON.stringify({ cut, brush: ui().playlist.brush }));
  await click(at(1, 16));
  const next = blocks().find((/** @type {any} */ p) => p.lane === 1 && p.startStep === 16);
  check('item 66: the next click on empty space puts the pattern down 12 steps long (FL\'s "last size")', !!next && next.lengthSteps === 12, JSON.stringify(blocks()));
  // A click on a block of another length (the first one, 2 bars, on lane 2) picks that length.
  d.store.request({ op: 'placeAdd', placement: { id: 'i66-c', patternId: pid, lane: 2, startStep: 64, lengthSteps: 32 } });
  await shown(d);
  await click(at(2, 70));
  check('item 66: a plain click on a block (Draw tool) picks its pattern and its length, and does not pick the block',
    ui().playlist.brush.lengthSteps === 32 && ui().playlist.picked.size === 0 && ui().patternId === pid, JSON.stringify({ brush: ui().playlist.brush, picked: [...ui().playlist.picked] }));
  // (Not under the block on lane 1: that would be the same pattern over itself, quiet there; item 73.)
  await click(at(3, 32));
  const third = blocks().find((/** @type {any} */ p) => p.lane === 3 && p.startStep === 32);
  check('item 66: after that, a click on empty space puts down 2 bars (no "only lets go" click needed)', !!third && third.lengthSteps === 32, JSON.stringify(blocks()));

  // Shift + drag a block: a copy follows the pointer and lands where it is let go.
  const before = blocks().length;
  const hashB = d.hash();
  await dragPl(at(2, 70), at(4, 70 + 40), { shiftKey: true });
  const copy = blocks().find((/** @type {any} */ p) => p.lane === 4);
  const orig = song().placements['i66-c'];
  check('item 66: Shift + drag (real pointer) on a block carries a copy to where it is let go; the original stays',
    blocks().length === before + 1 && !!copy && copy.startStep === 104 && copy.lengthSteps === 32 && !!orig && orig.startStep === 64 && orig.lane === 2 && !ui().playlist.ghost,
    JSON.stringify({ n: blocks().length, copy, orig, ghost: ui().playlist.ghost }));
  d.act('undo');
  await shown(d);
  check('item 66: one undo takes the copy away', blocks().length === before && d.hash() === hashB, String(blocks().length));
  // A copy onto room that is taken stops at the nearest free place, never on another block.
  await dragPl(at(2, 70), at(2, 75), { shiftKey: true });
  const overlap = blocks().some((/** @type {any} */ p) => blocks().some((/** @type {any} */ q) => q !== p && q.lane === p.lane && p.startStep < q.startStep + q.lengthSteps && q.startStep < p.startStep + p.lengthSteps));
  check('item 66: a Shift-drag copy never lands on top of a block (here: next to the original, or nowhere)', !overlap, JSON.stringify(blocks()));
  if (blocks().length > before) d.act('undo');

  // Alt while dragging: single steps instead of the snap (here Bar).
  d.act('plSnap', { id: 'bar' });
  await shown(d);
  await dragPl(at(2, 66), at(2, 66 + 5), { altKey: true });
  const alt = Object.assign({}, song().placements['i66-c']);
  await dragPl(at(2, 70 + 1), at(2, 70 + 1 + 5));
  const plain = Object.assign({}, song().placements['i66-c']);
  check('item 66: Alt while dragging moves a block by single steps; without Alt it snaps to the bar',
    !!alt && alt.startStep === 69 && !!plain && plain.startStep % 16 === 0, JSON.stringify({ alt: alt && alt.startStep, plain: plain && plain.startStep }));

  // Ctrl+click and the Select tool still pick blocks.
  await click(at(2, plain ? plain.startStep + 4 : 68), { ctrlKey: true });
  const ctrlPicked = ui().playlist.picked.has('i66-c');
  await click(at(9, 0));
  d.act('tabSelect', { group: 'plTool', id: 'select' });
  await shown(d);
  await click(at(2, plain ? plain.startStep + 4 : 68));
  const selPicked = ui().playlist.picked.has('i66-c') && ui().playlist.picked.size === 1;
  d.act('tabSelect', { group: 'plTool', id: 'draw' });
  d.act('placeSelect', { ids: [] });
  check('item 66: Ctrl+click picks a block; with the Select tool a click picks it', ctrlPicked && selPicked, JSON.stringify({ ctrlPicked, selPicked }));

  // (e) A right-drag across blocks rubs them all out, one undo step.
  d.store.request({ op: 'placeAdd', placement: { id: 'i66-d', patternId: pid, lane: 1, startStep: 36, lengthSteps: 8 } });
  await shown(d);
  const n0 = blocks().length;
  const hashR = d.hash();
  const a0 = at(0, 40);
  const a1 = at(3, 40);
  const passed = blocks().filter((/** @type {any} */ p) => p.lane <= 3 && p.startStep <= 40 && p.startStep + p.lengthSteps > 40).length;
  el.dispatchEvent(pev('pointerdown', a0, { button: 2, buttons: 2 }));
  for (const f of [0.3, 0.6, 1]) { root.dispatchEvent(pev('pointermove', { x: a0.x, y: a0.y + (a1.y - a0.y) * f }, { button: 2, buttons: 2 })); await sleep(40); }
  root.dispatchEvent(pev('pointerup', a1, { button: 2, buttons: 0 }));
  await sleep(150);
  await shown(d);
  const rubbed = passed >= 2 && blocks().length === n0 - passed;
  d.act('undo');
  await shown(d);
  check('item 66: a right-drag (real pointer) down across the lanes removes every block it passes (here ' + passed + '); one undo brings them back', rubbed && blocks().length === n0 && d.hash() === hashR,
    JSON.stringify({ rubbed, passed, n0, now: blocks().length }));
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
}

/**
 * Item 68: the top bar's fullscreen button.
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @returns {Promise<void>}
 */
async function checkItem68(win, d) {
  const doc = win.document;
  const btn = /** @type {any} */ (doc.querySelector('.topbar .full-btn'));
  const r = btn ? btn.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
  check('item 68: the top bar has a fullscreen button on show', !!btn && r.width > 0 && r.height > 0, JSON.stringify(r));
  if (!btn) return;
  const before = d.ui().message;
  // A hand's press: pointer down and up, then the click the browser makes of them.
  tap(win, btn, r.left + r.width / 2, r.top + r.height / 2);
  btn.dispatchEvent(new win.MouseEvent('click', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, bubbles: true, cancelable: true }));
  await sleep(400);
  const inFull = !!doc.fullscreenElement;
  const said = d.ui().message && d.ui().message !== before ? String(d.ui().message.text || '') : '';
  check('item 68: a press with the real pointer asks the browser to fill the screen (here it ' + (inFull ? 'did' : 'refused, and the game said so') + ')',
    inFull || /fill the screen/.test(said), JSON.stringify({ inFull, said }));
  if (inFull) { await doc.exitFullscreen(); await sleep(300); }
  d.act('fullscreenState', { on: true });
  await shown(d);
  const on = btn.classList.contains('is-lit') && btn.getAttribute('aria-pressed') === 'true' && /Leave fullscreen/.test(btn.getAttribute('aria-label') || '');
  d.act('fullscreenState', { on: false });
  await shown(d);
  const off = !btn.classList.contains('is-lit') && btn.getAttribute('aria-pressed') === 'false' && /Fill the screen/.test(btn.getAttribute('aria-label') || '');
  check('item 68: in fullscreen the button is lit and says "Leave fullscreen (Esc)"; out of it, "Fill the screen"', on && off, JSON.stringify({ on, off }));
  const hint = d.hints && d.hints.about ? d.hints.about(btn) : null;
  const words = hint ? JSON.stringify(hint) : '';
  check('item 68: the hint bar explains the button (Fullscreen, Esc to go back)', /Fullscreen/.test(words) && /Esc/.test(words), words.slice(0, 200));
}

/**
 * Item 60 (light): plain meanings in the hint bar for the synth's parts and its modulation sources.
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @returns {Promise<void>}
 */
async function checkItem60(win, d) {
  const doc = win.document;
  const s = d.song();
  const synth = s.trackOrder.find((/** @type {string} */ t) => s.tracks[t].kind === 'synth');
  if (!synth) { check('item 60: a synth to look at', false, 'none in the song'); return; }
  d.windows.instrument(synth);
  await shown(d);
  await sleep(300);
  /** @param {string} sel @returns {string} */
  const says = (sel) => { const el = doc.querySelector(sel); return el && d.hints ? JSON.stringify(d.hints.about(el)) : '(none: ' + sel + ')'; };
  const osc = says('.blk-osc1 .blk-title');
  const filter = says('.blk-filter1 .blk-title');
  const env = says('.src-tab-name[data-zone="env"]');
  const lfo = [...doc.querySelectorAll('.src-tab-name[data-zone="lfo"]')].map((el) => JSON.stringify(d.hints.about(el)));
  check('item 60: over "Osc 1" the hint bar says what an oscillator is; over "Filter 1" what a filter does',
    /oscillator/i.test(osc) && /Osc 1/.test(osc) && /cuts part of the sound/.test(filter), osc.slice(0, 120) + ' / ' + filter.slice(0, 120));
  check('item 60: over the Env, LFO and Rnd tabs it says what an envelope, an LFO and a random source is',
    /envelope: a shape/i.test(env) && lfo.some((t) => /slow wave/.test(t)) && lfo.some((t) => /random source/.test(t)), env.slice(0, 120) + ' / ' + lfo.length + ' tabs');
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
}

/**
 * Items 74 and 76: the Compact switch (one for the Sequencer and the Playlist, kept on this PC, on at
 * first) pressed with the real pointer in both heads; the columns take the theme's widths for each
 * mode; every control of an instrument's line stays inside the narrow column; the hint bar explains
 * it. Item 76: a step of a drum row stands up (measured on the drawn canvas).
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @returns {Promise<void>}
 */
async function checkItem74(win, d) {
  const doc = win.document;
  d.windows.layout('default');
  for (const id of ['sequencer', 'playlist']) d.windows.show(id);
  await shown(d);
  await sleep(300);
  const remPx = parseFloat(win.getComputedStyle(doc.documentElement).fontSize) || 16;
  /** @param {string} name @returns {number} a theme size in CSS px */
  const themePx = (name) => {
    const raw = win.getComputedStyle(doc.documentElement).getPropertyValue(name).trim();
    return raw.endsWith('rem') ? parseFloat(raw) * remPx : parseFloat(raw);
  };
  /** @param {string} sel @returns {number} */
  const widthOf = (sel) => { const el = doc.querySelector(sel); return el ? el.getBoundingClientRect().width : -1; };
  /** @param {boolean} on @returns {{ok: boolean, got: any}} the three columns at the theme's widths for that mode */
  const columns = (on) => {
    const sfx = on ? '-compact' : '';
    const got = {
      seq: [widthOf('.seq-names'), themePx('--seq-names-w' + sfx)],
      pats: [widthOf('.pl-side'), themePx('--pat-list-w' + sfx)],
      lanes: [widthOf('.pl-names'), themePx('--pl-names-w' + sfx)],
    };
    const ok = Object.values(got).every(([w, want]) => Math.abs(w - want) <= 1.5);
    return { ok, got };
  };
  /** @returns {any} the saved settings */
  const saved = () => {
    const key = Object.keys(win.localStorage).find((k) => /^wavehouse\.v/.test(k));
    try { return key ? JSON.parse(win.localStorage.getItem(key) || 'null') : null; } catch (e) { return null; }
  };
  /** @param {boolean} on @returns {boolean} both windows and both buttons show that mode */
  const looks = (on) => {
    const seq = doc.querySelector('.seq');
    const pl = doc.querySelector('.playlist');
    const btns = [...doc.querySelectorAll('.compact-btn')];
    return !!seq && !!pl && seq.classList.contains('is-compact') === on && pl.classList.contains('is-compact') === on
      && btns.length === 2 && btns.every((b) => b.classList.contains('is-on') === on && b.getAttribute('aria-pressed') === String(on));
  };
  /** @param {Element} btn @returns {Promise<void>} a press with the real pointer */
  const press = async (btn) => {
    const r = btn.getBoundingClientRect();
    tap(win, btn, r.left + r.width / 2, r.top + r.height / 2);
    btn.dispatchEvent(new win.MouseEvent('click', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, bubbles: true, cancelable: true }));
    await shown(d);
    await sleep(150);
  };

  if (!d.ui().compact) d.act('compactToggle');
  await shown(d);
  const start = columns(true);
  check('item 74: Compact is on (both windows narrow, both buttons lit), the columns at the theme\'s compact widths',
    looks(true) && start.ok, JSON.stringify(start.got));
  // Every control of an instrument's line, on show and inside the narrow column.
  const names = doc.querySelector('.seq-names');
  const box = names ? names.getBoundingClientRect() : null;
  const line = doc.querySelector('.seq-name-track');
  const parts = line ? ['.seq-fold, .seq-fold-space', '.seq-light', '.toggle-square:not(.seq-light)', '.seq-knob', '.mixbox', '.seq-track-name', '.seq-roll-btn', '.seq-row-menu']
    .map((sel) => [sel, [...line.querySelectorAll(sel)].map((e) => e.getBoundingClientRect())]) : [];
  const inside = !!box && parts.length > 0 && parts.every(([, rs]) => /** @type {DOMRect[]} */ (rs).length > 0
    && /** @type {DOMRect[]} */ (rs).every((r) => r.width > 0 && r.left >= box.left - 0.5 && r.right <= box.right + 0.5));
  check('item 74: with Compact on, an instrument\'s line keeps every control (arrow, light, S, two knobs, mixer number, name, piano roll, menu) inside the column',
    inside, JSON.stringify(parts.map(([sel, rs]) => [sel, /** @type {DOMRect[]} */ (rs).map((r) => Math.round(r.left) + '-' + Math.round(r.right))])).slice(0, 400));

  const seqBtn = doc.querySelector('.pane-sequencer .compact-btn');
  const plBtn = doc.querySelector('.pane-playlist .compact-btn');
  if (!seqBtn || !plBtn) { check('item 74: a Compact button in the Sequencer\'s and the Playlist\'s heads', false, String(!!seqBtn) + ' ' + String(!!plBtn)); return; }
  await press(seqBtn);
  const off = columns(false);
  const s1 = saved();
  check('item 74: a press with the real pointer on the Sequencer\'s Compact turns it off in both windows, the columns back at their roomy widths, kept in the settings',
    !d.ui().compact && looks(false) && off.ok && !!s1 && s1.compact === false, JSON.stringify({ off: off.got, saved: s1 && s1.compact }));
  await press(plBtn);
  const on = columns(true);
  const s2 = saved();
  check('item 74: a press on the Playlist\'s Compact turns it on again in both, kept in the settings',
    d.ui().compact && looks(true) && on.ok && !!s2 && s2.compact === true, JSON.stringify({ on: on.got, saved: s2 && s2.compact }));
  const hint = d.hints && d.hints.about ? JSON.stringify(d.hints.about(plBtn)) : '';
  check('item 74: the hint bar explains Compact (one switch for both windows)', /Compact/.test(hint) && /both/.test(hint), hint.slice(0, 200));

  // Item 76: a drum row's step stands up. Measured on the canvas: across the middle of the kit's
  // first row, then down the middle of the first step.
  const s = d.song();
  const kit = s.trackOrder.find((/** @type {string} */ id) => s.tracks[id].kind === 'drums');
  if (!kit) { check('item 76: a drum kit to look at', false, 'none'); return; }
  if (!d.ui().seqKitOpen.has(kit)) d.act('seqFold', { id: kit });
  d.windows.front('sequencer');
  await shown(d);
  await sleep(300);
  const canvas = /** @type {HTMLCanvasElement|null} */ (doc.querySelector('.seq-canvas'));
  const row = [...doc.querySelectorAll('.seq-name-row')].find((e) => /** @type {any} */ (e).dataset.track === kit || (e.querySelector('.seq-pad-name') && /** @type {any} */ (e.querySelector('.seq-pad-name')).dataset.track === kit));
  const pad = row || doc.querySelector('.seq-name-row');
  if (!canvas || !pad) { check('item 76: the kit\'s rows on show', false, String(!!canvas) + ' ' + String(!!pad)); return; }
  const cr = canvas.getBoundingClientRect();
  const rr = pad.getBoundingClientRect();
  const k = canvas.width / cr.width;
  const ctx = canvas.getContext('2d');
  const yMid = Math.round((rr.top + rr.height / 2 - cr.top) * k);
  const span = Math.round(Math.min(cr.width, 200) * k);
  const across = ctx ? ctx.getImageData(0, yMid, span, 1).data : new Uint8ClampedArray(0);
  /** @param {Uint8ClampedArray} px @param {number} i @returns {boolean} a step's pixel (lighter than the row behind) */
  const lit = (px, i) => px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2] > 3 * 0x26;
  let x0 = -1;
  let x1 = -1;
  for (let i = 0; i < span; i++) { if (lit(across, i)) { if (x0 < 0) x0 = i; x1 = i; } else if (x0 >= 0) break; }
  const xm = Math.round((x0 + x1) / 2);
  const rowTop = Math.round((rr.top - cr.top) * k);
  const rowH = Math.round(rr.height * k);
  const down = ctx && x0 >= 0 ? ctx.getImageData(xm, rowTop, 1, rowH).data : new Uint8ClampedArray(0);
  let y0 = -1;
  let y1 = -1;
  for (let i = 0; i < rowH; i++) { if (lit(down, i)) { if (y0 < 0) y0 = i; y1 = i; } }
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  check('item 76: a step of a drum row stands up: taller than it is wide (about 0.55 to 0.75 wide to 1 tall)',
    x0 >= 0 && y0 >= 0 && h > w && w / h >= 0.5 && w / h <= 0.78, JSON.stringify({ w, h, ratio: h ? +(w / h).toFixed(2) : 0 }));
  d.act('seqFold', { id: kit });
  for (const x of d.windows.list()) if (x.shown) d.windows.hide(x.id);
}

/**
 * Item 75: the wheel over the time ruler of the piano roll and of the playlist zooms in time (no
 * Ctrl needed), round the pointer: the step under it stays within a pixel. The wheel over the grid
 * keeps doing what it did (it scrolls; it does not zoom). Real wheel events, through the input layer.
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @returns {Promise<void>}
 */
async function checkItem75(win, d) {
  const doc = win.document;
  const remPx = parseFloat(win.getComputedStyle(doc.documentElement).fontSize) || 16;
  /** @param {string} name @returns {number} a theme size in CSS px */
  const themePx = (name) => {
    const raw = win.getComputedStyle(doc.documentElement).getPropertyValue(name).trim();
    return raw.endsWith('rem') ? parseFloat(raw) * remPx : parseFloat(raw);
  };
  /** @param {Element} el @param {number} x @param {number} y @param {number} dy @returns {Promise<void>} */
  const wheel = async (el, x, y, dy) => {
    el.dispatchEvent(new win.WheelEvent('wheel', { deltaY: dy, deltaX: 0, deltaMode: 0, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    await shown(d);
    await sleep(80);
  };
  const s = d.song();
  const synth = s.trackOrder.find((/** @type {string} */ id) => s.tracks[id].kind === 'synth');
  /**
   * One window's ruler: a turn in, a turn out over the ruler, then a turn over the grid.
   * @param {string} label
   * @param {Element|null} canvas
   * @param {() => {zoomX: number, scrollX: number, scrollY: number}} state
   * @param {number} x0       where the grid's time starts on the canvas, in CSS px
   * @param {number} rulerH
   * @returns {Promise<void>}
   */
  const tryOne = async (label, canvas, state, x0, rulerH) => {
    if (!canvas) { check('item 75: the ' + label + ' on show', false, 'no canvas'); return; }
    const r = canvas.getBoundingClientRect();
    const lx = x0 + (r.width - x0) * 0.6;
    const x = r.left + lx;
    const y = r.top + rulerH * 0.5;
    /** @returns {number} the step under the pointer */
    const stepAt = () => state().scrollX + (lx - x0) / state().zoomX;
    const z0 = state().zoomX;
    const a0 = stepAt();
    await wheel(canvas, x, y, -120);
    const z1 = state().zoomX;
    const off1 = Math.abs(stepAt() - a0) * z1;
    await wheel(canvas, x, y, 120);
    const z2 = state().zoomX;
    const clamped = state().scrollX <= 0;
    const off2 = Math.abs(stepAt() - a0) * z2;
    check('item 75: the wheel over the ' + label + '\'s ruler zooms in time (in, then out), the step under the pointer stays within a pixel',
      z1 > z0 * 1.05 && z2 < z1 / 1.05 && off1 <= 1 && (clamped || off2 <= 1),
      JSON.stringify({ z0, z1, z2, off1: +off1.toFixed(2), off2: +off2.toFixed(2), clamped }));
    const before = state();
    await wheel(canvas, x, r.top + rulerH + Math.min(60, (r.height - rulerH) / 2), 120);
    const after = state();
    check('item 75: the plain wheel over the ' + label + '\'s grid still scrolls and does not zoom', after.zoomX === before.zoomX && after.scrollY !== before.scrollY,
      JSON.stringify({ before, after }));
  };

  d.windows.layout('default');
  if (synth) d.act('trackSelect', { id: synth });
  d.windows.show('pianoroll');
  d.windows.front('pianoroll');
  await shown(d);
  await sleep(300);
  const roll = () => { const v = d.ui().roll; return { zoomX: v.zoomX, scrollX: v.scrollX, scrollY: v.scrollY }; };
  await tryOne('piano roll', doc.querySelector('.pane-pianoroll .roll-canvas'), roll, Math.round(themePx('--roll-keys-w')), Math.round(themePx('--roll-ruler-h')));
  d.windows.show('playlist');
  d.windows.front('playlist');
  await shown(d);
  await sleep(300);
  // Room to scroll down, so a plain wheel over the lanes shows that it scrolls.
  d.ui().playlist.scrollY = 2;
  d.act('viewChange', { view: 'playlist', dx: 8, dy: 0, zoom: 1, anchor: 0 });
  await shown(d);
  const pl = () => { const v = d.ui().playlist; return { zoomX: v.zoomX, scrollX: v.scrollX, scrollY: v.scrollY }; };
  await tryOne('playlist', doc.querySelector('.pane-playlist .pl-canvas'), pl, 0, Math.round(themePx('--pl-ruler-h')));
  const hint = d.hints && d.hints.about ? JSON.stringify(d.hints.about(doc.querySelector('.pane-playlist .pl-zoom'))) : '';
  check('item 75: the zoom fader\'s hint says the wheel over the ruler zooms too', /wheel over the ruler/.test(hint), hint.slice(0, 200));
  for (const x of d.windows.list()) if (x.shown) d.windows.hide(x.id);
}

/**
 * Batch 5b, item 24 A: the sustain pedal on the PC key (data/keymap.json piano.sustain, the key left
 * of 1). Real key presses on the page: with the pedal down a key let go keeps sounding (no noteOff
 * leaves the input layer) until the pedal comes up; a key played again while held is ended first.
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @returns {Promise<void>}
 */
async function checkSustain(win, d) {
  const key = (/** @type {string} */ type, /** @type {string} */ code) => win.dispatchEvent(new win.KeyboardEvent(type, { code, key: code === 'Backquote' ? '`' : code.slice(-1).toLowerCase(), bubbles: true, cancelable: true }));
  const names = (/** @type {number} */ n) => d.lastActions(n).map((/** @type {any} */ a) => a.type + (a.type === 'sustain' ? ':' + a.down : ''));
  key('keydown', 'Backquote');
  await sleep(30);
  key('keydown', 'KeyX');
  await sleep(30);
  key('keyup', 'KeyX');
  await sleep(60);
  const held = names(2);
  key('keyup', 'Backquote');
  await sleep(60);
  const after = names(2);
  check('batch 5b (24 A): with the sustain key (the key left of 1) down, a key let go keeps sounding; the noteOff comes when the pedal comes up',
    held.join() === 'sustain:true,noteOn' && after.join() === 'noteOff,sustain:false', JSON.stringify({ held, after }));
}

/**
 * Item 149: on a drum track the PC keys hit the 16 pads: the Z row and the Q row both start on pad 1
 * and run over all 16 in order (black keys too); the 17th key of a row comes round to pad 1; an
 * octave change does not move them.
 * @param {any} win
 * @param {any} d
 * @returns {Promise<void>}
 */
async function checkPadKeys(win, d) {
  const firstKit = () => d.song().trackOrder.find((/** @type {string} */ t) => d.song().tracks[t].kind === 'drums');
  if (!firstKit()) { d.act('trackAdd', { kind: 'drums' }); await sleep(100); }
  const tid = firstKit();
  const was = d.ui().selectedTrack;
  d.act('trackSelect', { id: tid });
  await sleep(60);
  const key = (/** @type {string} */ type, /** @type {string} */ code) => win.dispatchEvent(new win.KeyboardEvent(type, { code, key: code.slice(-1).toLowerCase(), bubbles: true, cancelable: true }));
  /** @param {string} code @returns {Promise<number>} the pad it lit (1..16), or -1 */
  const hit = async (code) => {
    const ui = d.ui();
    ui.padFlash[tid] = {};
    key('keydown', code);
    await sleep(15);
    const lit = Object.keys(ui.padFlash[tid] || {}).map(Number);
    key('keyup', code);
    await sleep(15);
    return lit.length === 1 ? lit[0] + 1 : -1;
  };
  const zRow = ['KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV', 'KeyG', 'KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM', 'Comma', 'KeyL', 'Period', 'Semicolon', 'Slash'];
  const qRow = ['KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU', 'KeyI', 'Digit9', 'KeyO', 'Digit0', 'KeyP'];
  /** @type {number[]} */
  const z = [];
  for (const c of zRow) z.push(await hit(c));
  /** @type {number[]} */
  const q = [];
  for (const c of qRow) q.push(await hit(c));
  key('keydown', 'Equal');
  key('keyup', 'Equal');
  await sleep(30);
  const zUp = await hit('KeyZ');
  const qUp = await hit('KeyQ');
  key('keydown', 'Minus');
  key('keyup', 'Minus');
  await sleep(30);
  const want = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 1].join();
  check('item 149: on a drum track the Z row and the Q row both start on pad 1 and reach all 16 pads (the 17th key comes round to pad 1); an octave up does not move them',
    d.defs().drums.pads.length === 16 && z.join() === want && q.join() === want && zUp === 1 && qUp === 1, JSON.stringify({ z, q, zUp, qUp }));
  if (was) d.act('trackSelect', { id: was });
  await sleep(30);
}

/**
 * Items 128, 129: the middle of the playlist ruler's loop lane, in px from the ruler's top (the same
 * bands as view/playlistPane.js rulerBands(): the flags' band on top, the loop lane, the bar numbers).
 * @param {any} win
 * @param {number} rulerH
 * @returns {number}
 */
function loopLaneY(win, rulerH) {
  const raw = win.getComputedStyle(win.document.documentElement).getPropertyValue('--pl-flag-band-h').trim();
  const flag = Math.min(Math.round(parseFloat(raw) || 17), Math.round(rulerH * 0.4));
  const loopY = flag + Math.round((rulerH - flag) / 2);
  return (flag + loopY) / 2;
}

/**
 * Batch 2, with real pointer events:
 *   - item 79: on the playlist's ruler the loop region's ends are grabbed (cursor, bright bar) and
 *     dragged (snapped), its inside drags the whole region, a drag outside it draws a new one, a plain
 *     click still sets the play start, the wheel over it still zooms; none of it is a song change;
 *   - item 23 E: the Loop switch in the top bar turns the loop on and off (lit; the playlist's too);
 *   - item 22 H: Follow (on from the start) turns the playlist's and the piano roll's page while
 *     playing; a hand scroll away makes it wait; Follow off and on again brings it back.
 * @param {any} win
 * @param {any} d
 * @returns {Promise<void>}
 */
async function checkBatch2(win, d) {
  const doc = win.document;
  const ui = () => d.ui();
  const sess = () => d.sessionStore.session;
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  if (sess().playing) d.act('stop');
  await until(() => !d.meter().playing, 3000);
  d.act('newSong');
  await sleep(600);
  d.windows.layout('default');
  d.windows.show('playlist');
  d.windows.front('playlist');
  await shown(d);
  await sleep(300);
  const canvas = /** @type {HTMLElement|null} */ (doc.querySelector('.pane-playlist .pl-canvas'));
  if (!canvas) { check('batch 2: the playlist on show', false, 'no canvas'); return; }
  const root = doc.getElementById('game');
  const pl = ui().playlist;
  // Beat snap (4 steps), 6 px a step, from the song's start; a loop over bars 2 and 3, on (item 109:
  // the region is only there to grab while the loop is on).
  pl.snap = 'beat';
  pl.zoomX = 6;
  pl.scrollX = 0;
  d.act('viewChange', { view: 'playlist', dx: 0, dy: 0, zoom: 1, anchor: 0 });
  d.sessionStore.request({ op: 'loopSet', on: true, startStep: 16, endStep: 48 });
  await shown(d);
  const r = canvas.getBoundingClientRect();
  const rulerH = (doc.querySelector('.pane-playlist .pl-corner').getBoundingClientRect().bottom - doc.querySelector('.pane-playlist .pl-canvas').getBoundingClientRect().top); // the ruler's own height: the corner also holds the scroll strip above it (item 106), the canvas starts under the strip
  // Items 128, 129: the loop is grabbed in the ruler's middle band (the loop lane, under the markers'
  // flags); the band of bar numbers at its foot only moves the play start.
  const y = r.top + loopLaneY(win, rulerH);
  const xAt = (/** @type {number} */ step) => r.left + (step - ui().playlist.scrollX) * ui().playlist.zoomX;
  const loop = () => { const l = sess().loop; return { on: l.on, a: l.startStep, b: l.endStep }; };
  const hash0 = d.hash();
  const undo0 = d.store.canUndo();
  /** @param {number} x @returns {Promise<void>} */
  const hover = async (x) => {
    canvas.dispatchEvent(new win.PointerEvent('pointermove', { clientX: x, clientY: y, button: 0, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true }));
    await shown(d);
    await sleep(60);
  };

  // ---- item 79: the ends
  await hover(xAt(16) + 2);
  const grip = /** @type {HTMLElement|null} */ (doc.querySelector('.pane-playlist .pl-loop-grip'));
  check('item 79: over the loop region\'s left end the pointer grabs it (a resize cursor, the bright bar on it)',
    !!pl.hover && pl.hover.part === 'loopStart' && canvas.style.cursor === 'ew-resize' && !!grip && !grip.hidden,
    JSON.stringify({ hover: pl.hover, cursor: canvas.style.cursor, grip: grip && !grip.hidden }));
  await hover(xAt(30));
  check('item 79: inside the loop region the pointer can move it (a hand cursor), the bar goes', !!pl.hover && pl.hover.part === 'loop' && canvas.style.cursor === 'grab' && !!grip && grip.hidden,
    JSON.stringify({ hover: pl.hover, cursor: canvas.style.cursor }));
  await dragAt(win, canvas, xAt(16) + 2, y, xAt(8) + 3, y);
  await shown(d);
  check('item 79: dragging the left end moves only it, to the nearest beat (the loop stays on)', JSON.stringify(loop()) === JSON.stringify({ on: true, a: 8, b: 48 }), JSON.stringify(loop()));
  await dragAt(win, canvas, xAt(48) - 2, y, xAt(64) - 4, y);
  await shown(d);
  check('item 79: dragging the right end moves only it (snapped)', JSON.stringify(loop()) === JSON.stringify({ on: true, a: 8, b: 64 }), JSON.stringify(loop()));
  await dragAt(win, canvas, xAt(64) - 2, y, xAt(2), y);
  await shown(d);
  check('item 79: the right end dragged past the left one stops a beat after it', JSON.stringify(loop()) === JSON.stringify({ on: true, a: 8, b: 12 }), JSON.stringify(loop()));
  d.sessionStore.request({ op: 'loopSet', on: true, startStep: 8, endStep: 64 });
  await shown(d);
  // ---- the inside
  await dragAt(win, canvas, xAt(30), y, xAt(46) + 1, y);
  await shown(d);
  check('item 79: dragging inside the loop region moves all of it, its length kept (snapped)', JSON.stringify(loop()) === JSON.stringify({ on: true, a: 24, b: 80 }), JSON.stringify(loop()));
  // ---- a new one outside
  await dragAt(win, canvas, xAt(90) + 1, y, xAt(110) + 1, y);
  await shown(d);
  check('item 79: a drag on the ruler outside the region draws a new one (beat to beat)', JSON.stringify(loop()) === JSON.stringify({ on: true, a: 88, b: 112 }), JSON.stringify(loop()));
  // ---- a plain click, inside it and on an end: the play start, the region stays
  const before = JSON.stringify(loop());
  tap(win, canvas, xAt(97) + 1, y);
  await shown(d);
  const seekIn = sess().fromStep;
  tap(win, canvas, xAt(112) - 1, y);
  await shown(d);
  check('item 79: a plain click inside the region or on its end still sets where the song plays from (snapped), the region stays',
    seekIn === 96 && sess().fromStep === 108 && JSON.stringify(loop()) === before, JSON.stringify({ seekIn, seekEnd: sess().fromStep, loop: loop() }));
  // ---- the wheel over the region still zooms (item 75)
  const z0 = ui().playlist.zoomX;
  canvas.dispatchEvent(new win.WheelEvent('wheel', { deltaY: -120, deltaX: 0, deltaMode: 0, clientX: xAt(100), clientY: y, bubbles: true, cancelable: true }));
  await shown(d);
  await sleep(80);
  check('item 79: the wheel over the loop region still zooms in time', ui().playlist.zoomX > z0 * 1.05, JSON.stringify({ z0, z1: ui().playlist.zoomX }));
  check('item 79: none of it changed the song or made an undo step (the loop is the room\'s, like Play)', d.hash() === hash0 && d.store.canUndo() === undo0);
  root.dispatchEvent(new win.PointerEvent('pointermove', { clientX: r.left + 5, clientY: r.bottom - 5, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true }));

  // ---- item 23 E: the Loop switch in the top bar
  const topLoop = doc.querySelector('.topbar .loop-btn');
  const plLoop = [...doc.querySelectorAll('.pane-playlist .pl-head-btn')].find((b) => b.textContent === 'Loop');
  if (topLoop) press(win, topLoop);
  await shown(d);
  const offNow = !sess().loop.on && !!topLoop && !topLoop.classList.contains('is-lit') && !!plLoop && !plLoop.classList.contains('is-on');
  if (topLoop) press(win, topLoop);
  await shown(d);
  check('item 23 E: the Loop switch in the top bar turns the loop off and on again, lit while on (the playlist\'s Loop shows the same)',
    offNow && sess().loop.on && topLoop.classList.contains('is-lit') && !!plLoop && plLoop.classList.contains('is-on') && topLoop.getAttribute('aria-pressed') === 'true',
    JSON.stringify({ offNow, on: sess().loop.on, top: topLoop && topLoop.className }));
  const hint = d.hints && d.hints.about && topLoop ? JSON.stringify(d.hints.about(topLoop)) : '';
  check('item 23 E: its hint says what it does (data/hints.json)', /loop region/.test(hint), hint.slice(0, 200));

  // ---- item 22 H: Follow on the playlist
  const followBtn = [...doc.querySelectorAll('.pane-playlist .pl-head-btn')].find((b) => b.textContent === 'Follow');
  check('item 22 H: the playlist has a Follow switch, on from the start', !!followBtn && followBtn.classList.contains('is-on') && ui().follow === true,
    JSON.stringify({ btn: !!followBtn, follow: ui().follow }));
  const bpm0 = d.song().bpm;
  d.store.request({ op: 'songSet', key: 'bpm', value: 240 });
  // About 3 bars on view (a page starts on a bar from 2 bars on view).
  pl.zoomX = r.width / 48;
  pl.scrollX = 0;
  d.act('viewChange', { view: 'playlist', dx: 0, dy: 0, zoom: 1, anchor: 0 });
  d.sessionStore.request({ op: 'loopSet', on: true, startStep: 0, endStep: 96 });
  d.sessionStore.request({ op: 'seek', step: 0 });
  await shown(d);
  const visible = () => r.width / ui().playlist.zoomX;
  d.act('tabSelect', { group: 'playMode', id: 'song' });
  d.act('playToggle');
  const paged = await until(() => { const m = d.meter(); return m.playing && ui().playlist.scrollX >= 16 && ui().playlist.scrollX % 16 === 0; }, 8000);
  const m1 = d.meter();
  check('item 22 H: playing the song, the playlist turns its page when the marker runs off it (the page starts on a bar, the marker on view)',
    paged && m1.step >= ui().playlist.scrollX - 1 && m1.step < ui().playlist.scrollX + visible() + 2,
    JSON.stringify({ paged, step: m1.step, scrollX: ui().playlist.scrollX, visible: visible() }));
  // A hand scrolls far away: the view stays where the hand put it.
  d.act('viewChange', { view: 'playlist', dx: 400, dy: 0, zoom: 1, anchor: 0 });
  const away = ui().playlist.scrollX;
  await sleep(1500);
  check('item 22 H: after a hand scrolled the playlist away from the marker, it stays there (following waits)', ui().playlist.scrollX === away && ui().followHeld.playlist,
    JSON.stringify({ away, now: ui().playlist.scrollX }));
  if (followBtn) press(win, followBtn);
  await shown(d);
  const offState = ui().follow === false && !!followBtn && !followBtn.classList.contains('is-on');
  if (followBtn) press(win, followBtn);
  const back = await until(() => ui().playlist.scrollX < 96, 4000);
  check('item 22 H: Follow off (unlit), then on again: the playlist goes back to the marker', offState && ui().follow === true && back, JSON.stringify({ offState, scrollX: ui().playlist.scrollX }));
  d.act('stop');
  await until(() => !d.meter().playing, 3000);

  // ---- item 22 H: the piano roll, Pattern mode, a 4-bar pattern zoomed far in
  const song = d.song();
  const synth = song.trackOrder.find((/** @type {string} */ t) => song.tracks[t].kind === 'synth');
  d.act('trackSelect', { id: synth });
  d.store.request({ op: 'patternSet', patternId: ui().patternId, key: 'lengthSteps', value: 64 });
  d.windows.show('pianoroll');
  d.windows.front('pianoroll');
  await shown(d);
  await sleep(300);
  const rollFollow = [...doc.querySelectorAll('.pane-pianoroll .roll-head-btn')].find((b) => b.textContent === 'Follow');
  const rv = ui().roll;
  rv.zoomX = 96;
  rv.scrollX = 0;
  d.act('viewChange', { view: 'roll', dx: 0, dy: 0, zoom: 1, anchor: 0 });
  await shown(d);
  d.act('tabSelect', { group: 'playMode', id: 'pattern' });
  d.act('playToggle');
  const rollPaged = await until(() => d.meter().playing && ui().roll.scrollX >= 1, 8000);
  check('item 22 H: the piano roll has the same Follow switch (lit) and turns its page as the pattern plays',
    !!rollFollow && rollFollow.classList.contains('is-on') && rollPaged, JSON.stringify({ btn: !!rollFollow, scrollX: ui().roll.scrollX }));
  d.act('stop');
  await until(() => !d.meter().playing, 3000);
  check('batch 2: the speakers stay silent (muted)', d.outputPeakNow() === 0, String(d.outputPeakNow()));
  d.store.request({ op: 'songSet', key: 'bpm', value: bpm0 });
  d.sessionStore.request({ op: 'loopSet', on: false, startStep: 0, endStep: 64 });
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
}

/**
 * Item 83: every instrument's line in the sequencer starts its name with the symbol of its kind (a
 * wave for a synth, a pad for a drum kit, a wave between marks for a sampler), left of the name; the
 * name still reads in a 900 x 560 window with Compact on and off. The Browser's instrument captions
 * and the bars of the Instruments bar carry the same symbols.
 * @param {any} win
 * @param {any} d
 * @returns {Promise<void>}
 */
async function checkItem83(win, d) {
  const doc = win.document;
  const frame = /** @type {HTMLElement} */ (win.frameElement);
  const size0 = [frame.style.width, frame.style.height];
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  d.act('newSong');
  await sleep(600);
  d.act('trackAdd', { kind: 'sampler' });
  await sleep(300);
  if (!d.ui().browserOpen) d.act('paneToggle', { id: 'browser' });
  const compact0 = d.ui().compact;
  for (const [w, h] of [[1400, 800], [900, 560]]) {
    frame.style.width = w + 'px';
    frame.style.height = h + 'px';
    await sleep(400);
    d.windows.layout('default');
    d.windows.show('sequencer');
    d.windows.front('sequencer');
    await shown(d);
    for (const on of [true, false]) {
      if (d.ui().compact !== on) d.act('compactToggle');
      await shown(d);
      await sleep(150);
      const song = d.song();
      const lines = song.trackOrder.map((/** @type {string} */ id) => {
        const btn = doc.querySelector('.pane-sequencer .seq-track-name[data-id="' + id + '"]');
        const icon = btn ? btn.querySelector('.kind-icon') : null;
        const text = btn ? btn.querySelector('.seq-track-name-text') : null;
        const ir = icon ? icon.getBoundingClientRect() : null;
        const tr = text ? text.getBoundingClientRect() : null;
        return {
          kind: song.tracks[id].kind, ok: !!icon && icon.classList.contains('kind-' + song.tracks[id].kind),
          left: !!ir && !!tr && ir.right <= tr.left + 0.5, size: ir ? Math.round(ir.width) : 0,
          // The name keeps room for a few letters, and the symbol stays on its line.
          room: tr ? Math.round(tr.width) : 0, inLine: !!ir && !!tr && ir.top < tr.bottom && ir.bottom > tr.top,
        };
      });
      const kinds = new Set(lines.map((l) => l.kind));
      check('item 83: at ' + w + ' x ' + h + ' with Compact ' + (on ? 'on' : 'off') + ', every instrument\'s line shows the symbol of its kind just left of its name (synth, drums, sampler), readable',
        kinds.size === 3 && lines.every((l) => l.ok && l.left && l.inLine && l.size >= 11 && l.room >= 40), JSON.stringify(lines));
    }
  }
  if (d.ui().compact !== compact0) d.act('compactToggle');
  frame.style.width = size0[0];
  frame.style.height = size0[1];
  await sleep(400);
  d.windows.layout('default');
  await shown(d);
  const caps = [...doc.querySelectorAll('.browser-pane .browser-caption')].filter((c) => c.querySelector('.kind-icon'));
  const capKinds = caps.map((c) => (c.querySelector('.kind-icon').getAttribute('class') || '').replace(/.*kind-(synth|drums|sampler).*/, '$1')).join(',');
  check('item 83: the Browser\'s Synth sounds, Sampler presets and Drum kits captions (item 151 order) start with the same symbols', capKinds === 'synth,sampler,drums', capKinds);
  const bars = [...doc.querySelectorAll('.tray-bar')];
  const song = d.song();
  const barsOk = bars.length > 0 && bars.every((b) => { const id = /** @type {HTMLElement} */ (b).dataset.id || ''; const i = b.querySelector('.kind-icon'); return !!song.tracks[id] && !!i && i.classList.contains('kind-' + song.tracks[id].kind) && b.firstElementChild === i; });
  check('item 83: each bar of the Instruments bar starts with the symbol of its instrument\'s kind', barsOk, String(bars.length) + ' bars');
  if (d.ui().browserOpen) d.act('paneToggle', { id: 'browser' });
}

/**
 * Item 80: the Clone button right after "+" by the top bar's pattern picker: a real click makes a copy
 * of the picked pattern with every instrument's notes, right after it, and picks it; one undo step
 * takes it back; Ctrl+Shift+C does the same; its hint is the one Jon approved.
 * @param {any} win
 * @param {any} d
 * @returns {Promise<void>}
 */
async function checkItem80(win, d) {
  const doc = win.document;
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  d.act('newSong');
  await sleep(600);
  const song = () => d.song();
  const drums = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'drums');
  const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
  let g = 0;
  for (const s of [0, 8]) d.act('stepSet', { trackId: drums, pitch: 36, tick: s * 24, grid: 24, on: true, phase: 'start', gesture: 'pc80-' + (++g) });
  d.act('trackSelect', { id: synth });
  d.act('rollAdd', { pitch: 64, start: 48, gesture: 'pc80-' + (++g) });
  await shown(d);
  const p1 = d.ui().patternId;
  const notes = (/** @type {string} */ pid) => JSON.stringify(Object.keys(song().patterns[pid].parts).sort().map((t) => Object.values(song().patterns[pid].parts[t].notes).map((/** @type {any} */ n) => [n.pitch, n.start]).sort()));
  const hash0 = d.hash();
  const btn = doc.querySelector('.topbar .pat-picker-clone');
  const add = doc.querySelector('.topbar .pat-picker-add:not(.pat-picker-clone)');
  check('item 80: the Clone button sits right after "+" by the pattern picker', !!btn && !!add && add.nextElementSibling === btn
    && btn.getBoundingClientRect().left >= add.getBoundingClientRect().right, btn ? btn.className : 'none');
  if (btn) press(win, btn);
  await shown(d);
  const order = song().patternOrder;
  const p2 = d.ui().patternId;
  check('item 80: a click on Clone makes a copy of the picked pattern with every instrument\'s notes, right after it, and picks the copy',
    order.length === 2 && order[0] === p1 && order[1] === p2 && p2 !== p1 && notes(p2) === notes(p1) && notes(p1) !== '[]', JSON.stringify({ order, p2, n1: notes(p1), n2: p2 && song().patterns[p2] ? notes(p2) : '' }));
  d.act('undo');
  await shown(d);
  check('item 80: one Undo takes the clone back', d.hash() === hash0 && song().patternOrder.length === 1);
  d.act('trackSelect', { id: synth });
  win.dispatchEvent(new win.KeyboardEvent('keydown', { code: 'KeyC', key: 'C', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  win.dispatchEvent(new win.KeyboardEvent('keyup', { code: 'KeyC', key: 'C', ctrlKey: true, shiftKey: true, bubbles: true }));
  await shown(d);
  check('item 80: Ctrl+Shift+C clones the picked pattern too', song().patternOrder.length === 2 && d.ui().patternId === song().patternOrder[1], JSON.stringify(song().patternOrder));
  const hint = d.hints && d.hints.about && btn ? JSON.stringify(d.hints.about(btn)) : '';
  check('item 80: its hint says "Clone this pattern: a copy with every instrument\'s notes"', hint.includes('Clone this pattern: a copy with every instrument\'s notes'), hint.slice(0, 200));
  d.act('undo');
  await shown(d);
}

/**
 * Item 78: Random and A/B send only the knobs they change (no whole-patch edit, so a friend's turn of
 * another knob at the same moment stays), still as one change and one undo step.
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @returns {Promise<void>}
 */
async function checkItem78(win, d) {
  const song = () => d.song();
  d.act('cancel');
  if (d.sessionStore.session.playing) d.act('playToggle');
  d.act('newSong');
  await sleep(600);
  const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
  d.act('trackSelect', { id: synth });
  await shown(d);
  /** @type {any[]} */
  const sent = [];
  const off = d.store.subscribe((/** @type {any} */ e, /** @type {any} */ m) => { if (e && m && m.local && !m.undo) sent.push(e); });
  const before = d.hash();
  const params0 = JSON.stringify(song().tracks[synth].params);
  d.act('patchRandom');
  await shown(d);
  const one = sent.length === 1 ? sent[0] : null;
  const parts = one ? (one.op === 'batch' ? one.edits : [one]) : [];
  const changed = Object.keys(song().tracks[synth].params).filter((k) => JSON.stringify(song().tracks[synth].params[k]) !== JSON.stringify(JSON.parse(params0)[k]));
  check('item 78: Random sends one change made of single knob edits (no whole-patch edit), one per knob it moved, and its name (format 12)',
    !!one && parts.length > 0 && parts.filter((/** @type {any} */ x) => x.op === 'paramSet').length === changed.length && parts.every((/** @type {any} */ x) => x.op === 'paramSet' || (x.op === 'trackSet' && x.key === 'preset')),
    JSON.stringify({ count: sent.length, op: one && one.op, parts: parts.length, changed: changed.length }));
  d.act('undo');
  await shown(d);
  check('item 78: one undo takes the whole Random back', d.hash() === before);
  // A/B: the first press keeps this sound as A and starts B from it; a knob turned on B; back to A.
  sent.length = 0;
  d.act('patchAB');
  await shown(d);
  const p = song().tracks[synth].params;
  const key = Object.keys(p).find((k) => typeof p[k] === 'number' && k.indexOf('cutoff') >= 0) || Object.keys(p).find((k) => typeof p[k] === 'number');
  const was = p[key];
  ok(d.store.request({ op: 'paramSet', trackId: synth, param: key, value: was === 0 ? 0.5 : was / 2 }), 'turn');
  sent.length = 0;
  d.act('patchAB');
  await shown(d);
  const abParts = sent.length === 1 ? (sent[0].op === 'batch' ? sent[0].edits : [sent[0]]) : [];
  check('item 78: A/B back to A sends only the knob that differs (and the sound\'s name, which is in the song since format 12)',
    abParts.filter((/** @type {any} */ x) => x.op === 'paramSet').length === 1 && abParts.some((/** @type {any} */ x) => x.op === 'paramSet' && x.param === key) &&
    abParts.every((/** @type {any} */ x) => x.op === 'paramSet' || (x.op === 'trackSet' && x.key === 'preset')) && song().tracks[synth].params[key] === was,
    JSON.stringify(sent).slice(0, 300));
  off();
}

/**
 * Batch 5a, with real pointer events on the synth window:
 *   - item 28 H: the LFO editor's drawing strip: the Step tool draws stairs across the grid's steps
 *     in one drag (one undo step, cells the pointer jumped over filled in), Ramp up and Ramp down draw
 *     one ramp per step, the Steps box changes the grid, the Point tool with Snap puts a new point on
 *     a grid line, Clear / Flip / Invert / Mirror are one undo step each; the drawn velocity curve's
 *     page has the same strip and its tools change the curve, not the LFO;
 *   - item 28 I: the On switch of a route row turns the route off and on (its depth kept), as one song
 *     edit that is sent and undone; the control menu's switch does the same.
 * @param {any} win    the game's window
 * @param {any} d      its GAME.debug
 * @returns {Promise<void>}
 */
async function checkBatch5a(win, d) {
  const doc = win.document;
  const song = () => d.song();
  d.act('cancel');
  if (d.sessionStore.session.playing) d.act('playToggle');
  d.act('newSong');
  await sleep(600);
  const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
  if (!synth) { check('batch 5a: a synth to draw on', false, 'none in the song'); return; }
  d.act('trackSelect', { id: synth });
  d.windows.instrument(synth);
  d.act('synthMax');
  await shown(d);
  await sleep(300);
  const su = () => d.ui().synthUi;
  const t = () => song().tracks[synth];
  /** @param {string} sel @returns {any} the first one that shows */
  const shownEl = (sel) => [...doc.querySelectorAll(sel)].find((e) => /** @type {any} */ (e).getClientRects().length > 0) || null;
  /** Opens a page of the LFO zone (a folded band opens the zone over the page). @param {number} id */
  const lfoPage = async (id) => {
    d.act('bandTab', { zone: 'lfo', id: String(id) });
    await shown(d);
    if (!shownEl('.mz-lfo .lfo-page:not([hidden]) .lfo-editor canvas')) { d.act('bandTab', { zone: 'lfo', id: String(id), fold: '1' }); await shown(d); }
    await sleep(150);
    return shownEl('.mz-lfo .lfo-page:not([hidden])');
  };
  const page = await lfoPage(0);
  const canvas = page ? page.querySelector('.lfo-editor canvas') : null;
  if (!page || !canvas) { check('batch 5a: the LFO page and its editor show', false, String(!!page)); return; }
  /** Screen px of a spot of the editor's drawing (u across, v up), as the editor lays it out. */
  const at = (/** @type {Element} */ cv, /** @type {number} */ u, /** @type {number} */ v) => {
    const r = cv.getBoundingClientRect();
    const k = r.width / (/** @type {any} */ (cv).offsetWidth || r.width);
    const pad = 9 * k;
    return { x: r.left + pad + u * (r.width - pad * 2), y: r.top + pad + (1 - v) * (r.height - pad * 2) };
  };
  /** A press and drag on the editor, from (u0, v0) to (u1, v1). */
  const draw = async (/** @type {Element} */ cv, /** @type {number} */ u0, /** @type {number} */ v0, /** @type {number} */ u1, /** @type {number} */ v1) => {
    const a = at(cv, u0, v0);
    const b = at(cv, u1, v1);
    await dragAt(win, cv, a.x, a.y, b.x, b.y);
    await shown(d);
  };
  /** Two quick presses at one spot of the editor (a double-click). */
  const doubleAt = async (/** @type {Element} */ cv, /** @type {number} */ u, /** @type {number} */ v) => {
    const p = at(cv, u, v);
    const root = doc.getElementById('game');
    const ev = (/** @type {string} */ type, /** @type {number} */ buttons) => new win.PointerEvent(type, { clientX: p.x, clientY: p.y, button: 0, buttons, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true });
    for (let i = 0; i < 2; i++) {
      cv.dispatchEvent(ev('pointerdown', 1));
      root.dispatchEvent(ev('pointerup', 0));
      await sleep(60);
    }
    await shown(d);
  };
  const lfo = () => t().lfos[0];
  /** The LFO's height at x (the shape's own maths: equal x = a jump). */
  const yAt = (/** @type {any} */ shape, /** @type {number} */ x) => {
    const pts = shape.points;
    if (x <= pts[0].x) return pts[0].y;
    for (let i = 0; i < pts.length - 1; i++) if (x <= pts[i + 1].x) { const s = pts[i + 1].x - pts[i].x; const f = s > 0 ? (x - pts[i].x) / s : 1; return pts[i].y + (pts[i + 1].y - pts[i].y) * f; }
    return pts[pts.length - 1].y;
  };
  /** @type {any[]} */
  const sent = [];
  const off = d.store.subscribe((/** @type {any} */ e, /** @type {any} */ m) => { if (e && m && m.local && !m.undo) sent.push(e); });

  // ---- tools: Step draws stairs across the grid in one drag
  const tool = (/** @type {string} */ name) => page.querySelector('.shape-tool[data-tool="' + name + '"]');
  press(win, tool('step'));
  await shown(d);
  check('batch 5a (28 H): a press on the Step tool picks it (lit, and the editor draws whole steps)',
    su().shapeTool === 'step' && tool('step').classList.contains('is-on') && !tool('point').classList.contains('is-on') && page.querySelector('.lfo-editor').classList.contains('is-paint'),
    JSON.stringify({ tool: su().shapeTool }));
  const gridText = () => { const el = page.querySelector('.shape-steps .choice-name-text'); return el ? el.textContent.trim() : ''; };
  const steps0 = gridText();
  // The Steps box is a compact list (no arrows on show, view/synth/synth.css .choice-compact): a
  // press opens it, a press on an entry picks it, as a real hand does.
  /** @param {string} n */
  const pickSteps = async (n) => {
    const name = [...page.querySelectorAll('.shape-steps .choice-name')].find((e) => e.getClientRects().length > 0);
    if (name) press(win, name);
    await shown(d);
    const entry = [...doc.querySelectorAll('.choice.is-open .choice-list button')].find((e) => e.getClientRects().length > 0 && ((e.querySelector('.choice-item-text') || e).textContent || '').trim() === n);
    if (entry) press(win, entry);
    await shown(d);
  };
  await pickSteps('12');
  const steps1 = gridText();
  await pickSteps('8');
  check('batch 5a (28 H): the Steps box shows the grid\'s step count (8 to start) and its list changes it (12, then 8 again)',
    steps0 === '8' && steps1 === '12' && gridText() === '8' && su().shapeGrid.l0 === 8, JSON.stringify({ steps0, steps1, now: gridText(), grid: su().shapeGrid }));
  const hash0 = d.hash();
  sent.length = 0;
  await draw(canvas, 0.03, 0.1, 0.97, 0.9);
  const stairs = lfo();
  const mids = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => yAt(stairs, (c + 0.5) / 8));
  const flat = [0, 1, 2, 3, 4, 5, 6, 7].every((c) => Math.abs(yAt(stairs, c / 8 + 0.01) - yAt(stairs, (c + 1) / 8 - 0.01)) < 1e-9);
  const rising = mids.every((y, i) => i === 0 || y > mids[i - 1] + 0.02);
  check('batch 5a (28 H): one drag of the Step tool from low left to high right draws 8 level steps, each higher than the last (the cells the pointer jumped over filled in)',
    flat && rising && mids[0] < 0.25 && mids[7] > 0.75 && stairs.points.length === 16, JSON.stringify({ n: stairs.points.length, mids: mids.map((y) => y.toFixed(2)) }));
  check('batch 5a (28 H): the drag is one lfoSet edit per move, all of one gesture (one undo step)', sent.length > 0 && sent.every((e) => e.op === 'lfoSet'), JSON.stringify(sent.map((e) => e.op)));
  d.act('undo');
  await shown(d);
  check('batch 5a (28 H): one Undo takes the whole stair drag back', d.hash() === hash0);
  d.act('redo');
  await shown(d);

  // ---- Ramp up and Ramp down: one ramp per grid step
  press(win, tool('rampUp'));
  await shown(d);
  await draw(canvas, 2.5 / 8, 0.6, 2.5 / 8, 0.6);
  const up = lfo();
  press(win, tool('rampDown'));
  await shown(d);
  await draw(canvas, 5.5 / 8, 0.7, 5.5 / 8, 0.7);
  const down = lfo();
  const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 0.03;
  check('batch 5a (28 H): a click with Ramp up makes its step rise from the bottom to the pointer\'s height; Ramp down falls from it to the bottom; the steps beside stay',
    near(yAt(up, 2 / 8 + 0.001), 0) && near(yAt(up, 3 / 8 - 0.001), 0.6) && near(yAt(down, 5 / 8 + 0.001), 0.7) && near(yAt(down, 6 / 8 - 0.001), 0) &&
    Math.abs(yAt(down, 1.5 / 8) - yAt(stairs, 1.5 / 8)) < 1e-9 && Math.abs(yAt(down, 4.5 / 8) - yAt(stairs, 4.5 / 8)) < 1e-9,
    JSON.stringify({ up: [yAt(up, 0.251), yAt(up, 0.374)], down: [yAt(down, 0.626), yAt(down, 0.749)] }));

  // ---- the Point tool with Snap: a new point lands on a grid line
  press(win, tool('point'));
  const snapBtn = page.querySelector('.shape-snap');
  press(win, snapBtn);
  // A plain level line, so no point stands on the grid line yet.
  d.store.request({ op: 'lfoSet', trackId: synth, index: 0, shape: { points: [{ x: 0, y: 0.2, curve: 0 }, { x: 1, y: 0.2, curve: 0 }] } });
  await shown(d);
  const before = lfo().points.length;
  await doubleAt(canvas, 0.355, 0.8);
  const added = lfo().points.filter((/** @type {any} */ p) => Math.abs(p.x - 3 / 8) < 1e-9);
  check('batch 5a (28 H): with Snap on, a double-click of the Point tool adds a point on the nearest grid line (3/8, not 0.355)',
    su().shapeSnap === true && snapBtn.classList.contains('is-on') && lfo().points.length === before + 1 && added.length >= 1,
    JSON.stringify({ snap: su().shapeSnap, n: [before, lfo().points.length], xs: lfo().points.map((/** @type {any} */ p) => p.x.toFixed(3)).join(' ') }));
  press(win, snapBtn);
  await shown(d);

  // ---- helpers: Flip, Invert, Mirror, Clear, one undo step each
  // Item 134: the helpers are in the LFO's ⋯ menu (opened here when it is not open).
  // The ⋯ button sits in the zone's tools, not in the LFO page itself; the menu shows once drawn.
  const helper = async (/** @type {string} */ what) => {
    const sel = '.band-menu-sheet .shape-do[data-do="' + what + '"]';
    if (!shownEl(sel)) { const more = shownEl('.mz-lfo .pic-more[data-menu="lfo:0"]'); if (more) press(win, more); await shown(d); }
    return shownEl(sel) || doc.querySelector(sel);
  };
  d.store.request({ op: 'lfoSet', trackId: synth, index: 0, shape: { points: [{ x: 0, y: 0.1, curve: 0 }, { x: 0.3, y: 0.9, curve: 0 }, { x: 0.3, y: 0.5, curve: 0 }, { x: 0.7, y: 0.4, curve: 0 }, { x: 1, y: 0.6, curve: 0 }] } });
  await shown(d);
  const s0 = JSON.parse(JSON.stringify(lfo()));
  press(win, await helper('invert'));
  await shown(d);
  const inv = lfo();
  check('batch 5a (28 H): Invert turns the shape upside down (each height h becomes 1 - h)',
    inv.points.length === s0.points.length && inv.points.every((/** @type {any} */ p, /** @type {number} */ i) => p.x === s0.points[i].x && Math.abs(p.y - (1 - s0.points[i].y)) < 1e-12));
  press(win, await helper('flip'));
  await shown(d);
  const fl = lfo();
  check('batch 5a (28 H): Flip turns it back to front (the height at x is the old one at 1 - x)',
    [0.1, 0.33, 0.6, 0.9].every((x) => Math.abs(yAt(fl, x) - yAt(inv, 1 - x)) < 1e-9), [0.1, 0.33, 0.6, 0.9].map((x) => yAt(fl, x).toFixed(3) + '/' + yAt(inv, 1 - x).toFixed(3)).join(' '));
  d.act('undo');
  await shown(d);
  d.act('undo');
  await shown(d);
  check('batch 5a (28 H): two Undos take Flip and Invert back, one each', JSON.stringify(lfo()) === JSON.stringify(s0));
  d.store.request({ op: 'lfoSet', trackId: synth, index: 0, shape: { points: [{ x: 0, y: 0, curve: 0 }, { x: 1, y: 1, curve: 0.4 }] } });
  await shown(d);
  press(win, await helper('mirror'));
  await shown(d);
  const mir = lfo();
  check('batch 5a (28 H): Mirror on a rise gives a rise and a fall (the rise squeezed into the first half, back to front in the second)',
    near(yAt(mir, 0), 0) && near(yAt(mir, 0.5), 1) && near(yAt(mir, 1), 0) && near(yAt(mir, 0.25), yAt(mir, 0.75)), mir.points.map((/** @type {any} */ p) => p.x + ':' + p.y).join(' '));
  press(win, await helper('clear'));
  await shown(d);
  check('batch 5a (28 H): Clear leaves a level line at the LFO\'s rest (the middle: it swings both ways)',
    lfo().points.length === 2 && lfo().points.every((/** @type {any} */ p) => p.y === 0.5), JSON.stringify(lfo()));
  const hintStep = d.hints && d.hints.about ? JSON.stringify(d.hints.about(tool('step'))) : '';
  const hintGrid = d.hints && d.hints.about ? JSON.stringify(d.hints.about(page.querySelector('.shape-steps'))) : '';
  check('batch 5a (28 H): the hint bar names the tools and the Steps box', /Step tool/.test(hintStep) && /steps/i.test(hintGrid), hintStep.slice(0, 120) + ' / ' + hintGrid.slice(0, 120));

  // ---- the velocity curve (item 134: in the Velocity / Note zone, its helpers in its ⋯ menu)
  d.act('bandTab', { zone: 'note', id: '0' });
  await shown(d);
  const cmore = doc.querySelector('.mz-note .note-page:not([hidden]) [data-menu="crv:0"]');
  if (cmore) {
    const lfoBefore = JSON.stringify(t().lfos);
    d.store.request({ op: 'curveSet', trackId: synth, index: 0, shape: { points: [{ x: 0, y: 0, curve: 0 }, { x: 0.5, y: 0.2, curve: 0 }, { x: 1, y: 1, curve: 0 }] } });
    await shown(d);
    const c1 = JSON.parse(JSON.stringify(t().curves[0]));
    // The LFO's menu is still open from the helpers above: a hand closes it first (Escape), as a
    // press on the curve's ⋯ would only close that menu.
    if (su().bandMenu) d.act('cancel');
    await shown(d);
    press(win, cmore);
    await shown(d);
    const inv = [...doc.querySelectorAll('.band-menu-sheet .shape-do[data-do="invert"]')].find((e) => /** @type {any} */ (e).getClientRects().length > 0);
    if (inv) press(win, inv);
    await shown(d);
    const c2 = t().curves[0];
    check('batch 5a (28 H) / item 134: the velocity curve\'s ⋯ menu has Straight, Flip, Invert and Mirror (no Clear); Invert turns the curve over; the LFOs stay',
      !!inv && !shownEl('.band-menu-sheet .shape-do[data-do="clear"]') && !!shownEl('.band-menu-sheet .curve-reset') &&
      c2.points.every((/** @type {any} */ p, /** @type {number} */ i) => Math.abs(p.y - (1 - c1.points[i].y)) < 1e-12) && JSON.stringify(t().lfos) === lfoBefore,
      JSON.stringify({ inv: !!inv, c1: c1.points.map((/** @type {any} */ p) => p.y), c2: c2.points.map((/** @type {any} */ p) => p.y) }));
    d.act('cancel');
    await shown(d);
  } else check('batch 5a (28 H) / item 134: the velocity curve shows in the Velocity / Note zone, with its ⋯ menu', false);
  press(win, doc.querySelector('.mz-lfo .shape-tool[data-tool="point"]') || tool('point'));
  await lfoPage(0);

  // ---- 28 I: a route's own On switch
  ok(d.store.request({ op: 'modAdd', trackId: synth, mod: { id: 'b5a-r', source: 'lfo1', target: 'osc1.pos', amount: 0.4 } }), 'route');
  d.act('tabSelect', { group: 'synthPage', id: 'routes' });
  await shown(d);
  let row = shownEl('.mod-row[data-id="b5a-r"]');
  if (!row) {
    const tab = [...doc.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Matrix') && /** @type {any} */ (b).getClientRects().length > 0);
    if (tab) press(win, tab);
    await shown(d);
    row = shownEl('.mod-row[data-id="b5a-r"]');
  }
  const onBtn = row ? row.querySelector('.mod-on') : null;
  if (!row || !onBtn) { check('batch 5a (28 I): the route row and its On switch show', false, String(!!row)); off(); return; }
  const m = () => t().mods.find((/** @type {any} */ x) => x.id === 'b5a-r');
  const hash1 = d.hash();
  sent.length = 0;
  press(win, onBtn);
  await shown(d);
  check('batch 5a (28 I): a press on the route\'s On switch turns it off: one modSet on false is sent, its depth stays 40%, the row dims and the switch goes dark',
    m().on === false && m().amount === 0.4 && sent.length === 1 && sent[0].op === 'modSet' && sent[0].key === 'on' && sent[0].value === false &&
    row.classList.contains('is-route-off') && !onBtn.classList.contains('is-on'),
    JSON.stringify({ mod: m(), sent }));
  const hintOff = d.hints && d.hints.about ? JSON.stringify(d.hints.about(onBtn)) : '';
  check('batch 5a (28 I): the hint bar says the route is off and moves nothing', /moves nothing/.test(hintOff), hintOff.slice(0, 160));
  d.act('undo');
  await shown(d);
  check('batch 5a (28 I): one Undo switches it on again', m().on === true && d.hash() === hash1 && !row.classList.contains('is-route-off'));
  press(win, onBtn);
  await shown(d);
  press(win, onBtn);
  await shown(d);
  check('batch 5a (28 I): pressed twice, it is on again with its depth', m().on === true && m().amount === 0.4 && d.hash() === hash1);
  // The control menu of the target knob has the same switch.
  d.act('controlMenu', { target: { scope: synth, param: 'osc1.pos' }, x: 200, y: 200 });
  await shown(d);
  const menuOn = shownEl('.ctl-route .toggle-power');
  if (menuOn) { press(win, menuOn); await shown(d); }
  check('batch 5a (28 I): the switch in the knob\'s control menu turns the same route off', !!menuOn && m().on === false, String(!!menuOn) + ' ' + JSON.stringify(m()));
  d.act('cancel');
  off();
  for (const x of d.windows.list()) if (x.shown) d.windows.hide(x.id);
  await shown(d);
}

/**
 * Throws when a condition is false.
 * @param {any} cond
 * @param {string} msg
 * @returns {void}
 */
function ok(cond, msg) { if (!cond) throw new Error(msg); }

/**
 * Batch 3 (items 22 L, A, C), with the real pointer and keys. What was kept on this PC before (My
 * sounds, the settings) is put back at the end.
 * @param {any} win
 * @param {any} d
 * @returns {Promise<void>}
 */
/**
 * Batch 4 (item 17 E, song format 14): the light before a playlist lane's name, pressed by hand. It
 * mutes the lane (a song edit, one undo step), goes dark, dims the name and says so in its hint and
 * aria-pressed; the lane's block stays where it is; a second press unmutes; undo and redo work;
 * the name column does not move or change size.
 * @param {any} win
 * @param {any} d
 * @returns {Promise<void>}
 */
async function checkBatch4(win, d) {
  const doc = win.document;
  const song = () => d.song();
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  if (d.sessionStore.session.playing) d.act('playToggle');
  d.act('newSong');
  await sleep(600);
  d.windows.layout('default');
  d.windows.show('playlist');
  d.windows.front('playlist');
  await shown(d);
  await sleep(300);
  const pid = song().patternOrder[0];
  d.store.request({ op: 'placeAdd', placement: { id: 'b4-block', patternId: pid, lane: 2, startStep: 0, lengthSteps: 16 } });
  await shown(d);
  await sleep(200);
  /** @param {number} lane @returns {HTMLElement|null} */
  const light = (lane) => /** @type {HTMLElement|null} */ (doc.querySelector('.pane-playlist .pl-light[data-lane="' + lane + '"]'));
  const l2 = light(2);
  const names = doc.querySelector('.pane-playlist .pl-names');
  if (!l2 || !names) { check('batch 4: a light before every lane name on the playlist', false, 'no light for Track 3'); return; }
  const lights = doc.querySelectorAll('.pane-playlist .pl-light').length;
  const rowsN = doc.querySelectorAll('.pane-playlist .pl-name').length;
  check('batch 4: a light before every lane name on the playlist, lit (nothing muted), with its hint', lights === rowsN && lights > 0 && !l2.classList.contains('is-on') && l2.getAttribute('aria-pressed') === 'false' &&
    l2.dataset.hint === 'pl.laneMute|Track 3' && /** @type {HTMLElement} */ (l2.parentElement).dataset.hint === 'pl.lane|Track 3', lights + ' lights, ' + rowsN + ' rows, hint ' + l2.dataset.hint);
  const box0 = names.getBoundingClientRect();
  const text0 = /** @type {HTMLElement} */ (l2.parentElement).querySelector('.pl-name-text').getBoundingClientRect();
  const hash0 = d.hash();
  press(win, l2);
  await shown(d);
  await sleep(200);
  const m = light(2);
  const row = m ? /** @type {HTMLElement} */ (m.parentElement) : null;
  const box1 = names.getBoundingClientRect();
  const text1 = row ? row.querySelector('.pl-name-text').getBoundingClientRect() : null;
  check('batch 4: a press on the light mutes the lane (song.lanes, one edit), the light goes dark, the name dims, the hint and aria say so; the block stays',
    JSON.stringify(song().lanes) === '{"2":{"muted":true}}' && !!m && m.classList.contains('is-on') && m.getAttribute('aria-pressed') === 'true' && m.dataset.hint === 'pl.laneMuted|Track 3' &&
    !!row && row.classList.contains('is-muted') && !!song().placements['b4-block'] && song().placements['b4-block'].lane === 2 && d.hash() !== hash0,
    JSON.stringify(song().lanes) + ' ' + (m ? m.className : 'no light'));
  check('batch 4: nothing in the name column moves or changes size when a lane is muted',
    !!text1 && box1.width === box0.width && box1.height === box0.height && text1.left === text0.left && text1.width === text0.width && text1.top === text0.top,
    'column ' + box0.width + 'x' + box0.height + ' -> ' + box1.width + 'x' + box1.height + ', name at ' + text0.left + ' -> ' + (text1 ? text1.left : '?'));
  d.store.undo();
  await shown(d);
  await sleep(200);
  const undone = JSON.stringify(song().lanes) === '{}' && d.hash() === hash0 && !!light(2) && !light(2).classList.contains('is-on');
  d.store.redo();
  await shown(d);
  await sleep(200);
  const redone = JSON.stringify(song().lanes) === '{"2":{"muted":true}}' && light(2).classList.contains('is-on');
  check('batch 4: undo unmutes the lane (the song as before, the light lit again); redo mutes it again', undone && redone, 'undo ' + undone + ', redo ' + redone);
  press(win, light(2));
  await shown(d);
  await sleep(200);
  press(win, light(0));
  await shown(d);
  await sleep(200);
  check('batch 4: a second press unmutes the lane; another lane\'s light mutes only that lane',
    JSON.stringify(song().lanes) === '{"0":{"muted":true}}' && !light(2).classList.contains('is-on') && light(0).classList.contains('is-on'), JSON.stringify(song().lanes));
  d.store.undo();
  await shown(d);
}

async function checkBatch3(win, d) {
  const doc = win.document;
  const song = () => d.song();
  const ui = () => d.ui();
  const MINE_KEY = 'wavehouse.mine.v1';
  const SET_KEY = 'wavehouse.v' + SAVE_VERSION;
  const kept = { mine: win.localStorage.getItem(MINE_KEY), set: win.localStorage.getItem(SET_KEY) };
  // Item 94: My sounds starts folded; this check works in its list, so it opens it (and folds it back).
  const mineFolded = (ui().browserFolded || []).includes('mine');
  if (mineFolded) d.act('browserFold', { id: 'mine' });
  win.localStorage.removeItem(MINE_KEY);
  d.mine.reload();
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  if (d.sessionStore.session.playing) d.act('playToggle');
  d.act('newSong');
  await sleep(600);
  if (!ui().browserOpen) d.act('paneToggle', { id: 'browser' });
  const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
  d.act('trackSelect', { id: synth });
  d.windows.instrument(synth);
  await shown(d);
  /** @param {string} sel @returns {HTMLElement|null} the first one on show */
  const vis = (sel) => /** @type {HTMLElement|null} */ ([...doc.querySelectorAll(sel)].find((e) => e.getClientRects().length > 0) || null);
  /** @param {HTMLInputElement} f @param {string} text */
  const typeInto = (f, text) => { f.focus(); f.value = text; f.dispatchEvent(new win.Event('input', { bubbles: true })); };
  /** @param {EventTarget} t @param {string} code @param {string} key */
  const keyDown = (t, code, key) => t.dispatchEvent(new win.KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true }));
  const list = () => d.mine.list();
  const stored = () => { try { return JSON.parse(win.localStorage.getItem(MINE_KEY) || 'null'); } catch (e) { return null; } };
  const askOpen = () => { const p = doc.querySelector('.mine-ask-pop'); return !!p && !p.hidden; };

  // ---- "Save preset" in the synth window: the question, a name typed, Enter.
  d.act('paramChange', { target: { scope: synth, param: 'filter1.cutoff' }, value: 2345, phase: 'end', gesture: 'b3-cut' });
  // Item 135: drawn Velocity and Note curves go with it (the same edit a drag on the curve makes).
  d.store.request({ op: 'curveSet', trackId: synth, index: 0, shape: { points: [{ x: 0, y: 0 }, { x: 0.4, y: 0.9, curve: -0.3 }, { x: 1, y: 1 }] } }, { gesture: 'b3-crv0' });
  d.store.request({ op: 'curveSet', trackId: synth, index: 1, shape: { points: [{ x: 0, y: 1 }, { x: 1, y: 0.25 }] } }, { gesture: 'b3-crv1' });
  const drawnCurves = JSON.stringify(song().tracks[synth].curves);
  await shown(d);
  const bar = vis('.preset-bar .preset-mine');
  if (bar) press(win, bar);
  await shown(d);
  const field = /** @type {HTMLInputElement|null} */ (doc.querySelector('.mine-ask-name'));
  await until(() => !!field && doc.activeElement === field, 1000);
  check('batch 3: "Save preset" in the synth window\'s preset bar asks for a name, starting with the sound\'s name, the field has the keys',
    !!bar && askOpen() && !!field && doc.activeElement === field && field.value.length > 0, JSON.stringify({ bar: !!bar, open: askOpen(), value: field && field.value }));
  const hash0 = d.hash();
  if (field) { typeInto(field, 'Check Bass'); keyDown(field, 'Enter', 'Enter'); }
  await shown(d);
  const p1 = list()[0];
  const st1 = stored();
  check('batch 3: Enter keeps it in My sounds (its own storage entry, every param), the question closes, the instrument is named after it in the song',
    list().length === 1 && !!p1 && p1.name === 'Check Bass' && p1.kind === 'synth' && p1.params['filter1.cutoff'] === song().tracks[synth].params['filter1.cutoff'] && !askOpen()
    && !!st1 && st1.presets.length === 1 && song().tracks[synth].preset.id === 'mine:' + (p1 && p1.id) && song().tracks[synth].preset.name === 'Check Bass' && d.hash() !== hash0,
    JSON.stringify({ n: list().length, p: p1 && [p1.name, p1.kind], open: askOpen(), preset: song().tracks[synth].preset }));
  const item1 = vis('.browser-mine .mine-item');
  check('item 135: My sounds keeps its drawn Velocity and Note curves', !!p1 && JSON.stringify(/** @type {any} */ (p1).curves) === drawnCurves && !!st1 && JSON.stringify(st1.presets[0].curves) === drawnCurves,
    JSON.stringify(p1 && /** @type {any} */ (p1).curves).slice(0, 160));
  check('batch 3: it shows under My sounds in the Browser, with the symbol of its kind and its name', !!item1 && !!item1.querySelector('.kind-synth') && /Check Bass/.test(item1.textContent || ''),
    item1 ? item1.innerHTML.slice(0, 160) : 'none');
  const hintSave = bar && d.hints ? JSON.stringify(d.hints.about(bar)) : '';
  check('batch 3: the hint bar says what "Save preset" does', /My sounds/.test(hintSave), hintSave.slice(0, 160));

  // ---- the sampler: its ⋯ menu in the sequencer, the Save button clicked.
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('trackAdd', { kind: 'sampler' });
  const smp = ui().selectedTrack;
  d.windows.show('sequencer');
  d.act('seqMenu', { track: smp, pitch: '-1' });
  await shown(d);
  const menuBtn = vis('.seq-menu .seq-menu-mine');
  if (menuBtn) press(win, menuBtn);
  await shown(d);
  const f2 = /** @type {HTMLInputElement|null} */ (doc.querySelector('.mine-ask-name'));
  if (f2) typeInto(f2, 'Check Air');
  const saveBtn = vis('.mine-ask-save');
  if (saveBtn) press(win, saveBtn);
  await shown(d);
  const p2 = list().find((/** @type {any} */ p) => p.kind === 'sampler');
  check('batch 3: a sampler\'s ⋯ menu in the sequencer has "Save as my preset…"; Save clicked keeps it (as a sampler, with its built-in sound)',
    !!menuBtn && !!p2 && p2.name === 'Check Air' && !!p2.sound && p2.sound.kind === 'builtin' && list().length === 2 && !askOpen(),
    JSON.stringify({ menu: !!menuBtn, n: list().length, p2: p2 && [p2.name, p2.sound] }));
  const smpItem = vis('.browser-mine .mine-item[data-id="mine:' + (p2 && p2.id) + '"]');
  check('batch 3: the sampler one shows with the sampler\'s symbol', !!smpItem && !!smpItem.querySelector('.kind-sampler'));

  // ---- the same name again: it says so and the button says Replace; Escape calls it off.
  d.act('trackSelect', { id: synth });
  d.act('mineAsk', { id: synth });
  await shown(d);
  const f3 = /** @type {HTMLInputElement|null} */ (doc.querySelector('.mine-ask-name'));
  if (f3) typeInto(f3, 'check bass');
  await shown(d);
  const taken = doc.querySelector('.mine-ask-taken');
  const replaceSaid = !!taken && taken.classList.contains('is-on') && /Replace/.test((vis('.mine-ask-save') || {}).textContent || '');
  if (f3) keyDown(f3, 'Escape', 'Escape');
  await shown(d);
  check('batch 3: a name My sounds already has (any case) is said, the button says Replace; Escape calls the question off, nothing kept',
    replaceSaid && !askOpen() && list().length === 2, JSON.stringify({ replaceSaid, open: askOpen(), n: list().length }));
  d.act('mineAsk', { id: synth });
  await shown(d);
  const f4 = /** @type {HTMLInputElement|null} */ (doc.querySelector('.mine-ask-name'));
  if (f4) { typeInto(f4, 'Check Bass'); keyDown(f4, 'Enter', 'Enter'); }
  await shown(d);
  check('batch 3: saved under a name it has replaces that one (still two)', list().length === 2 && list()[0].name === 'Check Bass' && list()[0].id === (p1 && p1.id));

  // ---- a click hears it, its arrow loads it (the whole patch, one undo step).
  d.act('presetLoad', { id: d.defs().presets.synth[2].id });
  await shown(d);
  const loaded0 = d.hash();
  const c0 = d.meter().previews || 0;
  const it = vis('.browser-mine .mine-item[data-id="mine:' + (p1 && p1.id) + '"]');
  // On its name's words (its middle is where the load arrow shows while the pointer is on the row).
  const itName = it ? it.querySelector('.sound-name') : null;
  if (it) { it.scrollIntoView({ block: 'center' }); const nr = (itName || it).getBoundingClientRect(); handPress(win, it, { x: nr.left + 8, y: nr.top + nr.height / 2 }); }
  const heard = await until(() => (d.meter().previews || 0) > c0, 4000);
  check('batch 3: a click on one of My sounds plays it (a preview), the song stays the same', !!it && heard && d.hash() === loaded0 && d.outputPeakNow() === 0,
    JSON.stringify({ it: !!it, heard, same: d.hash() === loaded0 }));
  const loadBtn = it && it.parentElement ? /** @type {HTMLElement|null} */ (it.parentElement.querySelector('.sound-load')) : null;
  if (loadBtn) press(win, loadBtn);
  await shown(d);
  const t = song().tracks[synth];
  const same = !!p1 && Object.keys(p1.params).every((k) => t.params[k] === list()[0].params[k]) && JSON.stringify(t.mods) === JSON.stringify(list()[0].mods);
  check('batch 3: its arrow loads it on the synth: every param, its routes, its name in the song (what a friend gets in the edit)',
    !!loadBtn && same && t.preset.name === 'Check Bass' && ui().patch[synth].id === 'mine:' + (p1 && p1.id), JSON.stringify({ load: !!loadBtn, same, preset: t.preset }));
  check('item 135: loading it brings its drawn curves back (the sound loaded before had plain ones)', JSON.stringify(t.curves) === drawnCurves, JSON.stringify(t.curves).slice(0, 160));
  d.act('undo');
  await shown(d);
  check('batch 3: one undo takes that load back', d.hash() === loaded0);

  // ---- rename (Enter), search.
  const ren = vis('.browser-mine .mine-ren');
  if (ren) press(win, ren);
  await shown(d);
  const rf = /** @type {HTMLInputElement|null} */ (vis('.browser-mine .mine-rename'));
  if (rf) {
    typeInto(rf, 'Deep Check');
    // The field reports its name when it loses focus. A page without focus (a hidden browser
    // window) gets no focus events at all, so here the check sends the one the browser would.
    if (!doc.hasFocus()) rf.dispatchEvent(new win.FocusEvent('focusout', { bubbles: true }));
    keyDown(rf, 'Enter', 'Enter');
  }
  await shown(d);
  check('batch 3: rename: the pencil, a new name, Enter (kept on this PC)', !!rf && list()[0].name === 'Deep Check' && !!stored() && stored().presets[0].name === 'Deep Check',
    JSON.stringify({ rf: !!rf, name: list()[0].name }));
  const sb = /** @type {HTMLInputElement|null} */ (vis('.browser-mine .sound-search'));
  if (sb) typeInto(sb, 'air');
  await shown(d);
  const showing = [...doc.querySelectorAll('.browser-mine .mine-cell')].filter((c) => c.getClientRects().length > 0).length;
  if (sb) { typeInto(sb, ''); sb.blur(); }
  await shown(d);
  check('batch 3: My sounds\' search box narrows the list', !!sb && showing === 1, String(showing));

  // ---- delete: it asks; Keep keeps; Delete deletes; Bring back.
  const rm = vis('.browser-mine .mine-rm');
  if (rm) press(win, rm);
  await shown(d);
  const keep = vis('.browser-mine .mine-keep');
  const asked = !!keep && list().length === 2;
  if (keep) press(win, keep);
  await shown(d);
  const kept1 = list().length === 2 && !vis('.browser-mine .mine-keep');
  const rm2 = vis('.browser-mine .mine-rm');
  if (rm2) press(win, rm2);
  await shown(d);
  const yes = vis('.browser-mine .mine-yes');
  if (yes) press(win, yes);
  await shown(d);
  const deleted = list().length === 1 && !!stored() && stored().presets.length === 1;
  const back = vis('.browser-mine .mine-back');
  if (back) press(win, back);
  await shown(d);
  check('batch 3: delete asks first ("Keep" keeps it), "Delete" deletes it (also from this PC), "Bring back" puts it back',
    asked && kept1 && deleted && !!back && list().length === 2 && list()[0].name === 'Deep Check', JSON.stringify({ asked, kept1, deleted, back: !!back, n: list().length }));

  // ---- export one and all (the downloads caught here), import them again.
  /** @type {{name: string, href: string}[]} */
  const downloads = [];
  const realClick = win.HTMLAnchorElement.prototype.click;
  win.HTMLAnchorElement.prototype.click = function () { if (this.download) downloads.push({ name: this.download, href: this.href }); else realClick.call(this); };
  const exp = vis('.browser-mine .mine-exp');
  if (exp) press(win, exp);
  const all = vis('.browser-mine .mine-all');
  if (all) press(win, all);
  await until(() => downloads.length >= 2, 3000);
  win.HTMLAnchorElement.prototype.click = realClick;
  const texts = await Promise.all(downloads.map((x) => win.fetch(x.href).then((/** @type {any} */ r) => r.text()).catch(() => '')));
  const one = texts[0] ? JSON.parse(texts[0]) : null;
  const both = texts[1] ? JSON.parse(texts[1]) : null;
  check('batch 3: one preset and all of them saved to files (.whpreset.json, named after it / "My sounds")',
    downloads.length === 2 && /^Deep Check\.whpreset\.json$/.test(downloads[0].name) && /^My sounds\.whpreset\.json$/.test(downloads[1].name)
    && !!one && one.kind === 'wavehouse-presets' && one.presets.length === 1 && !!both && both.presets.length === 2, JSON.stringify(downloads.map((x) => x.name)));
  const imp = /** @type {HTMLInputElement|null} */ (doc.querySelector('.browser-mine .mine-import input[type=file]'));
  if (imp && texts[1]) pickFile(win, imp, new win.File([texts[1]], 'My sounds.whpreset.json', { type: 'application/json' }));
  await until(() => list().length === 4, 3000);
  const names = list().map((/** @type {any} */ p) => p.name);
  check('batch 3: that file imported again adds both, names taken get a number, the note says so',
    list().length === 4 && names.includes('Deep Check 2') && names.includes('Check Air 2') && /Added 2/.test(ui().mine.note ? ui().mine.note.text : ''), JSON.stringify({ names, note: ui().mine.note }));
  if (imp) pickFile(win, imp, new win.File(['hello, not presets'], 'bad.json', { type: 'application/json' }));
  await until(() => !!ui().mine.note && ui().mine.note.error, 3000);
  await shown(d);
  const noteEl = vis('.browser-mine .mine-note');
  check('batch 3: a file that is not presets is refused, the reason shows under My sounds, nothing added',
    list().length === 4 && !!noteEl && noteEl.classList.contains('is-error') && /not a presets file/.test(noteEl.textContent || ''), noteEl ? noteEl.textContent || '' : 'no note');
  const mixed = { kind: 'wavehouse-presets', format: 1, presets: [one.presets[0], { name: 'Evil', kind: 'synth', params: { 'filter1.cutoff': 'a lot' } }, { name: 'Evil 2', kind: 'synth', params: {}, mods: [{ id: 'x', source: 'nowhere', target: 'filter1.cutoff', amount: 9 }] }] };
  if (imp) pickFile(win, imp, new win.File([JSON.stringify(mixed)], 'mixed.whpreset.json', { type: 'application/json' }));
  await until(() => list().length === 5, 3000);
  check('batch 3: a file with broken presets in it: the good one is added, the broken ones are left out and counted',
    list().length === 5 && !list().some((/** @type {any} */ p) => /^Evil/.test(p.name)) && /2 did not pass/.test(ui().mine.note ? ui().mine.note.text : ''), JSON.stringify({ n: list().length, note: ui().mine.note }));

  // ---- Settings: the snaps, the new note length, the PC piano's octave (kept on this PC).
  d.act('menu', { id: 'settings' });
  await shown(d);
  const pick = (/** @type {string} */ key, /** @type {string} */ value) => { const b = vis('.topbar .prefs-pick[data-key="' + key + '"][data-value="' + value + '"]'); if (b) { b.scrollIntoView({ block: 'center' }); press(win, b); } return !!b; };
  const got = [pick('rollSnap', '48'), pick('plSnap', 'bar'), pick('noteLen', '96'), pick('pcOctave', '1')];
  await shown(d);
  const lit = vis('.topbar .prefs-pick[data-key="rollSnap"][data-value="48"]');
  const saved = JSON.parse(win.localStorage.getItem(SET_KEY) || '{}');
  check('batch 3: Settings: the piano roll snap, the playlist snap, the new note length and the PC piano\'s octave, clicked: lit, applied at once, kept on this PC',
    got.every(Boolean) && ui().roll.snap === 48 && ui().playlist.snap === 'bar' && ui().roll.lastLength === 96 && ui().pcBase === 60 && !!lit && lit.classList.contains('is-on')
    && saved.rollSnap === 48 && saved.plSnap === 'bar' && saved.noteLen === 96 && saved.pcOctave === 1,
    JSON.stringify({ got, snap: ui().roll.snap, pl: ui().playlist.snap, len: ui().roll.lastLength, base: ui().pcBase, saved: [saved.rollSnap, saved.plSnap, saved.noteLen, saved.pcOctave] }));
  d.act('cancel');
  d.act('trackSelect', { id: synth });
  const nBefore = Object.keys((song().patterns[ui().patternId].parts[synth] || { notes: {} }).notes).length;
  d.act('rollAdd', { pitch: 60, start: 0, gesture: 'b3-note' });
  await shown(d);
  const notes = Object.values((song().patterns[ui().patternId].parts[synth] || { notes: {} }).notes);
  check('batch 3: a new note in the piano roll gets the length from Settings (1/4)', notes.length === nBefore + 1 && notes.some((/** @type {any} */ n) => n.length === 96),
    JSON.stringify(notes.map((/** @type {any} */ n) => n.length)));
  keyDown(win, 'Minus', '-');
  await shown(d);
  const saved2 = JSON.parse(win.localStorage.getItem(SET_KEY) || '{}');
  check('batch 3: the - key moves the PC piano an octave down, and that is kept too', ui().pcBase === 48 && saved2.pcOctave === 0, JSON.stringify({ base: ui().pcBase, saved: saved2.pcOctave }));
  check('batch 3: the speakers stay silent (muted)', d.outputPeakNow() === 0, String(d.outputPeakNow()));

  // ---- put back what was kept on this PC before.
  d.act('settingPick', { key: 'rollSnap', value: '24' });
  d.act('settingPick', { key: 'plSnap', value: 'beat' });
  d.act('settingPick', { key: 'noteLen', value: '24' });
  if (mineFolded && !ui().browserFolded.includes('mine')) d.act('browserFold', { id: 'mine' });
  if (kept.mine === null) win.localStorage.removeItem(MINE_KEY); else win.localStorage.setItem(MINE_KEY, kept.mine);
  if (kept.set === null) win.localStorage.removeItem(SET_KEY); else win.localStorage.setItem(SET_KEY, kept.set);
  d.mine.reload();
  d.act('cancel');
}

/**
 * Batch 6, driven with the real keys and pointer:
 *   - item 23 F, the shortcut help screen: built from data/keymap.json and data/hints.json with every
 *     shortcut and every hint bar "how" on it (nothing left out); F1 opens it (the browser's own help held
 *     back), also while a text field has the keyboard; its sections are the windows; the search narrows it
 *     and the card keeps its size; Escape (in the search box or not), the × and a click beside it close it;
 *     Song File ▸ Shortcuts… opens it; in a 900 x 560 window it fits and its text stays readable;
 *   - item 23 L, Export WAV as each mixer track on its own file: the dialog's choice, the files named
 *     "<song> - <track>.wav" saved one after another (caught here), silent mixer tracks left out, a
 *     Save button for each; "Whole song" exports one file as before.
 * @param {any} win
 * @param {any} d
 * @returns {Promise<void>}
 */
async function checkBatch6(win, d) {
  const doc = win.document;
  const ui = () => d.ui();
  d.act('cancel');
  if (d.sessionStore.session.playing) d.act('playToggle');
  await shown(d);
  const [keymap, hints] = await Promise.all(['keymap.json', 'hints.json'].map(async (n) => (await fetch('../data/' + n, { cache: 'no-store' })).json()));
  const built = helpSections(keymap, hints);
  const sources = new Set();
  for (const s of built.sections) for (const r of s.rows) sources.add(r.source);
  const lost = keymap.shortcuts.map(helpActionKey).filter((/** @type {string} */ k) => !sources.has('action:' + k));
  const withHow = Object.keys(hints.hints).filter((k) => hints.hints[k] && typeof hints.hints[k].how === 'string' && hints.hints[k].how);
  const howLost = withHow.filter((k) => !sources.has('hint:' + k));
  check('batch 6: the help screen holds every shortcut of data/keymap.json (each with a line in help.actions) and every hint bar entry with mouse moves (each in a window, with a name)',
    built.missing.length === 0 && built.unplaced.length === 0 && lost.length === 0 && howLost.length === 0 && withHow.length > 30,
    JSON.stringify({ missing: built.missing, unplaced: built.unplaced, lost, howLost, withHow: withHow.length }));

  const pop = () => /** @type {HTMLElement|null} */ (doc.querySelector('.help-pop'));
  const isOpen = () => { const p = pop(); return !!p && !p.hidden && ui().menu === 'help'; };
  const key = (/** @type {EventTarget} */ target, /** @type {string} */ code, /** @type {string} */ k) => {
    const ev = new win.KeyboardEvent('keydown', { code, key: k, bubbles: true, cancelable: true });
    target.dispatchEvent(ev);
    target.dispatchEvent(new win.KeyboardEvent('keyup', { code, key: k, bubbles: true }));
    return ev.defaultPrevented;
  };
  if (doc.activeElement && doc.activeElement !== doc.body) /** @type {any} */ (doc.activeElement).blur();
  const held = key(win, 'F1', 'F1');
  await shown(d);
  const opened = await until(isOpen, 2000);
  const secNames = [...doc.querySelectorAll('.help-sec .help-sec-name')].map((e) => e.textContent);
  const want = ['Anywhere', 'Top bar', 'Piano roll', 'Playlist', 'Sequencer', 'Mixer', 'Instrument', 'Browser'];
  check('batch 6: F1 opens the help screen and holds back the browser\'s own help; its sections are the windows, in order',
    held && opened && JSON.stringify(secNames) === JSON.stringify(want), JSON.stringify({ held, opened, secNames }));
  const search = /** @type {HTMLInputElement|null} */ (doc.querySelector('.help-search'));
  const focused = await until(() => doc.activeElement === search, 1000);
  const rowOf = (/** @type {string} */ src) => /** @type {HTMLElement|null} */ (doc.querySelector('.help-row[data-source="' + src + '"]'));
  const ctrlZ = rowOf('action:undo');
  const caps = ctrlZ ? [...ctrlZ.querySelectorAll('.help-key')].map((e) => e.textContent).join(' ') : '';
  const redoCaps = rowOf('action:redo') ? [...rowOf('action:redo').querySelectorAll('.help-combo')].map((e) => [...e.querySelectorAll('.help-key')].map((k) => k.textContent).join('+')).join(' | ') : '';
  check('batch 6: its search box has the keyboard at once; keys show as caps (Undo: Ctrl Z; Redo: Ctrl+Y or Ctrl+Shift+Z); the mixer\'s strip moves are there',
    focused && caps === 'Ctrl Z' && redoCaps === 'Ctrl+Y | Ctrl+Shift+Z' && !!doc.querySelector('.help-sec-mixer .help-row[data-source="mouse:mixer"]') && !!rowOf('hint:pl.grid.block'),
    JSON.stringify({ focused, caps, redoCaps }));

  // The PC piano drawn as two small keyboards (Jon: letters in a line read as nonsense), from the key map.
  {
    const pianos = [...doc.querySelectorAll('.help-piano')];
    const letters = (/** @type {Element} */ p, /** @type {string} */ k) => [...p.querySelectorAll('.help-pkey-' + k + ' .help-pkey-letter')].map((e) => e.textContent).join(' ');
    const notes = (/** @type {Element} */ p) => [...p.querySelectorAll('.help-pkey-white .help-pkey-note')].map((e) => e.textContent).join('');
    const caps = [...doc.querySelectorAll('.help-row-piano .help-name')].map((e) => e.textContent);
    // Each black key sits on the line between the white keys of the notes under and over it.
    const between = pianos.every((p) => [...p.querySelectorAll('.help-pkey-black')].every((b) => {
      const o = Number(/** @type {HTMLElement} */ (b).dataset.offset);
      const lo = p.querySelector('.help-pkey-white[data-offset="' + (o - 1) + '"]');
      const hi = p.querySelector('.help-pkey-white[data-offset="' + (o + 1) + '"]');
      if (!lo || !hi) return false;
      const rb = b.getBoundingClientRect(), rl = lo.getBoundingClientRect(), rh = hi.getBoundingClientRect();
      const mid = rb.left + rb.width / 2;
      return Math.abs(mid - rl.right) <= 2 && Math.abs(mid - rh.left) <= 2 && rb.height < rl.height && rb.top === rl.top;
    }));
    const marked = pianos.map((p) => [...p.querySelectorAll('.help-pkey-white.is-c .help-pkey-note')].map((e) => e.textContent).join(''));
    check('batch 6: the PC piano is drawn as two small keyboards ("Lower octave", "Upper octave"): white keys Z X C V B N M , . / and Q W E R T Y U I O P, black keys S D G H J L ; and 2 3 5 6 7 9 0 raised between the right white keys, note names on the white keys, C marked',
      pianos.length === 2 && JSON.stringify(caps) === '["Lower octave","Upper octave"]' &&
      letters(pianos[0], 'white') === 'Z X C V B N M , . /' && letters(pianos[0], 'black') === 'S D G H J L ;' &&
      letters(pianos[1], 'white') === 'Q W E R T Y U I O P' && letters(pianos[1], 'black') === '2 3 5 6 7 9 0' &&
      notes(pianos[0]) === 'CDEFGABCDE' && notes(pianos[1]) === 'CDEFGABCDE' && between && JSON.stringify(marked) === '["CC","CC"]',
      JSON.stringify({ n: pianos.length, caps, w0: pianos[0] && letters(pianos[0], 'white'), b0: pianos[0] && letters(pianos[0], 'black'), w1: pianos[1] && letters(pianos[1], 'white'), b1: pianos[1] && letters(pianos[1], 'black'), between, marked }));
  }

  // The search narrows it; the card keeps its size.
  const card = /** @type {HTMLElement} */ (doc.querySelector('.help-card'));
  const r0 = card.getBoundingClientRect();
  const typeIn = (/** @type {string} */ text) => {
    if (!search) return;
    search.focus();
    search.value = text;
    search.dispatchEvent(new win.Event('input', { bubbles: true }));
  };
  typeIn('quantize');
  await shown(d);
  await sleep(100);
  const visibleRows = () => [...doc.querySelectorAll('.help-row')].filter((e) => /** @type {HTMLElement} */ (e).offsetParent !== null).map((e) => /** @type {HTMLElement} */ (e).dataset.source);
  const visibleSecs = () => [...doc.querySelectorAll('.help-sec')].filter((e) => /** @type {HTMLElement} */ (e).offsetParent !== null).map((e) => /** @type {HTMLElement} */ (e).dataset.help);
  const q1 = visibleRows();
  const s1 = visibleSecs();
  const subs1 = [...doc.querySelectorAll('.help-sub')].filter((e) => /** @type {HTMLElement} */ (e).offsetParent !== null).map((e) => e.textContent);
  const r1 = card.getBoundingClientRect();
  typeIn('ctrl shift');
  await shown(d);
  await sleep(100);
  const q2 = visibleRows();
  typeIn('zzqx');
  await shown(d);
  await sleep(100);
  const none = /** @type {HTMLElement|null} */ (doc.querySelector('.help-none'));
  const noneShown = !!none && !none.hidden && /zzqx/.test(none.textContent || '') && visibleRows().length === 0;
  check('batch 6: the search narrows the list ("quantize": only the piano roll\'s Ctrl+Q; "ctrl shift": only shortcuts with both; nonsense: a note), and the card keeps its size',
    JSON.stringify(q1) === '["action:rollQuantize"]' && JSON.stringify(s1) === '["pianoroll"]' && JSON.stringify(subs1) === '["Keys"]' && q2.length >= 5 && q2.includes('action:redo') && q2.includes('action:patternClone') && !q2.includes('action:undo') && noneShown &&
    r1.width === r0.width && r1.height === r0.height,
    JSON.stringify({ q1, s1, subs1, q2: q2.length, noneShown, r0: [r0.width, r0.height], r1: [r1.width, r1.height] }));

  // Escape in the search box closes it (and nothing else happens: no note plays, nothing is undone).
  const hash0 = d.hash();
  const escHeld = search ? key(search, 'Escape', 'Escape') : false;
  await shown(d);
  const closedByEsc = await until(() => !isOpen(), 1000);
  check('batch 6: Escape in the search box closes the help screen', escHeld && closedByEsc && d.hash() === hash0, JSON.stringify({ escHeld, closedByEsc }));

  // F1 while a text field has the keyboard (the Browser's search) opens it too, empty again; Escape on the page closes it.
  d.windows.show('browser');
  await shown(d);
  const field = /** @type {HTMLInputElement|null} */ (doc.querySelector('.browser-pane input[data-hint="browser.search"]'));
  if (field) field.focus();
  const heldInField = field ? key(field, 'F1', 'F1') : false;
  await shown(d);
  const openedInField = await until(isOpen, 1000);
  const emptyAgain = !!search && search.value === '' && visibleRows().length > 60;
  if (search) search.blur();
  key(win, 'Escape', 'Escape');
  await shown(d);
  const closedOnPage = await until(() => !isOpen(), 1000);
  check('batch 6: F1 works while a text field has the keyboard, the search starts empty again, and Escape on the page closes it',
    !!field && heldInField && openedInField && emptyAgain && closedOnPage, JSON.stringify({ field: !!field, heldInField, openedInField, emptyAgain, rows: visibleRows().length, closedOnPage }));

  // Song File ▸ Shortcuts… opens it; the × closes it; a click beside it closes it.
  const songBtn = /** @type {HTMLElement|null} */ (doc.querySelector('.topbar button[data-action="menu"][data-id="song"]'));
  if (songBtn) press(win, songBtn);
  await shown(d);
  const item = /** @type {HTMLElement|null} */ (doc.querySelector('.menu-song .menu-item[data-id="help"]'));
  const itemText = item ? item.textContent : '';
  if (item) press(win, item);
  await shown(d);
  const openedByMenu = await until(isOpen, 1000);
  const x = /** @type {HTMLElement|null} */ (doc.querySelector('.help-close'));
  if (x) press(win, x);
  await shown(d);
  const closedByX = await until(() => !isOpen(), 1000);
  key(win, 'F1', 'F1');
  await shown(d);
  await until(isOpen, 1000);
  const back = /** @type {HTMLElement|null} */ (doc.querySelector('.help-pop .agree-backdrop'));
  if (back) {
    const r = back.getBoundingClientRect();
    const at = { clientX: r.left + 5, clientY: r.top + 5, button: 0, bubbles: true, cancelable: true, view: win };
    const p = Object.assign({ pointerId: 1, pointerType: 'mouse', isPrimary: true }, at);
    back.dispatchEvent(new win.PointerEvent('pointerdown', Object.assign({ buttons: 1 }, p)));
    back.dispatchEvent(new win.PointerEvent('pointerup', Object.assign({ buttons: 0 }, p)));
    back.dispatchEvent(new win.MouseEvent('click', Object.assign({ detail: 1 }, at)));
  }
  await shown(d);
  const closedBeside = await until(() => !isOpen(), 1000);
  check('batch 6: Song File ▸ "Shortcuts… F1" opens it; the × closes it; a click beside the card closes it',
    /Shortcuts/.test(itemText || '') && /F1/.test(itemText || '') && openedByMenu && closedByX && closedBeside, JSON.stringify({ itemText, openedByMenu, closedByX, closedBeside }));

  // A 900 x 560 window: the card fits, the list scrolls, the text stays readable.
  const frame = win.frameElement;
  const oldW = frame.style.width, oldH = frame.style.height;
  frame.style.width = '900px';
  frame.style.height = '560px';
  await sleep(300);
  key(win, 'F1', 'F1');
  await shown(d);
  await until(isOpen, 1000);
  await sleep(200);
  const cr = card.getBoundingClientRect();
  const bodyEl = /** @type {HTMLElement} */ (doc.querySelector('.help-body'));
  const rowFont = parseFloat(win.getComputedStyle(/** @type {Element} */ (doc.querySelector('.help-row .help-what'))).fontSize);
  const capFont = parseFloat(win.getComputedStyle(/** @type {Element} */ (doc.querySelector('.help-key'))).fontSize);
  const cols = new Set([...doc.querySelectorAll('.help-sec')].map((e) => Math.round(e.getBoundingClientRect().left))).size;
  const inside = [...doc.querySelectorAll('.help-sec')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= cr.left && r.right <= cr.right; });
  const pianoFits = [...doc.querySelectorAll('.help-piano')].every((p) => { const r = p.getBoundingClientRect(); const sr = /** @type {Element} */ (p.closest('.help-sec')).getBoundingClientRect(); return r.left >= sr.left && r.right <= sr.right; });
  const letterFont = parseFloat(win.getComputedStyle(/** @type {Element} */ (doc.querySelector('.help-pkey-letter'))).fontSize);
  const fits = cr.left >= 0 && cr.top >= 0 && cr.right <= 900 && cr.bottom <= 560;
  check('batch 6: in a 900 x 560 window the help screen fits, its list scrolls inside it, in columns, and its text stays readable (11 px and up)',
    fits && inside && pianoFits && letterFont >= 10.5 && bodyEl.scrollHeight > bodyEl.clientHeight && cols >= 2 && cols <= 3 && rowFont >= 11 && capFont >= 10.5,
    JSON.stringify({ card: [cr.left, cr.top, cr.right, cr.bottom], inside, pianoFits, letterFont, scroll: [bodyEl.scrollHeight, bodyEl.clientHeight], cols, rowFont, capFont }));
  key(win, 'Escape', 'Escape');
  if (search) key(search, 'Escape', 'Escape');
  await shown(d);
  frame.style.width = oldW;
  frame.style.height = oldH;
  await sleep(300);
  d.act('cancel');

  // ---- Item 23 L: Export WAV, each mixer track as its own file.
  d.act('newSong');
  await sleep(600);
  const song = () => d.song();
  const drums = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'drums');
  const synth = song().trackOrder.find((/** @type {string} */ t) => song().tracks[t].kind === 'synth');
  let g = 0;
  for (const s of [0, 4, 8, 12]) d.act('stepSet', { trackId: drums, pitch: 36, tick: s * 24, grid: 24, on: true, phase: 'start', gesture: 'b6s' + (++g) });
  d.act('trackSelect', { id: synth });
  for (const s of [0, 6]) d.act('rollAdd', { pitch: 60 + s, start: s * 24, gesture: 'b6r' + (++g) });
  d.store.request({ op: 'batch', edits: [
    { op: 'trackSet', trackId: drums, key: 'mixer', value: 2 },
    { op: 'mixSet', mixer: 2, key: 'name', value: 'Drums: bus' },
  ] });
  d.store.request({ op: 'songSet', key: 'name', value: 'Stem Test' });
  await shown(d);
  /** @type {string[]} */
  const downloads = [];
  const realClick = win.HTMLAnchorElement.prototype.click;
  win.HTMLAnchorElement.prototype.click = function () { if (this.download) downloads.push(this.download); else realClick.call(this); };
  try {
    if (songBtn) press(win, songBtn);
    await shown(d);
    const exp = /** @type {HTMLElement|null} */ (doc.querySelector('.menu-song .menu-item[data-id="export"]'));
    if (exp) press(win, exp);
    await shown(d);
    const stemsTab = /** @type {HTMLElement|null} */ (doc.querySelector('.menu-export [data-group="wavSplit"][data-id="stems"], .menu-export [data-id="stems"]'));
    if (stemsTab) press(win, stemsTab);
    await shown(d);
    const go = /** @type {HTMLButtonElement|null} */ (doc.querySelector('.menu-export .export-go'));
    const goText = go ? go.textContent : '';
    if (go) press(win, go);
    const done = await until(() => ui().exporting === 'stems' && downloads.length >= 2, 30000);
    await sleep(800);
    await shown(d);
    const saveBtns = [...doc.querySelectorAll('.menu-export .stem-save')];
    const names = [...doc.querySelectorAll('.menu-export .stem-name')].map((e) => e.textContent);
    check('batch 6: Export WAV ▸ "Each mixer track as its own file" (this pattern) saves one file per sounding place, named "<song> - <track>.wav", one after another; silent mixer tracks are left out; each has a Save button',
      !!stemsTab && goText === 'Export the files' && done && downloads.length === 2 &&
      downloads.includes('Stem Test (pattern 1 x4) - Drums bus.wav') && downloads.some((n) => /^Stem Test \(pattern 1 x4\) - .+\.wav$/.test(n) && !/Drums/.test(n)) &&
      saveBtns.length === 2 && names.includes('Drums bus'),
      JSON.stringify({ stemsTab: !!stemsTab, goText, exporting: ui().exporting, downloads, names, range: ui().tabs.wavRange }));
    const before = downloads.length;
    if (saveBtns[0]) press(win, saveBtns[0]);
    await until(() => downloads.length > before, 3000);
    check('batch 6: a stem\'s own Save button saves that file again', downloads.length === before + 1 && downloads[before] === downloads[0], JSON.stringify(downloads.slice(before)));
    const mixTab = /** @type {HTMLElement|null} */ (doc.querySelector('.menu-export [data-id="mix"]'));
    if (mixTab) press(win, mixTab);
    await shown(d);
    const n0 = downloads.length;
    if (go) press(win, go);
    const one = await until(() => ui().exporting === 'done' && downloads.length === n0 + 1, 30000);
    check('batch 6: "One file (the mix)" exports one file as before, and the stems\' list goes away', one && /^Stem Test \(pattern 1 x4\)\.wav$/.test(downloads[n0] || '') && /** @type {HTMLElement} */ (doc.querySelector('.menu-export .stem-box')).hidden,
      JSON.stringify(downloads.slice(n0)));
  } finally {
    win.HTMLAnchorElement.prototype.click = realClick;
  }
  d.act('cancel');
  await shown(d);
}
