// Sticky modifier keys (item 64, phone mode part 2). A phone has no Shift, Ctrl or Alt, so the phone
// bar has three buttons that latch them: tapped on, the key counts as held for every press, drag,
// click and wheel that follows, until it is tapped off again. Inside the one input layer: the
// buttons carry data-sticky="shift" | "ctrl" | "alt", input/input.js toggles the latch here and
// reports the new state as the action stickyMods { shift, ctrl, alt } (so the screen can light the
// buttons), and input/pointer.js and input/input.js read the keys of an event through keysOf(), which
// adds what is latched to what the event says. Nothing else in the game reads the latch.

/**
 * The keys an event carries, with what is latched added.
 * @typedef {Object} Keys
 * @property {boolean} shiftKey
 * @property {boolean} ctrlKey
 * @property {boolean} altKey
 * @property {boolean} metaKey
 */

/**
 * @typedef {Object} StickyMods
 * @property {{shift: boolean, ctrl: boolean, alt: boolean}} on    what is latched now
 * @property {(key: string) => boolean} toggle                      flips one key; false for an unknown key
 * @property {() => void} clear                                     lets every key go
 * @property {(ev: {shiftKey?: boolean, ctrlKey?: boolean, altKey?: boolean, metaKey?: boolean}) => Keys} keysOf
 */

/** @returns {StickyMods} */
export function createSticky() {
  const on = { shift: false, ctrl: false, alt: false };
  return {
    on,
    toggle(key) {
      if (key !== 'shift' && key !== 'ctrl' && key !== 'alt') return false;
      on[key] = !on[key];
      return true;
    },
    clear() { on.shift = on.ctrl = on.alt = false; },
    keysOf(ev) {
      return {
        shiftKey: !!ev.shiftKey || on.shift,
        ctrlKey: !!ev.ctrlKey || on.ctrl,
        altKey: !!ev.altKey || on.alt,
        metaKey: !!ev.metaKey,
      };
    },
  };
}
