// The title screen. It only draws (build rule 3): it is handed what to show, and its controls carry
// an action name that input/input.js reports. It never changes anything itself.
import { ACTION_TOGGLE_MUTE, ACTION_PLAY_TEST_NOTE } from '../input/actions.js';

/** @typedef {import('../engine/engine.js').EngineInfo} EngineInfo */

/**
 * What the title screen shows.
 * @typedef {Object} TitleState
 * @property {boolean} mutedByAddress  the game was started with ?mute=1, so it stays silent
 * @property {EngineInfo} engine
 */

/**
 * @param {string} tag
 * @param {string} className
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function el(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * The line under the buttons: what the sound engine is doing, in plain words.
 * @param {TitleState} state
 * @returns {string}
 */
function soundLine(state) {
  const e = state.engine;
  if (e.status === 'off') return 'Sound has not started yet. Press the test note button.';
  if (e.status === 'starting') return 'Starting the sound engine…';
  if (e.status === 'failed') return 'The sound engine could not start: ' + e.error;
  if (e.notesStarted > e.notesFinished) return e.muted ? 'Playing the test note (muted)…' : 'Playing the test note…';
  if (e.notesFinished === 0) return 'The sound engine is running.';
  return e.muted
    ? 'The sound engine played the test note. It is muted, so the speakers stayed silent.'
    : 'The sound engine played the test note. Did you hear it?';
}

/**
 * Builds the title screen inside root.
 * @param {HTMLElement} root
 * @param {{name: string, playtest: string, date: string}} game
 * @returns {{update: (state: TitleState) => void}}
 */
export function createTitleScreen(root, game) {
  const screen = el('main', 'title');
  const name = el('h1', 'title-name', game.name);
  const tagline = el('p', 'title-tagline', 'Make one song together, live.');
  const buttons = el('div', 'title-buttons');

  const note = /** @type {HTMLButtonElement} */ (el('button', 'button button-main', 'Play test note'));
  note.type = 'button';
  note.setAttribute('data-action', ACTION_PLAY_TEST_NOTE);

  const mute = /** @type {HTMLButtonElement} */ (el('button', 'button switch'));
  mute.type = 'button';
  mute.setAttribute('role', 'switch');
  mute.setAttribute('data-action', ACTION_TOGGLE_MUTE);
  const muteDot = el('span', 'switch-dot');
  const muteText = el('span', 'switch-text');
  mute.append(muteDot, muteText);

  buttons.append(note, mute);
  const status = el('p', 'title-status');
  status.setAttribute('aria-live', 'polite');
  const version = el('p', 'title-version', 'Play-test ' + game.playtest + ' · ' + game.date);

  screen.append(name, tagline, buttons, status, version);
  root.replaceChildren(screen);

  return {
    /** @param {TitleState} state */
    update(state) {
      const soundOn = !state.engine.muted;
      mute.setAttribute('aria-checked', soundOn ? 'true' : 'false');
      mute.classList.toggle('is-on', soundOn);
      mute.disabled = state.mutedByAddress;
      muteText.textContent = state.mutedByAddress ? 'Muted by the address (?mute=1)' : (soundOn ? 'Sound on' : 'Muted');
      note.disabled = state.engine.status === 'starting';
      status.textContent = soundLine(state);
      status.classList.toggle('is-error', state.engine.status === 'failed');
    },
  };
}
