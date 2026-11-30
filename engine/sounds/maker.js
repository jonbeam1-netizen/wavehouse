// Makes a built-in sound ready for the sound bank: rendered (engine/sounds/builtin.js), its quieter
// copies for high notes added (engine/sounds/levels.js), and its fingerprint. Used by the sound
// worker (engine/sounds/soundWorker.js), and by the page when module workers are missing.
import { makeBuiltin } from './builtin.js';
import { buildLevels, soundHash } from './levels.js';
import { buildTable } from '../tables/builder.js';

/**
 * A sound ready to hand to the bank (MSG_SOUND_ADD carries it).
 * @typedef {Object} ReadySound
 * @property {number} rate
 * @property {number} peak
 * @property {string} hash
 * @property {Float32Array[][]} levels   levels[0] = the sound's own channels
 */

/**
 * @param {{defs: any, wavetables: any, tuning: any}} setup   the Defs, data/wavetables.json, data/tuning.json
 * @returns {(id: string) => ReadySound}   throws for an id the data does not have
 */
export function createMaker(setup) {
  /** @type {Map<number, any>} */
  const tables = new Map();
  /** @type {any} */
  let sub = null;
  /**
   * @param {number} index
   * @returns {any}
   */
  const tableAt = (index) => {
    if (!tables.has(index)) {
      const recipe = (setup.wavetables.tables || [])[index];
      tables.set(index, recipe ? buildTable(recipe, setup.tuning.tables) : null);
    }
    return tables.get(index);
  };
  return (id) => {
    const def = setup.defs.sounds && Object.prototype.hasOwnProperty.call(setup.defs.sounds.byId, id) ? setup.defs.sounds.byId[id] : null;
    if (!def) throw new Error('no built-in sound ' + id);
    if (!sub && setup.wavetables.sub) sub = buildTable(setup.wavetables.sub, setup.tuning.tables);
    const made = makeBuiltin(def, { defs: setup.defs, numbers: setup.tuning.engine, tableAt, sub });
    const sn = setup.tuning.engine.sounds || {};
    const levels = buildLevels(made.channels, sn.levels || 5, sn.levelTaps || 47);
    return { rate: made.rate, peak: made.peak, hash: soundHash(made), levels };
  };
}
