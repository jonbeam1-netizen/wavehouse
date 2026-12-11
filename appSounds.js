// The part of the app for players' own sounds (song format 7, stages 4a and 4b): loading a sound
// file (or samples) into the song, the setting "take sounds from friends", removing and renaming a
// loaded sound, and what the screens need to show (which sounds are here, coming, missing). It also
// hooks the shelf (soundShelf.js) to the engine: the sound thread's wish for a "file:<id>" sound is
// answered from the shelf, and a sound that arrives later plays from the next note on.
//
// The screens' side (stage 4b; no DOM here either; app.js hands every action here first):
//   soundFile        a file the player picked or dropped: read ("reading…" at the place it is for),
//                    put in the song, and given to its sampler, kit pad or a new sampler, in one undo
//                    step. A refusal or a quiet note is shown at that place (uiState.ownSounds.note)
//                    and, when that place is not on screen, as a short note too
//   fileHover        a file from the PC is dragged over a place that takes it (for drawing)
//   soundsAgree      the answer to the question on the way into a room; the way in goes on
//   soundsAccept     the setting switched (in a room the missing sounds are fetched at once)
//   soundsRetry      ask the room again for sounds that did not arrive whole
//   ownSoundRename*, ownSoundRemove   the list of the song's sounds (picker and browser)
//   soundNoteClose   the note at a place closed
// uiState.ownSounds is filled in afresh (refresh) after every change of the song, the shelf, the
// setting and the room, and while sounds travel (at most every SOUND_TICK_MS); the screens are asked
// to redraw only when what they show changed.

import { canonicalFromChannels, pcmToChannels } from './engine/sounds/pcm.js';
import { soundUsers, soundLabel } from './song/song.js';
import { decodeSoundFile, shelveSound, soundStates, inUseText, SOUND_TEXT } from './soundShelf.js';
import { saveAcceptSounds } from './save.js';
import * as A from './input/actions.js';
import { feel } from './feel.js';

/** @typedef {import('./song/song.js').Song} Song */
/** @typedef {import('./soundShelf.js').Shelf} Shelf */
/** @typedef {import('./soundShelf.js').SoundState} SoundState */

/** How often (ms) at most the screens are told that sounds moved while they travel. */
const SOUND_TICK_MS = 120;
/** How long a quiet note about a load stays (ms); a refusal stays until it is closed or the next load. */
const NOTE_MS = 9000;
/** The note for a host that loads a sound while its own setting keeps sounds from being shared. */
const HOST_NOT_SHARED = 'You do not take sounds from friends, so sounds are not shared in your room: the others will not hear this one. Switch "Take sounds from friends" on to share it.';

/**
 * What loading a sound gave.
 * @typedef {Object} LoadResult
 * @property {string} id         the sound's id in the song ('' when refused)
 * @property {string} refusal    '' or the sentence why it was not loaded (show it)
 * @property {string} note       '' or a sentence worth showing although it was loaded (the room does not share sounds)
 * @property {boolean} already   the song already had this very sound (nothing new was added)
 * @property {number} resampledFrom  the file's own rate when it was brought down to 48000, else 0
 */

/**
 * @typedef {Object} SoundDeps
 * @property {any} defs
 * @property {import('./song/store.js').Store} store
 * @property {import('./engine/engine.js').Engine} engine
 * @property {any} settings        the settings object (acceptSounds lives in it)
 * @property {Shelf} shelf
 * @property {() => any} room      the room, or null (app.room())
 * @property {(kind: string) => void} redraw
 * @property {import('./uiState.js').UiState} [ui]   the screens' state (stage 4b)
 * @property {(text: string, error?: boolean) => void} [say]   a short note to the player
 * @property {{soundOnto: Function, padOnto: Function, forgetFile: (id: string) => void, ensureShown: () => void}} [sampler]
 *           appSampler.js: give a sampler or a pad a sound; the pictures of loaded sounds
 * @property {(kind: 'sampler', name: string, gesture: string) => boolean} [addTrack]   a new instrument (app.js)
 * @property {(then: 'host'|'join') => void} [goOn]   go on into the room after the question was answered
 * @property {(trackId: string) => boolean} [shows]   the instrument's window shows (a note there is seen)
 */

/**
 * @param {SoundDeps} deps
 * @returns {Object}
 */
export function createSoundActions(deps) {
  const { defs, store, engine, settings, shelf } = deps;
  /** Bank keys the sound thread asked for that this PC did not have yet. */
  /** @type {Set<string>} */
  const wanted = new Set();

  /** @returns {any} the room when this player is in one, else null */
  function liveRoom() {
    const room = deps.room();
    return room && room.status().role !== 'none' ? room : null;
  }

  /**
   * The samples of a "file:<id>" sound for the engine, when this PC has them and the song names it.
   * @param {string} key
   * @returns {Promise<import('./engine/sounds/pcm.js').Pcm|null>}
   */
  async function source(key) {
    if (typeof key !== 'string' || !key.startsWith('file:')) return null;
    const id = key.slice(5);
    const table = store.song.sounds || {};
    if (!Object.prototype.hasOwnProperty.call(table, id)) return null;
    return shelf.pcm(id, table[id]);
  }

  /**
   * Hand a sound to the sound thread if this PC has it now.
   * @param {string} key
   * @returns {Promise<void>}
   */
  async function feed(key) {
    const pcm = await source(key);
    if (pcm && await engine.addPcmSound(key, pcm)) wanted.delete(key);
  }

  // The engine asks for a sound it lacks once; a missing one is remembered and fed when it arrives.
  engine.soundSource = source;
  engine.onNeedSound = (key) => {
    if (typeof key !== 'string' || !key.startsWith('file:')) return;
    wanted.add(key);
    feed(key);
  };
  shelf.onAdded = (id) => {
    if (wanted.has('file:' + id)) feed('file:' + id);
    // Its picture is fetched afresh (it may have been missing until now).
    if (deps.sampler) { deps.sampler.forgetFile(id); deps.sampler.ensureShown(); }
    refresh();
    deps.redraw('top');
    deps.redraw('inst');
  };
  // A sound taken out of the song is let go of in the sound thread too (notes playing it play on).
  let known = new Set(Object.keys(store.song.sounds || {}));
  store.subscribe(() => {
    const now = new Set(Object.keys(store.song.sounds || {}));
    for (const id of known) if (!now.has(id)) { engine.forgetSound('file:' + id); wanted.delete('file:' + id); }
    known = now;
    refresh();
  });

  // ---------------------------------------------------------------- what the screens show

  /** What the screens last drew, so they redraw only when it changed. */
  let shownKey = '';
  /** A later refresh is asked for (sounds travelling: at most every SOUND_TICK_MS). */
  let tickAsked = false;

  /**
   * The name a player of the room goes by, for "sending to Bo".
   * @param {any} room
   * @param {string} id
   * @returns {string}
   */
  function playerName(room, id) {
    const st = room ? room.status() : null;
    const p = st && Array.isArray(st.players) ? st.players.find((/** @type {any} */ x) => x.id === id) : null;
    return p ? p.name : id === 'host' ? 'the host' : 'a friend';
  }

  /**
   * Fills in uiState.ownSounds afresh and asks the screens that show it to redraw, when it changed.
   * @returns {void}
   */
  function refresh() {
    const ui = deps.ui;
    if (!ui) return;
    const room = liveRoom();
    const tr = room ? room.soundStatus() : null;
    const list = soundStates(store.song, shelf, tr, settings.acceptSounds || '');
    const o = ui.ownSounds;
    o.states = {};
    o.order = [];
    let bytes = 0;
    for (const st of list) { o.states[st.id] = st; o.order.push(st.id); bytes += st.bytes; }
    o.accept = settings.acceptSounds || '';
    o.shared = !!room && room.status().soundsShared;
    o.inRoom = !!room;
    o.kept = shelf.available;
    const table = store.song.sounds || {};
    o.sending = tr ? tr.sending.map((/** @type {any} */ x) => ({
      id: x.id, name: table[x.id] ? table[x.id].name : 'a sound', to: playerName(room, x.to), pct: x.total > 0 ? Math.floor((x.sent / x.total) * 100) : 0,
    })) : [];
    o.use = { bytes, count: list.length, maxBytes: defs.limits.maxSoundsTotalBytes, maxCount: defs.limits.maxSounds };
    const key = JSON.stringify([list.map((x) => [x.id, x.name, x.state, x.state === 'arriving' ? Math.floor((x.got / Math.max(1, x.total)) * 50) : 0, x.why, x.users.length]),
      o.accept, o.shared, o.inRoom, o.sending.map((x) => [x.id, x.to, Math.floor(x.pct / 2)])]);
    if (key === shownKey) return;
    shownKey = key;
    for (const kind of ['seq', 'inst', 'mixer', 'browser', 'top', 'roll', 'title']) deps.redraw(kind);
  }

  /**
   * Sounds are travelling, or the room changed: refresh soon (not on every piece).
   * @returns {void}
   */
  function tick() {
    if (tickAsked) return;
    tickAsked = true;
    setTimeout(() => { tickAsked = false; refresh(); }, feel('soundTickMs', SOUND_TICK_MS));
  }

  /**
   * The key of a place a sound file can be loaded into (uiState.ownSounds.busy and note.place):
   * 'smp:<trackId>' a sampler's own sound, 'pad:<trackId>:<pad>' a kit's pad, 'new' a new sampler,
   * 'song' only into the song's sounds.
   * @param {string} track
   * @param {number} pad
   * @returns {string}
   */
  function placeKey(track, pad) {
    if (track === 'song') return 'song';
    const t = track ? store.song.tracks[track] : null;
    if (!t) return 'new';
    return t.kind === 'drums' ? 'pad:' + t.id + ':' + Math.max(0, pad) : 'smp:' + t.id;
  }

  /** The screens that show a load's place. @returns {void} */
  function redrawPlaces() {
    deps.redraw('inst');
    deps.redraw('browser');
    deps.redraw('seq');
  }

  /**
   * A note at a place (and as a short note too when that place is not on screen).
   * @param {string} place
   * @param {string} text
   * @param {boolean} error
   * @returns {void}
   */
  function note(place, text, error) {
    const ui = deps.ui;
    if (!ui || !text) return;
    const at = performance.now();
    ui.ownSounds.note = { text, error, place, at };
    const trackId = place.startsWith('smp:') ? place.slice(4) : place.startsWith('pad:') ? place.slice(4, place.lastIndexOf(':')) : '';
    const seen = trackId ? !!deps.shows && deps.shows(trackId) : ui.browserOpen && place === 'song';
    if (!seen && deps.say) deps.say(text, error);
    if (!error) setTimeout(() => { if (ui.ownSounds.note && ui.ownSounds.note.at === at) { ui.ownSounds.note = null; redrawPlaces(); } }, feel('soundNoteMs', NOTE_MS));
    redrawPlaces();
  }

  /**
   * Load a file the player picked or dropped into a place: a sampler, a kit's pad, a new sampler,
   * or only the song's sounds. The sound in the song and its use are one undo step.
   * @param {any} file
   * @param {string} track   a track id, '' (a new sampler) or 'song'
   * @param {string} padText '-1', a pad index or 'picked'
   * @returns {Promise<void>}
   */
  async function loadInto(file, track, padText) {
    const ui = deps.ui;
    if (!ui || !file) return;
    const t0 = track && track !== 'song' ? store.song.tracks[track] : null;
    const asked = padText === 'picked' && t0 ? ui.pad[t0.id] || 0 : Number(padText);
    const pad = Number.isFinite(asked) ? asked : -1;
    const place = placeKey(track, pad);
    if (ui.ownSounds.busy) { note(place, 'Still reading the last file. Try again in a moment.', true); return; }
    ui.ownSounds.busy = place;
    ui.ownSounds.note = null;
    ui.ownSounds.why = null;
    redrawPlaces();
    const gesture = 'load-' + store.newId();
    /** @type {LoadResult} */
    let r;
    try {
      r = await api.loadFile(file, gesture);
    } catch (err) {
      r = { id: '', refusal: SOUND_TEXT.notSound, note: '', already: false, resampledFrom: 0 };
    }
    ui.ownSounds.busy = '';
    if (r.refusal) { note(place, r.refusal, true); refresh(); return; }
    /** @type {import('./song/song.js').SoundRef} */
    const ref = { kind: 'file', id: r.id };
    // The place as it is now (the song may have changed while the file was read).
    const t = track && track !== 'song' ? store.song.tracks[track] || null : null;
    const name = store.song.sounds[r.id] ? store.song.sounds[r.id].name : 'Sound';
    let landed = track === 'song' ? 'song' : '';
    if (deps.sampler && track !== 'song') {
      if (t && t.kind === 'sampler') { deps.sampler.soundOnto(t, ref, gesture); landed = 'smp:' + t.id; }
      else if (t && t.kind === 'drums') {
        const p = Math.max(0, pad);
        deps.sampler.padOnto(t, p, ref, gesture);
        ui.pad[t.id] = p;
        landed = 'pad:' + t.id + ':' + p;
      } else if (!t && deps.addTrack && deps.addTrack('sampler', name, gesture)) {
        const now = store.song.tracks[ui.selectedTrack];
        if (now && now.kind === 'sampler') { deps.sampler.soundOnto(now, ref, gesture); landed = 'smp:' + now.id; }
      } else landed = 'song';
    }
    const quiet = r.note
      || (r.resampledFrom > 0 ? 'Loaded. The file had ' + r.resampledFrom + ' samples a second: it was brought down to 48000.' : '')
      || (r.already ? 'This song already had this very sound, so it is used again (no second copy).' : '');
    if (quiet) note(landed || place, quiet, false);
    refresh();
    redrawPlaces();
  }

  /**
   * A sound in the canonical form into the song: kept on this PC, one soundAdd edit (none when the
   * song already has it), and the room told this PC holds it.
   * @param {import('./engine/sounds/pcm.js').Pcm} pcm
   * @param {string} name
   * @param {number} resampledFrom
   * @param {string} [gesture]   join the edit to the ones that use the sound (one undo step)
   * @returns {Promise<LoadResult>}
   */
  async function addPcm(pcm, name, resampledFrom, gesture) {
    const r = await shelveSound(shelf, store.song, defs.limits, pcm, name);
    if (r.refusal) return { id: '', refusal: r.refusal, note: '', already: false, resampledFrom };
    if (r.edit && !store.request(r.edit, gesture ? { gesture } : undefined)) {
      // The song changed meanwhile (a friend's sound filled it up): say it the plain way.
      return { id: '', refusal: SOUND_TEXT.songFull, note: '', already: false, resampledFrom };
    }
    const room = liveRoom();
    if (room) room.soundsChanged();
    // Said to the host in its own words: it is the host's own setting that keeps the sound here.
    const notShared = room && room.status().role === 'host' ? HOST_NOT_SHARED : SOUND_TEXT.notShared;
    const note = room && !room.status().soundsShared ? notShared : '';
    if (!shelf.available && !note) return { id: r.id, refusal: '', note: SOUND_TEXT.notKept, already: !r.edit, resampledFrom };
    return { id: r.id, refusal: '', note, already: !r.edit, resampledFrom };
  }

  const api = {
    /**
     * Load a sound file the player picked.
     * @param {any} file
     * @param {string} [gesture]   join the sound's edit to what uses it (one undo step)
     * @returns {Promise<LoadResult>}
     */
    async loadFile(file, gesture) {
      const d = await decodeSoundFile(file, defs.limits);
      if (!d.pcm) return { id: '', refusal: d.refusal, note: '', already: false, resampledFrom: 0 };
      return addPcm(d.pcm, d.name, d.resampledFrom, gesture);
    },

    /**
     * Load samples made in code (numbers from -1 to 1, one array per channel), as if a file.
     * @param {ArrayLike<number>[]} channels
     * @param {number} rate
     * @param {string} name
     * @returns {Promise<LoadResult>}
     */
    async loadSamples(channels, rate, name) {
      const list = (Array.isArray(channels) ? channels : []).map((c) => (c instanceof Float32Array ? c : Float32Array.from(c)));
      const r = canonicalFromChannels(list, rate, defs.limits);
      if (!r.pcm) return { id: '', refusal: r.refusal, note: '', already: false, resampledFrom: 0 };
      return addPcm(r.pcm, name || 'Sound', r.resampledFrom);
    },

    loadInto,
    refresh,
    /** The room changed, or sounds moved in it (room.onSounds, room.onStatus). @returns {void} */
    roomChanged: tick,

    /**
     * The samples of a loaded sound this PC holds, as numbers from -1 to 1 (for drawing).
     * @param {string} id
     * @returns {Promise<{rate: number, channels: Float32Array[]}|null>}
     */
    async fileSamples(id) {
      const table = store.song.sounds || {};
      if (!Object.prototype.hasOwnProperty.call(table, id) || !shelf.has(id)) return null;
      const pcm = await shelf.pcm(id, table[id]);
      return pcm ? { rate: pcm.rate, channels: pcmToChannels(pcm) } : null;
    },

    /**
     * Every sound of the song and how it stands on this PC (for the sound list and the missing marks).
     * @returns {SoundState[]}
     */
    states() {
      const room = liveRoom();
      return soundStates(store.song, shelf, room ? room.soundStatus() : null, settings.acceptSounds || '');
    },

    /**
     * The setting and the room's sharing, plus what is moving now.
     * @returns {{accept: ''|'yes'|'no', shared: boolean, inRoom: boolean, kept: boolean, transfers: any}}
     */
    status() {
      const room = liveRoom();
      return {
        accept: settings.acceptSounds || '',
        shared: !!room && room.status().soundsShared,
        inRoom: !!room,
        kept: shelf.available,
        transfers: room ? room.soundStatus() : null,
      };
    },

    /**
     * Answer "take sounds from friends" ('yes' / 'no'; '' asks again). Saved, and told to the room.
     * @param {''|'yes'|'no'} answer
     * @returns {void}
     */
    setAccept(answer) {
      const a = answer === 'yes' || answer === 'no' ? answer : '';
      settings.acceptSounds = a;
      saveAcceptSounds(a);
      const room = deps.room();
      if (room) room.setAcceptSounds(a === 'yes');
      refresh();
      deps.redraw('top');
      deps.redraw('title');
    },

    /**
     * Take a loaded sound out of the song (one undo step). Refused while something plays it.
     * @param {string} id
     * @returns {string} '' when removed, else the sentence why not
     */
    remove(id) {
      const users = soundUsers(store.song, id);
      if (users.length > 0) {
        const names = users.map((u) => {
          const t = store.song.tracks[u.trackId];
          const pad = u.pad ? (defs.drums.pads.find((/** @type {any} */ p) => p.id === u.pad) || { name: u.pad }).name : '';
          return (t ? t.name : u.trackId) + (pad ? ' (' + pad + ')' : '');
        });
        return inUseText(names);
      }
      return store.request({ op: 'soundRemove', id }) ? '' : 'That sound is not in this song.';
    },

    /**
     * @param {string} id
     * @param {string} name
     * @returns {boolean}
     */
    rename(id, name) {
      return store.request({ op: 'soundSet', id, key: 'name', value: String(name || '') });
    },

    /**
     * The name a sound shows (built-in or loaded).
     * @param {any} ref
     * @returns {string}
     */
    label(ref) {
      return soundLabel(defs, ref, store.song);
    },

    /** The ids of every sound this PC holds. @returns {string[]} */
    held: () => shelf.ids(),

    /**
     * The screens' actions of this part (stage 4b). Returns false for the ones it does not know.
     * @param {string} type
     * @param {any} a
     * @returns {boolean}
     */
    handle(type, a) {
      const ui = deps.ui;
      if (!ui) return false;
      switch (type) {
        case A.ACTION_SOUND_FILE:
          // A file picked from the sound picker closes it: the load shows in the window.
          ui.soundMenu = null;
          loadInto(a.file || null, String(a.track || ''), String(a.pad === undefined || a.pad === '' ? '-1' : a.pad));
          deps.redraw('inst');
          return true;
        case A.ACTION_FILE_HOVER:
          ui.fileHover = String(a.zone || '');
          redrawPlaces();
          return true;
        case A.ACTION_SOUNDS_AGREE: {
          const then = ui.agree ? ui.agree.then : null;
          ui.agree = null;
          api.setAccept(a.answer === 'yes' ? 'yes' : 'no');
          if (then && deps.goOn) deps.goOn(then);
          return true;
        }
        case A.ACTION_SOUNDS_ACCEPT:
          api.setAccept(String(a.on) === '1' ? 'yes' : 'no');
          return true;
        case A.ACTION_SOUNDS_RETRY: {
          const room = liveRoom();
          if (room && typeof room.retrySounds === 'function') room.retrySounds();
          refresh();
          return true;
        }
        case A.ACTION_OWN_SOUND_RENAME_START:
          ui.ownSounds.renaming = String(a.id || '');
          ui.ownSounds.why = null;
          deps.redraw('inst');
          deps.redraw('browser');
          return true;
        case A.ACTION_OWN_SOUND_RENAME: {
          const id = String(a.id || '');
          const name = String(a.value || '').replace(/\s+/g, ' ').trim().slice(0, 40);
          ui.ownSounds.renaming = '';
          const e = (store.song.sounds || {})[id];
          if (e && name && name !== e.name) api.rename(id, name);
          deps.redraw('inst');
          deps.redraw('browser');
          return true;
        }
        case A.ACTION_OWN_SOUND_REMOVE: {
          const id = String(a.id || '');
          const why = api.remove(id);
          ui.ownSounds.why = why ? { id, text: why } : null;
          deps.redraw('inst');
          deps.redraw('browser');
          return true;
        }
        case A.ACTION_SOUND_NOTE_CLOSE:
          ui.ownSounds.note = null;
          redrawPlaces();
          return true;
        default:
          return false;
      }
    },
  };
  return api;
}
