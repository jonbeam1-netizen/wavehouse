// Item 92, the piano roll's mouse the FL way: every behaviour driven with real pointer, modifier-key
// and wheel events through the input layer, on a fresh song's synth in the real piano roll window.
//   - Draw tool: a click on a note grabs it and plays it (the synth's meter moves) without picking
//     it, and lets go of the picked notes; the Select tool picks it
//   - Shift + drag on empty space puts a note in and draws its length (one undo step)
//   - Ctrl + drag is a box that picks; Ctrl + Shift + drag adds to the picked notes
//   - Shift + drag on a note carries a copy (one undo step); of every picked note, and the copies
//     are the picked ones afterwards
//   - Shift or Ctrl pressed after the press locks a move to time or to pitch
//   - Alt + wheel over a note steps its velocity, Ctrl + Alt in small steps, a run of turns is one
//     undo step; Shift + Alt + wheel nudges it by the grid; Alt + wheel over empty space still
//     changes the row height
//   - a new note takes the velocity of the last note touched
//   - Ctrl + drag on the ruler picks the notes that start in the span; Ctrl + click on a key picks
//     every note of that pitch (Ctrl + Shift adds); a middle-drag on the keys changes the row height,
//     on the notes it still scrolls
//   - a double-click on a note opens the note properties box; its velocity knob dragged (real
//     pointer) changes the note, one undo takes it back, Reset puts back the values from when it
//     opened, Done closes it; two quick clicks on empty space draw a note and do not open the box
//   - a right press held still on empty space, then dragged across a note, slices it on the snap
//     (one undo step); a quick right-drag still rubs out what it passes
//   - both ends of a note not picked still resize (Jon's item 19); the hint words are fixed
// It does not prove how anything looks or feels.

/**
 * @param {any} win      the game's window
 * @param {any} d        its GAME.debug
 * @param {{check: (name: string, pass: boolean, detail?: string) => void, sleep: (ms: number) => Promise<void>,
 *          until: (test: () => boolean, ms: number) => Promise<boolean>, shown: (d: any) => Promise<boolean>,
 *          press: (win: any, el: Element) => void}} t
 * @returns {Promise<void>}
 */
export async function checkItem92Roll(win, d, t) {
  const { check, sleep, until, shown } = t;
  const doc = win.document;
  const P = 'item 92 (piano roll): ';
  try {
    await run();
  } catch (err) {
    check(P + 'the checks ran to the end', false, String(err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err).slice(0, 400));
  }

  async function run() {
    d.act('newSong');
    await sleep(500);
    const song = () => d.song();
    const ui = () => d.ui();
    const synth = song().trackOrder.find((/** @type {string} */ id) => song().tracks[id].kind === 'synth');
    d.act('trackSelect', { id: synth });
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
    d.windows.show('pianoroll');
    d.windows.max('pianoroll');
    d.act('tabSelect', { group: 'rollTool', id: 'draw' });
    const r0 = ui().roll;
    Object.assign(r0, { fit: null, scrollY: 72, scrollX: 0, zoomX: 30, rowH: 16, snap: 24, lastLength: 96, lastVel: 0.8, lastPan: 0, lastRelease: 1, lane: 'vel', chord: '', scaleSnap: false });
    r0.sel = new Set();
    d.act('viewChange', { view: 'roll', dx: 0, dy: 0, zoom: 1, anchor: 0 });
    await sleep(200);
    await shown(d);
    const el = /** @type {any} */ (doc.querySelector('.pane-pianoroll .roll-canvas'));
    if (!el) { check(P + 'the piano roll shows', false); return; }
    const root = doc.getElementById('game');
    const css = win.getComputedStyle(doc.documentElement);
    const rem = parseFloat(css.fontSize) || 16;
    const px = (/** @type {string} */ name) => { const v = css.getPropertyValue(name).trim(); const n = parseFloat(v); return v.endsWith('rem') ? n * rem : n; };
    const keysW = Math.round(px('--roll-keys-w'));
    const rulerH = Math.round(px('--roll-ruler-h'));

    /** @returns {any[]} the synth's notes in the picked pattern */
    const notes = () => { const p = song().patterns[ui().patternId]; const part = p && p.parts[synth]; return part ? Object.values(part.notes) : []; };
    /** @param {string} id @returns {any} */
    const note = (id) => notes().find((n) => n.id === id) || null;
    /**
     * A place on the roll: a step (from the pattern start) and a pitch.
     * @param {number} step
     * @param {number} pitch
     * @returns {{x: number, y: number}}
     */
    const at = (step, pitch) => {
      const r = el.getBoundingClientRect();
      const v = ui().roll;
      return { x: r.left + keysW + (step - v.scrollX) * v.zoomX, y: r.top + rulerH + (Math.round(v.scrollY) - pitch + 0.5) * Math.max(1, Math.round(v.rowH)) };
    };
    /** @param {number} pitch @returns {{x: number, y: number}} the key of a pitch at the side */
    const keyAt = (pitch) => ({ x: el.getBoundingClientRect().left + keysW / 2, y: at(0, pitch).y });
    /** @param {number} step @returns {{x: number, y: number}} the ruler above a step */
    const rulerAt = (step) => ({ x: at(step, 60).x, y: el.getBoundingClientRect().top + rulerH / 2 });

    const BTN = { left: [0, 1], middle: [1, 4], right: [2, 2] };
    // Two presses on the canvas closer than the double-click time are a double-click (the note
    // properties box): every press here waits that long after the last, unless it is meant as one.
    let lastDown = 0;
    const apart = async (/** @type {boolean} */ quick) => {
      const wait = lastDown + 400 - Date.now();
      if (!quick && wait > 0) await sleep(wait);
      lastDown = Date.now();
    };
    /**
     * A pointer event as the input layer hears it.
     * @param {string} type
     * @param {{x: number, y: number}} p
     * @param {'left'|'middle'|'right'} which
     * @param {any} [mods]   shiftKey, ctrlKey, altKey
     * @returns {any}
     */
    const pev = (type, p, which, mods) => new win.PointerEvent(type, Object.assign({
      clientX: p.x, clientY: p.y, button: BTN[which][0], buttons: type === 'pointerup' ? 0 : BTN[which][1],
      pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true,
    }, mods || {}));
    /**
     * A drag with the pointer: down at a, moves to b in a few steps (each move with its own keys
     * when given as a list), up at b.
     * @param {{x: number, y: number}} a
     * @param {{x: number, y: number}} b
     * @param {any} [mods]
     * @param {{which?: 'left'|'middle'|'right', hold?: number, moveMods?: any[], via?: {x: number, y: number}}} [o]
     * @returns {Promise<void>}
     */
    const drag = async (a, b, mods, o) => {
      const opt = o || {};
      const which = opt.which || 'left';
      await apart(false);
      el.dispatchEvent(pev('pointerdown', a, which, mods));
      if (opt.hold) await sleep(opt.hold);
      const path = opt.via ? [opt.via, b] : [{ x: a.x + (b.x - a.x) * 0.3, y: a.y + (b.y - a.y) * 0.3 }, { x: a.x + (b.x - a.x) * 0.7, y: a.y + (b.y - a.y) * 0.7 }, b];
      for (let i = 0; i < path.length; i++) {
        root.dispatchEvent(pev('pointermove', path[i], which, opt.moveMods ? opt.moveMods[Math.min(i, opt.moveMods.length - 1)] : mods));
        await sleep(30);
      }
      const upMods = opt.moveMods ? opt.moveMods[opt.moveMods.length - 1] : mods;
      root.dispatchEvent(pev('pointerup', b, which, upMods));
      await sleep(100);
      await shown(d);
    };
    /** @param {{x: number, y: number}} p @param {any} [mods] @param {boolean} [quick] the second click of a double-click @returns {Promise<void>} */
    const click = async (p, mods, quick) => {
      await apart(!!quick);
      el.dispatchEvent(pev('pointerdown', p, 'left', mods));
      root.dispatchEvent(pev('pointerup', p, 'left', mods));
      await sleep(quick === false ? 0 : 100);
      await shown(d);
    };
    /** @param {{x: number, y: number}} p @param {number} dy @param {any} [mods] @returns {Promise<void>} */
    const wheel = async (p, dy, mods) => {
      el.dispatchEvent(new win.WheelEvent('wheel', Object.assign({ deltaY: dy, deltaX: 0, deltaMode: 0, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true }, mods || {})));
      await sleep(40);
    };
    const pick = (/** @type {string[]} */ ids) => { ui().roll.sel = new Set(ids); d.act('viewChange', { view: 'roll', dx: 0, dy: 0, zoom: 1, anchor: 0 }); };
    const picked = () => [...ui().roll.sel].sort().join(',');
    const added = (/** @type {string[]} */ before) => notes().filter((n) => !before.includes(n.id));
    const ids = () => notes().map((n) => n.id);

    // ---- 1. Draw: a click on empty space puts a note in; a click on a note grabs and plays it, unpicked.
    await click(at(0.3, 60));
    const A = notes()[0];
    await click(at(8.3, 64));
    const B = added([A.id])[0];
    check(P + 'two clicks on empty space (Draw) put two notes in, 4 steps long, velocity 80%',
      notes().length === 2 && !!A && !!B && A.start === 0 && A.length === 96 && A.vel === 0.8 && B.start === 192 && B.pitch === 64, JSON.stringify(notes()));
    await click(at(10, 64), { ctrlKey: true });
    const ctrlPicked = picked() === B.id;
    // The synth's meter, to hear the grabbed note (the speakers stay muted): first it goes quiet.
    await until(() => { const m = d.meter(); return !!m && !!m.tracks && !(m.tracks[synth] > 0.0002); }, 4000);
    await click(at(2, 60));
    const grabbed = d.lastActions(8).some((/** @type {any} */ a) => a.type === 'rollGrab' && a.id === A.id);
    let heard = false;
    await until(() => { const m = d.meter(); if (m && m.tracks && m.tracks[synth] > 0.0005) heard = true; return heard; }, 1500);
    check(P + 'Draw tool: a click on a note grabs it and plays it (the meter moves) without picking it, and lets go of the picked notes',
      ctrlPicked && grabbed && heard && ui().roll.sel.size === 0 && note(A.id).start === 0 && notes().length === 2, JSON.stringify({ ctrlPicked, grabbed, heard, sel: picked() }));
    d.act('tabSelect', { group: 'rollTool', id: 'select' });
    await click(at(2, 60));
    const selPicks = picked() === A.id;
    d.act('tabSelect', { group: 'rollTool', id: 'draw' });
    await click(at(30, 70));
    check(P + 'the Select tool still picks the note clicked; a click on empty space with notes picked only lets go (no note)',
      selPicks && ui().roll.sel.size === 0 && notes().length === 2, JSON.stringify({ selPicks, sel: picked(), n: notes().length }));

    // ---- 2. Shift + drag on empty space draws the length; one undo takes it away.
    let h0 = d.hash();
    const j0 = JSON.stringify(song());
    const diff = (/** @type {string} */ x, /** @type {string} */ y) => { let i = 0; while (i < x.length && x[i] === y[i]) i++; return x.slice(Math.max(0, i - 80), i + 80) + ' ||| ' + y.slice(Math.max(0, i - 80), i + 80); };
    // (Inside bar 1: a gesture that adds a note past the pattern's end and then changes it leaves the
    // pattern long after its undo, an older matter of the store; see the hand-back report.)
    await drag(at(9.2, 67), at(14.1, 67), { shiftKey: true });
    const C = added([A.id, B.id])[0];
    check(P + 'Shift + drag on empty space puts a note in and draws its length (to the grid line at the pointer)',
      notes().length === 3 && !!C && C.start === 9 * 24 && C.length === 5 * 24 && C.pitch === 67 && ui().roll.fresh.length === 0, JSON.stringify(C));
    d.act('undo');
    await shown(d);
    check(P + 'one undo takes the Shift-drawn note away', d.hash() === h0 && notes().length === 2, String(notes().length) + ' ' + diff(j0, JSON.stringify(song())));

    // ---- 3. Boxes: Ctrl + drag picks, Ctrl + Shift + drag adds.
    await click(at(2, 60), { ctrlKey: true });
    const onlyA = picked() === A.id;
    await drag(at(7, 66), at(13, 63), { ctrlKey: true, shiftKey: true });
    const both = picked() === [A.id, B.id].sort().join(',');
    await drag(at(7, 66), at(13, 63), { ctrlKey: true });
    const onlyB = picked() === B.id;
    check(P + 'Ctrl + drag is a box that picks; Ctrl + Shift + drag adds to the picked notes; neither puts a note in',
      onlyA && both && onlyB && notes().length === 2 && !ui().roll.box, JSON.stringify({ onlyA, both, onlyB, n: notes().length }));
    pick([]);
    await shown(d);

    // ---- 4. Shift + drag on a note: a copy.
    h0 = d.hash();
    await drag(at(2, 60), at(6, 62), { shiftKey: true });
    const copy = added([A.id, B.id])[0];
    check(P + 'Shift + drag on a note carries a copy to where it is let go; the original stays',
      notes().length === 3 && !!copy && copy.start === 96 && copy.pitch === 62 && copy.length === 96 && note(A.id).start === 0 && note(A.id).pitch === 60, JSON.stringify(notes()));
    d.act('undo');
    await shown(d);
    check(P + 'one undo takes the copy away', d.hash() === h0, String(notes().length));
    pick([A.id, B.id]);
    await shown(d);
    await drag(at(2, 60), at(6, 60), { shiftKey: true });
    const copies = added([A.id, B.id]);
    check(P + 'Shift + drag on a picked note copies every picked note; the copies are the picked ones afterwards',
      copies.length === 2 && copies.some((n) => n.start === 96 && n.pitch === 60) && copies.some((n) => n.start === 288 && n.pitch === 64)
      && picked() === copies.map((n) => n.id).sort().join(',') && note(A.id).start === 0 && note(B.id).start === 192, JSON.stringify({ copies, sel: picked() }));
    d.act('undo');
    pick([]);
    await shown(d);
    check(P + 'one undo takes both copies away', d.hash() === h0, String(notes().length));

    // ---- 5. Direction locks: Shift pressed after the press keeps the pitch; Ctrl keeps the time.
    await drag(at(2, 60), at(6, 63), undefined, { moveMods: [{}, { shiftKey: true }], via: at(2.6, 60) });
    const shiftLock = note(A.id).start === 96 && note(A.id).pitch === 60;
    d.act('undo');
    await shown(d);
    await drag(at(2, 60), at(6, 63), undefined, { moveMods: [{}, { ctrlKey: true }], via: at(2.6, 60) });
    const ctrlLock = note(A.id).start === 0 && note(A.id).pitch === 63;
    d.act('undo');
    await shown(d);
    await drag(at(2, 60), at(6, 63));
    const free = note(A.id).start === 96 && note(A.id).pitch === 63;
    d.act('undo');
    await shown(d);
    check(P + 'Shift pressed during a move keeps the pitch, Ctrl keeps the time; without them it moves both ways',
      shiftLock && ctrlLock && free && d.hash() === h0, JSON.stringify({ shiftLock, ctrlLock, free }));

    // ---- 6. The wheel over a note.
    for (let i = 0; i < 3; i++) await wheel(at(2, 60), -100, { altKey: true });
    const coarse = note(A.id).vel;
    await wheel(at(2, 60), -100, { altKey: true, ctrlKey: true });
    const fine = note(A.id).vel;
    check(P + 'Alt + wheel over a note: velocity up in steps of 4%; Ctrl + Alt in steps of 1%; no scroll, no zoom',
      Math.abs(coarse - 0.92) < 1e-9 && Math.abs(fine - 0.93) < 1e-9 && ui().roll.rowH === 16 && ui().roll.scrollY === 72, JSON.stringify({ coarse, fine, rowH: ui().roll.rowH }));
    d.act('undo');
    await shown(d);
    check(P + 'a run of wheel turns is one undo step', note(A.id).vel === 0.8 && d.hash() === h0, String(note(A.id).vel));
    await sleep(800);
    await wheel(at(2, 60), -100, { altKey: true });
    await wheel(at(2, 60), 100, { altKey: true, shiftKey: true });
    const nudged = note(A.id).start === 24 && note(A.id).pitch === 60;
    d.act('undo');
    await shown(d);
    check(P + 'Shift + Alt + wheel over a note nudges it by the grid (wheel down: later); undo puts it back', nudged && note(A.id).start === 0, JSON.stringify(note(A.id)));
    const hv = d.hash();
    const rowBefore = ui().roll.rowH;
    await wheel(at(40, 70), -100, { altKey: true });
    await shown(d);
    check(P + 'Alt + wheel over empty space still makes the rows taller, and changes no note', ui().roll.rowH > rowBefore && d.hash() === hv, JSON.stringify({ rowBefore, now: ui().roll.rowH }));
    Object.assign(ui().roll, { rowH: 16, scrollY: 72 });
    d.act('viewChange', { view: 'roll', dx: 0, dy: 0, zoom: 1, anchor: 0 });
    await shown(d);

    // ---- 7. A new note takes the velocity of the last note touched (A, now 84%).
    await click(at(24.2, 60));
    const D = added([A.id, B.id])[0];
    check(P + 'a new note takes the velocity of the last note touched (84%, not a fixed 80%)',
      !!D && Math.abs(note(A.id).vel - 0.84) < 1e-9 && Math.abs(D.vel - 0.84) < 1e-9 && Math.abs(ui().roll.lastVel - 0.84) < 1e-9, JSON.stringify({ A: note(A.id), D }));

    // ---- 8. The ruler and the keys.
    await drag(rulerAt(7), rulerAt(25), { ctrlKey: true });
    const span = picked() === [B.id, D.id].sort().join(',') && !ui().roll.box;
    await click(at(40, 70));
    await click(keyAt(60), { ctrlKey: true });
    const by60 = picked() === [A.id, D.id].sort().join(',');
    await click(keyAt(64), { ctrlKey: true, shiftKey: true });
    const add64 = picked() === [A.id, B.id, D.id].sort().join(',');
    await click(keyAt(64), { ctrlKey: true });
    const only64 = picked() === B.id;
    check(P + 'Ctrl + drag on the ruler picks the notes that start in the span; Ctrl + click on a key picks every note of that pitch (Ctrl + Shift adds)',
      span && by60 && add64 && only64, JSON.stringify({ span, by60, add64, only64, sel: picked() }));
    pick([]);
    await shown(d);
    const row0 = ui().roll.rowH;
    await drag(keyAt(66), { x: keyAt(66).x, y: keyAt(66).y + 50 }, undefined, { which: 'middle' });
    const taller = ui().roll.rowH;
    const sx = ui().roll.scrollX;
    await drag(at(20, 70), at(14, 70), undefined, { which: 'middle' });
    check(P + 'a middle-drag down on the keys makes the rows taller; a middle-drag on the notes still scrolls (rows unchanged)',
      taller > row0 * 1.3 && ui().roll.rowH === taller && ui().roll.scrollX > sx, JSON.stringify({ row0, taller, sx, sx2: ui().roll.scrollX }));
    Object.assign(ui().roll, { rowH: 16, scrollY: 72, scrollX: 0 });
    d.act('viewChange', { view: 'roll', dx: 0, dy: 0, zoom: 1, anchor: 0 });
    await shown(d);

    // ---- 9. The note properties box.
    await click(at(2, 60));
    await click(at(2, 60), undefined, true);
    await shown(d);
    const box = /** @type {any} */ (doc.querySelector('.note-props'));
    const open = !!ui().noteProps && ui().noteProps.id === A.id && !!box && box.getClientRects().length > 0;
    check(P + 'a double-click on a note opens the note properties box for it', open, JSON.stringify({ np: ui().noteProps && ui().noteProps.id, box: !!box }));
    const knob = /** @type {any} */ (doc.querySelector('.note-props .knob[data-param="vel"]') || [...doc.querySelectorAll('.note-props .knob')][0]);
    const vel0 = note(A.id).vel;
    const turn = async () => {
      await apart(false);
      const kr = knob.getBoundingClientRect();
      const a = { x: kr.left + kr.width / 2, y: kr.top + kr.height / 3 };
      knob.dispatchEvent(pev('pointerdown', a, 'left'));
      for (const dy of [-10, -25, -40]) { root.dispatchEvent(pev('pointermove', { x: a.x, y: a.y + dy }, 'left')); await sleep(30); }
      root.dispatchEvent(pev('pointerup', { x: a.x, y: a.y - 40 }, 'left'));
      await sleep(100);
      await shown(d);
    };
    if (knob) await turn();
    const vel1 = note(A.id).vel;
    d.act('undo');
    await shown(d);
    const backOne = note(A.id).vel === vel0;
    if (knob) await turn();
    const vel2 = note(A.id).vel;
    const reset = /** @type {any} */ (doc.querySelector('.note-props [data-action="rollPropsReset"]'));
    if (reset) t.press(win, reset);
    await shown(d);
    const resetOk = note(A.id).vel === vel0;
    const doneBtn = /** @type {any} */ (doc.querySelector('.note-props [data-action="cancel"]'));
    if (doneBtn) t.press(win, doneBtn);
    await shown(d);
    check(P + 'the box\'s velocity knob, dragged, changes the note; one undo takes it back; Reset puts back the value from when it opened; Done closes it',
      !!knob && vel1 > vel0 + 0.05 && backOne && vel2 > vel0 + 0.05 && resetOk && !ui().noteProps && (!box || box.getClientRects().length === 0),
      JSON.stringify({ knob: !!knob, vel0, vel1, backOne, vel2, resetOk, np: !!ui().noteProps }));
    const before9 = ids();
    await click(at(44.2, 62));
    await click(at(44.2, 62), undefined, true);
    const E = added(before9);
    check(P + 'two quick clicks on empty space put one note in and do not open the box', E.length === 1 && !ui().noteProps, JSON.stringify({ n: E.length, np: !!ui().noteProps }));
    d.act('undo');
    await shown(d);

    // ---- 10. The slice line, and the quick right-drag.
    const h10 = d.hash();
    await drag(at(2.1, 62), at(2.1, 58), undefined, { which: 'right', hold: 450 });
    const halves = notes().filter((n) => n.pitch === 60 && n.start < 96);
    const sliced = halves.length === 2 && halves.some((n) => n.start === 0 && n.length === 48) && halves.some((n) => n.start === 48 && n.length === 48 && n.vel === note(A.id).vel)
      && !ui().roll.slice;
    d.act('undo');
    await shown(d);
    check(P + 'a right press held still on empty space, then dragged across a note, cuts it in two on the snap; one undo puts it back',
      sliced && d.hash() === h10, JSON.stringify({ halves, slice: ui().roll.slice }));
    await drag(at(6, 64), at(14, 64), undefined, { which: 'right' });
    const erased = !note(B.id) && notes().length === 2;
    d.act('undo');
    await shown(d);
    check(P + 'a quick right-drag from empty space still rubs out every note it passes (one undo step)', erased && d.hash() === h10, JSON.stringify({ erased }));

    // ---- 11. Both ends of a note that is not picked still resize (item 19).
    await drag(at(3.9, 60), at(5.1, 60));
    const endOk = note(A.id).start === 0 && note(A.id).length === 120;
    d.act('undo');
    await shown(d);
    await drag(at(0.1, 60), at(1.1, 60));
    const startOk = note(A.id).start === 24 && note(A.id).length === 72;
    d.act('undo');
    await shown(d);
    check(P + 'the Draw tool still resizes a note at either end (Jon\'s item 19)', endOk && startOk && d.hash() === h10, JSON.stringify({ endOk, startOk, A: note(A.id) }));

    // ---- 12. The hint words.
    const hints = await win.fetch('data/hints.json').then((/** @type {any} */ r) => r.json()).catch(() => null);
    const hh = hints ? hints.hints : {};
    check(P + 'the hint bar\'s words are fixed: empty space says Shift + drag draws the length, a note says a double-click opens its properties',
      !!hints && /Shift\+drag draws its length/.test(hh['roll.grid.empty'].text) && !/set its length right away/.test(hh['roll.grid.empty'].text)
      && /properties/.test(hh['roll.grid.note'].how) && !/open its pattern/.test(hh['roll.grid.note'].how), JSON.stringify(hints ? [hh['roll.grid.empty'], hh['roll.grid.note']] : null));
    check(P + 'the speakers stay silent (muted)', d.outputPeakNow() === 0, String(d.outputPeakNow()));
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  }
}
