// A real hand's click for the play check. A real mouse does not click an element: it clicks a
// point on the screen, and the browser hands the click to whatever is on top at that point. So a
// layer lying over a button, or a part that hides under the pointer, swallows the click.
// handPress asks the page what is on top at the element's middle (document.elementFromPoint) and
// sends the presses there, as the browser would. When that is not the element (or a part of it),
// it notes what lay there instead; the play check reports every such note in one check at its end
// ("every press landed where a real mouse would"). Before 0.010 the presses went straight to the
// element, which is how three bugs that only a real mouse meets got past every check page.
//
// A real pointer also makes the element under it and all round it :hover, which shows or hides
// parts (a knob's name gives way to its value, a row's buttons appear). Made-up events never make
// anything :hover, so the hand keeps a twin of every :hover rule of the page with the class
// "hand-hover" in its place, and puts that class on the element it is over and on every element
// round it while the pointer is there: what is on top is then what a real mouse would meet.

/** What lay on top of an element that was pressed (or that it was off screen), one line each. */
export const handNotes = [];

/** The elements that carry the hover look now. @type {Element[]} */
let hovering = [];

/**
 * Every style rule text of a list, also those inside @media, @layer and @import.
 * @param {any} list
 * @returns {CSSStyleRule[]}
 */
function styleRules(list) {
  /** @type {CSSStyleRule[]} */
  const out = [];
  for (const r of list || []) {
    if (r.styleSheet) out.push(...styleRules(r.styleSheet.cssRules));
    else if (r.selectorText !== undefined) out.push(r);
    else if (r.cssRules) out.push(...styleRules(r.cssRules));
  }
  return out;
}

/**
 * Puts the twin of the page's :hover rules in its document, once (see the top of this file).
 * @param {any} win
 * @returns {void}
 */
function hoverTwin(win) {
  const doc = win.document;
  if (doc.getElementById('hand-hover-twin')) return;
  const lines = [];
  for (const sheet of [...doc.styleSheets]) {
    let rules = [];
    try { rules = styleRules(sheet.cssRules); } catch (e) { continue; }
    for (const r of rules) if (r.selectorText.includes(':hover')) lines.push(r.selectorText.replace(/:hover/g, '.hand-hover') + ' { ' + r.style.cssText + ' }');
  }
  const st = doc.createElement('style');
  st.id = 'hand-hover-twin';
  st.textContent = lines.join('\n');
  doc.head.append(st);
}

/**
 * The pointer is over el: el and every element round it get the hover look (the one before loses it).
 * @param {any} win
 * @param {Element|null} el
 * @returns {void}
 */
export function hoverOn(win, el) {
  hoverTwin(win);
  for (const e of hovering) e.classList.remove('hand-hover');
  hovering = [];
  for (let e = el; e && e !== win.document.documentElement; e = e.parentElement) { e.classList.add('hand-hover'); hovering.push(e); }
}

/**
 * The pointer has gone away: nothing has the hover look.
 * @param {any} win
 * @returns {void}
 */
export function handLeave(win) {
  hoverOn(win, null);
}

/**
 * A short name of an element for a note: tag, classes and its words.
 * @param {Element|null} el
 * @returns {string}
 */
export function nameOf(el) {
  if (!el) return 'nothing';
  const cls = typeof el.className === 'string' ? el.className : el.className && /** @type {any} */ (el.className).baseVal || '';
  const words = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 20);
  return (el.tagName.toLowerCase() + (cls ? '.' + String(cls).trim().split(/\s+/).join('.') : '')).slice(0, 60) + (words ? ' "' + words + '"' : '');
}

/**
 * What a real mouse would hit at a point of the page in win: the element on top there.
 * @param {any} win
 * @param {number} x
 * @param {number} y
 * @returns {Element|null}
 */
export function topAt(win, x, y) {
  return win.document.elementFromPoint(x, y);
}

/**
 * Where a hand presses an element (its middle, or a point given), and what it meets there. An
 * element out of sight is scrolled into view first, as a player would.
 * @param {any} win
 * @param {Element} el
 * @param {number} [x]
 * @param {number} [y]
 * @returns {{x: number, y: number, top: Element, note: string}}  top: where the events go; note: '' when it is el or a part of it
 */
export function aim(win, el, x, y) {
  hoverOn(win, el);
  let r = el.getBoundingClientRect();
  const out = r.bottom <= 0 || r.right <= 0 || r.top >= win.innerHeight || r.left >= win.innerWidth;
  if (out && x === undefined && typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    r = el.getBoundingClientRect();
  }
  const px = x === undefined ? r.left + r.width / 2 : x;
  const py = y === undefined ? r.top + r.height / 2 : y;
  if (r.width === 0 && r.height === 0) return { x: px, y: py, top: el, note: nameOf(el) + ': not on screen (no size)' };
  const top = topAt(win, px, py);
  if (!top) return { x: px, y: py, top: el, note: nameOf(el) + ': off screen at ' + Math.round(px) + ',' + Math.round(py) };
  if (top === el || el.contains(top)) return { x: px, y: py, top, note: '' };
  return { x: px, y: py, top, note: nameOf(el) + ' lay under ' + nameOf(top) };
}

/**
 * Where in the check pages a press came from ("page.js:3412"), for the notes.
 * @returns {string}
 */
function caller() {
  const lines = String(new Error().stack || '').split('\n').slice(1);
  // Past this file and the checks' own small press helpers.
  const line = lines.find((l) => /\.js/.test(l) && !/hand\.js/.test(l) && !/at (press|helper) /.test(l)) || '';
  const m = /([\w-]+\.js):(\d+)/.exec(line);
  return m ? m[1] + ':' + m[2] : '?';
}

/** The element the page asked to hold the pointer during the press now going on (pointer capture). @type {Element|null} */
let held = null;

/**
 * Notes every setPointerCapture of the page in win, once: a real browser then sends the rest of the
 * press (pointer up, mouse up and the click) to that element, not to what is under the pointer.
 * Made-up events go where they are sent, so the hand sends them there itself (handPress). Without
 * this a button inside a row that holds the press (the ⋯ on a pattern row, item 138) passed here
 * while a real click went to the row.
 * @param {any} win
 * @returns {void}
 */
function watchCapture(win) {
  const proto = win.Element.prototype;
  if (proto.__handWatch) return;
  const real = proto.setPointerCapture;
  proto.setPointerCapture = function (/** @type {number} */ id) {
    held = this;
    return real.call(this, id);
  };
  proto.__handWatch = true;
}

/**
 * A hand's press on an element: pointer down, mouse down, pointer up, mouse up, then the click the
 * browser makes of them, all sent to what is on top at its middle (or at x, y); when the page holds
 * the pointer on the press (pointer capture), the up and the click go to the element holding it.
 * @param {any} win
 * @param {Element} el
 * @param {{x?: number, y?: number, detail?: number, mods?: Object<string, boolean>, where?: string}} [o]  where: a word for the note
 * @returns {string} '' when el was on top there, else what it lay under (also kept in handNotes)
 */
export function handPress(win, el, o) {
  const opt = o || {};
  const a = aim(win, el, opt.x, opt.y);
  if (a.note) handNotes.push((opt.where ? opt.where + ': ' : '') + a.note + ' (at ' + caller() + ')');
  const at = Object.assign({ clientX: a.x, clientY: a.y, button: 0, bubbles: true, cancelable: true, view: win }, opt.mods || {});
  const p = Object.assign({ pointerId: 1, pointerType: 'mouse', isPrimary: true }, at);
  const t = a.top;
  watchCapture(win);
  held = null;
  t.dispatchEvent(new win.PointerEvent('pointerdown', Object.assign({ buttons: 1 }, p)));
  const up = held && held.isConnected ? held : t;
  held = null;
  t.dispatchEvent(new win.MouseEvent('mousedown', Object.assign({ buttons: 1, detail: opt.detail || 1 }, at)));
  up.dispatchEvent(new win.PointerEvent('pointerup', Object.assign({ buttons: 0 }, p)));
  up.dispatchEvent(new win.MouseEvent('mouseup', Object.assign({ buttons: 0, detail: opt.detail || 1 }, at)));
  up.dispatchEvent(new win.MouseEvent('click', Object.assign({ detail: opt.detail || 1 }, at)));
  // The pointer goes on its way: the hover look is taken off, so no later check meets it.
  handLeave(win);
  return a.note;
}

/**
 * The pointer moved onto a point with no button down (what makes a real knob hide its name and
 * show its value, and lights a hovered ring). Sent to what is on top there.
 * @param {any} win
 * @param {number} x
 * @param {number} y
 * @returns {Element|null} what is on top there (with the hover look on)
 */
export function handMove(win, x, y) {
  handLeave(win);
  let top = topAt(win, x, y);
  if (!top) return null;
  // Over it, it takes the hover look; what is on top may then be another part (a knob's value in
  // place of its name). The look stays until the next move, press or handLeave.
  hoverOn(win, top);
  top = topAt(win, x, y) || top;
  hoverOn(win, top);
  const at = { clientX: x, clientY: y, button: 0, buttons: 0, bubbles: true, cancelable: true, view: win, pointerId: 1, pointerType: 'mouse', isPrimary: true };
  top.dispatchEvent(new win.PointerEvent('pointerover', at));
  top.dispatchEvent(new win.PointerEvent('pointermove', at));
  top.dispatchEvent(new win.MouseEvent('mousemove', at));
  return top;
}

/**
 * A key pressed while the page has the keyboard (keydown, then keyup), sent to the element that has
 * focus, or the page.
 * @param {any} win
 * @param {string} key
 * @returns {void}
 */
export function handKey(win, key) {
  const t = win.document.activeElement || win.document.body;
  const o = { key, code: key, bubbles: true, cancelable: true, view: win };
  t.dispatchEvent(new win.KeyboardEvent('keydown', o));
  t.dispatchEvent(new win.KeyboardEvent('keyup', o));
}
