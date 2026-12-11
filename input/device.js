// What kind of screen and pointer this is (item 64, phone mode part 2). Part of the input layer,
// because it asks the browser about the device: no other file does.
//
// Phone mode is on when the address says ?phone=1 (tests, or a player who wants it), off with
// ?phone=0, and otherwise on by itself for a small touch screen: every pointer is a finger (no
// mouse or pen anywhere: a laptop with a touch screen stays a PC) and the screen's short side is at
// most the "maxShortSide" of data/layouts.json "phone" (a phone, or a small tablet such as 768 x 1024).
// It is decided once, when the game starts; turning the phone round keeps it.

/**
 * @param {Window} win
 * @param {{maxShortSide?: number}|null|undefined} cfg   data/layouts.json "phone"
 * @returns {boolean}
 */
export function phoneMode(win, cfg) {
  const asked = new URLSearchParams(win.location.search).get('phone');
  if (asked === '1') return true;
  if (asked === '0') return false;
  const mm = (/** @type {string} */ q) => !!win.matchMedia && win.matchMedia(q).matches;
  const fingersOnly = mm('(pointer: coarse)') && !mm('(any-pointer: fine)');
  const scr = win.screen || { width: win.innerWidth, height: win.innerHeight };
  const short = Math.min(scr.width || win.innerWidth, scr.height || win.innerHeight);
  return fingersOnly && short <= ((cfg && cfg.maxShortSide) || 820);
}
