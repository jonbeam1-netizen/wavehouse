// Item 123: checks for the recorded built-in sounds (data/sounds.json make.from 'file': the Acoustic
// kit, made from Big Rusty Drums by tools/kitsamples/convert.py). Silent. Four kinds:
//   - every recorded sound is fetched and decoded, with every velocity layer the data names, at the
//     files' rate, its hardest layer at the converter's peak and each layer louder than the one below,
//   - the same samples on two engines (the decoder is lossless),
//   - straight from the instrument: a pad on a layered sound picks the layer by velocity, gets louder
//     with every step of velocity, and a pad on a sound without layers plays as before,
//   - the Acoustic Kit preset through the engine's own Export WAV (renderWav): every pad at three
//     velocities, each hit heard, louder with velocity, nothing clipped. GAME.debug.engineCheck.kitWav
//     keeps that WAV (a Blob) for listening.
import { createSong, createTrack, createPattern } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { Engine } from '../../engine/engine.js';
import { DrumTrack } from '../../engine/dsp/drums.js';
import { SoundBank, layerFor } from '../../engine/dsp/soundBank.js';
import { runTrack, eventsOf, PRINT_RATE } from './soundprint.js';

/** @typedef {import('../../song/song.js').Defs} Defs */

const G = 'Acoustic kit (recorded sounds, item 123)';
/** The converter's peak for a drum's hardest layer (tools/kitsamples/convert.py PEAK). */
const TOP_PEAK = 0.89;

/**
 * @param {Float32Array[]} chans
 * @param {number} [from]
 * @param {number} [to]
 * @returns {number}
 */
function peakOf(chans, from, to) {
  let m = 0;
  for (const d of chans) {
    const a = Math.max(0, from || 0);
    const b = Math.min(d.length, to === undefined ? d.length : to);
    for (let i = a; i < b; i++) { const v = Math.abs(d[i]); if (v > m) m = v; }
  }
  return m;
}

/** @param {number} v @returns {string} */
const db = (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-inf');

/**
 * A copy of a ready sound (layers too) that a bank may keep.
 * @param {any} s
 * @returns {any}
 */
function copyReady(s) {
  const cp = (/** @type {any} */ l) => ({ upTo: l.upTo, rate: l.rate, peak: l.peak, levels: l.levels.map((/** @type {Float32Array[]} */ lv) => lv.map((ch) => ch.slice())) });
  return Object.assign(cp(s), { layers: s.layers ? s.layers.map(cp) : undefined });
}

/**
 * Runs the checks.
 * @param {(group: string, name: string, pass: boolean, detail: string) => void} record
 * @param {{defs: Defs, raw: any, tuning: any, engine: any}} data
 * @param {Engine} engine
 * @returns {Promise<void>}
 */
export async function checkKitSamples(record, data, engine) {
  const defs = data.defs;
  const numbers = data.tuning.engine;
  const recorded = defs.sounds.list.filter((s) => s.make && /** @type {any} */ (s.make).from === 'file');
  record(G, 'The recorded sounds are in data/sounds.json', recorded.length >= 12, recorded.length + ' sounds: ' + recorded.map((s) => s.id).join(', '));

  // ---- every recorded sound, every layer
  const maker = await engine.soundMaker(defs);
  /** @type {Object<string, any>} */
  const ready = {};
  let bad = '';
  /** @type {string[]} */
  const lines = [];
  const t0 = performance.now();
  for (const s of recorded) {
    const make = /** @type {any} */ (s.make);
    try {
      const r = await maker.get(s.id);
      ready[s.id] = r;
      const layers = r.layers || [];
      const peaks = layers.map((/** @type {any} */ l) => l.peak);
      let rising = true;
      for (let k = 1; k < peaks.length; k++) if (!(peaks[k] > peaks[k - 1])) rising = false;
      const top = layers[layers.length - 1];
      if (layers.length !== make.layers.length || !rising || Math.abs(r.peak - TOP_PEAK * Math.pow(10, (make.gainDb || 0) / 20)) > 0.01 || r.rate !== make.rate || r.levels.length < 2 || top.levels !== r.levels) {
        bad += s.id + ' (' + layers.length + ' layers, peaks ' + peaks.map((/** @type {number} */ p) => db(p)).join('/') + ', rate ' + r.rate + '); ';
      }
      lines.push(s.id + ' ' + layers.length + 'x ' + peaks.map((/** @type {number} */ p) => db(p)).join('/') + ' dB ' + (r.levels[0][0].length / r.rate).toFixed(2) + ' s');
    } catch (err) {
      bad += s.id + ': ' + String(err) + '; ';
    }
  }
  record(G, 'Every recorded sound is fetched and decoded with all its velocity layers (hardest at the set peak and gain, each layer louder than the one below)',
    bad === '' && Object.keys(ready).length === recorded.length, bad || 'in ' + (performance.now() - t0).toFixed(0) + ' ms: ' + lines.join(', '));

  // ---- the same on two engines
  const other = new Engine({ muted: true, volume: 0, data: data.engine });
  const maker2 = await other.soundMaker(defs);
  let differ = '';
  for (const s of recorded) {
    if (!ready[s.id]) continue;
    const b = await maker2.get(s.id);
    if (b.hash !== ready[s.id].hash) differ += s.id + ' ';
  }
  record(G, 'Every recorded sound gives the same samples on two engines', differ === '', differ ? 'different: ' + differ : recorded.length + ' sounds the same');

  // ---- straight from the instrument: the layer follows velocity
  const bank = new SoundBank();
  for (const id of Object.keys(ready)) bank.add('builtin:' + id, copyReady(ready[id]));
  const snare = bank.get('builtin:ac-snare');
  if (snare && snare.layers) {
    const L = snare.layers;
    const picks = [0.05, 0.2, 0.4, 0.6, 0.8, 1].map((v) => L.indexOf(/** @type {any} */ (L.find((l) => l.sound === layerFor(L, v, 3).sound))));
    record(G, 'A velocity picks its layer (soft notes the softest, full notes the hardest)', picks[0] === 0 && picks[picks.length - 1] === L.length - 1 && picks.every((p, k) => k === 0 || p >= picks[k - 1]),
      'velocities 0.05, 0.2, 0.4, 0.6, 0.8, 1 play layers ' + picks.map((p) => p + 1).join(', ') + ' of ' + L.length);
  } else {
    record(G, 'A velocity picks its layer (soft notes the softest, full notes the hardest)', false, 'ac-snare has no layers in the bank');
  }
  const pads = defs.drums.pads.map((p) => p.id);
  const vels = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1];
  /** @type {string[]} */
  const rows = [];
  let notRising = '';
  for (const [pad, id] of [['snare', 'ac-snare'], ['kick', 'ac-kick'], ['hatClosed', 'ac-hat'], ['cymbal', 'ac-crash']]) {
    const song = createSong(defs);
    applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'K', 0) }, defs);
    applyEdit(song, { op: 'padSound', trackId: 'k', pad, sound: { kind: 'builtin', id } }, defs);
    /** @type {number[]} */
    const peaks = [];
    for (const v of vels) {
      const t = new DrumTrack('k', PRINT_RATE, numbers, defs.drums, numbers.modBlock, bank);
      t.load(song.tracks.k);
      const r = runTrack(t, eventsOf([[36 + pads.indexOf(pad), v, 0]]), Math.round(0.4 * PRINT_RATE), numbers.modBlock);
      peaks.push(peakOf([r.L, r.R]));
    }
    for (let k = 1; k < peaks.length; k++) if (!(peaks[k] > peaks[k - 1])) notRising += id + ' at ' + vels[k] + '; ';
    rows.push(id + ' ' + peaks.map(db).join('/'));
  }
  record(G, 'A pad on a recorded sound gets louder with every step of velocity (' + vels.join(', ') + ')', notRising === '', (notRising ? 'not louder: ' + notRising : '') + rows.join(', ') + ' dBFS');

  // ---- the Acoustic Kit through Export WAV
  const kit = defs.presets.drums.find((k) => k.id === 'acoustic-kit');
  if (!kit) { record(G, 'The Acoustic Kit is a kit of data/presets.json', false, 'no kit acoustic-kit'); return; }
  const pk = /** @type {any} */ (kit);
  const missing = pads.filter((p) => !pk.padSounds || !pk.padSounds[p] || !ready[pk.padSounds[p].id]);
  record(G, 'The Acoustic Kit plays a recorded sound on every pad', missing.length === 0, missing.length ? 'without: ' + missing.join(', ') : pads.map((p) => p + '=' + pk.padSounds[p].id).join(', '));
  const song = createSong(defs);
  applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'drums', 'k', 'Kit', 0) }, defs);
  applyEdit(song, { op: 'patchLoad', trackId: 'k', params: kit.params, padSounds: pk.padSounds || {} }, defs);
  // Every pad three times, soft, middle, full, a beat (4 steps) apart; 120 BPM: a step is 0.125 s.
  const soft = [0.3, 0.6, 0.9];
  const gapSteps = 8;
  const lengthSteps = pads.length * soft.length * gapSteps;
  const pat = createPattern('p', 'Kit', lengthSteps);
  /** @type {Object<string, any>} */
  const notes = {};
  let n = 0;
  pads.forEach((pad, i) => soft.forEach((v, j) => {
    const step = (i * soft.length + j) * gapSteps;
    notes['n' + n] = { id: 'n' + n, start: step * 24, length: 12, pitch: 36 + i, vel: v };
    n++;
  }));
  pat.parts.k = { notes, rowSteps: {} };
  applyEdit(song, { op: 'patternAdd', pattern: pat }, defs);
  applyEdit(song, { op: 'placeAdd', placement: { id: 'pl', patternId: 'p', lane: 0, startStep: 0, lengthSteps } }, defs);
  applyEdit(song, { op: 'songSet', key: 'bpm', value: 120 }, defs);
  const blob = await engine.renderWav(defs, song, { tailSeconds: 3, sampleRate: 48000, bits: 16 });
  /** @type {any} */ (window).GAME.debug.engineCheck.kitWav = blob;
  const audio = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await blob.arrayBuffer());
  const ch = [audio.getChannelData(0), audio.getChannelData(1)];
  const stepS = 15 / song.bpm;
  let quiet = '';
  let flat = '';
  /** @type {string[]} */
  const per = [];
  pads.forEach((pad, i) => {
    /** @type {number[]} */
    const p = soft.map((v, j) => {
      const at = Math.round((i * soft.length + j) * gapSteps * stepS * 48000);
      return peakOf(ch, at, at + Math.round(0.25 * 48000));
    });
    if (p.some((x) => x < 0.003)) quiet += pad + ' ';
    if (!(p[1] > p[0] && p[2] > p[1])) flat += pad + ' ';
    per.push(pad + ' ' + p.map(db).join('/'));
  });
  const top = peakOf(ch);
  record(G, 'The Acoustic Kit through Export WAV: every pad heard at velocity 0.3, 0.6 and 0.9, louder each time, nothing clipped',
    quiet === '' && flat === '' && top < 0.99, (quiet ? 'quiet: ' + quiet + '; ' : '') + (flat ? 'not louder: ' + flat + '; ' : '') + 'peak ' + db(top) + ' dBFS (' + audio.duration.toFixed(1) + ' s, ' + Math.round(blob.size / 1024) + ' KB WAV). ' + per.join(', ') + ' dBFS');
}
