// The workspace: our own layout, a workspace of docked panes that can be seen together.
//
//   top bar (fixed): transport, tempo, the show / hide toggles, undo, meters, your output
//   browser | tracks | docked panes (playlist, sequencer, piano roll, clips, mixer), stacked
//   (left,  | (left) |   instrument window: over the panes, or docked under them
//   can hide)|       |   piano strip (fixed, click to play)
//
// Nothing floats free: every part is docked, so it stays usable in a 900 x 560 window (there,
// fewer panes show at once and the browser starts hidden). The instrument window scrolls on its
// own, so the whole synth panel is reachable. It only draws; main.js tells it what changed.

import * as W from './widgets/index.js';
import { createTopBar } from './topBar.js';
import { createTrackList } from './trackList.js';
import { createPaneArea } from './paneArea.js';
import { createBrowserPane } from './browserPane.js';
import { createInstrumentPanel } from './instrumentPanel.js';
import { paramTitle } from './synth/layout.js';
import { PANE_DEFAULT_SIZE } from '../uiState.js';
import { createSequencerPane } from './sequencerPane.js';
import { createPianoRollPane } from './pianoRollPane.js';
import { createPlaylistPane } from './playlistPane.js';
import { lengthAt, playingPattern } from './patterns.js';
import { createMixerPane } from './mixerPane.js';
import { createClipsPane } from './clipsPane.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */
/** @typedef {import('./topBar.js').BarStatus} BarStatus */

/** Notes the piano strip shows (C1 to C7). */
const PIANO_LOW = 24;
const PIANO_HIGH = 96;

/**
 * @param {{defs: Defs, lfoSyncBeats: number[], name: string, playtest: string, date: string}} ctx
 */
export function createWorkspace(ctx) {
  const defs = ctx.defs;
  const root = W.el('div', 'ws');
  const top = createTopBar(ctx);
  const browser = createBrowserPane({ defs });
  const tracks = createTrackList({ maxTracks: defs.limits.maxTracks });
  const panes = createPaneArea();
  const seq = createSequencerPane({ defs });
  const roll = createPianoRollPane({ defs });
  const playlist = createPlaylistPane({ defs });
  panes.mount('sequencer', seq);
  panes.mount('pianoroll', roll);
  panes.mount('playlist', playlist);
  const mixer = createMixerPane({ defs });
  const clips = createClipsPane();
  panes.mount('mixer', mixer);
  panes.mount('clips', clips);
  const inst = createInstrumentPanel({ defs, lfoSyncBeats: ctx.lfoSyncBeats, tuning: /** @type {any} */ (ctx).tuning });
  const strip = W.createPianoStrip({ low: PIANO_LOW, high: PIANO_HIGH });

  // The middle: the pane stack, the instrument window (over it, or moved into it when docked),
  // and the piano strip under both.
  const center = W.el('div', 'ws-center');
  const stage = W.el('div', 'ws-stage');
  stage.append(panes.el, inst.el);
  const pianoWrap = W.el('div', 'ws-piano');
  pianoWrap.append(strip.el);
  center.append(stage, pianoWrap);

  const body = W.el('div', 'ws-body');
  body.append(browser.el, tracks.el, center);

  // The pictures that follow the pointer while a modulation chip or a sound is dragged.
  const ghost = W.el('div', 'modchip modchip-ghost');
  ghost.hidden = true;
  const soundGhost = W.el('div', 'sound-ghost');
  soundGhost.hidden = true;
  // A short note to the player (a file that would not open, storage not available...).
  const toast = W.el('div', 'toast');
  toast.setAttribute('role', 'status');
  toast.hidden = true;
  root.append(top.el, body, ghost, soundGhost, toast);

  /**
   * @param {UiState} ui
   * @returns {void}
   */
  function drawToast(ui) {
    const m = ui.message;
    toast.hidden = !m;
    if (!m) return;
    W.setText(toast, m.text);
    W.setClass(toast, 'is-error', m.error);
  }

  /**
   * Other players: their pointers in the song panes, in their colours.
   * @param {UiState} ui
   * @returns {void}
   */
  function drawPresence(ui) {
    /** @type {any[]} */
    const inRoll = [];
    /** @type {any[]} */
    const inList = [];
    /** @type {any[]} */
    const inSeq = [];
    for (const [id, pr] of ui.presence) {
      const p = pr.p || {};
      if (!(p.step >= 0)) continue;
      const base = { id, name: pr.name, color: pr.color, step: p.step };
      // The piano roll shows the friend's pointer only when it is on the same pattern.
      if (p.view === 'pianoRoll' && p.trackId === ui.selectedTrack && p.pattern === ui.pattern) inRoll.push(Object.assign(base, { row: p.row }));
      if (p.view === 'playlist') inList.push(Object.assign(base, { trackId: p.trackId }));
      if (p.view === 'sequencer' && p.pattern === ui.pattern) inSeq.push(Object.assign(base, { trackId: p.trackId, pad: typeof p.pad === 'number' ? p.pad : -1 }));
    }
    roll.presence(inRoll);
    playlist.presence(inList);
    seq.presence(inSeq);
  }

  let docked = false;
  let full = false;

  /**
   * Places the instrument window: over the panes (a layer on top), or docked as the last pane.
   * @param {UiState} ui
   * @returns {void}
   */
  function placeInstrument(ui) {
    const wantDocked = ui.instMode === 'docked';
    // Full size (the synth window's own button, or F): it covers the whole workspace under the top bar.
    const su = /** @type {any} */ (ui).synthUi;
    const wantFull = !wantDocked && !!su && !!su.max;
    if (wantDocked !== docked || wantFull !== full) {
      docked = wantDocked;
      full = wantFull;
      if (docked) panes.el.append(inst.el);
      else if (full) body.append(inst.el);
      else stage.append(inst.el);
    }
    // One keyboard: while the instrument window lies over the panes, the piano strip sits in its foot.
    const pianoHome = ui.instOpen && !docked ? inst.pianoSlot : pianoWrap;
    if (strip.el.parentElement !== pianoHome) pianoHome.append(strip.el);
    pianoWrap.hidden = pianoHome !== pianoWrap;
    inst.el.hidden = !ui.instOpen;
    inst.el.style.flexGrow = String(ui.paneSize.instrument || PANE_DEFAULT_SIZE.instrument);
    W.setClass(stage, 'has-overlay', ui.instOpen && !docked);
  }

  /**
   * @param {UiState} ui
   * @returns {void}
   */
  function layout(ui) {
    browser.el.hidden = !ui.browserOpen;
    W.setClass(body, 'has-browser', ui.browserOpen);
    panes.update(ui);
    placeInstrument(ui);
  }

  /**
   * @param {UiState} ui
   * @returns {void}
   */
  function drawGhosts(ui) {
    const md = ui.modDrag;
    if (!md) ghost.hidden = true;
    else {
      const src = defs.synth.sources.find((s) => s.id === md.source);
      const def = md.over ? defs.synth.byId[md.over.param] : null;
      // Over a control that takes no modulation, the chip says so.
      const no = !!md.over && !!md.over.no;
      W.setText(ghost, (src ? src.name : md.source) + (def ? (no ? '  ✕  ' + paramTitle(def) + ' cannot be modulated' : '  →  ' + paramTitle(def)) : ''));
      W.setClass(ghost, 'is-no', no);
      ghost.hidden = false;
      ghost.style.transform = 'translate(' + (md.x + 12) + 'px,' + (md.y + 14) + 'px)';
    }
    const sd = ui.soundDrag;
    if (!sd) soundGhost.hidden = true;
    else {
      const p = defs.presets.synth.find((x) => x.id === sd.sound);
      W.setText(soundGhost, (p ? p.name : sd.sound) + (sd.over ? '  →  new track' : ''));
      W.setClass(soundGhost, 'is-over', !!sd.over);
      soundGhost.hidden = false;
      soundGhost.style.transform = 'translate(' + (sd.x + 12) + 'px,' + (sd.y + 14) + 'px)';
    }
    W.setClass(tracks.el, 'is-drop-ready', !!sd);
    W.setClass(tracks.el, 'is-drop', !!sd && sd.over === 'tracks');
    const seq = panes.frames.get('sequencer');
    if (seq) { W.setClass(seq, 'is-drop-ready', !!sd); W.setClass(seq, 'is-drop', !!sd && sd.over === 'sequencer'); }
  }

  /**
   * @param {UiState} ui
   * @returns {void}
   */
  function drawPiano(ui) {
    const held = [];
    for (const [pitch, trackId] of ui.held) if (trackId === ui.selectedTrack) held.push(pitch);
    strip.update({ held, pcBase: ui.pcBase, pcSpan: 29 });
  }

  return {
    el: root,
    surfaces: [...inst.surfaces, { name: 'piano', element: strip.canvas, hit: strip.hit }, ...seq.surfaces, ...roll.surfaces, ...playlist.surfaces],
    /**
     * Everything.
     * @param {Song} song
     * @param {UiState} ui
     * @param {BarStatus} status
     * @param {import('../song/session.js').Session} session
     * @returns {void}
     */
    update(song, ui, status, session) {
      layout(ui);
      if (ui.panes.includes('sequencer')) seq.update(song, ui);
      if (ui.panes.includes('pianoroll')) roll.update(song, ui);
      if (ui.panes.includes('playlist')) playlist.update(song, ui, session);
      if (ui.panes.includes('mixer')) mixer.update(song, ui);
      if (ui.panes.includes('clips')) clips.update(song, ui);
      drawToast(ui);
      drawPresence(ui);
      top.update(song, ui, status);
      if (ui.browserOpen) browser.update(song, ui);
      tracks.update(song, ui);
      if (ui.instOpen) inst.update(song, ui);
      drawPiano(ui);
      drawGhosts(ui);
    },
    /** @param {Song} song @param {UiState} ui @param {BarStatus} status */
    top(song, ui, status) { top.update(song, ui, status); },
    /** @param {Song} song @param {UiState} ui */
    tracks(song, ui) { tracks.update(song, ui); },
    /** @param {Song} song @param {UiState} ui @param {string} id */
    row(song, ui, id) { tracks.row(song, ui, id); },
    /** @param {Song} song @param {UiState} ui */
    browser(song, ui) { if (ui.browserOpen) browser.update(song, ui); },
    /** @param {UiState} ui */
    layout(ui) { layout(ui); },
    /** @param {Song} song @param {UiState} ui */
    seq(song, ui) { if (ui.panes.includes('sequencer')) seq.update(song, ui); },
    /** The step under the pointer in the sequencer. @param {UiState} ui */
    seqHover(ui) { if (ui.panes.includes('sequencer')) seq.hover(ui); },
    /** @param {Song} song @param {UiState} ui */
    roll(song, ui) { if (ui.panes.includes('pianoroll')) roll.update(song, ui); },
    /** What is under the pointer in the piano roll (nothing else changed). @param {UiState} ui */
    rollHover(ui) { if (ui.panes.includes('pianoroll')) roll.hover(ui); },
    /** @param {Song} song @param {UiState} ui @param {import('../song/session.js').Session} session */
    playlist(song, ui, session) { if (ui.panes.includes('playlist')) playlist.update(song, ui, session); },
    /** What is under the pointer in the playlist (nothing else changed). @param {UiState} ui */
    playlistHover(ui) { if (ui.panes.includes('playlist')) playlist.hover(ui); },
    /** @param {Song} song @param {UiState} ui */
    mixer(song, ui) { if (ui.panes.includes('mixer')) mixer.update(song, ui); },
    /** @param {Song} song @param {UiState} ui */
    clips(song, ui) { if (ui.panes.includes('clips')) clips.update(song, ui); },
    /** The effects racks (the mixer's and the instrument window's). @param {Song} song @param {UiState} ui */
    fx(song, ui) {
      if (ui.panes.includes('mixer')) mixer.update(song, ui);
      if (ui.instOpen) inst.fx(song, ui);
    },
    /** @param {UiState} ui */
    toast(ui) { drawToast(ui); },
    /** @param {UiState} ui */
    presence(ui) { drawPresence(ui); },
    inst,
    /** @param {UiState} ui */
    piano(ui) { drawPiano(ui); },
    /** @param {UiState} ui */
    ghost(ui) { drawGhosts(ui); },
    /**
     * The meters, at screen rate.
     * @param {import('../engine/messages.js').Meter} m
     * @param {Song} song
     * @param {UiState} ui
     * @param {number} now
     * @param {number} fromStep   where play starts
     * @returns {void}
     */
    meter(m, song, ui, now, fromStep) {
      top.meter(m, now, fromStep);
      tracks.meter(m.tracks || {}, now);
      if (ui.instOpen) inst.live(song, ui, Array.isArray(m.sources) ? m.sources : [], now, m);
      // Play markers: thin layers moved over the canvases, which are not repainted for them.
      const jam = m.playing && m.mode !== 'song';
      if (jam && ui.panes.includes('sequencer')) {
        const len = lengthAt(song, ui.pattern, ui.patternLen);
        const rel = m.step - ui.patternStart;
        seq.marker(rel >= 0 ? rel % len : null);
      } else seq.marker(null);
      if (ui.panes.includes('pianoroll')) {
        const p = playingPattern(song, m, ui.selectedTrack);
        const t = song.tracks[ui.selectedTrack];
        const shown = t && t.slots[ui.pattern];
        roll.playhead(p && p.pattern.id === shown ? p.step : null);
      }
      if (ui.panes.includes('playlist')) playlist.playhead(m.playing && m.mode === 'song' ? m.step : null);
      if (ui.panes.includes('mixer')) mixer.meter(m, now);
      if (ui.panes.includes('clips')) clips.live(song, m);
    },
  };
}
