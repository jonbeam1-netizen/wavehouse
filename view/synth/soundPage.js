// The Sound page of the synth window: one band of blocks that never scrolls. From left to right:
// the sub, the oscillators, the noise, the filters. Every block is built the same way, so the eye
// learns it once:
//
//   head      on / off, the block's name, "More" (the block's second face) and the block menu
//   bar       its main choice: the wavetable (with the 2D / 3D switch), the filter type
//   picture   what the block does, as large as the window allows: the wave after its warps, the
//             sub's shape, the noise's tone, the filter's response
//   face      the controls under the picture; pan and level stand at the block's right edge
//
// An oscillator has two faces, because everything on one would not fit a window of 1280 x 760:
//   first   item 134 (B5): octave, semi and fine in number boxes over the picture; phase and random
//           in number boxes under it; one knob row: position, unison (a number box), detune, blend;
//           the two warps, each its kind and a knob for its amount; pan and level in a column at
//           the block's edge: what is reached for all the time
//   More    the unison's stack, range, width and bias, where FM comes from, the ring, the output:
//           set once per sound. The "More" button carries a mark while anything behind it is
//           away from its starting value, so nothing is hidden silently.
// The picture stays in place on both faces.
//
// When the window is too narrow for three oscillators side by side, they become tabs (and the two
// filters too): the window's own class says so (instrumentPanel.js, "is-fold-osc"), this page only
// marks which tab shows.

import * as W from '../widgets/index.js';
import { toNorm, clamp } from '../../input/paramMath.js';
import { groupTitle, leaf } from './layout.js';
import { warpedValue, isWarped } from './warpMath.js';
import { filterGain } from './filterMath.js';
import { ACTION_SYNTH_FOLD, ACTION_BLOCK_MENU } from '../../input/actions.js';

/** @typedef {import('../widgets/dom.js').ParamDef} ParamDef */
/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../uiState.js').UiState} UiState */
/** @typedef {import('./layout.js').Group} Group */
/** @typedef {import('./binder.js').Binder} Binder */

/** The sample rate the filter picture is worked out for (the curve barely differs at others). */
const PICTURE_RATE = 48000;
/** Points in the sub's and the noise's picture. */
const PICTURE_POINTS = 192;

/** What sits behind "More" on an oscillator (the part of the param id after the dot). */
const OSC_MORE = ['uniMode', 'uniRange', 'width', 'uniBias', 'posSpread', 'fmFrom', 'ringMode', 'ringFrom', 'ringAmt', 'out', 'keytrack'];

/**
 * One cycle of the sub's shape.
 * @param {number} shape   0 sine, 1 triangle, 2 saw, 3 square
 * @param {number} p       phase 0..1
 * @returns {number}
 */
function subWave(shape, p) {
  return shape === 0 ? Math.sin(2 * Math.PI * p) : shape === 1 ? 1 - 4 * Math.abs(p - 0.5) : shape === 2 ? 2 * p - 1 : p < 0.5 ? 1 : -1;
}

/**
 * A stretch of noise for the noise block's picture: the same every time (no chance involved), and
 * darker or brighter with the tone knob, so the picture answers the knob.
 * @param {number} color   -1 (dark) .. 1 (bright)
 * @returns {Float32Array}
 */
function noisePicture(color) {
  const out = new Float32Array(PICTURE_POINTS);
  let seed = 22222;
  let low = 0;
  let peak = 0.001;
  // A one-pole low pass for the dark side; taking it away from the noise for the bright side.
  const k = color <= 0 ? 1 - 0.93 * -color : 1 - 0.8 * color;
  for (let i = 0; i < PICTURE_POINTS; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const white = (seed / 0x3fffffff) - 1;
    low += k * (white - low);
    const v = color <= 0 ? low : white - low * 0.9 * color;
    out[i] = v;
    if (Math.abs(v) > peak) peak = Math.abs(v);
  }
  for (let i = 0; i < PICTURE_POINTS; i++) out[i] = (out[i] / peak) * 0.9;
  return out;
}

/**
 * @param {Binder} b
 * @returns {{el: HTMLElement, update: (t: Track, ui: UiState) => void}}
 */
export function createSoundPage(b) {
  const { byId, groups, E } = b;
  const root = W.el('div', 'synth-page page-sound');

  /**
   * A block's frame: the section, its head with the on / off switch and the name, and what goes
   * into the head after the name.
   * @param {Group} g
   * @param {{title?: string, tools?: HTMLElement[], more?: string[], menu?: boolean}} [opts]
   *        more: the params behind "More" (their leaves); menu: it has a block menu
   * @returns {{el: HTMLElement, head: HTMLElement, rest: ParamDef[]}}
   */
  function shell(g, opts) {
    const o = opts || {};
    const el = W.el('section', 'blk blk-' + g.kind + ' blk-' + g.id);
    el.dataset.block = g.id;
    const head = W.el('header', 'blk-head');
    const onDef = g.params.find((d) => leaf(d) === 'on' && d.kind === 'toggle');
    const name = o.title || groupTitle(g.id);
    if (onDef) head.append(b.toggle(onDef, 'power', name + ' on'));
    const titleEl = W.el('h3', 'blk-title', name);
    // Item 60: the hint bar says in plain words what this part of the synth is (data/hints.json "blk.osc", ...).
    titleEl.dataset.hint = 'blk.' + g.id.replace(/\d+$/, '') + '|' + name;
    head.append(titleEl);
    if (o.tools) head.append(...o.tools);
    const tail = W.el('span', 'blk-tail');
    if (o.more && o.more.length) {
      const fold = /** @type {HTMLButtonElement} */ (W.el('button', 'blk-fold'));
      fold.type = 'button';
      fold.dataset.action = ACTION_SYNTH_FOLD;
      fold.dataset.block = g.id;
      // "More" and "Back" lie in one place, so the button keeps its size when it flips (item 51).
      const text = W.el('span', 'blk-fold-text');
      const word = W.el('span', 'blk-fold-word', 'More');
      text.append(word);
      for (const g of ['More', 'Back']) { const ghost = W.el('span', 'blk-fold-ghost', g); ghost.setAttribute('aria-hidden', 'true'); text.append(ghost); }
      const mark = W.el('span', 'blk-fold-mark');
      fold.append(text, mark);
      const behind = o.more.map((l) => byId[g.id + '.' + l]).filter(Boolean);
      b.all.push((t, ui) => {
        const open = !!(ui.synthUi && ui.synthUi.folds[g.id]);
        const changed = behind.filter((d) => t.params[d.id] !== d.default);
        W.setClass(el, 'is-more', open);
        W.setClass(fold, 'is-on', open);
        W.setClass(fold, 'has-mark', changed.length > 0);
        W.setText(word, open ? 'Back' : 'More');
        fold.setAttribute('aria-expanded', open ? 'true' : 'false');
        const what = changed.length ? ' Changed from their start: ' + changed.map((d) => d.name).join(', ') + '.' : '';
        const say = open ? 'Back to the main controls of ' + name + '.' : 'More of ' + name + ': ' + behind.map((d) => d.name).join(', ') + '.' + what;
        if (fold.dataset.hint !== say) { fold.dataset.hint = say; }
      });
      // The mark follows the params behind the fold.
      for (const d of behind) b.bindParam(d.id, (t) => W.setClass(fold, 'has-mark', behind.some((x) => t.params[x.id] !== x.default)));
      tail.append(fold);
    }
    if (o.menu) {
      const menu = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn blk-menu', '⋯'));
      menu.type = 'button';
      menu.dataset.action = ACTION_BLOCK_MENU;
      menu.dataset.block = g.id;
      const say = name + ': copy, paste, swap with another, start again (also: right click this bar)';
      menu.dataset.hint = say;
      menu.dataset.hint = say;
      menu.setAttribute('aria-label', name + ' menu');
      head.dataset.context = ACTION_BLOCK_MENU;
      head.dataset.block = g.id;
      tail.append(menu);
    }
    head.append(tail);
    el.append(head);
    if (onDef) b.bindGroup(g.id, (t) => W.setClass(el, 'is-off', t.params[onDef.id] < 0.5));
    return { el, head, rest: g.params.filter((d) => d !== onDef) };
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

  /**
   * A small named group of controls (the second face of an oscillator).
   * @param {string} caption
   * @param {HTMLElement[]} items
   * @param {string} [hint]
   * @returns {HTMLElement|null}
   */
  function named(caption, items, hint) {
    if (!items.length) return null;
    const box = W.el('div', 'sub-group');
    const cap = W.el('span', 'sub-cap', caption);
    if (hint) { cap.dataset.hint = hint; }
    const line = W.el('div', 'sub-items');
    line.append(...items);
    box.append(cap, line);
    return box;
  }

  // ---- the wave an oscillator (or the sub) makes, for the pictures of FM and ring ----
  const oscGroups = groups.filter((x) => x.kind === 'osc');

  /**
   * An oscillator's pitch against the note, in semitones.
   * @param {Track} t
   * @param {string} id   'osc1'...
   * @returns {number}
   */
  function pitchOf(t, id) {
    return (Math.round(t.params[id + '.octave'] === undefined ? 3 : t.params[id + '.octave']) - 3) * 12
      + Math.round(t.params[id + '.semi'] || 0) + (t.params[id + '.fine'] || 0) / 100;
  }

  /**
   * One cycle of oscillator `index` (0 based; the index after the last is the sub) as a function
   * of phase, and its pitch in semitones against the note, or null when its table is not here yet.
   * @param {Track} t
   * @param {UiState} ui
   * @param {number} index
   * @returns {{wave: (p: number) => number, semis: number}|null}
   */
  function sourceWave(t, ui, index) {
    const g = oscGroups[index];
    if (!g) {
      const shape = Math.round(t.params['sub.shape'] || 0);
      const semis = (Math.round(t.params['sub.octave'] === undefined ? 1 : t.params['sub.octave']) - 2) * 12;
      return { wave: (p) => subWave(shape, p), semis };
    }
    const frames = ui.tables[Math.round(t.params[g.id + '.table'] || 0)];
    if (!frames || !frames.length) return null;
    const pos = clamp(b.now(t, g.id + '.pos') || 0, 0, 1) * (frames.length - 1);
    const fa = frames[Math.floor(pos)];
    const fb = frames[Math.min(frames.length - 1, Math.floor(pos) + 1)];
    const ft = pos - Math.floor(pos);
    /** @param {number} p @returns {number} */
    const wave = (p) => {
      const x = p * (fa.length - 1);
      const i = Math.floor(x);
      const a = fa[i] + ((fa[i + 1] === undefined ? fa[i] : fa[i + 1]) - fa[i]) * (x - i);
      const c = fb[i] + ((fb[i + 1] === undefined ? fb[i] : fb[i + 1]) - fb[i]) * (x - i);
      return a + (c - a) * ft;
    };
    return { wave, semis: pitchOf(t, g.id) };
  }

  /**
   * An oscillator.
   * @param {Group} g
   * @returns {HTMLElement}
   */
  function buildOsc(g) {
    const id = (/** @type {string} */ k) => g.id + '.' + k;
    const has = (/** @type {string} */ k) => byId[id(k)] !== undefined;
    const tableDef = g.params.find((d) => leaf(d) === 'table' && d.kind === 'choice');
    const posDef = g.params.find((d) => leaf(d) === 'pos');
    const { el, rest } = shell(g, { title: 'Osc ' + g.index, more: OSC_MORE.filter(has), menu: true });

    // The picture: the wave as it sounds, as one wave (2D) or as the whole table (3D).
    const display = W.createWaveDisplay({ mode: 'stack' });
    const tabGroup = 'wave-' + g.id;
    const view = W.createTabs({ group: tabGroup, tabs: [{ id: 'wave', label: '2D' }, { id: 'table', label: '3D' }], look: 'segment' });
    const note = W.el('span', 'wave-note');
    /** @param {Track} t @param {UiState} ui */
    const draw = (t, ui) => {
      const idx = tableDef ? Math.round(t.params[tableDef.id]) : 0;
      const pos = posDef ? b.now(t, posDef.id) : 0;
      const mode = (ui.tabs[tabGroup] || 'table') === 'table' ? 'stack' : 'single';
      view.update({ selected: mode === 'stack' ? 'table' : 'wave' });
      const warp = has('warp') ? Math.round(t.params[id('warp')]) : 0;
      const ring = has('ringMode') ? Math.round(t.params[id('ringMode')]) : 0;
      const fmSrc = warp === 6 ? sourceWave(t, ui, Math.round(t.params[id('fmFrom')] || 0)) : null;
      const ringSrc = ring ? sourceWave(t, ui, Math.round(t.params[id('ringFrom')] || 0)) : null;
      const own = pitchOf(t, g.id);
      const spec = {
        mode: warp, amt: has('warpAmt') ? b.now(t, id('warpAmt')) : 0,
        mode2: has('warp2') ? Math.round(t.params[id('warp2')]) : 0, amt2: has('warp2Amt') ? b.now(t, id('warp2Amt')) : 0,
        fm: fmSrc ? fmSrc.wave : null, fmRatio: fmSrc ? Math.pow(2, (fmSrc.semis - own) / 12) : 1,
        ring, ringAmt: has('ringAmt') ? b.now(t, id('ringAmt')) : 0,
        ringWave: ringSrc ? ringSrc.wave : null, ringRatio: ringSrc ? Math.pow(2, (ringSrc.semis - own) / 12) : 1,
      };
      const warped = isWarped(spec);
      W.setText(note, warped ? 'after warp' : '');
      display.update({
        frames: ui.tables[idx] || [], position: posDef ? toNorm(pos, posDef) : 0, mode, off: b.off(t, rest[0] || g.params[0]),
        shape: warped ? (wave, p) => warpedValue(wave, p, spec, E) : null,
      });
    };
    b.bindGroup(g.id, draw);
    b.tableUpdaters.push(draw);
    // The picture follows modulation of its own position and warp amounts.
    const moving = ['pos', 'warpAmt', 'warp2Amt', 'ringAmt'].map(id);
    let wasLive = false;
    b.liveUpdaters.push((t, ui) => {
      const isLive = moving.some((p) => b.liveVals.has(p));
      if (isLive || wasLive) draw(t, ui);
      wasLive = isLive;
    });
    const pic = W.el('div', 'blk-pic');
    pic.append(display.el, note);
    const bar = row('blk-bar', [tableDef ? b.choice(tableDef, { list: true }) : null, view.el]);

    /** @type {Set<ParamDef>} */
    const used = new Set(tableDef ? [tableDef] : []);
    const solo = (/** @type {Track} */ t) => Math.round(t.params[id('unison')] || 1) < 2;
    const noWarp = (/** @type {Track} */ t) => Math.round(t.params[id('warp')] || 0) === 0;
    const noWarp2 = (/** @type {Track} */ t) => Math.round(t.params[id('warp2')] || 0) === 0;
    const noRing = (/** @type {Track} */ t) => Math.round(t.params[id('ringMode')] || 0) === 0;
    const def = (/** @type {string} */ k) => { const d = byId[id(k)]; if (d) used.add(d); return d; };

    /**
     * A warp: its kind, and a knob for its amount beside it (item 134, B5).
     * @param {ParamDef|undefined} kindDef
     * @param {ParamDef|undefined} amtDef
     * @param {string} label
     * @param {(t: Track) => boolean} dim
     * @returns {HTMLElement|null}
     */
    const warpUnit = (kindDef, amtDef, label, dim) => {
      if (!kindDef && !amtDef) return null;
      const unit = W.el('div', 'blk-warp');
      if (kindDef) unit.append(b.choice(kindDef, { compact: true, list: true, caption: label }));
      if (amtDef) unit.append(b.knob(amtDef, 'sm', { dim, label: 'Amount' }));
      return unit;
    };

    // ---- the first face (item 134, B5) ----
    // Octave, Semi and Fine in number boxes over the picture; Phase and Random in number boxes
    // under it. A box is a knob in other clothes: drag it up and down, a modulation handle drops on
    // it, and its menu holds its routes, like any knob.
    const box = (/** @type {string} */ k, /** @type {any} */ x) => { const d = def(k); return d ? b.knob(d, 'box', x) : null; };
    const octave = def('octave');
    const tune = row('blk-row blk-tune', [
      // Jon, 2026-12-14: Octave is a number box like Semi and Fine (drag it up and down, the wheel,
      // double-click), showing its choice ("-3" ... "+3"); it is still a choice param in the song.
      octave ? b.knob(octave, 'box') : null,
      box('semi'),
      box('fine'),
    ]);
    const start = row('blk-row blk-start', [box('phase'), box('random')]);
    const warpDef = def('warp');
    const warp2Def = def('warp2');
    const knobs = W.el('div', 'blk-knobs');
    const pos = def('pos');
    knobs.append(
      row('blk-row', [
        pos ? b.knob(pos, 'sm') : null,
        box('unison'),
        ...b.controls(g, ['detune', 'blend'], used, { detune: { dim: solo }, blend: { dim: solo } }),
      ]),
      row('blk-row blk-warps', [
        warpUnit(warpDef, def('warpAmt'), 'Warp 1', noWarp),
        warpUnit(warp2Def, def('warp2Amt'), 'Warp 2', noWarp2),
      ]),
    );
    const edge = row('blk-edge', b.controls(g, ['pan', 'level'], used));
    const main = W.el('div', 'blk-main');
    main.append(knobs, edge);
    const first = W.el('div', 'blk-face blk-face-first');
    first.append(start, main);

    // ---- behind "More" ----
    const listed = { compact: true, list: true, caption: true };
    const uniMode = def('uniMode');
    const uniRange = def('uniRange');
    const fmFrom = def('fmFrom');
    const ringMode = def('ringMode');
    const ringFrom = def('ringFrom');
    const out = def('out');
    const more = W.el('div', 'blk-face blk-face-more sub-groups');
    for (const part of [
      named('Unison', [
        // Narrower since Pos spread joined the row (batch 5b): the longest choices still fit.
        ...(uniMode ? [b.choice(uniMode, Object.assign({ width: '4.5rem' }, listed), { dim: solo })] : []),
        ...(uniRange ? [b.choice(uniRange, Object.assign({ width: '4.6rem' }, listed), { dim: solo })] : []),
        ...b.controls(g, ['width', 'uniBias', 'posSpread'], used, { width: { dim: solo }, uniBias: { dim: solo }, posSpread: { dim: solo } }),
      ], 'Copies of the oscillator played together. Stack tunes the copies as octaves, fifths or a chord; Width is how far they are spread left to right; Bias leans them up or down; Pos spread gives each its own place in the wavetable.'),
      named('Ring', [
        ...(ringMode ? [b.choice(ringMode, Object.assign({ width: '3.4rem' }, listed))] : []),
        ...(ringFrom ? [b.choice(ringFrom, Object.assign({ width: '4.2rem' }, listed), { dim: noRing })] : []),
        ...b.controls(g, ['ringAmt'], used, { ringAmt: { dim: noRing } }),
      ], 'Multiplies this oscillator by another one.'),
      named('Paths', [
        ...(fmFrom ? [b.choice(fmFrom, Object.assign({ width: '4.2rem' }, listed), { dim: (t) => Math.round(t.params[id('warp')] || 0) !== 6 })] : []),
        ...(out ? [b.choice(out, Object.assign({ width: '5.1rem' }, listed))] : []),
        ...b.controls(g, ['keytrack'], used),
      ], 'FM from: which oscillator bends this one when its Warp is set to FM. Output: where this oscillator goes: into a filter, both, or past them. Key track off: one fixed pitch whatever key is played.'),
    ]) if (part) more.append(part);
    // A param the data file gained later still shows, at the end of the second face.
    const left = rest.filter((d) => !used.has(d));
    if (left.length) { const extra = named('Other', left.map((d) => b.control(d))); if (extra) more.append(extra); }

    // The tuning boxes sit over the picture, in the "More" face too (they are reached for all the time).
    el.append(bar, tune, pic, first, more);
    return el;
  }

  /**
   * The sub.
   * @param {Group} g
   * @returns {HTMLElement}
   */
  function buildSub(g) {
    const { el, rest } = shell(g);
    const display = W.createWaveDisplay({ mode: 'single' });
    /** @type {Float32Array[]} one frame per shape, made when first shown */
    const frames = [];
    /** @param {Track} t */
    const draw = (t) => {
      const shape = Math.round(t.params['sub.shape'] || 0);
      if (!frames[shape]) {
        const f = new Float32Array(PICTURE_POINTS);
        for (let i = 0; i < PICTURE_POINTS; i++) f[i] = subWave(shape, i / (PICTURE_POINTS - 1)) * 0.9;
        frames[shape] = f;
      }
      display.update({ frames: [frames[shape]], position: 0, mode: 'single', off: b.off(t, rest[0] || g.params[0]) });
    };
    b.bindGroup(g.id, draw);
    /** @type {Set<ParamDef>} */
    const used = new Set();
    const pick = (/** @type {string} */ k) => { const d = byId[g.id + '.' + k]; if (d) used.add(d); return d; };
    const shape = pick('shape');
    const octave = pick('octave');
    const out = pick('out');
    const face = W.el('div', 'blk-face blk-face-first');
    face.append(
      row('blk-row blk-stack', [shape ? b.choice(shape, { caption: true, compact: true, list: true }) : null]),
      row('blk-row blk-stack', [octave ? b.choice(octave, { caption: true, list: false }) : null]),
      row('blk-row', b.controls(g, ['level', 'pan'], used)),
      row('blk-row blk-stack', [out ? b.choice(out, { caption: true, compact: true, list: true }) : null]),
    );
    const left = rest.filter((d) => !used.has(d));
    if (left.length) face.append(row('blk-row', left.map((d) => b.control(d))));
    const pic = W.el('div', 'blk-pic');
    pic.append(display.el);
    el.append(pic, face);
    return el;
  }

  /**
   * The noise.
   * @param {Group} g
   * @returns {HTMLElement}
   */
  function buildNoise(g) {
    const { el, rest } = shell(g);
    const display = W.createWaveDisplay({ mode: 'single' });
    let shown = NaN;
    /** @type {Float32Array[]} */
    let frame = [];
    /** @param {Track} t */
    const draw = (t) => {
      const color = Math.round(clamp(b.now(t, 'noise.color') || 0, -1, 1) * 10) / 10;
      if (color !== shown) { shown = color; frame = [noisePicture(color)]; }
      display.update({ frames: frame, position: 0, mode: 'single', off: b.off(t, rest[0] || g.params[0]) });
    };
    b.bindGroup(g.id, draw);
    let wasLive = false;
    b.liveUpdaters.push((t) => {
      const isLive = b.liveVals.has('noise.color');
      if (isLive || wasLive) draw(t);
      wasLive = isLive;
    });
    /** @type {Set<ParamDef>} */
    const used = new Set();
    const out = byId[g.id + '.out'];
    if (out) used.add(out);
    const face = W.el('div', 'blk-face blk-face-first');
    face.append(
      row('blk-row', b.controls(g, ['level', 'color'], used)),
      row('blk-row', b.controls(g, ['width'], used)),
      row('blk-row blk-stack', [out ? b.choice(out, { caption: true, compact: true, list: true }) : null]),
    );
    const left = rest.filter((d) => !used.has(d));
    if (left.length) face.append(row('blk-row', left.map((d) => b.control(d))));
    const pic = W.el('div', 'blk-pic');
    pic.append(display.el);
    el.append(pic, face);
    return el;
  }

  /**
   * One filter: its own response picture above its knobs.
   * @param {Group} g
   * @param {number} index   0 or 1 (which of the two curve colours)
   * @returns {HTMLElement}
   */
  function buildFilter(g, index) {
    const typeDef = g.params.find((d) => leaf(d) === 'type' && d.kind === 'choice');
    const { el, rest } = shell(g, { menu: true });
    const bar = row('blk-bar', [typeDef ? b.choice(typeDef, { list: true }) : null]);
    const curve = W.createFilterCurve();
    const say = 'What ' + groupTitle(g.id) + ' does to every pitch, low on the left, high on the right. Above the middle line is louder, below is quieter.';
    curve.el.dataset.hint = say;
    curve.el.dataset.hint = say;
    const extraNames = b.defs.synth.filterExtraNames || {};
    /** @param {Track} t */
    const draw = (t) => {
      const v = (/** @type {string} */ k) => b.now(t, g.id + '.' + k);
      const type = Math.round(t.params[g.id + '.type'] || 0);
      const cutoff = v('cutoff'), res = v('res'), extra = byId[g.id + '.extra'] ? v('extra') : 0, mix = v('mix');
      curve.update({
        curves: [{
          gain: (hz) => filterGain(type, cutoff, res, extra, mix, hz, PICTURE_RATE, E),
          cutoff, on: (t.params[g.id + '.on'] || 0) >= 0.5, tone: index === 0 ? 'a' : 'b',
        }],
      });
    };
    b.bindGroup(g.id, draw);
    let wasLive = false;
    b.liveUpdaters.push((t) => {
      const isLive = ['cutoff', 'res', 'extra', 'mix'].some((k) => b.liveVals.has(g.id + '.' + k));
      if (isLive || wasLive) draw(t);
      wasLive = isLive;
    });
    const typeOf = (/** @type {Track} */ t) => String(Math.round(t.params[g.id + '.type'] || 0));
    /** @type {Set<ParamDef>} */
    const used = new Set(typeDef ? [typeDef] : []);
    // The extra knob is named after what it does on the chosen type, and dimmed on types that ignore it.
    // It is as wide as its longest name, so picking another type does not slide the row.
    const extras = { extra: { dim: (/** @type {Track} */ t) => !extraNames[typeOf(t)], name: (/** @type {Track} */ t) => extraNames[typeOf(t)] || 'Shape', names: [...new Set(['Shape', ...Object.values(extraNames).map(String)])] } };
    const face = W.el('div', 'blk-face blk-face-first');
    face.append(
      row('blk-row', b.controls(g, ['cutoff', 'res', 'drive'], used, extras)),
      row('blk-row', b.controls(g, ['extra', 'key', 'mix'], used, extras)),
    );
    const left = rest.filter((d) => !used.has(d));
    if (left.length) face.append(row('blk-row', left.map((d) => b.control(d))));
    const pic = W.el('div', 'blk-pic');
    pic.append(curve.el);
    el.append(bar, pic, face);
    return el;
  }

  /**
   * A block for a group this page does not know (added to the data file later): its controls, plain.
   * @param {Group} g
   * @returns {HTMLElement}
   */
  function buildPlain(g) {
    const { el, rest } = shell(g);
    const face = W.el('div', 'blk-face blk-face-first');
    face.append(row('blk-row', rest.map((d) => b.control(d))));
    el.append(face);
    return el;
  }

  // ---- put it together ----
  const sub = b.group('sub');
  const noise = b.group('noise');
  const filterGroups = groups.filter((g) => g.kind === 'filter');
  const routing = b.group('filters');

  if (sub) root.append(buildSub(sub));

  const oscWrap = W.el('div', 'blk-set blk-set-osc');
  oscWrap.style.setProperty('--n', String(Math.max(1, oscGroups.length)));
  const oscTabs = W.createTabs({ group: 'oscTab', tabs: oscGroups.map((g, i) => ({ id: String(i), label: 'Osc ' + g.index })), look: 'segment' });
  const oscHead = W.el('div', 'blk-set-head');
  oscHead.append(oscTabs.el);
  const oscBody = W.el('div', 'blk-set-body');
  const oscEls = oscGroups.map(buildOsc);
  oscBody.append(...oscEls);
  oscWrap.append(oscHead, oscBody);
  root.append(oscWrap);

  if (noise) root.append(buildNoise(noise));

  const filterWrap = W.el('div', 'blk-set blk-set-filter');
  filterWrap.style.setProperty('--n', String(Math.max(1, filterGroups.length)));
  const filterTabs = W.createTabs({ group: 'filterTab', tabs: filterGroups.map((g, i) => ({ id: String(i), label: groupTitle(g.id) })), look: 'segment' });
  const filterHead = W.el('div', 'blk-set-head');
  filterHead.append(filterTabs.el);
  if (routing) {
    const box = W.el('span', 'blk-set-tool');
    box.append(W.el('span', 'bar-caption', 'Filters'), ...routing.params.map((d) => b.choice(d, { list: false, width: '4.2rem' })));
    filterHead.append(box);
  }
  const filterBody = W.el('div', 'blk-set-body');
  const filterEls = filterGroups.map(buildFilter);
  filterBody.append(...filterEls);
  filterWrap.append(filterHead, filterBody);
  root.append(filterWrap);

  // Anything else the data file names that no zone of the window shows (a new kind of group).
  const known = new Set(['osc', 'sub', 'noise', 'filter', 'filters', 'env', 'lfo', 'rnd', 'macros', 'macro', 'voice']);
  for (const g of groups) if (!known.has(g.kind)) root.append(buildPlain(g));

  return {
    el: root,
    update(t, ui) {
      const su = ui.synthUi || { oscTab: 0, filterTab: 0 };
      const o = Math.min(oscEls.length - 1, Math.max(0, su.oscTab || 0));
      const f = Math.min(filterEls.length - 1, Math.max(0, su.filterTab || 0));
      oscTabs.update({ selected: String(o) });
      filterTabs.update({ selected: String(f) });
      oscEls.forEach((el, i) => W.setClass(el, 'is-tab-off', i !== o));
      filterEls.forEach((el, i) => W.setClass(el, 'is-tab-off', i !== f));
    },
  };
}
