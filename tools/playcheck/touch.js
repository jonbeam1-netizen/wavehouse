// Item 64 (phone mode, part 1): touch through the one input layer, driven with synthetic touch
// pointer events (pointerType 'touch', a pointer id per finger) on the real screens:
//   - the piano roll: a tap puts a note in (Draw), a finger drag moves it, a double tap opens its
//     properties, a long press rubs it out, a long press on empty space puts nothing in, two fingers
//     dragged scroll it (no note changes), a sideways pinch zooms in time, an up-down pinch makes the
//     rows taller; the canvas takes touch itself (touch-action none); a mouse click still adds a note
//   - the playlist: a tap puts a block down, a long press removes it, a pinch zooms, two fingers scroll
//   - the sequencer: a tap puts a hit on a step, a long press rubs it out, two fingers change no step
//   - the tempo box: a finger drag up 30 px adds 5 BPM; with a second finger held it is fine (1 BPM
//     for 72 px)
//   - a mixer fader: a finger drag moves it, a double tap puts it back to its default, a long press
//     opens its control menu without moving it, and the browser's own long-press menu is held back
// It proves the input layer reads fingers as it should, not how anything feels on a real phone.

/**
 * @param {any} win      the game's window
 * @param {any} d        its GAME.debug
 * @param {{check: (name: string, pass: boolean, detail?: string) => void, sleep: (ms: number) => Promise<void>,
 *          until: (test: () => boolean, ms: number) => Promise<boolean>, shown: (d: any) => Promise<boolean>}} t
 * @returns {Promise<void>}
 */
export async function checkTouch(win, d, t) {
  const { check, sleep, shown } = t;
  const doc = win.document;
  const P = 'item 64 (touch): ';
  try {
    await run();
  } catch (err) {
    check(P + 'the checks ran to the end', false, String(err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err).slice(0, 400));
  }

  async function run() {
    const song = () => d.song();
    const ui = () => d.ui();
    const root = doc.getElementById('game');

    /**
     * A touch pointer event.
     * @param {string} type
     * @param {number} id     the finger
     * @param {{x: number, y: number}} p
     * @returns {any}
     */
    const tev = (type, id, p) => new win.PointerEvent(type, {
      clientX: p.x, clientY: p.y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1,
      pointerId: id, pointerType: 'touch', isPrimary: id === 11, bubbles: true, cancelable: true, width: 20, height: 20,
    });
    /** @param {Element} el @param {number} id @param {{x: number, y: number}} p @returns {any} the event */
    const down = (el, id, p) => { const e = tev('pointerdown', id, p); el.dispatchEvent(e); return e; };
    /** @param {number} id @param {{x: number, y: number}} p @returns {void} */
    const move = (id, p) => { root.dispatchEvent(tev('pointermove', id, p)); };
    /** @param {number} id @param {{x: number, y: number}} p @returns {void} */
    const up = (id, p) => { root.dispatchEvent(tev('pointerup', id, p)); };
    /** A tap. @param {Element} el @param {{x: number, y: number}} p @returns {Promise<void>} */
    const tap = async (el, p) => { down(el, 11, p); await sleep(40); up(11, p); await sleep(60); await shown(d); };
    /** A long press, held still. @param {Element} el @param {{x: number, y: number}} p @returns {Promise<void>} */
    const hold = async (el, p) => { down(el, 11, p); await sleep(650); up(11, p); await sleep(80); await shown(d); };
    /**
     * One finger dragged from a to b in a few moves.
     * @param {Element} el @param {{x: number, y: number}} a @param {{x: number, y: number}} b
     * @returns {Promise<void>}
     */
    const fdrag = async (el, a, b) => {
      down(el, 11, a);
      await sleep(30);
      for (const f of [0.25, 0.5, 0.75, 1]) { move(11, { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }); await sleep(30); }
      up(11, b);
      await sleep(80);
      await shown(d);
    };
    /**
     * Two fingers: down at a1 and a2, moved together to b1 and b2 in a few moves, up.
     * @param {Element} el
     * @param {{x: number, y: number}} a1 @param {{x: number, y: number}} a2
     * @param {{x: number, y: number}} b1 @param {{x: number, y: number}} b2
     * @returns {Promise<void>}
     */
    const two = async (el, a1, a2, b1, b2) => {
      down(el, 11, a1);
      await sleep(20);
      down(el, 12, a2);
      await sleep(20);
      for (const f of [0.2, 0.4, 0.6, 0.8, 1]) {
        move(11, { x: a1.x + (b1.x - a1.x) * f, y: a1.y + (b1.y - a1.y) * f });
        move(12, { x: a2.x + (b2.x - a2.x) * f, y: a2.y + (b2.y - a2.y) * f });
        await sleep(25);
      }
      up(12, b2);
      up(11, b1);
      await sleep(80);
      await shown(d);
    };

    // ---- the piano roll ----
    d.act('newSong');
    await sleep(500);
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

    check(P + 'the piano roll canvas takes touch itself (touch-action: none), the page does not double-tap zoom (manipulation)',
      win.getComputedStyle(el).touchAction === 'none' && win.getComputedStyle(doc.documentElement).touchAction === 'manipulation',
      win.getComputedStyle(el).touchAction + ' / ' + win.getComputedStyle(doc.documentElement).touchAction);

    await tap(el, at(4.3, 60));
    const A = /** @type {any} */ (notes()[0]);
    check(P + 'a tap on empty space (Draw) puts a note in where the finger went down', notes().length === 1 && !!A && A.start === 96 && A.pitch === 60, JSON.stringify(notes()));
    await sleep(400);

    await fdrag(el, at(5, 60), at(9, 62));
    const A2 = /** @type {any} */ (notes()[0]);
    check(P + 'a finger drag on the note moves it (time and pitch), nothing else is added', notes().length === 1 && A2.start === 192 && A2.pitch === 62, JSON.stringify(notes()));
    await sleep(400);

    // A double tap on the note: its properties box.
    down(el, 11, at(10, 62)); await sleep(30); up(11, at(10, 62)); await sleep(60);
    down(el, 11, at(10.2, 62)); await sleep(30); up(11, at(10.2, 62)); await sleep(80);
    await shown(d);
    const np = ui().noteProps;
    check(P + 'a double tap on a note opens its properties box (no note added)', !!np && np.id === A.id && notes().length === 1, JSON.stringify({ np, n: notes().length }));
    const doneBtn = /** @type {any} */ (doc.querySelector('.note-props [data-action="cancel"]'));
    if (doneBtn) doneBtn.click();
    await shown(d);
    await sleep(400);

    // Two fingers: scroll, then pinch.
    const v0 = { x: ui().roll.scrollX, y: ui().roll.scrollY, z: ui().roll.zoomX, h: ui().roll.rowH };
    const hash0 = d.hash();
    await two(el, at(14, 66), at(18, 64), { x: at(14, 66).x - 90, y: at(14, 66).y + 48 }, { x: at(18, 64).x - 90, y: at(18, 64).y + 48 });
    const v1 = { x: ui().roll.scrollX, y: ui().roll.scrollY, z: ui().roll.zoomX };
    check(P + 'two fingers dragged left and down scroll the roll (later in time, higher notes in view), the song is untouched',
      v1.x > v0.x + 1 && v1.y > v0.y && Math.abs(v1.z - v0.z) < 1e-9 && d.hash() === hash0, JSON.stringify({ v0, v1, same: d.hash() === hash0 }));
    await sleep(400);
    const c = at(16, 64);
    await two(el, { x: c.x - 50, y: c.y }, { x: c.x + 50, y: c.y }, { x: c.x - 120, y: c.y }, { x: c.x + 120, y: c.y });
    const v2 = { z: ui().roll.zoomX, h: ui().roll.rowH };
    check(P + 'a sideways pinch outwards zooms in in time (Ctrl + wheel), the rows stay, the song is untouched',
      v2.z > v1.z * 1.5 && Math.abs(v2.h - v0.h) < 1e-9 && d.hash() === hash0, JSON.stringify({ before: v1.z, after: v2.z, rowH: v2.h }));
    await sleep(400);
    const c2 = at(ui().roll.scrollX + 2, 64);
    await two(el, { x: c2.x, y: c2.y - 30 }, { x: c2.x, y: c2.y + 30 }, { x: c2.x, y: c2.y - 60 }, { x: c2.x, y: c2.y + 60 });
    check(P + 'an up-down pinch outwards makes the rows taller (Alt + wheel), the song is untouched',
      ui().roll.rowH > v0.h * 1.4 && d.hash() === hash0, JSON.stringify({ before: v0.h, after: ui().roll.rowH }));
    // Back to the view the rest is measured in.
    Object.assign(ui().roll, { scrollY: 72, scrollX: 0, zoomX: 30, rowH: 16 });
    d.act('viewChange', { view: 'roll', dx: 0, dy: 0, zoom: 1, anchor: 0 });
    await shown(d);
    await sleep(400);

    await hold(el, at(20.3, 60));
    check(P + 'a long press on empty space puts no note in', notes().length === 1, JSON.stringify(notes()));
    await sleep(400);
    await hold(el, at(9, 62));
    check(P + 'a long press on a note rubs it out (the right click)', notes().length === 0, JSON.stringify(notes()));
    d.act('undo');
    await shown(d);
    check(P + 'one undo brings it back', notes().length === 1, String(notes().length));
    await sleep(400);

    // The mouse is as it was.
    const mp = at(24.3, 60);
    el.dispatchEvent(new win.PointerEvent('pointerdown', { clientX: mp.x, clientY: mp.y, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true }));
    root.dispatchEvent(new win.PointerEvent('pointerup', { clientX: mp.x, clientY: mp.y, button: 0, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true }));
    await sleep(100);
    await shown(d);
    check(P + 'a mouse click on empty space still puts a note in at once', notes().length === 2, String(notes().length));
    await sleep(400);

    // ---- the playlist ----
    d.act('newSong');
    await sleep(500);
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
    d.windows.show('playlist');
    d.windows.place('playlist', { x: 0, y: 0, w: 1200, h: 460 });
    d.act('tabSelect', { group: 'plTool', id: 'draw' });
    d.act('paramChange', { target: { scope: 'pl', param: 'snap' }, value: 1, phase: 'end' });
    Object.assign(ui().playlist, { zoomX: 8, scrollX: 0, scrollY: 0 });
    d.act('viewChange', { view: 'playlist', dx: 0, dy: 0, zoom: 1, anchor: 0 });
    await shown(d);
    await sleep(300);
    const pl = /** @type {any} */ (doc.querySelector('.pane-playlist .pl-canvas'));
    if (!pl) { check(P + 'the playlist shows', false); return; }
    const plRuler = () => (doc.querySelector('.pane-playlist .pl-corner').getBoundingClientRect().bottom - doc.querySelector('.pane-playlist .pl-canvas').getBoundingClientRect().top); // the ruler's own height: the corner also holds the scroll strip above it (item 106), the canvas starts under the strip
    /** @param {number} lane @param {number} step @returns {{x: number, y: number}} */
    const pat = (lane, step) => {
      const r = pl.getBoundingClientRect();
      const v = ui().playlist;
      return { x: r.left + (step - v.scrollX) * v.zoomX, y: r.top + plRuler() + (lane - v.scrollY + 0.5) * Math.round(v.rowH) };
    };
    const blocks = () => Object.values(song().placements);
    await tap(pl, pat(1, 16.5));
    const blk = /** @type {any} */ (blocks()[0]);
    check(P + 'playlist: a tap on empty space (Draw) puts a block down there', blocks().length === 1 && !!blk && blk.lane === 1 && blk.startStep === 16, JSON.stringify(blocks()));
    await sleep(400);
    await hold(pl, pat(1, 18));
    check(P + 'playlist: a long press on a block removes it (the right click)', blocks().length === 0, JSON.stringify(blocks()));
    await sleep(400);
    const z0 = ui().playlist.zoomX;
    const pc = pat(2, 40);
    await two(pl, { x: pc.x - 60, y: pc.y }, { x: pc.x + 60, y: pc.y }, { x: pc.x - 130, y: pc.y }, { x: pc.x + 130, y: pc.y });
    const z1 = ui().playlist.zoomX;
    check(P + 'playlist: a sideways pinch outwards zooms in in time; nothing is put down', z1 > z0 * 1.5 && blocks().length === 0, JSON.stringify({ z0, z1, n: blocks().length }));
    await sleep(400);
    const sx0 = ui().playlist.scrollX;
    const pc2 = pat(2, ui().playlist.scrollX + 20);
    await two(pl, pc2, { x: pc2.x + 60, y: pc2.y }, { x: pc2.x - 100, y: pc2.y }, { x: pc2.x - 40, y: pc2.y });
    check(P + 'playlist: two fingers dragged left scroll it later in time; nothing is put down', ui().playlist.scrollX > sx0 + 1 && blocks().length === 0, JSON.stringify({ sx0, sx1: ui().playlist.scrollX }));

    // ---- the sequencer (no zoom of its own: two fingers scroll its pane) ----
    {
      for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
      d.windows.show('sequencer');
      d.windows.front('sequencer');
      const kit = song().trackOrder.find((/** @type {string} */ id) => song().tracks[id].kind === 'drums');
      if (kit && !ui().seqKitOpen.has(kit)) d.act('seqFold', { id: kit });
      await shown(d);
      await sleep(300);
      const canvas = /** @type {HTMLCanvasElement|null} */ (doc.querySelector('.seq-canvas'));
      const row = [...doc.querySelectorAll('.seq-name-row')].find((e) => /** @type {any} */ (e).dataset.track === kit || (e.querySelector('.seq-pad-name') && /** @type {any} */ (e.querySelector('.seq-pad-name')).dataset.track === kit));
      if (!canvas || !row || !kit) { check(P + 'sequencer: the kit\'s rows on show', false); }
      else {
        // The middle of the row's first step, found in the picture (a step is lighter than the row behind).
        const cr = canvas.getBoundingClientRect();
        const rr = row.getBoundingClientRect();
        const k = canvas.width / cr.width;
        const c2 = canvas.getContext('2d');
        const yMid = Math.round((rr.top + rr.height / 2 - cr.top) * k);
        const span = Math.round(Math.min(cr.width, 200) * k);
        const px = c2 ? c2.getImageData(0, yMid, span, 1).data : new Uint8ClampedArray(0);
        let x0 = -1;
        let x1 = -1;
        for (let i = 0; i < span; i++) { if (px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2] > 3 * 0x26) { if (x0 < 0) x0 = i; x1 = i; } else if (x0 >= 0) break; }
        const p = { x: cr.left + (x0 + x1) / 2 / k, y: rr.top + rr.height / 2 };
        const hits = () => { const pat = song().patterns[ui().patternId]; const part = pat && pat.parts[kit]; return part ? Object.keys(part.notes).length : 0; };
        const n0 = hits();
        await tap(canvas, p);
        const n1 = hits();
        await sleep(400);
        await hold(canvas, p);
        const n2 = hits();
        check(P + 'sequencer: a tap on a step puts a hit there, a long press rubs it out', x0 >= 0 && n1 === n0 + 1 && n2 === n0, JSON.stringify({ x0, n0, n1, n2 }));
        await sleep(400);
        const h0 = d.hash();
        await two(canvas, p, { x: p.x + 60, y: p.y }, { x: p.x, y: p.y - 40 }, { x: p.x + 60, y: p.y - 40 });
        check(P + 'sequencer: two fingers dragged over the steps change no step', d.hash() === h0 && hits() === n0, String(hits()));
        d.act('seqFold', { id: kit });
      }
    }

    // ---- the tempo box and a mixer fader ----
    d.windows.show('mixer');
    d.act('stripSelect', { mixer: '1' });
    await shown(d);
    await sleep(300);
    const wholeZ = /** @type {HTMLElement|null} */ (doc.querySelector('.topbar .tempo-whole'));
    if (wholeZ) {
      d.store.request({ op: 'songSet', key: 'bpm', value: 120 });
      await shown(d);
      const r = wholeZ.getBoundingClientRect();
      const p0 = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      await fdrag(wholeZ, p0, { x: p0.x, y: p0.y - 30 });
      const b1 = song().bpm;
      // (Apart from the last press, or the two would be a double tap: that types a value.)
      await sleep(400);
      // Fine: a second finger held while the first drags up 72 px.
      down(wholeZ, 11, p0);
      await sleep(20);
      down(root, 12, { x: p0.x + 200, y: p0.y + 200 });
      for (const dy of [18, 36, 54, 72]) { move(11, { x: p0.x, y: p0.y - dy }); await sleep(25); }
      up(11, { x: p0.x, y: p0.y - 72 });
      up(12, { x: p0.x + 200, y: p0.y + 200 });
      await sleep(80);
      await shown(d);
      const b2 = song().bpm;
      check(P + 'tempo: a finger drag up 30 px adds 5 BPM; with a second finger held, 72 px adds only 1 (fine: a tenth)',
        Math.abs(b1 - 125) < 1e-6 && Math.abs(b2 - 126) < 1e-6, JSON.stringify({ b1, b2 }));
    } else check(P + 'the tempo box shows', false);

    const fader = /** @type {HTMLElement|null} */ ([...doc.querySelectorAll('.mx-strip[data-mixer="1"] .mx-fader')].find((x) => x.getClientRects().length > 0) || null);
    if (fader) {
      const mx = () => JSON.stringify(song().mixer[1]);
      const m0 = mx();
      const r = fader.getBoundingClientRect();
      const p0 = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      await fdrag(fader, p0, { x: p0.x, y: p0.y - 40 });
      const m1 = mx();
      await sleep(400);
      await tap(fader, p0);
      await sleep(40);
      await tap(fader, p0);
      const m2 = mx();
      check(P + 'mixer fader: a finger drag moves it; a double tap puts it back to its default', m1 !== m0 && m2 === m0, JSON.stringify({ m0, m1, m2 }));
      await sleep(400);
      ui().synthUi.ctlMenu = null;
      await hold(fader, p0);
      const menu = ui().synthUi.ctlMenu;
      check(P + 'mixer fader: a long press opens its control menu and leaves the value as it was', !!menu && menu.desk === true && mx() === m0, JSON.stringify({ menu: !!menu, same: mx() === m0 }));
      d.act('cancel');
      await shown(d);
      // The browser's own long-press menu right after a finger: held back, and it opens nothing more.
      ui().synthUi.ctlMenu = null;
      down(fader, 11, p0);
      const cm = new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: p0.x, clientY: p0.y });
      fader.dispatchEvent(cm);
      up(11, p0);
      await sleep(80);
      await shown(d);
      check(P + "the browser's own long-press menu is held back while a finger is down (and opens no second menu)", cm.defaultPrevented && !ui().synthUi.ctlMenu, JSON.stringify({ prevented: cm.defaultPrevented, menu: !!ui().synthUi.ctlMenu }));
    } else check(P + 'mixer track 1 shows its fader', false);
    await sleep(900);
  }
}
