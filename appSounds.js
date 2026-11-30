// The part of the app for players' own sounds (song format 7, stage 4a): loading a sound file (or
// samples) into the song, the setting "take sounds from friends", removing and renaming a loaded
// sound, and what the screens need to show (which sounds are here, coming, missing). It also hooks
// the shelf (soundShelf.js) to the engine: the sound thread's wish for a "file:<id>" sound is
// answered from the shelf, and a sound that arrives later plays from the next note on.
// No DOM here: stage 4b's screens call these (until then GAME.debug.sounds does, main.js).

import { canonicalFromChannels } from './engine/sounds/pcm.js';
import { soundUsers, soundLabel } from './song/song.js';
import { decodeSoundFile, shelveSound, soundStates, inUseText, SOUND_TEXT } from './soundShelf.js';
import { saveAcceptSounds } from './save.js';

/** @typedef {import('./song/song.js').Song} Song */
/** @typedef {import('./soundShelf.js').Shelf} Shelf */
/** @typedef {import('./soundShelf.js').SoundState} SoundState */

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
    deps.redraw('top');
    deps.redraw('inst');
  };
  // A sound taken out of the song is let go of in the sound thread too (notes playing it play on).
  let known = new Set(Object.keys(store.song.sounds || {}));
  store.subscribe(() => {
    const now = new Set(Object.keys(store.song.sounds || {}));
    for (const id of known) if (!now.has(id)) { engine.forgetSound('file:' + id); wanted.delete('file:' + id); }
    known = now;
  });

  /**
   * A sound in the canonical form into the song: kept on this PC, one soundAdd edit (none when the
   * song already has it), and the room told this PC holds it.
   * @param {import('./engine/sounds/pcm.js').Pcm} pcm
   * @param {string} name
   * @param {number} resampledFrom
   * @returns {Promise<LoadResult>}
   */
  async function addPcm(pcm, name, resampledFrom) {
    const r = await shelveSound(shelf, store.song, defs.limits, pcm, name);
    if (r.refusal) return { id: '', refusal: r.refusal, note: '', already: false, resampledFrom };
    if (r.edit && !store.request(r.edit)) {
      // The song changed meanwhile (a friend's sound filled it up): say it the plain way.
      return { id: '', refusal: SOUND_TEXT.songFull, note: '', already: false, resampledFrom };
    }
    const room = liveRoom();
    if (room) room.soundsChanged();
    const note = room && !room.status().soundsShared ? SOUND_TEXT.notShared : '';
    if (!shelf.available && !note) return { id: r.id, refusal: '', note: SOUND_TEXT.notKept, already: !r.edit, resampledFrom };
    return { id: r.id, refusal: '', note, already: !r.edit, resampledFrom };
  }

  return {
    /**
     * Load a sound file the player picked (the file button of stage 4b).
     * @param {any} file
     * @returns {Promise<LoadResult>}
     */
    async loadFile(file) {
      const d = await decodeSoundFile(file, defs.limits);
      if (!d.pcm) return { id: '', refusal: d.refusal, note: '', already: false, resampledFrom: 0 };
      return addPcm(d.pcm, d.name, d.resampledFrom);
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
      deps.redraw('top');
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
  };
}
