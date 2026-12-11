// The tray along the bottom edge of the workspace: a small bar for every instrument that is not
// open in a window, in track order. A bar shows the track's colour and name, the name of its sound
// or kit, and a small level meter (fed at a modest rate: a shrunk instrument draws nothing else).
// Pressing a bar opens that instrument (appWindows.js); the window manager says which tracks have
// a bar (uiState.win.inst.bars). Item 121: the × at a bar's right end closes the window for good
// (the bar goes; the instrument stays in the song).

import * as W from './widgets/index.js';
import { ACTION_INST_BAR, ACTION_INST_BAR_CLOSE } from '../input/actions.js';
import { kindIcon } from './drumIcons.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * @param {{meterMs: number}} ctx   meterMs: the least time between two meter updates of the bars
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState) => void, meter: (peaks: Object<string, number>, now: number) => void}}
 */
export function createInstTray(ctx) {
  const root = W.el('footer', 'tray');
  root.setAttribute('aria-label', 'Instruments that are not open');
  const cap = W.el('span', 'tray-cap', 'Instruments');
  const bars = W.el('div', 'tray-bars');
  const empty = W.el('span', 'tray-empty');
  root.append(cap, bars, empty);

  /** @type {Map<string, {el: HTMLButtonElement, icon: Element, kind: string, name: HTMLElement, sub: HTMLElement, meter: ReturnType<typeof W.createMeter>, x: HTMLElement}>} */
  const made = new Map();
  let lastMeter = 0;

  /**
   * @param {string} id
   * @returns {{el: HTMLButtonElement, icon: Element, kind: string, name: HTMLElement, sub: HTMLElement, meter: ReturnType<typeof W.createMeter>, x: HTMLElement}}
   */
  function makeBar(id) {
    const el = /** @type {HTMLButtonElement} */ (W.el('button', 'tray-bar'));
    el.type = 'button';
    el.dataset.action = ACTION_INST_BAR;
    el.dataset.id = id;
    // Item 83: the symbol of the instrument's kind before its name (set by update).
    const icon = kindIcon('synth', 'tray-bar-icon');
    const name = W.el('span', 'tray-bar-name');
    const sub = W.el('span', 'tray-bar-sub');
    const meter = W.createMeter({ channels: 1, orient: 'h' });
    // Item 121: the ×, a part of the bar with an action of its own (a click on it is not "open").
    const x = W.el('span', 'tray-bar-x', '×');
    x.setAttribute('role', 'button');
    x.dataset.action = ACTION_INST_BAR_CLOSE;
    x.dataset.id = id;
    el.append(icon, name, sub, meter.el, x);
    return { el, icon, kind: 'synth', name, sub, meter, x };
  }

  return {
    el: root,
    update(song, ui) {
      const want = song.trackOrder.filter((id) => ui.win.inst.bars.includes(id));
      for (const [id, b] of made) if (!want.includes(id)) { b.el.remove(); made.delete(id); }
      want.forEach((id, i) => {
        const t = song.tracks[id];
        let b = made.get(id);
        if (!b) { b = makeBar(id); made.set(id, b); }
        if (bars.children[i] !== b.el) bars.insertBefore(b.el, bars.children[i] || null);
        const patch = ui.patch[id];
        const sound = patch && patch.name ? patch.name : (t.kind === 'synth' ? 'Synth' : t.kind === 'sampler' ? 'Sampler' : 'Drum kit');
        if (b.kind !== t.kind) {
          const icon = kindIcon(t.kind, 'tray-bar-icon');
          b.icon.replaceWith(icon);
          b.icon = icon;
          b.kind = t.kind;
        }
        W.setText(b.name, t.name);
        // A sound named like its track says nothing twice.
        W.setText(b.sub, sound === t.name ? (t.kind === 'synth' ? 'Synth' : t.kind === 'sampler' ? 'Sampler' : 'Drums') : sound);
        b.el.style.setProperty('--track-color', 'var(--track-' + t.color + ')');
        W.setClass(b.el, 'is-picked', ui.selectedTrack === id);
        W.setClass(b.el, 'is-muted', t.mute);
        const say = 'Open ' + t.name + ' (' + (t.kind === 'synth' ? 'synth' : t.kind === 'sampler' ? 'sampler' : 'drum machine') + ')';
        if (b.el.dataset.hint !== say) { b.el.dataset.hint = say; b.el.setAttribute('aria-label', say); }
        const shut = 'Close ' + t.name + '\'s window: the bar goes, the instrument stays in the song (open it again from the sequencer)';
        if (b.x.dataset.hint !== shut) { b.x.dataset.hint = shut; b.x.setAttribute('aria-label', 'Close ' + t.name); }
      });
      const none = want.length === 0;
      empty.hidden = !none;
      if (none) W.setText(empty, song.trackOrder.length ? 'None waiting. An instrument window you shrink gets a bar here; press the bar to open it again.' : 'No tracks yet.');
    },
    meter(peaks, now) {
      if (now - lastMeter < ctx.meterMs) return;
      lastMeter = now;
      for (const [id, b] of made) b.meter.update({ peaks: [peaks[id] || 0], now });
    },
  };
}
