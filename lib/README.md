# lib: libraries kept with the game

Every library is a file in this folder at one pinned version. Nothing is loaded from the internet at run time (build rule 2).

| File | What | Version | Licence | From | Date |
|---|---|---|---|---|---|
| peerjs.min.js | PeerJS, connects the players straight to each other for the join code | 1.5.4 | MIT (peerjs.LICENSE.txt) | copied from Backroom Billiards `lib/` (there from https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js) | 2026-11-27 |

PeerJS is the one part of the game that talks to the outside: its free public service (0.peerjs.com) introduces the players to each other, and a public address-finding server helps them connect. After that the PCs talk directly.
