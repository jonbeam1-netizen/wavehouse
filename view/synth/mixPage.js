// The Mix page of the synth window: the sound's own small mixer. One strip per source (sub, the
// oscillators, noise) and per filter, then the synth's output. Every strip is laid out the same
// way, top to bottom: on / off and name, where it goes, its level as a fader, and pan (or the
// nearest thing it has) under it. The controls are the same params as on the Sound page, so a
// level set here shows there too, takes modulation the same way, and has the same right-click menu.
//
// Meters: only the output strip has one (the track's own level). A meter per source would need the
// sound thread to measure every source of every voice, which is more than a few lines there; it is
// left for a later round and noted in the hand-off.

import * as W from '../widgets/index.js';
import { groupTitle, leaf } from './layout.js';

/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../uiState.js').UiState} UiState */
/** @typedef {import('./layout.js').Group} Group */
/** @typedef {import('./binder.js').Binder} Binder */

/**
 * @param {Binder} b
 * @returns {{el: HTMLElement, meter: (m: any, trackId: string, now: number) => void}}
 */
export function createMixPage(b) {
  const { byId, groups } = b;
  const root = W.el('div', 'synth-page page-mix');
  const strips = W.el('div', 'mix-strips');

  /**
   * One strip.
   * @param {Group} g
   * @param {{title?: string, level: string, levelName?: string, under: string[], top?: string, kind: string}} o
   *        level: the param the fader moves; under: the knobs under it; top: the choice above it
   * @returns {HTMLElement}
   */
  function strip(g, o) {
    const el = W.el('section', 'mix-strip mix-' + o.kind + ' mix-' + g.id);
    el.dataset.block = g.id;
    const head = W.el('header', 'mix-head');
    const onDef = g.params.find((d) => leaf(d) === 'on' && d.kind === 'toggle');
    const name = o.title || groupTitle(g.id);
    if (onDef) {
      head.append(b.toggle(onDef, 'power', name + ' on'));
      b.bindGroup(g.id, (t) => W.setClass(el, 'is-off', t.params[onDef.id] < 0.5));
    }
    const titleEl = W.el('h3', 'blk-title', name);
    // Item 60: what this part of the synth is, in plain words (data/hints.json "blk.osc", ...).
    titleEl.dataset.hint = 'blk.' + g.id.replace(/\d+$/, '') + '|' + name;
    head.append(titleEl);
    const top = W.el('div', 'mix-top');
    const topDef = o.top ? byId[g.id + '.' + o.top] : undefined;
    if (topDef) top.append(b.choice(topDef, { caption: true, compact: true, list: true }));
    const levelDef = byId[g.id + '.' + o.level];
    const mid = W.el('div', 'mix-mid');
    if (levelDef) mid.append(b.fader(levelDef, { orient: 'v', label: o.levelName || levelDef.name }));
    const under = W.el('div', 'mix-under');
    for (const k of o.under) { const d = byId[g.id + '.' + k]; if (d) under.append(b.knob(d, 'sm')); }
    el.append(head, top, mid, under);
    return el;
  }

  const sub = b.group('sub');
  if (sub) strips.append(strip(sub, { level: 'level', under: ['pan'], top: 'out', kind: 'source' }));
  for (const g of groups.filter((x) => x.kind === 'osc')) strips.append(strip(g, { title: 'Osc ' + g.index, level: 'level', under: ['pan'], top: 'out', kind: 'source' }));
  const noise = b.group('noise');
  if (noise) strips.append(strip(noise, { level: 'level', under: ['width'], top: 'out', kind: 'source' }));
  const filters = groups.filter((x) => x.kind === 'filter');
  filters.forEach((g, i) => {
    const el = strip(g, { level: 'mix', under: ['drive'], top: 'type', kind: 'filter' });
    el.classList.add('mix-filter-' + (i + 1));
    strips.append(el);
  });

  // The output: the synth's volume, the track's meter, and how the two filters are joined.
  const out = W.el('section', 'mix-strip mix-out');
  const outHead = W.el('header', 'mix-head');
  outHead.append(W.el('h3', 'blk-title', 'Output'));
  const outTop = W.el('div', 'mix-top');
  const routing = byId['filters.routing'];
  if (routing) outTop.append(b.choice(routing, { caption: 'Filters', list: false }));
  const outMid = W.el('div', 'mix-mid');
  const meter = W.createMeter({ channels: 2, orient: 'v' });
  const volume = byId['voice.level'];
  if (volume) outMid.append(b.fader(volume, { orient: 'v', label: 'Volume' }));
  outMid.append(meter.el);
  const outUnder = W.el('div', 'mix-under');
  const say = 'The level of this track after its effects and its fader.';
  meter.el.dataset.hint = say;
  meter.el.dataset.hint = say;
  outUnder.append(W.el('span', 'mix-note', 'Track level'));
  out.append(outHead, outTop, outMid, outUnder);
  strips.append(out);

  root.append(strips);

  return {
    el: root,
    meter(m, trackId, now) {
      const l = m && m.tracksL ? m.tracksL[trackId] || 0 : 0;
      const r = m && m.tracksR ? m.tracksR[trackId] || 0 : 0;
      meter.update({ peaks: [l, r], now });
    },
  };
}
