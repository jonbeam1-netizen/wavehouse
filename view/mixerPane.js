// The Mixer pane: one strip per track in order, then the master, and beside them the effects rack
// of the picked strip. A strip: the colour and name (a click picks the strip and the track), a
// meter with peak hold, the fader, pan, mute and solo, and a row of its effects (a dot each, lit
// when on). Strips are kept by track id and updated in place, so a fader drag is never cut short.

import * as W from './widgets/index.js';
import { RANGES, DEFAULTS } from '../song/song.js';
import { createFxRack } from './fxRack.js';
import { ACTION_STRIP_SELECT } from '../input/actions.js';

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

/**
 * @typedef {Object} Strip
 * @property {HTMLElement} el
 * @property {(song: Song, ui: UiState) => void} update
 * @property {(peaks: number[], now: number) => void} meter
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
  const name = W.el('div', 'mx-name');
  const meter = W.createMeter({ channels: 2 });
  const scope = master ? 'song' : 'track:' + id;
  const fader = W.createFader({ def: master ? MASTER : VOLUME, scope, variant: 'mixer', gainDb: true, label: master ? 'Master volume' : 'Volume' });
  const body = W.group('mx-body', [meter.el, fader.el]);
  const fxRow = W.el('div', 'mx-fx');
  el.append(name, body);
  /** @type {{update: Function}|null} */
  let pan = null;
  /** @type {any} */ let mute = null;
  /** @type {any} */ let solo = null;
  if (!master) {
    const p = W.createKnob({ def: PAN, scope, size: 'sm' });
    mute = W.createToggle({ def: MUTE, scope, look: 'square', tone: 'mute', label: 'Mute' });
    solo = W.createToggle({ def: SOLO, scope, look: 'square', tone: 'solo', label: 'Solo' });
    pan = p;
    // Pan beside mute and solo, so the fader keeps as much height as it can.
    el.append(W.group('mx-controls', [p.el, W.group('mx-buttons', [mute.el, solo.el])]));
  }
  el.append(fxRow);
  let fxKey = '';

  return {
    el,
    update(song, ui) {
      /** @type {Track|null} */
      const t = master ? null : song.tracks[id];
      W.setText(name, master ? 'Master' : t ? t.name : '');
      el.style.setProperty('--track-color', master ? 'var(--text-2)' : 'var(--track-' + (t ? t.color : 11) + ')');
      W.setClass(el, 'is-picked', ui.mixerSel === id);
      const vol = master ? song.master.volume : t ? t.volume : 0;
      fader.update({ value: vol, active: ui.activeKey === scope + '|' + (master ? 'masterVolume' : 'volume') });
      if (t && pan) {
        pan.update({ value: t.pan, active: ui.activeKey === scope + '|pan' });
        mute.update({ value: t.mute ? 1 : 0 });
        solo.update({ value: t.solo ? 1 : 0 });
        W.setClass(el, 'is-muted', t.mute);
      }
      /** @type {Effect[]} */
      const fx = master ? song.master.effects : t ? t.effects : [];
      const key = fx.map((f) => f.type + (f.on ? 1 : 0)).join(',');
      if (key !== fxKey) {
        fxKey = key;
        fxRow.replaceChildren(...fx.map((f) => {
          const dot = W.el('span', 'mx-fx-dot' + (f.on ? ' is-on' : ''));
          const type = defs.effects.types[f.type];
          dot.title = (type ? type.name : f.type) + (f.on ? '' : ' (off)');
          // Two letters each, so all eight fit in two short rows; the full name is in the tooltip.
          dot.textContent = (type ? type.name : f.type).slice(0, 2);
          return dot;
        }));
      }
    },
    meter(peaks, now) { meter.update({ peaks, now }); },
  };
}

/**
 * @param {{defs: Defs}} ctx
 */
export function createMixerPane(ctx) {
  const root = W.el('div', 'mixer');
  const strips = W.el('div', 'mx-strips');
  const rackWrap = W.el('div', 'mx-rack');
  const rack = createFxRack(ctx);
  rackWrap.append(rack.el);
  root.append(strips, rackWrap);
  /** @type {Map<string, Strip>} */
  const made = new Map();
  const masterStrip = makeStrip('master', ctx.defs);
  strips.append(masterStrip.el);

  return {
    el: root,
    tools: [],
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
        s.update(song, ui);
      });
      // The master stays last.
      if (strips.lastElementChild !== masterStrip.el) strips.append(masterStrip.el);
      masterStrip.update(song, ui);
      const chain = ui.mixerSel === 'master' || song.tracks[ui.mixerSel] ? ui.mixerSel : (song.tracks[ui.selectedTrack] ? ui.selectedTrack : 'master');
      rack.update(song, ui, chain);
    },
    /**
     * @param {import('../engine/messages.js').Meter} m
     * @param {number} now
     * @returns {void}
     */
    meter(m, now) {
      for (const [id, s] of made) {
        const p = (m.tracks && m.tracks[id]) || 0;
        s.meter([p, p], now);
      }
      masterStrip.meter(m.master || [0, 0], now);
    },
  };
}
