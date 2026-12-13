// Play check of the 0.010 fixes, with a real hand (tools/playcheck/hand.js): every press goes to
// what is on top at the point pressed, as a real mouse's does, so a layer lying over a button or a
// part that hides under the pointer shows here. The bugs these cases stand for were found only with
// a real mouse in the 0.010 check (archive/notes/check-0.010.md):
//   1  the envelope's, the LFO's and the curve's ⋯ menu: opened by a press, closed by Escape and by
//      a press beside it; nothing is left over that takes the clicks
//   2  the synth's Effects page: + Add opens its list, a press on an entry adds that effect
//   3  a macro's name: the pointer comes over it (the name hides, the value shows), a double-click
//      there opens the box; a long name is cut, the knob keeps its width (4)
//   6  Shift + Alt + click on the ring itself switches the route one way / both ways
//   7  a press on the empty part of a source tab picks that tab
//   8  the LFO Rate knob's menu in Tempo mode names the length
//  12  (item 137) a list inside a switched-off block opens on top and takes a press
//  14  (item 136) the ring shows the route's depth while the pointer is on it (the hand's hover look)
// Item 13 (135, My sounds keeps drawn curves) is checked in page.js batch 3, where My sounds is.
// It does not prove how anything looks or feels: that is seen in the real game.

import { handPress, handMove, handKey, handLeave, topAt, nameOf } from './hand.js';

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
export async function checkRealHand(win, d, t) {
  const { check, sleep, shown } = t;
  const P = 'real hand (0.010): ';
  try {
    await run();
  } catch (err) {
    check(P + 'the checks ran to the end', false, String(err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err).slice(0, 400));
  }
  d.act('cancel');
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);

  async function run() {
    const doc = win.document;
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
    d.act('cancel');
    d.act('newSong');
    await sleep(500);
    const song = () => d.song();
    const tid = song().trackOrder.find((/** @type {string} */ id) => song().tracks[id].kind === 'synth') || '';
    const tr = () => song().tracks[tid];
    const su = () => d.ui().synthUi;
    d.windows.instrument(tid);
    d.act('tabSelect', { group: 'synthPage', id: 'sound' });
    await sleep(300);
    await shown(d);
    const seen = (/** @type {Element|null} */ e) => !!e && e.getClientRects().length > 0;
    const first = (/** @type {string} */ sel) => [...doc.querySelectorAll(sel)].find(seen) || null;
    const folded = () => !!doc.querySelector('.is-fold-band');
    /** Shows a zone's tab (and opens the zone when the band is folded to its tabs). @param {string} zone @param {number} id */
    const tab = async (zone, id) => {
      d.act('bandTab', { zone, id: String(id) });
      await shown(d);
      const open = doc.querySelector('.mz-' + zone + '.is-open');
      if (folded() && !open) d.act('bandTab', { zone, id: String(id), fold: '1' });
      await shown(d);
    };
    /** A press with a real hand; '' when the element was on top. @param {Element} el @param {any} [o] */
    const press = (el, o) => handPress(win, el, Object.assign({ where: 'real hand' }, o || {}));
    /** Shows a page of the synth window ('sound' = Osc, 'fx' = Effects). @param {string} id */
    const pageTab = async (id) => {
      d.act('tabSelect', { group: 'synthPage', id });
      await shown(d);
      return su().page === id;
    };
    /**
     * A press on a point of the synth window away from the open list or menu (what lies there takes it).
     * @param {string} popSel   the open list or menu
     */
    const pressBeside = async (popSel) => {
      const w = first('.win .synth-panel, .win .inst-window') || first('.win');
      const r = /** @type {Element} */ (w).getBoundingClientRect();
      const pop = first(popSel);
      const pr = pop ? pop.getBoundingClientRect() : null;
      const away = (/** @type {number} */ px, /** @type {number} */ py) => !pr || px < pr.left - 20 || px > pr.right + 20 || py < pr.top - 20 || py > pr.bottom + 20;
      const spots = [[r.left + 12, r.top + r.height * 0.35], [r.right - 12, r.top + r.height * 0.35], [r.left + r.width / 2, r.top + 40]];
      const spot = spots.find((p) => away(p[0], p[1])) || spots[0];
      const x = spot[0];
      const y = spot[1];
      const top = topAt(win, x, y);
      if (top) handPress(win, top, { x, y });
      await shown(d);
      return top;
    };

    // ---- 1: the ⋯ menus of the envelope, the LFO and the curve
    for (const [zone, label] of [['env', 'envelope'], ['lfo', 'LFO'], ['note', 'curve']]) {
      await tab(zone, 0);
      const btn = first('.mz-' + zone + ' [data-action="bandMenu"]');
      if (!btn) { check(P + 'the ' + label + '\'s ⋯ button shows', false); continue; }
      const open = () => !!su().bandMenu && !!first('.band-menu-pop');
      const n1 = press(btn);
      await shown(d);
      const opened = open();
      handKey(win, 'Escape');
      await shown(d);
      const escClosed = !open();
      press(btn);
      await shown(d);
      const again = open();
      const beside = await pressBeside('.band-menu-pop');
      const besideClosed = !open();
      // Nothing left that takes the clicks: the ⋯ button is on top at its middle again, and works.
      const n2 = press(btn);
      await shown(d);
      const third = open();
      handKey(win, 'Escape');
      await shown(d);
      check(P + 'the ' + label + '\'s ⋯ menu opens with a press, Escape closes it, a press beside it closes it, and the ⋯ button works again after',
        n1 === '' && opened && escClosed && again && besideClosed && n2 === '' && third && !open(),
        JSON.stringify({ n1, opened, escClosed, again, beside: nameOf(beside), besideClosed, n2, third }));
    }

    // ---- 7: the empty part of a source tab
    await tab('note', 0);
    const noteTab = [...doc.querySelectorAll('.mod-band .src-tab')].filter(seen).find((e) => /Note/.test(e.textContent || ''));
    if (noteTab) {
      const r = noteTab.getBoundingClientRect();
      const name = /** @type {Element} */ (noteTab.querySelector('.src-tab-name'));
      handPress(win, name, { x: r.left + 3, y: r.top + r.height / 2, where: 'Note tab, empty left part' });
      await shown(d);
      check(P + 'a press on the empty part of the Note tab (left of its word) picks the Note tab', su().noteTab === 1, 'noteTab ' + su().noteTab);
      await tab('note', 0);
    } else check(P + 'the Note tab shows', false);

    // ---- 3 and 4: a macro's name, by a real pointer, and a long name
    const knob = /** @type {HTMLElement|null} */ (first('.macro-cell .knob[data-param="macro3"]'));
    const nameEl = knob ? knob.querySelector('.knob-name') : null;
    if (knob && nameEl) {
      const cells0 = [...doc.querySelectorAll('.macro-cell')].filter(seen).map((c) => { const r = c.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width)].join(','); }).join(' ');
      const kw0 = Math.round(knob.getBoundingClientRect().width);
      const r = nameEl.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      // Under the pointer the knob is :hover: its name hides and its value shows in that place
      // (view/widgets/widgets.css); the hand gives it that look (hand.js).
      const under = handMove(win, x, y);
      await shown(d);
      const v0 = tr().params.macro3;
      for (let i = 0; i < 2; i++) { handPress(win, under || nameEl, { x, y, detail: i + 1 }); await sleep(30); }
      await shown(d);
      const box = /** @type {HTMLInputElement|null} */ (first('.macro-rename[data-macro="macro3"]'));
      check(P + 'the pointer over Macro 3 (its name hides, its value shows) and a double-click there opens the box to type its name; the macro keeps its value',
        !!box && su().macroRename === 'macro3' && tr().params.macro3 === v0, JSON.stringify({ under: nameOf(under), renaming: su().macroRename, box: !!box, v0, v: tr().params.macro3 }));
      if (box) {
        box.value = 'A rather long macro name';
        handKey(win, 'Enter');
        if (!doc.hasFocus()) box.dispatchEvent(new win.FocusEvent('focusout', { bubbles: true }));
        await shown(d);
        handLeave(win);
        await shown(d);
        const shownName = /** @type {HTMLElement} */ (knob.querySelector('.knob-name'));
        const cells1 = [...doc.querySelectorAll('.macro-cell')].filter(seen).map((c) => { const rr = c.getBoundingClientRect(); return [Math.round(rr.left), Math.round(rr.top), Math.round(rr.width)].join(','); }).join(' ');
        check(P + 'a long macro name is cut under its knob ("…"); the knob and every macro cell keep their place and width',
          !!tr().macroNames && tr().macroNames.macro3 === 'A rather long macro name' && shownName.scrollWidth > shownName.clientWidth
          && Math.round(knob.getBoundingClientRect().width) === kw0 && cells1 === cells0,
          JSON.stringify({ names: tr().macroNames, cut: shownName.scrollWidth + '>' + shownName.clientWidth, kw0, kw: Math.round(knob.getBoundingClientRect().width), same: cells1 === cells0 }));
        d.act('undo');
        await shown(d);
      }
    } else check(P + 'Macro 3 shows', false);

    // ---- 6 and 14: a route on a knob; Shift + Alt + click on the ring; the ring's depth text
    const PARAM = 'osc1.pan';
    d.store.request({ op: 'modAdd', trackId: tid, mod: { id: 'rh-r', source: 'lfo1', target: PARAM, amount: 0.3, way: 'one' } });
    d.act('tabSelect', { group: 'oscTab', id: '0' });
    await shown(d);
    const pan = /** @type {HTMLElement|null} */ (first('.knob[data-param="' + PARAM + '"]'));
    if (pan) {
      const hit = pan.querySelector('.knob-ringhit');
      const dial = /** @type {Element} */ (pan.querySelector('.knob-dial')).getBoundingClientRect();
      const css = win.getComputedStyle(doc.documentElement);
      const ringR = parseFloat(css.getPropertyValue('--knob-ring-r')) || 21;
      const x = dial.left + dial.width / 2;
      const y = dial.top + dial.height / 2 - ringR * dial.width / 48;
      const onRing = topAt(win, x, y) === hit;
      const way0 = (tr().mods.find((/** @type {any} */ m) => m.id === 'rh-r') || {}).way;
      if (hit) handPress(win, hit, { x, y, mods: { shiftKey: true, altKey: true }, where: 'ring' });
      await shown(d);
      const way1 = (tr().mods.find((/** @type {any} */ m) => m.id === 'rh-r') || {}).way;
      check(P + 'Shift + Alt + click on the ring itself switches the route from one way to both ways', onRing && way0 === 'one' && way1 !== 'one', JSON.stringify({ onRing, way0, way1 }));
      const depth = pan.querySelector('.knob-depth');
      handMove(win, x, y + 1);
      const vis = (/** @type {string} */ sel) => { const e = pan.querySelector(sel); return e ? win.getComputedStyle(e).visibility : 'none'; };
      const onIt = { depth: vis('.knob-depth'), value: vis('.knob-value'), name: vis('.knob-name') };
      handLeave(win);
      const offIt = vis('.knob-depth');
      check(P + 'item 136: the pointer on the ring shows the route\'s depth ("+30%") in the value\'s place; away from it, the depth is not shown',
        !!depth && (depth.textContent || '').trim() === '+30%' && onIt.depth === 'visible' && onIt.value === 'hidden' && onIt.name === 'hidden' && offIt === 'hidden',
        JSON.stringify({ depth: depth && depth.textContent, onIt, offIt }));
    } else check(P + 'Osc 1\'s Pan knob shows', false);

    // ---- 8: the LFO Rate knob's menu in Tempo mode
    await tab('lfo', 0);
    d.act('paramChange', { target: { scope: tid, param: 'lfo1.sync' }, value: 1, phase: 'end', gesture: 'rh-sync' });
    await shown(d);
    const lenKnob = /** @type {HTMLElement|null} */ (first('.mz-lfo .knob[data-scope^="len:"]'));
    if (lenKnob) {
      const r = lenKnob.getBoundingClientRect();
      lenKnob.dispatchEvent(new win.MouseEvent('contextmenu', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 2, bubbles: true, cancelable: true }));
      await shown(d);
      const title = first('.ctl-menu .ctl-title');
      const text = title ? (title.textContent || '').replace(/\s+/g, ' ').trim() : '';
      const sheet = first('.ctl-menu');
      const all = sheet ? (sheet.textContent || '').replace(/\s+/g, ' ') : '';
      check(P + 'the LFO Rate knob\'s right-click menu in Tempo mode names the length ("1/4"), not a place in a list', /1\/4/.test(text) && !/VALUE|Value \d/.test(text) && !/Start value \d+\b(?!\/)/.test(all),
        text + ' | ' + all.slice(0, 120));
      handKey(win, 'Escape');
      await shown(d);
    } else check(P + 'the LFO Rate knob shows in Tempo mode', false);
    d.act('undo');
    await shown(d);

    // ---- 12 (item 137): a list inside a switched-off block
    if (tr().params['osc2.on'] !== 0) d.act('paramChange', { target: { scope: tid, param: 'osc2.on' }, value: 0, phase: 'end', gesture: 'rh-off' });
    d.act('tabSelect', { group: 'oscTab', id: '1' });
    await shown(d);
    const tableName = first('.blk-osc2.is-off .blk-bar .choice .choice-name');
    if (tableName) {
      const n0 = press(tableName);
      await shown(d);
      const items = [...doc.querySelectorAll('.choice.is-open .choice-list button, .choice.is-open .choice-list [data-action]')].filter(seen);
      const pick = items[2] || null;
      const t0 = tr().params['osc2.table'];
      const n1 = pick ? press(pick) : 'no entry';
      await shown(d);
      check(P + 'item 137: Osc 2 switched off, its wavetable list opens on top and a press on an entry picks it', n0 === '' && n1 === '' && tr().params['osc2.table'] !== t0 && !first('.choice.is-open'),
        JSON.stringify({ n0, n1, t0, t: tr().params['osc2.table'], items: items.length }));
      d.act('undo');
      await shown(d);
    } else check(P + 'item 137: Osc 2 shows switched off', false, String(tr().params['osc2.on']));
    d.act('tabSelect', { group: 'oscTab', id: '0' });

    // ---- 2: the Effects page's + Add list
    const onFx = await pageTab('fx');
    const add = first('.fxl-add');
    if (onFx && add) {
      const n0 = press(add);
      await shown(d);
      const opened = d.ui().fxAddOpen === tid;
      const rev = first('.fxl-pop .fx-type[data-kind="reverb"]');
      const before = tr().effects.length;
      const n1 = rev ? press(rev) : 'no Reverb entry';
      await shown(d);
      const added = tr().effects.length === before + 1 && tr().effects[tr().effects.length - 1].type === 'reverb';
      press(add);
      await shown(d);
      const beside = await pressBeside('.fxl-pop .fx-types');
      const closed = d.ui().fxAddOpen === '';
      check(P + 'the Effects page: + Add opens its list, a press on Reverb adds a Reverb, a press beside the list closes it',
        n0 === '' && opened && n1 === '' && added && closed && tr().effects.length === before + 1, JSON.stringify({ n0, opened, n1, added, beside: nameOf(beside), closed, before, n: tr().effects.length }));
      d.act('undo');
      await shown(d);
    } else check(P + 'the Effects page and its + Add show', false, JSON.stringify({ onFx, add: !!add }));
    await pageTab('sound');
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);

    // ---- item 138: the ⋯ on a pattern in the playlist's pattern list opens the pattern's menu
    // (the whole row is a drag handle and held the press, so the click went to the row: it only
    // picked the pattern). The hand sends the rest of a held press where the page holds it.
    d.act('patternNew');
    await shown(d);
    d.windows.show('playlist');
    await shown(d);
    const rows = [...doc.querySelectorAll('.pat-list .pat-row')].filter(seen);
    const row = rows.find((r) => !r.classList.contains('is-picked')) || null;
    const more = row ? row.querySelector('.pat-more') : null;
    if (row && more) {
      const id = /** @type {HTMLElement} */ (row).dataset.id || '';
      const picked0 = d.ui().patternId;
      const n0 = press(more);
      await shown(d);
      const menu = d.ui().patMenu;
      const opened = !!menu && menu.id === id && menu.from === 'list' && !!first('.pat-menu, .pat-list .is-menu');
      handKey(win, 'Escape');
      await shown(d);
      check(P + 'item 138: a press on a pattern\'s ⋯ in the playlist\'s pattern list opens that pattern\'s menu (and Escape closes it)',
        n0 === '' && opened && d.ui().patMenu === null, JSON.stringify({ n0, menu, opened, picked0, picked: d.ui().patternId, closed: d.ui().patMenu === null }));
      // The row itself still picks the pattern with a press.
      const row2 = first('.pat-list .pat-row[data-id="' + id + '"]');
      const name = row2 ? row2.querySelector('.pat-name') || row2 : row;
      const n1 = press(name);
      await shown(d);
      check(P + 'item 138: a press on the pattern row (its name) still picks the pattern', n1 === '' && d.ui().patternId === id, JSON.stringify({ n1, id, picked: d.ui().patternId }));
    } else check(P + 'item 138: the playlist\'s pattern list shows a second pattern with its ⋯', false, String(rows.length));
    d.act('undo');
    await shown(d);
    d.windows.hide('playlist');

    // ---- item 139: a list in a mixer effect's own window opens on a press, whole (not cut off by
    // the window), and a press on its last entry picks it
    d.windows.show('mixer');
    await shown(d);
    d.act('slotPick', { mixer: '1', slot: '0' });
    await shown(d);
    d.act('slotPut', { kind: 'delay' });
    await sleep(200);
    await shown(d);
    const delay = song().mixer[1].slots[0];
    const lenName = first('.fxw .choice .choice-name');
    if (delay && delay.type === 'delay' && lenName) {
      const n0 = press(lenName);
      await shown(d);
      const opened = !!first('.fxw .choice.is-open .choice-list');
      const entries = [...doc.querySelectorAll('.fxw .choice.is-open .choice-list .choice-item')].filter(seen);
      const last = entries[entries.length - 1] || null;
      const b0 = delay.params.beats;
      const n1 = last ? press(last) : 'no entry';
      await shown(d);
      const b1 = song().mixer[1].slots[0].params.beats;
      check(P + 'item 139: a press on the Length list of a Delay in its own effect window opens the list; its last entry is on screen and on top, and a press on it picks it',
        n0 === '' && opened && n1 === '' && b1 === entries.length - 1 && b1 !== b0 && !first('.fxw .choice.is-open'),
        JSON.stringify({ n0, opened, entries: entries.length, n1, b0, b1 }));
    } else check(P + 'item 139: a Delay in mixer track 1 opens in its own window with its Length list', false, JSON.stringify({ delay: delay && delay.type, len: !!lenName }));
    d.act('undo');
    d.act('undo');
    await shown(d);
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);

    // ---- item 140: as item 137, for the Arp (Setup page, the Arp off: its normal state) and for a
    // switched-off effect on the synth's Effects page: the list opens solid and on top, every entry
    // takes a press (the Arp's lower entries lay under the envelope and LFO strip)
    /** How see-through an element is drawn: the product of its own and every holder's opacity. @param {Element} e */
    const seeThrough = (e) => { let o = 1; for (let x = /** @type {Element|null} */ (e); x && x !== doc.documentElement; x = x.parentElement) o *= Number(win.getComputedStyle(x).opacity); return o; };
    d.windows.instrument(tid);
    await shown(d);
    await pageTab('setup');
    const chordName = [...doc.querySelectorAll('.arp-sec .choice')].filter(seen).map((c) => c.querySelector('.choice-name')).filter(Boolean)
      .find((n) => /chord/i.test((/** @type {Element} */ (n).closest('.choice') || n).textContent || '')) || null;
    const arpOff = !!first('.arp-sec.is-off');
    if (chordName && arpOff) {
      const c0 = tr().arp.chord;
      /** @type {any[]} */
      const got = [];
      for (const at of [9, 20]) {
        const n0 = press(/** @type {Element} */ (chordName));
        await shown(d);
        const items = [...doc.querySelectorAll('.arp-sec .choice.is-open .choice-item')].filter(seen);
        const it = items[at] || null;
        const alpha = it ? Math.round(seeThrough(it) * 100) / 100 : 0;
        const n1 = it ? press(it) : 'no entry ' + at;
        await shown(d);
        got.push({ at, n0, n1, alpha, chord: tr().arp.chord, items: items.length });
      }
      check(P + 'item 140: the Arp off on the Setup page: its Chord list opens solid and on top; "Major 7th" and the last chord, under where the strip is, each take a press',
        got.every((g) => g.n0 === '' && g.n1 === '' && g.alpha === 1 && g.chord === g.at) && tr().arp.chord !== c0, JSON.stringify({ c0, got }));
      d.act('undo');
      d.act('undo');
      await shown(d);
    } else check(P + 'item 140: the Arp shows off on the Setup page with its Chord list', false, JSON.stringify({ chord: !!chordName, arpOff }));
    d.act('fxAdd', { chain: tid, kind: 'delay' });
    d.act('fxAdd', { chain: tid, kind: 'reverb' });
    await shown(d);
    const dl = tr().effects[tr().effects.length - 2];
    d.store.request({ op: 'fxSet', trackId: tid, fxId: dl.id, key: 'on', value: false });
    await pageTab('fx');
    const offLen = first('.fx.is-off .choice .choice-name');
    if (dl && dl.type === 'delay' && offLen) {
      const n0 = press(offLen);
      await shown(d);
      const items = [...doc.querySelectorAll('.fx.is-off .choice.is-open .choice-item')].filter(seen);
      const it = items[items.length - 1] || null;
      const alpha = it ? Math.round(seeThrough(it) * 100) / 100 : 0;
      const n1 = it ? press(it) : 'no entry';
      await shown(d);
      const fx = tr().effects.find((/** @type {any} */ f) => f.id === dl.id);
      check(P + 'item 140: a switched-off Delay on the Effects page: its Length list opens solid and over the Reverb below, and its last entry takes a press',
        n0 === '' && n1 === '' && alpha === 1 && !!fx && fx.params.beats === items.length - 1, JSON.stringify({ n0, n1, alpha, items: items.length, beats: fx && fx.params.beats }));
    } else check(P + 'item 140: a switched-off Delay shows on the Effects page with its Length list', false, JSON.stringify({ dl: dl && dl.type, len: !!offLen }));
    for (let i = 0; i < 4; i++) d.act('undo');
    await shown(d);
    await pageTab('sound');
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);

    // ---- item 141: the piano roll's Tools menu: a press on the middle of "Up" (Strum) strums the
    // chord up and leaves the strength as it was (the strength box lay over "Up" and took the press)
    d.act('trackSelect', { id: tid });
    for (const [i, p] of [60, 64, 67].entries()) d.act('rollAdd', { pitch: p, start: 0, gesture: 'rh141-' + i });
    await shown(d);
    d.windows.show('pianoroll');
    await shown(d);
    d.act('rollMenu', { page: 'tools' });
    await shown(d);
    const upBtn = [...doc.querySelectorAll('.roll-menu .pill-btn')].filter(seen).find((b) => (b.textContent || '').trim() === 'Up') || null;
    const pid = d.ui().patternId;
    const starts = () => { const part = song().patterns[pid] && song().patterns[pid].parts[tid]; return part ? Object.values(part.notes).map((/** @type {any} */ n) => n.start).sort((a, b) => a - b) : []; };
    if (upBtn) {
      const s0 = d.ui().roll.strum;
      const st0 = starts();
      const n0 = press(upBtn);
      await shown(d);
      const st1 = starts();
      check(P + 'item 141: a press on the middle of "Up" in the piano roll\'s Tools menu strums the chord up; the Strum strength stays',
        n0 === '' && d.ui().roll.strum === s0 && st0.join() === '0,0,0' && st1.length === 3 && st1[0] === 0 && st1[2] > st1[1] && st1[1] > 0,
        JSON.stringify({ n0, s0, s: d.ui().roll.strum, st0, st1 }));
      d.act('undo');
    } else check(P + 'item 141: the Tools menu shows its Up button', false);
    d.act('cancel');
    for (let i = 0; i < 3; i++) d.act('undo');
    await shown(d);
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  }
}
