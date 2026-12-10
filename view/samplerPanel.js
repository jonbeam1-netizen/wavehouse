// The sampler's window (the inside of an instrument window showing a sampler): one sound you shape,
// played across the keys. Built like the synth window, so the eye and the hand already know it: the
// same blocks (a head with the name, a picture, the controls under it), the same knobs, choices and
// switches from one binder (view/synth/binder.js, given the sampler's params), so every control has
// the same habits (right-click menu, type a value, Ctrl + click = start value, Shift + drag = fine,
// the hint line). Everything is on one page; a second page holds the sampler's own effects.
//
//   Sample   (large, top left) the sound box (‹ name ›, a click opens the sound picker; a mark when
//            a loaded sound is not on this PC or on its way), what the sound is, "From my PC…" (the
//            PC's file chooser; a file can also be dropped on the wave picture), the note of a load
//            (reading…, a refusal sentence, a quiet note; it lies over the top of the wave, so the
//            wave never moves for it); the wave picture with its marks
//            (view/samplerWave.js; without a sound to draw it says why, with a button that fixes it
//            where one exists); under it Play (start, end, fades, gain, normalise, one shot,
//            reverse) and Loop (kind, start, end, crossfade)
//   Pitch    (top right) the root key as a note name and on a small keyboard (click a key to set it),
//            the root key, coarse and fine as knobs, follows keys
//   Filter   (under Pitch) on / off, type, its response picture (the synth's filter maths), cutoff,
//            resonance, drive, key follow
//   the band (along the bottom) Volume envelope and Mod envelope (pictures with the delay stage;
//            the bends are dragged on the curve as on the synth), the mod envelope's amounts, the
//            LFO (its shape as a picture, speed, delay, rise, amounts), Voices
//   Effects  (second page) the sampler's own effects, then the line that says its mixer track's
//            slots come after
//
// It reads the song and the uiState and never changes them: controls and pictures ask for edits
// through the input layer. The parts that move (where each note reads the sound) come from the
// meter (meter.reads, for the watched track).

import * as W from './widgets/index.js';
import { createBinder } from './synth/binder.js';
import { filterGain } from './synth/filterMath.js';
import { lfoValueAt } from '../input/paramMath.js';
import { soundLabel } from '../song/song.js';
import { createWavePicture, WAVE_PARAMS } from './samplerWave.js';
import { noteName } from './patterns.js';
import { soundMark, fixOf, createMark, fileButton, takesFile, createNoteLine, noteFor } from './ownSounds.js';
import { ACTION_SOUND_MENU, ACTION_SOUND_PICK, ACTION_WAVE_VIEW } from '../input/actions.js';
import { createArpSection } from './arpSection.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */
/** @typedef {import('./widgets/dom.js').ParamDef} ParamDef */

/** The keys the root key strip shows: C1 to B7. */
const KEY_LOW = 24;
const KEY_HIGH = 107;
/** Which keys of an octave are black. */
const BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];
/** The rate the filter picture is worked out for. */
const PICTURE_RATE = 48000;

/** The sampler's pages, in the order of their buttons in the window's bar. */
export const SAMPLER_PAGES = [
  { id: 'sound', label: 'Sample', hint: 'Sample: the sound, its marks, pitch, filter, envelopes, LFO and voices, all on one page' },
  { id: 'fx', label: 'Effects', hint: 'Effects: the arp, then this sampler’s own effects (its mixer track’s slots come after them)' },
];

/**
 * A full-view zoom of the wave, or the player's own.
 * @param {UiState} ui
 * @param {string} trackId
 * @returns {{from: number, to: number}}
 */
function viewOf(ui, trackId) {
  const v = ui.waveView ? ui.waveView[trackId] : null;
  return v && v.to > v.from ? v : { from: 0, to: 1 };
}

/**
 * @param {{defs: Defs, lfoSyncBeats: number[], tuning?: any}} ctx
 */
export function createSamplerPanel(ctx) {
  const defs = ctx.defs;
  const sdefs = defs.sampler;
  const b = createBinder({ defs, lfoSyncBeats: ctx.lfoSyncBeats, tuning: ctx.tuning, set: { params: sdefs.params, byId: sdefs.byId, sources: [] } });
  const byId = sdefs.byId;
  const P = (/** @type {string} */ id) => /** @type {ParamDef} */ (byId[id]);
  const root = W.el('div', 'sampler-panel');
  const page = W.el('div', 'smp-page smp-page-sound');
  const fxPage = W.el('div', 'smp-page smp-page-fx');
  const fxSlot = W.el('div', 'smp-fx-slot');
  // The arpeggiator (item 69) heads the second page, so the sound page keeps its layout.
  const arpBox = W.el('section', 'smp-arp');
  const arpHead = W.el('header', 'smp-arp-head');
  arpHead.append(W.el('h3', 'blk-title', 'Arp'), W.el('span', 'smp-arp-note', 'Plays the notes you hold one after another, in time with the song.'));
  const arp = createArpSection(defs);
  arpBox.append(arpHead, arp.el);
  fxPage.append(arpBox, fxSlot);
  root.append(page, fxPage);
  /** Everything with a scope, for rescoping. */
  const scoped = [root];

  /**
   * A row of controls.
   * @param {string} cls
   * @param {(HTMLElement|null|undefined)[]} items
   * @returns {HTMLElement}
   */
  function row(cls, items) {
    const r = W.el('div', cls);
    for (const it of items) if (it) r.append(it);
    return r;
  }

  /**
   * A small named group of controls.
   * @param {string} caption
   * @param {(HTMLElement|null)[]} items
   * @param {string} [hint]
   * @param {string} [cls]
   * @returns {HTMLElement}
   */
  function named(caption, items, hint, cls) {
    const box = W.el('div', 'sub-group' + (cls ? ' ' + cls : ''));
    const cap = W.el('span', 'sub-cap', caption);
    if (hint) { cap.title = hint; cap.dataset.hint = hint; }
    const line = W.el('div', 'sub-items');
    for (const it of items) if (it) line.append(it);
    box.append(cap, line);
    return box;
  }

  /**
   * A block: its frame and its head (an optional on / off switch, the name, what goes after).
   * @param {string} id
   * @param {string} title
   * @param {{on?: ParamDef, tools?: HTMLElement[]}} [opts]
   * @returns {{el: HTMLElement, head: HTMLElement}}
   */
  function block(id, title, opts) {
    const o = opts || {};
    const el = W.el('section', 'blk smp-blk smp-blk-' + id);
    el.dataset.block = id;
    const head = W.el('header', 'blk-head');
    if (o.on) head.append(b.toggle(o.on, 'power', title + ' on'));
    head.append(W.el('h3', 'blk-title', title));
    if (o.tools) head.append(...o.tools);
    el.append(head);
    if (o.on) {
      const on = o.on;
      b.bindGroup(on.group || '', (t) => W.setClass(el, 'is-off', t.params[on.id] < 0.5));
    }
    return { el, head };
  }

  /**
   * A zone of the band (the envelopes, the LFO, the voices), in the synth band's look.
   * @param {string} id
   * @param {string} title
   * @param {string} hint
   * @returns {{el: HTMLElement, head: HTMLElement, body: HTMLElement}}
   */
  function zone(id, title, hint) {
    const el = W.el('section', 'mz smp-zone smp-zone-' + id);
    const head = W.el('header', 'mz-head');
    const name = W.el('span', 'mz-title', title);
    name.dataset.hint = hint;
    head.append(name);
    const body = W.el('div', 'mz-body');
    el.append(head, body);
    return { el, head, body };
  }

  const looping = (/** @type {Track} */ t) => Math.round(t.params['loop.mode'] || 0) > 0 && (t.params['play.oneShot'] || 0) < 0.5;

  // ================================================================ Sample
  const prev = /** @type {HTMLButtonElement} */ (W.el('button', 'choice-step', '‹'));
  const next = /** @type {HTMLButtonElement} */ (W.el('button', 'choice-step', '›'));
  const soundName = /** @type {HTMLButtonElement} */ (W.el('button', 'choice-name smp-sound-name'));
  const soundText = W.el('span', 'choice-name-text');
  soundName.append(soundText, W.el('span', 'choice-caret'));
  for (const [btn, dir, say] of /** @type {[HTMLButtonElement, string, string][]} */ ([[prev, '-1', 'The previous sound'], [next, '1', 'The next sound']])) {
    btn.type = 'button';
    btn.dataset.action = ACTION_SOUND_PICK;
    btn.dataset.dir = dir;
    btn.dataset.pad = '-1';
    btn.title = say + ' (one undo step; works while the pattern plays)';
    btn.dataset.hint = btn.title;
    btn.setAttribute('aria-label', say);
  }
  soundName.type = 'button';
  soundName.dataset.action = ACTION_SOUND_MENU;
  soundName.dataset.pad = '-1';
  soundName.dataset.soundAnchor = '1';
  soundName.title = 'Pick the sound this sampler plays';
  soundName.dataset.hint = 'The sound this sampler plays. Click for the list: this song’s loaded sounds and the built-in sounds; the arrows step through them.';
  const soundBox = W.el('div', 'choice-box smp-sound-box');
  soundBox.append(prev, soundName, next);
  // A loaded sound that is not on this PC (or on its way) is marked beside its box.
  const soundMarkEl = createMark('smp-sound-mark', true, true);
  const soundInfo = W.el('span', 'smp-sound-info');
  const ownFile = fileButton('pill-btn smp-own-file', 'From my PC…', 'Load a sound file of your own into this sampler (WAV, MP3, OGG, FLAC; at most ' + defs.limits.maxSoundSeconds + ' seconds). You can also drop a file from your PC on the wave.');
  const fit = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn smp-fit', 'Whole sound'));
  fit.type = 'button';
  fit.dataset.action = ACTION_WAVE_VIEW;
  fit.dataset.fit = '1';
  fit.title = 'Show the whole sound again (or double-click the wave). The wheel over the wave zooms in.';
  fit.dataset.hint = fit.title;
  const sample = block('sample', 'Sample', { tools: [soundBox, soundMarkEl.el, soundInfo] });
  const sampleTail = W.el('span', 'blk-tail');
  sampleTail.append(fit, ownFile.el);
  sample.head.append(sampleTail);
  // Reading a file, a refusal sentence or a quiet note about the last load, over the top of the wave.
  const loadNote = createNoteLine('smp-load-note');

  const wave = createWavePicture();
  const waveSay = 'The sound. Drag the marks: Start, End, the loop, and the round fade handles at the top. Wheel: zoom; drag the wave: scroll; double-click: whole sound.';
  wave.el.title = waveSay;
  wave.el.dataset.hint = waveSay;
  wave.canvas.classList.add('is-surface');
  b.surfaces.push({ name: 'wave', element: wave.canvas, hit: (x, y) => wave.hit(x, y) });
  const wavePic = W.el('div', 'blk-pic smp-wave-pic');
  // The note of a load lies over the top of the wave (item 51): the wave never moves down for it.
  wavePic.append(wave.el, loadNote.el);

  const play = b.group('play');
  const loop = b.group('loop');
  /** @type {Set<ParamDef>} */
  const used = new Set();
  const playKnobs = play ? b.controls(play, ['start', 'end', 'fadeIn', 'fadeOut', 'gain'], used, {
    fadeOut: { dim: (t) => looping(t) },
  }) : [];
  const pills = W.el('div', 'smp-pills');
  for (const k of ['reverse', 'oneShot', 'normalise']) { const d = byId['play.' + k]; if (d) { used.add(d); pills.append(b.toggle(d, 'pill')); } }
  const modeDef = byId['loop.mode'];
  if (modeDef) used.add(modeDef);
  const loopOff = (/** @type {Track} */ t) => !looping(t);
  const loopKnobs = loop ? b.controls(loop, ['start', 'end', 'xfade'], used, {
    start: { dim: loopOff }, end: { dim: loopOff },
    xfade: { dim: (t) => !looping(t) || Math.round(t.params['loop.mode'] || 0) !== 1 },
  }) : [];
  const sampleFace = W.el('div', 'blk-face smp-sample-face');
  sampleFace.append(
    named('Play', [...playKnobs, pills], 'Which part of the sound a note plays, how it fades in and out, how loud, and which way.', 'smp-play'),
    named('Loop', [modeDef ? b.choice(modeDef, { caption: 'Kind', list: false, width: '7.6rem' }, { dim: (t) => (t.params['play.oneShot'] || 0) >= 0.5 }) : null, ...loopKnobs],
      'While a note is held, the sound goes round between Loop start and Loop end. Back and forth turns round at both. A one-shot never loops.', 'smp-loop'),
  );
  sample.el.append(wavePic, sampleFace);

  // ================================================================ Pitch
  const pitchGroup = b.group('pitch');
  const rootDef = byId['pitch.root'];
  const pitch = block('pitch', 'Pitch');
  const rootName = W.el('span', 'smp-root-name');
  const rootSay = W.el('span', 'smp-root-say');
  // The root key's name sits in the block's head, large: the first thing read about the pitch.
  const rootLine = W.el('span', 'smp-root-line');
  rootLine.append(W.el('span', 'sub-cap', 'Root key'), rootName, rootSay);
  rootLine.dataset.hint = rootDef ? rootDef.hint || '' : '';
  pitch.head.append(rootLine);
  // The keyboard strip: the root key lit; a click (or a drag along it) sets the root key.
  const keyBox = W.el('div', 'display smp-keys');
  let rootNow = 60;
  const keys = W.createSharpCanvas('display-canvas is-surface', (c, w, h) => {
    const whites = [];
    for (let k = KEY_LOW; k <= KEY_HIGH; k++) if (!BLACK[k % 12]) whites.push(k);
    const ww = w / whites.length;
    c.fillStyle = W.token('--key-white');
    c.fillRect(0, 0, w, h);
    c.fillStyle = W.token('--key-edge');
    for (let i = 1; i < whites.length; i++) c.fillRect(Math.round(i * ww), 0, 1, h);
    const keyX = (/** @type {number} */ k) => {
      const white = whites.indexOf(BLACK[k % 12] ? k - 1 : k);
      return BLACK[k % 12] ? (white + 1) * ww - ww * 0.32 : white * ww;
    };
    // The root key, lit (a white one first, so a black key over it still shows).
    const rootCol = W.token('--smp-key-root');
    if (rootNow >= KEY_LOW && rootNow <= KEY_HIGH && !BLACK[rootNow % 12]) { c.fillStyle = rootCol; c.fillRect(keyX(rootNow) + 1, 0, ww - 1, h); }
    for (let k = KEY_LOW; k <= KEY_HIGH; k++) {
      if (!BLACK[k % 12]) continue;
      c.fillStyle = k === rootNow ? rootCol : W.token('--key-black');
      c.fillRect(keyX(k), 0, ww * 0.64, h * 0.6);
    }
    // A small mark under every C, and the octave's number when there is room.
    c.fillStyle = W.token('--key-edge');
    c.font = '600 ' + Math.max(8, Math.min(10, h * 0.28)) + 'px ' + (getComputedStyle(keyBox).fontFamily || 'sans-serif');
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    for (let k = KEY_LOW; k <= KEY_HIGH; k += 12) if (ww >= 7) c.fillText(String(Math.floor(k / 12) - 1), keyX(k) + ww / 2, h - 2);
  });
  keyBox.append(keys.canvas);
  const keySay = 'Click a key to make it the root key: there the sound plays at its own pitch. Drag along to move it.';
  keyBox.title = keySay;
  keyBox.dataset.hint = keySay;
  b.surfaces.push({
    name: 'keyPick', element: keys.canvas,
    hit: (x, y) => {
      const p = keys.local(x, y);
      const { w, h } = keys.size();
      if (!w || !h) return null;
      const whites = [];
      for (let k = KEY_LOW; k <= KEY_HIGH; k++) if (!BLACK[k % 12]) whites.push(k);
      const ww = w / whites.length;
      const wi = Math.max(0, Math.min(whites.length - 1, Math.floor(p.x / ww)));
      let pitchAt = whites[wi];
      // The upper part: a black key wins where there is one.
      if (p.y < h * 0.6) {
        const left = wi * ww;
        if (p.x - left < ww * 0.32 && pitchAt - 1 >= KEY_LOW && BLACK[(pitchAt - 1) % 12]) pitchAt -= 1;
        else if (left + ww - p.x < ww * 0.32 && pitchAt + 1 <= KEY_HIGH && BLACK[(pitchAt + 1) % 12]) pitchAt += 1;
      }
      return { scope: b.state.scope, param: 'pitch.root', pitch: pitchAt, value: rootNow };
    },
  });
  /** @type {Set<ParamDef>} */
  const pitchUsed = new Set();
  const pitchFace = W.el('div', 'blk-face');
  pitchFace.append(row('blk-row', [
    ...(pitchGroup ? b.controls(pitchGroup, ['root', 'coarse', 'fine'], pitchUsed) : []),
    byId['pitch.keys'] ? b.toggle(P('pitch.keys'), 'pill') : null,
  ]));
  const pitchTop = W.el('div', 'smp-pitch-top');
  pitchTop.append(keyBox);
  pitch.el.append(pitchTop, pitchFace);

  // ================================================================ Filter
  const filterGroup = b.group('filter');
  const filterOn = byId['filter.on'];
  const filter = block('filter', 'Filter', { on: filterOn });
  const typeDef = byId['filter.type'];
  const curve = W.createFilterCurve();
  const curveSay = 'What the filter does to every pitch, low on the left, high on the right.';
  curve.el.title = curveSay;
  curve.el.dataset.hint = curveSay;
  /** @param {Track} t */
  const drawCurve = (t) => {
    const v = (/** @type {string} */ k) => t.params['filter.' + k] || 0;
    const ti = Math.round(v('type'));
    const type = sdefs.filterTypes[ti] !== undefined ? sdefs.filterTypes[ti] : 0;
    const cutoff = v('cutoff') || 1000;
    const res = v('res');
    curve.update({ curves: [{ gain: (hz) => filterGain(type, cutoff, res, 0, 1, hz, PICTURE_RATE, b.E), cutoff, on: v('on') >= 0.5, tone: 'a' }] });
  };
  b.bindGroup('filter', drawCurve);
  const curvePic = W.el('div', 'blk-pic smp-curve-pic');
  curvePic.append(curve.el);
  /** @type {Set<ParamDef>} */
  const filterUsed = new Set(typeDef ? [typeDef] : []);
  if (filterOn) filterUsed.add(filterOn);
  const filterFace = W.el('div', 'blk-face');
  filterFace.append(row('blk-row', filterGroup ? b.controls(filterGroup, ['cutoff', 'res', 'drive', 'key'], filterUsed) : []));
  // The type sits in the head, beside the switch and the name.
  if (typeDef) { const type = b.choice(typeDef, { list: true, compact: true }); type.classList.add('smp-filter-type'); filter.head.append(type); }
  filter.el.append(curvePic, filterFace);

  const side = W.el('div', 'smp-side');
  side.append(pitch.el, filter.el);

  // ================================================================ the band
  const band = W.el('div', 'smp-band');

  /**
   * An envelope zone: the picture (with the delay stage; bends dragged on the curve), the bends,
   * the six times, and any amounts.
   * @param {string} id       'amp' or 'menv'
   * @param {string} title
   * @param {string} hint
   * @returns {HTMLElement}
   */
  function envZone(id, title, hint) {
    const z = zone(id, title, hint);
    const g = b.group(id);
    const display = W.createEnvelope();
    const say = 'Drag the attack, decay or release part up or down to bend it. Double-click to make it straight.';
    display.el.title = say;
    display.el.dataset.hint = say;
    const p = (/** @type {string} */ k) => id + '.' + k;
    /** @param {Track} t @param {UiState} ui */
    const draw = (t, ui) => {
      const h = ui.synthUi && ui.synthUi.envHover;
      display.update({
        delay: t.params[p('delay')] || 0, attack: t.params[p('attack')] || 0, hold: t.params[p('hold')] || 0, decay: t.params[p('decay')] || 0,
        sustain: t.params[p('sustain')] || 0, release: t.params[p('release')] || 0,
        attackCurve: t.params[p('attackCurve')] || 0, decayCurve: t.params[p('decayCurve')] || 0, releaseCurve: t.params[p('releaseCurve')] || 0,
        hover: h && h.env === id ? h.stage : '',
      });
    };
    b.bindGroup(id, draw);
    b.lfoUpdaters.push(draw);
    b.surfaces.push({
      name: 'envShape', element: display.canvas,
      hit: (x, y) => {
        const h = display.hit(x, y);
        return { scope: b.state.scope, env: id, stage: h ? h.stage : '', bend: h ? h.bend : 0, param: h ? p(h.stage + 'Curve') : '', y: display.local(x, y).y, height: display.size().h || 60 };
      },
    });
    /** @type {Set<ParamDef>} */
    const u = new Set();
    if (!g) return z.el;
    const bends = row('env-bends', b.controls(g, ['attackCurve', 'decayCurve', 'releaseCurve'], u, {
      attackCurve: { label: 'A bend' }, decayCurve: { label: 'D bend' }, releaseCurve: { label: 'R bend' },
    }));
    const top = W.el('div', 'env-top');
    top.append(display.el, bends);
    z.body.append(top, row('mz-row', b.controls(g, ['delay', 'attack', 'hold', 'decay', 'sustain', 'release'], u)));
    const amounts = b.controls(g, ['toPitch', 'toCutoff', 'toPan', 'toVolume'], u);
    if (amounts.length) z.body.append(row('mz-row smp-amounts', [W.el('span', 'smp-amounts-cap', 'Moves'), ...amounts]));
    const rest = g.params.filter((d) => !u.has(d));
    if (rest.length) z.body.append(row('mz-row', rest.map((d) => b.control(d))));
    return z.el;
  }

  band.append(
    envZone('amp', 'Volume envelope', 'How the volume of every note rises, holds, falls and fades after the key is let go.'),
    envZone('menv', 'Mod envelope', 'A second envelope that moves the pitch, the filter, the pan or the volume, by the amounts under it.'),
  );

  // The LFO: its shape as a picture, beside the shape list, the tempo switch and the length.
  const lfoG = b.group('lfo');
  const lfo = zone('lfo', 'LFO', 'A slow wave that moves the pitch (vibrato), the filter (wah), the pan or the volume (tremolo), by the amounts under it.');
  const shapes = defs.synth.lfoShapes || [];
  const lfoPic = W.el('div', 'display smp-lfo-pic');
  let lfoShape = 0;
  const lfoCanvas = W.createSharpCanvas('display-canvas', (c, w, h) => {
    const shape = shapes[lfoShape];
    const pad = 5;
    c.strokeStyle = W.token('--display-grid');
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(pad, Math.round(h / 2) + 0.5);
    c.lineTo(w - pad, Math.round(h / 2) + 0.5);
    c.stroke();
    if (!shape) return;
    const n = Math.max(24, Math.floor(w / 2));
    const yOf = (/** @type {number} */ v) => h - pad - v * (h - pad * 2);
    c.beginPath();
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const x = pad + u * (w - pad * 2);
      const y = yOf(lfoValueAt(/** @type {any} */ (shape), u));
      if (i) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.lineTo(w - pad, h - pad);
    c.lineTo(pad, h - pad);
    c.closePath();
    c.fillStyle = W.token('--mod-fill');
    c.fill();
    c.beginPath();
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const x = pad + u * (w - pad * 2);
      const y = yOf(lfoValueAt(/** @type {any} */ (shape), u));
      if (i) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.strokeStyle = W.token('--mod');
    c.lineWidth = W.tokenNumber('--draw-curve-w', 1.6);
    c.lineJoin = 'round';
    c.stroke();
  });
  lfoPic.append(lfoCanvas.canvas);
  lfoPic.dataset.hint = 'The LFO’s shape (one round). Pick another in the list beside it.';
  b.bindParam('lfo.shape', (t) => {
    const s = Math.round(t.params['lfo.shape'] || 0);
    if (s !== lfoShape) { lfoShape = s; lfoCanvas.redraw(); }
  });
  const syncOn = (/** @type {Track} */ t) => (t.params['lfo.sync'] || 0) >= 0.5;
  if (lfoG) {
    /** @type {Set<ParamDef>} */
    const u = new Set();
    const pick = (/** @type {string} */ k) => { const d = byId['lfo.' + k]; if (d) u.add(d); return d; };
    const shapeDef = pick('shape');
    const syncDef = pick('sync');
    const beatsDef = pick('beats');
    const lside = row('lfo-side smp-lfo-side', [
      shapeDef ? b.choice(shapeDef, { list: true, compact: true }) : null,
      syncDef ? b.toggle(syncDef, 'pill') : null,
      beatsDef ? b.choice(beatsDef, { list: true, compact: true }, { dim: (t) => !syncOn(t) }) : null,
    ]);
    const top = W.el('div', 'lfo-top');
    top.append(lside, lfoPic);
    lfo.body.append(top, row('mz-row', b.controls(lfoG, ['rate', 'delay', 'rise'], u, { rate: { dim: syncOn } })));
    lfo.body.append(row('mz-row smp-amounts', [W.el('span', 'smp-amounts-cap', 'Moves'), ...b.controls(lfoG, ['toPitch', 'toCutoff', 'toPan', 'toVolume'], u)]));
    const rest = lfoG.params.filter((d) => !u.has(d));
    if (rest.length) lfo.body.append(row('mz-row', rest.map((d) => b.control(d))));
  }
  band.append(lfo.el);

  const voiceG = b.group('voice');
  const voices = zone('voice', 'Voices', 'How many notes may sound at once, whether a new note stops the others, and how much softer notes are quieter.');
  if (voiceG) {
    /** @type {Set<ParamDef>} */
    const u = new Set();
    const cut = byId['voice.cut'];
    if (cut) u.add(cut);
    voices.body.append(
      row('mz-row voice-row', [...b.controls(voiceG, ['voices'], u), cut ? b.toggle(cut, 'pill') : null]),
      row('mz-row voice-row', b.controls(voiceG, ['velocity'], u)),
    );
    const rest = voiceG.params.filter((d) => !u.has(d));
    if (rest.length) voices.body.append(row('mz-row voice-row', rest.map((d) => b.control(d))));
  }
  band.append(voices.el);

  page.append(sample.el, side, band);

  /** The sound shown, so the info line is written once per sound. */
  let infoFor = '';

  /**
   * The wave picture.
   * @param {Track} t
   * @param {UiState} ui
   * @returns {void}
   */
  function drawWave(t, ui) {
    const file = !!t.sound && t.sound.kind === 'file';
    const id = t.sound && t.sound.kind === 'builtin' ? t.sound.id : '';
    const key = t.sound ? (file ? 'file:' + t.sound.id : id) : '';
    const got = key ? ui.sounds[key] || null : null;
    // A loaded sound: here, on its way, or missing; a file being read for this sampler.
    const mark = soundMark(ui, t.sound);
    const reading = ui.ownSounds.busy === 'smp:' + t.id;
    /** @type {'ready'|'making'|'none'|'reading'|'missing'|'coming'} */
    let status = !key ? 'none' : got ? 'ready' : 'making';
    if (reading) status = 'reading';
    else if (mark) status = mark.kind;
    const say = status === 'reading' ? { title: 'Reading the file…', text: '', pct: 0, fix: null }
      : mark && mark.kind === 'coming' ? { title: mark.pct > 0 ? 'Arriving: ' + mark.pct + '%' : 'Asked for: on its way', text: 'A friend loaded this sound. It plays as soon as it has all arrived.', pct: mark.pct, fix: null }
        : mark ? { title: 'No sound here', text: mark.text + (mark.why === 'noRoom' || mark.why === '' ? ' If you have the file, load it with “From my PC…” and it fills in.' : ''), pct: 0, fix: fixOf(mark) }
          : null;
    const v = (/** @type {string} */ k) => t.params[k] || 0;
    const active = ui.activeKey && ui.activeKey.startsWith(t.id + '|') ? ui.activeKey.slice(t.id.length + 1) : '';
    const hover = ui.waveHover && ui.waveHover.trackId === t.id ? ui.waveHover.part : '';
    let hot = hover;
    for (const [part, param] of Object.entries(WAVE_PARAMS)) if (param === active) hot = part;
    /** @type {Object<string, number>} */
    const resets = {};
    for (const [part, param] of Object.entries(WAVE_PARAMS)) resets[part] = byId[param] ? Number(byId[param].default) || 0 : 0;
    wave.update({
      scope: t.id, sound: reading || (mark && !got) ? null : got, status, say,
      start: v('play.start'), end: t.params['play.end'] === undefined ? 1 : t.params['play.end'], reverse: v('play.reverse') >= 0.5,
      fadeIn: v('play.fadeIn'), fadeOut: v('play.fadeOut'), gainDb: v('play.gain'), normalise: v('play.normalise') >= 0.5,
      loop: Math.round(v('loop.mode')), oneShot: v('play.oneShot') >= 0.5, loopStart: v('loop.start'), loopEnd: v('loop.end'), xfade: v('loop.xfade'),
      view: viewOf(ui, t.id), hot, resets,
    });
    W.setClass(fit, 'is-hidden', viewOf(ui, t.id).to - viewOf(ui, t.id).from >= 0.999);
    // What the sound is: its group (or "from a PC"), its length, one or two channels, the key it
    // was made at (or its own rate).
    const entry = file && t.sound ? (ui.ownSounds.states[t.sound.id] || null) : null;
    const infoKey = key + '|' + (got ? 1 : 0) + '|' + (entry ? entry.seconds : '');
    if (infoKey !== infoFor) {
      infoFor = infoKey;
      const def = id && defs.sounds ? defs.sounds.byId[id] : null;
      const parts = [];
      if (def) parts.push(def.group);
      if (entry) parts.push('Loaded sound', entry.seconds.toFixed(2) + ' s', entry.channels > 1 ? 'stereo' : 'mono', entry.rate + ' a second');
      else if (got) parts.push((got.frames / got.rate).toFixed(2) + ' s', got.channels.length > 1 ? 'stereo' : 'mono');
      if (def) parts.push('made at ' + noteName(def.root));
      W.setText(soundInfo, parts.join(' · '));
    }
    soundMarkEl.set(reading ? null : mark);
    W.setClass(wave.el, 'is-file-over', ui.fileHover === 'wave:' + t.id);
    loadNote.update(reading, noteFor(ui, (p) => p === 'smp:' + t.id));
  }

  // The wave follows the params it shows.
  for (const g of ['play', 'loop']) b.bindGroup(g, (t, ui) => drawWave(t, ui));

  /**
   * One param changed (and the displays of its group).
   * @param {Track} t
   * @param {UiState} ui
   * @param {string} id
   * @returns {void}
   */
  function param(t, ui, id) {
    const def = byId[id];
    if (!def) return;
    // A switch or a choice may dim controls of other groups (One shot stops the loop): all of them.
    if (def.kind !== 'number') for (const fn of b.all) fn(t, ui);
    else {
      for (const fn of b.byParam.get(id) || []) fn(t, ui);
      for (const fn of b.byGroup.get(def.group || '') || []) fn(t, ui);
    }
    if (id === 'pitch.root' || def.kind !== 'number') {
      const r = Math.round(t.params['pitch.root'] === undefined ? 60 : t.params['pitch.root']);
      W.setText(rootName, noteName(r));
      W.setText(rootSay, r === 60 ? 'middle C' : 'key ' + r);
      if (r !== rootNow) { rootNow = r; keys.redraw(); }
    }
  }

  return {
    el: root,
    surfaces: b.surfaces,
    /** Where the window puts the effects rack and the mixer line while a sampler shows. */
    fxSlot,
    /**
     * Everything (another track, a loaded preset, another sound, another page).
     * @param {Song} song
     * @param {Track} t
     * @param {UiState} ui
     * @returns {void}
     */
    update(song, t, ui) {
      b.rescope(scoped, t.id);
      for (const btn of [prev, next, soundName]) btn.dataset.track = t.id;
      fit.dataset.scope = t.id;
      ownFile.target(t.id, '-1');
      takesFile(wave.el, 'wave:' + t.id, t.id, '-1');
      const onFx = !!ui.synthUi && ui.synthUi.page === 'fx';
      page.hidden = onFx;
      fxPage.hidden = !onFx;
      root.dataset.page = onFx ? 'fx' : 'sound';
      for (const fn of b.all) fn(t, ui);
      arp.update(t, ui);
      W.setText(soundText, t.sound ? soundLabel(defs, t.sound, song) : 'No sound');
      W.setClass(soundName, 'is-open', !!ui.soundMenu && ui.soundMenu.trackId === t.id && ui.soundMenu.pad < 0);
      param(t, ui, 'pitch.root');
      drawWave(t, ui);
    },
    param,
    /** The envelope pictures (a bend under the pointer). @param {Track} t @param {UiState} ui */
    lfos(t, ui) { for (const fn of b.lfoUpdaters) fn(t, ui); },
    /** The sound's samples came (or the zoom changed, or a mark is under the pointer). @param {Track} t @param {UiState} ui */
    wave(t, ui) { drawWave(t, ui); },
    /**
     * The moving lines on the wave.
     * @param {any} meter
     * @param {boolean} watched   the meter reports this track
     * @returns {void}
     */
    live(meter, watched) {
      wave.reads(watched && meter && Array.isArray(meter.reads) ? meter.reads : []);
    },
  };
}
