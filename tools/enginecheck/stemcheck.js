// Checks of batch 6: Export WAV as each mixer track on its own file (stems). Part of tools/engine-check.html
// (group "stems"; ?only=stems runs it alone). Every render is offline and never reaches the speakers.
// The song is tools/oldsongs/song13.json opened the way the game opens it: a kit on mixer track 1 (which
// also sends half its sound into mixer track 3), a bass on 2 (distortion and a sidechain pump), a lead on 4 (its mixer track is muted in the file,
// unmuted here), a pad on 3 (reverb), and the master with an EQ, a compressor and a reverb. The keys are moved straight
// into the master here, so one stem is an instrument of its own.
//   - The places tapped: the keys (straight into the master) and mixer tracks 1 to 4 (5 is reached by nothing once the keys go straight to the master).
//   - The stems add up to the master sum before the master stage (same render).
//   - With the master bare (no effects, no limiter, fader at 0 dB, its automation clip taken away), the full export's own channels equal
//     the sum of the stems: the stems are the same sound as the full export, master effects left off.
//   - With the master's effects on, the full mix differs from the stems' sum (they are left off the stems).
//   - A stem is the same, bit for bit, whichever other stems share its render (up to 15 a render; fewer for a
//     long song, by its memory budget).
//   - A muted instrument's mixer track and the mixer tracks of muted lanes' blocks are silent (the export
//     leaves them out).
//   - a stem's WAV has the right size; a silent stem gets none.

import { openAnySong } from '../../song/validate.js';
import { applyEdit } from '../../song/edits.js';
import { stemTaps } from '../../engine/engine.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {(group: string, name: string, ok: boolean, detail: string) => void} Record */

const G = 'Stems (batch 6)';

/**
 * Largest difference between two lists of channels.
 * @param {Float32Array[]} x
 * @param {Float32Array[]} y
 * @returns {number}
 */
function maxDiff(x, y) {
  if (x.length !== y.length || x[0].length !== y[0].length) return Infinity;
  let worst = 0;
  for (let ch = 0; ch < x.length; ch++) {
    const a = x[ch], b = y[ch];
    for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d > worst) worst = d; }
  }
  return worst;
}

/**
 * @param {Float32Array[]} x
 * @returns {number}
 */
function peakOf(x) {
  let p = 0;
  for (const a of x) for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > p) p = v; }
  return p;
}

/**
 * The stems added together.
 * @param {Float32Array[][]} list
 * @returns {Float32Array[]}
 */
function sumOf(list) {
  const n = list[0][0].length;
  const out = [new Float32Array(n), new Float32Array(n)];
  for (const st of list) for (let ch = 0; ch < 2; ch++) for (let i = 0; i < n; i++) out[ch][i] += st[ch][i];
  return out;
}

/**
 * @param {any} tap
 * @returns {string}
 */
function tapName(tap) {
  return tap.kind === 'track' ? 'track ' + tap.id : tap.kind === 'bus' ? 'mixer ' + tap.mixer : 'sum';
}

/**
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {Record} record
 * @param {(text: string) => void} say
 * @returns {Promise<void>}
 */
export async function checkStems(engine, defs, record, say) {
  const res = await fetch(new URL('../oldsongs/song13.json', import.meta.url), { cache: 'no-store' });
  if (!res.ok) { record(G, 'tools/oldsongs/song13.json can be read', false, 'HTTP ' + res.status); return; }
  const raw = await res.json();
  /**
   * @param {any[]} [edits]
   * @returns {any} the song, today's format, the keys straight into the master, then these edits
   */
  const fresh = (edits) => {
    const s = openAnySong(JSON.parse(JSON.stringify(raw)), defs).song;
    if (!s) throw new Error('song13.json refused');
    for (const e of [{ op: 'trackSet', trackId: 'keys', key: 'mixer', value: 0 }].concat(edits || [])) {
      if (applyEdit(s, e, defs) === null) throw new Error('refused ' + JSON.stringify(e));
    }
    // Mixer track 4 (the lead's) is muted in the file: here it plays, so every stem sounds.
    s.mixer[4].mute = false;
    return s;
  };
  const opts = { toStep: 64, tailSeconds: 1, withSum: true, keepChannels: true };
  try {
    const base = fresh();
    const taps = stemTaps(base, defs).map(tapName).join(', ');
    record(G, 'The places a stem export taps: instruments straight into the master, then every mixer track that sounds reach and that sends into the master',
      taps === 'track keys, mixer 1, mixer 2, mixer 3, mixer 4', taps);

    say('Stems: the song…');
    const r = await engine.renderStems(defs, base, opts);
    const parts = r.stems.filter((s) => s.tap.kind !== 'sum');
    const sum = r.stems.find((s) => s.tap.kind === 'sum');
    const added = sumOf(parts.map((s) => /** @type {Float32Array[]} */ (s.channels)));
    const d = sum ? maxDiff(added, /** @type {Float32Array[]} */ (sum.channels)) : Infinity;
    const loud = parts.filter((s) => s.peak > 0.001).length;
    record(G, 'The stems add up to the master sum before the master stage (sends land in the stem of the track they go into, nothing counted twice)',
      d < 1e-5 && loud === parts.length && sum !== undefined && sum.peak > 0.05,
      'largest difference ' + d.toExponential(2) + '; ' + loud + ' of ' + parts.length + ' stems sound; ' + parts.map((s) => tapName(s.tap) + ' ' + s.peak.toFixed(3)).join(', '));

    say('Stems: against the full export, master bare…');
    const bare = fresh();
    const m = bare.mixer[0];
    m.slots = m.slots.map(() => null);
    m.limiter = false;
    m.volume = 1;
    m.pan = 0;
    m.mute = false;
    // The song's automation clip of the master's fader (lane 6) goes too: the master is bare.
    delete bare.placements.au2b;
    const plan = engine.wavPlan(bare, opts);
    const full = await engine.renderOfflineDetailed(defs, bare, plan.events, plan.seconds, plan.rate);
    const rb = await engine.renderStems(defs, bare, opts);
    const fullCh = [full.buffer.getChannelData(0), full.buffer.getChannelData(1)];
    const bareSum = sumOf(rb.stems.filter((s) => s.tap.kind !== 'sum').map((s) => /** @type {Float32Array[]} */ (s.channels)));
    const db = maxDiff(fullCh, bareSum);
    record(G, 'With the master bare (no effects, no limiter, fader at 0 dB), the full export is the sum of the stems: the stems are the same sound',
      db < 1e-4 && peakOf(fullCh) > 0.05, 'largest difference ' + db.toExponential(2) + ' (peak ' + peakOf(fullCh).toFixed(3) + ')');

    const plan2 = engine.wavPlan(base, opts);
    const mixed = await engine.renderOfflineDetailed(defs, base, plan2.events, plan2.seconds, plan2.rate);
    const dm = maxDiff([mixed.buffer.getChannelData(0), mixed.buffer.getChannelData(1)], added);
    record(G, 'With the master\'s EQ, compressor and reverb on, the full export differs from the stems\' sum (master effects are left off the stems)',
      dm > 0.01, 'differs by ' + dm.toFixed(3));

    say('Stems: one stem rendered alone…');
    const alone = await engine.renderOfflineDetailed(defs, base, plan2.events, plan2.seconds, plan2.rate, undefined, [{ kind: 'bus', mixer: 3 }]);
    const three = parts.find((s) => s.tap.kind === 'bus' && s.tap.mixer === 3);
    const da = three ? maxDiff([alone.buffer.getChannelData(2), alone.buffer.getChannelData(3)], /** @type {Float32Array[]} */ (three.channels)) : Infinity;
    // A tiny memory budget: one place per render, so as many renders as places; the stems are the same.
    const small = await engine.renderStems(defs, base, Object.assign({}, opts, { maxRenderBytes: 1 }));
    let ds = 0;
    small.stems.forEach((s, i) => { ds = Math.max(ds, maxDiff(/** @type {Float32Array[]} */ (s.channels), /** @type {Float32Array[]} */ (r.stems[i].channels))); });
    record(G, 'A stem is the same bit for bit whichever stems share its render; a long song (a small memory budget) renders fewer at a time and gets the same stems',
      da === 0 && ds === 0 && small.renders === small.stems.length && r.renders === 1,
      (three ? (da === 0 ? 'alone: bit for bit' : 'alone: differs by ' + da.toExponential(2)) : 'no stem of mixer track 3') + '; one per render: ' + small.renders + ' renders, ' + (ds === 0 ? 'bit for bit' : 'differs by ' + ds.toExponential(2)));

    say('Stems: muted instrument and muted lanes…');
    const quiet = fresh([
      { op: 'trackSet', trackId: 'lead', key: 'mute', value: true },
      { op: 'laneSet', lane: 1, key: 'muted', value: true },
      { op: 'laneSet', lane: 8, key: 'muted', value: true },
    ]);
    const rq = await engine.renderStems(defs, quiet, opts);
    const pk = (/** @type {number} */ k) => { const s = rq.stems.find((x) => x.tap.kind === 'bus' && x.tap.mixer === k); return s ? s.peak : -1; };
    record(G, 'A muted instrument\'s mixer track and a mixer track whose blocks lie on muted lanes are silent (so the export leaves them out); the others still sound',
      pk(4) === 0 && pk(2) === 0 && pk(1) > 0.01 && pk(3) > 0.01, 'mixer 4 (lead muted) ' + pk(4) + ', mixer 2 (bass lanes muted) ' + pk(2) + ', mixer 1 ' + pk(1).toFixed(3) + ', mixer 3 ' + pk(3).toFixed(3));

    const first = parts[0];
    const blob = first.blob;
    const want = 44 + /** @type {Float32Array[]} */ (first.channels)[0].length * 2 * (r.bits / 8);
    const quietBlobs = rq.stems.filter((s) => s.peak === 0).every((s) => s.blob === null);
    record(G, 'A stem\'s WAV has the right size (stereo, the export\'s bits); a silent stem gets none',
      !!blob && blob.size === want && blob.type === 'audio/wav' && quietBlobs, (blob ? blob.size : 0) + ' bytes, expected ' + want + '; silent ones without a WAV: ' + quietBlobs);
  } catch (err) {
    record(G, 'Stem renders', false, String(err && /** @type {any} */ (err).message || err));
  }
}
