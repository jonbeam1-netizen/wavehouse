// What a control is, worked out from its scope and param: its ParamDef, its value now, and a full
// name a player can read ("Osc 1 Position", "Compressor Threshold", "LFO 1 → Filter 1 Cutoff depth").
// The hint line, the control menu and appSynth.js all ask here, so they agree. Pure: it only reads
// the song and the Defs.
//
// Scopes it knows:
//   '<trackId>'              a synth or drum param of that track
//   'fx:<chain>:<fxId>'      a param of an effect ('on' and 'link' included)
//   'mod:<trackId>'          a route's depth (param = the route id)
//   'modcurve:<trackId>'     a route's curve

import { paramTitle } from './layout.js';
import { slotEffects } from '../../song/song.js';

/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../widgets/dom.js').ParamDef} ParamDef */

/**
 * @typedef {Object} ParamInfo
 * @property {ParamDef} def
 * @property {number} value
 * @property {string} name            the full name
 * @property {'synth'|'drums'|'fx'|'mod'|'modcurve'} kind
 * @property {Track|null} track       the track it belongs to (null on the master's effects)
 * @property {boolean} canMod         a modulation source may be routed to it
 */

/** The def of a route's depth and of its curve (they are not in the Defs). */
const DEPTH_DEF = { id: '', name: 'Depth', kind: /** @type {'number'} */ ('number'), min: -1, max: 1, default: 0, curve: 'lin', unit: '%' };
const CURVE_DEF = { id: '', name: 'Curve', kind: /** @type {'number'} */ ('number'), min: -1, max: 1, default: 0, curve: 'lin', unit: '' };

/**
 * A source's name.
 * @param {Defs} defs
 * @param {string} id
 * @returns {string}
 */
export function sourceName(defs, id) {
  const s = defs.synth.sources.find((x) => x.id === id);
  return s ? s.name : id;
}

/**
 * A drum param's full name: "Kick Tune", or the kit param's own name.
 * @param {Defs} defs
 * @param {ParamDef} def
 * @returns {string}
 */
function drumTitle(defs, def) {
  const pad = defs.drums.pads.find((p) => p.id === def.group);
  return pad ? pad.name + ' ' + def.name : def.name;
}

/**
 * @param {Song} song
 * @param {Defs} defs
 * @param {string} scope
 * @param {string} param
 * @returns {ParamInfo|null} null when the scope is not one of the ones above, or the thing is gone
 */
export function paramInfo(song, defs, scope, param) {
  if (scope.startsWith('fx:')) {
    const cut = scope.indexOf(':', 3);
    const chain = scope.slice(3, cut);
    const fxId = scope.slice(cut + 1);
    const track = chain === 'master' ? null : song.tracks[chain] || null;
    // 'master' = the master's mixer slots (stage 2a: the rack shows them as one list).
    const list = chain === 'master' ? slotEffects(song.mixer[0]) : track ? track.effects : null;
    const fx = list ? list.find((f) => f.id === fxId) : null;
    const type = fx ? defs.effects.types[fx.type] : null;
    if (!fx || !type) return null;
    if (param === 'on') {
      const def = { id: 'on', name: 'On', kind: /** @type {'toggle'} */ ('toggle'), min: 0, max: 1, default: 1 };
      return { def, value: fx.on ? 1 : 0, name: type.name + ' on', kind: 'fx', track, canMod: false };
    }
    const def = type.byId[param];
    if (!def) return null;
    return { def, value: fx.params[param], name: type.name + ' ' + def.name, kind: 'fx', track, canMod: false };
  }
  if (scope.startsWith('mod:') || scope.startsWith('modcurve:')) {
    const curve = scope.startsWith('modcurve:');
    const track = song.tracks[scope.slice(scope.indexOf(':') + 1)] || null;
    const m = track ? track.mods.find((x) => x.id === param) : null;
    if (!track || !m) return null;
    const target = defs.synth.byId[m.target];
    const route = sourceName(defs, m.source) + ' → ' + (target ? paramTitle(target) : m.target);
    return {
      def: Object.assign({}, curve ? CURVE_DEF : DEPTH_DEF, { id: param }),
      value: curve ? m.curve || 0 : m.amount,
      name: route + (curve ? ' curve' : ' depth'),
      kind: curve ? 'modcurve' : 'mod', track, canMod: false,
    };
  }
  const track = song.tracks[scope];
  if (!track) return null;
  if (track.kind === 'synth') {
    const def = defs.synth.byId[param];
    if (!def) return null;
    return { def, value: track.params[param], name: paramTitle(def), kind: 'synth', track, canMod: !!def.mod && def.kind === 'number' };
  }
  const def = defs.drums.byId[param];
  if (!def) return null;
  return { def, value: track.params[param], name: drumTitle(defs, def), kind: 'drums', track, canMod: false };
}
