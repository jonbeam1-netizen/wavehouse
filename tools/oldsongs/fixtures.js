// Songs as old play-tests saved them, for the converter checks (song/convert.js). Plain data only:
// this file imports nothing, so the scratch page that recorded the old engine's sound (with the
// code of play-test 0.001 and 0.003 taken out of git) used exactly these songs too.
//
//   oldSong3()  format 3, as play-tests 0.002 and 0.003 saved it: four instruments with different
//               pattern counts and lengths, clip grid slots (one pattern in two slots, gaps, a
//               pattern in no slot), row lengths, swing shares, chance and repeat notes, blocks
//               shorter and longer than their pattern, blocks with offsets, a name and a colour,
//               markers, track effects, a pump that follows the kit, master volume and effects.
//   oldSong2()  format 2 (between 0.001 and 0.002, never published): the same kind of song without
//               offsets, block names, markers or the newer mod fields.
//   oldSong1()  format 1, as play-test 0.001 saved it: swing in steps (0..0.75), no chance, repeat,
//               row lengths or swing shares.
//   masterFollower3()  format 3 with a master pump that follows the kit: the one thing the
//               converter cannot keep exactly (it is measured, not called the same).
//
// RENDERS lists what was rendered with the OLD engine (tools/oldsongs/recorded.json) and what the
// check renders with today's: `old` is the session as the old engine took it (jam mode launched
// clips per track; song mode the playlist), `now` the same music in today's song (pattern mode
// picks one song pattern by its name; song mode the playlist).

/** Ticks in a step (the same in every format). */
const T = 24;

/**
 * A note of an old pattern.
 * @param {string} id
 * @param {number} step
 * @param {number} steps   length in steps (may be a fraction)
 * @param {number} pitch
 * @param {number} vel
 * @param {Object} [more]  chance, repeat (format 2 and up)
 * @returns {Object}
 */
function n(id, step, steps, pitch, vel, more) {
  return Object.assign({ id, start: Math.round(step * T), length: Math.max(1, Math.round(steps * T)), pitch, vel }, more || {});
}

/**
 * Notes keyed by id.
 * @param {Object[]} list
 * @returns {Object<string, Object>}
 */
function byId(list) {
  /** @type {Object<string, Object>} */
  const out = {};
  for (const x of list) out[/** @type {any} */ (x).id] = x;
  return out;
}

/**
 * A plain synth patch (params of every old play-test).
 * @param {Object<string, number>} more
 * @returns {Object<string, number>}
 */
function synthParams(more) {
  return Object.assign({ 'osc1.random': 0, 'env1.attack': 2, 'env1.decay': 250, 'env1.sustain': 0.5, 'env1.release': 140 }, more);
}

/**
 * The format 3 song (play-tests 0.002 and 0.003).
 * @returns {any}
 */
export function oldSong3() {
  return {
    format: 3,
    name: 'Night drive',
    bpm: 140,
    swing: 0.4,
    trackOrder: ['kit', 'bass', 'lead', 'pad'],
    tracks: {
      kit: {
        id: 'kit', name: 'Punch Box', kind: 'drums', color: 3, volume: 0.85, pan: 0, mute: false, solo: false, swing: 1,
        params: {}, padNames: { snare: 'Crack' },
        effects: [{ id: 'kc', type: 'compressor', on: true, link: '', params: { threshold: -18, ratio: 4, attack: 10, release: 150, makeup: 1, mix: 1 } }],
        slots: ['k1', 'k2', 'k1'],
      },
      bass: {
        id: 'bass', name: 'Low Rope', kind: 'synth', color: 0, volume: 0.9, pan: -0.2, mute: false, solo: false, swing: 0.5,
        params: synthParams({ 'env1.release': 90 }), mods: [], lfos: [],
        effects: [
          { id: 'bp', type: 'pump', on: true, link: 'kit', params: { rate: 2, depth: 0.6, shape: 0.3, release: 160, attack: 3, threshold: -30 } },
          { id: 'bf', type: 'filter', on: true, link: '', params: { mode: 0, cutoff: 1200, res: 0.3, mix: 1 } },
        ],
        slots: ['b1', 'b2'],
      },
      lead: {
        id: 'lead', name: 'Kite Pluck', kind: 'synth', color: 5, volume: 0.7, pan: 0.3, mute: false, solo: false, swing: 0,
        params: synthParams({ 'env1.decay': 180, 'env1.sustain': 0.2 }), mods: [], lfos: [],
        effects: [
          { id: 'ld', type: 'delay', on: true, link: '', params: { time: 300, sync: 1, beats: 3, feedback: 0.35, pingpong: 1, damp: 5000, mix: 0.25 } },
          { id: 'lr', type: 'reverb', on: true, link: '', params: { size: 0.5, decay: 1.6, damp: 6000, predelay: 15, width: 0.9, mix: 0.2 } },
        ],
        slots: ['l1', '', 'l3'],
      },
      pad: {
        id: 'pad', name: 'Glass Pad', kind: 'synth', color: 8, volume: 0.5, pan: 0, mute: false, solo: false, swing: 1,
        params: synthParams({ 'env1.attack': 300, 'env1.sustain': 0.8, 'env1.release': 600 }), mods: [], lfos: [],
        effects: [],
        slots: [],
      },
    },
    patterns: {
      // Pattern 1 of the kit: 16 steps, a hat row that loops every 3 steps, a snare roll, a ghost note by chance.
      k1: { id: 'k1', trackId: 'kit', name: 'Pattern 1', lengthSteps: 16, rowSteps: { 42: 3 }, notes: byId([
        n('k1a', 0, 1, 36, 1), n('k1b', 4, 1, 36, 1), n('k1c', 8, 1, 36, 1), n('k1d', 12, 1, 36, 1),
        n('k1e', 4, 1, 38, 0.9), n('k1f', 12, 1, 38, 0.9, { repeat: 3 }),
        n('k1g', 0, 1, 42, 0.5), n('k1h', 1, 1, 42, 0.35, { chance: 0.6 }),
        n('k1i', 14, 1, 38, 0.4, { chance: 0.5 }),
      ]) },
      // Pattern 2 of the kit: 32 steps.
      k2: { id: 'k2', trackId: 'kit', name: 'Pattern 2', lengthSteps: 32, rowSteps: {}, notes: byId([
        n('k2a', 0, 1, 36, 1), n('k2b', 10, 1, 36, 0.9), n('k2c', 16, 1, 36, 1), n('k2d', 26, 1, 36, 0.9),
        n('k2e', 8, 1, 38, 1), n('k2f', 24, 1, 38, 1, { repeat: 2 }),
        n('k2g', 2, 1, 42, 0.5), n('k2h', 6, 1, 42, 0.5), n('k2i', 18, 1, 42, 0.5), n('k2j', 22, 1, 42, 0.5, { chance: 0.7 }),
      ]) },
      // Pattern 1 of the bass: 16 steps, like the kit's (they become one song pattern).
      b1: { id: 'b1', trackId: 'bass', name: 'Pattern 1', lengthSteps: 16, rowSteps: {}, notes: byId([
        n('b1a', 0, 1.5, 36, 0.9), n('b1b', 3, 1, 36, 0.7), n('b1c', 6, 2, 39, 0.9), n('b1d', 10, 1, 41, 0.8, { chance: 0.5 }), n('b1e', 13, 2.5, 34, 0.9),
      ]) },
      // Pattern 2 of the bass: 32 steps, like the kit's Pattern 2; a row that loops every 8 steps.
      b2: { id: 'b2', trackId: 'bass', name: 'Pattern 2', lengthSteps: 32, rowSteps: { 31: 8 }, notes: byId([
        n('b2a', 0, 3, 31, 0.9), n('b2b', 4, 1, 31, 0.6), n('b2c', 16, 4, 34, 0.9), n('b2d', 24, 6, 29, 0.9),
      ]) },
      // Pattern 1 of the lead is 32 steps where the kit's and the bass's are 16: it gets its own pattern.
      l1: { id: 'l1', trackId: 'lead', name: 'Pattern 1', lengthSteps: 32, rowSteps: {}, notes: byId([
        n('l1a', 0, 2, 72, 0.8), n('l1b', 3, 1, 75, 0.7), n('l1c', 6, 2, 79, 0.8), n('l1d', 10, 1, 77, 0.6, { repeat: 4 }),
        n('l1e', 16, 3, 72, 0.8), n('l1f', 20, 1, 70, 0.7, { chance: 0.75 }), n('l1g', 24, 6, 67, 0.8),
      ]) },
      // Pattern 3 of the lead: 12 steps (blocks of it repeat every 12), the only Pattern 3.
      l3: { id: 'l3', trackId: 'lead', name: 'Pattern 3', lengthSteps: 12, rowSteps: {}, notes: byId([
        n('l3a', 0, 1, 84, 0.7), n('l3b', 2, 1, 82, 0.6), n('l3c', 5, 2, 79, 0.7), n('l3d', 9, 1, 77, 0.6),
      ]) },
      // A pattern in no clip grid slot, with a name of its own.
      pv: { id: 'pv', trackId: 'pad', name: 'Verse', lengthSteps: 64, rowSteps: {}, notes: byId([
        n('pva', 0, 30, 60, 0.6), n('pvb', 0, 30, 64, 0.6), n('pvc', 0, 30, 67, 0.6),
        n('pvd', 32, 30, 58, 0.6), n('pve', 32, 30, 62, 0.6), n('pvf', 32, 30, 65, 0.6),
      ]) },
    },
    placements: {
      a1: { id: 'a1', patternId: 'k1', trackId: 'kit', startStep: 0, lengthSteps: 32, offsetSteps: 0, name: '', color: -1 },
      a2: { id: 'a2', patternId: 'k2', trackId: 'kit', startStep: 32, lengthSteps: 32, offsetSteps: 0, name: '', color: -1 },
      a3: { id: 'a3', patternId: 'k1', trackId: 'kit', startStep: 64, lengthSteps: 8, offsetSteps: 0, name: '', color: -1 },
      a4: { id: 'a4', patternId: 'k1', trackId: 'kit', startStep: 80, lengthSteps: 12, offsetSteps: 4, name: 'Fill', color: 9 },
      c1: { id: 'c1', patternId: 'b1', trackId: 'bass', startStep: 0, lengthSteps: 16, offsetSteps: 0, name: '', color: -1 },
      c2: { id: 'c2', patternId: 'b1', trackId: 'bass', startStep: 16, lengthSteps: 16, offsetSteps: 0, name: '', color: -1 },
      c3: { id: 'c3', patternId: 'b2', trackId: 'bass', startStep: 32, lengthSteps: 24, offsetSteps: 8, name: 'Drop', color: 7 },
      e1: { id: 'e1', patternId: 'l1', trackId: 'lead', startStep: 16, lengthSteps: 32, offsetSteps: 0, name: '', color: -1 },
      e2: { id: 'e2', patternId: 'l3', trackId: 'lead', startStep: 64, lengthSteps: 30, offsetSteps: 0, name: '', color: -1 },
      g1: { id: 'g1', patternId: 'pv', trackId: 'pad', startStep: 0, lengthSteps: 96, offsetSteps: 0, name: '', color: -1 },
    },
    markers: {
      m1: { id: 'm1', step: 32, name: 'Drop' },
      m2: { id: 'm2', step: 64, name: 'Break' },
    },
    master: {
      volume: 0.85,
      effects: [
        { id: 'me', type: 'eq', on: true, link: '', params: { lowFreq: 100, lowGain: 1.5, midFreq: 1200, midGain: -1, midWidth: 1, highFreq: 7000, highGain: 2 } },
        { id: 'mc', type: 'compressor', on: true, link: '', params: { threshold: -12, ratio: 2.5, attack: 15, release: 200, makeup: 1.5, mix: 1 } },
        { id: 'mr', type: 'reverb', on: true, link: '', params: { size: 0.5, decay: 2.5, damp: 7000, predelay: 10, width: 1, mix: 0.12 } },
      ],
    },
  };
}

/**
 * The format 2 song: a format 3 song before offsets, block names and colours, and markers.
 * @returns {any}
 */
export function oldSong2() {
  const s = oldSong3();
  s.format = 2;
  s.name = 'Two step';
  s.bpm = 128;
  for (const id of Object.keys(s.placements)) {
    const pl = s.placements[id];
    delete pl.offsetSteps; delete pl.name; delete pl.color;
  }
  delete s.placements.a4;
  delete s.markers;
  // No pad, and a lead whose Pattern 3 is in slot 2 too (two instruments share Pattern 2 of different lengths).
  delete s.tracks.pad;
  delete s.patterns.pv;
  delete s.placements.g1;
  s.trackOrder = ['kit', 'bass', 'lead'];
  s.tracks.lead.slots = ['l1', 'l3'];
  return s;
}

/**
 * The format 1 song (play-test 0.001): swing in steps, no chance, repeat, row lengths or shares.
 * @returns {any}
 */
export function oldSong1() {
  const s = oldSong2();
  s.format = 1;
  s.name = 'First light';
  s.bpm = 124;
  s.swing = 0.2;
  for (const id of Object.keys(s.tracks)) delete s.tracks[id].swing;
  for (const id of Object.keys(s.patterns)) {
    const p = s.patterns[id];
    delete p.rowSteps;
    for (const nid of Object.keys(p.notes)) { delete p.notes[nid].chance; delete p.notes[nid].repeat; }
  }
  for (const id of Object.keys(s.tracks)) {
    for (const fx of s.tracks[id].effects) delete fx.link;
  }
  // 0.001 had pumps that follow a track too.
  s.tracks.bass.effects[0].link = 'kit';
  for (const fx of s.master.effects) delete fx.link;
  return s;
}

/**
 * Format 3 with a master pump that ducks under the kit (see the top of this file).
 * @returns {any}
 */
export function masterFollower3() {
  const s = oldSong3();
  s.name = 'Ducked';
  s.master.effects.push({ id: 'mp', type: 'pump', on: true, link: 'kit', params: { rate: 2, depth: 0.7, shape: 0.3, release: 180, attack: 3, threshold: -30 } });
  return s;
}

/** The fixtures by name. */
export const FIXTURES = Object.freeze({ oldSong1, oldSong2, oldSong3, masterFollower3 });

/**
 * One render: the fixture, the old engine's session, today's session, how long.
 * old.launch: clips started per track at step 0 (jam mode); old.mode 'song' plays the playlist.
 * now.pattern: the NAME of the song pattern to loop (pattern mode); now.mode 'song' the playlist.
 * engine: which old play-test's engine recorded it ('ab9a640' = 0.003, '939a03f' = 0.001, 'c17f6b3' = the
 * code of 0.005, song format 7). fixture: a name in FIXTURES, or 'file:<name>' for a song kept as a
 * JSON file in this folder.
 * exact: true when the converted song must sound the same bit for bit.
 * @typedef {{id: string, fixture: string, engine: string, seconds: number, stopAt: number, exact: boolean,
 *   old: {mode: 'jam'|'song', launch?: Object<string, string>}, now: {mode: 'pattern'|'song', pattern?: string}}} RenderPlan
 */

/** @type {RenderPlan[]} */
export const RENDERS = [
  { id: 'f3-song', fixture: 'oldSong3', engine: 'ab9a640', seconds: 12, stopAt: 10.3, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  { id: 'f3-pattern1', fixture: 'oldSong3', engine: 'ab9a640', seconds: 4, stopAt: 3.3, exact: true, old: { mode: 'jam', launch: { kit: 'k1', bass: 'b1' } }, now: { mode: 'pattern', pattern: 'Pattern 1' } },
  { id: 'f3-pattern2', fixture: 'oldSong3', engine: 'ab9a640', seconds: 4.5, stopAt: 3.6, exact: true, old: { mode: 'jam', launch: { kit: 'k2', bass: 'b2' } }, now: { mode: 'pattern', pattern: 'Pattern 2' } },
  { id: 'f3-lead1', fixture: 'oldSong3', engine: 'ab9a640', seconds: 4, stopAt: 3.4, exact: true, old: { mode: 'jam', launch: { lead: 'l1' } }, now: { mode: 'pattern', pattern: 'Kite Pluck 1' } },
  { id: 'f2-song', fixture: 'oldSong2', engine: 'ab9a640', seconds: 10, stopAt: 9.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  { id: 'f1-song', fixture: 'oldSong1', engine: 'ab9a640', seconds: 10, stopAt: 9.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  { id: 'f1-song-0.001', fixture: 'oldSong1', engine: '939a03f', seconds: 10, stopAt: 9.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  { id: 'f3-follower', fixture: 'masterFollower3', engine: 'ab9a640', seconds: 6, stopAt: 5.5, exact: false, old: { mode: 'song' }, now: { mode: 'song' } },
  // Format 7 (play-tests 0.004 and 0.005), kept as a file: tools/oldsongs/song7.json (the format 3
  // song above as 0.005 opened it, then put on mixer tracks 1 to 4 with slot effects, pans, faders,
  // a pump following mixer track 1, a switched-off EQ and a muted mixer track). Rendered by the
  // engine of commit c17f6b3, the last before mixer routes (song format 8).
  { id: 'f7-mixer', fixture: 'file:song7.json', engine: 'c17f6b3', seconds: 9, stopAt: 8.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  // Format 8 (the builds after 0.005), kept as a file: tools/oldsongs/song8.json (the format 7 song
  // above with routes, made "Panned about": pans on instruments, mixer tracks and the master, drum
  // pads and oscillators panned, a sampler with its own pan and pan modulation, a route into
  // another mixer track). Rendered by the engine of commit 4054bc8, the last before song format 9
  // (the pan law and per-note pan, release and slide).
  { id: 'f8-pan', fixture: 'file:song8.json', engine: '4054bc8', seconds: 9, stopAt: 8.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  // Format 9 (the builds after 0.005), kept as a file: tools/oldsongs/song9.json (song8.json opened by
  // the format 9 code, then given the even pan law and notes with their own pan, release and slide).
  // Rendered by the engine of commit e9a8439, the last before song format 10 (automation).
  { id: 'f9-notes', fixture: 'file:song9.json', engine: 'e9a8439', seconds: 9, stopAt: 8.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  // Format 10 (play-test 0.006), kept as a file: tools/oldsongs/song10.json (song9.json opened by the
  // format 10 code, then given four automation clips: the lead's filter, the master fader, the bass
  // pump's depth on a block trimmed from the left, the pad's pan). Rendered by the engine of commit
  // c29edba, the last before song format 11 (the arpeggiator).
  { id: 'f10-auto', fixture: 'file:song10.json', engine: 'c29edba', seconds: 9, stopAt: 8.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  // Format 12 (the builds after 0.006), kept as a file: tools/oldsongs/song12.json (song11.json opened
  // by the format 12 code, then given the names of its sounds, routes from Velocity, Note and Note
  // rand 2, unison stacks and a second warp). Rendered by the engine of commit 2204579, the last
  // before song format 13 (the drawn velocity and note curves, Key track, Pos spread).
  { id: 'f12-curves', fixture: 'file:song12.json', engine: '2204579', seconds: 9, stopAt: 8.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  // Format 13 (the builds after 0.006, batch 5b), kept as a file: tools/oldsongs/song13.json (song12.json
  // opened by the format 13 code, then given drawn velocity and note curves with routes from them, and
  // two blocks under blocks of the same pattern on higher lanes, item 73). Rendered by the engine of
  // commit 0a2ceee, the last before song format 14 (lane mute).
  { id: 'f13-lanes', fixture: 'file:song13.json', engine: '0a2ceee', seconds: 9, stopAt: 8.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  // Format 14 (the builds after 0.006, batch 4), kept as a file: tools/oldsongs/song14.json (song13.json
  // opened by the format 14 code, then lanes 2 and 6 muted). Rendered by the engine of commit d082b48,
  // the last before song format 15 (block mute, lane names and colours).
  { id: 'f14-blocks', fixture: 'file:song14.json', engine: 'd082b48', seconds: 9, stopAt: 8.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  // Format 15 (play-test 0.007), kept as a file: tools/oldsongs/song15.json (song14.json opened by the
  // format 15 code, then block c1 muted). Rendered by the engine of commit 73ee4c4, the last before
  // song format 16 (per-step pitch and note mute).
  { id: 'f15-notes', fixture: 'file:song15.json', engine: '73ee4c4', seconds: 9, stopAt: 8.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  // Format 17 (the builds after 0.007), kept as a file: tools/oldsongs/song17.json (song15.json opened
  // by the format 17 code, then pattern "Keys" made 3 beats long, so its 96-step block repeats it every
  // 12 steps). Rendered by the engine of commit 0534149, the last before song format 18 (a pattern
  // length set by hand, item 126).
  { id: 'f17-length', fixture: 'file:song17.json', engine: '0534149', seconds: 9, stopAt: 8.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  // Format 18 (play-tests 0.008 and 0.009), kept as a file: tools/oldsongs/song18.json (song17.json
  // opened by the format 18 code, then tempo LFOs on a dotted and a triplet length, a tempo LFO with
  // Delay and Rise, a Shared Once LFO, a looping envelope that shapes the volume (Env 2), Legato).
  // Rendered by the engine of commit 600766d, the last before song format 19 (item 134: envelope and
  // LFO settings).
  { id: 'f18-lfo', fixture: 'file:song18.json', engine: '600766d', seconds: 9, stopAt: 8.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  // Format 19 (play-test 0.010), kept as a file: tools/oldsongs/song19.json (song18.json opened by the
  // format 19 code, then the lead's LFO 1 Backward and Env 2 on Tempo, and four more blocks of the kind
  // format 20 touches: two trimmed from the left at odd steps, one over a block of the same pattern on
  // a higher lane, an automation block trimmed). Rendered by the engine of commit 169f6b6, the last
  // before song format 20 (item 96: blocks at finer places).
  { id: 'f19-fine', fixture: 'file:song19.json', engine: '169f6b6', seconds: 9, stopAt: 8.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  // Format 20 (play-tests 0.011 and 0.012) with the recorded Acoustic Kit (item 123), kept as a file:
  // tools/oldsongs/song20.json (song19.json as format 20, its kit's twelve pads on the Acoustic Kit's
  // sounds, "ac-*"). Item 145 took that kit out of the game: the 20 -> 21 step drops those pad sounds,
  // so each pad plays its own drum again and the song is song19.json once more. Its recording is
  // f19-fine's (the engine of commit 169f6b6): the converted song must sound exactly like it.
  { id: 'f20-acoustic', fixture: 'file:song20.json', engine: '169f6b6', seconds: 9, stopAt: 8.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
  // Format 21 (item 145's own drums, never published), kept as a file: tools/oldsongs/song21.json
  // (song19.json opened by the format 21 code, then notes on all 12 pads, row lengths, pad names, a
  // pad sound and pad knobs). Rendered by the engine of commit b37bd99, the last with the 12 pads in
  // their old order. Item 149 regrouped the pads into 16 (format 22): the 21 -> 22 step moves each
  // note to its pad's new pitch, so the converted song must sound exactly like it.
  { id: 'f21-pads', fixture: 'file:song21.json', engine: 'b37bd99', seconds: 9, stopAt: 8.5, exact: true, old: { mode: 'song' }, now: { mode: 'song' } },
];
