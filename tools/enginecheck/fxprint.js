// The effects and the mixer on their own, without any instrument: the old song's effect chains
// (tools/enginecheck/oldsong.js: every effect type, a linked pump, a master chain) are fed test
// signals made here, run through the real EffectChain, TrackStrip and MasterStage in small blocks
// the way the sound thread does it, and the result is fingerprinted.
//
// fxprint.recorded.json holds that fingerprint as the effect code of commit f07887a made it,
// before the mixer and effects round added settings. Same fingerprint now = the effects and the
// mixer treat an old song exactly as they did, bit for bit. Because no synth and no drum machine
// is involved, a change to an instrument cannot make this check fail (the whole-song check next
// to it can: it hears everything).
//
// The test signals use only plain arithmetic (a counting noise maker, straight-line waves), so
// they are the same on every PC.

import { fingerprint } from './oldsong.js';
import { slotEffects } from '../../song/song.js';

/** @typedef {import('../../song/song.js').Song} Song */

/** Seconds of sound, and the rate and tempo it is made at. */
export const FX_SECONDS = 4;
const RATE = 48000;

/**
 * The code under test: the classes of engine/dsp (today's, or an older copy when recording).
 * @typedef {Object} FxCode
 * @property {any} EffectChain
 * @property {any} TrackStrip
 * @property {any} MasterStage
 * @property {any} SynthShared   only for the numbers the filter effect needs (its filterContext)
 */

/**
 * Test signals, one stereo pair per track of the old song.
 * @param {number} frames
 * @returns {Object<string, Float32Array[]>}
 */
function signals(frames) {
  const bassL = new Float32Array(frames), bassR = new Float32Array(frames);
  const keysL = new Float32Array(frames), keysR = new Float32Array(frames);
  const drumL = new Float32Array(frames), drumR = new Float32Array(frames);
  let seed = 12345;
  /** @returns {number} -1..1, from a counting noise maker (whole numbers only) */
  const noise = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed / 0x40000000 - 1;
  };
  /**
   * A triangle wave from a phase 0..1.
   * @param {number} ph
   * @returns {number}
   */
  const tri = (ph) => (ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph);
  const half = RATE / 2;
  let bassPh = 0, k1 = 0, k2 = 0.25, k3 = 0.5;
  let bassEnv = 0, drumEnv = 0, keysEnv = 0;
  for (let i = 0; i < frames; i++) {
    // Bass: a saw note every half second, dying away.
    if (i % half === 0) bassEnv = 0.6;
    bassPh += 55 / RATE; if (bassPh >= 1) bassPh -= 1;
    const b = (2 * bassPh - 1) * bassEnv;
    bassEnv *= 0.99992;
    bassL[i] = b; bassR[i] = b * 0.9;
    // Keys: three triangle waves, a little different left and right, swelling every two seconds.
    if (i % (RATE * 2) === 0) keysEnv = 0;
    keysEnv += (0.25 - keysEnv) * 0.0002;
    k1 += 261.63 / RATE; if (k1 >= 1) k1 -= 1;
    k2 += 329.63 / RATE; if (k2 >= 1) k2 -= 1;
    k3 += 392 / RATE; if (k3 >= 1) k3 -= 1;
    keysL[i] = (tri(k1) + tri(k2) * 0.7 + tri(k3) * 0.4) * keysEnv;
    keysR[i] = (tri(k1) * 0.6 + tri(k2) + tri(k3) * 0.8) * keysEnv;
    // Drums: a burst of noise every quarter second.
    if (i % (RATE / 4) === 0) drumEnv = (i % half === 0) ? 0.9 : 0.4;
    const n = noise() * drumEnv;
    drumEnv *= 0.9993;
    drumL[i] = n; drumR[i] = n;
  }
  return { bass: [bassL, bassR], keys: [keysL, keysR], drums: [drumL, drumR] };
}

/**
 * Runs the song's effect chains and mixer over the test signals.
 * @param {FxCode} code
 * @param {Song} song       the old song's music as a song of today's format (oldsong.js sameSongNow), opened (cleanSong)
 * @param {any} numbers     data/tuning.json "engine"
 * @returns {import('./oldsong.js').Fingerprint}
 */
export function fxFingerprint(code, song, numbers) {
  const frames = FX_SECONDS * RATE;
  const block = numbers.modBlock;
  const input = signals(frames);
  const shared = new code.SynthShared(RATE, numbers, 1);
  const env = { sampleRate: RATE, block, fx: numbers.fx, filterContext: shared.filterContext };
  const ids = song.trackOrder.filter((id) => input[id]);
  /** @type {Object<string, number>} */
  const level = {};
  /** @type {Object<string, number>} */
  const levelNow = {};
  const strips = ids.map((id) => {
    const strip = new code.TrackStrip(env, numbers.trackFadeMs);
    strip.set(song.tracks[id], false, true);
    level[id] = 0;
    return strip;
  });
  const master = new code.MasterStage(env, numbers.trackFadeMs, numbers.limiter);
  // Since song format 5 the master is mixer track 0: its volume, and its slots in order.
  master.set(song.mixer[0].volume, slotEffects(song.mixer[0]));
  master.volume = master.goal;
  const sps = (song.bpm / 15) / RATE;
  const ctx = { bpm: song.bpm, beatStep: 0, stepsPerSample: sps, levelOf: (/** @type {string} */ id) => level[id] || 0 };
  const tL = new Float32Array(block), tR = new Float32Array(block);
  const mL = new Float32Array(block), mR = new Float32Array(block);
  const outL = new Float32Array(frames), outR = new Float32Array(frames);
  for (let at = 0; at < frames; at += block) {
    const n = Math.min(block, frames - at);
    ctx.beatStep = at * sps;
    mL.fill(0); mR.fill(0);
    ids.forEach((id, k) => {
      const src = input[id];
      for (let i = 0; i < n; i++) { tL[i] = src[0][at + i]; tR[i] = src[1][at + i]; }
      const strip = strips[k];
      if (!strip.chain.empty()) strip.chain.process(tL, tR, n, ctx);
      let peak = 0;
      for (let i = 0; i < n; i++) { peak = Math.max(peak, Math.abs(tL[i]), Math.abs(tR[i])); }
      levelNow[id] = peak;
      strip.mix(tL, tR, n, mL, mR, 0);
    });
    // What each track made in this small block is what a linked effect hears in the next.
    for (const id of ids) level[id] = levelNow[id];
    master.process(mL, mR, 0, n, ctx);
    for (let i = 0; i < n; i++) { outL[at + i] = mL[i]; outR[at + i] = mR[i]; }
  }
  return fingerprint(/** @type {any} */ ({
    sampleRate: RATE, length: frames,
    getChannelData: (/** @type {number} */ ch) => (ch === 0 ? outL : outR),
  }));
}
