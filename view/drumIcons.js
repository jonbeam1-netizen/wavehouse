// Our own small symbols for the drums, so a drum looks the same everywhere it is shown: the
// sequencer's drum rows, the kit's drum piano roll (its row tabs) and the drum panel's pads. One
// symbol per drum type of the engine (data/drumParams.json "pads"), a "sound" symbol for a pad that
// plays a sound of the sound bank instead of its drum, and a "sampler" symbol for a sampler's line.
// Stage 4: "file" for a sound a player loaded, "missing" for a sound this PC does not have (the
// "no sound here" mark) and "coming" for one on its way.
//
// Each symbol is plain line art on a 20 x 20 grid, written as SVG path text. The same text is used
// for the page (an <svg> element, drawn with the theme's colours by CSS) and for canvases (Path2D),
// so both look alike. Only lines: a theme colours them (`drum-icon`, `drum-icon-sound`); nothing is
// filled, so the symbols read on any background.

import { svg } from './widgets/dom.js';
import { padTypeOf } from '../song/song.js';

/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */

/**
 * A tom seen from the side: the top as an oval, the shell, the bottom edge and a short mount.
 * @param {number} w   width of the shell (of 20)
 * @param {number} h   height of the shell
 * @returns {string[]}
 */
function tom(w, h) {
  const l = (10 - w / 2).toFixed(1);
  const r = (10 + w / 2).toFixed(1);
  const top = (17 - h).toFixed(1);
  const ry = Math.max(1.4, w * 0.16).toFixed(1);
  const rx = (w / 2).toFixed(1);
  return [
    'M' + l + ' ' + top + 'a' + rx + ' ' + ry + ' 0 1 0 ' + w + ' 0a' + rx + ' ' + ry + ' 0 1 0 -' + w + ' 0',
    'M' + l + ' ' + top + 'V17M' + r + ' ' + top + 'V17',
    'M' + l + ' 17a' + rx + ' ' + ry + ' 0 0 0 ' + w + ' 0',
    'M10 ' + (17 - h - 1.6).toFixed(1) + 'V' + Math.max(1.2, 17 - h - 4).toFixed(1),
  ];
}

/** The symbols, by drum type id (and 'sound', 'sampler'): SVG path text on a 20 x 20 grid. */
export const ICONS = Object.freeze({
  // A bass drum from the front: the head, the beater's mark, two feet.
  kick: ['M2.6 10.4a7.4 7.4 0 1 0 14.8 0a7.4 7.4 0 1 0 -14.8 0', 'M7.6 10.4a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0', 'M5 16.6l-1.6 2.4M15 16.6l1.6 2.4'],
  // A snare from the side: a short shell, and the snare wires under it.
  snare: ['M3 7.2a7 2.1 0 1 0 14 0a7 2.1 0 1 0 -14 0', 'M3 7.2v6.4M17 7.2v6.4', 'M3 13.6a7 2.1 0 0 0 14 0', 'M4.6 17.8l1.4-1 1.4 1 1.4-1 1.4 1 1.4-1 1.4 1 1.4-1 1.4 1'],
  // Two palms meeting, with the burst of the clap above.
  clap: ['M4.6 17.4C3 12.4 4.4 7.4 8.2 5.6C9.6 8.6 9.6 13.2 8.1 17.4Z', 'M15.4 17.4C17 12.4 15.6 7.4 11.8 5.6C10.4 8.6 10.4 13.2 11.9 17.4Z', 'M10 1.2v2.4M6 2.4l1.2 1.7M14 2.4l-1.2 1.7'],
  // A drum's top with a stick laid across its rim.
  rim: ['M2.5 12.2a7.5 2.5 0 1 0 15 0a7.5 2.5 0 1 0 -15 0', 'M2.5 12.2v3.6M17.5 12.2v3.6', 'M2.5 15.8a7.5 2.5 0 0 0 15 0', 'M3.4 4.2l12.4 6.1', 'M16.6 7.4l1.8-1.2M17 9.6l2 .2'],
  // Two cymbals pressed together on a stand.
  hatClosed: ['M2.4 8.2Q10 4.4 17.6 8.2Q10 9.8 2.4 8.2Z', 'M2.4 9.6Q10 13.2 17.6 9.6', 'M10 11.2v7.4M6.8 18.6h6.4'],
  // Two cymbals held apart on a stand, with a little air between.
  hatOpen: ['M2.4 5.6Q10 1.8 17.6 5.6Q10 7.2 2.4 5.6Z', 'M2.4 11.4Q10 7.6 17.6 11.4Q10 13 2.4 11.4Z', 'M10 7.1v2.6M10 12.6v6M6.8 18.6h6.4', 'M1.2 8.6h1.6M17.2 8.6h1.6'],
  // Toms: the same drum, smaller as it gets higher.
  tomLow: tom(15, 9),
  tomMid: tom(12, 7.2),
  tomHigh: tom(9, 5.6),
  // A wide cymbal on a stand, with its bell and its shimmer.
  cymbal: ['M1.4 8.2Q10 3 18.6 8.2Q10 10 1.4 8.2Z', 'M8 6.3Q10 3.9 12 6.3', 'M10 9.4v9.2M6.6 18.6h6.8', 'M3.2 12.4l-1.4 1.8M16.8 12.4l1.4 1.8'],
  // A cowbell with its handle.
  bell: ['M6.6 5.2H13.4L16.2 17.2H3.8Z', 'M8.4 5.2V2.4H11.6V5.2', 'M6.2 11.2h7.6'],
  // A shaker: a capsule with beads in it, and the shake.
  shaker: ['M4.3 13.5L13.5 4.3a2.6 2.6 0 0 1 3.7 3.7L8 17.2a2.6 2.6 0 0 1 -3.7 -3.7Z', 'M8.6 11.4h.01M11.2 8.8h.01M10.2 12.4h.01', 'M1.6 7.8l2-2M12.6 18.4l2-2'],
  // A tall hand drum: its head, a shell that bulges and narrows, its foot.
  conga: ['M5 4a5 1.6 0 1 0 10 0a5 1.6 0 1 0 -10 0', 'M5 4Q3.4 11 6.4 18.2M15 4Q16.6 11 13.6 18.2', 'M6.4 18.2h7.2'],
  // Two wooden sticks, one across the other.
  clave: ['M2.4 12.8L12.8 2.4M3.6 14L14 3.6M2.4 12.8l1.2 1.2M12.8 2.4l1.2 1.2', 'M5 16.4h12.6M5 18.2h12.6M5 16.4v1.8M17.6 16.4v1.8'],
  // A frame drum ring with its jingles.
  tambourine: ['M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0', 'M10 1.4v2.4M10 16.2v2.4M1.4 10h2.4M16.2 10h2.4', 'M4.4 4.4l1.6 1.6M15.6 15.6l-1.6-1.6'],
  // A swell: a wedge that grows to its end.
  swell: ['M2 16.4L18 3.6V16.4Z', 'M6 16.4v-3.2M10 16.4v-6.4M14 16.4v-9.6'],
  // A sound of the sound bank: a short wave in a frame.
  sound: ['M2.2 4.2h15.6v11.6H2.2Z', 'M4.2 10l1.4-2.6 1.4 5.2 1.4-7.4 1.4 9.6 1.4-6.6 1.4 4.2 1.4-2.4 1.4 1.4 1.4-1.4'],
  // A sampler: a wave between its start and end marks.
  sampler: ['M3 3v14M17 3v14', 'M3 3h2.4M17 17h-2.4', 'M5.4 10l1.2-3.4 1.2 6.8 1.2-8.6 1.2 10 1.2-7 1.2 4.4 1.2-2.2 1.2 1'],
  // A sound a player loaded from their PC: a sheet with a folded corner and a short wave on it.
  file: ['M4.6 1.8h7.6l3.6 3.6v12.8H4.6Z', 'M12.2 1.8v3.6h3.6', 'M6.6 12l1.1-2.6 1.1 5.2 1.1-7 1.1 7.6 1.1-4.4 1.1 2 1-.8'],
  // No sound here: the sound's frame and a flat line, struck through.
  missing: ['M2.2 4.2h15.6v11.6H2.2Z', 'M4.6 10h10.8', 'M2.6 17.8L17.4 2.2'],
  // On its way: an arrow coming down into a tray.
  coming: ['M10 2.4v9.4', 'M6.2 8.2L10 12l3.8-3.8', 'M3 13.4v3.6h14v-3.6'],
  // Item 83: the kinds of instrument. A synth: one smooth wave.
  synth: ['M1.8 10C4 3.2 6.2 3.2 8.4 10S12.8 16.8 15 10C15.9 7.4 16.9 5.9 18.2 5.6'],
  // A drum machine: a pad with round corners, and the mark of a hit in its middle.
  drums: ['M5 2.6h10a2.4 2.4 0 0 1 2.4 2.4v10a2.4 2.4 0 0 1 -2.4 2.4H5a2.4 2.4 0 0 1 -2.4 -2.4V5a2.4 2.4 0 0 1 2.4 -2.4Z', 'M7.6 10a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0'],
  // Load (batch 1, the Browser's load button): an arrow going into a bar at the right.
  load: ['M2.8 10h10.4', 'M9.4 6.2L13.2 10l-3.8 3.8', 'M16.6 3.6v12.8'],
});

/**
 * Item 83: the symbol of a kind of instrument ('synth', 'drums', 'sampler'), as an <svg> with the
 * class kind-icon (its colour by kind: theme values kind-icon-synth, -drums, -sampler).
 * @param {string} kind   a track's kind
 * @param {string} [cls]  extra class names
 * @returns {SVGElement}
 */
export function kindIcon(kind, cls) {
  const k = kind === 'drums' || kind === 'sampler' ? kind : 'synth';
  return iconSvg(k, 'kind-icon kind-' + k + (cls ? ' ' + cls : ''));
}

/** @type {Map<string, Path2D[]>} canvas paths, made once per symbol */
const canvasPaths = new Map();

/**
 * The name of a symbol that exists: the name itself, else 'sound'.
 * @param {string} name
 * @returns {string}
 */
function known(name) {
  return Object.prototype.hasOwnProperty.call(ICONS, name) ? name : 'sound';
}

/**
 * A symbol as an <svg> element, coloured by CSS (stroke: currentColor unless a class says else).
 * @param {string} name     a drum type id, 'sound' or 'sampler'
 * @param {string} [cls]    extra class names
 * @returns {SVGElement}
 */
export function iconSvg(name, cls) {
  const n = known(name);
  const icon = svg('svg', { class: 'drum-icon icon-' + n + (cls ? ' ' + cls : ''), viewBox: '0 0 20 20', 'aria-hidden': 'true' });
  for (const d of /** @type {any} */ (ICONS)[n]) icon.append(svg('path', { d }));
  return icon;
}

/**
 * Points an <svg> made by iconSvg at another symbol (a pad set to another drum), in place.
 * @param {SVGElement} icon
 * @param {string} name
 * @returns {void}
 */
export function setIcon(icon, name) {
  const n = known(name);
  if (icon.dataset.icon === n) return;
  icon.dataset.icon = n;
  icon.setAttribute('class', (icon.getAttribute('class') || 'drum-icon').replace(/\bicon-\S+/, 'icon-' + n));
  icon.replaceChildren(...(/** @type {any} */ (ICONS)[n]).map((/** @type {string} */ d) => svg('path', { d })));
}

/**
 * Draws a symbol on a canvas.
 * @param {CanvasRenderingContext2D} c
 * @param {string} name
 * @param {number} x       left edge (canvas px)
 * @param {number} y       top edge
 * @param {number} size    width and height
 * @param {string} color
 * @param {number} [lineW] line thickness in canvas px (default: about 1.4 at 16 px)
 * @returns {void}
 */
export function drawIcon(c, name, x, y, size, color, lineW) {
  const n = known(name);
  let paths = canvasPaths.get(n);
  if (!paths) {
    paths = (/** @type {any} */ (ICONS)[n]).map((/** @type {string} */ d) => new Path2D(d));
    canvasPaths.set(n, paths);
  }
  const k = size / 20;
  c.save();
  c.translate(x, y);
  c.scale(k, k);
  c.strokeStyle = color;
  c.lineWidth = (lineW || Math.max(1.1, size / 11)) / k;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const p of /** @type {Path2D[]} */ (paths)) c.stroke(p);
  c.restore();
}

/**
 * The symbol a pad of a kit shows: 'sound' when it plays a bank sound, else its drum type's.
 * @param {Track} track
 * @param {Defs} defs
 * @param {number} index   pad index
 * @returns {string}
 */
export function padIcon(track, defs, index) {
  const pad = defs.drums.pads[index];
  if (!pad) return 'sound';
  if (track && track.padSounds && track.padSounds[pad.id]) return 'sound';
  const type = (defs.drums.types || defs.drums.pads)[padTypeOf(track, defs, index)];
  // A drum type may borrow another's symbol (data/drumParams.json "types": icon).
  return type ? (/** @type {any} */ (type).icon || type.id) : pad.id;
}
