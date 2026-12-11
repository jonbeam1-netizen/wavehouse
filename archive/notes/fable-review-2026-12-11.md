# Fable code review (read-only, high effort), 2026-12-11: everything since 0.006 (57d7789..main)

No security hole, no converter gap found. Findings, most severe first:
1. Bug: undo of a long note drag leaves a playlist block the wrong length (store.js:649 folds drag steps into the first step's undo; edits.js:2073-2090 fit undo only names blocks of its own step). Fix: don't fold batches that hold a patternFit (or keep undo exact).
2. Risk: thinned drags (store.js:234 counts patternFit as thin; net/room.js knob(), store.js:861 dropMerged) can give friends different block lengths until the 3 s fingerprint resend. Fix: don't thin batches with a patternFit.
3. Bug, narrow: first note in a song with zero patterns: undo [noteRemove, patternRemove P, patternFit P] fails (edits.js:2669, patternFit.js:50). Fix: drop fit undo for a pattern the same batch added.
4. Risk: batch() rollback undoes in plain reverse order; should match the returned undo order (fits last).
5. Risk: an old host on codeBusy resets and joins as friend while friends are still connected (net/room.js:981, :1080). ASK JON what should happen.
6. Rule 10: myPresets.js uses a second localStorage entry wavehouse.mine.v1 (deliberate: size). ASK JON to OK or change rule 10.
7. Nit, rule 6: hardcoded tuning numbers in pianoRoll.js:100-106, playlist.js:111-113, appPlaylist.js:414, shapeTools.js SHAPE_MAX_POINTS.
8. Nit: stem file names can collide ("Bass", "Bass", "Bass (2)") appSongs.js:393.
9. Nits: convert.js header lacks 11->12 line; FORMAT_PLAYTEST labels 11-14 as 0.006; Shift-drag copy released in place leaves an empty undo step (appRoll.js rollCopy); lane delete near 4096 blocks can exceed MAX_BATCH with a vague message.
Known, by design: item 73 changes how a 0.006 song with same-pattern overlapping blocks sounds.
