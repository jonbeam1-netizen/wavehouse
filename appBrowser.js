// Batch 1: the Browser's own actions (items 23 G and the search boxes).
//
//   Preview (item 23 G, the way the well-known pattern programs do it): a single click on a sound
//   in the Browser (a synth sound, a drum kit, a sampler preset, a built-in sound, a sound loaded
//   into this song) plays it short and quiet, without loading it. A double-click, the small load
//   button beside it, or a drag loads it as before. A new click cuts the one before at once; it is
//   cut by itself after data/tuning.json preview.maxMs. The preview is a track made here for it
//   alone (never in the song, never sent to friends: hearing a sound is each player's own), played
//   by the sound thread straight into the master (engine/dsp/preview.js), so this player's volume
//   and mute (and ?mute=1) hold. Settings has a switch to turn it off (kept on this PC).
//   Search: the drum kits, the sampler presets and the built-in sounds each have a search box (the
//   synth sounds' box is the one the instrument's preset list shares, appSynth.js).

import { createSong, createTrack, copyPlain, DRUM_BASE_PITCH } from './song/song.js';
import { applyEdit } from './song/edits.js';
import { soundEntry } from './view/soundBank.js';
import * as A from './input/actions.js';
import { BROWSER_SECTIONS, browserOrderOf } from './uiState.js';

/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./view/soundBank.js').SoundEntry} SoundEntry */

/** The id of the track a preview is made as (no track of a song has it). */
const PREVIEW_TRACK = '~preview';

/** The Browser's search boxes besides the synth sounds' one. */
const QUERY_KEYS = ['kits', 'samplers', 'bank', 'mine'];
/** Item 94: the Browser's sections that fold. */
const FOLD_IDS = ['own', 'mine', 'synth', 'kits', 'smp', 'bank'];

/** The longest search text kept. */
const QUERY_MAX = 40;

/** data/tuning.json "preview", with the values used when the file has none. */
const PREVIEW_DEFAULTS = Object.freeze({
  gain: 0.5, maxMs: 1500, waitMs: 3000, noteMs: 1000, vel: 0.75, pitch: { default: 60 }, kit: [{ pad: 'kick', at: 0 }],
});

/**
 * @typedef {Object} BrowserDeps
 * @property {Defs} defs
 * @property {import('./song/store.js').Store} store
 * @property {import('./engine/engine.js').Engine} engine
 * @property {import('./uiState.js').UiState} ui
 * @property {import('./save.js').Settings} settings
 * @property {(s: import('./save.js').Settings) => void} saveSettings
 * @property {(what: string) => void} redraw
 * @property {(t: Track, preset: any) => any} patchEdit   the edit that loads a preset onto a track (app.js)
 */

/**
 * @param {BrowserDeps} deps
 * @returns {{handle: (type: string, action: any) => boolean, preview: (id: string) => boolean, stop: () => void, trackFor: (id: string) => Track|null}}
 */
export function createBrowserActions(deps) {
  const { defs, store, engine, ui, redraw } = deps;
  /** @type {any} */
  let timer = 0;

  /** @returns {typeof PREVIEW_DEFAULTS} */
  function numbers() {
    const t = engine.data && engine.data.tuning ? engine.data.tuning.preview : null;
    return Object.assign({}, PREVIEW_DEFAULTS, t || {});
  }

  /**
   * The track a sound is heard on: a fresh one of its kind with the sound loaded, made in a song of
   * its own (the same edits a real load makes, so it sounds exactly as it will once loaded).
   * @param {string} id   a preset id, "bank:<id>" or "file:<id>"
   * @returns {Track|null}
   */
  function trackFor(id) {
    const e = soundEntry(defs, id, store.song);
    if (!e) return null;
    const kind = e.kind === 'bank' || e.kind === 'file' ? 'sampler' : e.kind;
    const song = createSong(defs);
    // A loaded sound ("file:<id>") must be in the song's table for the sampler to take it.
    if (store.song.sounds) song.sounds = copyPlain(store.song.sounds);
    const track = createTrack(defs, kind, PREVIEW_TRACK, 'Preview', 0);
    if (applyEdit(song, { op: 'trackAdd', track }, defs) === null) return null;
    const t = song.tracks[PREVIEW_TRACK];
    if (!t) return null;
    if (e.preset) {
      if (applyEdit(song, deps.patchEdit(t, e.preset), defs) === null) return null;
    } else if (e.sound) {
      if (applyEdit(song, { op: 'trackSet', trackId: PREVIEW_TRACK, key: 'sound', value: copyPlain(e.sound) }, defs) === null) return null;
    }
    return song.tracks[PREVIEW_TRACK] || null;
  }

  /**
   * The notes a preview plays: a drum kit a short beat, anything else one held note (a synth sound
   * at the pitch for its kind, a sampler at its own root note, so the sound plays as it is).
   * @param {SoundEntry} e
   * @param {Track} t
   * @returns {{at: number, len: number, pitch: number, vel: number}[]}
   */
  function notesFor(e, t) {
    const P = numbers();
    const vel = P.vel;
    if (t.kind === 'drums') {
      const ids = defs.drums.pads.map((/** @type {any} */ p) => p.id);
      return (P.kit || []).map((h) => ({ at: h.at, len: 100, pitch: DRUM_BASE_PITCH + Math.max(0, ids.indexOf(h.pad)), vel }));
    }
    let pitch = /** @type {any} */ (P.pitch).default || 60;
    if (t.kind === 'sampler') pitch = Number(t.params['pitch.root']) || 60;
    else if (e.preset && e.preset.tag && Number.isFinite(/** @type {any} */ (P.pitch)[e.preset.tag])) pitch = /** @type {any} */ (P.pitch)[e.preset.tag];
    return [{ at: 0, len: P.noteMs, pitch, vel }];
  }

  /**
   * Plays a sound of the Browser. Returns false when it cannot (no sound thread yet, not a sound).
   * @param {string} id
   * @returns {boolean}
   */
  function preview(id) {
    const e = soundEntry(defs, id, store.song);
    const t = e ? trackFor(id) : null;
    if (!e || !t) return false;
    const P = numbers();
    if (!engine.preview(t, notesFor(e, t), { gain: P.gain, waitMs: P.waitMs, maxMs: P.maxMs })) return false;
    ui.previewId = id;
    clearTimeout(timer);
    // The lit item goes out when the preview is cut (its wait for a sound counts too, at most).
    timer = setTimeout(() => { if (ui.previewId === id) { ui.previewId = ''; redraw('browser'); } }, P.maxMs);
    redraw('browser');
    return true;
  }

  /** Cuts the preview now. @returns {void} */
  function stop() {
    clearTimeout(timer);
    engine.previewStop();
    if (ui.previewId) { ui.previewId = ''; redraw('browser'); }
  }

  /**
   * Item 151: the Browser's sections in this order from now on, kept on this PC (the first order is
   * kept as none, so a later change of the first order reaches this player too).
   * @param {string[]} order
   * @returns {void}
   */
  function setOrder(order) {
    ui.browserOrder = browserOrderOf(order);
    const first = ui.browserOrder.join() === BROWSER_SECTIONS.join();
    deps.settings.browserOrder = first ? [] : ui.browserOrder.slice();
    deps.saveSettings(deps.settings);
    redraw('browser');
  }

  /**
   * @param {string} type
   * @param {any} action
   * @returns {boolean} true when it was one of these
   */
  function handle(type, action) {
    switch (type) {
      case A.ACTION_SOUND_PREVIEW:
        if (ui.previewOn) preview(String(action.id || ''));
        return true;
      // A load (double-click, the load button) cuts the preview, then loads as before.
      case A.ACTION_PRESET_LOAD:
        if (ui.previewId) stop();
        return false;
      case A.ACTION_BROWSER_SEARCH: {
        const key = String(action.id || '');
        if (!QUERY_KEYS.includes(key)) return true;
        /** @type {any} */ (ui.browserQuery)[key] = String(action.value || '').slice(0, QUERY_MAX);
        redraw('browser');
        return true;
      }
      // Item 94: a Browser section folded to its caption, or open again; kept on this PC.
      case A.ACTION_BROWSER_FOLD: {
        const id = String(action.id || '');
        if (!FOLD_IDS.includes(id)) return true;
        const was = ui.browserFolded.includes(id);
        ui.browserFolded = was ? ui.browserFolded.filter((x) => x !== id) : [...ui.browserFolded, id];
        deps.settings.browserFolded = ui.browserFolded.slice();
        deps.saveSettings(deps.settings);
        redraw('browser');
        return true;
      }
      // Item 151: a section dragged by its caption band to another place in the Browser. While it
      // moves the Browser shows where it will land; let go over another section, it takes that
      // section's place (the others move up or down one), as the pattern list does. Kept on this PC.
      case A.ACTION_ITEM_DRAG:
        if (action.group !== 'browser') return false;
        ui.browserDrag = action.phase === 'end' ? null : { id: String(action.id || ''), over: Number.isInteger(action.over) ? action.over : null };
        redraw('browser');
        return true;
      case A.ACTION_ITEM_DROP: {
        if (action.group !== 'browser') return false;
        const order = browserOrderOf(ui.browserOrder);
        const from = order.indexOf(String(action.id || ''));
        const to = Number(action.index);
        if (from < 0 || !Number.isInteger(to) || to < 0 || to >= order.length || to === from) return true;
        order.splice(to, 0, order.splice(from, 1)[0]);
        setOrder(order);
        return true;
      }
      // Item 144: a kind of Drum hits opened or folded under its heading; kept on this PC.
      case A.ACTION_BROWSER_KIND: {
        const id = String(action.id || '');
        const known = (defs.sounds && defs.sounds.kinds ? defs.sounds.kinds : []).some((k) => k.id === id) || id === 'other';
        if (!known) return true;
        const was = ui.drumKindsOpen.includes(id);
        ui.drumKindsOpen = was ? ui.drumKindsOpen.filter((x) => x !== id) : [...ui.drumKindsOpen, id];
        deps.settings.browserKindsOpen = ui.drumKindsOpen.slice();
        deps.saveSettings(deps.settings);
        redraw('browser');
        return true;
      }
      case A.ACTION_BROWSER_ORDER_RESET:
        setOrder(BROWSER_SECTIONS.slice());
        return true;
      // Item 149 stage 3: the kits under "Older kits" open or fold again (both kit lists).
      case A.ACTION_KITS_OLDER:
        ui.olderKitsOpen = !ui.olderKitsOpen;
        redraw('browser');
        redraw('inst');
        return true;
      case A.ACTION_PREVIEW_TOGGLE:
        ui.previewOn = !ui.previewOn;
        deps.settings.preview = ui.previewOn;
        deps.saveSettings(deps.settings);
        if (!ui.previewOn) stop();
        redraw('top');
        redraw('title');
        return true;
      default:
        return false;
    }
  }

  return { handle, preview, stop, trackFor };
}
