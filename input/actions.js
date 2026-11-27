// Every action a player can ask for, in one place (build rule 8). Devices are turned into these
// names by input/input.js. The rest of the game only ever hears the action, never the key or click.

/** Turn the sound on or off. */
export const ACTION_TOGGLE_MUTE = 'toggleMute';

/** Play the one plain test note (proves sound reaches the speakers). */
export const ACTION_PLAY_TEST_NOTE = 'playTestNote';
