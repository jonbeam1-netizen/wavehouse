# HANDOFF: Wavehouse

Read this first in a new session. The rules for this project are in CLAUDE.md.

## Where we left off

- 2026-11-27: project started from Jon's start prompt. CLAUDE.md, HANDOFF.md and STATUS.md written, local git started (no GitHub repository yet: ask Jon first).
- Next: the basic skeleton (title screen, mute switch, test server, one test note). After that: read only, give Jon a staged plan and three questions, wait for "go".

## Open list

Numbers are Jon's running numbers. Items 1 to 10 are the "Still to settle" points from the start prompt: ask Jon, do not decide them.

| # | Item | Status |
|---|---|---|
| 1 | Name check. HQ ran one quick web search on 2026-11-27 and found no music software and no game called Wavehouse. Not a proper check (no trademark search, no app stores). Check again before anything is published. | open |
| 2 | How many friends in one room. HQ's default, not confirmed: up to 4. | open |
| 3 | How players see each other. HQ's default, not confirmed: a colour and name per player, you see their pointer, the track they are on, and their new notes flash in their colour. | open |
| 4 | Devices. HQ's default, not confirmed: PC first, phone later, touch not shut out. | open |
| 5 | Whether one deep synth covers bass, lead, keys and pads, so the instruments are that synth plus the drum machine. HQ's suggestion, not answered. | open |
| 6 | Drums: a drum machine with its own sounds, or drums made from the same synth. | open |
| 7 | What gets built first. HQ's suggestion, not answered: the synth alone on one PC, so Jon can judge the sound before the rest is built. | open |
| 8 | How a song is saved and opened again, and what happens to the song when the host leaves. | open |
| 9 | What a friend who joins late gets. | open |
| 10 | Undo when several people edit at once. | open |

## Decisions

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
