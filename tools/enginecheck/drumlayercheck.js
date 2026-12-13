// The checks of item 145, step E: the layered drum voice (engine/dsp/drumLayers.js) and the way the
// audition page adds candidate drum types (dataLoader.js loadData({ drumCandidates })). Silent: the
// sounds are made into arrays straight from a DrumTrack, and once through the real sound thread
// offline (no speakers). The test recipes are tools/voicecount/layeredRecipes.json (not game sounds).
//
//   - E0: the candidates become drum types after the game's own, in a "Candidates" family, with a
//     layered model; a candidate with a taken id is refused; the game's own types are unchanged;
//   - recipe checks: the test recipes have no problems; a broken recipe lists its problems and plays
//     as well as it can (or is silent), never NaN;
//   - every test recipe at velocity 0.25, 0.5, 0.75 and 1: finite, heard, under full scale, no
//     steady offset, falls silent and frees its voice before its maxMs;
//   - velocity: louder at every step, 12 to 20 dB from 0.25 to 1; brighter where the recipe says so;
//   - variation: two hits in a row differ but stay within 1 dB; two renders are bit for bit the same;
//   - the pad knobs (Tone through the recipe's knob list, Decay, Tune, Drive, chokes) work;
//   - an old kit plays bit for bit the same with candidates loaded as without;
//   - the real sound thread plays a candidate on a pad (offline render);
//   - cost: one ringing hit of each recipe against an old cymbal hit (unit 1), timed here.
import { loadData } from '../../dataLoader.js';
import { checkDrumRecipe } from '../../engine/dsp/drumLayers.js';
import { DrumTrack } from '../../engine/dsp/drums.js';
import { createSong, createTrack } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { Engine } from '../../engine/engine.js';
import { renderDrums, drumNotes, PRINT_RATE } from './soundprint.js';

/** @typedef {import('../../song/song.js').Defs} Defs */

const G = 'Layered drums (item 145)';
const VELS = [0.25, 0.5, 0.75, 1];

/**
 * @param {Float32Array} x
 * @returns {{peak: number, finite: boolean, last: number, mean: number, rms: number}}
 */
function scan(x) {
  let peak = 0, finite = true, last = -1, sum = 0, sq = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (!Number.isFinite(v)) { finite = false; continue; }
    const a = Math.abs(v);
    if (a > peak) peak = a;
    if (a > 1e-6) last = i;
    sum += v;
    sq += v * v;
  }
  const len = Math.max(1, last + 1);
  return { peak, finite, last, mean: sum / len, rms: Math.sqrt(sq / len) };
}

/**
 * Brightness: the share of the energy in the sample-to-sample change (high parts weigh more).
 * @param {Float32Array} x
 * @returns {number}
 */
function brightness(x) {
  let d = 0, e = 0;
  for (let i = 1; i < x.length; i++) { const a = x[i] - x[i - 1]; d += a * a; e += x[i] * x[i]; }
  return e > 0 ? d / e : 0;
}

/**
 * The loudness of the first 300 ms in dB (RMS), where a drum's weight is.
 * @param {Float32Array} x
 * @returns {number}
 */
function frontDb(x) {
  const n = Math.min(x.length, Math.round(0.3 * PRINT_RATE));
  let sq = 0;
  for (let i = 0; i < n; i++) sq += x[i] * x[i];
  return 10 * Math.log10(sq / n + 1e-20);
}

/**
 * Zero crossings per second (a rough pitch for a tone).
 * @param {Float32Array} x
 * @param {number} from  seconds
 * @param {number} to
 * @returns {number}
 */
function crossings(x, from, to) {
  let c = 0;
  const a = Math.round(from * PRINT_RATE), b = Math.min(x.length, Math.round(to * PRINT_RATE));
  for (let i = a + 1; i < b; i++) if ((x[i - 1] < 0) !== (x[i] < 0)) c++;
  return c / (to - from);
}

/**
 * @param {Float32Array} a
 * @param {Float32Array} b
 * @returns {boolean}
 */
function same(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * @param {(group: string, name: string, pass: boolean, detail: string) => void} record
 * @param {any} data   the game's own data (loadData())
 * @returns {Promise<Object<string, number>>} the cost of each test recipe (unit: one old cymbal hit)
 */
export async function checkDrumLayers(record, data) {
  const fixture = await (await fetch(new URL('../voicecount/layeredRecipes.json', import.meta.url))).json();
  /** @type {{id: string, name: string, icon: string, recipe: any}[]} */
  const cands = fixture.candidates;
  const cd = await loadData({ drumCandidates: cands });
  const defs = /** @type {Defs} */ (cd.defs);
  const bench = { defs, numbers: cd.tuning.engine };
  const types = defs.drums.types;
  const gameTypes = data.defs.drums.types;

  // ---- E0: the candidates as drum types
  const ids = cands.map((c) => c.id);
  const at = ids.map((id) => types.findIndex((t) => t.id === id));
  const fam = defs.drums.families.find((f) => f.name === 'Candidates');
  record(G, 'E0: candidates become drum types after the game\'s own, in a "Candidates" family, with the layered model', at.every((i, k) => i === gameTypes.length + k)
    && !!fam && fam.items.length === ids.length && ids.every((id) => cd.tuning.engine.drums.pads[id].model === 'layered')
    && gameTypes.every((t, i) => types[i].id === t.id),
  'game types ' + gameTypes.length + ', candidates at ' + at.join(', ') + ', family ' + (fam ? fam.items.length : 'missing'));
  const typeDef = defs.drums.byId['kick.type'];
  record(G, 'E0: the Drum choice of a pad lists the candidates', !!typeDef && Array.isArray(typeDef.choices) && typeDef.choices.length === types.length,
    typeDef ? typeDef.choices.length + ' choices' : 'no kick.type');
  let refused = '';
  try { await loadData({ drumCandidates: [{ id: 'snap', recipe: { layers: [] } }] }); } catch (err) { refused = String(err); }
  record(G, 'E0: a candidate whose id is already a drum type is refused', refused.indexOf('snap') >= 0, refused);
  const plain = await loadData();
  record(G, 'E0: loading without candidates gives the game\'s types only', plain.defs.drums.types.length === gameTypes.length && !plain.defs.drums.families.some((f) => f.name === 'Candidates'), plain.defs.drums.types.length + ' types');

  // ---- recipe checks
  const problems = cands.map((c) => c.id + ': ' + checkDrumRecipe(c.recipe, cd.tuning.engine.drums.layered).join('; ')).filter((t) => !t.endsWith(': '));
  record(G, 'The test recipes have no problems', problems.length === 0, problems.join(' | ') || cands.length + ' recipes');
  const bad = { gainDb: 99, sat: 'grind', lowpasHz: 3, layers: [{ kind: 'metal', source: 0, decayMs: -5 }, { kind: 'tone', hz: 'x' }, { kind: 'metal', source: 1 }], knobs: [{ knob: 'tone', layer: 4, key: 'hz', at0: 1, at1: 2 }] };
  const badList = checkDrumRecipe(bad);
  record(G, 'A broken recipe lists its problems in plain words', badList.length >= 7, badList.length + ': ' + badList.join('; '));

  /**
   * A hit of a candidate on the kick pad.
   * @param {string} id
   * @param {number} vel
   * @param {Object<string, number>} [knobs]
   * @param {number} [seconds]
   * @returns {Float32Array}
   */
  const hit = (id, vel, knobs, seconds) => {
    /** @type {Object<string, number>} */
    const params = { 'kick.type': types.findIndex((t) => t.id === id) };
    if (knobs) for (const k of Object.keys(knobs)) params['kick.' + k] = knobs[k];
    return renderDrums(bench, { params }, [[36, vel, 0]], seconds || 6).L;
  };

  // A broken recipe on a pad: finite (or silent), never stuck.
  {
    const raw = await loadData({ drumCandidates: [{ id: 'bad-one', recipe: bad }, { id: 'empty-one', recipe: {} }] });
    const b2 = { defs: raw.defs, numbers: raw.tuning.engine };
    const outs = ['bad-one', 'empty-one'].map((id) => {
      const r = renderDrums(b2, { params: { 'kick.type': raw.defs.drums.types.findIndex((t) => t.id === id) } }, [[36, 1, 0]], 3);
      return { s: scan(r.L), active: r.track.activeCount() };
    });
    record(G, 'A broken or empty recipe plays finite (or silent) and frees its voice', outs.every((o) => o.s.finite && o.active === 0 && o.s.peak < 20),
      outs.map((o) => 'peak ' + o.s.peak.toFixed(3) + ', ringing ' + o.active).join('; '));
  }

  // ---- every recipe at four velocities
  /** @type {string[]} */
  const rows = [];
  let allOk = true;
  let velOk = true;
  /** @type {string[]} */
  const velRows = [];
  for (const c of cands) {
    const maxMs = typeof c.recipe.maxMs === 'number' ? c.recipe.maxMs : 4000;
    const secs = maxMs / 1000 + 1;
    const outs = VELS.map((v) => {
      /** @type {Object<string, number>} */
      const params = { 'kick.type': types.findIndex((t) => t.id === c.id) };
      const r = renderDrums(bench, { params }, [[36, v, 0]], secs);
      return { s: scan(r.L), L: r.L, ringing: r.track.activeCount() };
    });
    const ok = outs.every((o) => o.s.finite && o.s.peak > 0.01 && o.s.peak < 1 && Math.abs(o.s.mean) < 0.001 && o.ringing === 0 && o.s.last < (maxMs / 1000) * PRINT_RATE + 1);
    if (!ok) allOk = false;
    rows.push(c.id + ' peak ' + outs.map((o) => o.s.peak.toFixed(2)).join('/') + ' dc ' + Math.max(...outs.map((o) => Math.abs(o.s.mean))).toExponential(1)
      + ' ends ' + (outs[3].s.last / PRINT_RATE).toFixed(2) + ' s' + (outs.some((o) => o.ringing) ? ' STILL RINGING' : ''));
    const dbs = outs.map((o) => frontDb(o.L));
    const span = dbs[3] - dbs[0];
    const rising = dbs.every((d, i) => i === 0 || d > dbs[i - 1]);
    if (!rising || span < 12 || span > 20) velOk = false;
    velRows.push(c.id + ' ' + dbs.map((d) => d.toFixed(1)).join('/') + ' (' + span.toFixed(1) + ' dB)');
  }
  record(G, 'Every test recipe at velocity 0.25 to 1: finite, heard, under full scale, no offset (DC under 0.001), silent and its voice free before maxMs', allOk, rows.join('; '));
  record(G, 'Velocity: every step louder, 12 to 20 dB from 0.25 to 1 (front 300 ms)', velOk, velRows.join('; '));
  {
    const bright = ['t-snare', 't-hat', 't-clap'].map((id) => { const a = brightness(hit(id, 0.25)); const b = brightness(hit(id, 1)); return { id, a, b }; });
    record(G, 'Velocity: snare, hat and clap are brighter when hit harder', bright.every((x) => x.b > x.a * 1.05), bright.map((x) => x.id + ' ' + x.a.toFixed(3) + ' -> ' + x.b.toFixed(3)).join('; '));
  }

  // ---- variation and sameness
  {
    const type = types.findIndex((t) => t.id === 't-snare');
    const two = renderDrums(bench, { params: { 'kick.type': type } }, [[36, 0.8, 0], [36, 0.8, 1]], 2).L;
    const a = two.subarray(0, PRINT_RATE), b = two.subarray(PRINT_RATE, 2 * PRINT_RATE);
    const d = frontDb(b) - frontDb(a);
    record(G, 'Variation: two snare hits in a row are not the same, and within 1 dB of each other', !same(a, b) && Math.abs(d) < 1, (same(a, b) ? 'identical' : 'differ') + ', ' + d.toFixed(2) + ' dB');
    const again = renderDrums(bench, { params: { 'kick.type': type } }, [[36, 0.8, 0], [36, 0.8, 1]], 2).L;
    record(G, 'The same hits render bit for bit the same every time', same(two, again), same(two, again) ? 'same' : 'differ');
  }

  // ---- the pad knobs
  {
    const toneLo = crossings(hit('t-kick', 1, { tone: 0 }), 0, 0.03), toneHi = crossings(hit('t-kick', 1, { tone: 1 }), 0, 0.03);
    const shortK = scan(hit('t-kick', 1, { decay: 0.5 })).last, longK = scan(hit('t-kick', 1, { decay: 2 })).last;
    const z0 = crossings(hit('t-bell', 1), 0.3, 0.5), z12 = crossings(hit('t-bell', 1, { tune: 12 }), 0.3, 0.5);
    const crest = (/** @type {Float32Array} */ x) => { const t = scan(x); return t.peak / Math.max(1e-9, t.rms); };
    const clean = crest(hit('t-kick', 1)), driven = crest(hit('t-kick', 1, { drive: 1 }));
    const edge = (/** @type {Float32Array} */ x) => { let d = 0; for (let i = 1; i < 480; i++) d += (x[i] - x[i - 1]) ** 2; return Math.sqrt(d / 480); };
    const snapLo = edge(hit('t-kick', 1, { snap: 0 })), snapHi = edge(hit('t-kick', 1, { snap: 1 }));
    record(G, 'Pad knobs: Tone (through the recipe\'s knob list), Snap, Decay, Tune and Drive change the layered hit as they should',
      toneHi > toneLo * 1.1 && longK > shortK * 2 && z12 > z0 * 1.8 && z12 < z0 * 2.2 && driven < clean * 0.9 && snapHi > snapLo * 1.5,
      'tone (kick drop) crossings in 30 ms ' + toneLo.toFixed(0) + ' -> ' + toneHi.toFixed(0) + '/s; decay 0.5x ends ' + (shortK / PRINT_RATE).toFixed(2) + ' s, 2x ' + (longK / PRINT_RATE).toFixed(2)
      + ' s; tune +12 crossings ' + z0.toFixed(0) + ' -> ' + z12.toFixed(0) + '/s; drive crest ' + clean.toFixed(2) + ' -> ' + driven.toFixed(2)
      + '; snap first 10 ms edge ' + snapLo.toFixed(3) + ' -> ' + snapHi.toFixed(3));
    // Choke: the closed hat pad cuts the open hat pad (group 1), both on candidates.
    const hc = types.findIndex((t) => t.id === 't-hat'), ho = types.findIndex((t) => t.id === 't-hat-open');
    const kit = { params: { 'hatClosed.type': hc, 'hatOpen.type': ho } };
    const pads = defs.drums.pads;
    const pc = 36 + pads.findIndex((p) => p.id === 'hatClosed'), po = 36 + pads.findIndex((p) => p.id === 'hatOpen');
    const ring = renderDrums(bench, kit, [[po, 1, 0]], 1).L;
    const cut = renderDrums(bench, kit, [[po, 1, 0], [pc, 0.01, 0.1]], 1).L;
    const w = (/** @type {Float32Array} */ x) => scan(x.subarray(Math.round(0.2 * PRINT_RATE), Math.round(0.3 * PRINT_RATE))).rms;
    record(G, 'Choke groups: a closed hat (layered) cuts a ringing open hat (layered)', w(cut) < w(ring) * 0.05, 'open hat 100 ms later ' + w(ring).toExponential(2) + ', cut ' + w(cut).toExponential(2));
  }

  // ---- old kits untouched by candidates being loaded
  {
    const oldBench = { defs: data.defs, numbers: data.tuning.engine };
    const notes = drumNotes(data.defs);
    const kits = (data.defs.presets.drums || []).filter((k) => !k.padSounds).slice(0, 6);
    const diffs = kits.filter((k) => !same(renderDrums(oldBench, { params: k.params }, notes, 5).L, renderDrums(bench, { params: k.params }, notes, 5).L)).map((k) => k.id);
    record(G, 'Old kits play bit for bit the same with candidates loaded as without', diffs.length === 0, kits.length + ' kits' + (diffs.length ? ', differ: ' + diffs.join(', ') : ''));
  }

  // ---- through the real sound thread
  {
    const engine = new Engine({ muted: true, volume: 0, data: cd.engine });
    const song = createSong(defs);
    const track = createTrack(defs, 'drums', 'd', 'd', 0);
    applyEdit(song, { op: 'trackAdd', track }, defs);
    applyEdit(song, { op: 'paramSet', trackId: 'd', param: 'snare.type', value: types.findIndex((t) => t.id === 't-snare') }, defs);
    applyEdit(song, { op: 'paramSet', trackId: 'd', param: 'kick.type', value: types.findIndex((t) => t.id === 't-kick') }, defs);
    const events = [{ time: 0.1, type: 'noteOn', trackId: 'd', pitch: 36, vel: 1 }, { time: 0.6, type: 'noteOn', trackId: 'd', pitch: 37, vel: 1 }];
    const buf = await engine.renderOffline(defs, song, events, 1.5, 48000);
    const L = buf.getChannelData(0);
    const k = scan(L.subarray(Math.round(0.1 * 48000), Math.round(0.5 * 48000)));
    const s = scan(L.subarray(Math.round(0.6 * 48000), Math.round(1.0 * 48000)));
    const before = scan(L.subarray(0, Math.round(0.09 * 48000)));
    record(G, 'The real sound thread plays candidates on pads (offline render)', k.finite && s.finite && k.peak > 0.01 && s.peak > 0.01 && before.peak < 1e-6,
      'kick peak ' + k.peak.toFixed(3) + ', snare peak ' + s.peak.toFixed(3) + ', before ' + before.peak.toExponential(1));
  }

  // ---- cost: one ringing hit against an old cymbal hit, timed here (rough; the voice count page measures properly)
  /** @type {Object<string, number>} */
  const costs = {};
  {
    const seconds = 2;
    const reps = 12;
    /**
     * @param {number} type
     * @param {any} b
     * @returns {number} ms per hit-second of sound
     */
    const time = (type, b) => {
      const song = createSong(b.defs);
      applyEdit(song, { op: 'trackAdd', track: createTrack(b.defs, 'drums', 'kit', 'C', 0) }, b.defs);
      applyEdit(song, { op: 'patchLoad', trackId: 'kit', params: { 'kick.type': type, 'kit.decay': 4, 'kick.decay': 4 } }, b.defs);
      const tr = new DrumTrack('kit', PRINT_RATE, b.numbers, b.defs.drums, 128);
      tr.load(song.tracks.kit);
      for (let i = 0; i < reps; i++) tr.noteOn(36, 0.9);
      const L = new Float32Array(128), R = new Float32Array(128);
      const blocks = Math.round((seconds * PRINT_RATE) / 128);
      const t0 = performance.now();
      for (let i = 0; i < blocks; i++) tr.render(L, R, 128, 0);
      return (performance.now() - t0) / reps;
    };
    const cym = types.findIndex((t) => t.id === 'cymbal');
    let unit = 0;
    for (let i = 0; i < 3; i++) unit += time(cym, bench);
    unit /= 3;
    for (const c of cands) {
      let t = 0;
      for (let i = 0; i < 3; i++) t += time(types.findIndex((x) => x.id === c.id), bench);
      costs[c.id] = t / 3 / unit;
    }
    // Round 2: long metal (crashes, rides, open hats) may cost up to 8; everything else 4.
    const over = Object.keys(costs).filter((id) => costs[id] > (/crash|ride|open/.test(id) ? 8 : 4));
    record(G, 'Cost: no test recipe rings dearer than 4 old cymbal hits (crashes, rides and open hats: 8) (rough, timed on the page)', over.length === 0,
      Object.keys(costs).map((id) => id + ' ' + costs[id].toFixed(2)).join(', ') + ' (unit: one old cymbal hit, ' + (unit / seconds).toFixed(3) + ' ms per second of sound)');
  }
  checkMetalTraits(record, cands, hit, bench, types);
  return costs;
}

/**
 * The power spectrum of a window of a sound (Hann, FFT size 4096), as energy per bin.
 * @param {Float32Array} x
 * @param {number} from   seconds (the window's start)
 * @returns {Float64Array} bins 0..2048
 */
function spectrum(x, from) {
  const N = 4096;
  const re = new Float64Array(N), im = new Float64Array(N);
  const a = Math.round(from * PRINT_RATE);
  for (let i = 0; i < N; i++) re[i] = (a + i < x.length ? x[a + i] : 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < N; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi, vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
      }
    }
  }
  const out = new Float64Array(N / 2 + 1);
  for (let i = 0; i <= N / 2; i++) out[i] = re[i] * re[i] + im[i] * im[i];
  return out;
}

/**
 * The spectra of several windows added up.
 * @param {Float32Array} x
 * @param {number} from
 * @param {number} to
 * @returns {Float64Array}
 */
function spectrumOver(x, from, to) {
  let sum = null;
  for (let t = from; t <= to - 4096 / PRINT_RATE + 1e-9; t += 2048 / PRINT_RATE) {
    const s = spectrum(x, t);
    if (!sum) sum = s; else for (let i = 0; i < s.length; i++) sum[i] += s[i];
  }
  return sum || spectrum(x, from);
}

/**
 * The share of the energy at or above `hz` (0..1).
 * @param {Float64Array} sp
 * @param {number} hz
 * @returns {number}
 */
function shareAbove(sp, hz) {
  const k = Math.round((hz * 4096) / PRINT_RATE);
  let hi = 0, all = 0;
  for (let i = 1; i < sp.length; i++) { all += sp[i]; if (i >= k) hi += sp[i]; }
  return all > 0 ? hi / all : 0;
}

/**
 * How tonal a spectrum is between 2 and 12 kHz: in each sixth of an octave, the share of the band's
 * energy in its loudest three bins (one partial, as the window spreads it), averaged. White noise
 * gives about 0.2; a few lone tones close to 1.
 * @param {Float64Array} sp
 * @returns {number}
 */
function tonality(sp) {
  let sum = 0, bands = 0;
  for (let f = 2000; f < 12000; f *= Math.pow(2, 1 / 6)) {
    const a = Math.round((f * 4096) / PRINT_RATE), b = Math.round((f * Math.pow(2, 1 / 6) * 4096) / PRINT_RATE);
    let all = 0, best = 0;
    for (let i = a; i < b; i++) {
      all += sp[i];
      const three = sp[i] + (i > 0 ? sp[i - 1] : 0) + sp[i + 1];
      if (three > best) best = three;
    }
    if (all > 0) { sum += Math.min(1, best / all); bands++; }
  }
  return bands ? sum / bands : 1;
}

/**
 * Round 2: the crash and open hat traits of archive/notes/item145-metal-research.md, measured on
 * the test recipes, with the old cymbal and open hat beside them for comparison. And mono.
 * @param {(group: string, name: string, pass: boolean, detail: string) => void} record
 * @param {{id: string, recipe: any}[]} cands
 * @param {(id: string, vel: number, knobs?: Object<string, number>, seconds?: number) => Float32Array} hit
 * @param {any} bench
 * @param {any[]} types
 * @returns {void}
 */
function checkMetalTraits(record, cands, hit, bench, types) {
  const crashes = cands.filter((c) => c.id.startsWith('t-crash')).map((c) => c.id);
  const opens = cands.filter((c) => c.id.startsWith('t-hat-open')).map((c) => c.id);
  /** @param {string} id @param {number} secs @returns {Float32Array} */
  const old = (id, secs) => renderDrums(bench, { params: { 'kick.type': types.findIndex((t) => t.id === id) } }, [[36, 1, 0]], secs).L;
  /** @type {string[]} */
  const rows = [];
  let ok = true;
  for (const id of crashes.concat(['(old crash)'])) {
    const x = id === '(old crash)' ? old('crash', 3) : hit(id, 1, undefined, 3);
    const ton = tonality(spectrumOver(x, 0.05, 0.4));
    const front = shareAbove(spectrum(x, 0), 6000), bloom = shareAbove(spectrumOver(x, 0.06, 0.25), 6000);
    const early = shareAbove(spectrumOver(x, 0.1, 0.3), 5000), late = shareAbove(spectrumOver(x, 1.0, 1.3), 5000);
    const pass = ton < 0.45 && late >= early * 0.8;
    if (id !== '(old crash)' && !pass) ok = false;
    rows.push(id + ': tonal ' + ton.toFixed(2) + ', >6k first 85 ms ' + (front * 100).toFixed(0) + '% / 60-250 ms ' + (bloom * 100).toFixed(0) + '%, >5k at 0.1 s ' + (early * 100).toFixed(0) + '% / 1 s ' + (late * 100).toFixed(0) + '%');
  }
  record(G, 'Crash traits (round 2): dense, no lone tones (tonal under 0.45; white noise about 0.2), highs still there at 1 s (share above 5 kHz at 1 s at least 0.8 of that at 0.1 s)', ok, rows.join('; '));
  /** @type {string[]} */
  const hrows = [];
  let hok = true;
  for (const id of opens.concat(['(old open hat)'])) {
    const x = id === '(old open hat)' ? old('hatOpen', 2) : hit(id, 1, undefined, 2);
    const tail = shareAbove(spectrumOver(x, 0.15, 0.35), 6000);
    const sp = spectrumOver(x, 0, 0.4);
    const low = 1 - shareAbove(sp, 300);
    const ton = tonality(spectrumOver(x, 0.03, 0.3));
    const s = scan(x);
    let end = 0;
    for (let i = x.length - 1; i >= 0; i--) if (Math.abs(x[i]) > s.peak * 0.01) { end = i; break; }
    const len = end / PRINT_RATE;
    const pass = tail > 0.7 && low < 0.01 && ton < 0.45 && len > 0.25 && len < 1;
    if (id !== '(old open hat)' && !pass) hok = false;
    hrows.push(id + ': tail >6k ' + (tail * 100).toFixed(0) + '%, under 300 Hz ' + (low * 100).toFixed(2) + '%, tonal ' + ton.toFixed(2) + ', -40 dB at ' + len.toFixed(2) + ' s');
  }
  record(G, 'Open hat traits (round 2): tail mostly above 6 kHz (over 70 %), nothing under 300 Hz (under 1 %), no lone tones, 0.25 to 1 s long', hok, hrows.join('; '));
  // Mono: no layer spreads left and right; at centre pan both sides are the same.
  const stereo = cands.filter((c) => {
    const r = renderDrums(bench, { params: { 'kick.type': types.findIndex((t) => t.id === c.id) } }, [[36, 1, 0]], 1);
    return !same(r.L, r.R);
  }).map((c) => c.id);
  record(G, 'Mono: every test recipe has the same left and right at centre pan', stereo.length === 0, stereo.length ? 'differ: ' + stereo.join(', ') : cands.length + ' recipes');
}
