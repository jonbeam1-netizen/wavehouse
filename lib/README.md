# lib: libraries kept with the game

Every library is a file in this folder at one pinned version. Nothing is loaded from the internet at run time (build rule 2).

| File | What | Version | Licence | From | Date |
|---|---|---|---|---|---|
| peerjs.min.js | PeerJS, connects the players straight to each other for the join code | 1.5.4 | MIT (peerjs.LICENSE.txt) | copied from Backroom Billiards `lib/` (there from https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js) | 2026-11-27 |

PeerJS is the one part of the game that talks to the outside: its free public service (0.peerjs.com) introduces the players to each other, and a public address-finding server helps them connect. After that the PCs talk directly.

## Sound samples kept with the game

| Folder | What | Licence | From | Date |
|---|---|---|---|---|
| archive/item123-acoustic-kit/samples/big-rusty-drums/ (was data/samples/big-rusty-drums/) | ARCHIVED in item 145, not loaded by the game any more. The Acoustic kit (item 123): 51 short mono FLAC hits made from Big Rusty Drums by Karoryfer Samples (close and overhead mics blended, a few velocity layers per drum) | CC0 1.0 (LICENSE.txt there; credited anyway in CREDITS.txt) | https://github.com/sfzinstruments/karoryfer.big-rusty-drums, converted by tools/kitsamples/convert.py (now archive/item123-acoustic-kit/kitsamples/) | 2026-12-12 |

Since item 145 (2026-12-13) the game has no recorded samples: the Acoustic kit was taken out (moved to the archive with its licence and credits, never deleted), and old songs that used it play each pad's own drum instead (song/convert.js, 20 -> 21).
