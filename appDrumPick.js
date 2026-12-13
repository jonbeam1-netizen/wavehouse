// Item 146: the pad's Drum picker. Opens it (on the kind of sound the pad plays now), switches its
// kind, keeps its search text, and turns a pick or a step into the same paramChange the old Drum
// list and its arrows sent (app.js paramChange makes the paramSet edit: one undo step each, sent to
// friends like any knob). What it lists, and in which order, is view/drumPickList.js. Only this
// player's state (uiState.drumPick) changes here; nothing is added to the song format.

import { padTypeOf } from './song/song.js';
import { drumPickGroups, kindOfType, kitStyleOf, stepIn } from './view/drumPickList.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/store.js').Store} Store */
/** @typedef {import('./uiState.js').UiState} UiState */

/**
 * @param {Object} deps
 * @param {Defs} deps.defs
 * @param {Store} deps.store
 * @param {UiState} deps.ui
 * @param {(kind: string, arg?: string) => void} deps.redraw
 * @param {(type: string, action: any) => void} deps.act   app.js's own handler (for the paramChange)
 * @returns {{handle: (type: string, a: any) => boolean}}
 */
export function createDrumPickActions(deps) {
  const { defs, store, ui, redraw } = deps;

  /**
   * The pad an action names: 'picked' (the kit's picked pad) or an index.
   * @param {any} a
   * @param {string} trackId
   * @returns {number}
   */
  function padOf(a, trackId) {
    if (a.pad === undefined || a.pad === '' || a.pad === 'picked') return ui.pad[trackId] || 0;
    const n = Number(a.pad);
    return Number.isFinite(n) ? n : 0;
  }

  /**
   * The drum track and pad an action is for, or null.
   * @param {any} a
   * @returns {{t: Track, pad: number}|null}
   */
  function target(a) {
    const trackId = a.track !== undefined && a.track !== '' ? String(a.track) : ui.drumPick ? ui.drumPick.trackId : '';
    const t = store.song.tracks[trackId];
    if (!t || t.kind !== 'drums') return null;
    const pad = a.track !== undefined && a.track !== '' ? padOf(a, trackId) : ui.drumPick ? ui.drumPick.pad : 0;
    return pad >= 0 && pad < defs.drums.pads.length ? { t, pad } : null;
  }

  /**
   * Asks for the pad's drum type, as the old Drum list did (app.js paramChange).
   * @param {Track} t
   * @param {number} pad
   * @param {number} index
   * @param {string} via   'list' (a pick: the picker closes), 'click' or 'key' (a step)
   * @returns {void}
   */
  function setType(t, pad, index, via) {
    const param = defs.drums.pads[pad].id + '.type';
    deps.act(A.ACTION_PARAM_CHANGE, { type: A.ACTION_PARAM_CHANGE, target: { scope: t.id, param }, value: index, phase: 'end', gesture: 'dpk-' + store.newId(), via });
  }

  /**
   * One step back or on in the picker's order: the open picker's list (its kind or its search), or
   * with it closed the kind the pad plays now.
   * @param {Track} t
   * @param {number} pad
   * @param {number} dir
   * @param {string} via
   * @returns {void}
   */
  function step(t, pad, dir, via) {
    const current = padTypeOf(t, defs, pad);
    const open = ui.drumPick && ui.drumPick.trackId === t.id && ui.drumPick.pad === pad ? ui.drumPick : null;
    const patch = ui.patch[t.id];
    const view = {
      kind: open ? open.kind : kindOfType(defs, current),
      query: open ? open.query : '',
      firstStyle: kitStyleOf(defs, patch ? patch.id : '') || (defs.drums.types[current] ? defs.drums.types[current].style : ''),
    };
    const next = stepIn(drumPickGroups(defs, view).order, current, dir);
    if (next >= 0 && next !== current) setType(t, pad, next, via);
  }

  return {
    handle(type, a) {
      switch (type) {
        case A.ACTION_DRUM_PICK_OPEN: {
          const at = target(a);
          const same = !!at && !!ui.drumPick && ui.drumPick.trackId === at.t.id && ui.drumPick.pad === at.pad;
          ui.drumPick = !at || same ? null : { trackId: at.t.id, pad: at.pad, kind: kindOfType(defs, padTypeOf(at.t, defs, at.pad)), query: '' };
          // One list at a time.
          ui.openChoice = '';
          ui.soundMenu = null;
          redraw('inst');
          return true;
        }
        case A.ACTION_DRUM_PICK_KIND: {
          if (!ui.drumPick) return true;
          ui.drumPick = Object.assign({}, ui.drumPick, { kind: String(a.kind || ''), query: '' });
          redraw('inst');
          return true;
        }
        case A.ACTION_DRUM_PICK_FIND: {
          if (!ui.drumPick) return true;
          ui.drumPick = Object.assign({}, ui.drumPick, { query: String(a.value || '') });
          redraw('inst');
          return true;
        }
        case A.ACTION_DRUM_PICK: {
          const at = target({});
          const index = Number(a.index);
          ui.drumPick = null;
          if (at && Number.isInteger(index) && index >= 0 && index < defs.drums.types.length) setType(at.t, at.pad, index, 'list');
          redraw('inst');
          return true;
        }
        case A.ACTION_DRUM_PICK_STEP: {
          const at = target(a);
          // The wheel over the Drum box (wheelFlip): up is the next drum, as on the other lists' boxes.
          const dir = (Number(a.dir) < 0 ? -1 : 1) * (a.wheelFlip === '1' ? -1 : 1);
          if (at) step(at.t, at.pad, dir, a.via === 'key' ? 'key' : a.wheelFlip === '1' ? 'wheel' : 'click');
          redraw('inst');
          return true;
        }
        default:
          return false;
      }
    },
  };
}
