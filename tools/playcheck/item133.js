// Play check for item 133, the modulation ring around a synth knob is easy to grab, with real
// pointer events through the input layer:
//   - with a route on Osc 1's Pan, the invisible band that grabs the ring is at least twice as wide
//     as before (7/48 of the knob, 3-4 px on a small knob) and at least 7 px on screen, and runs
//     from just outside the value arc to past the knob's edge
//   - the pointer finds the band on the ring itself and a little outside it; the knob's middle and
//     its value arc are the knob, not the band
//   - a drag up that starts just outside the ring changes the route's depth and not the knob
//   - a drag up that starts on the knob's middle turns the knob and leaves the depth alone
// It does not prove how anything looks (the hover light is CSS :hover, seen in the real game).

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
export async function checkItem133(win, d, t) {
  const { check, sleep, shown } = t;
  const P = 'item 133: ';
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
    const PARAM = 'osc1.pan';
    const MOD = 'i133-r';
    d.store.request({ op: 'modAdd', trackId: tid, mod: { id: MOD, source: 'lfo1', target: PARAM, amount: 0.3 } });
    d.windows.instrument(tid);
    // The Sound page, Osc 1 shown (an earlier check may have left another page or oscillator tab).
    d.act('tabSelect', { group: 'synthPage', id: 'sound' });
    d.act('tabSelect', { group: 'oscTab', id: '0' });
    await sleep(300);
    await shown(d);
    const root = doc.getElementById('game') || doc.body;
    const knob = /** @type {HTMLElement|undefined} */ ([...doc.querySelectorAll('.knob[data-param="' + PARAM + '"]')]
      .find((k) => k.getClientRects().length > 0));
    check(P + 'Osc 1\'s Pan knob shows, with its ring draggable (a route on it)', !!knob && knob.classList.contains('has-ring'), knob ? knob.className : 'no knob');
    if (!knob) return;
    const dial = /** @type {SVGSVGElement} */ (knob.querySelector('.knob-dial'));
    const hit = /** @type {SVGPathElement} */ (knob.querySelector('.knob-ringhit'));
    const box = dial.getBoundingClientRect();
    const u = box.width / 48;
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    const css = win.getComputedStyle(doc.documentElement);
    const tok = (/** @type {string} */ n) => parseFloat(css.getPropertyValue(n));
    const ringR = tok('--knob-ring-r');
    const arcR = tok('--knob-arc-r');
    const capR = tok('--knob-cap-r');
    const hitIn = tok('--knob-ringhit-in');
    const hitOut = tok('--knob-ringhit-out');
    const widthPx = (hitOut - hitIn) * u;
    check(P + 'the band that grabs the ring is at least twice as wide as before (7/48 of the knob) and at least 7 px on screen', hitOut - hitIn >= 14 && widthPx >= 7,
      widthPx.toFixed(1) + ' px on a ' + box.width.toFixed(1) + ' px knob (was ' + (7 * u).toFixed(1) + ' px)');
    check(P + 'the band starts outside the value arc and reaches past the ring', hitIn > arcR + tok('--knob-track-w') / 2 && hitOut > ringR + 4,
      'in ' + hitIn + ', out ' + hitOut + ', arc ' + arcR + ', ring ' + ringR);

    /** The element under a point at radius r (48ths), straight up from the middle. @param {number} r */
    const at = (r) => doc.elementFromPoint(cx, cy - r * u);
    const inView = cy - hitOut * u > 0 && cy + hitOut * u < win.innerHeight && cx > 0 && cx < win.innerWidth;
    check(P + 'the knob is on screen in the test frame', inView, 'centre ' + cx.toFixed(0) + ',' + cy.toFixed(0));
    // Radii in 48ths: on the ring, just inside it, just outside it, and past the knob's edge (24).
    const radii = [ringR, ringR - 1.5, ringR + 2.5, 28];
    const under = radii.map((r) => { const e = at(r); return e === hit ? 'band' : e ? (e.getAttribute('class') || e.tagName) : 'none'; });
    check(P + 'the pointer finds the band on the ring, just inside it and outside it, out past the knob\'s edge', under.every((x) => x === 'band'),
      radii.map((r, i) => r + ': ' + under[i]).join(', '));
    const offBand = [0, capR - 2, arcR].map((r) => { const e = at(r); return !!e && e !== hit && knob.contains(e); });
    check(P + 'the knob\'s middle, its cap and its value arc are the knob, not the band', offBand.every(Boolean), JSON.stringify(offBand));

    const pev = (/** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ y) => new win.PointerEvent(type, {
      clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1,
      pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true,
    });
    /** A drag up of 40 px from radius r. @param {number} r @returns {Promise<void>} */
    const dragUp = async (r) => {
      const x = cx;
      const y = cy - r * u;
      const target = doc.elementFromPoint(x, y);
      if (!target) return;
      target.dispatchEvent(pev('pointerdown', x, y));
      for (let i = 1; i <= 4; i++) { root.dispatchEvent(pev('pointermove', x, y - 10 * i)); await sleep(25); }
      root.dispatchEvent(pev('pointerup', x, y - 40));
      await sleep(80);
      await shown(d);
    };
    const amount = () => { const m = song().tracks[tid].mods.find((/** @type {any} */ x) => x.id === MOD); return m ? m.amount : NaN; };
    const value = () => song().tracks[tid].params[PARAM];

    const a0 = amount();
    const v0 = value();
    await dragUp(ringR + 4);
    check(P + 'a drag up that starts just outside the ring raises the route\'s depth and leaves the knob', amount() > a0 + 0.01 && value() === v0,
      'depth ' + a0 + ' -> ' + amount() + ', pan ' + v0 + ' -> ' + value());
    const a1 = amount();
    const v1 = value();
    await dragUp(0);
    check(P + 'a drag up that starts on the knob\'s middle turns the knob and leaves the depth', value() > v1 + 0.01 && amount() === a1,
      'pan ' + v1 + ' -> ' + value() + ', depth ' + a1 + ' -> ' + amount());
  }
}
