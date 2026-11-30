// The file part of the input layer: a file dragged from the PC's file manager onto the game.
// Only here does the game listen for the browser's drag-and-drop of files (build rule 8); the
// game's own drags (sounds from the browser, knobs, windows) are pointer drags (input/pointer.js).
//
// A place that takes a dropped sound file is marked by its view:
//   data-file-drop="<action>"   the action to send (e.g. soundFile)
//   data-file-zone="<name>"     a name for the place, sent while a file hovers over it (for drawing)
//   data-file-track, data-file-pad   what the file is for (sent as track and pad)
// What it sends:
//   fileHover { zone }                         a file is over that place ('' = over no such place)
//   <action>  { file, track, pad }             the file was let go over that place
// A file let go anywhere else in the window does nothing at all: the browser would otherwise open
// the file instead of the game (and the song on screen would be left).

import { ACTION_FILE_HOVER } from './actions.js';

/**
 * @typedef {Object} FileDropDeps
 * @property {HTMLElement} root       the game (places outside it are not looked at)
 * @property {AbortSignal} signal     removes every listener
 * @property {(type: string, fields: Object) => void} emit
 */

/**
 * @param {DragEvent} event
 * @returns {boolean} the drag carries files from the PC (not text, not a link)
 */
function carriesFiles(event) {
  const dt = event.dataTransfer;
  if (!dt) return false;
  for (const t of Array.from(dt.types || [])) if (t === 'Files') return true;
  return false;
}

/**
 * The place under the pointer that takes a dropped file, or null.
 * @param {EventTarget|null} target
 * @param {HTMLElement} root
 * @returns {HTMLElement|null}
 */
function placeOf(target, root) {
  const node = target instanceof Element ? target.closest('[data-file-drop]') : null;
  return node instanceof HTMLElement && root.contains(node) ? node : null;
}

/**
 * Starts listening for files dragged onto the window.
 * @param {FileDropDeps} deps
 * @returns {void}
 */
export function startFileDrop(deps) {
  const { root, signal, emit } = deps;
  /** The zone last told (so fileHover is sent only when it changes). */
  let told = '';

  /**
   * @param {string} zone
   * @returns {void}
   */
  function tell(zone) {
    if (zone === told) return;
    told = zone;
    emit(ACTION_FILE_HOVER, { zone });
  }

  /** @param {DragEvent} event */
  function over(event) {
    if (!carriesFiles(event)) return;
    // Always ours: without this the browser opens the file and the game is gone.
    event.preventDefault();
    const place = placeOf(event.target, root);
    if (event.dataTransfer) event.dataTransfer.dropEffect = place ? 'copy' : 'none';
    tell(place ? place.dataset.fileZone || place.dataset.fileDrop || 'file' : '');
  }

  window.addEventListener('dragenter', over, { signal });
  window.addEventListener('dragover', over, { signal });
  window.addEventListener('dragleave', (event) => {
    // Out of the window altogether (no element to go to): nothing is hovered any more.
    if (carriesFiles(event) && !event.relatedTarget) tell('');
  }, { signal });
  window.addEventListener('drop', (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    const place = placeOf(event.target, root);
    tell('');
    const files = event.dataTransfer ? event.dataTransfer.files : null;
    const file = files && files.length ? files[0] : null;
    if (!place || !file) return;
    const action = place.dataset.fileDrop || '';
    if (!action) return;
    emit(action, { file, track: place.dataset.fileTrack || '', pad: place.dataset.filePad || '' });
  }, { signal });
}
