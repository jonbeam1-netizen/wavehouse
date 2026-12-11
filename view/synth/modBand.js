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
} from '../../input/actions.js';

/** @typedef {import('../widgets/dom.js').ParamDef} ParamDef */
/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../uiState.js').UiState} UiState */
/** @typedef {import('./layout.js').Group} Group */
/** @typedef {import('./binder.js').Binder} Binder */

/** The sources a played note brings, in the order the Note zone lists them (those the Defs have). */
const NOTE_SOURCES = ['vel', 'note', 'rand', 'rand2', 'bend', 'modwheel'];

/**
 * @param {Binder} b
 * @returns {{el: HTMLElement, menus: HTMLElement, glide: HTMLElement,
 *            update: (t: Track, ui: UiState) => void, setFold: (folded: boolean) => void}}
 *          menus: the LFO shape list (it floats; the window keeps it outside anything that clips);
 *          glide: the glide controls for the window's foot strip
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
  envGroups.forEach((g, i) => {
    const page = W.el('div', 'env-page');
    const display = W.createEnvelope();
    const say = 'Drag the attack, decay or release part up or down to bend it. Double-click to make it straight.';
    display.el.dataset.hint = say;
    display.el.dataset.hint = say;
    const p = (/** @type {string} */ k) => g.id + '.' + k;
    const srcIndex = sources.findIndex((s) => s.id === g.id);
    let level = /** @type {number|null} */ (null);
    /** @param {Track} t @param {UiState} ui */
    const draw = (t, ui) => {
      const h = ui.synthUi && ui.synthUi.envHover;
      display.update({
        attack: t.params[p('attack')] || 0, hold: t.params[p('hold')] || 0, decay: t.params[p('decay')] || 0,
        sustain: t.params[p('sustain')] || 0, release: t.params[p('release')] || 0,
        attackCurve: t.params[p('attackCurve')] || 0, decayCurve: t.params[p('decayCurve')] || 0,
        releaseCurve: t.params[p('releaseCurve')] || 0, level,
        loop: (t.params[p('loop')] || 0) >= 0.5,
        hover: h && h.env === g.id ? h.stage : '',
      });
    };
    b.bindGroup(g.id, draw);
    b.lfoUpdaters.push(draw);
    b.liveUpdaters.push((t, ui, s) => {
      if (ui.envTab !== i) return;
      const next = srcIndex >= 0 && s.length ? s[srcIndex] : null;
      if (next === level || (next !== null && level !== null && Math.abs(next - level) < 0.004)) return;
      level = next;
      draw(t, ui);
    });
    // The bends are dragged on the curve itself (input/surfaces/envShape.js).
    b.surfaces.push({
      name: 'envShape', element: display.canvas,
      hit: (x, y) => {
        const h = display.hit(x, y);
        // The height of the pointer and of the picture, both in the picture's own pixels, so a
        // bend drag covers the same share of the picture at any scale of the window.
        return { scope: b.state.scope, env: g.id, stage: h ? h.stage : '', bend: h ? h.bend : 0, param: h ? p(h.stage + 'Curve') : '', y: display.local(x, y).y, height: display.size().h || 60 };
      },
    });
    /** @type {Set<ParamDef>} */
    const used = new Set();
    const times = row('mz-row', b.controls(g, ['attack', 'hold', 'decay', 'sustain', 'release'], used));
    const bends = row('env-bends', [
      ...b.controls(g, ['attackCurve', 'decayCurve', 'releaseCurve'], used, {
        attackCurve: { label: 'A bend' }, decayCurve: { label: 'D bend' }, releaseCurve: { label: 'R bend' },
      }),
      ...b.controls(g, ['loop'], used),
    ]);
    const top = W.el('div', 'env-top');
    top.append(display.el, bends);
    page.append(top, times);
    const rest = g.params.filter((d) => !used.has(d));
    if (rest.length) page.append(row('mz-row', rest.map((d) => b.control(d))));
    envPages.push(page);
    envZone.body.append(page);
  });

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
  lfoGroups.forEach((g, i) => {
    const page = W.el('div', 'lfo-page');
    const editor = W.createLfoEditor({ scope: '', index: i, gridX: drawCfg.lfoGrid, gridY: 4 });
    const kit = shapeTools('l' + i, i, false, drawCfg.lfoGrid);
    /** What the drawing strip says now; hit() hands it to the input layer with every press. */
    let drawing = { tool: 'point', grid: drawCfg.lfoGrid, snap: false };
    const clock = createLfoClock();
    let phase = /** @type {number|null} */ (null);
    const srcIndex = sources.findIndex((s) => s.id === g.id);
    /** @param {Track} t @param {UiState} ui */
    const paint = (t, ui) => {
      const h = ui.lfoHover && !ui.lfoHover.curve && ui.lfoHover.index === i ? ui.lfoHover : null;
      drawing = kit.state(ui);
      editor.update({ shape: t.lfos[i] || { points: [] }, hover: h, phase, tool: drawing.tool, grid: drawing.grid, cell: h && typeof h.cell === 'number' ? h.cell : -1 });
    };
    b.lfoUpdaters.push(paint, (t, ui) => kit.update(ui));
    b.all.push(paint, (t, ui) => kit.update(ui));
    const id = (/** @type {string} */ k) => g.id + '.' + k;
    const syncOn = (/** @type {Track} */ t) => t.params[id('sync')] >= 0.5;
    b.liveUpdaters.push((t, ui, s, at, bpm) => {
      if (ui.lfoTab !== i) return;
      const beatsIdx = Math.round(t.params[id('beats')] || 0);
      const next = clock.step({
        shape: t.lfos[i] || { points: [] }, value: srcIndex >= 0 && s.length ? s[srcIndex] : null,
        polarity: Math.round(t.params[id('polarity')] || 0), rate: b.liveVals.get(id('rate')) || t.params[id('rate')] || 1,
        sync: syncOn(t), beats: b.lfoSyncBeats[beatsIdx] || 1, bpm, now: at,
      });
      if (next === phase) return;
      phase = next;
      paint(t, ui);
    });
    // The editor's scope is the track, set when the window is shown (the input layer reads it from
    // hit()), and so are the tool, grid and snap of the drawing strip (batch 5a).
    b.surfaces.push({ name: 'lfoShape', element: editor.canvas, hit: (x, y) => Object.assign(editor.hit(x, y), { scope: b.state.scope }, drawing) });
    const shapes = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn lfo-shapes-btn', 'Shapes ▾'));
    shapes.type = 'button';
    shapes.dataset.action = ACTION_LFO_MENU;
    shapes.dataset.index = String(i);
    shapes.dataset.hint = 'Load one of our shapes or one of your own into this LFO, or save this one';
    /** @type {Set<ParamDef>} */
    const used = new Set();
    const pick = (/** @type {string} */ k) => { const d = byId[id(k)]; if (d) used.add(d); return d; };
    const mode = pick('mode');
    const polarity = pick('polarity');
    const sync = pick('sync');
    const shared = pick('shared');
    const side = row('lfo-side', [
      shapes,
      mode ? b.choice(mode, { list: false }) : null,
      polarity ? b.choice(polarity, { list: false }) : null,
      sync ? b.toggle(sync, 'pill') : null,
      shared ? b.toggle(shared, 'pill') : null,
    ]);
    const beats = pick('beats');
    // Rate means nothing while the LFO follows the tempo, and the length nothing while it does not.
    const speed = row('mz-row', [
      ...b.controls(g, ['rate'], used, { rate: { dim: syncOn } }),
      beats ? b.choice(beats, { caption: true, compact: true, list: true, width: '5rem' }, { dim: (t) => !syncOn(t) }) : null,
      ...b.controls(g, ['phase', 'delay', 'rise', 'smooth'], used),
    ]);
    const top = W.el('div', 'lfo-top');
    // The editor with its drawing strip over it (batch 5a).
    const drawBox = W.el('div', 'lfo-draw');
    drawBox.append(kit.el, editor.el);
    top.append(side, drawBox);
    page.append(top, speed);
    const rest = g.params.filter((d) => !used.has(d));
    if (rest.length) page.append(row('mz-row', rest.map((d) => b.control(d))));
    lfoPages.push(page);
    lfoZone.body.append(page);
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
  voiceZone.head.append(title('voice', 'Voicing', 'How notes are played: many at once or one at a time, how many voices, which envelope shapes the volume.'));
  const glide = W.el('div', 'foot-glide');
  if (voice) {
    const pick = (/** @type {string} */ k) => { const d = byId['voice.' + k]; if (d) voiceUsed.add(d); return d; };
    const mode = pick('mode');
    const ampEnv = pick('ampEnv');
    const glideMode = pick('glideMode');
    const noGlide = (/** @type {Track} */ t) => (t.params['voice.glide'] || 0) < 0.5;
    const polyOnly = { voices: { dim: (/** @type {Track} */ t) => Math.round(t.params['voice.mode'] || 0) !== 0 } };
    voiceZone.body.append(
      row('mz-row voice-row', [
        mode ? b.choice(mode, { caption: true, list: false, width: '4.2rem' }) : null,
        ...b.controls(voice, ['voices'], voiceUsed, polyOnly),
      ]),
      row('mz-row voice-row', [ampEnv ? b.choice(ampEnv, { caption: true, list: false, width: '4.2rem' }) : null]),
      // The glide controls once more, for when the window is too low for its foot strip.
      row('mz-row voice-row voice-glide', [
        byId['voice.glide'] ? b.knob(byId['voice.glide'], 'sm') : null,
        byId['voice.glideCurve'] ? b.knob(byId['voice.glideCurve'], 'sm', { dim: noGlide }) : null,
        glideMode ? b.choice(glideMode, { caption: true, list: false, width: '4.2rem' }, { dim: noGlide }) : null,
      ]),
    );
    // The foot strip's glide: the same params, in the place a hand looks for them.
    glide.append(
      W.el('span', 'foot-cap', 'Glide'),
      ...(byId['voice.glide'] ? [b.knob(byId['voice.glide'], 'sm', { label: 'Time' })] : []),
      ...(byId['voice.glideCurve'] ? [b.knob(byId['voice.glideCurve'], 'sm', { dim: noGlide, label: 'Bend' })] : []),
      ...(glideMode ? [b.choice(glideMode, { caption: 'When', list: false, width: '4.2rem' }, { dim: noGlide })] : []),
    );
    for (const k of ['glide', 'glideCurve', 'level', 'quality']) pick(k);
    const rest = voice.params.filter((d) => !voiceUsed.has(d));
    if (rest.length) voiceZone.body.append(row('mz-row voice-row', rest.map((d) => b.control(d))));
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

  const zones = [macros, envZone, lfoZone, noteZone, voiceZone];

  return {
    el: root,
    menus: pop,
    glide,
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
    },
    setFold(folded) {
      const v = folded ? '1' : '';
      for (const btn of tabButtons) if (btn.dataset.fold !== v) btn.dataset.fold = v;
    },
  };
}
