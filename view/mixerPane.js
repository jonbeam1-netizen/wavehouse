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
//   slots    ten small marks, one per slot, lit where an effect sits. A track with no route left
//            (it is silent) shows a red "goes nowhere" sign over them (step 53b; whether it is
//            picked or not).
//   foot     (step 53b) a row of a fixed size with the route from the PICKED mixer track into
//            this strip: a small arrow when the picked track
//            does not go here (a click: "Route to this track", as well as where it goes; a right
//            click: also "Route to this track only"), dimmed and doing nothing where that would
//            close a loop (its hint says why), or a small knob when it does (how much, 0 to
//            100 %; a right click: "Route to this track only", "Remove this route"). The picked
//            strip shows a dot there instead: the lines start from it. The master is a strip
//            like the others here; when it is picked nothing shows (the master goes nowhere).
// Under the strips, curved lines run from the picked strip's dot to each of its knobs, in its
// colour (createRouteLines). A click on a strip picks it (its slots show at the right); a
// double-click on its name, or a right click anywhere on it but the light and the foot's arrow or
// knob, opens its menu: its name and its colour. A strip nothing plays into and no mixer track is
// routed into is drawn fainter. A slot dragged from the slot column and dropped on a strip moves
// to that mixer track (Ctrl: a copy); the strip says "Move here" / "Copy here" while it is held
// over it. Its hover hint says who plays into it, which mixer tracks are routed into it and where
// it goes. Mute, solo and the faint "silent by solo" look follow mixerAudible (song/song.js).
//
// The tall meter shows the level of the picked strip (or of the strip whose fader or pan is being
// dragged), with the dB numbers beside it, its number in its colour, and its fader level and pan
// as numbers in boxes of fixed width: the only place a mixer level is written out (besides the
// hover hints).
//
// Controls have the scope 'mix:<n>' (0 = the master): volume, pan; a route knob has the scope
// 'route:<picked>:<n>' and the param 'amount'. Strips are made once and
// updated in place, so a fader drag is never cut short. Every size and colour is a theme value
// (the --mx-* ones in data/themes/default.json). It only draws: the input layer reads the data
// attributes, appMixer.js does the work.

import * as W from './widgets/index.js';
import { RANGES, DEFAULTS, TRACK_COLORS, mixerAudible } from '../song/song.js';
import { ROUTE_AMOUNT, ROUTE_TEXT, mixerRoutes, routeOf, routeRefusal, routeFeeders } from '../song/routes.js';
import { reductionDb } from '../input/fxMath.js';
import { createSlotColumn } from './slotColumn.js';
import { mixerColor, playersOf, routeWords, feederWords, placeWords, amountWords } from './mixRoute.js';
import {
  ACTION_STRIP_SELECT, ACTION_STRIP_MENU, ACTION_STRIP_RENAME_START, ACTION_STRIP_RENAME, ACTION_STRIP_COLOR,
  ACTION_STRIP_LIGHT, ACTION_STRIP_SOLO, ACTION_SOLO_CLEAR, ACTION_CANCEL,
  ACTION_STRIP_ROUTE_ADD, ACTION_STRIP_ROUTE_ONLY, ACTION_STRIP_ROUTE_REMOVE, ACTION_STRIP_ROUTE_MENU,
  ACTION_STRIP_ROUTE_KNOB, ACTION_STRIPS_SCROLL,
} from '../input/actions.js';
import { feel } from '../feel.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

const VOLUME = { id: 'volume', name: 'Fader', kind: /** @type {'number'} */ ('number'), min: RANGES.volume.min, max: RANGES.volume.max, default: DEFAULTS.mixerVolume, curve: 'lin', unit: '' };
const PAN = { id: 'pan', name: 'Pan', kind: /** @type {'number'} */ ('number'), min: RANGES.pan.min, max: RANGES.pan.max, default: 0, curve: 'lin', unit: '' };
/** A route's "how much" (the knob at the foot of the strip the sound goes into): 0..1, reset to all of it. */
const ROUTE = { id: 'amount', name: 'How much', kind: /** @type {'number'} */ ('number'), min: 0, max: 1, default: ROUTE_AMOUNT, curve: 'lin', unit: '%' };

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
  if (title) { b.dataset.hint = title; b.setAttribute('aria-label', title); }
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
 * Why the picked mixer track may not be routed into a strip, in plain words naming both.
 * @param {Song} song
 * @param {number} from
 * @param {number} to
 * @param {string} key   a key of ROUTE_TEXT (routeRefusal)
 * @returns {string}
 */
function refusalWords(song, from, to, key) {
  const a = 'Mixer track ' + from;
  if (key === 'loop') {
    return a + ' cannot be routed into ' + placeWords(song, to, true) + ': ' + placeWords(song, to, true)
      + ' already sends its sound into mixer track ' + from + ' (straight or through other tracks), so the sound would go round in a loop.';
  }
  return a + ' cannot be routed into ' + placeWords(song, to, true) + '. ' + (/** @type {any} */ (ROUTE_TEXT)[key] || '');
}

/**
 * The arrow at the foot of a strip, drawn: a short line with a head pointing up, into the strip.
 * @returns {SVGElement}
 */
function arrowGlyph() {
  const g = W.svg('svg', { class: 'mx-route-glyph', viewBox: '0 0 12 12', 'aria-hidden': 'true' });
  g.append(W.svg('path', { d: 'M6 10.4V2.4M2.6 5.6L6 2.2L9.4 5.6' }));
  return g;
}

/**
 * The "goes nowhere" sign, drawn: a ring with a line through it.
 * @returns {SVGElement}
 */
function nowhereGlyph() {
  const g = W.svg('svg', { class: 'mx-nowhere-glyph', viewBox: '0 0 12 12', 'aria-hidden': 'true' });
  g.append(W.svg('circle', { cx: 6, cy: 6, r: 4.2 }), W.svg('path', { d: 'M3.1 8.9L8.9 3.1' }));
  return g;
}

/**
 * @typedef {Object} Strip
 * @property {HTMLElement} el
 * @property {HTMLElement} top      the number row (the strip's menu opens under it)
 * @property {HTMLElement} into     the row at its foot for the route from the picked track (arrow, knob,
 *                                  or on the picked strip the dot its lines start from)
 * @property {HTMLElement} socket   that dot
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
    limit.dataset.hint = 'The safety limiter on the master. It lights up when the mix is too loud and it is turning it down (it shows by how many dB): lower the master or the tracks.';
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
  // A right click on them opens the control menu (its "Automate" makes an automation clip; item 58).
  pan.el.dataset.controlMenu = 'desk';
  fader.el.dataset.controlMenu = 'desk';

  // ---- the slots, as ten small marks
  const marks = W.el('div', 'mx-marks');
  /** @type {HTMLElement[]} */
  const markEls = [];
  for (let s = 0; s < defs.limits.mixerSlots; s++) { const m = W.el('span', 'mx-mark'); markEls.push(m); marks.append(m); }
  // The "goes nowhere" sign (step 53b): this track has no route left, so it is silent. It lies over
  // the slot marks (in their row, which keeps its size), so it never moves anything.
  const marksRow = W.el('div', 'mx-marksrow');
  const nowhere = W.el('span', 'mx-nowhere');
  nowhere.setAttribute('role', 'img');
  nowhere.append(nowhereGlyph());
  nowhere.hidden = true;
  marksRow.append(marks, nowhere);

  // ---- the foot (step 53b): the route from the picked mixer track into this strip, in a row of a
  // fixed size whatever shows in it: the arrow (the picked track does not go into this one: a click
  // sends it here as well), dimmed where that would close a loop; the knob (it does: how much); on
  // the picked strip itself, the dot its lines start from.
  const into = W.el('div', 'mx-foot');
  const arrow = button('mx-route-arrow', '', ACTION_STRIP_ROUTE_ADD, { to: id });
  arrow.dataset.context = ACTION_STRIP_ROUTE_MENU;
  arrow.append(arrowGlyph());
  // The knob sits in a box of its own: a click on it (no drag) keeps the pick, a right click opens its menu.
  const knobBox = W.el('span', 'mx-route-knob-box');
  knobBox.dataset.action = ACTION_STRIP_ROUTE_KNOB;
  knobBox.dataset.context = ACTION_STRIP_ROUTE_MENU;
  knobBox.dataset.to = id;
  const knob = W.createKnob({ def: ROUTE, scope: 'route:0:' + n, size: 'sm', label: 'How much' });
  knob.el.classList.add('mx-route-knob');
  knobBox.append(knob.el);
  const socket = W.el('span', 'mx-socket');
  into.append(arrow, knobBox, socket);
  arrow.hidden = true;
  knobBox.hidden = true;
  socket.hidden = true;

  el.append(top, nameBox, light, pan.el, fader.el, marksRow, into);
  let lightKey = '';
  let hintKey = '';
  let footKey = '';
  let faderShown = '';
  let limitAt = -Infinity;
  let limitLow = 1;
  let limitShown = '';

  return {
    el,
    top,
    into,
    socket,
    update(song, ui) {
      const mt = song.mixer[n];
      if (!mt) return;
      el.style.setProperty('--strip-color', mixerColor(song, n));
      if (!master) {
        // No name of its own: "Mixer track N", faint.
        W.setText(name, mt.name || 'Mixer track ' + n);
        W.setClass(name, 'is-unnamed', !mt.name);
      }
      // Silent by solo (song/routes.js): not soloed, and no soloed track sends into it or gets
      // sound from it. A muted one says "muted" instead.
      const quiet = !mt.mute && !mixerAudible(song, n);
      fader.update({ value: mt.volume, active: ui.activeKey === scope + '|volume' });
      const level = fader.text();
      if (level !== faderShown) {
        faderShown = level;
        fader.el.dataset.hint = (master ? 'The master fader: the whole mix. ' : 'This mixer track’s fader: after its slots, for everything that plays into it. ')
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
          : mt.solo ? 'soloed' : quiet ? 'silent: other mixer tracks are soloed, and none of them sends into this one or gets its sound' : 'playing';
        const hint = master
          ? who + ': ' + now + '. Click: ' + (mt.mute ? 'unmute' : 'mute') + ' (silences everything).'
          : who + ': ' + now + '. Click: ' + (mt.mute ? 'unmute' : 'mute') + '. Right click or Ctrl + click: '
            + (mt.solo ? 'take it out of solo' : 'solo it alone') + '. Shift + right click (or Ctrl + Shift + click): add it to the solos or take it out.';
        light.dataset.hint = hint;
        light.setAttribute('aria-label', hint);
        light.setAttribute('aria-pressed', mt.mute ? 'true' : 'false');
      }

      // Who plays into it, which mixer tracks are routed into it and where it goes: in its hover
      // hint (the instruments' chips show beside the slots when it is picked).
      const players = playersOf(song, n);
      const feeders = routeFeeders(song, n);
      const goes = master ? '' : routeWords(song, n);
      const fed = feederWords(song, n);
      const hk = mt.name + '#' + players.map((t) => t.name).join('|') + '#' + goes + '#' + fed;
      if (hk !== hintKey) {
        hintKey = hk;
        const head = master ? 'Master' : 'Mixer track ' + n + (mt.name ? ' · ' + mt.name : '');
        const plays = players.length ? 'Playing into it: ' + players.map((t) => t.name).join(', ') + '.'
          : master ? 'No instrument plays straight into it.'
            : 'No instrument plays into it yet. Give an instrument this number on its line in the sequencer.';
        const routed = fed ? 'Mixer tracks routed into it: ' + fed + '.' : 'No mixer track is routed into it.';
        const where = master ? 'It goes to the speakers (through the safety limiter).'
          : goes ? 'It goes into ' + goes + '.' : 'It goes nowhere: it has no route left, so nothing of it is heard.';
        el.dataset.hint = head + '\n' + plays + '\n' + routed + '\n' + where + '\nClick: pick it (its slots show at the right' + (master ? ')' : '; the foot of every other strip shows where it goes)') + '. '
          + (master ? '' : 'Double-click the name: rename. ') + 'Right click: its menu.';
      }
      // A strip nothing plays into and no mixer track is routed into is fainter (the master never
      // is: everything ends there).
      W.setClass(el, 'is-unused', !master && players.length === 0 && feeders.length === 0);

      // The foot: the route from the picked mixer track into this one, and the "goes nowhere" sign.
      const sel = ui.mixerSel;
      const mine = mixerRoutes(song, n);
      const route = sel > 0 && sel !== n ? routeOf(song, sel, n) : null;
      const refusal = sel > 0 && sel !== n && !route ? routeRefusal(song, sel, n) : '';
      /** @type {'none'|'socket'|'knob'|'arrow'|'refused'} */
      const shows = sel <= 0 ? 'none' : sel === n ? (mine.length ? 'socket' : 'none') : route ? 'knob' : refusal ? 'refused' : 'arrow';
      const lost = !master && mine.length === 0;
      const routeScope = 'route:' + sel + ':' + n;
      const fk = shows + '#' + sel + '#' + lost + '#' + refusal + '#' + (route ? route.amount : '') + '#' + mt.name + '#' + (song.mixer[sel] ? song.mixer[sel].name : '');
      if (fk !== footKey) {
        footKey = fk;
        arrow.hidden = shows !== 'arrow' && shows !== 'refused';
        knobBox.hidden = shows !== 'knob';
        socket.hidden = shows !== 'socket';
        nowhere.hidden = !lost;
        arrow.dataset.from = String(sel);
        knobBox.dataset.from = String(sel);
        knob.el.dataset.scope = routeScope;
        W.setClass(arrow, 'is-refused', shows === 'refused');
        const sender = 'mixer track ' + sel + (song.mixer[sel] && song.mixer[sel].name ? ' · ' + song.mixer[sel].name : '');
        const here = placeWords(song, n, true);
        const arrowHint = shows === 'refused' ? refusalWords(song, sel, n, refusal)
          : 'Route ' + sender + ' into ' + here + ' as well (it keeps going where it goes now). Right click: "Route to this track only".';
        arrow.dataset.hint = arrowHint;
        arrow.setAttribute('aria-label', arrowHint);
        if (shows === 'refused') arrow.setAttribute('aria-disabled', 'true'); else arrow.removeAttribute('aria-disabled');
        const amount = route ? route.amount : ROUTE_AMOUNT;
        knob.el.setAttribute('aria-label', 'How much of ' + sender + ' goes into ' + here);
        knobBox.dataset.hint = 'How much of ' + sender + ' goes into ' + here + ': ' + amountWords(amount)
          + '. Drag up or down (Shift: finer); double-click or Ctrl + click: back to 100 %. Right click: "Route to this track only" or "Remove this route".';
        socket.dataset.hint = 'Mixer track ' + n + ' is picked: the lines from here run to the knobs of the mixer tracks it goes into.';
        const lostHint = 'Mixer track ' + n + ' goes nowhere: it has no route left, so nothing of it is heard. '
          + 'To give it one: pick it, then click the arrow at the foot of the master (or of another mixer track).';
        nowhere.dataset.hint = lostHint;
        nowhere.setAttribute('aria-label', lostHint);
      }
      if (shows === 'knob' && route) {
        knob.update({ value: route.amount, active: ui.activeKey === routeScope + '|amount' });
        W.setClass(knobBox, 'is-menu', !!ui.routePop && ui.routePop.from === sel && ui.routePop.to === n);
      }
      W.setClass(arrow, 'is-menu', !!ui.routePop && ui.routePop.from === sel && ui.routePop.to === n);

      // The slots: lit where an effect sits (dim when it is off).
      mt.slots.forEach((f, s) => {
        if (!markEls[s]) return;
        W.setClass(markEls[s], 'is-full', !!f);
        W.setClass(markEls[s], 'is-off', !!f && !f.on);
      });
      const count = mt.slots.filter((f) => !!f).length;
      marks.dataset.hint = count ? count + (count === 1 ? ' effect' : ' effects') + ' in its slots' : 'Nothing in its slots';

      // A slot dragged from another strip's column, held over this strip.
      const d = ui.itemDrag;
      const drop = !!d && String(d.group).startsWith('slots:') && String(d.zone) === id && d.group !== 'slots:' + n;
      W.setClass(el, 'is-fx-drop', drop);
      if (drop) el.dataset.dropWord = mt.slots.some((f) => !f) ? (d.copy ? 'Copy here' : 'Move here') : 'No empty slot';
    },
    meter(left, right, now) { meter.update({ peaks: [left, right], now }); },
    limit(gain, now) {
      if (gain < 0.999) {
        if (now - limitAt > feel('mixLimitHoldMs', LIMIT_HOLD_MS) || gain < limitLow) limitLow = gain;
        limitAt = now;
      }
      const on = now - limitAt < feel('mixLimitHoldMs', LIMIT_HOLD_MS);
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
      W.setClass(root, 'is-muted', !mixerAudible(song, n));
      const hk = n + '#' + mt.name;
      if (hk !== hintKey) {
        hintKey = hk;
        const words = trackWords(song, n);
        root.dataset.hint = 'The level of ' + words + ' (the picked strip; the one whose fader or pan you drag, while you drag it). The numbers beside the meter are dB under 0; under it, its fader level and its pan.';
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
  field.dataset.hint = 'Type a name and press Enter (Escape: keep the old one). An empty name shows its number again.';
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
 * The small menu of a route at the foot of a strip (a right click on its arrow or knob). One for
 * the whole mixer, fixed to the screen at the arrow or knob that asked (above it when there is no
 * room below). Arrow: "Route to this track", "Route to this track only". Knob: "Route to this
 * track only", "Remove this route". No "Sidechain" lines (decided: later, if ever).
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState, anchor: DOMRect|null) => void}}
 */
function createRoutePop() {
  const root = W.el('div', 'mx-route-pop');
  root.hidden = true;
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet mx-route-menu');
  const title = W.el('p', 'menu-title');
  const add = button('menu-item', 'Route to this track', ACTION_STRIP_ROUTE_ADD);
  const only = button('menu-item', 'Route to this track only', ACTION_STRIP_ROUTE_ONLY);
  const remove = button('menu-item', 'Remove this route', ACTION_STRIP_ROUTE_REMOVE);
  sheet.append(title, add, only, remove);
  root.append(backdrop, sheet);

  return {
    el: root,
    update(song, ui, anchor) {
      const p = ui.routePop;
      // Only for the picked track (a pick elsewhere leaves it behind), and only while it has
      // something to offer.
      const ok = !!p && !!anchor && p.from === ui.mixerSel && p.from > 0 && !!song.mixer[p.from] && !!song.mixer[p.to]
        && (!!routeOf(song, p.from, p.to) || routeRefusal(song, p.from, p.to) === '');
      root.hidden = !ok;
      if (!p || !ok || !anchor) return;
      const route = routeOf(song, p.from, p.to);
      const routes = mixerRoutes(song, p.from);
      const sole = !!route && routes.length === 1;
      W.setText(title, placeWords(song, p.from, false) + ' into ' + (p.to === 0 ? 'Master' : placeWords(song, p.to, false)));
      for (const b of [add, only, remove]) { b.dataset.from = String(p.from); b.dataset.to = String(p.to); }
      add.hidden = !!route;
      remove.hidden = !route;
      only.disabled = sole;
      const here = placeWords(song, p.to, true);
      add.dataset.hint = 'Mixer track ' + p.from + ' goes into ' + here + ' as well as where it goes now (all of it: 100 %).';
      only.dataset.hint = sole ? 'It already goes into ' + here + ' and nowhere else.'
        : 'Mixer track ' + p.from + ' then goes into ' + here + ' and nowhere else (its other routes are taken away; undo brings them back).';
      remove.dataset.hint = sole ? 'Its last route: mixer track ' + p.from + ' then goes nowhere, so nothing of it is heard (undo brings it back).'
        : 'Mixer track ' + p.from + ' no longer goes into ' + here + '.';
      // At the arrow or knob; above it when there is no room below (it sits at the bottom of the mixer).
      const box = sheet.getBoundingClientRect();
      const gap = 2;
      const below = anchor.bottom + gap + box.height <= window.innerHeight - 4;
      sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, anchor.left)) + 'px';
      sheet.style.top = (below ? anchor.bottom + gap : Math.max(4, anchor.top - gap - box.height)) + 'px';
    },
  };
}

/** Each pane's lines need a clip of their own (an id in the page). */
let linesMade = 0;

/**
 * The lines from the picked strip to the knobs of the strips it goes into, in the picked track's
 * colour. They run in the room under the strips (theme value mx-route-lane-h): down from the dot
 * at the foot of the picked strip, along, and up into each knob, the nearest ones shallowest, so
 * many routes fan out without crossing. A line is as strong as its route's amount (never fainter
 * than mx-route-line-min-alpha). Lines into strips that have scrolled under the pinned master are
 * cut at the master's edge. They are drawn over the strips' box and never take a click.
 * @returns {{el: SVGElement, draw: (song: Song, ui: UiState, strips: HTMLElement, made: Strip[]) => void}}
 */
function createRouteLines() {
  const clipId = 'mx-lines-clip-' + (++linesMade);
  const root = W.svg('svg', { class: 'mx-lines', 'aria-hidden': 'true' });
  const defs = W.svg('defs');
  const clip = W.svg('clipPath', { id: clipId });
  const clipRect = W.svg('rect', { x: 0, y: 0, width: 0, height: 0 });
  clip.append(clipRect);
  defs.append(clip);
  // Lines into numbered strips (cut where the strips pass under the master), and the line into the master.
  const under = W.svg('g', { 'clip-path': 'url(#' + clipId + ')' });
  const free = W.svg('g');
  root.append(defs, under, free);
  let key = '';

  /**
   * One line: a dark edge under it and the line itself, as strong as the route's amount.
   * @param {string} d
   * @param {string} color
   * @param {number} alpha
   * @param {number} to
   * @returns {SVGElement}
   */
  const line = (d, color, alpha, to) => {
    const g = W.svg('g', { class: 'mx-line', 'data-to': String(to) });
    g.style.opacity = alpha.toFixed(3);
    const edge = W.svg('path', { class: 'mx-line-edge', d });
    const stroke = W.svg('path', { class: 'mx-line-stroke', d });
    stroke.style.stroke = color;
    g.append(edge, stroke);
    return g;
  };

  return {
    el: root,
    draw(song, ui, strips, made) {
      const sel = ui.mixerSel;
      const routes = sel > 0 ? mixerRoutes(song, sel) : [];
      const src = made[sel];
      const w = strips.clientWidth;
      const h = strips.clientHeight;
      if (!routes.length || !src || !made[0] || w <= 0 || h <= 0) {
        if (key !== '') { key = ''; under.replaceChildren(); free.replaceChildren(); }
        root.style.display = 'none';
        return;
      }
      root.style.display = '';
      // Over the strips' own box (the mixer is the box it is placed in), not over their scroll bar.
      const base = strips.getBoundingClientRect();
      const lineW = W.tokenNumber('--mx-route-line-w', 2);
      const minAlpha = W.tokenNumber('--mx-route-line-min-alpha', 0.4);
      const masterEl = made[0].el;
      const mr = masterEl.getBoundingClientRect();
      // The master and the gap it keeps covered at its right: strips scrolled there are out of sight.
      const cover = mr.right - base.left + (parseFloat(getComputedStyle(masterEl).marginRight) || 0);
      // From the bottom of the dot on the picked strip; into the bottom of each knob (the knobs
      // fill their row, so that is the row's bottom).
      const s = src.socket.getBoundingClientRect();
      const x0 = s.left + s.width / 2 - base.left;
      const ys = s.bottom - base.top;
      const yf = src.into.getBoundingClientRect().bottom - base.top;
      const yb = src.el.getBoundingClientRect().bottom - base.top;
      const lane = Math.max(2, h - yb);
      const yMin = yb + Math.min(lane * 0.35, lane - lineW);
      const yMax = h - lineW / 2 - 1;
      const srcHidden = sel > 0 && x0 < cover;
      /** @type {{to: number, x: number, amount: number}[]} */
      const ends = [];
      for (const r of routes) {
        const t = made[r.to];
        if (!t) continue;
        const b = t.into.getBoundingClientRect();
        ends.push({ to: r.to, x: b.left + b.width / 2 - base.left, amount: r.amount });
      }
      // The nearest line on each side is the shallowest: lines fan out and never cross.
      /** @type {Map<number, number>} */
      const depth = new Map();
      for (const side of [-1, 1]) {
        const list = ends.filter((e) => Math.sign(e.x - x0) === side || (side === 1 && e.x === x0)).sort((a, b) => Math.abs(a.x - x0) - Math.abs(b.x - x0));
        list.forEach((e, i) => depth.set(e.to, list.length === 1 ? 0.8 : i / (list.length - 1)));
      }
      const color = mixerColor(song, sel);
      const k = [Math.round(w), Math.round(h), strips.offsetLeft, strips.offsetTop, Math.round(cover * 2), Math.round(x0 * 2), Math.round(ys * 2), Math.round(yf * 2), Math.round(yb * 2), color, lineW, minAlpha,
        ...ends.map((e) => e.to + ':' + Math.round(e.x * 2) + ':' + e.amount)].join('|');
      if (k === key) return;
      key = k;
      root.setAttribute('width', String(w));
      root.setAttribute('height', String(h));
      root.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      root.style.left = strips.offsetLeft + 'px';
      root.style.top = strips.offsetTop + 'px';
      clipRect.setAttribute('x', cover.toFixed(1));
      clipRect.setAttribute('width', Math.max(0, w - cover).toFixed(1));
      clipRect.setAttribute('height', String(h));
      /** @type {SVGElement[]} */
      const cut = [];
      /** @type {SVGElement[]} */
      const whole = [];
      for (const e of ends) {
        // The lowest point of the curve is an eighth of each end's height plus three quarters of
        // the controls': the controls are placed so it lands at the depth chosen for this line.
        const low = yMin + (yMax - yMin) * (depth.get(e.to) || 0);
        const c = (8 * low - ys - yf) / 6;
        const d = 'M' + x0.toFixed(1) + ' ' + ys.toFixed(1) + 'C' + x0.toFixed(1) + ' ' + c.toFixed(1) + ' ' + e.x.toFixed(1) + ' ' + c.toFixed(1) + ' ' + e.x.toFixed(1) + ' ' + yf.toFixed(1);
        const alpha = minAlpha + (1 - minAlpha) * Math.max(0, Math.min(1, e.amount));
        if (e.to === 0) { if (!srcHidden) whole.push(line(d, color, alpha, e.to)); } else cut.push(line(d, color, alpha, e.to));
      }
      under.replaceChildren(...cut);
      free.replaceChildren(...whole);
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
  // Scrolled sideways: the input layer says so, and the lines are drawn again.
  strips.dataset.scroll = ACTION_STRIPS_SCROLL;
  const side = createSlotColumn({ defs: ctx.defs });
  const menu = createStripMenu();
  const routePop = createRoutePop();
  const lines = createRouteLines();
  root.append(big.el, strips, lines.el, side.el, menu.el, routePop.el, side.pops);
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
      // The picked track's routes: its lines, and a route's menu at the arrow or knob that asked.
      lines.draw(song, ui, strips, made);
      const rp = ui.routePop ? made[ui.routePop.to] : undefined;
      routePop.update(song, ui, rp ? rp.into.getBoundingClientRect() : null);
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
