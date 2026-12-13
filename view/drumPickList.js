// Item 146: what the pad's Drum picker lists, and in which order. Plain functions of the Defs (no
// page, no sound), shared by the picker (view/drumPicker.js) and the actions that step through it
// (appDrumPick.js), so the arrows step through exactly the order on screen.
//
// Without a search: the drum types of one kind of sound (data/sounds.json "kinds"; each type's kind
// is in its data, item 146), grouped by style (data/drumParams.json "styles": All-round, Trap, ...,
// Older sounds), the kit's own style first. With a search: every type whose name, kind or style
// holds all the words typed, grouped by kind.

/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../song/song.js').Track} Track */

/**
 * @typedef {Object} DrumPickGroup
 * @property {string} id        'style:<id>' or 'kind:<id>'
 * @property {string} caption   the style's or the kind's name
 * @property {number[]} items   drum types, as their place in Defs.drums.types
 */

/** The heading of types whose data names no kind (none in the game; the audition page's candidates). */
const OTHER = { id: '', name: 'Other' };

/**
 * The kinds of sound, in their order (data/sounds.json "kinds"), and "Other" at the end when some
 * drum type has no kind (or one not listed).
 * @param {Defs} defs
 * @returns {{id: string, name: string}[]}
 */
export function drumKinds(defs) {
  const kinds = defs.sounds && defs.sounds.kinds ? defs.sounds.kinds.slice() : [];
  const known = new Set(kinds.map((k) => k.id));
  if (defs.drums.types.some((t) => !known.has(t.kind))) kinds.push(OTHER);
  return kinds;
}

/**
 * The kind a drum type is listed under ('' = Other).
 * @param {Defs} defs
 * @param {number} index   a place in Defs.drums.types
 * @returns {string}
 */
export function kindOfType(defs, index) {
  const t = defs.drums.types[index];
  if (!t) return '';
  const kinds = defs.sounds && defs.sounds.kinds ? defs.sounds.kinds : [];
  return kinds.some((k) => k.id === t.kind) ? t.kind : '';
}

/**
 * The style of the kit a drum track was last given (its preset: a fresh kit's style, 'old' for the
 * older kits), or '' when it is not known.
 * @param {Defs} defs
 * @param {string} presetId   the track's kit (uiState.patch[trackId].id)
 * @returns {string}
 */
export function kitStyleOf(defs, presetId) {
  const kit = presetId ? defs.presets.drums.find((p) => p.id === presetId) : null;
  if (!kit) return '';
  const k = /** @type {any} */ (kit);
  return k.shelf === 'old' ? 'old' : typeof k.style === 'string' ? k.style : '';
}

/**
 * The styles in the order the picker shows them: the one given first, then the others in their
 * order, then any style a type names that the list does not.
 * @param {Defs} defs
 * @param {string} first
 * @returns {{id: string, name: string}[]}
 */
function styleOrder(defs, first) {
  const styles = (defs.drums.styles || []).slice();
  for (const t of defs.drums.types) if (!styles.some((s) => s.id === t.style)) styles.push({ id: t.style, name: t.style || 'Other' });
  const at = styles.findIndex((s) => s.id === first);
  if (at > 0) styles.unshift(styles.splice(at, 1)[0]);
  return styles;
}

/**
 * The name of a style ('Older sounds' for 'old').
 * @param {Defs} defs
 * @param {string} id
 * @returns {string}
 */
export function styleName(defs, id) {
  const s = (defs.drums.styles || []).find((x) => x.id === id);
  return s ? s.name : id;
}

/**
 * The words of a search, lower case ('' gives none).
 * @param {string} query
 * @returns {string[]}
 */
function wordsOf(query) {
  return String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * True when a drum type's name, kind or style holds every word.
 * @param {Defs} defs
 * @param {number} index
 * @param {string[]} words
 * @param {Object<string, string>} kindNames
 * @returns {boolean}
 */
function matches(defs, index, words, kindNames) {
  const t = defs.drums.types[index];
  const text = (t.name + ' ' + (kindNames[kindOfType(defs, index)] || '') + ' ' + styleName(defs, t.style)).toLowerCase();
  return words.every((w) => text.includes(w));
}

/**
 * What the picker lists: groups of drum types, and all of them in that order.
 * @param {Defs} defs
 * @param {{kind: string, query: string, firstStyle: string}} view   the kind shown, the search, the kit's style
 * @returns {{search: boolean, groups: DrumPickGroup[], order: number[]}}
 */
export function drumPickGroups(defs, view) {
  const types = defs.drums.types;
  const styles = styleOrder(defs, view.firstStyle);
  const words = wordsOf(view.query);
  const kinds = drumKinds(defs);
  /** @type {Object<string, string>} */
  const kindNames = {};
  for (const k of kinds) kindNames[k.id] = k.name;
  // Within a group: by style (in the picker's order), then in the order of the type list.
  const rank = (/** @type {number} */ i) => styles.findIndex((s) => s.id === types[i].style);
  const byStyle = (/** @type {number} */ a, /** @type {number} */ b) => rank(a) - rank(b) || a - b;
  /** @type {DrumPickGroup[]} */
  const groups = [];
  if (words.length) {
    for (const k of kinds) {
      const items = types.map((_, i) => i).filter((i) => kindOfType(defs, i) === k.id && matches(defs, i, words, kindNames)).sort(byStyle);
      if (items.length) groups.push({ id: 'kind:' + k.id, caption: k.name, items });
    }
  } else {
    for (const s of styles) {
      const items = types.map((_, i) => i).filter((i) => kindOfType(defs, i) === view.kind && types[i].style === s.id);
      if (items.length) groups.push({ id: 'style:' + s.id, caption: s.name, items });
    }
  }
  /** @type {number[]} */
  const order = [];
  for (const g of groups) order.push(...g.items);
  return { search: words.length > 0, groups, order };
}

/**
 * How many drum types each kind holds (that match the search, when one is typed), by kind id.
 * @param {Defs} defs
 * @param {string} query
 * @returns {Object<string, number>}
 */
export function drumKindCounts(defs, query) {
  const words = wordsOf(query);
  /** @type {Object<string, string>} */
  const kindNames = {};
  for (const k of drumKinds(defs)) kindNames[k.id] = k.name;
  /** @type {Object<string, number>} */
  const out = {};
  defs.drums.types.forEach((_, i) => {
    if (words.length && !matches(defs, i, words, kindNames)) return;
    const k = kindOfType(defs, i);
    out[k] = (out[k] || 0) + 1;
  });
  return out;
}

/**
 * The drum type one step before or after `current` in a list (round at the ends); the first (or
 * last) when `current` is not in it; -1 when the list is empty.
 * @param {number[]} order
 * @param {number} current
 * @param {number} dir   1 or -1
 * @returns {number}
 */
export function stepIn(order, current, dir) {
  if (!order.length) return -1;
  const at = order.indexOf(current);
  if (at < 0) return dir > 0 ? order[0] : order[order.length - 1];
  return order[(at + (dir > 0 ? 1 : order.length - 1)) % order.length];
}
