// Automation (song format 10, item 58): a knob or fader that moves by itself while the song plays.
// song/README.md, "Automation", says the rules in plain words. Pure: no DOM, no audio, no clock. The
// sound thread and the screens both use these functions, so what is drawn is what is heard.
//
// An automation clip (song.autos[id]) is a line drawn over a length of time, named after what it
// moves. Its blocks are ordinary placements on the playlist whose `patternId` names the clip instead
// of a pattern (an id is never both). Like a pattern, a clip loops at its own length inside a block
// that is longer, and a block may start part way into it (offsetSteps).
//
//   AutoClip   { id, name, color (-1 = the default), lengthSteps, target: AutoTarget, points: {[id]: AutoPoint} }
//   AutoTarget { kind, id, sub, param }          what it moves (only the shape is checked; it may name
//              kind 'param'  id: a track id, param: a synth, drum or sampler param that is a number
//                   'track'  id: a track id, param: 'volume' | 'pan'
//                   'fx'     id: a track id, sub: the id of one of its own effects, param: a number param of it
//                   'mix'    id: a mixer number as text ('0' = the master), param: 'volume' | 'pan'
//                   'slot'   id: the id of an effect in a mixer slot (wherever it sits), param: a number param of it
//              something that is not there (any more): such a clip is kept and moves nothing)
//   AutoPoint  { id, tick (0..lengthSteps * TICKS_PER_STEP), value (0..1), tension (-1..1) }
//
// A point's value is where along the control's travel it is (0 = the bottom of the knob or fader, 1 =
// the top), the same scale the knob is drawn and turned in: through the param's own curve (Hz and ms
// on a log scale) and the mixer's fader law for volumes. So a straight line drawn from 200 Hz to
// 2 kHz sweeps evenly by ear, and a clip stays valid when what it moves is removed (it needs no
// range of its own). A point's tension bends the stretch of line that starts at it (0 straight;
// the LFO's curve: the same shapeCurve formula as input/paramMath.js).
//
// While the song plays in Song mode (and in a WAV export), at every song step:
//   - a block of a clip of that target lies under the step: the value is the clip's line there (the
//     block that started last wins when two overlap; then the higher lane, then the id);
//   - between blocks and after the last one: the value the last block that ended before the step
//     ended on (it holds there, as in FL Studio);
//   - before the first block: no value from automation (the knob's own, manual value).
//   - a block on a muted playlist lane (song format 14) counts as not there.
// The sound thread writes such a value only when it changes, so between blocks (and on a flat stretch)
// a knob turned by hand stays where it was turned until the line moves again (engine/worklet/processor.js).

import { TICKS_PER_STEP, isNumber, clamp, paramDefFor, RANGES, DEFAULTS, placementSilent, placeStart, placeEnd, placeOffset } from './song.js';

/** What an automation clip may move. */
export const AUTO_KINDS = Object.freeze(['param', 'track', 'fx', 'mix', 'slot']);

/** Used when the defs give no limits: most clips in a song, most points in one clip. */
export const AUTO_FALLBACK = Object.freeze({ clips: 256, points: 512 });

/**
 * @typedef {Object} AutoTarget
 * @property {'param'|'track'|'fx'|'mix'|'slot'} kind
 * @property {string} id
 * @property {string} sub
 * @property {string} param
 */

/**
 * @typedef {Object} AutoPoint
 * @property {string} id
 * @property {number} tick      0..lengthSteps * TICKS_PER_STEP, whole
 * @property {number} value     0..1 along the control's travel
 * @property {number} tension   -1..1, bends the line from this point to the next
 */

/**
 * @typedef {Object} AutoClip
 * @property {string} id
 * @property {string} name          the name it shows (made from what it moves when it is made)
 * @property {number} color         -1 = the default automation colour, else 0..11
 * @property {number} lengthSteps
 * @property {AutoTarget} target
 * @property {Object<string, AutoPoint>} points
 */

/**
 * The travel of a control: the parts of a ParamDef the maths needs.
 * @typedef {Object} AutoTravel
 * @property {number} min
 * @property {number} max
 * @property {string} curve   'lin' | 'exp' | 'gain'
 * @property {number} default
 * @property {string} unit
 * @property {string} name
 * @property {string} id
 * @property {'number'} kind
 */

/** The travels that are not in the Defs (made once: no object is made while sound is made). */
const TRAVEL = Object.freeze({
  trackVolume: Object.freeze({ id: 'volume', name: 'Volume', kind: 'number', min: RANGES.volume.min, max: RANGES.volume.max, default: DEFAULTS.trackVolume, curve: 'gain', unit: '' }),
  mixVolume: Object.freeze({ id: 'volume', name: 'Fader', kind: 'number', min: RANGES.volume.min, max: RANGES.volume.max, default: DEFAULTS.mixerVolume, curve: 'gain', unit: '' }),
  pan: Object.freeze({ id: 'pan', name: 'Pan', kind: 'number', min: RANGES.pan.min, max: RANGES.pan.max, default: 0, curve: 'lin', unit: '' }),
});

/**
 * @param {any} obj
 * @param {string} key
 * @returns {boolean}
 */
function has(obj, key) {
  return !!obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * A target's key: one string per thing that can be moved (the sound thread keeps one state per key).
 * @param {AutoTarget} t
 * @returns {string}
 */
export function autoKey(t) {
  return t.kind + '\u0001' + t.id + '\u0001' + t.sub + '\u0001' + t.param;
}

/**
 * A clean copy of a target, or null when it is not shaped like one. Whether the thing it names is
 * there is not asked (it may come and go).
 * @param {any} t
 * @returns {AutoTarget|null}
 */
export function cleanTarget(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) return null;
  if (typeof t.kind !== 'string' || !AUTO_KINDS.includes(t.kind)) return null;
  const ok = (/** @type {any} */ v) => typeof v === 'string' && v.length > 0 && v.length <= 64 && v !== '__proto__';
  if (!ok(t.id) || !ok(t.param)) return null;
  const sub = t.sub === undefined ? '' : t.sub;
  if (typeof sub !== 'string' || sub.length > 64) return null;
  if (t.kind === 'fx' ? !ok(sub) : sub !== '') return null;
  if ((t.kind === 'track' || t.kind === 'mix') && t.param !== 'volume' && t.param !== 'pan') return null;
  if (t.kind === 'mix' && !/^(0|[1-9][0-9]?)$/.test(t.id)) return null;
  return { kind: /** @type {any} */ (t.kind), id: t.id, sub, param: t.param };
}

/**
 * The effect a target of kind 'fx' or 'slot' names, or null.
 * @param {any} song
 * @param {AutoTarget} t
 * @returns {{params: Object<string, number>, type: string, link: string, id: string}|null}
 */
export function autoEffect(song, t) {
  if (t.kind === 'fx') {
    const track = has(song.tracks, t.id) ? song.tracks[t.id] : null;
    const list = track && Array.isArray(track.effects) ? track.effects : [];
    for (let i = 0; i < list.length; i++) if (list[i] && list[i].id === t.sub) return list[i];
    return null;
  }
  if (t.kind === 'slot') {
    const mixer = Array.isArray(song.mixer) ? song.mixer : [];
    for (let m = 0; m < mixer.length; m++) {
      const slots = mixer[m] && Array.isArray(mixer[m].slots) ? mixer[m].slots : [];
      for (let s = 0; s < slots.length; s++) if (slots[s] && slots[s].id === t.id) return slots[s];
    }
  }
  return null;
}

/**
 * The travel of what a target moves (a number control), or null when it is not in the song now or
 * is not a number (a choice or a switch is never automated).
 * @param {any} song
 * @param {any} defs
 * @param {AutoTarget} t
 * @returns {AutoTravel|null}
 */
export function autoTravel(song, defs, t) {
  if (t.kind === 'mix') {
    const mt = Array.isArray(song.mixer) ? song.mixer[Number(t.id)] : null;
    if (!mt) return null;
    return /** @type {any} */ (t.param === 'volume' ? TRAVEL.mixVolume : TRAVEL.pan);
  }
  if (t.kind === 'param' || t.kind === 'track') {
    const track = has(song.tracks, t.id) ? song.tracks[t.id] : null;
    if (!track) return null;
    if (t.kind === 'track') return /** @type {any} */ (t.param === 'volume' ? TRAVEL.trackVolume : TRAVEL.pan);
    const def = paramDefFor(defs, track.kind, t.param);
    return def && def.kind === 'number' ? /** @type {any} */ (def) : null;
  }
  const fx = autoEffect(song, t);
  const type = fx && defs.effects && has(defs.effects.types, fx.type) ? defs.effects.types[fx.type] : null;
  const def = type && has(type.byId, t.param) ? type.byId[t.param] : null;
  return def && def.kind === 'number' ? /** @type {any} */ (def) : null;
}

/**
 * The value the song holds now for a target (real units), or NaN when it is not there.
 * @param {any} song
 * @param {AutoTarget} t
 * @returns {number}
 */
export function autoSongValue(song, t) {
  if (t.kind === 'mix') {
    const mt = Array.isArray(song.mixer) ? song.mixer[Number(t.id)] : null;
    return mt && isNumber(mt[t.param]) ? mt[t.param] : NaN;
  }
  if (t.kind === 'param' || t.kind === 'track') {
    const track = has(song.tracks, t.id) ? song.tracks[t.id] : null;
    if (!track) return NaN;
    const v = t.kind === 'param' ? (track.params ? track.params[t.param] : undefined) : track[t.param];
    return isNumber(v) ? v : NaN;
  }
  const fx = autoEffect(song, t);
  const v = fx && fx.params ? fx.params[t.param] : undefined;
  return isNumber(v) ? /** @type {number} */ (v) : NaN;
}

// ---------------------------------------------------------------------------
// The control's travel: a value in real units <-> where it is along the knob (0..1). The same
// formulas as input/paramMath.js toNorm / fromNorm (song/ may import nothing outside song/; the song
// check compares the two).

/**
 * @param {number} value
 * @param {AutoTravel} d
 * @returns {number} 0..1
 */
export function autoNorm(value, d) {
  const min = d.min;
  const max = d.max;
  if (!(max > min)) return 0;
  const v = clamp(value, min, max);
  if (d.curve === 'exp') {
    if (min > 0) return Math.log(v / min) / Math.log(max / min);
    return Math.cbrt((v - min) / (max - min));
  }
  if (d.curve === 'gain') return Math.cbrt(v / max);
  return (v - min) / (max - min);
}

/**
 * @param {number} norm   0..1
 * @param {AutoTravel} d
 * @returns {number} real units
 */
export function autoReal(norm, d) {
  const min = d.min;
  const max = d.max;
  const n = clamp(norm, 0, 1);
  if (d.curve === 'exp') {
    if (min > 0) return min * Math.pow(max / min, n);
    return min + (max - min) * n * n * n;
  }
  if (d.curve === 'gain') return max * n * n * n;
  return min + (max - min) * n;
}

/**
 * How far along (0..1) a stretch of line is at t (0..1) for a tension: 0 is a straight line, above 0
 * starts slow, below 0 starts fast (the LFO's shapeCurve, input/paramMath.js).
 * @param {number} t
 * @param {number} tension
 * @returns {number}
 */
export function autoShape(t, tension) {
  const c = clamp(tension || 0, -1, 1);
  if (c === 0) return t;
  return Math.pow(clamp(t, 0, 1), Math.pow(2, c * 3));
}

// ---------------------------------------------------------------------------
// The line.

/**
 * A clip's points in the order of the line: by tick, then by id (two points on one tick make a jump).
 * @param {AutoClip} clip
 * @returns {AutoPoint[]}
 */
export function sortedPoints(clip) {
  const list = [];
  const pts = clip && clip.points ? clip.points : {};
  for (const id of Object.keys(pts)) list.push(pts[id]);
  list.sort((a, b) => (a.tick - b.tick) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return list;
}

/**
 * The line's height (0..1) at a tick of the clip, or NaN for a clip without points. Before the first
 * point it is the first point's value, after the last the last one's. On a tick with two points it is
 * the later one's (the jump has happened).
 * @param {AutoPoint[]} pts   sorted (sortedPoints)
 * @param {number} tick
 * @returns {number}
 */
export function lineAt(pts, tick) {
  const n = pts.length;
  if (n === 0) return NaN;
  if (tick < pts[0].tick) return pts[0].value;
  // The last point at or before the tick.
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid].tick <= tick) lo = mid; else hi = mid - 1;
  }
  if (lo >= n - 1) return pts[n - 1].value;
  const a = pts[lo];
  const b = pts[lo + 1];
  const span = b.tick - a.tick;
  const t = span > 0 ? (tick - a.tick) / span : 1;
  return a.value + (b.value - a.value) * autoShape(t, a.tension);
}

/**
 * One block of a clip as the player of automation sees it.
 * @typedef {Object} AutoBlock
 * @property {string} id          the placement's id
 * @property {string} clipId
 * @property {number} start       song step
 * @property {number} end         song step (start + length)
 * @property {number} offset      steps into the clip where the block starts
 * @property {number} lane
 * @property {number} lenTicks    the clip's length in ticks
 * @property {AutoPoint[]} pts    the clip's points, sorted
 */

/**
 * Every target that has a clip with blocks on the playlist, with its blocks by start (the screens and
 * the sound thread work it out again when clips or blocks change, never per block of sound).
 * @typedef {Object} AutoLine
 * @property {string} key
 * @property {AutoTarget} target
 * @property {AutoBlock[]} blocks
 */

/**
 * @param {any} song
 * @returns {AutoLine[]}
 */
export function autoLines(song) {
  /** @type {Map<string, AutoLine>} */
  const byKey = new Map();
  const autos = song && song.autos && typeof song.autos === 'object' ? song.autos : {};
  /** @type {Map<string, AutoPoint[]>} */
  const sorted = new Map();
  for (const pid of Object.keys(song.placements || {})) {
    const pl = song.placements[pid];
    if (!pl || !has(autos, pl.patternId)) continue;
    // A block on a muted lane (song format 14), or a muted block (format 15), moves nothing, as if
    // it were not there.
    if (placementSilent(song, pl)) continue;
    const clip = autos[pl.patternId];
    const key = autoKey(clip.target);
    let line = byKey.get(key);
    if (!line) { line = { key, target: clip.target, blocks: [] }; byKey.set(key, line); }
    let pts = sorted.get(clip.id);
    if (!pts) { pts = sortedPoints(clip); sorted.set(clip.id, pts); }
    line.blocks.push({
      // Song format 20: a block may sit on a part of a step.
      id: pl.id, clipId: clip.id, start: placeStart(pl), end: placeEnd(pl),
      offset: placeOffset(pl), lane: pl.lane, lenTicks: Math.max(1, clip.lengthSteps) * TICKS_PER_STEP, pts,
    });
  }
  const out = [...byKey.values()];
  for (const line of out) line.blocks.sort((a, b) => (a.start - b.start) || (a.lane - b.lane) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return out;
}

/**
 * The height of a block's line at a song step inside it (or at its very end, `atEnd`).
 * @param {AutoBlock} b
 * @param {number} step
 * @param {boolean} atEnd
 * @returns {number}
 */
function blockValue(b, step, atEnd) {
  const len = b.lenTicks;
  let tick = ((step - b.start + b.offset) * TICKS_PER_STEP) % len;
  if (tick < 0) tick += len;
  // The very end of a block that ends on a whole pass of its clip: the end of the line, not its start.
  if (atEnd && tick === 0) tick = len;
  return lineAt(b.pts, tick);
}

/**
 * Where along its travel (0..1) automation puts a target at a song step, or NaN where it puts it
 * nowhere (before its first block; a clip without points). See the top of this file.
 * @param {AutoLine} line
 * @param {number} step
 * @returns {number}
 */
export function autoValueAt(line, step) {
  /** @type {AutoBlock|null} */
  let under = null;
  /** @type {AutoBlock|null} */
  let before = null;
  const list = line.blocks;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b.start > step) break;
    // A clip with no points draws no line: it lets what is under it (or the hold) through.
    if (b.pts.length === 0) continue;
    if (step < b.end) under = b; // sorted by start, lane, id: the last one that covers wins
    else if (!before || b.end > before.end || (b.end === before.end && b.start >= before.start)) before = b;
  }
  if (under) return blockValue(under, step, false);
  if (before) return blockValue(before, before.end, true);
  return NaN;
}

/**
 * The name a new clip gets: what it moves ("Glass Pad · Filter 1 Cutoff"), cut to fit.
 * @param {string} owner   the instrument or mixer track
 * @param {string} what    the control
 * @returns {string}
 */
export function autoClipName(owner, what) {
  const s = (owner ? owner + ' · ' : '') + what;
  return s.length > 64 ? s.slice(0, 64) : s;
}

/**
 * The song as the screens show it while automation moves controls: a copy that shares everything
 * with the song except the controls being moved (and the objects on the way to them), which show the
 * values the sound thread reported. The song itself is never changed. Gives the song back as it is
 * when nothing moves.
 * @param {any} song
 * @param {{target: AutoTarget, value: number}[]} moved
 * @returns {any}
 */
export function shownSong(song, moved) {
  if (!moved || moved.length === 0) return song;
  const out = Object.assign({}, song);
  /** @type {any} */
  let tracks = null;
  /** @type {any[]|null} */
  let mixer = null;
  /** @type {Set<any>} objects already copied */
  const fresh = new Set();
  /** @param {any} o @returns {any} */
  const copy = (o) => { const c = Array.isArray(o) ? o.slice() : Object.assign({}, o); fresh.add(c); return c; };
  for (const m of moved) {
    const t = m.target;
    if (!t || !isNumber(m.value)) continue;
    if (t.kind === 'param' || t.kind === 'track' || t.kind === 'fx') {
      if (!has(song.tracks, t.id)) continue;
      if (!tracks) { tracks = copy(song.tracks); out.tracks = tracks; }
      if (!fresh.has(tracks[t.id])) tracks[t.id] = copy(tracks[t.id]);
      const track = tracks[t.id];
      if (t.kind === 'track') track[t.param] = m.value;
      else if (t.kind === 'param') {
        if (!fresh.has(track.params)) track.params = copy(track.params);
        track.params[t.param] = m.value;
      } else {
        if (!fresh.has(track.effects)) track.effects = copy(track.effects);
        const i = track.effects.findIndex((/** @type {any} */ f) => f && f.id === t.sub);
        if (i < 0) continue;
        if (!fresh.has(track.effects[i])) track.effects[i] = copy(track.effects[i]);
        const fx = track.effects[i];
        if (!fresh.has(fx.params)) fx.params = copy(fx.params);
        fx.params[t.param] = m.value;
      }
    } else {
      if (!mixer) { mixer = copy(song.mixer); out.mixer = mixer; }
      const mx = /** @type {any[]} */ (mixer);
      if (t.kind === 'mix') {
        const n = Number(t.id);
        if (!mx[n]) continue;
        if (!fresh.has(mx[n])) mx[n] = copy(mx[n]);
        mx[n][t.param] = m.value;
      } else {
        for (let n = 0; n < mx.length; n++) {
          const slots = mx[n] && mx[n].slots;
          const s = Array.isArray(slots) ? slots.findIndex((/** @type {any} */ f) => f && f.id === t.id) : -1;
          if (s < 0) continue;
          if (!fresh.has(mx[n])) mx[n] = copy(mx[n]);
          if (!fresh.has(mx[n].slots)) mx[n].slots = copy(mx[n].slots);
          if (!fresh.has(mx[n].slots[s])) mx[n].slots[s] = copy(mx[n].slots[s]);
          const fx = mx[n].slots[s];
          if (!fresh.has(fx.params)) fx.params = copy(fx.params);
          fx.params[t.param] = m.value;
          break;
        }
      }
    }
  }
  return out;
}
