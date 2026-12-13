// Play check for items 124 and 125, with real clicks, keys and pointer events through the input layer:
//   - item 124: on an instrument window's title bar, a double-click on the name turns it into a text
//     field (nothing else in the bar moves); typing and Enter renames the instrument (one trackSet
//     edit, so friends get it); Escape puts the old name back; a right click on the name, and its ▾,
//     open the instrument's menu (the sequencer's own) in that window, not in the sequencer; a colour
//     picked there colours the track and the bar's stripe. Synth and drum kit.
//   - item 125: every window that shows has an empty part on its title bar for moving it, at least
//     --win-grab-w wide (synth, drum kit, sampler, playlist, sequencer, piano roll, mixer), with the
//     move pointer; a drag that starts there moves the window; the window buttons are inside the bar.
// It does not prove how anything looks.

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
export async function checkItem124(win, d, t) {
  const { check, sleep, shown } = t;
  try {
    await run();
  } catch (err) {
    check('items 124 and 125: the checks ran to the end', false, String(err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err).slice(0, 400));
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
    const ui = () => d.ui();
    const first = (/** @type {string} */ kind) => song().trackOrder.find((/** @type {string} */ id) => song().tracks[id].kind === kind) || '';
    const css = win.getComputedStyle(doc.documentElement);
    const rem = parseFloat(css.fontSize) || 16;
    const grabPx = parseFloat(css.getPropertyValue('--win-grab-w')) * rem;
    const root = doc.getElementById('game') || doc.body;

    /** The shown instrument window of a track. @param {string} tid @returns {HTMLElement|null} */
    const winOf = (tid) => {
      const w = d.windows.list().filter((/** @type {any} */ x) => x.shown && /^inst/.test(x.id)).pop();
      return w ? doc.querySelector('.win[data-win="' + w.id + '"]') : null;
    };
    /** @param {Element} el @returns {Promise<void>} */
    const dblclick = async (el) => {
      /** @type {any} */ (el).click();
      await sleep(40);
      /** @type {any} */ (el).click();
      await sleep(80);
      await shown(d);
    };
    /** @param {string} key @returns {Promise<void>} */
    const key = async (key) => {
      const target = doc.activeElement || doc.body;
      target.dispatchEvent(new win.KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }));
      await sleep(80);
      await shown(d);
    };
    /**
     * Enter and Escape blur the field, and the field reports its text when it loses focus. A browser
     * window without focus (a check run in the background) sends no focus events at all, so the
     * check sends the focusout itself then, as item134.js does for the macro name box.
     * @param {HTMLInputElement} field
     * @returns {Promise<void>}
     */
    const lostFocus = async (field) => {
      if (doc.hasFocus()) return;
      field.dispatchEvent(new win.FocusEvent('focusout', { bubbles: true }));
      await sleep(40);
      await shown(d);
    };
    const pev = (/** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ y) => new win.PointerEvent(type, {
      clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1,
      pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true,
    });

    for (const kind of ['synth', 'drums']) {
      const P = 'item 124 (' + kind + '): ';
      const tid = first(kind);
      d.windows.instrument(tid);
      await sleep(300);
      await shown(d);
      const w = winOf(tid);
      const name = w ? w.querySelector('.inst-name') : null;
      const field = w ? /** @type {HTMLInputElement|null} */ (w.querySelector('.inst-name-field')) : null;
      if (!w || !name || !field) { check(P + 'the window and its name show', false); continue; }
      const old = song().tracks[tid].name;
      const spots = () => [...w.querySelectorAll('.inst-title > *, .inst-tools > *')].map((e) => Math.round(e.getBoundingClientRect().left) + ',' + Math.round(e.getBoundingClientRect().width)).join(' ');
      const before = spots();
      await dblclick(name);
      check(P + 'a double-click on the name opens a text field with the name in it, focused', !field.hidden && doc.activeElement === field && field.value === old, JSON.stringify({ hidden: field.hidden, value: field.value }));
      check(P + 'nothing else in the bar moves while the name is typed', spots() === before, before + ' / ' + spots());
      field.value = 'Renamed ' + kind;
      await key('Enter');
      await lostFocus(field);
      check(P + 'Enter renames the instrument (the song) and the bar shows it', song().tracks[tid].name === 'Renamed ' + kind && field.hidden && name.textContent === 'Renamed ' + kind, song().tracks[tid].name);
      await dblclick(name);
      field.value = 'Not this';
      await key('Escape');
      await lostFocus(field);
      check(P + 'Escape puts the old name back (no edit)', song().tracks[tid].name === 'Renamed ' + kind && field.hidden, song().tracks[tid].name);
      d.act('undo');
      await shown(d);
      check(P + 'the rename is one undo step', song().tracks[tid].name === old, song().tracks[tid].name);

      // The menu: a right click on the name.
      const r = name.getBoundingClientRect();
      name.dispatchEvent(new win.MouseEvent('contextmenu', { clientX: r.left + 4, clientY: r.top + 4, button: 2, bubbles: true, cancelable: true }));
      await sleep(80);
      await shown(d);
      const m = ui().seqMenu;
      const pop = w.querySelector('.inst-track-menu');
      check(P + 'a right click on the name opens the instrument’s menu in this window', !!m && m.trackId === tid && m.pitch === -1 && !!m.from && !!pop && !pop.hidden, JSON.stringify(m));
      const seqPop = doc.querySelector('.pane-sequencer .seq-menu-pop');
      check(P + 'the sequencer does not open its copy of it', !seqPop || /** @type {HTMLElement} */ (seqPop).hidden);
      const sw = pop ? /** @type {HTMLElement|null} */ (pop.querySelector('.pl-swatch[data-color="7"]')) : null;
      if (sw) sw.click();
      await sleep(80);
      await shown(d);
      check(P + 'a colour picked there colours the track and the bar’s stripe', song().tracks[tid].color === 7 && /track-7/.test(w.querySelector('.inst-window').getAttribute('style') || ''), String(song().tracks[tid].color));
      d.act('cancel');
      await shown(d);
      const btn = /** @type {HTMLElement|null} */ (w.querySelector('.inst-menu-btn'));
      if (btn) btn.click();
      await sleep(80);
      await shown(d);
      check(P + 'the ▾ next to the name opens the same menu', !!ui().seqMenu && ui().seqMenu.from !== '' && !!pop && !pop.hidden);
      d.act('cancel');
      await shown(d);
      d.windows.hide(w.dataset.win);
    }

    // ---- item 125: an empty part for moving every window.
    /**
     * @param {string} label
     * @param {Element|null} bar     the title bar (or title row)
     * @param {Element|null} grab    its empty part
     * @returns {void}
     */
    const grabCheck = (label, bar, grab) => {
      if (!bar || !grab) { check('item 125 (' + label + '): the title bar has an empty part for moving it', false, 'not found'); return; }
      const g = grab.getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      const btns = bar.querySelector('.win-btns');
      const br = btns ? btns.getBoundingClientRect() : null;
      check('item 125 (' + label + '): the title bar has an empty part for moving it, at least --win-grab-w wide, with the move pointer; the window buttons fit in the bar',
        g.width >= grabPx - 1 && win.getComputedStyle(grab).cursor === 'move' && !!br && br.right <= b.right + 1 && br.width > 0,
        JSON.stringify({ w: Math.round(g.width), need: Math.round(grabPx), cursor: win.getComputedStyle(grab).cursor, bar: Math.round(b.right), btns: br && Math.round(br.right) }));
    };
    for (const id of ['playlist', 'sequencer', 'pianoroll', 'mixer']) {
      d.windows.show(id);
      await shown(d);
      const fr = doc.querySelector('.win[data-win="' + id + '"]');
      const bar = fr ? fr.querySelector('.win-bar') : null;
      grabCheck(id, bar, bar ? bar.querySelector('.win-bar-space') || bar.querySelector('.win-bar-tools') : null);
    }
    for (const kind of ['synth', 'drums', 'sampler']) {
      let tid = first(kind);
      if (!tid) { d.act('trackAdd', { kind }); await shown(d); tid = first(kind); }
      d.windows.instrument(tid);
      await sleep(300);
      await shown(d);
      const w = winOf(tid);
      grabCheck(kind, w ? w.querySelector('.inst-title') : null, w ? w.querySelector('.inst-grab') : null);
      // A drag from the empty part moves the window.
      const grab = w ? w.querySelector('.inst-grab') : null;
      if (w && grab) {
        const id = w.dataset.win;
        const at = () => { const x = d.windows.list().find((/** @type {any} */ q) => q.id === id); return x ? x.x + ',' + x.y : ''; };
        if (d.windows.list().find((/** @type {any} */ q) => q.id === id).max) d.act('winMax', { id });
        // Smaller than the desk, so it has room to move.
        d.windows.place(id, { x: 0, y: 0, w: 900, h: 560 });
        await shown(d);
        const was = at();
        const g = grab.getBoundingClientRect();
        const x0 = g.left + g.width / 2;
        const y0 = g.top + g.height / 2;
        grab.dispatchEvent(pev('pointerdown', x0, y0));
        for (let i = 1; i <= 4; i++) { root.dispatchEvent(pev('pointermove', x0 + 30 * i, y0 + 25 * i)); await sleep(25); }
        root.dispatchEvent(pev('pointerup', x0 + 120, y0 + 100));
        await sleep(80);
        await shown(d);
        check('item 125 (' + kind + '): a drag that starts on the empty part of the title row moves the window', at() !== was, was + ' -> ' + at());
      }
      if (w) d.windows.hide(w.dataset.win);
    }
  }
}
