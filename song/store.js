// The store holds the song for one player. Every change goes through it, so it can:
//   - remember this player's own edits for undo and redo,
//   - tell every listener about every change, in order (the engine and the views stay in step
//     only by listening),
//   - hand this player's edits to the net layer (onLocalEdit) so friends get them.
//
// Undo only undoes this player's own edits. Edits from friends (applyRemote) never go on the
// undo stacks. Undo (and redo) never overwrites a friend's newer change and never falls through
// to an older step (item 78): each part of the step is checked on its own. A part whose value a
// friend changed since (the song no longer holds what this player's step left there) is left
// alone, and so is a part that no longer fits (a friend removed the thing); the rest is undone.
// When no part is left the step is used up and nothing changes. lastReport() says what happened,
// so the screens can say it in a short note.
//
// ONLINE, AS A GUEST (setOnline(true); the room does this). The host holds the true order.
//   - This player's edits still apply at once, and also wait in `pending` ("not yet confirmed"),
//     each with a local number (lid) that travels with it to the host and back.
//   - applyRemote(edit, { mine: true, lid }) is the host confirming one of ours. If it is the
//     oldest waiting one (the usual case) nothing changes on screen: it just stops waiting.
//   - Any other edit from the host's stream is put UNDER the waiting ones: take the waiting edits
//     back (their undo edits, newest first), apply the host's edit, put the waiting ones on again
//     in order, dropping any that no longer fit. Listeners see every one of those steps as an
//     ordinary edit, in order, with meta.rebase = true for the take-backs and put-backs.
//   - refuse(lid): the host said our edit was not valid there; it is taken out the same way.
//   - Solo play and the host's own store never have waiting edits, so they behave as before.

/** @typedef {import('./song.js').Song} Song */
/** @typedef {import('./song.js').Defs} Defs */
/** @typedef {import('./song.js').Edit} Edit */

/**
 * @typedef {Object} ChangeMeta
 * @property {boolean} local     true when this player made the change (request, undo, redo, replace)
 * @property {boolean} undo      true when the change is an undo
 * @property {boolean} [redo]    true when the change is a redo
 * @property {boolean} [replace] true when the whole song was replaced (edit is null)
 * @property {boolean} [rebase]  true for a take-back or put-back of a waiting edit (online guest)
 * @property {boolean} [rejoin]  with replace: the host's song under this player's waiting edits (rebaseOnto);
 *                               the player's undo, redo and picks stay
 * @property {string} [from]     the player whose edit this is (edits from the host's stream)
 */

/** @typedef {(edit: Edit|null, meta: ChangeMeta) => void} Listener */

/**
 * @typedef {Object} LocalEditInfo
 * @property {number} lid   this store's number for the edit (0 when not online as a guest)
 */

/** @typedef {(edit: Edit, info: LocalEditInfo) => void} LocalEditHook */

/**
 * @typedef {Object} RemoteMeta
 * @property {string} [from]  the player who made it
 * @property {boolean} [mine] true: it is one of this player's own edits, confirmed by the host
 * @property {number} [lid]   with mine: its local number
 */

/**
 * @typedef {Object} Slot  one undo (or redo) edit on a stack. A waiting edit points at its slot, so when
 *   the host's order puts a friend's edit underneath and the undo has to be worked out again, the stack
 *   gets the new one too. edit null = that edit never happened (dropped), so there is nothing to undo.
 * @property {Edit|null} edit
 * @property {Edit|null} after  what this player's step left in the song, written as the edit that
 *   brings it back after `edit` (worked out by trying `edit` and putting it straight back). At undo
 *   time the song is compared with it: a part that differs was changed by a friend since.
 */

/**
 * @typedef {Object} StepReport  what the last undo or redo did (lastReport())
 * @property {'undo'|'redo'} kind
 * @property {number} done    parts undone (or redone)
 * @property {number} friend  parts left alone (wholly or partly) because a friend changed them since
 * @property {number} gone    parts left out because they no longer fit (a friend removed the thing)
 */

/**
 * @typedef {Object} RebaseResult  what rebaseOnto() did with this player's waiting edits
 * @property {number[]} kept     local numbers of the waiting edits that still fit, oldest first
 * @property {number[]} dropped  local numbers of those that no longer fit (gone from the song; not the extra ones)
 * @property {number[]} extraDropped  places in `extra` of those of it that no longer fit
 */

/**
 * @typedef {Object} UndoEntry  one undo step
 * @property {Slot[]} undos         the undo edits, oldest first (undone newest first)
 * @property {string|null} gesture  the gesture string the edits were asked with
 * @property {string|null} lastKey  what the newest edit in the step changed (see targetKey)
 */

/**
 * @typedef {Object} PendingEdit  an edit of ours the host has not confirmed yet
 * @property {number} lid
 * @property {Edit} edit   as it was asked (plain copy)
 * @property {Edit} undo   takes it back from the song as it is now
 * @property {Slot|null} slot  the undo or redo stack slot that undoes it (kept up to date), if any
 */

/**
 * @typedef {Object} StoreOptions
 * @property {Song} song
 * @property {Defs} defs
 * @property {string} [playerTag]           used in new ids, "<playerTag>-<counter>"
 * @property {LocalEditHook} [onLocalEdit]  called for every edit this player made (request, undo, redo)
 */

/**
 * @typedef {Object} RequestOptions
 * @property {string} [gesture]  edits asked with the same gesture string, one after another, are one undo step
 */

/**
 * @typedef {Object} Store
 * @property {Song} song                                   read only for everyone else
 * @property {() => string} newId
 * @property {(edit: Edit, opts?: RequestOptions) => boolean} request
 * @property {() => boolean} undo
 * @property {() => boolean} redo
 * @property {() => boolean} canUndo
 * @property {() => boolean} canRedo
 * @property {(edit: Edit, meta?: RemoteMeta) => boolean} applyRemote
 * @property {(song: Song) => void} replace
 * @property {(fn: Listener) => (() => void)} subscribe     returns a function that unsubscribes
 * @property {(fn: LocalEditHook|null) => void} setOnLocalEdit   the net layer's hook (replaces the option)
 * @property {(tag: string) => void} setPlayerTag           new ids from now on use this tag
 * @property {() => string} playerTag
 * @property {(on: boolean) => number} setOnline            guest mode on/off; returns how many waiting edits were let go
 * @property {() => boolean} isOnline
 * @property {(lid: number) => boolean} refuse              the host refused our edit `lid`
 * @property {(oldLid: number, newLid: number) => boolean} dropMerged  a knob value superseded before it was sent
 * @property {() => number} pendingCount
 * @property {() => string} confirmedHash                   hash of the song without the waiting edits
 * @property {() => StepReport|null} lastReport            what the last undo or redo did
 * @property {() => number} lostCount                       own edits taken back so far (refused by the host, or no longer fitting under a friend's)
 * @property {(next: Song, extra?: Edit[]) => RebaseResult} rebaseOnto  a song from the host under this player's waiting edits (rejoin, resend)
 * @property {() => {lid: number, edit: Edit}[]} pendingList   the waiting edits, oldest first (copies)
 * @property {() => Song} confirmedSong   a copy of the song without the waiting edits (protocol 12 catchup)
 * @property {(lids: number[]) => void} forget   these waiting edits reached the host: they wait no more
 * @property {(gesture: string) => boolean} forgetStep   the newest step, of a gesture that ended where it started, is no undo step
 */

import { applyEdit, OP, undoOrder } from './edits.js';
import { copyPlain } from './song.js';
import { hashSong } from './hash.js';

/** Most undo steps kept. Older ones are dropped. */
export const MAX_UNDO_STEPS = 500;

/**
 * A string naming the one value a "set" edit changes, or null for other edits.
 * Inside one gesture, a second edit of the same value does not need its own undo:
 * the first undo already goes back to the value before the gesture.
 * @param {Edit} edit
 * @returns {string|null}
 */
export function targetKey(edit) {
  switch (edit.op) {
    case OP.songSet: return 'songSet|' + edit.key;
    case OP.trackSet: return 'trackSet|' + edit.trackId + '|' + edit.key;
    case OP.paramSet: return 'paramSet|' + edit.trackId + '|' + edit.param;
    case OP.arpSet: return 'arpSet|' + edit.trackId + '|' + edit.key;
    case OP.modSet: return 'modSet|' + edit.trackId + '|' + edit.modId + '|' + edit.key;
    case OP.fxSet: return 'fxSet|' + edit.trackId + '|' + edit.fxId + '|' + edit.key;
    case OP.mixSet: return 'mixSet|' + edit.mixer + '|' + edit.key;
    case OP.mixFxSet: return 'mixFxSet|' + edit.fxId + '|' + edit.key;
    case OP.mixFxParam: return 'mixFxParam|' + edit.fxId + '|' + edit.param;
    case OP.mixRouteSet: return 'mixRouteSet|' + edit.mixer + '|' + edit.to;
    case OP.patternSet: return 'patternSet|' + edit.patternId + '|' + edit.key;
    case OP.patternFit: return 'patternFit|' + edit.patternId;
    case OP.rowSet: return 'rowSet|' + edit.patternId + '|' + edit.trackId + '|' + edit.pitch;
    case OP.lfoSet: return 'lfoSet|' + edit.trackId + '|' + edit.index;
    case OP.curveSet: return 'curveSet|' + edit.trackId + '|' + edit.index;
    case OP.padSound: return 'padSound|' + edit.trackId + '|' + edit.pad;
    case OP.soundSet: return 'soundSet|' + edit.id + '|' + edit.key;
    case OP.noteSet: return 'noteSet|' + edit.patternId + '|' + edit.trackId + '|' + edit.noteId + '|' + Object.keys(edit.changes).sort().join(',');
    case OP.placeSet: return 'placeSet|' + edit.placementId + '|' + Object.keys(edit.changes).sort().join(',');
    case OP.laneSet: return 'laneSet|' + edit.lane + '|' + edit.key;
    case OP.markerSet: return 'markerSet|' + edit.markerId + '|' + Object.keys(edit.changes).sort().join(',');
    case OP.autoSet: return 'autoSet|' + edit.autoId + '|' + edit.key;
    case OP.autoPointSet: return 'autoPointSet|' + edit.autoId + '|' + edit.pointId + '|' + Object.keys(edit.changes).sort().join(',');
    default: return null;
  }
}

/**
 * The key of a "knob" edit: an edit that sets one number or switch and nothing else, so a
 * later knob edit with the same key fully replaces it. Only these may be thinned out on the
 * network (a knob drag sends at a capped rate). Null for every other edit.
 * @param {Edit} edit
 * @returns {string|null}
 */
export function knobKey(edit) {
  if (!edit || typeof edit !== 'object') return null;
  if (edit.op === OP.paramSet) return targetKey(edit);
  if (edit.op === OP.arpSet) return targetKey(edit);
  if (edit.op === OP.fxSet && edit.key !== 'link') return targetKey(edit);
  if (edit.op === OP.modSet && edit.key === 'amount') return targetKey(edit);
  if (edit.op === OP.trackSet && (edit.key === 'volume' || edit.key === 'pan' || edit.key === 'swing')) return targetKey(edit);
  if (edit.op === OP.songSet && (edit.key === 'bpm' || edit.key === 'swing')) return targetKey(edit);
  if (edit.op === OP.mixSet && (edit.key === 'volume' || edit.key === 'pan' || edit.key === 'ceiling')) return targetKey(edit);
  if (edit.op === OP.mixFxParam) return targetKey(edit);
  if (edit.op === OP.mixFxSet && (edit.key === 'mix' || edit.key === 'on')) return targetKey(edit);
  // A route's amount knob being turned: the last one also makes the route when it is not there yet.
  if (edit.op === OP.mixRouteSet) return targetKey(edit);
  return null;
}

/**
 * What a drag step changes, when a later step of the same kind fully replaces it (item 78): the
 * knob edits of knobKey, and the single-thing drags that set absolute values: one note (noteSet),
 * one block (placeSet), one marker (markerSet), one automation point (autoPointSet: it sets tick,
 * value and tension outright and never depends on its old value or on the other points), one LFO
 * shape (lfoSet) or drawn curve (curveSet, format 13), and a batch made only of these (a group of notes or blocks dragged together).
 * Never a patternFit, nor a batch that holds one (a note drag that fits its pattern): every step of it is sent.
 * `key`: two edits with the same key set the very same values (the newer replaces the older).
 * `things`: what they touch. Two thin edits whose things do not meet give the same song in either
 * order (none of them can make another one fit or not fit). Null for every other edit.
 * @param {Edit} edit
 * @returns {{key: string, things: string[]}|null}
 */
export function thinInfo(edit) {
  if (!edit || typeof edit !== 'object') return null;
  const k = knobKey(edit);
  // Whether a route fits depends on every other route (no loops), so all route edits touch 'routes'.
  if (k !== null) return { key: k, things: [edit.op === OP.mixRouteSet ? 'routes' : k] };
  /** @type {string} */
  let thing = '';
  switch (edit.op) {
    case OP.noteSet: thing = 'note|' + edit.patternId + '|' + edit.trackId + '|' + edit.noteId; break;
    case OP.placeSet: thing = 'place|' + edit.placementId; break;
    case OP.markerSet: thing = 'marker|' + edit.markerId; break;
    case OP.autoPointSet: thing = 'point|' + edit.autoId + '|' + edit.pointId; break;
    case OP.lfoSet: thing = 'lfo|' + edit.trackId + '|' + edit.index; break;
    case OP.curveSet: thing = 'curve|' + edit.trackId + '|' + edit.index; break;
    // The length of a pattern, worked out on its notes (item 78), is never thin, and neither is a drag
    // step that carries one (Fable review, finding 2): what a fit does to the blocks depends on the
    // length before it, so a step left out (thinned, or merged into the next) or two steps in another
    // order can leave a friend's blocks another length.
    case OP.patternFit: return null;
    case OP.batch: {
      if (!Array.isArray(edit.edits) || edit.edits.length === 0) return null;
      /** @type {string[]} */
      const keys = [];
      /** @type {string[]} */
      const things = [];
      for (const e of edit.edits) {
        if (!e || typeof e !== 'object' || e.op === OP.batch) return null; // one level only
        const t = thinInfo(e);
        if (t === null) return null;
        keys.push(t.key);
        for (const x of t.things) things.push(x);
      }
      return { key: 'batch[' + keys.join('&') + ']', things };
    }
    default: return null;
  }
  if (edit.op !== OP.lfoSet && edit.op !== OP.curveSet && (typeof edit.changes !== 'object' || edit.changes === null || Object.keys(edit.changes).length === 0)) return null;
  const key = targetKey(edit);
  return key === null ? null : { key, things: [thing] };
}

/**
 * True when an edit is a patternFit or a batch (at any depth) holding one.
 * @param {Edit} edit
 * @returns {boolean}
 */
export function holdsFit(edit) {
  if (!edit || typeof edit !== 'object') return false;
  if (edit.op === OP.patternFit) return true;
  if (edit.op === OP.batch && Array.isArray(edit.edits)) return edit.edits.some((e) => holdsFit(e));
  return false;
}

/**
 * True when two plain values are the same, whatever the order of the keys of their objects (lists
 * keep their order).
 * @param {any} a
 * @param {any} b
 * @param {boolean} [noIndex]  leave out the top-level key `index`
 * @returns {boolean}
 */
export function sameValue(a, b, noIndex) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameValue(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a).filter((k) => a[k] !== undefined && !(noIndex && k === 'index'));
  const kb = Object.keys(b).filter((k) => b[k] !== undefined && !(noIndex && k === 'index'));
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k) || !sameValue(a[k], b[k])) return false;
  }
  return true;
}

/**
 * True when two thin edits touch nothing in common (see thinInfo).
 * @param {{things: string[]}} a
 * @param {{things: string[]}} b
 * @returns {boolean}
 */
export function thingsApart(a, b) {
  for (const x of a.things) if (b.things.indexOf(x) >= 0) return false;
  return true;
}

/**
 * The highest counter used in ids of the form "<tag>-<number>" anywhere in the song,
 * so newId() never hands out an id the song already has (after opening a saved song).
 * @param {Song} song
 * @param {string} tag
 * @returns {number}
 */
function highestCounter(song, tag) {
  const prefix = tag + '-';
  let best = 0;
  /** @param {string} id */
  const look = (id) => {
    if (typeof id !== 'string' || id.indexOf(prefix) !== 0) return;
    const rest = id.slice(prefix.length);
    if (!/^[0-9]+$/.test(rest)) return;
    const n = Number(rest);
    if (n > best) best = n;
  };
  if (!song || typeof song !== 'object') return 0;
  for (const mt of Array.isArray(song.mixer) ? song.mixer : []) {
    for (const fx of (mt && Array.isArray(mt.slots)) ? mt.slots : []) if (fx) look(fx.id);
  }
  for (const id of Object.keys(song.tracks || {})) {
    const t = song.tracks[id];
    look(id);
    for (const m of t.mods || []) look(m.id);
    for (const fx of t.effects || []) look(fx.id);
  }
  for (const id of Object.keys(song.patterns || {})) {
    look(id);
    const parts = song.patterns[id].parts || {};
    for (const trackId of Object.keys(parts)) {
      for (const nid of Object.keys(parts[trackId].notes || {})) look(nid);
    }
  }
  for (const id of Object.keys(song.placements || {})) look(id);
  for (const id of Object.keys(song.autos || {})) {
    look(id);
    for (const pid of Object.keys(song.autos[id].points || {})) look(pid);
  }
  for (const id of Object.keys(song.markers || {})) look(id);
  return best;
}

/**
 * The highest counter in ids "<tag>-<number>" anywhere in a JSON text (used for the undo stacks).
 * @param {string} text
 * @param {string} tag
 * @returns {number}
 */
function highestInText(text, tag) {
  const quoted = '"' + tag + '-';
  let best = 0;
  let at = text.indexOf(quoted);
  while (at >= 0) {
    let i = at + quoted.length;
    let n = 0;
    let digits = 0;
    while (i < text.length && text.charCodeAt(i) >= 48 && text.charCodeAt(i) <= 57) { n = n * 10 + (text.charCodeAt(i) - 48); i++; digits++; }
    if (digits > 0 && text[i] === '"' && n > best) best = n;
    at = text.indexOf(quoted, at + 1);
  }
  return best;
}

/**
 * Report an error from a listener or hook a moment later, so the store first finishes what it was
 * doing (an error inside a listener must never leave the song half changed or the stacks half done).
 * @param {any} err
 * @returns {void}
 */
export function reportLater(err) {
  const raise = () => { throw err; };
  if (typeof queueMicrotask === 'function') queueMicrotask(raise);
  else Promise.resolve().then(raise);
}

/**
 * Make the store for one player.
 * @param {StoreOptions} options
 * @returns {Store}
 */
export function createStore(options) {
  const defs = options.defs;
  let playerTag = typeof options.playerTag === 'string' && options.playerTag !== '' ? options.playerTag : 'p';
  /** @type {LocalEditHook|null} */
  let onLocalEdit = typeof options.onLocalEdit === 'function' ? options.onLocalEdit : null;

  /** @type {Song} */
  let song = options.song;
  let counter = highestCounter(song, playerTag);
  /** @type {UndoEntry[]} */
  const undoStack = [];
  /** @type {Slot[]} the edits that redo, newest last */
  const redoStack = [];
  /** The gesture of the last request, while it may still grow. Cleared by undo, redo and replace. */
  /** @type {string|null} */
  let openGesture = null;
  /** @type {Listener[]} */
  const listeners = [];

  // Online (guest) only.
  let online = false;
  let lidCounter = 0;
  /** @type {PendingEdit[]} oldest first */
  let pending = [];
  /** Own edits taken back so far (refused, or no longer fitting under a friend's edit). */
  let lost = 0;
  /** @type {StepReport|null} */
  let lastStep = null;

  /**
   * What the song holds now where `back` would act, written as the edit that brings it back after
   * `back`: `back` is tried and put straight back (each undo is exact), so the song ends as it was and
   * nobody is told. Null when `back` does not fit now.
   * @param {Edit} back
   * @returns {Edit|null}
   */
  function stateFor(back) {
    const r = applyEdit(song, copyPlain(back), defs);
    if (r === null) return null;
    applyEdit(song, copyPlain(r), defs);
    return r;
  }

  /**
   * A new stack slot for an undo (or redo) edit that was just worked out, with what the song holds now.
   * @param {Edit} back
   * @returns {Slot}
   */
  function makeSlot(back) {
    return { edit: copyPlain(back), after: stateFor(back) };
  }

  /**
   * Tell every listener, in the order they subscribed. A listener that throws never stops the store
   * half way (or the other listeners): its error is reported a moment later (see reportLater).
   * @param {Edit|null} edit
   * @param {ChangeMeta} meta
   * @returns {void}
   */
  function notify(edit, meta) {
    for (const fn of listeners.slice()) {
      try {
        fn(edit, meta);
      } catch (err) {
        reportLater(err);
      }
    }
  }

  /**
   * After this player's edit was applied: remember it as waiting (online guest), tell the
   * listeners, then hand it to the net layer.
   * @param {Edit} edit
   * @param {Edit} undoEdit  what takes it back from the song as it is now
   * @param {Slot|null} slot  the stack slot holding that undo (null when a gesture step already covers it)
   * @param {ChangeMeta} meta
   * @returns {void}
   */
  function announceLocal(edit, undoEdit, slot, meta) {
    let lid = 0;
    if (online) {
      lidCounter += 1;
      lid = lidCounter;
      pending.push({ lid, edit: copyPlain(edit), undo: copyPlain(undoEdit), slot });
    }
    // One copy for everyone outside the store, so nobody shares an object with the undo stacks.
    notify(copyPlain(edit), meta);
    if (onLocalEdit !== null) {
      try {
        onLocalEdit(copyPlain(edit), { lid });
      } catch (err) {
        reportLater(err);
      }
    }
  }

  /**
   * Push an undo step, dropping the oldest when there are too many.
   * @param {UndoEntry} entry
   * @returns {void}
   */
  function pushUndo(entry) {
    undoStack.push(entry);
    if (undoStack.length > MAX_UNDO_STEPS) undoStack.shift();
  }

  /**
   * @typedef {Object} StepRun
   * @property {Edit[]} applied   the parts applied, in order
   * @property {Edit[]} backs     what takes each back, in the same order
   * @property {number} friend
   * @property {number} gone
   */

  /**
   * Leave out of an undo part what a friend changed since this player's step: `after` is what the
   * step left, `now` what the song holds (both written as the same kind of edit). Edits with
   * `changes` (a note, a block, a marker, a point) and a patch load are checked value by value and
   * keep what still matches; any other edit is all or nothing.
   * @param {Edit} e      the undo part (a copy; changed in place)
   * @param {Edit} after
   * @param {Edit} now
   * @returns {{edit: Edit|null, partly: boolean}}  edit null = a friend changed all of it
   */
  function leaveFriends(e, after, now) {
    const same = sameValue;
    if (after.op !== now.op) return { edit: null, partly: false };
    const a = /** @type {any} */ (after);
    const n = /** @type {any} */ (now);
    const x = /** @type {any} */ (e);
    if (x.changes && typeof x.changes === 'object' && a.changes && n.changes) {
      let partly = false;
      for (const key of Object.keys(x.changes)) {
        if (!same(a.changes[key], n.changes[key])) { delete x.changes[key]; partly = true; }
      }
      return { edit: Object.keys(x.changes).length > 0 ? e : null, partly };
    }
    if (x.op === OP.patchLoad && x.params && a.params && n.params) {
      let partly = false;
      let left = 0;
      for (const key of Object.keys(x.params)) {
        if (a.params[key] !== n.params[key]) { x.params[key] = n.params[key]; partly = true; } else left += 1;
      }
      for (const field of ['mods', 'macroNames', 'padNames', 'padSounds', 'sound', 'preset']) {
        if (x[field] === undefined) continue;
        if (!same(a[field], n[field])) { x[field] = copyPlain(n[field]); partly = true; } else left += 1;
      }
      for (const field of ['lfos', 'curves']) {
        if (!Array.isArray(x[field]) || !Array.isArray(a[field]) || !Array.isArray(n[field])) continue;
        for (let i = 0; i < x[field].length; i++) {
          if (!same(a[field][i], n[field][i])) { x[field][i] = copyPlain(n[field][i]); partly = true; } else left += 1;
        }
      }
      return { edit: left > 0 ? e : null, partly };
    }
    // A place in a list (index) is left out: friends adding or removing other things move it without
    // touching this one.
    return sameValue(after, now, true) ? { edit: e, partly: false } : { edit: null, partly: false };
  }

  /**
   * Apply one part of an undo (or redo) step: the parts of a batch one by one, each checked against
   * what the step left (`after`) so a friend's newer change is never overwritten.
   * @param {Edit} edit
   * @param {Edit|null} after
   * @param {StepRun} run
   * @returns {void}
   */
  function runPart(edit, after, run) {
    if (edit.op === OP.batch && Array.isArray(edit.edits)) {
      // A batch's own undo lists its parts' undos newest first, so part j matches after's part n-1-j;
      // its patternFit parts come last in both and are left out of that count (a fit is worked out
      // on the notes as they are: it is always done, never "changed by a friend").
      /** @param {any} x @returns {boolean} */
      const isFit = (x) => !!x && x.op === OP.patternFit;
      const subs = edit.edits;
      const plain = subs.filter((x) => !isFit(x));
      const afterPlain = after && after.op === OP.batch && Array.isArray(after.edits) ? after.edits.filter((x) => !isFit(x)) : null;
      const afterSubs = afterPlain && afterPlain.length === plain.length ? afterPlain : null;
      let k = 0;
      for (const sub of subs) {
        if (isFit(sub)) { runPart(sub, null, run); continue; }
        runPart(sub, afterSubs ? afterSubs[plain.length - 1 - k] : null, run);
        k += 1;
      }
      return;
    }
    /** @type {Edit|null} */
    let e = copyPlain(edit);
    if (after) {
      const now = stateFor(/** @type {Edit} */ (e));
      if (now === null) { run.gone += 1; return; }
      const left = leaveFriends(/** @type {Edit} */ (e), after, now);
      if (left.partly || left.edit === null) run.friend += 1;
      e = left.edit;
      if (e === null) return;
    }
    const back = applyEdit(song, copyPlain(e), defs);
    if (back === null) { run.gone += 1; return; }
    run.applied.push(e);
    run.backs.push(back);
  }

  /**
   * Run a whole step (its slots newest first), part by part.
   * @param {Slot[]} slots  oldest first
   * @returns {StepRun}
   */
  function runStep(slots) {
    /** @type {StepRun} */
    const run = { applied: [], backs: [], friend: 0, gone: 0 };
    for (let i = slots.length - 1; i >= 0; i--) {
      const slot = slots[i];
      if (slot.edit !== null) runPart(slot.edit, slot.after || null, run);
    }
    return run;
  }

  /**
   * One edit from a list (a batch when there are several).
   * @param {Edit[]} list
   * @returns {Edit}
   */
  function oneEdit(list) {
    if (list.length === 1) return list[0];
    // A batch holds at most MAX_BATCH edits: a longer list goes in batches inside one batch.
    if (list.length <= 4000) return { op: OP.batch, edits: list };
    /** @type {Edit[]} */
    const chunks = [];
    for (let i = 0; i < list.length; i += 4000) chunks.push({ op: OP.batch, edits: list.slice(i, i + 4000) });
    return { op: OP.batch, edits: chunks };
  }

  /**
   * A waiting edit's undo was worked out again: keep it, and keep its stack slot the same.
   * @param {PendingEdit} p
   * @param {Edit} u
   * @returns {void}
   */
  function setUndo(p, u) {
    p.undo = u;
    if (p.slot) p.slot.edit = copyPlain(u);
  }

  /** @returns {string} */
  function newId() {
    counter += 1;
    return playerTag + '-' + counter;
  }

  /**
   * This player's edit.
   * @param {Edit} edit
   * @param {RequestOptions} [opts]
   * @returns {boolean}
   */
  function request(edit, opts) {
    const gesture = opts && typeof opts.gesture === 'string' && opts.gesture !== '' ? opts.gesture : null;
    const undo = applyEdit(song, edit, defs);
    if (undo === null) return false;
    redoStack.length = 0;
    // A group of notes or blocks dragged together (a batch of single-thing edits) counts as one value too.
    let key = targetKey(edit);
    if (key === null && edit.op === OP.batch) { const t = thinInfo(edit); if (t !== null) key = t.key; }
    // A step that fits a pattern is never folded into the gesture's first step (Fable review, finding
    // 1): what a fit does to the blocks depends on the length before it, so only each step's own undo
    // is exact (a block stopped short by the next block on its lane in a later step kept its length).
    if (holdsFit(edit)) key = null;
    const top = undoStack.length > 0 ? undoStack[undoStack.length - 1] : null;
    /** @type {Slot|null} */
    let slot = null;
    if (gesture !== null && openGesture === gesture && top !== null && top.gesture === gesture) {
      // Same gesture as the step on top: grow that step instead of making a new one.
      if (key === null || top.lastKey !== key) { slot = makeSlot(undo); top.undos.push(slot); }
      else {
        // The slot that covers this value now has to compare with the newest value.
        const cover = top.undos[top.undos.length - 1];
        if (cover.edit !== null) cover.after = stateFor(cover.edit);
      }
      top.lastKey = key;
    } else {
      slot = makeSlot(undo);
      pushUndo({ undos: [slot], gesture, lastKey: key });
    }
    openGesture = gesture;
    announceLocal(edit, undo, slot, { local: true, undo: false });
    return true;
  }

  /**
   * Undo or redo: the newest step that ever happened (a step whose every edit was dropped never
   * happened and is passed over), part by part; never an older step after it.
   * @param {'undo'|'redo'} kind
   * @returns {boolean} true when something changed
   */
  function step(kind) {
    openGesture = null;
    lastStep = null;
    while (kind === 'undo' ? undoStack.length > 0 : redoStack.length > 0) {
      /** @type {Slot[]} */
      const slots = kind === 'undo' ? /** @type {UndoEntry} */ (undoStack.pop()).undos : [/** @type {Slot} */ (redoStack.pop())];
      if (slots.every((s) => s.edit === null)) continue; // it never happened: nothing to take back
      const run = runStep(slots);
      lastStep = { kind, done: run.applied.length, friend: run.friend, gone: run.gone };
      if (run.applied.length === 0) return false; // used up: nothing of it fits or is still ours
      const edit = oneEdit(run.applied);
      // What takes this step back: newest first, its pattern fits last (newest first too), as a
      // batch's own undo does (song/edits.js). A fit is worked out on the notes, so it must come
      // after them; else a redo of "add a note past the end, then drag it back in" stays a bar too
      // long (item 93). The fit of a pattern this step adds again is left out (undoOrder).
      const back = oneEdit(undoOrder(run.backs));
      const slot = makeSlot(back);
      if (kind === 'undo') redoStack.push(slot);
      else pushUndo({ undos: [slot], gesture: null, lastKey: null });
      announceLocal(edit, back, slot, kind === 'undo' ? { local: true, undo: true } : { local: true, undo: false, redo: true });
      return true;
    }
    return false;
  }

  /** @returns {boolean} true when something was undone */
  function undo() { return step('undo'); }

  /** @returns {boolean} true when something was redone */
  function redo() { return step('redo'); }

  /**
   * Put something under the waiting edits: take them back (newest first), run `between` on the
   * song as the host has it, then put them on again in order, dropping any that no longer fit.
   * Listeners see every step.
   * @param {() => void} between
   * @returns {void}
   */
  function rebase(between) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const back = pending[i].undo;
      // Each undo is exact against the song as it is, so this cannot fail.
      applyEdit(song, copyPlain(back), defs);
      notify(copyPlain(back), { local: false, undo: false, rebase: true });
    }
    between();
    /** @type {PendingEdit[]} */
    const keep = [];
    for (const p of pending) {
      const u = applyEdit(song, copyPlain(p.edit), defs);
      if (u === null) {
        // No longer fits after the host's edit: dropped (the host will refuse it too). Nothing to undo then.
        if (p.slot) p.slot.edit = null;
        lost += 1;
        continue;
      }
      setUndo(p, u);
      keep.push(p);
      notify(copyPlain(p.edit), { local: false, undo: false, rebase: true });
    }
    pending = keep;
  }

  /**
   * Index of a waiting edit by its local number, or -1.
   * @param {any} lid
   * @returns {number}
   */
  function pendingIndex(lid) {
    for (let i = 0; i < pending.length; i++) if (pending[i].lid === lid) return i;
    return -1;
  }

  /**
   * True when waiting edit `at` is a knob edit and every waiting edit before it is a knob edit of
   * another knob: then it may move to the front without changing the song or any undo.
   * @param {number} at
   * @returns {boolean}
   */
  function commutesToFront(at) {
    const me = thinInfo(pending[at].edit);
    if (me === null) return false;
    for (let i = 0; i < at; i++) {
      const t = thinInfo(pending[i].edit);
      if (t === null || !thingsApart(t, me)) return false;
    }
    return true;
  }

  /**
   * True when a friend's edit touches nothing any waiting edit touches, all of them being thin edits
   * (knob values, single-thing drags): then it may go under them without taking them back (item 78).
   * @param {Edit} edit
   * @returns {boolean}
   */
  function apartFromPending(edit) {
    const theirs = thinInfo(edit);
    if (theirs === null) return false;
    for (const p of pending) {
      const t = thinInfo(p.edit);
      if (t === null || !thingsApart(t, theirs)) return false;
    }
    return true;
  }

  /**
   * An edit from the host's stream (or, solo / host side, an edit from another player).
   * Not undoable here, not sent on.
   * @param {Edit} edit
   * @param {RemoteMeta} [meta]
   * @returns {boolean} false when it did not fit this song
   */
  function applyRemote(edit, meta) {
    const m = meta || {};
    const from = typeof m.from === 'string' ? m.from : undefined;
    const outMeta = from === undefined ? { local: false, undo: false } : { local: false, undo: false, from };
    if (pending.length === 0) {
      const undoEdit = applyEdit(song, edit, defs);
      if (undoEdit === null) return false;
      notify(copyPlain(edit), outMeta);
      return true;
    }
    const at = m.mine === true ? pendingIndex(m.lid) : -1;
    if (at === 0) {
      // Our own oldest waiting edit, confirmed: the song already has it in the right place.
      pending.shift();
      return true;
    }
    if (at > 0 && commutesToFront(at)) {
      // Ours, overtaking only knob values of other knobs (a thinned-out knob drag sends late):
      // those touch other numbers, so the order makes no difference. Nothing to redo.
      pending.splice(at, 1);
      return true;
    }
    if (at < 0 && apartFromPending(edit)) {
      // A friend's knob value or single-thing drag, on things none of ours touches: the order makes no
      // difference, so it goes on top without taking ours back and putting them on again.
      if (applyEdit(song, edit, defs) === null) return false;
      notify(copyPlain(edit), outMeta);
      return true;
    }
    let ok = false;
    rebase(() => {
      if (at > 0) pending.splice(at, 1); // ours, but others of ours came back refused first
      const undoEdit = applyEdit(song, edit, defs);
      ok = undoEdit !== null;
      if (ok) notify(copyPlain(edit), outMeta);
    });
    return ok;
  }

  /**
   * The host refused one of our waiting edits: take it out (under the ones after it).
   * @param {number} lid
   * @returns {boolean} true when it was still waiting
   */
  function refuse(lid) {
    const at = pendingIndex(lid);
    if (at < 0) return false;
    rebase(() => {
      const i = pendingIndex(lid);
      if (i >= 0) {
        const slot = pending[i].slot;
        if (slot) slot.edit = null; // refused: it never happened, so there is nothing to undo
        pending.splice(i, 1);
        lost += 1;
      }
    });
    return true;
  }

  /**
   * A knob edit `newLid` replaced the not-yet-sent knob edit `oldLid` with the same knobKey.
   * The old one is let go without touching the song (the new value overwrites it anyway); the
   * new one takes over its undo. Only allowed when every waiting edit between them is a knob
   * edit of another key, so nothing between could have seen the old value.
   * @param {number} oldLid
   * @param {number} newLid
   * @returns {boolean} false when it could not be merged (then both must be sent)
   */
  function dropMerged(oldLid, newLid) {
    const a = pendingIndex(oldLid);
    const b = pendingIndex(newLid);
    if (a < 0 || b <= a) return false;
    const old = thinInfo(pending[a].edit);
    const next = thinInfo(pending[b].edit);
    if (old === null || next === null || next.key !== old.key) return false;
    for (let i = a + 1; i < b; i++) {
      const t = thinInfo(pending[i].edit);
      if (t === null || !thingsApart(t, old)) return false;
    }
    pending[b].undo = pending[a].undo;
    // The old value's slot now undoes both; the new edit's own slot (if any) still sets the old value,
    // which is harmless.
    if (pending[a].slot) pending[b].slot = pending[a].slot;
    pending.splice(a, 1);
    return true;
  }

  /**
   * Hash of the song as the host should have it: without our waiting edits. They are taken back
   * and put on again silently (the song ends up exactly as it was, so listeners need not know).
   * @returns {string}
   */
  /**
   * A copy of the song as the host confirmed it: without this player's waiting edits (protocol 12:
   * a friend coming back puts what it missed on this, then its waiting edits again).
   * @returns {Song}
   */
  function confirmedSong() {
    if (pending.length === 0) return copyPlain(song);
    for (let i = pending.length - 1; i >= 0; i--) applyEdit(song, copyPlain(pending[i].undo), defs);
    const out = copyPlain(song);
    for (const p of pending) {
      const u = applyEdit(song, copyPlain(p.edit), defs);
      if (u !== null) setUndo(p, u);
    }
    return out;
  }

  /**
   * These waiting edits reached the host (protocol 12: it said how many it got): they wait no more.
   * The song is not touched: rebaseOnto follows with the host's song, which has them (or refused them).
   * @param {number[]} lids
   * @returns {void}
   */
  function forget(lids) {
    if (lids.length === 0) return;
    const gone = new Set(lids);
    pending = pending.filter((p) => !gone.has(p.lid));
  }

  function confirmedHash() {
    if (pending.length === 0) return hashSong(song);
    for (let i = pending.length - 1; i >= 0; i--) applyEdit(song, copyPlain(pending[i].undo), defs);
    const h = hashSong(song);
    for (const p of pending) {
      const u = applyEdit(song, copyPlain(p.edit), defs);
      if (u !== null) setUndo(p, u);
    }
    return h;
  }

  /**
   * Guest mode on or off. Turning it off lets go of the waiting edits: they stay in the song, they
   * are just no longer waiting for the host. Turning it on keeps them (a rejoin puts them on the
   * host's song with rebaseOnto).
   * @param {boolean} on
   * @returns {number} how many waiting edits were let go
   */
  function setOnline(on) {
    online = on === true;
    if (online) return 0;
    const dropped = pending.length;
    pending = [];
    return dropped;
  }

  /**
   * A song from the host (back in the room after a lost link, or a resend) goes UNDER this player's
   * waiting edits (item 78): the waiting edits, and then `extra` (edits made here that the host
   * never got, such as an old host's while it was alone), are put on it again in order; any that no
   * longer fits is dropped (and its undo slot emptied). Undo and redo stay: every part of them is
   * checked against the song when it is used, so nothing a friend did is overwritten. Listeners hear
   * one whole-song change (meta.replace and meta.rejoin).
   * @param {Song} next
   * @param {Edit[]} [extra]  become waiting edits too (new local numbers), after the waiting ones
   * @returns {RebaseResult}
   */
  function rebaseOnto(next, extra) {
    song = next;
    openGesture = null;
    /** @type {RebaseResult} */
    const res = { kept: [], dropped: [], extraDropped: [] };
    /** @type {PendingEdit[]} */
    const keep = [];
    for (const p of pending) {
      const u = applyEdit(song, copyPlain(p.edit), defs);
      if (u === null) {
        if (p.slot) p.slot.edit = null;
        res.dropped.push(p.lid);
        continue;
      }
      setUndo(p, u);
      keep.push(p);
      res.kept.push(p.lid);
    }
    const more = extra || [];
    for (let i = 0; i < more.length; i++) {
      const e = more[i];
      lidCounter += 1;
      const u = applyEdit(song, copyPlain(e), defs);
      if (u === null) { res.extraDropped.push(i); continue; }
      keep.push({ lid: lidCounter, edit: copyPlain(e), undo: u, slot: null });
      res.kept.push(lidCounter);
    }
    pending = online ? keep : [];
    counter = Math.max(counter, highestCounter(song, playerTag));
    notify(null, { local: true, undo: false, replace: true, rejoin: true });
    return res;
  }

  /**
   * A whole new song (open, late join, resend from the host). Clears undo, redo and waiting edits.
   * @param {Song} next
   * @returns {void}
   */
  function replace(next) {
    song = next;
    undoStack.length = 0;
    redoStack.length = 0;
    pending = [];
    openGesture = null;
    lastStep = null;
    counter = Math.max(counter, highestCounter(song, playerTag));
    notify(null, { local: true, undo: false, replace: true });
  }

  /**
   * @param {Listener} fn
   * @returns {() => void} call it to stop listening
   */
  function subscribe(fn) {
    listeners.push(fn);
    return () => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  /**
   * New ids from now on use this tag. The counter goes past every id with this tag already in the
   * song, so ids stay unique even when the tag was used before (a friend coming back).
   * @param {string} tag
   * @returns {void}
   */
  function setPlayerTag(tag) {
    if (typeof tag !== 'string' || tag === '' || tag === playerTag) return;
    playerTag = tag;
    // Ids that live only in the undo and redo stacks (a deleted note that undo would bring back) count too.
    const stacks = { u: undoStack.map((e) => e.undos.map((s) => s.edit)), r: redoStack.map((s) => s.edit) };
    counter = Math.max(highestCounter(song, playerTag), highestInText(JSON.stringify(stacks), playerTag));
  }

  return {
    get song() { return song; },
    newId,
    request,
    undo,
    redo,
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    applyRemote,
    replace,
    subscribe,
    setOnLocalEdit: (fn) => { onLocalEdit = typeof fn === 'function' ? fn : null; },
    setPlayerTag,
    playerTag: () => playerTag,
    setOnline,
    isOnline: () => online,
    refuse,
    dropMerged,
    pendingCount: () => pending.length,
    confirmedHash,
    lastReport: () => (lastStep ? Object.assign({}, lastStep) : null),
    lostCount: () => lost,
    rebaseOnto,
    pendingList: () => pending.map((p) => ({ lid: p.lid, edit: copyPlain(p.edit) })),
    confirmedSong,
    forget,
    forgetStep,
  };

  /**
   * Take the newest undo step off the stack when it is still open and was asked with this gesture:
   * for a gesture that ended where it started (its edits took back what they did, such as a Shift-drag
   * copy let go in place: Fable review, finding 9), so no undo step is left that changes nothing. The
   * song is not touched and the edits already went to friends as usual.
   * @param {string} gesture
   * @returns {boolean} true when a step was taken off
   */
  function forgetStep(gesture) {
    const top = undoStack.length > 0 ? undoStack[undoStack.length - 1] : null;
    if (top === null || typeof gesture !== 'string' || gesture === '' || top.gesture !== gesture || openGesture !== gesture) return false;
    undoStack.pop();
    openGesture = null;
    return true;
  }
}
