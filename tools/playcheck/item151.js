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
    cap('synth').scrollIntoView({ block: 'center' });
    await shown(d);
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

// Item 144, the new kits' layered drum sounds in the Browser's Drum hits, driven with real presses
// and a real drag:
//   - every layered drum type of the new kits (data/drumRecipes) is one Browser drum hit, under the
//     heading of its kind and the caption of its style; the old hits stand last, under "Older sounds"
//   - every kind folds to its heading (all folded for a new player), so the list is short; a press on
//     a heading opens it (its sounds by style, in the styles' order), kept on this PC; a press folds it
//   - the search finds a drum hit by its name, kind and style ("trap kick") and opens the kinds it
//     finds sounds in
//   - a press on a new drum hit plays it (the preview count and level move; the speakers stay silent)
//   - one dropped on a kit's pad row: that pad plays it (one undo step); the load button gives it to
//     the selected kit's picked pad; on a sampler (dropped on empty space) it is that sampler's sound
// It does not prove how anything looks or sounds.

/**
 * @param {any} win
 * @param {any} d
 * @param {{check: (name: string, pass: boolean, detail?: string) => void, sleep: (ms: number) => Promise<void>,
 *          until: (test: () => boolean, ms: number) => Promise<boolean>, shown: (d: any) => Promise<boolean>,
 *          press: (win: any, el: Element) => void}} t
 * @returns {Promise<void>}
 */
export async function checkItem144(win, d, t) {
  const { check, sleep, until, shown, press } = t;
  const doc = win.document;
  const P = 'item 144: ';
  const SET_KEY = 'wavehouse.v' + SAVE_VERSION;
  const keptSet = win.localStorage.getItem(SET_KEY);
  const keptKinds = (d.ui().drumKindsOpen || []).slice();
  const keptFolded = d.ui().browserFolded.slice();
  try {
    await run();
  } catch (err) {
    check(P + 'the checks ran to the end', false, String(err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err).slice(0, 400));
  }
  d.act('browserSearch', { id: 'bank', value: '' });
  for (const id of new Set([...keptKinds, ...(d.ui().drumKindsOpen || [])])) if (keptKinds.includes(id) !== d.ui().drumKindsOpen.includes(id)) d.act('browserKind', { id });
  for (const id of FIRST) if (d.ui().browserFolded.includes(id) !== keptFolded.includes(id)) d.act('browserFold', { id });
  if (keptSet === null) win.localStorage.removeItem(SET_KEY); else win.localStorage.setItem(SET_KEY, keptSet);
  await shown(d);

  /** @returns {Promise<void>} */
  async function run() {
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
    d.act('cancel');
    d.act('newSong');
    await sleep(400);
    if (!d.ui().browserOpen) d.act('paneToggle', { id: 'browser' });
    if (d.ui().browserFolded.includes('bank')) d.act('browserFold', { id: 'bank' });
    d.act('browserSearch', { id: 'bank', value: '' });
    for (const id of (d.ui().drumKindsOpen || []).slice()) d.act('browserKind', { id });
    await shown(d);
    const defs = d.defs();
    const ui = () => d.ui();
    const song = () => d.song();
    const sec = /** @type {HTMLElement} */ (doc.querySelector('.browser-pane .browser-sec-bank'));
    /** @param {string} sel @returns {HTMLElement[]} */
    const visible = (sel) => /** @type {HTMLElement[]} */ ([...sec.querySelectorAll(sel)].filter((e) => e.getClientRects().length > 0));
    /** @param {string} kind @returns {HTMLElement|null} */
    const head = (kind) => /** @type {HTMLElement|null} */ (sec.querySelector('.browser-kind-head[data-id="' + kind + '"]'));
    const saved = () => { try { return JSON.parse(win.localStorage.getItem(SET_KEY) || '{}').browserKindsOpen; } catch (e) { return null; } };

    // ---- every new drum type is a Browser drum hit, under its kind and style
    const layered = defs.drums.types.filter((/** @type {any} */ x) => x.style && x.style !== 'old' && defs.drums.styles.some((/** @type {any} */ s) => s.id === x.style));
    const styleName = (/** @type {string} */ id) => { const s = defs.drums.styles.find((/** @type {any} */ x) => x.id === id); return s ? s.name : ''; };
    let wrong = [];
    for (const x of layered) {
      const el = sec.querySelector('.sound-item[data-id="bank:drum-' + x.id + '"]');
      const box = el ? el.closest('.browser-kind-box') : null;
      const kindHead = box ? box.previousElementSibling : null;
      const list = el ? el.closest('.sound-list') : null;
      const cap = list ? list.previousElementSibling : null;
      const ok = !!el && !!kindHead && /** @type {any} */ (kindHead).dataset.id === x.kind && !!cap && cap.classList.contains('browser-style-sub') && cap.textContent === styleName(x.style)
        && !!defs.sounds.byId['drum-' + x.id] && defs.sounds.byId['drum-' + x.id].browserOnly === true;
      if (!ok) wrong.push(x.id);
    }
    check(P + 'every layered drum sound of the new kits (' + layered.length + ') is a Browser drum hit, under the heading of its kind and the caption of its style',
      layered.length === 254 && wrong.length === 0, wrong.slice(0, 8).join(' '));
    const old = defs.sounds.list.filter((/** @type {any} */ s) => s.group === 'Drums' && !s.browserOnly);
    wrong = old.filter((/** @type {any} */ s) => {
      const el = sec.querySelector('.sound-item[data-id="bank:' + s.id + '"]');
      const list = el ? el.closest('.sound-list') : null;
      const cap = list ? list.previousElementSibling : null;
      return !cap || cap.textContent !== 'Older sounds' || list.nextElementSibling !== null;
    }).map((/** @type {any} */ s) => s.id);
    check(P + 'the ' + old.length + ' older drum hits stand last in their kind, under "Older sounds"', old.length >= 20 && wrong.length === 0, wrong.join(' '));
    check(P + 'the sampler\'s own sound list keeps its short list (the new drum hits are in the Browser only)',
      defs.sounds.list.filter((/** @type {any} */ s) => !s.browserOnly).length === defs.sounds.list.length - layered.length);

    // ---- folded by kind
    sec.scrollIntoView({ block: 'start' });
    await shown(d);
    const heads = visible('.browser-kind-head');
    const oneShots = defs.sounds.list.filter((/** @type {any} */ s) => !s.kind).length;
    check(P + 'all kinds start folded: ' + heads.length + ' headings with a count, and only the one-shots\' sounds show (not ' + defs.sounds.list.length + ' lines)',
      heads.length === (defs.sounds.kinds || []).length && heads.every((h) => /· \d+$/.test(h.textContent || '') && h.getAttribute('aria-expanded') === 'false')
      && visible('.sound-item[data-id^="bank:"]').length === oneShots, JSON.stringify({ heads: heads.length, shown: visible('.sound-item[data-id^="bank:"]').length, oneShots }));
    const kicks = head('kicks');
    if (kicks) { kicks.scrollIntoView({ block: 'start' }); press(win, kicks); }
    await shown(d);
    const kickSounds = defs.sounds.list.filter((/** @type {any} */ s) => s.kind === 'kicks');
    const shownNow = visible('.sound-item[data-id^="bank:"]').filter((e) => !!e.closest('.browser-kind-box'));
    const caps = visible('.browser-style-sub').map((e) => e.textContent);
    const wantCaps = [...defs.drums.styles.filter((/** @type {any} */ s) => s.id !== 'old' && kickSounds.some((/** @type {any} */ k) => k.style === s.id)).map((/** @type {any} */ s) => s.name), 'Older sounds'];
    check(P + 'a press on "Kicks" opens it: its ' + kickSounds.length + ' sounds under their styles, in the styles\' order, Older sounds last; kept on this PC',
      !!kicks && kicks.getAttribute('aria-expanded') === 'true' && shownNow.length === kickSounds.length && caps.join() === wantCaps.join() && JSON.stringify(saved()) === '["kicks"]',
      JSON.stringify({ shown: shownNow.length, caps, saved: saved() }));
    check(P + 'the Kicks heading says how many it holds', !!kicks && (kicks.textContent || '').endsWith('· ' + kickSounds.length), kicks ? kicks.textContent || '' : '');

    // ---- search by name, kind and style
    const box = /** @type {HTMLInputElement} */ (sec.querySelector('.sound-search'));
    box.focus();
    box.value = 'trap snare';
    box.dispatchEvent(new win.Event('input', { bubbles: true }));
    await shown(d);
    const found = visible('.sound-item[data-id^="bank:"]').map((e) => (e.dataset.id || '').slice(5));
    const trapSnares = defs.sounds.list.filter((/** @type {any} */ s) => s.style === 'Trap' && s.kind === 'snares').map((/** @type {any} */ s) => s.id);
    check(P + 'the search "trap snare" shows the Trap snares (their kind opened by the search), and nothing else',
      found.length > 0 && found.length === trapSnares.length && found.every((id) => trapSnares.includes(id)) && (head('snares') || { getAttribute: () => '' }).getAttribute('aria-expanded') === 'true',
      JSON.stringify({ found: found.slice(0, 8), want: trapSnares.length }));
    box.value = '';
    box.dispatchEvent(new win.Event('input', { bubbles: true }));
    box.blur();
    await shown(d);
    check(P + 'the search cleared: Snares folded again, Kicks still open', !!head('snares') && head('snares').getAttribute('aria-expanded') === 'false' && !!kicks && kicks.getAttribute('aria-expanded') === 'true');

    // ---- a press plays it
    const hitId = 'bank:drum-tr-kick-a';
    const hit = /** @type {HTMLElement|null} */ (sec.querySelector('.sound-item[data-id="' + hitId + '"]'));
    const hash0 = d.hash();
    const count0 = d.meter().previews || 0;
    if (hit) { hit.scrollIntoView({ block: 'center' }); await shown(d); press(win, hit); }
    let peak = 0;
    const heard = await until(() => { const m = d.meter(); peak = Math.max(peak, m.previewPeak || 0); return (m.previews || 0) > count0 && peak > 0.0005; }, 8000);
    await shown(d);
    check(P + 'a press on a new drum hit (Trap\'s Kick A) plays it (the preview count and level move), lit while heard; the speakers stay silent; the song unchanged',
      !!hit && heard && d.outputPeakNow() === 0 && d.hash() === hash0, JSON.stringify({ hit: !!hit, previews: d.meter().previews, peak, out: d.outputPeakNow() }));
    await sleep(1800);

    // ---- dropped on a kit's pad row
    const drums = song().trackOrder.find((/** @type {string} */ id) => song().tracks[id].kind === 'drums') || '';
    d.windows.show('sequencer');
    d.windows.max('sequencer');
    if (drums && !ui().seqKitOpen.has(drums)) d.act('seqFold', { id: drums });
    await sleep(200);
    await shown(d);
    const padIx = 2;
    const pad = defs.drums.pads[padIx];
    const row = /** @type {HTMLElement|undefined} */ ([...doc.querySelectorAll('.seq-name-row')].find((e) => /** @type {any} */ (e).dataset.dropZone === 'pad:' + drums + ':' + padIx));
    if (hit) hit.scrollIntoView({ block: 'center' });
    await shown(d);
    const tracksBefore = song().trackOrder.length;
    if (row && hit) {
      const r0 = hit.getBoundingClientRect();
      const rr = row.getBoundingClientRect();
      const root = doc.getElementById('game') || doc.body;
      const ev = (/** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ buttons) =>
        new win.PointerEvent(type, { clientX: x, clientY: y, button: 0, buttons, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true });
      const x0 = r0.left + r0.width / 2; const y0 = r0.top + r0.height / 2;
      const x1 = rr.left + rr.width * 0.6; const y1 = rr.top + rr.height / 2;
      hit.dispatchEvent(ev('pointerdown', x0, y0, 1));
      for (const f of [0.1, 0.5, 0.9, 1]) { root.dispatchEvent(ev('pointermove', x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, 1)); await sleep(40); }
      root.dispatchEvent(ev('pointerup', x1, y1, 0));
      await sleep(150);
    }
    const got = drums ? song().tracks[drums].padSounds[pad.id] : null;
    const onPad = !!got && got.kind === 'builtin' && got.id === 'drum-tr-kick-a' && song().trackOrder.length === tracksBefore;
    d.act('undo');
    await sleep(50);
    check(P + 'a new drum hit dropped on a kit\'s pad row: that pad plays it (no new instrument); one undo takes it back',
      !!row && !!hit && onPad && !song().tracks[drums].padSounds[pad.id], JSON.stringify({ row: !!row, hit: !!hit, got, n: song().trackOrder.length }));

    // ---- the load button: onto the selected kit's picked pad
    d.act('trackSelect', { id: drums });
    d.windows.hide('sequencer');
    if (hit) hit.scrollIntoView({ block: 'center' });
    await shown(d);
    const loadBtn = /** @type {HTMLElement|null} */ (hit && hit.parentElement ? hit.parentElement.querySelector('.sound-load') : null);
    if (loadBtn) press(win, loadBtn);
    await shown(d);
    const picked = ui().pad[drums] || 0;
    const onPicked = drums ? song().tracks[drums].padSounds[defs.drums.pads[picked].id] : null;
    check(P + 'the load button beside a new drum hit gives it to the selected kit\'s picked pad', !!loadBtn && !!onPicked && onPicked.id === 'drum-tr-kick-a', JSON.stringify(onPicked));
    if (onPicked) d.act('undo');

    // ---- on empty space: a new sampler with it
    const before = song().trackOrder.length;
    d.act('soundDrop', { sound: hitId, zone: 'sequencer' });
    await shown(d);
    const added = song().trackOrder.length === before + 1 ? song().tracks[song().trackOrder[song().trackOrder.length - 1]] : null;
    check(P + 'dropped on the sequencer\'s empty space it is a new sampler playing that drum hit', !!added && added.kind === 'sampler' && !!added.sound && added.sound.id === 'drum-tr-kick-a',
      JSON.stringify(added ? { kind: added.kind, sound: added.sound } : null));
    if (added) d.act('undo');
    await shown(d);
    check(P + 'the speakers stay silent (muted)', d.outputPeakNow() === 0, String(d.outputPeakNow()));
  }
}

// Item 143, the Browser's sound filters as small chips in one box (Kind: All, ★, Bass ...; Style:
// All, Trap ...), driven with real presses:
//   - both rows sit in one box in the Synth sounds section, each led by its word; every chip is
//     whole inside the box (nothing cut off), no two chips overlap, and the box is short (at most
//     two lines of chips per row at the play check's size)
//   - the chip that is on is marked (aria-selected, the accent look); a press on Bass shows only
//     the basses, Trap then only the trap basses, ★ only the favourites; All and All give every
//     synth sound again (the same filter as before, ui.presetTag / ui.presetGenre)
// It does not prove how anything looks.

/**
 * @param {any} win
 * @param {any} d
 * @param {{check: (name: string, pass: boolean, detail?: string) => void, sleep: (ms: number) => Promise<void>,
 *          until: (test: () => boolean, ms: number) => Promise<boolean>, shown: (d: any) => Promise<boolean>,
 *          press: (win: any, el: Element) => void}} t
 * @returns {Promise<void>}
 */
export async function checkItem143(win, d, t) {
  const { check, shown, press } = t;
  const doc = win.document;
  const P = 'item 143: ';
  const keptTag = d.ui().presetTag;
  const keptGenre = d.ui().presetGenre;
  const keptFolded = d.ui().browserFolded.slice();
  try {
    await run();
  } catch (err) {
    check(P + 'the checks ran to the end', false, String(err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err).slice(0, 400));
  }
  d.act('tabSelect', { group: 'presetTag', id: keptTag || '' });
  d.act('tabSelect', { group: 'presetGenre', id: keptGenre || '' });
  for (const id of FIRST) if (d.ui().browserFolded.includes(id) !== keptFolded.includes(id)) d.act('browserFold', { id });
  await shown(d);

  /** @returns {Promise<void>} */
  async function run() {
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
    d.act('cancel');
    if (!d.ui().browserOpen) d.act('paneToggle', { id: 'browser' });
    if (d.ui().browserFolded.includes('synth')) d.act('browserFold', { id: 'synth' });
    d.act('browserSearch', { id: 'bank', value: '' });
    d.act('presetSearch', { value: '' });
    d.act('tabSelect', { group: 'presetTag', id: '' });
    d.act('tabSelect', { group: 'presetGenre', id: '' });
    await shown(d);
    const sec = /** @type {HTMLElement} */ (doc.querySelector('.browser-pane .browser-sec-synth'));
    const kinds = /** @type {HTMLElement} */ (sec.querySelector('.has-filter-chips > .sound-kinds:not(.sound-styles)'));
    const styles = /** @type {HTMLElement} */ (sec.querySelector('.has-filter-chips > .sound-styles'));
    check(P + 'the Synth sounds section has the two filter rows as chips, each led by its word (Kind, Style)', !!kinds && !!styles
      && (kinds.querySelector('.sound-filter-label') || { textContent: '' }).textContent === 'Kind' && (styles.querySelector('.sound-filter-label') || { textContent: '' }).textContent === 'Style');
    if (!kinds || !styles) return;
    kinds.scrollIntoView({ block: 'start' });
    await shown(d);
    const chips = /** @type {HTMLElement[]} */ ([...kinds.querySelectorAll('.tab'), ...styles.querySelectorAll('.tab')]);
    const kr = kinds.getBoundingClientRect();
    const sr = styles.getBoundingClientRect();
    const box = { left: Math.min(kr.left, sr.left), right: Math.max(kr.right, sr.right), top: kr.top, bottom: sr.bottom };
    const rects = chips.map((c) => c.getBoundingClientRect());
    const out = chips.filter((c, i) => rects[i].left < box.left - 0.5 || rects[i].right > box.right + 0.5 || rects[i].top < box.top - 0.5 || rects[i].bottom > box.bottom + 0.5 || c.scrollWidth > c.clientWidth + 1)
      .map((c) => c.textContent);
    let overlap = '';
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i]; const b = rects[j];
      if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) overlap += chips[i].textContent + '/' + chips[j].textContent + ' ';
    }
    check(P + 'every chip (' + chips.length + ') is whole inside the filter box, and no two overlap', out.length === 0 && overlap === '', JSON.stringify({ out, overlap }));
    const lines = (/** @type {HTMLElement} */ row) => new Set([...row.querySelectorAll('.tab')].map((c) => Math.round(c.getBoundingClientRect().top))).size;
    const tall = Math.round(box.bottom - box.top);
    const chipH = rects[0] ? rects[0].height : 0;
    check(P + 'the box is short: at most two lines of chips per row here (' + lines(kinds) + ' and ' + lines(styles) + ', ' + tall + ' px high)',
      lines(kinds) <= 2 && lines(styles) <= 2 && tall < chipH * 6.5, JSON.stringify({ kinds: lines(kinds), styles: lines(styles), tall, chipH }));

    // The filters still filter.
    const synthList = d.defs().presets.synth;
    const shownIds = () => [...sec.querySelectorAll('.sound-item')].filter((e) => /** @type {HTMLElement} */ (e).getClientRects().length > 0).map((e) => /** @type {HTMLElement} */ (e).dataset.id || '');
    const chip = (/** @type {HTMLElement} */ row, /** @type {string} */ id) => /** @type {HTMLElement} */ (row.querySelector('.tab[data-id="' + id + '"]'));
    const allOn = chip(kinds, '').getAttribute('aria-selected') === 'true' && chip(styles, '').getAttribute('aria-selected') === 'true' && chip(kinds, '').classList.contains('is-selected');
    check(P + 'at first All and All are on (marked), and every synth sound shows', allOn && shownIds().length === synthList.length, shownIds().length + ' of ' + synthList.length);
    press(win, chip(kinds, 'bass'));
    await shown(d);
    const basses = synthList.filter((/** @type {any} */ p) => p.tag === 'bass').map((/** @type {any} */ p) => p.id);
    const s1 = shownIds();
    check(P + 'a press on the Bass chip: only the basses show, and Bass is the chip that is on', d.ui().presetTag === 'bass' && s1.length === basses.length && s1.every((id) => basses.includes(id))
      && chip(kinds, 'bass').getAttribute('aria-selected') === 'true' && chip(kinds, '').getAttribute('aria-selected') === 'false', s1.length + ' of ' + basses.length);
    press(win, chip(styles, 'trap'));
    await shown(d);
    const trapBass = synthList.filter((/** @type {any} */ p) => p.tag === 'bass' && p.genre === 'trap').map((/** @type {any} */ p) => p.id);
    const s2 = shownIds();
    check(P + 'then Trap: only the trap basses show', d.ui().presetGenre === 'trap' && s2.length === trapBass.length && trapBass.length > 0 && s2.every((id) => trapBass.includes(id)), s2.length + ' of ' + trapBass.length);
    const dnb = chip(styles, 'dnb');
    check(P + 'the Drum & bass chip says D&B, and its full name is kept for the hint and readers', !!dnb && dnb.textContent === 'D&B' && dnb.getAttribute('aria-label') === 'Drum & bass');
    press(win, chip(kinds, '*fav'));
    await shown(d);
    const favs = (d.ui().synthUi && d.ui().synthUi.favourites) || [];
    const s3 = shownIds();
    check(P + 'a press on ★: only the favourites (of the trap style) show', d.ui().presetTag === '*fav' && s3.every((id) => favs.includes(id)), JSON.stringify({ shown: s3.length, favs: favs.length }));
    press(win, chip(kinds, ''));
    press(win, chip(styles, ''));
    await shown(d);
    check(P + 'All and All again: every synth sound shows', d.ui().presetTag === '' && d.ui().presetGenre === '' && shownIds().length === synthList.length, String(shownIds().length));
  }
}
