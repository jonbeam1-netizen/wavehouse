# Item 134: synth closer to Serum 2 (plan)

Written 2026-12-12 by the advisor (Fable, read only). Code read at main 4c2f18f. Nothing is built yet.

## TL;DR

- **What this is:** a build plan to make our envelopes, LFOs and the synth window's control placement work the way a Serum 2 user's hands expect, in two parts that two builders can do at the same time.
- **Good news:** we already have most of the parts (4 envelopes with hold and bends, 6 drawable LFOs with rise, delay, smooth and phase, 8 macros, drag a source onto a knob, the ring on the knob, drawn velocity and note curves, five pages, effects list plus rack). The gap is mostly **how you work them**, not what exists.
- **Biggest gaps:** (1) the envelope picture cannot be grabbed to set times and it has no time scale or number readouts; (2) the LFO's rate, tempo, triplet and dotted controls are laid out and work differently; (3) an LFO dragged onto a knob swings both ways here, one way in Serum.
- **Cost:** one song format bump (18 to 19) and one net protocol bump (19 to 20: every friend reloads). Old songs keep their sound: a converter and a recorded format 18 song prove it.
- **Not proven:** nobody read the full Serum 2 user guide this round (354-page PDF, too big for the reading tool; I did not download it). Facts come from Xfer's own "What's New" sheet, your seven screenshots in `reference/serum2/`, item 28's earlier read of the manual, and three tutorial sites. Unsure points are marked.
- **Needs you:** five short questions at the end. The plan uses my pick for each, so the builders can start; change any of them and the plan shifts a little.

## The line we hold (copying)

Allowed: what a control does, and where blocks sit in the way the whole class of wavetable synths shares.
Not allowed: Serum's pixels, proportions, artwork, logos, fonts, colours, the names of its own features, its wavetables, presets or LFO shapes.

Rules for both builders:

- Do not open `reference/serum2/` side by side to measure or trace. Use the lists in this file instead.
- Our own colours (yellow value, purple modulation), our knob, our icons, our fonts, our sizes stay.
- Things that are ours on purpose and stay visible: the hint bar, the random sources as their own tabs, the live bar on every source handle, A / B and Random, the envelope Loop.

**Would cross the line (flagged, with our own version):**

| Would cross | Our version |
|---|---|
| The five page names in Serum's exact words and order (OSC, MIX, FX, MATRIX, GLOBAL) | Question 2: keep ours, or a middle set of plain words |
| Serum's LFO mode list drawn the same (its three rows with its icons) | Same three choices as three always-visible rows, our own icons, our own row look |
| Its tool icons, anchor icon, note icons for triplet and dotted | Our own drawn icons; plain words in the hint bar |
| Its LFO shape list (names, folders, shapes) | Our own 18 shapes in `data/lfoShapes.json`, plus "My shapes" |
| Its effect name artwork and effect names that are its own (Hyper, Dimension, Bode...) | Not part of this item; our effects keep our names and plain titles |
| Blue-on-grey colour scheme, grey block headers, same proportions | Not done. If you want the look closer than "same places", that is question 1, answer C, and I advise against it |
| LFO type names "Chaos: Lorenz / Rossler", "Path" as a feature name | Ours are already called Orbit and Drift; no Path in this round |

Grey zone, my reading is that it is fine: plain words every synth uses (Attack, Hold, Decay, Sustain, Release, Rate, Rise, Delay, Smooth, Phase, Free, Retrig, Envelope, Mono, Legato, Matrix), and the order Attack to Release.

## What Serum 2 does (research)

Sources: **[X]** Xfer's "What's New in Serum 2" sheet (official). **[S]** your own screenshots. **[28]** item 28's read of the official manual. **[T]** tutorials (monosounds.studio, outerverse.fm, edmprod.com). **[?]** my reading, not confirmed.

Envelopes
- Four envelopes [X]. Envelope 1 is always the volume [28][T].
- Stages: attack, hold, decay, sustain, release, one knob each, in a row under the picture [S].
- A row of numbers between picture and knobs, always on show: three times, the sustain level in dB, the release time [S].
- The picture has a real time scale (1 s, 2 s, 3 s marked), a zoom control and a lock that keeps the zoom [S]. Points sit where stages meet and are dragged to set times and level; a dot on each slope bends it [S][?: gestures known from Serum 1].
- A BPM / ms switch: stage times in beats that follow the tempo [X][T].
- "Invert legato": an envelope can be told to start again on every note even in legato [X].
- Envelopes do not loop [28]. A retriggered envelope starts from where it is, not from zero [T, forum quote of the developer].

LFOs
- Up to 10; LFO 7 to 10 show once LFO 6 is used [X].
- A type per LFO: normal (drawn), two chaos kinds, sample-and-hold, and a 2D path [T][S].
- Three modes on show as three rows: free, retrigger, envelope (plays once) [S][T]. In envelope mode a loop-back point can make the tail repeat while the key is held [T].
- "Mono": one LFO for all notes instead of one per note [S][T].
- Under the picture: the shape's name with previous / next arrows, a direction (forward...), a grid count across and a separate one up [S][X].
- Drawing tools in a small column beside the picture: point, flat, ramp up, ramp down, and a button for a bigger editor [S][X].
- Bottom row: a bar-lock button (anchor) [S][?: locks a tempo LFO to the song's bars], a BPM / Hz switch, ONE rate knob that shows Hz or a note length, triplet and dotted buttons, then Rise, Delay, Smooth, Phase [S].
- Rise and Delay are in note lengths when BPM is on [T]. Rate goes up to 1000 Hz [X]. LFOs can follow swing [X]. Phase can be modulated [X].
- Drawing: double-click adds or removes a point, Shift + drag draws steps on the grid, Alt snaps [T].
- An LFO has no both-ways switch: which way a knob moves is set per route [28][T].

Assigning modulation
- Drag the handle on a source's tab onto a knob [T][S]. A ring on the knob shows how far; drag it to change the depth [T].
- A fresh route moves the knob one way from where it stands; both ways is a per-route choice [28][?].
- 8 macros in two columns at the left of the band, each can also be a target [X][S]. Macros can be named [28].
- Velocity and Note are two tabs at the right end of the source tabs, each with a curve you draw; voicing sits under them [S].
- Matrix page: a table with source, curve, depth, target, second source, on / off, reorder [X].

Whole window
- Top: page tabs beside the preset bar, main volume at the right [S].
- Sound page, one row: sub, three oscillators, noise, the two filters as two tabs in one column [S].
- In an oscillator: tuning as small number boxes over the picture, phase and random as number boxes under it, one row of knobs (position, unison count as a number box, detune, blend), a warp row, pan and level in a column at the block's edge [S].
- The modulation band stays under every page; on the effects page it shrinks to its tab strip [S].
- Foot: pitch and mod wheels at the left, the keyboard, glide at the right [S].
- Effects page: at the left an add button and the chain as a list (name, on / off, remove); at the right one row per effect with its mix knob at the right end, a level meter, drag to reorder [S][X].

## What differs today, most important first

Our side read from: `data/synthParams.json`, `engine/dsp/synthVoice.js`, `engine/dsp/synthTrack.js`, `view/synth/modBand.js`, `view/widgets/envelope.js`, `view/widgets/lfoEditor.js`, `input/surfaces/envShape.js`, `input/surfaces/lfoShape.js`, `view/synth/soundPage.js`, `view/synth/fxPage.js`, and the pictures in `reference/shots/final/`.

| # | Serum 2 | Ours today | Kind |
|---|---|---|---|
| 1 | Envelope picture is the control: drag points for times and sustain, real time scale, zoom | Picture can only be bent; stage widths are squeezed (square root), no time marks, no zoom | screen |
| 2 | Envelope numbers always on show under the picture; sustain in dB | Numbers only while hovering a knob; sustain in percent; three extra "bend" knobs and Loop take the room | screen |
| 3 | LFO rate: BPM / Hz switch, one rate knob, triplet and dotted buttons | Rate knob plus a separate Length list (only 5 dotted / triplet lengths), Tempo switch off to the side | both |
| 4 | LFO modes as three rows on show; Mono tick | One arrow chooser "Restart", plus Bipolar, Tempo, Shared pills in a side column | screen |
| 5 | Dragging an LFO onto a knob moves it one way; both ways is per route | LFO has its own Bipolar switch (default on), so a fresh route swings both ways | screen + one default |
| 6 | Envelope times in beats (BPM switch) | Milliseconds only | both |
| 7 | Shape name with arrows, direction, grid across and up, tools in a column by the picture | "Shapes" button with a pop-up grid, no name, no arrows, no direction, grid across only, tools in a strip on top | both |
| 8 | Envelope-mode LFO can loop its tail; bar lock for tempo LFOs; Rise and Delay in note lengths | Once mode stops at the end; a free LFO is not tied to the bar; Rise and Delay always ms | both |
| 9 | Velocity and Note are tabs at the end of the source tabs, curve on show, voicing under them | A "Note" list of six handles; the curves open in the LFO's place | screen |
| 10 | Oscillator: number boxes for tuning, one knob row, pan / level at the edge; filters as two tabs | Ten knobs in two rows per oscillator, warp as sliders, both filters side by side | screen |
| 11 | Envelope 1 is always volume; envelopes never loop | Volume envelope can be picked (one preset uses Env 2); Loop switch on every envelope | ours; move to quieter spots |
| 12 | Each effect row ends in its mix knob and a meter; add button on the list side | Mix knob sits among the other knobs; "+ Add" at the top right | screen |
| 13 | Macros can be named | "Macro 1" to "Macro 8" only | both |
| 14 | Up to 10 LFOs, a type per LFO | 6 LFOs, and 2 random sources as their own tabs | left out, question 4 |
| 15 | Per-envelope "start again in legato" | Legato never restarts any envelope | both, small |
| 16 | Wheels left of the keyboard | Pitch bend and Mod wheel are handles in the Note list | screen, small |

Already the same, leave alone: retrigger from the current level, per-stage bends, hold stage, drag-to-assign, ring drag and Alt + drag for depth, right-click menu on controls, typed values, route on / off, second source, drawn velocity and note curves, the band staying under every page and folding on the effects page.

Left out on purpose this round (say if you want one): LFO rate up to 1000 Hz (our LFOs are worked out once per block, so this is an engine rebuild), the 2D path LFO, LFOs following swing, modulating phase, effect buses inside the synth.

## Build plan

Two builders at the same time. Suggested: **A = Opus, medium effort** (code) in its own work copy on port 8799; **B = Opus, high effort** (judged by eye) on main. A merges first, then B picks up A's new settings. Each costs about 1 to 2 points of weekly usage, going by earlier rounds.

**Before B starts:** item 133 is being built right now and has uncommitted edits in `view/widgets/knob.js`, `view/widgets/widgets.css`, `view/style.css`, `data/themes/default.json` and `tools/playcheck/page.js`. B waits until 133 is committed.

### Who owns which files

| Builder A: song and sound | Builder B: screens and hands |
|---|---|
| `song/*` (song.js, defs.js, edits.js, validate.js, convert.js) | `view/synth/*` (modBand.js, soundPage.js, fxPage.js, setupPage.js, modArea.js, binder.js, lfoPlayhead.js, synth.css) |
| `engine/*` (dsp/synthVoice.js, dsp/synthTrack.js, engine.js, worklet) | `view/widgets/envelope.js`, `lfoEditor.js`, `numberBox.js`, `knob.js`, `widgets.css` |
| `data/synthParams.json`, `data/tuning.json`, `data/presets.json`, `data/presetPacks/*` | `view/instrumentPanel.js`, `view/fxRack.js` |
| `net/protocol.js` | `input/*` (surfaces/envShape.js, surfaces/lfoShape.js, shapeTools.js, actions.js, paramMath.js, paramText.js) |
| `tools/songcheck`, `tools/enginecheck`, `tools/oldsongs`, `tools/netcheck`, `tools/filescheck` | `app.js`, `appSynth.js`, `uiState.js` |
| `ARCHITECTURE.md` (B adds its lines after A is merged) | `data/hints.json`, `data/lfoShapes.json`, `data/themes/default.json`, `tools/steadycheck`, `tools/playcheck`, `tools/shots*` |

Nobody touches `HANDOFF.md`, `STATUS.md`, `version.js` (the manager does).

### The meeting point: new settings (A adds them, B shows them)

A adds these to `data/synthParams.json`. B builds each control so that it simply does not show while the setting does not exist yet (the binder already works that way: `byId[...]` then `null`). N = 1 to 6, E = 1 to 4.

| Setting | Kind | New sounds | Old songs get | Meaning |
|---|---|---|---|---|
| `lfoN.beats` | list, grows **at the end only** | 1/4 | unchanged number | add 1/64 and the missing dotted and triplet lengths (1 bar to 1/32). Names end in " dot" or " tri": B's triplet and dotted buttons rely on that |
| `lfoN.anchor` | switch | off | off | bar lock: a Free LFO on tempo sits on the song's bars while the song plays |
| `lfoN.dir` | list: Forward, Backward, Back and forth | Forward | Forward | which way the shape is read |
| `lfoN.loopStart` | 0 to 1 | 1 | 1 | Once mode: while the key is held the LFO jumps back here at the end. 1 = no loop |
| `lfoN.beatTimes` | switch, hidden | on | off (uses "missing") | on = with Tempo on, Delay and Rise come from the two lists below |
| `lfoN.delayBeats`, `lfoN.riseBeats` | list: Off, 1/32 ... 4 bars | Off | Off | Delay and Rise as note lengths |
| `envE.sync` | switch | off | off | stage times in beats |
| `envE.attackBeats`, `holdBeats`, `decayBeats`, `releaseBeats` | list: 0, 1/64 ... 4 bars | 0, 0, 1/4, 1/8 | same | used while `envE.sync` is on |
| `envE.retrig` | switch | off | off | start again on every note in Legato |
| `track.macroNames` | names by macro id, like `padNames` | none | none | a name per macro (step A5) |

Nothing is taken away: `lfoN.polarity`, `lfoN.shared`, `envE.loop`, `voice.ampEnv` stay in the song, so every old sound and every built-in preset keeps working.

### Part A: song and sound

| Step | What it does | What you will notice | Size |
|---|---|---|---|
| A1 | Record a format 18 song first (`tools/oldsongs/song18.json`): a tempo LFO on a dotted and a triplet length, a tempo LFO with Delay and Rise, a looping envelope, volume on Env 2, Once mode. Then format 19 with its converter, protocol 20, the "missing" value honoured for synth settings and presets. All new settings land in this ONE bump | Nothing. Old songs open and sound the same (proven by the check pages) | M |
| A2 | LFO lengths list grows; bar lock; direction; loop-back in Once mode | (with B2) triplet and dotted on any length, an LFO that always lands on the bar, shapes played backwards, an "envelope" LFO whose tail repeats | M |
| A3 | Envelope times in beats, read from the tempo every block so tempo changes follow | (with B1) "decay = 1/4 note" | M |
| A4 | LFO Delay and Rise in note lengths when Tempo is on (new sounds; old sounds keep ms) | (with B2) vibrato that fades in over exactly one beat | S |
| A5 | Envelope "start again in legato"; macro names (new edit `macroName`, carried by presets and by copy / paste) | Named macros; a filter envelope that snaps on every legato note | S to M |
| A6 | Checks: song check, engine check (sound print of all presets unchanged), edit replay hash, net check, files check. Report numbers | Nothing | S |

Notes for A:
- The LFO playhead on screen is worked out in `view/synth/lfoPlayhead.js` (B's file). Tell B in the hand-back exactly how direction, loop-back and bar lock move the phase.
- Cost check: 60 new settings, none of them a modulation target, so the per-note work should not grow. Run the voice count page before and after and report both numbers.
- If bar lock needs the song position inside the sound thread and that is not there yet, say so before building it.

### Part B: screens and hands

Rules that bind every step: nothing shifts (add steady-check cases), the panel scales as one, text readable at 1024 x 700, every new control has a hint in `data/hints.json`, pictures taken muted with headless Edge at 1024, 1366 and 1920.

| Step | What it does | What you will notice | Size |
|---|---|---|---|
| B1 | **Envelope, hands on.** Real time scale with marks, auto-fit, zoom in / out and a "keep zoom" lock (your own view, not in the song). Drag the points: peak = attack time, next = hold, next = decay time and sustain level, last = release. The dot on a slope bends it (as today). A row of five numbers between picture and knobs, always on show, sustain of the volume envelope in dB. ms / Beats switch at the end of the knob row. The three bend knobs leave the face (bending is done on the picture; reset stays on double-click). Loop becomes a small switch in the picture's corner | The envelope is set by grabbing it, and you can read it without hovering | L |
| B2 | **LFO, same hands.** Left: three mode rows always on show (Free, Retrig, Envelope) and a Mono tick (today's "Shared"). Under the picture: shape name with previous / next arrows and the list, direction, grid across, grid up. Tools in a column at the picture's right edge; Clear, Flip, Invert, Mirror go into a small menu there (fixes item 98's clipped buttons). Bottom row: bar lock, Tempo / Hz switch, ONE rate knob that shows Hz or the note length, Triplet, Dotted, then Rise, Delay, Smooth, Phase. In Envelope mode a small marker on the picture's lower edge sets the loop-back point. The Bipolar switch leaves the face (see B3) | The LFO block reads left to right like you are used to; triplet and dotted are one click | L |
| B3 | **One way by default.** A route made by dragging an LFO or random source onto a knob is one-way (question 3). The ring shows it: from the knob's mark outward, or to both sides. Both ways stays one click away (the route's Way button on the Matrix page and in the knob's right-click menu; add Shift + Alt + click on the ring). The LFO-wide Bipolar switch moves into the LFO's small menu and only matters for old routes | A dragged LFO pushes the knob up from where it stands, as in Serum. Old sounds unchanged | S |
| B4 | **Source tabs in one line:** Env 1 to 4, LFO 1 to 6, Rnd 1 and 2, Velocity, Note. Velocity and Note open their curve in a small zone of their own at the right, with Vel sense there; Voicing sits under it. "Note rand 1 / 2" become two small handles in that zone. Pitch bend and Mod wheel handles move to the foot, left of the keyboard. Glide stays in Voicing (your item 130) | Velocity and Note are where your hand looks; the Note list is gone | M |
| B5 | **Oscillator block:** Octave, Semi, Fine as number boxes over the picture; Phase and Random as number boxes under it; one knob row (Position, Unison as a number box, Detune, Blend); warp row with a knob per amount; Pan and Level in a column at the block's edge. Filters: unchanged when the window is wide; nothing else moves | A bigger wavetable picture, fewer knobs to scan | L |
| B6 | **Effects page:** "+ Add" moves to the top of the chain list; every effect row ends in its Mix knob and a small level meter; grip to drag a row. Only the synth window's own layout of the rack changes; the mixer's effect windows stay as they are | Mix is always in the same spot | S to M |
| B7 | **Quieter spots for our extras:** "Volume env" picker moves to the Setup page (the "Volume" tag on the envelope tab stays). Macro names: double-click the name to type (needs A5). Envelope right-click menu: "Start again in legato" (needs A5) | Less on the face; named macros | S |
| B8 | **Hand habits:** in the LFO picture Shift + drag draws steps with any tool and Alt snaps while held; Alt + drag one LFO tab onto another copies shape and settings (existing edits, one undo step) | Same shortcuts as you know | S |
| B9 | Checks and pictures: whole steady check, play check, new cases for B1 to B6; pictures of every page at three sizes into `reference/shots/item134/` | Pictures for you before anything is called done | S |

Order inside B: B1, B2 (the two you asked for by name), then B3, B4, then B5, B6, B7, B8. B1 and B4 to B6 do not wait for A. B2 shows its new buttons once A is merged.

### After both are merged

- Final check by the advisor (Fable): old songs, presets' sound print, a 2-player room on one PC, the copying line against the list above.
- Then you look and listen in the real game. Sound, look and feel are yours to call.
- Publish as one play-test. Friends must reload (protocol 20).

## Questions for you (my pick is marked; the plan above uses it)

1. **How close may the placement go?**
   - A. Same places for every block and the same left-to-right order of controls in the envelope and LFO blocks; our own colours, knobs, icons, fonts and sizes. **(my pick)**
   - B. Only the blocks in the same places; the order inside each block stays ours (safest, least change).
   - C. Also the same proportions and colours. I advise against it: this is the part the project rule and a Steam release do not allow.

2. **Page tab names?**
   - A. Keep Sound / Mix / Effects / Routes / Setup.
   - B. Osc / Mix / FX / Matrix / Global. Plain words, but the same five in the same order as Serum 2: the closest to the line.
   - C. Osc / Mix / Effects / Matrix / Setup. **(my pick)**

3. **Dragging an LFO onto a knob:**
   - A. One way, up from where the knob stands, like Serum. **(my pick)**
   - B. Both ways around the knob, as now.
   - Old sounds do not change either way.

4. **More LFOs?**
   - A. Stay at 6 LFOs plus 2 random sources for now. **(my pick: the cost per note is not measured yet)**
   - B. 10 LFOs, 7 to 10 showing once 6 is in use. Needs the voice count test first, and one more format bump if done later.

5. **Our two extras that Serum does not have (pick the volume envelope; envelope Loop):**
   - A. Keep both, in quieter spots (Setup page; a small corner switch). **(my pick)**
   - B. Keep both on the face as today.
   - C. Remove them. Not advised: one built-in preset and any song using them would change.

## What was checked and what was not

- Checked: our code for envelopes, LFOs, routes, the band and the pages (read, not run); the pictures of our synth from the last publish; Xfer's "What's New" sheet (text read in full); your Serum screenshots; three tutorial sites.
- Not checked: the full Serum 2 user guide this round; what the anchor button does exactly; Serum's exact drag gestures on envelope points; whether the sound thread already knows the song position (bar lock); the cost of 60 more settings (expected small, A measures it).
- The local code scout failed on two of three questions and the web helper on one of three; I did those parts by hand.

Sources: https://static.xferrecords.com/Serum%202%20What's%20New.pdf , https://xferrecords.com/web-manual/serum-2/welcome , https://monosounds.studio/serum-2-lfo-modes/ , https://monosounds.studio/serum-2-modulation-guide/ , https://outerverse.fm/blogs/tutorials/serum-2-lfo-arpeggiator-guide , https://outerverse.fm/blogs/tutorials/10-serum-2-secrets , https://www.edmprod.com/serum-2-guide/

## Jon's answers (2026-12-12)

- Placement: same block places and same left-to-right order inside the envelope and LFO blocks; our own colours, knobs, icons, fonts, sizes.
- Tab names: Osc / Mix / Effects / Matrix / Setup.
- LFO dragged onto a knob: one way (both ways a per-route switch).
- 4 LFOs question: not asked; advisor's pick (stay at 6 plus 2 random) stands.
- Our extras (volume envelope pick, envelope Loop): kept, in a quieter spot.
