// The one input layer (build rule 8): it turns devices into actions. No other file in the game
// listens for keys, the mouse, the wheel, pointers or touch. The views mark what a control is with
// data attributes (see input/controls.js) and this layer reports what the player did with it.
// Pointer events are used throughout, so touch and pens work through the same code later.
//
// ---- How to use it ----
//
//   const input = startInput(root, onAction, { keymap? })
//   onAction(type, action)      type is the action's name (a string, from input/actions.js) and
//                               action is the whole object { type, ... }. Code that only looks at
//                               the first argument (main.js) keeps working.
//   input.registerSurface({ name, element, hit(x, y) -> target })  returns an unregister function
//   input.octave()              -> { octave, base }   the PC piano's octave shift and lowest note
//   input.ready                 a Promise, settled once data/keymap.json is loaded (keys and drags
//                               start working then; clicks work at once)
//   input.stop()                removes every listener (test pages)
//
// ---- The actions ----
//
//   any data-action click   { type: <the data-action value>, ...every other data-* attribute as a
//                             string (data-id -> id), target?: {scope, param} when data-param is set }
//   paramChange    { target: {scope, param}, value (real units), phase: 'start'|'move'|'end',
//                    gesture, via: 'drag'|'wheel'|'key'|'click'|'list'|'type'|'reset' }
//                  A drag sends start, move..., end with one gesture string. One-shot changes
//                  (click, wheel tick, arrow key, reset, typed value) send only 'end'; quick
//                  repeats on the same control (wheel, held arrow) share one gesture, so the store
//                  can make them one undo step. Escape during a drag sends 'end' with the old value.
//   lfoShapeChange { target: {scope, index}, shape: LfoShape (complete), phase, gesture }
//   surfaceHover   { surface, target: {scope, index, part, at} | null }     for highlighting
//   modDrag        { source, phase: 'start'|'move'|'end', x, y (screen px), over: {scope, param} | null }
//   modAssign      { source, target: {scope, param} }     a chip was dropped on a knob with data-mod="1"
//   noteOn         { pitch (0..127), vel (0..1) }          noteOff { pitch }
//   octaveChange   { octave, base }
//   playToggle, undo, redo, deleteSelection, cancel        {} (shortcuts; see data/keymap.json)
//   choiceOpen, tabSelect                                  data-action clicks the widgets use
//
// ---- What the devices do ----
//
//   knob, fader   drag up/down (a sideways fader: left/right), Shift = fine, double-click = default,
//                 wheel = nudge, arrow keys / Page Up / Page Down / Home / End when focused
//   toggle        click (or Enter/Space when reached with Tab)
//   choice        the arrows step (and wrap), the name opens the list (choiceOpen), a list item
//                 picks, wheel and arrow keys step
//   number box    drag like a knob; a click without dragging starts typing; Enter keeps, Escape undoes
//   mod chip      drag it onto a knob that takes modulation
//   surfaces      see input/surfaces.js and input/surfaces/*.js
//   PC keyboard   two rows as a piano (Z row and Q row), - and = move the octave. Key repeat is
//                 ignored, nothing fires while typing in a text field, and every held note is let
//                 go when the window loses focus. Space plays and stops, except on a button reached
//                 with Tab, where it presses the button.

import { findControl, readControl } from './controls.js';
import { createParamActions } from './paramActions.js';
import { startPointer } from './pointer.js';
import { startKeyboard } from './keyboard.js';

/** @typedef {import('./keyboard.js').Keymap} Keymap */
/** @typedef {import('./surfaces.js').Surface} Surface */

/**
 * @typedef {Object} InputHandle
 * @property {(surface: Surface) => () => void} registerSurface
 * @property {() => {octave: number, base: number}} octave
 * @property {Promise<void>} ready
 * @property {() => void} stop
 */

/**
 * Starts listening.
 * @param {HTMLElement} root   the element the whole game is drawn in (controls outside it are ignored;
 *                             the keyboard is heard on the whole window)
 * @param {(type: string, action: Object) => void} onAction
 * @param {{keymap?: Keymap}} [options]  pass the key map to skip loading data/keymap.json
 * @returns {InputHandle}
 */
export function startInput(root, onAction, options) {
  const stopper = new AbortController();
  const signal = stopper.signal;
  /** @type {Keymap|null} */
  let keymap = options && options.keymap ? options.keymap : null;

  /**
   * @param {string} type
   * @param {Object} fields
   * @returns {void}
   */
  const emit = (type, fields) => onAction(type, Object.assign({ type }, fields));

  let gestureCount = 0;
  /** @returns {string} a string that is the same for one whole gesture and new for the next */
  const newGesture = () => 'in' + (++gestureCount);

  const params = createParamActions(emit, newGesture, () => (keymap ? keymap.drag.gestureJoinMs : 600));
  const pointer = startPointer({ root, signal, emit, newGesture, params, drag: () => (keymap ? keymap.drag : null) });
  const keys = startKeyboard({ root, signal, emit, params, pointer, keymap: () => keymap });

  // Clicks: toggles, choice arrows and list items become paramChange; anything else with a
  // data-action is reported by name. Buttons work with the mouse and with the keyboard (Tab, then
  // Enter or Space), because the browser turns both into the same "click".
  root.addEventListener('click', (event) => {
    const node = event.target instanceof Element ? event.target : null;
    if (!node) return;
    const control = findControl(node, root);
    if (control && control.dataset.control === 'toggle') {
      const info = readControl(control);
      params.once(info, info.value >= 0.5 ? 0 : 1, 'click');
      return;
    }
    if (control && control.dataset.control === 'choice') {
      const stepper = node.closest('[data-choice-step]');
      if (stepper instanceof HTMLElement) {
        params.nudge(readControl(control), Number(stepper.dataset.choiceStep) || 1, 'click', true);
        return;
      }
      const item = node.closest('[data-choice-index]');
      if (item instanceof HTMLElement) {
        params.once(readControl(control), Number(item.dataset.choiceIndex), 'list');
        return;
      }
    }
    const target = node.closest('[data-action]');
    if (!(target instanceof HTMLElement) || !root.contains(target)) return;
    if (target instanceof HTMLButtonElement && target.disabled) return;
    const name = target.getAttribute('data-action');
    if (!name) return;
    /** @type {Object<string, any>} */
    const action = { type: name };
    for (const [key, value] of Object.entries(target.dataset)) if (key !== 'action') action[key] = value;
    if (target.dataset.param) action.target = { scope: target.dataset.scope || '', param: target.dataset.param };
    onAction(name, action);
  }, { signal });

  // A typed value in a number box is kept when the box loses focus or Enter is pressed.
  root.addEventListener('change', (event) => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement) || el.dataset.control !== 'number') return;
    const typed = parseFloat(el.value.replace(',', '.'));
    if (!Number.isFinite(typed)) { el.value = el.defaultValue; return; }
    params.once(readControl(el), typed, 'type');
  }, { signal });

  const ready = keymap
    ? Promise.resolve()
    : fetch(new URL('../data/keymap.json', import.meta.url))
      .then((r) => { if (!r.ok) throw new Error('data/keymap.json could not be read'); return r.json(); })
      .then((json) => { keymap = json; })
      // Without the key map, clicks still work; keys and drags stay off. Say so in the console.
      .catch((err) => { console.error('Input: ' + err.message); });

  return {
    registerSurface: pointer.registerSurface,
    octave: keys.octave,
    ready,
    stop() {
      keys.releaseAll();
      stopper.abort();
    },
  };
}
