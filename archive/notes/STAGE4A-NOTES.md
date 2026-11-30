# Stage 4a notes: players' own sounds (song format 7, net protocol 7)

> Archived after stage 4b (2026-11-30). What is still worth keeping is in `ARCHITECTURE.md`, "Added for stage 4"; the list of what 4b had to build is done.

For the manager: move what belongs into `ARCHITECTURE.md` ("Added for stage 4a") and `HANDOFF.md`, then this file can go to the archive. Stage 4a is the data, storage, engine hook-up, net messages and checks. Stage 4b builds the screens listed at the end.

## What was built

| Part | Where | What |
|---|---|---|
| Canonical form | `engine/sounds/pcm.js` | 16-bit samples, 1 or 2 channels (equal sides become mono), its own rate 8000..48000 (higher rates brought down to 48000 by our own windowed-sinc filter), at most 10 s and 2 MB. Fingerprint: SHA-256 (`crypto.subtle`) of a 16-byte header (WHS1, rate, channels, frames) plus the sample bytes. id = its first 32 hex digits. Also base64, `readyFromPcm` (levels for the bank, as a built-in sound), the refusal sentences. |
| Song | `song/song.js`, `song/edits.js`, `song/validate.js` | `song.sounds[id] = { name, rate, channels, frames, bytes, hash }`; ops `soundAdd`, `soundRemove` (refused while used; `soundUsers` says who), `soundSet` (name); SoundRef `{ kind: 'file', id }`. Limits in `data/limits.json`: 10 s and 2 MB a sound, 32 sounds and 32 MB a song. Format 6 and older refused (start fresh). |
| Storage | `soundShelf.js` (new) | IndexedDB database `wavehouse-sounds-v1`, keyed by the sound's id; samples never in localStorage. Memory only when IndexedDB is missing (private window). `decodeSoundFile` (the browser's decoder, on the loader's PC only), `shelveSound`, `soundStates` (what the screens show), the sentences `SOUND_TEXT`. |
| Song files | `songFiles.js` | A song file carries its sounds as base64 in its own `sounds` section; checked against the table on opening (a wrong one is left out = missing; the song still opens). Cost: a third more than the samples (10 s of stereo: 1.92 MB of samples, about 2.56 MB of text). `maxFileBytes` raised to 50 MB. The library's song entries list their sound ids; removing a song from the library lets go of sounds no saved song uses. |
| Engine | `engine/engine.js`, `engine/sounds/soundWorker.js`, `engine/messages.js` | `engine.soundSource` (where file sounds come from at start and in renders, incl. WAV export), `engine.addPcmSound(key, pcm)` (levels made in the sound worker), `MSG_MAKE_FILE_SOUND`. How anything sounds is unchanged: every old fingerprint still matches. |
| Glue | `appSounds.js` (new), small marked blocks in `main.js`, `app.js`, `appSongs.js` | Load a file or samples, the setting, remove, rename, states; the engine's wish for "file:<id>" answered from the shelf, a sound that arrives later fed at once. Room made with the shelf and the setting; song files save and open their sounds. |
| Setting | `save.js` | `acceptSounds`: `''` (not answered: counts as no), `'yes'`, `'no'`; `saveAcceptSounds`. |
| Net | `net/protocol.js`, `net/room.js`, `net/transport.js`, `net/loopback.js`, `data/net.json` | Messages `soundsOk`, `sndHave`, `sndWant`, `sndNone`, `sndPart`; `Player.sounds`; `room.setAcceptSounds`, `room.soundsChanged`, `room.soundStatus`, `status().soundsShared`; `transport.backlog(to)`; a bandwidth in the loopback. Rules in `net/README.md` "Sounds". |
| Debug door | `main.js` | `GAME.debug.sounds`: `load(channels, rate, name)`, `loadFile(file)`, `list()`, `status()`, `accept('yes'|'no'|'')`, `remove(id)`, `rename(id, name)`, `use(trackId, id)`, `pad(trackId, padId, id)`, `shelf`, `actions`. |

## What stage 4b must build, file by file

The actions all exist in `appSounds.js` (`createSoundActions` in `main.js`, reachable as `GAME.debug.sounds.actions` today; hand it to the screens the way the other action groups are handed). Nothing below needs a new song edit or message.

- **Load button** (sampler window, kit pad, the browser's sound list): a file picker (`accept="audio/*"`), then `sounds.loadFile(file)` -> `LoadResult { id, refusal, note, already, resampledFrom }`. Then give the sampler the sound (`trackSet` key `sound`, `{ kind: 'file', id }`) or the pad (`padSound`). Show `refusal` as an error note when it is not empty (the sentences come ready: "This file is 14.2 seconds long. A sound can be at most 10 seconds: shorten it and load it again.", "This file could not be read as a sound. Try a WAV, MP3, OGG or FLAC file.", "This file is 85 MB. A sound can be at most 10 seconds, and a file that big is longer than that.", "This song already holds as many loaded sounds as it can...", "Sounds can only be loaded on the game's https page..."). Show `note` as a quiet note ("The host does not take sounds from friends, so the others will not hear this sound. You can still use it yourself." or "Sounds cannot be kept in this browser..."). A file dropped on the window could use the same call. Optional words when `resampledFrom > 0` ("brought down from 96000 to 48000").
  - `view/samplerPanel.js`, `view/drumPanel.js`, `view/browserPane.js` / `view/soundList.js`, `input/` (an action for "load a sound file" with its target: a sampler, a pad, or a new sampler).
- **The agree choice on the title screen, before joining a room** (`view/titleScreen.js`, `main.js` title update, `appSongs.js` join/host): when `settings.acceptSounds === ''`, Join (and Host) first asks "Take sounds your friends load into their samplers and kits? You can change this in the settings." with two buttons (Yes / No) -> `sounds.setAccept('yes'|'no')`, then the join goes on. Never asked again once answered.
- **The setting** (`view/` settings or the synth Setup page that holds the other settings, `app.js` action): a switch "Take sounds from friends" -> `sounds.setAccept('yes'|'no')`. It works in a room at once (the room is told; switched on, missing sounds start coming).
- **Progress**: `sounds.states()` gives every sound of the song with `state` 'here' | 'arriving' (`got` / `total` bytes) | 'waiting' | 'missing' | 'failed'. Redraw on `room.onSounds` (a hook on the room, called on every piece, arrival and problem; at most once a frame is plenty). `sounds.status().transfers.sending` shows what this PC is sending (for the loader: "sending to Bo 40 %").
- **Missing-sound marks** (sampler window, kit pad, sequencer row of a sampler or a kit with such a pad, and the sound list): a state other than 'here' gets a mark; its `text` is the sentence to show on hover or in the window ("Missing sound: you chose not to take sounds from friends. Turn it on in the settings to hear it.", "... the host of this room does not pass sounds on.", "... it is not on this PC yet.", "This sound did not arrive whole..."). `why` says which ('declined', 'notAnswered', 'notShared', 'noRoom', ''). The names: `sounds.actions.label(ref)` (or `soundLabel(defs, ref, song)`) gives a loaded sound's name.
  - `view/samplerPanel.js`, `view/drumPanel.js`, `view/sequencerPane.js`.
- **Removing unused sounds** (the sound list): `sounds.remove(id)` -> '' or the sentence why not ("This sound is still played by Sampler 1, Drums (Kick). Give them another sound first."). `states()[i].users` lists who plays it, so the button can be greyed out with that reason. Rename: `sounds.rename(id, name)`.
- **Song ▸ Save to a file** already carries the sounds and says how many were missing; **Open** already takes them in. Nothing else to do there.
- **The wave picture** of a loaded sound (`view/samplerPanel.js`): `engine.getSound` is for built-in sounds only. For a loaded one: `shelf.pcm(id, song.sounds[id])` then `pcmToChannels(pcm)` (`engine/sounds/pcm.js`).

## Choices Jon might want different

- The host that does not take sounds stops all sharing in its room (the simplest honest rule). Another rule could let friends trade sounds past such a host.
- Everything goes through the host (no friend-to-friend links exist), so a sound from a friend arrives at the others after two trips.
- Files other than WAV are decoded at 48000 by the browser; the same MP3 loaded in two different browsers may give two different sounds (they are hashed after decoding). WAV keeps its own rate and its samples exactly.
- More than two channels: the first two are kept.
- A friend who sent a wrong sound is not asked for it again in that room.
- Limits: 10 s, 2 MB a sound; 32 sounds, 32 MB a song (data/limits.json).

## Not run or not proven

- The play check (`tools/play-check.html`) was not run: it belongs to the other builder. Song format 7 refuses songs saved before (the play check may make or open songs; it should be fine, but nobody checked).
- No test over the real internet (PeerJS). The loopback has a bandwidth model, but a real WebRTC data channel's flow control (`bufferedAmount`) was not seen working with real pieces.
- `crypto.subtle` exists only on https pages and localhost: on a plain http LAN address loading sounds is refused with a sentence.
- Only Edge (Chromium) was used: its decoder reads 16-bit WAV as -v/32768 .. v/32767, which is what toInt16 undoes exactly. Firefox and Safari decoders were not tried.
- Memory: the shelf keeps every sound used in this visit in memory (up to the song's 32 MB); `shelf.trim(keep)` exists but nothing calls it yet.
- How it sounds and feels is for Jon's ear and eyes once 4b has screens.
