// A level meter: one or two bars on a dB scale (-60 to 0 dB), a peak hold line that waits a
// moment and then falls, and a clip light that stays lit for a while after the level passed 0 dB.
// The hold and the clip light are worked out here from the levels it is handed, so the caller
// only passes the newest peak (about 30 a second, from engine.onMeter).

import { el } from './dom.js';
import { feel } from '../../feel.js';

/** dB at the bottom of the scale; how long the hold line waits, and how fast it then falls. */
const FLOOR_DB = -60;
const HOLD_MS = 1200;
const FALL_DB_PER_S = 24;
const CLIP_MS = 1500;

/**
 * A peak (linear, 1 = 0 dB) as a height 0..1 on the scale.
 * @param {number} peak
 * @returns {number}
 */
export function meterPos(peak) {
  if (peak <= 0) return 0;
  const db = 20 * Math.log10(peak);
  return Math.min(1, Math.max(0, (db - FLOOR_DB) / -FLOOR_DB));
}

/**
 * Builds a meter.
 * @param {{channels?: 1|2, orient?: 'v'|'h'}} [opts]
 * @returns {{el: HTMLElement, update: (state: {peaks: number[], now?: number}) => void}}
 */
export function createMeter(opts) {
  const channels = (opts && opts.channels) || 2;
  const orient = (opts && opts.orient) || 'v';
  const root = el('div', 'meter meter-' + orient);
  root.setAttribute('aria-hidden', 'true');
  const clip = el('span', 'meter-clip');
  const bars = el('div', 'meter-bars');
  /** @type {{bar: HTMLElement, cover: HTMLElement, hold: HTMLElement, holdPos: number, holdAt: number}[]} */
  const ch = [];
  for (let i = 0; i < channels; i++) {
    const bar = el('div', 'meter-bar');
    const cover = el('div', 'meter-cover');
    const hold = el('div', 'meter-hold');
    bar.append(cover, hold);
    bars.append(bar);
    ch.push({ bar, cover, hold, holdPos: 0, holdAt: 0 });
  }
  root.append(clip, bars);
  let clipAt = -Infinity;
  let lastNow = 0;

  return {
    el: root,
    update(state) {
      const now = state.now !== undefined ? state.now : performance.now();
      const dt = lastNow ? Math.min(0.2, (now - lastNow) / 1000) : 0;
      lastNow = now;
      ch.forEach((c, i) => {
        const peak = state.peaks[i] !== undefined ? state.peaks[i] : state.peaks[0] || 0;
        const pos = meterPos(peak);
        if (peak >= 1) clipAt = now;
        if (pos >= c.holdPos) { c.holdPos = pos; c.holdAt = now; }
        else if (now - c.holdAt > feel('meterHoldMs', HOLD_MS)) c.holdPos = Math.max(pos, c.holdPos - (FALL_DB_PER_S / -FLOOR_DB) * dt);
        // The cover hides the unlit part of the coloured bar, so the colours stay put on the scale.
        c.cover.style.setProperty('--level', pos.toFixed(4));
        c.hold.style.setProperty('--level', c.holdPos.toFixed(4));
        c.hold.classList.toggle('is-shown', c.holdPos > 0.01);
      });
      clip.classList.toggle('is-on', now - clipAt < feel('meterClipMs', CLIP_MS));
    },
  };
}
