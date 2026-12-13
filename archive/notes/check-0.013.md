# Final check before play-test 0.013 (2026-12-13)

Checked: everything since 0.012 (`git diff 2e0523f..HEAD`, 99 commits, 178 files), at commit `65df0d7`.
Read only: nothing in the game was changed by this check.

## TL;DR

- **Publish: yes.** I found nothing that must be fixed first. No crash, no wrong edit, old songs open, a friend on 0.012 is refused cleanly.
- **All check pages pass except one known timing check** in the engine check (a test crash measured 8.07 times an old cymbal against a limit of 8; it depends on how busy the PC is, HANDOFF already calls it "the old timing Cost check").
- **Three things worth fixing soon (not blockers):** drum knob names go stale after a kit or drum change; on about half of the new drums one or more of Tone / Snap / Color does nothing and is not dimmed; the Drum box cuts long names ("Crash A (...").
- **"Input: Failed to fetch" is not a phone bug.** It comes from the check page itself (it throws away the PC game's frame while the game is still fetching its key map a second time). Details and a one-line fix below.
- **Not proven:** nobody listened. How the 254 new drums sound, how the 7 kits are balanced and how the picker feels are for Jon's ear. Nothing was tried on two real PCs or on a real phone.
- **Needs the manager at publish:** `version.js` still says 0.012 (date already 2026-12-13); HANDOFF status block still says 0.012.

## Check numbers

All in headless Edge, muted (`?mute=1`), one fresh profile per page, served by `python tools/serve.py 8821`, one after another.

| Check | Result | Notes |
|---|---|---|
| Song check (with the edit replay) | 1066 passed, 0 failed | 3 s |
| Files check | 62 passed, 0 failed | |
| Net check | 97 passed, 0 failed | 156 s. Includes: protocol 23 / format 22, a player on protocol 22 is refused |
| Engine check | 1329 passed, **1 failed** | 238 s. The one failure is the timed "Cost" check: `t-crash-b` 8.07 against 8 (tools/enginecheck/drumlayercheck.js:262-297). Known, timing dependent |
| Play check | 623 passed, 0 failed | 226 s, no console errors |
| Play check, phone only | 38 passed, 0 failed | logs "Input: Failed to fetch" every run (see below) |
| Play check, touch only | 29 passed, 0 failed | |
| Steady check | 117 passed, 0 failed | |
| Resize check | 77 passed, 0 failed | |
| Drum audition check | passed (65 lines, 0 FAIL) | tools/drumaudition/check.html |
| Voice count | see below | same as 0.010 for the synth |

Voice count page:

| What | One voice / unit | Safe number |
|---|---|---|
| Real synth, unison 16 on 3 oscillators | 1.07 % | 55 voices (0.010: 1.09 %, 55) |
| Unison 8 | 0.69 % | 87 |
| Unison 1 | 0.17 % | 348 |
| Reverb / delay / distortion / compressor | 0.74 / 0.13 / 1.68 / 0.23 % | |
| Busy drum track, old kit | 0.87 % | |
| Busy drum track, new layered drums | 1.95 % (2.2 times the old) | |

My own timing of the real game drums (the voice count page only measures its test recipes). One page thread, 6 hits at once, all 280 drum types, no NaN, none silent:

| What | Result |
|---|---|
| Dearest ringing new drums (crashes, rides) | about 5 ms of work per second of sound per hit, about 0.5 % of one core while it rings |
| Dearest old drum (ride) | about 0.9 ms per second |
| Average of the new drums that ring 0.3 s or longer | 1.7 ms per second (old: 0.66) |
| Dearest whole hits | Trap Crash B 30 ms in total, Steel Night Crash D 19 ms, All-round Crash B 19 ms (old ride: 2.4 ms) |
| Building one drum track (it prepares all 254 recipes) | 2.8 ms warm, 5.7 ms the first time |

Plain meaning: the new drums cost 2 to 6 times the old ones, which is still small. A drum track caps at 24 hits at once, so even a wall of crashes stays near 12 % of the sound thread. Rule 5 holds (all of it runs on the sound thread or in the sound worker).

## MUST FIX before publish

Nothing found.

## SHOULD FIX (soon, not blockers)

1. **Drum knob names go stale.** view/drumPanel.js:365-371 with view/widgets/knob.js:216-222.
   - What goes wrong: the old 26 drums rename the Tone / Snap / Color knobs ("Drop", "Click", "Drop time" on a kick). The 254 new drums have no such names, and the panel then sends "no name", which the knob reads as "keep what you show". So after an old drum, the knobs keep the old drum's names and hint text.
   - Seen live: new song (All-round kick shows Tone / Snap / Color), load Punch Box (Drop / Click / Drop time), load All-round again: the kick still says Drop / Click / Drop time. Same after picking a new drum on a pad that had an old one (Cowbell's "Bright / Click / Length" stay on All-round Bell A).
   - Fix: for the three labelled knobs, when the drum has no names of its own, send the knob's own name and hint (`c.def.name`, `c.def.hint || ''`) instead of `undefined`.

2. **Knobs that do nothing are not dimmed.** data/drumRecipes/*.json ("knobs" lists), engine/dsp/drumLayers.js:266-282 and 594-599.
   - What goes wrong: a new drum only reacts to the knobs its recipe names. Of the 254: 51 ignore Tone, 119 ignore Snap, 103 ignore Color, 8 ignore all three (for example All-round Closed hat B, Bell A, the zap toms). The knob turns, the value changes and travels to friends, and nothing is heard. A sound designer will read that as broken.
   - Fix (small): let the data loader note which of the three knobs each recipe uses, and dim the others the way old drums already dim an unused knob (view/drumPanel.js:371). Or give those recipes a knob entry. Jon's call which.

3. **The Drum box cuts long names.** view/drumPanel.js:187 (`width: '6.4rem'`).
   - What goes wrong: the box shows "Crash A (...", "Kick A (...", "Rim A (si...". With A / B / C variants named in brackets, the part that tells them apart is the part that is cut. The "Its drum: Crash A (br..." box beside Plays is cut the same way.
   - Fix: a wider box (there is free room in the pad's head line at both sizes I looked at), or show the short name there.

4. **The key map is fetched twice at every start; when the second fetch fails, keys and drags stay off with no word to the player.** input/input.js:477-483, main.js:115 and main.js:538.
   - main.js already loads data/keymap.json (for the help screen) and then starts the input layer without it, so the input layer fetches it again. If that second fetch fails (a hiccup, a page torn down), the game runs with clicks only and says so only in the console ("Input: ..." at input/input.js:483).
   - Fix: pass `keymap: keymapFile` in the options at main.js:538 (`startInput` already takes it, input/input.js:310). One less request, and this error cannot happen any more.

## LATER (small, or older than 0.013)

5. **Hint bar title reads "Kick Previous Drum".** view/hintBar.js:278 and 332. The bar takes the first label it finds inside the control, which is the "previous" arrow's. Older than 0.013 (every choice box on a drum track), more visible now on the Drum box. Fix: ignore `.choice-step` labels, or only rename knobs.
6. **Drum & bass crashes show a bell icon in the picker.** data/drumRecipes/rapid-break.json:36-38 (`"for": "bell"` on the three crashes; the kit puts them on the Bell pad). Fix: icon from the kind, not from `for`.
7. **Picker left "open" when its drum track is removed** (a friend deletes the track while my picker is open). uiState.js:848-850, app.js:117. The list hides, but the game still thinks a pop-up is open: Space did not start playback until Escape. Tried live with a direct track-remove edit. Fix: clear `ui.drumPick` when its track is gone (same care for the older sound menu).
8. **The track keeps the name "All-round" after another kit is loaded** (app.js:397-408), so the window title, the mixer and the effects note ("All-round's own effects") say All-round over Punch Box. Older behaviour, more visible now that kits are named by style.
9. **Songs that used the Acoustic Kit** (0.011 / 0.012): they open, the drum notes land on the right pads, but the track still shows "Acoustic Kit" as its sound name while playing the pads' own drums, and a sampler track that was on one of its sounds becomes silent. The opening note does not mention it. song/convert.js:804-821. Jon said old songs' drums need not match, so this is only about saying it.
10. **My sounds saved on an Acoustic Kit sound** would be dropped without a word when read (myPresets.js cleanPreset). Not tried (needs a 0.012 browser profile).
11. **Every drum track prepares all 254 recipes when it is made**, also on the sound thread when a drum track is added while the song plays (engine/dsp/drums.js:414, engine/worklet/processor.js:1204). 2.8 ms measured on the page: about one sound block, so at worst one tiny click when adding a drum track mid-play. Fix: prepare once per engine, or per type when first used.
12. **Memory is taken on the sound thread at a layer's first bell / cymbal hit** (engine/dsp/drumLayers.js:777-780, nine small arrays). Once per voice layer, not per hit. Could be made when the voice is made. Also: the mode resonators have no guard against very tiny numbers; fine in Edge and Chrome, not measured in Firefox.
13. **No check measures the cost of the real game drums** (only the test recipes), and the one that exists fails now and then by a hair. tools/enginecheck/drumlayercheck.js:262-297. Suggest: a looser limit with the real worst sounds in it, or report instead of fail.
14. **The wheel over the Drum box changes the drum**, one undo step per notch. Easy to do by accident when scrolling the window. A thought, not a bug.
15. **Counts differ between the picker and the Browser** (picker: Kicks 30, Closed hats 25, Percussion 41; Browser Drum hits: 32, 24, 40). They count different things (drums a pad can play against built-in sounds). Maybe confusing.
16. **At 1000 x 650, opening Older kits pushes Effects below the fold** in the drum window (it scrolls). Works, just long.
17. **With the default order, Drum kits sits far down the Browser** unless Synth sounds is folded. Jon chose the order; the drag fixes it per player.
18. A suggestion only: the pads do not show which PC key hits them (Z and Q rows both start on pad 1), while the piano strip under the drum window still shows key letters on piano keys.

## "Input: Failed to fetch": what it is

- The words come from input/input.js:483, the input layer's own fetch of data/keymap.json (input/input.js:479).
- The game fetches that file twice at start (main.js:115 for the help screen, then the input layer again because main.js:538 does not pass it on).
- The phone-only play check starts a normal PC game first, checks that it is not in phone mode, and removes its frame at once (tools/playcheck/page.js:224-227). The second key map fetch is still under way, the browser cancels it, and the game logs "Input: Failed to fetch".
- Proven: a frame removed right after start logs it every time; a frame left alone never does (and then shows 2 finished fetches of keymap.json). The phone-only check logs it on every run here; the full play check, which keeps the frame, does not.
- So: not a phone mode bug and not a server problem. It does show the duplicate fetch (Should fix 4).

## What I looked at in the real game

Real mouse and keys through headless Edge, muted, console empty in every run.

- Title screen at both sizes: fine. Shows "Play-test 0.012 · 2026-12-13" (to be bumped).
- New song: Init synth + All-round drums, 16 pad names, song format 22.
- Drum picker at 1600 x 900 and 1000 x 650: opens under the Drum box, search focused, 12 kinds; picking sets the pad's drum in one undo step; arrows, wheel, search ("808" finds 6 Trap kicks), Up / Down, Escape and click outside all work.
- Kits: 7 style kits on top, Older kits (19) folds and opens, in the drum window and in the Browser with one shared switch. Loading Punch Box and Trap by click works; undo brings All-round back.
- Browser: order My sounds, Built-in sounds, Synth sounds, Sampler presets, Drum kits, This song's sounds; Drum hits by kind with style captions; a click previews; search finds drum hits; a section dragged by its caption lands where the line shows, is saved in the settings entry, and "Order" resets it; the filter chips filter and stay readable at 1000 x 650.
- Old songs opened through Song File, Open: the format 20 fixture (Acoustic Kit) and the format 21 fixture both open as format 22 with the "made with play-test 0.012" note; drum notes and row lengths moved to the right pads (36, 38, 42 became 36, 40, 45).
- PC keys on a drum track: Z and Q hit pad 1, P wraps round to pad 1.

Pictures (reference/shots/, not published): check013-title-1600, title-1000, newsong-1600, newsong-1000, drumwin-1600, drumwin-1000, drumpicker-1600, drumpicker-search-1600, drumpicker-1000, kits-older-1600, kits-older-1000, punchbox-1600, trap-1600, browser-top-1600, browser-top-1000, browser-drumhits-1600, browser-drag-1600, browser-kits-1600, browser-chips-filtered-1600, browser-chips-1000, oldsong20-1600. Saved but not looked at: browser-search-1600, browser-reordered-1600, browser-chips-1600, stale-knob-names-1600 (their states were checked by reading the page, not by eye).

Nothing cut off or overlapping beyond the cut Drum box names (Should fix 3).

## Rules and publish readiness

| Point | Result |
|---|---|
| No internet at run time (rule 2) | clean: no CDN or http links in game code, data or the new tool pages |
| No build step (rule 1) | clean |
| Scratchpad or absolute paths in game code or data | none |
| Debug only on window.GAME.debug | clean in the diff |
| Input only through the input layer (rule 8) | clean: no new key, mouse or listener code outside input/ |
| Edits are named edits that travel | drum pick = `paramSet`, kit load = `patchLoad`, both covered by the net check |
| Mixed versions | protocol 23; a 0.012 player (protocol 21) and the builds in between (22) are refused with the version message |
| Old songs | formats 1 to 21 convert (song check and engine check fixtures pass; 20 and 21 also opened by hand) |
| Settings | the Browser order and the open kinds are saved in the one settings entry, cleaned on read (save.js) |
| `.nojekyll` | present |
| Files referenced but not committed | none found; git status clean |
| Size | new drum data about 0.67 MB in all; no large new file; reference/ is not published |
| Acoustic Kit samples | still in the public tree under archive/item123-acoustic-kit/ (about 3.1 MB). Their LICENSE.txt is CC0 1.0 (Big Rusty Drums by Karoryfer Samples), so keeping and publishing them is allowed; credit is kept in CREDITS.txt |
| New drum sounds | all made by our own recipes (numbers in JSON); no recordings, nothing from a bought pack |
| Version | version.js: PLAYTEST '0.012', date '2026-12-13'. Bump to 0.013 at publish; HANDOFF status block too |

## What nobody has tested

- The sound: all 254 new drums, the balance inside the 7 kits (measured peaks differ a lot, by design as far as I can tell: the quietest Trap hats peak roughly 20 dB under the kicks before the kit's own pad levels), the variation from hit to hit. Jon's ear, in the game and on tools/drum-audition.html.
- How the picker and the new Browser feel by hand.
- Two or more real PCs in a room on 0.013; a real phone.
- A real 0.012 browser profile (saved songs and My sounds from the published 0.012). Only the fixtures were opened.
- Firefox and Safari.

## Housekeeping

- The helper tools (grunt scout): 2 of 3 questions failed with a server error, so I read those parts myself.
- Everything I started is stopped: the test server on port 8821 and every Edge I launched (checked by profile folder). Port 8797 was not touched.
- No project file was changed except this report.
