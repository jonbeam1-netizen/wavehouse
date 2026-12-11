// Touch, item 64 (phone mode, part 1): fingers turned into the same presses the mouse makes, inside
// the one input layer (input/pointer.js asks this file first about every touch pointer event).
// Nothing here knows a surface's meaning: a finger becomes a left press, a right press, a middle
// drag (pan) or a zoom, and the surface handlers do the rest exactly as for the mouse.
//
//   tap                      a left click (on a surface: press and release where the finger went down)
//   drag                     a left drag (on a surface it starts once the finger moved TOUCH.slopPx)
//   double tap               a double-click (taps up to TOUCH.doubleNearPx apart)
//   long press (TOUCH.holdMs, finger still)
//                            a right click: on a surface its right press (piano roll and playlist: rub
//                            out what is under the finger; keep the finger down and drag to rub out
//                            more, or hold longer and drag for the slice line / knife), elsewhere the
//                            element's menu (a control's menu, data-context). A short buzz says it.
//   two fingers on a surface drag: the middle-button drag (pan); pinch: zoom (piano roll: time with the
//                            fingers' sideways spread, rows with their up-down spread; playlist the
//                            same; the sampler's wave picture: time). A surface with no pan of its own
//                            (sequencer, shape editors) scrolls the pane it sits in instead.
//   a second finger held     while dragging a knob, fader or the tempo box: fine moves (as Shift)
//
// A surface that gives neither a right press nor two fingers a meaning (the on-screen keyboard, the
// envelope picture) takes the finger at once, so a key sounds the moment it is touched.

/** The touch numbers. */
export const TOUCH = {
  /** A finger held still this long is a right click (ms). */
  holdMs: 450,
  /** A finger must move this far before it is a drag, not a tap or a held press (CSS px). */
  slopPx: 10,
  /** Two taps at most this far apart are a double tap (CSS px). */
  doubleNearPx: 24,
  /** A pinch must change the fingers' spread by this share before it zooms (so a pan does not wobble the zoom). */
  pinchStart: 0.08,
  /** An axis's spread must be at least this wide for its own zoom (CSS px). */
  axisMinPx: 40,
  /** The browser's own menu is held back this long after the last finger left (ms). */
  quietMs: 800,
};

/**
 * What a touch gesture remembers of the finger's first press, standing in for the event later.
 * @typedef {Object} TouchSnap
 * @property {EventTarget|null} target
 * @property {number} clientX
 * @property {number} clientY
 * @property {number} pointerId
 * @property {string} pointerType
 * @property {boolean} shiftKey
 * @property {boolean} ctrlKey
 * @property {boolean} altKey
 * @property {boolean} metaKey
 * @property {() => void} preventDefault
 */

/**
 * What the pointer layer lends the touch layer.
 * @typedef {Object} TouchHooks
 * @property {(node: EventTarget|null) => any} surfaceAt         the registered surface under a node, or null
 * @property {(s: any) => any} handlerOf                           its handler (SURFACE_HANDLERS entry)
 * @property {(s: any, x: number, y: number) => any} hitAt          the surface's hit at a screen point
 * @property {(snap: TouchSnap, button: number) => void} press      the mouse press path, as with that button
 * @property {(snap: TouchSnap) => boolean} context                the right-click (menu) path; true if it did something
 * @property {() => any} active                                     the press in progress, or null
 * @property {(how: 'up'|'cancel'|'finish') => void} end            ends the press in progress
 * @property {() => void} swallowClick                              the browser's click after this finger is not a click
 */

/**
 * @typedef {Object} TouchLayer
 * @property {(ev: PointerEvent) => boolean} down     true: handled here, the mouse path must not see it
 * @property {(ev: PointerEvent) => boolean} move
 * @property {(ev: PointerEvent) => boolean} up
 * @property {(ev: PointerEvent) => boolean} cancel
 * @property {() => boolean} fine                     a second finger is held during a control drag
 * @property {() => boolean} recent                   a finger is down or left a moment ago
 */

/**
 * @param {EventTarget|null} node
 * @returns {boolean} a field that takes typing (it keeps its own touch: the on-screen keyboard, selecting)
 */
export function isTextField(node) {
  if (!(node instanceof Element)) return false;
  const f = node.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]');
  if (!f) return false;
  // A number box is an input but drags like a knob until it is typed in.
  if (f instanceof HTMLElement && f.dataset.control && document.activeElement !== f) return false;
  return true;
}

/**
 * @param {PointerEvent} ev
 * @returns {TouchSnap}
 */
function snapOf(ev) {
  return {
    target: ev.target, clientX: ev.clientX, clientY: ev.clientY, pointerId: ev.pointerId, pointerType: 'touch',
    shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault() {},
  };
}

/**
 * The nearest box round an element that scrolls (for two fingers on a surface with no pan of its own).
 * @param {Element} el
 * @returns {Element|null}
 */
function scrollerOf(el) {
  for (let n = el.parentElement; n; n = n.parentElement) {
    const st = getComputedStyle(n);
    const canY = /(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight;
    const canX = /(auto|scroll)/.test(st.overflowX) && n.scrollWidth > n.clientWidth;
    if (canY || canX) return n;
  }
  return null;
}

/**
 * @param {any} h  a surface handler
 * @returns {boolean} a right press or two fingers mean something there, so a finger waits to be read
 */
function waits(h) {
  return !!(h && (h.secondaryPress || h.secondaryMove || h.pan || h.pinch));
}

/**
 * @param {TouchHooks} t
 * @returns {TouchLayer}
 */
export function startTouch(t) {
  /** Where each finger is now. @type {Map<number, {x: number, y: number}>} */
  const fingers = new Map();
  /** The gesture in progress, or null. @type {any} */
  let g = null;
  let lastUpAt = -Infinity;

  /** @returns {void} */
  function stopTimer() {
    if (g && g.timer) { clearTimeout(g.timer); g.timer = 0; }
  }

  /** @returns {void} */
  function buzz() {
    try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) { /* not on this device */ }
  }

  /** The finger was held still: a right click. @returns {void} */
  function held() {
    if (!g) return;
    g.timer = 0;
    if (g.mode === 'wait') {
      g.mode = 'held';
      g.didHold = true;
      t.press(g.snap, 2);
      buzz();
      return;
    }
    if (g.mode === 'mouse') {
      const a = t.active();
      // A drag already under way stays a drag.
      if (a && (a.moved || a.dragging)) return;
      if (a) t.end('cancel');
      g.mode = 'held';
      if (t.context(g.snap)) { g.didHold = true; buzz(); }
    }
  }

  /**
   * Two fingers on a surface: from now on they pan and zoom it.
   * @param {any} s
   * @returns {void}
   */
  function startTwo(s) {
    stopTimer();
    const ids = [...fingers.keys()].slice(0, 2);
    const [a, b] = ids.map((id) => /** @type {{x: number, y: number}} */ (fingers.get(id)));
    const h = t.handlerOf(s);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    g = {
      mode: 'two', s, ids, mid,
      sx: Math.abs(a.x - b.x), sy: Math.abs(a.y - b.y), dist: Math.hypot(a.x - b.x, a.y - b.y), dist0: Math.hypot(a.x - b.x, a.y - b.y),
      pinching: false, scroller: h && h.pan ? null : scrollerOf(s.surface.element),
    };
    s.ctx.mods = { shift: false, ctrl: false, alt: false, altR: false };
    s.ctx.fine = false;
    if (h && h.panPress) h.panPress(s.ctx, t.hitAt(s, mid.x, mid.y));
  }

  /** The two fingers moved. @returns {void} */
  function moveTwo() {
    const [a, b] = g.ids.map((/** @type {number} */ id) => fingers.get(id));
    if (!a || !b) return;
    const s = g.s;
    const h = t.handlerOf(s);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const dx = mid.x - g.mid.x;
    const dy = mid.y - g.mid.y;
    g.mid = mid;
    const sx = Math.abs(a.x - b.x);
    const sy = Math.abs(a.y - b.y);
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (!g.pinching && g.dist0 > 0 && Math.abs(Math.log(dist / g.dist0)) > TOUCH.pinchStart) g.pinching = true;
    if (g.pinching && h && h.pinch && g.dist > 0) {
      const scaleX = sx >= TOUCH.axisMinPx && g.sx >= TOUCH.axisMinPx ? sx / g.sx : 1;
      const scaleY = sy >= TOUCH.axisMinPx && g.sy >= TOUCH.axisMinPx ? sy / g.sy : 1;
      const scale = dist / g.dist;
      if (scale !== 1 || scaleX !== 1 || scaleY !== 1) h.pinch(s.ctx, t.hitAt(s, mid.x, mid.y), { scale, scaleX, scaleY });
    }
    g.sx = sx; g.sy = sy; g.dist = dist;
    if (!dx && !dy) return;
    if (h && h.pan) h.pan(s.ctx, t.hitAt(s, mid.x, mid.y), { dx, dy });
    else if (g.scroller) g.scroller.scrollBy(-dx, -dy);
  }

  return {
    down(ev) {
      fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (fingers.size === 1) {
        stopTimer();
        g = null;
        if (isTextField(ev.target)) return false;
        const s = t.surfaceAt(ev.target);
        const h = s ? t.handlerOf(s) : null;
        if (s && h && waits(h)) {
          // Wait: a tap, a drag, a held press or a second finger, each means something else.
          ev.preventDefault();
          g = { mode: 'wait', id: ev.pointerId, snap: snapOf(ev), s, x0: ev.clientX, y0: ev.clientY, timer: setTimeout(held, TOUCH.holdMs) };
          return true;
        }
        // Everything else goes the mouse way at once; held still it opens the element's menu.
        g = { mode: 'mouse', id: ev.pointerId, snap: snapOf(ev), x0: ev.clientX, y0: ev.clientY, timer: setTimeout(held, TOUCH.holdMs) };
        return false;
      }
      if (!g) return false;
      if (g.mode === 'two' || g.mode === 'spent') { ev.preventDefault(); return true; }
      if (fingers.size !== 2) return true;
      if (g.mode === 'wait') { ev.preventDefault(); startTwo(g.s); return true; }
      const a = t.active();
      if (a && a.kind === 'param') { ev.preventDefault(); stopTimer(); g.fine = true; return true; }
      if (a && a.kind === 'surface') {
        const s = a.s;
        const h = t.handlerOf(s);
        if (!waits(h)) { ev.preventDefault(); return true; }
        ev.preventDefault();
        t.end('cancel');
        startTwo(s);
        return true;
      }
      // A second finger anywhere else starts nothing here (the browser may still scroll the page).
      stopTimer();
      return true;
    },

    move(ev) {
      const f = fingers.get(ev.pointerId);
      if (!f) return false;
      f.x = ev.clientX;
      f.y = ev.clientY;
      if (!g) return false;
      if (g.mode === 'two') {
        if (g.ids.includes(ev.pointerId)) moveTwo();
        return true;
      }
      if (g.mode === 'spent') return true;
      if (ev.pointerId !== g.id) return true;
      const far = Math.hypot(ev.clientX - g.x0, ev.clientY - g.y0) >= TOUCH.slopPx;
      if (g.mode === 'wait') {
        if (!far) return true;
        // A drag: the left press, where the finger went down; this move then goes on as a drag.
        stopTimer();
        g.mode = 'drag';
        t.press(g.snap, 0);
        return false;
      }
      if (far) stopTimer();
      return false;
    },

    up(ev) {
      if (!fingers.delete(ev.pointerId)) return false;
      if (fingers.size === 0) lastUpAt = performance.now();
      if (!g) return false;
      if (g.mode === 'two' || g.mode === 'spent') {
        g = fingers.size ? { mode: 'spent' } : null;
        return true;
      }
      if (ev.pointerId !== g.id) {
        // The second finger of a fine knob drag let go: back to normal speed.
        g.fine = false;
        return true;
      }
      stopTimer();
      const was = g;
      g = fingers.size ? { mode: 'spent' } : null;
      if (was.mode === 'wait') {
        // A tap: the press and its release, where the finger went down.
        t.press(was.snap, 0);
        if (t.active()) t.end('up');
        return true;
      }
      if (was.didHold) t.swallowClick();
      return false;
    },

    cancel(ev) {
      if (!fingers.delete(ev.pointerId)) return false;
      if (fingers.size === 0) lastUpAt = performance.now();
      if (!g) return false;
      if (g.mode === 'two' || g.mode === 'spent' || g.mode === 'wait') {
        stopTimer();
        g = fingers.size ? { mode: 'spent' } : null;
        return true;
      }
      if (ev.pointerId !== g.id) { g.fine = false; return true; }
      stopTimer();
      g = fingers.size ? { mode: 'spent' } : null;
      return false;
    },

    fine() { return !!(g && g.fine); },

    recent() { return fingers.size > 0 || performance.now() - lastUpAt < TOUCH.quietMs; },
  };
}

/**
 * The touch-action rules: elements that take a finger themselves tell the browser not to scroll or
 * zoom the page under it. Put in once, as a style element of the input layer (it draws nothing).
 * @returns {void}
 */
export function installTouchStyle() {
  if (document.getElementById('wh-touch-rules')) return;
  const st = document.createElement('style');
  st.id = 'wh-touch-rules';
  st.textContent = [
    // No double-tap page zoom anywhere: a double tap is a double-click here. One finger still scrolls panes.
    'html { touch-action: manipulation; }',
    '[data-control="knob"], [data-control="fader"], [data-control="number"], [data-mod-source], [data-drag-handle],'
      + ' [data-win-move], [data-win-edge] { touch-action: none; -webkit-touch-callout: none; }',
    // A sound in the browser: an up-down swipe scrolls the list, a sideways drag carries the sound.
    '[data-sound] { touch-action: pan-y; -webkit-touch-callout: none; }',
    '[data-context] { -webkit-touch-callout: none; }',
  ].join('\n');
  document.head.appendChild(st);
}
