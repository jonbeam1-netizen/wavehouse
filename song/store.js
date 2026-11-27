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
// Stage 9 (online play) will extend applyRemote so a guest's own not-yet-confirmed edits are
// re-applied on top of the host's order. That logic belongs in applyRemote and the small
// helpers next to it; request / undo / redo should not need to change for it.

/** @typedef {import('./song.js').Song} Song */
/** @typedef {import('./song.js').Defs} Defs */
/** @typedef {import('./song.js').Edit} Edit */

/**
 * @typedef {Object} ChangeMeta
 * @property {boolean} local     true when this player made the change (request, undo, redo, replace)
 * @property {boolean} undo      true when the change is an undo
 * @property {boolean} [redo]    true when the change is a redo
 * @property {boolean} [replace] true when the whole song was replaced (edit is null)
 */

/** @typedef {(edit: Edit|null, meta: ChangeMeta) => void} Listener */

/**
 * @typedef {Object} UndoEntry  one undo step
 * @property {Edit[]} undos         the undo edits, oldest first (undone newest first)
 * @property {string|null} gesture  the gesture string the edits were asked with
 * @property {string|null} lastKey  what the newest edit in the step changed (see targetKey)
 */

/**
 * @typedef {Object} StoreOptions
 * @property {Song} song
 * @property {Defs} defs
 * @property {string} [playerTag]                 used in new ids, "<playerTag>-<counter>"
 * @property {(edit: Edit) => void} [onLocalEdit] called for every edit this player made (request, undo, redo)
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
 * @property {(edit: Edit) => boolean} applyRemote
 * @property {(song: Song) => void} replace
 * @property {(fn: Listener) => (() => void)} subscribe     returns a function that unsubscribes
 */

import { applyEdit, OP } from './edits.js';
import { copyPlain } from './song.js';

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
    case OP.modSet: return 'modSet|' + edit.trackId + '|' + edit.modId + '|' + edit.key;
    case OP.fxSet: return 'fxSet|' + edit.trackId + '|' + edit.fxId + '|' + edit.key;
    case OP.patternSet: return 'patternSet|' + edit.patternId + '|' + edit.key;
    case OP.lfoSet: return 'lfoSet|' + edit.trackId + '|' + edit.index;
    case OP.noteSet: return 'noteSet|' + edit.patternId + '|' + edit.noteId + '|' + Object.keys(edit.changes).sort().join(',');
    case OP.placeSet: return 'placeSet|' + edit.placementId + '|' + Object.keys(edit.changes).sort().join(',');
    default: return null;
  }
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
  for (const fx of (song.master && song.master.effects) || []) look(fx.id);
  for (const id of Object.keys(song.tracks || {})) {
    const t = song.tracks[id];
    look(id);
    for (const m of t.mods || []) look(m.id);
    for (const fx of t.effects || []) look(fx.id);
  }
  for (const id of Object.keys(song.patterns || {})) {
    look(id);
    for (const nid of Object.keys(song.patterns[id].notes || {})) look(nid);
  }
  for (const id of Object.keys(song.placements || {})) look(id);
  return best;
}

/**
 * Make the store for one player.
 * @param {StoreOptions} options
 * @returns {Store}
 */
export function createStore(options) {
  const defs = options.defs;
  const playerTag = typeof options.playerTag === 'string' && options.playerTag !== '' ? options.playerTag : 'p';
  const onLocalEdit = typeof options.onLocalEdit === 'function' ? options.onLocalEdit : null;

  /** @type {Song} */
  let song = options.song;
  let counter = highestCounter(song, playerTag);
  /** @type {UndoEntry[]} */
  const undoStack = [];
  /** @type {Edit[]} the edits that redo, newest last */
  const redoStack = [];
  /** The gesture of the last request, while it may still grow. Cleared by undo, redo and replace. */
  /** @type {string|null} */
  let openGesture = null;
  /** @type {Listener[]} */
  const listeners = [];

  /**
   * Tell every listener, in the order they subscribed. If one throws, the rest still hear
   * about the change (so nobody falls out of step), and the first error is thrown afterwards.
   * @param {Edit|null} edit
   * @param {ChangeMeta} meta
   * @returns {void}
   */
  function notify(edit, meta) {
    let firstError = null;
    for (const fn of listeners.slice()) {
      try {
        fn(edit, meta);
      } catch (err) {
        if (firstError === null) firstError = err;
      }
    }
    if (firstError !== null) throw firstError;
  }

  /**
   * Tell listeners about a change this player made, then hand it to the net layer.
   * @param {Edit} edit
   * @param {ChangeMeta} meta
   * @returns {void}
   */
  function announceLocal(edit, meta) {
    // One copy for everyone outside the store, so nobody shares an object with the undo stacks.
    const out = copyPlain(edit);
    try {
      notify(out, meta);
    } finally {
      if (onLocalEdit !== null) onLocalEdit(copyPlain(edit));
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
   * The one edit that undoes a whole step.
   * @param {UndoEntry} entry
   * @returns {Edit}
   */
  function stepEdit(entry) {
    if (entry.undos.length === 1) return entry.undos[0];
    return { op: OP.batch, edits: entry.undos.slice().reverse() };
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
    if (gesture !== null && openGesture === gesture && top !== null && top.gesture === gesture) {
      // Same gesture as the step on top: grow that step instead of making a new one.
      if (key === null || top.lastKey !== key) top.undos.push(undo);
      top.lastKey = key;
    } else {
      pushUndo({ undos: [undo], gesture, lastKey: key });
    }
    openGesture = gesture;
    announceLocal(edit, { local: true, undo: false });
    return true;
  }

  /** @returns {boolean} true when something was undone */
  function undo() {
    openGesture = null;
    while (undoStack.length > 0) {
      const entry = /** @type {UndoEntry} */ (undoStack.pop());
      const edit = stepEdit(entry);
      const redoEdit = applyEdit(song, edit, defs);
      if (redoEdit === null) continue; // no longer fits the song: skip this step quietly
      redoStack.push(redoEdit);
      announceLocal(edit, { local: true, undo: true });
      return true;
    }
    return false;
  }

  /** @returns {boolean} true when something was redone */
  function redo() {
    openGesture = null;
    while (redoStack.length > 0) {
      const edit = /** @type {Edit} */ (redoStack.pop());
      const undoEdit = applyEdit(song, edit, defs);
      if (undoEdit === null) continue;
      pushUndo({ undos: [undoEdit], gesture: null, lastKey: null });
      announceLocal(edit, { local: true, undo: false, redo: true });
      return true;
    }
    return false;
  }

  /**
   * An edit from another player. Not undoable here, not sent on.
   * @param {Edit} edit
   * @returns {boolean}
   */
  function applyRemote(edit) {
    const undoEdit = applyEdit(song, edit, defs);
    if (undoEdit === null) return false;
    notify(copyPlain(edit), { local: false, undo: false });
    return true;
  }

  /**
   * A whole new song (open, late join). Clears undo and redo.
   * @param {Song} next
   * @returns {void}
   */
  function replace(next) {
    song = next;
    undoStack.length = 0;
    redoStack.length = 0;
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
  };
}
