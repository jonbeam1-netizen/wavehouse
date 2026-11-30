// The workspace's top bar: the name and play-test number, play and stop, what Play starts (the
// picked pattern or the song), the pattern picker (view/patternList.js: the picked pattern's name,
// arrows, a list, + for a new one), the song position, the
// tempo, a button for every floating window and the Layout menu, undo and redo, voices and
// sound-thread load, the master meter, your own speaker volume and mute (these two are this
// player's, saved in the settings, not part of the song).
// Room is left on the right for the room code and the other players (stage 9).
// Stage 4: the Song menu has "Settings…" (view/dialogs.js createSettingsPanel), and the question
// "take sounds friends load?" (createAgreeDialog) opens over the workspace when a room is hosted or
// joined from the Online panel while it is not answered.
//
// A window's button: a hidden window shows and comes to the front, a window that lies behind comes
// to the front, the window in front hides (the same as its keys, written in the button's hint).

import * as W from './widgets/index.js';
import { STEPS_PER_BAR } from '../song/song.js';
import { ACTION_PLAY_TOGGLE, ACTION_STOP, ACTION_UNDO, ACTION_REDO, ACTION_TOGGLE_MUTE, ACTION_PANE_TOGGLE, ACTION_MENU, ACTION_SONG_RENAME_START, ACTION_SONG_RENAME } from '../input/actions.js';
import { createSongMenu, createOnlinePanel, createAgreeDialog } from './dialogs.js';
import { createLayoutMenu } from './layoutMenu.js';
import { createPatternPicker } from './patternList.js';
import { instWindowOf, frontWindow } from '../windows.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * What the top bar shows besides the song.
 * @typedef {Object} BarStatus
 * @property {boolean} playing
 * @property {boolean} canUndo
 * @property {boolean} canRedo
 * @property {boolean} muted
 * @property {boolean} mutedByAddress
 * @property {number} volume         this player's speaker volume 0..1
 * @property {string} engine         'off' | 'starting' | 'running' | 'failed'
 * @property {string} [engineError]  why it failed
 */

/**
 * A small SVG icon in a 16 x 16 box.
 * @param {string} d
 * @returns {SVGElement}
 */
function icon(d) {
  const s = W.svg('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' });
  s.append(W.svg('path', { d }));
  return s;
}

/**
 * @param {string} action
 * @param {string} label
 * @param {string} path
 * @returns {HTMLButtonElement}
 */
function iconButton(action, label, path) {
  const b = /** @type {HTMLButtonElement} */ (W.el('button', 'tbtn'));
  b.type = 'button';
  b.dataset.action = action;
  b.setAttribute('aria-label', label);
  b.title = label;
  b.append(icon(path));
  return b;
}

const SPEAKER = 'M2 6h3l4-3v10l-4-3H2zM11 5.5a3.5 3.5 0 0 1 0 5M12.6 3.6a6 6 0 0 1 0 8.8';
const SPEAKER_OFF = 'M2 6h3l4-3v10l-4-3H2zM11 6l4 4M15 6l-4 4';

/**
 * @param {{defs: Defs, name: string, playtest: string, date: string, windows: any}} ctx
 *        windows: data/layouts.json (the windows there are, their names and keys, the built-in layouts)
 */
export function createTopBar(ctx) {
  const bar = W.el('header', 'topbar');

  const brand = W.el('div', 'brand');
  const mark = W.svg('svg', { class: 'brand-mark', viewBox: '0 0 20 20', 'aria-hidden': 'true' });
  mark.append(W.svg('rect', { x: 1, y: 1, width: 18, height: 18, rx: 4 }), W.svg('path', { d: 'M4 11.5c1.6-5 3.2-5 4.8 0s3.2 5 4.8 0' }));
  const words = W.el('span', 'brand-words');
  const version = W.el('span', 'version-tag', 'Play-test ' + ctx.playtest);
  version.title = 'Play-test ' + ctx.playtest + ', ' + ctx.date;
  words.append(W.el('span', 'brand-name', ctx.name.toUpperCase()), version);
  brand.append(mark, words);

  const play = iconButton(ACTION_PLAY_TOGGLE, 'Play / stop (Space)', 'M4.5 2.8v10.4L13 8z');
  const stop = iconButton(ACTION_STOP, 'Stop and go back to the start', 'M3.5 3.5h9v9h-9z');

  // What Space plays: the picked pattern on a loop, or the playlist.
  const mode = W.createTabs({ group: 'playMode', tabs: [{ id: 'pattern', label: 'Pattern' }, { id: 'song', label: 'Song' }], look: 'segment' });
  mode.el.title = 'What Play starts next. Pattern: loop the picked pattern, with every instrument in it. Song: play the playlist. The tab with the green dot is what plays now.';

  // Which pattern is picked: the sequencer and the piano roll show it, the playlist places it.
  const patterns = createPatternPicker();

  // The song: its name (click to rename), whether it is saved, and the Song menu.
  const songName = /** @type {HTMLButtonElement} */ (W.el('button', 'song-name'));
  songName.type = 'button';
  songName.dataset.action = ACTION_SONG_RENAME_START;
  const songInput = /** @type {HTMLInputElement} */ (W.el('input', 'text-field song-name-input'));
  songInput.type = 'text';
  songInput.maxLength = 64;
  songInput.dataset.change = ACTION_SONG_RENAME;
  songInput.setAttribute('aria-label', 'Song name');
  songInput.hidden = true;
  const saved = W.el('span', 'save-mark');
  const songMenuBtn = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn', 'Song \u25be'));
  songMenuBtn.type = 'button';
  songMenuBtn.dataset.action = ACTION_MENU;
  songMenuBtn.dataset.id = 'song';
  const songMenu = createSongMenu();
  const songBox = W.el('div', 'song-box');
  songBox.append(songName, songInput, saved, songMenuBtn, songMenu.el);

  // Online: the button, the room's code and its players.
  const onlineBtn = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn online-btn', 'Online'));
  onlineBtn.type = 'button';
  onlineBtn.dataset.action = ACTION_MENU;
  onlineBtn.dataset.id = 'online';
  const roomChips = W.el('div', 'room-chips');
  const online = createOnlinePanel({ version: ctx.playtest });
  const onlineBox = W.el('div', 'online-box');
  onlineBox.append(onlineBtn, roomChips, online.el);
  // Asked once, on the way into a room, while "take sounds from friends" is not answered.
  const agree = createAgreeDialog({ maxSeconds: ctx.defs.limits.maxSoundSeconds });

  const pos = W.el('div', 'readout');
  const posText = W.el('span', 'readout-value', '001.1.1');
  pos.append(W.el('span', 'readout-caption', 'Bar'), posText);

  const limits = ctx.defs.limits;
  const bpmDef = { id: 'bpm', name: 'Tempo', kind: /** @type {'number'} */ ('number'), min: limits.bpmMin, max: limits.bpmMax, default: 120, curve: 'lin', unit: '', step: 0.01 };
  const tempo = W.createNumberBox({ def: bpmDef, scope: 'song', unit: 'BPM', digits: 2 });

  const undo = iconButton(ACTION_UNDO, 'Undo (Ctrl+Z)', 'M6 3 2 7l4 4V8.5h4a2.5 2.5 0 0 1 0 5H8v2h2a4.5 4.5 0 0 0 0-9H6z');
  const redo = iconButton(ACTION_REDO, 'Redo (Ctrl+Y)', 'M10 3l4 4-4 4V8.5H6a2.5 2.5 0 0 0 0 5h2v2H6a4.5 4.5 0 0 1 0-9h4z');

  const load = W.el('div', 'readout');
  // Both keep the width of their longest value ("128", "100%"), so the bar does not shift as they count.
  const voicesText = W.el('span', 'readout-value readout-fixed-3', '0');
  const loadText = W.el('span', 'readout-value readout-fixed-4', '0%');
  load.append(W.el('span', 'readout-caption', 'Voices'), voicesText, W.el('span', 'readout-caption', 'Load'), loadText);
  load.title = 'Notes sounding now, and how busy the sound thread is (100% = one core full)';

  const meter = W.createMeter({ channels: 2, orient: 'h' });
  meter.el.style.setProperty('--meter-w', '5.5rem');
  meter.el.title = 'Master level';

  const volDef = { id: 'volume', name: 'Out', kind: /** @type {'number'} */ ('number'), min: 0, max: 1, default: 0.8, curve: 'lin', unit: '%' };
  const volume = W.createFader({ def: volDef, scope: 'local', orient: 'h', label: 'Your speaker volume' });
  volume.el.classList.add('bar-volume');
  volume.el.title = 'Your speaker volume (only on this PC)';
  const mute = iconButton(ACTION_TOGGLE_MUTE, 'Mute your speakers', SPEAKER);
  mute.classList.add('line-icon');

  // The column at the left, and a button for every floating window.
  const views = W.el('div', 'view-toggles');
  views.setAttribute('role', 'group');
  views.setAttribute('aria-label', 'Windows');
  /** @type {Map<string, HTMLButtonElement>} */
  const toggles = new Map();
  const wins = /** @type {{id: string, title: string, key?: string}[]} */ ((ctx.windows && ctx.windows.windows) || []);
  for (const v of [{ id: 'browser', title: 'Browser', key: 'Alt+B' }, ...wins]) {
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'view-toggle', v.title));
    b.type = 'button';
    b.dataset.action = ACTION_PANE_TOGGLE;
    b.dataset.id = v.id;
    const key = v.key ? ' (' + v.key + ')' : '';
    b.title = v.id === 'browser'
      ? 'Show or hide the column with the tracks and the sounds' + key
      : v.id === 'instrument'
        ? 'The instrument of the picked track' + key + ': open it, bring it to the front, or shrink it to its bar in the tray'
        : v.title + key + ': show it, bring it to the front, or hide it';
    if (v.id === 'browser') b.classList.add('view-toggle-side');
    toggles.set(v.id, b);
    views.append(b);
  }
  // The Layout menu: built-in layouts, the player's own, tile helpers.
  const layoutBtn = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn layout-btn', 'Layout \u25be'));
  layoutBtn.type = 'button';
  layoutBtn.dataset.action = ACTION_MENU;
  layoutBtn.dataset.id = 'layout';
  layoutBtn.title = 'Layouts: where the windows are. Pick one, keep your own, tidy the desk.';
  const layoutMenu = createLayoutMenu({ layouts: (ctx.windows && ctx.windows.layouts) || [] });
  const layoutBox = W.el('div', 'layout-box');
  layoutBox.append(layoutBtn, layoutMenu.el);

  // Shown only when the sound engine could not start, so a silent app is never a mystery.
  const engineNote = W.el('span', 'engine-note', 'No sound');
  engineNote.hidden = true;


  bar.append(
    brand, songBox, W.el('span', 'topbar-sep'),
    W.group('topbar-group', [play, stop]), mode.el, patterns.el, pos, tempo.el,
    // The window buttons and the Layout menu stay together when the bar wraps.
    W.group('topbar-group win-group', [views, layoutBox]),
    W.el('span', 'topbar-spacer'),
    W.group('topbar-group', [undo, redo]), onlineBox, engineNote, load, meter.el,
    W.group('topbar-group out-group', [volume.el, mute]),
    agree.el,
  );
  let wasRenaming = false;
  let chipsKey = '';

  let lastStep = -1;

  return {
    el: bar,
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @param {BarStatus} s
     * @returns {void}
     */
    update(song, ui, s) {
      W.setClass(play, 'is-on', s.playing);
      mode.update({ selected: ui.playMode });
      patterns.update(song, ui);
      // The selected tab is what Play starts next; a dot marks what is playing now (the room's music).
      for (const b of mode.el.querySelectorAll('[data-id]')) {
        const el = /** @type {HTMLElement} */ (b);
        W.setClass(el, 'is-playing', s.playing && el.dataset.id === ui.playingMode);
      }
      const now = s.playing ? ({ pattern: 'a pattern', song: 'the song' })[/** @type {'pattern'} */ (ui.playingMode)] || 'music' : '';
      play.title = s.playing ? 'Playing ' + now + '. Stop (Space)' : 'Play ' + ({ pattern: 'the pattern', song: 'the song' })[/** @type {'pattern'} */ (ui.playMode)] + ' (Space)';
      // The song's name, renamed in place.
      W.setText(songName, song.name || 'Untitled');
      // The name has a fixed width (item 51): a long one is cut short, so the whole name is in the hint.
      songName.title = (song.name || 'Untitled') + ' (click to rename)';
      songName.hidden = ui.renamingSong;
      songInput.hidden = !ui.renamingSong;
      if (ui.renamingSong && !wasRenaming) { songInput.value = song.name; songInput.defaultValue = song.name; songInput.focus(); songInput.select(); }
      wasRenaming = ui.renamingSong;
      const sv = ui.save;
      W.setText(saved, !sv.available ? 'Not saved here' : sv.dirty ? 'Saving\u2026' : sv.lastSavedAt ? 'Saved' : '');
      saved.title = !sv.available ? 'Songs cannot be kept in this browser (private window or storage blocked). Use Song \u25b8 Save to a file.' : 'Saved in this browser as you work';
      W.setClass(saved, 'is-warn', !sv.available);
      W.setClass(songMenuBtn, 'is-on', ui.menu === 'song' || ui.menu === 'open' || ui.menu === 'export' || ui.menu === 'settings');
      songMenu.update(ui);
      // Online: the players of the room as coloured chips.
      const r = ui.online;
      const inRoom = !!r && r.role !== 'none';
      W.setText(onlineBtn, inRoom ? (r.code || 'Room') : 'Online');
      W.setClass(onlineBtn, 'is-on', inRoom);
      W.setClass(onlineBtn, 'is-warn', inRoom && r.role === 'guest' && !r.link);
      const ck = inRoom ? JSON.stringify(r.players) + r.me : '';
      if (ck !== chipsKey) {
        chipsKey = ck;
        roomChips.replaceChildren(...(inRoom ? r.players : []).map((/** @type {any} */ p) => {
          const chip = W.el('span', 'player' + (p.id === r.me ? ' is-me' : ''), (p.name || '?').slice(0, 1).toUpperCase());
          chip.style.setProperty('--player-color', 'var(--track-' + p.color + ')');
          chip.title = p.name + (p.host ? ' (host)' : '') + (p.id === r.me ? ' (you)' : '') + (p.sounds ? ' · takes sounds friends load' : ' · does not take sounds friends load');
          return chip;
        }));
      }
      online.update(ui);
      agree.update(ui);
      // A window's button is lit while it shows, and marked when it is the one in front.
      const front = frontWindow(ui.win);
      for (const [id, b] of toggles) {
        const win = id === 'instrument' ? instWindowOf(ui.win, ui.selectedTrack) : id;
        const on = id === 'browser' ? ui.browserOpen : !!win && !!ui.win.wins[win] && ui.win.wins[win].shown;
        W.setClass(b, 'is-on', on);
        W.setClass(b, 'is-front', on && id !== 'browser' && win === front);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      W.setClass(layoutBtn, 'is-on', ui.menu === 'layout');
      layoutMenu.update(ui);
      engineNote.hidden = s.engine !== 'failed';
      engineNote.title = s.engineError ? 'The sound engine could not start: ' + s.engineError : '';
      // Shown as off, never switched off for real: a switched-off button swallows the click, and
      // this picture is one frame behind the store. A click on Redo straight after Undo landed on
      // a Redo that still looked (and was) off, so nothing happened. app.js asks the store, which
      // knows whether there is something to undo or redo.
      for (const [b, can] of /** @type {[HTMLButtonElement, boolean][]} */ ([[undo, s.canUndo], [redo, s.canRedo]])) {
        b.setAttribute('aria-disabled', can ? 'false' : 'true');
        W.setClass(b, 'is-unavailable', !can);
      }
      tempo.update({ value: song.bpm, active: ui.activeKey === 'song|bpm' });
      volume.update({ value: s.volume, active: ui.activeKey === 'local|volume' });
      const muted = s.muted || s.mutedByAddress;
      W.setClass(mute, 'is-lit', muted);
      mute.disabled = s.mutedByAddress;
      const label = s.mutedByAddress ? 'Muted by the address (?mute=1)' : muted ? 'Unmute your speakers' : 'Mute your speakers';
      mute.title = label;
      mute.setAttribute('aria-label', label);
      const path = /** @type {SVGPathElement} */ (mute.querySelector('path'));
      const want = muted ? SPEAKER_OFF : SPEAKER;
      if (path.getAttribute('d') !== want) path.setAttribute('d', want);
    },
    /**
     * @param {import('../engine/messages.js').Meter} m
     * @param {number} now
     * @param {number} fromStep   where play starts (shown while stopped)
     * @returns {void}
     */
    meter(m, now, fromStep) {
      meter.update({ peaks: m.master, now });
      W.setText(voicesText, String(m.voices));
      W.setText(loadText, Math.round(m.load * 100) + '%');
      // The sound thread keeps time even when stopped; the position
      // shown is the song's only while playing.
      const step = Math.max(0, Math.floor(m.playing ? (m.step || 0) : fromStep));
      if (step !== lastStep) {
        lastStep = step;
        W.setText(posText, String(Math.floor(step / STEPS_PER_BAR) + 1).padStart(3, '0') + '.' + (Math.floor(step / 4) % 4 + 1) + '.' + (step % 4 + 1));
      }
    },
  };
}
