# net

Online play (stage 9). The host holds the true order; only small edits travel, never sound.

| File | Job |
|---|---|
| `protocol.js` | Every message with its fields, the checker, makers, PROTOCOL, the join code alphabet, the peer id prefix `wavehouse-` |
| `transport.js` | The door over PeerJS (`lib/peerjs.min.js`, loaded on first use): host, join, send, broadcast, close, status. Hello and version check, room full, keepalive, reconnect, long messages in pieces, traffic counts |
| `loopback.js` | A stand-in for PeerJS inside one page (delay, jitter, cut and restore) for `tools/net-check.html` |
| `room.js` | The room on top of a transport and the two stores: welcome, ordered stream, refused edits, players and colours, presence, note flashes, hash check, knob thinning |

Numbers live in `data/net.json`. Checks: `tools/net-check.html?mute=1` (loopback, 4 players). Real test over the internet: `tools/net-live.html?mute=1&host=1` in one tab, `?mute=1&join=CODE` in another.

## Versions

Net `PROTOCOL` 5 goes with song format 5 (the mixer the FL way: numbered mixer tracks with effect slots, the master folded in, every instrument naming its mixer track; on top of format 4's patterns that hold every instrument, playlist lanes and the session op `pick`). Players compare the protocol and the play-test version on hello; a player on another one is refused with reason `version` and never joins, so mixed versions cannot jam together.

## Who decides, and what happens when friends collide

The host holds the true copy of the song and the true order. Every edit goes to the host; the host applies it, gives it the next number and sends it to everyone, the sender too. A friend shows its own edit at once and puts it in its place when it comes back in the host's order. An edit that no longer fits the song on the host is sent back to its sender only as `refused` and is taken back there. That is all there is; the cases below follow from it.

| Two friends at once | What happens |
|---|---|
| Both write notes into the same pattern, on different instruments | Both stay. Each instrument has its own part of the pattern; they do not touch each other. |
| Both add notes to the same instrument in the same pattern | Both notes stay (each note has its own id). |
| Both change the same note (or the same pattern's name, colour or length, or the same block) | The one the host got last wins, on every PC. |
| One deletes a note the other is changing | The note is gone; the change is refused and taken back. |
| One deletes a pattern while another is writing notes into it, or placing or moving its blocks | The pattern and its blocks are gone for everyone. The other's edits that reach the host after the delete are refused and taken back on their PC (their notes disappear; nothing is left half there). Notes that reached the host before the delete are inside the deleted pattern: if the one who deleted it presses undo, the pattern comes back with them and with its blocks. |
| One deletes an instrument while another is editing it (notes, knobs, effects) | The instrument and its part of every pattern are gone for everyone; the patterns and the blocks stay. Later edits to it are refused and taken back. Undo by the one who deleted it brings the instrument back with its notes in every pattern. |
| One deletes a pattern and another deletes an instrument that had notes in it, and both undo | Undo the pattern first, then the instrument: everything is back. The other way round, the instrument comes back without its notes in that pattern (the pattern was not there to put them in), and the pattern then comes back without them. Every PC ends with the same song; those notes are lost. |
| Both reorder or duplicate patterns | The host's order decides. A copy lands right after its source as the list is on the host at that moment; undoing a move puts the pattern back at its old place number. |
| Both put a block on the same place of a lane | Both blocks are there, on top of each other, and both play. A screen on one PC cannot see the other coming; the playlist window keeps blocks apart only for the player's own moves. |
| Both put an effect into the same empty mixer slot at once | The one the host gets first goes in. The other one's `mixFxPut` finds the slot full and is refused: on that friend's PC their effect disappears again and the first one shows. Nothing is swapped or pushed down; they can put theirs in another slot. |
| Both move effects so they land in the same slot | A move to a full slot is a swap, so both moves go through in the host's order and every PC ends with the same slots. |
| One moves (or swaps) a slot while the other turns a knob on the effect in it | The knob keeps working. Knob and switch edits (`mixFxSet`, `mixFxParam`) name the effect by its id, not by its slot, and ids are unique in the whole mixer, so the turn lands on the same effect wherever it now sits (even on another mixer track). |
| One removes an effect while the other turns a knob on it | The effect is gone; the knob edits that reach the host after the removal are refused and taken back. Undo by the one who removed it brings it back into its slot (if that slot is still empty; if someone filled it meanwhile, the undo is skipped). |
| One removes slot 3 while the other has just moved another effect into slot 3 | The screens send `mixFxRemove` and `mixFxMove` with the effect's id (`fxId`), so the removal is refused rather than taking out the effect that arrived there. |
| One changes an effect's type while the other turns one of its knobs | The type change makes a fresh effect with the same id. A knob of the old type that the new one does not have is refused; a knob both types have (for example `mix`) lands on the new one. |
| Both turn the same mixer fader, pan or slot knob | The one the host got last wins, on every PC (as for every knob). |
| Play, stop, and which pattern loops (`pick`) | For the whole room, in the host's order. Which pattern each player has picked on their own screen is their own and is not sent as song data. |

Undo is per player: it undoes that player's own last step, not a friend's.

If the host drops, every friend keeps the song as it stood and can go on alone or host it again under a new code (as before).

Checked in `tools/net-check.html` (1 host and 3 friends in one page) and in `tools/song-check.html` group 8c.
