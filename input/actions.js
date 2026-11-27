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
