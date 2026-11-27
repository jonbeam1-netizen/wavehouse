// How the synth panel turns the param list into sections, without knowing any range or choice
// list: params are grouped by the part of their id before the dot (ParamDef.group), in the order
// of data/synthParams.json, and each group becomes a section. Only the kinds of section (oscillator,
// filter, envelope, LFO...) are known here, by the letters of the group name, so a new oscillator
// or envelope in the data file shows up on its own.

/** @typedef {import('../widgets/dom.js').ParamDef} ParamDef */

/**
 * @typedef {Object} Group
 * @property {string} id          e.g. 'osc1', 'filters', 'macros'
 * @property {string} kind        the letters: 'osc', 'sub', 'noise', 'filter', 'filters', 'env', 'lfo', 'macros', 'voice', or anything else
 * @property {number} index       the number after the letters (1 based), 0 when none
 * @property {ParamDef[]} params  in file order
 */

/**
 * The param groups in file order.
 * @param {ParamDef[]} params
 * @returns {Group[]}
 */
export function groupParams(params) {
  /** @type {Group[]} */
  const out = [];
  /** @type {Object<string, Group>} */
  const byId = {};
  for (const def of params) {
    const id = def.group || def.id.split('.')[0];
    let g = byId[id];
    if (!g) {
      const m = /^([a-z]+)(\d*)$/i.exec(id);
      g = { id, kind: m ? m[1].toLowerCase() : id, index: m && m[2] ? Number(m[2]) : 0, params: [] };
      byId[id] = g;
      out.push(g);
    }
    g.params.push(def);
  }
  return out;
}

/**
 * A group's name as shown: 'osc1' -> 'Osc 1', 'lfo2' -> 'LFO 2', 'filters' -> 'Filters'.
 * @param {string} groupId
 * @returns {string}
 */
export function groupTitle(groupId) {
  const m = /^([a-z]+)(\d*)$/i.exec(groupId);
  if (!m) return groupId;
  const word = m[1].toLowerCase() === 'lfo' ? 'LFO' : m[1][0].toUpperCase() + m[1].slice(1);
  return m[2] ? word + ' ' + m[2] : word;
}

/**
 * A param's full name for lists (the matrix): 'Filter 1 Cutoff', 'Macro 1'.
 * @param {ParamDef} def
 * @returns {string}
 */
export function paramTitle(def) {
  const g = groupTitle(def.group || '');
  if (!def.group || def.name.toLowerCase().startsWith(g.toLowerCase().replace(/s$/, ''))) return def.name;
  return g + ' ' + def.name;
}

/**
 * The part of a param id after the group, e.g. 'osc1.table' -> 'table'.
 * @param {ParamDef} def
 * @returns {string}
 */
export function leaf(def) {
  const i = def.id.indexOf('.');
  return i >= 0 ? def.id.slice(i + 1) : def.id;
}
