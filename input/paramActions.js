// Turns "move this control by so much" into paramChange actions. Shared by the pointer, the wheel,
// the keys and clicks, so every way of changing a value behaves the same and joins undo steps the
// same way. Values are always in real units (input/paramMath.js does the knob maths).

import { ACTION_PARAM_CHANGE } from './actions.js';
import { toNorm, fromNorm, snapValue, rangeOf, defaultOf } from './paramMath.js';

/** @typedef {import('./controls.js').ControlInfo} ControlInfo */

/**
 * @typedef {Object} ParamActions
 * @property {(info: ControlInfo, value: number, phase: 'start'|'move'|'end', gesture: string, via: string) => void} send
 * @property {(info: ControlInfo, value: number, via: string) => void} once         one-shot change (click, list, typed, reset)
 * @property {(info: ControlInfo, normSteps: number, via: string, wrap?: boolean) => void} nudge
 *           move by normSteps of the knob's travel (a stepped control moves by whole steps, sign only)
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

  /** @type {ParamActions['send']} */
  function send(info, value, phase, gesture, via) {
    emit(ACTION_PARAM_CHANGE, { target: { scope: info.target.scope, param: info.target.param }, value, phase, gesture, via });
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
    once(info, value, via) {
      const v = snapValue(value, info.def);
      const g = newGesture();
      last.el = null;
      send(info, v, 'end', g, via);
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
    reset(info) {
      last.el = null;
      send(info, defaultOf(info.def), 'end', newGesture(), 'reset');
    },
  };
}
