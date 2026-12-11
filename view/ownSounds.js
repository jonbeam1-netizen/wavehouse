// What the screens show about sounds players loaded into the song (stage 4): the marks and the list
// "This song's sounds". It only reads the song and uiState.ownSounds (appSounds.js fills it in) and
// draws; every button carries an action for the input layer.
//
//   marks      a sound this PC does not have gets the "no sound here" mark (the symbol "missing", in
//              the theme's own-missing colour, with the sentence why as its hint); a sound on its way
//              gets the "coming" mark with how much has arrived. soundMark / trackMark say which, and
//              createMark draws one as a small badge. Places: the sampler's sound box, the kit's
//              pads and "Plays" box, the sequencer's lines and pad rows, the mixer's chips, the drum
//              piano roll's tabs (drawn on its canvas from the same answer)
//   the list   every loaded sound of the song: its name (click: use it; in the browser also drag it),
//              length, size, who plays it, its mark, rename, remove (refused while it is played: the
//              reason shows under it), how much of the song's allowance is used, and the button that
//              loads a sound file from the PC. Used by the sound picker and the browser
//   fileButton a "From my PC…" button: a label around a hidden file picker (data-file soundFile), so a
//              click opens the PC's file chooser and the input layer reports the file

import * as W from './widgets/index.js';
import { iconSvg, setIcon } from './drumIcons.js';
import { soundOutline, outlinePath, FILE } from './soundBank.js';
import { bytesText } from '../engine/sounds/pcm.js';
import {
  ACTION_SOUND_FILE, ACTION_SOUND_PICK, ACTION_PRESET_LOAD, ACTION_SOUND_PREVIEW, ACTION_OWN_SOUND_RENAME_START, ACTION_OWN_SOUND_RENAME,
  ACTION_OWN_SOUND_REMOVE, ACTION_SOUND_NOTE_CLOSE, ACTION_SOUNDS_ACCEPT, ACTION_SOUNDS_RETRY,
} from '../input/actions.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Track} Track */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../song/song.js').SoundRef} SoundRef */
/** @typedef {import('../uiState.js').UiState} UiState */
/** @typedef {import('../soundShelf.js').SoundState} SoundState */

/**
 * A mark on something whose loaded sound is not (yet) on this PC.
 * @typedef {Object} Mark
 * @property {'missing'|'coming'} kind
 * @property {number} pct       how much has arrived (0..100; 'coming' only)
 * @property {string} text      the sentence: why it is missing, or how far it is
 * @property {string} short     a word or two for a badge ("No sound", "40%")
 * @property {string} why       SoundState.why ('declined', 'notAnswered', 'notShared', 'noRoom', '') or 'failed'
 */

/** The size of the small wave picture of a loaded sound in the list (its own units). */
const THUMB_W = 44;
const THUMB_H = 14;

/**
 * The mark of a loaded sound's state, or null when it is on this PC.
 * @param {SoundState|undefined} st
 * @returns {Mark|null}
 */
export function stateMark(st) {
  if (!st || st.state === 'here') return null;
  if (st.state === 'arriving') {
    const pct = Math.max(0, Math.min(99, Math.floor((st.got / Math.max(1, st.total)) * 100)));
    return { kind: 'coming', pct, text: 'On its way to this PC: ' + pct + '% has arrived. It plays as soon as it is whole.', short: pct + '%', why: '' };
  }
  if (st.state === 'waiting') return { kind: 'coming', pct: 0, text: 'Asked for: it will come in a moment.', short: 'Soon', why: '' };
  return { kind: 'missing', pct: 0, text: st.text || 'Missing sound: it is not on this PC.', short: 'No sound', why: st.state === 'failed' ? 'failed' : st.why };
}

/**
 * The mark of a sound a sampler or a pad plays, or null (a built-in sound, or one that is here).
 * @param {UiState} ui
 * @param {SoundRef|null|undefined} ref
 * @returns {Mark|null}
 */
export function soundMark(ui, ref) {
  if (!ref || ref.kind !== 'file') return null;
  const st = ui.ownSounds ? ui.ownSounds.states[ref.id] : undefined;
  // A sound the song names but this PC was not told of yet counts as missing.
  if (!st) return { kind: 'missing', pct: 0, text: 'Missing sound: it is not on this PC.', short: 'No sound', why: '' };
  return stateMark(st);
}

/**
 * The mark of an instrument: a sampler's sound, or the worst of a kit's pads (a missing pad before
 * one on its way). For a kit `pads` says how many pads have it.
 * @param {UiState} ui
 * @param {Track} t
 * @param {Defs} defs
 * @returns {(Mark & {pads: number})|null}
 */
export function trackMark(ui, t, defs) {
  if (!t) return null;
  if (t.kind === 'sampler') { const m = soundMark(ui, t.sound); return m ? Object.assign({ pads: 0 }, m) : null; }
  if (t.kind !== 'drums' || !t.padSounds) return null;
  /** @type {Mark|null} */
  let worst = null;
  let n = 0;
  for (const p of defs.drums.pads) {
    const m = soundMark(ui, t.padSounds[p.id]);
    if (!m) continue;
    n += 1;
    if (!worst || (worst.kind === 'coming' && m.kind === 'missing')) worst = m;
  }
  if (!worst) return null;
  const pads = n;
  const text = (pads === 1 ? 'One pad plays' : pads + ' pads play') + ' a loaded sound that is not here. ' + worst.text;
  return Object.assign({}, worst, { pads, text });
}

/**
 * A small badge for a mark: the symbol, and a word or two when `words` is on. Hidden when there is
 * no mark.
 * @param {string} [cls]
 * @param {boolean} [words]   show the short words beside the symbol
 * @param {boolean} [keep]    keep its place (unseen) while there is no mark, instead of hiding it
 * @returns {{el: HTMLElement, set: (m: Mark|null) => void}}
 */
export function createMark(cls, words, keep) {
  const el = W.el('span', 'own-mark' + (cls ? ' ' + cls : ''));
  const icon = iconSvg('missing', 'own-mark-icon');
  const text = W.el('span', 'own-mark-text');
  el.append(icon);
  if (words) el.append(text);
  // keep: its place stays while there is no mark (unseen), so nothing beside it moves (item 51).
  if (keep) W.setClass(el, 'is-unseen', true);
  else el.hidden = true;
  return {
    el,
    set(m) {
      if (keep) W.setClass(el, 'is-unseen', !m);
      else el.hidden = !m;
      if (!m) return;
      setIcon(icon, m.kind === 'missing' ? 'missing' : 'coming');
      W.setClass(el, 'is-missing', m.kind === 'missing');
      W.setClass(el, 'is-coming', m.kind === 'coming');
      el.style.setProperty('--own-pct', String(m.pct / 100));
      if (words) W.setText(text, m.short);
      el.dataset.hint = m.text;
      el.dataset.hint = m.text;
    },
  };
}

/**
 * A button that opens the PC's file chooser for a sound file: a label around a hidden file picker
 * (data-file), so the input layer reports the chosen file with the button's target.
 * @param {string} cls
 * @param {string} text
 * @param {string} title
 * @returns {{el: HTMLLabelElement, input: HTMLInputElement, target: (track: string, pad: string) => void}}
 */
export function fileButton(cls, text, title) {
  const el = /** @type {HTMLLabelElement} */ (W.el('label', cls));
  const input = /** @type {HTMLInputElement} */ (W.el('input', 'file-input'));
  input.type = 'file';
  input.accept = 'audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aif,.aiff';
  input.dataset.file = ACTION_SOUND_FILE;
  el.append(W.el('span', 'file-btn-text', text), input);
  el.dataset.hint = title;
  el.dataset.hint = title;
  return {
    el, input,
    target(track, pad) { input.dataset.track = track; input.dataset.pad = pad; },
  };
}

/**
 * Marks a place as one that takes a sound file dropped from the PC (input/fileDrop.js).
 * @param {HTMLElement} el
 * @param {string} zone     the place's name while a file hovers over it
 * @param {string} track    what the file is for: a track id, '' (a new sampler) or 'song'
 * @param {string} pad
 * @returns {void}
 */
export function takesFile(el, zone, track, pad) {
  el.dataset.fileDrop = ACTION_SOUND_FILE;
  el.dataset.fileZone = zone;
  el.dataset.fileTrack = track;
  el.dataset.filePad = pad;
}

/**
 * The note of a load (a refusal or a quiet note) when it is for one of these places, else null.
 * @param {UiState} ui
 * @param {(place: string) => boolean} mine
 * @returns {{text: string, error: boolean}|null}
 */
export function noteFor(ui, mine) {
  const n = ui.ownSounds ? ui.ownSounds.note : null;
  return n && mine(n.place) ? n : null;
}

/**
 * A line for a load's note: the sentence, and a × that closes it. A "reading…" state too.
 * @param {string} cls
 * @returns {{el: HTMLElement, update: (busy: boolean, n: {text: string, error: boolean}|null) => void}}
 */
export function createNoteLine(cls) {
  const el = W.el('div', 'own-note' + (cls ? ' ' + cls : ''));
  const text = W.el('span', 'own-note-text');
  const close = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn own-note-close', '×'));
  close.type = 'button';
  close.dataset.action = ACTION_SOUND_NOTE_CLOSE;
  close.dataset.hint = 'Close this note';
  close.setAttribute('aria-label', 'Close this note');
  el.append(text, close);
  el.hidden = true;
  return {
    el,
    update(busy, n) {
      el.hidden = !busy && !n;
      W.setClass(el, 'is-busy', busy);
      W.setClass(el, 'is-error', !busy && !!n && n.error);
      W.setText(text, busy ? 'Reading the file…' : n ? n.text : '');
      close.hidden = busy;
    },
  };
}

/**
 * "3 of 32 sounds · 4.1 of 32 MB".
 * @param {UiState} ui
 * @returns {string}
 */
export function useText(ui) {
  const u = ui.ownSounds.use;
  const mb = (/** @type {number} */ b) => (Math.round(b / 1e5) / 10).toString();
  return u.count + ' of ' + u.maxCount + ' sounds · ' + mb(u.bytes) + ' of ' + mb(u.maxBytes) + ' MB';
}

/**
 * Who plays a loaded sound, in words ("Sampler 1, Drums (Kick)" or "nothing plays it").
 * @param {Song} song
 * @param {Defs} defs
 * @param {SoundState} st
 * @returns {string}
 */
export function usersText(song, defs, st) {
  if (!st.users.length) return 'Not used yet';
  return 'Played by ' + st.users.map((u) => {
    const t = song.tracks[u.trackId];
    const pad = u.pad ? (defs.drums.pads.find((p) => p.id === u.pad) || { name: u.pad }).name : '';
    return (t ? t.name : '?') + (pad ? ' (' + pad + ')' : '');
  }).join(', ');
}

/**
 * The button that fixes a missing sound where there is one: take sounds from friends (this player
 * said no or never answered), or fetch again (it did not arrive whole). Null when nothing here can
 * fix it (the host does not share sounds; not in a room).
 * @param {Mark|null} m
 * @returns {{text: string, action: string, on?: string}|null}
 */
export function fixOf(m) {
  if (!m || m.kind !== 'missing') return null;
  if (m.why === 'declined' || m.why === 'notAnswered') return { text: 'Take sounds from friends', action: ACTION_SOUNDS_ACCEPT, on: '1' };
  if (m.why === 'failed') return { text: 'Fetch it again', action: ACTION_SOUNDS_RETRY };
  return null;
}

/**
 * The list "This song's sounds".
 * @param {{defs: Defs, mode: 'picker'|'browser'}} ctx
 *        picker: a click uses the sound for the picker's sampler or pad (soundPick, with its track
 *        and pad); browser: a click loads it on the selected instrument and it can be dragged
 * @returns {{el: HTMLElement, load: ReturnType<typeof fileButton>, update: (song: Song, ui: UiState, target: {track: string, pad: string, current: string}) => void}}
 */
export function createSongSoundList(ctx) {
  const defs = ctx.defs;
  const root = W.el('div', 'own-list own-list-' + ctx.mode);
  const head = W.el('div', 'own-list-head');
  const use = W.el('span', 'own-use');
  use.dataset.hint = 'How much of what one song can hold is used: at most ' + defs.limits.maxSounds + ' loaded sounds of at most ' + defs.limits.maxSoundSeconds + ' seconds each.';
  const load = fileButton('pill-btn own-load', 'Load from my PC…', 'Load a sound file of your own (WAV, MP3, OGG, FLAC; at most ' + defs.limits.maxSoundSeconds + ' seconds). It goes into this song, and to the friends in your room who take sounds.');
  head.append(use, load.el);
  // The picker has its own "A sound from my PC…" at its end.
  load.el.hidden = ctx.mode === 'picker';
  const items = W.el('div', 'own-items');
  const empty = W.el('p', 'empty-note own-empty', 'No sounds loaded into this song yet. Load one from your PC, or drop a sound file here.');
  const why = W.el('p', 'own-why');
  const noteLine = createNoteLine('own-list-note');
  root.append(head, noteLine.el, items, empty, why);
  let key = '';
  /** @type {Map<string, {path: SVGPathElement, drawn: boolean}>} */
  let thumbs = new Map();

  return {
    el: root,
    load,
    update(song, ui, target) {
      const o = ui.ownSounds;
      W.setText(use, useText(ui));
      load.target(target.track, target.pad);
      const k = JSON.stringify([o.order.map((id) => { const st = o.states[id]; const m = stateMark(st); return [id, st.name, st.seconds, st.bytes, st.users.length, usersText(song, defs, st), m ? m.short + m.why : '']; }),
        o.renaming, target, ctx.mode, ctx.mode === 'picker' ? '' : ui.previewId]);
      if (k !== key) {
        key = k;
        thumbs = new Map();
        items.replaceChildren(...o.order.map((id) => {
          const st = o.states[id];
          const m = stateMark(st);
          const row = W.el('div', 'own-row' + (m ? ' is-' + m.kind : ''));
          const use1 = /** @type {HTMLButtonElement} */ (W.el('button', 'own-use-btn'));
          use1.type = 'button';
          if (ctx.mode === 'picker') {
            use1.dataset.action = ACTION_SOUND_PICK;
            use1.dataset.id = FILE + id;
            use1.dataset.track = target.track;
            use1.dataset.pad = target.pad;
            use1.dataset.hint = st.name + ': click to use it';
          } else {
            // Batch 1: a click plays it, a double-click loads it (as every Browser list does).
            use1.dataset.action = ACTION_SOUND_PREVIEW;
            use1.dataset.dblaction = ACTION_PRESET_LOAD;
            use1.dataset.id = FILE + id;
            use1.dataset.sound = FILE + id;
            use1.dataset.hint = 'browser.ownSound|' + (st.name || 'Sound');
          }
          W.setClass(use1, 'is-current', target.current === id);
          if (ctx.mode !== 'picker') W.setClass(use1, 'is-previewing', ui.previewId === FILE + id);
          const thumb = W.svg('svg', { class: 'smp-thumb own-thumb', viewBox: '0 0 ' + THUMB_W + ' ' + THUMB_H, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
          const path = /** @type {SVGPathElement} */ (/** @type {unknown} */ (W.svg('path', { d: 'M0 ' + THUMB_H / 2 + 'H' + THUMB_W })));
          thumb.append(path);
          thumbs.set(id, { path, drawn: false });
          const name = W.el('span', 'own-name', st.name || 'Sound');
          const facts = W.el('span', 'own-facts', st.seconds.toFixed(2) + ' s · ' + (st.channels > 1 ? 'stereo' : 'mono') + ' · ' + bytesText(st.bytes));
          const who = W.el('span', 'own-who', usersText(song, defs, st));
          who.dataset.hint = st.users.length ? usersText(song, defs, st) : 'No instrument plays this sound yet';
          const words = W.el('span', 'own-words');
          const line = W.el('span', 'own-line');
          line.append(name, facts);
          words.append(line, who);
          // Not on this PC, or on its way: said in words under the name, in the mark's colour.
          if (m) {
            const say = W.el('span', 'own-state is-' + m.kind, m.kind === 'missing' ? 'No sound here' : m.pct > 0 ? 'Arriving: ' + m.pct + '%' : 'Asked for: on its way');
            say.dataset.hint = m.text;
            words.append(say);
          }
          use1.append(iconSvg('file', 'own-icon'), thumb, words);
          const mark = createMark('own-row-mark', false);
          mark.set(m);
          /** @type {HTMLElement[]} */
          const tools = [];
          if (o.renaming === id) {
            const box = /** @type {HTMLInputElement} */ (W.el('input', 'text-field own-rename'));
            box.type = 'text';
            box.maxLength = 40;
            box.value = st.name;
            box.defaultValue = st.name;
            box.dataset.change = ACTION_OWN_SOUND_RENAME;
            box.dataset.id = id;
            box.setAttribute('aria-label', 'New name for ' + st.name);
            tools.push(box);
            queueMicrotask(() => { box.focus(); box.select(); });
          } else {
            const ren = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn own-ren', '✎'));
            ren.type = 'button';
            ren.dataset.action = ACTION_OWN_SOUND_RENAME_START;
            ren.dataset.id = id;
            ren.dataset.hint = 'Rename ' + st.name + ' (for everyone in the song)';
            ren.setAttribute('aria-label', ren.dataset.hint);
            tools.push(ren);
          }
          const rm = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn own-rm', '×'));
          rm.type = 'button';
          rm.dataset.action = ACTION_OWN_SOUND_REMOVE;
          rm.dataset.id = id;
          const used = st.users.length > 0;
          W.setClass(rm, 'is-unavailable', used);
          rm.setAttribute('aria-disabled', used ? 'true' : 'false');
          rm.dataset.hint = used ? 'Cannot be removed while it is played (' + usersText(song, defs, st) + '). Give ' + (st.users.length === 1 ? 'that instrument' : 'them') + ' another sound first.' : 'Take ' + st.name + ' out of this song (one undo step)';
          rm.setAttribute('aria-label', rm.dataset.hint);
          tools.push(rm);
          const fix = fixOf(m);
          if (fix && ctx.mode === 'browser') {
            const b = /** @type {HTMLButtonElement} */ (W.el('button', 'pill-btn own-fix', fix.text));
            b.type = 'button';
            b.dataset.action = fix.action;
            if (fix.on) b.dataset.on = fix.on;
            tools.push(b);
          }
          row.append(use1, mark.el, ...tools);
          return row;
        }));
      }
      // The small pictures, once the samples are here (appSampler.js fetches them while the list shows).
      for (const [id, th] of thumbs) {
        const got = ui.sounds['file:' + id];
        if (got && !th.drawn) { th.path.setAttribute('d', outlinePath(soundOutline(got.channels, 56), THUMB_W, THUMB_H)); th.drawn = true; }
      }
      empty.hidden = o.order.length > 0;
      const w = o.why && o.states[o.why.id] ? o.why.text : '';
      why.hidden = !w;
      W.setText(why, w);
      noteLine.update(o.busy === (ctx.mode === 'browser' ? 'song' : placeOf(song, target)), noteFor(ui, (p) => p === (ctx.mode === 'browser' ? 'song' : placeOf(song, target))));
    },
  };
}

/**
 * The place key (appSounds.js placeKey) of a picker's target.
 * @param {Song} song
 * @param {{track: string, pad: string}} target
 * @returns {string}
 */
function placeOf(song, target) {
  const t = song.tracks[target.track];
  if (!t) return 'new';
  return t.kind === 'drums' ? 'pad:' + t.id + ':' + Math.max(0, Number(target.pad) || 0) : 'smp:' + t.id;
}
