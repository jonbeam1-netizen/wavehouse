// The store holds the song for one player. Every change goes through it, so it can:
//   - remember this player's own edits for undo and redo,
//   - tell every listener about every change, in order (the engine and the views stay in step
//     only by listening),
//   - hand this player's edits to the net layer (onLocalEdit) so friends get them.
//
// Undo only undoes this player's own edits. Edits from friends (applyRemote) never go on the
// undo stacks. If an undo step no longer fits the song (a friend removed the thing), that step
// is skipped quietly and the next older one is tried.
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
 */

import { applyEdit, OP } from './edits.js';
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
    case OP.rowSet: return 'rowSet|' + edit.patternId + '|' + edit.trackId + '|' + edit.pitch;
    case OP.lfoSet: return 'lfoSet|' + edit.trackId + '|' + edit.index;
    case OP.padSound: return 'padSound|' + edit.trackId + '|' + edit.pad;
    case OP.soundSet: return 'soundSet|' + edit.id + '|' + edit.key;
    case OP.noteSet: return 'noteSet|' + edit.patternId + '|' + edit.trackId + '|' + edit.noteId + '|' + Object.keys(edit.changes).sort().join(',');
    case OP.placeSet: return 'placeSet|' + edit.placementId + '|' + Object.keys(edit.changes).sort().join(',');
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
   * The one edit that undoes a whole step (null when every edit in it was dropped).
   * @param {UndoEntry} entry
   * @returns {Edit|null}
   */
  function stepEdit(entry) {
    /** @type {Edit[]} */
    const edits = [];
    for (const slot of entry.undos) if (slot.edit !== null) edits.push(slot.edit);
    if (edits.length === 0) return null;
    if (edits.length === 1) return edits[0];
    return { op: OP.batch, edits: edits.reverse() };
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
    const key = targetKey(edit);
    const top = undoStack.length > 0 ? undoStack[undoStack.length - 1] : null;
    /** @type {Slot|null} */
    let slot = null;
    if (gesture !== null && openGesture === gesture && top !== null && top.gesture === gesture) {
      // Same gesture as the step on top: grow that step instead of making a new one.
      if (key === null || top.lastKey !== key) { slot = { edit: copyPlain(undo) }; top.undos.push(slot); }
      top.lastKey = key;
    } else {
      slot = { edit: copyPlain(undo) };
      pushUndo({ undos: [slot], gesture, lastKey: key });
    }
    openGesture = gesture;
    announceLocal(edit, undo, slot, { local: true, undo: false });
    return true;
  }

  /** @returns {boolean} true when something was undone */
  function undo() {
    openGesture = null;
    while (undoStack.length > 0) {
      const entry = /** @type {UndoEntry} */ (undoStack.pop());
      const edit = stepEdit(entry);
      if (edit === null) continue; // every edit of this step was dropped: nothing to undo
      const redoEdit = applyEdit(song, copyPlain(edit), defs);
      if (redoEdit === null) continue; // no longer fits the song: skip this step quietly
      /** @type {Slot} */
      const slot = { edit: copyPlain(redoEdit) };
      redoStack.push(slot);
      announceLocal(edit, redoEdit, slot, { local: true, undo: true });
      return true;
    }
    return false;
  }

  /** @returns {boolean} true when something was redone */
  function redo() {
    openGesture = null;
    while (redoStack.length > 0) {
      const edit = /** @type {Slot} */ (redoStack.pop()).edit;
      if (edit === null) continue;
      const undoEdit = applyEdit(song, copyPlain(edit), defs);
      if (undoEdit === null) continue;
      /** @type {Slot} */
      const slot = { edit: copyPlain(undoEdit) };
      pushUndo({ undos: [slot], gesture: null, lastKey: null });
      announceLocal(edit, undoEdit, slot, { local: true, undo: false, redo: true });
      return true;
    }
    return false;
  }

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
    const key = knobKey(pending[at].edit);
    if (key === null) return false;
    for (let i = 0; i < at; i++) {
      const k = knobKey(pending[i].edit);
      if (k === null || k === key) return false;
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
    const key = knobKey(pending[a].edit);
    if (key === null || knobKey(pending[b].edit) !== key) return false;
    for (let i = a + 1; i < b; i++) {
      const k = knobKey(pending[i].edit);
      if (k === null || k === key) return false;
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
   * Guest mode on or off. Turning it off (or on again) lets go of the waiting edits: they stay
   * in the song, they are just no longer waiting for the host.
   * @param {boolean} on
   * @returns {number} how many waiting edits were let go
   */
  function setOnline(on) {
    const dropped = pending.length;
    pending = [];
    online = on === true;
    return dropped;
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
  };
}
