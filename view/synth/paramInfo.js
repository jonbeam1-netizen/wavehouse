// What a control is, worked out from its scope and param: its ParamDef, its value now, and a full
// name a player can read ("Osc 1 Position", "Compressor Threshold", "LFO 1 → Filter 1 Cutoff depth").
// The hint line, the control menu and appSynth.js all ask here, so they agree. Pure: it only reads
// the song and the Defs.
//
// Scopes it knows:
//   '<trackId>'              a synth or drum param of that track
//   'fx:<trackId>:<fxId>'    a param of an instrument's own effect ('on' and 'link' included)
//   'slot:<fxId>'            a param of an effect in a mixer slot, on any mixer track ('on', 'mix'
//                            'slotMix' (the slot's own "how much") and 'link' included); its name says where it sits ("Mixer 3 · slot 2 Delay Time")
//   'mix:<n>'                a mixer strip's fader, pan, mute or solo (0 = the master)
//   'track:<trackId>'        an instrument's own volume or pan (the sequencer's knobs; item 58 asks for its name)
//   'mod:<trackId>'          a route's depth (param = the route id)
//   'modcurve:<trackId>'     a route's curve
//   'len:<trackId>'          an LFO's tempo length as the band shows it (param 'lfo1.len': the length
//                            "1/32", "1/4"..., 'lfo1.tri' and 'lfo1.dot'), read from lfoN.beats

import { paramTitle, groupTitle } from './layout.js';
import { mixerLabel, RANGES, DEFAULTS } from '../../song/song.js';
import { lengthBases, lengthParts } from './lfoLength.js';

/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../widgets/dom.js').ParamDef} ParamDef */

/**
 * @typedef {Object} ParamInfo
 * @property {ParamDef} def
 * @property {number} value
 * @property {string} name            the full name
 * @property {'synth'|'drums'|'sampler'|'fx'|'slot'|'mix'|'mod'|'modcurve'|'len'} kind
 * @property {Track|null} track       the track it belongs to (null in the mixer)
 * @property {boolean} canMod         a modulation source may be routed to it
 */

/** What the sampler's param groups are called in front of a param's name (data/samplerParams.json groups). */
export const SAMPLER_GROUPS = Object.freeze({
  play: 'Play', loop: 'Loop', pitch: 'Pitch', amp: 'Volume env', menv: 'Mod env', lfo: 'LFO', filter: 'Filter', voice: 'Voices',
});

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
  if (scope.startsWith('mix:')) {
    const n = Number(scope.slice(4));
    const mt = song.mixer[n];
    if (!mt) return null;
    const where = n === 0 ? 'Master' : 'Mixer ' + n + (mt.name ? ' · ' + mt.name : '');
    if (param === 'mute' || param === 'solo') {
      const def = { id: param, name: param === 'mute' ? 'Mute' : 'Solo', kind: /** @type {'toggle'} */ ('toggle'), min: 0, max: 1, default: 0 };
      return { def, value: mt[param] ? 1 : 0, name: where + ' ' + def.name.toLowerCase(), kind: 'mix', track: null, canMod: false };
    }
    // The master's safety limiter (item 62): its switch and its ceiling (left out of the song = the default).
    if (n === 0 && (param === 'limiter' || param === 'ceiling')) {
      const ml = defs.effects.masterLimiter;
      const def = param === 'limiter' ? ml.on : ml.ceiling;
      const m0 = /** @type {any} */ (mt);
      const value = param === 'limiter' ? (m0.limiter === false ? 0 : 1) : typeof m0.ceiling === 'number' ? m0.ceiling : def.default;
      return { def, value, name: where + ' ' + def.name.toLowerCase(), kind: 'mix', track: null, canMod: false };
    }
    if (param !== 'volume' && param !== 'pan') return null;
    const r = param === 'volume' ? RANGES.volume : RANGES.pan;
    const def = { id: param, name: param === 'volume' ? 'Fader' : 'Pan', kind: /** @type {'number'} */ ('number'), min: r.min, max: r.max, default: param === 'volume' ? DEFAULTS.mixerVolume : 0, curve: 'lin', unit: '' };
    return { def, value: mt[param], name: where + ' ' + def.name.toLowerCase(), kind: 'mix', track: null, canMod: false };
  }
  if (scope.startsWith('track:')) {
    const track = song.tracks[scope.slice(6)] || null;
    if (!track || (param !== 'volume' && param !== 'pan')) return null;
    const r = param === 'volume' ? RANGES.volume : RANGES.pan;
    const def = { id: param, name: param === 'volume' ? 'Volume' : 'Pan', kind: /** @type {'number'} */ ('number'), min: r.min, max: r.max, default: param === 'volume' ? DEFAULTS.trackVolume : 0, curve: 'lin', unit: '' };
    return { def, value: track[param], name: track.name + ' ' + def.name.toLowerCase(), kind: 'mix', track, canMod: false };
  }
  if (scope.startsWith('slot:')) {
    const fxId = scope.slice(5);
    for (let n = 0; n < song.mixer.length; n++) {
      const slot = song.mixer[n].slots.findIndex((f) => !!f && f.id === fxId);
      if (slot < 0) continue;
      const fx = /** @type {any} */ (song.mixer[n].slots[slot]);
      const type = defs.effects.types[fx.type];
      if (!type) return null;
      const name = song.mixer[n].name;
      const where = (n === 0 ? mixerLabel(song, 0) : 'Mixer ' + n + (name ? ' · ' + name : '')) + ' · slot ' + (slot + 1) + ' ' + type.name;
      if (param === 'on') {
        const def = { id: 'on', name: 'On', kind: /** @type {'toggle'} */ ('toggle'), min: 0, max: 1, default: 1 };
        return { def, value: fx.on ? 1 : 0, name: where + ' on', kind: 'slot', track: null, canMod: false };
      }
      if (param === 'slotMix') {
        const def = { id: 'slotMix', name: 'How much', kind: /** @type {'number'} */ ('number'), min: 0, max: 1, default: DEFAULTS.slotMix, curve: 'lin', unit: '%' };
        return { def, value: fx.mix, name: where + ' · how much', kind: 'slot', track: null, canMod: false };
      }
      const def = type.byId[param];
      return def ? { def, value: fx.params[param], name: where + ' ' + def.name, kind: 'slot', track: null, canMod: false } : null;
    }
    return null;
  }
  if (scope.startsWith('fx:')) {
    const cut = scope.indexOf(':', 3);
    const chain = scope.slice(3, cut);
    const fxId = scope.slice(cut + 1);
    const track = song.tracks[chain] || null;
    const list = track ? track.effects : null;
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
  if (scope.startsWith('len:')) {
    // Item 134 (B2): the same defs the band's Rate knob and Tri / Dot switches are made from
    // (view/synth/modBand.js), so the knob's menu says "1/32", not a place in a list.
    const track = song.tracks[scope.slice(4)] || null;
    const m = /^(lfo\d+)\.(len|tri|dot)$/.exec(param);
    const beats = m ? defs.synth.byId[m[1] + '.beats'] : null;
    if (!track || track.kind !== 'synth' || !m || !beats || !beats.choices) return null;
    const names = beats.choices;
    const bases = lengthBases(names);
    const parts = lengthParts(names, track.params[beats.id] || 0);
    const lfo = groupTitle(m[1]);
    if (m[2] === 'len') {
      const def = { id: param, name: 'Rate', kind: /** @type {'choice'} */ ('choice'), min: 0, max: Math.max(0, bases.length - 1), default: Math.max(0, lengthParts(names, beats.default || 0).base), curve: 'lin', unit: '', choices: bases.map((x) => x.name) };
      return { def, value: parts.base, name: lfo + ' Rate', kind: 'len', track, canMod: false };
    }
    const def = { id: param, name: m[2] === 'tri' ? 'Triplet' : 'Dotted', kind: /** @type {'toggle'} */ ('toggle'), min: 0, max: 1, default: 0, curve: 'lin', unit: '' };
    return { def, value: parts.kind === m[2] ? 1 : 0, name: lfo + ' ' + def.name, kind: 'len', track, canMod: false };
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
    // A macro with a name of its own (item 134) says it whole here: under the knob it may be cut short.
    const given = track.macroNames && track.macroNames[param] ? track.macroNames[param] : '';
    return { def, value: track.params[param], name: given ? given + ' · ' + paramTitle(def) : paramTitle(def), kind: 'synth', track, canMod: !!def.mod && def.kind === 'number' };
  }
  if (track.kind === 'sampler') {
    // The sampler's params: its group in front of the name ("Loop · Loop start"). No mod routes.
    const def = defs.sampler ? defs.sampler.byId[param] : null;
    if (!def) return null;
    return { def, value: track.params[param], name: Object.prototype.hasOwnProperty.call(SAMPLER_GROUPS, def.group) ? /** @type {any} */ (SAMPLER_GROUPS)[def.group] + ' · ' + def.name : def.name, kind: 'sampler', track, canMod: false };
  }
  const def = defs.drums.byId[param];
  if (!def) return null;
  return { def, value: track.params[param], name: drumTitle(defs, def), kind: 'drums', track, canMod: false };
}
