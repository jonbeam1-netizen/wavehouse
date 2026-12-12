// Play check for item 92, the playlist part (FL's mouse), driven with real pointer, modifier and
// wheel events on the game's own canvas and lane names:
//   - a fast right-drag rubs out every block on its path (one pointer move far along), one undo step;
//   - Shift + drag on empty space (Draw tool) paints a run of the brush along the lane, back to back,
//     skipping room that is taken, also to the left; one undo step; a Shift click paints one block;
//   - Ctrl + Shift + drag adds a box to the picked blocks, Ctrl + drag picks only the box;
//   - Shift + Alt + wheel over a block nudges it by the snap (the picked ones with it), each notch an
//     undo step; Shift alone still scrolls;
//   - Shift + drag on a block's edge resizes it and leaves the picked blocks as they are;
//   - right-click and hold on empty space, then drag: a knife; let go and each block it crossed is cut
//     there (snapped; Alt: single steps), one undo step; Escape puts the knife away; a right-drag
//     without the hold still rubs out;
//   - a double-click on the ruler switches the loop off and adds no marker; Alt+T adds a marker;
//   - Shift + wheel over a lane's name moves the lane (blocks and mute), a second notch moves it on,
//     each notch one undo step; a plain wheel there changes nothing.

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
export async function checkItem92Playlist(win, d, t) {
  const { check, sleep, until, shown } = t;
  const doc = win.document;
  const ui = () => d.ui();
  const song = () => d.song();
  const blocks = () => /** @type {any[]} */ (Object.values(song().placements));
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  if (d.sessionStore.session.playing) d.act('playToggle');
  await until(() => !d.meter().playing, 3000);
  d.act('newSong');
  await sleep(600);
  const pid = song().patternOrder[0];
  d.windows.place('playlist', { x: 0, y: 0, w: 1200, h: 460 });
  d.act('tabSelect', { group: 'plTool', id: 'draw' });
  d.act('plSnap', { id: 'beat' });
  await shown(d);
  ui().playlist.zoomX = 8;
  ui().playlist.scrollX = 0;
  ui().playlist.scrollY = 0;
  d.act('viewChange', { view: 'playlist', dx: 0, dy: 0, zoom: 1, anchor: 0 });
  await shown(d);
  await sleep(300);
  const el = /** @type {any} */ (doc.querySelector('.pane-playlist .pl-canvas'));
  const root = doc.getElementById('game');
  if (!el || !root) { check('item 92 (playlist): the playlist canvas is there', false); return; }
  const rulerH = () => (doc.querySelector('.pane-playlist .pl-corner').getBoundingClientRect().bottom - doc.querySelector('.pane-playlist .pl-canvas').getBoundingClientRect().top); // the ruler's own height: the corner also holds the scroll strip above it (item 106), the canvas starts under the strip
  /**
   * A point on the canvas: a lane at a song step.
   * @param {number} lane
   * @param {number} step
   * @returns {{x: number, y: number}}
   */
  const at = (lane, step) => {
    const r = el.getBoundingClientRect();
    const pl = ui().playlist;
    return { x: r.left + (step - pl.scrollX) * pl.zoomX, y: r.top + rulerH() + (lane - pl.scrollY + 0.5) * Math.round(pl.rowH) };
  };
  /**
   * A point on the ruler's loop lane (items 128, 129: the middle band; the bar numbers at its foot
   * only move the play start, a double-click there leaves the loop alone).
   * @param {number} step @returns {{x: number, y: number}}
   */
  const onRuler = (step) => {
    const r = el.getBoundingClientRect();
    const pl = ui().playlist;
    const h = rulerH();
    const raw = win.getComputedStyle(doc.documentElement).getPropertyValue('--pl-flag-band-h').trim();
    const flag = Math.min(Math.round(parseFloat(raw) || 17), Math.round(h * 0.4));
    const loopY = flag + Math.round((h - flag) / 2);
    return { x: r.left + (step - pl.scrollX) * pl.zoomX, y: r.top + (flag + loopY) / 2 };
  };
  /**
   * @param {string} type
   * @param {{x: number, y: number}} p
   * @param {any} [more]
   * @returns {any}
   */
  const pev = (type, p, more) => new win.PointerEvent(type, Object.assign({ clientX: p.x, clientY: p.y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true }, more || {}));
  /**
   * A left drag in a few moves, keys held.
   * @param {{x: number, y: number}} a
   * @param {{x: number, y: number}} b
   * @param {any} [mods]
   * @param {number[]} [steps]   the fractions of the way each move lands on
   * @returns {Promise<void>}
   */
  const drag = async (a, b, mods, steps) => {
    el.dispatchEvent(pev('pointerdown', a, mods));
    for (const f of steps || [0.2, 0.5, 0.8, 1]) {
      root.dispatchEvent(pev('pointermove', { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, mods));
      await sleep(40);
    }
    root.dispatchEvent(pev('pointerup', b, Object.assign({}, mods || {}, { buttons: 0 })));
    await sleep(120);
    await shown(d);
  };
  /** @param {{x: number, y: number}} p @param {any} [mods] @returns {Promise<void>} */
  const click = async (p, mods) => {
    el.dispatchEvent(pev('pointerdown', p, mods));
    root.dispatchEvent(pev('pointerup', p, Object.assign({}, mods || {}, { buttons: 0 })));
    await sleep(400);
    await shown(d);
  };
  const R = { button: 2, buttons: 2 };
  const RUP = { button: 2, buttons: 0 };
  /**
   * A wheel turn over an element.
   * @param {Element} target
   * @param {{x: number, y: number}} p
   * @param {number} dy
   * @param {any} [mods]
   * @returns {Promise<void>}
   */
  const wheel = async (target, p, dy, mods) => {
    target.dispatchEvent(new win.WheelEvent('wheel', Object.assign({ clientX: p.x, clientY: p.y, deltaY: dy, deltaX: 0, deltaMode: 0, bubbles: true, cancelable: true }, mods || {})));
    await sleep(60);
    await shown(d);
  };
  const clearAll = async () => {
    const list = blocks();
    if (list.length) d.store.request({ op: 'batch', edits: list.map((p) => ({ op: 'placeRemove', placementId: p.id })) });
    d.act('placeSelect', { ids: [] });
    await shown(d);
  };
  /** @param {any[]} list @returns {string} the blocks as lane:start+length, sorted */
  const shape = (list) => list.map((p) => p.lane + ':' + p.startStep + '+' + p.lengthSteps).sort().join(' ');
  const overlaps = () => blocks().some((p) => blocks().some((q) => q !== p && q.lane === p.lane && p.startStep < q.startStep + q.lengthSteps && q.startStep < p.startStep + p.lengthSteps));

  // ---- 2: Shift + drag on empty space paints a run of the brush (the pattern is 1 bar: 16 steps).
  await clearAll();
  d.act('patternPick', { id: pid });
  const hash0 = d.hash();
  await drag(at(0, 1), at(0, 70), { shiftKey: true }, [0.3, 1]);
  const run = blocks().filter((p) => p.lane === 0);
  check('item 92: Shift + drag on empty space (Draw tool, real pointer) paints a run of the brush along the lane, back to back (0, 16, 32, 48, 64)',
    shape(run) === '0:0+16 0:16+16 0:32+16 0:48+16 0:64+16' && blocks().length === 5, shape(blocks()));
  d.act('undo');
  await shown(d);
  check('item 92: one undo takes the whole run away', blocks().length === 0 && d.hash() === hash0, shape(blocks()));
  // Taken room is left out; a picked block is let go; a run to the left fills from the anchor back.
  d.store.request({ op: 'placeAdd', placement: { id: 'r-x', patternId: pid, lane: 1, startStep: 20, lengthSteps: 8 } });
  d.act('placeSelect', { ids: ['r-x'] });
  await shown(d);
  await drag(at(1, 64), at(1, 2), { shiftKey: true }, [0.5, 1]);
  check('item 92: a run to the left fills slots back from where it began, leaves out a slot a block takes in part, lets go of the picked block, never overlaps',
    shape(blocks().filter((p) => p.lane === 1)) === '1:0+16 1:20+8 1:32+16 1:48+16 1:64+16' && ui().playlist.picked.size === 0 && !overlaps(), shape(blocks()) + ' picked ' + ui().playlist.picked.size);
  await clearAll();
  await click(at(2, 9), { shiftKey: true });
  check('item 92: a Shift click on empty space paints one block (on the beat under it)', shape(blocks()) === '2:8+16', shape(blocks()));

  // ---- 2: Ctrl + Shift + drag adds a box to the picked blocks; Ctrl + drag picks only the box.
  await clearAll();
  d.store.request({ op: 'batch', edits: [
    { op: 'placeAdd', placement: { id: 'b-a', patternId: pid, lane: 0, startStep: 0, lengthSteps: 16 } },
    { op: 'placeAdd', placement: { id: 'b-b', patternId: pid, lane: 2, startStep: 32, lengthSteps: 16 } },
    { op: 'placeAdd', placement: { id: 'b-c', patternId: pid, lane: 4, startStep: 64, lengthSteps: 16 } },
  ] });
  await shown(d);
  await click(at(0, 8), { ctrlKey: true });
  const one = [...ui().playlist.picked].join(',');
  await drag(at(1, 28), at(3, 52), { ctrlKey: true, shiftKey: true });
  const two = [...ui().playlist.picked].sort().join(',');
  await drag(at(3, 60), at(5, 84), { ctrlKey: true });
  const three = [...ui().playlist.picked].join(',');
  check('item 92: Ctrl + Shift + drag (real pointer) adds the boxed blocks to the picked ones; Ctrl + drag picks only what is in its box',
    one === 'b-a' && two === 'b-a,b-b' && three === 'b-c' && blocks().length === 3, JSON.stringify({ one, two, three, n: blocks().length }));

  // ---- 3: Shift + Alt + wheel over a block nudges it by the snap (a beat, 4 steps).
  d.act('placeSelect', { ids: [] });
  await shown(d);
  const hashN = d.hash();
  await wheel(el, at(2, 40), -100, { shiftKey: true, altKey: true });
  const n1 = song().placements['b-b'].startStep;
  await wheel(el, at(2, 44), -100, { shiftKey: true, altKey: true });
  const n2 = song().placements['b-b'].startStep;
  d.act('undo');
  await shown(d);
  const n3 = song().placements['b-b'].startStep;
  await wheel(el, at(2, 41), 100, { shiftKey: true, altKey: true });
  const n4 = song().placements['b-b'].startStep;
  check('item 92: Shift + Alt + wheel up over a block (real wheel) nudges it a beat later, each notch one undo step; wheel down nudges it back',
    n1 === 36 && n2 === 40 && n3 === 36 && n4 === 32 && d.hash() === hashN, JSON.stringify({ n1, n2, n3, n4 }));
  d.act('placeSelect', { ids: ['b-a', 'b-b'] });
  await shown(d);
  await wheel(el, at(0, 8), -100, { shiftKey: true, altKey: true });
  check('item 92: over a picked block the wheel nudges every picked block; the others stay',
    song().placements['b-a'].startStep === 4 && song().placements['b-b'].startStep === 36 && song().placements['b-c'].startStep === 64,
    shape(blocks()));
  d.act('undo');
  await shown(d);
  const sx0 = ui().playlist.scrollX;
  const hashS = d.hash();
  await wheel(el, at(2, 40), 100, { shiftKey: true });
  check('item 92: Shift + wheel without Alt still scrolls sideways and moves no block', ui().playlist.scrollX > sx0 && d.hash() === hashS, ui().playlist.scrollX + ' / ' + sx0);
  ui().playlist.scrollX = 0;
  d.act('viewChange', { view: 'playlist', dx: 0, dy: 0, zoom: 1, anchor: 0 });
  await shown(d);

  // ---- 3: Shift + drag on a block's edge resizes it and leaves the picked blocks as they are.
  d.act('placeSelect', { ids: ['b-a'] });
  await shown(d);
  await drag(at(2, 47.5), at(2, 55.5), { shiftKey: true });
  check('item 92: Shift + drag on an unpicked block\'s right edge (real pointer) makes it longer (to the beat) and the picked block stays the only one picked',
    song().placements['b-b'].lengthSteps === 24 && song().placements['b-a'].lengthSteps === 16 && [...ui().playlist.picked].join(',') === 'b-a',
    JSON.stringify({ b: song().placements['b-b'], picked: [...ui().playlist.picked] }));
  await drag(at(2, 32.5), at(2, 36.5), { shiftKey: true });
  check('item 92: Shift + drag on the left edge trims its start; the picked blocks still stay as they were',
    song().placements['b-b'].startStep === 36 && song().placements['b-b'].lengthSteps === 20 && [...ui().playlist.picked].join(',') === 'b-a' && blocks().length === 3,
    JSON.stringify({ b: song().placements['b-b'], picked: [...ui().playlist.picked], n: blocks().length }));
  d.act('placeSelect', { ids: [] });

  // ---- 1: a fast right-drag rubs out every block on its path.
  await clearAll();
  const row = [0, 16, 32, 48, 64].map((s, i) => ({ op: 'placeAdd', placement: { id: 'f-' + i, patternId: pid, lane: 1, startStep: s, lengthSteps: 12 } }));
  d.store.request({ op: 'batch', edits: row });
  await shown(d);
  const hashF = d.hash();
  // Pressed on empty space and swept along the lane in ONE far move: the blocks between the two
  // places are never under the pointer.
  el.dispatchEvent(pev('pointerdown', at(1, 13), R));
  root.dispatchEvent(pev('pointermove', at(1, 78), R));
  root.dispatchEvent(pev('pointerup', at(1, 78), RUP));
  await sleep(150);
  await shown(d);
  const goneFast = blocks().length;
  d.act('undo');
  await shown(d);
  check('item 92: a fast right-drag (one far pointer move) rubs out every block on its path (here 4); one undo brings them back',
    goneFast === 1 && !!song().placements['f-0'] && blocks().length === 5 && d.hash() === hashF, JSON.stringify({ left: goneFast, now: blocks().length }));
  el.dispatchEvent(pev('pointerdown', at(1, 2), R));
  root.dispatchEvent(pev('pointermove', at(1, 40), R));
  root.dispatchEvent(pev('pointermove', at(1, 79), R));
  root.dispatchEvent(pev('pointerup', at(1, 79), RUP));
  await sleep(150);
  await shown(d);
  const goneAll = blocks().length;
  d.act('undo');
  await shown(d);
  check('item 92: pressed on a block and swept on fast, every block goes (one undo step brings all five back)', goneAll === 0 && blocks().length === 5 && d.hash() === hashF, String(goneAll));

  // ---- 4: right-click and hold on empty space, then drag: the knife.
  await clearAll();
  d.store.request({ op: 'batch', edits: [0, 1, 2].map((lane) => ({ op: 'placeAdd', placement: { id: 'k-' + lane, patternId: pid, lane, startStep: 0, lengthSteps: 16 } })) });
  await shown(d);
  const hashK = d.hash();
  el.dispatchEvent(pev('pointerdown', at(3, 9.2), R));
  await sleep(450);
  for (const lane of [2.5, 1.5, 0.4, 0]) { root.dispatchEvent(pev('pointermove', at(lane, 9.2), R)); await sleep(40); }
  await shown(d);
  const knife = ui().playlist.knife;
  const midHash = d.hash();
  root.dispatchEvent(pev('pointerup', at(0, 9.2), RUP));
  await sleep(150);
  await shown(d);
  const sliced = shape(blocks());
  check('item 92: right-click and hold on empty space, then drag up across three blocks (real pointer): a knife shows where each will be cut and nothing changes yet',
    !!knife && knife.cuts.length === 3 && knife.cuts.every((/** @type {any} */ c) => c.step === 8) && midHash === hashK, JSON.stringify(knife));
  check('item 92: let go, each block the knife crossed is cut there, on the beat (0+8 and 8+8 on every lane); the knife is put away',
    sliced === '0:0+8 0:8+8 1:0+8 1:8+8 2:0+8 2:8+8' && !ui().playlist.knife, sliced);
  d.act('undo');
  await shown(d);
  check('item 92: one undo puts the three blocks back whole', d.hash() === hashK && blocks().length === 3, shape(blocks()));
  el.dispatchEvent(pev('pointerdown', at(3, 5.2), R));
  await sleep(450);
  for (const lane of [2, 1, 0]) { root.dispatchEvent(pev('pointermove', at(lane, 5.2), Object.assign({ altKey: true }, R))); await sleep(40); }
  root.dispatchEvent(pev('pointerup', at(0, 5.2), Object.assign({ altKey: true }, RUP)));
  await sleep(150);
  await shown(d);
  const altCut = shape(blocks());
  d.act('undo');
  await shown(d);
  check('item 92: with Alt held the knife cuts on single steps (at step 5)', altCut === '0:0+5 0:5+11 1:0+5 1:5+11 2:0+5 2:5+11', altCut);
  el.dispatchEvent(pev('pointerdown', at(3, 9.2), R));
  await sleep(450);
  for (const lane of [2, 1, 0]) { root.dispatchEvent(pev('pointermove', at(lane, 9.2), R)); await sleep(40); }
  win.dispatchEvent(new win.KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }));
  win.dispatchEvent(new win.KeyboardEvent('keyup', { code: 'Escape', key: 'Escape', bubbles: true }));
  await sleep(60);
  root.dispatchEvent(pev('pointerup', at(0, 9.2), RUP));
  await sleep(150);
  await shown(d);
  check('item 92: Escape while the knife is out puts it away and cuts nothing', d.hash() === hashK && !ui().playlist.knife, shape(blocks()));
  el.dispatchEvent(pev('pointerdown', at(3, 9.2), R));
  root.dispatchEvent(pev('pointermove', at(1.5, 9.2), R));
  root.dispatchEvent(pev('pointermove', at(0, 9.2), R));
  root.dispatchEvent(pev('pointerup', at(0, 9.2), RUP));
  await sleep(150);
  await shown(d);
  const rubbedNoHold = blocks().length;
  d.act('undo');
  await shown(d);
  check('item 92: the same drag without the hold rubs the blocks out instead (no knife)', rubbedNoHold === 0 && d.hash() === hashK, String(rubbedNoHold));

  // ---- 4: a double-click on the ruler switches the loop off and adds no marker; Alt+T adds one.
  d.act('loopSet', { startStep: 16, endStep: 48, phase: 'end' });
  await shown(d);
  const loop0 = Object.assign({}, d.sessionStore.session.loop);
  const markers0 = Object.keys(song().markers || {}).length;
  const rp = onRuler(30);
  el.dispatchEvent(pev('pointerdown', rp));
  root.dispatchEvent(pev('pointerup', rp, { buttons: 0 }));
  await sleep(80);
  el.dispatchEvent(pev('pointerdown', rp));
  root.dispatchEvent(pev('pointerup', rp, { buttons: 0 }));
  await sleep(150);
  await shown(d);
  const loop1 = d.sessionStore.session.loop;
  check('item 92: a double-click on the ruler (real pointer) switches the loop off (FL clears the time selection), keeps where it was, and adds no marker',
    loop0.on === true && loop1.on === false && loop1.startStep === 16 && loop1.endStep === 48 && Object.keys(song().markers || {}).length === markers0,
    JSON.stringify({ loop0, loop1, markers: Object.keys(song().markers || {}).length }));
  await sleep(400);
  const from = d.sessionStore.session.fromStep;
  win.dispatchEvent(new win.KeyboardEvent('keydown', { code: 'KeyT', key: 't', altKey: true, bubbles: true, cancelable: true }));
  win.dispatchEvent(new win.KeyboardEvent('keyup', { code: 'KeyT', key: 't', altKey: true, bubbles: true }));
  await sleep(100);
  await shown(d);
  const ms = Object.values(song().markers || {});
  check('item 92: Alt+T adds a marker at the play start (the way to add one now that a double-click on the ruler clears the loop)',
    ms.length === markers0 + 1 && ms.some((/** @type {any} */ m) => m.step === from), JSON.stringify({ from, ms }));

  // ---- track header: Shift + wheel over a lane's name moves the lane.
  await clearAll();
  d.store.request({ op: 'batch', edits: [
    { op: 'placeAdd', placement: { id: 'l-b', patternId: pid, lane: 2, startStep: 0, lengthSteps: 16 } },
    { op: 'placeAdd', placement: { id: 'l-c', patternId: pid, lane: 3, startStep: 16, lengthSteps: 16 } },
    { op: 'laneSet', lane: 2, key: 'muted', value: true },
  ] });
  await shown(d);
  await sleep(200);
  const nameOf = (/** @type {number} */ lane) => doc.querySelector('.pane-playlist .pl-name[data-lane="' + lane + '"]');
  const n2el = nameOf(2);
  if (!n2el) { check('item 92: the lane names take the wheel', false, 'no name for Track 3'); return; }
  const np = (() => { const r = n2el.getBoundingClientRect(); return { x: r.left + r.width * 0.7, y: r.top + r.height / 2 }; })();
  const hashL = d.hash();
  await wheel(n2el, np, 100);
  const plainSame = d.hash() === hashL;
  await wheel(/** @type {Element} */ (nameOf(2)), np, 100, { shiftKey: true });
  const once = { b: song().placements['l-b'].lane, c: song().placements['l-c'].lane, lanes: JSON.stringify(song().lanes) };
  await wheel(/** @type {Element} */ (nameOf(2)), np, 100, { shiftKey: true });
  const twice = { b: song().placements['l-b'].lane, c: song().placements['l-c'].lane, lanes: JSON.stringify(song().lanes) };
  check('item 92: a plain wheel over a lane name moves nothing', plainSame);
  check('item 92: Shift + wheel down over "Track 3" (real wheel) moves the lane down: its block and its mute trade places with Track 4\'s',
    once.b === 3 && once.c === 2 && once.lanes === '{"3":{"muted":true}}', JSON.stringify(once));
  check('item 92: the next notch moves the same lane on down (to Track 5)', twice.b === 4 && twice.c === 2 && twice.lanes === '{"4":{"muted":true}}', JSON.stringify(twice));
  d.act('undo');
  await shown(d);
  const u1 = song().placements['l-b'].lane;
  d.act('undo');
  await shown(d);
  check('item 92: each notch is one undo step (two undos put both lanes back)', u1 === 3 && d.hash() === hashL, JSON.stringify({ u1, back: d.hash() === hashL }));
  await sleep(900);
  const n0el = /** @type {Element} */ (nameOf(0));
  const r0 = n0el.getBoundingClientRect();
  await wheel(n0el, { x: r0.left + r0.width * 0.7, y: r0.top + r0.height / 2 }, -100, { shiftKey: true });
  check('item 92: Shift + wheel up over the first lane moves nothing (no lane above it)', d.hash() === hashL);
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
}
