// The modulation band of the synth window: everything that moves a knob, in one band that stays
// under every page, so a source is always a short drag below its targets. From left to right:
//
//   Macros     eight knobs for the hand, each with its handle
//   Envelopes  a tab per envelope (its handle on the tab), the picture you can bend, its knobs
//   LFOs       a tab per LFO and per random source (handles on the tabs), the shape editor with
//              its settings beside it, the speed and start knobs under it
//   Note       the sources a played note brings: velocity, the key, two random values per note, and
//              a MIDI keyboard's pitch bend and mod wheel (item 57; its Bend range is under Voicing).
//              Velocity and Note each have a small picture of their drawn curve beside them (song
//              format 13, batch 5b): a click opens that curve in the LFO zone's place, where it is
//              drawn like an LFO shape and its own source, "Velocity (curve)" or "Note (curve)", has
//              its handle
//   Voicing    how notes are played: poly or mono, how many voices, which envelope is the volume
//
// Every source has the same handle (a grip in the modulation colour): press it, drag up onto a
// knob, let go. The handle shows how many knobs the source moves and, while sound plays, a small
// bar for where the source is right now.
//
// Folded. When the window is small (or on the Effects page) the band shrinks to its tabs in one
// strip; the window's own class says so ("is-fold-band"). A click on a tab then opens that zone
// over the page, the same tab closes it again, and while a handle is being dragged the open zone
// gets out of the way so every knob of the page can be reached. The handles on the strip work
// without opening anything.

import * as W from '../widgets/index.js';
import { lfoValueAt } from '../../input/paramMath.js';
import { createLfoClock } from './lfoPlayhead.js';
import {
  ACTION_CANCEL, ACTION_LFO_MENU, ACTION_LFO_SHAPE_LOAD, ACTION_LFO_SHAPE_SAVE, ACTION_LFO_SHAPE_DROP, ACTION_BAND_TAB,
  ACTION_CURVE_RESET, ACTION_SHAPE_TOOL, ACTION_SHAPE_SNAP, ACTION_SHAPE_DO,
  ACTION_ENV_ZOOM, ACTION_BAND_MENU, ACTION_LFO_SHAPE_STEP,
} from '../../input/actions.js';
import { lengthBases, lengthParts } from './lfoLength.js';

/** @typedef {import('../widgets/dom.js').ParamDef} ParamDef */
/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../uiState.js').UiState} UiState */
/** @typedef {import('./layout.js').Group} Group */
/** @typedef {import('./binder.js').Binder} Binder */

/** The sources a played note brings, in the order the Note zone lists them (those the Defs have). */
const NOTE_SOURCES = ['vel', 'note', 'rand', 'rand2', 'bend', 'modwheel'];

/**
 * @param {Binder} b
 * @returns {{el: HTMLElement, menus: HTMLElement,
 *            update: (t: Track, ui: UiState) => void, setFold: (folded: boolean) => void}}
 *          menus: the LFO shape list (it floats; the window keeps it outside anything that clips)
 */
export function createModBand(b) {
  const { defs, sources, groups, byId } = b;
  const root = W.el('div', 'mod-band');
  /** Every tab button of the band: they are told when the band is folded (their click then opens a zone). */
  /** @type {HTMLElement[]} */
  const tabButtons = [];

  /**
   * A zone of the band: a head (its name, or its tabs) and a body.
   * @param {string} id
   * @returns {{el: HTMLElement, head: HTMLElement, body: HTMLElement}}
   */
  function zone(id) {
    const el = W.el('section', 'mz mz-' + id);
    el.dataset.zone = id;
    const head = W.el('header', 'mz-head');
    const body = W.el('div', 'mz-body');
    const close = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn mz-close', '×'));
    close.type = 'button';
    close.dataset.action = ACTION_BAND_TAB;
    close.dataset.zone = 'close';
    close.dataset.hint = 'Close (Esc)';
    close.setAttribute('aria-label', 'Close');
    body.append(close);
    el.append(head, body);
    return { el, head, body };
  }

  /**
   * A zone's name as a button (folded: a click opens the zone over the page).
   * @param {string} zoneId
   * @param {string} text
   * @param {string} hint
   * @returns {HTMLButtonElement}
   */
  function title(zoneId, text, hint) {
    const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'mz-title', text));
    btn.type = 'button';
    btn.dataset.action = ACTION_BAND_TAB;
    btn.dataset.zone = zoneId;
    btn.dataset.hint = hint;
    tabButtons.push(btn);
    return btn;
  }

  /**
   * A source's tab: its name (a click shows it) and its handle (a drag routes it).
   * @param {string} zoneId    'env' or 'lfo'
   * @param {number} index     which tab of the zone
   * @param {string} text
   * @param {string} sourceId
   * @returns {{el: HTMLElement}}
   */
  function sourceTab(zoneId, index, text, sourceId) {
    const el = W.el('div', 'src-tab');
    const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'src-tab-name', text));
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.dataset.action = ACTION_BAND_TAB;
    btn.dataset.zone = zoneId;
    btn.dataset.id = String(index);
    // Item 60: what an envelope, an LFO or a random source is, in plain words (data/hints.json "src.env", ...).
    btn.dataset.hint = 'src.' + sourceId.replace(/\d+$/, '') + '|' + text;
    tabButtons.push(btn);
    el.append(btn);
    const h = b.handle(sourceId);
    if (h) el.append(h);
    return { el };
  }

  /**
   * A row of controls.
   * @param {string} cls
   * @param {(HTMLElement|null|undefined)[]} items
   * @returns {HTMLElement}
   */
  function row(cls, items) {
    const r = W.el('div', cls);
    for (const it of items) if (it) r.append(it);
    return r;
  }

  // ------------------------------------------------------------------ macros
  const macros = zone('macros');
  macros.head.append(title('macros', 'Macros', 'Macros: eight knobs of your own. Route one to several knobs and it turns them together.'));
  const macroGrid = W.el('div', 'macro-grid');
  for (const def of defs.synth.params.filter((d) => /^macro\d+$/.test(d.id))) {
    const cell = W.el('div', 'macro-cell');
    const n = def.id.replace('macro', '');
    cell.append(b.knob(def, 'sm', { label: 'Macro ' + n }));
    const h = b.handle(def.id);
    if (h) cell.append(h);
    macroGrid.append(cell);
  }
  macros.body.append(macroGrid);

  // ------------------------------------------------------------------ envelopes
  const envGroups = groups.filter((g) => g.kind === 'env');
  const envZone = zone('env');
  const envTabs = envGroups.map((g, i) => sourceTab('env', i, 'Env ' + g.index, g.id));
  const envStrip = W.el('div', 'src-tabs');
  envStrip.setAttribute('role', 'tablist');
  envStrip.append(...envTabs.map((x) => x.el));
  const volumeTag = W.el('span', 'panel-tag mz-tag', 'Volume');
  volumeTag.dataset.hint = 'This envelope shapes the volume of every note (Voicing, Volume env).';
  envZone.head.append(envStrip, volumeTag);
  /** @type {HTMLElement[]} */
  const envPages = [];
  /** Beats per entry of the envelopes' note-length lists (data/tuning.json envSyncBeats). */
  const envBeats = /** @type {number[]} */ (b.E.envSyncBeats || []);
  /** The small drawn icons of the picture's tools (our own). */
  const ICON = {
    in: 'M3 8 H13 M8 3 V13',
    out: 'M3 8 H13',
    lock: 'M4.5 7.5 H11.5 V13 H4.5 Z M6 7.5 V5.5 A2 2 0 0 1 10 5.5 V7.5',
    more: 'M3.5 8 h0.01 M8 8 h0.01 M12.5 8 h0.01',
  };
  /**
   * A small icon button.
   * @param {string} cls
   * @param {string} path
   * @param {string} action
   * @param {string} label
   * @returns {HTMLButtonElement}
   */
  function iconButton(cls, path, action, label) {
    const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn ' + cls));
    btn.type = 'button';
    btn.dataset.action = action;
    btn.setAttribute('aria-label', label);
    const icon = W.svg('svg', { class: 'pic-tool-icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' });
    icon.append(W.svg('path', { d: path }));
    btn.append(icon);
    return btn;
  }

  /** The menus of the envelopes and LFOs (item 134), by key ('env:0', 'lfo:2'); they float in band.menus. */
  /** @type {Map<string, HTMLElement>} */
  const bandMenus = new Map();

  envGroups.forEach((g, i) => {
    const page = W.el('div', 'env-page');
    // Item 134 (B1): the picture is the control: time across on a real scale, points to drag.
    const display = W.createTimedEnvelope();
    const p = (/** @type {string} */ k) => g.id + '.' + k;
    const srcIndex = sources.findIndex((s) => s.id === g.id);
    const has = (/** @type {string} */ k) => !!byId[p(k)];
    const syncOn = (/** @type {Track} */ t) => has('sync') && (t.params[p('sync')] || 0) >= 0.5;
    let level = /** @type {number|null} */ (null);
    /** The span drawn last (ms), and what the zoom buttons say. */
    let shownSpan = 1000;
    let timesKey = '';
    /** @type {{beatMs: number}} */
    const tempo = { beatMs: 500 };
    /**
     * A stage's time in ms now: its knob, or its note length at the tempo.
     * @param {Track} t
     * @param {string} stage
     * @returns {number}
     */
    const ms = (t, stage) => {
      if (syncOn(t) && has(stage + 'Beats')) return (envBeats[Math.round(t.params[p(stage + 'Beats')] || 0)] || 0) * tempo.beatMs;
      return t.params[p(stage)] || 0;
    };
    const zoomIn = iconButton('pic-tool', ICON.in, ACTION_ENV_ZOOM, 'Zoom in');
    const zoomOut = iconButton('pic-tool', ICON.out, ACTION_ENV_ZOOM, 'Zoom out');
    const zoomLock = iconButton('pic-tool', ICON.lock, ACTION_ENV_ZOOM, 'Keep zoom');
    for (const [btn, what] of /** @type {[HTMLButtonElement, string][]} */ ([[zoomIn, 'in'], [zoomOut, 'out'], [zoomLock, 'lock']])) {
      btn.dataset.env = g.id;
      btn.dataset.do = what;
      btn.dataset.hint = 'env.zoom.' + what;
    }
    const menuBtn = iconButton('pic-tool pic-more', ICON.more, ACTION_BAND_MENU, 'More');
    menuBtn.dataset.menu = 'env:' + i;
    menuBtn.dataset.hint = 'env.menu';
    const loop = byId[p('loop')] ? b.toggle(byId[p('loop')], 'pill', 'Loop') : null;
    if (loop) loop.classList.add('pic-loop');
    const tools = row('pic-tools', [zoomIn, zoomOut, zoomLock, loop, menuBtn]);

    /** @param {Track} t @param {UiState} ui */
    const draw = (t, ui) => {
      const su = /** @type {any} */ (ui.synthUi) || {};
      const h = su.envHover;
      const times = { attack: ms(t, 'attack'), hold: ms(t, 'hold'), decay: ms(t, 'decay'), release: ms(t, 'release') };
      const key = [times.attack, times.hold, times.decay, times.release].map((v) => Math.round(v)).join(',');
      const zoom = su.envZoom && su.envZoom[g.id];
      const dragging = typeof ui.activeKey === 'string' && ui.activeKey.startsWith(t.id + '|' + g.id + '.');
      // Unlocked, a zoom lasts until the times change; while a point is dragged the scale holds still.
      let span = W.fitSpan(times);
      if (zoom && zoom.span > 0 && (zoom.lock || zoom.key === key)) span = zoom.span;
      if (dragging) span = shownSpan;
      shownSpan = span;
      timesKey = key;
      for (const btn of [zoomIn, zoomOut, zoomLock]) { btn.dataset.span = String(span); btn.dataset.key = key; }
      W.setClass(zoomLock, 'is-on', !!(zoom && zoom.lock));
      zoomLock.setAttribute('aria-pressed', zoom && zoom.lock ? 'true' : 'false');
      display.update({
        attack: times.attack, hold: times.hold, decay: times.decay, release: times.release,
        sustain: t.params[p('sustain')] || 0,
        attackCurve: t.params[p('attackCurve')] || 0, decayCurve: t.params[p('decayCurve')] || 0,
        releaseCurve: t.params[p('releaseCurve')] || 0, level, span,
        beatMs: syncOn(t) ? tempo.beatMs : 0,
        loop: (t.params[p('loop')] || 0) >= 0.5,
        hover: h && h.env === g.id ? h.stage : '',
      });
      drawNumbers(t);
    };
    b.bindGroup(g.id, draw);
    b.lfoUpdaters.push(draw);
    b.liveUpdaters.push((t, ui, s, at, bpm) => {
      // The tempo the note lengths are worked out at (a change redraws a picture in note lengths).
      const beatMs = 60000 / Math.max(1, bpm || 120);
      if (Math.abs(beatMs - tempo.beatMs) > 0.01) { tempo.beatMs = beatMs; if (syncOn(t)) draw(t, ui); }
      if (ui.envTab !== i) return;
      const next = srcIndex >= 0 && s.length ? s[srcIndex] : null;
      if (next === level || (next !== null && level !== null && Math.abs(next - level) < 0.004)) return;
      level = next;
      draw(t, ui);
    });
    // Points and bends are dragged on the picture itself (input/surfaces/envShape.js).
    b.surfaces.push({
      name: 'envShape', element: display.canvas,
      hit: (x, y) => {
        const h = display.hit(x, y);
        const t = b.state.track;
        /** @type {any} */
        const out = {
          scope: b.state.scope, env: g.id, stage: h.stage, part: h.part, bend: h.bend, param: h.part === 'bend' ? p(h.stage + 'Curve') : '',
          x: h.x, y: h.y, height: h.height, pxPerMs: h.pxPerMs,
          menu: { action: ACTION_BAND_MENU, data: { menu: 'env:' + i } },
        };
        if (h.part === 'point' && t) {
          const stage = h.stage;
          const beats = syncOn(t) && has(stage + 'Beats');
          const def = byId[beats ? p(stage + 'Beats') : p(stage)];
          if (def) {
            out.time = { param: def.id, value: t.params[def.id] || 0, min: def.min, max: def.max };
            if (beats) Object.assign(out.time, { beats: envBeats, beatMs: tempo.beatMs });
          }
          if (stage === 'decay' && byId[p('sustain')]) out.sus = { param: p('sustain'), value: t.params[p('sustain')] || 0 };
        }
        return out;
      },
    });

    // The numbers row, always on show (sustain of the volume envelope in dB), and the knob row.
    /** @type {Set<ParamDef>} */
    const used = new Set();
    const STAGES = ['attack', 'hold', 'decay', 'sustain', 'release'];
    const nums = STAGES.map((k) => {
      const n = W.el('span', 'env-num');
      n.dataset.hint = 'env.num.' + k;
      return n;
    });
    /** @param {Track} t */
    function drawNumbers(t) {
      const vol = Math.round(t.params['voice.ampEnv'] || 0) === i;
      STAGES.forEach((k, j) => {
        let text = '';
        if (k === 'sustain') {
          const v = t.params[p('sustain')] || 0;
          text = vol ? (v <= 0.00001 ? '−∞ dB' : (20 * Math.log10(v)).toFixed(1).replace('-', '−') + ' dB') : Math.round(v * 100) + '%';
        } else if (syncOn(t) && has(k + 'Beats')) {
          const d = byId[p(k + 'Beats')];
          text = (d.choices || [])[Math.round(t.params[d.id] || 0)] || '';
        } else if (byId[p(k)]) text = W.formatValue(t.params[p(k)] || 0, byId[p(k)]);
        W.setText(nums[j], text);
      });
    }
    // Each time stage has its ms knob and, in the same spot, its note-length knob (shown while
    // Tempo is on); the bends are dragged on the picture, so their knobs leave the face.
    for (const k of ['attackCurve', 'decayCurve', 'releaseCurve', 'loop', 'retrig', 'beatTimes']) if (byId[p(k)]) used.add(byId[p(k)]);
    const slots = STAGES.map((k) => {
      const slot = W.el('div', 'env-slot');
      const msDef = byId[p(k)];
      if (msDef) { used.add(msDef); slot.append(b.knob(msDef, 'sm')); }
      const beatDef = byId[p(k + 'Beats')];
      if (beatDef) { used.add(beatDef); const kb = b.knob(beatDef, 'sm', { label: msDef ? msDef.name : beatDef.name }); kb.classList.add('env-beats-knob'); slot.append(kb); slot.classList.add('has-beats'); }
      return slot;
    });
    const syncDef = byId[p('sync')];
    /** @type {HTMLElement|null} */
    let syncSw = null;
    if (syncDef) {
      used.add(syncDef);
      syncSw = segSwitch(b.toggle(syncDef, 'pill', 'Tempo'), 'ms', 'Beats');
    }
    // A slot shows its note-length knob while Tempo is on (both are always there: nothing moves).
    b.bindParam(p('sync'), (t) => { const on = syncOn(t); for (const sl of slots) W.setClass(sl, 'is-beats', on); });
    const grid = W.el('div', 'env-grid');
    grid.append(...nums, W.el('span', 'env-num-gap'), ...slots, syncSw || W.el('span'));
    const top = W.el('div', 'env-top');
    top.append(display.el, tools);
    page.append(top, grid);
    const rest = g.params.filter((d) => !used.has(d) && !d.hide);
    if (rest.length) page.append(row('mz-row', rest.map((d) => b.control(d))));
    envPages.push(page);
    envZone.body.append(page);

    // Its menu: our extra that Serum-like synths leave out sits here (start again in legato).
    const menu = W.el('div', 'band-menu-items');
    const retrig = byId[p('retrig')];
    if (retrig) menu.append(b.toggle(retrig, 'pill', 'Restart in legato'), W.el('p', 'menu-note', 'In Legato, every new note starts this envelope again from where it is.'));
    bandMenus.set('env:' + i, menu);
  });

  /**
   * A switch drawn as two words, the lit one saying what it is now ("ms | Beats", "Hz | Tempo").
   * It is the param's own toggle: a click flips it.
   * @param {HTMLElement} toggle
   * @param {string} off
   * @param {string} on
   * @returns {HTMLElement}
   */
  function segSwitch(toggle, off, on) {
    toggle.classList.add('seg-switch');
    toggle.replaceChildren(W.el('span', 'seg-off', off), W.el('span', 'seg-on', on));
    return toggle;
  }

  // ------------------------------------------------------------------ drawing tools (batch 5a, item 28 H)
  // A strip over each shape editor (the LFOs and the drawn curves): the tool in the hand, the grid's
  // steps, Snap, and helpers on the whole shape. Tool, Snap and grid are this player's own (uiState);
  // a helper is one song edit (lfoSet or curveSet).
  const drawCfg = defs.synth.shapeDraw || { grids: [2, 3, 4, 6, 8, 12, 16, 24, 32], lfoGrid: 8, curveGrid: {} };
  /** The pictures of the tools: what each one draws. */
  const TOOL_PATHS = {
    point: 'M2 12.5 L6.5 5 L13.5 9.5',
    step: 'M1.5 13 H5 V8.5 H9.5 V4 H14.5',
    rampUp: 'M1.5 13 L7.5 4 V13 L13.5 4 V13',
    rampDown: 'M1.5 4 L7.5 13 V4 L13.5 13 V4',
  };
  const TOOL_NAMES = { point: 'Point', step: 'Step', rampUp: 'Ramp up', rampDown: 'Ramp down' };
  const DO_NAMES = { clear: 'Clear', flip: 'Flip', invert: 'Invert', mirror: 'Mirror' };

  /**
   * The drawing strip of one editor page.
   * @param {string} key        the page: 'l0' an LFO, 'c0' a drawn curve
   * @param {number} index      which LFO or curve
   * @param {boolean} curve     a drawn curve (its own reset is Straight, so it has no Clear)
   * @param {number} first      the grid the page starts with
   * @returns {{el: HTMLElement, update: (ui: UiState) => void, state: (ui: UiState) => {tool: string, grid: number, snap: boolean}}}
   */
  function shapeTools(key, index, curve, first) {
    const bar = W.el('div', 'shape-tools');
    const group = W.el('div', 'shape-tool-group');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', 'Drawing tool');
    /** @type {Object<string, HTMLButtonElement>} */
    const tools = {};
    for (const tool of /** @type {(keyof typeof TOOL_PATHS)[]} */ (Object.keys(TOOL_PATHS))) {
      const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn shape-tool'));
      btn.type = 'button';
      btn.dataset.action = ACTION_SHAPE_TOOL;
      btn.dataset.tool = tool;
      btn.dataset.hint = 'shapeTool.' + tool;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-label', TOOL_NAMES[tool]);
      const icon = W.svg('svg', { class: 'shape-tool-icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' });
      icon.append(W.svg('path', { d: TOOL_PATHS[tool] }));
      btn.append(icon);
      tools[tool] = btn;
      group.append(btn);
    }
    const grids = drawCfg.grids;
    const start = Math.max(0, grids.indexOf(first));
    const grid = W.createChoice({
      def: { id: 'shapeGrid.' + key, name: 'Steps', kind: 'choice', min: 0, max: grids.length - 1, default: start, choices: grids.map((g) => String(g)) },
      // No width: the box is as wide as its longest entry ("32"), so it never moves (item 51).
      scope: 'synthui', list: true,
    });
    grid.el.classList.add('shape-grid-choice');
    // The step count, with its word before it (the grid's steps across one cycle or one curve).
    const gridBox = W.el('span', 'shape-steps');
    gridBox.dataset.hint = 'shape.grid';
    gridBox.append(W.el('span', 'bar-caption', 'Steps'), grid.el);
    const snap = /** @type {HTMLButtonElement} */ (W.el('button', 'toggle toggle-pill shape-snap'));
    snap.type = 'button';
    snap.dataset.action = ACTION_SHAPE_SNAP;
    snap.dataset.hint = 'shape.snap';
    snap.append(W.el('span', 'toggle-led'), W.el('span', 'toggle-text', 'Snap'));
    const helpers = W.el('div', 'shape-dos');
    for (const what of curve ? ['flip', 'invert', 'mirror'] : ['clear', 'flip', 'invert', 'mirror']) {
      const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn shape-do', DO_NAMES[/** @type {keyof typeof DO_NAMES} */ (what)]));
      btn.type = 'button';
      btn.dataset.action = ACTION_SHAPE_DO;
      btn.dataset.do = what;
      btn.dataset.index = String(index);
      if (curve) btn.dataset.curve = '1';
      btn.dataset.hint = 'shape.' + what;
      helpers.append(btn);
    }
    bar.append(group, gridBox, snap, helpers);
    /** @param {UiState} ui */
    const state = (ui) => {
      const su = /** @type {any} */ (ui.synthUi) || {};
      const n = su.shapeGrid && grids.includes(su.shapeGrid[key]) ? su.shapeGrid[key] : grids[start];
      return { tool: TOOL_PATHS[/** @type {keyof typeof TOOL_PATHS} */ (su.shapeTool)] ? String(su.shapeTool) : 'point', grid: n, snap: !!su.shapeSnap };
    };
    return {
      el: bar,
      state,
      update(ui) {
        const s = state(ui);
        for (const [tool, btn] of Object.entries(tools)) {
          W.setClass(btn, 'is-on', tool === s.tool);
          btn.setAttribute('aria-checked', tool === s.tool ? 'true' : 'false');
        }
        grid.update({ value: Math.max(0, grids.indexOf(s.grid)), open: ui.openChoice === 'synthui|shapeGrid.' + key });
        W.setClass(snap, 'is-on', s.snap);
        snap.setAttribute('aria-pressed', s.snap ? 'true' : 'false');
        // Snap is for the Point tool; Step and Ramp always draw whole grid steps.
        W.setClass(snap, 'is-dim', s.tool !== 'point');
      },
    };
  }

  // ------------------------------------------------------------------ LFOs and random sources
  const lfoGroups = groups.filter((g) => g.kind === 'lfo');
  const rndGroups = groups.filter((g) => g.kind === 'rnd');
  const lfoZone = zone('lfo');
  const lfoTabs = [
    ...lfoGroups.map((g, i) => sourceTab('lfo', i, 'LFO ' + g.index, g.id)),
    ...rndGroups.map((g, i) => sourceTab('lfo', lfoGroups.length + i, 'Rnd ' + g.index, g.id)),
  ];
  const lfoStrip = W.el('div', 'src-tabs');
  lfoStrip.setAttribute('role', 'tablist');
  lfoStrip.append(...lfoTabs.map((x) => x.el));
  lfoZone.head.append(lfoStrip);
  /** @type {HTMLElement[]} */
  const lfoPages = [];
  // Item 134 (B2): the LFO block read left to right the way sound designers know it.
  //   left      the mode as three rows always on show (Free, Retrig, Envelope) and Mono
  //   middle    the shape; under it its name with previous / next, the direction, the grid across and up
  //   right     the drawing tools in a column, Snap, and the LFO's menu (the helpers, Bipolar)
  //   bottom    Bar lock, Hz | Tempo, ONE rate knob (Hz, or a note length), Triplet, Dotted, then Rise,
  //             Delay, Smooth, Phase
  const shapeList = /** @type {{id: string, name: string, points: any[]}[]} */ (defs.synth.lfoShapes || []);
  const GRIDS_Y = drawCfg.gridsY || [1, 2, 3, 4, 6, 8, 12, 16];
  /**
   * The name of a shape when it is one of ours or one of the player's own, else ''.
   * @param {{points: any[]}} shape
   * @param {{id: string, name: string, points: any[]}[]} own
   * @returns {string}
   */
  function shapeName(shape, own) {
    const same = (/** @type {any[]} */ a, /** @type {any[]} */ c) => a.length === c.length && a.every((p, k) => Math.abs(p.x - c[k].x) < 1e-4 && Math.abs(p.y - c[k].y) < 1e-4 && Math.abs((p.curve || 0) - (c[k].curve || 0)) < 1e-4);
    const pts = (shape && shape.points) || [];
    for (const sh of shapeList) if (same(pts, sh.points)) return sh.name;
    for (const sh of own) if (same(pts, sh.points)) return sh.name;
    return '';
  }

  /**
   * Rows (or a strip) of buttons that set a choice param, each one of its entries; a choice control
   * to the input layer (a click on an entry is a paramChange).
   * @param {ParamDef} def
   * @param {(string|SVGElement)[]} labels   by entry
   * @param {string} cls
   * @param {string[]} [hints]               by entry
   * @returns {HTMLElement}
   */
  function radioRows(def, labels, cls, hints) {
    const box = W.el('div', 'radio-rows ' + cls);
    box.dataset.control = 'choice';
    box.dataset.scope = '';
    box.dataset.param = def.id;
    box.dataset.kind = 'choice';
    box.dataset.min = '0';
    box.dataset.max = String((def.choices || []).length - 1);
    box.dataset.default = String(def.default || 0);
    box.dataset.curve = 'lin';
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', def.name);
    const btns = labels.map((lab, k) => {
      const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'radio-row'));
      btn.type = 'button';
      btn.dataset.choiceIndex = String(k);
      btn.setAttribute('role', 'radio');
      if (typeof lab === 'string') btn.append(W.el('span', 'radio-led'), W.el('span', 'radio-text', lab));
      else { btn.append(lab); btn.setAttribute('aria-label', (def.choices || [])[k] || ''); }
      if (hints && hints[k]) btn.dataset.hint = hints[k];
      box.append(btn);
      return btn;
    });
    b.bindParam(def.id, (t) => {
      const v = Math.round(t.params[def.id] || 0);
      box.dataset.value = String(v);
      btns.forEach((btn, k) => { W.setClass(btn, 'is-on', k === v); btn.setAttribute('aria-checked', k === v ? 'true' : 'false'); });
    });
    return box;
  }

  /**
   * A small line icon.
   * @param {string} d
   * @param {string} [cls]
   * @returns {SVGElement}
   */
  function lineIcon(d, cls) {
    const icon = W.svg('svg', { class: cls || 'pic-tool-icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' });
    icon.append(W.svg('path', { d }));
    return icon;
  }

  /**
   * The drawing tools of an LFO in a column at its picture's right edge (item 134): the tool in the
   * hand, Snap, and the LFO's menu at the foot. Tool and Snap are this player's own (uiState).
   * @param {string} key      the page ('l0')
   * @param {number} index
   * @returns {{el: HTMLElement, update: (ui: UiState) => void}}
   */
  function toolColumn(key, index) {
    const col = W.el('div', 'pic-tools lfo-tools');
    col.setAttribute('role', 'radiogroup');
    col.setAttribute('aria-label', 'Drawing tool');
    /** @type {Object<string, HTMLButtonElement>} */
    const tools = {};
    for (const tool of /** @type {(keyof typeof TOOL_PATHS)[]} */ (Object.keys(TOOL_PATHS))) {
      const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn pic-tool shape-tool'));
      btn.type = 'button';
      btn.dataset.action = ACTION_SHAPE_TOOL;
      btn.dataset.tool = tool;
      btn.dataset.hint = 'shapeTool.' + tool;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-label', TOOL_NAMES[tool]);
      btn.append(lineIcon(TOOL_PATHS[tool], 'shape-tool-icon'));
      tools[tool] = btn;
      col.append(btn);
    }
    const snap = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn pic-tool shape-snap'));
    snap.type = 'button';
    snap.dataset.action = ACTION_SHAPE_SNAP;
    snap.dataset.hint = 'shape.snap';
    snap.setAttribute('aria-label', 'Snap');
    snap.append(lineIcon('M2.5 2.5 V13.5 M8 2.5 V13.5 M13.5 2.5 V13.5 M2.5 8 H13.5'));
    const more = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn pic-tool pic-more'));
    more.type = 'button';
    more.dataset.action = ACTION_BAND_MENU;
    more.dataset.menu = 'lfo:' + index;
    more.dataset.hint = 'lfo.menu';
    more.setAttribute('aria-label', 'More');
    more.append(lineIcon('M3.5 8 h0.01 M8 8 h0.01 M12.5 8 h0.01'));
    col.append(snap, more);
    return {
      el: col,
      update(ui) {
        const su = /** @type {any} */ (ui.synthUi) || {};
        const tool = TOOL_PATHS[/** @type {keyof typeof TOOL_PATHS} */ (su.shapeTool)] ? String(su.shapeTool) : 'point';
        for (const [k, btn] of Object.entries(tools)) { W.setClass(btn, 'is-on', k === tool); btn.setAttribute('aria-checked', k === tool ? 'true' : 'false'); }
        W.setClass(snap, 'is-on', !!su.shapeSnap);
        snap.setAttribute('aria-pressed', su.shapeSnap ? 'true' : 'false');
        W.setClass(snap, 'is-dim', tool !== 'point');
      },
    };
  }

  /**
   * A grid count picker of a shape editor (this player's own): across or up.
   * @param {string} id        'shapeGrid.l0' / 'shapeGridY.l0'
   * @param {string} caption
   * @param {number[]} list
   * @param {number} first
   * @param {string} hint
   * @returns {{el: HTMLElement, update: (n: number, open: boolean) => void}}
   */
  function gridPicker(id, caption, list, first, hint) {
    const c = W.createChoice({
      def: { id, name: caption, kind: 'choice', min: 0, max: list.length - 1, default: Math.max(0, list.indexOf(first)), choices: list.map((n) => String(n)) },
      scope: 'synthui', list: true,
    });
    c.el.classList.add('shape-grid-choice', 'choice-compact');
    const box = W.el('span', 'shape-steps');
    box.dataset.hint = hint;
    box.append(W.el('span', 'bar-caption', caption), c.el);
    return { el: box, update: (n, open) => c.update({ value: Math.max(0, list.indexOf(n)), open }) };
  }

  const DIR_ICONS = ['M2 8 H13 M9.5 4.5 L13 8 L9.5 11.5', 'M14 8 H3 M6.5 4.5 L3 8 L6.5 11.5', 'M4.5 5 L2 8 L4.5 11 M11.5 5 L14 8 L11.5 11 M2 8 H14'];

  lfoGroups.forEach((g, i) => {
    const page = W.el('div', 'lfo-page');
    const editor = W.createLfoEditor({ scope: '', index: i, gridX: drawCfg.lfoGrid, gridY: 4 });
    const key = 'l' + i;
    const tools = toolColumn(key, i);
    const gridX = gridPicker('shapeGrid.' + key, 'Grid', drawCfg.grids, drawCfg.lfoGrid, 'shape.grid');
    const gridY = gridPicker('shapeGridY.' + key, 'Up', GRIDS_Y, 4, 'shape.gridY');
    const id = (/** @type {string} */ k) => g.id + '.' + k;
    /** @param {UiState} ui */
    const drawingOf = (ui) => {
      const su = /** @type {any} */ (ui.synthUi) || {};
      const grid = su.shapeGrid && drawCfg.grids.includes(su.shapeGrid[key]) ? su.shapeGrid[key] : drawCfg.lfoGrid;
      const rows = su.shapeGridY && GRIDS_Y.includes(su.shapeGridY[key]) ? su.shapeGridY[key] : 4;
      const tool = TOOL_PATHS[/** @type {keyof typeof TOOL_PATHS} */ (su.shapeTool)] ? String(su.shapeTool) : 'point';
      return { tool, grid, gridY: rows, snap: !!su.shapeSnap };
    };
    /** What the drawing tools say now; hit() hands it to the input layer with every press. */
    let drawing = { tool: 'point', grid: drawCfg.lfoGrid, gridY: 4, snap: false };
    const clock = createLfoClock();
    let phase = /** @type {number|null} */ (null);
    const srcIndex = sources.findIndex((s) => s.id === g.id);
    const onceMode = (/** @type {Track} */ t) => Math.round(t.params[id('mode')] || 0) === 2 && !!byId[id('loopStart')];
    /** @param {Track} t @param {UiState} ui */
    const paint = (t, ui) => {
      const h = ui.lfoHover && !ui.lfoHover.curve && ui.lfoHover.index === i ? ui.lfoHover : null;
      drawing = drawingOf(ui);
      editor.update({
        shape: t.lfos[i] || { points: [] }, hover: h, phase, tool: drawing.tool, grid: drawing.grid, gridY: drawing.gridY,
        cell: h && typeof h.cell === 'number' ? h.cell : -1,
        loop: onceMode(t) ? (t.params[id('loopStart')] === undefined ? 1 : t.params[id('loopStart')]) : null,
      });
    };
    /** @param {Track} t @param {UiState} ui */
    const kit = (t, ui) => {
      tools.update(ui);
      const d = drawingOf(ui);
      gridX.update(d.grid, ui.openChoice === 'synthui|shapeGrid.' + key);
      gridY.update(d.gridY, ui.openChoice === 'synthui|shapeGridY.' + key);
    };
    b.lfoUpdaters.push(paint, kit);
    b.all.push(paint, kit);
    // The loop-back marker follows Mode and Loop from.
    for (const k of ['mode', 'loopStart']) if (byId[id(k)]) b.bindParam(id(k), (t, ui) => paint(t, ui));
    const syncOn = (/** @type {Track} */ t) => t.params[id('sync')] >= 0.5;
    b.liveUpdaters.push((t, ui, s, at, bpm) => {
      if (ui.lfoTab !== i) return;
      const beatsIdx = Math.round(t.params[id('beats')] || 0);
      const next = clock.step({
        shape: t.lfos[i] || { points: [] }, value: srcIndex >= 0 && s.length ? s[srcIndex] : null,
        polarity: Math.round(t.params[id('polarity')] || 0), rate: b.liveVals.get(id('rate')) || t.params[id('rate')] || 1,
        sync: syncOn(t), beats: b.lfoSyncBeats[beatsIdx] || 1, bpm, now: at, dir: Math.round(t.params[id('dir')] || 0),
      });
      if (next === phase) return;
      phase = next;
      paint(t, ui);
    });
    // The editor's scope is the track, set when the window is shown (the input layer reads it from
    // hit()), and so are the tool, grid and snap (batch 5a) and the loop-back param (item 134).
    b.surfaces.push({
      name: 'lfoShape', element: editor.canvas,
      hit: (x, y) => {
        const t = b.state.track;
        return Object.assign(editor.hit(x, y), { scope: b.state.scope }, drawing,
          byId[id('loopStart')] ? { loopParam: id('loopStart'), loopAt: t ? t.params[id('loopStart')] : 1 } : {});
      },
    });

    /** @type {Set<ParamDef>} */
    const used = new Set();
    const pick = (/** @type {string} */ k) => { const d = byId[id(k)]; if (d) used.add(d); return d; };
    // ---- left: the mode rows and Mono
    const mode = pick('mode');
    const shared = pick('shared');
    const left = W.el('div', 'lfo-left');
    if (mode) left.append(radioRows(mode, ['Free', 'Retrig', 'Envelope'], 'lfo-modes', ['lfo.mode.free', 'lfo.mode.retrig', 'lfo.mode.env']));
    if (shared) { const mono = b.toggle(shared, 'pill', 'Mono'); mono.dataset.hint = 'lfo.mono'; left.append(mono); }
    // ---- under the picture: the shape's name with previous / next, direction, grids
    const prev = /** @type {HTMLButtonElement} */ (W.el('button', 'choice-step', '‹'));
    const next = /** @type {HTMLButtonElement} */ (W.el('button', 'choice-step', '›'));
    for (const [btn, step] of /** @type {[HTMLButtonElement, number][]} */ ([[prev, -1], [next, 1]])) {
      btn.type = 'button';
      btn.dataset.action = ACTION_LFO_SHAPE_STEP;
      btn.dataset.index = String(i);
      btn.dataset.step = String(step);
      btn.dataset.hint = step < 0 ? 'lfo.shapePrev' : 'lfo.shapeNext';
      btn.setAttribute('aria-label', step < 0 ? 'Previous shape' : 'Next shape');
    }
    const nameBtn = /** @type {HTMLButtonElement} */ (W.el('button', 'choice-name lfo-shapes-btn'));
    nameBtn.type = 'button';
    nameBtn.dataset.action = ACTION_LFO_MENU;
    nameBtn.dataset.index = String(i);
    nameBtn.dataset.hint = 'lfo.shapes';
    const nameText = W.el('span', 'choice-name-text');
    nameBtn.append(nameText, W.el('span', 'choice-caret', '▾'));
    const nameBox = W.el('div', 'choice-box lfo-shape-name');
    nameBox.append(prev, nameBtn, next);
    /** @param {Track} t @param {UiState} ui */
    const drawName = (t, ui) => W.setText(nameText, shapeName(t.lfos[i] || { points: [] }, (ui.synthUi && ui.synthUi.myShapes) || []) || 'Drawn');
    b.lfoUpdaters.push(drawName);
    b.all.push(drawName);
    const dir = pick('dir');
    const under = row('lfo-under', [
      nameBox,
      dir ? radioRows(dir, DIR_ICONS.map((d) => lineIcon(d, 'dir-icon')), 'lfo-dir', ['lfo.dir.0', 'lfo.dir.1', 'lfo.dir.2']) : null,
      gridX.el, gridY.el,
    ]);
    const mid = W.el('div', 'lfo-mid');
    mid.append(editor.el, under);
    const top = W.el('div', 'lfo-top');
    top.append(left, mid, tools.el);

    // ---- the bottom row
    const anchor = pick('anchor');
    const sync = pick('sync');
    const beats = pick('beats');
    const rate = pick('rate');
    const beatTimes = pick('beatTimes');
    const beatTimesOn = (/** @type {Track} */ t) => !!beatTimes && syncOn(t) && (t.params[id('beatTimes')] || 0) >= 0.5;
    /**
     * A slot with a knob and, in the very same spot, the knob that stands in for it while `swap` is true.
     * @param {HTMLElement|null} a
     * @param {HTMLElement|null} c
     * @param {(t: Track) => boolean} swap
     * @param {string[]} params   the params whose change may swap them
     * @returns {HTMLElement|null}
     */
    const slot = (a, c, swap, params) => {
      if (!a && !c) return null;
      const el = W.el('div', 'env-slot lfo-slot');
      if (a) el.append(a);
      if (c) { c.classList.add('env-beats-knob'); el.append(c); el.classList.add('has-beats'); }
      const upd = (/** @type {Track} */ t) => W.setClass(el, 'is-beats', !!c && (!a || swap(t)));
      for (const pid of params) if (byId[pid]) b.bindParam(pid, upd);
      return el;
    };
    // The rate as a note length: a knob over the straight lengths, Triplet and Dotted beside it.
    const lenNames = beats ? beats.choices || [] : [];
    const bases = lengthBases(lenNames);
    /** @type {HTMLElement|null} */
    let lenKnobEl = null;
    /** @type {HTMLElement|null} */
    let triEl = null;
    /** @type {HTMLElement|null} */
    let dotEl = null;
    if (beats && bases.length) {
      const lenDef = { id: id('len'), name: 'Rate', kind: 'choice', min: 0, max: bases.length - 1, default: Math.max(0, lengthParts(lenNames, beats.default || 0).base), curve: 'lin', unit: '', choices: bases.map((x) => x.name) };
      const lk = W.createKnob({ def: /** @type {any} */ (lenDef), scope: '', size: 'sm', label: 'Rate' });
      lk.el.dataset.hint = 'lfo.len';
      lenKnobEl = lk.el;
      const tri = W.createToggle({ def: /** @type {any} */ ({ id: id('tri'), name: 'Triplet', kind: 'toggle', min: 0, max: 1, default: 0, curve: 'lin' }), scope: '', look: 'pill', label: 'Tri' });
      const dot = W.createToggle({ def: /** @type {any} */ ({ id: id('dot'), name: 'Dotted', kind: 'toggle', min: 0, max: 1, default: 0, curve: 'lin' }), scope: '', look: 'pill', label: 'Dot' });
      tri.el.dataset.hint = 'lfo.tri';
      dot.el.dataset.hint = 'lfo.dot';
      triEl = tri.el;
      dotEl = dot.el;
      /** @param {Track} t @param {UiState} ui */
      const upd = (t, ui) => {
        const scope = 'len:' + t.id;
        for (const e of [lk.el, tri.el, dot.el]) if (e.dataset.scope !== scope) e.dataset.scope = scope;
        const parts = lengthParts(lenNames, t.params[beats.id] || 0);
        const base = bases[parts.base];
        lk.update({ value: parts.base, active: ui.activeKey === scope + '|' + lenDef.id, off: !syncOn(t) });
        tri.update({ value: parts.kind === 'tri' ? 1 : 0, off: !syncOn(t) || !base || base.tri < 0 });
        dot.update({ value: parts.kind === 'dot' ? 1 : 0, off: !syncOn(t) || !base || base.dot < 0 });
      };
      b.bindParam(beats.id, upd);
      if (sync) b.bindParam(sync.id, upd);
    }
    const rateSlot = slot(rate ? b.knob(rate, 'sm') : null, lenKnobEl, syncOn, [id('sync')]);
    const ms = (/** @type {string} */ k) => { const d = pick(k); return d ? b.knob(d, 'sm') : null; };
    const beatKnob = (/** @type {string} */ k, /** @type {string} */ label) => { const d = pick(k); return d ? b.knob(d, 'sm', { label }) : null; };
    const timeParams = [id('sync'), id('beatTimes')];
    const bottom = row('mz-row lfo-bottom', [
      anchor ? (() => { const a = b.toggle(anchor, 'pill', 'Bar lock'); a.dataset.hint = 'lfo.anchor'; return a; })() : null,
      sync ? segSwitch(b.toggle(sync, 'pill', 'Tempo'), 'Hz', 'Tempo') : null,
      rateSlot, triEl, dotEl,
      slot(ms('rise'), beatKnob('riseBeats', 'Rise'), beatTimesOn, timeParams),
      slot(ms('delay'), beatKnob('delayBeats', 'Delay'), beatTimesOn, timeParams),
      ...b.controls(g, ['smooth', 'phase'], used),
    ]);
    page.append(top, bottom);
    // Bipolar and the loop-back point live in the LFO's menu and on its picture.
    for (const k of ['polarity', 'loopStart']) pick(k);
    const rest = g.params.filter((d) => !used.has(d) && !d.hide);
    if (rest.length) page.append(row('mz-row', rest.map((d) => b.control(d))));
    lfoPages.push(page);
    lfoZone.body.append(page);

    // Its menu: the helpers on the whole shape, and what is not on the face.
    const menu = W.el('div', 'band-menu-items');
    const helpers = W.el('div', 'band-menu-row');
    for (const what of ['clear', 'flip', 'invert', 'mirror']) {
      const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn shape-do', DO_NAMES[/** @type {keyof typeof DO_NAMES} */ (what)]));
      btn.type = 'button';
      btn.dataset.action = ACTION_SHAPE_DO;
      btn.dataset.do = what;
      btn.dataset.index = String(i);
      btn.dataset.hint = 'shape.' + what;
      helpers.append(btn);
    }
    menu.append(W.el('p', 'menu-caption', 'Shape'), helpers);
    const polarity = byId[id('polarity')];
    if (polarity) menu.append(W.el('p', 'menu-caption', 'Older routes'), b.choice(polarity, { list: false }), W.el('p', 'menu-note', 'Bipolar: an older route with no way of its own swings both ways. Routes made now move one way; a route’s way is switched on the Matrix page or in a knob’s menu.'));
    if (beatTimes) menu.append(b.toggle(beatTimes, 'pill', 'Delay and Rise in beats'));
    bandMenus.set('lfo:' + i, menu);
  });
  rndGroups.forEach((g) => {
    const page = W.el('div', 'lfo-page rnd-page');
    const id = (/** @type {string} */ k) => g.id + '.' + k;
    const syncOn = (/** @type {Track} */ t) => (t.params[id('sync')] || 0) >= 0.5;
    /** @type {Set<ParamDef>} */
    const used = new Set();
    const note = W.el('p', 'rnd-note', 'A source that never repeats. Steps jumps to a new value on every beat of its speed; Smooth glides between them; Orbit and Drift wander on their own. "For" says whether every note gets its own, or all notes share one.');
    page.append(
      row('mz-row rnd-row', b.controls(g, ['kind', 'each', 'sync', 'rate', 'beats'], used, { rate: { dim: syncOn }, beats: { dim: (t) => !syncOn(t) } })),
      note,
    );
    const rest = g.params.filter((d) => !used.has(d));
    if (rest.length) page.append(row('mz-row', rest.map((d) => b.control(d))));
    lfoPages.push(page);
    lfoZone.body.append(page);
  });

  // ------------------------------------------------------------------ the drawn curves (format 13)
  // A page each in the LFO zone, after the LFOs and random sources, with no tab of its own: the
  // small picture beside Velocity and Note in the Note zone opens it (a band tab button, so a folded
  // band opens the LFO zone over the page the same way).
  const curveDefs = defs.synth.curves || [];
  const curveFirst = lfoPages.length;
  /** @type {{draw: (t: Track) => void, btn: HTMLButtonElement}[]} the Note zone's buttons, by curve */
  const curveButtons = [];
  curveDefs.forEach((c, k) => {
    const page = W.el('div', 'lfo-page curve-page');
    const first = drawCfg.curveGrid[c.input] || drawCfg.curveGrid[c.id] || (c.input === 'note' ? 8 : 4);
    const editor = W.createLfoEditor({ scope: '', index: k, gridX: first, gridY: 4 });
    editor.el.dataset.hint = 'curve.' + c.id;
    const kit = shapeTools('c' + k, k, true, first);
    let drawing = { tool: 'point', grid: first, snap: false };
    /** @param {Track} t @param {UiState} ui */
    const draw = (t, ui) => {
      const h = ui.lfoHover && ui.lfoHover.curve && ui.lfoHover.index === k ? ui.lfoHover : null;
      drawing = kit.state(ui);
      editor.update({ shape: (t.curves && t.curves[k]) || { points: [] }, hover: h, phase: null, tool: drawing.tool, grid: drawing.grid, cell: h && typeof h.cell === 'number' ? h.cell : -1 });
    };
    b.lfoUpdaters.push(draw, (t, ui) => kit.update(ui));
    b.all.push(draw, (t, ui) => kit.update(ui));
    b.surfaces.push({ name: 'lfoShape', element: editor.canvas, hit: (x, y) => Object.assign(editor.hit(x, y), { scope: b.state.scope, curve: true }, drawing) });
    const name = W.el('p', 'curve-name', c.name);
    const src = sources.find((x) => x.id === c.source);
    const h = src ? b.handle(c.source, c.short || src.name) : null;
    const reset = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn curve-reset', c.reset || 'Straight'));
    reset.type = 'button';
    reset.dataset.action = ACTION_CURVE_RESET;
    reset.dataset.index = String(k);
    const side = row('lfo-side curve-side', [name, h, reset]);
    const top = W.el('div', 'lfo-top');
    const drawBox = W.el('div', 'lfo-draw');
    drawBox.append(kit.el, editor.el);
    top.append(side, drawBox);
    const axis = W.el('div', 'mz-row curve-axis');
    axis.append(W.el('span', 'curve-low', c.low || ''), W.el('span', 'curve-across', c.across || ''), W.el('span', 'curve-high', c.high || ''));
    page.append(top, axis);
    lfoPages.push(page);
    lfoZone.body.append(page);
    // The Note zone's button: a small picture of this curve.
    const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn note-curve-btn'));
    btn.type = 'button';
    btn.dataset.action = ACTION_BAND_TAB;
    btn.dataset.zone = 'lfo';
    btn.dataset.id = String(curveFirst + k);
    btn.dataset.hint = 'curve.open|' + c.name;
    btn.setAttribute('aria-label', c.name);
    tabButtons.push(btn);
    let key = '';
    curveButtons[k] = {
      btn,
      draw: (t) => {
        const shape = (t.curves && t.curves[k]) || { points: [] };
        const next = JSON.stringify(shape.points);
        if (next === key) return;
        key = next;
        btn.replaceChildren(shapeIcon(shape));
      },
    };
    b.lfoUpdaters.push((t) => curveButtons[k].draw(t));
    b.all.push((t) => curveButtons[k].draw(t));
  });

  // ------------------------------------------------------------------ what a note brings
  const noteZone = zone('note');
  noteZone.head.append(title('note', 'Note', 'What every played note brings along: how hard it was hit, which key, two random values of its own, and a MIDI keyboard’s pitch bend and mod wheel.'));
  const noteList = W.el('div', 'note-sources');
  for (const id of NOTE_SOURCES) {
    const src = sources.find((s) => s.id === id);
    const h = src ? b.handle(id, src.name) : null;
    if (!h) continue;
    // Velocity and Note: their drawn curve's button beside the handle (format 13).
    const k = curveDefs.findIndex((c) => c.input === id);
    if (k >= 0 && curveButtons[k]) {
      const pair = W.el('div', 'note-src-row');
      pair.append(h, curveButtons[k].btn);
      noteList.append(pair);
    } else noteList.append(h);
  }
  // A source the Defs gained later, that no zone shows, still gets its handle here.
  const shown = new Set([...NOTE_SOURCES, ...envGroups.map((g) => g.id), ...lfoGroups.map((g) => g.id), ...rndGroups.map((g) => g.id), ...curveDefs.map((c) => c.source)]);
  for (const s of sources) {
    if (shown.has(s.id) || /^macro\d+$/.test(s.id)) continue;
    const h = b.handle(s.id, s.name);
    if (h) noteList.append(h);
  }
  const voice = b.group('voice');
  /** @type {Set<ParamDef>} */
  const voiceUsed = new Set();
  noteZone.body.append(noteList, row('mz-row', voice ? b.controls(voice, ['velocity'], voiceUsed) : []));

  // ------------------------------------------------------------------ voicing
  const voiceZone = zone('voice');
  voiceZone.head.append(title('voice', 'Voicing', 'How notes are played: many at once or one at a time, how many voices, which envelope shapes the volume, the pitch bend range and glide.'));
  if (voice) {
    const pick = (/** @type {string} */ k) => { const d = byId['voice.' + k]; if (d) voiceUsed.add(d); return d; };
    const mode = pick('mode');
    const ampEnv = pick('ampEnv');
    const glideMode = pick('glideMode');
    const noGlide = (/** @type {Track} */ t) => (t.params['voice.glide'] || 0) < 0.5;
    const polyOnly = { voices: { dim: (/** @type {Track} */ t) => Math.round(t.params['voice.mode'] || 0) !== 0 } };
    const modeRow = row('mz-row voice-row', [
      mode ? b.choice(mode, { caption: true, list: false, width: '4.2rem' }) : null,
      ...b.controls(voice, ['voices'], voiceUsed, polyOnly),
    ]);
    for (const k of ['glide', 'glideCurve', 'level', 'quality']) pick(k);
    // The rest of the voice params (the pitch bend range) sit beside the volume envelope.
    const rest = voice.params.filter((d) => !voiceUsed.has(d));
    voiceZone.body.append(
      modeRow,
      row('mz-row voice-row', [ampEnv ? b.choice(ampEnv, { caption: true, list: false, width: '4.2rem' }) : null, ...rest.map((d) => b.control(d))]),
      // Item 130: glide lives here with the other voicing controls (it had a strip of its own in the
      // window's foot): its time, its bend and when it glides.
      row('mz-row voice-row voice-glide', [
        W.el('span', 'voice-cap', 'Glide'),
        byId['voice.glide'] ? b.knob(byId['voice.glide'], 'sm', { label: 'Time' }) : null,
        byId['voice.glideCurve'] ? b.knob(byId['voice.glideCurve'], 'sm', { dim: noGlide, label: 'Bend' }) : null,
        glideMode ? b.choice(glideMode, { caption: 'When', list: false, width: '4rem' }, { dim: noGlide }) : null,
      ]),
    );
  }

  root.append(macros.el, envZone.el, lfoZone.el, noteZone.el, voiceZone.el);

  // ------------------------------------------------------------------ the LFO shape list
  /**
   * A small picture of an LFO shape for the shape list.
   * @param {{points: any[]}} shape
   * @returns {SVGElement}
   */
  function shapeIcon(shape) {
    const n = 24;
    let d = '';
    for (let i = 0; i <= n; i++) d += (i ? 'L' : 'M') + ((i / n) * 30 + 1).toFixed(1) + ' ' + (13 - lfoValueAt(/** @type {any} */ (shape), i / n) * 12).toFixed(1);
    const icon = W.svg('svg', { class: 'shape-icon', viewBox: '0 0 32 14', 'aria-hidden': 'true' });
    icon.append(W.svg('path', { d }));
    return icon;
  }

  const pop = W.el('div', 'seq-menu-pop lfo-shape-pop');
  pop.hidden = true;
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet lfo-shape-sheet');
  const sheetTitle = W.el('p', 'menu-title');
  const builtIn = W.el('div', 'shape-grid');
  const built = (defs.synth.lfoShapes || []).map((sh) => {
    const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'shape-item'));
    btn.type = 'button';
    btn.dataset.action = ACTION_LFO_SHAPE_LOAD;
    btn.dataset.shape = sh.id;
    btn.dataset.hint = 'Put this shape into the LFO (one undo step)';
    btn.append(shapeIcon(sh), W.el('span', 'shape-name', sh.name));
    builtIn.append(btn);
    return btn;
  });
  const ownTitle = W.el('p', 'menu-title', 'My shapes');
  const ownGrid = W.el('div', 'shape-grid');
  const ownNote = W.el('p', 'menu-note', 'Shapes you save are kept in this browser, for every song.');
  const save = /** @type {HTMLButtonElement} */ (W.el('button', 'menu-item', 'Save this LFO’s shape to My shapes'));
  save.type = 'button';
  save.dataset.action = ACTION_LFO_SHAPE_SAVE;
  sheet.append(sheetTitle, builtIn, W.el('div', 'menu-rule'), ownTitle, ownGrid, ownNote, save);
  pop.append(backdrop, sheet);
  let ownKey = '';

  /**
   * @param {UiState} ui
   * @returns {void}
   */
  function drawShapeMenu(ui) {
    const su = ui.synthUi;
    const index = su ? su.lfoMenu : -1;
    pop.hidden = index < 0;
    if (index < 0) return;
    W.setText(sheetTitle, 'LFO ' + (index + 1) + ' · shapes');
    for (const btn of built) btn.dataset.index = String(index);
    save.dataset.index = String(index);
    const own = (su && su.myShapes) || [];
    const key = own.map((/** @type {any} */ s) => s.id).join('|') + '#' + index;
    if (key !== ownKey) {
      ownKey = key;
      ownGrid.replaceChildren(...own.map((/** @type {any} */ sh) => {
        const cell = W.el('div', 'shape-own');
        const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'shape-item'));
        btn.type = 'button';
        btn.dataset.action = ACTION_LFO_SHAPE_LOAD;
        btn.dataset.shape = sh.id;
        btn.dataset.own = '1';
        btn.dataset.index = String(index);
        btn.append(shapeIcon(sh), W.el('span', 'shape-name', sh.name));
        const x = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn', '×'));
        x.type = 'button';
        x.dataset.action = ACTION_LFO_SHAPE_DROP;
        x.dataset.shape = sh.id;
        x.dataset.hint = 'Remove this shape from My shapes';
        cell.append(btn, x);
        return cell;
      }));
    }
    ownGrid.hidden = own.length === 0;
    W.setText(ownNote, own.length ? 'Kept in this browser, for every song.' : 'None yet. Shapes you save are kept in this browser, for every song.');
    // Beside the button it was opened from; above when there is no room below.
    const anchor = root.querySelector('.lfo-page:not([hidden]) .lfo-shapes-btn');
    if (anchor) {
      const a = anchor.getBoundingClientRect();
      const box = sheet.getBoundingClientRect();
      const below = a.bottom + 2 + box.height <= window.innerHeight - 4;
      sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, a.left)) + 'px';
      sheet.style.top = (below ? a.bottom + 2 : Math.max(4, a.top - 2 - box.height)) + 'px';
    }
  }

  // ------------------------------------------------------------------ the small menus (item 134)
  // An envelope's or an LFO's own menu, opened by its ⋯ (or a right click on its picture). It holds
  // the settings that are not on the face: real controls, so they work like any other.
  const bandPop = W.el('div', 'seq-menu-pop band-menu-pop');
  bandPop.hidden = true;
  const bandBackdrop = W.el('div', 'choice-backdrop');
  bandBackdrop.dataset.action = ACTION_CANCEL;
  const bandSheet = W.el('div', 'menu-sheet band-menu-sheet');
  const bandTitle = W.el('p', 'menu-title');
  bandSheet.append(bandTitle, ...bandMenus.values());
  bandPop.append(bandBackdrop, bandSheet);
  const menusRoot = W.el('div', 'band-floats');
  menusRoot.append(pop, bandPop);

  /**
   * @param {UiState} ui
   * @returns {void}
   */
  function drawBandMenu(ui) {
    const key = (ui.synthUi && /** @type {any} */ (ui.synthUi).bandMenu) || '';
    const open = !!key && bandMenus.has(key);
    bandPop.hidden = !open;
    for (const [k, m] of bandMenus) m.hidden = k !== key;
    if (!open) return;
    const [kind, n] = key.split(':');
    W.setText(bandTitle, (kind === 'env' ? 'Env ' : 'LFO ') + (Number(n) + 1));
    const anchor = root.querySelector('[data-menu="' + key + '"]');
    if (anchor) {
      const a = anchor.getBoundingClientRect();
      const box = bandSheet.getBoundingClientRect();
      const below = a.bottom + 2 + box.height <= window.innerHeight - 4;
      bandSheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, a.right - box.width)) + 'px';
      bandSheet.style.top = (below ? a.bottom + 2 : Math.max(4, a.top - 2 - box.height)) + 'px';
    }
  }

  const zones = [macros, envZone, lfoZone, noteZone, voiceZone];

  return {
    el: root,
    menus: menusRoot,
    update(t, ui) {
      const su = ui.synthUi || { bandZone: '' };
      const lfoTab = Math.min(lfoPages.length - 1, Math.max(0, ui.lfoTab));
      const envTab = Math.min(envPages.length - 1, Math.max(0, ui.envTab));
      envPages.forEach((p, i) => { p.hidden = i !== envTab; });
      lfoPages.forEach((p, i) => { p.hidden = i !== lfoTab; });
      envTabs.forEach((x, i) => W.setClass(x.el, 'is-selected', i === envTab));
      lfoTabs.forEach((x, i) => W.setClass(x.el, 'is-selected', i === lfoTab));
      curveButtons.forEach((x, k) => W.setClass(x.btn, 'is-selected', curveFirst + k === lfoTab));
      // Kept in its place on the other envelopes, so the tabs never move under the pointer (item 51).
      W.setClass(volumeTag, 'is-unseen', envTab !== Math.round(t.params['voice.ampEnv'] || 0));
      for (const z of zones) W.setClass(z.el, 'is-open', su.bandZone === z.el.dataset.zone);
      W.setClass(root, 'has-open', !!su.bandZone);
      // A handle is being dragged: the zone that lies over the page lets the page through.
      W.setClass(root, 'is-dragging', !!ui.modDrag);
      drawShapeMenu(ui);
      drawBandMenu(ui);
    },
    setFold(folded) {
      const v = folded ? '1' : '';
      for (const btn of tabButtons) if (btn.dataset.fold !== v) btn.dataset.fold = v;
    },
  };
}
