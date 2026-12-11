# Item 92: FL mouse handling gaps (read-only Opus research, 2026-12-10)

Sources: Image-Line FL Studio online manual, pianoroll.htm, playlist.htm, basics_shortcuts.htm (summarised, not copied).
Already the FL way: click draws, drag moves, edge resize, right-drag delete, Ctrl box select, Alt no snap, middle-drag pan, double-click block opens piano roll, Shift-drag copy of blocks.

Build list, piano roll:
1. Draw tool: click on a note grabs and plays it without picking it (Select tool still picks).
2. Shift+drag on empty space draws a note's length; Ctrl+Shift becomes "add to selection" box. Fix hints.json 493-502 (two wrong hints).
3. Shift+drag picked notes carries a copy (reuse playlist copy-drag).
4. Alt+wheel over a note = velocity (Ctrl+Alt fine); Shift+Alt+wheel nudges; Alt+wheel on empty keeps row height.
5. New notes take the last touched note's velocity (and pan / release), not fixed 0.8 (appRoll.js:33,161).
6. Extras: Ctrl+drag on ruler picks notes in span; Ctrl+click a key picks that pitch; middle-drag on keys = row height; Ctrl / Shift lock move direction.
7. (M) Double-click a note: a note properties box.
8. Optional (M): right-drag slice.
Playlist:
1. A fast right-drag deletes every block on its path (sample along the path like ERASE_STEP).
2. Ctrl+Shift adds to selection; Shift+drag on empty paints a run of blocks.
3. Shift+Alt+wheel nudges blocks; Shift+edge resizes.
4. Optional right-drag slice; track header actions later.
Keep (Jon's earlier decisions): both-end resize (19), wheel over ruler zooms (75), ruler drag = loop range (79), click empty with selection = deselect (66).
Open for Jon: double-click on playlist ruler (marker now vs FL clear selection); Alt+wheel over note = velocity; right-drag slice now or later.

Jon, 2026-12-10: "Anything that FL does, do it." So: double-click on the playlist ruler clears the loop range (FL); Alt+wheel over a note = velocity; right-drag slice now; build every optional FL item listed. Still keep his explicit earlier asks (19 both-end resize, 75 wheel over ruler zooms, 79 ruler drag sets the loop) since they do not remove an FL way of working.
