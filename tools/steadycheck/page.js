// The steady check page (tools/steady-check.html): a value that changes while the player works must
// never move or resize what is beside it (open list item 51). It starts the real game, muted, in a
// frame, and for each case:
//   1. gets the screen ready (a window open, a track picked, ...),
//   2. for each of the case's states, changes the value through the real action or edit (the same
//      ones a hand or a friend's edit sends) and waits until the game has drawn it,
//   3. records the place and size of the value's neighbours after every state (looked up again each
//      time, as a screen may build them anew; there must be as many each time),
// and passes when no neighbour moved or changed size by more than half a pixel between the states.
//
// A case must be able to fail: it also records the value's own text in every state and its width
// as drawn, and fails as "proves nothing" when the text did not change, or did not change width
// (a case whose value cannot change length cannot catch a shift). Its line says how far the text's
// width changed, so the reader sees what the screen had to absorb.
//
// The cases are in ./cases.js, grouped by screen. Before a look at the frame it waits on
// GAME.debug.drawn (not a fixed time): a hidden browser window draws only about once a second.
// It does not prove how anything looks. Results show on the page and on window.GAME.debug.steadyCheck.

import { CASES, setup } from './cases.js';

/**
 * @typedef {Object} Result
 * @property {string} name
 * @property {boolean} pass
 * @property {string} detail
 */

/**
 * What a case gets to work with.
 * @typedef {Object} Ctx
 * @property {any} win            the frame's window
 * @property {Document} doc       the frame's document
 * @property {any} d              the game's GAME.debug
 * @property {(ms: number) => Promise<void>} sleep
 * @property {() => Promise<void>} settle   waits until the game has drawn every change, and a frame more
 * @property {(sel: string) => HTMLElement|null} q     the first visible element that matches, in the frame
 * @property {(sel: string) => HTMLElement[]} qa       every visible element that matches, in the frame
 * @property {(w: number, h: number) => Promise<void>} size   makes the game that size (CSS px)
 * @property {Object<string, any>} keep     what one case leaves for the next (track ids, ...)
 */

/**
 * One case.
 * @typedef {Object} Case
 * @property {string} item                     the open list's code, e.g. 'T1'
 * @property {string} name                     what changes, in plain words
 * @property {(c: Ctx) => Promise<void>|void} [prep]
 * @property {(c: Ctx) => Element|null} subject   the element that shows the value
 * @property {(c: Ctx) => string} [text]         the value as text, where it is not the subject's text (a field)
 * @property {(c: Ctx) => Element[]} around      its neighbours: these must hold still
 * @property {((c: Ctx) => Promise<void>|void)[]} states   each puts the value in one state
 * @property {(c: Ctx) => Promise<void>|void} [after]       puts things back
 * @property {boolean} [sameWidthOk]          the text's width may stay the same (a word that appears
 *                                           in place of another, a box that changes height)
 */

/** @type {Result[]} */
const results = [];
/** @type {string[]} */
const errors = [];
const w = /** @type {any} */ (window);
w.GAME = w.GAME || {};
w.GAME.debug = w.GAME.debug || {};
w.GAME.debug.steadyCheck = { done: false, results, errors, summary: { passed: 0, failed: 0 } };

/** How far a neighbour may move or change size, in CSS px. */
const LIMIT = 0.5;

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
    await sleep(25);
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
  results.push({ name, pass, detail: detail || '' });
  render(false);
}

/**
 * Shows the results (the total at the top).
 * @param {boolean} done
 * @returns {void}
 */
function render(done) {
  const root = /** @type {HTMLElement} */ (document.getElementById('game'));
  const passed = results.filter((r) => r.pass).length;
  const failed = results.length - passed;
  root.textContent = '';
  const h = document.createElement('h1');
  h.textContent = 'Wavehouse: steady check';
  root.appendChild(h);
  const p = document.createElement('p');
  p.className = failed === 0 ? 'sc-summary sc-pass' : 'sc-summary sc-fail';
  p.textContent = (done ? '' : 'Running... ') + (failed === 0 ? 'All ' + passed + ' checks passed.' : failed + ' failed, ' + passed + ' passed.');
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
  if (done) Object.assign(w.GAME.debug.steadyCheck, { done: true, summary: { passed, failed } });
}

/**
 * An element's box on the screen, rounded to 1/100 px.
 * @param {Element} el
 * @returns {number[]} x, y, width, height
 */
function box(el) {
  const r = el.getBoundingClientRect();
  return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 100) / 100);
}

/**
 * How wide the text of an element is as drawn (its whole text, also where it is cut short).
 * @param {Document} doc
 * @param {Element} el
 * @returns {number}
 */
function textWidth(doc, el) {
  const range = doc.createRange();
  range.selectNodeContents(el);
  const r = range.getBoundingClientRect();
  return Math.round(r.width * 10) / 10;
}

/**
 * A short name for a neighbour in a message.
 * @param {Element} el
 * @returns {string}
 */
function nameOf(el) {
  const h = /** @type {HTMLElement} */ (el);
  const text = (h.getAttribute('aria-label') || h.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  const cls = (typeof h.className === 'string' ? h.className : '').split(' ')[0];
  return cls + (text ? ' "' + text + '"' : '');
}

/**
 * Runs one case and writes its line.
 * @param {Ctx} c
 * @param {Case} k
 * @returns {Promise<void>}
 */
async function runCase(c, k) {
  const title = k.item + ' ' + k.name;
  try {
    if (k.prep) await k.prep(c);
    await c.settle();
    const around = k.around(c).filter((e) => !!e);
    if (!around.length) { check(title, false, 'nothing to watch beside it (the case is broken)'); return; }
    // The neighbours are looked up again after every state (a screen may build them anew), and
    // compared one by one in the same order: there must be as many each time.
    /** @type {Element[][]} */
    const seen = [];
    /** @type {number[][][]} */
    const boxes = [];
    /** @type {string[]} */
    const texts = [];
    /** @type {number[]} */
    const widths = [];
    for (const state of k.states) {
      await state(c);
      await c.settle();
      const subject = k.subject(c);
      texts.push(k.text ? k.text(c) : subject ? (subject.textContent || '').trim() : '(none)');
      widths.push(subject ? textWidth(c.doc, subject) : 0);
      const now = k.around(c).filter((e) => !!e);
      seen.push(now);
      boxes.push(now.map(box));
    }
    if (k.after) { await k.after(c); await c.settle(); }
    // Proof that the value really changed, so a pass means something.
    const distinct = new Set(texts).size;
    const spread = Math.max(...widths) - Math.min(...widths);
    const shown = texts.map((t) => '"' + (t.length > 22 ? t.slice(0, 21) + '…' : t) + '"').join(' → ');
    if (distinct < 2 || (!k.sameWidthOk && spread < 1)) {
      check(title, false, 'proves nothing: the value did not change ' + (distinct < 2 ? 'its text' : 'its width') + ' (' + shown + ')');
      return;
    }
    const counts = boxes.map((b) => b.length);
    if (new Set(counts).size > 1) {
      check(title, false, 'the things beside it came and went (' + counts.join(' → ') + ' of them); ' + shown);
      return;
    }
    let worst = 0;
    let who = '';
    for (let s = 1; s < boxes.length; s++) {
      for (let i = 0; i < boxes[s].length; i++) {
        for (let j = 0; j < 4; j++) {
          const delta = Math.abs(boxes[s][i][j] - boxes[0][i][j]);
          if (delta > worst) { worst = delta; who = nameOf(seen[s][i]) + ' ' + ['x', 'y', 'width', 'height'][j]; }
        }
      }
    }
    const what = shown + ', text width ' + Math.min(...widths) + '–' + Math.max(...widths) + ' px, ' + counts[0] + ' neighbours';
    check(title, worst <= LIMIT, worst <= LIMIT ? what + ', moved at most ' + worst.toFixed(2) + ' px' : 'moved ' + worst.toFixed(1) + ' px (' + who + '); ' + what);
  } catch (err) {
    check(title, false, 'the case threw: ' + (err && /** @type {any} */ (err).message ? /** @type {any} */ (err).message : String(err)));
  }
}

/**
 * @returns {Promise<void>}
 */
async function main() {
  const params = new URLSearchParams(location.search);
  const only = params.get('only') || '';
  const frame = document.createElement('iframe');
  frame.style.cssText = 'width:1920px;height:1080px;border:0;position:absolute;left:-4000px;top:0';
  frame.src = '../index.html?mute=1';
  document.body.appendChild(frame);
  await new Promise((r) => frame.addEventListener('load', r, { once: true }));
  const win = /** @type {any} */ (frame.contentWindow);
  win.addEventListener('error', (/** @type {any} */ e) => errors.push('error: ' + (e.message || e)));
  win.addEventListener('unhandledrejection', (/** @type {any} */ e) => errors.push('rejection: ' + (e.reason && e.reason.message ? e.reason.message : e.reason)));
  const warn = win.console.error.bind(win.console);
  win.console.error = (/** @type {any[]} */ ...args) => { errors.push('console.error: ' + args.map(String).join(' ').slice(0, 300)); warn(...args); };

  const started = await until(() => !!(win.GAME && win.GAME.debug && win.GAME.debug.act), 15000);
  check('the game starts, muted from the address', started && win.GAME.debug.info().mutedByAddress === true);
  if (!started) { render(true); return; }
  const d = win.GAME.debug;
  const doc = /** @type {Document} */ (frame.contentDocument);

  /**
   * Is the element on the screen (not hidden, not of no size)?
   * @param {Element} e
   * @returns {boolean}
   */
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 || r.height > 0; };
  /** @type {Ctx} */
  const c = {
    win, doc, d, sleep,
    async settle() {
      await until(() => d.drawn(), 6000);
      // One more frame of the game's window: size watchers (the instrument window's scale) run there.
      await Promise.race([new Promise((r) => win.requestAnimationFrame(() => r(undefined))), sleep(1500)]);
      await until(() => d.drawn(), 6000);
    },
    q: (sel) => /** @type {HTMLElement|null} */ ([...doc.querySelectorAll(sel)].find(visible) || null),
    qa: (sel) => /** @type {HTMLElement[]} */ ([...doc.querySelectorAll(sel)].filter(visible)),
    async size(fw, fh) {
      if (frame.style.width === fw + 'px' && frame.style.height === fh + 'px') return;
      frame.style.width = fw + 'px';
      frame.style.height = fh + 'px';
      await sleep(100);
      await c.settle();
    },
    keep: {},
  };

  d.act('newSong');
  await until(() => d.ui().screen === 'work', 5000);
  setup(c);
  await c.settle();
  for (const k of CASES) {
    // ?only=A,W5,D runs only the cases whose code starts with one of these (a case may count on an
    // earlier one: the sampler cases on A1, the drum panel's on W5).
    if (only && !only.split(',').some((o) => k.item.startsWith(o))) continue;
    await runCase(c, k);
  }
  // The fixed widths are theme values: the default theme and its copy in view/style.css must agree.
  const drift = d.theme.check();
  check('the theme check is clean (GAME.debug.theme.check(): data/themes/default.json and view/style.css agree)', drift.length === 0, JSON.stringify(drift).slice(0, 300));
  check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
  frame.remove();
  render(true);
}

main();
