// The drum panel: the instrument window of a drum track, built from Defs.drums. A grid of pads
// (click one to hear it and pick it; it lights up when it is hit, by the keys, a click or the
// pattern playing), the picked pad's own params as knobs, the kit params, and the kit list (the
// same list as under "Drum kits" in the Browser: click loads, drag makes a new drum track).

import * as W from './widgets/index.js';
import { createSoundList } from './soundList.js';
import { ACTION_PAD_PLAY } from '../input/actions.js';

/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** How long a pad stays lit after a hit (ms). */
const FLASH_MS = 160;

/**
 * @param {{defs: Defs}} ctx
 */
export function createDrumPanel(ctx) {
  const defs = ctx.defs;
  const pads = defs.drums.pads;
  const padIds = new Set(pads.map((p) => p.id));
  const root = W.el('div', 'drum-panel');

  // ---- pads ----
  const padPanel = W.createPanel({ title: 'Pads', className: 'sec sec-pads' });
  const grid = W.el('div', 'pad-grid');
  const padButtons = pads.map((p, i) => {
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'pad'));
    b.type = 'button';
    b.dataset.action = ACTION_PAD_PLAY;
    b.dataset.pad = String(i);
    b.title = p.name + ': click to hear it and to show its sound';
    b.append(W.el('span', 'pad-num', String(i + 1)), W.el('span', 'pad-name', p.name));
    grid.append(b);
    return b;
  });
  padPanel.body.append(grid);

  // ---- the picked pad's sound: one set of knobs per pad, only the picked one shown ----
  const padSound = W.createPanel({ title: 'Pad', className: 'sec sec-padsound' });
  /** @type {{el: HTMLElement, knobs: {def: any, w: any}[]}[]} */
  const padSets = pads.map((p) => {
    const knobs = defs.drums.params.filter((d) => d.group === p.id).map((def) => ({ def, w: W.createKnob({ def, scope: '', size: 'md', label: def.name }) }));
    const g = W.group('knob-grid', knobs.map((k) => k.w.el));
    g.style.setProperty('--cols', String(Math.min(7, knobs.length)));
    padSound.body.append(g);
    return { el: g, knobs };
  });

  // ---- the kit's own params ----
  const kitPanel = W.createPanel({ title: 'Kit', className: 'sec sec-kit' });
  const kitKnobs = defs.drums.params.filter((d) => !padIds.has(d.group)).map((def) => ({ def, w: W.createKnob({ def, scope: '', size: 'md' }) }));
  const kitGrid = W.group('knob-grid', kitKnobs.map((k) => k.w.el));
  kitGrid.style.setProperty('--cols', String(Math.max(1, kitKnobs.length)));
  kitPanel.body.append(kitGrid);

  // ---- kits ----
  const kitsPanel = W.createPanel({ title: 'Kits', className: 'sec sec-kits' });
  const kits = createSoundList({ presets: defs.presets.drums, layout: 'grid', kinds: false });
  kitsPanel.body.append(kits.el);

  const gridWrap = W.el('div', 'synth-grid drum-grid');
  gridWrap.append(padPanel.el, padSound.el, kitPanel.el, kitsPanel.el);
  root.append(gridWrap);

  let scope = '';
  /** Where the playing pattern was at the last meter (ticks), and when each pad was last hit by it. */
  let lastTick = -1;
  /** @type {Object<number, number>} */
  const seen = {};

  /**
   * Points every knob at this track (their data-scope).
   * @param {string} trackId
   * @returns {void}
   */
  function rescope(trackId) {
    if (trackId === scope) return;
    for (const node of root.querySelectorAll('[data-scope]')) {
      const d = /** @type {HTMLElement} */ (node).dataset;
      if (d.scope === scope) d.scope = trackId;
    }
    scope = trackId;
  }

  return {
    el: root,
    /**
     * @param {Track} t
     * @param {UiState} ui
     * @returns {void}
     */
    update(t, ui) {
      rescope(t.id);
      const picked = ui.pad[t.id] || 0;
      padButtons.forEach((b, i) => W.setClass(b, 'is-picked', i === picked));
      padPanel.update({ title: 'Pads' });
      padSound.update({ title: 'Pad ' + (picked + 1) + ' · ' + (pads[picked] ? pads[picked].name : '') });
      padSets.forEach((s, i) => {
        s.el.hidden = i !== picked;
        if (i === picked) for (const k of s.knobs) k.w.update({ value: t.params[k.def.id], active: ui.activeKey === t.id + '|' + k.def.id });
      });
      for (const k of kitKnobs) k.w.update({ value: t.params[k.def.id], active: ui.activeKey === t.id + '|' + k.def.id });
      const patch = ui.patch[t.id];
      kits.update(ui, patch ? patch.id : '');
    },
    /**
     * Lights the pads that were hit a moment ago: by the player (uiState.padFlash), or by the
     * pattern playing (worked out here from the song position and the pattern's notes).
     * @param {Track} t
     * @param {UiState} ui
     * @param {number} now
     * @param {{pattern: import('../song/song.js').Pattern, step: number}|null} playing
     *        the pattern of this track that is playing and the step inside it, or null
     * @returns {void}
     */
    live(t, ui, now, playing) {
      if (playing) {
        const ticks = playing.step * 24;
        const len = playing.pattern.lengthSteps * 24;
        if (lastTick >= 0) {
          for (const n of Object.values(playing.pattern.notes)) {
            const hitNow = lastTick <= ticks ? n.start > lastTick && n.start <= ticks : n.start > lastTick || n.start <= ticks;
            if (hitNow && n.start < len) seen[n.pitch - 36] = now;
          }
        }
        lastTick = ticks;
      } else lastTick = -1;
      const flash = ui.padFlash[t.id] || {};
      padButtons.forEach((b, i) => W.setClass(b, 'is-hit', now - Math.max(flash[i] || -1e9, seen[i] || -1e9) < FLASH_MS));
    },
  };
}
