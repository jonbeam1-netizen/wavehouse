// Where the game starts. It joins the parts: settings, the sound engine, the input layer and the screen.
// Each part does one job (build rule 3); this file only passes things between them.
import { GAME_NAME, PLAYTEST, PLAYTEST_DATE } from './version.js';
import { loadSettings, saveSettings } from './save.js';
import { Engine } from './engine/engine.js';
import { startInput } from './input/input.js';
import { ACTION_TOGGLE_MUTE, ACTION_PLAY_TEST_NOTE } from './input/actions.js';
import { createTitleScreen } from './view/titleScreen.js';

/** @typedef {import('./engine/messages.js').TestNote} TestNote */

/**
 * Reads the tuning numbers (build rule 6: numbers live in data files).
 * @returns {Promise<{testNote: TestNote}>}
 */
async function loadTuning() {
  const response = await fetch(new URL('./data/tuning.json', import.meta.url));
  if (!response.ok) throw new Error('data/tuning.json could not be read');
  return response.json();
}

/** @returns {Promise<void>} */
async function boot() {
  const root = document.getElementById('game');
  if (!root) return;

  // ?mute=1 in the address keeps this visit silent from the first moment (build rule 12).
  // It is not saved, so a normal visit afterwards uses the saved setting again.
  const mutedByAddress = new URLSearchParams(location.search).get('mute') === '1';
  const settings = loadSettings();
  const tuning = await loadTuning();

  const engine = new Engine({ muted: mutedByAddress || settings.muted, volume: settings.volume });
  const title = createTitleScreen(root, { name: GAME_NAME, playtest: PLAYTEST, date: PLAYTEST_DATE });

  /** @returns {void} */
  const draw = () => title.update({ mutedByAddress, engine: engine.info() });
  engine.onChange = draw;
  draw();

  startInput(root, (action) => {
    if (action === ACTION_TOGGLE_MUTE) {
      if (mutedByAddress) return;
      settings.muted = !settings.muted;
      saveSettings(settings);
      engine.setMuted(settings.muted);
    } else if (action === ACTION_PLAY_TEST_NOTE) {
      engine.playTestNote(tuning.testNote);
    }
  });

  // Debug helpers live on window.GAME.debug and nowhere else.
  /** @type {any} */ (window).GAME = {
    debug: {
      /** @returns {Object} everything worth knowing at a glance */
      info: () => ({ game: GAME_NAME, playtest: PLAYTEST, date: PLAYTEST_DATE, mutedByAddress, engine: engine.info() }),
      /** @returns {number} loudest sample going to the speakers right now (0 when muted) */
      outputPeakNow: () => engine.outputPeakNow(),
    },
  };
}

boot();
