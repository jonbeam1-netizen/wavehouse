// What the screens need to know about sounds that can be picked or dragged: the presets (synth
// sounds, drum kits, sampler presets) and the built-in sounds of the sound bank (data/sounds.json).
// Pure: it reads the Defs and the song, never changes them. app.js uses the same answers, so what a
// drop does and what the screen says it will do can never differ.
//
// Ids. A dragged or clicked item carries one id (data-sound, data-id). Presets keep their own ids;
// a built-in sound of the bank is "bank:<id>" (data/sounds.json ids), and a sound a player loaded
// into this song (song.sounds, stage 4) is "file:<id>", so neither ever clashes with a preset's id.
//
// Drop zones (data-drop-zone, see input/input.js): 'sequencer', 'seq:<trackId>' (an
// instrument's rows in the sequencer) and 'pad:<trackId>:<pad index>' (one pad row of a kit).

import { soundLabel } from '../song/song.js';
import { padTypeName, presetById } from '../song/song.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../song/song.js').SoundRef} SoundRef */

/** The id prefix of a built-in sound of the bank. */
export const BANK = 'bank:';

/** The id prefix of a sound a player loaded into this song (an entry of song.sounds). */
export const FILE = 'file:';

/**
 * Item 22 L: the id prefix of one of the player's own presets ("My sounds", myPresets.js). They are
 * found in `defs.mine`, the list app.js keeps up to date (on this PC only; a friend without the
 * preset gets its whole patch and name in the load edit, never this id's preset).
 */
export const MINE = 'mine:';

/**
 * Something that can be picked or dragged.
 * @typedef {Object} SoundEntry
 * @property {'synth'|'drums'|'sampler'|'bank'|'file'} kind   a synth preset, a drum kit, a sampler preset, a bank
 *           sound, a sound loaded into this song (a 'file' acts as a bank sound everywhere)
 * @property {string} name
 * @property {any} [preset]         the preset (not for a bank sound)
 * @property {SoundRef|null} sound  the bank sound it brings (a bank sound, a sampler preset), else null
 */

/**
 * @param {Defs} defs
 * @param {string} id   a preset id, "bank:<id>", "file:<id>" or "mine:<id>"
 * @param {Song} [song]  the song, for a loaded sound ("file:<id>" must be in its table)
 * @returns {SoundEntry|null}
 */
export function soundEntry(defs, id, song) {
  if (typeof id !== 'string' || !id) return null;
  if (id.startsWith(FILE)) {
    const fid = id.slice(FILE.length);
    const table = song && song.sounds ? song.sounds : {};
    if (!Object.prototype.hasOwnProperty.call(table, fid)) return null;
    return { kind: 'file', name: table[fid].name || 'Sound', sound: { kind: 'file', id: fid } };
  }
  if (id.startsWith(MINE)) {
    const list = /** @type {any} */ (defs).mine;
    const p = Array.isArray(list) ? list.find((/** @type {any} */ x) => MINE + x.id === id) : null;
    if (!p) return null;
    // As a preset it carries its own id ("mine:<id>"), so the song names it so.
    const preset = Object.assign({}, p, { id });
    return { kind: p.kind, name: p.name, preset, sound: p.kind === 'sampler' && p.sound ? { kind: 'builtin', id: p.sound.id } : null };
  }
  if (id.startsWith(BANK)) {
    const sid = id.slice(BANK.length);
    const s = defs.sounds && Object.prototype.hasOwnProperty.call(defs.sounds.byId, sid) ? defs.sounds.byId[sid] : null;
    return s ? { kind: 'bank', name: s.name, sound: { kind: 'builtin', id: sid } } : null;
  }
  const s = defs.presets.synth.find((p) => p.id === id);
  if (s) return { kind: 'synth', name: s.name, preset: s, sound: null };
  // Item 149: a kit id that left the list (a "2" kit) loads the fresh kit that replaced it.
  const d = presetById(defs.presets.drums || [], id);
  if (d) return { kind: 'drums', name: d.name, preset: d, sound: null };
  const m = (defs.presets.sampler || []).find((p) => p.id === id);
  if (m) return { kind: 'sampler', name: m.name, preset: m, sound: m.sound ? { kind: 'builtin', id: m.sound.id } : null };
  return null;
}

/**
 * What a drop of this item on this zone does.
 *   'patch'  the instrument gets the preset (same kind)
 *   'sound'  the sampler gets the bank sound
 *   'pad'    that pad of the kit plays the sound
 *   'new'    a new instrument of `kind` with it
 * @typedef {Object} DropOutcome
 * @property {'patch'|'sound'|'pad'|'new'} act
 * @property {'synth'|'drums'|'sampler'} kind   the kind of the instrument it lands on or makes
 * @property {string} trackId                   '' for a new one
 * @property {number} pad                       -1 unless act is 'pad'
 * @property {string} text                      what the screen says ("Drop: ...")
 */

/**
 * @param {Song} song
 * @param {Defs} defs
 * @param {string} id
 * @param {string|null|undefined} zone
 * @returns {DropOutcome|null}   null for an id that is not a sound
 */
export function dropOutcome(song, defs, id, zone) {
  const e = soundEntry(defs, id, song);
  if (!e) return null;
  // A loaded sound goes wherever a built-in sound goes.
  const bankLike = e.kind === 'bank' || e.kind === 'file';
  const z = typeof zone === 'string' ? zone : '';
  let trackId = '';
  let pad = -1;
  if (z.startsWith('seq:')) trackId = z.slice(4);
  else if (z.startsWith('pad:')) {
    const cut = z.lastIndexOf(':');
    trackId = z.slice(4, cut);
    pad = Number(z.slice(cut + 1));
  }
  const t = trackId ? song.tracks[trackId] || null : null;
  const newKind = bankLike ? 'sampler' : /** @type {'synth'|'drums'|'sampler'} */ (e.kind);
  const what = e.kind === 'drums' ? 'kit' : 'sound';
  const fresh = { act: /** @type {'new'} */ ('new'), kind: newKind, trackId: '', pad: -1, text: 'Drop: a new ' + (newKind === 'sampler' ? 'sampler' : 'instrument') + ' with this ' + what };
  if (!t) return fresh;
  // A bank sound (or a sampler preset's sound) on one pad row of a kit: that pad plays it.
  if (t.kind === 'drums' && pad >= 0 && pad < defs.drums.pads.length && e.sound && (bankLike || e.kind === 'sampler')) {
    return { act: 'pad', kind: 'drums', trackId: t.id, pad, text: 'Drop: pad ' + (pad + 1) + ' of ' + t.name + ' plays ' + e.name };
  }
  if (t.kind === e.kind) return { act: 'patch', kind: t.kind, trackId: t.id, pad: -1, text: 'Drop: ' + t.name + ' gets this ' + what };
  if (bankLike && t.kind === 'sampler') return { act: 'sound', kind: 'sampler', trackId: t.id, pad: -1, text: 'Drop: ' + t.name + ' plays ' + e.name };
  return fresh;
}

/**
 * The bank sound a pad of a kit plays, or null (it plays its drum).
 * @param {Track} track
 * @param {Defs} defs
 * @param {number} index
 * @returns {SoundRef|null}
 */
export function padSoundOf(track, defs, index) {
  const pad = defs.drums.pads[index];
  return pad && track && track.padSounds && track.padSounds[pad.id] ? track.padSounds[pad.id] : null;
}

/**
 * The name a pad shows: the one the player gave it, else the sound it plays, else its drum.
 * @param {Track} track
 * @param {Defs} defs
 * @param {number} index
 * @param {Song} [song]   the song, for the name of a loaded sound
 * @returns {string}
 */
export function padName(track, defs, index, song) {
  const pad = defs.drums.pads[index];
  if (!pad) return 'Pad ' + (index + 1);
  const own = track && track.padNames ? track.padNames[pad.id] : '';
  if (typeof own === 'string' && own) return own;
  const ref = padSoundOf(track, defs, index);
  if (ref) return soundLabel(defs, ref, song);
  return padTypeName(track, defs, index);
}

/**
 * A rough picture of a sound for a thumbnail: the loudest sample in each of `n` slices (0..1,
 * on a square-root scale).
 * @param {Float32Array[]} channels
 * @param {number} n
 * @returns {number[]}
 */
export function soundOutline(channels, n) {
  const len = channels.length ? channels[0].length : 0;
  /** @type {number[]} */
  const out = [];
  let top = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * len) / n);
    const b = Math.max(a + 1, Math.floor(((i + 1) * len) / n));
    let m = 0;
    for (const ch of channels) for (let j = a; j < b && j < len; j++) { const v = Math.abs(ch[j]); if (v > m) m = v; }
    out.push(m);
    if (m > top) top = m;
  }
  // On a square-root scale, so the tail of a drum hit still shows (a plain scale draws only its attack).
  return top > 0 ? out.map((v) => Math.sqrt(v / top)) : out;
}

/**
 * The SVG path of a thumbnail: the outline mirrored round the middle, in a box of w x h.
 * @param {number[]} outline   soundOutline
 * @param {number} w
 * @param {number} h
 * @returns {string}
 */
export function outlinePath(outline, w, h) {
  const n = outline.length;
  if (!n) return '';
  const mid = h / 2;
  let d = '';
  for (let i = 0; i < n; i++) d += (i ? 'L' : 'M') + ((i / Math.max(1, n - 1)) * w).toFixed(1) + ' ' + (mid - outline[i] * (mid - 0.5)).toFixed(1);
  for (let i = n - 1; i >= 0; i--) d += 'L' + ((i / Math.max(1, n - 1)) * w).toFixed(1) + ' ' + (mid + outline[i] * (mid - 0.5)).toFixed(1);
  return d + 'Z';
}
