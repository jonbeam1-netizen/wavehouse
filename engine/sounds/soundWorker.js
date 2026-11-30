// The sound worker: makes the built-in sounds and their quieter copies for high notes
// (engine/sounds/maker.js), off the page thread and off the sound thread. Messages: engine/messages.js.
import { MSG_SOUND_INIT, MSG_MAKE_SOUND, MSG_SOUND_MADE } from '../messages.js';
import { createMaker } from './maker.js';

/** @type {((id: string) => any)|null} */
let make = null;

self.onmessage = (event) => {
  const msg = event.data;
  if (!msg) return;
  if (msg.type === MSG_SOUND_INIT) {
    make = createMaker({ defs: msg.defs, wavetables: msg.wavetables, tuning: msg.tuning });
    return;
  }
  if (msg.type !== MSG_MAKE_SOUND) return;
  try {
    if (!make) throw new Error('the sound worker was not set up');
    const sound = make(String(msg.id));
    /** @type {Transferable[]} */
    const move = [];
    for (const lv of sound.levels) for (const ch of lv) move.push(ch.buffer);
    /** @type {any} */ (self).postMessage({ type: MSG_SOUND_MADE, job: msg.job, id: msg.id, sound }, move);
  } catch (err) {
    /** @type {any} */ (self).postMessage({ type: MSG_SOUND_MADE, job: msg.job, id: msg.id, sound: null, error: String(err && /** @type {any} */ (err).message ? /** @type {any} */ (err).message : err) });
  }
};
