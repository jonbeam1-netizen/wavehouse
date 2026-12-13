// The song as plain data: constants, the types, and makers for a new song, track and pattern.
// song/README.md says in plain words how a song is put together.
// This file runs on the page and inside the sound thread, so it touches no DOM, audio, clock,
// fetch, Math.random or Date, and imports nothing from outside song/.

import { soloPaths } from './routes.js';

/** The song format number. Bump it when the shape of the song changes.
 *  2: swing became an amount (0..1) with a share per track; notes got chance and repeat;
 *     patterns got rowSteps (a loop length per pitch / pad).
 *  3: placements got offsetSteps (a block trimmed from the left), a name and a colour of their
 *     own; the song got markers (named places on the timeline). Also in 3, all optional with a
 *     default that changes nothing: mod routes got curve, via and way; tracks got padNames (the
 *     names a player gave drum pads); many synth and drum params were added.
 *  4: the FL way. A pattern is one thing for the whole song and holds a part per instrument
 *     (pattern.parts, by track id); the song keeps the patterns in an order of its own
 *     (patternOrder); patterns got a colour. A placement sits on a free lane (placement.lane)
 *     instead of a track's row. The clip grid (track.slots) is gone. Songs of format 3 or older
 *     are not opened: there is no converter (song/validate.js songRefusal says why).
 *  5: the mixer the FL way. song.mixer holds the master (number 0) and the numbered mixer tracks
 *     (1..limits.mixerTracks), each with a name, colour, volume, pan, mute, solo and a fixed row
 *     of effect slots (limits.mixerSlots; a slot is null or one effect with a `mix` amount).
 *     song.master is gone: its volume and effects are mixer track 0. Every instrument got
 *     `mixer`, the number of the mixer track it plays into (0 = straight to the master).
 *     Songs of format 4 or older are not opened (no converter).
 *  6: the sampler. A third instrument kind, 'sampler' (one sound from the sound bank, shaped by
 *     its own params of data/samplerParams.json), naming its sound in `track.sound`; drum kits
 *     got `padSounds` (a pad may play a sound from the bank instead of its drum voice). Every
 *     track carries both fields (null and {} where its kind has no use for them). Songs of
 *     format 5 or older are not opened (no converter: Jon chose to start fresh again).
 *  7: players' own sounds. song.sounds is a table of the sound files players loaded, by id (the
 *     start of the SHA-256 of the sound's samples): { name, rate, channels, frames, bytes, hash }.
 *     A SoundRef may be { kind: 'file', id } naming an entry of it. The samples are never in the
 *     song: they live beside it (soundShelf.js) and travel as their own messages (net/README.md).
 *     Songs of format 6 or older were not opened at first; since item 49 they are converted when
 *     they are opened (song/convert.js, one step per format).
 *  8: mixer routes. Every mixer track got `routes`: a list of { to, amount } naming the mixer
 *     tracks its sound goes into (0 = the master) and how much (0..1). A numbered track starts with
 *     one route, into the master at 1; the master's list is always empty. No loops (song/routes.js).
 *     Songs of format 7 are converted (each numbered track: one route into the master at 1, which
 *     is where every mixer track went before, so they sound the same).
 *  9: the pan law and more values per note. The song got `panLaw`: 'old' (the balance used up to
 *     format 8: the middle is 3 dB louder than a sound turned fully to one side) or 'even' (equal
 *     loudness wherever a sound is turned: the usual sine / cosine law, lifted so the middle stays
 *     exactly as loud as before). A new song is 'even'; a converted older song is 'old', so it
 *     sounds the same. Every note got `pan` (-1..1, 0 = the middle), `release` (0.25..4, how
 *     long its release lasts compared to the instrument's own, 1 = the same) and `slide` (0..1000
 *     ms: the note starts at the pitch of the note before it on that instrument and glides to its
 *     own in that time; 0 = no slide). Songs of format 8 are converted (song/convert.js).
 * 10: automation (item 58). The song got `autos`: automation clips by id, each a line drawn over a
 *     length of time that moves one knob or fader while the song plays (song/auto.js). A clip is put
 *     on the playlist as ordinary blocks: a placement's `patternId` names a pattern OR a clip (an id
 *     is never both). Songs of format 9 are converted (an empty `autos`: nothing moves, so they
 *     sound the same).
 * 11: the arpeggiator (item 69). Every instrument got `arp`: its arpeggiator's settings, one number
 *     per param of Defs.arp (data/arp.json: Direction, Time, Gate, Range, Repeat, Slide, Chord;
 *     choices by their place in the list). Direction 0 = Off. Synths and samplers play it; a drum
 *     kit keeps it at its defaults (the arpSet edit refuses a kit). Songs of format 10 are
 *     converted (every instrument's arp Off: they sound the same).
 * 12: item 78. Every instrument got `preset` { id, name }: the sound it was given last (a preset,
 *     Random, a dropped sound), so every player in a room sees the same name ('' = not known: the
 *     screens say "Sound"). Solo is no longer part of the song: each player solos for themselves
 *     (mute still counts for everyone). The `solo` fields stay in the song and in the edits (the
 *     sound thread reads them) but the game never sets them in the shared song. Songs of format 11
 *     are converted: every preset '' and every solo off (they sound the same, unless a solo was on).
 * 13: batch 5b. Every synth got `curves`: one drawn curve per entry of Defs.synth.curves
 *     (data/synthParams.json: the velocity curve and the note curve), the same shape as an LFO's.
 *     They shape the mod sources "Velocity (curve)" and "Note (curve)"; nothing else reads them.
 *     Drums and samplers have `curves: []`. Songs of format 12 are converted: every synth gets the
 *     data's straight lines (they sound the same: no route of an older song uses those sources).
 * 14: batch 4 (item 17 E). The song got `lanes`: what a playlist lane holds of its own, by the
 *     lane's number ("0" is "Track 1"). Only a lane that differs from the start is listed; today a
 *     lane has one thing, `muted`. A muted lane's blocks do not play (patterns and automation clips
 *     alike), and in the top-plays-first rule of item 73 they count as not there. Mute travels to
 *     friends like every edit (laneSet). Songs of format 13 are converted: `lanes: {}` (nothing
 *     muted: they sound the same).
 * 15: the last FL playlist bits. A block got `muted` (FL's mute tool: a muted block does not play,
 *     patterns and automation clips alike, and counts as not there in item 73's rule), and a lane
 *     in song.lanes may now also hold its own `name` ('' = "Track N") and `color` (-1 = none,
 *     0..11). Songs of format 14 are converted: every block `muted: false`, lanes as they were
 *     (they sound the same).
 * 16: per-step pitch and note mute (items 108 and 110). Every note got `semis` (whole, -24..24, 0 =
 *     none: it plays that many semitones up or down; a synth or sampler note plays pitch + semis, a
 *     drum hit tunes its pad by it; the sequencer's Pitch lane draws it) and `mute` (a boolean: a
 *     muted note is kept, drawn grey and never played; the piano roll's Mute tool). Songs of format
 *     15 are converted: every note `semis: 0, mute: false` (they sound the same).
 * 17: effect sound versions (item 118). An effect may hold a hidden param "gen" (its sound
 *     version: 1 = the sound of play-test 0.007 and older, 2 = item 118's refined sound; today only
 *     the distortion has it, data/effectParams.json). A new effect gets 2. Songs of format 16 are
 *     converted: every effect gets gen 1 (they sound the same, bit for bit).
 * 18: a pattern length set by hand (item 126). Every pattern got `fixedSteps`: null = Auto (as long
 *     as what is in it, whole bars, item 66), else the length the player dragged the sequencer's end
 *     handle to (whole 16th steps, 1..1024): the pattern is exactly that long whatever is in it
 *     (lengthSteps follows it through patternFit; notes past the end do not play). Songs of format
 *     17 are converted: every pattern `fixedSteps: null`, its lengthSteps kept (they sound the same).
 * 19: envelopes and LFOs closer to what sound designers know (item 134). New synth params (all
 *     plain params, none a mod target): an LFO's longer Length list (grown at its end only), Bar
 *     lock (anchor), Direction, Loop from (loopStart, Envelope mode), Delay and Rise as note lengths
 *     (delayBeats, riseBeats, used while the hidden beatTimes is on); an envelope's Tempo switch
 *     (sync) with its four stage times as note lengths, and Restart in legato (retrig). A synth may
 *     hold `macroNames` {macroId: name} (left out = no names; the macroName edit). Songs of format
 *     18 are converted: every synth gets the new params at the values that change nothing, its LFOs'
 *     beatTimes off (Delay and Rise stay in milliseconds), so they sound the same bit for bit.
 * 20: blocks at finer places (item 96: the playlist's part-step and triplet snaps). A block may
 *     carry `startFine`, `lengthFine` and `offsetFine`: whole ticks 0..23 past its startStep,
 *     lengthSteps and offsetSteps (24 ticks to a step; left out = 0, and kept left out while 0), so
 *     it can start, end and be trimmed on a 1/6, 1/4, 1/3 or 1/2 step or a 1/6 or 1/3 beat. Songs
 *     of format 19 are converted: nothing changes (no block of theirs is fine; a stray fine field is
 *     dropped), so they sound the same bit for bit.
 * 21: own drums (item 145). New drum types at the end of the Drum list: the layered sounds of the
 *     new kits (data/drumRecipes/), so a pad's Drum value may be up to the new last type. The
 *     recorded Acoustic Kit (item 123) is gone: songs of format 20 are converted, a pad (or sampler)
 *     on one of its sounds (builtin "ac-*") plays its own drum (no sound) again; every other song
 *     sounds the same bit for bit.
 * 22: sixteen pads, regrouped (item 149). The drum machine has 16 pads, related sounds side by side:
 *     Kick, Kick 2, Snare, Snare 2, Clap, Rim, Closed hat, Shaker, Open hat, Low, Mid and High tom,
 *     Crash, Ride, Perc 1, Perc 2 (data/drumParams.json "pads"). A pad keeps its id, so its knobs,
 *     name and sound (all kept by pad id) stay with it; only its place, and so its notes' pitch,
 *     moved. The four new pads (kick2, snare2, cymbal2, perc2) start on their own drums. The drum
 *     type numbers did not move. Songs of format 21 are converted: every drum note and drum row
 *     length moves to its pad's new pitch, so the same pads play the same hits. */
export const FORMAT = 22;

/** The oldest song format cleanSong opens. Older songs (formats 1 to 21) are converted first by
 *  song/convert.js when the game opens them (openAnySong in validate.js). */
export const OLDEST_FORMAT = 22;

/** The instrument kinds. 'synth' and 'sampler' play keys (pitch 0..127); 'drums' plays pads. */
export const TRACK_KINDS = Object.freeze(['synth', 'drums', 'sampler']);

/** The kinds of sound a SoundRef may name: a built-in sound of data/sounds.json, or a player's own
 *  sound file listed in song.sounds (song format 7). */
export const SOUND_KINDS = Object.freeze(['builtin', 'file']);

/** How many hex digits of a file sound's SHA-256 make its id (128 bits: two different sounds never
 *  share one in practice). */
export const SOUND_ID_LENGTH = 32;

/** The highest sample rate a file sound keeps (higher ones are resampled down to it when loaded). */
export const SOUND_MAX_RATE = 48000;

/** The lowest sample rate a file sound may have. */
export const SOUND_MIN_RATE = 8000;

/** Used when the defs give no mixer counts (createSong without defs). */
export const MIXER_FALLBACK = Object.freeze({ tracks: 16, slots: 10 });

/** Ticks in one step (a 16th note). 96 ticks to a quarter note. */
export const TICKS_PER_STEP = 24;

/** Steps in one bar (4/4 only for now). */
export const STEPS_PER_BAR = 16;

/** A drum note's pitch is this plus the pad index. */
export const DRUM_BASE_PITCH = 36;

/** Track colours are indexes 0..TRACK_COLORS-1 into the view's palette. */
export const TRACK_COLORS = 12;

/** Longest pattern, in steps (64 bars). A guard so a bad edit cannot make a huge loop. */
export const MAX_PATTERN_STEPS = 64 * STEPS_PER_BAR;

/** Latest step a placement may start on or last, in steps (1000 bars). */
export const MAX_SONG_STEPS = 1000 * STEPS_PER_BAR;

/** Most placements on the timeline (not in the limits file yet). */
export const MAX_PLACEMENTS = 4096;

/** Most markers on the timeline. */
export const MAX_MARKERS = 256;

/** The pan laws a song may use (song format 9): 'old' is the balance of formats 1 to 8 (a side is
 *  turned down as the pan goes the other way, the middle is 3 dB louder than a sound turned fully
 *  to one side); 'even' keeps the loudness even wherever a sound is turned (panGainLeft). */
export const PAN_LAWS = Object.freeze(['old', 'even']);

/** Most points in one drawn LFO shape. */
export const MAX_LFO_POINTS = 64;

/** Most edits inside one batch. */
export const MAX_BATCH = 4096;

/** Longest name (song, track, pattern). Longer names are cut. */
export const MAX_NAME_LENGTH = 64;

/** Longest id string. */
export const MAX_ID_LENGTH = 64;

/** Range of a few song and track numbers, kept in one place for edits.js and the views. */
export const RANGES = Object.freeze({
  swing: Object.freeze({ min: 0, max: 1 }),
  trackSwing: Object.freeze({ min: 0, max: 1 }),
  chance: Object.freeze({ min: 0, max: 1 }),
  repeat: Object.freeze({ min: 1, max: 4 }),
  /** a note's own pan (song format 9) */
  notePan: Object.freeze({ min: -1, max: 1 }),
  /** a note's release, times the instrument's own release time (song format 9) */
  release: Object.freeze({ min: 0.25, max: 4 }),
  /** a note's slide from the note before it, in ms (song format 9; 0 = no slide) */
  slide: Object.freeze({ min: 0, max: 1000 }),
  /** a note's own pitch offset in semitones (song format 16; whole; 0 = none) */
  semis: Object.freeze({ min: -24, max: 24 }),
  masterVolume: Object.freeze({ min: 0, max: 1.5 }),
  volume: Object.freeze({ min: 0, max: 1.5 }),
  pan: Object.freeze({ min: -1, max: 1 }),
  vel: Object.freeze({ min: 0, max: 1 }),
  pitch: Object.freeze({ min: 0, max: 127 }),
  amount: Object.freeze({ min: -1, max: 1 }),
});

/** Default values for a new song and track. */
export const DEFAULTS = Object.freeze({
  songName: 'New song',
  bpm: 120,
  swing: 0,
  masterVolume: 1,
  trackVolume: 0.8,
  patternSteps: 16,
  noteVel: 0.8,
  trackSwing: 1,
  noteChance: 1,
  noteRepeat: 1,
  /** song format 9: a note in the middle, with the instrument's own release, and no slide */
  notePan: 0,
  noteRelease: 1,
  noteSlide: 0,
  /** song format 16: a note plays at its own pitch, and plays */
  noteSemis: 0,
  noteMute: false,
  /** song format 9: a new song keeps the loudness even when a sound is panned */
  panLaw: 'even',
  /** what a song converted from format 8 or older keeps: the balance it was made with */
  oldPanLaw: 'old',
  placementOffset: 0,
  placementName: '',
  placementColor: -1,
  /** song format 15: a new block plays */
  placementMuted: false,
  /** song format 15: a lane's own name ('' = "Track N") and colour (-1 = none) */
  laneName: '',
  laneColor: -1,
  patternName: '',
  patternColor: -1,
  markerName: '',
  /** a new mixer track's fader (1 = as loud as what comes in) */
  mixerVolume: 1,
  /** a new instrument plays into the master until it is given a mixer track */
  trackMixer: 0,
  /** how much of an effect in a mixer slot is heard (1 = all of it) */
  slotMix: 1,
  /** how much a new route sends into its mixer track (1 = all of it); a numbered mixer track starts
   *  with one route, into the master (song format 8) */
  routeAmount: 1,
});

// ---------------------------------------------------------------------------
// Types (JSDoc only). These match ARCHITECTURE.md.

/**
 * @typedef {Object} ParamDef
 * @property {string} id
 * @property {string} name
 * @property {string} group
 * @property {'number'|'choice'|'toggle'} kind
 * @property {number} min
 * @property {number} max
 * @property {number} default
 * @property {'lin'|'exp'} curve
 * @property {''|'%'|'Hz'|'ms'|'s'|'dB'|'st'|'ct'|'x'} unit
 * @property {string[]} [choices]
 * @property {number} [step]   number params only: values snap to this step in the controls (1 = whole numbers)
 * @property {number} [missing] item 118: the value a stored effect that lacks this param gets (else default);
 *                              item 134: the same for a stored synth (any kind of param)
 * @property {boolean} [hide]   item 118: no control shows it (an effect's sound version, "gen")
 * @property {boolean} mod
 */

/**
 * A drum a pad can play.
 * @typedef {Object} DrumType
 * @property {string} id
 * @property {string} name
 * @property {string} icon   the symbol it shows (view/drumIcons.js)
 * @property {string} kind   item 146: the kind of sound (an id of data/sounds.json "kinds", e.g. 'kicks'),
 *                           '' when its data names none; the pad's Drum picker lists it under that kind
 * @property {string} style  item 146: the style it belongs to (an id of drumParams "styles": a kit
 *                           style such as 'Trap', or 'old' for the types of data/drumParams.json)
 */

/**
 * @typedef {Object} IdName
 * @property {string} id
 * @property {string} name
 */

/**
 * @typedef {Object} Preset
 * @property {string} id
 * @property {string} name
 * @property {string} kind
 * @property {string} tag
 * @property {Object<string, number>} params
 * @property {Mod[]} [mods]
 * @property {LfoShape[]} [lfos]
 * @property {LfoShape[]} [curves]                  synth: its drawn velocity and note curves (format 13)
 * @property {Object<string, string>} [padNames]   drum kits: names for pads, by pad id
 * @property {Object<string, string>} [macroNames] synth: names for macros, by macro id (item 134)
 * @property {Object<string, SoundRef>} [padSounds] drum kits: pads that play a bank sound, by pad id
 * @property {SoundRef} [sound]                     samplers: the sound the preset is built on
 * @property {string} [genre]                       item 81: the style of the preset pack it came from (a Defs.presets.genres id)
 * @property {string} [genreName]                   item 81: that style's name as shown ("Lo-fi")
 * @property {'old'} [shelf]                        item 149: a drum kit listed under "Older kits"
 * @property {string} [style]                        item 149: a drum kit's style ("Trap")
 * @property {string[]} [was]                        item 149: kit ids taken out of the list that now mean this kit
 */

/**
 * @typedef {Object} EffectTypeDef
 * @property {string} name
 * @property {string} short   a short name for small places (a mixer strip); the name when the data gives none
 * @property {ParamDef[]} params
 * @property {Object<string, ParamDef>} byId
 */

/**
 * @typedef {Object} Limits
 * @property {number} maxTracks
 * @property {number} maxPatterns
 * @property {number} maxNotesPerPattern   most notes one instrument may have inside one pattern
 * @property {number} maxLanes             how many lanes the playlist has (a placement's lane is 0..maxLanes-1)
 * @property {number} maxEffects          most effects in an instrument's own list
 * @property {number} mixerTracks         the numbered mixer tracks (1..mixerTracks); the master is number 0
 * @property {number} mixerSlots          effect slots on every mixer track and on the master
 * @property {number} bpmMin
 * @property {number} bpmMax
 * @property {number} swingMaxSteps   how late (in steps) full swing makes an off 16th
 * @property {number} maxSoundSeconds      the longest one sound file may be
 * @property {number} maxSoundBytes        the most PCM bytes one sound file may have
 * @property {number} maxSounds            how many sound files one song may hold
 * @property {number} maxSoundsTotalBytes  the most PCM bytes all sound files of one song may have together
 * @property {number} maxAutoClips         how many automation clips one song may hold (song format 10)
 * @property {number} maxAutoPoints        how many points one automation clip may have
 */

/**
 * A drawn curve of the synth (format 13, data/synthParams.json "curves"): what it shapes and the
 * mod source that gives the shaped value.
 * @typedef {Object} CurveDef
 * @property {string} id       'vel' or 'note'
 * @property {string} name     shown over its editor
 * @property {string} source   the mod source id it feeds ('velc', 'notec')
 * @property {string} input    what goes in across: 'vel' (0..1) or 'note' (0..127 as 0..1)
 * @property {LfoPoint[]} points  its starting shape
 * @property {string} short    the name on its handle beside the editor
 * @property {string} low      words under its editor: at the left, across, at the right
 * @property {string} across
 * @property {string} high
 * @property {string} reset    the words of its button that makes it straight again
 */

/**
 * @typedef {Object} Defs
 * @property {{ params: ParamDef[], byId: Object<string, ParamDef>, sources: IdName[], wavetables: IdName[],
 *              lfoCount: number, macroCount: number, maxMods: number, curves: CurveDef[] }} synth
 * @property {{ pads: IdName[], ownTypes: number, types: DrumType[], families: {name: string, items: number[]}[], styles: IdName[], params: ParamDef[], byId: Object<string, ParamDef> }} drums
 *           types: every drum a pad can play (a pad's "type" param is an index into it: the 12 own
 *           drums first, then the extra types of item 61); ownTypes: how many own drums come first
 *           (12; item 149: the pads were regrouped and grew to 16, the type list did not move);
 *           families: the types by family (indexes); styles (item 146): the styles the Drum
 *           picker groups the types by, in its order (data/drumParams.json "styles")
 * @property {{ params: ParamDef[], byId: Object<string, ParamDef>, filterTypes: number[], defaultSound: string }} sampler
 * @property {{ list: SoundDef[], byId: Object<string, SoundDef>, kinds: {id: string, name: string}[] }} sounds   the built-in sounds (data/sounds.json; kinds: the Drum hits headings)
 * @property {{ types: Object<string, EffectTypeDef>, masterLimiter: {on: ParamDef, ceiling: ParamDef} }} effects
 *           masterLimiter: the master's safety limiter switch and ceiling knob (mixer track 0's
 *           `limiter` and `ceiling`, item 62)
 * @property {Limits} limits
 * @property {{ synth: Preset[], drums: Preset[], sampler: Preset[], genres: {id: string, name: string, short?: string}[] }} presets
 *           genres: the styles of the preset packs (item 81, data/presetPacks/), in their order
 * @property {ArpDefs} arp   the arpeggiator (item 69, data/arp.json)
 */

/**
 * The arpeggiator's Defs (song/defs.js buildArpDefs).
 * @typedef {Object} ArpDefs
 * @property {ParamDef[]} params              Direction (mode), Time, Gate, Range, Repeat, Slide, Chord
 * @property {Object<string, ParamDef>} byId
 * @property {number[]} times                 the step length (in 16ths) of each Time choice
 * @property {number[][]} chords              the semitones of each Chord choice; [0] = Auto = []
 */

/**
 * A built-in sound of the sound bank, as data/sounds.json lists it. `make` says how every PC makes
 * it from our own drum machine or synth (engine/sounds/builtin.js).
 * @typedef {Object} SoundDef
 * @property {string} id
 * @property {string} name
 * @property {string} group
 * @property {string} kind   its heading in the Browser's Drum hits list (item 150; '' = none)
 * @property {string} style  item 144: the style it belongs to (an id of drumParams "styles": a new kit's
 *                          drum hits); '' for the sounds of data/sounds.json itself ("Older sounds")
 * @property {boolean} browserOnly   item 144: listed in the Browser only, not in the sampler's sound list
 *                          (the new kits' 254 drum hits); it works everywhere a built-in sound does
 * @property {number} root   the key it was made at
 * @property {Object} make
 */

/**
 * Which sound a sampler (or a kit pad) plays: a sound of the sound bank. kind 'builtin' = a sound
 * of data/sounds.json by its id; kind 'file' = a player's own sound file, by its id in song.sounds.
 * @typedef {Object} SoundRef
 * @property {'builtin'|'file'} kind
 * @property {string} id
 */

/**
 * A player's own sound file in the song's table (song.sounds[id]). Only what the sound is, never its
 * samples: those are 16-bit PCM, `channels` interleaved, `frames` long, `bytes` = frames * channels * 2,
 * and `hash` is the SHA-256 (64 hex digits) of the sound's canonical bytes (soundShelf.js), whose
 * first SOUND_ID_LENGTH digits are the id.
 * @typedef {Object} SoundEntry
 * @property {string} name      what the player called it (the file name at first), up to 64 characters
 * @property {number} rate      samples a second, SOUND_MIN_RATE..SOUND_MAX_RATE, whole
 * @property {number} channels  1 or 2
 * @property {number} frames    whole, at least 1
 * @property {number} bytes     frames * channels * 2
 * @property {string} hash      64 lower-case hex digits
 */

/**
 * @typedef {Object} Mod
 * @property {string} id
 * @property {string} source
 * @property {string} target   a synth param id with mod: true
 * @property {number} amount   -1..1
 * @property {number} curve    -1..1, bends the source before it is used (0 = as it is)
 * @property {string} via      a second source id whose value scales this route, or '' for none
 * @property {''|'one'|'two'} way   '' = the way the source gives it; 'one' = only one way from the
 *                             knob's place; 'two' = both ways around it
 * @property {boolean} on      false = switched off: kept with all its settings, but it moves nothing
 *                             (batch 5a, item 28 I; left out = on, inside song format 13)
 */

/**
 * @typedef {Object} LfoPoint
 * @property {number} x       0..1
 * @property {number} y       0..1
 * @property {number} curve   -1..1
 */

/**
 * @typedef {Object} LfoShape
 * @property {LfoPoint[]} points   sorted by x, first x = 0, last x = 1
 */

/**
 * @typedef {Object} Effect
 * @property {string} id
 * @property {string} type
 * @property {boolean} on
 * @property {Object<string, number>} params
 * @property {string} link   a track id or '' (only 'pump' uses it: '' = pump with the beat, a track id = duck under that track)
 */

/**
 * An effect in a mixer slot. Like an instrument's effect, plus `mix`. Its link names another
 * mixer track by number, as a string ('1'..'16'), or '' (a pump: with the beat; a compressor:
 * its own sound).
 * @typedef {Object} SlotEffect
 * @property {string} id
 * @property {string} type
 * @property {boolean} on
 * @property {number} mix     0..1, how much of the effect is heard (1 = all of it, 0 = the same as off)
 * @property {Object<string, number>} params
 * @property {string} link
 */

/**
 * A mixer track: the master (number 0) or a numbered one. The sound runs through the slots from
 * the first to the last (gaps are fine), then the fader and the pan.
 * @typedef {Object} MixerTrack
 * @property {string} name      '' = shown as "Master" or its number
 * @property {number} color     -1 = the default colour, else 0..11
 * @property {number} volume    0..1.5
 * @property {number} pan       -1..1
 * @property {boolean} mute
 * @property {boolean} solo     always false on the master
 * @property {(SlotEffect|null)[]} slots   always limits.mixerSlots long; null = an empty slot
 * @property {boolean} [limiter]  the master only (item 62): false = its safety limiter is off; left
 *                              out = on (a song keeps it only when it is off)
 * @property {number} [ceiling]  the master only (item 62): the safety limiter's ceiling in dB; left out
 *                              = the default (tuning.json engine.limiter's own ceiling, exactly)
 * @property {Route[]} routes   where its sound goes, in the order of `to` (song format 8; song/routes.js):
 *                              a numbered track starts with [{ to: 0, amount: 1 }] (into the master);
 *                              [] = it reaches nothing (silent); the master's list is always []
 */

/**
 * A route of a numbered mixer track (song format 8).
 * @typedef {import('./routes.js').Route} Route
 */

/**
 * @typedef {Object} Note
 * @property {string} id
 * @property {number} start    ticks from the pattern start
 * @property {number} length   ticks, at least 1
 * @property {number} pitch    0..127 (drums: DRUM_BASE_PITCH + pad index)
 * @property {number} vel      0..1
 * @property {number} chance   0..1, how often the note plays (1 = always)
 * @property {number} repeat   1..4, how many times it is hit, evenly spaced inside one step (a roll)
 * @property {number} pan      -1..1, the note's own pan on top of its instrument's (0 = the middle; format 9)
 * @property {number} release  0.25..4, its release time times the instrument's own (1 = the same; format 9)
 * @property {number} slide    0..1000 ms: it starts at the pitch of the note before it on its instrument and
 *                             glides to its own in that time (0 = no slide; synth and sampler; format 9)
 * @property {number} semis    -24..24 whole: it plays that many semitones up or down (0 = none; format 16)
 * @property {boolean} mute    a muted note is kept but never played (format 16)
 */

/**
 * What one instrument plays inside a pattern. A part is only kept while it holds something: an
 * instrument with no notes and no row lengths in a pattern has no part there at all.
 * @typedef {Object} Part
 * @property {Object<string, Note>} notes        by note id (ids only need to be different inside one part)
 * @property {Object<string, number>} rowSteps   pitch -> loop length in steps of that row (pad or key);
 *                                               a pitch that is not in it loops with the pattern
 */

/**
 * A pattern: one thing for the whole song, holding every instrument. It may be empty.
 * @typedef {Object} Pattern
 * @property {string} id
 * @property {string} name          '' = shown as "Pattern N" by its place in song.patternOrder
 * @property {number} color         -1 = the default colour, else 0..11
 * @property {number} lengthSteps   how long it is now, in 16th steps (what the engine plays)
 * @property {number|null} fixedSteps   item 126 (format 18): the length set by hand (16th steps), or
 *                                  null = Auto: lengthSteps is what is in it (patternFit)
 * @property {Object<string, Part>} parts   by track id; only instruments that have something in it
 */

/**
 * One instrument's part of a pattern together with the pattern's own id, name and length: what
 * the screens and helpers work with when they look at one instrument inside one pattern
 * (partView makes it). `notes` and `rowSteps` are the song's own objects when the part exists
 * (read only!), and empty ones when the instrument has nothing in the pattern yet.
 * @typedef {Object} PartView
 * @property {string} id            the pattern's id
 * @property {string} trackId
 * @property {string} name          the pattern's name
 * @property {number} lengthSteps   the pattern's length
 * @property {Object<string, Note>} notes
 * @property {Object<string, number>} rowSteps
 * @property {boolean} exists       false when the instrument has no part in the pattern
 */

/**
 * A block on the playlist. Any pattern can sit on any lane; a block plays every instrument that
 * has notes in its pattern. Since song format 10 a block may instead play an automation clip:
 * then `patternId` names a clip of song.autos (song/auto.js), and the rest means the same.
 * @typedef {Object} Placement
 * @property {string} id
 * @property {string} patternId     a pattern's id, or an automation clip's id (format 10)
 * @property {number} lane          whole, 0..limits.maxLanes-1: the playlist row the block sits on.
 *                                  What a lane holds of its own (mute, format 14; name and colour,
 *                                  format 15) is in song.lanes.
 * @property {number} startStep
 * @property {number} lengthSteps   longer than the pattern = it repeats; shorter = it plays only that part
 * @property {number} offsetSteps   whole, 0..MAX_PATTERN_STEPS-1: the step of the pattern the block starts
 *                                  playing from (a block trimmed from the left); the pattern still loops
 *                                  at its own length inside the block
 * @property {string} name          '' = show the pattern's number or name
 * @property {number} color         -1 = the pattern's colour, else 0..11
 * @property {boolean} muted        song format 15: the block does not play (FL's mute tool); drawn grey
 * @property {number} [startFine]   song format 20 (item 96): whole ticks 0..23 past startStep (left out = 0)
 * @property {number} [lengthFine]  song format 20: whole ticks 0..23 past lengthSteps (left out = 0)
 * @property {number} [offsetFine]  song format 20: whole ticks 0..23 past offsetSteps (left out = 0)
 *                                  Read a block's place with placeStart / placeEnd / placeOffset (steps,
 *                                  with fractions) or their Ticks twins, never the step fields alone.
 */

/**
 * A named place on the timeline.
 * @typedef {Object} Marker
 * @property {string} id
 * @property {number} step   whole, 0..MAX_SONG_STEPS
 * @property {string} name
 */

/**
 * @typedef {Object} Track
 * @property {string} id
 * @property {string} name
 * @property {'synth'|'drums'|'sampler'} kind
 * @property {number} color    0..11
 * @property {number} volume   0..1.5
 * @property {number} pan      -1..1
 * @property {boolean} mute
 * @property {boolean} solo
 * @property {number} swing    0..1, how much of the song's swing this track takes (1 = all of it)
 * @property {number} mixer    the mixer track it plays into: 0 = the master, 1..limits.mixerTracks
 * @property {Object<string, number>} params   every param of its kind, always complete
 * @property {Mod[]} mods                      synth only
 * @property {LfoShape[]} lfos                 synth only, Defs.synth.lfoCount of them
 * @property {LfoShape[]} curves               synth only (format 13): one per Defs.synth.curves (the
 *                                              velocity curve, the note curve); [] on other kinds
 * @property {Object<string, string>} padNames  drums only: names the player gave pads, by pad id;
 *                                              a pad not in it shows the name of its drum type
 * @property {Object<string, string>} [macroNames]  synth only (format 19, item 134): names the player
 *                                              gave macros, by macro id ('macro1'...); left out when
 *                                              none has one; a macro not in it shows its own name
 * @property {SoundRef|null} sound               sampler only: the sound it plays (null = none, silence);
 *                                              null on every other kind
 * @property {Object<string, SoundRef>} padSounds  drums only: pads that play a sound from the bank
 *                                              instead of their drum voice, by pad id; {} on other kinds
 * @property {Effect[]} effects
 * @property {Object<string, number>} arp       the arpeggiator (format 11): one number per param of
 *                                              Defs.arp, always complete; mode 0 = Off. A kit keeps the defaults
 * @property {{id: string, name: string}} preset   the sound it was given last (format 12): a preset's id and
 *                                              name, or '' when not known
 */

/**
 * @typedef {Object} Song
 * @property {number} format
 * @property {string} name
 * @property {number} bpm
 * @property {number} swing    0..1, the swing amount of the whole song
 * @property {'old'|'even'} panLaw   how a pan turns a sound (format 9): 'old' the balance of formats 1 to 8,
 *                                   'even' equal loudness wherever it is turned (panGainLeft)
 * @property {string[]} trackOrder
 * @property {Object<string, Track>} tracks
 * @property {string[]} patternOrder           every pattern id once, in the order the song lists them
 * @property {Object<string, Pattern>} patterns
 * @property {Object<string, Placement>} placements
 * @property {Object<string, Marker>} markers
 * @property {MixerTrack[]} mixer   [0] the master, [1..limits.mixerTracks] the numbered mixer tracks
 * @property {Object<string, SoundEntry>} sounds   players' own sound files, by id (song format 7)
 * @property {Object<string, import('./auto.js').AutoClip>} autos   automation clips, by id (song format 10)
 * @property {Object<string, Lane>} lanes   what a playlist lane holds of its own, by the lane's number
 *                                         (song format 14); only lanes that differ from a new one
 */

/**
 * What a playlist lane holds of its own (song format 14; name and colour from format 15). Only the
 * keys that differ from a new lane are listed (muted true, a name that is not '', a colour that is
 * not -1), and a lane that is all at its start values is not listed in song.lanes at all, so an
 * edit and its undo give back the exact same song.
 * @typedef {Object} Lane
 * @property {boolean} [muted]   its blocks do not play (patterns and automation clips)
 * @property {string} [name]     its own name ('' or left out: "Track N")
 * @property {number} [color]    its own colour 0..11 (-1 or left out: none)
 */

/**
 * An edit: { op, ...fields }. See the header of edits.js for every op.
 * @typedef {Object<string, any>} Edit
 */

// ---------------------------------------------------------------------------
// Small pure helpers.

/**
 * Keep a number inside a range.
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * True for a real, finite number (not NaN, not Infinity).
 * @param {any} value
 * @returns {boolean}
 */
export function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Turn a value into the stored number for this param, clamped to its range.
 * 'choice' stores the index of the choice; 'toggle' stores 0 or 1 (true/false are accepted too).
 * @param {ParamDef} def
 * @param {any} value
 * @returns {number|null}  null when the value is not a number at all
 */
export function clampParam(def, value) {
  if (def.kind === 'toggle') {
    if (value === true) return 1;
    if (value === false) return 0;
    if (!isNumber(value)) return null;
    return value >= 0.5 ? 1 : 0;
  }
  if (!isNumber(value)) return null;
  if (def.kind === 'choice') {
    return clamp(Math.round(value), def.min, def.max);
  }
  return clamp(value, def.min, def.max);
}

// ---------------------------------------------------------------------------
// The pan law (song format 9). The sound engine and the screens use these same two functions, so
// what a pan does is written down once. A pan is -1 (fully left) .. 0 (the middle) .. 1 (fully right).
//   'old'   the balance of formats 1 to 8: the side the pan turns away from is turned down in a
//           straight line, the other side stays at 1. A sound in the middle is 3 dB louder than
//           the same sound turned fully to one side.
//   'even'  the usual equal-power law (left = cos, right = sin of a quarter turn), lifted by 3 dB
//           so a sound in the middle stays exactly as loud as before (1 and 1). Turned fully to
//           one side it comes out of that side 3 dB louder (x1.414) and not at all from the other,
//           so its loudness stays even wherever it is turned.
// At pan 0 both laws give exactly 1 and 1, so a sound in the middle is the same under both.

/**
 * Whether a song turns pans with the even-loudness law. A song without the field (never the case
 * for format 9 once cleaned) counts as the old one.
 * @param {{panLaw?: string}|null|undefined} song
 * @returns {boolean}
 */
export function panIsEven(song) {
  return !!song && song.panLaw === 'even';
}

/**
 * The left side's gain for a pan.
 * @param {number} pan    -1..1 (clamped)
 * @param {boolean} even  the even-loudness law (else the old one)
 * @returns {number}
 */
export function panGainLeft(pan, even) {
  const p = pan < -1 ? -1 : pan > 1 ? 1 : pan;
  if (!even) return p > 0 ? 1 - p : 1;
  if (p === 0) return 1;
  if (p >= 1) return 0;
  return Math.SQRT2 * Math.cos(((p + 1) * Math.PI) / 4);
}

/**
 * The right side's gain for a pan.
 * @param {number} pan    -1..1 (clamped)
 * @param {boolean} even  the even-loudness law (else the old one)
 * @returns {number}
 */
export function panGainRight(pan, even) {
  const p = pan < -1 ? -1 : pan > 1 ? 1 : pan;
  if (!even) return p < 0 ? 1 + p : 1;
  if (p === 0) return 1;
  if (p <= -1) return 0;
  return Math.SQRT2 * Math.sin(((p + 1) * Math.PI) / 4);
}

/**
 * The per-note values of song format 9 (pan, release, slide) and the older chance and repeat of a
 * note, for copying a note's values onto a new one (paste, chop). Missing ones get their defaults.
 * @param {Partial<Note>} n
 * Song format 16: semis and mute too.
 * @returns {{chance: number, repeat: number, pan: number, release: number, slide: number, semis: number, mute: boolean}}
 */
export function noteValues(n) {
  return {
    chance: isNumber(n.chance) ? /** @type {number} */ (n.chance) : DEFAULTS.noteChance,
    repeat: isNumber(n.repeat) ? /** @type {number} */ (n.repeat) : DEFAULTS.noteRepeat,
    pan: isNumber(n.pan) ? /** @type {number} */ (n.pan) : DEFAULTS.notePan,
    release: isNumber(n.release) ? /** @type {number} */ (n.release) : DEFAULTS.noteRelease,
    slide: isNumber(n.slide) ? /** @type {number} */ (n.slide) : DEFAULTS.noteSlide,
    semis: isNumber(n.semis) ? /** @type {number} */ (n.semis) : DEFAULTS.noteSemis,
    mute: typeof n.mute === 'boolean' ? n.mute : DEFAULTS.noteMute,
  };
}

/**
 * Item 100, "no stacked notes" for duplicate and paste: the new notes that would not land exactly
 * on top of a note (the same pitch and the same start), neither one already there nor an earlier
 * one of the list. The others are left out (a stacked copy only plays the same note twice as loud).
 * The screens send what is left with `ifFree: { from: start, to: start + 1, how: 'starts' }` on each
 * noteAdd, so a friend's note put on the same spot at the same moment is caught when applied too.
 * @template {{pitch: number, start: number}} N
 * @param {Object<string, {pitch: number, start: number}>|null|undefined} there  the part's notes now
 * @param {N[]} adds
 * @returns {N[]}
 */
export function notStacked(there, adds) {
  /** @type {Set<string>} */
  const taken = new Set();
  if (there) for (const id of Object.keys(there)) taken.add(there[id].pitch + '|' + there[id].start);
  /** @type {N[]} */
  const out = [];
  for (const n of adds) {
    const key = n.pitch + '|' + n.start;
    if (taken.has(key)) continue;
    taken.add(key);
    out.push(n);
  }
  return out;
}

/**
 * Length of a pattern in ticks.
 * @param {{lengthSteps: number}} pattern
 * @returns {number}
 */
export function patternLengthTicks(pattern) {
  return pattern.lengthSteps * TICKS_PER_STEP;
}

/**
 * How long a pattern is by what is in it: the end of its last note (or of a row's own loop length),
 * whole bars, at least one bar (item 66, as patternFit.js worked it out before item 78). The patternFit edit uses it for
 * a pattern that is Auto; the sequencer to show notes past the end of one set shorter by hand.
 * @param {any} pattern
 * @returns {number} steps
 */
export function contentSteps(pattern) {
  let end = 0;
  const parts = pattern && typeof pattern.parts === 'object' && pattern.parts !== null ? pattern.parts : {};
  for (const tid of Object.keys(parts)) {
    const part = parts[tid] || {};
    for (const n of Object.values(part.notes || {})) {
      const note = /** @type {any} */ (n);
      end = Math.max(end, (Number(note.start) || 0) + (Number(note.length) || 1));
    }
    for (const v of Object.values(part.rowSteps || {})) end = Math.max(end, (Number(v) || 0) * TICKS_PER_STEP);
  }
  const barTicks = STEPS_PER_BAR * TICKS_PER_STEP;
  const bars = Math.max(1, Math.ceil(end / barTicks));
  return Math.min(MAX_PATTERN_STEPS, bars * STEPS_PER_BAR);
}

/**
 * The swing a track really plays with, 0..1: the song's amount times the track's share.
 * 0 for a track that is not in the song.
 * @param {Song} song
 * @param {string} trackId
 * @returns {number}
 */
export function effectiveSwing(song, trackId) {
  const track = Object.prototype.hasOwnProperty.call(song.tracks, trackId) ? song.tracks[trackId] : null;
  if (!track) return 0;
  const amount = isNumber(song.swing) ? song.swing : DEFAULTS.swing;
  const share = isNumber(track.swing) ? track.swing : DEFAULTS.trackSwing;
  return clamp(amount * share, 0, 1);
}

/**
 * Where a position lands once swing is applied. Positions are in steps (16th notes) with fractions.
 * Steps come in pairs: the first of a pair (an even step) stays where it is, the second (an odd
 * step, the off 16th) is late by `delaySteps`. Everything in between moves in proportion, so the
 * first step of the pair is stretched and the second squeezed: a note half way to the off 16th is
 * half as late, and a note after the off 16th is less and less late until the next pair starts on
 * time. Order is always kept. The engine uses this same function for note starts and ends.
 * @param {number} pos          in steps
 * @param {number} delaySteps   0 to less than 1: how late the off 16th is, in steps
 * @returns {number}
 */
export function swingPosition(pos, delaySteps) {
  if (!(delaySteps > 0)) return pos;
  const pair = Math.floor(pos / 2) * 2;
  const p = pos - pair;
  return pair + (p < 1 ? p * (1 + delaySteps) : 1 + delaySteps + (p - 1) * (1 - delaySteps));
}

/**
 * The other way round from swingPosition: where on the straight grid a position heard with swing
 * belongs (item 57 A: a note played in time with swung music is written where the sequencer will
 * play it at that same moment). swingPosition(unswingPosition(p, d), d) gives p back.
 * @param {number} pos          in steps, with fractions, as heard
 * @param {number} delaySteps   how late the off 16th is (0 = no swing), below 1
 * @returns {number}
 */
export function unswingPosition(pos, delaySteps) {
  if (!(delaySteps > 0) || !(delaySteps < 1)) return pos;
  const pair = Math.floor(pos / 2) * 2;
  const p = pos - pair;
  const turn = 1 + delaySteps;
  return pair + (p < turn ? p / turn : 1 + (p - turn) / (1 - delaySteps));
}

/**
 * How late (in steps) the off 16ths of a track are: effective swing times the most the data allows.
 * @param {Song} song
 * @param {string} trackId
 * @param {Defs} defs
 * @returns {number}
 */
export function swingDelaySteps(song, trackId, defs) {
  return effectiveSwing(song, trackId) * defs.limits.swingMaxSteps;
}

/**
 * The loop length, in steps, of one row (a pitch or drum pad) of an instrument's part of a
 * pattern: its own length from `rowSteps` when one is set, never more than the pattern's length;
 * else the pattern's length.
 * @param {{lengthSteps: number, rowSteps?: Object<string, number>}} pattern   a PartView (partView)
 * @param {number} pitch
 * @returns {number}
 */
export function rowLengthSteps(pattern, pitch) {
  const rows = pattern.rowSteps;
  if (rows && Object.prototype.hasOwnProperty.call(rows, pitch)) {
    const own = rows[pitch];
    if (isNumber(own) && own >= 1 && own < pattern.lengthSteps) return own;
  }
  return pattern.lengthSteps;
}

/**
 * True when a row of an instrument's part has a loop length of its own set (even one that changes
 * nothing because it is as long as the pattern or longer).
 * @param {{rowSteps?: Object<string, number>}} pattern   a PartView (partView)
 * @param {number} pitch
 * @returns {boolean}
 */
export function hasRowLength(pattern, pitch) {
  return !!pattern.rowSteps && Object.prototype.hasOwnProperty.call(pattern.rowSteps, pitch);
}

/**
 * A repeated note (a roll) is hit `repeat` times, spread evenly over one step from its start:
 * hit `index` starts `index * TICKS_PER_STEP / repeat` ticks after the note's start. This gives
 * how long that hit lasts, in ticks: until the next hit, or as long as the note if that is
 * shorter; the last hit gets what is left of the note (at least as much as the others).
 * Drum hits play out by themselves, so for drums only the starts matter.
 * @param {number} lengthTicks   the note's length
 * @param {number} repeat        1..4
 * @param {number} index         which hit, 0..repeat-1
 * @returns {number}
 */
export function repeatHitLength(lengthTicks, repeat, index) {
  if (!(repeat > 1)) return lengthTicks;
  const gap = TICKS_PER_STEP / repeat;
  const each = lengthTicks < gap ? lengthTicks : gap;
  if (index < repeat - 1) return each;
  const left = lengthTicks - index * gap;
  return left > each ? left : each;
}

/**
 * The step a placement starts its pattern from (0 for a placement saved before blocks could be
 * trimmed from the left).
 * @param {Placement} placement
 * @returns {number}
 */
export function placementOffset(placement) {
  const off = placement.offsetSteps;
  return isNumber(off) && off > 0 ? off : 0;
}

/**
 * A block's fine ticks of one field (song format 20): whole 0..23, 0 when left out.
 * @param {any} v
 * @returns {number}
 */
function fineOf(v) {
  return typeof v === 'number' && v > 0 ? v : 0;
}

/**
 * Song format 20 (item 96): where a block starts, in ticks (whole).
 * @param {{startStep: number, startFine?: number}} p
 * @returns {number}
 */
export function placeStartTicks(p) {
  return p.startStep * TICKS_PER_STEP + fineOf(p.startFine);
}

/**
 * Song format 20: how long a block is, in ticks (whole).
 * @param {{lengthSteps: number, lengthFine?: number}} p
 * @returns {number}
 */
export function placeLengthTicks(p) {
  return p.lengthSteps * TICKS_PER_STEP + fineOf(p.lengthFine);
}

/**
 * Song format 20: where a block ends, in ticks (whole).
 * @param {{startStep: number, startFine?: number, lengthSteps: number, lengthFine?: number}} p
 * @returns {number}
 */
export function placeEndTicks(p) {
  return placeStartTicks(p) + placeLengthTicks(p);
}

/**
 * Song format 20: where in its pattern a block starts playing, in ticks (whole).
 * @param {Placement} p
 * @returns {number}
 */
export function placeOffsetTicks(p) {
  return placementOffset(p) * TICKS_PER_STEP + fineOf(p.offsetFine);
}

/**
 * Song format 20: where a block starts, in steps (a fraction when it has fine ticks). A block
 * without fine ticks gives exactly its startStep, so old songs play bit for bit as before. Cheap
 * and without new objects (the sound thread asks it for every block).
 * @param {{startStep: number, startFine?: number}} p
 * @returns {number}
 */
export function placeStart(p) {
  const f = p.startFine;
  return typeof f === 'number' && f > 0 ? (p.startStep * TICKS_PER_STEP + f) / TICKS_PER_STEP : p.startStep;
}

/**
 * Song format 20: how long a block is, in steps (a fraction when it has fine ticks).
 * @param {{lengthSteps: number, lengthFine?: number}} p
 * @returns {number}
 */
export function placeLength(p) {
  const f = p.lengthFine;
  return typeof f === 'number' && f > 0 ? (p.lengthSteps * TICKS_PER_STEP + f) / TICKS_PER_STEP : p.lengthSteps;
}

/**
 * Song format 20: where a block ends, in steps. Without fine ticks exactly startStep + lengthSteps.
 * @param {{startStep: number, startFine?: number, lengthSteps: number, lengthFine?: number}} p
 * @returns {number}
 */
export function placeEnd(p) {
  if (fineOf(p.startFine) === 0 && fineOf(p.lengthFine) === 0) return p.startStep + p.lengthSteps;
  return placeEndTicks(p) / TICKS_PER_STEP;
}

/**
 * Song format 20: where in its pattern a block starts playing, in steps (a fraction when fine).
 * Without fine ticks exactly placementOffset.
 * @param {Placement} p
 * @returns {number}
 */
export function placeOffset(p) {
  const f = p.offsetFine;
  const off = placementOffset(p);
  return typeof f === 'number' && f > 0 ? (off * TICKS_PER_STEP + f) / TICKS_PER_STEP : off;
}

/**
 * Song format 20: a place in ticks as the two fields a block keeps it in: whole steps and the
 * ticks past them (0..23).
 * @param {number} ticks  whole, 0 or more
 * @returns {{steps: number, fine: number}}
 */
export function splitTicks(ticks) {
  const t = Math.max(0, Math.round(ticks));
  const steps = Math.floor(t / TICKS_PER_STEP);
  return { steps, fine: t - steps * TICKS_PER_STEP };
}

/**
 * Song format 20: a place in steps (a fraction made of whole ticks, as the playlist's snaps give)
 * as whole ticks. Rounds to the nearest tick, so a step count like 2.3333333 is 56 ticks.
 * @param {number} steps
 * @returns {number}
 */
export function stepsToTicks(steps) {
  return Math.round(steps * TICKS_PER_STEP);
}

/**
 * Song format 20: the fields of a block's place, from ticks: { startStep, startFine, lengthSteps,
 * lengthFine, offsetSteps, offsetFine } (any of the three given). For a placeAdd or a placeSet: a
 * fine field of 0 is given as 0 (placeSet then leaves it out of the block).
 * @param {{start?: number, length?: number, offset?: number}} t  ticks
 * @returns {Object<string, number>}
 */
export function placeFields(t) {
  /** @type {Object<string, number>} */
  const out = {};
  if (t.start !== undefined) { const a = splitTicks(t.start); out.startStep = a.steps; out.startFine = a.fine; }
  if (t.length !== undefined) { const a = splitTicks(t.length); out.lengthSteps = a.steps; out.lengthFine = a.fine; }
  if (t.offset !== undefined) { const a = splitTicks(t.offset); out.offsetSteps = a.steps; out.offsetFine = a.fine; }
  return out;
}

/**
 * Where inside its pattern a placement is at a song step: the pattern loops at its own length
 * inside the block, counted from the block's offset. The engine lines the pattern up the same
 * way (its first pass starts on startStep - offsetSteps). For steps before the block's start
 * the answer is still inside the pattern (it counts backwards round the loop).
 * @param {Placement} placement
 * @param {number} patternLengthSteps
 * @param {number} songStep              may have fractions
 * @returns {number}  0 up to (not including) patternLengthSteps
 */
export function placementPatternStep(placement, patternLengthSteps, songStep) {
  if (!(patternLengthSteps > 0)) return 0;
  const rel = (songStep - placeStart(placement) + placeOffset(placement)) % patternLengthSteps;
  return rel < 0 ? rel + patternLengthSteps : rel;
}

/**
 * Whether a playlist lane is muted (song format 14): its blocks do not play, patterns and
 * automation clips alike, and they do not silence a block of the same pattern lower down (item 73).
 * Cheap and without new objects, so the sound thread can ask it for every block.
 * @param {{lanes?: Object<string, Lane>}|null|undefined} song
 * @param {number} lane
 * @returns {boolean}
 */
export function laneMuted(song, lane) {
  const lanes = song && song.lanes;
  if (!lanes) return false;
  const l = Object.prototype.hasOwnProperty.call(lanes, lane) ? lanes[lane] : undefined;
  return !!l && l.muted === true;
}

/**
 * Whether a block plays (song format 15): not when it is muted itself (FL's mute tool) and not
 * when its lane is muted (format 14). A block that does not play counts as not there in the
 * top-plays-first rule of item 73. Cheap and without new objects (the sound thread asks it for
 * every block).
 * @param {{lanes?: Object<string, Lane>}|null|undefined} song
 * @param {{lane: number, muted?: boolean}} placement
 * @returns {boolean}
 */
export function placementSilent(song, placement) {
  return placement.muted === true || laneMuted(song, placement.lane);
}

/**
 * What a playlist lane holds of its own, with the start values filled in (song format 15).
 * @param {{lanes?: Object<string, Lane>}|null|undefined} song
 * @param {number} lane
 * @returns {{muted: boolean, name: string, color: number}}
 */
export function laneInfo(song, lane) {
  const lanes = song && song.lanes;
  const l = lanes && Object.prototype.hasOwnProperty.call(lanes, lane) ? lanes[lane] : undefined;
  return {
    muted: !!l && l.muted === true,
    name: l && typeof l.name === 'string' ? l.name : DEFAULTS.laneName,
    color: l && typeof l.color === 'number' ? l.color : DEFAULTS.laneColor,
  };
}

/**
 * A lane's name on screen: its own, else "Track N" (counted from 1).
 * @param {{lanes?: Object<string, Lane>}|null|undefined} song
 * @param {number} lane
 * @returns {string}
 */
export function laneLabel(song, lane) {
  return laneInfo(song, lane).name || 'Track ' + (lane + 1);
}

/**
 * Item 73, "top plays first": between two blocks of the SAME pattern that overlap in time, the
 * one that outranks the other plays the overlap and the other is quiet there. The block on the
 * higher lane (the smaller lane number, drawn nearer the top) outranks; on one lane (only an old
 * or hand-made song has that) the earlier start, then the smaller id. Blocks of different
 * patterns never silence each other.
 * @param {Placement} q
 * @param {Placement} p
 * @returns {boolean} q outranks p
 */
export function placementOutranks(q, p) {
  if (q.lane !== p.lane) return q.lane < p.lane;
  const qs = placeStartTicks(q);
  const ps = placeStartTicks(p);
  if (qs !== ps) return qs < ps;
  return q.id < p.id;
}

/**
 * The stretches of a block that sound (item 73): its own [start, end) less every stretch where a
 * block of the same pattern that outranks it (placementOutranks) lies over it. Pure and without
 * new objects once `out` and `cover` are big enough, so the sound thread can use it every block.
 * @param {Placement} p
 * @param {ArrayLike<Placement>} others  any blocks (p itself and other patterns are skipped)
 * @param {number} count                 how many of `others` to look at
 * @param {number[]} out                 gets [start0, end0, start1, end1, ...] in song steps, in order
 * @param {number[]} cover               scratch
 * @returns {number} how many stretches were written (0 = the block is quiet all through)
 */
export function placementSpans(p, others, count, out, cover) {
  const s = placeStart(p);
  const e = placeEnd(p);
  let nc = 0;
  for (let i = 0; i < count; i++) {
    const q = others[i];
    if (q === p || q.patternId !== p.patternId || !placementOutranks(q, p)) continue;
    const qs = placeStart(q);
    const qa = qs > s ? qs : s;
    const qe = placeEnd(q);
    const qb = qe < e ? qe : e;
    if (!(qa < qb)) continue;
    // Kept in order of start (there are only ever a few).
    let j = nc;
    while (j > 0 && cover[2 * j - 2] > qa) { cover[2 * j] = cover[2 * j - 2]; cover[2 * j + 1] = cover[2 * j - 1]; j--; }
    cover[2 * j] = qa;
    cover[2 * j + 1] = qb;
    nc++;
  }
  let n = 0;
  let at = s;
  for (let j = 0; j < nc; j++) {
    if (cover[2 * j] > at) { out[2 * n] = at; out[2 * n + 1] = cover[2 * j]; n++; }
    if (cover[2 * j + 1] > at) at = cover[2 * j + 1];
  }
  if (at < e) { out[2 * n] = at; out[2 * n + 1] = e; n++; }
  return n;
}

/**
 * The stretches of a block that are quiet because a block of the same pattern on a higher lane
 * plays them (item 73), for the screens: [[start, end], ...] in song steps, empty when it all sounds.
 * @param {Placement} p
 * @param {Placement[]} others
 * @returns {number[][]}
 */
export function placementQuiet(p, others) {
  /** @type {number[]} */
  const out = [];
  const n = placementSpans(p, others, others.length, out, []);
  /** @type {number[][]} */
  const quiet = [];
  let at = placeStart(p);
  for (let i = 0; i < n; i++) {
    if (out[2 * i] > at) quiet.push([at, out[2 * i]]);
    at = out[2 * i + 1];
  }
  const end = placeEnd(p);
  if (at < end) quiet.push([at, end]);
  return quiet;
}

/**
 * The part an instrument has in a pattern, or null when it has nothing there (or there is no
 * such pattern).
 * @param {Song} song
 * @param {string} patternId
 * @param {string} trackId
 * @returns {Part|null}
 */
export function partOf(song, patternId, trackId) {
  const own = Object.prototype.hasOwnProperty;
  if (!own.call(song.patterns, patternId)) return null;
  const parts = song.patterns[patternId].parts;
  return parts && own.call(parts, trackId) ? parts[trackId] : null;
}

/**
 * One instrument inside one pattern, for the screens (see PartView). Null when the pattern or the
 * track is not in the song. Never changes the song; an instrument without a part gets empty
 * notes and row lengths (and exists: false).
 * @param {Song} song
 * @param {string} patternId
 * @param {string} trackId
 * @returns {PartView|null}
 */
export function partView(song, patternId, trackId) {
  const own = Object.prototype.hasOwnProperty;
  if (!own.call(song.patterns, patternId) || !own.call(song.tracks, trackId)) return null;
  const pattern = song.patterns[patternId];
  const part = partOf(song, patternId, trackId);
  return {
    id: pattern.id,
    trackId,
    name: pattern.name,
    lengthSteps: pattern.lengthSteps,
    notes: part ? part.notes : {},
    rowSteps: part ? part.rowSteps : {},
    exists: part !== null,
  };
}

/**
 * What a block plays: its pattern, or (song format 10) its automation clip. Both have a length in
 * steps the block loops at. Null when neither is in the song.
 * @param {Song} song
 * @param {string} id   a placement's patternId
 * @returns {{kind: 'pattern', clip: Pattern}|{kind: 'auto', clip: import('./auto.js').AutoClip}|null}
 */
export function blockClip(song, id) {
  const own = Object.prototype.hasOwnProperty;
  if (typeof id !== 'string') return null;
  if (own.call(song.patterns, id)) return { kind: 'pattern', clip: song.patterns[id] };
  if (song.autos && own.call(song.autos, id)) return { kind: 'auto', clip: song.autos[id] };
  return null;
}

/**
 * The length in steps of what a block plays (a pattern or an automation clip), or 0 when it is gone.
 * @param {Song} song
 * @param {string} id
 * @returns {number}
 */
export function clipLengthSteps(song, id) {
  const c = blockClip(song, id);
  return c ? c.clip.lengthSteps : 0;
}

/**
 * True when the id names an automation clip of the song (song format 10).
 * @param {Song} song
 * @param {string} id
 * @returns {boolean}
 */
export function isAutoClip(song, id) {
  return !!song.autos && typeof id === 'string' && Object.prototype.hasOwnProperty.call(song.autos, id);
}

/**
 * The name a pattern shows: its own, or "Pattern N" by its place in the song's list.
 * @param {Song} song
 * @param {string} patternId
 * @returns {string}  '' when the pattern is not in the song
 */
export function patternLabel(song, patternId) {
  if (!Object.prototype.hasOwnProperty.call(song.patterns, patternId)) return '';
  const name = song.patterns[patternId].name;
  if (typeof name === 'string' && name !== '') return name;
  return 'Pattern ' + (song.patternOrder.indexOf(patternId) + 1);
}

/**
 * True when no instrument has a note in the pattern.
 * @param {Pattern} pattern
 * @returns {boolean}
 */
export function patternIsEmpty(pattern) {
  const parts = pattern.parts || {};
  for (const trackId of Object.keys(parts)) {
    if (Object.keys(parts[trackId].notes).length > 0) return false;
  }
  return true;
}

/**
 * The first step of the bar after (or at) this step. Used to line up a pattern switch.
 * @param {number} step
 * @returns {number}
 */
export function nextBarStep(step) {
  return Math.ceil(step / STEPS_PER_BAR) * STEPS_PER_BAR;
}

/**
 * True for a known instrument kind.
 * @param {any} kind
 * @returns {boolean}
 */
export function isTrackKind(kind) {
  return kind === 'synth' || kind === 'drums' || kind === 'sampler';
}

/**
 * True for an instrument that plays keys (a synth or a sampler: notes 0..127, a piano roll with
 * a keyboard); false for a drum kit (notes are pads).
 * @param {string} kind
 * @returns {boolean}
 */
export function playsKeys(kind) {
  return kind === 'synth' || kind === 'sampler';
}

/**
 * The param list a track of this kind uses.
 * @param {Defs} defs
 * @param {'synth'|'drums'|'sampler'} kind
 * @returns {ParamDef[]}
 */
export function paramDefsFor(defs, kind) {
  if (kind === 'sampler') return defs.sampler ? defs.sampler.params : [];
  return kind === 'drums' ? defs.drums.params : defs.synth.params;
}

/**
 * The ParamDef for a param id of a track kind, or null.
 * @param {Defs} defs
 * @param {'synth'|'drums'|'sampler'} kind
 * @param {string} paramId
 * @returns {ParamDef|null}
 */
export function paramDefFor(defs, kind, paramId) {
  const byId = kind === 'sampler' ? (defs.sampler ? defs.sampler.byId : {}) : kind === 'drums' ? defs.drums.byId : defs.synth.byId;
  if (typeof paramId !== 'string' || !Object.prototype.hasOwnProperty.call(byId, paramId)) return null;
  return byId[paramId];
}

/**
 * The key the sound bank and the engine know a sound by: "<kind>:<id>" ('' for no sound).
 * @param {SoundRef|null|undefined} ref
 * @returns {string}
 */
export function soundKey(ref) {
  if (!ref || typeof ref !== 'object' || typeof ref.kind !== 'string' || typeof ref.id !== 'string') return '';
  return ref.kind + ':' + ref.id;
}

/**
 * The SoundRef a new sampler starts with: the data's default built-in sound, else the first
 * built-in sound, else none.
 * @param {Defs} defs
 * @returns {SoundRef|null}
 */
export function defaultSoundRef(defs) {
  const sounds = defs && defs.sounds ? defs.sounds : null;
  if (!sounds || sounds.list.length === 0) return null;
  const wanted = defs.sampler ? defs.sampler.defaultSound : '';
  const id = Object.prototype.hasOwnProperty.call(sounds.byId, wanted) ? wanted : sounds.list[0].id;
  return { kind: 'builtin', id };
}

/**
 * Item 149 stage 3: a built-in preset by id. A drum kit id that left the list (the "2" kits of
 * item 145) finds the kit that names it in `was`.
 * @param {Preset[]} list
 * @param {string} id
 * @returns {Preset|null}
 */
export function presetById(list, id) {
  return list.find((p) => p.id === id) || list.find((p) => Array.isArray(p.was) && p.was.includes(id)) || null;
}

/**
 * The name a sound shows: a built-in sound's name, a file sound's name in the song's table (pass the
 * song), or its id when neither knows it.
 * @param {Defs} defs
 * @param {SoundRef|null|undefined} ref
 * @param {Song} [song]
 * @returns {string}   '' for no sound
 */
export function soundLabel(defs, ref, song) {
  if (!ref || typeof ref !== 'object') return '';
  const sounds = defs && defs.sounds ? defs.sounds.byId : {};
  if (ref.kind === 'builtin' && Object.prototype.hasOwnProperty.call(sounds, ref.id)) return sounds[ref.id].name;
  const table = song && song.sounds && typeof song.sounds === 'object' ? song.sounds : {};
  if (ref.kind === 'file' && typeof ref.id === 'string' && Object.prototype.hasOwnProperty.call(table, ref.id)) return table[ref.id].name || 'Sound';
  return String(ref.id || '');
}

/**
 * Who in the song uses a file sound: every sampler that plays it and every kit pad that plays it.
 * A sound that is used cannot be removed from the table (soundRemove is refused); the screens show
 * this list to say why.
 * @param {Song} song
 * @param {string} id   a file sound's id
 * @returns {{trackId: string, pad: string}[]}   pad '' for a sampler
 */
export function soundUsers(song, id) {
  /** @type {{trackId: string, pad: string}[]} */
  const out = [];
  for (const trackId of song.trackOrder) {
    const t = song.tracks[trackId];
    if (!t) continue;
    if (t.sound && t.sound.kind === 'file' && t.sound.id === id) out.push({ trackId, pad: '' });
    if (t.padSounds && typeof t.padSounds === 'object') {
      for (const pad of Object.keys(t.padSounds)) {
        const ref = t.padSounds[pad];
        if (ref && ref.kind === 'file' && ref.id === id) out.push({ trackId, pad });
      }
    }
  }
  return out;
}

/**
 * The PCM bytes of every file sound in the song's table, added up.
 * @param {Song} song
 * @returns {number}
 */
export function soundsTotalBytes(song) {
  let n = 0;
  const table = song.sounds && typeof song.sounds === 'object' ? song.sounds : {};
  for (const id of Object.keys(table)) n += table[id].bytes;
  return n;
}

/**
 * Lowest and highest note pitch allowed on a track of this kind.
 * Drum notes are DRUM_BASE_PITCH + pad index. If there are no pads, max < min.
 * @param {Defs} defs
 * @param {'synth'|'drums'|'sampler'} kind
 * @returns {{ min: number, max: number }}
 */
export function pitchRange(defs, kind) {
  if (kind === 'drums') {
    return { min: DRUM_BASE_PITCH, max: DRUM_BASE_PITCH + defs.drums.pads.length - 1 };
  }
  return { min: RANGES.pitch.min, max: RANGES.pitch.max };
}

/**
 * The drum type a pad of a drum track plays: an index into Defs.drums.types (each pad can be set
 * to play any drum: the pads' own, then the extra types). A track without that param plays the
 * pad's own drum.
 * @param {Track} track
 * @param {Defs} defs
 * @param {number} index   pad index
 * @returns {number}
 */
export function padTypeOf(track, defs, index) {
  const pad = defs.drums.pads[index];
  if (!pad) return index;
  // The pad's own start: its Drum param's default (item 149: pads were regrouped, so a pad's place
  // is no longer the number of its drum).
  const def = defs.drums.byId ? defs.drums.byId[pad.id + '.type'] : undefined;
  const own = def && isNumber(def.default) ? def.default : index;
  const v = track && track.params ? track.params[pad.id + '.type'] : undefined;
  const t = isNumber(v) ? Math.round(v) : own;
  return t >= 0 && t < drumTypesOf(defs).length ? t : own;
}

/**
 * Every drum type a pad can play (Defs made before item 61 have only the pads' own).
 * @param {Defs} defs
 * @returns {{id: string, name: string, icon?: string}[]}
 */
export function drumTypesOf(defs) {
  return defs.drums.types && defs.drums.types.length ? defs.drums.types : defs.drums.pads;
}

/**
 * The name of the drum type a pad of a drum track plays.
 * @param {Track} track
 * @param {Defs} defs
 * @param {number} index   pad index
 * @returns {string}
 */
export function padTypeName(track, defs, index) {
  const type = drumTypesOf(defs)[padTypeOf(track, defs, index)];
  return type ? type.name : '';
}

/**
 * An arpeggiator at its defaults (song format 11): Off, every other setting at its start value.
 * @param {Defs} defs
 * @returns {Object<string, number>}
 */
export function defaultArp(defs) {
  return defaultParams(defs.arp ? defs.arp.params : []);
}

/**
 * Is this instrument's arpeggiator on (a synth or sampler with a Direction other than Off)?
 * @param {Track} track
 * @returns {boolean}
 */
export function arpOn(track) {
  return !!track && playsKeys(track.kind) && !!track.arp && track.arp.mode > 0;
}

/**
 * Every param of a kind at its default.
 * @param {ParamDef[]} list
 * @returns {Object<string, number>}
 */
export function defaultParams(list) {
  /** @type {Object<string, number>} */
  const params = {};
  for (const def of list) params[def.id] = def.default;
  return params;
}

/**
 * The default LFO shape: a simple triangle.
 * @returns {LfoShape}
 */
export function defaultLfoShape() {
  return {
    points: [
      { x: 0, y: 0, curve: 0 },
      { x: 0.5, y: 1, curve: 0 },
      { x: 1, y: 0, curve: 0 },
    ],
  };
}

/**
 * Make a deep plain copy of JSON-like data (objects, arrays, strings, numbers, booleans, null).
 * Used so the song and an edit never share an object.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function copyPlain(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    const out = new Array(value.length);
    for (let i = 0; i < value.length; i++) out[i] = copyPlain(value[i]);
    return /** @type {any} */ (out);
  }
  /** @type {Object<string, any>} */
  const out = {};
  for (const key of Object.keys(value)) out[key] = copyPlain(/** @type {any} */ (value)[key]);
  return /** @type {any} */ (out);
}

// ---------------------------------------------------------------------------
// Makers.

/**
 * A new, empty song.
 * @param {Defs} defs
 * @returns {Song}
 */
export function createSong(defs) {
  const limits = defs && defs.limits;
  const bpm = limits ? clamp(DEFAULTS.bpm, limits.bpmMin, limits.bpmMax) : DEFAULTS.bpm;
  /** @type {MixerTrack[]} */
  const mixer = [];
  const count = mixerTrackCount(defs);
  for (let i = 0; i <= count; i++) mixer.push(createMixerTrack(defs, i));
  return {
    format: FORMAT,
    name: DEFAULTS.songName,
    bpm,
    swing: DEFAULTS.swing,
    panLaw: DEFAULTS.panLaw,
    trackOrder: [],
    tracks: {},
    patternOrder: [],
    patterns: {},
    placements: {},
    markers: {},
    mixer,
    sounds: {},
    autos: {},
    lanes: {},
  };
}

/**
 * How many numbered mixer tracks a song has (the master not counted).
 * @param {Defs|undefined|null} defs
 * @returns {number}
 */
export function mixerTrackCount(defs) {
  const n = defs && defs.limits ? defs.limits.mixerTracks : undefined;
  return isNumber(n) && n >= 0 ? Math.round(n) : MIXER_FALLBACK.tracks;
}

/**
 * How many effect slots every mixer track (and the master) has.
 * @param {Defs|undefined|null} defs
 * @returns {number}
 */
export function mixerSlotCount(defs) {
  const n = defs && defs.limits ? defs.limits.mixerSlots : undefined;
  return isNumber(n) && n >= 0 ? Math.round(n) : MIXER_FALLBACK.slots;
}

/**
 * A mixer track at its defaults, every slot empty. The master (number 0) is made the same way:
 * its fader starts at the master's default.
 * @param {Defs|undefined|null} defs
 * @param {number} number   0 = the master
 * @returns {MixerTrack}
 */
export function createMixerTrack(defs, number) {
  /** @type {(SlotEffect|null)[]} */
  const slots = [];
  const count = mixerSlotCount(defs);
  for (let i = 0; i < count; i++) slots.push(null);
  return {
    name: '',
    color: -1,
    volume: number === 0 ? DEFAULTS.masterVolume : DEFAULTS.mixerVolume,
    pan: 0,
    mute: false,
    solo: false,
    slots,
    routes: number === 0 ? [] : [{ to: 0, amount: DEFAULTS.routeAmount }],
  };
}

/**
 * The effects in a mixer track's slots, in the order the sound goes through them (gaps left
 * out). A new list; the effects are the song's own (read only!).
 * @param {MixerTrack|undefined|null} mt
 * @returns {SlotEffect[]}
 */
export function slotEffects(mt) {
  /** @type {SlotEffect[]} */
  const out = [];
  if (!mt || !Array.isArray(mt.slots)) return out;
  for (const fx of mt.slots) if (fx) out.push(fx);
  return out;
}

/**
 * Where an effect sits in the mixer, by its id: { mixer, slot }, or null when no slot holds it.
 * @param {Song} song
 * @param {string} fxId
 * @returns {{mixer: number, slot: number}|null}
 */
export function findSlot(song, fxId) {
  const mixer = song && Array.isArray(song.mixer) ? song.mixer : [];
  for (let m = 0; m < mixer.length; m++) {
    const slots = mixer[m] && Array.isArray(mixer[m].slots) ? mixer[m].slots : [];
    for (let s = 0; s < slots.length; s++) if (slots[s] && slots[s].id === fxId) return { mixer: m, slot: s };
  }
  return null;
}

/**
 * The name a mixer track shows: its own, else "Master" for 0 and its number for the others.
 * @param {Song} song
 * @param {number} number
 * @returns {string}
 */
export function mixerLabel(song, number) {
  const mt = song && Array.isArray(song.mixer) ? song.mixer[number] : undefined;
  if (mt && typeof mt.name === 'string' && mt.name !== '') return mt.name;
  return number === 0 ? 'Master' : String(number);
}

/**
 * Whether a mixer track is heard by its own mute and solo (an instrument on it also needs its own
 * mute and solo to allow it). The master is heard unless it is muted. When any numbered mixer track
 * is soloed, a track is heard when sound passes through it on the way to or from a soloed track:
 * it is soloed, fed by a soloed track, or feeds one (song/routes.js, soloPaths); the instruments
 * that play straight into the master are silent (song/README.md, "Mute and solo"). With every track
 * routed only into the master that is exactly: the soloed tracks are heard, the others are not.
 * @param {Song} song
 * @param {number} number
 * @returns {boolean}
 */
export function mixerAudible(song, number) {
  const mixer = song && Array.isArray(song.mixer) ? song.mixer : [];
  const mt = mixer[number];
  if (!mt) return false;
  if (mt.mute) return false;
  if (number === 0) return true;
  const paths = soloPaths(song);
  return !paths.any || paths.down[number] === true || paths.up[number] === true;
}

/**
 * True when one of the numbered mixer tracks is soloed.
 * @param {Song} song
 * @returns {boolean}
 */
export function anyMixerSolo(song) {
  const mixer = song && Array.isArray(song.mixer) ? song.mixer : [];
  for (let i = 1; i < mixer.length; i++) if (mixer[i] && mixer[i].solo) return true;
  return false;
}

/**
 * A drawn curve's starting shape (format 13): the data's own (Defs.synth.curves), else a straight
 * line from 0 to 1.
 * @param {Defs} defs
 * @param {number} index
 * @returns {LfoShape}
 */
export function defaultCurve(defs, index) {
  const list = defs && defs.synth && defs.synth.curves ? defs.synth.curves : [];
  const c = list[index];
  if (c && Array.isArray(c.points) && c.points.length >= 2) {
    return { points: c.points.map((p) => ({ x: p.x, y: p.y, curve: p.curve || 0 })) };
  }
  return { points: [{ x: 0, y: 0, curve: 0 }, { x: 1, y: 1, curve: 0 }] };
}

/**
 * A new track with every param at its default. Not added to any song: send it in a trackAdd edit.
 * A new sampler plays the data's default built-in sound.
 * @param {Defs} defs
 * @param {'synth'|'drums'|'sampler'} kind
 * @param {string} id
 * @param {string} name
 * @param {number} color  0..11
 * @returns {Track}
 */
export function createTrack(defs, kind, id, name, color) {
  const lfos = [];
  const curves = [];
  if (kind === 'synth') {
    for (let i = 0; i < defs.synth.lfoCount; i++) lfos.push(defaultLfoShape());
    for (let i = 0; i < (defs.synth.curves || []).length; i++) curves.push(defaultCurve(defs, i));
  }
  return {
    id,
    name,
    kind,
    color: clamp(Math.round(isNumber(color) ? color : 0), 0, TRACK_COLORS - 1),
    volume: DEFAULTS.trackVolume,
    pan: 0,
    mute: false,
    solo: false,
    swing: DEFAULTS.trackSwing,
    mixer: DEFAULTS.trackMixer,
    params: defaultParams(paramDefsFor(defs, kind)),
    mods: [],
    lfos,
    curves,
    padNames: {},
    sound: kind === 'sampler' ? defaultSoundRef(defs) : null,
    padSounds: {},
    effects: [],
    arp: defaultArp(defs),
    preset: { id: '', name: '' },
  };
}

/**
 * A new, empty pattern. Not added to any song: send it in a patternAdd edit.
 * @param {string} id
 * @param {string} [name]         left out = '' (shown as "Pattern N")
 * @param {number} [lengthSteps]  left out = one bar
 * @param {number} [color]        left out = -1 (the default colour)
 * @returns {Pattern}
 */
export function createPattern(id, name, lengthSteps, color) {
  const steps = isNumber(lengthSteps) ? lengthSteps : DEFAULTS.patternSteps;
  return {
    id,
    name: typeof name === 'string' ? name : DEFAULTS.patternName,
    color: clamp(Math.round(isNumber(color) ? color : DEFAULTS.patternColor), -1, TRACK_COLORS - 1),
    lengthSteps: clamp(Math.round(steps), 1, MAX_PATTERN_STEPS),
    fixedSteps: null,
    parts: {},
  };
}

/**
 * A new effect with every param at its default, or null for an unknown type.
 * @param {Defs} defs
 * @param {string} type
 * @param {string} id
 * @returns {Effect|null}
 */
export function createEffect(defs, type, id) {
  const types = defs.effects.types;
  if (!Object.prototype.hasOwnProperty.call(types, type)) return null;
  return { id, type, on: true, params: defaultParams(types[type].params), link: '' };
}

/**
 * A new effect for a mixer slot (every param at its default, all of it heard), or null for an
 * unknown type. Not put anywhere: send it in a mixFxPut edit.
 * @param {Defs} defs
 * @param {string} type
 * @param {string} id
 * @returns {SlotEffect|null}
 */
export function createSlotEffect(defs, type, id) {
  const types = defs.effects.types;
  if (!Object.prototype.hasOwnProperty.call(types, type)) return null;
  return { id, type, on: true, mix: DEFAULTS.slotMix, params: defaultParams(types[type].params), link: '' };
}
