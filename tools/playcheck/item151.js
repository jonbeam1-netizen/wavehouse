// Item 151, the Browser's sections in Jon's order, and dragged by their caption band into the
// player's own order, driven with real pointer events through the input layer:
//   - a new player sees My sounds, Built-in sounds, Synth sounds, Sampler presets, Drum kits, This
//     song's sounds, top to bottom, and no "Order" button in the Browser's head
//   - a drag of a caption band: while it moves every section shows as its band only, the dragged one
//     dims and the band under the pointer shows a line where it will land; let go, the section
//     stands there, the others move one place; nothing folds or opens; the song is unchanged
//   - the order is kept in the settings save on this PC and a fresh page (a reload) shows it
//   - Escape while dragging calls it off (the order stays)
//   - a press on a caption still folds and opens its section
//   - the "↺ Order" button shows once the order is not the first one; a press puts the first order
//     back and the button goes again
// It does not prove how anything looks.

import { defaultSettings } from '../../save.js';
import { SAVE_VERSION } from '../../version.js';

const FIRST = ['mine', 'bank', 'synth', 'smp', 'kits', 'own'];

/**
 * @param {any} win      the game's window
 * @param {any} d        its GAME.debug
 * @param {{check: (name: string, pass: boolean, detail?: string) => void, sleep: (ms: number) => Promise<void>,
 *          until: (test: () => boolean, ms: number) => Promise<boolean>, shown: (d: any) => Promise<boolean>,
 *          press: (win: any, el: Element) => void}} t
 * @returns {Promise<void>}
 */
export async function checkItem151(win, d, t) {
  const { check, sleep, until, shown, press } = t;
  const doc = win.document;
  const P = 'item 151: ';
  const SET_KEY = 'wavehouse.v' + SAVE_VERSION;
  const keptSet = win.localStorage.getItem(SET_KEY);
  const keptOrder = d.ui().browserOrder.slice();
  const keptFolded = d.ui().browserFolded.slice();
  const wasOpen = d.ui().browserOpen;
  try {
    await run();
  } catch (err) {
    check(P + 'the checks ran to the end', false, String(err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err).slice(0, 400));
  }
  // Put back the player's own order, folds and settings, through the same actions.
  if (d.ui().browserOrder.join() !== keptOrder.join()) {
    d.act('browserOrderReset', {});
    const order = FIRST.slice();
    keptOrder.forEach((id, i) => { const from = order.indexOf(id); if (from !== i) { d.act('itemDrop', { group: 'browser', id, index: i }); order.splice(i, 0, order.splice(from, 1)[0]); } });
  }
  for (const id of FIRST) if (d.ui().browserFolded.includes(id) !== keptFolded.includes(id)) d.act('browserFold', { id });
  if (keptSet === null) win.localStorage.removeItem(SET_KEY); else win.localStorage.setItem(SET_KEY, keptSet);
  if (!wasOpen && d.ui().browserOpen) d.act('paneToggle', { id: 'browser' });
  await shown(d);

  /** @returns {Promise<void>} */
  async function run() {
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
    d.act('cancel');
    // A new song (the title screen goes, the work space shows; ?only=item151 starts here).
    d.act('newSong');
    await sleep(400);
    if (!d.ui().browserOpen) d.act('paneToggle', { id: 'browser' });
    await shown(d);
    const body = /** @type {HTMLElement} */ (doc.querySelector('.browser-pane .browser-body'));
    /** @param {Document} [dc] @returns {string[]} the sections top to bottom on screen */
    const onScreen = (dc) => [...(dc || doc).querySelectorAll('.browser-pane .browser-body > .browser-section')].map((e) => /** @type {HTMLElement} */ (e).dataset.dragItem || '?');
    /** @param {string} id @returns {HTMLElement} */
    const sec = (id) => /** @type {HTMLElement} */ (doc.querySelector('.browser-pane .browser-body > .browser-section[data-drag-item="' + id + '"]'));
    /** @param {string} id @returns {HTMLElement} */
    const cap = (id) => /** @type {HTMLElement} */ (sec(id).querySelector(':scope > .browser-caption'));
    const reset = /** @type {HTMLElement} */ (doc.querySelector('.browser-pane .browser-order-reset'));
    const resetShows = () => !!reset && reset.getClientRects().length > 0;
    const saved = () => { try { return JSON.parse(win.localStorage.getItem(SET_KEY) || '{}').browserOrder; } catch (e) { return null; } };

    // The first order: what a new player gets (an empty kept order), and the screen shows it.
    if (d.ui().browserOrder.join() !== FIRST.join()) { d.act('browserOrderReset', {}); await shown(d); }
    const def = defaultSettings().browserOrder;
    check(P + 'a new player keeps no order of their own (the first order)', Array.isArray(def) && def.length === 0, JSON.stringify(def));
    check(P + 'the Browser shows My sounds, Built-in sounds, Synth sounds, Sampler presets, Drum kits, This song\'s sounds, top to bottom',
      onScreen().join() === FIRST.join(), onScreen().join());
    check(P + 'in the first order there is no "Order" button in the Browser\'s head', !!reset && !resetShows());

    // Every band is the handle its section is dragged by.
    const handles = FIRST.every((id) => sec(id) && cap(id).dataset.dragHandle === '1' && sec(id).dataset.dragGroup === 'browser' && cap(id).dataset.action === 'browserFold');
    check(P + 'each section\'s caption band both folds it (a press) and drags it (a drag)', handles);
    if (!handles) return;

    const songBefore = JSON.stringify(d.song());
    const foldedBefore = d.ui().browserFolded.slice().sort().join();
    const root = doc.getElementById('game') || doc.body;
    const ev = (/** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ buttons) =>
      new win.PointerEvent(type, { clientX: x, clientY: y, button: 0, buttons, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true });
    /** @param {Element} e @returns {{x: number, y: number}} */
    const mid = (e) => { const r = e.getBoundingClientRect(); return { x: r.left + Math.min(40, r.width / 2), y: r.top + r.height / 2 }; };

    // Drag "This song's sounds" (the last) by its band onto Built-in sounds (the second).
    body.scrollTop = body.scrollHeight;
    await shown(d);
    const a = mid(cap('own'));
    cap('own').dispatchEvent(ev('pointerdown', a.x, a.y, 1));
    root.dispatchEvent(ev('pointermove', a.x, a.y - 12, 1));
    root.dispatchEvent(ev('pointermove', a.x, a.y - 30, 1));
    await shown(d);
    const allBands = FIRST.every((id) => [...sec(id).children].every((c) => (c === cap(id)) === (c.getClientRects().length > 0)));
    check(P + 'while a section is dragged every section shows as its caption band only (all six in sight)', allBands && !!d.ui().browserDrag,
      JSON.stringify({ drag: d.ui().browserDrag, open: FIRST.filter((id) => [...sec(id).children].some((c) => c !== cap(id) && c.getClientRects().length > 0)) }));
    check(P + 'the dragged section dims', sec('own').classList.contains('is-dragged'));
    const b = mid(cap('bank'));
    root.dispatchEvent(ev('pointermove', b.x, b.y + 2, 1));
    root.dispatchEvent(ev('pointermove', b.x, b.y, 1));
    await shown(d);
    const line = sec('bank').classList.contains('is-drop-before') && win.getComputedStyle(sec('bank'), '::before').content !== 'none';
    const otherLines = FIRST.filter((id) => id !== 'bank' && (sec(id).classList.contains('is-drop-before') || sec(id).classList.contains('is-drop-after')));
    check(P + 'over Built-in sounds a line shows in the gap above it (where it will land), and nowhere else', line && otherLines.length === 0,
      JSON.stringify({ line, otherLines, drag: d.ui().browserDrag }));
    root.dispatchEvent(ev('pointerup', b.x, b.y, 0));
    await sleep(30);
    await shown(d);
    const moved = ['mine', 'own', 'bank', 'synth', 'smp', 'kits'];
    check(P + 'let go: This song\'s sounds stands second, the others moved down one', onScreen().join() === moved.join() && d.ui().browserOrder.join() === moved.join(), onScreen().join());
    check(P + 'after the drag every section is back as it was (open or folded), nothing dims, no line',
      d.ui().browserFolded.slice().sort().join() === foldedBefore && !d.ui().browserDrag && !doc.querySelector('.browser-pane .is-dragged, .browser-pane .is-drop-before, .browser-pane .is-drop-after'),
      JSON.stringify({ folded: d.ui().browserFolded, drag: d.ui().browserDrag }));
    check(P + 'the order is kept in the settings save on this PC', JSON.stringify(saved()) === JSON.stringify(moved), JSON.stringify(saved()));
    check(P + 'the "↺ Order" button now shows in the Browser\'s head', resetShows());

    // Escape while dragging calls it off.
    body.scrollTop = 0;
    await shown(d);
    const c = mid(cap('mine'));
    cap('mine').dispatchEvent(ev('pointerdown', c.x, c.y, 1));
    root.dispatchEvent(ev('pointermove', c.x, c.y + 14, 1));
    await shown(d);
    const kitsAt = mid(cap('kits'));
    root.dispatchEvent(ev('pointermove', kitsAt.x, kitsAt.y, 1));
    await shown(d);
    const wasDragging = !!d.ui().browserDrag;
    win.dispatchEvent(new win.KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }));
    root.dispatchEvent(ev('pointerup', kitsAt.x, kitsAt.y, 0));
    await sleep(30);
    await shown(d);
    check(P + 'Escape while dragging calls it off: the order stays', wasDragging && !d.ui().browserDrag && d.ui().browserOrder.join() === moved.join(),
      JSON.stringify({ wasDragging, order: d.ui().browserOrder }));

    // A press on a band still folds and opens it.
    const wasFolded = d.ui().browserFolded.includes('synth');
    press(win, cap('synth'));
    await shown(d);
    const nowFolded = d.ui().browserFolded.includes('synth');
    press(win, cap('synth'));
    await shown(d);
    check(P + 'a press on a caption band still folds or opens its section (and the next one undoes it)', nowFolded !== wasFolded && d.ui().browserFolded.includes('synth') === wasFolded
      && d.ui().browserOrder.join() === moved.join(), JSON.stringify({ wasFolded, nowFolded }));

    // A reload: a fresh page of the game reads the kept order.
    const frame = doc.createElement('iframe');
    frame.style.cssText = 'width:1200px;height:700px;border:0;position:absolute;left:-6000px;top:0';
    frame.src = new URL('index.html?mute=1', win.location.href).href;
    win.parent.document.body.appendChild(frame);
    const fresh = /** @type {any} */ (frame.contentWindow);
    const up = await until(() => !!(fresh.GAME && fresh.GAME.debug && fresh.GAME.debug.act && fresh.document.querySelector('.browser-pane .browser-body > .browser-section')), 20000);
    // Its title screen gives way to the song kept on this PC (Continue), as a player does.
    if (up) { fresh.GAME.debug.act('continueSong', {}); await sleep(400); }
    if (up && !fresh.GAME.debug.ui().browserOpen) fresh.GAME.debug.act('paneToggle', { id: 'browser' });
    if (up) await until(() => fresh.GAME.debug.drawn(), 5000);
    const freshOrder = up ? onScreen(fresh.document) : [];
    const freshButton = up ? fresh.document.querySelector('.browser-pane .browser-order-reset') : null;
    check(P + 'after a reload the Browser shows the order the player dragged (and the "↺ Order" button)', up && freshOrder.join() === moved.join() && !!freshButton && freshButton.getClientRects().length > 0,
      JSON.stringify({ up, freshOrder }));
    frame.remove();

    // Back to the first order with the button.
    press(win, reset);
    await shown(d);
    check(P + 'a press on "↺ Order" puts the first order back, keeps none of its own, and the button goes',
      onScreen().join() === FIRST.join() && d.ui().browserOrder.join() === FIRST.join() && JSON.stringify(saved()) === '[]' && !resetShows(),
      JSON.stringify({ screen: onScreen(), saved: saved() }));

    check(P + 'moving the sections never changes the song', JSON.stringify(d.song()) === songBefore);
    check(P + 'the speakers stay silent (muted)', d.outputPeakNow() === 0, String(d.outputPeakNow()));
  }
}
