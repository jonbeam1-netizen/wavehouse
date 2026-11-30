// The cases of the steady check (tools/steadycheck/page.js says how a case runs). Each changes one
// value that changes while the player works, through the real action or edit (GAME.debug.act, the
// store's edits) or, for what only this player sees (a room, a load under way, the pointer over a
// lane), through the screen state the game itself keeps (uiState) and a real redraw. Each watches
// the things beside that value. Codes are the open list's (item 51): W widgets, T top bar, S synth
// window, M mixer, Q sequencer, R piano roll, P playlist, A sampler, D drum panel, X title screen,
// O Online panel, E Export, F effects rack.

/** @typedef {import('./page.js').Ctx} Ctx */
/** @typedef {import('./page.js').Case} Case */

const LONG_NAME = 'Midnight bass line with a very long name';

/**
 * A knob, fader or box being dragged to a value (it shows its value while it moves).
 * @param {Ctx} c
 * @param {string} scope
 * @param {string} param
 * @param {number} value
 * @returns {void}
 */
function drag(c, scope, param, value) {
  c.d.act('paramChange', { target: { scope, param }, value, phase: 'move', gesture: 'steady-' + scope + param });
}

/**
 * Lets go of a drag.
 * @param {Ctx} c
 * @param {string} scope
 * @param {string} param
 * @returns {void}
 */
function letGo(c, scope, param) {
  const ui = c.d.ui();
  if (ui.activeKey === scope + '|' + param) ui.activeKey = '';
  redrawAll(c);
}

/**
 * Draws every screen again, as a change of the window's size does (for what only the screen state
 * changes: uiState is the game's own, the redraw is the real one).
 * @param {Ctx} c
 * @returns {void}
 */
function redrawAll(c) {
  c.win.dispatchEvent(new c.win.Event('resize'));
}

/**
 * The first track of a kind ('' when there is none).
 * @param {Ctx} c
 * @param {string} kind
 * @returns {string}
 */
function trackOf(c, kind) {
  const s = c.d.song();
  return s.trackOrder.find((/** @type {string} */ id) => s.tracks[id].kind === kind) || '';
}

/**
 * Adds a track of a kind and gives back its id.
 * @param {Ctx} c
 * @param {string} kind
 * @returns {string}
 */
function addTrack(c, kind) {
  const before = new Set(c.d.song().trackOrder);
  c.d.act('trackAdd', { kind });
  return c.d.song().trackOrder.find((/** @type {string} */ id) => !before.has(id)) || '';
}

/**
 * Renames a track (the edit a rename sends).
 * @param {Ctx} c
 * @param {string} id
 * @param {string} name
 * @returns {void}
 */
function renameTrack(c, id, name) {
  c.d.store.request({ op: 'trackSet', trackId: id, key: 'name', value: name });
}

/**
 * Opens a track's instrument window on a page, alone in front at the size the default layout
 * gives it.
 * @param {Ctx} c
 * @param {string} trackId
 * @param {string} [page]
 * @returns {Promise<void>}
 */
async function openInst(c, trackId, page) {
  c.d.act('trackSelect', { id: trackId });
  c.d.windows.instrument(trackId);
  await c.settle();
  c.d.act('tabSelect', { group: 'synthPage', id: page || 'sound' });
  await c.settle();
}

/**
 * Shows one window in front (and leaves the others as they are).
 * @param {Ctx} c
 * @param {string} id
 * @returns {Promise<void>}
 */
async function front(c, id) {
  c.d.windows.show(id);
  c.d.windows.front(id);
  await c.settle();
}

/**
 * The instrument window that shows now (the stage inside it).
 * @param {Ctx} c
 * @returns {HTMLElement|null}
 */
function inst(c) {
  return c.q('.inst-window');
}

/**
 * Every element in a box that matches, visible.
 * @param {Element|null} root
 * @param {string} sel
 * @returns {Element[]}
 */
function all(root, sel) {
  if (!root) return [];
  return [...root.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 || r.height > 0; });
}

/**
 * The visible children of an element.
 * @param {Element|null} el
 * @returns {Element[]}
 */
function kids(el) {
  return el ? all(el, ':scope > *') : [];
}

/**
 * The visible children of an element but one (and that one's own box).
 * @param {Element|null} el
 * @param {Element|null} but
 * @returns {Element[]}
 */
function kidsBut(el, but) {
  return kids(el).filter((e) => e !== but && !(but && e.contains(but)));
}

/**
 * The control (knob, fader, choice) of a param, by scope and param id.
 * @param {Ctx} c
 * @param {string} kind   'knob' | 'fader' | 'choice' | 'number'
 * @param {string} scope
 * @param {string} param
 * @returns {HTMLElement|null}
 */
function control(c, kind, scope, param) {
  return c.q('[data-control="' + kind + '"][data-scope="' + scope + '"][data-param="' + param + '"]');
}

/**
 * A value at a share of a control's range (on a curve that is not straight, the share of its
 * travel, so the steps land on short and long texts alike).
 * @param {HTMLElement} el   a control (its data says the range and the curve)
 * @param {number} f         0..1
 * @returns {number}
 */
function at(el, f) {
  const min = Number(el.dataset.min);
  const max = Number(el.dataset.max);
  const curve = el.dataset.curve || 'lin';
  if ((curve === 'exp' || curve === 'gain') && min > 0) return min * Math.pow(max / min, f);
  if (curve === 'gain') return max * f * f;
  return min + (max - min) * f;
}

/**
 * Every knob and fader in a box (not the invisible ring parts).
 * @param {Element|null} root
 * @returns {HTMLElement[]}
 */
function knobsAndFaders(root) {
  return /** @type {HTMLElement[]} */ (all(root, '.knob[data-control], .fader[data-control]')).filter((e) => e.dataset.scope && e.dataset.param && Number.isFinite(Number(e.dataset.min)));
}

/**
 * Puts every knob and fader in a box at a share of its range, through the real param changes (let
 * go at once: the values show because the page has every value on show, see showAllValues).
 * @param {Ctx} c
 * @param {Element|null} root
 * @param {number} f
 * @returns {void}
 */
function setAll(c, root, f) {
  for (const el of knobsAndFaders(root)) {
    c.d.act('paramChange', { target: { scope: el.dataset.scope, param: el.dataset.param }, value: at(el, f), phase: 'end', gesture: 'steady-all-' + f + el.dataset.param });
  }
}

/**
 * Every choice in a box to its entry number i (or its last, when it has fewer).
 * @param {Ctx} c
 * @param {Element|null} root
 * @param {number} i
 * @returns {void}
 */
function setChoices(c, root, i) {
  for (const el of /** @type {HTMLElement[]} */ (all(root, '.choice[data-control]'))) {
    if (!el.dataset.param) continue;
    const max = Number(el.dataset.max) || 0;
    c.d.act('paramChange', { target: { scope: el.dataset.scope, param: el.dataset.param }, value: Math.min(max, i), phase: 'end', via: 'list', gesture: 'steady-choice-' + i + el.dataset.param });
  }
}

/**
 * Shows the value under every knob at once (the look a knob has while it is moved, for all of
 * them), so one change of every value tests every knob. A style of the check's own, in the frame.
 * @param {Ctx} c
 * @param {boolean} on
 * @returns {void}
 */
function showAllValues(c, on) {
  let st = c.doc.getElementById('steady-all-values');
  if (on && !st) {
    st = c.doc.createElement('style');
    st.id = 'steady-all-values';
    st.textContent = '.knob .knob-name { visibility: hidden !important; } .knob .knob-value { visibility: visible !important; }';
    c.doc.head.append(st);
  }
  if (!on && st) st.remove();
}

/**
 * The value texts of every knob and fader in a box, as one text (the case's proof).
 * @param {Element|null} root
 * @returns {string}
 */
function valueTexts(root) {
  return all(root, '.knob-value, .fader-value, .fader-readout').map((e) => e.textContent).join('|');
}

/**
 * How wide every value text in a box is, added up, as a stand-in subject: an element whose text is
 * every value (the page reads its text width).
 * @param {Ctx} c
 * @param {Element|null} root
 * @returns {Element}
 */
function valuesBox(c, root) {
  const box = c.doc.getElementById('steady-values') || c.doc.createElement('span');
  box.id = 'steady-values';
  box.style.cssText = 'position:fixed;left:0;top:-100px;white-space:nowrap;font-size:12px;visibility:hidden';
  box.textContent = valueTexts(root);
  if (!box.isConnected) c.doc.body.append(box);
  return box;
}

/**
 * Adds routes to a synth until it has n (sources and targets taken in turn).
 * @param {Ctx} c
 * @param {string} trackId
 * @param {number} n
 * @returns {void}
 */
function routesTo(c, trackId, n) {
  const defs = c.d.defs();
  const t = c.d.song().tracks[trackId];
  const targets = defs.synth.params.filter((/** @type {any} */ d) => d.mod && d.kind === 'number').map((/** @type {any} */ d) => d.id);
  const sources = defs.synth.sources.map((/** @type {any} */ s) => s.id).filter((/** @type {string} */ s) => !/^env1$/.test(s));
  const edits = [];
  if (t.mods.length > n) {
    for (const m of t.mods.slice(n)) edits.push({ op: 'modRemove', trackId, modId: m.id });
  }
  for (let i = t.mods.length; i < n; i++) {
    edits.push({ op: 'modAdd', trackId, mod: { id: c.d.store.newId(), source: sources[(i + 3) % sources.length], target: targets[(i * 7) % targets.length], amount: 0.3 } });
  }
  if (edits.length) c.d.store.request({ op: 'batch', edits });
}

/**
 * Sets the effects of a track to these kinds (removes the others).
 * @param {Ctx} c
 * @param {string} trackId
 * @param {string[]} kinds
 * @returns {void}
 */
function effectsTo(c, trackId, kinds) {
  const t = c.d.song().tracks[trackId];
  for (const f of t.effects.slice()) c.d.store.request({ op: 'fxRemove', trackId, fxId: f.id });
  for (const k of kinds) c.d.act('fxAdd', { chain: trackId, kind: k });
}

/**
 * What every case may count on, made once after the new song: its first synth (renamed "Bo"), a
 * second synth with a long name, its drum kit and its first pattern (c.keep).
 * @param {Ctx} c
 * @returns {void}
 */
export function setup(c) {
  c.keep.synth = trackOf(c, 'synth');
  c.keep.drums = trackOf(c, 'drums');
  c.keep.synth2 = addTrack(c, 'synth');
  renameTrack(c, c.keep.synth, 'Bo');
  renameTrack(c, c.keep.synth2, LONG_NAME);
  c.d.act('trackSelect', { id: c.keep.synth });
  c.keep.pid = c.d.ui().patternId;
}

/** @type {Case[]} */
export const CASES = [
  // ------------------------------------------------------------------ the top bar
  {
    item: 'T0', name: 'top bar: the tempo goes from 40 to 240 BPM (2 digits to 3)',
    prep: async (c) => { await c.size(1920, 1080); },
    subject: (c) => c.q('.topbar .numbox'),
    text: (c) => { const i = /** @type {HTMLInputElement|null} */ (c.q('.topbar .numbox-input')); return i ? i.value : ''; },
    around: (c) => [...kids(c.q('.topbar')), ...all(c.q('.topbar'), '.tbtn, .pill-btn, .view-toggle')],
    states: [(c) => { drag(c, 'song', 'bpm', 40); }, (c) => { drag(c, 'song', 'bpm', 240); }, (c) => { drag(c, 'song', 'bpm', 99); }],
    after: (c) => { drag(c, 'song', 'bpm', 120); letGo(c, 'song', 'bpm'); },
    sameWidthOk: true,
  },
  {
    item: 'T1', name: 'top bar: the song is renamed from a short name to a long one',
    subject: (c) => c.q('.song-name'),
    around: (c) => [...kidsBut(c.q('.topbar'), c.q('.song-box')), c.q('.song-name'), c.q('.save-mark'), c.q('.song-box > .pill-btn')],
    states: [
      (c) => { c.d.store.request({ op: 'songSet', key: 'name', value: 'Hi' }); },
      (c) => { c.d.store.request({ op: 'songSet', key: 'name', value: LONG_NAME }); },
      (c) => { c.d.store.request({ op: 'songSet', key: 'name', value: 'Night drive' }); },
    ],
  },
  {
    item: 'T1', name: 'top bar: renaming the song swaps its name for a field of the same size',
    prep: (c) => { c.d.store.request({ op: 'songSet', key: 'name', value: 'Hi' }); },
    subject: (c) => (c.d.ui().renamingSong ? c.q('.song-name-input') : c.q('.song-name')),
    text: (c) => (c.d.ui().renamingSong ? 'the field' : 'the name'),
    around: (c) => [...kidsBut(c.q('.topbar'), c.q('.song-box')), c.q('.save-mark'), c.q('.song-box > .pill-btn')],
    states: [(c) => { c.d.act('songRenameStart'); }, (c) => { c.d.act('songRename', { value: 'Hi' }); }],
    sameWidthOk: true,
  },
  {
    item: 'T1', name: 'top bar: the save mark goes from "Saved" to "Saving…" to "Not saved here"',
    subject: (c) => c.q('.save-mark'),
    around: (c) => [...kidsBut(c.q('.topbar'), c.q('.song-box')), c.q('.song-name'), c.q('.save-mark'), c.q('.song-box > .pill-btn')],
    states: [
      (c) => { Object.assign(c.d.ui().save, { available: true, dirty: false, lastSavedAt: 1 }); redrawAll(c); },
      (c) => { Object.assign(c.d.ui().save, { available: true, dirty: true }); redrawAll(c); },
      (c) => { Object.assign(c.d.ui().save, { available: false }); redrawAll(c); },
    ],
    after: (c) => { Object.assign(c.d.ui().save, { available: true, dirty: false, lastSavedAt: 1 }); redrawAll(c); },
  },
  {
    item: 'T2', name: 'top bar: Online becomes the room code, and players join (1 to 4)',
    subject: (c) => c.q('.online-box'),
    text: (c) => { const b = c.q('.online-btn'); return (b ? b.textContent : '') + ' + ' + all(c.q('.online-box'), '.room-chips .player').length + ' players'; },
    around: (c) => [...kids(c.q('.topbar')).filter((e) => !e.classList.contains('online-box')), c.q('.online-btn')],
    states: [1, 2, 4, 0].map((n) => (/** @type {Ctx} */ c) => {
      const players = [{ id: 'a', name: 'Jon', color: 0, host: true, sounds: true }, { id: 'b', name: 'Bo', color: 3, sounds: false }, { id: 'c', name: 'Cy', color: 5, sounds: true }, { id: 'e', name: 'Di', color: 8, sounds: true }].slice(0, n);
      c.d.ui().online = n ? { role: 'host', phase: 'open', code: 'KX7Q', players, me: 'a', link: true, reason: '' } : null;
      redrawAll(c);
    }),
    after: (c) => { c.d.ui().online = null; redrawAll(c); },
  },
  {
    item: 'T3', name: 'top bar at 1280 px: a long song name, the tempo 40 to 240, a room with 4 players (nothing jumps between rows)',
    prep: async (c) => { await c.size(1280, 800); },
    subject: (c) => c.q('.song-name'),
    around: (c) => [...kids(c.q('.topbar')).filter((e) => !e.classList.contains('online-box') && !e.classList.contains('song-box')), ...all(c.q('.topbar'), '.tbtn, .view-toggle')],
    states: [
      (c) => { c.d.store.request({ op: 'songSet', key: 'name', value: 'Hi' }); drag(c, 'song', 'bpm', 40); c.d.ui().online = null; redrawAll(c); },
      (c) => {
        c.d.store.request({ op: 'songSet', key: 'name', value: LONG_NAME }); drag(c, 'song', 'bpm', 240);
        c.d.ui().online = { role: 'host', phase: 'open', code: 'KX7Q', players: [0, 1, 2, 3].map((i) => ({ id: 'p' + i, name: 'P' + i, color: i, host: i === 0, sounds: true })), me: 'p0', link: true, reason: '' };
        redrawAll(c);
      },
    ],
    after: async (c) => { drag(c, 'song', 'bpm', 120); letGo(c, 'song', 'bpm'); c.d.ui().online = null; redrawAll(c); await c.size(1920, 1080); },
  },

  // ------------------------------------------------------------------ the synth window
  {
    item: 'W1', name: 'synth: the Cutoff knob dragged from 20 Hz to 20 kHz shows its value; nothing in the window moves',
    prep: async (c) => { await openInst(c, c.keep.synth, 'sound'); },
    subject: (c) => { const k = control(c, 'knob', c.keep.synth, 'filter1.cutoff'); return k ? k.querySelector('.knob-value') : null; },
    around: (c) => [...all(inst(c), '.knob, .blk, .choice, .blk-head > *')],
    states: [0, 1, 0.55].map((f) => (/** @type {Ctx} */ c) => { const k = control(c, 'knob', c.keep.synth, 'filter1.cutoff'); if (k) drag(c, c.keep.synth, 'filter1.cutoff', at(k, f)); }),
    after: (c) => { letGo(c, c.keep.synth, 'filter1.cutoff'); },
  },
  {
    item: 'W1', name: 'synth Sound page: every knob at its lowest, highest and a middle value, all values on show',
    prep: (c) => { showAllValues(c, true); },
    subject: (c) => valuesBox(c, inst(c)),
    around: (c) => [...all(inst(c), '.knob, .blk, .choice, .fader, .src-tab, .mz, .blk-head > *, .inst-head > *')],
    states: [0, 1, 0.37, 0.5].map((f) => (/** @type {Ctx} */ c) => { setAll(c, inst(c), f); }),
    after: (c) => { showAllValues(c, false); c.d.act('patchInit'); },
  },
  {
    item: 'W2', name: 'synth Sound page: every choice through its first entries and its last',
    prep: async (c) => { await openInst(c, c.keep.synth, 'sound'); },
    subject: (c) => { const b = c.doc.getElementById('steady-values') || c.doc.createElement('span'); b.id = 'steady-values'; b.style.cssText = 'position:fixed;top:-100px;white-space:nowrap;visibility:hidden'; b.textContent = all(inst(c), '.choice-name-text').map((e) => e.textContent).join('|'); if (!b.isConnected) c.doc.body.append(b); return b; },
    around: (c) => [...all(inst(c), '.choice, .choice-box, .blk, .blk-head > *, .knob')],
    states: [0, 1, 2, 3, 99].map((i) => (/** @type {Ctx} */ c) => { setChoices(c, all(inst(c), '.page-sound')[0] || inst(c), i); }),
    after: (c) => { c.d.act('patchInit'); },
  },
  {
    item: 'S2', name: 'synth hint line: a knob dragged from a short value to a long one',
    prep: async (c) => { await openInst(c, c.keep.synth, 'sound'); },
    subject: (c) => c.q('.inst-hint .hint-value'),
    around: (c) => [c.q('.inst-hint .hint-name'), c.q('.inst-hint .hint-text'), c.q('.inst-hint')],
    states: [0, 1, 0.5].map((f) => (/** @type {Ctx} */ c) => { const k = control(c, 'knob', c.keep.synth, 'filter1.cutoff'); if (k) drag(c, c.keep.synth, 'filter1.cutoff', at(k, f)); }),
    after: (c) => { letGo(c, c.keep.synth, 'filter1.cutoff'); },
  },
  {
    item: 'S3', name: 'synth window bar: a track with a short name, then one with a long name',
    prep: async (c) => { await openInst(c, c.keep.synth, 'sound'); },
    subject: (c) => c.q('.inst-head .inst-name'),
    around: (c) => [...kidsBut(c.q('.inst-head'), c.q('.inst-id')), ...all(c.q('.inst-head'), '.page-btn')],
    states: [(c) => { c.d.act('trackSelect', { id: c.keep.synth }); }, (c) => { c.d.act('trackSelect', { id: c.keep.synth2 }); }, (c) => { c.d.act('trackSelect', { id: c.keep.synth }); }],
  },
  {
    item: 'S4', name: 'synth page buttons: the Effects and Routes counts appear (0 to 2 to 10)',
    prep: async (c) => { await openInst(c, c.keep.synth, 'sound'); },
    subject: (c) => c.q('.inst-head .inst-pages'),
    text: (c) => all(c.q('.inst-head'), '.page-btn').map((b) => /** @type {HTMLElement} */ (b).dataset.count || '').join(','),
    around: (c) => [...kids(c.q('.inst-head')), ...all(c.q('.inst-head'), '.page-btn')],
    states: [
      (c) => { effectsTo(c, c.keep.synth, []); routesTo(c, c.keep.synth, 0); },
      (c) => { effectsTo(c, c.keep.synth, ['reverb', 'delay']); routesTo(c, c.keep.synth, 2); },
      (c) => { routesTo(c, c.keep.synth, 10); },
    ],
    sameWidthOk: true,
  },
  {
    item: 'S5', name: 'synth envelopes: picking another envelope tab (the "Volume" tag hides)',
    prep: (c) => { routesTo(c, c.keep.synth, 0); },
    subject: (c) => c.q('.mz-env .mz-tag') || c.q('.mz-env .mz-head'),
    text: (c) => { const tag = c.q('.mz-env .mz-tag'); return 'Env ' + (c.d.ui().envTab + 1) + (tag && !tag.classList.contains('is-unseen') ? ' Volume' : ''); },
    around: (c) => [...all(inst(c), '.mz-env .src-tab, .mz-env .src-tab-name, .mz-env .src-handle, .mz-lfo .src-tab')],
    states: [0, 1, 3, 0].map((i) => (/** @type {Ctx} */ c) => { c.d.act('bandTab', { zone: 'env', id: String(i) }); }),
    sameWidthOk: true,
  },
  {
    item: 'S6', name: 'synth source tabs: a first route gives the tab a count (none, 1, then 10 on one LFO)',
    subject: (c) => c.q('.mz-lfo .src-tab'),
    text: (c) => all(inst(c), '.src-count').map((e) => e.textContent).join(','),
    around: (c) => [...all(inst(c), '.src-tab, .src-tab-name, .src-grip, .mz-tag')],
    states: [
      (c) => { routesTo(c, c.keep.synth, 0); },
      (c) => {
        const defs = c.d.defs();
        const targets = defs.synth.params.filter((/** @type {any} */ d) => d.mod && d.kind === 'number').map((/** @type {any} */ d) => d.id);
        c.d.store.request({ op: 'batch', edits: [0, 1, 2].map((i) => ({ op: 'modAdd', trackId: c.keep.synth, mod: { id: c.d.store.newId(), source: ['lfo1', 'env2', 'rnd1'][i], target: targets[i + 2], amount: 0.3 } })) });
      },
      (c) => {
        const defs = c.d.defs();
        const targets = defs.synth.params.filter((/** @type {any} */ d) => d.mod && d.kind === 'number').map((/** @type {any} */ d) => d.id);
        c.d.store.request({ op: 'batch', edits: [5, 6, 7, 8, 9, 10, 11, 12, 13].map((i) => ({ op: 'modAdd', trackId: c.keep.synth, mod: { id: c.d.store.newId(), source: 'lfo1', target: targets[i], amount: 0.3 } })) });
      },
    ],
    after: (c) => { routesTo(c, c.keep.synth, 0); },
    sameWidthOk: true,
  },
  {
    item: 'S9', name: 'synth Routes page: the count goes 1 / 32, 2 / 32 (the Sort box shows), 9 / 32, 10 / 32',
    prep: async (c) => { routesTo(c, c.keep.synth, 1); await openInst(c, c.keep.synth, 'routes'); },
    subject: (c) => c.q('.routes-bar .panel-tag'),
    around: (c) => [...kids(c.q('.routes-bar')), c.q('.routes-bar .panel-hint')],
    states: [1, 2, 9, 10].map((n) => (/** @type {Ctx} */ c) => { routesTo(c, c.keep.synth, n); }),
    after: async (c) => { routesTo(c, c.keep.synth, 0); await openInst(c, c.keep.synth, 'sound'); },
  },
  {
    item: 'S10', name: 'synth oscillator: "More" becomes "Back" (the button keeps its size)',
    subject: (c) => c.q('.blk-osc1 .blk-fold-word') || c.q('.blk-osc1 .blk-fold-text'),
    around: (c) => [c.q('.blk-osc1 .blk-fold'), ...kids(c.q('.blk-osc1 .blk-head')), ...all(c.q('.blk-osc1 .blk-head'), '.blk-tail > *')],
    states: [(c) => { if (c.d.ui().synthUi.folds.osc1) c.d.act('synthFold', { block: 'osc1' }); }, (c) => { c.d.act('synthFold', { block: 'osc1' }); }],
    after: (c) => { if (c.d.ui().synthUi.folds.osc1) c.d.act('synthFold', { block: 'osc1' }); },
  },
  {
    item: 'W1', name: 'synth Mix page: every knob and fader at its lowest, highest and a middle value',
    prep: async (c) => { await openInst(c, c.keep.synth, 'mix'); showAllValues(c, true); },
    subject: (c) => valuesBox(c, inst(c)),
    around: (c) => [...all(inst(c), '.knob, .fader, .choice, .mix-strip, .mix-head > *, .inst-head > *')],
    states: [0, 1, 0.37, 0.5].map((f) => (/** @type {Ctx} */ c) => { setAll(c, all(inst(c), '.synth-page:not([hidden])')[0] || inst(c), f); }),
    after: async (c) => { showAllValues(c, false); c.d.act('patchInit'); await openInst(c, c.keep.synth, 'sound'); },
  },
  {
    item: 'W1', name: 'synth Effects page: every effect\'s knobs at their lowest, highest and a middle value',
    prep: async (c) => { effectsTo(c, c.keep.synth, ['distortion', 'filter', 'eq', 'delay', 'reverb', 'compressor']); await openInst(c, c.keep.synth, 'fx'); showAllValues(c, true); },
    subject: (c) => valuesBox(c, inst(c)),
    around: (c) => [...all(inst(c), '.knob, .fader, .choice, .fx-module, .fx-head > *, .inst-head > *')],
    states: [0, 1, 0.37, 0.5].map((f) => (/** @type {Ctx} */ c) => { setAll(c, all(inst(c), '.synth-page:not([hidden])')[0] || inst(c), f); }),
    after: async (c) => { showAllValues(c, false); effectsTo(c, c.keep.synth, []); await openInst(c, c.keep.synth, 'sound'); },
  },

  // ------------------------------------------------------------------ the mixer
  {
    item: 'M1', name: 'mixer: a strip\'s fader dragged across 0 dB (0.0 dB, −12.0 dB, −inf, +6.0 dB)',
    prep: async (c) => { await front(c, 'mixer'); c.d.windows.place('mixer', { x: 0, y: 0, w: 1500, h: 640 }); await c.settle(); },
    subject: (c) => { const s = c.q('.mx-strip[data-mixer="1"]'); return s ? s.querySelector('.fader-readout') : null; },
    around: (c) => { const s = c.q('.mx-strip[data-mixer="1"]'); return [...all(s, '.meter, .fader-body, .fader-track, .fader-scale, .mx-pan, .mx-buttons, .mx-head, .mx-marks'), c.q('.mx-strip[data-mixer="2"]')]; },
    states: [1, 0.25, 0, 2].map((v) => (/** @type {Ctx} */ c) => { drag(c, 'mix:1', 'volume', Math.min(v, Number((control(c, 'fader', 'mix:1', 'volume') || { dataset: { max: 2 } }).dataset.max))); }),
    after: (c) => { drag(c, 'mix:1', 'volume', 1); letGo(c, 'mix:1', 'volume'); },
  },
  {
    item: 'M1', name: 'mixer: a strip\'s pan dragged from the middle to hard left',
    subject: (c) => { const s = c.q('.mx-strip[data-mixer="1"]'); return s ? s.querySelector('.mx-pan .fader-value') : null; },
    around: (c) => { const s = c.q('.mx-strip[data-mixer="1"]'); return [...all(s, '.mx-pan .fader-track, .mx-pan .fader-name, .meter, .fader-body, .mx-buttons')]; },
    states: [0, -1, 0.5, 1].map((v) => (/** @type {Ctx} */ c) => { drag(c, 'mix:1', 'pan', v); }),
    after: (c) => { drag(c, 'mix:1', 'pan', 0); letGo(c, 'mix:1', 'pan'); },
  },
  {
    item: 'M2', name: 'mixer title bar: the master picked, then a track with a long name (Solo off stays put)',
    prep: async (c) => { c.d.store.request({ op: 'mixSet', mixer: 12, key: 'name', value: LONG_NAME }); c.d.windows.place('mixer', { x: 0, y: 0, w: 560, h: 640 }); await c.settle(); },
    subject: (c) => c.q('.win[data-win="mixer"] .win-sub'),
    around: (c) => [c.q('.win[data-win="mixer"] .mx-solo-off'), c.q('.win[data-win="mixer"] .win-btns'), c.q('.win[data-win="mixer"] .win-title')],
    states: [(c) => { c.d.act('stripSelect', { mixer: '0' }); }, (c) => { c.d.act('stripSelect', { mixer: '12' }); }, (c) => { c.d.act('stripSelect', { mixer: '3' }); }],
  },
  {
    item: 'M3', name: 'mixer: picking a slot opens its controls beside the slots; the strips stay where they are',
    prep: async (c) => { c.d.windows.place('mixer', { x: 0, y: 0, w: 1500, h: 640 }); c.d.store.request({ op: 'mixFxPut', mixer: 0, slot: 0, effect: { id: c.d.store.newId(), type: 'reverb', on: true, mix: 0.5, params: {}, link: '' } }); c.d.act('stripSelect', { mixer: '0' }); await c.settle(); },
    subject: (c) => c.q('.slot-side') || c.q('.mx-strips'),
    text: (c) => 'slot ' + c.d.ui().mixerSlot,
    around: (c) => [...all(c.q('.mx-strips'), '.mx-strip')].slice(0, 6),
    states: [(c) => { c.d.ui().mixerSlot = -1; redrawAll(c); }, (c) => { c.d.act('slotPick', { mixer: '0', slot: '0' }); }],
    after: async (c) => { c.d.ui().mixerSlot = -1; redrawAll(c); },
    sameWidthOk: true,
  },

  // ------------------------------------------------------------------ the sequencer
  {
    item: 'Q1', name: 'sequencer head: the picked pattern renamed from short to long',
    prep: async (c) => { await front(c, 'sequencer'); },
    subject: (c) => c.q('.seq-pattern-chip .pattern-chip-name'),
    around: (c) => [...kidsBut(c.q('.seq-pattern-chip') ? c.q('.seq-pattern-chip').parentElement : null, c.q('.seq-pattern-chip')), c.q('.seq-pattern-chip')],
    states: ['P', LONG_NAME, 'Verse'].map((n) => (/** @type {Ctx} */ c) => { c.d.store.request({ op: 'patternSet', patternId: c.keep.pid, key: 'name', value: n }); }),
  },
  {
    item: 'Q2', name: 'sequencer head: Swing dragged from 0 % to 100 %',
    subject: (c) => c.q('.seq-swing .fader-value'),
    around: (c) => [...kids(c.q('.seq-swing') ? c.q('.seq-swing').parentElement : null), c.q('.seq-swing .fader-track')],
    states: [0, 1, 0.5].map((v) => (/** @type {Ctx} */ c) => { drag(c, 'song', 'swing', v); }),
    after: (c) => { drag(c, 'song', 'swing', 0); letGo(c, 'song', 'swing'); },
  },
  {
    item: 'Q3', name: 'sequencer head: "notes hidden past the end" appears (the Lane button stays put)',
    prep: (c) => {
      c.d.store.request({ op: 'patternSet', patternId: c.keep.pid, key: 'lengthSteps', value: 32 });
      c.d.act('stepSet', { trackId: c.keep.drums, pitch: 36, tick: 20 * 24, grid: 24, on: true, phase: 'start', gesture: 'steady-q3' });
    },
    subject: (c) => c.q('.seq-hidden-hint') || c.q('.seq-lane-btn'),
    text: (c) => { const h = c.q('.seq-hidden-hint'); return h ? h.textContent || '' : 'no hint'; },
    around: (c) => [c.q('.seq-lane-btn'), ...kids(c.q('.seq-swing') ? c.q('.seq-swing').parentElement : null).filter((e) => !e.classList.contains('seq-hidden-hint') && !e.classList.contains('seq-tools-space'))],
    states: [32, 16, 32].map((n) => (/** @type {Ctx} */ c) => { c.d.store.request({ op: 'patternSet', patternId: c.keep.pid, key: 'lengthSteps', value: n }); }),
    sameWidthOk: true,
  },
  {
    item: 'Q4', name: 'sequencer lane: the value under the pointer (none, then a hit\'s value)',
    prep: (c) => {
      c.d.act('stepSet', { trackId: c.keep.drums, pitch: 36, tick: 0, grid: 24, on: true, phase: 'start', gesture: 'steady-q4' });
      c.d.ui().pad[c.keep.drums] = 0;
      if (!c.d.ui().seqLaneOpen) c.d.act('seqLaneToggle');
    },
    subject: (c) => c.q('.seq-lane-value'),
    around: (c) => [c.q('.seq-lane-row'), c.q('.seq-lane-tabs'), c.q('.seq-lane-line')],
    states: [1, 0, 1, 0].map((s) => (/** @type {Ctx} */ c) => { c.d.ui().seqLaneHover = { step: s }; redrawAll(c); }),
    after: (c) => { c.d.ui().seqLaneHover = null; if (c.d.ui().seqLaneOpen) c.d.act('seqLaneToggle'); },
  },

  // ------------------------------------------------------------------ the piano roll
  {
    item: 'R1', name: 'piano roll head: Scale becomes "C# Minor pentatonic" and its snap dot appears',
    prep: async (c) => { c.d.act('trackSelect', { id: c.keep.synth }); await front(c, 'pianoroll'); },
    subject: (c) => c.q('.pane-pianoroll [data-page="scale"]') || c.q('.roll-head-btn'),
    around: (c) => { const b = c.q('[data-page="scale"]'); return [...kids(b ? b.parentElement : null), ...all(b ? b.parentElement : null, '.roll-head-btn')]; },
    states: [
      (c) => { Object.assign(c.d.ui().roll, { scale: '', scaleSnap: false }); redrawAll(c); },
      (c) => { const r = c.d.ui().roll; r.key = 1; r.scale = 'minorPenta'; r.scaleSnap = true; redrawAll(c); },
      (c) => { const r = c.d.ui().roll; r.key = 0; r.scale = 'major'; r.scaleSnap = false; redrawAll(c); },
    ],
    after: (c) => { Object.assign(c.d.ui().roll, { scale: '', scaleSnap: false }); redrawAll(c); },
  },
  {
    item: 'R1', name: 'piano roll head: Chord becomes "Chord: m add9"',
    subject: (c) => c.q('[data-page="chord"]'),
    around: (c) => { const b = c.q('[data-page="chord"]'); return [...kids(b ? b.parentElement : null), ...all(b ? b.parentElement : null, '.roll-head-btn')]; },
    states: ['', 'minAdd9', 'dom7'].map((id) => (/** @type {Ctx} */ c) => { c.d.ui().roll.chord = id; redrawAll(c); }),
    after: (c) => { c.d.ui().roll.chord = ''; redrawAll(c); },
  },
  {
    item: 'R2', name: 'piano roll head: the picked pattern renamed from short to long',
    subject: (c) => c.q('.roll-pattern-chip .pattern-chip-name'),
    around: (c) => { const b = c.q('[data-page="chord"]'); return [...kids(b ? b.parentElement : null), c.q('.roll-pattern-chip'), c.q('.roll-inst')]; },
    states: ['P', LONG_NAME, 'Verse'].map((n) => (/** @type {Ctx} */ c) => { c.d.store.request({ op: 'patternSet', patternId: c.keep.pid, key: 'name', value: n }); }),
  },
  {
    item: 'R2', name: 'piano roll head: the instrument switched from a short name to a long one',
    subject: (c) => c.q('.roll-inst .choice-name-text'),
    around: (c) => { const b = c.q('[data-page="chord"]'); return [...kids(b ? b.parentElement : null), c.q('.roll-pattern-chip')]; },
    states: [(c) => { c.d.act('trackSelect', { id: c.keep.synth }); }, (c) => { c.d.act('trackSelect', { id: c.keep.synth2 }); }, (c) => { c.d.act('trackSelect', { id: c.keep.synth }); }],
  },
  {
    item: 'R3', name: 'piano roll lane: the note under the pointer, "Kick" then "Closed hat"',
    prep: async (c) => {
      c.d.act('trackSelect', { id: c.keep.drums });
      const hat = 36 + c.d.defs().drums.pads.findIndex((/** @type {any} */ p) => p.name === 'Closed hat');
      for (const [pitch, step] of [[36, 0], [hat, 4]]) {
        const part = c.d.song().patterns[c.keep.pid].parts[c.keep.drums];
        const there = part && Object.values(part.notes).some((/** @type {any} */ n) => n.pitch === pitch && n.start === step * 24);
        if (!there) c.d.act('stepSet', { trackId: c.keep.drums, pitch, tick: step * 24, grid: 24, on: true, phase: 'start', gesture: 'steady-r3-' + pitch });
      }
      // Notes picked: the lane says "Picked notes only" beside the read-out.
      const part = c.d.song().patterns[c.keep.pid].parts[c.keep.drums];
      c.d.ui().roll.sel = new Set(Object.keys(part.notes));
      c.d.ui().roll.laneOpen = true;
      redrawAll(c);
      await c.settle();
    },
    subject: (c) => c.q('.roll-lane-value'),
    around: (c) => [c.q('.roll-lane-tabs'), c.q('.roll-lane-hint') || c.q('.roll-lane-tabs'), c.q('.roll-lane-strip')],
    states: [36, 40, 36].map((pitch) => (/** @type {Ctx} */ c) => {
      const s = c.d.song();
      const part = s.patterns[c.keep.pid].parts[c.keep.drums];
      const notes = part ? Object.values(part.notes) : [];
      const pads = c.d.defs().drums.pads;
      const want = pitch === 36 ? 0 : pads.findIndex((/** @type {any} */ p) => p.name === 'Closed hat');
      const n = /** @type {any} */ (notes.find((/** @type {any} */ x) => x.pitch === 36 + want) || notes[0]);
      c.d.ui().roll.laneHover = n ? n.id : '';
      redrawAll(c);
    }),
    after: (c) => { c.d.ui().roll.laneHover = ''; c.d.ui().roll.sel = new Set(); c.d.ui().roll.laneOpen = false; c.d.act('trackSelect', { id: c.keep.synth }); },
  },

  // ------------------------------------------------------------------ the playlist
  {
    item: 'P1', name: 'playlist head: the Block button for 1, 3 and 12 picked blocks',
    prep: async (c) => {
      await front(c, 'playlist');
      const edits = [];
      for (let i = 0; i < 12; i++) edits.push({ op: 'placeAdd', placement: { id: 'steady' + i, patternId: c.keep.pid, lane: i % 4, startStep: 64 + Math.floor(i / 4) * 32, lengthSteps: 16 } });
      c.d.store.request({ op: 'batch', edits });
    },
    subject: (c) => { const b = all(c.q('.pane-playlist'), '.pl-head-btn')[0]; return b || null; },
    around: (c) => { const b = all(c.q('.pane-playlist'), '.pl-head-btn')[0]; return [...kids(b ? b.parentElement : null)]; },
    states: [1, 3, 12, 1].map((n) => (/** @type {Ctx} */ c) => { c.d.ui().playlist.picked = new Set(Array.from({ length: n }, (_, i) => 'steady' + i)); redrawAll(c); }),
    after: (c) => { c.d.ui().playlist.picked = new Set(); redrawAll(c); },
  },
];
