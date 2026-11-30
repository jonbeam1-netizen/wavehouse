// The control gallery: every control of the kit on the real look, fed by made-up params, laid out
// as a believable slice of the synth panel plus a mock top bar, a mixer and a board of every
// state. It handles the actions itself with a tiny local state (no store, no engine, no sound),
// so the controls really move. A test page, not part of the game.

import * as W from '../../view/widgets/index.js';
import { startInput } from '../../input/input.js';
import { toNorm, fromNorm, lfoValueAt, clamp, defaultOf } from '../../input/paramMath.js';
import { SYNTH, SONG, TRACKS, TRACK_COLOR_NAMES } from './mockDefs.js';
import { tableFrames } from './mockWaves.js';
import { PLAYTEST, PLAYTEST_DATE } from '../../version.js';

/** @typedef {import('../../view/widgets/dom.js').ParamDef} ParamDef */
/** @typedef {{points: {x: number, y: number, curve: number}[]}} LfoShape */

const { el, group } = W;

/** The synth on show belongs to this (made-up) track. */
const SYNTH_SCOPE = 't3';
/** State board controls use this scope; their defs are copies with ids of their own. */
const STATE_SCOPE = 'board';

// ---------------------------------------------------------------- local state

/** @type {Object<string, ParamDef>} defs of the state board's controls, by id */
const BOARD_DEFS = {};

const S = {
  /** @type {Map<string, number>} scope|param -> value */
  values: new Map(),
  /** the scope|param being dragged */
  active: '',
  /** the scope|param whose drop list is open */
  open: '',
  /** @type {Object<string, string>} tab group -> selected id */
  tabs: { env: 'env2', lfo: 'lfo1', mode: 'pattern', lfomode: 'free', view1: 'table', view2: 'wave', view3: 'table' },
  /** @type {Map<string, LfoShape>} scope|lfo index -> shape */
  shapes: new Map(),
  /** @type {{scope: string, index: number, part: string, at: number}|null} */
  lfoHover: null,
  /** @type {{id: string, source: string, target: {scope: string, param: string}, amount: number}[]} */
  mods: [
    { id: 'm1', source: 'lfo1', target: { scope: SYNTH_SCOPE, param: 'filter1.cutoff' }, amount: 0.3 },
    { id: 'm2', source: 'env2', target: { scope: SYNTH_SCOPE, param: 'osc1.pos' }, amount: 0.55 },
    { id: 'm3', source: 'macro1', target: { scope: SYNTH_SCOPE, param: 'filter1.reso' }, amount: 0.4 },
    { id: 'm4', source: 'lfo2', target: { scope: SYNTH_SCOPE, param: 'osc2.pan' }, amount: -0.25 },
  ],
  /** @type {any} the modDrag action in progress */
  modDrag: null,
  /** @type {Set<number>} */
  held: new Set(),
  pcBase: 48,
  playing: false,
  loop: true,
  /** time a note last started and stopped (ms), for the fake envelopes */
  noteOnAt: -1e9,
  noteOffAt: -1e9,
  /** @type {{at: number, text: string, action: any}[]} */
  log: [],
  /** fake LFO phases, 0..1 */
  phases: [0, 0, 0, 0],
  songStep: 0,
};

/**
 * @param {string} scope
 * @param {string} param
 * @returns {string}
 */
function key(scope, param) { return scope + '|' + param; }

/**
 * The def of a param in a scope.
 * @param {string} scope
 * @param {string} param
 * @returns {ParamDef}
 */
function defOf(scope, param) {
  if (scope === 'song') return /** @type {any} */ (SONG)[param];
  if (scope === STATE_SCOPE) return BOARD_DEFS[param];
  return SYNTH.byId[param] || /** @type {any} */ (SONG)[param];
}

/**
 * @param {string} scope
 * @param {string} param
 * @returns {number}
 */
function val(scope, param) {
  const v = S.values.get(key(scope, param));
  if (v !== undefined) return v;
  const d = defOf(scope, param);
  return d ? defaultOf(d) : 0;
}

/**
 * @param {number} index
 * @returns {LfoShape}
 */
function shapeOf(index) {
  const k = key(SYNTH_SCOPE, String(index));
  let s = S.shapes.get(k);
  if (!s) {
    const presets = [
      [{ x: 0, y: 0, curve: 0 }, { x: 0.5, y: 1, curve: 0.45 }, { x: 1, y: 0, curve: 0 }],
      [{ x: 0, y: 1, curve: 0.6 }, { x: 1, y: 0, curve: 0 }],
      [{ x: 0, y: 0.5, curve: -0.5 }, { x: 0.25, y: 1, curve: 0.5 }, { x: 0.5, y: 0.5, curve: -0.5 }, { x: 0.75, y: 0, curve: 0.5 }, { x: 1, y: 0.5, curve: 0 }],
      [{ x: 0, y: 0.2, curve: 0 }, { x: 0.12, y: 0.95, curve: -0.6 }, { x: 0.62, y: 0.35, curve: 0.3 }, { x: 1, y: 0.2, curve: 0 }],
    ];
    s = { points: presets[index % presets.length] };
    S.shapes.set(k, s);
  }
  return s;
}

// ---------------------------------------------------------------- the fake sound

/**
 * What a modulation source puts out now, 0..1 (made up; the engine does this for real).
 * @param {string} id
 * @param {number} now
 * @returns {number}
 */
function sourceOut(id, now) {
  if (id.startsWith('lfo')) {
    const i = Number(id.slice(3)) - 1;
    return lfoValueAt(shapeOf(i), S.phases[i]);
  }
  if (id.startsWith('macro')) return val(SYNTH_SCOPE, id);
  if (id === 'env2' || id === 'env3') {
    const a = Math.max(1, val(SYNTH_SCOPE, id + '.attack'));
    const d = Math.max(1, val(SYNTH_SCOPE, id + '.decay'));
    const s = val(SYNTH_SCOPE, id + '.sustain');
    const r = Math.max(1, val(SYNTH_SCOPE, id + '.release'));
    const t = now - S.noteOnAt;
    const level = t < a ? t / a : s + (1 - s) * Math.exp(-(t - a) / (d / 4));
    if (S.held.size) return level;
    const since = now - S.noteOffAt;
    return since < 0 ? 0 : Math.max(0, Math.min(level, s) * Math.exp(-since / (r / 4)));
  }
  if (id === 'vel') return S.held.size ? 0.8 : 0;
  if (id === 'note') return S.held.size ? (Math.max(...S.held) - 36) / 60 : 0;
  if (id === 'random') return (Math.sin(Math.floor(now / 250) * 12.9898) * 43758.5453) % 1 * 0.5 + 0.5;
  return 0;
}

/**
 * The mod on a knob (the sum of every source's depth), or null.
 * @param {string} scope
 * @param {string} param
 * @returns {number|null}
 */
function modDepth(scope, param) {
  let sum = 0;
  let any = false;
  for (const m of S.mods) if (m.target.scope === scope && m.target.param === param) { sum += m.amount; any = true; }
  return any ? clamp(sum, -1, 1) : null;
}

/**
 * Where the modulation has a knob's value now, or null.
 * @param {string} scope
 * @param {string} param
 * @param {number} now
 * @returns {number|null}
 */
function liveValue(scope, param, now) {
  const def = defOf(scope, param);
  let n = toNorm(val(scope, param), def);
  let any = false;
  for (const m of S.mods) {
    if (m.target.scope !== scope || m.target.param !== param) continue;
    any = true;
    n += m.amount * sourceOut(m.source, now);
  }
  return any ? fromNorm(clamp(n, 0, 1), def) : null;
}

// ---------------------------------------------------------------- binding widgets to state

/** @type {{update: (now: number) => void, live: () => boolean}[]} */
const bindings = [];

/**
 * Remembers how to update a widget from the local state.
 * @param {(now: number) => void} update
 * @param {boolean|(() => boolean)} [live]  also update on every frame (moving things)
 * @returns {void}
 */
function bind(update, live) {
  bindings.push({ update, live: typeof live === 'function' ? live : () => !!live });
}

/**
 * Is this param's section switched off (its ".on" toggle is 0)?
 * @param {string} scope
 * @param {string} param
 * @returns {boolean}
 */
function sectionOff(scope, param) {
  const on = param.split('.')[0] + '.on';
  return !!defOf(scope, on) && param !== on && val(scope, on) < 0.5;
}

/**
 * A knob bound to a synth param.
 * @param {string} param
 * @param {{size?: 'sm'|'md'|'lg', label?: string, scope?: string}} [opts]
 * @returns {HTMLElement}
 */
function knob(param, opts) {
  const scope = (opts && opts.scope) || SYNTH_SCOPE;
  const def = defOf(scope, param);
  const w = W.createKnob({ def, scope, size: (opts && opts.size) || 'md', label: opts && opts.label });
  const k = key(scope, param);
  bind((now) => {
    const md = S.modDrag;
    w.update({
      value: val(scope, param),
      mod: modDepth(scope, param),
      live: liveValue(scope, param, now),
      active: S.active === k,
      dropReady: !!md && !!def.mod,
      drop: !!md && !!md.over && md.over.scope === scope && md.over.param === param,
      off: sectionOff(scope, param),
    });
  }, () => modDepth(scope, param) !== null || !!S.modDrag);
  return w.el;
}

/**
 * A choice bound to a param.
 * @param {string} param
 * @param {{scope?: string, label?: string, width?: string, list?: boolean}} [opts]
 * @returns {HTMLElement}
 */
function choice(param, opts) {
  const scope = (opts && opts.scope) || SYNTH_SCOPE;
  const w = W.createChoice({ def: defOf(scope, param), scope, label: opts && opts.label, width: opts && opts.width, list: opts && opts.list });
  bind(() => w.update({ value: val(scope, param), open: S.open === key(scope, param), off: sectionOff(scope, param) }));
  return w.el;
}

/**
 * A toggle bound to a param.
 * @param {string} param
 * @param {{scope?: string, look?: 'power'|'pill'|'square', label?: string, tone?: 'mute'|'solo'}} [opts]
 * @returns {{el: HTMLElement}}
 */
function toggle(param, opts) {
  const scope = (opts && opts.scope) || SYNTH_SCOPE;
  const w = W.createToggle({ def: defOf(scope, param), scope, look: (opts && opts.look) || 'pill', label: opts && opts.label, tone: opts && opts.tone });
  bind(() => w.update({ value: val(scope, param) }));
  return w;
}

/**
 * A tab strip bound to a tab group.
 * @param {string} groupId
 * @param {{id: string, label: string}[]} tabs
 * @param {'line'|'segment'} [look]
 * @returns {HTMLElement}
 */
function tabs(groupId, tabs, look) {
  const w = W.createTabs({ group: groupId, tabs, look });
  bind(() => w.update({ selected: S.tabs[groupId] }));
  return w.el;
}

/**
 * A grid of knobs.
 * @param {number} cols
 * @param {HTMLElement[]} children
 * @returns {HTMLElement}
 */
function knobGrid(cols, children) {
  const g = group('knob-grid', children);
  g.style.setProperty('--cols', String(cols));
  return g;
}

// ---------------------------------------------------------------- the top bar

/**
 * A small SVG icon.
 * @param {string} d   path data in a 16 x 16 box
 * @returns {SVGElement}
 */
function icon(d) {
  const s = W.svg('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' });
  s.append(W.svg('path', { d }));
  return s;
}

/**
 * An icon button with a data-action.
 * @param {string} action
 * @param {string} label
 * @param {string} path
 * @returns {HTMLElement}
 */
function iconButton(action, label, path) {
  const b = /** @type {HTMLButtonElement} */ (el('button', 'tbtn'));
  b.type = 'button';
  b.dataset.action = action;
  b.setAttribute('aria-label', label);
  b.title = label;
  b.append(icon(path));
  return b;
}

/** @returns {HTMLElement} */
function buildTopBar() {
  const bar = el('header', 'topbar');

  const brand = el('div', 'brand');
  const mark = W.svg('svg', { class: 'brand-mark', viewBox: '0 0 20 20', 'aria-hidden': 'true' });
  mark.append(W.svg('rect', { x: 1, y: 1, width: 18, height: 18, rx: 4 }), W.svg('path', { d: 'M4 11.5c1.6-5 3.2-5 4.8 0s3.2 5 4.8 0' }));
  const words = el('span', 'brand-words');
  const version = el('span', 'version-tag', 'Play-test ' + PLAYTEST);
  version.title = 'Play-test ' + PLAYTEST + ', ' + PLAYTEST_DATE;
  words.append(el('span', 'brand-name', 'WAVEHOUSE'), version);
  brand.append(mark, words);

  const play = iconButton('playToggle', 'Play / stop (Space)', 'M4.5 2.8v10.4L13 8z');
  const stop = iconButton('stop', 'Stop and go to the start', 'M3.5 3.5h9v9h-9z');
  const loop = iconButton('loopToggle', 'Loop', 'M4 5h6.5V3l3 3-3 3V7H5v3H3V6a1 1 0 0 1 1-1zm8 6H5.5v2l-3-3 3-3v2H11V6h2v4a1 1 0 0 1-1 1z');
  bind(() => { play.classList.toggle('is-on', S.playing); loop.classList.toggle('is-lit', S.loop); });

  const pos = el('div', 'readout');
  const posText = el('span', 'readout-value');
  pos.append(el('span', 'readout-caption', 'Bar'), posText);
  bind(() => {
    const st = Math.floor(S.songStep);
    W.setText(posText, String(Math.floor(st / 16) + 1).padStart(3, '0') + '.' + (Math.floor(st / 4) % 4 + 1) + '.' + (st % 4 + 1));
  }, () => S.playing);

  const tempo = W.createNumberBox({ def: SONG.bpm, scope: 'song', unit: 'BPM', digits: 2 });
  bind(() => tempo.update({ value: val('song', 'bpm'), active: S.active === key('song', 'bpm') }));

  const mode = tabs('mode', [{ id: 'pattern', label: 'Pattern' }, { id: 'song', label: 'Song' }], 'segment');

  const undo = iconButton('undo', 'Undo (Ctrl+Z)', 'M6 3 2 7l4 4V8.5h4a2.5 2.5 0 0 1 0 5H8v2h2a4.5 4.5 0 0 0 0-9H6z');
  const redo = iconButton('redo', 'Redo (Ctrl+Y)', 'M10 3l4 4-4 4V8.5H6a2.5 2.5 0 0 0 0 5h2v2H6a4.5 4.5 0 0 1 0-9h4z');

  const load = el('div', 'readout');
  const loadText = el('span', 'readout-value');
  load.append(el('span', 'readout-caption', 'Voices'), loadText);
  bind(() => {
    const voices = S.held.size * Math.round(val(SYNTH_SCOPE, 'osc1.unison') + val(SYNTH_SCOPE, 'osc2.unison'));
    W.setText(loadText, voices + '  ·  ' + (2 + voices * 0.7).toFixed(0) + '%');
  });

  const master = W.createMeter({ channels: 2, orient: 'h' });
  master.el.style.setProperty('--meter-w', '6rem');
  bind((now) => master.update({ peaks: fakeMaster(now), now }), true);

  const players = el('div', 'players');
  for (const [initial, color, me] of [['J', 2, true], ['M', 6, false], ['R', 9, false]]) {
    const p = el('span', 'player' + (me ? ' is-me' : ''), String(initial));
    p.style.setProperty('--player-color', 'var(--track-' + color + ')');
    p.title = me ? 'You' : 'A friend';
    players.append(p);
  }

  bar.append(
    brand, el('span', 'topbar-sep'),
    group('topbar-group', [play, stop, loop]), pos, tempo.el, mode,
    el('span', 'topbar-spacer'),
    group('topbar-group', [undo, redo]), load, master.el, players,
  );
  return bar;
}

/**
 * A made-up master level.
 * @param {number} now
 * @returns {number[]}
 */
function fakeMaster(now) {
  const notes = S.held.size ? 0.45 + 0.1 * Math.sin(now / 90) : 0;
  const beat = S.playing ? 0.35 * Math.pow(1 - (S.songStep % 4) / 4, 3) + 0.12 : 0;
  const base = notes + beat;
  return [base * (1 + 0.08 * Math.sin(now / 37)), base * (1 + 0.08 * Math.cos(now / 41))];
}

// ---------------------------------------------------------------- the synth panel

/**
 * @param {number} n  1..3
 * @returns {HTMLElement}
 */
function buildOsc(n) {
  const o = 'osc' + n;
  const power = toggle(o + '.on', { look: 'power', label: 'Oscillator ' + 'ABC'[n - 1] + ' on' });
  const table = choice(o + '.table', { width: '8.5rem' });
  const panel = W.createPanel({ title: 'Osc ' + 'ABC'[n - 1], power, tools: [table], className: 'osc' });
  bind(() => panel.update({ on: val(SYNTH_SCOPE, o + '.on') >= 0.5 }));

  const wave = W.createWaveDisplay({ mode: 'stack' });
  bind((now) => {
    const pos = liveValue(SYNTH_SCOPE, o + '.pos', now);
    wave.update({
      frames: tableFrames(Math.round(val(SYNTH_SCOPE, o + '.table'))),
      position: pos !== null ? pos : val(SYNTH_SCOPE, o + '.pos'),
      mode: S.tabs['view' + n] === 'table' ? 'stack' : 'single',
    });
  }, () => modDepth(SYNTH_SCOPE, o + '.pos') !== null);

  const view = tabs('view' + n, [{ id: 'wave', label: '2D' }, { id: 'table', label: '3D' }], 'segment');
  const warp = choice(o + '.warp', { label: 'Warp', list: true, width: '5.5rem' });
  panel.body.append(
    wave.el,
    group('split', [warp, view]),
    knobGrid(5, [
      knob(o + '.pos'), knob(o + '.warpAmt', { label: 'Amount' }), knob(o + '.unison'), knob(o + '.detune'), knob(o + '.blend'),
      knob(o + '.pitch'), knob(o + '.fine'), knob(o + '.phase'), knob(o + '.pan'), knob(o + '.level'),
    ]),
  );
  return panel.el;
}

/** @returns {HTMLElement} */
function buildSubNoise() {
  const panel = W.createPanel({ title: 'Sub · Noise', className: 'subnoise' });
  panel.body.append(
    group('stack', [
      group('split', [toggle('sub.on', { label: 'Sub' }).el, choice('sub.octave', { list: false, width: '2.6rem' })]),
      group('split', [choice('sub.shape', { list: false, width: '4.6rem' }), knob('sub.level', { size: 'sm' })]),
    ]),
    el('div', 'rule'),
    group('stack', [
      group('split', [toggle('noise.on', { label: 'Noise' }).el]),
      group('split', [knob('noise.color', { size: 'sm' }), knob('noise.level', { size: 'sm' })]),
    ]),
  );
  return panel.el;
}

/**
 * @param {number} n  1..2
 * @returns {HTMLElement}
 */
function buildFilter(n) {
  const f = 'filter' + n;
  const power = toggle(f + '.on', { look: 'power', label: 'Filter ' + n + ' on' });
  const panel = W.createPanel({ title: 'Filter ' + n, power, tools: [choice(f + '.type', { width: '5.2rem' })], className: 'filter' });
  bind(() => panel.update({ on: val(SYNTH_SCOPE, f + '.on') >= 0.5 }));
  panel.body.append(
    group('filter-main', [
      knob(f + '.cutoff', { size: 'lg' }),
      knobGrid(2, [knob(f + '.reso'), knob(f + '.drive')]),
    ]),
    knobGrid(3, [knob(f + '.key', { size: 'sm' }), knob(f + '.env', { size: 'sm' }), knob(f + '.mix', { size: 'sm' })]),
  );
  return panel.el;
}

/**
 * An envelope display bound to env params.
 * @param {() => string} prefix  'env1', or the selected tab
 * @returns {HTMLElement}
 */
function envDisplay(prefix) {
  const d = W.createEnvelope();
  bind(() => {
    const p = prefix();
    d.update({
      attack: val(SYNTH_SCOPE, p + '.attack'), hold: val(SYNTH_SCOPE, p + '.hold'), decay: val(SYNTH_SCOPE, p + '.decay'),
      sustain: val(SYNTH_SCOPE, p + '.sustain'), release: val(SYNTH_SCOPE, p + '.release'),
      attackCurve: val(SYNTH_SCOPE, p + '.attackCurve'), decayCurve: val(SYNTH_SCOPE, p + '.decayCurve'), releaseCurve: val(SYNTH_SCOPE, p + '.releaseCurve'),
    });
  });
  return d.el;
}

/** @returns {HTMLElement} */
function buildAmp() {
  const panel = W.createPanel({ title: 'Amp', tag: 'Env 1', className: 'amp' });
  panel.body.append(
    envDisplay(() => 'env1'),
    knobGrid(5, [
      knob('env1.attack'), knob('env1.hold'), knob('env1.decay'), knob('env1.sustain'), knob('env1.release'),
      knob('env1.attackCurve', { size: 'sm' }), knob('env1.decayCurve', { size: 'sm' }), knob('env1.releaseCurve', { size: 'sm' }),
      knob('amp.vel', { size: 'sm' }), knob('amp.volume', { size: 'sm' }),
    ]),
  );
  return panel.el;
}

/** @returns {HTMLElement} */
function buildEnvs() {
  const head = tabs('env', [{ id: 'env2', label: 'Env 2' }, { id: 'env3', label: 'Env 3' }]);
  const panel = W.createPanel({ title: 'Envelopes', tools: [head], className: 'envs' });
  // One set of knobs per tab; only the selected tab's set shows.
  const sets = ['env2', 'env3'].map((p) => {
    const g = knobGrid(4, [
      knob(p + '.attack'), knob(p + '.decay'), knob(p + '.sustain'), knob(p + '.release'),
      knob(p + '.hold', { size: 'sm' }), knob(p + '.attackCurve', { size: 'sm' }), knob(p + '.decayCurve', { size: 'sm' }), knob(p + '.releaseCurve', { size: 'sm' }),
    ]);
    bind(() => { g.hidden = S.tabs.env !== p; });
    return g;
  });
  panel.body.append(envDisplay(() => S.tabs.env), ...sets);
  return panel.el;
}

/** @type {{update: Function, canvas: HTMLCanvasElement, hit: Function}[]} */
const lfoEditors = [];

/** @returns {HTMLElement} */
function buildLfo() {
  const head = tabs('lfo', [1, 2, 3, 4].map((i) => ({ id: 'lfo' + i, label: 'LFO ' + i })));
  const panel = W.createPanel({ title: 'LFO', tools: [head], className: 'lfo' });
  /** @type {HTMLElement[]} */
  const pages = [];
  for (let i = 0; i < 4; i++) {
    const p = 'lfo' + (i + 1);
    const editor = W.createLfoEditor({ scope: SYNTH_SCOPE, index: i, gridX: 8, gridY: 4 });
    lfoEditors.push(editor);
    bind(() => {
      const h = S.lfoHover && S.lfoHover.index === i ? S.lfoHover : null;
      editor.update({ shape: shapeOf(i), hover: h, phase: S.phases[i] });
    }, () => S.tabs.lfo === p);
    const page = el('div', 'lfo-page');
    page.append(
      editor.el,
      group('lfo-controls', [
        group('stack', [
          tabs('lfomode', [{ id: 'free', label: 'Free' }, { id: 'sync', label: 'Sync' }, { id: 'env', label: 'Env' }], 'segment'),
          choice(p + '.sync', { list: true, width: '4.6rem' }),
        ]),
        knobGrid(4, [knob(p + '.rate'), knob(p + '.smooth'), knob(p + '.phase'), knob(p + '.delay')]),
      ]),
    );
    bind(() => { page.hidden = S.tabs.lfo !== p; });
    pages.push(page);
  }
  panel.body.append(...pages);
  return panel.el;
}

/** @returns {HTMLElement} */
function buildMacros() {
  const panel = W.createPanel({ title: 'Macros', className: 'macros' });
  panel.body.append(knobGrid(2, [1, 2, 3, 4].map((i) => knob('macro' + i, { size: 'lg' }))));
  return panel.el;
}

/**
 * A section's name as shown: 'osc1' -> 'Osc A', 'filter2' -> 'Filter 2'.
 * @param {string} groupId
 * @returns {string}
 */
function sectionName(groupId) {
  const m = /^([a-z]+)(\d*)$/.exec(groupId);
  if (!m) return groupId;
  if (m[1] === 'osc') return 'Osc ' + 'ABC'[Number(m[2]) - 1];
  const word = m[1] === 'lfo' ? 'LFO' : m[1][0].toUpperCase() + m[1].slice(1);
  return m[2] ? word + ' ' + m[2] : word;
}

/** @returns {HTMLElement} */
function buildModStrip() {
  const hint = el('span', 'panel-hint', 'Drag a source onto a knob');
  const panel = W.createPanel({ title: 'Modulation', tools: [hint], className: 'modstrip' });
  const chips = el('div', 'chips');
  for (const src of SYNTH.sources) {
    const chip = W.createModChip({ source: src });
    bind((now) => chip.update({
      count: S.mods.filter((m) => m.source === src.id).length,
      dragging: !!S.modDrag && S.modDrag.source === src.id,
      level: sourceOut(src.id, now),
    }), true);
    chips.append(chip.el);
  }
  // A read-only list of what is assigned (the real matrix comes later).
  const list = el('ul', 'mod-list');
  bind(() => {
    list.replaceChildren(...S.mods.map((m) => {
      const src = SYNTH.sources.find((s) => s.id === m.source);
      const def = defOf(m.target.scope, m.target.param);
      const li = el('li', '');
      li.append(
        el('span', 'mod-src', src ? src.name : m.source),
        el('span', 'mod-arrow', '→'),
        el('span', 'mod-dst', (def ? sectionName(def.group) + ' ' + def.name : m.target.param)),
        el('span', 'mod-amt', (m.amount > 0 ? '+' : '−') + Math.round(Math.abs(m.amount) * 100) + '%'),
      );
      return li;
    }));
  });
  panel.body.append(chips, list);
  return panel.el;
}

/** @returns {HTMLElement} */
function buildKeys() {
  const octave = el('span', 'panel-hint');
  const panel = W.createPanel({ title: 'Keyboard', tools: [octave], className: 'keys' });
  const piano = W.createPianoStrip({ low: 24, high: 96 });
  bind(() => {
    piano.update({ held: [...S.held], pcBase: S.pcBase, pcSpan: 29 });
    const name = (/** @type {number} */ p) => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][p % 12] + (Math.floor(p / 12) - 1);
    W.setText(octave, 'PC keys ' + name(S.pcBase) + '–' + name(S.pcBase + 28) + '  ·  − / = octave');
  });
  panel.body.append(piano.el);
  return panel.el;
}

/** @returns {HTMLElement} */
function buildLog() {
  const panel = W.createPanel({ title: 'Action log', className: 'log' });
  const list = el('ol', 'action-log');
  bind(() => {
    list.replaceChildren(...S.log.slice(-9).reverse().map((e) => el('li', '', e.text)));
  });
  panel.body.append(list);
  return panel.el;
}

/** @returns {HTMLElement} */
function buildSynth() {
  const synth = el('div', 'synth');
  synth.append(
    buildOsc(1), buildOsc(2), buildOsc(3),
    buildSubNoise(), buildFilter(1), buildFilter(2), buildAmp(),
    buildEnvs(), buildLfo(), buildMacros(),
    buildModStrip(),
    buildKeys(), buildLog(),
  );
  return synth;
}

// ---------------------------------------------------------------- mixer and colours

/** @returns {HTMLElement} */
function buildMixer() {
  const panel = W.createPanel({ title: 'Mixer', className: 'mixer' });
  const strips = el('div', 'strips');
  TRACKS.forEach((t, i) => {
    const strip = el('div', 'strip');
    strip.style.setProperty('--track-color', 'var(--track-' + t.color + ')');
    const meter = W.createMeter({ channels: 2 });
    bind((now) => {
      const muted = val(t.id, 'mute') >= 0.5;
      const lvl = muted ? 0 : fakeTrack(i, now) * val(t.id, 'volume');
      meter.update({ peaks: [lvl, lvl * 0.92], now });
    }, true);
    const fader = W.createFader({ def: SONG.volume, scope: t.id, variant: 'mixer', gainDb: true, label: t.name + ' volume' });
    bind(() => fader.update({ value: val(t.id, 'volume'), active: S.active === key(t.id, 'volume') }));
    strip.append(
      el('div', 'strip-name', t.name),
      group('strip-body', [meter.el, fader.el]),
      knob('pan', { scope: t.id, size: 'sm' }),
      group('strip-buttons', [toggle('mute', { scope: t.id, look: 'square', tone: 'mute' }).el, toggle('solo', { scope: t.id, look: 'square', tone: 'solo' }).el]),
    );
    strips.append(strip);
  });
  panel.body.append(strips);
  return panel.el;
}

/**
 * A made-up level for mixer strip i.
 * @param {number} i
 * @param {number} now
 * @returns {number}
 */
function fakeTrack(i, now) {
  if (!S.playing && !(i === 2 && S.held.size)) return 0;
  if (i === 2 && S.held.size) return 0.5 + 0.08 * Math.sin(now / 70);
  const step = S.songStep;
  if (i === 0) return 0.85 * Math.pow(1 - (step % 4) / 4, 4);
  return 0.25 + 0.12 * Math.sin(now / (300 + i * 170) + i);
}

/** @returns {HTMLElement} */
function buildColours() {
  const panel = W.createPanel({ title: 'Track colours', tag: '12', className: 'colours' });
  const grid = el('div', 'swatches');
  TRACK_COLOR_NAMES.forEach((name, i) => {
    const s = el('div', 'swatch');
    s.style.setProperty('--track-color', 'var(--track-' + i + ')');
    s.append(el('span', 'swatch-chip'), el('span', 'swatch-name', name), el('span', 'swatch-num', String(i)));
    grid.append(s);
  });
  // The same colours as clips on a dark lane, to judge them side by side.
  const lane = el('div', 'clip-lane');
  for (let i = 0; i < 12; i++) {
    const c = el('div', 'clip');
    c.style.setProperty('--track-color', 'var(--track-' + i + ')');
    c.append(el('span', 'clip-name', TRACK_COLOR_NAMES[i]));
    lane.append(c);
  }
  panel.body.append(grid, lane);
  return panel.el;
}

// ---------------------------------------------------------------- every state

/**
 * A copy of a def with its own id, for the board.
 * @param {string} id
 * @param {ParamDef} base
 * @param {Partial<ParamDef>} [more]
 * @returns {ParamDef}
 */
function boardDef(id, base, more) {
  const d = Object.assign({}, base, { id }, more || {});
  BOARD_DEFS[id] = d;
  return d;
}

/**
 * A card on the state board.
 * @param {string} caption
 * @param {HTMLElement[]} children
 * @param {string} [extra]
 * @returns {HTMLElement}
 */
function card(caption, children, extra) {
  const c = el('figure', 'state-card' + (extra ? ' ' + extra : ''));
  const body = el('div', 'state-body');
  body.append(...children);
  c.append(body, el('figcaption', '', caption));
  return c;
}

/** @returns {HTMLElement} */
function buildBoard() {
  const wrap = el('section', 'board');
  wrap.append(el('h2', 'section-title', 'Every control, every state'));
  const grid = el('div', 'board-grid');

  // Knobs.
  const cut = SYNTH.byId['filter1.cutoff'];
  const pan = SYNTH.byId['osc1.pan'];
  /**
   * @param {string} id
   * @param {ParamDef} base
   * @param {number} value
   * @param {Object} fixed  state fields that stay put
   * @param {'sm'|'md'|'lg'} [size]
   * @param {boolean} [live]
   * @returns {HTMLElement}
   */
  const boardKnob = (id, base, value, fixed, size, live) => {
    const def = boardDef(id, base);
    S.values.set(key(STATE_SCOPE, id), value);
    const w = W.createKnob({ def, scope: STATE_SCOPE, size: size || 'md' });
    bind((now) => {
      const v = val(STATE_SCOPE, id);
      const extra = live ? { live: fromNorm(clamp(toNorm(v, def) + /** @type {any} */ (fixed).mod * (0.5 + 0.5 * Math.sin(now / 400)), 0, 1), def) } : {};
      w.update(Object.assign({ value: v, active: S.active === key(STATE_SCOPE, id) }, fixed, extra));
    }, !!live);
    return w.el;
  };
  grid.append(
    card('Knob at rest', [boardKnob('k1', cut, 800, {})]),
    card('Hovered (shows value)', [boardKnob('k2', cut, 2400, { hover: true })]),
    card('Being moved', [boardKnob('k3', cut, 5200, { active: true })]),
    card('Both ways (from the middle)', [boardKnob('k4', pan, -0.4, {})]),
    card('Mod depth +', [boardKnob('k5', cut, 600, { mod: 0.35 })]),
    card('Mod depth −', [boardKnob('k6', cut, 6000, { mod: -0.3 })]),
    card('Mod with live dot', [boardKnob('k7', cut, 400, { mod: 0.5 }, 'md', true)]),
    card('Drop ready / drop over', [boardKnob('k8', cut, 1500, { dropReady: true }), boardKnob('k9', cut, 1500, { dropReady: true, drop: true })]),
    card('Section off', [boardKnob('k10', cut, 3000, { off: true, mod: 0.2 })]),
    card('Sizes: small, medium, large', [boardKnob('k11', cut, 1000, {}, 'sm'), boardKnob('k12', cut, 1000, {}, 'md'), boardKnob('k13', cut, 1000, {}, 'lg')]),
  );

  // Faders.
  const lvl = SYNTH.byId['osc1.level'];
  /**
   * @param {string} id
   * @param {ParamDef} base
   * @param {number} value
   * @param {Object} opts
   * @param {Object} [fixed]
   * @returns {HTMLElement}
   */
  const boardFader = (id, base, value, opts, fixed) => {
    const def = boardDef(id, base);
    S.values.set(key(STATE_SCOPE, id), value);
    const w = W.createFader(Object.assign({ def, scope: STATE_SCOPE }, opts));
    bind(() => w.update(Object.assign({ value: val(STATE_SCOPE, id), active: S.active === key(STATE_SCOPE, id) }, fixed || {})));
    return w.el;
  };
  grid.append(
    card('Small faders: empty, half, full, both ways', [group('stack fader-stack', [
      boardFader('f1', lvl, 0, {}), boardFader('f2', lvl, 0.5, {}), boardFader('f3', lvl, 1, {}), boardFader('f4', pan, 0.3, {}),
    ])], 'wide'),
    card('Upright small fader, off', [boardFader('f5', lvl, 0.6, { orient: 'v' }), boardFader('f6', lvl, 0.6, { orient: 'v' }, { off: true })]),
    card('Mixer fader: 0 dB, −∞', [boardFader('f7', SONG.volume, 1, { variant: 'mixer', gainDb: true }), boardFader('f8', SONG.volume, 0, { variant: 'mixer', gainDb: true })]),
    card('Strip fader (the Mixer window\'s skinny strips): 0 dB, −∞', [group('strip-faders', [boardFader('f9', SONG.volume, 1, { variant: 'strip', gainDb: true }), boardFader('f10', SONG.volume, 0, { variant: 'strip', gainDb: true })])]),
  );

  // Toggles.
  /**
   * @param {string} id
   * @param {number} value
   * @param {Object} opts
   * @returns {HTMLElement}
   */
  const boardToggle = (id, value, opts) => {
    const def = boardDef(id, SONG.mute, { name: opts.label || 'Toggle' });
    S.values.set(key(STATE_SCOPE, id), value);
    const w = W.createToggle(Object.assign({ def, scope: STATE_SCOPE }, opts));
    bind(() => w.update({ value: val(STATE_SCOPE, id) }));
    return w.el;
  };
  grid.append(
    card('Power: off, on', [boardToggle('t1', 0, { look: 'power', label: 'Power' }), boardToggle('t2', 1, { look: 'power', label: 'Power' })]),
    card('Pill: off, on', [boardToggle('t3', 0, { look: 'pill', label: 'Retrig' }), boardToggle('t4', 1, { look: 'pill', label: 'Legato' })]),
    card('Mute and solo: off, on', [
      boardToggle('t5', 0, { look: 'square', label: 'Mute', tone: 'mute' }), boardToggle('t6', 1, { look: 'square', label: 'Mute', tone: 'mute' }),
      boardToggle('t7', 0, { look: 'square', label: 'Solo', tone: 'solo' }), boardToggle('t8', 1, { look: 'square', label: 'Solo', tone: 'solo' }),
    ]),
  );

  // Choices.
  /**
   * @param {string} id
   * @param {ParamDef} base
   * @param {number} value
   * @param {Object} opts
   * @param {boolean} [open]
   * @returns {HTMLElement}
   */
  const boardChoice = (id, base, value, opts, open) => {
    const def = boardDef(id, base);
    S.values.set(key(STATE_SCOPE, id), value);
    const w = W.createChoice(Object.assign({ def, scope: STATE_SCOPE }, opts));
    bind(() => w.update({ value: val(STATE_SCOPE, id), open: open || S.open === key(STATE_SCOPE, id) }));
    return w.el;
  };
  grid.append(
    card('Stepper only (short list)', [boardChoice('c1', SYNTH.byId['sub.shape'], 1, { list: false, width: '4.6rem' })]),
    card('Stepper with drop list', [boardChoice('c2', SYNTH.byId['filter1.type'], 1, { width: '5.5rem', label: 'Type' })]),
    card('Drop list open (long list, two columns)', [boardChoice('c3', SYNTH.byId['osc1.table'], 6, { inline: true, width: '9rem' }, true)], 'wide tall'),
  );

  // Number box, tabs, chips.
  const nb = W.createNumberBox({ def: boardDef('n1', SONG.bpm), scope: STATE_SCOPE, label: 'Tempo', unit: 'BPM' });
  S.values.set(key(STATE_SCOPE, 'n1'), 174);
  bind(() => nb.update({ value: val(STATE_SCOPE, 'n1'), active: S.active === key(STATE_SCOPE, 'n1') }));
  const t1 = W.createTabs({ group: 'b1', tabs: [{ id: 'a', label: 'Osc' }, { id: 'b', label: 'Filter' }, { id: 'c', label: 'FX' }] });
  const t2 = W.createTabs({ group: 'b2', tabs: [{ id: 'a', label: 'Free' }, { id: 'b', label: 'Sync' }], look: 'segment' });
  S.tabs.b1 = 'a'; S.tabs.b2 = 'b';
  bind(() => { t1.update({ selected: S.tabs.b1 }); t2.update({ selected: S.tabs.b2 }); });
  const chipA = W.createModChip({ source: { id: 'board1', name: 'LFO 1' } });
  const chipB = W.createModChip({ source: { id: 'board2', name: 'Env 2' } });
  const chipC = W.createModChip({ source: { id: 'board3', name: 'Macro 3' } });
  chipA.update({}); chipB.update({ count: 3 });
  bind((now) => chipC.update({ count: 1, level: 0.5 + 0.5 * Math.sin(now / 300), dragging: false }), true);
  grid.append(
    card('Number box (drag, or click and type)', [nb.el]),
    card('Tabs: line, segment', [group('stack', [t1.el, t2.el])]),
    card('Mod chips: idle, 3 targets, with level', [group('stack', [chipA.el, chipB.el, chipC.el])]),
  );

  // Meters.
  /**
   * @param {number[]} peaks
   * @returns {HTMLElement}
   */
  const boardMeter = (peaks) => {
    const m = W.createMeter({ channels: 2 });
    m.el.style.setProperty('--meter-h', '6rem');
    let first = true;
    bind((now) => {
      // The "hold" card drops after a peak, so the hold line is seen waiting.
      const p = first ? peaks.map((x) => Math.max(x, 0.9)) : peaks;
      first = false;
      m.update({ peaks: p, now });
    }, true);
    return m.el;
  };
  grid.append(card('Meters: silent, −18 dB, −3 dB, clipping', [boardMeter([0, 0]), boardMeter([0.125, 0.11]), boardMeter([0.7, 0.66]), boardMeter([1.2, 0.9])]));

  // Drawings.
  const w1 = W.createWaveDisplay({ mode: 'single' });
  const w2 = W.createWaveDisplay({ mode: 'stack' });
  w1.update({ frames: tableFrames(4), position: 0.6, mode: 'single' });
  w2.update({ frames: tableFrames(1), position: 0.3, mode: 'stack' });
  const e1 = W.createEnvelope();
  const e2 = W.createEnvelope();
  e1.update({ attack: 1, hold: 0, decay: 180, sustain: 0, release: 120, attackCurve: 0, decayCurve: 0.8, releaseCurve: 0.6 });
  e2.update({ attack: 2400, hold: 300, decay: 3000, sustain: 0.8, release: 6000, attackCurve: -0.6, decayCurve: -0.2, releaseCurve: 0.3 });
  const l1 = W.createLfoEditor({ scope: STATE_SCOPE, index: 0 });
  const l2 = W.createLfoEditor({ scope: STATE_SCOPE, index: 1 });
  l1.update({ shape: { points: [{ x: 0, y: 1, curve: 0 }, { x: 1, y: 0, curve: 0 }] }, hover: { part: 'segment', at: 0 }, phase: 0.3 });
  l2.update({
    shape: { points: [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875].flatMap((x, i) => [{ x, y: [0.2, 0.9, 0.5, 0.7, 0.1, 0.6, 0.35, 0.8][i], curve: 1 }, { x: x + 0.124, y: [0.2, 0.9, 0.5, 0.7, 0.1, 0.6, 0.35, 0.8][i], curve: 0 }]).concat([{ x: 1, y: 0.2, curve: 0 }]) },
    hover: { part: 'point', at: 3 },
  });
  grid.append(
    card('Wave: one frame', [w1.el], 'wide'),
    card('Wave: stacked frames', [w2.el], 'wide'),
    card('Envelope: pluck (fast, bent)', [e1.el], 'wide'),
    card('Envelope: pad (slow)', [e2.el], 'wide'),
    card('LFO: saw, hovered segment, playhead', [l1.el], 'wide'),
    card('LFO: steps, hovered point', [l2.el], 'wide'),
  );

  // Formatter.
  const rows = [
    [440, 'Hz'], [1250, 'Hz'], [20000, 'Hz'], [0.35, 'Hz'], [12.5, 'ms'], [1200, 'ms'], [0.45, 's'], [2, 's'],
    [-6, 'dB'], [0, 'dB'], [0.5, '%'], [0.034, '%'], [7, 'st'], [-12, 'st'], [-12, 'ct'], [1.5, 'x'],
  ];
  const table = el('table', 'format-table');
  for (const [v, unit] of rows) {
    const tr = el('tr', '');
    tr.append(el('td', 'ft-in', String(v) + ' as ' + unit),el('td', 'ft-out', W.formatValue(Number(v), { kind: 'number', unit: String(unit) })));
    table.append(tr);
  }
  const g = el('tr', '');
  g.append(el('td', 'ft-in', '0.5 gain'), el('td', 'ft-out', W.formatValue(0.5, { kind: 'number' }, { gainDb: true })));
  table.append(g);
  grid.append(card('Values with units', [table], 'tall'));

  wrap.append(grid);
  return wrap;
}

// ---------------------------------------------------------------- actions

/**
 * One line for the action log.
 * @param {any} a
 * @returns {string}
 */
function describe(a) {
  switch (a.type) {
    case 'paramChange': {
      const def = defOf(a.target.scope, a.target.param);
      const v = def ? W.formatValue(a.value, def, { gainDb: a.target.param === 'volume' }) : String(a.value);
      return 'paramChange ' + a.target.param + ' = ' + v + '  ' + a.phase + ' · ' + a.via + ' · ' + a.gesture;
    }
    case 'lfoShapeChange': return 'lfoShapeChange lfo' + (a.target.index + 1) + ' ' + a.shape.points.length + ' points  ' + a.phase + ' · ' + a.gesture;
    case 'modDrag': return 'modDrag ' + a.source + ' ' + a.phase + (a.over ? ' over ' + a.over.param : '');
    case 'modAssign': return 'modAssign ' + a.source + ' → ' + a.target.param;
    case 'noteOn': return 'noteOn ' + a.pitch + ' vel ' + a.vel;
    case 'noteOff': return 'noteOff ' + a.pitch;
    case 'octaveChange': return 'octaveChange ' + a.octave + ' (lowest ' + a.base + ')';
    case 'surfaceHover': return 'surfaceHover ' + (a.target ? a.target.part + ' ' + a.target.at : 'none');
    case 'tabSelect': return 'tabSelect ' + a.group + ' = ' + a.id;
    case 'choiceOpen': return 'choiceOpen ' + (a.target ? a.target.param : '');
    default: return a.type;
  }
}

/**
 * Handles every action locally, the way app.js will with the store.
 * @param {string} type
 * @param {any} a
 * @returns {void}
 */
function onAction(type, a) {
  const now = performance.now();
  // Hover and drag-move actions are many; log them, but keep only the newest of a run.
  const text = describe(a);
  const last = S.log[S.log.length - 1];
  const noisy = type === 'surfaceHover' || (type === 'modDrag' && a.phase === 'move');
  if (last && noisy && last.action.type === type) S.log[S.log.length - 1] = { at: now, text, action: a };
  else S.log.push({ at: now, text, action: a });
  if (S.log.length > 200) S.log.splice(0, S.log.length - 200);

  switch (type) {
    case 'paramChange': {
      const k = key(a.target.scope, a.target.param);
      S.values.set(k, a.value);
      S.active = a.phase === 'end' ? '' : k;
      if (a.via === 'list' && S.open === k) S.open = '';
      break;
    }
    case 'choiceOpen': {
      const k = key(a.target.scope, a.target.param);
      S.open = S.open === k ? '' : k;
      break;
    }
    case 'cancel': S.open = ''; break;
    case 'tabSelect': S.tabs[a.group] = a.id; break;
    case 'lfoShapeChange': S.shapes.set(key(a.target.scope === STATE_SCOPE ? STATE_SCOPE : SYNTH_SCOPE, String(a.target.index)), a.shape); break;
    case 'surfaceHover': S.lfoHover = a.target; break;
    case 'modDrag': S.modDrag = a.phase === 'end' ? null : a; break;
    case 'modAssign': {
      const def = defOf(a.target.scope, a.target.param);
      if (!def || !def.mod) break;
      const same = S.mods.find((m) => m.source === a.source && m.target.scope === a.target.scope && m.target.param === a.target.param);
      if (!same) S.mods.push({ id: 'm' + (S.mods.length + 1) + '-' + Math.round(now), source: a.source, target: a.target, amount: 0.35 });
      break;
    }
    case 'noteOn': if (!S.held.size) S.noteOnAt = now; S.held.add(a.pitch); break;
    case 'noteOff': S.held.delete(a.pitch); if (!S.held.size) S.noteOffAt = now; break;
    case 'octaveChange': S.pcBase = a.base; break;
    case 'playToggle': S.playing = !S.playing; break;
    case 'stop': S.playing = false; S.songStep = 0; break;
    case 'loopToggle': S.loop = !S.loop; break;
    default: break;
  }
  renderAll(now);
}

// ---------------------------------------------------------------- drawing loop

/**
 * Updates every widget.
 * @param {number} now
 * @returns {void}
 */
function renderAll(now) {
  for (const b of bindings) b.update(now);
  drawGhost();
}

/** The chip picture that follows the pointer during a modulation drag. */
const ghost = el('div', 'modchip modchip-ghost');
ghost.hidden = true;

/** @returns {void} */
function drawGhost() {
  const md = S.modDrag;
  if (!md) { ghost.hidden = true; return; }
  const src = SYNTH.sources.find((s) => s.id === md.source);
  const def = md.over ? defOf(md.over.scope, md.over.param) : null;
  W.setText(ghost, (src ? src.name : md.source) + (def ? '  →  ' + sectionName(def.group) + ' ' + def.name : ''));
  ghost.hidden = false;
  ghost.style.transform = 'translate(' + (md.x + 12) + 'px,' + (md.y + 14) + 'px)';
}

let lastFrame = 0;
/**
 * The animation for the made-up sound: LFO phases, song position, meters, live dots.
 * Drawn at most 30 times a second: it is a test page, it should be light on the PC.
 * @param {number} now
 * @returns {void}
 */
function frame(now) {
  requestAnimationFrame(frame);
  if (now - lastFrame < 33) return;
  const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0;
  lastFrame = now;
  for (let i = 0; i < 4; i++) S.phases[i] = (S.phases[i] + dt * val(SYNTH_SCOPE, 'lfo' + (i + 1) + '.rate') * 0.25) % 1;
  if (S.playing) S.songStep = (S.songStep + dt * (val('song', 'bpm') / 60) * 4) % (S.loop ? 64 : 1e9);
  for (const b of bindings) if (b.live()) b.update(now);
}

// ---------------------------------------------------------------- start

/** @returns {void} */
function boot() {
  const root = /** @type {HTMLElement} */ (document.getElementById('game'));
  const page = el('div', 'gallery');
  const intro = el('p', 'gallery-intro', 'Control gallery. Made-up params, no sound. Drag knobs (Shift = fine, double-click = default, wheel, arrow keys), drag a modulation chip onto a knob, draw on the LFO, play the PC keys (Z and Q rows).');
  const synthSection = el('section', 'synth-section');
  synthSection.append(el('h2', 'section-title', 'Synth panel (a slice)'), buildSynth());
  const lower = el('section', 'lower');
  lower.append(buildMixer(), buildColours());
  page.append(buildTopBar(), intro, synthSection, lower, buildBoard());
  root.replaceChildren(page, ghost);

  const input = startInput(root, onAction);
  for (const ed of lfoEditors) input.registerSurface({ name: 'lfoShape', element: ed.canvas, hit: ed.hit });
  input.ready.then(() => { S.pcBase = input.octave().base; renderAll(performance.now()); });

  renderAll(performance.now());
  requestAnimationFrame(frame);

  // Debug helpers live on window.GAME.debug and nowhere else.
  const w = /** @type {any} */ (window);
  w.GAME = w.GAME || {};
  w.GAME.debug = w.GAME.debug || {};
  w.GAME.debug.widgets = {
    /**
     * @param {number} [n]
     * @returns {any[]} the last n actions (newest last)
     */
    lastActions: (n) => S.log.slice(-(n || 20)).map((e) => e.action),
    /** @returns {string[]} the action log as text */
    logText: () => S.log.map((e) => e.text),
    /** @returns {Object} the local state */
    state: () => ({ values: Object.fromEntries(S.values), mods: S.mods, held: [...S.held], pcBase: S.pcBase, open: S.open, tabs: S.tabs, playing: S.playing }),
    input,
  };
}

boot();
