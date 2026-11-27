// Where the game starts. It joins the parts: settings, the data, the song, the sound engine, the
// input layer and the screen. Each part does one job (build rule 3); this file only passes things
// between them.
import { GAME_NAME, PLAYTEST, PLAYTEST_DATE } from './version.js';
import { loadSettings, saveSettings } from './save.js';
import { loadData } from './dataLoader.js';
import { createSong, createTrack } from './song/song.js';
import { applyEdit } from './song/edits.js';
import { createSession } from './song/session.js';
import { Engine } from './engine/engine.js';
import { startInput } from './input/input.js';
import { ACTION_TOGGLE_MUTE, ACTION_PLAY_TEST_NOTE } from './input/actions.js';
import { createTitleScreen } from './view/titleScreen.js';

/** The one synth track of the title screen's song. */
const TEST_TRACK = 'title-synth';

/** @returns {Promise<void>} */
async function boot() {
  const root = document.getElementById('game');
  if (!root) return;

  // ?mute=1 in the address keeps this visit silent from the first moment (build rule 12).
  // It is not saved, so a normal visit afterwards uses the saved setting again.
  const mutedByAddress = new URLSearchParams(location.search).get('mute') === '1';
  const settings = loadSettings();
  const data = await loadData();
  const defs = data.defs;
  const testNote = data.tuning.testNote;

  // A song with one synth track at its default patch. Edits are the only way to change a song.
  const song = createSong(defs);
  applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'synth', TEST_TRACK, 'Synth', 0), index: 0 }, defs);
  const session = createSession();

  const engine = new Engine({ muted: mutedByAddress || settings.muted, volume: settings.volume, data: data.engine });
  const title = createTitleScreen(root, { name: GAME_NAME, playtest: PLAYTEST, date: PLAYTEST_DATE });

  /** @returns {void} */
  const draw = () => title.update({ mutedByAddress, engine: engine.info() });
  engine.onChange = draw;
  draw();

  /**
   * Plays one note on the title song's synth track. Starts the engine first if needed (it must be
   * started from a click, so call this from one the first time).
   * @param {number} pitch
   * @param {number} ms   how long the key is held
   * @param {number} [vel]
   * @returns {Promise<boolean>} false when the engine could not start
   */
  const play = async (pitch, ms, vel) => {
    await engine.start(defs, song, session);
    if (engine.info().status !== 'running') return false;
    engine.noteOn(TEST_TRACK, pitch, vel === undefined ? testNote.vel : vel);
    setTimeout(() => engine.noteOff(TEST_TRACK, pitch), ms);
    return true;
  };

  /**
   * Applies an edit to the title song and passes it to the engine (what the store will do later).
   * @param {Object} edit
   * @returns {boolean}
   */
  const edit = (edit) => {
    const undo = applyEdit(song, edit, defs);
    if (undo === null) return false;
    engine.applyEdit(edit);
    return true;
  };

  startInput(root, (action) => {
    if (action === ACTION_TOGGLE_MUTE) {
      if (mutedByAddress) return;
      settings.muted = !settings.muted;
      saveSettings(settings);
      engine.setMuted(settings.muted);
    } else if (action === ACTION_PLAY_TEST_NOTE) {
      play(testNote.pitch, testNote.ms);
    }
  });

  // Debug helpers live on window.GAME.debug and nowhere else.
  /** @type {any} */ (window).GAME = {
    debug: {
      /** @returns {Object} everything worth knowing at a glance */
      info: () => ({ game: GAME_NAME, playtest: PLAYTEST, date: PLAYTEST_DATE, mutedByAddress, engine: engine.info() }),
      /** @returns {number} loudest sample going to the speakers right now (0 when muted) */
      outputPeakNow: () => engine.outputPeakNow(),
      /** @returns {import('./engine/engine.js').EngineInfo} */
      engine: () => engine.info(),
      play,
      /**
       * Loads a preset onto the title synth track, e.g. debug.preset('kite-pluck').
       * @param {string} id
       * @returns {boolean}
       */
      preset: (id) => {
        const p = defs.presets.synth.find((x) => x.id === id);
        return p ? edit({ op: 'patchLoad', trackId: TEST_TRACK, params: p.params, mods: p.mods, lfos: p.lfos }) : false;
      },
      /** @returns {string[]} preset ids */
      presets: () => defs.presets.synth.map((p) => p.id),
      edit,
      song: () => song,
      defs: () => defs,
    },
  };
}

boot();
