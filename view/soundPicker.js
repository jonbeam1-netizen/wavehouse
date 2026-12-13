// The sound picker: which built-in sound a sampler plays, or a pad of a kit plays instead of its
// drum. A list that opens under the sound box it was opened from (fixed to the screen, at its
// usual size: the instrument window keeps it outside its scaled stage), with the sounds by group,
// each with a small picture of its wave once the sound has been made. A pad's picker also offers
// "back to the drum". A click picks (one undo step) and closes the list; Escape or a click beside it
// closes it.
//
// Stage 4: at the top, "This song's sounds": the sounds players loaded into this song (view/ownSounds.js:
// each with its name, length, size, who plays it, its mark when it is not on this PC, rename and
// remove, and how much of the song's allowance is used). At the end, "A sound from my PC…" opens the
// PC's file chooser (a file picker in a label; the input layer reports the file).

import * as W from './widgets/index.js';
import { iconSvg } from './drumIcons.js';
import { soundOutline, outlinePath, padName } from './soundBank.js';
import { padTypeName } from '../song/song.js';
import { createSongSoundList, fileButton } from './ownSounds.js';
import { ACTION_SOUND_PICK, ACTION_CANCEL } from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** The size of a small wave picture (its own units). */
const THUMB_W = 44;
const THUMB_H = 14;
/** Slices in a small wave picture. */
const THUMB_SLICES = 56;

/** What each group of data/sounds.json is called here. */
const GROUP_NAMES = Object.freeze({ Drums: 'Drum hits', 'One-shots': 'One-shots' });

/**
 * @param {{defs: Defs}} ctx
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState, anchor: DOMRect|null) => void}}
 */
export function createSoundPicker(ctx) {
  const defs = ctx.defs;
  // Item 144: the new kits' drum hits (browserOnly) are in the Browser only; this list keeps its size.
  const list = defs.sounds ? defs.sounds.list.filter((s) => !s.browserOnly) : [];
  const pop = W.el('div', 'smp-pick-pop');
  pop.hidden = true;
  const backdrop = W.el('div', 'choice-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const sheet = W.el('div', 'menu-sheet smp-pick-sheet');
  sheet.setAttribute('role', 'dialog');
  const title = W.el('p', 'menu-title');
  sheet.append(title);
  // The song's own loaded sounds first.
  const ownCap = W.el('p', 'sub-cap smp-pick-cap', 'This song’s sounds');
  const own = createSongSoundList({ defs, mode: 'picker' });
  sheet.append(ownCap, own.el);

  /** @type {Map<string, {btn: HTMLButtonElement, path: SVGPathElement, drawn: boolean}>} */
  const items = new Map();
  /** @type {string[]} */
  const groups = [];
  for (const s of list) if (!groups.includes(s.group)) groups.push(s.group);
  for (const g of groups) {
    const cap = W.el('p', 'sub-cap smp-pick-cap', Object.prototype.hasOwnProperty.call(GROUP_NAMES, g) ? /** @type {any} */ (GROUP_NAMES)[g] : g);
    const grid = W.el('div', 'smp-pick-grid');
    for (const s of list.filter((x) => x.group === g)) {
      const btn = /** @type {HTMLButtonElement} */ (W.el('button', 'smp-pick-item'));
      btn.type = 'button';
      btn.dataset.action = ACTION_SOUND_PICK;
      btn.dataset.id = s.id;
      const thumb = W.svg('svg', { class: 'smp-thumb', viewBox: '0 0 ' + THUMB_W + ' ' + THUMB_H, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
      const path = /** @type {SVGPathElement} */ (/** @type {unknown} */ (W.svg('path', { d: 'M0 ' + THUMB_H / 2 + 'H' + THUMB_W })));
      thumb.append(path);
      btn.append(thumb, W.el('span', 'smp-pick-name', s.name));
      btn.dataset.hint = s.name + ': click to use it';
      grid.append(btn);
      items.set(s.id, { btn, path, drawn: false });
    }
    sheet.append(cap, grid);
  }
  const rule = W.el('div', 'menu-rule');
  const drum = /** @type {HTMLButtonElement} */ (W.el('button', 'menu-item smp-pick-drum'));
  drum.type = 'button';
  drum.dataset.action = ACTION_SOUND_PICK;
  drum.dataset.id = '';
  const drumIcon = iconSvg('kick');
  const drumText = W.el('span', '', 'Back to its drum');
  drum.append(drumIcon, drumText);
  const mine = fileButton('menu-item smp-pick-own', 'A sound from my PC…', 'Load a sound file of your own (WAV, MP3, OGG, FLAC; at most ' + defs.limits.maxSoundSeconds + ' seconds) and use it here.');
  mine.el.prepend(iconSvg('file'));
  sheet.append(rule, drum, mine.el);
  pop.append(backdrop, sheet);

  /** The thing the open list is for, so it is placed and filled once per opening. */
  let openFor = '';

  return {
    el: pop,
    update(song, ui, anchor) {
      const m = ui.soundMenu;
      const t = m ? song.tracks[m.trackId] : null;
      const open = !!m && !!t && !!anchor;
      pop.hidden = !open;
      if (!open || !m || !t || !anchor) { openFor = ''; return; }
      const forPad = t.kind === 'drums' && m.pad >= 0;
      const padDef = forPad ? defs.drums.pads[m.pad] : null;
      const ref = forPad ? (padDef && t.padSounds ? t.padSounds[padDef.id] || null : null) : t.sound;
      const current = ref && ref.kind === 'builtin' ? ref.id : '';
      const target = { track: t.id, pad: String(forPad ? m.pad : -1), current: ref && ref.kind === 'file' ? ref.id : '' };
      own.update(song, ui, target);
      mine.target(target.track, target.pad);
      W.setText(title, forPad ? 'Pad ' + (m.pad + 1) + ' · ' + padName(t, defs, m.pad) + ': what it plays' : t.name + ': its sound');
      for (const [id, it] of items) {
        it.btn.dataset.track = t.id;
        it.btn.dataset.pad = String(forPad ? m.pad : -1);
        W.setClass(it.btn, 'is-current', id === current);
        it.btn.setAttribute('aria-pressed', id === current ? 'true' : 'false');
        // The small picture, once the sound has been made (appSampler.js fetches them all when the list opens).
        const got = ui.sounds[id];
        if (got && !it.drawn) {
          it.path.setAttribute('d', outlinePath(soundOutline(got.channels, THUMB_SLICES), THUMB_W, THUMB_H));
          it.drawn = true;
        }
        W.setClass(it.btn, 'has-thumb', it.drawn);
      }
      drum.hidden = !forPad;
      drum.dataset.track = t.id;
      drum.dataset.pad = String(forPad ? m.pad : -1);
      W.setClass(drum, 'is-current', forPad && !current);
      if (forPad && padDef) W.setText(drumText, current ? 'Back to its drum (' + padTypeName(t, defs, m.pad) + ')' : 'Plays its drum now');
      // Under the box it was opened from; above it when there is no room below.
      const key = t.id + '|' + m.pad;
      if (key !== openFor) {
        openFor = key;
        const box = sheet.getBoundingClientRect();
        const below = anchor.bottom + 3 + box.height <= window.innerHeight - 4;
        sheet.style.left = Math.max(4, Math.min(window.innerWidth - box.width - 4, anchor.left)) + 'px';
        sheet.style.top = (below ? anchor.bottom + 3 : Math.max(4, anchor.top - 3 - box.height)) + 'px';
      }
    },
  };
}
