// The sound worker: makes the built-in sounds and their quieter copies for high notes
// (engine/sounds/maker.js), off the page thread and off the sound thread. Messages: engine/messages.js.
import { MSG_SOUND_INIT, MSG_MAKE_SOUND, MSG_SOUND_MADE, MSG_MAKE_FILE_SOUND } from '../messages.js';
import { createMaker } from './maker.js';
import { readyFromPcm } from './pcm.js';

/** @type {((id: string) => any)|null} */
let make = null;
/** @type {any} data/tuning.json engine.sounds (how many levels, how many filter taps) */
let soundNumbers = {};

self.onmessage = (event) => {
  const msg = event.data;
  if (!msg) return;
  if (msg.type === MSG_SOUND_INIT) {
    make = createMaker({ defs: msg.defs, wavetables: msg.wavetables, tuning: msg.tuning });
    soundNumbers = (msg.tuning && msg.tuning.engine && msg.tuning.engine.sounds) || {};
    return;
  }
  if (msg.type !== MSG_MAKE_SOUND && msg.type !== MSG_MAKE_FILE_SOUND) return;
  try {
    if (!make) throw new Error('the sound worker was not set up');
    // A player's own sound (song format 7): its levels, made like a built-in sound's.
    const sound = msg.type === MSG_MAKE_FILE_SOUND
      ? Object.assign(readyFromPcm(msg.pcm, soundNumbers), { hash: String(msg.key) })
      : make(String(msg.id));
    /** @type {Transferable[]} */
    const move = [];
    for (const lv of sound.levels) for (const ch of lv) move.push(ch.buffer);
    /** @type {any} */ (self).postMessage({ type: MSG_SOUND_MADE, job: msg.job, id: msg.id, sound }, move);
  } catch (err) {
    /** @type {any} */ (self).postMessage({ type: MSG_SOUND_MADE, job: msg.job, id: msg.id, sound: null, error: String(err && /** @type {any} */ (err).message ? /** @type {any} */ (err).message : err) });
  }
};
