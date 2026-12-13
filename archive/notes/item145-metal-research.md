# Item 145, round 2: what makes a real crash and open hat (builder E, 2026-12-13)

Why this note: of Jon's 64 Redo marks in round 1, about 40 were metal sounds. He said the crashes and open hats "sound awful". The layered voice had one kind of metal: six band-limited square waves (summed or ring-modulated) through filters. That is the classic drum machine method, and it sounds like a drum machine. This note sums up what the sources say. The voice's new metal parts are built to it, and the engine check measures the sounds against the traits below, because the builders cannot hear.

## What the sources say

1. **A dense, fairly flat fog of inharmonic partials. No single tone stands out.** A real cymbal's spectrum is "a dense fog of enharmonic partials" with no dominant mode. The energy is spread fairly flat, and a crash still has energy far above 20 kHz. Curved shells cluster their partials densely in the mid range, which is what makes a cymbal sound like noise. They are still discrete partials, not noise: a snare's noise and a cymbal's partials sound different. (Sound on Sound, Synthesizing realistic cymbals and Analysing metallic percussion; Bilbao, Nonlinear shell vibration)
2. **The attack: a mid "ping" first, then the energy climbs into the highs.** The strike puts its energy in the mid frequencies, and within the first few milliseconds it moves up into the high modes. So the high part of the tail grows ("blooms") after the hit before it fades. Sound on Sound's working patch opens the tail's filter over about 200 ms, then closes it over about 3.7 s. (SOS)
3. **Linear modes alone sound like a bell.** A bank of independent sine modes gives "a bell-like tone, lacking in character, especially in the attack". In a real cymbal the modes interact at loud levels (it is nonlinear), and that interaction gives the crash its burst of high energy. So a modal bank is right for bells, triangles and the ride's bell. A crash or open hat needs something that spreads the energy, such as FM pairs, ring modulation, noise driving the modes, or saturation. (Bilbao; AES modal cymbal paper)
4. **Why the classic method sounds cheap.** Six square waves through bandpass filters have too few partials. Their spectrum stays the same for the whole hit, because the envelopes only change the level and not the filters. On top of that, plain squares fold back as grit. The better old method uses several pairs of square waves that frequency-modulate each other: they give a far denser, truly metallic spectrum. Moving filters, not just fades, are what make it sound alive. (SOS, Practical cymbal synthesis)
5. **FM pairs make a dense, wide spectrum.** One hard-driven FM pair (modulator near 1 kHz, carrier near 2.5 kHz) spreads its sidebands up to about 18 kHz. That gives a wide, flat partial spectrum with no noise source at all. Sound on Sound uses it as two paths: a mid ping (a band near 1 kHz, falling over about 0.2 s) and a louder high tail (a high-pass from about 2.6 kHz that opens over about 200 ms, then closes over about 3.7 s). Their verdict: recognisably a cymbal, as good as a good analogue drum machine, but not real. (SOS)
6. **Open and closed hat.** The two plates are clamped near the centre and choked against each other. A closed hat is a short burst. An open hat has the same stick attack, then a long high sizzle of a few hundred ms. Its body (under about 3 kHz) dies quickly, and the highs carry the tail. Both have almost nothing under about 300 Hz. (SOS, plus common practice; no first-hand numbers for open hats were found)

## What I build from this (the "traits" the check measures)

| Trait | How the voice makes it | How the check measures it |
|---|---|---|
| Dense, no single tone | A **modes** layer: a bank of up to 64 inharmonic resonators, spread densely (log spacing with jitter), driven by noise and a strike, so energy moves between nearby modes. Metal **fm**: three FM pairs of sines, a dense fog without fold-back. | Spectrum of 50 to 300 ms, 2 to 12 kHz: the loudest bin is no more than 22 dB above the median bin (a lone tone would stick out 30 dB or more). |
| Bloom | The wash layer fades in over tens of ms, and its high-pass filter moves (`cutHz` -> `toHz`). The FM index falls, so the mid ping dies first. | The share of energy above 6 kHz is higher in 60 to 200 ms than in the first 15 ms. |
| Highs carry the tail | Modes decay with `decayTilt` (above 1 = high modes ring longer); bands with their own fades. | Crash: at 1 s the energy above 5 kHz is at least as big a share as at 100 ms. Open hat: the share above 6 kHz in the tail (150 to 300 ms) is above 70 %. |
| Not a bell | Noise drive and ring / FM spreading on crash and hat recipes; pure modes only for bells and triangles. | As "dense". |
| Mono | Every layer is mono; the pad's Pan is the only placement. | Left equals right at centre pan. |

## Sources

- Sound on Sound, Synth Secrets: Synthesizing realistic cymbals, https://www.soundonsound.com/techniques/synthesizing-realistic-cymbals
- Sound on Sound, Synth Secrets: Practical cymbal synthesis, https://www.soundonsound.com/techniques/practical-cymbal-synthesis
- Sound on Sound, Synth Secrets: Analysing metallic percussion, https://www.soundonsound.com/techniques/analysing-metallic-percussion
- Stefan Bilbao, Nonlinear shell vibration: cymbals, https://www2.ph.ed.ac.uk/~sbilbao/cympage.html
- AES e-library paper on modal cymbal synthesis (up to 2,000 modes, each with its own damping; linear models fail on the crash attack), https://www.aes.org/e-lib/download.cfm/21925.pdf?ID=21925 (search snippet only)
- Physical modeling and sound synthesis of the hi-hat (Acoustical Science and Technology 44, 2023; two shells, stick collision), abstract only.
