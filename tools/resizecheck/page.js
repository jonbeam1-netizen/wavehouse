// The resize check page (tools/resize-check.html): a browser window that changes size must never
// make the floating windows "resize all funky". It starts the real game, muted, in a frame, and
// makes the frame (the game's browser window) another size step by step. After every step it checks:
//   - the layout kept its name and its size class (a live resize never swaps the layout),
//   - every window that was open is still open, and no other one opened,
//   - every open window lies wholly on the desk (a maximised one wholly in the workspace),
//   - pinned instrument windows are still pinned to their tracks, and remembered places are kept,
//   - an instrument window that had its panel's shape still has it (where the desk has room),
//   - the page does not scroll (nothing sticks out of the browser window),
// and, grown back to the first size, that every window is back where it was (within 1.5 px).
// It also checks that a layout picked in a low browser window (1366 x 625, 1920 x 600) is the
// laptop-or-larger one and fits: on the desk, no two windows over each other.
//
// It cannot drag a real browser's edge: the frame is resized instead, which the game sees as the
// same resize. It proves where things are, not how they look. Results show on the page and on
// window.GAME.debug.resizeCheck. ?only=W1,F runs only the walks whose code starts so.
//
// P (item 64, phone mode): the game with ?phone=1 in a frame of a phone's size, turned on its side
// and back, and made a tablet's size, on three tabs: phone mode stays on, the tab's window stays
// alone and maximised over the whole desk, the phone bar sits at the foot of the screen, the page
// never scrolls, and turned back every part is where it was.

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
w.GAME.debug.resizeCheck = { done: false, results, errors, summary: { passed: 0, failed: 0 } };

/** How far a window may be from where it was when grown back, in CSS px. */
const BACK = 1.5;
/** How far a window may stick out of the desk, in CSS px (rounding). */
const EDGE = 0.75;

/** @param {number} ms @returns {Promise<void>} */
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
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

/** @param {boolean} done @returns {void} */
function render(done) {
  const root = /** @type {HTMLElement} */ (document.getElementById('game'));
  const passed = results.filter((r) => r.pass).length;
  const failed = results.length - passed;
  root.textContent = '';
  const h = document.createElement('h1');
  h.textContent = 'Wavehouse: resize check';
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
  if (done) Object.assign(w.GAME.debug.resizeCheck, { done: true, summary: { passed, failed } });
}

/**
 * What the check sees at one moment.
 * @typedef {Object} Seen
 * @property {string} size      'W x H'
 * @property {string} cls
 * @property {string} layout
 * @property {string[]} shown   the open windows' ids, sorted
 * @property {Object<string, {x: number, y: number, w: number, h: number, max: boolean}>} wins   from the manager (CSS px on the desk)
 * @property {string[]} off     open windows that stick out of the desk (or the workspace), with how far
 * @property {string[]} badShape   instrument windows that lost their panel's shape, with the shapes
 * @property {string[]} pinned  'window=track' for every pinned instrument window
 * @property {string[]} rects   the tracks whose instrument place is remembered, sorted
 * @property {number[]} scroll  how far the page scrolls [x, y]
 * @property {boolean} browser  the browser column shows
 */

/**
 * @param {any} fwin   the frame's window
 * @param {any} d      GAME.debug
 * @returns {Seen}
 */
function look(fwin, d) {
  const doc = /** @type {Document} */ (fwin.document);
  const ui = d.ui();
  const st = d.windows.state();
  const cfg = d.windows.manager.config;
  const A = st.area;
  /** @type {Seen['wins']} */
  const wins = {};
  const shown = [];
  for (const x of d.windows.list()) {
    if (!x.shown) continue;
    shown.push(x.id);
    wins[x.id] = { x: x.x, y: x.y, w: x.w, h: x.h, max: x.max };
  }
  shown.sort();
  // On the desk, as drawn.
  const off = [];
  const deskEl = doc.querySelector('.desk');
  const wsEl = doc.querySelector('.ws');
  const D = deskEl ? deskEl.getBoundingClientRect() : null;
  const WS = wsEl ? wsEl.getBoundingClientRect() : null;
  for (const el of doc.querySelectorAll('.win')) {
    const id = /** @type {HTMLElement} */ (el).dataset.win || '';
    if (!wins[id]) continue;
    const b = el.getBoundingClientRect();
    const box = wins[id].max ? WS : D;
    if (!box) continue;
    const out = Math.max(box.left - b.left, box.top - b.top, b.right - box.right, b.bottom - box.bottom);
    if (out > EDGE) off.push(id + ' by ' + out.toFixed(1) + ' px');
  }
  // The panel's shape.
  const badShape = [];
  const def = (cfg.windows || []).find((/** @type {any} */ x) => x.kind === 'instrument');
  for (const [id, slot] of Object.entries(st.inst.slots)) {
    const x = wins[id];
    const s = /** @type {any} */ (slot);
    if (!x || x.max || !s.trackId) continue;
    const kind = d.song().tracks[s.trackId] ? d.song().tracks[s.trackId].kind : '';
    const k = def && def.kinds ? def.kinds[kind] : null;
    if (!k || !Array.isArray(k.design)) continue;
    // Where the desk is too small for the panel's smallest size, the shape cannot be kept.
    if (x.w >= A.w - 1 || x.h >= A.h - 1) continue;
    const pad = A.edge;
    const want = k.design[0] / k.design[1];
    const has = (x.w - pad) / (x.h - pad);
    if (Math.abs(has / want - 1) > 0.012) badShape.push(id + ' ' + has.toFixed(3) + ' (wants ' + want.toFixed(3) + ')');
  }
  const pinned = Object.entries(st.inst.slots).filter(([, s]) => /** @type {any} */ (s).pinned).map(([id, s]) => id + '=' + /** @type {any} */ (s).trackId).sort();
  const de = doc.documentElement;
  return {
    size: fwin.innerWidth + ' x ' + fwin.innerHeight,
    cls: ui.win.cls, layout: ui.win.layout, shown, wins, off, badShape, pinned,
    rects: Object.keys(st.inst.rects).sort(),
    scroll: [de.scrollWidth - de.clientWidth, de.scrollHeight - de.clientHeight],
    browser: !!ui.browserOpen,
  };
}

/**
 * Open windows that lie over each other (more than 1 px each way), maximised ones left out.
 * @param {Seen} s
 * @returns {string[]}
 */
function overlaps(s) {
  const ids = s.shown.filter((id) => !s.wins[id].max);
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = s.wins[ids[i]];
      const b = s.wins[ids[j]];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 1 && oy > 1) out.push(ids[i] + '/' + ids[j] + ' ' + Math.round(ox) + 'x' + Math.round(oy));
    }
  }
  return out;
}

/**
 * How far the windows are from where they were (the worst one).
 * @param {Seen} a
 * @param {Seen} b
 * @returns {{worst: number, who: string}}
 */
function moved(a, b) {
  let worst = 0;
  let who = '';
  for (const id of a.shown) {
    const p = a.wins[id];
    const q = b.wins[id];
    if (!q) { worst = Infinity; who = id + ' is gone'; continue; }
    for (const k of /** @type {('x'|'y'|'w'|'h')[]} */ (['x', 'y', 'w', 'h'])) {
      const dlt = Math.abs(p[k] - q[k]);
      if (dlt > worst) { worst = dlt; who = id + ' ' + k + ' ' + p[k] + ' -> ' + q[k]; }
    }
  }
  return { worst, who };
}

/**
 * @returns {Promise<void>}
 */
async function main() {
  const params = new URLSearchParams(location.search);
  const only = params.get('only') || '';
  const want = (/** @type {string} */ code) => !only || only.split(',').some((o) => code.startsWith(o));
  const frame = document.createElement('iframe');
  frame.style.cssText = 'width:1920px;height:1080px;border:0;position:absolute;left:-4000px;top:0';
  frame.src = '../index.html?mute=1';
  document.body.appendChild(frame);
  await new Promise((r) => frame.addEventListener('load', r, { once: true }));
  const fwin = /** @type {any} */ (frame.contentWindow);
  fwin.addEventListener('error', (/** @type {any} */ e) => errors.push('error: ' + (e.message || e)));
  fwin.addEventListener('unhandledrejection', (/** @type {any} */ e) => errors.push('rejection: ' + (e.reason && e.reason.message ? e.reason.message : e.reason)));
  const warn = fwin.console.error.bind(fwin.console);
  fwin.console.error = (/** @type {any[]} */ ...args) => { errors.push('console.error: ' + args.map(String).join(' ').slice(0, 300)); warn(...args); };

  const started = await until(() => !!(fwin.GAME && fwin.GAME.debug && fwin.GAME.debug.act), 15000);
  check('the game starts, muted from the address', started && fwin.GAME.debug.info().mutedByAddress === true);
  if (!started) { render(true); return; }
  const d = fwin.GAME.debug;

  /** Waits until the game has drawn every change, and a frame more. @returns {Promise<void>} */
  async function settle() {
    await until(() => d.drawn(), 6000);
    await Promise.race([new Promise((r) => fwin.requestAnimationFrame(() => r(undefined))), sleep(1500)]);
    await until(() => d.drawn(), 6000);
  }
  /**
   * Makes the game's browser window that size, as a player dragging its edge would.
   * @param {number} fw
   * @param {number} fh
   * @returns {Promise<void>}
   */
  async function size(fw, fh) {
    frame.style.width = fw + 'px';
    frame.style.height = fh + 'px';
    // The frame's window says it was resized; the desk's own watcher reports a frame later.
    await until(() => fwin.innerWidth === fw && fwin.innerHeight === fh, 3000);
    await sleep(60);
    fwin.dispatchEvent(new fwin.Event('resize'));
    await settle();
    await sleep(60);
    await settle();
  }
  /** @param {string} kind @returns {string} the first track of that kind */
  const trackOf = (kind) => { const s = d.song(); return s.trackOrder.find((/** @type {string} */ id) => s.tracks[id].kind === kind) || ''; };
  /** @param {string} t @returns {string} the instrument window that shows a track */
  const winOf = (t) => { for (const [id, s] of Object.entries(d.windows.state().inst.slots)) if (/** @type {any} */ (s).trackId === t && d.windows.list().some((/** @type {any} */ x) => x.id === id && x.shown)) return id; return ''; };

  /**
   * Walks the browser window through sizes and checks every step; grown back to the first size,
   * every window must be where it was.
   * @param {string} code
   * @param {string} name
   * @param {number[][]} steps   [w, h] each; the last one is the size the walk started at
   * @returns {Promise<void>}
   */
  async function walk(code, name, steps) {
    const start = look(fwin, d);
    check(code + ' ' + name + ': at the start (' + start.size + ')', start.off.length === 0 && start.badShape.length === 0 && start.scroll[0] <= 0 && start.scroll[1] <= 0,
      'layout "' + start.layout + '" class ' + start.cls + ', open: ' + start.shown.join(', ') + (start.pinned.length ? ', pinned ' + start.pinned.join(' ') : '') +
      (start.off.length ? '; OFF THE DESK ' + start.off.join(', ') : '') + (start.badShape.length ? '; SHAPE ' + start.badShape.join(', ') : '') +
      '; page scroll ' + start.scroll.join(','));
    for (let i = 0; i < steps.length; i++) {
      const [sw, sh] = steps[i];
      await size(sw, sh);
      const s = look(fwin, d);
      const bad = [];
      if (s.layout !== start.layout) bad.push('layout "' + start.layout + '" became "' + s.layout + '"');
      if (s.cls !== start.cls) bad.push('size class ' + start.cls + ' became ' + s.cls);
      if (s.shown.join() !== start.shown.join()) bad.push('open windows ' + start.shown.join(',') + ' became ' + s.shown.join(','));
      if (s.browser !== start.browser) bad.push('the browser column ' + (s.browser ? 'opened' : 'closed'));
      if (s.pinned.join() !== start.pinned.join()) bad.push('pinned ' + start.pinned.join(' ') + ' became ' + (s.pinned.join(' ') || 'none'));
      if (s.rects.join() !== start.rects.join()) bad.push('remembered instrument places ' + start.rects.join(',') + ' became ' + s.rects.join(','));
      if (s.off.length) bad.push('off the desk: ' + s.off.join(', '));
      if (s.badShape.length) bad.push('lost the panel shape: ' + s.badShape.join(', '));
      if (s.scroll[0] > 0 || s.scroll[1] > 0) bad.push('the page scrolls ' + s.scroll.join(',') + ' px');
      const last = i === steps.length - 1;
      let back = '';
      if (last) {
        const m = moved(start, s);
        if (m.worst > BACK) bad.push('not back where it was: ' + m.who);
        else back = ', every window back where it was (at most ' + m.worst.toFixed(1) + ' px off)';
      }
      check(code + ' ' + name + ': ' + (last ? 'grown back to ' : 'browser at ') + s.size, bad.length === 0,
        bad.length ? bad.join('; ') : 'layout and windows kept, all on the desk, no page scroll' + back);
    }
  }

  d.act('newSong');
  await until(() => d.ui().screen === 'work', 5000);
  await settle();
  const synth = trackOf('synth');
  const drums = trackOf('drums');
  check('the song has a synth and a drum kit to open', !!synth && !!drums);

  const WIDTHS = [[1790, 1080], [1450, 1080], [1050, 1080], [900, 560], [1450, 900], [1920, 1080]];

  // ---- W1: the advisor's case. Mix layout, a pinned synth and a second instrument beside it.
  if (want('W1')) {
    await size(1920, 1080);
    d.windows.layout('mix');
    await settle();
    d.windows.instrument(synth);
    await settle();
    d.act('winPin', { id: winOf(synth) });
    d.windows.instrument(drums);
    await settle();
    // The layout's name goes when windows are opened by hand; the walk checks it does not change.
    await walk('W1', 'Mix layout, a pinned synth and a drum kit open', WIDTHS);
    // The synth goes back to an ordinary window for the next walks.
    const sw = winOf(synth);
    if (sw) d.act('winPin', { id: sw });
  }

  // ---- W2: a fresh built-in layout, untouched, kept by name through the widths.
  if (want('W2')) {
    await size(1920, 1080);
    d.windows.layout('default');
    await settle();
    await walk('W2', 'Default layout (not touched)', WIDTHS);
  }

  // ---- W3: heights on a laptop (a maximised browser on 1366 x 768 is about 1366 x 625 inside).
  if (want('W3')) {
    await size(1366, 768);
    d.windows.layout('default');
    await settle();
    await walk('W3', 'Default layout on a laptop, lower and lower', [[1366, 625], [1366, 600], [1366, 520], [1366, 768]]);
  }

  // ---- W4: windows moved by hand, a synth against the desk's right edge, and a remembered
  //      instrument place that must come back after the walk.
  if (want('W4')) {
    await size(1920, 1080);
    d.windows.layout('default');
    await settle();
    const A = d.windows.state().area;
    d.windows.place('sequencer', { x: 10, y: 10, w: Math.round(A.w * 0.4), h: Math.round(A.h * 0.45) });
    d.windows.place('playlist', { x: Math.round(A.w * 0.45), y: 30, w: Math.round(A.w * 0.5), h: Math.round(A.h * 0.4) });
    d.windows.place('mixer', { x: Math.round(A.w * 0.3), y: Math.round(A.h * 0.55), w: Math.round(A.w * 0.45), h: Math.round(A.h * 0.42) });
    // A synth opened, its place remembered when the drum kit takes its window over...
    d.windows.instrument(synth);
    await settle();
    const iw = winOf(synth);
    const one = d.windows.list().find((/** @type {any} */ x) => x.id === iw);
    if (one) d.windows.place(iw, { x: A.w - one.w, y: Math.round(A.h - one.h - 4), w: one.w, h: one.h });
    await settle();
    const synthAt = look(fwin, d).wins[iw];
    d.windows.instrument(drums);
    await settle();
    const kitWin = winOf(drums);
    if (kitWin) { const k = d.windows.list().find((/** @type {any} */ x) => x.id === kitWin); if (k) d.windows.place(kitWin, { x: A.w - k.w, y: 0, w: k.w, h: k.h }); }
    await settle();
    await walk('W4', 'windows moved by hand, an instrument at the right edge', WIDTHS.concat([[1366, 625], [1920, 1080]]));
    // ...and back on the synth: its window comes back where the synth was.
    d.windows.instrument(synth);
    await settle();
    const now = look(fwin, d);
    const back = now.wins[winOf(synth)];
    const off = synthAt && back ? Math.max(Math.abs(back.x - synthAt.x), Math.abs(back.y - synthAt.y), Math.abs(back.w - synthAt.w), Math.abs(back.h - synthAt.h)) : Infinity;
    check('W4 after the walk, the synth opens at its remembered place again', off <= BACK && now.badShape.length === 0,
      synthAt && back ? 'was ' + [synthAt.x, synthAt.y, synthAt.w, synthAt.h].join(',') + ', now ' + [back.x, back.y, back.w, back.h].join(',') + (now.badShape.length ? '; SHAPE ' + now.badShape.join(', ') : '') : 'the synth window is missing');
  }

  // ---- W5: the synth alone at its own shape (not maximised), the shape kept at every width.
  if (want('W5')) {
    await size(1920, 1080);
    d.windows.layout('default');
    await settle();
    d.windows.instrument(synth);
    await settle();
    await walk('W5', 'a synth window at its panel shape', [[1790, 1080], [1450, 1000], [1300, 700], [1920, 1080]]);
  }

  // ---- F: every built-in layout picked in a low or narrow browser window fits.
  if (want('F')) {
    const layouts = (d.windows.manager.config.layouts || []).map((/** @type {any} */ l) => l.id);
    for (const [fw, fh, cls] of /** @type {[number, number, string][]} */ ([[1366, 625, 'm'], [1920, 600, 'xl'], [1366, 768, 'm'], [1100, 560, 'm'], [1050, 700, 's'], [900, 560, 's']])) {
      await size(fw, fh);
      for (const id of layouts) {
        d.windows.layout(id);
        await settle();
        const s = look(fwin, d);
        const ov = overlaps(s);
        const bad = [];
        if (s.cls !== cls) bad.push('size class ' + s.cls + ' (wants ' + cls + ')');
        if (s.layout !== id) bad.push('layout is "' + s.layout + '"');
        if (s.off.length) bad.push('off the desk: ' + s.off.join(', '));
        if (ov.length) bad.push('over each other: ' + ov.join(', '));
        if (s.scroll[0] > 0 || s.scroll[1] > 0) bad.push('the page scrolls ' + s.scroll.join(',') + ' px');
        check('F layout "' + id + '" picked at ' + fw + ' x ' + fh, bad.length === 0,
          bad.length ? bad.join('; ') : 'class ' + s.cls + ', ' + s.shown.join(', ') + (s.browser ? ' and the browser column' : '') + ', all on the desk, none over another');
      }
    }
  }

  frame.remove();
  if (want('P')) await phoneWalk();

  check('nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 6).join(' | '));
  render(true);
}

/**
 * Item 64: phone mode turned round. A frame of its own, started with ?phone=1.
 * @returns {Promise<void>}
 */
async function phoneWalk() {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'width:390px;height:844px;border:0;position:absolute;left:-4000px;top:0';
  frame.src = '../index.html?mute=1&phone=1';
  document.body.appendChild(frame);
  await new Promise((r) => frame.addEventListener('load', r, { once: true }));
  const fwin = /** @type {any} */ (frame.contentWindow);
  fwin.addEventListener('error', (/** @type {any} */ e) => errors.push('P error: ' + (e.message || e)));
  const started = await until(() => !!(fwin.GAME && fwin.GAME.debug && fwin.GAME.debug.act), 15000);
  check('P the game starts in phone mode (?phone=1)', started && fwin.GAME.debug.info().phone === true);
  if (!started) { frame.remove(); return; }
  const d = fwin.GAME.debug;
  const doc = /** @type {Document} */ (fwin.document);
  const settle = async () => {
    await until(() => d.drawn(), 6000);
    await Promise.race([new Promise((r) => fwin.requestAnimationFrame(() => r(undefined))), sleep(1500)]);
    await until(() => d.drawn(), 6000);
  };
  const size = async (/** @type {number} */ fw, /** @type {number} */ fh) => {
    frame.style.width = fw + 'px';
    frame.style.height = fh + 'px';
    await until(() => fwin.innerWidth === fw && fwin.innerHeight === fh, 3000);
    await sleep(60);
    fwin.dispatchEvent(new fwin.Event('resize'));
    await settle();
    await sleep(60);
    await settle();
  };
  /** @param {string} sel @returns {string} */
  const box = (sel) => { const el = doc.querySelector(sel); if (!el) return 'none'; const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => Math.round(v)).join(','); };
  d.act('newSong');
  await until(() => d.ui().screen === 'work', 5000);
  await settle();
  for (const tab of ['sequencer', 'pianoroll', 'instrument']) {
    await size(390, 844);
    d.act('phoneTab', { id: tab });
    await settle();
    const start = { top: box('.topbar'), bar: box('.phone-bar'), desk: box('.desk') };
    for (const [fw, fh] of [[844, 390], [768, 1024], [390, 844]]) {
      await size(fw, fh);
      const list = d.windows.list().filter((/** @type {any} */ x) => x.shown);
      const one = list.length === 1 ? list[0] : null;
      const D = doc.querySelector('.desk');
      const F = one ? doc.querySelector('.win[data-win="' + one.id + '"]') : null;
      const dr = D ? D.getBoundingClientRect() : null;
      const fr = F ? F.getBoundingClientRect() : null;
      const B = doc.querySelector('.phone-bar');
      const br = B ? B.getBoundingClientRect() : null;
      const de = doc.documentElement;
      const bad = [];
      if (d.info().phone !== true) bad.push('phone mode went off');
      if (!one || !(tab === 'instrument' ? one.id.startsWith('instrument') : one.id === tab)) bad.push('shown: ' + list.map((/** @type {any} */ x) => x.id).join(','));
      else if (!one.max) bad.push(one.id + ' is not maximised');
      if (!dr || !fr || Math.abs(fr.width - dr.width) > 1.5 || Math.abs(fr.height - dr.height) > 1.5 || Math.abs(fr.left - dr.left) > 1.5 || Math.abs(fr.top - dr.top) > 1.5) bad.push('the window does not fill the desk: ' + box('.win:not([hidden])') + ' on ' + box('.desk'));
      if (!br || Math.abs(br.bottom - fh) > 1.5 || Math.abs(br.width - fw) > 1.5) bad.push('the phone bar is not along the foot: ' + box('.phone-bar'));
      if (de.scrollWidth > de.clientWidth || de.scrollHeight > de.clientHeight || fwin.scrollX || fwin.scrollY) bad.push('the page scrolls ' + de.scrollWidth + 'x' + de.scrollHeight);
      const back = fw === 390;
      if (back && (box('.topbar') !== start.top || box('.phone-bar') !== start.bar || box('.desk') !== start.desk)) bad.push('not back where it was: ' + box('.topbar') + ' / ' + box('.phone-bar') + ' / ' + box('.desk') + ' (was ' + start.top + ' / ' + start.bar + ' / ' + start.desk + ')');
      check('P phone mode, the ' + tab + ' tab, ' + (back ? 'turned back to ' : 'at ') + fw + ' x ' + fh, bad.length === 0, bad.join('; '));
    }
  }
  frame.remove();
}

main();
