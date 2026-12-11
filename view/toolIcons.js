// Item 95: our own small line symbols for the mouse tools of the playlist's tool row (and, later,
// the piano roll's): a magnet (the snap menu), a pencil (Draw), a brush (Paint), a speaker with a
// cross (Mute), a knife (Slice), a dashed box with a pointer (Select) and a speaker with sound waves
// (Playback). They carry the meaning every music program gives these tools; the drawings are ours.
//
// Each symbol is plain line art on a 20 x 20 grid, written as SVG path text, drawn by CSS with the
// theme's colours and line width (.tool-icon in view/playlist.css; --tool-icon-w). Nothing is
// filled, so a symbol reads on any background, and the lit tool only changes its colour.

import { svg } from './widgets/dom.js';

/** The symbols, by tool id (and 'snap'): SVG path text on a 20 x 20 grid. */
export const TOOL_ICONS = Object.freeze({
  // A horseshoe magnet, its arch at the top and its two poles down, the pole ends banded.
  snap: [
    'M4.5 15.5V9a5.5 5.5 0 0 1 11 0v6.5',
    'M8.5 15.5V9a1.5 1.5 0 0 1 3 0v6.5',
    'M4.5 12.5h4M11.5 12.5h4',
    'M4.5 15.5h4M11.5 15.5h4',
  ],
  // A pencil lying from bottom left to top right: its body, the line where the tip starts, its point.
  draw: [
    'M3.5 16.5l1-4L13 4a1.4 1.4 0 0 1 2 0l1 1a1.4 1.4 0 0 1 0 2l-8.5 8.5z',
    'M11.5 5.5l3 3',
    'M4.5 12.5l3 3',
  ],
  // A brush: the handle, the band round it, and the soft tuft of hair curling to a point.
  paint: [
    'M17 3l-6 6',
    'M9.6 8.2l2.2 2.2',
    'M9.6 8.2C7 8.8 5.6 10.6 5.1 12.6c-.4 1.6-1.1 2.8-2.1 3.6 2.6.6 5.6-.1 7.4-1.9 1.2-1.2 1.6-2.7 1.4-4.1',
  ],
  // A speaker with a cross beside it: silenced.
  mute: [
    'M2.5 8h3.2L10 4.5v11L5.7 12H2.5z',
    'M13 7.5l5 5M18 7.5l-5 5',
  ],
  // A knife, point up: the blade with its straight back and curved edge, and the handle below.
  slice: [
    'M9 12.5V3c3 1.6 4.5 4.6 4.5 9.5z',
    'M9.8 12.5v5M12.2 12.5v5M9.8 17.5h2.4',
  ],
  // A selection box drawn in dashes, a pointer arrow at its corner.
  select: [
    'M2.5 5V2.5H5M8 2.5h3M14 2.5h1.5V4M2.5 8v3M2.5 14v1.5H4',
    'M9 9l8 3-3.4 1.2L17 16.6l-1.4 1.4-3.4-3.4L11 18z',
  ],
  // A speaker with two sound waves: listen from here.
  play: [
    'M2.5 8h3.2L10 4.5v11L5.7 12H2.5z',
    'M13 7.2a3.8 3.8 0 0 1 0 5.6',
    'M15.4 4.8a7.2 7.2 0 0 1 0 10.4',
  ],
});

/**
 * An <svg> of a tool's symbol.
 * @param {string} name   a key of TOOL_ICONS
 * @returns {SVGElement}
 */
export function toolIcon(name) {
  const paths = /** @type {any} */ (TOOL_ICONS)[name] || TOOL_ICONS.draw;
  const icon = svg('svg', { class: 'tool-icon icon-' + name, viewBox: '0 0 20 20', 'aria-hidden': 'true' });
  for (const d of paths) icon.append(svg('path', { d }));
  return icon;
}
