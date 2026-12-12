// Play check for song format 15 (FL's last playlist bits), driven with real pointer, modifier, key and
// wheel events on the game's own canvas, lane names and lane menu:
//   - block mute: a double right-click on empty space picks the Mute tool; with it a click mutes a
//     block, a drag mutes (or unmutes) every block it crosses, each gesture one undo step; Right Alt +
//     click mutes the picked blocks (Draw tool); Alt+M mutes the picked blocks, Alt+Shift+M unmutes
//     them; a muted block is drawn greyed;
//   - the track header: a double-click on a lane's name opens its menu ready to name it (Enter keeps
//     the name), F2 names the lane under the pointer, a right-click opens the menu; its colours, Mute
//     all clips, Unmute all clips, Insert one, Delete, Clone, Move down; each one undo step; Shift +
//     wheel over a named, coloured lane moves its name and colour along with its blocks;
//   - zoom: Ctrl + right-drag zooms to the area, Ctrl + right click goes back (and then to the whole
//     song and back), Ctrl + Shift + right click on a block zooms to it, in the playlist; Ctrl +
//     right-drag and Ctrl + right click in the piano roll. Nothing of the song changes.
// ?only=fltrack runs only this part (after the start checks).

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
export async function checkFlTrack(win, d, t) {
  const { check } = t;
  try {
    await run(win, d, t);
  } catch (err) {
    check('format 15 (FL track): the checks ran to the end', false, String(err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err).slice(0, 400));
  }
}

/**
 * @param {any} win
 * @param {any} d
 * @param {Tools} t
 * @returns {Promise<void>}
 */
async function run(win, d, t) {
  const { check, sleep, until, shown } = t;
  const P = 'format 15: ';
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
  Object.assign(ui().playlist, { zoomX: 8, scrollX: 0, scrollY: 0, rowH: 40, unzoom: null });
  d.act('viewChange', { view: 'playlist', dx: 0, dy: 0, zoom: 1, anchor: 0 });
  await shown(d);
  await sleep(300);
  const el = /** @type {any} */ (doc.querySelector('.pane-playlist .pl-canvas'));
  const root = doc.getElementById('game');
  if (!el || !root) { check(P + 'the playlist canvas is there', false); return; }
  const rulerH = () => (doc.querySelector('.pane-playlist .pl-corner').getBoundingClientRect().bottom - doc.querySelector('.pane-playlist .pl-canvas').getBoundingClientRect().top); // the ruler's own height: the corner also holds the scroll strip above it (item 106), the canvas starts under the strip
  /** @param {number} lane @param {number} step @returns {{x: number, y: number}} */
  const at = (lane, step) => {
    const r = el.getBoundingClientRect();
    const pl = ui().playlist;
    return { x: r.left + (step - pl.scrollX) * pl.zoomX, y: r.top + rulerH() + (lane - pl.scrollY + 0.5) * Math.round(pl.rowH) };
  };
  /**
   * @param {string} type
   * @param {{x: number, y: number}} p
   * @param {any} [more]
   * @returns {any}
   */
  const pev = (type, p, more) => new win.PointerEvent(type, Object.assign({ clientX: p.x, clientY: p.y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true }, more || {}));
  const R = { button: 2, buttons: 2 };
  /** @param {any} m @returns {any} the keys held with the right button */
  const right = (m) => Object.assign({}, m || {}, R);
  /** @param {any} m @returns {any} */
  const rightUp = (m) => Object.assign({}, m || {}, { button: 2, buttons: 0 });
  /**
   * A drag in a few moves, keys held (left button unless the keys say otherwise).
   * @param {{x: number, y: number}} a
   * @param {{x: number, y: number}} b
   * @param {any} [mods]
   * @returns {Promise<void>}
   */
  const drag = async (a, b, mods) => {
    const up = Object.assign({}, mods || {}, { buttons: 0 });
    el.dispatchEvent(pev('pointerdown', a, mods));
    for (const f of [0.2, 0.5, 0.8, 1]) {
      root.dispatchEvent(pev('pointermove', { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, mods));
      await sleep(40);
    }
    root.dispatchEvent(pev('pointerup', b, up));
    await sleep(400);
    await shown(d);
  };
  /** @param {{x: number, y: number}} p @param {any} [mods] @param {any} [upMods] @returns {Promise<void>} */
  const click = async (p, mods, upMods) => {
    el.dispatchEvent(pev('pointerdown', p, mods));
    root.dispatchEvent(pev('pointerup', p, upMods || Object.assign({}, mods || {}, { buttons: 0 })));
    await sleep(400);
    await shown(d);
  };
  /**
   * A key pressed and let go on the game's window.
   * @param {string} code
   * @param {string} key
   * @param {any} [mods]
   * @param {any} [target]
   * @returns {Promise<void>}
   */
  const key = async (code, key, mods, target) => {
    const to = target || win;
    to.dispatchEvent(new win.KeyboardEvent('keydown', Object.assign({ code, key, bubbles: true, cancelable: true }, mods || {})));
    to.dispatchEvent(new win.KeyboardEvent('keyup', Object.assign({ code, key, bubbles: true }, mods || {})));
    await sleep(100);
    await shown(d);
  };
  /**
   * Enter in a text field: keyboard.js blurs it, and the blur sends the text. A headless browser's
   * page has no focus of its own, so the browser sends no focusout on that blur; it is sent here then.
   * @param {HTMLInputElement} f
   * @returns {Promise<void>}
   */
  const enter = async (f) => {
    await key('Enter', 'Enter', {}, f);
    if (!doc.hasFocus()) f.dispatchEvent(new win.FocusEvent('focusout', { bubbles: true }));
    await sleep(100);
    await shown(d);
  };
  /** @param {number} lane @returns {HTMLElement|null} the name of a lane in the track header */
  const nameOf = (lane) => doc.querySelector('.pane-playlist .pl-name[data-lane="' + lane + '"]');
  /** @param {Element} e @returns {{x: number, y: number}} */
  const mid = (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width * 0.7, y: r.top + r.height / 2 }; };
  /**
   * A real click on an element (pointer down and up, then the click the browser makes of them).
   * @param {Element} e
   * @returns {Promise<void>}
   */
  const press = async (e) => {
    const p = mid(e);
    e.dispatchEvent(pev('pointerdown', p));
    e.dispatchEvent(pev('pointerup', p, { buttons: 0 }));
    e.dispatchEvent(new win.MouseEvent('click', { clientX: p.x, clientY: p.y, button: 0, detail: 1, bubbles: true, cancelable: true }));
    await sleep(60);
    await shown(d);
  };
  /** @param {Element} e @returns {Promise<void>} a right click: the browser's contextmenu event */
  const rightClick = async (e) => {
    const p = mid(e);
    e.dispatchEvent(pev('pointerdown', p, R));
    e.dispatchEvent(pev('pointerup', p, { button: 2, buttons: 0 }));
    e.dispatchEvent(new win.MouseEvent('contextmenu', { clientX: p.x, clientY: p.y, button: 2, bubbles: true, cancelable: true }));
    await sleep(60);
    await shown(d);
  };
  /** @param {string} tool @returns {HTMLButtonElement|null} an item of the open lane menu */
  const menuItem = (tool) => doc.querySelector('.pl-menu-pop [data-action="laneTool"][data-tool="' + tool + '"]');
  const menuOpen = () => { const m = doc.querySelector('.pl-menu-pop'); return !!m && !m.hidden; };
  /** @param {any[]} list @returns {string} */
  const shape = (list) => list.map((p) => p.id + '@' + p.lane + (p.muted ? 'M' : '')).sort().join(' ');
  /**
   * How grey the middle of a block is drawn (the largest gap between its red, green and blue).
   * @param {number} lane
   * @param {number} step
   * @returns {number}
   */
  const colourAt = (lane, step) => {
    const p = at(lane, step);
    const r = el.getBoundingClientRect();
    const k = el.width / r.width;
    const px = el.getContext('2d').getImageData(Math.round((p.x - r.left) * k), Math.round((p.y - r.top) * k + 6 * k), 1, 1).data;
    return Math.max(px[0], px[1], px[2]) - Math.min(px[0], px[1], px[2]);
  };

  d.store.request({ op: 'batch', edits: [
    { op: 'placeAdd', placement: { id: 'b-a', patternId: pid, lane: 0, startStep: 0, lengthSteps: 16 } },
    { op: 'placeAdd', placement: { id: 'b-b', patternId: pid, lane: 0, startStep: 16, lengthSteps: 16 } },
    { op: 'placeAdd', placement: { id: 'b-c', patternId: pid, lane: 1, startStep: 0, lengthSteps: 16 } },
    { op: 'placeAdd', placement: { id: 'b-d', patternId: pid, lane: 2, startStep: 32, lengthSteps: 16 } },
  ] });
  d.act('placeSelect', { ids: [] });
  await shown(d);
  await sleep(200);
  const hash0 = d.hash();

  // ---- the Mute tool: a double right-click on empty space picks it.
  const empty = at(3, 80);
  el.dispatchEvent(pev('pointerdown', empty, R));
  root.dispatchEvent(pev('pointerup', empty, rightUp()));
  const oneRight = ui().playlist.tool;
  await sleep(60);
  el.dispatchEvent(pev('pointerdown', empty, R));
  root.dispatchEvent(pev('pointerup', empty, rightUp()));
  await sleep(400);
  await shown(d);
  check(P + 'a double right-click on empty space (real pointer) picks the Mute tool (one right click does not); the song stays as it was',
    oneRight === 'draw' && ui().playlist.tool === 'mute' && d.hash() === hash0, oneRight + ' -> ' + ui().playlist.tool);
  const greyBefore = colourAt(0, 8);
  await click(at(0, 8));
  const greyAfter = colourAt(0, 8);
  check(P + 'Mute tool: a click on a block mutes it, the others play on', shape(blocks()) === 'b-a@0M b-b@0 b-c@1 b-d@2', shape(blocks()));
  check(P + 'a muted block is drawn greyed (its colour goes out)', greyBefore > 30 && greyAfter < greyBefore / 3, greyBefore + ' -> ' + greyAfter);
  await click(at(0, 8));
  check(P + 'Mute tool: a second click unmutes it', shape(blocks()) === 'b-a@0 b-b@0 b-c@1 b-d@2', shape(blocks()));
  await drag(at(0, 4), at(0, 28));
  const swept = shape(blocks());
  await drag(at(0, 20), at(0, 2));
  const back = shape(blocks());
  d.act('undo');
  await shown(d);
  const undone = shape(blocks());
  check(P + 'Mute tool: a drag mutes every block it crosses (the first decides: mute), a drag over muted ones unmutes them, each drag one undo step',
    swept === 'b-a@0M b-b@0M b-c@1 b-d@2' && back === 'b-a@0 b-b@0 b-c@1 b-d@2' && undone === swept, JSON.stringify({ swept, back, undone }));
  d.act('undo');
  d.act('undo');
  d.act('undo');
  await shown(d);
  check(P + 'undo takes every mute back', d.hash() === hash0, shape(blocks()));

  // ---- Right Alt + click and Alt+M / Alt+Shift+M (Draw tool).
  d.act('tabSelect', { group: 'plTool', id: 'draw' });
  d.act('placeSelect', { ids: ['b-c', 'b-d'] });
  await shown(d);
  // Right Alt on Windows comes as Ctrl + Alt: the pointer layer knows it by its key code.
  win.dispatchEvent(new win.KeyboardEvent('keydown', { code: 'AltRight', key: 'AltGraph', ctrlKey: true, altKey: true, bubbles: true, cancelable: true }));
  await sleep(30);
  await click(at(1, 8), { ctrlKey: true, altKey: true });
  win.dispatchEvent(new win.KeyboardEvent('keyup', { code: 'AltRight', key: 'AltGraph', bubbles: true }));
  await sleep(60);
  const ra = shape(blocks());
  d.act('undo');
  await shown(d);
  check(P + 'Right Alt + click on a picked block (real key and pointer) mutes every picked block, one undo step; the block is not moved or copied',
    ra === 'b-a@0 b-b@0 b-c@1M b-d@2M' && d.hash() === hash0 && blocks().length === 4, ra);
  d.act('placeSelect', { ids: ['b-a', 'b-d'] });
  await shown(d);
  await key('KeyM', 'm', { altKey: true });
  const am = shape(blocks());
  await key('KeyM', 'M', { altKey: true, shiftKey: true });
  const asm = shape(blocks());
  check(P + 'Alt+M mutes the picked blocks, Alt+Shift+M unmutes them', am === 'b-a@0M b-b@0 b-c@1 b-d@2M' && asm === 'b-a@0 b-b@0 b-c@1 b-d@2', JSON.stringify({ am, asm }));
  d.act('undo');
  d.act('undo');
  d.act('placeSelect', { ids: [] });
  await shown(d);

  // ---- the track header: names. While a menu is open the keys' shortcuts (Ctrl+Z too) do nothing,
  // as everywhere in the game: each undo here closes the menu first.
  const hashT = d.hash();
  const n1 = nameOf(1);
  if (!n1) { check(P + 'the lane names are there', false); return; }
  await press(n1);
  await press(/** @type {Element} */ (nameOf(1)));
  await sleep(150);
  await shown(d);
  const field = /** @type {HTMLInputElement|null} */ (doc.querySelector('.pl-menu-pop .pl-menu-field[data-change="laneName"]'));
  check(P + 'a double-click on a lane\'s name (real clicks) opens its menu ready to name it (the name field has the focus)',
    menuOpen() && !!ui().plMenu && ui().plMenu.kind === 'lane' && ui().plMenu.lane === 1 && !!field && doc.activeElement === field,
    JSON.stringify({ menu: ui().plMenu, focus: doc.activeElement && doc.activeElement.className }));
  if (!field) return;
  field.value = '  Drums  ';
  await enter(field);
  const named = nameOf(1);
  check(P + 'Enter keeps the name (trimmed): the lane is called Drums in the song and in the header',
    JSON.stringify(song().lanes) === '{"1":{"name":"Drums"}}' && !!named && named.textContent === 'Drums' && named.classList.contains('is-named'),
    JSON.stringify(song().lanes) + ' / ' + (named && named.textContent));
  d.act('cancel');
  await shown(d);
  el.dispatchEvent(pev('pointermove', at(2, 60), { buttons: 0 }));
  await sleep(80);
  await key('F2', 'F2');
  await sleep(100);
  const f2 = ui().plMenu;
  const field2 = /** @type {HTMLInputElement|null} */ (doc.querySelector('.pl-menu-pop .pl-menu-field[data-change="laneName"]'));
  if (field2) { field2.value = 'Bass'; await enter(field2); }
  check(P + 'F2 names the lane under the pointer (Track 3 here)', !!f2 && f2.kind === 'lane' && f2.lane === 2 && song().lanes[2] && song().lanes[2].name === 'Bass',
    JSON.stringify({ f2, lanes: song().lanes }));
  d.act('cancel'); d.act('undo');
  await shown(d);
  check(P + 'naming a lane is one undo step', JSON.stringify(song().lanes) === '{"1":{"name":"Drums"}}', JSON.stringify(song().lanes));
  d.act('cancel');
  await shown(d);

  // ---- the track menu (a right-click on the name).
  await rightClick(/** @type {Element} */ (nameOf(1)));
  check(P + 'a right-click on a lane\'s name opens its menu', menuOpen() && !!ui().plMenu && ui().plMenu.kind === 'lane' && ui().plMenu.lane === 1, JSON.stringify(ui().plMenu));
  const sw = doc.querySelector('.pl-menu-pop [data-action="laneColor"][data-color="5"]');
  if (sw) await press(sw);
  const coloured = nameOf(1);
  check(P + 'a colour in the menu colours the lane\'s name', !!song().lanes[1] && song().lanes[1].color === 5 && !!coloured && coloured.classList.contains('is-colored'),
    JSON.stringify(song().lanes));
  const hashC = d.hash();
  /** @param {string} tool @returns {Promise<boolean>} whether the item was there and could be pressed */
  const item = async (tool) => {
    if (!menuOpen()) { await rightClick(/** @type {Element} */ (nameOf(1))); }
    const b = menuItem(tool);
    if (!b || b.disabled) return false;
    await press(b);
    return true;
  };
  // A second block on lane 1, so the lane has two.
  d.store.request({ op: 'placeAdd', placement: { id: 'b-e', patternId: pid, lane: 1, startStep: 48, lengthSteps: 16 } });
  await shown(d);
  const hashE = d.hash();
  const mc = await item('muteClips');
  const muted = shape(blocks());
  const uc = await item('unmuteClips');
  const unmuted = shape(blocks());
  d.act('cancel'); d.act('undo');
  await shown(d);
  const one = shape(blocks());
  check(P + 'Mute all clips mutes every block on the lane (other lanes as they were), Unmute all clips unmutes them, each one undo step',
    mc && uc && muted === 'b-a@0 b-b@0 b-c@1M b-d@2 b-e@1M' && unmuted === 'b-a@0 b-b@0 b-c@1 b-d@2 b-e@1' && one === muted,
    JSON.stringify({ mc, uc, muted, unmuted, one }));
  d.act('cancel'); d.act('undo');
  await shown(d);
  const ins = await item('insert');
  const afterIns = { b: shape(blocks()), lanes: JSON.stringify(song().lanes) };
  d.act('cancel'); d.act('undo');
  await shown(d);
  check(P + 'Insert one: a new empty lane; the lane and the ones under it (blocks, name, colour) move down one; one undo step',
    ins && afterIns.b === 'b-a@0 b-b@0 b-c@2 b-d@3 b-e@2' && afterIns.lanes === '{"2":{"name":"Drums","color":5}}' && d.hash() === hashE, JSON.stringify(afterIns));
  const cl = await item('clone');
  const afterClone = { b: shape(blocks()), lanes: JSON.stringify(song().lanes), n: blocks().length };
  const copies = blocks().filter((p) => p.lane === 2 && p.patternId === pid).map((p) => p.startStep).sort((x, y) => x - y).join(',');
  d.act('cancel'); d.act('undo');
  await shown(d);
  check(P + 'Clone: a copy of the lane (its blocks, name and colour) right under it, the lanes under that move down; one undo step',
    cl && afterClone.n === 7 && copies === '0,48' && afterClone.lanes === '{"1":{"name":"Drums","color":5},"2":{"name":"Drums","color":5}}' && song().placements['b-d'].lane === 2 && d.hash() === hashE,
    JSON.stringify(afterClone) + ' copies ' + copies);
  const dn = await item('down');
  const afterDown = { b: shape(blocks()), lanes: JSON.stringify(song().lanes), menu: ui().plMenu && ui().plMenu.lane };
  d.act('cancel'); d.act('undo');
  await shown(d);
  check(P + 'Move down: the lane trades places with the one under it (blocks, name, colour); the menu goes with it; one undo step',
    dn && afterDown.b === 'b-a@0 b-b@0 b-c@2 b-d@1 b-e@2' && afterDown.lanes === '{"2":{"name":"Drums","color":5}}' && afterDown.menu === 2 && d.hash() === hashE, JSON.stringify(afterDown));
  d.act('cancel');
  await shown(d);
  const del = await item('delete');
  const afterDel = { b: shape(blocks()), lanes: JSON.stringify(song().lanes) };
  d.act('cancel'); d.act('undo');
  await shown(d);
  check(P + 'Delete: the lane goes with its blocks, the lanes under it move up one; one undo step',
    del && afterDel.b === 'b-a@0 b-b@0 b-d@1' && afterDel.lanes === '{}' && d.hash() === hashE, JSON.stringify(afterDel));
  d.act('cancel');
  await shown(d);

  // ---- Shift + wheel over a named, coloured lane: its name and colour go with it.
  await sleep(900);
  const n1w = /** @type {Element} */ (nameOf(1));
  n1w.dispatchEvent(new win.WheelEvent('wheel', Object.assign({ clientX: mid(n1w).x, clientY: mid(n1w).y, deltaY: 100, deltaX: 0, deltaMode: 0, bubbles: true, cancelable: true, shiftKey: true })));
  await sleep(100);
  await shown(d);
  const wheeled = { b: shape(blocks()), lanes: JSON.stringify(song().lanes), text: (nameOf(2) || { textContent: '' }).textContent };
  d.act('cancel'); d.act('undo');
  await shown(d);
  check(P + 'Shift + wheel over a named, coloured lane (real wheel) moves it down: blocks, name and colour together; one undo step',
    wheeled.b === 'b-a@0 b-b@0 b-c@2 b-d@1 b-e@2' && wheeled.lanes === '{"2":{"name":"Drums","color":5}}' && wheeled.text === 'Drums' && d.hash() === hashE, JSON.stringify(wheeled));
  d.act('cancel'); d.act('undo'); // the second block of lane 1 goes again
  await shown(d);
  check(P + 'after all that the song is as before the menu', d.hash() === hashC, '');
  d.act('cancel'); d.act('undo');
  d.act('cancel'); d.act('undo');
  await shown(d);
  check(P + 'two more undos take the colour and the name away again', d.hash() === hashT, JSON.stringify(song().lanes));

  // ---- zoom: Ctrl + right-drag, Ctrl + right click.
  const pl = ui().playlist;
  const view0 = { zoomX: pl.zoomX, rowH: pl.rowH, scrollX: pl.scrollX, scrollY: pl.scrollY };
  const hashZ = d.hash();
  await drag(at(1, 16), at(2, 48), { ctrlKey: true, button: 2, buttons: 2 });
  const z1 = { zoomX: pl.zoomX, rowH: pl.rowH, scrollX: pl.scrollX, scrollY: pl.scrollY };
  const r = el.getBoundingClientRect();
  const rightEdge = z1.scrollX + r.width / z1.zoomX;
  check(P + 'Ctrl + right-drag in the playlist (real pointer) zooms to the area: steps 16 to 48 fill the width, lanes 2 and 3 the height; no box is left, the song is as it was',
    Math.abs(z1.scrollX - 16) < 1 && Math.abs(rightEdge - 48) < 2 && z1.scrollY === 1 && z1.zoomX > view0.zoomX * 2 && z1.rowH > view0.rowH && !ui().playlist.box && d.hash() === hashZ,
    JSON.stringify({ z1, rightEdge, w: r.width }));
  await click(at(1, 20), { ctrlKey: true, button: 2, buttons: 2 }, rightUp({ ctrlKey: true }));
  const z2 = { zoomX: pl.zoomX, rowH: pl.rowH, scrollX: pl.scrollX, scrollY: pl.scrollY };
  check(P + 'Ctrl + right click goes back to the view before the zoom', JSON.stringify(z2) === JSON.stringify(view0), JSON.stringify({ z2, view0 }));
  await click(at(1, 20), { ctrlKey: true, button: 2, buttons: 2 }, rightUp({ ctrlKey: true }));
  const z3 = { zoomX: pl.zoomX, scrollX: pl.scrollX };
  await click(at(0, 4), { ctrlKey: true, button: 2, buttons: 2 }, rightUp({ ctrlKey: true }));
  const z4 = { zoomX: pl.zoomX, rowH: pl.rowH, scrollX: pl.scrollX, scrollY: pl.scrollY };
  check(P + 'a second Ctrl + right click shows the whole song, a third comes back', z3.zoomX !== view0.zoomX && JSON.stringify(z4) === JSON.stringify(view0), JSON.stringify({ z3, z4 }));
  await click(at(2, 40), { ctrlKey: true, shiftKey: true, button: 2, buttons: 2 }, rightUp({ ctrlKey: true, shiftKey: true }));
  const z5 = { zoomX: pl.zoomX, scrollX: pl.scrollX, scrollY: pl.scrollY };
  check(P + 'Ctrl + Shift + right click on a block zooms to that block (as far as the zoom goes); nothing is rubbed out',
    z5.scrollX === 32 && z5.scrollY === 2 && z5.zoomX > view0.zoomX && blocks().length === 4 && d.hash() === hashZ, JSON.stringify(z5));
  await click(at(2, 40), { ctrlKey: true, button: 2, buttons: 2 }, rightUp({ ctrlKey: true }));
  check(P + 'and Ctrl + right click goes back from there', pl.zoomX === view0.zoomX && pl.scrollX === view0.scrollX, JSON.stringify({ zoomX: pl.zoomX, scrollX: pl.scrollX }));

  // ---- the piano roll: Ctrl + right-drag, Ctrl + right click.
  const synth = song().trackOrder.find((/** @type {string} */ id) => song().tracks[id].kind === 'synth');
  d.act('trackSelect', { id: synth });
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
  d.windows.show('pianoroll');
  d.windows.place('pianoroll', { x: 0, y: 0, w: 1100, h: 520 });
  const r0 = ui().roll;
  Object.assign(r0, { fit: null, scrollY: 72, scrollX: 0, zoomX: 30, rowH: 16, unzoom: null });
  d.act('viewChange', { view: 'roll', dx: 0, dy: 0, zoom: 1, anchor: 0 });
  await sleep(200);
  await shown(d);
  const rel = /** @type {any} */ (doc.querySelector('.pane-pianoroll .roll-canvas'));
  if (!rel) { check(P + 'the piano roll shows', false); return; }
  const css = win.getComputedStyle(doc.documentElement);
  const rem = parseFloat(css.fontSize) || 16;
  const px = (/** @type {string} */ name) => { const v = css.getPropertyValue(name).trim(); const n = parseFloat(v); return v.endsWith('rem') ? n * rem : n; };
  const keysW = Math.round(px('--roll-keys-w'));
  const rRuler = Math.round(px('--roll-ruler-h'));
  /** @param {number} step @param {number} pitch @returns {{x: number, y: number}} */
  const rat = (step, pitch) => {
    const b = rel.getBoundingClientRect();
    const v = ui().roll;
    return { x: b.left + keysW + (step - v.scrollX) * v.zoomX, y: b.top + rRuler + (Math.round(v.scrollY) - pitch + 0.5) * Math.max(1, Math.round(v.rowH)) };
  };
  const rv0 = { zoomX: r0.zoomX, rowH: r0.rowH, scrollX: r0.scrollX, scrollY: r0.scrollY };
  const a = rat(2, 66);
  const b = rat(10, 60);
  rel.dispatchEvent(pev('pointerdown', a, { ctrlKey: true, button: 2, buttons: 2 }));
  for (const f of [0.3, 0.7, 1]) {
    root.dispatchEvent(pev('pointermove', { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, { ctrlKey: true, button: 2, buttons: 2 }));
    await sleep(40);
  }
  root.dispatchEvent(pev('pointerup', b, rightUp({ ctrlKey: true })));
  await sleep(300);
  await shown(d);
  const rv1 = { zoomX: r0.zoomX, rowH: r0.rowH, scrollX: r0.scrollX, scrollY: r0.scrollY };
  check(P + 'Ctrl + right-drag in the piano roll (real pointer) zooms to the area: from step 2, pitch 66 at the top, larger steps and rows; no note is touched',
    Math.abs(rv1.scrollX - 2) < 0.6 && Math.round(rv1.scrollY) === 66 && rv1.zoomX > rv0.zoomX * 2 && rv1.rowH > rv0.rowH && !r0.box && d.hash() === hashZ,
    JSON.stringify({ rv0, rv1 }));
  await sleep(400);
  const c = rat(4, 64);
  rel.dispatchEvent(pev('pointerdown', c, { ctrlKey: true, button: 2, buttons: 2 }));
  root.dispatchEvent(pev('pointerup', c, rightUp({ ctrlKey: true })));
  await sleep(300);
  await shown(d);
  const rv2 = { zoomX: r0.zoomX, rowH: r0.rowH, scrollX: r0.scrollX, scrollY: r0.scrollY };
  check(P + 'Ctrl + right click in the piano roll goes back to the view before', JSON.stringify(rv2) === JSON.stringify(rv0), JSON.stringify({ rv2, rv0 }));
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
}
