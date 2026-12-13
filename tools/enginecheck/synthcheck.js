// Checks for the synth and drum round: every new control is measured doing what it says, the two
// pictures (the wave after warp, the filter response) are compared with the real oscillator and
// the real filter, and what each addition costs is timed. Everything is made straight from a
// SynthTrack or DrumTrack into arrays (tools/enginecheck/soundprint.js): silent and quick.
// Numbers do not prove how any of it sounds.
import { makeBench, renderSynth, renderDrums, PRINT_RATE } from './soundprint.js';
import { SynthTrack } from '../../engine/dsp/synthTrack.js';
import { toKnob, fromKnob } from '../../engine/dsp/paramMap.js';
import { FilterState, runFilter } from '../../engine/dsp/filter.js';
import { warpNumber, warp2Number, warpPhase, warpLevel, warp2Level, readCopies } from '../../engine/dsp/oscillator.js';
import { fft } from '../../engine/tables/builder.js';
import { createSong, createTrack } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { warpedValue } from '../../view/synth/warpMath.js';
import { filterGain } from '../../view/synth/filterMath.js';
import { routeTravel, bipolarSources } from '../../view/synth/modMath.js';

/** @typedef {import('../../song/song.js').Defs} Defs */

const SR = PRINT_RATE;
const G = 'Synth round';
const GD = 'Drum round';

/**
 * How strong one frequency is in a stretch of sound (a single-bin Fourier sum).
 * @param {Float32Array} x
 * @param {number} hz
 * @param {number} from  seconds
 * @param {number} to
 * @returns {number} amplitude
 */
function tone(x, hz, from, to) {
  const a = Math.round(from * SR), b = Math.min(x.length, Math.round(to * SR));
  let re = 0, im = 0;
  const w = (2 * Math.PI * hz) / SR;
  for (let i = a; i < b; i++) {
    const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - a)) / (b - a));
    re += x[i] * win * Math.cos(w * i);
    im += x[i] * win * Math.sin(w * i);
  }
  return (4 * Math.hypot(re, im)) / (b - a);
}

/**
 * @param {Float32Array} x
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
function rms(x, from, to) {
  const a = Math.round(from * SR), b = Math.min(x.length, Math.round(to * SR));
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, b - a));
}

/**
 * @param {Float32Array} x
 * @param {Float32Array} y
 * @returns {number} the rms of the difference over the rms of x
 */
function differs(x, y) {
  let d = 0, s = 0;
  for (let i = 0; i < x.length; i++) { d += (x[i] - y[i]) * (x[i] - y[i]); s += x[i] * x[i]; }
  return Math.sqrt(d / Math.max(1e-30, s));
}

/**
 * @param {Float32Array} x
 * @returns {{finite: boolean, peak: number}}
 */
function sane(x) {
  let peak = 0, finite = true;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (!(a < 1e6)) finite = false; if (a > peak) peak = a; }
  return { finite, peak };
}

/**
 * @param {Float32Array} x
 * @param {number} from
 * @param {number} to
 * @returns {number} upward zero crossings
 */
function crossings(x, from, to) {
  let n = 0;
  for (let i = Math.round(from * SR) + 1; i < Math.round(to * SR); i++) if (x[i - 1] <= 0 && x[i] > 0) n++;
  return n;
}

/**
 * A synth track from a patch, ready to be played block by block (to read its voices).
 * @param {ReturnType<typeof makeBench>} bench
 * @param {{params?: Object, mods?: any[], lfos?: any[]}} patch
 * @returns {SynthTrack}
 */
function liveTrack(bench, patch) {
  const defs = bench.defs;
  const song = createSong(defs);
  applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'synth', 't1', 'Check', 0), index: 0 }, defs);
  if (applyEdit(song, { op: 'patchLoad', trackId: 't1', params: patch.params || {}, mods: patch.mods || [], lfos: patch.lfos }, defs) === null) throw new Error('patchLoad refused');
  const track = new SynthTrack('t1', bench.shared, bench.map, bench.S);
  track.load(song.tracks.t1, true);
  return track;
}

const scratchL = new Float32Array(64);
const scratchR = new Float32Array(64);

/**
 * Runs a track for some blocks and calls `each` after every block.
 * @param {SynthTrack} track
 * @param {number} blocks
 * @param {(i: number) => void} [each]
 * @returns {void}
 */
function run(track, blocks, each) {
  for (let i = 0; i < blocks; i++) {
    scratchL.fill(0); scratchR.fill(0);
    track.render(scratchL, scratchR, 32, 0);
    if (each) each(i);
  }
}

/** A plain sine through no filter: easy to measure. */
const SINE = { 'osc1.table': 0, 'osc1.pos': 0, 'osc1.random': 0, 'filter1.on': 0, 'env1.attack': 1, 'env1.sustain': 1, 'voice.velocity': 0 };
/** A plain saw through no filter. */
const SAW = { 'osc1.table': 0, 'osc1.pos': 0.6667, 'osc1.random': 0, 'filter1.on': 0, 'env1.attack': 1, 'env1.sustain': 1, 'voice.velocity': 0 };

/**
 * @param {(group: string, name: string, pass: boolean, detail: string) => void} record
 * @param {{defs: Defs, raw: any, tuning: any}} data
 * @returns {{costs: Object<string, number>}}
 */
export function checkSynthRound(record, data) {
  const bench = makeBench(data);
  const defs = data.defs;
  const E = data.tuning.engine;
  const srcAt = (/** @type {string} */ id) => defs.synth.sources.findIndex((s) => s.id === id);
  const slot = (/** @type {string} */ id) => bench.map.index[id];
  const hold = (/** @type {Object} */ params, /** @type {any[]} */ mods, /** @type {number} */ pitch, /** @type {number} */ secs) =>
    renderSynth(bench, { params, mods: mods || [] }, [[pitch || 69, 0.8, 0]], secs || 0.6);

  // ---- B. routes: curve, second source, way ----
  {
    const cut = slot('filter1.cutoff');
    const base = { macro1: 0.5, macro2: 0.25 };
    const k0 = toKnob(bench.map, cut, defs.synth.byId['filter1.cutoff'].default);
    /** @type {[string, Object, number][]} */
    const cases = [
      ['plain', {}, 0.5],
      ['curve +1 (stays low, shoots up late)', { curve: 1 }, Math.pow(0.5, 8)],
      ['curve -1 (rises fast)', { curve: -1 }, Math.pow(0.5, 0.125)],
      ['two ways (a source that only goes up now swings both ways)', { way: 'two' }, 0],
      ['second source at a quarter', { via: 'macro2' }, 0.125],
    ];
    const lines = [];
    let ok = true;
    for (const [name, extra, s] of cases) {
      const m = Object.assign({ id: 'm', source: 'macro1', target: 'filter1.cutoff', amount: 0.4 }, extra);
      const track = liveTrack(bench, { params: base, mods: [m] });
      track.noteOn(60, 0.8);
      run(track, 4);
      const got = track.voices.find((v) => v.active).pv[cut];
      const want = fromKnob(bench.map, cut, k0 + 0.4 * s);
      // The screens' copy of the maths must say the same (the live dots on the knobs).
      const values = defs.synth.sources.map((x) => (x.id === 'macro1' ? 0.5 : x.id === 'macro2' ? 0.25 : 0));
      const view = routeTravel(/** @type {any} */ (m), values, defs.synth.sources, bipolarSources(defs.synth.sources, /** @type {any} */ ({ params: {} })));
      if (Math.abs(got - want) > want * 1e-6 || Math.abs(view - 0.4 * s) > 1e-9) ok = false;
      lines.push(name + ': ' + got.toFixed(1) + ' Hz (want ' + want.toFixed(1) + ')');
    }
    record(G, 'A route with a curve, a second source or a set way moves the knob as the formula says (and the screens agree)', ok, lines.join('; '));
    const lfoTrack = liveTrack(bench, { params: { 'lfo1.rate': 5 }, mods: [{ id: 'm', source: 'lfo1', target: 'osc1.pos', amount: 0.3, way: 'one' }] });
    lfoTrack.noteOn(60, 0.8);
    const pos = slot('osc1.pos');
    let lo = 9, hi = -9;
    run(lfoTrack, 1500, () => { const v = lfoTrack.voices.find((x) => x.active).pv[pos]; lo = Math.min(lo, v); hi = Math.max(hi, v); });
    const start = defs.synth.byId['osc1.pos'].default;
    record(G, 'One way: an LFO that swings both ways only moves the knob upwards', lo >= start - 1e-6 && hi > start + 0.25,
      'position from ' + lo.toFixed(3) + ' to ' + hi.toFixed(3) + ' (knob at ' + start.toFixed(3) + ')');
  }

  // ---- C. random sources ----
  {
    /** @param {Object} params @param {number} idx @param {number} blocks @returns {number[]} */
    const sample = (params, idx, blocks) => {
      const track = liveTrack(bench, { params });
      track.noteOn(60, 0.8);
      /** @type {number[]} */
      const out = [];
      run(track, blocks, () => out.push(track.voices.find((v) => v.active).src[idx]));
      return out;
    };
    const r1 = srcAt('rnd1');
    const steps = sample({ 'rnd1.kind': 0, 'rnd1.rate': 10 }, r1, 1500);
    let jumps = 0;
    for (let i = 1; i < steps.length; i++) if (steps[i] !== steps[i - 1]) jumps++;
    record(G, 'Random, Steps at 10 a second: about 10 jumps in a second, held in between', jumps >= 8 && jumps <= 12, jumps + ' jumps');
    const smooth = sample({ 'rnd1.kind': 1, 'rnd1.rate': 10 }, r1, 1500);
    let big = 0;
    for (let i = 1; i < smooth.length; i++) big = Math.max(big, Math.abs(smooth[i] - smooth[i - 1]));
    record(G, 'Random, Smooth: it moves all the time and never jumps', big < 0.2 && Math.max(...smooth) - Math.min(...smooth) > 0.4,
      'biggest move in 0.7 ms: ' + big.toFixed(3) + ', range ' + (Math.max(...smooth) - Math.min(...smooth)).toFixed(2));
    for (const [kind, name] of /** @type {[number, string][]} */ ([[2, 'Orbit'], [3, 'Drift']])) {
      const v = sample({ 'rnd1.kind': kind, 'rnd1.rate': 20 }, r1, 6000);
      const lo = Math.min(...v), hi = Math.max(...v);
      const half = v.length >> 1;
      let diff = 0;
      for (let i = 0; i < half; i++) diff += Math.abs(v[i] - v[i + half]);
      record(G, 'Random, ' + name + ': stays inside -1..1, keeps moving and does not repeat itself', lo >= -1 && hi <= 1 && hi - lo > 0.6 && diff / half > 0.05,
        'from ' + lo.toFixed(2) + ' to ' + hi.toFixed(2) + ', first and second half differ by ' + (diff / half).toFixed(2) + ' on average');
    }
    // 120 bpm, 1/16: 8 ticks a second.
    const sync = sample({ 'rnd1.kind': 0, 'rnd1.sync': 1, 'rnd1.beats': 7 }, r1, 1500);
    let sj = 0;
    for (let i = 1; i < sync.length; i++) if (sync[i] !== sync[i - 1]) sj++;
    record(G, 'Random with Tempo on, length 1/16 at 120 bpm: 8 new values a second', sj >= 7 && sj <= 9, sj + ' jumps');
    for (const each of [0, 1]) {
      const track = liveTrack(bench, { params: { 'rnd1.kind': 1, 'rnd1.rate': 6, 'rnd1.each': each } });
      track.noteOn(60, 0.8);
      run(track, 40);
      track.noteOn(64, 0.8);
      let worst = 0;
      run(track, 800, () => { const vs = track.voices.filter((v) => v.active); worst = Math.max(worst, Math.abs(vs[0].src[r1] - vs[1].src[r1])); });
      record(G, each ? 'Random for "All notes": two notes get the very same movement' : 'Random for "Each note": two notes get different movements',
        each ? worst === 0 : worst > 0.2, 'biggest difference between the two notes: ' + worst.toFixed(3));
    }
    const r2 = srcAt('rand2'), ra = srcAt('rand');
    const track = liveTrack(bench, { params: {} });
    /** @type {number[]} */
    const seen = [];
    let steady = true;
    for (let n = 0; n < 6; n++) {
      track.noteOn(50 + n, 0.8);
      const v = track.voices.filter((x) => x.active).sort((a, b) => b.order - a.order)[0];
      const first = v.src[r2];
      run(track, 20, () => { if (v.src[r2] !== first) steady = false; });
      seen.push(first);
      if (first === v.src[ra]) steady = false;
    }
    record(G, 'Note rand 2: one value per note, held for the note, new for the next, not the same as Note rand 1',
      steady && new Set(seen).size === 6 && seen.every((x) => x >= -1 && x <= 1), seen.map((x) => x.toFixed(2)).join(' '));
  }

  // ---- D. shared LFO ----
  for (const shared of [0, 1]) {
    const l1 = srcAt('lfo1');
    const track = liveTrack(bench, { params: { 'lfo1.rate': 3, 'lfo1.mode': 1, 'lfo1.shared': shared } });
    track.noteOn(60, 0.8);
    run(track, 150);
    track.noteOn(64, 0.8);
    let worst = 0, range = 0, lo = 9, hi = -9;
    run(track, 900, () => { const vs = track.voices.filter((v) => v.active); worst = Math.max(worst, Math.abs(vs[0].src[l1] - vs[1].src[l1])); lo = Math.min(lo, vs[0].src[l1]); hi = Math.max(hi, vs[0].src[l1]); range = hi - lo; });
    record(G, shared ? 'A shared LFO: two notes started apart hear the very same movement' : 'An LFO that is not shared: two notes started apart are out of step',
      (shared ? worst === 0 : worst > 0.5) && range > 1.5, 'biggest difference ' + worst.toFixed(3) + ', LFO range ' + range.toFixed(2));
  }

  // ---- E. ring and AM ----
  {
    const base = Object.assign({}, SINE, { 'osc2.table': 0, 'osc2.pos': 0, 'osc2.semi': 7, 'osc1.ringFrom': 1 });
    const f1 = 440, f2 = 440 * Math.pow(2, 7 / 12);
    const at = (/** @type {Float32Array} */ x, /** @type {number} */ hz) => tone(x, hz, 0.2, 0.6);
    const plain = hold(base, [], 69).L;
    const ring = hold(Object.assign({}, base, { 'osc1.ringMode': 1 }), [], 69).L;
    const am = hold(Object.assign({}, base, { 'osc1.ringMode': 2 }), [], 69).L;
    const half = hold(Object.assign({}, base, { 'osc1.ringMode': 1, 'osc1.ringAmt': 0.5 }), [], 69).L;
    const p = at(plain, f1);
    record(G, 'Ring: the plain tone goes, the sum and the difference of the two pitches come', at(ring, f1) < p * 0.02 && at(ring, f2 - f1) > p * 0.4 && at(ring, f2 + f1) > p * 0.4,
      'at the note ' + (at(ring, f1) / p).toFixed(3) + ', at the difference ' + (at(ring, f2 - f1) / p).toFixed(2) + ', at the sum ' + (at(ring, f2 + f1) / p).toFixed(2) + ' (of the plain tone)');
    record(G, 'AM: the plain tone stays (at half), with the sum and the difference beside it', Math.abs(at(am, f1) / p - 0.5) < 0.03 && at(am, f2 - f1) > p * 0.2 && at(am, f2 + f1) > p * 0.2,
      'at the note ' + (at(am, f1) / p).toFixed(3) + ', at the difference ' + (at(am, f2 - f1) / p).toFixed(2) + ', at the sum ' + (at(am, f2 + f1) / p).toFixed(2));
    record(G, 'Ring amount at half: half of the plain tone is left', Math.abs(at(half, f1) / p - 0.5) < 0.03, (at(half, f1) / p).toFixed(3));
    const offSrc = hold(Object.assign({}, base, { 'osc1.ringMode': 1, 'osc1.ringFrom': 3 }), [], 69).L;
    record(G, 'Ring from the sub works with the sub switched off', sane(offSrc).finite && differs(plain, offSrc) > 0.3, 'difference from plain ' + differs(plain, offSrc).toFixed(2));
  }

  // ---- F. warps ----
  {
    const plain = hold(SAW, [], 57).L;
    const names = defs.synth.byId['osc1.warp'].choices || [];
    const lines = [];
    let ok = true;
    for (let mode = 7; mode < names.length; mode++) {
      const x = hold(Object.assign({}, SAW, { 'osc1.warp': mode, 'osc1.warpAmt': 0.6 }), [], 57).L;
      const d = differs(plain, x), s = sane(x);
      if (!(s.finite && s.peak < 1 && d > 0.05)) ok = false;
      lines.push(names[mode] + ': changes the sound by ' + d.toFixed(2) + ', peak ' + s.peak.toFixed(2));
    }
    record(G, 'The new warps (Pinch, Steps, Sine fold, Drive) change the sound and stay bounded', ok && names.length >= 11, lines.join('; '));
    const names2 = defs.synth.byId['osc1.warp2'].choices || [];
    const lines2 = [];
    let ok2 = true;
    for (let mode2 = 1; mode2 < names2.length; mode2++) {
      for (const first of [0, 1, 6]) {
        const x = hold(Object.assign({}, SAW, { 'osc1.warp': first, 'osc1.warpAmt': first ? 0.4 : 0, 'osc1.warp2': mode2, 'osc1.warp2Amt': 0.6 }), [], 57).L;
        const ref = hold(Object.assign({}, SAW, { 'osc1.warp': first, 'osc1.warpAmt': first ? 0.4 : 0 }), [], 57).L;
        const d = differs(ref, x), s = sane(x);
        if (!(s.finite && s.peak < 1.2 && d > 0.03)) ok2 = false;
        if (first === 1) lines2.push(names2[mode2] + ' after Sync: ' + d.toFixed(2));
      }
    }
    record(G, 'Warp 2 reshapes the wave again, alone and stacked on Sync and on FM', ok2, lines2.join('; '));
    // A warp that is chosen but turned to nothing still runs the oscillator at the higher rate (so
    // turning it up never clicks): the same tone, a few samples later. Compare the overtones.
    const tiny = hold(Object.assign({}, SAW, { 'osc1.warp2': 3, 'osc1.warp2Amt': 0.00005 }), [], 57).L;
    let off = 0;
    for (let h = 1; h <= 8; h++) off = Math.max(off, Math.abs(tone(tiny, 220 * h, 0.2, 0.6) / tone(plain, 220 * h, 0.2, 0.6) - 1));
    record(G, 'Warp 2 at an amount of nothing leaves the tone alone (its first 8 overtones stay as loud)', off < 0.02, 'biggest change of an overtone ' + (off * 100).toFixed(2) + '%');
  }

  // ---- the wave picture against the oscillator ----
  {
    const size = 2048;
    const table = new Float32Array(size + 1);
    for (let i = 0; i <= size; i++) table[i] = 0.8 * Math.sin((2 * Math.PI * i) / size) + 0.2 * Math.sin((6 * Math.PI * i) / size);
    const wave = (/** @type {number} */ p) => 0.8 * Math.sin(2 * Math.PI * p) + 0.2 * Math.sin(6 * Math.PI * p);
    let worst = 0, worstLoop = 0;
    for (let mode = 1; mode <= 10; mode++) {
      if (mode === 6) continue;
      for (const amt of [0.2, 0.7]) {
        for (const mode2 of [0, 1, 2, 3, 4]) {
          const spec = { mode, amt, mode2, amt2: 0.5 };
          const w = warpNumber(mode, amt, E), w2 = warp2Number(mode2, 0.5, E);
          for (let i = 0; i < 97; i++) {
            const p = (i + 0.37) / 97;
            let q = warpPhase(mode, w, p);
            let s = wave(q > 0.9999999 ? 0.9999999 : q);
            if (mode === 4) s += (wave(p < 0.5 ? 2 * p : 2 - 2 * p) - s) * w; else s = warpLevel(mode, w, s);
            if (mode2) s = warp2Level(mode2, w2, s);
            worst = Math.max(worst, Math.abs(s - warpedValue(wave, p, spec, E)));
          }
        }
        // And one cycle from the oscillator's own loop (not Sync and Steps: their jumps are smoothed there).
        if (mode === 1 || mode === 8) continue;
        const n = 512;
        const outL = new Float32Array(n), outR = new Float32Array(n);
        const phase = new Float64Array([0]), step = new Float64Array([1 / n]), gain = new Float32Array([1]);
        readCopies(mode, warpNumber(mode, amt, E), table, 0, 0, 0, size, 1, 0, phase, step, step, gain, gain, 1, outL, outR, n, new Float32Array(n));
        for (let i = 4; i < n - 4; i++) worstLoop = Math.max(worstLoop, Math.abs(outL[i] - warpedValue(wave, i / n, { mode, amt, mode2: 0, amt2: 0 }, E)));
      }
    }
    record(G, 'The wave picture matches the oscillator: the screens\' copy of the warp formulas gives the same wave', worst < 1e-9 && worstLoop < 0.01,
      'formulas differ by at most ' + worst.toExponential(1) + '; against the oscillator\'s loop (a 2048 point table read with straight lines) ' + worstLoop.toExponential(1));
  }

  // ---- G. unison ----
  {
    const uni = (/** @type {Object} */ extra) => hold(Object.assign({}, SINE, { 'osc1.unison': 3, 'osc1.detune': 0, 'osc1.blend': 1, 'osc1.width': 0 }, extra), [], 69).L;
    const at = (/** @type {Float32Array} */ x, /** @type {number} */ hz) => tone(x, hz, 0.2, 0.6);
    const even = uni({});
    const oct = uni({ 'osc1.uniMode': 1 });
    const fifth = uni({ 'osc1.uniMode': 2 });
    const major = uni({ 'osc1.uniMode': 3, 'osc1.unison': 4 });
    const minor = uni({ 'osc1.uniMode': 4, 'osc1.unison': 4 });
    const st = (/** @type {number} */ n) => 440 * Math.pow(2, n / 12);
    record(G, 'Unison stack Octaves: copies an octave below, on and above the note (Even has none)',
      at(oct, 220) > 0.02 && at(oct, 440) > 0.02 && at(oct, 880) > 0.02 && at(even, 220) < 0.001 && at(even, 880) < 0.001,
      'octaves: ' + [220, 440, 880].map((f) => at(oct, f).toFixed(3)).join(' / ') + '; even: ' + [220, 440, 880].map((f) => at(even, f).toFixed(3)).join(' / '));
    record(G, 'Unison stacks Fifths, Major and Minor put copies on those notes',
      at(fifth, st(7)) > 0.02 && at(fifth, 880) > 0.02 && at(major, st(4)) > 0.02 && at(major, st(7)) > 0.02 && at(minor, st(3)) > 0.02 && at(minor, st(4)) < 0.002,
      'fifths at +7: ' + at(fifth, st(7)).toFixed(3) + '; major at +4, +7: ' + at(major, st(4)).toFixed(3) + ', ' + at(major, st(7)).toFixed(3) + '; minor at +3: ' + at(minor, st(3)).toFixed(3) + ', at +4: ' + at(minor, st(4)).toFixed(4));
    const up = uni({ 'osc1.uniMode': 1, 'osc1.uniBias': 1 });
    const down = uni({ 'osc1.uniMode': 1, 'osc1.uniBias': -1 });
    record(G, 'Bias leans the stack: fully right silences the lowest copy, fully left the highest', at(up, 220) < 0.001 && at(up, 880) > 0.03 && at(down, 880) < 0.001 && at(down, 220) > 0.03,
      'right: low ' + at(up, 220).toFixed(4) + ', high ' + at(up, 880).toFixed(3) + '; left: low ' + at(down, 220).toFixed(3) + ', high ' + at(down, 880).toFixed(4));
    const wide = hold(Object.assign({}, SINE, { 'osc1.unison': 2, 'osc1.detune': 1, 'osc1.blend': 1, 'osc1.width': 0, 'osc1.uniRange': 2 }), [], 69).L;
    const mid = hold(Object.assign({}, SINE, { 'osc1.unison': 2, 'osc1.detune': 1, 'osc1.blend': 1, 'osc1.width': 0, 'osc1.uniRange': 1 }), [], 69).L;
    record(G, 'Detune range: Extreme reaches an octave each way, Wide two semitones', at(wide, 220) > 0.03 && at(wide, 880) > 0.03 && at(mid, st(2)) > 0.03 && at(mid, st(-2)) > 0.03,
      'extreme at -12, +12: ' + at(wide, 220).toFixed(3) + ', ' + at(wide, 880).toFixed(3) + '; wide at -2, +2: ' + at(mid, st(-2)).toFixed(3) + ', ' + at(mid, st(2)).toFixed(3));
  }

  // ---- J. envelopes ----
  {
    const e2 = srcAt('env2');
    const peaks = (/** @type {number} */ loop) => {
      const track = liveTrack(bench, { params: { 'env2.attack': 50, 'env2.decay': 50, 'env2.sustain': 0, 'env2.loop': loop } });
      track.noteOn(60, 0.8);
      let n = 0, prev = 0, rising = true;
      run(track, 1500, () => { const v = track.voices.find((x) => x.active).src[e2]; if (rising && v < prev) { n++; rising = false; } else if (!rising && v > prev) rising = true; prev = v; });
      track.noteOff(60);
      let end = 1;
      run(track, 600, () => { const v = track.voices.find((x) => x.active); if (v) end = v.src[e2]; });
      return { n, end };
    };
    const once = peaks(0), loop = peaks(1);
    record(G, 'A looping envelope goes round while the key is held (10 times a second here) and still releases', once.n === 1 && loop.n >= 9 && loop.n <= 11 && loop.end < 0.05,
      'peaks in a second: ' + once.n + ' without Loop, ' + loop.n + ' with; after the key is let go it ends at ' + loop.end.toFixed(3));
    const notes = [[69, 0.8, 0, 0.2]];
    const a = renderSynth(bench, { params: Object.assign({}, SINE, { 'env1.release': 20, 'env2.attack': 1, 'env2.sustain': 1, 'env2.release': 2000 }) }, notes, 1).L;
    const b = renderSynth(bench, { params: Object.assign({}, SINE, { 'env1.release': 20, 'env2.attack': 1, 'env2.sustain': 1, 'env2.release': 2000, 'voice.ampEnv': 1 }) }, notes, 1).L;
    record(G, 'Volume envelope choice: with Env 2 picked, the note lasts as long as envelope 2 says', rms(a, 0.5, 0.9) < 1e-6 && rms(b, 0.5, 0.9) > 0.005,
      'level half a second after the key: ' + rms(a, 0.5, 0.9).toExponential(1) + ' with Env 1, ' + rms(b, 0.5, 0.9).toFixed(4) + ' with Env 2');
  }

  // ---- K. filters, and the response picture against the real filter ----
  {
    const types = defs.synth.byId['filter1.type'].choices || [];
    const ctx = bench.shared.filterContext;
    const N = 16384;
    const dry = new Float32Array(32), dry2 = new Float32Array(32), g3 = new Float64Array(3);
    /** @type {string[]} */
    const lines = [];
    let worstAll = 0;
    let ok = true;
    for (let type = 0; type < types.length; type++) {
      let worst = 0;
      for (const [cutoff, res, extra, mix] of [[1000, 0.5, 0.5, 1], [300, 0.2, -0.6, 0.7], [4000, 0.8, 0, 1]]) {
        const st = new FilterState();
        st.ensureComb(bench.shared.combLength);
        const re = new Float64Array(N), im = new Float64Array(N);
        const L = new Float32Array(32), R = new Float32Array(32);
        for (let at = 0; at < N; at += 32) {
          L.fill(0); R.fill(0);
          if (at === 0) { L[0] = 1e-3; R[0] = 1e-3; }
          runFilter(st, type, L, R, 32, cutoff, res, 0, mix, ctx, dry, dry2, g3, extra);
          for (let i = 0; i < 32; i++) re[at + i] = L[i] * 1e3;
        }
        fft(re, im, false);
        for (let k = 0; k < 14; k++) {
          const hz = 50 * Math.pow(12000 / 50, k / 13);
          const bin = Math.round((hz * N) / SR);
          const real = Math.hypot(re[bin], im[bin]);
          const pic = filterGain(type, cutoff, res, extra, mix, (bin * SR) / N, SR, E);
          // Deep in a notch both are next to nothing: compare where there is something to see.
          if (real < 0.003 && pic < 0.003) continue;
          worst = Math.max(worst, Math.abs(20 * Math.log10(Math.max(real, 1e-6) / Math.max(pic, 1e-6))));
        }
      }
      // A comb that rings for longer than the test listens is a little off: allow it more.
      const limit = type === 6 || type === 7 ? 1.5 : 0.6;
      if (!(worst < limit)) ok = false;
      worstAll = Math.max(worstAll, worst);
      lines.push(types[type] + ' ' + worst.toFixed(2));
    }
    record(G, 'The filter picture matches the filter: all ' + types.length + ' types, three settings each, 14 pitches from 50 Hz to 12 kHz', ok && types.length >= 15,
      'biggest difference in dB per type: ' + lines.join(', '));
    const noise = { 'osc1.on': 0, 'noise.on': 1, 'noise.level': 0.5, 'noise.width': 0, 'env1.attack': 1, 'env1.sustain': 1, 'voice.velocity': 0 };
    const band = (/** @type {Float32Array} */ x, /** @type {number} */ lo, /** @type {number} */ hi) => { let s = 0; for (let f = lo; f <= hi; f *= 1.06) s += tone(x, f, 0.1, 0.9) ** 2; return Math.sqrt(s); };
    const flat = hold(Object.assign({}, noise, { 'filter1.on': 0 }), [], 60, 1).L;
    const f = (/** @type {number} */ type, /** @type {number} */ extra) => hold(Object.assign({}, noise, { 'filter1.type': type, 'filter1.cutoff': 1000, 'filter1.res': 0.5, 'filter1.extra': extra }), [], 60, 1).L;
    const db = (/** @type {Float32Array} */ x, /** @type {number} */ lo, /** @type {number} */ hi) => 20 * Math.log10(band(x, lo, hi) / band(flat, lo, hi));
    const peakUp = db(f(10, 1), 900, 1100), peakFar = db(f(10, 1), 5000, 8000);
    const lsLow = db(f(11, -1), 100, 300), lsHigh = db(f(11, -1), 5000, 8000);
    const hsHigh = db(f(12, 1), 5000, 8000), hsLow = db(f(12, 1), 100, 300);
    record(G, 'Peak boosts around the cutoff only; Low shelf cuts below it only; High shelf boosts above it only (in the real synth, with noise)',
      peakUp > 12 && Math.abs(peakFar) < 2 && lsLow < -12 && Math.abs(lsHigh) < 2 && hsHigh > 12 && Math.abs(hsLow) < 2,
      'peak +' + peakUp.toFixed(1) + ' dB at 1 kHz, ' + peakFar.toFixed(1) + ' far away; low shelf ' + lsLow.toFixed(1) + ' below, ' + lsHigh.toFixed(1) + ' above; high shelf +' + hsHigh.toFixed(1) + ' above, ' + hsLow.toFixed(1) + ' below');
    const ph = f(13, 0), fo1 = f(14, -1), fo2 = f(14, 1);
    record(G, 'Phaser and Formant change the sound, stay bounded, and Formant\'s extra knob moves the vowel', sane(ph).finite && sane(fo1).finite && differs(flat, ph) > 0.2 && differs(fo1, fo2) > 0.3,
      'phaser against plain ' + differs(flat, ph).toFixed(2) + ', formant at one end against the other ' + differs(fo1, fo2).toFixed(2));
  }

  // ---- L. glide and quality ----
  {
    const base = { 'voice.mode': 1, 'voice.glide': 200 };
    /** @param {Object} extra @param {boolean} overlap @returns {number} the pitch 50 ms after the second note */
    const second = (extra, overlap) => {
      const track = liveTrack(bench, { params: Object.assign({}, base, extra) });
      track.noteOn(48, 0.8);
      run(track, 600);
      if (!overlap) { track.noteOff(48); run(track, 20); }
      track.noteOn(60, 0.8);
      run(track, 75);
      return track.voices.find((v) => v.active && !v.leaving).pitchNow;
    };
    const always = second({}, false), apart = second({ 'voice.glideMode': 1 }, false), held = second({ 'voice.glideMode': 1 }, true);
    record(G, 'Glide "Overlap": a note played apart starts on pitch, a note played over another slides', always < 59 && apart === 60 && held < 59,
      '50 ms after the second note (60): always ' + always.toFixed(2) + ', overlap played apart ' + apart.toFixed(2) + ', overlap played over ' + held.toFixed(2));
    const fast = second({ 'voice.glideCurve': -0.8 }, true), slow = second({ 'voice.glideCurve': 0.8 }, true), line = second({}, true);
    record(G, 'Glide bend: left runs ahead of the straight slide, right lags behind it', fast > line + 1 && slow < line - 1,
      'a quarter of the way in time: straight ' + line.toFixed(2) + ', bend left ' + fast.toFixed(2) + ', bend right ' + slow.toFixed(2));
    // Quality: a folded saw high up; what is not on the note's own overtones is folded-back junk.
    // (Measured over the warps: Draft is 7 to 13 dB worse than Normal everywhere; High is 3 to 5 dB
    // cleaner than Normal on Fold and Steps, about 2 dB on Bend, and no cleaner on Sync, Drive and
    // Sine fold, where the junk that is left comes from the last step down to the normal rate.)
    const junk = (/** @type {number} */ q) => {
      const x = hold(Object.assign({}, SAW, { 'osc1.warp': 5, 'osc1.warpAmt': 0.6, 'voice.quality': q }), [], 93, 1).L;
      const N = 32768, re = new Float64Array(N), im = new Float64Array(N);
      for (let i = 0; i < N; i++) re[i] = x[4800 + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
      fft(re, im, false);
      const f0 = (440 * Math.pow(2, (93 - 69) / 12) * N) / SR;
      let on = 0, offNote = 0;
      for (let k = 8; k < N / 2; k++) { const e = re[k] * re[k] + im[k] * im[k]; const d = Math.abs(k / f0 - Math.round(k / f0)) * f0; if (d < 4) on += e; else offNote += e; }
      return 10 * Math.log10(offNote / on);
    };
    const jd = junk(0), jn = junk(1), jh = junk(2);
    record(G, 'Quality: Draft has the most folded-back junk on a folded saw high up, High the least', jd > jn + 3 && jh < jn - 3,
      'junk against the note: Draft ' + jd.toFixed(1) + ' dB, Normal ' + jn.toFixed(1) + ' dB, High ' + jh.toFixed(1) + ' dB');
  }

  // ---- a note stolen for lack of voices ----
  {
    const params = Object.assign({}, SINE, { 'voice.voices': 1, 'voice.velocity': 1 });
    const x = renderSynth(bench, { params }, [[45, 1, 0, 0.9], [52, 0, 0.5, 0.9]], 1).L;
    const at = Math.round(0.5 * SR);
    let corner = 0, steady = 0;
    for (let i = at - 2; i < at + 320; i++) corner = Math.max(corner, Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]));
    for (let i = at - 2000; i < at - 100; i++) steady = Math.max(steady, Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]));
    record(G, 'A note stolen for lack of voices fades without a corner (the old straight fade made one 14 times the tone\'s own bend)', corner < steady * 2 && Math.abs(x[at + 400]) < 1e-6,
      'sharpest bend in the fade ' + corner.toExponential(2) + ', in the steady tone ' + steady.toExponential(2));
  }

  // ---- what it costs: share of one core for one voice, timed here on the page thread ----
  /** @type {Object<string, number>} */
  const costs = {};
  {
    const chord = [[48, 0.8, 0], [52, 0.8, 0], [55, 0.8, 0], [59, 0.8, 0], [62, 0.8, 0], [64, 0.8, 0], [67, 0.8, 0], [71, 0.8, 0]];
    const cost = (/** @type {Object} */ params, /** @type {any[]} */ mods) => {
      let best = Infinity;
      for (let rep = 0; rep < 3; rep++) {
        const t0 = performance.now();
        renderSynth(bench, { params, mods: mods || [] }, chord, 1.5);
        best = Math.min(best, performance.now() - t0);
      }
      return (best / 1500 / chord.length) * 100;
    };
    const U8 = { 'osc1.unison': 8 };
    /** @type {[string, Object, any[]][]} */
    const list = [
      ['plain voice, unison 1', {}, []],
      ['unison 8 (even)', U8, []],
      ['unison 8, stack Octaves, bias', Object.assign({}, U8, { 'osc1.uniMode': 1, 'osc1.uniBias': 0.5 }), []],
      ['unison 8, range Extreme', Object.assign({}, U8, { 'osc1.uniRange': 2 }), []],
      ['unison 8 + ring from osc 2', Object.assign({}, U8, { 'osc1.ringMode': 1 }), []],
      ['unison 8, warp Sync (as before)', Object.assign({}, U8, { 'osc1.warp': 1, 'osc1.warpAmt': 0.5 }), []],
      ['unison 8, warp Pinch', Object.assign({}, U8, { 'osc1.warp': 7, 'osc1.warpAmt': 0.5 }), []],
      ['unison 8, warp Steps', Object.assign({}, U8, { 'osc1.warp': 8, 'osc1.warpAmt': 0.5 }), []],
      ['unison 8, warp Sine fold', Object.assign({}, U8, { 'osc1.warp': 9, 'osc1.warpAmt': 0.5 }), []],
      ['unison 8, warp Drive', Object.assign({}, U8, { 'osc1.warp': 10, 'osc1.warpAmt': 0.5 }), []],
      ['unison 8, Warp 2 Fold alone', Object.assign({}, U8, { 'osc1.warp2': 1, 'osc1.warp2Amt': 0.5 }), []],
      ['unison 8, Sync + Warp 2 Fold', Object.assign({}, U8, { 'osc1.warp': 1, 'osc1.warpAmt': 0.5, 'osc1.warp2': 1, 'osc1.warp2Amt': 0.5 }), []],
      ['unison 8, Sync, quality Draft', Object.assign({}, U8, { 'osc1.warp': 1, 'osc1.warpAmt': 0.5, 'voice.quality': 0 }), []],
      ['unison 8, Sync, quality High', Object.assign({}, U8, { 'osc1.warp': 1, 'osc1.warpAmt': 0.5, 'voice.quality': 2 }), []],
      ['plain + filter Peak', { 'filter1.type': 10, 'filter1.extra': 0.5 }, []],
      ['plain + filter Phaser', { 'filter1.type': 13 }, []],
      ['plain + filter Formant', { 'filter1.type': 14 }, []],
      ['plain + filter Low 24 (as before)', { 'filter1.type': 1 }, []],
      ['plain + 4 plain routes', {}, [1, 2, 3, 4].map((i) => ({ id: 'm' + i, source: 'lfo' + i, target: ['osc1.pos', 'filter1.cutoff', 'osc1.pan', 'osc1.level'][i - 1], amount: 0.2 }))],
      ['plain + 4 routes with curve, second source and way', {}, [1, 2, 3, 4].map((i) => ({ id: 'm' + i, source: 'lfo' + i, target: ['osc1.pos', 'filter1.cutoff', 'osc1.pan', 'osc1.level'][i - 1], amount: 0.2, curve: 0.5, via: 'rnd1', way: 'one' }))],
      ['plain + 2 random sources routed, looping envelope, shared LFO', { 'env2.loop': 1, 'lfo1.shared': 1 }, [{ id: 'a', source: 'rnd1', target: 'osc1.pos', amount: 0.2 }, { id: 'b', source: 'rnd2', target: 'filter1.cutoff', amount: 0.2 }, { id: 'c', source: 'lfo1', target: 'osc1.pan', amount: 0.2 }]],
    ];
    const lines = [];
    for (const [name, params, mods] of list) { costs[name] = cost(params, mods); lines.push(name + ' ' + costs[name].toFixed(3) + '%'); }
    record(G, 'What a voice costs (share of one core per voice, timed on this page: a guide, not the sound thread itself)', true, lines.join('; '));
  }

  // ---------------------------------------------------------------- drums
  {
    const pads = defs.drums.pads.map((p) => p.id);
    const P = (/** @type {string} */ id) => 36 + pads.indexOf(id);
    const hit = (/** @type {Object} */ params, /** @type {number[][]} */ notes, /** @type {number} */ secs) => renderDrums(bench, { params }, notes, secs || 1).L;
    const plain = hit({}, [[P('kick'), 1, 0]]);
    const driven = hit({ 'kick.drive': 0.8 }, [[P('kick'), 1, 0]]);
    // Drive squashes the hit: about as loud on average, with a much lower peak (so the body is
    // thicker against its own attack), and it adds overtones.
    const crest = (/** @type {Float32Array} */ x) => sane(x).peak / rms(x, 0, 0.4);
    record(GD, 'Drive on a pad squashes that pad: its peak comes down against its average level, and it stays bounded', crest(driven) < crest(plain) * 0.75 && sane(driven).peak < 1 && sane(driven).finite,
      'peak over average: ' + crest(plain).toFixed(2) + ' plain, ' + crest(driven).toFixed(2) + ' driven; peak ' + sane(driven).peak.toFixed(2));
    const other = hit({ 'kick.drive': 0.8 }, [[P('snare'), 1, 0]]);
    record(GD, 'Drive on one pad leaves the others exactly alone', differs(hit({}, [[P('snare'), 1, 0]]), other) === 0, 'snare with the kick driven: no difference');
    // Counted with the click off and the sweep stretched to 4 times, so there are waves to count.
    const K = { 'kick.snap': 0, 'kick.sweepTime': 4 };
    const kick = (/** @type {Object} */ extra) => hit(Object.assign({}, K, extra), [[P('kick'), 1, 0]]);
    const flat = kick({}), up = kick({ 'kick.sweep': 24 }), down = kick({ 'kick.sweep': -12 }), quick = kick({ 'kick.sweep': 24, 'kick.sweepTime': 1 });
    const count = (/** @type {Float32Array} */ x) => crossings(x, 0, 0.15);
    record(GD, 'Sweep: above 0 the hit starts higher and falls, below 0 it starts lower; Sweep time stretches it',
      count(up) >= count(flat) + 2 && count(down) < count(flat) && count(quick) <= count(up) - 3,
      'waves in the first 150 ms: no extra sweep ' + count(flat) + ', +24 semitones ' + count(up) + ', -12 semitones ' + count(down) + '; +24 at the normal time ' + count(quick));
    const bellUp = hit({ 'bell.sweep': 12 }, [[P('bell'), 1, 0]]);
    record(GD, 'Sweep works on the metal drums too (bell, hats, cymbal)', differs(hit({}, [[P('bell'), 1, 0]]), bellUp) > 0.3 && sane(bellUp).finite, 'bell with sweep against plain: ' + differs(hit({}, [[P('bell'), 1, 0]]), bellUp).toFixed(2));
    // Choke groups: the cymbal put in group 3, the rim made to cut group 3.
    const ring = hit({ 'cymbal.group': 3, 'rim.level': 0 }, [[P('cymbal'), 1, 0], [P('rim'), 1, 0.1]]);
    const cut = hit({ 'cymbal.group': 3, 'rim.cuts': 3, 'rim.level': 0 }, [[P('cymbal'), 1, 0], [P('rim'), 1, 0.1]]);
    const wrong = hit({ 'cymbal.group': 3, 'rim.cuts': 2, 'rim.level': 0 }, [[P('cymbal'), 1, 0], [P('rim'), 1, 0.1]]);
    record(GD, 'Choke groups: a pad silences the pads in the group it cuts, and no others', rms(cut, 0.15, 0.4) < rms(ring, 0.15, 0.4) * 0.02 && differs(ring, wrong) === 0,
      'cymbal ringing ' + rms(ring, 0.15, 0.4).toFixed(4) + ', after a pad that cuts its group ' + rms(cut, 0.15, 0.4).toExponential(1) + ', after a pad that cuts another group: unchanged');
    const hats = hit({ 'hatClosed.level': 0 }, [[P('hatOpen'), 1, 0], [P('hatClosed'), 1, 0.1]]);
    const hatsOff = hit({ 'hatClosed.level': 0, 'hatClosed.cuts': 0 }, [[P('hatOpen'), 1, 0], [P('hatClosed'), 1, 0.1]]);
    record(GD, 'The old rule is now a setting: the closed hat cuts the open hat by default, and stops doing it when its Cuts is set to 0', rms(hats, 0.15, 0.3) < rms(hatsOff, 0.15, 0.3) * 0.05,
      'open hat after a closed hat: ' + rms(hats, 0.15, 0.3).toExponential(1) + ' by default, ' + rms(hatsOff, 0.15, 0.3).toFixed(4) + ' with Cuts at 0');
    const twice = [[P('tomLow'), 1, 0], [P('tomLow'), 0.05, 0.08]];
    const pile = hit({ 'tomLow.decay': 3 }, twice), self = hit({ 'tomLow.decay': 3, 'tomLow.selfCut': 1 }, twice);
    const alone = hit({ 'tomLow.decay': 3 }, [twice[1]]);
    record(GD, 'Cuts itself: a new hit stops the pad\'s own ringing hit (what is left is the new hit alone)',
      rms(self, 0.12, 0.5) < rms(pile, 0.12, 0.5) * 0.75 && Math.abs(rms(self, 0.12, 0.5) / rms(alone, 0.12, 0.5) - 1) < 0.03,
      'after a soft second hit: ' + rms(pile, 0.12, 0.5).toFixed(4) + ' ringing over, ' + rms(self, 0.12, 0.5).toFixed(4) + ' with Cuts itself, ' + rms(alone, 0.12, 0.5).toFixed(4) + ' the second hit alone');
    const soft = [[P('kick'), 0.3, 0]];
    const s0 = hit({}, soft), sp = hit({ 'kick.velPitch': 1 }, soft), sd = hit({ 'kick.velDecay': 1 }, soft);
    const full = hit({ 'kick.velPitch': 1, 'kick.velDecay': 1, 'kick.velTone': 1 }, [[P('kick'), 1, 0]]);
    // Vel > tone turns the pad's tone knob down for a soft hit: at velocity 0.3 and full amount, by
    // 0.35. So it must sound like the same hit with the knob set there by hand.
    const sn0 = hit({}, [[P('snare'), 0.3, 0]]), snt = hit({ 'snare.velTone': 1 }, [[P('snare'), 0.3, 0]]), snk = hit({ 'snare.tone': 0.15 }, [[P('snare'), 0.3, 0]]);
    record(GD, 'Velocity amounts: a soft hit is lower, shorter and has less of the tone knob when they are turned right; a full hit is exactly as before',
      crossings(sp, 0, 0.3) < crossings(s0, 0, 0.3) && rms(sd, 0.15, 0.4) < rms(s0, 0.15, 0.4) * 0.6 && differs(snk, snt) < 1e-5 && differs(sn0, snt) > 0.1 && differs(plain, full) === 0,
      'soft kick waves in 0.3 s: ' + crossings(s0, 0, 0.3) + ' plain, ' + crossings(sp, 0, 0.3) + ' with Vel > pitch; tail ' + rms(s0, 0.15, 0.4).toFixed(4) + ' plain, ' + rms(sd, 0.15, 0.4).toFixed(4) + ' with Vel > decay; soft snare with Vel > tone against the tone knob turned down by hand: ' + differs(snk, snt).toExponential(1) + ', against plain: ' + differs(sn0, snt).toFixed(2));
    const own = hit({}, [[P('hatClosed'), 0.9, 0]]);
    const moved = hit({ 'kick.type': defs.drums.types.findIndex((t) => t.id === 'hatClosed'), 'kick.cuts': 1 }, [[P('kick'), 0.9, 0]]);
    record(GD, 'Drum type: the kick pad set to "Closed hat" plays the very same closed hat', differs(own, moved) === 0 && sane(own).peak > 0.01, 'no difference, peak ' + sane(own).peak.toFixed(3));
    // 40 long cymbals: from the 25th on, the oldest hit has to make room.
    const many = [];
    for (let i = 0; i < 40; i++) many.push([P('cymbal'), 0.9, i * 0.05]);
    const steal = renderDrums(bench, { params: { 'cymbal.decay': 4, 'kit.decay': 4, 'cymbal.tone': 0, 'cymbal.snap': 0 } }, many, 2.6);
    let most = 0;
    for (const v of steal.track.voices) if (v.active) most++;
    record(GD, 'More hits than voices: the oldest fades out on a spare voice, the sound stays bounded, nothing sticks', sane(steal.L).finite && sane(steal.L).peak < 2 && steal.track.voices.length > E.drums.voicesPerTrack && most <= E.drums.voicesPerTrack,
      steal.track.voices.length + ' voices (' + E.drums.voicesPerTrack + ' and ' + (steal.track.voices.length - E.drums.voicesPerTrack) + ' spare), ' + most + ' still ringing at the end, peak ' + sane(steal.L).peak.toFixed(2));
    const t0 = performance.now();
    for (let rep = 0; rep < 3; rep++) renderDrums(bench, { params: {} }, defs.drums.pads.map((p, i) => [36 + i, 0.9, i * 0.01]), 1);
    const plainMs = (performance.now() - t0) / 3;
    const t1 = performance.now();
    const all = {};
    for (const id of pads) { all[id + '.drive'] = 0.5; all[id + '.sweep'] = 12; all[id + '.velTone'] = 0.5; }
    for (let rep = 0; rep < 3; rep++) renderDrums(bench, { params: all }, defs.drums.pads.map((p, i) => [36 + i, 0.9, i * 0.01]), 1);
    const fullMs = (performance.now() - t1) / 3;
    costs['12 drum hits, plain'] = plainMs / 10;
    costs['12 drum hits with drive, sweep and velocity amounts'] = fullMs / 10;
    record(GD, 'What 12 ringing hits cost (share of one core, timed on this page)', true, 'plain ' + (plainMs / 10).toFixed(2) + '%, with drive, sweep and velocity amounts on every pad ' + (fullMs / 10).toFixed(2) + '%');
  }
  return { costs };
}
