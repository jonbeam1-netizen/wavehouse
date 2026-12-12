// The list of drawing-surface meanings. A view registers a canvas as a surface by name (see
// registerSurface in input/input.js); the input layer tracks the pointer on it and hands what
// happens to the handler with that name. Each handler lives in its own small file in surfaces/.
// New surfaces (piano roll, timeline) are added to SURFACE_HANDLERS.

import { lfoShapeHandler } from './surfaces/lfoShape.js';
import { pianoHandler } from './surfaces/piano.js';
import { sequencerHandler, seqRulerHandler } from './surfaces/sequencer.js';
import { pianoRollHandler } from './surfaces/pianoRoll.js';
import { rollLaneHandler } from './surfaces/rollLane.js';
import { playlistHandler } from './surfaces/playlist.js';
import { seqLaneHandler } from './surfaces/seqLane.js';
import { envShapeHandler } from './surfaces/envShape.js';
import { waveMarksHandler } from './surfaces/waveMarks.js';
import { keyPickHandler } from './surfaces/keyPick.js';
import { autoEditHandler } from './surfaces/autoEdit.js';
import { scrollStripHandler } from './surfaces/scrollStrip.js';
import { eqBandsHandler } from './surfaces/eqBands.js';

/**
 * What a view registers.
 * @typedef {Object} Surface
 * @property {string} name                       a key of SURFACE_HANDLERS, e.g. 'lfoShape'
 * @property {HTMLElement} element               the canvas (or element) the pointer is tracked on
 * @property {(x: number, y: number) => any} hit what is under (x, y), in CSS pixels from the
 *                                               element's top left; null for nothing
 */

/**
 * What a handler gets on every call.
 * @typedef {Object} SurfaceContext
 * @property {(type: string, fields: Object) => void} emit  sends an action
 * @property {() => string} newGesture                       a fresh gesture string (one undo step)
 * @property {Object<string, any>} state                     the handler's own scratch space, kept per surface
 * @property {boolean} fine                                  Shift is held (fine moves)
 * @property {{shift: boolean, ctrl: boolean, alt: boolean, altR?: boolean}} mods   modifier keys at the last press or
 *           move (altR: the Right Alt key is the Alt held; its AltGr Ctrl is left out of ctrl)
 */

/**
 * The per-surface meaning. Every function is optional.
 * @typedef {Object} SurfaceHandler
 * @property {(ctx: SurfaceContext, hit: any) => void} [press]           main button down
 * @property {(ctx: SurfaceContext, hit: any) => void} [move]            pointer moved while pressed
 * @property {(ctx: SurfaceContext, hit: any) => void} [release]         main button up
 * @property {(ctx: SurfaceContext) => void} [cancel]                    the press was called off (Escape, lost focus)
 * @property {(ctx: SurfaceContext, hit: any) => (boolean|void)} [doublePress]   second press soon after the first, in the same
 *           place; false given back: not wanted here, it is handled as a plain press
 * @property {(ctx: SurfaceContext, hit: any) => void} [secondaryPress]  right button down
 * @property {(ctx: SurfaceContext, hit: any) => void} [secondaryMove]   pointer moved with the right button down
 *           (a handler that has this keeps the pointer for the whole right-drag)
 * @property {(ctx: SurfaceContext) => void} [secondaryRelease]          right button up after such a drag
 * @property {(ctx: SurfaceContext, hit: any) => (boolean|void)} [secondaryDouble]   a second right press soon after
 *           the first, in the same place; false given back: it is handled as a plain right press
 * @property {(ctx: SurfaceContext, hit: any, name: string) => void} [hover] pointer moved with no button down (hit null when it left)
 * @property {(ctx: SurfaceContext, hit: any, d: {dx: number, dy: number}) => void} [pan]
 *           pointer moved with the middle button down (dx, dy: CSS px since the last call); a handler
 *           that has this lets the middle button drag its view
 * @property {(ctx: SurfaceContext, hit: any) => void} [panPress]       the middle button went down (before the first pan)
 * @property {(ctx: SurfaceContext, hit: any, w: {dx: number, dy: number, ctrl: boolean, shift: boolean, alt: boolean}) => (boolean|void)} [wheel]
 *           wheel turned over the surface (dx, dy in CSS px); false given back: not taken here, the page
 *           scrolls as without a handler (item 112: the sequencer's plain wheel)
 * @property {(ctx: SurfaceContext, hit: any, z: {scale: number, scaleX: number, scaleY: number}) => void} [pinch]
 *           item 64: two fingers spread (more than 1) or closed (less than 1) since the last call; hit is
 *           the point between them. scale: their distance, scaleX / scaleY: their sideways and up-down
 *           spread (1 when too narrow to read). Two fingers dragged together call pan, as the middle button.
 */

/** @type {Object<string, SurfaceHandler>} */
export const SURFACE_HANDLERS = {
  lfoShape: lfoShapeHandler,
  piano: pianoHandler,
  sequencer: sequencerHandler,
  seqRuler: seqRulerHandler,
  pianoRoll: pianoRollHandler,
  rollLane: rollLaneHandler,
  playlist: playlistHandler,
  seqLane: seqLaneHandler,
  envShape: envShapeHandler,
  wave: waveMarksHandler,
  keyPick: keyPickHandler,
  autoEdit: autoEditHandler,
  scrollStrip: scrollStripHandler,
  // Item 118b: the EQ's band dots in its effect window.
  eqBands: eqBandsHandler,
};
