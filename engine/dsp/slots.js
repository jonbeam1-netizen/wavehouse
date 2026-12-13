// Where each synth param sits in the typed arrays (see paramMap.js), looked up once by name so the
// voice code reads plain numbers. How many envelopes, LFOs and macros there are comes from the data
// (Defs), not from here. If a param id the engine needs is missing from data/synthParams.json, the
// sound thread says so at once (paramMap.slot throws) instead of making a silent synth.
import { slot } from './paramMap.js';

/** @typedef {import('./paramMap.js').ParamMap} ParamMap */

export const OSC_COUNT = 3;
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
 * @property {number} uniMode    these and the ones below are -1 when the data file does not have them
 * @property {number} uniRange
 * @property {number} uniBias
 * @property {number} warp2
 * @property {number} warp2Amt
 * @property {number} ringMode
 * @property {number} ringFrom
 * @property {number} ringAmt
 * @property {number} posSpread  each unison copy at its own table position (batch 5b)
 * @property {number} keytrack   0 = the oscillator plays one fixed pitch whatever the key (batch 5b)
 */

/**
 * @typedef {Object} Slots
 * @property {OscSlots[]} osc
 * @property {{on: number, shape: number, octave: number, level: number, pan: number, out: number}} sub
 * @property {{on: number, level: number, color: number, width: number, out: number}} noise
 * @property {{on: number, type: number, cutoff: number, res: number, drive: number, key: number, mix: number, extra: number}[]} filter
 * @property {number} routing
 * @property {{attack: number, hold: number, decay: number, sustain: number, release: number, attackCurve: number, decayCurve: number, releaseCurve: number, loop: number,
 *             sync: number, attackBeats: number, holdBeats: number, decayBeats: number, releaseBeats: number, retrig: number}[]} env
 *           sync ... retrig: item 134 (stage times as note lengths, restart in legato); -1 when the data does not have them
 * @property {{rate: number, sync: number, beats: number, mode: number, phase: number, rise: number, delay: number, smooth: number, polarity: number, shared: number,
 *             anchor: number, dir: number, loopStart: number, beatTimes: number, delayBeats: number, riseBeats: number}[]} lfo
 *           anchor ... riseBeats: item 134 (bar lock, direction, loop-back, Delay and Rise as note lengths); -1 when the data does not have them
 * @property {{kind: number, sync: number, beats: number, each: number, rate: number}[]} rnd   the random sources (rnd1, rnd2...), as many as the data has
 * @property {number[]} macro
 * @property {{mode: number, voices: number, glide: number, velocity: number, level: number, glideMode: number, glideCurve: number, ampEnv: number, quality: number, bendRange: number}} voice
 * @property {string[]} sourceIds   mod source ids in Defs order (the order the voice keeps their values)
 * @property {number[]} srcEnv      where each envelope's value sits among the sources (-1: not a source)
 * @property {number[]} srcLfo
 * @property {number[]} srcMacro
 * @property {number} srcVel
 * @property {number} srcNote
 * @property {number} srcRand
 * @property {number} srcRand2     the second per-note random value
 * @property {number[]} srcRnd     the random sources
 * @property {number} srcBend      a MIDI keyboard's pitch bend (-1..1; item 57)
 * @property {number} srcModWheel  a MIDI keyboard's mod wheel (0..1; item 57)
 * @property {number[]} srcCurve    the drawn curves' sources (song format 13), by place in Defs.synth.curves (-1: not a source)
 * @property {number[]} curveNote   1 when that curve reads the key (note 0..127), 0 when it reads the velocity
 */

/**
 * @param {ParamMap} map
 * @param {{sources: {id: string}[], lfoCount: number, macroCount: number, curves?: {source: string, input: string}[]}} synth   Defs.synth
 * @returns {Slots}
 */
export function makeSlots(map, synth) {
  /** @param {string} id @returns {number} */
  const s = (id) => slot(map, id);
  /** @param {string} id @returns {number} an optional param: -1 when the data does not have it */
  const opt = (id) => (map.index[id] === undefined ? -1 : map.index[id]);
  /** @type {OscSlots[]} */
  const osc = [];
  for (let o = 1; o <= OSC_COUNT; o++) {
    const p = 'osc' + o + '.';
    osc.push({
      on: s(p + 'on'), table: s(p + 'table'), pos: s(p + 'pos'), level: s(p + 'level'), pan: s(p + 'pan'),
      octave: s(p + 'octave'), semi: s(p + 'semi'), fine: s(p + 'fine'), unison: s(p + 'unison'),
      detune: s(p + 'detune'), blend: s(p + 'blend'), width: s(p + 'width'), phase: s(p + 'phase'),
      random: s(p + 'random'), warp: s(p + 'warp'), warpAmt: s(p + 'warpAmt'), fmFrom: s(p + 'fmFrom'), out: s(p + 'out'),
      uniMode: opt(p + 'uniMode'), uniRange: opt(p + 'uniRange'), uniBias: opt(p + 'uniBias'),
      warp2: opt(p + 'warp2'), warp2Amt: opt(p + 'warp2Amt'),
      ringMode: opt(p + 'ringMode'), ringFrom: opt(p + 'ringFrom'), ringAmt: opt(p + 'ringAmt'),
      posSpread: opt(p + 'posSpread'), keytrack: opt(p + 'keytrack'),
    });
  }
  const filter = [];
  for (let f = 1; f <= 2; f++) {
    const p = 'filter' + f + '.';
    filter.push({ on: s(p + 'on'), type: s(p + 'type'), cutoff: s(p + 'cutoff'), res: s(p + 'res'), drive: s(p + 'drive'), key: s(p + 'key'), mix: s(p + 'mix'), extra: opt(p + 'extra') });
  }
  // As many envelopes as the data file has (env1 is always the volume).
  const env = [];
  for (let e = 1; map.index['env' + e + '.attack'] !== undefined; e++) {
    const p = 'env' + e + '.';
    env.push({
      attack: s(p + 'attack'), hold: s(p + 'hold'), decay: s(p + 'decay'), sustain: s(p + 'sustain'), release: s(p + 'release'),
      attackCurve: s(p + 'attackCurve'), decayCurve: s(p + 'decayCurve'), releaseCurve: s(p + 'releaseCurve'),
      loop: opt(p + 'loop'),
      sync: opt(p + 'sync'), attackBeats: opt(p + 'attackBeats'), holdBeats: opt(p + 'holdBeats'), decayBeats: opt(p + 'decayBeats'),
      releaseBeats: opt(p + 'releaseBeats'), retrig: opt(p + 'retrig'),
    });
  }
  const lfo = [];
  for (let l = 1; l <= synth.lfoCount; l++) {
    const p = 'lfo' + l + '.';
    lfo.push({
      rate: s(p + 'rate'), sync: s(p + 'sync'), beats: s(p + 'beats'), mode: s(p + 'mode'), phase: s(p + 'phase'),
      rise: s(p + 'rise'), delay: opt(p + 'delay'), smooth: opt(p + 'smooth'), polarity: s(p + 'polarity'),
      shared: opt(p + 'shared'),
      anchor: opt(p + 'anchor'), dir: opt(p + 'dir'), loopStart: opt(p + 'loopStart'), beatTimes: opt(p + 'beatTimes'),
      delayBeats: opt(p + 'delayBeats'), riseBeats: opt(p + 'riseBeats'),
    });
  }
  // As many random sources as the data file has.
  const rnd = [];
  for (let r = 1; map.index['rnd' + r + '.kind'] !== undefined; r++) {
    const p = 'rnd' + r + '.';
    rnd.push({ kind: s(p + 'kind'), sync: s(p + 'sync'), beats: s(p + 'beats'), each: s(p + 'each'), rate: s(p + 'rate') });
  }
  const macro = [];
  for (let m = 1; m <= synth.macroCount; m++) macro.push(s('macro' + m));
  const sourceIds = synth.sources.map((x) => x.id);
  /** @param {string} id @returns {number} */
  const src = (id) => sourceIds.indexOf(id);
  return {
    osc,
    sub: { on: s('sub.on'), shape: s('sub.shape'), octave: s('sub.octave'), level: s('sub.level'), pan: s('sub.pan'), out: s('sub.out') },
    noise: { on: s('noise.on'), level: s('noise.level'), color: s('noise.color'), width: s('noise.width'), out: s('noise.out') },
    filter,
    routing: s('filters.routing'),
    env,
    lfo,
    rnd,
    macro,
    voice: {
      mode: s('voice.mode'), voices: s('voice.voices'), glide: s('voice.glide'), velocity: s('voice.velocity'), level: s('voice.level'),
      glideMode: opt('voice.glideMode'), glideCurve: opt('voice.glideCurve'), ampEnv: opt('voice.ampEnv'), quality: opt('voice.quality'),
      bendRange: opt('voice.bendRange'),
    },
    sourceIds,
    srcEnv: env.map((_, i) => src('env' + (i + 1))),
    srcLfo: lfo.map((_, i) => src('lfo' + (i + 1))),
    srcMacro: macro.map((_, i) => src('macro' + (i + 1))),
    srcVel: src('vel'),
    srcNote: src('note'),
    srcRand: src('rand'),
    srcRand2: src('rand2'),
    srcRnd: rnd.map((_, i) => src('rnd' + (i + 1))),
    srcBend: src('bend'),
    srcModWheel: src('modwheel'),
    srcCurve: (synth.curves || []).map((c) => src(c.source)),
    curveNote: (synth.curves || []).map((c) => (c.input === 'note' ? 1 : 0)),
  };
}
