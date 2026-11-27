// Named places for what later stages build, each showing a calm empty state until then. When a
// stage lands, its view replaces the matching function here (the workspace and the instrument
// panel only call these by name).

import * as W from './widgets/index.js';

/**
 * An empty state: a title and a line saying what will be here.
 * @param {string} title
 * @param {string} text
 * @returns {HTMLElement}
 */
export function emptyState(title, text) {
  const box = W.el('div', 'empty-state');
  box.append(W.el('p', 'empty-title', title), W.el('p', 'empty-text', text));
  return box;
}

/** What each docked pane will hold. The next task fills them. */
export const PANE_PLACES = {
  playlist: { title: 'Playlist', text: 'The song over time: pattern numbers at the side, a row per track, pattern blocks painted on the bars.' },
  sequencer: { title: 'Sequencer', text: 'A row per track for the chosen pattern number: drum tracks open into 16 steps per pad, synth tracks show their notes and open the piano roll.' },
  pianoroll: { title: 'Piano roll', text: 'The notes of one pattern, with a velocity lane underneath.' },
  clips: { title: 'Clips', text: 'For jamming: pattern numbers down, tracks across, press one to start it in time with the rest.' },
  mixer: { title: 'Mixer', text: 'A strip per track and the master: fader, pan, mute, solo, meter, and the chosen strip’s effects.' },
};

/**
 * The drum machine panel (stage 5). Until then, an empty state.
 * @returns {{el: HTMLElement, update: () => void}}
 */
export function createDrumPanel() {
  const el = emptyState('Drum machine', 'The pads, their sounds and the kit presets arrive with stage 5. The track is ready: it already has its place in the song.');
  el.classList.add('drum-panel');
  return { el, update() {} };
}

/**
 * The effects rack of a track (stage 4). Until then, a slim empty panel under the instrument.
 * @returns {{el: HTMLElement, update: () => void}}
 */
export function createEffectsRack() {
  const panel = W.createPanel({ title: 'Effects', className: 'sec sec-fx' });
  panel.body.append(W.el('p', 'empty-note', 'Distortion, filter, EQ, delay, reverb and pumping, per track and on the master. Comes with stage 4.'));
  return { el: panel.el, update() {} };
}
