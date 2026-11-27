// Faders. A small one (sideways or upright, for levels inside a panel) and a mixer fader (upright,
// with a dB scale). The input layer drags them so the cap follows the hand. They only draw.

import { el, markControl, markValue, setText, setClass } from './dom.js';
import { toNorm, isBipolar } from '../../input/paramMath.js';
import { formatValue } from './format.js';

/** @typedef {import('./dom.js').ParamDef} ParamDef */

/**
 * @typedef {Object} FaderState
 * @property {number} value
 * @property {boolean} [active]
 * @property {boolean} [off]
 */

/** Marks on the mixer fader's scale, in dB. */
const SCALE_DB = [0, -6, -12, -24, -48];

/**
 * Builds a fader.
 * @param {{def: ParamDef, scope: string, label?: string, orient?: 'h'|'v', variant?: 'small'|'mixer',
 *          gainDb?: boolean}} opts   gainDb: the value is a gain shown in dB, with a fader law
 * @returns {{el: HTMLElement, update: (state: FaderState) => void}}
 */
export function createFader(opts) {
  const { def, scope } = opts;
  const variant = opts.variant || 'small';
  const orient = variant === 'mixer' ? 'v' : (opts.orient || 'h');
  const curve = opts.gainDb ? 'gain' : undefined;
  const lawDef = Object.assign({}, def, curve ? { curve } : {});

  const root = el('div', 'fader fader-' + orient + ' fader-' + variant);
  markControl(root, 'fader', def, scope, curve);
  root.dataset.orient = orient;
  root.tabIndex = 0;
  root.setAttribute('role', 'slider');
  root.setAttribute('aria-label', opts.label || def.name);
  root.setAttribute('aria-orientation', orient === 'h' ? 'horizontal' : 'vertical');

  const head = el('div', 'fader-head');
  const name = el('span', 'fader-name', opts.label || def.name);
  const valueText = el('span', 'fader-value');
  head.append(name, valueText);

  const track = el('div', 'fader-track');
  const fill = el('div', 'fader-fill');
  const thumb = el('div', 'fader-thumb');
  track.append(fill, thumb);

  if (variant === 'mixer') {
    const scale = el('div', 'fader-scale');
    for (const db of SCALE_DB) {
      const tick = el('span', 'fader-tick', db === 0 ? '0' : String(-db));
      tick.style.setProperty('--pos', String(toNorm(Math.pow(10, db / 20), lawDef)));
      scale.append(tick);
    }
    const body = el('div', 'fader-body');
    body.append(scale, track);
    root.append(body, valueText);
    valueText.classList.add('fader-readout');
  } else {
    root.append(head, track);
  }

  // A param that goes both ways (pan) fills from the middle.
  const from = isBipolar(def) ? toNorm(0, def) : 0;

  return {
    el: root,
    update(state) {
      const n = toNorm(state.value, lawDef);
      root.style.setProperty('--pos', n.toFixed(4));
      // The lit part of the track runs between --lo and --hi (from the middle for pan).
      root.style.setProperty('--lo', Math.min(from, n).toFixed(4));
      root.style.setProperty('--hi', Math.max(from, n).toFixed(4));
      const text = formatValue(state.value, def, { gainDb: !!opts.gainDb });
      if (valueText.textContent !== text) {
        setText(valueText, text);
        root.setAttribute('aria-valuetext', text);
      }
      markValue(root, state.value);
      setClass(root, 'is-active', !!state.active);
      setClass(root, 'is-off', !!state.off);
    },
  };
}
