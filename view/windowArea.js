// The desk and the frames of the floating windows. It draws what the window manager's state says
// (uiState.win, changed only by windows.js): where each window is, which show, which is in front,
// which is maximised, and the snap guides. It reads no device and changes nothing: the input layer
// reads the marks the frames carry and turns the hand's moves into actions.
//
// The marks:
//   data-win="<id>"        on the frame: a press anywhere inside brings the window to the front
//   data-win-move          on the title bar: dragging it moves the window, a double-click maximises
//   data-win-edge="n|s|e|w|ne|nw|se|sw"   on the eight bands along the edges: dragging them resizes
//
// A frame is: title bar (a mark, the window's name, what it shows, its buttons), the pane's tool
// row when it has one, the pane itself. A pane with a bar of its own (the instrument window) is
// put in the frame as it is, and marks its own bar with data-win-move.
//
// What a pane is (the whole contract; a pane never knows what kind of frame it sits in):
//   { el, tools?: HTMLElement[] }   it is given a box and fills it; when the box changes size the
//   workspace tells it (view/workspace.js calls the pane's own update), and its canvases watch
//   their own boxes. So the same panes can sit in docked slots one day (item 33).
//
// A frame must never get a transform, a filter or "contain": the panes' menus are fixed to the
// screen, and any of those on a frame would fix them to the frame instead.

import * as W from './widgets/index.js';
import { ACTION_WIN_CLOSE, ACTION_WIN_MAX, ACTION_WIN_SHRINK, ACTION_WIN_PIN } from '../input/actions.js';

/** @typedef {import('../windows.js').WinState} WinState */
/** @typedef {import('../windows.js').WinDef} WinDef */

/** The eight bands a window is resized by. */
const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

/** The lowest z-index of a frame. Frames stay under the game's menus (40 and up). */
const Z_BASE = 10;

/** The icons of the window buttons, drawn in a 12 x 12 box. */
const ICONS = {
  close: 'M2.5 2.5l7 7M9.5 2.5l-7 7',
  max: 'M2.5 2.5h7v7h-7z',
  restore: 'M4.5 4.5V2.5h5v5h-2M2.5 4.5h5v5h-5z',
  shrink: 'M2.5 9.5h7M6 2v5M3.8 5l2.2 2.2L8.2 5',
  pin: 'M4.2 1.8h3.6l-.6 3.3 1.8 1.7H3l1.8-1.7zM6 6.8v3.6',
};

/** A window button's name for screen readers, by the key of its hint (the words are in data/hints.json). */
const LABELS = {
  'win.max': 'Maximise', 'win.restore': 'Back to a window', 'win.close': 'Close', 'win.pin': 'Pin', 'win.pinned': 'Pinned',
  'inst.max': 'Maximise', 'inst.restore': 'Back to a window', 'inst.close': 'Close', 'inst.shrink': 'Shrink to the tray',
};

/**
 * A small window button with a drawn icon. What it does is said by the hint bar (item 59): its
 * hint is a key of data/hints.json, optionally "key|subject".
 * @param {'close'|'max'|'shrink'|'pin'} kind
 * @param {string} action
 * @param {string} hint
 * @returns {{el: HTMLButtonElement, icon: (name: string) => void, hint: (text: string) => void}}
 */
export function winButton(kind, action, hint) {
  const b = /** @type {HTMLButtonElement} */ (W.el('button', 'win-btn win-btn-' + kind));
  b.type = 'button';
  b.dataset.action = action;
  const s = W.svg('svg', { viewBox: '0 0 12 12', 'aria-hidden': 'true' });
  const path = W.svg('path', { d: /** @type {any} */ (ICONS)[kind] });
  s.append(path);
  b.append(s);
  let shown = kind;
  const api = {
    el: b,
    /** @param {string} name */
    icon(name) {
      if (name === shown) return;
      shown = /** @type {any} */ (name);
      path.setAttribute('d', /** @type {any} */ (ICONS)[name] || '');
    },
    /** @param {string} text */
    hint(text) {
      if (b.dataset.hint === text) return;
      b.dataset.hint = text;
      const key = text.split('|')[0];
      b.setAttribute('aria-label', /** @type {any} */ (LABELS)[key] || key);
    },
  };
  api.hint(hint);
  return api;
}

/**
 * @typedef {Object} Frame
 * @property {string} id
 * @property {HTMLElement} el
 * @property {HTMLElement|null} sub         where "what it shows" is written (null for a pane with its own bar)
 * @property {ReturnType<typeof winButton>|null} max
 * @property {string} key                    what was last written to the frame's style
 */

/**
 * @returns {{
 *   el: HTMLElement,
 *   add: (def: WinDef, pane: {el: HTMLElement, tools?: HTMLElement[], toolsInBar?: boolean, barTools?: HTMLElement[], ownBar?: boolean}) => Frame,
 *   frame: (id: string) => Frame|null,
 *   apply: (win: WinState) => string[],
 *   title: (id: string, text: string) => void,
 *   measure: () => {w: number, h: number, rem: number, edge: number},
 *   onResize: ((area: {w: number, h: number, rem: number, edge: number}) => void)|null,
 * }}
 */
export function createWindowArea() {
  const desk = W.el('div', 'desk');
  desk.setAttribute('aria-label', 'Windows');
  /** @type {Map<string, Frame>} */
  const frames = new Map();
  /** The snap guide lines, made as they are needed. */
  /** @type {{x: HTMLElement[], y: HTMLElement[]}} */
  const guides = { x: [], y: [] };
  /** How far the desk is from the left edge of the workspace (the column beside it), in px. */
  let deskLeft = 0;

  /**
   * The desk's size, 1rem in px, and how many px a frame's edges take (left and right together),
   * read from a frame's own style, so a window that keeps a shape (windows.js) knows its inside.
   * @returns {{w: number, h: number, rem: number, edge: number}}
   */
  function measure() {
    deskLeft = desk.offsetLeft;
    const any = frames.values().next().value;
    const line = any ? parseFloat(getComputedStyle(any.el).borderLeftWidth) : NaN;
    return {
      w: desk.clientWidth, h: desk.clientHeight,
      rem: parseFloat(getComputedStyle(document.documentElement).fontSize) || 14,
      edge: Number.isFinite(line) ? 2 * line : 2,
    };
  }

  const api = {
    el: desk,
    /** Called when the desk changes size (the browser window, the column beside it). Set by main.js. */
    onResize: /** @type {((area: {w: number, h: number, rem: number}) => void)|null} */ (null),
    measure,
    /**
     * Makes the frame of a window and puts the pane in it. The frame starts hidden.
     * @param {WinDef} def
     * @param {{el: HTMLElement, tools?: HTMLElement[], toolsInBar?: boolean, barTools?: HTMLElement[], ownBar?: boolean}} pane
     * @returns {Frame}
     */
    add(def, pane) {
      const el = W.el('section', 'win pane pane-' + def.id + (pane.ownBar ? ' win-own-bar' : ''));
      el.dataset.win = def.id;
      el.setAttribute('aria-label', def.title);
      el.hidden = true;
      /** @type {HTMLElement|null} */
      let sub = null;
      /** @type {ReturnType<typeof winButton>|null} */
      let max = null;
      if (pane.ownBar) {
        el.append(pane.el);
      } else {
        const bar = W.el('header', 'win-bar');
        bar.dataset.winMove = '1';
        bar.dataset.hint = 'win.bar|' + def.title;
        sub = W.el('span', 'win-sub');
        const btns = W.el('div', 'win-btns');
        max = winButton('max', ACTION_WIN_MAX, 'win.max');
        max.el.dataset.id = def.id;
        const close = winButton('close', ACTION_WIN_CLOSE, 'win.close|Close ' + def.title + (def.key ? ' (' + def.key + ')' : ''));
        close.el.dataset.id = def.id;
        btns.append(max.el, close.el);
        bar.append(W.el('span', 'win-mark'), W.el('span', 'win-title', def.title), sub);
        const tools = pane.tools || [];
        if (tools.length && pane.toolsInBar) {
          // A short tool set rides in the title bar.
          const inBar = W.el('div', 'win-bar-tools pane-tools');
          inBar.append(...tools);
          bar.append(inBar, btns);
          el.append(bar);
        } else {
          bar.append(W.el('span', 'win-bar-space'));
          // A few of the window's tools at the right of its title bar, before its buttons (the
          // playlist's zoom and Compact, so its tool row fits one line).
          if (pane.barTools && pane.barTools.length) {
            const end = W.el('div', 'win-bar-end pane-tools');
            end.append(...pane.barTools);
            bar.append(end);
          }
          bar.append(btns);
          el.append(bar);
          if (tools.length) {
            const row = W.el('div', 'win-tools pane-tools');
            row.append(...tools);
            el.append(row);
          }
        }
        const body = W.el('div', 'win-body pane-body');
        body.append(pane.el);
        el.append(body);
      }
      for (const e of EDGES) {
        const band = W.el('div', 'win-edge win-edge-' + e);
        band.dataset.winEdge = e;
        el.append(band);
      }
      /** @type {Frame} */
      const frame = { id: def.id, el, sub, max, key: '' };
      frames.set(def.id, frame);
      desk.append(el);
      return frame;
    },
    /** @param {string} id @returns {Frame|null} */
    frame: (id) => frames.get(id) || null,
    /**
     * What a window shows, written after its name in the title bar.
     * @param {string} id
     * @param {string} text
     * @returns {void}
     */
    title(id, text) {
      const f = frames.get(id);
      if (f && f.sub) W.setText(f.sub, text);
    },
    /**
     * Puts every frame where the state says. Only what changed is written, so moving one window
     * touches one frame.
     * @param {WinState} win
     * @returns {string[]} the windows whose size changed or that were just shown (their panes must be told)
     */
    apply(win) {
      /** @type {string[]} */
      const resized = [];
      const A = win.area;
      let front = '';
      for (let i = win.order.length - 1; i >= 0 && !front; i--) {
        const w = win.wins[win.order[i]];
        if (w && w.shown && w.placed) front = w.id;
      }
      for (const [id, f] of frames) {
        const w = win.wins[id];
        const shown = !!w && w.shown && w.placed && A.w > 0;
        if (f.el.hidden === shown) {
          f.el.hidden = !shown;
          f.key = '';
        }
        if (!w || !shown) continue;
        const z = Z_BASE + Math.max(0, win.order.indexOf(id));
        const drag = !!win.drag && win.drag.id === id;
        const place = w.max ? [-deskLeft, 0, A.w + deskLeft, A.h] : [w.x, w.y, w.w, w.h];
        const sizeKey = place[2] + 'x' + place[3];
        const key = place[0] + ',' + place[1] + ',' + sizeKey + ',' + z + ',' + (w.max ? 'm' : '') + (id === front ? 'f' : '') + (drag ? 'd' : '');
        if (key === f.key) continue;
        const was = f.key.split(',')[2] || '';
        f.key = key;
        const st = f.el.style;
        st.left = place[0] + 'px';
        st.top = place[1] + 'px';
        st.width = place[2] + 'px';
        st.height = place[3] + 'px';
        st.zIndex = String(z);
        W.setClass(f.el, 'is-front', id === front);
        W.setClass(f.el, 'is-max', w.max);
        W.setClass(f.el, 'is-drag', drag);
        if (f.max) {
          f.max.icon(w.max ? 'restore' : 'max');
          f.max.hint(w.max ? 'win.restore' : 'win.max');
        }
        if (was !== sizeKey) resized.push(id);
      }
      // The snap guides.
      for (const axis of /** @type {('x'|'y')[]} */ (['x', 'y'])) {
        const want = win.guides[axis];
        const have = guides[axis];
        while (have.length < want.length) {
          const g = W.el('div', 'desk-guide desk-guide-' + axis);
          have.push(g);
          desk.append(g);
        }
        have.forEach((g, i) => {
          const on = i < want.length;
          g.hidden = !on;
          if (on) g.style[axis === 'x' ? 'left' : 'top'] = Math.round(want[i]) + 'px';
        });
      }
      return resized;
    },
  };

  // The desk's size comes from the layout: watch it rather than guess it. Watching a size is not
  // reading a device.
  const watcher = new ResizeObserver(() => { if (api.onResize) api.onResize(measure()); });
  watcher.observe(desk);

  return api;
}
