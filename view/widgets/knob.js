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

  const dial = svg('svg', { class: 'knob-dial', viewBox: '0 0 48 48', 'aria-hidden': 'true' });
  const modTrack = svg('path', { class: 'knob-modtrack', d: arcPath(R_MOD, START, START + SWEEP) });
  const modArc = svg('path', { class: 'knob-modarc' });
  const track = svg('path', { class: 'knob-track', d: arcPath(R_VAL, START, START + SWEEP) });
  const arc = svg('path', { class: 'knob-arc' });
  const body = svg('circle', { class: 'knob-body', cx: C, cy: C, r: R_BODY });
  const shine = svg('circle', { class: 'knob-shine', cx: C, cy: C - 3.5, r: R_BODY - 4 });
  const pointer = svg('line', { class: 'knob-pointer' });
  const live = svg('circle', { class: 'knob-live', r: 2.1 });
  dial.append(modTrack, modArc, track, arc, body, shine, pointer, live);

  const label = el('div', 'knob-label');
  const name = el('span', 'knob-name', opts.label || def.name);
  const valueText = el('span', 'knob-value');
  label.append(name, valueText);
  root.append(dial, label);

  const bipolar = isBipolar(def);
  const zeroNorm = bipolar ? toNorm(0, def) : 0;
  let last = '';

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
      const text = formatValue(state.value, def);
      if (valueText.textContent !== text) {
        setText(valueText, text);
        root.setAttribute('aria-valuetext', text);
      }
      markValue(root, state.value);
      setClass(root, 'has-mod', mod !== null);
      setClass(root, 'is-active', !!state.active);
      setClass(root, 'is-drop', !!state.drop);
      setClass(root, 'is-drop-ready', !!state.dropReady);
      setClass(root, 'is-off', !!state.off);
      setClass(root, 'is-hover', !!state.hover);
    },
  };
}
