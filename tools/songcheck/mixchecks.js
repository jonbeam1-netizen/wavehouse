// Song checks for the mixer and effects round, run with the game's real data files (the other
// song checks use a small fixture). No view, no sound.
//   - the effect data: every type has a mix and a short name, and every setting added after
//     play-test 0.001 has a default that changes nothing,
//   - an old effect (without those settings) opens as a complete one,
//   - the compressor's link is an edit like the pump's,
//   - what the mixer's actions do to the song (appMixer.js, driven without a screen): solo alone,
//     Ctrl solo, solo off, the mute and solo keys, renaming and moving a strip, effect on/off,
//     duplicate, copy and paste, copy to a track, moving an effect to another track, and that each
//     is one undo step.

import { createSong, createTrack, createEffect, createPattern, FORMAT, slotEffects } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { hashSong } from '../../song/hash.js';
import { createStore } from '../../song/store.js';
import { cleanSong } from '../../song/validate.js';
import { createUiState, closePopovers } from '../../uiState.js';
import { createMixerActions } from '../../appMixer.js';
import * as A from '../../input/actions.js';

/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('./checks.js').CheckResult} CheckResult */

const GROUP = '12. Mixer and effects (with the game\'s real effect data)';

/** The settings added after play-test 0.001, with the value that changes nothing. */
const ADDED = {
  eq: { lowWidth: 1, highWidth: 1, mix: 1 },
  pump: { mix: 1 },
  compressor: { knee: 6 },
  reverb: { lowCut: 20, highCut: 20000 },
  utility: { mono: 0, invertL: 0, invertR: 0, swap: 0, mix: 1 },
};

/**
 * A song with three tracks (a, b, c) and a store on it, plus the mixer's actions wired to it.
 * @param {Defs} defs
 * @returns {{store: any, ui: any, act: (type: string, fields?: Object) => boolean, selected: string[]}}
 */
function rig(defs) {
  const song = createSong(defs);
  ['a', 'b', 'c'].forEach((id, i) => {
    if (applyEdit(song, { op: 'trackAdd', track: createTrack(defs, i === 1 ? 'drums' : 'synth', id, 'Track ' + id.toUpperCase(), i) }, defs) === null) throw new Error('trackAdd refused');
  });
  const store = createStore({ song, defs, playerTag: 'x' });
  const ui = createUiState();
  ui.selectedTrack = 'a';
  /** @type {string[]} */
  const selected = [];
  const mixer = createMixerActions({ defs, store, ui, redraw: () => {}, select: (id) => { ui.selectedTrack = id; selected.push(id); } });
  return { store, ui, selected, mix: mixer, act: (type, fields) => mixer.handle(type, Object.assign({ type }, fields || {})) };
}

/**
 * A click on a track's solo button, as the input layer reports it.
 * @param {string} id
 * @param {boolean} now    what the button shows now
 * @param {boolean} ctrl
 * @returns {Object}
 */
function soloClick(id, now, ctrl) {
  return { target: { scope: 'track:' + id, param: 'solo' }, value: now ? 0 : 1, phase: 'end', gesture: 'g', via: 'click', mods: { ctrl, shift: false, alt: false } };
}

/**
 * @param {any} song
 * @returns {string} the soloed tracks, e.g. 'ac'
 */
function solos(song) {
  return song.trackOrder.filter((/** @type {string} */ id) => song.tracks[id].solo).join('');
}

/**
 * @param {Defs} defs   built from the game's data files
 * @returns {CheckResult[]}
 */
export function runMixChecks(defs) {
  /** @type {CheckResult[]} */
  const list = [];
  /**
   * @param {string} name
   * @param {() => boolean|string} fn   true passes; a string is the detail of a failure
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
  const types = defs.effects.types;

  // ---- the data
  check('every effect type has a mix and a short name for the mixer strip', () => {
    const bad = Object.keys(types).filter((t) => !types[t].byId.mix || !types[t].short || types[t].short.length > 7);
    return bad.length === 0 || 'missing: ' + bad.join(', ');
  });
  check('every setting added after play-test 0.001 has the default that changes nothing', () => {
    /** @type {string[]} */
    const bad = [];
    for (const [type, added] of Object.entries(ADDED)) {
      for (const [id, want] of Object.entries(added)) {
        const def = types[type] && types[type].byId[id];
        if (!def || def.default !== want) bad.push(type + '.' + id + ' = ' + (def ? def.default : 'missing') + ', want ' + want);
      }
    }
    return bad.length === 0 || bad.join('; ');
  });
  check('the reverb\'s cuts rest at the ends of their range (where the engine skips them)', () => {
    const r = types.reverb.byId;
    return r.lowCut.default === r.lowCut.min && r.highCut.default === r.highCut.max;
  });

  // ---- old effects
  check('effects saved without the added settings (and without a link) open complete, the same as with the defaults written out', () => {
    // A song of today's format whose effects were written before those settings existed.
    /** @type {any} */
    const raw = { format: FORMAT, name: 'Old', bpm: 120, swing: 0, trackOrder: ['a'], tracks: { a: { id: 'a', name: 'A', kind: 'synth', color: 0, volume: 0.8, pan: 0, mute: false, solo: false, swing: 1, params: {}, mods: [], lfos: [], padNames: {}, effects: [] } }, patternOrder: [], patterns: {}, placements: {}, markers: {} };
    const full = JSON.parse(JSON.stringify(raw));
    let n = 0;
    for (const type of Object.keys(ADDED)) {
      const fx = createEffect(defs, type, 'f' + n++);
      if (!fx) return 'no type ' + type;
      const old = JSON.parse(JSON.stringify(fx));
      for (const id of Object.keys(/** @type {any} */ (ADDED)[type])) delete old.params[id];
      delete old.link;
      raw.tracks.a.effects.push(old);
      full.tracks.a.effects.push(fx);
    }
    const a = cleanSong(raw, defs);
    const b = cleanSong(full, defs);
    if (!a || !b) return 'cleanSong gave null';
    const missing = a.tracks.a.effects.filter((fx) => types[fx.type].params.some((d) => typeof fx.params[d.id] !== 'number'));
    return (missing.length === 0 && a.tracks.a.effects.length === n && hashSong(a) === hashSong(b)) || 'missing params on ' + missing.map((f) => f.type).join(', ') + '; hashes ' + hashSong(a) + ' ' + hashSong(b);
  });

  // ---- the compressor's link and knee, as edits
  check('compressor: "listen to" another track is an fxSet link, undone like any edit; its own track is refused', () => {
    const { store } = rig(defs);
    const fx = createEffect(defs, 'compressor', 'c1');
    if (!store.request({ op: 'fxAdd', trackId: 'a', fx })) return 'fxAdd refused';
    if (store.request({ op: 'fxSet', trackId: 'a', fxId: 'c1', key: 'link', value: 'a' })) return 'a link to its own track was taken';
    if (!store.request({ op: 'fxSet', trackId: 'a', fxId: 'c1', key: 'link', value: 'b' })) return 'link refused';
    const linked = store.song.tracks.a.effects[0].link === 'b';
    store.undo();
    return linked && store.song.tracks.a.effects[0].link === '';
  });
  check('compressor: removing the track it listens to clears the link, undo brings both back', () => {
    const { store } = rig(defs);
    const fx = createEffect(defs, 'compressor', 'c1');
    if (!fx) return 'no compressor';
    fx.link = 'b';
    store.request({ op: 'fxAdd', trackId: 'a', fx });
    store.request({ op: 'trackRemove', trackId: 'b' });
    const cleared = store.song.tracks.a.effects[0].link === '';
    store.undo();
    return cleared && store.song.tracks.a.effects[0].link === 'b' && !!store.song.tracks.b;
  });
  check('compressor: the knee is clamped to its range', () => {
    const { store } = rig(defs);
    store.request({ op: 'fxAdd', trackId: 'a', fx: createEffect(defs, 'compressor', 'c1') });
    store.request({ op: 'fxSet', trackId: 'a', fxId: 'c1', key: 'knee', value: 99 });
    return store.song.tracks.a.effects[0].params.knee === types.compressor.byId.knee.max;
  });

  // ---- with the game's own limits: lanes, and tracks leaving shared patterns
  check('the game\'s own limits: the playlist has 32 lanes; a block on lane 31 stays, lane 40 is clamped to it', () => {
    const { store } = rig(defs);
    if (defs.limits.maxLanes !== 32) return 'maxLanes is ' + defs.limits.maxLanes;
    if (!store.request({ op: 'patternAdd', pattern: createPattern('p1') })) return 'patternAdd refused';
    if (!store.request({ op: 'placeAdd', placement: { id: 'l1', patternId: 'p1', lane: 31, startStep: 0 } })) return 'lane 31 refused';
    if (!store.request({ op: 'placeAdd', placement: { id: 'l2', patternId: 'p1', lane: 40, startStep: 0 } })) return 'lane 40 refused';
    if (store.request({ op: 'placeAdd', placement: { id: 'l3', patternId: 'p1', startStep: 0 } })) return 'a block without a lane was taken';
    return (store.song.placements.l1.lane === 31 && store.song.placements.l2.lane === 31) || 'lanes ' + store.song.placements.l1.lane + ', ' + store.song.placements.l2.lane;
  });
  check('removing a track that other tracks listen to, from a pattern it shares: the pattern and its block stay, the links clear, and one undo brings all of it back', () => {
    const { store } = rig(defs);
    const comp = createEffect(defs, 'compressor', 'c1');
    const pump = createEffect(defs, 'pump', 'p1');
    if (!comp || !pump) return 'no compressor or pump';
    comp.link = 'b';
    pump.link = 'b';
    store.request({ op: 'fxAdd', trackId: 'a', fx: comp });
    store.request({ op: 'fxAdd', trackId: 'c', fx: pump });
    store.request({ op: 'patternAdd', pattern: createPattern('p1', 'Groove', 16, 3) });
    store.request({ op: 'noteAdd', patternId: 'p1', trackId: 'a', note: { id: 'n1', start: 0, length: 24, pitch: 60 } });
    store.request({ op: 'noteAdd', patternId: 'p1', trackId: 'b', note: { id: 'n1', start: 0, length: 6, pitch: 36 } });
    store.request({ op: 'placeAdd', placement: { id: 'l1', patternId: 'p1', lane: 5, startStep: 0 } });
    const h0 = hashSong(store.song);
    if (!store.request({ op: 'trackRemove', trackId: 'b' })) return 'trackRemove refused';
    const s = store.song;
    const gone = !s.tracks.b && !!s.patterns.p1 && !('b' in s.patterns.p1.parts) && !!s.patterns.p1.parts.a.notes.n1 && !!s.placements.l1 &&
      s.tracks.a.effects[0].link === '' && s.tracks.c.effects[0].link === '';
    store.undo();
    const back = hashSong(store.song) === h0 && store.song.patterns.p1.parts.b.notes.n1.pitch === 36 && store.song.tracks.a.effects[0].link === 'b' && store.song.tracks.c.effects[0].link === 'b';
    const clean = cleanSong(JSON.parse(JSON.stringify(store.song)), defs);
    return (gone && back && clean !== null && hashSong(clean) === h0) || 'gone ' + gone + ', back ' + back;
  });

  // ---- solo and mute
  check('a click on S solos that track alone; a click on the lit S takes it out', () => {
    const { store, act } = rig(defs);
    if (!act(A.ACTION_PARAM_CHANGE, soloClick('a', false, false))) return 'the solo click was not handled';
    if (solos(store.song) !== 'a') return 'after a: ' + solos(store.song);
    act(A.ACTION_PARAM_CHANGE, soloClick('c', false, false));
    if (solos(store.song) !== 'c') return 'after c: ' + solos(store.song);
    act(A.ACTION_PARAM_CHANGE, soloClick('c', true, false));
    return solos(store.song) === '' || 'after c again: ' + solos(store.song);
  });
  check('Ctrl + click on S adds a track to the solos, and takes one out, leaving the others', () => {
    const { store, act } = rig(defs);
    act(A.ACTION_PARAM_CHANGE, soloClick('a', false, false));
    act(A.ACTION_PARAM_CHANGE, soloClick('b', false, true));
    act(A.ACTION_PARAM_CHANGE, soloClick('c', false, true));
    if (solos(store.song) !== 'abc') return 'after adding: ' + solos(store.song);
    act(A.ACTION_PARAM_CHANGE, soloClick('b', true, true));
    return solos(store.song) === 'ac' || 'after taking b out: ' + solos(store.song);
  });
  check('soloing one track alone while two others are soloed is one undo step', () => {
    const { store, act } = rig(defs);
    act(A.ACTION_PARAM_CHANGE, soloClick('a', false, false));
    act(A.ACTION_PARAM_CHANGE, soloClick('b', false, true));
    act(A.ACTION_PARAM_CHANGE, soloClick('c', false, false));
    const alone = solos(store.song) === 'c';
    store.undo();
    return (alone && solos(store.song) === 'ab') || 'alone ' + alone + ', after undo ' + solos(store.song);
  });
  check('"Solo off" clears every solo in one undo step', () => {
    const { store, act } = rig(defs);
    act(A.ACTION_PARAM_CHANGE, soloClick('a', false, false));
    act(A.ACTION_PARAM_CHANGE, soloClick('c', false, true));
    act(A.ACTION_SOLO_CLEAR);
    const none = solos(store.song) === '';
    store.undo();
    return (none && solos(store.song) === 'ac') || 'none ' + none + ', after undo ' + solos(store.song);
  });
  check('other clicks on a control are not taken by the mixer (they go on to app.js)', () => {
    const { act } = rig(defs);
    const mute = { target: { scope: 'track:a', param: 'mute' }, value: 1, phase: 'end', gesture: 'g', via: 'click' };
    const drag = { target: { scope: 'track:a', param: 'volume' }, value: 0.5, phase: 'move', gesture: 'g', via: 'drag' };
    return act(A.ACTION_PARAM_CHANGE, mute) === false && act(A.ACTION_PARAM_CHANGE, drag) === false;
  });
  check('the keys act on the picked track: mute, solo alone, add to the solos', () => {
    const { store, ui, act } = rig(defs);
    ui.selectedTrack = 'b';
    act(A.ACTION_MUTE_PICKED);
    if (!store.song.tracks.b.mute) return 'not muted';
    act(A.ACTION_MUTE_PICKED);
    act(A.ACTION_SOLO_PICKED);
    ui.selectedTrack = 'c';
    act(A.ACTION_SOLO_ADD_PICKED);
    if (solos(store.song) !== 'bc') return 'after add: ' + solos(store.song);
    act(A.ACTION_SOLO_PICKED);
    return (solos(store.song) === 'b' && !store.song.tracks.b.mute) || 'after solo on a lit one: ' + solos(store.song);
  });

  // ---- strips
  check('a strip can be renamed (only while its field is open) and moved; the track list follows', () => {
    const { store, ui, act } = rig(defs);
    act(A.ACTION_STRIP_RENAME, { id: 'a', value: 'Sneaky' });
    if (store.song.tracks.a.name === 'Sneaky') return 'renamed without the field being open';
    act(A.ACTION_STRIP_RENAME_START, { id: 'a' });
    if (ui.stripRenaming !== 'a') return 'the field did not open';
    act(A.ACTION_STRIP_RENAME, { id: 'a', value: '  Bass  ' });
    if (store.song.tracks.a.name !== 'Bass' || ui.stripRenaming !== '') return 'name ' + store.song.tracks.a.name;
    act(A.ACTION_STRIP_MOVE, { id: 'a', dir: '1' });
    if (store.song.trackOrder.join('') !== 'bac') return 'after move right: ' + store.song.trackOrder.join('');
    act(A.ACTION_ITEM_DROP, { group: 'strips', id: 'c', index: 0 });
    if (store.song.trackOrder.join('') !== 'cba') return 'after the drag: ' + store.song.trackOrder.join('');
    act(A.ACTION_STRIP_MOVE, { id: 'c', dir: '-1' });
    store.undo();
    return store.song.trackOrder.join('') === 'bac' || 'after undo: ' + store.song.trackOrder.join('');
  });
  check('picking a strip picks its track; the master strip lets go when a track is picked elsewhere', () => {
    const { ui, act, selected } = rig(defs);
    act(A.ACTION_STRIP_SELECT, { id: 'c' });
    if (ui.mixerSel !== 'c' || selected.join() !== 'c') return 'strip c: ' + ui.mixerSel + ' ' + selected.join();
    act(A.ACTION_STRIP_SELECT, { id: 'master' });
    if (ui.mixerSel !== 'master') return 'master not picked';
    const passedOn = act(A.ACTION_TRACK_SELECT, { id: 'a' }) === false;
    return passedOn && ui.mixerSel === '';
  });
  check('Escape (closePopovers) closes a strip\'s menu, its name field and an effect\'s menu', () => {
    const { ui, act } = rig(defs);
    act(A.ACTION_STRIP_MENU, { id: 'a' });
    const opened = ui.stripMenu === 'a';
    act(A.ACTION_FX_MENU, { chain: 'a', id: 'x' });
    const any = closePopovers(ui);
    return opened && any && ui.stripMenu === '' && ui.fxMenu === null && ui.stripRenaming === '';
  });

  // ---- effects
  check('an effect\'s name on a strip switches it on and off', () => {
    const { store, act } = rig(defs);
    store.request({ op: 'fxAdd', trackId: 'a', fx: createEffect(defs, 'reverb', 'r1') });
    act(A.ACTION_FX_TOGGLE, { chain: 'a', id: 'r1' });
    const off = store.song.tracks.a.effects[0].on === false;
    act(A.ACTION_FX_TOGGLE, { chain: 'a', id: 'r1' });
    return off && store.song.tracks.a.effects[0].on === true;
  });
  check('duplicate: a copy right after it, same settings, a new id, one undo step', () => {
    const { store, act } = rig(defs);
    store.request({ op: 'fxAdd', trackId: 'a', fx: createEffect(defs, 'eq', 'e1') });
    store.request({ op: 'fxAdd', trackId: 'a', fx: createEffect(defs, 'reverb', 'r1') });
    store.request({ op: 'fxSet', trackId: 'a', fxId: 'e1', key: 'midGain', value: 7 });
    act(A.ACTION_FX_TOOL, { tool: 'duplicate', chain: 'a', id: 'e1' });
    const fx = store.song.tracks.a.effects;
    const ok = fx.length === 3 && fx[1].type === 'eq' && fx[1].id !== 'e1' && fx[1].params.midGain === 7 && fx[2].id === 'r1';
    store.undo();
    return (ok && store.song.tracks.a.effects.length === 2) || fx.map((f) => f.type).join();
  });
  check('copy and paste: after the effect whose menu asked, or at the end of another chain', () => {
    const { store, ui, act } = rig(defs);
    store.request({ op: 'fxAdd', trackId: 'a', fx: createEffect(defs, 'delay', 'd1') });
    store.request({ op: 'fxAdd', trackId: 'a', fx: createEffect(defs, 'utility', 'u1') });
    store.request({ op: 'fxSet', trackId: 'a', fxId: 'd1', key: 'feedback', value: 0.7 });
    act(A.ACTION_FX_TOOL, { tool: 'copy', chain: 'a', id: 'd1' });
    if (!ui.fxClip || ui.fxClip.name !== 'Delay') return 'nothing was remembered';
    act(A.ACTION_FX_TOOL, { tool: 'paste', chain: 'a', id: 'd1' });
    act(A.ACTION_FX_TOOL, { tool: 'paste', chain: 'master' });
    const a = store.song.tracks.a.effects;
    // The master's effects are its mixer slots (song format 5): the paste lands in the first empty one.
    const m = slotEffects(store.song.mixer[0]);
    return (a.map((f) => f.type).join() === 'delay,delay,utility' && a[1].params.feedback === 0.7 && m.length === 1 && m[0].params.feedback === 0.7 && m[0].id !== a[1].id && store.song.mixer[0].slots[0] === m[0] && m[0].mix === 1) || a.map((f) => f.type).join() + ' | ' + m.length;
  });
  check('copy to a track: a link the new home cannot have (to itself) is left out', () => {
    const { store, act } = rig(defs);
    const pump = createEffect(defs, 'pump', 'p1');
    if (!pump) return 'no pump';
    pump.link = 'b';
    store.request({ op: 'fxAdd', trackId: 'a', fx: pump });
    act(A.ACTION_FX_TOOL, { tool: 'copyTo', chain: 'a', id: 'p1', to: 'b' });
    act(A.ACTION_FX_TOOL, { tool: 'copyTo', chain: 'a', id: 'p1', to: 'c' });
    return (store.song.tracks.b.effects[0].link === '' && store.song.tracks.c.effects[0].link === 'b' && store.song.tracks.a.effects.length === 1) || JSON.stringify([store.song.tracks.b.effects, store.song.tracks.c.effects].map((l) => l.map((f) => f.link)));
  });
  check('an effect dropped on another strip moves there in one undo step; with Ctrl it is copied', () => {
    const { store, act } = rig(defs);
    store.request({ op: 'fxAdd', trackId: 'a', fx: createEffect(defs, 'distortion', 'x1') });
    store.request({ op: 'fxSet', trackId: 'a', fxId: 'x1', key: 'drive', value: 0.9 });
    act(A.ACTION_ITEM_DROP, { group: 'fx:a', id: 'x1', index: -1, zone: 'c', copy: false });
    const moved = store.song.tracks.a.effects.length === 0 && store.song.tracks.c.effects.length === 1 && store.song.tracks.c.effects[0].params.drive === 0.9;
    store.undo();
    const back = store.song.tracks.a.effects.length === 1 && store.song.tracks.a.effects[0].id === 'x1' && store.song.tracks.c.effects.length === 0;
    act(A.ACTION_ITEM_DROP, { group: 'fx:a', id: 'x1', index: -1, zone: 'master', copy: true });
    const copied = store.song.tracks.a.effects.length === 1 && slotEffects(store.song.mixer[0]).length === 1;
    return (moved && back && copied) || 'moved ' + moved + ', back ' + back + ', copied ' + copied;
  });
  check('stage 2a: the master strip\'s rack works on the master\'s mixer slots (add, switch, knob, reorder, remove; each one undo step)', () => {
    const { store, act, mix } = rig(defs);
    act(A.ACTION_FX_ADD, { chain: 'master', kind: 'eq' });
    act(A.ACTION_FX_ADD, { chain: 'master', kind: 'reverb' });
    const slots = store.song.mixer[0].slots;
    if (!slots[0] || slots[0].type !== 'eq' || !slots[1] || slots[1].type !== 'reverb') return 'add: ' + slots.map((f) => (f ? f.type : '-')).join();
    const eq = slots[0].id;
    const rev = slots[1].id;
    act(A.ACTION_FX_TOGGLE, { chain: 'master', id: eq });
    if (store.song.mixer[0].slots[0].on !== false) return 'toggle';
    const knob = mix.fxEdit('fx:master:' + rev, 'mix', 0.5);
    if (!knob || knob.op !== 'mixFxParam' || !store.request(knob) || store.song.mixer[0].slots[1].params.mix !== 0.5) return 'knob ' + JSON.stringify(knob);
    act(A.ACTION_ITEM_DROP, { group: 'fx:master', id: rev, index: 0 });
    if (store.song.mixer[0].slots[0].id !== rev || store.song.mixer[0].slots[1].id !== eq) return 'reorder';
    store.undo();
    if (store.song.mixer[0].slots[0].id !== eq) return 'reorder undo';
    act(A.ACTION_FX_REMOVE, { chain: 'master', id: eq });
    if (store.song.mixer[0].slots[0] !== null || store.song.mixer[0].slots[1].id !== rev) return 'remove';
    store.undo();
    return store.song.mixer[0].slots[0].id === eq;
  });
  check('a full chain takes no more: duplicate, paste and a drop leave everything as it was', () => {
    const { store, act } = rig(defs);
    const max = defs.limits.maxEffects;
    for (let i = 0; i < max; i++) store.request({ op: 'fxAdd', trackId: 'a', fx: createEffect(defs, 'utility', 'u' + i) });
    store.request({ op: 'fxAdd', trackId: 'b', fx: createEffect(defs, 'eq', 'e1') });
    const before = hashSong(store.song);
    act(A.ACTION_FX_TOOL, { tool: 'duplicate', chain: 'a', id: 'u0' });
    act(A.ACTION_FX_TOOL, { tool: 'copy', chain: 'a', id: 'u0' });
    act(A.ACTION_FX_TOOL, { tool: 'paste', chain: 'a', id: 'u0' });
    act(A.ACTION_ITEM_DROP, { group: 'fx:b', id: 'e1', index: -1, zone: 'a', copy: false });
    act(A.ACTION_FX_TOOL, { tool: 'copyTo', chain: 'b', id: 'e1', to: 'a' });
    return hashSong(store.song) === before && store.song.tracks.b.effects.length === 1;
  });
  check('dragging an effect inside its rack still reorders it', () => {
    const { store, act } = rig(defs);
    store.request({ op: 'fxAdd', trackId: 'a', fx: createEffect(defs, 'eq', 'e1') });
    store.request({ op: 'fxAdd', trackId: 'a', fx: createEffect(defs, 'reverb', 'r1') });
    act(A.ACTION_ITEM_DROP, { group: 'fx:a', id: 'r1', index: 0 });
    return store.song.tracks.a.effects.map((f) => f.id).join() === 'r1,e1';
  });
  return list;
}
