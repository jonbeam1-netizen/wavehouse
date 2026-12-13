# Check before play-test 0.010 (2026-12-12)

## TL;DR

- **Verdict: ready after small fixes. Do not publish as it stands.**
- Every check page passes (numbers below). The bugs I found are all in one blind spot: the check pages never click with a real mouse, they hand the click straight to the button. Three new things do not work when a real mouse clicks them.
- **Must fix first** (each is a line or two):
  1. The ⋯ menu of an envelope, an LFO or the curve **cannot be closed**. Escape and a click beside it do nothing, and while it is open no click anywhere in the app works. Only a reload gets out.
  2. On the synth's Effects page, **+ Add opens its list but a click on an effect adds nothing**. In 0.009 this worked.
  3. **A macro's name cannot be opened for typing.** The double-click sets the macro back to 0 instead.
- **Should go with them:** long macro names break the Macros block (4); an effect added while the Effects page is open gets no line meter until you leave the page and come back (5, the manager's own edit fcbe39e).
- **Not proven by anyone:** how it sounds, how it feels under the hand, two real PCs.

What was checked: the code on main at fcbe39e (the later commit de965a8 only touches HANDOFF.md), against 4a805d7 (play-test 0.009).

## Check pages

All run muted (`?mute=1`) in a headless Edge with a throwaway profile, one at a time.

| Page | Passed | Failed | Notes |
|---|---|---|---|
| Song check (with edit replay) | 1046 | 0 | Replay from an empty song gives the recorded hash; undo of the whole replay gives the empty song. The new `macroName` edit and its refusals pass. A format 18 song converts and keeps everything. |
| Files check | 61 | 0 | |
| Net check | 93 | 0 | Protocol 20, song format 19. A player on protocol 19 is refused ("version"). LFO settings and macro names travel and undo with 4 players (4 players inside one page, not 4 PCs). |
| Engine check | 1027 | 0 | Item 134 group 7 of 7. Old songs converted play bit for bit the same (format 18 fixture: 823d8b43). Preset fingerprints unchanged. |
| Steady check | 117 | 0 | The three new item 134 cases moved 0.00 px. |
| Resize check | 77 | 0 | |
| Play check | 532 | 0 | With window focus. Without focus: 528 passed, 4 failed (see "The checks themselves"). Item 133: 8 of 8. Item 134: 24 of 24. |
| Voice count | ran | | Real synth, unison 16 on all 3 oscillators: one voice 1.09 % of the time budget, about 55 safe voices. Same as before item 134: no slowdown. |
| "oldsongs" | | | Not a page. It is the folder of old-song fixtures; the song check and the engine check run them (both pass). |

No thrown errors on any page. The play check run logs a few browser notes that only arise because no real finger or click stands behind its presses (vibration and full screen refused by the browser): harmless.

## Problems

### Must fix before publishing

**1. The ⋯ menu of an envelope, an LFO or the curve cannot be closed (the mouse is dead until a reload)**
- What happens: click the ⋯ in the envelope block, the LFO block or beside "Curve". The menu opens. Now Escape does nothing, a click beside the menu does nothing, a click on the ⋯ again does nothing, and neither do the page tabs or the Stop button: an unseen layer behind the menu takes every click. The hint bar says "Click outside to close this menu".
- How bad: high. A player who opens one of these menus is stuck until they reload the page (in a room, that means leaving it). The LFO's menu holds "Delay and Rise in beats", so people will open it.
- Where: `uiState.js:795-796` (`closePopovers`). It closes the synth's older lists but does not know the two new item 134 fields. The cancel action (`app.js:810-813`) only calls this function.
- Fix: add the two fields there: `|| !!su.bandMenu || !!su.macroRename` in line 795, and `su.bandMenu = ''; su.macroRename = '';` in line 796. Also add `&& !su.bandMenu` to the test in `appSynth.js:928`, so Escape closes the menu before the folded band.
- How I know: real mouse and key events in the real game, all three menus. Pictures: `C:\Users\jonbe\AppData\Local\Temp\claude\s\161352364441\scratchpad\chk\shots\h17-stuck.png`, `C:\Users\jonbe\AppData\Local\Temp\claude\s\161352364441\scratchpad\chk\shots\h18-lfo-menu.png`.

**2. Effects page: a click in the + Add list adds nothing**
- What happens: + Add opens the list of 16 effects. A click on any of them closes the list and adds nothing. The same unseen click layer lies on top of the list instead of behind it.
- How bad: high, and it is a step back from 0.009: there the Effects page's + Add worked (I ran 0.009 beside it to compare). On the new page it is the only + Add, so a synth's own effects cannot be added with the mouse at all.
- Where: `view/synth/synth.css:896-898` (the list sits at layer 1 inside `.fxl-pop`), against `view/widgets/widgets.css:576` (the click layer at 40). The list is built in `view/synth/fxPage.js:43-55`.
- Fix: one line in `view/synth/synth.css`: `.fxl-pop .choice-backdrop { z-index: 0; }`. I tried this line in the open page only (no file changed): a real click then added a Reverb, and a click beside the list still closed it.
- How I know: real clicks; all 16 entries are covered. As a control, the same click in the drum machine's own + Add list added a Chorus.

**3. A macro's name cannot be opened for typing**
- What happens: a double-click on "Macro 2" should open a box to type a name. With a real mouse it sets the macro back to its default instead (0.6 became 0 in my test). There is no other way in: the macro's right-click menu has no rename line.
- Why: when the pointer is over a knob, its name hides and its value shows in the same spot (`view/widgets/widgets.css:169-170`). So the click never lands on the name, and the name is the only part that carries the rename (`view/synth/modBand.js:151-155`, read at `input/pointer.js:398-399`).
- How bad: medium. A promised part of item 134 cannot be reached, and the double-click changes the sound instead (one undo brings it back).
- Fix: in `view/synth/modBand.js:151-155` put the double-click action on the name's holder (`.knob-label`, the parent of the name and the value) instead of on the name. Tried in the open page only: a real double-click then opened the box, and typing plus Enter named the macro. Once the box is open, everything works: typing, Enter, Escape, one undo step.
- Suggestion for Jon, not a fix: a "Rename" line in the macro knob's right-click menu.

### Should go in the same round

**4. Long macro names break the Macros block**
- What happens: the box takes 24 letters, but about 8 fit. A 12-letter name pushes that macro's drag handle onto the block's edge. Two 24-letter names write over each other, run out of both sides of the block, and Macro 2's handle ends up hidden behind the envelope picture, so that macro can no longer be dragged onto a knob. Picture: `C:\Users\jonbe\AppData\Local\Temp\claude\s\161352364441\scratchpad\chk\shots\h12-macro-24x2-1920.png`.
- How bad: medium, and it breaks "nothing shifts". Nobody can see it today only because of problem 3: it shows the moment 3 is fixed.
- Where: `view/synth/synth.css:571` (`.macro-cell > .knob { width: auto; min-width: 3.3rem }`: the knob grows with its name), `view/synth/modBand.js:158` (`maxLength = 24`).
- Fix: give the macro knob a fixed width so the name is cut with "…" (the name already has the ellipsis rule), and show the full name in the hint bar. Or allow fewer letters.

**5. An effect added while the Effects page is open gets no line meter (the manager's edit, fcbe39e)**
- What happens, seen live with a pattern playing: Reverb and Delay added on the open page showed no level. After a click on Osc and back on Effects, both meters moved. An EQ added then stayed empty while the other two kept moving. After removing the Reverb the sound thread kept reporting it.
- Why: `main.js:307` rebuilds the list of watched effects only on the redraw kinds 'all', 'layout' and 'inst'. Adding, removing or moving an effect (also a friend's edit, also undo) only asks for 'fx' and 'mixer' (`app.js:1050`, `appMixer.js:651-664`).
- How bad: medium to low: it looks broken but mends itself on the next page change. Once problem 2 is fixed, every newly added effect shows it.
- Fix: `main.js:307`: add `|| k.has('fx')`. It costs nothing: the engine only sends the list when it changed (`engine/engine.js:874-879`).
- The rest of that edit is right. Effects that are there when the page opens are all metered (3 of 3). The meters move with the output muted by `?mute=1` (levels 0.2 to 0.6 while the pattern played, output 0). They keep reporting after a line is dragged to a new place.

### Small

| # | What | Where | Fix |
|---|---|---|---|
| 6 | Shift + Alt + click **on the ring** does nothing, though the hint says it switches one way / both ways. On the knob's middle it works. The ring is an SVG part and the test asks for an HTML one. | `input/pointer.js:368`; hint text `data/hints.json:403-404` | test `el instanceof Element` |
| 7 | The source tabs only react on their word. A click on the empty part of a tab does nothing: the Note tab reacts on 27 % of its width, Velocity 41 %, the Env tabs about 60 %. | `view/synth/modBand.js:102-103` and `829-830`; `view/synth/synth.css:480-495` | let the name button fill its tab |
| 8 | The LFO Rate knob in Tempo mode: its right-click menu is titled "VALUE 8" with "Start value 5" (list places, not "1/32" and "1/4"). The hint bar is right. | `view/synth/paramInfo.js` does not know the `len:` scope; fallback at `view/synth/controlMenu.js:169-170` | teach `paramInfo` that scope |
| 9 | Two sets of words for the LFO mode: the rows say Free / Retrig / Envelope, the hint bar says Free / Restart / Once. | `view/synth/modBand.js:668` against `data/synthParams.json:217` (and LFO 2 to 6) | pick one set |
| 10 | At most 16 effect meters are watched at once. With effect windows open plus full chains, some line meters stay empty. | `engine/worklet/processor.js:363` | raise the cap, or note it as a known limit |
| 11 | Tidy: `METER_FALL = 1.6` is a feel number inside view code (rule 6) and sits above an `import`; a meter at rest rewrites the same style every frame. | `view/synth/fxPage.js:20-21`, `:151` | move the number to `data/tuning.json`; skip when the level is 0 and already 0 |

### The checks themselves

- **Why the play check missed problems 1, 2 and 3:** its press helpers hand the event straight to the element (`tools/playcheck/page.js:449`, `tools/playcheck/item134.js:72` and `:223`). A layer lying on top of a button, or a name that hides under the pointer, cannot be noticed that way. Fix: before a press, ask the page what is on top at that point (`document.elementFromPoint`) and fail when it is not the element. Then add three checks: Escape closes each ⋯ menu; a click in the + Add list adds; a double-click on a macro's name opens the box.
- **The play check fails 4 checks when the browser window has no focus** (item 124: "Enter renames the instrument" and "Escape puts the old name back", synth and drums). The game is fine: a window without focus gets no focus events, so the name field never reports. With focus: 532 of 532. The builder's own saved runs show the same flip (one run with these 4 failures, the next clean). Fix: let `tools/playcheck/item124.js` send the `focusout` itself, as `item134.js` does for the macro name.
- There is no check for the one-way default of a dragged route, nor for Shift + Alt + click.

### Older, not from this publish

- **A list inside a switched-off block opens behind the block's own controls.** Example: the wavetable list of Osc 2 while Osc 2 is off: see-through, mixed with the knobs, and a real click on an entry does nothing (on Osc 1, switched on, the same click works). I ran 0.009 for this list: the same there, so 0.010 does not make it worse. The probe shows the same for the filter type lists while the filters are off and for the Output lists of switched-off strips on the Mix page (probed in 0.010 only, not clicked). Where: the dimming rules `view/synth/synth.css:300` and `:867`. Worth a number on the open list. Picture: `C:\Users\jonbe\AppData\Local\Temp\claude\s\161352364441\scratchpad\chk\shots\h23-osc2-table-list.png`.
- My sounds do not keep a synth's drawn Velocity and Note curves (`myPresets.js:116-165`).

## What looked fine in the review

- The song stays plain data; every new change is a named edit (`macroName`, the new settings through `paramSet`); undo works by gesture (an envelope point drag that changes time and sustain is one step).
- Song format 19 and net protocol 20 are bumped together. Message types stay in one file. An older player is refused on connect.
- The 18 to 19 converter only fills in values that were missing (`lfoN.beatTimes: 0` for old songs). Old My sounds get the same. All 165 synth presets are unchanged except the added `lfoN.beatTimes: 1`.
- A route's way: old routes keep their old behaviour, routes made now are one way, and the switch is on the Matrix page and in the knob's menu.
- Nothing new in `song/` or `engine/` touches the page or a clock. Timing (Bar lock, beats) comes from the sound clock. No heavy work was added to the page thread.
- No key or mouse checks outside `input/`. New numbers are in data files (item 11 above is the one exception). New functions carry JSDoc.
- The copying line: own layout, own drawn icons, own names. Page tabs are Osc / Mix / Effects / Matrix / Setup, as Jon approved.

## What I looked at by eye

All in the real game, muted, at 1920x1080 (the three main pages also at 1366x768), with real mouse and key events. Pictures compared with the builder's six in `reference/shots/item134/`: same layout on all six.

- Title screen (still says 0.009: the manager bumps it at publish).
- Osc page: the envelope dragged by its points (attack 0 to 198 ms and the time scale re-fits; decay and sustain in one drag; one undo each). The LFO block: Tempo, Tri, Dot, the Rate knob as a note length, the mode rows, the Rnd tab.
- An LFO dragged onto a knob: the targets light up, a chip follows the pointer, the route is one way at 25 %.
- The ring: lights on hover out past the knob's edge, drags the depth without turning the knob, one undo. A ringed knob's wide grab band takes no clicks from its neighbours (46 knobs probed at both sizes; it only brushes 1 px of the filter and noise pictures).
- The knob's right-click menu and its way button; the Matrix page's way button.
- Effects page: the chain lines (Mix knob, power, pick, drag to reorder, the cross, undo) all work with real clicks. Line meters move while a pattern plays.
- Matrix and Mix pages; Alt + drag of one LFO tab onto another (copies, one undo); the oscillator number boxes (drag, undo).
- Every control on show on all five pages is the top thing at its own middle (916 controls). The synth window's menus and lists were opened and their entries probed (the three ⋯ menus, the shape list, the drop-down lists, the sound list, the mixer number's menu, the effect menus, the Matrix target lists): only the + Add list (problem 2) and the lists in switched-off blocks (older) were covered. Not probed: the ▾ menu in the title bar and the Save preset box. The Setup page was opened but not studied.

## What nobody has tested

- **Sound.** Every run was muted. The numbers say old songs play the same; nobody has listened to Bar lock, Envelope mode, envelopes in beats or one-way routes.
- **Feel.** My drags were scripted mouse events in a hidden window, not a hand on a mouse.
- **Two or more real PCs.** The net check runs 4 players inside one page. A friend still on 0.009 meeting a 0.010 host over a real link was not tried (the check says they are refused).
- Typing in a real, focused window (macro names, instrument rename), a real phone or touch, a MIDI keyboard.
- A real profile with My sounds saved in 0.009, opened in 0.010 (covered by code reading and the song check only).
- Window sizes other than 1366x768 and 1920x1080 by eye (the resize check passes by numbers).

## Housekeeping

- Nothing in the project was changed except this file. No fixes were made.
- The server and the headless Edge I started are stopped; the throwaway profile and my scratch copy of 0.009 are removed. Nothing was left playing.
- No other agents were used, and not the local scout either (it was said to fail on big questions today): I read the code myself. The pictures are in `C:\Users\jonbe\AppData\Local\Temp\claude\s\161352364441\scratchpad\chk\shots` (a scratch folder: a reboot may clear it).

---

# Second pass (2026-12-12, after the fix round a919cc0..1d66652)

## TL;DR

- **Verdict: ready to publish.** Every problem from the first pass (1 to 11) and items 135, 136 and 137 is fixed, and I confirmed each one with a real mouse in the real game. I found nothing that the fix round broke.
- **Every check page passes**, with the same numbers the builder reported (table below).
- **New: the real-mouse click-around found four older bugs.** They are in 0.009 as it is published today (the fix round did not touch those files), so 0.010 is not worse than 0.009 with them. They need a decision, not a hold:
  1. Playlist, pattern list: **the ⋯ on a pattern does nothing when clicked** (it only picks the pattern). Right-click opens the menu.
  2. Mixer, an effect's own window: **a drop list (Delay Length and the like) does not open when clicked.** It shows up later, when you touch another control, and is then cut off by the window.
  3. **Item 137 is done for oscillators, filters and Mix strips, but the same thing still happens in two other places:** the Arp's Chord list on the Setup page while the Arp is Off (its normal state), and a list inside a switched-off effect on the synth's Effects page.
  4. Piano roll, Tools menu: **the Strum strength box lies over the "Up" button**, so a click on Up changes the strength instead.
- **My advice:** 3 is two lines of the same CSS the builder just wrote, so it could ride along; 1, 2 and 4 are small but touch input and layout code, so I would log them as new items rather than rush them. Either way is safe.
- **Needs you:** say whether the four ride along in 0.010 or get numbers on the open list.
- **Not proven by anyone:** how it sounds, how it feels under a hand, two real PCs.

What was checked: the code at 1d66652. The two later commits on main (f3da220, bc07242) only touch HANDOFF.md.

## Check pages

All muted (`?mute=1`), headless Edge, a fresh throwaway profile each, one at a time.

| Page | Passed | Failed |
|---|---|---|
| Song check | 1046 | 0 |
| Files check | 62 | 0 |
| Net check | 93 | 0 |
| Engine check | 1027 | 0 |
| Steady check | 117 | 0 |
| Resize check | 77 | 0 |
| Play check, window without focus | 546 | 0 |
| Play check, window with focus | 546 | 0 |
| Play check, real-hand cases only (`?only=realhand`), without focus | 15 | 0 |
| Play check, real-hand cases only, with focus | 15 | 0 |

- The voice count page was not run again this pass.
- The log notes of the play check are the same harmless browser notes as before.

## Does the stricter play check really catch things?

I put each old bug back into a scratch copy of the code (not the project) and ran the real-hand cases.

- 9 of 10 old bugs are caught: the three ⋯ menus, + Add, the macro name, long macro names, Shift + Alt on the ring, the tab edges, the LFO Rate menu, the ring depth (136), the list in an off block (137).
- The copied hover rules do **not** hide a real failure: with the macro bug back, the case fails and names what lay on top.
- **Not caught: the effect line meters (first-pass item 5).** No check page covers that fix. I checked it by hand instead (below).
- Limits that remain, so nobody over-trusts it:
  - It cannot see a press that the page "holds on to" (pointer capture). That is exactly how older bug 1 slips through every check.
  - Only the play check's own `press()` goes through the new hand (about 74 places, plus the real-hand cases and item 134). About 110 older direct clicks in the check files still hand the click straight to the button.

## The fixes, tried with a real mouse

Real mouse and key events sent into a headless Edge at 1920x1080 (and 1366x768 where said), game muted.

| First-pass item | What I did | Result |
|---|---|---|
| 1. ⋯ menus cannot be closed | Envelope, LFO and curve menu each: opened by a click; Escape closes; a click beside closes; the page tabs work afterwards; a click on the same ⋯ closes. Inside the LFO menu, Flip and Invert work and leave the menu open (its other two controls were not clicked). At 1366x768 all three menus open fully on screen and close; with the strip folded the envelope's was tried. | Fixed |
| 2. + Add adds nothing | List opens on top; clicks added Reverb, Delay, the last entry (Band Squash) and the first (Distortion); Escape and a click beside close it. | Fixed |
| 3. Macro name cannot be typed | Double-click on the label opens the box with the name selected. Enter keeps the name, Escape drops it, a click elsewhere keeps what was typed, an empty name gives "Macro 2" back. One click or a drag on the label still turns the knob, a double-click on the dial still resets it, the handle still drags a route, undo works. | Fixed |
| 4. Long names break the Macros block | A 23-letter name and 24 capital W's: cut with "…", no cell and no handle moved, hint bar says the whole name. | Fixed |
| 5. No line meter for a just-added effect | Held a piano key with the mouse: an EQ added on the open page showed a moving meter at once, a removed Reverb left the list, undo brought it back. | Fixed (by hand only: no check covers it) |
| 6. Shift + Alt + click on the ring | On the ring itself and on the knob's middle: both switch one way / both ways. | Fixed |
| 7. Tabs only react on their word | Every Env, LFO, Rnd, Velocity and Note tab clicked at its right edge, bottom edge and corner: each selects. The handle still drags. | Fixed |
| 8. LFO Rate menu in Tempo mode | Title "LFO 1 Rate 1/4", start value "1/4". Type a value takes 1/8, 1/2, 4 bars; nonsense is refused and the box stays; Copy, Paste, Start value and Ctrl + click work. | Fixed |
| 9, 10, 11 | Read in the code only (one set of LFO mode words; 64 meters; the meter number in `data/tuning.json`). | Fixed as far as reading shows |
| Item 135, My sounds keep drawn curves | Drew a Velocity curve with the mouse, saved it, pressed Init, loaded it back by double-click: the curve is back; undo and redo work. Then reloaded the game with a 0.009-style entry (no curves) and three broken ones: the old one loads with plain curves, the broken ones are left out, no errors. | Works |
| Item 136, ring shows the depth | Pointer on the ring: "+25%" in the value's place and the hint bar names the route. On the knob: the value. While turning the knob, the value stays even when the pointer crosses the ring. Dragging the ring shows the depth as it changes. | Works |
| Item 137, list in a switched-off block | Osc 2 wavetable list, Filter 1 and 2 type lists, Sub shape and output lists, all while off: solid, on top, every entry takes a click. All 11 lists on the Mix page too. | Works there (see older bug 3 for where it does not) |

## Older bugs found in the click-around (not from this round)

All four are in files unchanged since play-test 0.009.

**1. Playlist pattern list: the ⋯ button on a pattern does nothing**
- What happens: a click on ⋯ only picks the pattern. No menu. Right-click on the pattern opens the menu fine.
- Why: the whole row is a drag handle, and a press anywhere inside a handle is held by the row, so the click goes to the row.
- Where: `view/patternList.js:201` (row is the handle) and `:204` (the button); `input/pointer.js:333-339`.
- How bad: medium. A friend who does not know right-click cannot rename, colour, copy or delete a pattern from there.
- Fix idea: in `input/pointer.js`, do not start a row drag when the press is on a button inside the handle.

**2. Mixer effect window: a drop list does not open on a click**
- What happens: click the Length list of a Delay in its own window: nothing shows. The list is "open" inside the app, so it pops up as soon as you turn any knob in that window, and then only 3 of its 11 entries fit: the rest is cut off by the window, which gets a scroll bar. The small arrows beside the list should still step (read in the code, not clicked).
- Why: opening a list redraws the instrument window and the synth's effects, but not the mixer (`app.js:875-882`; a mixer effect's controls are named `slot:…`). The cut-off is `view/mixer.css:833` (`.fxw { overflow-y: auto }`).
- How bad: medium. Every mixer effect with a long list (Delay length, Filter type, Distortion character) has it.
- Fix idea: one line for the first half, `else if (scope.startsWith('slot:')) redraw('mixer');`. The cut-off needs a look.

**3. Item 137's bug is still there for the Arp and for switched-off effects**
- Setup page, Arp Off (the default): the Chord list is see-through, the text beside it shows through, and its lower entries (9 to 11, 20 and 21) lie under the envelope and LFO strip. A real click on "Major 7th" landed on the strip and picked nothing. The Time list is see-through but usable.
- Effects page, a switched-off Delay: its Length list is see-through and the knobs and names of the effects below lie on top of some entries.
- Where: `view/synth/synth.css:1052` and `view/mixer.css:779` (also `:570` and `:846`, the mixer's versions, which I did not click).
- How bad: small to medium. The Arp case is the one people will meet, because the Arp starts off.
- Fix idea: the same line the builder wrote for item 137, for example `.arp-sec.is-off .arp-row:has(.choice.is-open) { opacity: 1; }` and `.fx.is-off .fx-body:has(.choice.is-open) { opacity: 1; }`.

**4. Piano roll, Tools menu: Strum strength lies over "Up"**
- What happens: a real click on the middle of "Up" changed the strength from Light to 1/64 and strummed nothing. Only the right half of "Up" works.
- Where: `view/rollMenu.js:111` and `view/pianoroll.css:178-179`. The box is squeezed to 70 px but its name stays 90 px wide.
- How bad: small. Fix idea: `.roll-menu-line .choice { flex: none; }`.

**Small things, for the list if you want them**

| What | Where | Note |
|---|---|---|
| With the strip folded (Effects page, small windows), Escape in a macro's name box also closes the Macros panel. In the ⋯ menus the first Escape closes only the menu. | `appSynth.js:928` | New with the macro name. The guard added this round comes too late: the box has already closed itself when Escape arrives. |
| A macro's name shows about 7 letters ("Filter s…"). | `view/synth/synth.css:585` | Works as built. Taste: your call. |
| Sequencer: the thin strip at the left of a row that picks the track is 7 px wide, and the window's resize edge covers 4 of them. | sequencer row, `.seq-select` | Older. |
| Browser, My sounds: a row's four small buttons cover the right half of the name, and a click in the middle of the row hits "load" instead of "hear". | My sounds row | Older. |
| A My sounds entry whose curves are damaged is left out without a word, and is gone for good at the next save. | `myPresets.js:119-178` | Only a hand-edited or damaged file gets there. Fine by me. |

## The review questions

| Asked | Answer |
|---|---|
| Could `closePopovers` now drop something it should keep? | No. It now also closes the ⋯ menus and the macro name box. All six callers should close them. A name being typed is kept on a click elsewhere (tried). |
| The backdrop z-index: other popovers? | The rule only names the Effects page's + Add list (`.fxl-pop`). About 120 lists and menus opened by real clicks at two sizes: none covered, none stuck (apart from the older bugs above, which are not popovers of this kind). |
| Macro label double-click: single click and drag still fine? | Yes, both tried. Changed on purpose: a double-click on a macro's label now types a name; the reset is on the dial. |
| `main.js` watch list on 'fx' and 'mixer': cost per redraw? | A short list of effect ids is built; nothing is sent to the engine when it is unchanged (`engine/engine.js:874-879`). Not measurable. |
| Ring hover depth text | Works (item 136 row above). The text is only rewritten when the depth changes. |
| `myPresets` curves: old sounds, broken data | Both tried after a real reload (item 135 row above). |
| `synth.css` list-on-top across other blocks | Fine in every synth block and Mix strip. The off part lights up to full brightness while its list is open; it looks right. Not extended to the Arp and effects (older bug 3). |
| Does the hover copying hide real failures? | No, see the section on the stricter play check. |

## Pictures looked at

- Synth Osc page and Effects page at 1366x768: everything fits, nothing cut off or covered, text small but readable. Every control on show is the top thing at its own middle (273 and 155 controls).
- At 1920x1080: the same for all five pages (919 controls), plus the ⋯ menu, the + Add list, the long macro names, the ring showing "+25%", the Osc 2 list while off, the preset list, the mixer with a slot list and an effect window, the workspace after clicks.

## Also clicked with the real mouse

- Matrix page: a route's on/off and one way / both ways switches, remove, undo.
- Mixer: a slot's list opens on top and a click on Delay put it in the Master's first slot; its window opens; its power button works.
- Playlist, sequencer, piano roll: their lists and menus open and close; a click placed a block and a note; Play and Stop.
- Save preset box, the mixer track menu, the title bar's menu, the preset list: open, Escape closes, a click beside closes.

## What nobody has tested

- **Sound.** Every run was muted.
- **Feel.** These were scripted mouse events in a hidden window, not a hand.
- **Two or more real PCs.**
- The drum machine and sampler windows, the Browser's import and export, the phone layout, a MIDI keyboard: not opened this pass.
- The mixer effect window beyond its list, its power button and one knob. The mixer strips' own ▾ menus (clicked, but I got no readable result).
- Typing in a truly focused window: here the focus was the browser's stand-in.
- The title screen still says 0.009: the version is the manager's to bump at publish.

## Housekeeping

- Nothing in the project was changed except this file. No fixes were made.
- The server and the headless Edge I started are stopped, the throwaway profiles are removed, nothing was left playing.
- The test song, the saved test sounds and the added test tracks lived only in the throwaway profile.
- No other agents were used. The local scout was used for locating code at the start of this pass.
- Pictures and logs are in `C:\Users\jonbe\AppData\Local\Temp\claude\s\161352364441\scratchpad\chk2\shots` and `C:\Users\jonbe\AppData\Local\Temp\claude\s\161352364441\scratchpad\chk2\out` (a scratch folder: a reboot may clear it).
