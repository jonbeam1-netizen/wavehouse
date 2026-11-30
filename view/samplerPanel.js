// The sampler's instrument window, for now (stage 3a): its sound's name and a plain list of its
// params, one group per data group (data/samplerParams.json), with the same knobs, choices and
// switches as everywhere else. Stage 3b builds the real window (the wave picture with its start,
// end and loop points, the envelopes as pictures, the sound picker); see ARCHITECTURE.md
// "Added for stage 3a".

import * as W from './widgets/index.js';
import { SAMPLER_GROUPS } from './synth/paramInfo.js';
import { soundLabel } from '../song/song.js';

/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * @param {{defs: Defs}} ctx
 */
export function createSamplerPanel(ctx) {
  const defs = ctx.defs;
  const root = W.el('div', 'drum-panel sampler-panel');
  const grid = W.el('div', 'synth-grid drum-grid');
  root.append(grid);

  const soundName = W.el('span', 'panel-hint');
  const soundPanel = W.createPanel({ title: 'Sound', tools: [soundName], className: 'sec' });
  soundPanel.body.append(W.el('p', 'panel-hint', 'The sampler plays one sound of the sound bank across the keys. Picking a sound and the wave picture come in the next stage.'));
  grid.append(soundPanel.el);

  /** @type {{def: any, w: any}[]} */
  const controls = [];
  /** @type {string[]} the groups in the order the data lists them */
  const groups = [];
  const params = defs.sampler ? defs.sampler.params : [];
  for (const d of params) if (!groups.includes(d.group)) groups.push(d.group);
  for (const g of groups) {
    const title = Object.prototype.hasOwnProperty.call(SAMPLER_GROUPS, g) ? /** @type {any} */ (SAMPLER_GROUPS)[g] : g;
    const panel = W.createPanel({ title, className: 'sec' });
    const items = params.filter((d) => d.group === g).map((def) => {
      const w = def.kind === 'toggle' ? W.createToggle({ def, scope: '', look: 'pill' })
        : def.kind === 'choice' ? W.createChoice({ def, scope: '', list: true, label: def.name })
          : W.createKnob({ def, scope: '', size: 'sm' });
      controls.push({ def, w });
      return w.el;
    });
    const row = W.el('div', 'sub-items');
    row.append(...items);
    panel.body.append(row);
    grid.append(panel.el);
  }

  let scope = '';

  /**
   * Points every control at this track (their data-scope).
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
      W.setText(soundName, t.sound ? soundLabel(defs, t.sound) : 'No sound');
      for (const c of controls) {
        const value = t.params[c.def.id];
        if (c.def.kind === 'toggle') c.w.update({ value });
        else if (c.def.kind === 'choice') c.w.update({ value, open: ui.openChoice === t.id + '|' + c.def.id });
        else c.w.update({ value, active: ui.activeKey === t.id + '|' + c.def.id });
      }
    },
  };
}
