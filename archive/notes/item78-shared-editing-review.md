# Item 78: shared editing review (Fable, high, read only), 2026-12-10, main at ca97f94

Verdict: the song never ends up broken or different between PCs (host order + "an edit that no longer fits is refused"). Weak: what a player meant.

| # | Finding | Evidence | Fix | Size | Format / protocol |
|---|---|---|---|---|---|
| 1 | Undo step of several edits is all-or-nothing; a failed step falls through to an older one | song/edits.js:2381-2385, song/store.js:397-402, edits.js:1249-1251 | keep the parts that still fit; never fall through; say so | S-M | no |
| 2 | Auto pattern length sent as a fixed number from the sender | patternFit.js:157-171, appPatterns.js:96-101 | every PC computes the fit when applying (new "fit pattern" edit); stopgap: host lengthens when a note ends past the end | M (S) | net bump |
| 3 | Undo restores the value I saw, over a friend's newer change (whole-patch snapshots for preset / Random) | song/store.js:386-387, 493-501; edits.js:1409-1413; appSynth.js:326, 340 | mark steps "changed since"; skip with a note or ask (Jon picks) | M | no |
| 4 | Refused / dropped change is silent | net/room.js:633-634, song/store.js:448-451, 530-541 | a short note | S | no |
| 5 | "Is this spot free?" checked only locally (stacked notes, overlapping blocks) | appSeq.js:187-195, appRoll.js:155, appPlaylist.js:274-287, edits.js:1953-1957, 2007-2014 | edit carries "only if free", checked on apply | M | net bump |
| 6 | Only knobs are thinned; other drags send every step (automation points, note drags, LFO shapes) | store.js:158-172, appAuto.js:174, appRoll.js:239-244, appPlaylist.js:384-387, app.js:817 | thin single-thing drags to 25/s, last value always | S-M | no |
| 7 | Guest re-applies all waiting edits around every friend edit | store.js:436-458, 515-521, main.js:396-399 | skip rebase when the friend's edit touches other things | M | no |
| 8 | Any note/block edit redraws sequencer, roll, playlist, automation | app.js:961-966, main.js:284-291 | redraw only when the edit is in my picked pattern | S | no |
| 9 | Picking a pattern in Pattern mode switches music for the room; solo / mute in the song | appPatterns.js:283-288, 202-204; appMixer.js:263-275 | Jon's choice | M | depends |
| 10 | Little awareness of who holds what | appSongs.js:550-568, view/workspace.js:191-203, net/room.js:1108-1115 | "I am holding X" with the pointer; outline in friend's colour; dots in pattern list | M | no |
| 11 | Random / A-B replace the whole patch; LFO edit replaces the whole shape | appSynth.js:326, 340, edits.js:1497 | send only changed knobs | S | no |
| 12 | Preset name is per player | uiState.js:267, app.js:895-900, 942-943 | name in the song | M | format + converter |
| 13 | "Keep one pattern" checked locally | appPatterns.js:347-354 | host adds an empty one | S | no |

First five: safe undo (1); undo does not wipe newer friend work (3); pattern length on every PC (2); thin drags + skip needless re-dos + narrower redraws (6, 7, 8); held-by outline + refused note (10, 4).

Test cases proposed: see the reviewer's list (song-check two-store undo cases; net-check 1 host + 3 friends: concurrent length fit, same-step clicks, same-lane blocks, 4 players dragging message rate, refused-edit note, Pattern-mode picking rule).
