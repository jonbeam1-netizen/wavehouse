// The one save entry (build rule 10): one plain object holding the settings.
// How songs are saved is still to settle, so no song is stored here.
import { SAVE_VERSION } from './version.js';

const KEY = 'wavehouse.v' + SAVE_VERSION;

/**
 * @typedef {Object} Settings
 * @property {number} volume  master volume, 0 to 1
 * @property {boolean} muted
 */

/** @returns {Settings} */
export function defaultSettings() {
  return { volume: 0.8, muted: false };
}

/**
 * Reads the saved settings. Anything missing or broken falls back to the defaults.
 * @returns {Settings}
 */
export function loadSettings() {
  const s = defaultSettings();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw === 'object') {
      if (typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1) s.volume = raw.volume;
      if (typeof raw.muted === 'boolean') s.muted = raw.muted;
    }
  } catch (err) {
    // A broken or blocked save must never stop the game: carry on with the defaults.
  }
  return s;
}

/**
 * Writes the settings. Fails quietly when the browser blocks storage.
 * @param {Settings} settings
 * @returns {void}
 */
export function saveSettings(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ volume: settings.volume, muted: settings.muted }));
  } catch (err) {
    // Nothing to do: the setting just lasts for this visit.
  }
}
