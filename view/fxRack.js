// The effects rack of one instrument (its own effects, track.effects): add an effect from the types
// in Defs.effects, and each effect as a compact module. Used in the instrument window (the synth's
// Effects page, under the drum panel). The mixer's slots are not a rack: view/slotColumn.js shows
// them, and borrows the controls of one effect from here (createFxBody).
//
// A module: a handle to drag it to a new place in the rack, its on/off, its name, a menu button and
// remove; then its controls (createFxBody): its picture if it has one (the EQ's curve, the
// compressor's gain-reduction meter), its choices and switches, and its params as knobs built from
// Defs. A double-click on any knob sets it back to its default. The menu (the button, or a right
// click on the module's top): duplicate, copy, paste after, copy to another instrument, remove.
//
// Listening to another instrument: the pump's "Follow" (the beat, or an instrument) and the
// compressor's "Listen to" (itself, or an instrument) are a choice of instruments by name (fxSet
// key 'link'). In a mixer slot the same choice lists mixer tracks. Only the params that matter for
// the chosen way show: a pump following the beat uses the rate and the shape; following another
// sound it uses the threshold, attack and release. The delay's length shows when it follows the
// tempo, its time when it does not. A note under the choice says what the effect hears.
//
// Scopes the input layer reports back (appMixer.js turns them into edits):
//   'fx:<trackId>:<fxId>'   param = a param id of the effect type, 'on', or 'link' (fxSet)
//   'slot:<fxId>'           the same for an effect in a mixer slot (mixFxSet, mixFxParam)
//
// Every size and colour is a theme value (the --fx-* ones in data/themes/default.json).

import * as W from './widgets/index.js';
import { eqShape, eqCurveDb, eqFreqPos, eqPosFreq, reductionDb } from '../input/fxMath.js';
import {
  ACTION_FX_ADD_OPEN, ACTION_FX_ADD, ACTION_FX_REMOVE, ACTION_FX_MENU, ACTION_FX_MENU_PAGE, ACTION_FX_TOOL, ACTION_CANCEL,
} from '../input/actions.js';
import { feel } from '../feel.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../song/song.js').Effect} Effect */
/** @typedef {import('../uiState.js').UiState} UiState */

/** Which params of a type show only for one way of working (param id -> when to show it). */
const ONLY_WHEN = {
  pump: {
    rate: (/** @type {any} */ fx) => !fx.link,
    shape: (/** @type {any} */ fx) => !fx.link,
    threshold: (/** @type {any} */ fx) => !!fx.link,
    attack: (/** @type {any} */ fx) => !!fx.link,
    release: (/** @type {any} */ fx) => !!fx.link,
  },
  // Item 118: a distortion of sound version 1 (from an older song) has none of version 2's knobs.
  distortion: {
    bias: (/** @type {any} */ fx) => fx.params.gen >= 2,
    lowCut: (/** @type {any} */ fx) => fx.params.gen >= 2,
    auto: (/** @type {any} */ fx) => fx.params.gen >= 2,
  },
  delay: {
    time: (/** @type {any} */ fx) => !(fx.params.sync >= 0.5),
    beats: (/** @type {any} */ fx) => fx.params.sync >= 0.5,
    // Item 118b: knobs of sound version 2 only.
    lowCut: (/** @type {any} */ fx) => fx.params.gen >= 2,
  },
  // Item 118b: the SC low cut and Listen work on its own sound, in sound version 2.
  compressor: {
    scCut: (/** @type {any} */ fx) => fx.params.gen >= 2 && !fx.link,
    listen: (/** @type {any} */ fx) => fx.params.gen >= 2 && !fx.link,
  },
};

/**
 * The effects with a gain-reduction meter, and what the meter's hint says each one does (item 62:
 * the limiter and the soft clipper show theirs like the compressor).
 * @type {Object<string, string>}
 */
export const GR_WORDS = {
  compressor: 'the compressor is turning the sound down',
  limiter: 'the limiter is holding the peaks down',
  clipper: 'the soft clipper is shaving off the peaks',
};

/**
 * The effects that can listen to another sound: what their choice is called, and what its first
 * entry (no link) says on an instrument and in a mixer slot.
 */
export const LISTENERS = {
  pump: { label: 'Follow', own: 'The beat', ownSlot: 'The beat' },
  compressor: { label: 'Listen to', own: 'This track', ownSlot: 'Its own sound' },
};

/**
 * What a pump's or compressor's link choice offers: its name, its entries, which one is chosen
 * now, and the note under it that says what it hears.
 * @typedef {Object} LinkChoice
 * @property {string} label
 * @property {string[]} choices          the first one is "no link"
 * @property {(fx: Effect) => number} index   which entry the effect's link is now
 * @property {(fx: Effect) => string} note    what it hears ('' = no note)
 */

/**
 * Knobs laid out in named rows instead of one run (param ids per row, and the short name each
 * knob shows there; the full name stays in its tooltip).
 */
const ROWS = {
  eq: [
    { caption: 'Low', ids: ['lowFreq', 'lowGain', 'lowWidth'] },
    { caption: 'Mid', ids: ['midFreq', 'midGain', 'midWidth'] },
    { caption: 'High', ids: ['highFreq', 'highGain', 'highWidth'] },
    { caption: '', ids: ['mix'] },
  ],
  // Band Squash (item 71): the whole effect, then a row per band, then its gains and splits.
  squash: [
    { caption: 'Squash', ids: ['mix', 'time', 'up', 'down'] },
    { caption: 'Low', ids: ['lowThresh', 'lowAmount', 'lowGain'] },
    { caption: 'Mid', ids: ['midThresh', 'midAmount', 'midGain'] },
    { caption: 'High', ids: ['highThresh', 'highAmount', 'highGain'] },
    { caption: 'In, out and splits', ids: ['input', 'output', 'lowCross', 'highCross'] },
  ],
};
const ROW_LABELS = { Freq: /Freq$/, Gain: /Gain$/, Width: /Width$/, Thresh: /Thresh$/, Amount: /Amount$/, 'Lo–Mid': /^lowCross$/, 'Mid–Hi': /^highCross$/ };

/** Band Squash's meter: dB at each end of a band's bar (the middle line is 0), how fast it falls back (dB a second). */
const BAND_RANGE_DB = 24;
const BAND_FALL_DB = 30;

/** The EQ picture: dB at its top and bottom edge, and the frequencies with a line and a number. */
const EQ_RANGE_DB = 20;
const EQ_MARKS = [[100, '100'], [1000, '1k'], [10000, '10k']];
const EQ_POINTS = 96;

/** The gain-reduction meter: dB at its full length, how fast it falls back (dB a second), and how long its number holds. */
const GR_RANGE_DB = 20;
const GR_FALL_DB = 30;
const GR_HOLD_MS = 900;

/**
 * @param {string} cls
 * @param {string} text
 * @param {string} action
 * @param {string} [title]
 * @returns {HTMLButtonElement}
 */
function button(cls, text, action, title) {
  const b = /** @type {HTMLButtonElement} */ (W.el('button', cls, text));
  b.type = 'button';
  b.dataset.action = action;
  if (title) { b.dataset.hint = title; b.setAttribute('aria-label', title); }
  return b;
}

/**
 * The effects of an instrument.
 * @param {Song} song
 * @param {string} chain   a track id
 * @returns {Effect[]|null}
 */
export function chainOf(song, chain) {
  const t = song.tracks[chain];
  return t ? t.effects : null;
}

/**
 * The picture of an EQ: what it does to every frequency from 20 Hz to 20 kHz, worked out from its
 * params with the same maths the sound uses (input/fxMath.js).
 * @returns {{el: HTMLElement, update: (fx: Effect) => void}}
 */
function createEqPicture() {
  /** @type {Effect|null} */
  let shown = null;
  let key = '';
  const sharp = W.createSharpCanvas('fx-eq', (c, w, h) => {
    c.fillStyle = W.token('--display-bg');
    c.fillRect(0, 0, w, h);
    const yOf = (/** @type {number} */ db) => h / 2 - (db / EQ_RANGE_DB) * (h / 2);
    // The grid: 100 Hz, 1 kHz, 10 kHz, and every 10 dB.
    c.lineWidth = W.tokenNumber('--draw-grid-w', 1);
    c.strokeStyle = W.token('--display-grid');
    c.beginPath();
    for (const [hz] of EQ_MARKS) { const x = Math.round(eqFreqPos(/** @type {number} */ (hz)) * w) + 0.5; c.moveTo(x, 0); c.lineTo(x, h); }
    for (const db of [-10, 10]) { const y = Math.round(yOf(db)) + 0.5; c.moveTo(0, y); c.lineTo(w, y); }
    c.stroke();
    c.strokeStyle = W.token('--display-grid-strong');
    c.beginPath();
    c.moveTo(0, Math.round(h / 2) + 0.5);
    c.lineTo(w, Math.round(h / 2) + 0.5);
    c.stroke();
    const fontPx = W.tokenPx('--fx-eq-font', 10);
    c.font = fontPx + 'px ' + W.token('--font-ui');
    c.fillStyle = W.token('--text-3');
    c.textBaseline = 'bottom';
    for (const [hz, text] of EQ_MARKS) c.fillText(String(text), eqFreqPos(/** @type {number} */ (hz)) * w + 3, h - 1);
    if (!shown) return;
    const p = shown.params;
    const shape = eqShape(p);
    // The curve, filled to the middle line.
    c.beginPath();
    for (let i = 0; i <= EQ_POINTS; i++) {
      const pos = i / EQ_POINTS;
      const y = yOf(eqCurveDb(shape, eqPosFreq(pos)));
      if (i === 0) c.moveTo(0, y); else c.lineTo(pos * w, y);
    }
    c.lineWidth = W.tokenNumber('--fx-curve-w', 1.6);
    c.lineJoin = 'round';
    c.strokeStyle = W.token(shown.on ? '--fx-curve' : '--fx-curve-off');
    c.stroke();
    c.lineTo(w, h / 2);
    c.lineTo(0, h / 2);
    c.closePath();
    c.fillStyle = W.token('--fx-curve-fill');
    c.fill();
    // A dot where each band sits: its frequency, and what the whole curve does there.
    const r = W.tokenNumber('--fx-band-dot-r', 2.5);
    c.fillStyle = W.token(shown.on ? '--fx-band-dot' : '--text-3');
    for (const hz of [p.lowFreq, p.midFreq, p.highFreq]) {
      c.beginPath();
      c.arc(eqFreqPos(hz) * w, yOf(eqCurveDb(shape, hz)), r, 0, Math.PI * 2);
      c.fill();
    }
  });
  sharp.canvas.setAttribute('aria-hidden', 'true');
  const wrap = W.el('div', 'fx-picture');
  wrap.dataset.hint = 'What this EQ does from 20 Hz to 20 kHz (the lines are 100 Hz, 1 kHz and 10 kHz; top and bottom are ±' + EQ_RANGE_DB + ' dB)';
  wrap.append(sharp.canvas);
  return {
    el: wrap,
    update(fx) {
      const k = (fx.on ? 1 : 0) + '|' + Object.keys(fx.params).map((id) => fx.params[id]).join('|');
      shown = fx;
      if (k === key) return;
      key = k;
      sharp.redraw();
    },
  };
}

/**
 * The gain-reduction meter (compressor, limiter, soft clipper): a bar that grows with the dB it turns down, and the
 * most it turned down in the last moment as a number.
 * @param {string} type
 * @returns {{el: HTMLElement, meter: (gain: number, now: number) => void}}
 */
function createGrMeter(type) {
  const root = W.el('div', 'fx-gr');
  root.dataset.hint = 'Gain reduction: how many dB ' + (GR_WORDS[type] || GR_WORDS.compressor) + ' right now (the bar is ' + GR_RANGE_DB + ' dB long)';
  const bar = W.el('div', 'fx-gr-bar');
  const fill = W.el('div', 'fx-gr-fill');
  bar.append(fill);
  const value = W.el('span', 'fx-gr-value', '0.0 dB');
  root.append(W.el('span', 'fx-gr-label', 'GR'), bar, value);
  let shown = 0;
  let held = 0;
  let heldAt = -Infinity;
  let last = 0;
  let text = '';
  return {
    el: root,
    meter(gain, now) {
      const db = reductionDb(gain);
      const dt = last ? Math.min(0.2, (now - last) / 1000) : 0;
      last = now;
      // Up at once, back down at a steady pace, so short dips can be seen.
      shown = db >= shown ? db : Math.max(db, shown - GR_FALL_DB * dt);
      if (db >= held || now - heldAt > feel('fxGrHoldMs', GR_HOLD_MS)) { held = db; heldAt = now; }
      fill.style.setProperty('--level', Math.min(1, shown / GR_RANGE_DB).toFixed(4));
      const t = (held > 0.05 ? '−' : '') + held.toFixed(1) + ' dB';
      if (t !== text) { text = t; W.setText(value, t); }
      W.setClass(root, 'is-working', shown > 0.05);
    },
  };
}

/**
 * The menu of one effect, shown under the top of its module.
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState, chain: string, anchor: DOMRect|null, room: (chain: string) => boolean, typeName: string) => void}}
 */
function createFxMenu() {
  const root = W.el('div', 'fx-menu-pop');
  root.hidden = true;
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet fx-menu');
  const title = W.el('p', 'menu-title');
  const main = W.el('div', 'fx-menu-page');
  const dup = button('menu-item', 'Duplicate', ACTION_FX_TOOL, 'A copy right after this one, with the same settings');
  dup.dataset.tool = 'duplicate';
  const copy = button('menu-item', 'Copy', ACTION_FX_TOOL, 'Remember this effect and its settings, to paste it here or on another instrument');
  copy.dataset.tool = 'copy';
  const paste = button('menu-item', 'Paste after', ACTION_FX_TOOL, 'Put the copied effect right after this one');
  paste.dataset.tool = 'paste';
  const copyTo = button('menu-item', 'Copy to instrument…', ACTION_FX_MENU_PAGE, 'Put a copy of this effect on another instrument');
  copyTo.dataset.page = 'copyTo';
  const remove = button('menu-item', 'Remove', ACTION_FX_REMOVE, 'Take this effect away (undo brings it back)');
  main.append(dup, copy, paste, copyTo, W.el('div', 'menu-rule'), remove);
  const to = W.el('div', 'fx-menu-page');
  const toList = W.el('div', 'fx-menu-tracks');
  const back = button('pill-btn', 'Back', ACTION_FX_MENU_PAGE);
  back.dataset.page = 'main';
  to.append(toList, back);
  sheet.append(title, main, to);
  root.append(backdrop, sheet);
  let listKey = '';

  return {
    el: root,
    update(song, ui, chain, anchor, room, typeName) {
      const m = ui.fxMenu;
      const open = !!m && m.chain === chain && !!anchor;
      root.hidden = !open;
      if (!m || !open || !anchor) return;
      const onCopy = m.page === 'copyTo';
      main.hidden = onCopy;
      to.hidden = !onCopy;
      W.setText(title, onCopy ? 'Copy ' + typeName + ' to' : typeName);
      for (const b of [dup, copy, paste, remove]) { b.dataset.chain = chain; b.dataset.id = m.id; }
      dup.disabled = !room(chain);
      const clip = ui.fxClip;
      paste.disabled = !clip || !room(chain);
      W.setText(paste, clip ? 'Paste ' + clip.name + ' after' : 'Paste after');
      // The other instruments, by name.
      const others = song.trackOrder.filter((id) => id !== chain);
      const key = m.id + '|' + others.map((id) => id + song.tracks[id].name + song.tracks[id].color + (room(id) ? 1 : 0)).join('|');
      if (key !== listKey) {
        listKey = key;
        toList.replaceChildren(...others.map((id) => {
          const b = button('menu-item fx-menu-track', '', ACTION_FX_TOOL, room(id) ? '' : 'That instrument has no room for more effects');
          b.dataset.tool = 'copyTo';
          b.dataset.chain = chain;
          b.dataset.id = m.id;
          b.dataset.to = id;
          b.disabled = !room(id);
          const dot = W.el('span', 'fx-menu-dot');
          dot.style.setProperty('--track-color', 'var(--track-' + song.tracks[id].color + ')');
          b.append(dot, W.el('span', 'fx-menu-track-name', song.tracks[id].name));
          return b;
        }));
        if (!others.length) toList.append(W.el('p', 'menu-note', 'There is no other instrument yet.'));
      }
      // Under the module's top; above it when there is no room below.
      const box = sheet.getBoundingClientRect();
      const gap = 2;
      const below = anchor.bottom + gap + box.height <= window.innerHeight - 4;
      sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, anchor.right - box.width)) + 'px';
      sheet.style.top = (below ? anchor.bottom + gap : Math.max(4, anchor.top - gap - box.height)) + 'px';
    },
  };
}

/**
 * Band Squash's meter (item 71): a line per band with a bar from a middle line, to the left by the
 * dB it turns the loud parts down, to the right by the dB it lifts the quiet parts, and both as
 * numbers. Each side jumps out at once and falls back at a steady pace.
 * @returns {{el: HTMLElement, meter: (vals: ArrayLike<number>|undefined, now: number) => void}}
 */
function createBandMeter() {
  const root = W.el('div', 'fx-bands');
  root.title = 'What each band is doing right now: left of the middle line, how many dB its loud parts are turned down; right of it, how many dB its quiet parts are lifted (each side is ' + BAND_RANGE_DB + ' dB long)';
  /** @type {{cut: HTMLElement, lift: HTMLElement, value: HTMLElement, line: HTMLElement}[]} */
  const lines = [];
  for (const name of ['Low', 'Mid', 'High']) {
    const line = W.el('div', 'fx-band');
    const bar = W.el('div', 'fx-band-bar');
    const cut = W.el('div', 'fx-band-cut');
    const lift = W.el('div', 'fx-band-lift');
    bar.append(cut, lift, W.el('div', 'fx-band-mid'));
    const value = W.el('span', 'fx-band-value', '0.0 · 0.0');
    line.append(W.el('span', 'fx-band-label', name), bar, value);
    root.append(line);
    lines.push({ cut, lift, value, line });
  }
  const shown = new Float64Array(6);
  const text = ['', '', ''];
  let last = 0;
  return {
    el: root,
    meter(vals, now) {
      const dt = last ? Math.min(0.2, (now - last) / 1000) : 0;
      last = now;
      for (let b = 0; b < 3; b++) {
        for (let k = 0; k < 2; k++) {
          const v = vals && Number.isFinite(vals[2 * b + k]) ? Math.max(0, vals[2 * b + k]) : 0;
          const s = shown[2 * b + k];
          shown[2 * b + k] = v >= s ? v : Math.max(v, s - BAND_FALL_DB * dt);
        }
        const up = shown[2 * b], down = shown[2 * b + 1];
        const l = lines[b];
        l.lift.style.setProperty('--level', Math.min(1, up / BAND_RANGE_DB).toFixed(4));
        l.cut.style.setProperty('--level', Math.min(1, down / BAND_RANGE_DB).toFixed(4));
        const t = (down > 0.05 ? '−' : '') + down.toFixed(1) + ' · ' + (up > 0.05 ? '+' : '') + up.toFixed(1);
        if (t !== text[b]) { text[b] = t; W.setText(l.value, t); }
        W.setClass(l.line, 'is-working', up > 0.05 || down > 0.05);
      }
    },
  };
}

/**
 * The controls of one effect: its picture if it has one, its choices and switches (and the link
 * choice of a pump or compressor), its knobs. The rack's modules and the mixer's slot controls are
 * both made of this.
 * @param {Defs} defs
 * @param {Effect} fx
 * @param {string} scope          'fx:<trackId>:<fxId>' or 'slot:<fxId>'
 * @param {LinkChoice|null} link  the "Follow" / "Listen to" choice (a pump or a compressor), or null
 * @param {{noPicture?: boolean}} [opts]  noPicture: leave out the EQ's small picture (an effect window
 *                                draws its own, bigger one; item 118)
 * @returns {{el: HTMLElement, update: (fx: Effect, ui: UiState) => void, meter: ((gain: number, now: number) => void)|null, bands: ((vals: ArrayLike<number>|undefined, now: number) => void)|null}}
 *   meter: the gain-reduction meter (compressor, limiter, soft clipper); bands: Band Squash's meter
 */
export function createFxBody(defs, fx, scope, link, opts) {
  const type = defs.effects.types[fx.type];
  const body = W.el('div', 'fx-body');

  // Its picture, if it has one.
  const eq = fx.type === 'eq' && !(opts && opts.noPicture) ? createEqPicture() : null;
  const gr = Object.prototype.hasOwnProperty.call(GR_WORDS, fx.type) ? createGrMeter(fx.type) : null;
  if (eq) body.append(eq.el);
  const bandMeter = fx.type === 'squash' ? createBandMeter() : null;
  if (gr) body.append(gr.el);
  if (bandMeter) body.append(bandMeter.el);

  /** @type {{id: string, el: HTMLElement, update: (fx: Effect, ui: UiState) => void}[]} */
  const controls = [];
  const note = W.el('p', 'fx-note');
  if (link) {
    const def = { id: 'link', name: link.label, kind: /** @type {'choice'} */ ('choice'), min: 0, max: link.choices.length - 1, choices: link.choices };
    const c = W.createChoice({ def, scope, label: link.label, list: true, width: '6rem' });
    controls.push({ id: 'link', el: c.el, update: (f, ui) => c.update({ value: link.index(f), open: ui.openChoice === scope + '|link' }) });
  }
  /** @type {Map<string, HTMLElement>} */
  const knobs = new Map();
  for (const def of type ? type.params : []) {
    // Item 118: the sound version ("gen") has no control of its own.
    if (def.hide) continue;
    if (def.kind === 'number') {
      // In a named row a knob shows a short name; its full name stays in the tooltip.
      let label = def.name;
      if (/** @type {any} */ (ROWS)[fx.type]) for (const [short, re] of Object.entries(ROW_LABELS)) if (re.test(def.id)) label = short;
      const k = W.createKnob({ def, scope, size: 'sm', label });
      k.el.dataset.hint = def.name + ' (double-click: back to its default)';
      knobs.set(def.id, k.el);
      controls.push({ id: def.id, el: k.el, update: (f, ui) => k.update({ value: f.params[def.id], active: ui.activeKey === scope + '|' + def.id, off: !f.on }) });
    } else if (def.kind === 'choice') {
      const c = W.createChoice({ def, scope, label: def.name, list: (def.choices || []).length > 4, width: '4.6rem' });
      controls.push({ id: def.id, el: c.el, update: (f, ui) => c.update({ value: f.params[def.id], open: ui.openChoice === scope + '|' + def.id }) });
    } else {
      const t = W.createToggle({ def, scope, look: 'pill' });
      controls.push({ id: def.id, el: t.el, update: (f) => t.update({ value: f.params[def.id] }) });
    }
  }
  const choiceRow = W.el('div', 'choice-row');
  for (const c of controls) if (!knobs.has(c.id)) choiceRow.append(c.el);
  body.append(choiceRow);
  if (link) body.append(note);
  const rows = /** @type {{caption: string, ids: string[]}[]|undefined} */ (/** @type {any} */ (ROWS)[fx.type]);
  if (rows) {
    const grid = W.el('div', 'fx-rows');
    const placed = new Set();
    for (const r of rows) {
      // The row's name on a thin line, its knobs under it.
      const line = W.el('div', 'fx-row');
      if (r.caption) line.append(W.el('span', 'fx-row-caption', r.caption));
      const set = W.el('div', 'fx-row-knobs');
      for (const id of r.ids) { const k = knobs.get(id); if (k) { set.append(k); placed.add(id); } }
      line.append(set);
      grid.append(line);
    }
    body.append(grid);
    // A param the layout does not know (added to the data later) still gets its knob.
    const rest = [...knobs].filter(([id]) => !placed.has(id)).map(([, k]) => k);
    if (rest.length) { const more2 = W.el('div', 'fx-knobs'); more2.append(...rest); body.append(more2); }
  } else {
    const knobRow = W.el('div', 'fx-knobs');
    knobRow.append(...knobs.values());
    body.append(knobRow);
  }
  const show = /** @type {any} */ (ONLY_WHEN)[fx.type] || {};
  let noteKey = '';
  return {
    el: body,
    meter: gr ? gr.meter : null,
    bands: bandMeter ? bandMeter.meter : null,
    update(f, ui) {
      for (const c of controls) {
        const when = show[c.id];
        c.el.hidden = when ? !when(f) : false;
        if (!c.el.hidden) c.update(f, ui);
      }
      if (eq) eq.update(f);
      if (link) {
        const said = link.note(f);
        if (said !== noteKey) { noteKey = said; W.setText(note, said); }
        note.hidden = !said;
      }
    },
  };
}

/**
 * @param {{defs: Defs}} ctx
 */
export function createFxRack(ctx) {
  const defs = ctx.defs;
  const types = defs.effects.types;
  const root = W.el('div', 'fx-rack');
  const head = W.el('div', 'fx-head');
  const dot = W.el('span', 'fx-head-dot');
  const title = W.el('span', 'pane-title fx-head-title', 'Effects');
  const count = W.el('span', 'panel-tag');
  const pasteBtn = button('pill-btn fx-paste', 'Paste', ACTION_FX_TOOL, 'Put the copied effect at the end of this chain');
  pasteBtn.dataset.tool = 'paste';
  const addBtn = button('pill-btn fx-add', '+ Add', ACTION_FX_ADD_OPEN, 'Add an effect');
  const pop = W.el('div', 'fx-pop');
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const list = W.el('div', 'fx-types');
  for (const [id, type] of Object.entries(types)) {
    const b = button('fx-type', type.name, ACTION_FX_ADD);
    b.dataset.kind = id;
    list.append(b);
  }
  pop.append(backdrop, list);
  head.append(dot, title, count, W.el('span', 'topbar-spacer'), pasteBtn, addBtn, pop);
  const modules = W.el('div', 'fx-modules');
  const empty = W.el('p', 'empty-note', 'No effects yet. Add one: they run in order, top to bottom.');
  const menu = createFxMenu();
  root.append(head, modules, empty, menu.el);

  /**
   * @typedef {Object} Module
   * @property {HTMLElement} el
   * @property {HTMLElement} top   the module's top row (its menu opens under it)
   * @property {string} key        what the module was built for (rebuilt when the track names change)
   * @property {(fx: Effect, ui: UiState, index: number, song: Song) => void} update
   * @property {((gain: number, now: number) => void)|null} meter   a compressor's gain-reduction meter
   * @property {((vals: ArrayLike<number>|undefined, now: number) => void)|null} bands   Band Squash's meter (item 71)
   */
  /** @type {Map<string, Module>} */
  const built = new Map();
  let shownChain = '';
  let focusAt = 0;

  /**
   * One effect's module.
   * @param {Effect} fx
   * @param {string} chain   the instrument's track id
   * @param {Song} song
   * @returns {Module}
   */
  function makeModule(fx, chain, song) {
    const type = types[fx.type];
    const typeName = type ? type.name : fx.type;
    const scope = 'fx:' + chain + ':' + fx.id;
    const el = W.el('section', 'fx fx-type-' + fx.type);
    el.dataset.dragItem = fx.id;
    el.dataset.dragGroup = 'fx:' + chain;
    const top = W.el('div', 'fx-top');
    top.dataset.context = ACTION_FX_MENU;
    top.dataset.chain = chain;
    top.dataset.id = fx.id;
    const grip = W.el('span', 'fx-grip');
    grip.dataset.dragHandle = '1';
    grip.dataset.hint = 'Drag to move this effect to another place in the chain';
    const power = W.createToggle({ def: { id: 'on', name: typeName + ' on', kind: 'toggle', min: 0, max: 1 }, scope, look: 'power' });
    const name = W.el('span', 'fx-name', typeName);
    const more = button('icon-btn fx-more', '⋯', ACTION_FX_MENU, 'Duplicate, copy, paste, copy to another instrument');
    more.dataset.chain = chain;
    more.dataset.id = fx.id;
    const remove = button('icon-btn', '×', ACTION_FX_REMOVE, 'Remove this effect (undo brings it back)');
    remove.dataset.chain = chain;
    remove.dataset.id = fx.id;
    top.append(grip, power.el, name, more, remove);
    // Listening to another instrument: a choice of the others by name.
    const listener = /** @type {any} */ (LISTENERS)[fx.type];
    const others = song.trackOrder.filter((id) => id !== chain);
    /** @type {LinkChoice|null} */
    const link = listener ? {
      label: listener.label,
      choices: [listener.own, ...others.map((id) => song.tracks[id].name)],
      index: (f) => Math.max(0, others.indexOf(f.link || '') + 1),
      note: (f) => {
        const t = f.link ? song.tracks[f.link] : null;
        return t ? 'It hears ' + t.name + ' after that instrument’s effects, before its fader and mute. A muted ' + t.name + ' still triggers it.' : '';
      },
    } : null;
    const body = createFxBody(defs, fx, scope, link);
    el.append(top, body.el);
    return {
      el,
      top,
      key: listener ? song.trackOrder.map((id) => id + song.tracks[id].name).join('|') : '',
      meter: body.meter,
      bands: body.bands,
      update(f, ui, index, s) {
        el.dataset.dragIndex = String(index);
        power.update({ value: f.on ? 1 : 0 });
        W.setClass(el, 'is-off', !f.on);
        const d = ui.itemDrag;
        const mine = !!d && d.group === 'fx:' + chain;
        W.setClass(el, 'is-dragging', mine && d.id === f.id);
        const from = mine ? (chainOf(s, chain) || []).findIndex((x) => x.id === d.id) : -1;
        const target = mine && d.over === index && d.id !== f.id;
        W.setClass(el, 'is-drop-before', target && from > index);
        W.setClass(el, 'is-drop-after', target && from < index);
        W.setClass(el, 'is-menu', !!ui.fxMenu && ui.fxMenu.chain === chain && ui.fxMenu.id === f.id);
        body.update(f, ui);
      },
    };
  }

  return {
    el: root,
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @param {string} chain   the instrument's track id
     * @returns {void}
     */
    update(song, ui, chain) {
      const fxList = chainOf(song, chain) || [];
      if (chain !== shownChain) {
        for (const m of built.values()) m.el.remove();
        built.clear();
        shownChain = chain;
      }
      const track = song.tracks[chain];
      dot.hidden = true;
      title.dataset.hint = track ? 'The effects of ' + track.name + ', in the order the sound runs through them' : '';
      const ids = new Set(fxList.map((f) => f.id));
      for (const [id, m] of built) if (!ids.has(id)) { m.el.remove(); built.delete(id); }
      const linkKey = song.trackOrder.map((id) => id + song.tracks[id].name).join('|');
      fxList.forEach((fx, i) => {
        let m = built.get(fx.id);
        // A "follow" or "listen to" list names the instruments: build it again when they change.
        if (m && m.key !== '' && m.key !== linkKey) { m.el.remove(); built.delete(fx.id); m = undefined; }
        if (!m) { m = makeModule(fx, chain, song); built.set(fx.id, m); }
        if (modules.children[i] !== m.el) modules.insertBefore(m.el, modules.children[i] || null);
        m.update(fx, ui, i, song);
      });
      const max = defs.limits.maxEffects;
      const full = fxList.length >= max;
      W.setText(count, fxList.length + ' / ' + max);
      addBtn.disabled = full;
      addBtn.dataset.chain = chain;
      const clip = ui.fxClip;
      // Kept in its place until something is copied, so the head never moves or wraps (item 51).
      W.setClass(pasteBtn, 'is-unseen', !clip);
      pasteBtn.disabled = full;
      pasteBtn.dataset.chain = chain;
      if (clip) pasteBtn.dataset.hint = 'Put the copied ' + clip.name + ' at the end of this chain';
      for (const b of list.querySelectorAll('button')) /** @type {HTMLElement} */ (b).dataset.chain = chain;
      pop.hidden = ui.fxAddOpen !== chain;
      empty.hidden = fxList.length > 0;

      // An effect asked for from the chain list of the Effects page: bring it into view and flash it once.
      const f = ui.fxFocus;
      if (f && f.chain === chain && f.at !== focusAt) {
        focusAt = f.at;
        const m = built.get(f.id);
        if (m) {
          m.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          m.el.classList.remove('is-focus');
          // Reading the size makes the browser start the flash again from the beginning.
          void m.el.offsetWidth;
          m.el.classList.add('is-focus');
        }
      }

      const open = ui.fxMenu && ui.fxMenu.chain === chain ? built.get(ui.fxMenu.id) : undefined;
      const openFx = open && ui.fxMenu ? fxList.find((x) => x.id === /** @type {any} */ (ui.fxMenu).id) : undefined;
      const room = (/** @type {string} */ c) => { const l = chainOf(song, c); return !!l && l.length < max; };
      menu.update(song, ui, chain, open ? open.top.getBoundingClientRect() : null, room, openFx && types[openFx.type] ? types[openFx.type].name : 'Effect');
    },
    /**
     * The compressors' gain-reduction meters, at screen rate.
     * @param {import('../engine/messages.js').Meter} m
     * @param {number} now
     * @returns {void}
     */
    meter(m, now) {
      const gr = m.gr || {};
      for (const [id, mod] of built) if (mod.meter) mod.meter(typeof gr[id] === 'number' ? gr[id] : 1, now);
      // Band Squash's per-band lift and cut (item 71).
      const bands = m.bands || {};
      for (const [id, mod] of built) if (mod.bands) mod.bands(bands[id], now);
    },
  };
}
