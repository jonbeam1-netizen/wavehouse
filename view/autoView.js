// Automation as the screens see it (item 58, song format 10). Pure helpers, no DOM: which control a
// scope and param name as an automation target, what a target is called and how its values read,
// and where a clip's block lies under the song position. appAuto.js uses the same answers.
//
// The scopes the controls carry (view/synth/paramInfo.js) and the targets of song/auto.js:
//   '<trackId>' + a number param          -> { kind: 'param', id: trackId, param }
//   'track:<trackId>' + volume | pan      -> { kind: 'track', id: trackId, param }
//   'fx:<trackId>:<fxId>' + a number param -> { kind: 'fx', id: trackId, sub: fxId, param }
//   'mix:<n>' + volume | pan              -> { kind: 'mix', id: String(n), param }
//   'slot:<fxId>' + a number param         -> { kind: 'slot', id: fxId, param }
// Choices and switches (a wave, a filter type, mute, on) are never automated; neither is the
// tempo (it moves the clock itself) nor a route's amount (not yet: suggested).

import { autoTravel, cleanTarget, autoSongValue, sortedPoints } from '../song/auto.js';
import { paramInfo } from './synth/paramInfo.js';
import { formatValue } from './widgets/format.js';
import { STEPS_PER_BAR } from '../song/song.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../song/auto.js').AutoTarget} AutoTarget */
/** @typedef {import('../song/auto.js').AutoClip} AutoClip */

/**
 * The automation target a control names, or null when it cannot be automated.
 * @param {Song} song
 * @param {Defs} defs
 * @param {string} scope
 * @param {string} param
 * @returns {AutoTarget|null}
 */
export function targetOfControl(song, defs, scope, param) {
  /** @type {any} */
  let t = null;
  if (scope.startsWith('mix:')) t = { kind: 'mix', id: String(Number(scope.slice(4))), sub: '', param };
  else if (scope.startsWith('track:')) t = { kind: 'track', id: scope.slice(6), sub: '', param };
  else if (scope.startsWith('slot:')) t = { kind: 'slot', id: scope.slice(5), sub: '', param };
  else if (scope.startsWith('fx:')) {
    const cut = scope.indexOf(':', 3);
    if (cut > 3) t = { kind: 'fx', id: scope.slice(3, cut), sub: scope.slice(cut + 1), param };
  } else if (song.tracks[scope]) t = { kind: 'param', id: scope, sub: '', param };
  const clean = t ? cleanTarget(t) : null;
  return clean && autoTravel(song, defs, clean) ? clean : null;
}

/**
 * The scope and param of the control a target names (the other way round from targetOfControl).
 * @param {AutoTarget} t
 * @returns {{scope: string, param: string}}
 */
export function controlOfTarget(t) {
  if (t.kind === 'mix') return { scope: 'mix:' + t.id, param: t.param };
  if (t.kind === 'track') return { scope: 'track:' + t.id, param: t.param };
  if (t.kind === 'slot') return { scope: 'slot:' + t.id, param: t.param };
  if (t.kind === 'fx') return { scope: 'fx:' + t.id + ':' + t.sub, param: t.param };
  return { scope: t.id, param: t.param };
}

/**
 * What a target is called: who it belongs to and the control ("Glass Pad", "Filter 1 Cutoff"), and
 * whether it is in the song now.
 * @param {Song} song
 * @param {Defs} defs
 * @param {AutoTarget} t
 * @returns {{owner: string, what: string, here: boolean}}
 */
export function targetName(song, defs, t) {
  const c = controlOfTarget(t);
  const info = paramInfo(song, defs, c.scope, c.param);
  const track = (t.kind === 'param' || t.kind === 'track' || t.kind === 'fx') ? song.tracks[t.id] : null;
  if (!info || !autoTravel(song, defs, t)) return { owner: track ? track.name : '', what: 'not in the song any more', here: false };
  if (t.kind === 'mix' || t.kind === 'slot') return { owner: '', what: info.name, here: true };
  if (t.kind === 'track') return { owner: track ? track.name : '', what: t.param === 'volume' ? 'Volume' : 'Pan', here: true };
  return { owner: track ? track.name : '', what: info.name, here: true };
}

/**
 * A value of a target in its own words ("1.20 kHz", "L 30", "-6.0 dB"), or '' when it is gone.
 * @param {Song} song
 * @param {Defs} defs
 * @param {AutoTarget} t
 * @param {number} value   real units
 * @returns {string}
 */
export function targetText(song, defs, t, value) {
  const d = autoTravel(song, defs, t);
  if (!d) return '';
  const gain = t.param === 'volume' && (t.kind === 'mix' || t.kind === 'track');
  return formatValue(value, /** @type {any} */ (d), gain ? { gainDb: true } : undefined);
}

/**
 * The control's own value now (the song's), or NaN.
 * @param {Song} song
 * @param {AutoTarget} t
 * @returns {number}
 */
export function targetValue(song, t) {
  return autoSongValue(song, t);
}

/**
 * Where the song position is inside a clip: the tick of the clip under the first of its blocks that
 * lies under the step, or -1 when none does.
 * @param {Song} song
 * @param {string} clipId
 * @param {number} step
 * @returns {number}
 */
export function clipTickAt(song, clipId, step) {
  const clip = song.autos ? song.autos[clipId] : null;
  if (!clip) return -1;
  for (const id of Object.keys(song.placements)) {
    const pl = song.placements[id];
    if (pl.patternId !== clipId || step < pl.startStep || step >= pl.startStep + pl.lengthSteps) continue;
    const len = clip.lengthSteps * 24;
    const t = ((step - pl.startStep + (pl.offsetSteps || 0)) * 24) % len;
    return t < 0 ? t + len : t;
  }
  return -1;
}

/**
 * A clip's line as points in order (a copy-free view for drawing).
 * @param {AutoClip} clip
 * @returns {import('../song/auto.js').AutoPoint[]}
 */
export function clipPoints(clip) {
  return sortedPoints(clip);
}

/** The length choices of the editor, in steps: whole bars. */
export const AUTO_LENGTHS = Object.freeze([1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64].map((b) => b * STEPS_PER_BAR));

/**
 * The place in AUTO_LENGTHS of a clip's length: its own, else the nearest shorter one.
 * @param {number} steps
 * @returns {number}
 */
export function lengthIndex(steps) {
  let k = 0;
  for (let i = 0; i < AUTO_LENGTHS.length; i++) if (AUTO_LENGTHS[i] <= steps) k = i;
  return k;
}

/**
 * A length in words: "4 bars", "1 bar", "12 steps".
 * @param {number} steps
 * @returns {string}
 */
export function lengthText(steps) {
  if (steps % STEPS_PER_BAR === 0) { const b = steps / STEPS_PER_BAR; return b + (b === 1 ? ' bar' : ' bars'); }
  return steps + ' steps';
}
