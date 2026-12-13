// Every action a player can ask for, in one place (build rule 8). Devices are turned into these
// names by input/input.js. The rest of the game only ever hears the action, never the key or click.
// The fields of each action are described in the header of input/input.js.

/** Turn the sound on or off. */
export const ACTION_TOGGLE_MUTE = 'toggleMute';

/** A knob, fader, toggle, choice or number box asks for a new value. */
export const ACTION_PARAM_CHANGE = 'paramChange';

/** The LFO shape editor asks for a new shape. */
export const ACTION_LFO_SHAPE_CHANGE = 'lfoShapeChange';

/** The pointer moved over a different part of a drawing surface (for highlighting only). */
export const ACTION_SURFACE_HOVER = 'surfaceHover';

/** A modulation source chip is being dragged (start, move, end), for drawing the drag only. */
export const ACTION_MOD_DRAG = 'modDrag';

/** A modulation source chip was dropped on a knob that takes modulation. */
export const ACTION_MOD_ASSIGN = 'modAssign';

/** A key of the PC keyboard piano went down or up. */
export const ACTION_NOTE_ON = 'noteOn';
export const ACTION_NOTE_OFF = 'noteOff';

/** The PC keyboard piano moved up or down an octave. */
export const ACTION_OCTAVE_CHANGE = 'octaveChange';

/** Shortcuts. */
export const ACTION_PLAY_TOGGLE = 'playToggle';
export const ACTION_UNDO = 'undo';
export const ACTION_REDO = 'redo';
export const ACTION_DELETE_SELECTION = 'deleteSelection';
export const ACTION_CANCEL = 'cancel';

/** A choice control's name was clicked: open its drop list (a data-action click). */
export const ACTION_CHOICE_OPEN = 'choiceOpen';

/** A tab of a tab strip was clicked (a data-action click, with group and id). */
export const ACTION_TAB_SELECT = 'tabSelect';

// ---- The workspace (data-action clicks, data-dblaction double-clicks, data-change text fields).
// Field names are the data-* attributes of the element, as strings.

/** Title screen: start a new song. */
export const ACTION_NEW_SONG = 'newSong';
/** Stop the song and go back to the start. */
export const ACTION_STOP = 'stop';
/** Add a track. { kind: 'synth'|'drums'|'sampler' } */
export const ACTION_TRACK_ADD = 'trackAdd';
/** Select a track. { id } */
export const ACTION_TRACK_SELECT = 'trackSelect';
/** Remove a track (undoable). { id } */
export const ACTION_TRACK_REMOVE = 'trackRemove';
/** The typed new name (the Name field of an instrument's menu, or its window's title bar). { id, value } */
export const ACTION_TRACK_RENAME = 'trackRename';
/** Pick a track colour (a swatch of an instrument's menu in the sequencer). { id, color } */
export const ACTION_TRACK_COLOR = 'trackColor';
/** Open or close the preset browser. */
export const ACTION_PRESET_OPEN = 'presetOpen';
/** Load a preset onto the selected track. { id } */
export const ACTION_PRESET_LOAD = 'presetLoad';
/** Load the next or previous preset. { dir: '1'|'-1' } */
export const ACTION_PRESET_STEP = 'presetStep';
/** Set the selected synth back to its starting patch. */
export const ACTION_PATCH_INIT = 'patchInit';
/** Pick a modulation route (the ring drag and Delete then work on it). { id } */
export const ACTION_MOD_SELECT = 'modSelect';
/** Remove a modulation route. { id } */
export const ACTION_MOD_REMOVE = 'modRemove';
/**
 * A window's button in the top bar, or its keys: a hidden window shows and comes to the front, a
 * window that lies behind comes to the front, the window in front hides. { id }
 * id: a window ('playlist', 'sequencer', 'pianoroll', 'mixer', 'keys'), 'instrument' (the
 * picked track's instrument window; hiding shrinks it to its bar in the tray), or 'browser' (the
 * column at the left: shown or hidden).
 */
export const ACTION_PANE_TOGGLE = 'paneToggle';
/** Select a track and open its instrument window. { id } */
export const ACTION_INSTRUMENT_OPEN = 'instrumentOpen';
/** A sound from the browser is being dragged (for drawing). { sound, phase, x, y, over: zone | null } */
export const ACTION_SOUND_DRAG = 'soundDrag';
/**
 * A sound was dropped on a zone (data-drop-zone). { sound, zone }
 * zone: 'sequencer' (a new instrument with that sound), or 'seq:<trackId>' (a row of
 * the sequencer: that instrument gets the sound when it is of the same kind, else a new instrument).
 */
export const ACTION_SOUND_DROP = 'soundDrop';

// ---- Patterns, sequencer, piano roll, playlist (stages 5 and 6).

/** Pick a pattern by its number (its place in the song's list). { n } (from 0, as a string) */
export const ACTION_PATTERN_SELECT = 'patternSelect';
/** The pattern before or after the picked one. { dir: '1'|'-1' } */
export const ACTION_PATTERN_STEP = 'patternStep';
/**
 * Pick a pattern by its id: the top bar's picker, the playlist's pattern list, the sequencer and
 * the piano roll all show it. { id }
 */
export const ACTION_PATTERN_PICK = 'patternPick';
/** Make a new, empty pattern at the end of the list and pick it. */
export const ACTION_PATTERN_NEW = 'patternNew';
/**
 * Open a pattern's menu (name, colour, duplicate, move, delete), or close it when it is open.
 * { id, from: 'list'|'bar' } from: the playlist's pattern list (id: that row's pattern), or the
 * top bar's picker (always the picked pattern). The menu sits under whichever asked.
 */
export const ACTION_PATTERN_MENU = 'patternMenu';
/** The name typed for a pattern ('' = it shows "Pattern N" again). { id, value } */
export const ACTION_PATTERN_NAME = 'patternName';
/** A colour for a pattern. { id, color } (0..11 as a string, '-1' = the default colour) */
export const ACTION_PATTERN_COLOR = 'patternColor';
/**
 * A tool of the pattern menu. { tool, id }
 * tool: 'duplicate' (a copy right after it, picked), 'up' / 'down' (one place in the list),
 * 'delete' (the pattern and its blocks on the playlist; the last pattern leaves a fresh empty one).
 */
export const ACTION_PATTERN_TOOL = 'patternTool';
/**
 * Item 80: clone the picked pattern (the Clone button beside "+" in the top bar, Ctrl+Shift+C): the
 * pattern menu's Duplicate on the picked pattern; the copy is picked. {}
 */
export const ACTION_PATTERN_CLONE = 'patternClone';
/** Fold a drum kit to one row in the sequencer or open it into a row per drum; open a synth into step rows or fold it. { id } */
export const ACTION_SEQ_FOLD = 'seqFold';
/** Hear a drum pad (and pick it in the drum panel). { pad } (an index, as a string) */
export const ACTION_PAD_PLAY = 'padPlay';
/** Loop the region set on the playlist ruler, or not. */
export const ACTION_LOOP_TOGGLE = 'loopToggle';

/**
 * A step of the sequencer's grid was painted or rubbed out.
 * { trackId, pitch, tick (where the shown step starts), grid (ticks per shown step), on, phase, gesture }
 */
export const ACTION_STEP_SET = 'stepSet';
/**
 * The sequencer's menus: open the tools of a step row, or (pitch '-1') a track's own menu; the
 * same one again closes it. { track, pitch } (strings)
 */
export const ACTION_SEQ_MENU = 'seqMenu';
/** Show another page of the row menu. { page: 'main'|'euclid' } */
export const ACTION_SEQ_MENU_PAGE = 'seqMenuPage';
/**
 * A row tool on a step row of the current pattern number. { tool, track, pitch, n? }
 * tool: 'fill' (a hit every n steps), 'clear', 'shiftLeft', 'shiftRight', 'copy', 'paste',
 * 'euclid' (the even spread set in the menu), 'humanize' (small random velocity changes),
 * 'lengthClear' (the row loops with the pattern again), 'remove' (take a synth's step row away).
 * Without track and pitch it acts on the picked row (the shortcuts).
 */
export const ACTION_SEQ_ROW_TOOL = 'seqRowTool';
/**
 * Set per-step values of a step row in the lane under the grid.
 * { lane: 'vel'|'chance'|'repeat'|'shift', trackId, pitch, grid (ticks per shown step),
 *   values: [{step (a shown cell), value (0..1)}], phase, gesture }
 */
export const ACTION_SEQ_LANE_SET = 'seqLaneSet';
/**
 * The end marker of a step row was dragged: the row's own loop length.
 * { trackId, pitch, steps (16ths; as long as the pattern or more clears it), phase, gesture }
 */
export const ACTION_SEQ_ROW_END = 'seqRowEnd';
/** Item 66: the grid shows this many 16th steps at least (this player's view only; 0 = the pattern's
 *  own length). Only the checks and tools use it now: the end handle sets the pattern's length. { steps } */
export const ACTION_SEQ_SHOW = 'seqShow';
/** Item 126: the end handle on the sequencer's ruler was dragged: the picked pattern's length set by
 *  hand, in 16th steps (0 = back to Auto: as long as what is in it). A song edit. { steps, gesture } */
export const ACTION_PATTERN_LENGTH = 'patternLength';
/** Hear a synth track's step row and pick it. { track, pitch } (strings) */
export const ACTION_SEQ_ROW_PLAY = 'seqRowPlay';
/** Add a step row to a synth track, at the pitch its "add row" line shows. { track } */
export const ACTION_SEQ_ROW_ADD = 'seqRowAdd';
/** Show or hide the lane under the sequencer's grid. */
export const ACTION_SEQ_LANE_TOGGLE = 'seqLaneToggle';
/**
 * Item 74: Compact on or off: the Sequencer's names column and the Playlist's pattern list and lane
 * names narrow or roomy. One switch for both (a button in each head); kept on this PC (Settings). {}
 */
export const ACTION_COMPACT_TOGGLE = 'compactToggle';
/**
 * Batch 2 (item 22 H): follow the play marker on or off: while playing, the Playlist and the Piano
 * roll turn the page when the marker leaves the view. One switch for both (a button in each head);
 * kept on this PC (Settings). {}
 */
export const ACTION_FOLLOW_TOGGLE = 'followToggle';
/**
 * Batch 4 (item 17 E): mute or unmute a playlist lane ("Track N"), the FL way: the light before its
 * name. Part of the song (laneSet), so it is shared with friends and undone like an edit. { lane }
 */
export const ACTION_LANE_MUTE = 'laneMute';
/** Open the piano roll on an instrument inside the picked pattern. { trackId } */
export const ACTION_ROLL_OPEN = 'rollOpen';
/** Add a note in the piano roll. { pitch, start (ticks) } */
export const ACTION_ROLL_ADD = 'rollAdd';
/** Select notes. { ids, add (keep the ones selected) , toggle } */
export const ACTION_ROLL_SELECT = 'rollSelect';
/** The selection box being drawn, or null when it is let go. { box } */
export const ACTION_ROLL_BOX = 'rollBox';
/** Move notes. { origin: [{id, start, pitch}], dStart (ticks), dPitch, phase, gesture } */
export const ACTION_ROLL_MOVE = 'rollMove';
/** Change note lengths. { origin: [{id, length}], dLength (ticks), phase, gesture } */
export const ACTION_ROLL_RESIZE = 'rollResize';
/** Remove notes. { ids } */
export const ACTION_ROLL_REMOVE = 'rollRemove';
/** Set velocities in the velocity lane. { changes: [{id, vel}], phase, gesture } */
export const ACTION_VEL_SET = 'velSet';
/** Scroll or zoom a view. { view: 'roll'|'playlist', dx (steps), dy (rows), zoom (factor), anchor (step) } */
export const ACTION_VIEW_CHANGE = 'viewChange';
/** Put the picked pattern on a lane of the playlist at a step (an empty pattern too). { lane, step, gesture? } */
export const ACTION_PLACE_PAINT = 'placePaint';
/**
 * A plain press on a block of the playlist: its pattern becomes the picked one everywhere, and the
 * block's pattern and length are what a click on empty space puts down next (item 66). { id } (a placement id)
 */
export const ACTION_PLACE_PICK = 'placePick';
/** Pick blocks on the playlist. { ids, add (keep the ones picked), toggle } (ids [] for none) */
export const ACTION_PLACE_SELECT = 'placeSelect';
/** The playlist's selection box being drawn, or null when it is let go. { box } */
export const ACTION_PLACE_BOX = 'placeBox';
/**
 * Move blocks in time and between lanes.
 * { origin: [{id, startStep, lengthSteps, offsetSteps, lane}], dStep, dLane, phase, gesture }
 */
export const ACTION_PLACE_MOVE = 'placeMove';
/**
 * Stretch or shorten blocks from one edge. { origin: [as placeMove], edge: 'start'|'end', dStep, unit?, phase, gesture, grab? }
 * grab: the block whose edge the hand holds; when the drag ends its length is what a click on empty space puts down next (item 66).
 * The start edge trims the block from the left: what it plays stays where it is in time.
 * unit: the grid step the drag snaps to (an edge dragged past the other one stops a unit short of it).
 */
export const ACTION_PLACE_RESIZE = 'placeResize';
/**
 * Item 66: Shift + drag on a block carries a copy of the blocks (the picked ones when the block is
 * among them, else that block) that follows the pointer; the originals stay.
 * { origin: [as placeMove], dStep, dLane, phase: 'start'|'move'|'end'|'cancel', gesture }
 * While it lasts the app shows where the copies would land; 'end' puts them there, 'cancel' drops them.
 */
export const ACTION_PLACE_COPY = 'placeCopy';
/** Remove blocks. { ids, gesture? } */
export const ACTION_PLACE_REMOVE = 'placeRemove';
/**
 * Item 92 (playlist): Shift + drag on empty space with the Draw tool paints a run of blocks along
 * the lane, back to back, as long as the brush (FL's paint drag). Every slot of the brush's length,
 * counted from anchor, that the stretch [from, to] touches gets a block when it is free.
 * { lane, anchor, from, to, gesture }
 */
export const ACTION_PLACE_PAINT_RUN = 'placePaintRun';
/**
 * Item 92 (playlist): the knife of a right-click-and-hold drag, while it is drawn (null when it is
 * let go). { knife: {x0, y0, x1, y1, cuts: [{id, step}]} | null } (canvas px; cuts: where each block is cut)
 */
export const ACTION_PLACE_KNIFE = 'placeKnife';
/** Item 92 (playlist): cut blocks where the knife crossed them, one undo step. { cuts: [{id, step}], gesture } */
export const ACTION_PLACE_SLICE = 'placeSlice';
/**
 * Item 92 (playlist): Shift + wheel over a lane's name moves the lane up or down (its blocks, its
 * mute, and from song format 15 its name and colour trade places with the next lane's; FL's reorder
 * of tracks). { lane, dir: -1|1 }
 */
export const ACTION_LANE_MOVE = 'laneMove';
/**
 * Song format 15 (FL's mute tool): mute or unmute blocks. Shared with friends; one gesture is one
 * undo step. { ids, value: true|false|'toggle', gesture? } ('toggle': each block the other way)
 */
export const ACTION_PLACE_MUTE = 'placeMute';
/** FL's Alt+M / Alt+Shift+M: mute or unmute the picked blocks (while the playlist is worked in). { value: true|false } */
export const ACTION_PLACE_MUTE_PICKED = 'placeMutePicked';
/** A click on a playlist lane's name: it becomes the lane F2 renames. { lane } */
export const ACTION_LANE_PICK = 'lanePick';
/** Right click on a playlist lane's name: its menu (FL's track menu). { lane } */
export const ACTION_LANE_MENU = 'laneMenu';
/**
 * Rename a playlist lane: its menu opens with the name ready to type over (a double-click on its
 * name; F2 renames the lane under the pointer, else the one last clicked). { lane? }
 */
export const ACTION_LANE_RENAME = 'laneRename';
/** A playlist lane's own name typed in its menu ('' = "Track N"). Song format 15. { lane, value } */
export const ACTION_LANE_NAME = 'laneName';
/** A playlist lane's own colour from its menu (-1 = none). Song format 15. { lane, color } */
export const ACTION_LANE_COLOR = 'laneColor';
/**
 * One item of a playlist lane's menu: 'muteClips', 'unmuteClips', 'insert' (a new lane here, this
 * one and those under it move down), 'delete' (the lane and its blocks; those under it move up),
 * 'clone' (a copy of the lane, its blocks too, under it), 'up', 'down'. One undo step each,
 * shared with friends. { lane, tool }
 */
export const ACTION_LANE_TOOL = 'laneTool';
/**
 * FL's Ctrl + right-drag: zoom the playlist or the piano roll to the area dragged over.
 * Playlist: { view: 'playlist', fromStep, toStep, laneA, laneB }; piano roll: { view: 'roll',
 * fromStep, toStep, pitchA, pitchB }
 */
export const ACTION_ZOOM_AREA = 'zoomArea';
/**
 * FL's Ctrl + right click (no drag): back to the view before the last zoom to an area; when there is
 * none, zoom out to the whole song (playlist) or pattern (piano roll), and the next one goes back. { view }
 */
export const ACTION_UNZOOM = 'unzoom';
/** Item 95: the playlist's magnet button: open or close its snap menu. */
export const ACTION_PL_SNAP_MENU = 'plSnapMenu';
/** Item 95: a pick in the playlist's snap menu. { id } (an id of data/playlistSnap.json) */
export const ACTION_PL_SNAP = 'plSnap';
/**
 * Item 95, the Playback tool: the song plays from a step while the button is held, and stops when it
 * is let go (the play start goes back to where it was). { step } to start, { step: -1 } to stop.
 */
export const ACTION_PL_AUDITION = 'plAudition';
/** Cut a block in two at a song step (the Split tool). { id, step } */
export const ACTION_PLACE_SPLIT = 'placeSplit';
/** Open a block's pattern in the piano roll (a double-click). { id } */
export const ACTION_PLACE_OPEN = 'placeOpen';
/** Open or close the playlist's block menu (name, colour, pattern, tools for the picked blocks). */
export const ACTION_PLACE_MENU = 'placeMenu';
/**
 * A tool for the picked blocks. { tool }
 * tool: 'split' (at the play start), 'loop' (the loop goes round them), 'duplicate' (copies right
 * after them), 'unique' (each gets a copy of its pattern of its own), 'open' (in the piano roll),
 * 'remove'.
 */
export const ACTION_PLACE_TOOL = 'placeTool';
/** The name typed for the picked blocks ('' = the pattern's). { value } */
export const ACTION_PLACE_NAME = 'placeName';
/** A colour for the picked blocks. { color } (0..11 as a string, '-1' = the pattern's) */
export const ACTION_PLACE_COLOR = 'placeColor';
/** Shortcut: cut the picked blocks (or every block there) at the play start. */
export const ACTION_PLACE_SPLIT_AT_START = 'placeSplitAtStart';
/** Shortcut: put the loop round the picked blocks and switch it on. */
export const ACTION_LOOP_TO_PICKED = 'loopToPicked';
/** Zoom and scroll the playlist so the whole song shows. */
export const ACTION_PLAYLIST_FIT = 'playlistFit';
/** Add a marker (a named place on the timeline). { step? } (left out: at the play start) */
export const ACTION_MARKER_ADD = 'markerAdd';
/** Move a marker. { id, step, phase, gesture } */
export const ACTION_MARKER_MOVE = 'markerMove';
/** Remove a marker. { id } */
export const ACTION_MARKER_REMOVE = 'markerRemove';
/** Open a marker's small menu (its name, play from it, remove it), or close it. { id } */
export const ACTION_MARKER_MENU = 'markerMenu';
/** The name typed for a marker. { id, value } */
export const ACTION_MARKER_NAME = 'markerName';
/** Set where Song mode starts playing. { step } */
export const ACTION_SONG_SEEK = 'songSeek';
/** Set the loop region (and turn the loop on, unless on: false). { startStep, endStep, phase, on? } */
export const ACTION_LOOP_SET = 'loopSet';

// ---- Mixer, effects, songs, online play (stages 4, 7, 8, 9).
// (The clip grid's actions clipLaunch, clipRow, clipStop and clipStopAll went with the clip grid:
// archive/clip-grid/.)

/** A list item (an effect in the rack) being dragged. { group, id, phase, x, y, over } */
export const ACTION_ITEM_DRAG = 'itemDrag';
/**
 * Item 134 (B8): Alt + drag from one element marked data-copy-item onto another of the same
 * data-copy-group (one LFO tab onto another). copyDrag { group, id, over, phase: 'move'|'end' }
 * while it moves (over: the id under the pointer, '' for none); copyDrop { group, from, to } when it
 * is let go over another one.
 */
export const ACTION_COPY_DRAG = 'copyDrag';
export const ACTION_COPY_DROP = 'copyDrop';
/** A list item dropped on a new place. { group, id, index } */
export const ACTION_ITEM_DROP = 'itemDrop';
/** The pointer over a song pane, in musical places (presence). { surface, step, row } */
export const ACTION_POINTER_AT = 'pointerAt';
/** Pick a mixer strip: its slots show beside the strips. { mixer } (its number as a string, '0' = the master) */
export const ACTION_STRIP_SELECT = 'stripSelect';
/** Open or close the list of effect types of a rack. { chain } */
export const ACTION_FX_ADD_OPEN = 'fxAddOpen';
/** Add an effect at the end of a chain. { chain, kind } */
export const ACTION_FX_ADD = 'fxAdd';
/** Remove an effect. { chain, id } */
export const ACTION_FX_REMOVE = 'fxRemove';
/** Open a menu or dialog of the top bar ('song', 'open', 'export', 'online', 'settings', 'help'), or close it. { id }
 *  Batch 6: 'help' is the shortcut help screen (F1, data/keymap.json). */
export const ACTION_MENU = 'menu';
/** Start renaming the song (click on its name). */
export const ACTION_SONG_RENAME_START = 'songRenameStart';
/** The typed song name. { value } */
export const ACTION_SONG_RENAME = 'songRename';
/** Title screen: carry on with the song open last time. */
export const ACTION_CONTINUE_SONG = 'continueSong';
/** Open a song from the browser's library. { id } */
export const ACTION_LIBRARY_OPEN = 'libraryOpen';
/** Remove a song from the library (asks once, then does it). { id } */
export const ACTION_LIBRARY_REMOVE = 'libraryRemove';
/** Save the song as a file. */
export const ACTION_SAVE_FILE = 'saveFile';
/** A song file was chosen. { file } */
export const ACTION_OPEN_FILE = 'openFile';
/** Export the song as a WAV file (the choices are in the export dialog). */
export const ACTION_EXPORT_WAV = 'exportWav';
/** Batch 6: save a stem made by the last stem export again. { id } its place in the list, or 'all' */
export const ACTION_STEM_SAVE = 'stemSave';
/** Batch 6: the text typed in the shortcut help screen's search box. { value } */
export const ACTION_HELP_SEARCH = 'helpSearch';
/** The typed player name. { value } */
export const ACTION_PLAYER_NAME = 'playerName';
/** The typed join code. { value } */
export const ACTION_JOIN_CODE = 'joinCode';
/** Open a room. */
export const ACTION_HOST = 'host';
/** Join the room whose code was typed. */
export const ACTION_JOIN = 'join';
/** Leave the room (the song stays). */
export const ACTION_LEAVE = 'leave';
/** Copy the room code. */
export const ACTION_COPY_CODE = 'copyCode';
/** Leave the room and join it again with the same code (the song kept differing from the host's). */
export const ACTION_REJOIN = 'rejoin';

/**
 * The piano roll's Paint tool: a press and drag lays notes one after another along the way.
 * { pitch, tick (under the pointer, not snapped), phase, gesture }
 */
export const ACTION_ROLL_PAINT = 'rollPaint';
/**
 * Change where notes start by dragging their left ends (their ends stay put).
 * { origin: [{id, start, length}], dStart (ticks), phase, gesture }
 */
export const ACTION_ROLL_RESIZE_START = 'rollResizeStart';
/** Set where in the pattern Play starts (a click on the piano roll's ruler). { step } */
export const ACTION_ROLL_PLAY_FROM = 'rollPlayFrom';
/**
 * Set per-note values in the lane under the piano roll.
 * { lane: 'vel'|'chance'|'repeat', values: [{id, value (0..1)}], phase, gesture }
 */
export const ACTION_ROLL_LANE_SET = 'rollLaneSet';
/** Show or hide the lane under the piano roll. */
export const ACTION_ROLL_LANE_TOGGLE = 'rollLaneToggle';
/** Show or hide the other instruments of the same pattern behind the piano roll's own notes. */
export const ACTION_ROLL_GHOSTS = 'rollGhosts';
/** Open one of the piano roll's menus, or close it when it is open. { page: 'tools'|'scale'|'chord' } */
export const ACTION_ROLL_MENU = 'rollMenu';
/** Pick the chord a drawn note is stamped as. { id } ('' for a single note) */
export const ACTION_ROLL_CHORD = 'rollChord';
/**
 * A tool of the piano roll on the picked notes (on every note of the pattern when none is picked).
 * { tool: 'quantize'|'quantizeEnds'|'legato'|'flipTime'|'flipPitch'|'chop'|'glue'|'strumUp'|'strumDown'|
 *         'arp'|'duplicate'|'invert'|'selectAll' }
 */
export const ACTION_ROLL_TOOL = 'rollTool';
/** Shortcuts for the piano roll's tools (they act while the player is working in the piano roll). */
export const ACTION_ROLL_QUANTIZE = 'rollQuantize';
export const ACTION_ROLL_LEGATO = 'rollLegato';
export const ACTION_ROLL_CHOP = 'rollChop';
export const ACTION_ROLL_GLUE = 'rollGlue';
export const ACTION_ROLL_INVERT = 'rollInvert';

/** Shortcuts (data/keymap.json) for the piano roll and the playlist. */
export const ACTION_COPY = 'copy';
export const ACTION_PASTE = 'paste';
export const ACTION_DUPLICATE = 'duplicate';
export const ACTION_SELECT_ALL = 'selectAll';
export const ACTION_NUDGE_LEFT = 'nudgeLeft';
export const ACTION_NUDGE_RIGHT = 'nudgeRight';
export const ACTION_NUDGE_UP = 'nudgeUp';
export const ACTION_NUDGE_DOWN = 'nudgeDown';
export const ACTION_NUDGE_UP_OCTAVE = 'nudgeUpOctave';
export const ACTION_NUDGE_DOWN_OCTAVE = 'nudgeDownOctave';
/** A small move left or right (Shift + arrow): a quarter of the grid step. */
export const ACTION_NUDGE_LEFT_FINE = 'nudgeLeftFine';
export const ACTION_NUDGE_RIGHT_FINE = 'nudgeRightFine';
// ---- The synth panel and the drum panel (appSynth.js).

/** Switch a modulation route between one way and two ways. { id } */
export const ACTION_MOD_WAY = 'modWay';
/** Open the list of knobs a route can move (the same one again closes it). { id } */
export const ACTION_MOD_TARGET_OPEN = 'modTargetOpen';
/** Point a route at another knob. { id, param } */
export const ACTION_MOD_TARGET = 'modTarget';
/** Open or close the shape list of an LFO. { index } */
export const ACTION_LFO_MENU = 'lfoMenu';
/** Put a shape from the list into an LFO. { index, shape (its id), own ('1' for one of the player's own) } */
export const ACTION_LFO_SHAPE_LOAD = 'lfoShapeLoad';
/** Keep an LFO's shape among the player's own shapes. { index } */
export const ACTION_LFO_SHAPE_SAVE = 'lfoShapeSave';
/** Remove one of the player's own shapes. { shape } */
export const ACTION_LFO_SHAPE_DROP = 'lfoShapeDrop';
/** Batch 5b: a synth's drawn velocity or note curve back to its starting shape (a straight line). { index } */
export const ACTION_CURVE_RESET = 'curveReset';
/** Batch 5a: the tool the shape editor draws with (this player's own). { tool: 'point'|'step'|'rampUp'|'rampDown' } */
export const ACTION_SHAPE_TOOL = 'shapeTool';
/** Batch 5a: the Point tool's snap to the grid, on or off (this player's own). {} */
export const ACTION_SHAPE_SNAP = 'shapeSnap';
/** Batch 5a: a helper on a whole shape, one undo step. { do: 'clear'|'flip'|'invert'|'mirror', index, curve ('1' for a drawn curve) } */
export const ACTION_SHAPE_DO = 'shapeDo';
/** Item 134: zoom of an envelope picture (this player's own). { env, do: 'in'|'out'|'lock', span (ms shown now), key } */
export const ACTION_ENV_ZOOM = 'envZoom';
/** Item 134: open or close the small menu of an envelope or an LFO. { menu: 'env:0' | 'lfo:2' } */
export const ACTION_BAND_MENU = 'bandMenu';
/** Item 134: the next or the previous of our shapes into an LFO (one undo step). { index, step: 1|-1 } */
export const ACTION_LFO_SHAPE_STEP = 'lfoShapeStep';
/** Item 134: the grid up of a shape editor (this player's own). { key ('l0', 'c0'), value } */
export const ACTION_SHAPE_GRID_Y = 'shapeGridY';
/** Item 134 (B7): start typing a macro's name (double-click on it). { macro } */
export const ACTION_MACRO_RENAME_START = 'macroRenameStart';
/** Item 134 (B7): the typed macro name. { macro, value } */
export const ACTION_MACRO_RENAME = 'macroRename';
/** The text typed in a sound list's search box, as it is typed. { value } */
export const ACTION_PRESET_SEARCH = 'presetSearch';
/** Mark a sound as a favourite, or take the mark away. { id } */
export const ACTION_PRESET_FAV = 'presetFav';
/** Flip between the two versions (A and B) of the selected synth's sound. */
export const ACTION_PATCH_AB = 'patchAB';
/** Turn the selected synth's knobs to random places inside safe ranges. */
export const ACTION_PATCH_RANDOM = 'patchRandom';
/** A pad tool of the drum panel. { tool: 'rename'|'copy'|'swap', pad } (copy and swap then wait for a click on the other pad) */
export const ACTION_PAD_TOOL = 'padTool';
/** The typed pad name. { pad, value } */
export const ACTION_PAD_RENAME = 'padRename';

/** Shortcuts for the picked row of the sequencer: move its hits one step (wrapping). */
export const ACTION_SEQ_SHIFT_LEFT = 'seqShiftLeft';
export const ACTION_SEQ_SHIFT_RIGHT = 'seqShiftRight';

// ---- Mixer and effects round: strips, effect shortcuts, mute and solo.

/** Open the menu of a mixer strip (rename, colour), or close it when it is open. { mixer } */
export const ACTION_STRIP_MENU = 'stripMenu';
/** Start renaming a mixer track on its strip (double-click on the name). { mixer } */
export const ACTION_STRIP_RENAME_START = 'stripRenameStart';
/** The name typed on a mixer strip ('' = it shows its number again). { mixer, value } */
export const ACTION_STRIP_RENAME = 'stripRename';
/** A colour for a mixer track. { mixer, color } (0..11 as a string, '-1' = the default colour) */
export const ACTION_STRIP_COLOR = 'stripColor';
/**
 * A click on a mixer strip's light. { mixer, mods: {ctrl, shift, alt} }
 * A plain click mutes or unmutes that mixer track. Ctrl + click solos it as a right click does
 * (Ctrl + Shift + click: adds it to the solos). The master's light only mutes.
 */
export const ACTION_STRIP_LIGHT = 'stripLight';
/**
 * A right click on a mixer strip's light: solo that mixer track alone among the mixer tracks, or
 * take it out of solo when it is soloed. Shift held: add it to the solos (or take it out) and leave
 * the others as they are. { mixer, mods: {ctrl, shift, alt} } The master has no solo.
 */
export const ACTION_STRIP_SOLO = 'stripSolo';

// ---- Step 53b: routes between mixer tracks, at the foot of the strips (song/routes.js).
// `from` is the picked mixer track (the one whose sound is sent), `to` the strip whose foot was
// clicked (the one the sound goes INTO); both are mixer numbers as strings ('0' = the master).

/**
 * A click on the arrow at the foot of a strip: "Route to this track". The picked mixer track is
 * sent into that one as well as where it already goes (a new route, at 100 %). { from, to }
 * Nothing happens when that route would close a loop (the arrow is drawn dimmed then).
 */
export const ACTION_STRIP_ROUTE_ADD = 'stripRouteAdd';
/** "Route to this track only": the picked mixer track then goes into that one alone. { from, to } */
export const ACTION_STRIP_ROUTE_ONLY = 'stripRouteOnly';
/** "Remove this route" (removing the last one is allowed: the track then goes nowhere). { from, to } */
export const ACTION_STRIP_ROUTE_REMOVE = 'stripRouteRemove';
/**
 * A right click on the arrow or the route knob at the foot of a strip: open its small menu, or
 * close it when it is open. { from, to }
 */
export const ACTION_STRIP_ROUTE_MENU = 'stripRouteMenu';
/**
 * A click on a route knob that was not a drag: nothing changes, and the strip under it is not
 * picked (the knob belongs to the picked track's route). { from, to }
 */
export const ACTION_STRIP_ROUTE_KNOB = 'stripRouteKnob';
/** The row of mixer strips scrolled sideways (the lines of the picked track's routes follow). */
export const ACTION_STRIPS_SCROLL = 'stripsScroll';

// ---- Stage 2b: the mixer tracks' slots, and the number that links an instrument to its mixer track.

/**
 * A click on a slot of the picked strip. { mixer, slot } (slot counted from 0, as strings)
 * A full slot: its controls show under (or beside) the slot column. An empty slot: the list of
 * effect types to put there opens (or closes).
 */
export const ACTION_SLOT_PICK = 'slotPick';
/** Open (or close) the list of effect types for a slot. { mixer, slot, mode: 'put'|'replace' } */
export const ACTION_SLOT_TYPES = 'slotTypes';
/** A type from that list: into the empty slot, or in place of the effect there. { kind } */
export const ACTION_SLOT_PUT = 'slotPut';
/** Open (or close) the menu of a full slot (replace, remove, move up, move down). { mixer, slot } */
export const ACTION_SLOT_MENU = 'slotMenu';
/** A tool of the slot menu. { tool: 'replace'|'remove'|'up'|'down', mixer, slot } */
export const ACTION_SLOT_TOOL = 'slotTool';
/** Hide the controls of the picked slot. */
export const ACTION_SLOT_CLOSE = 'slotClose';
/**
 * Open (or close) the menu of an instrument's mixer number box. { track, from }
 * from: where the box is ('seq' = its line in the sequencer, or the instrument window's id), so the
 * menu opens under the box that asked.
 */
export const ACTION_ROUTE_MENU = 'routeMenu';
/** Play an instrument into a mixer track. { track, mixer } (mixer: a number as a string, or 'free' = the next free one) */
export const ACTION_ROUTE_SET = 'routeSet';
/**
 * Show a mixer track in the mixer: the window opens (or comes to the front) with that strip picked.
 * { mixer } or { track } (that instrument's mixer track)
 */
export const ACTION_MIX_SHOW = 'mixShow';
/** Switch one effect on or off (a click on its name on a mixer strip). { chain, id } */
export const ACTION_FX_TOGGLE = 'fxToggle';
/** Show one effect in the rack: its strip is picked and the rack scrolls to it. { chain, id } */
export const ACTION_FX_SHOW = 'fxShow';
/** Open the menu of one effect in the rack, or close it when it is open. { chain, id } */
export const ACTION_FX_MENU = 'fxMenu';
/** Show another page of the effect menu. { page: 'main'|'copyTo' } */
export const ACTION_FX_MENU_PAGE = 'fxMenuPage';
/**
 * An effect shortcut. { tool, chain, id, to? }
 * tool: 'duplicate' (a copy right after it), 'copy' (remember it), 'paste' (the remembered effect
 * after this one; without id at the end of the chain), 'copyTo' (a copy at the end of chain `to`).
 */
export const ACTION_FX_TOOL = 'fxTool';
/** Take every track out of solo. */
export const ACTION_SOLO_CLEAR = 'soloClear';
/** Shortcuts for the picked track: mute, solo it alone, add it to (or take it out of) the solos. */
export const ACTION_MUTE_PICKED = 'mutePicked';
export const ACTION_SOLO_PICKED = 'soloPicked';
export const ACTION_SOLO_ADD_PICKED = 'soloAddPicked';

// ---- Synth window round: pages, the modulation band, hand habits on every control.

/**
 * The pointer came over (or left) a control, a modulation source handle, or an element with
 * data-hint, with no button down: for the hint line only.
 * { target: {scope, param} | null, source (a source id or ''), hint (the element's data-hint or ''),
 *   action, id, group (a button's data-action, data-id, data-group, or ''), around (the data-hint of
 *   the nearest element round a button that has none of its own), label (its aria-label or short
 *   text), win (the floating window) }
 */
export const ACTION_CONTROL_HOVER = 'controlHover';
/**
 * A right click on a control inside an element with data-control-menu: open that control's menu.
 * { target: {scope, param}, control, def: {kind, min, max, default, curve, step}, value, x, y (screen px) }
 */
export const ACTION_CONTROL_MENU = 'controlMenu';
/** A double-click on a knob or fader while the player's preference is "type a value". Same fields as controlMenu. */
export const ACTION_CONTROL_TYPE = 'controlType';
/**
 * A line of the control menu was clicked. { do, source?, id? }
 * do: 'reset', 'type', 'copy', 'paste', 'sources' (show the source list), 'back', 'mod' (add a route
 * from `source`), 'modOff' (switch route `id` off or on), 'modRemove' (remove route `id`).
 */
export const ACTION_CONTROL_DO = 'controlDo';
/** The value typed for a control (the control menu's text field). { value } */
export const ACTION_CONTROL_TYPED = 'controlTyped';
/** Open the menu of an oscillator or filter block (its button, or a right click on its head). { block } */
export const ACTION_BLOCK_MENU = 'blockMenu';
/**
 * A line of the block menu. { do, with? }
 * do: 'copy', 'paste', 'swapPage' (show the list to swap with), 'swap' (with block `with`), 'init',
 * 'routes' (switch "take the modulation routes along" on or off), 'back'.
 */
export const ACTION_BLOCK_DO = 'blockDo';
/** Show or hide the folded controls of a block of the synth's Sound page. { block } */
export const ACTION_SYNTH_FOLD = 'synthFold';
/** The synth window takes the whole workspace, or goes back to its place (a button and a key). */
export const ACTION_SYNTH_MAX = 'synthMax';
/** Item 68: the whole page fills the screen, or goes back (the top bar's button). {} */
export const ACTION_FULLSCREEN = 'fullscreen';
/** Item 68: the page went into or out of fullscreen (the button, Esc, the browser's own ways). { on } */
export const ACTION_FULLSCREEN_STATE = 'fullscreenState';
/**
 * Item 119: the scope behind the windows on or off (the top bar's button beside Fullscreen). This
 * player's own setting, kept on this PC (Settings), never in the song and never sent. {}
 */
export const ACTION_SCOPE_TOGGLE = 'scopeToggle';
/**
 * A tab of the modulation band. { zone: 'macros'|'env'|'lfo'|'note'|'voice', id?, fold? }
 * id: which envelope or LFO (random sources follow the LFOs). fold: '1' when the band is folded to
 * its tab strip, so the click also opens (or closes) that zone over the page.
 */
export const ACTION_BAND_TAB = 'bandTab';
/** Switch a modulation route off (its depth goes to 0 and is remembered) or on again. { id } */
export const ACTION_MOD_ONOFF = 'modOnOff';
/** A preference of this player on the synth's Setup page. { key, value } */
export const ACTION_SETUP_SET = 'setupSet';

// ---- Floating windows (appWindows.js turns these into calls of the window manager, windows.js).

/** A press anywhere inside a window: it comes to the front. { id } */
export const ACTION_WIN_FRONT = 'winFront';
/**
 * A window dragged by its title bar. { id, dx, dy (CSS px from where the press began), phase:
 * 'start'|'move'|'end', free (Alt is held: no snapping), cancel? (Escape: back where it was) }
 */
export const ACTION_WIN_MOVE = 'winMove';
/** A window dragged by an edge or a corner. As winMove, plus edge: 'n'|'s'|'e'|'w'|'ne'|'nw'|'se'|'sw'. */
export const ACTION_WIN_RESIZE = 'winResize';
/** Maximise a window, or put it back (its button, or a double-click on its title bar). { id } */
export const ACTION_WIN_MAX = 'winMax';
/** Close a window (its x). An instrument window leaves no bar in the tray. { id } */
export const ACTION_WIN_CLOSE = 'winClose';
/** Shrink an instrument window to its bar in the tray. { id } */
export const ACTION_WIN_SHRINK = 'winShrink';
/** Pin an instrument window (it stays open when another track is picked), or let it go. { id } */
export const ACTION_WIN_PIN = 'winPin';
/** A bar in the tray was pressed: that track's instrument opens. { id } (a track id) */
export const ACTION_INST_BAR = 'instBar';
/** Item 121: the × on a bar in the tray: the bar goes (the window is closed; the instrument stays in
 *  the song, and opens again from the sequencer or the Instruments list). { id } (a track id) */
export const ACTION_INST_BAR_CLOSE = 'instBarClose';
/** Item 124: start typing a new name for the instrument on its window's title bar (a double-click on
 *  the name; Enter keeps it as ACTION_TRACK_RENAME, Escape puts the old one back). { id } (a window id) */
export const ACTION_INST_RENAME = 'instRename';
/** Switch to a layout. { id } a built-in layout's id, or 'own:<name>' for one of the player's own */
export const ACTION_LAYOUT_APPLY = 'layoutApply';
/** The name typed for "save current as" in the Layout menu. { value } */
export const ACTION_LAYOUT_DRAFT = 'layoutDraft';
/** Keep the windows as they are now as one of the player's own layouts, under the typed name. */
export const ACTION_LAYOUT_SAVE = 'layoutSave';
/** Start renaming one of the player's own layouts. { id } (its name) */
export const ACTION_LAYOUT_RENAME_START = 'layoutRenameStart';
/** The new name typed for an own layout. { id (the old name), value } */
export const ACTION_LAYOUT_RENAME = 'layoutRename';
/** Remove one of the player's own layouts. { id } (its name) */
export const ACTION_LAYOUT_REMOVE = 'layoutRemove';
/** Back to the tidy default layout. */
export const ACTION_LAYOUT_RESET = 'layoutReset';
/** A tile helper. { how: 'gather' (every window back onto the desk) | 'cascade' } */
export const ACTION_WIN_TILE = 'winTile';

// ---- The sampler and the sound picker (stage 3b; appSampler.js turns these into edits).

/**
 * Open the sound picker of an instrument window, or close it when it is open for the same thing.
 * { track, pad } pad '-1' (or left out): the sampler's own sound; a pad index: that pad of a kit;
 * 'picked': the kit's picked pad (the drum panel's sound box). soundPick takes the same pad values.
 */
export const ACTION_SOUND_MENU = 'soundMenu';
/**
 * Pick a sound for a sampler or a pad of a kit. { track, pad, id } id: a built-in sound's id, or ''
 * (a pad goes back to its drum). Or { track, pad, dir: '1'|'-1' }: the next or previous built-in
 * sound (the picker's arrows). One undo step each.
 */
export const ACTION_SOUND_PICK = 'soundPick';
/**
 * The sampler's wave picture is zoomed or scrolled (this player's own view, never in the song).
 * { scope (the track id), zoom (factor), at (0..1, the place that stays put) } or { scope, shift
 * (a share of the sound) } or { scope, fit: true } (the whole sound again)
 */
export const ACTION_WAVE_VIEW = 'waveView';

// ---- Players' own sound files (stage 4; appSounds.js turns these into loads and edits).

/**
 * A sound file the player picked (a file picker with data-file) or dropped from the PC's file
 * manager on a place that takes one (data-file-drop). { file, track, pad } track: the sampler or kit
 * it is for ('' = a new sampler; 'song' = only into the song's sounds); pad: '-1' a sampler's own
 * sound, a pad index or 'picked' (the kit's picked pad).
 */
export const ACTION_SOUND_FILE = 'soundFile';
/**
 * A file from the PC is being dragged over the game. { zone } the place it would land on (the
 * data-file-zone of a place that takes a sound file), or '' (none). For drawing only.
 */
export const ACTION_FILE_HOVER = 'fileHover';
/**
 * The answer to "take sounds your friends load?" asked on the way into a room. { answer: 'yes' |
 * 'no' }. The way in (hosting or joining) goes on after it.
 */
export const ACTION_SOUNDS_AGREE = 'soundsAgree';
/** The setting "take sounds from friends" switched. { on: '1' | '0' } */
export const ACTION_SOUNDS_ACCEPT = 'soundsAccept';
/** Ask the room again for loaded sounds that did not arrive whole. */
export const ACTION_SOUNDS_RETRY = 'soundsRetry';
/** Start typing a new name for a loaded sound. { id } */
export const ACTION_OWN_SOUND_RENAME_START = 'ownSoundRenameStart';
/** The new name typed for a loaded sound. { id, value } */
export const ACTION_OWN_SOUND_RENAME = 'ownSoundRename';
/** Take a loaded sound out of the song (refused, with the reason shown, while something plays it). { id } */
export const ACTION_OWN_SOUND_REMOVE = 'ownSoundRemove';
/** Close the note about a loaded sound (a refusal or a quiet note). */
export const ACTION_SOUND_NOTE_CLOSE = 'soundNoteClose';
/** Open or close the small settings panel of the title screen. */
export const ACTION_SETTINGS = 'settings';

// ---- Item 57: record what you play, a MIDI keyboard, the metronome and the count-in.

/** The record button by the transport: armed or not (this player's own). */
export const ACTION_REC_TOGGLE = 'recToggle';
/** The metronome button: the click on every beat on or off (this player's own setting). */
export const ACTION_METRONOME_TOGGLE = 'metronomeToggle';
/** The count-in button: off, 1 bar, 2 bars, round again. { dir?: '-1' } goes the other way. */
export const ACTION_COUNT_IN_STEP = 'countInStep';
/** "Snap while recording" on or off (this player's own setting). */
export const ACTION_REC_SNAP_TOGGLE = 'recSnapToggle';
/** Settings: which MIDI keyboard plays. { id: '' (none) | 'all' (any) | an input's id } */
export const ACTION_MIDI_PICK = 'midiPick';
/**
 * From the input layer (input/midi.js): how MIDI stands. { state: 'off' | 'asking' | 'on' |
 * 'unavailable' | 'denied', devices: {id, name}[], choice }
 */
export const ACTION_MIDI_STATUS = 'midiStatus';
/** A MIDI keyboard's pitch bend moved. { value: -1..1 } */
export const ACTION_PITCH_BEND = 'pitchBend';
/** A MIDI keyboard's mod wheel moved. { value: 0..1 } */
export const ACTION_MOD_WHEEL = 'modWheel';
/** Batch 5b: the sustain pedal went down or lifted (a MIDI keyboard's pedal or the PC key; input/sustain.js). { down } */
export const ACTION_SUSTAIN = 'sustain';

// ---- Item 58: automation (song format 10).

/**
 * "Automate" on a control's menu: a new automation clip for that control, with a block on the
 * playlist. { scope, param } (the control's own scope and param)
 */
export const ACTION_AUTO_MAKE = 'autoMake';
/**
 * The automation editor's line (input/surfaces/autoEdit.js). { clipId, what: 'add' | 'move' |
 * 'remove' | 'bend' | 'flat', pointId?, tick?, value?, tension?, phase: 'start' | 'move' | 'end', gesture }
 * 'add' makes a point (the app gives it its id and keeps it for the moves of the same gesture).
 */
export const ACTION_AUTO_POINT = 'autoPoint';
/** What is under the pointer in the automation editor. { hit: {part, pointId, tick, value} | null } */
export const ACTION_AUTO_HOVER = 'autoHover';
/** A tool of the automation editor. { tool: 'length' | 'snap' | 'remove', value? } */
export const ACTION_AUTO_TOOL = 'autoTool';

// ---- Batch 1: the Browser and the keys (items 23 D and G, 26, Ctrl+S).

/**
 * A click on a sound in the Browser: hear it (a short, quiet preview), without loading it. A
 * double-click, the load button beside it, or a drag loads it as before. { id } (a preset id,
 * "bank:<id>" or "file:<id>", view/soundBank.js)
 */
export const ACTION_SOUND_PREVIEW = 'soundPreview';
/** The text typed in one of the Browser's search boxes. { id: 'kits' | 'samplers' | 'bank', value } */
export const ACTION_BROWSER_SEARCH = 'browserSearch';
/**
 * Item 94: fold a Browser section to its caption, or open it again (a click on its caption band).
 * Kept on this PC (Settings), never in the song. { id: 'own'|'mine'|'synth'|'kits'|'smp'|'bank' }
 */
export const ACTION_BROWSER_FOLD = 'browserFold';
/**
 * Item 151: put the Browser's sections back in their first order (the small button in the Browser's
 * head, shown once they were dragged into another). Kept on this PC, never in the song. {}
 * (A section is dragged by its caption as a list item: itemDrag / itemDrop with group 'browser'.)
 */
export const ACTION_BROWSER_ORDER_RESET = 'browserOrderReset';
/**
 * Item 144: open or fold one kind of the Browser's Drum hits (Kicks, Snares, ...) under its heading.
 * Kept on this PC, never in the song. { id: a kind id of data/sounds.json "kinds", 'other' for the rest }
 */
export const ACTION_BROWSER_KIND = 'browserKind';
/**
 * Item 149 stage 3: open or close the "Older kits" heading of a kit list (the drum window's Kits and
 * the Browser's Drum kits; one switch for both). This player's own, not kept, never in the song. {}
 */
export const ACTION_KITS_OLDER = 'kitsOlder';
/** Settings: a click on a sound in the Browser plays it, or not (this player's own). */
export const ACTION_PREVIEW_TOGGLE = 'previewToggle';
/**
 * Tap tempo: one tap of the Tap button (or its key). The tempo of the last taps shows at once; a
 * pause ends the tapping and sets the song's tempo (one edit; data/tuning.json "tap").
 */
export const ACTION_TAP_TEMPO = 'tapTempo';

// ---- Batch 3: the player's own presets ("My sounds", item 22 L) and Settings (items 22 A, C).

/** "Save as my preset": ask for a name for the instrument's sound. { id: trackId } */
export const ACTION_MINE_ASK = 'mineAsk';
/** The name being typed in that question. { value } */
export const ACTION_MINE_NAME = 'mineName';
/** Save it under the name typed (Enter in the field gives { value }; the Save button uses what is typed). */
export const ACTION_MINE_SAVE = 'mineSave';
/** Start typing a new name for a preset of My sounds. { id } */
export const ACTION_MINE_RENAME_START = 'mineRenameStart';
/** A new name for a preset of My sounds (Enter or leaving the field). { id, value } */
export const ACTION_MINE_RENAME = 'mineRename';
/** Delete a preset of My sounds: the first click asks, the second ("Delete") does it. { id, sure?: '1' } */
export const ACTION_MINE_DELETE = 'mineDelete';
/** Bring back the preset deleted last. */
export const ACTION_MINE_BRING_BACK = 'mineBringBack';
/** Save one preset of My sounds (id), or all of them (id ''), to a file. { id } */
export const ACTION_MINE_EXPORT = 'mineExport';
/** A preset file the player picked (a file picker with data-file). { file } */
export const ACTION_MINE_IMPORT = 'mineImport';
/** Close the note under My sounds. */
export const ACTION_MINE_NOTE_CLOSE = 'mineNoteClose';
/**
 * Settings: one of this player's own defaults picked. { key: 'pcOctave' | 'rollSnap' | 'plSnap' |
 * 'noteLen', value } (value as text; a number)
 */
export const ACTION_SETTING_PICK = 'settingPick';

// ---- Item 92: the piano roll's mouse the FL way (input/surfaces/pianoRoll.js says which gesture sends what).

/**
 * A press on a note (any tool): it becomes the last note touched (its length, velocity, pan and
 * release are what new notes get) and it is heard. The Draw and Paint tools do not pick it. { id }
 */
export const ACTION_ROLL_GRAB = 'rollGrab';
/**
 * Shift + drag on a note: copies of the notes follow the pointer (the originals stay); one undo
 * step. { origin: [{id, start, pitch, length}], dStart (ticks), dPitch, phase: 'start'|'move'|'end'|'cancel', gesture }
 */
export const ACTION_ROLL_COPY = 'rollCopy';
/**
 * Alt + wheel over a note: the lane's value of that note (of the picked notes when it is one of
 * them) a step up or down; Ctrl + Alt a small step. { ids, steps (+ up, - down), fine, gesture }
 */
export const ACTION_ROLL_VALUE_STEP = 'rollValueStep';
/** Shift + Alt + wheel: notes nudged in time by grid steps. { ids, steps (+ later, - earlier), gesture } */
export const ACTION_ROLL_WHEEL_NUDGE = 'rollWheelNudge';
/**
 * The slice line (a right press held still on empty space, then dragged): the line while it is
 * drawn (canvas px), then the cuts. { phase: 'move'|'end'|'cancel', line?: {x0, y0, x1, y1}, cuts?: [{id, tick}], gesture? }
 */
export const ACTION_ROLL_SLICE = 'rollSlice';
/**
 * Item 110: the piano roll's Mute tool: these notes muted or unmuted (song format 16). One drag across
 * notes is one undo step. { ids: string[], mute: boolean, gesture }
 */
export const ACTION_ROLL_MUTE = 'rollMute';
/** Open the note properties box (a double-click on a note). { id } */
export const ACTION_ROLL_PROPS = 'rollProps';
/** The note properties box's Reset: the values the notes had when it opened (one undo step). */
export const ACTION_ROLL_PROPS_RESET = 'rollPropsReset';

// ---- Item 64, phone mode part 2 (appWindows.js, app.js).

/**
 * A tab of the phone bar: that window alone, full screen. { id: 'sequencer'|'pianoroll'|'playlist'|
 * 'mixer'|'instrument'|'browser' }
 */
export const ACTION_PHONE_TAB = 'phoneTab';
/**
 * One of the phone bar's sticky Shift / Ctrl / Alt buttons was tapped: the input layer latches it
 * (input/sticky.js) and reports what is latched now. { shift, ctrl, alt }
 */
export const ACTION_STICKY_MODS = 'stickyMods';

// ---- Item 146: the pad's Drum picker (appDrumPick.js turns these into edits).

/**
 * Open the Drum picker of a kit's pad (the Drum box next to the pad's name), or close it when it
 * is open for the same pad. { track, pad: 'picked' | a pad index } It opens on the kind of sound
 * the pad plays now.
 */
export const ACTION_DRUM_PICK_OPEN = 'drumPickOpen';
/** Show one kind of sound in the open Drum picker (the search is emptied). { kind } a kinds id */
export const ACTION_DRUM_PICK_KIND = 'drumPickKind';
/** The text typed in the Drum picker's search box (a data-live field). { value } */
export const ACTION_DRUM_PICK_FIND = 'drumPickFind';
/**
 * The pad takes this drum type and the picker closes: the same paramChange the old Drum list
 * sent (via 'list', one undo step). { index } the drum type's place in Defs.drums.types
 */
export const ACTION_DRUM_PICK = 'drumPick';
/**
 * The previous or next drum in the Drum picker's order (the pad's kind, the kit's style first; the
 * search's results while one is typed): the arrows beside the Drum box, and Up / Down while the
 * picker is open. One undo step each. { dir: '1'|'-1', track?, pad? } (track and pad from the box;
 * the open picker's pad without them)
 */
export const ACTION_DRUM_PICK_STEP = 'drumPickStep';
