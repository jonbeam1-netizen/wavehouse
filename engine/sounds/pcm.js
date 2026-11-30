// Players' own sounds in their one canonical form (song format 7), and the small pure tools around it.
// No DOM, no audio context: it runs on the page, in workers and in the check pages.
//
// THE CANONICAL FORM (Pcm). Whatever file a player loads is decoded by the browser once, on the PC of
// the player who loads it, and turned at once into this form. Only this form is ever stored, hashed,
// sent to friends or played; a PC never decodes a file that came from another player.
//   - 16-bit signed samples, 1 or 2 channels, interleaved (left, right, left, ...), little-endian bytes,
//   - its own sample rate, a whole number from SOUND_MIN_RATE (8000) to SOUND_MAX_RATE (48000);
//     a higher rate is resampled down to 48000 here (resample: a Blackman-windowed sinc),
//   - one channel when both sides are equal (as the built-in sounds),
//   - at most limits.maxSoundSeconds long and limits.maxSoundBytes bytes. A longer file is refused
//     with a plain sentence; nothing is trimmed without the player knowing.
// Its fingerprint is the SHA-256 (crypto.subtle) of a 16-byte header (the letters WHS1, the rate,
// the channels and the frames, each a 32-bit little-endian whole number) followed by the sample
// bytes. The song's id for the sound is the first SOUND_ID_LENGTH hex digits of it.
//
// Playing: pcmToChannels turns the samples into numbers from -1 to 1 (sample / 32768 below zero, / 32767 from zero up: toFloat) and
// readyFromPcm adds the quieter copies for high notes (levels.js), exactly as a built-in sound.

import { buildLevels } from './levels.js';
import { SOUND_MIN_RATE, SOUND_MAX_RATE, SOUND_ID_LENGTH } from '../../song/song.js';

/**
 * A sound in the canonical form.
 * @typedef {Object} Pcm
 * @property {number} rate       whole, SOUND_MIN_RATE..SOUND_MAX_RATE
 * @property {number} channels   1 or 2
 * @property {number} frames     samples per channel
 * @property {Int16Array} data   frames * channels samples, interleaved
 */

/** True on a little-endian machine (every PC and phone in use). Int16Array then matches the bytes. */
const LITTLE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/**
 * The limits a loaded sound must keep (Defs.limits).
 * @typedef {{maxSoundSeconds: number, maxSoundBytes: number}} SoundLimits
 */

/**
 * Seconds as a short text for a sentence: "14.2", "9.95", "300".
 * @param {number} s
 * @returns {string}
 */
function secondsText(s) {
  if (s >= 100) return String(Math.round(s));
  if (s >= 10) return String(Math.round(s * 10) / 10);
  return String(Math.round(s * 100) / 100);
}

/**
 * Bytes as a short text: "2.4 MB", "830 KB".
 * @param {number} n
 * @returns {string}
 */
export function bytesText(n) {
  if (n >= 1e6) return (Math.round(n / 1e5) / 10) + ' MB';
  return Math.max(1, Math.round(n / 1e3)) + ' KB';
}

/**
 * The sentence for a sound that is too long.
 * @param {number} seconds   how long the file is
 * @param {number} limit     the most seconds allowed
 * @returns {string}
 */
export function tooLongText(seconds, limit) {
  return 'This file is ' + secondsText(seconds) + ' seconds long. A sound can be at most ' + secondsText(limit) + ' seconds: shorten it and load it again.';
}

/**
 * Resample one channel with a Blackman-windowed sinc (cutoff a little under the lower of the two
 * top notes, so nothing folds back). Used to bring a rate above SOUND_MAX_RATE down to it.
 * @param {Float32Array} x
 * @param {number} from   samples a second now
 * @param {number} to     samples a second wanted
 * @returns {Float32Array}
 */
export function resample(x, from, to) {
  const ratio = from / to;                  // input samples per output sample
  const len = Math.max(1, Math.floor((x.length * to) / from));
  const out = new Float32Array(len);
  const cutoff = 0.45 * Math.min(1, to / from); // in cycles per input sample
  const half = Math.ceil(16 / Math.min(1, to / from)); // 16 zero crossings of the narrower sinc each side
  for (let j = 0; j < len; j++) {
    const centre = j * ratio;
    const first = Math.ceil(centre - half);
    const last = Math.floor(centre + half);
    let acc = 0;
    let wsum = 0;
    for (let i = first; i <= last; i++) {
      const t = i - centre;
      const sinc = t === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * t) / (Math.PI * t);
      const u = (t + half) / (2 * half);
      const w = u <= 0 || u >= 1 ? 0 : 0.42 - 0.5 * Math.cos(2 * Math.PI * u) + 0.08 * Math.cos(4 * Math.PI * u);
      const k = sinc * w;
      wsum += k;
      if (i >= 0 && i < x.length) acc += k * x[i];
    }
    out[j] = wsum !== 0 ? acc / wsum : 0;
  }
  return out;
}

/**
 * Turn decoded channels (numbers from -1 to 1, as the browser's decoder gives them) into the canonical
 * form, or a sentence saying why not. Stereo with equal sides becomes one channel; more than two
 * channels keep the first two (left and right).
 * @param {Float32Array[]} channels
 * @param {number} rate
 * @param {SoundLimits} limits
 * @returns {{pcm: Pcm|null, refusal: string, resampledFrom: number}}  resampledFrom: the file's rate when it was brought down, else 0
 */
export function canonicalFromChannels(channels, rate, limits) {
  if (!Array.isArray(channels) || channels.length === 0 || !(channels[0] instanceof Float32Array) || channels[0].length === 0) {
    return { pcm: null, refusal: 'This file has no sound in it.', resampledFrom: 0 };
  }
  if (!Number.isFinite(rate) || rate < SOUND_MIN_RATE) {
    return { pcm: null, refusal: 'This file plays at ' + Math.round(rate) + ' samples a second. A sound needs at least ' + SOUND_MIN_RATE + '.', resampledFrom: 0 };
  }
  const seconds = channels[0].length / rate;
  if (seconds > limits.maxSoundSeconds) return { pcm: null, refusal: tooLongText(seconds, limits.maxSoundSeconds), resampledFrom: 0 };
  let list = channels.slice(0, 2);
  if (list.length === 2 && sameSamples(list[0], list[1])) list = [list[0]];
  let r = Math.round(rate);
  let resampledFrom = 0;
  if (r > SOUND_MAX_RATE) {
    list = list.map((ch) => resample(ch, r, SOUND_MAX_RATE));
    resampledFrom = r;
    r = SOUND_MAX_RATE;
  }
  const frames = list[0].length;
  const n = list.length;
  if (frames > Math.floor(limits.maxSoundSeconds * r)) return { pcm: null, refusal: tooLongText(frames / r, limits.maxSoundSeconds), resampledFrom: 0 };
  const bytes = frames * n * 2;
  if (bytes > limits.maxSoundBytes) {
    return { pcm: null, refusal: 'This file is too big as a sound (' + bytesText(bytes) + '). A sound can be at most ' + bytesText(limits.maxSoundBytes) + ': shorten it or make it mono.', resampledFrom: 0 };
  }
  const data = new Int16Array(frames * n);
  for (let c = 0; c < n; c++) {
    const src = list[c];
    for (let i = 0; i < frames; i++) data[i * n + c] = toInt16(src[i]);
  }
  return { pcm: { rate: r, channels: n, frames, data }, refusal: '', resampledFrom };
}

/**
 * True when two channels hold the same samples.
 * @param {Float32Array} a
 * @param {Float32Array} b
 * @returns {boolean}
 */
function sameSamples(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * One number from -1 to 1 as a 16-bit sample (rounded, clipped; NaN = 0). Below zero it is scaled by
 * 32768, from zero up by 32767: the way browsers decode a 16-bit WAV file, so a 16-bit WAV keeps its
 * samples exactly, and toFloat undoes it exactly.
 * @param {number} v
 * @returns {number}
 */
export function toInt16(v) {
  if (!(v === v)) return 0;
  const s = Math.round(v < 0 ? v * 32768 : v * 32767);
  return s > 32767 ? 32767 : s < -32768 ? -32768 : s;
}

/**
 * One 16-bit sample as a number from -1 to 1 (the other way round from toInt16).
 * @param {number} s
 * @returns {number}
 */
export function toFloat(s) {
  return s < 0 ? s / 32768 : s / 32767;
}

/**
 * The sound's channels as numbers from -1 to 1 (toFloat), for playing.
 * @param {Pcm} pcm
 * @returns {Float32Array[]}
 */
export function pcmToChannels(pcm) {
  /** @type {Float32Array[]} */
  const out = [];
  const n = pcm.channels;
  for (let c = 0; c < n; c++) {
    const ch = new Float32Array(pcm.frames);
    for (let i = 0; i < pcm.frames; i++) ch[i] = toFloat(pcm.data[i * n + c]);
    out.push(ch);
  }
  return out;
}

/**
 * A sound ready for the sound bank (as engine/sounds/maker.js makes a built-in one): its levels and peak.
 * @param {Pcm} pcm
 * @param {{levels?: number, levelTaps?: number}} [numbers]   data/tuning.json engine.sounds
 * @returns {{rate: number, peak: number, levels: Float32Array[][]}}
 */
export function readyFromPcm(pcm, numbers) {
  const sn = numbers || {};
  const channels = pcmToChannels(pcm);
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > peak) peak = a; }
  return { rate: pcm.rate, peak, levels: buildLevels(channels, sn.levels || 5, sn.levelTaps || 47) };
}

/**
 * The sample bytes of a sound (little-endian), sharing the samples' memory where the machine allows.
 * @param {Pcm} pcm
 * @returns {Uint8Array}
 */
export function pcmBytes(pcm) {
  const d = pcm.data;
  if (LITTLE) return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
  const out = new Uint8Array(d.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < d.length; i++) view.setInt16(i * 2, d[i], true);
  return out;
}

/**
 * A sound from its sample bytes and what the song's table says about it, or null when they do not fit
 * together (the byte count must be exactly frames * channels * 2).
 * @param {Uint8Array} bytes
 * @param {{rate: number, channels: number, frames: number}} entry
 * @returns {Pcm|null}
 */
export function pcmFromBytes(bytes, entry) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== entry.frames * entry.channels * 2) return null;
  let data;
  if (LITTLE) {
    // A copy on its own aligned memory (the bytes may sit at an odd place in a bigger buffer).
    data = new Int16Array(bytes.length / 2);
    new Uint8Array(data.buffer).set(bytes);
  } else {
    data = new Int16Array(bytes.length / 2);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < data.length; i++) data[i] = view.getInt16(i * 2, true);
  }
  return { rate: entry.rate, channels: entry.channels, frames: entry.frames, data };
}

/**
 * The 16-byte header hashed in front of the samples: "WHS1", rate, channels, frames.
 * @param {number} rate
 * @param {number} channels
 * @param {number} frames
 * @returns {Uint8Array}
 */
export function soundHeader(rate, channels, frames) {
  const h = new Uint8Array(16);
  h.set([0x57, 0x48, 0x53, 0x31], 0);
  const v = new DataView(h.buffer);
  v.setUint32(4, rate >>> 0, true);
  v.setUint32(8, channels >>> 0, true);
  v.setUint32(12, frames >>> 0, true);
  return h;
}

/**
 * True when this browser can make the fingerprint (crypto.subtle exists only on https pages and
 * localhost).
 * @returns {boolean}
 */
export function canHash() {
  return typeof crypto !== 'undefined' && !!crypto.subtle && typeof crypto.subtle.digest === 'function';
}

/**
 * The SHA-256 of the header and the sample bytes, as 64 lower-case hex digits.
 * @param {{rate: number, channels: number, frames: number}} entry
 * @param {Uint8Array} bytes
 * @returns {Promise<string>}
 */
export async function hashSoundBytes(entry, bytes) {
  const all = new Uint8Array(16 + bytes.length);
  all.set(soundHeader(entry.rate, entry.channels, entry.frames), 0);
  all.set(bytes, 16);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', all));
  let hex = '';
  for (let i = 0; i < digest.length; i++) hex += (digest[i] < 16 ? '0' : '') + digest[i].toString(16);
  return hex;
}

/**
 * The song's table entry for a sound in the canonical form (hashes it).
 * @param {Pcm} pcm
 * @param {string} name
 * @returns {Promise<{id: string, entry: import('../../song/song.js').SoundEntry}>}
 */
export async function entryForPcm(pcm, name) {
  const bytes = pcmBytes(pcm);
  const hash = await hashSoundBytes(pcm, bytes);
  const clean = String(name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 64);
  return {
    id: hash.slice(0, SOUND_ID_LENGTH),
    entry: { name: clean, rate: pcm.rate, channels: pcm.channels, frames: pcm.frames, bytes: bytes.length, hash },
  };
}

/**
 * Whether these sample bytes are the sound the table entry describes: the right length and the same
 * fingerprint (the hash, and the id it starts with).
 * @param {string} id
 * @param {import('../../song/song.js').SoundEntry} entry
 * @param {Uint8Array} bytes
 * @returns {Promise<boolean>}
 */
export async function bytesMatch(id, entry, bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== entry.bytes || bytes.length !== entry.frames * entry.channels * 2) return false;
  const hash = await hashSoundBytes(entry, bytes);
  return hash === entry.hash && hash.slice(0, SOUND_ID_LENGTH) === id;
}

// ------------------------------------------------------------------ base64 (song files and the net)

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** @type {Int16Array} the value of each character code, -1 for a character that is not base64 */
const B64_VALUE = (() => {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
  return t;
})();

/**
 * Bytes as base64 text.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function toBase64(bytes) {
  /** @type {string[]} */
  const parts = [];
  const CHUNK = 3 * 4096;
  for (let start = 0; start < bytes.length; start += CHUNK) {
    const end = Math.min(bytes.length, start + CHUNK);
    let s = '';
    for (let i = start; i < end; i += 3) {
      const a = bytes[i];
      const b = i + 1 < end ? bytes[i + 1] : 0;
      const c = i + 2 < end ? bytes[i + 2] : 0;
      s += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)] + (i + 1 < end ? B64[((b & 15) << 2) | (c >> 6)] : '=') + (i + 2 < end ? B64[c & 63] : '=');
    }
    parts.push(s);
  }
  return parts.join('');
}

/**
 * Base64 text as bytes, or null when it is not clean base64 (only the 64 letters, padding at the end).
 * @param {any} text
 * @returns {Uint8Array|null}
 */
export function fromBase64(text) {
  if (typeof text !== 'string' || text.length % 4 !== 0) return null;
  let pad = 0;
  if (text.endsWith('==')) pad = 2; else if (text.endsWith('=')) pad = 1;
  const len = (text.length / 4) * 3 - pad;
  const out = new Uint8Array(len);
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    const last = i + 4 === text.length;
    const v = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const code = text.charCodeAt(i + k);
      if (last && code === 61 && k >= 4 - pad) { v[k] = 0; continue; }
      const x = code < 128 ? B64_VALUE[code] : -1;
      if (x < 0) return null;
      v[k] = x;
    }
    const n = (v[0] << 18) | (v[1] << 12) | (v[2] << 6) | v[3];
    if (o < len) out[o++] = (n >> 16) & 255;
    if (o < len) out[o++] = (n >> 8) & 255;
    if (o < len) out[o++] = n & 255;
  }
  return out;
}
