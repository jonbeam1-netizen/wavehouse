# Item 149 (with 146 and 148): 16-pad kits, a fresh short kit list. Plan

Written 2026-12-13 by the planning advisor (read only: this file is the only thing it wrote).
Jon's part: the TL;DR, sections 1 to 4, and the 4 questions in section 6. The builder section is at the end.

## TL;DR

- **Doable, and cheaper than it sounds.** Almost every screen already asks the data "how many pads are there". The pad grid is already 4 wide, so 16 pads become a 4x4 grid by themselves.
- **One real trap, found in the code:** a pad remembers its drum as a *number in one long list*, and that list starts with the 12 pads. Add 4 pads the naive way and every drum number shifts by 4: every kit and every song would play wrong drums. The plan avoids it (the list is not touched, the 4 pads are added beside it).
- **Old songs: cheapest and safest is "add, do not move".** The 12 pads stay where they are and the 4 new ones become a fourth row. Then old songs need no real converter: they open, sound exactly the same, and just show 4 extra unused pads.
- **Kit list: 26 kits become 7** (one per style plus the Init Kit). The 19 old kits fold away under "Older kits" at the bottom. The seven "2" kits are replaced by the fresh ones (same sounds, now on 16 pads). Every drum sound stays pickable. No Swell pad anywhere in the fresh kits.
- **Fresh kits = the new sounds on pads 1 to 12, plus a fourth row** with the old kit's kick and snare, a ride or second cymbal, and one extra. Nothing goes in before you mark it on the audition sheet.
- **Not proven:** nothing was rendered, run or listened to for this plan. Which sounds are "best" is my guess from names, from which ones you sent back and then kept, and from what the old kits used. Your exact Keep list is not in the project (it lives in your browser), so the sheet round is the real test.
- **Gaps:** Techno has no crash, House has only a noise crash. My pick borrows one; a proper one is one more sound round.
- **Needs you:** 4 short questions at the end (pad order, old kits, names, a new song's starting kit).

## 1. Where the "12" lives

Good news first: the count is in **one data file** (`data/drumParams.json`, the list `pads`). Most code reads it from there.

| Area | Follows the data by itself? | What still needs a hand |
|---|---|---|
| Pad grid in the drum window | Yes: already 4 columns, so 16 pads = 4x4 | One more row: the window gets a bit taller. Needs a picture at small sizes and on the phone. |
| Sequencer (kit opened into rows) | Yes | An opened kit is 16 rows tall instead of 12. |
| Drum piano roll | Yes | Nothing. |
| Playlist pictures of drum patterns | Yes | Dots get slightly smaller (16 rows in the same height). |
| Sound engine | Yes | Nothing. Cost per hit is unchanged; pads that are not played cost nothing. |
| PC keyboard playing pads | Half | Today the Z row and the Q row both start on pad 1 only because 12 pads = one octave. With 16, the Q row would start on pad 13. Small fix so both rows start on pad 1. |
| MIDI keyboard | Yes | 16 keys from C1, then round again. |
| Online play | Yes | The version check already refuses a friend on other data. Protocol number goes up by one (everyone reloads). |
| Song file | Yes | Format number goes up by one. Old songs get the 4 new pads with default settings when opened. |
| Kits (presets) | Yes | Old kits simply have default sounds on the 4 new pads. |
| Audition sheet | Yes | It reads the game's pads, so it shows 16. It needs a small addition to offer old sounds as options. |
| Check pages and recorded "fingerprints" | **No** | Three checks assume "the first 12 drum types are the pads". The fingerprint beat hits every pad, so 16 pads would change every recorded kit print. Both are fixed by keeping those checks on the first 12 pads. |
| **The drum type list** | **No: the trap** | See below. |

**The trap, in plain words.** Each pad stores "which drum I play" as a number: 0 to 11 are the 12 pads' own drums, 12 to 25 the extra drums of item 61, 26 to 277 the new layered sounds. Kits store those numbers too (Long Boom 2's kick is number 62). The code builds the list as "the pads first, then the rest". With 16 pads the rest would start at 16 instead of 12, and number 62 would be a different sound. The fix is small: the type list keeps being built from the first 12 pads only; the 4 new pads are pads without a drum type of their own.

## 2. The 16 pads

**My pick: the 12 stay where they are, a fourth row is added.** This is what makes old songs free.

| | Col 1 | Col 2 | Col 3 | Col 4 |
|---|---|---|---|---|
| **Row 1** | 1 Kick | 2 Snare | 3 Clap | 4 Rim / snap |
| **Row 2** | 5 Closed hat | 6 Open hat | 7 Low tom | 8 Mid tom |
| **Row 3** | 9 High tom | 10 Crash | 11 Perc 1 (bell, cowbell, clave) | 12 Shaker / hat 2 |
| **Row 4 (new)** | 13 Kick 2 | 14 Snare 2 | 15 Ride / second cymbal | 16 Perc 2 / extra |

- A slot says what *kind* of sound sits there. A style may put its own stand-in on it, as the kits do today (Trap: pad 7 is a short 808 "High boom"; House: pads 7 and 8 are congas; Cinematic: pad 6 is a sub drop because it has no open hat).
- Rows 1 to 3 are exactly today's pads. Row 4 is "the second set".
- No Swell and no riser slot (item 148).
- The other way (Kick, Kick 2, Snare, Snare 2 next to each other) looks tidier but means moving pads: every note, pad name, pad sound and knob automation in every old song and kit has to be renumbered. Bigger and riskier. Question 1.

**What old kits and old songs show on row 4:** Punch kick, Crack, Ride, Conga (old sounds, silent unless you play them).

## 3. The fresh kit list

Seven kits. Names: the ones you already know, without the "2" (question 3). All names are ours.

| Kit | Style | Rows 1 to 3 | Row 4 (13 to 16) |
|---|---|---|---|
| **Init Kit** | All-round | the Init Kit 2 sounds | the first Init kick, the first Init snare, bell ride, cowbell |
| **Long Boom** | Trap | the Long Boom 2 sounds | old Long Boom's long kick, its snare, trashy splash, cowbell |
| **Warehouse Four** | House | the Warehouse Four 2 sounds, with crash on 10 and the ride moved to 15 | old Warehouse Four's punch kick, its snare, bell ride, clave |
| **Steel Night** | Techno | the Steel Night 2 sounds, crash borrowed (gap) | old Steel Night's punch kick, its room clap, bell ride, metal tick |
| **Tape Haze** | Lo-fi | the Tape Haze 2 sounds, soft crash on 10 | old Tape Haze's kick, its snare, dark ride, bell ride |
| **Rapid Break** | Drum and bass | the Rapid Break 2 sounds, crash on 10, timbale on 11 | old Rapid Break's punch kick, its snare, stick ride, china |
| **Stone Hall** | Cinematic | the Stone Hall sounds | taiko boom, war snare, dark crash, metal impact (no old kit exists) |

- "The first option" of each pad is used (the one the demo beat played and the levels were matched on).
- Row 4's old kick and snare come **with the old kit's knob settings for that pad**, so they sound like they did in the old kit (not identical where the old kit used kit-wide Drive or Tune).
- The pad by pad list with ids is in the builder section (B3).
- **Gaps (no good sound exists yet):**
  - Techno crash: none. My pick borrows Init's dark crash.
  - House crash: only "Crash C (noise)", never sent back or redone. If it is weak on the sheet, borrow Init's bright crash.
  - Cinematic has no hats or ride by design (ticks, a sub drop and two crashes instead).
  - If you want proper ones: one small sound round (2 or 3 new sounds), added at the end of the drum list.

## 4. Old kits, the "2" kits, and the Drum list (146)

**Kits list** (drum window and Browser):

| What | Where it goes | Why |
|---|---|---|
| 7 fresh kits | The list, in style order | This is the short list you asked for. |
| 19 old kits (Init Kit, Punch Box, Tight Circuit ... Tape Haze) | A folded heading "Older kits" at the bottom, closed by default, names shown with "(old)" | Nothing is lost, the list looks short, the checks that prove old sounds are unchanged keep working. |
| 7 "2" kits | Out of the list; their entries saved as data in `archive/item149-kits/` | They were never published, and the fresh kits start on exactly their sounds. All 252 sounds stay in the Drum list. |

**The pad's Drum list (item 146).** 278 sounds do not fit a drop list. Proposal, small enough to build (it is a cousin of the sound picker that exists):

- Click the pad's Drum box: a picker opens **on the kind of sound that pad holds** (a kick pad opens on Kicks).
- A row of kinds on top: Kicks, Snares, Claps and snaps, Rims and clicks, Closed hats, Open hats, Toms, Crashes, Rides, Bells and metal, Percussion, Effects. **The same headings as the Browser's Drum hits list (item 150)**, so you learn them once.
- Under it, that kind's sounds in one scrolling list, grouped by style, **the kit's own style first**, then the others, then "Classic" (the 26 old sounds).
- Click a row: you hear it and the pad takes it. A search box. The two arrows next to the box step through the same kind without opening anything.
- Result: a kick pad shows about 30 kicks instead of 278 sounds, and the three "A, B, C" options of the old "2" kits are simply the first rows of the kit's style.
- This replaces builder W's idea ("the current kit's 3 options"), which no longer has a clear meaning once kits mix sources.

## 5. Build steps

Four stages. You can try each one before the next starts. One builder per set of files.

| Stage | What you get to try | Size | Song format / protocol |
|---|---|---|---|
| **1. Sixteen pads** | Every kit has a 4x4 grid; row 4 holds Punch kick, Crack, Ride, Conga. Nothing else changes. Old songs sound the same. | Medium (about 15 files, most of them checks) | Format 22, protocol 23: everyone reloads |
| **2. Fresh kits on the audition sheet** | A new section on the sheet: 7 kits x 16 pads, my pick and alternatives per pad, old sounds included, a demo beat per kit. You mark Keep / Redo as before. | Small to medium | None (the sheet is a tool page) |
| **3. Fresh kits in the game** | Kits list = 7 kits plus the "Older kits" fold. A new song starts on the kit you chose in question 4. | Medium | None (kits are presets, not song format) |
| **4. The Drum picker (146)** | The pad's Drum box opens the picker by kind and style. | Medium | None |

- Stage 4 shares no files with stage 2, so it can be built while you listen.
- Stage 1 must wait until the builders of items 147 and 150 have committed: they are in `song/defs.js`, `song/song.js` and the engine check right now.
- Format 21 and protocol 22 (item 145's wiring) were never published, but songs saved on this PC since then carry 21, so stage 1 takes a new number.

## 6. Questions for Jon

1. **Where do the 4 new pads go?**
   - a) A fourth row; the 12 stay where they are (my pick: old songs untouched, smallest job)
   - b) Regrouped (Kick, Kick 2, Snare, Snare 2 ...): tidier, but every old song and kit gets renumbered; a bigger, riskier job
2. **The 19 old kits**
   - a) Folded under "Older kits" at the bottom of the list (my pick)
   - b) Out of the game: saved in the archive only (their sounds stay pickable, their knob settings are gone from the list)
   - c) Stay in the list as they are
3. **Names of the 7 fresh kits**
   - a) The names you know, without the "2": Init Kit, Long Boom, Warehouse Four, Steel Night, Tape Haze, Rapid Break, Stone Hall (my pick)
   - b) All new names (I will propose a list and do a quick name check)
4. **What a new song starts on** (today: the old Punch Box kit)
   - a) The fresh Init Kit (my pick)
   - b) Stays Punch Box
   - c) Another one: tell me which

Not a question, but it would help: on the audition sheet, press "Copy my marks" once and paste the text. Then the picks can lean on your real Keeps instead of my guess. If that is a bother, skip it: you mark the fresh kits on the sheet anyway.

---

# Builder section

Line numbers are from the working tree on 2026-12-13. Other builders were editing `song/defs.js`, `song/song.js` (item 150) and `engine/dsp/drums.js` (item 147) at that moment, so those lines may move by a few: search for the quoted code.

## B1. Evidence: every place that knows the pad count

**Data**

- `data/drumParams.json` `pads`: 12 entries (`kick, snare, clap, rim, hatClosed, hatOpen, tomLow, tomMid, tomHigh, cymbal, bell, shaker`). The pad param `type` has `"padDefault": "index"`; `group` and `cuts` have `padDefaults` by pad id (`hatOpen`, `hatClosed`).
- `data/presets.json` `drums`: 26 kits. Params are keyed `"<padId>.<param>"`; a pad's drum is a **number** (`"kick.type": 62`). 19 old kits (`kit-init` ... `tape-haze`), 7 new (`init-2`, `long-boom-2`, `warehouse-four-2`, `steel-night-2`, `tape-haze-2`, `rapid-break-2`, `stone-hall`).
- `data/drumRecipes/index.json` and 7 files: 36 sounds each (12 pads x A, B, C), each with `for: <padId>`. Types 26 to 277 in file order. "may only be ADDED at the end".
- `data/tuning.json`: `preview.kit` names pads by id (`kick`, `hatClosed`, `snare`); `engine.drums.pads` is keyed by drum **type** id, not by pad.
- `data/sounds.json`: 26 Drum hits with `make.pad` (a pad id, mostly `kick`) and `make.drum` (a type id).
- `data/keymap.json` `piano.keys`: Z row offsets 0 to 16, Q row offsets 12 to 28. No pad keys of their own.
- `data/limits.json`: nothing about pads.

**Song**

- `song/defs.js:473-481`: `const pads = idNameList(dp.pads)`, then `const drumTypes = pads.map((x) => ({ id: x.id, name: x.name, icon: x.id }))`, then the extra types are pushed. **This is the trap: pad count = where the extra types start.**
- `song/defs.js:319-330` `padParamFor`: `if (p.padDefault === 'index') copy.default = pads.findIndex(...)`. For a 13th pad this gives 12 = `boom` by accident; `padDefaults` is only looked at when `padDefault` is not `index`.
- `song/defs.js:495-500`: one copy of every pad param per pad (`pad.id + '.' + rel`). 17 params x 16 pads + 4 kit params = 276 params on a drum track (today 208).
- `song/song.js:148` `DRUM_BASE_PITCH = 36`; `song/song.js:1448` `max: DRUM_BASE_PITCH + defs.drums.pads.length - 1` (a drum note's allowed pitch); `song/song.js:1463` pad by index.
- `song/song.js:115-119`: `FORMAT = 21`, `OLDEST_FORMAT = 21`. `song/song.js:1750`: `createTrack` writes every param's default into `track.params`, so a new drum track's data grows and every song hash with a drum track changes.
- `song/validate.js:6` (and `usableParams`, line 187): "unknown params are dropped, missing ones get their defaults". So an old song gets the 4 new pads' params by itself; an old play-test would drop them.
- `song/convert.js:792` `twentyToTwentyOne`, `CONVERT_STEPS` at 815, `FORMAT_PLAYTEST` at 158.
- `song/edits.js:213`: "pitch 0..127 (drum tracks: 36..36+pads-1)".

**Engine** (all data-driven)

- `engine/dsp/drums.js:362` `this.pads = drumDefs.pads.map((p) => p.id)`; `:365-367` types and models from `drumDefs.types`; `:372` one slot set per pad; `:386-387` `openHat` / `closedHat` by pad id (only the fall-back choke rule at 698 and 708); `:460` a loop over `this.pads.length`; `:501-502` `pad = pitch - 36`, refused outside `this.pads.length`.
- `engine/sounds/builtin.js:144-159`: a Drum hit is rendered on the pad named by `make.pad` (`36 + pad`).
- Voices: 24 per drum track plus 6 spare, not per pad. No change.

**Screens**

- `view/workspace.css:637` `.pad-grid { grid-template-columns: repeat(4, ...) }`, `.pad { height: 3.3rem }`. (`:629` `repeat(12, ...)` is the panel's 12-column layout grid, not pads.)
- `view/drumPanel.js:60-83` one button per `defs.drums.pads`, `:76` `iconSvg(p.id, ...)` (an unknown id must fall back: check `known()` in `view/drumIcons.js:119`), `:148` one control set per pad (272 controls with 16 pads), `:368` `n.pitch - 36`.
- `view/sequencerPane.js:778` an opened kit lists `pads.map((_, i) => DRUM_BASE_PITCH + i)`; `:566` picture scaled by `pads.length`.
- `view/pianoRollPane.js:250, 265, 276, 360-361, 377`: drum rows from `pads.length`.
- `view/playlistPane.js:210, 624`: pattern pictures scaled by `pads`.
- `view/soundBank.js:121`: a drop on a pad checks `pad < defs.drums.pads.length`.
- `view/widgets/choice.js:89-110` and `view/widgets/widgets.css:625-646`: the grouped Drum list (item 146's stopgap).
- `view/soundList.js`: the Kits lists (`view/drumPanel.js:208`, `view/browserPane.js:72`); it has tabs and a search box but no folded headings yet.

**Input and app**

- `app.js:620-626`: PC and MIDI keys on a drum track wrap with `% defs.drums.pads.length` from `ui.pcBase` (PC) or 36 (MIDI). With 16 pads the Q key (offset 12) lands on pad 13 and E (offset 16) on pad 1.
- `appSeq.js:77, 129-130, 154`, `appPatterns.js:86, 196`, `appRoll.js:111, 935, 979`: pad count and `- 36` from Defs.
- `appBrowser.js:103`: the kit preview beat maps `preview.kit` pad ids to indexes.
- `appSongs.js:45, 278`: `START_KIT = 'punch-box'` (a new song's kit).

**Net**

- `net/protocol.js:133` `PROTOCOL = 22`; `:151` `versionTag` = play-test number + a hash of the Defs (changes by itself with any data change).
- `data/net.json` `maxMessageBytes: 16000`: a `trackAdd` of a drum track grows from roughly 4.5 KB to roughly 6 KB of params (estimate, not measured); longer messages are sent in pieces anyway.

**Tools and recorded prints**

- `tools/enginecheck/drumtypecheck.js:152-153`: "The pads' own twelve drums come first" requires `pads.every((p, i) => types[i].id === p.id)`; loops at `:116, :192, :204, :246, :273, :276` treat `t < pads.length` as "old types" and the rest as "added". With 16 pads, types 12 to 15 (`boom, punch, snap, roomClap`) would be counted on the wrong side and lose their prints.
- `tools/enginecheck/soundprint.js:240-247` `drumNotes`: `pads.forEach((p, i) => notes.push([36 + i, 0.9, i * 0.2]))`, then a hat figure at 2.6 s. With 16 pads the hits run to 3.0 s and collide with it; **every** kit print in `soundprint.recorded.json` (direct and whole sound thread) and `drumprint.recorded.json` would change.
- `tools/enginecheck/page.js:925` `pads.length >= 12`, `:936-944` "all N pads sound" per kit, `:1528` looks up `kit-init`.
- `tools/enginecheck/drumtypecheck.js:28-30` `NEW_KITS` (the kit ids with prints).
- `tools/enginecheck/audit.js:103-104`, `samplercheck.js:188, 361`, `newfxcheck.js:478-484`: beats by pad id (fine).
- `tools/songcheck/fixtureDefs.js:40`: the song check has its own 2-pad Defs; `tools/songcheck/recorded.json` (edit replay) and `convertchecks.js:1129`; `tools/oldsongs/song20.json`, `fixtures.js:308`, `recorded.json`.
- `tools/drumaudition/player.js:96-107, 281`: kit files are read per the game's pad ids; an option names a candidate sound only (`(id) => this.sounds.some(...)`, line 225).
- `tools/drumrecipes/gen.py`: numbers types from the type list's length. **Do not rerun it** (its README says so).
- `tools/playcheck/page.js:1723`, `tools/netcheck/more.js:52`, `tools/voicecount/page.js:320, 381`: follow the data.
- Player-facing words: no "12 pads" text found in `data/hints.json`, `data/words.json`, `view/helpScreen.js`.

## B2. Design for stage 1 (the pads)

- `data/drumParams.json` `pads`: add `{"id": "pad13", "name": "Pad 13", "plays": "punch"}`, `pad14` / `crack`, `pad15` / `ride`, `pad16` / `conga`. Ids are neutral on purpose: they must not be a drum type id (`ride`, `kick` ... are taken, and `view/drumIcons.js` uses ids as symbol names). `plays` = the drum type the pad starts on.
- `song/defs.js`: the type list is built from the pads **without** `plays` (the first 12), then the extra types, exactly as today. A pad with `plays` gets `type` default = the index of that type. Add `Defs.drums.ownTypes` (12): how many pads have a drum type of their own, for the checks.
- Nothing else in the song, the engine or the screens needs to know.
- Format 22: a pass-through converter step (21 to 22: the number only; `cleanSong` adds the new pads' params). Protocol 23 with a note in `net/protocol.js`. `FORMAT_PLAYTEST` gets 21.
- PC keys (`app.js:620-626`): on a drum track both key rows start on pad 1. The pitch alone cannot say which row a key is on (Comma and Q are both offset 12), so the input layer has to pass the row, or `data/keymap.json` gets a small pad map. Builder's choice; keep it in the input layer (rule 8).
- Checks: `drumNotes` and the "old types" loops use `Defs.drums.ownTypes`, not `pads.length`. Then **no recorded sound print changes** in this stage, which is the proof that no old sound moved.

## B3. The fresh kits, pad by pad

Legend: **K** = redone after Jon's marks and not sent back again (the sound's `rev` is 2 or more: the best sign we have that he heard it and kept it; a few were redone for other reasons, such as being a copy of another kit's sound); blank = first version (kept or never marked; Jon: "unmarked counts as fine"). `old:` = one of the 26 old drum types, with the pad settings copied from the named old kit's pad. Numbers in brackets are the type numbers today.

Kit-wide params: copy from the "2" kit (`data/presets.json`), for example Long Boom 2's choke groups.

**Init Kit** (`init-16`, All-round)

| Pad | Slot | Sound | Id |
|---|---|---|---|
| 1 | Kick | Kick A (main) | `in-kick-a` (26) |
| 2 | Snare | Snare A (main) | `in-snare-a` (29) |
| 3 | Clap | Clap A (main) **K** | `in-clap-a` (32) |
| 4 | Rim | Rim A (side stick) **K** | `in-rim-a` (35) |
| 5 | Closed hat | Closed hat A (main) **K** | `in-hatc-a` (38) |
| 6 | Open hat | Open hat A (main) **K** | `in-hato-a` (41) |
| 7 | Low tom | Low tom A | `in-toml-a` (44) |
| 8 | Mid tom | Mid tom A | `in-tomm-a` (47) |
| 9 | High tom | High tom A | `in-tomh-a` (50) |
| 10 | Crash | Crash A (bright) **K** | `in-crash-a` (53) |
| 11 | Perc 1 | Bell A (FM) | `in-bell-a` (56) |
| 12 | Shaker | Shaker A (two-way) **K** | `in-shaker-a` (59) |
| 13 | Kick 2 | the first Init kick | `old:kick` (0), defaults. Other option: `in-kick-c` (sub, long) |
| 14 | Snare 2 | the first Init snare | `old:snare` (1), defaults. Other option: `in-snare-c` (electro) |
| 15 | Ride | Ride C (bell) **K** | `in-crash-c` (55) |
| 16 | Perc 2 | Cowbell | `old:cowbell` (22). Other option: `in-bell-b` (marimba) |

**Long Boom** (`long-boom-16`, Trap). Kick cuts itself; Kick, High boom and Kick 2 cut each other (group 2).

| Pad | Slot | Sound | Id |
|---|---|---|---|
| 1 | Kick | Kick A (long 808) | `tr-kick-a` (62) |
| 2 | Snare | Snare A (crisp) | `tr-snare-a` (65) |
| 3 | Clap | Clap A (tight stack) | `tr-clap-a` (68) |
| 4 | Snap | Snap A (finger snap) **K** | `tr-rim-a` (71) |
| 5 | Closed hat | Closed hat A (tight metal) **K** | `tr-hatc-a` (74) |
| 6 | Open hat | Open hat A (short) **K** | `tr-hato-a` (77) |
| 7 | High boom | High boom A (short 808) | `tr-boom-a` (80) |
| 8 | Knock | Knock A (clipped) **K** | `tr-knock-a` (83) |
| 9 | Perc | Perc A (blip) | `tr-perc-a` (86) |
| 10 | Crash | Crash A (bright) **K** | `tr-crash-a` (89) |
| 11 | Perc 1 | Triangle A **K** | `tr-bell-a` (92) |
| 12 | Hat 2 | Hat 2 A (tight, high) | `tr-hat2-a` (95) |
| 13 | Kick 2 | old Long Boom's long kick | `old:boom` (12), `long-boom` `kick.*`. Other option: `tr-kick-b` (punchy 808) |
| 14 | Snare 2 | old Long Boom's snare | `old:snare` (1), `long-boom` `snare.*`. Other option: `tr-snare-b` (fat) |
| 15 | Cymbal 2 | Crash C (trashy splash) **K** | `tr-crash-c` (91) |
| 16 | Perc 2 | Cowbell (old Long Boom's) | `old:cowbell` (22), `long-boom` `bell.*`. Other option: `tr-perc-c` (wood) |

**Warehouse Four** (`warehouse-four-16`, House)

| Pad | Slot | Sound | Id |
|---|---|---|---|
| 1 | Kick | Kick A (punchy, click) | `hs-kick-a` (98) |
| 2 | Snare | Snare A (fat) | `hs-snare-a` (101) |
| 3 | Clap | Clap A (long) | `hs-clap-a` (104) |
| 4 | Rim | Rim A (bright stick) **K** | `hs-rim-a` (107) |
| 5 | Closed hat | Closed hat A (bright) | `hs-hatc-a` (110) |
| 6 | Open hat | Open hat A (classic) | `hs-hato-a` (113) |
| 7 | Conga low | Conga low A (open) | `hs-conga-lo-a` (116) |
| 8 | Conga high | Conga high A (open) | `hs-conga-hi-a` (119) |
| 9 | Tambourine | Tambourine A | `hs-tamb-a` (122) |
| 10 | Crash | Crash C (noise). **GAP:** the only house crash, first version. Fall-back: `in-crash-a` | `hs-ride-c` (127) |
| 11 | Perc 1 | Cowbell A | `hs-bell-a` (128) |
| 12 | Shaker | Shaker A | `hs-shaker-a` (131) |
| 13 | Kick 2 | old Warehouse Four's punch kick | `old:punch` (13), `warehouse-four` `kick.*`. Other option: `hs-kick-b` (deep, round) |
| 14 | Snare 2 | old Warehouse Four's snare | `old:snare` (1), `warehouse-four` `snare.*`. Other option: `hs-snare-b` (snappy) |
| 15 | Ride | Ride A (bell) **K** | `hs-ride-a` (125) |
| 16 | Perc 2 | Clave | `old:clave` (23). Other option: `hs-rim-c` (wood block) |

**Steel Night** (`steel-night-16`, Techno)

| Pad | Slot | Sound | Id |
|---|---|---|---|
| 1 | Kick | Kick A (thud) | `sn-kick-thud` (134) |
| 2 | Snare | Snare A (noise) | `sn-snare-noise` (137) |
| 3 | Clap | Clap A (dark) | `sn-clap-dark` (140) |
| 4 | Tick | Tick A (hi-tick) **K** | `sn-tick-noise` (143) |
| 5 | Closed hat | Closed hat A (steel) **K** | `sn-hat-steel` (146) |
| 6 | Open hat | Open hat A (steel) **K** | `sn-ohat-steel` (149) |
| 7 | Low tom | Low tom A (deep) | `sn-tom-deep` (152) |
| 8 | Blip | Blip A (low) | `sn-blip-low` (155) |
| 9 | Ping | Ping A (FM) | `sn-ping-fm` (158) |
| 10 | Crash | **GAP:** techno has rides only. Borrowed: Init Crash B (dark, long) **K**. Fall-back: `sn-ride-noise` (Ride C, washy) | `in-crash-b` (54) |
| 11 | Perc 1 | Clave A (dark) | `sn-clave-dark` (164) |
| 12 | Shaker hat | Shaker hat A (noise) | `sn-shat-noise` (167) |
| 13 | Kick 2 | old Steel Night's punch kick | `old:punch` (13), `steel-night` `kick.*`. Other option: `sn-kick-hard` (distorted) |
| 14 | Snare 2 | old Steel Night's room clap | `old:roomClap` (15), `steel-night` `snare.*`. Other option: `sn-snare-crack` |
| 15 | Ride | Ride A (bell) **K** | `sn-ride-bell` (161) |
| 16 | Perc 2 | Shaker hat C (metal tick) **K** | `sn-shat-metal` (169). Other option: `sn-blip-zap` |

**Tape Haze** (`tape-haze-16`, Lo-fi)

| Pad | Slot | Sound | Id |
|---|---|---|---|
| 1 | Kick | Kick A (dusty) | `th-kick-dusty` (170) |
| 2 | Snare | Snare A (dusty) | `th-snare-dusty` (173) |
| 3 | Snap | Snap A (crisp finger) **K** | `th-snap-finger` (176) |
| 4 | Rim | Rim A (dark stick) | `th-rim-dark` (179) |
| 5 | Closed hat | Closed hat A (dusty) | `th-hat-dusty` (182) |
| 6 | Open hat | Open hat A (dusty) | `th-ohat-dusty` (185) |
| 7 | Conga | Conga A (dark) | `th-conga-dark` (188) |
| 8 | Bongo | Bongo A (dark) | `th-bongo-dark` (191) |
| 9 | High tom | High tom A (dark) | `th-tom-dark` (194) |
| 10 | Crash | Ride B (soft crash) **K** | `th-ride-crash` (198) |
| 11 | Perc 1 | Bell A (tine) | `th-bell-tine` (200) |
| 12 | Shaker | Shaker A (dark) | `th-shaker-dark` (203) |
| 13 | Kick 2 | old Tape Haze's kick | `old:kick` (0), `tape-haze` `kick.*`. Other option: `th-kick-bap` (boom bap) |
| 14 | Snare 2 | old Tape Haze's snare | `old:snare` (1), `tape-haze` `snare.*`. Other option: `th-snare-brush` **K** |
| 15 | Ride | Ride A (dark) **K** | `th-ride-dark` (197) |
| 16 | Extra | Ride C (bell ride) **K** (redone up to round 5 on Jon's notes) | `th-ride-bell` (199). Other option: `th-snap-tape` **K** |

**Rapid Break** (`rapid-break-16`, Drum and bass)

| Pad | Slot | Sound | Id |
|---|---|---|---|
| 1 | Kick | Kick A (tight punch) | `db-kick-a` (206) |
| 2 | Snare | Snare A (cracking) **K** | `db-snare-a` (209) |
| 3 | Clap | Clap A (tight, low) **K** | `db-clap-a` (212) |
| 4 | Rim | Rim A (rim shot) | `db-rim-a` (215) |
| 5 | Closed hat | Closed hat A (tight) | `db-hatc-a` (218) |
| 6 | Open hat | Open hat A (short) **K** | `db-hato-a` (221) |
| 7 | Low tom | Low tom A (punchy) **K** | `db-tom-a` (224) |
| 8 | Ghost | Ghost A (soft snare) | `db-ghost-a` (227) |
| 9 | Bongo | Bongo A | `db-bongo-a` (230) |
| 10 | Crash | Crash A (bright, fast) **K** (moves here from pad 11) | `db-crash-a` (236) |
| 11 | Perc 1 | Timbale C | `db-bongo-c` (232) |
| 12 | Shaker | Shaker A (tight) **K** | `db-shaker-a` (239) |
| 13 | Kick 2 | old Rapid Break's punch kick | `old:punch` (13), `rapid-break` `kick.*`. Other option: `db-kick-b` (round sub) |
| 14 | Snare 2 | old Rapid Break's snare | `old:snare` (1), `rapid-break` `snare.*`. Other option: `db-snare-c` (breakbeat) |
| 15 | Ride | Ride A (stick) **K** (moves here from pad 10) | `db-ride-a` (233) |
| 16 | Cymbal 2 | Crash C (china) **K** | `db-crash-c` (238) |

**Stone Hall** (`stone-hall-16`, Cinematic). No old kit of this style exists.

| Pad | Slot | Sound | Id |
|---|---|---|---|
| 1 | Boom | Boom A (trailer hit) **K** | `sh-boom-deep` (242) |
| 2 | Snare | Snare A (huge layered) **K** | `sh-snare-huge` (245) |
| 3 | Clap | Clap A (tight stack) **K** | `sh-clap-stack` (248) |
| 4 | Stick | Stick A (wood) | `sh-stick-wood` (251) |
| 5 | Tick | Tick A (wood tick) **K** | `sh-tick-soft` (254) |
| 6 | Sub drop | Sub drop A (long). A falling sub, not a riser. If Jon reads it as a swell: `sh-tick-clock` | `sh-drop-long` (257) |
| 7 | Low drum | Low drum A (big) | `sh-drum-low` (260) |
| 8 | Mid drum | Mid drum A (big) | `sh-drum-mid` (263) |
| 9 | High drum | High drum A (big) | `sh-drum-high` (266) |
| 10 | Crash | Crash A (low and long) **K** | `sh-crash-long` (269) |
| 11 | Impact | Impact A (boom and crash) | `sh-impact` (272) |
| 12 | Stomp | Stomp A (heavy) | `sh-stomp` (275) |
| 13 | Boom 2 | Boom B (taiko) | `sh-boom-taiko` (243) |
| 14 | Snare 2 | Snare B (war snare) | `sh-snare-war` (246) |
| 15 | Cymbal 2 | Crash B (dark) **K** | `sh-crash-gong` (270) |
| 16 | Impact 2 | Impact B (metal hit) **K** (redone up to round 5 on Jon's notes) | `sh-impact-metal` (273) |

Notes on the picks

- Old types used in row 4: `kick`, `snare`, `boom`, `punch`, `roomClap`, `cowbell`, `clave`. The other old types (and `swell`) stay in the Drum list only.
- Copying an old kit's pad settings: the pad's own params carry over one to one. The old kit's `kit.tune` and `kit.decay` can be folded into the pad's Tune and Decay; `kit.drive` cannot (Steel Night 0.25, Tape Haze 0.45), so those two old kicks and snares will be a little cleaner than in the old kit. Say so on the sheet.
- Levels: the layered sounds carry their kit file's level match (`gainDb`), so sounds from different files start roughly level, but a fresh kit mixes files and old types. Measure every pad against the kit's kick (the balance row of the item 145 plan, section E) and set pad levels from that.
- Optional, to suggest to Jon, not planned: short pad names in the fresh kits ("808", "Kick 2") instead of the type name with its option letter ("Kick A (long 808)").

## B4. Stages, owners, checks

Nobody but the manager touches `HANDOFF.md`, `STATUS.md`, `version.js`. Suggested models follow Jon's rule (Opus medium for code, Opus high for what he judges by eye).

**Stage 1: sixteen pads.** Builder A, Opus medium. Starts after the builders of 147 and 150 have committed.

- Owns: `data/drumParams.json`, `song/defs.js`, `song/song.js`, `song/convert.js`, `net/protocol.js`, `app.js` (noteOn only) with the input layer and `data/keymap.json` if the key fix needs them, `view/workspace.css` and `view/phone.css` (pad grid only, if the pictures need it), `tools/enginecheck/drumtypecheck.js`, `soundprint.js`, `page.js`, `tools/songcheck/*`, `tools/oldsongs/*` (a `song21.json`), `tools/playcheck`, `tools/shots.html`, `ARCHITECTURE.md`.
- Checks must show:
  - Every recorded sound print passes **untouched** (`soundprint`, `drumprint`, `samplerprint`, `oldsong`, `tools/oldsongs/recorded.json`). If one fails, a drum number moved: stop.
  - Every kit in `data/presets.json`: pads 1 to 12 play the same type ids as before (compare by id, not by number), all 16 pads sound.
  - A format 21 song with notes on all 12 pads opens as 22, hash of everything but the new params equal, renders bit for bit; a format 22 song with notes on pads 13 to 16 survives save and open.
  - Edit replay: recorded again on purpose (format number and a longer drum track), same edits; say so in the commit.
  - Net check: a protocol 22 player is refused; a drum `trackAdd` crosses the wire (its size written down).
  - PC keys: Z and Q both hit pad 1; 16 keys reach 16 pads; MIDI C1 to D#2.
  - Pictures: drum window at its smallest size, at 1366, and on the phone frames; a kit opened in the sequencer; the drum piano roll; a playlist block. Steady check and resize check pass.
  - Voice count page: a busy drum pattern costs the same as before.

**Stage 2: the fresh kits on the audition sheet.** Builder P, Opus medium. After stage 1.

- Owns: `tools/drum-audition.html`, `tools/drumaudition/*`, `data/drumCandidates/index.json`, new `data/drumCandidates/kit16-*.json` (7 files, from B3).
- New: an option may name a game drum type (`{ "type": "boom", "from": "long-boom", "pad": "kick", "name": "Old Long Boom kick" }`) next to a candidate sound; a demo beat per fresh kit that also plays pads 13 to 16; the old "2" kit as the comparison.
- Checks: muted run, Stop all, marks survive a reload, the copied text names the fresh kit and pad; the candidate checks of the item 145 plan (not silent, no clipping, balance against the kick); game prints untouched.
- If Jon wants the gap sounds made: a sound builder (Opus high) adds 2 or 3 candidates in a new `data/drumCandidates/recipes-s3.json`. They are wired as a new file at the **end** of `data/drumRecipes/index.json`.

**Stage 3: the fresh kits in the game.** Builder W, Opus medium, alone on these files. After Jon's marks.

- Owns: `data/presets.json` (7 fresh kits with a `style`; the 19 old kits marked `"shelf": "old"`; the seven "2" entries moved to `archive/item149-kits/kits-2.json`), `song/defs.js` (the preset fields `shelf`, `style`), `view/soundList.js` and its styles (the folded "Older kits" heading, in the drum window and the Browser), `appSongs.js` (`START_KIT`, per question 4), `tools/enginecheck/drumtypecheck.js` (`NEW_KITS`, prints for the fresh kits, the "2" kits' prints dropped with a note), `tools/enginecheck/audit.js` (loudness targets), `tools/drumaudition` (`old` ids), `ARCHITECTURE.md`.
- No song format or protocol change: a kit is a preset. A song saved on one of the "2" kits still opens (its pads hold type numbers, not the kit).
- Checks: old kits' prints untouched; each fresh kit: all 16 pads sound, balance table, kick inside the kit loudness window, demo beat through the real Export WAV; the Kits list shows 7 plus the fold in both places (pictures); a new song starts on the chosen kit; a song from before stage 3 on an old kit still names its kit.

**Stage 4: the Drum picker (146).** Builder V, Opus high (Jon judges it by eye). May run next to stage 2. Before or after stage 3, not at the same time (both touch `song/defs.js`).

- Owns: new `view/drumPicker.js` (modelled on `view/soundPicker.js`, 137 lines) and its styles, `view/drumPanel.js`, the pad Drum box's actions in `input/actions.js` and the input layer, `appSynth.js`, `uiState.js`, `data/drumParams.json` (a `kind` on each of the 26 old types), `data/drumRecipes/*.json` (a `kind` on each sound: an added field, nothing moved), `dataLoader.js` (passes `kind` and the file's style), `song/defs.js` (`DrumType.kind`, `.style`).
- Kind ids: the ones item 150 put in `data/sounds.json` `kinds` (`kicks, snares, claps, rims, hats-closed, hats-open, toms, crashes, rides, bells, perc, fx`). Most kinds follow from `for`; the exceptions go by name (Trap High boom and Knock = kicks; Rapid Break's crashes sit on `bell`; Stone Hall's sub drops sit on `hatOpen`; Ghost = snares; Hat 2 = closed hats; Impact, Sub drop, Stomp = fx).
- Checks: play check drives the picker with real pointer events (open on the pad's kind, pick, hear, one undo step, arrows, search, Escape); every type appears under exactly one kind; pictures at the smallest window and on the phone; steady check (nothing shifts when the picked sound changes).
- The grouped drop list (`choice.js` `is-grouped`) stays for the other choices; the stopgap css for 12 groups can go to archive once the picker is in.

**Final:** manager, every check page, a WAV per fresh kit, the Fable check, then publish with Jon's yes (play-test number, date, hand-off line: "format 22, protocol 23: every friend reloads").

## B5. Risks

1. **Drum numbers shifting** (B1, `song/defs.js:477`). Guard: stage 1's "prints untouched" and "same type ids on pads 1 to 12" checks.
2. **Recorded prints changing for the wrong reason** (`soundprint.js:244`). Guard: the print beat stays on the first 12 pads.
3. **The picks are not Jon's ear.** His exact Keeps are not in the repository. Guard: stage 2 before stage 3.
4. **Levels across sources.** Old types, and layered sounds from seven files with different level matches, in one kit. Guard: the balance table and the kit loudness window; pad levels set from measurements; Jon's ear on the sheet.
5. **Row 4's old kicks and snares are close, not identical** to the old kits (kit-wide Drive cannot be copied to one pad).
6. **Two builders in `song/defs.js`** (items 150 and 147 are in flight). Guard: stage 1 starts after their commits; stages 3 and 4 never at the same time.
7. **PC keys:** without the fix the Q row starts on pad 13. Small, but players would notice at once.
8. **An opened kit in the sequencer is 16 rows.** Suggestion for later, not planned: fold rows that have no notes.
9. **Room size on small windows:** one more pad row in the drum window. Guard: pictures at the smallest size before it is called done.

## What this plan did and did not check

- Read: `CLAUDE.md`, the drum parts of `ARCHITECTURE.md`, `HANDOFF.md` items 145 to 150, `archive/notes/item145-own-drums-plan.md`, `data/drumParams.json`, the kits of `data/presets.json`, all 7 files of `data/drumRecipes/` (ids, names, pads, revisions), `data/drumCandidates/index.json` and one kit file, the pad parts of `song/defs.js`, `song/song.js`, `song/convert.js`, `song/validate.js`, `engine/dsp/drums.js`, `engine/sounds/builtin.js`, `view/drumPanel.js`, `view/workspace.css`, `app.js` noteOn, `net/protocol.js`, `data/net.json`, `data/keymap.json`, and searched every folder for pad counts and pad ids.
- The local read-only helper failed on this job (server error), so the search was done by hand.
- Not done: nothing was run, rendered, measured or listened to. Message sizes and "the window gets a bit taller" are estimates. "K" is read from revision numbers and commit messages, not from Jon's marks.

## Jon's answers (2026-12-13)

- New pads: **regroup all 16** (Kick, Kick 2, Snare, Snare 2 and so on side by side), NOT the 4th row. Old songs and kits get renumbered; Jon said keeping old songs' exact sound is low priority, but they must still open with each sound on its right pad (converter maps old pad slots to the new ones).
- Old kits: folded under "Older kits".
- Names: a mix: some fresh kits keep their known names, some get new ones. The manager proposes which at stage 3, with a name check; Jon OKs.
- New songs start on the fresh Init Kit.
