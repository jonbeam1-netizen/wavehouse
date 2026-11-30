// Faders. A small one (sideways or upright, for levels inside a panel), a mixer fader (upright,
// with a dB scale and its level under it) and a strip fader (upright, only a thin line and a cap:
// the Mixer window's skinny strips, whose level shows elsewhere). The input layer drags them so
// the cap follows the hand. They only draw.

import { el, markControl, markValue, setText, setClass } from './dom.js';
import { toNorm, isBipolar } from '../../input/paramMath.js';
import { formatValue } from './format.js';

/** @typedef {import('./dom.js').ParamDef} ParamDef */

/**
 * @typedef {Object} FaderState
 * @property {number} value
 * @property {boolean} [active]
 * @property {boolean} [off]
 * @property {number|null} [mod]          modulation depth in fader travel (-1..1), null = none assigned
 * @property {{scope: string, id: string, amount: number}|null} [ring]
 *           the route whose depth an Alt + drag on the fader changes (the fader carries a hidden
 *           part with that scope and id for the input layer), null = none
 * @property {boolean} [dropReady]        a modulation chip is being dragged and this fader would take it
 * @property {boolean} [drop]             the chip is over it
 */

/** Marks on the mixer fader's scale, in dB. */
const SCALE_DB = [0, -6, -12, -24, -48];

/**
 * Builds a fader.
 * @param {{def: ParamDef, scope: string, label?: string, orient?: 'h'|'v', variant?: 'small'|'mixer'|'strip',
 *          gainDb?: boolean}} opts   gainDb: the value is a gain shown in dB, with a fader law.
 *          'strip': upright, the track and the cap only (no name, no scale, no value on show; the
 *          value is still its aria-valuetext, and `text` hands it to the caller)
 * @returns {{el: HTMLElement, update: (state: FaderState) => void, text: () => string}}
 */
export function createFader(opts) {
  const { def, scope } = opts;
  const variant = opts.variant || 'small';
  const orient = variant === 'mixer' || variant === 'strip' ? 'v' : (opts.orient || 'h');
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
  // How far modulation swings the value: a thin bar beside the lit part, in the modulation colour.
  const modBar = el('div', 'fader-mod');
  track.append(fill, modBar, thumb);
  // The route an Alt + drag changes: a part with no size that only carries data for the input layer.
  const ringPart = el('span', 'fader-ring');
  ringPart.hidden = true;
  root.append(ringPart);
  let ringKey = '';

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
  } else if (variant === 'strip') {
    root.append(track);
  } else {
    root.append(head, track);
  }

  // A param that goes both ways (pan) fills from the middle.
  const from = isBipolar(def) ? toNorm(0, def) : 0;

  return {
    el: root,
    text: () => valueText.textContent || '',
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
      const mod = state.mod === undefined ? null : state.mod;
      setClass(root, 'has-mod', mod !== null);
      if (mod !== null) {
        const to = Math.min(1, Math.max(0, n + mod));
        root.style.setProperty('--mod-lo', Math.min(n, to).toFixed(4));
        root.style.setProperty('--mod-hi', Math.max(n, to).toFixed(4));
      }
      const ring = state.ring || null;
      const rk = ring ? ring.scope + '|' + ring.id : '';
      if (rk !== ringKey) {
        ringKey = rk;
        if (ring) markControl(ringPart, 'knob', { id: ring.id, name: 'Depth', kind: 'number', min: -1, max: 1, default: 0, curve: 'lin' }, ring.scope);
        else delete ringPart.dataset.control;
      }
      if (ring) markValue(ringPart, ring.amount);
      setClass(root, 'is-drop-ready', !!state.dropReady);
      setClass(root, 'is-drop', !!state.drop);
    },
  };
}
