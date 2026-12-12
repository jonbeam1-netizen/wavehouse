// An effect window (items 116 and 118): one mixer slot's effect in its own floating window, like a
// plugin window. The window manager (windows.js wm.fx) says which effect each window shows, by the
// effect's id, so the window follows the effect when it moves to another slot or strip.
//
//   head      its power switch, its name, where it sits ("Mixer track 2 · Slot 3"), the slot's
//             "How much" knob, and for an effect of an older song (sound version 1) the button
//             that gives it today's sound
//   picture   a live picture that fits the effect (view/fxPictures.js): a distortion's curve with
//             its in and out levels, an EQ's or filter's response, a delay's echoes on a time line,
//             a reverb's decay, a compressor's or limiter's curve with where the sound is on it, a
//             pump's duck curve with the beat running over it, the moving sweep of a chorus,
//             flanger or phaser, a bit crusher's staircase, Band Squash's three bands. An EQ's
//             band dots can be dragged (item 118b: a registered surface, input/surfaces/eqBands.js)
//   controls  the very same controls the mixer showed under its slots (view/fxRack.js createFxBody),
//             with the same scope ('slot:<fxId>'), so knobs, automation and undo work as before
//
// The picture is drawn again only when a knob changed, or when the sound moves something on it
// (the levels from the meter, meter.fxv; the sound thread reports them only for effects whose window
// is open). With no sound flowing it is not drawn at all.

import * as W from './widgets/index.js';
import { DEFAULTS } from '../song/song.js';
import { createFxBody, LISTENERS } from './fxRack.js';
import { findSlot, slotFollowable, mixerWords, mixerColor } from './mixRoute.js';
import { createFxPicture } from './fxPictures.js';
import { ACTION_SLOT_TOOL } from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** The slot's own "how much" knob (the same as the mixer's slot list). */
const SLOT_MIX = { id: 'slotMix', name: 'How much', kind: /** @type {'number'} */ ('number'), min: 0, max: 1, default: DEFAULTS.slotMix, curve: 'lin', unit: '%' };

/**
 * @param {{defs: Defs, tuning: any}} ctx   tuning: data/tuning.json "engine"
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState, fxId: string) => void, title: (song: Song, fxId: string) => string, live: (m: any, song: Song, now: number) => void}}
 */
export function createFxWindow(ctx) {
  const defs = ctx.defs;
  const types = defs.effects.types;
  const root = W.el('div', 'fxw');
  const head = W.el('div', 'fxw-head');
  const power = W.el('span', 'fxw-power');
  const name = W.el('span', 'fxw-name');
  const where = W.el('span', 'fxw-where');
  const mixBox = W.el('span', 'fxw-mix');
  const newSound = /** @type {HTMLButtonElement} */ (W.el('button', 'fxw-new', 'Use today’s sound'));
  newSound.type = 'button';
  newSound.dataset.action = ACTION_SLOT_TOOL;
  newSound.dataset.tool = 'newSound';
  newSound.dataset.hint = 'This effect comes from an older song and keeps the sound it had then. Click to give it today’s refined sound (undo goes back).';
  head.append(power, name, where, newSound, mixBox);
  // The title bar already says where it sits: the head keeps the room for the name and the button.
  where.hidden = true;
  const picture = createFxPicture({ tuning: ctx.tuning, defs });
  const bodyBox = W.el('div', 'fxw-body');
  const empty = W.el('p', 'fxw-empty', 'This effect is no longer in a mixer slot.');
  root.append(head, picture.el, bodyBox, empty);

  /** What is built now: the effect id and type, its strip and the strips' names (its link list). */
  let key = '';
  let fxShown = '';
  let body = /** @type {ReturnType<typeof createFxBody>|null} */ (null);
  let powerCtl = /** @type {any} */ (null);
  let mixCtl = /** @type {any} */ (null);
  let whereText = '';

  /**
   * The link choice of a pump or compressor in a slot of mixer track n (as the mixer's slot list).
   * @param {Song} song
   * @param {string} type
   * @param {number} n
   * @returns {import('./fxRack.js').LinkChoice|null}
   */
  function linkFor(song, type, n) {
    const listener = /** @type {any} */ (LISTENERS)[type];
    if (!listener) return null;
    const others = slotFollowable(song, n);
    return {
      label: listener.label,
      choices: [listener.ownSlot, ...others.map((o) => mixerWords(song, o))],
      index: (f) => Math.max(0, others.indexOf(Number(f.link)) + 1),
      note: (f) => (f.link ? 'It hears mixer track ' + mixerWords(song, Number(f.link)) + ' after that track’s slots, before its fader, mute and solo. A muted track still triggers it.' : ''),
    };
  }

  /**
   * Where an effect sits, in words.
   * @param {Song} song
   * @param {number} n
   * @param {number} s
   * @returns {string}
   */
  function placeWords(song, n, s) {
    return (n === 0 ? 'Master' : 'Mixer track ' + mixerWords(song, n)) + ' · Slot ' + (s + 1);
  }

  return {
    el: root,
    /** Item 118b: the EQ picture's band dots can be dragged (input/surfaces/eqBands.js). */
    surfaces: [{ name: 'eqBands', element: picture.canvas, hit: picture.hit }],
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @param {string} fxId
     */
    update(song, ui, fxId) {
      const at = fxId ? findSlot(song, fxId) : null;
      const fx = at ? at.fx : null;
      empty.hidden = !!fx;
      head.hidden = !fx;
      picture.el.hidden = !fx;
      bodyBox.hidden = !fx;
      if (!fx || !at) { if (key) { key = ''; body = null; bodyBox.replaceChildren(); } return; }
      const n = at.mixer;
      const type = types[fx.type];
      const scope = 'slot:' + fx.id;
      const linkNames = /** @type {any} */ (LISTENERS)[fx.type] ? song.mixer.map((x) => x.name).join('|') : '';
      const k = fx.id + ':' + fx.type + '#' + n + '#' + linkNames;
      if (k !== key) {
        key = k;
        fxShown = fx.id;
        body = createFxBody(defs, fx, scope, linkFor(song, fx.type, n), { noPicture: true });
        // A right click on its controls opens the control menu ("Automate"; item 58).
        body.el.dataset.controlMenu = 'desk';
        bodyBox.replaceChildren(body.el);
        powerCtl = W.createToggle({ def: { id: 'on', name: (type ? type.name : fx.type) + ' on', kind: 'toggle', min: 0, max: 1 }, scope, look: 'power' });
        power.replaceChildren(powerCtl.el);
        mixCtl = W.createKnob({ def: SLOT_MIX, scope, size: 'sm', label: 'How much' });
        mixCtl.el.classList.add('slot-knob');
        mixCtl.el.dataset.hint = 'How much of this effect is heard (0 = as if it were off). On top of its own Mix knob.';
        mixBox.replaceChildren(mixCtl.el);
        picture.setType(fx.type);
      }
      W.setText(name, type ? type.name : fx.type);
      const wt = placeWords(song, n, at.slot);
      if (wt !== whereText) { whereText = wt; W.setText(where, wt); }
      root.style.setProperty('--strip-color', mixerColor(song, n));
      newSound.dataset.mixer = String(n);
      newSound.dataset.slot = String(at.slot);
      // Only an effect type that has sound versions, at version 1 (an older song's).
      newSound.hidden = !(type && type.byId.gen && fx.params.gen !== undefined && fx.params.gen < 2);
      powerCtl.update({ value: fx.on ? 1 : 0 });
      mixCtl.update({ value: fx.mix, active: ui.activeKey === scope + '|slotMix', off: !fx.on });
      W.setClass(root, 'is-off', !fx.on);
      if (body) body.update(fx, ui);
      picture.update(fx, song);
    },
    /**
     * The words after the window's name in its title bar.
     * @param {Song} song
     * @param {string} fxId
     * @returns {string}
     */
    title(song, fxId) {
      const at = fxId ? findSlot(song, fxId) : null;
      if (!at || !at.fx) return '';
      const type = types[at.fx.type];
      return placeWords(song, at.mixer, at.slot) + ' · ' + (type ? type.name : at.fx.type);
    },
    /**
     * The meters, at screen rate: the picture's live parts and the gain-reduction meters.
     * @param {any} m
     * @param {Song} song
     * @param {number} now
     */
    live(m, song, now) {
      if (!fxShown || !body) return;
      const gr = m.gr || {};
      if (body.meter) body.meter(typeof gr[fxShown] === 'number' ? gr[fxShown] : 1, now);
      if (body.bands) body.bands(m.bands ? m.bands[fxShown] : undefined, now);
      const lv = m.fxv ? m.fxv[fxShown] : undefined;
      picture.live({
        inPeak: lv ? lv[0] : 0,
        outPeak: lv ? lv[1] : 0,
        gr: typeof gr[fxShown] === 'number' ? gr[fxShown] : 1,
        bands: m.bands ? m.bands[fxShown] : undefined,
        step: typeof m.step === 'number' ? m.step : 0,
        playing: !!m.playing,
        bpm: song.bpm,
      }, now);
    },
  };
}
