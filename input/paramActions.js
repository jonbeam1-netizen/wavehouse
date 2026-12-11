// Turns "move this control by so much" into paramChange actions. Shared by the pointer, the wheel,
// the keys and clicks, so every way of changing a value behaves the same and joins undo steps the
// same way. Values are always in real units (input/paramMath.js does the knob maths).

import { ACTION_PARAM_CHANGE } from './actions.js';
import { toNorm, fromNorm, snapValue, rangeOf, defaultOf } from './paramMath.js';

/** @typedef {import('./controls.js').ControlInfo} ControlInfo */

/**
 * @typedef {Object} ParamActions
 * @property {(info: ControlInfo, value: number, phase: 'start'|'move'|'end', gesture: string, via: string) => void} send
 * @property {(info: ControlInfo, value: number, via: string, mods?: {ctrl: boolean, shift: boolean, alt: boolean}) => void} once
 *           one-shot change (click, list, typed, reset); mods: the keys held during a click
 * @property {(info: ControlInfo, normSteps: number, via: string, wrap?: boolean) => void} nudge
 *           move by normSteps of the knob's travel (a stepped control moves by whole steps, sign only)
 * @property {(info: ControlInfo, amount: number, via: string) => void} stepBy
 *           item 87: move by an amount in the value's own units (the tempo's 1 BPM or 0.01), quick
 *           repeats joined into one undo step like nudge
 * @property {(info: ControlInfo) => void} reset   back to the default
 */

/**
 * @param {(type: string, fields: Object) => void} emit
 * @param {() => string} newGesture
 * @param {() => number} joinMs   how close together repeated nudges must be to share one undo step
 * @returns {ParamActions}
 */
export function createParamActions(emit, newGesture, joinMs) {
  // The last one-shot change, so quick repeats (wheel ticks, held arrow keys) on the same control
  // become one undo step, and build on the value just sent even if the view has not redrawn yet.
  /** @type {{el: HTMLElement|null, via: string, at: number, gesture: string, value: number}} */
  const last = { el: null, via: '', at: 0, gesture: '', value: 0 };

  /**
   * @param {ControlInfo} info
   * @param {number} value
   * @param {'start'|'move'|'end'} phase
   * @param {string} gesture
   * @param {string} via
   * @param {{ctrl: boolean, shift: boolean, alt: boolean}} [mods]  the keys held during a click
   * @returns {void}
   */
  function send(info, value, phase, gesture, via, mods) {
    /** @type {Object<string, any>} */
    const fields = { target: { scope: info.target.scope, param: info.target.param }, value, phase, gesture, via };
    if (mods) fields.mods = mods;
    emit(ACTION_PARAM_CHANGE, fields);
  }

  /**
   * @param {ControlInfo} info
   * @param {string} via
   * @returns {{gesture: string, base: number}}
   */
  function joined(info, via) {
    const now = performance.now();
    const join = last.el === info.el && last.via === via && now - last.at < joinMs();
    const gesture = join ? last.gesture : newGesture();
    return { gesture, base: join ? last.value : info.value };
  }

  /**
   * @param {ControlInfo} info
   * @param {number} value
   * @param {string} via
   * @param {string} gesture
   * @returns {void}
   */
  function remember(info, value, via, gesture) {
    last.el = info.el; last.via = via; last.at = performance.now(); last.gesture = gesture; last.value = value;
  }

  return {
    send,
    once(info, value, via, mods) {
      const v = snapValue(value, info.def);
      const g = newGesture();
      last.el = null;
      send(info, v, 'end', g, via, mods);
    },
    nudge(info, normSteps, via, wrap) {
      const { gesture, base } = joined(info, via);
      const def = info.def;
      let v;
      if (def.kind === 'choice' || def.kind === 'toggle') {
        const { min, max } = rangeOf(def);
        v = Math.round(base) + (normSteps > 0 ? 1 : -1);
        if (wrap) v = v > max ? min : v < min ? max : v;
        v = snapValue(v, def);
      } else {
        v = snapValue(fromNorm(toNorm(base, def) + normSteps, def), def);
      }
      remember(info, v, via, gesture);
      if (v !== base) send(info, v, 'end', gesture, via);
    },
    stepBy(info, amount, via) {
      // Item 87: by an amount in the value's own units (the tempo: 1 BPM, 0.01), joined like nudge.
      const { gesture, base } = joined(info, via);
      const v = snapValue(base + amount, info.def);
      remember(info, v, via, gesture);
      if (v !== base) send(info, v, 'end', gesture, via);
    },
    reset(info) {
      last.el = null;
      send(info, defaultOf(info.def), 'end', newGesture(), 'reset');
    },
  };
}
