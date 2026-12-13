# net

Online play (stage 9). The host holds the true order; only small edits travel. Sound is never streamed: each PC plays the song itself. The one thing besides edits that travels is the samples of a sound file a player loaded (stage 4a, below), once, to the friends who take them.

| File | Job |
|---|---|
| `protocol.js` | Every message with its fields, the checker, makers, PROTOCOL, the join code alphabet, the peer id prefix `wavehouse-` |
| `transport.js` | The door over PeerJS (`lib/peerjs.min.js`, loaded on first use): host, join, send, broadcast, close, status. Hello and version check, room full, keepalive, reconnect, long messages in pieces, traffic counts |
| `loopback.js` | A stand-in for PeerJS inside one page (delay, jitter, cut and restore, and a bandwidth per link) for `tools/net-check.html` |
| `room.js` | The room on top of a transport and the two stores: welcome, ordered stream, refused edits, players and colours, presence, note flashes, hash check, knob thinning, players' own sounds |

Numbers live in `data/net.json`. Checks: `tools/net-check.html?mute=1` (loopback, 4 players). Real test over the internet: `tools/net-live.html?mute=1&host=1` in one tab, `?mute=1&join=CODE` in another.

## Versions

Net `PROTOCOL` 20 (item 134, song format 19): the new envelope and LFO params travel as ordinary `paramSet` / `patchLoad` params; new edit op `macroName`, and a synth's `patchLoad` (and its undo), `trackAdd` / `trackRestore` and the song of welcome / song may carry `macroNames`. No new message. A player on protocol 19 or older is refused on hello. The notes below on protocol 15 to 19 still hold.

Net `PROTOCOL` 19 (item 132, song format 18 unchanged): anyone in a room may open a song (New song, the library, a song file); it replaces the room's song for everyone. The host swaps and sends `opened` (the song, a fresh stopped session, the player who opened it, a new song generation `gen`, at the next stream number); a friend asks with `open` (the host answers `openRefused` when the song fails its checks). Every friend `edit` and `sop` carries the `gen` it was made on, and the host drops one of another gen, so an edit of the old song still on its way never lands on the new one. Welcome, catchup and song carry `gen`; a friend's hello info names its gen, and a catchup is only sent on the same gen (else the whole song comes, and the friend's waiting edits of the old song are dropped and counted as lost). Undo, redo, waiting edits and held knob values start over on every PC. The notes below on protocol 15 to 18 still hold.

Net `PROTOCOL` 15 goes with song format 15 (FL's block mute, lane names and colours): `placeSet` / `placeAdd` may carry `muted`, `laneSet` may set `name` and `color`, and the playlist's Insert one, Delete, Clone and Move of a lane travel as one ordinary `batch`; the song carries every block's `muted` and the lanes' names and colours, so a late joiner gets them; nothing else changed. Players compare the protocol and the play-test version on hello; a player on another one is refused with reason `version` and never joins, so mixed versions cannot jam together.

### History

What each older protocol added (kept as history; a player on any older protocol is refused on hello):

- Protocol 14 went with song format 14 (batch 4, item 17 E): `laneSet` (a playlist lane muted or unmuted) travels as an ordinary edit, the song carries `lanes`; nothing else changed, and a player on protocol 13 is refused on hello.
- Protocol 13 went with song format 13 (batch 5b): `curveSet` (a synth's drawn velocity or note curve) travels as an ordinary edit, the song carries `curves`; nothing else changed.
- Protocol 21 went with item 102 and song format 20 (item 96): `welcome` and `catchup` carry `line` (the rooms this room came from by takeover), new message `handback`; a hello asking for the code back (`info.reclaim`) is answered by the room (`transport.onReclaim`), never counted as a player; blocks may carry `startFine`, `lengthFine` and `offsetFine`.
- Protocol 12 went with song format 12 (item 78, stage 2): the sender of an edit gets a small `ack { seq, lid }` instead of its whole edit back in an `ord` (the others still get the `ord`); a friend coming back after a blip says which room it was in and how far it got (`hello` info `room`, `seq`), and the host answers with `catchup` (only the changes it missed, from the last `missedKeepMax` kept, with a fingerprint) or, when that is too old or the fingerprint does not match, the whole song in `welcome` as before; both carry `got`, how many of the friend's edits the host has, so the friend knows exactly which of its waiting edits arrived (none sent twice, none lost); the session carries `by` (who pressed Play; the host fills it in for a friend's Play); new edits `patternFit` and `ifFree` on `noteAdd` / `placeAdd` (worked out on every PC when applied); every instrument carries `preset` (the name of its sound); solo is no longer sent (each player's own).
- Protocol 11 went with song format 11 (the arpeggiator: every track in the song carries `arp`, the op `arpSet` travels as an ordinary edit in `edit` / `ord`, and a drag may be thinned like a knob's; a late joiner gets every arp with the song; live notes, and so the arp notes they make, are never sent; no new message).
- Protocol 10 went with song format 10 (automation: the ops `autoAdd`, `autoRemove`, `autoRestore`, `autoSet`, `autoPointAdd`, `autoPointRemove`, `autoPointSet`, and blocks (`placeAdd`, `placeSet`) that name an automation clip; they travel as ordinary edits in `edit` / `ord`, a point dragged sends every step like a block does (never thinned); the song in welcome / song carries `autos`, so a late joiner gets every clip, point and block; the values automation puts on the knobs are never sent: every PC's sound thread works them out from the song and its own play position, and a knob turned by a friend is an ordinary edit that every PC's sound thread treats the same way; no new message).
- Protocol 9 went with song format 9 (the pan law and more values per note: `songSet` may set `panLaw`, notes in every edit and in the song carry `pan`, `release` and `slide`; no new message; a late joiner gets them with the song).
- Protocol 8 went with song format 8 (mixer routes: every mixer track in the song carries `routes`, the ops `mixRouteSet`, `mixRouteRemove`, `mixRouteOnly`; they travel as ordinary edits, and a route that would close a loop is refused by the host in its order like any edit that does not fit, so two friends closing a loop at once end the same on every PC; a late joiner gets the routes with the song).
- Protocol 7 went with song format 7 (players' own sound files: the song's table `song.sounds`, the ops `soundAdd`, `soundRemove`, `soundSet`, SoundRefs of kind `'file'`, the messages `soundsOk`, `sndHave`, `sndWant`, `sndNone`, `sndPart`, and `sounds` in every player of the players list).
- Protocol 6 went with song format 6 (the sampler: a third instrument kind with its `sound`, kit pads that play a bank sound, the `padSound` op; on top of format 5's mixer the FL way and format 4's patterns that hold every instrument, playlist lanes and the session op `pick`).

## Sounds

Sound is never sent, and that holds for the sampler too. An edit only names a sound (`{ kind: 'builtin', id }`); every PC makes the built-in sounds of `data/sounds.json` itself, the same samples everywhere (`tools/engine-check.html` checks two renders hash the same). Because the play-test version carries a fingerprint of the data files, two PCs in a room always have the same list of built-in sounds.

### Players' own sound files (song format 7, protocol 7, stage 4a)

A sound file a player loads becomes an entry of the song's table (`song.sounds[id]`: name, rate, channels, frames, bytes, SHA-256) through one small `soundAdd` edit, which goes through the host like every edit, so the song is the same on every PC. The samples never travel in an edit. They travel once, in their canonical form only (16-bit samples, `engine/sounds/pcm.js`): a PC never decodes a file that came from another player.

**The setting.** Every player has "take sounds from friends" (`acceptSounds` in the one settings entry, `save.js`: `''` not answered yet, `'yes'`, `'no'`; not answered counts as no). The room is made with it (`createRoom({ sounds, acceptSounds })`) and told when it changes (`room.setAcceptSounds(on)`). A friend tells the host after every welcome and on every change (`soundsOk`); the players list carries it for everyone (`Player.sounds`).

**Who sends what.**

| Message | Who to whom | What it means |
|---|---|---|
| `soundsOk { on }` | friend to host | I take sounds from friends (after every welcome, and when it changes) |
| `sndHave { ids }` | friend to host | I hold the samples of these sounds of the song (a friend who loads a file says so right after its `soundAdd`; `room.soundsChanged()`) |
| `sndWant { ids }` | friend to host | send me these (every sound of the song I lack, when I take sounds and the host shares them) |
| `sndWant { ids }` | host to friend | send me these (the host fetches a sound it lacks from a friend who has it) |
| `sndNone { ids }` | both ways | I cannot send these (I do not have them, the sound is not in my song, or this room does not share sounds) |
| `sndPart { id, at, total, data }` | both ways | one piece: `at` = where it starts (bytes), `total` = the sound's size (must equal the table's `bytes`), `data` = base64 of up to `soundChunkBytes` (11000) bytes of samples |

**The path.** Everything goes through the host, as edits do: the friend who loads a file sends its samples to the host only (when the host asks), the host checks and keeps them, and sends them to every friend who asks for them. A friend asks for every sound of the song's table it lacks after the welcome (a late joiner gets the whole song first, then the sounds), when a `soundAdd` arrives, when it switches the setting on, and when the host starts sharing.

**Edits stay live.** Pieces are handed out by one pump (`soundTickMs`, 20 ms) at most `soundBytesPerSec` (1.5 MB/s, all friends together) and never onto a connection that still holds `soundMaxBacklogBytes` (24 KB since item 78; it was 64 KB) waiting to leave (RTCDataChannel's `bufferedAmount`, `transport.backlog(to)`). Edits are sent at once, between the pieces, so an edit waits at most behind that backlog. Measured in the net check (1 MB/s links, 30 to 50 ms each way): a friend's edit round trip went from about 105 ms to at most about 185 ms while a 1.92 MB sound moved.

**Every sound is checked before it is kept or played.** A piece is taken only for a sound the PC asked for, from the player it asked; for a sound in its song's table; with `total` equal to the table's `bytes` (so within the song's limits: a peer cannot make a PC keep more than `limits.maxSoundsTotalBytes`); in order, without going past `total`. Anything else drops the transfer (`room.soundStatus().problems`: 'unknown', 'size', 'order', 'length'). A complete sound goes to `SoundSide.receive`, which checks its SHA-256 against the table and the id ('hash'). A dropped sound is asked for again after `soundRetryMs`, at most `soundTries` (3) times in a row; a friend who sent a wrong one ('size' or 'hash') is not asked for it again.

**Asking again.** `room.retrySounds()` (the screens' "Fetch it again", stage 4b): the count of tries starts over and every sound this PC lacks is asked for at once. A friend who sent a wrong sound stays skipped.

**Cuts and drops.** A link that breaks drops what was half there: no half sound is ever kept or played. After the next welcome the friend asks again and the sound comes whole from the start (a sender asked again for a sound it is still sending starts it again from the top). A host that drops mid-transfer: every friend drops what was coming; when the host is back they ask again. Versions: a player on protocol 6 or older is refused on hello, as before.

**A friend who does not take sounds** gets every edit (the song is the same everywhere) but never the samples: for them the sound is missing (`soundShelf.js soundStates`: state 'missing', why 'declined' or 'notAnswered') and that sampler or pad is silent. When they switch the setting on in the room, they ask the host and get it. Their own loaded sounds still go to the host and on to the others.

**When the host does not take sounds** (the simplest honest rule, Jon can change it): loaded sounds are not shared in that room at all. The host fetches nothing and passes nothing on; friends see `status().soundsShared === false` and their missing sounds say why ('notShared'). The player who loads a file is told so in a plain sentence (`SOUND_TEXT.notShared`) and can still use it alone on their own PC. When the host switches the setting on, it fetches what it lacks from friends who have it and passes it on.

**Two friends load the same file at once:** it is one sound, by its hash. Both send `soundAdd` with the same id; the host takes the first and refuses the second (an id that is already there), which is taken back on that friend's PC while their own edits that use the sound stay valid. Both say `sndHave`; the host fetches it from one of them.

**A friend who does not have a sound** (yet, or at all) hears silence for that sampler or pad: the sound thread asks for the key (`needSounds`), the engine hands it to `engine.onNeedSound(key)` (answered from this PC's shelf when it has it, `appSounds.js`), and when the samples arrive `engine.addPcmSound(key, pcm)` puts them in the bank and the next note plays them.

Checked in `tools/net-check.html` (group "sounds", `tools/netcheck/soundchecks.js`): a host and three friends with one declining, switching on, a late joiner, a transfer cut half way, a host that drops mid-transfer, two friends loading the same file, a wrong hash, an oversize declaration, a room whose host does not take sounds, and edits staying live during the transfer. Measured there (1 MB/s links, the game's numbers): a 1.92 MB sound loaded by a friend reached the host in about 2.7 s and the other friend who takes sounds in about 5.4 s; loaded by the host, all three friends had it in about 6.1 s.

| Two friends at once | What happens |
|---|---|
| Both give the same sampler a sound (`trackSet` key `sound`) | The one the host got last wins, on every PC. |
| Both give the same kit pad a sound (`padSound`), or one clears it | The one the host got last wins. |
| One loads a sampler preset (`patchLoad` with `sound`) while the other turns a sampler knob | As for every patch: the knob edit lands on top of the patch if it reaches the host later, and is replaced by the patch's value if earlier. |
| Both load the same sound file | One sound (the same hash, the same id). The first `soundAdd` the host gets stays, with its name; the other is refused and taken back. |
| One removes a loaded sound while the other gives a pad that sound | The one the host gets first decides: if the pad edit came first, the removal is refused (the sound is in use); if the removal came first, the pad edit is refused and taken back. |
| One deletes a sampler, another removes its loaded sound, then the first undoes | The sampler comes back without a sound (the sound is no longer in the song). |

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

Undo is per player: it undoes that player's own last step, not a friend's. Since item 78 it never puts back an old value over a friend's newer change: each part of the step (each knob, each note, each block) whose thing a friend changed or removed since is left out, the rest is undone, and a short note says so (`store.lastReport()`, words in `data/words.json` "notes"). A step that has nothing left to undo is used up: the next undo never falls through to an older step without saying so.

**Item 78: what happens when a link goes away**

| Event | What happens |
|---|---|
| A friend's link stalls or drops (a blip) | The friend keeps editing alone. Its waiting edits (sent but not confirmed, and everything made while away; a drag keeps only its newest value) stay waiting. Back in, it gets only the changes it missed (`catchup`, protocol 12; the whole song in `welcome` when it was away for longer than the host keeps, `missedKeepMax` in `data/net.json`), with the count of its own edits the host already has, and every waiting edit the host does not have is put on the song again and sent; only the ones that no longer fit are dropped and counted (`status.dropped`, said in the room line); `status.back` counts the ones that went on again. |
| A change of mine the host refuses, or that no longer fits after a friend's | It is taken back and a short note says so (`room.onLost(n)`; a newer note replaces the one on show). |
| The host's tab closes | The page says goodbye (`pagehide`), so nobody waits for the timeout. |
| The host leaves or is lost | The room goes on on the same code: the friends, in the order of the players list, try to take the code over (the first after `takeoverDelayMs`, the next `takeoverStepMs` later); the PeerJS service gives a code to one PC only, so exactly one gets it (`reason 'tookOver'`) and hosts its copy of the song; the others' tries to get back in land in its room, with their waiting edits, ids and colours kept (matched by name). |
| The old host comes back while a friend holds its code, and no friend is connected to it any more | It lands in that room as a friend (`codeBusy` then a join), with its own edits made while it was alone. If nobody holds the code it hosts it again. After `takeoverTries` turns back and forth it stops (`reason 'codeLost'`) and keeps its song. |
| The host only lost the join-code service and one friend (that friend took the code over), while other friends are still connected to it (Fable review, finding 5; Jon chose option A) | The host keeps its room and the friends still in: their links run on the PeerJS object they came in on (PeerJS keeps a peer's connections when the service turns its id away on reconnect; the transport keeps that object). It says `reason 'codeBusy'` and keeps trying its code (no `codeBusyGiveUpMs` while friends are in). It also says hello to whoever holds the code, from a short-lived PeerJS object, with `info.reclaim` = its room id (`transport.askBack`; no new message type). A host by takeover whose room was that room (the room id it was a friend in) gives the code back: it leaves its side quietly and joins the code with its own edits made meanwhile, as an old host lands; the room's host takes the code the moment that hello connection closes (`transport.retryCode`), and the friend's tries land in its room (a few more tries than an old host's, before it would host the code again). Anyone else on the code refuses such a hello at once (it is never counted as a player, so it cannot fill the room). Item 102 (protocol 21), a third friend who had landed in the friend's room: the giver first tells its friends (`handback`, a moment before it goes), and they wait much longer than usual before trying to take the code over (the whole players list's wait, once more), while their tries to get back in land in the room's host's once it holds the code. Should one take the code anyway (it never heard the handback), its welcome had named the rooms its room came from (`line`), so it gives the code back to that host too. The giver brings every edit of its room since the takeover (the stream it keeps for friends coming back, every player's), and keeps them until it reaches that host's room, in case it lands in another friend's room first. Checked on the loopback only (net check item 102, two cases; both fail without the change). |
| The join-code service is down | A running room keeps working (players are linked directly); the room line adds that new players cannot join right now. |

**Item 78, stage 2: shared editing that cannot go wrong**

| What | How |
|---|---|
| A pattern made longer or shorter to fit its notes | The edit `patternFit` says only "fit this pattern"; every PC works the length out when it applies it, so a friend's note that came in first is never cut off. Undo is a `patternFit` with a floor (the old length), so it never cuts a friend's note either. |
| Two players put a note (or a block) on the same spot at once | The step grid, the piano roll and the playlist send their adds with `ifFree`; the add is refused when the spot is taken by then, so notes and blocks never stack. |
| Pattern mode | Only the player who pressed Play (`session.by`) changes which pattern plays; the others browse patterns freely. |
| Solo | Each player's own (not in the song, never sent, never undone); mute stays for everyone. |
| The name of an instrument's sound | In the song (`track.preset`), the same for everyone. |

Not proven: all of this runs on the in-page loopback (`net/loopback.js`, now with per-link delay, bandwidth, stalls and service loss). Real separate networks, NATs and the real PeerJS service's timing when a code is let go have not been tried with item 78.

Checked in `tools/net-check.html` (1 host and 3 friends in one page) and in `tools/song-check.html` group 8c.
