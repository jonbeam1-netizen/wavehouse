# HANDOFF: Wavehouse

Read this first in a new session. The rules for this project are in CLAUDE.md.

## Status

- **Version:** play-test 0.012 published 2026-12-13 (https://jonbeam1-netizen.github.io/wavehouse/).
- **Last change:** 0.012: items 96, 100, 102 (finer playlist snaps, no stacked notes on paste, online room case); song format 20, net protocol 21 (every friend must reload). Published before the Fable check finished (Jon: "just publish it").
- **Next:** Jon tries 0.010 to 0.012; nobody has clicked 0.012's new snaps by real mouse in the game; 143, 144 on Jon's go.
- **Open:** 96 to 104, 123, 138 to 142 not started; 105 to 137 built and waiting for Jon's eye and ear.
- **Waiting on Jon:** trying 0.007 on PC and phone; a room with a friend; the name check (item 1); item 103 (launch.json in the public repo).
- **Updated:** 2026-12-13.

## Where we left off

**2026-12-10: a new round from Jon's phone (items 59 to 62): hover hint bar at the top left, a clearer UI for beginners, more drum sounds, FL Studio and Serum 2 research with an open list sheet for his choices.** Session "WAVEHOUSE REMOTE" is the manager. Weekly usage at the start: all models 68 percent (resets 2026-12-12), Fable 14 percent.

**2026-11-30, late evening: play-test 0.006 went live (items 53 to 58, Jon's "Go publish").** Everything below this line about "not published" up to item 58 is now published.

**2026-11-30, evening: the manager job moved to a new main session ("Wavehouse MAIN"). Play-test 0.005 is live; a lot is built after it and NOT published.** Jon's standing instruction for this queue is in Decisions, "Agreed with Jon", last point: Opus builders work through the whole queue, ONE publish at the end when all of it is built and checked, no publish in between unless he asks, paid extra usage stays off.

- **Built since 0.005, on main, not published:** the mixer strip the FL way (item 54, commit 3699266); a drum kit starts folded and its fold arrow is a bigger button (item 55, ccf0b0e, c407581); a mixer track can be routed into other tracks, in the song, the sound engine and online: song format 8, net protocol 8 (item 53a, merged in 5ddba0b); the routing arrows, knobs, menu and lines on the strips (item 53b, commit 41f080d).
- **53b handed back (commits 41f080d, 89ebbb7, 74d5d4d, 94fefca).** Builder's checks: steady 63 of 63 (whole page, new mixer cases M6 to M9), play 75 of 75, song 832 of 832, by hand muted. Main session re-ran song 832 of 832 and looked at its pictures (`reference/shots/item53/`): arrows, knobs and curved lines read right. NOT yet done by a manager: a try by hand; engine, net and files checks (its code is not touched; they run in the final check pass).
- **Items 56 and 57 built (the Tracks column is gone; record, MIDI keyboard, metronome), see the items.** Item 58 all built (pan law and note values: format 9; automation: song format 10, net protocol 10). **Final check pass on main at ab96d32 (Sonnet checker, muted, hidden pane), all passing, no reruns:** song 887 of 887 (edit replay group included), engine 595 of 595, files 48 of 48, net 61 of 61, play 116 of 116, whole steady 73 of 73. WAV export through `engine.renderWav`: 48 kHz, 16-bit stereo; a song with a 4-kick pattern rendered 4.0 s at -9.2 dB peak (the empty default song renders silent, as it should). Next: the 0.006 publish, waiting on Jon's yes.
- **Jon, 2026-11-30, on the 35 px fader at 1366 x 768 (item 53b):** "Fader size is good". Keep it.
- **53b differs from the brief, Jon's call:** the "goes nowhere" sign lies over the slot marks instead of a row of its own; in the default desk at 1366 x 768 the fader is only about 35 px tall (main session's look at `mixer-routes-fan-desk-1366.png` agrees: very short). Rough spots: keyboard focus lost after Enter on an arrow; a line is drawn over the bottom edge of the strip it ends in. Builder's suggestions, not built: a route list with knobs in the picked track's slot column; hovering a strip lights its incoming routes; a line colour for uncoloured mixer tracks.
- **Check pages on main after 53a and item 55, before 53b (run by the old manager, muted, hidden test browser):** song 828 of 828, engine 552 of 552, files 43 of 43, net 56 of 56, play 67 of 69 (the two that fail only in a hidden browser: a click on a playlist block, dragging the sampler's Start mark). The steady check was only run in part after item 55 (the sequencer cases, passing): a whole run is owed before the publish.
- **The queue, in order (all with Jon's go, see items 53 to 58):** (1) finish and check 53b; (2) item 56: the left Tracks column goes away for good, its code to `archive/`, after making sure the sequencer can do everything it did; (3) item 57: metronome and count-in, record what you play, a MIDI keyboard with pitch bend and mod wheel; (4) item 58: a proper pan law (old songs keep the old one) and more values per note (pan, chance, release, slide); (5) item 58: automation, the FL way (right click a knob, "Automate", a block on the playlist with a line you draw), last because it is the largest; (6) every check page, pictures, a WAV export, then publish as 0.006 with a publish-log row.
- **How the builders were run today:** one builder for song / engine / net at Opus medium in its own work copy (port 8799), merged with `git merge --no-ff`; then one for the screens at Opus high on main; each told which files are its own and to leave `HANDOFF.md`, `STATUS.md` and `version.js` alone. Every change to how songs are stored comes with a converter proven on a recorded song (`tools/oldsongs/`).
- **Usage when the job moved:** weekly all models 61 percent, weekly Fable 81 percent. Each Opus builder cost about 1 point of "all models".
- **Waiting on Jon (nothing blocks the queue):** his eye and ear on everything since 0.004; the small choices listed in items 53, 54 and 55; whether the three limiter ideas from today's talk go on the list (an on / off switch for the master's safety limiter, a ceiling knob, a proper limiter as a slot effect: suggested in chat, not logged as an item).
- **Leftovers on disk, not in git:** four finished work copies under `.claude/worktrees/` (the three listed below and `worktree-agent-a3e236c5aed3330e5`, which is 53a), all merged into main.

**2026-11-30, earlier that day: play-test 0.005 went live.** Everything Jon said go on is built, checked and published (items 35 to 51). He has seen pictures only: nobody has heard any of it or used it by hand, and a room with friends on different PCs is untested. Start the next session by asking for his notes on 0.004 and 0.005.

- **Waiting on Jon:** his notes by eye and ear; a try with a friend on another PC; about a dozen small choices, each with a working default (listed in the 0.004 block below and in items 50 and 51).
- **Asked about, not on the list yet:** "Save as WAV" for a loaded sound; a song as JSON plus separate WAVs; time stretching in the sampler; the test file `.claude/launch.json` in the public repository shows the Windows folder name of this PC (there since the first publish; the manager offered to change it).
- **On hold until his go:** the second way of working (items 33, 37; needs our own names for the two modes); a UI round over all windows from his markup; a fuller Settings screen (item 22); speed work, last; his Serum skins as themes (item 31, parked); the name check (item 1: a "WAVE HOUSE" trademark filing was flagged, Jon has not ruled).
- **Leftovers on disk, not in git:** three finished work copies of builders under `.claude/worktrees/` (branches `worktree-agent-adfd535836b170f25`, `-ab7fada5e615eff52`, `-a014ee75b69b6b5e8`), all merged into main. They can be removed when Jon agrees; nothing in them is unmerged.
- **How testing went this session (useful next time):** when nobody has the session open, the in-app browser draws about one frame a second: check pages still pass but slowly (the steady check takes about 15 minutes there), and checks that click a canvas can fail while the game is right; a hidden, muted Edge (`msedge --headless`) with `tools/shots.html` is the way to take full-size pictures; two builders at once only with one of them in its own work copy and its own test server port (8799), never sharing the in-app browser.

**2026-11-27: every stage (1 to 10) is built and play-test 0.001 is published.** Jon approved "All stages, no stops" and then "when everything is done publish that live on github and link me". He has not heard or seen any of it yet: the sound and the look are the agents' and the manager's judgement only.

- Play link: https://jonbeam1-netizen.github.io/wavehouse/
- Repository: https://github.com/jonbeam1-netizen/wavehouse (public, GitHub Pages from the main branch root, remote name `public`, like Backroom Billiards)
- `ARCHITECTURE.md` is the build map: the contracts between song, engine, view, input and net. Read it before changing anything.
- Local test server: port 8797 (`.claude/launch.json`, name `wavehouse`). Every test run with `?mute=1`.

### 2026-11-29: the sequencer round (published in 0.002 on 2026-11-30)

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

### 2026-11-29, later: the whole-project round (published in 0.002 on 2026-11-30; Jon has seen six pictures, not the game)

After the sequencer round Jon said "work on the entire project" and "deploy a whole agent workforce" (items 19 to 30). Four builders handed back; a fifth (the synth panel layout, item 30) was still running when this was written.

- **Song format is 3, net protocol 3** (playlist blocks have a start offset, a name and a colour; the song has markers). Old songs open and are checked to sound the same.
- **Piano roll, playlist, clips** (items 16, 17, 19): blocks and notes resize from both ends; playlist snap Bar / Beat / Step with Alt for single steps; blocks can never overlap; Draw / Select / Split tools, box select, copy, paste, duplicate, markers, a block menu (name, colour, pattern, own copy); piano roll tools (quantize, legato, chop, glue, flip, strum, arpeggiate), chord stamp, scale highlight and snap, ghost notes, triplet grids, lane tabs, zoom both ways; clips: a start choice (Now, Beat, Bar, 2, 4 bars), arrow keys and Enter, an empty cell stops the track. New files `appRoll.js`, `appPlaylist.js`, `musicData.js`, `rollTools.js`. Not built: loop markers in the piano roll, the playlist following the play marker.
- **Mixer and effects** (item 18 A to H): solo rule (click = alone, Ctrl+click = add, Solo off), keys Shift+M / Shift+S / Shift+U, effect names on strips (click = on or off), effect menu (duplicate, copy, paste, copy to track), drag an effect to a strip, rename / recolour / reorder strips, mix knob on every effect, compressor sidechain, knee and gain-reduction meter, EQ curve picture, utility mono / invert / swap, reverb cuts, true left and right meters, a LIMIT sign on the master. New files `appMixer.js`, `view/mixer.css`.
- **Synth and drum machine** (item 24 B to L, N to S): route curve, second source and way; random sources; shared LFOs and a shape library; ring and AM; new warps and a second warp slot; unison stacks; preset search, favourites, A/B, Random; filter response picture, scope; envelope loop; five filter types; glide and quality options; 22 new presets (47 in all). Drums: drive, choke groups, sweep, velocity amounts, per-drum knob names, copy / swap / rename pads, a drum type per pad, 4 new kits. New files `appSynth.js`, `view/synth/synth.css` and others. **Old presets, kits and songs are checked bit for bit against 93 recordings made from the code before the changes.**
- **Online play check:** the timeouts were a fault in the check itself (it waited for a moment with no messages and counted the keepalive pings). Fixed in `tools/netcheck/rig.js`; 62 clean runs in a row; `tools/net-soak.html` runs it many times.
- **Synth window** (items 29, 30), built last: five pages (Sound, Mix, Effects, Routes, Setup), a modulation band under every page, a foot strip with glide, the piano and the scope, a hint line. Full size with the Full button or F. Hand habits on every control in the synth, drum panel and effects: right-click menu, type a value, Ctrl+click reset, double-click = reset or type (a choice on Setup), Alt-drag for route depth, block copy / paste / swap / start again. The knob's cap is drawn in `view/widgets/knobCap.js`, apart from its behaviour, so a theme can swap it later. Not built: meters per source on the Mix page (needs sound-engine work); a route's on/off is depth 0 remembered on that PC only. Docked, the window still scrolls.
- **Check pages, re-run by the manager on 2026-11-30 with everything in:** song-check 411 of 411, engine-check 425 of 425, files-check 22 of 22, net-check 34 of 34.
- **Pictures:** `tools/shots.html?view=NAME` walks the muted game to a named view; a headless Edge takes a full-size picture of it (11 views in `reference/shots/`, not committed). Six were sent to Jon (synth Sound, Mix, Routes, workspace, piano roll, mixer). The manager looked at those four panes and the synth pages in the pictures only.
- **NOT tried by the manager by hand:** resizing in the playlist and piano roll (item 19). One try in the playlist did not get as far as a block: clicking a row with an empty pattern painted nothing and gave no hint. Whether that is intended is unknown. The builder's own report says both edges were dragged with the real pointer at three sizes.
- **Not proven:** anything by ear; a room with friends on format 3; drags with Alt, Ctrl or Shift held and right-drags were sent from script, not a real hand; Firefox and Safari.
- **Known:** two friends moving playlist blocks at the same moment can still make an overlap; panes are cramped by default when several are open; mixer strips are wide (4 to 5 fit at 1280).
- **Questions waiting for Jon** (each has a built default): mixer (solo click rule, keys, effect drop moves or copies, strip width, one or two invert switches); synth (same-key fade, glide in poly, own LFO shapes, envelope bends, pad drive); playlist and piano roll (snap starts on Beat, click on empty while things are picked, where paste lands, double-click a block, scale and key per player or in the song, clip start choice per player or per room).
- **Agents used:** piano roll, playlist and clips (Fable, high, with two forks of itself); mixer and effects (Fable, high); synth and drums (Fable, high); online play check (Fable, medium); Serum 2 research (Fable, medium); three Sonnet researchers (items 22 to 24); synth layout (Fable, high, running).

### 2026-11-30: free floating windows (published in 0.003; Jon has seen four pictures, not the game)

Items 32 and 34. The docked workspace is replaced by floating windows, for the FL-style way of working. The old docked code is in `archive/docked-layout/`.

- **Fixed:** the top bar; a left column with the track list above the sound browser (hide with the Browser button or Alt+B); a tray along the bottom with a bar for every instrument that is not open.
- **Floating:** Playlist, Sequencer, Piano roll, Clips, Mixer, Keyboard, and up to 4 instrument windows. Move by the title bar, resize from any edge or corner, click to bring to the front, double-click the title bar to maximise, snap to edges and to other windows (Alt moves freely, Escape puts it back). Top bar buttons and Alt+1 to Alt+7 show, front or hide.
- **Instruments:** one open at a time; picking another track swaps the window to it and the old one goes back to its bar; a pin keeps a window open beside the next. The piano strip sits in the foot of the instrument window, or in the Keyboard window.
- **Layouts:** remembered on the PC per screen size class (the settings save entry); a Layout menu with Default, Beat, Arrange, Mix, Sound, the player's own named layouts, Reset, Bring all into view, Cascade. Data in `data/layouts.json`.
- **Code:** `windows.js` (window manager, no page access), `appWindows.js`, `view/windowArea.js`, `view/instTray.js`, `view/layoutMenu.js`, `view/windows.css`; 64 theme values in a "Windows" group, `desk-bg` is the backdrop. ARCHITECTURE.md describes the pane interface (a pane is given a box and told when it changes size), which is what the second way of working (item 33) will reuse. No song or net change.
- **Checked by the manager on 2026-11-30:** song-check 411 of 411, engine-check 425 of 425, files-check 22 of 22, net-check 34 of 34; the full-size pictures of the default layout and a floating synth at 1600 x 900.
- **Checked by the builder only:** every gesture by hand at 1280 x 760, parts at the other sizes; all pictures in `reference/shots/` (`layout-*`, `floating-*`, `compare-*`).
- **Not proven:** how moving and resizing feel in motion (the test browser draws about one frame a second); Alt-to-move-freely with a real hand; friends' pointers in a live room; anything by ear.
- **Seen by the manager in the pictures:** in a floating synth window at 1600 wide the knob names under each oscillator run together ("Position Unison Detune Blend") and "Random" is cut short; the top bar is on two rows.
- **Slow spots noted for the speed round:** each open instrument window builds a whole synth panel (two open: about 23,500 page elements); resizing redraws that window every frame.
- **Builder's questions for Jon** (each has a built default): track list in the left column or its own window; keyboard in the instrument's foot or a fixed strip; tray shows every closed instrument or only shrunk ones; maximise covers the left column or not; picking a track swaps the open instrument quietly or brings it to the front; a thin gap between snapped windows or flush; Alt+1 to 7 or other keys.

### 2026-11-30, later: the FL-way rebuild (published in 0.004; Jon has seen six pictures, not the game)

Items 35 to 47. Jon said the program must work the FL way, quizzed the details, and said: keep working through all four stages without stopping, publish once at the end (item 44).

- **Synth window (item 35):** scales with its window instead of cutting off.
- **Stage 1 (items 36, 38, 42, 43):** a pattern holds every instrument; one picked pattern, shown in the top bar and in a list beside the playlist; the sequencer lists every instrument; 32 free playlist lanes; empty blocks; a click on a block picks its pattern; a note picture on a row opens the piano roll; a sound dragged from the browser onto the sequencer adds or swaps an instrument. The clip grid is in `archive/clip-grid/`.
- **Stage 2 (items 39, 45):** a master and 16 numbered mixer tracks, 10 effect slots each, a mixer number box on every sequencer row and in every instrument window's bar; instruments keep their own volume, pan and effects.
- **Stage 3 (item 46):** a sampler instrument with its own window; 21 built-in sounds made from our own drums and synth presets; kit pads that play a sound; drum symbols of our own; the kit's drum piano roll.
- **Stage 4 (items 40, 41, 47):** loading own sound files (10 seconds and 2 MB a sound, 32 sounds and 32 MB a song) into a sampler or a kit pad; "This song's sounds" with rename and remove; the question "take the sounds your friends load?" asked once on the way into a room, a switch in a new small Settings screen and in the Online panel; progress while a sound travels; a "no sound here" mark where a sound did not arrive; sounds travel inside song files; a smallest window size per instrument kind.
- **Song format 7, net protocol 7.** Songs of 0.001 to 0.003 are not opened (a plain sentence says why; nothing is deleted). Friends must all be on 0.004.
- **Checked by the manager on the final copy, muted, 2026-11-30:** song-check 738 of 738, engine-check 524 of 524 (every older sound fingerprint unchanged), files-check 38 of 38, net-check 51 of 51, play-check 64 of 66. The two that fail there ("a click on a block picks its pattern", "dragging the Start mark on the wave") fail only in the manager's hidden test browser, which draws about one frame a second: both were done by hand in the real game and work. By hand: a WAV export of a song with drums and a sampler (8.5 seconds, sound in it), of the sampler alone, and of a sampler playing a loaded sound: all have sound in them. Pictures of every stage looked at full size (`reference/shots/`).
- **Checked by the last builder over the real connection** (two tabs on this PC, the public PeerJS service): a sound went host to friend and friend to host, arrived after the friend switched "take sounds" on, marks cleared without a reload, same song fingerprint on both.
- **Not proven:** anything by ear (the sampler, the mixer slots, the built-in sounds); Jon's own hand on any of it; a room with friends on different PCs; Firefox and Safari; the OS file chooser itself (files were handed to the real picker element and dropped as real drop events); saving a file through the menu click (made through the same code instead).
- **Known:** the net check failed one of 51 once for the builder (it compares players in join order) and passed 51 of 51 for the manager: a flaky check, not chased further. The same pattern on two lanes over the same stretch plays every note twice. If the host does not take sounds, loaded sounds cannot be shared in that room. An MP3 decoded by two different browsers can count as two sounds; a WAV never does. Loading a sound needs https or localhost.
- **Agents used:** Fable high (scaling, stage 1b), Fable medium (stage 1a), then Opus because the weekly Fable allowance was at 76 percent: Opus medium (2a, 3a, 4a), Opus high (2b, 3b, 4b). 1a and 4a worked in their own work copies and were merged.
- **Choices collected for Jon** (each has a built default; details in items 35, 43, 45, 46, 47): the smallest synth window is large; the drum kit starts open; the same pattern over itself is refused by click and allowed by drag; new patterns get their own colour; the left Tracks column doubles the sequencer rows; three things are called "track"; picking an instrument jumps the mixer to its strip; the master is at the left; a mixer solo silences instruments on the master; a host who says no stops sharing; whether songs get converters from now on (item 48); "Save as WAV" for a loaded sound (asked about, not on the list yet).

### 2026-11-30, after 0.004: songs of 0.001 to 0.003 open again (item 49, not published)

- `song/convert.js` brings song formats 1 to 6 up to format 7, one step per format; `openAnySong` (song/validate.js) is the one door the library, Continue and song files use. An old song opens as a new copy "<name> (from 0.003)"; the old entry is never written over. The mapping in plain words is in item 49 and at the top of `song/convert.js`.
- Proof that they sound the same: `tools/oldsongs/` holds the old test songs and the old engines' recorded sound; engine-check group `convert` renders the converted songs and compares, bit for bit (song mode and pattern mode).
- `version.js` is untouched: still 0.004. Jon decides whether this goes out now as 0.005 or with the next publish.
- The old play-test code used for the recording sits in `reference/old/` (private, never committed).

### Publish log

| Play-test | Date | What changed | What Jon should test |
|---|---|---|---|
| 0.001 | 2026-11-27 | First publish: the whole game. Synth, drum machine, effects, sequencer, piano roll, playlist, clips, mixer, save and open, WAV export, online play by join code. | 1. Does it sound good? Try a few presets and kits, the default new song, a full beat with effects. 2. The look and the layout of the panes. 3. A real room with friends on different PCs: join, edit at the same time, join while it plays. 4. Save, reload, Continue. Export a WAV and listen to it. |
| 0.002 | 2026-11-30 | Every pane rebuilt (items 13 to 30): sequencer (row tools, lanes, swing, row lengths, finer grids), piano roll (tools, scale, chords, resize from both ends), playlist (resize from both ends, snap, split, markers, block menu), clips (start choice), mixer and effects (solo rule, effect names on strips, sidechain, meters), synth (pages, modulation band, right-click menus, type a value, 22 new presets, new warps, filters and sources), drum machine (drive, choke groups, 4 new kits). Song format 3: songs saved by 0.001 open and are checked to sound the same. Friends on 0.001 cannot join a 0.002 room. | 1. Resize a block in the playlist and a note in the piano roll from both ends. 2. The synth window: press F for full size, try the pages, right click a knob, drag a source grip onto a knob. 3. Listen: old presets should sound as before; try the new presets and kits, ring mod, the new warps and filters. 4. The sequencer: row menu, the lane tabs, swing. 5. The mixer: solo, effect names on strips, the compressor's "Listen to". 6. Does anything look cramped or hard to read at your window size? 7. Open a song saved in 0.001. |
| 0.003 | 2026-11-30 | Free floating windows replace the docked layout (items 32, 34): move, resize, snap, bring to front, maximise; a Layout menu with ready-made and own layouts; a tray along the bottom for instruments, with a pin to keep one open; the piano strip lives in the instrument window or a Keyboard window. No change to songs or online play. | 1. Drag and resize windows: does it feel right, does the sound stay clean while you do it? 2. Snapping to edges and to other windows, Alt to move freely. 3. The Layout menu: try Beat, Arrange, Mix, Sound, save your own, reload the page. 4. Instruments: click tracks, the tray bars, the pin, F for full size. 5. Is anything lost or hard to find compared with the old layout? 6. Your window size: is the default layout tidy? |
| 0.004 | 2026-11-30 | The FL way (items 35 to 47): patterns hold every instrument, a pattern picker and list, the sequencer lists every instrument, free playlist lanes, empty blocks, click links between the windows, drag from the browser; a master and 16 mixer tracks with 10 effect slots and a mixer number on every instrument; a sampler and its window, built-in sounds, drum symbols and a drum piano roll for the kit; loading own sound files, sent to friends who agreed; a Settings screen; the synth window scales instead of cutting off. Song format 7: songs of 0.001 to 0.003 do not open. Friends must all be on 0.004. | 1. The links: pick a pattern in the top bar and in the list, place an empty pattern, click a block, click a row's note picture. 2. The sequencer: add instruments, fold the kit, drag a sound from the browser onto it. 3. The mixer: give instruments a number on their row and in their window, put effects in slots 3 and 8, drag a slot. Listen. 4. The sampler: drag the marks on the wave, loop, pitch, try the built-in sounds and presets. Listen. 5. Load a WAV with "From my PC...", drop one on a kit pad, try a file over 10 seconds. 6. Host a room, read the question; a friend joins and says no, then switches it on. 7. Save a song to a file and open it; export a WAV. 8. Make a synth window smaller. |
| 0.005 | 2026-11-30 | Three of Jon's notes on 0.004 and the old songs: songs of 0.001 to 0.003 open again as converted copies, proven to sound the same (item 49); the synth and sampler are one picture that scales with its window, up as well as down, and the window keeps the panel's shape (item 50); nothing in the UI moves or resizes its neighbours when a value changes, with a new check page for it (item 51). No change to how songs are stored: 0.004 and 0.005 can share a room. | 1. Change the tempo across 99 and 100; drag synth knobs and mixer faders; pick tracks and patterns with short and long names: does anything still shift? 2. Resize a synth and a sampler window by an edge and a corner, press F: one picture, nothing stretched? Is the biggest size (2 times) right? 3. Open an old song from the Song menu: does it sound as you remember? 4. Are any names cut short where you do not want it (song name, pattern names)? |
| 0.006 | 2026-11-30 | Items 53 to 58: mixer tracks route into other tracks with arrows, knobs and lines (song format 8, net 8); mixer strips the FL way; a drum kit starts folded; the left Tracks column is gone (the sequencer does its job); record, MIDI keyboard (Chrome and Edge), metronome and count-in, pitch bend and mod wheel as synth sources; a pan law (Old / Even loudness, song format 9) and per-note pan, release and slide in the piano roll's lane; automation: right click a knob > Automate, draw the line in the Automation window, clips on the playlist (song format 10, net protocol 10: every friend must reload). Old songs convert and sound the same. | 1. Mixer: pick a track, click arrows under other strips, drag the route knobs. 2. Record: Record on, Play, play keys (and a MIDI keyboard if you have one); metronome and count-in. 3. Piano roll lane: Pan, Release, Slide. 4. Automation: right click a filter cutoff > Automate, draw a line, play in Song mode. 5. Song > Settings > Pan law. 6. A room with a friend: everyone on 0.006 (Ctrl+F5). |
| 0.007 | 2026-12-11 | Items 59 to 95 and 64: hover hint bar at the top left; restyle with grouped, outlined sections; more drums and a preset pack; LFO shape tools; FL-style piano roll and playlist mouse (playlist tool row: magnet snap menu, draw, paint, mute, slice, select, playback); playlist tracks with mute, name and colour, markers; shortcut help as a piano layout (F1); stem export; Browser sections fold; My sounds (saved presets); mixer strips slimmer; pattern length follows the notes (fixes the friend's empty-bars bug); phone mode (tabs, sticky Shift / Ctrl / Alt, Copy / Paste / Dup, touch, pinch); the host keeps its room if the join service drops. Song format 15, net protocol 15: old songs open as converted copies; every friend must reload (Ctrl+F5). | 1. Playlist: each tool in the new row, the magnet menu, Alt for no snap; zoom and Compact now in the title bar. 2. Piano roll and playlist mouse: does it feel like FL? 3. F1 help. 4. Browser folding, My sounds. 5. Export WAV with "each mixer track". 6. On your phone: open the link, the tabs at the bottom, Shift / Ctrl / Alt, Copy / Paste / Dup, mixer. 7. A room with a friend on 0.007. 8. Open an old song: does it sound as before? |
| 0.008 | 2026-12-11 | Items 105 to 131 (not 123): count-in in a menu by Record; Pitch row in the sequencer (per-step note); piano roll gets the playlist tool row; grid drop-down; pattern picker in the sequencer; a strip to just pick an instrument; scroll strips at the top of playlist, sequencer and piano roll; taller playlist ruler with its own loop lane; FL-style loop (song repeats, Select box sets the loop); hover light everywhere; x on instrument tray bars; kit line opens/folds the kit; Paint note fix; pattern length dragged to any beat; every effect in its own window with a picture; distortion rebuilt; reverb, delay, compressor and EQ v2 (old songs keep their old sound; "Use today's sound" in the window); EQ dots drag; background scope (button by Fullscreen); instrument title bar: rename, colour, room to grab; Glide in Voicing; new song starts on the plain saw. Song format 18: older songs convert. Friends must all be on 0.008. | 1. Scroll the playlist, sequencer and piano roll by the strip at the top; get back to bar 1. 2. Loop: Loop button, a Select box, right-click to clear; does the song go round to bar 1? 3. Drag the sequencer end handle to 3 beats: does the pattern play 3 beats in the playlist too? 4. Pitch row on a drum. 5. Open each effect from a mixer slot: the pictures, and LISTEN to the distortion, reverb, delay, compressor, EQ (drag its dots). 6. The scope button by Fullscreen, with music. 7. Double-click an instrument window's name; right-click it for colour; drag windows by their empty title part. 8. Hover around: is it clear what you point at? 9. Count-in under the arrow by Record. |
| 0.009 | 2026-12-12 | Item 132: open a song while in a room. Anyone (host or friend) can start a new song, open one from the library or open a song file; it replaces the room's song for everyone, with a note saying who opened what. Playback stops and undo is cleared on every PC; each PC saves the room's new song as a new library copy. Net protocol 19: friends must all be on 0.009 (reload). | 1. Host a room with a friend. 2. Open a saved song: does the friend get it, with the note? 3. Have the friend open a song file: do you get it? 4. Open a song while it plays: how does the stop sound? 5. Make edits after the swap on both PCs: do they show on both? |
| 0.010 | 2026-12-12 | Items 133 to 137. Knob's modulation ring easy to grab and shows its amount on hover (133, 136). Synth closer to Serum 2's way of working (134): drag the envelope's points on a time scale, ms or beats; LFO block left to right (Free / Retrig / Envelope rows, shape name, direction, grids, one Rate knob with Hz / Tempo, Tri, Dot; Bar lock, Loop from); LFO routes one way (switch per route); source tabs Env / LFO / Rnd / Velocity / Note; oscillator number boxes; Effects page with + Add, Mix knobs and meters; macro names (double-click); pages Osc / Mix / Effects / Matrix / Setup. My sounds keep drawn curves (135); lists in a switched-off block work (137). Song format 19, net protocol 20: friends must all be on 0.010. Two Fable checks before publishing. | 1. Drag an envelope's points; switch ms / Beats. 2. LFO: Tempo, Tri, Dot, the mode rows; LISTEN to Bar lock and Direction. 3. Drag an LFO onto a knob; grab its purple ring; hover it. 4. Double-click a macro name and type one. 5. Effects page: + Add, Mix knobs, meters with music. 6. Open an old song: same sound? |
| 0.011 | 2026-12-13 | Item 123: "Acoustic Kit", a real recorded drum kit (Big Rusty Drums by Karoryfer Samples, CC0), last in the kit list: 12 pads, harder hits play harder recordings; loads only when used. Screen fixes 97, 99, 101 (phone), 104, 138 to 142, 103 (launch.json out of git). Taste calls to judge: Browser starts closed in Arrange at laptop size; "Song's sounds" when narrow; "File" button in very small windows; phone mixer band shows its title. No format change: song format 19, net protocol 20 (0.010 friends can still join). Quick check only (Jon's pick): every check page passed, no Fable look. | 1. Load Acoustic Kit and LISTEN: kick, snare, hats, toms, cymbals at soft and hard hits. 2. Playlist pattern list: the dots open the menu. 3. Mixer effect window: drop lists open. 4. Arrange layout on the laptop. 5. Phone: menus and drum window. |
| 0.012 | 2026-12-13 | Items 96, 100, 102: the playlist's snap menu has 1/6, 1/4, 1/3, 1/2 step and 1/6, 1/3 beat, so blocks go on parts of a step (old songs convert and sound the same); paste and duplicate in the piano roll never put a note on top of another (a Ctrl-drag copy still can); online, a third friend grabbing the code first no longer splits the room. Song format 20, net protocol 21: every friend must reload. Published on Jon's "just publish it" with the Fable check stopped by Jon before its real-mouse look; every check page had passed on the merged code (song 1061, files 62, net 96, engine 1040, steady 117, resize 77, play 557 with and without focus, real hand 22). | 1. Playlist snap menu: pick 1/3 step, paint and move blocks; play. 2. Piano roll: copy notes, paste onto the same place: no doubles. 3. Open an old song: same sound? 4. A room with a friend. |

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

## Open list (every open item; details in the doc named)

Next free item number: 151

### Starting questions (from the start prompt)

- 1 Name check: parked by Jon (again 2026-12-12: keep parked; check before Steam) -> archive/notes/open-list-details.md
- 2 How many friends in one room (default 4): built: up to 4 (host + 3 friends) (Jon, 2026-12-10: "already in"); Jon to confirm -> archive/notes/open-list-details.md
- 3 How players see each other: built: colour and name, pointer, picked instrument, new notes flash (Jon, 2026-12-10: "already in"); Jon to confirm -> archive/notes/open-list-details.md
- 4 Devices: PC first, phone later: built: PC first, touch not shut out (phone is 64) (Jon, 2026-12-10: "already in"); Jon to confirm -> archive/notes/open-list-details.md
- 5 One deep synth for bass, lead, keys, pads: built: one deep synth covers bass, lead, keys, pads (Jon, 2026-12-10: "already in"); Jon to confirm -> archive/notes/open-list-details.md
- 6 Drums: own machine or from the synth: built: own drum machine with kits (Jon, 2026-12-10: "already in"); Jon to confirm -> archive/notes/open-list-details.md
- 7 What gets built first: done: synth first, then the rest (Jon, 2026-12-10: "already in"); Jon to confirm -> archive/notes/open-list-details.md
- 8 How songs are saved; host leaving: built: Song File menu saves and opens; host leaving is in 78 (Jon, 2026-12-10: "already in"); Jon to confirm -> archive/notes/open-list-details.md
- 9 What a late joiner gets: built: a late joiner gets the whole song (Jon, 2026-12-10: "already in"); Jon to confirm -> archive/notes/open-list-details.md
- 10 Undo with several people: building in 78 -> archive/notes/open-list-details.md

### Research and suggestions

- 11 Serum 2 screenshots: drawn velocity / note curves merged 70ab6fe (format 13); Jon to hear -> archive/notes/old-items-sort-2026-12-10.md
- 14 Sequencer suggestions A to L: done -> archive/notes/old-items-sort-2026-12-10.md
- 16 Piano roll research: done -> archive/notes/old-items-sort-2026-12-10.md
- 17 Playlist and clips research: mostly done; mute on playlist tracks MERGED (5739bb7, format 14 / protocol 14), all checks pass on main; Jon to try -> archive/notes/old-items-sort-2026-12-10.md
- 18 Mixer and effects research: done -> archive/notes/old-items-sort-2026-12-10.md
- 21 Keep researching DAWs: in work -> archive/notes/open-list-details.md
- 22 Customizability research: Follow (batch 2), My sounds + Settings defaults (batch 3, e83b4f7) merged; Jon to look -> archive/notes/old-items-sort-2026-12-10.md
- 23 Whole-program workflow research: preview, search, Ctrl+S, Tap, Loop switch merged (Jon to look); shortcut help screen (F1) and stems (each mixer track its own WAV) MERGED on main (batch 6, 9cc9b23; PC piano drawn as two keyboards per Jon); check of main after the merges running -> archive/notes/old-items-sort-2026-12-10.md
- 24 Synth and drum machine research: sustain pedal merged 70ab6fe (MIDI CC 64 or the key left of 1); Jon to try -> archive/notes/old-items-sort-2026-12-10.md
- 27 Jon's seven Serum 2 screenshots: research done; layout pass is 30 -> archive/notes/open-list-details.md
- 28 Serum 2 research, second pass: curves, key track, pos spread merged 70ab6fe; LFO drawing tools and route on/off merged 2f88e2f (all checks passed on its branch; Jon to try) -> archive/notes/old-items-sort-2026-12-10.md

### Layout and windows

- 12 Layout like Jon's FL desk: built; Jon to look -> archive/notes/open-list-details.md
- 29 Synth panel layout plan: plan; see 30 -> archive/notes/open-list-details.md
- 30 Synth panel layout pass: done -> archive/notes/old-items-sort-2026-12-10.md
- 31 Skins like Jon's Serum skins: idea, parked -> archive/notes/open-list-details.md
- 32 Floating windows: built, published 0.003 -> archive/notes/open-list-details.md
- 33 Switch FL mode / Ableton mode: NOT NOW (Jon, 2026-12-10: "just focus on FL, not Ableton stuff") -> archive/notes/open-list-details.md
- 34 Floating first, FL first: published 0.003 -> archive/notes/open-list-details.md
- 35 Synth window made small: built; Jon to look -> archive/notes/open-list-details.md
- 37 More like FL, less Ableton: done: clip grid archived; FL only (Jon, 2026-12-10) -> archive/notes/old-items-sort-2026-12-10.md
- 56 Left Tracks column removed: built; Jon to look -> archive/notes/open-list-details.md
- 59 Hint bar at the top left: merged; Jon to look -> archive/notes/open-list-details.md
- 60 Clearer look for beginners: merged; Jon to look -> archive/notes/open-list-details.md
- 63 Windows resize properly: merged; Jon to look -> archive/notes/open-list-details.md
- 64 Easy to use on a phone: go (Jon, 2026-12-10: "we can publish before this then publish again after"); part 1 touch input BUILT on branch worktree-agent-ad372ebb7ff1a6339 (3500306: tap, drag, long press = right click, double tap, two-finger pan, pinch zoom, second finger = fine), all checks pass, no real phone tried; part 2 phone screen layout BUILT on branch worktree-agent-a0f6dfceb15b633f1 (tab bar, one window at a time, sticky Shift / Ctrl / Alt, Copy / Paste / Dup, 40 px targets), all checks pass, no real phone tried; to merge after the tidy pass -> archive/notes/open-list-details.md
- 68 Fullscreen button: merged; Jon to look -> archive/notes/open-list-details.md
- 74 Compact button, sequencer and playlist: merged; Jon to look -> archive/notes/open-list-details.md
- 105 Count-in button takes too much room in the top bar (word "COUNT-IN" + a value kept wide enough for "2 bars"); make it smaller. Jon picked: move count-in into a small menu by Record, out of the top bar (Jon, 2026-12-11; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 119 Background vectorscope / oscilloscope: a toggle next to the fullscreen button that fills the empty workspace background with a live vectorscope of the master sound: one fine line in the UI yellow over a faint grey round graph (circle, cross, tick marks; Jon's pictures: Lissajous scope + yellow round scope). Must look good and stay light on CPU (Jon, 2026-12-11, 3 pictures; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF

### Sequencer and piano roll

- 13 Sequencer one pane at a time: done (13e Undo then Redo click: checked in batch 1) -> archive/notes/old-items-sort-2026-12-10.md
- 15 Sequencer A to L, "do everything": done (theme picker waits for 31) -> archive/notes/old-items-sort-2026-12-10.md
- 26 Play notes with the PC keyboard: PC key letters, first key not lost: merged 0d9e666; Jon to look -> archive/notes/old-items-sort-2026-12-10.md
- 38 Sequencer like FL: done -> archive/notes/old-items-sort-2026-12-10.md
- 55 Kit starts folded, bigger fold arrow: built; Jon to look -> archive/notes/open-list-details.md
- 67 Sequencer steps: rectangles, two tones: merged; Jon to look -> archive/notes/open-list-details.md
- 75 Wheel over the ruler zooms: merged; Jon to look -> archive/notes/open-list-details.md
- 76 Steps stand up, like FL: merged; Jon to look -> archive/notes/open-list-details.md
- 108 Sequencer step-row picker (Velocity / Chance / Repeat / Shift, "Pick a row"): keep only Velocity and Pitch. Pitch = a note per step, FL-style (drag bars up/down), mostly for drums / sampler (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 112 Sequencer: stuck, can't move to other bars along the bar ruler (pattern longer than the view, SHOW 8); needs a clear way to scroll / drag along the bars (like 106 / 107 for the playlist). Jon: the bottom scroll bar is there but nobody looks there: take it out and put the scroll bar up by the bar ruler instead (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 113 Sequencer SHOW buttons read "1 BAR 2 4 8" (confusing): make it "BARS: 1 2 4 8" (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 114 Sequencer: the "Pattern 1" box at the top should let you switch patterns (pick another pattern there) (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 115 Sequencer instrument rows: a neutral button / empty spot that only selects (highlights) the instrument so the keyboard plays it, without opening any window (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 126 Sequencer pattern length: take out the bar-count buttons (SHOW / BARS 1 2 4 8, crossed out; replaces 113) and let the end handle drag to any number of beats / bars (Jon, 2026-12-11, picture; BUILT as view length only: end handle drags to any beat; the pattern still PLAYS in whole bars (true free length needs song format 18, manager to do next), 2026-12-11, not published, Jon to look) -> HANDOFF
- 127 Sequencer drum row: clicking the closed kit's strip ("No hits in this pattern yet...") opens the kit's pad rows; clicking the open kit's header strip (the empty band beside the kit name, above Kick) closes it again. A click on a row's strip never opens the piano roll: only the piano roll button does (Jon: "if I want piano roll I'll click the piano roll button") (Jon, 2026-12-11, 3 pictures; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 110 Piano roll tools must match the playlist's: swap the piano roll's Draw / Paint / Select words for the playlist's icon tool row (draw, paint, mute, slice, select, listen) (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 111 Grid picker ("GRID < 1/16 >") has only arrows: give it a drop-down menu of the sizes too (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF

### Playlist

- 19 Playlist after 0.001: done -> archive/notes/old-items-sort-2026-12-10.md
- 36 Playlist refusing a click: done -> archive/notes/old-items-sort-2026-12-10.md
- 66 Playlist clicks like FL: merged; Jon to look -> archive/notes/open-list-details.md
- 73 Overlap: top lane plays, no red note: merged; Jon to look -> archive/notes/open-list-details.md
- 90 Pattern keeps playing empty bars after notes are removed: bug report (Jon, 2026-12-10: "My friend clicked on the pianoroll for the sequencer a few bars then clicked them away and it keeps going all the way through those bars that arent there anymore"); seen on published 0.006, which had no auto length; item 66 (unpublished) should shrink it; to prove with a real-click play check (paint in the piano roll, right-click them away, pattern back to 1 bar); FIXED with 93 on branch worktree-agent-a4f89beb892d646f9 (ca66ac0, 3166ffc): same cause, the undo / redo order of pattern length fits; real-click check passes; to merge after the FL track builder -> patternFit.js
- 92 Piano roll and playlist mouse handling the same as FL Studio (piano roll part BUILT on branch worktree-agent-a85193e489d5a929e 6a74347, all 8 gap items, all checks pass; playlist part BUILT on branch worktree-agent-a3f62d496be85d383 (5435135, includes batch 4), all checks pass; both MERGED on main (19eec4a, d082b48), full check running; then block mute, Mute tool, track names / colours / right-click menu, Ctrl+right-drag zoom BUILT and merged (9b37bed, b7a6e5f; song format 15 / protocol 15), all checks pass; per-lane height skipped) (clicks, drags, right-drag delete, Shift / Ctrl / Alt modifiers, resizing, slicing, selecting, wheel): go; first a gap list against FL's public manual, then build; after the restyle, playlist part after batch 4 merges (Jon, 2026-12-10: "make the piano roll and playlist mechanically work the same as FL Studio's. Like mouse-wise"; "keep working on this all night") -> HANDOFF
- 93 Undo bug: a note added past the pattern end and then moved / resized in one gesture (also a plain Draw-drag); after undo the pattern stays one bar too long; likely the order of patternFit undo steps in song/store.js; found by the item 92 builder; to fix with item 90; FIXED (see 90), all checks pass on branch -> patternFit.js
- 94 Browser: every section collapses on its caption (no hover; the texts stay inside): go (Jon, 2026-12-10, picture of This song's sounds / My sounds: "these need to be a hover message or something they take waaay too much room, or have both tabs collapsable"; then "no hover", "collapse"; then "collapse these as tabs by default, make it clear they are collapsed tabs": This song's sounds and My sounds start collapsed, arrow + tab look + item count), with item 91; MERGED with 91 -> HANDOFF
- 95 Playlist tool row the FL way: every FL playlist mouse tool (snap magnet, draw, paint, mute, slice, select, playback; NO delete tool (Jon: "we can right click anyway"), NO zoom tool (Jon: "no zoom tool either we dont need it"), NO slip tool: Jon, "dont care for this one the (slip tool) dont do that one") as an icon button, our own icons drawn in the same spirit (not copied), each tool's name and what it does in the hint bar on hover: go (Jon, 2026-12-10, picture of FL's playlist toolbar: "they have different mouse tools... research and look them up we need these and icons like theirs, when you hover over it, it tells you in the tooltip window top left what they are called and what they do"); snap menu like FL's (Jon's picture, 2026-12-11): Main, Line, Cell, (none), 1/6 step, 1/4 step, 1/3 step, 1/2 step, Step, 1/6 beat, 1/4 beat, 1/3 beat, 1/2 beat, Beat, Bar, Events, Markers; BUILT on branch worktree-agent-a63a278168ea716ec with the playlist half of 91 (8d75de0..0f922b9), all checks pass, no format change; triplet / part-step snaps shown greyed (blocks sit on whole steps; making them work needs a format change); to merge after the 91 merge on main -> HANDOFF
- 96 Triplet and part-step snaps in the playlist (1/6, 1/4, 1/3, 1/2 step; 1/6, 1/3 beat): blocks at finer positions, a save-format change: AFTER the 0.007 publish (Jon, 2026-12-11: "After publish"); BUILT, merged bc7619d (song format 20, net 21), published 0.012 -> HANDOFF
- 97 Hint titles cut mid-word at 40 chars (30 controls; view/hintBar.js:417); Layout menu descriptions cut; Browser caption cut with a count (final check, after publish); BUILT 9e49653 (taste call: "Song's sounds" caption when narrow), published 0.011 -> HANDOFF
- 98 Synth: "Vel sense" on the Note block edge; LFO Clear / Flip / Invert / Mirror clipped at 1366 (after publish); already fixed by 134 (checked in pictures), published 0.011 -> HANDOFF
- 99 Arrange layout at 1366: sequencer and piano roll cramped with the lane open (after publish); BUILT 918e910 (taste call: Browser starts closed in Arrange at laptop size), published 0.011 -> HANDOFF
- 100 Dup / paste can put a note exactly on top of another (after publish); BUILT, merged bc7619d (left open: a Ctrl-drag copy or a note move can still stack notes), published 0.012 -> HANDOFF
- 101 Phone looks: mixer empty band with only "Solo off"; drum panel header and "From my PC" cut; small snap / Song File menu rows and help x; PC-key wording on phone; More sheet count-in box (after publish); BUILT b55e515 (taste call: phone mixer band shows its title), published 0.011 -> HANDOFF
- 102 Online: finding 5 edge case (a third friend claims the code first, two rooms stay apart); real 2-PC room test (after publish); BUILT, merged bc7619d (loopback checks only; the real 2-PC test is Jon's), published 0.012 -> HANDOFF
- 103 .claude/launch.json in the public repo shows the Windows user folder: move it out or ignore it ; DONE 2026-12-12 (Jon: go on all): no longer in git, kept on this PC; older public commits still show it -> HANDOFF
- 104 Hint bar is short at 1024x700 (165 px); the row is full (room by Online is kept for friends, item 51): later, maybe take room from the song name (final check; left as is for 0.007); BUILT b92d23e, f725257 (taste call: "File" button in very small windows), published 0.011 -> HANDOFF
- 106 Playlist: stuck scrolled to bar 13+, can't get back to bar 1; let the empty strip above the bar ruler be click-and-drag to scroll the playlist (FL-style scroll bar) (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 107 Playlist: a visible scroll bar in that top strip, so it's clear you can scroll through the playlist (goes with 106) (Jon, 2026-12-11; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 109 Loop selection on the ruler (orange band over the bar numbers) is confusing; make how it works much simpler. Jon: like FL; at the end of the last bar it simply repeats anyway; the select tool is the real way to pick a loop range (as in FL), but keep a Loop button / option for beginners and make it work less confusingly (Jon, 2026-12-11, picture; BUILT: song wraps to bar 1 after the last bar; Select box sets the loop and turns Loop on; right-click band clears, 2026-12-11, not published, Jon to look) -> HANDOFF
- 120 Hover highlight: whatever the mouse is over (button, knob, clip, ruler, handle) lights up a little, so it is clear what you are pointing at when things are cluttered (Jon, 2026-12-11, said with 109; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 121 Bottom INSTRUMENTS strip: a close button (x) on each shrunk instrument bar (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 128 Playlist ruler: the yellow play marker sits inside the orange loop bar; give it its own place so marker, loop band and handles never overlap (goes with 109) (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 129 Playlist ruler taller (more room to use it); the loop bar takes half its height (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 79 Loop range on the playlist: merged 46249c9: drag either edge, drag inside moves it, drag outside draws a new one; Jon to look -> archive/notes/old-items-sort-2026-12-10.md

### Mixer and effects

- 39 Mixer number on rows: done -> archive/notes/old-items-sort-2026-12-10.md
- 52 Mixer (old): replaced by 54 -> archive/notes/open-list-details.md
- 53 FL mixer: 53a done, 53b built: built; Jon to look -> archive/notes/open-list-details.md
- 54 Mixer strip the FL way: built; Jon to look -> archive/notes/open-list-details.md
- 62 More effects (chorus, phaser, crusher...): merged; Jon to look -> archive/notes/open-list-details.md
- 70 Soft clipper and limiter: merged; Jon to look -> archive/notes/open-list-details.md
- 71 Band Squash (OTT-like): merged; Jon to hear -> archive/notes/open-list-details.md
- 116 Mixer effect settings (the "Slot 1 · Distortion" panel under the slot list) should open in its own pop-out window (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 117 Distortion sounds bad: needs work (Jon, 2026-12-11; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 118 Every effect: its own pop-out window with a visual, like FL plugins (our own look); refine them all to sound and work better. Jon picked: all effects in one big round (with 116 and 117) (Jon, 2026-12-11; BUILT: every effect opens in its own window with a live picture; distortion rebuilt (8 characters, 4x oversampling); the OTHER effects were measured but their sound is not yet refined; EQ points not draggable yet, 2026-12-11, not published, Jon to look) -> HANDOFF

### Synth, sampler and drums

- 46 Sampler and kit: built; Jon to look and hear -> archive/notes/open-list-details.md
- 61 More drum sounds and kits: merged; Jon to hear -> archive/notes/open-list-details.md
- 69 Arpeggiator: merged; Jon to hear -> archive/notes/open-list-details.md
- 72 Init sound is a bare saw: merged; Jon to hear -> archive/notes/open-list-details.md
- 122 A new song's synth still starts on the Kite Pluck, not the basic saw of 72: a new song (and + Synth) must start on the bare saw init sound (Jon, 2026-12-11; FIXED 00ba4da, not published) -> HANDOFF
- 123 Snares sound bad; make better ones, and a more realistic drum kit; Jon asks about free realistic samples (Jon, 2026-12-11); Jon, 2026-12-12: "Free CC0 samples" (a realistic sampled kit under CC0); Big Rusty Drums by Karoryfer (CC0 1.0, checked on GitHub) downloaded with Jon's OK 2026-12-12: 192 hits (16-bit mono 44.1 kHz FLAC, 37 MB with the guide) in reference/samples/big-rusty-drums/ (not in git; SOURCE.txt says what and where); BUILT, merged 4756c55 ("Acoustic Kit", 12 pads, 3-6 velocity layers, 51 FLAC files 2.96 MB in data/samples/big-rusty-drums with LICENSE and CREDITS; loads only when used; synthesized snares not changed: needs Jon listening), published 0.011 -> HANDOFF
- 124 Instrument window title (the name at the top, e.g. a drum kit window): click it to rename, change colour and the like, right there (FL-style) (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 125 Every window needs a clear empty space to grab and move it; the synth window has only a tiny bit (title bar full of tabs and buttons) (Jon, 2026-12-11, picture; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 130 Synth: move the GLIDE strip (Time, Bend, When) into the VOICING panel (Jon, 2026-12-11, pictures; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF
- 131 Piano roll bug: clicking to place a note puts it further left than the ghost preview shows (Jon, 2026-12-11, pictures; BUILT 2026-12-11, not published, Jon to look) -> HANDOFF

### Songs, files and playing together

- 41 Title screen before joining a room: done -> archive/notes/old-items-sort-2026-12-10.md
- 42 Drag from the browser: done -> archive/notes/old-items-sort-2026-12-10.md
- 43 FL rebuild stage 1: done; Jon to look -> archive/notes/open-list-details.md
- 45 FL rebuild stage 2: done; Jon to look -> archive/notes/open-list-details.md
- 47 FL rebuild stage 4, own sounds: published 0.004 -> archive/notes/open-list-details.md
- 48 Export WAV / MP3: settled: WAV built -> archive/notes/open-list-details.md
- 49 Old songs open again: built; Jon to look -> archive/notes/open-list-details.md
- 50 Song converter: built; Jon to look -> archive/notes/open-list-details.md
- 51 Top bar at 40 and 130 BPM: published 0.005 -> archive/notes/open-list-details.md
- 57 Record, MIDI keyboard, metronome: built; Jon to look -> archive/notes/open-list-details.md
- 58 Automation, pan law, note values: built; Jon to look -> archive/notes/open-list-details.md
- 78 2-4 players: merged 2c6b52d (song format 12, net 12): rejoin keeps edits, host takeover, safe undo, ack, catch-up, no stacked notes, preset names shared, own solo, Play-presser steers Pattern mode; traffic about a third; only tested on one PC; Jon to look -> archive/notes/item78-*.md
- 132 Open a song while in a room: published 0.009 (553bd46, net protocol 19); anyone opens, it swaps for everyone, playback stops, undo cleared; net 91/91, song 1035/1035, files 61/61; not tried on two PCs; Jon to look -> archive/notes/open-list-details.md
- 133 Knob's purple line (the ring around a knob, e.g. Pan) is near impossible to click; Jon, 2026-12-12, picture; published 0.010 -> archive/notes/open-list-details.md
- 134 Synth closer to Serum 2: more research on how it works; envelopes and LFOs work the way Serum 2's do; button placement and look more like it (Jon, 2026-12-12, two Serum 2 pictures); published 0.010; Jon: "go", "use multiple agents", "fable as an advisor and final check"; Fable advisor writing the plan (archive/notes/item134-plan.md); the look: same arrangement as the class, our own pixels, art and names (manager's line) -> archive/notes/open-list-details.md
- 135 My sounds loses a sound's drawn velocity / note curves (found by builder B, 2026-12-12); Jon: fix it; published 0.010 -> HANDOFF
- 136 Hovering a knob's modulation ring shows its amount (e.g. +35%), not only while dragging (builder's idea, 2026-12-12); Jon: yes; published 0.010 -> HANDOFF
- 137 A list inside a switched-off synth block opens behind the block's controls (e.g. Osc 2's wavetable list while Osc 2 is off: a click on an entry does nothing); same in 0.009 (Fable final check, 2026-12-12; archive/notes/check-0.010.md); published 0.010 -> HANDOFF
- 138 Playlist pattern list: a click on a pattern's ⋯ only picks the pattern (right-click works); the row's drag handle holds the press; older (Fable second check, 2026-12-12; archive/notes/check-0.010.md); not started; BUILT 4f4e4f8, published 0.011 -> HANDOFF
- 139 Mixer effect window: a drop list (e.g. Delay Length) does not open on a click until a knob is turned, then shows cut off; older (Fable second check, 2026-12-12; archive/notes/check-0.010.md); not started; BUILT 05d3361, published 0.011 -> HANDOFF
- 140 Item 137's bug left for the Arp (Setup page, Arp off: Chord list see-through and behind the strip) and switched-off effects (their lists); older (Fable second check, 2026-12-12; archive/notes/check-0.010.md); not started; BUILT f4b49b0, published 0.011 -> HANDOFF
- 141 Piano roll Tools menu: the Strum strength box lies over "Up" (a click on Up changes the strength); older (Fable second check, 2026-12-12; archive/notes/check-0.010.md); not started; BUILT 67f8a48, published 0.011 -> HANDOFF
- 142 Small: Escape in a macro's name box also closes the folded Macros panel (new with 134); macro names show about 7 letters (Jon's taste); sequencer row-pick strip half under the resize edge; My sounds row buttons cover half the name (older) (Fable second check, 2026-12-12; archive/notes/check-0.010.md); not started; BUILT 588da92 (macro name width left for Jon), published 0.011 -> HANDOFF
- 143 Browser sound filters (All / Favourites / Bass Lead Keys Pad Pluck FX; All styles / Trap House Lo-fi Techno Drum & Bass Cinematic) need to be more compact, better looking and better organised visually (Jon, 2026-12-12, picture); not started -> HANDOFF
- 144 Rethink the browser's sound presets with the new drums (123), and remake the drum machine's presets/kits too (Jon, 2026-12-12: "re think those presets with our new drums too also remake the presets in our drum machine thing"); not started -> HANDOFF
- 145 The Acoustic Kit (123, published 0.011) sounds terrible (Jon, 2026-12-13: "this new acaustic drumset was terrible..."); Jon: "sounds awful... terrible quality very cheap samples of a crappy drumset", wants different samples, then "look for better samples for all of our drumsets of all styles" and "dont worry about swapping them out later ... no one has really used our app for real yet" (2026-12-13: replacing kit sounds may change old songs' drums; no need to keep their old drum sound); Jon asked to use his purchased / Loopmasters Jungle Breaks samples: NOT possible, the Loopmasters licence (help.loopmasters.com, Loopmasters License Agreement, A.3 and A.5) forbids redistribution and use in any product; Jon can load them himself with From my PC; acoustic shortlist (CC-BY: DRSKit, CrocellKit, Naked Drums; CC0: Virtuosity Drums), electronic search failed (local search broken); Jon, 2026-12-13: "Own kits only": every built-in kit made by our own drum machine, the recorded Acoustic Kit pulled (files to archive); Fable advisor writing archive/notes/item145-own-drums-plan.md; Jon: "make a sheet so i can see and play all the sounds before you put them in": step 1 is an audition page (every new sound, play soft/medium/hard, old vs new, demo beat per kit, keep / redo / note marks); nothing goes in the kits before Jon marks it; plan archive/notes/item145-own-drums-plan.md with Jon's answers (no acoustic-style kit; 7 modern kits; drums only for 144; dry sounds, no room); building; Jon: "use them as reference then for quality purposes" (his purchased samples): the audition page gets a "Compare with my sample" slot (loaded from his PC, played in his browser only, never uploaded, saved or analysed; Loopmasters' licence A.6 forbids using its sounds to develop AI-made content, so builders never measure his samples); Jon: "we will keep our old sounds no matter what": current kits stay unchanged, new kits are added next to them; the recorded Acoustic Kit is removed (archived at the wiring step); 2026-12-13: all 7 kits are on the audition sheet (tools/drum-audition.html), 12 pads x options A/B/C = 252 sounds, not heard yet; Jon's round 1 marks (2026-12-13): 64 Redo, about 40 of them metal (cymbals, rides, hats, bells), all sounds centred/mono, no risers, no copies between kits; round 2 done 2026-12-13 (new metal engine: modes layer + metal FM, notes archive/notes/item145-metal-research.md; every Redo rebuilt, copies between kits replaced, all centred, risers cut); Jon's round 2 marks: 40 Keep, 21 Redo (closed hats/ticks too short and quiet, some crashes and rides); round 3 done 2026-12-13 (all 20 kit Redos rebuilt at rev 3; Lo-fi Ride C read as 'take the crash wash out'; renamed D&B Ride A (stick), Cinematic Crash B (dark)); Jon's round 3 marks: 60 Keep, 3 Redo; round 4 done 2026-12-13 (Init Rim B longer; Lo-fi Ride C quieter bell plus a real crash; Cinematic Impact B a quieter tuned pipe accent); Jon's round 4 marks: 61 Keep, 2 left; round 5 done 2026-12-13 (Lo-fi Ride C: bell higher and quieter, crash louder; Cinematic Impact B: noise strike and tail added, maybe still faint); Jon's round 5 marks (2026-12-13): 63 Keep, 0 kit Redo, 206 never marked (only Test sounds Cymbal/Bell Redo, not kit sounds); audition done; Jon: unmarked counts as fine, go; WIRED 2026-12-13 by builder W (74c91b7..c70770c): 7 new kits added next to the old ones (Init Kit 2, Long Boom 2, Warehouse Four 2, Steel Night 2, Tape Haze 2, Rapid Break 2, Stone Hall), 252 layered drum types (each pad's A/B/C pickable in the Drum list), levels matched to the old kits by per-kit gain (within 0.9 dB), Acoustic Kit git mv'd to archive/item123-acoustic-kit/ (old ac-* pads fall back to their own drum, proven bit for bit), song format 21, net protocol 22; generator kept in tools/drumrecipes/; all checks pass except 2 test-sound engine checks (see 147) and the old timing Cost check; not heard in the game yet; waiting on Jon to try the kits on this PC; not published -> HANDOFF
- 146 The pad Drum list now holds 278 drum types (item 145); W's stopgap makes it scroll in 3 columns but kit captions scroll away; proposal: open on the current kit's 3 options for that pad, with a kit filter (builder W, 2026-12-13); waiting on Jon -> HANDOFF
- 147 Two engine checks on the Test sounds fail after wiring (snare variation -1.06 dB vs 1 dB; t-hat-open-b length 0.24 s vs 0.25 s) because random variation is seeded by the drum type's number and the test sounds moved to 278+; game sounds unaffected; fix: seed by type id or loosen the two test limits (builder W, 2026-12-13); not started -> HANDOFF
- 148 "no swells": Jon crossed out pad 12 Swell in a kit's pad grid (picture: Punch kick, Room clap, Clap, Rim, Closed hat, Open hat, Low/Mid/High tom, Ride, Clave, Swell); which kits (this one, all) and what goes on pad 12 instead to settle (Jon, 2026-12-13); not started -> HANDOFF
- 149 Kits with more than 12 pads, to have fewer kits by combining them (Jon, 2026-12-13: "can we make kits more than 12???? to reduce amount of kits and combine them and stuff"; "dont worry about old songs", then "well maybe they do idk", then "its just not high priority right now at all nobody uses it right now": keeping old songs' sound is low priority, do not let it slow this down); pad count comes from data (drumParams pads), most screens follow it; my suggestion: 16 pads (4x4), merge each old/new pair into one kit per style (~14 kits to ~7), helps 148; to settle: pad count, which kits merge, whether old kits may change; not started -> HANDOFF
- 150 Browser's Drum hits list should be organised in groups by kind: Kicks, Snares, Closed hats, Crashes, Open hats, and so on (Jon, 2026-12-13, picture of the flat Drum hits list); goes with 144 and 146; not started -> HANDOFF

### Added 2026-12-10, later

- 80 Clone pattern button by the pattern picker: merged cadc8a9 (A, Ctrl+Shift+C); Jon to look -> reference/shots/clone/clone-a-b.png
- 81 Preset pack, 80 to 120 sounds: MERGED on main (d07dfae, b2217e0), all checks pass, 118 presets in 6 styles (trap, house, lo-fi, techno, DnB, cinematic), merge after the look builder; 6 demos sent; Jon to hear; gaps: presets carry no effects (dry), macros not nameable; existing "Reese Tunnel" name leans on a genre term -> archive/notes/old-items-sort-2026-12-10.md
- 82 New song starts blank: decided (Jon, 2026-12-10: "No, keep blank with one synth instrument and drums like we have"); no starter song -> HANDOFF Decisions
- 83 Instrument kind shown on the sequencer name buttons: merged 0f466ef: wave / drum pad / waveform icons; Jon to look -> HANDOFF

- 84 Browser look: clearer shading per section, easier on the eyes, more organized: go, after batch 3 (Jon, 2026-12-10: "Make the browser visually easy to follow, give it some better color/shading or different shades to make it easier on the eyes and look more organized, same with the top bar on the top of the screen. Make the BPM and have a timestamp starting at 0:00"); BUILT on main (0dc0d38, 28effa7, 36748a8), all 7 checks pass, Jon to look -> HANDOFF
- 85 Top bar look: the same shading treatment: go, after batch 3; BUILT on main (0dc0d38, 28effa7, 36748a8), all 7 checks pass, Jon to look -> HANDOFF
- 86 Time readout 00:00 next to the bar position, BPM stands out (Jon, 2026-12-10: "Make it 00:00 ... just in case it's a long song"; "Make the BPM more standout"); BUILT on main (0dc0d38), all 7 checks pass, Jon to look -> HANDOFF
- 87 Tempo box editing the FL way: go A (Jon, 2026-12-10: "Adjusting the BPM makes no sense right now"; picked A: drag whole part 1 BPM, decimals fine, wheel ±1, double-click types), with the look builder; BUILT on main (0dc0d38, 28effa7, 36748a8), all 7 checks pass, Jon to look -> HANDOFF
- 88 Mixer look: master its own shade, strips alternate two greys like the sequencer: go (Jon, 2026-12-10: "Have our mixer look better, the master be its own shade or color and the other mixer tracks should be like our sequencer switching off different grey every other track"), with the look builder; BUILT on main (0dc0d38, 28effa7, 36748a8), all 7 checks pass, Jon to look -> HANDOFF
- 89 Mixer strips slimmer but readable: go (Jon, 2026-12-10, photo of the mixer: "Can we make these even slimmer skinnier? But visible"; then: "Not because I want more to fit on screen, I just want more screen space in general for everything"), with item 88; BUILT on main (0dc0d38, 28effa7, 36748a8), all 7 checks pass, Jon to look -> HANDOFF
- 91 Whole UI makes sense at a glance: busy areas grouped and connected with outlines, lines and shades (sequencer, piano roll, playlist, synth window, effects, dialogs), same language as the restyle 84-89: go, after the restyle and before phone mode (Jon, 2026-12-10: "The UI throughout needs to make sense if it's busy then design it in a way to outline and connect things with visual marks/lines/shades"); include: synth preset grid names cut short ("Upright Th..."), Browser search says "Search by name" but finds kind and style too, a gap between the kinds and styles rows; MERGED on main (e9f59bf, 7652d12; playlist half with item 95), all checks pass; Jon to look -> HANDOFF

### Standing instructions

- 20 "Work on the entire project": standing -> archive/notes/open-list-details.md
- 25 Agent workforce: standing -> archive/notes/open-list-details.md
- 40 FL-way rebuild answers: answered; stages above -> archive/notes/open-list-details.md
- 44 "Dont publish just keep working": standing -> archive/notes/open-list-details.md
- 65 "Make sure everything is quality": standing -> archive/notes/open-list-details.md
- 77 "Take the reins on usability and features": standing -> archive/notes/open-list-details.md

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

2026-11-30, rules Jon set for the whole program while trying 0.003 and 0.004 (his words quoted; they bind every builder):
- **The FL way first.** "we need to make this more like FL Studio and less Ableton" and "we need to make them seprate modes": the FL-style way of working is built first and all the way through; Ableton-like parts wait for a second mode of their own and are not blended in.
- **Nothing shifts.** "we need to have our UI not shift around and warp ... check the entire UI through out": a value that changes while the player works must never move or resize what is beside it. `tools/steady-check.html` proves it; new screens add a case there.
- **Instrument panels scale as one.** "everything should scale as one when resizing the window please": a synth or sampler panel keeps one arrangement and proportions and is drawn bigger or smaller as a whole; nothing in it stretches.
- **Keep working, then publish.** "dont publish just keep working untill theres nothing to work on or you at a stop then jsut publish it unless you think its not wise to": inside work he has approved, do not stop to ask between steps; publish when it is done and checked; still stop for money, a usage limit, and choices only he can make.
- **The queue of 2026-11-30 (items 53 to 58), said again that evening:** "keep opus agents working on this untill everything is done and checked, then publish, if fable usage gets to 95% start a new session with a opus medium agent to manage the work". So: builders run on Opus, one after the other, through the whole queue (routing on the strips, the Tracks column removed, metronome / record / MIDI keyboard, pan law and note values, automation); ONE publish at the end, when all of it is built and checked, without asking again; no publish in between unless he asks. The manager reads the weekly Fable number at every hand-back: at 95 percent it starts a new session on Opus at medium effort that takes over as manager, with this file as its briefing (the queue, what is done, what is checked, what is left). Paid extra usage stays off.

2026-11-30, after play-test 0.004: **"Yes, songs matter".** From song format 7 on, every change to how songs are stored comes with a converter, so a song saved by 0.004 or later opens in every later play-test (from the browser's song list and from a song file, loaded sounds included). No more "start fresh". A builder who changes the song format must: write the converter, add a recorded format 7 song (with a loaded sound) to the check pages and prove it opens and sounds the same, and say so in the report. Songs of 0.001 to 0.003 stay unopened unless Jon asks for a converter for them. Jon asked (item 49): they now open as converted copies. Also that day: WAV export is enough, no MP3 work (item 48); licences are no concern for sounds players load themselves (item 40).

2026-11-29 (Jon's words, said while the build rounds were running):

- **What matters most:** "for a lot of this the UI is the most important part i feel like besides the music aspect of it all". So the screens are judged as hard as the sound, and Jon's eye settles them, not a check page.
- **Layout matters:** on the Serum 2 research, "the layout is what matters a lot too though". The manager's line, not yet confirmed by Jon: follow the arrangement that the whole class of wavetable synths shares (so a Serum user's hands know where things are), keep exact proportions, artwork, control styling, fonts and colours our own.
- **Who it is for:** "FL Studio and Ableton user friendly, made for experienced music producers", "technical and useful and user friendly and visually understandable".
- **Order:** one pane at a time was agreed, then Jon said "work on the entire project" and "deploy a whole agent workforce". Speed work comes last ("optimize this at the very end but do keep it in mind").
- **Themes:** Jon makes skins for Serum and wants to make themes for Wavehouse later, so the look must come from values that can be changed.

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
