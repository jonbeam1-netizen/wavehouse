// The keyboard part of the input layer: the PC keyboard as a piano, the shortcuts, arrow keys on a
// focused knob, and typing in a number box. The key maps come from data/keymap.json.

import { ACTION_NOTE_ON, ACTION_NOTE_OFF, ACTION_OCTAVE_CHANGE, ACTION_CANCEL, ACTION_UNDO, ACTION_REDO } from './actions.js';
import { findControl, readControl, isTextField } from './controls.js';
import { rangeOf } from './paramMath.js';

/** @typedef {import('./paramActions.js').ParamActions} ParamActions */
/** @typedef {import('./pointer.js').PointerLayer} PointerLayer */

/**
 * data/keymap.json
 * @typedef {Object} Keymap
 * @property {{velocity: number, base: number, keys: Object<string, number>, labels?: Object<string, string>,
 *             octaveDown: string[], octaveUp: string[], octaveMin: number, octaveMax: number,
 *             sustain?: string[], pads?: Object<string, number>}} piano   sustain: the keys that work as the sustain
 *             pedal (batch 5b); pads: the pad (0 = pad 1) each key hits on a drum track (item 149)
 * @property {{code: string, action: string, ctrl?: boolean, shift?: boolean, alt?: boolean, anywhere?: boolean, fields?: Object}[]} shortcuts
 * @property {import('./pointer.js').DragConfig} drag
 */

/**
 * @typedef {Object} KeyboardDeps
 * @property {HTMLElement} root
 * @property {AbortSignal} signal
 * @property {(type: string, fields: Object) => void} emit
 * @property {ParamActions} params
 * @property {PointerLayer} pointer
 * @property {() => Keymap|null} keymap
 * @property {(source: string, down: boolean) => void} [pedal]   the sustain pedal (input/sustain.js)
 */

/**
 * @typedef {Object} KeyboardLayer
 * @property {() => {octave: number, base: number}} octave   the piano's octave shift and lowest note
 * @property {(n: number) => {octave: number, base: number}} setOctave   batch 3 (item 22 A): sets the octave
 *           shift (Settings), kept inside the key map's octaveMin..octaveMax; held keys still let go right
 * @property {() => void} releaseAll                         note-off for every held key
 * @property {() => {offset: number, label: string}[]} labels   batch 1: the letter of each piano key, by its
 *                                                            semitones over the lowest note (for the on-screen piano)
 */

/** Shortcuts that may repeat while the keys are held (undo many steps). */
const REPEATABLE = [ACTION_UNDO, ACTION_REDO];

/** Some setups (remote desktops, on-screen keyboards) send no key code; work it out from the key. */
const PUNCTUATION = { '-': 'Minus', '=': 'Equal', ',': 'Comma', '.': 'Period', ';': 'Semicolon', '/': 'Slash', ' ': 'Space' };

/**
 * The physical key code, or a best guess from the key when the browser gave none.
 * @param {KeyboardEvent} ev
 * @returns {string}
 */
function codeOf(ev) {
  if (ev.code) return ev.code;
  const k = ev.key || '';
  if (/^[a-z]$/i.test(k)) return 'Key' + k.toUpperCase();
  if (/^[0-9]$/.test(k)) return 'Digit' + k;
  return /** @type {Object<string, string>} */ (PUNCTUATION)[k] || k;
}

/**
 * @param {KeyboardDeps} deps
 * @returns {KeyboardLayer}
 */
export function startKeyboard(deps) {
  const { root, signal, emit, params, pointer } = deps;
  /** Held piano keys: key code -> the pitch it started, so an octave change cannot strand a note. */
  const held = new Map();
  let octave = 0;
  /** Space was turned into play/stop, so its keyup must not click a button either. */
  let spaceTaken = false;

  /** @returns {number} */
  function base() {
    const km = deps.keymap();
    return (km ? km.piano.base : 48) + 12 * octave;
  }

  /** @returns {void} */
  function releaseAll() {
    for (const pitch of held.values()) emit(ACTION_NOTE_OFF, { pitch });
    held.clear();
  }

  /**
   * True when Space should be left to the browser: a button reached with Tab (not the mouse) is
   * focused, so Space presses it, as people who use the keyboard expect.
   * @param {EventTarget|null} node
   * @returns {boolean}
   */
  function spaceBelongsToButton(node) {
    if (!(node instanceof HTMLElement) || !tabbing) return false;
    const pressable = node instanceof HTMLButtonElement || node.getAttribute('role') === 'button' || node.getAttribute('role') === 'tab';
    return pressable && node.offsetParent !== null;
  }

  // Whether the player is moving around with Tab (true) or the pointer (false). The browser's own
  // :focus-visible turns on at any key press, so it cannot tell a clicked button from a tabbed one.
  let tabbing = false;
  window.addEventListener('pointerdown', () => { tabbing = false; }, { signal, capture: true });

  /**
   * Typing in a number box or a named text field (data-change): Enter keeps the typed value,
   * Escape puts the old one back.
   * @param {KeyboardEvent} ev
   * @returns {void}
   */
  function numberBoxKey(ev) {
    const el = ev.target;
    // Item 146: a field with data-arrows sends that action with { dir: '-1'|'1', via: 'key' } on Up /
    // Down (the Drum picker's search box steps through the list while the text stays put).
    if (el instanceof HTMLInputElement && el.dataset.arrows && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      emit(el.dataset.arrows, { dir: ev.key === 'ArrowUp' ? '-1' : '1', via: 'key' });
      return;
    }
    // Batch 6: a field with data-escape sends that action on Escape (the help screen's search closes it).
    if (el instanceof HTMLInputElement && el.dataset.escape && ev.key === 'Escape') {
      ev.preventDefault();
      el.blur();
      emit(el.dataset.escape, {});
      return;
    }
    if (!(el instanceof HTMLInputElement) || (el.dataset.control !== 'number' && !el.dataset.change)) return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      // Blurring sends the field's text (input.js, focusout); a field with data-enter then also
      // sends its action (Enter in the join code field joins).
      const after = el.dataset.enter || '';
      el.blur();
      if (after) emit(after, {});
    }
    else if (ev.key === 'Escape') {
      ev.preventDefault();
      el.value = el.defaultValue;
      el.blur();
      // Item 142: marked as the Escape of a field, so what holds the field (the folded band's open
      // zone round a macro's name box) stays open: one Escape closes one thing.
      emit(ACTION_CANCEL, { field: '1' });
    }
  }

  /**
   * The shortcut these keys make, or null. Modifier keys must match exactly, so Ctrl+Shift+Z is
   * not also Ctrl+Z.
   * @param {Keymap} km
   * @param {KeyboardEvent} ev
   * @param {string} code
   * @returns {Keymap['shortcuts'][number]|null}
   */
  function shortcutOf(km, ev, code) {
    const ctrl = ev.ctrlKey || ev.metaKey;
    for (const s of km.shortcuts) {
      if (s.code === code && !!s.ctrl === ctrl && !!s.shift === ev.shiftKey && !!s.alt === ev.altKey) return s;
    }
    return null;
  }

  window.addEventListener('keydown', (ev) => {
    const km = deps.keymap();
    if (!km) return;
    if (isTextField(ev.target)) {
      // A few shortcuts work while typing too (Ctrl+S: the browser's own save-page box must not open).
      const s = shortcutOf(km, ev, codeOf(ev));
      if (s && s.anywhere) {
        ev.preventDefault();
        if (!ev.repeat) emit(s.action, Object.assign({}, s.fields || {}));
        return;
      }
      numberBoxKey(ev);
      return;
    }
    const ctrl = ev.ctrlKey || ev.metaKey;
    const code = codeOf(ev);
    if (code === 'Tab') { tabbing = true; return; }

    // Escape first calls off a drag in progress (the value goes back), and does nothing else.
    if (code === 'Escape' && pointer.cancel()) { ev.preventDefault(); return; }

    // Arrow keys on a focused knob, fader, choice or number box. These come before the shortcuts,
    // so the arrows only nudge notes and blocks when no control has the focus.
    const focused = findControl(document.activeElement, root);
    if (focused && !ctrl && !ev.altKey) {
      const cfg = km.drag;
      const info = readControl(focused);
      const fine = ev.shiftKey ? cfg.fineFactor : 1;
      /** @type {number|null} */
      let step = null;
      if (ev.key === 'ArrowUp' || ev.key === 'ArrowRight') step = cfg.keyStep * fine;
      else if (ev.key === 'ArrowDown' || ev.key === 'ArrowLeft') step = -cfg.keyStep * fine;
      else if (ev.key === 'PageUp') step = cfg.pageStep;
      else if (ev.key === 'PageDown') step = -cfg.pageStep;
      if (step !== null && focused.dataset.control !== 'toggle') {
        ev.preventDefault();
        params.nudge(info, step, 'key');
        return;
      }
      if ((ev.key === 'Home' || ev.key === 'End') && focused.dataset.control !== 'toggle') {
        ev.preventDefault();
        const r = rangeOf(info.def);
        params.once(info, ev.key === 'Home' ? r.min : r.max, 'key');
        return;
      }
    }

    // Shortcuts. Modifier keys must match exactly, so Ctrl+Shift+Z is not also Ctrl+Z.
    const s = shortcutOf(km, ev, code);
    if (s) {
      if (s.code === 'Space' && spaceBelongsToButton(ev.target)) return;
      ev.preventDefault();
      if (s.code === 'Space') spaceTaken = true;
      if (ev.repeat && !REPEATABLE.includes(s.action)) return;
      // A shortcut may carry fields for its action (the window keys name their window).
      emit(s.action, Object.assign({}, s.fields || {}));
      return;
    }

    // The piano. Ctrl, Alt and Cmd combinations belong to the browser and the shortcuts.
    if (ctrl || ev.altKey) return;
    const p = km.piano;
    // The sustain pedal key (batch 5b): held down = the pedal down.
    if (Array.isArray(p.sustain) && p.sustain.includes(code)) {
      ev.preventDefault();
      if (!ev.repeat && deps.pedal) deps.pedal('key', true);
      return;
    }
    if (p.octaveDown.includes(code) || p.octaveUp.includes(code)) {
      ev.preventDefault();
      if (ev.repeat) return;
      const next = Math.min(p.octaveMax, Math.max(p.octaveMin, octave + (p.octaveUp.includes(code) ? 1 : -1)));
      if (next === octave) return;
      octave = next;
      emit(ACTION_OCTAVE_CHANGE, { octave, base: base() });
      return;
    }
    const offset = p.keys[code];
    if (offset === undefined) return;
    // preventDefault also stops the browser's find-as-you-type on keys like '/'.
    ev.preventDefault();
    if (ev.repeat || held.has(code)) return;
    const pitch = base() + offset;
    if (pitch < 0 || pitch > 127) return;
    held.set(code, pitch);
    // Item 149: the pad this key hits on a drum track (keymap "pads"), so both rows start on pad 1.
    const pad = p.pads && Number.isInteger(p.pads[code]) ? p.pads[code] : undefined;
    emit(ACTION_NOTE_ON, pad === undefined ? { pitch, vel: p.velocity } : { pitch, vel: p.velocity, pad });
  }, { signal });

  window.addEventListener('keyup', (ev) => {
    const code = codeOf(ev);
    // Alt is held to move a window or a note freely. Let go on its own, it would hand the keyboard
    // to the browser's own menu: keep it here.
    if (code === 'AltLeft' || code === 'AltRight') ev.preventDefault();
    if (code === 'Space' && spaceTaken) { spaceTaken = false; ev.preventDefault(); }
    const km = deps.keymap();
    if (km && Array.isArray(km.piano.sustain) && km.piano.sustain.includes(code) && deps.pedal) { deps.pedal('key', false); return; }
    const pitch = held.get(code);
    if (pitch === undefined) return;
    held.delete(code);
    emit(ACTION_NOTE_OFF, { pitch });
  }, { signal });

  // No stuck notes: when the window loses focus the keyups never arrive, so let go of everything.
  // The pedal key's keyup would be lost too: the pedal lifts (after the keys, so nothing is left held).
  const liftKey = () => { if (deps.pedal) deps.pedal('key', false); };
  window.addEventListener('blur', () => { releaseAll(); liftKey(); pointer.finish(); }, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { releaseAll(); liftKey(); pointer.finish(); }
  }, { signal });

  return {
    octave: () => ({ octave, base: base() }),
    /** @param {number} n */
    setOctave(n) {
      const km = deps.keymap();
      const lo = km ? km.piano.octaveMin : -3;
      const hi = km ? km.piano.octaveMax : 4;
      if (Number.isInteger(n)) octave = Math.min(hi, Math.max(lo, n));
      return { octave, base: base() };
    },
    releaseAll,
    labels() {
      const km = deps.keymap();
      if (!km || !km.piano.labels) return [];
      /** @type {Map<number, string>} where two keys play one note, the one written later wins */
      const byOffset = new Map();
      for (const [code, offset] of Object.entries(km.piano.keys)) {
        const label = km.piano.labels[code];
        if (typeof label === 'string' && label && Number.isFinite(offset)) byOffset.set(offset, label);
      }
      return [...byOffset].map(([offset, label]) => ({ offset, label })).sort((a, b) => a.offset - b.offset);
    },
  };
}
