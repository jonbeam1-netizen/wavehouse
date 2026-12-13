// Play check for item 146, the pad's Drum picker, driven with real pointer and key events through
// the input layer (tools/playcheck/hand.js):
//   - every drum type has a kind of the Browser's Drum hits headings, and sits under exactly one
//   - the Drum box next to the pad's name opens the picker on the kind of sound the pad plays (a kick
//     pad of the Trap kit on Kicks, Trap first; the Crash pad of the All-round kit on Crashes,
//     All-round first), the pad's drum marked, the whole panel inside the game's window
//   - a click on a kind shows only that kind
//   - the search finds drums by name (808), Down in the search box steps to the next result (one
//     undo step), a click on a drum puts it on the pad with the same edit as the old Drum list
//     (paramSet of <pad>.type, one undo step) and closes the picker
//   - Escape (in the search box, and with a kind button focused) and a click beside it close it
//   - the arrows beside the box, and the wheel over it, step through the pad's kind without opening anything
// It does not prove how the picker looks or feels (pictures: tools/shots.html item146-*).

import { handPress, handKey } from './hand.js';

/**
 * @typedef {Object} Tools
 * @property {(name: string, pass: boolean, detail?: string) => void} check
 * @property {(ms: number) => Promise<void>} sleep
 * @property {(test: () => boolean, ms: number) => Promise<boolean>} until
 * @property {(d: any) => Promise<boolean>} shown
 */

/**
 * @param {any} win   the game's window
 * @param {any} d     its GAME.debug
 * @param {Tools} t
 * @returns {Promise<void>}
 */
export async function checkItem146(win, d, t) {
  const { check } = t;
  const P = 'item 146: ';
  try {
    await run(win, d, t, P);
  } catch (err) {
    check(P + 'the checks ran to the end', false, String(err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err).slice(0, 400));
  }
  d.act('cancel');
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
}

/**
 * @param {any} win
 * @param {any} d
 * @param {Tools} tools
 * @param {string} P
 * @returns {Promise<void>}
 */
async function run(win, d, tools, P) {
  const { check, sleep, until, shown } = tools;
  const doc = win.document;
  const defs = d.defs();
  const types = defs.drums.types;
  const kinds = (defs.sounds && defs.sounds.kinds) || [];

  // ---- every drum type has a kind, under exactly one heading ----
  const noKind = types.filter((/** @type {any} */ x) => !kinds.some((/** @type {any} */ k) => k.id === x.kind));
  check(P + 'every drum type (' + types.length + ') has a kind of the Drum hits headings', types.length > 250 && noKind.length === 0, noKind.map((/** @type {any} */ x) => x.id).slice(0, 10).join(' '));
  const under = kinds.map((/** @type {any} */ k) => types.filter((/** @type {any} */ x) => x.kind === k.id).length);
  check(P + 'every drum type sits under exactly one kind (the kinds add up to all of them)', under.reduce((a, b) => a + b, 0) === types.length && under.every((n) => n > 0), under.join(' '));

  // ---- a drum track on the Trap kit, its window open, pad 1 picked ----
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  d.act('newSong');
  await sleep(400);
  const song = () => d.song();
  const tid = song().trackOrder.find((/** @type {string} */ id) => song().tracks[id].kind === 'drums') || '';
  check(P + 'a new song has a drum track', !!tid);
  if (!tid) return;
  d.act('trackSelect', { id: tid });
  d.act('presetLoad', { id: 'trap-16' });
  d.windows.instrument(tid);
  await sleep(300);
  await shown(d);
  const pads = defs.drums.pads;
  const padAt = (/** @type {string} */ id) => pads.findIndex((/** @type {any} */ p) => p.id === id);
  const typeOf = (/** @type {number} */ pad) => Math.round(song().tracks[tid].params[pads[pad].id + '.type']);
  const kickPad = padAt('kick');
  d.act('padPlay', { pad: String(kickPad), track: tid });
  await shown(d);
  const visible = (/** @type {string} */ sel) => /** @type {HTMLElement|undefined} */ ([...doc.querySelectorAll(sel)].find((e) => e.getClientRects().length > 0));
  const isOpen = () => !!d.ui().drumPick && !!visible('.dpk-sheet');
  const box = () => visible('.drum-panel .pad-type .choice-name');
  const kindOn = () => { const b = visible('.dpk-kind.is-on'); return b ? b.dataset.kind || '' : ''; };
  const caps = () => [...doc.querySelectorAll('.dpk-list .dpk-cap')].map((e) => (e.textContent || '').trim());
  const listed = () => [...doc.querySelectorAll('.dpk-list .dpk-item')].map((e) => Number(/** @type {HTMLElement} */ (e).dataset.index));
  const marked = () => { const e = doc.querySelector('.dpk-list .dpk-item.is-current'); return e ? Number(/** @type {HTMLElement} */ (e).dataset.index) : -1; };

  // ---- open it from the Drum box ----
  const startType = typeOf(kickPad);
  const nameBox = box();
  check(P + 'the pad\'s Drum box shows, next to the pad\'s name', !!nameBox, 'no box');
  if (!nameBox) return;
  handPress(win, nameBox, { where: 'item 146 Drum box' });
  await until(isOpen, 2000);
  await shown(d);
  check(P + 'a click on the Drum box opens the Drum picker', isOpen(), JSON.stringify(d.ui().drumPick));
  check(P + 'on a kick pad of the Trap kit it opens on Kicks, Trap first, the pad\'s drum marked',
    kindOn() === 'kicks' && caps()[0] === 'Trap' && marked() === startType && types[startType].kind === 'kicks',
    kindOn() + ' | ' + caps().join(',') + ' | marked ' + marked() + ' pad ' + startType);
  check(P + 'it lists only kicks then', listed().length > 20 && listed().every((i) => types[i].kind === 'kicks'), listed().length + ' listed');
  const sheet = /** @type {HTMLElement} */ (visible('.dpk-sheet'));
  const r = sheet.getBoundingClientRect();
  check(P + 'the whole picker is inside the game\'s window', r.left >= 0 && r.top >= 0 && r.right <= win.innerWidth && r.bottom <= win.innerHeight,
    [r.left, r.top, r.right, r.bottom].map(Math.round).join(',') + ' in ' + win.innerWidth + 'x' + win.innerHeight);
  const search = /** @type {HTMLInputElement} */ (visible('.dpk-search'));
  check(P + 'its search box has the keyboard on opening', !!search && doc.activeElement === search);

  // ---- a kind ----
  const snares = visible('.dpk-kind[data-kind="snares"]');
  if (snares) handPress(win, snares, { where: 'item 146 Snares' });
  await shown(d);
  check(P + 'a click on Snares shows only snares, Trap first', kindOn() === 'snares' && listed().length > 10 && listed().every((i) => types[i].kind === 'snares') && caps()[0] === 'Trap',
    kindOn() + ' ' + listed().length + ' ' + caps().join(','));
  // Escape with a kind button focused (the keyboard's shortcut) closes it.
  if (snares) snares.focus();
  handKey(win, 'Escape');
  await until(() => !isOpen(), 2000);
  await shown(d);
  check(P + 'Escape closes it', !isOpen() && d.ui().drumPick === null);

  // ---- the search ----
  handPress(win, /** @type {HTMLElement} */ (box()), { where: 'item 146 Drum box again' });
  await until(isOpen, 2000);
  await shown(d);
  const field = /** @type {HTMLInputElement} */ (visible('.dpk-search'));
  field.focus();
  field.value = '808';
  field.dispatchEvent(new win.Event('input', { bubbles: true }));
  await shown(d);
  const found = listed();
  const names = found.map((i) => types[i].name);
  check(P + 'the search finds drums by name: 808 gives the 808s', found.length >= 3 && names.every((n) => n.toLowerCase().includes('808')) && names.includes('Kick B (punchy 808)'), names.join(', '));
  field.value = 'crashes cinematic';
  field.dispatchEvent(new win.Event('input', { bubbles: true }));
  await shown(d);
  check(P + 'the search finds by kind and style together ("crashes cinematic": the 3 Cinematic crashes)', listed().length === 3 && listed().every((i) => types[i].kind === 'crashes' && types[i].style === 'Cinematic'),
    listed().map((i) => types[i].name).join(', '));
  field.value = '808';
  field.dispatchEvent(new win.Event('input', { bubbles: true }));
  await shown(d);

  // Down in the search box: the next drum of the results on the pad, the picker stays open.
  const order = listed();
  const before = typeOf(kickPad);
  const at = order.indexOf(before);
  const want = at < 0 ? order[0] : order[(at + 1) % order.length];
  handKey(win, 'ArrowDown');
  await shown(d);
  check(P + 'Down in the search box puts the next result on the pad, the picker stays open', typeOf(kickPad) === want && isOpen() && marked() === want,
    before + ' -> ' + typeOf(kickPad) + ' (wanted ' + want + ')');
  // Undo waits while a list is open (as everywhere): close it, undo, open it again on the search.
  d.act('cancel');
  await shown(d);
  d.act('undo');
  await shown(d);
  check(P + 'that step is one undo step', typeOf(kickPad) === before, String(typeOf(kickPad)));
  handPress(win, /** @type {HTMLElement} */ (box()), { where: 'item 146 Drum box after the undo' });
  await until(isOpen, 2000);
  await shown(d);
  const field2 = /** @type {HTMLInputElement} */ (visible('.dpk-search'));
  field2.value = '808';
  field2.dispatchEvent(new win.Event('input', { bubbles: true }));
  await shown(d);

  // A click on a drum: the pad takes it (the old Drum list's edit), the picker closes.
  const punchy = types.findIndex((/** @type {any} */ x) => x.name === 'Kick B (punchy 808)' && x.style === 'Trap');
  const item = visible('.dpk-item[data-index="' + punchy + '"]');
  if (item) handPress(win, item, { where: 'item 146 a drum' });
  await shown(d);
  check(P + 'a click on a drum puts it on the pad and closes the picker', typeOf(kickPad) === punchy && !isOpen(), typeOf(kickPad) + ' ' + punchy);
  check(P + 'the box shows the picked drum', (box()?.textContent || '').includes('Kick B'), box()?.textContent || '');
  d.act('undo');
  await shown(d);
  check(P + 'the pick is one undo step: one undo puts the drum back', typeOf(kickPad) === before, String(typeOf(kickPad)));

  // ---- a click beside it closes it ----
  handPress(win, /** @type {HTMLElement} */ (box()), { where: 'item 146 Drum box, third time' });
  await until(isOpen, 2000);
  const back = /** @type {HTMLElement} */ (visible('.dpk-pop .choice-backdrop'));
  const sr = /** @type {HTMLElement} */ (visible('.dpk-sheet')).getBoundingClientRect();
  // A point beside the panel: below it if there is room, else above it.
  const y = sr.bottom + 12 < win.innerHeight ? sr.bottom + 8 : sr.top - 8;
  if (back) handPress(win, back, { x: sr.left + 20, y, where: 'item 146 beside the picker' });
  await until(() => !isOpen(), 2000);
  await shown(d);
  check(P + 'a click beside it closes it (the pad keeps its drum)', !isOpen() && typeOf(kickPad) === before);

  // ---- Escape in the search box ----
  handPress(win, /** @type {HTMLElement} */ (box()), { where: 'item 146 Drum box, fourth time' });
  await until(isOpen, 2000);
  await shown(d);
  const f2 = visible('.dpk-search');
  if (f2) f2.focus();
  handKey(win, 'Escape');
  await until(() => !isOpen(), 2000);
  await shown(d);
  check(P + 'Escape in the search box closes it', !isOpen());

  // ---- the arrows beside the box: the next kick, nothing opens ----
  const next = /** @type {HTMLElement|undefined} */ ([...doc.querySelectorAll('.drum-panel .pad-type .choice-step')].find((e) => e.getClientRects().length > 0 && /** @type {HTMLElement} */ (e).dataset.dir === '1'));
  const t0 = typeOf(kickPad);
  if (next) handPress(win, next, { where: 'item 146 next arrow' });
  await shown(d);
  const t1 = typeOf(kickPad);
  check(P + 'the › beside the box puts the next kick on the pad without opening anything', t1 !== t0 && types[t1].kind === 'kicks' && !isOpen(), t0 + ' -> ' + t1);
  d.act('undo');
  await shown(d);
  // The wheel over the box: up is the next drum of the kind (as on the other boxes), down goes back.
  const wb = /** @type {HTMLElement} */ (box());
  const wr = wb.getBoundingClientRect();
  const wheel = (/** @type {number} */ dy) => wb.dispatchEvent(new win.WheelEvent('wheel', { deltaY: dy, deltaMode: 0, clientX: wr.left + 4, clientY: wr.top + wr.height / 2, bubbles: true, cancelable: true, view: win }));
  const w0 = typeOf(kickPad);
  wheel(-100);
  await shown(d);
  const w1 = typeOf(kickPad);
  wheel(100);
  await shown(d);
  check(P + 'the wheel over the box steps through the kicks (up: on, down: back), nothing opens', w1 !== w0 && types[w1].kind === 'kicks' && typeOf(kickPad) === w0 && !isOpen(), w0 + ' -> ' + w1 + ' -> ' + typeOf(kickPad));
  d.act('undo');
  d.act('undo');
  await shown(d);

  // ---- the Crash pad of the All-round kit ----
  d.act('presetLoad', { id: 'allround-16' });
  const crashPad = padAt('cymbal');
  d.act('padPlay', { pad: String(crashPad), track: tid });
  await shown(d);
  handPress(win, /** @type {HTMLElement} */ (box()), { where: 'item 146 Drum box of the Crash pad' });
  await until(isOpen, 2000);
  await shown(d);
  check(P + 'on the Crash pad of the All-round kit it opens on Crashes, All-round first, the pad\'s drum marked',
    kindOn() === 'crashes' && caps()[0] === 'All-round' && marked() === typeOf(crashPad),
    kindOn() + ' | ' + caps().join(',') + ' | ' + marked() + ' / ' + typeOf(crashPad));
  d.act('cancel');
  await shown(d);
}
