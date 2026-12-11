// Batch 1 (item 23 D): Tap tempo. The Tap button beside the tempo in the top bar (and its key,
// data/keymap.json): tap along with the beat. From the second tap on, the tempo box shows the tempo
// of the last taps (their average; data/tuning.json "tap" says how many). A pause longer than
// resetMs ends the tapping, and only then is the song's tempo set: one edit (one undo step, one
// message to friends), not one per tap. A tap after that pause starts a new tapping.

import * as A from './input/actions.js';

/** data/tuning.json "tap", with the values used when the file has none. */
const TAP_DEFAULTS = Object.freeze({ maxTaps: 8, resetMs: 2000, round: 0.1 });

/**
 * The tempo a list of tap times makes: 60 000 over the average gap, or 0 with fewer than two taps.
 * @param {number[]} times   ms, oldest first
 * @returns {number}
 */
export function tapBpm(times) {
  if (times.length < 2) return 0;
  const span = times[times.length - 1] - times[0];
  if (!(span > 0)) return 0;
  return (60000 * (times.length - 1)) / span;
}

/**
 * @typedef {Object} TapDeps
 * @property {import('./song/song.js').Defs} defs
 * @property {import('./song/store.js').Store} store
 * @property {import('./engine/engine.js').Engine} engine   for data/tuning.json (engine.data.tuning)
 * @property {import('./uiState.js').UiState} ui
 * @property {(what: string) => void} redraw
 * @property {() => number} [now]   the clock (ms); performance.now by default
 */

/**
 * @param {TapDeps} deps
 * @returns {{handle: (type: string, action: any) => boolean, tap: () => void, finish: () => void}}
 */
export function createTapTempo(deps) {
  const { defs, store, ui, redraw } = deps;
  const now = deps.now || (() => performance.now());
  /** @type {number[]} */
  let times = [];
  /** @type {any} */
  let timer = 0;

  /** @returns {typeof TAP_DEFAULTS} */
  function numbers() {
    const t = deps.engine.data && deps.engine.data.tuning ? deps.engine.data.tuning.tap : null;
    return Object.assign({}, TAP_DEFAULTS, t || {});
  }

  /**
   * The tempo of the taps, inside the song's limits and rounded (0 = not enough taps yet).
   * @returns {number}
   */
  function tempoNow() {
    const raw = tapBpm(times);
    if (!raw) return 0;
    const step = numbers().round > 0 ? numbers().round : 0.01;
    const v = Math.round(raw / step) * step;
    return Math.max(defs.limits.bpmMin, Math.min(defs.limits.bpmMax, Number(v.toFixed(2))));
  }

  /** The pause came: the song gets the tapped tempo (one edit). @returns {void} */
  function finish() {
    clearTimeout(timer);
    timer = 0;
    const bpm = ui.tap.bpm;
    times = [];
    ui.tap = { count: 0, bpm: 0 };
    if (bpm > 0 && bpm !== store.song.bpm) store.request({ op: 'songSet', key: 'bpm', value: bpm });
    redraw('top');
  }

  /** One tap. @returns {void} */
  function tap() {
    const N = numbers();
    const t = now();
    // A tap long after the last one: that tapping is over (set it), this one starts a new one.
    if (times.length > 0 && t - times[times.length - 1] > N.resetMs) finish();
    times.push(t);
    // The average of the last taps: at most maxTaps of them.
    while (times.length > Math.max(2, N.maxTaps)) times.shift();
    ui.tap = { count: ui.tap.count + 1, bpm: tempoNow() };
    clearTimeout(timer);
    timer = setTimeout(finish, N.resetMs);
    redraw('top');
  }

  /**
   * @param {string} type
   * @param {any} action
   * @returns {boolean}
   */
  function handle(type, action) {
    if (type !== A.ACTION_TAP_TEMPO) return false;
    void action;
    tap();
    return true;
  }

  return { handle, tap, finish };
}
