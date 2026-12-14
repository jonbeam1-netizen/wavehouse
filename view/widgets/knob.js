// A round knob. It shows the value as an arc (from the bottom, or from the top for a param that
// goes both ways), a modulation ring for the depth when a modulation source is assigned, an
// optional live dot for where the modulation has the value right now, the name, and the value in
// its unit while it is hovered, focused or being moved. The value lies over the name and only the
// name sets the knob's width, so a long value never slides a row (item 51). It only draws: the
// input layer reads its data attributes and reports drags as paramChange actions.
//
// The knob is drawn in layers, back to front, so a theme can change one without the others:
//   .knob-layer-ring   the modulation ring: its track, the depth arc, and (on top) the live dot
//   .knob-layer-arc    the value: its track and the lit arc
//   .knob-cap          the cap and its pointer mark: built by knobCap.js, and only looks
//   .knob-ringhit      the invisible band a ring drag grabs (behaviour, not looks); while the
//                      pointer is on it the ring lights up and the route's depth ("+35%") shows
//                      where the value shows (.knob-depth, widgets.css; item 136)
// To give knobs another cap (other art, a picture), replace createKnobCap in knobCap.js; the
// header of that file says what a cap must offer. Radii come from the theme ("Knob shape").

import { el, svg, markControl, markValue, setText, setClass, tokenNumber } from './dom.js';
import { createKnobCap } from './knobCap.js';
import { toNorm, fromNorm, snapValue, defaultOf, isBipolar, clamp } from '../../input/paramMath.js';
import { formatValue } from './format.js';

/** @typedef {import('./dom.js').ParamDef} ParamDef */

/**
 * @typedef {Object} KnobState
 * @property {number} value               real units
 * @property {number|null} [mod]          modulation depth in knob travel (-1..1), null = none assigned
 * @property {number[]|null} [modRange]   item 134: how far below and above its place the routes reach
 *                                        ([lo, hi], knob travel): the ring is drawn over that span, so a
 *                                        one-way route shows to one side and a two-way route to both;
 *                                        left out = from the value to value + mod (as before)
 * @property {number|null} [live]         the modulated value now (real units), null = no live dot
 * @property {boolean} [active]           being moved (shows the value)
 * @property {boolean} [drop]             a modulation chip is being dragged over it
 * @property {boolean} [dropReady]        a chip is being dragged and this knob would take it
 * @property {boolean} [off]              its section is switched off (drawn dim, still works)
 * @property {boolean} [hover]            show as hovered (the gallery's state board only)
 * @property {{scope: string, id: string, amount: number, name?: string}|null} [ring]
 *           the route whose depth a drag on the ring changes (scope and id go into the ring's
 *           data-scope and data-param), null = the ring is not draggable
 * @property {boolean} [ringActive]        the ring is being dragged: show the depth instead of the value
 * @property {boolean} [noDrop]            a modulation chip is held over it and it cannot take one: says so
 * @property {string} [name]               show this name instead of the param's own (a knob whose job changes)
 * @property {string} [hint]               and this explanation
 */

/** The knob sweeps 270 degrees, from bottom left to bottom right. */
const SWEEP = 270;
const START = -135;
const C = 24;

/**
 * Where the parts sit, from the theme (48ths of the knob's width), read when a knob is built.
 * @returns {import('./knobCap.js').KnobGeometry}
 */
function geometry() {
  return {
    c: C,
    capR: tokenNumber('--knob-cap-r', 12.4),
    arcR: tokenNumber('--knob-arc-r', 17.4),
    ringR: tokenNumber('--knob-ring-r', 21.6),
  };
}

/**
 * A point on a circle around the centre. Angles in degrees, 0 at the top, clockwise.
 * @param {number} r
 * @param {number} deg
 * @returns {[number, number]}
 */
function polar(r, deg) {
  const a = (deg * Math.PI) / 180;
  return [C + r * Math.sin(a), C - r * Math.cos(a)];
}

/**
 * An SVG arc path between two angles.
 * @param {number} r
 * @param {number} a0
 * @param {number} a1
 * @returns {string}
 */
function arcPath(r, a0, a1) {
  if (Math.abs(a1 - a0) < 0.01) return '';
  const lo = Math.min(a0, a1);
  const hi = Math.max(a0, a1);
  const [x0, y0] = polar(r, lo);
  const [x1, y1] = polar(r, hi);
  const large = hi - lo > 180 ? 1 : 0;
  return 'M' + x0.toFixed(2) + ' ' + y0.toFixed(2) + 'A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + x1.toFixed(2) + ' ' + y1.toFixed(2);
}

/**
 * A modulation depth as text, e.g. "+35%".
 * @param {number} amount  -1..1
 * @returns {string}
 */
function depthText(amount) {
  const p = Math.round(amount * 100);
  return (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p) + '%';
}

/**
 * @param {number} norm 0..1
 * @returns {number} angle in degrees
 */
function angleOf(norm) {
  return START + SWEEP * clamp(norm, 0, 1);
}

/**
 * Item 154: the texts a number box may show, a few of the longest: its value at 41 points along its
 * range (and its start value), and a route's depth at its ends.
 * @param {ParamDef} def
 * @returns {string[]}
 */
function widestTexts(def) {
  /** @type {Set<string>} */
  const texts = new Set([depthText(-1), depthText(1), 'no mod']);
  for (let i = 0; i <= 40; i++) texts.add(formatValue(snapValue(fromNorm(i / 40, def), def), def));
  texts.add(formatValue(defaultOf(def), def));
  return [...texts].sort((a, b) => b.length - a.length).slice(0, 6);
}

/**
 * Builds a knob.
 * @param {{def: ParamDef, scope: string, label?: string, size?: 'sm'|'md'|'lg', names?: string[]}} opts
 *        names: every name the knob may be given later (state.name, a knob whose job changes):
 *        its label is as wide as the longest from the start, so a new name never widens it
 * @returns {{el: HTMLElement, update: (state: KnobState) => void}}
 */
export function createKnob(opts) {
  const { def, scope } = opts;
  const root = el('div', 'knob knob-' + (opts.size || 'md'));
  markControl(root, 'knob', def, scope);
  root.tabIndex = 0;
  root.setAttribute('role', 'slider');
  root.setAttribute('aria-label', opts.label || def.name);
  // What it does is said by the hint bar (view/hintBar.js, item 59), not a tooltip.

  const G = geometry();
  const R_MOD = G.ringR;
  const R_VAL = G.arcR;
  const dial = svg('svg', { class: 'knob-dial', viewBox: '0 0 48 48', 'aria-hidden': 'true' });
  const modTrack = svg('path', { class: 'knob-modtrack', d: arcPath(R_MOD, START, START + SWEEP) });
  const modArc = svg('path', { class: 'knob-modarc' });
  const ringLayer = svg('g', { class: 'knob-layer-ring' });
  ringLayer.append(modTrack, modArc);
  const track = svg('path', { class: 'knob-track', d: arcPath(R_VAL, START, START + SWEEP) });
  const arc = svg('path', { class: 'knob-arc' });
  const arcLayer = svg('g', { class: 'knob-layer-arc' });
  arcLayer.append(track, arc);
  // The cap is only looks (knobCap.js): it is told the angle and nothing else.
  const cap = createKnobCap(G);
  const live = svg('circle', { class: 'knob-live', r: 2.1 });
  // A wide, invisible band along the modulation ring: when a route is on this knob, dragging the
  // band changes that route's depth. It is a control of its own (the input layer reads its data).
  // Item 133: the band runs from just outside the value arc to past the knob's edge (theme, "Knob
  // shape"), so the thin ring is easy to grab; the cap and the value arc still turn the knob.
  const hitIn = tokenNumber('--knob-ringhit-in', 19.2);
  const hitOut = tokenNumber('--knob-ringhit-out', 36);
  const ringHit = svg('path', {
    class: 'knob-ringhit',
    d: arcPath((hitIn + hitOut) / 2, START - 8, START + SWEEP + 8),
    'stroke-width': (hitOut - hitIn).toFixed(2),
  });
  dial.append(ringLayer, arcLayer, cap.el, live, ringHit);
  let ringKey = '';

  const label = el('div', 'knob-label');
  const name = el('span', 'knob-name', opts.label || def.name);
  const valueText = el('span', 'knob-value');
  // Item 136: the depth of the route the ring edits, shown in the value's place while the pointer
  // is on the ring (widgets.css), as a ring drag shows it.
  const depthEl = el('span', 'knob-depth');
  depthEl.setAttribute('aria-hidden', 'true');
  label.append(name, valueText, depthEl);
  // Item 154: a number box is never narrower than its widest value ("+24 st", "-100 ct", a route's
  // "−100%"): those values lie unseen under the one shown, in the value's own clothes.
  if (opts.size === 'box') {
    for (const text of widestTexts(def)) {
      const ghost = el('span', 'knob-value knob-value-ghost', text);
      ghost.setAttribute('aria-hidden', 'true');
      label.append(ghost);
    }
  }
  // The names it may take later lie unseen under the one shown: the longest sets the width.
  for (const n of opts.names || []) {
    const ghost = el('span', 'knob-name-ghost', n);
    ghost.setAttribute('aria-hidden', 'true');
    label.append(ghost);
  }
  root.append(dial, label);

  const bipolar = isBipolar(def);
  const zeroNorm = bipolar ? toNorm(0, def) : 0;
  let last = '';
  let shownName = opts.label || def.name;
  let shownHint = def.hint || '';

  return {
    el: root,
    update(state) {
      const n = toNorm(state.value, def);
      const mod = state.mod === undefined ? null : state.mod;
      const liveValue = state.live === undefined ? null : state.live;
      // Skip the SVG work when nothing that is drawn changed (this is called every frame).
      const range = state.modRange || null;
      const key = n.toFixed(4) + '|' + mod + '|' + (range ? range[0].toFixed(3) + ',' + range[1].toFixed(3) : '') + '|' + (liveValue === null ? '' : toNorm(liveValue, def).toFixed(3));
      if (key !== last) {
        last = key;
        const a = angleOf(n);
        arc.setAttribute('d', arcPath(R_VAL, angleOf(zeroNorm), a));
        cap.turn(a);
        modArc.setAttribute('d', mod === null ? '' : range ? arcPath(R_MOD, angleOf(n + range[0]), angleOf(n + range[1])) : arcPath(R_MOD, a, angleOf(n + mod)));
        if (liveValue === null) live.setAttribute('visibility', 'hidden');
        else {
          const [lx, ly] = polar(R_VAL, angleOf(toNorm(liveValue, def)));
          live.setAttribute('cx', lx.toFixed(2));
          live.setAttribute('cy', ly.toFixed(2));
          live.setAttribute('visibility', 'visible');
        }
      }
      // The route the ring edits: its data says scope, id and the depth now (-1..1).
      const ring = state.ring || null;
      const rk = ring ? ring.scope + '|' + ring.id : '';
      if (rk !== ringKey) {
        ringKey = rk;
        if (ring) {
          markControl(/** @type {any} */ (ringHit), 'knob', { id: ring.id, name: 'Depth', kind: 'number', min: -1, max: 1, default: 0, curve: 'lin' }, ring.scope);
        } else {
          delete /** @type {any} */ (ringHit).dataset.control;
        }
      }
      if (ring) markValue(/** @type {any} */ (ringHit), ring.amount);
      const depthNow = ring ? depthText(ring.amount) : '';
      if (depthEl.textContent !== depthNow) setText(depthEl, depthNow);
      if (state.name !== undefined && state.name !== shownName) {
        shownName = state.name;
        setText(name, shownName);
        root.setAttribute('aria-label', shownName);
      }
      // A sentence of its own (a drum knob's, by the drum it is on) for the hint bar.
      if (state.hint !== undefined && state.hint !== shownHint) { shownHint = state.hint; if (shownHint) root.dataset.hint = shownHint; else delete root.dataset.hint; }
      const showDepth = !!(ring && state.ringActive);
      const text = state.noDrop ? 'no mod' : showDepth ? depthText(ring ? ring.amount : 0) : formatValue(state.value, def);
      if (valueText.textContent !== text) {
        setText(valueText, text);
        if (!showDepth) root.setAttribute('aria-valuetext', text);
      }
      markValue(root, state.value);
      setClass(root, 'is-ring-active', showDepth);
      setClass(root, 'has-ring', !!ring);
      setClass(root, 'has-mod', mod !== null);
      setClass(root, 'is-active', !!state.active);
      setClass(root, 'is-drop', !!state.drop);
      setClass(root, 'is-drop-ready', !!state.dropReady);
      setClass(root, 'is-no-drop', !!state.noDrop);
      setClass(root, 'is-off', !!state.off);
      setClass(root, 'is-hover', !!state.hover);
    },
  };
}
