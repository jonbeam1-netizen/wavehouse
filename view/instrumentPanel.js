// The inside of an instrument window: one track's instrument, like a plugin window. It sits in a
// floating window (view/windowArea.js puts it in a frame as it is: its own bar is the window's title
// bar, marked data-win-move) and is moved, resized, maximised (its button, F, or a double-click on
// the bar), shrunk to a bar in the tray, pinned and closed like any window. Several can be made
// (view/workspace.js makes one per instrument window that is opened); each is told which window it
// is (setWin) and which track it shows (setTrack).
//
// From top to bottom:
//   bar     the track, the synth's page buttons, the preset bar, undo and redo, the mixer number
//           box (the mixer track it plays into: view/mixRoute.js; its menu sits outside the stage,
//           so it opens at the usual size), the synth's volume with the track's meter, pin /
//           shrink / maximise / close
//   main    a synth: the page that is picked and, under every page, the modulation band
//           (view/synth/synthPanel.js). A sampler: its one page (view/samplerPanel.js) or its
//           Effects page (the rack and the mixer line). Drums: the drum panel and the track's
//           effects, scrolling, with a line under them: its mixer track's slots come after these.
//   foot    glide, the piano strip (the workspace lends it its one keyboard while this window shows
//           the picked track and the Keyboard window is closed: never two keyboards), the scope
//   hint    one line that says what is under the pointer or being moved: its full name, its
//           value, what it does, and the routes on it. Long names are never cut here.
//
// A synth and a sampler are drawn as one picture, bigger or smaller with their window, like a
// plugin with a size setting (item 50: "everything should scale as one when resizing the window").
// Each has a design size (in rem, the inside of the window at which it is drawn at scale 1), a floor
// and a largest scale: the instrument window's "kinds" in data/layouts.json, the one place these
// numbers live (the window manager reads the same lines). Bar, page, foot and hint line sit in one
// box, the stage, which is ALWAYS laid out at the design size, so every proportion (the wave
// pictures, the blocks, the band, the foot) is the designed one at every size. The stage's CSS
// "zoom" is
//     scale = the smaller of (window width / design width) and (window height / design height),
//             never under the floor, never above the largest scale
// and the stage is centred in the window. The window keeps the panel's shape while it is resized
// (windows.js), so normally the stage fills it exactly; where it cannot have the shape (maximised,
// a layout that gives it the whole desk, the desk changing size) the window's own background
// (theme value synwin-surround) shows round the panel.
// Why zoom and not a transform: zoom is real layout, so text and lines stay sharp at any scale, and
// it does not move the menus that are fixed to the screen. The menus (the control menu, the block
// menu, the LFO shape list, the target list, the mixer number's menu, the sound picker) stay outside
// the stage, so they open at their usual size at the pointer (or under the box); the preset list and
// the menu of an effect are made inside the stage and are zoomed back to their usual size
// (view/synth/synth.css). Lists that drop out of a control (a choice, the effect types) are part of
// the panel and scale with it.
// What must hold at any scale, below 1 and above: a knob drag is counted in screen pixels (as fast as
// ever); a spot on a picture (envelope, LFO, a wave mark, piano strip) is turned into the picture's
// own pixels by its canvas (view/widgets/canvas.js, local); pictures are drawn at the size they have
// on the screen (the same file), so they stay sharp.
// A drum track's panel is not drawn as one picture: it reflows and scrolls, and fills its window
// (its rack of effects makes it as long as it needs, so it has no one size to design for).
//
// The last resort: should the window be smaller than the design times the floor (only when the desk
// itself has less room: a small browser window; the window manager never lets a window be dragged
// that small), the panel is drawn at the floor and is laid out at (the window's size / the floor)
// instead of the design size, and folds by that room, so nothing is cut. The classes it sets (they
// never fire in normal use, because the room is then the design size):
//   is-fold-osc    too narrow for three oscillators: they (and the two filters) become tabs
//   is-fold-band   too narrow or too low for the whole modulation band: it shrinks to its tabs
//                  (also on the synth's Effects page, at any size: that page has no band)
//   band-docks     folded only because it is narrow: a zone opened from the tabs takes a row of its
//                  own above them (the page makes room) instead of lying over the page
//   no-scope       the foot strip gives up the scope
//   is-short       too low for a page that does not scroll: the page scrolls, the foot goes away
//   is-roomy       tall: the modulation band takes a share of the extra height
// A drum track's panel uses no-scope and is-short in the same way, by the window's own size.
//
// The whole window is marked data-control-menu: a right click on any control in it (synth, drum
// panel, effects) opens the control menu (view/synth/controlMenu.js).

import * as W from './widgets/index.js';
import { createSynthPanel, SYNTH_PAGES } from './synth/synthPanel.js';
import { createControlMenus } from './synth/controlMenu.js';
import { paramInfo, sourceName } from './synth/paramInfo.js';
import { paramTitle } from './synth/layout.js';
import { createPresetBrowser } from './presetBrowser.js';
import { emptyState } from './placeholders.js';
import { createFxRack } from './fxRack.js';
import { createDrumPanel } from './drumPanel.js';
import { createSamplerPanel, SAMPLER_PAGES } from './samplerPanel.js';
import { createSoundPicker } from './soundPicker.js';
import { createMixBox, createRouteMenu, createMixNote } from './mixRoute.js';
import { playingPattern } from './patterns.js';
import { winButton } from './windowArea.js';
import { ACTION_WIN_CLOSE, ACTION_WIN_MAX, ACTION_WIN_SHRINK, ACTION_WIN_PIN, ACTION_UNDO, ACTION_REDO, ACTION_TAB_SELECT } from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * How a kind that is drawn as one picture scales.
 * @typedef {Object} Scale
 * @property {number} designW     the inside of the window (in rem) at which it is drawn at scale 1:
 * @property {number} designH     for the synth, the room at which every page (Sound with both faces
 *                                of the oscillators, Mix, Effects, Routes, Setup) and the modulation
 *                                band show everything uncut, also when every source has a route (a
 *                                count on every tab); for the sampler the same for its page. Measured,
 *                                not guessed: tools/shots.html has views of the window at this size
 * @property {number} floor       the smallest scale
 * @property {number} minRootPx   1rem is never drawn smaller than this many px (the smallest names
 *                                are 0.83rem): in a small browser window, where 1rem is already
 *                                small, the floor is higher
 * @property {number} maxScale    the largest scale (a very large window draws it no larger: the
 *                                window's background shows round it)
 */

/**
 * Used when data/layouts.json does not say (it always should): the numbers it has had.
 * @type {Object<string, Scale>}
 */
const SCALE_DEFAULTS = {
  synth: { designW: 102, designH: 49, floor: 0.75, minRootPx: 10.5, maxScale: 2 },
  sampler: { designW: 86, designH: 46, floor: 0.66, minRootPx: 10.5, maxScale: 2 },
};

/**
 * The scale of each kind drawn as one picture, from the instrument window's "kinds" in
 * data/layouts.json (design [w, h], floor, minRootPx, maxScale).
 * @param {any} layouts   data/layouts.json, or nothing
 * @returns {Object<string, Scale>}
 */
function scalesFrom(layouts) {
  /** @type {Object<string, Scale>} */
  const out = {};
  const inst = layouts && Array.isArray(layouts.windows) ? layouts.windows.find((/** @type {any} */ d) => d.kind === 'instrument') : null;
  const kinds = inst && inst.kinds ? inst.kinds : {};
  for (const kind of new Set([...Object.keys(SCALE_DEFAULTS), ...Object.keys(kinds)])) {
    const k = kinds[kind];
    const base = SCALE_DEFAULTS[kind];
    if (k && Array.isArray(k.design) && k.design[0] > 0 && k.design[1] > 0) {
      out[kind] = {
        designW: k.design[0], designH: k.design[1],
        floor: typeof k.floor === 'number' ? k.floor : 1,
        minRootPx: typeof k.minRootPx === 'number' ? k.minRootPx : 0,
        maxScale: typeof k.maxScale === 'number' ? k.maxScale : 1,
      };
    } else if (base && !(k && Array.isArray(k.min))) out[kind] = base;
  }
  return out;
}

/**
 * Below these sizes of the room the synth is laid out in (in rem) it folds: only in the last resort
 * (see the top of this file). The width folds are the design width: any narrower and names would
 * be squeezed.
 * @param {Scale} synth
 * @returns {{oscW: number, bandW: number, bandH: number, scopeW: number, shortH: number, roomyH: number}}
 */
function foldsFor(synth) {
  return { oscW: synth.designW, bandW: synth.designW, bandH: 46, scopeW: 70, shortH: 37, roomyH: 58 };
}

/** Slack for the folds (in rem), so a size that is the design size but for rounding does not fold. */
const FOLD_SLACK = 0.05;

/** Slack for the floor: a window at its smallest size, but for a pixel's rounding, is not below it. */
const FLOOR_SLACK = 0.004;

/** What the hint line says when nothing is under the pointer. */
const IDLE_HINT = 'Right click a control for its menu · Ctrl + click: start value · Shift + drag: fine · Alt + drag: route depth';
/** The same, in a sampler's window. */
const IDLE_HINT_SAMPLER = 'Drag the marks on the wave · Wheel on the wave: zoom · Right click a control for its menu · Ctrl + click: start value · Shift + drag: fine';

/**
 * A depth as text, e.g. "+35%".
 * @param {number} amount
 * @returns {string}
 */
function depthText(amount) {
  const p = Math.round(amount * 100);
  return amount === 0 ? 'off' : (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p) + '%';
}

/**
 * @param {{defs: Defs, lfoSyncBeats: number[], tuning?: any, layouts?: any}} ctx
 *        layouts: data/layouts.json (the design sizes, floors and largest scales of the kinds)
 */
export function createInstrumentPanel(ctx) {
  const defs = ctx.defs;
  const SCALES = scalesFrom(ctx.layouts);
  const FOLD = foldsFor(SCALES.synth || SCALE_DEFAULTS.synth);
  const root = W.el('div', 'inst-window');
  root.dataset.controlMenu = '1';
  root.dataset.noMenu = '1';
  /** The floating window this panel sits in, and the track it shows. */
  let winId = '';
  let trackId = '';

  // ---- the bar (the window's title bar: dragging it moves the window) ----
  const head = W.el('header', 'inst-head');
  head.dataset.winMove = '1';
  const ident = W.el('div', 'inst-id');
  const swatch = W.el('span', 'inst-swatch');
  const name = W.el('h2', 'inst-name');
  const kind = W.el('span', 'inst-kind');
  ident.append(swatch, name, kind);

  const pageBar = W.el('nav', 'inst-pages');
  pageBar.setAttribute('aria-label', 'Synth pages');
  /** @type {Map<string, HTMLButtonElement>} */
  const pageButtons = new Map();
  for (const p of SYNTH_PAGES) {
    const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'page-btn', p.label));
    btn.type = 'button';
    btn.dataset.action = ACTION_TAB_SELECT;
    btn.dataset.group = 'synthPage';
    btn.dataset.id = p.id;
    btn.dataset.hint = p.hint;
    btn.append(W.el('span', 'page-btn-mark'));
    pageButtons.set(p.id, btn);
    pageBar.append(btn);
  }

  // A sampler's two pages (the same uiState page: 'sound' or 'fx').
  const smpBar = W.el('nav', 'inst-pages smp-pages-bar');
  smpBar.setAttribute('aria-label', 'Sampler pages');
  /** @type {Map<string, HTMLButtonElement>} */
  const smpButtons = new Map();
  for (const p of SAMPLER_PAGES) {
    const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'page-btn', p.label));
    btn.type = 'button';
    btn.dataset.action = ACTION_TAB_SELECT;
    btn.dataset.group = 'synthPage';
    btn.dataset.id = p.id;
    btn.dataset.hint = p.hint;
    btn.append(W.el('span', 'page-btn-mark'));
    smpButtons.set(p.id, btn);
    smpBar.append(btn);
  }

  const presets = createPresetBrowser({ presets: defs.presets.synth });
  // The sampler's presets: the same bar with its own list (no kinds: there are few), no A / B or Random.
  const smpPresets = createPresetBrowser({ presets: defs.presets.sampler || [], kinds: false, extras: false });

  const undo = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn inst-undo', '↶'));
  const redo = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn inst-redo', '↷'));
  for (const [btn, action, say] of /** @type {[HTMLButtonElement, string, string][]} */ ([[undo, ACTION_UNDO, 'Undo your last change (Ctrl+Z)'], [redo, ACTION_REDO, 'Redo (Ctrl+Y)']])) {
    btn.type = 'button';
    btn.dataset.action = action;
    btn.title = say;
    btn.dataset.hint = say;
    btn.setAttribute('aria-label', say);
  }
  const history = W.el('div', 'inst-history');
  history.append(undo, redo);

  const synth = createSynthPanel(ctx);
  const levelBox = W.el('div', 'inst-level');
  const meter = W.createMeter({ channels: 2, orient: 'h' });
  const meterSay = 'The level of this instrument, after its own effects, volume and pan (before its mixer track).';
  meter.el.title = meterSay;
  meter.el.dataset.hint = meterSay;
  // The mixer track it plays into (the same number as on its line in the sequencer).
  const mixBox = createMixBox({ mixers: defs.limits.mixerTracks, from: '' });
  mixBox.el.classList.add('inst-mixbox');
  const mixCaption = W.el('span', 'inst-mix-caption', 'Mixer');
  mixCaption.setAttribute('aria-hidden', 'true');
  const mixWrap = W.el('span', 'inst-mix');
  mixWrap.append(mixCaption, mixBox.el);
  levelBox.append(mixWrap, synth.level, meter.el);

  // The window's own buttons. Each names its window (setWin).
  const pin = winButton('pin', ACTION_WIN_PIN, '');
  const shrink = winButton('shrink', ACTION_WIN_SHRINK, 'Shrink to a bar in the tray at the bottom (Alt+6). Press the bar to open it again.');
  const max = winButton('max', ACTION_WIN_MAX, '');
  const close = winButton('close', ACTION_WIN_CLOSE, 'Close this instrument. Open it again from its track or the top bar.');
  const winTools = W.el('div', 'inst-win-tools win-btns');
  winTools.append(pin.el, shrink.el, max.el, close.el);
  head.append(ident, pageBar, smpBar, presets.el, smpPresets.el, history, levelBox, winTools);

  // ---- the main part ----
  const main = W.el('div', 'inst-main');
  const drums = createDrumPanel({ defs });
  // A sampler: its own window, built like the synth's (view/samplerPanel.js).
  const sampler = createSamplerPanel(ctx);
  // The track's effects: the same rack as in the Mixer. A synth shows it on its Effects page,
  // a drum track under the drum panel.
  const rack = createFxRack({ defs });
  const fx = W.createPanel({ title: '', className: 'sec sec-fx' });
  fx.head.hidden = true;
  // A drum kit's rack sits here (a synth's on its Effects page), and under it the line that says
  // its mixer track's slots come after these.
  const rackHome = W.el('div', 'fx-home');
  const mixNote = createMixNote();
  fx.body.append(rackHome, mixNote.el);
  const none = emptyState('No track selected', 'Add a synth or a drum track on the left, or pick one.');
  const scroll = W.el('div', 'inst-scroll');
  const inner = W.el('div', 'instrument');
  inner.append(drums.el, fx.el, none);
  scroll.append(inner);
  main.append(synth.el, sampler.el, scroll);

  // ---- the foot ----
  const foot = W.el('footer', 'inst-foot');
  const pianoSlot = W.el('div', 'foot-piano');
  const scopeView = W.createScope();
  const scopeSay = 'The wave this track is making right now.';
  scopeView.el.title = scopeSay;
  scopeView.el.dataset.hint = scopeSay;
  const scopeBox = W.el('div', 'foot-scope');
  scopeBox.append(scopeView.el);
  foot.append(synth.glide, pianoSlot, scopeBox);

  // ---- the hint line ----
  const hint = W.el('div', 'inst-hint');
  hint.setAttribute('role', 'status');
  const hintName = W.el('span', 'hint-name');
  const hintValue = W.el('span', 'hint-value');
  const hintText = W.el('span', 'hint-text');
  hint.append(hintName, hintValue, hintText);

  // The stage: everything that scales with the window. The menus stay outside it.
  const stage = W.el('div', 'inst-stage');
  stage.append(head, main, foot, hint);

  const menus = createControlMenus({ defs });
  // The mixer number's menu: outside the stage, at the usual size.
  const routeMenu = createRouteMenu();
  // The sound picker (a sampler's sound, a kit pad's): outside the stage too.
  const soundPicker = createSoundPicker({ defs });
  root.append(stage, synth.floats, menus.el, routeMenu.el, soundPicker.el);

  /** @type {string} the kind shown now, so a switch can hide the other panels */
  let shown = '-';
  /** What the window's own size folds (set by the watcher below). */
  const fold = { osc: false, band: false, scope: false, short: false, tall: false, roomy: false };
  let page = 'sound';

  /** @returns {void} */
  function applyFold() {
    W.setClass(root, 'is-fold-osc', fold.osc);
    W.setClass(root, 'is-fold-band', fold.band || (shown === 'synth' && page === 'fx'));
    W.setClass(root, 'band-docks', fold.tall);
    W.setClass(root, 'is-roomy', fold.roomy);
    W.setClass(root, 'no-scope', fold.scope);
    W.setClass(root, 'is-short', fold.short);
    synth.setFold(fold.band || page === 'fx');
  }

  /** The scale the stage is drawn at now (1 = not scaled). */
  let scale = 1;
  /** The size the stage is laid out at now (in rem; '' = it fills the window: drums, the last resort). */
  let fixedKey = '';

  /**
   * Works out the scale and the folds from the window's own size, and applies what changed.
   * Cheap when nothing changed, so it may be called on every step of a resize.
   * @returns {void}
   */
  function fit() {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const pw = root.clientWidth;
    const ph = root.clientHeight;
    if (!pw || !ph) return;
    // A synth and a sampler are one picture: laid out at the design size and drawn at the share of
    // it the window has room for, held between the floor and the largest scale. Rounded down, so
    // the stage is never a fraction of a pixel larger than the window.
    let next = 1;
    let fixed = false;
    const sc = SCALES[shown];
    if (sc) {
      const floor = Math.min(1, Math.max(sc.floor, sc.minRootPx / rem));
      const room = Math.floor(Math.min(pw / (sc.designW * rem), ph / (sc.designH * rem)) * 10000) / 10000;
      // Below the floor (the desk itself is too small): the last resort, at the floor. A window at
      // its smallest size is at the floor but for rounding (FLOOR_SLACK): that is still the picture.
      fixed = room >= floor - FLOOR_SLACK;
      next = fixed ? Math.min(room, Math.max(1, sc.maxScale)) : floor;
    }
    const key = fixed && sc ? sc.designW + 'x' + sc.designH : '';
    if (key !== fixedKey) {
      fixedKey = key;
      if (sc && fixed) {
        root.style.setProperty('--inst-design-w', sc.designW + 'rem');
        root.style.setProperty('--inst-design-h', sc.designH + 'rem');
      } else {
        root.style.removeProperty('--inst-design-w');
        root.style.removeProperty('--inst-design-h');
      }
      W.setClass(root, 'is-fixed', fixed);
    }
    if (next !== scale) {
      scale = next;
      if (scale === 1) root.style.removeProperty('--inst-zoom');
      else root.style.setProperty('--inst-zoom', String(scale));
      W.setClass(root, 'is-scaled', scale !== 1);
    }
    // The folds go by the room the panel is laid out in: the design size (so none fires), or in the
    // last resort and for a drum kit the window's size at this scale.
    const w = (fixed && sc ? sc.designW : pw / scale / rem) + FOLD_SLACK;
    const h = (fixed && sc ? sc.designH : ph / scale / rem) + FOLD_SLACK;
    // The synth's folds belong to the synth's page; a sampler only gives up the scope in a narrow
    // window and scrolls its page in a low one (below the floor of its scale).
    const f = shown !== 'sampler'
      ? { osc: w < FOLD.oscW, band: w < FOLD.bandW || h < FOLD.bandH, scope: w < FOLD.scopeW || h < FOLD.bandH, short: h < FOLD.shortH, tall: h >= FOLD.bandH, roomy: h >= FOLD.roomyH }
      : { osc: false, band: false, scope: w < FOLD.scopeW, short: h < (SCALES.sampler || SCALE_DEFAULTS.sampler).designH - 2, tall: false, roomy: false };
    if (f.osc === fold.osc && f.band === fold.band && f.scope === fold.scope && f.short === fold.short && f.tall === fold.tall && f.roomy === fold.roomy) return;
    Object.assign(fold, f);
    applyFold();
  }

  // The window scales and folds by its own size, and by the size of 1rem (which follows the
  // browser window). Watching a size is not reading a device.
  const watcher = new ResizeObserver(fit);
  watcher.observe(root);
  watcher.observe(document.documentElement);

  /**
   * @param {Song} song
   * @param {UiState} ui
   * @returns {Track|null}
   */
  function selected(song, ui) {
    return song.tracks[trackId] || null;
  }

  /**
   * The routes on a synth param, as text: "LFO 1 +25%, Env 2 −40%".
   * @param {Track} t
   * @param {string} param
   * @returns {string}
   */
  function routesOn(t, param) {
    return t.mods.filter((m) => m.target === param).map((m) => sourceName(defs, m.source) + ' ' + depthText(m.amount)).join(', ');
  }

  /**
   * The hint line: the control being moved, else what the pointer is over.
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function drawHint(song, ui) {
    const su = ui.synthUi;
    const h = su ? su.hover : null;
    let n = '';
    let v = '';
    const idle = shown === 'sampler' ? IDLE_HINT_SAMPLER : IDLE_HINT;
    let text = idle;
    const active = ui.activeKey ? ui.activeKey.split('|') : null;
    // A mark of the sampler's wave under the pointer counts as its control.
    const wh = ui.waveHover && ui.waveHover.trackId === trackId ? ui.waveHover : null;
    const target = active && active.length === 2 ? { scope: active[0], param: active[1] } : wh ? { scope: wh.trackId, param: wh.param } : h ? h.target : null;
    const info = target ? paramInfo(song, defs, target.scope, target.param) : null;
    if (info) {
      n = info.name;
      v = info.kind === 'mod' ? depthText(info.value) : W.formatValue(info.value, info.def);
      const parts = [];
      if (info.kind === 'synth' && info.track) {
        const r = routesOn(info.track, info.def.id);
        if (r) parts.push('Moved by ' + r);
      }
      if (info.def.hint) parts.push(info.def.hint);
      text = parts.join(' · ');
    } else if (h && h.source) {
      const t = selected(song, ui);
      n = sourceName(defs, h.source);
      const moved = t && t.kind === 'synth' ? t.mods.filter((m) => m.source === h.source) : [];
      text = moved.length
        ? 'Moves ' + moved.map((m) => { const d = defs.synth.byId[m.target]; return (d ? paramTitle(d) : m.target) + ' ' + depthText(m.amount); }).join(', ')
        : 'Moves nothing yet. Drag this handle onto a knob.';
    } else if (h && h.hint) {
      text = h.hint;
    }
    W.setText(hintName, n);
    W.setText(hintValue, v);
    W.setText(hintText, text);
    W.setClass(hint, 'is-idle', !n && text === idle);
  }

  /**
   * The bar only (name, colour, pages, preset bar, undo, the window buttons), the hint line and
   * the menus.
   * @param {Song} song
   * @param {Track|null} t
   * @param {UiState} ui
   * @returns {void}
   */
  function header(song, t, ui) {
    const su = ui.synthUi;
    const w = ui.win.wins[winId];
    const slot = ui.win.inst.slots[winId];
    const full = !!w && w.max;
    const pinned = !!slot && slot.pinned;
    max.icon(full ? 'restore' : 'max');
    max.hint(full ? 'Back to a window (F, or double-click the bar)' : 'The whole workspace (F, or double-click the bar)');
    W.setClass(max.el, 'is-on', full);
    pin.hint(pinned ? 'Pinned: this window stays open when you pick another track. Press to let it go.' : 'Pin: keep this window open when you pick another track, to compare two sounds side by side.');
    W.setClass(pin.el, 'is-on', pinned);
    pin.el.setAttribute('aria-pressed', pinned ? 'true' : 'false');
    root.setAttribute('aria-label', t ? 'Instrument: ' + t.name : 'Instrument');
    W.setText(name, t ? t.name : 'Instrument');
    W.setText(kind, t ? (t.kind === 'synth' ? 'Synth' : t.kind === 'sampler' ? 'Sampler' : 'Drums') : '');
    root.style.setProperty('--track-color', t ? 'var(--track-' + t.color + ')' : 'var(--line-3)');
    const isSynth = !!t && t.kind === 'synth';
    const isSampler = !!t && t.kind === 'sampler';
    presets.el.hidden = !isSynth;
    smpPresets.el.hidden = !isSampler;
    pageBar.hidden = !isSynth;
    smpBar.hidden = !isSampler;
    synth.level.hidden = !isSynth;
    levelBox.hidden = !t;
    if (t && isSynth) presets.update(ui, t.id);
    if (t && isSampler) smpPresets.update(ui, t.id);
    const now = (su && su.page) || 'sound';
    for (const [id, btn] of pageButtons) {
      const on = id === now;
      W.setClass(btn, 'is-selected', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    // A sampler has two pages: its Effects page, and the Sample page for any other.
    for (const [id, btn] of smpButtons) {
      const on = id === (now === 'fx' ? 'fx' : 'sound');
      W.setClass(btn, 'is-selected', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    const smpFx = smpButtons.get('fx');
    if (smpFx) smpFx.dataset.count = isSampler && t && t.effects.length ? String(t.effects.length) : '';
    // The Routes button says how many routes there are, so the page does not have to be opened to know.
    const routes = pageButtons.get('routes');
    if (routes) routes.dataset.count = isSynth && t && t.mods.length ? String(t.mods.length) : '';
    const fxBtn = pageButtons.get('fx');
    if (fxBtn) fxBtn.dataset.count = t && t.effects.length ? String(t.effects.length) : '';
    undo.disabled = !(su && su.canUndo);
    redo.disabled = !(su && su.canRedo);
    if (now !== page) { page = now; applyFold(); }
    if (t) mixBox.update(song, ui, t.id);
    if (t) synth.level.title = 'The synth’s own volume. Its mixer track’s fader comes after it.';
    drawHint(song, ui);
    menus.update(song, ui, root);
    const rm = ui.routeMenu;
    routeMenu.update(song, ui, winId, rm && t && rm.trackId === t.id && rm.from === winId ? mixBox.el.getBoundingClientRect() : null);
    // The sound picker opens under the box it was asked from, in the window that shows its track.
    const sm = ui.soundMenu;
    const anchor = sm && t && sm.trackId === t.id
      ? root.querySelector(sm.pad >= 0 ? '.drum-panel [data-sound-anchor]' : '.sampler-panel [data-sound-anchor]') : null;
    soundPicker.update(song, ui, anchor ? anchor.getBoundingClientRect() : null);
  }

  return {
    el: root,
    surfaces: [...synth.surfaces, ...sampler.surfaces],
    /** Where the workspace puts its piano strip while this window shows the picked track. */
    pianoSlot,
    /**
     * Which floating window this panel sits in (its buttons name it).
     * @param {string} id
     * @returns {void}
     */
    setWin(id) {
      winId = id;
      for (const b of [pin, shrink, max, close]) b.el.dataset.id = id;
      mixBox.setFrom(id);
    },
    /**
     * Which track it shows.
     * @param {string} id
     * @returns {void}
     */
    setTrack(id) { trackId = id; },
    /** @returns {string} */
    track: () => trackId,
    /**
     * Everything (a new track selected, a patch loaded, an undo of many things).
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    update(song, ui) {
      const t = selected(song, ui);
      const k = t ? t.kind : '';
      if (k !== shown) {
        shown = k;
        synth.el.hidden = k !== 'synth';
        sampler.el.hidden = k !== 'sampler';
        scroll.hidden = k === 'synth' || k === 'sampler';
        drums.el.hidden = k !== 'drums';
        fx.el.hidden = k !== 'drums' && k !== 'sampler';
        none.hidden = !!t;
        synth.glide.hidden = k !== 'synth';
        scopeBox.hidden = !t;
        // The one rack moves to where this kind of track shows its effects: a synth's Effects page,
        // a sampler's Effects page (with the mixer line), a drum kit's panel.
        (k === 'synth' ? synth.fxSlot : rackHome).append(rack.el);
        if (k === 'sampler') sampler.fxSlot.append(fx.el);
        else if (fx.el.parentElement !== inner) inner.insertBefore(fx.el, none);
        root.dataset.kind = k;
        // A synth and a sampler are drawn as one picture at their design size, a drum panel fills the window.
        fit();
        applyFold();
      }
      if (t) rack.update(song, ui, t.id);
      if (t && (t.kind === 'drums' || t.kind === 'sampler')) mixNote.update(song, t.id);
      if (t && t.kind === 'synth') synth.show(song, t, ui);
      if (t && t.kind === 'drums') drums.update(t, ui, song);
      if (t && t.kind === 'sampler') sampler.update(song, t, ui);
      header(song, t, ui);
    },
    /** @param {Song} song @param {UiState} ui */
    header(song, ui) { header(song, selected(song, ui), ui); },
    /** @param {Song} song @param {UiState} ui */
    fx(song, ui) {
      const t = selected(song, ui);
      if (!t) return;
      rack.update(song, ui, t.id);
      if (t.kind === 'drums' || t.kind === 'sampler') mixNote.update(song, t.id);
      if (t.kind === 'synth') synth.fx(song, ui, t.id);
      header(song, t, ui);
    },
    /** @param {Song} song @param {UiState} ui @param {string} id */
    param(song, ui, id) {
      const t = selected(song, ui);
      if (t && t.kind === 'synth') synth.param(t, ui, id);
      if (t && t.kind === 'drums') drums.update(t, ui, song);
      if (t && t.kind === 'sampler') sampler.param(t, ui, id);
    },
    /** @param {Song} song @param {UiState} ui */
    mods(song, ui) {
      const t = selected(song, ui);
      if (t && t.kind === 'synth') synth.mods(t, ui);
      header(song, t, ui);
    },
    /** @param {Song} song @param {UiState} ui */
    lfos(song, ui) {
      const t = selected(song, ui);
      if (t && t.kind === 'synth') synth.lfos(t, ui);
      if (t && t.kind === 'sampler') sampler.lfos(t, ui);
    },
    /**
     * The wavetables, or a sampler's sound (its samples came, its zoom changed, a mark is under
     * the pointer), and the sound picker's small pictures.
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    tables(song, ui) {
      const t = selected(song, ui);
      if (t && t.kind === 'synth') synth.tables(t, ui);
      if (t && t.kind === 'sampler') sampler.wave(t, ui);
      if (ui.soundMenu) header(song, t, ui);
    },
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @param {number[]} sources
     * @param {number} now
     * @param {import('../engine/messages.js').Meter|null} meterMsg
     * @param {boolean} [watched]   false: the sound thread reports another track's sources and wave
     *                              (it watches the picked track), so this window shows its level only
     * @returns {void}
     */
    live(song, ui, sources, now, meterMsg, watched) {
      const t = selected(song, ui);
      const m = /** @type {any} */ (meterMsg);
      const mine = watched !== false;
      if (t && t.kind === 'synth') synth.live(t, ui, mine ? sources : [], now, song.bpm, m);
      if (t && t.kind === 'drums') drums.live(t, ui, now, playingPattern(song, meterMsg, t.id));
      if (t && t.kind === 'sampler') sampler.live(m, mine);
      if (t && m) {
        // The rack's own meters (a compressor's gain reduction), the track's level, the scope.
        rack.meter(m, now);
        meter.update({ peaks: [m.tracksL ? m.tracksL[t.id] || 0 : 0, m.tracksR ? m.tracksR[t.id] || 0 : 0], now });
        if (!fold.scope && !fold.short) scopeView.update({ samples: mine ? m.scope || null : null });
      }
    },
  };
}
