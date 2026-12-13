// The title screen. It only draws (build rule 3): it is handed what to show, and its controls carry
// an action name that input/input.js reports. It never changes anything itself.
// The ways in: a new song, the song open last time (Continue), hosting a room, or joining a
// friend's room by its code. Any of those clicks is also what lets the sound start.
// Stage 4: a small "Settings" button opens this player's settings (view/dialogs.js), and the
// question "take sounds friends load?" opens over the screen on the way into a room while it is not
// answered (createAgreeDialog; both answers go on into the room).
import {
  ACTION_TOGGLE_MUTE, ACTION_NEW_SONG, ACTION_CONTINUE_SONG, ACTION_HOST, ACTION_JOIN,
  ACTION_PLAYER_NAME, ACTION_JOIN_CODE, ACTION_SETTINGS,
} from '../input/actions.js';
import { createSettingsPanel, createAgreeDialog } from './dialogs.js';

/** @typedef {import('../engine/engine.js').EngineInfo} EngineInfo */

/**
 * What the title screen shows.
 * @typedef {Object} TitleState
 * @property {boolean} mutedByAddress  the game was started with ?mute=1, so it stays silent
 * @property {EngineInfo} engine
 * @property {boolean} ready           the data is loaded, so a song can start
 * @property {string} [error]          why the game could not get ready
 * @property {string} [lastSong]       the name of the song open last time ('' = none)
 * @property {string} [playerName]
 * @property {string} [joinCode]
 * @property {string} [online]         what online play is doing, in plain words
 * @property {boolean} [onlineError]
 * @property {import('../uiState.js').UiState} [ui]   for the settings panel and the question on the way in
 * @property {number} [maxSoundSeconds]  the longest a loaded sound may be (data/limits.json)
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
 * @param {string} cls
 * @param {string} text
 * @param {string} action
 * @returns {HTMLButtonElement}
 */
function button(cls, text, action) {
  const b = /** @type {HTMLButtonElement} */ (el('button', cls, text));
  b.type = 'button';
  b.setAttribute('data-action', action);
  return b;
}

/**
 * @param {string} cls
 * @param {string} action
 * @param {string} label
 * @param {number} max
 * @returns {HTMLInputElement}
 */
function field(cls, action, label, max) {
  const f = /** @type {HTMLInputElement} */ (el('input', 'text-field ' + cls));
  f.type = 'text';
  f.spellcheck = false;
  f.autocomplete = 'off';
  f.maxLength = max;
  f.dataset.change = action;
  f.placeholder = label;
  f.setAttribute('aria-label', label);
  return f;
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
  // Item 101: a phone has no computer keyboard: its notes are played on the Instrument tab.
  if (state.ui && state.ui.phone) return 'Start a song and play it on the keyboard of the Instrument tab.';
  return 'Start a song and play it from your computer keyboard (the Z and Q rows).';
}

/**
 * Builds the title screen inside root.
 * @param {HTMLElement} root
 * @param {{name: string, playtest: string, date: string, maxSoundSeconds?: number}} game
 * @returns {{el: HTMLElement, update: (state: TitleState) => void}}
 */
export function createTitleScreen(root, game) {
  const screen = el('main', 'title');
  const name = el('h1', 'title-name', game.name);
  const tagline = el('p', 'title-tagline', 'Make one song together, live.');
  const buttons = el('div', 'title-buttons');

  const start = button('button button-main', 'New song', ACTION_NEW_SONG);
  const cont = button('button', '', ACTION_CONTINUE_SONG);

  const mute = /** @type {HTMLButtonElement} */ (el('button', 'button switch'));
  mute.type = 'button';
  mute.setAttribute('role', 'switch');
  mute.setAttribute('data-action', ACTION_TOGGLE_MUTE);
  const muteDot = el('span', 'switch-dot');
  // "Sound on" and "Muted" lie in one place, so the row of buttons never shifts when it flips (item 51).
  const muteBox = el('span', 'switch-text switch-stack');
  const muteText = el('span', 'switch-word');
  muteBox.append(muteText);
  for (const word of ['Sound on', 'Muted']) { const g = el('span', 'switch-ghost', word); g.setAttribute('aria-hidden', 'true'); muteBox.append(g); }
  mute.append(muteDot, muteBox);
  buttons.append(start, cont, mute);

  // Playing together: a name, then host a room or join one by its code.
  const together = el('div', 'title-together');
  const playerName = field('name-field', ACTION_PLAYER_NAME, 'Your name', 24);
  const host = button('button', 'Host a room', ACTION_HOST);
  const code = field('code-field', ACTION_JOIN_CODE, 'Code', 8);
  code.dataset.enter = ACTION_JOIN; // Enter in the code field joins
  const join = button('button', 'Join', ACTION_JOIN);
  const onlineLine = el('p', 'title-online');
  together.append(playerName, host, el('span', 'title-or', 'or'), code, join);

  const status = el('p', 'title-status');
  status.setAttribute('aria-live', 'polite');
  const version = el('p', 'title-version', 'Play-test ' + game.playtest + ' · ' + game.date);

  // Settings: a small button, and the panel under it while it is open.
  const settingsBtn = button('pill-btn title-settings-btn', 'Settings', ACTION_SETTINGS);
  settingsBtn.dataset.hint = 'Your own settings, kept on this PC';
  const settings = createSettingsPanel();
  settings.el.classList.add('title-settings');
  const agree = createAgreeDialog({ maxSeconds: game.maxSoundSeconds || 10 });

  screen.append(name, tagline, buttons, together, onlineLine, status, settingsBtn, settings.el, version, agree.el);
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
      const busy = !state.ready || state.engine.status === 'starting';
      start.disabled = busy;
      cont.hidden = !state.lastSong;
      cont.textContent = 'Continue: ' + (state.lastSong || '');
      cont.disabled = busy;
      host.disabled = busy;
      join.disabled = busy;
      if (document.activeElement !== playerName && playerName.value !== (state.playerName || '')) { playerName.value = state.playerName || ''; playerName.defaultValue = playerName.value; }
      if (document.activeElement !== code && code.value !== (state.joinCode || '')) { code.value = state.joinCode || ''; code.defaultValue = code.value; }
      onlineLine.textContent = state.online || '';
      onlineLine.classList.toggle('is-error', !!state.onlineError);
      status.textContent = statusLine(state);
      status.classList.toggle('is-error', !!state.error || state.engine.status === 'failed');
      const ui = state.ui;
      settings.el.hidden = !ui || !ui.titleSettings;
      settingsBtn.classList.toggle('is-on', !!ui && ui.titleSettings);
      settingsBtn.setAttribute('aria-expanded', ui && ui.titleSettings ? 'true' : 'false');
      if (ui) { settings.update(ui); agree.update(ui, state.maxSoundSeconds); }
    },
  };
}
