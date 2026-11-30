// The sampler's and the sound picker's own actions (stage 3b), turned into store edits and uiState
// changes (app.js hands every action here first; handle() says whether it was one of these):
//   the sound picker: open it for a sampler or for one pad of a kit, pick a built-in sound (or a pad
//     back to its drum), step through the sounds with the arrows; each pick is one undo step
//   the wave picture: zoom and scroll (this player's own view), the mark under the pointer
//   the samples of the built-in sounds, fetched once per visit for drawing (engine.getSound): the
//     sound of every sampler that shows, and all of them while the picker is open (its pictures)
// The marks on the wave and the root key strip need nothing here: they are ordinary param changes.
// Dropping a sound from the browser is app.js soundDrop, which uses soundOnto and padOnto from here.

import { soundLabel } from './song/song.js';
import { instWindowOf } from './windows.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./song/song.js').SoundRef} SoundRef */
/** @typedef {import('./song/store.js').Store} Store */
/** @typedef {import('./uiState.js').UiState} UiState */

/** The deepest the wave picture zooms in: this share of the sound across the picture. */
const MIN_SPAN = 0.002;

/**
 * @param {Object} deps
 * @param {Defs} deps.defs
 * @param {Store} deps.store
 * @param {any} deps.engine
 * @param {UiState} deps.ui
 * @param {(kind: string, arg?: string) => void} deps.redraw
 * @param {(name: string, kind: 'synth'|'drums'|'sampler', except?: string) => string} deps.freeName
 * @param {(trackId: string) => void} deps.select
 */
export function createSamplerActions(deps) {
  const { defs, store, engine, ui, redraw } = deps;
  /** @type {Set<string>} built-in sounds being fetched for drawing */
  const pending = new Set();

  /**
   * Fetches the samples of built-in sounds for drawing, once each.
   * @param {string[]} ids
   * @returns {void}
   */
  function fetchSounds(ids) {
    if (typeof engine.getSound !== 'function') return;
    for (const id of ids) {
      if (!id || ui.sounds[id] || pending.has(id) || !defs.sounds || !defs.sounds.byId[id]) continue;
      pending.add(id);
      engine.getSound(defs, id).then((/** @type {any} */ s) => {
        pending.delete(id);
        if (!s || !Array.isArray(s.channels) || !s.channels.length) return;
        ui.sounds[id] = { rate: s.rate, frames: s.channels[0].length, channels: s.channels };
        redraw('tables');
      }).catch(() => { pending.delete(id); });
    }
  }

  /**
   * Fetches the sound of every sampler whose window shows (the picked track's, and any other
   * instrument window's).
   * @returns {void}
   */
  function ensureShown() {
    const song = store.song;
    const ids = new Set([ui.selectedTrack, ...Object.values(ui.win.inst.slots).map((s) => s.trackId)]);
    /** @type {string[]} */
    const want = [];
    for (const id of ids) {
      const t = song.tracks[id];
      if (t && t.kind === 'sampler' && t.sound && t.sound.kind === 'builtin') want.push(t.sound.id);
    }
    fetchSounds(want);
  }

  /**
   * Whether a track is still called after its sound (or by the plain kind name), so a new sound
   * may give it the new sound's name.
   * @param {Track} t
   * @returns {boolean}
   */
  function namedAfterSound(t) {
    if (/^Sampler( \d+)?$/.test(t.name)) return true;
    const was = t.sound ? soundLabel(defs, t.sound) : '';
    return !!was && (t.name === was || (t.name.startsWith(was + ' ') && /^\d+$/.test(t.name.slice(was.length + 1))));
  }

  /**
   * A sampler plays another sound (one undo step; it takes the sound's name along while it is still
   * called after its old sound).
   * @param {Track} t
   * @param {SoundRef} ref
   * @param {string} [gesture]
   * @returns {boolean}
   */
  function soundOnto(t, ref, gesture) {
    if (!t || t.kind !== 'sampler') return false;
    const edits = [{ op: 'trackSet', trackId: t.id, key: 'sound', value: { kind: ref.kind, id: ref.id } }];
    if (namedAfterSound(t)) {
      const name = deps.freeName(soundLabel(defs, ref), 'sampler', t.id);
      if (name && name !== t.name) edits.push({ op: 'trackSet', trackId: t.id, key: 'name', value: name });
    }
    const ok = store.request(edits.length === 1 ? edits[0] : { op: 'batch', edits }, { gesture });
    if (ok) ensureShown();
    return ok;
  }

  /**
   * A pad of a kit plays a bank sound, or (null) its drum again. One undo step.
   * @param {Track} t
   * @param {number} pad
   * @param {SoundRef|null} ref
   * @returns {boolean}
   */
  function padOnto(t, pad, ref) {
    const p = defs.drums.pads[pad];
    if (!t || t.kind !== 'drums' || !p) return false;
    return store.request({ op: 'padSound', trackId: t.id, pad: p.id, sound: ref ? { kind: ref.kind, id: ref.id } : null });
  }

  /**
   * The pad an action names: a number, 'picked' (the kit's picked pad now), or -1 (none: a sampler).
   * @param {any} a
   * @param {string} trackId
   * @returns {number}
   */
  function padOf(a, trackId) {
    if (a.pad === 'picked') return ui.pad[trackId] || 0;
    if (a.pad === undefined || a.pad === '') return -1;
    const n = Number(a.pad);
    return Number.isFinite(n) ? n : -1;
  }

  /**
   * The picker's choice, or its arrows.
   * @param {any} a   { track, pad, id } or { track, pad, dir }
   * @returns {void}
   */
  function pick(a) {
    const t = store.song.tracks[String(a.track || '')];
    if (!t) return;
    const pad = padOf(a, t.id);
    const forPad = t.kind === 'drums' && pad >= 0;
    if (!forPad && t.kind !== 'sampler') return;
    const list = defs.sounds ? defs.sounds.list : [];
    let id = typeof a.id === 'string' ? a.id : '';
    if (a.dir !== undefined) {
      // The arrows: the next or previous built-in sound, round and round.
      const now = forPad ? (t.padSounds[defs.drums.pads[pad].id] || null) : t.sound;
      const at = now ? list.findIndex((s) => s.id === now.id) : -1;
      const dir = Number(a.dir) < 0 ? -1 : 1;
      const next = at < 0 ? (dir > 0 ? 0 : list.length - 1) : (at + dir + list.length) % list.length;
      id = list[next] ? list[next].id : '';
      if (!id) return;
    } else ui.soundMenu = null;
    if (forPad) padOnto(t, pad, id ? { kind: 'builtin', id } : null);
    else if (id) soundOnto(t, { kind: 'builtin', id });
    redraw('header');
    redraw('inst');
  }

  /**
   * Zooms or scrolls a wave picture (this player's own view).
   * @param {any} a
   * @returns {void}
   */
  function view(a) {
    const id = String(a.scope || '');
    if (!id || !store.song.tracks[id]) return;
    const v = ui.waveView[id] || { from: 0, to: 1 };
    let from = v.from;
    let to = v.to;
    if (a.fit) { from = 0; to = 1; } else if (a.zoom) {
      const at = Math.min(1, Math.max(0, Number(a.at) || 0));
      const span = Math.min(1, Math.max(MIN_SPAN, (to - from) / Number(a.zoom)));
      const k = (at - from) / Math.max(1e-9, to - from);
      from = at - k * span;
      to = from + span;
    } else if (a.shift) {
      from += Number(a.shift);
      to += Number(a.shift);
    }
    // Kept inside the sound.
    const span = Math.min(1, to - from);
    if (from < 0) { from = 0; to = span; }
    if (to > 1) { to = 1; from = 1 - span; }
    if (span >= 0.999) delete ui.waveView[id];
    else ui.waveView[id] = { from, to };
    redraw('tables');
  }

  /**
   * @param {string} type
   * @param {any} a
   * @returns {boolean}
   */
  function handle(type, a) {
    switch (type) {
      case A.ACTION_SOUND_MENU: {
        const trackId = String(a.track || '');
        const pad = padOf(a, trackId);
        const t = store.song.tracks[trackId];
        const same = !!ui.soundMenu && ui.soundMenu.trackId === trackId && ui.soundMenu.pad === pad;
        ui.soundMenu = same || !t ? null : { trackId, pad: t.kind === 'drums' ? pad : -1 };
        ui.openChoice = '';
        ui.presetOpen = false;
        if (t && ui.selectedTrack !== trackId && instWindowOf(ui.win, trackId) === '') deps.select(trackId);
        // Its small pictures: every built-in sound, made once.
        if (ui.soundMenu) fetchSounds((defs.sounds ? defs.sounds.list : []).map((s) => s.id));
        redraw('header');
        redraw('inst');
        return true;
      }
      case A.ACTION_SOUND_PICK: pick(a); return true;
      case A.ACTION_WAVE_VIEW: view(a); return true;
      case A.ACTION_SURFACE_HOVER: {
        if (a.surface !== 'wave') return false;
        const tg = a.target;
        ui.waveHover = tg ? { trackId: String(tg.scope), part: String(tg.part), param: String(tg.param) } : null;
        redraw('tables');
        redraw('header');
        return true;
      }
      default:
        return false;
    }
  }

  return { handle, ensureShown, soundOnto, padOnto, fetchSounds };
}
