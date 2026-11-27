// What this player has open and selected: never sent to friends, never saved, never undone, never
// in the song (ARCHITECTURE.md, "Input and views"). app.js changes it; the views only read it.

/**
 * The name of the patch on a track as far as this player knows (the song does not keep preset
 * names), and whether it was changed since it was loaded.
 * @typedef {Object} PatchName
 * @property {string} id       preset id, '' when unknown
 * @property {string} name
 * @property {boolean} changed
 */

/**
 * @typedef {Object} UiState
 * @property {'title'|'work'} screen
 * @property {string} selectedTrack          track id, '' for none
 * @property {string[]} panes                the docked panes that are shown, oldest opened first
 * @property {Object<string, number>} paneSize   the height each pane was given with a splitter (CSS px, used as a share)
 * @property {boolean} browserOpen           the sound browser column is shown
 * @property {boolean} instOpen              the instrument window is shown
 * @property {'over'|'docked'} instMode      over the panes, or docked under them as one more pane
 * @property {{w: number, h: number}} room   the window size, for how many panes fit (main.js keeps it)
 * @property {number} envTab                 which envelope shows (0 based)
 * @property {number} lfoTab                 which LFO shows (0 based)
 * @property {string} openChoice             'scope|param' of the drop list that is open, or ''
 * @property {boolean} presetOpen            the preset list of the instrument window is open
 * @property {string} presetTag              preset kind filter, '' for all (shared by both lists)
 * @property {Object<string, PatchName>} patch   by track id
 * @property {string} renaming               track id whose name is being typed, or ''
 * @property {string} colorFor               track id whose colour picker is open, or ''
 * @property {string} selectedMod            mod route id (of the selected track), or ''
 * @property {string} activeKey              'scope|param' of the control being dragged, or ''
 * @property {any} modDrag                   the modDrag action in progress, or null
 * @property {any} soundDrag                 the soundDrag action in progress, or null
 * @property {{scope: string, index: number, part: string, at: number}|null} lfoHover
 * @property {number} pcBase                 lowest note of the PC keyboard piano
 * @property {Map<number, string>} held      pitch -> the track it was started on
 * @property {Object<number, Float32Array[]>} tables  wavetable frames by table index, for drawing
 * @property {Object<string, string>} tabs   the chosen tab of small view tab strips, by group
 *                                           (e.g. 'wave-osc1' -> 'table' for the 3D wavetable view)
 */

/**
 * The docked panes, in the order they stack from top to bottom. Each is a named place until its
 * stage builds it (view/placeholders.js).
 */
export const PANES = [
  { id: 'playlist', label: 'Playlist' },
  { id: 'sequencer', label: 'Sequencer' },
  { id: 'pianoroll', label: 'Piano roll' },
  { id: 'clips', label: 'Clips' },
  { id: 'mixer', label: 'Mixer' },
];

/** A pane's starting height share (CSS px) before a splitter changes it. */
export const PANE_DEFAULT_SIZE = { playlist: 240, sequencer: 200, pianoroll: 260, clips: 200, mixer: 220, instrument: 420 };

/** @returns {UiState} */
export function createUiState() {
  return {
    screen: 'title',
    selectedTrack: '',
    panes: ['playlist', 'sequencer'],
    paneSize: {},
    browserOpen: true,
    instOpen: true,
    instMode: 'over',
    room: { w: 1280, h: 760 },
    envTab: 0,
    lfoTab: 0,
    openChoice: '',
    presetOpen: false,
    presetTag: '',
    patch: {},
    renaming: '',
    colorFor: '',
    selectedMod: '',
    activeKey: '',
    modDrag: null,
    soundDrag: null,
    lfoHover: null,
    pcBase: 48,
    held: new Map(),
    tables: {},
    tabs: {},
  };
}

/**
 * How many docked panes fit one above the other in a window this tall (the instrument counts as
 * one when it is docked). A small window shows fewer at once; the oldest opened makes room.
 * @param {{w: number, h: number}} room
 * @returns {number}
 */
export function paneRoom(room) {
  if (room.h >= 980) return 4;
  if (room.h >= 700) return 3;
  return 2;
}

/**
 * Closes the oldest opened panes until the shown ones fit the window.
 * @param {UiState} ui
 * @returns {void}
 */
export function fitPanes(ui) {
  const room = paneRoom(ui.room) - (ui.instOpen && ui.instMode === 'docked' ? 1 : 0);
  while (ui.panes.length > Math.max(1, room)) ui.panes.shift();
}

/**
 * Closes every popover (drop lists, the preset list, the colour picker, renaming).
 * @param {UiState} ui
 * @returns {boolean} true when something was open
 */
export function closePopovers(ui) {
  const any = ui.openChoice !== '' || ui.presetOpen || ui.colorFor !== '' || ui.renaming !== '';
  ui.openChoice = '';
  ui.presetOpen = false;
  ui.colorFor = '';
  ui.renaming = '';
  return any;
}
