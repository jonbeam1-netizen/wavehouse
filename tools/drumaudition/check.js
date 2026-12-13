// The audition page's check (item 145, step 1). Opens tools/drum-audition.html muted, in a frame,
// with a storage entry of its own (marks=check: Jon's marks are never touched), and presses its real
// buttons: the page loads with every kit and row, its buttons are there, nothing is made or played
// before a press, a press plays (muted) and Stop all stops it, the demo beat plays, Keep / Redo / a
// note are saved and come back after a reload, the copied text is right, and a sample of "Jon's"
// (made here, a short sine) is played without anything of it but its name being kept.
// It proves the page works, not how anything sounds. Result: window.CHECK {done, pass, lines}.
import { CHECK_KEY } from './marks.js';
import { readKitPads } from './player.js';
import { loadData } from '../../dataLoader.js';
import { createSong, createTrack, DRUM_BASE_PITCH } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { Engine } from '../../engine/engine.js';

const KITS = ['Init Kit', 'Long Boom', 'Warehouse Four', 'Steel Night', 'Tape Haze', 'Rapid Break', 'Stone Hall'];
/** Item 149 stage 2: the fresh 16-pad kits (working names), shown first. id -> the layered kit of item 145 of its style. */
const FRESH = { 'init-16': 'init', 'long-boom-16': 'long-boom', 'warehouse-four-16': 'warehouse-four', 'steel-night-16': 'steel-night',
  'tape-haze-16': 'tape-haze', 'rapid-break-16': 'rapid-break', 'stone-hall-16': 'stone-hall' };
/** The game's 16 pads (data/drumParams.json, item 149 stage 1). */
const PADS16 = ['kick', 'kick2', 'snare', 'snare2', 'clap', 'rim', 'hatClosed', 'shaker', 'hatOpen', 'tomLow', 'tomMid', 'tomHigh', 'cymbal', 'cymbal2', 'bell', 'perc2'];
/** Item 149 stage 3: the game kit (data/presets.json) each fresh kit of the sheet became. */
const GAME = { 'init-16': 'init-16', 'long-boom-16': 'long-boom-16', 'warehouse-four-16': 'night-shift', 'steel-night-16': 'cold-engine',
  'tape-haze-16': 'soft-static', 'rapid-break-16': 'rapid-break-16', 'stone-hall-16': 'stone-hall-16' };
/** Sheet = game: the most the two renders of a demo beat may differ, as the difference's RMS against the beat's RMS (dB). */
const SAME_DB = -60;
/** The new sounds of recipes-s3.json and the fresh kit pad they are on. */
const NEW_SOUNDS = ['warehouse-four-16/cymbal/hs-crash-d', 'steel-night-16/cymbal/sn-crash-d'];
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
  const freshNames = Object.keys(FRESH).map((id) => (au.kits().find((/** @type {any} */ k) => k.id === id) || { name: '?' }).name);
  say(KITS.every((k) => kits.includes(k)) && Object.keys(FRESH).every((id) => au.kits().some((/** @type {any} */ k) => k.id === id && k.fresh)) && kits.length === KITS.length + 7,
    'the 7 fresh kits and the 7 layered kits are listed: ' + kits.join(', '));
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

  // Item 149 stage 2: the fresh 16-pad kits.
  const blocks = [...doc.querySelectorAll('.au-kit')].map((d) => /** @type {HTMLElement} */ (d).dataset.kit);
  const freshHead = doc.querySelector('.au-section[data-section=fresh]');
  const firstKit = doc.querySelector('.au-kit');
  say(blocks.slice(0, 7).join() === Object.keys(FRESH).join() && !!freshHead && !!firstKit && !!(freshHead.compareDocumentPosition(firstKit) & Node.DOCUMENT_POSITION_FOLLOWING)
    && blocks.slice(7, 14).join() === Object.values(FRESH).join(), 'the fresh kits are at the top under their own heading, the 7 layered kits below them');
  const fresh = au.kits().filter((/** @type {any} */ k) => k.fresh);
  /** @type {string[]} */
  const bad = [];
  let oldOptions = 0;
  for (const k of fresh) {
    const pads = [...new Set(k.options.map((/** @type {any} */ o) => o.pad))];
    if (pads.join() !== PADS16.join()) bad.push(k.name + ': pads ' + pads.join());
    for (const pad of PADS16) {
      const os = k.options.filter((/** @type {any} */ o) => o.pad === pad);
      if (os.length < 2) bad.push(k.name + ' / ' + pad + ': ' + os.length + ' option(s)');
      if (new Set(os.map((/** @type {any} */ o) => o.sound)).size !== os.length) bad.push(k.name + ' / ' + pad + ': a sound offered twice');
    }
    for (const o of k.options) {
      if (o.type === 'swell' || /swell/i.test(o.name) || /swell/i.test(o.sound)) bad.push(k.name + ' / ' + o.pad + ': a Swell');
      if (!(o.params.level > 0 && o.params.level <= 1)) bad.push(k.name + ' / ' + o.pad + ' / ' + o.name + ': level ' + o.params.level);
      if (o.type) oldOptions++;
    }
    if (!k.options.some((/** @type {any} */ o) => o.type)) bad.push(k.name + ': no old drum offered');
    const groupsOf = doc.querySelectorAll('.au-kit[data-kit="' + k.id + '"] .au-group').length;
    if (groupsOf !== 16) bad.push(k.name + ': ' + groupsOf + ' pad groups on the page');
  }
  say(fresh.length === 7 && bad.length === 0, 'every fresh kit fills all 16 pads in the game\'s order, at least 2 options each, no sound twice on a pad, no Swell, every level in 0..1, '
    + oldOptions + ' old-drum options' + (bad.length ? ': ' + bad.join(' | ') : ''));
  const oldRow = rows.find((/** @type {any} */ r) => r.kit === 'long-boom-16' && r.sound === 'old:boom');
  if (oldRow) {
    const m = await au.measure(oldRow.key, 'new', 0.7);
    say(m.peak > 0.01 && m.peak < 1, 'an old drum option plays (Long Boom 16 / Kick 2 / old long boom: peak ' + m.peak.toFixed(3) + ', ' + m.loud.toFixed(1) + ' dB)');
  } else say(false, 'Long Boom 16 offers the old long boom on Kick 2');
  for (const key of NEW_SOUNDS) {
    const row = rows.find((/** @type {any} */ r) => r.key === key);
    if (!row) { say(false, 'no row ' + key); continue; }
    const m = await au.measure(key, 'new', 0.7);
    const h = await au.measure(key, 'new', 1);
    say(m.peak > 0.01 && h.peak < 1 && m.seconds > 1, 'the new sound ' + row.soundName + ' (' + key + ') plays and does not clip: medium ' + m.loud.toFixed(1) + ' dB, peak ' + m.peak.toFixed(3)
      + '; hard peak ' + h.peak.toFixed(3) + ', ' + m.seconds.toFixed(2) + ' s');
  }
  for (const k of fresh) {
    const d16 = await au.measureDemo(k.id, 'new');
    const two = await au.measureDemo(k.id, 'old');
    const own = /** @type {any} */ (au.kits().find((/** @type {any} */ x) => x.id === FRESH[k.id]));
    const n12 = await au.measureDemo(k.id, 'new', own.beat);
    const t12 = await au.measureDemo(k.id, 'old', own.beat);
    const o12 = own.old ? await au.measureDemo(own.id, 'old') : null;
    // Item 149 stage 3: a fresh kit's "old" was the game's "2" kit of its style (the same sounds, so
    // the loudest 50 ms matched); those left the list, and it is now the older kit of its style
    // (Stone Hall has none: no comparison), so the whole beat's RMS is compared (within 1.5 dB).
    say(d16.peak > 0.05 && d16.peak < 0.98 && (!k.old || Math.abs(n12.rms - t12.rms) <= 1.5),
      k.name + ': its 16-pad demo beat ' + d16.loud.toFixed(1) + ' dB, peak ' + d16.peak.toFixed(3) + ' (no clipping); on the ' + own.beat + ' beat ' + n12.loud.toFixed(1) + ' dB against '
      + (k.old || 'nothing') + ' ' + t12.loud.toFixed(1) + ' dB (whole-beat RMS within 1.5 dB)' + (o12 ? ' and the old ' + own.old + ' ' + o12.loud.toFixed(1) + ' dB' : '') + '; ' + k.old + ' on the 16-pad beat ' + two.loud.toFixed(1) + ' dB'
      + ' [whole-beat RMS: 16-pad beat ' + d16.rms.toFixed(1) + ', ' + own.beat + ' beat ' + n12.rms.toFixed(1) + ' against ' + t12.rms.toFixed(1) + (o12 ? ', old ' + o12.rms.toFixed(1) : '') + ' dB]');
  }

  // Item 149 stage 3: sheet = game. Each fresh kit's demo beat as the sheet renders it, and the same
  // hits through the game's own data (no candidates) on the game kit it became, through the real Engine.
  {
    const game = await loadData();
    const gdefs = game.defs;
    const engine = new Engine({ muted: true, volume: 0, data: game.engine });
    const padIds = gdefs.drums.pads.map((/** @type {any} */ p) => p.id);
    for (const k of fresh) {
      const gid = /** @type {any} */ (GAME)[k.id];
      const kit = gdefs.presets.drums.find((/** @type {any} */ p) => p.id === gid);
      if (!kit) { say(false, 'sheet = game: no game kit ' + gid); continue; }
      const sheet = await au.demoRender(k.id);
      const song = createSong(gdefs);
      applyEdit(song, { op: 'trackAdd', track: createTrack(gdefs, 'drums', 't1', 'Drums', 0), index: 0 }, gdefs);
      applyEdit(song, { op: 'patchLoad', trackId: 't1', params: kit.params, preset: { id: kit.id, name: kit.name } }, gdefs);
      /** @type {any[]} */
      const events = [];
      for (const h of sheet.hits) {
        const pitch = DRUM_BASE_PITCH + padIds.indexOf(h.pad);
        events.push({ time: h.t, type: 'noteOn', trackId: 't1', pitch, vel: h.vel });
        events.push({ time: h.t + 0.05, type: 'noteOff', trackId: 't1', pitch });
      }
      events.sort((a, b) => a.time - b.time);
      const buf = await engine.renderOffline(gdefs, song, events, sheet.seconds, sheet.rate);
      const L = buf.getChannelData(0);
      const R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
      let sig = 0, diff = 0, worst = 0, rest = 0;
      for (let i = 0; i < L.length; i++) {
        const a = i < sheet.L.length ? sheet.L[i] : 0;
        const b = i < sheet.R.length ? sheet.R[i] : 0;
        const dl = L[i] - a, dr = R[i] - b;
        sig += (a * a + b * b) / 2;
        diff += (dl * dl + dr * dr) / 2;
        worst = Math.max(worst, Math.abs(dl), Math.abs(dr));
        if (i >= sheet.L.length) rest = Math.max(rest, Math.abs(L[i]), Math.abs(R[i]));
      }
      const rel = diff > 0 ? 10 * Math.log10(diff / sig) : -Infinity;
      const lvl = (x) => 10 * Math.log10(x / L.length);
      CHECK.lines.push('INFO sheet = game ' + k.id + ' -> ' + gid + ': whole beat ' + lvl(sig).toFixed(2) + ' dB (sheet), difference ' + (rel === -Infinity ? 'none (bit for bit)' : rel.toFixed(1) + ' dB under the beat') + ', biggest sample difference ' + worst.toExponential(2));
      say(rel <= SAME_DB && rest < 1e-3, 'sheet = game: ' + k.name + ' (game kit ' + kit.name + ') plays its 16-pad demo beat the same in the game as on the sheet (difference ' + (rel === -Infinity ? 'none' : rel.toFixed(1) + ' dB') + ', allowed ' + SAME_DB + ' dB; biggest sample difference ' + worst.toExponential(2) + ')');
    }
  }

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
  say(row0.kit === 'init-16' && text.includes(freshNames[0] + ' / Pad 1: Kick / '), 'the copied text names the fresh kit and its pad (' + freshNames[0] + ' / Pad 1: Kick)');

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
