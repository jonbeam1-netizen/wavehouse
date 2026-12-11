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
// Batch 3: createMineAskDialog, the name asked by "Save as my preset" (item 22 L); createPrefsSetting,
// this player's own defaults in Settings: the PC piano's octave, the snaps and the new note length
// (items 22 A, C). Their words are in data/hints.json "screen" (mine.*, settings.*).
//
// Item 58 (song format 9): createPanLawSetting, the song's "Pan law" in the Song menu's Settings,
// under "This song" (it is part of the song: everyone in the room hears it, undo takes it back).

import * as W from './widgets/index.js';
import {
  ACTION_MENU, ACTION_CANCEL, ACTION_NEW_SONG, ACTION_SAVE_FILE, ACTION_OPEN_FILE, ACTION_EXPORT_WAV,
  ACTION_LIBRARY_OPEN, ACTION_LIBRARY_REMOVE, ACTION_PLAYER_NAME, ACTION_JOIN_CODE, ACTION_HOST,
  ACTION_JOIN, ACTION_LEAVE, ACTION_COPY_CODE, ACTION_REJOIN,
  ACTION_SOUNDS_ACCEPT, ACTION_SOUNDS_AGREE, ACTION_MIDI_PICK, ACTION_PREVIEW_TOGGLE,
  ACTION_MINE_NAME, ACTION_MINE_SAVE, ACTION_SETTING_PICK, ACTION_STEM_SAVE,
} from '../input/actions.js';
import { SNAPS, PL_SNAP_CHOICES, NOTE_LENGTHS } from '../uiState.js';
import { kindIcon } from './drumIcons.js';
import { iconSvg } from './drumIcons.js';
import { word, hasWord } from './words.js';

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
  // Batch 6: the shortcut help screen (also F1).
  const helpItem = button('menu-item menu-item-key', 'Shortcuts…', ACTION_MENU);
  helpItem.dataset.id = 'help';
  helpItem.append(W.el('span', 'menu-key', 'F1'));
  menu.sheet.append(...items, fileRow, W.el('div', 'menu-rule'), exportItem, W.el('div', 'menu-rule'), settingsItem, helpItem);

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
  // Batch 6: the whole mix in one file, or each mixer track as its own file (stems, the FL way).
  const split = W.createTabs({ group: 'wavSplit', tabs: [{ id: 'mix', label: 'One file (the mix)' }, { id: 'stems', label: 'Each mixer track as its own file' }], look: 'segment' });
  const splitNote = W.el('p', 'menu-label export-split-note', 'Each track after its own fader, without the master’s effects. Silent tracks are left out.');
  const go = button('button button-main export-go', 'Export', ACTION_EXPORT_WAV);
  const expState = W.el('p', 'menu-note');
  // The stems made last: each with its own save button, and one to save them all again.
  const stemBox = W.el('div', 'stem-box');
  const stemList = W.el('div', 'stem-list');
  const stemAll = button('pill-btn stem-all', 'Save all again', ACTION_STEM_SAVE, 'Save every file again, one after another');
  stemAll.dataset.id = 'all';
  stemBox.append(stemList, stemAll);
  // Item 91: the choices in two shaded sections, what is exported (batch 6: the mix or each mixer
  // track, then the range) and the file's format.
  const expWhat = W.el('div', 'dlg-sec');
  expWhat.append(W.el('p', 'dlg-sec-head', 'What to export'), split.el, splitNote, range.el, repeat.el);
  const expFile = W.el('div', 'dlg-sec');
  expFile.append(W.el('p', 'dlg-sec-head', 'File'), bits.el, rate.el);
  exp.sheet.append(W.el('p', 'menu-title', 'Export WAV'), expWhat, expFile, go, expState, stemBox);
  let stemKey = '';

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
        const stems = ui.tabs.wavSplit === 'stems';
        split.update({ selected: stems ? 'stems' : 'mix' });
        W.setClass(splitNote, 'is-unseen', !stems);
        W.setText(go, stems ? 'Export the files' : 'Export');
        go.disabled = ui.exporting === 'working';
        const files = ui.stemFiles || [];
        W.setText(expState, ui.exporting === 'working' ? 'Working… (this does not disturb the sound)' : ui.exporting === 'done' ? 'Done: the file is in your downloads.'
          : ui.exporting === 'stems' ? files.length + (files.length === 1 ? ' file is' : ' files are') + ' on the way to your downloads. If the browser asks, let it save several files; or save each one here.' : ui.exporting);
        stemBox.hidden = !(ui.exporting === 'stems' && files.length > 0);
        const key = ui.exporting === 'stems' ? files.map((f) => f.name).join('|') : '';
        if (key !== stemKey) {
          stemKey = key;
          stemList.replaceChildren(...(ui.exporting === 'stems' ? files : []).map((f, i) => {
            const row = W.el('div', 'stem-row');
            const name = f.name.replace(/\.wav$/, '');
            const cut = name.lastIndexOf(' - ');
            row.append(W.el('span', 'stem-name', cut >= 0 ? name.slice(cut + 3) : name), W.el('span', 'stem-len', f.seconds.toFixed(1) + ' s'));
            const save = button('pill-btn stem-save', 'Save', ACTION_STEM_SAVE, 'Save ' + f.name);
            save.dataset.id = String(i);
            row.append(save);
            return row;
          }));
        }
      }
    },
  };
}

/**
 * A room status in plain words (data/words.json "room", item 78). A room whose join-code service is
 * down says so after its usual line: the room keeps working, nobody new can join.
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
    if (theirs && theirs === mine) return word('room', 'versionSameNumber', { mine });
    return word('room', 'versionDiffer', { mine, theirs: theirs || word('room', 'versionOther') });
  }
  let text = '';
  if (s.reason === 'resynced') {
    text = s.back ? word('room', 'resyncedBack', { n: s.back }) : word('room', 'resynced');
    if (s.dropped) text += word('room', 'resyncedLost', { n: s.dropped });
  } else if (s.reason && hasWord('room', s.reason)) {
    text = word('room', s.reason);
  } else if (s.role === 'host') text = word('room', s.phase === 'open' ? 'hostOpen' : 'hostOpening');
  else if (s.role === 'guest') text = word('room', s.link ? 'guestIn' : 'guestJoining');
  // In a room that works, but out of touch with the join-code service: say what that means.
  const inRoom = (s.role === 'host' && s.phase === 'open') || (s.role === 'guest' && s.link);
  if (inRoom && s.server === false) text += word('room', 'serviceDown');
  return text;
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
 * Batch 3 (items 22 A, C): this player's own defaults, each a row of small buttons (the picked one
 * lit) and a line saying what it does. Kept on this PC (appPrefs.js), applied at once.
 *   PC piano octave    the note the PC keyboard's lowest key (Z) plays: C0 to C7 (the - and = keys move it too)
 *   Piano roll snap    the snap the piano roll starts with
 *   Playlist snap      the snap the playlist starts with
 *   New note length    the length a new note gets at first (then the last note touched, as before)
 * @param {Object<string, any>} [words]
 * @returns {{el: HTMLElement, update: (ui: UiState) => void}}
 */
export function createPrefsSetting(words) {
  const say = (/** @type {string} */ key, /** @type {string} */ fallback) => (words && typeof words[key] === 'string' ? words[key] : fallback);
  const el = W.el('div', 'setting-row prefs-setting');
  /** @type {{key: string, buttons: HTMLButtonElement[], values: number[]}[]} */
  const rows = [];
  /**
   * @param {string} key
   * @param {string} name
   * @param {string} about
   * @param {{value: number, label: string}[]} choices
   * @returns {void}
   */
  const row = (key, name, about, choices) => {
    const line = W.el('div', 'prefs-line');
    const cap = W.el('span', 'prefs-name', name);
    const box = W.el('div', 'prefs-choices');
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', name);
    const buttons = choices.map((c) => {
      const b = button('pill-btn prefs-pick', c.label, ACTION_SETTING_PICK);
      b.dataset.key = key;
      b.dataset.value = String(c.value);
      b.dataset.hint = 'settings.' + key + '|' + name + ': ' + c.label;
      b.setAttribute('role', 'radio');
      return b;
    });
    box.append(...buttons);
    line.append(cap, box);
    line.dataset.hint = 'settings.' + key;
    el.append(line, W.el('p', 'setting-say prefs-say', about));
    rows.push({ key, buttons, values: choices.map((c) => c.value) });
  };
  // The octave: the note the lowest PC key plays (C3 at 0, data/keymap.json piano.base 48).
  const octaves = [-3, -2, -1, 0, 1, 2, 3, 4].map((o) => ({ value: o, label: 'C' + (3 + o) }));
  row('pcOctave', say('settings.pcOctave', 'PC piano starts at'), say('settings.pcOctaveSay', 'The note the Z key plays. The - and = keys move it an octave too; it is kept.'), octaves);
  row('rollSnap', say('settings.rollSnap', 'Piano roll snap'), say('settings.rollSnapSay', 'What the piano roll snaps to when the game starts.'), SNAPS.map((s) => ({ value: Number(s.id), label: s.label })));
  row('plSnap', say('settings.plSnap', 'Playlist snap'), say('settings.plSnapSay', 'What the playlist snaps to when the game starts.'), /** @type {any} */ (PL_SNAP_CHOICES.filter((s) => s.prefs).map((s) => ({ value: s.id, label: s.label }))));
  row('noteLen', say('settings.noteLen', 'New note length'), say('settings.noteLenSay', 'How long a new note in the piano roll is at first. After that it takes the length of the last note you touched.'), NOTE_LENGTHS.map((s) => ({ value: s.id, label: s.label })));
  return {
    el,
    update(ui) {
      const p = /** @type {any} */ (ui.prefs || {});
      for (const r of rows) {
        r.buttons.forEach((b, i) => {
          const on = p[r.key] === r.values[i];
          W.setClass(b, 'is-on', on);
          b.setAttribute('aria-checked', on ? 'true' : 'false');
        });
      }
    },
  };
}

/**
 * Batch 3 (item 22 L): "Save as my preset" asks for a name. The field starts with the sound's name;
 * Enter or Save keeps it in My sounds (on this PC), Escape or Cancel calls it off. When My sounds
 * already has a sound of that kind and name, it says so and the button says "Replace".
 * @param {Object<string, any>} [words]   data/hints.json "screen"
 * @returns {{el: HTMLElement, update: (ui: UiState, song: any, mine: any[]) => void}}
 */
export function createMineAskDialog(words) {
  const say = (/** @type {string} */ key, /** @type {string} */ fallback) => (words && typeof words['mine.' + key] === 'string' ? words['mine.' + key] : fallback);
  const el = W.el('div', 'agree-pop mine-ask-pop');
  el.hidden = true;
  const backdrop = W.el('div', 'agree-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const card = W.el('div', 'agree-card mine-ask-card');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', say('askTitle', 'Save as my preset'));
  const title = W.el('p', 'agree-title', say('askTitle', 'Save as my preset'));
  const what = W.el('p', 'mine-ask-what');
  const icon = W.el('span', 'mine-ask-icon');
  const whatText = W.el('span', 'mine-ask-text');
  what.append(icon, whatText);
  const name = /** @type {HTMLInputElement} */ (W.el('input', 'text-field mine-ask-name'));
  name.type = 'text';
  name.spellcheck = false;
  name.autocomplete = 'off';
  name.maxLength = 40;
  name.dataset.live = ACTION_MINE_NAME;
  name.dataset.change = ACTION_MINE_NAME;
  name.dataset.enter = ACTION_MINE_SAVE;
  name.setAttribute('aria-label', say('askName', 'Name'));
  name.placeholder = say('askName', 'Name');
  // Whether the name is taken: a line that keeps its room, so nothing under it moves.
  const taken = W.el('p', 'mine-ask-taken');
  const foot = W.el('p', 'agree-foot', say('askFoot', 'Kept on this PC, in the Browser under My sounds. When you load it into a song, friends hear it too.'));
  const save = button('button button-main mine-ask-save', say('askSave', 'Save'), ACTION_MINE_SAVE);
  save.dataset.hint = 'mine.askSave';
  const cancel = button('button mine-ask-cancel', say('askCancel', 'Cancel'), ACTION_CANCEL);
  const buttons = W.group('mine-ask-buttons', [save, cancel]);
  card.append(title, what, name, taken, buttons, foot);
  el.append(backdrop, card);
  let shownFor = '';
  return {
    el,
    update(ui, song, mine) {
      const a = ui.mine ? ui.mine.ask : null;
      el.hidden = !a;
      if (!a) { shownFor = ''; return; }
      const t = song && song.tracks ? song.tracks[a.trackId] : null;
      const kind = t ? t.kind : 'synth';
      if (shownFor !== a.trackId) {
        shownFor = a.trackId;
        icon.replaceChildren(kindIcon(kind, 'mine-ask-kind'));
        name.value = a.name;
        name.defaultValue = a.name;
        queueMicrotask(() => { name.focus(); name.select(); });
      }
      W.setText(whatText, (t ? t.name : '') + ' · ' + (kind === 'sampler' ? say('kindSampler', 'sampler') : say('kindSynth', 'synth')));
      const typed = (document.activeElement === name ? name.value : a.name).trim().toLowerCase();
      const clash = !!typed && (mine || []).some((p) => p.kind === kind && p.name.toLowerCase() === typed);
      W.setText(taken, clash ? say('askTaken', 'My sounds already has a sound with this name: saving replaces it.') : '');
      W.setClass(taken, 'is-on', clash);
      W.setText(save, clash ? say('askReplace', 'Replace') : say('askSave', 'Save'));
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
  const prefs = createPrefsSetting(words);
  el.append(W.el('p', 'menu-title', 'Settings'), W.el('p', 'setting-group', 'Playing together'), sw.el,
    W.el('p', 'setting-group', 'MIDI keyboard'), midi.el,
    W.el('p', 'setting-group', words && typeof words['settings.browser'] === 'string' ? words['settings.browser'] : 'Browser'), preview.el,
    W.el('p', 'setting-group', words && typeof words['settings.notes'] === 'string' ? words['settings.notes'] : 'Notes and grids'), prefs.el);
  return { el, update: (ui) => { sw.update(ui); midi.update(ui); preview.update(ui); prefs.update(ui); } };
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
      W.setClass(words, 'is-error', inRoom ? ['unreachable', 'notFound', 'full', 'version', 'cannotConnect', 'taken', 'noPeerJs', 'badSong', 'outOfStep', 'codeLost'].includes(s.reason) : !!note && note.error);
    },
  };
}
