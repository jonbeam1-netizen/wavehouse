# HANDOFF: Wavehouse

Read this first in a new session. The rules for this project are in CLAUDE.md.

## Where we left off

- 2026-11-27: project started from Jon's start prompt. CLAUDE.md, HANDOFF.md and STATUS.md written, local git started (no GitHub repository yet: ask Jon first).
- 2026-11-27: basic skeleton built and committed. Title screen (name, play-test 0.001, date), mute switch (saved), `?mute=1` start (not saved, locks the switch), test server on port 8797 (`.claude/launch.json`, name `wavehouse`), one plain test note played by the sound thread (`engine/worklet/processor.js`), `window.GAME.debug`.
- 2026-11-27: Jon said "Go, stage 1" and "just do it all pleas". Stage 1 (the voice count test) is built, run and committed.
- 2026-11-27: asked what "do it all" meant, with the cost of each reading, Jon chose **"All stages, no stops"**. So stages 2 to 10 are approved as one batch, without a stop for him to try each one. He has judged nothing by ear or eye yet: the sound and the look are both unconfirmed.
- 2026-11-27, later: after seeing the name check result, Jon said: "when everything is done publish that live on github and link me so i can link it to firends". So creating the repository under `jonbeam1-netizen` and publishing on GitHub Pages is approved, once all stages are done and checked. Give him the play link.
- `ARCHITECTURE.md` is the build map: the fixed contracts between song, engine, view, input and net. Agents work from it.

### Progress on the batch (2026-11-27)

Three agents, each on its own folders: song core (Opus, medium), synth engine (Opus, medium), look and controls (Opus, high). The manager checks each hand-back on its test page and commits.

| Part | State | Check |
|---|---|---|
| Song core (`song/`) | done, committed | `tools/song-check.html`: 262 of 262 |
| Look, input layer, control kit (`view/`, `input/`) | done, committed | `tools/widgets.html`, looked at |
| Synth engine (stages 2, 3) | done, committed | `tools/engine-check.html`: 148 of 148 (whole engine) |
| Effects, drums, sequencer, pump, WAV export (stages 4, 5, 7, 8, sound side) | done, committed | same page. Voice at unison 16: 0.89% of a core, about 67 safe voices. Reverb 0.30%, delay 0.23%, busy drum track 0.84% |
| Workspace of panes and full synth panel (stages 2, 3, screen side) | done, committed | used with real mouse and keys by the agent at 900x560, loaded and looked at by the manager at 1280x760 |
| Online play core (stage 9, no screens) | done, committed | `tools/net-check.html`: 22 of 22 (4 players at once, in one page). One real link between two tabs worked (`tools/net-live.html`) |
| Save and open, storage side (stage 8, no screens) | done, committed | `tools/files-check.html`: 21 of 21 |
| Measured sound-quality pass (loudness balance, harshness, clicks) | in work (engine agent) | |
| Sequencer, piano roll, playlist, drum panel (screens) | in work (look agent) | |
| Mixer and effects rack, clips, save / open / export, online play (screens) | not started (look agent's next task) | |
| Publish (stage 10) | approved by Jon, after everything else | |

Not proven so far: how anything sounds (every run is muted), and the look (Jon has not seen it).

### Stage 1 result: the voice count test (2026-11-27)

The page: `tools/voice-count.html` (http://localhost:8797/tools/voice-count.html, add `?mute=1` for silent). Code in `tools/voicecount/`, numbers in `data/voiceTest.json`. It plays a stand-in voice, not the real synth: 3 wavetable oscillators with unison copies, sub, noise, 2 filters in stereo, a volume envelope. "Measure" is always silent (sound is made into memory). "Live check" plays through the speakers the way the game will.

Jon's PC (24 threads), the app's own browser (Chromium 156), plain JavaScript, no build step:

| Unison (copies per oscillator) | One voice costs | Limit (one core full) | Safe (60%) |
|---|---|---|---|
| 1 | 0.12% | 802 voices | 481 |
| 4 | 0.24% | 411 | 246 |
| 8 | 0.40% | 250 | 150 |
| 16 | 0.71% | 140 | 84 |

- Live check, unison 16, muted: clean up to 120 voices at 81% load, no sound lost. It agrees with the silent measure.
- What it means: no build step is needed for speed on this PC (rule 1 holds). Even if the real voice costs 3 times the stand-in (warp, more modulation, more filter types), that is still about 28 voices at unison 16 on all three oscillators, or about 50 at unison 8.
- The sound runs on one processor core, whatever the PC has. Effects and the mixer share that core.
- Not proven: a friend's weaker PC or laptop (the page has to be run there), Firefox and Safari, the real synth's cost (re-run this page against the real engine once it exists), and how it sounds (it was run muted). The browser pane was hidden during the run.

### What was checked, and what was not

- Checked, muted, in the app's own browser (Chromium): the page loads with no errors, the sound thread loads as plain module files with no build step, the test note is made by the sound thread (peak 0.2), and the speaker output stays at 0 both with `?mute=1` and with the mute switch. The title screen fits a 320 x 420 window.
- Not checked: that the note is heard with sound on (every test run is muted: Jon presses the button himself). Firefox and Safari. The look is a plain placeholder, not agreed.

### The plan given to Jon (proposed, not approved)

| Stage | What Jon gets to try | Size |
|---|---|---|
| 1 | Voice count test page: how many synth voices his PC runs before it crackles. **Done 2026-11-27.** | small |
| 2 | The synth alone: 3 wavetable oscillators, sub, noise, unison, 2 filters, envelope, first panel, played from the PC keyboard | large |
| 3 | Modulation: envelopes, drawable LFOs, drag to assign, matrix, macros, warp modes | large |
| 4 | Effects rack (reverb, delay, filter and EQ, distortion) and presets | medium |
| 5 | Drums, step grid, tempo, play and stop | medium |
| 6 | Piano roll, patterns, timeline | large |
| 7 | Clip grid, mixer, pumping (sidechain) | medium |
| 8 | Save and open a song, WAV export | medium |
| 9 | Join code: rooms, seeing each other, late join, host drop | large |
| 10 | Name check, GitHub repository, first publish | small |

Later, not staged: arp, note clips, drawing your own wavetable, MP3, phone.

### Join code: what the other games do, and what changes here

Read (never edited): Backroom Billiards `net/net.js`, `net/protocol.js`, `data/net.json`, `lib/README.md`; BLAM `ENGINE.md` (Versus message protocol), `js/net.js`.

- Both: PeerJS 1.5.4, a 4 character code with no look-alike letters, the host's PeerJS id is a game prefix plus the code, the friend connects to the host only. Billiards is the model: one file as the door (host, join, send, status, close), every message defined and checked in `protocol.js`, version and protocol compared at hello, keepalive and timeout numbers in a data file, the friend keeps trying to reconnect, the host can reopen its own code, a state fingerprint (`check`) with a full resend (`needState`, `state`) when it differs.
- What must change for Wavehouse: both games let exactly one friend in, so the host side has to be written for several friends and has to pass each friend's edits on to the others. Knob turns are many small messages, so they are sent at a capped rate (Billiards does this for the cue, 12 a second).
- Proposed answers (for Jon's go, tied to open items 8, 9, 10):
  - The host holds the true copy. Every edit goes to the host, the host gives it a running number and sends it to everyone, and all PCs apply edits in that order. Your own edit shows at once on your PC.
  - Two friends change the same thing at once: the host's order decides, the later one wins. Notes and clips have their own ids, so two people adding notes never clash.
  - The host drops: nobody loses the song, every PC has a full copy and keeps playing. Friends keep trying to reach the host, and the host can reopen the same code. Whether a friend can take over as host is open item 8.

## Open list

Numbers are Jon's running numbers. Items 1 to 10 are the "Still to settle" points from the start prompt: ask Jon, do not decide them.

| # | Item | Status |
|---|---|---|
| 1 | Name check. HQ ran one quick web search on 2026-11-27 and found no music software and no game called Wavehouse. Not a proper check (no trademark search, no app stores). Check again before anything is published. **Second check, 2026-11-27 (four web searches):** no music software, plugin, synth or game called Wavehouse found on the web, Steam, itch.io or the app stores. One flag: a US trademark filing "WAVE HOUSE" (two words), serial 90117824, filed August 2020 by Abstract Recordz, for audio recording, production and live music services (not software). Whether it is still alive was not checked. Still not a proper check: no search in the trademark offices' own databases (USPTO, EUIPO), no lawyer. Jon decides whether the name is clean enough to publish. | open, needs Jon |
| 2 | How many friends in one room. HQ's default, not confirmed: up to 4. | open |
| 3 | How players see each other. HQ's default, not confirmed: a colour and name per player, you see their pointer, the track they are on, and their new notes flash in their colour. | open |
| 4 | Devices. HQ's default, not confirmed: PC first, phone later, touch not shut out. | open |
| 5 | Whether one deep synth covers bass, lead, keys and pads, so the instruments are that synth plus the drum machine. HQ's suggestion, not answered. | open |
| 6 | Drums: a drum machine with its own sounds, or drums made from the same synth. | open |
| 7 | What gets built first. HQ's suggestion, not answered: the synth alone on one PC, so Jon can judge the sound before the rest is built. | open |
| 8 | How a song is saved and opened again, and what happens to the song when the host leaves. | open |
| 9 | What a friend who joins late gets. | open |
| 10 | Undo when several people edit at once. | open |
| 11 | 2026-11-27: Jon sent four screenshots of Serum 2 (its mix, effects, matrix and global pages) "to help". Used as a feature checklist, not as a layout to copy (project rule: nothing copied from Serum). **Added to the build:** 4 envelopes, 6 LFOs, 8 macros, a delay and a smooth amount on every LFO, a compressor and a utility effect in the rack. **Suggested, not built (ask Jon):** a mix page with two buses that each have their own effect chain; a curve and a second (helper) source per matrix route; velocity and note curves you can draw; a global page (per-voice random and step values, a quality setting, master tuning); pitch bend and mod wheel from a MIDI keyboard; arp and note clips (already "later" in CLAUDE.md). | added part in work, rest needs Jon |
| 12 | 2026-11-27: Jon sent a screenshot of his FL Studio layout: "it should be kinda like how i have FL Studio: mixer / sequencer / playlist / piano roll / sample browser". Direction taken: the workspace is panes seen together (browser at the left, sequencer, playlist, piano roll, mixer), each shown or hidden from the top bar, using Jon's plain names. The way of working is taken, no graphics or exact layout copied. "Pattern N" is slot N of every track (the song format did not change). The browser shows our built-in sounds (presets, drum kits), not files from disk, because "no own sound files" was agreed. The clip grid stays as one more pane, "Clips", lower priority. | in work, Jon must look at it |

## Decisions

### Picked by Claude on 2026-11-27, NOT confirmed by Jon

Jon chose "All stages, no stops" without answering the open questions, so these picks were used to keep building. Each is a default that can be changed. Go through them with Jon when he is back.

| Open item | Pick used |
|---|---|
| 7 | The synth is built first, then drums, then the song screens, then the join code. |
| 5 | One deep synth covers bass, lead, keys and pads, with presets for each kind. |
| 6 | A drum machine with its own small drum voices (lighter on the PC). The deep synth can still make drum sounds. |
| 2 | Up to 4 friends in a room (HQ's default). |
| 3 | A colour and name per player, you see their pointer, the track they are on, and their new notes flash in their colour (HQ's default). |
| 4 | PC first, mouse and keyboard. Pointer events are used, so touch is not shut out (HQ's default). |
| 8 | Songs save themselves in the browser, plus "save to file" and "open file". If the host leaves, everyone keeps the song and anyone can host it again under a new code. |
| 9 | A late joiner gets the whole song as it is now, and joins mid-jam. |
| 10 | Undo only undoes your own changes. |
| new | Play and stop are for the whole room. A clip you start begins on the next bar for everyone. |
| new | A pattern and a clip are the same thing: a pattern belongs to one track, sits in that track's clip grid column, and can also be placed on the timeline. |

### Agreed with Jon

2026-11-27 (agreed with HQ, from the start prompt):

- **What it is:** a jamming app only. One song, everyone edits it live, each on their own PC, joined by a join code. No winner, rounds or modes. Web game, plain HTML and JavaScript, GitHub Pages.
- **Who it is for:** experienced sound designers. Should feel like home to FL Studio and Ableton users.
- **Original only:** own name, look, sounds, wavetables and presets. Nothing copied from Serum, FL Studio, Ableton or any other product.
- **Playing together:** each PC plays the song itself. Only small edits travel between players. Sound is never streamed.
- **Layout:** both ways of working. Patterns (step grid for drums, piano roll, patterns on a timeline) and a clip grid (loops per track, started in time).
- **Sounds:** built-in sounds only, no loading of own sound files. Our own synth (plugdata was looked at and turned down).
- **The synth:** as close as we can get to the class of Serum 2, full panel on show. 3 wavetable oscillators, sub and noise; unison, detune, blend, wavetable position; warp modes (a few first); 2 filters with several types; envelopes and drawable LFOs; drag to assign modulation, a modulation matrix, macros; an effects rack. Later: arp, note clips, drawing your own wavetable. Not planned: sample, granular and spectral oscillators.
- **Instruments, first version:** drum machine, bass synth, lead and keys synth, pads and strings (see open item 5).
- **Effects, first version:** reverb and delay, filter and EQ, distortion, pumping (sidechain).
- **Export:** WAV first. MP3 only after the encoder library's licence is checked and reported to Jon.
- **Look:** dark studio, pro plugin feel, everything for the synth on one panel, our own layout and colours. Not confirmed in detail: show Jon the real screen before any look is called done.
- **Unity:** the main parts might be rebuilt inside Rage Quit Rumble one day. An idea only, nothing is built for Unity.
- **Join code:** PeerJS, same method as Jon's other HTML games, comes after the song works on one PC.
- **Order:** build in stages Jon can play one at a time, and he tries each stage before the next starts.
