// The window manager: where every floating window of the workspace is, how big, whether it shows,
// and which lies in front. It is the one place that knows the rules (snapping, smallest sizes,
// staying on the desk, layouts, the instrument windows and their tray). It holds no DOM and reads
// no device: it changes a plain state object (uiState.win), view/windowArea.js draws that state,
// and appWindows.js calls it for the window actions that come from the input layer.
//
// ---- The interface ----
//
//   const wm = createWindowManager({ config, state, kindOf? })   config: data/layouts.json, state: ui.win,
//                                    kindOf(trackId): the kind of a track ('synth', 'sampler', 'drums'),
//                                    so an instrument window takes the smallest and preferred size of
//                                    the kind it shows (the instrument's "kinds" in data/layouts.json)
//   wm.register(def)                 a window by its line in config.windows (done for all of them at start)
//   wm.show(id) / wm.hide(id)        show puts it in front
//   wm.toggle(id)                    hidden -> shown and in front; shown but behind -> in front; in front -> hidden
//   wm.front(id)                     bring to the front
//   wm.place(id, {x, y, w, h})       put it somewhere (CSS px on the desk; kept on the desk, never under its smallest size)
//   wm.maximise(id, on?)             the whole workspace under the top bar, or back to its place
//   wm.list()                        every window, back to front: {id, title, x, y, w, h, shown, max, front}
//   wm.snapshot()                    the layout as it is now, as plain data (save)
//   wm.apply(snapshot)               a saved layout (load). wm.builtin(id) gives a built-in one for this size class
//   wm.setArea({w, h, rem, edge})    the desk changed size: every window keeps its share of the desk, and
//                                    is pulled back onto it (edge: px a frame's edges take, measured)
//   wm.shape(id)                     the shape a window keeps while it is resized, or null (see below)
//   wm.dragStart(id, kind, edge) / wm.dragBy(dx, dy, free) / wm.dragEnd(cancel)    a move or a resize in progress
//   wm.cascade() / wm.gather()       tile helpers
//   wm.inst.*                        the instrument windows (see below)
//
// ---- Instruments ----
//
// An instrument window shows one track's instrument. There are a few of them (config.maxInstruments
// window ids: 'instrument', 'instrument2', ...); normally one is open. Picking another track swaps
// the open, unpinned window over to that track: the old track shrinks to a bar in the tray and the
// window moves to where the picked track's window last was. A pinned window keeps its track, so the
// picked track opens in another window next to it. state.inst holds which window shows which track
// (slots), which tracks have a bar (bars) and where each track's window last was (rects).
// Each kind of instrument has its own smallest and preferred size (config "kinds" of the instrument
// window: a sampler and a drum kit need less room than a synth). A window that swaps over to a track
// of another kind, for which no place is remembered, takes that kind's preferred size where it is,
// and never stays under that kind's smallest size.
//
// ---- Windows that keep a shape ----
//
// A kind that is drawn as one picture at any size (a synth, a sampler: its "design" size in config
// "kinds", view/instrumentPanel.js draws it bigger or smaller as a whole) makes its window keep the
// panel's shape: (window width - edge) / (window height - edge) = design width / design height,
// where edge is the frame's own edge (state.area.edge, measured by view/windowArea.js). Resizing such
// a window by an edge or a corner follows that shape (shapeOf, resizeBy), and it opens at that shape.
// Snapping still works for the edge the pointer drags; the other edge follows the shape. Where a
// window is given a place by something else (maximised, a layout, the desk changing size) it may
// not have the shape: the panel is then centred in it (view/instrumentPanel.js).
//
// Nothing here is in the song and nothing is sent to friends: a layout is each player's own.

/**
 * A window's line in data/layouts.json.
 * @typedef {Object} WinDef
 * @property {string} id
 * @property {string} title
 * @property {string} [key]          the keys that show or hide it, as text for hints
 * @property {'instrument'|'effect'} [kind]   'effect' (item 116): a pool of windows, each showing one mixer
 *           slot's effect (config.maxEffectWindows of them; never part of a layout)
 * @property {number[]} min          smallest size [w, h] in rem
 * @property {number[]} [prefer]     the size [w, h] in rem it likes to open at when the desk has room
 * @property {Object<string, {min?: number[], prefer?: number[], design?: number[], floor?: number, minRootPx?: number, maxScale?: number}>} [kinds]
 *                                   an instrument window: its own min and prefer for the kind of
 *                                   instrument it shows (synth, sampler, drums); a kind left out uses
 *                                   min and prefer above. A kind that is drawn as one picture gives its
 *                                   design size (the panel at scale 1, in rem), floor, minRootPx and
 *                                   maxScale instead (view/instrumentPanel.js reads the same lines):
 *                                   its smallest size is design x the floor at this rem (never under
 *                                   minRootPx px for 1rem as drawn) plus the frame's edge, so it is
 *                                   never drawn under its floor; it opens at the design size (scale 1)
 *                                   when the desk has room; and it keeps the design's shape
 * @property {number[]} home         where it opens when no layout says: [x, y, w, h] as shares of the desk
 */

/**
 * @typedef {Object} Win
 * @property {string} id
 * @property {number} x      CSS px from the desk's left edge
 * @property {number} y
 * @property {number} w
 * @property {number} h
 * @property {boolean} shown
 * @property {boolean} max   takes the whole workspace (x, y, w, h keep the place it goes back to)
 * @property {boolean} placed   false until it has been given a place (its home is worked out when first shown)
 * @property {{x: number, y: number, w: number, h: number, W: number, H: number}|null} base
 *           the place it was last given (by the player or a layout), with the desk's size at that
 *           moment. When the desk changes size the window keeps its share of it, worked out from
 *           this, so a tidy layout stays tidy and nothing drifts when the desk goes back and forth
 */

/**
 * A layout as plain data: places as shares of the desk, so it fits a desk of another size.
 * @typedef {Object} Snapshot
 * @property {boolean} [browser]                       the browser column shows
 * @property {Object<string, {r: number[], shown: boolean, max: boolean}>} wins
 * @property {string[]} order                          back to front
 */

/**
 * @typedef {Object} WinState
 * @property {{w: number, h: number, rem: number, edge: number}} area   the desk, how many px 1rem is,
 *           and how many px a frame's edges take (left and right together; the same top and bottom)
 * @property {Object<string, Win>} wins
 * @property {string[]} order                 every window id, back to front
 * @property {{x: number[], y: number[]}} guides   the snap lines showing now (CSS px on the desk)
 * @property {{id: string, kind: 'move'|'resize', edge: string, start: {x: number, y: number, w: number, h: number}}|null} drag
 * @property {string} cls                     the size class of the browser window ('s', 'm', 'l', 'xl')
 * @property {string} layout                  the id of the layout applied last, '' once windows were moved
 * @property {Object<string, string>} fx     item 116: which effect (its id) each effect window shows ('' = none)
 * @property {{slots: Object<string, {trackId: string, pinned: boolean}>, bars: string[], known: string[],
 *             rects: Object<string, {x: number, y: number, w: number, h: number, max: boolean, b?: {x: number, y: number, w: number, h: number, W: number, H: number}|null}>}} inst
 *           slots: which instrument window shows which track; bars: the tracks with a bar in the tray;
 *           known: the tracks that were given a bar once (a new track gets one, a closed one does not
 *           get it back by itself); rects: where each track's window last was
 */

/** @returns {WinState} */
export function createWinState() {
  return {
    area: { w: 0, h: 0, rem: 14, edge: 2 },
    wins: {},
    order: [],
    guides: { x: [], y: [] },
    drag: null,
    cls: 'm',
    layout: '',
    inst: { slots: {}, bars: [], known: [], rects: {} },
    fx: {},
  };
}

/**
 * The size class of a browser window.
 * @param {{classes: {id: string, maxW?: number, maxH?: number}[]}} config
 * @param {{w: number, h: number}} room   the browser window's inner size (CSS px)
 * @returns {string}
 */
export function sizeClass(config, room) {
  for (const c of config.classes) {
    if (c.maxW === undefined) return c.id;
    if (room.w < c.maxW || (c.maxH !== undefined && room.h < c.maxH)) return c.id;
  }
  return config.classes[config.classes.length - 1].id;
}

/**
 * The window in front: the last one in the pile that shows.
 * @param {WinState} state
 * @returns {string} its id, or ''
 */
export function frontWindow(state) {
  for (let i = state.order.length - 1; i >= 0; i--) {
    const w = state.wins[state.order[i]];
    if (w && w.shown) return w.id;
  }
  return '';
}

/**
 * The instrument window that shows a track now.
 * @param {WinState} state
 * @param {string} trackId
 * @returns {string} its id, or ''
 */
export function instWindowOf(state, trackId) {
  if (!trackId) return '';
  for (const [id, slot] of Object.entries(state.inst.slots)) {
    const w = state.wins[id];
    if (w && w.shown && slot.trackId === trackId) return id;
  }
  return '';
}

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
function clamp(v, lo, hi) {
  return Math.min(Math.max(v, lo), Math.max(lo, hi));
}

/**
 * @param {{config: any, state: WinState, kindOf?: (trackId: string) => string}} deps
 */
export function createWindowManager(deps) {
  const { config, state } = deps;
  /** @type {Map<string, WinDef>} */
  const defs = new Map();
  /** The instrument window ids, the first one first. */
  /** @type {string[]} */
  const instIds = [];
  /** Item 116: the effect window ids, the first one first. */
  /** @type {string[]} */
  const fxIds = [];

  /** @returns {number} the gap between tiled windows, in px */
  function gapPx() {
    return Math.round((config.gap || 0) * state.area.rem);
  }

  /**
   * @param {string} id
   * @returns {{w: number, h: number}} the smallest the window may be, in px (never more than the desk)
   */
  function minPx(id) {
    const d = defs.get(id);
    const m = d ? sizesOf(id, d).min : { w: 16 * state.area.rem, h: 8 * state.area.rem };
    const A = state.area;
    const w = Math.round(m.w);
    const h = Math.round(m.h);
    return { w: A.w > 0 ? Math.min(w, A.w) : w, h: A.h > 0 ? Math.min(h, A.h) : h };
  }

  /** @returns {number} the px a frame's edges take, left and right together */
  function edgePx() {
    return state.area.edge >= 0 ? state.area.edge : 2;
  }

  /**
   * The kind line of the instrument an instrument window shows (config "kinds"), or null.
   * @param {string} id
   * @param {WinDef} d
   * @returns {{min?: number[], prefer?: number[], design?: number[], floor?: number, minRootPx?: number, maxScale?: number}|null}
   */
  function kindLine(id, d) {
    if (d.kind !== 'instrument' || !d.kinds || typeof deps.kindOf !== 'function') return null;
    const slot = state.inst.slots[id];
    const kind = slot && slot.trackId ? deps.kindOf(slot.trackId) : '';
    return (kind && d.kinds[kind]) || null;
  }

  /**
   * The smallest and preferred size of a window, in px: an instrument window's are those of the
   * kind of instrument it shows (config "kinds"), else its own.
   * @param {string} id
   * @param {WinDef} d
   * @returns {{min: {w: number, h: number}, prefer: {w: number, h: number}|null}}
   */
  function sizesOf(id, d) {
    const rem = state.area.rem > 0 ? state.area.rem : 14;
    /** @param {number[]|undefined} r @returns {{w: number, h: number}|null} */
    const px = (r) => (Array.isArray(r) ? { w: r[0] * rem, h: r[1] * rem } : null);
    const k = kindLine(id, d);
    if (k && Array.isArray(k.design) && typeof k.floor === 'number') {
      // Drawn as one picture: the floor rises in a small browser window, where 1rem is small
      // (view/instrumentPanel.js). It opens at the design size, unless the kind says otherwise.
      const floor = Math.min(1, Math.max(k.floor, (k.minRootPx || 0) / rem));
      const e = edgePx();
      return {
        min: { w: k.design[0] * floor * rem + e, h: k.design[1] * floor * rem + e },
        prefer: px(k.prefer) || { w: k.design[0] * rem + e, h: k.design[1] * rem + e },
      };
    }
    if (k && Array.isArray(k.min)) return { min: /** @type {{w: number, h: number}} */ (px(k.min)), prefer: px(k.prefer) || px(d.prefer) };
    return { min: /** @type {{w: number, h: number}} */ (px(d.min)), prefer: px(k && k.prefer) || px(d.prefer) };
  }

  /**
   * The shape a window keeps while it is resized: (w - pad) / (h - pad) = ratio. Only an
   * instrument window whose kind is drawn as one picture has one.
   * @param {string} id
   * @returns {{ratio: number, pad: number}|null}
   */
  function shapeOf(id) {
    const d = defs.get(id);
    const k = d ? kindLine(id, d) : null;
    if (!k || !Array.isArray(k.design) || !(k.design[0] > 0) || !(k.design[1] > 0)) return null;
    return { ratio: k.design[0] / k.design[1], pad: edgePx() };
  }

  /**
   * Makes a window the shape it keeps (if it keeps one), no larger than it is, its top left where
   * it is, and no smaller than its smallest size.
   * @param {Win} w
   * @returns {void}
   */
  function toShape(w) {
    const sh = shapeOf(w.id);
    if (!sh) return;
    const m = minPx(w.id);
    let iw = Math.max(1, w.w - sh.pad);
    let ih = Math.max(1, w.h - sh.pad);
    if (iw / ih > sh.ratio) iw = ih * sh.ratio; else ih = iw / sh.ratio;
    w.w = Math.round(Math.max(iw + sh.pad, m.w));
    w.h = Math.round(Math.max(ih + sh.pad, m.h));
  }

  /**
   * Whether a place has the shape its window keeps (within 1.5 %), so a desk resize keeps it so.
   * @param {string} id
   * @param {{w: number, h: number}} r
   * @returns {boolean}
   */
  function hadShape(id, r) {
    const sh = shapeOf(id);
    if (!sh) return false;
    const iw = r.w - sh.pad;
    const ih = r.h - sh.pad;
    return iw > 0 && ih > 0 && Math.abs(iw / ih / sh.ratio - 1) < 0.015;
  }

  /**
   * Keeps a window on the desk and no smaller than its smallest size.
   * @param {Win} w
   * @returns {void}
   */
  function fit(w) {
    const A = state.area;
    if (!(A.w > 0) || !(A.h > 0)) return;
    const m = minPx(w.id);
    w.w = Math.round(clamp(w.w, m.w, A.w));
    w.h = Math.round(clamp(w.h, m.h, A.h));
    w.x = Math.round(clamp(w.x, 0, A.w - w.w));
    w.y = Math.round(clamp(w.y, 0, A.h - w.h));
  }

  /**
   * Notes the place a window was just given, with the desk's size, as what it keeps its share from.
   * @param {Win} w
   * @returns {void}
   */
  function rebase(w) {
    const A = state.area;
    w.base = A.w > 0 && A.h > 0 ? { x: w.x, y: w.y, w: w.w, h: w.h, W: A.w, H: A.h } : null;
  }

  /**
   * A place given as shares of the desk, in px.
   * @param {number[]} r        [x, y, w, h], 0 to 1
   * @param {boolean} tiled     the place is a cell of a tiling: the gap is cut out of it
   * @returns {{x: number, y: number, w: number, h: number}}
   */
  function fromShares(r, tiled) {
    const A = state.area;
    const g = tiled ? gapPx() : 0;
    const W = A.w - g;
    const H = A.h - g;
    return {
      x: Math.round(g + r[0] * W), y: Math.round(g + r[1] * H),
      w: Math.round(r[2] * W - g), h: Math.round(r[3] * H - g),
    };
  }

  /**
   * The cells of a tiling, made to fit a low or narrow desk: where a cell is smaller than its
   * window's smallest size (the mixer in a low browser window), the line between it and its
   * neighbours moves, as far as those neighbours can give room without going under their own
   * smallest size. A line moves across the whole tiling (every cell that ends at it shrinks or
   * grows, every cell that starts at it moves along), so the cells still tile the desk. Without
   * this a window too small for its cell would be made bigger where it is, and lie over the next.
   * @param {Object<string, {r: number[], shown: boolean, max: boolean}>} wins   shares of the desk
   * @returns {Object<string, {r: number[], shown: boolean, max: boolean}>} a copy, settled
   */
  function settleCells(wins) {
    const A = state.area;
    const g = gapPx();
    /** @type {Object<string, {r: number[], shown: boolean, max: boolean}>} */
    const out = {};
    for (const [id, s] of Object.entries(wins)) {
      out[id] = Object.assign({}, s, { r: Array.isArray(s.r) ? s.r.slice() : s.r });
    }
    const ids = Object.keys(out).filter((id) => {
      const s = out[id];
      return s.shown && !s.max && Array.isArray(s.r) && s.r.length === 4 && defs.has(id);
    });
    const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 1e-4;
    for (const axis of [1, 0]) {
      // axis 1: heights (lines across, moved up or down); axis 0: widths (lines down, moved sideways).
      const span = (axis ? A.h : A.w) - g;
      if (!(span > 0)) continue;
      /** @param {string} id @returns {number} the smallest share the cell may have */
      const need = (id) => { const m = minPx(id); return ((axis ? m.h : m.w) + g) / span; };
      const at = axis;
      const len = axis + 2;
      for (const id of ids) {
        const r = out[id].r;
        let short = need(id) - r[len];
        if (short <= 1e-4) continue;
        // First the line before the cell, then the line after it.
        for (const side of ['before', 'after']) {
          if (short <= 1e-4) break;
          const line = side === 'before' ? r[at] : r[at] + r[len];
          if (line <= 1e-4 || line >= 1 - 1e-4) continue;
          // The cells that end at the line before it (or start at the line after it) give room.
          const givers = ids.filter((o) => (side === 'before' ? near(out[o].r[at] + out[o].r[len], line) : near(out[o].r[at], line)));
          const takers = ids.filter((o) => (side === 'before' ? near(out[o].r[at], line) : near(out[o].r[at] + out[o].r[len], line)));
          if (!givers.length) continue;
          const spare = Math.min(...givers.map((o) => out[o].r[len] - need(o)));
          const move = Math.min(short, spare);
          if (!(move > 1e-4)) continue;
          for (const o of givers) {
            if (side === 'before') out[o].r[len] -= move;
            else { out[o].r[at] += move; out[o].r[len] -= move; }
          }
          for (const o of takers) {
            if (side === 'before') { out[o].r[at] -= move; out[o].r[len] += move; }
            else out[o].r[len] += move;
          }
          short -= move;
        }
      }
    }
    return out;
  }

  /**
   * Where a window opens when nothing has placed it yet.
   * @param {string} id
   * @returns {{x: number, y: number, w: number, h: number}}
   */
  function homeOf(id) {
    const d = defs.get(id);
    const A = state.area;
    const r = fromShares(d ? d.home : [0.1, 0.1, 0.8, 0.8], false);
    const prefer = d ? sizesOf(id, d).prefer : null;
    if (d && prefer && A.w > 0) {
      // A window with a size it likes (a synth is drawn at scale 1 at it): that size when the desk
      // has room; a window that keeps a shape keeps it on a smaller desk.
      const g = gapPx();
      const one = /** @type {Win} */ ({ id, x: 0, y: 0, w: Math.min(Math.round(prefer.w), A.w - 2 * g), h: Math.min(Math.round(prefer.h), A.h - 2 * g) });
      toShape(one);
      const w = one.w;
      const h = one.h;
      return { x: Math.round((A.w - w) / 2), y: Math.max(g, Math.round((A.h - h) / 3)), w, h };
    }
    return r;
  }

  /**
   * @param {string} id
   * @returns {Win|null}
   */
  function win(id) {
    return state.wins[id] || null;
  }

  /** Gives a window its home the first time it is needed (the desk must be known). */
  /** @param {Win} w @returns {void} */
  function ensurePlaced(w) {
    if (w.placed || !(state.area.w > 0)) return;
    Object.assign(w, homeOf(w.id));
    w.placed = true;
    fit(w);
    rebase(w);
  }

  /** @returns {string} the window in front (the last shown one), or '' */
  function frontId() {
    return frontWindow(state);
  }

  /**
   * @param {string} id
   * @returns {boolean} true when the order changed
   */
  function toFront(id) {
    const i = state.order.indexOf(id);
    if (i < 0 || i === state.order.length - 1) return false;
    state.order.splice(i, 1);
    state.order.push(id);
    return true;
  }

  // ------------------------------------------------------------------ snapping

  /**
   * The lines a moving edge may snap to. Each is { at, guide }: where the edge lands, and where the
   * guide line is drawn (in the middle of the gap when the window comes to lie next to another).
   * @param {string} selfId
   * @param {'left'|'right'|'top'|'bottom'} edge
   * @returns {{at: number, guide: number}[]}
   */
  function snapLines(selfId, edge) {
    const A = state.area;
    const g = gapPx();
    /** @type {{at: number, guide: number}[]} */
    const out = [];
    if (edge === 'left') out.push({ at: g, guide: g });
    if (edge === 'right') out.push({ at: A.w - g, guide: A.w - g });
    if (edge === 'top') out.push({ at: g, guide: g });
    if (edge === 'bottom') out.push({ at: A.h - g, guide: A.h - g });
    for (const id of state.order) {
      const o = win(id);
      if (!o || id === selfId || !o.shown || o.max) continue;
      if (edge === 'left') out.push({ at: o.x, guide: o.x }, { at: o.x + o.w + g, guide: o.x + o.w + g / 2 });
      if (edge === 'right') out.push({ at: o.x + o.w, guide: o.x + o.w }, { at: o.x - g, guide: o.x - g / 2 });
      if (edge === 'top') out.push({ at: o.y, guide: o.y }, { at: o.y + o.h + g, guide: o.y + o.h + g / 2 });
      if (edge === 'bottom') out.push({ at: o.y + o.h, guide: o.y + o.h }, { at: o.y - g, guide: o.y - g / 2 });
    }
    return out;
  }

  /**
   * The nearest snap line to a value, if one is near enough.
   * @param {number} v
   * @param {{at: number, guide: number}[]} lines
   * @returns {{at: number, guide: number}|null}
   */
  function nearest(v, lines) {
    const reach = Math.max(2, Math.round((config.snap || 0.6) * state.area.rem));
    /** @type {{at: number, guide: number}|null} */
    let best = null;
    for (const l of lines) if (Math.abs(l.at - v) <= reach && (!best || Math.abs(l.at - v) < Math.abs(best.at - v))) best = l;
    return best;
  }

  /**
   * Moves the window being dragged to where the pointer has taken it.
   * @param {Win} w
   * @param {{x: number, y: number, w: number, h: number}} s   where it was when the drag began
   * @param {number} dx
   * @param {number} dy
   * @param {boolean} free    no snapping (Alt)
   * @returns {void}
   */
  function moveBy(w, s, dx, dy, free) {
    const A = state.area;
    let x = s.x + dx;
    let y = s.y + dy;
    /** @type {number[]} */
    const gx = [];
    /** @type {number[]} */
    const gy = [];
    if (!free) {
      const l = nearest(x, snapLines(w.id, 'left'));
      const r = nearest(x + w.w, snapLines(w.id, 'right'));
      const useL = l && (!r || Math.abs(l.at - x) <= Math.abs(r.at - (x + w.w)));
      if (useL && l) { x = l.at; gx.push(l.guide); } else if (r) { x = r.at - w.w; gx.push(r.guide); }
      const t = nearest(y, snapLines(w.id, 'top'));
      const b = nearest(y + w.h, snapLines(w.id, 'bottom'));
      const useT = t && (!b || Math.abs(t.at - y) <= Math.abs(b.at - (y + w.h)));
      if (useT && t) { y = t.at; gy.push(t.guide); } else if (b) { y = b.at - w.h; gy.push(b.guide); }
    }
    const nx = Math.round(clamp(x, 0, A.w - w.w));
    const ny = Math.round(clamp(y, 0, A.h - w.h));
    w.x = nx;
    w.y = ny;
    // A guide shows only while the window really sits on its line (the desk's edge may have stopped it).
    state.guides = { x: nx === Math.round(x) ? gx : [], y: ny === Math.round(y) ? gy : [] };
  }

  /**
   * Resizes the window being dragged by an edge or a corner.
   * @param {Win} w
   * @param {{x: number, y: number, w: number, h: number}} s
   * @param {string} edge   'n', 's', 'e', 'w' or a corner ('ne', 'sw', ...)
   * @param {number} dx
   * @param {number} dy
   * @param {boolean} free
   * @returns {void}
   */
  function resizeBy(w, s, edge, dx, dy, free) {
    const A = state.area;
    const m = minPx(w.id);
    let left = s.x;
    let right = s.x + s.w;
    let top = s.y;
    let bottom = s.y + s.h;
    /** @type {number[]} */
    const gx = [];
    /** @type {number[]} */
    const gy = [];
    if (edge.includes('w')) {
      let v = s.x + dx;
      const l = free ? null : nearest(v, snapLines(w.id, 'left'));
      if (l) v = l.at;
      left = clamp(v, 0, right - m.w);
      if (l && left === l.at) gx.push(l.guide);
    }
    if (edge.includes('e')) {
      let v = s.x + s.w + dx;
      const l = free ? null : nearest(v, snapLines(w.id, 'right'));
      if (l) v = l.at;
      right = Math.min(A.w, Math.max(v, left + m.w));
      if (l && right === l.at) gx.push(l.guide);
    }
    if (edge.includes('n')) {
      let v = s.y + dy;
      const l = free ? null : nearest(v, snapLines(w.id, 'top'));
      if (l) v = l.at;
      top = clamp(v, 0, bottom - m.h);
      if (l && top === l.at) gy.push(l.guide);
    }
    if (edge.includes('s')) {
      let v = s.y + s.h + dy;
      const l = free ? null : nearest(v, snapLines(w.id, 'bottom'));
      if (l) v = l.at;
      bottom = Math.min(A.h, Math.max(v, top + m.h));
      if (l && bottom === l.at) gy.push(l.guide);
    }
    const sh = shapeOf(w.id);
    if (sh) {
      shapedResize(w, s, edge, sh, { left, right, top, bottom }, gx, gy);
      return;
    }
    w.x = Math.round(left);
    w.y = Math.round(top);
    w.w = Math.round(right - left);
    w.h = Math.round(bottom - top);
    state.guides = { x: gx, y: gy };
  }

  /**
   * A resize of a window that keeps a shape. The edge the pointer drags (snapped as usual) says
   * how big the window wants to be; the other edge follows the shape. A side edge drives its own
   * direction; a corner takes whichever of its two edges asks for more, so the window grows
   * smoothly and the pointer stays on its edge or inside it. The opposite side or corner stays put.
   * Never under the smallest size, never off the desk.
   * @param {Win} w
   * @param {{x: number, y: number, w: number, h: number}} s   where it was when the drag began
   * @param {string} edge
   * @param {{ratio: number, pad: number}} sh
   * @param {{left: number, right: number, top: number, bottom: number}} want   the free resize (snapped, held)
   * @param {number[]} gx   the guides of the free resize
   * @param {number[]} gy
   * @returns {void}
   */
  function shapedResize(w, s, edge, sh, want, gx, gy) {
    const A = state.area;
    const m = minPx(w.id);
    const horiz = edge.includes('e') || edge.includes('w');
    const vert = edge.includes('n') || edge.includes('s');
    // The inside height each dragged edge asks for.
    const byW = (want.right - want.left - sh.pad) / sh.ratio;
    const byH = want.bottom - want.top - sh.pad;
    let ih = horiz && vert ? Math.max(byW, byH) : horiz ? byW : byH;
    // What stays put: the opposite side; a side edge keeps the top (or the left) where it is.
    const fromRight = edge.includes('w');
    const fromBottom = edge.includes('n');
    const right = s.x + s.w;
    const bottom = s.y + s.h;
    // Held between the smallest size and the room the desk has from what stays put.
    const roomW = fromRight ? right : A.w - s.x;
    const roomH = fromBottom ? bottom : A.h - s.y;
    const lo = Math.max(m.h - sh.pad, (m.w - sh.pad) / sh.ratio);
    const hi = Math.min(roomH - sh.pad, (roomW - sh.pad) / sh.ratio);
    ih = Math.max(Math.min(ih, hi), Math.min(lo, hi));
    const ow = Math.round(ih * sh.ratio + sh.pad);
    const oh = Math.round(ih + sh.pad);
    w.w = ow;
    w.h = oh;
    w.x = Math.round(fromRight ? right - ow : s.x);
    w.y = Math.round(fromBottom ? bottom - oh : s.y);
    // A guide shows only while the edge it caught really lies on its line (the shape may have
    // taken the edge past it).
    const xOn = edge.includes('e') ? Math.abs(want.right - (w.x + w.w)) < 1 : Math.abs(want.left - w.x) < 1;
    const yOn = edge.includes('s') ? Math.abs(want.bottom - (w.y + w.h)) < 1 : Math.abs(want.top - w.y) < 1;
    state.guides = { x: xOn ? gx : [], y: yOn ? gy : [] };
  }

  // ------------------------------------------------------------------ instruments

  /**
   * @param {string} trackId
   * @returns {string} the instrument window that shows this track now, or ''
   */
  function instWinOf(trackId) {
    return instWindowOf(state, trackId);
  }

  /**
   * Remembers where a track's instrument window is, for the next time it opens.
   * @param {string} winId
   * @returns {void}
   */
  function rememberInst(winId) {
    const w = win(winId);
    const s = state.inst.slots[winId];
    if (!w || !s || !s.trackId || !w.placed) return;
    const A = state.area;
    // b: the place with the desk's size at that moment, so a desk resize scales it from there
    // (no drift when the desk goes back and forth, and back exactly where it was).
    state.inst.rects[s.trackId] = { x: w.x, y: w.y, w: w.w, h: w.h, max: w.max,
      b: A.w > 0 && A.h > 0 ? { x: w.x, y: w.y, w: w.w, h: w.h, W: A.w, H: A.h } : null };
  }

  /**
   * @param {string} trackId
   * @param {boolean} on
   * @returns {void}
   */
  function setBar(trackId, on) {
    const i = state.inst.bars.indexOf(trackId);
    if (on && i < 0 && trackId) state.inst.bars.push(trackId);
    if (!on && i >= 0) state.inst.bars.splice(i, 1);
  }

  /**
   * Item 116: the effect windows. Each shows one mixer slot's effect, named by the effect's id (so
   * it follows the effect when it moves to another slot or strip). They are never part of a layout.
   */
  const fx = {
    /** @returns {string[]} */
    ids: () => fxIds.slice(),
    /** @param {string} id @returns {boolean} */
    isFx: (id) => fxIds.includes(id),
    /** @param {string} winId @returns {string} the effect it shows, or '' */
    fxOf: (winId) => (state.fx && state.fx[winId]) || '',
    /**
     * @param {string} fxId
     * @returns {string} the window showing that effect, or ''
     */
    winOf(fxId) {
      if (!fxId) return '';
      return fxIds.find((id) => fx.fxOf(id) === fxId && !!win(id) && /** @type {Win} */ (win(id)).shown) || '';
    },
    /**
     * Shows an effect in a window (its own if it has one, else a free one, else the one furthest
     * back) and brings it to the front.
     * @param {string} fxId
     * @returns {string} the window
     */
    open(fxId) {
      if (!state.fx) state.fx = {};
      let id = fx.winOf(fxId);
      if (!id) id = fxIds.find((x) => { const w = win(x); return !!w && !w.shown; }) || '';
      if (!id) {
        // Every one is open: the one furthest back shows it instead.
        let best = Infinity;
        for (const x of fxIds) { const k = state.order.indexOf(x); if (k >= 0 && k < best) { best = k; id = x; } }
      }
      if (!id) return '';
      state.fx[id] = fxId;
      wm.show(id);
      return id;
    },
    /** @param {string} winId @returns {void} */
    close(winId) {
      const w = win(winId);
      if (w) w.shown = false;
      if (state.fx) state.fx[winId] = '';
    },
    /**
     * Closes the windows whose effect is gone.
     * @param {(fxId: string) => boolean} keep
     * @returns {boolean} true when one closed
     */
    prune(keep) {
      let gone = false;
      for (const id of fxIds) {
        const w = win(id);
        const f = fx.fxOf(id);
        if (w && w.shown && (!f || !keep(f))) { fx.close(id); gone = true; }
      }
      return gone;
    },
  };

  const inst = {
    /** @returns {string[]} every instrument window id */
    ids: () => instIds.slice(),
    /** @param {string} id @returns {boolean} */
    isInst: (id) => instIds.includes(id),
    winOf: instWinOf,
    /**
     * @param {string} winId
     * @returns {string} the track an instrument window shows, or ''
     */
    trackOf(winId) {
      const s = state.inst.slots[winId];
      return s ? s.trackId : '';
    },
    /**
     * Opens a track's instrument: in front if it is open already; otherwise the open window that
     * is not pinned swaps over to it (its old track shrinks to a bar), or a closed window opens.
     * @param {string} trackId
     * @returns {boolean} false when every instrument window is open and pinned
     */
    open(trackId) {
      if (!trackId) return false;
      const there = instWinOf(trackId);
      if (there) { toFront(there); return true; }
      // The window to use: the open, unpinned one nearest the front; else the first closed one.
      let target = '';
      let swap = false;
      for (let i = state.order.length - 1; i >= 0 && !target; i--) {
        const id = state.order[i];
        const w = win(id);
        const s = state.inst.slots[id];
        if (instIds.includes(id) && w && w.shown && s && !s.pinned) { target = id; swap = true; }
      }
      if (!target) target = instIds.find((id) => { const w = win(id); return !!w && !w.shown; }) || '';
      const w = win(target);
      if (!w) return false;
      const slot = state.inst.slots[target] || (state.inst.slots[target] = { trackId: '', pinned: false });
      const kindBefore = slot.trackId && typeof deps.kindOf === 'function' ? deps.kindOf(slot.trackId) : '';
      if (swap) {
        rememberInst(target);
        setBar(slot.trackId, true);
      }
      slot.trackId = trackId;
      slot.pinned = false;
      setBar(trackId, false);
      const r = state.inst.rects[trackId];
      if (r) {
        Object.assign(w, { x: r.x, y: r.y, w: r.w, h: r.h, max: r.max, placed: true });
        // It had the panel's shape when it was left: it keeps it after the desk changed size.
        if (!r.max && r.b && hadShape(target, r.b)) toShape(w);
      }
      else if (!swap) {
        // The first time: where the instrument window was last, else its home.
        const first = win(instIds[0]);
        if (first && first.placed && target !== instIds[0]) {
          const step = Math.round(2 * state.area.rem);
          Object.assign(w, { x: first.x + step, y: first.y + step, w: first.w, h: first.h, max: false, placed: true });
        } else ensurePlaced(w);
      }
      // Another kind of instrument than the window showed, with no place of its own remembered: the
      // window takes that kind's preferred size where it is (a sampler window is smaller than a synth's).
      if (!r && w.placed && !w.max && kindBefore && typeof deps.kindOf === 'function' && deps.kindOf(trackId) !== kindBefore) {
        const d = defs.get(target);
        const prefer = d ? sizesOf(target, d).prefer : null;
        if (prefer && state.area.w > 0) {
          w.w = Math.round(Math.min(prefer.w, state.area.w));
          w.h = Math.round(Math.min(prefer.h, state.area.h));
        }
      }
      // With no place of its own remembered, a window that keeps a shape opens at it.
      if (!r && w.placed && !w.max) toShape(w);
      w.shown = true;
      fit(w);
      // Never exactly on top of another open instrument: a step in, so both title bars show.
      const step = Math.round(2.2 * state.area.rem);
      const g = gapPx();
      for (let n = 0; n < instIds.length; n++) {
        const clash = instIds.some((id) => { const o = win(id); return id !== target && !!o && o.shown && !o.max && Math.abs(o.x - w.x) < step / 2 && Math.abs(o.y - w.y) < step / 2; });
        if (!clash || w.max) break;
        const m = minPx(target);
        w.x += step;
        w.y += step;
        w.w = Math.max(m.w, Math.min(w.w, state.area.w - w.x - g));
        w.h = Math.max(m.h, Math.min(w.h, state.area.h - w.y - g));
        toShape(w);
        fit(w);
      }
      rebase(w);
      toFront(target);
      return true;
    },
    /**
     * Another track was picked: while an instrument window is open, the picked track's opens too.
     * @param {string} trackId
     * @returns {boolean} true when a window changed
     */
    picked(trackId) {
      if (!trackId || instWinOf(trackId)) return false;
      const wasOpen = instIds.filter((id) => { const w = win(id); return !!w && w.shown; });
      if (!wasOpen.length) return false;
      // It must not steal the front from the window the player is working in: a window that only
      // swapped its track stays where it was in the pile; a newly opened one goes right under the front.
      const front = frontId();
      const order = state.order.slice();
      const ok = inst.open(trackId);
      if (!ok) return false;
      if (wasOpen.includes(instWinOf(trackId))) state.order = order;
      else if (front && !instIds.includes(front)) toFront(front);
      return true;
    },
    /**
     * A layout showed the first instrument window: it shows this track (the track it showed
     * before gets a bar). Without a track it stays closed.
     * @param {string} trackId
     * @returns {void}
     */
    adopt(trackId) {
      const id = instIds[0];
      const w = win(id);
      const s = state.inst.slots[id];
      if (!w || !s || !w.shown) return;
      if (!trackId) { w.shown = false; return; }
      if (s.trackId && s.trackId !== trackId) setBar(s.trackId, true);
      s.trackId = trackId;
      setBar(trackId, false);
    },
    /**
     * Shrinks an instrument window to a bar in the tray.
     * @param {string} winId
     * @returns {void}
     */
    shrink(winId) {
      const w = win(winId);
      const s = state.inst.slots[winId];
      if (!w || !s || !w.shown) return;
      rememberInst(winId);
      setBar(s.trackId, true);
      w.shown = false;
      s.pinned = false;
    },
    /**
     * Closes an instrument window: no bar is left until it is opened again.
     * @param {string} winId
     * @returns {void}
     */
    close(winId) {
      const w = win(winId);
      const s = state.inst.slots[winId];
      if (!w || !s) return;
      rememberInst(winId);
      setBar(s.trackId, false);
      w.shown = false;
      s.pinned = false;
    },
    /**
     * Item 121: takes a track's bar out of the tray (its window stays closed).
     * @param {string} trackId
     * @returns {void}
     */
    dropBar(trackId) {
      setBar(trackId, false);
    },
    /**
     * Pins an instrument window (it keeps its track when another is picked), or lets it go.
     * @param {string} winId
     * @returns {void}
     */
    pin(winId) {
      const s = state.inst.slots[winId];
      if (s) s.pinned = !s.pinned;
    },
    /**
     * Gives every track that is new here a bar in the tray, unless it has a window (a song was
     * opened, a track was added). A track whose bar was closed does not get it back.
     * @param {string[]} trackIds
     * @returns {boolean} true when a bar was added
     */
    seed(trackIds) {
      let added = false;
      for (const id of trackIds) {
        if (state.inst.known.includes(id)) continue;
        state.inst.known.push(id);
        if (!instWinOf(id)) { setBar(id, true); added = true; }
      }
      return added;
    },
    /**
     * Forgets tracks that are gone: their bars, places and windows.
     * @param {(trackId: string) => boolean} exists
     * @returns {boolean} true when something changed
     */
    prune(exists) {
      let changed = false;
      for (const id of state.inst.bars.slice()) if (!exists(id)) { setBar(id, false); changed = true; }
      state.inst.known = state.inst.known.filter(exists);
      for (const id of Object.keys(state.inst.rects)) if (!exists(id)) delete state.inst.rects[id];
      for (const id of instIds) {
        const s = state.inst.slots[id];
        const w = win(id);
        if (s && s.trackId && !exists(s.trackId)) {
          if (w && w.shown) { w.shown = false; changed = true; }
          s.trackId = '';
          s.pinned = false;
        }
      }
      return changed;
    },
    /** Forgets every track (a whole new song). @returns {void} */
    reset() {
      state.inst.bars = [];
      state.inst.known = [];
      state.inst.rects = {};
      for (const id of instIds) {
        const s = state.inst.slots[id];
        if (s) { s.trackId = ''; s.pinned = false; }
        const w = win(id);
        if (w && id !== instIds[0]) w.shown = false;
      }
    },
  };

  // ------------------------------------------------------------------ the interface

  const wm = {
    config,
    state,
    inst,
    fx,
    /**
     * Makes a window known. Until a layout or a first showing places it, it is hidden.
     * @param {WinDef} def
     * @returns {void}
     */
    register(def) {
      defs.set(def.id, def);
      if (def.kind === 'instrument' && !instIds.includes(def.id)) instIds.push(def.id);
      if (def.kind === 'effect' && !fxIds.includes(def.id)) fxIds.push(def.id);
      if (!state.wins[def.id]) {
        state.wins[def.id] = { id: def.id, x: 0, y: 0, w: 0, h: 0, shown: false, max: false, placed: false, base: null };
        state.order.push(def.id);
      }
      if (def.kind === 'instrument' && !state.inst.slots[def.id]) state.inst.slots[def.id] = { trackId: '', pinned: false };
    },
    /** @param {string} id @returns {WinDef|null} */
    def: (id) => defs.get(id) || null,
    /** The shape a window keeps while it is resized ({ratio, pad}), or null. */
    shape: shapeOf,
    /** @param {string} id @returns {Win|null} */
    get: win,
    /** @param {string} id @returns {boolean} */
    isShown(id) { const w = win(id); return !!w && w.shown; },
    /** @returns {string} the window in front, or '' */
    frontId,
    /** @param {string} id @returns {boolean} */
    isFront: (id) => frontId() === id,
    /**
     * @param {string} id
     * @returns {void}
     */
    show(id) {
      const w = win(id);
      if (!w) return;
      ensurePlaced(w);
      w.shown = true;
      fit(w);
      toFront(id);
    },
    /** @param {string} id @returns {void} */
    hide(id) {
      const w = win(id);
      if (w) w.shown = false;
    },
    /**
     * Hidden: shown and in front. Shown but behind: in front. In front: hidden.
     * @param {string} id
     * @returns {'shown'|'front'|'hidden'} what happened
     */
    toggle(id) {
      const w = win(id);
      if (!w) return 'hidden';
      if (!w.shown) { wm.show(id); return 'shown'; }
      if (frontId() !== id) { toFront(id); return 'front'; }
      w.shown = false;
      return 'hidden';
    },
    /**
     * @param {string} id
     * @returns {boolean} true when the order changed
     */
    front(id) {
      const w = win(id);
      return !!w && w.shown && toFront(id);
    },
    /**
     * @param {string} id
     * @param {{x?: number, y?: number, w?: number, h?: number}} rect   CSS px on the desk
     * @returns {void}
     */
    place(id, rect) {
      const w = win(id);
      if (!w) return;
      ensurePlaced(w);
      for (const k of /** @type {('x'|'y'|'w'|'h')[]} */ (['x', 'y', 'w', 'h'])) {
        const v = rect[k];
        if (typeof v === 'number' && Number.isFinite(v)) w[k] = v;
      }
      w.placed = true;
      w.max = false;
      fit(w);
      rebase(w);
    },
    /**
     * @param {string} id
     * @param {boolean} [on]   left out: the other way round
     * @returns {void}
     */
    maximise(id, on) {
      const w = win(id);
      if (!w) return;
      w.max = on === undefined ? !w.max : !!on;
      if (w.shown) toFront(id);
    },
    /** @returns {{id: string, title: string, x: number, y: number, w: number, h: number, shown: boolean, max: boolean, front: boolean}[]} */
    list() {
      const f = frontId();
      return state.order.map((id) => {
        const w = /** @type {Win} */ (win(id));
        const d = defs.get(id);
        return { id, title: d ? d.title : id, x: w.x, y: w.y, w: w.w, h: w.h, shown: w.shown, max: w.max, front: id === f };
      });
    },
    /**
     * The desk changed size (the browser window, the browser column, the tray): every window is
     * pulled back onto it. The first time, windows that wait for a place get one.
     * @param {{w: number, h: number, rem: number, edge?: number}} area   edge: px a frame's edges take
     *                                   (left and right together), measured; 2 when not given
     * @returns {boolean} true when it changed
     */
    setArea(area) {
      const A = state.area;
      const w = Math.round(area.w);
      const h = Math.round(area.h);
      const edge = typeof area.edge === 'number' && area.edge >= 0 ? area.edge : 2;
      if (A.w === w && A.h === h && A.rem === area.rem && A.edge === edge) return false;
      state.area = { w, h, rem: area.rem > 0 ? area.rem : 14, edge };
      if (pending) { const p = pending; pending = null; wm.apply(p.snap, p.opts); }
      for (const id of state.order) {
        const x = win(id);
        if (!x) continue;
        if (x.shown) ensurePlaced(x);
        if (!x.placed) continue;
        // Its share of the desk, from the place it was last given.
        const b = x.base;
        if (b && b.W > 0 && b.H > 0 && (b.W !== w || b.H !== h)) {
          x.x = b.x * w / b.W;
          x.y = b.y * h / b.H;
          x.w = b.w * w / b.W;
          x.h = b.h * h / b.H;
        } else if (b) Object.assign(x, { x: b.x, y: b.y, w: b.w, h: b.h });
        // A window that had the panel's shape (an instrument drawn as one picture) keeps it:
        // scaling the width and the height by different amounts would leave bands beside the
        // panel. One a layout made fill a cell keeps filling it.
        if (b && hadShape(x.id, b)) toShape(x);
        fit(x);
        if (!b) rebase(x);
      }
      // Where each track's instrument window last was moves along (it has no base of its own).
      if (A.w > 0 && A.h > 0) {
        for (const r of Object.values(state.inst.rects)) {
          if (r.b && r.b.W > 0 && r.b.H > 0) {
            r.x = Math.round(r.b.x * w / r.b.W);
            r.y = Math.round(r.b.y * h / r.b.H);
            r.w = Math.round(r.b.w * w / r.b.W);
            r.h = Math.round(r.b.h * h / r.b.H);
            continue;
          }
          r.x = Math.round(r.x * w / A.w);
          r.y = Math.round(r.y * h / A.h);
          r.w = Math.round(r.w * w / A.w);
          r.h = Math.round(r.h * h / A.h);
        }
      }
      return true;
    },
    /** @param {string} id @param {'move'|'resize'} kind @param {string} [edge] @returns {void} */
    dragStart(id, kind, edge) {
      const w = win(id);
      if (!w || !w.shown || w.max) { state.drag = null; return; }
      toFront(id);
      state.drag = { id, kind, edge: edge || '', start: { x: w.x, y: w.y, w: w.w, h: w.h } };
    },
    /**
     * @param {number} dx   how far the pointer is from where the drag began (CSS px)
     * @param {number} dy
     * @param {boolean} free   no snapping
     * @returns {boolean} true when the size changed (a resize)
     */
    dragBy(dx, dy, free) {
      const d = state.drag;
      const w = d ? win(d.id) : null;
      if (!d || !w) return false;
      if (d.kind === 'move') { moveBy(w, d.start, dx, dy, free); return false; }
      resizeBy(w, d.start, d.edge, dx, dy, free);
      return true;
    },
    /**
     * @param {boolean} [cancel]   put the window back where it was
     * @returns {void}
     */
    dragEnd(cancel) {
      const d = state.drag;
      const w = d ? win(d.id) : null;
      if (d && w && cancel) Object.assign(w, d.start);
      if (d && w && !cancel) rebase(w);
      state.drag = null;
      state.guides = { x: [], y: [] };
    },
    /**
     * The layout as it is now, as plain data. Places are shares of the desk.
     * @param {boolean} [browser]   whether the browser column shows (kept with the layout)
     * @returns {Snapshot}
     */
    snapshot(browser) {
      const A = state.area;
      /** @type {Snapshot} */
      const snap = { wins: {}, order: state.order.slice() };
      if (typeof browser === 'boolean') snap.browser = browser;
      if (!(A.w > 0) || !(A.h > 0)) return snap;
      const share = (/** @type {number} */ v, /** @type {number} */ of) => Math.round((v / of) * 100000) / 100000;
      for (const id of state.order) {
        const w = win(id);
        if (!w || !w.placed) continue;
        // Extra instrument windows belong to the tracks of one song: not part of a layout.
        if (instIds.includes(id) && id !== instIds[0]) continue;
        // So do the effect windows (item 116).
        if (fxIds.includes(id)) continue;
        snap.wins[id] = { r: [share(w.x, A.w), share(w.y, A.h), share(w.w, A.w), share(w.h, A.h)], shown: w.shown, max: w.max };
      }
      return snap;
    },
    /**
     * Applies a layout. Windows it does not name are hidden and forget their place (they open at
     * their home the next time). The instrument window shows the
     * track picked now (appWindows.js sees to that); the extra instrument windows close.
     * @param {Snapshot} snap
     * @param {{tiled?: boolean}} [opts]   tiled: the places are cells of a tiling (built-in layouts)
     * @returns {void}
     */
    apply(snap, opts) {
      if (!snap || typeof snap !== 'object' || !snap.wins) return;
      if (!(state.area.w > 0)) { pending = { snap, opts }; return; }
      const tiled = !!(opts && opts.tiled);
      // A tiling's cells first make room for a window that would not fit its cell (a low desk).
      const cells = tiled ? settleCells(snap.wins) : snap.wins;
      // An instrument window the layout hides leaves its track a bar in the tray.
      const first = instIds[0];
      const firstWin = first ? win(first) : null;
      if (first && firstWin && firstWin.shown && !(snap.wins[first] && snap.wins[first].shown)) inst.shrink(first);
      for (const id of state.order.slice()) {
        const w = win(id);
        if (!w) continue;
        const s = cells[id];
        if (instIds.includes(id) && id !== instIds[0]) {
          if (w.shown) inst.shrink(id);
          continue;
        }
        // The effect windows close (item 116); they keep their place for the next one.
        if (fxIds.includes(id)) { fx.close(id); continue; }
        if (!s || !Array.isArray(s.r) || s.r.length !== 4 || !s.r.every((v) => typeof v === 'number' && Number.isFinite(v))) {
          // A window the layout does not name is hidden, and opens at its home the next time.
          w.shown = false;
          w.max = false;
          w.placed = false;
          w.base = null;
          continue;
        }
        Object.assign(w, fromShares(s.r, tiled));
        w.placed = true;
        w.shown = !!s.shown;
        w.max = !!s.max;
        fit(w);
        rebase(w);
      }
      state.inst.rects = {};
      if (Array.isArray(snap.order)) {
        const known = snap.order.filter((id) => state.order.includes(id));
        state.order = [...state.order.filter((id) => !known.includes(id)), ...known];
      }
      state.guides = { x: [], y: [] };
      state.drag = null;
    },
    /**
     * A built-in layout for the size class of now, as a snapshot (apply it with { tiled: true }).
     * @param {string} id
     * @returns {Snapshot|null}
     */
    builtin(id) {
      const l = (config.layouts || []).find((/** @type {any} */ x) => x.id === id);
      const c = l ? (l[state.cls] || l.m) : null;
      if (!c) return null;
      /** @type {Snapshot} */
      const snap = { browser: !!c.browser, wins: {}, order: [] };
      const max = Array.isArray(c.max) ? c.max : [];
      for (const [wid, r] of Object.entries(c.wins)) {
        snap.wins[wid] = { r: /** @type {number[]} */ (r), shown: true, max: max.includes(wid) };
        if (wid !== c.front) snap.order.push(wid);
      }
      if (c.front && snap.wins[c.front]) snap.order.push(c.front);
      return snap;
    },
    /** The shown windows one after another from the top left, each a step further in. @returns {void} */
    cascade() {
      const A = state.area;
      const c = config.cascade || { step: 2.4, w: 0.6, h: 0.66 };
      const step = Math.round(c.step * A.rem);
      const g = gapPx();
      let n = 0;
      for (const id of state.order) {
        const w = win(id);
        if (!w || !w.shown) continue;
        w.max = false;
        w.w = Math.round(A.w * c.w);
        w.h = Math.round(A.h * c.h);
        w.x = g + n * step;
        w.y = g + n * step;
        w.placed = true;
        fit(w);
        rebase(w);
        // Past the bottom right corner the stair starts again.
        if (w.x + w.w >= A.w - g || w.y + w.h >= A.h - g) n = 0; else n++;
      }
    },
    /** Every shown window back onto the desk and back to an ordinary window. @returns {void} */
    gather() {
      for (const id of state.order) {
        const w = win(id);
        if (!w || !w.shown) continue;
        w.max = false;
        ensurePlaced(w);
        fit(w);
        rebase(w);
      }
    },
  };

  /** A layout asked for before the desk's size is known: applied as soon as it is. */
  /** @type {{snap: Snapshot, opts: any}|null} */
  let pending = null;

  for (const d of config.windows || []) {
    wm.register(d);
    if (d.kind === 'instrument') {
      for (let n = 2; n <= (config.maxInstruments || 1); n++) wm.register(Object.assign({}, d, { id: d.id + n, key: '' }));
    }
    // Item 116: the effect windows, each opening a little lower and to the right of the one before.
    if (d.kind === 'effect') {
      const step = Array.isArray(config.effectWindowStep) ? config.effectWindowStep : [0.025, 0.035];
      for (let n = 2; n <= (config.maxEffectWindows || 1); n++) {
        const home = Array.isArray(d.home) ? [d.home[0] + step[0] * (n - 1), d.home[1] + step[1] * (n - 1), d.home[2], d.home[3]] : d.home;
        wm.register(Object.assign({}, d, { id: d.id + n, key: '', home }));
      }
    }
  }
  return wm;
}
