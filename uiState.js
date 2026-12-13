// What this player has open and selected: never sent to friends, never saved, never undone, never
// in the song (ARCHITECTURE.md, "Input and views"). app.js changes it; the views only read it.

import { createWinState } from './windows.js';

/**
 * The name of the patch on a track (since song format 12 the song keeps it: track.preset, the same
 * for everyone in a room), and whether it was changed since it was loaded (this player's own view).
 * @typedef {Object} PatchName
 * @property {string} id       preset id, '' when unknown
 * @property {string} name
 * @property {boolean} changed
 */

/**
 * @typedef {Object} UiState
 * @property {'title'|'work'} screen
 * @property {string} selectedTrack          track id, '' for none
 * @property {import('./windows.js').WinState} win   the floating windows: where each is, which show, which is in
 *                                           front, the instrument windows and their tray (windows.js changes it)
 * @property {string[]} panes                the windows that are shown, by id. A copy of what `win` says, kept by
 *                                           appWindows.js after every change, for code that only asks "does it show?"
 * @property {boolean} browserOpen           the column at the left (the sound browser) is shown
 * @property {boolean} instOpen              the picked track's instrument window is shown (a copy, like `panes`)
 * @property {{w: number, h: number}} room   the browser window's size, for the size class of the layouts (main.js keeps it)
 * @property {boolean} phone                 item 64: phone mode (one window at a time, full screen, the phone bar at
 *                                           the foot); decided once at start (input/device.js phoneMode)
 * @property {string} phoneTab               item 64: the phone bar's tab on show: 'sequencer', 'pianoroll',
 *                                           'playlist', 'mixer', 'instrument' or 'browser' (appWindows.js keeps it)
 * @property {{shift: boolean, ctrl: boolean, alt: boolean}} sticky   item 64: the phone bar's latched keys, as the
 *                                           input layer last reported them (for lighting the buttons only)
 * @property {string} layoutDraft            the name typed for "save current as" in the Layout menu
 * @property {string} layoutRenaming         the own layout whose name is being typed, or ''
 * @property {string[]} ownLayouts           the names of this player's own layouts (a copy of the settings, for the menu)
 * @property {number} envTab                 which envelope shows (0 based)
 * @property {number} lfoTab                 which LFO shows (0 based)
 * @property {string} openChoice             'scope|param' of the drop list that is open, or ''
 * @property {boolean} recSnap                item 95: the top bar's Snap button is on (settings.recSnap; the
 *                                            playlist's "Main" snap follows it)
 * @property {boolean} presetOpen            the preset list of the instrument window is open
 * @property {string} presetTag              preset kind filter, '' for all (shared by both lists)
 * @property {string} presetGenre            item 81: preset style filter (a preset pack's id), '' for all
 * @property {Object<string, PatchName>} patch   by track id
 * @property {{tracks: Set<string>, mixer: Set<number>}} solo   item 78: what this player has soloed (instruments
 *                                           by id, numbered mixer tracks). Solo is each player's own: never in
 *                                           the song, never sent; the sound thread gets it (main.js)
 * @property {string} selectedMod            mod route id (of the selected track), or ''
 * @property {string} activeKey              'scope|param' of the control being dragged, or ''
 * @property {any} modDrag                   the modDrag action in progress, or null
 * @property {any} soundDrag                 the soundDrag action in progress, or null
 * @property {{scope: string, index: number, part: string, at: number, curve?: boolean, cell?: number}|null} lfoHover
 * @property {number} pcBase                 lowest note of the PC keyboard piano
 * @property {Map<number, string>} held      pitch -> the track it was started on
 * @property {Object<number, Float32Array[]>} tables  wavetable frames by table index, for drawing
 * @property {Object<string, {rate: number, frames: number, channels: Float32Array[]}>} sounds   the samples of
 *                                           built-in sounds by id, for drawing (the sampler's wave, the picker's
 *                                           small pictures); fetched once per visit (appSampler.js)
 * @property {{trackId: string, pad: number}|null} soundMenu   the open sound picker of an instrument window: the
 *                                           sampler's own sound (pad -1) or one pad of a kit
 * @property {{trackId: string, pad: number, kind: string, query: string}|null} drumPick   item 146: the open Drum
 *                                           picker of a kit's pad: the kind of sound it shows and the text typed in
 *                                           its search box (appDrumPick.js)
 * @property {Object<string, {from: number, to: number}>} waveView   how far a sampler's wave picture is zoomed and
 *                                           scrolled, by track id (shares of the sound shown at its edges)
 * @property {{trackId: string, part: string, param: string}|null} waveHover   the mark of a wave picture under the pointer
 * @property {Object<string, string>} tabs   the chosen tab of small view tab strips, by group
 *                                           (e.g. 'wave-osc1' -> 'table' for the 3D wavetable view)
 * @property {string} patternId              the pattern this player has picked (a pattern id), or '' in a song
 *                                           with no pattern at all. This is the truth: the top bar's picker,
 *                                           the playlist's pattern list, the sequencer and the piano roll all
 *                                           show it. It is this player's own, never in the song and never sent
 *                                           as song data
 * @property {number} pattern                the picked pattern's number: its place in song.patternOrder, from 0
 *                                           (0 = "Pattern 1"). Kept in step with patternId after every song
 *                                           change (appPatterns.js)
 * @property {Object<number, number>} patternLen   the length (steps) a pattern gets when a song with no pattern
 *                                           gets its first one, by pattern number
 * @property {boolean} fullscreen            item 68: the page fills the screen (the top bar's button shows it)
 * @property {{kits: string, samplers: string, bank: string, mine: string}} browserQuery   batch 1: what is typed in the
 *                                           Browser's search boxes of the drum kits, the sampler presets and the
 *                                           built-in sounds (the synth sounds' box is synthUi.query); batch 3: "My sounds"
 * @property {boolean} olderKitsOpen        item 149: the kit lists show the kits under "Older kits" (folded at start)
 * @property {string[]} browserFolded       item 94: the Browser's sections folded to their caption ('own', 'mine',
 *                                           'synth', 'kits', 'smp', 'bank'); this player's own, kept on this PC
 * @property {string[]} browserOrder        item 151: the Browser's sections top to bottom (every id of
 *                                           BROWSER_SECTIONS once); this player's own, kept on this PC
 * @property {string[]} drumKindsOpen       item 144: the kinds of the Browser's Drum hits that are open (each kind
 *                                           folds to its heading, all folded at first); kept on this PC
 * @property {{id: string, over: number|null}|null} browserDrag   item 151: the Browser section being dragged by
 *                                           its caption to a new place (over: the place of the section under the
 *                                           pointer, or null), or null
 * @property {MineUi} mine                   batch 3 (item 22 L): the player's own presets on screen (appMine.js)
 * @property {Prefs} prefs                   batch 3 (item 22 A, C): this player's own defaults (Settings; kept on this PC)
 * @property {boolean} previewOn             batch 1: a click on a sound in the Browser plays it (Settings; kept on this PC)
 * @property {string} previewId              batch 1: the Browser's sound being heard now ('' = none), lit in its list
 * @property {{offset: number, label: string}[]} pcKeys   batch 1: the PC keys of the piano (data/keymap.json, from
 *                                           the input layer): the letter drawn on the key `offset` semitones over pcBase
 * @property {{count: number, bpm: number}} tap   batch 1: Tap tempo under way: taps so far and the tempo they
 *                                           make (0 = none yet); count 0 = not tapping
 * @property {number} seqShow                item 66: how many steps the sequencer shows at least (item 126: any count,
 *                                           set by the end handle on its ruler; 0 = the pattern's own length):
 *                                           this player's view only. A pattern's own length is what is in it
 * @property {{id: string, from: 'list'|'bar'|'seq'}|null} patMenu   the open menu of a pattern (view/patternMenu.js):
 *                                           which pattern, and whether it was opened from the playlist's
 *                                           pattern list or from the top bar's picker
 * @property {'pattern'|'song'} playMode     what Space plays: the picked pattern alone, or the song from the playlist
 * @property {number} patternStart           the song step the current pattern number started on (pattern mode)
 * @property {number} patternFrom            where in the pattern Play starts in Pattern mode, in 16th steps (the piano roll's ruler sets it)
 * @property {'roll'|'playlist'|'mod'|'seq'|''} focus   where Delete, copy and paste act (the last place clicked)
 * @property {any} rollMenu                 the open menu of the piano roll (view/rollMenu.js says what is in it), or null
 * @property {{id: string, ids: string[], before: Object<string, any>, patternId: string, trackId: string}|null} noteProps
 *                                           item 92: the note properties box (a double-click on a note): the note
 *                                           clicked, the notes it sets, their values when it opened (for Reset)
 * @property {any} plMenu                   the open menu of the playlist (view/playlistMenu.js), or null
 * @property {RollView} roll
 * @property {PlaylistView} playlist
 * @property {Set<string>} seqKitOpen        drum kits opened into a row per drum in the sequencer (a kit starts folded to one row)
 * @property {Object<string, number>} pad    the selected pad of each drum track (also the picked row of the sequencer)
 * @property {{trackId: string, pitch: number, col: number, end?: boolean, strip?: string}|null} seqHover   the step under the pointer in the sequencer (col: which shown cell; item 127 strip: a whole line, open|close|notes)
 * @property {{trackId: string, pitch: number, page: 'main'|'euclid', from?: string}|null} seqMenu   the open menu of the sequencer:
 *                                         a row's tools, or an instrument's own menu (pitch -1); from: the
 *                                         instrument window it was opened from (item 124), '' or none = the sequencer
 * @property {{hits: number, rotate: number, span: number}} seqEuclid   the even spread set in the row menu (span: an index into EUCLID_SPANS)
 * @property {number} seqHumanize            how far Humanize may move a velocity: an index into HUMANIZE_AMOUNTS
 * @property {SeqClip|null} seqClip          the copied row
 * @property {boolean} seqLaneOpen           the lane under the sequencer's grid is shown
 * @property {boolean} compact               item 74: the Sequencer's names column and the Playlist's
 *                                           pattern list and lane names are narrow (the Compact button
 *                                           in their heads). This player's own, kept in the Settings
 * @property {boolean} follow                batch 2 (item 22 H): while playing, the Playlist and the Piano
 *                                           roll turn the page when the play marker leaves the view (the
 *                                           Follow button in their heads). This player's own, kept in the Settings
 * @property {{playlist: boolean, roll: boolean}} followHeld   following waits in that window: the player
 *                                           scrolled or zoomed it by hand while the marker was away. It goes on
 *                                           when the marker is on view again, or at the next Play
 * @property {string} seqLane                which per-step value the lane shows (a key of view/seqLane.js LANES)
 * @property {{step: number}|null} seqLaneHover   the cell under the pointer in the lane
 * @property {number} seqScrollX             item 112: where a scroll strip or a sideways wheel asked the sequencer's
 *                                          grid to be scrolled to (px from its left); the pane scrolls there
 *                                          when seqScrollAsk changes (the pane's own page turns are its own)
 * @property {number} seqScrollAsk           counts those asks
 * @property {number} seqGrid                the sequencer's grid: ticks per shown step (a SEQ_GRIDS id; 24 = 1/16).
 *                                         Only how the steps are shown and painted; never in the song
 * @property {Set<string>} seqOpen           synth tracks opened into step rows in the sequencer
 * @property {Object<string, number[]>} seqRows   step rows added to a synth track by hand (pitches), by track id
 * @property {Object<string, number>} seqPitch    the picked step row (a pitch) of each synth track
 * @property {Object<string, number>} seqAddPitch the pitch the "add row" line of each synth track offers
 * @property {Object<string, Object<number, number>>} padFlash   track id -> pad -> time it was hit (ms)
 * @property {{notes: {start: number, length: number, pitch: number, vel: number}[], span: number}|null} clipboard
 * @property {number} pasteAt              where the next paste lands (ticks)
 * @property {number} mixerSel             the picked mixer strip: a mixer track's number (0 = the master). Its
 *                                         slots show beside the strips. Picking an instrument picks its mixer track
 * @property {number} mixerSlot            the slot of the picked strip whose controls show (from 0), or -1
 * @property {{kind: 'types'|'menu', mixer: number, slot: number, mode: 'put'|'replace'}|null} slotPop
 *                                         the open list of effect types for a slot ('types': put into an empty
 *                                         slot, or replace the effect there) or a full slot's menu ('menu')
 * @property {{trackId: string, from: string}|null} routeMenu   the open menu of an instrument's mixer number
 *                                         box, and where that box is ('seq', or an instrument window's id)
 * @property {{from: number, to: number}|null} routePop   the open menu of a route at the foot of a mixer
 *                                         strip: from the picked mixer track (from) into strip `to`
 * @property {string} fxAddOpen            the chain whose list of effect types is open, or ''
 * @property {any} itemDrag                the effect or slot being dragged to a new place, or null
 * @property {number} stripMenu            the mixer track whose strip menu is open, or -1
 * @property {number} stripRenaming        the mixer track whose name is being typed on its strip, or -1
 * @property {string} instRenaming         the instrument window whose track's name is being typed on its title bar, or '' (item 124)
 * @property {{chain: string, id: string, page: 'main'|'copyTo'}|null} fxMenu   the open menu of an effect in a rack
 * @property {{type: string, name: string, on: boolean, params: Object<string, number>, link: string}|null} fxClip   the copied effect
 * @property {{chain: string, id: string, at: number}|null} fxFocus   the effect last asked to be shown in the rack (at: when, ms)
 * @property {''|'song'|'open'|'export'|'online'|'settings'|'windows'|'help'|'more'|'rec'} menu   the top bar menu or dialog that is open ('more': the phone top bar's menu, item 64) ('windows': the Windows menu of a narrow top bar, item 59; 'help': the shortcut help screen, batch 6)
 * @property {string} helpQuery            batch 6: the text in the shortcut help screen's search box
 * @property {{list: any[], available: boolean, loading: boolean}} library   songs saved in this browser
 * @property {string} confirmRemove        the library song asked about ("remove for good?"), or ''
 * @property {string} exporting            '' | 'working' | 'done' | 'stems' | a message saying what went wrong
 * @property {{name: string, seconds: number}[]} stemFiles   batch 6: the stems the last stem export made (the
 *                                         sound itself is kept by appSongs.js), each with a save button in the dialog
 * @property {boolean} renamingSong        the song's name is being typed
 * @property {{available: boolean, dirty: boolean, lastSavedAt: number}} save   autosave, as last told
 * @property {string} songId               the library id the song is saved under
 * @property {string} lastSongName         the song open last time (for Continue), '' when none
 * @property {any} online                  the online room's status (RoomStatus), or null before any online play
 * @property {{text: string, error: boolean}|null} onlineNote   the last thing online play had to say once
 *                                         the room is gone (a failed join, the host left), shown until the next try
 * @property {''|'pattern'|'song'} playingMode   what the music playing now was started as (marked on its tab)
 * @property {string} joinCode             the code typed to join, cleaned
 * @property {string} playerName
 * @property {Map<string, {name: string, color: number, p: any, at: number}>} presence   other players' places
 * @property {Map<string, {color: number, at: number}>} noteFlash   notes friends just added, by note id
 * @property {{text: string, error: boolean, at: number}|null} message   a short note to the player
 * @property {OwnSounds} ownSounds          players' own loaded sounds as this PC sees them (appSounds.js keeps it)
 * @property {{then: 'host'|'join'}|null} agree   the question "take sounds friends load?" is asked, on the way
 *                                         into a room (hosting or joining goes on after the answer)
 * @property {boolean} titleSettings        the title screen's small settings panel is open
 * @property {string} fileHover             the place a file from the PC is dragged over (its zone), or ''
 * @property {boolean} recArmed             item 57 A: the record button is on (notes played while the music
 *                                         plays go into the picked pattern)
 * @property {{state: string, devices: {id: string, name: string}[], choice: string}} midi   item 57 B: how
 *                                         the MIDI keyboard stands (input/midi.js midiStatus)
 * @property {number} liveBend              item 57 B: where the MIDI keyboard's pitch bend is now (-1..1)
 * @property {number} liveWheel             and its mod wheel (0..1)
 * @property {{clipId: string, snap: number, hover: {part: string, pointId: string, tick: number, value: number}|null}} auto
 *                                         item 58: the automation clip the Automation window shows, the grid
 *                                         its points land on (ticks; view/autoPane.js AUTO_SNAPS), what the
 *                                         pointer is over there
 * @property {{target: import('./song/auto.js').AutoTarget, value: number}[]} autoShown   item 58: the controls
 *                                         automation holds now and their values, from the sound thread's
 *                                         meter (the knobs on screen show these; song/auto.js shownSong)
 * @property {string} paintAuto            item 58: an automation clip the playlist's Draw tool puts down
 *                                         (its block was the last one pressed), '' = the picked pattern
 */

/**
 * Players' own sounds (song format 7) as the screens show them. appSounds.js fills it in after every
 * change of the song's sounds, of the setting, of the room, and while sounds travel.
 * @typedef {Object} OwnSounds
 * @property {Object<string, import('./soundShelf.js').SoundState>} states   every loaded sound of the song and
 *                                         how it stands on this PC, by id
 * @property {string[]} order               their ids in the song's order
 * @property {''|'yes'|'no'} accept         this player's setting "take sounds from friends" ('' = not answered)
 * @property {boolean} shared               in a room whose host takes sounds (they reach the friends)
 * @property {boolean} inRoom
 * @property {boolean} kept                 sounds are kept in this browser (false: a private window)
 * @property {{id: string, name: string, to: string, pct: number}[]} sending   what this PC sends now (to: a
 *                                         player's name, or 'the host')
 * @property {{bytes: number, count: number, maxBytes: number, maxCount: number}} use   how much of the
 *                                         song's allowance is used
 * @property {string} busy                  the place a picked file is being read for ('' = none): a place
 *                                         key (placeKey in appSounds.js)
 * @property {{text: string, error: boolean, place: string, at: number}|null} note   the last refusal or
 *                                         quiet note of a load, shown at the place it was for
 * @property {string} renaming              the loaded sound whose name is being typed, or ''
 * @property {{id: string, text: string}|null} why   why a loaded sound could not be removed (its users)
 */

/**
 * A pad row copied in the sequencer: its hits, and how many steps the row had.
 * @typedef {Object} SeqClip
 * @property {{start: number, length: number, vel: number, chance: number, repeat: number}[]} hits   start in ticks from the row's start
 * @property {number} ticks   how long the row was (ticks)
 */

/**
 * The piano roll's view of its pattern.
 * @typedef {Object} RollView
 * @property {number} zoomX      CSS px per step
 * @property {number} rowH       CSS px per note row
 * @property {number} scrollX    the first step shown (may be a fraction)
 * @property {number} scrollY    the highest pitch shown at the top
 * @property {{lo: number, hi: number}|null} fit   a span of keys the roll was asked to show in the middle of
 *                               its rows (when a pattern or instrument is opened), until the player scrolls.
 *                               The view works out the top row from it with the height it really has
 * @property {number} drumTop    the first pad shown at the top (drum patterns)
 * @property {number} snap       ticks to snap to (1 = off)
 * @property {Set<string>} sel   selected note ids
 * @property {number} lastLength the length (ticks) new notes get: the last note touched
 * @property {number} lastVel    item 92: the velocity new notes get (the last note touched)
 * @property {number} lastPan    item 92: the pan new notes get (-1..1)
 * @property {number} lastRelease item 92: the release new notes get (times the instrument's own)
 * @property {{x0: number, y0: number, x1: number, y1: number}|null} slice   item 92: the slice line being drawn (canvas px)
 * @property {{zoomX: number, rowH: number, scrollX: number, scrollY: number, drumTop: number}|null} unzoom   the view
 *                               before a Ctrl + right-drag zoomed to an area (or a Ctrl + right click zoomed out
 *                               to the whole pattern); the next Ctrl + right click goes back to it (FL)
 * @property {{x0: number, y0: number, x1: number, y1: number}|null} box   the selection box being drawn
 * @property {'draw'|'paint'|'select'} tool   what a press on empty space does (a ROLL_TOOLS id)
 * @property {number} key        the key note of the scale, 0..11 (C = 0). The scale is this player's own
 *                               help for writing notes: it is not in the song
 * @property {string} scale      the scale shown and snapped to (an id from data/scales.json), '' for none
 * @property {boolean} scaleSnap new and moved notes land on the scale's notes
 * @property {string} chord      the chord a drawn note is stamped as (an id from data/chords.json), '' for one note
 * @property {boolean} ghosts    the other instruments of the same pattern show faintly behind
 * @property {boolean} laneOpen  the lane under the notes is shown
 * @property {string} lane       which per-note value the lane shows: 'vel', 'chance' or 'repeat'
 * @property {{part: string, id: string, pitch: number, start: number}|null} hover   what is under the pointer
 * @property {string} laneHover  the note whose bar is under the pointer in the lane, or ''
 * @property {string[]} fresh    the notes the press in progress has just drawn (they move with the drag)
 * @property {number} strum      how far apart Strum puts the notes of a chord: an index into STRUM_AMOUNTS
 * @property {{dir: number, octaves: number}} arp   how Arpeggiate runs: an index into ARP_DIRS, and 1..3 octaves
 */

/**
 * The playlist's view of the song.
 * @typedef {Object} PlaylistView
 * @property {number} zoomX      CSS px per step
 * @property {number} rowH       CSS px per lane
 * @property {number} scrollX    the first step shown (may be a fraction)
 * @property {number} scrollY    the first lane shown (0 = "Track 1")
 * @property {Set<string>} picked   the picked blocks (placement ids)
 * @property {string} snap      what blocks, the loop and the play start snap to (a PL_SNAPS id; item 95:
 *                               plSnapRule says what it means). Alt while dragging snaps to single steps instead
 * @property {'draw'|'paint'|'mute'|'slice'|'select'|'play'} tool   what a press does (a PL_TOOLS id)
 * @property {{fromStep: number}|null} audition   item 95: the Playback tool is held down; fromStep:
 *                               the song's play start before it (put back when it is let go)
 * @property {{part: string, id: string, markerId: string, lane: number, step: number}|null} hover
 *                               what is under the pointer (lane: the lane there, -1 for none; step: the snapped step there)
 * @property {number} lane       the lane whose name was last clicked (F2 renames it when the pointer is not over a lane)
 * @property {{zoomX: number, rowH: number, scrollX: number, scrollY: number}|null} unzoom   the view before a
 *                               Ctrl + right-drag zoomed to an area (or a Ctrl + right click zoomed out to the
 *                               whole song); the next Ctrl + right click goes back to it (FL)
 * @property {{x0: number, y0: number, x1: number, y1: number}|null} box   the selection box being drawn
 * @property {string[]} fresh    the blocks the press in progress has just painted (they move with the drag)
 * @property {PlaylistClip|null} clip   the copied blocks
 * @property {{patternId: string, lengthSteps: number}} brush   item 66: what a click on empty space puts down:
 *                               the pattern (or automation clip) and length of the block last clicked or
 *                               resized. For any other pattern a click puts the pattern's whole length
 * @property {{lane: number, startStep: number, lengthSteps: number, patternId: string}[]|null} ghost   item 66:
 *                               where a Shift-drag's copies would land (drawn faint), while the drag lasts
 * @property {{x0: number, y0: number, x1: number, y1: number, cuts: {id: string, step: number}[]}|null} knife   item 92:
 *                               the knife of a right-click-and-hold drag (canvas px) and where it would cut, while it lasts
 * @property {{at: number, from: number}|null} pasteAt   where the next paste lands (at), as long as the play
 *                               start is still where it was at the last paste (from)
 */

/**
 * Blocks copied in the playlist: each with its lane, pattern and place counted from the first one.
 * @typedef {Object} PlaylistClip
 * @property {{lane: number, patternId: string, at: number, lengthSteps: number, offsetSteps: number, name: string, color: number, muted: boolean}[]} blocks
 * @property {number} span   steps from the first block's start to the last block's end
 */

/**
 * Item 151: the Browser's sections, in the order they show until the player drags them elsewhere
 * (Jon's order, 2026-12-13): My sounds, Built-in sounds, Synth sounds, Sampler presets, Drum kits,
 * This song's sounds.
 */
export const BROWSER_SECTIONS = Object.freeze(['mine', 'bank', 'synth', 'smp', 'kits', 'own']);

/**
 * Item 151: a kept order of the Browser's sections made whole: the known ids in the order given
 * (each once), then any section it leaves out at its place in the first order. An empty or broken
 * list gives the first order.
 * @param {any} list
 * @returns {string[]}
 */
export function browserOrderOf(list) {
  /** @type {string[]} */
  const out = [];
  for (const id of Array.isArray(list) ? list : []) if (BROWSER_SECTIONS.includes(id) && !out.includes(id)) out.push(id);
  for (const id of BROWSER_SECTIONS) {
    if (out.includes(id)) continue;
    // A section left out goes back after the one before it in the first order (or first).
    const before = BROWSER_SECTIONS.slice(0, BROWSER_SECTIONS.indexOf(id)).reverse().find((x) => out.includes(x));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, id);
  }
  return out;
}

/**
 * The patch name a track shows (format 12: from the song), not changed.
 * @param {any} track
 * @returns {PatchName}
 */
export function patchOf(track) {
  const p = track && track.preset ? track.preset : { id: '', name: '' };
  return { id: p.id || '', name: p.name || 'Sound', changed: false };
}

/**
 * Item 78: the song as this player hears it: its own solos on (a copy sharing everything else; the
 * song itself is never changed). The same song back when nothing is soloed.
 * @param {import('./song/song.js').Song} song
 * @param {UiState} ui
 * @returns {import('./song/song.js').Song}
 */
export function soloSong(song, ui) {
  const s = ui.solo;
  if (!s || (s.tracks.size === 0 && s.mixer.size === 0)) return song;
  const out = Object.assign({}, song);
  if (s.tracks.size > 0) {
    out.tracks = Object.assign({}, song.tracks);
    for (const id of s.tracks) if (song.tracks[id]) out.tracks[id] = Object.assign({}, song.tracks[id], { solo: true });
  }
  if (s.mixer.size > 0) out.mixer = song.mixer.map((m, n) => (n > 0 && s.mixer.has(n) ? Object.assign({}, m, { solo: true }) : m));
  return out;
}

/**
 * Batch 3 (item 22 L): "My sounds", the player's own presets, as the screens show them. The list
 * itself is in defs.mine (appMine.js keeps it; myPresets.js stores it).
 * @typedef {Object} MineUi
 * @property {number} count       how many there are
 * @property {number} version     goes up on every change of the list (the Browser draws it again)
 * @property {{trackId: string, name: string}|null} ask   "Save as my preset" is asking for a name
 * @property {string} renaming    the id being renamed in the Browser ('' = none)
 * @property {string} confirm     the id whose delete waits for a yes ('' = none)
 * @property {{preset: any, index: number}|null} gone   the one deleted last, for "Bring back"
 * @property {{text: string, error: boolean}|null} note   what the last save, import or export did
 */

/**
 * Batch 3 (items 22 A, C): this player's own defaults, from Settings (kept on this PC, save.js).
 * @typedef {Object} Prefs
 * @property {number} pcOctave    the PC piano's octave shift (data/keymap.json octaveMin..octaveMax)
 * @property {number} rollSnap    the piano roll's snap a visit starts with (ticks, an id of SNAPS)
 * @property {string} plSnap      the playlist's snap a visit starts with (an id of PL_SNAPS)
 * @property {number} noteLen     the length a new note in the piano roll gets at first (ticks, NOTE_LENGTHS)
 */

/** @returns {UiState} */
export function createUiState() {
  return {
    screen: 'title',
    selectedTrack: '',
    win: createWinState(),
    panes: [],
    browserOpen: true,
    instOpen: false,
    room: { w: 1280, h: 760 },
    phone: false,
    phoneTab: 'sequencer',
    sticky: { shift: false, ctrl: false, alt: false },
    layoutDraft: '',
    layoutRenaming: '',
    ownLayouts: [],
    envTab: 0,
    lfoTab: 0,
    openChoice: '',
    recSnap: false,
    presetOpen: false,
    presetTag: '',
    presetGenre: '',
    patch: {},
    solo: { tracks: new Set(), mixer: new Set() },
    selectedMod: '',
    activeKey: '',
    modDrag: null,
    soundDrag: null,
    lfoHover: null,
    pcBase: 48,
    held: new Map(),
    tables: {},
    sounds: {},
    soundMenu: null,
    drumPick: null,
    waveView: {},
    waveHover: null,
    tabs: {},
    patternId: '',
    pattern: 0,
    patternLen: {},
    seqShow: 0,
    fullscreen: false,
    browserQuery: { kits: '', samplers: '', bank: '', mine: '' },
    browserFolded: ['own', 'mine'],
    browserOrder: BROWSER_SECTIONS.slice(),
    browserDrag: null,
    drumKindsOpen: [],
    olderKitsOpen: false,
    mine: { count: 0, version: 0, ask: null, renaming: '', confirm: '', gone: null, note: null },
    prefs: { pcOctave: 0, rollSnap: 24, plSnap: 'beat', noteLen: 24 },
    previewOn: true,
    previewId: '',
    pcKeys: [],
    tap: { count: 0, bpm: 0 },
    patMenu: null,
    playMode: 'pattern',
    patternStart: 0,
    patternFrom: 0,
    focus: '',
    rollMenu: null,
    noteProps: null,
    plMenu: null,
    roll: {
      zoomX: 22, rowH: 14, scrollX: 0, scrollY: 72, fit: null, drumTop: 0, snap: 24, sel: new Set(), lastLength: 24, box: null,
      tool: 'draw', key: 0, scale: '', scaleSnap: false, chord: '', ghosts: true, laneOpen: true, lane: 'vel',
      hover: null, laneHover: '', fresh: [], strum: 1, arp: { dir: 0, octaves: 1 },
      lastVel: 0.8, lastPan: 0, lastRelease: 1, slice: null, unzoom: null,
    },
    playlist: {
      zoomX: PL_ZOOM.zoomX.start, rowH: PL_ZOOM.rowH.start, scrollX: 0, scrollY: 0, picked: new Set(),
      snap: 'beat', tool: 'draw', audition: null, hover: null, box: null, fresh: [], clip: null, pasteAt: null,
      brush: { patternId: '', lengthSteps: 0 }, ghost: null, knife: null, lane: 0, unzoom: null,
    },
    seqKitOpen: new Set(),
    pad: {},
    seqHover: null,
    seqMenu: null,
    seqEuclid: { hits: 4, rotate: 0, span: 2 },
    seqHumanize: 1,
    seqClip: null,
    seqLaneOpen: true,
    compact: true,
    follow: true,
    followHeld: { playlist: false, roll: false },
    seqLane: 'vel',
    seqLaneHover: null,
    seqScrollX: 0,
    seqScrollAsk: 0,
    seqGrid: 24,
    seqOpen: new Set(),
    seqRows: {},
    seqPitch: {},
    seqAddPitch: {},
    padFlash: {},
    clipboard: null,
    pasteAt: 0,
    mixerSel: 0,
    mixerSlot: -1,
    slotPop: null,
    routeMenu: null,
    routePop: null,
    fxAddOpen: '',
    itemDrag: null,
    stripMenu: -1,
    stripRenaming: -1,
    instRenaming: '',
    fxMenu: null,
    fxClip: null,
    fxFocus: null,
    menu: '',
    library: { list: [], available: true, loading: false },
    confirmRemove: '',
    exporting: '',
    stemFiles: [],
    helpQuery: '',
    renamingSong: false,
    save: { available: true, dirty: false, lastSavedAt: 0 },
    songId: '',
    lastSongName: '',
    online: null,
    onlineNote: null,
    playingMode: '',
    joinCode: '',
    playerName: '',
    presence: new Map(),
    noteFlash: new Map(),
    message: null,
    ownSounds: {
      states: {}, order: [], accept: '', shared: false, inRoom: false, kept: true, sending: [],
      use: { bytes: 0, count: 0, maxBytes: 0, maxCount: 0 }, busy: '', note: null, renaming: '', why: null,
    },
    agree: null,
    titleSettings: false,
    fileHover: '',
    recArmed: false,
    midi: { state: 'off', devices: [], choice: '' },
    liveBend: 0,
    liveWheel: 0,
    auto: { clipId: '', snap: 24, hover: null },
    autoShown: [],
    paintAuto: '',
  };
}

/** Snap choices of the piano roll, in ticks (24 ticks to a 16th step). */
export const SNAPS = [
  { id: '96', label: '1/4' },
  { id: '48', label: '1/8' },
  { id: '24', label: '1/16' },
  { id: '12', label: '1/32' },
  { id: '32', label: '1/8 T' },
  { id: '16', label: '1/16 T' },
  { id: '8', label: '1/32 T' },
  { id: '1', label: 'Off' },
];

/** Batch 3 (item 22 C): the lengths a new note can start with (Settings), in ticks. */
export const NOTE_LENGTHS = [
  { id: 12, label: '1/32' },
  { id: 24, label: '1/16' },
  { id: 48, label: '1/8' },
  { id: 96, label: '1/4' },
  { id: 192, label: '1/2' },
  { id: 384, label: '1 bar' },
];

/** What a press on empty space does in the piano roll. */
export const ROLL_TOOLS = [
  // Item 110: the same tools, in the same order, as the playlist's (PL_TOOLS): Mute mutes notes,
  // Slice cuts a note in two, Playback hears the row under the pointer.
  { id: 'draw', label: 'Draw' },
  { id: 'paint', label: 'Paint' },
  { id: 'mute', label: 'Mute' },
  { id: 'slice', label: 'Slice' },
  { id: 'select', label: 'Select' },
  { id: 'play', label: 'Playback' },
];

/** How far the piano roll zooms: CSS px per 16th step, and CSS px per note row. */
export const ROLL_ZOOM = { zoomX: { min: 4, max: 96, start: 22 }, rowH: { min: 7, max: 30, start: 14 } };

/** The shortest a note can be made in the piano roll, in ticks (a 64th note). */
export const ROLL_MIN_NOTE = 6;

/** How far apart Strum puts the notes of a chord, in ticks (24 to a 16th). */
export const STRUM_AMOUNTS = [
  { ticks: 2, label: 'Tight' },
  { ticks: 4, label: 'Light' },
  { ticks: 6, label: '1/64' },
  { ticks: 12, label: '1/32' },
];

/** The ways Arpeggiate can run through a chord. */
export const ARP_DIRS = [
  { id: 'up', label: 'Up' },
  { id: 'down', label: 'Down' },
  { id: 'updown', label: 'Up and down' },
];

/**
 * Item 95: what the playlist can snap to (the magnet's menu, FL's list), in menu order, from
 * data/playlistSnap.json (setPlSnaps fills it once the data is in). A "sep" entry is a line between
 * groups. kind: 'main' follows the top bar's Snap button, 'line' / 'cell' the grid drawn at the
 * zoom, 'none' single steps, 'ticks' a fixed size, 'events' the ends of other blocks, 'markers' the
 * markers. Item 96 (song format 20): blocks may sit on a part of a step (any whole number of ticks),
 * so the part-step and triplet sizes (1/6, 1/4, 1/3, 1/2 step; 1/6, 1/3 beat) can be picked too.
 * fine: a ticks size that is not a whole number of steps (a block dragged with it may land on a part
 * of a step; the ruler, the loop and markers still land on whole steps).
 * @typedef {Object} PlSnap
 * @property {string} id
 * @property {string} kind
 * @property {string} label
 * @property {number} steps    the size in steps ('ticks' only; 0 otherwise)
 * @property {boolean} fine    not a whole number of steps (item 96: pickable since song format 20)
 * @property {boolean} prefs   also offered in Settings
 * @property {boolean} sep     a line between groups (no other field counts)
 */
/** @type {PlSnap[]} */
export const PL_SNAPS = [];
/** The pickable snaps of PL_SNAPS (no lines). @type {PlSnap[]} */
export const PL_SNAP_CHOICES = [];
/** Grid lines closer than this (px) are not drawn; Line and Cell snap to the lines that are. */
export const PL_GRID = { lineGapPx: 7, pullPx: 12 };

/** Ticks in a 16th step (song.js TICKS_PER_STEP; written here so this file needs no song import). */
const TICKS_A_STEP = 24;
/** Steps in a beat and in a bar (4/4). */
const STEPS_A_BEAT = 4;
const STEPS_A_BAR = 16;

/**
 * Fills PL_SNAPS from data/playlistSnap.json (dataLoader.js, once).
 * @param {any} raw
 * @returns {void}
 */
export function setPlSnaps(raw) {
  const list = raw && Array.isArray(raw.snaps) ? raw.snaps : [];
  PL_SNAPS.length = 0;
  PL_SNAP_CHOICES.length = 0;
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    if (e.sep) { PL_SNAPS.push({ id: '', kind: '', label: '', steps: 0, fine: false, prefs: false, sep: true }); continue; }
    if (typeof e.id !== 'string' || !e.id) continue;
    const ticks = Number(e.ticks) || 0;
    const steps = e.kind === 'ticks' ? ticks / TICKS_A_STEP : 0;
    // A ticks size must be a whole number of ticks, at least one.
    if (e.kind === 'ticks' && !(ticks >= 1 && Number.isInteger(ticks))) continue;
    const fine = e.kind === 'ticks' && !Number.isInteger(steps);
    const s = { id: e.id, kind: String(e.kind || ''), label: String(e.label || e.id), steps, fine, prefs: !!e.prefs, sep: false };
    PL_SNAPS.push(s);
    PL_SNAP_CHOICES.push(s);
  }
  if (raw && Number(raw.lineGapPx) > 0) PL_GRID.lineGapPx = Number(raw.lineGapPx);
  if (raw && Number(raw.pullPx) > 0) PL_GRID.pullPx = Number(raw.pullPx);
}

/**
 * The steps between two grid lines the playlist draws at a zoom: single steps, beats, bars, then
 * twice as many bars at a time, the first that leaves at least `gap` px between lines.
 * @param {number} zoomX   px per step
 * @param {number} [gap]   px (PL_GRID.lineGapPx when left out)
 * @returns {number}
 */
export function plGridStep(zoomX, gap) {
  const g = gap === undefined ? PL_GRID.lineGapPx : gap;
  if (!(zoomX > 0)) return STEPS_A_BAR;
  let s = 1;
  if (s * zoomX < g) s = STEPS_A_BEAT;
  if (s * zoomX < g) s = STEPS_A_BAR;
  while (s * zoomX < g) s *= 2;
  return s;
}

/**
 * Item 95: what the playlist's snap means right now.
 *   unit  steps a drag or click lands on (1 = single steps; item 96: a part of a step, e.g. 1/3, for
 *         the part-step and triplet snaps: blocks land on it, the ruler and markers on whole steps)
 *   mode  'grid' (a click lands in the cell it is in, a drag on the nearest line), 'line' (both on
 *         the nearest line), 'events' (the start or end of another block when near, else single
 *         steps), 'markers' (a marker when near, else single steps)
 * Main follows the top bar's Snap button: on, the piano roll's snap (item 96: a part of a step too,
 * down to 1/6 step; finer gives single steps); off, no snap. Line and Cell use the grid drawn at the zoom.
 * @param {{snap: string, zoomX: number}} pl
 * @param {{recSnap?: boolean, roll?: {snap: number}}} ui
 * @returns {{unit: number, mode: 'grid'|'line'|'events'|'markers'}}
 */
export function plSnapRule(pl, ui) {
  const s = PL_SNAPS.find((q) => !q.sep && q.id === pl.snap);
  const kind = s ? s.kind : 'ticks';
  if (kind === 'main') {
    const t = ui && ui.recSnap && ui.roll ? Number(ui.roll.snap) || 0 : 0;
    const steps = t / TICKS_A_STEP;
    return { unit: t >= TICKS_A_STEP / 6 && Number.isInteger(t) ? steps : 1, mode: 'grid' };
  }
  if (kind === 'line' || kind === 'cell') return { unit: plGridStep(pl.zoomX), mode: kind === 'line' ? 'line' : 'grid' };
  if (kind === 'events' || kind === 'markers') return { unit: 1, mode: /** @type {'events'|'markers'} */ (kind) };
  if (!s) return { unit: STEPS_A_BEAT, mode: 'grid' };
  if (kind === 'none') return { unit: 1, mode: 'grid' };
  return { unit: s.steps > 0 ? s.steps : 1, mode: 'grid' };
}

/**
 * A saved or old snap value as a snap id: ids stay; the numbers older versions kept (16, 4, 1
 * steps) become 'bar', 'beat', 'step'. Anything else, or a snap too fine to pick, is 'beat'.
 * @param {any} v
 * @returns {string}
 */
export function plSnapId(v) {
  /** @type {Object<number, string>} */
  const old = { 16: 'bar', 4: 'beat', 1: 'step' };
  const id = typeof v === 'number' ? old[v] || '' : typeof v === 'string' ? v : '';
  return PL_SNAP_CHOICES.some((s) => s.id === id) ? id : 'beat';
}

/**
 * The playlist's tools (item 95, FL's order): what a press on the lanes does. Their icons are in
 * view/toolIcons.js, their words in data/hints.json ("tabSelect:plTool:<id>").
 */
export const PL_TOOLS = [
  { id: 'draw', label: 'Draw' },
  { id: 'paint', label: 'Paint' },
  { id: 'mute', label: 'Mute' },
  { id: 'slice', label: 'Slice' },
  { id: 'select', label: 'Select' },
  { id: 'play', label: 'Playback' },
];

/** The playlist's zoom limits: CSS px per step, and CSS px per lane. */
export const PL_ZOOM = { zoomX: { min: 1, max: 48, start: 7 }, rowH: { min: 18, max: 96, start: 44 } };

/**
 * Item 66: how long a block is that a click on empty space puts down: the brush's length when the
 * brush holds this pattern (or clip), else the pattern's own whole length.
 * @param {PlaylistView} pl
 * @param {string} patternId
 * @param {number} fullLength   the pattern's (or clip's) own length, steps
 * @returns {number}
 */
export function brushLength(pl, patternId, fullLength) {
  const b = pl.brush;
  // Item 96: a block's length may have a part of a step.
  return b && b.patternId === patternId && b.lengthSteps > 0 ? b.lengthSteps : fullLength;
}

/**
 * Batch 2 (item 22 H): where a view that follows the play marker turns its page to, the FL way: when
 * the marker has left the view (past its right edge, or back before its left edge after a loop), the
 * page starts at the bar the marker is in (or at the marker itself when the view is under two bars
 * wide). Null while the marker is on view.
 * @param {number} step       where the marker is (steps)
 * @param {number} scrollX    the first step on view
 * @param {number} visible    how many steps the view shows
 * @param {number} barSteps   steps in a bar
 * @returns {number|null} the new first step on view
 */
export function followPage(step, scrollX, visible, barSteps) {
  if (!(visible > 0) || !Number.isFinite(step)) return null;
  if (step >= scrollX && step < scrollX + visible) return null;
  const bar = Math.floor(step / barSteps) * barSteps;
  return visible >= 2 * barSteps ? bar : Math.max(0, step);
}


/**
 * What the even-spread row tool can spread over, in shown steps (the result repeats to fill the
 * row). 0 stands for the row's own length.
 */
export const EUCLID_SPANS = [0, 8, 16, 32];

/** The most steps an even spread can cover (the row's own length is used up to this). */
export const EUCLID_MAX = 64;

/**
 * How many shown steps an even spread covers.
 * @param {number} index      uiState.seqEuclid.span, an index into EUCLID_SPANS
 * @param {number} rowCells   how many shown steps the row has (used for "the row")
 * @returns {number}
 */
export function euclidSpan(index, rowCells) {
  const n = EUCLID_SPANS[index];
  if (n) return n;
  return n === 0 && rowCells >= 1 && rowCells <= EUCLID_MAX ? Math.round(rowCells) : 16;
}

/**
 * The grids the sequencer can show: how many ticks one shown step is (24 ticks to a 16th). Finer
 * steps and triplets are only another way to look at and paint the same notes.
 */
export const SEQ_GRIDS = [
  { id: 24, label: '1/16' },
  { id: 12, label: '1/32' },
  { id: 16, label: '1/16 T' },
  { id: 32, label: '1/8 T' },
];

/** The pitch a new step row of a synth track starts on (C4). */
export const SEQ_DEFAULT_PITCH = 60;

/** The amounts Humanize offers: the most a velocity may move, up or down (0..1). */
export const HUMANIZE_AMOUNTS = [0.05, 0.1, 0.15, 0.2, 0.3, 0.5];

/**
 * Keys act on the notes of the piano roll, the blocks of the playlist or the picked row of the
 * sequencer only while that window shows: forgets a focus whose window is hidden.
 * @param {UiState} ui
 * @returns {void}
 */
export function dropHiddenFocus(ui) {
  if (ui.focus === 'roll' && !ui.panes.includes('pianoroll')) ui.focus = '';
  if (ui.focus === 'playlist' && !ui.panes.includes('playlist')) ui.focus = '';
  if (ui.focus === 'seq' && !ui.panes.includes('sequencer')) ui.focus = '';
}

/**
 * Closes every popover (drop lists, the preset list, the menus, a name being typed).
 * @param {UiState} ui
 * @returns {boolean} true when something was open
 */
export function closePopovers(ui) {
  const any = ui.openChoice !== '' || ui.presetOpen || ui.menu !== '' || ui.fxAddOpen !== '' || ui.renamingSong || ui.seqMenu !== null || ui.rollMenu !== null || ui.noteProps !== null || ui.plMenu !== null || ui.patMenu !== null || ui.instRenaming !== '';
  ui.patMenu = null;
  ui.instRenaming = '';
  ui.openChoice = '';
  ui.presetOpen = false;
  ui.menu = '';
  ui.fxAddOpen = '';
  // The mixer's own: a strip's menu, a name being typed on a strip, an effect's menu, a slot's
  // list of types or menu, the menu of an instrument's mixer number box, a route's menu at the
  // foot of a strip.
  const anyMix = ui.stripMenu >= 0 || ui.stripRenaming >= 0 || ui.fxMenu !== null || ui.slotPop !== null || ui.routeMenu !== null || ui.routePop !== null;
  ui.stripMenu = -1;
  ui.stripRenaming = -1;
  ui.fxMenu = null;
  ui.slotPop = null;
  ui.routeMenu = null;
  ui.routePop = null;
  ui.seqMenu = null;
  ui.rollMenu = null;
  ui.noteProps = null;
  ui.plMenu = null;
  ui.renamingSong = false;
  ui.confirmRemove = '';
  ui.layoutRenaming = '';
  // The synth and drum panels' own lists and tools (appSynth.js keeps them in ui.synthUi).
  const su = /** @type {any} */ (ui).synthUi;
  const anySynth = !!su && (su.modTarget !== '' || su.lfoMenu >= 0 || su.padPick !== '' || su.padRename >= 0 || !!su.ctlMenu || !!su.blockMenu || !!su.bandMenu || !!su.macroRename);
  if (su) { su.modTarget = ''; su.lfoMenu = -1; su.padPick = ''; su.padRename = -1; su.ctlMenu = null; su.blockMenu = null; su.bandMenu = ''; su.macroRename = ''; }
  // The sound picker of the sampler and the kit's pads, a loaded sound's name being typed, the
  // question on the way into a room (closing it calls the way in off), the title's settings.
  const anySound = ui.soundMenu !== null || ui.drumPick !== null || ui.ownSounds.renaming !== '' || ui.agree !== null || ui.titleSettings;
  ui.soundMenu = null;
  ui.drumPick = null;
  ui.ownSounds.renaming = '';
  ui.ownSounds.why = null;
  ui.agree = null;
  ui.titleSettings = false;
  // Batch 3: "Save as my preset" asking for a name, a preset of My sounds being renamed or waiting
  // for a yes to its delete.
  const m = ui.mine;
  const anyMine = !!m && (m.ask !== null || m.renaming !== '' || m.confirm !== '');
  if (m) { m.ask = null; m.renaming = ''; m.confirm = ''; }
  return any || anyMix || anySynth || anySound || anyMine;
}
