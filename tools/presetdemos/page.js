// The preset demo page (item 81). For the sounds of the preset packs by style (data/presetPacks/):
// it plays each one a two-bar phrase suited to its job (tools/presetdemos/phrases.json), into
// memory (engine.renderOffline, never the speakers), and measures the result: peak, loudness, DC,
// brightness, width, and a small fingerprint used to spot two sounds that are nearly the same.
//
// By hand: open tools/preset-demos.html, pick a style and press Render. Each sound then gets its
// numbers and a small player to hear its demo (a click on the player is the only thing that makes
// sound here; with ?mute=1 in the address there are no players at all).
// From a test driver: window.GAME.debug.presetDemos.run({ ids, wav }) gives the numbers (and the
// WAVs as base64 text) as one JSON text.
//
// Numbers do not prove how a sound sounds: they catch silence, clipping, DC and doubles.
import { loadData } from '../../dataLoader.js';
import { createSong, createTrack } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { Engine } from '../../engine/engine.js';
import { encodeWav } from '../../engine/wav.js';
import { fft } from '../../engine/tables/builder.js';
import { loudness, peakDb, dcOffset } from '../enginecheck/measure.js';
import { presetLoudness, valueOf, TARGETS } from '../enginecheck/audit.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../song/song.js').Preset} Preset */
/** @typedef {import('../../engine/messages.js').TimedEvent} TimedEvent */

const TRACK = 't1';
const RATE = 48000;
const MUTED = new URLSearchParams(location.search).get('mute') === '1';
/** The fingerprint: this many bands from BAND_LOW to BAND_HIGH Hz, and this many slices of level over time. */
const BANDS = 30;
const BAND_LOW = 30;
const BAND_HIGH = 16000;
const SLICES = 16;
/** The longest tail kept after the last bar of a demo (seconds). */
const MAX_TAIL = 3;

/**
 * @typedef {Object} DemoStats
 * @property {string} id
 * @property {string} name
 * @property {string} tag
 * @property {string} genre
 * @property {string} phrase        the phrase it played
 * @property {number} seconds       length of the demo
 * @property {number} peak          dBFS, the loudest sample of the demo
 * @property {number} lufs          loudness of the two bars (LUFS, ungated)
 * @property {number} dc            the average level (0 = none)
 * @property {number} centroid      Hz: where the middle of the energy sits (brightness)
 * @property {number} low           share of the energy under 120 Hz, 0..1
 * @property {number} width         side level against mid level (0 = mono)
 * @property {number} single        the loudness rule's number: one note, velocity 0.8 (LUFS)
 * @property {number} chord         three notes (LUFS)
 * @property {number} chordPeak     dBFS of the three notes
 * @property {number} target        what its kind aims for (LUFS)
 * @property {number} level         its voice.level now
 * @property {number} wantLevel     the voice.level that would land it on the target
 * @property {number[]} bands       fingerprint: dB per band of one C3 note, loudest band = 0
 * @property {number[]} slices      fingerprint: dB per slice of time of that note, loudest = 0
 * @property {string} [wav]         the demo as a 16 bit WAV, base64
 */

/**
 * A song with one synth track carrying the preset.
 * @param {Defs} defs
 * @param {Preset} preset
 * @returns {any}
 */
function songWith(defs, preset) {
  const song = createSong(defs);
  applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'synth', TRACK, 'Demo', 0), index: 0 }, defs);
  if (applyEdit(song, { op: 'patchLoad', trackId: TRACK, params: preset.params || {}, mods: preset.mods || [], lfos: preset.lfos }, defs) === null) {
    throw new Error('patchLoad refused ' + preset.id);
  }
  return song;
}

/**
 * The phrase a preset plays and its tempo.
 * @param {any} phrases   tools/presetdemos/phrases.json
 * @param {Preset} preset
 * @returns {{name: string, bpm: number, notes: any[]}}
 */
export function phraseFor(phrases, preset) {
  const style = phrases.styles[preset.genre || ''] || { bpm: 120, kinds: {} };
  const own = phrases.byId[preset.id];
  const name = typeof own === 'string' ? own : style.kinds[preset.tag] || 'long-note';
  return { name, bpm: style.bpm, notes: phrases.phrases[name] || phrases.phrases['long-note'] };
}

/**
 * A phrase as timed notes.
 * @param {any[]} notes   [beat, beats, pitch or pitches, velocity]
 * @param {number} bpm
 * @returns {TimedEvent[]}
 */
export function phraseEvents(notes, bpm) {
  const beat = 60 / bpm;
  /** @type {any[]} */
  const out = [];
  for (const n of notes) {
    const pitches = Array.isArray(n[2]) ? n[2] : [n[2]];
    for (const pitch of pitches) {
      out.push({ time: n[0] * beat, type: 'noteOn', trackId: TRACK, pitch, vel: n[3] });
      out.push({ time: (n[0] + n[1]) * beat, type: 'noteOff', trackId: TRACK, pitch });
    }
  }
  // At the same moment a key goes up before the next goes down.
  out.sort((a, b) => a.time - b.time || (a.type === b.type ? 0 : a.type === 'noteOff' ? -1 : 1));
  return out;
}

/**
 * The average power spectrum of a buffer (both channels mixed), in bands, and its brightness.
 * @param {AudioBuffer} buffer
 * @param {number} from   seconds
 * @param {number} to     seconds
 * @returns {{bands: number[], centroid: number, low: number}}  bands in dB, the loudest = 0
 */
function bandsOf(buffer, from, to) {
  const size = 4096;
  const L = buffer.getChannelData(0);
  const R = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : L;
  const a = Math.round(from * buffer.sampleRate);
  const b = Math.min(L.length, Math.round(to * buffer.sampleRate));
  const power = new Float64Array(size / 2 + 1);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let at = a; at + size <= b; at += size / 2) {
    for (let i = 0; i < size; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
      re[i] = (L[at + i] + R[at + i]) * 0.5 * w;
      im[i] = 0;
    }
    fft(re, im, false);
    for (let k = 0; k <= size / 2; k++) power[k] += re[k] * re[k] + im[k] * im[k];
  }
  const hzPerBin = buffer.sampleRate / size;
  const sums = new Array(BANDS).fill(0);
  let all = 0;
  let weighted = 0;
  let low = 0;
  for (let k = 1; k <= size / 2; k++) {
    const hz = k * hzPerBin;
    all += power[k];
    weighted += power[k] * hz;
    if (hz < 120) low += power[k];
    if (hz < BAND_LOW || hz >= BAND_HIGH) continue;
    sums[Math.min(BANDS - 1, Math.floor((BANDS * Math.log(hz / BAND_LOW)) / Math.log(BAND_HIGH / BAND_LOW)))] += power[k];
  }
  const top = Math.max(1e-30, ...sums);
  return {
    bands: sums.map((s) => Math.round(Math.max(-80, 10 * Math.log10(Math.max(1e-30, s) / top)) * 10) / 10),
    centroid: all > 0 ? weighted / all : 0,
    low: all > 0 ? low / all : 0,
  };
}

/**
 * The level of a buffer over time, in slices (dB, the loudest = 0).
 * @param {AudioBuffer} buffer
 * @returns {number[]}
 */
function slicesOf(buffer) {
  const L = buffer.getChannelData(0);
  const R = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : L;
  const n = Math.floor(L.length / SLICES);
  /** @type {number[]} */
  const out = [];
  for (let s = 0; s < SLICES; s++) {
    let sum = 0;
    for (let i = s * n; i < (s + 1) * n; i++) sum += L[i] * L[i] + R[i] * R[i];
    out.push(sum / (2 * n));
  }
  const top = Math.max(1e-30, ...out);
  return out.map((v) => Math.round(Math.max(-80, 10 * Math.log10(Math.max(1e-30, v) / top)) * 10) / 10);
}

/**
 * Side level against mid level (0 = mono, 1 = as much at the sides as in the middle).
 * @param {AudioBuffer} buffer
 * @returns {number}
 */
function widthOf(buffer) {
  if (buffer.numberOfChannels < 2) return 0;
  const L = buffer.getChannelData(0);
  const R = buffer.getChannelData(1);
  let mid = 0;
  let side = 0;
  for (let i = 0; i < L.length; i++) { const m = L[i] + R[i]; const s = L[i] - R[i]; mid += m * m; side += s * s; }
  return mid > 0 ? Math.sqrt(side / mid) : 0;
}

/**
 * @param {AudioBuffer} buffer
 * @returns {string}  a 16 bit WAV as base64
 */
function wavText(buffer) {
  const wav = new Uint8Array(encodeWav([buffer.getChannelData(0), buffer.getChannelData(1)], buffer.sampleRate, 16));
  let s = '';
  for (let i = 0; i < wav.length; i += 0x8000) s += String.fromCharCode.apply(null, /** @type {any} */ (wav.subarray(i, i + 0x8000)));
  return btoa(s);
}

/**
 * Renders and measures one preset.
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {any} phrases
 * @param {Preset} preset
 * @param {boolean} withWav
 * @returns {Promise<DemoStats>}
 */
export async function demoOf(engine, defs, phrases, preset, withWav) {
  const ph = phraseFor(phrases, preset);
  const bars = (phrases.bars * phrases.beatsPerBar * 60) / ph.bpm;
  const ampRelease = 'env' + (1 + Math.round(Number(preset.params['voice.ampEnv']) || 0)) + '.release';
  const tail = Math.min(MAX_TAIL, valueOf(defs, preset, ampRelease) / 1000 + 0.3);
  const demo = await engine.renderOffline(defs, songWith(defs, preset), phraseEvents(ph.notes, ph.bpm), bars + tail, RATE);
  const spec = bandsOf(demo, 0, bars + tail);
  const rule = await presetLoudness(engine, defs, preset);
  // The fingerprint: one C3, a second long, and what is left of it half a second later.
  const one = await engine.renderOffline(defs, songWith(defs, preset), [
    { time: 0, type: 'noteOn', trackId: TRACK, pitch: 48, vel: 0.8 },
    { time: 1, type: 'noteOff', trackId: TRACK, pitch: 48 },
  ], 1.6, RATE);
  const target = /** @type {any} */ (TARGETS)[preset.tag];
  const level = valueOf(defs, preset, 'voice.level');
  const r1 = (/** @type {number} */ v) => Math.round(v * 10) / 10;
  /** @type {DemoStats} */
  const out = {
    id: preset.id, name: preset.name, tag: preset.tag, genre: preset.genre || '', phrase: ph.name,
    seconds: Math.round((bars + tail) * 100) / 100,
    peak: r1(peakDb(demo)), lufs: r1(loudness(demo, 0, bars)), dc: dcOffset(demo, 0, bars),
    centroid: Math.round(spec.centroid), low: Math.round(spec.low * 1000) / 1000, width: Math.round(widthOf(demo) * 100) / 100,
    single: r1(rule.single), chord: r1(rule.chord), chordPeak: r1(rule.peak), target,
    level, wantLevel: Math.round(level * Math.pow(10, (target - rule.single) / 20) * 1000) / 1000,
    bands: bandsOf(one, 0, 1.6).bands, slices: slicesOf(one),
  };
  if (withWav) out.wav = wavText(demo);
  return out;
}

// ------------------------------------------------------------------ the page

let status = 'Loading…';
/** @type {DemoStats[]} */
const rows = [];
/** @type {Object<string, string>} */
const urls = {};
/** @type {{defs: Defs, engine: Engine, phrases: any}|null} */
let kit = null;
let busy = false;
let picked = '';

/**
 * @param {string} tag
 * @param {string} cls
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** @returns {void} */
function draw() {
  const root = document.getElementById('game');
  if (!root) return;
  const page = el('main', 'tool');
  page.append(el('h1', '', 'Preset demos'));
  page.append(el('p', '', 'The sounds of the preset packs, each playing two bars. Rendering is silent. '
    + (MUTED ? 'Muted: no players.' : 'A click on a player is the only thing that makes sound here.')
    + ' Numbers do not prove how a sound sounds.'));
  if (kit) {
    const bar = el('p', '');
    for (const g of kit.defs.presets.genres) {
      const b = /** @type {HTMLButtonElement} */ (el('button', 'pill-btn', 'Render ' + g.name));
      b.type = 'button';
      b.disabled = busy;
      b.addEventListener('click', () => { picked = g.id; renderStyle(g.id); });
      bar.append(b, ' ');
    }
    page.append(bar);
  }
  page.append(el('p', 'tool-status', status));
  const wrap = el('div', 'tool-table-wrap');
  const table = el('table', '');
  const head = el('tr', '');
  for (const t of ['Sound', 'Kind', 'Phrase', 'Peak dBFS', 'Demo LUFS', 'Rule LUFS (aim)', 'Chord peak', 'Bright Hz', 'Width', 'Hear']) head.append(el('th', '', t));
  table.append(head);
  for (const r of rows) {
    const row = el('tr', '');
    const okPeak = r.peak < -0.1 && r.chordPeak < -1;
    const okLoud = Math.abs(r.single - r.target) <= TARGETS.window;
    row.append(el('td', '', r.name), el('td', '', r.tag), el('td', '', r.phrase));
    row.append(el('td', okPeak ? 'pass' : 'fail', r.peak.toFixed(1)));
    row.append(el('td', '', r.lufs.toFixed(1)));
    row.append(el('td', okLoud ? 'pass' : 'fail', r.single.toFixed(1) + ' (' + r.target + ')'));
    row.append(el('td', '', r.chordPeak.toFixed(1)), el('td', '', String(r.centroid)), el('td', '', r.width.toFixed(2)));
    const hear = el('td', '');
    if (!MUTED && urls[r.id]) {
      const audio = /** @type {HTMLAudioElement} */ (el('audio', ''));
      audio.controls = true;
      audio.preload = 'none';
      audio.src = urls[r.id];
      hear.append(audio);
    }
    row.append(hear);
    table.append(row);
  }
  wrap.append(table);
  page.append(wrap);
  root.replaceChildren(page);
}

/**
 * Renders every sound of one style onto the page (by hand).
 * @param {string} genre
 * @returns {Promise<void>}
 */
async function renderStyle(genre) {
  if (!kit || busy) return;
  busy = true;
  rows.length = 0;
  for (const id of Object.keys(urls)) { URL.revokeObjectURL(urls[id]); delete urls[id]; }
  const list = kit.defs.presets.synth.filter((p) => p.genre === genre);
  for (const p of list) {
    status = 'Rendering ' + p.name + '… (' + (rows.length + 1) + ' of ' + list.length + ')';
    draw();
    const r = await demoOf(kit.engine, kit.defs, kit.phrases, p, !MUTED);
    if (r.wav) {
      const bin = atob(r.wav);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      urls[r.id] = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
      delete r.wav;
    }
    rows.push(r);
  }
  busy = false;
  status = 'Done: ' + rows.length + ' sounds of ' + picked + '.';
  draw();
}

/**
 * For a test driver: the numbers (and WAVs) of the sounds named, as one JSON text.
 * @param {{ids?: string[], genre?: string, wav?: boolean}} opts
 * @returns {Promise<string>}
 */
async function run(opts) {
  try {
    for (let i = 0; i < 300 && !kit; i++) await new Promise((r) => setTimeout(r, 100));
    if (!kit) return JSON.stringify({ error: 'the page did not load' });
    const o = opts || {};
    const list = kit.defs.presets.synth.filter((p) => (o.ids ? o.ids.includes(p.id) : o.genre ? p.genre === o.genre : !!p.genre));
    /** @type {DemoStats[]} */
    const out = [];
    for (const p of list) out.push(await demoOf(kit.engine, kit.defs, kit.phrases, p, !!o.wav));
    return JSON.stringify({ stats: out });
  } catch (err) {
    return JSON.stringify({ error: err instanceof Error ? err.message + ' ' + (err.stack || '') : String(err) });
  }
}

/** @type {any} */ (window).GAME = {
  debug: {
    presetDemos: {
      run,
      /** @returns {{id: string, name: string, tag: string, genre: string}[]} */
      list: () => (kit ? kit.defs.presets.synth.map((p) => ({ id: p.id, name: p.name, tag: p.tag, genre: p.genre || '' })) : []),
      /** @returns {boolean} */
      ready: () => !!kit,
    },
  },
};

/** @returns {Promise<void>} */
async function start() {
  draw();
  try {
    const data = await loadData();
    const response = await fetch(new URL('./phrases.json', import.meta.url));
    if (!response.ok) throw new Error('phrases.json could not be read');
    kit = { defs: data.defs, engine: new Engine({ muted: true, volume: 0, data: data.engine }), phrases: await response.json() };
    status = 'Ready: ' + kit.defs.presets.synth.filter((p) => p.genre).length + ' sounds in ' + kit.defs.presets.genres.length + ' styles. Pick a style.';
  } catch (err) {
    status = 'Stopped by an error: ' + (err instanceof Error ? err.message : String(err));
  }
  draw();
}

start();
