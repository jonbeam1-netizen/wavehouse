// The workspace's top bar: the name and play-test number, play and stop, the song position, the
// tempo, undo and redo, voices and sound-thread load, the master meter, your own speaker volume
// and mute (these two are this player's, saved in the settings, not part of the song).
// Room is left on the right for the room code and the other players (stage 9).

import * as W from './widgets/index.js';
import { STEPS_PER_BAR } from '../song/song.js';
import { ACTION_PLAY_TOGGLE, ACTION_STOP, ACTION_UNDO, ACTION_REDO, ACTION_TOGGLE_MUTE, ACTION_PANE_TOGGLE } from '../input/actions.js';
import { PANES } from '../uiState.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * What the top bar shows besides the song.
 * @typedef {Object} BarStatus
 * @property {boolean} playing
 * @property {boolean} canUndo
 * @property {boolean} canRedo
 * @property {boolean} muted
 * @property {boolean} mutedByAddress
 * @property {number} volume         this player's speaker volume 0..1
 * @property {string} engine         'off' | 'starting' | 'running' | 'failed'
 * @property {string} [engineError]  why it failed
 */

/**
 * A small SVG icon in a 16 x 16 box.
 * @param {string} d
 * @returns {SVGElement}
 */
function icon(d) {
  const s = W.svg('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' });
  s.append(W.svg('path', { d }));
  return s;
}

/**
 * @param {string} action
 * @param {string} label
 * @param {string} path
 * @returns {HTMLButtonElement}
 */
function iconButton(action, label, path) {
  const b = /** @type {HTMLButtonElement} */ (W.el('button', 'tbtn'));
  b.type = 'button';
  b.dataset.action = action;
  b.setAttribute('aria-label', label);
  b.title = label;
  b.append(icon(path));
  return b;
}

const SPEAKER = 'M2 6h3l4-3v10l-4-3H2zM11 5.5a3.5 3.5 0 0 1 0 5M12.6 3.6a6 6 0 0 1 0 8.8';
const SPEAKER_OFF = 'M2 6h3l4-3v10l-4-3H2zM11 6l4 4M15 6l-4 4';

/**
 * @param {{defs: Defs, name: string, playtest: string, date: string}} ctx
 */
export function createTopBar(ctx) {
  const bar = W.el('header', 'topbar');

  const brand = W.el('div', 'brand');
  const mark = W.svg('svg', { class: 'brand-mark', viewBox: '0 0 20 20', 'aria-hidden': 'true' });
  mark.append(W.svg('rect', { x: 1, y: 1, width: 18, height: 18, rx: 4 }), W.svg('path', { d: 'M4 11.5c1.6-5 3.2-5 4.8 0s3.2 5 4.8 0' }));
  const words = W.el('span', 'brand-words');
  const version = W.el('span', 'version-tag', 'Play-test ' + ctx.playtest);
  version.title = 'Play-test ' + ctx.playtest + ', ' + ctx.date;
  words.append(W.el('span', 'brand-name', ctx.name.toUpperCase()), version);
  brand.append(mark, words);

  const play = iconButton(ACTION_PLAY_TOGGLE, 'Play / stop (Space)', 'M4.5 2.8v10.4L13 8z');
  const stop = iconButton(ACTION_STOP, 'Stop and go back to the start', 'M3.5 3.5h9v9h-9z');

  // What Space plays: the current pattern number on a loop, or the playlist.
  const mode = W.createTabs({ group: 'playMode', tabs: [{ id: 'pattern', label: 'Pattern' }, { id: 'song', label: 'Song' }], look: 'segment' });
  mode.el.title = 'Pattern: loop the current pattern number. Song: play the playlist.';

  const pos = W.el('div', 'readout');
  const posText = W.el('span', 'readout-value', '001.1.1');
  pos.append(W.el('span', 'readout-caption', 'Bar'), posText);

  const limits = ctx.defs.limits;
  const bpmDef = { id: 'bpm', name: 'Tempo', kind: /** @type {'number'} */ ('number'), min: limits.bpmMin, max: limits.bpmMax, default: 120, curve: 'lin', unit: '', step: 0.01 };
  const tempo = W.createNumberBox({ def: bpmDef, scope: 'song', unit: 'BPM', digits: 2 });

  const undo = iconButton(ACTION_UNDO, 'Undo (Ctrl+Z)', 'M6 3 2 7l4 4V8.5h4a2.5 2.5 0 0 1 0 5H8v2h2a4.5 4.5 0 0 0 0-9H6z');
  const redo = iconButton(ACTION_REDO, 'Redo (Ctrl+Y)', 'M10 3l4 4-4 4V8.5H6a2.5 2.5 0 0 0 0 5h2v2H6a4.5 4.5 0 0 1 0-9h4z');

  const load = W.el('div', 'readout');
  const voicesText = W.el('span', 'readout-value', '0');
  const loadText = W.el('span', 'readout-value', '0%');
  load.append(W.el('span', 'readout-caption', 'Voices'), voicesText, W.el('span', 'readout-caption', 'Load'), loadText);
  load.title = 'Notes sounding now, and how busy the sound thread is (100% = one core full)';

  const meter = W.createMeter({ channels: 2, orient: 'h' });
  meter.el.style.setProperty('--meter-w', '5.5rem');
  meter.el.title = 'Master level';

  const volDef = { id: 'volume', name: 'Out', kind: /** @type {'number'} */ ('number'), min: 0, max: 1, default: 0.8, curve: 'lin', unit: '%' };
  const volume = W.createFader({ def: volDef, scope: 'local', orient: 'h', label: 'Your speaker volume' });
  volume.el.classList.add('bar-volume');
  volume.el.title = 'Your speaker volume (only on this PC)';
  const mute = iconButton(ACTION_TOGGLE_MUTE, 'Mute your speakers', SPEAKER);
  mute.classList.add('line-icon');

  // Show or hide each part of the workspace.
  const views = W.el('div', 'view-toggles');
  views.setAttribute('role', 'group');
  views.setAttribute('aria-label', 'Show or hide');
  /** @type {Map<string, HTMLButtonElement>} */
  const toggles = new Map();
  for (const v of [{ id: 'browser', label: 'Browser' }, ...PANES, { id: 'instrument', label: 'Instrument' }]) {
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'view-toggle', v.label));
    b.type = 'button';
    b.dataset.action = ACTION_PANE_TOGGLE;
    b.dataset.id = v.id;
    b.title = 'Show or hide the ' + v.label.toLowerCase();
    toggles.set(v.id, b);
    views.append(b);
  }

  // Shown only when the sound engine could not start, so a silent app is never a mystery.
  const engineNote = W.el('span', 'engine-note', 'No sound');
  engineNote.hidden = true;

  // Stage 9: the room code and the other players' badges go here.
  const room = W.el('div', 'room-slot');

  bar.append(
    brand, W.el('span', 'topbar-sep'),
    W.group('topbar-group', [play, stop]), mode.el, pos, tempo.el, views,
    W.el('span', 'topbar-spacer'),
    W.group('topbar-group', [undo, redo]), engineNote, load, meter.el,
    W.group('topbar-group out-group', [volume.el, mute]), room,
  );

  let lastStep = -1;

  return {
    el: bar,
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @param {BarStatus} s
     * @returns {void}
     */
    update(song, ui, s) {
      W.setClass(play, 'is-on', s.playing);
      mode.update({ selected: ui.playMode });
      for (const [id, b] of toggles) {
        const on = id === 'browser' ? ui.browserOpen : id === 'instrument' ? ui.instOpen : ui.panes.includes(id);
        W.setClass(b, 'is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      engineNote.hidden = s.engine !== 'failed';
      engineNote.title = s.engineError ? 'The sound engine could not start: ' + s.engineError : '';
      undo.disabled = !s.canUndo;
      redo.disabled = !s.canRedo;
      tempo.update({ value: song.bpm, active: ui.activeKey === 'song|bpm' });
      volume.update({ value: s.volume, active: ui.activeKey === 'local|volume' });
      const muted = s.muted || s.mutedByAddress;
      W.setClass(mute, 'is-lit', muted);
      mute.disabled = s.mutedByAddress;
      const label = s.mutedByAddress ? 'Muted by the address (?mute=1)' : muted ? 'Unmute your speakers' : 'Mute your speakers';
      mute.title = label;
      mute.setAttribute('aria-label', label);
      const path = /** @type {SVGPathElement} */ (mute.querySelector('path'));
      const want = muted ? SPEAKER_OFF : SPEAKER;
      if (path.getAttribute('d') !== want) path.setAttribute('d', want);
    },
    /**
     * @param {import('../engine/messages.js').Meter} m
     * @param {number} now
     * @param {number} fromStep   where play starts (shown while stopped)
     * @returns {void}
     */
    meter(m, now, fromStep) {
      meter.update({ peaks: m.master, now });
      W.setText(voicesText, String(m.voices));
      W.setText(loadText, Math.round(m.load * 100) + '%');
      // The sound thread keeps time even when stopped (so clips can start on a bar); the position
      // shown is the song's only while playing.
      const step = Math.max(0, Math.floor(m.playing ? (m.step || 0) : fromStep));
      if (step !== lastStep) {
        lastStep = step;
        W.setText(posText, String(Math.floor(step / STEPS_PER_BAR) + 1).padStart(3, '0') + '.' + (Math.floor(step / 4) % 4 + 1) + '.' + (step % 4 + 1));
      }
    },
  };
}
