// A helper for setting preset levels by measurement (used by hand from a check page's console;
// nothing in the game imports it). It measures every preset and kit and says what each one's own
// volume should be to land on its target loudness (audit.js TARGETS).
import { presetLoudness, kitLoudness, valueOf, TARGETS } from './audit.js';

/**
 * @param {import('../../engine/engine.js').Engine} engine
 * @param {import('../../song/song.js').Defs} defs
 * @returns {Promise<{rows: string[], levels: Object<string, number>}>}
 */
export async function suggestLevels(engine, defs) {
  /** @type {string[]} */
  const rows = [];
  /** @type {Object<string, number>} */
  const levels = {};
  for (const p of defs.presets.synth) {
    const m = await presetLoudness(engine, defs, p);
    const lvl = valueOf(defs, p, 'voice.level');
    const target = /** @type {any} */ (TARGETS)[p.tag];
    const want = lvl * Math.pow(10, (target - m.single) / 20);
    levels[p.id] = Math.round(Math.min(1, want) * 1000) / 1000;
    rows.push(p.id + ' (' + p.tag + ') single ' + m.single.toFixed(1) + ', chord ' + m.chord.toFixed(1) + ', peak ' + m.peak.toFixed(1) + ', level ' + lvl + ' -> ' + want.toFixed(3));
  }
  for (const k of defs.presets.drums) {
    const m = await kitLoudness(engine, defs, k);
    const vol = k.params['kit.volume'] !== undefined ? k.params['kit.volume'] : defs.drums.byId['kit.volume'].default;
    const want = vol * Math.pow(10, (TARGETS.kick - m.kick) / 20);
    levels['kit:' + k.id] = Math.round(Math.min(1, want) * 1000) / 1000;
    rows.push(k.id + ' beat ' + m.beat.toFixed(1) + ', peak ' + m.peak.toFixed(1) + ', kick ' + m.kick.toFixed(1) + ', volume ' + vol + ' -> ' + want.toFixed(3));
  }
  return { rows, levels };
}
