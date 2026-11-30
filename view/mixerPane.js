// The Mixer pane: the master and the 16 numbered mixer tracks (song.mixer), always all of them, as
// skinny strips side by side; at their left one tall meter for the picked strip; beside them, at
// the right, the slots of the picked strip (view/slotColumn.js), with the instruments that play
// into it at their top.
//
// Left to right: the tall meter, the master, then mixer tracks 1 to 16. The tall meter and the
// master stay in view when the strips scroll sideways (a narrow window).
//
// A strip, top to bottom:
//   number   its number ("M" for the master), and a small menu button that shows under the pointer.
//   name     its name written on its side, reading from the bottom up (a mixer track with no name
//            of its own shows "Mixer track N", faint), with a thin stereo meter standing beside
//            it (from the meter's mixL / mixR by mixer number). The master has the safety
//            limiter's sign on the other side of its meter, at the top (it is a little wider).
//   light    its mute and solo in one: lit (it plays), dark (muted), the solo colour (soloed),
//            dimmed (silent because another mixer track is soloed). A click mutes; a right click
//            or Ctrl + click solos; Shift with the solo gesture adds it to the solos
//            (appMixer.js). The master's light only mutes.
//   pan      a small knob.
//   fader    a cap on a thin line (the strip fader, view/widgets/fader.js).
//   slots    ten small marks at the foot, one per slot, lit where an effect sits.
// A click on a strip picks it (its slots show at the right); a double-click on its name, or a
// right click anywhere on it but the light, opens its menu: its name and its colour. A strip
// nothing plays into is drawn fainter. A slot dragged from the slot column and dropped on a strip
// moves to that mixer track (Ctrl: a copy); the strip says "Move here" / "Copy here" while it is
// held over it. Its hover hint says who plays into it.
//
// The tall meter shows the level of the picked strip (or of the strip whose fader or pan is being
// dragged), with the dB numbers beside it, its number in its colour, and its fader level and pan
// as numbers in boxes of fixed width: the only place a mixer level is written out (besides the
// hover hints).
//
// Controls have the scope 'mix:<n>' (0 = the master): volume, pan. Strips are made once and
// updated in place, so a fader drag is never cut short. Every size and colour is a theme value
// (the --mx-* ones in data/themes/default.json). It only draws: the input layer reads the data
// attributes, appMixer.js does the work.

import * as W from './widgets/index.js';
import { RANGES, DEFAULTS, TRACK_COLORS, anyMixerSolo } from '../song/song.js';
import { reductionDb } from '../input/fxMath.js';
import { createSlotColumn } from './slotColumn.js';
import { mixerColor, playersOf } from './mixRoute.js';
import {
  ACTION_STRIP_SELECT, ACTION_STRIP_MENU, ACTION_STRIP_RENAME_START, ACTION_STRIP_RENAME, ACTION_STRIP_COLOR,
  ACTION_STRIP_LIGHT, ACTION_STRIP_SOLO, ACTION_SOLO_CLEAR, ACTION_CANCEL,
} from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

const VOLUME = { id: 'volume', name: 'Fader', kind: /** @type {'number'} */ ('number'), min: RANGES.volume.min, max: RANGES.volume.max, default: DEFAULTS.mixerVolume, curve: 'lin', unit: '' };
const PAN = { id: 'pan', name: 'Pan', kind: /** @type {'number'} */ ('number'), min: RANGES.pan.min, max: RANGES.pan.max, default: 0, curve: 'lin', unit: '' };

/** How long the limiter's sign stays lit after the limiter last worked (ms). */
const LIMIT_HOLD_MS = 1200;

/** The dB numbers beside the tall meter (its scale runs from −60 dB to 0 dB, as every meter's). */
const BIG_SCALE_DB = [0, -3, -6, -9, -12, -18, -24, -36, -48];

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
 * What a mixer track is called in a hint: "the master", "mixer track 3", "mixer track 3 (Lead)".
 * @param {Song} song
 * @param {number} n
 * @returns {string}
 */
function trackWords(song, n) {
  if (n === 0) return 'the master';
  const mt = song.mixer[n];
  return 'mixer track ' + n + (mt && mt.name ? ' (' + mt.name + ')' : '');
}

/**
 * @typedef {Object} Strip
 * @property {HTMLElement} el
 * @property {HTMLElement} top      the number row (the strip's menu opens under it)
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
  // A right click anywhere on the strip (but the light) opens its menu.
  el.dataset.context = ACTION_STRIP_MENU;
  // A slot dragged out of the slot column can be dropped on any strip.
  el.dataset.itemZone = 'slots';
  el.dataset.zoneId = id;
  const scope = 'mix:' + n;

  // ---- the number, and the menu button (it shows under the pointer)
  const top = W.el('div', 'mx-top');
  const num = W.el('span', 'mx-num', master ? 'M' : id);
  const more = button('icon-btn mx-more', '▾', ACTION_STRIP_MENU, { mixer: id }, master ? 'Colour' : 'Name, colour');
  top.append(num, more);

  // ---- the name on its side, the meter beside it
  const nameBox = W.el('div', 'mx-namebox');
  const nameCol = W.el('div', 'mx-namecol');
  const name = W.el('span', 'mx-name', master ? 'Master' : '');
  if (!master) {
    // A click picks (as anywhere on the strip); the second click of a double-click renames.
    name.dataset.action = ACTION_STRIP_SELECT;
    name.dataset.dblaction = ACTION_STRIP_RENAME_START;
    name.dataset.mixer = id;
  }
  nameCol.append(name);
  const meter = W.createMeter({ channels: 2 });
  meter.el.classList.add('mx-meter');
  nameBox.append(nameCol, meter.el);
  // The master: the limiter's sign on the other side of its meter, at the top, in a column of its
  // own (written on its side like the name), so it never moves anything when it lights.
  const limit = W.el('div', 'mx-limit');
  const limitText = W.el('span', 'mx-limit-text', 'LIMIT');
  const limitValue = W.el('span', 'mx-limit-value');
  if (master) {
    limit.append(limitText, limitValue);
    limit.title = 'The safety limiter on the master. It lights up when the mix is too loud and it is turning it down (it shows by how many dB): lower the master or the tracks.';
    nameBox.append(limit);
  }

  // ---- the light: mute and solo
  const light = /** @type {HTMLButtonElement} */ (W.el('button', 'mx-light'));
  light.type = 'button';
  light.dataset.action = ACTION_STRIP_LIGHT;
  light.dataset.context = ACTION_STRIP_SOLO;
  light.dataset.mixer = id;
  light.append(W.el('span', 'mx-lamp'));

  // ---- pan, fader
  const pan = W.createKnob({ def: PAN, scope, size: 'sm', label: master ? 'Master pan' : 'Pan of mixer track ' + n });
  pan.el.classList.add('mx-pan');
  const fader = W.createFader({ def: VOLUME, scope, variant: 'strip', gainDb: true, label: master ? 'Master fader' : 'Fader of mixer track ' + n });
  fader.el.classList.add('mx-fader');

  // ---- the slots, as ten small marks
  const marks = W.el('div', 'mx-marks');
  /** @type {HTMLElement[]} */
  const markEls = [];
  for (let s = 0; s < defs.limits.mixerSlots; s++) { const m = W.el('span', 'mx-mark'); markEls.push(m); marks.append(m); }

  el.append(top, nameBox, light, pan.el, fader.el, marks);
  let lightKey = '';
  let hintKey = '';
  let faderShown = '';
  let limitAt = -Infinity;
  let limitLow = 1;
  let limitShown = '';

  return {
    el,
    top,
    update(song, ui) {
      const mt = song.mixer[n];
      if (!mt) return;
      el.style.setProperty('--strip-color', mixerColor(song, n));
      if (!master) {
        // No name of its own: "Mixer track N", faint.
        W.setText(name, mt.name || 'Mixer track ' + n);
        W.setClass(name, 'is-unnamed', !mt.name);
      }
      const quiet = !master && !mt.mute && !mt.solo && anyMixerSolo(song);
      fader.update({ value: mt.volume, active: ui.activeKey === scope + '|volume' });
      const level = fader.text();
      if (level !== faderShown) {
        faderShown = level;
        fader.el.title = (master ? 'The master fader: the whole mix. ' : 'This mixer track’s fader: after its slots, for everything that plays into it. ')
          + 'Now ' + level + '. Drag up or down (Shift: finer); double-click or Ctrl + click: back to 0 dB.';
      }
      const panText = W.formatValue(mt.pan, PAN);
      pan.update({ value: mt.pan, active: ui.activeKey === scope + '|pan', hint: 'Pan: ' + panText + '. Drag up or down; double-click or Ctrl + click: back to the middle.' });
      W.setClass(el, 'is-muted', mt.mute);
      W.setClass(el, 'is-solo', !!mt.solo);
      // Silent because another mixer track is soloed: drawn like a muted one.
      W.setClass(el, 'is-quiet', quiet);
      W.setClass(more, 'is-on', ui.stripMenu === n);
      W.setClass(el, 'is-menu', ui.stripMenu === n);

      // The light, and what it says it does.
      const lk = (mt.mute ? 'm' : '') + (mt.solo ? 's' : '') + (quiet ? 'q' : '');
      if (lk !== lightKey) {
        lightKey = lk;
        W.setClass(light, 'is-muted', mt.mute);
        W.setClass(light, 'is-solo', !!mt.solo);
        W.setClass(light, 'is-quiet', quiet);
        const who = master ? 'The master' : 'Mixer track ' + n;
        const now = mt.mute ? (mt.solo ? 'soloed but muted' : 'muted')
          : mt.solo ? 'soloed' : quiet ? 'silent: another mixer track is soloed' : 'playing';
        const hint = master
          ? who + ': ' + now + '. Click: ' + (mt.mute ? 'unmute' : 'mute') + ' (silences everything).'
          : who + ': ' + now + '. Click: ' + (mt.mute ? 'unmute' : 'mute') + '. Right click or Ctrl + click: '
            + (mt.solo ? 'take it out of solo' : 'solo it alone') + '. Shift + right click (or Ctrl + Shift + click): add it to the solos or take it out.';
        light.title = hint;
        light.setAttribute('aria-label', hint);
        light.setAttribute('aria-pressed', mt.mute ? 'true' : 'false');
      }

      // Who plays into it: in its hover hint (their chips show beside the slots when it is picked).
      const players = playersOf(song, n);
      const hk = mt.name + '#' + players.map((t) => t.name).join('|');
      if (hk !== hintKey) {
        hintKey = hk;
        const head = master ? 'Master' : 'Mixer track ' + n + (mt.name ? ' · ' + mt.name : '');
        const into = players.length ? 'Playing into it: ' + players.map((t) => t.name).join(', ') + '.'
          : master ? 'No instrument plays straight into it (everything ends here).'
            : 'No instrument plays into it yet. Give an instrument this number on its line in the sequencer.';
        el.title = head + '\n' + into + '\nClick: pick it (its slots show at the right). ' + (master ? '' : 'Double-click the name: rename. ') + 'Right click: its menu.';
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
      // The word while it rests, how many dB it turns down while it works.
      const text = on ? '−' + reductionDb(limitLow).toFixed(1) : '';
      if (text !== limitShown) { limitShown = text; W.setText(limitValue, text); limitText.hidden = on; }
    },
  };
}

/**
 * The tall meter at the left of the strips: the level of the picked strip (or of the one whose
 * fader or pan is being dragged), with the dB numbers beside it, the strip's number in its colour,
 * and its fader level and pan as numbers.
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState) => void, meter: (m: import('../engine/messages.js').Meter, now: number) => void}}
 */
function createBigMeter() {
  const root = W.el('div', 'mx-big');
  const top = W.el('div', 'mx-top mx-big-top');
  const num = W.el('span', 'mx-big-num');
  top.append(num);
  const body = W.el('div', 'mx-big-body');
  const scale = W.el('div', 'mx-big-scale');
  scale.setAttribute('aria-hidden', 'true');
  for (const db of BIG_SCALE_DB) {
    // In a short mixer the in-between numbers give way (view/mixer.css): first 3, 9; then 6, 18, 36.
    const kind = db === -3 || db === -9 ? ' is-fine' : db === -6 || db === -18 || db === -36 ? ' is-mid' : '';
    const tick = W.el('span', 'mx-big-tick' + kind, db === 0 ? '0' : String(-db));
    tick.style.setProperty('--pos', String(W.meterPos(Math.pow(10, db / 20))));
    scale.append(tick);
  }
  const meter = W.createMeter({ channels: 2 });
  meter.el.classList.add('mx-big-meter');
  body.append(scale, meter.el);
  /**
   * A number in a box of fixed width, with a small caption over it.
   * @param {string} caption
   * @returns {{el: HTMLElement, value: HTMLElement}}
   */
  const box = (caption) => {
    const el = W.el('div', 'mx-big-val');
    const value = W.el('span', 'mx-big-val-num');
    el.append(W.el('span', 'mx-big-val-cap', caption), value);
    return { el, value };
  };
  const level = box('Level');
  const panBox = box('Pan');
  const vals = W.el('div', 'mx-big-vals');
  vals.append(level.el, panBox.el);
  root.append(top, body, vals);
  /** The mixer track it shows. */
  let shown = 0;
  let hintKey = '';

  return {
    el: root,
    update(song, ui) {
      // While a strip's fader or pan is being dragged, that strip; otherwise the picked one.
      const drag = /^mix:(\d+)\|/.exec(ui.activeKey || '');
      const n = drag && song.mixer[Number(drag[1])] ? Number(drag[1]) : Math.max(0, Math.min(song.mixer.length - 1, ui.mixerSel));
      shown = n;
      const mt = song.mixer[n];
      root.style.setProperty('--strip-color', mixerColor(song, n));
      W.setText(num, n === 0 ? 'M' : String(n));
      W.setText(level.value, W.formatValue(mt.volume, VOLUME, { gainDb: true }));
      W.setText(panBox.value, W.formatValue(mt.pan, PAN));
      W.setClass(root, 'is-muted', mt.mute || (n > 0 && !mt.solo && anyMixerSolo(song)));
      const hk = n + '#' + mt.name;
      if (hk !== hintKey) {
        hintKey = hk;
        const words = trackWords(song, n);
        root.title = 'The level of ' + words + ' (the picked strip; the one whose fader or pan you drag, while you drag it). The numbers beside the meter are dB under 0; under it, its fader level and its pan.';
      }
    },
    meter(m, now) {
      const mm = m.master || [0, 0];
      if (shown === 0) meter.update({ peaks: [mm[0], mm[1]], now });
      else meter.update({ peaks: [m.mixL ? m.mixL[shown] || 0 : 0, m.mixR ? m.mixR[shown] || 0 : 0], now });
    },
  };
}

/**
 * The menu of a strip: its name (a field to type in; numbered strips only) and its colour. One
 * for the whole mixer, shown under the strip it was opened on. A double-click on a strip's name
 * opens it with the name ready to type.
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
  const nameCaption = W.el('p', 'mx-menu-caption mx-menu-name-caption', 'Name');
  const field = /** @type {HTMLInputElement} */ (W.el('input', 'mx-menu-name'));
  field.type = 'text';
  field.maxLength = 64;
  field.spellcheck = false;
  field.placeholder = 'No name';
  field.dataset.change = ACTION_STRIP_RENAME;
  // Enter keeps the name and closes the menu (Escape: the old name, and closes it).
  field.dataset.enter = ACTION_CANCEL;
  field.title = 'Type a name and press Enter (Escape: keep the old one). An empty name shows its number again.';
  const renameRule = W.el('div', 'menu-rule');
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
  sheet.append(title, nameCaption, field, renameRule, W.el('p', 'mx-menu-caption mx-menu-colors-caption', 'Colour'), colours);
  root.append(backdrop, sheet);
  /** The mixer track the menu was last shown for, and whether its field was asked to take the typing. */
  let shownFor = -1;
  let wasRenaming = false;

  return {
    el: root,
    update(song, ui, anchor) {
      const n = ui.stripMenu;
      const mt = n >= 0 ? song.mixer[n] : null;
      root.hidden = !mt || !anchor;
      if (!mt || !anchor) { shownFor = -1; wasRenaming = false; return; }
      W.setText(title, n === 0 ? 'Master' : 'Mixer track ' + n + (mt.name ? ' · ' + mt.name : ''));
      nameCaption.hidden = n === 0;
      field.hidden = n === 0;
      renameRule.hidden = n === 0;
      field.dataset.mixer = String(n);
      field.setAttribute('aria-label', 'Name of mixer track ' + n);
      // The name in the field: when the menu opens, and whenever it changes while nobody types.
      if (n !== shownFor || (document.activeElement !== field && field.value !== mt.name)) {
        field.value = mt.name;
        field.defaultValue = mt.name;
      }
      shownFor = n;
      for (const b of swatches) b.dataset.mixer = String(n);
      swatches.forEach((s) => W.setClass(s, 'is-current', Number(s.dataset.color) === mt.color));
      // Under the strip's number; above it when there is no room below.
      const box = sheet.getBoundingClientRect();
      const gap = 2;
      const below = anchor.bottom + gap + box.height <= window.innerHeight - 4;
      sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, anchor.left)) + 'px';
      sheet.style.top = (below ? anchor.bottom + gap : Math.max(4, anchor.top - gap - box.height)) + 'px';
      // Opened by a double-click on the name: the cursor goes into the field (a view may move
      // focus; it reads no device).
      const renaming = n > 0 && ui.stripRenaming === n;
      if (renaming && !wasRenaming) {
        field.focus();
        field.select();
      }
      wasRenaming = renaming;
    },
  };
}

/**
 * @param {{defs: Defs}} ctx
 */
export function createMixerPane(ctx) {
  const root = W.el('div', 'mixer');
  const big = createBigMeter();
  const strips = W.el('div', 'mx-strips');
  const side = createSlotColumn({ defs: ctx.defs });
  const menu = createStripMenu();
  root.append(big.el, strips, side.el, menu.el, side.pops);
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
      big.update(song, ui);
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
      menu.update(song, ui, open ? open.top.getBoundingClientRect() : null);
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
      big.meter(m, now);
      side.meter(m, now);
    },
  };
}
