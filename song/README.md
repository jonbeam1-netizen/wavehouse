# song

The song itself as plain data, and the only code that changes it.

- No page or DOM access, no audio, no clock, no chance. It runs on the page and inside the sound thread.
- Every change to the song is one small named edit (`edits.js`), so it can be sent to friends, undone and replayed.

| File | Job |
|---|---|
| `song.js` | The types, the limits that are constants, the makers (`createSong`, `createTrack`, `createPattern`, `createEffect`) and small pure helpers |
| `edits.js` | `applyEdit(song, edit, defs)`: every op, each returning the edit that undoes it. The header lists every op with its fields |
| `validate.js` | `cleanSong` (anything of today's format in, a valid song or nothing out), `openAnySong` (the open paths' door: converts an older song first), `songRefusal` and `REFUSAL_TEXT` (why a song is not opened), `openEditList` (replays a recorded list of edits), `cleanSession` |
| `convert.js` | `convertSong`: songs of older formats (play-tests 0.001 to 0.005 and the builds after it, formats 1 to 14) brought up to today's, one step per format; `convertedName`, `convertedNote`, `CONVERT_TEXT` |
| `auto.js` | Automation (format 10): the clip's line (`sortedPoints`, `lineAt`), where automation puts a control at a song step (`autoLines`, `autoValueAt`), a control's travel (`autoTravel`, `autoNorm`, `autoReal`), `cleanTarget`, `autoKey`, and `shownSong` (the song the screens draw while automation moves knobs) |
| `routes.js` | Mixer routes (format 8), read helpers only: `canRoute`, `routeRefusal` + `ROUTE_TEXT`, `routeOf`, `mixerRoutes`, `routeFeeders`, `routeReaches`, `reachesMaster`, `mixerOrder`, `soloPaths`, `routeOpen`, `soloLetsIn` |
| `store.js` | One player's song: `request(edit)`, undo and redo per player, what waits for the host online |
| `session.js`, `sessionStore.js` | What the room hears right now (play, stop, which pattern loops). Never saved, never undone |
| `defs.js` | Turns the data files into one `Defs` object |
| `hash.js` | The song's fingerprint |

## How a song is put together (format 15, the FL way)

- **Instruments** are `song.tracks` (kind `synth`, `drums` or `sampler`), in the order of `song.trackOrder`. An instrument has its sound, its own effects, volume, pan, mute, solo, its share of the swing, and `mixer`: the number of the mixer track it plays into (0 = the master). It owns no patterns.
- **A pattern is one thing for the whole song and holds every instrument.** `song.patterns`, in the order of `song.patternOrder`. A pattern has an id, a name (`''` shows as "Pattern N" by its place in the list), a colour (`-1` = the default), a length in steps, and `parts`: per instrument (by track id) its `notes` and its `rowSteps` (a loop length per row).
  - An instrument that has nothing in a pattern has no part there. The first note makes the part, removing the last one takes it away again.
  - **A pattern may be empty**, can be made empty, and an empty pattern can be put on the playlist.
- **The playlist has free lanes.** A block (`song.placements`) names a pattern and a `lane` (0 up to `limits.maxLanes - 1`, 32 in `data/limits.json`). Any pattern can sit on any lane. A block plays every instrument that has notes in its pattern. A lane's own data is in `song.lanes` (format 14, 15): its mute, its name and its colour, and only for lanes that have one of them (see "Format 14" and "Format 15" below). A block keeps its start, length, offset into the pattern, its own name, its own colour (`-1` = the pattern's colour) and its own mute (`muted`, format 15).
- Markers are as before. The master volume and the master effects moved into the mixer (below).

## The sampler and sounds (format 6)

- **A sampler** (`kind: 'sampler'`) plays one sound across the keys, shaped by its params (`data/samplerParams.json`, in `track.params` like every kind). It plays keys like a synth (pitch 0..127; `playsKeys(kind)` in `song.js` is true for both), has no mods and no LFO shapes of its own (its LFO and mod envelope are params).
- **Its sound** is `track.sound`: a SoundRef `{ kind: 'builtin', id }` naming a sound of `data/sounds.json`, or `null` (no sound: silence). A new sampler starts on `data/samplerParams.json` `defaultSound`. Every other kind has `sound: null`.
- **Kit pads that play a sound:** `track.padSounds` on a drum kit, `{ padId: SoundRef }`. A pad in it plays that sound of the bank as a one-shot instead of its drum voice; a pad not in it plays exactly as before. Every other kind has `padSounds: {}`.
- **A sound is only named in the song, never stored in it.** Every PC makes the built-in sounds itself. `soundKey(ref)` gives the key the engine's sound bank knows it by (`"builtin:kick"`), `soundLabel(defs, ref)` its name.
- A sound this play-test does not know is refused by the edits and dropped by `cleanSong` (the sampler then has no sound, the pad plays its drum). Since format 7 a SoundRef may also be kind `'file'`: a player's own sound file ("Players' own sounds", below).

| What | Edit |
|---|---|
| A new sampler | `trackAdd { track: createTrack(defs, 'sampler', id, name, color) }` |
| Give a sampler another sound (or none) | `trackSet { trackId, key: 'sound', value: { kind: 'builtin', id } \| null }` |
| One of its knobs | `paramSet { trackId, param, value }` (with a gesture: one undo step per drag, as for the synth) |
| A sampler preset (params and its sound) | `patchLoad { trackId, params, sound? }` (sound left out = the sampler keeps its sound) |
| A kit pad plays a bank sound / its drum again | `padSound { trackId, pad, sound: SoundRef \| null }` |
| A kit with its own pad sounds | `patchLoad { trackId, params, padNames?, padSounds? }` (left out = none) |
| A synth's macro name (format 19, item 134) | `macroName { trackId, macro, name }` ('' = its own name); a synth patch may carry `macroNames` in `patchLoad` (left out = none) |
| A block on a part of a step (format 20, item 96) | `placeAdd` / `placeSet` with `startFine`, `lengthFine`, `offsetFine` (whole ticks 0..23 past the whole steps; 0 = left out). Read a block's place with `placeStart`, `placeEnd`, `placeLength`, `placeOffset` (or the `...Ticks` ones) and write it with `placeFields` (song.js), never from `startStep` alone |

## Players' own sounds (format 7)

Players load their own sound files into the sampler and onto kit pads. The song only lists them and names them; the samples are never in the song.

- **The table:** `song.sounds[id] = { name, rate, channels, frames, bytes, hash }` (`SoundEntry` in `song.js`). It is always there (`{}` in a new song). `hash` is the SHA-256 (64 hex digits) of the sound's canonical samples (`engine/sounds/pcm.js`: 16-bit, 1 or 2 channels, its own rate from 8000 to 48000); `id` is its first 32 digits (`SOUND_ID_LENGTH`), so the same file loaded twice, or by two friends at once, is one sound. `bytes` = frames x channels x 2.
- **A SoundRef** may now be `{ kind: 'file', id }` (`SOUND_KINDS` = builtin, file) wherever a built-in one may be: a sampler's `sound`, a kit pad's entry in `padSounds`, `patchLoad`. It must name an entry of the table; anything else is refused. `soundKey` gives `"file:<id>"`, the engine's key. `soundLabel(defs, ref, song)` gives a loaded sound's name (pass the song).
- **Strict:** nothing in an entry is clamped (it describes samples that exist). One sound at most `limits.maxSoundSeconds` (10) and `limits.maxSoundBytes` (2 000 000); a song at most `limits.maxSounds` (32) sounds and `limits.maxSoundsTotalBytes` (32 000 000) in all (`data/limits.json`).
- **Removing a sound that is in use is refused.** `soundUsers(song, id)` lists every sampler and kit pad that plays it, so the screens can say who. Once nothing plays it, `soundRemove` takes it out; its undo puts it back.
- **Undoing a track removal** after a friend took the track's loaded sound out of the song brings the track back without it (the sampler has no sound, the pad plays its drum), the same way a part of a pattern that is gone is left out.
- `cleanSong` puts the table in first (entry by entry, within the song's limits), then the tracks; a bad entry is left out and so are the refs to it.

| What | Edit |
|---|---|
| A loaded sound into the song | `soundAdd { id, sound: { name, rate, channels, frames, bytes, hash } }` (soundShelf.js `shelveSound` makes it) |
| Take it out (only when nothing plays it) | `soundRemove { id }` |
| Rename it | `soundSet { id, key: 'name', value }` |
| A sampler plays it | `trackSet { trackId, key: 'sound', value: { kind: 'file', id } }` |
| A kit pad plays it | `padSound { trackId, pad, sound: { kind: 'file', id } }` |

Where the samples live (`soundShelf.js`, IndexedDB), how song files carry them (`songFiles.js`) and how they travel to friends (`net/README.md`, "Sounds"): see those files. Songs of format 6 or older are converted when they are opened ("Old songs", below).

## The mixer (format 5)

- `song.mixer` is a list: `mixer[0]` is the master, `mixer[1]` to `mixer[16]` the numbered mixer tracks (`limits.mixerTracks` in `data/limits.json`). They are always all there, also in an empty song.
- A mixer track: `name` (`''` shows as "Master" or its number, `mixerLabel`), `color` (`-1` = the default), `volume` (0..1.5, 1 at the start), `pan`, `mute`, `solo` (the master is never soloed) and `slots`.
- `slots` always has `limits.mixerSlots` (10) places. A place is `null` (empty) or one effect `{ id, type, on, mix, params, link }`. Slots keep their place: an effect can go straight into the 8th slot and gaps stay gaps. In the edits a slot is counted from 0 (slot 0 is the one the screens call "1").
- An effect id is used once in the whole mixer, so `mixFxSet` and `mixFxParam` find the effect by its id wherever it sits (a friend may have moved it).
- **The signal path:** the instrument's voices, its own effects, its volume and pan (and its mute and solo), then into its mixer track: the sum of every instrument routed there runs through slots 1 to 10 in order, then the mixer track's fader, pan, mute and solo, into the master sum. Then the master's slots, the master fader and pan, the safety limiter (on unless switched off, its ceiling settable: item 62), out. An instrument on mixer 0 goes straight into the master sum.
- **`mix`** (0..1) is how much of a slot's effect is heard. 1 = all of it. 0 = exactly the same as the effect switched off (and it costs nothing). It is on top of the effect's own Mix knob, which stays one of its params.
- **Mute and solo.** An instrument is heard when its own mute and solo allow it AND its mixer track's mute and solo allow it. Instrument solo works among the instruments as before. Mixer solo works among the numbered mixer tracks: while one of them is soloed, the other mixer tracks are silent, and so are the instruments that play straight into the master (they are on no soloed mixer track). Muting the master silences everything. (`mixerAudible`, `anyMixerSolo` in `song.js`.) Since format 8 a mixer solo follows the routes: see "Mixer routes" below; with every track routed only into the master it is exactly this.
- **Following another sound (`link`).** On an instrument's own effect, a pump or compressor follows a track id, as before. In a mixer slot it follows another numbered mixer track by its number written as text (`'3'`); `''` = a pump pumps with the beat, a compressor listens to its own sound. It cannot follow its own mixer track or the master. It hears that mixer track after its slots and before its fader, mute and solo, one small block (32 samples) late, the same rule as for tracks. A move that would make an effect follow its own new mixer track is refused.

| What | Edit |
|---|---|
| Play an instrument into mixer track 3 (0 = the master) | `trackSet { trackId, key: 'mixer', value: 3 }` |
| A mixer track's (or the master's) name, colour, fader, pan, mute, solo | `mixSet { mixer, key, value }` |
| The master's safety limiter on or off, its ceiling in dB (item 62; left out of the song at their defaults) | `mixSet { mixer: 0, key: 'limiter' or 'ceiling', value }` |
| An effect into an empty slot | `mixFxPut { mixer, slot, effect: createSlotEffect(defs, type, id) }` |
| Take an effect out | `mixFxRemove { mixer, slot, fxId }` |
| Move an effect (to an empty slot), swap two (to a full one), or move it to another mixer track | `mixFxMove { mixer, from, to, toMixer?, fxId }` |
| Switch on / off, its mix, what it follows, another effect type | `mixFxSet { fxId, key: 'on' / 'mix' / 'link' / 'type', value }` |
| One of its knobs | `mixFxParam { fxId, param, value }` (with a gesture, one undo step per drag, like `fxSet`) |

## Mixer routes (format 8)

FL's "Route to this track". Every numbered mixer track has `routes`: a list of `{ to, amount }`, kept in the order of `to`. `to` is the mixer track the sound goes INTO (0 = the master, or another numbered track, never itself); `amount` (0..1) is how much of it goes there.

- **At the start** a numbered track has one route, into the master at 1: `[{ to: 0, amount: 1 }]`. The master's list is always `[]` (it goes to the speakers).
- **As many as you like:** a track may go into the master and into any number of other tracks at once, at most one route per pair (16 routes on the real mixer: the master and the 15 other numbered tracks).
- **No route at all is allowed:** the track is then silent (its sound reaches nothing). `reachesMaster(song, n)` says whether a track's sound gets to the master by any way.
- **No loops.** A route from A into B is refused when B already sends its sound (directly or through other tracks) into A. The edit is refused when it is APPLIED, so two friends who each make a route that is fine alone but closes a loop together end with the same song on every PC: the host takes the first one in its order and refuses the second. The screens ask first: `canRoute(song, a, b)`, or `routeRefusal(song, a, b)` for the reason (`'loop'`, `'self'`, `'master'`, `'missing'`; `ROUTE_TEXT[reason]` is the sentence to show).
- **The signal path with routes:** a mixer track's sum runs through its slots, its fader, pan and mute, then goes into each place it is routed to, times that route's amount. "Into the master" is one of those routes. The sound engine mixes the tracks in an order where every track comes after the tracks routed into it (`mixerOrder`).
- **Mute:** a muted mixer track sends nothing anywhere.
- **Solo with routes** (`soloPaths`, `routeOpen`, `soloLetsIn`): when any numbered mixer track is soloed, what is heard is exactly the sound that passes through a soloed track. A route from X into Y is open when X is soloed or is fed (directly or through others) by a soloed track, or when Y is soloed or feeds (directly or through others) a soloed track; the master is never soloed and feeds nothing. An instrument playing into mixer track T is heard when T is soloed or feeds a soloed track; one playing straight into the master is silent while any mixer track is soloed. So soloing a track others are routed into lets you hear what goes into it; soloing a track that is routed through another keeps that path open; the fed track's other ways in and out stay shut. With only routes into the master this is exactly the solo of format 5 to 7.

| What | Edit |
|---|---|
| "Route to this track": send mixer track 2 into 3 as well (or change the amount of that route) | `mixRouteSet { mixer: 2, to: 3, amount? }` (amount left out: the route's own when it is there, else 1) |
| Turn a route's "how much" knob | `mixRouteSet { mixer, to, amount }` with a gesture (one undo step per drag; thinned on the network like a knob) |
| Take a route out (also the last one: the track goes silent) | `mixRouteRemove { mixer, to }` |
| "Route to this track only" | `mixRouteOnly { mixer, to, amount? }`: every route of the track is replaced by this one |
| Back to the start: into the master only | `mixRouteOnly { mixer, to: 0, amount: 1 }` |

## The pan law and more values per note (format 9, item 58)

**The pan law.** `song.panLaw` says how every pan of the song turns a sound: `'old'` or `'even'` (`PAN_LAWS` in `song.js`). The maths is written once, `panGainLeft(pan, even)` / `panGainRight(pan, even)` in `song.js`, used by the sound engine.

- **Old** (formats 1 to 8): the side the pan turns away from is turned down in a straight line, the other stays at 1. A sound in the middle is 3 dB louder than the same sound turned fully to a side.
- **Even loudness**: the usual equal-power (sine / cosine) law, lifted by 3 dB so a sound in the middle stays exactly as it was (1 and 1). Turned fully to one side, it comes out of that side 3 dB louder (x1.414) and not at all from the other: left² + right² stays the same wherever it is turned.
- In the middle both laws give exactly 1 and 1, so a song whose pans are all in the middle sounds the same under both.
- **Where it counts:** an instrument's pan, a mixer track's pan, the master's pan, a drum pad's pan, the sampler's pan (its envelope and LFO pan), and a note's own pan. Not inside the synth (oscillator and sub pans are part of the sound's design and keep their own balance) and not the Utility effect's pan.
- A new song is `'even'`; a converted song is `'old'`, so it sounds as it did. A format 9 song without the field is given `'even'` by `cleanSong`.

**More values per note.** Every note has, besides vel, chance and repeat:

| Field | Range | Default | Meaning |
|---|---|---|---|
| `pan` | -1..1 | 0 | the note's own pan, on top of its instrument's (by the song's pan law) |
| `release` | 0.25..4 | 1 | how long it rings on after it ends: every envelope's release time of that note times this. A drum hit has no release (nothing changes) |
| `slide` | 0..1000 ms | 0 | the note starts at the pitch of the note this instrument started before it and glides to its own pitch in that time, whatever the synth's Glide knob and "Glide when" say. 0 = no slide (the Glide knob works as before). On a sampler only while it plays keys. A drum hit does not slide. The very first note after a new song or a new instrument has nothing to slide from |

Chance (from format 2) stays as it was: rolled each time the note comes round, from the note's id and the song position (`chanceRoll` in `engine/seq/sequencer.js`), so every friend's PC, a second listen and a WAV export all play the same choice. The piano roll's lane now shows it too.

Ranges and defaults: `RANGES.notePan`, `RANGES.release`, `RANGES.slide`, `DEFAULTS.notePan`, `DEFAULTS.noteRelease`, `DEFAULTS.noteSlide`, `DEFAULTS.panLaw`, `DEFAULTS.oldPanLaw`. `noteValues(note)` gives a note's chance, repeat, pan, release and slide with the defaults filled in (paste, chop). A recorded note (item 57) gets the defaults.

| What | Edit |
|---|---|
| The song's pan law | `songSet { key: 'panLaw', value: 'old' \| 'even' }` (undo gives the old one back) |
| A note's pan, release or slide | `noteSet { patternId, trackId, noteId, changes: { pan?, release?, slide? } }` (clamped; one drag in the lane is one undo step) |
| A new note with them | `noteAdd { ..., note: { ..., pan?, release?, slide? } }` (left out = the defaults) |

## Automation (format 10, item 58)

A knob or fader that moves by itself while the song plays, the FL way: an **automation clip** is a line drawn over a length of time; its **blocks** sit on the playlist like a pattern's.

- **The clip:** `song.autos[id] = { id, name, color, lengthSteps, target, points }` (`AutoClip` in `auto.js`). `name` is made from what it moves when it is made ("Glass Pad · Filter 1 Cutoff"); `color` -1 = the automation colour of the theme; `lengthSteps` 1..1024. A clip id is never a pattern id (the edits refuse that both ways).
- **What it moves** (`target { kind, id, sub, param }`): `'param'` a synth, sampler or drum knob that is a number (`id` the track); `'track'` an instrument's own `volume` or `pan`; `'fx'` a number knob of an instrument's own effect (`id` the track, `sub` the effect); `'mix'` a mixer strip's `volume` or `pan` (`id` its number as text, `'0'` the master); `'slot'` a number knob of an effect in a mixer slot (`id` the effect, wherever it sits). Choices and switches are never automated; nor is the tempo (it moves the clock itself) or a route's amount (not yet). Only the target's shape is checked: what it names may be missing (a removed instrument), and the clip is then kept and moves nothing (undo of the removal brings the link back, the ids are the same).
- **The points:** `points[id] = { id, tick, value, tension }`. `tick` 0 .. MAX_PATTERN_STEPS x 24 (the screens keep it inside the clip's length; a point past the end of a clip made shorter is kept, not heard). `value` 0..1 is where along the control's travel the point is: through the param's own curve (Hz and ms on a log scale) and the mixer's fader law for volumes, so a straight line sweeps evenly by ear, and a clip needs no range of its own. `tension` -1..1 bends the stretch from this point to the next (the LFO's `shapeCurve`; 0 straight). Before the first point the line is flat at its value, after the last at its value. Two points on one tick make a jump.
- **The blocks** are ordinary placements whose `patternId` names the clip (`blockClip`, `isAutoClip`, `clipLengthSteps` in `song.js`). They loop the clip at its length, may start part way into it (`offsetSteps`), and may be placed many times. `placeSet patternId` may point a clip's block at another clip, never at a pattern (and a pattern's block never at a clip).
- **While the song plays in Song mode (and in a WAV export)**, at each song step a control with clips (`autoValueAt`): a block of one of its clips lies under the step: the line's value there (two over each other: the one that started last wins, then the higher lane, then the id; a clip without points lets what is under it through); between blocks and after the last one: the value the last block that ended before the step ended on (it holds, as FL Studio does); before the first block: nothing from automation, the control's own (hand-set) value. The sound thread writes a value only when it changes, so between blocks (and on a flat stretch) a knob turned by hand keeps the hand's value until the line moves again. Pattern mode plays no automation; a stop leaves the controls where automation held them (as FL Studio does) until they are turned by hand or the song plays again from somewhere.
- **The song itself never changes by automation:** the values live in the sound thread (and in the screens, from its meter). So a friend's PC works out the same, nothing is sent, and saving keeps the knob's own value.

| What | Edit |
|---|---|
| A new clip | `autoAdd { auto: { id, name?, color?, lengthSteps?, target, points? } }` (limits.maxAutoClips, maxAutoPoints in `data/limits.json`) |
| Remove a clip (its blocks go too) | `autoRemove { autoId }` -> `autoRestore { auto, placements }` |
| Rename, recolour, lengthen | `autoSet { autoId, key: 'name' / 'color' / 'lengthSteps', value }` |
| A point | `autoPointAdd { autoId, point }`, `autoPointRemove { autoId, pointId }`, `autoPointSet { autoId, pointId, changes: { tick?, value?, tension? } }` (one drag is one undo step) |
| A block of a clip | `placeAdd { placement: { id, patternId: clipId, lane, startStep, ... } }` (all the block edits as for patterns) |

## The arpeggiator (format 11, item 69)

Every synth and sampler has an arp, the FL way with our own names: it plays the notes you hold one after another, in time with the song.

- **On the track:** `track.arp = { mode, time, gate, range, repeat, slide, chord }`, numbers of `data/arp.json` (`Defs.arp`). `mode` 0 = Off (the notes play as written); the choices (`mode`, `time`, `chord`) are stored as their index. A kit keeps the defaults (it has no arp; `arpSet` is refused on it).
- **Not part of the sound:** loading a preset leaves the arp alone; it cannot be modulated or automated.
- **The same everywhere:** the arp works on the notes of patterns (sequencer and piano roll) and on live keys and MIDI. Random is worked out from the track id and the step, so every PC in a room and every WAV export get the same notes.

| What | Edit |
|---|---|
| One setting | `arpSet { trackId, key: 'mode' / 'time' / 'gate' / 'range' / 'repeat' / 'slide' / 'chord', value }` -> `arpSet` (the old value); one drag is one undo step |

## The drawn velocity and note curves (format 13, batch 5b)

- A synth track has `curves`: one shape per entry of `data/synthParams.json` `curves` (0 the velocity curve, 1 the note curve), in the LFO shape format. Drums and samplers have `[]`.
- Edit `curveSet` (trackId, index, shape), like `lfoSet`; `patchLoad` takes `curves` (left out = straight lines).

## Playlist lanes and block mute (formats 14 and 15)

Lane mute came with format 14 (batch 4, item 17 E); block mute and lane names and colours with format 15.

- `song.lanes` holds what a playlist lane has of its own, keyed by the lane's number as text (`"0"` is "Track 1"): `muted` (boolean), `name` (text, at most 64 characters, `''` = called by its number) and `color` (-1 = none, else 0..11, a track colour). Only keys away from their start value are kept, always in the order muted, name, color; a lane with none of them is taken out, so an edit and its undo give back the exact same song. `laneMuted(song, lane)` and `laneInfo(song, lane)` read it, `laneLabel(song, lane)` gives its name or "Track N".
- Edit `laneSet { lane, key, value }`: the lane a whole number 0 to `limits.maxLanes - 1`; key `muted` (boolean), `name` (text, cut to 64) or `color` (whole number -1..11); anything else is refused, not clamped. One click is one undo step; it travels to friends like any edit.
- What a muted lane does: its blocks do not play, in Song mode and in a WAV export (`engine/seq/sequencer.js`); automation clips on it move nothing (`autoLines` in `auto.js`); and in item 73's "top plays first" rule they count as not there, so a block of the same pattern on a lower lane plays the stretch the muted block would have played. A note already sounding when its lane is muted rings to its own end. The WAV export's song end leaves out muted blocks. Pattern mode is not touched (it plays one pattern, not the playlist).
- Mute only, no solo (the manager's pick for batch 4). The playlist draws a muted lane's light dark, its name dim and its blocks dimmed (`view/playlistPane.js`).
- Every block (`song.placements`) carries `muted` (a boolean, `false` from the start). A muted block does not play, in Song mode and in a WAV export (whose song end leaves it out); a muted automation block moves nothing; in item 73's "top plays first" rule it counts as not there. `placementSilent(song, pl)` in `song.js` is the one test (the block muted, or its lane muted). Edits: `placeSet { changes: { muted } }`, and `placeAdd` may carry `muted` (a copy of a muted block stays muted).
- `laneSet { lane, key, value }`: key `muted` (boolean), `name` (text, cut to 64) or `color` (whole number -1..11); anything else is refused, not clamped.
- The track menu's Insert one, Delete, Clone, Move up and Move down are one `batch` each (the blocks' `placeSet lane`, `placeRemove` / `placeAdd`, and `laneSet` for every lane whose own data moves), so they need no op of their own, travel as one edit and are one undo step.

## The edits the windows use

| What | Edit |
|---|---|
| New pattern (empty) | `patternAdd { pattern: createPattern(id, name?, lengthSteps?, color?), index? }` |
| Delete a pattern (its blocks go too) | `patternRemove { patternId }` |
| Rename, recolour, resize | `patternSet { patternId, key: 'name' / 'color' / 'lengthSteps', value }` |
| Length set by hand (format 18, item 126) | `batch` of `patternSet { patternId, key: 'fixedSteps', value }` (whole steps, or null = Auto) and `patternFit { patternId }` |
| Reorder | `patternMove { patternId, index }` |
| Duplicate | `patternDup { patternId, newId, name?, index? }` (lands right after the one it copies) |
| A note | `noteAdd { patternId, trackId, note }`, `noteRemove { patternId, trackId, noteId }`, `noteSet { patternId, trackId, noteId, changes }` (changes may carry pan, release, slide: format 9) |
| A row's own loop length | `rowSet { patternId, trackId, pitch, steps }` (0 clears it) |
| A block | `placeAdd { placement: { id, patternId, lane, startStep, lengthSteps?, offsetSteps?, name?, color?, muted? } }`, `placeRemove { placementId }` |
| Move, stretch, trim, rename, recolour, mute a block (format 15), give it another pattern | `placeSet { placementId, changes: { startStep?, lengthSteps?, offsetSteps?, patternId?, name?, color?, muted? } }` |
| Move a block to another lane | `placeSet { placementId, changes: { lane } }` |
| Mute or unmute a playlist lane (format 14) | `laneSet { lane, key: 'muted', value }` -> `laneSet` (old value) |
| Name or colour a playlist lane (format 15) | `laneSet { lane, key: 'name' \| 'color', value }` -> `laneSet` (old value) |
| Insert, delete, clone, move a lane (format 15) | one `batch` of `placeSet { lane }`, `placeRemove`, `placeAdd` and `laneSet` (no op of its own) |
| Delete an instrument | `trackRemove { trackId }`: its part leaves every pattern; the patterns and the blocks stay. One undo step brings all of it back |

Several edits that belong together go in one `batch` (all or nothing, one undo step).

## Rules worth knowing

- **Overlaps.** The edits never check whether two blocks on one lane overlap: the playlist window keeps them apart (the same rule as before, now per lane). The sound plays every block whatever happens: two blocks of the same pattern that overlap in time both play.
- **Deleting.** Deleting a pattern removes its blocks. Deleting an instrument removes its part from every pattern. Both undo as one step. If a friend deleted the other thing in the meantime (the instrument whose notes were in the deleted pattern, or the pattern the deleted instrument had notes in), the undo still works and simply leaves out what has nowhere to go.
- **Limits** (`data/limits.json`): tracks, patterns, lanes, effects per instrument, mixer tracks and slots per mixer track, and notes per instrument inside one pattern (`maxNotesPerPattern`).
- **Old songs (item 49).** A song saved by play-test 0.001, 0.002 or 0.003 (formats 1 to 3), or by a test build before 0.004 (formats 4 to 6), is converted when it is opened: `openAnySong` runs `convertSong` (`convert.js`), names the song "<old name> (from 0.003)" and cleans it. The screens open it as a NEW copy; the old one is never written over. `cleanSong` alone still opens today's format only (`songRefusal` says `'old'` for an older one). A recorded list of edits of an older format is still refused (`openEditList`, `REFUSAL_TEXT.old`).
  - What happens to an old song, in plain words: the instruments' clips in clip grid slot N become one pattern "Pattern N" (those of the most common length). A clip of another length, a pattern that sat in no slot, and a clip whose playlist blocks would otherwise also start other instruments get a pattern of their own, named after the instrument ("Kite Pluck 2"), so every block plays exactly what it played before. Each old instrument row becomes a playlist lane, in track order. The master becomes mixer track 0; every instrument plays into it. The clip grid itself is gone; the player is told how many clips it had and that they are kept as patterns.
  - Not kept bit for bit: a master effect that followed an instrument. That instrument now plays into a mixer track of its own and the effect follows it; it hears the instrument after its volume and pan, so it may duck a little differently. The player is told.
  - Proof: `tools/oldsongs/fixtures.js` (old songs), `tools/oldsongs/recorded.json` (how the engines of 0.001 and 0.003 played them), engine-check group `convert` (the converted songs, bit for bit), song-check group 13.
  - From format 7 on every change to the song format adds its step to `CONVERT_STEPS` (Jon: "Yes, songs matter").
  - Format 7 to 8 (play-tests 0.004 and 0.005): every numbered mixer track gets one route, into the master at 1, the master none. That is where every mixer track went before, so the song sounds the same bit for bit. Proof: `tools/oldsongs/song7.json` (a format 7 song with mixer tracks, slots, pans, faders and a muted mixer track), rendered by the engine before routes (`recorded.json`, `f7-mixer`), engine-check group `convert`.
  - Format 8 to 9 (the builds after 0.005; item 58): the song gets `panLaw: 'old'` (the balance it was made with), every note `pan: 0`, `release: 1`, `slide: 0`. So the song sounds the same bit for bit. Proof: `tools/oldsongs/song8.json` (a format 8 song with instrument, mixer track, master, drum pad, oscillator and sampler pans, pan modulation and a route), rendered by the engine of commit 4054bc8, before format 9 (`recorded.json`, `f8-pan`), engine-check group `convert`; song-check group 13; files-check.
  - Format 9 to 10 (the builds after 0.005; item 58, automation): the song gets an empty table of automation clips (`autos: {}`). Nothing moves by itself, so the song sounds the same bit for bit. Proof: `tools/oldsongs/song9.json` (song8.json opened by the format 9 code, then given the even pan law and notes with their own pan, release and slide), rendered by the engine of commit e9a8439, before format 10 (`recorded.json`, `f9-notes`), engine-check group `convert`; song-check group 13; files-check.
  - Format 10 to 11 (play-test 0.006 and after; item 69, the arpeggiator): every instrument gets its arp, Off, every setting at its start value. An arp that is Off lets every note through as it is, so the song sounds the same bit for bit. Proof: `tools/oldsongs/song10.json` (song9.json opened by the format 10 code, then given four automation clips), rendered by the engine of commit c29edba, before format 11 (`recorded.json`, `f10-auto`), engine-check group `convert`; song-check group 13.
  - Format 11 to 12 (the builds after 0.006; item 78): every instrument gets `preset: { id: '', name: '' }` (the name of its sound, which the song did not keep before; the screen shows "Sound"), and every solo (instruments and mixer tracks) comes in off, because solo is now each player's own and never in the song. Proof: `tools/oldsongs/song11.json` (song10.json with arps switched on and two solos), song-check group 13.
  - Format 12 to 13 (the builds after 0.006; batch 5b): every synth gets straight velocity and note curves, which sound exactly like before (the new sources `velc` and `notec` are not routed in an old song). Proof: `tools/oldsongs/song12.json` (`recorded.json`, print `f12-curves`), engine-check group `convert`; song-check group 13.
  - Format 13 to 14 (the builds after 0.006; batch 4, item 17 E): the song gets `lanes: {}` (no lane muted). Every block plays as before, so the song sounds the same bit for bit. Proof: `tools/oldsongs/song13.json` (song12.json opened by the format 13 code, then given drawn curves with routes from them, and two blocks under blocks of the same pattern on higher lanes), rendered by the engine of commit 0a2ceee, before format 14 (`recorded.json`, `f13-lanes`), engine-check group `convert`; song-check group 13.
  - Format 14 to 15 (the builds after 0.006; FL's block mute, lane names and colours): every block gets `muted: false`; the muted lanes stay as they are. Every block plays as before, so the song sounds the same bit for bit. Proof: `tools/oldsongs/song14.json` (song13.json opened by the format 14 code, then lanes 2 and 6 muted), rendered by the engine of commit d082b48, before format 15 (`recorded.json`, `f14-blocks`), engine-check group `convert`; song-check group 13.

## Playing (the session)

- Two ways: `'pattern'` loops one pattern alone with every instrument in it; `'song'` plays the playlist.
- The session holds what the room hears: `playing`, `mode`, `patternId` + `patternAt` (the pattern that loops and the song step it is lined up to), the play start and the loop. Ops: `play`, `stop`, `pick { patternId, atStep }`, `seek`, `loopSet`.
- Which pattern a player has picked on screen and which way their Play button starts is that player's own (`uiState.js`: `patternId`, `pattern`, `playMode`). It is never song data.

## Checks

`tools/song-check.html?mute=1` (no view, no sound): group 13 converts the old songs of `tools/oldsongs/`; every op with undo and redo, refused edits, the edit replay from an empty song (`tools/songcheck/recorded.json`), the store alone and online, `cleanSong`, and one full song that must come through clean + validate with every field unchanged. Group 9c checks players' own sounds (the table, its limits, refs, cleanSong, two friends loading the same sound); group 9d mixer routes (the helpers, loops in every shape, solo in each case, cleanSong, two friends closing a loop at once); `recorded.json` was recorded again for format 8 (the same 185 edits as for format 7, plus 7 route edits), and again for format 9 (199 edits: 7 more for the pan law and a note's pan, release and slide), and again for format 10 (226 edits: clips, points, blocks of clips, a clip removed and restored), and again for format 11 (222 edits: 9 more, `arpSet` on a synth and a sampler and one undone), and again for format 12 (item 78: a note past a pattern's end with `ifFree` and `patternFit` in one batch, a block with `ifFree`, a sound's name given and one undone), and again for format 14 (238 edits: lanes muted and unmuted, one undone) and for format 15 (blocks muted, one undone, a muted copy, lanes named and coloured, one undone, a lane inserted as one batch). It has not been recorded again since: a change that leaves the song format alone must pass it as it is. Group 16 checks automation (the line's maths against `input/paramMath.js`, where it puts a control at a song step, the edits and undos, limits, cleanSong, the shown song).

## The windows (stage 1b)

The windows were rebuilt on this song in stage 1b. `ARCHITECTURE.md`, "Added for stage 1b (the pattern windows)", says how: one picked pattern shown in the top bar and in the playlist's pattern list, the sequencer with a line for every instrument, the playlist with free lanes ("Track 1" to "Track 32"), the piano roll on one instrument inside the picked pattern.

Two things the windows do that the song does not ask for:

- **The same pattern twice over the same stretch** (on two lanes) is allowed, by the edits and by every playlist tool (item 73). It does not play twice: where blocks of one pattern lie over each other in time, only the block on the highest lane plays that stretch (`placementSpans` in `song.js`, "top plays first"), and the playlist dims and hatches the quiet part of the lower block. Blocks of different patterns always all play.
- **A song keeps at least one pattern.** Deleting the last one is a batch of `patternRemove` and `patternAdd` (a fresh, empty one), so it is one undo step.
