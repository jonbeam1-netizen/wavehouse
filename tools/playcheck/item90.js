// Items 90 and 93, with real pointer events through the input layer, on a fresh song:
//   - item 90 (a friend's report on 0.006: notes drawn across a few bars, then taken away, and the
//     pattern still played through the empty bars): notes painted across bars 1 to 4 in the piano
//     roll (Paint tool), then rubbed out with one right-drag; notes clicked into bars 1 to 4 (Draw)
//     and right-clicked away one by one; hits clicked into bars 1 to 4 of the step sequencer and
//     clicked away again. Each time the pattern is back to one bar and the block on the playlist
//     that followed it is one bar again; the rub-out is one undo step (undo gives the 4 bars back,
//     redo the 1 bar). Then the sound engine: in Pattern mode the one hit left in bar 1 comes round
//     every bar (the engine loops 1 bar, not the 4 bars the pattern had), the speakers muted.
//   - item 93: one Draw press that puts a note past the pattern's end and drags it on (to a later
//     bar, back into bar 1, from bar 1 out past the end), and a note's end dragged past the bar line:
//     undo gives back exactly the song before (hash), redo exactly the song after; also with a
//     second block right behind the first on its lane (the first could only grow up to it).
// It does not prove how anything looks, sounds or feels.

/**
 * @param {any} win      the game's window
 * @param {any} d        its GAME.debug
 * @param {{check: (name: string, pass: boolean, detail?: string) => void, sleep: (ms: number) => Promise<void>,
 *          until: (test: () => boolean, ms: number) => Promise<boolean>, shown: (d: any) => Promise<boolean>}} t
 * @returns {Promise<void>}
 */
export async function checkItem90And93(win, d, t) {
  const { check, sleep, until, shown } = t;
  const doc = win.document;
  const P90 = 'item 90: ';
  const P93 = 'item 93: ';
  try {
    await run();
  } catch (err) {
    check('items 90 and 93: the checks ran to the end', false, String(err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err).slice(0, 400));
  }
  if (d.meter() && d.meter().playing) d.act('playToggle');
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);

  async function run() {
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
    d.act('cancel');
    if (d.sessionStore.session.playing) d.act('playToggle');
    await until(() => !d.meter() || !d.meter().playing, 3000);
    d.act('newSong');
    await sleep(500);
    const song = () => d.song();
    const ui = () => d.ui();
    const synth = song().trackOrder.find((/** @type {string} */ id) => song().tracks[id].kind === 'synth');
    const kit = song().trackOrder.find((/** @type {string} */ id) => song().tracks[id].kind === 'drums');
    const pid = song().patternOrder[0];
    const len = () => song().patterns[pid].lengthSteps;
    const block = (/** @type {string} */ id) => (song().placements[id] || { lengthSteps: -1 }).lengthSteps;
    const root = doc.getElementById('game');
    const BTN = { left: [0, 1], right: [2, 2] };
    /**
     * @param {string} type
     * @param {{x: number, y: number}} p
     * @param {'left'|'right'} which
     * @returns {any}
     */
    const pev = (type, p, which) => new win.PointerEvent(type, {
      clientX: p.x, clientY: p.y, button: BTN[which][0], buttons: type === 'pointerup' ? 0 : BTN[which][1],
      pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true,
    });
    // Two presses on the roll closer than the double-click time would be a double-click.
    let lastDown = 0;
    const apart = async () => { const wait = lastDown + 400 - Date.now(); if (wait > 0) await sleep(wait); lastDown = Date.now(); };
    /**
     * A press at a, moves along to b (in `steps` moves), let go at b.
     * @param {Element} el
     * @param {{x: number, y: number}} a
     * @param {{x: number, y: number}} b
     * @param {'left'|'right'} which
     * @param {number} [steps]
     * @returns {Promise<void>}
     */
    const drag = async (el, a, b, which, steps) => {
      await apart();
      el.dispatchEvent(pev('pointerdown', a, which));
      const n = steps || 4;
      for (let i = 1; i <= n; i++) {
        root.dispatchEvent(pev('pointermove', { x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n }, which));
        await sleep(25);
      }
      root.dispatchEvent(pev('pointerup', b, which));
      await sleep(80);
      await shown(d);
    };
    /** @param {Element} el @param {{x: number, y: number}} p @param {'left'|'right'} which @returns {Promise<void>} */
    const click = async (el, p, which) => {
      await apart();
      el.dispatchEvent(pev('pointerdown', p, which));
      root.dispatchEvent(pev('pointerup', p, which));
      await sleep(80);
      await shown(d);
    };

    // A block of the pattern on the playlist, as long as the pattern (it follows the pattern's length).
    d.store.request({ op: 'placeAdd', placement: { id: 'i90-a', patternId: pid, lane: 0, startStep: 0 } });

    // ---- The piano roll, on the synth.
    d.act('trackSelect', { id: synth });
    d.windows.show('pianoroll');
    d.windows.max('pianoroll');
    await shown(d);
    const el = /** @type {any} */ (doc.querySelector('.pane-pianoroll .roll-canvas'));
    if (!el) { check(P90 + 'the piano roll shows', false); return; }
    const css = win.getComputedStyle(doc.documentElement);
    const rem = parseFloat(css.fontSize) || 16;
    const px = (/** @type {string} */ name) => { const v = css.getPropertyValue(name).trim(); const n = parseFloat(v); return v.endsWith('rem') ? n * rem : n; };
    const keysW = Math.round(px('--roll-keys-w'));
    const rulerH = Math.round(px('--roll-ruler-h'));
    const r0 = ui().roll;
    const zoom = Math.max(6, Math.floor((el.getBoundingClientRect().width - keysW - 20) / 68));
    Object.assign(r0, { fit: null, scrollY: 72, scrollX: 0, zoomX: zoom, rowH: 16, snap: 24, lastLength: 96, chord: '', scaleSnap: false });
    r0.sel = new Set();
    d.act('viewChange', { view: 'roll', dx: 0, dy: 0, zoom: 1, anchor: 0 });
    await sleep(150);
    await shown(d);
    /** @param {number} step @param {number} pitch @returns {{x: number, y: number}} */
    const at = (step, pitch) => {
      const r = el.getBoundingClientRect();
      const v = ui().roll;
      return { x: r.left + keysW + (step - v.scrollX) * v.zoomX, y: r.top + rulerH + (Math.round(v.scrollY) - pitch + 0.5) * Math.max(1, Math.round(v.rowH)) };
    };
    const notes = () => { const p = song().patterns[pid]; const part = p && p.parts[synth]; return part ? Object.values(part.notes) : []; };
    const tool = (/** @type {string} */ id) => d.act('tabSelect', { group: 'rollTool', id });

    check(P90 + 'a new song\'s pattern is one bar, its block on the playlist too', len() === 16 && block('i90-a') === 16, JSON.stringify({ len: len(), block: block('i90-a') }));

    // (1) Paint across bars 1 to 4, then one right-drag rubs them all out.
    tool('paint');
    await drag(el, at(0.5, 60), at(62, 60), 'left', 12);
    const painted = notes().length;
    const lenPainted = len();
    const blockPainted = block('i90-a');
    const hashPainted = d.hash();
    tool('draw');
    await drag(el, at(0.3, 60), at(63.5, 60), 'right', 16);
    const after1 = { notes: notes().length, len: len(), block: block('i90-a') };
    const hashRubbed = d.hash();
    check(P90 + 'Paint across bars 1 to 4 (real pointer) makes the pattern 4 bars and its block follows; one right-drag rubs every note out and both are 1 bar again',
      painted >= 12 && lenPainted === 64 && blockPainted === 64 && after1.notes === 0 && after1.len === 16 && after1.block === 16,
      JSON.stringify({ painted, lenPainted, blockPainted, after1 }));
    d.act('undo');
    await shown(d);
    const undone = d.hash() === hashPainted && len() === 64 && block('i90-a') === 64;
    d.act('redo');
    await shown(d);
    check(P90 + 'that rub-out is one undo step: undo gives the 4 bars back exactly, redo the 1 bar exactly',
      undone && d.hash() === hashRubbed && len() === 16, JSON.stringify({ undone, redone: d.hash() === hashRubbed, len: len() }));

    // (2) Draw clicks in bars 1 to 4, right-clicked away one by one.
    for (const s of [1, 17, 33, 49]) await click(el, at(s + 0.3, 62), 'left');
    const drawn = notes().map((/** @type {any} */ n) => n.start / 24).sort((a, b) => a - b);
    const lenDrawn = len();
    for (const s of [49, 33, 17, 1]) await click(el, at(s + 1, 62), 'right');
    check(P90 + 'notes clicked into bars 1 to 4 (Draw) make 4 bars; right-clicked away one by one, the pattern and its block are 1 bar again',
      JSON.stringify(drawn) === '[1,17,33,49]' && lenDrawn === 64 && notes().length === 0 && len() === 16 && block('i90-a') === 16,
      JSON.stringify({ drawn, lenDrawn, left: notes().length, len: len(), block: block('i90-a') }));
    d.windows.hide('pianoroll');

    // ---- The step sequencer, on the drum kit's first row, showing 4 bars.
    d.windows.place('sequencer', { x: 0, y: 0, w: 1380, h: 520 });
    d.windows.front('sequencer');
    if (!ui().seqKitOpen.has(kit)) d.act('seqFold', { id: kit });
    const tab = /** @type {any} */ (doc.querySelector('.pane-sequencer [data-group="patLen"][data-id="64"]'));
    if (tab) tab.click();
    await sleep(150);
    await shown(d);
    const canvas = /** @type {any} */ (doc.querySelector('.pane-sequencer .seq-canvas'));
    const row = /** @type {any} */ (doc.querySelector('.pane-sequencer [data-track="' + kit + '"][data-pitch="36"]'));
    if (!canvas || !row || ui().seqShow !== 64) { check(P90 + 'the sequencer shows the kit\'s first row, 4 bars wide', false, JSON.stringify({ canvas: !!canvas, row: !!row, show: ui().seqShow })); return; }
    const cr = canvas.getBoundingClientRect();
    const rr = row.getBoundingClientRect();
    const y = rr.top + rr.height / 2;
    /** The column under x, as the sequencer reports it for the highlight (-1: none). @param {number} x @returns {number} */
    const colAt = (x) => {
      canvas.dispatchEvent(new win.PointerEvent('pointermove', { clientX: x, clientY: y, button: -1, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true }));
      const hv = ui().seqHover;
      return hv && !hv.end && hv.trackId === kit ? hv.col : -1;
    };
    /** The middle of a step's cell on screen, found with the pointer. @param {number} col @returns {number} */
    const xOfCol = (col) => {
      const first = (/** @type {number} */ c) => {
        let lo = cr.left;
        let hi = cr.right;
        // Past the last step (the rows' end markers) there is no column: that counts as further right.
        for (let i = 0; i < 16; i++) { const mid = (lo + hi) / 2; const k = colAt(mid); if (k >= c || k === -1) hi = mid; else lo = mid; }
        return hi;
      };
      return (first(col) + first(col + 1)) / 2;
    };
    const cols = [0, 20, 36, 52];
    const xs = cols.map(xOfCol);
    const aimed = cols.map((c, i) => colAt(xs[i]));
    for (const x of xs) await click(canvas, { x, y }, 'left');
    const hits = () => { const p = song().patterns[pid]; const part = p && p.parts[kit]; return part ? Object.values(part.notes).map((/** @type {any} */ n) => n.start / 24).sort((a, b) => a - b) : []; };
    const put = hits();
    const lenSeq = len();
    for (const x of xs.slice(1).reverse()) await click(canvas, { x, y }, 'left');
    const left = hits();
    check(P90 + 'hits clicked into bars 1 to 4 of the step sequencer (real pointer) make 4 bars; clicked away again (all but the first), the pattern and its block are 1 bar again',
      JSON.stringify(aimed) === JSON.stringify(cols) && JSON.stringify(put) === '[0,20,36,52]' && lenSeq === 64 && JSON.stringify(left) === '[0]' && len() === 16 && block('i90-a') === 16,
      JSON.stringify({ aimed, put, lenSeq, left, len: len(), block: block('i90-a') }));

    // ---- The sound engine: Pattern mode loops 1 bar now, so the one hit left comes round every bar.
    d.store.request({ op: 'songSet', key: 'bpm', value: 300 });
    d.act('tabSelect', { group: 'playMode', id: 'pattern' });
    d.act('playToggle');
    const plays = await until(() => { const m = d.meter(); return !!m && m.playing && m.mode === 'pattern' && !!m.pattern && m.pattern.patternId === pid && m.pattern.on; }, 5000);
    /** @type {number[]} the song steps (from the pattern's first pass) where the kit's hit began */
    const onsets = [];
    let prevMeter = null;
    let prevLevel = 0;
    const t0 = Date.now();
    let atStep = 0;
    while (plays && Date.now() - t0 < 4500) {
      const m = d.meter();
      if (m && m !== prevMeter && m.playing && m.pattern) {
        prevMeter = m;
        atStep = m.pattern.atStep;
        const level = m.tracks && m.tracks[kit] ? m.tracks[kit] : 0;
        const rel = m.step - atStep;
        if (level > 0.003 && level > prevLevel * 2 && (onsets.length === 0 || rel - onsets[onsets.length - 1] > 6)) onsets.push(+rel.toFixed(1));
        prevLevel = level;
      }
      await sleep(10);
    }
    const silent = d.outputPeakNow() === 0;
    d.act('playToggle');
    await until(() => !d.meter() || !d.meter().playing, 3000);
    const gaps = onsets.slice(1).map((s, i) => s - onsets[i]);
    check(P90 + 'the sound engine loops the pattern every bar now (Pattern mode, 300 BPM): the hit left in bar 1 comes round every 16 steps, not every 64; the speakers stay silent',
      plays && onsets.length >= 3 && gaps.every((g) => g > 12 && g < 20) && silent, JSON.stringify({ plays, onsets, gaps, silent }));
    d.store.request({ op: 'songSet', key: 'bpm', value: 120 });

    // ---- Item 93: one Draw gesture that puts a note past the end and drags it on; undo is exact.
    // Clear the kit's hit, so the pattern holds nothing.
    await click(canvas, { x: xs[0], y }, 'left');
    d.windows.hide('sequencer');
    d.act('trackSelect', { id: synth });
    d.windows.show('pianoroll');
    d.windows.max('pianoroll');
    Object.assign(ui().roll, { fit: null, scrollY: 72, scrollX: 0, zoomX: zoom, rowH: 16, snap: 24, lastLength: 96 });
    d.act('viewChange', { view: 'roll', dx: 0, dy: 0, zoom: 1, anchor: 0 });
    await sleep(150);
    await shown(d);
    tool('draw');
    /**
     * One gesture, then undo and redo: both exact.
     * @param {string} name
     * @param {() => Promise<void>} gesture
     * @param {number} wantLen  the pattern's length right after the gesture
     * @param {string} [also]   a block whose length to show
     * @returns {Promise<void>}
     */
    const exact = async (name, gesture, wantLen, also) => {
      const before = d.hash();
      const lenBefore = len();
      const blocksBefore = JSON.stringify(Object.values(song().placements).map((/** @type {any} */ p) => p.lengthSteps));
      await gesture();
      const after = d.hash();
      const lenAfter = len();
      const blocksAfter = JSON.stringify(Object.values(song().placements).map((/** @type {any} */ p) => p.lengthSteps));
      d.act('undo');
      await shown(d);
      const undoOk = d.hash() === before;
      const lenUndo = len();
      const blocksUndo = JSON.stringify(Object.values(song().placements).map((/** @type {any} */ p) => p.lengthSteps));
      d.act('redo');
      await shown(d);
      const redoOk = d.hash() === after;
      check(P93 + name, lenAfter === wantLen && after !== before && undoOk && redoOk,
        JSON.stringify({ lenBefore, lenAfter, lenUndo, undoOk, redoOk, blocksBefore, blocksAfter, blocksUndo, also: also || '' }));
      // Back to the song before, for the next case.
      d.act('undo');
      await shown(d);
    };
    await exact('a Draw press past the pattern\'s end (bar 2) dragged on into bar 3 (one gesture, real pointer): the pattern is 3 bars; one undo gives back exactly the 1-bar song, redo exactly the 3 bars',
      () => drag(el, at(20.3, 64), at(40.3, 64), 'left', 6), 48);
    await exact('a Draw press in bar 2 dragged back into bar 1: 1 bar; undo and redo exact',
      () => drag(el, at(20.3, 64), at(4.3, 64), 'left', 6), 16);
    await exact('a Draw press in bar 1 dragged out into bar 4: 4 bars; undo and redo exact',
      () => drag(el, at(4.3, 64), at(52.3, 64), 'left', 6), 64);
    // A second block right behind the first on its lane: the first can only grow up to it.
    d.store.request({ op: 'placeAdd', placement: { id: 'i93-b', patternId: pid, lane: 0, startStep: 24 } });
    await exact('with a block 8 steps behind the first on its lane: a Draw press past the end dragged into bar 3; the first block stops at the second; undo gives back both blocks\' lengths exactly, redo too',
      () => drag(el, at(20.3, 64), at(40.3, 64), 'left', 6), 48, 'i90-a and i93-b');
    // A note's right end dragged past the bar line (its own gesture).
    await click(el, at(8.3, 64), 'left');
    const n = notes()[0];
    if (!n) { check(P93 + 'a note to resize', false); return; }
    const end = (/** @type {any} */ n.start + n.length) / 24;
    await exact('a note\'s right end dragged from bar 1 into bar 3 (real pointer): 3 bars; undo and redo exact (also with the block behind it)',
      () => drag(el, at(end - 0.1, 64), at(44, 64), 'left', 6), 48);
    d.windows.hide('pianoroll');
  }
}
