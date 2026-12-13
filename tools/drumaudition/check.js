// The audition page's check (item 145, step 1). Opens tools/drum-audition.html muted, in a frame,
// with a storage entry of its own (marks=check: Jon's marks are never touched), and presses its real
// buttons: the page loads with every kit and row, its buttons are there, nothing is made or played
// before a press, a press plays (muted) and Stop all stops it, the demo beat plays, Keep / Redo / a
// note are saved and come back after a reload, the copied text is right, and a sample of "Jon's"
// (made here, a short sine) is played without anything of it but its name being kept.
// It proves the page works, not how anything sounds. Result: window.CHECK {done, pass, lines}.
import { CHECK_KEY } from './marks.js';
import { readKitPads } from './player.js';

const KITS = ['Init Kit', 'Long Boom', 'Warehouse Four', 'Steel Night', 'Tape Haze', 'Rapid Break', 'Stone Hall'];
/** @type {{done: boolean, pass: boolean, lines: string[]}} */
const CHECK = { done: false, pass: true, lines: [] };
/** @type {any} */ (window).CHECK = CHECK;

/** @param {boolean} ok @param {string} text @returns {void} */
function say(ok, text) {
  if (!ok) CHECK.pass = false;
  CHECK.lines.push((ok ? 'PASS ' : 'FAIL ') + text);
  draw();
}

/** @returns {void} */
function draw() {
  const out = document.getElementById('out');
  if (out) out.textContent = (CHECK.done ? (CHECK.pass ? 'ALL PASS' : 'SOME FAILED') : 'Running…') + '\n' + CHECK.lines.join('\n');
}

/** @param {number} ms @returns {Promise<void>} */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {() => any} test
 * @param {number} ms
 * @returns {Promise<boolean>}
 */
async function until(test, ms) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    try { if (test()) return true; } catch (err) { /* not there yet */ }
    await wait(50);
  }
  return false;
}

/** @type {HTMLIFrameElement} */
let frame;
/** @type {string[]} */
const errors = [];

/** @returns {Promise<{win: any, doc: Document, au: any}>} */
async function open() {
  frame.src = '../drum-audition.html?mute=1&marks=check&t=' + Date.now();
  await new Promise((r) => { frame.onload = r; });
  const win = /** @type {any} */ (frame.contentWindow);
  win.addEventListener('error', (/** @type {ErrorEvent} */ e) => errors.push(String(e.message)));
  win.addEventListener('unhandledrejection', (/** @type {any} */ e) => errors.push(String(e.reason)));
  await until(() => win.GAME.debug.audition.ready(), 30000);
  return { win, doc: /** @type {Document} */ (frame.contentDocument), au: win.GAME.debug.audition };
}

/**
 * A short sine as a WAV file (stands in for one of Jon's samples).
 * @returns {File}
 */
function sineWav() {
  const rate = 44100;
  const n = Math.round(rate * 0.3);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (/** @type {number} */ at, /** @type {string} */ s) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 100 * i) / rate) * Math.exp(-i / (rate * 0.08)) * 20000), true);
  return new File([buf], 'my-test-kick.wav', { type: 'audio/wav' });
}

/** @returns {Promise<void>} */
async function run() {
  localStorage.removeItem(CHECK_KEY);
  frame = /** @type {HTMLIFrameElement} */ (document.getElementById('frame'));
  let { doc, au } = await open();
  say(au.ready(), 'the page loads');
  say(au.storeKey() === CHECK_KEY, 'the check uses its own storage entry (' + au.storeKey() + ')');
  say(au.candidatesLoaded(), 'the new sounds were added to the game\'s data');
  say(au.problems().length === 0, 'no problems while loading' + (au.problems().length ? ': ' + au.problems().join(' | ') : ''));
  const kits = au.kits().map((/** @type {any} */ k) => k.name);
  say(KITS.every((k) => kits.includes(k)) && kits.length === KITS.length, 'the 7 kits are listed: ' + kits.join(', '));
  const rows = au.list();
  const shown = doc.querySelectorAll('.au-card').length;
  say(rows.length >= 3 && shown === rows.length, rows.length + ' rows, ' + shown + ' cards on the page');
  const c = au.counts();
  say(!c.audioMade && c.renders === 0 && c.started === 0 && au.playing() === 0, 'nothing made or playing at start (no AudioContext, 0 renders)');
  say(!!doc.querySelector('.au-top .stop.big'), 'Stop all is in the bar at the top');
  say(!!doc.querySelector('.au-btn.copy'), 'Copy my marks is there');
  say((doc.body.textContent || '').includes('Your sample stays on this device. It is only played here, never uploaded or saved.'), 'the sample privacy line is shown');
  let allButtons = true;
  for (const card of doc.querySelectorAll('.au-card')) {
    const n = card.querySelectorAll('.play.new').length;
    const marksOk = card.querySelectorAll('[data-mark]').length === 2 && !!card.querySelector('textarea.au-note') && !!card.querySelector('.au-ab');
    if (n !== 4 || !marksOk) allButtons = false;
  }
  say(allButtons, 'every option card has Soft / Medium / Hard / x4, A/B with mine, Keep, Redo and a note box');
  let groupsOk = doc.querySelectorAll('.au-group').length > 0;
  for (const g of doc.querySelectorAll('.au-group')) {
    if (!g.querySelector('input[type=file]') || !(g.querySelectorAll('.play.old').length === 3 || g.querySelector('.au-none'))) groupsOk = false;
  }
  say(groupsOk, doc.querySelectorAll('.au-group').length + ' pad groups, each with Old (or "no old sound") and one sample picker');
  const tests = rows.filter((/** @type {any} */ r) => r.test);
  const testIds = tests.map((/** @type {any} */ r) => r.sound);
  say(tests.length >= 11 && ['t-kick', 't-bell', 'kick-standin', 'hat-standin'].every((id) => testIds.includes(id))
    && doc.querySelectorAll('.au-kit[data-kit=test] .au-card').length === tests.length, 'the Test sounds section has all ' + tests.length + ' test sounds (E\'s test recipes and the 3 stand-ins)');
  const tn = (/** @type {HTMLTextAreaElement|null} */ (doc.querySelector('textarea.au-note')));
  say(!!tn && tn.rows >= 1, 'every sound has a note box (one line, grows when typing)');

  // A kit file whose pads offer options (arrays), read by the page's own reader.
  /** @type {string[]} */
  const probs = [];
  const pads = readKitPads({ pads: { kick: [{ sound: 'a' }, { sound: 'b', name: 'Boom' }, { sound: 'c' }], snare: { sound: 'a' }, clap: [{ sound: 'zz' }] } },
    ['kick', 'snare', 'clap'], (p) => p.toUpperCase(), (id) => ['a', 'b', 'c'].includes(id), probs, 'K');
  say(pads.length === 4 && pads[0].options === 3 && pads[1].option === 1 && pads[1].name === 'Boom' && pads[2].name === 'KICK' && pads[3].pad === 'snare' && pads[3].options === 1 && probs.length === 1,
    'a pad given as a list gives one option per entry (A, B, C), a single entry still works, an unknown sound is left out and named');
  say(doc.querySelectorAll('.au-kit').length >= 7 && doc.querySelectorAll('.au-kit[open]').length === 0, 'kits are folded until tapped');

  // Play: open the first kit, press the first row's Medium.
  const first = /** @type {HTMLElement} */ (doc.querySelector('.au-kit'));
  /** @type {HTMLElement} */ (first.querySelector('summary')).click();
  await wait(100);
  const tooSmall = [...doc.querySelectorAll('.au-btn')].filter((b) => { const r = b.getBoundingClientRect(); return r.height > 0 && r.height < 40; }).length;
  say(tooSmall === 0, 'no visible button under 40 px high');
  const card0 = /** @type {HTMLElement} */ (doc.querySelector('.au-card'));
  const row0 = rows.find((/** @type {any} */ r) => r.key === card0.dataset.key);
  /** @type {HTMLElement} */ (card0.querySelectorAll('.play.new')[1]).click();
  const played = await until(() => au.playing() > 0, 20000);
  say(played && au.counts().audioMade, 'a press on Medium (new) renders and plays it (muted) through the engine');
  const newM = await au.measure(row0.key, 'new', 0.7);
  CHECK.lines.push('INFO ' + row0.key + ' new medium: peak ' + newM.peak.toFixed(3) + ', ' + newM.seconds.toFixed(2) + ' s' + (newM.peak < 1e-5 ? ' (silent: the layered voice is not in the engine yet)' : ''));
  /** @type {HTMLElement} */ (doc.querySelector('.au-top .stop.big')).click();
  say(au.playing() === 0, 'Stop all stops it at once');
  await wait(300);
  say(au.playing() === 0, 'nothing playing 0.3 s after Stop all');

  // Old sound and its level.
  const group0 = /** @type {HTMLElement} */ (card0.closest('.au-group'));
  const oldBtn = /** @type {HTMLElement|null} */ (group0.querySelector('.play.old'));
  if (row0.hasOld && oldBtn) {
    oldBtn.click();
    say(await until(() => au.playing() > 0, 20000), 'the old sound plays');
    const m = await au.measure(row0.key, 'old', 0.7);
    say(m.peak > 0.01 && m.peak < 1, 'the old ' + row0.padName + ' makes sound and does not clip (peak ' + m.peak.toFixed(3) + ')');
    const s = await au.measure(row0.key, 'old', 0.35);
    const h = await au.measure(row0.key, 'old', 1);
    say(s.loud < m.loud && m.loud < h.loud, 'old soft < medium < hard (' + [s.loud, m.loud, h.loud].map((x) => x.toFixed(1)).join(' < ') + ' dB)');
    au.stop();
  }

  // Demo beats.
  const demo = /** @type {HTMLElement} */ (first.querySelector('.demo.old'));
  demo.click();
  say(await until(() => au.playing() > 0, 30000), 'the old demo beat plays');
  const demoNew = /** @type {HTMLElement|null} */ (first.querySelector('.demo.new'));
  if (demoNew) {
    const was = au.counts().started;
    demoNew.click();
    say(await until(() => au.counts().started > was && au.playing() === 1, 30000), 'the new demo beat plays (one sound at a time)');
  }
  /** @type {HTMLElement} */ (first.querySelector('.au-demo .stop')).click();
  say(au.playing() === 0, 'the kit\'s Stop stops the beat');

  // Marks.
  const cards = doc.querySelectorAll('.au-card');
  /** @type {HTMLElement} */ (cards[0].querySelector('[data-mark=keep]')).click();
  /** @type {HTMLElement} */ (cards[1].querySelector('[data-mark=redo]')).click();
  const note = /** @type {HTMLInputElement} */ (cards[1].querySelector('.au-note'));
  note.value = 'too thin';
  note.dispatchEvent(new Event('input'));
  const stored = JSON.parse(localStorage.getItem(CHECK_KEY) || '{}');
  const row1 = rows.find((/** @type {any} */ r) => r.key === /** @type {HTMLElement} */ (cards[1]).dataset.key);
  say(stored.marks && stored.marks[row0.key].mark === 'keep' && stored.marks[row1.key].mark === 'redo' && stored.marks[row1.key].note === 'too thin', 'Keep, Redo and a note are saved in the browser');
  const text = au.marksText();
  const want0 = 'KEEP  ' + row0.kitName + ' / ' + row0.padName + ' / ' + row0.sound + ' r' + row0.rev;
  const want1 = 'REDO  ' + row1.kitName + ' / ' + row1.padName + ' / ' + row1.sound + ' r' + row1.rev + ' : too thin';
  say(text.includes(want0) && text.includes(want1) && text.includes('1 keep, 1 redo'), 'the copied text is right:\n' + text);

  // Jon's sample.
  const g0 = /** @type {HTMLElement} */ (cards[0].closest('.au-group'));
  const input = /** @type {HTMLInputElement} */ (g0.querySelector('input[type=file]'));
  const dt = new DataTransfer();
  dt.items.add(sineWav());
  input.files = dt.files;
  input.dispatchEvent(new Event('change'));
  say(await until(() => au.counts().samples === 1, 10000), 'a picked sample is read in the browser');
  const raw = localStorage.getItem(CHECK_KEY) || '';
  const st = JSON.parse(raw);
  say(st.marks[row0.key].sample === 'my-test-kick.wav' && raw.length < 3000 && !raw.includes('RIFF'), 'only the sample\'s file name is stored (' + raw.length + ' characters in all)');
  /** @type {HTMLElement} */ (g0.querySelector('.play.mine')).click();
  say(await until(() => au.playing() > 0, 10000), 'Play mine plays it (muted)');
  const before = au.counts().started;
  const ab = /** @type {HTMLElement} */ (cards[0].querySelector('.au-ab'));
  ab.click();
  await until(() => au.counts().started > before, 10000);
  ab.click();
  say(await until(() => au.counts().started >= before + 2, 10000), 'A/B plays ours, then mine');
  /** @type {HTMLElement} */ (doc.querySelector('.au-top .stop.big')).click();
  say(au.playing() === 0, 'Stop all stops it');

  // Reload: the marks come back, the sample does not (memory only).
  ({ doc, au } = await open());
  const again = doc.querySelectorAll('.au-card');
  const n1 = /** @type {HTMLTextAreaElement} */ (again[1].querySelector('.au-note'));
  say(again[0].classList.contains('kept') && again[1].classList.contains('redo') && n1.value === 'too thin', 'after a reload the marks and the note are back');
  say(au.counts().samples === 0 && (/** @type {HTMLElement} */ (again[0].closest('.au-group')).textContent || '').includes('Last time: my-test-kick.wav'), 'after a reload the sample is gone, only its name is shown');
  say(!au.counts().audioMade && au.playing() === 0, 'after a reload nothing plays');
  say(errors.length === 0, 'no errors in the page' + (errors.length ? ': ' + errors.join(' | ') : ''));
  localStorage.removeItem(CHECK_KEY);
  frame.src = 'about:blank';
}

run().catch((err) => say(false, 'the check stopped: ' + (err instanceof Error ? err.message + ' ' + err.stack : String(err)))).finally(() => { CHECK.done = true; draw(); });
