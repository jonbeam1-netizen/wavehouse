# Item 78: network review (Fable, high), 2026-12-10, main at ca97f94

Verdict: host-in-the-middle is right; bandwidth is not the problem (4 players dragging knobs: host about 60-90 KB/s with overhead, estimate). Weak: robustness and wasted work. Ran net-check once: 63/63; a relayed knob edit ~122 B, note edit ~155 B, knob drags capped at 25/s, a 3000-note song 413 KB (32 pieces per friend).

| # | Finding | Evidence | Fix | Size | Protocol |
|---|---|---|---|---|---|
| 1 | Reconnect drops a friend's recent work (link loss seen after 6 s; sent and offline edits discarded on resync) | net/room.js:594, 689-695; song/store.js:593-598, 605-613; data/net.json:7 | keep unconfirmed + offline edits, re-apply after rejoin, count only those that no longer fit | M | no |
| 2 | Host drop ends the room; no goodbye on tab close | net/transport.js:633-643; main.js:143, 395 | (a) goodbye on close (S); (b) first friend re-hosts the same code with its copy, others land back (M, Jon) | S+M | no |
| 3 | Guest takes back / re-applies all waiting edits around every friend edit | song/store.js:436-458, 515-521; main.js:396-400 | apply directly when both are knob edits on different knobs | S-M | no |
| 4 | Automation point drags and group note / block drags are not thinned | appAuto.js:174; store.js:158-171; appRoll.js:236-244; appPlaylist.js:376-387 | thin points like knobs (S); only the newest group step waits (M); "move these by X" edit (L, protocol) | S/M/L | L only |
| 5 | Host's knob thinning flushed by every friend edit | net/room.js:533 | flush only for the same knob or non-knob edits | S | no |
| 6 | Sender gets its whole edit echoed back | net/room.js:431, 622-623 | small ack "yours is number N" | S-M | 12 |
| 7 | Whole-song fingerprint every 3 s even when nothing changed | net/room.js:448-452, 644-651; store.js:576-585; song/hash.js:13-37 | skip when unchanged (S); per-pattern prints (M) | S/M | no |
| 8 | One message per edit, stringified twice per friend and again to count | net/transport.js:234, 313, 468, 668 | count only in checks (S); bundle per frame (M) | S/M | M: yes |
| 9 | Join / rejoin always sends the whole song | net/room.js:460-463; transport.js:264-290 | send only what was missed | M | yes |
| 10 | A sound transfer queues 64 KB per friend ahead of edits | data/net.json:40-43 | lower to about 24 KB | S | no |
| 11 | Free PeerJS broker + shared TURN, no fallback; failed join reported after ~30 s | net/transport.js:381, 575, 628; view/dialogs.js:188-192 | say "join service is down, the room still works" (S); own service = account / cost: ask Jon | S/ask | no |
| 12 | Presence 10/s per player, smooth | room.js:542-545, 1231-1239 | leave | - | - |

First five: re-apply own edits after reconnect; goodbye + takeover; no take-back for unrelated knob edits + host flush rule; thin automation / group drags; one protocol bump for ack + check-only-when-changed.
Testing plan: extend tools/netcheck/rig.js with a 10 s four-player drag scenario printing messages / bytes / take-backs / waiting edits / round trip / longest freeze; extend net/loopback.js with per-link delay and bandwidth and a stall switch; 3 s and 8 s blips, 20 s host cut; timings on the 413 KB song; real proof: tools/net-live.html in 4 tabs, then friends on different home networks.
