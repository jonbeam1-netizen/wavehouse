// The title screen. It only draws (build rule 3): it is handed what to show, and its controls carry
// an action name that input/input.js reports. It never changes anything itself.
// "New song" is the way in (that click is also what lets the sound start). Open, host and join
// come in later stages; they go in the same row of buttons.
import { ACTION_TOGGLE_MUTE, ACTION_NEW_SONG } from '../input/actions.js';

/** @typedef {import('../engine/engine.js').EngineInfo} EngineInfo */

/**
 * What the title screen shows.
 * @typedef {Object} TitleState
 * @property {boolean} mutedByAddress  the game was started with ?mute=1, so it stays silent
 * @property {EngineInfo} engine
 * @property {boolean} ready           the data is loaded, so a song can start
 * @property {string} [error]          why the game could not get ready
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
 * The line under the buttons, in plain words.
 * @param {TitleState} state
 * @returns {string}
 */
function statusLine(state) {
  if (state.error) return 'Something went wrong while loading: ' + state.error;
  if (!state.ready) return 'Loading the sounds…';
  const e = state.engine;
  if (e.status === 'starting') return 'Starting the sound engine…';
  if (e.status === 'failed') return 'The sound engine could not start: ' + e.error;
  return 'Start a song and play it from your computer keyboard (the Z and Q rows).';
}

/**
 * Builds the title screen inside root.
 * @param {HTMLElement} root
 * @param {{name: string, playtest: string, date: string}} game
 * @returns {{el: HTMLElement, update: (state: TitleState) => void}}
 */
export function createTitleScreen(root, game) {
  const screen = el('main', 'title');
  const name = el('h1', 'title-name', game.name);
  const tagline = el('p', 'title-tagline', 'Make one song together, live.');
  const buttons = el('div', 'title-buttons');

  const start = /** @type {HTMLButtonElement} */ (el('button', 'button button-main', 'New song'));
  start.type = 'button';
  start.setAttribute('data-action', ACTION_NEW_SONG);

  const mute = /** @type {HTMLButtonElement} */ (el('button', 'button switch'));
  mute.type = 'button';
  mute.setAttribute('role', 'switch');
  mute.setAttribute('data-action', ACTION_TOGGLE_MUTE);
  const muteDot = el('span', 'switch-dot');
  const muteText = el('span', 'switch-text');
  mute.append(muteDot, muteText);

  buttons.append(start, mute);
  const status = el('p', 'title-status');
  status.setAttribute('aria-live', 'polite');
  const version = el('p', 'title-version', 'Play-test ' + game.playtest + ' · ' + game.date);

  screen.append(name, tagline, buttons, status, version);
  root.append(screen);

  return {
    el: screen,
    /** @param {TitleState} state */
    update(state) {
      const soundOn = !state.engine.muted;
      mute.setAttribute('aria-checked', soundOn ? 'true' : 'false');
      mute.classList.toggle('is-on', soundOn);
      mute.disabled = state.mutedByAddress;
      muteText.textContent = state.mutedByAddress ? 'Muted by the address (?mute=1)' : (soundOn ? 'Sound on' : 'Muted');
      start.disabled = !state.ready || state.engine.status === 'starting';
      status.textContent = statusLine(state);
      status.classList.toggle('is-error', !!state.error || state.engine.status === 'failed');
    },
  };
}
