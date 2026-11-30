# archive/tracks-column

The Tracks column: the list of instruments at the left of the desk, above the sound browser (moved here from `view/trackList.js`, item 56, 2026-11-30). Jon: "get rid of it completely please, the sequencer is that job". Nothing here is loaded by the game. It is kept so it can come back.

**The last commit that had it working: `31ebec1`.** `git show 31ebec1:<path>` gives any file as it was.

## What is in this folder

| File | What it is |
|---|---|
| `trackList.js` | The column itself (was `view/trackList.js`). |
| `trackList.css` | Its rules, taken out of `view/workspace.css`, `view/windows.css` (`.ws-side .track-list`) and `view/session.css` (`.track-friends`). |

## What it did, and where that is now

| The column | Now, in the sequencer (`view/sequencerPane.js`) |
|---|---|
| + Synth, + Drums, + Sampler, the count "3 / 16" | The last line: the same three buttons and the count. |
| A click on a row picks the track | A click on the instrument's line. |
| M (mute), S (solo) | The light (a click mutes), S (Ctrl + click adds to the solos). Shift+M, Shift+S still work on the picked one. |
| Volume fader with its dB value | The volume knob (its value in the hint and while it is dragged). |
| The open-window button, lit while the window is open | A click on the name opens it; the name is lit while the window is open. |
| × (remove, undo brings it back) | The line's menu (right click, or "⋯"): Remove instrument. |
| The colour square and its picker | The line's menu: Colour. |
| Double-click the name to rename | The line's menu: Name. |
| SYN / DRM / SMP | A kit has its fold arrow, a sampler its symbol; the menu's title and the name's hint say the kind. |
| A small level meter | A thin level line along the foot of the name. |
| Dots of friends who have the track picked | The same dots at the right end of the name. |
| A sound dropped on the column made a new instrument | Dropped on the sequencer's last line or empty space. |

Other pieces that went with it, not copied here (see the commit above):

- `input/actions.js`: `trackRenameStart`, `trackColorOpen` (and their handling in `app.js`).
- `uiState.js`: `renaming`, `colorFor`.
- The theme value `side-tracks-max` (`data/themes/default.json`, `view/style.css`): "The most of that column's height the track list takes before it scrolls", 54%.
- The drop zone `'tracks'` (`view/workspace.js` lit the column while a sound was dragged).
