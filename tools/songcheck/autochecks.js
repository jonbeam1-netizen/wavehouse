// Song checks for automation (song format 10, item 58; song/auto.js and the auto ops of
// song/edits.js): the maths of the line, where automation puts a control at a song step, the edits
// and their undos, cleanSong, and the song the screens show. Run with the game's real data files.
// No view, no sound. (That the sound follows the line is tools/engine-check.html, group "auto".)

import { createSong, createTrack, createPattern, createEffect, createSlotEffect } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { hashSong } from '../../song/hash.js';
import { cleanSong } from '../../song/validate.js';
import { createStore } from '../../song/store.js';
import {
  autoNorm, autoReal, autoShape, lineAt, sortedPoints, autoLines, autoValueAt, autoTravel, autoSongValue, cleanTarget, autoKey, shownSong,
} from '../../song/auto.js';
import { toNorm, fromNorm, shapeCurve } from '../../input/paramMath.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('./checks.js').CheckResult} CheckResult */

const GROUP = '16. Automation (song format 10)';

/**
 * @param {any} v
 * @returns {any}
 */
function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

/**
 * A song with a synth 'a' (a delay of its own, 'fa'), a pattern 'p' and a delay in mixer slot 2/0 ('sx').
 * @param {Defs} defs
 * @returns {any}
 */
function base(defs) {
  const s = createSong(defs);
  applyEdit(s, { op: 'trackAdd', track: createTrack(defs, 'synth', 'a', 'A', 2) }, defs);
  applyEdit(s, { op: 'fxAdd', trackId: 'a', fx: createEffect(defs, 'delay', 'fa') }, defs);
  applyEdit(s, { op: 'patternAdd', pattern: createPattern('p', 'P', 16) }, defs);
  applyEdit(s, { op: 'mixFxPut', mixer: 2, slot: 0, effect: createSlotEffect(defs, 'delay', 'sx') }, defs);
  return s;
}

/**
 * @param {Defs} defs
 * @returns {CheckResult[]}
 */
export function runAutoChecks(defs) {
  /** @type {CheckResult[]} */
  const list = [];
  /**
   * @param {string} name
   * @param {() => boolean|string} fn
   * @returns {void}
   */
  const check = (name, fn) => {
    let pass = false;
    let detail = '';
    try {
      const got = fn();
      pass = got === true;
      if (!pass) detail = typeof got === 'string' ? got : 'returned ' + String(got);
    } catch (err) {
      detail = 'threw: ' + (err instanceof Error ? err.message : String(err));
    }
    list.push({ group: GROUP, name, pass, detail });
  };
  const cutoff = defs.synth.params.find((d) => d.kind === 'number' && d.curve === 'exp' && d.min > 0);
  const linear = defs.synth.params.find((d) => d.kind === 'number' && d.curve !== 'exp' && d.min < 0);
  const choice = defs.synth.params.find((d) => d.kind === 'choice');

  check('the travel maths is the knob\'s own (input/paramMath.js) for Hz-like, straight and fader-law controls, and the tension is the LFO\'s curve', () => {
    const gain = { min: 0, max: 1.5, curve: 'gain', kind: 'number' };
    for (const d of [cutoff, linear, gain]) {
      if (!d) return 'no param to try';
      for (let i = 0; i <= 20; i++) {
        const n = i / 20;
        const v = fromNorm(n, /** @type {any} */ (d));
        if (Math.abs(autoReal(n, /** @type {any} */ (d)) - v) > 1e-9 * Math.max(1, Math.abs(v))) return 'real at ' + n;
        if (Math.abs(autoNorm(v, /** @type {any} */ (d)) - toNorm(v, /** @type {any} */ (d))) > 1e-9) return 'norm at ' + n;
      }
    }
    for (const c of [-1, -0.3, 0, 0.5, 1]) for (const t of [0, 0.25, 0.5, 0.9, 1]) if (autoShape(t, c) !== shapeCurve(t, c)) return 'shape ' + c + ' ' + t;
    return true;
  });

  check('the line: flat before the first point and after the last, straight or bent between, a jump where two points share a tick', () => {
    const clip = { points: {
      b: { id: 'b', tick: 96, value: 1, tension: 0.5 }, a: { id: 'a', tick: 0, value: 0, tension: 0 },
      c: { id: 'c', tick: 192, value: 0.2, tension: 0 }, d: { id: 'd', tick: 192, value: 0.6, tension: 0 },
    } };
    const pts = sortedPoints(/** @type {any} */ (clip));
    if (pts.map((p) => p.id).join('') !== 'abcd') return 'order ' + pts.map((p) => p.id).join('');
    const bent = 1 + (0.2 - 1) * autoShape(0.5, 0.5);
    return lineAt(pts, -5) === 0 && lineAt(pts, 48) === 0.5 && Math.abs(lineAt(pts, 144) - bent) < 1e-12 && lineAt(pts, 192) === 0.6 &&
      lineAt(pts, 500) === 0.6 && Number.isNaN(lineAt([], 3)) || [lineAt(pts, 48), lineAt(pts, 144), lineAt(pts, 192)].join();
  });

  check('where automation puts a control: on the line inside a block (looped, with its offset), holding the last value between and after blocks, nothing before the first', () => {
    const s = base(defs);
    const target = { kind: 'track', id: 'a', sub: '', param: 'pan' };
    applyEdit(s, { op: 'autoAdd', auto: { id: 'k', lengthSteps: 4, target, points: { p0: { id: 'p0', tick: 0, value: 0 }, p1: { id: 'p1', tick: 96, value: 1 } } } }, defs);
    applyEdit(s, { op: 'placeAdd', placement: { id: 'b1', patternId: 'k', lane: 0, startStep: 8, lengthSteps: 8 } }, defs);
    applyEdit(s, { op: 'placeAdd', placement: { id: 'b2', patternId: 'k', lane: 0, startStep: 32, lengthSteps: 3, offsetSteps: 1 } }, defs);
    const lines = autoLines(s);
    if (lines.length !== 1 || lines[0].key !== autoKey(/** @type {any} */ (target)) || lines[0].blocks.length !== 2) return 'lines ' + lines.length;
    const L = lines[0];
    const at = (/** @type {number} */ step) => autoValueAt(L, step);
    return Number.isNaN(at(0)) && Number.isNaN(at(7.99)) && at(8) === 0 && at(10) === 0.5 && at(12) === 0 && at(13) === 0.25 &&
      at(16) === 1 && at(20) === 1 && at(32) === 0.25 && at(34.5) === 0.875 && at(35) === 1 && at(400) === 1 || [at(8), at(10), at(13), at(16), at(32), at(34.5), at(35)].join();
  });

  check('two blocks over each other: the one that started last wins; a block of a clip with no points lets the one under it (or the hold) through', () => {
    const s = base(defs);
    const target = { kind: 'mix', id: '3', sub: '', param: 'volume' };
    applyEdit(s, { op: 'autoAdd', auto: { id: 'x', lengthSteps: 16, target, points: { p: { id: 'p', tick: 0, value: 0.3 } } } }, defs);
    applyEdit(s, { op: 'autoAdd', auto: { id: 'y', lengthSteps: 16, target, points: { p: { id: 'p', tick: 0, value: 0.8 } } } }, defs);
    applyEdit(s, { op: 'autoAdd', auto: { id: 'z', lengthSteps: 16, target } }, defs);
    applyEdit(s, { op: 'placeAdd', placement: { id: 'b1', patternId: 'x', lane: 0, startStep: 0, lengthSteps: 32 } }, defs);
    applyEdit(s, { op: 'placeAdd', placement: { id: 'b2', patternId: 'y', lane: 3, startStep: 8, lengthSteps: 8 } }, defs);
    applyEdit(s, { op: 'placeAdd', placement: { id: 'b3', patternId: 'z', lane: 1, startStep: 20, lengthSteps: 4 } }, defs);
    const L = autoLines(s)[0];
    return autoValueAt(L, 4) === 0.3 && autoValueAt(L, 9) === 0.8 && autoValueAt(L, 17) === 0.3 && autoValueAt(L, 21) === 0.3 && autoValueAt(L, 40) === 0.3 || 'values';
  });

  check('what can be moved: a number knob, an instrument\'s volume and pan, its own effect, a mixer strip, a slot effect; not a choice, and nothing that is not there', () => {
    const s = base(defs);
    const T = (/** @type {any} */ t) => autoTravel(s, defs, /** @type {any} */ (cleanTarget(t)));
    const ok = !!cutoff && !!T({ kind: 'param', id: 'a', param: cutoff.id }) && !T({ kind: 'param', id: 'a', param: choice ? choice.id : 'x' }) &&
      T({ kind: 'track', id: 'a', param: 'volume' }).curve === 'gain' && T({ kind: 'mix', id: '0', param: 'pan' }).min === -1 &&
      !!T({ kind: 'fx', id: 'a', sub: 'fa', param: 'time' }) && !!T({ kind: 'slot', id: 'sx', param: 'feedback' }) &&
      !T({ kind: 'param', id: 'gone', param: cutoff.id }) && !T({ kind: 'slot', id: 'nope', param: 'time' }) && !T({ kind: 'fx', id: 'a', sub: 'fa', param: 'sync' });
    const shapes = cleanTarget({ kind: 'mix', id: '17x', param: 'volume' }) === null && cleanTarget({ kind: 'track', id: 'a', param: 'mute' }) === null &&
      cleanTarget({ kind: 'fx', id: 'a', param: 'time' }) === null && cleanTarget({ kind: 'tempo', id: 'a', param: 'bpm' }) === null && cleanTarget({ kind: 'param', id: 'a', sub: 'x', param: 'y' }) === null;
    return ok && shapes && autoSongValue(s, /** @type {any} */ ({ kind: 'slot', id: 'sx', sub: '', param: 'time' })) === s.mixer[2].slots[0].params.time || [ok, shapes].join();
  });

  check('the edits: a clip and its blocks, points added, moved and removed, renamed, resized; every undo gives back the exact song; clip ids and pattern ids never meet', () => {
    const s = base(defs);
    const h0 = hashSong(s);
    const target = { kind: 'track', id: 'a', sub: '', param: 'volume' };
    const undos = [];
    const step = (/** @type {any} */ e) => { const u = applyEdit(s, e, defs); if (!u) throw new Error('refused ' + e.op); undos.push(u); };
    step({ op: 'autoAdd', auto: { id: 'k', name: 'Vol', lengthSteps: 32, target, points: { p0: { id: 'p0', tick: 0, value: 0.5 } } } });
    step({ op: 'placeAdd', placement: { id: 'b', patternId: 'k', lane: 2, startStep: 4 } });
    if (s.placements.b.lengthSteps !== 32) return 'block length ' + s.placements.b.lengthSteps;
    step({ op: 'autoPointAdd', autoId: 'k', point: { id: 'p1', tick: 300, value: 7, tension: 3 } });
    if (s.autos.k.points.p1.value !== 1 || s.autos.k.points.p1.tension !== 1) return 'not clamped';
    step({ op: 'autoPointSet', autoId: 'k', pointId: 'p1', changes: { tick: 100, value: 0.25 } });
    step({ op: 'autoSet', autoId: 'k', key: 'lengthSteps', value: 64 });
    step({ op: 'autoSet', autoId: 'k', key: 'name', value: 'Swell' });
    step({ op: 'autoPointRemove', autoId: 'k', pointId: 'p0' });
    const mid = hashSong(s);
    step({ op: 'autoRemove', autoId: 'k' });
    if (s.autos.k || s.placements.b) return 'remove left something';
    applyEdit(s, undos.pop(), defs);
    if (hashSong(s) !== mid || !s.placements.b) return 'restore differs';
    const refused = [
      { op: 'autoAdd', auto: { id: 'p', target } }, { op: 'patternAdd', pattern: createPattern('k') }, { op: 'autoAdd', auto: { id: 'k', target } },
      { op: 'autoAdd', auto: { id: 'q', target: { kind: 'param', id: 'a' } } }, { op: 'placeSet', placementId: 'b', changes: { patternId: 'p' } },
      { op: 'autoPointAdd', autoId: 'k', point: { id: 'p1', tick: 0, value: 0 } }, { op: 'autoPointSet', autoId: 'k', pointId: 'p1', changes: { value: 'up' } },
      { op: 'autoSet', autoId: 'k', key: 'target', value: target }, { op: 'patternDup', patternId: 'p', newId: 'k' },
    ];
    for (const e of refused) if (applyEdit(s, /** @type {any} */ (e), defs) !== null) return 'taken: ' + JSON.stringify(e);
    while (undos.length) applyEdit(s, undos.pop(), defs);
    return hashSong(s) === h0 || 'undo all differs';
  });

  check('a block may be pointed at another clip, never at a pattern (and a pattern\'s block never at a clip)', () => {
    const s = base(defs);
    const target = { kind: 'track', id: 'a', sub: '', param: 'pan' };
    applyEdit(s, { op: 'autoAdd', auto: { id: 'k1', target } }, defs);
    applyEdit(s, { op: 'autoAdd', auto: { id: 'k2', target } }, defs);
    applyEdit(s, { op: 'placeAdd', placement: { id: 'b', patternId: 'k1', lane: 0, startStep: 0 } }, defs);
    applyEdit(s, { op: 'placeAdd', placement: { id: 'c', patternId: 'p', lane: 1, startStep: 0 } }, defs);
    const u = applyEdit(s, { op: 'placeSet', placementId: 'b', changes: { patternId: 'k2' } }, defs);
    return !!u && s.placements.b.patternId === 'k2' && applyEdit(s, { op: 'placeSet', placementId: 'b', changes: { patternId: 'p' } }, defs) === null &&
      applyEdit(s, { op: 'placeSet', placementId: 'c', changes: { patternId: 'k1' } }, defs) === null || 'pointing';
  });

  check('the most points a clip may have holds (limits.maxAutoPoints); the most clips a song may have holds (limits.maxAutoClips)', () => {
    const s = base(defs);
    const target = { kind: 'track', id: 'a', sub: '', param: 'pan' };
    applyEdit(s, { op: 'autoAdd', auto: { id: 'k', target } }, defs);
    for (let i = 0; i < defs.limits.maxAutoPoints; i++) if (!applyEdit(s, { op: 'autoPointAdd', autoId: 'k', point: { id: 'p' + i, tick: i, value: 0.5 } }, defs)) return 'point ' + i + ' refused';
    if (applyEdit(s, { op: 'autoPointAdd', autoId: 'k', point: { id: 'more', tick: 0, value: 0 } }, defs) !== null) return 'one point too many taken';
    for (let i = 1; i < defs.limits.maxAutoClips; i++) if (!applyEdit(s, { op: 'autoAdd', auto: { id: 'c' + i, target } }, defs)) return 'clip ' + i + ' refused';
    return applyEdit(s, { op: 'autoAdd', auto: { id: 'last', target } }, defs) === null || 'one clip too many taken';
  });

  check('cleanSong keeps every clip, point and block exactly; a clip that is not shaped like one is left out with its blocks; a bad point is left out', () => {
    const s = base(defs);
    applyEdit(s, { op: 'autoAdd', auto: { id: 'k', name: 'N', color: 4, lengthSteps: 20, target: { kind: 'slot', id: 'sx', sub: '', param: 'time' },
      points: { p0: { id: 'p0', tick: 3, value: 0.1, tension: -0.5 }, p1: { id: 'p1', tick: 90, value: 0.9 } } } }, defs);
    applyEdit(s, { op: 'placeAdd', placement: { id: 'b', patternId: 'k', lane: 2, startStep: 4, lengthSteps: 50, offsetSteps: 2, name: 'B', color: 1 } }, defs);
    const kept = cleanSong(clone(s), defs);
    if (!kept || hashSong(kept) !== hashSong(s)) return 'clean changed the song';
    const raw = clone(s);
    raw.autos.bad = { id: 'bad', target: { kind: 'tempo', id: 'x', param: 'bpm' } };
    raw.placements.bb = { id: 'bb', patternId: 'bad', lane: 0, startStep: 0, lengthSteps: 4 };
    raw.autos.k.points.p2 = { id: 'p2', tick: 'soon', value: 0.5 };
    raw.autos.k.points.p3 = 7;
    const out = cleanSong(raw, defs);
    return !!out && !out.autos.bad && !out.placements.bb && Object.keys(out.autos.k.points).join() === 'p0,p1' && out.placements.b.patternId === 'k' || JSON.stringify(out && out.autos);
  });

  check('the song the screens show: the moved controls have their values, the song itself is untouched, and what is not moved is the same object', () => {
    const s = base(defs);
    const before = hashSong(s);
    const p = cutoff ? cutoff.id : 'x';
    const shown = shownSong(s, [
      { target: /** @type {any} */ ({ kind: 'param', id: 'a', sub: '', param: p }), value: 1234 },
      { target: /** @type {any} */ ({ kind: 'track', id: 'a', sub: '', param: 'pan' }), value: -0.5 },
      { target: /** @type {any} */ ({ kind: 'fx', id: 'a', sub: 'fa', param: 'time' }), value: 99 },
      { target: /** @type {any} */ ({ kind: 'mix', id: '2', sub: '', param: 'volume' }), value: 0.25 },
      { target: /** @type {any} */ ({ kind: 'slot', id: 'sx', sub: '', param: 'time' }), value: 77 },
    ]);
    return hashSong(s) === before && shown.tracks.a.params[p] === 1234 && shown.tracks.a.pan === -0.5 && shown.tracks.a.effects[0].params.time === 99 &&
      shown.mixer[2].volume === 0.25 && shown.mixer[2].slots[0].params.time === 77 && shown.patterns === s.patterns && shown.mixer[1] === s.mixer[1] &&
      shownSong(s, []) === s && s.tracks.a.pan === 0 || 'shown';
  });

  check('the store\'s new ids never meet a clip\'s or a point\'s id of an opened song', () => {
    const s = base(defs);
    applyEdit(s, { op: 'autoAdd', auto: { id: 'h-40', target: { kind: 'track', id: 'a', sub: '', param: 'pan' }, points: { 'h-77': { id: 'h-77', tick: 0, value: 0 } } } }, defs);
    const store = createStore({ song: s, defs, playerTag: 'h' });
    store.replace(clone(s));
    const id = store.newId();
    return Number(id.slice(2)) > 77 || id;
  });
  return list;
}
