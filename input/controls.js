// Reads what an on-screen control is from its data attributes. The views write these attributes
// (view/widgets/dom.js, markControl) and this file reads them, so the input layer can work out a
// new value without knowing anything about the view that drew the control.
//
// The attributes (on the control's own element):
//   data-control   'knob' | 'fader' | 'toggle' | 'choice' | 'number'
//   data-scope     whose param it is, e.g. a track id, 'song' or 'master'
//   data-param     the param id, e.g. 'osc1.level'
//   data-kind      'number' | 'choice' | 'toggle'
//   data-min, data-max, data-default, data-step (optional)
//   data-curve     'lin' | 'exp' | 'gain'
//   data-value     the value it shows now, in real units
//   data-orient    'v' | 'h' (faders only)
//   data-mod       '1' when a modulation source may be dropped on it

/** @typedef {import('./paramMath.js').ParamLike} ParamLike */

/**
 * What a param action is aimed at.
 * @typedef {Object} ParamTarget
 * @property {string} scope
 * @property {string} param
 */

/**
 * @typedef {Object} ControlInfo
 * @property {HTMLElement} el
 * @property {string} control
 * @property {ParamTarget} target
 * @property {ParamLike} def
 * @property {number} value
 */

/**
 * @param {string|undefined} s
 * @param {number|undefined} fallback
 * @returns {number|undefined}
 */
function num(s, fallback) {
  if (s === undefined || s === '') return fallback;
  const n = Number(s);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Finds the control a DOM node belongs to, inside root.
 * @param {EventTarget|null} node
 * @param {Element} root
 * @returns {HTMLElement|null}
 */
export function findControl(node, root) {
  if (!(node instanceof Element)) return null;
  const el = node.closest('[data-control]');
  // An SVG part can be a control too (the modulation ring on a knob).
  if (!(el instanceof HTMLElement || el instanceof SVGElement) || !root.contains(el)) return null;
  if (el.getAttribute('aria-disabled') === 'true') return null;
  return /** @type {HTMLElement} */ (el);
}

/**
 * Reads a control's description from its attributes.
 * @param {HTMLElement} el
 * @returns {ControlInfo}
 */
export function readControl(el) {
  const d = el.dataset;
  /** @type {ParamLike} */
  const def = {
    kind: /** @type {any} */ (d.kind || 'number'),
    min: num(d.min, 0),
    max: num(d.max, 1),
    default: num(d.default, undefined),
    curve: d.curve || 'lin',
    step: num(d.step, undefined),
  };
  return {
    el,
    control: d.control || '',
    target: { scope: d.scope || '', param: d.param || '' },
    def,
    value: num(d.value, def.min) || 0,
  };
}

/**
 * True when the node is somewhere the player types text, so keys must be left alone.
 * @param {EventTarget|null} node
 * @returns {boolean}
 */
export function isTextField(node) {
  if (!(node instanceof HTMLElement)) return false;
  if (node.isContentEditable) return true;
  if (node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement) return true;
  if (node instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'color', 'file'].includes(node.type);
  }
  return false;
}
