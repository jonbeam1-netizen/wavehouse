// The one input layer (build rule 8): it turns devices into actions. No other file in the game
// listens for keys, the mouse, the wheel, pointers or touch. The views mark what a control is with
// data attributes (see input/controls.js) and this layer reports what the player did with it.
// Pointer events are used throughout, so touch and pens work through the same code later.
//
// ---- How to use it ----
//
//   const input = startInput(root, onAction, { keymap? })
//   onAction(type, action)      type is the action's name (a string, from input/actions.js) and
//                               action is the whole object { type, ... }. Code that only looks at
//                               the first argument (main.js) keeps working.
//   input.registerSurface({ name, element, hit(x, y) -> target })  returns an unregister function
//   input.octave()              -> { octave, base }   the PC piano's octave shift and lowest note
//   input.setOctave(n)          -> { octave, base }   batch 3: sets that shift (Settings, kept on this PC)
//   input.midi                  a MIDI keyboard (input/midi.js, item 57 B): use(choice), status(),
//                               setRequest(fn) for checks
//   input.ready                 a Promise, settled once data/keymap.json is loaded (keys and drags
//                               start working then; clicks work at once)
//   input.stop()                removes every listener (test pages)
//
// ---- The actions ----
//
//   any data-action click   { type: <the data-action value>, ...every other data-* attribute as a
//                             string (data-id -> id), target?: {scope, param} when data-param is set,
//                             mods: {ctrl, shift, alt} (the keys held; Cmd counts as Ctrl) }
//   paramChange    { target: {scope, param}, value (real units), phase: 'start'|'move'|'end',
//                    gesture, via: 'drag'|'wheel'|'key'|'click'|'list'|'type'|'reset',
//                    mods?: {ctrl, shift, alt} (the keys held; only with a click on a toggle) }
//                  A drag sends start, move..., end with one gesture string. One-shot changes
//                  (click, wheel tick, arrow key, reset, typed value) send only 'end'; quick
//                  repeats on the same control (wheel, held arrow) share one gesture, so the store
//                  can make them one undo step. Escape during a drag sends 'end' with the old value.
//   lfoShapeChange { target: {scope, index, curve?}, shape: LfoShape (complete), phase, gesture }
//                  curve: true for a synth's drawn velocity or note curve (song format 13)
//   surfaceHover   { surface, target: {scope, index, part, at} | null }     for highlighting
//   modDrag        { source, phase: 'start'|'move'|'end', x, y (screen px), over: {scope, param} | null }
//   modAssign      { source, target: {scope, param} }     a chip was dropped on a knob with data-mod="1"
//   noteOn         { pitch (0..127), vel (0..1), via?: 'pointer' | 'midi', pad? }   noteOff { pitch, via? }
//                  pad (item 149): from a PC key, the drum pad that key hits on a drum track (0 = pad 1)
//                  From the PC keys (no via), a click on the piano strip surface (via 'pointer'),
//                  or a MIDI keyboard (via 'midi', with the key's own velocity; input/midi.js)
//   pitchBend      { value: -1..1 }, modWheel { value: 0..1 }   a MIDI keyboard's wheels
//   sustain        { down }   the sustain pedal (batch 5b): a MIDI keyboard's pedal (controller 64) or
//                  the PC key of data/keymap.json "piano.sustain" (` , left of 1). While it is down a
//                  released key's noteOff is held back and sent when it lifts (input/sustain.js)
//   midiStatus     { state, devices, choice }   how MIDI stands (input/midi.js says the states)
//   recToggle, metronomeToggle, countInStep { dir? }, recSnapToggle, midiPick { id }   data-action
//                  clicks of the buttons by the transport and of Settings (item 57)
//   compactToggle  {}   data-action click of the Compact button in the Sequencer's or the Playlist's
//                  head (item 74)
//   octaveChange   { octave, base }
//   phoneTab       { id }   data-action click of a tab of the phone bar (item 64: phone mode)
//   stickyMods     { shift, ctrl, alt }   a tap on a [data-sticky] button of the phone bar latched or let go
//                  that key (input/sticky.js). While latched, every pointer press, drag, click and wheel
//                  carries it as if the key were held (the mods of actions, a surface's mods, Shift = fine)
//   playToggle, undo, redo, deleteSelection, cancel        {} (shortcuts; see data/keymap.json)
//   choiceOpen, tabSelect                                  data-action clicks the widgets use
//   any data-dblaction double-click  { type: <the data-dblaction value>, ...data-* } sent after the
//                  second click (the first click's data-action was already sent)
//   any data-change text field       { type: <the data-change value>, value (the text), ...data-* }
//                  when Enter is pressed or the field loses focus (also when the text did not
//                  change); Escape puts the old text back. With data-enter, Enter then also sends
//                  { type: <the data-enter value> } (the join code field: Enter joins)
//                  and sends cancel.
//
//   The floating windows (a frame is an element with data-win="<id>"; view/windowArea.js):
//   winFront       { id }   a press anywhere inside a window, with any button. Sent first, before
//                  whatever else the press does
//   winMove        { id, dx, dy (CSS px from where the press began), phase: 'start'|'move'|'end',
//                    free (Alt is held: no snapping), cancel? (Escape: back where it was) }
//                  a drag on the window's title bar ([data-win-move]). Buttons, controls and other
//                  marked parts inside the bar stay themselves
//   winResize      the same fields plus edge ('n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'): a drag on
//                  one of the bands along the window's edges ([data-win-edge])
//   winMax         { id }   a double-click on the title bar
//   A keyboard shortcut may carry fields (data/keymap.json "fields"): Alt+1 to Alt+7 and Alt+B send
//   paneToggle with the id of their window.
//   soundDrag      { sound, phase: 'start'|'move'|'end', x, y, over: zone | null }   for drawing
//   soundDrop      { sound, zone }   a [data-sound] item dropped on a [data-drop-zone]; a plain
//                  click on the item stays its data-action (no click is sent after a drag).
//                  zone is the data-drop-zone of the nearest zone under the pointer:
//                  'sequencer', 'seq:<trackId>' (an instrument's rows in the sequencer, which
//                  are zones only while a sound is being dragged; view/sequencerPane.js), or
//                  'pad:<trackId>:<pad>' (one pad row of a kit there)
//   itemDrag       { group, id, phase: 'move'|'end', x, y, over: index | null, zone: id | null, copy }
//                  a list item ([data-drag-item] in [data-drag-group]) dragged by its
//                  [data-drag-handle]. zone: it is over a [data-item-zone] that takes this kind of
//                  item (the zone names the part of the group before ':', e.g. 'fx'; its id is
//                  data-zone-id). copy: Ctrl is held
//   itemDrop       { group, id, index }   dropped on the place [data-drag-index] of the same group,
//                  or { group, id, index: -1, zone, copy } dropped on a zone (an effect dropped on
//                  a mixer strip). No click follows a drag. The pattern list of the playlist uses
//                  it too (group 'patterns': a pattern dragged to another place in the list)
//   any data-file file picker   { type: <the data-file value>, file: File | null, ...every other data-*
//                  attribute of the picker as a string (data-track -> track) }
//   files dragged from the PC (input/fileDrop.js): fileHover { zone } while a file is over a place
//                  marked data-file-drop (zone: its data-file-zone, '' over no such place); let go
//                  there: { type: <its data-file-drop>, file, track, pad } (its data-file-track and
//                  data-file-pad). A file let go anywhere else does nothing (never opens in the tab)
//   pointerAt      { surface, step, row }   the pointer over the piano roll, playlist or sequencer,
//                  in musical places (for showing friends where this player points); row is a
//                  pitch (piano roll), a lane (playlist) or -1
//   any data-context right click   { type: <the data-context value>, ...data-*, mods: {ctrl, shift,
//                  alt} } a right click on an element with data-context (the sequencer's row and
//                  track names open their menus this way). Inside an element with data-no-menu a right click does nothing
//                  else, and the browser's own menu never shows there or on a surface.
//   stepSet        { trackId, pitch, tick, grid, on, phase, gesture }   the sequencer's grid: left
//                  paints or toggles, right rubs out, a drag carries on along the row
//   seqRowEnd      { trackId, pitch, steps, phase, gesture }   a row's end marker was dragged
//   seqLaneSet     { lane, trackId, pitch, grid, values: [{step, value}], phase, gesture }   the
//                  lane under the sequencer's grid: drag draws, right-drag or Shift + drag a ramp
//   surfaceHover   also { surface: 'sequencer', target: {trackId, pitch, col, end} | null } and
//                  { surface: 'seqLane', target: {step} | null }
//   scope 'seq'    paramChange with scope 'seq' is for the sequencer's own numbers (its grid, the
//                  numbers of its menus); appSeq.js keeps them, they are not params of the song
//   The piano roll (input/surfaces/pianoRoll.js and rollLane.js say what each gesture means):
//   rollAdd        { pitch, start (ticks), gesture }   the Draw tool put a note in
//   rollPaint      { pitch, tick, phase, gesture }     the Paint tool, along a drag
//   rollMove       { origin: [{id, start, pitch, length}], dStart, dPitch, phase, gesture }
//   rollResize     { origin, dLength, free, phase, gesture }   right ends dragged (free: Alt, no snap)
//   rollResizeStart { origin, dStart, free, phase, gesture }   left ends dragged
//   rollRemove     { ids, gesture? }   right click, or a right-drag rubbing out along the way
//   rollSelect     { ids, add?, toggle? }, rollBox { box | null }   picking notes, the box being drawn
//   rollPlayFrom   { step }            a click on the roll's ruler: where Play starts in the pattern
//   rollLaneSet    { lane, values: [{id, value (0..1)}], phase, gesture }   the lane under the notes
//   viewChange     { view: 'roll'|'playlist', dx (steps), dy (rows), zoom, anchor (step), and for
//                    the roll: zoomY, anchorPitch, rowsAbove, areaH }   wheel, middle-drag, ruler drag
//   surfaceHover   also { surface: 'pianoRoll', target: {part, id, pitch, start} | null } and
//                  { surface: 'rollLane', target: {id} | null }
//   scope 'roll'   paramChange with scope 'roll' is for the piano roll's own numbers (snap, zoom,
//                  key and scale, the numbers of its menus); appRoll.js keeps them
//   A surface handler with a `pan` function gets middle-button drags (dx, dy in px) to scroll its view.
//   The playlist (input/surfaces/playlist.js says what each gesture means):
//   placePaint     { lane, step, gesture }   the Draw tool put the picked pattern on a lane
//   placePick      { id }              a plain press on a block: its pattern becomes the picked one, and
//                                      its pattern and length what a click on empty space puts down (item 66)
//   placeCopy      { origin, dStep, dLane, phase, gesture }   Shift + drag on a block: a copy follows the
//                                      pointer and lands where it is let go (item 66)
//   placeMove      { origin: [{id, startStep, lengthSteps, offsetSteps, lane}], dStep, dLane, phase,
//                    gesture }         blocks dragged in time and up or down to other lanes
//   placeResize    { origin, edge: 'start'|'end', dStep, unit, phase, gesture, grab }   an edge dragged
//                  (the start edge trims the block from the left; unit: the grid step in use)
//   placeRemove    { ids, gesture? }   right click, or a right-drag rubbing out along the way (item 92: every
//                                      block the path crosses, however fast)
//   placePaintRun  { lane, anchor, from, to, gesture }   item 92: Shift + drag on empty space, Draw tool:
//                                      a run of the brush along the lane
//   placeKnife     { knife | null }, placeSlice { cuts, gesture }   item 92: right-click and hold on empty
//                                      space, then drag: a knife; let go and the blocks it crossed are cut
//   placeMove      also from Shift + Alt + wheel over a block (item 92: a nudge by the snap)
//   laneMove       { lane, dir }       item 92: Shift + wheel over a lane's name (data-wheel-action)
//   placeSelect    { ids, add?, toggle? }, placeBox { box | null }   picking blocks, the box being drawn
//   placeSplit     { id, step }        the Split tool cut a block
//   placeOpen      { id }              a double-click on a block: its pattern in the piano roll (an automation
//                                      clip's block: the clip in the Automation window, item 58)
//   autoPoint      { clipId, what, pointId?, tick?, value?, tension?, phase, gesture }   the automation editor's
//                                      line (input/surfaces/autoEdit.js): add, move, remove a point, bend a stretch
//   autoHover      { hit }             what is under the pointer in the automation editor
//   autoTool       { tool, value? }    the automation editor's tools (length, snap, remove the clip)
//   autoMake       { scope, param }    "Automate" on a control's menu (a data-action button of the menu)
//   songSeek       { step } or { marker }   a click on the ruler, or on a marker
//   loopSet        { startStep, endStep, phase, on? }   a drag on the ruler: a new loop region, one
//                  of its ends, or the whole region moved (item 79); on: false only from Escape
//   markerAdd      { step? }           the + Marker button or Alt+T (at the play start); item 92: a double-
//                                      click on the ruler now switches the loop off (loopSet on: false)
//   markerMove     { id, step, phase, gesture }, markerMenu { id }, markerRemove { id }
//   surfaceHover   also { surface: 'playlist', target: {part, id, markerId, lane, step} | null }
//   The patterns (view/patternList.js; all data-action clicks and data-context right clicks):
//   patternPick { id }, patternStep { dir }, patternNew, patternMenu { id, from }, patternName
//   { id, value }, patternColor { id, color }, patternTool { tool, id }; a pattern dragged in the
//   pattern list is an itemDrag / itemDrop of the group 'patterns'
//   scope 'pl'     paramChange with scope 'pl' is for the playlist's own numbers (snap, zoom,
//                  the pattern of the picked blocks); appPlaylist.js keeps them, they are not
//                  params of the song
//
//   The mixer (stage 2b; all data-action clicks, data-context right clicks and controls):
//   stripSelect { mixer }, stripMenu { mixer } (also a right click on a strip), stripRenameStart
//   { mixer } (double-click on the name), stripRename { mixer, value }, stripColor { mixer, color },
//   stripLight { mixer, mods } (a click on a strip's light: mute; Ctrl: solo, Ctrl + Shift: add to
//   the solos), stripSolo { mixer, mods } (a right click on the light: solo; Shift: add to the
//   solos), slotPick { mixer, slot },
//   slotTypes { mixer, slot, mode }, slotPut { kind }, slotMenu { mixer, slot } (also a right
//   click on a full slot), slotTool { tool, mixer, slot }, slotClose, routeMenu { track, from }
//   (the number box's arrow, or a right click on it), routeSet { track, mixer }, mixShow { mixer }
//   or { track } (also Alt + click on a number box). A slot dragged by its name is an itemDrag /
//   itemDrop of the group 'slots:<n>' (index = a slot), or dropped on a strip { index: -1, zone:
//   its mixer number, copy }. Controls: scope 'mix:<n>' (a strip's volume, pan, mute, solo),
//   'slot:<fxId>' (a slot's on, slotMix, link and its effect's params), 'track:<id>' param
//   'mixer' (the number box)
//   Routes between mixer tracks (step 53b), at the foot of the strips: stripRouteAdd { from, to }
//   (a click on a strip's arrow), stripRouteMenu { from, to } (a right click on the arrow or the
//   route knob), stripRouteOnly / stripRouteRemove { from, to } (that menu's lines),
//   stripRouteKnob { from, to } (a click on a route knob that was no drag: keeps the pick). A
//   route knob is a control with the scope 'route:<from>:<to>' and the param 'amount' (0..1).
//   stripsScroll: the row of strips scrolled (data-scroll, below)
//
//   any data-scroll box   { type: <the data-scroll value>, ...data-* } when it scrolls (either way)
//
//   The sampler and the kit's sounds (stage 3b; appSampler.js):
//   soundMenu { track, pad }   the sound box of a sampler (pad '-1') or of a kit's picked pad
//                  (pad 'picked'): opens or closes the sound picker
//   soundPick { track, pad, id } a built-in sound from the picker (id '' = a pad back to its drum),
//                  or { track, pad, dir } the box's arrows
//   waveView { scope, zoom, at } | { scope, shift } | { scope, fit }   the wave picture's own view
//   The surface 'wave' (input/surfaces/waveMarks.js): its marks are paramChange drags of the
//   sampler's params, wheel / drag / double-click zoom and scroll it; surfaceHover also
//   { surface: 'wave', target: {scope, part, param} | null }. The surface 'keyPick'
//   (input/surfaces/keyPick.js): the root key strip, a paramChange of 'pitch.root'.
//   A sound dragged from the browser may also land on 'pad:<trackId>:<pad index>' (one pad row of
//   a kit in the sequencer: that pad plays it). Built-in sounds of the bank carry data-sound
//   "bank:<id>".
//
//   Players' own sound files (stage 4; appSounds.js): soundFile { file, track, pad } from a file
//   picker or a file dropped from the PC; soundsAgree { answer }, soundsAccept { on }, soundsRetry,
//   ownSoundRenameStart { id }, ownSoundRename { id, value }, ownSoundRemove { id },
//   soundNoteClose, settings (the title screen's settings panel): data-action clicks. A loaded
//   sound in the browser carries data-sound "file:<id>" and drags like a built-in one.
//
//   The hand habits on controls (the synth window marks itself with data-control-menu):
//   controlHover   { target: {scope, param} | null, source, hint }   the control, modulation source
//                  handle ([data-mod-source]) or element with data-hint under the pointer, for the
//                  hint line; sent only when it changes
//   controlMenu    { target, control, def, value, x, y }   a right click on a control inside an
//                  element with data-control-menu (a knob's ring counts as its knob)
//   controlType    the same fields: a double-click on a knob or fader while the player's
//                  preference (options.prefs().doubleClick) is 'type' instead of 'reset'
//   Ctrl + click on a knob, fader, number box or choice sends its default (via 'reset').
//   Alt + drag on a knob or fader that carries a route part (scope 'mod:<trackId>') drags that
//   route's depth instead of the value.
//
// A knob's modulation ring is a control of its own (data-control="knob" on the SVG ring), so
// dragging the ring sends paramChange with the ring's own scope and param (the view decides
// what they mean; app.js turns scope 'mod:<trackId>' into a modSet amount).
//
// ---- What the devices do ----
//
//   knob, fader   drag up/down (a sideways fader: left/right), Shift = fine, double-click = default,
//                 wheel = nudge, arrow keys / Page Up / Page Down / Home / End when focused
//   toggle        click (or Enter/Space when reached with Tab)
//                 A click on a solo button solos that track alone; Ctrl + click adds it to the
//                 solos (appMixer.js decides that from the mods the click carries)
//   choice        the arrows step (and wrap), the name opens the list (choiceOpen), a list item
//                 picks, wheel and arrow keys step
//   number box    drag like a knob; a click without dragging starts typing; Enter keeps, Escape undoes.
//                 A box with data-kind "choice" moves in whole steps (the mixer number on an
//                 instrument). data-zero names a word that means 0 when typed ("m": the master).
//                 data-alt-action: Alt + click sends that action instead (with the box's data-*
//                 fields): Alt + click on a mixer number shows its strip in the mixer (mixShow)
//   mod chip      drag it onto a knob that takes modulation
//   surfaces      see input/surfaces.js and input/surfaces/*.js. A surface handler may give the
//                 right button a drag of its own (secondaryMove, secondaryRelease).
//   mixer keys    Shift+M mutes the picked track, Shift+S solos it alone, Alt+Shift+S adds it to
//                 the solos, Shift+U takes every track out of solo (data/keymap.json)
//   windows       drag the title bar to move, an edge or a corner to resize (both snap; hold Alt to
//                 move freely; Escape puts the window back), press anywhere in a window to bring it
//                 to the front, double-click the title bar to maximise or restore. Alt+1 Playlist,
//                 Alt+2 Sequencer, Alt+3 Piano roll, Alt+5 Mixer, Alt+6 the picked
//                 track's instrument, Alt+7 Keyboard, Alt+B the column at the left; F maximises the
//                 instrument. Alt let go on its own is kept from the browser's menu.
//   fullscreen     the top bar's button asks for fullscreen (item 68); the page going into or out of
//                  fullscreen (the button, Esc, the browser's own ways) is reported as
//                  fullscreenState { on }
//   PC keyboard   two rows as a piano (Z row and Q row), - and = move the octave. Key repeat is
//                 ignored, nothing fires while typing in a text field, and every held note is let
//                 go when the window loses focus. Space plays and stops, except on a button reached
//                 with Tab, where it presses the button.

import { findControl, readControl } from './controls.js';
import { createParamActions } from './paramActions.js';
import { startPointer } from './pointer.js';
import { startKeyboard } from './keyboard.js';
import { startFileDrop } from './fileDrop.js';
import { startMidi } from './midi.js';
import { createSustain } from './sustain.js';
import { ACTION_FULLSCREEN_STATE, ACTION_STICKY_MODS } from './actions.js';
import { setRollTuning } from './surfaces/pianoRoll.js';
import { setPlaylistTuning } from './surfaces/playlist.js';
import { createSticky } from './sticky.js';

/** @typedef {import('./keyboard.js').Keymap} Keymap */
/** @typedef {import('./surfaces.js').Surface} Surface */

/**
 * @typedef {Object} InputHandle
 * @property {(surface: Surface) => () => void} registerSurface
 * @property {() => {octave: number, base: number}} octave
 * @property {(n: number) => {octave: number, base: number}} setOctave
 * @property {() => {offset: number, label: string}[]} pcKeys   batch 1: the PC piano keys' letters (data/keymap.json)
 * @property {import('./midi.js').MidiLayer} midi
 * @property {Promise<void>} ready
 * @property {import('./sticky.js').StickyMods} sticky   item 64: the latched Shift / Ctrl / Alt (checks read it)
 * @property {() => void} stop
 */

/**
 * Starts listening.
 * @param {HTMLElement} root   the element the whole game is drawn in (controls outside it are ignored;
 *                             the keyboard is heard on the whole window)
 * @param {(type: string, action: Object) => void} onAction
 * @param {{keymap?: Keymap, prefs?: () => {doubleClick?: string}, tuning?: any}} [options]  pass the key map to skip
 *        loading data/keymap.json; prefs: this player's own habits (what a double-click on a knob does);
 *        tuning: data/tuning.json "input" (how the piano roll's mouse feels; left out = its defaults)
 * @returns {InputHandle}
 */
export function startInput(root, onAction, options) {
  const stopper = new AbortController();
  const signal = stopper.signal;
  setRollTuning(options && options.tuning ? options.tuning.pianoRoll : null);
  setPlaylistTuning(options && options.tuning ? options.tuning.playlist : null);
  /** @type {Keymap|null} */
  let keymap = options && options.keymap ? options.keymap : null;

  /**
   * @param {string} type
   * @param {Object} fields
   * @returns {void}
   */
  const send = (type, fields) => onAction(type, Object.assign({ type }, fields));
  // The sustain pedal (batch 5b) sits between every device and the game: while it is down a
  // released key's noteOff waits (input/sustain.js).
  const sustain = createSustain(send);
  /**
   * @param {string} type
   * @param {Object} fields
   * @returns {void}
   */
  const emit = (type, fields) => { if (sustain.pass(type, fields)) send(type, fields); };
  const pedal = (/** @type {string} */ source, /** @type {boolean} */ down) => sustain.pedal(source, down);

  let gestureCount = 0;
  /** @returns {string} a string that is the same for one whole gesture and new for the next */
  const newGesture = () => 'in' + (++gestureCount);

  const params = createParamActions(emit, newGesture, () => (keymap ? keymap.drag.gestureJoinMs : 600));
  // Item 64: the phone bar's sticky Shift / Ctrl / Alt (input/sticky.js), added to every pointer event's keys.
  const sticky = createSticky();
  const pointer = startPointer({
    root, signal, emit, newGesture, params, sticky, drag: () => (keymap ? keymap.drag : null),
    prefs: options && options.prefs ? options.prefs : undefined,
  });
  const keys = startKeyboard({ root, signal, emit, params, pointer, keymap: () => keymap, pedal });
  startFileDrop({ root, signal, emit });
  const midi = startMidi({ emit, signal, pedal });

  // Clicks: toggles, choice arrows and list items become paramChange; anything else with a
  // data-action is reported by name. Buttons work with the mouse and with the keyboard (Tab, then
  // Enter or Space), because the browser turns both into the same "click".
  root.addEventListener('click', (event) => {
    const node = event.target instanceof Element ? event.target : null;
    if (!node) return;
    // Item 64: a sticky Shift / Ctrl / Alt button of the phone bar latches its key (or lets it go).
    const stickyBtn = node.closest('[data-sticky]');
    if (stickyBtn instanceof HTMLElement && root.contains(stickyBtn)) {
      if (sticky.toggle(stickyBtn.dataset.sticky || '')) onAction(ACTION_STICKY_MODS, Object.assign({ type: ACTION_STICKY_MODS }, sticky.on));
      return;
    }
    const keysHeld = sticky.keysOf(event);
    const control = findControl(node, root);
    if (control && control.dataset.control === 'toggle') {
      const info = readControl(control);
      // The keys held go with it: Ctrl + click on a solo button adds that track to the solos.
      params.once(info, info.value >= 0.5 ? 0 : 1, 'click', { ctrl: keysHeld.ctrlKey || keysHeld.metaKey, shift: keysHeld.shiftKey, alt: keysHeld.altKey });
      return;
    }
    if (control && control.dataset.control === 'choice') {
      // Ctrl + click anywhere on a choice: back to its default (as on a knob).
      if (keysHeld.ctrlKey || keysHeld.metaKey) { params.reset(readControl(control)); return; }
      const stepper = node.closest('[data-choice-step]');
      if (stepper instanceof HTMLElement) {
        params.nudge(readControl(control), Number(stepper.dataset.choiceStep) || 1, 'click', true);
        return;
      }
      const item = node.closest('[data-choice-index]');
      if (item instanceof HTMLElement) {
        params.once(readControl(control), Number(item.dataset.choiceIndex), 'list');
        return;
      }
    }
    const target = node.closest('[data-action]');
    if (!(target instanceof HTMLElement) || !root.contains(target)) return;
    if (target instanceof HTMLButtonElement && target.disabled) return;
    const name = target.getAttribute('data-action');
    if (!name) return;
    const action = actionFrom(name, target, 'action');
    // The keys held go with it (a mixer strip's light: Ctrl + click solos instead of muting).
    action.mods = { ctrl: keysHeld.ctrlKey || keysHeld.metaKey, shift: keysHeld.shiftKey, alt: keysHeld.altKey };
    onAction(name, action);
    // A second click on the same element soon after the first is also a double-click.
    const now = performance.now();
    const dbl = target.dataset.dblaction;
    const isDouble = lastClick.el === target && now - lastClick.at < (keymap ? keymap.drag.doublePressMs : 320);
    lastClick.el = isDouble ? null : target;
    lastClick.at = now;
    if (dbl && isDouble) onAction(dbl, actionFrom(dbl, target, 'dblaction'));
  }, { signal });

  /** The last data-action click, for spotting a double-click. */
  const lastClick = { el: /** @type {HTMLElement|null} */ (null), at: 0 };

  /**
   * An action built from an element's data attributes.
   * @param {string} name
   * @param {HTMLElement} target
   * @param {string} skip   the attribute that named the action (left out of the fields)
   * @returns {Object<string, any>}
   */
  function actionFrom(name, target, skip) {
    /** @type {Object<string, any>} */
    const action = { type: name };
    for (const [key, value] of Object.entries(target.dataset)) {
      if (key !== skip && key !== 'action' && key !== 'dblaction' && key !== 'change') action[key] = value;
    }
    if (target.dataset.param) action.target = { scope: target.dataset.scope || '', param: target.dataset.param };
    return action;
  }

  // A box with data-scroll reports when it scrolls (the mixer's strips: the lines that show where
  // the picked mixer track goes are drawn again). Scrolling does not bubble: heard on the way down.
  root.addEventListener('scroll', (event) => {
    const el = event.target;
    if (!(el instanceof HTMLElement) || !el.dataset.scroll || !root.contains(el)) return;
    onAction(el.dataset.scroll, actionFrom(el.dataset.scroll, el, 'scroll'));
  }, { signal, capture: true, passive: true });

  // A text field with data-live reports its text on every keystroke (a search box):
  // { type: <the data-live value>, value (the text), and its other data fields (batch 1: the
  // Browser's boxes say which list with data-id) }.
  root.addEventListener('input', (event) => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement) || !el.dataset.live) return;
    const action = actionFrom(el.dataset.live, el, 'live');
    action.value = el.value;
    onAction(el.dataset.live, action);
  }, { signal });

  // A typed value in a number box, or a text field with data-change, is kept when the field loses
  // focus or Enter is pressed (input/keyboard.js blurs it on Enter).
  root.addEventListener('change', (event) => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement)) return;
    // A file picker (data-file): the chosen file goes with the action; the picker is emptied so
    // choosing the same file again works.
    if (el.type === 'file' && el.dataset.file) {
      const file = el.files && el.files[0] ? el.files[0] : null;
      el.value = '';
      const action = actionFrom(el.dataset.file, el, 'file');
      action.file = file;
      onAction(el.dataset.file, action);
      return;
    }
    // Named text fields report on focusout (below), also when nothing was typed.
    if (el.dataset.change) return;
    if (el.dataset.control !== 'number') return;
    const text = el.value.trim();
    let typed = parseFloat(text.replace(',', '.'));
    // A number box may name a word that means 0 (data-zero: "m" for the master in a mixer number).
    if (!Number.isFinite(typed) && el.dataset.zero && text && text.toLowerCase().startsWith(el.dataset.zero)) typed = 0;
    if (!Number.isFinite(typed)) { el.value = el.defaultValue; return; }
    params.once(readControl(el), typed, 'type');
  }, { signal });

  // Item 68: the page went into or out of fullscreen. Esc (the browser's own way out) and the button
  // both end here, so the button always shows how things are.
  document.addEventListener('fullscreenchange', () => {
    onAction(ACTION_FULLSCREEN_STATE, { type: ACTION_FULLSCREEN_STATE, on: !!document.fullscreenElement });
  }, { signal });

  // A text field with data-change reports its text whenever it loses focus (Enter blurs it), also
  // when the text did not change: a rename box that was opened and left as it was must still close.
  root.addEventListener('focusout', (event) => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement) || el.type === 'file' || !el.dataset.change) return;
    const action = actionFrom(el.dataset.change, el, 'change');
    action.value = el.value;
    onAction(el.dataset.change, action);
  }, { signal });

  const ready = keymap
    ? Promise.resolve()
    : fetch(new URL('../data/keymap.json', import.meta.url))
      .then((r) => { if (!r.ok) throw new Error('data/keymap.json could not be read'); return r.json(); })
      .then((json) => { keymap = json; })
      // Without the key map, clicks still work; keys and drags stay off. Say so in the console.
      .catch((err) => { console.error('Input: ' + err.message); });

  return {
    registerSurface: pointer.registerSurface,
    octave: keys.octave,
    setOctave: keys.setOctave,
    pcKeys: keys.labels,
    midi,
    ready,
    sticky,
    stop() {
      keys.releaseAll();
      stopper.abort();
    },
  };
}
