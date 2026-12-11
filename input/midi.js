// The MIDI part of the input layer (item 57 B): a MIDI keyboard through Web MIDI (Chrome and Edge).
// The only place in the game that listens to a MIDI device. It turns what the keyboard sends into
// the same actions the PC keys send, plus two of its own:
//
//   noteOn     { pitch (0..127), vel (0..1, from the key's velocity), via: 'midi' }
//   noteOff    { pitch, via: 'midi' }            (also a note-on with velocity 0, as keyboards send)
//   pitchBend  { value: -1..1 }                  (0 = the wheel in the middle)
//   modWheel   { value: 0..1 }                   (controller 1)
//   the sustain pedal (controller 64, batch 5b): handed to input/sustain.js through deps.pedal
//              ('midi', down: value 64 or more); it holds back the noteOffs while it is down
//   midiStatus { state, devices: {id, name}[], choice }   whenever how MIDI stands changes:
//              'off' (nothing asked), 'asking' (the browser is asked), 'on', 'unavailable' (this
//              browser has no Web MIDI), 'denied' (the browser or the player said no)
//
// Web MIDI is asked for only when the player picks a keyboard in Settings (use()), never at start
// unless a keyboard was picked before: the browser may show a question the first time. Every
// channel plays (a keyboard on any channel works). Other messages (aftertouch, other controllers)
// are left alone for now.
//
//   const midi = startMidi({ emit, signal })
//   midi.use(choice)     '' = none (lets go of every MIDI note), 'all' = every keyboard plugged in,
//                        or one input's id
//   midi.status()        { state, devices, choice }
//   midi.setRequest(fn)  for checks: the function asked instead of navigator.requestMIDIAccess
//                        (a stand-in MIDI access whose inputs get their messages from the check,
//                        through this same code)

import { ACTION_NOTE_ON, ACTION_NOTE_OFF, ACTION_PITCH_BEND, ACTION_MOD_WHEEL, ACTION_MIDI_STATUS } from './actions.js';

/**
 * @typedef {Object} MidiStatus
 * @property {'off'|'asking'|'on'|'unavailable'|'denied'} state
 * @property {{id: string, name: string}[]} devices   the keyboards plugged in now
 * @property {string} choice                          what use() was last given
 */

/**
 * @typedef {Object} MidiLayer
 * @property {(choice: string) => void} use
 * @property {() => MidiStatus} status
 * @property {(fn: (() => Promise<any>)|null) => void} setRequest
 * @property {() => void} stop
 */

/** The longest name of a keyboard shown (some report long ones). */
const NAME_MAX = 60;

/**
 * @param {{emit: (type: string, fields: Object) => void, signal: AbortSignal, pedal?: (source: string, down: boolean) => void}} deps
 * @returns {MidiLayer}
 */
export function startMidi(deps) {
  const { emit, signal } = deps;
  /** @type {MidiStatus} */
  let st = { state: 'off', devices: [], choice: '' };
  /** @type {any} the MIDI access, once given */
  let access = null;
  /** @type {(() => Promise<any>)|null} */
  let request = null;
  /** inputs this layer listens to, by id */
  /** @type {Map<string, any>} */
  const listening = new Map();
  /** MIDI notes held now (so a switch of keyboard or "none" lets them go) */
  /** @type {Set<number>} */
  const held = new Set();

  /** @returns {(() => Promise<any>)|null} */
  function asker() {
    if (request) return request;
    const nav = /** @type {any} */ (typeof navigator !== 'undefined' ? navigator : null);
    if (!nav || typeof nav.requestMIDIAccess !== 'function') return null;
    return () => nav.requestMIDIAccess({ sysex: false });
  }

  /** @returns {void} */
  function tell() {
    emit(ACTION_MIDI_STATUS, { state: st.state, devices: st.devices.slice(), choice: st.choice });
  }

  /** Lets go of every MIDI note held. @returns {void} */
  function releaseAll() {
    for (const pitch of held) emit(ACTION_NOTE_OFF, { pitch, via: 'midi' });
    held.clear();
    // The pedal lifts too (after the keys: nothing is left held by it).
    if (deps.pedal) deps.pedal('midi', false);
  }

  /**
   * One message from a keyboard.
   * @param {ArrayLike<number>} data
   * @returns {void}
   */
  function message(data) {
    if (!data || data.length < 1) return;
    const kind = data[0] & 0xf0;
    const a = data.length > 1 ? data[1] & 0x7f : 0;
    const b = data.length > 2 ? data[2] & 0x7f : 0;
    if (kind === 0x90 && b > 0) {
      held.add(a);
      emit(ACTION_NOTE_ON, { pitch: a, vel: b / 127, via: 'midi' });
    } else if (kind === 0x80 || (kind === 0x90 && b === 0)) {
      held.delete(a);
      emit(ACTION_NOTE_OFF, { pitch: a, via: 'midi' });
    } else if (kind === 0xe0) {
      const raw = ((b << 7) | a) - 8192;
      emit(ACTION_PITCH_BEND, { value: raw < 0 ? raw / 8192 : raw / 8191 });
    } else if (kind === 0xb0 && a === 1) {
      emit(ACTION_MOD_WHEEL, { value: b / 127 });
    } else if (kind === 0xb0 && a === 64) {
      if (deps.pedal) deps.pedal('midi', b >= 64);
    }
  }

  /**
   * Listens to the inputs the choice names (and stops listening to the others), and reads the
   * list of keyboards plugged in.
   * @returns {void}
   */
  function attach() {
    if (!access || !access.inputs) return;
    /** @type {{id: string, name: string}[]} */
    const devices = [];
    /** @type {Set<string>} */
    const want = new Set();
    for (const input of access.inputs.values()) {
      if (!input || input.state === 'disconnected') continue;
      const id = String(input.id);
      devices.push({ id, name: String(input.name || input.manufacturer || 'MIDI keyboard').slice(0, NAME_MAX) });
      if (st.choice === 'all' || st.choice === id) want.add(id);
    }
    for (const [id, input] of listening) {
      if (want.has(id)) continue;
      input.onmidimessage = null;
      listening.delete(id);
    }
    for (const input of access.inputs.values()) {
      const id = String(input.id);
      if (!want.has(id) || listening.has(id)) continue;
      input.onmidimessage = (/** @type {any} */ event) => { if (!signal.aborted) message(event.data); };
      listening.set(id, input);
    }
    if (listening.size === 0) releaseAll();
    st = { state: 'on', devices, choice: st.choice };
    tell();
  }

  /** Stops listening to every input. @returns {void} */
  function detach() {
    for (const input of listening.values()) input.onmidimessage = null;
    listening.clear();
    releaseAll();
  }

  /**
   * @param {string} choice
   * @returns {void}
   */
  function use(choice) {
    const c = typeof choice === 'string' ? choice : '';
    st = Object.assign({}, st, { choice: c });
    if (c === '') {
      detach();
      st = { state: 'off', devices: st.devices, choice: '' };
      tell();
      return;
    }
    releaseAll();
    if (access) { attach(); return; }
    const ask = asker();
    if (!ask) { st = { state: 'unavailable', devices: [], choice: c }; tell(); return; }
    st = { state: 'asking', devices: [], choice: c };
    tell();
    let promise;
    try {
      promise = Promise.resolve(ask());
    } catch (err) {
      promise = Promise.reject(err);
    }
    promise.then((acc) => {
      if (signal.aborted) return;
      access = acc;
      // A keyboard plugged in or out: the list (and what is listened to) follows.
      if (access) access.onstatechange = () => { if (!signal.aborted && st.choice !== '') attach(); };
      if (st.choice === '') { st = { state: 'off', devices: [], choice: '' }; tell(); return; }
      attach();
    }).catch(() => {
      if (signal.aborted) return;
      st = { state: 'denied', devices: [], choice: st.choice };
      tell();
    });
  }

  signal.addEventListener('abort', () => {
    detach();
    if (access) access.onstatechange = null;
  });

  return {
    use,
    status: () => ({ state: st.state, devices: st.devices.slice(), choice: st.choice }),
    setRequest: (fn) => { request = typeof fn === 'function' ? fn : null; if (access) { detach(); access.onstatechange = null; access = null; } },
    stop: () => { detach(); },
  };
}
