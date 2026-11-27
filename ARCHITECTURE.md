# Wavehouse: build map

The fixed contracts between the parts of the game. CLAUDE.md holds the rules and their reasons; this file says how the parts fit, so several people (and agents) can build at once without stepping on each other. If you change a contract here, change this file in the same step.

## The parts and who may touch what

| Folder | Job | May import | Never |
|---|---|---|---|
| `song/` | The song as plain data, every edit, the store, the hash | nothing outside `song/` | DOM, audio, clock, fetch, Math.random, Date |
| `engine/` | Everything that makes sound. Page side (`engine.js`) and sound thread (`worklet/`, `dsp/`) | `song/` (read only) | DOM, screens. Never changes the song except by applying an edit it was sent |
| `view/` | All drawing (DOM and canvas) | `song/` types, `input/actions.js`, `input/paramMath.js` (pure maths: value to knob position, curve shapes) | changing the song, listening to devices |
| `input/` | Turns devices into actions. The only place with `addEventListener` for mouse, keys, wheel, touch | `song/` types | drawing, sound |
| `net/` | Online play behind connect, send, receive (stage 9) | `song/` (types, hash, copy helpers, `knobKey`) | game logic in the transport, DOM (except loading the PeerJS script) |
| `data/` | Numbers and sounds as JSON | | code |
| `lib/` | Outside libraries at a pinned version | | |
| `tools/` | Test pages. Not part of the game | anything | |
| root | Glue: `main.js` (boot), `app.js` (actions to edits), `uiState.js` (what this player has open), `dataLoader.js` (fetches `data/`), `save.js`, `version.js` | everything | |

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
  effects: { types: {[typeId]: { name, params: ParamDef[], byId }} },
  limits:  { maxTracks, maxPatterns, maxNotesPerPattern, maxEffects, bpmMin, bpmMax },
  presets: { synth: Preset[], drums: Preset[] }                        // Preset { id, name, kind, tag, params, mods?, lfos? }
}
```

Files: `data/synthParams.json`, `data/drumParams.json`, `data/effectParams.json`, `data/limits.json`, `data/wavetables.json`, `data/presets.json` (the engine owner writes these). Values in the song are always in real units (Hz, ms, 0 to 1), never knob positions.

## The song (format 1)

```
Song      { format: 1, name, bpm, swing (0..0.75), trackOrder: id[], tracks: {[id]: Track},
            patterns: {[id]: Pattern}, placements: {[id]: Placement}, master: { volume, effects: Effect[] } }
Track     { id, name, kind: 'synth'|'drums', color (0..11), volume (0..1.5), pan (-1..1), mute, solo,
            params: {[paramId]: number},   // every param of its kind, always complete
            mods: Mod[],                   // synth only
            lfos: LfoShape[],              // synth only, Defs.synth.lfoCount of them
            effects: Effect[],
            slots: id[] }                  // the clip grid column of this track: pattern ids, '' is empty
Mod       { id, source, target (a synth param id with mod: true), amount (-1..1) }
LfoShape  { points: {x (0..1), y (0..1), curve (-1..1)}[] }   // sorted by x, first x = 0, last x = 1
Effect    { id, type, on, params: {[paramId]: number} }
Pattern   { id, trackId, name, lengthSteps, notes: {[id]: Note} }
Note      { id, start, length, pitch (0..127), vel (0..1) }    // drums: pitch = 36 + pad index
Placement { id, patternId, trackId, startStep, lengthSteps }   // on the timeline; longer than the pattern = it repeats
```

A pattern belongs to one track. The same pattern can sit in the clip grid (the track's `slots`) and be placed on the timeline. That is how both ways of working share one song.

## Edits

`applyEdit(song, edit, defs)` in `song/edits.js` changes `song` in place and returns the edit that undoes it, or `null` (and no change at all) when the edit is not valid for this song. It is the only code that changes a song. Every edit is `{ op, ... }` plain JSON. The ops:

| op | fields | notes |
|---|---|---|
| `songSet` | key: `name`, `bpm`, `swing`, `masterVolume`; value | |
| `trackAdd` | track (complete), index | undo is `trackRemove` |
| `trackRemove` | trackId | undo is `trackRestore` |
| `trackRestore` | track, index, patterns[], placements[] | puts back everything the remove took |
| `trackSet` | trackId, key: `name`, `color`, `volume`, `pan`, `mute`, `solo`; value | |
| `trackMove` | trackId, index | |
| `paramSet` | trackId, param, value | clamped to the ParamDef; synth and drum params |
| `patchLoad` | trackId, params, mods, lfos | a whole patch at once (loading a preset) |
| `modAdd` | trackId, mod | |
| `modRemove` | trackId, modId | undo is `modAdd` at the same place (`index` field) |
| `modSet` | trackId, modId, key: `source`, `target`, `amount`; value | |
| `lfoSet` | trackId, index, shape | |
| `fxAdd` | trackId or `'master'`, fx (complete), index | |
| `fxRemove` | trackId, fxId | |
| `fxMove` | trackId, fxId, index | |
| `fxSet` | trackId, fxId, key: a param id or `on`; value | |
| `patternAdd` | pattern (complete), slot (number or -1) | |
| `patternRemove` | patternId | undo is `patternRestore` |
| `patternRestore` | pattern, slot, placements[] | |
| `patternSet` | patternId, key: `name`, `lengthSteps`; value | |
| `noteAdd` | patternId, note | |
| `noteRemove` | patternId, noteId | |
| `noteSet` | patternId, noteId, changes: {start?, length?, pitch?, vel?} | |
| `slotSet` | trackId, slot, patternId | |
| `placeAdd` | placement | |
| `placeRemove` | placementId | |
| `placeSet` | placementId, changes: {startStep?, lengthSteps?} | |
| `batch` | edits[] | all or nothing; undo is the undos in reverse |

Filled in while building (the header of `song/edits.js` is the full reference):

- `trackAdd`, `modAdd` and `fxAdd` take an optional `index`; left out, the item goes at the end.
- A left-out field gets its default. A field of the wrong type makes the whole edit invalid. A "complete" track or patch may leave params out (they get defaults); unknown params are dropped.
- Track `slots` never end in `''` (they are cut after the last pattern).
- `patternAdd` into a full slot replaces the pattern there. Undos that need more than one step come back as a `batch`.
- `placeAdd`: `trackId` and `lengthSteps` are optional (taken from the pattern).
- Drum note pitches are clamped to the pads. More limits live as constants in `song/song.js` (`RANGES`).
- The store also has `canUndo()` and `canRedo()`; meta may carry `redo` and `replace`.
- Session: `stop` also clears every launched clip. Every session op uses the field name `op`.

## The session (shared, never saved, never undone)

What is playing right now. `song/session.js`, same idea as edits: `applySession(session, op)`.

```
Session { playing, mode: 'jam'|'song', fromStep, launched: {[trackId]: { patternId, atStep }}, loop: { on, startStep, endStep } }
ops: play { mode, fromStep } | stop {} | launch { trackId, patternId ('' stops the track), atStep } | seek { step } | loopSet { on, startStep, endStep }
```

`atStep` is the song step the clip starts on (the asker rounds up to the next bar), so every PC lines it up the same way. Play and stop are for the whole room.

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
engine.onMeter = fn({ master: [l, r], tracks: {[id]: peak}, step, playing, voices, load, launched })   // about 30 a second
engine.renderWav(defs, song, { fromStep, toStep }) -> Promise<Blob>   // stage 8, silent
```

The sound thread keeps its own copy of the song and applies the same `applyEdit` to it. Heavy work never runs on the page thread. No allocation inside `process()`. One core is the whole budget (see HANDOFF, stage 1): inner loops run over blocks, typed arrays, per-voice modulation worked out per small block.

## Input and views

- The header of `input/input.js` is the full reference for the input layer and every action. `view/widgets/index.js` exports the control kit (each control is `createX(opts)` and returns `{ el, update(state) }`).
- `input/paramMath.js` is the one place for the maths shared by screen and sound: value to knob position for 'lin' and 'exp', the curve shape `t^(2^(3*curve))`, and `lfoValueAt`. The engine uses the same formulas, so a drawn shape sounds the way it looks.

- Views mark what a control does with data attributes. `input/` owns every device listener and turns what happens into an action object `{ type, ... }` (names in `input/actions.js`), sent to one handler in `app.js`. `app.js` turns actions into store edits, engine calls and `uiState` changes.
- A canvas (piano roll, timeline, LFO drawing) registers a surface with the input layer: `{ name, element, hit(x, y) -> target }`. The input layer tracks the pointer and the per-surface logic in `input/` turns drags into actions. Views never read a mouse or key.
- `uiState` is this player's own: selected track and pattern, open editor, zoom, selection. Never sent, never in the song.

## Testing rules for everyone

- No Node on this PC. Tests are pages under `tools/`, served by the test server: http://localhost:8797/ (already running; `.claude/launch.json`, name `wavehouse`).
- Every test page load carries `?mute=1`. Nothing may be left playing. Prefer `OfflineAudioContext` (never reaches the speakers).
- In the browser pane: make your own tab (`tabs_create`), pass its `tabId` on every call, close it when done. Other agents may be using other tabs.
- Do not pin every core for long. Short runs.
- Debug helpers only on `window.GAME.debug`.
- Do not commit. The manager commits after checking.
- Read only outside this project folder.

## Added for stages 4 to 8 (effects, drums, sequencer, export)

**Effects.** Types in `data/effectParams.json`: `distortion`, `filter`, `eq`, `delay`, `reverb`, `pump`. A track's `effects` run in list order, then the track's volume and pan. `song.master.effects` run on the mix, before the master volume and the safety limiter. An effect with `on: false` costs nothing.

**Effect.link.** `Effect { id, type, on, params, link }`: `link` is a track id or `''`. Only `pump` uses it: `''` pumps in time with the beat, a track id ducks under that track's level (sidechain, for example the drums). Set with `fxSet` and key `link` (a string value). A link to a track that is removed becomes `''`.

**Drums.** A drum track's params are `"<padId>.<paramId>"` plus the kit params, from `data/drumParams.json`. A note with pitch `36 + pad index` hits that pad. `data/presets.json` `drums` holds whole kits (`kind: 'drums'`, `params`), loaded with `patchLoad` (mods and lfos empty).

**The sequencer** (inside the sound thread, driven by the session):
- `play { mode: 'jam' }`: each track plays the clip in `session.launched[trackId]`, looping at the clip's own length, lined up to its `atStep`. A `launch` with an `atStep` in the future waits for it; in the past, it joins in as if it had started then. `patternId: ''` stops that track at `atStep`.
- `play { mode: 'song', fromStep }`: plays the placements on the timeline. With `loop.on`, it goes round between `loop.startStep` and `loop.endStep`.
- `stop`: stops, lets notes ring out, clears the launched clips. `seek { step }` moves the song position.
- Swing delays every second 16th by `song.swing` of a step. Edits to notes that are playing are picked up on the fly.
- The meter says where it is: `step` (song step, with fractions), `playing`, `mode`, and `launched: {[trackId]: { patternId, atStep, on }}` (`on` is false while a clip still waits for its bar).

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
- The host drops: every friend keeps the song and keeps trying to reach the host. Any player can leave and host the song again under a new code.
- Knob drags are sent at a capped rate; the last value of a drag always goes out.
- Numbers (timeouts, rates, max players) live in `data/net.json`.

As built (the header of each `net/` file is the full reference):
- `createRoom` also takes `getPosition()` (the host's song step, sent in the welcome) and `keepLog` (checks only).
- Tags: the host is `h`, friends get `g1`, `g2`, ... in the welcome, and their store switches to it (`store.setPlayerTag`), so two players can never make the same id.
- A friend's session ops apply when they come back from the host (play reacts one round trip late on a friend's PC).
- Status reasons: failures `unreachable`, `notFound`, `full`, `version`, `cannotConnect`, `taken`, `noPeerJs`; friend `hostLost`, `hostLeft`, `resynced`; host `codeBusy`, `playerLeft`, `playerLost`.
- Store meta may carry `rebase: true` (a take-back or put-back) or `from: playerId`. An edit of `null` means the whole song was replaced.
- A long message (a whole song) travels in pieces (`part`).

## Added for stage 8 (saving and opening songs)

- `song/validate.js`: `cleanSong(raw, defs) -> Song | null` rebuilds any song through the edits, so nothing invalid gets in (files, stored songs, a song from a host). `cleanSession(raw)` does the same for a session. A format newer than ours gives `null`.
- `songFiles.js` (root): song files (`makeDownload`, `readFile`, extension `.wavehouse.json`), the browser library in IndexedDB (`openLibrary` with `list`, `save`, `load`, `remove`, `newId`, `available`), and `createAutosave({ library, store, id })` (`flush()` on pagehide and before `store.replace`, `setId()` after). The header of the file is the full reference. Errors are short words: `notAFile`, `newer`, `broken`, `tooBig`, `missing`, `unavailable`.
- `save.js` stays the one localStorage entry (settings). It also remembers `lastSongId`.
- When a friend joins a room, the screens call `autosave.flush()` and then `autosave.setId(library.newId())`, so the host's song never overwrites the friend's own.
- Numbers in `data/files.json`.
