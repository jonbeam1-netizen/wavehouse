// The synth panel: the inside of the synth window. Five pages share the upper part, and one band
// of modulation sources stays under all of them:
//
//   pages   Osc      the sub, the oscillators, the noise, the filters: one band that never scrolls
//           Mix      a strip per source and filter: where it goes, level, pan
//           Effects  the track's effects: the chain as a list, and the rack
//           Matrix   every modulation route as a table
//           Setup    quality, the synth's volume, the volume envelope, this player's habits
//   (item 134: the pages were Sound, Mix, Effects, Routes, Setup; their ids are unchanged)
//   band    macros, envelopes, LFOs and random sources, what a note brings, voicing
//
// Which page shows is this player's own (uiState.synthUi.page). The pages and the band are built
// once from the param list of the Defs and then only updated; they ask one binder (binder.js) for
// their controls, so a param shown on two pages stays in step and every control has the same
// hand habits. This file only puts the parts together and passes the updates on:
//   show(t, ui)          everything (another track, a loaded patch, another page)
//   param(t, ui, id)     one param and the displays of its group
//   mods(t, ui)          rings, handles, the routes table
//   lfos / tables        the LFO editors and envelope pictures / the wavetable pictures
//   live(...)            the moving parts at screen rate
// It reads the song and the uiState and never changes them.

import * as W from '../widgets/index.js';
import { toNorm, fromNorm, clamp } from '../../input/paramMath.js';
import { createBinder } from './binder.js';
import { createSoundPage } from './soundPage.js';
import { createMixPage } from './mixPage.js';
import { createFxPage } from './fxPage.js';
import { createModArea } from './modArea.js';
import { createSetupPage } from './setupPage.js';
import { createModBand } from './modBand.js';
import { bipolarSources, routeTravel } from './modMath.js';

/** @typedef {import('../../song/song.js').Song} Song */
/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../song/song.js').Defs} Defs */
/** @typedef {import('../../uiState.js').UiState} UiState */

/**
 * @typedef {Object} SynthPanelCtx
 * @property {Defs} defs
 * @property {number[]} lfoSyncBeats   beats per LFO length choice (data/tuning.json engine.lfoSyncBeats)
 * @property {any} [tuning]            data/tuning.json "engine" (the warp and filter numbers the pictures need)
 */

/** The pages, in the order of their buttons. */
export const SYNTH_PAGES = [
  // Item 134: the page names Jon picked (the ids stay, so saved habits and the tools keep working).
  { id: 'sound', label: 'Osc', hint: 'Osc: the sub, the oscillators, the noise and the filters' },
  { id: 'mix', label: 'Mix', hint: 'Mix: a strip per source and filter, with where it goes, level and pan' },
  { id: 'fx', label: 'Effects', hint: 'Effects: this track’s effects, as a chain and a rack' },
  { id: 'routes', label: 'Matrix', hint: 'Matrix: every modulation route as a table' },
  { id: 'setup', label: 'Setup', hint: 'Setup: quality, volume, which envelope is the volume, the arp, and your own habits' },
];

/**
 * @param {SynthPanelCtx} ctx
 */
export function createSynthPanel(ctx) {
  const defs = ctx.defs;
  const b = createBinder(ctx);
  const { sources, byId, liveVals } = b;
  const root = W.el('div', 'synth-panel');
  const pages = W.el('div', 'synth-pages');
  const sound = createSoundPage(b);
  const mix = createMixPage(b);
  const fx = createFxPage({ defs });
  const routes = createModArea({ defs });
  const setup = createSetupPage(b);
  const band = createModBand(b);
  /** @type {Object<string, HTMLElement>} */
  const pageEls = { sound: sound.el, mix: mix.el, fx: fx.el, routes: routes.el, setup: setup.el };
  pages.append(sound.el, mix.el, fx.el, routes.el, setup.el);
  root.append(pages, band.el);
  // The synth's volume once more, for the window's bar (the same param as on the Mix and Setup pages).
  const level = byId['voice.level'] ? b.knob(byId['voice.level'], 'sm', { label: 'Volume' }) : W.el('span');
  // The lists that float over everything (kept by the window outside anything that clips).
  const floats = W.el('div', 'synth-floats');
  floats.append(band.menus, routes.menus);

  let shownPage = '';

  /**
   * Works out the live (modulated) value of every knob that has a route, the way the voice does
   * (curve, second source and way included).
   * @param {Track} t
   * @param {number[]} s   meter.sources
   * @returns {void}
   */
  function computeLive(t, s) {
    liveVals.clear();
    if (!s.length) return;
    const bi = bipolarSources(sources, t);
    /** @type {Map<string, number>} */
    const sums = new Map();
    for (const m of t.mods) sums.set(m.target, (sums.get(m.target) || 0) + routeTravel(m, s, sources, bi));
    for (const [param, add2] of sums) {
      const def = byId[param];
      if (!def || def.kind !== 'number') continue;
      liveVals.set(param, fromNorm(clamp(toNorm(t.params[param], def) + add2, 0, 1), def));
    }
  }

  let hadLive = false;

  return {
    el: root,
    floats,
    /** Where the window puts the effects rack while a synth shows. */
    fxSlot: fx.slot,
    /** The synth's volume knob, for the window's bar. */
    level,
    /** Item 134 (B4): the Pitch bend and Mod wheel handles, for the window's foot (left of the keyboard). */
    footSources: band.footSources,
    surfaces: b.surfaces,
    /**
     * Tells the band whether it is folded to its tab strip (the window knows its own size).
     * @param {boolean} folded
     * @returns {void}
     */
    setFold(folded) { band.setFold(folded); },
    /**
     * Everything.
     * @param {Song} song
     * @param {Track} t
     * @param {UiState} ui
     * @returns {void}
     */
    show(song, t, ui) {
      b.rescope([root, level, band.menus, band.footSources], t.id);
      b.state.track = t;
      const page = (ui.synthUi && ui.synthUi.page) || 'sound';
      if (page !== shownPage) {
        shownPage = page;
        for (const [id, el] of Object.entries(pageEls)) el.hidden = id !== page;
        root.dataset.page = page;
      }
      for (const fn of b.all) fn(t, ui);
      sound.update(t, ui);
      band.update(t, ui);
      routes.update(t, ui);
      setup.update(t, ui);
      fx.update(song, ui, t.id);
    },
    /**
     * The chain list of the Effects page (an effect was added, moved, switched).
     * @param {Song} song
     * @param {UiState} ui
     * @param {string} trackId
     * @returns {void}
     */
    fx(song, ui, trackId) { fx.update(song, ui, trackId); },
    /** @param {Track} t @param {UiState} ui @param {string} id */
    param(t, ui, id) {
      b.state.track = t;
      const def = byId[id];
      for (const fn of b.byParam.get(id) || []) fn(t, ui);
      if (def) for (const fn of b.byGroup.get(def.group || '') || []) fn(t, ui);
      // A switch, a choice or a whole-number knob (unison) may dim or rename its neighbours.
      if (def && (def.kind !== 'number' || def.step)) for (const p of defs.synth.params) if (p.group === def.group && p.id !== id) for (const fn of b.byParam.get(p.id) || []) fn(t, ui);
      // The volume tag on the envelopes follows the voice's choice.
      if (id === 'voice.ampEnv') band.update(t, ui);
    },
    /** @param {Track} t @param {UiState} ui */
    mods(t, ui) {
      b.state.track = t;
      for (const k of b.knobs) k.update(t, ui);
      for (const fn of b.handleUpdaters) fn(t, ui);
      band.update(t, ui);
      routes.update(t, ui);
    },
    /** @param {Track} t @param {UiState} ui */
    lfos(t, ui) {
      b.state.track = t;
      for (const fn of b.lfoUpdaters) fn(t, ui);
      band.update(t, ui);
    },
    /** @param {Track} t @param {UiState} ui */
    tables(t, ui) { for (const fn of b.tableUpdaters) fn(t, ui); },
    /**
     * The moving parts, at screen rate.
     * @param {Track} t
     * @param {UiState} ui
     * @param {number[]} s     meter.sources
     * @param {number} at      now (ms)
     * @param {number} bpm
     * @param {any} meter      the whole meter (the Mix page's output meter)
     * @returns {void}
     */
    live(t, ui, s, at, bpm, meter) {
      b.state.track = t;
      computeLive(t, s);
      const has = liveVals.size > 0;
      // Knobs with a route move their live dot; when sound stops, every dot goes away once.
      if (has || hadLive) for (const k of b.knobs) if (has ? t.mods.some((m) => m.target === k.def.id) : true) k.update(t, ui);
      hadLive = has;
      for (const fn of b.liveUpdaters) fn(t, ui, s, at, bpm);
      if (shownPage === 'mix') mix.meter(meter, t.id, at);
      if (shownPage === 'fx') fx.meter(meter, at);
    },
  };
}
