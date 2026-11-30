# archive/clip-grid

The clip grid: the second "way of working" (loops per track that you start in time with the rest). It was taken out with song format 4, when a pattern became one thing for the whole song (the FL way). Nothing here is loaded by the game. It is kept so the clip grid can come back later.

**The last commit that had it working: `caaa2c5`** (play-test of 2026-11-30, song format 3, net protocol 3). `git show caaa2c5:<path>` gives any file as it was.

## What it was

- A grid with pattern numbers down and tracks across. Each track had its own pattern at a number (`track.slots`, a list of pattern ids). Pressing a cell started that track's clip on the next beat, bar, 2 or 4 bars; pressing it again stopped it.
- It ran on the session's "jam" mode: one launched clip per track (`session.launched[trackId] = { patternId, atStep }`, session op `launch`).

## What is in this folder

| File | What it is |
|---|---|
| `clipsPane.js`, `clips.css` | The Clips window itself (moved here from `view/`). |
| `appMix.js` | The whole old file. Its second half is the clip actions: launch, stop, row launch, the start choice, the cursor. |
| `sequencer.js` | The old sound-thread sequencer: jam mode with a clip per track (launch, wait for a step, late join). |
| `session.js` | The old session: `launched` and the `launch` op. |
| `edits.js` | The old edits: `slotSet`, and `patternAdd` with a slot. |
| `patterns.js` | The old `view/patterns.js`: pattern numbers as slots. |

Other pieces that went with it, not copied here (see the commit above):

- `song/song.js`: `MAX_SLOTS`, `Track.slots`.
- `input/actions.js`: the actions `clipLaunch`, `clipRow`, `clipStop`, `clipStopAll`.
- `uiState.js`: `clips` (start choice and cursor), `CLIP_STARTS`, play mode `'clips'`.
- `data/layouts.json`: the window `clips` (Alt+4) and its place in the Arrange layout; `data/keymap.json`: Alt+4.
- `view/topBar.js`: the Clips tab of the play mode switch; `view/workspace.js`: the pane's wiring.
- The clips colours and sizes of the theme (`--clips-*`). They stayed in `data/themes/default.json` and `view/style.css` until stage 1b and were then taken out of both, because nothing used them. They are written down here, so the window can get the same look back:

| Theme value | Value | What it was for |
|---|---|---|
| `clips-cell-h` | `2rem` | Height of a clip cell. |
| `clips-cell-min-w` | `5.5rem` | Narrowest a track's column of clips gets. |
| `clips-cell-max-w` | `9rem` | Widest a track's column of clips gets. |
| `clips-num-w` | `2.3rem` | Width of the column of pattern numbers. |
| `clips-gap` | `3px` | Air between clip cells. |
| `clips-tint` | `24%` | How much of the track's colour a clip cell has. |
| `clips-tint-hover` | `38%` | The same, under the pointer. |
| `clips-edge-tint` | `48%` | How much of the track's colour a clip cell's edge has. |
| `clips-fill-tint` | `72%` | How much of the track's colour the part of a clip that has played has. |
| `clips-wait-tint` | `62%` | How bright a clip blinks while it waits for its start. |
| `clips-empty-line` | `var(--line-1)` | The dashed edge of an empty cell. |
| `clips-cursor` | `var(--text-1)` | The outline of the cell the arrow keys are on. |
| `clips-play-mark` | `var(--text-1)` | The play mark on a clip that plays. |
| `clips-text` | `var(--text-1)` | The length written on a clip. |

  All 14 were in the group "Clips". `clips.css` in this folder uses them.

## If it comes back

In format 4 a pattern holds every instrument, so a clip would most likely be "one instrument's part of a pattern" (pattern id + track id), and the session would need a launched part per track again next to the one picked pattern. The sequencer's per-track launch code in `sequencer.js` here is the place to start from.
