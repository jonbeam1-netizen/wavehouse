// The drum panel: the instrument window of a drum track, built from Defs.drums. A grid of pads
// (click one to hear it and pick it; it lights up when it is hit, by the keys, a click or the
// pattern playing), the picked pad's own controls in named groups, the kit params, and the kit
// list (the same list as under "Drum kits" in the Browser: click loads, drag makes a new drum track).
//
// The picked pad:
//   Drum       which drum the pad plays (any pad can play any of the drums),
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
import { padLabel, padTypeOf } from '../song/song.js';
import { ACTION_PAD_PLAY, ACTION_PAD_TOOL, ACTION_PAD_RENAME } from '../input/actions.js';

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
    b.append(W.el('span', 'pad-num', String(i + 1)), name, mark);
    grid.append(b);
    return { b, name, mark };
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
    b.title = title;
  }
  const nameBox = /** @type {HTMLInputElement} */ (W.el('input', 'text-field pad-rename'));
  nameBox.type = 'text';
  nameBox.maxLength = 24;
  nameBox.dataset.change = ACTION_PAD_RENAME;
  nameBox.setAttribute('aria-label', 'Pad name');
  nameBox.hidden = true;
  const typeSlot = W.el('span', 'pad-type-slot');
  const padSound = W.createPanel({ title: 'Pad', tools: [nameBox, typeSlot, rename, copy, swap], className: 'sec sec-padsound' });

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
      const w = def.kind === 'toggle' ? W.createToggle({ def, scope: '', look: 'pill' })
        : def.kind === 'choice' ? W.createChoice({ def, scope: '', list: true, label: def.name })
          : W.createKnob({ def, scope: '', size: 'sm' });
      controls.push({ def, leaf: leafOf(def), w, kind: def.kind });
      used.add(def);
      return w.el;
    };
    const box = W.el('div', 'sub-groups pad-groups');
    for (const g of GROUPS) {
      const defsIn = g.leaves.map((l) => mine.find((d) => leafOf(d) === l)).filter(Boolean);
      if (!defsIn.length) continue;
      const sub = W.el('div', 'sub-group');
      const cap = W.el('span', 'sub-cap', g.caption);
      if (g.hint) cap.title = g.hint;
      const row = W.el('div', 'sub-items');
      row.append(...defsIn.map(make));
      sub.append(cap, row);
      box.append(sub);
    }
    // The drum type sits in the panel's head; anything the groups do not name goes at the end.
    const typeDef = mine.find((d) => leafOf(d) === 'type');
    let type = null;
    if (typeDef) {
      type = W.createChoice({ def: typeDef, scope: '', list: true, width: '6.4rem' });
      type.el.classList.add('pad-type');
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
     * @returns {void}
     */
    update(t, ui) {
      rescope(t.id);
      const su = ui.synthUi || { padPick: '', padRename: -1 };
      const picked = ui.pad[t.id] || 0;
      const picking = su.padPick === 'copy' || su.padPick === 'swap';
      padButtons.forEach((p, i) => {
        const label = padLabel(t, defs, i);
        W.setText(p.name, label);
        W.setClass(p.b, 'is-picked', i === picked);
        W.setClass(p.b, 'is-target', picking && i !== picked);
        const group = Math.round(t.params[pads[i].id + '.group'] || 0);
        const cuts = Math.round(t.params[pads[i].id + '.cuts'] || 0);
        // A small mark for the choke groups, so the pads that silence each other show at a glance.
        W.setText(p.mark, (group ? 'G' + group : '') + (group && cuts ? ' ' : '') + (cuts ? '✂' + cuts : ''));
        p.b.title = picking && i !== picked
          ? (su.padPick === 'copy' ? 'Copy onto ' : 'Swap with ') + label
          : label + ': click to hear it and to show its sound' + (group ? ' · in choke group ' + group : '') + (cuts ? ' · cuts group ' + cuts : '');
      });
      W.setText(pickNote, picking ? (su.padPick === 'copy' ? 'Click the pad to copy onto' : 'Click the pad to swap with') + ' · Esc calls it off' : '');
      W.setClass(padPanel.el, 'is-picking', picking);
      W.setClass(copy, 'is-on', su.padPick === 'copy');
      W.setClass(swap, 'is-on', su.padPick === 'swap');
      padSound.update({ title: 'Pad ' + (picked + 1) + ' · ' + padLabel(t, defs, picked) });
      // The name box, in place of the type choice while the pad is being renamed.
      const renaming = su.padRename === picked;
      nameBox.hidden = !renaming;
      nameBox.dataset.pad = String(picked);
      if (renaming && renamingShown !== picked) {
        const own = t.padNames && pads[picked] ? t.padNames[pads[picked].id] : '';
        nameBox.value = own || '';
        nameBox.placeholder = pads[padTypeOf(t, defs, picked)].name;
        queueMicrotask(() => { nameBox.focus(); nameBox.select(); });
      }
      renamingShown = renaming ? picked : -1;
      rename.dataset.pad = copy.dataset.pad = swap.dataset.pad = String(picked);
      padSets.forEach((s, i) => {
        s.el.hidden = i !== picked;
        if (s.type) s.type.el.hidden = i !== picked || renaming;
        if (i !== picked) return;
        const type = padTypeOf(t, defs, i);
        const names = labels[pads[type].id] || {};
        if (s.type) s.type.update({ value: type, open: ui.openChoice === t.id + '|' + pads[i].id + '.type' });
        for (const c of s.controls) {
          const value = t.params[c.def.id];
          if (c.kind === 'toggle') c.w.update({ value });
          else if (c.kind === 'choice') c.w.update({ value, open: ui.openChoice === t.id + '|' + c.def.id });
          else {
            // [name, what it does] for this drum type; an empty name = this drum does not use the knob.
            const lab = LABELLED.includes(c.leaf) && Array.isArray(names[c.leaf]) ? names[c.leaf] : null;
            c.w.update({
              value, active: ui.activeKey === t.id + '|' + c.def.id,
              name: lab ? (lab[0] || c.def.name) : undefined,
              hint: lab ? (lab[1] || c.def.hint || '') : undefined,
              off: !!lab && lab[0] === '',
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
      padButtons.forEach((p, i) => W.setClass(p.b, 'is-hit', now - Math.max(flash[i] || -1e9, seen[i] || -1e9) < FLASH_MS));
    },
  };
}
