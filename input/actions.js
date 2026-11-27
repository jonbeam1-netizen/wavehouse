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
