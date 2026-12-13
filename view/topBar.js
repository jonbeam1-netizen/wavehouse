// The workspace's top bar: the name and play-test number, play and stop, what Play starts (the
// picked pattern or the song), the pattern picker (view/patternList.js: the picked pattern's name,
// arrows, a list, + for a new one), the song position, the
// tempo, a button for every floating window and the Layout menu, undo and redo, voices and
// sound-thread load, the master meter, your own speaker volume and mute (these two are this
// player's, saved in the settings, not part of the song).
// Room is left on the right for the room code and the other players (stage 9).
// Item 57: Record beside Play and Stop (armed: notes you play while the music plays go into the
// picked pattern), then this player's own metronome, count-in (Off, 1 bar, 2 bars; only when
// recording) and "snap while recording". During a count-in the song position counts up to the
// start from below zero ("-01.1.1"). Item 105: on a PC the count-in and the snap sit in a small menu
// (the ▾ beside Record, ui.menu 'rec'), not in the bar; the phone's More sheet keeps its buttons.
// Stage 4: the Song menu has "Settings…" (view/dialogs.js createSettingsPanel), and the question
// "take sounds friends load?" (createAgreeDialog) opens over the workspace when a room is hosted or
// joined from the Online panel while it is not answered.
//
// A window's button: a hidden window shows and comes to the front, a window that lies behind comes
// to the front, the window in front hides (the same as its keys, written in the button's hint).
//
// Item 59: the bar has two rows. The first: the name and play-test number, the song, the transport,
// the pattern picker, the position and the tempo. The second starts with the hint bar
// (view/hintBar.js), right under the name, like the hint bar at the top left of the well-known
// pattern programs; then the window buttons, undo and redo, Online, the meters and your output.
// What each part does is said there (data/hints.json), not in tooltips.
// The two rows never wrap, so the bar keeps one height while the browser window is resized. Four
// bands, by the room the bar has in rem: wide, everything as above;
// mid, the window buttons fold into a "Windows" menu; narrow, also the song's name, its save mark
// and the Song menu move to the second row, and the name of the game, the count-in's caption, the
// Voices / Load captions and the master meter are left out (the play-test number stays); tight (a
// very small window), also the Voices / Load readout and the position's caption, and the hint bar
// and the pattern picker get narrower. The bands' limits are theme values (topbar-band-wide,
// topbar-band-mid, topbar-band-tight).
//
// Item 64, phone mode (ctx.phone): the same parts, laid out for a phone. One bar of essentials:
// play and stop, Pattern / Song, the pattern picker, the position, the tempo, undo and redo, the
// sticky Shift / Ctrl / Alt (a tap latches the key until it is tapped again; input/sticky.js) and a
// "More" button. More opens a sheet with the rest: the name and play-test number, the song and its
// Song File menu, loop, record, metronome, count-in, snap, Tap, Online, your volume and fullscreen.
// The hint bar is left out (a finger does not hover). Two rows on a narrow screen, one on a wide one
// (view/phone.css); the bands above are not used.

import * as W from './widgets/index.js';
import { STEPS_PER_BAR } from '../song/song.js';
import {
  ACTION_PLAY_TOGGLE, ACTION_STOP, ACTION_UNDO, ACTION_REDO, ACTION_TOGGLE_MUTE, ACTION_FULLSCREEN, ACTION_SCOPE_TOGGLE, ACTION_PANE_TOGGLE, ACTION_MENU, ACTION_SONG_RENAME_START, ACTION_SONG_RENAME,
  ACTION_REC_TOGGLE, ACTION_METRONOME_TOGGLE, ACTION_COUNT_IN_STEP, ACTION_REC_SNAP_TOGGLE, ACTION_CANCEL, ACTION_TAP_TEMPO, ACTION_LOOP_TOGGLE,
} from '../input/actions.js';
import { createSongMenu, createOnlinePanel, createAgreeDialog, createMineAskDialog } from './dialogs.js';
import { createLayoutMenu } from './layoutMenu.js';
import { createPatternPicker } from './patternList.js';
import { instWindowOf, frontWindow } from '../windows.js';
import { createHintBar } from './hintBar.js';
import { createTempoBox } from './tempoBox.js';
import { createHelpScreen } from './helpScreen.js';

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
 * @property {boolean} [metronome]   item 57: this player's click is on
 * @property {boolean} [scope]       item 119: this player's scope behind the windows is on
 * @property {boolean} [loop]        batch 2 (item 23 E): the room's loop is on (Song mode plays the loop region)
 * @property {number} [countIn]      bars of count-in before recording (0, 1, 2)
 * @property {boolean} [recSnap]     notes played while recording snap to the grid
 * @property {string} [snapLabel]    that grid's name ("1/16"), for the hint
 */

/** The count-in button's words, by bars. */
const COUNT_WORDS = ['Off', '1 bar', '2 bars'];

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
  b.append(icon(path));
  return b;
}

const SPEAKER = 'M2 6h3l4-3v10l-4-3H2zM11 5.5a3.5 3.5 0 0 1 0 5M12.6 3.6a6 6 0 0 1 0 8.8';
/** A round dot: record. */
const REC_DOT = 'M8 3.3a4.7 4.7 0 1 0 0 9.4a4.7 4.7 0 1 0 0-9.4z';
/** A metronome: its body as a frame (even-odd), the arm swung to the right, the foot. */
/** Batch 2 (item 23 E): two arrows chasing each other round (the loop). */
const LOOP = 'M2 9.5V5.5a1 1 0 0 1 1-1h8V2.5l3 3-3 3V6.5H4v3zM14 6.5v4a1 1 0 0 1-1 1H5v2l-3-3 3-3v2h7v-3z';
const METRONOME = 'M6.1 1.5h3.8l3.3 12.6H2.8zM6.9 3l-2.3 9.6h6.8L9.1 3zM7.5 11.3l3.9-7.6 1.05.55-3.9 7.6zM2 13.5h12V15H2z';
const SPEAKER_OFF = 'M2 6h3l4-3v10l-4-3H2zM11 6l4 4M15 6l-4 4';
/** Item 68: four corners pointing out (fill the screen) and pointing in (go back). */
const FULL_IN = 'M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4';
const FULL_OUT = 'M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4';
/** Item 119: the scope: a round screen with a leaning figure of eight (a Lissajous) on it. */
const SCOPE = 'M8 1.75a6.25 6.25 0 1 0 0 12.5a6.25 6.25 0 1 0 0-12.5zM8 8C11.13 7.38 11.98 5.91 9.9 4.71C7.82 3.51 6.97 4.98 8 8C9.03 11.02 8.18 12.49 6.1 11.29C4.02 10.09 4.87 8.62 8 8z';

/**
 * @param {{defs: Defs, name: string, playtest: string, date: string, windows: any, hints?: any, keymap?: any, phone?: boolean}} ctx
 *        windows: data/layouts.json (the windows there are, their names and keys, the built-in layouts)
 *        hints: data/hints.json (the hint bar's words)
 *        keymap: data/keymap.json (batch 6: the shortcut help screen)
 */
export function createTopBar(ctx) {
  const bar = W.el('header', 'topbar');
  const hintBar = createHintBar({ defs: ctx.defs, hints: ctx.hints || null });

  const brand = W.el('div', 'brand');
  const mark = W.svg('svg', { class: 'brand-mark', viewBox: '0 0 20 20', 'aria-hidden': 'true' });
  mark.append(W.svg('rect', { x: 1, y: 1, width: 18, height: 18, rx: 4 }), W.svg('path', { d: 'M4 11.5c1.6-5 3.2-5 4.8 0s3.2 5 4.8 0' }));
  const words = W.el('span', 'brand-words');
  const version = W.el('span', 'version-tag', 'Play-test ' + ctx.playtest);
  words.append(W.el('span', 'brand-name', ctx.name.toUpperCase()), version);
  brand.append(mark, words);
  brand.dataset.hint = 'top.brand|' + ctx.name + ' · play-test ' + ctx.playtest + ', ' + ctx.date;

  const play = iconButton(ACTION_PLAY_TOGGLE, 'Play / stop (Space)', 'M4.5 2.8v10.4L13 8z');
  const stop = iconButton(ACTION_STOP, 'Stop and go back to the start', 'M3.5 3.5h9v9h-9z');
  // Item 57: record, and this player's own metronome, count-in and snap while recording.
  // Batch 2 (item 23 E): the loop on or off (the same switch as the Playlist's Loop; the region is
  // drawn on the playlist's ruler). Lit while on; its picture never changes, so nothing moves.
  const loopBtn = iconButton(ACTION_LOOP_TOGGLE, 'Loop', LOOP);
  loopBtn.classList.add('loop-btn');
  const rec = iconButton(ACTION_REC_TOGGLE, 'Record', REC_DOT);
  rec.classList.add('rec-btn');
  const metro = iconButton(ACTION_METRONOME_TOGGLE, 'Metronome', METRONOME);
  metro.classList.add('metro-btn');
  const metroPath = /** @type {SVGPathElement} */ (metro.querySelector('path'));
  metroPath.setAttribute('fill-rule', 'evenodd');
  const countBtn = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn count-btn'));
  countBtn.type = 'button';
  countBtn.dataset.action = ACTION_COUNT_IN_STEP;
  const countValue = W.el('span', 'count-value', COUNT_WORDS[0]);
  countBtn.append(W.el('span', 'count-caption', 'Count-in'), countValue);
  const snapBtn = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn rec-snap', 'Snap'));
  snapBtn.type = 'button';
  snapBtn.dataset.action = ACTION_REC_SNAP_TOGGLE;
  // Item 105: the recording menu (PC): a small ▾ beside Record opens the count-in and the snap. The
  // ▾ is lit while Snap is on (the count-in, 1 bar from the start, shows itself when it counts).
  const recMore = /** @type {HTMLButtonElement} */ (W.el('button', 'tbtn rec-more'));
  recMore.type = 'button';
  recMore.dataset.action = ACTION_MENU;
  recMore.dataset.id = 'rec';
  recMore.dataset.hint = 'recMenu';
  recMore.setAttribute('aria-label', 'Recording: count-in and snap');
  recMore.setAttribute('aria-haspopup', 'menu');
  recMore.append(W.el('span', 'choice-caret'));
  const recPop = W.el('div', 'menu-pop rec-pop');
  recPop.hidden = true;
  const recBackdrop = W.el('div', 'choice-backdrop');
  recBackdrop.dataset.action = ACTION_CANCEL;
  const recSheet = W.el('div', 'menu-sheet rec-sheet');
  /** @type {HTMLButtonElement[]} */
  const countItems = COUNT_WORDS.map((word, bars) => {
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'menu-item layout-item rec-item'));
    b.type = 'button';
    b.dataset.action = ACTION_COUNT_IN_STEP;
    b.dataset.bars = String(bars);
    b.dataset.hint = 'countInStep';
    b.setAttribute('role', 'menuitemradio');
    b.append(W.el('span', 'layout-tick'), W.el('span', 'layout-name', bars === 0 ? 'Off' : word));
    return b;
  });
  const snapItem = /** @type {HTMLButtonElement} */ (W.el('button', 'menu-item layout-item rec-item'));
  snapItem.type = 'button';
  snapItem.dataset.action = ACTION_REC_SNAP_TOGGLE;
  snapItem.dataset.from = 'menu';
  snapItem.dataset.hint = 'recSnapToggle';
  snapItem.setAttribute('role', 'menuitemcheckbox');
  snapItem.append(W.el('span', 'layout-tick'), W.el('span', 'layout-name', 'Snap while recording'));
  recSheet.append(W.el('p', 'menu-title', 'Count-in'), ...countItems, W.el('div', 'menu-rule'), snapItem);
  recPop.append(recBackdrop, recSheet);
  const recWrap = W.el('span', 'rec-wrap');
  recWrap.append(recMore, recPop);

  // What Space plays: the picked pattern on a loop, or the playlist.
  const mode = W.createTabs({ group: 'playMode', tabs: [{ id: 'pattern', label: 'Pattern' }, { id: 'song', label: 'Song' }], look: 'segment' });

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
  const songMenuBtn = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn song-file-btn'));
  // Item 104: in a very small window it says "File ▾" (the word Song goes), so the hint bar has room.
  songMenuBtn.append(W.el('span', 'song-file-word', 'Song '), 'File \u25be');
  songMenuBtn.setAttribute('aria-label', 'Song File');
  songMenuBtn.type = 'button';
  songMenuBtn.dataset.action = ACTION_MENU;
  songMenuBtn.dataset.id = 'song';
  const songMenu = createSongMenu(ctx.hints && ctx.hints.screen ? ctx.hints.screen : undefined);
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
  // Batch 3 (item 22 L): "Save as my preset" asks for a name.
  const mineAsk = createMineAskDialog(ctx.hints && ctx.hints.screen ? ctx.hints.screen : {});

  // Item 86: the time from the start of the song (mm:ss.t), beside the bar, in the same box. Both
  // follow the sound clock (the engine's meter), never the frame rate.
  const pos = W.el('div', 'readout pos-readout');
  const posText = W.el('span', 'readout-value readout-fixed-7', '001.1.1');
  const barPart = W.el('span', 'pos-part');
  barPart.append(W.el('span', 'readout-caption', 'Bar'), posText);
  barPart.dataset.hint = 'top.pos';
  const timeText = W.el('span', 'readout-value readout-fixed-time', '00:00');
  const timePart = W.el('span', 'pos-part pos-time');
  timePart.append(timeText);
  timePart.dataset.hint = 'top.time';
  pos.append(barPart, W.el('span', 'pos-sep'), timePart);

  const limits = ctx.defs.limits;
  const bpmDef = { id: 'bpm', name: 'Tempo', kind: /** @type {'number'} */ ('number'), min: limits.bpmMin, max: limits.bpmMax, default: 120, curve: 'lin', unit: '', step: 0.01 };
  // Item 87: the tempo the FL way: the whole BPM and the hundredths are two drag zones (view/tempoBox.js).
  const tempo = createTempoBox({ def: bpmDef, scope: 'song', unit: 'BPM' });
  // Batch 1 (item 23 D): Tap tempo, right of the tempo (appTap.js). While tapping it is lit and the
  // tempo box shows the tapped tempo; the song's tempo is set once, when the tapping stops. Its word
  // never changes, so nothing beside it moves.
  const screenWords = ctx.hints && ctx.hints.screen ? ctx.hints.screen : {};
  const tapBtn = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn tap-btn', typeof screenWords['top.tap'] === 'string' ? screenWords['top.tap'] : 'Tap'));
  tapBtn.type = 'button';
  tapBtn.dataset.action = ACTION_TAP_TEMPO;

  const undo = iconButton(ACTION_UNDO, 'Undo (Ctrl+Z)', 'M6 3 2 7l4 4V8.5h4a2.5 2.5 0 0 1 0 5H8v2h2a4.5 4.5 0 0 0 0-9H6z');
  const redo = iconButton(ACTION_REDO, 'Redo (Ctrl+Y)', 'M10 3l4 4-4 4V8.5H6a2.5 2.5 0 0 0 0 5h2v2H6a4.5 4.5 0 0 1 0-9h4z');

  const load = W.el('div', 'readout');
  // Both keep the width of their longest value ("128", "100%"), so the bar does not shift as they count.
  const voicesText = W.el('span', 'readout-value readout-fixed-3', '0');
  const loadText = W.el('span', 'readout-value readout-fixed-4', '0%');
  load.append(W.el('span', 'readout-caption', 'Voices'), voicesText, W.el('span', 'readout-caption', 'Load'), loadText);
  load.dataset.hint = 'top.load';

  const meter = W.createMeter({ channels: 2, orient: 'h' });
  meter.el.style.setProperty('--meter-w', '5.5rem');
  meter.el.dataset.hint = 'top.meter';

  const volDef = { id: 'volume', name: 'Out', kind: /** @type {'number'} */ ('number'), min: 0, max: 1, default: 0.8, curve: 'lin', unit: '%' };
  const volume = W.createFader({ def: volDef, scope: 'local', orient: 'h', label: 'Your speaker volume' });
  volume.el.classList.add('bar-volume');
  const mute = iconButton(ACTION_TOGGLE_MUTE, 'Mute your speakers', SPEAKER);
  mute.classList.add('line-icon');
  // Item 68: the whole page fills the screen, or goes back (Esc too).
  const full = iconButton(ACTION_FULLSCREEN, 'Fill the screen', FULL_IN);
  full.classList.add('line-icon', 'full-btn');
  // Item 119: the scope behind the windows, beside Fullscreen. Its picture never changes (lit when on).
  const scopeBtn = iconButton(ACTION_SCOPE_TOGGLE, 'Show the scope behind the windows', SCOPE);
  scopeBtn.classList.add('line-icon', 'scope-btn');

  // The column at the left, and a button for every floating window.
  const views = W.el('div', 'view-toggles');
  views.setAttribute('role', 'group');
  views.setAttribute('aria-label', 'Windows');
  /** @type {Map<string, HTMLButtonElement>} */
  const toggles = new Map();
  const wins = /** @type {{id: string, title: string, key?: string}[]} */ ((ctx.windows && ctx.windows.windows) || []);
  // A window may go without a button (the Automation window opens from its clips; item 58).
  for (const v of [{ id: 'browser', title: 'Browser', key: 'Alt+B' }, ...wins.filter((w) => !(/** @type {any} */ (w)).noButton)]) {
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'view-toggle', v.title));
    b.type = 'button';
    b.dataset.action = ACTION_PANE_TOGGLE;
    b.dataset.id = v.id;
    // The hint bar names the window and its keys; what the button does is in data/hints.json.
    b.dataset.hint = 'paneToggle:' + v.id + '|' + v.title + (v.key ? ' (' + v.key + ')' : '');
    if (v.id === 'browser') b.classList.add('view-toggle-side');
    toggles.set(v.id, b);
    views.append(b);
  }
  // The Layout menu: built-in layouts, the player's own, tile helpers.
  const layoutBtn = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn layout-btn', 'Layout \u25be'));
  layoutBtn.type = 'button';
  layoutBtn.dataset.action = ACTION_MENU;
  layoutBtn.dataset.id = 'layout';
  const layoutMenu = createLayoutMenu({ layouts: (ctx.windows && ctx.windows.layouts) || [] });
  const layoutBox = W.el('div', 'layout-box');
  layoutBox.append(layoutBtn, layoutMenu.el);
  // When the bar is narrow the window buttons fold into a menu (the same buttons, in a list).
  const winsBtn = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn wins-btn', 'Windows \u25be'));
  winsBtn.type = 'button';
  winsBtn.dataset.action = ACTION_MENU;
  winsBtn.dataset.id = 'windows';
  const winsBackdrop = W.el('div', 'choice-backdrop wins-backdrop');
  winsBackdrop.dataset.action = ACTION_CANCEL;
  const winsPop = W.el('div', 'wins-pop');
  winsPop.append(winsBackdrop, views);
  const winGroup = W.group('topbar-group win-group', [winsBtn, winsPop, layoutBox]);

  // Shown only when the sound engine could not start, so a silent app is never a mystery.
  const engineNote = W.el('span', 'engine-note', 'No sound');
  engineNote.hidden = true;


  // Two rows (item 59): the hint bar starts the second, under the name.
  // Item 85: the controls sit in shaded clusters, each a box of its own (theme values topbar-cluster-*),
  // with a thin line between the parts of a cluster: the song; the transport with loop and record,
  // then the metronome, count-in and snap; what Play starts with the pattern picker; the position and
  // the time; the tempo with Tap. Second row: the hint bar; the windows with undo and redo (Online beside them);
  // the load, the meter, your volume and fullscreen.
  const div = () => W.el('span', 'topbar-cluster-div');
  songBox.classList.add('topbar-cluster', 'cl-song');
  pos.classList.add('topbar-cluster', 'cl-pos');
  /** @type {ReturnType<typeof createHelpScreen>|null} the help screen, made early in phone mode */
  let phoneHelp = null;
  const row1 = W.el('div', 'topbar-row topbar-row-1');
  const row2 = W.el('div', 'topbar-row topbar-row-2');
  // Item 64: the phone's sticky keys and More (made in either mode, shown only in phone mode).
  const phoneWords = (/** @type {string} */ key, /** @type {string} */ dflt) => (typeof screenWords[key] === 'string' ? screenWords[key] : dflt);
  /** @type {Map<string, HTMLButtonElement>} */
  const stickyBtns = new Map();
  const stickyGroup = W.el('div', 'topbar-cluster sticky-group');
  stickyGroup.setAttribute('role', 'group');
  stickyGroup.setAttribute('aria-label', phoneWords('phone.keys', 'Sticky keys'));
  for (const k of ['shift', 'ctrl', 'alt']) {
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn sticky-btn', phoneWords('phone.key.' + k, k)));
    b.type = 'button';
    b.dataset.sticky = k;
    b.setAttribute('aria-pressed', 'false');
    stickyBtns.set(k, b);
    stickyGroup.append(b);
  }
  const moreBtn = iconButton(ACTION_MENU, phoneWords('phone.more', 'More'), 'M2.5 4h11v1.6h-11zM2.5 7.2h11v1.6h-11zM2.5 10.4h11V12h-11z');
  moreBtn.dataset.id = 'more';
  moreBtn.classList.add('more-btn');
  const moreBackdrop = W.el('div', 'choice-backdrop more-backdrop');
  moreBackdrop.dataset.action = ACTION_CANCEL;
  const moreSheet = W.el('div', 'more-sheet');
  moreSheet.hidden = true;
  if (ctx.phone) {
    bar.classList.add('is-phone');
    // Row 1: the transport, what Play starts, the position, More. Row 2: the pattern and the tempo.
    // Row 3: the sticky keys, undo and redo. On a wide screen the three rows make one (view/phone.css).
    const row3 = W.el('div', 'topbar-row topbar-row-3');
    row1.append(
      W.group('topbar-cluster cl-transport', [W.group('topbar-group', [play, stop])]),
      W.group('topbar-cluster cl-mode', [mode.el]),
      pos,
      moreBtn,
    );
    row2.append(
      W.group('topbar-cluster cl-pattern', [patterns.el]),
      W.group('topbar-cluster topbar-group tempo-group', [tempo.el]),
    );
    row3.append(
      stickyGroup,
      W.group('topbar-cluster topbar-group cl-undo', [undo, redo]),
    );
    // The sheet: everything else, in the order of the PC's bar.
    moreSheet.append(
      W.group('more-row more-head', [brand, songBox]),
      W.group('more-row', [W.group('topbar-cluster topbar-group', [loopBtn, rec]), W.group('topbar-cluster topbar-group rec-group', [metro, countBtn, snapBtn]), W.group('topbar-cluster topbar-group', [tapBtn])]),
      W.group('more-row', [onlineBox, engineNote]),
      W.group('more-row', [W.group('topbar-cluster cl-out', [load, W.group('topbar-group out-group', [volume.el, mute]), W.group('topbar-group full-group', [scopeBtn, full])])]),
    );
    const help = createHelpScreen({ keymap: ctx.keymap || null, hints: ctx.hints || null });
    phoneHelp = help;
    bar.append(row1, row2, row3, moreBackdrop, moreSheet, agree.el, mineAsk.el, help.el);
  }
  if (!ctx.phone) row1.append(
    brand, songBox,
    W.group('topbar-cluster cl-transport', [W.group('topbar-group', [play, stop, loopBtn, rec, recWrap]), div(), W.group('topbar-group rec-group', [metro])]),
    W.group('topbar-cluster cl-pattern', [mode.el, div(), patterns.el]),
    pos,
    W.group('topbar-cluster topbar-group tempo-group', [tempo.el, tapBtn]),
  );
  if (!ctx.phone) row2.append(
    hintBar.el,
    // The window buttons and the Layout menu stay together.
    W.group('topbar-cluster cl-windows', [winGroup, div(), W.group('topbar-group', [undo, redo])]),
    // Online stays outside the clusters: its room for the players' chips is empty until a room is
    // hosted or joined (a box round it would show that empty room).
    onlineBox,
    W.el('span', 'topbar-spacer'),
    engineNote,
    W.group('topbar-cluster cl-out', [load, meter.el, div(),
      W.group('topbar-group out-group', [volume.el, mute]), div(),
      W.group('topbar-group full-group', [scopeBtn, full])]),
  );
  // Batch 6: the shortcut help screen (F1, Song File ▸ Shortcuts…).
  const help = phoneHelp || createHelpScreen({ keymap: ctx.keymap || null, hints: ctx.hints || null });
  if (!ctx.phone) bar.append(row1, row2, agree.el, mineAsk.el, help.el);
  let band = '';
  let bandRoom = '';
  let tenthsShown = true;
  let lastTenths = -1;

  /**
   * Picks the band for the room the bar has now. Only a new browser window size can change it.
   * @param {{w: number, h: number}} room
   * @returns {void}
   */
  function placeBand(room) {
    // Item 64: the phone's bar has its own arrangement (view/phone.css), with tenths of a second.
    if (ctx.phone) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    // The least room (in rem) for each band: theme values (data/themes/default.json, "Top bar bands").
    const wide = W.tokenNumber('--topbar-band-wide', 116);
    const mid = W.tokenNumber('--topbar-band-mid', 95.5);
    const tight = W.tokenNumber('--topbar-band-tight', 83.5);
    const snug = W.tokenNumber('--topbar-band-snug', 107);
    const key = room.w + 'x' + room.h + '@' + rem + ':' + wide + ':' + mid + ':' + tight + ':' + snug;
    if (key === bandRoom) return;
    bandRoom = key;
    const free = (bar.clientWidth || room.w) / rem;
    // Snug: the low end of the middle band, where the count-in's caption makes room for Tap tempo.
    W.setClass(bar, 'is-snug', free < snug && free >= mid);
    const now = free >= wide ? 'wide' : free >= mid ? 'mid' : free >= tight ? 'narrow' : 'tight';
    if (now === band) return;
    band = now;
    // Item 86: tenths of a second only where the bar is wide (they fit there); the time is written
    // again in its new form at the next meter.
    tenthsShown = band === 'wide';
    lastTenths = -1;
    W.setClass(bar, 'is-mid', band !== 'wide');
    W.setClass(bar, 'is-narrow', band === 'narrow' || band === 'tight');
    W.setClass(bar, 'is-tight', band === 'tight');
    // Narrow: the song's name, its mark and menu go to the second row, after the hint bar.
    if (band === 'narrow' || band === 'tight') { if (songBox.parentElement !== row2) row2.insertBefore(songBox, row2.children[1] || null); }
    else if (songBox.parentElement !== row1) row1.insertBefore(songBox, row1.children[1] || null);
  }
  let wasRenaming = false;
  let chipsKey = '';

  let lastStep = -1;

  /**
   * Item 86: the time shown for a song position: "mm:ss" (two minute digits from the start, Jon:
   * "00:00, just in case it's a long song"), with tenths ("mm:ss.t") where the bar is wide. From 100
   * minutes on (only the very end of a 1000-bar song at 40 BPM, the longest there is) "100:00"
   * without tenths. The box keeps the room of the longest form (view/style.css), so it never grows.
   * @param {number} tenths  tenths of a second from the start
   * @returns {string}
   */
  function timeWords(tenths) {
    const t = Math.max(0, Math.floor(tenths));
    const secs = Math.floor(t / 10);
    const min = Math.floor(secs / 60);
    const ss = String(secs % 60).padStart(2, '0');
    if (min >= 100) return min + ':' + ss;
    return String(min).padStart(2, '0') + ':' + ss + (tenthsShown ? '.' + (t % 10) : '');
  }

  return {
    el: bar,
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @param {BarStatus} s
     * @returns {void}
     */
    update(song, ui, s) {
      placeBand(ui.room);
      W.setClass(winsBtn, 'is-on', ui.menu === /** @type {any} */ ('windows'));
      // Item 64: the More sheet stays open under the Song File menu and the Online panel opened from it.
      const sheet = ctx.phone && (ui.menu === 'more' || ui.menu === 'song' || ui.menu === 'open' || ui.menu === 'export' || ui.menu === 'settings' || ui.menu === 'online');
      moreSheet.hidden = !sheet;
      W.setClass(moreBtn, 'is-on', !!sheet);
      W.setClass(bar, 'is-more', !!sheet);
      for (const [k, b] of stickyBtns) {
        const on = !!ui.sticky && !!(/** @type {any} */ (ui.sticky))[k];
        W.setClass(b, 'is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      W.setClass(winGroup, 'is-open', ui.menu === /** @type {any} */ ('windows'));
      W.setClass(play, 'is-on', s.playing);
      // Record: armed (the dot lit), recording (armed while the music plays: the button lit).
      W.setClass(rec, 'is-armed', ui.recArmed);
      W.setClass(rec, 'is-recording', ui.recArmed && s.playing);
      rec.setAttribute('aria-pressed', ui.recArmed ? 'true' : 'false');
      W.setClass(loopBtn, 'is-lit', !!s.loop);
      loopBtn.setAttribute('aria-pressed', s.loop ? 'true' : 'false');
      W.setClass(metro, 'is-lit', !!s.metronome);
      metro.setAttribute('aria-pressed', s.metronome ? 'true' : 'false');
      const bars = s.countIn === 1 || s.countIn === 2 ? s.countIn : 0;
      W.setText(countValue, COUNT_WORDS[bars]);
      W.setClass(countBtn, 'is-on', bars > 0);
      W.setClass(snapBtn, 'is-on', !!s.recSnap);
      snapBtn.setAttribute('aria-pressed', s.recSnap ? 'true' : 'false');
      // Item 105: the recording menu.
      const recOpen = ui.menu === /** @type {any} */ ('rec');
      recPop.hidden = !recOpen;
      W.setClass(recMore, 'is-open', recOpen);
      W.setClass(recMore, 'is-lit', !!s.recSnap);
      recMore.setAttribute('aria-expanded', recOpen ? 'true' : 'false');
      countItems.forEach((b, i) => { W.setClass(b, 'is-current', i === bars); b.setAttribute('aria-checked', i === bars ? 'true' : 'false'); });
      W.setClass(snapItem, 'is-current', !!s.recSnap);
      snapItem.setAttribute('aria-checked', s.recSnap ? 'true' : 'false');
      mode.update({ selected: ui.playMode });
      patterns.update(song, ui);
      // The selected tab is what Play starts next; a dot marks what is playing now (the room's music).
      for (const b of mode.el.querySelectorAll('[data-id]')) {
        const el = /** @type {HTMLElement} */ (b);
        W.setClass(el, 'is-playing', s.playing && el.dataset.id === ui.playingMode);
      }
      const now = s.playing ? ({ pattern: 'a pattern', song: 'the song' })[/** @type {'pattern'} */ (ui.playingMode)] || 'music' : '';
      play.setAttribute('aria-label', s.playing ? 'Playing ' + now + '. Stop (Space)' : 'Play ' + ({ pattern: 'the pattern', song: 'the song' })[/** @type {'pattern'} */ (ui.playMode)] + ' (Space)');
      // The song's name, renamed in place.
      W.setText(songName, song.name || 'Untitled');
      // The name has a fixed width (item 51): a long one is cut short, so the whole name is in the hint bar.
      songName.dataset.hint = 'top.songName|' + (song.name || 'Untitled');
      songName.hidden = ui.renamingSong;
      songInput.hidden = !ui.renamingSong;
      if (ui.renamingSong && !wasRenaming) { songInput.value = song.name; songInput.defaultValue = song.name; songInput.focus(); songInput.select(); }
      wasRenaming = ui.renamingSong;
      const sv = ui.save;
      W.setText(saved, !sv.available ? 'Not saved here' : sv.dirty ? 'Saving\u2026' : sv.lastSavedAt ? 'Saved' : '');
      saved.dataset.hint = !sv.available ? 'top.notSaved' : 'top.saved';
      W.setClass(saved, 'is-warn', !sv.available);
      W.setClass(songMenuBtn, 'is-on', ui.menu === 'song' || ui.menu === 'open' || ui.menu === 'export' || ui.menu === 'settings');
      songMenu.update(ui, song);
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
          chip.dataset.hint = (p.sounds ? 'top.player.sounds' : 'top.player.noSounds') + '|' + p.name + (p.host ? ' (host)' : '') + (p.id === r.me ? ' (you)' : '');
          return chip;
        }));
      }
      online.update(ui);
      agree.update(ui);
      mineAsk.update(ui, song, /** @type {any} */ (ctx.defs).mine || []);
      help.update(ui);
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
      engineNote.dataset.hint = 'top.engineNote' + (s.engineError ? '|' + s.engineError : '');
      // Shown as off, never switched off for real: a switched-off button swallows the click, and
      // this picture is one frame behind the store. A click on Redo straight after Undo landed on
      // a Redo that still looked (and was) off, so nothing happened. app.js asks the store, which
      // knows whether there is something to undo or redo.
      for (const [b, can] of /** @type {[HTMLButtonElement, boolean][]} */ ([[undo, s.canUndo], [redo, s.canRedo]])) {
        b.setAttribute('aria-disabled', can ? 'false' : 'true');
        W.setClass(b, 'is-unavailable', !can);
      }
      // While Tap tempo is under way the box shows the tapped tempo (the song's is set when it stops).
      const tapping = !!ui.tap && ui.tap.count > 0;
      tempo.update({ value: tapping && ui.tap.bpm > 0 ? ui.tap.bpm : song.bpm, active: ui.activeKey === 'song|bpm' || (tapping && ui.tap.bpm > 0) });
      W.setClass(tapBtn, 'is-on', tapping);
      tapBtn.setAttribute('aria-pressed', tapping ? 'true' : 'false');
      volume.update({ value: s.volume, active: ui.activeKey === 'local|volume' });
      const muted = s.muted || s.mutedByAddress;
      W.setClass(mute, 'is-lit', muted);
      mute.disabled = s.mutedByAddress;
      const label = s.mutedByAddress ? 'Muted by the address (?mute=1)' : muted ? 'Unmute your speakers' : 'Mute your speakers';
      mute.setAttribute('aria-label', label);
      const path = /** @type {SVGPathElement} */ (mute.querySelector('path'));
      const want = muted ? SPEAKER_OFF : SPEAKER;
      if (path.getAttribute('d') !== want) path.setAttribute('d', want);
      W.setClass(scopeBtn, 'is-lit', !!s.scope);
      scopeBtn.setAttribute('aria-pressed', s.scope ? 'true' : 'false');
      scopeBtn.setAttribute('aria-label', s.scope ? 'Hide the scope behind the windows' : 'Show the scope behind the windows');
      W.setClass(full, 'is-lit', !!ui.fullscreen);
      full.setAttribute('aria-pressed', ui.fullscreen ? 'true' : 'false');
      full.setAttribute('aria-label', ui.fullscreen ? 'Leave fullscreen (Esc)' : 'Fill the screen');
      const fullPath = /** @type {SVGPathElement} */ (full.querySelector('path'));
      const fullWant = ui.fullscreen ? FULL_OUT : FULL_IN;
      if (fullPath.getAttribute('d') !== fullWant) fullPath.setAttribute('d', fullWant);
    },
    /** The hint bar, for the check pages and GAME.debug. */
    hintBar,
    /**
     * The hint bar: what is under the pointer or being moved.
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    hint(song, ui) { hintBar.update(song, ui); },
    /**
     * @param {import('../engine/messages.js').Meter} m
     * @param {number} now
     * @param {number} fromStep   where play starts (shown while stopped)
     * @param {number} [bpm]       the song's tempo, for the time (item 86)
     * @returns {void}
     */
    meter(m, now, fromStep, bpm) {
      meter.update({ peaks: m.master, now });
      W.setText(voicesText, String(m.voices));
      W.setText(loadText, Math.round(m.load * 100) + '%');
      // The sound thread keeps time even when stopped; the position
      // shown is the song's only while playing.
      // Item 86: the time at the same place, from the song's tempo (one step is a sixteenth: 15 / bpm
      // seconds). While stopped it is the play start's; during a count-in it waits at the start.
      const at = Math.max(0, m.playing ? (m.step || 0) : (fromStep || 0));
      const tenths = Math.floor((at * 150) / Math.max(1, bpm || 120) + 1e-6);
      if (tenths !== lastTenths) {
        lastTenths = tenths;
        W.setText(timeText, timeWords(tenths));
      }
      // A count-in counts up to the start from below zero ("-01.1.1"): the same width as a bar number.
      if (m.countIn > 0 && !m.playing) {
        const left = -Math.ceil(m.countIn - 1e-6);
        if (left !== lastStep) {
          lastStep = left;
          const bar = Math.floor(left / STEPS_PER_BAR);
          const r = left - bar * STEPS_PER_BAR;
          W.setText(posText, '-' + String(-bar).padStart(2, '0') + '.' + (Math.floor(r / 4) + 1) + '.' + (r % 4 + 1));
        }
        return;
      }
      const step = Math.max(0, Math.floor(m.playing ? (m.step || 0) : fromStep));
      if (step !== lastStep) {
        lastStep = step;
        W.setText(posText, String(Math.floor(step / STEPS_PER_BAR) + 1).padStart(3, '0') + '.' + (Math.floor(step / 4) % 4 + 1) + '.' + (step % 4 + 1));
      }
    },
  };
}
