// Play check for item 95, the playlist's tool row the FL way, driven with real pointer events on the
// game's own buttons and canvas:
//   - the row: the magnet and six tools (Draw, Paint, Mute, Slice, Select, Playback), each with its
//     own line symbol; a click picks a tool and lights it; pointing at a button names it in the hint
//     bar; picking tools and snaps moves nothing in the row;
//   - the magnet opens the snap menu (FL's list: Main, Line, Cell, (none), step and beat sizes, Bar,
//     Events, Markers, with lines between the groups and the one in force marked); a pick sets the
//     snap and closes it; a choice finer than blocks can sit is shown faint and cannot be picked;
//   - every pickable snap, with a real click of the Draw tool on a lane: where the block lands
//     (Main follows the top bar's Snap button; Line and Cell use the grid drawn at the zoom; Events
//     pulls to the end of another block; Markers to a marker);
//   - Paint: a drag paints a run without Shift; Mute: a click mutes; Slice: a click cuts one block,
//     a drag up and down cuts every block it crosses (one undo step), Shift + drag slants it;
//     Select: a drag picks a box; Playback: press and hold plays the song from there through the
//     engine (muted), let go stops it and the play start goes back.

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
export async function checkItem95(win, d, t) {
  const { check, sleep, until, shown } = t;
  const doc = win.document;
  const ui = () => d.ui();
  const song = () => d.song();
  const blocks = () => /** @type {any[]} */ (Object.values(song().placements));
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.act('cancel');
  if (d.sessionStore.session.playing) d.act('playToggle');
  await until(() => !d.meter() || !d.meter().playing, 3000);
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
  const row = doc.querySelector('.pane-playlist .pl-tool-row');
  if (!el || !root || !row) { check('item 95: the playlist canvas and its tool row are there', false); return; }
  const rulerH = () => (doc.querySelector('.pane-playlist .pl-corner').getBoundingClientRect().bottom - doc.querySelector('.pane-playlist .pl-canvas').getBoundingClientRect().top); // the ruler's own height: the corner also holds the scroll strip above it (item 106), the canvas starts under the strip
  /** @param {number} lane @param {number} step @returns {{x: number, y: number}} */
  const at = (lane, step) => {
    const r = el.getBoundingClientRect();
    const pl = ui().playlist;
    return { x: r.left + (step - pl.scrollX) * pl.zoomX, y: r.top + rulerH() + (lane - pl.scrollY + 0.5) * Math.round(pl.rowH) };
  };
  /** @param {string} type @param {{x: number, y: number}} p @param {any} [more] @returns {any} */
  const pev = (type, p, more) => new win.PointerEvent(type, Object.assign({ clientX: p.x, clientY: p.y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true }, more || {}));
  /** @param {{x: number, y: number}} a @param {{x: number, y: number}} b @param {any} [mods] @param {number[]} [steps] */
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
  /** @param {{x: number, y: number}} p @param {any} [mods] */
  const click = async (p, mods) => {
    el.dispatchEvent(pev('pointerdown', p, mods));
    root.dispatchEvent(pev('pointerup', p, Object.assign({}, mods || {}, { buttons: 0 })));
    await sleep(400);
    await shown(d);
  };
  /**
   * A real click on a button: press, let go, click (the input layer acts on the click).
   * @param {Element|null} b
   */
  const press = async (b) => {
    if (!b) return;
    const r = b.getBoundingClientRect();
    const p = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    b.dispatchEvent(pev('pointerdown', p));
    b.dispatchEvent(pev('pointerup', p));
    b.dispatchEvent(new win.MouseEvent('click', { clientX: p.x, clientY: p.y, bubbles: true, cancelable: true }));
    await sleep(60);
    await shown(d);
  };
  /** @param {Element} b @returns {Promise<string>} what the hint bar names when the pointer is over it */
  const hintOver = async (b) => {
    const r = b.getBoundingClientRect();
    b.dispatchEvent(new win.PointerEvent('pointermove', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, pointerType: 'mouse', pointerId: 1 }));
    await sleep(60);
    await shown(d);
    const n = doc.querySelector('.hint-bar-name');
    const x = doc.querySelector('.hint-bar-text');
    return (n ? n.textContent : '') + ' | ' + (x ? x.textContent : '');
  };
  const clearAll = async () => {
    const list = blocks();
    if (list.length) d.store.request({ op: 'batch', edits: list.map((p) => ({ op: 'placeRemove', placementId: p.id })) });
    const marks = Object.keys(song().markers || {});
    for (const id of marks) d.store.request({ op: 'markerRemove', markerId: id });
    d.act('placeSelect', { ids: [] });
    d.act('patternPick', { id: pid });
    await shown(d);
  };
  /** @param {any[]} list @returns {string} */
  const shape = (list) => list.map((p) => p.lane + ':' + p.startStep + '+' + p.lengthSteps).sort().join(' ');
  const tool = (/** @type {string} */ id) => row.querySelector('.pl-tool[data-id="' + id + '"]');
  const magnet = row.querySelector('.pl-snap-btn');
  /** @returns {string} where every button of the head sits */
  const places = () => [...doc.querySelectorAll('.pane-playlist .pane-tools > *, .pane-playlist .pl-tool-row button')]
    .filter((e) => !e.closest('.pl-snap-pop')).map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10).join(','); }).join(' ');

  // ---- the row
  const ids = ['draw', 'paint', 'mute', 'slice', 'select', 'play'];
  const order = [...row.querySelectorAll('.pl-tools .pl-tool')].map((b) => /** @type {any} */ (b).dataset.id).join(',');
  check('item 95: the tool row holds the magnet, then Draw, Paint, Mute, Slice, Select and Playback in that order (FL\'s order, no Delete, Slip or Zoom), each with its own symbol',
    !!magnet && order === ids.join(',') && [magnet, ...ids.map(tool)].every((b) => !!b && b.querySelectorAll('svg path').length >= 2)
    && !doc.querySelector('.pane-playlist .pl-tool-tabs') && !doc.querySelector('.pane-playlist .pl-snap-box'), order);
  const before = places();
  const lit = [];
  for (const id of ids) {
    await press(tool(id));
    const on = [...row.querySelectorAll('.pl-tool.is-on')].map((b) => /** @type {any} */ (b).dataset.id);
    lit.push(ui().playlist.tool === id && on.length === 1 && on[0] === id);
  }
  check('item 95: a click on each tool button (real click) picks that tool and lights it alone', lit.every(Boolean), JSON.stringify(lit));
  const names = [];
  const want = { draw: 'Draw tool', paint: 'Paint tool', mute: 'Mute tool', slice: 'Slice tool', select: 'Select tool', play: 'Playback tool' };
  for (const id of ids) names.push(await hintOver(/** @type {Element} */ (tool(id))));
  const snapHint = await hintOver(/** @type {Element} */ (magnet));
  check('item 95: pointing at a tool button names it in the hint bar, with what it does (and Snap for the magnet)',
    ids.every((id, i) => names[i].startsWith(/** @type {any} */ (want)[id] + ' |') && names[i].length > 30) && snapHint.startsWith('Snap |'), names.concat(snapHint).join(' // '));

  // ---- the snap menu
  await press(magnet);
  const pop = /** @type {HTMLElement} */ (row.querySelector('.pl-snap-pop'));
  const items = [...row.querySelectorAll('.pl-snap-item')];
  const labels = items.map((b) => (b.textContent || '').trim()).join(',');
  check('item 95: the magnet opens the snap menu: FL\'s choices in FL\'s order, lines between the groups, the one in force (Beat) marked',
    !!pop && !pop.hidden && ui().openChoice === 'pl|snap'
    && labels === 'Main,Line,Cell,(none),1/6 step,1/4 step,1/3 step,1/2 step,Step,1/6 beat,1/4 beat,1/3 beat,1/2 beat,Beat,Bar,Events,Markers'
    && row.querySelectorAll('.pl-snap-sep').length === 4
    && row.querySelectorAll('.pl-snap-item.is-current').length === 1 && !!row.querySelector('.pl-snap-item.is-current[data-id="beat"]'), labels);
  const fine = items.filter((b) => b.classList.contains('is-fine')).map((b) => /** @type {any} */ (b).dataset.id).join(',');
  await press(row.querySelector('.pl-snap-item[data-id="beat3"]'));
  // Item 96 (song format 20): blocks can sit on a part of a step, so these are ordinary choices now.
  check('item 96: the triplet and part-step choices are no longer faint, and a click on one (1/3 beat) sets the snap and closes the menu',
    fine === '' && ui().playlist.snap === 'beat3' && pop.hidden, fine + ' snap ' + ui().playlist.snap);
  await press(magnet);
  await press(row.querySelector('.pl-snap-item[data-id="bar"]'));
  check('item 95: a pick in the menu sets the snap, closes the menu and shows its name beside the magnet',
    ui().playlist.snap === 'bar' && pop.hidden && /Bar/.test(/** @type {any} */ (row.querySelector('.pl-snap-name-text')).textContent), ui().playlist.snap);
  await press(magnet);
  d.act('cancel');
  await shown(d);
  check('item 95: Escape (cancel) closes the open snap menu', pop.hidden && ui().openChoice === '');
  check('item 95: picking tools and snaps and opening the menu moved nothing in the playlist\'s head', places() === before, before + ' // ' + places());

  // ---- every pickable snap: a real Draw click on lane 0 at step 21.4 (zoom 8 px a step)
  await press(tool('draw'));
  /**
   * @param {string} id
   * @param {number} step
   * @param {number} [lane]
   * @returns {Promise<number>} where the block the click put down starts (-1: none)
   */
  const landAt = async (id, step, lane) => {
    await clearAll();
    d.act('plSnap', { id });
    await shown(d);
    await click(at(lane || 0, step));
    const b = blocks().find((p) => p.lane === (lane || 0) && p.patternId === pid);
    return b ? b.startStep : -1;
  };
  /** @type {Object<string, number>} */
  const got = {};
  for (const id of ['bar', 'beat', 'beat2', 'beat4', 'step', 'none']) got[id] = await landAt(id, 21.4);
  check('item 95: a Draw click lands in its cell with Bar 16, Beat 20, 1/2 beat 20, 1/4 beat 21, Step 21, (none) 21',
    got.bar === 16 && got.beat === 20 && got.beat2 === 20 && got.beat4 === 21 && got.step === 21 && got.none === 21, JSON.stringify(got));
  // Item 96: the part-step and triplet snaps put a block on a part of a step (a click at 21.9 steps).
  /**
   * @param {string} id
   * @returns {Promise<number>} where the block the click put down starts, in ticks (-1: none)
   */
  const landTicks = async (id) => {
    await landAt(id, 21.9);
    const b = /** @type {any} */ (blocks().find((p) => p.lane === 0 && p.patternId === pid));
    return b ? b.startStep * 24 + (b.startFine || 0) : -1;
  };
  /** @type {Object<string, number>} */
  const fineGot = {};
  for (const id of ['step6', 'step4', 'step3', 'step2', 'beat6', 'beat3']) fineGot[id] = (await landTicks(id)) - 21 * 24;
  check('item 96: a Draw click at 21.9 steps lands on a part of a step: 1/6 step 21 + 20 ticks, 1/4 step + 18, 1/3 step + 16, 1/2 step + 12, 1/6 beat + 8, 1/3 beat + 8',
    fineGot.step6 === 20 && fineGot.step4 === 18 && fineGot.step3 === 16 && fineGot.step2 === 12 && fineGot.beat6 === 8 && fineGot.beat3 === 8, JSON.stringify(fineGot));
  // A dragged block lands on a 1/3 step line: from step 4, dragged 2.4 steps, it starts at 6 1/3 (6 + 8 ticks).
  await clearAll();
  d.store.request({ op: 'placeAdd', placement: { id: 'f96', patternId: pid, lane: 0, startStep: 4, lengthSteps: 16 } });
  d.act('plSnap', { id: 'step3' });
  await shown(d);
  await drag(at(0, 10), at(0, 12.4));
  // Copies: an undo changes the block in place.
  const f96 = JSON.parse(JSON.stringify(song().placements.f96 || null));
  d.act('undo');
  await shown(d);
  const f96back = JSON.parse(JSON.stringify(song().placements.f96 || null));
  check('item 96: with the 1/3 step snap a dragged block lands on a part of a step (6 + 8 ticks, 16 steps long); one undo puts it back on step 4',
    !!f96 && f96.startStep === 6 && f96.startFine === 8 && f96.lengthSteps === 16 && !('lengthFine' in f96) && !!f96back && f96back.startStep === 4 && !('startFine' in f96back),
    JSON.stringify([f96, f96back]));
  // Main follows the top bar's Snap button: off = no snap; on = the piano roll's snap (a beat here).
  const recWas = ui().recSnap;
  if (ui().recSnap) d.act('recSnapToggle');
  const mainOff = await landAt('main', 22.6);
  d.act('recSnapToggle');
  ui().roll.snap = 96;
  const mainOn = await landAt('main', 22.6);
  if (ui().recSnap !== recWas) d.act('recSnapToggle');
  check('item 95: Main follows the top bar\'s Snap button: off, no snap (22); on, the piano roll\'s snap, a beat (20)', mainOff === 22 && mainOn === 20, mainOff + ' ' + mainOn);
  // Line and Cell use the grid drawn at the zoom: 3 px a step draws a line every beat.
  ui().playlist.zoomX = 3;
  d.act('viewChange', { view: 'playlist', dx: 0, dy: 0, zoom: 1, anchor: 0 });
  await shown(d);
  const line = await landAt('line', 22.6);
  const cell = await landAt('cell', 22.6);
  ui().playlist.zoomX = 8;
  d.act('viewChange', { view: 'playlist', dx: 0, dy: 0, zoom: 1, anchor: 0 });
  await shown(d);
  const lineFine = await landAt('line', 22.6);
  check('item 95: Line lands on the nearest line drawn (a beat apart at 3 px a step: 24), Cell at the start of the cell (20); zoomed in (single steps drawn) Line gives 23',
    line === 24 && cell === 20 && lineFine === 23, [line, cell, lineFine].join(' '));
  // Events: a click near the end of another block lands on it; far from any, single steps.
  await clearAll();
  d.store.request({ op: 'placeAdd', placement: { id: 'ev-a', patternId: pid, lane: 1, startStep: 0, lengthSteps: 16 } });
  d.act('plSnap', { id: 'events' });
  await shown(d);
  await click(at(0, 17.2));
  const evNear = blocks().find((p) => p.lane === 0);
  d.act('undo');
  await shown(d);
  await click(at(0, 29.3));
  const evFar = blocks().find((p) => p.lane === 0);
  // A drag of a block: its end lands on another block's start when near.
  await clearAll();
  d.store.request({ op: 'placeAdd', placement: { id: 'ev-b', patternId: pid, lane: 1, startStep: 40, lengthSteps: 16 } });
  d.store.request({ op: 'placeAdd', placement: { id: 'ev-c', patternId: pid, lane: 0, startStep: 4, lengthSteps: 16 } });
  await shown(d);
  await drag(at(0, 10), at(0, 10 + 19.3));
  const evDrag = song().placements['ev-c'];
  check('item 95: Events: a click near another block\'s end lands on it (16), far from any on single steps (29); a dragged block\'s end lands on another block\'s start (ends at 40)',
    !!evNear && evNear.startStep === 16 && !!evFar && evFar.startStep === 29 && !!evDrag && evDrag.startStep + evDrag.lengthSteps === 40,
    JSON.stringify([evNear, evFar, evDrag].map((p) => p && p.startStep)));
  // Markers: a click near a marker lands on it.
  await clearAll();
  d.store.request({ op: 'markerAdd', marker: { id: 'm95', step: 37, name: 'M' } });
  d.act('plSnap', { id: 'markers' });
  await shown(d);
  await click(at(0, 38.1));
  const mk = blocks().find((p) => p.lane === 0);
  check('item 95: Markers: a click near a marker lands on it (37)', !!mk && mk.startStep === 37, JSON.stringify(mk));
  d.act('plSnap', { id: 'beat' });

  // ---- Paint: a drag paints a run without Shift, one undo step
  await clearAll();
  await press(tool('paint'));
  const hash0 = d.hash();
  await drag(at(0, 1), at(0, 70), {}, [0.3, 1]);
  const run = shape(blocks());
  d.act('undo');
  await shown(d);
  check('item 95: the Paint tool: a drag on a lane paints copies back to back (0, 16, 32, 48, 64) without Shift; one undo takes them all',
    run === '0:0+16 0:16+16 0:32+16 0:48+16 0:64+16' && blocks().length === 0 && d.hash() === hash0, run);

  // ---- Mute: a click mutes a block
  await clearAll();
  d.store.request({ op: 'placeAdd', placement: { id: 'mu-a', patternId: pid, lane: 0, startStep: 0, lengthSteps: 16 } });
  await press(tool('mute'));
  await click(at(0, 8));
  check('item 95: the Mute tool: a click on a block mutes it', song().placements['mu-a'].muted === true, JSON.stringify(song().placements['mu-a']));

  // ---- Slice: a click cuts one block; a drag cuts every block the line crosses; Shift slants it
  await clearAll();
  d.store.request({ op: 'batch', edits: [0, 1, 2].map((lane) => ({ op: 'placeAdd', placement: { id: 'sl-' + lane, patternId: pid, lane, startStep: 0, lengthSteps: 16 } })) });
  await press(tool('slice'));
  await click(at(2, 4.3));
  const one = shape(blocks().filter((p) => p.lane === 2));
  const h1 = d.hash();
  await drag(at(0, 8.2), at(1, 8.2), {}, [0.5, 1]);
  const two = shape(blocks().filter((p) => p.lane < 2));
  d.act('undo');
  await shown(d);
  const undone = d.hash() === h1;
  await drag(at(0, 4.1), at(1, 12.1), { shiftKey: true }, [0.5, 1]);
  const slant = shape(blocks().filter((p) => p.lane < 2));
  check('item 95: the Slice tool: a click cuts the block there (4); a drag up and down cuts every block it crosses at one place (8), one undo step; Shift + drag cuts each where the slanted line crosses it',
    one === '2:0+4 2:4+12' && two === '0:0+8 0:8+8 1:0+8 1:8+8' && undone && /^0:0\+(4|8) 0:(4|8)\+(12|8) 1:0\+(8|12) 1:(8|12)\+(8|4)$/.test(slant) && slant !== two,
    [one, two, undone, slant].join(' / '));
  check('item 95: no cut line is left on screen after a slice', !ui().playlist.knife);

  // ---- Select: a drag picks a box
  await clearAll();
  d.store.request({ op: 'batch', edits: [0, 1].map((lane) => ({ op: 'placeAdd', placement: { id: 'se-' + lane, patternId: pid, lane, startStep: 16, lengthSteps: 16 } })) });
  await press(tool('select'));
  await drag(at(0, 10), at(1, 20));
  check('item 95: the Select tool: a drag picks the blocks in the box', ui().playlist.picked.size === 2, String(ui().playlist.picked.size));
  d.act('placeSelect', { ids: [] });

  // ---- Playback: press and hold plays from there (through the engine), let go stops
  await clearAll();
  await press(tool('play'));
  // Item 109: while the loop is on, Song mode goes round the loop region, so a loop left on by an
  // earlier check would take the play position away from 32. The loop is off here.
  const lp = d.sessionStore.session.loop;
  d.sessionStore.request({ op: 'loopSet', on: false, startStep: lp.startStep, endStep: lp.endStep });
  d.sessionStore.request({ op: 'seek', step: 4 });
  await shown(d);
  const p = at(0, 33.5);
  el.dispatchEvent(pev('pointerdown', p));
  const plays = await until(() => { const m = d.meter(); return !!m && m.playing && m.mode === 'song'; }, 4000);
  const s1 = d.sessionStore.session;
  await sleep(500);
  const m1 = d.meter();
  const held = { playing: s1.playing, mode: s1.mode, from: s1.fromStep, step: m1 ? m1.step : -1 };
  check('item 95: the Playback tool: a press and hold on a lane plays the song from there (snapped to the beat: 32), heard through the engine (its play position runs from 32)',
    plays && held.from === 32 && held.step >= 32 && held.step < 48, JSON.stringify(held));
  check('item 95: the speakers stay silent while the Playback tool plays (muted)', d.outputPeakNow() === 0, String(d.outputPeakNow()));
  root.dispatchEvent(pev('pointerup', p, { buttons: 0 }));
  const stopped = await until(() => { const m = d.meter(); return !!m && !m.playing; }, 4000);
  check('item 95: letting go stops it (the engine stops) and the play start goes back to where it was (4)',
    stopped && !d.sessionStore.session.playing && d.sessionStore.session.fromStep === 4 && ui().playlist.audition === null,
    JSON.stringify({ stopped, from: d.sessionStore.session.fromStep }));
  await press(tool('draw'));
  d.sessionStore.request({ op: 'seek', step: 0 });
  await clearAll();
}
