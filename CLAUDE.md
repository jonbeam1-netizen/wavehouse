# How this project works

## What this game is
- A music-making app for me and my friends: one song, everyone editing it at the same time, each on their own PC, joined by a join code. A web game: plain HTML and JavaScript, played from a GitHub Pages link.
- It is a jamming app and nothing else. No winner, no rounds, no game modes. I said I do not care for other modes.
- It is made with experienced sound designers in mind, and it should feel like home to people who use FL Studio and Ableton.
- A web game only, for now. Its main parts might be rebuilt inside Rage Quit Rumble one day. That is an idea, not approved work: do not build anything for Unity. It is one more reason to keep the song and the sound engine apart from the screens.
- Everything in this game is original: its own name, look, sounds, wavetables and presets. Being in a known kind of software is fine. Copying a specific product is not: no names, graphics, screen layouts, wavetables, presets or sample content from Serum, FL Studio, Ableton or any other product. Features every modern music program has (step grid, piano roll, clip grid, mixer, wavetable oscillators, envelopes, LFOs, a modulation matrix) are fine. Some of my work may go on Steam one day, so keep names and licences clean.

## What we agreed (2026-11-27)

Playing together
- Live, each friend on their own PC, with a join code like my other HTML games.
- Each PC plays the song itself. Only small edits travel between players (a note added, a knob turned). Sound is never streamed between players.

Layout
- Both ways of working, so both kinds of user feel at home:
  - patterns: a step grid for drums, a piano roll for notes, and patterns laid on a timeline to build the song,
  - a clip grid: loops per track that you start in time with the rest.

Sounds
- Our own built-in sounds only. Players cannot load their own sound files.
- We make our own synth. We looked at plugdata and decided against it.
- The synth: as close as we can get to a synth of the class of Serum 2, with a full panel on show, not presets with a few knobs. What HQ listed as doable:
  - 3 wavetable oscillators, a sub oscillator and noise,
  - unison, detune, blend and wavetable position,
  - warp modes (a few first, more later),
  - 2 filters with several types,
  - envelopes, and LFOs with shapes you can draw,
  - drag to assign modulation, a modulation matrix, and macros,
  - an effects rack,
  - later: an arp, note clips, and drawing your own wavetable.
  - Not planned: sample, granular and spectral oscillators.
- Instruments I picked for the first version: drum machine, bass synth, lead and keys synth, pads and strings. (See "Still to settle": one deep synth may cover the last three.)
- Effects for the first version: reverb and delay, filter and EQ, distortion, and pumping (sidechain).

Export
- WAV first.
- MP3 only after you have checked the encoder library's licence and told me what it is. Do not add an MP3 library before that.

Look
- I showed HQ a picture of Serum 2 as the direction: dark, a pro plugin feel, everything for the synth on one panel. HQ read that as a dark studio look with our own layout and colours. I have not confirmed the look in detail. Show me the real screen before any look is called done.

## Still to settle (ask me, do not decide these yourself)
- The name check: HQ ran one quick web search on 2026-11-27 and found no music software and no game called Wavehouse. That is not a proper check (no trademark search, no app stores). Check again before anything is published.
- How many friends in one room. HQ's default, not confirmed: up to 4.
- How players see each other. HQ's default, not confirmed: a colour and name per player, you see their pointer, the track they are on, and their new notes flash in their colour.
- Devices. HQ's default, not confirmed: PC first, phone later, touch not shut out.
- Whether one deep synth covers bass, lead, keys and pads, so the instruments are that synth plus the drum machine. HQ's suggestion, not answered.
- Drums: a drum machine with its own sounds, or drums made from the same synth.
- What gets built first. HQ's suggestion, not answered: the synth alone on one PC, so I can judge the sound before the rest is built.
- How a song is saved and opened again, and what happens to the song when the host leaves.
- What a friend who joins late gets.
- Undo when several people edit at once.

## Not proven (find out early, tell me what you found)
- How many voices of this synth a normal PC can run in a browser. Three oscillators with heavy unison on several tracks is a lot. Build a small test for this before the synth grows.
- How the join code method holds up with 3 or 4 players all editing at once. My other games use it for 2 players, or for co-op where less is sent.
- How close the synth sounds to what a sound designer expects. Only my ear settles that.

## Order of work (HQ's suggestion; put it in your plan for my go)
- Build in stages I can play one at a time. Not everything at once: this is a big game.
- The join code comes after the song works on one PC.
- Let me try each stage before the next one starts.

## How the game is built
Each rule has a reason. Follow the reason when a case is not covered.

1. No build step. ES modules, relative paths, served by any static file server from any sub-folder. Reason: I change things and test from a link within minutes. If you come to believe the sound engine needs a build step to be fast enough, do not decide that alone: say so in the plan, with what it costs me.
2. No files from the internet at run time. Put every library in a lib folder at a pinned version (no CDN links, no web fonts). The join-code service is the only outside connection. Reason: somebody else's server being down must not break the game.
3. Keep the song apart from the sound and the screens. Use these folders:
   - song: the song itself as plain data (tracks, patterns, clips, notes, synth and effect settings). No page or DOM access, no audio, no clock. Every change to the song is one small named edit, so it can be sent to friends, undone, and replayed.
   - engine: everything that makes sound. It reads the song and never changes it. It knows nothing about the screens.
   - view: all drawing. It reads the song and never changes it directly: it asks for an edit.
   - input, net: the same idea, one job each.
   - data: presets, wavetables and tuning numbers as data files.
   Reason: bugs stay findable, online play is just "send the edit", and the song and engine can be carried to another home later.
4. Timing comes from the sound clock, never from the frame rate. Reason: the beat must stay steady when the screen is busy.
5. The synth's heavy work runs off the main page thread. Reason: moving a window or drawing the piano roll must not make the sound crackle.
6. Numbers live in data files. A preset is plain data that the engine reads, and a wavetable is plain data too. Reason: I can tune and add sounds without touching engine code.
7. Write the song and engine code in a plain style: small classes or plain objects, JSDoc types on every function, no clever dynamic tricks.
8. Input goes through one layer that turns devices into actions ("add note", "turn knob", "start clip"). Mouse and keyboard first. Touch is added later through the same layer. No key or mouse checks anywhere else.
9. Online play sits behind one small interface (connect, send, receive), with every message type defined in one file. All players' versions are compared when they connect. Reason: mixed versions must not jam together.
10. One save entry in localStorage for settings, named after the game with a version number, holding one plain object. One more entry, wavehouse.mine.v1, holds My sounds (saved presets), kept apart so a full store never blocks settings (Jon OK'd, 2026-12-11). How songs are saved is still to settle.
11. The game works at any window size on a PC. Text stays readable in a small window.
12. The game can start muted from the address (?mute=1), so every test run is silent from the first moment. Nothing may be left playing sound after a test.
13. Tests must not pin every core for long stretches. My PC sits near me, also at night.

## Join code
- Same method as my other HTML games: PeerJS, the players connect straight to each other, no server of mine, no cost. A short join code.
- Read these first, read only, never edit them:
  - ALL CLAUDE PROJECTS\ACTIVE\Backroom Billiards\net\net.js and net\protocol.js (the newest version of the method; PeerJS is kept in its lib folder, see lib\README.md),
  - ALL CLAUDE PROJECTS\ACTIVE\BLAM\ENGINE.md (the Versus message protocol) and ALL CLAUDE PROJECTS\ACTIVE\BLAM\js\net.js.
- Here PeerJS goes in the lib folder at a pinned version (rule 2).
- Say in the plan who holds the true copy of the song, what happens when two friends change the same thing at once, and what happens when the host drops.

## Checks
- An edit replay check: start from an empty song, apply a recorded list of edits, and compare a hash of the song. It must pass before any change that is meant to leave the song format unchanged is published.
- A test page under tools that runs the song checks without the view and without sound.
- A voice count test page under tools (see "Not proven").
- Debug helpers hang off one object, window.GAME.debug, and nowhere else.
- Numbers do not prove sound or feel. How the synth sounds, how the screens look and how jamming together feels are shown to me in the real game before they are called done.

## Publishing
- GitHub Pages from the main branch root, with a .nojekyll file, under my GitHub user jonbeam1-netizen. Ask me before creating the repository and before anything goes public.
- Every publish bumps a play-test number (0.001, 0.002, ...) and the date, both shown on the title screen, and adds a line to HANDOFF.md saying what changed and what I should test.
- Commit after every finished step. Never force-push.
