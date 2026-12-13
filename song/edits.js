// Every change to a song goes through applyEdit(song, edit, defs). It is the only code that
// changes a song. The same function runs on the page and inside the sound thread, and replaying
// the same list of edits always gives the same song, so it never invents ids, never reads a
// clock and never uses chance.
//
// applyEdit changes `song` in place and returns the edit that undoes it. When the edit is not
// valid for this song (unknown op, unknown id, wrong type, NaN, over a limit, an id that is
// already taken) it returns null and changes nothing at all: every op checks everything first
// and only then changes the song. Numbers that are merely out of range are clamped, not refused.
// The song and the edit never share an object: what comes in is copied, what goes out is copied.
//
// General rules for fields:
//   - An id is a non-empty string of at most 64 characters (not "__proto__").
//   - A field that is left out (undefined) gets its default where one is listed below;
//     a field that is there but has the wrong type makes the whole edit invalid.
//   - Whole-number fields (steps, ticks, pitch, color, index) are rounded.
//   - An `index` for inserting is clamped to the list (left out = at the end).
//   - An LFO `index`, a `key` and every id must point at something real, or the edit is invalid.
//
// Patterns (song format 4): a pattern is one thing for the whole song. It holds a part per
// instrument, pattern.parts[trackId] = { notes, rowSteps }. A part is only kept while it holds
// something: the first note (or row length) of an instrument in a pattern makes its part, taking
// away the last one removes it. So an edit and its undo always give back the exact same song.
// song.patternOrder lists every pattern id once.
//
// THE OPS (op: fields -> what the undo is)
//
// songSet        key: 'name'|'bpm'|'swing'|'panLaw', value
//                bpm clamped to limits.bpmMin..bpmMax, swing 0..1 (the amount for the whole song),
//                name cut to 64 characters, panLaw 'old' or 'even' (song format 9; anything else
//                is refused). (The master volume is mixSet on mixer 0 since song
//                format 5.)                                        -> songSet (old value)
// trackAdd       track (complete Track; missing params get their defaults, unknown params are
//                dropped; mixer left out = 0, the master), index?  -> trackRemove
// trackRemove    trackId. Also removes the track's part from every pattern (the patterns and
//                the blocks on the playlist stay), and sets link '' on every effect of the other
//                tracks that linked to it. (Mixer slots link to mixer tracks, never to a track.)
//                                                                  -> trackRestore (a batch of trackRestore
//                                                                     + fxSet link when links were cleared)
// trackRestore   track, index, parts? { patternId: { notes, rowSteps } }
//                Puts back everything trackRemove took. A part for a pattern that is no longer
//                in the song is left out (somebody removed that pattern in the meantime), and so
//                is a file sound no longer in song.sounds (the sampler comes back with no sound,
//                the pad plays its drum).
//                                                                  -> trackRemove
// trackSet       trackId, key: 'name'|'color'|'volume'|'pan'|'mute'|'solo'|'swing'|'mixer'|'sound'|'preset', value
//                preset (format 12): { id, name } of the sound it was given (text, cut to fit).
//                color 0..11, volume 0..1.5, pan -1..1, mute and solo are booleans, swing 0..1
//                (how much of the song's swing this track takes; a track left out of it = 1).
//                mixer: the mixer track the instrument plays into, a whole number 0 (the master)
//                to limits.mixerTracks; any other number makes the edit invalid (not clamped).
//                sound (samplers only): a SoundRef { kind: 'builtin', id } naming a sound of
//                data/sounds.json, { kind: 'file', id } naming an entry of song.sounds (song
//                format 7), or null (no sound: silence). Anything else is invalid. (The same
//                SoundRef rule holds for padSound, patchLoad's sound and padSounds, trackAdd.)
//                                                                  -> trackSet (old value)
// trackMove      trackId, index                                    -> trackMove (old index)
// paramSet       trackId, param (a synth, drum or sampler param id of the track's kind), value
//                Clamped to the ParamDef. choice = index of the choice, toggle = 0 or 1.
//                                                                  -> paramSet (old value)
// arpSet         trackId, key (a param id of Defs.arp: mode, time, gate, range, repeat, slide,
//                chord), value. Song format 11, item 69: the instrument's arpeggiator. Clamped to
//                the ParamDef (choices by index). A drum kit has no arpeggiator: invalid there.
//                A preset (patchLoad) never touches it.               -> arpSet (old value)
// patchLoad      trackId, params?, mods?, lfos?, curves?, macroNames?, padNames?, padSounds?, sound?, preset? (format 12: its name)
//                A whole patch at once (loading a preset). Missing params get their defaults.
//                Synth: mods left out = none, lfos left out = default shapes (a short list is
//                filled up with defaults, extra shapes are dropped); curves (format 13) the same
//                way, left out = the data's straight lines; macroNames (format 19) {macroId: name}
//                the sound's own macro names (left out = none). Drums (loading a kit):
//                params are checked against the drum param defs; padNames {padId: name} and
//                padSounds {padId: SoundRef} are the kit's own (left out = none). Sampler:
//                sound (a SoundRef or null) left out = the sampler keeps the sound it has.
//                Drums and samplers: mods, lfos, curves and macroNames must be left out or empty; a field that
//                belongs to another kind (sound on a kit, padSounds on a sampler) is invalid.
//                                                                  -> patchLoad (old patch)
// modAdd         trackId, mod {id, source, target, amount, curve?, via?, way?}, index?  (synth only, maxMods)
//                curve -1..1 (0), via: a second source id or '' (''), way: '' | 'one' | 'two' ('')
//                                                                  -> modRemove
// modRemove      trackId, modId                                    -> modAdd (same index)
// modSet         trackId, modId, key: 'source'|'target'|'amount'|'curve'|'via'|'way'|'on', value
//                                                                  -> modSet (old value)
// padName        trackId (a drum track), pad (a pad id), name ('' = the drum type's own name)
//                                                                  -> padName (old name)
// macroName      trackId (a synth), macro (a macro id: 'macro1'..'macroN', Defs.synth.macroCount),
//                name ('' = its own name, "Macro 1"). Song format 19 (item 134): track.macroNames,
//                left out of the track while no macro has a name.   -> macroName (old name)
// padSound       trackId (a drum track), pad (a pad id), sound: a SoundRef (the pad plays that
//                sound of the bank instead of its drum voice) or null (back to its drum voice)
//                                                                  -> padSound (old sound or null)
// lfoSet         trackId, index (0..lfoCount-1), shape {points: [{x, y, curve}]}
//                2..64 points, x must not go down, first x is set to 0 and last x to 1.
//                                                                  -> lfoSet (old shape)
// curveSet       trackId, index (0..curves-1: Defs.synth.curves, 0 velocity, 1 note), shape as
//                lfoSet. Song format 13 (batch 5b): the drawn curves of the sources
//                "Velocity (curve)" and "Note (curve)". Synth only.   -> curveSet (old shape)
// fxAdd          trackId, fx {id, type, on, params, link?}, index?   (maxEffects per chain)
//                An instrument's own effects (the synth's Effects page, the drum rack). Since song
//                format 5 there is no 'master' chain here: the master's effects are mixer slots.
//                link: '' (left out = '') or the id of an existing track that is not the chain's
//                own track. Pump and compressor use it (sidechain). The same link rule holds for
//                effects inside trackAdd / trackRestore.            -> fxRemove
// fxRemove       trackId, fxId                                     -> fxAdd (same index)
// fxMove         trackId, fxId, index                              -> fxMove (old index)
// fxSet          trackId, fxId, key: a param id of the effect type, 'on' (boolean)
//                or 'link' (string, same rule as in fxAdd), value  -> fxSet (old value)
//
// THE MIXER (song format 5). song.mixer[0] is the master, song.mixer[1..limits.mixerTracks] the
// numbered mixer tracks. `mixer` in these edits is that number: a whole number in range, else the
// edit is invalid (never clamped: it points at something). `slot` is 0-based (slot 0 is the one the
// screens call "1"), a whole number 0..limits.mixerSlots-1, also never clamped. A slot effect is
// {id, type, on, mix, params, link}: mix 0..1 (left out = 1; 0 = the same as off), link '' or another
// numbered mixer track as a string ('1'..'16', not its own number; on the master any of them).
// Effect ids are unique in the whole mixer, so set edits find an effect by id wherever it sits.
// mixSet         mixer, key: 'name'|'color'|'volume'|'pan'|'mute'|'solo', value
//                name cut to 64 ('' = shown as "Master" / its number), color whole -1..11, volume
//                0..1.5, pan -1..1, mute and solo booleans. solo on the master (0) is invalid.
//                The master only (item 62): key 'limiter' (boolean, its safety limiter on) and
//                'ceiling' (dB, defs.effects.masterLimiter.ceiling's range). At their default
//                they are left out of the song (absent = on, today's ceiling).
//                                                                  -> mixSet (old value)
// mixFxPut       mixer, slot, effect   into an EMPTY slot (a full one makes it invalid). The id must
//                not be in the mixer yet.                          -> mixFxRemove (with fxId)
// mixFxRemove    mixer, slot, fxId?    the slot must hold an effect; with fxId, that one (so a
//                friend's move in between cannot make it take out another effect)
//                                                                  -> mixFxPut (the effect as it was)
// mixFxMove      mixer, from, to, toMixer?, fxId?   moves the effect in slot `from` to slot `to` of
//                mixer `toMixer` (left out = the same mixer). An empty slot there: a move; a full
//                one: the two effects swap places. Each effect's link must be allowed where it
//                lands (a pump may not end up listening to its own mixer track). From and to the
//                very same slot is invalid. fxId?: the effect that must be in `from`.
//                                                                  -> mixFxMove (back again)
// mixFxSet       fxId, key: 'on'|'mix'|'link'|'type', value
//                on boolean, mix 0..1 (clamped), link as in mixFxPut, type: another effect type
//                (it becomes a fresh effect of that type: same id, on, mix and link, every param
//                at its default; the same type again is invalid).
//                                                                  -> mixFxSet (old value); for type a
//                                                                     batch of mixFxRemove + mixFxPut
// mixFxParam     fxId, param (a param id of the effect's type), value   clamped to the ParamDef
//                (the same as fxSet with a param id).              -> mixFxParam (old value)
//
// MIXER ROUTES (song format 8; song/routes.js has the rules and the read helpers). song.mixer[n].routes
// is a list of { to, amount }, in the order of `to`: the mixer tracks numbered track n sends its sound
// into (0 = the master) and how much (0..1). `mixer` is the SENDING track, a numbered one (1..16; the
// master has no routes, so 0 makes the edit invalid); `to` is a mixer track number, not `mixer`
// itself. Neither is ever clamped. A route that would close a loop (`to` already sends its sound,
// directly or through other tracks, into `mixer`) makes the edit invalid when it is applied, so every
// PC refuses the same edit in the host's order (routeRefusal in song/routes.js says why in words).
// A track may be left with no route at all: it is then silent.
// mixRouteSet    mixer, to, amount?   adds the route, or changes the amount of the one that is there.
//                amount 0..1 (clamped); left out = the route's amount when it is there, else 1.
//                                                                  -> mixRouteRemove (a new route) or
//                                                                     mixRouteSet (old amount)
// mixRouteRemove mixer, to            the route must be there; removing the last one is fine.
//                                                                  -> mixRouteSet (with its amount)
// mixRouteOnly   mixer, to, amount?   "into this track only": the track's routes become this one
//                route alone. amount as in mixRouteSet.             -> batch: mixRouteRemove (when the
//                                                                     route was new) + mixRouteSet for
//                                                                     every route there was
// patternAdd     pattern {id, name?, color?, lengthSteps?, fixedSteps?, parts?}, index?   (maxPatterns)
//                name left out = '' (shown as "Pattern N" by its place in the list), color whole
//                -1..11 (left out = -1, the default colour), lengthSteps 1..1024 (left out = 16),
//                fixedSteps null or whole 1..1024 (left out = null: Auto, song format 18).
//                parts left out = an empty pattern (that is fine: a pattern may be empty). Every
//                part must be of a track in the song, with notes that track can play; a part
//                with nothing in it is left out. index: its place in song.patternOrder (left
//                out = at the end).                                -> patternRemove
// patternRemove  patternId. Also removes its blocks from the playlist.
//                                                                  -> patternRestore
// patternRestore pattern, index, placements[]
//                Like patternAdd, with the pattern's blocks. A part of a track that is no longer
//                in the song is left out (somebody removed that instrument in the meantime).
//                                                                  -> patternRemove
// patternSet     patternId, key: 'name'|'color'|'lengthSteps'|'fixedSteps', value   (rename, recolour,
//                resize). fixedSteps (item 126, song format 18): the length set by hand, whole
//                1..1024, or null = Auto (as long as what is in it). It does not change lengthSteps
//                by itself: the change that sets it sends a patternFit after it (in the same batch),
//                which makes the pattern that long and the blocks that followed it follow.
//                                                                  -> patternSet (old value)
// patternFit     patternId, floor? (item 78, net protocol 12)   the pattern takes the length of what is
//                in it, worked out when the edit is applied (so on every PC on the same notes, and a
//                friend's note added at the same moment is never cut off): the end of its last note
//                (or of a row's own loop length), whole bars, at least one bar, at least `floor`
//                steps when given. Item 126: a pattern with a length set by hand (fixedSteps) takes
//                exactly that length instead (what is in it and floor do not count). Blocks that were as long as the pattern (not trimmed from the
//                left) follow the new length, up to the next block on their lane. A batch's undo
//                lists the undos of its patternFit parts last (newest first, item 93), so the
//                length is fitted after the notes are back; it leaves out the fit of a pattern
//                the same batch added (undoOrder; the undo removes that pattern anyway).
//                blocks? (item 93, only in an undo): {placementId: [from, to]}: a block of the
//                pattern that is `from` steps long now is made `to` long first and then left out of
//                the following (from = to: it just stays). A fit's undo names the blocks the
//                length alone would mislead: one it stopped at the next block on its lane (it no
//                longer matches the pattern's length), and one that did not follow but is as long
//                as the pattern is afterwards.
//                                                                  -> patternFit (floor: the old length, blocks?)
// patternMove    patternId, index (its new place in song.patternOrder)
//                                                                  -> patternMove (old index)
// patternDup     patternId (the one to copy), newId, name?, index?   (maxPatterns)
//                A copy with every instrument's notes and row lengths, the same colour and
//                length. The notes keep their ids (note ids only have to differ inside one part).
//                name left out = the copied pattern's name; index left out = right after it.
//                The blocks on the playlist are not copied.        -> patternRemove (newId)
// rowSet         patternId, trackId, pitch, steps
//                The loop length of one row (a key, or a drum pad: 36 + pad index) of one
//                instrument in a pattern. pitch must be a whole number the track can play.
//                steps 1..1024 sets it, steps 0 clears it (the row then loops with the pattern
//                again). Kept in pattern.parts[trackId].rowSteps[pitch]; a part in patternAdd /
//                patternRestore / trackRestore may carry rowSteps too (left out = none).
//                                                                  -> rowSet (old steps, 0 = none)
// noteAdd        patternId, trackId, note {id, start, length, pitch, vel?, chance?, repeat?, pan?, release?, slide?, semis?, mute?}
//                (maxNotesPerPattern: per instrument in one pattern)
//                start 0.., length 1.. (ticks), pitch 0..127 (drum tracks: 36..36+pads-1), vel 0..1,
//                chance 0..1 (left out = 1, always plays), repeat 1..4 whole (left out = 1).
//                Song format 9: pan -1..1 (left out = 0, the middle), release 0.25..4 (left out =
//                1, the instrument's own release), slide 0..1000 ms (left out = 0, no slide).
//                Song format 16: semis -24..24 whole (left out = 0: plays at its own pitch; a drum
//                hit tunes its pad), mute a boolean (left out = false; a muted note never plays).
//                ifFree? (item 78): { from, to, how: 'starts'|'covers' } (ticks, from < to). The
//                edit is refused when another note of the same pitch in that part starts in
//                [from, to) ('starts': a step of the step grid) or covers part of it ('covers':
//                the piano roll), checked when it is applied, so two friends clicking the same
//                spot at once never stack two notes.
//                                                                  -> noteRemove
// noteRemove     patternId, trackId, noteId                        -> noteAdd
// noteSet        patternId, trackId, noteId, changes {start?, length?, pitch?, vel?, chance?, repeat?, pan?, release?, slide?, semis?, mute?}
//                (at least one)                                    -> noteSet (old values)
// placeAdd       placement {id, patternId, lane, startStep, lengthSteps?, offsetSteps?, name?, color?, muted?}
//                (MAX_PLACEMENTS) Any pattern, also an empty one, on any lane. lane: whole,
//                0..limits.maxLanes-1 (clamped). lengthSteps left out = the pattern's length.
//                offsetSteps (whole, 0..MAX_PATTERN_STEPS-1, left out = 0) is the step of the
//                pattern the block starts playing from; name (cut to 64, left out = '') and
//                color (whole, -1..11, left out = -1: the pattern's colour) are the block's own;
//                muted (song format 15, a boolean, left out = false): the block does not play.
//                startFine, lengthFine, offsetFine (song format 20, item 96): whole ticks 0..23 past
//                startStep, lengthSteps and offsetSteps (left out = 0; the block keeps them left out
//                while 0), so a block can sit on a part of a step.
//                A placement inside patternRestore may carry the same fields. The edits never
//                check that two blocks on one lane do not overlap (that is the screens' job),
//                unless the edit says ifFree: true (item 78): then it is refused when another
//                block on the lane overlaps it, checked when it is applied (two friends placing
//                on one spot at once).
//                                                                  -> placeRemove
// placeRemove    placementId                                       -> placeAdd
// placeSet       placementId, changes {startStep?, lengthSteps?, offsetSteps?, startFine?, lengthFine?, offsetFine?, patternId?, lane?, name?, color?, muted?}
//                (at least one). The fine ones (song format 20): whole ticks 0..23; 0 leaves the
//                field out of the block (its undo gives 0 for one that was left out). patternId: any pattern in the song. lane: moving the block to
//                another lane. muted (song format 15): a boolean; a muted block does not play
//                (song.js placementSilent).                        -> placeSet (old values)
// laneSet        lane, key, value (song format 14, item 17 E; name and color from format 15).
//                lane: a whole number 0..limits.maxLanes-1 (anything else is refused, not
//                clamped). key 'muted': a boolean; 'name': text, cut to 64 ('' = "Track N");
//                'color': whole -1..11 (-1 = none). Only keys away from their start values are
//                kept, and a lane back at its start values is taken out of song.lanes, so an edit
//                and its undo give back the exact same song. A muted lane's blocks do not play
//                (engine/seq/sequencer.js, song/auto.js autoLines). Inserting, deleting, cloning
//                and moving lanes are batches of placeSet (lane), placeAdd, placeRemove and laneSet.
//                                                                  -> laneSet (old value)
// markerAdd      marker {id, step, name?}   (MAX_MARKERS)
//                step whole 0..MAX_SONG_STEPS, name cut to 64 (left out = '').
//                                                                  -> markerRemove
// markerRemove   markerId                                          -> markerAdd
// markerSet      markerId, changes {step?, name?}  (at least one)  -> markerSet (old values)
//
// PLAYERS' OWN SOUND FILES (song format 7). song.sounds[id] = { name, rate, channels, frames, bytes,
// hash }: what a loaded sound file is, never its samples (those live beside the song and travel as
// their own messages). id = the first SOUND_ID_LENGTH (32) hex digits of hash, so one file loaded
// twice is one sound. Nothing in an entry is clamped (it describes samples that exist): rate whole
// SOUND_MIN_RATE..SOUND_MAX_RATE, channels 1 or 2, frames whole >= 1, bytes = frames * channels * 2,
// at most limits.maxSoundBytes and limits.maxSoundSeconds long, hash 64 lower-case hex digits.
// soundAdd       id, sound {name, rate, channels, frames, bytes, hash}. The id must be new; the song
//                may hold at most limits.maxSounds sounds and limits.maxSoundsTotalBytes in all.
//                                                                  -> soundRemove
// soundRemove    id. Refused while a sampler or a kit pad plays it (song.js soundUsers lists who).
//                                                                  -> soundAdd (the entry as it was)
// soundSet       id, key: 'name', value (cut to 64; '' allowed)    -> soundSet (old name)
//
// AUTOMATION (song format 10, item 58; song/auto.js has the rules and the maths). song.autos[id] is an
// automation clip { id, name, color, lengthSteps, target, points }: a line over `lengthSteps` that
// moves one control while the song plays. Its blocks are placements whose patternId names the clip
// (placeAdd, placeSet, placeRemove as for patterns; placeSet may point a block at another clip, never
// at a pattern, and a pattern's block never at a clip). A clip id is never a pattern id too.
// target {kind, id, sub, param}: only its shape is checked (cleanTarget in auto.js); what it names may
// be missing (a removed instrument): the clip is kept and moves nothing. A point is {id, tick, value,
// tension}: tick whole 0..MAX_PATTERN_STEPS*24 (the screens keep it inside the clip's length; a point
// past the end of a shortened clip is kept but not heard), value 0..1 along the control's travel,
// tension -1..1 (left out = 0, a straight line) bends the line from it to the next point.
// autoAdd        auto {id, name?, color?, lengthSteps?, target, points?}   (limits.maxAutoClips; points
//                {pointId: point}, at most limits.maxAutoPoints). name cut to 64 (left out = ''),
//                color whole -1..11 (left out = -1), lengthSteps 1..1024 (left out = 16).
//                                                                  -> autoRemove
// autoRemove     autoId. Also removes its blocks.                  -> autoRestore
// autoRestore    auto, placements[]   like autoAdd, with the clip's blocks
//                                                                  -> autoRemove
// autoSet        autoId, key: 'name'|'color'|'lengthSteps', value   -> autoSet (old value)
// autoPointAdd   autoId, point {id, tick, value, tension?}   (the id must be new in that clip)
//                                                                  -> autoPointRemove
// autoPointRemove autoId, pointId                                  -> autoPointAdd
// autoPointSet   autoId, pointId, changes {tick?, value?, tension?}  (at least one)
//                                                                  -> autoPointSet (old values)
//
// batch          edits[] (1..4096). All or nothing: if one fails, the ones before it are undone.
//                Batches inside batches: at most MAX_BATCH_DEPTH levels and MAX_BATCH_TOTAL edits
//                in all, checked before anything is applied.
//                                                                  -> batch of the undos in reverse

/** @typedef {import('./song.js').Song} Song */
/** @typedef {import('./song.js').Defs} Defs */
/** @typedef {import('./song.js').Edit} Edit */
/** @typedef {import('./song.js').Track} Track */
/** @typedef {import('./song.js').Pattern} Pattern */
/** @typedef {import('./song.js').Part} Part */
/** @typedef {import('./song.js').Note} Note */
/** @typedef {import('./song.js').Placement} Placement */
/** @typedef {import('./song.js').Marker} Marker */
/** @typedef {import('./song.js').Mod} Mod */
/** @typedef {import('./song.js').Effect} Effect */
/** @typedef {import('./song.js').SlotEffect} SlotEffect */
/** @typedef {import('./song.js').MixerTrack} MixerTrack */
/** @typedef {import('./song.js').LfoShape} LfoShape */
/** @typedef {import('./song.js').ParamDef} ParamDef */

import {
  SOUND_ID_LENGTH, SOUND_MIN_RATE, SOUND_MAX_RATE, soundUsers, soundsTotalBytes,
  TICKS_PER_STEP, STEPS_PER_BAR, TRACK_COLORS, MAX_PATTERN_STEPS, MAX_SONG_STEPS, MAX_PLACEMENTS, MAX_MARKERS,
  MAX_LFO_POINTS, MAX_BATCH, MAX_NAME_LENGTH, MAX_ID_LENGTH, RANGES, DEFAULTS, PAN_LAWS,
  clamp, isNumber, clampParam, copyPlain, contentSteps, paramDefsFor, paramDefFor, pitchRange, defaultLfoShape, defaultCurve, isTrackKind,
  playsKeys, defaultArp, placeStartTicks, placeEndTicks,
} from './song.js';
import { routeOf, routeRefusal } from './routes.js';
import { cleanTarget, AUTO_FALLBACK } from './auto.js';

/** Every op name. Use these instead of typing the strings. */
export const OP = Object.freeze({
  songSet: 'songSet',
  trackAdd: 'trackAdd',
  trackRemove: 'trackRemove',
  trackRestore: 'trackRestore',
  trackSet: 'trackSet',
  trackMove: 'trackMove',
  paramSet: 'paramSet',
  arpSet: 'arpSet',
  patchLoad: 'patchLoad',
  modAdd: 'modAdd',
  modRemove: 'modRemove',
  modSet: 'modSet',
  padName: 'padName',
  macroName: 'macroName',
  padSound: 'padSound',
  lfoSet: 'lfoSet',
  curveSet: 'curveSet',
  fxAdd: 'fxAdd',
  fxRemove: 'fxRemove',
  fxMove: 'fxMove',
  fxSet: 'fxSet',
  mixSet: 'mixSet',
  mixFxPut: 'mixFxPut',
  mixFxRemove: 'mixFxRemove',
  mixFxMove: 'mixFxMove',
  mixFxSet: 'mixFxSet',
  mixFxParam: 'mixFxParam',
  mixRouteSet: 'mixRouteSet',
  mixRouteRemove: 'mixRouteRemove',
  mixRouteOnly: 'mixRouteOnly',
  patternAdd: 'patternAdd',
  patternRemove: 'patternRemove',
  patternRestore: 'patternRestore',
  patternSet: 'patternSet',
  patternFit: 'patternFit',
  patternMove: 'patternMove',
  patternDup: 'patternDup',
  rowSet: 'rowSet',
  noteAdd: 'noteAdd',
  noteRemove: 'noteRemove',
  noteSet: 'noteSet',
  placeAdd: 'placeAdd',
  placeRemove: 'placeRemove',
  placeSet: 'placeSet',
  laneSet: 'laneSet',
  markerAdd: 'markerAdd',
  markerRemove: 'markerRemove',
  markerSet: 'markerSet',
  soundAdd: 'soundAdd',
  soundRemove: 'soundRemove',
  soundSet: 'soundSet',
  autoAdd: 'autoAdd',
  autoRemove: 'autoRemove',
  autoRestore: 'autoRestore',
  autoSet: 'autoSet',
  autoPointAdd: 'autoPointAdd',
  autoPointRemove: 'autoPointRemove',
  autoPointSet: 'autoPointSet',
  batch: 'batch',
});

/** An id no track may have (it was the master's effect chain before song format 5; kept reserved). */
export const MASTER = 'master';

/** Highest tick a note may start on or last. */
const MAX_TICK = MAX_PATTERN_STEPS * TICKS_PER_STEP;

// ---------------------------------------------------------------------------
// Small checkers. Each returns the clean value, or null when the value is not usable.

/**
 * Safe own-key check (an id like "toString" must not find the prototype).
 * @param {Object} obj
 * @param {string} key
 * @returns {boolean}
 */
function has(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * A plain object (not null, not an array).
 * @param {any} v
 * @returns {boolean}
 */
function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * A usable id.
 * @param {any} v
 * @returns {boolean}
 */
function isId(v) {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_ID_LENGTH && v !== '__proto__';
}

/**
 * A name: left out = fallback, not a string = null, too long = cut.
 * @param {any} v
 * @param {string|undefined} fallback  undefined means the name is required
 * @returns {string|null}
 */
function normName(v, fallback) {
  if (v === undefined) return fallback === undefined ? null : fallback;
  if (typeof v !== 'string') return null;
  return v.length > MAX_NAME_LENGTH ? v.slice(0, MAX_NAME_LENGTH) : v;
}

/**
 * A boolean: left out = fallback.
 * @param {any} v
 * @param {boolean|undefined} fallback  undefined means required
 * @returns {boolean|null}
 */
function normBool(v, fallback) {
  if (v === undefined) return fallback === undefined ? null : fallback;
  if (typeof v !== 'boolean') return null;
  return v;
}

/**
 * A number clamped to a range: left out = fallback.
 * @param {any} v
 * @param {number} min
 * @param {number} max
 * @param {number|undefined} fallback  undefined means required
 * @returns {number|null}
 */
function normNum(v, min, max, fallback) {
  if (v === undefined) return fallback === undefined ? null : fallback;
  if (!isNumber(v)) return null;
  return clamp(v, min, max);
}

/**
 * A whole number clamped to a range: left out = fallback.
 * @param {any} v
 * @param {number} min
 * @param {number} max
 * @param {number|undefined} fallback  undefined means required
 * @returns {number|null}
 */
function normInt(v, min, max, fallback) {
  if (v === undefined) return fallback === undefined ? null : fallback;
  if (!isNumber(v)) return null;
  return clamp(Math.round(v), min, max);
}

/**
 * An insert or move position, clamped to 0..last. Left out = last (the end) when allowed.
 * @param {any} v
 * @param {number} last
 * @param {boolean} required
 * @returns {number|null}
 */
function normIndex(v, last, required) {
  if (v === undefined) return required ? null : last;
  if (!isNumber(v)) return null;
  return clamp(Math.round(v), 0, last);
}

/**
 * A whole number that must already be inside 0..count-1 (it points at something).
 * @param {any} v
 * @param {number} count
 * @returns {number|null}
 */
function exactIndex(v, count) {
  if (!isNumber(v) || Math.round(v) !== v || v < 0 || v >= count) return null;
  return v;
}

/**
 * The track with this id, or null.
 * @param {Song} song
 * @param {any} id
 * @returns {Track|null}
 */
function getTrack(song, id) {
  return isId(id) && has(song.tracks, id) ? song.tracks[id] : null;
}

/**
 * The pattern with this id, or null.
 * @param {Song} song
 * @param {any} id
 * @returns {Pattern|null}
 */
function getPattern(song, id) {
  return isId(id) && has(song.patterns, id) ? song.patterns[id] : null;
}

/**
 * True when an object has no own keys.
 * @param {Object} obj
 * @returns {boolean}
 */
function isEmpty(obj) {
  for (const key in obj) if (has(obj, key)) return false;
  return true;
}

/**
 * The pattern and track an edit names, with the track's part of the pattern (null when the
 * instrument has nothing in the pattern yet). Null when either id is not in the song.
 * @param {Song} song
 * @param {any} patternId
 * @param {any} trackId
 * @returns {{pattern: Pattern, track: Track, part: Part|null}|null}
 */
function getPart(song, patternId, trackId) {
  const pattern = getPattern(song, patternId);
  const track = getTrack(song, trackId);
  if (pattern === null || track === null) return null;
  return { pattern, track, part: has(pattern.parts, track.id) ? pattern.parts[track.id] : null };
}

/**
 * The part of a track in a pattern, made (empty) when the instrument had nothing there.
 * @param {Pattern} pattern
 * @param {string} trackId
 * @returns {Part}
 */
function ensurePart(pattern, trackId) {
  if (!has(pattern.parts, trackId)) pattern.parts[trackId] = { notes: {}, rowSteps: {} };
  return pattern.parts[trackId];
}

/**
 * Takes a track's part out of a pattern when nothing is left in it (no note, no row length).
 * @param {Pattern} pattern
 * @param {string} trackId
 * @returns {void}
 */
function dropEmptyPart(pattern, trackId) {
  if (!has(pattern.parts, trackId)) return;
  const part = pattern.parts[trackId];
  if (isEmpty(part.notes) && isEmpty(part.rowSteps)) delete pattern.parts[trackId];
}

/**
 * The effect chain of a track (an instrument's own effects). Null if no such track.
 * @param {Song} song
 * @param {any} trackId
 * @returns {Effect[]|null}
 */
function getChain(song, trackId) {
  const track = getTrack(song, trackId);
  return track ? track.effects : null;
}

/**
 * A mixer track number that points at a mixer track of this song (0 = the master), or null.
 * @param {Song} song
 * @param {any} v
 * @returns {number|null}
 */
function mixerIndex(song, v) {
  return Array.isArray(song.mixer) ? exactIndex(v, song.mixer.length) : null;
}

/**
 * A slot number of a mixer track, or null.
 * @param {MixerTrack} mt
 * @param {any} v
 * @returns {number|null}
 */
function slotIndex(mt, v) {
  return exactIndex(v, mt.slots.length);
}

/**
 * True when a slot effect on mixer track `owner` may link to `link`: '' always; otherwise the
 * number of another numbered mixer track, written the plain way ('3', not '03' or '3.0').
 * @param {Song} song
 * @param {number} owner
 * @param {any} link
 * @returns {boolean}
 */
function slotLinkAllowed(song, owner, link) {
  if (link === '') return true;
  if (typeof link !== 'string') return false;
  const n = Number(link);
  if (!Number.isInteger(n) || String(n) !== link) return false;
  return n >= 1 && n < song.mixer.length && n !== owner;
}

/**
 * True when an effect id is used by any slot of the mixer.
 * @param {Song} song
 * @param {string} id
 * @returns {boolean}
 */
function idInMixer(song, id) {
  for (const mt of song.mixer) for (const fx of mt.slots) if (fx && fx.id === id) return true;
  return false;
}

/**
 * The slot effect with this id and where it sits, or null.
 * @param {Song} song
 * @param {any} fxId
 * @returns {{mixer: number, slot: number, fx: SlotEffect}|null}
 */
function findSlotFx(song, fxId) {
  if (!isId(fxId) || !Array.isArray(song.mixer)) return null;
  for (let m = 0; m < song.mixer.length; m++) {
    const slots = song.mixer[m].slots;
    for (let s = 0; s < slots.length; s++) if (slots[s] && slots[s].id === fxId) return { mixer: m, slot: s, fx: /** @type {SlotEffect} */ (slots[s]) };
  }
  return null;
}

/**
 * Position of the item with this id in a list, or -1.
 * @param {{id: string}[]} list
 * @param {any} id
 * @returns {number}
 */
function indexById(list, id) {
  if (!isId(id)) return -1;
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return i;
  return -1;
}

/**
 * True when a mod source id is in the defs.
 * @param {Defs} defs
 * @param {any} source
 * @returns {boolean}
 */
function isSource(defs, source) {
  if (typeof source !== 'string') return false;
  for (const s of defs.synth.sources) if (s.id === source) return true;
  return false;
}

/**
 * True when a param id is a synth param that can be modulated.
 * @param {Defs} defs
 * @param {any} target
 * @returns {boolean}
 */
function isModTarget(defs, target) {
  const def = paramDefFor(defs, 'synth', target);
  return def !== null && def.mod === true;
}

// ---------------------------------------------------------------------------
// Checkers for whole objects. Each makes a fresh, clean copy, or returns null.

/**
 * A full params object for a param list: missing ids get their default, unknown ids are dropped.
 * @param {any} v
 * @param {ParamDef[]} list
 * @returns {Object<string, number>|null}
 */
function normParams(v, list) {
  if (v !== undefined && !isObj(v)) return null;
  /** @type {Object<string, number>} */
  const out = {};
  for (const def of list) {
    if (v !== undefined && has(v, def.id)) {
      const value = clampParam(def, v[def.id]);
      if (value === null) return null;
      out[def.id] = value;
    } else {
      // Item 118: a stored effect without the param (saved before it existed) gets its "missing"
      // value when the data names one; a brand new one (v undefined) gets the default.
      out[def.id] = v !== undefined && def.missing !== undefined ? def.missing : def.default;
    }
  }
  return out;
}

/**
 * @param {any} m
 * @param {Defs} defs
 * @returns {Mod|null}
 */
function normMod(m, defs) {
  if (!isObj(m) || !isId(m.id)) return null;
  if (!isSource(defs, m.source) || !isModTarget(defs, m.target)) return null;
  const amount = normNum(m.amount, RANGES.amount.min, RANGES.amount.max, 0);
  // Left out (a route saved before these existed) = the value that changes nothing.
  const curve = normNum(m.curve, -1, 1, 0);
  const via = m.via === undefined || m.via === '' ? '' : (isSource(defs, m.via) ? m.via : null);
  const way = m.way === undefined ? '' : normWay(m.way);
  // Batch 5a (item 28 I): a route switched off keeps its settings and moves nothing.
  const on = normBool(m.on, true);
  if (amount === null || curve === null || via === null || way === null || on === null) return null;
  return { id: m.id, source: m.source, target: m.target, amount, curve, via, way, on };
}

/**
 * A route's way: '' (as the source gives it), 'one' or 'two'.
 * @param {any} v
 * @returns {string|null}
 */
function normWay(v) {
  return v === '' || v === 'one' || v === 'two' ? v : null;
}

/**
 * The names a player gave the pads of a drum track, { padId: name }. Left out = none; a pad the
 * data does not have and an empty name are dropped.
 * @param {any} v
 * @param {Defs} defs
 * @returns {Object<string, string>|null}
 */
function normPadNames(v, defs) {
  /** @type {Object<string, string>} */
  const out = {};
  if (v === undefined) return out;
  if (!isObj(v)) return null;
  for (const pad of defs.drums.pads) {
    if (!has(v, pad.id)) continue;
    const name = normName(v[pad.id], undefined);
    if (name === null) return null;
    if (name !== '') out[pad.id] = name;
  }
  return out;
}

/**
 * A synth's macro names (format 19, item 134): {macroId: name}, only macros of Defs.synth that
 * have a name (an empty name is left out). Left out = none.
 * @param {any} v
 * @param {Defs} defs
 * @returns {Object<string, string>|null}
 */
function normMacroNames(v, defs) {
  /** @type {Object<string, string>} */
  const out = {};
  if (v === undefined) return out;
  if (!isObj(v)) return null;
  for (let m = 1; m <= defs.synth.macroCount; m++) {
    const id = 'macro' + m;
    if (!has(v, id)) continue;
    const name = normName(v[id], undefined);
    if (name === null) return null;
    if (name !== '') out[id] = name;
  }
  return out;
}

/**
 * The song's table of players' own sound files (song.sounds), or an empty one to read from.
 * @param {Song} song
 * @returns {Object<string, import('./song.js').SoundEntry>}
 */
function soundTable(song) {
  return isObj(song.sounds) ? song.sounds : {};
}

/**
 * A SoundRef: { kind: 'builtin', id } naming a built-in sound of the data (data/sounds.json),
 * { kind: 'file', id } naming an entry of the song's table of sound files (song.sounds), or null
 * (no sound). Returns undefined when the value is none of these (the edit is then invalid). Only
 * kind and id are kept.
 * @param {any} v
 * @param {Defs} defs
 * @param {Song} song
 * @returns {import('./song.js').SoundRef|null|undefined}
 */
function normSound(v, defs, song) {
  if (v === null) return null;
  if (!isObj(v) || !isId(v.id)) return undefined;
  if (v.kind === 'builtin') {
    const sounds = defs.sounds ? defs.sounds.byId : {};
    if (!has(sounds, v.id)) return undefined;
    return { kind: 'builtin', id: v.id };
  }
  if (v.kind === 'file') {
    if (!has(soundTable(song), v.id)) return undefined;
    return { kind: 'file', id: v.id };
  }
  return undefined;
}

/**
 * The pads of a drum track that play a bank sound, { padId: SoundRef }. Left out = none; a pad the
 * data does not have, a null and a bad SoundRef make it invalid.
 * @param {any} v
 * @param {Defs} defs
 * @param {Song} song
 * @returns {Object<string, import('./song.js').SoundRef>|null}
 */
function normPadSounds(v, defs, song) {
  /** @type {Object<string, import('./song.js').SoundRef>} */
  const out = {};
  if (v === undefined) return out;
  if (!isObj(v)) return null;
  for (const key of Object.keys(v)) {
    if (!defs.drums.pads.some((p) => p.id === key)) return null;
    const ref = normSound(v[key], defs, song);
    if (!ref) return null;
    out[key] = ref;
  }
  return out;
}

/**
 * A file sound's table entry, checked strictly (nothing is clamped: it describes samples that exist).
 * Returns null when anything is off: the id must be the first SOUND_ID_LENGTH digits of the hash,
 * the rate whole and in range, 1 or 2 channels, bytes = frames * channels * 2, and the sound within
 * the limits for one sound. The name is cut to 64 characters.
 * @param {any} id
 * @param {any} v
 * @param {Defs} defs
 * @returns {import('./song.js').SoundEntry|null}
 */
export function cleanSoundEntry(id, v, defs) {
  if (!isId(id) || !isObj(v)) return null;
  const name = normName(v.name, '');
  if (name === null) return null;
  const rate = v.rate;
  const channels = v.channels;
  const frames = v.frames;
  const bytes = v.bytes;
  const hash = v.hash;
  if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash) || hash.slice(0, SOUND_ID_LENGTH) !== id) return null;
  if (!Number.isInteger(rate) || rate < SOUND_MIN_RATE || rate > SOUND_MAX_RATE) return null;
  if (channels !== 1 && channels !== 2) return null;
  if (!Number.isInteger(frames) || frames < 1) return null;
  if (bytes !== frames * channels * 2) return null;
  const lim = defs.limits;
  if (bytes > lim.maxSoundBytes || frames > Math.floor(lim.maxSoundSeconds * rate)) return null;
  return { name, rate, channels, frames, bytes, hash };
}

/**
 * True for an empty object or left out: what a field of another instrument kind must be.
 * @param {any} v
 * @returns {boolean}
 */
function emptyOrMissing(v) {
  return v === undefined || (isObj(v) && Object.keys(v).length === 0);
}

/**
 * @param {any} v
 * @param {Defs} defs
 * @returns {Mod[]|null}
 */
function normModList(v, defs) {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > defs.synth.maxMods) return null;
  /** @type {Mod[]} */
  const out = [];
  for (const item of v) {
    const mod = normMod(item, defs);
    if (mod === null || indexById(out, mod.id) >= 0) return null;
    out.push(mod);
  }
  return out;
}

/**
 * The drawn curves of a synth track (format 13): left out = the data's own (straight lines);
 * filled up or cut to the number Defs.synth.curves has.
 * @param {any} v
 * @param {Defs} defs
 * @returns {LfoShape[]|null}
 */
function normCurveList(v, defs) {
  if (v !== undefined && !Array.isArray(v)) return null;
  const list = defs.synth.curves || [];
  /** @type {LfoShape[]} */
  const out = [];
  for (let i = 0; i < list.length; i++) {
    if (v !== undefined && i < v.length) {
      const shape = normLfo(v[i]);
      if (shape === null) return null;
      out.push(shape);
    } else {
      out.push(defaultCurve(defs, i));
    }
  }
  return out;
}

/**
 * @param {any} shape
 * @returns {LfoShape|null}
 */
function normLfo(shape) {
  if (!isObj(shape) || !Array.isArray(shape.points)) return null;
  const pts = shape.points;
  if (pts.length < 2 || pts.length > MAX_LFO_POINTS) return null;
  /** @type {import('./song.js').LfoPoint[]} */
  const out = [];
  for (const p of pts) {
    if (!isObj(p)) return null;
    const x = normNum(p.x, 0, 1, undefined);
    const y = normNum(p.y, 0, 1, undefined);
    const curve = normNum(p.curve, -1, 1, 0);
    if (x === null || y === null || curve === null) return null;
    // Points must already be in order: sorting here could hide a drawing bug.
    if (out.length > 0 && x < out[out.length - 1].x) return null;
    out.push({ x, y, curve });
  }
  out[0].x = 0;
  out[out.length - 1].x = 1;
  return { points: out };
}

/**
 * The LFO list of a synth track: left out = default shapes; filled up or cut to lfoCount.
 * @param {any} v
 * @param {Defs} defs
 * @returns {LfoShape[]|null}
 */
function normLfoList(v, defs) {
  const count = defs.synth.lfoCount;
  if (v !== undefined && !Array.isArray(v)) return null;
  /** @type {LfoShape[]} */
  const out = [];
  for (let i = 0; i < count; i++) {
    if (v !== undefined && i < v.length) {
      const shape = normLfo(v[i]);
      if (shape === null) return null;
      out.push(shape);
    } else {
      out.push(defaultLfoShape());
    }
  }
  return out;
}

/**
 * @param {any} fx
 * @param {Defs} defs
 * @returns {Effect|null}
 */
function normEffect(fx, defs) {
  if (!isObj(fx) || !isId(fx.id)) return null;
  if (typeof fx.type !== 'string' || !has(defs.effects.types, fx.type)) return null;
  const on = normBool(fx.on, true);
  const params = normParams(fx.params, defs.effects.types[fx.type].params);
  // An effect saved before links existed has no link: that means ''.
  const link = fx.link === undefined ? '' : fx.link;
  if (on === null || params === null) return null;
  if (link !== '' && !isId(link)) return null;
  return { id: fx.id, type: fx.type, on, params, link };
}

/**
 * An effect for a mixer slot: like normEffect, plus `mix` (0..1, left out = 1). Its link is only
 * checked for its shape here ('' or a string); slotLinkAllowed checks where it may point.
 * @param {any} fx
 * @param {Defs} defs
 * @returns {SlotEffect|null}
 */
function normSlotEffect(fx, defs) {
  const base = normEffect(fx, defs);
  if (base === null) return null;
  const mix = normNum(fx.mix, 0, 1, DEFAULTS.slotMix);
  if (mix === null) return null;
  return { id: base.id, type: base.type, on: base.on, mix, params: base.params, link: base.link };
}

/**
 * True when an effect in the chain of `ownerId` may link to `link`: '' always; otherwise a
 * track that exists (in the song, or the track being added) and is not the chain's own track.
 * @param {Song} song
 * @param {string} ownerId   the track id of the chain
 * @param {any} link
 * @returns {boolean}
 */
function linkAllowed(song, ownerId, link) {
  if (link === '') return true;
  if (!isId(link) || link === ownerId) return false;
  return has(song.tracks, link);
}

/**
 * True when every effect of a track being added links somewhere allowed.
 * @param {Song} song
 * @param {Track} track
 * @returns {boolean}
 */
function trackLinksAllowed(song, track) {
  for (const fx of track.effects) if (!linkAllowed(song, track.id, fx.link)) return false;
  return true;
}

/**
 * @param {any} v
 * @param {Defs} defs
 * @returns {Effect[]|null}
 */
function normEffectList(v, defs) {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > defs.limits.maxEffects) return null;
  /** @type {Effect[]} */
  const out = [];
  for (const item of v) {
    const fx = normEffect(item, defs);
    if (fx === null || indexById(out, fx.id) >= 0) return null;
    out.push(fx);
  }
  return out;
}

/**
 * @param {any} n
 * @param {{min: number, max: number}} range  allowed pitches
 * @returns {Note|null}
 */
function normNote(n, range) {
  if (!isObj(n) || !isId(n.id) || range.max < range.min) return null;
  const start = normInt(n.start, 0, MAX_TICK - 1, undefined);
  const length = normInt(n.length, 1, MAX_TICK, undefined);
  const pitch = normInt(n.pitch, range.min, range.max, undefined);
  const vel = normNum(n.vel, RANGES.vel.min, RANGES.vel.max, DEFAULTS.noteVel);
  // A note saved before chance and repeat existed has neither: it always plays, once.
  const chance = normNum(n.chance, RANGES.chance.min, RANGES.chance.max, DEFAULTS.noteChance);
  const repeat = normInt(n.repeat, RANGES.repeat.min, RANGES.repeat.max, DEFAULTS.noteRepeat);
  // Song format 9: a note left without them sits in the middle, keeps its instrument's release
  // and does not slide (it sounds as every note did before).
  const pan = normNum(n.pan, RANGES.notePan.min, RANGES.notePan.max, DEFAULTS.notePan);
  const release = normNum(n.release, RANGES.release.min, RANGES.release.max, DEFAULTS.noteRelease);
  const slide = normNum(n.slide, RANGES.slide.min, RANGES.slide.max, DEFAULTS.noteSlide);
  if (start === null || length === null || pitch === null || vel === null || chance === null || repeat === null) return null;
  if (pan === null || release === null || slide === null) return null;
  // Song format 16: a note left without them plays at its own pitch, and plays.
  const semis = normInt(n.semis, RANGES.semis.min, RANGES.semis.max, DEFAULTS.noteSemis);
  const mute = normBool(n.mute, DEFAULTS.noteMute);
  if (semis === null || mute === null) return null;
  return { id: n.id, start, length, pitch, vel, chance, repeat, pan, release, slide, semis, mute };
}

/**
 * The row lengths of a pattern: { pitch: steps }. Left out = none. Every key must be a whole
 * number in the allowed pitches, written the plain way ("36", not "036"); steps are clamped.
 * @param {any} v
 * @param {{min: number, max: number}} range  allowed pitches
 * @returns {Object<string, number>|null}
 */
function normRowSteps(v, range) {
  /** @type {Object<string, number>} */
  const out = {};
  if (v === undefined) return out;
  if (!isObj(v)) return null;
  for (const key of Object.keys(v)) {
    const pitch = Number(key);
    if (!Number.isInteger(pitch) || String(pitch) !== key || pitch < range.min || pitch > range.max) return null;
    const steps = normInt(v[key], 1, MAX_PATTERN_STEPS, undefined);
    if (steps === null) return null;
    out[key] = steps;
  }
  return out;
}

/**
 * A clean copy of a note for a track of this kind, or null when it cannot be one (the same check
 * noteAdd uses). For song/validate.js, which builds whole patterns at once.
 * @param {any} note
 * @param {Defs} defs
 * @param {'synth'|'drums'} kind
 * @returns {Note|null}
 */
export function cleanNote(note, defs, kind) {
  return normNote(note, pitchRange(defs, kind));
}

/**
 * One instrument's part of a pattern, for a track of this kind: its notes (each checked like
 * noteAdd does, at most maxNotesPerPattern) and row lengths. Left-out notes or rowSteps = none.
 * @param {any} p
 * @param {Defs} defs
 * @param {'synth'|'drums'} kind
 * @returns {Part|null}
 */
function normPart(p, defs, kind) {
  if (!isObj(p)) return null;
  if (p.notes !== undefined && !isObj(p.notes)) return null;
  const keys = p.notes === undefined ? [] : Object.keys(p.notes);
  if (keys.length > defs.limits.maxNotesPerPattern) return null;
  const range = pitchRange(defs, kind);
  /** @type {Object<string, Note>} */
  const notes = {};
  for (const key of keys) {
    const note = normNote(p.notes[key], range);
    if (note === null || note.id !== key) return null;
    notes[key] = note;
  }
  const rowSteps = normRowSteps(p.rowSteps, range);
  if (rowSteps === null) return null;
  return { notes, rowSteps };
}

/**
 * A whole pattern with its parts. Every part must be of a track in the song; a part with nothing
 * in it is left out. With `lenient`, a part of a track that is not in the song is left out
 * instead of making the pattern invalid (patternRestore: the instrument was removed meanwhile).
 * @param {any} p
 * @param {Song} song
 * @param {Defs} defs
 * @param {boolean} lenient
 * @returns {Pattern|null}
 */
function normPattern(p, song, defs, lenient) {
  if (!isObj(p) || !isId(p.id)) return null;
  const name = normName(p.name, DEFAULTS.patternName);
  const color = normInt(p.color, -1, TRACK_COLORS - 1, DEFAULTS.patternColor);
  const lengthSteps = normInt(p.lengthSteps, 1, MAX_PATTERN_STEPS, DEFAULTS.patternSteps);
  const fixedSteps = normFixed(p.fixedSteps);
  if (name === null || color === null || lengthSteps === null || fixedSteps === undefined) return null;
  if (p.parts !== undefined && !isObj(p.parts)) return null;
  /** @type {Object<string, Part>} */
  const parts = {};
  for (const trackId of p.parts === undefined ? [] : Object.keys(p.parts)) {
    const track = getTrack(song, trackId);
    if (track === null) {
      if (lenient) continue;
      return null;
    }
    const part = normPart(p.parts[trackId], defs, track.kind);
    if (part === null) return null;
    if (!isEmpty(part.notes) || !isEmpty(part.rowSteps)) parts[trackId] = part;
  }
  return { id: p.id, name, color, lengthSteps, fixedSteps, parts };
}

/**
 * Item 126: a pattern's length set by hand: null (left out too) = Auto, else whole 1..1024 steps.
 * @param {any} v
 * @returns {number|null|undefined}  undefined when not usable
 */
function normFixed(v) {
  if (v === undefined || v === null) return null;
  if (!isNumber(v) || !Number.isInteger(v) || v < 1 || v > MAX_PATTERN_STEPS) return undefined;
  return v;
}

/**
 * A placement of one of the given patterns on a lane. lengthSteps left out = the pattern's
 * length, offsetSteps left out = 0, name left out = '', color left out = -1 (the pattern's colour).
 * @param {any} pl
 * @param {Object<string, Pattern>} patterns  where the pattern must be found
 * @param {Defs} defs
 * @returns {Placement|null}
 */
function normPlacement(pl, patterns, defs) {
  if (!isObj(pl) || !isId(pl.id) || !isId(pl.patternId) || !has(patterns, pl.patternId)) return null;
  const pattern = patterns[pl.patternId];
  const lane = normInt(pl.lane, 0, defs.limits.maxLanes - 1, undefined);
  const startStep = normInt(pl.startStep, 0, MAX_SONG_STEPS, undefined);
  const lengthSteps = normInt(pl.lengthSteps, 1, MAX_SONG_STEPS, pattern.lengthSteps);
  const offsetSteps = normInt(pl.offsetSteps, 0, MAX_PATTERN_STEPS - 1, DEFAULTS.placementOffset);
  const name = normName(pl.name, DEFAULTS.placementName);
  const color = normInt(pl.color, -1, TRACK_COLORS - 1, DEFAULTS.placementColor);
  const muted = normBool(pl.muted, DEFAULTS.placementMuted);
  // Song format 20 (item 96): ticks past the whole steps; left out = 0, and kept left out while 0.
  const startFine = normInt(pl.startFine, 0, TICKS_PER_STEP - 1, 0);
  const lengthFine = normInt(pl.lengthFine, 0, TICKS_PER_STEP - 1, 0);
  const offsetFine = normInt(pl.offsetFine, 0, TICKS_PER_STEP - 1, 0);
  if (lane === null || startStep === null || lengthSteps === null || offsetSteps === null || name === null || color === null || muted === null) return null;
  if (startFine === null || lengthFine === null || offsetFine === null || (startStep === MAX_SONG_STEPS && startFine > 0)) return null;
  /** @type {Placement} */
  const out = { id: pl.id, patternId: pl.patternId, lane, startStep, lengthSteps, offsetSteps, name, color, muted };
  if (startFine > 0) out.startFine = startFine;
  if (lengthFine > 0) out.lengthFine = lengthFine;
  if (offsetFine > 0) out.offsetFine = offsetFine;
  return out;
}

/** The fine fields of a block (song format 20, item 96). */
const FINE_KEYS = Object.freeze(['startFine', 'lengthFine', 'offsetFine']);

/**
 * A marker: a named place on the timeline. name left out = ''.
 * @param {any} m
 * @returns {Marker|null}
 */
function normMarker(m) {
  if (!isObj(m) || !isId(m.id)) return null;
  const step = normInt(m.step, 0, MAX_SONG_STEPS, undefined);
  const name = normName(m.name, DEFAULTS.markerName);
  if (step === null || name === null) return null;
  return { id: m.id, step, name };
}

/**
 * A whole track. Its mixer number must point at a mixer track of the song (left out = 0).
 * @param {any} t
 * @param {Defs} defs
 * @param {Song} song
 * @returns {Track|null}
 */
function normTrack(t, defs, song) {
  if (!isObj(t) || !isId(t.id) || t.id === MASTER) return null;
  if (!isTrackKind(t.kind)) return null;
  const kind = t.kind;
  const name = normName(t.name, kind === 'drums' ? 'Drums' : kind === 'sampler' ? 'Sampler' : 'Synth');
  const color = normInt(t.color, 0, TRACK_COLORS - 1, 0);
  const volume = normNum(t.volume, RANGES.volume.min, RANGES.volume.max, DEFAULTS.trackVolume);
  const pan = normNum(t.pan, RANGES.pan.min, RANGES.pan.max, 0);
  const mute = normBool(t.mute, false);
  const solo = normBool(t.solo, false);
  // A track saved before swing shares existed has none: it takes all of the song's swing.
  const swing = normNum(t.swing, RANGES.trackSwing.min, RANGES.trackSwing.max, DEFAULTS.trackSwing);
  const params = normParams(t.params, paramDefsFor(defs, kind));
  const effects = normEffectList(t.effects, defs);
  const mixer = t.mixer === undefined ? DEFAULTS.trackMixer : mixerIndex(song, t.mixer);
  if (name === null || color === null || volume === null || pan === null || mute === null ||
      solo === null || swing === null || mixer === null || params === null || effects === null) return null;
  /** @type {Mod[]|null} */
  let mods = [];
  /** @type {LfoShape[]|null} */
  let lfos = [];
  /** @type {LfoShape[]|null} */
  let curves = [];
  if (kind === 'synth') {
    mods = normModList(t.mods, defs);
    lfos = normLfoList(t.lfos, defs);
    curves = normCurveList(t.curves, defs);
    if (mods === null || lfos === null || curves === null) return null;
  } else {
    // A drum track and a sampler have no mods, no LFOs and no drawn curves.
    if (t.mods !== undefined && !(Array.isArray(t.mods) && t.mods.length === 0)) return null;
    if (t.lfos !== undefined && !(Array.isArray(t.lfos) && t.lfos.length === 0)) return null;
    if (t.curves !== undefined && !(Array.isArray(t.curves) && t.curves.length === 0)) return null;
  }
  const padNames = kind === 'drums' ? normPadNames(t.padNames, defs) : {};
  if (padNames === null) return null;
  // Macro names (format 19) belong to a synth; anything but none on another kind is invalid.
  const macroNames = kind === 'synth' ? normMacroNames(t.macroNames, defs) : (emptyOrMissing(t.macroNames) ? {} : null);
  if (macroNames === null) return null;
  // Pad sounds belong to a kit; anything but an empty set on another kind is invalid.
  const padSounds = kind === 'drums' ? normPadSounds(t.padSounds, defs, song) : (emptyOrMissing(t.padSounds) ? {} : null);
  if (padSounds === null) return null;
  // The sampler's sound (left out = none). Another kind has none: only null or left out.
  /** @type {import('./song.js').SoundRef|null|undefined} */
  let sound = null;
  if (kind === 'sampler') sound = t.sound === undefined ? null : normSound(t.sound, defs, song);
  else if (t.sound !== undefined && t.sound !== null) sound = undefined;
  if (sound === undefined) return null;
  // The arpeggiator (format 11; left out = Off). A kit has none: it always keeps the defaults.
  const arp = playsKeys(kind) ? normArp(t.arp, defs) : defaultArp(defs);
  if (arp === null) return null;
  // The sound it was given last (format 12; left out = not known).
  const preset = t.preset === undefined ? { id: '', name: '' } : normPreset(t.preset);
  if (preset === null) return null;
  /** @type {Track} */
  const out = { id: t.id, name, kind, color, volume, pan, mute, solo, swing, mixer, params, mods, lfos, curves, padNames, sound, padSounds, effects, arp, preset };
  if (Object.keys(macroNames).length > 0) out.macroNames = macroNames;
  return out;
}

/**
 * The name of the sound an instrument was given (format 12): { id, name }, both text (cut to fit).
 * Null when it is not shaped like one.
 * @param {any} raw
 * @returns {{id: string, name: string}|null}
 */
function normPreset(raw) {
  if (!isObj(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
  if (raw.id !== '' && !isId(raw.id)) return null;
  return { id: raw.id, name: raw.name.slice(0, MAX_NAME_LENGTH) };
}

/**
 * An arpeggiator's settings (song format 11): every param of Defs.arp, clamped; one left out gets
 * its default (and so does a whole arp left out). Null when it is not an object or a value is not
 * a number.
 * @param {any} raw
 * @param {Defs} defs
 * @returns {Object<string, number>|null}
 */
function normArp(raw, defs) {
  const out = defaultArp(defs);
  if (raw === undefined) return out;
  if (!isObj(raw)) return null;
  for (const def of defs.arp ? defs.arp.params : []) {
    if (!has(raw, def.id)) continue;
    const v = clampParam(def, raw[def.id]);
    if (v === null) return null;
    out[def.id] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// The ops. Each handler checks everything first, then changes the song, then returns the undo.

/** @typedef {(song: Song, e: Edit, defs: Defs) => (Edit|null)} Handler */

/** @type {Handler} */
function songSet(song, e, defs) {
  let value = null;
  let old;
  if (e.key === 'name') {
    value = normName(e.value, undefined);
    old = song.name;
  } else if (e.key === 'bpm') {
    value = normNum(e.value, defs.limits.bpmMin, defs.limits.bpmMax, undefined);
    old = song.bpm;
  } else if (e.key === 'swing') {
    value = normNum(e.value, RANGES.swing.min, RANGES.swing.max, undefined);
    old = song.swing;
  } else if (e.key === 'panLaw') {
    // Song format 9: which pan law the whole song uses (song.js PAN_LAWS). Not clamped: a law
    // this play-test does not know is refused.
    value = typeof e.value === 'string' && PAN_LAWS.includes(e.value) ? e.value : null;
    old = song.panLaw;
  } else {
    return null;
  }
  if (value === null) return null;
  /** @type {any} */ (song)[e.key] = value;
  return { op: OP.songSet, key: e.key, value: old };
}

/** @type {Handler} */
function trackAdd(song, e, defs) {
  const track = normTrack(e.track, defs, song);
  if (track === null || has(song.tracks, track.id)) return null;
  if (song.trackOrder.length >= defs.limits.maxTracks) return null;
  if (!trackLinksAllowed(song, track)) return null;
  const index = normIndex(e.index, song.trackOrder.length, false);
  if (index === null) return null;
  song.tracks[track.id] = track;
  song.trackOrder.splice(index, 0, track.id);
  return { op: OP.trackRemove, trackId: track.id };
}

/** @type {Handler} */
function trackRemove(song, e) {
  const track = getTrack(song, e.trackId);
  if (track === null) return null;
  const id = track.id;
  const index = song.trackOrder.indexOf(id);
  // What this instrument plays in every pattern goes with it (the patterns themselves stay).
  /** @type {Object<string, Part>} */
  const parts = {};
  for (const pid of Object.keys(song.patterns)) {
    if (has(song.patterns[pid].parts, id)) parts[pid] = copyPlain(song.patterns[pid].parts[id]);
  }
  // Effects elsewhere (other tracks, master) that link to this track lose their link.
  /** @type {Effect[]} */
  const linked = [];
  /** @type {Edit[]} */
  const relink = [];
  /**
   * @param {string} ownerId
   * @param {Effect[]} chain
   */
  const collect = (ownerId, chain) => {
    for (const fx of chain) {
      if (fx.link === id) {
        linked.push(fx);
        relink.push({ op: OP.fxSet, trackId: ownerId, fxId: fx.id, key: 'link', value: id });
      }
    }
  };
  for (const tid of song.trackOrder) if (tid !== id && has(song.tracks, tid)) collect(tid, song.tracks[tid].effects);

  const restore = { op: OP.trackRestore, track: copyPlain(track), index, parts };
  for (const pid of Object.keys(parts)) delete song.patterns[pid].parts[id];
  delete song.tracks[id];
  if (index >= 0) song.trackOrder.splice(index, 1);
  for (const fx of linked) fx.link = '';
  if (relink.length === 0) return restore;
  // Put the track back first, then the links to it.
  return { op: OP.batch, edits: [restore].concat(relink) };
}

/** @type {Handler} */
function trackRestore(song, e, defs) {
  // A file sound the track played that is no longer in the song's table (a friend removed it while
  // the track was gone) is left out, as a part of a pattern that is gone is: the sampler comes back
  // without a sound, the pad plays its drum again.
  const track = normTrack(withoutGoneSounds(e.track, song), defs, song);
  if (track === null || has(song.tracks, track.id)) return null;
  if (song.trackOrder.length >= defs.limits.maxTracks) return null;
  if (!trackLinksAllowed(song, track)) return null;
  const index = normIndex(e.index, song.trackOrder.length, false);
  if (index === null) return null;

  // The instrument's part of each pattern. A pattern that is gone by now is skipped (its part
  // has nowhere to go); a part that is not valid makes the whole edit invalid.
  if (e.parts !== undefined && !isObj(e.parts)) return null;
  /** @type {Object<string, Part>} */
  const parts = {};
  for (const pid of e.parts === undefined ? [] : Object.keys(e.parts)) {
    const part = normPart(e.parts[pid], defs, track.kind);
    if (part === null) return null;
    if (getPattern(song, pid) === null) continue;
    if (!isEmpty(part.notes) || !isEmpty(part.rowSteps)) parts[pid] = part;
  }

  song.tracks[track.id] = track;
  song.trackOrder.splice(index, 0, track.id);
  for (const pid of Object.keys(parts)) song.patterns[pid].parts[track.id] = parts[pid];
  return { op: OP.trackRemove, trackId: track.id };
}

/**
 * A copy of a raw track without the file sounds the song's table does not have (anything else is
 * left as it is, for normTrack to judge).
 * @param {any} t
 * @param {Song} song
 * @returns {any}
 */
function withoutGoneSounds(t, song) {
  if (!isObj(t)) return t;
  const table = soundTable(song);
  /** @param {any} ref @returns {boolean} */
  const gone = (ref) => isObj(ref) && ref.kind === 'file' && !(isId(ref.id) && has(table, ref.id));
  let out = t;
  if (gone(t.sound)) out = Object.assign({}, out, { sound: null });
  if (isObj(t.padSounds) && Object.keys(t.padSounds).some((k) => gone(t.padSounds[k]))) {
    /** @type {Object<string, any>} */
    const pads = {};
    for (const k of Object.keys(t.padSounds)) if (!gone(t.padSounds[k])) pads[k] = t.padSounds[k];
    out = Object.assign({}, out, { padSounds: pads });
  }
  return out;
}

/** @type {Handler} */
function trackSet(song, e, defs) {
  const track = getTrack(song, e.trackId);
  if (track === null) return null;
  if (e.key === 'preset') {
    const p = normPreset(e.value);
    if (p === null) return null;
    const was = track.preset ? copyPlain(track.preset) : { id: '', name: '' };
    track.preset = p;
    return { op: OP.trackSet, trackId: track.id, key: 'preset', value: was };
  }
  if (e.key === 'sound') {
    // A sampler's sound: a SoundRef or null (copied in, the old one copied out for the undo).
    if (track.kind !== 'sampler') return null;
    const ref = normSound(e.value, defs, song);
    if (ref === undefined) return null;
    const was = track.sound === undefined ? null : copyPlain(track.sound);
    track.sound = ref;
    return { op: OP.trackSet, trackId: track.id, key: 'sound', value: was };
  }
  let value = null;
  if (e.key === 'name') value = normName(e.value, undefined);
  else if (e.key === 'color') value = normInt(e.value, 0, TRACK_COLORS - 1, undefined);
  else if (e.key === 'volume') value = normNum(e.value, RANGES.volume.min, RANGES.volume.max, undefined);
  else if (e.key === 'pan') value = normNum(e.value, RANGES.pan.min, RANGES.pan.max, undefined);
  else if (e.key === 'mute' || e.key === 'solo') value = normBool(e.value, undefined);
  else if (e.key === 'swing') value = normNum(e.value, RANGES.trackSwing.min, RANGES.trackSwing.max, undefined);
  else if (e.key === 'mixer') value = mixerIndex(song, e.value);
  else return null;
  if (value === null) return null;
  const old = /** @type {any} */ (track)[e.key];
  /** @type {any} */ (track)[e.key] = value;
  return { op: OP.trackSet, trackId: track.id, key: e.key, value: old };
}

/** @type {Handler} */
function trackMove(song, e) {
  const track = getTrack(song, e.trackId);
  if (track === null) return null;
  const from = song.trackOrder.indexOf(track.id);
  if (from < 0) return null;
  const to = normIndex(e.index, song.trackOrder.length - 1, true);
  if (to === null) return null;
  song.trackOrder.splice(from, 1);
  song.trackOrder.splice(to, 0, track.id);
  return { op: OP.trackMove, trackId: track.id, index: from };
}

/** @type {Handler} */
function paramSet(song, e, defs) {
  const track = getTrack(song, e.trackId);
  if (track === null) return null;
  const def = paramDefFor(defs, track.kind, e.param);
  if (def === null) return null;
  const value = clampParam(def, e.value);
  if (value === null) return null;
  const old = has(track.params, def.id) ? track.params[def.id] : def.default;
  track.params[def.id] = value;
  return { op: OP.paramSet, trackId: track.id, param: def.id, value: old };
}

/** @type {Handler} */
function arpSet(song, e, defs) {
  const track = getTrack(song, e.trackId);
  if (track === null || !playsKeys(track.kind)) return null;
  const arpDefs = defs.arp;
  if (!arpDefs || typeof e.key !== 'string' || !has(arpDefs.byId, e.key)) return null;
  const def = arpDefs.byId[e.key];
  const value = clampParam(def, e.value);
  if (value === null) return null;
  if (!isObj(track.arp)) track.arp = defaultArp(defs);
  const old = has(track.arp, def.id) ? track.arp[def.id] : def.default;
  track.arp[def.id] = value;
  return { op: OP.arpSet, trackId: track.id, key: def.id, value: old };
}

/** @type {Handler} */
function patchLoad(song, e, defs) {
  const track = getTrack(song, e.trackId);
  if (track === null) return null;
  const params = normParams(e.params, paramDefsFor(defs, track.kind));
  if (params === null) return null;
  /** @type {Mod[]|null} */
  let mods = [];
  /** @type {LfoShape[]|null} */
  let lfos = [];
  /** @type {LfoShape[]|null} */
  let curves = [];
  if (track.kind === 'synth') {
    mods = normModList(e.mods, defs);
    lfos = normLfoList(e.lfos, defs);
    curves = normCurveList(e.curves, defs);
    if (mods === null || lfos === null || curves === null) return null;
  } else {
    if (e.mods !== undefined && !(Array.isArray(e.mods) && e.mods.length === 0)) return null;
    if (e.lfos !== undefined && !(Array.isArray(e.lfos) && e.lfos.length === 0)) return null;
    if (e.curves !== undefined && !(Array.isArray(e.curves) && e.curves.length === 0)) return null;
  }
  // A kit brings its own pad names and pad sounds (none when it has none); a synth or sampler
  // patch has no pads.
  const padNames = track.kind === 'drums' ? normPadNames(e.padNames, defs) : {};
  if (padNames === null) return null;
  const padSounds = track.kind === 'drums' ? normPadSounds(e.padSounds, defs, song) : (emptyOrMissing(e.padSounds) ? {} : null);
  if (padSounds === null) return null;
  // A synth patch brings its own macro names (format 19; none when it has none).
  const macroNames = track.kind === 'synth' ? normMacroNames(e.macroNames, defs) : (emptyOrMissing(e.macroNames) ? {} : null);
  if (macroNames === null) return null;
  // A sampler patch may bring its sound (left out = keep the one it has); other kinds have none.
  /** @type {import('./song.js').SoundRef|null|undefined} */
  let sound = track.kind === 'sampler' ? (track.sound === undefined ? null : track.sound) : null;
  if (e.sound !== undefined) {
    if (track.kind !== 'sampler') return null;
    sound = normSound(e.sound, defs, song);
    if (sound === undefined) return null;
  }
  /** @type {Edit} */
  const undo = {
    op: OP.patchLoad, trackId: track.id,
    params: copyPlain(track.params), mods: copyPlain(track.mods), lfos: copyPlain(track.lfos),
    curves: copyPlain(track.curves || []),
    padNames: copyPlain(track.padNames || {}),
  };
  if (track.kind === 'drums') undo.padSounds = copyPlain(track.padSounds || {});
  if (track.kind === 'synth') undo.macroNames = copyPlain(track.macroNames || {});
  if (track.kind === 'sampler') undo.sound = track.sound === undefined ? null : copyPlain(track.sound);
  // Its name (format 12; left out = the name stays).
  /** @type {{id: string, name: string}|null} */
  let preset = null;
  if (e.preset !== undefined) {
    preset = normPreset(e.preset);
    if (preset === null) return null;
    undo.preset = track.preset ? copyPlain(track.preset) : { id: '', name: '' };
  }
  if (preset !== null) track.preset = preset;
  track.params = params;
  track.mods = mods;
  track.lfos = lfos;
  track.curves = curves;
  track.padNames = padNames;
  if (Object.keys(macroNames).length > 0) track.macroNames = macroNames; else delete track.macroNames;
  track.padSounds = padSounds;
  track.sound = sound === null ? null : copyPlain(sound);
  return undo;
}

/** @type {Handler} */
function modAdd(song, e, defs) {
  const track = getTrack(song, e.trackId);
  if (track === null || track.kind !== 'synth') return null;
  if (track.mods.length >= defs.synth.maxMods) return null;
  const mod = normMod(e.mod, defs);
  if (mod === null || indexById(track.mods, mod.id) >= 0) return null;
  const index = normIndex(e.index, track.mods.length, false);
  if (index === null) return null;
  track.mods.splice(index, 0, mod);
  return { op: OP.modRemove, trackId: track.id, modId: mod.id };
}

/** @type {Handler} */
function modRemove(song, e) {
  const track = getTrack(song, e.trackId);
  if (track === null) return null;
  const index = indexById(track.mods, e.modId);
  if (index < 0) return null;
  const mod = track.mods[index];
  track.mods.splice(index, 1);
  return { op: OP.modAdd, trackId: track.id, mod: copyPlain(mod), index };
}

/** @type {Handler} */
function modSet(song, e, defs) {
  const track = getTrack(song, e.trackId);
  if (track === null) return null;
  const index = indexById(track.mods, e.modId);
  if (index < 0) return null;
  const mod = track.mods[index];
  let value = null;
  if (e.key === 'source') value = isSource(defs, e.value) ? e.value : null;
  else if (e.key === 'target') value = isModTarget(defs, e.value) ? e.value : null;
  else if (e.key === 'amount') value = normNum(e.value, RANGES.amount.min, RANGES.amount.max, undefined);
  else if (e.key === 'curve') value = normNum(e.value, -1, 1, undefined);
  else if (e.key === 'via') value = e.value === '' || isSource(defs, e.value) ? e.value : null;
  else if (e.key === 'way') value = normWay(e.value);
  else if (e.key === 'on') value = normBool(e.value, undefined);
  else return null;
  if (value === null) return null;
  const old = /** @type {any} */ (mod)[e.key];
  /** @type {any} */ (mod)[e.key] = value;
  return { op: OP.modSet, trackId: track.id, modId: mod.id, key: e.key, value: old };
}

/** @type {Handler} */
function padName(song, e, defs) {
  const track = getTrack(song, e.trackId);
  if (track === null || track.kind !== 'drums') return null;
  if (typeof e.pad !== 'string' || !defs.drums.pads.some((p) => p.id === e.pad)) return null;
  const name = normName(e.name, undefined);
  if (name === null) return null;
  if (!isObj(track.padNames)) track.padNames = {};
  const old = has(track.padNames, e.pad) ? track.padNames[e.pad] : '';
  if (name === '') delete track.padNames[e.pad]; else track.padNames[e.pad] = name;
  return { op: OP.padName, trackId: track.id, pad: e.pad, name: old };
}

/** @type {Handler} */
function macroName(song, e, defs) {
  const track = getTrack(song, e.trackId);
  if (track === null || track.kind !== 'synth') return null;
  if (typeof e.macro !== 'string' || !/^macro[1-9][0-9]*$/.test(e.macro) || Number(e.macro.slice(5)) > defs.synth.macroCount) return null;
  const name = normName(e.name, undefined);
  if (name === null) return null;
  const names = isObj(track.macroNames) ? track.macroNames : {};
  const old = has(names, e.macro) ? names[e.macro] : '';
  if (name === '') delete names[e.macro]; else names[e.macro] = name;
  if (Object.keys(names).length > 0) track.macroNames = names; else delete track.macroNames;
  return { op: OP.macroName, trackId: track.id, macro: e.macro, name: old };
}

/** @type {Handler} */
function padSound(song, e, defs) {
  const track = getTrack(song, e.trackId);
  if (track === null || track.kind !== 'drums') return null;
  if (typeof e.pad !== 'string' || !defs.drums.pads.some((p) => p.id === e.pad)) return null;
  const ref = normSound(e.sound, defs, song);
  if (ref === undefined) return null;
  if (!isObj(track.padSounds)) track.padSounds = {};
  const old = has(track.padSounds, e.pad) ? copyPlain(track.padSounds[e.pad]) : null;
  if (ref === null) delete track.padSounds[e.pad]; else track.padSounds[e.pad] = ref;
  return { op: OP.padSound, trackId: track.id, pad: e.pad, sound: old };
}

/** @type {Handler} */
function lfoSet(song, e) {
  const track = getTrack(song, e.trackId);
  if (track === null || track.kind !== 'synth') return null;
  const index = exactIndex(e.index, track.lfos.length);
  if (index === null) return null;
  const shape = normLfo(e.shape);
  if (shape === null) return null;
  const old = copyPlain(track.lfos[index]);
  track.lfos[index] = shape;
  return { op: OP.lfoSet, trackId: track.id, index, shape: old };
}

/** @type {Handler} */
function curveSet(song, e) {
  const track = getTrack(song, e.trackId);
  if (track === null || track.kind !== 'synth' || !Array.isArray(track.curves)) return null;
  const index = exactIndex(e.index, track.curves.length);
  if (index === null) return null;
  const shape = normLfo(e.shape);
  if (shape === null) return null;
  const old = copyPlain(track.curves[index]);
  track.curves[index] = shape;
  return { op: OP.curveSet, trackId: track.id, index, shape: old };
}

/** @type {Handler} */
function fxAdd(song, e, defs) {
  const chain = getChain(song, e.trackId);
  if (chain === null || chain.length >= defs.limits.maxEffects) return null;
  const fx = normEffect(e.fx, defs);
  if (fx === null || indexById(chain, fx.id) >= 0) return null;
  if (!linkAllowed(song, e.trackId, fx.link)) return null;
  const index = normIndex(e.index, chain.length, false);
  if (index === null) return null;
  chain.splice(index, 0, fx);
  return { op: OP.fxRemove, trackId: e.trackId, fxId: fx.id };
}

/** @type {Handler} */
function fxRemove(song, e) {
  const chain = getChain(song, e.trackId);
  if (chain === null) return null;
  const index = indexById(chain, e.fxId);
  if (index < 0) return null;
  const fx = chain[index];
  chain.splice(index, 1);
  return { op: OP.fxAdd, trackId: e.trackId, fx: copyPlain(fx), index };
}

/** @type {Handler} */
function fxMove(song, e) {
  const chain = getChain(song, e.trackId);
  if (chain === null) return null;
  const from = indexById(chain, e.fxId);
  if (from < 0) return null;
  const to = normIndex(e.index, chain.length - 1, true);
  if (to === null) return null;
  const fx = chain[from];
  chain.splice(from, 1);
  chain.splice(to, 0, fx);
  return { op: OP.fxMove, trackId: e.trackId, fxId: fx.id, index: from };
}

/** @type {Handler} */
function fxSet(song, e, defs) {
  const chain = getChain(song, e.trackId);
  if (chain === null) return null;
  const index = indexById(chain, e.fxId);
  if (index < 0) return null;
  const fx = chain[index];
  if (e.key === 'on') {
    const on = normBool(e.value, undefined);
    if (on === null) return null;
    const old = fx.on;
    fx.on = on;
    return { op: OP.fxSet, trackId: e.trackId, fxId: fx.id, key: 'on', value: old };
  }
  if (e.key === 'link') {
    if (typeof e.value !== 'string' || !linkAllowed(song, e.trackId, e.value)) return null;
    const old = typeof fx.link === 'string' ? fx.link : '';
    fx.link = e.value;
    return { op: OP.fxSet, trackId: e.trackId, fxId: fx.id, key: 'link', value: old };
  }
  const type = defs.effects.types[fx.type];
  if (!type || typeof e.key !== 'string' || !has(type.byId, e.key)) return null;
  const def = type.byId[e.key];
  const value = clampParam(def, e.value);
  if (value === null) return null;
  const old = has(fx.params, def.id) ? fx.params[def.id] : def.default;
  fx.params[def.id] = value;
  return { op: OP.fxSet, trackId: e.trackId, fxId: fx.id, key: def.id, value: old };
}

// ---------------------------------------------------------------------------
// The mixer (song format 5).

/** @type {Handler} */
function mixSet(song, e, defs) {
  const m = mixerIndex(song, e.mixer);
  if (m === null) return null;
  const mt = song.mixer[m];
  if (e.key === 'limiter' || e.key === 'ceiling') return masterLimiterSet(song, e, defs);
  let value = null;
  if (e.key === 'name') value = normName(e.value, undefined);
  else if (e.key === 'color') value = normInt(e.value, -1, TRACK_COLORS - 1, undefined);
  else if (e.key === 'volume') value = normNum(e.value, RANGES.volume.min, RANGES.volume.max, undefined);
  else if (e.key === 'pan') value = normNum(e.value, RANGES.pan.min, RANGES.pan.max, undefined);
  else if (e.key === 'mute') value = normBool(e.value, undefined);
  else if (e.key === 'solo') value = m === 0 ? null : normBool(e.value, undefined);
  else return null;
  if (value === null) return null;
  const old = /** @type {any} */ (mt)[e.key];
  /** @type {any} */ (mt)[e.key] = value;
  return { op: OP.mixSet, mixer: m, key: e.key, value: old };
}

/**
 * The master's safety limiter (item 62): mixSet on mixer 0 with key 'limiter' (true / false) or
 * 'ceiling' (dB, in the range of defs.effects.masterLimiter.ceiling). A value at its default is
 * left out of the song (the field is deleted), so a song that never touched them, or put them back,
 * is exactly the song it was before the switch existed (and hashes the same).
 * @param {Song} song
 * @param {any} e
 * @param {Defs} defs
 * @returns {Edit|null}
 */
function masterLimiterSet(song, e, defs) {
  if (e.mixer !== 0) return null;
  const mt = /** @type {any} */ (song.mixer[0]);
  const ml = defs && defs.effects ? defs.effects.masterLimiter : undefined;
  if (e.key === 'limiter') {
    const value = normBool(e.value, undefined);
    if (value === null) return null;
    const old = mt.limiter !== false;
    if (value) delete mt.limiter; else mt.limiter = false;
    return { op: OP.mixSet, mixer: 0, key: 'limiter', value: old };
  }
  if (!ml) return null;
  const def = ml.ceiling;
  const value = normNum(e.value, def.min, def.max, undefined);
  if (value === null) return null;
  const old = typeof mt.ceiling === 'number' ? mt.ceiling : def.default;
  if (value === def.default) delete mt.ceiling; else mt.ceiling = value;
  return { op: OP.mixSet, mixer: 0, key: 'ceiling', value: old };
}

/** @type {Handler} */
function mixFxPut(song, e, defs) {
  const m = mixerIndex(song, e.mixer);
  if (m === null) return null;
  const mt = song.mixer[m];
  const slot = slotIndex(mt, e.slot);
  if (slot === null || mt.slots[slot] !== null) return null;
  const fx = normSlotEffect(e.effect, defs);
  if (fx === null || idInMixer(song, fx.id) || !slotLinkAllowed(song, m, fx.link)) return null;
  mt.slots[slot] = fx;
  return { op: OP.mixFxRemove, mixer: m, slot, fxId: fx.id };
}

/** @type {Handler} */
function mixFxRemove(song, e) {
  const m = mixerIndex(song, e.mixer);
  if (m === null) return null;
  const mt = song.mixer[m];
  const slot = slotIndex(mt, e.slot);
  if (slot === null) return null;
  const fx = mt.slots[slot];
  if (!fx) return null;
  if (e.fxId !== undefined && e.fxId !== fx.id) return null;
  mt.slots[slot] = null;
  return { op: OP.mixFxPut, mixer: m, slot, effect: copyPlain(fx) };
}

/** @type {Handler} */
function mixFxMove(song, e) {
  const m = mixerIndex(song, e.mixer);
  const tm = e.toMixer === undefined ? m : mixerIndex(song, e.toMixer);
  if (m === null || tm === null) return null;
  const from = slotIndex(song.mixer[m], e.from);
  const to = slotIndex(song.mixer[tm], e.to);
  if (from === null || to === null || (m === tm && from === to)) return null;
  const a = song.mixer[m].slots[from];
  if (!a) return null;
  if (e.fxId !== undefined && e.fxId !== a.id) return null;
  const b = song.mixer[tm].slots[to];
  // Each effect must be allowed to listen where it lands.
  if (!slotLinkAllowed(song, tm, a.link)) return null;
  if (b && !slotLinkAllowed(song, m, b.link)) return null;
  song.mixer[m].slots[from] = b;
  song.mixer[tm].slots[to] = a;
  return { op: OP.mixFxMove, mixer: tm, from: to, toMixer: m, to: from, fxId: a.id };
}

/** @type {Handler} */
function mixFxSet(song, e, defs) {
  const at = findSlotFx(song, e.fxId);
  if (at === null) return null;
  const fx = at.fx;
  if (e.key === 'on') {
    const on = normBool(e.value, undefined);
    if (on === null) return null;
    const old = fx.on;
    fx.on = on;
    return { op: OP.mixFxSet, fxId: fx.id, key: 'on', value: old };
  }
  if (e.key === 'mix') {
    const mix = normNum(e.value, 0, 1, undefined);
    if (mix === null) return null;
    const old = fx.mix;
    fx.mix = mix;
    return { op: OP.mixFxSet, fxId: fx.id, key: 'mix', value: old };
  }
  if (e.key === 'link') {
    if (!slotLinkAllowed(song, at.mixer, e.value)) return null;
    const old = fx.link;
    fx.link = e.value;
    return { op: OP.mixFxSet, fxId: fx.id, key: 'link', value: old };
  }
  if (e.key === 'type') {
    if (typeof e.value !== 'string' || !has(defs.effects.types, e.value) || e.value === fx.type) return null;
    /** @type {SlotEffect} */
    const fresh = { id: fx.id, type: e.value, on: fx.on, mix: fx.mix, params: normParams(undefined, defs.effects.types[e.value].params) || {}, link: fx.link };
    const old = copyPlain(fx);
    song.mixer[at.mixer].slots[at.slot] = fresh;
    return { op: OP.batch, edits: [
      { op: OP.mixFxRemove, mixer: at.mixer, slot: at.slot, fxId: fx.id },
      { op: OP.mixFxPut, mixer: at.mixer, slot: at.slot, effect: old },
    ] };
  }
  return null;
}

/** @type {Handler} */
function mixFxParam(song, e, defs) {
  const at = findSlotFx(song, e.fxId);
  if (at === null) return null;
  const fx = at.fx;
  const type = defs.effects.types[fx.type];
  if (!type || typeof e.param !== 'string' || !has(type.byId, e.param)) return null;
  const def = type.byId[e.param];
  const value = clampParam(def, e.value);
  if (value === null) return null;
  const old = has(fx.params, def.id) ? fx.params[def.id] : def.default;
  fx.params[def.id] = value;
  return { op: OP.mixFxParam, fxId: fx.id, param: def.id, value: old };
}

// ---------------------------------------------------------------------------
// Mixer routes (song format 8).

/**
 * The sending track and the route an edit names, checked: `mixer` a numbered mixer track, `to` a
 * mixer track it may be routed into (no loop, not itself). Null when the edit is not valid.
 * @param {Song} song
 * @param {Edit} e
 * @returns {{m: number, to: number, routes: import('./routes.js').Route[]}|null}
 */
function routeTarget(song, e) {
  const m = mixerIndex(song, e.mixer);
  const to = mixerIndex(song, e.to);
  if (m === null || to === null || m === 0) return null;
  if (routeRefusal(song, m, to) !== '') return null;
  const routes = song.mixer[m].routes;
  if (!Array.isArray(routes)) return null;
  return { m, to, routes };
}

/**
 * The amount an edit asks for: 0..1 (clamped); left out = `fallback`. Null when it is not a number.
 * @param {any} v
 * @param {number} fallback
 * @returns {number|null}
 */
function routeAmount(v, fallback) {
  return normNum(v, 0, 1, fallback);
}

/**
 * Puts a route into a track's list at its place (the list stays in the order of `to`).
 * @param {import('./routes.js').Route[]} routes
 * @param {number} to
 * @param {number} amount
 * @returns {void}
 */
function insertRoute(routes, to, amount) {
  let at = 0;
  while (at < routes.length && routes[at].to < to) at++;
  routes.splice(at, 0, { to, amount });
}

/** @type {Handler} */
function mixRouteSet(song, e) {
  const t = routeTarget(song, e);
  if (t === null) return null;
  const there = routeOf(song, t.m, t.to);
  const amount = routeAmount(e.amount, there ? there.amount : DEFAULTS.routeAmount);
  if (amount === null) return null;
  if (there) {
    const old = there.amount;
    there.amount = amount;
    return { op: OP.mixRouteSet, mixer: t.m, to: t.to, amount: old };
  }
  insertRoute(t.routes, t.to, amount);
  return { op: OP.mixRouteRemove, mixer: t.m, to: t.to };
}

/** @type {Handler} */
function mixRouteRemove(song, e) {
  const m = mixerIndex(song, e.mixer);
  const to = mixerIndex(song, e.to);
  if (m === null || to === null || m === 0) return null;
  const routes = song.mixer[m].routes;
  if (!Array.isArray(routes)) return null;
  const at = routes.findIndex((r) => r.to === to);
  if (at < 0) return null;
  const old = routes[at].amount;
  routes.splice(at, 1);
  return { op: OP.mixRouteSet, mixer: m, to, amount: old };
}

/** @type {Handler} */
function mixRouteOnly(song, e) {
  const t = routeTarget(song, e);
  if (t === null) return null;
  const there = routeOf(song, t.m, t.to);
  const amount = routeAmount(e.amount, there ? there.amount : DEFAULTS.routeAmount);
  if (amount === null) return null;
  /** @type {Edit[]} */
  const undo = [];
  if (!there) undo.push({ op: OP.mixRouteRemove, mixer: t.m, to: t.to });
  for (const r of t.routes) undo.push({ op: OP.mixRouteSet, mixer: t.m, to: r.to, amount: r.amount });
  t.routes.splice(0, t.routes.length, { to: t.to, amount });
  return { op: OP.batch, edits: undo };
}

/**
 * Shared by patternAdd and patternRestore: check and add a pattern (and placements of it).
 * @param {Song} song
 * @param {Edit} e
 * @param {Defs} defs
 * @param {boolean} restore   patternRestore: placements come along, parts of missing tracks are left out
 * @returns {Edit|null}
 */
function addPattern(song, e, defs, restore) {
  const pattern = normPattern(e.pattern, song, defs, restore);
  if (pattern === null || has(song.patterns, pattern.id) || has(autoTable(song), pattern.id)) return null;
  if (song.patternOrder.length >= defs.limits.maxPatterns) return null;
  const index = normIndex(e.index, song.patternOrder.length, false);
  if (index === null) return null;

  /** @type {Placement[]} */
  const placements = [];
  if (restore) {
    if (e.placements !== undefined && !Array.isArray(e.placements)) return null;
    const raw = e.placements === undefined ? [] : e.placements;
    if (Object.keys(song.placements).length + raw.length > MAX_PLACEMENTS) return null;
    /** @type {Object<string, Pattern>} */
    const only = {};
    only[pattern.id] = pattern;
    for (const item of raw) {
      const pl = normPlacement(item, only, defs);
      if (pl === null || has(song.placements, pl.id) || indexById(placements, pl.id) >= 0) return null;
      placements.push(pl);
    }
  }

  song.patterns[pattern.id] = pattern;
  song.patternOrder.splice(index, 0, pattern.id);
  for (const pl of placements) song.placements[pl.id] = pl;
  return { op: OP.patternRemove, patternId: pattern.id };
}

/** @type {Handler} */
function patternAdd(song, e, defs) {
  return addPattern(song, e, defs, false);
}

/** @type {Handler} */
function patternRestore(song, e, defs) {
  return addPattern(song, e, defs, true);
}

/** @type {Handler} */
function patternRemove(song, e) {
  const pattern = getPattern(song, e.patternId);
  if (pattern === null) return null;
  const index = song.patternOrder.indexOf(pattern.id);
  /** @type {Placement[]} */
  const placements = [];
  for (const plid of Object.keys(song.placements)) {
    if (song.placements[plid].patternId === pattern.id) placements.push(copyPlain(song.placements[plid]));
  }
  const restore = { op: OP.patternRestore, pattern: copyPlain(pattern), index: index < 0 ? song.patternOrder.length : index, placements };
  for (const pl of placements) delete song.placements[pl.id];
  delete song.patterns[pattern.id];
  if (index >= 0) song.patternOrder.splice(index, 1);
  return restore;
}

/** @type {Handler} */
function patternFit(song, e) {
  if (!isId(e.patternId) || !has(song.patterns, e.patternId)) return null;
  let floor = 0;
  if (e.floor !== undefined) {
    if (!isNumber(e.floor) || !Number.isInteger(e.floor) || e.floor < 1 || e.floor > MAX_PATTERN_STEPS) return null;
    floor = e.floor;
  }
  /** @type {Array<[string, number, number]>} */
  const told = [];
  if (e.blocks !== undefined) {
    if (!isObj(e.blocks)) return null;
    const ids = Object.keys(e.blocks);
    if (ids.length > MAX_PLACEMENTS) return null;
    for (const id of ids) {
      const v = e.blocks[id];
      if (!isId(id) || !Array.isArray(v) || v.length !== 2) return null;
      for (const x of v) if (!isNumber(x) || !Number.isInteger(x) || x < 1 || x > MAX_SONG_STEPS) return null;
      told.push([id, v[0], v[1]]);
    }
  }
  const pattern = song.patterns[e.patternId];
  const old = pattern.lengthSteps;
  // Item 126: a length set by hand wins over what is in the pattern.
  const fixed = isNumber(pattern.fixedSteps) ? pattern.fixedSteps : 0;
  const want = fixed > 0 ? fixed : Math.min(MAX_PATTERN_STEPS, Math.max(contentSteps(pattern), floor));
  /** @type {Object<string, number[]>} the blocks the undo has to name (see below) */
  const backBlocks = {};
  let anyBack = false;
  // Item 93: an undo's own blocks first: each that is still as long as this fit left it gets the
  // length it had before (when nobody changed it since) and does not follow the pattern this time.
  /** @type {Set<string>} */
  const done = new Set();
  for (const [id, from, to] of told) {
    const pl = has(song.placements, id) ? song.placements[id] : null;
    if (!pl || pl.patternId !== pattern.id || pl.lengthSteps !== from) continue;
    pl.lengthSteps = to;
    backBlocks[id] = [to, from];
    anyBack = true;
    done.add(id);
  }
  if (want !== old) {
    /** @type {Set<string>} */
    const followed = new Set();
    // Blocks that were as long as the pattern follow it (up to the next block on their lane).
    for (const pl of Object.values(song.placements)) {
      if (done.has(pl.id) || pl.patternId !== pattern.id || pl.lengthSteps !== old || (pl.offsetSteps || 0) !== 0 || isFine(pl)) continue;
      // In ticks (song format 20: the block or the next one may start on a part of a step); the block
      // stays a whole number of steps long.
      const from = placeStartTicks(pl);
      const end = placeEndTicks(pl);
      let roomTicks = MAX_SONG_STEPS * TICKS_PER_STEP - from;
      for (const q of Object.values(song.placements)) {
        const qs = placeStartTicks(q);
        if (q.id !== pl.id && q.lane === pl.lane && qs >= end) roomTicks = Math.min(roomTicks, qs - from);
      }
      const room = Math.floor(roomTicks / TICKS_PER_STEP);
      const len = Math.max(1, Math.min(want, room));
      // Item 93: stopped short by the next block, it no longer matches the pattern's length, so the
      // fit that undoes this one could not tell it followed: the undo names it.
      if (len !== want && len !== pl.lengthSteps) { backBlocks[pl.id] = [len, pl.lengthSteps]; anyBack = true; }
      pl.lengthSteps = len;
      followed.add(pl.id);
    }
    // Item 93: a block that did not follow but happens to be as long as the pattern is now would be
    // taken for one that follows by the fit that undoes this one: the undo names it too (to stay).
    for (const pl of Object.values(song.placements)) {
      if (done.has(pl.id) || followed.has(pl.id) || pl.patternId !== pattern.id || pl.lengthSteps !== want || (pl.offsetSteps || 0) !== 0 || isFine(pl)) continue;
      backBlocks[pl.id] = [want, want];
      anyBack = true;
    }
    pattern.lengthSteps = want;
  }
  /** @type {Edit} */
  const back = { op: OP.patternFit, patternId: pattern.id, floor: old };
  if (anyBack) back.blocks = backBlocks;
  return back;
}

/**
 * Song format 20 (item 96): a block whose length or offset has fine ticks never follows its pattern's
 * length (it is not "as long as the pattern").
 * @param {Placement} pl
 * @returns {boolean}
 */
function isFine(pl) {
  return (typeof pl.lengthFine === 'number' && pl.lengthFine > 0) || (typeof pl.offsetFine === 'number' && pl.offsetFine > 0);
}

/**
 * Item 78: whether a noteAdd's or placeAdd's spot is taken (its ifFree, checked when applied).
 * @param {any} part   the instrument's part in the pattern (or null)
 * @param {any} note   the clean note
 * @param {any} want   the edit's ifFree
 * @returns {boolean|null} true taken, false free, null when ifFree is not usable
 */
function noteSpotTaken(part, note, want) {
  if (!isObj(want) || !isNumber(want.from) || !isNumber(want.to) || want.to <= want.from) return null;
  if (want.how !== 'starts' && want.how !== 'covers') return null;
  if (part === null) return false;
  for (const n of Object.values(part.notes)) {
    const o = /** @type {any} */ (n);
    if (o.pitch !== note.pitch) continue;
    if (want.how === 'starts' ? o.start >= want.from && o.start < want.to : o.start < want.to && o.start + o.length > want.from) return true;
  }
  return false;
}

/** @type {Handler} */
function patternSet(song, e) {
  const pattern = getPattern(song, e.patternId);
  if (pattern === null) return null;
  let value = null;
  if (e.key === 'name') value = normName(e.value, undefined);
  else if (e.key === 'color') value = normInt(e.value, -1, TRACK_COLORS - 1, undefined);
  else if (e.key === 'lengthSteps') value = normInt(e.value, 1, MAX_PATTERN_STEPS, undefined);
  else if (e.key === 'fixedSteps') {
    // Item 126: null is a value here (Auto).
    const fixed = normFixed(e.value);
    if (fixed === undefined || e.value === undefined) return null;
    const was = isNumber(pattern.fixedSteps) ? pattern.fixedSteps : null;
    pattern.fixedSteps = fixed;
    return { op: OP.patternSet, patternId: pattern.id, key: 'fixedSteps', value: was };
  } else return null;
  if (value === null) return null;
  const old = /** @type {any} */ (pattern)[e.key];
  /** @type {any} */ (pattern)[e.key] = value;
  return { op: OP.patternSet, patternId: pattern.id, key: e.key, value: old };
}

/** @type {Handler} */
function patternMove(song, e) {
  const pattern = getPattern(song, e.patternId);
  if (pattern === null) return null;
  const from = song.patternOrder.indexOf(pattern.id);
  if (from < 0) return null;
  const to = normIndex(e.index, song.patternOrder.length - 1, true);
  if (to === null) return null;
  song.patternOrder.splice(from, 1);
  song.patternOrder.splice(to, 0, pattern.id);
  return { op: OP.patternMove, patternId: pattern.id, index: from };
}

/** @type {Handler} */
function patternDup(song, e, defs) {
  const source = getPattern(song, e.patternId);
  if (source === null || !isId(e.newId) || has(song.patterns, e.newId) || has(autoTable(song), e.newId)) return null;
  if (song.patternOrder.length >= defs.limits.maxPatterns) return null;
  const name = normName(e.name, source.name);
  if (name === null) return null;
  const after = song.patternOrder.indexOf(source.id) + 1;
  const index = e.index === undefined ? (after > 0 ? after : song.patternOrder.length) : normIndex(e.index, song.patternOrder.length, true);
  if (index === null) return null;
  /** @type {Pattern} */
  const copy = { id: e.newId, name, color: source.color, lengthSteps: source.lengthSteps, fixedSteps: isNumber(source.fixedSteps) ? source.fixedSteps : null, parts: copyPlain(source.parts) };
  song.patterns[copy.id] = copy;
  song.patternOrder.splice(index, 0, copy.id);
  return { op: OP.patternRemove, patternId: copy.id };
}

/** @type {Handler} */
function rowSet(song, e, defs) {
  const at = getPart(song, e.patternId, e.trackId);
  if (at === null) return null;
  const range = pitchRange(defs, at.track.kind);
  if (!isNumber(e.pitch) || Math.round(e.pitch) !== e.pitch || e.pitch < range.min || e.pitch > range.max) return null;
  const steps = normInt(e.steps, 0, MAX_PATTERN_STEPS, undefined);
  if (steps === null) return null;
  const key = String(e.pitch);
  const old = at.part !== null && has(at.part.rowSteps, key) ? at.part.rowSteps[key] : 0;
  if (steps === 0) {
    if (at.part !== null) delete at.part.rowSteps[key];
    dropEmptyPart(at.pattern, at.track.id);
  } else {
    ensurePart(at.pattern, at.track.id).rowSteps[key] = steps;
  }
  return { op: OP.rowSet, patternId: at.pattern.id, trackId: at.track.id, pitch: e.pitch, steps: old };
}

/** @type {Handler} */
function noteAdd(song, e, defs) {
  const at = getPart(song, e.patternId, e.trackId);
  if (at === null) return null;
  const note = normNote(e.note, pitchRange(defs, at.track.kind));
  if (note === null) return null;
  if (at.part !== null) {
    if (has(at.part.notes, note.id)) return null;
    if (Object.keys(at.part.notes).length >= defs.limits.maxNotesPerPattern) return null;
  }
  if (e.ifFree !== undefined && noteSpotTaken(at.part, note, e.ifFree) !== false) return null;
  ensurePart(at.pattern, at.track.id).notes[note.id] = note;
  return { op: OP.noteRemove, patternId: at.pattern.id, trackId: at.track.id, noteId: note.id };
}

/** @type {Handler} */
function noteRemove(song, e) {
  const at = getPart(song, e.patternId, e.trackId);
  if (at === null || at.part === null || !isId(e.noteId) || !has(at.part.notes, e.noteId)) return null;
  const note = at.part.notes[e.noteId];
  delete at.part.notes[e.noteId];
  dropEmptyPart(at.pattern, at.track.id);
  return { op: OP.noteAdd, patternId: at.pattern.id, trackId: at.track.id, note: copyPlain(note) };
}

/** @type {Handler} */
function noteSet(song, e, defs) {
  const at = getPart(song, e.patternId, e.trackId);
  if (at === null || at.part === null || !isId(e.noteId) || !has(at.part.notes, e.noteId)) return null;
  if (!isObj(e.changes)) return null;
  const keys = Object.keys(e.changes);
  if (keys.length === 0) return null;
  const range = pitchRange(defs, at.track.kind);
  /** @type {Object<string, number>} */
  const clean = {};
  for (const key of keys) {
    const v = e.changes[key];
    let value = null;
    if (key === 'start') value = normInt(v, 0, MAX_TICK - 1, undefined);
    else if (key === 'length') value = normInt(v, 1, MAX_TICK, undefined);
    else if (key === 'pitch') value = range.max < range.min ? null : normInt(v, range.min, range.max, undefined);
    else if (key === 'vel') value = normNum(v, RANGES.vel.min, RANGES.vel.max, undefined);
    else if (key === 'chance') value = normNum(v, RANGES.chance.min, RANGES.chance.max, undefined);
    else if (key === 'repeat') value = normInt(v, RANGES.repeat.min, RANGES.repeat.max, undefined);
    else if (key === 'pan') value = normNum(v, RANGES.notePan.min, RANGES.notePan.max, undefined);
    else if (key === 'release') value = normNum(v, RANGES.release.min, RANGES.release.max, undefined);
    else if (key === 'slide') value = normNum(v, RANGES.slide.min, RANGES.slide.max, undefined);
    else if (key === 'semis') value = normInt(v, RANGES.semis.min, RANGES.semis.max, undefined);
    else if (key === 'mute') value = /** @type {any} */ (normBool(v, undefined));
    if (value === null) return null;
    clean[key] = value;
  }
  const note = at.part.notes[e.noteId];
  /** @type {Object<string, number>} */
  const old = {};
  for (const key of keys) {
    old[key] = /** @type {any} */ (note)[key];
    /** @type {any} */ (note)[key] = clean[key];
  }
  return { op: OP.noteSet, patternId: at.pattern.id, trackId: at.track.id, noteId: note.id, changes: old };
}

/** @type {Handler} */
function placeAdd(song, e, defs) {
  // A block of a pattern, or (song format 10) of an automation clip.
  const pid = isObj(e.placement) ? e.placement.patternId : undefined;
  const pl = normPlacement(e.placement, isId(pid) && has(autoTable(song), pid) ? autoTable(song) : song.patterns, defs);
  if (pl === null || has(song.placements, pl.id)) return null;
  if (Object.keys(song.placements).length >= MAX_PLACEMENTS) return null;
  if (e.ifFree !== undefined) {
    if (e.ifFree !== true) return null;
    // In ticks (song format 20): blocks on a part of a step meet exactly where they touch.
    const a = placeStartTicks(pl);
    const b = placeEndTicks(pl);
    for (const q of Object.values(song.placements)) {
      if (q.lane === pl.lane && placeStartTicks(q) < b && placeEndTicks(q) > a) return null;
    }
  }
  song.placements[pl.id] = pl;
  return { op: OP.placeRemove, placementId: pl.id };
}

/** @type {Handler} */
function placeRemove(song, e) {
  if (!isId(e.placementId) || !has(song.placements, e.placementId)) return null;
  const pl = song.placements[e.placementId];
  delete song.placements[e.placementId];
  return { op: OP.placeAdd, placement: copyPlain(pl) };
}

/** @type {Handler} */
function placeSet(song, e, defs) {
  if (!isId(e.placementId) || !has(song.placements, e.placementId)) return null;
  if (!isObj(e.changes)) return null;
  const keys = Object.keys(e.changes);
  if (keys.length === 0) return null;
  const pl = song.placements[e.placementId];
  /** @type {Object<string, number|string|boolean>} */
  const clean = {};
  for (const key of keys) {
    /** @type {number|string|boolean|null} */
    let value = null;
    const raw = e.changes[key];
    if (key === 'muted') value = normBool(raw, undefined);
    else if (key === 'startStep') value = normInt(raw, 0, MAX_SONG_STEPS, undefined);
    else if (key === 'lengthSteps') value = normInt(raw, 1, MAX_SONG_STEPS, undefined);
    else if (key === 'offsetSteps') value = normInt(raw, 0, MAX_PATTERN_STEPS - 1, undefined);
    else if (FINE_KEYS.indexOf(key) >= 0) value = normInt(raw, 0, TICKS_PER_STEP - 1, undefined);
    else if (key === 'lane') value = normInt(raw, 0, defs.limits.maxLanes - 1, undefined);
    else if (key === 'name') value = normName(raw, undefined);
    else if (key === 'color') value = normInt(raw, -1, TRACK_COLORS - 1, undefined);
    else if (key === 'patternId') {
      // Another pattern for the block: any pattern of the song. A block of an automation clip
      // (song format 10) may only be pointed at another clip.
      const clips = autoTable(song);
      if (has(clips, pl.patternId)) { if (isId(raw) && has(clips, raw)) value = raw; }
      else {
        const pattern = getPattern(song, raw);
        if (pattern !== null) value = pattern.id;
      }
    }
    if (value === null) return null;
    clean[key] = value;
  }
  /** @type {Object<string, number|string|boolean>} */
  const old = {};
  for (const key of keys) {
    if (FINE_KEYS.indexOf(key) >= 0) {
      // Song format 20: left out while 0 (the undo gives 0 for one that was left out).
      const was = /** @type {any} */ (pl)[key];
      old[key] = typeof was === 'number' ? was : 0;
      if (clean[key] === 0) delete /** @type {any} */ (pl)[key];
      else /** @type {any} */ (pl)[key] = clean[key];
      continue;
    }
    old[key] = /** @type {any} */ (pl)[key];
    /** @type {any} */ (pl)[key] = clean[key];
  }
  return { op: OP.placeSet, placementId: pl.id, changes: old };
}

/** @type {Handler} */
function laneSet(song, e, defs) {
  // What a playlist lane holds of its own: its mute (song format 14), its name and colour (15).
  if (!isNumber(e.lane) || !Number.isInteger(e.lane) || e.lane < 0 || e.lane >= defs.limits.maxLanes) return null;
  /** @type {boolean|string|number|null} */
  let value = null;
  if (e.key === 'muted') value = normBool(e.value, undefined);
  else if (e.key === 'name') value = normName(e.value, undefined);
  else if (e.key === 'color') value = isNumber(e.value) && Number.isInteger(e.value) && e.value >= -1 && e.value < TRACK_COLORS ? e.value : null;
  else return null;
  if (value === null || value === undefined) return null;
  if (!isObj(song.lanes)) song.lanes = {};
  const key = String(e.lane);
  /** @type {Object<string, any>} */
  const lane = has(song.lanes, key) && isObj(song.lanes[key]) ? song.lanes[key] : {};
  const start = e.key === 'muted' ? false : e.key === 'name' ? DEFAULTS.laneName : DEFAULTS.laneColor;
  const old = has(lane, e.key) ? lane[e.key] : start;
  // Only what differs from a new lane is kept, in one order (muted, name, color), so an edit and
  // its undo give back the exact same song.
  /** @type {Object<string, any>} */
  const next = {};
  for (const k of ['muted', 'name', 'color']) {
    const v = k === e.key ? value : (has(lane, k) ? lane[k] : undefined);
    if (v === undefined) continue;
    if ((k === 'muted' && v === false) || (k === 'name' && v === DEFAULTS.laneName) || (k === 'color' && v === DEFAULTS.laneColor)) continue;
    next[k] = v;
  }
  if (Object.keys(next).length) song.lanes[key] = next;
  else delete song.lanes[key];
  return { op: OP.laneSet, lane: e.lane, key: e.key, value: old };
}

/** @type {Handler} */
function markerAdd(song, e) {
  const m = normMarker(e.marker);
  if (m === null) return null;
  if (isObj(song.markers) && has(song.markers, m.id)) return null;
  if (isObj(song.markers) && Object.keys(song.markers).length >= MAX_MARKERS) return null;
  if (!isObj(song.markers)) song.markers = {};
  song.markers[m.id] = m;
  return { op: OP.markerRemove, markerId: m.id };
}

/** @type {Handler} */
function markerRemove(song, e) {
  if (!isId(e.markerId) || !isObj(song.markers) || !has(song.markers, e.markerId)) return null;
  const m = song.markers[e.markerId];
  delete song.markers[e.markerId];
  return { op: OP.markerAdd, marker: copyPlain(m) };
}

/** @type {Handler} */
function markerSet(song, e) {
  if (!isId(e.markerId) || !isObj(song.markers) || !has(song.markers, e.markerId)) return null;
  if (!isObj(e.changes)) return null;
  const keys = Object.keys(e.changes);
  if (keys.length === 0) return null;
  /** @type {Object<string, number|string>} */
  const clean = {};
  for (const key of keys) {
    /** @type {number|string|null} */
    let value = null;
    if (key === 'step') value = normInt(e.changes[key], 0, MAX_SONG_STEPS, undefined);
    else if (key === 'name') value = normName(e.changes[key], undefined);
    if (value === null) return null;
    clean[key] = value;
  }
  const m = song.markers[e.markerId];
  /** @type {Object<string, number|string>} */
  const old = {};
  for (const key of keys) {
    old[key] = /** @type {any} */ (m)[key];
    /** @type {any} */ (m)[key] = clean[key];
  }
  return { op: OP.markerSet, markerId: m.id, changes: old };
}

/** Deepest batch-in-batch allowed (a batch of plain edits is depth 1). Callers stay at 8 or less; the
 *  extra room is for undo edits, which can be one level deeper than the edit they undo. */
export const MAX_BATCH_DEPTH = 10;
/** Most edits in one batch, counting every level. */
export const MAX_BATCH_TOTAL = 4 * MAX_BATCH;

/**
 * Size check for a batch before anything is applied: how many edits it holds at every level,
 * or -1 when it is too deep or too big (so a crafted batch cannot hang the page or half apply).
 * @param {any} e
 * @param {number} depth  1 for the outer batch
 * @param {{n: number}} count
 * @returns {boolean}
 */
function batchFits(e, depth, count) {
  if (depth > MAX_BATCH_DEPTH || !Array.isArray(e.edits)) return false;
  for (const child of e.edits) {
    count.n += 1;
    if (count.n > MAX_BATCH_TOTAL) return false;
    if (isObj(child) && child.op === OP.batch && !batchFits(child, depth + 1, count)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Players' own sound files (song format 7). The table only describes a sound; its samples never
// pass through an edit.

/** @type {Handler} */
function soundAdd(song, e, defs) {
  const entry = cleanSoundEntry(e.id, e.sound, defs);
  if (entry === null) return null;
  const table = soundTable(song);
  if (has(table, e.id)) return null;
  const lim = defs.limits;
  if (Object.keys(table).length >= lim.maxSounds) return null;
  if (soundsTotalBytes(song) + entry.bytes > lim.maxSoundsTotalBytes) return null;
  if (!isObj(song.sounds)) song.sounds = {};
  song.sounds[e.id] = entry;
  return { op: OP.soundRemove, id: e.id };
}

/** @type {Handler} */
function soundRemove(song, e) {
  const table = soundTable(song);
  if (!isId(e.id) || !has(table, e.id)) return null;
  // A sound in use stays: the samplers and pads that play it must be given another sound first.
  if (soundUsers(song, e.id).length > 0) return null;
  const old = copyPlain(table[e.id]);
  delete song.sounds[e.id];
  return { op: OP.soundAdd, id: e.id, sound: old };
}

/** @type {Handler} */
function soundSet(song, e) {
  const table = soundTable(song);
  if (!isId(e.id) || !has(table, e.id) || e.key !== 'name') return null;
  const name = normName(e.value, undefined);
  if (name === null) return null;
  const old = table[e.id].name;
  table[e.id].name = name;
  return { op: OP.soundSet, id: e.id, key: 'name', value: old };
}

// ---------------------------------------------------------------------------
// Automation (song format 10).

/** Highest tick an automation point may sit on. */
const MAX_AUTO_TICK = MAX_PATTERN_STEPS * TICKS_PER_STEP;

/**
 * The song's automation clips (an empty table for a song that has none yet).
 * @param {Song} song
 * @returns {Object<string, any>}
 */
function autoTable(song) {
  return isObj(song.autos) ? song.autos : {};
}

/**
 * The clip an edit names, or null.
 * @param {Song} song
 * @param {any} id
 * @returns {any}
 */
function getAuto(song, id) {
  const t = autoTable(song);
  return isId(id) && has(t, id) ? t[id] : null;
}

/**
 * @param {Defs} defs
 * @returns {{clips: number, points: number}}
 */
function autoLimits(defs) {
  const l = /** @type {any} */ (defs.limits);
  return {
    clips: isNumber(l.maxAutoClips) ? l.maxAutoClips : AUTO_FALLBACK.clips,
    points: isNumber(l.maxAutoPoints) ? l.maxAutoPoints : AUTO_FALLBACK.points,
  };
}

/**
 * A clean automation point, or null.
 * @param {any} p
 * @returns {{id: string, tick: number, value: number, tension: number}|null}
 */
function normAutoPoint(p) {
  if (!isObj(p) || !isId(p.id)) return null;
  const tick = normInt(p.tick, 0, MAX_AUTO_TICK, undefined);
  const value = normNum(p.value, 0, 1, undefined);
  const tension = normNum(p.tension, -1, 1, 0);
  if (tick === null || value === null || tension === null) return null;
  return { id: p.id, tick, value, tension };
}

/**
 * A clean automation clip, or null.
 * @param {any} a
 * @param {Defs} defs
 * @returns {any}
 */
function normAuto(a, defs) {
  if (!isObj(a) || !isId(a.id)) return null;
  const name = normName(a.name, '');
  const color = normInt(a.color, -1, TRACK_COLORS - 1, -1);
  const lengthSteps = normInt(a.lengthSteps, 1, MAX_PATTERN_STEPS, DEFAULTS.patternSteps);
  const target = cleanTarget(a.target);
  if (name === null || color === null || lengthSteps === null || target === null) return null;
  if (a.points !== undefined && !isObj(a.points)) return null;
  /** @type {Object<string, any>} */
  const points = {};
  const keys = a.points === undefined ? [] : Object.keys(a.points);
  if (keys.length > autoLimits(defs).points) return null;
  for (const key of keys) {
    const p = normAutoPoint(a.points[key]);
    if (p === null || p.id !== key) return null;
    points[key] = p;
  }
  return { id: a.id, name, color, lengthSteps, target, points };
}

/**
 * Shared by autoAdd and autoRestore.
 * @param {Song} song
 * @param {Edit} e
 * @param {Defs} defs
 * @param {boolean} restore   the clip's blocks come along
 * @returns {Edit|null}
 */
function addAuto(song, e, defs, restore) {
  const clip = normAuto(e.auto, defs);
  if (clip === null || has(autoTable(song), clip.id) || has(song.patterns, clip.id)) return null;
  if (Object.keys(autoTable(song)).length >= autoLimits(defs).clips) return null;
  /** @type {Placement[]} */
  const placements = [];
  if (restore) {
    if (e.placements !== undefined && !Array.isArray(e.placements)) return null;
    const raw = e.placements === undefined ? [] : e.placements;
    if (Object.keys(song.placements).length + raw.length > MAX_PLACEMENTS) return null;
    /** @type {Object<string, any>} */
    const only = {};
    only[clip.id] = clip;
    for (const item of raw) {
      const pl = normPlacement(item, only, defs);
      if (pl === null || has(song.placements, pl.id) || indexById(placements, pl.id) >= 0) return null;
      placements.push(pl);
    }
  }
  if (!isObj(song.autos)) song.autos = {};
  song.autos[clip.id] = clip;
  for (const pl of placements) song.placements[pl.id] = pl;
  return { op: OP.autoRemove, autoId: clip.id };
}

/** @type {Handler} */
function autoAdd(song, e, defs) {
  return addAuto(song, e, defs, false);
}

/** @type {Handler} */
function autoRestore(song, e, defs) {
  return addAuto(song, e, defs, true);
}

/** @type {Handler} */
function autoRemove(song, e) {
  const clip = getAuto(song, e.autoId);
  if (clip === null) return null;
  /** @type {Placement[]} */
  const placements = [];
  for (const plid of Object.keys(song.placements)) {
    if (song.placements[plid].patternId === clip.id) placements.push(copyPlain(song.placements[plid]));
  }
  const restore = { op: OP.autoRestore, auto: copyPlain(clip), placements };
  for (const pl of placements) delete song.placements[pl.id];
  delete song.autos[clip.id];
  return restore;
}

/** @type {Handler} */
function autoSet(song, e) {
  const clip = getAuto(song, e.autoId);
  if (clip === null) return null;
  let value = null;
  if (e.key === 'name') value = normName(e.value, undefined);
  else if (e.key === 'color') value = normInt(e.value, -1, TRACK_COLORS - 1, undefined);
  else if (e.key === 'lengthSteps') value = normInt(e.value, 1, MAX_PATTERN_STEPS, undefined);
  else return null;
  if (value === null) return null;
  const old = clip[e.key];
  clip[e.key] = value;
  return { op: OP.autoSet, autoId: clip.id, key: e.key, value: old };
}

/** @type {Handler} */
function autoPointAdd(song, e, defs) {
  const clip = getAuto(song, e.autoId);
  if (clip === null) return null;
  const p = normAutoPoint(e.point);
  if (p === null || has(clip.points, p.id)) return null;
  if (Object.keys(clip.points).length >= autoLimits(defs).points) return null;
  clip.points[p.id] = p;
  return { op: OP.autoPointRemove, autoId: clip.id, pointId: p.id };
}

/** @type {Handler} */
function autoPointRemove(song, e) {
  const clip = getAuto(song, e.autoId);
  if (clip === null || !isId(e.pointId) || !has(clip.points, e.pointId)) return null;
  const p = clip.points[e.pointId];
  delete clip.points[e.pointId];
  return { op: OP.autoPointAdd, autoId: clip.id, point: copyPlain(p) };
}

/** @type {Handler} */
function autoPointSet(song, e) {
  const clip = getAuto(song, e.autoId);
  if (clip === null || !isId(e.pointId) || !has(clip.points, e.pointId) || !isObj(e.changes)) return null;
  const keys = Object.keys(e.changes);
  if (keys.length === 0) return null;
  /** @type {Object<string, number>} */
  const clean = {};
  for (const key of keys) {
    const v = e.changes[key];
    let value = null;
    if (key === 'tick') value = normInt(v, 0, MAX_AUTO_TICK, undefined);
    else if (key === 'value') value = normNum(v, 0, 1, undefined);
    else if (key === 'tension') value = normNum(v, -1, 1, undefined);
    if (value === null) return null;
    clean[key] = value;
  }
  const p = clip.points[e.pointId];
  /** @type {Object<string, number>} */
  const old = {};
  for (const key of keys) {
    old[key] = p[key];
    p[key] = clean[key];
  }
  return { op: OP.autoPointSet, autoId: clip.id, pointId: p.id, changes: old };
}

/**
 * The edits that take back a run of edits, from their undos in the order the edits were applied:
 * newest first, the pattern fits last.
 * Item 78: the patterns are fitted after everything else is back (a fit is worked out on the notes).
 * Item 93: the fits newest first too, like the rest. A run can hold several fits of one pattern (an
 * undo or redo of a whole gesture: add a note past the end, then drag it); the last fit applied
 * decides the length, so it must be the undo of the first one (its floor is the length before).
 * Fable review, finding 3: the fit of a pattern the same run added (its undo removes the pattern) is
 * left out: the pattern is gone by then, so that fit could not apply and has nothing to give back.
 * @param {Edit[]} undos  in the order their edits were applied
 * @returns {Edit[]}
 */
export function undoOrder(undos) {
  /** @type {Set<string>} */
  const added = new Set();
  for (const u of undos) if (u.op === OP.patternRemove) added.add(u.patternId);
  const fits = undos.filter((u) => u.op === OP.patternFit && !added.has(u.patternId)).reverse();
  const rest = undos.filter((u) => u.op !== OP.patternFit).reverse();
  return fits.length ? rest.concat(fits) : rest;
}

/** @type {Handler} */
function batch(song, e, defs) {
  if (!Array.isArray(e.edits) || e.edits.length === 0 || e.edits.length > MAX_BATCH) return null;
  if (!batchFits(e, 1, { n: 0 })) return null;
  /** @type {Edit[]} */
  const undos = [];
  for (const edit of e.edits) {
    const undo = applyEdit(song, edit, defs);
    if (undo === null) {
      // All or nothing: put back what this batch already changed, in the order its own undo would
      // (newest first, the fits last: Fable review, finding 4). Each undo is exact, so the song ends
      // up as it was before the batch.
      for (const back of undoOrder(undos)) applyEdit(song, back, defs);
      return null;
    }
    undos.push(undo);
  }
  return { op: OP.batch, edits: undoOrder(undos) };
}

/** @type {Object<string, Handler>} */
const HANDLERS = {
  songSet, trackAdd, trackRemove, trackRestore, trackSet, trackMove, paramSet, arpSet, patchLoad,
  modAdd, modRemove, modSet, padName, macroName, padSound, lfoSet, curveSet, fxAdd, fxRemove, fxMove, fxSet,
  mixSet, mixFxPut, mixFxRemove, mixFxMove, mixFxSet, mixFxParam,
  mixRouteSet, mixRouteRemove, mixRouteOnly,
  patternAdd, patternRemove, patternRestore, patternSet, patternFit, patternMove, patternDup,
  rowSet, noteAdd, noteRemove, noteSet,
  placeAdd, placeRemove, placeSet, laneSet, markerAdd, markerRemove, markerSet,
  soundAdd, soundRemove, soundSet,
  autoAdd, autoRemove, autoRestore, autoSet, autoPointAdd, autoPointRemove, autoPointSet,
  batch,
};

/**
 * Apply one edit to the song, in place.
 * @param {Song} song
 * @param {Edit} edit
 * @param {Defs} defs
 * @returns {Edit|null}  the edit that undoes it, or null (and no change) when it is not valid
 */
export function applyEdit(song, edit, defs) {
  if (!isObj(edit) || typeof edit.op !== 'string' || !has(HANDLERS, edit.op)) return null;
  return HANDLERS[edit.op](song, edit, defs);
}

/**
 * One edit from a list of any length up to MAX_BATCH_TOTAL: the edit itself when there is one, a batch
 * when it fits in one (MAX_BATCH), else batches of MAX_BATCH inside one batch (Fable review, finding
 * 9: a change of more than MAX_BATCH edits, such as removing a lane of a full playlist, was refused
 * as a whole). Still all or nothing.
 * @param {Edit[]} edits  at least one
 * @returns {Edit}
 */
export function batchOf(edits) {
  if (edits.length === 1) return edits[0];
  if (edits.length <= MAX_BATCH) return { op: OP.batch, edits };
  /** @type {Edit[]} */
  const chunks = [];
  for (let i = 0; i < edits.length; i += MAX_BATCH) chunks.push({ op: OP.batch, edits: edits.slice(i, i + MAX_BATCH) });
  return { op: OP.batch, edits: chunks };
}
