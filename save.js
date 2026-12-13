// The one save entry (build rule 10): one plain object holding the settings.
// Songs are not stored here: they live in the song library (songFiles.js, IndexedDB). This entry only
// remembers which library song was open last (lastSongId), so it can be opened again on the next visit.
import { SAVE_VERSION } from './version.js';
import { SNAPS, NOTE_LENGTHS } from './uiState.js';

const KEY = 'wavehouse.v' + SAVE_VERSION;

/**
 * @typedef {Object} Settings
 * @property {number} volume       master volume, 0 to 1
 * @property {boolean} muted
 * @property {string} lastSongId   the library id of the song open last ('' = none)
 * @property {string} playerName   the name this player uses in a room ('' = not chosen yet)
 * @property {'reset'|'type'} doubleClick   what a double-click on a knob does (the synth's Setup page)
 * @property {boolean} blockRoutes  copying, swapping and resetting an oscillator or filter takes its modulation routes along
 * @property {''|'yes'|'no'} acceptSounds   take sounds friends load (their own sound files) in a room:
 *           '' = not answered yet (the title screen asks before joining; treated as no), 'yes', 'no'
 * @property {{current: Object<string, any>, last: Object<string, string>, own: {name: string, snap: any}[]}} layouts
 *           where the floating windows are (appWindows.js keeps it): `current` is the layout as it was
 *           left, by size class of the browser window; `last` the layout picked last, by size class;
 *           `own` the player's own named layouts. Each layout is a Snapshot (windows.js)
 * @property {boolean} metronome    item 57 C: the click on every beat while the music plays
 * @property {0|1|2} countIn        item 57 C: bars of clicks before recording starts (0 = none)
 * @property {boolean} recSnap      item 57 A: notes played while recording land on the piano roll's grid
 * @property {boolean} compact      item 74: the Sequencer and the Playlist show their left columns narrow
 * @property {boolean} follow       batch 2 (item 22 H): while playing, the Playlist and the Piano roll
 *           turn the page when the play marker leaves the view
 * @property {boolean} preview      batch 1: a click on a sound in the Browser plays it (a short, quiet preview)
 * @property {number} pcOctave      batch 3 (item 22 A): the PC piano's octave shift (0 = its lowest key plays
 *           data/keymap.json piano.base); the - and = keys change it too, and it is kept
 * @property {number} rollSnap      batch 3 (item 22 C): the piano roll's snap a visit starts with (ticks)
 * @property {string|number} plSnap   batch 3 (item 22 C): the playlist's snap a visit starts with (item 95:
 *           a snap id of data/playlistSnap.json; older versions kept steps: 16, 4 or 1)
 * @property {number} noteLen       batch 3 (item 22 C): the length a new piano roll note gets at first (ticks)
 * @property {string} midiInput     item 57 B: which MIDI keyboard plays: '' = none (Web MIDI is not
 *           even asked for), 'all' = any keyboard that is plugged in, else one input's id
 * @property {boolean} scope        item 119: the scope behind the windows is on (the top bar's button)
 * @property {string[]} browserFolded   item 94: the Browser's sections this player folded to their caption
 *           ('own', 'mine', 'synth', 'kits', 'smp', 'bank'); kept on this PC, never in the song
 * @property {string[]} browserOrder   item 151: the Browser's sections top to bottom as this player dragged
 *           them (the same ids); [] = the first order (uiState.js BROWSER_SECTIONS); kept on this PC
 * @property {string[]} browserKindsOpen   item 144: the kinds of the Browser's Drum hits this player opened
 *           (ids of data/sounds.json "kinds"); kept on this PC
 */

/** The PC piano's octave shift kept (the key map narrows it further: octaveMin..octaveMax). */
const OCTAVE_MAX = 8;

/** @param {any} v @returns {boolean} */
const okOctave = (v) => Number.isInteger(v) && Math.abs(v) <= OCTAVE_MAX;
/** @param {any} v @returns {boolean} */
const okRollSnap = (v) => SNAPS.some((s) => Number(s.id) === v);
/**
 * Item 95: a snap id (the snap list comes with the data, after the settings are read, so only its
 * shape is checked here; appPrefs.js turns an unknown one into 'beat'), or the step counts older
 * versions kept (16, 4, 1).
 * @param {any} v @returns {boolean}
 */
const okPlSnap = (v) => (typeof v === 'string' && /^[a-z0-9]{1,12}$/.test(v)) || v === 16 || v === 4 || v === 1;
/** @param {any} v @returns {boolean} */
const okNoteLen = (v) => NOTE_LENGTHS.some((s) => s.id === v);

/** The longest MIDI input id kept (browsers give short ids; anything longer is not one). */
const MIDI_ID_MAX = 200;

/** The most text the saved layouts may take (characters of JSON); more than that is not kept. */
const LAYOUTS_MAX = 60000;

/**
 * The layouts part of the settings, checked lightly: anything that is not shaped right is left out.
 * @param {any} raw
 * @returns {{current: Object<string, any>, last: Object<string, string>, own: {name: string, snap: any}[]}}
 */
function cleanLayouts(raw) {
  /** @type {{current: Object<string, any>, last: Object<string, string>, own: {name: string, snap: any}[]}} */
  const out = { current: {}, last: {}, own: [] };
  if (!raw || typeof raw !== 'object') return out;
  try {
    if (JSON.stringify(raw).length > LAYOUTS_MAX) return out;
  } catch (err) {
    return out;
  }
  const snapOk = (/** @type {any} */ s) => !!s && typeof s === 'object' && !!s.wins && typeof s.wins === 'object';
  if (raw.current && typeof raw.current === 'object') {
    for (const [cls, snap] of Object.entries(raw.current)) if (cls.length <= 4 && snapOk(snap)) out.current[cls] = snap;
  }
  if (raw.last && typeof raw.last === 'object') {
    for (const [cls, id] of Object.entries(raw.last)) if (cls.length <= 4 && typeof id === 'string' && id.length <= 40) out.last[cls] = id;
  }
  if (Array.isArray(raw.own)) {
    for (const o of raw.own.slice(0, 24)) {
      if (o && typeof o.name === 'string' && o.name.length > 0 && o.name.length <= 28 && snapOk(o.snap)) out.own.push({ name: o.name, snap: o.snap });
    }
  }
  return out;
}


/** @returns {Settings} */
export function defaultSettings() {
  return {
    volume: 1, muted: false, lastSongId: '', playerName: '', favourites: [], lfoShapes: [], doubleClick: 'reset', blockRoutes: true, acceptSounds: '', layouts: cleanLayouts(null),
    metronome: false, countIn: 1, recSnap: false, midiInput: '', compact: true, preview: true, follow: true, scope: false, browserFolded: ['own', 'mine'], browserOrder: [], browserKindsOpen: [],
    pcOctave: 0, rollSnap: 24, plSnap: 'beat', noteLen: 24,
  };
}

/**
 * Item 94: the Browser's folded sections (item 151: and their order), checked lightly (short
 * names, a few at most).
 * @param {any[]} list
 * @returns {string[]}
 */
function cleanFolded(list) {
  return list.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 16).slice(0, 16);
}

/**
 * Reads the saved settings. Anything missing or broken falls back to the defaults.
 * @returns {Settings}
 */
export function loadSettings() {
  const s = defaultSettings();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw === 'object') {
      if (typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1) s.volume = raw.volume;
      if (typeof raw.muted === 'boolean') s.muted = raw.muted;
      if (typeof raw.lastSongId === 'string' && raw.lastSongId.length <= 200) s.lastSongId = raw.lastSongId;
      if (typeof raw.playerName === 'string' && raw.playerName.length <= 24) s.playerName = raw.playerName;
      if (raw.doubleClick === 'type' || raw.doubleClick === 'reset') s.doubleClick = raw.doubleClick;
      if (typeof raw.blockRoutes === 'boolean') s.blockRoutes = raw.blockRoutes;
      if (raw.acceptSounds === 'yes' || raw.acceptSounds === 'no') s.acceptSounds = raw.acceptSounds;
      s.layouts = cleanLayouts(raw.layouts);
      if (typeof raw.metronome === 'boolean') s.metronome = raw.metronome;
      if (raw.countIn === 0 || raw.countIn === 1 || raw.countIn === 2) s.countIn = raw.countIn;
      if (typeof raw.recSnap === 'boolean') s.recSnap = raw.recSnap;
      if (typeof raw.compact === 'boolean') s.compact = raw.compact;
      if (typeof raw.preview === 'boolean') s.preview = raw.preview;
      if (typeof raw.follow === 'boolean') s.follow = raw.follow;
      if (typeof raw.scope === 'boolean') s.scope = raw.scope;
      if (Array.isArray(raw.browserFolded)) s.browserFolded = cleanFolded(raw.browserFolded);
      if (Array.isArray(raw.browserOrder)) s.browserOrder = cleanFolded(raw.browserOrder);
      if (Array.isArray(raw.browserKindsOpen)) s.browserKindsOpen = cleanFolded(raw.browserKindsOpen);
      if (typeof raw.midiInput === 'string' && raw.midiInput.length <= MIDI_ID_MAX) s.midiInput = raw.midiInput;
      if (okOctave(raw.pcOctave)) s.pcOctave = raw.pcOctave;
      if (okRollSnap(raw.rollSnap)) s.rollSnap = raw.rollSnap;
      if (okPlSnap(raw.plSnap)) s.plSnap = raw.plSnap;
      if (okNoteLen(raw.noteLen)) s.noteLen = raw.noteLen;
      // This player's favourite sounds (ids) and own LFO shapes: small lists, checked lightly.
      if (Array.isArray(raw.favourites)) s.favourites = raw.favourites.filter((/** @type {any} */ x) => typeof x === 'string' && x.length <= 64).slice(0, 200);
      if (Array.isArray(raw.lfoShapes)) {
        s.lfoShapes = raw.lfoShapes.filter((/** @type {any} */ x) => x && typeof x.id === 'string' && typeof x.name === 'string' && Array.isArray(x.points) && x.points.length <= 64).slice(0, 24);
      }
    }
  } catch (err) {
    // A broken or blocked save must never stop the game: carry on with the defaults.
  }
  return s;
}

/**
 * Writes the settings. Fails quietly when the browser blocks storage.
 * A field left out of `settings` keeps the value already saved (so older callers that only pass
 * volume and muted do not forget the last song).
 * @param {Partial<Settings>} settings
 * @returns {void}
 */
export function saveSettings(settings) {
  const prev = loadSettings();
  const next = {
    volume: typeof settings.volume === 'number' ? settings.volume : prev.volume,
    muted: typeof settings.muted === 'boolean' ? settings.muted : prev.muted,
    lastSongId: typeof settings.lastSongId === 'string' ? settings.lastSongId : prev.lastSongId,
    playerName: typeof settings.playerName === 'string' ? settings.playerName.slice(0, 24) : prev.playerName,
    favourites: Array.isArray(settings.favourites) ? settings.favourites : prev.favourites,
    lfoShapes: Array.isArray(settings.lfoShapes) ? settings.lfoShapes : prev.lfoShapes,
    doubleClick: settings.doubleClick === 'type' || settings.doubleClick === 'reset' ? settings.doubleClick : prev.doubleClick,
    blockRoutes: typeof settings.blockRoutes === 'boolean' ? settings.blockRoutes : prev.blockRoutes,
    acceptSounds: settings.acceptSounds === 'yes' || settings.acceptSounds === 'no' || settings.acceptSounds === '' ? settings.acceptSounds : prev.acceptSounds,
    layouts: settings.layouts && typeof settings.layouts === 'object' ? cleanLayouts(settings.layouts) : prev.layouts,
    metronome: typeof settings.metronome === 'boolean' ? settings.metronome : prev.metronome,
    countIn: settings.countIn === 0 || settings.countIn === 1 || settings.countIn === 2 ? settings.countIn : prev.countIn,
    recSnap: typeof settings.recSnap === 'boolean' ? settings.recSnap : prev.recSnap,
    compact: typeof settings.compact === 'boolean' ? settings.compact : prev.compact,
    preview: typeof settings.preview === 'boolean' ? settings.preview : prev.preview,
    follow: typeof settings.follow === 'boolean' ? settings.follow : prev.follow,
    scope: typeof settings.scope === 'boolean' ? settings.scope : prev.scope,
    browserFolded: Array.isArray(settings.browserFolded) ? cleanFolded(settings.browserFolded) : prev.browserFolded,
    browserOrder: Array.isArray(settings.browserOrder) ? cleanFolded(settings.browserOrder) : prev.browserOrder,
    browserKindsOpen: Array.isArray(settings.browserKindsOpen) ? cleanFolded(settings.browserKindsOpen) : prev.browserKindsOpen,
    midiInput: typeof settings.midiInput === 'string' && settings.midiInput.length <= MIDI_ID_MAX ? settings.midiInput : prev.midiInput,
    pcOctave: okOctave(settings.pcOctave) ? settings.pcOctave : prev.pcOctave,
    rollSnap: okRollSnap(settings.rollSnap) ? settings.rollSnap : prev.rollSnap,
    plSnap: okPlSnap(settings.plSnap) ? settings.plSnap : prev.plSnap,
    noteLen: okNoteLen(settings.noteLen) ? settings.noteLen : prev.noteLen,
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch (err) {
    // Nothing to do: the setting just lasts for this visit.
  }
}

/**
 * Remember which library song is open (the screens call this after opening or making a song).
 * @param {string} id
 * @returns {void}
 */
export function saveLastSongId(id) {
  saveSettings({ lastSongId: typeof id === 'string' ? id : '' });
}

/**
 * Remember whether this player takes sounds friends load ('yes' or 'no'; '' = ask again).
 * @param {''|'yes'|'no'} answer
 * @returns {void}
 */
export function saveAcceptSounds(answer) {
  saveSettings({ acceptSounds: answer === 'yes' || answer === 'no' ? answer : '' });
}

/**
 * Remember the name this player uses in a room.
 * @param {string} name
 * @returns {void}
 */
export function savePlayerName(name) {
  saveSettings({ playerName: typeof name === 'string' ? name : '' });
}
