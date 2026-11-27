// Where each synth param sits in the typed arrays (see paramMap.js), looked up once by name so the
// voice code reads plain numbers. If a param id here is missing from data/synthParams.json, the
// sound thread says so at once (paramMap.slot throws) instead of making a silent synth.
import { slot } from './paramMap.js';

/** @typedef {import('./paramMap.js').ParamMap} ParamMap */

/** Modulation sources, in the order the voice keeps their values. */
export const SOURCE_IDS = ['env1', 'env2', 'env3', 'lfo1', 'lfo2', 'lfo3', 'lfo4',
  'macro1', 'macro2', 'macro3', 'macro4', 'vel', 'note', 'rand'];
export const SRC_ENV = 0;
export const SRC_LFO = 3;
export const SRC_MACRO = 7;
export const SRC_VEL = 11;
export const SRC_NOTE = 12;
export const SRC_RAND = 13;

export const OSC_COUNT = 3;
export const ENV_COUNT = 3;
export const LFO_COUNT = 4;
export const MACRO_COUNT = 4;
export const MAX_UNISON = 16;

/**
 * @typedef {Object} OscSlots
 * @property {number} on
 * @property {number} table
 * @property {number} pos
 * @property {number} level
 * @property {number} pan
 * @property {number} octave
 * @property {number} semi
 * @property {number} fine
 * @property {number} unison
 * @property {number} detune
 * @property {number} blend
 * @property {number} width
 * @property {number} phase
 * @property {number} random
 * @property {number} warp
 * @property {number} warpAmt
 * @property {number} fmFrom
 * @property {number} out
 */

/**
 * @typedef {Object} Slots
 * @property {OscSlots[]} osc
 * @property {{on: number, shape: number, octave: number, level: number, pan: number, out: number}} sub
 * @property {{on: number, level: number, color: number, width: number, out: number}} noise
 * @property {{on: number, type: number, cutoff: number, res: number, drive: number, key: number, mix: number}[]} filter
 * @property {number} routing
 * @property {{attack: number, hold: number, decay: number, sustain: number, release: number, attackCurve: number, decayCurve: number, releaseCurve: number}[]} env
 * @property {{rate: number, sync: number, beats: number, mode: number, phase: number, rise: number, polarity: number}[]} lfo
 * @property {number[]} macro
 * @property {{mode: number, voices: number, glide: number, velocity: number, level: number}} voice
 */

/**
 * @param {ParamMap} map
 * @returns {Slots}
 */
export function makeSlots(map) {
  /** @param {string} id @returns {number} */
  const s = (id) => slot(map, id);
  /** @type {OscSlots[]} */
  const osc = [];
  for (let o = 1; o <= OSC_COUNT; o++) {
    const p = 'osc' + o + '.';
    osc.push({
      on: s(p + 'on'), table: s(p + 'table'), pos: s(p + 'pos'), level: s(p + 'level'), pan: s(p + 'pan'),
      octave: s(p + 'octave'), semi: s(p + 'semi'), fine: s(p + 'fine'), unison: s(p + 'unison'),
      detune: s(p + 'detune'), blend: s(p + 'blend'), width: s(p + 'width'), phase: s(p + 'phase'),
      random: s(p + 'random'), warp: s(p + 'warp'), warpAmt: s(p + 'warpAmt'), fmFrom: s(p + 'fmFrom'), out: s(p + 'out'),
    });
  }
  const filter = [];
  for (let f = 1; f <= 2; f++) {
    const p = 'filter' + f + '.';
    filter.push({ on: s(p + 'on'), type: s(p + 'type'), cutoff: s(p + 'cutoff'), res: s(p + 'res'), drive: s(p + 'drive'), key: s(p + 'key'), mix: s(p + 'mix') });
  }
  const env = [];
  for (let e = 1; e <= ENV_COUNT; e++) {
    const p = 'env' + e + '.';
    env.push({
      attack: s(p + 'attack'), hold: s(p + 'hold'), decay: s(p + 'decay'), sustain: s(p + 'sustain'), release: s(p + 'release'),
      attackCurve: s(p + 'attackCurve'), decayCurve: s(p + 'decayCurve'), releaseCurve: s(p + 'releaseCurve'),
    });
  }
  const lfo = [];
  for (let l = 1; l <= LFO_COUNT; l++) {
    const p = 'lfo' + l + '.';
    lfo.push({ rate: s(p + 'rate'), sync: s(p + 'sync'), beats: s(p + 'beats'), mode: s(p + 'mode'), phase: s(p + 'phase'), rise: s(p + 'rise'), polarity: s(p + 'polarity') });
  }
  const macro = [];
  for (let m = 1; m <= MACRO_COUNT; m++) macro.push(s('macro' + m));
  return {
    osc,
    sub: { on: s('sub.on'), shape: s('sub.shape'), octave: s('sub.octave'), level: s('sub.level'), pan: s('sub.pan'), out: s('sub.out') },
    noise: { on: s('noise.on'), level: s('noise.level'), color: s('noise.color'), width: s('noise.width'), out: s('noise.out') },
    filter,
    routing: s('filters.routing'),
    env,
    lfo,
    macro,
    voice: { mode: s('voice.mode'), voices: s('voice.voices'), glide: s('voice.glide'), velocity: s('voice.velocity'), level: s('voice.level') },
  };
}
