// The top bar's menus and dialogs: the Song menu (new, open from this browser, save to a file,
// open a file, export WAV) and the Online panel (your name, host a room, join one by its code, the
// room's code and players, leave). They only draw from the uiState; app.js does the work.

import * as W from './widgets/index.js';
import {
  ACTION_MENU, ACTION_CANCEL, ACTION_NEW_SONG, ACTION_SAVE_FILE, ACTION_OPEN_FILE, ACTION_EXPORT_WAV,
  ACTION_LIBRARY_OPEN, ACTION_LIBRARY_REMOVE, ACTION_PLAYER_NAME, ACTION_JOIN_CODE, ACTION_HOST,
  ACTION_JOIN, ACTION_LEAVE, ACTION_COPY_CODE, ACTION_REJOIN,
} from '../input/actions.js';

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
  if (title) { b.title = title; b.setAttribute('aria-label', title); }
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

/** @returns {{el: HTMLElement, update: (ui: UiState) => void}} */
export function createSongMenu() {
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
  menu.sheet.append(...items, fileRow, W.el('div', 'menu-rule'), exportItem);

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

  root.append(menu.el, open.el, exp.el);
  let listKey = '';

  return {
    el: root,
    update(ui) {
      menu.el.hidden = ui.menu !== 'song';
      open.el.hidden = ui.menu !== 'open';
      exp.el.hidden = ui.menu !== 'export';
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
        repeat.el.hidden = r !== 'pattern';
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
  inside.append(W.el('p', 'menu-title', 'Room'), W.group('online-row', [bigCode, copy]), players, W.group('online-row', [leave, rejoin]));
  const words = W.el('p', 'menu-note online-words');
  pop.sheet.append(outside, inside, words);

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
        players.replaceChildren(...s.players.map((/** @type {any} */ p) => {
          const chip = W.el('span', 'player-chip' + (p.id === s.me ? ' is-me' : ''), p.name + (p.host ? ' (host)' : '') + (p.id === s.me ? ' (you)' : ''));
          chip.style.setProperty('--player-color', 'var(--track-' + p.color + ')');
          return chip;
        }));
      }
      rejoin.hidden = !inRoom || s.role !== 'guest' || s.reason !== 'outOfStep';
      // In a room: what it is doing. Outside: the last thing online play had to say (a failed try).
      const note = ui.onlineNote;
      W.setText(words, inRoom ? roomWords(s, ctx.version) : note ? note.text : '');
      W.setClass(words, 'is-error', inRoom ? ['unreachable', 'notFound', 'full', 'version', 'cannotConnect', 'taken', 'noPeerJs', 'badSong', 'outOfStep'].includes(s.reason) : !!note && note.error);
    },
  };
}
