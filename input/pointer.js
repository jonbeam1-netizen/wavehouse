// The pointer part of the input layer: knob, fader and number box drags, the wheel, dragging a
// modulation source chip onto a knob, drawing surfaces, and the floating windows (a press in a
// window brings it to the front, its title bar moves it, its edges and corners resize it).
// Pointer events only (no mouse events), so a finger or a pen works the same way: a finger is read by
// input/touch.js first (tap, drag, long press = right click, two fingers = pan and pinch zoom; item 64).

import { ACTION_MOD_DRAG, ACTION_MOD_ASSIGN, ACTION_SOUND_DRAG, ACTION_SOUND_DROP, ACTION_ITEM_DRAG, ACTION_ITEM_DROP, ACTION_COPY_DRAG, ACTION_COPY_DROP } from './actions.js';
import { ACTION_CONTROL_HOVER, ACTION_CONTROL_MENU, ACTION_CONTROL_TYPE, ACTION_MOD_WAY } from './actions.js';
import { ACTION_WIN_FRONT, ACTION_WIN_MOVE, ACTION_WIN_RESIZE, ACTION_WIN_MAX } from './actions.js';

/**
 * What may sit in a window's title bar and still be itself: a press on one of these is not a grab
 * of the window.
 */
const BAR_PARTS = 'button, input, select, textarea, a, label, [data-control], [data-action], [data-dblaction], [data-context], [data-drag-handle], [data-mod-source], [data-sound]';
import { toNorm, fromNorm, snapValue, rangeOf } from './paramMath.js';
import { findControl, readControl } from './controls.js';
import { SURFACE_HANDLERS } from './surfaces.js';
import { startTouch, installTouchStyle, isTextField, TOUCH } from './touch.js';

/** @typedef {import('./controls.js').ControlInfo} ControlInfo */
/** @typedef {import('./surfaces.js').Surface} Surface */
/** @typedef {import('./surfaces.js').SurfaceContext} SurfaceContext */
/** @typedef {import('./paramActions.js').ParamActions} ParamActions */

/**
 * The drag numbers from data/keymap.json ("drag").
 * @typedef {Object} DragConfig
 * @property {number} knobPixels       pixels of drag for a knob's whole travel
 * @property {number} fineFactor       how much slower a drag, wheel or arrow is with Shift held
 * @property {number} wheelStep        knob travel per wheel notch
 * @property {number} keyStep          knob travel per arrow key
 * @property {number} pageStep         knob travel per Page Up / Page Down
 * @property {number} choicePixels     pixels of drag per step of a choice
 * @property {number} doublePressMs    two presses closer than this are a double-click
 * @property {number} dragStartPixels  the pointer must move this far before a press becomes a drag
 * @property {number} gestureJoinMs    quick repeats closer than this share one undo step
 * @property {number} [stepPixels]     item 87: pixels of drag per step of a control that drags in
 *                                     steady steps (data-drag-step: the tempo's whole BPM and hundredths)
 */

/**
 * @typedef {Object} PointerDeps
 * @property {HTMLElement} root
 * @property {AbortSignal} signal
 * @property {(type: string, fields: Object) => void} emit
 * @property {() => string} newGesture
 * @property {ParamActions} params
 * @property {() => DragConfig|null} drag
 * @property {import('./sticky.js').StickyMods} [sticky]   item 64: the phone bar's latched Shift / Ctrl / Alt
 * @property {() => {doubleClick?: string}} [prefs]   this player's own habits: doubleClick 'reset'
 *           (the default) or 'type' (a double-click on a knob or fader asks to type its value)
 */

/**
 * @typedef {Object} PointerLayer
 * @property {(surface: Surface) => () => void} registerSurface
 * @property {() => boolean} cancel    calls off the drag in progress; true if there was one
 * @property {() => void} finish       ends the drag in progress as it stands (the window lost focus)
 */

/**
 * @param {PointerDeps} deps
 * @returns {PointerLayer}
 */
export function startPointer(deps) {
  const { root, signal, emit, newGesture, params } = deps;
  /**
   * The keys of an event with the phone bar's latched ones added (item 64, input/sticky.js).
   * @param {{shiftKey?: boolean, ctrlKey?: boolean, altKey?: boolean, metaKey?: boolean}} ev
   * @returns {{shiftKey: boolean, ctrlKey: boolean, altKey: boolean, metaKey: boolean}}
   */
  const K = (ev) => (deps.sticky ? deps.sticky.keysOf(ev) : { shiftKey: !!ev.shiftKey, ctrlKey: !!ev.ctrlKey, altKey: !!ev.altKey, metaKey: !!ev.metaKey });
  /** @type {{surface: Surface, ctx: SurfaceContext}[]} */
  const surfaces = [];
  /** @type {any} the press in progress, or null */
  let active = null;
  /** The last press, for spotting a double-click. */
  let lastPress = { el: /** @type {Element|null} */ (null), at: 0, x: 0, y: 0 };
  /** The last right press, for spotting a double right-click (FL: the playlist's Mute tool). */
  let lastRight = { el: /** @type {Element|null} */ (null), at: 0, x: 0, y: 0 };
  // FL tells the two Alt keys apart (Right Alt + click mutes the picked blocks in the playlist). A
  // mouse event only says "Alt", so the right one is followed here from its own key events. On many
  // keyboards Right Alt is AltGr, which also sends a Ctrl: modsOf leaves that Ctrl out.
  let altRight = false;
  window.addEventListener('keydown', (ev) => { if (ev.code === 'AltRight') altRight = true; }, { signal, capture: true });
  window.addEventListener('keyup', (ev) => { if (ev.code === 'AltRight') altRight = false; }, { signal, capture: true });
  window.addEventListener('blur', () => { altRight = false; }, { signal });

  /**
   * The keys held with a pointer or wheel event. altR: the Right Alt key (its fake Ctrl left out).
   * @param {PointerEvent|WheelEvent|MouseEvent} ev
   * @returns {{shift: boolean, ctrl: boolean, alt: boolean, altR: boolean}}
   */
  function modsOf(ev) {
    const altR = altRight && ev.altKey;
    // Item 64: the phone bar's sticky keys count as held (a latched Alt is the left one).
    const k = K(ev);
    return { shift: k.shiftKey, ctrl: (k.ctrlKey && !altR) || k.metaKey, alt: k.altKey, altR };
  }
  /** The surface the pointer is over with no button down, for hover. */
  let hovered = /** @type {{surface: Surface, ctx: SurfaceContext}|null} */ (null);
  /** Wheel ticks not yet big enough for one step of a stepped control. */
  const wheelRest = new WeakMap();
  /** True for a moment after a drag ended over the element it started on, so no click follows. */
  let swallowClick = false;
  root.addEventListener('click', (ev) => {
    if (!swallowClick) return;
    swallowClick = false;
    ev.stopPropagation();
    ev.preventDefault();
  }, { signal, capture: true });

  /**
   * @param {EventTarget|null} node
   * @returns {{surface: Surface, ctx: SurfaceContext}|null}
   */
  function surfaceAt(node) {
    if (!(node instanceof Node)) return null;
    for (const s of surfaces) if (s.surface.element.contains(node)) return s;
    return null;
  }

  /**
   * @param {{surface: Surface}} s
   * @param {{clientX: number, clientY: number}} ev   a pointer or wheel event (or just a screen point)
   * @returns {any}
   */
  function hitAt(s, ev) {
    const r = s.surface.element.getBoundingClientRect();
    return s.surface.hit(ev.clientX - r.left, ev.clientY - r.top);
  }

  /**
   * True when this press is the second half of a double-click on the same element.
   * @param {Element} el
   * @param {PointerEvent} ev
   * @param {DragConfig} cfg
   * @returns {boolean}
   */
  function isDoublePress(el, ev, cfg) {
    const now = performance.now();
    // A finger's two taps land further apart than a mouse's two clicks.
    const r = ev.pointerType === 'touch' ? TOUCH.doubleNearPx : 6;
    const near = Math.abs(ev.clientX - lastPress.x) < r && Math.abs(ev.clientY - lastPress.y) < r;
    const double = lastPress.el === el && near && now - lastPress.at < cfg.doublePressMs;
    // After a double-click the next press starts a new count, so a triple-click is not two doubles.
    lastPress = double ? { el: null, at: 0, x: 0, y: 0 } : { el, at: now, x: ev.clientX, y: ev.clientY };
    return double;
  }

  /**
   * @param {Element} el
   * @param {number} pointerId
   * @returns {void}
   */
  function capture(el, pointerId) {
    try { el.setPointerCapture(pointerId); } catch (e) { /* the pointer is already gone */ }
  }

  /**
   * Pixels for a control's whole travel when dragged.
   * @param {ControlInfo} info
   * @param {DragConfig} cfg
   * @returns {number}
   */
  function travelPixels(info, cfg) {
    if (info.def.kind === 'choice' || info.def.kind === 'toggle') {
      const { min, max } = rangeOf(info.def);
      return Math.max(1, (max - min) * cfg.choicePixels);
    }
    if (info.control === 'fader') {
      // A fader follows the hand: its whole travel is the length of its track.
      const track = info.el.querySelector('.fader-track') || info.el;
      const r = track.getBoundingClientRect();
      return Math.max(20, info.el.dataset.orient === 'h' ? r.width : r.height);
    }
    return cfg.knobPixels;
  }

  // ---- touch (item 64) ----
  // A finger is read by input/touch.js first; what it makes of it comes back here as a press with a
  // button (pressWith) or a right click (contextFor), so mouse and touch share one path.
  installTouchStyle();
  const touch = startTouch({
    surfaceAt,
    handlerOf: (s) => SURFACE_HANDLERS[s.surface.name],
    hitAt: (s, x, y) => hitAt(s, { clientX: x, clientY: y }),
    press: (snap, button) => { if (!active) pressWith(/** @type {any} */ (snap), button); },
    context: (snap) => contextFor(/** @type {any} */ (snap)),
    active: () => active,
    end: (how) => end(how),
    swallowClick: () => {
      swallowClick = true;
      // The browser's click after a finger comes a little later than after a mouse button.
      setTimeout(() => { swallowClick = false; }, TOUCH.quietMs);
    },
  });

  /**
   * How far a press must move before it is a drag: a finger wobbles more than a mouse.
   * @param {{pointerType?: string}} ev
   * @param {DragConfig} cfg
   * @returns {number}
   */
  function startPixels(ev, cfg) {
    return ev.pointerType === 'touch' ? Math.max(cfg.dragStartPixels, TOUCH.slopPx) : cfg.dragStartPixels;
  }

  // ---- press ----
  root.addEventListener('pointerdown', (ev) => {
    // A press anywhere inside a floating window, with any button, brings it to the front. It is
    // said first, so whatever the press goes on to do happens in the window in front.
    const inWin = ev.target instanceof Element ? ev.target.closest('[data-win]') : null;
    if (inWin instanceof HTMLElement && root.contains(inWin)) emit(ACTION_WIN_FRONT, { id: inWin.dataset.win || '' });
    if (ev.pointerType === 'touch' && touch.down(ev)) return;
    pressWith(ev, ev.button);
  }, { signal });

  /**
   * A press with a button: the mouse's, or what a finger was read as (input/touch.js).
   * @param {PointerEvent} ev   the event, or a stand-in with its target, place, keys and pointer
   * @param {number} button     0 left, 1 middle, 2 right
   * @returns {void}
   */
  function pressWith(ev, button) {
    const inWin = ev.target instanceof Element ? ev.target.closest('[data-win]') : null;
    const cfg = deps.drag();
    if (!cfg || active) return;
    const s = surfaceAt(ev.target);

    if (button === 2) {
      if (s) {
        const h = SURFACE_HANDLERS[s.surface.name];
        s.ctx.fine = K(ev).shiftKey; s.ctx.mods = modsOf(ev);
        // A second right press soon after the first, in the same place: a handler with
        // secondaryDouble may take it (false given back: it goes on as a plain right press).
        if (h && h.secondaryDouble) {
          const t = performance.now();
          const near = Math.abs(ev.clientX - lastRight.x) < 6 && Math.abs(ev.clientY - lastRight.y) < 6;
          const double = lastRight.el === s.surface.element && near && t - lastRight.at < cfg.doublePressMs;
          lastRight = double ? { el: null, at: 0, x: 0, y: 0 } : { el: s.surface.element, at: t, x: ev.clientX, y: ev.clientY };
          if (double && h.secondaryDouble(s.ctx, hitAt(s, ev)) !== false) return;
        }
        if (h && h.secondaryPress) h.secondaryPress(s.ctx, hitAt(s, ev));
        // A surface that gives a right-drag its own meaning (rub out along the way, draw a ramp)
        // keeps the pointer until the button comes up.
        if (h && h.secondaryMove) {
          capture(s.surface.element, ev.pointerId);
          active = { kind: 'surface', s, pointerId: ev.pointerId, secondary: true };
        }
      }
      return;
    }
    // The middle button drags the view of a surface that can be panned (piano roll, playlist).
    if (button === 1) {
      const h = s ? SURFACE_HANDLERS[s.surface.name] : null;
      if (s && h && h.pan) {
        ev.preventDefault();
        s.ctx.mods = modsOf(ev);
        // Item 92: a surface may want to know where the middle drag began (the piano roll's keys).
        if (h.panPress) h.panPress(s.ctx, hitAt(s, ev));
        capture(s.surface.element, ev.pointerId);
        active = { kind: 'pan', s, pointerId: ev.pointerId, lastX: ev.clientX, lastY: ev.clientY };
      }
      return;
    }
    if (button !== 0) return;

    // A floating window: an edge or a corner ([data-win-edge]) resizes it, its title bar
    // ([data-win-move]) moves it, and a double-click on the title bar maximises it or puts it back.
    // Buttons and controls that sit in the title bar stay themselves.
    const part = ev.target instanceof Element ? ev.target : null;
    const edge = part ? part.closest('[data-win-edge]') : null;
    if (edge instanceof HTMLElement && inWin instanceof HTMLElement && root.contains(edge)) {
      ev.preventDefault();
      capture(edge, ev.pointerId);
      active = { kind: 'win', type: ACTION_WIN_RESIZE, id: inWin.dataset.win || '', edge: edge.dataset.winEdge || '', x0: ev.clientX, y0: ev.clientY, moved: false, free: K(ev).altKey, pointerId: ev.pointerId };
      return;
    }
    const grip = part ? part.closest('[data-win-move]') : null;
    if (grip instanceof HTMLElement && inWin instanceof HTMLElement && root.contains(grip)) {
      const own = part ? part.closest(BAR_PARTS) : null;
      if (!own || !grip.contains(own) || own === grip) {
        ev.preventDefault();
        if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
        if (isDoublePress(grip, ev, cfg)) { emit(ACTION_WIN_MAX, { id: inWin.dataset.win || '' }); return; }
        capture(grip, ev.pointerId);
        active = { kind: 'win', type: ACTION_WIN_MOVE, id: inWin.dataset.win || '', edge: '', x0: ev.clientX, y0: ev.clientY, moved: false, free: K(ev).altKey, pointerId: ev.pointerId };
        return;
      }
    }

    if (s) {
      const h = SURFACE_HANDLERS[s.surface.name];
      if (!h) return;
      ev.preventDefault();
      // A knob keeps the focus after a click; working on a surface hands the arrow keys back to it.
      if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
      s.ctx.fine = K(ev).shiftKey; s.ctx.mods = modsOf(ev);
      const hit = hitAt(s, ev);
      // Only surfaces that give a double-click its own meaning look for one. A handler that gives
      // false back did not want this one (item 92: the piano roll's double-click means something
      // only on a note): it goes on as a plain press.
      if (h.doublePress && isDoublePress(s.surface.element, ev, cfg) && h.doublePress(s.ctx, hit) !== false) return;
      if (h.press) h.press(s.ctx, hit);
      capture(s.surface.element, ev.pointerId);
      active = { kind: 'surface', s, pointerId: ev.pointerId };
      return;
    }

    const node = ev.target instanceof Element ? ev.target : null;

    // A sound from the browser: a click loads it (its data-action), a drag can drop it on a zone.
    const sound = node ? node.closest('[data-sound]') : null;
    if (sound instanceof HTMLElement && root.contains(sound)) {
      capture(sound, ev.pointerId);
      active = { kind: 'sound', el: sound, sound: sound.dataset.sound || '', x0: ev.clientX, y0: ev.clientY, dragging: false, over: null, pointerId: ev.pointerId };
      return;
    }

    // Item 134 (B8): Alt + drag from a tab marked data-copy-item onto another of its data-copy-group
    // copies the one onto the other (an LFO tab onto another LFO tab). Without a drag it is a click.
    const copyEl = K(ev).altKey && node ? node.closest('[data-copy-item]') : null;
    if (copyEl instanceof HTMLElement && root.contains(copyEl)) {
      capture(copyEl, ev.pointerId);
      active = { kind: 'copy', group: copyEl.dataset.copyGroup || '', id: copyEl.dataset.copyItem || '', x0: ev.clientX, y0: ev.clientY, dragging: false, over: '', pointerId: ev.pointerId };
      return;
    }

    // A list item dragged by its handle to a new place (the effects rack): data-drag-item is its
    // id, data-drag-group its list, data-drag-index its place; the handle is data-drag-handle.
    // Item 138: a button inside a handle (the ⋯ on a pattern row, where the whole row is the handle)
    // is its own click: a press on it starts no drag, so the handle does not take its click.
    const handleEl = node ? node.closest('[data-drag-handle]') : null;
    const innerBtn = handleEl && node ? node.closest('button, input, select, textarea, a') : null;
    const onInnerBtn = !!innerBtn && innerBtn !== handleEl && handleEl.contains(innerBtn);
    const item = handleEl && !onInnerBtn ? handleEl.closest('[data-drag-item]') : null;
    if (item instanceof HTMLElement && root.contains(item)) {
      ev.preventDefault();
      capture(/** @type {Element} */ (handleEl), ev.pointerId);
      active = { kind: 'item', group: item.dataset.dragGroup || '', id: item.dataset.dragItem || '', x0: ev.clientX, y0: ev.clientY, dragging: false, over: null, pointerId: ev.pointerId };
      return;
    }

    const chip = node ? node.closest('[data-mod-source]') : null;
    if (chip instanceof HTMLElement && root.contains(chip)) {
      ev.preventDefault();
      capture(chip, ev.pointerId);
      active = { kind: 'mod', el: chip, source: chip.dataset.modSource || '', x0: ev.clientX, y0: ev.clientY, dragging: false, over: null, pointerId: ev.pointerId };
      return;
    }

    let el = findControl(ev.target, root);
    if (!el) return;
    const kind = el.dataset.control;
    if (kind !== 'knob' && kind !== 'fader' && kind !== 'number') return;
    // A number box being typed in keeps the pointer for placing the text cursor.
    if (kind === 'number' && document.activeElement === el) return;
    ev.preventDefault();
    // Alt + click on a control that names an action of its own for it (data-alt-action): that
    // action, with the control's data-* fields (a mixer number box: show its strip in the mixer).
    if (K(ev).altKey && el instanceof HTMLElement && el.dataset.altAction) {
      /** @type {Object<string, string>} */
      const fields = {};
      for (const [k, v] of Object.entries(el.dataset)) if (k !== 'altAction' && k !== 'context' && v !== undefined) fields[k] = v;
      emit(el.dataset.altAction, fields);
      return;
    }
    // Item 134 (B3): Shift + Alt + click on a knob's modulation ring switches that route between
    // one way and both ways. The click may land on the knob or on the ring itself (an SVG part:
    // an Element with the same data, not an HTMLElement).
    if (K(ev).altKey && K(ev).shiftKey && kind === 'knob' && el instanceof Element) {
      const ring = (el.dataset.scope || '').startsWith('mod:') ? el : el.querySelector('[data-control][data-scope^="mod:"]');
      if (ring instanceof Element && /** @type {HTMLElement} */ (ring).dataset.param) {
        emit(ACTION_MOD_WAY, { id: /** @type {HTMLElement} */ (ring).dataset.param, scope: /** @type {HTMLElement} */ (ring).dataset.scope });
        return;
      }
    }
    // Alt + drag on a knob or fader that has a modulation route sets that route's depth: the
    // control carries a part of its own for it (the knob's ring; scope 'mod:<trackId>').
    if (K(ev).altKey && kind !== 'number' && el instanceof HTMLElement) {
      const ring = el.querySelector('[data-control][data-scope^="mod:"]');
      if (ring) el = /** @type {HTMLElement} */ (ring);
    }
    const info = readControl(el);
    // Ctrl + click: back to the default.
    if (K(ev).ctrlKey || K(ev).metaKey) {
      params.reset(info);
      return;
    }
    // Item 87: a part of a number box that drags in steps (the tempo's whole BPM, its hundredths):
    // a double-click types a value in the box's field; a single click does nothing.
    if (kind === 'number' && el.dataset.typeIn && isDoublePress(el, ev, cfg)) {
      const box = el.closest('.numbox');
      const field = box ? box.querySelector('input') : null;
      if (field instanceof HTMLInputElement) { field.focus({ preventScroll: true }); field.select(); }
      return;
    }
    if (kind !== 'number' && isDoublePress(el, ev, cfg)) {
      // Item 134 (B7): a part of the control that names a double-click action of its own (a
      // macro's name: type a new one) does that instead.
      const own = ev.target instanceof Element ? ev.target.closest('[data-dblaction]') : null;
      if (own instanceof HTMLElement && el.contains(own)) {
        /** @type {Object<string, string>} */
        const fields = {};
        for (const [k, v] of Object.entries(own.dataset)) if (k !== 'dblaction' && v !== undefined) fields[k] = v;
        emit(/** @type {string} */ (own.dataset.dblaction), fields);
        return;
      }
      // What a double-click does is the player's choice: back to the default, or type a value.
      const prefs = deps.prefs ? deps.prefs() : null;
      if (prefs && prefs.doubleClick === 'type') emit(ACTION_CONTROL_TYPE, controlFields(el, ev));
      else params.reset(info);
      return;
    }
    if (kind !== 'number') el.focus({ preventScroll: true });
    capture(el, ev.pointerId);
    active = {
      kind: 'param', info, pointerId: ev.pointerId,
      norm: toNorm(info.value, info.def), startValue: info.value, lastValue: info.value,
      x0: ev.clientX, y0: ev.clientY, lastX: ev.clientX, lastY: ev.clientY,
      moved: false, gesture: '', pixels: travelPixels(info, cfg),
      // Item 87: steady steps (data-drag-step per stepPixels of drag) instead of a knob's travel.
      dragStep: Number(el.dataset.dragStep) || 0, stepPx: Math.max(1, cfg.stepPixels || 6), acc: 0,
    };
  }

  // ---- move ----
  root.addEventListener('pointermove', (ev) => {
    const cfg = deps.drag();
    if (!cfg) return;
    if (ev.pointerType === 'touch' && touch.move(ev)) return;
    if (!active) { hover(ev); return; }
    if (ev.pointerId !== active.pointerId) return;
    // The button came up where we did not hear it (outside the window, the capture was lost): the
    // press is over, as if it was let go here.
    if (ev.pointerType === 'mouse' && ev.buttons === 0) { end('up'); return; }

    if (active.kind === 'pan') {
      const h = SURFACE_HANDLERS[active.s.surface.name];
      const dx = ev.clientX - active.lastX;
      const dy = ev.clientY - active.lastY;
      active.lastX = ev.clientX;
      active.lastY = ev.clientY;
      if (h && h.pan && (dx || dy)) h.pan(active.s.ctx, hitAt(active.s, ev), { dx, dy });
      return;
    }

    if (active.kind === 'surface') {
      const h = SURFACE_HANDLERS[active.s.surface.name];
      active.s.ctx.fine = K(ev).shiftKey; active.s.ctx.mods = modsOf(ev);
      const fn = h ? (active.secondary ? h.secondaryMove : h.move) : null;
      if (fn) fn(active.s.ctx, hitAt(active.s, ev));
      return;
    }

    if (active.kind === 'win') {
      // Where the pointer is from where the press began; Alt (read on every move) switches the
      // snapping off. The window manager works out where the window lands.
      const a = active;
      const dx = ev.clientX - a.x0;
      const dy = ev.clientY - a.y0;
      a.free = K(ev).altKey;
      if (!a.moved) {
        if (Math.hypot(dx, dy) < startPixels(ev, cfg)) return;
        a.moved = true;
        emit(a.type, { id: a.id, edge: a.edge, dx: 0, dy: 0, phase: 'start', free: a.free });
      }
      a.dx = dx;
      a.dy = dy;
      emit(a.type, { id: a.id, edge: a.edge, dx, dy, phase: 'move', free: a.free });
      return;
    }

    if (active.kind === 'copy') {
      if (!active.dragging) {
        if (Math.hypot(ev.clientX - active.x0, ev.clientY - active.y0) < startPixels(ev, cfg)) return;
        active.dragging = true;
      }
      const at = document.elementFromPoint(ev.clientX, ev.clientY);
      const hit = at ? at.closest('[data-copy-item]') : null;
      const over = hit instanceof HTMLElement && root.contains(hit) && hit.dataset.copyGroup === active.group && hit.dataset.copyItem !== active.id ? hit.dataset.copyItem || '' : '';
      if (over !== active.over || !active.shown) {
        active.over = over;
        active.shown = true;
        emit(ACTION_COPY_DRAG, { group: active.group, id: active.id, over, phase: 'move' });
      }
      return;
    }

    if (active.kind === 'item') {
      if (!active.dragging) {
        if (Math.hypot(ev.clientX - active.x0, ev.clientY - active.y0) < startPixels(ev, cfg)) return;
        active.dragging = true;
      }
      active.over = indexAt(ev.clientX, ev.clientY, active.group);
      // Not over a place in its own list: perhaps over a zone that takes it (an effect over a mixer strip).
      active.zone = active.over === null ? itemZoneAt(ev.clientX, ev.clientY, active.group) : null;
      active.copy = K(ev).ctrlKey || K(ev).metaKey;
      active.lastX = ev.clientX;
      active.lastY = ev.clientY;
      emit(ACTION_ITEM_DRAG, { group: active.group, id: active.id, phase: 'move', x: ev.clientX, y: ev.clientY, over: active.over, zone: active.zone, copy: active.copy });
      return;
    }

    if (active.kind === 'sound') {
      if (!active.dragging) {
        if (Math.hypot(ev.clientX - active.x0, ev.clientY - active.y0) < startPixels(ev, cfg) * 2) return;
        active.dragging = true;
        emit(ACTION_SOUND_DRAG, { sound: active.sound, phase: 'start', x: ev.clientX, y: ev.clientY, over: null });
      }
      active.over = zoneAt(ev.clientX, ev.clientY);
      active.lastX = ev.clientX;
      active.lastY = ev.clientY;
      emit(ACTION_SOUND_DRAG, { sound: active.sound, phase: 'move', x: ev.clientX, y: ev.clientY, over: active.over });
      return;
    }

    if (active.kind === 'mod') {
      if (!active.dragging) {
        if (Math.hypot(ev.clientX - active.x0, ev.clientY - active.y0) < startPixels(ev, cfg)) return;
        active.dragging = true;
        emit(ACTION_MOD_DRAG, { source: active.source, phase: 'start', x: ev.clientX, y: ev.clientY, over: null });
      }
      active.over = modTargetAt(ev.clientX, ev.clientY);
      emit(ACTION_MOD_DRAG, { source: active.source, phase: 'move', x: ev.clientX, y: ev.clientY, over: active.over });
      return;
    }

    // A param drag. Up (or right, on a sideways fader) is more.
    const a = active;
    if (!a.moved && Math.hypot(ev.clientX - a.x0, ev.clientY - a.y0) < startPixels(ev, cfg)) return;
    const horizontal = a.info.control === 'fader' && a.info.el.dataset.orient === 'h';
    const delta = horizontal ? ev.clientX - a.lastX : a.lastY - ev.clientY;
    a.lastX = ev.clientX;
    a.lastY = ev.clientY;
    // Shift is read on every move, so pressing it mid-drag slows down from where the knob is. On a
    // touch screen a second finger held down does the same (item 64).
    const fine = K(ev).shiftKey || (ev.pointerType === 'touch' && touch.fine());
    let value;
    if (a.dragStep) {
      // Item 87: one step (1 BPM, or 0.01 on the hundredths) per stepPixels, whatever the value.
      a.acc += delta * (fine ? cfg.fineFactor : 1);
      value = snapValue(a.startValue + Math.trunc(a.acc / a.stepPx) * a.dragStep, a.info.def);
    } else {
      a.norm = Math.min(1, Math.max(0, a.norm + (delta / a.pixels) * (fine ? cfg.fineFactor : 1)));
      value = snapValue(fromNorm(a.norm, a.info.def), a.info.def);
    }
    if (!a.moved) {
      a.moved = true;
      a.gesture = newGesture();
      if (value === a.lastValue) return;
      a.lastValue = value;
      params.send(a.info, value, 'start', a.gesture, 'drag');
      return;
    }
    if (value === a.lastValue) return;
    a.lastValue = value;
    params.send(a.info, value, 'move', a.gesture, 'drag');
  }, { signal });

  /**
   * The knob that takes modulation under a screen point, if any. The drag picture that follows the
   * pointer must have pointer-events: none, or it would hide the knob from this check.
   * @param {number} x
   * @param {number} y
   * @returns {{scope: string, param: string, no?: boolean}|null}  no: a control that cannot take
   *          modulation is under the point (the screens say so; nothing is assigned on a drop)
   */
  function modTargetAt(x, y) {
    const node = document.elementFromPoint(x, y);
    const el = node ? node.closest('[data-control="knob"][data-mod="1"], [data-control="fader"][data-mod="1"]') : null;
    if (el instanceof HTMLElement && root.contains(el)) return { scope: el.dataset.scope || '', param: el.dataset.param || '' };
    // A control of the synth panel that takes no modulation (a choice, a switch, a knob without a ring).
    const other = node ? node.closest('.synth-panel [data-control][data-param]') : null;
    if (other instanceof HTMLElement && root.contains(other)) return { scope: other.dataset.scope || '', param: other.dataset.param || '', no: true };
    return null;
  }

  /**
   * The drop zone under a screen point (data-drop-zone), if any. Like modTargetAt, the drag
   * picture must not catch the pointer.
   * @param {number} x
   * @param {number} y
   * @returns {string|null}
   */
  function zoneAt(x, y) {
    const node = document.elementFromPoint(x, y);
    const el = node ? node.closest('[data-drop-zone]') : null;
    return el instanceof HTMLElement && root.contains(el) ? el.dataset.dropZone || null : null;
  }

  /**
   * The place (data-drag-index) in a list under a screen point, for a dragged list item.
   * @param {number} x
   * @param {number} y
   * @param {string} group
   * @returns {number|null}
   */
  function indexAt(x, y, group) {
    const node = document.elementFromPoint(x, y);
    const el = node ? node.closest('[data-drag-index]') : null;
    if (!(el instanceof HTMLElement) || !root.contains(el) || el.dataset.dragGroup !== group) return null;
    const i = Number(el.dataset.dragIndex);
    return Number.isFinite(i) ? i : null;
  }

  /**
   * The zone under a screen point that takes a dragged list item of this group: an element with
   * data-item-zone naming the group's kind (the part before ':'), and its id in data-zone-id.
   * @param {number} x
   * @param {number} y
   * @param {string} group
   * @returns {string|null}
   */
  function itemZoneAt(x, y, group) {
    const node = document.elementFromPoint(x, y);
    const el = node ? node.closest('[data-item-zone]') : null;
    if (!(el instanceof HTMLElement) || !root.contains(el)) return null;
    return el.dataset.itemZone === group.split(':')[0] ? el.dataset.zoneId || null : null;
  }

  /**
   * Hover over surfaces (no button down).
   * @param {PointerEvent} ev
   * @returns {void}
   */
  function hover(ev) {
    hoverControl(ev);
    const s = surfaceAt(ev.target);
    if (hovered && hovered !== s) {
      const h = SURFACE_HANDLERS[hovered.surface.name];
      if (h && h.hover) h.hover(hovered.ctx, null, hovered.surface.name);
    }
    hovered = s;
    if (s) {
      const h = SURFACE_HANDLERS[s.surface.name];
      if (h && h.hover) h.hover(s.ctx, hitAt(s, ev), s.surface.name);
    }
  }

  /** The control, modulation source handle, button or hinted element the pointer is over (for the hint bar). */
  /** @type {Element|null} */
  let hoverEl = null;
  /** What was last said about it (a hint that changes on the same element is said again). */
  let hoverSaid = '';

  /**
   * Says when the pointer comes over another control, source handle, button (data-action) or
   * element with data-hint (no button down). Only a change is reported. A control wins over a
   * button inside it (a choice box's arrows are the choice). The hint bar (view/hintBar.js) turns
   * what is said here into words from data/hints.json.
   * @param {PointerEvent} ev
   * @returns {void}
   */
  function hoverControl(ev) {
    const node = ev.type !== 'pointerleave' && ev.target instanceof Element ? ev.target : null;
    const ctl = node ? node.closest('[data-control][data-param]') : null;
    const el = ctl || (node ? node.closest('[data-mod-source], [data-hint], [data-action]') : null);
    const d = el instanceof HTMLElement || el instanceof SVGElement ? el.dataset : null;
    const said = d ? (d.hint || '') + '|' + (d.action || '') + '|' + (d.id || '') : '';
    if (el === hoverEl && said === hoverSaid) return;
    hoverEl = el;
    hoverSaid = said;
    const win = el ? el.closest('[data-win]') : null;
    // A button with no words of its own takes those of the nearest element round it that has some.
    const near = d && !d.hint && el && el.parentElement ? el.parentElement.closest('[data-hint]') : null;
    emit(ACTION_CONTROL_HOVER, {
      target: d && d.control && d.param ? { scope: d.scope || '', param: d.param } : null,
      source: d ? d.modSource || '' : '',
      hint: d ? d.hint || '' : '',
      action: d ? d.action || '' : '',
      id: d ? d.id || '' : '',
      group: d ? d.group || '' : '',
      around: near instanceof HTMLElement || near instanceof SVGElement ? near.dataset.hint || '' : '',
      // What it is called on screen (its aria-label, else its own short text), for words that name
      // nothing. The hint bar cuts it to its name's room at a whole word (item 97).
      label: el ? String(el.getAttribute('aria-label') || (el.textContent || '').trim()).replace(/\s+/g, ' ').slice(0, 120) : '',
      // The floating window it is in.
      win: win instanceof HTMLElement ? win.dataset.win || '' : '',
    });
  }

  /**
   * What a control menu or a "type a value" request says about its control.
   * @param {HTMLElement} el
   * @param {MouseEvent} ev
   * @returns {Object}
   */
  function controlFields(el, ev) {
    const info = readControl(el);
    return { target: info.target, control: info.control, def: info.def, value: info.value, x: ev.clientX, y: ev.clientY };
  }

  root.addEventListener('pointerleave', (ev) => { if (!active) hover(ev); }, { signal });

  // ---- release ----
  /**
   * Ends the press in progress.
   * @param {'up'|'cancel'|'finish'} how  up = released normally, cancel = put back, finish = keep as is
   * @returns {void}
   */
  function end(how) {
    const a = active;
    if (!a) return;
    active = null;
    if (a.kind === 'pan') return;
    if (a.kind === 'surface') {
      const h = SURFACE_HANDLERS[a.s.surface.name];
      if (how === 'cancel') { if (h && h.cancel) h.cancel(a.s.ctx); }
      else if (a.secondary) { if (h && h.secondaryRelease) h.secondaryRelease(a.s.ctx); }
      else if (h && h.release) h.release(a.s.ctx, null);
      return;
    }
    if (a.kind === 'win') {
      // Escape puts the window back where it was.
      if (a.moved) emit(a.type, { id: a.id, edge: a.edge, dx: a.dx || 0, dy: a.dy || 0, phase: 'end', free: !!a.free, cancel: how === 'cancel' });
      return;
    }
    if (a.kind === 'copy') {
      if (!a.dragging) return;
      swallowClick = true;
      setTimeout(() => { swallowClick = false; }, 0);
      if (how !== 'cancel' && a.over) emit(ACTION_COPY_DROP, { group: a.group, from: a.id, to: a.over });
      emit(ACTION_COPY_DRAG, { group: a.group, id: a.id, over: '', phase: 'end' });
      return;
    }
    if (a.kind === 'item') {
      if (!a.dragging) return;
      // The pointer may go up over the handle it started on: that must not also be a click.
      swallowClick = true;
      setTimeout(() => { swallowClick = false; }, 0);
      const over = how === 'cancel' ? null : a.over;
      if (over !== null) emit(ACTION_ITEM_DROP, { group: a.group, id: a.id, index: over });
      else if (how !== 'cancel' && a.zone) emit(ACTION_ITEM_DROP, { group: a.group, id: a.id, index: -1, zone: a.zone, copy: !!a.copy });
      emit(ACTION_ITEM_DRAG, { group: a.group, id: a.id, phase: 'end', x: a.lastX || 0, y: a.lastY || 0, over: null, zone: null, copy: false });
      return;
    }
    if (a.kind === 'sound') {
      if (!a.dragging) return;
      // The pointer goes up over the sound it started on: that would also be a click (a load).
      swallowClick = true;
      setTimeout(() => { swallowClick = false; }, 0);
      const over = how === 'cancel' ? null : a.over;
      if (over) emit(ACTION_SOUND_DROP, { sound: a.sound, zone: over });
      emit(ACTION_SOUND_DRAG, { sound: a.sound, phase: 'end', x: a.lastX || 0, y: a.lastY || 0, over });
      return;
    }
    if (a.kind === 'mod') {
      if (!a.dragging) return;
      const over = how === 'cancel' ? null : a.over;
      if (over && !over.no) emit(ACTION_MOD_ASSIGN, { source: a.source, target: over });
      emit(ACTION_MOD_DRAG, { source: a.source, phase: 'end', x: a.lastX || 0, y: a.lastY || 0, over });
      return;
    }
    if (a.moved) {
      // Escape mid-drag sends the value back to where it started, inside the same undo step.
      const value = how === 'cancel' ? a.startValue : a.lastValue;
      params.send(a.info, value, 'end', a.gesture, 'drag');
    } else if (how === 'up' && a.info.control === 'number' && a.info.el instanceof HTMLInputElement) {
      // A click on a number box without dragging starts typing in it (not on a stepped part of
      // one, item 87: that types on a double-click).
      const input = a.info.el;
      input.focus({ preventScroll: true });
      if (typeof input.select === 'function') input.select();
    }
  }

  root.addEventListener('pointerup', (ev) => {
    if (ev.pointerType === 'touch' && touch.up(ev)) return;
    if (active && ev.pointerId === active.pointerId) end('up');
  }, { signal });
  root.addEventListener('pointercancel', (ev) => {
    if (ev.pointerType === 'touch' && touch.cancel(ev)) return;
    if (active && ev.pointerId === active.pointerId) end('finish');
  }, { signal });
  root.addEventListener('lostpointercapture', (ev) => {
    if (active && ev.pointerId === active.pointerId) end('finish');
  }, { signal });

  // Right-click on a surface means "remove", not the browser menu. On an element with
  // data-context it sends that action (with the element's other data-* fields, like a click);
  // inside an element with data-no-menu it does nothing, and the browser menu stays away.
  root.addEventListener('contextmenu', (ev) => {
    // Item 64: the browser's own long-press menu is held back; a held finger was already read as a
    // right click by input/touch.js (text fields keep theirs: paste, select).
    if (touch.recent() && !isTextField(ev.target)) { ev.preventDefault(); return; }
    contextFor(ev);
  }, { signal });

  /**
   * A right click away from the surfaces' own right press: a control's menu, an element's
   * data-context action, or quiet. From the browser's contextmenu event or a held finger.
   * @param {MouseEvent} ev   the event, or a finger's stand-in (target, place, keys)
   * @returns {boolean} something took it
   */
  function contextFor(ev) {
    if (surfaceAt(ev.target)) { ev.preventDefault(); return false; }
    const node = ev.target instanceof Element ? ev.target : null;
    const named = node ? node.closest('[data-context]') : null;
    // A control inside an element with data-control-menu (the synth window) opens its own menu:
    // modulate with, its routes, reset, type a value, copy and paste. A knob's ring counts as its knob.
    let ctl = node ? node.closest('[data-control][data-param]') : null;
    if (ctl instanceof SVGElement && ctl.parentElement) ctl = ctl.parentElement.closest('[data-control][data-param]');
    const menuHost = ctl instanceof HTMLElement ? ctl.closest('[data-control-menu]') : null;
    if (ctl instanceof HTMLElement && root.contains(ctl) && menuHost instanceof HTMLElement && !(named && ctl.contains(named))) {
      ev.preventDefault();
      // A control outside the instrument windows (the mixer's faders, pans and slot effects, the
      // sequencer's volume and pan; item 58) marks itself data-control-menu="desk": its menu is
      // drawn by the workspace instead of an instrument window.
      emit(ACTION_CONTROL_MENU, Object.assign(controlFields(ctl, ev), { desk: menuHost.dataset.controlMenu === 'desk' }));
      return true;
    }
    if (named instanceof HTMLElement && root.contains(named)) {
      ev.preventDefault();
      /** @type {Object<string, any>} */
      const fields = {};
      for (const [key, value] of Object.entries(named.dataset)) {
        if (key !== 'context' && key !== 'action' && key !== 'dblaction' && key !== 'change') fields[key] = value;
      }
      // The keys held go with it (a mixer strip's light: Shift + right click adds to the solos).
      fields.mods = { ctrl: K(ev).ctrlKey || K(ev).metaKey, shift: K(ev).shiftKey, alt: K(ev).altKey };
      emit(/** @type {string} */ (named.dataset.context), fields);
      return true;
    }
    const quiet = node ? node.closest('[data-no-menu]') : null;
    if (quiet && root.contains(quiet)) ev.preventDefault();
    return false;
  }

  // ---- wheel ----
  // A scroll latch: a wheel movement that began by scrolling (the instrument window, the browser,
  // the mixer) keeps scrolling while it goes on, even when a knob passes under the pointer; a control
  // only turns when the wheel movement began over it while nothing was scrolling.
  const WHEEL_LATCH_MS = 400;
  let lastScrollAt = -Infinity;
  /** @type {Element|null} */
  let turning = null;
  let lastTurnAt = -Infinity;
  /** Item 92: wheel pixels short of a whole notch, per data-wheel-action. @type {Map<string, number>} */
  const wheelActionRest = new Map();

  root.addEventListener('wheel', (ev) => {
    const cfg = deps.drag();
    if (!cfg || active) return;
    const now = performance.now();
    // A surface that scrolls or zooms with the wheel (piano roll, playlist).
    const ws = surfaceAt(ev.target);
    if (ws) {
      const h = SURFACE_HANDLERS[ws.surface.name];
      if (h && h.wheel) {
        const lineScale = ev.deltaMode === 1 ? 33 : ev.deltaMode === 2 ? 300 : 1;
        ws.ctx.fine = K(ev).shiftKey; ws.ctx.mods = modsOf(ev);
        // Item 112: a handler that gives back false leaves this wheel to the page (the sequencer's
        // plain up-down wheel scrolls its box as before).
        const took = h.wheel(ws.ctx, hitAt(ws, ev), { dx: ev.deltaX * lineScale, dy: ev.deltaY * lineScale, ctrl: ev.ctrlKey || ev.metaKey, shift: ev.shiftKey, alt: ev.altKey });
        if (took !== false) { ev.preventDefault(); return; }
      }
    }
    // Item 92: an element with data-wheel-action turns the wheel into that action, one a notch,
    // { ...its data fields, dir: 1 down / -1 up }; data-wheel-shift="1": only while Shift is held
    // (the playlist's lane names: Shift + wheel moves a lane). Trackpad ticks are added up.
    const wheeled = ev.target instanceof Element ? ev.target.closest('[data-wheel-action]') : null;
    if (wheeled instanceof HTMLElement && root.contains(wheeled) && (wheeled.dataset.wheelShift !== '1' || ev.shiftKey)) {
      ev.preventDefault();
      const lineScale = ev.deltaMode === 1 ? 33 : ev.deltaMode === 2 ? 300 : 1;
      const raw = (Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) ? ev.deltaY : ev.deltaX) * lineScale;
      const action = wheeled.dataset.wheelAction || '';
      const rest = (wheelActionRest.get(action) || 0) + raw / 100;
      const steps = Math.trunc(rest);
      wheelActionRest.set(action, rest - steps);
      /** @type {Object<string, any>} */
      const fields = {};
      for (const [key, value] of Object.entries(wheeled.dataset)) {
        if (key !== 'wheelAction' && key !== 'wheelShift' && key !== 'hint' && key !== 'action') fields[key] = value;
      }
      for (let i = 0; i < Math.abs(steps); i++) emit(action, Object.assign({}, fields, { dir: Math.sign(steps) }));
      return;
    }
    const el = findControl(ev.target, root);
    const kind = el ? el.dataset.control : '';
    const turnable = kind === 'knob' || kind === 'fader' || kind === 'number' || kind === 'choice';
    // Still turning the control this movement began on: keep turning it.
    const stillTurning = !!el && el === turning && now - lastTurnAt < WHEEL_LATCH_MS;
    if (!el || !turnable || (!stillTurning && now - lastScrollAt < WHEEL_LATCH_MS)) {
      // The page or a pane scrolls (the browser does it); a knob passing under the pointer stays put.
      lastScrollAt = now;
      turning = null;
      return;
    }
    turning = el;
    lastTurnAt = now;
    ev.preventDefault();
    const lineScale = ev.deltaMode === 1 ? 33 : ev.deltaMode === 2 ? 300 : 1;
    // Shift turns a vertical wheel sideways in some browsers, so take whichever axis moved.
    const raw = (Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) ? ev.deltaY : ev.deltaX) * lineScale;
    const notches = -raw / 100;
    const info = readControl(el);
    if (info.def.kind === 'choice' || info.def.kind === 'toggle') {
      // Trackpads send many small ticks: add them up until they make one whole step.
      const rest = (wheelRest.get(el) || 0) + notches;
      const steps = Math.trunc(rest);
      wheelRest.set(el, rest - steps);
      for (let i = 0; i < Math.abs(steps); i++) params.nudge(info, Math.sign(steps), 'wheel');
      return;
    }
    if (el instanceof HTMLElement && el.dataset.wheelStep) {
      // Item 87: whole steps a notch (1 BPM on the tempo's whole part, 0.01 on its hundredths or
      // with Shift), trackpad ticks added up until they make one.
      const rest = (wheelRest.get(el) || 0) + notches;
      const steps = Math.trunc(rest);
      wheelRest.set(el, rest - steps);
      const per = Number(ev.shiftKey && el.dataset.wheelFine ? el.dataset.wheelFine : el.dataset.wheelStep) || 0;
      if (steps && per) params.stepBy(info, steps * per, 'wheel');
      return;
    }
    params.nudge(info, notches * cfg.wheelStep * (ev.shiftKey ? cfg.fineFactor : 1), 'wheel');
  }, { signal, passive: false });

  // Track the pointer's last place during a mod drag, for the end action.
  root.addEventListener('pointermove', (ev) => {
    if (active && active.kind === 'mod') { active.lastX = ev.clientX; active.lastY = ev.clientY; }
  }, { signal });

  return {
    registerSurface(surface) {
      if (!SURFACE_HANDLERS[surface.name]) throw new Error('No surface handler called ' + surface.name);
      const entry = { surface, ctx: { emit, newGesture, state: {}, fine: false, mods: { shift: false, ctrl: false, alt: false } } };
      surfaces.push(entry);
      // Item 64: a finger on a surface is the surface's, never a scroll or zoom of the page.
      surface.element.style.touchAction = 'none';
      surface.element.style.setProperty('-webkit-touch-callout', 'none');
      return () => {
        const i = surfaces.indexOf(entry);
        if (i >= 0) surfaces.splice(i, 1);
        if (active && active.s === entry) active = null;
        if (hovered === entry) hovered = null;
      };
    },
    cancel() {
      if (!active) return false;
      end('cancel');
      return true;
    },
    finish() { end('finish'); },
  };
}
