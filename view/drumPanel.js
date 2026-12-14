// The drum panel: the instrument window of a drum track, built from Defs.drums. A grid of pads
// (click one to hear it and pick it; it lights up when it is hit, by the keys, a click or the
// pattern playing; each shows the symbol of its drum, view/drumIcons.js, the same as on its rows in
// the sequencer and the piano roll), the picked pad's own controls in named groups, the kit params,
// and the kit list (the same list as under "Drum kits" in the Browser: click loads, drag makes a new
// drum track).
//
// The picked pad:
//   Plays      its drum, or a built-in sound of the sound bank instead (stage 3b), or a sound a
//              player loaded (stage 4): the sound box opens the sound picker (view/soundPicker.js,
//              with this song's sounds and "back to its drum"), the arrows step through the sounds,
//              "From my PC…" loads a file for this pad (a file from the PC can also be dropped on a
//              pad or on this line). A pad on a sound is marked on the grid (the sound symbol and its
//              name), and its Character knobs are dimmed: they shape a drum, not a sound. A pad whose
//              loaded sound is not on this PC carries the "no sound here" mark (on its way: how far)
//   Drum       which drum the pad plays (any pad can play any of the drums): the box next to the
//              pad's name opens the Drum picker (item 146, view/drumPicker.js: by kind of sound and
//              style, with a search); its arrows (and the wheel over it) step through the drums of
//              the kind the pad plays, in the picker's order,
//   Sound      level, pan, tune, decay,
//   Character  the three knobs every drum reads its own way; their names and tooltips follow the
//              pad's drum type (data/drumParams.json "padLabels"); one a drum ignores is dimmed,
//   Shape      drive and the pitch sweep,
//   Velocity   how much a softer hit changes pitch, length and tone,
//   Choke      the group the pad is in, the group it cuts, and whether it cuts itself,
//   and the pad tools: rename it, copy it onto another pad, swap it with another pad (click the
//   tool, then the other pad; Escape calls it off).

import * as W from './widgets/index.js';
import { createSoundList } from './soundList.js';
import { padTypeOf, padTypeName, soundLabel } from '../song/song.js';
import { iconSvg, setIcon, padIcon } from './drumIcons.js';
import { padName, padSoundOf } from './soundBank.js';
import { soundMark, fixOf, createMark, fileButton, takesFile, createNoteLine, noteFor } from './ownSounds.js';
import { ACTION_PAD_PLAY, ACTION_PAD_TOOL, ACTION_PAD_RENAME, ACTION_SOUND_MENU, ACTION_SOUND_PICK, ACTION_DRUM_PICK_OPEN, ACTION_DRUM_PICK_STEP } from '../input/actions.js';
import { feel } from '../feel.js';

/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** How long a pad stays lit after a hit (ms). */
const FLASH_MS = 160;

/** The pad's groups: a caption and the params in it (the part of the id after the pad). */
const GROUPS = [
  { caption: 'Sound', leaves: ['level', 'pan', 'tune', 'decay'], hint: '' },
  { caption: 'Character', leaves: ['tone', 'snap', 'color'], hint: 'These three do something different on every kind of drum; their names say what.' },
  { caption: 'Shape', leaves: ['drive', 'sweep', 'sweepTime'], hint: '' },
  { caption: 'Velocity', leaves: ['velPitch', 'velDecay', 'velTone'], hint: 'What a softer hit changes, besides being quieter. A full hit always sounds as the knobs say.' },
  { caption: 'Choke', leaves: ['group', 'cuts', 'selfCut'], hint: 'Which pads silence each other. A pad is silenced by any other pad that cuts the group it is in.' },
];
/** Knobs a pad that plays a sound of the bank does not use (they shape a drum): drawn dim then. */
const SOUND_IGNORES = ['tone', 'snap', 'color', 'sweep', 'sweepTime', 'velTone'];
/** Knobs whose name follows the pad's drum type. */
const LABELLED = ['tone', 'snap', 'color', 'sweep'];

/**
 * @param {{defs: Defs}} ctx
 */
export function createDrumPanel(ctx) {
  const defs = ctx.defs;
  const pads = defs.drums.pads;
  const padIds = new Set(pads.map((p) => p.id));
  const labels = defs.drums.labels || {};
  const root = W.el('div', 'drum-panel');

  // ---- pads ----
  const pickNote = W.el('span', 'panel-hint pad-pick-note');
  const padPanel = W.createPanel({ title: 'Pads', tools: [pickNote], className: 'sec sec-pads' });
  const grid = W.el('div', 'pad-grid');
  const padButtons = pads.map((p, i) => {
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'pad'));
    b.type = 'button';
    b.dataset.action = ACTION_PAD_PLAY;
    b.dataset.pad = String(i);
    const name = W.el('span', 'pad-name', p.name);
    const mark = W.el('span', 'pad-mark');
    const icon = iconSvg(p.id, 'pad-icon');
    // A loaded sound this PC does not have (or one on its way).
    const own = createMark('pad-own-mark');
    b.append(W.el('span', 'pad-num', String(i + 1)), icon, name, mark, own.el);
    grid.append(b);
    return { b, name, mark, icon, own };
  });
  padPanel.body.append(grid);

  // ---- the picked pad: one set of controls per pad, only the picked one shown ----
  const rename = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn', 'Rename'));
  const copy = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn', 'Copy to…'));
  const swap = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn', 'Swap with…'));
  for (const [b, tool, title] of /** @type {[HTMLButtonElement, string, string][]} */ ([
    [rename, 'rename', 'Give this pad a name of its own (leave it empty for the name of its drum)'],
    [copy, 'copy', 'Copy this pad’s whole sound onto another pad: click this, then the other pad'],
    [swap, 'swap', 'Swap this pad’s sound with another pad’s: click this, then the other pad. The notes stay on their rows.'],
  ])) {
    b.type = 'button';
    b.dataset.action = ACTION_PAD_TOOL;
    b.dataset.tool = tool;
    b.dataset.hint = title;
  }
  const nameBox = /** @type {HTMLInputElement} */ (W.el('input', 'text-field pad-rename'));
  nameBox.type = 'text';
  nameBox.maxLength = 24;
  nameBox.dataset.change = ACTION_PAD_RENAME;
  nameBox.setAttribute('aria-label', 'Pad name');
  nameBox.hidden = true;
  const typeSlot = W.el('span', 'pad-type-slot');
  const padSound = W.createPanel({ title: 'Pad', tools: [nameBox, typeSlot, rename, copy, swap], className: 'sec sec-padsound' });

  // What the picked pad plays: its drum, or a built-in sound (the sound picker opens under the box).
  const playsIcon = iconSvg('kick', 'pad-plays-icon');
  const playsPrev = /** @type {HTMLButtonElement} */ (W.el('button', 'choice-step', '‹'));
  const playsNext = /** @type {HTMLButtonElement} */ (W.el('button', 'choice-step', '›'));
  const playsName = /** @type {HTMLButtonElement} */ (W.el('button', 'choice-name pad-plays-name'));
  const playsText = W.el('span', 'choice-name-text');
  playsName.append(playsText, W.el('span', 'choice-caret'));
  playsName.type = 'button';
  playsName.dataset.action = ACTION_SOUND_MENU;
  playsName.dataset.soundAnchor = '1';
  playsName.dataset.hint = 'What this pad plays: its drum, a built-in sound, or a sound loaded into this song. Click for the list.';
  for (const [btn, dir, say] of /** @type {[HTMLButtonElement, string, string][]} */ ([[playsPrev, '-1', 'The previous sound'], [playsNext, '1', 'The next sound']])) {
    btn.type = 'button';
    btn.dataset.action = ACTION_SOUND_PICK;
    btn.dataset.dir = dir;
    btn.dataset.hint = say + ' for this pad (one undo step)';
    btn.setAttribute('aria-label', say);
  }
  const playsBox = W.el('div', 'choice-box pad-plays-box');
  playsBox.append(playsPrev, playsName, playsNext);
  const playsNote = W.el('span', 'panel-hint pad-plays-note');
  const playsMark = createMark('pad-plays-mark', true, true);
  const playsFile = fileButton('pill-btn pad-own-file', 'From my PC…', 'Load a sound file of your own for this pad (WAV, MP3, OGG, FLAC; at most ' + defs.limits.maxSoundSeconds + ' seconds). You can also drop a file from your PC on a pad.');
  // The button that fixes a missing sound where one exists (take sounds from friends; fetch again).
  const playsFix = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn own-fix pad-own-fix'));
  playsFix.type = 'button';
  playsFix.hidden = true;
  const plays = W.el('div', 'pad-plays');
  plays.append(playsIcon, W.el('span', 'sub-cap', 'Plays'), playsBox, playsMark.el, playsFile.el, playsNote, playsFix);
  // Reading a file, a refusal sentence or a quiet note about the last load for this kit.
  const loadNote = createNoteLine('pad-load-note');
  padSound.body.append(plays, loadNote.el);

  /**
   * @typedef {Object} PadSet
   * @property {HTMLElement} el
   * @property {{def: any, leaf: string, w: any, kind: string}[]} controls
   * @property {any} type   the drum type choice (in the panel head), or null
   */
  /** @type {PadSet[]} */
  const padSets = pads.map((p) => {
    const mine = defs.drums.params.filter((d) => d.group === p.id);
    const leafOf = (/** @type {any} */ d) => d.id.slice(p.id.length + 1);
    /** @type {{def: any, leaf: string, w: any, kind: string}[]} */
    const controls = [];
    const used = new Set();
    /** @param {any} def @returns {HTMLElement} */
    const make = (def) => {
      // A knob named after what it does on the drum type is as wide as its longest name (item 51).
      const leaf = leafOf(def);
      const names = LABELLED.includes(leaf) ? [def.name, ...Object.values(labels).map((x) => (Array.isArray(x[leaf]) ? String(x[leaf][0] || '') : '')).filter(Boolean)] : undefined;
      const w = def.kind === 'toggle' ? W.createToggle({ def, scope: '', look: 'pill' })
        : def.kind === 'choice' ? W.createChoice({ def, scope: '', list: true, label: def.name })
          : W.createKnob({ def, scope: '', size: 'sm', names });
      controls.push({ def, leaf: leafOf(def), w, kind: def.kind });
      used.add(def);
      return w.el;
    };
    const box = W.el('div', 'sub-groups pad-groups');
    for (const g of GROUPS) {
      const defsIn = g.leaves.map((l) => mine.find((d) => leafOf(d) === l)).filter(Boolean);
      if (!defsIn.length) continue;
      const sub = W.el('div', 'sub-group' + (g.caption === 'Character' ? ' pad-character' : ''));
      const cap = W.el('span', 'sub-cap', g.caption);
      if (g.hint) cap.dataset.hint = g.hint;
      const row = W.el('div', 'sub-items');
      row.append(...defsIn.map(make));
      sub.append(cap, row);
      box.append(sub);
    }
    // The drum type sits in the panel's head; anything the groups do not name goes at the end.
    const typeDef = mine.find((d) => leafOf(d) === 'type');
    let type = null;
    if (typeDef) {
      // Item 146: no drop list (280 drums do not fit one): the name opens the Drum picker, the arrows
      // and the wheel step through the pad's kind of sound (appDrumPick.js). Their track is set in update.
      type = W.createChoice({ def: typeDef, scope: '', list: false, width: '6.4rem', fit: false });
      type.el.classList.add('pad-type');
      const tname = /** @type {HTMLElement} */ (type.el.querySelector('.choice-name'));
      tname.dataset.action = ACTION_DRUM_PICK_OPEN;
      tname.dataset.pad = 'picked';
      tname.dataset.drumAnchor = '1';
      tname.dataset.hint = 'The drum this pad plays. Click for the Drum picker: every drum by kind of sound and style, with a search.';
      tname.setAttribute('aria-haspopup', 'dialog');
      tname.append(W.el('span', 'choice-caret'));
      for (const step of type.el.querySelectorAll('.choice-step')) {
        const b = /** @type {HTMLElement} */ (step);
        const dir = b.dataset.choiceStep === '-1' ? '-1' : '1';
        delete b.dataset.choiceStep;
        b.dataset.action = ACTION_DRUM_PICK_STEP;
        b.dataset.dir = dir;
        b.dataset.pad = 'picked';
        b.dataset.hint = (dir === '-1' ? 'The drum before this one' : 'The next drum') + ' of the same kind (one undo step)';
      }
      // The wheel over the box steps the same way (up: the next drum, as on the other lists' boxes).
      type.el.dataset.wheelAction = ACTION_DRUM_PICK_STEP;
      type.el.dataset.wheelFlip = '1';
      type.el.dataset.pad = 'picked';
      used.add(typeDef);
      typeSlot.append(type.el);
    }
    const rest = mine.filter((d) => !used.has(d));
    if (rest.length) {
      const sub = W.el('div', 'sub-group');
      const row = W.el('div', 'sub-items');
      row.append(...rest.map(make));
      sub.append(W.el('span', 'sub-cap', 'More'), row);
      box.append(sub);
    }
    padSound.body.append(box);
    return { el: box, controls, type };
  });

  // ---- the kit's own params ----
  const kitPanel = W.createPanel({ title: 'Kit', className: 'sec sec-kit' });
  const kitKnobs = defs.drums.params.filter((d) => !padIds.has(d.group)).map((def) => ({ def, w: W.createKnob({ def, scope: '', size: 'md' }) }));
  const kitGrid = W.group('knob-grid', kitKnobs.map((k) => k.w.el));
  kitGrid.style.setProperty('--cols', String(Math.max(1, kitKnobs.length)));
  kitPanel.body.append(kitGrid);

  // ---- kits ----
  const kitsPanel = W.createPanel({ title: 'Kits', className: 'sec sec-kits' });
  const kits = createSoundList({ presets: defs.presets.drums, layout: 'grid', kinds: false });
  kitsPanel.body.append(kits.el);

  const gridWrap = W.el('div', 'synth-grid drum-grid');
  gridWrap.append(padPanel.el, padSound.el, kitPanel.el, kitsPanel.el);
  root.append(gridWrap);

  let scope = '';
  /** Where the playing pattern was at the last meter (ticks), and when each pad was last hit by it. */
  let lastTick = -1;
  /** @type {Object<number, number>} */
  const seen = {};
  /** The pad the name box was last opened for (so it is filled and focused once). */
  let renamingShown = -1;

  /**
   * Points every knob at this track (their data-scope).
   * @param {string} trackId
   * @returns {void}
   */
  function rescope(trackId) {
    if (trackId === scope) return;
    for (const node of root.querySelectorAll('[data-scope]')) {
      const d = /** @type {HTMLElement} */ (node).dataset;
      if (d.scope === scope) d.scope = trackId;
    }
    scope = trackId;
  }

  return {
    el: root,
    /**
     * @param {Track} t
     * @param {UiState} ui
     * @param {import('../song/song.js').Song} [song]   for the names of loaded sounds
     * @returns {void}
     */
    update(t, ui, song) {
      rescope(t.id);
      const su = ui.synthUi || { padPick: '', padRename: -1 };
      const picked = ui.pad[t.id] || 0;
      const picking = su.padPick === 'copy' || su.padPick === 'swap';
      padButtons.forEach((p, i) => {
        const label = padName(t, defs, i, song);
        W.setText(p.name, label);
        setIcon(p.icon, padIcon(t, defs, i));
        // A pad that plays a sound of the bank is marked; one whose loaded sound is not here too.
        W.setClass(p.b, 'has-sound', !!padSoundOf(t, defs, i));
        const own = soundMark(ui, padSoundOf(t, defs, i));
        p.own.set(own);
        W.setClass(p.b, 'is-missing', !!own && own.kind === 'missing');
        W.setClass(p.b, 'is-coming', !!own && own.kind === 'coming');
        W.setClass(p.b, 'is-reading', ui.ownSounds.busy === 'pad:' + t.id + ':' + i);
        takesFile(p.b, 'pad:' + t.id + ':' + i, t.id, String(i));
        W.setClass(p.b, 'is-file-over', ui.fileHover === 'pad:' + t.id + ':' + i);
        W.setClass(p.b, 'is-picked', i === picked);
        W.setClass(p.b, 'is-target', picking && i !== picked);
        const group = Math.round(t.params[pads[i].id + '.group'] || 0);
        const cuts = Math.round(t.params[pads[i].id + '.cuts'] || 0);
        // A small mark for the choke groups, so the pads that silence each other show at a glance.
        W.setText(p.mark, (group ? 'G' + group : '') + (group && cuts ? ' ' : '') + (cuts ? '✂' + cuts : ''));
        p.b.dataset.hint = picking && i !== picked
          ? (su.padPick === 'copy' ? 'Copy onto ' : 'Swap with ') + label
          : label + ': click to hear it and to show its sound' + (own ? ' · ' + own.text : padSoundOf(t, defs, i) ? ' · plays a sound instead of its drum' : '') + (group ? ' · in choke group ' + group : '') + (cuts ? ' · cuts group ' + cuts : '');
      });
      W.setText(pickNote, picking ? (su.padPick === 'copy' ? 'Click the pad to copy onto' : 'Click the pad to swap with') + ' · Esc calls it off' : '');
      W.setClass(padPanel.el, 'is-picking', picking);
      W.setClass(copy, 'is-on', su.padPick === 'copy');
      W.setClass(swap, 'is-on', su.padPick === 'swap');
      padSound.update({ title: 'Pad ' + (picked + 1) + ' · ' + padName(t, defs, picked, song) });
      // What it plays: its drum, or a sound of the bank (then its Character knobs do nothing).
      const ref = padSoundOf(t, defs, picked);
      const drumName = padTypeName(t, defs, picked);
      W.setText(playsText, ref ? soundLabel(defs, ref, song) : 'Its drum: ' + drumName);
      setIcon(playsIcon, padIcon(t, defs, picked));
      W.setClass(plays, 'has-sound', !!ref);
      // A loaded sound that is not here: the sentence why (and the button that fixes it, where one exists).
      const own = soundMark(ui, ref);
      W.setText(playsNote, own ? own.text : ref ? (ref.kind === 'file' ? 'A loaded sound' : 'A built-in sound') + ': the dimmed knobs shape a drum and do nothing here.' : '');
      // Two lines at most (item 51): the whole sentence when pointed at.
      playsNote.dataset.hint = playsNote.textContent || '';
      W.setClass(playsNote, 'is-own-missing', !!own && own.kind === 'missing');
      playsMark.set(own);
      const fix = fixOf(own);
      playsFix.hidden = !fix;
      if (fix) {
        W.setText(playsFix, fix.text);
        playsFix.dataset.action = fix.action;
        if (fix.on) playsFix.dataset.on = fix.on; else delete playsFix.dataset.on;
      }
      playsFile.target(t.id, String(picked));
      takesFile(plays, 'plays:' + t.id, t.id, String(picked));
      W.setClass(plays, 'is-file-over', ui.fileHover === 'plays:' + t.id);
      const reading = ui.ownSounds.busy.startsWith('pad:' + t.id + ':');
      loadNote.update(reading, noteFor(ui, (place) => place.startsWith('pad:' + t.id + ':')));
      // 'picked': the pad picked when the click lands (a click right after picking a pad must not
      // reach the pad shown before).
      for (const btn of [playsPrev, playsNext, playsName]) { btn.dataset.track = t.id; btn.dataset.pad = 'picked'; }
      W.setClass(playsName, 'is-open', !!ui.soundMenu && ui.soundMenu.trackId === t.id && ui.soundMenu.pad === picked);
      // The name box, in place of the type choice while the pad is being renamed.
      const renaming = su.padRename === picked;
      nameBox.hidden = !renaming;
      nameBox.dataset.pad = String(picked);
      if (renaming && renamingShown !== picked) {
        const own = t.padNames && pads[picked] ? t.padNames[pads[picked].id] : '';
        nameBox.value = own || '';
        const sref = padSoundOf(t, defs, picked);
        nameBox.placeholder = sref ? soundLabel(defs, sref, song) : padTypeName(t, defs, picked);
        nameBox.focus();
        nameBox.select();
      }
      renamingShown = renaming ? picked : -1;
      rename.dataset.pad = copy.dataset.pad = swap.dataset.pad = String(picked);
      padSets.forEach((s, i) => {
        s.el.hidden = i !== picked;
        if (s.type) s.type.el.hidden = i !== picked || renaming;
        if (i !== picked) return;
        const type = padTypeOf(t, defs, i);
        const names = labels[(defs.drums.types || pads)[type].id] || {};
        const onSound = !!padSoundOf(t, defs, i);
        if (s.type) {
          s.type.update({ value: type, open: !!ui.drumPick && ui.drumPick.trackId === t.id && ui.drumPick.pad === i, off: onSound });
          for (const node of [s.type.el, ...s.type.el.querySelectorAll('[data-action]')]) /** @type {HTMLElement} */ (node).dataset.track = t.id;
          W.setClass(/** @type {HTMLElement} */ (s.type.el.querySelector('.choice-name')), 'is-open', !!ui.drumPick && ui.drumPick.trackId === t.id && ui.drumPick.pad === i);
        }
        W.setClass(s.el, 'is-on-sound', onSound);
        for (const c of s.controls) {
          const value = t.params[c.def.id];
          if (c.kind === 'toggle') c.w.update({ value });
          else if (c.kind === 'choice') c.w.update({ value, open: ui.openChoice === t.id + '|' + c.def.id });
          else {
            // [name, what it does] for this drum type; an empty name = this drum does not use the knob.
            // A labelled knob on a drum without names of its own shows its own name and hint again, so
            // an older drum's names ("Drop", "Click") do not stay on after a kit or drum change.
            const labelled = LABELLED.includes(c.leaf);
            const lab = labelled && Array.isArray(names[c.leaf]) ? names[c.leaf] : null;
            c.w.update({
              value, active: ui.activeKey === t.id + '|' + c.def.id,
              name: lab ? (lab[0] || c.def.name) : labelled ? c.def.name : undefined,
              hint: lab ? (lab[1] || c.def.hint || '') : labelled ? (c.def.hint || '') : undefined,
              // A knob this drum ignores, or one that shapes a drum while the pad plays a sound.
              off: (!!lab && lab[0] === '') || (onSound && SOUND_IGNORES.includes(c.leaf)),
            });
          }
        }
      });
      for (const k of kitKnobs) k.w.update({ value: t.params[k.def.id], active: ui.activeKey === t.id + '|' + k.def.id });
      const patch = ui.patch[t.id];
      kits.update(ui, patch ? patch.id : '');
    },
    /**
     * Lights the pads that were hit a moment ago: by the player (uiState.padFlash), or by the
     * pattern playing (worked out here from the song position and the pattern's notes).
     * @param {Track} t
     * @param {UiState} ui
     * @param {number} now
     * @param {{pattern: import('../song/song.js').Pattern, step: number}|null} playing
     *        the pattern of this track that is playing and the step inside it, or null
     * @returns {void}
     */
    live(t, ui, now, playing) {
      if (playing) {
        const ticks = playing.step * 24;
        const len = playing.pattern.lengthSteps * 24;
        if (lastTick >= 0) {
          for (const n of Object.values(playing.pattern.notes)) {
            const hitNow = lastTick <= ticks ? n.start > lastTick && n.start <= ticks : n.start > lastTick || n.start <= ticks;
            if (hitNow && n.start < len) seen[n.pitch - 36] = now;
          }
        }
        lastTick = ticks;
      } else lastTick = -1;
      const flash = ui.padFlash[t.id] || {};
      padButtons.forEach((p, i) => W.setClass(p.b, 'is-hit', now - Math.max(flash[i] || -1e9, seen[i] || -1e9) < feel('drumFlashMs', FLASH_MS)));
    },
  };
}
