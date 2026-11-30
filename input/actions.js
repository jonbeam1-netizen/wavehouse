// Every action a player can ask for, in one place (build rule 8). Devices are turned into these
// names by input/input.js. The rest of the game only ever hears the action, never the key or click.
// The fields of each action are described in the header of input/input.js.

/** Turn the sound on or off. */
export const ACTION_TOGGLE_MUTE = 'toggleMute';

/** Play the one plain test note (proves sound reaches the speakers). */
export const ACTION_PLAY_TEST_NOTE = 'playTestNote';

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
/** Add a track. { kind: 'synth'|'drums' } */
export const ACTION_TRACK_ADD = 'trackAdd';
/** Select a track. { id } */
export const ACTION_TRACK_SELECT = 'trackSelect';
/** Remove a track (undoable). { id } */
export const ACTION_TRACK_REMOVE = 'trackRemove';
/** Start renaming a track (double-click on its name). { id } */
export const ACTION_TRACK_RENAME_START = 'trackRenameStart';
/** The typed new name. { id, value } */
export const ACTION_TRACK_RENAME = 'trackRename';
/** Open the colour picker of a track. { id } */
export const ACTION_TRACK_COLOR_OPEN = 'trackColorOpen';
/** Pick a track colour. { id, color } */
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
/** Show or hide a pane (browser, playlist, sequencer, piano roll, mixer, clips, instrument). { id } */
export const ACTION_PANE_TOGGLE = 'paneToggle';
/** Select a track and open its instrument window. { id } */
export const ACTION_INSTRUMENT_OPEN = 'instrumentOpen';
/** Dock the instrument window under the panes, or float it over them again. */
export const ACTION_INSTRUMENT_DOCK = 'instrumentDock';
/** A splitter between two panes was dragged. { above, below, aboveSize, belowSize (CSS px), phase, gesture } */
export const ACTION_PANE_RESIZE = 'paneResize';
/** A sound from the browser is being dragged (for drawing). { sound, phase, x, y, over: zone | null } */
export const ACTION_SOUND_DRAG = 'soundDrag';
/** A sound was dropped on a zone (data-drop-zone: 'tracks', 'sequencer'). { sound, zone } */
export const ACTION_SOUND_DROP = 'soundDrop';

// ---- Patterns, sequencer, piano roll, playlist (stages 5 and 6).

/** Pick the current pattern number. { n } (a slot index, as a string) */
export const ACTION_PATTERN_SELECT = 'patternSelect';
/** The next or previous pattern number. { dir: '1'|'-1' } */
export const ACTION_PATTERN_STEP = 'patternStep';
/** Fold a track to one row in the sequencer, or open it into step rows again. { id } */
export const ACTION_SEQ_FOLD = 'seqFold';
/** Hear a drum pad (and pick it in the drum panel). { pad } (an index, as a string) */
export const ACTION_PAD_PLAY = 'padPlay';
/** Paint the pattern number on every track at once in the playlist, or not. */
export const ACTION_PAINT_ALL_TOGGLE = 'paintAllToggle';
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
/** Hear a synth track's step row and pick it. { track, pitch } (strings) */
export const ACTION_SEQ_ROW_PLAY = 'seqRowPlay';
/** Add a step row to a synth track, at the pitch its "add row" line shows. { track } */
export const ACTION_SEQ_ROW_ADD = 'seqRowAdd';
/** Show or hide the lane under the sequencer's grid. */
export const ACTION_SEQ_LANE_TOGGLE = 'seqLaneToggle';
/** Open the piano roll on a track's pattern. { trackId } */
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
/** Paint the current pattern number on a track at a step. { trackId, step } */
export const ACTION_PLACE_PAINT = 'placePaint';
/** Pick a block on the playlist. { id } ('' for none) */
export const ACTION_PLACE_SELECT = 'placeSelect';
/** Move a block. { id, origin: {startStep}, dStep, phase, gesture } */
export const ACTION_PLACE_MOVE = 'placeMove';
/** Lengthen or shorten a block. { id, origin: {lengthSteps}, dLength, phase, gesture } */
export const ACTION_PLACE_RESIZE = 'placeResize';
/** Remove a block. { id } */
export const ACTION_PLACE_REMOVE = 'placeRemove';
/** Set where Song mode starts playing. { step } */
export const ACTION_SONG_SEEK = 'songSeek';
/** Set the loop region. { startStep, endStep, phase } */
export const ACTION_LOOP_SET = 'loopSet';

// ---- Mixer, effects, clips, songs, online play (stages 4, 7, 8, 9).

/** A list item (an effect in the rack) being dragged. { group, id, phase, x, y, over } */
export const ACTION_ITEM_DRAG = 'itemDrag';
/** A list item dropped on a new place. { group, id, index } */
export const ACTION_ITEM_DROP = 'itemDrop';
/** The pointer over a song pane, in musical places (presence). { surface, step, row } */
export const ACTION_POINTER_AT = 'pointerAt';
/** Pick a mixer strip (a track id, or 'master'). { id } */
export const ACTION_STRIP_SELECT = 'stripSelect';
/** Open or close the list of effect types of a rack. { chain } */
export const ACTION_FX_ADD_OPEN = 'fxAddOpen';
/** Add an effect at the end of a chain. { chain, kind } */
export const ACTION_FX_ADD = 'fxAdd';
/** Remove an effect. { chain, id } */
export const ACTION_FX_REMOVE = 'fxRemove';
/** Start a clip on the next bar (or stop it when it plays). { track, n } */
export const ACTION_CLIP_LAUNCH = 'clipLaunch';
/** Start a whole pattern number across every track on the next bar. { n } */
export const ACTION_CLIP_ROW = 'clipRow';
/** Stop a track's clip on the next bar. { track } */
export const ACTION_CLIP_STOP = 'clipStop';
/** Stop every clip on the next bar. */
export const ACTION_CLIP_STOP_ALL = 'clipStopAll';
/** Open a menu or dialog of the top bar ('song', 'open', 'export', 'online'), or close it. { id } */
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
/** Shortcuts for the picked row of the sequencer: move its hits one step (wrapping). */
export const ACTION_SEQ_SHIFT_LEFT = 'seqShiftLeft';
export const ACTION_SEQ_SHIFT_RIGHT = 'seqShiftRight';
