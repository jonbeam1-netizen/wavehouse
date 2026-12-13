// The two small menus of the synth window (and of the drum panel inside it).
//
// The control menu, on a right click on any knob, fader, choice or switch:
//   Modulate with ▸     a list of the sources; picking one adds a route (knobs that take modulation)
//   the routes on this control, each with its depth: switch it off or on, one way or both ways
//                       (item 134), or remove it
//   Start value         back to the default (also: Ctrl + click)
//   Type a value…       a text field: "440", "1.2k", "12 ms", "50%", "-6 db", "+7 st", "L30",
//                       a choice by name. Enter keeps it, Escape leaves it. One undo step.
//   Copy value, Paste value
//   Automate            (item 58) a new automation clip for this control, with a block on the
//                       playlist; only on a control that can be automated (view/autoView.js)
// A double-click opens it straight on "Type a value" when that is the player's preference.
//
// The block menu, on the ⋯ of an oscillator or filter (or a right click on its bar):
//   Copy, Paste, Swap with ▸, Start again, and whether those take the modulation routes along.
//
// Both only draw what uiState.synthUi says (ctlMenu, blockMenu); appSynth.js does the work.

import * as W from '../widgets/index.js';
import { groupTitle } from './layout.js';
import { paramInfo, sourceName } from './paramInfo.js';
import { targetOfControl } from '../autoView.js';
import { ACTION_CANCEL, ACTION_CONTROL_DO, ACTION_CONTROL_TYPED, ACTION_BLOCK_DO, ACTION_MOD_WAY } from '../../input/actions.js';
import { bipolarSources, effectiveWay } from './modMath.js';

/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../uiState.js').UiState} UiState */

/**
 * @param {string} cls
 * @param {string} text
 * @param {string} action
 * @param {Object<string, string>} [data]
 * @param {string} [title]
 * @returns {HTMLButtonElement}
 */
function button(cls, text, action, data, title) {
  const btn = /** @type {HTMLButtonElement} */ (W.el('button', cls, text));
  btn.type = 'button';
  btn.dataset.action = action;
  if (data) for (const [k, v] of Object.entries(data)) btn.dataset[k] = v;
  if (title) btn.dataset.hint = title;
  return btn;
}

/**
 * A depth as text, e.g. "+35%".
 * @param {number} amount
 * @returns {string}
 */
function depthText(amount) {
  const p = Math.round(amount * 100);
  return (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p) + '%';
}

/**
 * Puts a sheet at a screen point, pulled back inside the window.
 * @param {HTMLElement} sheet
 * @param {number} x
 * @param {number} y
 * @returns {void}
 */
function place(sheet, x, y) {
  const box = sheet.getBoundingClientRect();
  sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, x)) + 'px';
  sheet.style.top = Math.max(4, Math.min(window.innerHeight - box.height - 4, y)) + 'px';
}

/**
 * @param {{defs: Defs, desk?: boolean}} ctx   desk: the workspace's own copy, for the controls outside
 *        the instrument windows (it draws only a menu opened there; an instrument window's copy only
 *        the others)
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState, host: HTMLElement) => void}}
 */
export function createControlMenus(ctx) {
  const defs = ctx.defs;
  const desk = ctx.desk === true;
  const sources = defs.synth.sources;
  const root = W.el('div', 'synth-menus');

  // ------------------------------------------------------------------ the control menu
  const pop = W.el('div', 'seq-menu-pop ctl-menu-pop');
  pop.hidden = true;
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet ctl-menu');
  pop.append(backdrop, sheet);
  const title = W.el('p', 'menu-title ctl-title');
  const titleName = W.el('span', 'ctl-title-name');
  const titleValue = W.el('span', 'ctl-title-value');
  title.append(titleName, titleValue);

  // main page
  const main = W.el('div', 'ctl-page');
  const modWith = button('menu-item ctl-more', 'Modulate with', ACTION_CONTROL_DO, { do: 'sources' }, 'Pick a source: it gets a route to this control');
  modWith.append(W.el('span', 'ctl-arrow', '▸'));
  const routesBox = W.el('div', 'ctl-routes');
  const routesRule = W.el('div', 'menu-rule');
  const reset = button('menu-item ctl-line', '', ACTION_CONTROL_DO, { do: 'reset' }, 'Back to the value it starts with (also: Ctrl + click)');
  const resetText = W.el('span', '', 'Start value');
  const resetValue = W.el('span', 'ctl-side');
  reset.append(resetText, resetValue);
  const type = button('menu-item', 'Type a value…', ACTION_CONTROL_DO, { do: 'type' });
  const copy = button('menu-item', 'Copy value', ACTION_CONTROL_DO, { do: 'copy' });
  const paste = button('menu-item ctl-line', '', ACTION_CONTROL_DO, { do: 'paste' });
  const pasteText = W.el('span', '', 'Paste value');
  const pasteValue = W.el('span', 'ctl-side');
  paste.append(pasteText, pasteValue);
  const autoRule = W.el('div', 'menu-rule');
  const automate = button('menu-item', 'Automate', ACTION_CONTROL_DO, { do: 'automate' },
    'A new automation clip for this control: a line you draw that moves it while the song plays. Its block goes on the playlist at the play start.');
  main.append(modWith, routesBox, routesRule, reset, type, W.el('div', 'menu-rule'), copy, paste, autoRule, automate);

  // the source list
  const srcPage = W.el('div', 'ctl-page');
  const back = button('pill-btn', '◂ Back', ACTION_CONTROL_DO, { do: 'back' });
  const srcGrid = W.el('div', 'ctl-sources');
  /** @type {Map<string, HTMLButtonElement>} */
  const srcButtons = new Map();
  /** The kinds of source, each with a caption, in the order of the band. */
  const kinds = [
    { cap: 'Envelopes', re: /^env\d+$/ }, { cap: 'LFOs', re: /^lfo\d+$/ }, { cap: 'Random', re: /^rnd\d+$/ },
    { cap: 'Macros', re: /^macro\d+$/ }, { cap: 'Note', re: /./ },
  ];
  const placed = new Set();
  for (const k of kinds) {
    const mine = sources.filter((s) => !placed.has(s.id) && k.re.test(s.id));
    if (!mine.length) continue;
    const col = W.el('div', 'ctl-source-group');
    col.append(W.el('span', 'sub-cap', k.cap));
    for (const s of mine) {
      placed.add(s.id);
      const btn = button('menu-item', s.name, ACTION_CONTROL_DO, { do: 'mod', source: s.id });
      srcButtons.set(s.id, btn);
      col.append(btn);
    }
    srcGrid.append(col);
  }
  srcPage.append(back, srcGrid);

  // type a value
  const typePage = W.el('div', 'ctl-page');
  const field = /** @type {HTMLInputElement} */ (W.el('input', 'text-field ctl-field'));
  field.type = 'text';
  field.spellcheck = false;
  field.autocomplete = 'off';
  field.dataset.change = ACTION_CONTROL_TYPED;
  field.setAttribute('aria-label', 'Type a value');
  const typeNote = W.el('p', 'menu-note');
  const typeError = W.el('p', 'menu-note is-error');
  typePage.append(field, typeNote, typeError);
  sheet.append(title, main, srcPage, typePage);

  /** The control and page the field was last filled for (so typing is never overwritten by a redraw). */
  let fieldKey = '';
  let routesKey = '';

  /**
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function drawControl(song, ui) {
    const su = ui.synthUi;
    const m0 = su ? su.ctlMenu : null;
    const m = m0 && (m0.desk === true) === desk ? m0 : null;
    const info = m ? paramInfo(song, defs, m.scope, m.param) : null;
    const def = info ? info.def : m ? m.def : null;
    if (!m || !def) { pop.hidden = true; fieldKey = ''; return; }
    pop.hidden = false;
    const value = info ? info.value : Number(m.value) || 0;
    // A fader's level reads in dB, as on the strip (item 58: the mixer and the sequencer open this menu too).
    const gain = def.id === 'volume' && (m.scope.startsWith('mix:') || m.scope.startsWith('track:'));
    const text = W.formatValue(value, def, gain ? { gainDb: true } : undefined);
    W.setText(titleName, info ? info.name : def.name || 'Value');
    W.setText(titleValue, text);
    main.hidden = m.page !== 'main';
    srcPage.hidden = m.page !== 'sources';
    typePage.hidden = m.page !== 'type';
    const track = info && info.kind === 'synth' ? info.track : null;
    const routes = track ? track.mods.filter((r) => r.target === m.param) : [];

    if (m.page === 'main') {
      modWith.hidden = !(info && info.canMod);
      const bi = track ? bipolarSources(defs.synth.sources, track) : [];
      const wayOf = (/** @type {any} */ r) => effectiveWay(r, !!bi[defs.synth.sources.findIndex((x) => x.id === r.source)]);
      const key = m.scope + '|' + m.param + '#' + routes.map((r) => r.id + r.source + r.amount + (r.on === false ? '-' : '+') + wayOf(r)).join('|');
      if (key !== routesKey) {
        routesKey = key;
        routesBox.replaceChildren(...routes.map((r) => {
          // Batch 5a (item 28 I): the route's own switch; a route that is off keeps its depth.
          const isOn = r.on !== false;
          const line = W.el('div', 'ctl-route' + (isOn ? '' : ' is-route-off'));
          const on = button('toggle toggle-power' + (isOn ? ' is-on' : ''), '', ACTION_CONTROL_DO, { do: 'modOff', id: r.id },
            isOn ? 'route.on' : 'route.off');
          const icon = W.svg('svg', { class: 'toggle-icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' });
          icon.append(W.svg('path', { d: 'M5.2 4.4a5 5 0 1 0 5.6 0' }), W.svg('line', { x1: 8, y1: 2.6, x2: 8, y2: 7.6 }));
          on.append(icon);
          const remove = button('icon-btn', '×', ACTION_CONTROL_DO, { do: 'modRemove', id: r.id }, 'Remove this route');
          // Item 134 (B3): one way or both ways, one click (also Shift + Alt + click on the ring).
          const two = wayOf(r) === 'two';
          const way = button('pill-btn ctl-route-way', two ? '↕' : '↑', ACTION_MOD_WAY, { id: r.id, scope: 'mod:' + (track ? track.id : '') },
            two ? 'route.wayTwo' : 'route.wayOne');
          way.setAttribute('aria-label', two ? 'Both ways' : 'One way');
          line.append(on, W.el('span', 'ctl-route-name', sourceName(defs, r.source)), W.el('span', 'ctl-route-depth', depthText(r.amount)), way, remove);
          return line;
        }));
      }
      routesBox.hidden = routes.length === 0;
      routesRule.hidden = modWith.hidden && routes.length === 0;
      W.setText(resetValue, def.default !== undefined ? W.formatValue(def.default, def, gain ? { gainDb: true } : undefined) : '');
      const clip = su.valueClip;
      const fits = !!clip && clip.kind === (def.kind || 'number');
      paste.disabled = !fits;
      W.setText(pasteValue, clip && fits ? W.formatValue(Math.min(def.max, Math.max(def.min, clip.value)), def) : '');
      paste.dataset.hint = !clip ? 'Nothing copied yet' : fits ? 'Put the copied value on this control' : 'The copied value is of another kind';
      const canAuto = !!targetOfControl(song, defs, m.scope, m.param);
      automate.hidden = !canAuto;
      autoRule.hidden = !canAuto;
    }
    if (m.page === 'sources') {
      const has = new Set(routes.map((r) => r.source));
      for (const [id, btn] of srcButtons) W.setClass(btn, 'is-current', has.has(id));
    }
    if (m.page === 'type') {
      const key = m.scope + '|' + m.param;
      if (key !== fieldKey) {
        fieldKey = key;
        field.value = text;
        field.defaultValue = text;
        field.dataset.was = text;
      }
      const lo = W.formatValue(def.min, def);
      const hi = W.formatValue(def.max, def);
      W.setText(typeNote, def.kind === 'choice' ? 'A name from its list, or its number. Enter keeps it, Esc leaves it.'
        : def.kind === 'toggle' ? 'On or off. Enter keeps it, Esc leaves it.'
          : 'From ' + lo + ' to ' + hi + '. Enter keeps it, Esc leaves it.');
      W.setText(typeError, m.error ? 'That could not be read as a value for this control.' : '');
    } else fieldKey = '';
    place(sheet, m.x + 2, m.y + 2);
    if (m.page === 'type' && document.activeElement !== field) {
      field.focus({ preventScroll: true });
      field.select();
    }
  }

  // ------------------------------------------------------------------ the block menu
  const bPop = W.el('div', 'seq-menu-pop blk-menu-pop');
  bPop.hidden = true;
  const bBackdrop = W.el('div', 'choice-backdrop');
  bBackdrop.dataset.action = ACTION_CANCEL;
  const bSheet = W.el('div', 'menu-sheet blk-menu-sheet');
  bPop.append(bBackdrop, bSheet);
  const bTitle = W.el('p', 'menu-title');
  const bMain = W.el('div', 'ctl-page');
  const bCopy = button('menu-item', 'Copy', ACTION_BLOCK_DO, { do: 'copy' });
  const bPaste = button('menu-item ctl-line', '', ACTION_BLOCK_DO, { do: 'paste' });
  const bPasteText = W.el('span', '', 'Paste');
  const bPasteFrom = W.el('span', 'ctl-side');
  bPaste.append(bPasteText, bPasteFrom);
  const bSwap = button('menu-item ctl-more', 'Swap with', ACTION_BLOCK_DO, { do: 'swapPage' });
  bSwap.append(W.el('span', 'ctl-arrow', '▸'));
  const bInit = button('menu-item', 'Start again', ACTION_BLOCK_DO, { do: 'init' }, 'Every control of this block back to its start value (its on / off switch stays)');
  const bRoutes = button('menu-item ctl-line', '', ACTION_BLOCK_DO, { do: 'routes' }, 'Whether Paste, Swap and Start again also move, swap and remove the modulation routes aimed at the block');
  const bRoutesText = W.el('span', '', 'Routes');
  const bRoutesValue = W.el('span', 'ctl-side');
  bRoutes.append(bRoutesText, bRoutesValue);
  bMain.append(bCopy, bPaste, bSwap, bInit, W.el('div', 'menu-rule'), bRoutes, W.el('p', 'menu-note', 'Each of these is one undo step.'));
  const bSwapPage = W.el('div', 'ctl-page');
  const bBack = button('pill-btn', '◂ Back', ACTION_BLOCK_DO, { do: 'back' });
  const bPeers = W.el('div', 'ctl-page');
  bSwapPage.append(bBack, bPeers);
  bSheet.append(bTitle, bMain, bSwapPage);
  let peersKey = '';

  /**
   * @param {UiState} ui
   * @param {HTMLElement} host
   * @returns {void}
   */
  function drawBlock(ui, host) {
    const su = ui.synthUi;
    const m = su ? su.blockMenu : null;
    bPop.hidden = !m;
    if (!m) return;
    const kind = m.block.replace(/[0-9]+$/, '');
    W.setText(bTitle, groupTitle(m.block));
    bMain.hidden = m.page !== 'main';
    bSwapPage.hidden = m.page !== 'swap';
    const clip = su.blockClip;
    const fits = !!clip && clip.kind === kind;
    bPaste.disabled = !fits;
    W.setText(bPasteFrom, clip ? (fits ? 'from ' + groupTitle(clip.name) : groupTitle(clip.name) + ' is another kind') : 'nothing copied');
    W.setText(bRoutesValue, su.blockRoutes ? 'taken along' : 'left as they are');
    if (m.page === 'swap' && peersKey !== m.block) {
      peersKey = m.block;
      const groups = new Set();
      for (const d of defs.synth.params) if (d.group && d.group !== m.block && d.group.replace(/[0-9]+$/, '') === kind && /[0-9]$/.test(d.group)) groups.add(d.group);
      bPeers.replaceChildren(...[...groups].map((g) => button('menu-item', groupTitle(g), ACTION_BLOCK_DO, { do: 'swap', with: g })));
    }
    const anchor = host.querySelector('.blk-menu[data-block="' + m.block + '"]');
    if (anchor) {
      const a = anchor.getBoundingClientRect();
      place(bSheet, a.left, a.bottom + 2);
    }
  }

  root.append(pop, bPop);

  return {
    el: root,
    update(song, ui, host) {
      drawControl(song, ui);
      // The block menu belongs to an instrument window only.
      if (desk) bPop.hidden = true;
      else drawBlock(ui, host);
    },
  };
}
