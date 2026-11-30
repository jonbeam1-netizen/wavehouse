// The Mixer pane: one strip per track in the order of the track list, then the master, and beside
// them the effects rack of the picked strip.
//
// A strip, top to bottom: the track's colour bar; its number, name and menu button; then side by
// side the level (a left and a right meter with peak hold, the fader, the level in dB) and a
// column with mute and solo, the pan, and the track's effects by name. The master has the safety
// limiter's sign in place of mute, solo and pan.
//
//   name          click picks the strip (its effects show in the rack) and its track, double-click
//                 renames, right click (or the small button) opens the strip's menu: rename,
//                 colour, move left or right. Dragging the name moves the strip to a new place.
//   effect name   click switches that effect on or off, double-click shows it in the rack.
//   an effect dragged from the rack and dropped on a strip moves to that track (Ctrl: a copy).
//
// Strips are kept by track id and updated in place, so a fader drag is never cut short. Every
// size and colour is a theme value (the --mx-* ones in data/themes/default.json). It only draws:
// the input layer reads the data attributes, appMixer.js does the work.

import * as W from './widgets/index.js';
import { RANGES, DEFAULTS, TRACK_COLORS, slotEffects } from '../song/song.js';
import { reductionDb } from '../input/fxMath.js';
import { createFxRack } from './fxRack.js';
import {
  ACTION_STRIP_SELECT, ACTION_STRIP_MENU, ACTION_STRIP_RENAME_START, ACTION_STRIP_RENAME, ACTION_STRIP_MOVE,
  ACTION_FX_TOGGLE, ACTION_FX_SHOW, ACTION_SOLO_CLEAR, ACTION_TRACK_COLOR, ACTION_CANCEL,
} from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../song/song.js').Effect} Effect */
/** @typedef {import('../uiState.js').UiState} UiState */

const VOLUME = { id: 'volume', name: 'Volume', kind: /** @type {'number'} */ ('number'), min: RANGES.volume.min, max: RANGES.volume.max, default: DEFAULTS.trackVolume, curve: 'lin', unit: '' };
const MASTER = { id: 'masterVolume', name: 'Master', kind: /** @type {'number'} */ ('number'), min: RANGES.masterVolume.min, max: RANGES.masterVolume.max, default: DEFAULTS.masterVolume, curve: 'lin', unit: '' };
const PAN = { id: 'pan', name: 'Pan', kind: /** @type {'number'} */ ('number'), min: RANGES.pan.min, max: RANGES.pan.max, default: 0, curve: 'lin', unit: '' };
const MUTE = { id: 'mute', name: 'Mute', kind: /** @type {'toggle'} */ ('toggle'), min: 0, max: 1 };
const SOLO = { id: 'solo', name: 'Solo', kind: /** @type {'toggle'} */ ('toggle'), min: 0, max: 1 };

/** How long the limiter's sign stays lit after the limiter last worked (ms). */
const LIMIT_HOLD_MS = 1200;

/**
 * @param {string} cls
 * @param {string} text
 * @param {string} action
 * @param {Object<string, string>} [data]
 * @param {string} [title]
 * @returns {HTMLButtonElement}
 */
function button(cls, text, action, data, title) {
  const b = /** @type {HTMLButtonElement} */ (W.el('button', cls, text));
  b.type = 'button';
  b.dataset.action = action;
  if (data) for (const [k, v] of Object.entries(data)) b.dataset[k] = v;
  if (title) { b.title = title; b.setAttribute('aria-label', title); }
  return b;
}

/**
 * @typedef {Object} Strip
 * @property {HTMLElement} el
 * @property {HTMLElement} head     the name row (the strip's menu opens under it)
 * @property {(song: Song, ui: UiState, index: number) => void} update
 * @property {(left: number, right: number, now: number) => void} meter
 * @property {(gain: number, now: number) => void} limit   the master only: the limiter's smallest gain
 */

/**
 * A strip for a track, or the master (id 'master').
 * @param {string} id
 * @param {Defs} defs
 * @returns {Strip}
 */
function makeStrip(id, defs) {
  const master = id === 'master';
  const el = W.el('div', 'mx-strip' + (master ? ' mx-master' : ''));
  el.dataset.action = ACTION_STRIP_SELECT;
  el.dataset.id = id;
  // An effect dragged out of the rack can be dropped on any strip.
  el.dataset.itemZone = 'fx';
  el.dataset.zoneId = id;
  const scope = master ? 'song' : 'track:' + id;

  // ---- the name row
  const head = W.el('div', 'mx-head');
  const num = W.el('span', 'mx-num', master ? 'M' : '');
  const name = W.el('span', 'mx-name', master ? 'Master' : '');
  name.dataset.action = ACTION_STRIP_SELECT;
  name.dataset.id = id;
  const rename = /** @type {HTMLInputElement} */ (W.el('input', 'mx-rename'));
  head.append(num, name);
  /** @type {HTMLButtonElement|null} */
  let more = null;
  if (!master) {
    el.dataset.dragItem = id;
    el.dataset.dragGroup = 'strips';
    name.dataset.dblaction = ACTION_STRIP_RENAME_START;
    name.dataset.context = ACTION_STRIP_MENU;
    name.dataset.dragHandle = '1';
    name.title = 'Click to pick, double-click to rename, drag to move the strip, right click for its menu';
    rename.type = 'text';
    rename.maxLength = 64;
    rename.spellcheck = false;
    rename.dataset.change = ACTION_STRIP_RENAME;
    rename.dataset.id = id;
    rename.setAttribute('aria-label', 'Track name');
    rename.hidden = true;
    more = button('icon-btn mx-more', '▾', ACTION_STRIP_MENU, { id }, 'Rename, colour, move');
    head.append(rename, more);
  } else {
    name.title = 'The whole mix: its effects, its volume and the safety limiter';
  }

  // ---- the level: meter, fader
  const meter = W.createMeter({ channels: 2 });
  const fader = W.createFader({ def: master ? MASTER : VOLUME, scope, variant: 'mixer', gainDb: true, label: master ? 'Master volume' : 'Volume' });
  const level = W.group('mx-level', [meter.el, fader.el]);

  // ---- the side column: mute, solo, pan (or the limiter's sign), the effects
  const side = W.el('div', 'mx-side');
  /** @type {any} */ let pan = null;
  /** @type {any} */ let mute = null;
  /** @type {any} */ let solo = null;
  const limit = W.el('div', 'mx-limit');
  const limitText = W.el('span', 'mx-limit-text', 'LIMIT');
  const limitValue = W.el('span', 'mx-limit-value');
  if (master) {
    limit.append(limitText, limitValue);
    limit.title = 'The safety limiter on the master. It lights up when the mix is too loud and it is turning it down: lower the master or the tracks.';
    side.append(limit);
  } else {
    mute = W.createToggle({ def: MUTE, scope, look: 'square', tone: 'mute', label: 'Mute' });
    solo = W.createToggle({ def: SOLO, scope, look: 'square', tone: 'solo', label: 'Solo' });
    mute.el.title = 'Mute (Shift+M mutes the picked track)';
    solo.el.title = 'Solo this track alone. Ctrl + click: add it to the solos. (Shift+S solos the picked track)';
    pan = W.createFader({ def: PAN, scope, orient: 'h', label: 'Pan' });
    pan.el.classList.add('mx-pan');
    side.append(W.group('mx-buttons', [mute.el, solo.el]), pan.el);
  }
  const fxList = W.el('div', 'mx-fx');
  side.append(fxList);

  el.append(head, W.group('mx-main', [level, side]));
  let fxKey = '';
  let wasRenaming = false;
  let limitAt = -Infinity;
  let limitLow = 1;
  let limitShown = '';

  return {
    el,
    head,
    update(song, ui, index) {
      /** @type {Track|null} */
      const t = master ? null : song.tracks[id];
      if (!master) {
        W.setText(name, t ? t.name : '');
        W.setText(num, String(index + 1));
        el.dataset.dragIndex = String(index);
      }
      el.style.setProperty('--track-color', master ? 'var(--mx-master-color)' : 'var(--track-' + (t ? t.color : TRACK_COLORS - 1) + ')');
      const vol = master ? song.mixer[0].volume : t ? t.volume : 0;
      fader.update({ value: vol, active: ui.activeKey === scope + '|' + (master ? 'masterVolume' : 'volume') });
      if (t && pan) {
        pan.update({ value: t.pan, active: ui.activeKey === scope + '|pan' });
        mute.update({ value: t.mute ? 1 : 0 });
        solo.update({ value: t.solo ? 1 : 0 });
        W.setClass(el, 'is-muted', t.mute);
        W.setClass(el, 'is-solo', t.solo);
        // Silent because another track is soloed: shown like a muted one.
        W.setClass(el, 'is-quiet', !t.mute && !t.solo && song.trackOrder.some((o) => song.tracks[o].solo));
      }
      if (more) W.setClass(more, 'is-on', ui.stripMenu === id);
      W.setClass(el, 'is-menu', ui.stripMenu === id);

      // Renaming on the strip.
      const renaming = !master && ui.stripRenaming === id && !!t;
      name.hidden = renaming;
      rename.hidden = !renaming;
      if (renaming && !wasRenaming && t) {
        rename.value = t.name;
        rename.defaultValue = t.name;
        // Put the cursor in the field (a view may move focus; it reads no device).
        rename.focus();
        rename.select();
      }
      wasRenaming = renaming;

      // A strip or an effect being dragged.
      const d = ui.itemDrag;
      const stripDrag = !!d && d.group === 'strips';
      const from = stripDrag ? song.trackOrder.indexOf(d.id) : -1;
      W.setClass(el, 'is-dragging', stripDrag && d.id === id);
      const target = stripDrag && !master && d.over === index && d.id !== id;
      W.setClass(el, 'is-drop-before', target && from > index);
      W.setClass(el, 'is-drop-after', target && from < index);
      const fxDrop = !!d && String(d.group).startsWith('fx:') && d.zone === id && d.group !== 'fx:' + id;
      W.setClass(el, 'is-fx-drop', fxDrop);
      if (fxDrop) el.dataset.dropWord = d.copy ? 'Copy here' : 'Move here';

      // The effects, by name: lit when on.
      /** @type {Effect[]} */
      const fx = master ? slotEffects(song.mixer[0]) : t ? t.effects : [];
      const key = fx.map((f) => f.id + f.type + (f.on ? 1 : 0)).join(',');
      if (key !== fxKey) {
        fxKey = key;
        fxList.replaceChildren(...fx.map((f) => {
          const type = defs.effects.types[f.type];
          const full = type ? type.name : f.type;
          const row = button('mx-fx-row' + (f.on ? ' is-on' : ''), '', ACTION_FX_TOGGLE, { chain: id, id: f.id },
            full + (f.on ? ': on' : ': off') + '. Click to switch it ' + (f.on ? 'off' : 'on') + ', double-click to show it in the rack.');
          row.dataset.dblaction = ACTION_FX_SHOW;
          row.append(W.el('span', 'mx-fx-lamp'), W.el('span', 'mx-fx-text', type ? type.short : f.type));
          return row;
        }));
      }
    },
    meter(left, right, now) { meter.update({ peaks: [left, right], now }); },
    limit(gain, now) {
      if (gain < 0.999) {
        if (now - limitAt > LIMIT_HOLD_MS || gain < limitLow) limitLow = gain;
        limitAt = now;
      }
      const on = now - limitAt < LIMIT_HOLD_MS;
      W.setClass(limit, 'is-on', on);
      const text = on ? '−' + reductionDb(limitLow).toFixed(1) + ' dB' : '';
      if (text !== limitShown) { limitShown = text; W.setText(limitValue, text); }
    },
  };
}

/**
 * The strip that is picked: the master after a click on its strip, else the picked track's.
 * @param {Song} song
 * @param {UiState} ui
 * @returns {string}  a track id or 'master'
 */
export function shownChain(song, ui) {
  if (ui.mixerSel === 'master') return 'master';
  return song.tracks[ui.selectedTrack] ? ui.selectedTrack : 'master';
}

/**
 * The menu of a strip: rename, colour, move. One for the whole mixer, shown under the strip it
 * was opened on.
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState, anchor: DOMRect|null) => void}}
 */
function createStripMenu() {
  const root = W.el('div', 'mx-menu-pop');
  root.hidden = true;
  // A see-through cover behind the menu: a click anywhere else closes it.
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet mx-menu');
  const title = W.el('p', 'menu-title');
  const rename = button('menu-item', 'Rename', ACTION_STRIP_RENAME_START, {}, 'Type a new name (also: double-click the name)');
  const colours = W.el('div', 'mx-menu-colors');
  /** @type {HTMLButtonElement[]} */
  const swatches = [];
  for (let c = 0; c < TRACK_COLORS; c++) {
    const s = button('color-swatch', '', ACTION_TRACK_COLOR, { color: String(c) }, 'Colour ' + (c + 1));
    s.style.setProperty('--swatch', 'var(--track-' + c + ')');
    swatches.push(s);
    colours.append(s);
  }
  const left = button('pill-btn', '◂ Left', ACTION_STRIP_MOVE, { dir: '-1' }, 'Move this track one place left (also: drag the name)');
  const right = button('pill-btn', 'Right ▸', ACTION_STRIP_MOVE, { dir: '1' }, 'Move this track one place right (also: drag the name)');
  const move = W.el('div', 'mx-menu-line');
  move.append(W.el('span', 'mx-menu-caption', 'Move'), left, right);
  sheet.append(title, rename, W.el('div', 'menu-rule'), W.el('p', 'mx-menu-caption mx-menu-colors-caption', 'Colour'), colours, W.el('div', 'menu-rule'), move);
  root.append(backdrop, sheet);

  return {
    el: root,
    update(song, ui, anchor) {
      const t = song.tracks[ui.stripMenu];
      root.hidden = !t || !anchor;
      if (!t || !anchor) return;
      W.setText(title, t.name + ' · track');
      for (const b of [rename, left, right, ...swatches]) b.dataset.id = t.id;
      swatches.forEach((s, c) => W.setClass(s, 'is-current', c === t.color));
      const at = song.trackOrder.indexOf(t.id);
      left.disabled = at <= 0;
      right.disabled = at >= song.trackOrder.length - 1;
      // Under the strip's name; above it when there is no room below.
      const box = sheet.getBoundingClientRect();
      const gap = 2;
      const below = anchor.bottom + gap + box.height <= window.innerHeight - 4;
      sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, anchor.left)) + 'px';
      sheet.style.top = (below ? anchor.bottom + gap : Math.max(4, anchor.top - gap - box.height)) + 'px';
    },
  };
}

/**
 * @param {{defs: Defs}} ctx
 */
export function createMixerPane(ctx) {
  const root = W.el('div', 'mixer');
  const strips = W.el('div', 'mx-strips');
  const rackWrap = W.el('div', 'mx-rack');
  const rack = createFxRack({ defs: ctx.defs, named: true });
  rackWrap.append(rack.el);
  const menu = createStripMenu();
  root.append(strips, rackWrap, menu.el);
  /** @type {Map<string, Strip>} */
  const made = new Map();
  const masterStrip = makeStrip('master', ctx.defs);
  strips.append(masterStrip.el);

  // The pane's own tool: every solo off.
  const soloOff = button('pill-btn mx-solo-off', 'Solo off', ACTION_SOLO_CLEAR, {}, 'Take every track out of solo (Shift+U)');

  return {
    el: root,
    tools: [W.el('span', 'mx-tools-space'), soloOff],
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    update(song, ui) {
      const ids = new Set(song.trackOrder);
      for (const [id, s] of made) if (!ids.has(id)) { s.el.remove(); made.delete(id); }
      song.trackOrder.forEach((id, i) => {
        let s = made.get(id);
        if (!s) { s = makeStrip(id, ctx.defs); made.set(id, s); }
        if (strips.children[i] !== s.el) strips.insertBefore(s.el, strips.children[i] || null);
        s.update(song, ui, i);
      });
      // The master stays last.
      if (strips.lastElementChild !== masterStrip.el) strips.append(masterStrip.el);
      masterStrip.update(song, ui, -1);
      const soloed = song.trackOrder.filter((id) => song.tracks[id].solo).length;
      soloOff.disabled = soloed === 0;
      W.setClass(soloOff, 'is-on', soloed > 0);
      W.setText(soloOff, soloed > 1 ? 'Solo off (' + soloed + ')' : 'Solo off');
      // The picked strip is the picked track's (so the mixer follows the track list and the other
      // panes), or the master once its strip was clicked. Its effects show in the rack.
      const chain = shownChain(song, ui);
      for (const [id, s] of made) W.setClass(s.el, 'is-picked', id === chain);
      W.setClass(masterStrip.el, 'is-picked', chain === 'master');
      rack.update(song, ui, chain);
      const open = made.get(ui.stripMenu);
      menu.update(song, ui, open ? open.head.getBoundingClientRect() : null);
    },
    /**
     * @param {import('../engine/messages.js').Meter} m
     * @param {number} now
     * @returns {void}
     */
    meter(m, now) {
      const left = m.tracksL || m.tracks || {};
      const right = m.tracksR || m.tracks || {};
      for (const [id, s] of made) s.meter(left[id] || 0, right[id] || 0, now);
      const mm = m.master || [0, 0];
      masterStrip.meter(mm[0], mm[1], now);
      masterStrip.limit(typeof m.limit === 'number' ? m.limit : 1, now);
      rack.meter(m, now);
    },
  };
}
