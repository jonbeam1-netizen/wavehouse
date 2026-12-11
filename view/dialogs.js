// The top bar's menus and dialogs: the Song menu (new, open from this browser, save to a file,
// open a file, export WAV, settings) and the Online panel (your name, host a room, join one by its
// code, the room's code and players, leave). They only draw from the uiState; app.js does the work.
//
// Stage 4 (players' own sound files):
//   createSoundsSwitch   the setting "Take sounds from friends" as a switch with a line saying what it
//                        means now; in the settings panels and the Online panel
//   createSettingsPanel  the settings: a list of rows, so more settings can be added later (now the
//                        one switch). Shown from the Song menu ("Settings…") and the title screen
//   createAgreeDialog    the question asked once on the way into a room (hosting or joining) while
//                        the setting is not answered: take sounds friends load, or not, with what
//                        each answer means; both go on into the room
//   the Online panel     each player's choice as a small mark beside their name, whether this room
//                        shares loaded sounds, and what is on its way ("Sending Kick 2 to Bo… 40%")
//
// Item 58 (song format 9): createPanLawSetting, the song's "Pan law" in the Song menu's Settings,
// under "This song" (it is part of the song: everyone in the room hears it, undo takes it back).

import * as W from './widgets/index.js';
import {
  ACTION_MENU, ACTION_CANCEL, ACTION_NEW_SONG, ACTION_SAVE_FILE, ACTION_OPEN_FILE, ACTION_EXPORT_WAV,
  ACTION_LIBRARY_OPEN, ACTION_LIBRARY_REMOVE, ACTION_PLAYER_NAME, ACTION_JOIN_CODE, ACTION_HOST,
  ACTION_JOIN, ACTION_LEAVE, ACTION_COPY_CODE, ACTION_REJOIN,
  ACTION_SOUNDS_ACCEPT, ACTION_SOUNDS_AGREE, ACTION_MIDI_PICK, ACTION_PREVIEW_TOGGLE,
} from '../input/actions.js';
import { iconSvg } from './drumIcons.js';

/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * @param {string} cls
 * @param {string} text
 * @param {string} action
 * @param {string} [title]
 * @returns {HTMLButtonElement}
 */
function button(cls, text, action, title) {
  const b = /** @type {HTMLButtonElement} */ (W.el('button', cls, text));
  b.type = 'button';
  b.dataset.action = action;
  if (title) { b.dataset.hint = title; b.setAttribute('aria-label', title); }
  return b;
}

/**
 * A text field that reports what was typed when Enter is pressed or it loses focus.
 * @param {string} cls
 * @param {string} action
 * @param {string} label
 * @param {number} maxLength
 * @returns {HTMLInputElement}
 */
function field(cls, action, label, maxLength) {
  const f = /** @type {HTMLInputElement} */ (W.el('input', 'text-field ' + cls));
  f.type = 'text';
  f.spellcheck = false;
  f.autocomplete = 'off';
  f.maxLength = maxLength;
  f.dataset.change = action;
  f.setAttribute('aria-label', label);
  f.placeholder = label;
  return f;
}

/**
 * A popover sheet with a see-through backdrop (a click beside it closes it).
 * @param {string} cls
 * @returns {{el: HTMLElement, sheet: HTMLElement}}
 */
function popover(cls) {
  const el = W.el('div', 'menu-pop ' + cls);
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet');
  el.append(backdrop, sheet);
  return { el, sheet };
}

/**
 * When a song was saved, in plain words.
 * @param {number} t   ms since 1970
 * @returns {string}
 */
function when(t) {
  const d = new Date(t);
  const sameDay = new Date().toDateString() === d.toDateString();
  return sameDay ? 'today ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * @param {Object<string, any>} [words]   data/hints.json "screen" (batch 1: the Settings' words)
 * @returns {{el: HTMLElement, update: (ui: UiState, song?: {panLaw?: string}|null) => void}}
 */
export function createSongMenu(words) {
  const root = W.el('div', 'song-menu');

  // The menu.
  const menu = popover('menu-song');
  const items = [
    button('menu-item', 'New song', ACTION_NEW_SONG),
    button('menu-item', 'Open from this browser…', ACTION_MENU),
    button('menu-item', 'Save to a file', ACTION_SAVE_FILE),
  ];
  items[1].dataset.id = 'open';
  // Open a file: a file picker inside a label, so the whole row opens it.
  const fileRow = W.el('label', 'menu-item menu-file');
  const picker = /** @type {HTMLInputElement} */ (W.el('input', 'file-input'));
  picker.type = 'file';
  picker.accept = '.json,application/json';
  picker.dataset.file = ACTION_OPEN_FILE;
  fileRow.append(W.el('span', '', 'Open a file…'), picker);
  const exportItem = button('menu-item', 'Export WAV…', ACTION_MENU);
  exportItem.dataset.id = 'export';
  const settingsItem = button('menu-item', 'Settings…', ACTION_MENU);
  settingsItem.dataset.id = 'settings';
  menu.sheet.append(...items, fileRow, W.el('div', 'menu-rule'), exportItem, W.el('div', 'menu-rule'), settingsItem);

  // Open from this browser.
  const open = popover('menu-open');
  const openTitle = W.el('p', 'menu-title', 'Songs in this browser');
  const list = W.el('div', 'lib-list');
  const libNote = W.el('p', 'empty-note');
  open.sheet.append(openTitle, list, libNote);

  // Export.
  const exp = popover('menu-export');
  const range = W.createTabs({ group: 'wavRange', tabs: [{ id: 'song', label: 'Whole song' }, { id: 'loop', label: 'The loop' }, { id: 'pattern', label: 'This pattern' }], look: 'segment' });
  // "This pattern": the current pattern number on every track that has it, repeated.
  const repeat = W.createTabs({ group: 'wavRepeat', tabs: [{ id: '2', label: '2 times' }, { id: '4', label: '4 times' }, { id: '8', label: '8 times' }], look: 'segment' });
  const bits = W.createTabs({ group: 'wavBits', tabs: [{ id: '16', label: '16 bit' }, { id: '24', label: '24 bit' }], look: 'segment' });
  const rate = W.createTabs({ group: 'wavRate', tabs: [{ id: '44100', label: '44.1 kHz' }, { id: '48000', label: '48 kHz' }], look: 'segment' });
  const go = button('button button-main export-go', 'Export', ACTION_EXPORT_WAV);
  const expState = W.el('p', 'menu-note');
  exp.sheet.append(W.el('p', 'menu-title', 'Export WAV'), range.el, repeat.el, bits.el, rate.el, go, expState);

  // Settings (this player's own, kept on this PC; not part of the song), then the song's own
  // settings (item 58: the pan law), which everyone in the room shares.
  const set = popover('menu-settings');
  const settings = createSettingsPanel(words);
  const panLaw = createPanLawSetting();
  set.sheet.append(settings.el, W.el('p', 'setting-group song-setting-group', 'This song (everyone in the room)'), panLaw.el);

  root.append(menu.el, open.el, exp.el, set.el);
  let listKey = '';

  return {
    el: root,
    update(ui, song) {
      menu.el.hidden = ui.menu !== 'song';
      open.el.hidden = ui.menu !== 'open';
      exp.el.hidden = ui.menu !== 'export';
      set.el.hidden = ui.menu !== 'settings';
      if (ui.menu === 'settings') { settings.update(ui); panLaw.update(song || null); }
      if (ui.menu === 'open') {
        const lib = ui.library;
        const key = JSON.stringify([lib.list.map((e) => [e.id, e.name, e.savedAt]), ui.confirmRemove, lib.loading, ui.songId]);
        if (key !== listKey) {
          listKey = key;
          list.replaceChildren(...lib.list.map((e) => {
            const row = W.el('div', 'lib-row' + (e.id === ui.songId ? ' is-current' : ''));
            const openBtn = button('lib-open', '', ACTION_LIBRARY_OPEN, 'Open ' + e.name);
            openBtn.dataset.id = e.id;
            openBtn.append(W.el('span', 'lib-name', e.name || 'Untitled'), W.el('span', 'lib-when', when(e.savedAt)));
            const sure = ui.confirmRemove === e.id;
            const rm = button(sure ? 'pill-btn lib-sure' : 'icon-btn', sure ? 'Remove for good?' : '×', ACTION_LIBRARY_REMOVE, sure ? 'Click again to remove it for good' : 'Remove this song from this browser');
            rm.dataset.id = e.id;
            row.append(openBtn, rm);
            return row;
          }));
        }
        libNote.hidden = lib.list.length > 0 && lib.available;
        W.setText(libNote, !lib.available ? 'Songs are not kept in this browser (private window or storage blocked). Save to a file instead.' : lib.loading ? 'Looking…' : 'No songs saved here yet.');
      }
      if (ui.menu === 'export') {
        const r = ui.tabs.wavRange || 'song';
        range.update({ selected: r });
        // Its row is kept while the range is not "This pattern", so Bits, Rate and Export stay put (item 51).
        W.setClass(repeat.el, 'is-unseen', r !== 'pattern');
        repeat.update({ selected: ui.tabs.wavRepeat || '4' });
        bits.update({ selected: ui.tabs.wavBits || '16' });
        rate.update({ selected: ui.tabs.wavRate || '48000' });
        go.disabled = ui.exporting === 'working';
        W.setText(expState, ui.exporting === 'working' ? 'Working… (this does not disturb the sound)' : ui.exporting === 'done' ? 'Done: the file is in your downloads.' : ui.exporting);
      }
    },
  };
}

/** Plain words for every way joining or a room can go wrong or change. */
const REASONS = {
  unreachable: 'The join-code service cannot be reached. Check the internet connection and try again.',
  notFound: 'No room with that code. Check the code with your friend.',
  full: 'That room is full.',
  version: '',
  cannotConnect: 'The room was found, but your PCs could not connect to each other. Try again, or try another network.',
  taken: 'That code is in use by someone else. Host again for a new code.',
  noPeerJs: 'The online-play library could not be loaded.',
  hostLost: 'The host cannot be reached right now. Still trying… You can keep playing; the song is yours too.',
  outOfStep: 'Your copy of the song keeps differing from the host’s. Leave the room and join again (the button below does both).',
  hostLeft: 'The host closed the room. You keep the song.',
  resynced: '',
  badSong: 'The host’s song could not be opened here, so you did not join.',
  codeBusy: 'Opening the code again: the service still holds it. Trying…',
  playerLeft: 'A player left the room.',
  playerLost: 'A player lost the connection.',
};

/**
 * A room status in plain words.
 * @param {any} s  RoomStatus
 * @param {string} myVersion
 * @returns {string}
 */
export function roomWords(s, myVersion) {
  if (!s) return '';
  if (s.reason === 'version') {
    // A version is "play-test#data fingerprint"; players only see the play-test number.
    const mine = String(myVersion || '').split('#')[0];
    const theirs = String(s.otherVersion || '').split('#')[0];
    if (theirs && theirs === mine) return 'You both have play-test ' + mine + ', but the sound files differ (one of you has an old copy of the page). Both reload the page, then try again.';
    return 'The versions differ: you have play-test ' + mine + ', the other side has ' + (theirs || 'another one') + '. Both need the same page.';
  }
  if (s.reason === 'resynced') return 'Back in the room. You got the whole song again' + (s.dropped ? '; ' + s.dropped + ' of your changes made while away did not reach the host and were dropped.' : '.');
  const r = /** @type {any} */ (REASONS)[s.reason];
  if (r) return r;
  if (s.role === 'host') return s.phase === 'open' ? 'Your room is open. Give your friends the code.' : 'Opening a room…';
  if (s.role === 'guest') return s.link ? 'In the room.' : 'Joining…';
  return '';
}

/**
 * The setting "Take sounds from friends" as a switch, with a line saying what it means now.
 * @returns {{el: HTMLElement, update: (ui: UiState) => void}}
 */
export function createSoundsSwitch() {
  const el = W.el('div', 'setting-row sounds-setting');
  const b = /** @type {HTMLButtonElement} */ (W.el('button', 'button switch setting-switch'));
  b.type = 'button';
  b.setAttribute('role', 'switch');
  b.dataset.action = ACTION_SOUNDS_ACCEPT;
  const dot = W.el('span', 'switch-dot');
  b.append(dot, W.el('span', 'switch-text', 'Take sounds from friends'));
  const say = W.el('p', 'setting-say');
  el.append(b, say);
  return {
    el,
    update(ui) {
      const a = ui.ownSounds ? ui.ownSounds.accept : '';
      const on = a === 'yes';
      W.setClass(b, 'is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.dataset.on = on ? '0' : '1';
      b.dataset.hint = on ? 'On: click to stop taking sounds friends load' : 'Off: click to take sounds friends load';
      W.setText(say, on ? 'On: you hear the sounds friends load into the song. Each file is checked, and only plain sound data is taken.'
        : a === 'no' ? 'Off: instruments that play a friend’s loaded sound stay silent for you, and are marked. Your own loaded sounds still go to your friends.'
          : 'Not answered yet (counts as off). You are asked when you host or join a room.');
    },
  };
}

/** What the MIDI keyboard setting says, by how MIDI stands (input/midi.js). */
const MIDI_SAY = {
  off: 'Off. Pick “Any MIDI keyboard” or one keyboard: it plays the picked instrument, with how hard you hit the keys, the pitch bend and the mod wheel. The browser may ask first.',
  asking: 'Asking the browser for MIDI… (answer its question at the top of the window).',
  unavailable: 'This browser has no MIDI keyboards (they work in Chrome and Edge). Everything else works as usual.',
  denied: 'The browser did not allow MIDI. Allow it in the browser’s settings for this site, then pick again.',
  none: 'No MIDI keyboard is plugged in. Plug one in: it shows here at once.',
  on: 'Plays the picked instrument: how hard you hit the keys, the pitch bend and the mod wheel (only you hear the wheels; notes you record go to everyone).',
};

/**
 * Settings: which MIDI keyboard plays (item 57 B). Each player's own, kept on this PC. A list of
 * the keyboards plugged in (it keeps its room and scrolls, so plugging one in moves nothing), and
 * a line saying how it stands.
 * @returns {{el: HTMLElement, update: (ui: UiState) => void}}
 */
export function createMidiSetting() {
  const el = W.el('div', 'setting-row midi-setting');
  const list = W.el('div', 'midi-list');
  list.setAttribute('role', 'radiogroup');
  list.setAttribute('aria-label', 'MIDI keyboard');
  const say = W.el('p', 'setting-say midi-say');
  el.append(list, say);
  let key = '';
  return {
    el,
    update(ui) {
      const m = ui.midi || { state: 'off', devices: [], choice: '' };
      const rows = [{ id: '', name: 'Off' }, { id: 'all', name: 'Any MIDI keyboard' }, ...m.devices];
      if (m.choice && m.choice !== 'all' && !m.devices.some((d) => d.id === m.choice)) rows.push({ id: m.choice, name: 'The keyboard picked before (not plugged in)' });
      const k = JSON.stringify([rows, m.choice]);
      if (k !== key) {
        key = k;
        list.replaceChildren(...rows.map((r) => {
          const b = button('midi-pick' + (r.id === m.choice ? ' is-on' : ''), '', ACTION_MIDI_PICK, r.name);
          b.dataset.id = r.id;
          b.setAttribute('role', 'radio');
          b.setAttribute('aria-checked', r.id === m.choice ? 'true' : 'false');
          b.append(W.el('span', 'midi-pick-dot'), W.el('span', 'midi-pick-name', r.name));
          return b;
        }));
      }
      const words = m.state === 'on' ? (m.devices.length === 0 ? MIDI_SAY.none : MIDI_SAY.on) : /** @type {any} */ (MIDI_SAY)[m.state] || MIDI_SAY.off;
      W.setText(say, words);
      W.setClass(say, 'is-warn', m.state === 'unavailable' || m.state === 'denied');
    },
  };
}

/** What each pan law means, in plain words (song format 9; song/song.js panGainLeft). */
const PAN_LAW_SAY = {
  old: 'Old: turning a sound to one side turns the other side down, so a sound in the middle is louder than the same sound turned fully to a side. Songs from before this play-test keep it, so they sound exactly as they did.',
  even: 'Even loudness: a sound is as loud wherever you turn it. The middle stays exactly as it was; a sound turned fully to one side comes out of that side a little louder (+3 dB). New songs use it.',
};

/**
 * The song's pan law (item 58): two choices side by side and a line saying what the picked one
 * means. Part of the song: a click is a named edit (songSet panLaw) that friends get and undo
 * takes back. The line keeps its room (`--pan-law-say-h`), so changing the choice moves nothing.
 * @returns {{el: HTMLElement, update: (song: {panLaw?: string}|null) => void}}
 */
export function createPanLawSetting() {
  const el = W.el('div', 'setting-row pan-law-setting');
  const head = W.el('p', 'pan-law-head', 'Pan law');
  const tabs = W.createTabs({ group: 'panLaw', tabs: [{ id: 'old', label: 'Old' }, { id: 'even', label: 'Even loudness' }], look: 'segment' });
  tabs.el.classList.add('pan-law-tabs');
  for (const b of tabs.el.querySelectorAll('[data-id]')) {
    const btn = /** @type {HTMLElement} */ (b);
    btn.dataset.hint = /** @type {any} */ (PAN_LAW_SAY)[btn.dataset.id || 'even'];
  }
  const say = W.el('p', 'setting-say pan-law-say');
  el.append(head, tabs.el, say);
  return {
    el,
    update(song) {
      const law = song && song.panLaw === 'old' ? 'old' : 'even';
      tabs.update({ selected: law });
      W.setText(say, PAN_LAW_SAY[law]);
    },
  };
}

/**
 * Batch 1: Settings, "Hear a sound when you click it" in the Browser (this player's own). A
 * switch and a line saying what it does now; the words are in data/hints.json "screen".
 * @param {Object<string, any>} [words]
 * @returns {{el: HTMLElement, update: (ui: UiState) => void}}
 */
export function createPreviewSwitch(words) {
  const say = (/** @type {string} */ key, /** @type {string} */ fallback) => (words && typeof words[key] === 'string' ? words[key] : fallback);
  const el = W.el('div', 'setting-row preview-setting');
  const b = /** @type {HTMLButtonElement} */ (W.el('button', 'button switch setting-switch'));
  b.type = 'button';
  b.setAttribute('role', 'switch');
  b.dataset.action = ACTION_PREVIEW_TOGGLE;
  b.append(W.el('span', 'switch-dot'), W.el('span', 'switch-text', say('settings.preview', 'Hear a sound when you click it')));
  const line = W.el('p', 'setting-say');
  el.append(b, line);
  return {
    el,
    update(ui) {
      const on = ui.previewOn !== false;
      W.setClass(b, 'is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      W.setText(line, on ? say('settings.previewOn', 'On: a click on a sound in the Browser plays it, short and quiet. Double-click or drag to load it.') : say('settings.previewOff', 'Off: a click on a sound in the Browser does nothing. Double-click or drag to load it.'));
    },
  };
}

/**
 * This player's settings, as a list of rows (more can be added later). Kept on this PC, never in
 * the song.
 * @param {Object<string, any>} [words]   data/hints.json "screen"
 * @returns {{el: HTMLElement, update: (ui: UiState) => void}}
 */
export function createSettingsPanel(words) {
  const el = W.el('div', 'settings-panel');
  const sw = createSoundsSwitch();
  const midi = createMidiSetting();
  const preview = createPreviewSwitch(words);
  el.append(W.el('p', 'menu-title', 'Settings'), W.el('p', 'setting-group', 'Playing together'), sw.el,
    W.el('p', 'setting-group', 'MIDI keyboard'), midi.el,
    W.el('p', 'setting-group', words && typeof words['settings.browser'] === 'string' ? words['settings.browser'] : 'Browser'), preview.el);
  return { el, update: (ui) => { sw.update(ui); midi.update(ui); preview.update(ui); } };
}

/**
 * The question on the way into a room, while "take sounds from friends" is not answered. A click
 * beside it (or Escape) calls the way in off; both answers go on into the room.
 * @param {{maxSeconds: number}} ctx
 * @returns {{el: HTMLElement, update: (ui: UiState, maxSeconds?: number) => void}}
 */
export function createAgreeDialog(ctx) {
  const el = W.el('div', 'agree-pop');
  el.hidden = true;
  const backdrop = W.el('div', 'agree-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const card = W.el('div', 'agree-card');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', 'Sounds from friends');
  const title = W.el('p', 'agree-title', 'Sounds from friends');
  const ask = W.el('p', 'agree-ask', 'Take the sounds your friends load into the song?');
  /**
   * One answer: a big button with what it means under its name.
   * @param {'yes'|'no'} answer
   * @param {string} name
   * @param {string} text
   * @param {string} icon
   * @returns {HTMLButtonElement}
   */
  const choice = (answer, name, text, icon) => {
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'agree-choice agree-' + answer));
    b.type = 'button';
    b.dataset.action = ACTION_SOUNDS_AGREE;
    b.dataset.answer = answer;
    const head = W.el('span', 'agree-choice-head');
    head.append(iconSvg(icon, 'agree-icon'), W.el('span', 'agree-choice-name', name));
    b.append(head, W.el('span', 'agree-choice-text', text));
    return b;
  };
  const yesText = (/** @type {number} */ n) => 'You hear everything. Each file is checked first, and only plain sound data is taken: at most ' + n + ' seconds a sound.';
  const yes = choice('yes', 'Yes, take them', yesText(ctx.maxSeconds), 'file');
  const no = choice('no', 'No, thanks', 'You still jam together. Instruments that play a friend’s loaded sound stay silent for you, and are marked.', 'missing');
  const choices = W.el('div', 'agree-choices');
  choices.append(yes, no);
  const hostLine = W.el('p', 'agree-host', 'You are the host: if you say no, loaded sounds cannot be shared in your room at all, not even between your friends.');
  const foot = W.el('p', 'agree-foot', 'You are asked once. You can change it any time in Settings.');
  card.append(title, ask, choices, hostLine, foot);
  el.append(backdrop, card);
  let shown = false;
  return {
    el,
    /**
     * @param {UiState} ui
     * @param {number} [maxSeconds]   the longest a loaded sound may be (data/limits.json), once known
     */
    update(ui, maxSeconds) {
      if (maxSeconds) { const t = yes.querySelector('.agree-choice-text'); if (t) W.setText(/** @type {HTMLElement} */ (t), yesText(maxSeconds)); }
      const a = ui.agree;
      el.hidden = !a;
      hostLine.hidden = !a || a.then !== 'host';
      // The first answer gets the keyboard's focus once, so Enter or Space answers too.
      if (a && !shown) queueMicrotask(() => yes.focus());
      shown = !!a;
    },
  };
}

/**
 * The Online panel.
 * @param {{version: string}} ctx
 * @returns {{el: HTMLElement, update: (ui: UiState) => void}}
 */
export function createOnlinePanel(ctx) {
  const pop = popover('menu-online');
  const name = field('name-field', ACTION_PLAYER_NAME, 'Your name', 24);
  const hostBtn = button('button button-main', 'Host a room', ACTION_HOST);
  const code = field('code-field', ACTION_JOIN_CODE, 'Code', 8);
  code.dataset.enter = ACTION_JOIN; // Enter in the code field joins
  const joinBtn = button('button', 'Join', ACTION_JOIN);
  const outside = W.el('div', 'online-outside');
  outside.append(W.el('p', 'menu-title', 'Play together'), W.el('label', 'menu-label', 'Your name'), name,
    W.group('online-row', [hostBtn]), W.el('p', 'menu-label', 'Or join a friend’s room'), W.group('online-row', [code, joinBtn]));
  const inside = W.el('div', 'online-inside');
  const bigCode = W.el('div', 'room-code');
  const copy = button('pill-btn', 'Copy code', ACTION_COPY_CODE);
  const players = W.el('div', 'room-players');
  const leave = button('pill-btn', 'Leave (keep the song)', ACTION_LEAVE);
  // Offered when the song keeps differing from the host's.
  const rejoin = button('pill-btn', 'Leave and join again', ACTION_REJOIN);
  // Players' own sounds: whether this room shares them, and what is on its way now.
  const shareLine = W.el('p', 'menu-note room-share');
  const moving = W.el('div', 'room-moving');
  // What is on its way goes under the Leave buttons, so they never move under the pointer (item 51).
  inside.append(W.el('p', 'menu-title', 'Room'), W.group('online-row', [bigCode, copy]), players, shareLine, W.group('online-row', [leave, rejoin]), moving);
  const words = W.el('p', 'menu-note online-words');
  // The setting, here too: it works in a room at once.
  const sw = createSoundsSwitch();
  sw.el.classList.add('online-sounds');
  // The note of what the room is doing comes last: it changes length, and nothing under it can move (item 51).
  pop.sheet.append(outside, inside, W.el('div', 'menu-rule'), sw.el, words);
  let playersKey = '';
  let movingKey = '';

  return {
    el: pop.el,
    update(ui) {
      pop.el.hidden = ui.menu !== 'online';
      if (pop.el.hidden) return;
      const s = ui.online;
      const inRoom = !!s && s.role !== 'none' && s.phase !== 'failed';
      outside.hidden = inRoom;
      inside.hidden = !inRoom;
      if (document.activeElement !== name && name.value !== ui.playerName) { name.value = ui.playerName; name.defaultValue = ui.playerName; }
      if (document.activeElement !== code && code.value !== ui.joinCode) { code.value = ui.joinCode; code.defaultValue = ui.joinCode; }
      if (inRoom) {
        W.setText(bigCode, s.code || '…');
        const pk = JSON.stringify([s.players, s.me]);
        if (pk !== playersKey) {
          playersKey = pk;
          players.replaceChildren(...s.players.map((/** @type {any} */ p) => {
            const chip = W.el('span', 'player-chip' + (p.id === s.me ? ' is-me' : ''), p.name + (p.host ? ' (host)' : '') + (p.id === s.me ? ' (you)' : ''));
            chip.style.setProperty('--player-color', 'var(--track-' + p.color + ')');
            // Their choice about friends' sounds, as a small mark beside the name.
            const mark = W.el('span', 'player-sounds' + (p.sounds ? ' is-on' : ' is-off'));
            mark.append(iconSvg(p.sounds ? 'file' : 'missing', 'player-sounds-icon'));
            mark.dataset.hint = p.sounds ? p.name + ' takes sounds friends load' : p.name + ' does not take sounds friends load';
            mark.setAttribute('aria-label', mark.dataset.hint);
            chip.append(mark);
            chip.dataset.hint = mark.dataset.hint;
            return chip;
          }));
        }
        const o = ui.ownSounds;
        const host = s.players.find((/** @type {any} */ p) => p.host);
        W.setText(shareLine, o.shared ? 'Loaded sounds are shared in this room with everyone who takes them (the marks beside the names).'
          : (s.role === 'host' ? 'You do not take sounds from friends, so loaded sounds are not shared in this room. Switch it on below to share them.'
            : (host ? host.name : 'The host') + ' does not take sounds from friends, so loaded sounds are not shared in this room.'));
        W.setClass(shareLine, 'is-warn', !o.shared);
        // What is on its way: sent from here, and coming here.
        /** @type {{text: string, pct: number}[]} */
        const lines = o.sending.map((x) => ({ text: 'Sending ' + x.name + ' to ' + x.to + '… ' + x.pct + '%', pct: x.pct }));
        for (const id of o.order) {
          const st = o.states[id];
          if (st.state === 'arriving') { const pct = Math.floor((st.got / Math.max(1, st.total)) * 100); lines.push({ text: 'Getting ' + st.name + '… ' + pct + '%', pct }); }
          else if (st.state === 'waiting') lines.push({ text: 'Asked for ' + st.name + '…', pct: 0 });
        }
        const mk = JSON.stringify(lines);
        if (mk !== movingKey) {
          movingKey = mk;
          moving.replaceChildren(...lines.map((l) => {
            const line = W.el('div', 'room-move');
            const bar = W.el('span', 'own-bar');
            bar.style.setProperty('--own-pct', String(l.pct / 100));
            line.append(W.el('span', 'room-move-text', l.text), bar);
            return line;
          }));
        }
      }
      sw.update(ui);
      rejoin.hidden = !inRoom || s.role !== 'guest' || s.reason !== 'outOfStep';
      // In a room: what it is doing. Outside: the last thing online play had to say (a failed try).
      const note = ui.onlineNote;
      W.setText(words, inRoom ? roomWords(s, ctx.version) : note ? note.text : '');
      W.setClass(words, 'is-error', inRoom ? ['unreachable', 'notFound', 'full', 'version', 'cannotConnect', 'taken', 'noPeerJs', 'badSong', 'outOfStep'].includes(s.reason) : !!note && note.error);
    },
  };
}
