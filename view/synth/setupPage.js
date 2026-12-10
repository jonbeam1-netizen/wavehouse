// The Setup page of the synth window: what is set once per sound (quality, the synth's volume,
// which envelope is the volume, how the filters are joined), the arpeggiator (item 69), this player's own habits (what a
// double-click on a knob does, whether block tools take routes along), and a short list of what
// the hands can do on any control. The habits are kept on this PC (the settings save entry) and
// are never part of the song.

import * as W from '../widgets/index.js';
import { ACTION_SETUP_SET } from '../../input/actions.js';
import { createArpSection } from '../arpSection.js';

/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../uiState.js').UiState} UiState */
/** @typedef {import('./binder.js').Binder} Binder */

/** What the hands can do, shown as a small table. */
const HABITS = [
  ['Drag', 'turn a knob (up is more); hold Shift for fine steps'],
  ['Wheel', 'nudge the control under the pointer'],
  ['Right click', 'the control’s menu: modulate with, its routes, start value, type a value, copy and paste'],
  ['Ctrl + click', 'back to the start value'],
  ['Double-click', 'your choice under Your habits: back to the start value, or type a value'],
  ['Alt + drag', 'on a knob with a route: the depth of the route you touched last'],
  ['Drag a handle', 'from a source in the band below onto a knob: a new route'],
  ['Drag the ring', 'around a knob with a route: that route’s depth'],
  ['F', 'the synth window takes the whole workspace, and back'],
];

/**
 * @param {Binder} b
 * @returns {{el: HTMLElement, update: (t: Track, ui: UiState) => void}}
 */
export function createSetupPage(b) {
  const { byId } = b;
  const root = W.el('div', 'synth-page page-setup');

  /**
   * A boxed part of the page.
   * @param {string} titleText
   * @param {string} note
   * @returns {{el: HTMLElement, body: HTMLElement}}
   */
  function part(titleText, note) {
    const el = W.el('section', 'setup-part');
    el.append(W.el('h3', 'blk-title', titleText));
    if (note) el.append(W.el('p', 'setup-note', note));
    const body = W.el('div', 'setup-body');
    el.append(body);
    return { el, body };
  }

  /**
   * A line: what it is on the left, the control on the right.
   * @param {string} label
   * @param {HTMLElement} control
   * @param {string} [note]
   * @returns {HTMLElement}
   */
  function line(label, control, note) {
    const el = W.el('div', 'setup-line');
    const text = W.el('div', 'setup-label');
    text.append(W.el('span', 'setup-name', label));
    if (note) text.append(W.el('span', 'setup-about', note));
    el.append(text, control);
    return el;
  }

  /**
   * Two or more buttons of which one is picked (a preference).
   * @param {string} key
   * @param {{value: string, label: string}[]} options
   * @returns {{el: HTMLElement, update: (value: string) => void}}
   */
  function pick(key, options) {
    const el = W.el('div', 'tabs tabs-segment setup-pick');
    const buttons = options.map((o) => {
      const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'tab', o.label));
      btn.type = 'button';
      btn.dataset.action = ACTION_SETUP_SET;
      btn.dataset.key = key;
      btn.dataset.value = o.value;
      el.append(btn);
      return btn;
    });
    return {
      el,
      update(value) {
        buttons.forEach((btn, i) => {
          const on = options[i].value === value;
          W.setClass(btn, 'is-selected', on);
          btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      },
    };
  }

  // ---- this sound ----
  const sound = part('This sound', 'Part of the song: your friends in the room hear the same.');
  const quality = byId['voice.quality'];
  const level = byId['voice.level'];
  const ampEnv = byId['voice.ampEnv'];
  const routing = byId['filters.routing'];
  if (quality) sound.body.append(line('Quality', b.choice(quality, { list: false, width: '4.4rem' }), quality.hint || 'How finely a warped oscillator is worked out. Higher is cleaner and costs more of the PC.'));
  if (level) sound.body.append(line('Volume', b.knob(level, 'md'), 'The synth’s own level, before the track’s effects and fader.'));
  if (ampEnv) sound.body.append(line('Volume envelope', b.choice(ampEnv, { list: false, width: '4.4rem' }), 'Which envelope shapes the volume of every note.'));
  if (routing) sound.body.append(line('Filters', b.choice(routing, { list: false, width: '4.4rem' }), 'Series: filter 1 runs into filter 2. Parallel: both side by side.'));

  // ---- the arpeggiator (item 69): part of the song, like the sound ----
  const arpPart = part('Arp', 'Plays the notes you hold one after another, in time with the song. Off = the notes as they are.');
  const arp = createArpSection(b.defs);
  arpPart.body.append(arp.el);

  // ---- this player's habits ----
  const mine = part('Your habits', 'Kept on this PC for every song. Not part of the song.');
  const dbl = pick('doubleClick', [{ value: 'reset', label: 'Start value' }, { value: 'type', label: 'Type a value' }]);
  const routes = pick('blockRoutes', [{ value: '1', label: 'Take them along' }, { value: '0', label: 'Leave them' }]);
  mine.body.append(
    line('Double-click on a knob', dbl.el, 'Ctrl + click always goes back to the start value; the right-click menu always offers both.'),
    line('Routes when you copy, swap or reset an oscillator or filter', routes.el, 'Also in the block’s own menu.'),
  );

  // ---- what the hands can do ----
  const hands = part('On every control', '');
  const grid = W.el('dl', 'setup-habits');
  for (const [what, does] of HABITS) grid.append(W.el('dt', '', what), W.el('dd', '', does));
  hands.body.append(grid);

  root.append(sound.el, arpPart.el, mine.el, hands.el);

  return {
    el: root,
    update(t, ui) {
      arp.update(t, ui);
      const su = ui.synthUi || { doubleClick: 'reset', blockRoutes: true };
      dbl.update(su.doubleClick === 'type' ? 'type' : 'reset');
      routes.update(su.blockRoutes === false ? '0' : '1');
    },
  };
}
