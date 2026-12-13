// The cases of the steady check (tools/steadycheck/page.js says how a case runs). Each changes one
// value that changes while the player works, through the real action or edit (GAME.debug.act, the
// store's edits) or, for what only this player sees (a room, a load under way, the pointer over a
// lane), through the screen state the game itself keeps (uiState) and a real redraw. Each watches
// the things beside that value. Codes are the open list's (item 51): W widgets, T top bar, S synth
// window, M mixer, Q sequencer, R piano roll, P playlist, A sampler, D drum panel, X title screen,
// O Online panel, E Export, F effects rack, U automation (item 58). Q7, Q8 and P2 are item 74's
// (the Compact switch).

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
 * The parts of the top bar (item 59: it is two fixed rows; their children are its parts).
 * @param {Ctx} c
 * @returns {Element[]}
 */
function barKids(c) {
  return [...all(c.q('.topbar'), '.topbar-row > *')];
}

/**
 * Stand-ins for the top bar and the desk that report only their height and top: the top bar must
 * keep one height while the browser window is resized within a band (item 59), so the windows
 * below it never jump. Their widths follow the window and are left out.
 * @param {Ctx} c
 * @returns {Element[]}
 */
function barHeights(c) {
  return [c.q('.topbar'), ...all(c.q('.topbar'), '.topbar-row')].filter((e) => !!e).map((e) => /** @type {any} */ ({
    getAttribute: (/** @type {string} */ n) => e.getAttribute(n),
    get textContent() { return ''; },
    get className() { return e.className; },
    getBoundingClientRect() { const r = e.getBoundingClientRect(); return { x: 0, y: r.y, width: 0, height: r.height }; },
  }));
}

/** A long hint for the hint bar cases (more than fits in its two lines at any width). */
const LONG_HINT = 'A very long sentence for the hint bar, far longer than any real hint, that goes on and on so that it has to be cut short with an ellipsis at the end of its second line, whatever the width of the window.';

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
 * Stand-ins for elements that report their box from the top left of another one (a line that
 * itself moves down when a line is added above it), so a case can watch what moves within it.
 * @param {Element[]} els
 * @param {Element|null} frame
 * @returns {Element[]}
 */
function within(els, frame) {
  if (!frame) return [];
  return els.map((e) => /** @type {any} */ ({
    getAttribute: (/** @type {string} */ n) => e.getAttribute(n),
    get textContent() { return e.textContent; },
    get className() { return e.className; },
    getBoundingClientRect() {
      const r = e.getBoundingClientRect();
      const f = frame.getBoundingClientRect();
      return { x: r.x - f.x, y: r.y - f.y, width: r.width, height: r.height };
    },
  }));
}

/**
 * An instrument's own line in the sequencer.
 * @param {Ctx} c
 * @param {string} id
 * @returns {Element|null}
 */
function seqLine(c, id) {
  return all(c.q('.seq-names'), '.seq-name-track').find((e) => /** @type {HTMLElement} */ (e).dataset.id === id) || null;
}

/**
 * A mixer strip and its parts (item 54): the strip, its number row, the name with its meter, the
 * light, the pan knob, the fader and its line, the slot marks (the master: its limiter sign).
 * @param {Ctx} c
 * @param {number} n   the mixer number (0 = the master)
 * @returns {Element[]}
 */
function mixerParts(c, n) {
  const s = c.q('.mx-strip[data-mixer="' + n + '"]');
  return s ? [s, ...all(s, '.mx-top, .mx-num, .mx-namebox, .mx-namecol, .mx-meter, .mx-limit, .mx-light, .mx-pan, .mx-fader, .fader-track, .mx-marks, .mx-marksrow, .mx-foot')] : [];
}

/**
 * Every strip with the parts that hold the route marks (step 53b): the strip, its fader, its slot
 * marks' row and its foot (the row of the arrow or the route knob). The arrows and knobs come and
 * go inside the foot; the foot itself must hold still.
 * @param {Ctx} c
 * @returns {Element[]}
 */
function stripFeet(c) {
  return all(c.q('.mx-strips'), '.mx-strip, .mx-namebox, .mx-fader, .mx-marksrow, .mx-foot');
}

/**
 * Sets a mixer track's routes to exactly these (mixer numbers, at 100 %), through the song's edits.
 * @param {Ctx} c
 * @param {number} n
 * @param {number[]} to   [] = it goes nowhere
 * @returns {void}
 */
function routesSet(c, n, to) {
  const s = c.d.song();
  const edits = [];
  for (const r of s.mixer[n].routes) if (!to.includes(r.to)) edits.push({ op: 'mixRouteRemove', mixer: n, to: r.to });
  for (const t of to) edits.push({ op: 'mixRouteSet', mixer: n, to: t, amount: 1 });
  if (edits.length) c.d.store.request({ op: 'batch', edits });
}

/**
 * The tall meter at the left of the mixer and its parts (but the texts that change).
 * @param {Ctx} c
 * @returns {Element[]}
 */
function bigParts(c) {
  const b = c.q('.mx-big');
  return b ? [b, ...all(b, '.mx-big-top, .mx-big-num, .mx-big-body, .mx-big-scale, .mx-big-meter, .mx-big-vals, .mx-big-val')] : [];
}

/**
 * Lights the master's limiter sign: a meter drawn at once as if the limiter had turned the mix
 * down by 6 dB (GAME.debug.meterShow; the newest real meter with that over it).
 * @param {Ctx} c
 * @returns {void}
 */
function showLimit(c) {
  const base = { voices: 0, load: 0, step: 0, playing: false, tracks: {}, tracksL: {}, tracksR: {}, gr: {}, master: [0, 0], mixL: [], mixR: [] };
  c.d.meterShow(Object.assign(base, c.d.meter() || {}, { limit: 0.5 }));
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
 * The effect windows that show, as 'window id=effect id'.
 * @param {Ctx} c
 * @returns {string[]}
 */
function effectWins(c) {
  const ui = c.d.ui();
  return Object.keys(ui.win.fx || {}).filter((id) => ui.win.fx[id] && ui.win.wins[id] && ui.win.wins[id].shown).map((id) => id + '=' + ui.win.fx[id]);
}

/**
 * Closes every effect window (through the real close action).
 * @param {Ctx} c
 * @returns {void}
 */
function closeEffectWins(c) {
  for (const w of effectWins(c)) c.d.act('winClose', { id: w.split('=')[0] });
}

/**
 * The effect id of the first effect window that shows ('' when none).
 * @param {Ctx} c
 * @returns {string}
 */
function shownEffect(c) {
  const w = effectWins(c)[0];
  return w ? w.split('=')[1] : '';
}

/**
 * Puts a fresh effect of that type in the master's first slot and opens its window (picking the
 * slot, as a player does), at a set place and size.
 * @param {Ctx} c
 * @param {string} type
 * @returns {Promise<void>}
 */
async function openEffectWin(c, type) {
  closeEffectWins(c);
  c.d.windows.place('mixer', { x: 0, y: 0, w: 900, h: 640 });
  const id = c.d.store.newId();
  c.d.store.request({ op: 'mixFxPut', mixer: 0, slot: 1, effect: { id, type, on: true, mix: 1, params: {}, link: '' } });
  c.d.act('stripSelect', { mixer: '0' });
  c.d.act('slotPick', { mixer: '0', slot: '1' });
  const win = effectWins(c)[0];
  if (win) c.d.windows.place(win.split('=')[0], { x: 920, y: 0, w: 620, h: 600 });
  await c.settle();
}

/**
 * Sets one of the shown effect's params (a switch) through the real param change.
 * @param {Ctx} c
 * @param {string} param
 * @param {number} value
 * @returns {void}
 */
function effectFlag(c, param, value) {
  const fx = shownEffect(c);
  if (fx) c.d.act('paramChange', { target: { scope: 'slot:' + fx, param }, value, phase: 'end', gesture: 'steady-flag-' + param + value });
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

/**
 * Sets the count-in button to a number of bars with its own action (the button's word says where it
 * is now; the word is drawn again only on the next frame, so the steps are counted, not watched).
 * @param {Ctx} c
 * @param {number} bars   0, 1 or 2
 * @returns {void}
 */
function countInTo(c, bars) {
  // Item 105: the count-in sits in the recording menu by Record; its lit item says where it is now.
  const cur = /** @type {HTMLElement|null} */ (c.doc.querySelector('.topbar .rec-item.is-current[data-bars]'));
  const now = cur ? Number(cur.dataset.bars) : 0;
  const steps = ((bars - Math.max(0, now)) % 3 + 3) % 3;
  for (let i = 0; i < steps; i++) c.d.act('countInStep');
}

/** @type {Case[]} */
export const CASES = [
  // ------------------------------------------------------------------ the top bar
  {
    item: 'T0', name: 'top bar: the tempo goes from 40 to 240 BPM (2 digits to 3)',
    prep: async (c) => { await c.size(1920, 1080); },
    subject: (c) => c.q('.topbar .numbox'),
    text: (c) => { const i = /** @type {HTMLInputElement|null} */ (c.q('.topbar .numbox-input')); return i ? i.value : ''; },
    around: (c) => [...barKids(c), ...all(c.q('.topbar'), '.tbtn, .pill-btn, .view-toggle')],
    states: [(c) => { drag(c, 'song', 'bpm', 40); }, (c) => { drag(c, 'song', 'bpm', 240); }, (c) => { drag(c, 'song', 'bpm', 99); }],
    after: (c) => { drag(c, 'song', 'bpm', 120); letGo(c, 'song', 'bpm'); },
    sameWidthOk: true,
  },
  // Item 87: the tempo's two drag zones and its field to type in (a double-click): the whole part
  // and the hundredths change, the field shows and goes; nothing beside them moves, at 1920 and 1366.
  ...[1920, 1366].map((w) => /** @type {Case} */ ({
    item: 'T12', name: 'top bar at ' + w + ' px: the tempo at 40.00, 239.99, typed in (the field shows), then left (nothing beside it moves)',
    prep: async (c) => { await c.size(w, w === 1920 ? 1080 : 768); },
    subject: (c) => c.q('.topbar .tempo-field'),
    text: (c) => { const z = c.q('.topbar .tempo-whole'); const f = c.q('.topbar .tempo-frac'); return (z ? z.textContent : '') + '.' + (f ? f.textContent : '') + (c.doc.activeElement === c.q('.topbar .tempo-input') ? ' typing' : ''); },
    around: (c) => [...barKids(c), ...all(c.q('.topbar'), '.tbtn, .pill-btn, .numbox, .tempo-zone, .tempo-input, .numbox-unit')],
    states: [
      (c) => { drag(c, 'song', 'bpm', 40); letGo(c, 'song', 'bpm'); },
      (c) => { drag(c, 'song', 'bpm', 239.99); letGo(c, 'song', 'bpm'); },
      (c) => { const i = /** @type {HTMLInputElement|null} */ (c.q('.topbar .tempo-input')); if (i) { i.focus(); i.select(); } },
      (c) => { const i = /** @type {HTMLInputElement|null} */ (c.q('.topbar .tempo-input')); if (i) i.blur(); },
    ],
    after: async (c) => { drag(c, 'song', 'bpm', 120); letGo(c, 'song', 'bpm'); await c.size(1920, 1080); },
    sameWidthOk: true,
  })),
  ...[1920, 1366].map((w) => /** @type {Case} */ ({
    item: 'H1', name: 'hint bar at ' + w + ' px: nothing, a short hint, a very long one, a knob with its value, nothing (nothing beside it moves)',
    prep: async (c) => { await c.size(w, w === 1920 ? 1080 : 768); },
    subject: (c) => c.q('.hint-bar-text'),
    around: (c) => [c.q('.hint-bar'), c.q('.hint-bar-top'), ...barKids(c), ...barHeights(c)],
    states: [
      (c) => { c.d.act('controlHover', {}); },
      (c) => { c.d.act('controlHover', { hint: 'Short.' }); },
      (c) => { c.d.act('controlHover', { hint: LONG_HINT }); },
      (c) => { c.d.act('controlHover', { target: { scope: 'song', param: 'bpm' } }); },
      (c) => { c.d.act('controlHover', {}); },
    ],
  })),
  {
    item: 'H2', name: 'top bar: the browser window resized across its bands, 600 px tall so the text size stays put (the bar keeps one height; the windows do not jump)',
    subject: (c) => c.q('.hint-bar-text'),
    text: (c) => String(c.d.ui().room ? c.d.ui().room.w : ''),
    around: (c) => barHeights(c),
    states: [1100, 1250, 1366, 1400, 1500, 1640, 1700, 1920, 2400].map((w) => async (/** @type {Ctx} */ c) => { await c.size(w, 600); }),
    after: async (c) => { await c.size(1920, 1080); },
    sameWidthOk: true,
  },
  {
    item: 'T1', name: 'top bar: the song is renamed from a short name to a long one',
    subject: (c) => c.q('.song-name'),
    around: (c) => [...barKids(c).filter((e) => !e.contains(c.q('.song-box')) && e !== c.q('.song-box')), c.q('.song-name'), c.q('.save-mark'), c.q('.song-box > .pill-btn')],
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
    around: (c) => [...barKids(c).filter((e) => !e.contains(c.q('.song-box')) && e !== c.q('.song-box')), c.q('.save-mark'), c.q('.song-box > .pill-btn')],
    states: [(c) => { c.d.act('songRenameStart'); }, (c) => { c.d.act('songRename', { value: 'Hi' }); }],
    sameWidthOk: true,
  },
  {
    item: 'T1', name: 'top bar: the save mark goes from "Saved" to "Saving…" to "Not saved here"',
    subject: (c) => c.q('.save-mark'),
    around: (c) => [...barKids(c).filter((e) => !e.contains(c.q('.song-box')) && e !== c.q('.song-box')), c.q('.song-name'), c.q('.save-mark'), c.q('.song-box > .pill-btn')],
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
    around: (c) => [...barKids(c).filter((e) => !e.classList.contains('online-box')), c.q('.online-btn')],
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
    around: (c) => [...barKids(c).filter((e) => !e.classList.contains('online-box') && !e.classList.contains('song-box')), ...all(c.q('.topbar'), '.tbtn, .view-toggle')],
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

  // ------------------------------------------------------------------ item 57: record, metronome, count-in, MIDI
  {
    item: 'T5', name: 'top bar: the count-in goes round Off, 1 bar, 2 bars (item 105: the ▾ by Record lights, keeps its size, nothing beside it moves)',
    subject: (c) => c.q('.topbar .rec-more'),
    text: (c) => { const cur = /** @type {HTMLElement|null} */ (c.doc.querySelector('.topbar .rec-item.is-current[data-bars]')); return (cur ? cur.dataset.bars + ' bars' : '?') + (c.q('.topbar .rec-more.is-lit') ? ' lit' : ''); },
    around: (c) => [...barKids(c), ...all(c.q('.topbar'), '.tbtn, .pill-btn, .view-toggle')],
    states: [0, 1, 2, 0].map(() => (/** @type {Ctx} */ c) => { c.d.act('countInStep'); }),
    after: (c) => { c.d.act('countInStep'); },
    sameWidthOk: true,
  },
  {
    item: 'T7', name: 'top bar: the fullscreen button on, off, on (item 68: its picture changes, nothing beside it moves)',
    subject: (c) => c.q('.topbar .full-btn'),
    text: (c) => { const b = c.q('.topbar .full-btn'); return b ? (b.getAttribute('aria-label') || '') : '(none)'; },
    around: (c) => [...barKids(c), ...all(c.q('.topbar'), '.tbtn, .pill-btn, .view-toggle')],
    states: [true, false, true].map((on) => (/** @type {Ctx} */ c) => { c.d.act('fullscreenState', { on }); }),
    after: (c) => { c.d.act('fullscreenState', { on: false }); },
    sameWidthOk: true,
  },
  {
    item: 'T13', name: 'top bar: the scope button on, off, on (item 119: it lights, the scope shows behind the windows, nothing beside it moves)',
    subject: (c) => c.q('.topbar .scope-btn'),
    text: (c) => { const b = c.q('.topbar .scope-btn'); return b ? (b.getAttribute('aria-pressed') || '') : '(none)'; },
    around: (c) => [...barKids(c), ...all(c.q('.topbar'), '.tbtn, .pill-btn, .view-toggle')],
    states: [true, false, true].map((on) => (/** @type {Ctx} */ c) => {
      const b = c.q('.topbar .scope-btn');
      if (b && (b.getAttribute('aria-pressed') === 'true') !== on) c.d.act('scopeToggle');
    }),
    after: (c) => { const b = c.q('.topbar .scope-btn'); if (b && b.getAttribute('aria-pressed') === 'true') c.d.act('scopeToggle'); },
    sameWidthOk: true,
  },
  // Batch 1 (item 23 D): Tap tempo. Taps light the button and the tempo box shows the tapped tempo;
  // after the pause the song's tempo is set (one edit; undone after).
  ...[1920, 1366].map((w) => /** @type {Case} */ ({
    item: 'T8', name: 'top bar at ' + w + ' px: Tap tempo tapped (lit, the tapped tempo shows), then the pause sets the tempo (nothing beside it moves)',
    prep: async (c) => { await c.size(w, w === 1920 ? 1080 : 768); },
    subject: (c) => c.q('.topbar .tap-btn'),
    text: (c) => { const i = /** @type {HTMLInputElement|null} */ (c.q('.topbar .numbox-input')); return (c.q('.topbar .tap-btn.is-on') ? 'tapping ' : 'set ') + (i ? i.value : ''); },
    around: (c) => [...barKids(c), ...all(c.q('.topbar'), '.tbtn, .pill-btn, .view-toggle, .numbox')],
    states: [
      (c) => { c.keep.bpm0 = c.d.song().bpm; c.d.act('tapTempo'); },
      async (c) => { await c.sleep(300); c.d.act('tapTempo'); },
      async (c) => { await c.sleep(300); c.d.act('tapTempo'); },
      async (c) => { await c.sleep(2400); },
    ],
    after: async (c) => { if (c.d.song().bpm !== c.keep.bpm0) c.d.store.undo(); await c.size(1920, 1080); },
    sameWidthOk: true,
  })),
  // Batch 2 (item 23 E): the Loop switch in the top bar, at the widest and the snug band.
  ...[1920, 1366].map((w) => /** @type {Case} */ ({
    item: 'T9', name: 'top bar at ' + w + ' px: the Loop switch off, on, off (lit while on; nothing beside it moves)',
    prep: async (c) => { await c.size(w, w === 1920 ? 1080 : 768); c.keep.loop0 = Object.assign({}, c.d.sessionStore.session.loop); },
    subject: (c) => c.q('.topbar .loop-btn'),
    text: (c) => (c.q('.topbar .loop-btn.is-lit') ? 'on' : 'off'),
    around: (c) => [...barKids(c), ...all(c.q('.topbar'), '.tbtn, .pill-btn, .view-toggle, .numbox')],
    states: [false, true, false].map((on) => (/** @type {Ctx} */ c) => { if (c.d.sessionStore.session.loop.on !== on) c.d.act('loopToggle'); }),
    after: async (c) => { const l = c.keep.loop0; c.d.sessionStore.request({ op: 'loopSet', on: l.on, startStep: l.startStep, endStep: l.endStep }); await c.size(1920, 1080); },
    sameWidthOk: true,
  })),
  // Item 80: Clone by the pattern picker: the picked pattern becomes its copy (a new name), then Undo.
  ...[1920, 1366].map((w) => /** @type {Case} */ ({
    item: 'T10', name: 'top bar at ' + w + ' px: Clone pressed, the copy picked, then undone (nothing beside the picker moves)',
    prep: async (c) => { await c.size(w, w === 1920 ? 1080 : 768); c.keep.pats0 = c.d.song().patternOrder.length; },
    subject: (c) => c.q('.topbar .pat-picker-name'),
    text: (c) => c.d.song().patternOrder.length + ' patterns',
    around: (c) => [...barKids(c), ...all(c.q('.topbar'), '.tbtn, .pill-btn, .numbox, .pat-picker-add, .pat-picker-step')],
    states: [
      (c) => { c.d.act('patternClone'); },
      (c) => { while (c.d.song().patternOrder.length > c.keep.pats0 && c.d.store.canUndo()) c.d.store.undo(); },
    ],
    after: async (c) => { await c.size(1920, 1080); },
    sameWidthOk: true,
  })),
  // Item 86: the time beside the bar position: 00:00 at the start, the play start moved to bar 10
  // (00:18 at 120 BPM), to bar 301 (10:00) and to the song's very end at 40 BPM (1000 bars: 100:00),
  // then playing from the start and stopped again; at the widest band (with tenths: 00:00.0) and the snug one.
  ...[1920, 1366].map((w) => /** @type {Case} */ ({
    item: 'T11', name: 'top bar at ' + w + ' px: the time read-out at 00:00, 00:18, 10:00, 100:00, while playing and after the stop (nothing beside it moves)',
    prep: async (c) => { await c.size(w, w === 1920 ? 1080 : 768); c.d.store.request({ op: 'songSet', key: 'bpm', value: 120 }); },
    subject: (c) => c.q('.topbar .pos-time .readout-value'),
    around: (c) => [...barKids(c), ...all(c.q('.topbar'), '.tbtn, .pill-btn, .numbox, .pos-part, .readout-value')],
    states: [
      async (c) => { c.d.act('songSeek', { step: 0 }); await c.sleep(300); },
      async (c) => { c.d.act('songSeek', { step: 150 }); await c.sleep(300); },
      async (c) => { c.d.act('songSeek', { step: 4800 }); await c.sleep(300); },
      async (c) => { c.d.store.request({ op: 'songSet', key: 'bpm', value: 40 }); c.d.act('songSeek', { step: 1000 * 16 }); await c.sleep(300); },
      async (c) => { c.d.store.request({ op: 'songSet', key: 'bpm', value: 120 }); c.d.act('songSeek', { step: 0 }); c.d.sessionStore.request({ op: 'play', mode: 'song', fromStep: 0 }); await c.sleep(1300); },
      async (c) => { c.d.sessionStore.request({ op: 'stop' }); await c.sleep(300); },
    ],
    after: async (c) => { c.d.act('songSeek', { step: 0 }); await c.size(1920, 1080); },
    sameWidthOk: true,
  })),
  // Batch 1 (item 23 G): a sound clicked in the browser is heard and lit, then goes out (nothing moves).
  {
    item: 'B1', name: 'browser: a synth sound clicked is lit while it is heard, then goes out (nothing beside it moves)',
    prep: async (c) => { await c.size(1920, 1080); if (!c.d.ui().browserOpen) c.d.act('paneToggle', { id: 'browser' }); },
    subject: (c) => c.q('.browser-pane .sound-list .sound-item'),
    text: (c) => (c.q('.browser-pane .sound-item.is-previewing') ? 'heard' : 'quiet'),
    around: (c) => all(c.q('.browser-pane'), '.sound-cell, .browser-caption, .sound-search').slice(0, 24),
    states: [
      (c) => { const b = c.q('.browser-pane .sound-list .sound-item'); if (b) c.d.act('soundPreview', { id: b.dataset.id }); },
      async (c) => { await c.sleep(1800); },
    ],
    sameWidthOk: true,
  },
  {
    item: 'T5', name: 'top bar: Record off, on, recording (the music plays), the metronome and Snap switched (nothing moves)',
    subject: (c) => c.q('.topbar .rec-btn'),
    text: (c) => (c.d.ui().recArmed ? 'armed' : 'off') + (c.d.sessionStore.session.playing ? ' playing' : '') + ' ' + (c.q('.topbar .metro-btn.is-lit') ? 'click' : '') + (c.q('.topbar .rec-snap.is-on') ? ' snap' : ''),
    around: (c) => [...barKids(c), ...all(c.q('.topbar'), '.tbtn, .pill-btn, .view-toggle')],
    states: [
      (c) => { c.d.act('recToggle'); },
      (c) => { c.d.act('metronomeToggle'); c.d.act('recSnapToggle'); },
      // Playing with Record on (no count-in from here: the count-in button stays at what the player chose).
      (c) => { c.d.sessionStore.request({ op: 'play', mode: 'pattern', fromStep: 0 }); },
      (c) => { c.d.sessionStore.request({ op: 'stop' }); c.d.act('recToggle'); c.d.act('metronomeToggle'); c.d.act('recSnapToggle'); },
    ],
    sameWidthOk: true,
  },
  {
    item: 'T6', name: 'top bar: the bar read-out during a real count-in ("-02.1.3") and after the stop ("001.1.1"; nothing beside it moves)',
    subject: (c) => c.q('.topbar .readout-value'),
    around: (c) => [...barKids(c), ...all(c.q('.topbar'), '.tbtn, .pill-btn, .view-toggle')],
    states: [
      async (c) => {
        // Two bars of count-in at 60 BPM (8 seconds): long enough to measure in a slow window.
        c.d.store.request({ op: 'songSet', key: 'bpm', value: 60 });
        if (!c.d.ui().recArmed) c.d.act('recToggle');
        countInTo(c, 2);
        c.d.act('playToggle');
        for (let i = 0; i < 60 && !(c.d.meter() && c.d.meter().countIn > 0); i++) await c.sleep(50);
      },
      (c) => { c.d.act('stop'); c.d.act('recToggle'); },
    ],
    after: (c) => {
      c.d.store.request({ op: 'songSet', key: 'bpm', value: 120 });
      countInTo(c, 1);
    },
    sameWidthOk: true,
  },
  {
    item: 'T7', name: 'Settings, MIDI keyboard: none, then one and three keyboards plugged in, the browser saying no, a browser without MIDI (nothing under the list moves)',
    prep: (c) => {
      // Stand-in keyboards, handed to the input layer instead of the browser's Web MIDI.
      const access = { inputs: new Map(), onstatechange: /** @type {any} */ (null) };
      c.keep.midi = access;
      c.d.input.midi.setRequest(() => Promise.resolve(access));
      if (c.d.ui().menu !== 'settings') c.d.act('menu', { id: 'settings' });
    },
    subject: (c) => c.q('.menu-settings .midi-list'),
    text: (c) => all(c.q('.menu-settings'), '.midi-pick-name').map((e) => e.textContent).join('|') + ' / ' + c.d.ui().midi.state,
    around: (c) => [...all(c.q('.menu-settings'), '.setting-group, .setting-switch, .midi-say, .menu-title')],
    states: [
      async (c) => { c.d.act('midiPick', { id: 'all' }); await c.sleep(100); },
      (c) => { const a = c.keep.midi; a.inputs.set('a', { id: 'a', name: 'Keystation 49 MK3', state: 'connected', onmidimessage: null }); a.onstatechange(); },
      (c) => {
        const a = c.keep.midi;
        a.inputs.set('b', { id: 'b', name: 'Studio Pad 25 with a long name that goes on and on', state: 'connected', onmidimessage: null });
        a.inputs.set('c', { id: 'c', name: 'Third Keys', state: 'connected', onmidimessage: null });
        a.onstatechange();
      },
      async (c) => { c.d.act('midiPick', { id: '' }); c.d.input.midi.setRequest(() => Promise.reject(new Error('no'))); c.d.act('midiPick', { id: 'all' }); await c.sleep(100); },
      (c) => { c.d.act('midiPick', { id: '' }); c.d.ui().midi = { state: 'unavailable', devices: [], choice: 'all' }; redrawAll(c); },
    ],
    after: (c) => { c.d.input.midi.setRequest(null); c.d.act('midiPick', { id: '' }); c.d.act('menu', { id: 'settings' }); },
    sameWidthOk: true,
  },

  {
    item: 'T8', name: 'Song \u25b8 Settings, Pan law (item 58): Old, then Even loudness, then Old again (the line under it says what each means; nothing under it or above it moves)',
    prep: (c) => { if (c.d.ui().menu !== 'settings') c.d.act('menu', { id: 'settings' }); c.keep.law = c.d.song().panLaw; },
    subject: (c) => c.q('.menu-settings .pan-law-say'),
    around: (c) => [...all(c.q('.menu-settings'), '.setting-group, .setting-switch, .midi-say, .menu-title, .pan-law-tabs, .pan-law-head')],
    states: ['old', 'even', 'old'].map((law) => (/** @type {Ctx} */ c) => { c.d.act('tabSelect', { group: 'panLaw', id: law }); }),
    after: (c) => { c.d.act('tabSelect', { group: 'panLaw', id: c.keep.law === 'old' ? 'old' : 'even' }); c.d.act('menu', { id: 'settings' }); },
    sameWidthOk: true,
  },

  // ------------------------------------------------------------------ automation (item 58)
  {
    item: 'U1', name: 'Automation window: the read-out of the place and value under the pointer, short and long (1.1.1 · 20.0 Hz, 1.4.4 · 20.0 kHz, 1.2.1 · 632 Hz); nothing in the window moves',
    prep: async (c) => {
      const clips = c.d.song().autos || {};
      if (!c.keep.autoClip || !clips[c.keep.autoClip]) { c.d.act('autoMake', { scope: c.keep.synth, param: 'filter1.cutoff' }); c.keep.autoClip = c.d.ui().auto.clipId; }
      c.d.ui().auto.clipId = c.keep.autoClip;
      await front(c, 'automation');
      c.d.windows.place('automation', { x: 0, y: 0, w: 1100, h: 420 });
      await c.settle();
    },
    subject: (c) => c.q('.auto-where'),
    around: (c) => [c.q('.auto-what'), c.q('.auto-head'), c.q('.auto-length'), c.q('.auto-remove'), c.q('.auto-axis'), c.q('.auto-canvas'), c.q('.auto-ax-top'), c.q('.auto-ax-low')],
    states: [[0, 0], [383, 1], [96, 0.5]].map(([tick, value]) => (/** @type {Ctx} */ c) => { c.d.act('autoHover', { hit: { part: 'empty', pointId: '', tick, value } }); }),
    after: (c) => { c.d.act('autoHover', { hit: null }); },
  },
  {
    item: 'U2', name: 'mixer: a strip\'s fader moved by automation (as the sound thread reports it) across 0 dB to the bottom and the top: the number at the tall meter changes, nothing beside it moves',
    prep: async (c) => { await front(c, 'mixer'); c.d.windows.place('mixer', { x: 0, y: 0, w: 1500, h: 640 }); c.d.act('stripSelect', { mixer: '1' }); await c.settle(); },
    subject: (c) => c.q('.mx-big .mx-big-val-num'),
    around: (c) => [...mixerParts(c, 1), ...mixerParts(c, 0), c.q('.mx-strip[data-mixer="2"]'), ...bigParts(c)],
    // As the sound thread's meter reports it (GAME.debug.autoShow stages that report).
    states: [1, 0.25, 0, 1.5].map((v) => (/** @type {Ctx} */ c) => { c.d.autoShow([{ kind: 'mix', id: '1', sub: '', param: 'volume', value: v }]); }),
    after: (c) => { c.d.autoShow(null); },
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
    around: (c) => [...all(inst(c), '.knob, .blk, .choice, .fader, .src-tab, .mz, .blk-head > *, .inst-title > *, .inst-tools > *')],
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
    item: 'S2', name: 'hint bar: a synth knob dragged from a short value to a long one (the bar and the top bar hold still)',
    prep: async (c) => { await openInst(c, c.keep.synth, 'sound'); },
    subject: (c) => c.q('.hint-bar-value'),
    around: (c) => [c.q('.hint-bar'), c.q('.hint-bar-name'), c.q('.hint-bar-text'), ...barKids(c), ...all(inst(c), '.inst-title > *, .inst-tools > *')],
    states: [0, 1, 0.5].map((f) => (/** @type {Ctx} */ c) => { const k = control(c, 'knob', c.keep.synth, 'filter1.cutoff'); if (k) drag(c, c.keep.synth, 'filter1.cutoff', at(k, f)); }),
    after: (c) => { letGo(c, c.keep.synth, 'filter1.cutoff'); },
  },
  {
    item: 'S3', name: 'synth window bar: a track with a short name, then one with a long name (the window the same size for both)',
    prep: async (c) => {
      // The window keeps a size of its own for every track: give both tracks the same, so only the
      // name differs between them.
      for (const id of [c.keep.synth2, c.keep.synth]) {
        await openInst(c, id, 'sound');
        const w = c.d.windows.list().find((/** @type {any} */ x) => x.id === 'instrument');
        if (w) c.d.windows.place('instrument', { x: 6, y: 7, w: 1378, h: 738 });
        await c.settle();
      }
    },
    subject: (c) => c.q('.inst-head .inst-name'),
    around: (c) => [...kidsBut(c.q('.inst-title'), c.q('.inst-id')), ...kids(c.q('.inst-tools')), ...all(c.q('.inst-head'), '.page-btn')],
    states: [(c) => { c.d.act('trackSelect', { id: c.keep.synth }); }, (c) => { c.d.act('trackSelect', { id: c.keep.synth2 }); }, (c) => { c.d.act('trackSelect', { id: c.keep.synth }); }],
  },
  {
    // Item 124: the name typed right there on the title row (a double-click on it).
    item: 'S3', name: 'synth window title row: the name turns into a field, a long name is typed, then Escape (nothing else in the bar moves)',
    prep: async (c) => { await openInst(c, c.keep.synth, 'sound'); },
    subject: (c) => c.q('.inst-head .inst-id'),
    text: (c) => { const f = /** @type {HTMLInputElement|null} */ (c.q('.inst-head .inst-name-field')); return f && !f.hidden ? 'typing ' + f.value : 'name'; },
    around: (c) => [...kidsBut(c.q('.inst-title'), c.q('.inst-id')), ...kids(c.q('.inst-id')).filter((e) => !e.classList.contains('inst-name-field')), ...kids(c.q('.inst-tools'))],
    states: [
      (c) => { c.d.act('instRename', { id: 'instrument' }); },
      (c) => { const f = /** @type {HTMLInputElement|null} */ (c.q('.inst-head .inst-name-field')); if (f) f.value = 'A very long name for this instrument, longer than the room'; },
      (c) => { const f = /** @type {HTMLInputElement|null} */ (c.q('.inst-head .inst-name-field')); if (f) { f.value = f.defaultValue; f.blur(); } },
    ],
    after: (c) => { c.d.act('cancel'); },
    sameWidthOk: true,
  },
  {
    item: 'S4', name: 'synth page buttons: the Effects and Routes counts appear (0 to 2 to 10)',
    prep: async (c) => { await openInst(c, c.keep.synth, 'sound'); },
    subject: (c) => c.q('.inst-head .inst-pages'),
    text: (c) => all(c.q('.inst-head'), '.page-btn').map((b) => /** @type {HTMLElement} */ (b).dataset.count || '').join(','),
    around: (c) => [...kids(c.q('.inst-title')), ...kids(c.q('.inst-tools')), ...all(c.q('.inst-head'), '.page-btn')],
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
    item: 'S9', name: 'synth Routes page: the count goes 1 / 32, 2 / 32 (the Sort box shows), 9 / 32, 10 / 32, 24 / 32 (the list scrolls)',
    prep: async (c) => { routesTo(c, c.keep.synth, 1); await openInst(c, c.keep.synth, 'routes'); },
    subject: (c) => c.q('.routes-bar .panel-tag'),
    around: (c) => [...kids(c.q('.routes-bar')), c.q('.routes-bar .panel-hint'), ...all(c.q('.page-routes'), '.mod-row').slice(0, 2).flatMap((r) => kids(r))],
    states: [1, 2, 9, 10, 24].map((n) => (/** @type {Ctx} */ c) => { routesTo(c, c.keep.synth, n); }),
    after: async (c) => { routesTo(c, c.keep.synth, 0); await openInst(c, c.keep.synth, 'sound'); },
  },
  {
    item: 'S11', name: 'batch 5a: the LFO drawing strip: Steps 2, 8, 32, another tool, Snap on (nothing in the strip or the editor moves)',
    prep: (c) => { c.d.act('bandTab', { zone: 'lfo', id: '0' }); },
    subject: (c) => c.q('.mz-lfo .lfo-page:not([hidden]) .shape-steps'),
    text: (c) => { const su = c.d.ui().synthUi; return su.shapeTool + ' ' + (su.shapeGrid.l0 || 8) + (su.shapeSnap ? ' snap' : ''); },
    around: (c) => [...all(inst(c), '.mz-lfo .lfo-page:not([hidden]) .shape-tools > *, .mz-lfo .lfo-page:not([hidden]) .shape-tool, .mz-lfo .lfo-page:not([hidden]) .shape-do, .mz-lfo .lfo-page:not([hidden]) .lfo-editor')],
    states: [
      (c) => { c.d.act('paramChange', { target: { scope: 'synthui', param: 'shapeGrid.l0' }, value: c.d.defs().synth.shapeDraw.grids.indexOf(2), phase: 'end' }); },
      (c) => { c.d.act('paramChange', { target: { scope: 'synthui', param: 'shapeGrid.l0' }, value: c.d.defs().synth.shapeDraw.grids.indexOf(8), phase: 'end' }); },
      (c) => { c.d.act('paramChange', { target: { scope: 'synthui', param: 'shapeGrid.l0' }, value: c.d.defs().synth.shapeDraw.grids.indexOf(32), phase: 'end' }); c.d.act('shapeTool', { tool: 'rampDown' }); },
      (c) => { c.d.act('shapeSnap', {}); c.d.act('shapeTool', { tool: 'point' }); },
    ],
    after: (c) => { if (c.d.ui().synthUi.shapeSnap) c.d.act('shapeSnap', {}); c.d.act('paramChange', { target: { scope: 'synthui', param: 'shapeGrid.l0' }, value: c.d.defs().synth.shapeDraw.grids.indexOf(8), phase: 'end' }); },
    sameWidthOk: true,
  },
  {
    item: 'S12', name: 'batch 5a: a route switched off and on in the Routes page (the row and the table hold still)',
    prep: async (c) => { routesTo(c, c.keep.synth, 2); await openInst(c, c.keep.synth, 'routes'); },
    subject: (c) => c.q('.page-routes .mod-row:not(.mod-row-head) .mod-on'),
    text: (c) => { const t = c.d.song().tracks[c.keep.synth]; return t.mods.map((/** @type {any} */ m) => (m.on === false ? 'off' : 'on')).join(','); },
    around: (c) => [...all(c.q('.page-routes'), '.mod-row').slice(0, 3).flatMap((r) => kids(r)), ...kids(c.q('.routes-bar'))],
    states: [
      (c) => { const t = c.d.song().tracks[c.keep.synth]; for (const m of t.mods) if (m.on === false) c.d.store.request({ op: 'modSet', trackId: t.id, modId: m.id, key: 'on', value: true }); },
      (c) => { const t = c.d.song().tracks[c.keep.synth]; c.d.act('modOnOff', { id: t.mods[0].id }); },
      (c) => { const t = c.d.song().tracks[c.keep.synth]; c.d.act('modOnOff', { id: t.mods[1].id }); },
      (c) => { const t = c.d.song().tracks[c.keep.synth]; c.d.act('modOnOff', { id: t.mods[0].id }); },
    ],
    after: async (c) => { routesTo(c, c.keep.synth, 0); await openInst(c, c.keep.synth, 'sound'); },
    sameWidthOk: true,
  },
  {
    item: 'S10', name: 'synth oscillator: "More" becomes "Back" (the button keeps its size)',
    subject: (c) => c.q('.blk-osc1 .blk-fold-word') || c.q('.blk-osc1 .blk-fold-text'),
    around: (c) => [c.q('.blk-osc1 .blk-fold'), ...kids(c.q('.blk-osc1 .blk-head')), ...all(c.q('.blk-osc1 .blk-head'), '.blk-tail > *')],
    states: [(c) => { if (c.d.ui().synthUi.folds.osc1) c.d.act('synthFold', { block: 'osc1' }); }, (c) => { c.d.act('synthFold', { block: 'osc1' }); }],
    after: (c) => { if (c.d.ui().synthUi.folds.osc1) c.d.act('synthFold', { block: 'osc1' }); },
  },
  // Item 134 part B: the envelope's and the LFO's switches change what their rows show, never where
  // the rows' parts stand.
  {
    item: 'S13', name: 'item 134: an LFO\'s rate goes Hz, Tempo 1/4, Tri, Dot (the bottom row and the picture hold still)',
    prep: async (c) => { await openInst(c, c.keep.synth, 'sound'); c.d.act('bandTab', { zone: 'lfo', id: '0' }); await c.settle(); },
    subject: (c) => c.q('.mz-lfo .lfo-bottom'),
    text: (c) => { const t = c.d.song().tracks[c.keep.synth]; return t.params['lfo1.sync'] + ':' + t.params['lfo1.beats']; },
    around: (c) => [...kids(c.q('.mz-lfo .lfo-page:not([hidden]) .lfo-bottom')), c.q('.mz-lfo .lfo-page:not([hidden]) .lfo-editor'), ...kids(c.q('.mz-lfo .lfo-page:not([hidden]) .lfo-under'))],
    states: [
      (c) => { c.d.store.request({ op: 'paramSet', trackId: c.keep.synth, param: 'lfo1.sync', value: 0 }); },
      (c) => {
        const names = c.d.defs().synth.params.find((/** @type {any} */ p) => p.id === 'lfo1.beats').choices;
        c.d.store.request({ op: 'batch', edits: [{ op: 'paramSet', trackId: c.keep.synth, param: 'lfo1.sync', value: 1 }, { op: 'paramSet', trackId: c.keep.synth, param: 'lfo1.beats', value: names.indexOf('1/4') }] });
      },
      (c) => { const names = c.d.defs().synth.params.find((/** @type {any} */ p) => p.id === 'lfo1.beats').choices; c.d.store.request({ op: 'paramSet', trackId: c.keep.synth, param: 'lfo1.beats', value: names.indexOf('1/4 tri') }); },
      (c) => { const names = c.d.defs().synth.params.find((/** @type {any} */ p) => p.id === 'lfo1.beats').choices; c.d.store.request({ op: 'paramSet', trackId: c.keep.synth, param: 'lfo1.beats', value: names.indexOf('1/4 dot') }); },
    ],
    after: (c) => { c.d.act('patchInit'); },
    sameWidthOk: true,
  },
  {
    item: 'S14', name: 'item 134: an envelope goes ms, Beats and back (its numbers and knobs hold still)',
    prep: async (c) => { await openInst(c, c.keep.synth, 'sound'); c.d.act('bandTab', { zone: 'env', id: '0' }); await c.settle(); },
    subject: (c) => c.q('.mz-env .env-page:not([hidden]) .env-num'),
    around: (c) => [...all(c.q('.mz-env .env-page:not([hidden])'), '.env-num, .env-slot, .seg-switch'), c.q('.mz-env .env-page:not([hidden]) canvas')],
    states: [
      (c) => { c.d.store.request({ op: 'paramSet', trackId: c.keep.synth, param: 'env1.sync', value: 0 }); },
      (c) => { c.d.store.request({ op: 'paramSet', trackId: c.keep.synth, param: 'env1.sync', value: 1 }); },
      (c) => { c.d.store.request({ op: 'paramSet', trackId: c.keep.synth, param: 'env1.attack', value: 250 }); c.d.store.request({ op: 'paramSet', trackId: c.keep.synth, param: 'env1.sync', value: 0 }); },
    ],
    after: (c) => { c.d.act('patchInit'); },
    sameWidthOk: true,
  },
  {
    item: 'S15', name: 'item 134: an LFO\'s mode goes Free, Retrig, Envelope (with its loop marker), and Velocity / Note change places (the band holds still)',
    prep: async (c) => { await openInst(c, c.keep.synth, 'sound'); c.d.act('bandTab', { zone: 'lfo', id: '0' }); await c.settle(); },
    subject: (c) => c.q('.mz-lfo .lfo-page:not([hidden]) .radio-rows'),
    text: (c) => { const t = c.d.song().tracks[c.keep.synth]; return t.params['lfo1.mode'] + ':' + (c.d.ui().synthUi.noteTab || 0); },
    around: (c) => [...kids(c.q('.mz-lfo .lfo-page:not([hidden]) .lfo-top')), ...all(c.q('.mod-band'), '.src-tab'), c.q('.mz-voice'), c.q('.mz-note .mz-body')],
    states: [
      (c) => { c.d.store.request({ op: 'paramSet', trackId: c.keep.synth, param: 'lfo1.mode', value: 0 }); c.d.act('bandTab', { zone: 'note', id: '0' }); },
      (c) => { c.d.store.request({ op: 'paramSet', trackId: c.keep.synth, param: 'lfo1.mode', value: 1 }); c.d.act('bandTab', { zone: 'note', id: '1' }); },
      (c) => { c.d.store.request({ op: 'paramSet', trackId: c.keep.synth, param: 'lfo1.mode', value: 2 }); c.d.act('bandTab', { zone: 'note', id: '0' }); },
    ],
    after: (c) => { c.d.act('patchInit'); c.d.act('bandTab', { zone: 'note', id: '0' }); },
    sameWidthOk: true,
  },
  {
    item: 'W1', name: 'synth Mix page: every knob and fader at its lowest, highest and a middle value',
    prep: async (c) => { await openInst(c, c.keep.synth, 'mix'); showAllValues(c, true); },
    subject: (c) => valuesBox(c, inst(c)),
    around: (c) => [...all(inst(c), '.knob, .fader, .choice, .mix-strip, .mix-head > *, .inst-title > *, .inst-tools > *')],
    states: [0, 1, 0.37, 0.5].map((f) => (/** @type {Ctx} */ c) => { setAll(c, all(inst(c), '.synth-page:not([hidden])')[0] || inst(c), f); }),
    after: async (c) => { showAllValues(c, false); c.d.act('patchInit'); await openInst(c, c.keep.synth, 'sound'); },
  },
  {
    item: 'W1', name: 'synth Effects page: every effect\'s knobs at their lowest, highest and a middle value',
    prep: async (c) => { effectsTo(c, c.keep.synth, ['distortion', 'filter', 'eq', 'delay', 'reverb', 'compressor']); await openInst(c, c.keep.synth, 'fx'); showAllValues(c, true); },
    subject: (c) => valuesBox(c, inst(c)),
    around: (c) => [...all(inst(c), '.knob, .fader, .choice, .fx-module, .fx-head > *, .inst-title > *, .inst-tools > *')],
    states: [0, 1, 0.37, 0.5].map((f) => (/** @type {Ctx} */ c) => { setAll(c, all(inst(c), '.synth-page:not([hidden])')[0] || inst(c), f); }),
    after: async (c) => { showAllValues(c, false); effectsTo(c, c.keep.synth, []); await openInst(c, c.keep.synth, 'sound'); },
  },

  // ------------------------------------------------------------------ the mixer
  // Item 54: skinny strips (number, name on its side with a meter, light, pan knob, fader, slot
  // marks), the tall meter at the left with the picked strip's level and pan as numbers, and the
  // instruments that play into the picked strip above its slots.
  {
    item: 'M1', name: 'mixer: a strip\'s fader dragged across 0 dB (0.0 dB, −12.0 dB, −∞ dB, its top): the number at the tall meter changes, nothing beside it moves',
    prep: async (c) => { await front(c, 'mixer'); c.d.windows.place('mixer', { x: 0, y: 0, w: 1500, h: 640 }); c.d.act('stripSelect', { mixer: '2' }); await c.settle(); },
    subject: (c) => c.q('.mx-big .mx-big-val-num'),
    around: (c) => [...mixerParts(c, 1), ...mixerParts(c, 0), c.q('.mx-strip[data-mixer="2"]'), ...bigParts(c)],
    states: [1, 0.25, 0, 2].map((v) => (/** @type {Ctx} */ c) => { drag(c, 'mix:1', 'volume', Math.min(v, Number((control(c, 'fader', 'mix:1', 'volume') || { dataset: { max: 2 } }).dataset.max))); }),
    after: (c) => { drag(c, 'mix:1', 'volume', 1); letGo(c, 'mix:1', 'volume'); },
  },
  {
    item: 'M1', name: 'mixer: a strip\'s pan knob turned from the middle to hard left and right (C, L100, R50, R100 at the tall meter)',
    subject: (c) => { const v = all(c.q('.mx-big'), '.mx-big-val-num'); return v[1] || null; },
    around: (c) => [...mixerParts(c, 1), c.q('.mx-strip[data-mixer="2"]'), ...bigParts(c)],
    states: [0, -1, 0.5, 1].map((v) => (/** @type {Ctx} */ c) => { drag(c, 'mix:1', 'pan', v); }),
    after: (c) => { drag(c, 'mix:1', 'pan', 0); letGo(c, 'mix:1', 'pan'); },
  },
  {
    item: 'M4', name: 'mixer: picking strips with a short name and no instrument, a long name and three instruments, and the master: the slots, the tall meter and the strips stay put',
    prep: async (c) => {
      c.d.store.request({ op: 'batch', edits: [
        { op: 'mixSet', mixer: 3, key: 'name', value: 'Bo' },
        { op: 'mixSet', mixer: 12, key: 'name', value: LONG_NAME },
        ...[c.keep.synth, c.keep.synth2, c.keep.drums].map((id) => ({ op: 'trackSet', trackId: id, key: 'mixer', value: 12 })),
      ] });
      await c.settle();
    },
    subject: (c) => c.q('.slot-head-name'),
    around: (c) => [c.q('.slot-head-num'), c.q('.slot-who'), c.q('.slot-flow'), ...all(c.q('.slot-list'), '.slot'), c.q('.slot-foot'), ...bigParts(c), ...all(c.q('.mx-strips'), '.mx-strip')],
    states: ['3', '12', '0', '3'].map((n) => (/** @type {Ctx} */ c) => { c.d.act('stripSelect', { mixer: n }); }),
    after: (c) => {
      c.d.store.request({ op: 'batch', edits: [c.keep.synth, c.keep.synth2, c.keep.drums].map((id) => ({ op: 'trackSet', trackId: id, key: 'mixer', value: 0 })) });
    },
  },
  {
    item: 'M5', name: 'mixer: a strip muted, another soloed (the rest dimmed), a third added to the solos, the master\'s limiter sign lit: no strip, light, knob or fader moves',
    prep: (c) => { c.keep.limitOn = false; c.d.act('soloClear'); },
    subject: (c) => {
      // The limiter's sign stays lit a moment after the limiter last worked: shown again right
      // before the look, so a slow (hidden) window cannot let it go out in between.
      if (c.keep.limitOn) showLimit(c);
      return c.q('.mx-master .mx-limit');
    },
    text: (c) => {
      const lim = c.q('.mx-master .mx-limit');
      const lights = all(c.q('.mx-strips'), '.mx-light').slice(0, 5).map((l) => (l.classList.contains('is-muted') ? 'm' : l.classList.contains('is-solo') ? 's' : l.classList.contains('is-quiet') ? 'q' : 'o')).join('');
      return (lim ? (lim.textContent || '') : '') + ' ' + lights;
    },
    around: (c) => [...mixerParts(c, 0), ...mixerParts(c, 1), ...mixerParts(c, 2), ...mixerParts(c, 3), ...bigParts(c), c.q('.win[data-win="mixer"] .win-btns')],
    states: [
      (c) => { c.d.act('stripSelect', { mixer: '1' }); },
      (c) => { c.d.act('stripLight', { mixer: '1', mods: { ctrl: false, shift: false, alt: false } }); },
      (c) => { c.d.act('stripSolo', { mixer: '2', mods: { ctrl: false, shift: false, alt: false } }); },
      (c) => { c.d.act('stripLight', { mixer: '3', mods: { ctrl: true, shift: true, alt: false } }); },
      (c) => { c.keep.limitOn = true; showLimit(c); },
    ],
    after: (c) => {
      c.keep.limitOn = false;
      c.d.act('soloClear');
      if (c.d.song().mixer[1].mute) c.d.act('stripLight', { mixer: '1', mods: { ctrl: false, shift: false, alt: false } });
    },
    sameWidthOk: true,
  },
  {
    item: 'M2', name: 'mixer title bar: the master picked, then a track with a long name (Solo off stays put)',
    prep: async (c) => { c.d.store.request({ op: 'mixSet', mixer: 12, key: 'name', value: LONG_NAME }); c.d.windows.place('mixer', { x: 0, y: 0, w: 560, h: 640 }); await c.settle(); },
    subject: (c) => c.q('.win[data-win="mixer"] .win-sub'),
    around: (c) => [c.q('.win[data-win="mixer"] .mx-solo-off'), c.q('.win[data-win="mixer"] .win-btns'), c.q('.win[data-win="mixer"] .win-title')],
    states: [(c) => { c.d.act('stripSelect', { mixer: '0' }); }, (c) => { c.d.act('stripSelect', { mixer: '12' }); }, (c) => { c.d.act('stripSelect', { mixer: '3' }); }],
  },
  {
    item: 'M3', name: 'mixer: picking a slot opens its effect in its own window (item 116); the strips and the slots stay where they are',
    prep: async (c) => { c.d.windows.place('mixer', { x: 0, y: 0, w: 1500, h: 640 }); c.d.store.request({ op: 'mixFxPut', mixer: 0, slot: 0, effect: { id: c.d.store.newId(), type: 'reverb', on: true, mix: 0.5, params: {}, link: '' } }); c.d.act('stripSelect', { mixer: '0' }); await c.settle(); },
    subject: (c) => c.q('.fxw-name') || c.q('.mx-strips'),
    text: (c) => 'slot ' + c.d.ui().mixerSlot + ' ' + effectWins(c).join(','),
    around: (c) => [...all(c.q('.mx-strips'), '.mx-strip')].slice(0, 6).concat(all(c.q('.slot-list'), '.slot')),
    states: [(c) => { closeEffectWins(c); c.d.ui().mixerSlot = -1; redrawAll(c); }, (c) => { c.d.act('slotPick', { mixer: '0', slot: '0' }); }],
    after: async (c) => { closeEffectWins(c); c.d.ui().mixerSlot = -1; redrawAll(c); },
    sameWidthOk: true,
  },
  // Items 116 and 118: an effect in its own window, with its picture. Its knobs turned, its choices
  // switched and it switched off: the head, the picture and the other controls stay put.
  {
    item: 'F2', name: 'effect window (distortion): every knob at its lowest, highest and a middle value, all values on show',
    prep: async (c) => { await openEffectWin(c, 'distortion'); showAllValues(c, true); },
    subject: (c) => valuesBox(c, c.q('.fxw-body')),
    around: (c) => [c.q('.fxw-picture'), ...kids(c.q('.fxw-head')), ...all(c.q('.fxw-body'), '.knob, .choice, .toggle, .fx-row')],
    states: [0, 1, 0.37, 0.5].map((f) => (/** @type {Ctx} */ c) => { setAll(c, c.q('.fxw-body'), f); }),
    after: (c) => { showAllValues(c, false); },
  },
  {
    item: 'F3', name: 'effect window (distortion): its character through all eight, Auto gain off and on, the effect off and on',
    subject: (c) => c.q('.fxw-body .choice') || c.q('.fxw'),
    text: (c) => (c.q('.fxw-body .choice') || { textContent: '' }).textContent + ' ' + c.qa('.fxw-body .toggle.is-on').length + ' ' + (c.q('.fxw.is-off') ? 'off' : 'on'),
    around: (c) => [c.q('.fxw-picture'), ...kids(c.q('.fxw-head')), ...all(c.q('.fxw-body'), '.knob, .toggle')],
    states: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (/** @type {Ctx} */ c) => { setChoices(c, c.q('.fxw-body'), i); }).concat([
      (c) => { effectFlag(c, 'auto', 0); },
      (c) => { effectFlag(c, 'auto', 1); },
      (c) => { const fx = shownEffect(c); if (fx) c.d.store.request({ op: 'mixFxSet', fxId: fx, key: 'on', value: false }); },
      (c) => { const fx = shownEffect(c); if (fx) c.d.store.request({ op: 'mixFxSet', fxId: fx, key: 'on', value: true }); },
    ]),
    sameWidthOk: true,
  },
  {
    item: 'F4', name: 'effect window: the same window shown with each effect type in turn (its head and the picture keep their size)',
    subject: (c) => c.q('.fxw-name') || c.q('.fxw'),
    around: (c) => [c.q('.fxw-picture'), c.q('.fxw-power'), c.q('.fxw-mix')],
    states: ['eq', 'filter', 'delay', 'reverb', 'compressor', 'limiter', 'clipper', 'pump', 'chorus', 'flanger', 'phaser', 'crusher', 'tape', 'squash', 'utility', 'distortion'].map((t) => (/** @type {Ctx} */ c) => {
      const fx = shownEffect(c);
      if (fx) c.d.store.request({ op: 'mixFxSet', fxId: fx, key: 'type', value: t });
    }),
    after: (c) => { closeEffectWins(c); c.d.ui().mixerSlot = -1; redrawAll(c); },
  },
  // Step 53b: routes between mixer tracks, at the foot of the strips (an arrow, a route knob, the
  // dot of the picked strip, the "goes nowhere" sign over the slot marks) and under the slots.
  {
    item: 'M6', name: 'mixer routes: picking a track that goes nowhere, one with one route, one with seven, and the master: arrows, knobs and lines change, no strip, foot or slot moves',
    prep: async (c) => {
      c.d.windows.place('mixer', { x: 0, y: 0, w: 1500, h: 640 });
      routesSet(c, 2, [1, 3, 4, 5, 6, 7, 8]);
      routesSet(c, 4, []);
      await c.settle();
    },
    subject: (c) => c.q('.slot-foot'),
    around: (c) => [...stripFeet(c), ...all(c.q('.slot-list'), '.slot'), c.q('.slot-foot'), c.q('.slot-who'), ...bigParts(c)],
    states: ['4', '3', '2', '0', '4'].map((n) => (/** @type {Ctx} */ c) => { c.d.act('stripSelect', { mixer: n }); }),
    after: (c) => { routesSet(c, 2, [0]); routesSet(c, 4, [0]); },
    sameWidthOk: true,
  },
  {
    item: 'M7', name: 'mixer routes: the picked track sent into a track, another, then into one only, then nowhere, then the master again (arrows become knobs and back)',
    prep: async (c) => { c.d.act('stripSelect', { mixer: '2' }); await c.settle(); },
    subject: (c) => c.q('.slot-foot'),
    around: (c) => [...stripFeet(c), ...all(c.q('.slot-list'), '.slot'), c.q('.slot-foot'), ...bigParts(c)],
    states: [
      (c) => { c.d.act('stripRouteAdd', { from: '2', to: '5' }); },
      (c) => { c.d.act('stripRouteAdd', { from: '2', to: '6' }); },
      (c) => { c.d.act('stripRouteOnly', { from: '2', to: '6' }); },
      (c) => { c.d.act('stripRouteRemove', { from: '2', to: '6' }); },
      (c) => { c.d.act('stripRouteAdd', { from: '2', to: '0' }); },
    ],
    after: (c) => { routesSet(c, 2, [0]); },
    sameWidthOk: true,
  },
  {
    item: 'M8', name: 'mixer routes: a route knob turned from 0 to 100 % (its value over it while it turns): nothing beside it moves',
    prep: async (c) => { c.d.act('stripSelect', { mixer: '2' }); c.d.act('stripRouteAdd', { from: '2', to: '5' }); await c.settle(); },
    subject: (c) => c.q('.mx-strip[data-mixer="5"] .mx-route-knob .knob-value'),
    around: (c) => [...mixerParts(c, 4), ...mixerParts(c, 5), ...mixerParts(c, 6), c.q('.mx-strip[data-mixer="5"] .mx-route-knob'), ...bigParts(c)],
    states: [0, 0.5, 1, 0.07].map((v) => (/** @type {Ctx} */ c) => { drag(c, 'route:2:5', 'amount', v); }),
    after: (c) => { letGo(c, 'route:2:5', 'amount'); routesSet(c, 2, [0]); },
  },
  {
    item: 'M9', name: 'mixer routes: a track loses its last route (the "goes nowhere" sign over its slot marks) and gets it back, picked and not picked',
    prep: async (c) => { c.d.act('stripSelect', { mixer: '1' }); await c.settle(); },
    subject: (c) => c.q('.mx-strip[data-mixer="4"] .mx-marksrow'),
    text: (c) => { const s = c.q('.mx-strip[data-mixer="4"] .mx-nowhere'); return (s ? 'nowhere' : 'goes') + ' ' + c.d.ui().mixerSel; },
    around: (c) => [...mixerParts(c, 3), ...mixerParts(c, 4), ...mixerParts(c, 5), ...stripFeet(c)],
    states: [
      (c) => { routesSet(c, 4, []); },
      (c) => { routesSet(c, 4, [0]); },
      (c) => { c.d.act('stripSelect', { mixer: '4' }); routesSet(c, 4, []); },
      (c) => { routesSet(c, 4, [0]); },
    ],
    after: (c) => { routesSet(c, 4, [0]); },
    sameWidthOk: true,
  },

  // ------------------------------------------------------------------ the sequencer
  {
    item: 'Q1', name: 'sequencer head: the picked pattern renamed from short to long',
    prep: async (c) => { await front(c, 'sequencer'); },
    subject: (c) => c.q('.seq-pattern-picker .pat-name'),
    around: (c) => [...kidsBut(c.q('.seq-pattern-picker') ? c.q('.seq-pattern-picker').parentElement : null, c.q('.seq-pattern-picker')), c.q('.seq-pattern-picker')],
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
    item: 'Q5', name: 'sequencer head: the pattern\'s length read-out, 2 bars, 12 bars, 3 bars (item 66; the Show tabs and everything beside stay put)',
    subject: (c) => c.q('.seq-len-auto'),
    around: (c) => kidsBut(c.q('.seq-len-auto') ? c.q('.seq-len-auto').parentElement : null, c.q('.seq-len-auto')),
    states: [32, 192, 48].map((n) => (/** @type {Ctx} */ c) => { c.d.store.request({ op: 'patternSet', patternId: c.keep.pid, key: 'lengthSteps', value: n }); }),
    sameWidthOk: true,
  },
  {
    item: 'Q5b', name: 'sequencer head: the length read-out of a length set by hand, 3 beats, 2.5 bars, 13 steps, 12 bars, then Auto (item 126; everything beside stays put)',
    subject: (c) => c.q('.seq-len-auto'),
    around: (c) => kidsBut(c.q('.seq-len-auto') ? c.q('.seq-len-auto').parentElement : null, c.q('.seq-len-auto')),
    states: [12, 40, 13, 192, 0].map((n) => (/** @type {Ctx} */ c) => { c.d.act('patternLength', { steps: n, gesture: 'steady-q5b-' + n }); }),
    after: (c) => { c.d.act('patternLength', { steps: 0, gesture: 'steady-q5b-end' }); },
    sameWidthOk: true,
  },
  {
    item: 'Q6', name: 'sequencer: the end handle on the ruler dragged to 1 bar, 8 bars, 9 beats (items 66, 126: the pattern\'s length set by hand; the grid grows, the head and the corner stay put)',
    subject: (c) => c.q('.pane-sequencer .seq-end-handle'),
    text: (c) => 'grid ' + Math.round((c.q('.pane-sequencer .seq-canvas') || { getBoundingClientRect: () => ({ width: 0 }) }).getBoundingClientRect().width) + ' px',
    around: (c) => [c.q('.pane-sequencer .seq-corner'), c.q('.pane-sequencer .seq-len-auto'), c.q('.pane-sequencer .seq-lane-btn')].filter((e) => !!e),
    states: [16, 128, 36].map((steps) => (/** @type {Ctx} */ c) => { c.d.act('patternLength', { steps, gesture: 'steady-q6-' + steps }); }),
    after: (c) => { c.d.act('patternLength', { steps: 0, gesture: 'steady-q6-end' }); },
    sameWidthOk: true,
  },
  {
    item: 'Q4', name: 'sequencer lane: the value under the pointer (none, then a hit\'s value)',
    prep: (c) => {
      c.d.act('stepSet', { trackId: c.keep.drums, pitch: 36, tick: 0, grid: 24, on: true, phase: 'start', gesture: 'steady-q4' });
      // The lane shows the picked drum's row, so the kit is opened (a kit starts folded to one line).
      c.d.ui().seqKitOpen.add(c.keep.drums);
      c.d.ui().pad[c.keep.drums] = 0;
      if (!c.d.ui().seqLaneOpen) c.d.act('seqLaneToggle');
    },
    subject: (c) => c.q('.seq-lane-value'),
    around: (c) => [c.q('.seq-lane-row'), c.q('.seq-lane-tabs'), c.q('.seq-lane-line')],
    states: [1, 0, 1, 0].map((s) => (/** @type {Ctx} */ c) => { c.d.ui().seqLaneHover = { step: s }; redrawAll(c); }),
    after: (c) => { c.d.ui().seqLaneHover = null; if (c.d.ui().seqLaneOpen) c.d.act('seqLaneToggle'); },
  },
  {
    item: 'Q5', name: 'an instrument’s line: friends come onto it (none, one, three dots at the end of its name; item 56)',
    prep: async (c) => { await front(c, 'sequencer'); },
    subject: (c) => { const l = seqLine(c, c.keep.synth); return l ? l.querySelector('.seq-friends') : null; },
    text: (c) => { const l = seqLine(c, c.keep.synth); return (l ? l.querySelectorAll('.friend-dot').length : 0) + ' dots'; },
    around: (c) => {
      const line = seqLine(c, c.keep.synth);
      return [...kids(line), ...all(line, '.knob, button')];
    },
    states: [0, 1, 3, 0].map((n) => (/** @type {Ctx} */ c) => {
      const p = c.d.ui().presence;
      for (const k of [...p.keys()]) if (k.startsWith('steady-friend')) p.delete(k);
      for (let i = 0; i < n; i++) p.set('steady-friend' + i, { name: 'Friend ' + (i + 1), color: i + 2, p: { sel: c.keep.synth }, at: 0 });
      redrawAll(c);
    }),
    after: (c) => { const p = c.d.ui().presence; for (const k of [...p.keys()]) if (k.startsWith('steady-friend')) p.delete(k); redrawAll(c); },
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
    states: [36, 40, 36].map((pitch) => async (/** @type {Ctx} */ c) => {
      const s = c.d.song();
      const part = s.patterns[c.keep.pid].parts[c.keep.drums];
      const notes = part ? Object.values(part.notes) : [];
      const pads = c.d.defs().drums.pads;
      const want = pitch === 36 ? 0 : pads.findIndex((/** @type {any} */ p) => p.name === 'Closed hat');
      const n = /** @type {any} */ (notes.find((/** @type {any} */ x) => x.pitch === 36 + want) || notes[0]);
      c.d.ui().roll.laneHover = n ? n.id : '';
      redrawAll(c);
      // The lane finds its bars when its picture is drawn: a hidden browser window draws rarely,
      // so wait (up to 4 s) until the read-out names the drum under the pointer.
      const want2 = pitch === 36 ? 'Kick' : 'Closed hat';
      for (let i = 0; i < 160; i++) {
        const r = c.q('.roll-lane-value');
        if (r && (r.textContent || '').startsWith(want2)) break;
        await c.sleep(25);
      }
    }),
    after: (c) => { c.d.ui().roll.laneHover = ''; c.d.ui().roll.sel = new Set(); c.d.ui().roll.laneOpen = false; c.d.act('trackSelect', { id: c.keep.synth }); },
  },

  {
    item: 'R4', name: 'piano roll lane (item 58): the six lanes in turn, a note\u2019s value at its edges ("Mid", "L 100", "R 100", "\u00d74.00", "1000 ms", "Off") under the pointer',
    prep: async (c) => {
      c.d.act('trackSelect', { id: c.keep.synth });
      const part = c.d.song().patterns[c.keep.pid].parts[c.keep.synth];
      const there = part && Object.values(part.notes).find((/** @type {any} */ n) => n.start === 0);
      if (!there) c.d.store.request({ op: 'noteAdd', patternId: c.keep.pid, trackId: c.keep.synth, note: { id: 'steady-r4', start: 0, length: 24, pitch: 60, vel: 0.8 } });
      const p2 = c.d.song().patterns[c.keep.pid].parts[c.keep.synth];
      c.keep.r4 = (/** @type {any} */ (Object.values(p2.notes).find((/** @type {any} */ n) => n.start === 0))).id;
      c.d.ui().roll.laneOpen = true;
      c.d.ui().roll.laneHover = c.keep.r4;
      redrawAll(c);
      await c.settle();
    },
    // The number keeps a room of its own (--roll-lane-value-num-w), so its box may well keep one width.
    subject: (c) => c.q('.roll-lane-value-num'),
    around: (c) => [c.q('.roll-lane-tabs'), c.q('.roll-lane-strip'), c.q('.roll-lane-wrap'), c.q('.roll-lane-value'), c.q('.roll-lane-value-name')],
    states: /** @type {[string, Object<string, number>][]} */ ([
      ['vel', { vel: 1 }], ['chance', { chance: 0.05 }], ['repeat', { repeat: 4 }], ['pan', { pan: 0 }], ['pan', { pan: -1 }], ['pan', { pan: 1 }],
      ['release', { release: 4 }], ['release', { release: 0.25 }], ['slide', { slide: 1000 }], ['slide', { slide: 0 }],
    ]).map(([lane, changes]) => async (/** @type {Ctx} */ c) => {
      c.d.store.request({ op: 'noteSet', patternId: c.keep.pid, trackId: c.keep.synth, noteId: c.keep.r4, changes });
      c.d.act('tabSelect', { group: 'rollLane', id: lane });
      c.d.ui().roll.laneHover = c.keep.r4;
      redrawAll(c);
      // The lane finds its bars when its picture is drawn (rarely, in a hidden window): wait for a value.
      for (let i = 0; i < 160; i++) {
        const r = c.q('.roll-lane-value-num');
        if (r && (r.textContent || '') !== '') break;
        await c.sleep(25);
      }
    }),
    after: (c) => {
      c.d.store.request({ op: 'noteSet', patternId: c.keep.pid, trackId: c.keep.synth, noteId: c.keep.r4, changes: { vel: 0.8, chance: 1, repeat: 1, pan: 0, release: 1, slide: 0 } });
      c.d.act('tabSelect', { group: 'rollLane', id: 'vel' });
      c.d.ui().roll.laneHover = ''; c.d.ui().roll.laneOpen = false;
      redrawAll(c);
    },
    sameWidthOk: true,
  },
  {
    item: 'R5', name: 'piano roll lane on a kit (item 58): "Does nothing on a kit" comes with Release and Slide and goes with Pan (the tabs and the read-out stay put)',
    prep: async (c) => {
      c.d.act('trackSelect', { id: c.keep.drums });
      c.d.ui().roll.laneOpen = true;
      redrawAll(c);
      await c.settle();
    },
    subject: (c) => c.q('.roll-lane-hint'),
    around: (c) => [c.q('.roll-lane-tabs'), c.q('.roll-lane-value'), c.q('.roll-lane-wrap')],
    states: ['pan', 'release', 'slide', 'vel'].map((lane) => (/** @type {Ctx} */ c) => { c.d.act('tabSelect', { group: 'rollLane', id: lane }); }),
    after: (c) => { c.d.ui().roll.laneOpen = false; c.d.act('trackSelect', { id: c.keep.synth }); },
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
    // The Block button itself (since the zooms and Compact moved into the title bar, Fit comes first in the window).
    subject: (c) => c.q('.pane-playlist .pl-block-btn'),
    around: (c) => { const b = c.q('.pane-playlist .pl-block-btn'); return [...kids(b ? b.parentElement : null), ...all(c.q('.pane-playlist'), '.win-bar-end .pl-head-btn')]; },
    states: [1, 3, 12, 1].map((n) => (/** @type {Ctx} */ c) => { c.d.ui().playlist.picked = new Set(Array.from({ length: n }, (_, i) => 'steady' + i)); redrawAll(c); }),
    after: (c) => { c.d.ui().playlist.picked = new Set(); redrawAll(c); },
  },
  {
    item: 'P5', name: 'the playlist\'s tool row (item 95): each tool picked, the snap set to its shortest and longest names, its menu open: the row and the head stay put',
    prep: async (c) => { await front(c, 'playlist'); },
    subject: (c) => c.q('.pane-playlist .pl-snap-btn'),
    text: (c) => c.d.ui().playlist.tool + ' / ' + c.d.ui().playlist.snap,
    around: (c) => [...all(c.q('.pane-playlist'), '.pl-tool-row button'), ...kids(c.q('.pane-playlist .pl-tool-row') ? /** @type {any} */ (c.q('.pane-playlist .pl-tool-row')).parentElement : null)]
      .filter((e) => !e.closest('.pl-snap-pop')),
    states: [['draw', 'beat'], ['paint', 'beat6'], ['mute', 'none'], ['slice', 'markers'], ['select', 'bar'], ['play', 'step'], ['draw', 'beat']].map(([tool, snap]) => (/** @type {Ctx} */ c) => {
      c.d.act('tabSelect', { group: 'plTool', id: tool });
      c.d.ui().playlist.snap = snap;
      c.d.ui().openChoice = tool === 'slice' ? 'pl|snap' : '';
      redrawAll(c);
    }),
    after: (c) => { c.d.ui().openChoice = ''; c.d.ui().playlist.snap = 'beat'; c.d.act('tabSelect', { group: 'plTool', id: 'draw' }); redrawAll(c); },
    // The magnet keeps one width whatever snap it names (its names are stacked), so its width never changes.
    sameWidthOk: true,
  },

  // ------------------------------------------------------------------ the whole desk at once
  {
    item: 'W4', name: 'the desk: every knob, fader and number box outside the instrument window (sequencer lines, mixer strips, top bar) at its lowest, highest and a middle value, all values on show',
    prep: async (c) => {
      c.d.windows.layout('default');
      await c.settle();
      showAllValues(c, true);
    },
    subject: (c) => valuesBox(c, c.doc.getElementById('game')),
    around: (c) => all(c.doc.getElementById('game'), 'button, .knob, .fader, .numbox, .choice, input, .mx-strip, .seq-name, .win-bar, .pane-tools').filter((e) => !e.closest('.inst-window')),
    states: [0, 1, 0.37, 0.5].map((f) => (/** @type {Ctx} */ c) => {
      const desk = knobsAndFaders(c.doc.getElementById('game')).filter((e) => !e.closest('.inst-window') && !/^(roll|pl|seq)$/.test(e.dataset.scope || ''));
      for (const el of desk) c.d.act('paramChange', { target: { scope: el.dataset.scope, param: el.dataset.param }, value: at(el, f), phase: 'end', gesture: 'steady-desk-' + f + el.dataset.scope + el.dataset.param });
    }),
    after: (c) => { showAllValues(c, false); },
  },

  {
    item: 'B2', name: 'an instrument’s line in the sequencer: renamed long, its swing share badge appears, its mixer number goes M to 12 (item 56: the track list is gone)',
    prep: async (c) => { c.d.windows.layout('default'); if (!c.d.ui().browserOpen) c.d.act('paneToggle', { id: 'browser' }); await c.settle(); },
    subject: (c) => { const l = seqLine(c, c.keep.synth); return l ? l.querySelector('.seq-track-name-text') : null; },
    text: (c) => { const t = c.d.song().tracks[c.keep.synth]; return t.name + ' ' + t.swing + ' ' + t.mixer; },
    around: (c) => {
      const line = seqLine(c, c.keep.synth);
      return [...kids(line).filter((e) => !e.classList.contains('seq-track-name') && !e.classList.contains('seq-swing-badge')), ...all(line, '.knob, button').filter((e) => !e.classList.contains('seq-track-name'))];
    },
    states: [
      (c) => { c.d.store.request({ op: 'batch', edits: [{ op: 'trackSet', trackId: c.keep.synth, key: 'name', value: 'Bo' }, { op: 'trackSet', trackId: c.keep.synth, key: 'swing', value: 1 }, { op: 'trackSet', trackId: c.keep.synth, key: 'mixer', value: 0 }] }); },
      (c) => { c.d.store.request({ op: 'batch', edits: [{ op: 'trackSet', trackId: c.keep.synth, key: 'name', value: LONG_NAME }, { op: 'trackSet', trackId: c.keep.synth, key: 'swing', value: 0.35 }, { op: 'trackSet', trackId: c.keep.synth, key: 'mixer', value: 12 }] }); },
      (c) => { c.d.store.request({ op: 'batch', edits: [{ op: 'trackSet', trackId: c.keep.synth, key: 'name', value: 'Bo' }, { op: 'trackSet', trackId: c.keep.synth, key: 'swing', value: 1 }, { op: 'trackSet', trackId: c.keep.synth, key: 'mixer', value: 0 }] }); },
    ],
  },
  {
    item: 'B3', name: 'the sequencer’s last line: the count goes 3 / 16 to 10 / 16 (the + buttons stay put within the line, which itself moves down as lines are added; item 56)',
    subject: (c) => c.q('.seq-name-new .seq-new-count'),
    around: (c) => { const l = c.q('.seq-name-new'); return within([...kids(l).filter((e) => !e.classList.contains('seq-new-count')), ...all(l, '.seq-new-btn')], l); },
    states: [3, 9, 10, 3].map((n) => (/** @type {Ctx} */ c) => {
      const s = c.d.song();
      while (s.trackOrder.length < n) c.d.act('trackAdd', { kind: 'drums' });
      const extra = s.trackOrder.filter((/** @type {string} */ id) => ![c.keep.synth, c.keep.synth2, c.keep.drums, c.keep.sampler].includes(id));
      while (s.trackOrder.length > n && extra.length) c.d.store.request({ op: 'trackRemove', trackId: extra.pop() });
    }),
  },
  // ------------------------------------------------------------------ batch 2 (items 22 H, 79)
  {
    item: 'P3', name: 'Follow off, on (item 22 H): the Playlist\'s and the Piano roll\'s heads stay put, the switch in both too',
    prep: async (c) => { c.d.windows.layout('default'); c.d.windows.show('pianoroll'); await c.settle(); },
    subject: (c) => c.q('.pane-playlist .follow-btn'),
    text: (c) => (c.d.ui().follow ? 'on' : 'off') + ' / ' + all(c.doc.body, '.follow-btn.is-on').length + ' lit',
    around: (c) => {
      const pl = c.q('.pane-playlist .follow-btn');
      const roll = c.q('.pane-pianoroll .follow-btn');
      return [...kids(pl ? pl.parentElement : null), ...kids(roll ? roll.parentElement : null)];
    },
    states: [false, true].map((on) => (/** @type {Ctx} */ c) => { if (c.d.ui().follow !== on) c.d.act('followToggle'); }),
    after: (c) => { if (!c.d.ui().follow) c.d.act('followToggle'); },
    sameWidthOk: true,
  },
  {
    item: 'P4', name: 'the loop region on the playlist\'s ruler drawn, resized, moved, turned off (item 79; the head stays put)',
    prep: async (c) => { await front(c, 'playlist'); c.keep.loop0 = Object.assign({}, c.d.sessionStore.session.loop); },
    subject: (c) => c.q('.pane-playlist .pl-canvas'),
    text: (c) => { const l = c.d.sessionStore.session.loop; return (l.on ? 'on ' : 'off ') + l.startStep + '-' + l.endStep; },
    around: (c) => { const b = all(c.q('.pane-playlist'), '.pl-head-btn')[0]; return [...kids(b ? b.parentElement : null), ...all(c.q('.pane-playlist'), '.pl-head-btn')]; },
    states: [
      (c) => { c.d.act('loopSet', { startStep: 16, endStep: 48, phase: 'end' }); },
      (c) => { c.d.act('loopSet', { startStep: 8, endStep: 48, phase: 'end' }); },
      (c) => { c.d.act('loopSet', { startStep: 64, endStep: 104, phase: 'end' }); },
      (c) => { c.d.act('loopSet', { startStep: 64, endStep: 104, on: false, phase: 'end' }); },
    ],
    after: (c) => { const l = c.keep.loop0; c.d.sessionStore.request({ op: 'loopSet', on: l.on, startStep: l.startStep, endStep: l.endStep }); },
    sameWidthOk: true,
  },
  // ------------------------------------------------------------------ item 121: the × on a tray bar
  {
    item: 'W6', name: 'a bar in the Instruments tray (item 121): its track renamed short and long (its ×, its meter and the other bars stay put)',
    prep: async (c) => { c.keep.trayTrack = c.d.ui().win.inst.bars[0] || ''; c.keep.trayName = c.keep.trayTrack ? c.d.song().tracks[c.keep.trayTrack].name : ''; await c.settle(); },
    subject: (c) => c.q('.tray-bar[data-id="' + c.keep.trayTrack + '"] .tray-bar-name'),
    around: (c) => { const b = c.q('.tray-bar[data-id="' + c.keep.trayTrack + '"]'); return [b, b ? b.querySelector('.tray-bar-x') : null, b ? b.querySelector('.meter-h') : null, ...c.qa('.tray-bar').filter((e) => e !== b)].filter((e) => !!e); },
    states: ['Bo', LONG_NAME, 'Bo'].map((name) => (/** @type {Ctx} */ c) => { if (c.keep.trayTrack) c.d.store.request({ op: 'trackSet', trackId: c.keep.trayTrack, key: 'name', value: name }); }),
    after: (c) => { if (c.keep.trayTrack) c.d.store.request({ op: 'trackSet', trackId: c.keep.trayTrack, key: 'name', value: c.keep.trayName }); },
  },
  // ------------------------------------------------------------------ items 106, 107, 112: scroll strips
  ...[['P6', 'playlist', 'playlist', '.pl-canvas'], ['Q9', 'sequencer', 'seq', '.seq-corner'], ['R6', 'pianoroll', 'roll', '.roll-canvas']].map(([item, pane, view, canvas]) => /** @type {Case} */ ({
    item, name: 'the ' + pane + '\'s scroll strip (items 106, 107, 112): scrolled to the start, along, far, back to the start, and zoomed by the thumb\'s end (the strip, the ruler, the head and the grid stay put)',
    prep: async (c) => { await front(c, pane); if (pane === 'sequencer') c.d.act('seqShow', { steps: 128 }); await c.settle(); },
    subject: (c) => c.q('.pane-' + pane + ' .scroll-strip-thumb'),
    text: (c) => { const t = /** @type {HTMLElement|null} */ (c.q('.pane-' + pane + ' .scroll-strip-thumb')); return t ? t.style.left + ' ' + t.style.width : ''; },
    around: (c) => {
      const strip = c.q('.pane-' + pane + ' .scroll-strip');
      const tools = c.q('.pane-' + pane + ' .pane-tools');
      return [strip, c.q('.pane-' + pane + ' ' + canvas), ...kids(tools)];
    },
    states: [0, 24, 400, 0].map((to) => (/** @type {Ctx} */ c) => { c.d.act('viewChange', { view, dx: 0, dy: 0, zoom: 1, anchor: 0, toStart: view === 'seq' ? to * 4 : to }); })
      .concat(view === 'seq' ? [] : [(/** @type {Ctx} */ c) => { c.d.act('viewChange', { view, dx: 0, dy: 0, zoom: 1, anchor: 0, toStart: 0, toVisible: 32 }); }]),
    after: (c) => { c.d.act('viewChange', { view, dx: 0, dy: 0, zoom: 1, anchor: 0, toStart: 0 }); },
    sameWidthOk: true,
  })),
  // ------------------------------------------------------------------ item 74: Compact
  {
    item: 'Q7', name: 'Compact on, off, on (item 74): the Sequencer\'s and the Playlist\'s heads stay put, the switch in both too',
    prep: async (c) => { c.d.windows.layout('default'); await c.settle(); },
    subject: (c) => c.q('.pane-sequencer .compact-btn'),
    text: (c) => (c.d.ui().compact ? 'on' : 'off') + ' / ' + all(c.doc.body, '.compact-btn.is-on').length + ' lit',
    around: (c) => {
      const seq = c.q('.pane-sequencer .compact-btn');
      const pl = c.q('.pane-playlist .compact-btn');
      return [...kids(seq ? seq.parentElement : null), ...kids(pl ? pl.parentElement : null)];
    },
    states: [true, false, true].map((on) => (/** @type {Ctx} */ c) => { if (c.d.ui().compact !== on) c.d.act('compactToggle'); }),
    sameWidthOk: true,
  },
  ...[false, true].map((on) => /** @type {Case} */ ({
    item: 'Q8', name: 'an instrument’s line with Compact ' + (on ? 'on' : 'off') + ' (item 74): renamed short and long, its swing badge, its mixer number M to 12 (the controls stay put)',
    prep: async (c) => { if (c.d.ui().compact !== on) c.d.act('compactToggle'); await front(c, 'sequencer'); },
    subject: (c) => { const l = seqLine(c, c.keep.synth); return l ? l.querySelector('.seq-track-name-text') : null; },
    text: (c) => { const t = c.d.song().tracks[c.keep.synth]; return t.name + ' ' + t.swing + ' ' + t.mixer; },
    around: (c) => {
      const line = seqLine(c, c.keep.synth);
      return [...kids(line).filter((e) => !e.classList.contains('seq-track-name') && !e.classList.contains('seq-swing-badge')), ...all(line, '.knob, button').filter((e) => !e.classList.contains('seq-track-name')), c.q('.seq-names'), c.q('.seq-canvas')];
    },
    states: [
      (c) => { c.d.store.request({ op: 'batch', edits: [{ op: 'trackSet', trackId: c.keep.synth, key: 'name', value: 'Bo' }, { op: 'trackSet', trackId: c.keep.synth, key: 'swing', value: 1 }, { op: 'trackSet', trackId: c.keep.synth, key: 'mixer', value: 0 }] }); },
      (c) => { c.d.store.request({ op: 'batch', edits: [{ op: 'trackSet', trackId: c.keep.synth, key: 'name', value: LONG_NAME }, { op: 'trackSet', trackId: c.keep.synth, key: 'swing', value: 0.35 }, { op: 'trackSet', trackId: c.keep.synth, key: 'mixer', value: 12 }] }); },
      (c) => { c.d.store.request({ op: 'batch', edits: [{ op: 'trackSet', trackId: c.keep.synth, key: 'name', value: 'Bo' }, { op: 'trackSet', trackId: c.keep.synth, key: 'swing', value: 1 }, { op: 'trackSet', trackId: c.keep.synth, key: 'mixer', value: 0 }] }); },
    ],
    after: (c) => { if (!c.d.ui().compact) c.d.act('compactToggle'); },
  })),
  ...[false, true].map((on) => /** @type {Case} */ ({
    item: 'P2', name: 'the pattern list with Compact ' + (on ? 'on' : 'off') + ' (item 74): the picked pattern renamed short and long (its mark, its menu button, the + and the timeline stay put)',
    prep: async (c) => { if (c.d.ui().compact !== on) c.d.act('compactToggle'); await front(c, 'playlist'); },
    subject: (c) => c.q('.pl-side .pat-row.is-picked .pat-name'),
    around: (c) => {
      const row = c.q('.pl-side .pat-row.is-picked');
      return [...kidsBut(row, row ? row.querySelector('.pat-name') : null), c.q('.pl-side .pat-add'), c.q('.pl-side'), c.q('.pl-names'), c.q('.pl-canvas')];
    },
    states: ['P', LONG_NAME, 'Verse'].map((n) => (/** @type {Ctx} */ c) => { c.d.store.request({ op: 'patternSet', patternId: c.keep.pid, key: 'name', value: n }); }),
    after: (c) => { if (!c.d.ui().compact) c.d.act('compactToggle'); },
  })),
  {
    item: 'B1', name: 'the browser column: the count of loaded sounds grows to two lines (the "Load from my PC…" button stays put)',
    prep: async (c) => {
      if (!c.d.ui().browserOpen) c.d.act('paneToggle', { id: 'browser' });
      // Item 94: This song's sounds starts folded; open it for this case and fold it back after.
      c.keep.ownFolded = c.d.ui().browserFolded.includes('own');
      if (c.keep.ownFolded) c.d.act('browserFold', { id: 'own' });
      await c.settle();
    },
    after: (c) => { if (c.keep.ownFolded && !c.d.ui().browserFolded.includes('own')) c.d.act('browserFold', { id: 'own' }); },
    subject: (c) => c.q('.own-list-browser .own-use'),
    around: (c) => [c.q('.own-list-browser .own-load'), ...all(c.q('.side'), '.own-empty, .pill-btn').slice(0, 8)],
    states: [[0, 0], [12, 14.5e6], [3, 2e6]].map(([count, bytes]) => (/** @type {Ctx} */ c) => { Object.assign(c.d.ui().ownSounds.use, { count, bytes }); redrawAll(c); }),
  },

  // ------------------------------------------------------------------ the sampler
  {
    item: 'A1', name: 'sampler head: the wave zoomed in and out ("Whole sound" comes and goes)',
    prep: async (c) => {
      c.keep.sampler = c.d.sampler.addSampler('pad-swell');
      await openInst(c, c.keep.sampler, 'sound');
    },
    subject: (c) => c.q('.smp-fit') || c.q('.smp-blk-sample .blk-head'),
    text: (c) => { const v = c.d.ui().waveView[c.keep.sampler]; return v ? 'zoomed ' + v.from + '–' + v.to : 'whole'; },
    around: (c) => [...kids(c.q('.smp-blk-sample .blk-head')), c.q('.smp-own-file'), c.q('.smp-sound-box'), c.q('.smp-wave-pic')],
    states: [
      (c) => { delete c.d.ui().waveView[c.keep.sampler]; redrawAll(c); },
      (c) => { c.d.ui().waveView[c.keep.sampler] = { from: 0.2, to: 0.45 }; redrawAll(c); },
      (c) => { delete c.d.ui().waveView[c.keep.sampler]; redrawAll(c); },
    ],
    sameWidthOk: true,
  },
  {
    item: 'A1', name: 'sampler head: another sound (its name and the line about it change length)',
    subject: (c) => c.q('.smp-sound-info'),
    around: (c) => [...kids(c.q('.smp-blk-sample .blk-head')).filter((e) => !e.classList.contains('smp-sound-info')), c.q('.smp-sound-box'), c.q('.smp-own-file'), c.q('.smp-wave-pic')],
    states: ['kick', 'pad-swell', 'noise-sweep', 'kick'].map((id) => (/** @type {Ctx} */ c) => { c.d.sampler.setSound(c.keep.sampler, id); }),
  },
  {
    item: 'A3', name: 'sampler Pitch: the root key dragged ("C4 middle C" to "F#-1 key 6" to "G9 key 127")',
    subject: (c) => c.q('.smp-root-name'),
    text: (c) => { const l = c.q('.smp-root-line'); return l ? all(l, '.smp-root-name, .smp-root-say').map((e) => e.textContent).join(' ') : ''; },
    around: (c) => {
      const line = c.q('.smp-root-line');
      return [...kids(line).filter((e) => !e.classList.contains('smp-root-name') && !e.classList.contains('smp-root-say')), ...kids(line ? line.parentElement : null).filter((e) => e !== line), c.q('.smp-keys')];
    },
    states: [60, 6, 127, 61].map((v) => (/** @type {Ctx} */ c) => { drag(c, c.keep.sampler, 'pitch.root', v); }),
    after: (c) => { drag(c, c.keep.sampler, 'pitch.root', 60); letGo(c, c.keep.sampler, 'pitch.root'); },
  },
  {
    item: 'A4', name: 'sampler: "Reading the file…" and a refusal over the wave (the wave stays put)',
    subject: (c) => c.q('.smp-load-note') || c.q('.smp-wave-pic'),
    text: (c) => { const n = c.q('.smp-load-note'); return n ? n.textContent || '' : 'none'; },
    around: (c) => [c.q('.smp-wave-pic'), c.q('.smp-sample-face'), c.q('.smp-blk-sample .blk-head')],
    states: [
      (c) => { c.d.ui().ownSounds.busy = ''; c.d.ui().ownSounds.note = null; redrawAll(c); },
      (c) => { c.d.ui().ownSounds.busy = 'smp:' + c.keep.sampler; redrawAll(c); },
      (c) => { c.d.ui().ownSounds.busy = ''; c.d.ui().ownSounds.note = { text: 'This file is 14.0 seconds long. A loaded sound may be at most 10 seconds: cut it shorter and load it again.', error: true, place: 'smp:' + c.keep.sampler, at: 1 }; redrawAll(c); },
    ],
    after: (c) => { c.d.ui().ownSounds.busy = ''; c.d.ui().ownSounds.note = null; redrawAll(c); },
    sameWidthOk: true,
  },
  {
    item: 'W5', name: 'sampler head: a friend\'s sound on its way, 3 % then 99 %, then asked for, then missing, then here',
    prep: async (c) => {
      const r = await c.d.sounds.load([Array.from({ length: 4800 }, (_, i) => Math.sin(i / 9) * 0.3)], 48000, 'Steady tone');
      c.keep.ownId = r.id;
      c.d.sounds.use(c.keep.sampler, r.id);
    },
    subject: (c) => c.q('.smp-sound-mark'),
    text: (c) => { const m = c.doc.querySelector('.smp-sound-mark'); return m && !m.classList.contains('is-unseen') ? m.textContent || '' : 'no mark'; },
    around: (c) => [...kids(c.q('.smp-blk-sample .blk-head')).filter((e) => !e.classList.contains('smp-sound-mark')), c.q('.smp-sound-box'), c.q('.smp-sound-info'), c.q('.smp-own-file')],
    states: /** @type {[string, number][]} */ ([['here', 0], ['arriving', 3], ['arriving', 99], ['waiting', 0], ['missing', 0], ['here', 0]]).map(([state, pct]) => (/** @type {Ctx} */ c) => {
      const st = c.d.ui().ownSounds.states[c.keep.ownId];
      if (st) Object.assign(st, { state, got: pct, total: 100, why: 'declined', text: 'Missing sound: a friend loaded it and you do not take sounds from friends.' });
      redrawAll(c);
    }),
    sameWidthOk: true,
  },
  {
    item: 'W1', name: 'sampler: every knob at its lowest, highest and a middle value, all values on show',
    prep: (c) => { c.d.sampler.setSound(c.keep.sampler, 'pad-swell'); showAllValues(c, true); },
    subject: (c) => valuesBox(c, inst(c)),
    around: (c) => [...all(inst(c), '.knob, .blk, .choice, .fader, .mz, .blk-head > *, .inst-title > *, .inst-tools > *')],
    states: [0, 1, 0.37, 0.5].map((f) => (/** @type {Ctx} */ c) => { setAll(c, inst(c), f); }),
    after: (c) => { showAllValues(c, false); c.d.act('patchInit'); },
  },
  {
    item: 'W2', name: 'sampler: every choice through its first entries and its last',
    subject: (c) => choiceTexts(c),
    around: (c) => [...all(inst(c), '.choice, .choice-box, .blk, .blk-head > *, .knob')],
    states: [0, 1, 2, 99].map((i) => (/** @type {Ctx} */ c) => { setChoices(c, inst(c), i); }),
    after: (c) => { c.d.act('patchInit'); },
  },

  // ------------------------------------------------------------------ the drum panel
  {
    item: 'D1', name: 'drum panel "Plays": its drum, a built-in sound, a sound on its way (3 %), a missing one with its fix button',
    prep: async (c) => { c.d.ui().pad[c.keep.drums] = 4; await openInst(c, c.keep.drums); },
    subject: (c) => c.q('.pad-plays'),
    text: (c) => all(c.q('.pad-plays'), '.choice-name-text, .pad-plays-note, .own-mark-text, .pad-own-fix').map((e) => e.textContent).join('|'),
    around: (c) => [c.q('.pad-plays'), c.q('.pad-plays-box'), c.q('.pad-own-file'), ...all(c.q('.sec-padsound'), '.knob').slice(0, 12)],
    states: [
      (c) => { c.d.sampler.padSound(c.keep.drums, c.d.defs().drums.pads[4].id, ''); },
      (c) => { c.d.sampler.padSound(c.keep.drums, c.d.defs().drums.pads[4].id, 'bass-stab'); },
      (c) => { c.d.sounds.pad(c.keep.drums, c.d.defs().drums.pads[4].id, c.keep.ownId); const st = c.d.ui().ownSounds.states[c.keep.ownId]; if (st) Object.assign(st, { state: 'arriving', got: 3, total: 100 }); redrawAll(c); },
      (c) => { const st = c.d.ui().ownSounds.states[c.keep.ownId]; if (st) Object.assign(st, { state: 'missing', why: 'declined', text: 'Missing sound: a friend loaded it and you do not take sounds from friends. Say yes in Settings to hear it.' }); redrawAll(c); },
    ],
    after: (c) => { c.d.sampler.padSound(c.keep.drums, c.d.defs().drums.pads[4].id, ''); const st = c.d.ui().ownSounds.states[c.keep.ownId]; if (st) st.state = 'here'; redrawAll(c); },
  },
  {
    item: 'D3', name: 'drum panel: the picked pad renamed from short to long (the panel\'s tools stay put)',
    subject: (c) => c.q('.sec-padsound .panel-title'),
    around: (c) => [c.q('.sec-padsound .panel-tools'), ...kids(c.q('.sec-padsound .panel-tools'))],
    states: ['Ki', LONG_NAME.slice(0, 24), 'Clap'].map((n) => (/** @type {Ctx} */ c) => { c.d.store.request({ op: 'padName', trackId: c.keep.drums, pad: c.d.defs().drums.pads[4].id, name: n }); }),
  },
  {
    item: 'W1', name: 'drum panel: every knob at its lowest, highest and a middle value, all values on show',
    prep: (c) => { showAllValues(c, true); },
    subject: (c) => valuesBox(c, inst(c)),
    around: (c) => [...all(inst(c), '.knob, .panel, .choice, .panel-head > *, .inst-title > *, .inst-tools > *, .pad')],
    states: [0, 1, 0.37, 0.5].map((f) => (/** @type {Ctx} */ c) => { setAll(c, inst(c), f); }),
    after: (c) => { showAllValues(c, false); },
  },
  {
    item: 'D2', name: 'drum panel: every choice through its first entries and its last',
    subject: (c) => choiceTexts(c),
    around: (c) => [...all(inst(c), '.choice, .choice-box, .knob, .panel-head > *')],
    states: [0, 1, 2, 99].map((i) => (/** @type {Ctx} */ c) => { setChoices(c, inst(c), i); }),
  },

  // ------------------------------------------------------------------ the effects rack
  {
    item: 'F1', name: 'effects rack head: Paste appears after a copy, and the count goes 1 / 8 to 2 / 8',
    prep: async (c) => { effectsTo(c, c.keep.synth, ['reverb']); await openInst(c, c.keep.synth, 'fx'); },
    subject: (c) => c.q('.fx-head'),
    text: (c) => all(c.q('.fx-head'), '.panel-tag, .fx-paste:not(.is-unseen)').map((e) => e.textContent).join(' '),
    around: (c) => [...kids(c.q('.fx-head')).filter((e) => !e.classList.contains('fx-paste') && !e.classList.contains('topbar-spacer'))],
    states: [
      (c) => { c.d.ui().fxClip = null; redrawAll(c); },
      (c) => { c.d.ui().fxClip = { type: 'delay', name: 'Delay', on: true, params: {}, link: '' }; redrawAll(c); },
      (c) => { c.d.act('fxAdd', { chain: c.keep.synth, kind: 'delay' }); },
    ],
    after: async (c) => { c.d.ui().fxClip = null; effectsTo(c, c.keep.synth, []); await openInst(c, c.keep.synth, 'sound'); },
    sameWidthOk: true,
  },

  // ------------------------------------------------------------------ Export, the Online panel
  {
    item: 'E1', name: 'Export: "This pattern" shows the repeat tabs (Bits, Rate and Export stay put)',
    prep: (c) => { if (c.d.ui().menu !== 'export') c.d.act('menu', { id: 'export' }); },
    subject: (c) => c.q('.export-go'),
    text: (c) => c.d.ui().tabs.wavRange || 'song',
    around: (c) => [c.q('.export-go'), ...all(c.q('.export-go') ? c.q('.export-go').parentElement : null, '.tabs').filter((e) => !e.querySelector('[data-group="wavRepeat"]'))],
    states: ['song', 'pattern', 'song'].map((r) => (/** @type {Ctx} */ c) => { c.d.act('tabSelect', { group: 'wavRange', id: r }); }),
    after: (c) => { c.d.act('menu', { id: 'export' }); },
    sameWidthOk: true,
  },
  {
    item: 'O1', name: 'Online panel in a room: "Sending … 40%" lines come and go (Leave stays put)',
    prep: (c) => {
      c.d.ui().online = { role: 'host', phase: 'open', code: 'KX7Q', players: [{ id: 'a', name: 'Jon', color: 0, host: true, sounds: true }, { id: 'b', name: 'Bo', color: 3, sounds: true }], me: 'a', link: true, reason: '' };
      if (c.d.ui().menu !== 'online') c.d.act('menu', { id: 'online' });
    },
    subject: (c) => c.q('.menu-online'),
    text: (c) => all(c.q('.menu-online'), '.room-move-text').map((e) => e.textContent).join('|') || 'none',
    around: (c) => [...all(c.q('.menu-online'), '.online-inside .pill-btn, .room-code, .room-players')],
    states: [0, 1, 2, 0].map((n) => (/** @type {Ctx} */ c) => {
      c.d.ui().ownSounds.sending = [{ id: 's1', name: 'Big Kick', to: 'Bo', pct: 40 }, { id: 's2', name: 'Glass Chord with a long name', to: 'Bo', pct: 7 }].slice(0, n);
      redrawAll(c);
    }),
    sameWidthOk: true,
  },
  {
    item: 'O2', name: 'Online panel in a room: the room note changes ("open" to "host cannot be reached…"; nothing else in the panel moves)',
    subject: (c) => c.q('.online-words'),
    // (The button "Leave and join again" comes with the note that asks for it: not a neighbour.)
    around: (c) => [...all(c.q('.menu-online'), '.online-sounds .switch, .online-sounds, .online-inside .pill-btn, .room-code, .room-players')].filter((e) => e.textContent !== 'Leave and join again'),
    states: ['', 'hostLost', 'outOfStep', ''].map((reason) => (/** @type {Ctx} */ c) => { c.d.ui().online = Object.assign({}, c.d.ui().online, { reason, role: 'guest' }); redrawAll(c); }),
    after: (c) => { c.d.ui().ownSounds.sending = []; c.d.ui().online = null; c.d.act('menu', { id: 'online' }); },
  },

  // ------------------------------------------------------------------ batch 3: My sounds, Settings
  {
    item: 'B3a', name: '"Save as my preset": a name My sounds already has is typed ("Save" turns "Replace", the line under the field says so; Cancel and the field stay put)',
    prep: (c) => {
      const mine = c.d.defs().mine;
      if (mine && !mine.some((/** @type {any} */ p) => p.id === 'steady1')) mine.push({ id: 'steady1', name: 'Steady Bass', kind: 'synth', tag: '', params: {}, mods: [], lfos: [], sound: null, savedAt: '' });
      c.d.act('mineAsk', { id: trackOf(c, 'synth') });
    },
    subject: (c) => c.q('.mine-ask-save'),
    around: (c) => [c.q('.mine-ask-cancel'), c.q('.mine-ask-name'), c.q('.mine-ask-pop .agree-foot')].filter(Boolean),
    states: ['Fresh name', 'steady bass', 'Fresh name'].map((name) => (/** @type {Ctx} */ c) => {
      const f = /** @type {HTMLInputElement|null} */ (c.q('.mine-ask-name'));
      if (f) { f.value = name; f.dispatchEvent(new c.win.Event('input', { bubbles: true })); }
    }),
    after: (c) => {
      c.d.act('cancel');
      const mine = c.d.defs().mine;
      const i = mine ? mine.findIndex((/** @type {any} */ p) => p.id === 'steady1') : -1;
      if (i >= 0) mine.splice(i, 1);
    },
  },
  {
    item: 'B3b', name: 'Settings: the piano roll snap picked (the lit button moves; the buttons and the rows under them stay put)',
    prep: (c) => { if (c.d.ui().menu !== 'settings') c.d.act('menu', { id: 'settings' }); },
    subject: (c) => c.q('.prefs-pick[data-key="rollSnap"].is-on'),
    text: (c) => String(c.d.ui().prefs.rollSnap),
    around: (c) => [...all(c.q('.prefs-setting'), '.prefs-pick, .prefs-name')],
    states: ['96', '8', '24'].map((v) => (/** @type {Ctx} */ c) => { c.d.act('settingPick', { key: 'rollSnap', value: v }); }),
    after: (c) => { c.d.act('menu', { id: 'settings' }); },
    sameWidthOk: true,
  },

  // Batch 6 (item 23 F): the shortcut help screen narrowed by its search (the card, its head and foot stay put).
  {
    item: 'B6a', name: 'shortcut help: the search narrows the list ("solo", nothing found, empty again); the card, the search box and the foot stay put',
    prep: async (c) => { await c.size(1366, 768); if (c.d.ui().menu !== 'help') c.d.act('menu', { id: 'help' }); await c.sleep(200); },
    subject: (c) => c.q('.help-card'),
    text: (c) => String(c.d.ui().helpQuery),
    around: (c) => [...all(c.q('.help-card'), '.help-head, .help-title, .help-search, .help-close, .help-body, .help-foot')],
    states: ['solo', 'zzqx', ''].map((v) => (/** @type {Ctx} */ c) => { c.d.act('helpSearch', { value: v }); }),
    after: async (c) => { c.d.act('cancel'); await c.size(1920, 1080); },
    // The card keeps its size on purpose (the list inside it narrows).
    sameWidthOk: true,
  },
  // Batch 6 (item 23 L): Export WAV switched between one file and each mixer track (the choices under it stay put).
  {
    item: 'B6b', name: 'Export WAV: "One file (the mix)" and "Each mixer track as its own file" switched (its note keeps its room; the rows and the Export button stay put)',
    prep: (c) => { if (c.d.ui().menu !== 'export') c.d.act('menu', { id: 'export' }); },
    subject: (c) => c.q('.menu-export .export-go'),
    text: (c) => String(c.d.ui().tabs.wavSplit || 'mix'),
    around: (c) => [...all(c.q('.menu-export'), '.tab, .export-go, .menu-title')],
    states: ['stems', 'mix', 'stems', 'mix'].map((v) => (/** @type {Ctx} */ c) => { c.d.act('tabSelect', { group: 'wavSplit', id: v }); }),
    after: (c) => { c.d.act('cancel'); },
    sameWidthOk: true,
  },

  // ------------------------------------------------------------------ the title screen
  {
    item: 'X1', name: 'title screen: the sound switch "Sound on" / "Muted" (a title screen as a player not muted by the address sees it)',
    prep: async (c) => { await titleCopy(c); },
    subject: (c) => c.q('#steady-title .switch-word') || c.q('#steady-title .switch-text'),
    around: (c) => [...all(c.q('#steady-title'), '.button, .title-name, .title-together, .text-field, .title-settings-btn')],
    states: [false, true, false].map((muted) => (/** @type {Ctx} */ c) => { c.keep.title.update(titleState(c, { muted })); }),
  },
  {
    item: 'X2', name: 'title screen: a long online note and an engine error under the buttons (the buttons stay put)',
    subject: (c) => c.q('#steady-title .title-online'),
    around: (c) => [...all(c.q('#steady-title'), '.button, .title-name, .title-together, .text-field')],
    states: [
      (c) => { c.keep.title.update(titleState(c, {})); },
      (c) => { c.keep.title.update(titleState(c, { online: 'The room was found, but your PCs could not connect to each other. Try again, or try another network. The versions differ: you have play-test 0.004, the other side has 0.003.', onlineError: true, engine: 'failed' })); },
      (c) => { c.keep.title.update(titleState(c, {})); },
    ],
  },
  {
    item: 'X3', name: 'title screen: Settings open, "Take sounds from friends" switched (its sentence changes length; the buttons stay put)',
    subject: (c) => c.q('#steady-title .setting-say'),
    around: (c) => [...all(c.q('#steady-title'), '.title-buttons .button, .title-name, .title-together, .text-field, .title-settings-btn, .setting-switch')],
    states: ['', 'yes', 'no', ''].map((a) => (/** @type {Ctx} */ c) => { const ui = c.d.ui(); ui.titleSettings = true; ui.ownSounds.accept = a; c.keep.title.update(titleState(c, {})); }),
    after: (c) => {
      const ui = c.d.ui();
      ui.titleSettings = false;
      ui.ownSounds.accept = '';
      const r = c.doc.getElementById('steady-title-root');
      if (r) r.remove();
      const g = c.doc.getElementById('game');
      if (g) for (const k of /** @type {HTMLElement[]} */ ([...g.children])) k.style.visibility = '';
    },
  },
];

/**
 * Every choice's shown entry in the instrument window, as the text of a stand-in element (the
 * case's proof).
 * @param {Ctx} c
 * @returns {Element}
 */
function choiceTexts(c) {
  const b = c.doc.getElementById('steady-values') || c.doc.createElement('span');
  b.id = 'steady-values';
  b.style.cssText = 'position:fixed;top:-100px;white-space:nowrap;visibility:hidden';
  b.textContent = all(inst(c), '.choice-name-text').map((e) => e.textContent).join('|');
  if (!b.isConnected) c.doc.body.append(b);
  return b;
}

/**
 * A second title screen, made by the real title screen code in the game's page, over the game,
 * so it can be shown the states a player not muted by the address sees (this check always runs
 * muted, rule 12). Kept on c.keep.title.
 * @param {Ctx} c
 * @returns {Promise<void>}
 */
async function titleCopy(c) {
  // Loaded in the game's own page (a module script there), so it builds in that page like the real one.
  if (!c.win.steadyTitleModule) {
    const s = c.doc.createElement('script');
    s.type = 'module';
    s.textContent = 'import * as m from "./view/titleScreen.js"; window.steadyTitleModule = m;';
    c.doc.head.append(s);
    for (let i = 0; i < 200 && !c.win.steadyTitleModule; i++) await c.sleep(25);
  }
  const mod = c.win.steadyTitleModule;
  const game = c.doc.getElementById('game');
  if (game) for (const k of /** @type {HTMLElement[]} */ ([...game.children])) k.style.visibility = 'hidden';
  const root = c.doc.createElement('div');
  root.id = 'steady-title-root';
  root.style.cssText = 'position:fixed;inset:0;z-index:500;display:flex;flex-direction:column;overflow:auto;background:var(--bg-app)';
  c.doc.body.append(root);
  c.keep.title = mod.createTitleScreen(root, { name: 'Wavehouse', playtest: '0.000', date: '2026-11-30', maxSoundSeconds: 10 });
  c.keep.title.el.id = 'steady-title';
  c.keep.title.update(titleState(c, {}));
}

/**
 * A title screen state like the one the game hands its title screen, not muted by the address.
 * @param {Ctx} c
 * @param {{muted?: boolean, online?: string, onlineError?: boolean, engine?: string}} o
 * @returns {Object}
 */
function titleState(c, o) {
  const engine = o.engine === 'failed' ? { status: 'failed', error: 'the browser would not start sound here (AudioContext refused).', muted: !!o.muted } : { status: 'running', muted: !!o.muted };
  return { mutedByAddress: false, engine, ready: true, lastSong: 'Night drive', playerName: 'Jon', joinCode: '', online: o.online || '', onlineError: !!o.onlineError, ui: c.d.ui(), maxSoundSeconds: 10 };
}
