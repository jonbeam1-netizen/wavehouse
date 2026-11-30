// The instrument window: it opens for the selected track like a plugin window, large, either over
// the docked panes or docked under them as one more pane (a switch in its bar), and is easy to
// close and reopen (its bar, the top bar, or the track's row). The bar names the track and holds
// the preset bar and the modulation source chips; below it scrolls the panel for the track's kind
// (the full synth panel, or the drum panel), then the track's effects rack.

import * as W from './widgets/index.js';
import { createSynthPanel } from './synth/synthPanel.js';
import { createPresetBrowser } from './presetBrowser.js';
import { emptyState } from './placeholders.js';
import { createFxRack } from './fxRack.js';
import { createDrumPanel } from './drumPanel.js';
import { playingPattern } from './patterns.js';
import { ACTION_PANE_TOGGLE, ACTION_INSTRUMENT_DOCK } from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * @param {{defs: Defs, lfoSyncBeats: number[]}} ctx
 */
export function createInstrumentPanel(ctx) {
  const root = W.el('section', 'inst-window');
  root.dataset.pane = 'instrument';
  root.setAttribute('aria-label', 'Instrument');
  // Used when docked under the panes: shares the height with the pane above.
  const splitter = W.el('div', 'pane-splitter');
  splitter.dataset.splitter = 'v';

  const head = W.el('header', 'inst-head');
  const swatch = W.el('span', 'inst-swatch');
  const name = W.el('h2', 'inst-name');
  const kind = W.el('span', 'inst-kind');
  const presets = createPresetBrowser({ presets: ctx.defs.presets.synth });
  const dock = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn inst-dock'));
  dock.type = 'button';
  dock.dataset.action = ACTION_INSTRUMENT_DOCK;
  const close = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn inst-close', '×'));
  close.type = 'button';
  close.dataset.action = ACTION_PANE_TOGGLE;
  close.dataset.id = 'instrument';
  close.title = 'Close the instrument (open it again from the top bar or the track)';
  close.setAttribute('aria-label', 'Close the instrument');
  const winTools = W.el('div', 'inst-win-tools');
  winTools.append(dock, close);
  head.append(swatch, name, kind, presets.el, winTools);

  const synth = createSynthPanel(ctx);
  // The modulation sources ride in the window's bar: always in reach while the panel scrolls.
  const chipRow = W.el('div', 'inst-chips');
  chipRow.append(W.el('span', 'bar-caption', 'Mod'), synth.chips);
  head.append(chipRow);
  const drums = createDrumPanel({ defs: ctx.defs });
  // The track's effects: the same rack as in the Mixer.
  const rack = createFxRack({ defs: ctx.defs });
  const fx = W.createPanel({ title: '', className: 'sec sec-fx' });
  fx.head.hidden = true;
  fx.body.append(rack.el);
  const none = emptyState('No track selected', 'Add a synth or a drum track on the left, or pick one.');
  const scroll = W.el('div', 'inst-scroll');
  const inner = W.el('div', 'instrument');
  inner.append(synth.el, drums.el, fx.el, none);
  scroll.append(inner);
  root.append(splitter, head, scroll);

  /** @type {string} the kind shown now, so a switch can hide the other panels */
  let shown = '-';

  /**
   * @param {Song} song
   * @param {UiState} ui
   * @returns {Track|null}
   */
  function selected(song, ui) {
    return song.tracks[ui.selectedTrack] || null;
  }

  /**
   * The header only (name, colour, preset bar, the dock switch).
   * @param {Track|null} t
   * @param {UiState} ui
   * @returns {void}
   */
  function header(t, ui) {
    const docked = ui.instMode === 'docked';
    W.setText(dock, docked ? 'Float over' : 'Dock under');
    dock.title = docked ? 'Show the instrument over the panes, large' : 'Dock the instrument under the panes, as one more pane';
    W.setClass(root, 'is-docked', docked);
    W.setText(name, t ? t.name : 'Instrument');
    W.setText(kind, t ? (t.kind === 'synth' ? 'Synth' : 'Drums') : '');
    root.style.setProperty('--track-color', t ? 'var(--track-' + t.color + ')' : 'var(--line-3)');
    presets.el.hidden = !t || t.kind !== 'synth';
    chipRow.hidden = !t || t.kind !== 'synth';
    if (t && t.kind === 'synth') presets.update(ui, t.id);
  }

  return {
    el: root,
    surfaces: synth.surfaces,
    /**
     * Everything (a new track selected, a patch loaded, an undo of many things).
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    update(song, ui) {
      const t = selected(song, ui);
      const k = t ? t.kind : '';
      if (k !== shown) {
        shown = k;
        synth.el.hidden = k !== 'synth';
        drums.el.hidden = k !== 'drums';
        fx.el.hidden = !t;
        none.hidden = !!t;
      }
      header(t, ui);
      if (t) rack.update(song, ui, t.id);
      if (t && t.kind === 'synth') synth.show(t, ui, song.bpm);
      if (t && t.kind === 'drums') drums.update(t, ui);
    },
    /** @param {Song} song @param {UiState} ui */
    header(song, ui) { header(selected(song, ui), ui); },
    /** @param {Song} song @param {UiState} ui */
    fx(song, ui) { const t = selected(song, ui); if (t) rack.update(song, ui, t.id); },
    /** @param {Song} song @param {UiState} ui @param {string} id */
    param(song, ui, id) {
      const t = selected(song, ui);
      if (t && t.kind === 'synth') synth.param(t, ui, id);
      if (t && t.kind === 'drums') drums.update(t, ui);
    },
    /** @param {Song} song @param {UiState} ui */
    mods(song, ui) { const t = selected(song, ui); if (t && t.kind === 'synth') synth.mods(t, ui); },
    /** @param {Song} song @param {UiState} ui */
    lfos(song, ui) { const t = selected(song, ui); if (t && t.kind === 'synth') synth.lfos(t, ui); },
    /** @param {Song} song @param {UiState} ui */
    tables(song, ui) { const t = selected(song, ui); if (t && t.kind === 'synth') synth.tables(t, ui); },
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @param {number[]} sources
     * @param {number} now
     * @param {import('../engine/messages.js').Meter|null} meter
     * @returns {void}
     */
    live(song, ui, sources, now, meter) {
      const t = selected(song, ui);
      if (t && t.kind === 'synth') synth.live(t, ui, sources, now, song.bpm, meter ? /** @type {any} */ (meter).scope : null);
      if (t && t.kind === 'drums') drums.live(t, ui, now, playingPattern(song, meter, t.id));
      // The rack's own meters (a compressor's gain reduction).
      if (t && meter) rack.meter(meter, now);
    },
  };
}
