// Mixer routes (song format 8): where each numbered mixer track sends its sound. Read helpers only;
// the edits that change routes are mixRouteSet, mixRouteRemove and mixRouteOnly in edits.js.
//
// Every numbered mixer track (1..limits.mixerTracks) has a list of routes, song.mixer[n].routes:
// { to, amount }. `to` is the mixer track the sound goes INTO (0 = the master, or another numbered
// track, never itself); `amount` 0..1 is how much of it goes there (1 = all of it). At most one route
// per pair; the list is kept in the order of `to`. A new or untouched track has one route, into the
// master at 1. A track with no route at all is allowed: it is silent (its sound reaches nothing).
// The master has no routes (its list is always empty): it goes to the speakers.
//
// No loops: a route from A into B is refused when B already reaches A (directly or through other
// tracks), because the sound would go round for ever. The edit is refused when it is APPLIED (the
// host applies edits in its true order, so every PC refuses the same one). The screens ask
// routeRefusal / canRoute before offering a route.
//
// Solo with routes (song/README.md, "Mute and solo"): when any numbered mixer track is soloed, what
// is heard is exactly the sound that passes through a soloed track. A route from X into Y is open
// when X is soloed or fed (directly or through others) by a soloed track, OR when Y is soloed or
// feeds (directly or through others) a soloed track. The master is never soloed and feeds nothing.
// An instrument playing into track T is heard when T is soloed or feeds a soloed track; one playing
// straight into the master is silent while any mixer track is soloed (as before routes).
//
// This file runs on the page and inside the sound thread: plain data only, no DOM, audio or clock.

/** @typedef {import('./song.js').Song} Song */

/**
 * One route of a mixer track.
 * @typedef {Object} Route
 * @property {number} to       the mixer track the sound goes into: 0 = the master, else 1..limits.mixerTracks
 * @property {number} amount   0..1, how much of the track's sound goes there (1 = all of it)
 */

/** How much a new route sends (all of it). */
export const ROUTE_AMOUNT = 1;

/** Why a route cannot be made, in plain words the screens can show. routeRefusal gives the key. */
export const ROUTE_TEXT = Object.freeze({
  master: 'The master goes to the speakers; it cannot be routed into a mixer track.',
  self: 'A mixer track cannot be routed into itself.',
  missing: 'There is no such mixer track.',
  loop: 'That would send the sound round in a loop: the other track already sends its sound into this one.',
});

/**
 * The mixer tracks of a song (an empty list when it has none).
 * @param {Song} song
 * @returns {import('./song.js').MixerTrack[]}
 */
function mixerOf(song) {
  return song && Array.isArray(song.mixer) ? song.mixer : [];
}

/**
 * A mixer track's routes (the song's own list: read only!). The master and a missing track: [].
 * @param {Song} song
 * @param {number} number
 * @returns {Route[]}
 */
export function mixerRoutes(song, number) {
  const mt = mixerOf(song)[number];
  return mt && Array.isArray(mt.routes) ? mt.routes : [];
}

/**
 * The route from one mixer track into another, or null when there is none.
 * @param {Song} song
 * @param {number} from
 * @param {number} to
 * @returns {Route|null}
 */
export function routeOf(song, from, to) {
  for (const r of mixerRoutes(song, from)) if (r.to === to) return r;
  return null;
}

/**
 * True when the sound of mixer track `from` reaches mixer track `target` through one route or a
 * chain of them (a track does not count as reaching itself unless a chain comes back to it).
 * @param {Song} song
 * @param {number} from
 * @param {number} target
 * @returns {boolean}
 */
export function routeReaches(song, from, target) {
  const count = mixerOf(song).length;
  /** @type {boolean[]} */
  const seen = [];
  for (let i = 0; i < count; i++) seen.push(false);
  /** @type {number[]} */
  const todo = [from];
  while (todo.length > 0) {
    const k = /** @type {number} */ (todo.pop());
    for (const r of mixerRoutes(song, k)) {
      if (r.to === target) return true;
      if (r.to >= 0 && r.to < count && !seen[r.to]) { seen[r.to] = true; todo.push(r.to); }
    }
  }
  return false;
}

/**
 * Why mixer track `from` may not be routed into `to`: '' when it may (also when that route is there
 * already: changing its amount is fine), else a key of ROUTE_TEXT ('master', 'self', 'missing',
 * 'loop'). Whole numbers only; anything else is 'missing'.
 * @param {Song} song
 * @param {any} from
 * @param {any} to
 * @returns {''|'master'|'self'|'missing'|'loop'}
 */
export function routeRefusal(song, from, to) {
  const count = mixerOf(song).length;
  const isNum = (/** @type {any} */ v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < count;
  if (!isNum(from) || !isNum(to)) return 'missing';
  if (from === 0) return 'master';
  if (from === to) return 'self';
  if (to !== 0 && routeReaches(song, to, from)) return 'loop';
  return '';
}

/**
 * May mixer track A be routed into mixer track B? (The question the screens ask before showing the
 * route arrow as usable.)
 * @param {Song} song
 * @param {number} a
 * @param {number} b
 * @returns {boolean}
 */
export function canRoute(song, a, b) {
  return routeRefusal(song, a, b) === '';
}

/**
 * The mixer tracks routed into one mixer track, lowest number first.
 * @param {Song} song
 * @param {number} number   0 = who goes straight into the master
 * @returns {number[]}
 */
export function routeFeeders(song, number) {
  /** @type {number[]} */
  const out = [];
  const count = mixerOf(song).length;
  for (let k = 1; k < count; k++) if (routeOf(song, k, number)) out.push(k);
  return out;
}

/**
 * True when a mixer track's sound gets to the master at all (through its routes, at any amount).
 * The master itself: true. A track with no route, or whose chains all end in tracks with no route: false.
 * @param {Song} song
 * @param {number} number
 * @returns {boolean}
 */
export function reachesMaster(song, number) {
  return number === 0 || routeReaches(song, number, 0);
}

/**
 * The numbered mixer tracks in the order the sound engine mixes them: every track comes after all
 * the tracks routed into it. Among tracks that may go in any order, the lowest number comes first,
 * so a song with only routes into the master gives 1, 2, 3... (exactly the order before routes).
 * A song with a loop (never valid; only a damaged one) still gives every track once.
 * @param {Song} song
 * @returns {number[]}
 */
export function mixerOrder(song) {
  const count = mixerOf(song).length;
  /** @type {number[]} */
  const waiting = [];
  for (let k = 0; k < count; k++) waiting.push(0);
  for (let k = 1; k < count; k++) {
    for (const r of mixerRoutes(song, k)) if (r.to >= 1 && r.to < count && r.to !== k) waiting[r.to] += 1;
  }
  /** @type {boolean[]} */
  const done = [];
  for (let k = 0; k < count; k++) done.push(false);
  /** @type {number[]} */
  const order = [];
  while (order.length < count - 1) {
    let next = -1;
    for (let k = 1; k < count; k++) if (!done[k] && waiting[k] === 0) { next = k; break; }
    if (next < 0) {
      // A loop (a damaged song): the rest in number order.
      for (let k = 1; k < count; k++) if (!done[k]) { done[k] = true; order.push(k); }
      break;
    }
    done[next] = true;
    order.push(next);
    for (const r of mixerRoutes(song, next)) if (r.to >= 1 && r.to < count && r.to !== next) waiting[r.to] -= 1;
  }
  return order;
}

/**
 * Where solo leaves the sound open, worked out once for the whole mixer.
 * @typedef {Object} SoloPaths
 * @property {boolean} any      some numbered mixer track is soloed
 * @property {boolean[]} down   by mixer number: soloed, or fed (directly or through others) by a soloed track
 * @property {boolean[]} up     by mixer number: soloed, or feeds (directly or through others) a soloed track
 */

/**
 * The solo state of the mixer with routes (see the top of this file). The master is never soloed
 * and feeds nothing (down[0] and up[0] are false).
 * @param {Song} song
 * @returns {SoloPaths}
 */
export function soloPaths(song) {
  const mixer = mixerOf(song);
  const count = mixer.length;
  /** @type {boolean[]} */
  const down = [];
  /** @type {boolean[]} */
  const up = [];
  let any = false;
  for (let k = 0; k < count; k++) {
    const solo = k > 0 && !!mixer[k] && mixer[k].solo === true;
    if (solo) any = true;
    down.push(solo);
    up.push(solo);
  }
  if (!any) return { any, down, up };
  // Down: follow the routes from every soloed track (the master is not marked).
  /** @type {number[]} */
  const todo = [];
  for (let k = 1; k < count; k++) if (down[k]) todo.push(k);
  while (todo.length > 0) {
    const k = /** @type {number} */ (todo.pop());
    for (const r of mixerRoutes(song, k)) {
      if (r.to >= 1 && r.to < count && !down[r.to]) { down[r.to] = true; todo.push(r.to); }
    }
  }
  // Up: a track that routes into a marked one is marked, until nothing changes (at most count rounds).
  let changed = true;
  for (let round = 0; changed && round < count; round++) {
    changed = false;
    for (let k = 1; k < count; k++) {
      if (up[k]) continue;
      for (const r of mixerRoutes(song, k)) {
        if (r.to >= 1 && r.to < count && up[r.to]) { up[k] = true; changed = true; break; }
      }
    }
  }
  return { any, down, up };
}

/**
 * Whether solo leaves a route open (mute is not looked at here: a muted track sends nothing anyway).
 * @param {SoloPaths} paths
 * @param {number} from
 * @param {number} to
 * @returns {boolean}
 */
export function routeOpen(paths, from, to) {
  if (!paths.any) return true;
  return paths.down[from] === true || (to > 0 && paths.up[to] === true);
}

/**
 * Whether solo lets an instrument that plays into mixer track `number` be heard (its own mute and
 * solo and the mixer tracks' mutes are not looked at here).
 * @param {SoloPaths} paths
 * @param {number} number   0 = straight into the master
 * @returns {boolean}
 */
export function soloLetsIn(paths, number) {
  if (!paths.any) return true;
  return number > 0 && paths.up[number] === true;
}
