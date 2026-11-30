# song

The song itself as plain data, and the only code that changes it.

- No page or DOM access, no audio, no clock, no chance. It runs on the page and inside the sound thread.
- Every change to the song is one small named edit (`edits.js`), so it can be sent to friends, undone and replayed.

| File | Job |
|---|---|
| `song.js` | The types, the limits that are constants, the makers (`createSong`, `createTrack`, `createPattern`, `createEffect`) and small pure helpers |
| `edits.js` | `applyEdit(song, edit, defs)`: every op, each returning the edit that undoes it. The header lists every op with its fields |
| `validate.js` | `cleanSong` (anything in, a valid song or nothing out), `songRefusal` and `REFUSAL_TEXT` (why a song is not opened), `openEditList` (replays a recorded list of edits), `cleanSession` |
| `store.js` | One player's song: `request(edit)`, undo and redo per player, what waits for the host online |
| `session.js`, `sessionStore.js` | What the room hears right now (play, stop, which pattern loops). Never saved, never undone |
| `defs.js` | Turns the data files into one `Defs` object |
| `hash.js` | The song's fingerprint |

## How a song is put together (format 4, the FL way)

- **Instruments** are `song.tracks` (kind `synth` or `drums`), in the order of `song.trackOrder`. An instrument has its sound, effects, volume, pan, mute, solo and its share of the swing. It owns no patterns.
- **A pattern is one thing for the whole song and holds every instrument.** `song.patterns`, in the order of `song.patternOrder`. A pattern has an id, a name (`''` shows as "Pattern N" by its place in the list), a colour (`-1` = the default), a length in steps, and `parts`: per instrument (by track id) its `notes` and its `rowSteps` (a loop length per row).
  - An instrument that has nothing in a pattern has no part there. The first note makes the part, removing the last one takes it away again.
  - **A pattern may be empty**, can be made empty, and an empty pattern can be put on the playlist.
- **The playlist has free lanes.** A block (`song.placements`) names a pattern and a `lane` (0 up to `limits.maxLanes - 1`, 32 in `data/limits.json`). Any pattern can sit on any lane. A block plays every instrument that has notes in its pattern. Lanes have no data of their own (no name, no mute). A block keeps its start, length, offset into the pattern, its own name and its own colour (`-1` = the pattern's colour).
- Markers, the master volume and the master effects are as before.

## The edits the windows use

| What | Edit |
|---|---|
| New pattern (empty) | `patternAdd { pattern: createPattern(id, name?, lengthSteps?, color?), index? }` |
| Delete a pattern (its blocks go too) | `patternRemove { patternId }` |
| Rename, recolour, resize | `patternSet { patternId, key: 'name' / 'color' / 'lengthSteps', value }` |
| Reorder | `patternMove { patternId, index }` |
| Duplicate | `patternDup { patternId, newId, name?, index? }` (lands right after the one it copies) |
| A note | `noteAdd { patternId, trackId, note }`, `noteRemove { patternId, trackId, noteId }`, `noteSet { patternId, trackId, noteId, changes }` |
| A row's own loop length | `rowSet { patternId, trackId, pitch, steps }` (0 clears it) |
| A block | `placeAdd { placement: { id, patternId, lane, startStep, lengthSteps?, offsetSteps?, name?, color? } }`, `placeRemove { placementId }` |
| Move, stretch, trim, rename, recolour a block, give it another pattern | `placeSet { placementId, changes: { startStep?, lengthSteps?, offsetSteps?, patternId?, name?, color? } }` |
| Move a block to another lane | `placeSet { placementId, changes: { lane } }` |
| Delete an instrument | `trackRemove { trackId }`: its part leaves every pattern; the patterns and the blocks stay. One undo step brings all of it back |

Several edits that belong together go in one `batch` (all or nothing, one undo step).

## Rules worth knowing

- **Overlaps.** The edits never check whether two blocks on one lane overlap: the playlist window keeps them apart (the same rule as before, now per lane). The sound plays every block whatever happens: two blocks of the same pattern that overlap in time both play.
- **Deleting.** Deleting a pattern removes its blocks. Deleting an instrument removes its part from every pattern. Both undo as one step. If a friend deleted the other thing in the meantime (the instrument whose notes were in the deleted pattern, or the pattern the deleted instrument had notes in), the undo still works and simply leaves out what has nowhere to go.
- **Limits** (`data/limits.json`): tracks, patterns, lanes, effects per chain, and notes per instrument inside one pattern (`maxNotesPerPattern`).
- **Old songs.** Songs of format 3 or older are not opened (no converter). `songRefusal(raw)` gives `'old'`, and `REFUSAL_TEXT.old` is the sentence to show: "This song was made with an older play-test and cannot be opened in this one." A recorded list of edits of an older format is refused the same way (`openEditList`).

## Playing (the session)

- Two ways: `'pattern'` loops one pattern alone with every instrument in it; `'song'` plays the playlist.
- The session holds what the room hears: `playing`, `mode`, `patternId` + `patternAt` (the pattern that loops and the song step it is lined up to), the play start and the loop. Ops: `play`, `stop`, `pick { patternId, atStep }`, `seek`, `loopSet`.
- Which pattern a player has picked on screen and which way their Play button starts is that player's own (`uiState.js`: `patternId`, `pattern`, `playMode`). It is never song data.

## Checks

`tools/song-check.html?mute=1` (no view, no sound): every op with undo and redo, refused edits, the edit replay from an empty song (`tools/songcheck/recorded.json`), the store alone and online, `cleanSong`, and one full song that must come through clean + validate with every field unchanged.

## For stage 1b: what the windows still lack

The sequencer, piano roll and playlist windows were built for "a pattern per track" and have only been kept working:

- **Pattern list.** There is no screen for it. Patterns can only be picked by number (the sequencer's arrows, the numbers at the left of the playlist). No buttons yet for: new empty pattern, delete, rename, recolour, reorder, duplicate (the edits exist). A pattern's own name shows on blocks only.
- **Playlist.** It still draws one row per instrument and treats lane N as the row of the N-th instrument (`view/patterns.js` `rowTrackOf`, `appPlaylist.js` `laneOf`). So: only as many lanes as there are instruments can be used, a block on a higher lane is in the song and plays but is not drawn, blocks cannot be dragged to another lane, the row labels are instrument names, and a block's picture shows one instrument's notes only (`blockPart`). The "All tracks" button does nothing now (a block already plays every instrument).
- **Sequencer and piano roll** work on the picked pattern through `patternAt(song, trackId, n)`, which gives one instrument's part as a `PartView`. The length buttons set the one length of the whole pattern.
- **Clips** window, tab and keys are gone (`archive/clip-grid/`).
