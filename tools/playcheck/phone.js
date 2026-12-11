// Item 64 (phone mode, part 2): the game started with ?phone=1 in frames of a phone's and a tablet's
// size (390 x 844 upright, 844 x 390 on its side, 768 x 1024), driven with taps (touch pointer events
// and the click a tap makes) on the real screens:
//   - phone mode is on, the phone bar shows six tabs, the tray is left out
//   - each tab shows its window alone, maximised over the whole desk (the Browser tab: the sound
//     browser over the desk), and the top bar, the desk and the phone bar never move or change size
//   - the page never scrolls sideways; everything that can be pressed on screen is either in view
//     and on top where it is, or inside a box that scrolls to it ("reachable")
//   - the phone bar's tabs, the top bar's buttons and the sequencer's step rows are at least
//     about 40 px; no text in the top bar, the phone bar and the window's tool row is under 12 px
//   - 390 x 844 only: the sticky Ctrl makes a tap on the piano roll's empty space draw a box (no
//     note) until it is tapped off, and a tap on a mixer light carry Ctrl; Copy, Paste and Dup
//     buttons on the piano roll's and the playlist's tool rows copy, paste and duplicate
// It proves what the layout and the input layer do, not how anything feels on a real phone.

/**
 * @param {{check: (name: string, pass: boolean, detail?: string) => void, sleep: (ms: number) => Promise<void>,
 *          until: (test: () => boolean, ms: number) => Promise<boolean>}} t
 * @returns {Promise<void>}
 */
export async function checkPhone(t) {
  for (const [w, h, full] of /** @type {[number, number, boolean][]} */ ([[390, 844, true], [844, 390, false], [768, 1024, false]])) {
    try {
      await atSize(t, w, h, full);
    } catch (err) {
      t.check('item 64 (phone ' + w + 'x' + h + '): the checks ran to the end', false, String(err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err).slice(0, 400));
    }
  }
}

/** The tabs of the phone bar and the window each shows ('' = the sound browser over the desk). */
const TABS = [['sequencer', 'sequencer'], ['pianoroll', 'pianoroll'], ['playlist', 'playlist'], ['mixer', 'mixer'], ['instrument', 'instrument'], ['browser', '']];

/**
 * @param {{check: (name: string, pass: boolean, detail?: string) => void, sleep: (ms: number) => Promise<void>,
 *          until: (test: () => boolean, ms: number) => Promise<boolean>}} t
 * @param {number} W
 * @param {number} H
 * @param {boolean} full   also the sticky keys and the copy buttons
 * @returns {Promise<void>}
 */
async function atSize(t, W, H, full) {
  const { check, sleep, until } = t;
  const P = 'item 64 (phone ' + W + 'x' + H + '): ';
  const frame = document.createElement('iframe');
  frame.style.cssText = 'width:' + W + 'px;height:' + H + 'px;border:0;position:absolute;left:-3000px;top:0';
  frame.src = '../index.html?mute=1&phone=1';
  document.body.appendChild(frame);
  await new Promise((r) => frame.addEventListener('load', r, { once: true }));
  const win = /** @type {any} */ (frame.contentWindow);
  /** @type {string[]} */
  const errors = [];
  win.addEventListener('error', (/** @type {any} */ e) => errors.push('error: ' + (e.message || e)));
  win.addEventListener('unhandledrejection', (/** @type {any} */ e) => errors.push('rejection: ' + (e.reason && e.reason.message ? e.reason.message : e.reason)));
  const warn = win.console.error.bind(win.console);
  win.console.error = (/** @type {any[]} */ ...args) => { errors.push('console.error: ' + args.map(String).join(' ').slice(0, 300)); warn(...args); };
  try {
    if (!(await until(() => !!(win.GAME && win.GAME.debug && win.GAME.debug.act), 15000))) { check(P + 'the game starts', false); return; }
    const d = win.GAME.debug;
    const doc = /** @type {Document} */ (win.document);
    d.act('newSong');
    await sleep(600);
    await until(() => d.drawn(), 5000);
    const ui = () => d.ui();
    const song = () => d.song();
    const shown = async () => { await sleep(60); await until(() => d.drawn(), 5000); };
    /** @param {Element|null} el @returns {boolean} */
    const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && win.getComputedStyle(el).visibility !== 'hidden'; };
    /** @param {string} sel @returns {DOMRect|null} */
    const rect = (sel) => { const el = doc.querySelector(sel); return el ? el.getBoundingClientRect() : null; };
    /** @param {DOMRect|null} r @returns {string} */
    const rk = (r) => (r ? [r.left, r.top, r.width, r.height].map((v) => Math.round(v)).join(',') : 'none');
    /**
     * A tap on a button: the touch pointer events, then the click the browser makes of a tap.
     * @param {Element} el
     * @returns {Promise<void>}
     */
    const tapBtn = async (el) => {
      const r = el.getBoundingClientRect();
      const o = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 31, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, button: 0, buttons: 1 };
      el.dispatchEvent(new win.PointerEvent('pointerdown', o));
      el.dispatchEvent(new win.PointerEvent('pointerup', Object.assign({}, o, { buttons: 0 })));
      /** @type {any} */ (el).click();
      await shown();
    };

    check(P + 'phone mode is on (from the address), the phone bar shows six tabs and the tray is left out',
      d.info().phone === true && doc.documentElement.classList.contains('is-phone') && doc.querySelectorAll('.phone-bar .phone-tab').length === 6
      && visible(doc.querySelector('.phone-bar')) && !visible(doc.querySelector('.tray')),
      JSON.stringify({ phone: d.info().phone, tabs: doc.querySelectorAll('.phone-bar .phone-tab').length }));

    // ---- every tab ----
    const top0 = rk(rect('.topbar'));
    const bar0 = rk(rect('.phone-bar'));
    const desk0 = rk(rect('.desk'));
    /** @type {string[]} */
    const bad = [];
    /** @type {string[]} */
    const moved = [];
    /** @type {string[]} */
    const scrolls = [];
    /** @type {string[]} */
    const unreachable = [];
    /** @type {string[]} */
    const small = [];
    /** @type {string[]} */
    const tinyText = [];
    for (const [tab, wid] of TABS) {
      const btn = doc.querySelector('.phone-tab[data-id="' + tab + '"]');
      if (!btn) { bad.push(tab + ': no tab'); continue; }
      await tapBtn(btn);
      await sleep(120);
      await shown();
      const list = d.windows.list().filter((/** @type {any} */ x) => x.shown);
      const D = rect('.desk');
      if (wid) {
        const one = list.length === 1 ? list[0] : null;
        const isRight = !!one && (wid === 'instrument' ? one.id.startsWith('instrument') : one.id === wid);
        const fr = one ? doc.querySelector('.win[data-win="' + one.id + '"]') : null;
        const F = fr ? fr.getBoundingClientRect() : null;
        const fills = !!F && !!D && Math.abs(F.left - D.left) < 1.5 && Math.abs(F.top - D.top) < 1.5 && Math.abs(F.width - D.width) < 1.5 && Math.abs(F.height - D.height) < 1.5;
        if (!isRight || !one.max || !fills || ui().phoneTab !== tab || !btn.classList.contains('is-on')) bad.push(tab + ': ' + JSON.stringify({ shown: list.map((/** @type {any} */ x) => x.id + (x.max ? '(max)' : '')), F: rk(F), D: rk(D), lit: btn.classList.contains('is-on') }));
      } else {
        const S = rect('.ws-side');
        const over = !!S && !!D && Math.abs(S.left - D.left) < 1.5 && Math.abs(S.width - D.width) < 1.5 && Math.abs(S.height - D.height) < 1.5;
        if (list.length !== 0 || !over || !visible(doc.querySelector('.browser-pane'))) bad.push(tab + ': ' + JSON.stringify({ shown: list.map((/** @type {any} */ x) => x.id), S: rk(S), D: rk(D) }));
      }
      if (rk(rect('.topbar')) !== top0 || rk(rect('.phone-bar')) !== bar0 || rk(D) !== desk0) moved.push(tab + ': top ' + rk(rect('.topbar')) + ' bar ' + rk(rect('.phone-bar')) + ' desk ' + rk(D));
      const de = doc.documentElement;
      if (de.scrollWidth > de.clientWidth + 0.5 || doc.body.scrollWidth > doc.body.clientWidth + 0.5 || win.scrollX !== 0) scrolls.push(tab + ': ' + de.scrollWidth + '>' + de.clientWidth);
      // Everything that can be pressed, in the top bar, the phone bar and the window (or the browser) on show.
      const scope = [doc.querySelector('.topbar'), doc.querySelector('.phone-bar'), wid ? doc.querySelector('.win:not([hidden])') : doc.querySelector('.ws-side')];
      for (const sc of scope) {
        if (!sc) continue;
        for (const el of sc.querySelectorAll('button, [data-control], [data-action], input, canvas')) {
          if (!visible(el) || el.closest('[hidden]')) continue;
          // Inside a menu that is closed, or a part laid out of sight on purpose: not on screen.
          const r = el.getBoundingClientRect();
          const cx = r.left + Math.min(r.width / 2, 8);
          const cy = r.top + Math.min(r.height / 2, 8);
          const inView = cx >= 0 && cy >= 0 && cx < win.innerWidth && cy < win.innerHeight;
          // Cut off by a box round it that does not scroll by itself (the playlist's names column:
          // it moves with the playlist's own scroll): fine when that box is on screen.
          let clipped = false;
          for (let p = el.parentElement; p && p !== doc.body; p = p.parentElement) {
            const cs = win.getComputedStyle(p);
            if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
            const pr = p.getBoundingClientRect();
            if (cx < pr.left || cx >= pr.right || cy < pr.top || cy >= pr.bottom) {
              // Not the window's own frame: a window too small for its parts is a fault.
              // A box that scrolls (the synth's panel on a small screen) is always fine.
              const scrollsBox = /(auto|scroll)/.test(cs.overflowX + cs.overflowY);
              clipped = (scrollsBox || !p.matches('.win, .win > *, .ws-side, .topbar, .topbar > *, .phone-bar')) && p.scrollHeight + p.scrollWidth > p.clientHeight + p.clientWidth
                && pr.bottom > 0 && pr.right > 0 && pr.top < win.innerHeight && pr.left < win.innerWidth;
              break;
            }
          }
          if (clipped) continue;
          if (inView) {
            const hit = doc.elementFromPoint(cx, cy);
            // Covered by something that is not itself, inside it, or round it (a label, a ring).
            if (hit && !(el === hit || el.contains(hit) || hit.contains(el) || (el.parentElement && el.parentElement.contains(hit) && el.closest('.knob, .fader, .numbox, .toggle, .tabs')))) {
              unreachable.push(tab + ': ' + describe(el) + ' under ' + describe(hit));
            }
          } else {
            // Out of sight: fine when a box round it scrolls.
            let p = el.parentElement;
            let scrolls2 = false;
            while (p && p !== doc.body) {
              const cs = win.getComputedStyle(p);
              if ((/(auto|scroll)/.test(cs.overflowX) && p.scrollWidth > p.clientWidth) || (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight)) { scrolls2 = true; break; }
              p = p.parentElement;
            }
            if (!scrolls2) unreachable.push(tab + ': ' + describe(el) + ' out of sight at ' + Math.round(r.left) + ',' + Math.round(r.top));
          }
        }
      }
      // Targets: the phone bar's tabs and the top bar's buttons.
      for (const el of doc.querySelectorAll('.phone-bar .phone-tab, .topbar .tbtn, .topbar .sticky-btn, .topbar .more-btn')) {
        if (!visible(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 38 || r.height < 38) small.push(describe(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
      }
      // Text: every visible text in the top bar, the phone bar and the window's tool row.
      const textScope = [doc.querySelector('.topbar'), doc.querySelector('.phone-bar'), ...doc.querySelectorAll('.win:not([hidden]) .pane-tools')];
      for (const sc of textScope) {
        if (!sc) continue;
        const walker = doc.createTreeWalker(sc, win.NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const el = n.parentElement;
          if (!el || !n.textContent || !n.textContent.trim() || !visible(el) || el.closest('[hidden]')) continue;
          const fs = parseFloat(win.getComputedStyle(el).fontSize);
          if (fs < 11.9) tinyText.push(tab + ': "' + n.textContent.trim().slice(0, 20) + '" ' + fs + 'px');
        }
      }
    }
    check(P + 'each tab shows its window alone, maximised over the whole desk (Browser: the sound browser over the desk), and lights', bad.length === 0, bad.slice(0, 4).join(' | '));
    check(P + 'switching tabs never moves or resizes the top bar, the desk or the phone bar', moved.length === 0, 'first ' + top0 + ' / ' + bar0 + ' / ' + desk0 + ' then ' + moved.slice(0, 3).join(' | '));
    check(P + 'the page never scrolls sideways on any tab', scrolls.length === 0, scrolls.join(' | '));
    check(P + 'everything that can be pressed is in view and on top, or in a box that scrolls to it (every tab)', unreachable.length === 0, unreachable.length + ': ' + unreachable.slice(0, 5).join(' | '));
    check(P + 'the phone bar\'s tabs and the top bar\'s buttons are at least 38 px each way', small.length === 0, [...new Set(small)].slice(0, 6).join(' | '));
    check(P + 'no text in the top bar, the phone bar or a window\'s tool row is under 12 px', tinyText.length === 0, [...new Set(tinyText)].slice(0, 6).join(' | '));

    // The sequencer's lines: a finger's height.
    await tapBtn(/** @type {Element} */ (doc.querySelector('.phone-tab[data-id="sequencer"]')));
    const rows = [...doc.querySelectorAll('.pane-sequencer .seq-name-track')].map((r) => Math.round(r.getBoundingClientRect().height));
    check(P + 'the sequencer\'s instrument lines (its step rows) are at least 38 px tall', rows.length > 0 && rows.every((h) => h >= 38), JSON.stringify(rows));

    // The More sheet opens with the rest of the top bar and closes again.
    const more = doc.querySelector('.topbar .more-btn');
    if (more) await tapBtn(more);
    const sheet = doc.querySelector('.more-sheet');
    const sheetOk = visible(sheet) && !!sheet && !!sheet.querySelector('.song-box') && !!sheet.querySelector('.rec-btn') && !!sheet.querySelector('.online-btn') && !!sheet.querySelector('.full-btn');
    const sr = sheet ? sheet.getBoundingClientRect() : null;
    const inside = !!sr && sr.left >= -0.5 && sr.right <= win.innerWidth + 0.5 && sr.bottom <= win.innerHeight + 0.5;
    d.act('cancel');
    await shown();
    check(P + 'More opens a sheet with the song, record, Online and fullscreen, inside the screen, and closes', sheetOk && inside && !visible(sheet), rk(sr));

    if (full) await sticky(t, P, win, d, doc, tapBtn, shown);

    // Back on the PC's way: nothing of the layout was kept.
    check(P + 'nothing threw and nothing was logged as an error', errors.length === 0, errors.slice(0, 4).join(' | '));
  } finally {
    frame.remove();
  }
}

/**
 * @param {Element|null} el
 * @returns {string}
 */
function describe(el) {
  if (!el) return 'nothing';
  const h = /** @type {HTMLElement} */ (el);
  const cls = typeof h.className === 'string' ? h.className.split(' ').slice(0, 2).join('.') : '';
  return h.tagName.toLowerCase() + (cls ? '.' + cls : '') + (h.dataset && h.dataset.action ? '[' + h.dataset.action + ']' : '') + (h.textContent ? '"' + h.textContent.trim().slice(0, 12) + '"' : '');
}

/**
 * The sticky keys and the copy buttons (390 x 844).
 * @param {{check: (name: string, pass: boolean, detail?: string) => void, sleep: (ms: number) => Promise<void>,
 *          until: (test: () => boolean, ms: number) => Promise<boolean>}} t
 * @param {string} P
 * @param {any} win
 * @param {any} d
 * @param {Document} doc
 * @param {(el: Element) => Promise<void>} tapBtn
 * @param {() => Promise<void>} shown
 * @returns {Promise<void>}
 */
async function sticky(t, P, win, d, doc, tapBtn, shown) {
  const { check, sleep } = t;
  const ui = () => d.ui();
  const song = () => d.song();
  const synth = song().trackOrder.find((/** @type {string} */ id) => song().tracks[id].kind === 'synth');
  d.act('trackSelect', { id: synth });
  await tapBtn(/** @type {Element} */ (doc.querySelector('.phone-tab[data-id="pianoroll"]')));
  d.act('tabSelect', { group: 'rollTool', id: 'draw' });
  const r0 = ui().roll;
  Object.assign(r0, { fit: null, scrollY: 72, scrollX: 0, zoomX: 30, rowH: 16, snap: 24, lastLength: 96, lastVel: 0.8, lastPan: 0, lastRelease: 1, lane: 'vel', chord: '', scaleSnap: false });
  r0.sel = new Set();
  d.act('viewChange', { view: 'roll', dx: 0, dy: 0, zoom: 1, anchor: 0 });
  await sleep(200);
  await shown();
  const el = /** @type {any} */ (doc.querySelector('.pane-pianoroll .roll-canvas'));
  const root = doc.getElementById('game');
  if (!el || !root) { check(P + 'the piano roll shows', false); return; }
  const css = win.getComputedStyle(doc.documentElement);
  const rem = parseFloat(css.fontSize) || 16;
  const px = (/** @type {string} */ name) => { const v = css.getPropertyValue(name).trim(); const n = parseFloat(v); return v.endsWith('rem') ? n * rem : n; };
  const keysW = Math.round(px('--roll-keys-w'));
  const rulerH = Math.round(px('--roll-ruler-h'));
  const notes = () => { const p = song().patterns[ui().patternId]; const part = p && p.parts[synth]; return part ? Object.values(part.notes) : []; };
  /** @param {number} step @param {number} pitch @returns {{x: number, y: number}} */
  const at = (step, pitch) => {
    const r = el.getBoundingClientRect();
    const v = ui().roll;
    return { x: r.left + keysW + (step - v.scrollX) * v.zoomX, y: r.top + rulerH + (Math.round(v.scrollY) - pitch + 0.5) * Math.max(1, Math.round(v.rowH)) };
  };
  const tev = (/** @type {string} */ type, /** @type {{x: number, y: number}} */ p) => new win.PointerEvent(type, {
    clientX: p.x, clientY: p.y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1,
    pointerId: 11, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, width: 20, height: 20,
  });
  const tap = async (/** @type {{x: number, y: number}} */ p) => { el.dispatchEvent(tev('pointerdown', p)); await sleep(40); root.dispatchEvent(tev('pointerup', p)); await sleep(80); await shown(); };
  const before = notes().length;
  const ctrl = doc.querySelector('.topbar .sticky-btn[data-sticky="ctrl"]');
  if (!ctrl) { check(P + 'the sticky Ctrl shows', false); return; }
  await tapBtn(ctrl);
  const latched = d.sticky().ctrl === true && ui().sticky.ctrl === true && ctrl.classList.contains('is-on') && ctrl.getAttribute('aria-pressed') === 'true';
  await tap(at(2.3, 60));
  await sleep(300);
  const withCtrl = notes().length;
  await tapBtn(ctrl);
  const off = d.sticky().ctrl === false && !ctrl.classList.contains('is-on');
  await tap(at(6.3, 62));
  await sleep(300);
  check(P + 'the sticky Ctrl latches (lit), a tap on the piano roll\'s empty space then draws a box and adds no note (Ctrl + click); tapped off, a tap adds a note again',
    latched && withCtrl === before && off && notes().length === before + 1, JSON.stringify({ latched, before, withCtrl, off, after: notes().length }));

  // A latched Ctrl rides on a button's click too: a mixer strip's light (Ctrl + click solos).
  await tapBtn(/** @type {Element} */ (doc.querySelector('.phone-tab[data-id="mixer"]')));
  await tapBtn(ctrl);
  const light = doc.querySelector('.pane-mixer [data-action="stripLight"][data-mixer="1"]') || doc.querySelector('.pane-mixer [data-action="stripLight"]');
  if (light) /** @type {any} */ (light).click();
  await shown();
  const last = d.lastActions(10).filter((/** @type {any} */ a) => a.type === 'stripLight').pop();
  await tapBtn(ctrl);
  check(P + 'with the sticky Ctrl latched, a tap on a mixer strip\'s light carries Ctrl (it solos); Ctrl is let go after',
    !!last && !!last.mods && last.mods.ctrl === true && d.sticky().ctrl === false, JSON.stringify(last ? last.mods : null));

  // Copy, Paste, Dup on the piano roll's tool row.
  await tapBtn(/** @type {Element} */ (doc.querySelector('.phone-tab[data-id="pianoroll"]')));
  const btn = (/** @type {string} */ pane, /** @type {string} */ action) => doc.querySelector('.pane-' + pane + ' .phone-edit [data-action="' + action + '"]');
  const rollBtns = ['copy', 'paste', 'duplicate'].map((a) => btn('pianoroll', a));
  d.act('selectAll');
  await shown();
  const n0 = notes().length;
  if (rollBtns[2]) await tapBtn(rollBtns[2]);
  const n1 = notes().length;
  if (rollBtns[0]) await tapBtn(rollBtns[0]);
  if (rollBtns[1]) await tapBtn(rollBtns[1]);
  const n2 = notes().length;
  check(P + 'the piano roll\'s tool row has Copy, Paste and Dup; Dup duplicates the picked notes, Copy then Paste pastes them',
    rollBtns.every((b) => !!b) && n0 > 0 && n1 === 2 * n0 && n2 > n1, JSON.stringify({ n0, n1, n2 }));

  // And on the playlist's.
  await tapBtn(/** @type {Element} */ (doc.querySelector('.phone-tab[data-id="playlist"]')));
  const plBtns = ['copy', 'paste', 'duplicate'].map((a) => btn('playlist', a));
  d.act('placePaint', { lane: 0, step: 0, gesture: 'phone1' });
  await shown();
  d.act('selectAll');
  await shown();
  const blocks = () => Object.keys(song().placements).length;
  const b0 = blocks();
  if (plBtns[2]) await tapBtn(plBtns[2]);
  const b1 = blocks();
  check(P + 'the playlist\'s tool row has Copy, Paste and Dup; Dup duplicates the picked blocks',
    plBtns.every((b) => !!b) && b0 > 0 && b1 === 2 * b0, JSON.stringify({ b0, b1 }));
}
