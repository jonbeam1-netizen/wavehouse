// Old songs converted (song/convert.js) sound as the old play-tests played them.
//
// tools/oldsongs/recorded.json holds fingerprints of the songs of tools/oldsongs/fixtures.js as the
// OLD engines rendered them (the code of play-tests 0.001 and 0.003 taken out of git, each song
// opened by that play-test's own cleanSong). Here each song is opened the way the game opens it
// today (openAnySong: converted, renamed, cleaned) and rendered with today's engine the way today's
// game plays it: song mode plays the playlist; pattern mode loops the song pattern that stands in
// for the clips the old jam mode launched ("Pattern 1" for the kit's and the bass's clip 1 started
// together; "Kite Pluck 1" for the lead's 32-step clip 1 alone).
//   exact renders: the same fingerprint means every sample is the same, bit for bit. A different
//     PC or browser may round the last bit of a number differently; then the kept sample values
//     are compared with a tiny tolerance, and the check says which of the two it was.
//   the one render that is not exact on purpose (a master pump that followed an instrument now
//     follows that instrument's own mixer track, see song/convert.js 4 -> 5): its difference is
//     measured and shown, and the check only asks that it is the pump's doing (same length, the
//     same loudness within 1.5 dB) and nothing else.
// Part of tools/engine-check.html (group "convert"; ?only=convert runs it alone).

import { openAnySong } from '../../song/validate.js';
import { FIXTURES, RENDERS } from '../oldsongs/fixtures.js';
import { fingerprint, compareFingerprints } from './oldsong.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../engine/engine.js').Engine} Engine */
/** @typedef {(group: string, name: string, ok: boolean, detail: string) => void} Record */

const G = 'Old songs converted';

/**
 * Loudness (RMS, dB) of a whole buffer, both channels.
 * @param {AudioBuffer} b
 * @returns {number}
 */
function rmsDb(b) {
  let sum = 0;
  let count = 0;
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
    count += d.length;
  }
  return 10 * Math.log10(sum / Math.max(1, count) + 1e-20);
}

/**
 * @param {Engine} engine
 * @param {Defs} defs
 * @param {Record} record
 * @param {(text: string) => void} say
 * @returns {Promise<void>}
 */
export async function checkConvertedSound(engine, defs, record, say) {
  const res = await fetch(new URL('../oldsongs/recorded.json', import.meta.url), { cache: 'no-store' });
  if (!res.ok) { record(G, 'tools/oldsongs/recorded.json can be read', false, 'HTTP ' + res.status); return; }
  const then = (await res.json()).prints;
  for (const plan of RENDERS) {
    say('Old songs converted: ' + plan.id + '…');
    let raw = null;
    if (plan.fixture.startsWith('file:')) {
      const got = await fetch(new URL('../oldsongs/' + plan.fixture.slice(5), import.meta.url), { cache: 'no-store' });
      raw = got.ok ? await got.json() : null;
    } else raw = /** @type {any} */ (FIXTURES)[plan.fixture]();
    const opened = openAnySong(raw, defs);
    const song = opened.song;
    const what = plan.fixture === 'masterFollower3' ? 'format 3 with a master pump on the kit'
      : plan.fixture === 'file:song8.json' ? 'format 8 with pans everywhere, a sampler and a route (song8.json)'
        : plan.fixture === 'file:song9.json' ? 'format 9 with the even pan law and notes with their own pan, release and slide (song9.json)'
        : plan.fixture === 'file:song10.json' ? 'format 10 with four automation clips (song10.json)'
        : plan.fixture === 'file:song12.json' ? 'format 12 with routes from the note\'s own sources and unison stacks (song12.json)'
        : plan.fixture === 'file:song13.json' ? 'format 13 with drawn curves and blocks of one pattern over each other (song13.json)'
        : plan.fixture === 'file:song14.json' ? 'format 14 with two muted lanes (song14.json)'
        : plan.fixture === 'file:song15.json' ? 'format 15 with a muted block (song15.json)'
        : plan.fixture === 'file:song17.json' ? 'format 17 with a pattern 3 beats long (song17.json)'
        : plan.fixture === 'file:song18.json' ? 'format 18 with tempo LFOs, Delay and Rise, a Once LFO and a looping volume envelope (song18.json)'
        : plan.fixture === 'file:song19.json' ? 'format 19 with blocks trimmed at odd steps, a block over one of its pattern and a backward LFO (song19.json)'
        : plan.fixture === 'file:song20.json' ? 'format 20 with its kit on the recorded Acoustic Kit, now taken out: the pads play their own drums, as song19.json (song20.json)'
        : plan.fixture === 'file:song21.json' ? 'format 21 with notes on all 12 pads, row lengths, pad names, a pad sound and pad knobs, its pads now regrouped into 16 (song21.json)'
        : plan.fixture.startsWith('file:') ? 'format 7 with mixer tracks, slots, pans and a mute (' + plan.fixture.slice(5) + ')' : plan.fixture.replace('oldSong', 'format ');
    const by = plan.engine === '939a03f' ? 'play-test 0.001' : plan.engine === 'c17f6b3' ? 'the engine before mixer routes (c17f6b3, play-test 0.005)'
      : plan.engine === '4054bc8' ? 'the engine before the pan law (4054bc8, song format 8)'
        : plan.engine === 'e9a8439' ? 'the engine before automation (e9a8439, song format 9)'
          : plan.engine === 'c29edba' ? 'the engine before the arpeggiator (c29edba, song format 10)'
            : plan.engine === '2204579' ? 'the engine before the drawn curves (2204579, song format 12)'
              : plan.engine === '0a2ceee' ? 'the engine before lane mute (0a2ceee, song format 13)'
                : plan.engine === 'd082b48' ? 'the engine before block mute and lane names (d082b48, song format 14)'
                  : plan.engine === '73ee4c4' ? 'the engine before per-step pitch and note mute (73ee4c4, song format 15)'
                    : plan.engine === '0534149' ? 'the engine before a pattern length set by hand (0534149, song format 17)'
                      : plan.engine === '600766d' ? 'the engine before item 134\'s envelope and LFO settings (600766d, song format 18)'
                        : plan.engine === '169f6b6' ? 'the engine before item 96\'s blocks at finer places (169f6b6, song format 19)'
                          : plan.engine === 'b37bd99' ? 'the engine before item 149\'s 16 regrouped pads (b37bd99, song format 21)' : 'play-test 0.003';
    const label = what + ' (' + plan.id + ', recorded with ' + by + '), ' +
      (plan.now.mode === 'song' ? 'song mode' : 'pattern mode on "' + plan.now.pattern + '"');
    if (!song || !opened.converted) { record(G, 'Converted ' + label + ' sounds as before', false, 'the song did not open: ' + opened.reason); continue; }
    /** @type {any[]} */
    const ev = [];
    if (plan.now.mode === 'pattern') {
      const pid = song.patternOrder.find((id) => song.patterns[id].name === plan.now.pattern);
      if (!pid) { record(G, 'Converted ' + label + ' sounds as before', false, 'no pattern named ' + plan.now.pattern + ' (' + song.patternOrder.map((id) => song.patterns[id].name).join(', ') + ')'); continue; }
      ev.push({ time: 0, type: 'session', op: { op: 'pick', patternId: pid, atStep: 0 } });
    }
    ev.push({ time: 0, type: 'session', op: { op: 'play', mode: plan.now.mode, fromStep: 0 } });
    ev.push({ time: plan.stopAt, type: 'session', op: { op: 'stop' } });
    const r = await engine.renderOfflineDetailed(defs, song, ev, plan.seconds);
    const now = fingerprint(r.buffer);
    const old = then[plan.id];
    if (!old) { record(G, 'Converted ' + label + ' sounds as before', false, 'no recording for ' + plan.id); continue; }
    const cmp = compareFingerprints(now, old);
    const problems = r.problems.length ? '; problems: ' + r.problems.join('; ') : '';
    if (plan.exact) {
      record(G, 'Converted ' + label + ' sounds exactly as the old engine played it', cmp.same && r.problems.length === 0 && now.peak[0] > 0.01,
        (cmp.exact ? 'bit for bit (' + now.hash + ')' : cmp.same ? 'the same within rounding (largest kept difference ' + cmp.worst.toExponential(2) + ')' : 'DIFFERENT: now ' + now.hash + ', then ' + old.hash + ', largest kept difference ' + cmp.worst.toFixed(5)) +
        ', peak ' + now.peak.map((x) => x.toFixed(3)).join('/') + problems);
    } else {
      const dbNow = rmsDb(r.buffer);
      // The old render's loudness is not kept; its peak is. Compare peaks in dB as well as the kept values.
      const peakDb = 20 * Math.log10(Math.max(now.peak[0], now.peak[1]) / Math.max(old.peak[0], old.peak[1]));
      record(G, 'Converted ' + label + ': a master pump that followed an instrument now follows its mixer track (measured, not the same on purpose)',
        now.frames === old.frames && Math.abs(peakDb) < 1.5 && r.problems.length === 0 && opened.converted.report.followers === 1,
        (cmp.exact ? 'bit for bit after all' : 'differs: largest kept sample difference ' + cmp.worst.toFixed(4) + ', peak ' + (peakDb >= 0 ? '+' : '') + peakDb.toFixed(2) + ' dB against the old render') +
        ', loudness now ' + dbNow.toFixed(1) + ' dB RMS, followers ' + opened.converted.report.followers + problems);
    }
  }
}
