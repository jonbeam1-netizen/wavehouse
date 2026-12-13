// The part of app.js for automation (item 58, song format 10): what its actions mean.
//
//   autoMake   "Automate" on a control's menu (any knob or fader that is a number: a synth, sampler
//              or drum knob, an instrument's own effect, an instrument's volume and pan in the
//              sequencer, a mixer strip's fader and pan, a mixer slot effect's knob). One undo step
//              makes:
//                - a clip named after what it moves ("Glass Pad · Filter 1 Cutoff"), as long as the
//                  picked pattern rounded up to whole bars (at least one bar), with two points at
//                  the control's value now (a flat line: nothing changes until you draw),
//                - one block of it on the playlist, at the bar of the play marker (where play
//                  starts; while the song plays, where it is), on the first lane after the lanes in
//                  use that has room there (else the first lane with room).
//              The Automation window and the playlist open on it, and its block is the picked one.
//   autoPoint  the editor's line (input/surfaces/autoEdit.js): a press on empty space adds a point
//              (its id is made here and kept for the moves of the same gesture), a drag moves it,
//              a right click removes it, a stretch's ring bends it; each press is one undo step.
//   autoTool   the editor's length and snap, and Remove clip (the clip and all its blocks).
//   autoHover  what the pointer is over in the editor.
//
// The song changes only through edits that exist (autoAdd, autoSet, autoPointAdd, autoPointSet,
// autoPointRemove, autoRemove, placeAdd). What is this player's own: which clip the window shows,
// its snap, the hover (uiState.auto).

import { STEPS_PER_BAR, MAX_SONG_STEPS, TICKS_PER_STEP, placeStart, placeEnd } from './song/song.js';
import { autoNorm, autoTravel, autoClipName, autoKey } from './song/auto.js';
import { targetOfControl, targetName, AUTO_LENGTHS } from './view/autoView.js';
import { AUTO_SNAPS } from './view/autoPane.js';
import * as A from './input/actions.js';

/** @typedef {import('./song/song.js').Edit} Edit */
/** @typedef {import('./song/song.js').Defs} Defs */
/** @typedef {import('./uiState.js').UiState} UiState */

/**
 * @typedef {Object} AutoDeps
 * @property {Defs} defs
 * @property {import('./song/store.js').Store} store
 * @property {import('./song/sessionStore.js').SessionStore} sessionStore
 * @property {UiState} ui
 * @property {(kind: string, arg?: string) => void} redraw
 * @property {(text: string, error?: boolean) => void} say
 * @property {(id: string) => void} showWindow
 * @property {() => number} position          the song step the sound thread is at now
 */

/**
 * @param {AutoDeps} deps
 */
export function createAutoActions(deps) {
  const { defs, store, sessionStore, ui, redraw } = deps;
  /** The point a press of the editor added, by the press's gesture (its moves name no point). */
  /** @type {Map<string, string>} */
  const added = new Map();

  /**
   * The lane a new block of `length` steps at `start` goes on: the first lane after the lanes in
   * use that is free there, else the first lane that is free there, else -1.
   * @param {number} start
   * @param {number} length
   * @returns {number}
   */
  function freeLane(start, length) {
    const lanes = Math.max(1, defs.limits.maxLanes || 1);
    const song = store.song;
    let last = -1;
    /** @param {number} lane @returns {boolean} */
    const free = (lane) => {
      for (const id of Object.keys(song.placements)) {
        const p = song.placements[id];
        if (p.lane === lane && start < placeEnd(p) && start + length > placeStart(p)) return false;
      }
      return true;
    };
    for (const id of Object.keys(song.placements)) last = Math.max(last, song.placements[id].lane);
    for (let lane = last + 1; lane < lanes; lane++) if (free(lane)) return lane;
    for (let lane = 0; lane < lanes; lane++) if (free(lane)) return lane;
    return -1;
  }

  /**
   * "Automate": a new clip for a control, with a block on the playlist (one undo step).
   * @param {string} scope
   * @param {string} param
   * @returns {boolean}
   */
  function make(scope, param) {
    const song = store.song;
    const target = targetOfControl(song, defs, scope, param);
    const travel = target ? autoTravel(song, defs, target) : null;
    if (!target || !travel) { deps.say('This control cannot be automated (only knobs and faders that turn smoothly can).', true); return false; }
    const max = typeof defs.limits.maxAutoClips === 'number' ? defs.limits.maxAutoClips : 256;
    if (Object.keys(song.autos || {}).length >= max) { deps.say('The song cannot hold more automation clips (' + max + ').', true); return false; }
    // Where the knob is now: where automation holds it, else its own value.
    const key = autoKey(target);
    const held = ui.autoShown.find((a) => autoKey(a.target) === key);
    const now = held ? held.value : /** @type {number} */ (/** @type {any} */ (null));
    const value = autoNorm(Number.isFinite(now) ? now : currentValue(target), travel);
    // As long as the picked pattern, in whole bars.
    const pat = song.patterns[ui.patternId];
    const bars = Math.max(1, Math.ceil((pat ? pat.lengthSteps : STEPS_PER_BAR) / STEPS_PER_BAR));
    const lengthSteps = Math.min(AUTO_LENGTHS[AUTO_LENGTHS.length - 1], bars * STEPS_PER_BAR);
    // At the bar of the play marker.
    const sess = sessionStore.session;
    const at = sess.playing && sess.mode === 'song' ? deps.position() : sess.fromStep;
    const start = Math.max(0, Math.min(MAX_SONG_STEPS - lengthSteps, Math.floor((Number(at) || 0) / STEPS_PER_BAR) * STEPS_PER_BAR));
    const lane = freeLane(start, lengthSteps);
    if (lane < 0) { deps.say('There is no free lane at the play marker for the new clip\'s block. Move the play marker or make room.', true); return false; }
    const n = targetName(song, defs, target);
    const id = store.newId();
    const p1 = store.newId();
    const p2 = store.newId();
    const blockId = store.newId();
    /** @type {Edit[]} */
    const edits = [
      { op: 'autoAdd', auto: { id, name: autoClipName(n.owner, n.what), lengthSteps, target,
        points: { [p1]: { id: p1, tick: 0, value }, [p2]: { id: p2, tick: lengthSteps * TICKS_PER_STEP, value } } } },
      { op: 'placeAdd', placement: { id: blockId, patternId: id, lane, startStep: start, lengthSteps } },
    ];
    if (!store.request({ op: 'batch', edits })) { deps.say('The clip could not be made.', true); return false; }
    ui.auto.clipId = id;
    ui.paintAuto = id;
    ui.playlist.picked = new Set([blockId]);
    ui.focus = 'playlist';
    deps.showWindow('playlist');
    deps.showWindow('automation');
    deps.say('Automation clip “' + autoClipName(n.owner, n.what) + '” is on Track ' + (lane + 1) + ' of the playlist. Draw its line in the Automation window: click to add a point, drag to move one, right click removes.');
    redraw('all');
    return true;
  }

  /**
   * A control's own value in the song now.
   * @param {import('./song/auto.js').AutoTarget} t
   * @returns {number}
   */
  function currentValue(t) {
    const song = store.song;
    if (t.kind === 'mix') { const mt = song.mixer[Number(t.id)]; return mt ? /** @type {any} */ (mt)[t.param] : 0; }
    const track = song.tracks[t.id];
    if (!track) return 0;
    if (t.kind === 'track') return /** @type {any} */ (track)[t.param];
    if (t.kind === 'param') return track.params[t.param];
    const fx = track.effects.find((f) => f.id === t.sub);
    return fx ? fx.params[t.param] : 0;
  }

  /**
   * The editor's line.
   * @param {any} a  autoPoint
   * @returns {void}
   */
  function point(a) {
    const clip = store.song.autos ? store.song.autos[a.clipId] : null;
    const gesture = typeof a.gesture === 'string' ? a.gesture : undefined;
    if (a.what === 'end') {
      if (gesture) added.delete(gesture);
      ui.auto.hover = null;
      redraw('auto');
      return;
    }
    if (!clip) return;
    const id = a.what === 'move' && !a.pointId && gesture ? added.get(gesture) || '' : String(a.pointId || '');
    switch (a.what) {
      case 'add': {
        const max = typeof defs.limits.maxAutoPoints === 'number' ? defs.limits.maxAutoPoints : 512;
        if (Object.keys(clip.points).length >= max) { deps.say('This clip cannot hold more points (' + max + ').', true); return; }
        const pid = store.newId();
        if (store.request({ op: 'autoPointAdd', autoId: clip.id, point: { id: pid, tick: Math.round(a.tick), value: a.value, tension: a.tension || 0 } }, { gesture }) && gesture) added.set(gesture, pid);
        ui.auto.hover = { part: 'point', pointId: pid, tick: a.tick, value: a.value };
        break;
      }
      case 'move':
        if (!id || !clip.points[id]) return;
        store.request({ op: 'autoPointSet', autoId: clip.id, pointId: id, changes: { tick: Math.round(a.tick), value: a.value } }, { gesture });
        ui.auto.hover = { part: 'point', pointId: id, tick: a.tick, value: a.value };
        break;
      case 'bend': case 'flat':
        if (!id || !clip.points[id]) return;
        if (clip.points[id].tension !== a.tension) store.request({ op: 'autoPointSet', autoId: clip.id, pointId: id, changes: { tension: a.tension } }, { gesture });
        break;
      case 'remove':
        if (!id || !clip.points[id]) return;
        store.request({ op: 'autoPointRemove', autoId: clip.id, pointId: id });
        ui.auto.hover = null;
        break;
      default: return;
    }
    redraw('auto');
  }

  /**
   * The editor's tools.
   * @param {any} a  autoTool, or a paramChange of scope 'autoEd'
   * @returns {void}
   */
  function tool(a) {
    const clip = store.song.autos ? store.song.autos[ui.auto.clipId] : null;
    if (a.tool === 'snap') {
      const s = AUTO_SNAPS[Math.max(0, Math.min(AUTO_SNAPS.length - 1, Math.round(Number(a.value) || 0)))];
      ui.auto.snap = s.ticks;
    } else if (a.tool === 'length' && clip) {
      const steps = AUTO_LENGTHS[Math.max(0, Math.min(AUTO_LENGTHS.length - 1, Math.round(Number(a.value) || 0)))];
      if (steps !== clip.lengthSteps) store.request({ op: 'autoSet', autoId: clip.id, key: 'lengthSteps', value: steps }, { gesture: a.gesture });
    } else if (a.tool === 'remove' && clip) {
      if (store.request({ op: 'autoRemove', autoId: clip.id })) {
        ui.auto.clipId = '';
        if (ui.paintAuto === clip.id) ui.paintAuto = '';
        deps.say('The clip and its blocks were removed. Undo brings them back.');
      }
    }
    redraw('auto');
    redraw('playlist');
  }

  /**
   * Opens a clip in the Automation window.
   * @param {string} clipId
   * @returns {void}
   */
  function open(clipId) {
    if (!store.song.autos || !store.song.autos[clipId]) return;
    ui.auto.clipId = clipId;
    ui.auto.hover = null;
    deps.showWindow('automation');
    redraw('auto');
  }

  /**
   * After every song change: a clip that is gone leaves the window and the Draw tool.
   * @returns {void}
   */
  function afterEdit() {
    const autos = store.song.autos || {};
    if (ui.auto.clipId && !autos[ui.auto.clipId]) { ui.auto.clipId = ''; ui.auto.hover = null; redraw('auto'); }
    if (ui.paintAuto && !autos[ui.paintAuto]) ui.paintAuto = '';
  }

  /**
   * @param {string} type
   * @param {any} a
   * @returns {boolean}
   */
  function handle(type, a) {
    switch (type) {
      case A.ACTION_AUTO_MAKE: make(String(a.scope || ''), String(a.param || '')); return true;
      case A.ACTION_AUTO_POINT: point(a); return true;
      case A.ACTION_AUTO_TOOL: tool(a); return true;
      case A.ACTION_AUTO_HOVER:
        ui.auto.hover = a.hit || null;
        redraw('autoHover');
        return true;
      case A.ACTION_PARAM_CHANGE:
        if (!a.target || a.target.scope !== 'autoEd') return false;
        if (a.via === 'list') ui.openChoice = '';
        tool({ tool: a.target.param, value: a.value, gesture: a.gesture });
        return true;
      case A.ACTION_CHOICE_OPEN: {
        if (!a.target || a.target.scope !== 'autoEd') return false;
        const key = a.target.scope + '|' + a.target.param;
        ui.openChoice = ui.openChoice === key ? '' : key;
        redraw('auto');
        return true;
      }
      default: return false;
    }
  }

  return { handle, open, afterEdit, make };
}
