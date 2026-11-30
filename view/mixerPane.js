// The Mixer pane: the master and the 16 numbered mixer tracks (song.mixer), always all of them, as
// strips side by side; beside them the slots of the picked strip (view/slotColumn.js).
//
// The master stands first, at the left, and stays in view when the strips scroll sideways (a narrow
// window). A strip, top to bottom:
//   head     its number ("M" for the master) and its name, and a menu button. A click picks the
//            strip (its slots show at the side); a double-click on the name renames it; a right
//            click (or the button) opens its menu: rename and colour.
//   who      the instruments that play into it, as small chips in their colours with their names
//            (two, and "+N" for more). A strip nothing plays into is drawn fainter: at a glance the
//            strips in use stand out. An instrument whose loaded sound is not on this PC carries
//            the "no sound here" mark on its chip (stage 4; view/ownSounds.js)
//   pan, M S its pan, mute and solo (the master: mute, and the safety limiter's sign).
//   level    a stereo meter (from the meter's mixL / mixR by mixer number) beside its fader, with
//            the level in dB under it.
//   slots    ten small marks at the foot, one per slot, lit where an effect sits.
// A slot dragged from the slot column and dropped on a strip moves to that mixer track (Ctrl: a
// copy); the strip says "Move here" / "Copy here" while it is held over it.
//
// Controls have the scope 'mix:<n>' (0 = the master): volume, pan, mute, solo. Strips are made
// once and updated in place, so a fader drag is never cut short. Every size and colour is a theme
// value (the --mx-* ones in data/themes/default.json). It only draws: the input layer reads the
// data attributes, appMixer.js does the work.

import * as W from './widgets/index.js';
import { RANGES, DEFAULTS, TRACK_COLORS, anyMixerSolo } from '../song/song.js';
import { reductionDb } from '../input/fxMath.js';
import { createSlotColumn } from './slotColumn.js';
import { mixerColor, playersOf } from './mixRoute.js';
import { trackMark, createMark } from './ownSounds.js';
import {
  ACTION_STRIP_SELECT, ACTION_STRIP_MENU, ACTION_STRIP_RENAME_START, ACTION_STRIP_RENAME, ACTION_STRIP_COLOR,
  ACTION_SOLO_CLEAR, ACTION_CANCEL,
} from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

const VOLUME = { id: 'volume', name: 'Fader', kind: /** @type {'number'} */ ('number'), min: RANGES.volume.min, max: RANGES.volume.max, default: DEFAULTS.mixerVolume, curve: 'lin', unit: '' };
const PAN = { id: 'pan', name: 'Pan', kind: /** @type {'number'} */ ('number'), min: RANGES.pan.min, max: RANGES.pan.max, default: 0, curve: 'lin', unit: '' };
const MUTE = { id: 'mute', name: 'Mute', kind: /** @type {'toggle'} */ ('toggle'), min: 0, max: 1 };
const SOLO = { id: 'solo', name: 'Solo', kind: /** @type {'toggle'} */ ('toggle'), min: 0, max: 1 };

/** How many instruments a strip names by chip before it says "+N". */
const CHIPS = 2;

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
 * @property {(song: Song, ui: UiState) => void} update
 * @property {(left: number, right: number, now: number) => void} meter
 * @property {(gain: number, now: number) => void} limit   the master only: the limiter's smallest gain
 */

/**
 * A strip for mixer track n (0 = the master).
 * @param {number} n
 * @param {Defs} defs
 * @returns {Strip}
 */
function makeStrip(n, defs) {
  const master = n === 0;
  const id = String(n);
  const el = W.el('div', 'mx-strip' + (master ? ' mx-master' : ''));
  el.dataset.action = ACTION_STRIP_SELECT;
  el.dataset.mixer = id;
  // A slot dragged out of the slot column can be dropped on any strip.
  el.dataset.itemZone = 'slots';
  el.dataset.zoneId = id;
  const scope = 'mix:' + n;

  // ---- the head
  const head = W.el('div', 'mx-head');
  const num = W.el('span', 'mx-num', master ? 'M' : id);
  const name = W.el('span', 'mx-name', master ? 'Master' : '');
  const rename = /** @type {HTMLInputElement} */ (W.el('input', 'mx-rename'));
  head.append(num, name);
  head.dataset.context = ACTION_STRIP_MENU;
  head.dataset.mixer = id;
  if (!master) {
    // A click picks (as anywhere on the strip); the second click of a double-click renames.
    name.dataset.action = ACTION_STRIP_SELECT;
    name.dataset.dblaction = ACTION_STRIP_RENAME_START;
    name.dataset.mixer = id;
    rename.type = 'text';
    rename.maxLength = 64;
    rename.spellcheck = false;
    rename.dataset.change = ACTION_STRIP_RENAME;
    rename.dataset.mixer = id;
    rename.setAttribute('aria-label', 'Name of mixer track ' + n);
    rename.hidden = true;
    head.append(rename);
  }
  const more = button('icon-btn mx-more', '▾', ACTION_STRIP_MENU, { mixer: id }, master ? 'Colour' : 'Rename, colour');
  head.append(more);

  // ---- who plays into it
  const who = W.el('div', 'mx-who');

  // ---- pan, mute, solo (the master: mute and the limiter's sign)
  const mute = W.createToggle({ def: MUTE, scope, look: 'square', tone: 'mute', label: 'Mute' });
  mute.el.title = master ? 'Mute the master: silences everything' : 'Mute this mixer track (everything that plays into it)';
  /** @type {any} */ let solo = null;
  const buttons = W.el('div', 'mx-buttons');
  const limit = W.el('div', 'mx-limit');
  const limitText = W.el('span', 'mx-limit-text', 'LIMIT');
  const limitValue = W.el('span', 'mx-limit-value');
  if (master) {
    limit.append(limitText, limitValue);
    limit.title = 'The safety limiter on the master. It lights up when the mix is too loud and it is turning it down: lower the master or the tracks.';
    buttons.append(mute.el, limit);
  } else {
    solo = W.createToggle({ def: SOLO, scope, look: 'square', tone: 'solo', label: 'Solo' });
    solo.el.title = 'Solo this mixer track alone among the mixer tracks. Ctrl + click: add it to the solos.';
    buttons.append(mute.el, solo.el);
  }
  const pan = W.createFader({ def: PAN, scope, orient: 'h', label: 'Pan' });
  pan.el.classList.add('mx-pan');

  // ---- the level: meter, fader
  const meter = W.createMeter({ channels: 2 });
  const fader = W.createFader({ def: VOLUME, scope, variant: 'mixer', gainDb: true, label: master ? 'Master fader' : 'Fader of mixer track ' + n });
  fader.el.title = master ? 'The master fader: the whole mix' : 'This mixer track’s fader: after its slots, for everything that plays into it. (An instrument’s own volume is on its line in the sequencer.)';
  const level = W.group('mx-level', [meter.el, fader.el]);

  // ---- the slots, as ten small marks
  const marks = W.el('div', 'mx-marks');
  /** @type {HTMLElement[]} */
  const markEls = [];
  for (let s = 0; s < defs.limits.mixerSlots; s++) { const m = W.el('span', 'mx-mark'); markEls.push(m); marks.append(m); }

  el.append(head, who, pan.el, buttons, level, marks);
  let whoKey = '';
  let wasRenaming = false;
  let limitAt = -Infinity;
  let limitLow = 1;
  let limitShown = '';

  return {
    el,
    head,
    update(song, ui) {
      const mt = song.mixer[n];
      if (!mt) return;
      el.style.setProperty('--strip-color', mixerColor(song, n));
      if (!master) {
        // No name of its own: the number says enough (its name row stays free to double-click).
        W.setText(name, mt.name);
        W.setClass(name, 'is-unnamed', !mt.name);
        name.title = (mt.name ? mt.name : 'Mixer track ' + n) + ': click to pick, double-click to rename, right click for its menu';
      }
      fader.update({ value: mt.volume, active: ui.activeKey === scope + '|volume' });
      pan.update({ value: mt.pan, active: ui.activeKey === scope + '|pan' });
      mute.update({ value: mt.mute ? 1 : 0 });
      if (solo) solo.update({ value: mt.solo ? 1 : 0 });
      W.setClass(el, 'is-muted', mt.mute);
      W.setClass(el, 'is-solo', !!mt.solo);
      // Silent because another mixer track is soloed: shown like a muted one.
      W.setClass(el, 'is-quiet', !master && !mt.mute && !mt.solo && anyMixerSolo(song));
      W.setClass(more, 'is-on', ui.stripMenu === n);
      W.setClass(el, 'is-menu', ui.stripMenu === n);

      // Who plays into it.
      const players = playersOf(song, n);
      const marks = players.map((t) => trackMark(ui, t, defs));
      const key = players.map((t, i) => t.id + '/' + t.name + '/' + t.color + '/' + (marks[i] ? marks[i].kind : '')).join('|');
      if (key !== whoKey) {
        whoKey = key;
        const shown = players.length > CHIPS + 1 ? players.slice(0, CHIPS) : players;
        who.replaceChildren(...shown.map((t) => {
          const chip = W.el('span', 'mx-chip');
          chip.style.setProperty('--track-color', 'var(--track-' + t.color + ')');
          chip.append(W.el('span', 'mx-chip-dot'), W.el('span', 'mx-chip-name', t.name));
          chip.title = t.name + ' plays into ' + (master ? 'the master' : 'mixer track ' + n);
          const m = marks[players.indexOf(t)];
          if (m) {
            const mark = createMark('mx-own-mark');
            mark.set(m);
            chip.append(mark.el);
            chip.title += '. ' + m.text;
            W.setClass(chip, 'is-own-missing', m.kind === 'missing');
          }
          return chip;
        }));
        if (players.length > shown.length) {
          const rest = W.el('span', 'mx-chip mx-chip-more', '+' + (players.length - shown.length) + ' more');
          rest.title = players.slice(shown.length).map((t) => t.name).join(', ');
          who.append(rest);
        }
        if (!players.length) who.append(W.el('span', 'mx-who-none', master ? 'Nothing plays straight in' : 'Nothing plays in'));
        who.title = players.length ? 'Playing into it: ' + players.map((t) => t.name).join(', ') : 'No instrument plays into it yet. Give an instrument this number on its line in the sequencer.';
      }
      // A strip nothing plays into is fainter (the master never is: everything ends there).
      W.setClass(el, 'is-unused', !master && players.length === 0);

      // The slots: lit where an effect sits (dim when it is off).
      mt.slots.forEach((f, s) => {
        if (!markEls[s]) return;
        W.setClass(markEls[s], 'is-full', !!f);
        W.setClass(markEls[s], 'is-off', !!f && !f.on);
      });
      const count = mt.slots.filter((f) => !!f).length;
      marks.title = count ? count + (count === 1 ? ' effect' : ' effects') + ' in its slots' : 'Nothing in its slots';

      // Renaming on the strip.
      const renaming = !master && ui.stripRenaming === n;
      name.hidden = renaming;
      rename.hidden = !renaming;
      if (renaming && !wasRenaming) {
        rename.value = mt.name;
        rename.defaultValue = mt.name;
        // Put the cursor in the field (a view may move focus; it reads no device).
        rename.focus();
        rename.select();
      }
      wasRenaming = renaming;

      // A slot dragged from another strip's column, held over this strip.
      const d = ui.itemDrag;
      const drop = !!d && String(d.group).startsWith('slots:') && String(d.zone) === id && d.group !== 'slots:' + n;
      W.setClass(el, 'is-fx-drop', drop);
      if (drop) el.dataset.dropWord = mt.slots.some((f) => !f) ? (d.copy ? 'Copy here' : 'Move here') : 'No empty slot';
    },
    meter(left, right, now) { meter.update({ peaks: [left, right], now }); },
    limit(gain, now) {
      if (gain < 0.999) {
        if (now - limitAt > LIMIT_HOLD_MS || gain < limitLow) limitLow = gain;
        limitAt = now;
      }
      const on = now - limitAt < LIMIT_HOLD_MS;
      W.setClass(limit, 'is-on', on);
      // One line: the word while it rests, how many dB it turns down while it works.
      const text = on ? '−' + reductionDb(limitLow).toFixed(1) : '';
      if (text !== limitShown) { limitShown = text; W.setText(limitValue, text); limitText.hidden = on; }
    },
  };
}

/**
 * The menu of a strip: rename, colour. One for the whole mixer, shown under the strip it was
 * opened on.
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
  const rename = button('menu-item', 'Rename', ACTION_STRIP_RENAME_START, {}, 'Type a name (also: double-click the name). An empty name shows its number again.');
  const colours = W.el('div', 'mx-menu-colors');
  /** @type {HTMLButtonElement[]} */
  const swatches = [];
  const plain = button('color-swatch mx-swatch-default', '', ACTION_STRIP_COLOR, { color: '-1' }, 'No colour of its own');
  plain.style.setProperty('--swatch', 'var(--mx-default-color)');
  swatches.push(plain);
  colours.append(plain);
  for (let c = 0; c < TRACK_COLORS; c++) {
    const s = button('color-swatch', '', ACTION_STRIP_COLOR, { color: String(c) }, 'Colour ' + (c + 1));
    s.style.setProperty('--swatch', 'var(--track-' + c + ')');
    swatches.push(s);
    colours.append(s);
  }
  const renameRule = W.el('div', 'menu-rule');
  sheet.append(title, rename, renameRule, W.el('p', 'mx-menu-caption mx-menu-colors-caption', 'Colour'), colours);
  root.append(backdrop, sheet);

  return {
    el: root,
    update(song, ui, anchor) {
      const n = ui.stripMenu;
      const mt = n >= 0 ? song.mixer[n] : null;
      root.hidden = !mt || !anchor;
      if (!mt || !anchor) return;
      W.setText(title, n === 0 ? 'Master' : 'Mixer track ' + n + (mt.name ? ' · ' + mt.name : ''));
      rename.hidden = n === 0;
      renameRule.hidden = n === 0;
      for (const b of [rename, ...swatches]) b.dataset.mixer = String(n);
      swatches.forEach((s) => W.setClass(s, 'is-current', Number(s.dataset.color) === mt.color));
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
  const side = createSlotColumn({ defs: ctx.defs });
  const menu = createStripMenu();
  root.append(strips, side.el, menu.el, side.pops);
  /** @type {Strip[]} */
  const made = [];
  /** The strip picked when the strips were last drawn (a new pick is scrolled into view). */
  let shownSel = -1;

  // The pane's own tool: every solo off.
  const soloOff = button('pill-btn mx-solo-off', 'Solo off', ACTION_SOLO_CLEAR, {}, 'Take every instrument and every mixer track out of solo (Shift+U)');

  /**
   * Scrolls the strips sideways so a strip is in view beside the master (which stays at the left).
   * @param {HTMLElement} el
   * @returns {void}
   */
  function bringIntoView(el) {
    const master = made[0] ? made[0].el.offsetWidth : 0;
    const left = el.offsetLeft - strips.offsetLeft;
    const right = left + el.offsetWidth;
    const viewL = strips.scrollLeft + master;
    const viewR = strips.scrollLeft + strips.clientWidth;
    if (left < viewL) strips.scrollLeft = Math.max(0, left - master - 8);
    else if (right > viewR) strips.scrollLeft = right - strips.clientWidth + 8;
  }

  return {
    el: root,
    tools: [W.el('span', 'mx-tools-space'), soloOff],
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    update(song, ui) {
      while (made.length < song.mixer.length) {
        const s = makeStrip(made.length, ctx.defs);
        made.push(s);
        strips.append(s.el);
      }
      made.forEach((s, n) => {
        s.update(song, ui);
        W.setClass(s.el, 'is-picked', n === ui.mixerSel);
      });
      const soloed = song.trackOrder.filter((id) => song.tracks[id].solo).length + song.mixer.filter((mt, n) => n > 0 && mt.solo).length;
      soloOff.disabled = soloed === 0;
      W.setClass(soloOff, 'is-on', soloed > 0);
      W.setText(soloOff, soloed > 1 ? 'Solo off (' + soloed + ')' : 'Solo off');
      side.update(song, ui);
      if (ui.mixerSel !== shownSel && made[ui.mixerSel]) {
        shownSel = ui.mixerSel;
        bringIntoView(made[ui.mixerSel].el);
      }
      const open = ui.stripMenu >= 0 ? made[ui.stripMenu] : undefined;
      menu.update(song, ui, open ? open.head.getBoundingClientRect() : null);
    },
    /**
     * @param {import('../engine/messages.js').Meter} m
     * @param {number} now
     * @returns {void}
     */
    meter(m, now) {
      const mm = m.master || [0, 0];
      made.forEach((s, n) => {
        if (n === 0) s.meter(mm[0], mm[1], now);
        else s.meter(m.mixL ? m.mixL[n] || 0 : 0, m.mixR ? m.mixR[n] || 0 : 0, now);
      });
      if (made[0]) made[0].limit(typeof m.limit === 'number' ? m.limit : 1, now);
      side.meter(m, now);
    },
  };
}
