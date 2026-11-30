// The cap of a knob: the part a hand would hold, and its pointer mark. It is the one piece of a
// knob that is only looks. The value arc, the modulation ring, the live dot, the hit areas and
// everything the input layer reads live in knob.js and do not know how the cap is drawn.
//
// THE SEAM FOR THEMES. A later theme that brings its own knob art (a drawn style, or a picture
// of a cap) replaces only what this file builds:
//   createKnobCap(geometry) -> { el, turn(degrees) }
//     el      one SVG group, drawn inside the knob's 48 x 48 box, centred on (24, 24), no larger
//             than geometry.capR. It must not take the pointer (knob.js listens on nothing; the
//             whole knob element is the control).
//     turn    called with the knob's angle in degrees (0 = straight up, clockwise, from -135 to
//             +135). Whatever should follow the hand turns here: the pointer mark, or a whole cap
//             picture with its mark painted on.
// The cap has two layers, so a picture cap can keep its light fixed while the mark turns:
//   .knob-cap-still   does not turn (the body, its edge, the shine)
//   .knob-cap-turn    turns with the value (the pointer mark)
// Sizes come from the theme (data/themes/default.json, group "Knob shape"): knob-cap-r,
// knob-arc-r, knob-ring-r, all in 48ths of the knob's width, read when a knob is built.

import { svg } from './dom.js';

/**
 * Where the parts of a knob sit, in the knob's own 48 x 48 box.
 * @typedef {Object} KnobGeometry
 * @property {number} c       the centre (24)
 * @property {number} capR    radius of the cap
 * @property {number} arcR    radius of the value arc
 * @property {number} ringR   radius of the modulation ring
 */

/**
 * Builds the default cap: a flat round body with a soft shine and a line for a pointer.
 * @param {KnobGeometry} g
 * @returns {{el: SVGElement, turn: (degrees: number) => void}}
 */
export function createKnobCap(g) {
  const el = svg('g', { class: 'knob-cap' });
  const still = svg('g', { class: 'knob-cap-still' });
  still.append(
    svg('circle', { class: 'knob-body', cx: g.c, cy: g.c, r: g.capR }),
    svg('circle', { class: 'knob-shine', cx: g.c, cy: g.c - g.capR * 0.28, r: Math.max(1, g.capR - 4) }),
  );
  const turning = svg('g', { class: 'knob-cap-turn' });
  // The mark is drawn pointing straight up; turn() swings the whole layer.
  turning.append(svg('line', { class: 'knob-pointer', x1: g.c, y1: g.c - 4.5, x2: g.c, y2: g.c - (g.capR - 1.6) }));
  el.append(still, turning);
  let shown = NaN;
  return {
    el,
    turn(degrees) {
      const d = Math.round(degrees * 10) / 10;
      if (d === shown) return;
      shown = d;
      turning.setAttribute('transform', 'rotate(' + d + ' ' + g.c + ' ' + g.c + ')');
    },
  };
}
