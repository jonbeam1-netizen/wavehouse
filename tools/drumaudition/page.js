// The drum audition page (item 145, step 1; Jon: "make a sheet so i can see and play all the sounds
// before you put them in"). Every candidate drum sound of data/drumCandidates/, by kit: play it soft,
// medium or hard (and four quick hits), next to the sound the game has on that pad today, mark it
// Keep or Redo with a note, and copy the marks as text. Each kit has a short demo beat, new and old.
// Per row Jon can also pick one of his own sample files to compare with: it stays in this browser.
//
// Nothing is made or played until a button is pressed. ?mute=1: no sound at all (for tests).
// ?marks=check: a check run's own storage entry (Jon's marks are never touched by a check).
// For checks: window.GAME.debug.audition.
import { Auditioner } from './player.js';
import { Marks, STORE_KEY, CHECK_KEY } from './marks.js';

/** @typedef {import('./player.js').Row} Row */
/** @typedef {import('./player.js').Kit} Kit */

const query = new URLSearchParams(location.search);
const MUTED = query.get('mute') === '1';
const marks = new Marks(query.get('marks') === 'check' ? CHECK_KEY : STORE_KEY);
const player = new Auditioner(MUTED);
const VELS = [{ name: 'Soft', vel: 0.35 }, { name: 'Medium', vel: 0.7 }, { name: 'Hard', vel: 1 }];
const PRIVACY = 'Your sample stays on this device. It is only played here, never uploaded or saved.';

/** Same loudness for old and new (off: as they are in the kit). */
let fair = true;
/** Match Jon's sample's level to ours. */
let matchMine = true;
/** @type {Map<string, HTMLElement>} row cards by key */
const cards = new Map();
/** @type {Map<string, 'ours'|'mine'>} what the A/B button plays next, per row */
const abNext = new Map();
let ready = false;
let statusText = 'Loading the sounds…';

/**
 * @param {string} tag
 * @param {string} [cls]
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * @param {string} text
 * @param {string} cls
 * @param {() => void} onPress
 * @returns {HTMLButtonElement}
 */
function button(text, cls, onPress) {
  const b = /** @type {HTMLButtonElement} */ (el('button', 'au-btn ' + cls, text));
  b.type = 'button';
  b.addEventListener('click', onPress);
  return b;
}

/** @param {string} text @returns {void} */
function status(text) {
  statusText = text;
  const s = document.getElementById('au-status');
  if (s) s.textContent = text;
}

/**
 * Runs a play press: the button shows it is busy while the sound is made the first time.
 * @param {HTMLButtonElement} b
 * @param {() => Promise<any>} job
 * @param {Row} [row]   to show "made no sound" on
 * @returns {Promise<void>}
 */
async function pressing(b, job, row) {
  b.classList.add('busy');
  try {
    const r = await job();
    if (row && r && typeof r.peak === 'number') {
      const card = cards.get(row.key);
      const warn = card && card.querySelector('.au-warn');
      if (warn && r.peak < 1e-5) { warn.textContent = 'This made no sound (the new drum voice may not be in the game yet).'; warn.hidden = false; }
    }
  } catch (err) {
    status('Could not play: ' + (err instanceof Error ? err.message : String(err)));
  } finally {
    b.classList.remove('busy');
  }
}

/** @type {Map<string, HTMLElement>} pad groups by key */
const groups = new Map();

/** @param {string} group @returns {Row} the first row of a pad group (holds the group's sample name) */
function firstOf(group) {
  return /** @type {Row} */ (player.rows.find((r) => r.group === group));
}

/**
 * The mark part of a card (and its pad group's sample line) drawn again from the stored marks.
 * @param {Row} row
 * @returns {void}
 */
function showMark(row) {
  const card = cards.get(row.key);
  if (!card) return;
  const g = marks.get(row);
  card.classList.toggle('kept', g.mark === 'keep');
  card.classList.toggle('redo', g.mark === 'redo');
  for (const b of card.querySelectorAll('[data-mark]')) b.classList.toggle('on', /** @type {HTMLElement} */ (b).dataset.mark === g.mark);
  const stale = /** @type {HTMLElement} */ (card.querySelector('.au-stale'));
  stale.hidden = !g.stale;
  stale.textContent = g.stale ? 'Changed since your mark (you said ' + g.was + ')' : '';
  const note = /** @type {HTMLTextAreaElement} */ (card.querySelector('.au-note'));
  if (document.activeElement !== note) note.value = g.note;
  const kit = player.kits.find((k) => k.id === row.kit);
  const use = card.querySelector('.au-use');
  if (use && kit) use.classList.toggle('on', kit.beatPick[row.pad] === row.sound);
  const mine = player.samples.get(row.group);
  const grp = groups.get(row.group);
  if (grp) {
    const gs = marks.get(firstOf(row.group)).sample;
    const name = /** @type {HTMLElement} */ (grp.querySelector('.au-mine-name'));
    name.textContent = mine ? mine.name : gs ? 'Last time: ' + gs + ' (pick it again to hear it)' : 'No sample picked';
    for (const b of grp.querySelectorAll('.needs-mine')) /** @type {HTMLButtonElement} */ (b).disabled = !mine;
  }
  const ab = card.querySelector('.au-ab');
  if (ab) ab.textContent = 'A/B with mine: ' + (abNext.get(row.key) === 'mine' ? 'mine' : 'ours');
  countKits();
}

/** The kept / marked counts on each kit's head. @returns {void} */
function countKits() {
  for (const head of document.querySelectorAll('[data-kit-count]')) {
    const id = /** @type {HTMLElement} */ (head).dataset.kitCount;
    const rows = player.rows.filter((r) => (r.test ? 'test' : r.kit || '-') === id);
    let keep = 0;
    let redo = 0;
    for (const r of rows) { const m = marks.get(r).mark; if (m === 'keep') keep++; if (m === 'redo') redo++; }
    head.textContent = rows.length ? keep + ' keep, ' + redo + ' redo, ' + (rows.length - keep - redo) + ' to do' : 'no new sounds yet';
  }
}

/**
 * One sound's card (one option of a pad).
 * @param {Row} row
 * @returns {HTMLElement}
 */
function card(row) {
  const c = el('article', 'au-card');
  c.dataset.key = row.key;
  cards.set(row.key, c);
  const head = el('div', 'au-card-head');
  if (row.letter) head.append(el('span', 'au-letter', row.letter));
  head.append(el('span', 'au-pad', row.soundName));
  c.append(head);
  const stale = el('p', 'au-stale');
  stale.hidden = true;
  const warn = el('p', 'au-warn');
  warn.hidden = true;
  c.append(stale, warn);

  const newLine = el('div', 'au-line au-row');
  for (const v of VELS) {
    const b = button(v.name, 'play new', () => pressing(b, () => player.press(() => player.renderRow(row, 'new', v.vel), () => (fair ? player.fairGain(row, 'new') : Promise.resolve(1))), row));
    newLine.append(b);
  }
  const four = button('x4', 'play new', () => pressing(four, () => player.press(() => player.renderRow(row, 'new', 0.7, true), () => (fair ? player.fairGain(row, 'new') : Promise.resolve(1))), row));
  newLine.append(four);
  const extra = newLine;
  const ab = button('A/B with mine', 'play au-ab needs-mine', () => {
    const next = abNext.get(row.key) === 'mine' ? 'mine' : 'ours';
    abNext.set(row.key, next === 'mine' ? 'ours' : 'mine');
    showMark(row);
    if (next === 'mine') pressing(ab, () => player.playSample(row, matchMine));
    else pressing(ab, () => player.press(() => player.renderRow(row, 'new', 0.7), () => player.oursGainAgainstSample(row, matchMine)), row);
  });
  ab.disabled = true;
  extra.append(ab);
  if (row.letter && row.kit) {
    const use = button('Use in beat', 'small au-use', () => {
      player.pickForBeat(row.kit, row.pad, row.sound);
      for (const r of player.rows) if (r.group === row.group) showMark(r);
    });
    extra.append(use);
  }
  const markLine = newLine;
  markLine.append(el('span', 'au-sep'));
  for (const m of /** @type {('keep'|'redo')[]} */ (['keep', 'redo'])) {
    const b = button(m === 'keep' ? 'Keep' : 'Redo', 'mark ' + m, () => {
      marks.set(row, { mark: marks.get(row).mark === m ? '' : m });
      showMark(row);
    });
    b.dataset.mark = m;
    markLine.append(b);
  }
  const note = /** @type {HTMLTextAreaElement} */ (el('textarea', 'au-note'));
  note.rows = 1;
  note.placeholder = 'Note…';
  note.maxLength = 500;
  note.addEventListener('input', () => marks.set(row, { note: note.value }));
  newLine.append(note);
  c.append(newLine);
  return c;
}

/**
 * One pad: its heading, the old sound and my sample once, then a card per option.
 * @param {Row[]} rows   the pad group's rows (options A, B, C...)
 * @returns {HTMLElement}
 */
function padGroup(rows) {
  const row = rows[0];
  const g = el('section', 'au-group');
  g.dataset.group = row.group;
  groups.set(row.group, g);
  const head = el('div', 'au-group-head');
  head.append(el('span', 'au-group-name', row.padName));
  const oldLine = head;
  oldLine.append(el('span', 'au-label', 'Old'));
  if (row.hasOld) {
    for (const v of VELS) {
      const b = button(v.name, 'play old', () => pressing(b, () => player.press(() => player.renderRow(row, 'old', v.vel), () => (fair ? player.fairGain(row, 'old') : Promise.resolve(1)))));
      oldLine.append(b);
    }
  } else {
    oldLine.append(el('span', 'au-none', 'No old sound for this pad'));
  }
  // Compare with my sample: a file from Jon's PC or phone, decoded here, kept in memory only.
  const mineLine = head;
  mineLine.append(el('span', 'au-label', 'Mine'));
  mineLine.title = 'Compare with my sample';
  const pick = /** @type {HTMLLabelElement} */ (el('label', 'au-btn pick', 'Load mine…'));
  const input = /** @type {HTMLInputElement} */ (el('input', 'au-file'));
  input.type = 'file';
  input.accept = 'audio/*,.wav,.mp3,.flac,.ogg,.aif,.aiff,.m4a';
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0];
    if (!f) return;
    const problem = await player.loadSample(row.group, f);
    input.value = '';
    if (problem) { status(problem); return; }
    marks.set(row, { sample: f.name });
    for (const r of rows) { abNext.set(r.key, 'ours'); showMark(r); }
  });
  pick.append(input);
  const playMine = button('Play mine', 'play mine needs-mine', () => pressing(playMine, () => player.playSample(row, matchMine)));
  const forget = button('Forget', 'small needs-mine', () => {
    player.forgetSample(row.group);
    marks.set(row, { sample: '' });
    for (const r of rows) showMark(r);
  });
  mineLine.append(pick, playMine, forget, el('span', 'au-mine-name'));
  g.append(head);

  const list = el('div', 'au-cards');
  for (const r of rows) list.append(card(r));
  g.append(list);
  return g;
}

/**
 * One kit (or section), folded until tapped.
 * @param {Kit|null} kit   null = a section of sounds in no kit
 * @param {Row[]} rows
 * @param {{id: string, name: string, meta: string}} [section]
 * @returns {HTMLElement}
 */
function kitBlock(kit, rows, section) {
  const d = /** @type {HTMLDetailsElement} */ (el('details', 'au-kit'));
  d.dataset.kit = kit ? kit.id : section ? section.id : '-';
  const sum = el('summary', 'au-kit-head');
  const title = el('span', 'au-kit-name', kit ? kit.name : section ? section.name : 'In no kit yet');
  const meta = el('span', 'au-kit-meta', kit ? (kit.style + ' · ' + kit.bpm + ' BPM' + (kit.fresh ? ' · 16 pads · working name' : '')) : section ? section.meta : 'sounds not on a kit pad');
  const count = el('span', 'au-kit-count');
  count.dataset.kitCount = d.dataset.kit;
  sum.append(title, meta, count);
  d.append(sum);
  if (kit) {
    const demo = el('div', 'au-line au-demo');
    demo.append(el('span', 'au-label', 'Beat'));
    if (kit.pads.length) {
      const nb = button('Play new beat', 'play new demo', () => pressing(nb, () => player.press(() => player.renderDemo(kit, 'new'))));
      demo.append(nb);
    }
    if (kit.old) {
      const ob = button('Play old beat', 'play old demo', () => pressing(ob, () => player.press(() => player.renderDemo(kit, 'old'))));
      demo.append(ob);
    }
    demo.append(button('Stop', 'stop small', () => player.stopAll()));
    d.append(demo);
    if (!kit.pads.length) d.append(el('p', 'au-about', kit.problem ? 'Its file could not be read: ' + kit.problem : 'No new sounds for this kit yet.'));
    else if (kit.fresh) {
      const old = player.oldPreset(kit.old);
      d.append(el('p', 'au-about', 'A fresh 16-pad kit (the name is a working name). Every pad is filled; where a pad has options, the beat plays the one marked "Use in beat" (A at first). '
        + 'Pads play at the level they will have in the game. "Old" is ' + (old ? old.name : 'the game\'s kit') + ' as it is in the game now (its new pads play their default drum). '
        + 'An option marked "old" is a drum of the older kits with that kit\'s pad settings (that kit\'s Drive is not copied, so it is a little cleaner).'));
    } else {
      const padsDone = new Set(kit.pads.map((p) => p.pad)).size;
      const words = [];
      if (padsDone < player.padIds().length) words.push('Pads without a new sound play today\'s drum in the new beat.');
      if (kit.pads.some((p) => p.options > 1)) words.push('Where a pad has options, the beat plays the one marked "Use in beat" (A at first).');
      if (words.length) d.append(el('p', 'au-about', words.join(' ')));
    }
  }
  /** @type {Map<string, Row[]>} */
  const byGroup = new Map();
  for (const r of rows) { const g = byGroup.get(r.group); if (g) g.push(r); else byGroup.set(r.group, [r]); }
  const list = el('div', 'au-groups');
  for (const g of byGroup.values()) list.append(padGroup(g));
  d.append(list);
  return d;
}


/**
 * The "To listen now" list: kit sounds rebuilt since Jon marked them.
 * Each button opens the sound's kit and scrolls to it.
 * @returns {HTMLElement}
 */
function toListen() {
  const box = el('section', 'au-listen');
  const rows = player.rows.filter((r) => !r.test && r.kit && marks.get(r).stale);
  box.append(el('h2', '', rows.length ? 'To listen now (' + rows.length + ')' : 'To listen now: nothing changed since your marks'));
  if (!rows.length) return box;
  box.append(el('p', 'au-about', 'These changed since you marked them. Tap one to jump to it.'));
  const list = el('div', 'au-listen-list');
  for (const r of rows) {
    const kit = player.kits.find((k) => k.id === r.kit);
    const b = button((kit ? kit.name + ': ' : '') + r.soundName, 'jump', () => {
      const c = cards.get(r.key);
      if (!c) return;
      const d = c.closest('details');
      if (d) /** @type {HTMLDetailsElement} */ (d).open = true;
      c.scrollIntoView({ block: 'center', behavior: 'smooth' });
      c.classList.add('au-flash');
      setTimeout(() => c.classList.remove('au-flash'), 1600);
    });
    list.append(b);
  }
  box.append(list);
  return box;
}

/** @returns {void} */
function draw() {
  const root = /** @type {HTMLElement} */ (document.getElementById('game'));
  const page = el('main', 'au-page');
  const top = el('header', 'au-top');
  const titles = el('div', 'au-titles');
  titles.append(el('h1', '', 'Drum sounds'), el('p', 'au-status', statusText));
  /** @type {HTMLElement} */ (titles.lastChild).id = 'au-status';
  top.append(titles, button('Stop all', 'stop big', () => player.stopAll()));
  page.append(top);

  const intro = el('section', 'au-intro');
  intro.append(el('p', '', 'Open a kit, play each new sound soft, medium or hard next to the old one, then mark it Keep or Redo. A note says what to change. Nothing plays until you press a button.'
    + (MUTED ? ' Muted (mute=1 in the address): nothing makes sound.' : '')));
  const opts = el('div', 'au-opts');
  const fairBox = toggle('Old and new at the same loudness', fair, (on) => { fair = on; });
  const matchBox = toggle('Match my sample\'s level to ours', matchMine, (on) => { matchMine = on; });
  opts.append(fairBox, matchBox);
  intro.append(opts);
  intro.append(el('p', 'au-privacy', PRIVACY));
  const copyRow = el('div', 'au-line');
  const out = /** @type {HTMLTextAreaElement} */ (el('textarea', 'au-copied'));
  out.readOnly = true;
  out.hidden = true;
  const copy = button('Copy my marks', 'copy', async () => {
    const text = marks.text(player.rows, player.index ? Number(player.index.round) || 1 : 1);
    out.value = text;
    out.hidden = false;
    let done = false;
    try { await navigator.clipboard.writeText(text); done = true; } catch (err) { /* not allowed here */ }
    if (!done) { out.focus(); out.select(); try { done = document.execCommand('copy'); } catch (err) { /* old way failed too */ } }
    status(done ? 'Copied. Paste it in the chat.' : 'Could not copy by itself: select the text below and copy it.');
  });
  copyRow.append(copy);
  intro.append(copyRow, out);
  page.append(intro);

  if (player.problems.length) {
    const p = el('section', 'au-problems');
    p.append(el('h2', '', 'Problems while loading'));
    for (const t of player.problems) p.append(el('p', '', t));
    page.append(p);
  }
  if (ready) {
    const tests = player.rows.filter((r) => r.test && !r.kit);
    page.append(toListen());
    const coming = [];
    // Fresh 16-pad kits first (item 149), then the layered kits of item 145 as they were marked.
    for (const fresh of [true, false]) {
      const kits = player.kits.filter((k) => k.fresh === fresh);
      if (!kits.length) continue;
      const h = el('h2', 'au-section', fresh ? 'Fresh 16-pad kits (new: mark these)' : 'The layered kits you marked before (12 pads, in the game as the "2" kits)');
      h.dataset.section = fresh ? 'fresh' : 'layered';
      page.append(h);
      if (!fresh && player.kits.some((k) => k.fresh)) page.append(el('p', 'au-about', 'For comparing. These play their sounds without the game\'s level match, so some are louder than in the game.'));
      for (const kit of kits) {
        const rows = player.rows.filter((r) => r.kit === kit.id && !r.test);
        if (rows.length) page.append(kitBlock(kit, rows));
        else coming.push(kit.name + ' (' + kit.style + ')');
      }
    }
    const loose = player.rows.filter((r) => !r.kit && !r.test);
    if (loose.length) page.append(kitBlock(null, loose));
    if (tests.length) page.append(kitBlock(null, tests, { id: 'test', name: 'Test sounds', meta: 'early tries, not tuned yet' }));
    if (coming.length) page.append(el('p', 'au-coming', 'Being made now: ' + coming.join(', ') + '. Reload to see new ones.'));
  }
  root.replaceChildren(page);
  for (const r of player.rows) showMark(r);
}

/**
 * @param {string} text
 * @param {boolean} on
 * @param {(on: boolean) => void} change
 * @returns {HTMLElement}
 */
function toggle(text, on, change) {
  const l = el('label', 'au-toggle');
  const box = /** @type {HTMLInputElement} */ (el('input'));
  box.type = 'checkbox';
  box.checked = on;
  box.addEventListener('change', () => change(box.checked));
  l.append(box, el('span', '', text));
  return l;
}

/** @type {any} */ (window).GAME = {
  debug: {
    audition: {
      /** @returns {boolean} */
      ready: () => ready,
      /** @returns {Row[]} */
      list: () => player.rows.map((r) => Object.assign({}, r)),
      /** @returns {any[]} */
      kits: () => player.kits.map((k) => ({
        id: k.id, name: k.name, style: k.style, pads: k.pads.length, old: k.old, fresh: k.fresh, bpm: k.bpm, beat: k.beat,
        options: k.pads.map((p) => ({ pad: p.pad, sound: p.sound, name: p.name, option: p.option, type: p.type || '', params: Object.assign({}, p.params || {}) })),
      })),
      /**
       * Measures a kit's demo beat without playing it (loud: loudest 50 ms, rms: the whole beat, dB). beat: another beat's name (default the kit's own).
       * @param {string} kitId @param {'new'|'old'} which @param {string} [beat]
       * @returns {Promise<{peak: number, loud: number, seconds: number}>}
       */
      measureDemo: async (kitId, which, beat) => {
        const kit = player.kits.find((k) => k.id === kitId);
        if (!kit) throw new Error('no kit ' + kitId);
        const r = /** @type {any} */ (await player.renderDemo(beat ? Object.assign({}, kit, { beat }) : kit, which));
        return { peak: r.peak, loud: r.loud, rms: r.rms, seconds: r.buffer.duration };
      },
      /**
       * Item 149 stage 3: a fresh kit's demo beat as the sheet renders it (new), with its hits, for the
       * sheet = game check. L, R: the samples (cut after the last sound, as the sheet keeps them).
       * @param {string} kitId
       * @returns {Promise<{hits: {t: number, pad: string, vel: number}[], seconds: number, rate: number, L: Float32Array, R: Float32Array}>}
       */
      demoRender: async (kitId) => {
        const kit = player.kits.find((k) => k.id === kitId);
        if (!kit) throw new Error('no kit ' + kitId);
        const r = /** @type {any} */ (await player.renderDemo(kit, 'new'));
        const d = player.demoHits(kit);
        const b = r.buffer;
        return { hits: d.hits, seconds: d.seconds, rate: b.sampleRate, L: b.getChannelData(0).slice(), R: (b.numberOfChannels > 1 ? b.getChannelData(1) : b.getChannelData(0)).slice() };
      },
      /** @returns {string[]} */
      problems: () => player.problems.slice(),
      /** @returns {boolean} the new sounds were added to the game's data */
      candidatesLoaded: () => player.candidatesLoaded,
      /**
       * Plays a row (as its button does). which: new | old.
       * @param {string} key @param {'new'|'old'} which @param {number} vel
       * @returns {Promise<{peak: number, loud: number, seconds: number}>}
       */
      play: async (key, which, vel) => {
        const row = player.rows.find((r) => r.key === key);
        if (!row) throw new Error('no row ' + key);
        const r = /** @type {any} */ (await player.press(() => player.renderRow(row, which, vel)));
        return { peak: r.peak, loud: r.loud, seconds: r.buffer.duration };
      },
      /**
       * Measures a row's sound without playing it.
       * @param {string} key @param {'new'|'old'} which @param {number} vel
       * @returns {Promise<{peak: number, loud: number, seconds: number}>}
       */
      measure: async (key, which, vel) => {
        const row = player.rows.find((r) => r.key === key);
        if (!row) throw new Error('no row ' + key);
        const r = await player.renderRow(row, which, vel);
        return { peak: r.peak, loud: r.loud, seconds: r.buffer.duration };
      },
      /** @returns {void} */
      stop: () => player.stopAll(),
      /** @returns {number} sounds playing now */
      playing: () => player.playingCount(),
      /** @returns {{audioMade: boolean, renders: number, started: number, samples: number}} */
      counts: () => ({ audioMade: !!player.ctx, renders: player.renders, started: player.started, samples: player.samples.size }),
      /** @returns {any} the stored marks */
      marks: () => JSON.parse(JSON.stringify(marks.all)),
      /** @returns {string} the copied text */
      marksText: () => marks.text(player.rows, player.index ? Number(player.index.round) || 1 : 1),
      /** @returns {string} the storage entry in use */
      storeKey: () => marks.key,
    },
  },
};

/** @returns {Promise<void>} */
async function start() {
  draw();
  try {
    await player.load();
    ready = true;
    const n = player.rows.filter((r) => !r.test).length;
    const t = player.rows.length - n;
    status(n + ' new sound' + (n === 1 ? '' : 's') + ' in ' + player.kits.filter((k) => k.pads.length).length + ' of ' + player.kits.length + ' kits, ' + t + ' test sounds'
      + (player.index && player.index.round ? ', round ' + player.index.round : '') + '.');
  } catch (err) {
    status('Stopped by an error: ' + (err instanceof Error ? err.message : String(err)));
  }
  draw();
}

start();
