// The slots of the picked mixer strip, beside the strips in the Mixer window (view/mixerPane.js).
//
//   head      the strip's number and name
//   who       the instruments that play into it, as small chips in their colours with their names
//             (up to four; more show three and "+N more"), in room of a fixed height, so picking
//             another strip never moves the slots under it. An instrument whose loaded sound is
//             not on this PC carries the "no sound here" mark on its chip (stage 4;
//             view/ownSounds.js). Then the words "sound runs top to bottom".
//   slots     10 numbered places, top to bottom, the empty ones on show. The sound of everything
//             that plays into the mixer track runs through them in that order (a thin arrow line
//             at their left says so), then through the fader (the foot line says so, and where
//             the sound goes then: the master, other mixer tracks, or nowhere; step 53b).
//               empty  "+ Empty slot": a click opens the list of effect types to put there
//               full   its name (a click shows its controls below; drag it by the name onto another
//                      slot to move it there or swap, or onto another strip to move it to that
//                      mixer track, Ctrl held: a copy), a small "how much" knob (the slot's mix), an
//                      on light, and a menu button (also a right click): replace, remove, move up,
//                      move down. A compressor, limiter or soft clipper shows how far it turns down as a
//                      thin bar.
//   controls  the picked slot's effect: on light, its name, "how much", the menu, close; then the
//             same controls as an instrument's effect (view/fxRack.js createFxBody). A pump or a
//             compressor can follow another mixer track: its choice lists them by number and name.
//
// Scopes the input layer reports back: 'slot:<fxId>' (params 'on', 'slotMix', 'link', and the
// effect's own). The pops (the list of types, a slot's menu) are fixed to the screen, under the
// slot that asked. It only draws; appMixer.js does the work. Every colour and size is a theme value
// (the --slot-* ones in data/themes/default.json).

import * as W from './widgets/index.js';
import { DEFAULTS } from '../song/song.js';
import { reductionDb } from '../input/fxMath.js';
import { createFxBody, LISTENERS, GR_WORDS } from './fxRack.js';
import { mixerWords, mixerColor, slotFollowable, playersOf, routeWords } from './mixRoute.js';
import { trackMark, createMark } from './ownSounds.js';
import {
  ACTION_SLOT_PICK, ACTION_SLOT_PUT, ACTION_SLOT_MENU, ACTION_SLOT_TOOL, ACTION_SLOT_CLOSE, ACTION_CANCEL,
} from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** The slot's own "how much" (its mix), as a ParamDef for the knobs. */
const SLOT_MIX = { id: 'slotMix', name: 'How much', kind: /** @type {'number'} */ ('number'), min: 0, max: 1, default: DEFAULTS.slotMix, curve: 'lin', unit: '%' };

/** How many instrument chips fit in the room above the slots (two rows of two); more show one fewer and "+N more". */
const CHIPS = 4;

/** The slot meter: dB at its full width, and how fast it falls back (dB a second). */
const GR_RANGE_DB = 20;
const GR_FALL_DB = 30;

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
 * A pop fixed to the screen under (or above) an anchor.
 * @param {HTMLElement} sheet
 * @param {DOMRect} anchor
 * @param {'left'|'right'} [align]
 * @returns {void}
 */
function placeUnder(sheet, anchor, align) {
  const box = sheet.getBoundingClientRect();
  const gap = 2;
  const below = anchor.bottom + gap + box.height <= window.innerHeight - 4;
  const left = align === 'right' ? anchor.right - box.width : anchor.left;
  sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, left)) + 'px';
  sheet.style.top = (below ? anchor.bottom + gap : Math.max(4, anchor.top - gap - box.height)) + 'px';
}

/**
 * One slot's row.
 * @typedef {Object} SlotRow
 * @property {HTMLElement} el
 * @property {string} fxId               '' for an empty slot
 * @property {(song: Song, ui: UiState) => void} update
 * @property {((gain: number, now: number) => void)|null} meter
 */

/**
 * @param {{defs: Defs}} ctx
 * @returns {{el: HTMLElement, pops: HTMLElement, update: (song: Song, ui: UiState) => void, meter: (m: any, now: number) => void}}
 */
export function createSlotColumn(ctx) {
  const defs = ctx.defs;
  const types = defs.effects.types;
  const slotCount = defs.limits.mixerSlots;
  const root = W.el('div', 'slot-side');

  // ---- the slot column
  const col = W.el('section', 'slot-col');
  const head = W.el('div', 'slot-head');
  const num = W.el('span', 'slot-head-num');
  const name = W.el('span', 'slot-head-name');
  head.append(num, name);
  const who = W.el('div', 'slot-who');
  const whoChips = W.el('div', 'slot-who-chips');
  who.append(W.el('p', 'slot-who-caption', 'Playing into it'), whoChips);
  const flow = W.el('p', 'slot-flow');
  flow.append(W.el('span', 'slot-flow-arrow', '↓'), W.el('span', '', 'The sound runs through the slots from top to bottom'));
  const list = W.el('div', 'slot-list');
  list.setAttribute('role', 'list');
  const foot = W.el('p', 'slot-foot');
  // The master's foot (item 62): in the same room as the words, its safety limiter's switch and
  // ceiling knob (scope 'mix:0', params 'limiter' and 'ceiling'; app.js turns them into mixSet).
  const limitRow = W.el('div', 'slot-limit');
  const ml = defs.effects.masterLimiter;
  limitRow.append(W.el('span', 'slot-flow-arrow', '↓'));
  limitRow.dataset.hint = '↓ then the master fader and pan, the safety limiter, out. ' + (ml.on.hint || '');
  const limitOn = W.createToggle({ def: ml.on, scope: 'mix:0', look: 'pill', label: 'Safety limiter' });
  const limitCeil = W.createKnob({ def: ml.ceiling, scope: 'mix:0', size: 'sm', label: 'Ceiling' });
  limitCeil.el.classList.add('slot-limit-knob');
  limitRow.append(limitOn.el, limitCeil.el);
  // The words and the limiter row share one place of one height and are both always there: the
  // one not in use is only made invisible, so picking the master adds or takes away nothing.
  const footBox = W.el('div', 'slot-foot-box');
  footBox.append(foot, limitRow);
  W.setClass(limitRow, 'is-off', true);
  col.append(head, who, flow, list, footBox);
  let whoKey = '';

  // ---- the picked slot's controls
  const edit = W.el('section', 'slot-edit');
  const editHead = W.el('div', 'slot-edit-head');
  const editPower = W.el('span', 'slot-edit-power');
  const editName = W.el('span', 'slot-edit-name');
  const editMix = W.el('span', 'slot-edit-mix');
  const editMore = button('icon-btn slot-more', '⋯', ACTION_SLOT_MENU, {}, 'Replace, remove, move up or down');
  const editClose = button('icon-btn slot-close', '×', ACTION_SLOT_CLOSE, {}, 'Hide these controls (the effect stays in its slot)');
  editHead.append(editPower, editName, editMix, editMore, editClose);
  const editBody = W.el('div', 'slot-edit-body');
  edit.append(editHead, editBody);
  root.append(col, edit);

  // ---- the pops: the list of types, a slot's menu
  const pops = W.el('div', 'slot-pops');
  const typesPop = W.el('div', 'slot-pop');
  typesPop.hidden = true;
  const typesBack = W.el('div', 'choice-backdrop');
  typesBack.dataset.action = ACTION_CANCEL;
  const typesSheet = W.el('div', 'menu-sheet slot-types');
  const typesTitle = W.el('p', 'menu-title');
  const typesGrid = W.el('div', 'slot-types-grid');
  for (const [id, type] of Object.entries(types)) typesGrid.append(button('menu-item slot-type', type.name, ACTION_SLOT_PUT, { kind: id }));
  typesSheet.append(typesTitle, typesGrid);
  typesPop.append(typesBack, typesSheet);

  const menuPop = W.el('div', 'slot-pop');
  menuPop.hidden = true;
  const menuBack = W.el('div', 'choice-backdrop');
  menuBack.dataset.action = ACTION_CANCEL;
  const menuSheet = W.el('div', 'menu-sheet slot-menu');
  const menuTitle = W.el('p', 'menu-title');
  const replace = button('menu-item', 'Replace…', ACTION_SLOT_TOOL, { tool: 'replace' }, 'Another effect in this slot, in its place');
  const up = button('menu-item', 'Move up', ACTION_SLOT_TOOL, { tool: 'up' }, 'One slot earlier: the sound reaches it sooner (swaps with an effect there)');
  const down = button('menu-item', 'Move down', ACTION_SLOT_TOOL, { tool: 'down' }, 'One slot later (swaps with an effect there)');
  const remove = button('menu-item', 'Remove', ACTION_SLOT_TOOL, { tool: 'remove' }, 'Take this effect out of its slot (undo brings it back)');
  menuSheet.append(menuTitle, replace, up, down, W.el('div', 'menu-rule'), remove);
  menuPop.append(menuBack, menuSheet);
  pops.append(typesPop, menuPop);

  /** @type {SlotRow[]} */
  let rows = [];
  let rowsKey = '';
  /** The mixer number the rows were made for. */
  let shownMixer = -1;

  /** The controls of the picked slot, kept while the same effect (and its link list) shows. */
  let body = /** @type {ReturnType<typeof createFxBody>|null} */ (null);
  let bodyKey = '';
  let editPowerCtl = /** @type {any} */ (null);
  let editMixCtl = /** @type {any} */ (null);

  /**
   * The link choice of a pump or compressor in a slot of mixer track n.
   * @param {Song} song
   * @param {string} type
   * @param {number} n
   * @returns {import('./fxRack.js').LinkChoice|null}
   */
  function linkFor(song, type, n) {
    const listener = /** @type {any} */ (LISTENERS)[type];
    if (!listener) return null;
    const others = slotFollowable(song, n);
    return {
      label: listener.label,
      choices: [listener.ownSlot, ...others.map((o) => mixerWords(song, o))],
      index: (f) => Math.max(0, others.indexOf(Number(f.link)) + 1),
      note: (f) => (f.link ? 'It hears mixer track ' + mixerWords(song, Number(f.link)) + ' after that track’s slots, before its fader, mute and solo. A muted track still triggers it.' : ''),
    };
  }

  /**
   * One slot's row.
   * @param {Song} song
   * @param {number} n
   * @param {number} s
   * @returns {SlotRow}
   */
  function makeRow(song, n, s) {
    const fx = /** @type {any} */ (song.mixer[n].slots[s]);
    const el = W.el('div', 'slot' + (fx ? ' is-full' : ' is-empty'));
    el.setAttribute('role', 'listitem');
    el.dataset.dragGroup = 'slots:' + n;
    el.dataset.dragIndex = String(s);
    const no = W.el('span', 'slot-num', String(s + 1));
    if (!fx) {
      const add = button('slot-name slot-add', '', ACTION_SLOT_PICK, { mixer: String(n), slot: String(s) }, 'Slot ' + (s + 1) + ' is empty: click to put an effect here');
      add.append(W.el('span', 'slot-plus', '+'), W.el('span', 'slot-empty-text', 'Empty slot'));
      el.append(no, add);
      return {
        el, fxId: '', meter: null,
        update(sg, ui) {
          const p = ui.slotPop;
          W.setClass(el, 'is-pop', !!p && p.kind === 'types' && p.mixer === n && p.slot === s);
          dropMarks(el, ui, s, sg, n);
        },
      };
    }
    el.dataset.dragItem = fx.id;
    el.dataset.context = ACTION_SLOT_MENU;
    el.dataset.mixer = String(n);
    el.dataset.slot = String(s);
    const type = types[fx.type];
    const typeName = type ? type.name : fx.type;
    const scope = 'slot:' + fx.id;
    const pick = button('slot-name', '', ACTION_SLOT_PICK, { mixer: String(n), slot: String(s) });
    pick.dataset.dragHandle = '1';
    pick.dataset.hint = typeName + ' in slot ' + (s + 1) + ': click to open its window, drag to another slot to move it (onto another strip: to that mixer track; Ctrl: a copy). Right click for its menu.';
    const label = W.el('span', 'slot-type-name', typeName);
    const gr = Object.prototype.hasOwnProperty.call(GR_WORDS, fx.type) ? W.el('span', 'slot-gr') : null;
    pick.append(label);
    if (gr) { const fill = W.el('span', 'slot-gr-fill'); gr.append(fill); pick.append(gr); }
    const mix = W.createKnob({ def: SLOT_MIX, scope, size: 'sm', label: 'How much' });
    mix.el.classList.add('slot-knob');
    mix.el.dataset.hint = 'How much of ' + typeName + ' is heard (0 = as if it were off). Drag up or down; double-click: all of it.';
    const power = W.createToggle({ def: { id: 'on', name: typeName + ' on', kind: 'toggle', min: 0, max: 1 }, scope, look: 'power' });
    power.el.classList.add('slot-power');
    const more = button('icon-btn slot-more', '⋯', ACTION_SLOT_MENU, { mixer: String(n), slot: String(s) }, 'Replace, remove, move up or down');
    el.append(no, pick, mix.el, power.el, more);
    let shown = 0;
    let last = 0;
    return {
      el,
      fxId: fx.id,
      meter: gr ? (gain, now) => {
        // Up at once, back down at a steady pace (as the rack's meter).
        const db = reductionDb(gain);
        const dt = last ? Math.min(0.2, (now - last) / 1000) : 0;
        last = now;
        shown = db >= shown ? db : Math.max(db, shown - GR_FALL_DB * dt);
        gr.style.setProperty('--level', Math.min(1, shown / GR_RANGE_DB).toFixed(4));
        W.setClass(gr, 'is-working', shown > 0.05);
      } : null,
      update(sg, ui) {
        const f = /** @type {any} */ (sg.mixer[n].slots[s]);
        if (!f) return;
        mix.update({ value: f.mix, active: ui.activeKey === scope + '|slotMix', off: !f.on });
        power.update({ value: f.on ? 1 : 0 });
        W.setClass(el, 'is-off', !f.on);
        W.setClass(el, 'is-picked', ui.mixerSlot === s);
        const p = ui.slotPop;
        W.setClass(el, 'is-pop', !!p && p.mixer === n && p.slot === s);
        const d = ui.itemDrag;
        W.setClass(el, 'is-dragging', !!d && d.id === f.id);
        dropMarks(el, ui, s, sg, n);
      },
    };
  }

  /**
   * Marks where a dragged slot would land: a move into a gap, or a swap with a full slot.
   * @param {HTMLElement} el
   * @param {UiState} ui
   * @param {number} s
   * @param {Song} song
   * @param {number} n
   * @returns {void}
   */
  function dropMarks(el, ui, s, song, n) {
    const d = ui.itemDrag;
    const mine = !!d && d.group === 'slots:' + n && d.over === s && song.mixer[n].slots[s] && /** @type {any} */ (song.mixer[n].slots[s]).id !== d.id;
    const gap = !!d && d.group === 'slots:' + n && d.over === s && !song.mixer[n].slots[s];
    W.setClass(el, 'is-drop-swap', !!mine);
    W.setClass(el, 'is-drop-here', gap);
  }

  return {
    el: root,
    pops,
    update(song, ui) {
      const n = Math.max(0, Math.min(song.mixer.length - 1, ui.mixerSel));
      const mt = song.mixer[n];
      root.style.setProperty('--strip-color', mixerColor(song, n));
      W.setText(num, n === 0 ? 'M' : String(n));
      W.setText(name, n === 0 ? 'Master' : mt.name || 'Mixer track ' + n);
      W.setClass(name, 'is-unnamed', n > 0 && !mt.name);
      // Where the sound goes after the slots: the master, another mixer track, several, or
      // nowhere (song/routes.js). Three lines at most, in room of a fixed height (view/mixer.css).
      const goes = n === 0 ? '' : routeWords(song, n);
      const footText = n === 0 ? '↓ then the master fader and pan, the safety limiter, out'
        : goes ? '↓ then this track’s fader, pan, mute and solo, into ' + goes
          : '↓ then this track’s fader, pan, mute and solo, then nowhere: it has no route, so it is silent';
      W.setText(foot, footText);
      if (foot.dataset.hint !== footText) foot.dataset.hint = footText;
      W.setClass(foot, 'is-nowhere', n > 0 && !goes);
      // The master: its limiter's switch and ceiling in the foot's place (the same height).
      W.setClass(foot, 'is-off', n === 0);
      W.setClass(limitRow, 'is-off', n !== 0);
      if (n === 0) {
        const m0 = /** @type {any} */ (mt);
        const on = m0.limiter !== false;
        limitOn.update({ value: on ? 1 : 0 });
        limitCeil.update({ value: typeof m0.ceiling === 'number' ? m0.ceiling : ml.ceiling.default, active: ui.activeKey === 'mix:0|ceiling', off: !on });
      }

      // Who plays into it: chips in the instruments' colours (made again only when that changed).
      const players = playersOf(song, n);
      const marks = players.map((t) => trackMark(ui, t, defs));
      const wk = n + '#' + players.map((t, i) => t.id + '/' + t.name + '/' + t.color + '/' + (marks[i] ? marks[i].kind : '')).join('|');
      if (wk !== whoKey) {
        whoKey = wk;
        const shown = players.length > CHIPS ? players.slice(0, CHIPS - 1) : players;
        const into = n === 0 ? 'the master' : 'mixer track ' + n;
        whoChips.replaceChildren(...shown.map((t, i) => {
          const chip = W.el('span', 'mx-chip');
          chip.style.setProperty('--track-color', 'var(--track-' + t.color + ')');
          chip.append(W.el('span', 'mx-chip-dot'), W.el('span', 'mx-chip-name', t.name));
          chip.dataset.hint = t.name + ' plays into ' + into;
          const m = marks[i];
          if (m) {
            const mark = createMark('mx-own-mark');
            mark.set(m);
            chip.append(mark.el);
            chip.dataset.hint += '. ' + m.text;
            W.setClass(chip, 'is-own-missing', m.kind === 'missing');
          }
          return chip;
        }));
        if (players.length > shown.length) {
          const rest = W.el('span', 'mx-chip mx-chip-more', '+' + (players.length - shown.length) + ' more');
          rest.dataset.hint = players.slice(shown.length).map((t) => t.name).join(', ');
          whoChips.append(rest);
        }
        if (!players.length) whoChips.append(W.el('span', 'slot-who-none', n === 0 ? 'No instrument plays straight in' : 'No instrument plays in yet'));
        who.dataset.hint = players.length ? 'Playing into ' + into + ': ' + players.map((t) => t.name).join(', ')
          : 'No instrument plays into ' + into + ' yet. Give an instrument this number on its line in the sequencer.';
      }

      // The rows: made again only when what sits in the slots changed.
      const key = n + '#' + mt.slots.map((f) => (f ? f.id + ':' + f.type : '-')).join('|');
      if (key !== rowsKey) {
        rowsKey = key;
        shownMixer = n;
        rows = [];
        for (let s = 0; s < slotCount; s++) rows.push(makeRow(song, n, s));
        list.replaceChildren(...rows.map((r) => r.el));
      }
      for (const r of rows) r.update(song, ui);

      // The picked slot's controls: on a PC they open in the effect's own window (item 116,
      // view/fxWindow.js); only phone mode (one window at a time) still shows them here.
      const picked = ui.phone && ui.mixerSlot >= 0 ? /** @type {any} */ (mt.slots[ui.mixerSlot]) : null;
      edit.hidden = !picked;
      W.setClass(root, 'has-edit', !!picked);
      if (picked) {
        const scope = 'slot:' + picked.id;
        const type = types[picked.type];
        const linkNames = /** @type {any} */ (LISTENERS)[picked.type] ? song.mixer.map((x) => x.name).join('|') : '';
        const k = picked.id + ':' + picked.type + '#' + n + '#' + linkNames;
        if (k !== bodyKey) {
          bodyKey = k;
          body = createFxBody(defs, picked, scope, linkFor(song, picked.type, n));
          // A right click on its controls opens the control menu ("Automate"; item 58).
          body.el.dataset.controlMenu = 'desk';
          editBody.replaceChildren(body.el);
          editPowerCtl = W.createToggle({ def: { id: 'on', name: (type ? type.name : picked.type) + ' on', kind: 'toggle', min: 0, max: 1 }, scope, look: 'power' });
          editPower.replaceChildren(editPowerCtl.el);
          editMixCtl = W.createKnob({ def: SLOT_MIX, scope, size: 'sm', label: 'How much' });
          editMixCtl.el.classList.add('slot-knob');
          editMixCtl.el.dataset.hint = 'How much of this effect is heard (0 = as if it were off). On top of its own Mix knob.';
          editMix.replaceChildren(editMixCtl.el);
        }
        W.setText(editName, 'Slot ' + (ui.mixerSlot + 1) + ' · ' + (type ? type.name : picked.type));
        editMore.dataset.mixer = String(n);
        editMore.dataset.slot = String(ui.mixerSlot);
        editPowerCtl.update({ value: picked.on ? 1 : 0 });
        editMixCtl.update({ value: picked.mix, active: ui.activeKey === scope + '|slotMix', off: !picked.on });
        W.setClass(edit, 'is-off', !picked.on);
        if (body) body.update(picked, ui);
      } else if (bodyKey) {
        bodyKey = '';
        body = null;
        editBody.replaceChildren();
      }

      // The pops, under the slot that asked.
      const p = ui.slotPop;
      const row = p && p.mixer === shownMixer ? rows[p.slot] : null;
      const anchor = row ? row.el.getBoundingClientRect() : null;
      const typesOpen = !!p && p.kind === 'types' && !!anchor;
      typesPop.hidden = !typesOpen;
      if (p && typesOpen && anchor) {
        const there = /** @type {any} */ (mt.slots[p.slot]);
        W.setText(typesTitle, p.mode === 'replace' && there ? 'Slot ' + (p.slot + 1) + ': replace ' + (types[there.type] ? types[there.type].name : there.type) + ' with' : 'Slot ' + (p.slot + 1) + ': put in');
        for (const b of typesGrid.children) W.setClass(b, 'is-current', !!there && p.mode === 'replace' && /** @type {HTMLElement} */ (b).dataset.kind === there.type);
        placeUnder(typesSheet, anchor);
      }
      const menuOpen = !!p && p.kind === 'menu' && !!anchor && !!mt.slots[p.slot];
      menuPop.hidden = !menuOpen;
      if (p && menuOpen && anchor) {
        const there = /** @type {any} */ (mt.slots[p.slot]);
        W.setText(menuTitle, 'Slot ' + (p.slot + 1) + ' · ' + (types[there.type] ? types[there.type].name : there.type));
        for (const b of [replace, up, down, remove]) { b.dataset.mixer = String(p.mixer); b.dataset.slot = String(p.slot); }
        up.disabled = p.slot <= 0;
        down.disabled = p.slot >= slotCount - 1;
        placeUnder(menuSheet, anchor, 'right');
      }
    },
    meter(m, now) {
      const gr = m.gr || {};
      for (const r of rows) if (r.meter) r.meter(typeof gr[r.fxId] === 'number' ? gr[r.fxId] : 1, now);
      if (body && body.meter) {
        const picked = rows.find((r) => r.el.classList.contains('is-picked'));
        if (picked) body.meter(typeof gr[picked.fxId] === 'number' ? gr[picked.fxId] : 1, now);
      }
      // Band Squash's per-band lift and cut (item 71), for the picked slot.
      if (body && body.bands) {
        const picked = rows.find((r) => r.el.classList.contains('is-picked'));
        if (picked) body.bands(m.bands ? m.bands[picked.fxId] : undefined, now);
      }
    },
  };
}
