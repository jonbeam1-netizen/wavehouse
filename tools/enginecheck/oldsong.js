// The "old song" check. oldSongRaw() is a song written the way play-test 0.001 saved it (song
// format 1, effects with only the settings that existed then). Two things are checked with it:
//
//   1. The old file itself is refused. Song format 4 changed what a pattern is and there is no
//      converter, so a song of format 3 or older is not opened: cleanSong gives null and
//      songRefusal says 'old' (song/validate.js REFUSAL_TEXT has the sentence the screens show).
//
//   2. The same music still sounds exactly as it did. sameSongNow() is the very same song written
//      the format 4 way: the same tracks, params, effects (still with only the old settings: the
//      new ones are filled in with values that change nothing) and master. oldsong.recorded.json
//      holds a fingerprint of the old song as the sound engine rendered it BEFORE the mixer and
//      effects round added settings (recorded with the engine of commit f07887a, when the old
//      file was still opened). The check renders the format 4 song with the engine of today and
//      compares: the same fingerprint means every sample is the same, bit for bit. A different PC
//      or browser may round the last bit of a number differently; then the stored sample values
//      are compared instead, with a tiny tolerance, and the check says which of the two it was.
//      The recording is never made again for a change of song format: only the sound decides.
//
// The notes come as timed events, not from patterns, so a change to the sequencer cannot be
// mistaken for a change to the effects. The song plays (in pattern mode, with no pattern picked,
// as the old jam mode did with no clip started) so that the beat is counted for the pumps.

import { FORMAT } from '../../song/song.js';

/** @typedef {import('../../engine/messages.js').TimedEvent} TimedEvent */

/** Seconds rendered, and how many sample values per channel are kept for the tolerant compare. */
export const OLD_SONG_SECONDS = 6;
const SPOTS = 256;

/**
 * A raw song as an old file holds it. Every effect lists exactly the params play-test 0.001 had.
 * @returns {any}
 */
export function oldSongRaw() {
  return {
    format: 1,
    name: 'Old song',
    bpm: 124,
    swing: 0,
    trackOrder: ['bass', 'keys', 'drums'],
    tracks: {
      bass: {
        id: 'bass', name: 'Bass', kind: 'synth', color: 0, volume: 0.9, pan: -0.4, mute: false, solo: false,
        params: { 'osc1.random': 0, 'env1.release': 120 },
        mods: [], lfos: [],
        effects: [
          { id: 'b1', type: 'distortion', on: true, params: { mode: 4, drive: 0.5, tone: 6000, mix: 0.8, output: -3 } },
          { id: 'b2', type: 'filter', on: true, params: { mode: 0, cutoff: 900, res: 0.4, mix: 0.9 } },
          { id: 'b3', type: 'eq', on: true, params: { lowFreq: 90, lowGain: 4, midFreq: 700, midGain: -5, midWidth: 1.6, highFreq: 5000, highGain: 3 } },
          { id: 'b4', type: 'compressor', on: true, params: { threshold: -24, ratio: 5, attack: 4, release: 120, makeup: 3, mix: 0.85 } },
          { id: 'b5', type: 'pump', on: true, link: 'drums', params: { rate: 2, depth: 0.7, shape: 0.3, release: 180, attack: 3, threshold: -30 } },
        ],
        slots: [],
      },
      keys: {
        id: 'keys', name: 'Keys', kind: 'synth', color: 5, volume: 0.7, pan: 0.5, mute: false, solo: false,
        params: { 'osc1.random': 0, 'env1.decay': 300, 'env1.sustain': 0.4, 'env1.release': 200 },
        mods: [], lfos: [],
        effects: [
          { id: 'k1', type: 'eq', on: false, params: { lowFreq: 120, lowGain: 9, midFreq: 1000, midGain: 0, midWidth: 1, highFreq: 6000, highGain: 0 } },
          { id: 'k2', type: 'pump', on: true, link: '', params: { rate: 2, depth: 0.5, shape: 0.2, release: 200, attack: 5, threshold: -24 } },
          { id: 'k3', type: 'delay', on: true, params: { time: 375, sync: 1, beats: 4, feedback: 0.45, pingpong: 1, damp: 5000, mix: 0.35 } },
          { id: 'k4', type: 'reverb', on: true, params: { size: 0.6, decay: 1.8, damp: 6000, predelay: 20, width: 0.8, mix: 0.3 } },
          { id: 'k5', type: 'utility', on: true, params: { gain: -2, pan: -0.2, width: 1.4 } },
        ],
        slots: [],
      },
      drums: {
        id: 'drums', name: 'Drums', kind: 'drums', color: 2, volume: 0.85, pan: 0, mute: false, solo: false,
        params: {},
        effects: [
          { id: 'd1', type: 'compressor', on: true, params: { threshold: -18, ratio: 4, attack: 10, release: 150, makeup: 0, mix: 1 } },
          { id: 'd2', type: 'eq', on: true, params: { lowFreq: 120, lowGain: 3, midFreq: 1000, midGain: 0, midWidth: 1, highFreq: 6000, highGain: 2 } },
          { id: 'd3', type: 'utility', on: true, params: { gain: 0, pan: 0, width: 0.6 } },
        ],
        slots: [],
      },
    },
    patterns: {},
    placements: {},
    master: {
      volume: 0.9,
      effects: [
        { id: 'm1', type: 'eq', on: true, params: { lowFreq: 100, lowGain: 1.5, midFreq: 1200, midGain: -1, midWidth: 1, highFreq: 7000, highGain: 2 } },
        { id: 'm2', type: 'compressor', on: true, params: { threshold: -12, ratio: 2.5, attack: 15, release: 200, makeup: 1.5, mix: 1 } },
        { id: 'm3', type: 'reverb', on: true, params: { size: 0.5, decay: 2.5, damp: 7000, predelay: 10, width: 1, mix: 0.12 } },
        { id: 'm4', type: 'utility', on: true, params: { gain: -1, pan: 0, width: 1 } },
      ],
    },
  };
}

/**
 * The old song written the way of today's format (FORMAT, 6 now): everything the sound is made from is the
 * same (tracks in the same order, params, effects with only the old settings, links, the master's
 * volume and effects). What format 4 took away is left out (`slots`), what it added is there and
 * empty (patternOrder, markers). Format 5 moved the master into the mixer: its volume and its
 * effects (in the same order, from the first slot on) are mixer track 0; every track plays
 * straight into it (no `mixer` number = 0). Not cleaned yet: put it through cleanSong, as a file
 * would be.
 * @returns {any}
 */
export function sameSongNow() {
  const raw = oldSongRaw();
  raw.format = FORMAT;
  for (const id of Object.keys(raw.tracks)) delete raw.tracks[id].slots;
  raw.patternOrder = [];
  raw.markers = {};
  raw.mixer = [{ volume: raw.master.volume, slots: raw.master.effects }];
  delete raw.master;
  // An old song keeps the pan law it was made with (song format 9: 'old', as song/convert.js gives it).
  raw.panLaw = 'old';
  return raw;
}

/**
 * Four seconds of bass, keys and drums, then two of tails. Play starts at 0 so the beat is counted.
 * @returns {TimedEvent[]}
 */
export function oldSongEvents() {
  /** @type {TimedEvent[]} */
  const ev = [{ time: 0, type: 'session', op: { op: 'play', mode: 'pattern', fromStep: 0 } }];
  const beat = 60 / 124;
  for (let b = 0; b < 8; b++) {
    const t = b * beat;
    // The kick, the closed hat and the snare. Item 149 regrouped the pads: they were 36, 40 and 37
    // when this was recorded; the same pads are now 36, 42 and 38.
    ev.push({ time: t, type: 'noteOn', trackId: 'drums', pitch: 36, vel: 1 });
    ev.push({ time: t + beat / 2, type: 'noteOn', trackId: 'drums', pitch: 42, vel: 0.7 });
    if (b % 2 === 1) ev.push({ time: t, type: 'noteOn', trackId: 'drums', pitch: 38, vel: 0.9 });
    const bass = b < 4 ? 36 : 39;
    ev.push({ time: t + 0.01, type: 'noteOn', trackId: 'bass', pitch: bass, vel: 0.9 });
    ev.push({ time: t + beat * 0.8, type: 'noteOff', trackId: 'bass', pitch: bass });
  }
  for (const [i, chord] of [[60, 64, 67], [58, 62, 65]].entries()) {
    for (const p of chord) {
      ev.push({ time: i * 4 * beat + 0.02, type: 'noteOn', trackId: 'keys', pitch: p, vel: 0.8 });
      ev.push({ time: i * 4 * beat + 3 * beat, type: 'noteOff', trackId: 'keys', pitch: p });
    }
  }
  ev.push({ time: 8 * beat, type: 'session', op: { op: 'stop' } });
  return ev.sort((a, b) => a.time - b.time);
}

/**
 * What a render is remembered by.
 * @typedef {Object} Fingerprint
 * @property {number} sampleRate
 * @property {number} frames
 * @property {string} hash        of every sample's exact bits, both channels
 * @property {number[]} peak      loudest sample, left and right
 * @property {number[][]} spots   SPOTS sample values per channel, evenly spread
 */

/**
 * @param {AudioBuffer} buffer
 * @returns {Fingerprint}
 */
export function fingerprint(buffer) {
  let h = 0x811c9dc5;
  /** @type {number[]} */
  const peak = [];
  /** @type {number[][]} */
  const spots = [];
  for (let ch = 0; ch < 2; ch++) {
    const d = buffer.getChannelData(ch);
    const bits = new Uint32Array(d.buffer, d.byteOffset, d.length);
    let p = 0;
    for (let i = 0; i < d.length; i++) {
      const v = bits[i];
      h = Math.imul(h ^ (v & 0xff), 0x01000193);
      h = Math.imul(h ^ ((v >>> 8) & 0xff), 0x01000193);
      h = Math.imul(h ^ ((v >>> 16) & 0xff), 0x01000193);
      h = Math.imul(h ^ (v >>> 24), 0x01000193);
      const a = d[i] > 0 ? d[i] : -d[i];
      if (a > p) p = a;
    }
    peak.push(p);
    /** @type {number[]} */
    const s = [];
    for (let k = 0; k < SPOTS; k++) s.push(d[Math.floor(((k + 0.5) * d.length) / SPOTS)]);
    spots.push(s);
  }
  return { sampleRate: buffer.sampleRate, frames: buffer.length, hash: (h >>> 0).toString(16).padStart(8, '0'), peak, spots };
}

/**
 * Compares a render with the recorded one.
 * @param {Fingerprint} now
 * @param {Fingerprint} then
 * @returns {{same: boolean, exact: boolean, worst: number}}  worst: the biggest difference between stored sample values
 */
export function compareFingerprints(now, then) {
  let worst = 0;
  for (let ch = 0; ch < 2; ch++) {
    const a = now.spots[ch] || [];
    const b = (then.spots && then.spots[ch]) || [];
    // A recording may keep every sample value, or every second, fourth... of them.
    const stride = b.length > 0 && a.length % b.length === 0 ? a.length / b.length : 0;
    if (!stride) return { same: false, exact: false, worst: Infinity };
    for (let i = 0; i < b.length; i++) worst = Math.max(worst, Math.abs(a[i * stride] - b[i]));
  }
  const exact = now.hash === then.hash && now.frames === then.frames;
  return { same: exact || (now.frames === then.frames && worst < 2e-6), exact, worst };
}
