// Checks for song format 9 (item 58), on sound made into memory (never the speakers):
//   the pan law  - a sound in the middle is the same bit for bit under both laws; turned to a side,
//                  the old law is the balance of format 8 and the even law keeps left^2 + right^2
//                  (the loudness) as in the middle, on an instrument, a mixer track and the master;
//                  switching the law while a note plays glides (no click),
//   a note's pan - on a synth, a drum hit and a sampler note, the sides follow the song's law,
//   release      - a note's release of 2 rings about twice as long, of 0.5 about half,
//   slide        - a note with a slide starts at the pitch of the note before it and arrives at its
//                  own (synth and sampler); without one it starts on its own pitch,
//   a drum hit   - its release and slide change nothing (a hit plays out whole).
// The notes come from a pattern played in pattern mode, the way the game plays them (a note's own
// values travel with the sequencer). Part of tools/engine-check.html (group "notes"; ?only=notes).

import { createSong, createTrack, createPattern, panGainLeft, panGainRight, TICKS_PER_STEP } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { hashValue } from '../../song/hash.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {import('../../engine/messages.js').TimedEvent} TimedEvent */
/** @typedef {(group: string, name: string, pass: boolean, detail: string) => void} Record */

const G = 'The pan law and a note’s pan, release and slide (song format 9)';
/** A plain held tone (no random start, so every render is the same). */
const TONE = { 'osc1.pos': 0, 'osc1.random': 0, 'env1.attack': 2, 'env1.release': 60 };
const T = TICKS_PER_STEP;

/**
 * Apply an edit or throw.
 * @param {Song} song
 * @param {Object} edit
 * @param {Defs} defs
 * @returns {void}
 */
function must(song, edit, defs) {
  if (applyEdit(song, edit, defs) === null) throw new Error('edit refused: ' + JSON.stringify(edit).slice(0, 140));
}

/**
 * A song with one instrument 'a' of a kind and one pattern 'p' (16 steps) holding the notes given.
 * @param {Defs} defs
 * @param {'synth'|'drums'|'sampler'} kind
 * @param {'old'|'even'} law
 * @param {Object[]} notes     notes without ids (they get n0, n1, ...)
 * @param {Object<string, any>} [set]   trackSet keys and values for 'a'
 * @param {Object<string, number>} [params]
 * @returns {Song}
 */
function songOf(defs, kind, law, notes, set, params) {
  const song = createSong(defs);
  must(song, { op: 'songSet', key: 'panLaw', value: law }, defs);
  const t = createTrack(defs, kind, 'a', 'A', 0);
  if (kind === 'synth') Object.assign(t.params, TONE);
  Object.assign(t.params, params || {});
  t.volume = 0.5;
  must(song, { op: 'trackAdd', track: t }, defs);
  for (const [key, value] of Object.entries(set || {})) must(song, { op: 'trackSet', trackId: 'a', key, value }, defs);
  must(song, { op: 'patternAdd', pattern: createPattern('p', 'P', 16) }, defs);
  notes.forEach((n, i) => must(song, { op: 'noteAdd', patternId: 'p', trackId: 'a', note: Object.assign({ id: 'n' + i, vel: 0.8 }, n) }, defs));
  return song;
}

/**
 * Pattern mode on 'p' from the start, stopped at `stop` seconds.
 * @param {number} stop
 * @param {TimedEvent[]} [more]
 * @returns {TimedEvent[]}
 */
function playP(stop, more) {
  return [
    { time: 0, type: 'session', op: { op: 'pick', patternId: 'p', atStep: 0 } },
    { time: 0, type: 'session', op: { op: 'play', mode: 'pattern', fromStep: 0 } },
    ...(more || []),
    { time: stop, type: 'session', op: { op: 'stop' } },
  ];
}

/**
 * RMS of one channel between two times.
 * @param {AudioBuffer} b
 * @param {number} ch
 * @param {number} from  seconds
 * @param {number} to
 * @returns {number}
 */
function rmsOf(b, ch, from, to) {
  const d = b.getChannelData(ch);
  const a = Math.floor(from * b.sampleRate), z = Math.min(d.length, Math.floor(to * b.sampleRate));
  let s = 0;
  for (let i = a; i < z; i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.max(1, z - a));
}

/**
 * Upward zero crossings of the left channel between two times (how high the pitch is, roughly).
 * @param {AudioBuffer} b
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
function crossings(b, from, to) {
  const d = b.getChannelData(0);
  const a = Math.floor(from * b.sampleRate), z = Math.min(d.length, Math.floor(to * b.sampleRate));
  let c = 0;
  for (let i = a + 1; i < z; i++) if (d[i - 1] <= 0 && d[i] > 0) c++;
  return c;
}

/**
 * How far behind `b` is against `a` (seconds), between two times: the lag that matches them best.
 * @param {AudioBuffer} a
 * @param {AudioBuffer} b
 * @param {number} from
 * @param {number} to
 * @param {number} most   the longest lag looked at (seconds)
 * @returns {number}
 */
function lagOf(a, b, from, to, most) {
  const x = a.getChannelData(0), y = b.getChannelData(0);
  const s0 = Math.floor(from * a.sampleRate), s1 = Math.floor(to * a.sampleRate);
  let best = 0, bestV = -Infinity;
  for (let lag = 0; lag <= Math.floor(most * a.sampleRate); lag++) {
    let v = 0;
    for (let i = s0; i < s1; i++) v += x[i] * y[i + lag];
    if (v > bestV) { bestV = v; best = lag; }
  }
  return best / a.sampleRate;
}

/**
 * The last time (seconds) the left channel is louder than a small level.
 * @param {AudioBuffer} b
 * @returns {number}
 */
function lastSound(b) {
  const d = b.getChannelData(0);
  for (let i = d.length - 1; i >= 0; i--) if (Math.abs(d[i]) > 1e-4) return i / b.sampleRate;
  return 0;
}

/**
 * The biggest jump from one sample to the next, either channel, between two times.
 * @param {AudioBuffer} b
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
function maxJump(b, from, to) {
  let m = 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    const a = Math.floor(from * b.sampleRate) + 1, z = Math.min(d.length, Math.floor(to * b.sampleRate));
    for (let i = a; i < z; i++) { const j = Math.abs(d[i] - d[i - 1]); if (j > m) m = j; }
  }
  return m;
}

/**
 * A fingerprint of every sample of a render.
 * @param {AudioBuffer} b
 * @returns {string}
 */
function hashOf(b) {
  return hashValue([Array.from(b.getChannelData(0)), Array.from(b.getChannelData(1))]);
}

/**
 * @param {number} x
 * @returns {string}
 */
function f3(x) {
  return x.toFixed(3);
}

/**
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {Record} record
 * @param {(text: string) => void} say
 * @returns {Promise<void>}
 */
export async function checkNoteValues(engine, defs, record, say) {
  const render = async (/** @type {Song} */ song, /** @type {TimedEvent[]} */ ev, /** @type {number} */ seconds) => {
    const r = await engine.renderOfflineDetailed(defs, song, ev, seconds);
    return r;
  };
  const held = [{ start: 0, length: 12 * T, pitch: 60 }];
  const W0 = 0.3, W1 = 1.2;

  // ---- The pan law on an instrument's pan.
  say('Notes: the pan law…');
  const mid = { old: await render(songOf(defs, 'synth', 'old', held), playP(1.6), 1.8), even: await render(songOf(defs, 'synth', 'even', held), playP(1.6), 1.8) };
  record(G, 'A sound in the middle is the same bit for bit under the old and the even law', hashOf(mid.old.buffer) === hashOf(mid.even.buffer) && rmsOf(mid.old.buffer, 0, W0, W1) > 0.01,
    'rms ' + f3(rmsOf(mid.old.buffer, 0, W0, W1)));
  const cL = rmsOf(mid.even.buffer, 0, W0, W1), cR = rmsOf(mid.even.buffer, 1, W0, W1);
  for (const pan of [0.6, -0.35, 1]) {
    for (const law of /** @type {('old'|'even')[]} */ (['old', 'even'])) {
      const r = await render(songOf(defs, 'synth', law, held, { pan }), playP(1.6), 1.8);
      const l = rmsOf(r.buffer, 0, W0, W1) / cL, rr = rmsOf(r.buffer, 1, W0, W1) / cR;
      const even = law === 'even';
      const wantL = panGainLeft(pan, even), wantR = panGainRight(pan, even);
      const power = (l * l * cL * cL + rr * rr * cR * cR) / (cL * cL + cR * cR);
      const ok = Math.abs(l - wantL) < 2e-3 && Math.abs(rr - wantR) < 2e-3 && (!even || Math.abs(power - 1) < 0.01);
      record(G, 'An instrument turned to ' + pan + ', ' + law + ' law: left x' + f3(wantL) + ', right x' + f3(wantR) + (even ? ', as loud as in the middle' : ''), ok,
        'left x' + f3(l) + ', right x' + f3(rr) + ', loudness ' + (10 * Math.log10(power)).toFixed(2) + ' dB against the middle');
    }
  }

  // ---- A mixer track's pan and the master's pan follow the law too.
  for (const law of /** @type {('old'|'even')[]} */ (['old', 'even'])) {
    const even = law === 'even';
    const s = songOf(defs, 'synth', law, held, { mixer: 2 });
    must(s, { op: 'mixSet', mixer: 2, key: 'pan', value: -0.5 }, defs);
    must(s, { op: 'mixSet', mixer: 0, key: 'pan', value: 0.25 }, defs);
    const r = await render(s, playP(1.6), 1.8);
    const l = rmsOf(r.buffer, 0, W0, W1) / cL, rr = rmsOf(r.buffer, 1, W0, W1) / cR;
    const wantL = panGainLeft(-0.5, even) * panGainLeft(0.25, even), wantR = panGainRight(-0.5, even) * panGainRight(0.25, even);
    record(G, 'A mixer track at -0.5 into a master at 0.25, ' + law + ' law: left x' + f3(wantL) + ', right x' + f3(wantR), Math.abs(l - wantL) < 3e-3 && Math.abs(rr - wantR) < 3e-3,
      'left x' + f3(l) + ', right x' + f3(rr));
  }

  // ---- Switching the law while a note plays glides.
  {
    const s = songOf(defs, 'synth', 'old', held, { pan: 0.9 });
    const r = await render(s, playP(1.6, [{ time: 0.7, type: 'edit', edit: { op: 'songSet', key: 'panLaw', value: 'even' } }]), 1.8);
    const before = maxJump(r.buffer, 0.4, 0.68), at = maxJump(r.buffer, 0.69, 0.75);
    // Against the note in the middle over the same stretch (the tone itself changes a little over time).
    const l = rmsOf(r.buffer, 0, 1.0, 1.4) / rmsOf(mid.even.buffer, 0, 1.0, 1.4), rr = rmsOf(r.buffer, 1, 1.0, 1.4) / rmsOf(mid.even.buffer, 1, 1.0, 1.4);
    record(G, 'Switching the pan law while a note plays glides to the new law (no click)', at < before * 1.5 + 1e-3 && Math.abs(l - panGainLeft(0.9, true)) < 3e-3 && Math.abs(rr - panGainRight(0.9, true)) < 3e-3,
      'biggest step ' + at.toFixed(4) + ' (before ' + before.toFixed(4) + '), then left x' + f3(l) + ', right x' + f3(rr));
  }

  // ---- A note's own pan: synth, drum hit, sampler.
  say('Notes: a note’s pan…');
  for (const kind of /** @type {('synth'|'drums'|'sampler')[]} */ (['synth', 'drums', 'sampler'])) {
    const pitch = kind === 'drums' ? 38 : 60;
    const len = kind === 'drums' ? 6 : 12 * T;
    const from = kind === 'synth' ? W0 : 0.02, to = kind === 'synth' ? W1 : 0.4;
    const base = await render(songOf(defs, kind, 'even', [{ start: 0, length: len, pitch }]), playP(1.6), 1.8);
    const bl = rmsOf(base.buffer, 0, from, to), br = rmsOf(base.buffer, 1, from, to);
    for (const law of /** @type {('old'|'even')[]} */ (['old', 'even'])) {
      const pan = -0.6;
      const r = await render(songOf(defs, kind, law, [{ start: 0, length: len, pitch, pan }]), playP(1.6), 1.8);
      const l = rmsOf(r.buffer, 0, from, to) / bl, rr = rmsOf(r.buffer, 1, from, to) / br;
      const even = law === 'even';
      const wantL = panGainLeft(pan, even), wantR = panGainRight(pan, even);
      // The sampler turns its pan block by block (from the middle at the start), so a little more room there.
      const room = kind === 'sampler' ? 0.03 : 3e-3;
      record(G, 'A ' + (kind === 'drums' ? 'drum hit' : kind + ' note') + ' with its own pan of -0.6, ' + law + ' law: left x' + f3(wantL) + ', right x' + f3(wantR),
        bl > 1e-3 && Math.abs(l - wantL) < room && Math.abs(rr - wantR) < room, 'left x' + f3(l) + ', right x' + f3(rr));
    }
  }

  // ---- Release.
  say('Notes: release…');
  {
    const rel = { 'env1.release': 250 };
    const tails = [];
    for (const release of [1, 2, 0.5]) {
      const r = await render(songOf(defs, 'synth', 'even', [{ start: 0, length: 4 * T, pitch: 60, release }], {}, rel), playP(1.9), 2.0);
      tails.push(lastSound(r.buffer) - 0.5);
    }
    const [one, two, half] = tails;
    record(G, 'A synth note’s release of 2 rings about twice as long, of 0.5 about half (the envelopes’ release 250 ms)',
      one > 0.1 && Math.abs(two / one - 2) < 0.3 && Math.abs(half / one - 0.5) < 0.12, 'tails ' + tails.map((x) => Math.round(x * 1000) + ' ms').join(', '));
    const st = [];
    for (const release of [1, 3]) {
      const r = await render(songOf(defs, 'sampler', 'even', [{ start: 0, length: 2 * T, pitch: 60, release }], {}, { 'amp.release': 150 }), playP(1.9), 2.0);
      st.push(lastSound(r.buffer) - 0.25);
    }
    record(G, 'A sampler note’s release of 3 rings longer than at 1 (or the sound ends first)', st[1] > st[0] * 1.5 || st[1] > 1.2, 'tails ' + st.map((x) => Math.round(x * 1000) + ' ms').join(', '));
  }

  // ---- Slide.
  say('Notes: slide…');
  for (const kind of /** @type {('synth'|'sampler')[]} */ (['synth', 'sampler'])) {
    // The sampler's sound (a pluck) dies away, so its slide is shorter and is looked at sooner.
    const ms = kind === 'synth' ? 300 : 75;
    const w = kind === 'synth' ? [0.52, 0.6, 0.85, 1.1] : [0.502, 0.53, 0.65, 0.8];
    const n1 = { start: 0, length: 2 * T, pitch: 48 };
    const plain = await render(songOf(defs, kind, 'even', [n1, { start: 4 * T, length: 8 * T, pitch: 60 }]), playP(1.6), 1.8);
    const slid = await render(songOf(defs, kind, 'even', [n1, { start: 4 * T, length: 8 * T, pitch: 60, slide: ms }]), playP(1.6), 1.8);
    // Note 2 starts at 0.5 s (120 bpm, 4 steps).
    const early = crossings(slid.buffer, w[0], w[1]) / Math.max(1, crossings(plain.buffer, w[0], w[1]));
    const late = crossings(slid.buffer, w[2], w[3]) / Math.max(1, crossings(plain.buffer, w[2], w[3]));
    if (kind === 'synth') {
      record(G, 'A synth note with a slide of ' + ms + ' ms starts near the note before it (an octave below) and arrives at its own pitch', early < 0.8 && Math.abs(late - 1) < 0.06,
        'pitch early x' + f3(early) + ', after the slide x' + f3(late) + ' (against the same note without a slide)');
    } else {
      // A sampler reads its sound slower while it slides up from an octave below, so afterwards it
      // plays the same sound at the same pitch, only later: by the slide's time times
      // 1 - (1 - 2^-1) / ln 2 (about 0.28), here about 22 ms.
      // The sound repeats every period of its pitch (middle C, 3.82 ms), so the lag that matches best
      // is only known to within whole periods: the check asks that it lands on the right place in one.
      const lag = lagOf(plain.buffer, slid.buffer, w[2], w[3], 0.04);
      const want = (ms / 1000) * (1 - 0.5 / Math.LN2);
      const period = 1 / (440 * Math.pow(2, (60 - 69) / 12));
      let off = (lag - want) % period;
      if (off < 0) off += period;
      off = Math.min(off, period - off);
      record(G, 'A sampler note with a slide of ' + ms + ' ms starts near the note before it (an octave below) and arrives at its own pitch', early < 0.8 && off < 0.0005,
        'pitch early x' + f3(early) + '; afterwards the same sound, later by ' + (lag * 1000).toFixed(2) + ' ms plus whole periods (a slide from an octave below in ' + ms + ' ms: ' +
        (want * 1000).toFixed(2) + ' ms, ' + (off * 1000).toFixed(2) + ' ms off)');
    }
  }

  // ---- A drum hit has no release and no slide.
  {
    const a = await render(songOf(defs, 'drums', 'even', [{ start: 0, length: 6, pitch: 38 }, { start: 4 * T, length: 6, pitch: 36 }]), playP(1.2), 1.4);
    const b = await render(songOf(defs, 'drums', 'even', [{ start: 0, length: 6, pitch: 38, release: 4 }, { start: 4 * T, length: 6, pitch: 36, release: 0.25, slide: 500 }]), playP(1.2), 1.4);
    record(G, 'A drum hit’s release and slide change nothing (it plays out whole)', hashOf(a.buffer) === hashOf(b.buffer) && rmsOf(a.buffer, 0, 0, 1) > 1e-3, 'same bit for bit: ' + (hashOf(a.buffer) === hashOf(b.buffer)));
  }
}
