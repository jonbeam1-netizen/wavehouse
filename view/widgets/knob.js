// A round knob. It shows the value as an arc (from the bottom, or from the top for a param that
// goes both ways), a modulation ring for the depth when a modulation source is assigned, an
// optional live dot for where the modulation has the value right now, the name, and the value in
// its unit while it is hovered, focused or being moved. It only draws: the input layer reads its
// data attributes and reports drags as paramChange actions.

import { el, svg, markControl, markValue, setText, setClass } from './dom.js';
import { toNorm, isBipolar, clamp } from '../../input/paramMath.js';
import { formatValue } from './format.js';

/** @typedef {import('./dom.js').ParamDef} ParamDef */

/**
 * @typedef {Object} KnobState
 * @property {number} value               real units
 * @property {number|null} [mod]          modulation depth in knob travel (-1..1), null = none assigned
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
const R_MOD = 21.6;
const R_VAL = 17.4;
const R_BODY = 12.4;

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
 * Builds a knob.
 * @param {{def: ParamDef, scope: string, label?: string, size?: 'sm'|'md'|'lg'}} opts
 * @returns {{el: HTMLElement, update: (state: KnobState) => void}}
 */
export function createKnob(opts) {
  const { def, scope } = opts;
  const root = el('div', 'knob knob-' + (opts.size || 'md'));
  markControl(root, 'knob', def, scope);
  root.tabIndex = 0;
  root.setAttribute('role', 'slider');
  root.setAttribute('aria-label', opts.label || def.name);
  if (def.hint) root.title = def.hint;

  const dial = svg('svg', { class: 'knob-dial', viewBox: '0 0 48 48', 'aria-hidden': 'true' });
  const modTrack = svg('path', { class: 'knob-modtrack', d: arcPath(R_MOD, START, START + SWEEP) });
  const modArc = svg('path', { class: 'knob-modarc' });
  const track = svg('path', { class: 'knob-track', d: arcPath(R_VAL, START, START + SWEEP) });
  const arc = svg('path', { class: 'knob-arc' });
  const body = svg('circle', { class: 'knob-body', cx: C, cy: C, r: R_BODY });
  const shine = svg('circle', { class: 'knob-shine', cx: C, cy: C - 3.5, r: R_BODY - 4 });
  const pointer = svg('line', { class: 'knob-pointer' });
  const live = svg('circle', { class: 'knob-live', r: 2.1 });
  // A wide, invisible band along the modulation ring: when a route is on this knob, dragging the
  // band changes that route's depth. It is a control of its own (the input layer reads its data).
  const ringHit = svg('path', { class: 'knob-ringhit', d: arcPath(R_MOD, START - 8, START + SWEEP + 8) });
  const ringTitle = svg('title');
  ringHit.append(ringTitle);
  dial.append(modTrack, modArc, track, arc, body, shine, pointer, live, ringHit);
  let ringKey = '';

  const label = el('div', 'knob-label');
  const name = el('span', 'knob-name', opts.label || def.name);
  const valueText = el('span', 'knob-value');
  label.append(name, valueText);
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
      const key = n.toFixed(4) + '|' + mod + '|' + (liveValue === null ? '' : toNorm(liveValue, def).toFixed(3));
      if (key !== last) {
        last = key;
        const a = angleOf(n);
        arc.setAttribute('d', arcPath(R_VAL, angleOf(zeroNorm), a));
        const [px0, py0] = polar(4.5, a);
        const [px1, py1] = polar(R_BODY - 1.6, a);
        pointer.setAttribute('x1', px0.toFixed(2)); pointer.setAttribute('y1', py0.toFixed(2));
        pointer.setAttribute('x2', px1.toFixed(2)); pointer.setAttribute('y2', py1.toFixed(2));
        modArc.setAttribute('d', mod === null ? '' : arcPath(R_MOD, a, angleOf(n + mod)));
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
          ringTitle.textContent = (ring.name ? ring.name + ': ' : '') + 'drag the ring to set the depth';
        } else {
          delete /** @type {any} */ (ringHit).dataset.control;
        }
      }
      if (ring) markValue(/** @type {any} */ (ringHit), ring.amount);
      if (state.name !== undefined && state.name !== shownName) {
        shownName = state.name;
        setText(name, shownName);
        root.setAttribute('aria-label', shownName);
      }
      if (state.hint !== undefined && state.hint !== shownHint) { shownHint = state.hint; root.title = shownHint; }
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
