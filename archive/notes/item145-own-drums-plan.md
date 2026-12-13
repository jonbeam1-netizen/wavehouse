# Item 145 (with 144 and 123): own drums only. Plan for the builders

Written 2026-12-13 by the Fable advisor (read only: this file is the only thing it wrote).
For: the manager and the builders. Jon's part is the TL;DR and the questions at the very end.

## TL;DR

- **The answer:** our drum machine can reach "bought sample pack" quality for electronic kits (trap, house, techno, lo-fi, drum and bass, cinematic), but not with today's drum voice. Today every drum is one sine, one filtered noise and a click. Good drum sounds are 3 or 4 layers, each with its own pitch curve, fade and filter, plus saturation, a short room and small differences from hit to hit. That is what has to be added.
- **Plan in one line:** (1) an audition page first, (2) a layered drum voice in the engine, (3) new sounds written as data only, in waves of 3 or 4 kits, (4) Jon marks keep / redo on the page, (5) only kept sounds are wired into the kits, the recorded Acoustic Kit is moved to archive, the browser lists are redone (144).
- **Not proven:** nothing was rendered or listened to for this plan. All cost figures are estimates until the voice count page measures them. The numbers in the recipes are starting points from articles and tutorials, tuned by ear later. The builders cannot hear: Jon's marks are the only real test, so expect 2 or 3 redo rounds.
- **Honest limit:** an acoustic-style kit made by synthesis will sound like a good drum machine playing a real kit, never like a recording. Cymbals are the hardest. See question 1.
- **Needs Jon:** 5 short questions at the end.

## 1. Research: how good drum sounds are made

Sources are listed at the end. "Checked" = the local Researcher's quotes were machine-checked against the page. Everything else is common studio practice from tutorials and forum posts: starting points only. The local Researcher's web search is still broken (it could only read pages it was handed), so the rest came from WebSearch / WebFetch.

Our sounds stay original: these are methods, not presets. No kit, type or sound is named after a product or its number.

### Kicks

| Kind | How it is built | Starting numbers |
|---|---|---|
| Any kick | Low part is near-harmonic, mid and high part is a dense cluster of non-harmonic tones (checked, Sound on Sound). One fade for the whole body is fine. A fade-in of 0 makes a natural click. | Body fundamental 43 to 60 Hz |
| Long sub boom (trap) | One decaying sine, no layers. On long decays the pitch sinks slightly flat: that is what makes it sound right (checked). Saturation adds 2nd and 3rd harmonics so it is heard on small speakers; a lowpass after it tames the fizz. | Sine 43 to 55 Hz, short pitch jump of about 12 semitones over 5 to 10 ms, length 0.5 to 2.5 s |
| Punchy club kick (house, techno) | Two layers (checked): a body whose pitch falls fast, and a separate short tick (lowpassed noise plus a pulse) with its own fade. | Body falls from 150 to 300 Hz down to 48 to 55 Hz in 20 to 50 ms, fade 250 to 450 ms; tick 2 to 10 ms |
| Hard, distorted kick | A short clean front ("tok", 5 to 15 ms, lows cut, not distorted) and a long pitched tail that takes all the distortion. Before each distortion stage a band around 500 to 1000 Hz is boosted so the distortion has something to bite on; two stages are common. Punch is lost by distortion, so the clean front is added back on top. | Tail falls about 24 semitones in 100 to 200 ms then holds; tail about 320 ms |

### Snares, rims, claps

| Kind | How it is built | Starting numbers |
|---|---|---|
| Snare | Two tuned tones for the shell, each with its own level and fade, plus noise in two paths: a narrow highpassed band with its own fade and a wider one (checked). No resonance on the noise filter (checked: it starts to howl). | Shell tones about 180 and 330 Hz (checked); body 60 to 140 ms; noise 120 to 250 ms |
| Real-drum shell | A round drum skin rings at fixed uneven ratios (textbook physics). | 1 : 1.59 : 2.14 : 2.30 : 2.65 |
| Clap | Several short noise bursts close together through a bandpass, then a longer decaying noise that stands in for the room. | About 4 bursts, about 11 ms apart; bandpass near 1.1 kHz, fairly narrow (forum post, unsure); tail 100 to 500 ms |

### Hats and cymbals

| Kind | How it is built | Starting numbers |
|---|---|---|
| Classic analog metal | Six square waves at uneven ratios, mixed, then split into 3 bands. Each band has its own fade (the highest band is the shortest), so the tone changes while it rings. Each band is highpassed again (checked). | Closed 30 to 60 ms, open 250 to 500 ms, crash 1.5 to 3 s |
| Better metal | Several pairs of square waves that modulate each other give "an order of magnitude" more real metal than six plain ones (checked). Ring modulation of two pulses is the same idea (checked). | 3 pairs |
| FM metal | One wave modulating another, hard, then a bandpass that sweeps down as it fades (checked). | Modulator near 1 kHz, carrier near 2.5 kHz, sweep 200 ms |
| Open / closed / pedal | One source, different fades; the closed and pedal hats cut the open one (we have choke groups already). | |

### Toms, percussion, cinematic

- Toms: a tuned skin tone with a small pitch fall, a second shorter tone at 1.59 times, a stick tick, a little skin noise.
- Hand drums: the same with a slap (short band of noise). Cowbell: two squares through a bandpass. Clave, wood block: one or two short pure tones. Shaker, tambourine: highpassed noise with a soft start, or bursts.
- Cinematic: big low drums (several skin tones, long, in a hall), impacts (deep boom plus a noise crash plus a sub drop), risers (noise and metal with an opening filter), sub drops (a sine sliding down slowly).

### What makes a drum sound "expensive"

1. **A clear first 5 to 20 ms.** A separate click or tick layer, a hold before the fade, and a small level boost at the very start.
2. **Layers that act as one hit.** Front, body and tail each do one job; they start at the same moment and in phase (low layers out of phase cancel the body).
3. **Saturation.** Adds harmonics, glues the layers, makes lows audible on small speakers. Often only on the body, with the click kept clean.
4. **Tone shaping.** Cut the boxy 200 to 400 Hz, cut lows from anything that is not a kick or a low tom, cut harsh fizz after distortion.
5. **A short room.** Snares, claps, toms and cymbals get a little room or plate (about 0.3 to 0.6 s, a pre-delay of about 10 to 15 ms so the front stays crisp, lows kept out of the room). Kicks stay dry.
6. **Compression of the whole kit** with a slow attack: more body, the hit still gets through.
7. **Stereo.** Kick and snare body in the middle; claps, cymbals, room and percussion get width.
8. **No machine gun.** Two hits in a row are never exactly the same: tiny changes in pitch, level, brightness and timing of the bursts. Harder hits are brighter, longer and have more click, not just louder.

## 2. Our drum machine today

### What it is

- **Live synthesis.** `engine/dsp/drums.js` `DrumVoice` makes every hit while it plays, in the sound thread. 24 voices per drum track plus 6 spare. Cheap ("a small part of one synth voice").
- **One voice has:**
  - a body: one sine with one falling pitch curve; an optional second sine at a fixed ratio (it has no pitch curve); an optional slow glide (only the long boom),
  - one white noise source through one 12 dB filter (low, band or high) whose setting does not move (only the swell moves it),
  - "metal": six plain square waves, summed, through that same one filter,
  - a click: 1 to 3 ms of raw white noise,
  - soft clipping per pad (Drive) and per kit,
  - fades that are all plain exponential; one 0.4 ms fade-in.
- **Velocity:** level is `0.2 + 0.8 * velocity` (about 14 dB in all), the noise filter opens a little; three optional pad knobs (velocity to pitch, length, tone).
- **Numbers are data already:** `data/tuning.json` `engine.drums.pads` holds each drum type's numbers; `data/drumParams.json` holds pads, types, knob names; `data/presets.json` `drums` holds 20 kits.
- **12 pads, 26 drum types.** Pads: kick, snare, clap, rim, closed hat, open hat, 3 toms, cymbal, bell, shaker. Extra types (item 61): long boom, punch kick, finger snap, room clap, crack, dusty hat, ride, crash, conga, bongo, cowbell, clave, tambourine, swell. A pad's `type` is a **number in that list**, so the list may only grow at the end.
- **20 kits:** Init Kit, Tight Circuit, Deep Cellar, Punch Box, Velvet Brush, Dust Tape, Iron Floor, Sugar Pop, Odd Garden, Laser Yard, Double Hats, Soft Hands, Crush Depot (all 13 are knob settings of the 12 basic pads); Long Boom, Crate Corner, Warehouse Four, Steel Night, Rapid Break, Tape Haze (use the extra types); Acoustic Kit (recorded files). Kits have no style tag: the style filter only works on synth sounds.
- **Rendered once and cached, also there:** `engine/sounds/builtin.js` renders one hit of any drum type into the sound bank in a worker (the "Drum hits" list of the Browser, 26 entries in `data/sounds.json`). A pad can play such a bank sound (`padSounds`), with velocity layers since item 123.

### Why it sounds cheap (the gaps), worst first

| # | Gap | Hurts |
|---|---|---|
| 1 | **One noise, one fixed filter, one fade.** No second noise band, no filter that moves during the hit. | Snares (the item 123 gripe), claps, hats |
| 2 | **One pitch curve, plain fades.** No fast-then-slow pitch fall, no hold before the fade, no two-speed fade. | Every kick; the long boom has no weight |
| 3 | **The click is raw white noise.** No tuned tick, no "tok", no pulse. | Kicks, toms, rims |
| 4 | **Metal is six plain squares through one filter with one fade.** They are not band-limited, so they fold back as harsh grit; no pairs that modulate each other; no bands with different fades. | Hats, ride, crash: the most "cheap" sounding part |
| 5 | **Second tone is fixed.** No pitch fall on it, no third tone, no FM. | Snare shell, toms, bells, acoustic-style drums |
| 6 | **One kind of saturation** (soft, symmetric), on the whole pad, no tone shaping before or after. | Booms, hard kicks, lo-fi |
| 7 | **No room, no width.** Every hit is mono and dry; a kit preset cannot carry mixer effects. | Claps, snares, cymbals, cinematic |
| 8 | **Every hit is identical.** No variation, narrow velocity range, soft hits are not built differently. | Hat rolls, snare rolls, anything played |
| 9 | **No kit glue.** Only kit Drive and Volume. | Whole kit |
| 10 | **Kits are mostly knob settings of the same 12 thin sounds.** | Kit list |

## 3. Plan

### A. What the engine and the data get

**Main choice: keep drums live, make the voice richer.** Reasons: every pad knob keeps working, pitch per step keeps working without changing length, velocity is smooth instead of 3 steps, no loading and no memory, and the Browser's "Drum hits" are still rendered from the same voice. Rendering once and caching (which already exists) is the fall-back for any single sound that turns out too dear.

**A new drum model, "layered", described fully in data.** A drum type either keeps its old model or says `"model": "layered", "recipe": "<id>"`. A recipe is plain data: a list of layers, how velocity and the three character knobs (tone, snap, color) move its numbers, and its natural level. Old models stay in the code untouched, so every old fingerprint holds until the wiring step.

Cost unit: **1 = one of today's hits** (the voice count page already measures "one drum hit while it rings" and "a busy drum track"). All costs below are estimates, to be measured in step 2.

| # | Capability | For | Est. cost per ringing hit | Live or rendered |
|---|---|---|---|---|
| A1 | **Tone layers** (up to 3): sine, triangle or shaped sine; two-stage pitch fall (fast part = the click, slow part = the body) plus an optional slow sink; own fade with fade-in, hold, fade, and a two-speed fade; start phase set | all drums | +0.3 each | live |
| A2 | **FM between two tone layers** (ratio, amount with its own fade) | bells, metal pings, tom and snare shells, cowbell | +0.1 | live |
| A3 | **Noise layers** (up to 2): white or pink; low / band / high filter whose cutoff moves from a start to an end value; own fade with hold; bursts (count, gap, gap jitter); two noise sources for width | snares, claps, hats, shakers | +0.4 each | live |
| A4 | **Tick layer:** a short tuned band of noise, or a fast sine chirp ("tok"), or a one-sample pulse | kicks, toms, rims, sticks | +0.1 | live |
| A5 | **Metal v2:** six band-limited squares, as three pairs that modulate each other or summed; split into 2 or 3 bands with their own fades; our own ratios per recipe | hats, cymbals, tambourine | about 2.5 in all | live; crash and ride may be rendered if too dear |
| A6 | **Saturation per layer and per hit:** soft, asymmetric (even harmonics), hard clip, fold; a tone tilt before and after; the hard kinds run at twice the rate so they do not fold back | booms, hard kicks, lo-fi | +0.2, hard kinds +0.5 | live |
| A7 | **Start boost:** the first 5 to 20 ms up to a few dB louder | punch on anything | about 0 | live |
| A8 | **Velocity map per recipe:** level range in dB, click level, pitch-fall depth, brightness, length | everything | 0 | live |
| A9 | **Variation:** small seeded differences per hit (pitch in cents, level, filter, burst gaps, metal phases). Seeded from the hit count, so an export is the same every time | hats, snares, claps | 0 | live |
| A10 | **Kit room:** one small stereo room per drum track (0.2 to 0.8 s, up to about 2.5 s for the cinematic kit, pre-delay, lows kept out); each recipe has a natural send, each pad a Room knob, the kit a Room amount and size | snares, claps, toms, cymbals, cinematic | fixed per drum track, about 3 to 5; nothing when the amount is 0 | live |
| A11 | **Width per recipe** (two noise sources, metal phases left and right) | claps, cymbals | +0.2 where used | live |
| A12 | **Kit Punch** (optional, only if wave 1 still sounds loose): one slow-attack compressor and a soft ceiling on the kit | whole kit | fixed, about 1 | live |
| A13 | **Fall-back: a drum hit rendered once with velocity layers** (`data/sounds.json` `make.from: "drum"` gets `layers` at 3 velocities; item 123's layer playing is reused) | only sounds over budget | 0 while playing; about 20 to 60 ms to make, about 0.5 to 2 MB each | rendered in the worker, kept in memory |

**Budget (to be confirmed by measuring):** kick about 1.5, snare about 2, clap about 2, hat about 2.5, crash about 3. Rule for the builder: no recipe over 4; a busy drum pattern on the voice count page no more than 3 times today's figure. Anything over goes to A13.

**New data files**

- `data/drumRecipes/` (the game's recipes, by family) and its loader. Empty of new sounds until the wiring step.
- `data/drumCandidates/` (see C0): the same recipe shape, read **only** by the audition page.
- New knobs: per pad `room` (a multiple of the recipe's own send, default 1); per kit `kit.room`, `kit.roomSize` (and `kit.punch` if A12 is built). Old songs get the defaults. The builder checks how item 61 added pad params (song format, net protocol) and does the same.

### B. The kits

**Size:** 12 kits, each 12 pads, from one palette of about 55 sounds. Built in 3 waves so Jon hears the direction before everything is made.

**Names** are ours and already in the kit list where possible. New names (Wood Room, Stone Hall) are proposals.

#### The palette (recipes in words; numbers are starting points)

Kicks
- `kick-main`: sine 50 Hz. Pitch falls 24 semitones in 6 ms (the click), then 7 more in 45 ms. Hold 15 ms, fade 280 ms. Tick: band of noise at 3.5 kHz, 4 ms, quiet. Light asymmetric saturation on the body only. Start boost 3 dB. Dry.
- `kick-boom`: long sub. Sine about 44 to 49 Hz, jump of 12 semitones over 8 ms, then sinks a few cents flat while it rings. Hold 60 ms, fade 1.2 to 2.5 s. Medium asymmetric saturation, then a lowpass near 4 kHz. Cuts itself. Knobs: Punch, Click, Glide.
- `kick-boom-short`: the same, 400 ms, harder clip, tuned up.
- `kick-punch`: house. Sine 52 Hz falling from about 300 Hz in 30 ms. Hold 20 ms, fade 260 ms. Knock: triangle 140 to 90 Hz, 40 ms. Tick: noise at 4 kHz, 6 ms, plus a pulse. Soft saturation. A trace of room.
- `kick-thud`: techno. Sine 48 Hz, falls 36 semitones in 18 ms, fade 380 ms, lowpassed, medium drive, low-mid knock at 180 Hz. Color knob = Rumble (send into a dark room).
- `kick-hard`: front: clean chirp 1.2 kHz to 200 Hz in 8 ms plus a tick. Tail: sine falling 24 semitones in 120 ms then held flat for about 320 ms, boosted near 700 Hz, hard clipped, boosted and clipped again, lowpass 9 kHz. Knobs: Drop, Tok, Crunch.
- `kick-dusty`: lo-fi. Soft sine 58 Hz, falls 10 semitones in 30 ms, fade 220 ms, lowpass 2.5 kHz, light grain, soft saturation, no top click, a thump at 120 Hz.
- `kick-break`: drum and bass. 60 Hz, falls 28 semitones in 15 ms, fade 160 ms, strong knock at 120 Hz, tick at 5 kHz, firm clip.
- `kick-deep`: cinematic. Two sines at 32 and 48 Hz, fall of 19 semitones in 60 ms, fade 3 s, a low noise thud of 150 ms, a lot of hall.
- `kick-room`: acoustic-style. Beater: noise at 3 kHz, 5 ms, plus a pulse. Skin: sine 62 Hz with a small fall, 220 ms, and a second tone at 1.59 times, 90 ms. Low thump. Room. Velocity moves the beater a lot.

Snares, rims, claps
- `snare-main`: shell: two sines 185 and 330 Hz with their own fades (110 and 70 ms) and a 3 semitone fall. Wires: noise 1.5 to 9 kHz whose top closes from 9 to 5 kHz over 80 ms, fade 180 ms. Crack: 3 ms of full noise plus a pulse. Light saturation. Room. Harder = brighter wires and more crack. Variation on.
- `snare-crack`: high and tight. Shell 240 and 410 Hz, 60 ms. Wires above 2.5 kHz, 120 ms. Strong crack.
- `snare-fat`: shell 165 and 290 Hz, 140 ms; wires; a quiet clap layered in; more room.
- `snare-dusty`: shell 175 and 300 Hz; wires lowpassed at 6 kHz; grain; saturated; 2 ms soft start; dark room.
- `snare-break`: shell 210 and 370 Hz with a 5 semitone fall; wires 2 to 10 kHz, 140 ms; a quiet ring at 520 Hz, 180 ms; medium drive.
- `snare-noise`: techno. Mostly a wide band of noise near 1.8 kHz, 150 ms, over a short 200 Hz body.
- `snare-wire`: acoustic-style. Shell at 190 Hz and its 1.59 and 2.14 tones (120, 80, 50 ms); stick pulse; wires 2 to 7 kHz starting 3 ms late; room; big velocity change; variation.
- `snare-hall`: cinematic. Low shell 140 and 250 Hz, 250 ms; wires 400 ms; hall.
- `snare-ghost`: `snare-break` soft and short, for ghost notes.
- `rim-stick`: two short tones (420 Hz for the wood, 1750 Hz), a 2 ms click, a tick at 2.5 kHz, a little room.
- `rim-shot`: a tight shell, a bright ring near 850 Hz for 90 ms, a strong crack.
- `clap-main`: 4 bursts about 11 ms apart with a little jitter, each fading in 8 ms; noise through two bands (near 1.2 and 2.4 kHz); tail 180 ms; room; some width.
- `clap-room`: 5 or 6 bursts, tail 450 ms, more room, wider.
- `clap-tight`: 3 bursts 8 ms apart, tail 90 ms, brighter.
- `clap-stack`: cinematic. 8 bursts at uneven gaps, hall.
- `snap`: one narrow burst near 2.3 kHz over a short 1750 Hz ping.

Hats, cymbals, bells (metal v2)
- `hat-closed`: high band above 7.5 kHz, 45 ms; middle band near 4.2 kHz, 25 ms, quieter; a little noise above 9 kHz; a 1 ms tick. Harder = longer and brighter. Variation. Cuts the open hat.
- `hat-open`: the same source; high band 380 ms, middle 180 ms; the tone falls a little as it rings.
- `hat-pedal`: a 70 ms "chick" with a 2 ms bump, band near 5 kHz, quieter. Cuts the open hat.
- `hat-tight`: 25 ms, above 9 kHz, nearly pure metal; cuts itself; made for rolls.
- `hat-dusty`: mostly noise near 6 kHz, grain, soft start.
- `hat-noise`: house. Noise above 8 kHz, 6 ms start, 60 ms.
- `crash`: three pairs on a low base; three bands (near 3.5 kHz for 2.4 s, above 7 kHz for 1.4 s, a low "gong" band near 900 Hz for 0.6 s, quiet); a 120 ms burst of noise for the strike; 8 ms start; wide; room.
- `crash-noise`: house and techno. Noise above 3 kHz, 1.2 s.
- `ride`: stick tick, two bell tones (about 700 ms), a quiet long metal wash near 5 kHz. Color = bell amount.
- `bell`: two FM tones at uneven ratios, the FM fading fast; 600 ms.
- `splash`: a short trashy crash, 600 ms, wider ratios, some drive.
- `swell`: noise and metal that grow and brighten, then stop; Decay sets the length.

Toms and percussion
- `tom-low`, `tom-mid`, `tom-high`: 82, 122, 175 Hz with a 4 semitone fall in 50 ms; a second tone at 1.59 times, short and quieter; stick tick at 3 kHz; 40 ms of skin noise; room.
- `tom-zap`: a pure sine falling 30 semitones in 120 ms.
- `drum-big`: cinematic low drum. 55 to 70 Hz with tones at 1.5 and 2.3 times, 900 ms, stick crack at 2 kHz, hall.
- `conga`, `bongo`: skin tone with a small fall, a second tone at 1.59, a slap of noise near 2.4 or 3.2 kHz; muted to open.
- `cowbell`: two band-limited squares (ratio about 1.48) through a bandpass, a short strike, then the ring.
- `clave`, `woodblock`: one short pure tone; a lower second tone for the wood block.
- `tambourine`: high metal and noise in 3 quick bursts, then the tail.
- `shaker`: noise above 6 to 8 kHz with a 12 to 18 ms start.
- `triangle`: two high uneven tones near 4.2 kHz, 900 ms.
- `tick`: 8 ms of noise near 3 kHz. `blip`: sine 900 to 500 Hz, 40 ms. `ping`: a short FM metal tone.
- `metal-hit`: cinematic. Low pairs, 2 s, hall.

Effects
- `riser` (as `swell`, up to 2 bars), `impact` (`kick-deep` plus a noise crash plus a sub drop), `sub-drop` (sine 80 to 30 Hz over 1.5 s), `stick-hit` (a wooden click in a hall).

#### The 12 kits (pad by pad)

Pad order: Kick, Snare, Clap, Rim, Closed hat, Open hat, Low tom, Mid tom, High tom, Cymbal, Bell, Shaker. A pad that plays something else gets a pad name.

| Kit (style, wave) | Kick | Snare | Clap | Rim | Closed hat | Open hat | Low tom | Mid tom | High tom | Cymbal | Bell | Shaker |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Init Kit** (all-round; what a new song gets; wave 1) | kick-main | snare-main | clap-main | rim-stick | hat-closed | hat-open | tom-low | tom-mid | tom-high | crash | bell | shaker |
| **Long Boom** (Trap; wave 1) | kick-boom | snare-crack | clap-main | snap | hat-tight | hat-open, short | kick-boom-short "High boom" (cuts and is cut by the kick) | kick-break "Knock" | blip "Perc" | crash | triangle | hat-tight tuned up, panned "Hat 2" |
| **Warehouse Four** (House; wave 1) | kick-punch | snare-fat, quieter | clap-room | rim-stick | hat-closed, bright | hat-open | conga low | conga high | tambourine | ride | cowbell | shaker |
| **Wood Room** (acoustic-style, replaces Acoustic Kit; wave 1 if question 1 says yes) | kick-room | snare-wire | rim-shot "Rimshot" | rim-stick "Sidestick" | hat-closed, softer and darker | hat-open | tom-low "Floor tom" | tom-mid | tom-high | crash | bell "Ride bell" | ride "Ride" |
| **Steel Night** (Techno; wave 2) | kick-thud | snare-noise | clap-main, darker | tick | hat-closed, short | hat-open | tom-low, tuned down | blip | ping | ride | clave | hat-noise "Shaker hat" |
| **Tape Haze** (Lo-fi; wave 2) | kick-dusty | snare-dusty | snap | rim-stick, dark | hat-dusty | hat-dusty, long | conga, dark | bongo, dark | tom-high, dark | ride, dark | bell, dark | shaker, dark |
| **Rapid Break** (Drum and bass; wave 2) | kick-break | snare-break | clap-tight, quiet | rim-shot | hat-closed, tight | hat-open, short | tom-low | snare-ghost "Ghost" | bongo | ride | crash | shaker |
| **Stone Hall** (Cinematic; wave 2) | kick-deep "Boom" | snare-hall | clap-stack | stick-hit | tick, soft | sub-drop "Sub drop" | drum-big low | drum-big mid | drum-big high | crash, low and long | impact "Impact" | riser "Riser" |
| **Crush Depot** (hard; wave 3) | kick-hard | snare-crack, driven | clap-tight, driven | rim-shot | hat-closed, driven | hat-open | tom-low, driven | tom-mid, driven | tom-high, driven | crash | kick-hard, short "Tok" | riser |
| **Tight Circuit** (old-machine style in our own voicing; wave 3) | kick-main, longer, no tick | snare-main, more tone, less wire | clap-main | rim-stick, high | hat-closed, all metal | hat-open, all metal | tom-zap low | tom-zap mid | tom-zap high | crash, all metal | cowbell | clave |
| **Soft Hands** (hand percussion; wave 3) | conga, an octave down "Low drum" | conga, slap | clap-main, soft | clave | shaker, short | tambourine | conga low | conga high | bongo | triangle | cowbell | woodblock |
| **Punch Box** (pop, clean and bright; wave 3) | kick-punch, tuned up | snare-fat | clap-room | snap | hat-closed | hat-open | tom-low | tom-mid | tom-high | crash | tambourine | shaker |

Kit-wide settings: Tape Haze gets kit Drive, a dark small room and is tuned down 1; Stone Hall gets the long hall; Wood Room gets room, pans like a real kit, and velocity to tone and length switched on; Long Boom, Steel Night and Crush Depot keep the kick dry.

**The other 9 old kit names** (Deep Cellar, Velvet Brush, Dust Tape, Iron Floor, Sugar Pop, Odd Garden, Laser Yard, Double Hats, Crate Corner) are mostly knob settings of the old basic pads (Crate Corner also uses the extra types). They will change by themselves when the basic drums change. Question 2 decides: remake them as settings of the new Init Kit, or move them to archive.

**Old drum types:** the 26 existing type ids keep their place in the list (songs store the number). The kept new sounds replace them in place (`snare` becomes `snare-main`, `boom` becomes `kick-boom`, and so on); sounds with no old type are added at the end. Old songs' drums change. Jon said that is fine.

### C. The audition page, and the Browser (item 144)

#### C0. Audition page (Jon, 2026-12-13: "make a sheet so i can see and play all the sounds before you put them in"). First build step.

- **Where:** `tools/drum-audition.html` with its code in `tools/drumaudition/`. `tools/` is in the public repository already, so after a push it opens from the GitHub Pages link, also on the phone.
- **What it reads:** `data/drumCandidates/index.json` (kits in order, wave, style, each kit's demo beat and tempo, the round number) and the files it names. The game never reads this folder.
- **Real engine:** the page loads the game's data, adds the candidates as extra drum types after the game's own (so old and new can sit on two pads of one hidden drum track), and plays through the real `Engine`. What Jon hears is what will ship.
- **Per kit (folded until tapped):** name, style, "Play demo beat" for New and, where a kit of that name exists, Old. Two bars at the style's tempo (trap 140, house 124, lo-fi 80, techno 132, drum and bass 174, cinematic 90: the tempos `tools/presetdemos/phrases.json` uses).
- **Per sound:** the pad it is for, its name, three play buttons (soft 0.35, medium 0.7, hard 1.0), a "x4" button (four quick hits, to hear rolls), the old sound next to it with the same buttons where one exists, and a mark: Keep / Redo / none, plus a note box.
- **Fair comparison:** old and new play at the same loudness by default (within 1 dB), with a switch for "as in the kit". Otherwise the louder one always wins.
- **Marks:** saved in the browser under one entry, `wavehouse.audition.v1` (a tool page's own entry, apart from the game's two). A sound has a revision number; when a builder redoes it the old mark is shown as "changed since your mark" and it counts as unmarked. "Copy my marks" puts plain text on the clipboard, one line per marked sound (`REDO  Long Boom / Snare / snare-crack r2 : too thin`). Phone and PC keep separate marks; the copied text is how they reach us.
- **Manners:** nothing plays until a tap (no sound engine is even started before it). A "Stop all" button stays on screen. `?mute=1` makes no sound at all. Big buttons, works at phone width and any PC window. No outside files.
- **For checks:** `window.GAME.debug.audition` (list, play, stop, measure, marks).
- **Rule:** no sound goes into a kit, the type list or the Browser before Jon has marked it Keep.

#### C1. Browser lists (item 144), after the marks

1. **Drum kits:** the 12 kits (plus whatever question 2 keeps), in style order, each with a style tag so the style filter (Trap, House, Lo-fi, Techno, Drum and bass, Cinematic) works on kits too. This touches the same files as item 143 (the filter row's look): give both to one builder.
2. **Drum hits:** rebuilt from the kept sounds, about 40 to 60 one-shots, under sub-heads (Kicks, Snares and claps, Hats and cymbals, Toms and percussion, Effects). Each is still `make.from: "drum"`.
3. **Sampler presets that use drums:** Boom Bass (now on `kick-boom`), Tight Hat (now on `hat-tight`); check they still do their job.
4. **Kit preview:** the short beat a click plays (`data/tuning.json` `preview.kit`) stays; suggestion, not planned: let a kit name its own preview beat.
5. Whether 144 also means the synth sounds: question 4.

### D. Pulling the recorded Acoustic Kit (nothing deleted)

One builder, in the wiring step, with `git mv` so history stays:

1. `data/samples/big-rusty-drums/` (51 FLAC files, `LICENSE.txt`, `CREDITS.txt`, kept together) to `archive/item123-acoustic-kit/samples/big-rusty-drums/`.
2. `tools/kitsamples/` (the converter) and `tools/enginecheck/kitsamplecheck.js` to `archive/item123-acoustic-kit/`; take its call out of `tools/enginecheck/page.js` (about lines 70 and 1679) and the file list in `tools/playcheck/page.js` (about line 536).
3. The 15 `ac-*` entries of `data/sounds.json` and the `acoustic-kit` entry of `data/presets.json`: saved as `archive/item123-acoustic-kit/sounds-ac.json` and `kit-acoustic.json`, then removed from the live files.
4. `lib/README.md` row for the samples: say they are archived and not loaded by the game. `ARCHITECTURE.md` "Added for item 123": add "pulled in item 145".
5. Old songs with the Acoustic Kit: a converter step drops pad sounds whose id starts with `ac-`, so those pads play their own (new) drum instead of silence. Proven on a recorded old song (`tools/oldsongs/`), as the project rule asks.
6. The engine's file loader (`engine/engine.js` `fromFiles`) and the velocity layer code stay for now: A13 reuses the layers. If A13 is never used, they are archived at the next tidy.
7. `reference/samples/big-rusty-drums/` (the download, not in git) stays where it is.

### E. Checks, and the listening pack

Numbers catch silence, clipping, cost and accidents. They do not prove a drum sounds good: only Jon's marks do.

**While the sounds are candidates (every round):**

| Check | Rule |
|---|---|
| Game unchanged | Every recorded fingerprint of the engine check passes untouched. This is what makes a push of the audition page safe. |
| Each sound at velocity 0.25, 0.5, 0.75, 1.0 | Not silent; peak under full scale at the default pad level; no steady offset (DC under 0.001); ends within its length (cymbals 5 s at most) |
| Velocity | Level rises with every step; 12 to 20 dB between 0.25 and 1.0 (today about 8); the bright part of snares, hats and toms rises too |
| Variation | Two hits in a row at the same velocity are not bit-identical where variation is on, and within 1 dB of each other |
| Same every time | Two renders of the same beat are bit-identical |
| Balance inside a kit (peak at full velocity against that kit's kick; my starting points) | snare -1, clap -2, toms -3, rim -5, percussion -6, crash -7, closed hat -8, bell -8, open hat -9, ride -10, shaker -10 dB, each within 2 dB |
| Kit loudness | The existing targets of `tools/enginecheck/audit.js` (kick -22.5, one-bar kit peak -5.5 dB, window 2). Every kit's demo beat within 1.5 dB of loudness of the others, so changing kit does not jump. Demo beat peak under -3 dB, never clipped. |
| WAV | Each kit's demo beat through the real Export WAV, measured again |
| Cost | Voice count page before and after: one hit, a busy pattern, the room. Against the budget in A. |
| Tells for builders who cannot hear | kick: fundamental 43 to 62 Hz, click energy 2 to 5 kHz only in the first 10 ms; snare: body 160 to 240 Hz, noise centre 3 to 6 kHz, 40 dB down within 150 to 300 ms; closed hat: nothing under 300 Hz, centre above 7 kHz, under 80 ms; clap: 3 to 6 separate peaks in the first 60 ms |

**After wiring:** first run every check and confirm that **only** drum prints fail; then record again: `tools/enginecheck/soundprint.recorded.json` (kits, direct and whole sound thread), `drumprint.recorded.json`, `oldsong.recorded.json`, `tools/oldsongs/recorded.json`, and the numbers in `audit.js`. The edit replay check and every other page must pass unchanged. Then the Fable final check.

**The listening pack is the audition page:** one page, a demo beat per kit, silent until tapped.

## 4. Build steps and who owns which files

One builder per set of files. Nobody but the manager touches `HANDOFF.md`, `STATUS.md`, `version.js`.

| Step | Who (suggested) | Owns | Done when |
|---|---|---|---|
| 0. Baseline | manager | nothing | Voice count drum figures and a green engine check written down |
| 1. Audition page (first, Jon's ask) | builder P, Opus medium | `tools/drum-audition.html`, `tools/drumaudition/*`, the shape of `data/drumCandidates/index.json` with 3 stand-in candidates made from today's drum types | Works muted and by tap; marks survive a reload; copied text is right; Stop all proven (no hit ringing after it); pictures at phone width and 1366 |
| 2. Layered voice (same time as 1) | builder E, Opus medium | `engine/dsp/drums.js`, new `engine/dsp/drumLayers.js`, new `engine/dsp/drumRoom.js`, `engine/sounds/builtin.js`, `data/tuning.json` (`engine.drums` only), `data/drumParams.json` (new knobs only, no types), `dataLoader.js`, `song/defs.js`, new `data/drumRecipes/`, `tools/voicecount/*`, new `tools/enginecheck/drumlayercheck.js` and its call in `tools/enginecheck/page.js`, its `ARCHITECTURE.md` section | In order: E0 the way for the page to add candidate types (small, first, so P is not blocked); E1 layers, fades, tick, velocity, variation, saturation (A1 to A4, A6 to A9); E2 metal v2 (A5); E3 room and width (A10, A11); cost measured; all old fingerprints untouched. A12 and A13 only if needed. |
| 3. Sounds, wave 1 (after E1 to E3) | two builders, Opus high, at the same time | **S1:** `data/drumCandidates/recipes-kicks.json`, `recipes-snares.json` (snares, rims, claps), `recipes-toms.json`, `kit-init.json`, `kit-long-boom.json`. **S2:** `recipes-metal.json` (hats, cymbals, bells), `recipes-perc.json`, `recipes-fx.json`, `kit-warehouse-four.json`, `kit-wood-room.json`. The recipe ids in section B are the contract between them. Neither edits the engine or the page. | The candidate checks in E pass; each has played its own kits on the page (muted run plus numbers) |
| 4. To Jon | manager | version, hand-off | A push so the page opens on the phone (game proven unchanged). Jon marks. Redo rounds go back to S1 and S2 with the same files. |
| 5. Waves 2 and 3 | S1, S2 | S1: kits Steel Night, Rapid Break, Crush Depot, Tight Circuit. S2: Tape Haze, Stone Hall, Soft Hands, Punch Box. Same recipe files as before. | As step 3, then step 4 again |
| 6. Wiring (alone, no other builder on these files) | builder W, Opus medium | `data/drumRecipes/*`, `data/drumParams.json` (types, knob names), `data/tuning.json`, `data/presets.json`, `data/sounds.json`, `song/convert.js`, `song/song.js` (format), `data/net.json` (protocol), `tools/oldsongs/*`, the recorded prints, section D's moves, `lib/README.md`, `ARCHITECTURE.md` | Kept sounds only; Acoustic Kit in archive; converter proven; prints recorded again after showing only drum prints failed |
| 7. Browser (144, with 143) | builder V, Opus high | `view/browserPane.js`, `view/soundList.js`, their styles; asks W for the style tag on kits | Kits filter by style; Drum hits under sub-heads; pictures |
| 8. Final | manager, Fable check | | Every check page, WAV of each kit, Fable final check, publish with Jon's yes |

Notes for the manager
- Steps 1 and 2 share no files. Step 3's two builders share no files. Steps 6 and 7 share none if W owns the data and `song/`, V owns `view/`.
- The push in step 4 puts inert engine code and a tools page on the live site. It needs a play-test number and a hand-off line like any publish, saying "the game's drums are unchanged".
- Sound builders cannot hear. Give them section 1, section B and the "tells" row, and tell them a redo note from Jon outranks every number.
- Wave 1 goes to Jon before wave 2 is started, in case the direction is wrong.

## 5. Questions for Jon (short)

1. **A real-kit style kit made by synthesis ("Wood Room").** It will sound like a good drum machine playing a real kit, not like a recording.
   - a) Try it in wave 1 (my pick: you can mark it Redo or drop it after hearing it)
   - b) Skip it: electronic kits only
   - c) Later, after the electronic kits are right
2. **The kit list.** Today 20 kits, most are knob settings of the same sounds.
   - a) 12 clear kits by style; the other old names go to archive (my pick)
   - b) Keep all 19 names, remade
   - c) 12 now, bring old names back one by one if you miss them
3. **Targets by ear.** Can you name a few drum sounds you love per style (from songs or packs you own)? We would only measure length, brightness and pitch as a target, never copy them.
   - a) Yes, I will send a list
   - b) No, make them and I will mark them (my pick if you are busy)
4. **Item 144, "the browser's sound presets".** I read it as:
   - a) Drum kits, drum hits, and the sampler presets that use drums (my reading)
   - b) Also redo the synth sounds per style
5. **New knobs on the drum panel.** The room needs an amount.
   - a) Add Room on each pad and Room amount and size on the kit (my pick)
   - b) Room built into the sounds, no new knobs

## Sources

Read by the local Researcher, quotes machine-checked:
- Sound on Sound, Synth Secrets (Gordon Reid, 2002): https://www.soundonsound.com/techniques/synthesizing-drums-bass-drum , https://www.soundonsound.com/techniques/practical-bass-drum-synthesis , https://www.soundonsound.com/techniques/synthesizing-drums-snare-drum , https://www.soundonsound.com/techniques/practical-snare-drum-synthesis , https://www.soundonsound.com/techniques/synthesizing-realistic-cymbals , https://www.soundonsound.com/techniques/practical-cymbal-synthesis

Read by WebSearch / WebFetch (tutorials and forum posts: starting points, not checked word for word):
- Hard kick: https://musicproductionwiki.com/articles/how-to-recreate-the-hardstyle-kick , https://blog.native-instruments.com/hardstyle-music , https://www.edmprod.com/how-to-make-hardstyle/
- Kick examples: https://musicradar.com/how-to/make-analogue-style-kick , https://www.soundonsound.com/node/4915523
- Clap: https://www.kvraudio.com/forum/viewtopic.php?p=8606994 , https://www.muzines.co.uk/articles/amdek-hand-clapper-kit/7822
- Metal: https://docs.cherryaudio.com/misfit-audio/transistor-808-hats , https://dafx14.fau.de/papers/dafx14_kurt_james_werner_a_physically_informed,_ci.pdf (found, not read)
- Processing: https://blog.landr.com/how-to-make-drums-slap , https://www.izotope.com/en/learn/layering-drums-benefits-pitfalls-and-techniques.html , https://www.musicradar.com/music-tech/drum-processing-techniques-drum-week

Not found: exact times for open and closed hats and exact clap filter values from a first-hand source. They are set by ear anyway.

## What this plan did and did not check

- Read: `CLAUDE.md`, `HANDOFF.md` (items 123, 144, 145, the 0.011 row), `engine/dsp/drums.js` (all), `engine/dsp/soundBank.js`, `engine/sounds/builtin.js`, `engine/sounds/maker.js`, the loader part of `engine/engine.js`, `data/drumParams.json`, `data/sounds.json`, the drum part of `data/tuning.json`, the kits and sampler presets of `data/presets.json`. The Browser and the check pages were mapped by the local Scout (its quotes were machine-checked; I did not open those files myself).
- Not done: no sound rendered, nothing listened to, no cost measured, no check page run. The way the audition page adds candidate types to the game's data (step E0) is a design, not tried.

## Jon's answers (2026-12-13)

1. Acoustic-style kit by synthesis (Wood Room): **skip it** (electronic kits only).
2. Kit list: "slim the list down to more modern genres". Manager's pick from that: **Init Kit, Long Boom (Trap), Warehouse Four (House), Steel Night (Techno), Tape Haze (Lo-fi), Rapid Break (Drum and bass), Stone Hall (Cinematic)**. Crush Depot, Tight Circuit, Soft Hands, Punch Box and the other old kit names go to the archive. Suggested to Jon, not planned: Drill, UK garage, hard/rawstyle.
3. Reference sounds: not asked; builders make them and Jon marks them on the audition page.
4. Item 144: drums only (drum kits, drum hits, presets that use drums).
5. Room: **no room knobs and no room**: "go quality dry sounds is what we need". The layered voice gets no drumRoom; every sound is dry. (Also his go to build.)

Waves: wave 1 = Init Kit, Long Boom, Warehouse Four; wave 2 = Steel Night, Tape Haze, Rapid Break, Stone Hall.

## Jon, later (2026-12-13): "we will keep our \"old\" sounds no matter what"

The current kits and drum sounds stay in the game unchanged. The new kits are ADDED next to them (new kit names at wiring time, e.g. "Long Boom 2" or new names), not swapped in. Nothing old goes to the archive, so old songs keep sounding the same and old fingerprints need no re-recording. Open: whether the recorded Acoustic Kit stays too (asked).

Jon: the recorded Acoustic Kit is **removed** (files moved to archive/item123-acoustic-kit/ at the wiring step, never deleted; old songs using ac-* pads fall back to the pad's own drum via a converter step, as in the plan).
