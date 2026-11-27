// The list of drawing-surface meanings. A view registers a canvas as a surface by name (see
// registerSurface in input/input.js); the input layer tracks the pointer on it and hands what
// happens to the handler with that name. Each handler lives in its own small file in surfaces/.
// New surfaces (piano roll, timeline) are added to SURFACE_HANDLERS.

import { lfoShapeHandler } from './surfaces/lfoShape.js';
import { pianoHandler } from './surfaces/piano.js';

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
 */

/**
 * The per-surface meaning. Every function is optional.
 * @typedef {Object} SurfaceHandler
 * @property {(ctx: SurfaceContext, hit: any) => void} [press]           main button down
 * @property {(ctx: SurfaceContext, hit: any) => void} [move]            pointer moved while pressed
 * @property {(ctx: SurfaceContext, hit: any) => void} [release]         main button up
 * @property {(ctx: SurfaceContext) => void} [cancel]                    the press was called off (Escape, lost focus)
 * @property {(ctx: SurfaceContext, hit: any) => void} [doublePress]     second press soon after the first, in the same place
 * @property {(ctx: SurfaceContext, hit: any) => void} [secondaryPress]  right button down
 * @property {(ctx: SurfaceContext, hit: any, name: string) => void} [hover] pointer moved with no button down (hit null when it left)
 * @property {(ctx: SurfaceContext, hit: any, steps: number) => void} [wheel] wheel turned over the surface
 */

/** @type {Object<string, SurfaceHandler>} */
export const SURFACE_HANDLERS = {
  lfoShape: lfoShapeHandler,
  piano: pianoHandler,
};
