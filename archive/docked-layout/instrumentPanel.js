// The instrument window: it opens for the selected track like a plugin window. It can lie over the
// docked panes, be docked under them as one more pane, or take the whole workspace (the "Full"
// button, or F), and is easy to close and reopen (its bar, the top bar, or the track's row).
//
// From top to bottom:
//   bar     the track, the synth's page buttons, the preset bar, undo and redo, the synth's volume
//           with the track's meter, full size / dock / close
//   main    a synth: the page that is picked and, under every page, the modulation band
//           (view/synth/synthPanel.js). Drums: the drum panel and the track's effects, scrolling.
//   foot    glide, the piano strip (the workspace lends it its own while this window lies over
//           the panes, so there is never a second keyboard), the scope
//   hint    one line that says what is under the pointer or being moved: its full name, its
//           value, what it does, and the routes on it. Long names are never cut here.
//
// The window folds itself by its own size (not the screen's), because it can be small in a large
// screen: docked, or beside the browser and the track list. The classes it sets:
//   is-fold-osc    too narrow for three oscillators: they (and the two filters) become tabs
//   is-fold-band   too narrow or too low for the whole modulation band: it shrinks to its tabs
//   band-docks     folded only because it is narrow: a zone opened from the tabs takes a row of its
//                  own above them (the page makes room) instead of lying over the page
//   no-scope       the foot strip gives up the scope
//   is-short       too low for a page that does not scroll: the page scrolls, the foot goes away
//   is-roomy       tall: the modulation band takes a share of the extra height
// The sizes are in rem, so they follow the text size, and the text is never shrunk to fit.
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
import { playingPattern } from './patterns.js';
import { ACTION_PANE_TOGGLE, ACTION_INSTRUMENT_DOCK, ACTION_SYNTH_MAX, ACTION_UNDO, ACTION_REDO, ACTION_TAB_SELECT } from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** Below these sizes of the window itself (in rem) it folds. */
const FOLD = { oscW: 82, bandW: 82, bandH: 46, scopeW: 70, shortH: 37, roomyH: 58 };

/** What the hint line says when nothing is under the pointer. */
const IDLE_HINT = 'Right click a control for its menu · Ctrl + click: start value · Shift + drag: fine · Alt + drag: route depth';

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
 * @param {{defs: Defs, lfoSyncBeats: number[], tuning?: any}} ctx
 */
export function createInstrumentPanel(ctx) {
  const defs = ctx.defs;
  const root = W.el('section', 'inst-window');
  root.dataset.pane = 'instrument';
  root.dataset.controlMenu = '1';
  root.dataset.noMenu = '1';
  root.setAttribute('aria-label', 'Instrument');
  // Used when docked under the panes: shares the height with the pane above.
  const splitter = W.el('div', 'pane-splitter');
  splitter.dataset.splitter = 'v';

  // ---- the bar ----
  const head = W.el('header', 'inst-head');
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

  const presets = createPresetBrowser({ presets: defs.presets.synth });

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
  const meterSay = 'The level of this track, after its effects and its fader.';
  meter.el.title = meterSay;
  meter.el.dataset.hint = meterSay;
  levelBox.append(synth.level, meter.el);

  const max = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn inst-max'));
  max.type = 'button';
  max.dataset.action = ACTION_SYNTH_MAX;
  const dock = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn inst-dock'));
  dock.type = 'button';
  dock.dataset.action = ACTION_INSTRUMENT_DOCK;
  const close = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn inst-close', '×'));
  close.type = 'button';
  close.dataset.action = ACTION_PANE_TOGGLE;
  close.dataset.id = 'instrument';
  close.title = 'Close the instrument (open it again from the top bar or the track)';
  close.dataset.hint = close.title;
  close.setAttribute('aria-label', 'Close the instrument');
  const winTools = W.el('div', 'inst-win-tools');
  winTools.append(max, dock, close);
  head.append(ident, pageBar, presets.el, history, levelBox, winTools);

  // ---- the main part ----
  const main = W.el('div', 'inst-main');
  const drums = createDrumPanel({ defs });
  // The track's effects: the same rack as in the Mixer. A synth shows it on its Effects page,
  // a drum track under the drum panel.
  const rack = createFxRack({ defs });
  const fx = W.createPanel({ title: '', className: 'sec sec-fx' });
  fx.head.hidden = true;
  const none = emptyState('No track selected', 'Add a synth or a drum track on the left, or pick one.');
  const scroll = W.el('div', 'inst-scroll');
  const inner = W.el('div', 'instrument');
  inner.append(drums.el, fx.el, none);
  scroll.append(inner);
  main.append(synth.el, scroll);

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

  const menus = createControlMenus({ defs });
  root.append(splitter, head, main, foot, hint, synth.floats, menus.el);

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

  // The window folds by its own size. Watching the size is not reading a device.
  const watcher = new ResizeObserver((entries) => {
    const box = entries[entries.length - 1].contentRect;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const w = box.width / rem;
    const h = box.height / rem;
    if (!w || !h) return;
    const next = { osc: w < FOLD.oscW, band: w < FOLD.bandW || h < FOLD.bandH, scope: w < FOLD.scopeW || h < FOLD.bandH, short: h < FOLD.shortH, tall: h >= FOLD.bandH, roomy: h >= FOLD.roomyH };
    if (next.osc === fold.osc && next.band === fold.band && next.scope === fold.scope && next.short === fold.short && next.tall === fold.tall && next.roomy === fold.roomy) return;
    Object.assign(fold, next);
    applyFold();
  });
  watcher.observe(root);

  /**
   * @param {Song} song
   * @param {UiState} ui
   * @returns {Track|null}
   */
  function selected(song, ui) {
    return song.tracks[ui.selectedTrack] || null;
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
    let text = IDLE_HINT;
    const active = ui.activeKey ? ui.activeKey.split('|') : null;
    const target = active && active.length === 2 ? { scope: active[0], param: active[1] } : h ? h.target : null;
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
    W.setClass(hint, 'is-idle', !n && text === IDLE_HINT);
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
    const docked = ui.instMode === 'docked';
    const full = !!(su && su.max) && !docked;
    W.setText(dock, docked ? 'Float' : 'Dock');
    dock.title = docked ? 'Show the instrument over the panes, large' : 'Dock the instrument under the panes, as one more pane';
    dock.dataset.hint = dock.title;
    W.setText(max, full ? 'Smaller' : 'Full');
    max.title = full ? 'Back to its place over the panes (F)' : 'The instrument takes the whole workspace (F)';
    max.dataset.hint = max.title;
    W.setClass(max, 'is-on', full);
    W.setClass(root, 'is-docked', docked);
    W.setClass(root, 'is-max', full);
    W.setText(name, t ? t.name : 'Instrument');
    W.setText(kind, t ? (t.kind === 'synth' ? 'Synth' : 'Drums') : '');
    root.style.setProperty('--track-color', t ? 'var(--track-' + t.color + ')' : 'var(--line-3)');
    const isSynth = !!t && t.kind === 'synth';
    presets.el.hidden = !isSynth;
    pageBar.hidden = !isSynth;
    synth.level.hidden = !isSynth;
    levelBox.hidden = !t;
    if (t && isSynth) presets.update(ui, t.id);
    const now = (su && su.page) || 'sound';
    for (const [id, btn] of pageButtons) {
      const on = id === now;
      W.setClass(btn, 'is-selected', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    // The Routes button says how many routes there are, so the page does not have to be opened to know.
    const routes = pageButtons.get('routes');
    if (routes) routes.dataset.count = isSynth && t && t.mods.length ? String(t.mods.length) : '';
    const fxBtn = pageButtons.get('fx');
    if (fxBtn) fxBtn.dataset.count = t && t.effects.length ? String(t.effects.length) : '';
    undo.disabled = !(su && su.canUndo);
    redo.disabled = !(su && su.canRedo);
    if (now !== page) { page = now; applyFold(); }
    drawHint(song, ui);
    menus.update(song, ui, root);
  }

  return {
    el: root,
    surfaces: synth.surfaces,
    /** Where the workspace puts its piano strip while this window lies over the panes. */
    pianoSlot,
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
        scroll.hidden = k === 'synth';
        drums.el.hidden = k !== 'drums';
        fx.el.hidden = k !== 'drums';
        none.hidden = !!t;
        synth.glide.hidden = k !== 'synth';
        scopeBox.hidden = !t;
        // The one rack moves to where this kind of track shows its effects.
        (k === 'synth' ? synth.fxSlot : fx.body).append(rack.el);
        root.dataset.kind = k;
        applyFold();
      }
      if (t) rack.update(song, ui, t.id);
      if (t && t.kind === 'synth') synth.show(song, t, ui);
      if (t && t.kind === 'drums') drums.update(t, ui);
      header(song, t, ui);
    },
    /** @param {Song} song @param {UiState} ui */
    header(song, ui) { header(song, selected(song, ui), ui); },
    /** @param {Song} song @param {UiState} ui */
    fx(song, ui) {
      const t = selected(song, ui);
      if (!t) return;
      rack.update(song, ui, t.id);
      if (t.kind === 'synth') synth.fx(song, ui, t.id);
      header(song, t, ui);
    },
    /** @param {Song} song @param {UiState} ui @param {string} id */
    param(song, ui, id) {
      const t = selected(song, ui);
      if (t && t.kind === 'synth') synth.param(t, ui, id);
      if (t && t.kind === 'drums') drums.update(t, ui);
    },
    /** @param {Song} song @param {UiState} ui */
    mods(song, ui) {
      const t = selected(song, ui);
      if (t && t.kind === 'synth') synth.mods(t, ui);
      header(song, t, ui);
    },
    /** @param {Song} song @param {UiState} ui */
    lfos(song, ui) { const t = selected(song, ui); if (t && t.kind === 'synth') synth.lfos(t, ui); },
    /** @param {Song} song @param {UiState} ui */
    tables(song, ui) { const t = selected(song, ui); if (t && t.kind === 'synth') synth.tables(t, ui); },
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @param {number[]} sources
     * @param {number} now
     * @param {import('../engine/messages.js').Meter|null} meterMsg
     * @returns {void}
     */
    live(song, ui, sources, now, meterMsg) {
      const t = selected(song, ui);
      const m = /** @type {any} */ (meterMsg);
      if (t && t.kind === 'synth') synth.live(t, ui, sources, now, song.bpm, m);
      if (t && t.kind === 'drums') drums.live(t, ui, now, playingPattern(song, meterMsg, t.id));
      if (t && m) {
        // The rack's own meters (a compressor's gain reduction), the track's level, the scope.
        rack.meter(m, now);
        meter.update({ peaks: [m.tracksL ? m.tracksL[t.id] || 0 : 0, m.tracksR ? m.tracksR[t.id] || 0 : 0], now });
        if (!fold.scope && !fold.short) scopeView.update({ samples: m.scope || null });
      }
    },
  };
}
