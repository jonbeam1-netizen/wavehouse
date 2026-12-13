# Wavehouse: build map

The fixed contracts between the parts of the game. CLAUDE.md holds the rules and their reasons; this file says how the parts fit, so several people (and agents) can build at once without stepping on each other. If you change a contract here, change this file in the same step.

**How to read it.** Today: song format 15, net protocol 15. The sections up to "Testing rules for everyone" are the contracts every part keeps. After them come the rounds in the order they were built ("Added for ..."), each saying what that round added; a later section wins where two differ, and lines marked history (old formats and protocols, plans of the time) say what was, not what to do. "The playlist now" (near the end) is one current description of the playlist's lanes, block mute, mouse and tool row. The song in detail: `song/README.md`; online play: `net/README.md`; theme values: `view/THEMES.md`; data tuning numbers: the `_about` / `about` lines in each `data/*.json`.

## The parts and who may touch what

| Folder | Job | May import | Never |
|---|---|---|---|
| `song/` | The song as plain data, every edit, the store, the hash | nothing outside `song/` | DOM, audio, clock, fetch, Math.random, Date |
| `engine/` | Everything that makes sound. Page side (`engine.js`) and sound thread (`worklet/`, `dsp/`) | `song/` (read only) | DOM, screens. Never changes the song except by applying an edit it was sent |
| `view/` | All drawing (DOM and canvas) | `song/` types, `input/actions.js`, `input/paramMath.js` (pure maths: value to knob position, curve shapes), `input/fxMath.js` (pure maths: the EQ picture) | changing the song, listening to devices |
| `input/` | Turns devices into actions. The only place with `addEventListener` for mouse, keys, wheel, touch | `song/` types | drawing, sound |
| `net/` | Online play behind connect, send, receive (stage 9) | `song/` (types, hash, copy helpers, `knobKey`) | game logic in the transport, DOM (except loading the PeerJS script) |
| `data/` | Numbers and sounds as JSON | | code |
| `lib/` | Outside libraries at a pinned version | | |
| `tools/` | Test pages. Not part of the game | anything | |
| root | Glue: `main.js` (boot), `app.js` (actions to edits), `uiState.js` (what this player has open), `windows.js` (the window manager), `dataLoader.js` (fetches `data/`), `save.js`, `version.js` | everything | |
| `archive/` | Code that is no longer used, kept (never deleted). Not loaded by the game | | |

No build step, ES modules, relative paths (`new URL('./x', import.meta.url)`), no files from the internet. JSDoc types on every function. Plain style.

## Time

- 4/4 only for now. 16 steps to a bar. A step is a 16th note. `TICKS_PER_STEP = 24` (so 96 ticks to a quarter note).
- Note `start` and `length` are in ticks from the start of their pattern. Pattern and placement lengths are in steps.
- All timing comes from the sound clock: the sequencer runs inside the sound thread.

## Ids

Strings. Made by whoever asks for the edit (`store.newId()` gives `"<playerTag>-<counter>"`), and carried inside the edit. `applyEdit` never invents an id, so replaying edits always gives the same song.

## Defs (the data files, loaded once)

`dataLoader.js` fetches the JSON in `data/` and `song/defs.js` (`buildDefs(raw)`, a pure function) turns it into one `Defs` object that is handed to the store, the engine and the views.

```
ParamDef { id, name, group, kind: 'number'|'choice'|'toggle', min, max, default,
           curve: 'lin'|'exp', unit: ''|'%'|'Hz'|'ms'|'s'|'dB'|'st'|'ct'|'x', choices?: string[], step?: number, mod: boolean }
Defs {
  synth:   { params: ParamDef[], byId: {[id]: ParamDef}, sources: {id, name}[], wavetables: {id, name}[],
             lfoCount, macroCount, maxMods },
  drums:   { pads: {id, name}[], params: ParamDef[], byId },          // param ids look like "pad3.tune"
  sampler: { params: ParamDef[], byId, filterTypes: number[], defaultSound },   // song format 6
  sounds:  { list: SoundDef[], byId },                                 // SoundDef { id, name, group, root, make }
  effects: { types: {[typeId]: { name, params: ParamDef[], byId }} },
  limits:  { maxTracks, maxPatterns, maxNotesPerPattern, maxEffects, bpmMin, bpmMax, swingMaxSteps },
  presets: { synth: Preset[], drums: Preset[], sampler: Preset[], genres: { id, name }[] }     // Preset { id, name, kind, tag, params, mods?, lfos?, padNames?, padSounds?, sound?, genre?, genreName? }; genres and genre: the preset packs by style (item 81)
}
```

Files: `data/synthParams.json`, `data/drumParams.json`, `data/samplerParams.json`, `data/sounds.json`, `data/effectParams.json`, `data/limits.json`, `data/wavetables.json`, `data/presets.json` (the engine owner writes these). Values in the song are always in real units (Hz, ms, 0 to 1), never knob positions.

## The song (format 15, the FL way: patterns, the mixer, the sampler, players' own sounds, mixer routes, the pan law and more values per note, automation, the arpeggiator, the sound's name, the drawn velocity and note curves, lane mute, block mute and lane names)

A pattern is one thing for the whole song and holds every instrument. The playlist has free lanes: any pattern can sit on any lane. `song/README.md` says the same in more words; the header of `song/edits.js` is the full reference for the edits.

**Older songs are converted (item 49).** `cleanSong` opens today's format only: for an older song it gives `null` and `songRefusal(raw)` says `'old'`. The open paths (library, Continue, song files) call `openAnySong(raw, defs, playtest)` in `song/validate.js`: today's format goes through `cleanSong`; an older one (format 1 to 14) is first brought up to date by `convertSong` (`song/convert.js`, one plain-data step per format, 1 -> 2 -> ... -> 15; the top of that file says what each step does and why the song sounds the same), renamed "<name> (from 0.003)", then cleaned. `songFiles.js` puts `converted: { from, oldName, playtest, report }` on the result; `appSongs.js` then opens the song under a NEW library id (the old entry is never written over) and says `convertedNote(...)`. A song that cannot be converted gives the error `'failed'` (`CONVERT_TEXT.failed`). Format 3 to 4 in short: clip slot N of every instrument becomes "Pattern N" (the clips of the most common length); a clip of another length, one in no slot, and one whose blocks would otherwise start other instruments get a pattern of their own named after the instrument; one lane per old instrument row; the clip grid is counted for the sentence. Format 4 to 5: the master becomes mixer track 0; a master effect that followed an instrument follows that instrument's own new mixer track (the one thing not kept bit for bit). Proof: `tools/oldsongs/` (old songs and the old engines' recorded sound), engine-check group `convert`, song-check group 13. From format 7 on, every new format adds its step to `CONVERT_STEPS` (Decisions, "Yes, songs matter"). A recorded list of edits of an older format is still refused (`openEditList`, `REFUSAL_TEXT.old`). Sections further down that were written for format 2 and 3 ("Sequencer features", "Playlist features", "Mixer") still hold for everything they say about notes, blocks, markers and effects, with these changes: a pattern no longer belongs to a track, note and row edits name pattern + track, a block has a `lane` instead of a `trackId`, and the clip grid (`slots`, `slotSet`, jam mode, `launch`) is gone (kept in `archive/clip-grid/`).

```
Song      { format: 15, name, bpm, swing (0..1), panLaw: 'old'|'even',   // format 9: how every pan turns a sound
            autos: {[id]: AutoClip},                    // format 10: automation clips (song/auto.js); their blocks are placements
            sounds: {[id]: SoundEntry},                 // format 7: players' own sound files, named only (song/README.md)
            lanes: {[lane]: { muted?, name?, color? }}, // format 14, 15: only lanes with a mute, name or colour (see "The playlist now")
            trackOrder: id[], tracks: {[id]: Track},
            patternOrder: id[], patterns: {[id]: Pattern},      // patternOrder lists every pattern once, like trackOrder
            placements: {[id]: Placement}, markers: {[id]: Marker},
            mixer: MixerTrack[] }               // [0] the master, [1..limits.mixerTracks] the numbered mixer tracks; always all there
MixerTrack { name ('' = shown as "Master" / its number), color (-1 = default, else 0..11), volume (0..1.5), pan (-1..1),
            mute, solo (never on the master),
            slots: (SlotEffect|null)[],        // always limits.mixerSlots long; gaps are fine; the sound runs slot 0 -> last
            routes: { to, amount }[] }         // format 8: where its sound goes (0 = the master), 0..1 each, in the order of `to`;
                                               // a numbered track starts with [{ to: 0, amount: 1 }]; [] = silent; the master: always []
SlotEffect { id, type, on, mix (0..1, 0 = the same as off), params, link ('' or another mixer track's number as a string) }
Track     { id, name, kind: 'synth'|'drums'|'sampler', color (0..11), volume (0..1.5), pan (-1..1), mute, solo,
            swing (0..1),                  // this instrument's share of the song's swing
            mixer (0..limits.mixerTracks), // the mixer track it plays into; 0 = straight into the master
            params: {[paramId]: number},   // every param of its kind, always complete
            mods: Mod[], lfos: LfoShape[], // synth only
            curves: LfoShape[],            // format 13, synth only ([] on the others): the drawn velocity and note curves
            padNames: {[padId]: name},     // drums only
            macroNames?: {[macroId]: name}, // format 19, synth only: left out while no macro has a name
            sound: SoundRef|null,          // sampler only (null on the others): the sound it plays
            padSounds: {[padId]: SoundRef}, // drums only ({} on the others): pads that play a bank sound
            effects: Effect[],             // its own effects (the synth's Effects page, the drum rack); it owns no patterns
            arp: Arp,                      // format 11: the arpeggiator (synth and sampler; a kit keeps the defaults)
            preset: { id, name } }         // format 12: the name of its sound ('' = shown as "Sound"); solo is always
                                           // false in the song since format 12: each player's own solo is ui.solo
Arp       { mode, time, gate, range, repeat, slide, chord }   // numbers of data/arp.json; mode 0 = Off; choices stored as indexes
SoundRef  { kind: 'builtin'|'file', id }   // 'builtin': a sound of data/sounds.json; 'file' (format 7): an entry of song.sounds
Pattern   { id, name ('' = shown as "Pattern N" by its place in patternOrder), color (-1 = default, else 0..11),
            lengthSteps,
            fixedSteps (format 18: null = Auto, as long as what is in it; else the length set by hand),
            parts: {[trackId]: Part} }     // only instruments that have something in it; may be empty
Part      { notes: {[id]: Note},           // note ids only need to differ inside one part
            rowSteps: {[pitch]: steps} }   // a loop length per row (pad or key)
Note      { id, start, length, pitch (0..127), vel (0..1), chance (0..1), repeat (1..4),   // drums: pitch = 36 + pad index
            pan (-1..1), release (0.25..4), slide (0..1000 ms) }   // format 9: see "Added for item 58"
Placement { id, patternId, lane (0..limits.maxLanes-1),          // a block on the playlist; muted (format 15); a lane's mute, name and colour are in song.lanes (format 14, 15); patternId may name an AutoClip (format 10)
            startStep, lengthSteps,                              // longer than the pattern = it repeats, shorter = only that part
            offsetSteps, name, color, muted,                     // color -1 = the pattern's colour; muted: format 15
            startFine?, lengthFine?, offsetFine? }               // format 20 (item 96): whole ticks 0..23 past the whole steps; left out while 0
Marker    { id, step, name }
AutoClip  { id, name, color (-1 = the automation colour), lengthSteps, target: AutoTarget, points: {[id]: AutoPoint} }   // format 10
AutoTarget { kind: 'param'|'track'|'fx'|'mix'|'slot', id, sub, param }   // see "Added for item 58, automation"
AutoPoint { id, tick (0..MAX_PATTERN_STEPS*24), value (0..1 along the control's travel), tension (-1..1) }
```

A part is only kept while it holds something: the first note (or row length) of an instrument in a pattern makes its part, taking away the last one removes it. So every edit and its undo give back the exact same song. `limits.maxNotesPerPattern` counts per part. The mixer is described in "The mixer (song format 5)" below.

## Edits

`applyEdit(song, edit, defs)` in `song/edits.js` changes `song` in place and returns the edit that undoes it, or `null` (and no change at all) when the edit is not valid for this song. It is the only code that changes a song. Every edit is `{ op, ... }` plain JSON. The ops:

| op | fields | notes |
|---|---|---|
| `songSet` | key: `name`, `bpm`, `swing`, `panLaw`; value | the master volume is `mixSet` on mixer 0; `panLaw` 'old' or 'even' (format 9; anything else is refused) |
| `trackAdd` | track (complete), index | undo is `trackRemove` |
| `trackRemove` | trackId | takes the instrument's part out of every pattern (patterns and blocks stay); undo is `trackRestore` (one step) |
| `trackRestore` | track, index, parts: {[patternId]: Part} | a part of a pattern that is gone by now is left out |
| `trackSet` | trackId, key: `name`, `color`, `volume`, `pan`, `mute`, `solo`, `swing`, `mixer`, `sound`, `preset`; value | `mixer` must be a mixer track that is there (not clamped); `sound` (samplers only): a SoundRef of a known sound, or null; `preset` (format 12): `{ id, name }`, the name of the sound. `solo` is still an edit, but since item 78 the app never sends it: the sound thread gets this player's solos as engine-only edits (main.js `soloToEngine`) |
| `trackMove` | trackId, index | |
| `paramSet` | trackId, param, value | clamped to the ParamDef (synth, drum or sampler param of the track's kind) |
| `arpSet` | trackId, key, value | format 11: one setting of the instrument's arpeggiator (`Defs.arp.byId[key]`), clamped; refused on a kit |
| `patchLoad` | trackId, params, mods, lfos, curves?, padNames, padSounds, sound, preset? | a whole patch at once; a sampler keeps its sound when `sound` is left out; `preset` (format 12) names it, left out = the name stays |
| `modAdd` / `modRemove` / `modSet` | trackId, mod / modId / modId, key, value | |
| `padName` | trackId, pad, name | |
| `padSound` | trackId, pad, sound (SoundRef or null) | a kit pad plays a bank sound / its drum again (song format 6) |
| `lfoSet` | trackId, index, shape | |
| `curveSet` | trackId, index, shape | format 13: a synth's drawn curve (`Defs.synth.curves[index]`: 0 velocity, 1 note), the same shape rules as an LFO; refused on drums and samplers |
| `fxAdd` / `fxRemove` / `fxMove` / `fxSet` | trackId, ... | an instrument's own effects; no `'master'` chain since format 5 |
| `mixSet` | mixer, key: `name`, `color`, `volume`, `pan`, `mute`, `solo`, `limiter`, `ceiling`; value | `solo` on the master is invalid; `limiter` (boolean) and `ceiling` (dB, `defs.effects.masterLimiter.ceiling`) on the master only (item 62), left out of the song at their defaults (absent = on, the ceiling of `tuning.json engine.limiter`), so an untouched song is unchanged |
| `mixFxPut` | mixer, slot, effect | into an empty slot only |
| `mixFxRemove` | mixer, slot, fxId? | with fxId: only if that effect is there |
| `mixFxMove` | mixer, from, to, toMixer?, fxId? | to an empty slot = move, to a full one = swap; may go to another mixer track |
| `mixFxSet` | fxId, key: `on`, `mix`, `link`, `type`; value | finds the effect by id wherever it sits; `type` makes a fresh effect of that type |
| `mixFxParam` | fxId, param, value | a knob of a slot effect, clamped to the ParamDef |
| `mixRouteSet` | mixer (1..16), to (0..16, not mixer), amount? (0..1) | format 8: adds the route or changes its amount; amount left out = the route's own, else 1; refused when it would close a loop |
| `mixRouteRemove` | mixer, to | the route must be there; the last one may go (the track is then silent) |
| `mixRouteOnly` | mixer, to, amount? | "into this track only": the track's routes become this one; refused when it would close a loop |
| `patternAdd` | pattern {id, name?, color?, lengthSteps?, parts?}, index? | may be empty; parts must be of tracks in the song |
| `patternRemove` | patternId | also removes its blocks; undo is `patternRestore` |
| `patternRestore` | pattern, index, placements[] | a part of an instrument that is gone by now is left out |
| `patternSet` | patternId, key: `name`, `color`, `lengthSteps`; value | rename, recolour, resize |
| `patternFit` | patternId, floor?, blocks? | item 78: the pattern takes the length its notes need (whole bars), worked out when applied on every PC; blocks as long as it follow up to the next block on their lane. Its undo is a `patternFit` with `floor` = the old length (at least that long), plus `blocks` {id: [from, to]} (item 93) for the blocks the length alone would mislead: one stopped at the next block, one that did not follow but is as long as the pattern afterwards. A batch's undo lists its fits last, newest first |
| `patternMove` | patternId, index | reorder |
| `patternDup` | patternId, newId, name?, index? | a copy with every part; lands right after its source; blocks are not copied |
| `rowSet` | patternId, trackId, pitch, steps | steps 0 clears it |
| `noteAdd` | patternId, trackId, note, ifFree? | item 78: `ifFree { from, to, how: 'starts'|'covers' }` refuses the add when a note of that pitch starts in (or covers) that stretch by then |
| `noteRemove` | patternId, trackId, noteId | |
| `noteSet` | patternId, trackId, noteId, changes: {start?, length?, pitch?, vel?, chance?, repeat?, pan?, release?, slide?} | format 9: pan, release, slide (clamped) |
| `placeAdd` | placement {id, patternId, lane, startStep, lengthSteps?, offsetSteps?, name?, color?, startFine?, lengthFine?, offsetFine?}, ifFree? | `lane` is required (clamped to the lanes there are); item 78: `ifFree: true` refuses the add when a block overlaps it on its lane by then (format 20: counted in ticks) |
| `placeRemove` | placementId | |
| `placeSet` | placementId, changes: {startStep?, lengthSteps?, offsetSteps?, startFine?, lengthFine?, offsetFine?, patternId?, lane?, name?, color?} | `lane`: move the block to another lane; `patternId`: any pattern; a fine field (format 20) of 0 is left out of the block, and its undo gives 0 for one that was left out |
| `laneSet` | lane, key: `muted` \| `name` \| `color`, value | format 14: a playlist lane muted or unmuted; format 15: named (text, cut to 64) or coloured (-1..11); only keys away from their start value are kept, a lane with none is taken out of `song.lanes`; a lane outside 0..maxLanes-1 is refused |
| `markerAdd` / `markerRemove` / `markerSet` | marker / markerId / markerId, changes | |
| `autoAdd` / `autoRemove` / `autoRestore` | auto / autoId / auto, placements | format 10: an automation clip; remove takes its blocks along, restore brings them back |
| `autoSet` | autoId, key: `name`, `color`, `lengthSteps`; value | |
| `autoPointAdd` / `autoPointRemove` / `autoPointSet` | autoId + point / pointId / pointId, changes {tick?, value?, tension?} | a point of the line (clamped) |
| `batch` | edits[] | all or nothing; undo is the undos in reverse |

- A left-out field gets its default. A field of the wrong type makes the whole edit invalid. Numbers out of range are clamped.
- Undos that need more than one step come back as a `batch`.
- An edit never checks that blocks on one lane do not overlap; that is the screens' job. The sound plays every block either way.
- The store also has `canUndo()` and `canRedo()`; meta may carry `redo` and `replace`.

## The mixer (song format 5, stage 2a)

Numbered mixer tracks the FL way: a fixed 16 (`limits.mixerTracks`) plus the master, each with 10 effect slots (`limits.mixerSlots`), always all there. A new instrument plays into the master (`mixer: 0`) until it is given a number; several instruments may share one mixer track. `song/README.md` ("The mixer") has the rules in full; in short:

- **Signal path:** instrument voices -> the instrument's own effects -> its volume and pan (and mute / solo) -> its mixer track's bus (the sum of everything routed there) -> slots 1..10 in order -> the mixer track's fader, pan, mute / solo -> the master sum -> the master's slots -> the master fader and pan -> the safety limiter -> out. An instrument on mixer 0 goes straight into the master sum.
- **Mute and solo:** an instrument is heard when its own mute / solo allow it AND its mixer track's allow it. Instrument solo works among instruments as before. Mixer solo works among the numbered mixer tracks; while one is soloed, the instruments that play straight into the master are silent too. Master mute silences everything; the master has no solo.
- **A slot's `mix`:** blends the effect with what came in (1 = all of it, as an instrument's own effects always are). 0 is passed by exactly like an effect that is off and costs nothing. It glides when turned.
- **Links in slots:** a pump or compressor in a mixer slot follows another numbered mixer track by its number (`'3'`), heard after that mixer track's slots and before its fader, one small block late. An instrument's own effects still follow a track id.
- **Engine:** `engine/dsp/mixer.js` `MixBus` (one per numbered mixer track, all made when the sound thread starts) and `MasterStage` (now with pan and mute). A mixer track with nothing routed to it and nothing ringing is skipped per small block. A song with every instrument on the master and no slot effects makes exactly the samples it made before format 5 (the engine check's recorded fingerprints prove it).
- **Meters:** `mixL` / `mixR` are arrays by mixer number (0 = the master, the same as `master`), the loudest sample after the fader and pan. `gr` also carries the compressors in mixer slots, by effect id; `bands` carries each Band Squash's per-band lift and cut in dB (six numbers, item 71).

## Mixer routes (song format 8, item 53a)

FL's "Route to this track" and "Route to this track only". `song/routes.js` has the rules and the read helpers; `song/README.md` ("Mixer routes") says them in plain words.

- **Song:** every mixer track has `routes: { to, amount }[]` (above). At most one route per pair; no route at all = silent. No loops: `routeRefusal(song, a, b)` / `canRoute(song, a, b)` (the screens ask these before offering a route); the edits refuse a loop when they are applied, so in a room the host's order decides and every PC ends the same.
- **Signal path:** a mixer track's bus -> its slots -> its fader, pan and mute -> into each place it is routed to, times the route's amount (other mixer tracks' buses, the master sum). The engine mixes the numbered tracks in `mixerOrder` (each after the tracks routed into it; lowest number first where it does not matter, so with routes only into the master the order and the numbers are exactly those of format 7).
- **Solo:** `soloPaths(song)`: a route X -> Y is open when X is soloed or fed by a soloed track, or Y is soloed or feeds one; an instrument on T is heard when T is soloed or feeds a soloed track, on the master not while any mixer track is soloed. Mute works on the track's fader as before (a muted track sends nothing anywhere).
- **Engine:** `engine/dsp/mixer.js` `MixBus.routes` (`BusRoute`: to, goal, gain, dying, held). One route at 1 that is not gliding goes straight in (exactly the numbers before routes); otherwise the track's sound after its fader goes into a buffer of its own and from there into each route with a gliding level (`data/tuning.json` `engine.routeFadeMs`, 20 ms). A new route fades in, a removed one fades out and is then dropped; a solo opens and closes routes by gliding. A route turned round (1 into 2 out, 2 into 1 in, before the old one has faded) waits silent until the old one is gone, then the order is worked out again (`processor.js` `routesSet`, `reorder`). Routes and the order are worked out when an edit changes routes, solos or mixer settings, never per block.
- **Cost:** with all 16 mixer tracks in one chain the sound thread's time per 128-sample block went up by about 3 microseconds (16 to 19 us here; a block lasts 2667 us); with every track also sending into the master, about 7 microseconds (engine-check group `routes`, last line).
- **Checks:** engine-check group `routes` (`tools/enginecheck/routecheck.js`) and the format 7 song of group `convert`; song-check group 9d; net-check (routes travel, two friends closing a loop at once, a late joiner, protocol 7 refused); files-check (a format 7 file opens converted).
- **Screens (item 53b, `view/mixerPane.js`):** with a mixer track picked, the foot of every other strip (the master too) shows an arrow (`stripRouteAdd { from, to }`; a right click `stripRouteMenu` offers "Route to this track" / "only") or, where the route is there, a knob with the scope `'route:<from>:<to>'`, param `'amount'` (`appMixer.js` `routeEdit` turns it into a `mixRouteSet`; its menu: `stripRouteOnly`, `stripRouteRemove`). An arrow that would close a loop is dimmed and does nothing (`routeRefusal`). Curved lines (`createRouteLines`, an SVG over the strips' box, clipped where strips pass under the pinned master, redrawn on `stripsScroll`, a `data-scroll` report of the input layer) run from the picked strip's dot to its knobs. A track with no route left shows a "goes nowhere" sign over its slot marks. `uiState.routePop` is the open route menu. Strip hints, the faint look (`routeFeeders` count as "in use") and the solo looks (`mixerAudible`) follow routes; the slot column's foot says where the picked track goes.

## The session (shared, never saved, never undone)

What the room hears right now. `song/session.js`, same idea as edits: `applySession(session, op)`.

```
Session { playing, mode: 'pattern'|'song', fromStep, patternId, patternAt, loop: { on, startStep, endStep } }
ops: play { mode, fromStep } | stop {} | pick { patternId ('' = none), atStep } | seek { step } | loopSet { on, startStep, endStep }
```

Two ways of playing: `'pattern'` loops ONE pattern alone (`patternId`, its first pass lined up to the song step `patternAt`) with every instrument that has notes in it; `'song'` plays the playlist. `stop` also forgets the pattern. Play and stop are for the whole room.

Which pattern a player has picked on screen (`uiState.patternId`, with its number `uiState.pattern`) and which way their Play button starts (`uiState.playMode`) is that player's own: never song data, never in the session. Pressing Play in Pattern mode sends `pick` (the player's picked pattern) and then `play`.

## The store (`song/store.js`)

```
createStore({ song, defs, playerTag }) -> {
  song,                         // read only for everyone else
  newId(),
  request(edit, { gesture? })   // this player's edit: apply, remember for undo, tell listeners. Returns false if not valid
                                // edits with the same gesture string (one knob drag) are one undo step
  undo(), redo(),               // undo only this player's own edits
  applyRemote(edit)             // an edit from another player (stage 9)
  replace(song),                // a whole new song (open, late join)
  subscribe(fn(edit, meta)),    // meta: { local, undo }. Called after every change. edit is null after replace
}
```

Listeners get every change as an edit, in order. The engine and the views stay in step by listening, nothing else.

## The engine (`engine/engine.js`, page side)

```
new Engine({ muted, volume })
await engine.start(defs, song, session)        // from a click. Builds wavetables, starts the sound thread, sends it the song
engine.applyEdit(edit) / engine.replaceSong(song) / engine.applySession(op)
engine.noteOn(trackId, pitch, vel) / engine.noteOff(trackId, pitch) / engine.allNotesOff()
engine.setMuted(bool) / engine.setVolume(0..1) / engine.info()
engine.onMeter = fn({ master: [l, r], tracks: {[id]: peak}, tracksL, tracksR, mixL: number[], mixR: number[], gr, step, playing, mode, pattern, voices, load })   // about 30 a second; mixL/mixR by mixer number, 0 = master
engine.renderWav(defs, song, { fromStep, toStep }) -> Promise<Blob>   // stage 8, silent
engine.addSound(key, sound) / engine.forgetSound(key)                // the sound bank (stage 3a): see "Added for stage 3a"
engine.onNeedSound = fn(key)                                          // a sound that is not built in is wanted (a player's own sound file, stage 4)
await engine.getSound(defs, builtinId) -> { rate, peak, hash, channels }   // a built-in sound's samples, for drawing
```

The sound thread keeps its own copy of the song and applies the same `applyEdit` to it. Heavy work never runs on the page thread. No allocation inside `process()`. One core is the whole budget (see HANDOFF, stage 1): inner loops run over blocks, typed arrays, per-voice modulation worked out per small block.

## Input and views

- The header of `input/input.js` is the full reference for the input layer and every action. `view/widgets/index.js` exports the control kit (each control is `createX(opts)` and returns `{ el, update(state) }`).
- `input/paramMath.js` is the one place for the maths shared by screen and sound: value to knob position for 'lin' and 'exp', the curve shape `t^(2^(3*curve))`, and `lfoValueAt`. The engine uses the same formulas, so a drawn shape sounds the way it looks.

- Views mark what a control does with data attributes. `input/` owns every device listener and turns what happens into an action object `{ type, ... }` (names in `input/actions.js`), sent to one handler in `app.js`. `app.js` turns actions into store edits, engine calls and `uiState` changes.
- A canvas (piano roll, timeline, LFO drawing) registers a surface with the input layer: `{ name, element, hit(x, y) -> target }`. The input layer tracks the pointer and the per-surface logic in `input/` turns drags into actions. Views never read a mouse or key.
- `uiState` is this player's own: selected track and pattern, open editor, zoom, selection. Never sent, never in the song.

## Testing rules for everyone

- No Node on this PC. Tests are pages under `tools/`, served by the test server `tools/serve.py` (`python tools/serve.py 8797` from the project folder; `.claude/launch.json`, name `wavehouse`). A second builder in its own work copy serves it on its own port.
- Every test page load carries `?mute=1`. Nothing may be left playing. Prefer `OfflineAudioContext` (never reaches the speakers). Builders run the pages in a headless Edge (muted, a fresh profile per run), one page on the whole PC at a time (the shared lock file the manager names), never in the app's own browser pane.
- Do not pin every core for long. Short runs.
- Debug helpers only on `window.GAME.debug`.
- Commit after every finished step (never `git commit -a`, never push); the manager merges work copies.
- Read only outside this project folder.

The pages (each states what it checks at its top):

| Page | What |
|---|---|
| `song-check.html` | The song alone (no view, no sound): every edit with undo and redo, refusals, the store, `cleanSong`, old songs converted, and the edit replay from an empty song (`tools/songcheck/recorded.json`; must pass without recording it again for any change that keeps the song format) |
| `engine-check.html` | The sound engine, silent (offline renders): recorded sound prints, effects, drums, sampler, mixer, routes, automation, arp, lanes, stems, preset packs, old songs converted bit for bit |
| `files-check.html` | Song files, the song library, own presets and the sound shelf (its own browser database, deleted at the end) |
| `net-check.html` | Online play: a host and three friends in one page on the loopback (`net/loopback.js`), no network, no sound. `net-soak.html` runs it many times; `net-live.html` is a real two-tab test over PeerJS |
| `play-check.html` | The real game in a frame, driven with real pointer, key and wheel events (`?only=<group>` runs one group) |
| `steady-check.html` | The real game: nothing on screen moves when a value changes |
| `resize-check.html` | The real game at many window sizes |
| `voice-count.html` | How many synth voices a PC runs |
| `shots.html` | Pictures of named views for the eye (`?view=`), not a check |
| `widgets.html`, `preset-demos.html` | The control gallery; each preset pack sound rendered with its numbers |

## Added for stages 4 to 8 (effects, drums, sequencer, export)

**Effects.** Types in `data/effectParams.json`: `distortion`, `filter`, `eq`, `delay`, `reverb`, `pump` (later `compressor`, `utility`; item 62 added `chorus`, `flanger`, `phaser` in `engine/dsp/fx/modulation.js`, `crusher`, `tape` in `lofi.js`, `limiter`, `clipper` in `peaks.js`; item 71 added `squash` (Band Squash: three Linkwitz-Riley bands, each pushed towards its threshold from both sides, loud parts down and quiet parts up; Depth is its `mix`, worked out per band as a gain so a part depth never thins the sound; depth 0 is bit for bit dry; its per-band lift and cut travel in the meter's `bands` by effect id) in `bands.js`; their tuning numbers are under `tuning.json engine.fx`, their knobs' beginner hints are the params' `hint`). A new type is only a new allowed value: no song format change. A track's `effects` run in list order, then the track's volume and pan. `song.master.effects` run on the mix, before the master volume and the safety limiter. An effect with `on: false` costs nothing.

**Effect.link.** `Effect { id, type, on, params, link }`: `link` is a track id or `''`. Only `pump` uses it: `''` pumps in time with the beat, a track id ducks under that track's level (sidechain, for example the drums). Set with `fxSet` and key `link` (a string value). A link to a track that is removed becomes `''`.

**Drums.** A drum track's params are `"<padId>.<paramId>"` plus the kit params, from `data/drumParams.json`. A note with pitch `36 + pad index` hits that pad. `data/presets.json` `drums` holds whole kits (`kind: 'drums'`, `params`), loaded with `patchLoad` (mods and lfos empty).

**The sequencer** (inside the sound thread, driven by the session):
- `play { mode: 'pattern' }`: the session's picked pattern alone, looping at its own length, lined up to `patternAt`; every instrument that has a part in it plays. A `pick` with an `atStep` in the future waits for it (the old pattern plays until then); in the past, every instrument joins in as if it had started then. `patternId: ''`, an empty pattern or a pattern that is no longer in the song: silence.
- `play { mode: 'song', fromStep }`: plays the blocks on the playlist, whatever lane they are on. A block plays every instrument that has a part in its pattern. With `loop.on`, it goes round between `loop.startStep` and `loop.endStep`.
- Overlaps (item 73, "top plays first"): blocks of different patterns always all play, as in FL. Blocks of the SAME pattern that overlap in time do not double: the block on the higher lane (smaller lane number; on one lane the earlier start, then the smaller id: `placementOutranks` in `song/song.js`) plays the overlap, and the lower one is quiet for that stretch only (`placementSpans`). A note of the lower block that started before the stretch is cut where it begins. The playlist draws the quiet part dimmed and hatched (`placementQuiet`). WAV export plays the same way (it runs the same sequencer). A song saved with doubled blocks now plays them once: on purpose, no song format change.
- `stop`: stops, lets notes ring out, forgets the picked pattern. `seek { step }` moves the song position.
- Swing, chance, repeats and row lengths: see "Sequencer features". Edits to notes that are playing are picked up on the fly.
- A note that ends on the very sample where the same key starts again ends first, so the new note is held (two notes of one pitch back to back, the hits of a roll).
- The meter says where it is: `step` (song step, with fractions), `playing`, `mode` (`'pattern'` or `'song'`), and `pattern: { patternId, atStep, on } | null` (`on` is false while a picked pattern still waits for its step).

**Engine extras.**
```
await engine.getTable(index) -> { frames: Float32Array[] }      // the fullest level of a wavetable, for drawing
engine.watch(trackId | '')                                       // the meter then carries `sources` for that track:
                                                                 // the newest voice's mod source values, in Defs.synth.sources order
engine.renderWav(defs, song, { fromStep, toStep, tailSeconds, sampleRate, bits }) -> Promise<Blob>   // song mode, silent
```

## Added for stage 9 (online play)

**Who holds the true copy.** The host. Every edit and every session op goes to the host. The host checks it against its own song, gives it a running number, and sends it to everyone (the sender included). All PCs apply them in that order. Your own edit shows at once on your PC; if the host's order turns out different, the store takes your not-yet-confirmed edits back, applies the host's, and puts yours on again (dropping any that no longer fit). The later of two changes to the same thing wins. Sound is never sent.

**The session store** (`song/sessionStore.js`): `createSessionStore() -> { session, request(op), applyRemote(op), replace(session), subscribe(fn(op, meta)), onLocalOp }`. Same idea as the song store, without undo. `app.js` uses it for play, stop, launch, seek, loop, and passes every op on to `engine.applySession`.

**The layers** (`net/`):
- `net/protocol.js`: every message type with its fields, a validator, makers, the protocol number, the join code alphabet and length (4 characters, no look-alikes), the peer id prefix `wavehouse-`.
- `net/transport.js`: the small door over PeerJS (`lib/peerjs.min.js`, loaded on first use): host a code, join a code, send, receive, status, close. Several friends on the host side. Keepalive, timeouts, the friend keeps trying to reconnect. A second transport that works inside one page (`net/loopback.js`) for the check page.
- `net/room.js`: the room on top of a transport and the two stores. No DOM.

```
createRoom({ store, sessionStore, defs, version, timing, transport, me: { name } }) -> {
  host(), join(code), leave(),
  status(),            // { role: 'none'|'host'|'guest', code, phase, link, reason, players: Player[], me: playerId }
  onStatus = fn(status),
  setPresence(p),      // this player's pointer and place, sent at a capped rate: { trackId, view, x, y, ... }
  onPresence = fn(playerId, p),
  onNoteFlash = fn(playerId, { trackId, patternId, noteId })   // for flashing other players' new notes
}
Player { id, name, color (0..11), host: boolean }
```

- Up to `maxPlayers` (data/net.json, 4). Versions (play-test number and protocol) are compared on hello; a different one is refused with a clear reason.
- A late joiner gets the whole song, the session, the players and the host's song position, then the stream.
- The host sends a song hash now and then; a friend whose hash differs asks for the whole song again.
- The host drops or leaves: every friend keeps the song and keeps trying to reach the host; the first friend of the players list takes the same code over and hosts its copy (item 78, `net/README.md`). Any player can still leave and host the song again under a new code.
- Knob drags are sent at a capped rate; the last value of a drag always goes out.
- Numbers (timeouts, rates, max players) live in `data/net.json`.

As built (the header of each `net/` file is the full reference):
- `createRoom` also takes `getPosition()` (the host's song step, sent in the welcome) and `keepLog` (checks only).
- Tags: the host is `h`, friends get `g1`, `g2`, ... in the welcome, and their store switches to it (`store.setPlayerTag`), so two players can never make the same id.
- A friend's session ops apply when they come back from the host (play reacts one round trip late on a friend's PC).
- Status reasons: failures `unreachable`, `notFound`, `full`, `version`, `cannotConnect`, `taken`, `noPeerJs`; friend `hostLost`, `hostLeft`, `resynced`; host `codeBusy`, `playerLeft`, `playerLost`, `tookOver` (a friend that took the room over); `codeLost` (an old host that gave up its code after going back and forth). The words for them are in `data/words.json` "room".
- Store meta may carry `rebase: true` (a take-back or put-back) or `from: playerId`. An edit of `null` means the whole song was replaced.
- A long message (a whole song) travels in pieces (`part`).

## Added for stage 8 (saving and opening songs)

- `song/validate.js`: `cleanSong(raw, defs) -> Song | null` rebuilds any song through the edits, so nothing invalid gets in (files, stored songs, a song from a host). `cleanSession(raw)` does the same for a session. A format newer than ours gives `null`. (Since item 49 the open paths use `openAnySong`, which converts an older song first: see "The song" above.)
- `songFiles.js` (root): song files (`makeDownload`, `readFile`, extension `.wavehouse.json`), the browser library in IndexedDB (`openLibrary` with `list`, `save`, `load`, `remove`, `newId`, `available`), and `createAutosave({ library, store, id })` (`flush()` on pagehide and before `store.replace`, `setId()` after). The header of the file is the full reference. Errors are short words: `notAFile`, `newer`, `broken`, `failed` (an older song that could not be converted), `tooBig`, `missing`, `unavailable`.
- `save.js` stays the one localStorage entry (settings). It also remembers `lastSongId`. Batch 3: the player's own presets ("My sounds") are the one other entry, `wavehouse.mine.v1` (`myPresets.js`; why a second one: see below, "Own presets and Settings").
- When a friend joins a room, the screens call `autosave.flush()` and then `autosave.setId(library.newId())`, so the host's song never overwrites the friend's own.
- Numbers in `data/files.json`.

## Sequencer features (song format 2: swing, chance, repeat, row lengths)

Everything here is in the song, travels as edits, undoes like every other edit, and is played by the sequencer in the sound thread in clip (jam) mode, song mode and WAV export alike. An old song has none of these fields; on opening, each gets the value that changes nothing.

**Fields**

| Where | Field | Range | Default | Meaning |
|---|---|---|---|---|
| `song.swing` | number | 0..1 | 0 | the swing amount of the whole song |
| `track.swing` | number | 0..1 | 1 | this track's share of the song's swing (drum and synth tracks) |
| `note.chance` | number | 0..1 | 1 | how often the note plays (1 always, 0 never) |
| `note.repeat` | whole number | 1..4 | 1 | how many times the note is hit, evenly spread inside one step (a roll) |
| `pattern.rowSteps` | `{ [pitch]: steps }` | steps 1..1024 (whole) | `{}` | the loop length of one row. A pitch that is not in it loops with the pattern. Keys are pitches as text (`"36"`); drums: `36 + pad index` |

Ranges and defaults as constants in `song/song.js`: `RANGES.swing`, `RANGES.trackSwing`, `RANGES.chance`, `RANGES.repeat` (each `{ min, max }`), `DEFAULTS.swing`, `DEFAULTS.trackSwing`, `DEFAULTS.noteChance`, `DEFAULTS.noteRepeat`. `createTrack` and `createPattern` already fill in `swing: 1` and `rowSteps: {}`; a note in `noteAdd` may leave `chance` and `repeat` out.

**Edits** (all through `store.request`; out-of-range numbers are clamped, a wrong type makes the edit invalid)

| Edit | Payload | Undo |
|---|---|---|
| song swing | `{ op: 'songSet', key: 'swing', value }` value 0..1 | `songSet` with the old value |
| track share | `{ op: 'trackSet', trackId, key: 'swing', value }` value 0..1 | `trackSet` with the old value |
| chance, repeat | `{ op: 'noteSet', patternId, noteId, changes: { chance?, repeat? } }` (may be mixed with `start`, `length`, `pitch`, `vel`); `repeat` is rounded | `noteSet` with the old values |
| new note | `{ op: 'noteAdd', patternId, note: { id, start, length, pitch, vel?, chance?, repeat? } }` | `noteRemove` |
| row length, set | `{ op: 'rowSet', patternId, pitch, steps }` pitch a whole number the track can play (drums: a pad's pitch), steps 1..1024 | `rowSet` with the old steps (0 when there was none) |
| row length, clear | `{ op: 'rowSet', patternId, pitch, steps: 0 }` (valid also when none is set) | `rowSet` with the old steps |

`patternAdd`, `patternRestore` and `trackRestore` carry `rowSteps` inside the pattern; `trackAdd` and `trackRestore` carry `swing` inside the track. Edits of the same value inside one `gesture` are one undo step, as for every "set" edit (`rowSet` included). Song swing and a track's share are also "knob" edits (`knobKey`): on the network a drag is sent at a capped rate. `rowSet` and `noteSet` are never thinned.

**Helpers for the screens** (all in `song/song.js`, pure, safe to call every frame)

```
effectiveSwing(song, trackId) -> 0..1            // song.swing x track.swing
swingDelaySteps(song, trackId, defs) -> steps    // how late that track's off 16ths are: effectiveSwing x defs.limits.swingMaxSteps
swingPosition(pos, delaySteps) -> pos            // where a position (in steps, with fractions) lands with swing; the engine uses this same function
rowLengthSteps(pattern, pitch) -> steps          // the row's real loop length: its own when set and shorter than the pattern, else pattern.lengthSteps
hasRowLength(pattern, pitch) -> boolean          // true when a length is stored for that row, even one that changes nothing
repeatHitLength(lengthTicks, repeat, index) -> ticks   // how long hit `index` (0..repeat-1) of a roll lasts
```

**What the engine does with them**

- **Swing.** Steps come in pairs. The first of a pair (an even song step) stays put; the second (the off 16th) is late by `effective swing x defs.limits.swingMaxSteps` (`data/limits.json`, 0.3333: at full swing the off 16th sits on the last triplet of the pair). Anything between moves in proportion: the delay grows in a straight line from 0 at the on 16th to the full delay at the off 16th and shrinks back to 0 at the next on 16th. So a 1/32 note before the off 16th is half as late, triplets and shifted notes keep their order, and note ends move by the same rule. Pairs are counted in song steps (not from the pattern start), so every track swings on the same grid.
- **Chance.** Rolled once each time the note comes round (each pattern pass, each turn of its row). The roll is not random: `chanceRoll(noteId, tick)` in `engine/seq/sequencer.js` works it out from the note's id and the song position in ticks where the note lands before swing (in clip mode: the clip's `atStep` + passes; in song mode: the placement's start + passes). The note plays when the roll is under its chance. So all PCs in a room, a second listen from the same place, and every WAV export get the same hits. In a looped stretch of the song every time round is the same. All hits of a roll share one roll.
- **Repeat.** `repeat` hits, the first on the note's start, the rest every `24 / repeat` ticks, all inside one step. Drums: that many hits at the note's velocity. Synth: the same key again; each hit lasts until the next (or as long as the note if that is shorter), the last takes what is left of the note. Swing moves each hit.
- **Row length.** In each pass of the pattern, a row with its own length R plays its notes at `start`, `start + R`, `start + 2R`, ... up to the end of the pattern pass, then starts again with the pattern. Notes of that row at or past step R do not play (they stay in the song). A stored length as long as the pattern or longer changes nothing (and comes back into use if the pattern is made longer). On a synth, a note of such a row ends at the latest when it comes round again.
- **Small shifts and finer steps** need no fields: a note's `start` is in ticks (24 to a step) and is played on its sample (to within one sample) wherever it is. 1/32 steps are 12 ticks, 16th triplets 16 ticks, 32nd triplets 8 ticks. A screen finds a note's step with `Math.floor(start / TICKS_PER_STEP)` and its shift with `start % TICKS_PER_STEP`. A shift is set with `noteSet { start }`.

**Versions.** Song format 2 (`FORMAT` in `song/song.js`). Net `PROTOCOL` 2. A file or a host's song of format 1 is upgraded by `cleanSong`; the old swing number (how late, in steps) is divided by `swingMaxSteps`, so it is exactly as late as before (old values over a third of a step, which no screen could set, become full swing).

**Checks.** `tools/song-check.html` group 10 and `tools/engine-check.html` groups "Sequencer features" (the sequencer run without sound, `tools/enginecheck/seqcheck.js`) and "Sequencer features (sound)".

## Playlist features (song format 3: blocks trimmed from the left, block names and colours, markers)

Everything here is in the song, travels as edits and undoes like every other edit. An old song has none of these fields; on opening, each gets the value that changes nothing.

**Fields**

| Where | Field | Range | Default | Meaning |
|---|---|---|---|---|
| `placement.offsetSteps` | whole number | 0..`MAX_PATTERN_STEPS` - 1 | 0 | the step of its pattern the block starts playing from (a block trimmed from the left). The pattern still loops at its own length inside the block. A value longer than the pattern is kept and counts round the loop |
| `placement.lengthSteps` | whole number | 1..`MAX_SONG_STEPS` | the pattern's length | unchanged in the song, new in meaning: a block may be shorter than its pattern and shorter than a bar (it then plays only that part) |
| `placement.name` | text | up to 64 characters | `''` | the block's own name; `''` means show the pattern's number or name |
| `placement.color` | whole number | -1..11 | -1 | the block's own colour; -1 means the track's colour |
| `song.markers` | `{ [id]: { id, step, name } }` | step whole 0..`MAX_SONG_STEPS`, name up to 64 characters, at most `MAX_MARKERS` (256) | `{}` | named places on the timeline. They belong to the song, not to a track |

Defaults as constants in `song/song.js`: `DEFAULTS.placementOffset`, `DEFAULTS.placementName`, `DEFAULTS.placementColor`, `DEFAULTS.markerName`.

**Edits** (out-of-range numbers are clamped and rounded, a wrong type makes the edit invalid)

| Edit | Payload | Undo |
|---|---|---|
| new block | `{ op: 'placeAdd', placement: { id, patternId, startStep, lengthSteps?, offsetSteps?, name?, color? } }` | `placeRemove` |
| move, stretch, trim, rename, recolour | `{ op: 'placeSet', placementId, changes: { startStep?, lengthSteps?, offsetSteps?, patternId?, name?, color? } }` (at least one) | `placeSet` with the old values |
| another pattern for a block | `placeSet` with `patternId`: an existing pattern of the block's own track, else the edit is invalid. Start, length and offset stay as they are | `placeSet` with the old pattern |
| markers | `{ op: 'markerAdd', marker: { id, step, name? } }`, `{ op: 'markerRemove', markerId }`, `{ op: 'markerSet', markerId, changes: { step?, name? } }` | `markerRemove`, `markerAdd`, `markerSet` with the old values |

`patternRestore` and `trackRestore` carry the new placement fields inside their placements. Edits asked with the same `gesture` are one undo step, as everywhere (a dragged edge that changes `startStep`, `lengthSteps` and `offsetSteps` together, a dragged marker). Neither `placeSet` nor `markerSet` is a "knob" edit: on the network every step of a drag is sent. An edit never checks that blocks of one track do not overlap; that is the screens' job.

How the usual moves are written:

- **Trim from the left by d steps** (d may be negative to open it up again): `startStep + d`, `lengthSteps - d`, `offsetSteps = (offsetSteps + d) mod pattern.lengthSteps`.
- **Trim from the right**: `lengthSteps` only.
- **Split c steps in**: a batch of `placeSet { lengthSteps: c }` on the block and `placeAdd` of a new block at `startStep + c` with `lengthSteps - c` and `offsetSteps + c` (same pattern, name and colour).
- **Its own copy**: a batch of `patternAdd` (a copy of the pattern under a new id) and `placeSet { patternId }`.

**Helpers for the screens** (`song/song.js`, pure)

```
placementOffset(placement) -> steps                                   // 0 for a placement without the field
placementPatternStep(placement, patternLengthSteps, songStep) -> step // where inside its pattern the block is at a song step
```

**What the engine does with them** (song mode and WAV export; clips are not placements and are untouched)

- A placement's pattern is lined up to `startStep - offsetSteps`: at song step s the pattern position is `(s - startStep + offsetSteps) mod pattern.lengthSteps`. Row lengths, repeats, chance (rolled from the note's id and the song tick, as before) and swing (counted in song steps, as before) all work from that line-up, so two blocks made by splitting one play exactly what the unsplit block played.
- Only hits from the placement's own start up to its own end play. A note whose place before swing is earlier than `startStep` does not sound, nor do its later repeats: a note cut by the left edge is silent, it is not started late. A note still sounding at the block's end is ended there (as before). So a cut through a held synth note ends the note at the cut, and the right part does not start it again.
- A placement without `offsetSteps` plays exactly as before.

**Versions.** (As written for format 3; now song format 4 and net `PROTOCOL` 4, see "The song" at the top.) Song format 3 (`FORMAT` in `song/song.js`). Net `PROTOCOL` 3. `UPGRADES[2]` only sets the format number: every new field gets its default when `cleanSong` rebuilds the song. `cleanSong` leaves out a bad offset, name or colour (the block keeps its place and gets the default) and drops markers without a usable step.

**Checks.** (Format 4: the replay fixture was recorded again from an empty song, 142 edits; song-check has the new groups 8c "Several players in shared patterns" and 9b "The full song survives clean + validate"; engine-check has `sharedseq.js` and `sharedsound.js` for shared patterns and lanes, and its old-song check now proves an old song is refused and the same music as a format 4 song still gives the recorded sound; `tools/play-check.html` drives the real game.) `tools/song-check.html` group 11 (and new cases in groups 1 and 2; the replay fixture `recorded.json` was recorded again for format 3) and `tools/engine-check.html` group "Playlist features" (`checkPlaylistFeatures` in `tools/enginecheck/seqcheck.js`, the sequencer run without sound).

**The screens** (`appPlaylist.js`, `view/playlistPane.js`, `view/playlistMenu.js`, `input/surfaces/playlist.js`; the clips in `appMix.js` and `view/clipsPane.js`)

- The no-overlap rule lives in `appPlaylist.js`, because the edits do not check it: a move that would land on another block of its track stops at the nearest free place on the way back, an edge stops at its neighbour, painting cuts a new block short at the next one, paste and duplicate leave out blocks without room and say so. (Two friends moving blocks at the very same moment can still make an overlap: nothing on one PC can see that coming.)
- What is this player's own and never in the song: the picked blocks, the tool and the snap (today the six tools and the snap menu of item 95, "The playlist now"; blocks sit on whole 16th steps), zoom and scroll (`uiState.playlist`); when a pressed clip starts (now, beat, bar, 2 or 4 bars) and the clip grid's cursor (`uiState.clips`). The piano roll's own are in `uiState.roll` (tool, snap, key and scale, chord, zoom).
- A clip's start is worked out by the asker from the song position, as a multiple of the start choice counted from the start of the song, and sent as the launch's `atStep`, so every PC lands on the same step.
- Pattern mode can start part way into the pattern: `uiState.patternFrom` (a click on the piano roll's ruler). The clips are then launched that many steps before the play start (`appPatterns.js` `playToggle`, `playFrom`).

## Added for the mixer and effects round

No new song fields and no format change: everything below is new effect params (data), one more use of `Effect.link`, more in the meter, and screens.

**Effect params added** (`data/effectParams.json`). Each default changes nothing, so a song from before them sounds the same; `cleanSong` and `fxAdd` fill them in. `tools/engine-check.html` renders an old-format song and compares it bit for bit with a recording made before they existed (`tools/enginecheck/oldsong.js`, `oldsong.recorded.json`: never re-record that file to make a failing check pass).

| Type | Param | Range | Default | Meaning |
|---|---|---|---|---|
| `eq` | `lowWidth`, `highWidth` | 0.4..3 | 1 | how wide the slope of the low and high band is (1 = the plain shelf, under 1 steeper with a small bump, over 1 gentler) |
| `eq`, `pump`, `utility` | `mix` | 0..1 | 1 | how much of the effect is heard (every type has a `mix` now) |
| `compressor` | `knee` | 0..24 dB | 6 | width of the soft knee |
| `reverb` | `lowCut`, `highCut` | 20..2000 Hz, 1000..20000 Hz | 20, 20000 | 12 dB per octave cuts on the reverb alone; at the end of their range they are not run |
| `utility` | `mono`, `invertL`, `invertR`, `swap` | toggles | 0 | applied in this order: swap left and right, invert, width (mono = width 0), gain, pan |

An effect type may also carry `short` (a name of at most 7 letters for a mixer strip): `Defs.effects.types[id].short`, the full name when the data gives none.

**Effect.link, second use.** A `compressor` with a link listens to that track's level instead of its own sound (a sidechain), exactly like a linked `pump`: `fxSet` key `link`, `''` = itself. Both hear the linked track after its effects and before its fader, mute and solo, one small block (32 samples) late.

**Meter, added fields** (`engine/messages.js`): `tracksL` and `tracksR` (`{[trackId]: peak}`, after the fader and the pan; `tracks` stays the louder of the two), and `gr` (`{[fxId]: smallest gain since the last meter}` for every compressor, limiter and soft clipper in every chain, 1 = not turning down). `limit` (the master limiter's smallest gain) was already there; the mixer now shows it.

**Shared maths.** `input/fxMath.js` is pure maths a screen may import, like `input/paramMath.js`: the EQ picture (`eqShape`, `eqCurveDb`, `eqFreqPos`) and `reductionDb`. The engine keeps its own copy of the shelf and bell formulas (`engine/dsp/fx/common.js`); engine-check measures the engine's EQ against `eqCurveDb`, so the picture cannot drift from the sound unnoticed.

*Changed by stage 2b (last section): the strips are mixer tracks now, not instruments; strips are no longer moved or dragged, an instrument's effect is no longer dropped on a strip, and the master's rack became its slots.*

**Screens and actions.** `appMixer.js` (root) holds what the mixer's and the racks' actions mean; `appMix.js` hands every action to it first and keeps the clips. Its header is the reference. In short:

- Solo: a click on S solos that track alone (a `batch` of `trackSet`, one undo step), a click on a lit S takes it out, Ctrl + click adds or removes one. The input layer sends the held keys with a toggle click (`paramChange.mods`).
- Keys (`data/keymap.json`): Shift+M mute, Shift+S solo alone, Alt+Shift+S add to the solos (all on the picked track), Shift+U every solo off.
- Strips: the picked strip is the picked track's (`shownChain` in `view/mixerPane.js`), or the master's after a click on it. Rename, colour and move from the strip's menu; a strip dragged by its name is a `trackMove`.
- Effects: duplicate, copy, paste and "copy to track" are `fxAdd` with a new id; an effect dropped on another strip is a `batch` of `fxAdd` and `fxRemove` (Ctrl: only the `fxAdd`). A copy drops a link its new chain cannot have.
- Dragging list items (`input/pointer.js`): an `itemDrag` may also be over a zone (`data-item-zone` naming the group's kind, `data-zone-id`), and `itemDrop` then carries `{ index: -1, zone, copy }`.
- uiState: `stripMenu`, `stripRenaming`, `fxMenu`, `fxClip`, `fxFocus`.

**Checks.** `tools/engine-check.html` group "Mixer and effects" (`tools/enginecheck/mixcheck.js`), `tools/song-check.html` group 12 (`tools/songcheck/mixchecks.js`: the data, and the mixer's actions driven without a screen).

## Added for the synth and drum round

Everything here defaults to "off, as it was": a song, preset or kit without these fields and params sounds exactly as before. `tools/enginecheck/soundprint.js` proves it on every engine check (93 renders against fingerprints of the old code: each preset and kit alone, each preset with the same key hit again, each preset and kit through the whole sound thread).

**Song (inside format 3, protocol 3).**

| Where | Field | Values | Default | Meaning |
|---|---|---|---|---|
| `Mod` | `curve` | -1..1 | 0 | bends the source before it is used |
| `Mod` | `via` | a source id or `''` | `''` | a second source whose value (0..1) scales the route |
| `Mod` | `way` | `''`, `'one'`, `'two'` | `''` | `''` = as the source gives it; one way = only one way from the knob; two ways = both |
| `Track` | `padNames` | `{ [padId]: name }` | `{}` | drums: names the player gave pads. A pad not in it shows the name of the drum it plays |

Edits: `modAdd` takes the three fields; `modSet` takes the keys `curve`, `via`, `way`; `padName { trackId, pad, name }` (`''` clears, undo is `padName` with the old name); `patchLoad` on a drum track takes `padNames` (a kit's own, left out = none). `cleanSong` carries all of them. Helpers in `song/song.js`: `padTypeOf(track, defs, index)`, `padTypeName(track, defs, index)`.

**Defs.** `ParamDef.hint` (a plain explanation, the control's tooltip). `Defs.synth.filterExtraNames` (what a filter's extra knob is called per type), `Defs.synth.lfoShapes` (`data/lfoShapes.json`), `Defs.synth.randomize` (`data/randomize.json`), `Defs.drums.labels` (what tone, snap, color and sweep are called on each drum, `data/drumParams.json` `padLabels`). A drum pad param may say `"choices": "pads"`, `"padDefault": "index"` or `"padDefaults": { padId: n }`. A kit preset may carry `padNames`.

**Synth params added** (`data/synthParams.json`; the engine reads them through `engine/dsp/slots.js`, all optional there):
- per oscillator: `uniMode` (Even, Octaves, Fifths, Major, Minor), `uniRange`, `uniBias`, four more `warp` choices (Pinch, Steps, Sine fold, Drive), `warp2` + `warp2Amt` (a second warp after the first), `ringMode` (Off, Ring, AM) + `ringFrom` + `ringAmt`;
- per filter: five more types (Peak, Low shelf, High shelf, Phaser, Formant) and `extra` (-1..1: gain, phaser spread or vowel);
- per envelope: `loop`; per LFO: `shared` (one LFO for all notes);
- two random sources, groups `rnd1`, `rnd2`: `kind` (Steps, Smooth, Orbit, Drift), `sync`, `beats`, `each` (Each note / All notes), `rate`; sources `rnd1`, `rnd2`, and `rand2` (a second value per note);
- voice: `glideMode` (Always / Overlap), `glideCurve`, `ampEnv` (which envelope shapes the volume), `quality` (Draft, Normal, High: how many times the rate a warped oscillator runs at: 1, 2, 4).

**Drum params added** (per pad, `data/drumParams.json`): `type` (which drum the pad plays), `drive`, `sweep` + `sweepTime`, `group` + `cuts` + `selfCut` (choke groups; the old fixed rule is the default: the closed hat cuts group 1, the open hat is in group 1), `velPitch`, `velDecay`, `velTone`.

**Voices that make room.** A synth voice stolen because the track ran out of voices fades on a soft S-curve; every other fade (the same key hit again, stop, a removed track) is the straight line it always was. A drum hit that has to make room fades on a spare voice (`tuning.json` `drums.spareVoices`) instead of being restarted in place.

**The meter** also carries `scope`: the newest 2048 samples of the watched track (left and right mixed, after its effects), for the scope on its panel.

**Screens.** `view/synth/warpMath.js`, `filterMath.js` and `modMath.js` are the screens' copies of engine formulas (the screens may not import the engine); the engine check compares them with the real oscillator and filter. `view/synth/synth.css` holds the panels' styles, with theme values in the groups "Synth panel" and "Drum panel". `appSynth.js` turns the panels' own actions into edits; what is only this player's (favourites, own LFO shapes, the order of the modulation list, A / B) lives in `uiState.synthUi` and, for favourites and own shapes, in the settings save entry. Input: text fields with `data-live` report on every keystroke; the surface `envShape` bends envelope parts; a modulation chip held over a control that takes none reports `over.no`.

## Added for the synth window round (layout and hand habits; no song, engine or data change)

Nothing here is new in the song or the sound: the same params, edits and presets, shown and handled differently. Song format 3 and protocol 3 stay.

**The window** (`view/instrumentPanel.js`). Bar, main part, foot strip, hint line. A synth shows `view/synth/synthPanel.js`: five pages (Sound, Mix, Effects, Routes, Setup) and, under every page, the modulation band. It sits in a floating window (see "Added for the floating windows round") that is moved, resized and maximised like any other. The workspace lends it its piano strip (`inst.pianoSlot`) while it shows the picked track and the Keyboard window is closed, so there is one keyboard. It folds by its own size, in rem (the classes are listed in the header of `view/instrumentPanel.js`).

**The parts** (`view/synth/`): `binder.js` (every control of the window is made here, so a param shown on two pages stays in step and all controls share the same hand habits), `soundPage.js`, `mixPage.js`, `fxPage.js` (a chain list beside `view/fxRack.js`, which is not changed), `modArea.js` (the Routes table), `setupPage.js`, `modBand.js`, `controlMenu.js` (the control menu and the block menu), `paramInfo.js` (what a control is, from its scope and param: used by the hint line, the menus and `appSynth.js`).

**New actions** (`input/actions.js`; the header of `input/input.js` says what the devices do): `controlHover`, `controlMenu`, `controlType`, `controlDo`, `controlTyped`, `blockMenu`, `blockDo`, `synthFold`, `synthMax` (key F), `bandTab`, `modOnOff`, `setupSet`. `appSynth.js` handles all of them.

- A right click on a control inside an element with `data-control-menu` sends `controlMenu`. The instrument window marks itself so; other panes can opt in the same way.
- Ctrl + click on a knob, fader, number box or choice sends its default, everywhere in the game.
- Alt + drag on a knob or fader drags the route part it carries (scope `mod:<trackId>`): one `modSet amount` gesture.
- A modulation source may now be dropped on a fader that takes modulation, as on a knob.
- `input/paramText.js` reads a typed value with its unit (the other way round from `view/widgets/format.js`).
- `startInput(root, onAction, { prefs })`: `prefs()` gives this player's habits; `doubleClick: 'type'` makes a double-click on a knob ask for a typed value instead of resetting it.

**What each tool is in edits.** Typing, reset and paste are one `paramSet` (or the edit of that control's scope). "Modulate with" is a `modAdd`. A block's Paste, Swap and Start again are one `batch` of `paramSet` (and, when routes are taken along, `modAdd`, `modRemove`, `modSet target`), so each is one undo step and travels like any other edit. A route switched off is a `modSet on false` (batch 5a; before that it was a depth of 0 remembered on one PC).

**This player's own.** `uiState.synthUi` gained the page, the open zone of the folded band, the folded blocks, full size, the open menus, the copied block and value, what is under the pointer. The settings save entry gained `doubleClick` and `blockRoutes`.

**Looks.** Theme groups "Synth window" and "Knob shape"; `view/THEMES.md` lists them and says where a theme's own knob art would go (`view/widgets/knobCap.js`).

*Changed by the floating windows round (next section):* `uiState.synthUi.max` and the action `instrumentDock` are gone; `synthMax` (F) maximises the window through the window manager.

## Added for the floating windows round (the workspace; no song, engine, net or data-format change)

The docked workspace is gone (its code is kept in `archive/docked-layout/`). The workspace is a desk of free floating windows. Everything here is each player's own screen: nothing is in the song, nothing is sent to friends. Song format 3 and protocol 3 stay.

**What is where on screen** (`view/workspace.js`, its header says why):

- Fixed: the top bar; one column at the left (the sound browser; the Browser button or Alt+B hides it; until item 56 the track list sat above the sounds); the instrument tray along the bottom.
- Floating, on the desk: Playlist, Sequencer, Piano roll, Mixer, Keyboard, and up to `maxInstruments` instrument windows.
- One piano strip only: in the foot of the picked track's instrument window, or in the Keyboard window while that is open.

**The window manager** (`windows.js`, root). One module holds the rules and the state; it has no DOM and reads no device. The state is `uiState.win` (`WinState`): the desk's size, every window's place, size, shown, maximised, the pile from back to front, the snap guides, the size class, and the instrument windows. Its interface:

```
createWindowManager({ config, state }) -> wm          config: data/layouts.json, state: uiState.win
wm.register(def)                 a window (all lines of config.windows are registered at start)
wm.show(id) / wm.hide(id)        show also brings it to the front
wm.toggle(id)                    hidden -> shown and in front; shown but behind -> in front; in front -> hidden
wm.front(id)                     bring to the front
wm.place(id, {x, y, w, h})       CSS px on the desk; kept on the desk and over its smallest size
wm.maximise(id, on?)             the whole workspace under the top bar (the tray stays), or back
wm.list()                        every window back to front: {id, title, x, y, w, h, shown, max, front}
wm.snapshot(browser?) -> Snapshot      save a layout: places as shares (0..1) of the desk, shown, max, the pile
wm.apply(snapshot, { tiled? })         load a layout. wm.builtin(id) gives a built-in one for the size class
wm.setArea({w, h, rem, edge})    the desk changed size: every window keeps its share of it (worked out from
                                 the place it was last given, so nothing drifts) and is pulled back onto it;
                                 edge: the px a frame's edges take, measured by view/windowArea.js
wm.shape(id)                     the shape a window keeps while it is resized ({ratio, pad}), or null
wm.dragStart(id, 'move'|'resize', edge) / wm.dragBy(dx, dy, free) / wm.dragEnd(cancel)
wm.cascade() / wm.gather()       tile helpers
wm.inst.open(trackId) / picked(trackId) / shrink(winId) / close(winId) / pin(winId) / winOf / trackOf / seed / prune / reset / adopt
```

Rules it keeps: a window never leaves the desk; never under its smallest size (`min`, in rem, in `data/layouts.json`); an instrument window showing a synth or a sampler keeps the panel's shape while it is resized (item 50, below); moving and resizing snap to the desk's edges and to other windows' edges with the layout gap between them (`gap`, `snap`), unless `free` (Alt); the snap lines that caught are in `state.guides`. The pure helpers `frontWindow(state)`, `instWindowOf(state, trackId)` and `sizeClass(config, room)` are for views and glue.

**Instruments.** Instrument windows have the ids `instrument`, `instrument2`, ... `state.inst.slots[winId] = { trackId, pinned }` says which window shows which track; `bars` are the tracks with a bar in the tray; `rects` where each track's window last was. Picking a track while an instrument window is open swaps the open, unpinned window over to it (the old track gets a bar; the window moves to where the picked track's window last was). A pinned window keeps its track, so the picked track opens in another window. A press in an instrument window picks its track first (`winFront`), so everything done in a window is done to its own track. The sound thread watches only the picked track (`engine.watch`): another open instrument window shows its level meter but not its scope and moving modulation dots.

**Layouts** (`appWindows.js`, kept in the one settings save entry, `save.js` `layouts`): `current[class]` is the layout as it was left, per size class of the browser window (`classes` in `data/layouts.json`: s, m, l, xl); `own` are the player's named layouts; `last[class]` what the Layout menu ticks. Built-in layouts are data (`layouts` in `data/layouts.json`, a tiling per size class). The size class is picked when the workspace opens and when a built-in layout is picked, never during a live browser resize: a resize only scales every window by its share of the desk (`wm.setArea`; a window with the panel's shape keeps it) and keeps it on the desk, so no layout swaps, no window closes, no instrument is forgotten, and growing back puts every window where it was. A built-in layout picked on a low or narrow desk moves the lines between its cells so each window gets at least its smallest size (`settleCells`). Checked by `tools/resize-check.html`.

**The frames** (`view/windowArea.js`) draw `uiState.win` and nothing else; only what changed is written, so a moved window touches one frame. A frame carries the marks the input layer reads: `data-win` (a press inside brings it to the front), `data-win-move` (the title bar), `data-win-edge` (the eight resize bands). A frame must never get a transform, a filter, `contain` or `overflow: hidden`: the panes' menus are fixed to the screen.

**What a pane is** (so a second way of working can use the same panes, open item 33). A pane's inside does not know what frame it sits in:

```
pane = { el, tools?: HTMLElement[], surfaces?: Surface[], update(song, ui, ...) }
```

It is given a box (its `el` is put in a frame's body, its `tools` in the frame's tool row or title bar) and fills it. When the box changes size, the workspace calls the pane's own `update` (view/workspace.js `layout()` gets the list of resized windows from `area.apply`), and canvases watch their own boxes (`createSharpCanvas`). A pane never reads the window state, except the instrument panel's header, which shows its own pin and maximise state (`setWin(id)`), and is told its track with `setTrack(id)`. A docked frame would give the same panes the same three things: a box, the tools' place, a call when the size changed.

**Actions** (`input/actions.js`; the header of `input/input.js` says what the devices do; `appWindows.js` handles them): `paneToggle { id }` (the top bar buttons and Alt+1..7, Alt+B), `winFront`, `winMove`, `winResize`, `winMax`, `winClose`, `winShrink`, `winPin`, `instBar`, `instrumentOpen`, `synthMax` (F), `layoutApply`, `layoutDraft`, `layoutSave`, `layoutRenameStart`, `layoutRename`, `layoutRemove`, `layoutReset`, `winTile`. Gone: `instrumentDock`, `paneResize`. A shortcut in `data/keymap.json` may carry `fields` for its action.

**uiState.** `win` (above); `panes` (the shown window ids) and `instOpen` are copies kept by `appWindows.js` for code that only asks whether a window shows; `ownLayouts`, `layoutDraft`, `layoutRenaming` for the Layout menu. Gone: `paneSize`, `instMode`.

**Debug.** `GAME.debug.windows`: `list()`, `state()`, `place(id, rect)`, `show`, `hide`, `front`, `toggle`, `max`, `layout(id)`, `instrument(trackId)`, `manager`.

**Looks.** Theme group "Windows" (`desk-`, `win-`, `tray-`, `traybar-`, `side-`); `view/windows.css`; `view/THEMES.md` has a section on it.

**Pictures.** `tools/shots.html?view=NAME&w=W&h=H` (the views are listed in the file): the default layout, each built-in layout, the floating and the compared instruments, each window alone, the synth pages.

## Added for stage 1b (the pattern windows; no song, engine, net or data-format change)

The sequencer, playlist, piano roll and top bar were rebuilt on song format 4. Nothing here is new in the song or the sound: the same edits, shown and handled the FL way. Sections further up that describe these windows for formats 2 and 3 still hold for notes, steps, blocks, markers and tools, with the changes below.

**One picked pattern.** `uiState.patternId` (with its number `uiState.pattern`) is the one picked pattern, each player's own. It changes in one place only, `pickPattern(id)` in `appPatterns.js`, whoever asks: the top bar's picker (arrows, list, +), a click in the playlist's pattern list, a plain press on a block of the playlist, a new or duplicated pattern. Everything draws from it: the picker, the pattern list, the sequencer, the piano roll, and the titles of their windows. `syncPicked` keeps it right after every song change (the picked pattern stays picked when others are added, removed or moved; when it is deleted, the pattern at its number is picked). A song keeps at least one pattern (deleting the last one leaves a fresh empty one, one undo step).

**The windows.**

| Window | What it shows | Files |
|---|---|---|
| Top bar | The pattern picker: the picked pattern's name, arrows, a list that drops down, + (a new empty pattern, picked at once). Right click on the name: the pattern's menu | `view/patternList.js` (`createPatternPicker`), `view/patterns.css` |
| Playlist | At the left the pattern list (pick, drag to reorder, right click or the small button for the menu: name, colour, move, duplicate, delete; a ring marks an empty pattern, a filled dot one with notes). Beside it the free lanes, "Track 1" to "Track 32" (`limits.maxLanes`). A click puts the picked pattern on a lane (an empty one too); blocks move in time and between lanes, resize at both ends, split, duplicate, are renamed and recoloured. A block shows its pattern's name and a picture of every instrument in it; blocks of the picked pattern have a bright top line | `view/playlistPane.js`, `view/patternList.js` (`createPatternList`), `appPlaylist.js`, `input/surfaces/playlist.js` |
| Sequencer | A line for every instrument of the song, for the picked pattern: light (mute), solo, volume and pan knobs, the name (a click opens the instrument), a piano roll button, a menu. A line shows step buttons while that instrument's part holds only plain steps, else a picture of its notes (a click opens the piano roll). A drum kit opens into a row per drum and folds to one line. The last line adds an instrument and takes dropped sounds | `view/sequencerPane.js`, `view/seqMenu.js`, `appSeq.js`, `input/surfaces/sequencer.js` |
| Piano roll | One instrument inside the picked pattern. Its head has an instrument box (arrows and a list: switching selects that instrument) and the pattern's name. Ghosts: the other instruments of the same pattern | `view/pianoRollPane.js`, `appRoll.js` |

**Helpers** (`view/patterns.js`, pure): `patternName`, `patternTint` / `patternToken` (a pattern's colour for stylesheets and for canvases), `partsWithNotes`, `blocksOf`, `synthLine(part)` (steps or picture for a synth's own line, and the key its steps play), `playingStep(song, meter, patternId)` (where a pattern is while it sounds, in Pattern and in Song mode; the sequencer's and the piano roll's play markers use it), `drawPatternPicture` (every instrument of a pattern, each in a band of its own colour).

**Actions** (`input/actions.js`; the header of `input/input.js` lists the fields). New: `patternPick { id }`, `patternNew`, `patternMenu { id, from }`, `patternName`, `patternColor`, `patternTool { tool: 'duplicate'|'up'|'down'|'delete', id }`, `placePick { id }` (a press on a block). Changed: `placePaint { lane, step }` (was `trackId`), `placeMove { origin, dStep, dLane }` (origins carry `lane`), `soundDrop { sound, zone }` where zone may be `'seq:<trackId>'`, the playlist's hover target and `PlaylistHit` carry `lane` instead of `trackId`. Gone: `paintAllToggle`. A pattern dragged in the pattern list is an `itemDrag` / `itemDrop` of the group `'patterns'`. The piano roll's instrument box is `paramChange` with scope `'roll'`, param `'track'`.

**Sounds dropped on the sequencer** (`app.js` `soundDrop`, `replaceSound`). While a sound is dragged, each instrument's rows in the sequencer are a drop zone `seq:<trackId>` (a layer that takes the pointer only during the drag) and the pane lights the line the sound would land on. Dropped on an instrument of the same kind: one `patchLoad` (in a batch with `trackSet name` when the instrument was still called after its sound), one undo step. Anywhere else in the sequencer, or on an instrument of the other kind: a new instrument.

**Rules the screens keep** (the edits do not check them): two blocks on one lane never overlap (as before, now per lane; a move tries the lane it was dragged to first, then lane by lane back). The same pattern may lie over itself on any lanes (item 73: no refusal any more); only the highest lane plays the overlap, and the lower block's quiet part is dimmed and hatched (it was a refusal note and a "2x" mark before).

**uiState.** New: `patMenu` (the open pattern menu: `{ id, from }`), `roll.fit` (a span of keys the piano roll shows in the middle of the rows it really has, until the player scrolls: `rollTopRow` works the top row out from it). Changed: `playlist.hover.lane` (was `trackId`), `playlist.scrollY` and `rowH` count lanes, `roll.ghosts` starts on. Gone: `playlist.paintAll`. New patterns take their colours in turn from `PATTERN_COLOR_ORDER` (`appPatterns.js`).

**Looks.** Theme group "Patterns" and new `seq-`, `pl-` and `roll-ghost-` values; `view/THEMES.md` has a section on them. The 14 `clips-` values were taken out of the theme (written down in `archive/clip-grid/README.md`).

**Kept free for the next stage.** Every instrument's line in the sequencer has an empty place for a mixer track number between the pan knob and the name (`.seq-mix-slot`, as wide as the theme value `seq-mix-slot-w`). *Filled in stage 2b: the mixer number box (next section).*

**Checks and pictures.** `tools/play-check.html` drives the links on the real screens with pointer events (33 checks). `tools/shots.html` has views for the pattern windows on a small song: `song-default`, `song-arrange`, `song-beat`, `seq-song`, `seq-pattern2`, `seq-folded`, `seq-menu`, `seq-drop-onto`, `seq-drop-new`, `playlist-song`, `pattern-list`, `pianoroll-ghosts`, `pianoroll-drums`, `picker-open`, `picker-menu`.

## Added for stage 2b (the mixer's screens; no song, engine, net or data-format change)

The screens for song format 5's mixer (stage 2a put it into the song and the sound). Jon works the FL Studio way: instruments are given a mixer track by number, the mixer track's slots run top to bottom. Our names, looks and layout are our own.

**The Mixer window** (`view/mixerPane.js`). Left to right: a tall meter for the picked strip, the master, then the 16 numbered mixer tracks, always all there; the tall meter and the master stay in view when the strips scroll sideways. Since item 54 a strip is skinny, top to bottom: its number; its name written on its side (read from the bottom up; no name: "Mixer track N", faint) with a thin stereo meter beside it (`mixL` / `mixR` of the meter by mixer number); one light (mute and solo: a click mutes, a right click or Ctrl + click solos, Shift with it adds to the solos; the master's light only mutes); a pan knob; the strip fader (`view/widgets/fader.js` variant `strip`: a cap on a thin line); ten small marks for its slots. The master has the limiter's sign beside its meter. A double-click on the name, or a right click on the strip (away from the light), opens its menu: a name field and its colour. The tall meter shows the picked strip's level (or the one whose fader or pan is being dragged) with dB numbers beside it, its number in its colour, and its fader level and pan as numbers. Who plays into a strip shows above the slots of the picked strip, and in every strip's hover hint. A strip nothing plays into is drawn faint. A click picks a strip; "Solo off" clears instrument and mixer solos in one undo step.

**The slots** (`view/slotColumn.js`), beside the strips, for the picked strip: 10 numbered places, empty ones on show, a line with an arrow and words saying the sound runs top to bottom, then to the fader. An empty slot: a click opens the list of effect types. A full slot: name (a click shows its controls; drag it onto another slot to move or swap, onto another strip to move it there, Ctrl: copy), a small "how much" knob (the slot's `mix`), an on light, a menu (replace, remove, move up, move down; also a right click). The picked slot's controls are `createFxBody` from `view/fxRack.js` (the same controls as an instrument's effect), under the column in a narrow mixer and beside it in a wide one (a container query on `.mixer`). A pump or compressor in a slot follows another mixer track: its choice lists the numbered mixer tracks except its own.

**The mixer number box** (`view/mixRoute.js` `createMixBox`) on every instrument's line in the sequencer (`.seq-mix-slot`) and in the instrument window's bar, next to the synth's volume. It is a control with scope `'track:<id>'`, param `'mixer'`, kind `choice` (whole steps, 0..`limits.mixerTracks`; "M" = 0): drag up / down, wheel, click and type (`data-zero`: "m" means 0), Ctrl + click back to the master, Alt + click shows its strip in the mixer (`data-alt-action`). Its menu (`createRouteMenu`, fixed to the screen, so the one in the scaled instrument bar opens at the usual size): next free mixer track, show in mixer, every mixer track with the instruments already on it. Picking an instrument picks its mixer track in the mixer (`app.js` `select`), as FL Studio does. The synth's Effects page and a drum kit's rack end with one line (`createMixNote`): these are the instrument's own effects, its mixer track's slots come after, with a "Show in mixer" button.

**Scopes** (`app.js` paramChange, current, redrawControl; `view/synth/paramInfo.js`): `'mix:<n>'` a strip's volume and pan, on the master also `limiter` and `ceiling` (its safety limiter's switch and ceiling knob, shown in the slot column's foot when the master is picked; item 62) (mixSet; its light is the actions `stripLight` / `stripSolo`, appMixer's mute and mixer solo); `'slot:<fxId>'` a slot's `on`, `slotMix` (its mix field; the effect's own Mix knob stays the param `mix`), `link` and its effect's params (mixFxSet, mixFxParam, found by id wherever the effect sits).

**Actions** (`input/actions.js`; `input/input.js` lists the fields): `stripSelect { mixer }`, `stripMenu`, `stripRenameStart`, `stripRename`, `stripColor`, `stripLight { mixer, mods }`, `stripSolo { mixer, mods }` (data-action clicks and data-context right clicks carry the keys held as `mods`), `slotPick`, `slotTypes`, `slotPut`, `slotMenu`, `slotTool`, `slotClose`, `routeMenu { track, from }`, `routeSet { track, mixer | 'free' }`, `mixShow { mixer } | { track }`; slot drags are `itemDrag` / `itemDrop` of the group `'slots:<n>'` (a strip is a zone of kind `slots`). Gone: `stripMove` and dragging strips (mixer tracks keep their numbers). Every slot edit names the effect by `fxId`.

**uiState.** `mixerSel` is a mixer number now (0 = master), `mixerSlot` the slot whose controls show (-1 none), `slotPop` the open type list or slot menu, `routeMenu` the open number box menu, `stripMenu` / `stripRenaming` mixer numbers (-1 none).

**Pure helpers** (`view/mixRoute.js`, used by `appMixer.js` too): `findSlot(song, fxId)`, `slotFollowable(song, n)`, `nextFreeMixer(song)` (the first numbered mixer track nothing plays into and with empty slots; else the first nothing plays into), `playersOf(song, n)`, `mixerColor`, `mixerWords`.

**Looks.** Theme values `mx-` (some new), `slot-`, `route-`; `view/THEMES.md` has a section on them.

**Checks and pictures.** `tools/song-check.html` group 12 drives the new actions without a screen. `tools/play-check.html` adds the mixer links on the real screens (43 checks). `tools/shots.html` views: `mixer-tracks`, `mixer-types`, `mixer-desk`, `seq-mixer`, `seq-route-menu`, `inst-bar`, `inst-route-menu`, `inst-effects`, `inst-drums`.

## Added for stage 3a (the sampler and the sound bank; song format 6, net protocol 6)

Jon asked for two drum-and-sound instruments: a **sampler** (one sound you shape, played across the keys) and a **kit** whose pads can play sounds. Stage 3a is the song, the sound and the checks; stage 3b builds the screens. Our own names and layout: features every sampler has, nothing copied.

**The song** (`song/song.js`, `song/edits.js`, `song/README.md` "The sampler and sounds"). A third kind, `'sampler'`, with `track.sound` (a SoundRef `{ kind: 'builtin', id }` or null) and its params from `data/samplerParams.json`. Drum kits got `track.padSounds` (`{ padId: SoundRef }`). Every track carries both fields (null / {} where they mean nothing). Edits: `trackSet` key `sound`, `padSound`, and `patchLoad` with `sound` / `padSounds`. Helpers: `playsKeys(kind)` (synth or sampler: the screens treat them alike), `isTrackKind`, `soundKey(ref)` ("builtin:kick", the engine's key), `soundLabel`, `defaultSoundRef`. Formats 5 and older are refused with the same sentence as before; `tools/songcheck/recorded.json` is recorded again.

**The sampler's params** (`data/samplerParams.json`; every one has a name and a hint):

| Group | Params |
|---|---|
| play | start, end (shares of the sound), reverse, fade in, fade out (ms, real time), gain (dB), normalise, one shot (plays to the end whatever the note length; never loops) |
| loop | mode (off, forward, back and forth), loop start, loop end, crossfade (share of half the loop; at least `loopMinXfadeMs` always) |
| pitch | root key, coarse (st), fine (ct), follows keys |
| amp (volume envelope) | delay, attack, hold, decay, sustain, release, three bends (the synth's envelope maths) |
| menv (mod envelope) | the same nine, plus to pitch (st), to cutoff (st), to pan, to volume |
| lfo | shape (the built-in LFO shapes of `data/lfoShapes.json`: `"choices": "lfoShapes"`), rate, tempo, length, delay, rise, to pitch, to cutoff, to pan, to volume |
| filter | on, type (Low 12, Low 24, High 12, High 24, Band, Notch, Dirty low, Vowel, Phaser: the synth's own filters, mapped by `filterTypes`), cutoff, resonance, drive, key follow (from the root key) |
| voice | voices (1..32), cuts itself, velocity to volume |

Left out on purpose: pitch bend (the synth has none either), glide, comb and shelf filter types (they need per-voice delay lines or a shape knob), mod routes (the mod envelope and LFO have fixed amounts instead).

**The sound bank** (`engine/dsp/soundBank.js`, in the sound thread). Sounds by key; a `BankSound` is `{ rate, frames, channels, peak, levels }`, `levels[k][channel]` = the sound at rate / 2^k (level 0 is the sound itself). Messages (`engine/messages.js`): page -> thread `soundAdd { key, sound }` (arrays transferred) and `soundForget { key }`; thread -> page `needSounds { keys }`. A track that loads asks for a missing sound once (`bank.want`, from message handlers only); until it arrives notes that need it are silent; the next note after it arrives plays. A voice keeps its own reference, so forgetting a sound never cuts a note. Offline renders get every sound the song and its edits name up front (`processorOptions.sounds`).

**Built-in sounds** (`data/sounds.json`, `engine/sounds/`). No sample files: each is rendered from our own engine, straight from the instrument (no mixer, no effects): every drum type at its defaults plus a long and a short kick and a tight snare (15 drum sounds), and six one-shots from synth presets (bass stab, reese stab, pluck, mallet, pad swell, noise sweep). Fixed rate (`engine.sounds.rate`, 48000), tail cut where it falls silent with a 5 ms fade, scaled to a peak of 0.89, one channel when both sides are equal. Then the levels (`engine/sounds/levels.js`: a centred, Blackman-windowed sinc halving filter, 47 taps, 5 levels). Made lazily in a worker (`engine/sounds/soundWorker.js` via `maker.js`; the page makes them itself if module workers are missing), once per visit, when the sound thread asks or a song starts with them. All 21 take about a quarter of a second on one core (measured on Jon's PC in the engine check). The same samples on every PC that runs the same browser engine (two renders hash the same; `levels.js` `soundHash`). Never sent between players.

**The sampler voice** (`engine/dsp/sampler.js`). Per small block: the envelopes and the LFO move on; the pitch gives the reading speed (`sound.rate / engine rate * 2^(semitones / 12)`, at most `maxStep`), which picks the level read (`levelFor`: the level that brings the step nearest to 1); per sample 4-point Hermite reading, the play range (a reversed note moves forward through a mirrored "play space"), the loop (forward with a crossfade into the stretch after the loop start; back and forth turns at both ends), and fades at every edge (`edgeMs` at the start and before the end point, the crossfade at a loop's jump, `stealFadeMs` for a cut or stolen note, `panicFadeMs` for stop); then the filter on the voice alone; then volume and pan ramped across the block. Every sampler note is `outputDb` (-6 dB) under its sound, about the level of a synth note. A voice that turns into a bad number is dropped and counted in `problems`.

**Kit pads with a bank sound** (`engine/dsp/drums.js` `SampleHit`). A pad in `padSounds` plays its sound as a one-shot with the pad's level, pan, tune (and the kit's), decay (under 1: full level, then a fade to nothing at that share of the sound's length; `padDecayKnee`), drive, velocity to pitch and length, and its choke groups (drum hits and sound hits cut each other alike). A pad without an entry, and a kit with no entries, make exactly the samples they made before.

**Aliasing.** Reading a level at a step of at most about 1.41 keeps nearly everything below the output's top note: the engine check shows a 10 kHz tone played two octaves up at -88 dB against reading the sound itself. What is left: between a step of 1 and 1.41 the sound itself is read, so tones in its top third (above about 17 kHz at 48 kHz) can fold back a little; a level change in the middle of a note (a pitch sweep crossing a level) is a small step in brightness; past 5 levels (5 octaves up) it is not filtered further.

**Cost** (`tools/voice-count.html`, "Measure the sampler"; Jon's PC, silent render). A looped sampler voice: about 0.08 % of the sound core (limit about 1300 voices, safe about 780); with the filter, mod envelope and LFO all working: about 0.13 % (limit about 740, safe about 440). A synth voice costs far more.

**Checks.** `tools/song-check.html` (695): every new edit with undo and redo, refusals, the sampler in the full song through clean + validate, cleanSong dropping unknown sounds. `tools/engine-check.html` group `sampler` (43): every built-in sound made and the same on two renders, 25 recorded fingerprints (`tools/enginecheck/samplerprint.recorded.json`: each param group, every filter type, a kit with pad sounds) plus one through the whole sound thread, no clicks at a note's start, end point, release, loop jump, turn, cut and steal, a held loop sustains, a missing sound is silence and then plays, a 44.1 kHz sound keeps its pitch, the aliasing test, the kit untouched where it has no sounds and choke groups reaching sound hits. Every fingerprint recorded before stage 3a still matches bit for bit. `tools/net-check.html` (40) and `tools/files-check.html` (25) carry a sampler; `tools/play-check.html` (46) adds one with "+ Sampler" and plays it.

**What the windows lacked for stage 3b** (history: built in stage 3b, next section), file by file:
- `view/samplerPanel.js`: a plain list of the params, one panel per group, and the sound's name. It needs the real window: the wave picture (samples from `engine.getSound(defs, id)`, fetched through `app.js` the way `ensureTables` fetches wavetables) with start, end, loop start and loop end markers to drag (a surface in `input/surfaces/`), the envelopes as pictures (`view/widgets/envelope.js` takes the synth's env params; the sampler's have a delay stage), the LFO shape as a picture, a sound picker (the built-in sounds by group), the root key shown on a keyboard, readable value text for the root key (a note name).
- `view/instrumentPanel.js`: the preset bar is shown only for a synth (`isSynth`; `createPresetBrowser` is made with the synth presets): it needs the sampler presets (`defs.presets.sampler`) for a sampler. The synth's volume knob (`synth.level`) is hidden for a sampler (it has `play.gain` instead).
- `view/browserPane.js` and `view/soundList.js`: list synth presets and kits only. Missing: the sampler presets (`app.js` `findSound` / `soundDrop` / `patchEdit` already load them by id) and the built-in sounds themselves, to drop on a sampler (`trackSet` key `sound`) or on a kit pad (`padSound`), or onto empty space for a new sampler.
- `view/drumPanel.js`: the pad's Drum choice only. Missing: picking a bank sound for the picked pad (`padSound`), and a mark on pads that play a sound (their Character knobs mean nothing then). `appSynth.js` pad copy and swap already carry the pad's sound.
- `view/sequencerPane.js`: a sampler gets a synth-like line (note picture, step rows, the add-row line) through `playsKeys`; nothing marks it as a sampler on the line. The kit's drum piano roll (a roll with drum names instead of keys) is stage 3b too (`view/pianoRollPane.js` draws drum rows already for a kit; check how it reads for pads that play sounds).
- `input/`: actions for picking a sound (sampler and pad) and the wave picture's marker drags; nothing else is needed for the params (they use the normal param actions with scope = track id, `paramInfo` names them "Loop · Loop start").
- `GAME.debug.sampler` (`main.js`) does by hand what the screens cannot yet: `addSampler(id?)`, `setSound`, `padSound`, `sounds()`, `sound(id)`.

**Then planned: players' own sound files** (history: built in stage 4, "Added for stage 4"). Where it was to plug in:
- Song: `SOUND_KINDS` gets `'file'`; a song-level table of loaded sounds, e.g. `song.sounds: {[id]: { name, frames, rate, channels, hash }}` with its own edits (add, remove, rename), cleaned before the tracks in `validate.js`; `normSound` in `edits.js` then accepts `{ kind: 'file', id }` when the table has the id. The samples never go into the song.
- Engine: the sound thread already asks for any key it lacks (`needSounds`); keys that are not built in go to `engine.onNeedSound(key)`. The page decodes the file (at a fixed rate for the same samples everywhere), makes its levels (`buildLevels` from `engine/sounds/levels.js`, in the sound worker) and calls `engine.addSound('file:' + id, { rate, peak, levels })`; `engine.forgetSound` when it is removed. The hash in the table says whether a friend's copy is the same.
- Net: a file's samples travel once, as their own messages to friends who agree (`net/README.md`, "Sounds"); a friend without them hears silence for that sampler until they arrive.
- Saving: song files and the browser's song storage (`songFiles.js`) need a place for the samples beside the song.

## Added for stage 3b (the screens of the sampler and the kit's sounds; no song format or protocol change)

Song format 6 and net protocol 6 stay: everything here is screens, glue and one meter field. The list "What the windows lack for stage 3b" above is done; this section says how.

**The sampler's window** (`view/samplerPanel.js`, in the instrument window's stage like the synth). One page, "Sample", and a second, "Effects" (the rack and the mixer line). It asks its own binder (`view/synth/binder.js`, now given `set: { params, byId, sources }`) for its controls, so they have the synth's hand habits; its params take no modulation, so no rings show. Blocks: Sample (the sound box ‹ name ›, what the sound is, the place for "from my PC" switched off until the next stage, the wave picture, Play and Loop), Pitch (the root key as a note name and on a keyboard strip, root / coarse / fine knobs, follows keys), Filter (on, type in the head, the synth's response picture through `filterMath.js` with `defs.sampler.filterTypes`, cutoff, resonance, drive, key follow), and a band: Volume envelope and Mod envelope (the synth's envelope picture, which takes an optional `delay` now; bends dragged on the curve through the same `envShape` surface), LFO (its shape drawn with `lfoValueAt`), Voices.

**The wave picture** (`view/samplerWave.js`). The sound's channels mixed to one, a column per pixel, bright between Start and End; the loop tinted with its crossfade shaded, the fades as ramps with round handles, Start / End tags in the time strip (the one where the sound starts carries the arrow; a reversed sound also says so in words), the loop as a bar along the bottom. Gain and Normalise change its height. Zoom and scroll are this player's own (`uiState.waveView[trackId] = { from, to }`). Thin layers over the canvas show where each sounding note reads the sound: the meter's new `reads` (below), only for the watched (picked) track.

**Its surface** `wave` (`input/surfaces/waveMarks.js`): a drag on a mark is a `paramChange` of `play.start`, `play.end`, `loop.start`, `loop.end`, `play.fadeIn` or `play.fadeOut` with one gesture (one undo step; a knob edit online). Fades are worked out in ms of the sound at its own pitch from where they are counted (Start, or End when reversed). Shift = fine, Escape = back, double-click = start value; the wheel zooms round the pointer, a drag on the wave (or the middle button) scrolls, a double-click shows the whole sound (`waveView`). The root key strip is the surface `keyPick` (`input/surfaces/keyPick.js`): a `paramChange` of `pitch.root`. Both turn the pointer into the canvas's own pixels with `local()`, so a spot lands right at any scale of the window (checked by hand at 0.93 and by the play check at 0.84).

**The sound picker** (`view/soundPicker.js`), outside the stage at its usual size, under the sound box it was opened from: the built-in sounds by group with a small picture of each wave, the current one lit; for a kit's pad also "Back to its drum". `uiState.soundMenu = { trackId, pad }` (pad -1: the sampler's own sound). Actions `soundMenu`, `soundPick` (an id, or the arrows' `dir`), `waveView` (`input/actions.js`) are handled in **`appSampler.js`** (root glue, beside appSynth.js): a sampler's sound is a `trackSet sound` (in a batch with `trackSet name` while the sampler is still called after its old sound or "Sampler N": one undo step); a pad's is a `padSound`. It also fetches the samples of built-in sounds for drawing, once per visit (`engine.getSound`), into `uiState.sounds[id] = { rate, frames, channels }`: the sound of every sampler that shows, and all of them while the picker is open.

**The instrument window** (`view/instrumentPanel.js`): a scale per kind, read from `data/layouts.json` (item 50, below); the sampler's design size is 86 x 46 rem, its floor 0.66. Below the floor (the last resort) its page scrolls (is-short); the synth's folds never apply to it. The bar shows the sampler's two page buttons and its own preset bar (`createPresetBrowser({ presets: defs.presets.sampler, kinds: false, extras: false })`: no kinds, no A / B, no Random); the preset arrows step the sampler presets. The hint line names a wave mark under the pointer (`uiState.waveHover`).

**Sounds and drops** (`view/soundBank.js`, pure, used by app.js and the views, so the screen always says what a drop will do): a built-in sound's id is `"bank:<id>"`; `soundEntry(defs, id)`, `dropOutcome(song, defs, id, zone) -> { act: 'patch'|'sound'|'pad'|'new', kind, trackId, pad, text }`, `padName` (own name, else the bank sound's, else the drum's), `padSoundOf`, thumbnail outlines. The zone `'pad:<trackId>:<pad>'` is new (one pad row of an open kit in the sequencer: its name, and a layer over its steps while a sound is dragged). `app.js` `soundDrop` and `loadSound` follow `dropOutcome`: a sampler preset on a sampler loads it (as before), a bank sound on a sampler is its sound, a bank sound or a sampler preset's sound on a pad row is that pad's sound, anything else is a new instrument (a bank sound: a new sampler named after it, one undo step). A click on a bank sound in the browser gives it to the selected sampler, or to the picked pad of the selected kit, else makes a new sampler.

**The browser** lists, after the synth sounds and kits, "Sampler presets" and "Built-in sounds" (drum hits, one-shots; `createSoundList({ bank: true })`: the sound symbol, no star).

**The kit.** The drum panel's picked pad has a "Plays" line: its drum, or a built-in sound (the sound box opens the picker with `pad: 'picked'`, the arrows step through the sounds). A pad on a sound is marked on the grid (the sound symbol, its name, an edge mark) and the knobs that only shape a drum (Character, sweep, velocity to tone) are dimmed. **Drum symbols** (`view/drumIcons.js`): our own line art per drum type, a sound symbol and a sampler symbol, as SVG path text used for `<svg>` elements and `Path2D` alike; on the drum pads, the sequencer's drum rows and the drum piano roll's tabs.

**The sequencer**: a sampler's line has the sampler symbol where a kit has its arrow (before the name when it is opened into step rows); drum rows show their symbol and `padName`; a pad row on a sound is marked; while a sound is dragged the drop mark lights the one pad row it would go to.

**The drum piano roll** (`view/pianoRollPane.js` for a kit): one row per pad (the kit's pads only), each with a tab at the left: the drum's symbol and its name (a click plays it, as before); rows never lower than `roll-drum-row-min`; hits drawn as one-shot marks (a wedge at the hit, as strong as its velocity, the note's length a faint bar behind it). Ghosts now include samplers' notes in a synth's roll and the other way round.

**Engine helper (the only engine change).** The meter carries `reads: number[]`: for the watched track when it is a sampler, where each sounding note reads its sound, as shares of the whole sound (`SamplerTrack.readPlaces`, `engine/messages.js`). It only reads the voices; nothing heard changes (every fingerprint of the engine check still matches).

**Smaller changes.** A unitless param called `root` reads as a note name ("C4") in `view/widgets/format.js` and is typed as one in `input/paramText.js` ("f#2", "Bb3"). `uiState` gained `sounds`, `soundMenu`, `waveView`, `waveHover`; `closePopovers` closes the picker.

**Checks and pictures.** `tools/play-check.html` adds the sampler window at a scale under 1, the real picker, a Start drag on the wave, a built-in sound dropped on a kit's pad row, the drum piano roll (52 checks). `tools/shots.html` views: `smp-win`, `smp-win-design`, `smp-win-min`, `smp-win-small`, `smp-win-reverse`, `smp-win-zoom`, `smp-picker`, `smp-effects`, `browser-sampler`, `pianoroll-kit`, `drums-sound-pad`, `drums-pad-picker`, `seq-sampler`, `seq-drop-pad`, `desk-three`; a `{ sounds: true }` step waits for the built-in sounds a view draws (a headless browser's virtual time does not wait for the sound worker). Pictures: `reference/shots/stage3b/`.

**Then planned: a player's own sound files** (history: built in stage 4). The sound box and the picker already have the place for "From my PC…" (switched off). `soundEntry` and `dropOutcome` key on `"bank:<id>"`; a file sound would get its own prefix and SoundRef kind `'file'`. The wave picture draws whatever `uiState.sounds` holds under a sound's id: a file's decoded samples can go there. The picker, the pads and the sequencer show names through `soundLabel` and `padName`, which already fall back to the id for a sound they do not know; a sound a player did not receive needs a mark there, and the wave picture needs its own words for it (it now says "Making the sound…" while it waits).

## Added for stage 4 (players' own sound files; song format 7, net protocol 7)

Jon's words: "add ability to load our samples into the sampler", and before joining a room "an agreement button that you agree to accept downloaded sounds ... they can change it in the setting". Stage 4a built the data, storage, engine hook-up, net messages and checks; stage 4b the screens. (This section replaces `STAGE4A-NOTES.md`, now in `archive/notes/`.)

**The canonical form** (`engine/sounds/pcm.js`). 16-bit samples, 1 or 2 channels (equal sides become mono), its own rate 8000..48000 (higher rates brought down to 48000 by our own windowed-sinc filter), at most 10 s and 2 MB. Fingerprint: SHA-256 (`crypto.subtle`) of a 16-byte header (WHS1, rate, channels, frames) plus the sample bytes; the id is its first 32 hex digits, so the same file loaded twice, or by two friends, is one sound. Also base64, `readyFromPcm` (levels for the bank), the refusal sentences.

**The song** (`song/song.js`, `song/edits.js`, `song/validate.js`; `song/README.md` "Players' own sounds"). `song.sounds[id] = { name, rate, channels, frames, bytes, hash }`; ops `soundAdd`, `soundRemove` (refused while used; `soundUsers` says who), `soundSet` (name); SoundRef `{ kind: 'file', id }` wherever a built-in one may be. Limits in `data/limits.json`: 10 s and 2 MB a sound; 32 sounds and 32 MB a song. Format 6 and older are refused (Jon chose to start fresh).

**Storage** (`soundShelf.js`). IndexedDB `wavehouse-sounds-v1`, keyed by the sound's id; samples never in localStorage. Memory only without IndexedDB (a private window). `decodeSoundFile` (the browser's decoder, only on the PC of the player who picked the file; a WAV is decoded at its own rate, other formats at 48000), `shelveSound`, `soundStates` (what the screens show: here, arriving, waiting, missing with why, failed), the sentences `SOUND_TEXT`. Anything that did not come from this PC's own decoder (a friend, a song file) is checked against the table (size and SHA-256) before it is kept or played.

**Song files** (`songFiles.js`). A song file carries its sounds as base64 in its own `sounds` section (a third bigger than the samples); checked against the table on opening (a wrong or absent one is left out: missing; the song still opens and says how many). `maxFileBytes` 50 MB. The library's song entries list their sound ids; removing a song from the library lets go of sounds no saved song uses.

**Engine** (`engine/engine.js`, `engine/sounds/soundWorker.js`). `engine.soundSource` (where file sounds come from at start and in renders, WAV export included), `engine.addPcmSound(key, pcm)`. How anything sounds is unchanged: every old fingerprint matches.

**Net** (`net/README.md` "Sounds"). Messages `soundsOk`, `sndHave`, `sndWant`, `sndNone`, `sndPart`; everything through the host; at most 1.5 MB/s and never onto a busy link, so edits stay live; `Player.sounds`; `room.setAcceptSounds`, `room.soundsChanged`, `room.soundStatus`, `room.onSounds`, `status().soundsShared`. Stage 4b added `room.retrySounds()` (the screens' "Fetch it again": the count of tries starts over and what is missing is asked for at once). The host that does not take sounds stops all sharing in its room (the simplest honest rule).

**The setting** (`save.js`). `acceptSounds`: `''` (not answered: counts as no), `'yes'`, `'no'`.

**The glue** (`appSounds.js`, made by `app.js` when it is given the shelf; `app.sounds`). Loading (`loadFile`, `loadSamples`, `loadInto`), the setting, remove, rename, states, the engine's wish for a `"file:<id>"` sound answered from the shelf (a sound that arrives later plays from the next note), and the screens' side: `uiState.ownSounds` (every sound's state by id, the setting, whether the room shares, what is being sent with to whom and how far, the song's allowance used, the place a file is being read for, the last note of a load and its place, the sound being renamed, why a removal was refused), refreshed after every song change, shelf arrival, setting change, room status and, while sounds travel, at most every 120 ms (`room.onSounds`); the screens are asked to redraw only when what they show changed. Its actions come first in `app.handle`:

| Action | What it does |
|---|---|
| `soundFile { file, track, pad }` | A file picked (a `data-file` picker) or dropped from the PC (`input/fileDrop.js`). Read ("reading…" at its place), put in the song and given to its place in **one undo step** (the `soundAdd` and the use share a gesture): a sampler (`trackSet sound`; it takes the sound's name while it is still called after its old sound), a kit pad (`padSound`; `pad` may be `'picked'`), a new sampler (`track ''`), or only the song (`'song'`, the browser). A refusal or a quiet note goes to `ownSounds.note` with its place (`smp:<id>`, `pad:<id>:<n>`, `new`, `song`), and to the short note at the bottom too when that place is not on screen |
| `fileHover { zone }` | A file from the PC over a place that takes it (the place lights) |
| `soundsAgree { answer }` | The answer to the question on the way into a room; the way in (host or join) goes on |
| `soundsAccept { on }`, `soundsRetry` | The setting switched (in a room the missing sounds come at once); ask again |
| `ownSoundRenameStart`, `ownSoundRename`, `ownSoundRemove`, `soundNoteClose` | The list of the song's sounds |
| `settings` | The title screen's settings panel |

**The agree question** (`appSongs.js` `askSoundsFirst`, `view/dialogs.js` `createAgreeDialog`). Host and Join (title screen and Online panel) ask first while `acceptSounds` is not answered; a join checks the code before asking. Two big answers with what each means, a line for the host ("if you say no, loaded sounds cannot be shared in your room at all"), "You are asked once. You can change it any time in Settings." Escape or a click beside it calls the way in off. Never asked again once answered.

**Settings** (`view/dialogs.js` `createSettingsPanel`, `createSoundsSwitch`). There was no settings screen: a small "Settings" button on the title screen and "Settings…" at the end of the Song menu open a panel of rows (now one: "Take sounds from friends", with a line saying what it means now), built so more rows can be added. The same switch sits at the foot of the Online panel.

**The screens** (`view/ownSounds.js`: the marks, the list, the file buttons, the note line; `view/ownsounds.css`):
- The sampler: "From my PC…" (a label around a hidden file picker), the note line under its head (reading…, a refusal sentence, a quiet note), a mark beside the sound box, and the wave picture (`view/samplerWave.js` `say`): "Reading the file…", "Arriving: 40%" with a bar, or "No sound here" with the sentence why and a button where one fixes it ("Take sounds from friends" when this player said no or never answered; "Fetch it again" when it did not arrive whole); when nothing in the room can fix it, it says that loading the file again with "From my PC…" fills it in (the same samples are the same id). A file from the PC can be dropped on the wave. The info line says "Loaded sound · 2.50 s · stereo · 48000 a second".
- The sound picker: "This song's sounds" first (each with a small picture, name, length, channels, size, who plays it, its state in words, rename ✎, remove ×; "3 of 32 sounds · 0.6 of 32 MB"), then the built-in sounds, then "A sound from my PC…". The arrows step through the song's sounds first, then the built-in ones. Removing a sound that is played is refused with "This sound is still played by …" under the list.
- The browser: "This song's sounds" at the top, with "Load from my PC…" (into the song only) and the same rows (a click gives the sound to the selected sampler or the picked pad, a drag works as for a built-in sound: `data-sound "file:<id>"`, `view/soundBank.js` `FILE`), and the fixing button under a missing one. A file from the PC can be dropped on the list.
- The kit: a mark and a red edge on a pad whose sound is missing (an on-its-way mark otherwise), "From my PC…" on its Plays line (for the picked pad), the sentence why and the fixing button there; a file from the PC can be dropped on any pad or on the Plays line.
- The sequencer: the mark (symbol only, its sentence as the hint) and a tint on a sampler's or a kit's line and on a pad row; "Reading…" while a file is read for it. Sampler lines, kit lines, pad rows and the last line take a file from the PC (the last line: a new sampler). The mixer's chips carry the symbol; the drum piano roll's tabs are tinted, edged and get the "missing" or "coming" symbol.
- The Online panel: each player's choice as a small mark beside their name (the loaded-sound symbol, or struck through), whether the room shares sounds and why not, every transfer as a line with a bar ("Sending Glass Chord to Bo… 40%", "Getting Kick 2… 65%"), and the switch.

**Input** (`input/fileDrop.js`, new; `input/input.js`). A file dragged from the PC onto a place marked `data-file-drop` (with `data-file-zone`, `data-file-track`, `data-file-pad`) sends that action with the file; while it hovers, `fileHover`. A file let go anywhere else does nothing (the browser would otherwise open it and leave the game). A `data-file` picker now reports its other `data-*` fields (its target) with the file.

**Each instrument kind its own window size** (`windows.js`, `data/layouts.json` "kinds"; `kindOf(trackId)` from `main.js`). Synth and sampler: from their design size and floor (changed by item 50, below: the numbers live only in `data/layouts.json`). Sampler: 86 x 46 rem, floor 0.66, never under 10.5 px for 1rem: smallest 56.8 x 30.4 rem in a big browser window, 75.25 x 40.25 where 1rem is 12 px (plus the frame's edge), so it is never drawn under its floor; opens at its design size. Kit: smallest 46 x 27, opens at 80 x 46 (it is never scaled: its panel scrolls). A window that swaps over to a track of another kind with no remembered place takes that kind's preferred size where it is, and never stays under that kind's smallest size.

**Checks and pictures.** `tools/play-check.html` (66): the debug door's load and its wave, "From my PC…" through the real picker element (the file chooser itself cannot be opened by a check), one undo step, the refusal sentence, the picker's list, remove refused, a browser sound dragged onto a pad row, a file dropped from the PC on a pad row, the missing marks (pad row, kit line, mixer chip, wave), Settings' switch both ways, the agree question and Escape, a sampler window smaller than a synth's. `tools/shots.html` views `own-sampler`, `own-sampler-max`, `own-refused`, `own-picker`, `own-agree-host`, `own-agree-join`, `own-settings`, `own-settings-menu`, `own-room` (staged), `own-missing-sampler`, `own-missing-shared`, `own-coming-sampler`, `own-missing-kit`, `own-missing-seq`, `own-missing-roll`, `own-browser`, `smp-win-kindmin`, `drums-win-kindmin`; steps `wav`, `friend`, `stage`, `room`, `accept`. These views need a longer `--virtual-time-budget` (30000) in headless Edge: reading a file and hashing it take real time. Pictures: `reference/shots/stage4b/`.

**Choices Jon might want different** (from stage 4a, still open): the host that does not take sounds stops all sharing in its room; everything goes through the host (a friend's sound reaches the others after two trips); files other than WAV are decoded by the browser at 48000 (the same MP3 in two browsers may give two sounds); more than two channels: the first two are kept; a friend who sent a wrong sound is not asked again in that room; the limits (10 s, 2 MB a sound; 32 sounds, 32 MB a song).

**Not proven.** Firefox and Safari decoders were not tried (Edge only). `crypto.subtle` exists only on https pages and localhost / 127.0.0.1: on a plain http LAN address loading is refused with a sentence. The shelf keeps every sound used in a visit in memory (up to 32 MB); `shelf.trim(keep)` exists but nothing calls it yet. How a loaded sound sounds and how the screens feel are for Jon's ear and eyes.

## Added for item 50 (the instrument window is one picture at every size; no song, engine, net or data-format change)

Jon: "everything should scale as one when resizing the window". Item 35 drew the panel smaller below its design size; at or above it the panel was laid out at the window's size, so a tall window stretched the wave pictures.

**One fixed arrangement** (`view/instrumentPanel.js`, `view/synth/synth.css`). A synth and a sampler are laid out at their design size, always (the stage gets `--inst-design-w` x `--inst-design-h` and the class `is-fixed`), and drawn with CSS `zoom` at
```
scale = min(window inside width / design width, window inside height / design height), held between the floor and maxScale
```
centred in the window, whose own background (`synwin-surround`) shows round it when the window is not the panel's shape. The numbers are the instrument window's `kinds` in `data/layouts.json`, the one place they live (the panel gets the file as `ctx.layouts` from `view/workspace.js`; the window manager reads the same lines): synth `design [102, 49]`, `floor 0.75`; sampler `design [86, 46]`, `floor 0.66`; both `minRootPx 10.5`, `maxScale 2`. The design sizes were kept: at 102 x 49 every synth page shows everything uncut with good proportions (an oscillator picture about 2.4 times as wide as it is tall), and they are the measured smallest room for that. The stage is the box the window's buttons sit in (`position: relative`), so they stay on the panel's bar when it is centred.

**The window keeps the panel's shape** (`windows.js`). `shapeOf(id)` gives `{ratio: design w / design h, pad: the frame's edges}` for an instrument window whose kind has a design size. A resize by an edge drives its own direction and the other follows the shape (top or left stays put); a corner takes whichever of its two edges asks for more; the opposite side or corner stays put; held between the smallest size and the desk; snapping works for the dragged edge and a guide shows only while that edge lies on its line. A shaped window opens at its design size (`prefer` defaults to it) and keeps the shape on a smaller desk (`toShape`). Places given by something else (maximise, a layout, `place()`, the desk changing size) are not reshaped: the panel is centred in them.

**The last resort.** Only when the window is smaller than design x floor (the desk itself is too small: the manager never lets a window be dragged that small) is the panel laid out at window size / floor and folded by that room as before (`is-fold-osc`, `is-fold-band`, `band-docks`, `no-scope`, `is-short`, `is-roomy`; the sampler: `no-scope`, `is-short`, its page now at least 37rem so the Filter block keeps its room). Nothing is cut: what does not fit scrolls.

**Drums are not one picture.** The kit's panel reflows and scrolls and fills its window: its rack of effects makes it as long as it needs, so there is no one size to design for, and nothing in it stretches out of shape (its pads and knobs keep their size).

**What holds at any scale, below 1 and above** (checked with real mouse events in headless Edge at 0.8 and 1.3, sampler 0.75 and 1.3): a knob drag moves the same amount per screen pixel; the envelope's parts, the LFO's points, the piano strip, the sampler's wave marks and root key strip take the pointer where it is (`local()` in `view/widgets/canvas.js`); every canvas's bitmap is as large as it is on the screen; the control menu, preset list, LFO shape list, target list, mixer number's menu, an effect's menu and the sound picker open at their usual size at their place.

**Pictures.** `tools/shots.html` views `synth-win-at`, `synth-win-at-full`, `smp-win-at` (`&s=` the scale), `synth-win-drag` (a real shaped resize, `&edge=&dx=&dy=`), `drums-win`; steps `{ winScale }`, `{ winDrag }`. Pictures: `reference/shots/item50/`.

## Added for item 56 (the Tracks column is gone; no song, engine, net or data-format change)

Jon: "get rid of it completely please, the sequencer is that job". The Tracks column at the left of the desk is gone for good. Its code is in `archive/tracks-column/` (`trackList.js`, its CSS in `trackList.css`, and a README with where each of its jobs went). The column at the left now holds only the sound browser; `uiState.browserOpen`, the Browser button, Alt+B and every layout's `browser` flag (built-in and saved) still show and hide that column, so an old saved layout opens as before.

**Where the column's jobs are now** (all on an instrument's line in the sequencer, `view/sequencerPane.js`): add (+ Synth, + Drums, + Sampler and the count on the last line), pick (a click on the line), mute (the light), solo (S), volume (the knob), open the instrument (a click on the name), rename, colour and remove (the line's menu: right click or the "⋯" button; `view/seqMenu.js`), a sound dropped for a new instrument (the last line or empty space). What it only showed is laid over the name, so nothing beside it moves: the name in `--seq-name-open` while the instrument's window is open (`instWindowOf`), a thin level meter (`--seq-meter-h`) along its foot fed by `workspace.meter` -> `seq.meter(peaks, now)` at screen rate, and a friend's dot at its right end while that friend has the instrument picked (`presence.p.sel`). The redraw `'tracks'` (a window opened or closed, a friend picked another instrument) now sets those in place through `seq.touch`.

**Gone with it:** the actions `trackRenameStart` and `trackColorOpen` and `uiState.renaming` / `uiState.colorFor` (nothing else used them; the sequencer's menu sends `trackRename` and `trackColor`, which stay); the drop zone `'tracks'`; the theme value `side-tracks-max`.

**Checks.** The play check's "the sequencer does the Tracks column's jobs" steps; the steady check's B2 (now the sequencer line only) and B3 (the count on the sequencer's last line, measured within that line) and Q5 (a friend's dot on a name).

## Added for item 57 (record what you play, a MIDI keyboard, the metronome and count-in; no song format or net protocol change)

Jon's go on item 23 A, B, C (and 24 A). Everything here but the recorded notes is each player's own: not in the song, never sent to friends, never in a WAV export.

**No song format change, no protocol change.** Recorded notes are plain `noteAdd` edits. The new synth mod sources `bend` and `modwheel` are two more ids in `data/synthParams.json` `sources` (a route names its source by id, and `modAdd` accepts any id the Defs have), and the new synth param `voice.bendRange` (0..24 st, default 2) is filled in at its default when an older song is cleaned (as every param added since format 3). An older song opens exactly as before with one more knob at its default (song check 13 now allows exactly that; the engine's sound prints are unchanged, bend is 0 unless a MIDI keyboard moves it). The net messages did not change: live pitch bend and mod wheel are not sent (each player's own performance; recorded notes are what is shared).

**The metronome and count-in** (sound thread). `engine/dsp/click.js` `Click`: a short tone with a lower body (numbers in `data/tuning.json` `engine.click`), louder and higher on the first beat of a bar, added after the master stage (the master's effects and limiter never touch it). `processor.js`: `MSG_CLICK { on }` (the metronome), clicks on every beat of the music worked out per block from the sequencer's position (`metronomeBlock`; pattern mode counts bars from the pattern's start; a song loop going round inside a block is followed through `Sequencer.wrapAt`). `MSG_COUNT_IN { beats }` arms a count-in for the next `play` op that arrives within `engine.countInWaitMs`: the play is applied to the session at once but held from the sequencer (`countHeld`) while that many beats click; the clicks are laid out so the music starts on a block boundary exactly one beat after the last click. A stop or another play ends it; a whole session clears it. The meter carries `countIn` (steps still to come) and `clicks` (a count, for checks). Page side: `engine.setClick(on)` (kept and sent again when the sound thread starts), `engine.countIn(beats)`. `appRecord.js` asks for the count-in right before Play starts the music, only while Record is on (`beforePlay`, a hook of `appPatterns.js` `playToggle`). In a room the count-in is this player's own: friends' music starts when the play reaches them, so the player who counts in plays N bars behind the room until the next stop (a known limit, see the report of item 57).

**Where a live note was heard** (recording). `engine.noteOn(trackId, pitch, vel, tag)` / `noteOff(trackId, pitch, tag)`: with a tag, the message also carries `heard`, the audio clock's frame the speakers are playing at the moment the key went down (`engine.heardFrame()`, from `AudioContext.getOutputTimestamp`). The sound thread answers `MSG_NOTE_AT { tag, on, step, playing }`: the song position at the end of the block worked out last, moved back by the frames since `heard` (at most `engine.noteAtMaxBackMs`), so neither the message's trip nor the speakers' delay moves the note; during a count-in it counts from before the start. `engine.onNoteAt` hands the answers to the page; `renderOfflineDetailed` returns them as `notesAt` (checks).

**Recording** (`appRecord.js`, `recordTools.js`, root). `uiState.recArmed` is the record button. While it is on and the session plays, every note `app.js` `noteOn` starts on the picked instrument (PC keys, the piano strip, a MIDI keyboard) gets a tag; when both the sound thread's answers and the key's release are in, `recordTools.recordedNote` works out the note: swing taken back out (`song/song.js` `unswingPosition`, the inverse of `swingPosition`), Pattern mode counts from `session.patternAt` round the pattern's loop (so every pass adds into the same pattern), Song mode counts inside a block of the picked pattern under the play marker (else round the pattern's loop), a note up to `EARLY_STEPS` (2) before a counted-in start lands on the start, the start snapped to the piano roll's grid when Snap is on, the length as held (at least `MIN_TICKS`, at most the pattern; a drum hit one step). It is added with `noteAdd` into `ui.patternId` for the instrument, with the take's gesture (`'rec-<id>'`), so a take is one undo step while nothing else is edited in between. Nothing is ever removed (loop recording adds). A key let go after the stop is as long as it was held until the stop. A new take starts at every session change (play, stop, pick).

**The MIDI keyboard** (`input/midi.js`, part of the input layer). Web MIDI is asked for (`navigator.requestMIDIAccess({ sysex: false })`) only when the player picks a keyboard in Song ▸ Settings, or at start when one was picked before. `midi.use('' | 'all' | id)`; every channel plays. It emits `noteOn` / `noteOff` with `via: 'midi'` and the key's velocity, `pitchBend { value -1..1 }`, `modWheel { value 0..1 }` (controller 1), and `midiStatus { state, devices, choice }` ('off', 'asking', 'on', 'unavailable', 'denied'). Other messages (sustain pedal, aftertouch, other controllers) are left alone. `midi.setRequest(fn)` swaps in a stand-in MIDI access for checks (the same listener code runs). A MIDI note plays even while a menu is open; on a kit, keys from C1 (36) hit the pads in order and round again. `app.js`: `ui.liveBend` / `ui.liveWheel`, sent to the picked instrument with `engine.bend` / `engine.modWheel` (`MSG_BEND`, `MSG_MOD_WHEEL`); picking another instrument puts the old one's wheels back to rest and gives the new one where the wheels are. The synth (`SynthTrack.setBend`, `setModWheel`) glides both over `engine.liveSmoothMs`; every voice's pitch (oscillators, sub, filter key tracking) moves by bend x `voice.bendRange`; the sources `bend` (two-way) and `modwheel` (one-way) feed the mod matrix like any other source.

**Settings** (`save.js`, the one entry): `metronome` (false), `countIn` (0, 1 or 2 bars; 1), `recSnap` (false), `midiInput` ('' = none).

**Screens.** Top bar (`view/topBar.js`): Record beside Play and Stop (`.rec-btn`: a red dot when on, the face lit while recording), then the metronome (`.metro-btn`), the count-in button (`.count-btn`, its word in a fixed width `--count-value-w`) and Snap (`.rec-snap`). During a count-in the bar read-out counts up from below zero ("-01.4.1"), the same width as a bar number. Song ▸ Settings (`view/dialogs.js` `createMidiSetting`): "MIDI keyboard", a list (Off, Any MIDI keyboard, each keyboard plugged in, a keyboard picked before that is not plugged in) in a fixed room (`--midi-list-h`) and a line saying how it stands. The synth window's Note zone lists the Pitch bend and Mod wheel handles; Bend range sits under Voicing. Actions (`input/actions.js`): `recToggle`, `metronomeToggle`, `countInStep`, `recSnapToggle`, `midiPick { id }`, `midiStatus`, `pitchBend`, `modWheel`. Theme group "Record and metronome" (`rec`, `rec-dim`, `rec-ink`) and two steady widths (`view/THEMES.md`).

**Checks.** Song check group 15 (`tools/songcheck/recordchecks.js`: the maths of `recordTools.js`; `appRecord.js` with a stand-in engine: note edits, loop recording adds, one take one undo step, a friend's copy hash for hash). Engine check group `live` (`tools/enginecheck/livecheck.js`: clicks on every beat to the sample, accents, the loop wrap, silence when off or stopped, never in a WAV; the count-in lands the music exactly one beat after the last click; where tagged notes were heard; bend 1 with range 2 is sample for sample the note 2 semitones up, through the sound thread too; the wheel and bend as mod sources). Play check `checkItem57` (the real buttons, a real count-in, PC keys recorded, a stand-in MIDI keyboard through the input layer, undo of a take, a browser without Web MIDI). Steady check T5, T6 (a real count-in on the bar read-out), T7 (the MIDI list). Real MIDI hardware is not tested by any check.

**Pictures.** `tools/shots.html` views `rec-bar`, `settings-midi`; step `{ midiFake }`. Pictures: `reference/shots/item57/`.

## Added for item 58, parts 2 and 3 (the pan law and more values per note; song format 9, net protocol 9)

Jon's go on item 18 K (a proper pan law) and 16 J (more values per note). Automation (item 58 part 1, item 17 M) is not part of this; a later step. `song/README.md`, "The pan law and more values per note", says the rules in plain words.

**Song.** `song.panLaw`: `'old'` (the balance of formats 1 to 8) or `'even'` (equal-power sine / cosine, lifted 3 dB so the middle stays at 1 and 1). `songSet { key: 'panLaw' }` (an unknown law is refused, undo gives the old one). New songs `'even'`; converted songs `'old'`. Every note: `pan` (-1..1, 0), `release` (0.25..4, 1), `slide` (0..1000 ms, 0), clamped in `noteAdd` / `noteSet` like chance and repeat; `cleanSong` fills the defaults. `song.js`: `PAN_LAWS`, `panIsEven(song)`, `panGainLeft(pan, even)`, `panGainRight(pan, even)` (both give exactly 1 at pan 0; the old law is exactly the formula of format 8), `noteValues(note)`. Converter 8 -> 9 (`convert.js` `eightToNine`): `panLaw: 'old'`, every note at the defaults; `FORMAT_PLAYTEST[8] = '0.005'`.

**Engine.**
- *The law:* the processor keeps it in `fxEnv.panEven` (from `song.panLaw`, on start, `replaceSong` and `songSet panLaw`: `lawSet()` re-reads every strip, mixer track and the master, whose levels glide there, and sets `inst.panEven` on every instrument). `TrackStrip`, `MixBus` and `MasterStage` (`engine/dsp/mixer.js`) turn their pans with `panGainLeft/Right`; so do a drum pad (`drums.js`, hits and bank sounds) and the sampler's per-voice pan (`sampler.js`). The synth's oscillator and sub pans and the Utility effect keep their own balance.
- *A note's values:* the sequencer's `EventList` carries `pan`, `rel`, `slide` beside `vel` (an end carries 0, 1, 0; a late join's caught notes keep theirs); `processor.makeTrack` hands them to `inst.noteOn(pitch, vel, pan, rel, slide)`. Live notes (PC keys, MIDI) leave them out: the defaults.
- *Synth* (`synthTrack.js`, `synthVoice.js`): `SynthVoice.noteValues(panL, panR, rel, fresh)`; the note's pan multiplies the voice's sound before the volume envelope (only when not 1 and 1, gliding over a block when a mono / legato note changes it); `relScale` multiplies every envelope's release time of that voice; a slide starts the voice at the track's `lastPitch` with `setGlide(..., glideMs)` (the note's time instead of the Glide knob; it slides whatever "Glide when" says).
- *Sampler* (`sampler.js`): `notePan` is added to the envelope / LFO pan; `Env.relScale` on the amp and mod envelopes; a slide is `slideSt` semitones from the last key, closing in a straight line block by block (only while Keys is on).
- *Drums:* a note's pan is added to its pad's pan; release and slide do nothing (a hit plays out whole).
- With every note at the defaults and the old law, every path makes exactly the numbers of format 8 (`tools/oldsongs/song8.json`, bit for bit).

**Net.** `PROTOCOL` 9: no new message; `songSet panLaw` and notes with their values travel in `edit` / `ord` like every edit; the song in welcome carries `panLaw`. A player on protocol 8 is refused on hello.

**Screens.**
- The piano roll's lane (`view/rollLane.js`, `ROLL_LANE_ORDER`): Velocity, Chance, Repeat, Pan, Release, Slide. The lanes are one table, `view/seqLane.js` `LANES` (the sequencer's lane uses the same table and still offers Velocity, Chance, Repeat, Shift): `pan` (bars up = right, down = left from the middle line; read-out "Mid", "L 40", "R 100"), `release` (middle line = x1, top x4, bottom x0.25, on a log scale; "×1.50"), `slide` (no bar = Off; height² x 1000 ms, "250 ms"). A lane kind may have `mid` (bars grow up or down from that height; the middle line is `--roll-lane-mid`) and `keysOnly` (on a kit the strip says "Does nothing on a kit" and the bars are faint). Pan and release snap onto the middle within 3 % of the height. The drag is the same surface as before (`input/surfaces/rollLane.js`, `rollLaneSet`), one drag one undo step. Copy, paste (roll and sequencer row) and chop keep a note's values (`noteValues`).
- Song ▸ Settings (`view/dialogs.js` `createPanLawSetting`): under "This song (everyone in the room)", "Pan law" with Old / Even loudness (tabs group `panLaw`; `app.js` turns a click into `songSet panLaw`) and a line saying what the picked law means, in a fixed room (`--pan-law-say-h`). Undo waits while the menu is open, as for every menu.
- Theme values: `roll-lane-mid`, `roll-lane-value-num-w`, `pan-law-say-h` (`view/THEMES.md`).

**Checks.** Song check: group 0 (format 9, `panLaw`), group 3 (the replay recorded again: 199 edits; "what format 9 brought"), 9b (the full song uses every new field), group 13 (8 to 9, a format 8 song hash for hash, `song8.json`, the pan law maths, the edit and its undo, note values clamped). Engine check: group `notes` (`tools/enginecheck/notecheck.js`: the middle bit for bit under both laws; an instrument, a mixer track into the master, at several pans under both laws, left / right exactly the law's gains and the loudness kept by the even one; switching the law while a note plays glides; a note's pan on synth, drum hit and sampler; release x2 and x0.5 on the synth, x3 on the sampler; slide on synth (pitch) and sampler (the sound arrives later by exactly the slide's maths); a drum hit's release and slide change nothing) and group `convert` (`f8-pan`, bit for bit). Net check: protocol 9, protocol 8 refused, the law and the values travel (a lane drag thinned), the late joiner gets them. Files check: a format 8 file and `song8.json` open converted. Play check `checkItem58`. Steady check R4 (the lane's read-out through every lane), R5 (the kit's hint), T8 (the pan law's line).

**Pictures.** `tools/shots.html` views `roll-lane-vel`, `-chance`, `-repeat`, `-pan`, `-release`, `-slide`, `roll-lane-kit`, `settings-panlaw`, `settings-panlaw-old`; steps `{ noteValues: true }`, `{ rollLane: id }`. Pictures: `reference/shots/item58/`.

## Added for item 58, automation (song format 10, net protocol 10)

Jon's go on item 58 part 1 (item 17 M): "idk how we will setup automation to make it visualy make sense in the UI but lets set it up, i trust your judgment". The FL way with our own look: right click a knob or fader, "Automate", a clip with a line you draw, its blocks on the playlist, the knob moves while the song plays. `song/README.md`, "Automation", says the rules in plain words.

**Song** (`song/auto.js`, `song/edits.js`, `song/validate.js`, `song/convert.js`). `song.autos[id]`: `AutoClip { id, name, color, lengthSteps, target, points }` (the block above). Blocks are placements naming the clip (`blockClip`, `clipLengthSteps`, `isAutoClip` in `song/song.js`). Ops `autoAdd`, `autoRemove` (takes the blocks), `autoRestore`, `autoSet`, `autoPointAdd`, `autoPointRemove`, `autoPointSet`; `placeAdd` takes a clip, `placeSet patternId` only clip to clip. A point's `value` is where along the control's travel it is (0..1, the knob's own scale: `autoTravel`, `autoNorm`, `autoReal`, the same formulas as `input/paramMath.js` `toNorm` / `fromNorm`, the mixer's `gain` law for volumes); its `tension` bends the stretch to the next point (`autoShape` = `shapeCurve`). `autoLines(song)` gathers every target's blocks (sorted); `autoValueAt(line, step)` is where automation puts it (on the line under a block, the last one started wins; the end value held after a block; NaN before the first). Limits `maxAutoClips` (256), `maxAutoPoints` (512) in `data/limits.json`. `cleanSong` puts clips in after the patterns and before the blocks (a clip not shaped like one is left out with its blocks; a bad point is left out). Converter 9 -> 10 (`nineToTen`): `autos: {}`; `FORMAT_PLAYTEST[9] = '0.005'`. `store.js`: `targetKey` for `autoSet` and `autoPointSet` (one drag, one undo step); new ids never meet a clip's or a point's.

**What can be automated** (`view/autoView.js` `targetOfControl`, from a control's scope and param): a synth, sampler or drum knob that is a number (`'param'`), an instrument's own volume and pan (`'track'`, the sequencer's knobs), an instrument's own effect's number knobs (`'fx'`), a mixer strip's fader and pan, the master's too (`'mix'`), a mixer slot effect's number knobs (`'slot'`). Not: choices and switches, the tempo (it moves the clock itself: every position-to-time sum, the metronome, recording and the WAV length would change), a route's amount and a slot's "how much" (suggested), the synth's modulation depths.

**Sound thread** (`engine/worklet/processor.js`). `autoList` (one `AutoState` per target: its line, `on`, `base`, `wrote`, `want`, `fresh`), built by `autoBuild()` on start, `replaceSong` and every edit that touches clips, points or blocks (`AUTO_OPS`). Per 128-sample block, after the sequencer has worked the block out and before the instruments (`autoBlock(seqer.blockStep)`, only while playing in Song mode): each target's value at the block's first step; written only when it changed (`fresh` after a play, a seek, a whole session, or new lines forces it). The write (`autoWrite`) puts the value in this thread's copy of the song and hands it on the way the matching edit's `afterEdit` would, without making anything: `inst.setParam`, `strip.set(..., effects false)`, `MixBus.set(mt, [], false, false)`, `MasterStage.setLevels`, `EffectChain.setParams(fxId, params, link)` (new: one effect's settings, found by id). The control's own value is kept as `base` and put back when the position goes before the first block (or the control loses its clips). After every real edit `autoManual()` looks at the controls it holds: one whose value is no longer the one it wrote was turned by hand (or went away): `on` goes off and the hand's value stands until the line's value changes. Stop leaves the values (FL Studio holds them); Pattern mode writes nothing. The meter carries `auto: [{kind, id, sub, param, value}]` for the controls held now (objects reused). Cost: 16 controls moving all the time, about 3 microseconds more per 128-sample block (engine-check group `auto`). WAV export runs the same code (offline render), so it follows automation.

**Screens.**
- `main.js`: the meter's `auto` goes to `uiState.autoShown`; when a value comes, goes or changes, the controls of that kind are asked to redraw (`param`, `row`, `fx`, `mixer`). `flushViews` hands the views `shownSong(store.song, ui.autoShown)` (`song/auto.js`): a copy that shares everything with the song except the moved controls, so every knob, fader and read-out shows where automation holds it without any view knowing about automation. The song itself is never changed by it.
- The control menu (`view/synth/controlMenu.js`): "Automate" at its foot on every control that can be automated. Controls outside the instrument windows (the mixer's faders and pans, its slot effects' knobs, the sequencer's volume and pan) mark themselves `data-control-menu="desk"`: the input layer's right click sends `controlMenu { ..., desk: true }` and the workspace's own copy of the menus (`createControlMenus({ defs, desk: true })`) draws it; an instrument window's copy draws only the others. `paramInfo` knows the scope `'track:<id>'` now. A fader's value in the menu reads in dB.
- `appAuto.js` (root): `autoMake` (the clip: named "<owner> · <control>", the picked pattern's length rounded up to whole bars, two points at the control's value now, so nothing changes until a line is drawn; its block at the bar of the play marker on the first lane after the lanes in use that has room; one undo step; the Automation window and the playlist open, the block is picked), `autoPoint` (add with an id made here and kept for the moves of the same press, move, bend, flat, remove), `autoTool` (length, snap, Remove clip), `autoHover`; scope `'autoEd'` for the window's two choices.
- The Automation window (`view/autoPane.js`, `view/auto.css`; window `automation` in `data/layouts.json`, Alt+4, no button in the top bar: it opens from "Automate" and from a clip's block): what the clip moves, the place and value under the pointer in a room of fixed width, the values of the top, middle and bottom of the travel, the canvas (the clip's whole length always fits: bars, beats, steps, the line with a shade under it, the points, a ring in the middle of each stretch that bends it), a play line moved over it at screen rate while a block of the clip is under the song position (`clipTickAt`). Surface `autoEdit` (`input/surfaces/autoEdit.js`): a press on empty space adds a point on the grid (Alt off the grid) and keeps moving it while held; a point drags in time between its neighbours and up and down (Shift fine); a ring drags up and down to bend, a double-click straightens it; a right click removes a point. Tools: Length (whole bars, 1 to 64), Snap (beat, step, half, quarter, off), Remove clip.
- The playlist (`view/playlistPane.js`, `appPlaylist.js`): a clip's block is drawn in the automation colour with the clip's name and its line (looped like a pattern, from its offset). A press on it makes the clip the one the Draw tool puts down (`uiState.paintAuto`; picking a pattern anywhere takes that back) and the one the window shows; a double-click (or the block menu's Open) opens it in the window. Moving, stretching, trimming, splitting, copying and pasting work as for patterns. Removing a clip's last block removes the clip with it (one undo step: a clip lives only on the playlist). "Own copy" gives a clip's block a copy of its clip.
- `GAME.debug.autoShow(list | null)` stages the meter's `auto` report (checks and pictures; the sound thread's own reports wait until it is called with null).
- `uiState`: `auto { clipId, snap, hover }`, `autoShown`, `paintAuto`. Actions (`input/actions.js`): `autoMake`, `autoPoint`, `autoHover`, `autoTool`. Theme group "Automation" (`auto`, `auto-fill`, `auto-line-w`, `auto-point-r`, `auto-point-hot`, `auto-handle`, `auto-block-bg`, `auto-play-line`) and the steady widths `auto-axis-w`, `auto-value-w` (`view/THEMES.md`).

**Net.** `PROTOCOL` 10: the auto ops and blocks travel as ordinary edits; the song in welcome carries `autos`; a protocol 9 player is refused on hello. Nothing about the automated values is sent: every PC's sound thread works them out from the same song and the room's play position.

**Checks.** Song check group 16 (`tools/songcheck/autochecks.js`), group 0 (format 10), group 1 (every new op with undo and redo, the refused ones), group 3 (the replay recorded again: 226 edits; "what format 10 brought"), 9b (the full song has clips, one whose target is gone), group 13 (9 to 10, `song9.json`). Engine check group `auto` (`tools/enginecheck/autocheck.js`: a stepped master fader bit for bit against edits at the same blocks; the meter's values on the line for a knob, a pan, an instrument's effect and a mixer slot, nothing before, the hold after, a hand that takes it back, a jump back, Pattern mode; WAV export silent after a clip pulls the master down, the same before it; the cost) and group `convert` (`f9-notes`, bit for bit). Net check: protocol 10, protocol 9 refused, clips and points travel (a drag), the late joiner gets them. Files check: a format 9 file and `song9.json` open converted; a song with automation keeps it through a file. Play check `checkItem58Auto` (the real right click on a mixer fader, Automate, a click and a right click on the editor's line, undo, the fader following the song while it plays and holding after Stop, a hand taking it back, a block opening its clip). Steady check U1 (the window's read-out), U2 (a mixer fader moved by automation).

**Pictures.** `tools/shots.html` views `auto-menu` (a synth knob's menu), `auto-menu-mixer`, `auto-menu-seq`, `auto-playlist`, `auto-editor`, `auto-desk`; steps `{ autos: true }`, `{ ctlMenu: [who, param] }`. Pictures: `reference/shots/item58auto/`.

## Added for item 59 (the hint bar; no song, engine, net or data-format change)

- **What it is.** One hint bar at the top left, in the top bar's second row (`view/hintBar.js`). For
  whatever is under the pointer it says a name, its value now, the mouse moves and one plain sentence.
  Native `title` tooltips are gone from the views: an element names what the bar should say in
  `data-hint`, and the words live in `data/hints.json` (rule 6). The instrument window's own hint
  line is gone (one thing does one job).
- **The hover contract.** `input/pointer.js` (`hoverControl`) is the only listener: on pointer move it
  emits `controlHover` with the control under the pointer (`target`: scope and param, from
  `data-control`), a modulation handle (`source`), the element's `data-hint`, its button action
  (`action`, `id`, `group` from `data-action`), the nearest ancestor's hint (`around`), its on-screen
  `label` and its window (`win`). It is said again when the same element's hint changes.
  `appSynth.js` keeps it as `ui.synthUi.hover` and asks `redraw('hint')`, a kind nothing else draws,
  so hovering redraws only the bar. `main.js` asks the bar on every redraw; it changes the page only
  when what it says changed.
- **How the bar finds its words** (`resolve`): the control being moved (`ui.activeKey`), a mark of the
  sampler's wave, the hovered control (name and value from `paramInfo`, the sentence from
  `hints.params[...]`, else the param's own `hint` in its data file), a modulation source, then the
  element's `data-hint` key (a canvas adds the part under the pointer from its own hover state:
  `roll.grid.noteEnd`, `pl.grid.auto`, `seq.grid.cell`), its button action, its own words, the
  ancestor's hint, and last the idle line. See the "about" of `data/hints.json` for the keys.
- **Touch later.** Hover is only an action, so a press-and-hold in the input layer can emit the same
  `controlHover` later; nothing in the views listens to devices.
- **Checks.** `GAME.debug.hints.audit()` lists every visible control with what the bar says (empty
  ones first); steady cases H1 (short, long, value, idle at 1920 and 1366), H2 (the top bar's height
  across its bands) and S2 (a knob's value in the bar).
- **The top bar** is two rows of a fixed height at every width; what fits is picked by bands (theme
  values `topbar-band-wide`, `-mid`, `-tight`; see `view/THEMES.md`). Below the wide band the window
  buttons fold into a "Windows" menu (`ui.menu === 'windows'`). The workspace grid has one column
  `minmax(0, 1fr)`, so the bar can never make the page wider than the window.

## Added for item 61 (more drum types and kits; no song format or net protocol change)

**Drum types.** A pad's `type` param was an index into the twelve pads; it is now an index into `Defs.drums.types`: the twelve pads' own drums first (same indexes as before), then the types of `data/drumParams.json` `types` (`{ id, name, icon }`, only ever added at the end, so a saved value always means the same drum). `Defs.drums.families` (`[{ name, items }]`, indexes) groups every type for the Drum list; the pad param `"choices": "drums"` (the old word `"pads"` means the same) gives the choice every type's name and `choiceGroups`. Helpers in `song/song.js`: `drumTypesOf(defs)`, `padTypeName(track, defs, index)` (`padTypeOf` now bounds by the types). `padLabels` has knob names for every type. The 14 added: Long boom, Punch kick, Finger snap, Room clap, Crack, Dusty hat, Ride, Crash, Conga, Bongo, Cowbell, Clave, Tambourine, Swell.

**Song and net.** No format change: a new type is a new allowed value of an existing choice param (`max` grew), which `paramSet` and `cleanSong` clamp as always. An older play-test would clamp a new value to its last drum; players of different play-tests never jam (the version tag carries a hash of the Defs, which changed).

**Engine** (`engine/dsp/drums.js`). `DrumTrack.models` follows `Defs.drums.types`; each type's numbers are in `data/tuning.json` `engine.drums.pads[typeId]`. New models in `triggerMore`: `boom` (sine, short start jump, a slow glide into the note, saturation `sat`), `punch` (sine with a fast drop, a knock sine, a band-noise beater tick), `snap`, `dusty` (hat through a band filter, sample-and-hold grain), `ride` (metal wash with its own ratios plus a two-sine bell ping), `hand` (conga, bongo), `cowbell` (two squares, band filter, a strike burst then the ring), `clave`, `tamb` (metal jingles in bursts), `swell` (noise and metal that grow with a filter opening every 16 samples, then stop short). Room clap, Crack and Crash are the clap, snare and cymbal models with numbers of their own (`ratios` per type for metal). A voice's new parts (`glide`, `riseEnd`/`fMul`, `hold`) are off for the first twelve, so every old kit, song and built-in sound is the same bit for bit (engine check "Same sound as before"). A type may set `attackMs` for a softer start.

**Kits and sounds.** Six kits in `data/presets.json`: Long Boom (trap), Crate Corner (boom bap), Warehouse Four (house), Steel Night (techno), Rapid Break (drum and bass), Tape Haze (lo-fi), levelled like the others (kick near -22.5 LUFS). `data/sounds.json` recipes may name `make.drum` (a type id the pad plays); 11 built-in sounds from the new types.

**Screens.** The Drum choice's list is grouped by family under captions (`view/widgets/choice.js`, `def.choiceGroups`; class `is-grouped`, three columns). New symbols in `view/drumIcons.js` (conga, clave, tambourine, swell); a type without its own symbol borrows one (`icon`).

**Checks.** Engine check group `drums` adds `tools/enginecheck/drumtypecheck.js`: the data (types first in pad order, a model and knob names for each, one family each, the choice), a song keeping a new type, every new type alone (sounds; peak at most 2 dB over the loudest old drum; loudness inside the old drums' range, 3 dB either side; no click at the start; silent and its voice free at the end), every knob at both ends, the cost of a hit against the old drums, and fingerprints of every new type and kit (`drumprint.recorded.json`; re-record on purpose with `GAME.debug.engineCheck.drumPrints()`). The kit check's "all pads sound" looks over most of each pad's gap (a swell grows first). `tools/shots.html` view `inst-drum-list`, step `{ drumList: padId }`.

## Added for item 66 (the playlist clicks the FL way, patterns as long as what is in them; no song format or net protocol change)

- **A pattern's length is what is in it** (`patternFit.js`, root glue). Its length is the end of its last note (or of a
  row's own loop length, `rowSteps`), rounded up to whole bars, at least one bar. `fitEdits(song, edits)` works out,
  on a light copy, what a list of note edits (`noteAdd`, `noteRemove`, `noteSet` that changes `start` or `length`,
  `rowSet`, and a `patternAdd` in the same list) does to each pattern it touches, and returns the edits to send with
  them: a `patternSet` `lengthSteps` when the fitted length differs, and a `placeSet` for every block of that pattern
  that was exactly as long as the pattern and not trimmed from the left (offset 0): it follows the new length, up to
  the next block on its lane. `appPatterns.js` `send` appends them to the same batch, so one undo takes it all back
  and friends get it at once. `growTo` is gone (its callers in `appSeq.js` and `appRoll.js` rely on `send`).
  Not fitted: a velocity, chance, pan... change; recording (`appRecord.js` writes inside the pattern's length and
  does not go through `send`); removing an instrument. An older pattern longer than its notes keeps its length until
  its notes change. A `patternSet` `lengthSteps` in the same list wins over the fit.
- **New patterns** (the top bar's +, the fresh one after deleting the last, the first one of a song with none) are
  one bar long.
- **The sequencer's head**: "Length Auto · N bars" (a read-out, fixed width `--seq-len-auto-w`) and "Show 1 2 4 8"
  (the `patLen` tabs, now `uiState.seqShow`: how many bars the grid shows at least; this player's own view).
  `view/patterns.js` `shownStepsAt(song, ui)` = max(the pattern's length, `seqShow`); the sequencer and `appSeq.js`
  use it. Steps past the pattern's end keep the "outside" look; a hit there makes the pattern longer. A fixed
  length per pattern would need a song format change (a flag per pattern), so there is none (logged).
- **The playlist's brush** (`uiState.playlist.brush` `{patternId, lengthSteps}`, this player's own): a plain press
  on a block sets it to the block's pattern (or automation clip) and length (`placePick`); the end of an edge drag
  sets it to the grabbed block's new length (`placeResize` carries `grab`). A click on empty space puts the picked
  pattern (or clip) down at `brushLength(pl, id, fullLength)` (uiState.js): the brush's length when the brush holds
  that pattern, else its whole length; the hover picture shows the same length. With the Draw tool a plain press on a
  block does not pick it (other picked blocks are let go); the Select tool, Ctrl+click and the box pick as before.
- **Shift + drag on a block** (`placeCopy` `{origin, dStep, dLane, phase, gesture}`): while it lasts the app keeps
  `uiState.playlist.ghost` (where the copies would land, drawn faint with a dashed edge: `--pl-copy-alpha`,
  `--pl-copy-line`); on `end` the copies go in as `placeAdd` edits in one step (the originals stay; copies of picked
  blocks become the picked ones); `cancel` (Escape) drops the picture. Copies land where a move would (the nearest
  free room on the way back), never on top of a block; with no free room nothing is put down.
- **Checks**: play check `checkItem66` (17 cases; the playlist parts with real pointer events: click, edge drag,
  Shift-drag copy, Alt drag, Ctrl+click, Select tool, right-drag rub-out).

## Added for item 67 (the sequencer's look; no song format change)

- Steps are short rectangles: `--seq-step-h` (part of the row's height a step takes) centred in the row.
- Off steps take turns between two tones every beat (`--seq-step-off`, `--seq-step-off-alt`, more apart than
  before), with a thin light top edge (`--seq-step-edge`); lit steps get a bright top edge (`--seq-step-lit-edge`)
  over the velocity fill, so a soft hit still reads as on.
- Beat lines (`--seq-beat-line`, faint) and bar lines (`--seq-bar-line`, brighter) over the grid; the ruler shades
  every other beat (`--seq-ruler-alt`); the play column is a little stronger (`--seq-marker-fill`).
- The sequencer's head gained steady cases Q5 (the length read-out) and Q6 (Show 1 / 8 / 2 bars).

## Added for item 68 (fullscreen)

- The top bar's last group holds a fullscreen button (`.full-btn`, action `fullscreen`), on show at every band.
  `appWindows.js` asks the Fullscreen API for the whole page (`document.documentElement`) or leaves it; when the
  browser refuses, the game says `data/layouts.json` `fullscreenRefused`.
- `input/input.js` hears `fullscreenchange` (the button, Esc, the browser's own ways) and reports
  `fullscreenState { on }`; `uiState.fullscreen` lights the button and swaps its picture and words.
- The new browser window size reaches the windows the way any resize does (item 63); nothing else is done.
- Checks: play check `checkItem68` (3 cases), steady case T7.

## Added for item 60, light version (plain words for beginners; nothing moved)

- `data/hints.json` `screen`: words drawn on the screens themselves. A list there is a few ways of saying one thing,
  longest first; the sequencer draws the longest that fits whole in the part of the grid on show (`fitting` in
  `view/sequencerPane.js`). The sequencer's last line ("Drag a sound from the browser...") wraps into as many lines
  as it needs and that line grows to hold them (`wrapWords`; only the window's width changes it, never an edit).
- The hint bar explains the synth's parts and its sources: the block titles carry `data-hint` `blk.<part>|<name>`
  (soundPage.js, mixPage.js; the Routes title in modArea.js) and the Env / LFO / Rnd tabs `src.<kind>|<name>`
  (modBand.js), with the words in `data/hints.json` (`blk.osc`, `blk.filter`, `src.env`, `src.lfo`, ...).
- Checks: play check `checkItem60` (2 cases); `tools/shots.html` view `empty-hints`.

## Added for items 74 and 76 (Compact; steps that stand up; no song, engine, net or data-format change)

- **Compact** (item 74): one switch, `uiState.compact`, kept on this PC in the settings entry (`save.js`
  `compact`, on at first; `main.js` copies it into the uiState at start). A Compact button sits in the
  Sequencer's head and in the Playlist's head (action `compactToggle`, handled in `app.js`: flips it,
  saves, redraws both). The views set `is-compact` on `.seq` and `.playlist`; the CSS there points each
  size at its theme twin (`seq-names-w` / `seq-names-w-compact`, `pat-list-w`, `pl-names-w`, and the room
  in an instrument's line: `seq-ctl-gap`, `seq-light-gap`, `seq-line-gap`, `seq-line-pad`,
  `seq-line-end-pad`, `seq-name-pad`, `seq-new-btn-pad`, `seq-roll-btn-w`, `seq-menu-btn-w`, `pat-gap`,
  `pat-items-pad`). The plain values are the roomy look (as before item 74). `sequencerPane.js` `layout`
  reads the names column's width by the twin's name, since theme values are read from the page root.
  Every control stays in both modes; names are cut with an ellipsis.
- **Steps stand up** (item 76): a step's cell is `seq-cell-w` (0.92rem) wide, narrower than a drum row is
  tall (`seq-row-pad-h` 1.6rem); the step takes `seq-step-h` of the row's height, `seq-step-gap-x` of air at
  each side, and is made shorter rather than thinner than `seq-step-ratio` (width over height) on a tall
  line. The lane's bars use the same side air.
- **Checks**: play check `checkItem74` (5 cases: real pointer presses in both heads, widths against the
  theme in both modes, every control inside the narrow column, the setting saved, the hint; and one item 76
  case that measures a drawn step on the canvas); steady cases Q7 (the switch: both heads stay put), Q8 (an
  instrument's line in each mode) and P2 (the pattern list in each mode); `tools/shots.html` `&compact=0`.
- The pattern list's one column is `minmax(0, 1fr)` (`view/patterns.css`): a long pattern name is cut with
  … and its menu button stays in view (before, a long name widened the column; steady case P2 found it).

## Added for item 75 (the wheel over a time ruler zooms; no song, engine, net or data-format change)

- `input/surfaces/pianoRoll.js` and `input/surfaces/playlist.js` `wheel`: over the ruler (the playlist: also
  over a marker in it) a plain wheel zooms in time like Ctrl + wheel, round the step under the pointer
  (`viewChange` `zoom`, `anchor`); Alt + wheel there still changes the row height. Over the grid nothing
  changed. Words: `data/hints.json` `roll.grid.ruler`, `pl.grid.ruler` ("Wheel: zoom in or out sideways"),
  and the zoom faders' hints.
- Checks: play check `checkItem75` (5 cases: real wheel events on both rulers zoom in and out with the
  step under the pointer kept within a pixel; the plain wheel over the grid still scrolls; the hint).
## Added for item 69, the arpeggiator (song format 11, net protocol 11)

The brief: an arpeggiator per instrument, like FL Studio's channel arp with our own look and names: direction, time, gate, range, repeat, slide, chord; on piano roll and sequencer notes and on live keys and MIDI; tempo-locked to the sound clock.

**Data** (`data/arp.json`, read by `song/defs.js` `buildArpDefs` into `Defs.arp = { params, byId, times, chords }`). `times`: the step lengths in sequencer steps (1/4 = 4 ... 1/32 = 0.5, and triplets 1/4 T ... 1/32 T); `params`, each with a `hint`: `mode` Direction (Off, Up, Down, Up-down, Up-down+, Random), `time` (a choice of `times`), `gate` (5 to 100 % of a step), `range` (1 to 4 octaves), `repeat` (1 to 8 times each note), `slide` (0 to 100 % of a step), `chord` (Auto, then every chord of `data/chords.json`; `Defs.arp.chords[i]` is its steps, `[]` for Auto). Choice lists are only ever added to at the end, so a stored index always means the same thing. With the file missing, a built-in fallback (`DEFAULT_ARP_RAW`) gives the same params.

**Song** (`song/song.js`, `song/edits.js`, `song/validate.js`, `song/convert.js`, `song/store.js`). Every track carries `arp` (`defaultArp(defs)`: Off, every setting at its start value); `arpOn(track)` = a synth or a sampler whose mode is not Off. The arp is a setting of the instrument, not of its sound: a preset (`patchLoad`) leaves it alone, and it is not modulatable or automatable. Op `arpSet { trackId, key, value }` (undo: the old value); `store.js` `targetKey` `arpSet|track|key` (one drag, one undo step) and `knobKey` (the network may thin a drag). `cleanSong` and `trackAdd` keep an arp through `arpSet` (bad values clamped, unknown keys dropped). Converter 10 -> 11 (`tenToEleven`): every track gets the default arp (Off); `FORMAT_PLAYTEST[10] = '0.006'`. Old songs sound the same bit for bit (below).

**Sound thread** (`engine/seq/arp.js`, `engine/worklet/processor.js`). One `Arp` per track. After the sequencer has worked out a 128-sample block (`arpBlock`), each instrument's events go through `arpEvents`: with the arp Off the events go straight on (the arp only counts the held notes, so switching it on mid-chord picks them up); with it on, note-ons and offs only change the held notes and the arp makes its own notes: a step every `times[time]` sequencer steps, counted in samples from the sample the first held note came (the same `seqer.sps` the sequencer uses, so it follows the tempo); its walk is made from the held notes, the chord shape laid on each, and the octaves of the range (deduped, sorted, then turned for Down, Up-down, Up-down+); each note plays `repeat` times, sounds for `gate` of a step, and glides in over `slide` of a step (not the first). Random picks with `chanceRoll(trackId, tick)` (the same on every PC and every export) and never the same note twice in a row. A new note's start comes after the old one's end on the same sample. Letting go of the last held note ends the sounding note there and stops the clock; a new chord starts it again. Live keys and MIDI: with the arp on they are queued and go through the same arp at the next block's first sample; with it off they go straight to the instrument as before. Switching on or off mid-chord hands the held notes over (offs for them at the switch, then the arp; or the arp's note off, then ons for the held notes). Stop and the panic clear every arp. Swing does not move arp steps.

**Screens.** `view/arpSection.js`: direction buttons (a segment strip, group `arp:<trackId>`, handled in `app.js` `tabSelect` as an `arpSet` of `mode`), then Time and Chord (choices) and Gate, Range, Repeat and Slide (knobs), scope `arp:<trackId>`. `app.js` `paramChange` makes an `arpSet` (`current` and `redrawControl` know the scope), so the right-click menu (Start value, Type a value, Copy, Paste), Ctrl + click and a double-click work as on every knob; "Modulate with" and "Automate" stay hidden. The controls dim while Off. The synth shows the section on its Setup page (a part "Arp" after "This sound"); the sampler at the top of its Effects page, so the sound page keeps its layout. Each control's hint comes from the data file. `tools/shots.html` views `synth-arp` and `smp-arp`, step `{ arp: 'synth' | 'sampler' }`.

**Net.** Protocol 11: `arpSet` travels as an ordinary edit; the song in welcome / song carries every track's `arp`. Live notes are never sent (as before), so the arp notes a friend's live playing makes are heard only on that friend's PC, like the live notes themselves. A player on protocol 10 is refused (`version`).

**Checks.** Engine check group `arp` (`tools/enginecheck/arpcheck.js`): the data; the step timing to the sample at 120, 90, 137 and 175 bpm for 1/16, 1/8 T, 1/32 and 1/4; a start off the grid; every direction; gate; range 2 and 4; repeat; slide on and off; a chord shape on one and on two held notes; velocity; a new chord restarting the arp; notes leaving and joining; live keys with the arp on and off; Stop during a chord and with a key held; switching on and off mid-chord; a long run; and sound: an arp against the same notes written out (same events within one sample, loudness within 0.05 dB) for the synth and the sampler, arp Off bit for bit the same as no arp, silence after keys are let go, after Stop and after the panic. `GAME.debug.engineCheck.arpDemos()` renders the demo WAVs. Engine check group `convert`: `f10-auto` (`tools/oldsongs/song10.json`: song9.json opened by the format 10 code and given four automation clips, rendered by the engine of commit c29edba, before format 11), bit for bit. Song check: group 0 (format 11, the arp on every new track, the Defs), group 1 (`arpSet` with undo and redo, the refused ones), group 3 (`recorded.json` recorded again: 222 edits, 9 more `arpSet`), 9b (the full song has arps off their defaults), group 13 (10 to 11, `song10.json`).

## Added for item 72 (Init is a bare saw; no song format or net protocol change)

The synth preset `init` in `data/presets.json` is no longer "just the defaults": it is one plain saw on oscillator 1 (Plain Shapes at its saw frame, no unison, no warp, start phase the same every note), oscillators 2 and 3, the sub, the noise and both filters off, envelope 1 instant (attack 0, sustain 100 %, release 20 ms), no routes, the synth volume at 0.56 (a single note near -23 LUFS, like every other preset). `app.js` `initPatch()` reads it: the Init button loads it, and a newly added synth instrument starts as it (`addTrack`). The param defaults in `data/synthParams.json` are unchanged, because presets store only what differs from them: every other preset and every saved song sounds as before. Engine check group `presets`: "Init is a bare saw" (the data) and "Init plays a clean saw at the right pitch" (MIDI 45 and 69: pitch, harmonics 1/n, instant start, full sustain, silent after the release); play check `checkItem69And72`.

## Added for batch 1 (the Browser and the keys: items 23 D, 23 G, 26, Ctrl+S, 13 e; no song format or net protocol change)

**Preview** (item 23 G). In the Browser a click on a sound plays it; a double-click (`data-dblaction`), the small load button (`.sound-load`) or a drag loads it as before. `view/soundList.js` `opts.preview` (the Browser's lists; the instrument's preset list and the kit list keep click = load), `view/ownSounds.js` in browser mode the same. `appBrowser.js` (root) handles `soundPreview`: it makes the track the sound would be (a fresh `createTrack` in a scratch `createSong`, then the very edits a load makes: `patchLoad` through app.js `patchEdit`, or `trackSet sound` for a built-in or loaded sound), and asks `engine.preview(track, notes, {gain, waitMs, maxMs})`. The notes and numbers are `data/tuning.json` `preview` (a synth sound one note at the pitch for its kind, a sampler at its own root, a kit a short beat by pad id). A load (`presetLoad`) cuts it first. `uiState.previewId` lights the item while it is heard. Settings has the switch `previewToggle` (`settings.preview`, `uiState.previewOn`, default on); off, a click does nothing. Sound thread: `MSG_PREVIEW` / `MSG_PREVIEW_STOP`, `engine/dsp/preview.js` `Previewer`: an instrument of its own per preview (made by `processor.instFor`, the same constructor the song's tracks use), its notes timed to the sample, no strip and no effects, mixed into the master sum before the master stage at its gain (so the master, the page's volume and mute hold); it waits up to `waitMs` for its wavetables (`SynthTrack.missingTables`) or bank sounds, a new one fades the ones before out (the instruments' own panic fade), and it is cut `maxMs` after it starts. Never in the song, never sent to friends. The meter carries `previews` (a count) and `previewPeak` (for checks).

**Search** on every Browser list: the synth sounds keep the box shared with the instrument's list (`synthUi.query`, appSynth.js); the drum kits, the sampler presets and all the built-in sounds have their own (`browserSearch { id: 'kits' | 'samplers' | 'bank', value }`, `uiState.browserQuery`; `presetsForTag(presets, tag, ui, queryKey)`). The built-in sounds' one box filters both groups; a group with no match hides its caption.

**PC key letters** (item 23 D's neighbour in the brief: the piano strips). `data/keymap.json` `piano.labels` (the letter per key code); `input/keyboard.js` `labels()` turns them into `{offset, label}` (where two keys play one note, the one written later in `keys` wins: the Q row), `input.pcKeys()`, put into `uiState.pcKeys` when the key map is in. Drawn small and dim (theme `--key-pc-label`, `--key-pc-label-black`) on `view/widgets/pianoStrip.js` and on the piano roll's keys (`pianoRollPane.js` `pcLetter`), following the octave keys.

**Keys while the engine starts** (item 26). `app.js` `noteOn` lets a key through while the engine's status is `starting`; `engine.noteOn` / `noteOff` keep it in `waitingNotes` (at most `engine.waitingNotesMax`, 64, in `data/tuning.json`; given up on after `engine.lateOffsGiveUpMs`) and `playWaitingNotes` plays them the moment the sound thread is made, a key already let go `engine.lateKeyMs` later (so it is a short note, not a click). `allNotesOff` empties the list.

**Ctrl+S** saves the song to a file (the Song menu's Save, `saveFile` with `via: 'key'`, ignored off the work screen). A shortcut with `"anywhere": true` in `data/keymap.json` also works while a text field has the keyboard, so the browser's own save-page box never opens.

**Tap tempo** (item 23 D). `appTap.js` (root): the top bar's Tap button (`.tap-btn`, right of the tempo, in `.tempo-group`) and Shift+T send `tapTempo`. From the second tap the tempo box shows the average of the last taps (`uiState.tap`, `data/tuning.json` `tap`: `maxTaps`, `resetMs`, `round`), the button is lit; `resetMs` after the last tap one `songSet bpm` edit sets it (one undo step, one message to friends). Room for it: a new top bar band `is-snug` (theme `--topbar-band-snug`, 100 rem, between mid and the snug end of mid) leaves out the count-in button's caption, so the first row still fits at 1366 to about 1460 px.

**The top bar's clusters, the time and the Browser's sections** (items 84 to 86). The top bar's controls sit in shaded clusters (`view/topBar.js`, `.topbar-cluster` with `.topbar-cluster-div` between parts: `.cl-song` is the song box itself, `.cl-transport`, `.cl-pattern`, `.cl-pos`, `.tempo-group`, `.cl-windows`, `.cl-out`; Online stays outside, its players' room would show empty). The position box holds the bar (`.pos-part`) and the time (`.pos-time`, item 86): minutes and seconds from the start of the song, "00:00", with tenths ("00:00.0") only in the wide band; worked out in `meter()` from the meter's `step` (the sound clock: the play start while stopped, the song position while playing) and the song's tempo (one step = 15 / bpm s), so it follows loops and seeks exactly as the bar does. Its box keeps the room of its longest form ("100:00", the end of a 1000-bar song at 40 BPM). Bands: snug now also leaves out the game's name and narrows the song's name (`song-name-w-snug`, in the narrow band too); `topbar-band-snug` 107, `topbar-band-tight` 81. The Browser (`view/browserPane.js`) wraps each list in a `.browser-section` (`.browser-sec-own`, `-mine`, `-synth`, `-kits`, `-smp`, `-bank`), the caption a band with a stripe in the section's colour; `createSoundList` and `createMyPresetsList` mark every second line that shows `.is-alt`. Theme values: groups "Browser sections (item 84)" and "Top bar look (items 85, 86)" (`view/THEMES.md`). Checks: steady T11 (the time at 1920 and 1366), play "item 86" (00:00 at the start, goes on while playing in step with the sound clock, back at the start after the stop).

**The tempo the FL way** (item 87). `view/tempoBox.js` (`createTempoBox`, in the top bar's `.tempo-group`): the whole BPM (`.tempo-whole`) and the hundredths (`.tempo-frac`) are two number controls of `song`/`bpm`, each saying what a step is worth (`data-drag-step`, `data-wheel-step`: 1 and 0.01; `data-wheel-fine` 0.01 for Shift + wheel) and that a double-click types (`data-type-in`); the field to type in (`.tempo-input`, a plain number control) lies over them, seen only while it has the keyboard (CSS `:focus-within`). `input/pointer.js`: a control with `data-drag-step` drags one step per `stepPixels` (data/keymap.json "drag", 6 px; Shift slower by `fineFactor`), whatever the value, one gesture per drag (one undo step, thinned to friends like a knob); the wheel adds whole steps (`params.stepBy`, `input/paramActions.js`, quick notches joined into one undo step); a single click does nothing, a double-click focuses the field (Enter keeps, Escape puts the old value back, as every number box); Ctrl+click resets to 120 as before. Other number boxes are unchanged. Hints `top.tempo.whole`, `.frac`, `.type` carry their own mouse moves (`view/hintBar.js` reads a hint's `how`). Checks: play "item 87" (real pointer and wheel on both zones, double-click, Enter, Escape, Ctrl+click, one undo step per drag), steady T12.

**The mixer's look** (items 88, 89). Theme values only (`view/THEMES.md`, "The strips' shades" and "Slim strips"): the numbered strips take turns between two greys (`view/mixer.css`, `:nth-child`, the master being the first strip of `.mx-strips`), the master has its own steel-blue shade; the strips are about a fifth slimmer, and the default layout's mixer window is narrower in the l and xl sizes (data/layouts.json: 0.51 and 0.48 of the desk, were 0.58 and 0.56) with the piano roll beside it wider, showing as many strips as before (10 at 1680, 12 at 1920). The m size (a 1366 laptop) keeps its full-width mixer: no window sits beside it.

**Groups at a glance** (item 91). Look only, no behaviour: the instrument windows' boxes carry a group variable `--grp` (`view/synth/synth.css`, end: sound, filter, mod, voice, fx, list, off) that colours a stripe and a fading tint on the caption band (`::before` over `.blk-head`, `.mz-head`, `.mix-head`, `.fxl-head`, `.routes-bar`; an inset shadow on `.panel-head` in an instrument window and on the Setup page's titles) and tints the box's edge. Tool rows group their controls with `W.toolCluster` (`view/widgets/panel.js`, `.tool-cluster` in `view/workspace.css`): the sequencer's and the piano roll's tools lists hold clusters instead of the bare controls, each as tall as the row's inside. The mixer's insert side (`view/mixer.css`, end) has its own shade and caption bands; the export dialog's choices sit in two `.dlg-sec` sections (`view/dialogs.js`), and the Settings groups' captions are bands with the setting under each as the box (`view/session.css`). The playlist is left for later. Theme values: group "Grouping (item 91)" (`view/THEMES.md`, "Groups at a glance").

**Browser sections fold** (item 94). Each Browser section's caption band (`view/browserPane.js`, `.browser-fold-cap`) is a button with `data-action="browserFold"` and `data-id` (`own`, `mine`, `synth`, `kits`, `smp`, `bank`); `appBrowser.js` flips the id in `ui.browserFolded` and keeps the list in the settings save (`save.js` `browserFolded`, default `['own', 'mine']`: This song's sounds and My sounds start folded), never in the song. A folded section (`.is-folded`) shows its band only, with ▸; open, ▾. The name sits in `.browser-fold-name` (ends in "…" if the Browser is very narrow), and This song's sounds and My sounds show their count after it (`.browser-fold-count`). Theme values in "Browser sections (item 84)". Checks: play "item 94" (`tools/playcheck/item94.js`, real presses on the bands); the play check of batch 3 and steady B1 (loaded sounds' count) open the section they need first.

**Words** of all of the above are in `data/hints.json` (hints `browser.sound`, `browser.bankSound`, `browser.ownSound`, `browser.load`, `browser.loadBank`, `tapTempo`, `previewToggle`; screen `browser.*`, `top.tap`, `settings.*`).

**Checks.** Play check `checkBatch1` (real pointer presses on the Browser's items, double-click, the load button, the Settings switch, the search boxes, Ctrl+S with the download caught, Tap tempo four presses, Shift+T, item 13 e Undo then Redo pressed at once) and `checkItem26` (its own fresh page: a key pressed right after New song is heard). Steady check T8 (Tap tempo at 1920 and 1366) and B1 (a previewed sound lit and out). Pictures: `tools/shots.html` views `batch1-browser`, `batch1-keys`. How a preview sounds is not proven by any check.

## Own presets and Settings (batch 3, items 22 L, A, C)

**My sounds** (item 22 L). `myPresets.js` (root, no page, no sound): a preset of the player's own is `{id, name, kind: 'synth'|'sampler', tag, params (every param of its kind), mods, lfos, sound (a sampler's built-in sound or null), savedAt}`. Kept in a second localStorage entry, `wavehouse.mine.v1`, its own format number (it does not follow `SAVE_VERSION`, so a play-test never forgets them). Why not inside the settings entry: a synth preset is about 4.5 KB of text (all of a synth's params with routes and LFO shapes), a full list up to about 2 MB, while the settings entry is read and written whole on every volume, window or setting change; apart, those small saves stay cheap, and a full storage can only refuse a new preset, never the settings. Limits in `data/files.json` `myPresets` (`maxCount` 200, `maxNameLength` 40, `maxStoreBytes` 2000000, `maxFileBytes` 4000000). **Never trusted:** `cleanPreset` checks every preset (from storage or from a file) with the song's own rules: a scratch song (`createSong`), a fresh track of its kind, and the very edit a load makes (`patchLoad`); null when refused, else what that track then holds (in range, missing params at their default, unknown ones left out). A sampler keeps only a built-in sound: a sound file loaded into a song stays in that song (`presetFromTrack` says `soundLeft`). Files: `mineToText` / `mineFromText` / `readPresetFile` (`{kind: 'wavehouse-presets', format: 1, presets: [...]}`, extension `.whpreset.json`; errors `notAFile`, `tooBig`, `broken`, `notPresets`, `newer`, `empty`; broken presets inside are counted in `refused`).

`appMine.js` (root) keeps the list as `defs.mine` (on this PC only) so `view/soundBank.js` `soundEntry` finds `"mine:<id>"` (prefix `MINE`) like any preset: preview, load (`presetLoad`), drag and drop all go the built-in way. **Loading one into a song is a normal preset load** (`app.js patchEdit`, `patchLoad` with params, mods, lfos and `preset {id: 'mine:<id>', name}`), so a friend without it on their PC gets the whole patch and its name in the edit. Actions: `mineAsk` (the question, `uiState.mine.ask`; from the instrument window's preset bar "Save preset", `view/presetBrowser.js`, and the instrument's ⋯ menu in the sequencer, `view/seqMenu.js`), `mineName`, `mineSave` (a name My sounds has for that kind replaces it; the instrument then carries the name in the song: one `trackSet preset`), `mineRenameStart`, `mineRename`, `mineDelete` (first asks: `uiState.mine.confirm`; `sure: '1'` deletes), `mineBringBack` (the one deleted last), `mineExport` (id, or '' for all; `view/download.js`), `mineImport` (a file picker, `data-file`), `mineNoteClose`. Screens: `view/myPresetsList.js` (the Browser's "My sounds", after "This song's sounds", with the kind's symbol of item 83, its own search box `browserQuery.mine`), `view/dialogs.js` `createMineAskDialog` (in the top bar, like the question about friends' sounds), `view/mine.css`. Words: `data/hints.json` screen `mine.*`, hints `mine.*`. `GAME.debug.mine` (`list`, `reload`) for checks.

**Settings' own defaults** (items 22 A, C). `appPrefs.js` (root), the Settings rows of `view/dialogs.js` `createPrefsSetting` (`settingPick {key, value}`): `pcOctave` (the PC piano's octave shift, -3..4 by the key map; the - and = keys change and keep it too; the input layer's `setOctave`, handed to the app by `main.js` through `app.setPiano` once the key map is read), `rollSnap` (an id of `SNAPS`), `plSnap` (of `PL_SNAPS`), `noteLen` (of `uiState.NOTE_LENGTHS`: the length a new piano roll note starts with; after that the last note touched, as before). Kept in the one settings entry (`save.js`), shown as `uiState.prefs`, applied at the start (`applyPrefs`) and at once when picked. The Settings sheet scrolls inside itself below the top bar (`--settings-top`).

**Checks.** Files check: `cleanPreset` refusals, clamping, file errors, storage fallbacks, a friend's PC taking the load edit. Play check `checkBatch3` (real pointer and keys: save from the preset bar with Enter and from the sampler's ⋯ menu with Save, Replace, Escape, preview, load and undo, rename, search, delete with Keep / Delete / Bring back, export one and all, import back, a bad file and a mixed file, the four Settings rows and the - key). Steady check B3a ("Save" turning "Replace") and B3b (a snap picked). Pictures: `tools/shots.html` views `batch3-*`.

## Added for batch 5b (items 11, 28 J, 28 K, 28 F, 24 A; song format 13, net protocol 13)

**Drawn velocity and note curves** (items 11, 28 J). `data/synthParams.json` `curves` lists them (id, source, input `vel` or `note`, the words of the page, the default points: a straight line). Two new mod sources, `velc` "Velocity (curve)" and `notec` "Note (curve)" (unipolar, 0..1). A synth track keeps one shape per curve in `track.curves` (the LFO shape format); the edit is `curveSet` (like `lfoSet`), `patchLoad` takes `curves` (left out = straight lines; a preset without them loads straight lines). The sound thread draws each into a table (`SynthTrack.setCurve`, the same `drawShape` as the LFOs) and `SynthVoice.fillSources` reads it at the note's velocity or key/127. Converter 12 -> 13 gives every synth straight lines (no sound change). Screens: the Note zone of the mod band has a small curve button beside Velocity and Note; it opens the curve's page in the LFO area (the LFO shape editor, a source handle to drag, a "Straight" reset, the words of both ends under it).

**Key track** (28 K), per oscillator: `oscN.keytrack` (toggle, default on). Off: the oscillator plays `engine.keyOffPitch` (60, middle C) whatever key is held; pitch bend, coarse, fine and pitch routes still move it; the sub and the filter still follow the key. On the More face, group Paths.

**Pos spread** (28 F), per oscillator: `oscN.posSpread` (0..1, mod target, default 0). Spreads the wavetable position across the unison copies, the outer copies up to `engine.posSpreadMax` (0.5 of the table) either side, clamped at the ends. At 0 the old code path runs unchanged. On the More face, group Unison (dimmed with one copy). Voice cost: tools/voice-count measureReal (see HANDOFF of the batch).

**Sustain pedal** (24 A). `input/sustain.js` sits inside the input layer: while a pedal is down, `noteOff` actions are held back and sent when the last pedal comes up (a key played again while held restarts as before). Sources: MIDI CC 64 (`input/midi.js`, >= 64 down) and the PC key in `data/keymap.json` `piano.sustain` (Backquote, the key left of 1). Leaving the window lifts the PC pedal; a MIDI device going away lifts the MIDI pedal. A recording takes the notes as long as they sound (to the pedal's lift).

**Net.** Protocol 13: `curveSet` travels as an ordinary edit; the song in welcome / song carries every track's `curves`. A protocol 12 player is refused on hello.

**Checks.** Song check: format 13, curveSet with undo/redo and refusals, the full song with curves, cleanSong of broken or missing curves, the converter 12 -> 13 (also on the recorded `tools/oldsongs/song12.json`), the edit replay recorded again. Engine check group `curves` (`tools/enginecheck/curvecheck.js`): Key track off makes two keys the same; Pos spread changes a stack and nothing on one copy; flat and straight curves; a curve drawn while a note plays; group `convert` f12-curves: song12.json converted sounds bit for bit as the engine before format 13 (commit 2204579) played it. Net check: protocol 12 refused; drawn curves travel.

## Added for batch 5a (items 28 H and 28 I; inside song format 13, net protocol 13)

**A route's own switch** (28 I). A route (`Mod`) has `on` (boolean, left out = on, so every older song and preset loads with its routes on). `modSet` takes the key `on`; the On switch of a Routes row and of a knob's control menu send one `modSet on` (undo, friends, saved). A route that is off keeps its depth and every other setting; the sound thread skips it (`SynthTrack.setMods`), so it sounds exactly like no route; the knob's sweep counts only routes that are on. Before this a switch-off was a depth of 0 remembered on one PC (`synthUi.modOff`, gone). The format stayed 13 (13 was never published); `cleanSong` carries `on`; the edit replay was recorded again.

**Drawing tools of the shape editor** (28 H), on every LFO page and both drawn-curve pages: a strip over the editor (`view/synth/modBand.js` `shapeTools`) with the tool in the hand (Point, Step, Ramp up, Ramp down), the grid's step count (Steps, from `data/lfoShapes.json` `draw.grids`; LFOs start at `lfoGrid`, curves at `curveGrid`), Snap, and helpers on the whole shape: Clear (LFOs only: a level line at rest, the middle for Bipolar, the bottom for Unipolar), Flip (back to front), Invert (upside down), Mirror (the shape, then itself back to front). Tool, Snap and steps are this player's own (`uiState.synthUi.shapeTool`, `shapeSnap`, `shapeGrid` by page `l0`..`c1`; not saved); the view hands them to the input layer inside `hit()`. Step / Ramp: press and drag across the grid; each cell the pointer passes (and those it jumped over, heights on a straight line) is replaced; one `lfoSet` / `curveSet` gesture = one undo step. Point with Snap: a moved or added point lands on the nearest grid line (Shift moves freely). The maths is pure and shared: `input/shapeTools.js` (`paintSpan`, `paintCell`, `flipShape`, `invertShape`, `mirrorShape`, `flatShape`, `tidyPoints`). No new data: a stair is points two by two at the same x (the song always accepted equal x; screens and sound thread draw the later point from there on). Flip turns each bend the other way (the exact mirror of a power curve is not one; flipping twice gives the shape back exactly). A paint that would need more than 64 points leaves that cell as it was. Theme values `shape-cell`, `shape-tool-on`, `shape-tool-bg`; words in `data/hints.json` (`shapeTool.*`, `shape.*`, `route.*`). Actions `shapeTool`, `shapeSnap`, `shapeDo`.

**Checks.** Song check: `modSet on` (and refusals), `modAdd` with and without `on`, the full song with routes off, song12 converts with every route on, the edit replay recorded again. Engine check group `curves`: a route off sounds bit for bit like no route (loaded off or switched by an edit); an LFO drawn as stairs plays. Play check `checkBatch5a`: every tool, the Steps box, Snap, the four helpers and the curve page with real pointer events; the route switch in the Routes row and in the control menu.

## Added for item 81 (preset packs by style; no song format or net protocol change)

**Data.** `data/presetPacks/index.json` names the pack files (`packs`: file names, in the order shown), and each file is one style of music: `{ about, id, name, synth: [presets] }`, the presets written exactly like those of `data/presets.json`. `dataLoader.js` reads the index and the files into `raw.presetPacks` (a list); `buildDefs` (`song/defs.js` `presetPacks`) puts their sounds after the sounds of `presets.json` in `Defs.presets.synth`, each with `genre` = its pack's id and `genreName` = its shown name, and lists the styles in `Defs.presets.genres` (`{ id, name }[]`). A pack sound whose id is already taken is left out. A song never stores a genre: loading a pack sound is the same `patchLoad` as any other. To add a style: add a file and name it in the index.

**The macros of a pack sound** are always used the same way (Macro knobs have no names of their own yet): Macro 1 = Tone (brighter), Macro 2 = Movement (wobble, vibrato, sweep), Macro 3 = Space (longer tail, wider), Macro 4 = Grit (drive, fold, dust). The mod wheel and velocity are routed where it is musical. A preset cannot carry effects (reverb, delay, chorus live on mixer tracks), so "Space" is the tail and the width, not a reverb.

**Screens.** `view/soundList.js`: a second row of filters under the kinds, one per style (`data-group="presetGenre"`, shown only when the list has sounds with a style; `uiState.presetGenre`, `''` = all). It narrows together with the kind (Trap and bass = the trap basses), and previous / next preset follow it (`presetsForTag`). The search box of the synth sounds now finds a sound by its name, its kind or its style, every word typed ("trap bass").

**Tools.** `tools/preset-demos.html` (`tools/presetdemos/page.js`, phrases in `tools/presetdemos/phrases.json`): renders each pack sound playing two bars suited to its job, silently, and shows peak, loudness and the loudness rule's number; by hand it gives each sound a small player (with `?mute=1` none). `window.GAME.debug.presetDemos.run({ ids, wav })` gives the numbers and the WAVs to a test driver. The demo WAVs for the ear are kept in `reference/demos/presets/<style>/` (never committed), listed in `reference/demos/presets/README.md`.

**Checks.** Engine check group `packs` (`tools/enginecheck/packcheck.js`): the packs are read; no two sounds share an id or a name; each pack sound is written right (known params inside their ranges, routes from real sources to controls that take modulation, macros 1 to 4 in use), loads through `patchLoad` with every value kept as written, follows the loudness rule of the other presets (one note within 2 LUFS of its kind's target, three notes peaking under -1 dBFS; `audit.js` `presetLoudness`), has no click at a note's start or end, sounds, stays under 0 dBFS with three keys hit as hard as possible, has no DC and falls silent after its release. The groups `presets`, `quality` and `prints` walk only the sounds of `data/presets.json` (a pack sound has `genre` and is skipped there), so they take as long as before; the pack sounds are done once, in their own group, with a rest after each sound so the list does not pin a core (`&rest=` in ms, 400 unless said; about two minutes for 118 sounds). Pictures: `tools/shots.html` views `item81-styles`, `item81-styles-kind`, `item81-styles-synth`. How a sound sounds is not proven by any check.

## Added for batch 6 (items 23 F and 23 L; no song format or net protocol change)

**Shortcut help screen (23 F).** `view/helpScreen.js`, mounted in the top bar like the other dialogs; `ui.menu === 'help'`, its search text `ui.helpQuery` (`helpSearch { value }`, appSongs.js). F1 opens it from anywhere (a `data/keymap.json` shortcut `menu { id: 'help' }`, `anywhere`, so it works while typing and holds back the browser's own help), and so does Song File ▸ Shortcuts…; Escape (also in its search box: a text field with `data-escape` sends that action, `input/keyboard.js`), the × and the backdrop close it. Everything on it comes from the data files: `helpSections(keymap, hints)` lists every shortcut (placed and named by the new `help` block of `data/keymap.json`: `windows`, `actions`, `mouse`, `names`, `keys`), the PC piano, every hint of `data/hints.json` that has a `how` (placed by the windows' `hints` key lists), and the moves of each kind of control (`hints.how`). The play check fails when a shortcut has no `help.actions` line or a hint with a `how` lands in no window, so a new shortcut or hint must be given its place there. main.js passes `data/keymap.json` to the workspace (`ctx.keymap`); the input layer still reads its own copy. Theme values `help-*` (group "Shortcut help (batch 6)").

**Stems (23 L).** Export WAV has "One file (the mix)" / "Each mixer track as its own file" (`ui.tabs.wavSplit`), for any range (song, loop, pattern). `engine.renderStems(defs, song, options)` plays the same render as `renderWav` (`wavPlan`) and taps, beside the full mix, what each place adds to the master sum: every instrument straight into the master (by track order) and every numbered mixer track that sound reaches and that routes into the master (`stemTaps` in `engine/engine.js`). The sound thread (`processorOptions.stems`, `StemTap`) writes each tap to its own output channel pair (the master sum before and after the place, so its own fader and pan are in, the master's effects, fader and limiter are not); up to 15 per render, fewer for a long song (a render holds all its channels for the whole song: `data/files.json` `stems.renderMB`, 400 MB), so a long song with many tracks takes several renders. Sound a mixer track sends into another mixer track is in that other track's stem, so the stems add up exactly to the master sum. appSongs.js names the files "<song><range label> - <track>.wav" (`safeFileName`; mixer track name, or "Mixer track N"; the instrument's name), leaves out stems under `data/files.json` `stems.silentPeak`, and saves them one after another (`stems.gapMs` apart); the dialog then lists each with a Save button and "Save all again" (`stemSave { id }`), for a browser that saved only the first. Muted lanes, muted tracks and solos act as in the full export. Engine check group `stems` (`tools/enginecheck/stemcheck.js`).

## The playlist now: lanes, block mute, FL's mouse and the tool row (song formats 14 and 15, net protocol 15)

One current description of what batch 4 (item 17 E: lane mute, song format 14), item 92 (FL's mouse, the playlist part), song format 15 (block mute, lane names and colours, zoom to an area), item 95 (the tool row and the snap menu) and the playlist half of item 91 (grouping) built. The playlist's earlier rounds: "Playlist features (song format 3)", "Added for item 66" (clicks the FL way, patterns as long as what is in them) and "Added for item 75" (the wheel over a time ruler zooms). Jon's ruling for its mouse (`archive/notes/item92-fl-mouse-gaps.md`): "Anything that FL does, do it." What each gesture means is written at the top of `input/surfaces/playlist.js`; everything goes through the input layer and existing edits.

**In the song** (`song/README.md`, "Playlist lanes and block mute"). `song.lanes` holds what a lane ("Track N") has of its own: `muted`, `name`, `color`, only keys away from their start value (`laneMuted`, `laneInfo`, `laneLabel` in `song/song.js`); the edit is `laneSet`. Every block carries `muted` (`placeSet` / `placeAdd`). The converters 13 -> 14 (`lanes: {}`) and 14 -> 15 (every block `muted: false`) change no sound.

**In the sound.** `placementSilent(song, pl)` in `song/song.js` (the block muted, or its lane muted) is the one test, used by the sequencer (`engine/seq/sequencer.js`, `act` and item 73's rivals: a silent block counts as not there, so the block of the same pattern under it plays), by the WAV export's song end (`engine.renderWav`) and by `autoLines` (`song/auto.js`: automation on a muted block or lane moves nothing). A muted block sounds exactly like a block taken away. The sound thread treats `laneSet` like a block edit (read live; the automation lines are worked out again). A note already sounding when its block or lane is muted rings to its own end.

**The lane header** (`view/playlistPane.js` `drawNames`).
- **The light** (a small dot at the row's left edge, `view/playlist.css`; a `data-action` button `laneMute { lane }`, `appPlaylist.js`): lit while the lane plays, dark while it is muted; a click toggles it with one `laneSet` edit, shared with the room and undone like any edit. No solo on a lane (the manager's pick). A muted lane's name is dimmed and its blocks get the quiet wash (`--pl-block-quiet-wash`); the light uses the sequencer's light colours (`--seq-light-*`).
- **The name and colour.** The header shows the lane's name or "Track N"; a coloured lane gets a tint and a strip in its colour (`--pl-lane-tint`, `--pl-lane-strip-w`). A click on the name picks the lane (`lanePick`); a double-click or F2 opens its menu with the name ready to type (`laneRename`; F2 names the lane under the pointer, else the one picked); a right-click opens the menu (`laneMenu`, `view/playlistMenu.js`): name, colour (none or one of 12), Mute all clips, Unmute all clips, Insert one, Delete, Clone, Move up, Move down (`laneTool`).
- **Moving lanes.** Insert, delete, clone and move are one `batch` of block (`placeSet lane`, `placeRemove`, `placeAdd`) and `laneSet` edits worked out by `relane` in `appPlaylist.js` and sent by `sendLanes` (through `batchOf`, so a change of more than one batch's worth is not refused). Insert and clone need the last lane empty, else the player is told. **Shift + wheel over a lane's name** moves the lane (`laneMove`, the same swap): its blocks, mute, name and colour trade places with the next lane's; while the wheel goes on over the same name (800 ms) the moved lane keeps moving; each notch one undo step. The wheel reaches it through a generic `data-wheel-action` attribute in `input/pointer.js` (`data-wheel-shift="1"`: only with Shift).
- Not built: FL's per-track height ("Size": lanes share one row height, the row-height fader; a height per lane would change every hit test) and solo on a lane.
- Words: `data/hints.json` `pl.lane`, `pl.laneMute`, `pl.laneMuted`.

**The mouse** (item 92 and song format 15; each gesture is one undo step).
- **Right-drag rubs out along the path.** A fast drag gives only a few pointer events, far apart: each move rubs out every block the straight line from the last place crosses (`input/pathHit.js`, a pure stroke-through-boxes test any surface can use). A right press on a block removes it at once.
- **Shift + drag on empty space, Draw tool: a paint run** (`placePaintRun`). The press paints one block as a click does; the drag fills every slot of the brush's length, counted from that block, that the pointer has passed (left or right), on the press's lane, where the whole slot is free (`placeAdd ifFree`). Ctrl + drag boxes; Ctrl + Shift + drag adds the box to the picked blocks (Shift + drag with the Select tool too).
- **Shift + Alt + wheel over a block** nudges it (every picked block when it is among them) by the snap, later when the wheel turns up: a `placeMove` that stops at the nearest free place, each notch (or wheel event) one undo step, like an arrow key.
- **Shift + drag on a block's edge** resizes it exactly like a plain edge drag (both ends, item 19) and leaves the picked blocks as they are.
- **The knife: right-click and hold on empty space** (`HOLD_MS`, 350 ms, `input/surfaces/playlist.js`), then drag. While the button is down `ui.playlist.knife` holds the line and where each crossed block would be cut (the middle of the line's part inside it, at the nearest grid line, Alt single steps); the view draws the line dashed and a cut mark on each block (`--pl-cut-line`). Let go: `placeSlice` cuts them all; Escape puts the knife away. A right press on empty space dragged at once still rubs out. The Slice tool (below) does the same with the left button.
- **Muting blocks** (FL's ways): the **Mute** tool (a click mutes or unmutes a block, a drag over blocks mutes or unmutes each one it crosses, the first block decides which); a **double right-click on empty space** picks the Mute tool (`secondaryDouble` in the surface handlers, `input/pointer.js`); **Right Alt + click** on a block mutes or unmutes the picked blocks, or that block (`input/pointer.js` knows Right Alt by its key code, `mods.altR`, and does not count it as Ctrl, because Windows sends Right Alt as Ctrl + Alt); **Alt+M** mutes and **Alt+Shift+M** unmutes the picked blocks (`data/keymap.json`). Edits `placeMute`, `placeMutePicked`. A muted block is drawn greyed (a canvas filter, `--pl-block-muted-gray`, `--pl-block-muted-bright`).
- **Zoom to an area.** Ctrl + right-drag in the playlist or the piano roll draws a box (the existing box drawing) and zooms to it (`zoomArea`); Ctrl + right click without a drag goes back to the view before (`unzoom`; `ui.playlist.unzoom`, `ui.roll.unzoom`), and with none shows the whole song (pattern) and then comes back. Ctrl + Shift + right click on a block zooms to that block. Nothing of the song changes.
- **Double-click on the ruler switches the loop off** (FL's "delete the time selection"; the session keeps where the region was, shown dim, so the Loop button brings it back). Markers come from the **+ Marker** button and **Alt+T** (FL's key), both at the play start.
- Kept from before: both-end resize (19), the wheel over the ruler zooms (75), a ruler drag sets the loop (79), a click on empty space with blocks picked only lets go (66). The paint preview hides while the knife is out and where a block now lies.

**Net.** Protocol 15 (with song format 15): `laneSet` and the blocks' `muted` travel in ordinary edits, a lane's Insert, Delete, Clone and Move as one `batch`; the song in welcome / song carries `lanes` and every block's `muted`, so a late joiner gets them. An older protocol is refused on hello.

**Checks.** Song check: formats 14 and 15, `laneSet` and block mute with undo, redo and refusals, the full song with them, the converters 13 -> 14 and 14 -> 15 (also on the recorded `tools/oldsongs/song13.json`, `song14.json`), the edit replay (`tools/songcheck/recorded.json`, last recorded for format 15). Engine check groups `lanes` and `Block mute` (`tools/enginecheck/lanecheck.js`): a muted lane or block sounds bit for bit like the song without its blocks (with item 73's overlap: the lower block plays), automation on a muted lane or block, an empty lane, every lane, a mute while playing, the WAV export byte for byte; group `convert` f13-lanes and f14-blocks: the converted songs sound bit for bit as the engines before formats 14 (commit 0a2ceee) and 15 (commit d082b48) played them. Net check: lane mute, block mute, a lane's name and colour and a lane inserted travel and undo. Play checks: the lane light pressed by hand (mute, undo, redo, unmute, another lane; the name column does not move); `tools/playcheck/item92playlist.js` (`?only=item92pl`): every item 92 gesture with real pointer, modifier and wheel events, undo of each, Escape on the knife, and the old ways that stay; `tools/playcheck/fltrack.js` (`?only=fltrack`): every format 15 gesture with real pointer, key and wheel events. Pictures: `reference/shots/item92b/` (knife and paint run, 1366 x 768), `reference/shots/fltrack/`.

**The tool row (item 95).** The Playlist's head starts with a magnet button and six mouse tools, FL's set less the ones Jon left out (Delete: right click does it; Slip; the Zoom button: Ctrl + right-drag and Ctrl + wheel stay). `createToolRow` in `view/playlistPane.js` builds it from `PL_TOOLS` (`uiState.js`); the symbols are our own line art in `view/toolIcons.js` (`toolIcon(name)`, paths on a 20 x 20 grid drawn in the button's colour). A tool button is a `tabSelect { group: 'plTool', id }`; its hint is `tabSelect:plTool:<id>` in `data/hints.json`. FL's tool keys (P, B, T, C, E, Y) all play the PC piano here, so no tool has a key; the hints say so.

| Tool | What it does here |
|---|---|
| Draw | A click puts the picked pattern down (as long as the block last clicked or stretched); a drag moves or stretches blocks. |
| Paint | A drag paints a run of blocks; a right-drag rubs out. |
| Mute | A click mutes or unmutes a block; a drag over blocks mutes or unmutes each (the first decides). |
| Slice | A click on a block cuts it there; a drag draws a cut line through every block it crosses; Shift slants it. One undo step. |
| Select | A click picks, a drag draws a box. |
| Playback | While held, the song plays from the snapped point under the pointer (a drag scrubs); on release it stops and the play start goes back. It goes through the shared `play` and `seek` session ops, so the room hears it like Play. |

**The snap menu.** The magnet opens a list in FL's order (`data/playlistSnap.json`, words in `data/hints.json` `pl.snap.<id>`): Main | Line, Cell, (none) | 1/6, 1/4, 1/3, 1/2 step, Step | 1/6, 1/4, 1/3, 1/2 beat, Beat, Bar | Events, Markers. `ui.playlist.snap` holds the id (the Settings default `plSnap` too; the old numbers 16, 4, 1 are read as Bar, Beat, Step). `plSnapRule(pl, ui)` turns it into a unit in steps and a mode: Line and Cell use the drawn grid (`plGridStep`; Line rounds to the nearest line, Cell floors to the cell), Events and Markers pull to the starts and ends of the other blocks or to the markers within `pullPx`, (none) is single steps, Alt is always single steps. There is no global snap, so Main follows the top bar's Snap button (the recording snap): on, the piano roll's snap when it is whole steps; off, no snap. Sizes finer than a step (1/6 to 1/2 step, 1/6, 1/3 beat) are listed but cannot be picked: blocks sit on whole 16th steps in song format 15. Making them work would take block positions in ticks (`TICKS_PER_STEP` 24) with a converter, the sequencer's block scheduling, the net protocol, split, loop and paint, and proof that every old song renders the same.

**Grouping (item 91, the playlist half).** The head's controls sit in shaded clusters (`.pl-cluster`: tools and snap | Block, + Marker, Loop | Follow | zooms and Fit | Compact), as tall as the head's inside so nothing below moves. The pattern list is a section with a caption band, a stripe in each pattern's colour and every second row lighter; the lane names take turns in two greys (a lane colour tints over them); the ruler has a full-height line every fourth bar and the marker lane is a band of its own. Theme values `pl-cluster-*`, `pl-pat-*`, `pl-name-bg*`, `pl-ruler-bar4`, `pl-marker-band*` (group "Playlist grouping (item 91)"), set to item 91's numbers so the two can later share one set.

**Checks.** Play check `tools/playcheck/item95.js` (also alone with `?only=item95`): every tool with real pointer events, the hint of each, the menu (labels, groups, the marked one, fine sizes refused), where a click lands for each snap, Events, Markers, Paint, Mute, Slice (click, drag, slant, undo), Select, and Playback (sound starts muted, the meter plays, release stops and puts the start back). Steady check case P5: the head's buttons stay put through every tool, snap and the open menu.


## Added for item 64, part 2 (phone mode; no song format or net protocol change)

Jon: "I would like this to be easy to use on phone too." Part 1 (`input/touch.js`) turned fingers into the mouse's presses. Part 2 lays the screens out for a phone. Nothing here changes the PC's layout: every rule is under `.is-phone`, and the parts made only for a phone are made only in phone mode.

**When.** `input/device.js` `phoneMode(window, layouts.phone)`: `?phone=1` on, `?phone=0` off, otherwise on when every pointer is a finger (`(pointer: coarse)` and no `(any-pointer: fine)`: a touch laptop stays a PC) and the screen's short side is at most `data/layouts.json` `phone.maxShortSide` (820 CSS px: phones, a 768 x 1024 tablet). Decided once at start (`ui.phone`); `main.js` marks the page's root `html.is-phone` and hands `phone` to the workspace.

**One window at a time** (`appWindows.js`). `ui.phoneTab` is the tab on show: `sequencer`, `pianoroll`, `playlist`, `mixer`, `instrument`, `browser` (`PHONE_TABS`), or a window with no tab (the Automation window). `phoneTab { id }` (the phone bar's tabs) sets it; `phoneFit()` (called from `changed()`, `picked()`, `deskResized()`, `fresh()`) hides every other window (an instrument window shrinks), shows the tab's window, maximises it and brings it to the front. The Instrument tab is the picked track's instrument (opened when it is not). Every other way a window opens goes to a tab in phone mode: `toggle` (window keys), `show` (the "open in" links: a block's pattern, the Automation window), `openInstrument` (a name in the sequencer). The Browser tab sets `ui.browserOpen` and shows the sound browser over the desk (`.ws-side` absolute, `view/phone.css`), so the desk never changes size. Phone mode saves no layout (`flush` returns at once): the PC's layouts stay as they were.

**The screen** (`view/workspace.js`, `view/phone.css`, theme group "Phone (item 64)").
- The phone bar (`view/phoneBar.js`): six tabs along the foot, our own line symbols over (on a low screen: beside) their names. Words `data/hints.json` screen `phone.tab.<id>`.
- The top bar (`view/topBar.js`, `ctx.phone`): row 1 play, stop, Pattern / Song, the position (bar only), More; row 2 the pattern picker, the tempo; row 3 the sticky Shift / Ctrl / Alt, undo, redo. From 800 px wide the three rows are one. More (`ui.menu === 'more'`) opens a sheet under the bar with the rest of the PC's bar: name and play-test number, the song and its Song File menu, loop, record, metronome, count-in, snap, Tap, Online, load, your volume, fullscreen. The sheet stays open under the Song File menu and the Online panel. The hint bar is left out (a finger does not hover).
- A window fills the desk: no title bar (the mixer keeps its tool bar), no buttons, no edges. The tray is left out. Tool rows wrap on a tall screen and scroll sideways on a low one.
- Sizes: `--phone-touch` (40 px) for buttons, tabs, the sequencer's rows; `--phone-fs-min` (12 px) for the two smallest text sizes. The sequencer reads its sizes from the page's root, so `html.is-phone` puts `--seq-cell-w` (`--phone-seq-cell-w`, 30 px), the row heights and the names column there (`!important`, over the theme's inline values); on a phone held upright (under 600 px) the names column drops the solo, the knobs and the mixer number (they show on its side, and through the line's menu and the Mixer). Its steps scroll sideways under the names column. The workspace reads the theme's sizes afresh when the screen turns (`W.clearTokens()`).
- The synth and the sampler: `phoneFloor` 1 in the instrument window's kinds (`data/layouts.json`): on a phone the panel is never drawn smaller than its own size; below its design size it folds and scrolls as in the last resort of item 50.
- The mixer: the strips are `--phone-mx-strips-h` tall (not the window's height), the fader taking the larger share (`--phone-mx-fader-share`). Upright, the picked strip's slots and routes sit under the strips across the whole width; on its side they stay beside them. Strips nothing plays into are drawn less faint (`--phone-mx-unused-alpha`). Upright, the sequencer's add buttons sit as Synth | Drums over Sampler (`--phone-seq-new-h-narrow`).
- Copy, Paste, Dup buttons (`view/phoneBar.js` `createEditButtons`) on the piano roll's and the playlist's tool rows in phone mode: the actions `copy`, `paste`, `duplicate`, acting in the window on show.

**Sticky keys** (`input/sticky.js`, in the input layer). Buttons with `data-sticky="shift"|"ctrl"|"alt"` toggle a latch (`input/input.js` click), reported as `stickyMods { shift, ctrl, alt }` (`ui.sticky`, for lighting only). While latched, the key counts as held for every pointer event: `input/pointer.js` reads keys through `K(ev)` (`sticky.keysOf`), so `modsOf()` (surfaces), fine drags, Ctrl + click resets, Alt actions, item drags' copy, and every `data-action` click's and toggle's `mods` carry it. `GAME.debug.sticky()` reads the latch.

**Checks.** Play check `tools/playcheck/phone.js` (`?only=phone`): frames of 390 x 844, 844 x 390 and 768 x 1024 with `?phone=1`: each tab alone and maximised, nothing moving between tabs, no sideways page scroll, everything that can be pressed in view and on top or in a box that scrolls to it, targets of at least 38 px, no text under 12 px in the bars and tool rows, the sequencer's rows a finger tall, the More sheet; at 390 x 844 the sticky Ctrl (a tap on the piano roll draws a box instead of a note; a mixer light's click carries Ctrl) and the Copy / Paste / Dup buttons. Resize check walk `P`: the phone turned on its side, made a tablet and turned back on three tabs. Pictures: `tools/shots.html?view=phone-seq&phone=1&w=390&h=844` (also `phone-roll`, `phone-playlist`, `phone-mixer`, `phone-inst`, `phone-drums`, `phone-browser`, `phone-more`, `phone-sticky`), kept in `reference/shots/phone/`.

**Not proven.** No real phone has been tried: how big the targets feel, whether the browser's own bars cover the phone bar (`100dvh` and the safe area are used), and how a sound gets from the Browser tab into the song (a tap on a sound previews it, its load button loads it; dragging across tabs is not possible).

## Added for item 134, part A (envelopes and LFOs closer to what sound designers know; song format 19, net protocol 20)

**New synth params** (`data/synthParams.json`; none is a mod target; N = 1..6, E = 1..4). Builder B's controls show each one only when its id exists:

| Param | Kind | New sound | Old song / preset gets | What it does |
|---|---|---|---|---|
| `lfoN.beats` | choice, grown at its end only (22 now) | 1/4 | the same index | adds 1/64, then the dotted and triplet lengths from 1 bar to 1/32. Names end in " dot" / " tri" (`data/tuning.json` `lfoSyncBeats`, shared with the random sources, whose own list stays 14 long) |
| `lfoN.anchor` | switch, "Bar lock" | off | off | a Free LFO on Tempo takes its place in its cycle from the song position while the song plays (cycles start on the bar; Phase shifts it). Stopped, or not Free, it does nothing |
| `lfoN.dir` | choice: Forward, Backward, Back and forth | Forward | Forward | how the shape is read: Backward = 1 - phase; Back and forth = forward over the first half of the cycle, backward over the second (one cycle still takes the time the rate says) |
| `lfoN.loopStart` | 0..1, "Loop from" | 1 | 1 | Envelope mode: while the key is held, a phase past the end jumps back to `loopStart + (phase - 1) mod (1 - loopStart)`; released it runs to the end and stays. 1 (above 0.9999) = no loop |
| `lfoN.beatTimes` | switch, hidden | on | off (its `missing` value); the built-in presets and packs carry 1 (none has a tempo LFO with an ms Delay or Rise, so none changes) | on: while Tempo is on, Delay and Rise come from the two lists below; off: the ms knobs |
| `lfoN.delayBeats`, `lfoN.riseBeats` | choice: Off, 1/32 ... 4 bars | Off | Off | Delay and Rise as note lengths (`lfoTimeBeats`) |
| `envE.sync` | switch, "Tempo" | off | off | stage times are note lengths |
| `envE.attackBeats`, `holdBeats`, `decayBeats`, `releaseBeats` | choice: 0, 1/64 ... 4 bars | 0, 0, 1/4, 1/8 | the same | used while `envE.sync` is on (`envSyncBeats`); worked out from the tempo every block. A route on the stage's ms knob scales the note length by how far it moves that knob on the note |
| `envE.retrig` | switch, "Restart in legato" | off | off | in Legato, a new note (a key pressed while another is held) starts this envelope again from where it is; going back to a still-held key does not |

**"missing" for any kind of param** (`song/defs.js`): item 118's `missing` (what a stored thing that lacks the param gets) now works for choices and switches too, and for synths (`normParams` in `song/edits.js`): a patch or a stored synth without `lfoN.beatTimes` gets 0, a brand new synth (`createTrack`, `trackAdd` without params) gets the default 1. So every My sound saved before keeps its Delay and Rise in ms; the built-in presets say 1 themselves.

**Macro names.** `track.macroNames` {macroId: name} on a synth, left out while none has a name. Edit `macroName { trackId, macro: 'macro1'..'macroN', name }` ('' = back to its own name; undo gives the old name). `patchLoad` on a synth may carry `macroNames` (left out = none, like a kit's `padNames`), and its undo always carries them; a preset (`data/presets.json`, the packs) may carry `macroNames` too (`song/defs.js` keeps them). The screens that build a `patchLoad` from a preset or a copied sound (`app.js`, `appSongs.js`, `myPresets.js`) must pass `macroNames` along for names to travel with a sound (builder B / the manager).

**Engine.** `engine/dsp/slots.js` finds the new params with `opt()` (-1 when the data lacks them). `SynthShared` gets `songStep`, `sps`, `playing`, set by the processor before every small block. `SynthTrack.render` works out the envelopes' note-length times (`envSyncMs`) and the Bar lock (`lfoLocked`, `lfoFree` from the song position) every block; `lfoDelaySamples`, `lfoRiseSamples` and `onceEnd` are the one place for Delay, Rise and loop-back, used by the voices and the shared LFOs alike; `lfoRead` (`synthVoice.js`) reads a shape with its Direction. At the old-song values every expression is the same arithmetic as before, so old songs render bit for bit (engine check `convert`, f18-lfo).

**For the LFO playhead on screen** (`view/synth/lfoPlayhead.js`): the phase p (0..1) moves as before (Hz or tempo length), with three changes: (1) Direction maps the drawn position: x = p, 1 - p, or (p < 0.5 ? 2p : 2 - 2p); (2) Envelope mode with Loop from below 1: while a key is held, p past 1 becomes `loopStart + (p - 1) mod (1 - loopStart)`, released it stops at 1; (3) Bar lock (Free, Tempo on, song playing): p = frac(songStep / (beats x 4) + Phase), songStep the song position in 16th steps. Delay and Rise in note lengths: beats x 60 / BPM seconds.

**Checks.** Song check: format 19 and the converter (song18.json converts with every new knob at its old-song value), `macroName` in every op test, the edit replay re-recorded. Engine check: group `item134` (each setting does what it says, on a SynthTrack in the page), `convert` (the format 18 song bit for bit). Net check: protocol 20 refuses a protocol 19 player; LFO settings and macro names travel and undo on every PC.


## Added for item 134, part B (the synth window's envelope, LFO, source and oscillator layout; no song format or net protocol change)

Only the view and input layers changed (plus the macroNames fix in `app.js`, `appSongs.js`, `myPresets.js`). Every new control asks for the same named edits as before (`paramSet`, `lfoSet`, `curveSet`, `modSet`, `macroName`, `batch`).

**Synth pages.** The tabs read Osc, Mix, Effects, Matrix, Setup (`SYNTH_PAGES` in `view/synth/synthPanel.js`); their ids stay `sound`, `mix`, `fx`, `routes`, `setup`, so saved habits and the tools keep working.

**Envelope block** (`view/synth/modBand.js`, `view/widgets/envelope.js` `createTimedEnvelope`, `input/surfaces/envShape.js`). The picture is drawn on a real time scale (`fitSpan` fits the four times to 85 % of the width; zoom in / out / lock buttons in its tool column keep `su.envZoom` per envelope; in Beats the marks are note lengths). Its four points are dragged: peak = attack, next = hold, next = decay (up and down = sustain), last = release; bend dots on the slopes set the three curves. A drag is one gesture (one undo step); Escape puts the values back; Shift is fine. Under it, five numbers (times in ms or note lengths, sustain in dB for the volume envelope) over five knobs, and an ms / Beats switch (`envE.sync`). Loop is a small switch in the picture's corner; "Restart in legato" (`envE.retrig`) is in the envelope's ⋯ menu. The bend knobs and Loop left the face.

**LFO block.** Left: three mode rows (Free / Retrig / Envelope = `lfoN.mode` 0, 1, 2) and Mono (the old "Shared"). Middle: the picture; under it the shape name with ‹ › (`ACTION_LFO_SHAPE_STEP`) and the list, Direction, Grid and Up (`su.shapeGridY`, steps up and down for snapping). Right: the tool column, its ⋯ menu holds Clear, Flip, Invert, Mirror, "Older routes" polarity and "Delay and Rise in beats". Bottom row: Bar lock, Hz / Tempo, one rate knob (Hz, or a length knob over the straight lengths: scope `len:<trackId>`, param `lfoN.len`, which `appSynth.js` turns into a `paramSet` of `lfoN.beats` with `lengthIndex`, `view/synth/lfoLength.js`), Tri and Dot (`lfoN.tri`, `lfoN.dot` on the same scope), Rise, Delay (ms or note lengths), Smooth, Phase. In Envelope mode a loop-back marker on the picture's lower edge drags `lfoN.loopStart`. In the picture, Shift + drag draws steps with any tool, Alt snaps while held.

**Band menus.** One floating sheet for the band's ⋯ menus (`su.bandMenu`: `env:i`, `lfo:i`, `crv:k`; `ACTION_BAND_MENU`), outside the scaled panel in `band.menus`, placed at its button like the shape sheet.

**Routes one way.** `app.js` `modAssign` makes a route from an LFO or random source `way: 'one'`; others keep `''`. `view/synth/binder.js` `routesOf` gives the knob a `modRange` [lo, hi]; `view/widgets/knob.js` draws the ring over that span (one side for one way, both for two). The way is switched per route by the Matrix's Way button, the knob menu's ↑ / ↕ button (`view/synth/controlMenu.js`), and Shift + Alt + click on the knob (`input/pointer.js`, `ACTION_MOD_WAY`).

**Source tabs, Velocity / Note, the foot.** One line of tabs: Env 1-4, LFO 1-6, Rnd 1-2, Velocity, Note. The band's right column stacks the Velocity / Note zone (the picked curve, `su.noteTab`, with its Curve handle and ⋯ menu: Straight, Flip, Invert, Mirror; Rand 1, Rand 2 and Vel sense beside it) over Voicing (Mode, Voices, Glide, Bend, When). Pitch bend, Mod wheel and the bend range sit in the window's foot, left of the keyboard (`synthPanel.footSources`, placed by `view/instrumentPanel.js`). The Volume envelope picker is on the Setup page only.

**Oscillator block** (`view/synth/soundPage.js`). Octave, Semi, Fine in number boxes over the picture; Phase and Random under it; one knob row Position, Unison (a number box), Detune, Blend; each warp its kind and an Amount knob; Pan and Level at the edge. A "number box" here is a knob drawn as a box (`createKnob` size `box`, `view/widgets/widgets.css`): it still takes drags, modulation drops and its menu.

**Effects page** (`view/synth/fxPage.js`). "+ Add" at the top of the chain list (its own list of effects; the rack's Add button is hidden on this page by CSS); each line ends in its Mix knob and a small level meter fed by `meter.fxv[effectId][1]` (`fx.meter`, called from `synthPanel.live` while the page shows). The sound thread reports `fxv` only for effects `main.js` asks it to watch (item 116: those with an open window), so the line meters stay empty until `main.js` adds the shown Effects page's chain to that list. `main.js` builds that list again on the redraw kinds 'all', 'layout', 'inst', 'fx' and 'mixer' (an effect added, removed or moved, also by a friend or by undo). The sound thread watches at most 64 effects at once (`engine/worklet/processor.js`, MSG_WATCH_FX); more than that stay unmetered.

**Macro names.** A double-click on a macro's name (the knob's name carries `data-dblaction`; `input/pointer.js` does a part's own double-click action before the knob's own) opens a text box (`su.macroRename`); its text becomes a `macroName` edit when it loses focus. Names go with a sound: `patchEdit` in `app.js` and `startTrack` in `appSongs.js` pass `macroNames`; `myPresets.js` keeps them in a My sound (left out when none); A / B snapshots carry them.

**Copying an LFO.** Alt + drag from an LFO tab onto another (`data-copy-item`, `data-copy-group`; `ACTION_COPY_DRAG`, `ACTION_COPY_DROP` in `input/pointer.js`) copies its params and shape as one `batch` (one undo step); Rnd onto Rnd copies its params. Routes stay where they are.

**Checks.** Play check `tools/playcheck/item134.js` (also `?only=item134`): source tabs in one line, the wheels' handles at the foot, envelope point drags with one undo each, Beats numbers, mode rows, Hz / Tempo / Tri / Dot, Alt + drag copy, macro names through A / B and a My sound. Pictures: `tools/shots.html` views `item134-osc`, `item134-fx`, `item134-matrix`.

## Added for item 123 (the Acoustic Kit: recorded drums; no song format or net protocol change)

**Pulled in item 145 (2026-12-13, song format 21).** Jon removed the recorded kit. Its samples, `tools/kitsamples/`, `tools/enginecheck/kitsamplecheck.js`, the 15 `ac-*` entries of `data/sounds.json` (`sounds-ac.json`) and the `acoustic-kit` kit of `data/presets.json` (`kit-acoustic.json`) are in `archive/item123-acoustic-kit/` (git mv, nothing deleted). The engine's file loader (`fromFiles`) and the velocity layer code stay. Old songs: see "Wired in" under item 145. What follows describes the kit as it was.

**The samples.** `data/samples/big-rusty-drums/`: 51 mono 16-bit FLAC files at 44.1 kHz (2.96 MB), `<drum>-<layer>.flac`, made from Big Rusty Drums by Karoryfer Samples (CC0 1.0; `LICENSE.txt` and `CREDITS.txt` there, listed in `lib/README.md`). `tools/kitsamples/convert.py` makes them again from the downloaded library (not in git; `reference/samples/big-rusty-drums/`): a few velocity layers per drum, close and overhead mics blended into one mono sound, one gain per drum (hardest layer at 0.89), the kick's peaks tamed 6 dB per layer, silent start and long tails cut with a fade. FLAC because it is lossless (the same samples in every browser) and every major browser's `decodeAudioData` reads it.

**The data.** `data/sounds.json` recipe `make: { from: 'file', rate, gainDb, layers: [{ file, upTo }] }` (group "Acoustic kit", ids `ac-*`): a built-in sound like the others (SoundRef `{ kind: 'builtin', id }`, key `builtin:ac-snare`), so a sampler, a pad, the picker and the Browser treat it alike. `layers` soft to hard; `upTo` is the hardest velocity a layer plays (the last plays the rest); `gainDb` how much louder than the file it plays (a recorded hit peaks higher than our own drums at the same loudness). The kit is `data/presets.json` drums `acoustic-kit` ("Acoustic Kit", last in the list): pad levels and pans plus `padSounds` on all 12 pads (Clap = rimshot, Rim = sidestick, Low/Mid/High tom = the 22, 18 and 14 inch toms, Cymbal = crash, Bell = ride bell, Shaker = ride). Pedal hat, the 15 inch tom and the china are only in the picker.

**Loading (lazy).** `engine/engine.js` `SoundMaker.get` sends a `file` recipe to `fromFiles`: each layer is fetched from `data/` and decoded on the page (an `OfflineAudioContext` at the files' rate, so nothing is resampled), its levels made in the sound worker (`fromPcm`), scaled by `gainDb`. Nothing is fetched until a song, a preview, the picker or a render needs the sound. A `ReadySound` may carry `layers: [{ upTo, rate, peak, levels }]`; its own fields are the hardest layer's (shared arrays). `copySound` / `soundBuffers` copy and hand over the layers.

**Playing.** `engine/dsp/soundBank.js`: `bankSoundOf` keeps `layers` (`BankLayer { upTo, sound }`, null for a plain sound); `layerFor(layers, vel, spanDb)` picks the layer and a gain inside it (a note at the layer's top as recorded, at its bottom `engine.drums.layerSpanDb` = 3 dB quieter). `engine/dsp/drums.js` `hitSound` uses it for a layered sound in place of `0.2 + 0.8 * vel`; everything else about a pad (level, pan, tune, decay, drive, chokes) is as for any bank sound. A plain sound plays exactly as before (every fingerprint the same). A sampler plays the hardest layer.

**Checks.** Engine check group `kitsamples` (also run by `sampler`; `tools/enginecheck/kitsamplecheck.js`): every recorded sound fetched with all its layers, louder layer by layer, the same on two engines; a velocity picks its layer; a pad gets louder with every velocity step; the Acoustic Kit through `engine.renderWav`, every pad at velocity 0.3, 0.6 and 0.9 (`GAME.debug.engineCheck.kitWav` keeps the WAV). The drum and loudness checks now load a kit's pad sounds (`audit.js` `presetSong`, `checkDrums`); the drum check gives a kit on recorded sounds 5 s to fall silent. `samplercheck.js` leaves the recorded sounds to that group. Play check: no FLAC fetched at the start; a click on the Acoustic Kit in the Browser fetches what its preview plays; loading it on a track fetches all 43 files of its pads.

## Added for item 96 (blocks at finer places in the playlist; song format 20, net protocol 21)

**What changed for the player.** The playlist's snap menu (the magnet) lets you pick 1/6, 1/4, 1/3 and 1/2 step and 1/6 and 1/3 beat (they were greyed out). With one of them, a block is painted, moved, stretched, trimmed, split, copied, pasted and duplicated on that part of a step. The ruler, the loop and markers still land on whole steps (with a part-step snap they use single steps). A block is never shorter than one step.

**The song (format 20).** A placement may carry `startFine`, `lengthFine`, `offsetFine`: whole ticks 0..23 past `startStep`, `lengthSteps`, `offsetSteps` (24 ticks to a step), each left out while 0. A block's place is read with `placeStart`, `placeLength`, `placeEnd`, `placeOffset` (steps with a fraction; exactly the whole steps when it has no part, so old songs work out the same numbers) or `placeStartTicks` and its kin (whole ticks), and written with `placeFields({ start, length, offset })` from ticks (`song/song.js`). `placeAdd`, `placeSet` and `patternRestore` take the new fields (clamped to 0..23 like every whole-number field); `ifFree` and "top plays first" (`placementOutranks`, `placementSpans`, `placementQuiet`) count in ticks. A block with a part of a step in its length or offset never follows its pattern's length (`patternFit`). The converter's step 19 -> 20 only takes out any stray fine field (format 19 had none), so an old song opens exactly as it was.

**Who reads it.** The sequencer (`engine/seq/sequencer.js`: a block's window and the line-up of its pattern), the WAV export's end (`engine/engine.js`), automation lines (`song/auto.js`), the playlist (`appPlaylist.js` counts every place in ticks; `view/playlistPane.js` draws with the place helpers; `input/surfaces/playlist.js` keeps the part-step snap for blocks only), and the places that ask which block is under the play marker (`recordTools.js`, `view/patterns.js`, `view/autoView.js`, `appAuto.js`). `uiState.js plSnapRule` gives the snap as steps with a fraction.

**Checks.** Song check: group 8i (the place helpers, the fine fields in `placeAdd` and `placeSet` with their undo, `ifFree` to the tick, `patternFit`, top plays first, the pattern line-up), the converter (song19.json converts with nothing changed; 19 -> 20 drops stray fields), the edit replay re-recorded with blocks on parts of a step. Engine check: three sequencer checks (a block starting, ending and trimmed on a part of a step plays to the sample) and `convert` (the format 19 song `tools/oldsongs/song19.json` rendered bit for bit against the print the engine of commit 169f6b6 made). Net check: protocol 21 and format 20; a block on a part of a step travels and undoes on every PC.

## Added for item 145 (own drums: the layered drum voice; no song format or net protocol change)

Plan: `archive/notes/item145-own-drums-plan.md` (with Jon's answers at its end: modern kits only, every sound dry, no room and no width).

**A new drum model, "layered".** A drum type whose numbers in `data/tuning.json` `engine.drums.pads` say `{ "model": "layered", "recipe": <recipe> }` is played by `engine/dsp/drumLayers.js` (`LayeredVoice`), not by the old `DrumVoice`. `recipe` is the recipe object itself, or the id of one in `engine.drums.recipes` (the wiring step fills that from `data/drumRecipes/`). The old models are untouched: a kit with no layered type plays bit for bit as before. A recipe that does not make sense is cut to safe ranges (`checkDrumRecipe` lists what it changed); one with no layers is a silent pad.

**How the audition page plays candidates (E0).** The page reads its candidates from `data/drumCandidates/` (its own format, builder P), then loads the game's data with them added as extra drum types after the game's own:

```js
import { loadData } from '../../dataLoader.js';
const data = await loadData({ drumCandidates: [ { id: 'kick-main', name: 'Kick main', icon: 'kick', recipe: { ... } } ] });
const type = data.defs.drums.types.findIndex((t) => t.id === 'kick-main');   // after the game's 26
// a drum track pad plays it: paramSet '<pad>.type' = type; then play it through the real Engine
const engine = new Engine({ data: data.engine, muted: true, volume: 0 });
```

`loadData(options)` calls `addDrumCandidates(raw, candidates)` (`dataLoader.js`) before the Defs are made: each candidate is appended to `drumParams.types` and a "Candidates" family, and `tuning.engine.drums.pads[id] = { model: 'layered', recipe }`. So the Defs, the sound thread, offline renders, the WAV export and the sound worker all know it, and old and new can sit on two pads of one track. A candidate id may not be an existing type id (it throws: `snap`, `ride`, `crash`, `clave`, `cowbell`, `conga`, `bongo`, `tambourine`, `swell`, `boom`, `punch`, `crack` and the 12 pad ids are taken; use e.g. `snap-main`). The game itself never passes candidates. `checkDrumRecipe(recipe)` (`engine/dsp/drumLayers.js`, pure) returns a list of plain-words problems for a recipe, for the page and the sound builders.

**The recipe (plain JSON).** Every field may be left out (its default is shown). Times in ms, pitches in Hz, levels as plain gains unless the name ends in `Db`. Lengths ("in N ms") are the time to fall 60 dB, as everywhere in the drum machine.

Hit level (the whole sound):

| Field | Default | Meaning |
|---|---|---|
| `gainDb` | 0 | the sound's natural level (a kit's balance is set with this) |
| `velDb` | 18 | how much quieter a velocity-0 hit is than a full one (straight line in dB; 0.25 is 0.75 of it down). Old drums: about 14. |
| `maxMs` | 4000 | the hit stops (with a 5 ms fade) after this, whatever rings (at most 10000) |
| `boostDb`, `boostMs` | 0, 10 | start boost: the first `boostMs` start this many dB louder and fall back to 0 dB in a straight line |
| `sat`, `drive` | "none", 0 | saturation of the hit (all layers but `dry` ones): `soft` (round, odd harmonics), `asym` (adds even harmonics, warmer), `hard` (clip), `fold` (folds back, metallic); drive 0..1. `hard` and `fold` run at twice the rate. |
| `preHz`, `preDb` | 0, 0 | a band boosted before each saturation stage (gives the drive something to bite on) |
| `sat2`, `drive2` | "none", 0 | a second stage after the first (with the same pre boost) |
| `lowpassHz`, `highpassHz` | 0, 0 | after the saturation (0 = off; 12 dB filters). Cut fizz after drive, cut lows from anything that is not a kick. |
| `varyCents`, `varyDb`, `varyBright`, `varyTime` | 0 | hit-to-hit variation, at most: pitch in cents, level in dB, filter brightness as a fraction of an octave, burst gaps as a fraction. Metal phases are always varied. Seeded from the hit count of the drum track, so a render or an export is the same every time. |
| `layers` | [] | up to 8 layers (below), all start together unless delayed |
| `knobs` | [] | what the pad's Tone, Snap and Color knobs do (below) |

Every layer:

| Field | Default | Meaning |
|---|---|---|
| `kind` | "tone" | `tone`, `noise`, `metal` or `tick` |
| `level` | 1 | its level in the mix |
| `delayMs` | 0 | starts this much later (snare wires a few ms after the stick) |
| `dry` | 0 | 1 = skips the hit's saturation and filters (a clean click on top of a driven body) |
| `attackMs`, `holdMs`, `decayMs` | 0, 0, 200 | its fade: a straight fade-in, a hold at full level, then the fall |
| `tailAt`, `tailMs` | 0, 0 | two-speed fade: once the level is down to `tailAt` (e.g. 0.25) it falls with `tailMs` instead (0 = one speed) |
| `sat`, `drive` | "none", 0 | saturation of this layer alone (kinds as above) |
| `velDb` | 0 | this layer's own extra dB down at velocity 0 (more click on hard hits: give the tick 12) |
| `velLength` | 1 | its length multiple at velocity 0 (0.6 = soft hits are shorter) |
| `velBright` | 1 | its filter multiple at velocity 0 (0.5 = soft hits an octave darker) |
| `velPitch` | 1 | its pitch-fall depth multiple at velocity 0 (0.5 = soft hits drop half as far) |

`tone`: a sine or triangle with a pitch curve and optional FM.

| Field | Default | Meaning |
|---|---|---|
| `wave` | "sine" | `sine` or `tri` |
| `hz` | 100 | the note it settles on (the pad's Tune and the kit's move it) |
| `phase` | 0 | start phase 0..1 (0 starts at zero: no click; 0.25 starts at the top: a built-in click) |
| `fastSt`, `fastMs` | 0, 6 | the fast part of the pitch fall: starts this many semitones above, mostly gone (95 %) after `fastMs` (the click of a kick) |
| `slowSt`, `slowMs` | 0, 50 | the slow part, on top (the body's drop) |
| `sinkCents`, `sinkMs` | 0, 500 | a slow drift after: ends this many cents off (negative = flat, a long boom sinking) |
| `fmRatio`, `fmAmount`, `fmDecayMs` | 0, 0, 0 | a sine at `fmRatio` times its pitch bends its phase by `fmAmount` (0..8); the amount fades with `fmDecayMs` (0 = steady). Bells, pings, metal tom shells. |

`noise`: white or pink noise through a filter that may move, optional bursts.

| Field | Default | Meaning |
|---|---|---|
| `pink` | 0 | 1 = pink (darker, fuller) |
| `filter`, `cutHz`, `q` | "high", 1000, 0.7 | `low`, `band`, `high` or `none`; its frequency and Q (0.5 gentle .. 8 ringing; keep snares under 1) |
| `toHz`, `moveMs` | 0, 80 | the filter moves from `cutHz` to `toHz` (0 = stays), mostly there (95 %) after `moveMs` |
| `filter2`, `cut2Hz`, `q2` | "none", 8000, 0.7 | a second, fixed filter after it (a band made of a high and a low cut) |
| `keyTrack` | 0 | 1 = the filters follow Tune |
| `bursts`, `burstGapMs`, `burstJitterMs`, `burstMs` | 0, 11, 0, 8 | claps: this many short bursts `burstGapMs` apart (moved up to `burstJitterMs` at random), each falling in `burstMs`; the layer's own fade starts with the last burst |

`metal`: six band-limited square waves at uneven ratios (no fold-back grit), then a filter and a fade of its own.

| Field | Default | Meaning |
|---|---|---|
| `hz` | 400 | the base the ratios multiply |
| `ratios` | `engine.drums.layered.metalRatios` | six ratios, our own per recipe |
| `ring` | 0 | 1 = three pairs that ring-modulate each other (much denser, more like real metal) |
| `noise` | 0 | 0..1 white noise mixed into the source |
| `source` | -1 | the index of an earlier metal layer whose squares this one uses (its own `hz`, `ratios`, `ring`, `noise` are then ignored): one source split into bands, each with its own filter and fade (the highest band shortest) at the cost of one |
| `filter`, `cutHz`, `q`, `toHz`, `moveMs`, `filter2`, `cut2Hz`, `q2`, `keyTrack` | as `noise`, but `cutHz` 7000 | its own filters, as for noise |
| `fm`, `fmDecayMs`, `fmFloor` | 0, 0, 0.3 | round 2: `fm` above 0 turns the six into three FM pairs of sines (ratio 1 bends ratio 2, 3 bends 4, 5 bends 6) with index `fm` (0..12): a dense fog of inharmonic partials with no fold-back (Sound on Sound's cymbal method). The index falls with `fmDecayMs` (0 = steady) down to `fmFloor` of itself, so the bright burst settles into a darker ring. `ring` is ignored while `fm` is on. Layers sharing the source (`source`) get the FM sound too. |

`modes` (round 2): a bank of up to 64 inharmonic resonators (modes), each ringing on its own length, struck at the start and/or driven by noise. Pure modes sound like a bell (good for bells, triangles, a ride's bell); noise drive, `beat` and the hit's saturation spread them into a cymbal wash. Research and the traits it aims at: `archive/notes/item145-metal-research.md`.

| Field | Default | Meaning |
|---|---|---|
| `hz`, `topHz` | 400, 12000 | the lowest and highest mode (Tune moves both) |
| `count` | 32 | how many modes (1..64; cost grows with it) |
| `spread` | 0.7 | 0 = evenly spaced (on a log scale) between `hz` and `topHz`, 1 = scattered at random: denser clusters, no pattern |
| `seed` | 1 | which scattering (a whole number; the same every hit) |
| `tiltDb` | 0 | each mode's level, dB per octave above `hz` (-3 = highs quieter) |
| `decayTilt` | 1 | each mode's length, multiple per octave above `hz` (0.7 = highs die sooner, 1.3 = highs ring longer) |
| `modes` | none | a list of `[ratio, level, lengthMultiple]` that replaces the generated modes (ratio times `hz`): bells, triangles, cowbells |
| `beat` | 0 | cents: each mode is detuned at random by up to this much (seeded), so near modes beat against each other |
| `decayMs` | 1000 | the lowest mode's length (-60 dB); Decay, Vel > decay and `velLength` stretch every mode |
| `attackMs` | 0 | a fade-in of the whole layer (a wash that blooms after the stick) |
| `strike` | 1 | 0..1: how hard the modes are struck at the start (each starts at a random phase) |
| `noise`, `noiseMs` | 0, 80 | 0..1: white noise also drives the modes, fading over `noiseMs`: a rough, dense onset that keeps feeding the modes (a crash's wash) |
| `shimmer`, `shimmerHz` | 0, 4 | 0..1: each mode's level wobbles slowly (around `shimmerHz`, each at its own rate): the slow movement of a ringing cymbal |
| `ringBy`, `ringMix` | -1, 0.7 | the index of an earlier metal layer with squares (or FM pairs) of its own: the bank is ring-modulated by it, `ringMix` 0..1. Every mode times every metal partial: hundreds of partials from a few modes, which is what makes a crash or open hat dense instead of a bell. The best density for the cost (see the test crashes). |
| filters | as `noise`, but `filter` "none" | `filter`, `cutHz`, `q`, `toHz`, `moveMs`, `filter2`, `cut2Hz`, `q2`, `keyTrack` after the bank |

`holdMs`, `tailAt` and `tailMs` do nothing on a modes layer (each mode has its own fall). Every sound stays mono: nothing in the layered voice spreads left and right; only the pad's Pan (and a note's pan) places it.

`tick`: a short front.

| Field | Default | Meaning |
|---|---|---|
| `mode` | "noise" | `noise` (a band of noise at `hz`), `chirp` (a sine falling fast from `hz` to `toHz`: the "tok"), `pulse` (one half-sine bump `1/(2*hz)` long: a beater) |
| `hz`, `toHz`, `q` | 3500, 200, 1.5 | |
| `ms` | 4 | its length |

Knobs: `knobs` is a list of `{ "knob": "tone"|"snap"|"color", "layer": <index, or -1 for a hit-level field>, "key": "<field>", "at0": <n>, "at1": <n>, "how": "mul"|"add" }`. At the knob's middle (0.5, the default) the recipe plays as written; at 0 the field is multiplied by `at0` (`how: "mul"`) or has `at0` added (`"add"`), at 1 by / with `at1`, smoothly between (multiples on a log scale). Any number field of a layer or the hit may be named. The pad's other knobs work on every recipe: Level, Pan, Tune (all `hz` of tone, metal and tick layers, and filters with `keyTrack`), Decay (every `decayMs`, `tailMs`, `holdMs`), Drive (soft clip of the pad, as before), Sweep and Sweep time (an extra pitch fall on tone layers; Sweep time also stretches `fastMs` and `slowMs`), Vel > pitch / decay / tone, the choke groups and Cuts itself.

An example (a starting point, not tuned by ear):

```json
{ "gainDb": 0, "velDb": 18, "boostDb": 3, "boostMs": 12, "varyCents": 4, "varyDb": 0.4,
  "layers": [
    { "kind": "tone", "hz": 50, "fastSt": 24, "fastMs": 6, "slowSt": 7, "slowMs": 45, "holdMs": 15, "decayMs": 280, "sat": "asym", "drive": 0.3, "velPitch": 0.6 },
    { "kind": "tick", "mode": "noise", "hz": 3500, "ms": 4, "level": 0.25, "dry": 1, "velDb": 12 }
  ],
  "knobs": [ { "knob": "tone", "layer": 0, "key": "slowSt", "at0": 0.4, "at1": 2, "how": "mul" },
             { "knob": "snap", "layer": 1, "key": "level", "at0": 0, "at1": 3, "how": "mul" },
             { "knob": "color", "layer": 0, "key": "slowMs", "at0": 0.5, "at1": 2, "how": "mul" } ] }
```

**Where it lives.** `engine/dsp/drumLayers.js`: `compileRecipe` (once per drum track, when it is made: the recipe read into flat number arrays, every field kept in range, `problems` listed), `startHit` (a hit: knobs, velocity, variation, the pad's Tune / Decay / Sweep / Drive), `renderHit` (layer by layer over the block into shared scratch buffers, then the hit's chain: pre boost, saturation stages, low / high cut, DC block when an asymmetric stage is used, start boost, pad Drive, the maxMs fade, chokes). `engine/dsp/drums.js` `DrumTrack`: compiles the layered types' recipes, keeps a pool of `LayeredVoice`s only when the kit has a layered type (same size as the old pool), and treats them like the other hits in choke groups, voice stealing, `allOff`, `activeCount` and `render`; `hitLayered` reads the pad knobs. Variation is seeded from the drum track's count of layered hits. Not built (Jon, 2026-12-13): the kit room (A10) and width (A11); every sound is dry and mono, panned by the pad. Kit Punch (A12) and rendering a sound once (A13) are not needed so far.

**Numbers.** `data/tuning.json` `engine.drums.layered`: `maxLayers` 8, `velDb` 18 (the default range), `satDriveMax` 8, `metalRatios` (our own). `engine.drums.recipes` (an id -> recipe book) is read when a type names its recipe by id; it does not exist yet (the wiring step).

**Cost** (voice count page, "Measure layered drums (silent)", the test recipes of `tools/voicecount/layeredRecipes.json`, this PC, 2026-12-13). One hit while it rings, as a multiple of one old cymbal hit (about 0.07 to 0.09 % of the sound thread): crash (one metal source in 3 bands plus noise) 3.1, hard kick (two saturation stages at twice the rate) 2.5, open hat (ring-modulated metal in 2 bands) 2.0, bell (two FM tones) 1.7, snare (5 layers) 1.1; kick, clap and closed hat end inside the measured window, so their figure (0.2 to 0.5) is low. A busy drum track with layered kick, snare, clap and hats: 2.2 % against 1.3 % for the old kit (1.7 x; the plan's limit is 3 x).

**Checks.** Engine check group `drumlayers` (also run by `drums`; `tools/enginecheck/drumlayercheck.js`), 17 checks: the candidates as drum types (E0) and a taken id refused; the test recipes have no problems and a broken one lists them and plays finite; every test recipe at velocity 0.25 / 0.5 / 0.75 / 1 finite, heard, under full scale, DC under 0.001, silent and free before `maxMs`; velocity 12 to 20 dB from 0.25 to 1 and brighter where asked; two hits differ but within 1 dB; renders bit for bit the same; Tone (through a knob list), Snap, Decay, Tune, Drive and a choke on layered pads; old kits bit for bit the same with candidates loaded; the real sound thread plays a candidate (offline render); a rough cost per recipe (`GAME.debug.engineCheck.drumLayerCosts`, unit one old cymbal hit, limit 4). Every old fingerprint is unchanged (no old model was touched).

**Round 2: metal (Jon's round 1 marks: about 40 of 64 Redo marks were metal; "the crashes and open hats sound awful").** Research and traits: `archive/notes/item145-metal-research.md`. Added: the `modes` layer (two-pole resonators, struck at a random phase and/or driven by fading noise, generated from a seed or listed, level and length tilt per octave, beat, shimmer, ring-modulated by a metal layer with `ringBy`) and metal `fm` (three FM pairs of sines with a falling index). Old metal (`ring`, plain squares) is unchanged, so are every old model and print. How a dense crash is built in the test recipes: an FM metal layer (its own band is the mid "ping") rings a noise-driven modes bank, whose low-pass opens over about 300 ms (the bloom), with a high band of the FM metal and a short stick on top. Open hats: the same idea, short (300 to 550 ms), high-passed, with a closed-hat-like band on the attack. The test recipes (`tools/voicecount/layeredRecipes.json`): 3 crashes, 3 open hats, closed hat, ride (Color = bell), ride bell, triangle, bell, cowbell.

Measured traits (engine check, `checkMetalTraits`): tonal (share of each sixth of an octave, 2 to 12 kHz, in its loudest partial; white noise about 0.2, lone tones near 1): crash A 0.31, B 0.19, C 0.37 (the old crash 0.19, but it is mostly noise); open hats 0.35 to 0.40; open hats 83 to 95 % above 6 kHz in the tail and nothing under 300 Hz; the crashes' share above 6 kHz grows after the stick (A 14 % in the first 85 ms -> 33 % at 60 to 250 ms; B 3 -> 8 %; C 39 -> 51 %) and their highs are still there at 1 s. FM alone is too tonal (0.5 to 0.7): use it with noise or under `ringBy`. Every test recipe is mono (left = right at centre pan); nothing in the layered voice adds width.

Cost round 2 (voice count page): one ringing hit, as old cymbal hits: crash A 6.8, B 7.7, C 4.4, ride 5.1, open hats 2.4 to 3.2, ride bell 2.5, closed hat, triangle, bell, cowbell 0.3 to 1.3 (short ones read low). A crash rings at about 0.6 % of the sound thread. Busy drum track with layered kick, snare, clap and hats: 2.45 % against 1.04 % for the old kit (2.35 x, under the plan's 3 x). The check's limit is now 8 for crashes, rides and open hats, 4 for the rest.

## Item 145 wired in: the new kits (song format 21, net protocol 22)

Jon kept every sound on the audition sheet (63 Keep, no Redo, unmarked counts as fine) and kept every old kit and drum sound unchanged: the 7 new kits are ADDED next to the old ones.

**The data.** `data/drumRecipes/index.json` names one file per kit, in order: `init.json`, `long-boom.json`, `warehouse-four.json`, `steel-night.json`, `tape-haze.json`, `rapid-break.json`, `stone-hall.json`. A file is `{ about, kit: {id, name, style}, gainDb, sounds: [ {id, name, for, rev, recipe} ] }`: 36 sounds each (12 pads x options A, B, C, in pad order), copied from `data/drumCandidates/` (the kit files' option names, the recipe files' recipes). 252 sounds in all.

**Loading.** `dataLoader.js` `addDrumKits(raw, files)` (called by `loadData` for the game and every page): each sound becomes one more drum type after the 26 of `data/drumParams.json` (types 26 to 277, in file order then sound order), each kit one family named after its kit (the captions of the Drum list), and `tuning.engine.drums.pads[id] = { model: 'layered', recipe }` with the file's `gainDb` added to the recipe's own. A pad's Drum value is a number in that list: files and sounds may only be added at the END, never moved, renamed in id or taken out.

**Level.** `gainDb` per kit file is the level match against the old kits (the new demo beats measured 1 to 7 dB louder): Init -1.3, Long Boom -7.1, Warehouse Four -3.0, Steel Night -3.1, Tape Haze -1.0, Rapid Break -0.9, Stone Hall -2.4 dB. After it each new kit's demo beat is within 0.9 dB of its old namesake (Stone Hall: of the old kits' average), and its kick within the engine check's kit window (-22.5 LUFS +- 2).

**The kits.** `data/presets.json` `drums` gets Init Kit 2 (`init-2`), Long Boom 2, Warehouse Four 2, Steel Night 2, Tape Haze 2, Rapid Break 2 (the old names were taken, so " 2") and Stone Hall: each pad on its first option (the one the demo beat played), with the kit file's params (Long Boom 2's choke groups, and so on). No pad names: a pad shows its drum type's name ("Kick A (long 808)").

**The audition page** still reads its own folder. `addDrumCandidates` now replaces a candidate whose id is already a wired layered type in place (name and recipe, at the same place in the list), so the page plays the candidates exactly as written, without the kit's level match.

**Old songs.** Format 21 only adds drum types at the end, so every older song sounds the same. The 20 -> 21 step drops pad sounds of the Acoustic Kit (builtin `ac-*`): the pad plays its own drum again; a sampler on one gets no sound. Proven: `tools/oldsongs/song20.json` (song19.json with its kit on the Acoustic Kit) converts to song19.json and renders bit for bit as song19 did (engine check group "convert", f20-acoustic; song check group 13).

**The Drum list (stopgap, view/widgets/widgets.css).** With 12 groups and 278 types the grouped list gets wider columns and scrolls inside the screen (a list of 6 groups or fewer looks as before). Replaced by the Drum picker (item 146, below); the stopgap CSS is in `archive/code/item146-drum-list-stopgap.css`.

**Not done here:** knob names per new drum type (`data/drumParams.json` `padLabels` has none for them, so Tone, Snap and Color show their plain names), a style tag on kits, the Browser's Drum hits from the new sounds (item 144).

## Item 149 stage 1: sixteen pads, regrouped (song format 22, net protocol 23)

Jon's answer to the plan (`archive/notes/item149-16-pad-kits-plan.md`): 16 pads, regrouped so related sounds sit side by side, not a fourth row. Stage 1 changes the pads only (no new kits, no picker).

**The pads** (`data/drumParams.json` `pads`, 4 x 4): 1 Kick (`kick`), 2 Kick 2 (`kick2`), 3 Snare (`snare`), 4 Snare 2 (`snare2`), 5 Clap (`clap`), 6 Rim (`rim`), 7 Closed hat (`hatClosed`), 8 Shaker (`shaker`), 9 Open hat (`hatOpen`), 10 to 12 Low, Mid, High tom (`tomLow`, `tomMid`, `tomHigh`), 13 Crash (`cymbal`), 14 Ride (`cymbal2`), 15 Perc 1 (`bell`), 16 Perc 2 (`perc2`). A pad keeps its id, so everything kept by pad id stays with it: its knobs (`"<padId>.<param>"`), its name (`padNames`), its bank sound (`padSounds`), knob automation, and every kit in `data/presets.json` (a kit names pads by id: old kits keep their sounds on the regrouped slots; the 4 new pads get their defaults). Only a pad's place moved, and with it its notes' pitch (`36 + place`). Each pad names the drum it starts on in `plays`; the new pads start on Punch kick, Crack, Ride and Conga.

**The drum type list did not move.** `data/drumParams.json` `padTypes` holds the 12 own drum types in their old order (kick ... shaker, the old pad names as their names); `song/defs.js` builds `Defs.drums.types` from `padTypes` then `types` then the layered sounds, exactly as before, so every saved Drum value, every kit's numbers (`"kick.type": 62`) and every recorded print keep their meaning. `Defs.drums.ownTypes` = 12. The pad param `"padDefault": "index"` now means "the place of the type the pad `plays`". `padTypeOf` falls back to the pad's own default, not its place. `dataLoader.js` counts `padTypes` ids as taken; `tools/drumrecipes/gen.py` numbers from `padTypes` (still: do not rerun it).

**Old songs.** `song/convert.js` 21 -> 22 moves every drum note and drum row length (`rowSteps`, by pitch) to its pad's new pitch, by a fixed table (`PADS_21` -> `PADS_22`). Nothing else changes; `cleanSong` adds the new pads' default knobs. Proven: `tools/oldsongs/song21.json` (notes on all 12 pads, row lengths, pad names, a pad sound, pad knobs; recorded with the engine of b37bd99) converts and renders bit for bit as before (engine check group "convert", `f21-pads`); song-check group 13 checks it note by note and pad by pad. The older recorded songs (formats 7 to 20) pass through the step too and still render bit for bit.

**PC keys.** `data/keymap.json` `piano.pads`: the pad each PC key hits on a drum track (Z row and Q row both start on pad 1, 17 keys each, round again past pad 16; the octave keys do not move them). `input/keyboard.js` puts it on the `noteOn` action as `pad`; `app.js` `noteOn` uses it on a drum track. MIDI: C1 (36) is pad 1 up to D#2 (51) pad 16, then round again.

**Checks.** The print beat (`tools/enginecheck/soundprint.js` `drumNotes`) hits the old 12 pads by id, in their old order and times, so no recorded print changed. `drumtypecheck.js` treats types below `ownTypes` (not `pads.length`) as the old ones and checks the first 12 type ids against the old list. Edit replay (`tools/songcheck/recorded.json`): the same edits, format 22, hash re-recorded (a drum `trackAdd` now carries the 4 new pads' default knobs). Song-check convert checks compare drum notes by pad id (`padsBack`).

**Net.** `PROTOCOL` 23: no new message; a protocol 22 player is refused on hello (its drum notes would land on other pads).

## Item 149 stage 3: the fresh 16-pad kits in the game (no song format or net protocol change)

Jon heard and approved the 7 fresh kits on the audition sheet (stage 2). They are now game kits; nothing else about the song, the engine or the messages changed (a kit is a preset; a song stores its pads' type numbers and the kit's id and name).

**The kits** (`data/presets.json` `drums`, appended after the old ones; the file order is kept so checks that pick a kit by its place do not move): named plainly by their style (Jon, 2026-12-13): All-round (`allround-16`), Trap (`trap-16`), House (`house-16`), Techno (`techno-16`), Lo-fi (`lofi-16`), Drum & bass (`dnb-16`), Cinematic (`cinematic-16`). Each pad plays the sheet's option A with the pad settings the sheet plays it with (`tools/drumaudition/player.js` `optionParams`): an old drum type gets the old kit pad's params with the old kit's Volume, Tune and Decay folded in, every pad gets the sheet's level and `trimDb`. One difference by design: the sheet puts a wired layered sound's kit level match (`gainDb`) on the pad's Level, the game has it in the drum type's recipe already (`addDrumKits`), so in the game a layered pad's Level is `0.8 x trim`. Made by `tools/drumrecipes/stage3/kits.py` (run once). No pad names: a pad shows its drum type's name. Options B and C of every pad are drum types in the Drum list.

**Preset fields** (`song/defs.js` `presetList`, `Preset` in `song/song.js`): `shelf: "old"` (the 19 kits of before: listed under "Older kits"), `style` (a fresh kit's style), `was` (kit ids that left the list and now mean this kit). `presetById(list, id)` (`song/song.js`) finds a preset by id, then by `was`; `appSongs.js` `startTrack` and `view/soundBank.js` `soundEntry` use it.

**The "2" kits of item 145** (Init Kit 2 ... Stone Hall, never published) left the list: their entries are in `archive/item145-layered-kits/kits.json`, their prints in `archive/item145-layered-kits/drumprint-kits.json`. Their drum types stay. A song saved on one still opens and plays the same (its pads hold type numbers); its kit id (`init-2` ...) finds the fresh kit of its style through `was` (the kit list lights it).

**Names.** The fresh kits are named by style, so no old kit's name clashes: the 19 old kits keep their names and ids. No other kit or preset is called by one of the 7 style names (the synth preset packs use the same words as their style filters, not as preset names).

**Two new drum types**, appended (types 278 and 279; no number moved): Crash D (open, bright) `hs-crash-d` in `data/drumRecipes/house-crash.json`, Crash D (dark steel) `sn-crash-d` in `data/drumRecipes/techno-crash.json`, both `gainDb` 0 (the sheet plays them as written). The families (Drum list captions) of the 7 wired files are named after the fresh kits that start on their sounds (All-round, Trap, House, Techno, Lo-fi, Drum & bass, Cinematic); `addDrumKits` puts a file whose kit name is already a family's into that family, so each crash shows with its kit's other sounds.

**The kit lists** (`view/soundList.js`, both the drum window's Kits and the Browser's Drum kits): kits without `shelf` first, then a full-width "Older kits · 19" heading (`.sound-older`, `data-action` `kitsOlder`, `ACTION_KITS_OLDER` in `appBrowser.js`) with the older kits under it (`.sound-items-older`), folded at start (`ui.olderKitsOpen`, this player's own, not saved). A search shows the older kits it finds while folded. Words: `data/hints.json` `browser.olderKits` (the help screen lists it with the Browser).

**New songs** start on `allround-16` (`appSongs.js` `START_KIT`). A drum track added another way still gets the param defaults (the old Init Kit).

**Checks.** `tools/drumaudition/check.js` renders every fresh kit's 16-pad demo beat as the sheet plays it and through the game's own data on the game kit (real Engine, offline) and compares them (allowed: the difference 60 dB under the beat; the rest is the sheet's level rounding to 0.001). A fresh kit's `old` on the sheet is now the older kit of its style (Stone Hall: none). `drumtypecheck.js` prints the fresh kits on all 16 pads (`FRESH_KITS`: the 12-pad print beat plus Kick 2, Snare 2, Ride, Perc 2), and the 2 new types alone. Play check: a new song is on `allround-16`; the kits list order, the fold, and a search while folded.

## Item 146: the pad's Drum picker (no song format or net protocol change)

**What it is.** The Drum box next to the pad's name (the pad's `type` choice in the drum window) no longer has a drop list: its name opens the Drum picker (`view/drumPicker.js`, styles `view/drumpicker.css`), a panel fixed to the screen (outside the instrument window's scaled stage, like the sound picker) under the box (above it, or pushed inside the screen, when there is no room). At the left the kinds of sound with how many drums each holds; at the right the drums of the kind shown, grouped by style with the kit's own style first, each style caption sticking to the top of the list while it scrolls; the pad's drum marked (and a dot on its kind). A search box (focused on opening) finds drums whose name, kind or style hold every word typed; its results are grouped by kind, each drum with its style. Its size is fixed while it is open (`min(62rem, 100vw - 0.5rem)` x `min(34rem, 100vh - 0.5rem)`), so switching kinds or typing moves nothing.

**Data.** Every drum type has a `kind`: `data/drumParams.json` `padTypes` and `types`, and each sound of `data/drumRecipes/*.json` (an added field; nothing moved, the engine never reads it). Kind ids are those of `data/sounds.json` `kinds` (the Browser's Drum hits headings, item 150). `data/drumParams.json` `styles` lists the styles in the picker's order (All-round, Trap, House, Techno, Lo-fi, Drum & bass, Cinematic, Older sounds = `old`). A layered type's style is its file's `kit.style` (`addDrumKits`); the types of `drumParams.json` are `old`. `Defs.drums.types[i]` now carries `kind` and `style`, `Defs.drums.styles` the list. The kinds were set once by a script from the names (name rules such as Knock and High boom = kicks, Ghost = snares, Clave and Tick = rims, Ping = bells, Impact, Sub drop, Stomp and Sub hit = effects), then 3 by hand (Crack = snares, Cinematic "Tick C (shaker)" and Techno "Shaker hat B (shaker)" = percussion).

**Order.** `view/drumPickList.js` (plain functions of the Defs, shared by the picker and `appDrumPick.js`): `drumPickGroups(defs, {kind, query, firstStyle})` gives the groups and the flat order; `kitStyleOf(defs, presetId)` the kit's style (the track's preset, `uiState.patch`; `old` for an older kit), else the style of the pad's drum; `stepIn(order, current, dir)` the step (round at the ends).

**Actions** (`input/actions.js`, handled by `appDrumPick.js`; state `uiState.drumPick = {trackId, pad, kind, query}`, this player's own, a popover for `closePopovers` and `popoverOpen`): `drumPickOpen` (the box's name; opens on the kind of the pad's drum), `drumPickKind` (empties the search), `drumPickFind` (the search box, `data-live`), `drumPick` (a drum clicked: the same `paramChange` the old Drum list sent, `via: 'list'`, so `app.js` makes the same `paramSet` of `<pad>.type`, one undo step; the picker closes), `drumPickStep` (`dir`): the arrows beside the box and the wheel over it (`data-wheel-action`, up = next as on other boxes) step through the pad's kind in the picker's order without opening it, and Up / Down while it is open step through its list (the open list, or the search's results), one undo step each. Up / Down reach it two ways, both through the input layer: in the search box a field with `data-arrows` sends that action (`input/keyboard.js`), elsewhere the arrow keys' `nudgeUp` / `nudgeDown` shortcuts are turned into steps by `app.js` while the picker is open. Escape (also in the search box, `data-escape`) and a click beside it close it. Nothing plays on a hover, a step or a pick (the old list did not either); Undo and the PC piano keys wait while it is open, as with every open list.

**Checks and pictures.** Play check `tools/playcheck/item146.js` (`?only=item146`, also in the full run) with real presses and keys. `tools/shots.html` views `item146-trap-kick`, `item146-allround-crash`, `item146-search`; `drumList` steps now open the picker.

## Items 151, 144, 143: the Browser pass (no song format or net protocol change)

**Section order, dragged by the caption band** (item 151). `uiState.js` `BROWSER_SECTIONS` is Jon's first order: `mine`, `bank`, `synth`, `smp`, `kits`, `own` (My sounds, Built-in sounds, Synth sounds, Sampler presets, Drum kits, This song's sounds); `browserOrderOf(list)` makes any kept list whole (known ids once, missing ones back at their first place). `ui.browserOrder` comes from the settings save (`save.js` `browserOrder`; `[]` = the first order, so a later change of the first order reaches every player who never dragged). Each section (`view/browserPane.js`) is a list item of the input layer's item drag: the section carries `data-drag-item` / `data-drag-group="browser"` / `data-drag-index`, its caption band `data-drag-handle`; a press without a move is still the band's click (`browserFold`), a drag that moved swallows the click. `appBrowser.js` takes `itemDrag` / `itemDrop` of group `browser` before anyone else: `ui.browserDrag` `{id, over}` while it moves (the pane gets `.is-sec-dragging`: every section shows as its band only, the dragged one `.is-dragged`, the band under the pointer `.is-drop-before` / `.is-drop-after`, a bright line in the gap, theme `browser-drop-line`), and on the drop the section takes the place of the one under the pointer, as the pattern list does. Escape calls it off (`pointer.cancel`). `↺ Order` in the Browser's head (`browserOrderReset`) shows only when the order is not the first one. A grip of dots (`.browser-fold-grip`, theme `browser-grip`) shows at the band's right end under the pointer, over the band (it takes no room from the name).

**The new kits' drum hits in the Browser** (item 144). `dataLoader.js` `addDrumKits` adds one built-in sound per layered drum sound of `data/drumRecipes/` after data/sounds.json's own: id `drum-<sound id>`, name the sound's, group `Drums`, its `kind`, its kit's `style`, `browserOnly: true`, made as one hit of that drum type on the first pad (`make: {from: 'drum', pad, drum}`, item 61's recipe; the hit is scaled to the bank's peak). So a new drum hit is an ordinary built-in sound (`{kind: 'builtin', id}`): a click previews it, a double-click or the load button gives it to the selected sampler or the kit's picked pad, a drag drops it on a sampler, a pad row (`padSound`) or empty space (a new sampler), exactly as the old hits; no song format change (an older play-test drops a sound it does not know, as before). `SoundDef` gains `style` ('' for data/sounds.json's own) and `browserOnly`. `browserOnly` sounds stay out of the sampler's sound picker and its arrows (`view/soundPicker.js`, `appSampler.js`), which would otherwise make 280 small wave pictures. In the Browser the Drum hits fold by kind: each kind's heading is a button (`browserKind`, `.browser-kind-head` with arrow and count), all folded at first, the open ones kept on this PC (`ui.drumKindsOpen`, settings `browserKindsOpen`); an open kind (`.browser-kind-box`) lists its sounds under small style captions (`.browser-style-sub`) in data/drumParams.json "styles" order, data/sounds.json's own hits last under "Older sounds". The bank search finds name, kind (the list's tag is the kind's name) and style (`genre` / `genreName` of the list item), and opens every kind it finds sounds in. Engine check: all 286 built-in sounds are made at peak and bit for bit twice (about 2 s).

**Filter chips** (item 143). In the Browser (`createSoundList` with `preview` and kinds) the kind and style rows are small pill chips in one shaded box (`.has-filter-chips`), each row led by its word standing on its side (`.sound-filter-label`, words `browser.filterKind` / `browser.filterStyle`); Favourites is its star alone and the styles' first chip is All (their full names stay in `aria-label`), kinds read Bass, Lead ... (FX in capitals). A preset pack may give `short`, its chip name (`dnb`: D&B; `Defs.presets.genres[].short`). Same actions (`tabSelect` `presetTag` / `presetGenre`). The instrument window's preset sheet keeps its tabs. Theme values `browser-filter-bg`, `browser-chip-*`.

Checks: play `?only=item151` (`tools/playcheck/item151.js`: `checkItem151`, `checkItem144`, `checkItem143`; also in the full run): the first order, a real drag (all bands, the line, the drop), kept, a reload in a fresh frame, Escape, a press still folds, `↺ Order`; every layered sound listed under its kind and style, folded at first, a kind opened and kept, the search, a press heard, a drop on a pad row, the load button, a drop on empty space; the chips whole and apart, at most two lines a row, and each filter still filtering. The batch 1 and sampler play checks open the kind they need first.
