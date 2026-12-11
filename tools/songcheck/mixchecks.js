// Song checks for the mixer and effects round, run with the game's real data files (the other
// song checks use a small fixture). No view, no sound.
//   - the effect data: every type has a mix and a short name, and every setting added after
//     play-test 0.001 has a default that changes nothing,
//   - an old effect (without those settings) opens as a complete one,
//   - the compressor's link is an edit like the pump's,
//   - what the mixer's actions do to the song (appMixer.js, driven without a screen): solo alone,
//     Ctrl solo, solo off, the mute and solo keys, effect on/off, duplicate, copy and paste, copy to
//     a track, and that each is one undo step;
//   - stage 2b: the mixer tracks' strips (rename, colour, pick, mixer solo), their slots (put,
//     move, swap, menu, replace, remove, controls, a slot dropped on another strip) and an
//     instrument's mixer number (set, next free, show in mixer), each edit naming the effect by id;
//   - step 53b: routes at the foot of the strips (the arrow, its menu, the route knob).

import { createSong, createTrack, createEffect, createSlotEffect, createPattern, FORMAT } from '../../song/song.js';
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
 * This player's own soloed tracks (item 78), in the song's order.
 * @param {any} ui
 * @returns {string}
 */
function mine(ui) {
  return ['a', 'b', 'c', 'd', 'e'].filter((id) => ui.solo.tracks.has(id)).join('');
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

  // ---- solo and mute (item 78: solo is this player's own, ui.solo; never in the song, never undone)
  check('a click on S solos that track alone; a click on the lit S takes it out (this player only: the song keeps every solo off)', () => {
    const { store, ui, act } = rig(defs);
    const h0 = hashSong(store.song);
    if (!act(A.ACTION_PARAM_CHANGE, soloClick('a', false, false))) return 'the solo click was not handled';
    if (mine(ui) !== 'a') return 'after a: ' + mine(ui);
    act(A.ACTION_PARAM_CHANGE, soloClick('c', false, false));
    if (mine(ui) !== 'c') return 'after c: ' + mine(ui);
    if (solos(store.song) !== '' || hashSong(store.song) !== h0 || store.canUndo()) return 'the song changed: ' + solos(store.song);
    act(A.ACTION_PARAM_CHANGE, soloClick('c', true, false));
    return mine(ui) === '' || 'after c again: ' + mine(ui);
  });
  check('Ctrl + click on S adds a track to the solos, and takes one out, leaving the others', () => {
    const { ui, act } = rig(defs);
    act(A.ACTION_PARAM_CHANGE, soloClick('a', false, false));
    act(A.ACTION_PARAM_CHANGE, soloClick('b', false, true));
    act(A.ACTION_PARAM_CHANGE, soloClick('c', false, true));
    if (mine(ui) !== 'abc') return 'after adding: ' + mine(ui);
    act(A.ACTION_PARAM_CHANGE, soloClick('b', true, true));
    return mine(ui) === 'ac' || 'after taking b out: ' + mine(ui);
  });
  check('soloing one track alone while two others are soloed leaves only it; nothing goes in the undo list', () => {
    const { store, ui, act } = rig(defs);
    act(A.ACTION_PARAM_CHANGE, soloClick('a', false, false));
    act(A.ACTION_PARAM_CHANGE, soloClick('b', false, true));
    act(A.ACTION_PARAM_CHANGE, soloClick('c', false, false));
    return (mine(ui) === 'c' && !store.canUndo()) || 'solos ' + mine(ui) + ', undo ' + store.canUndo();
  });
  check('"Solo off" clears every solo of this player (tracks and mixer tracks), nothing to undo', () => {
    const { store, ui, act } = rig(defs);
    act(A.ACTION_PARAM_CHANGE, soloClick('a', false, false));
    act(A.ACTION_PARAM_CHANGE, soloClick('c', false, true));
    act(A.ACTION_STRIP_SOLO, { mixer: '2', mods: { ctrl: false, shift: false, alt: false } });
    act(A.ACTION_SOLO_CLEAR);
    return (mine(ui) === '' && ui.solo.mixer.size === 0 && !store.canUndo()) || 'solos ' + mine(ui) + ', mixer ' + Array.from(ui.solo.mixer).join();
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
    if (mine(ui) !== 'bc') return 'after add: ' + mine(ui);
    act(A.ACTION_SOLO_PICKED);
    return (mine(ui) === 'b' && !store.song.tracks.b.mute && solos(store.song) === '') || 'after solo on a lit one: ' + mine(ui);
  });

  // ---- strips
  check('a mixer strip can be renamed (only while its field is open) and recoloured; the master keeps its name', () => {
    const { store, ui, act } = rig(defs);
    act(A.ACTION_STRIP_RENAME, { mixer: '3', value: 'Sneaky' });
    if (store.song.mixer[3].name === 'Sneaky') return 'renamed without the field being open';
    act(A.ACTION_STRIP_RENAME_START, { mixer: '3' });
    if (ui.stripRenaming !== 3) return 'the field did not open';
    act(A.ACTION_STRIP_RENAME, { mixer: '3', value: '  Drum bus  ' });
    if (store.song.mixer[3].name !== 'Drum bus' || ui.stripRenaming !== -1) return 'name ' + store.song.mixer[3].name;
    act(A.ACTION_STRIP_RENAME_START, { mixer: '0' });
    if (ui.stripRenaming !== -1) return 'the master opened a name field';
    act(A.ACTION_STRIP_COLOR, { mixer: '3', color: '5' });
    if (store.song.mixer[3].color !== 5) return 'colour ' + store.song.mixer[3].color;
    store.undo();
    return (store.song.mixer[3].color === -1 && store.song.mixer[3].name === 'Drum bus') || 'after undo: ' + store.song.mixer[3].color;
  });
  check('picking a strip picks that mixer track and forgets the picked slot; a track picked elsewhere is passed on; a mixer solo clears with "Solo off"', () => {
    const { store, ui, act } = rig(defs);
    act(A.ACTION_STRIP_SELECT, { mixer: '4' });
    if (ui.mixerSel !== 4) return 'strip 4: ' + ui.mixerSel;
    ui.mixerSlot = 2;
    act(A.ACTION_STRIP_SELECT, { mixer: '0' });
    if (ui.mixerSel !== 0 || ui.mixerSlot !== -1) return 'master: ' + ui.mixerSel + ' slot ' + ui.mixerSlot;
    const passedOn = act(A.ACTION_TRACK_SELECT, { id: 'a' }) === false;
    act(A.ACTION_PARAM_CHANGE, { target: { scope: 'mix:2', param: 'solo' }, value: 1, phase: 'end', gesture: 'g', via: 'click', mods: { ctrl: false, shift: false, alt: false } });
    act(A.ACTION_PARAM_CHANGE, { target: { scope: 'mix:5', param: 'solo' }, value: 1, phase: 'end', gesture: 'g', via: 'click', mods: { ctrl: true, shift: false, alt: false } });
    act(A.ACTION_PARAM_CHANGE, soloClick('a', false, false));
    const both = ui.solo.mixer.has(2) && ui.solo.mixer.has(5) && ui.solo.tracks.has('a') && !store.song.mixer.some((m) => m.solo);
    act(A.ACTION_SOLO_CLEAR);
    const none = ui.solo.mixer.size === 0 && mine(ui) === '';
    return (passedOn && both && none) || 'passed on ' + passedOn + ', both ' + both + ', none ' + none;
  });
  check('a strip\'s light: a click mutes and unmutes; a right click (or Ctrl + click) solos alone and takes it out again; Shift adds to the solos; the master\'s light only mutes', () => {
    const { store, ui, act } = rig(defs);
    const plain = { ctrl: false, shift: false, alt: false };
    const mixSolos = () => store.song.mixer.map((m, i) => (ui.solo.mixer.has(i) ? String(i) : '')).join('');
    act(A.ACTION_STRIP_LIGHT, { mixer: '3', mods: plain });
    if (!store.song.mixer[3].mute) return 'a click did not mute';
    act(A.ACTION_STRIP_LIGHT, { mixer: '3', mods: plain });
    if (store.song.mixer[3].mute) return 'a second click did not unmute';
    act(A.ACTION_STRIP_SOLO, { mixer: '2', mods: plain });
    act(A.ACTION_STRIP_LIGHT, { mixer: '5', mods: { ctrl: true, shift: false, alt: false } });
    if (mixSolos() !== '5') return 'Ctrl + click did not solo 5 alone: ' + mixSolos();
    act(A.ACTION_STRIP_SOLO, { mixer: '2', mods: { ctrl: false, shift: true, alt: false } });
    act(A.ACTION_STRIP_LIGHT, { mixer: '7', mods: { ctrl: true, shift: true, alt: false } });
    if (mixSolos() !== '257') return 'Shift did not add to the solos: ' + mixSolos();
    act(A.ACTION_STRIP_SOLO, { mixer: '5', mods: plain });
    if (mixSolos() !== '27') return 'a right click on a soloed one did not take it out: ' + mixSolos();
    act(A.ACTION_STRIP_SOLO, { mixer: '0', mods: plain });
    act(A.ACTION_STRIP_LIGHT, { mixer: '0', mods: { ctrl: true, shift: false, alt: false } });
    return (store.song.mixer[0].mute && !ui.solo.mixer.has(0) && mixSolos() === '27' && !store.song.mixer.some((m) => m.solo)) || 'master: mute ' + store.song.mixer[0].mute + ', solos ' + mixSolos();
  });
  check('Escape (closePopovers) closes a strip\'s menu, its name field, an effect\'s menu, a slot\'s list and the mixer number\'s menu', () => {
    const { ui, act } = rig(defs);
    act(A.ACTION_STRIP_MENU, { mixer: '2' });
    const opened = ui.stripMenu === 2;
    act(A.ACTION_FX_MENU, { chain: 'a', id: 'x' });
    act(A.ACTION_SLOT_PICK, { mixer: '2', slot: '4' });
    const list = !!ui.slotPop && ui.slotPop.kind === 'types';
    act(A.ACTION_ROUTE_MENU, { track: 'a', from: 'seq' });
    const route = !!ui.routeMenu;
    const any = closePopovers(ui);
    return (opened && list && route && any && ui.stripMenu === -1 && ui.fxMenu === null && ui.stripRenaming === -1 && ui.slotPop === null && ui.routeMenu === null) || JSON.stringify({ opened, list, route, any });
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
    act(A.ACTION_FX_TOOL, { tool: 'paste', chain: 'c' });
    const a = store.song.tracks.a.effects;
    const c = store.song.tracks.c.effects;
    return (a.map((f) => f.type).join() === 'delay,delay,utility' && a[1].params.feedback === 0.7 && c.length === 1 && c[0].params.feedback === 0.7 && c[0].id !== a[1].id) || a.map((f) => f.type).join() + ' | ' + c.length;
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
  check('a slot dropped on another strip moves into its first empty slot in one undo step; with Ctrl a copy goes there (a link to its new home is left out)', () => {
    const { store, act } = rig(defs);
    const comp = createSlotEffect(defs, 'compressor', 'k1');
    if (!comp) return 'no compressor';
    comp.link = '6';
    store.request({ op: 'mixFxPut', mixer: 2, slot: 4, effect: comp });
    store.request({ op: 'mixFxPut', mixer: 6, slot: 0, effect: createSlotEffect(defs, 'eq', 'e6') });
    act(A.ACTION_ITEM_DROP, { group: 'slots:2', id: 'k1', index: -1, zone: '6', copy: true });
    const copy = store.song.mixer[6].slots[1];
    const copied = !!copy && copy.type === 'compressor' && copy.id !== 'k1' && copy.link === '' && store.song.mixer[2].slots[4] !== null;
    act(A.ACTION_ITEM_DROP, { group: 'slots:2', id: 'k1', index: -1, zone: '7', copy: false });
    const moved = store.song.mixer[2].slots[4] === null && !!store.song.mixer[7].slots[0] && store.song.mixer[7].slots[0].id === 'k1' && store.song.mixer[7].slots[0].link === '6';
    store.undo();
    const back = !!store.song.mixer[2].slots[4] && store.song.mixer[2].slots[4].id === 'k1' && store.song.mixer[7].slots[0] === null;
    return (copied && moved && back) || 'copied ' + copied + ', moved ' + moved + ', back ' + back;
  });
  check('stage 2b: slots: put into slot 8 of an empty strip, drag to slot 3, swap, move up and down, replace, remove, and its controls; each one undo step, always by fxId', () => {
    const { store, ui, act, mix } = rig(defs);
    act(A.ACTION_SLOT_PICK, { mixer: '4', slot: '7' });
    if (!ui.slotPop || ui.slotPop.kind !== 'types' || ui.slotPop.slot !== 7) return 'the list of types did not open';
    act(A.ACTION_SLOT_PUT, { kind: 'delay' });
    const slots = () => store.song.mixer[4].slots;
    const d = slots()[7];
    if (!d || d.type !== 'delay' || ui.mixerSel !== 4 || ui.mixerSlot !== 7) return 'put: ' + slots().map((f) => (f ? f.type : '-')).join();
    act(A.ACTION_ITEM_DROP, { group: 'slots:4', id: d.id, index: 2 });
    if (!slots()[2] || slots()[2].id !== d.id || slots()[7] !== null || ui.mixerSlot !== 2) return 'drag to 3';
    store.request({ op: 'mixFxPut', mixer: 4, slot: 0, effect: createSlotEffect(defs, 'eq', 'q1') });
    act(A.ACTION_ITEM_DROP, { group: 'slots:4', id: d.id, index: 0 });
    if (slots()[0].id !== d.id || slots()[2].id !== 'q1' || ui.mixerSlot !== 0) return 'swap';
    act(A.ACTION_SLOT_MENU, { mixer: '4', slot: '0' });
    act(A.ACTION_SLOT_TOOL, { tool: 'down', mixer: '4', slot: '0' });
    if (!slots()[1] || slots()[1].id !== d.id || slots()[0] !== null) return 'down';
    act(A.ACTION_SLOT_TOOL, { tool: 'up', mixer: '4', slot: '1' });
    if (!slots()[0] || slots()[0].id !== d.id) return 'up';
    // The controls: on, how much, a param, a link to another mixer track (never its own).
    const on = mix.slotEdit('slot:' + d.id, 'on', 0);
    const much = mix.slotEdit('slot:' + d.id, 'slotMix', 0.4);
    const own = mix.slotEdit('slot:' + d.id, 'mix', d.params.mix === 0.55 ? 0.45 : 0.55);
    if (!on || on.op !== 'mixFxSet' || on.fxId !== d.id || !much || much.key !== 'mix' || !own || own.op !== 'mixFxParam' || own.param !== 'mix') return 'controls ' + JSON.stringify([on, much, own]);
    store.request(much, { gesture: 'k' });
    store.request(Object.assign({}, much, { value: 0.2 }), { gesture: 'k' });
    store.undo();
    if (slots()[0].mix !== 1) return 'how much: not one undo step';
    act(A.ACTION_SLOT_TOOL, { tool: 'replace', mixer: '4', slot: '2' });
    act(A.ACTION_SLOT_PUT, { kind: 'compressor' });
    if (!slots()[2] || slots()[2].type !== 'compressor') return 'replace';
    const link = mix.slotEdit('slot:' + slots()[2].id, 'link', 3);
    if (!link || link.value !== '3' || !store.request(link)) return 'link ' + JSON.stringify(link);
    const linkOwn = mix.slotEdit('slot:' + slots()[2].id, 'link', 4);
    if (!linkOwn || linkOwn.value !== '5') return 'the list skips its own mixer track: ' + JSON.stringify(linkOwn);
    act(A.ACTION_SLOT_TOOL, { tool: 'remove', mixer: '4', slot: '0' });
    if (slots()[0] !== null) return 'remove';
    store.undo();
    return (!!slots()[0] && slots()[0].id === d.id) || 'remove undo';
  });
  check('an instrument\'s mixer number: set from its menu (the picked one takes the mixer along), "next free", show in mixer', () => {
    const { store, ui, act } = rig(defs);
    const shown = [];
    const mixer = createMixerActions({ defs, store, ui, redraw: () => {}, select: () => {}, showWindow: (id) => shown.push(id) });
    const go = (type, fields) => mixer.handle(type, Object.assign({ type }, fields || {}));
    ui.selectedTrack = 'a';
    go(A.ACTION_ROUTE_SET, { track: 'a', mixer: '3' });
    if (store.song.tracks.a.mixer !== 3 || ui.mixerSel !== 3) return 'set: ' + store.song.tracks.a.mixer + ' / ' + ui.mixerSel;
    store.request({ op: 'mixFxPut', mixer: 1, slot: 0, effect: createSlotEffect(defs, 'eq', 'f1') });
    go(A.ACTION_ROUTE_SET, { track: 'b', mixer: 'free' });
    if (store.song.tracks.b.mixer !== 2) return 'next free should skip 1 (it has an effect) and 3 (a plays there): ' + store.song.tracks.b.mixer;
    if (ui.mixerSel !== 3) return 'another instrument moved the picked strip';
    go(A.ACTION_MIX_SHOW, { track: 'b' });
    if (ui.mixerSel !== 2 || shown.join() !== 'mixer') return 'show: ' + ui.mixerSel + ' ' + shown.join();
    store.undo();
    return store.song.tracks.b.mixer === 0 || 'undo: ' + store.song.tracks.b.mixer;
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
  // ---- step 53b: routes at the foot of the strips (appMixer.js, driven without a screen)
  /** @param {any} song @param {number} n @returns {string} a track's routes, e.g. "0:1,3:0.4" */
  const routesOf = (song, n) => song.mixer[n].routes.map((/** @type {any} */ r) => r.to + ':' + r.amount).join(',');
  check('53b: the arrow adds a route from the picked track (as well as the master, at 100 %), one undo step; only from the picked track', () => {
    const { store, ui, act } = rig(defs);
    act(A.ACTION_STRIP_SELECT, { mixer: '2' });
    act(A.ACTION_STRIP_ROUTE_ADD, { from: '2', to: '5' });
    const added = routesOf(store.song, 2);
    // A stale action (the pick changed since it was drawn) does nothing.
    act(A.ACTION_STRIP_ROUTE_ADD, { from: '3', to: '6' });
    const stale = routesOf(store.song, 3);
    store.undo();
    return (added === '0:1,5:1' && stale === '0:1' && routesOf(store.song, 2) === '0:1' && ui.mixerSel === 2) || JSON.stringify({ added, stale, after: routesOf(store.song, 2) });
  });
  check('53b: a route that would close a loop is never asked for (the arrow, its menu and "only" do nothing); the master goes nowhere', () => {
    const { store, ui, act } = rig(defs);
    store.request({ op: 'mixRouteSet', mixer: 3, to: 2 });
    const before = hashSong(store.song);
    act(A.ACTION_STRIP_SELECT, { mixer: '2' });
    act(A.ACTION_STRIP_ROUTE_ADD, { from: '2', to: '3' });
    act(A.ACTION_STRIP_ROUTE_ONLY, { from: '2', to: '3' });
    act(A.ACTION_STRIP_ROUTE_MENU, { from: '2', to: '3' });
    const menu = ui.routePop;
    act(A.ACTION_STRIP_SELECT, { mixer: '0' });
    act(A.ACTION_STRIP_ROUTE_ADD, { from: '0', to: '3' });
    return (hashSong(store.song) === before && menu === null) || JSON.stringify({ changed: hashSong(store.song) !== before, menu });
  });
  check('53b: "Route to this track only" and "Remove this route" (also the last one: the track then goes nowhere), each one undo step; the menu opens, closes and closes after a line', () => {
    const { store, ui, act } = rig(defs);
    act(A.ACTION_STRIP_SELECT, { mixer: '4' });
    act(A.ACTION_STRIP_ROUTE_ADD, { from: '4', to: '1' });
    act(A.ACTION_STRIP_ROUTE_ADD, { from: '4', to: '6' });
    act(A.ACTION_STRIP_ROUTE_MENU, { from: '4', to: '6' });
    const open = !!ui.routePop && ui.routePop.to === 6;
    act(A.ACTION_STRIP_ROUTE_MENU, { from: '4', to: '6' });
    const shut = ui.routePop === null;
    act(A.ACTION_STRIP_ROUTE_MENU, { from: '4', to: '1' });
    act(A.ACTION_STRIP_ROUTE_ONLY, { from: '4', to: '1' });
    const only = routesOf(store.song, 4);
    const closed = ui.routePop === null;
    store.undo();
    const back = routesOf(store.song, 4);
    act(A.ACTION_STRIP_ROUTE_ONLY, { from: '4', to: '1' });
    act(A.ACTION_STRIP_ROUTE_REMOVE, { from: '4', to: '1' });
    const none = routesOf(store.song, 4);
    store.undo();
    const again = routesOf(store.song, 4);
    return (open && shut && closed && only === '1:1' && back === '0:1,1:1,6:1' && none === '' && again === '1:1') || JSON.stringify({ open, shut, closed, only, back, none, again });
  });
  check('53b: a route knob (scope route:<from>:<to>) sets the amount, clamped to 0..1; nothing for a route that is not there; picking another strip closes a route menu; Escape closes it', () => {
    const { store, ui, act, mix } = rig(defs);
    act(A.ACTION_STRIP_SELECT, { mixer: '2' });
    act(A.ACTION_STRIP_ROUTE_ADD, { from: '2', to: '5' });
    const e1 = mix.routeEdit('route:2:5', 'amount', 0.4);
    const e2 = mix.routeEdit('route:2:5', 'amount', -3);
    const same = mix.routeEdit('route:2:5', 'amount', 1);
    const missing = mix.routeEdit('route:2:6', 'amount', 0.5);
    if (e1) store.request(e1);
    const set = routesOf(store.song, 2);
    act(A.ACTION_STRIP_ROUTE_MENU, { from: '2', to: '5' });
    act(A.ACTION_STRIP_SELECT, { mixer: '3' });
    const byPick = ui.routePop === null;
    act(A.ACTION_STRIP_ROUTE_MENU, { from: '3', to: '5' });
    const reopened = !!ui.routePop;
    closePopovers(ui);
    return (!!e1 && !!e2 && e2.amount === 0 && same === null && missing === null && set === '0:1,5:0.4' && byPick && reopened && ui.routePop === null)
      || JSON.stringify({ e1, e2, same, missing, set, byPick, reopened });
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
