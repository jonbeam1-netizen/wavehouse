# HANDOFF: Wavehouse

Read this first in a new session. The rules for this project are in CLAUDE.md.

## Where we left off

**2026-11-27: every stage (1 to 10) is built and play-test 0.001 is published.** Jon approved "All stages, no stops" and then "when everything is done publish that live on github and link me". He has not heard or seen any of it yet: the sound and the look are the agents' and the manager's judgement only.

- Play link: https://jonbeam1-netizen.github.io/wavehouse/
- Repository: https://github.com/jonbeam1-netizen/wavehouse (public, GitHub Pages from the main branch root, remote name `public`, like Backroom Billiards)
- `ARCHITECTURE.md` is the build map: the contracts between song, engine, view, input and net. Read it before changing anything.
- Local test server: port 8797 (`.claude/launch.json`, name `wavehouse`). Every test run with `?mute=1`.

### 2026-11-29: the sequencer round (built, NOT published, Jon has not seen it)

Jon agreed to go one pane at a time, started with the Sequencer and said "do everything" on item 14, plus a clearer look and a UI that themes can change later (item 15).

- **Built:** all of item 14 (A to L) and the bugs in item 13. Song format is now 2 and the net protocol is 2 (swing 0 to 1 with a share per track, chance and repeat per note, a length per row). ARCHITECTURE.md has a "Sequencer features" section. New screens files: `appSeq.js`, `view/seqLane.js`, `view/seqMenu.js`, `view/sequencer.css`, `input/surfaces/seqLane.js`.
- **Themes:** the look comes from `data/themes/default.json` (139 named values), applied by `view/theme.js`; `view/THEMES.md` explains it. Try from the console with `GAME.debug.theme.set('accent', '#4cc2b2')` and `.reset()`. No theme picker and no extra themes yet. Only the sequencer was restyled; sizes and line widths in the other panes are still written in code.
- **Checked by the manager, muted:** song-check 323 of 323, engine-check 267 of 267, files-check 22 of 22, net-check 34 of 34 twice. In the real game at 1280 x 760: painting, right click rub out, the picked row, the velocity lane, the ruler, names staying put in a 4 bar pattern, the play marker, no console errors.
- **Checked by the agent only:** row menu, even spread, humanize, swing fader, chance, repeat, shift, row length, finer grids, synth step rows, 900 x 560 and 1920 x 1080. Right-drag was sent from script, not a real mouse.
- **Not proven:** anything by ear (swing, repeats, chance). A room with friends on the new format. net-check failed with a "did not settle" timeout in 3 of 9 agent runs (late joiner in a burst), passed in the manager's 2: an unexplained flake, not fixed.
- **Changed on purpose:** two synth notes of the same pitch back to back used to cut the second one off at once; now the second is held. Old songs with such notes sound different.
- **Seen by the manager:** at 1280 x 760 with the lane open, only about 6 pad rows fit in the sequencer pane.
- **Agent's questions for Jon:** even spread applies on a button or live; fill every 2/4/8 adds or replaces; paste into a longer pattern once or repeated; velocity shown as fill level, brightness or both; track swing share in the track menu or as a knob on the row.
- **Agents used:** song and engine (Fable, medium), screens both halves (Fable, high), three read-only researchers (Sonnet): items 16, 17, 18.

### Publish log

| Play-test | Date | What changed | What Jon should test |
|---|---|---|---|
| 0.001 | 2026-11-27 | First publish: the whole game. Synth, drum machine, effects, sequencer, piano roll, playlist, clips, mixer, save and open, WAV export, online play by join code. | 1. Does it sound good? Try a few presets and kits, the default new song, a full beat with effects. 2. The look and the layout of the panes. 3. A real room with friends on different PCs: join, edit at the same time, join while it plays. 4. Save, reload, Continue. Export a WAV and listen to it. |

### What is in the game

- **Workspace** the way Jon works (open item 12): browser column, track list, and docked panes shown or hidden from the top bar: Playlist, Sequencer, Piano roll, Clips, Mixer, plus the instrument window. Works from 900 x 560 up.
- **Synth** (one per synth track): 3 wavetable oscillators (17 of our own wavetables, unison to 16, 6 warp modes), sub, noise, 2 filters with 10 types, 4 envelopes, 6 drawable LFOs, 8 macros, drag a source onto a knob to modulate it, mod rings, a matrix list, poly / mono / legato with glide. 25 presets.
- **Drum machine** (one per drum track): 12 synthesized pads, 7 knobs per pad, 9 kits.
- **Effects rack** per track and on the master: distortion, filter, EQ, delay, reverb, pump (with the beat, or under another track), compressor, utility.
- **Writing music**: step rows for drums, piano roll with a velocity lane, pattern numbers, playlist with loop, clips started on the next bar. Play modes Pattern, Song, Clips.
- **Songs**: autosave in the browser, Continue on the title screen, save to file and open file (`.wavehouse.json`), WAV export (whole song, the loop, or the current pattern repeated).
- **Online**: host gets a 4-character code, friends join by code, up to 4. Players as coloured chips, other players' pointers and picked tracks. The host holds the true order of edits.

### How it was checked

Check pages (all silent, all pass on 2026-11-27, run by the manager):

| Page | Result | What it covers |
|---|---|---|
| `tools/song-check.html` | 275 of 275 | every edit and its undo, the edit replay check, the store, cleanSong |
| `tools/engine-check.html` | 233 of 233 | wavetables, every preset and kit, effects, sequencer timing to the sample, loudness, harsh overtones, clicks, stuck notes, WAV |
| `tools/net-check.html` | 34 of 34 | 1 host and 3 friends editing at once in one page, with the real 16 KB message limit, late join, reconnect, resync |
| `tools/files-check.html` | 22 of 22 | song files, the browser library, autosave |
| `tools/voice-count.html` | numbers | what a voice, an effect and a drum track cost |
| `tools/widgets.html` | by eye | every control |
| `tools/net-live.html` | by hand | a real room over PeerJS between browser tabs |

By hand, muted: the agents used the real game with mouse and keys at 900 x 560, 1280 x 760 and 1920 x 1080; a real room over the public PeerJS service with two and three tabs (57 KB song, 300-note pastes, a join while playing: all song fingerprints equal). The manager painted a beat, played and stopped it, tried a failed join, and looked at the panes at 900 x 560 and 1280 x 760.

Two independent review agents (read only) found five serious bugs the check pages had missed. All were fixed and guarded with new checks: messages over 16 KB silently dropped by PeerJS; a friend joining a playing room re-downloading the song every 3 seconds; synth notes stuck forever after a late pattern switch; a failed join leaving the title screen dead; a friend joining a playing room starting at the wrong place.

### Not proven (be honest with Jon about these)

- **How anything sounds.** Every run was muted. Loudness, harsh overtones and clicks were measured, but only an ear can judge presets, kits, effects and the default song.
- **The look.** A proposal (warm charcoal, one brass accent, lilac for modulation). Jon has not seen it.
- **3 or 4 real PCs** on different networks. Only browser tabs on this PC were linked. A network that needs a relay server may fail (we have no relay of our own).
- **A friend's weaker PC.** On Jon's PC a plain synth voice at unison 16 costs about 1.1% of one core (about 55 safe voices), 2.75% with all three oscillators warped. The sound runs on one core.
- **Firefox and Safari**, touch, and phones. Only Chromium was used.
- The messages for "host lost, still trying", "resynced", "out of step" and "different version" were never seen live.

### Known rough edges

- The top bar wraps onto two rows in windows under about 1400 px wide. Fader level numbers crowd at 900 x 560.
- In a room, the pattern number is each player's own: whoever switches it changes what plays for everyone, while the others' sequencer still shows their own number.
- A friend's Play reacts one round trip late (session ops go through the host).
- A song opened from a file shows its synth sound as "Sound" (the preset name is not saved in songs).
- Playlist blocks snap to whole bars and move only in time. No zoom for piano roll row height.
- Saw-on-saw FM and the Hard and Fold distortions still alias a little; warped sounds are slightly darker than an unwarped table.
- WAV export of the whole song needs patterns on the playlist (the dialog offers "this pattern" when it is empty).

### Stage 1 numbers (the voice count test, kept for the record)

Stand-in voice on Jon's PC (24 threads, Chromium, no build step): unison 16 cost 0.71% of a core, unison 8 0.40%, unison 1 0.12%. No build step is needed for speed (rule 1 holds). The real synth came out at about 1.5 times the stand-in.

### Agents used on 2026-11-27

Song core, then online play, then save and open (Opus, medium). Synth engine, effects, drums, sequencer, quality pass (Opus, medium). Look, input layer, controls and all screens (Opus, high). Two read-only reviewers (Opus, max). The manager wrote the skeleton, the stage 1 test and the build map, checked every hand-back on its page and committed.

## Open list

Numbers are Jon's running numbers. Items 1 to 10 are the "Still to settle" points from the start prompt. Items 2 to 10 were built with the picks listed under Decisions ("Picked by Claude"), because Jon chose "no stops": each still needs his yes or no.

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
| 11 | 2026-11-27: Jon sent four screenshots of Serum 2 (its mix, effects, matrix and global pages) "to help". Used as a feature checklist, not as a layout to copy (project rule: nothing copied from Serum). **Added to the build:** 4 envelopes, 6 LFOs, 8 macros, a delay and a smooth amount on every LFO, a compressor and a utility effect in the rack. **Suggested, not built (ask Jon):** a mix page with two buses that each have their own effect chain; a curve and a second (helper) source per matrix route; velocity and note curves you can draw; a global page (per-voice random and step values, a quality setting, master tuning); pitch bend and mod wheel from a MIDI keyboard; arp and note clips (already "later" in CLAUDE.md). | added part built, the suggestions need Jon |
| 12 | 2026-11-27: Jon sent a screenshot of his FL Studio layout: "it should be kinda like how i have FL Studio: mixer / sequencer / playlist / piano roll / sample browser". Direction taken: the workspace is panes seen together (browser at the left, sequencer, playlist, piano roll, mixer), each shown or hidden from the top bar, using Jon's plain names. The way of working is taken, no graphics or exact layout copied. "Pattern N" is slot N of every track (the song format did not change). The browser shows our built-in sounds (presets, drum kits), not files from disk, because "no own sound files" was agreed. The clip grid stays as one more pane, "Clips", lower priority. | built, Jon must look at it |
| 13 | 2026-11-29: Jon agreed to work one pane at a time and started with the Sequencer: "make ours better and test it for bugs", after asking for research on FL Studio's and Ableton's sequencers. **Bugs found by the manager in the real game, muted, 1024 x 768, Chromium:** (a) in a pattern longer than the pane (4 or 8 bars), scrolling right makes the names column (track and pad names, mute, solo) slide out of view, so you cannot tell which row is which; (b) the sequencer has no bar or beat numbers, so in a long pattern you cannot tell where you are; (c) making a pattern shorter keeps the hits past the new end, hidden (they come back when it is made longer): not broken, but nothing tells you, Jon decides; (d) right click on a step does nothing; (e) seen twice, not pinned down: a mouse click on Redo straight after a mouse click on Undo did nothing, while Ctrl+Y and a later click worked. May be the test tool, needs a real mouse. **Checked and fine:** click and drag painting, one undo step per drag, undo and redo by keys, pattern length 1 to 8 bars, pattern number switch, fold, the play marker, no console errors. **Not checked:** mute and solo in the sequencer, 900 x 560, a room with friends, anything by ear. | bugs open, waiting for Jon's go |
| 14 | 2026-11-29: Sequencer improvements, suggested by the manager from the FL Studio and Ableton research (features every such program has, nothing copied). **None built, Jon picks.** Small (screens only): A. names column stays put and a bar ruler (fixes 13a, 13b); B. right click or right drag rubs steps out; C. row tools: fill every 2, 4 or 8 steps, clear row, shift row left or right, copy and paste a row; D. even-spread fill (Euclidean). Medium (uses the velocity notes already have): E. a velocity lane under the grid for the picked row, drag bars, ramp across; F. humanize velocity. Large (changes the song format and the sound engine, so the edit replay check and online play must be redone): G. swing, one amount for the song plus a per-track share; H. chance per step; I. step repeats (rolls) and a small time shift per step; J. a length per row, so rows loop against each other; K. finer steps (1/32, triplets); L. step rows for synth tracks too. | suggested, needs Jon |
| 15 | 2026-11-29: Jon said "do everything" on item 14 (A to L, as one batch) and added: "we need to make our UI better to follow visually too", and: he is making skins for Serum, and later wants to use his tools and looks to make themes for Wavehouse, so the UI should be made so it can be changed and customized later. He allowed Fable agents for this. Manager's reading, not confirmed: (1) easier to follow = clearer beats and bars, a clear picked row, a clear play marker and clearer on and off steps, in the sequencer first; (2) themable = every colour, font, corner and spacing of the screens comes from one theme file of named values, so a theme is one data file. A theme picker and Jon's own themes come later. | in work |
| 16 | 2026-11-29: Piano roll research (a Sonnet agent, read only; FL Studio's manual was read, Ableton's manual page could not be opened, so Ableton facts are from search snippets and memory). **Nothing built, nothing seen running, Jon picks.** Gaps, most useful first: Small (screens only): A. scale highlight and snap to scale; B. a click on empty space clears the selection, and a misclick does not drop a stray note; C. Alt-drag ignores snap, plus triplet grids; D. drag to paint notes, right-drag to rub out, duplicate to the right, invert selection; E. the velocity lane shows each note of a chord apart. Small to medium: F. quantize, legato, flip, chop and glue. Medium: G. stamp chords, strum, arpeggiate (needs a chord data file); H. ghost notes from other tracks; I. taller and shorter rows (vertical zoom), loop and time markers, click the ruler to move the play position. Large (song format and engine): J. more per-note values (pan, slide, chance, release). **Suspected bugs, read from code only:** clicking the same cell twice stacks two notes on one pitch and time (appPatterns.js rollAdd); with snap Off a note can shrink to 1 tick; notes below pitch 12 cannot be scrolled to; Shift+arrows do the same as plain arrows (no fine nudge); Shift or Ctrl click on empty space adds a note instead of starting a box; paste may do nothing when the roll does not have focus. | suggested, needs Jon |
| 17 | 2026-11-29: Playlist and clips research (a Sonnet agent, read only; the official manuals were read as summaries, Ableton's only partly). **Nothing built, nothing seen running, Jon picks.** Gaps, most useful first: Small (screens only): A. pick several blocks (box select), copy, paste and duplicate them; B. a snap choice (bar, beat, step, off) with Alt to ignore it, so blocks move and stretch finer than a bar; C. split a block; D. stretch a block from its left edge; E. mute and solo on the playlist's track names, click a name to pick the track; F. zoom to fit, middle-drag to scroll, taller and shorter rows. Small to medium: G. markers, clickable bar numbers, loop to what is picked; H. a choice of when a clip starts (now always the next bar), Enter and arrow keys in the clip grid. Medium: I. change which pattern a block plays, or make it its own copy; J. block names and colours. Medium to large: K. move a block to another track (a pattern belongs to one track today). Large (song format and engine): L. follow actions and launch modes for clips; M. automation over time. **Suspected bugs, read from code only:** moving or stretching a block does not check for overlap, so two blocks on one track can stack and may both sound (painting does check); at low zoom a one-bar block is hard to grab for moving instead of stretching; a short drag does nothing and feels dead; clicking the ruler during Song play restarts from there; Delete only works while the playlist has focus, though the block still looks picked; an empty clip cell does nothing when pressed. | suggested, needs Jon |
| 18 | 2026-11-29: Mixer and effects research (a Sonnet agent, read only; the manuals were read as summaries, and the list of controls each effect should have is general producer knowledge, not from a manual). **Nothing built, nothing seen running, Jon picks.** Gaps, most useful first: Small (screens only): A. double-click a knob or fader to reset it (the agent could not confirm whether this exists); B. keys for mute and solo, Ctrl+click to solo several; C. effect shortcuts: duplicate, copy to another track, click the effect's mark on the mixer strip to switch it off (today the marks are two letters and do nothing); D. rename and recolour a track in the mixer, reorder strips. Small to medium: E. a mix knob on every effect (EQ, pump and utility have none). Medium (sound engine): F. a sidechain input on the compressor (only the pump has one); G. a gain-reduction meter on the compressor and a curve picture on the EQ; H. mono, phase invert and left/right swap in the utility; a knee on the compressor; low and high cut on the reverb. Large (song format and engine): I. sends and return tracks (one shared reverb or delay for several tracks); J. track groups and routing a track into another. Changes the sound of old songs, so Jon decides: K. a proper pan law. **Suspected rough edges, read from code only:** a track's meter shows the same level left and right, so a hard-panned track looks centred; at full pan one side is cut to zero and the centre is not turned down, so centre is louder than in other mixers; the master limiter is always on and nothing shows when it is working; muting the track a pump listens to does not stop the pumping (this is how FL Studio does it too, but nothing says so); reordering effects dips the sound for 8 ms. | suggested, needs Jon |
| 19 | 2026-11-29: Jon, after trying the playlist in play-test 0.001: "the playlist i couldnt shorten clips and i should be able to resize things in playlist and piano roll". Manager's reading, not confirmed: blocks in the playlist must stretch and shorten by dragging either edge, finer than a whole bar (today: right edge only, whole bars, never under 1 bar, and a short drag does nothing); notes in the piano roll must resize from both ends. Overlaps with item 17 B and D. Not looked at in the real game yet. | open, needs Jon's go |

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
