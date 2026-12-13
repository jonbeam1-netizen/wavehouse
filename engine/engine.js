// The sound engine, page side (see ARCHITECTURE.md "The engine"). It starts the sound thread
// (engine/worklet/processor.js), hands it the song, passes on every edit, note and session op, and
// owns the master volume and mute. Wavetables are built by a worker (engine/tables/tableWorker.js),
// never on this thread or the sound thread. It knows nothing about the screens (build rule 3).
import {
  PROCESSOR_NAME, MSG_EDIT, MSG_SONG, MSG_SESSION, MSG_NOTE_ON, MSG_NOTE_OFF, MSG_ALL_OFF, MSG_TABLE,
  MSG_METER, MSG_NEED_TABLES, MSG_PROBLEM, MSG_BUILD_TABLE, MSG_TABLE_BUILT, MSG_WATCH, MSG_WATCH_FX, MSG_SESSION_ALL,
  MSG_SOUND_ADD, MSG_SOUND_FORGET, MSG_NEED_SOUNDS, MSG_SOUND_INIT, MSG_MAKE_SOUND, MSG_SOUND_MADE, MSG_MAKE_FILE_SOUND,
  MSG_BEND, MSG_MOD_WHEEL, MSG_CLICK, MSG_COUNT_IN, MSG_NOTE_AT, MSG_PREVIEW, MSG_PREVIEW_STOP,
} from './messages.js';
import { readyFromPcm, canonicalFromChannels } from './sounds/pcm.js';
import { soundHash } from './sounds/levels.js';
import { applySession, createSession } from '../song/session.js';
import { soundKey, placementSilent } from '../song/song.js';
import { encodeWav } from './wav.js';
import { mixerRoutes } from '../song/routes.js';

/** @typedef {import('./messages.js').Meter} Meter */
/** @typedef {import('./messages.js').TimedEvent} TimedEvent */
/** @typedef {import('./tables/builder.js').BuiltTable} BuiltTable */
/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */

/**
 * What the engine can tell the rest of the game about itself.
 * @typedef {Object} EngineInfo
 * @property {'off'|'starting'|'running'|'failed'} status
 * @property {boolean} muted
 * @property {number} volume
 * @property {number} sampleRate      0 until the engine has started
 * @property {number} voices          notes sounding now (from the last meter)
 * @property {number} load            share of real time the sound thread is busy (0.5 = half)
 * @property {number} tablesBuilt     wavetables built so far
 * @property {number} problems        voices that went bad and were reset (should stay 0)
 * @property {number} notesStarted    notes asked for with noteOn
 * @property {number} notesFinished   notes that have sounded all the way out
 * @property {number} lastNotePeak    loudest sample the sound thread made since the last noteOn
 *                                    (measured before mute, so a muted test still proves sound was made)
 * @property {string} error           why starting failed, or ''
 */

/**
 * The raw data the engine needs besides Defs (from dataLoader.js).
 * @typedef {Object} EngineData
 * @property {any} wavetables  data/wavetables.json
 * @property {any} tuning      data/tuning.json
 */

/** The values used when data/tuning.json engine has no such key (it is not loaded yet, or a check
 *  hands in its own). masterGlideMs: the master volume glides this long to a new value (so mute
 *  never clicks); waitingNotesMax: item 26, the most keys kept while the sound thread starts (more
 *  are dropped); lateOffsGiveUpMs: keys let go before their instrument was heard are sent anyway
 *  after this long. */
const TUNE_FALLBACK = Object.freeze({ masterGlideMs: 15, waitingNotesMax: 64, lateOffsGiveUpMs: 3000 });

/** Sample rate of offline renders (checks, and later the WAV export). */
const OFFLINE_RATE = 48000;
/** Item 119: how many of the latest samples (per side) a scope can read at once (about 21 ms). */
export const SCOPE_SAMPLES = 1024;

/**
 * Builds wavetables from their recipes in a worker and keeps them, so each one is built once.
 */
class TableMaker {
  /**
   * @param {EngineData} data
   */
  constructor(data) {
    this.recipes = data.wavetables.tables || [];
    this.subRecipe = data.wavetables.sub;
    this.sizes = data.tuning.tables;
    /** @type {Map<string, Promise<BuiltTable>>} by recipe id */
    this.cache = new Map();
    /** @type {Map<number, (table: BuiltTable|null, error?: string) => void>} */
    this.jobs = new Map();
    this.nextJob = 1;
    this.built = 0;
    /** @type {Worker|null} */
    this.worker = null;
    try {
      this.worker = new Worker(new URL('./tables/tableWorker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (event) => {
        const msg = event.data;
        if (!msg || msg.type !== MSG_TABLE_BUILT) return;
        const done = this.jobs.get(msg.job);
        this.jobs.delete(msg.job);
        if (done) done(msg.table, msg.error);
      };
    } catch (err) {
      this.worker = null;
    }
  }

  /**
   * @param {any} recipe
   * @returns {Promise<BuiltTable>}
   */
  build(recipe) {
    const key = String(recipe.id);
    let promise = this.cache.get(key);
    if (promise) return promise;
    promise = new Promise((resolve, reject) => {
      const done = (/** @type {BuiltTable|null} */ table, /** @type {string|undefined} */ error) => {
        if (table) { this.built++; resolve(table); } else reject(new Error(error || 'wavetable could not be built: ' + key));
      };
      if (this.worker) {
        const job = this.nextJob++;
        this.jobs.set(job, done);
        this.worker.postMessage({ type: MSG_BUILD_TABLE, job, recipe, sizes: this.sizes });
      } else {
        // No module workers in this browser: build here once, as a last resort (a short pause).
        import('./tables/builder.js').then((m) => done(m.buildTable(recipe, this.sizes))).catch((e) => done(null, String(e)));
      }
    });
    this.cache.set(key, promise);
    return promise;
  }

  /**
   * @param {number} index  position in data/wavetables.json "tables"
   * @returns {Promise<BuiltTable>|null}
   */
  table(index) {
    const recipe = this.recipes[index];
    return recipe ? this.build(recipe) : null;
  }

  /** @returns {Promise<BuiltTable>} the sub oscillator's shapes */
  sub() {
    return this.build(this.subRecipe);
  }

  /**
   * Builds several tables and returns them by index.
   * @param {number[]} indices
   * @returns {Promise<Object<string, BuiltTable>>}
   */
  async many(indices) {
    /** @type {Object<string, BuiltTable>} */
    const out = {};
    const list = [...new Set(indices)].filter((i) => this.recipes[i]);
    const tables = await Promise.all(list.map((i) => /** @type {Promise<BuiltTable>} */ (this.table(i))));
    list.forEach((i, k) => { out[i] = tables[k]; });
    return out;
  }
}

/**
 * A sound ready for the bank (engine/sounds/maker.js ReadySound). A recorded sound with velocity
 * layers (item 123, data/sounds.json make.from 'file') also carries `layers`, soft to hard, each
 * with the hardest velocity it plays (`upTo`); its own rate, peak and levels are the hardest layer's.
 * @typedef {{rate: number, peak: number, hash: string, levels: Float32Array[][], layers?: SoundLayer[]}} ReadySound
 */

/**
 * One velocity layer of a recorded sound.
 * @typedef {{upTo: number, rate: number, peak: number, levels: Float32Array[][]}} SoundLayer
 */

/** What a recorded sound file of the game itself may be (more room than a player's own file). */
const OWN_FILE_LIMITS = Object.freeze({ maxSoundSeconds: 30, maxSoundBytes: 16000000 });

/**
 * Decodes a sound file (bytes) at its own rate with the browser's decoder, on the page (an
 * OfflineAudioContext of that rate, so nothing is resampled).
 * @param {ArrayBuffer} bytes
 * @param {number} rate
 * @returns {Promise<Float32Array[]>}
 */
async function decodeOwnFile(bytes, rate) {
  const G = /** @type {any} */ (globalThis);
  const Ctx = G.OfflineAudioContext || G.webkitOfflineAudioContext;
  if (!Ctx) throw new Error('this browser cannot decode sound files');
  const ctx = new Ctx(1, 1, rate);
  /** @type {AudioBuffer} */
  const audio = await new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(bytes, resolve, reject);
    if (p && typeof p.then === 'function') p.then(resolve, reject);
  });
  /** @type {Float32Array[]} */
  const out = [];
  for (let c = 0; c < audio.numberOfChannels; c++) out.push(audio.getChannelData(c).slice());
  return out;
}

/**
 * Makes the built-in sounds of the sound bank (data/sounds.json) in a worker, lazily (the first
 * time a song uses one) and keeps them, so each is made once per visit.
 */
class SoundMaker {
  /**
   * @param {Defs} defs
   * @param {EngineData} data
   */
  constructor(defs, data) {
    this.setup = { defs, wavetables: data.wavetables, tuning: data.tuning };
    /** @type {Map<string, Promise<ReadySound>>} by built-in sound id */
    this.cache = new Map();
    /** @type {Map<number, (sound: ReadySound|null, error?: string) => void>} */
    this.jobs = new Map();
    this.nextJob = 1;
    this.made = 0;
    /** milliseconds spent making sounds so far (in the worker, as the page saw it) */
    this.ms = 0;
    /** @type {Worker|null} */
    this.worker = null;
    /** @type {((id: string) => ReadySound)|null} the page's own maker, when module workers are missing */
    this.local = null;
    try {
      this.worker = new Worker(new URL('./sounds/soundWorker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (event) => {
        const msg = event.data;
        if (!msg || msg.type !== MSG_SOUND_MADE) return;
        const done = this.jobs.get(msg.job);
        this.jobs.delete(msg.job);
        if (done) done(msg.sound, msg.error);
      };
      this.worker.postMessage({ type: MSG_SOUND_INIT, defs, wavetables: data.wavetables, tuning: data.tuning });
    } catch (err) {
      this.worker = null;
    }
  }

  /**
   * A built-in sound by id (made the first time).
   * @param {string} id
   * @returns {Promise<ReadySound>}
   */
  get(id) {
    let promise = this.cache.get(id);
    if (promise) return promise;
    const t0 = performance.now();
    const sounds = this.setup.defs.sounds;
    const def = sounds && Object.prototype.hasOwnProperty.call(sounds.byId, id) ? sounds.byId[id] : null;
    const make = def ? /** @type {any} */ (def.make) : null;
    // Item 123: a recorded sound kept with the game, fetched and decoded only now (lazily).
    if (make && make.from === 'file') promise = this.fromFiles(id, make);
    else promise = new Promise((resolve, reject) => {
      const done = (/** @type {ReadySound|null} */ sound, /** @type {string|undefined} */ error) => {
        this.ms += performance.now() - t0;
        if (sound) { this.made++; resolve(sound); } else reject(new Error(error || 'sound could not be made: ' + id));
      };
      if (this.worker) {
        const job = this.nextJob++;
        this.jobs.set(job, done);
        this.worker.postMessage({ type: MSG_MAKE_SOUND, job, id });
      } else {
        // No module workers in this browser: make it here, as a last resort (a short pause).
        import('./sounds/maker.js').then((m) => {
          if (!this.local) this.local = m.createMaker(this.setup);
          done(this.local(id));
        }).catch((e) => done(null, String(e)));
      }
    });
    // A sound that failed may be asked for again later.
    promise.catch(() => { if (this.cache.get(id) === promise) this.cache.delete(id); });
    this.cache.set(id, promise);
    return promise;
  }

  /**
   * Item 123: a recorded built-in sound (data/sounds.json make.from 'file'): every velocity layer's
   * file is fetched from data/, decoded on the page at the files' own rate, and its levels made in
   * the worker like a player's own sound. The hardest layer is the sound itself (a sampler plays it).
   * @param {string} id
   * @param {any} make   { rate, gainDb, layers: [{ file, upTo }] }
   * @returns {Promise<ReadySound>}
   */
  async fromFiles(id, make) {
    const t0 = performance.now();
    const list = Array.isArray(make.layers) ? make.layers.filter((l) => l && typeof l.file === 'string' && l.file !== '') : [];
    if (list.length === 0) throw new Error('sound ' + id + ': no files');
    const rate = typeof make.rate === 'number' && make.rate >= 8000 && make.rate <= 96000 ? make.rate : 44100;
    // gainDb: how much louder than the file it plays (a recorded hit has sharper peaks than our own
    // drums for the same loudness; the files stay under full scale, the bank keeps floats).
    const gain = typeof make.gainDb === 'number' && Math.abs(make.gainDb) <= 24 ? Math.pow(10, make.gainDb / 20) : 1;
    /** @type {string[]} */
    const hashes = [];
    const layers = await Promise.all(list.map(async (/** @type {any} */ layer, /** @type {number} */ k) => {
      const response = await fetch(new URL('../data/' + layer.file, import.meta.url));
      if (!response.ok) throw new Error('data/' + layer.file + ' could not be read');
      const channels = await decodeOwnFile(await response.arrayBuffer(), rate);
      const r = canonicalFromChannels(channels, rate, OWN_FILE_LIMITS);
      if (!r.pcm) throw new Error('data/' + layer.file + ': ' + r.refusal);
      const ready = await this.fromPcm('builtin:' + id, r.pcm);
      if (gain !== 1) {
        for (const lv of ready.levels) for (const ch of lv) for (let i = 0; i < ch.length; i++) ch[i] *= gain;
        ready.peak *= gain;
      }
      hashes[k] = soundHash({ rate: ready.rate, channels: ready.levels[0] });
      const upTo = typeof layer.upTo === 'number' && layer.upTo > 0 ? Math.min(1, layer.upTo) : 1;
      return { upTo, rate: ready.rate, peak: ready.peak, levels: ready.levels };
    }));
    const top = layers[layers.length - 1];
    top.upTo = 1;
    this.made++;
    this.ms += performance.now() - t0;
    return { rate: top.rate, peak: top.peak, hash: hashes.join('.'), levels: top.levels, layers };
  }

  /**
   * A player's own sound made ready for the bank (its levels), in the worker. Not kept: a file sound
   * is made again each time it is needed (it may be big, and the page keeps its samples anyway).
   * @param {string} key   "file:<id>"
   * @param {import('./sounds/pcm.js').Pcm} pcm   not changed (a copy goes to the worker)
   * @returns {Promise<ReadySound>}
   */
  fromPcm(key, pcm) {
    const t0 = performance.now();
    return new Promise((resolve, reject) => {
      const done = (/** @type {ReadySound|null} */ sound, /** @type {string|undefined} */ error) => {
        this.ms += performance.now() - t0;
        if (sound) resolve(sound); else reject(new Error(error || 'sound could not be made: ' + key));
      };
      if (this.worker) {
        const job = this.nextJob++;
        this.jobs.set(job, done);
        const copy = { rate: pcm.rate, channels: pcm.channels, frames: pcm.frames, data: pcm.data.slice() };
        this.worker.postMessage({ type: MSG_MAKE_FILE_SOUND, job, key, pcm: copy }, [copy.data.buffer]);
      } else {
        try {
          const n = this.setup.tuning && this.setup.tuning.engine ? this.setup.tuning.engine.sounds : {};
          done(Object.assign(readyFromPcm(pcm, n), { hash: key }));
        } catch (e) {
          done(null, String(e));
        }
      }
    });
  }
}

/**
 * One stem of renderStems (batch 6).
 * @typedef {Object} StemOut
 * @property {import('./worklet/processor.js').StemTap} tap
 * @property {number} peak                 its loudest sample (0: silent)
 * @property {number} seconds
 * @property {Blob|null} blob              its WAV, or null when it is under the silent peak
 * @property {Float32Array[]} [channels]   left and right (keepChannels only)
 */

/**
 * Batch 6: the places a stem render taps, in the mixer's order: every instrument that plays straight into the master
 * (by the song's track order), then every numbered mixer track that some instrument reaches and that sends sound
 * straight into the master. The engine's own rule for a track's mixer number is used (one out of range = the master).
 * @param {Song} song
 * @param {Defs} defs
 * @returns {import('./worklet/processor.js').StemTap[]}
 */
export function stemTaps(song, defs) {
  const count = Math.max(0, Math.round(defs.limits.mixerTracks || 0));
  /** @type {import('./worklet/processor.js').StemTap[]} */
  const taps = [];
  /** @type {boolean[]} */
  const fed = [];
  for (let k = 0; k <= count; k++) fed.push(false);
  /** @type {number[]} */
  const todo = [];
  for (const id of song.trackOrder || []) {
    const t = song.tracks[id];
    if (!t) continue;
    const k = typeof t.mixer === 'number' && t.mixer >= 1 && t.mixer <= count ? t.mixer : 0;
    if (k === 0) taps.push({ kind: 'track', id });
    else if (!fed[k]) { fed[k] = true; todo.push(k); }
  }
  while (todo.length > 0) {
    const k = /** @type {number} */ (todo.pop());
    for (const r of mixerRoutes(song, k)) {
      if (r.to >= 1 && r.to <= count && !fed[r.to]) { fed[r.to] = true; todo.push(r.to); }
    }
  }
  for (let k = 1; k <= count; k++) {
    if (fed[k] && mixerRoutes(song, k).some((r) => r.to === 0)) taps.push({ kind: 'bus', mixer: k });
  }
  return taps;
}

/**
 * @param {ReadySound} s
 * @returns {ReadySound} a copy whose arrays can be handed over without losing ours
 */
function copySound(s) {
  if (!s.layers) return { rate: s.rate, peak: s.peak, hash: s.hash, levels: s.levels.map((lv) => lv.map((ch) => ch.slice())) };
  // A layered sound: its own levels are the hardest layer's (one copy, shared).
  const layers = s.layers.map((l) => ({ upTo: l.upTo, rate: l.rate, peak: l.peak, levels: l.levels.map((lv) => lv.map((ch) => ch.slice())) }));
  const top = layers[layers.length - 1];
  return { rate: top.rate, peak: top.peak, hash: s.hash, levels: top.levels, layers };
}

/**
 * @param {ReadySound} s
 * @returns {ArrayBuffer[]} every array of a sound, to hand over
 */
function soundBuffers(s) {
  /** @type {ArrayBuffer[]} */
  const out = [];
  for (const lv of s.levels) for (const ch of lv) out.push(/** @type {ArrayBuffer} */ (ch.buffer));
  // A layered sound's layers (the hardest shares its arrays with the sound's own levels: once only).
  for (const l of s.layers || []) for (const lv of l.levels) for (const ch of lv) if (!out.includes(/** @type {ArrayBuffer} */ (ch.buffer))) out.push(/** @type {ArrayBuffer} */ (ch.buffer));
  return out;
}

/**
 * The bank keys of the sounds a track plays: a sampler's sound, a kit's pad sounds.
 * @param {any} track
 * @param {string[]} out
 * @returns {void}
 */
function soundsOfTrack(track, out) {
  if (!track || typeof track !== 'object') return;
  const key = soundKey(track.sound);
  if (key) out.push(key);
  if (track.padSounds && typeof track.padSounds === 'object') {
    for (const pad of Object.keys(track.padSounds)) { const k = soundKey(track.padSounds[pad]); if (k) out.push(k); }
  }
}

/**
 * The bank keys of every sound a song plays.
 * @param {Song} song
 * @returns {string[]}
 */
export function soundsInSong(song) {
  /** @type {string[]} */
  const out = [];
  for (const id of song.trackOrder || []) soundsOfTrack(song.tracks[id], out);
  return out;
}

/**
 * Sounds named inside edits (offline renders make them before the render starts).
 * @param {any} edit
 * @param {string[]} out
 * @returns {void}
 */
function soundsInEdit(edit, out) {
  if (!edit || typeof edit !== 'object') return;
  if (edit.op === 'trackAdd' || edit.op === 'trackRestore') soundsOfTrack(edit.track, out);
  if (edit.op === 'trackSet' && edit.key === 'sound') { const k = soundKey(edit.value); if (k) out.push(k); }
  if (edit.op === 'padSound') { const k = soundKey(edit.sound); if (k) out.push(k); }
  if (edit.op === 'patchLoad') soundsOfTrack({ sound: edit.sound, padSounds: edit.padSounds }, out);
  if (edit.op === 'batch' && Array.isArray(edit.edits)) for (const e of edit.edits) soundsInEdit(e, out);
}

/**
 * @param {BuiltTable} t
 * @returns {BuiltTable} a copy whose numbers can be handed over without losing ours
 */
function copyTable(t) {
  return { id: t.id, frames: t.frames, size: t.size, levels: t.levels, data: t.data.slice() };
}

/**
 * Which wavetables a song plays: the table of every switched-on oscillator of every synth track.
 * With `all`, every oscillator's table counts, on or off (offline renders, where a later edit may
 * switch one on).
 * @param {Song} song
 * @param {boolean} all
 * @returns {number[]}
 */
function tablesInSong(song, all) {
  /** @type {number[]} */
  const out = [];
  for (const id of song.trackOrder || []) {
    const track = song.tracks[id];
    if (!track || track.kind !== 'synth') continue;
    for (let o = 1; o <= 3; o++) {
      if (all || track.params['osc' + o + '.on'] >= 0.5) out.push(Math.round(track.params['osc' + o + '.table']));
    }
  }
  return out;
}

/**
 * Wavetables named inside edits (offline renders build them before the render starts).
 * @param {any} edit
 * @param {number[]} out
 * @returns {void}
 */
function tablesInEdit(edit, out) {
  if (!edit || typeof edit !== 'object') return;
  if (edit.op === 'paramSet' && /^osc\d\.table$/.test(edit.param)) out.push(Math.round(edit.value));
  if (edit.op === 'patchLoad' && edit.params) {
    for (const key of Object.keys(edit.params)) if (/^osc\d\.table$/.test(key)) out.push(Math.round(edit.params[key]));
  }
  if ((edit.op === 'trackAdd' || edit.op === 'trackRestore') && edit.track && edit.track.params) {
    for (let o = 1; o <= 3; o++) {
      const v = edit.track.params['osc' + o + '.table'];
      if (typeof v === 'number') out.push(Math.round(v));
    }
  }
  if (edit.op === 'batch' && Array.isArray(edit.edits)) for (const e of edit.edits) tablesInEdit(e, out);
}

export class Engine {
  /**
   * @param {{muted: boolean, volume: number, data?: EngineData}} options
   */
  constructor(options) {
    /** @type {EngineData|null} */
    this.data = options.data || null;
    /** @type {TableMaker|null} */
    this.tables = null;
    /** @type {AudioContext|null} */
    this.context = null;
    /** @type {AudioWorkletNode|null} */
    this.node = null;
    /** @type {GainNode|null} */
    this.master = null;
    /** @type {AnalyserNode|null} listens after the master volume: what actually goes to the speakers */
    this.analyser = null;
    /** @type {Float32Array|null} */
    this.analyserBuffer = null;
    // Item 119: the scope's listeners (the left and the right of the music, before this player's
    // volume), made only while a screen asks for them; disconnected again when it stops asking.
    /** @type {boolean} */
    this.scopeWanted = false;
    /** @type {{split: ChannelSplitterNode, left: AnalyserNode, right: AnalyserNode}|null} */
    this.scopeTap = null;
    /** @type {Promise<void>|null} */
    this.starting = null;
    /** @type {Song|null} a song given to replaceSong before the sound thread was up */
    this.pendingSong = null;
    this.session = createSession();
    /** @type {{position: number|undefined, at: number}|null} where play should start, and when that was said */
    this.startPosition = null;
    this.lastNoteAt = 0;
    /** the track whose mod sources the meter carries ('' for none) */
    this.watched = '';
    /** item 116: the open effect windows' effect ids, joined (what the sound thread was told last) */
    this.watchedFx = '';
    /** @type {EngineInfo} */
    this.state = {
      status: 'off', muted: options.muted, volume: Math.min(1, Math.max(0, options.volume)), sampleRate: 0,
      voices: 0, load: 0, tablesBuilt: 0, problems: 0,
      notesStarted: 0, notesFinished: 0, lastNotePeak: 0, error: '',
    };
    /** @type {(info: EngineInfo) => void} called whenever the status or a finished note changes info() */
    this.onChange = () => {};
    /** @type {(meter: Meter) => void} about 30 times a second while the engine runs */
    this.onMeter = () => {};
    /**
     * @type {(at: {tag: number, on: boolean, step: number, playing: boolean}) => void} where a tagged
     * live note was played (item 57 A, recording; MSG_NOTE_AT)
     */
    this.onNoteAt = () => {};
    /** the metronome is on (item 57 C); kept here so a sound thread started later gets it too */
    this.clickOn = false;
    /** @type {string[]} what the sound thread reported as wrong (kept short) */
    this.problemsSeen = [];
    /**
     * Item 26: keys played while the sound thread is still starting (right after New song). They
     * are kept here, in order, and played the moment it is up, instead of being lost.
     * @type {{type: string, trackId: string, pitch: number, vel?: number, tag?: number}[]}
     */
    this.waitingNotes = [];
    /** @type {any[]|null} item 26: key releases held until the sound thread's first meter */
    this.lateOffs = null;
    /**
     * Item 26: the keys played from waitingNotes ("trackId pitch") whose instrument has not been
     * heard yet. A key let go in that time (after the sound thread was made, before its first
     * sound) is held in lateOffs too, so a quick tap is not cut before it sounds.
     * @type {Set<string>}
     */
    this.earlyKeys = new Set();
    /** @type {SoundMaker|null} makes the built-in sounds (made with the defs on the first start or render) */
    this.sounds = null;
    /** @type {Defs|null} */
    this.defs = null;
    /**
     * Called when the sound thread wants a sound that is not built in (a player's own file, the next
     * stage): the game finds its samples and hands them over with addSound(key, sound). Until
     * then notes that need it are silent.
     * @type {(key: string) => void}
     */
    this.onNeedSound = () => {};
    /**
     * Where a player's own sound's samples come from when a song starts or renders (song format 7):
     * the game's sound shelf (soundShelf.js) answers with the canonical samples, or null when this PC
     * does not have them (the sound is then silent until addPcmSound brings it).
     * @type {((key: string) => Promise<import('./sounds/pcm.js').Pcm|null>)|null}
     */
    this.soundSource = null;
  }

  /**
   * The built-in sound maker, made once with the defs.
   * @param {Defs} defs
   * @returns {Promise<SoundMaker>}
   */
  async soundMaker(defs) {
    const data = await this.getData();
    if (!this.sounds) { this.defs = defs; this.sounds = new SoundMaker(defs, data); }
    return this.sounds;
  }

  /**
   * The sounds for these bank keys, made or taken from the cache, as copies (for processorOptions).
   * A key that is not a built-in sound, or one that cannot be made, is left out (silence).
   * @param {Defs} defs
   * @param {string[]} keys
   * @returns {Promise<Object<string, ReadySound>>}
   */
  async soundsFor(defs, keys) {
    /** @type {Object<string, ReadySound>} */
    const out = {};
    // The defs are kept even when nothing is needed yet: a sound asked for later is made with them.
    if (!this.defs) this.defs = defs;
    const wanted = [...new Set(keys)].filter((key) => key.startsWith('builtin:') || (key.startsWith('file:') && !!this.soundSource));
    if (wanted.length === 0) return out;
    const maker = await this.soundMaker(defs);
    for (const key of wanted) {
      try {
        if (key.startsWith('builtin:')) { out[key] = await maker.get(key.slice(8)); continue; }
        // A player's own sound this PC has: made ready now. One it lacks is left out (silence).
        const pcm = this.soundSource ? await this.soundSource(key) : null;
        if (pcm) out[key] = await maker.fromPcm(key, pcm);
      } catch (err) {
        this.problemsSeen.push(String(err));
      }
    }
    return out;
  }

  /**
   * Hands sounds the sound thread asked for to it: built-in ones are made (once); others go to
   * onNeedSound.
   * @param {string[]} keys
   * @returns {Promise<void>}
   */
  async sendSounds(keys) {
    for (const key of keys || []) {
      if (typeof key !== 'string') continue;
      if (!key.startsWith('builtin:')) { this.onNeedSound(key); continue; }
      if (!this.defs) continue;
      try {
        const sound = await (await this.soundMaker(this.defs)).get(key.slice(8));
        this.addSound(key, copySound(sound));
      } catch (err) {
        this.problemsSeen.push(String(err));
      }
    }
  }

  /**
   * Puts a sound into the sound thread's bank (its arrays are handed over: do not use them after).
   * The way in for any sound: built-in ones, and the next stage's decoded files.
   * @param {string} key   "builtin:<id>" or (later) "file:<id>"
   * @param {{rate: number, peak?: number, levels: Float32Array[][]}} sound
   * @returns {void}
   */
  addSound(key, sound) {
    if (this.node) this.node.port.postMessage({ type: MSG_SOUND_ADD, key, sound }, soundBuffers(/** @type {any} */ (sound)));
  }

  /**
   * Puts a player's own sound into the sound thread's bank (song format 7): its levels are made in
   * the sound worker first. Before the engine has started this does nothing (start() asks
   * soundSource for every sound the song plays).
   * @param {string} key   "file:<id>"
   * @param {import('./sounds/pcm.js').Pcm} pcm   the canonical samples (not changed)
   * @returns {Promise<boolean>} true when it was handed to the sound thread
   */
  async addPcmSound(key, pcm) {
    if (!this.node || !this.defs) return false;
    try {
      const sound = await (await this.soundMaker(this.defs)).fromPcm(key, pcm);
      if (!this.node) return false;
      this.addSound(key, sound);
      return true;
    } catch (err) {
      this.problemsSeen.push(String(err));
      return false;
    }
  }

  /**
   * The sound thread's bank forgets a sound (notes playing it play on; tracks using it ask again).
   * @param {string} key
   * @returns {void}
   */
  forgetSound(key) {
    if (this.node) this.node.port.postMessage({ type: MSG_SOUND_FORGET, key });
  }

  /**
   * A built-in sound's samples, for drawing it (a copy; works before start(), no sound needed).
   * @param {Defs} defs
   * @param {string} id   a built-in sound id
   * @returns {Promise<{rate: number, peak: number, hash: string, channels: Float32Array[]}>}
   */
  async getSound(defs, id) {
    const s = await (await this.soundMaker(defs)).get(id);
    return { rate: s.rate, peak: s.peak, hash: s.hash, channels: s.levels[0].map((ch) => ch.slice()) };
  }

  /** @returns {EngineInfo} a copy, safe to keep */
  info() {
    if (this.tables) this.state.tablesBuilt = this.tables.built;
    return { ...this.state };
  }

  /** @returns {Promise<EngineData>} */
  async getData() {
    if (!this.data) {
      const get = async (/** @type {string} */ name) => {
        const response = await fetch(new URL('../data/' + name, import.meta.url));
        if (!response.ok) throw new Error('data/' + name + ' could not be read');
        return response.json();
      };
      const [wavetables, tuning] = await Promise.all([get('wavetables.json'), get('tuning.json')]);
      this.data = { wavetables, tuning };
    }
    if (!this.tables) this.tables = new TableMaker(this.data);
    return this.data;
  }

  /**
   * Starts the sound. Browsers only allow this after a click or key press, so call it from one.
   * Safe to call again: it starts once. `song` should be the store's own song: the engine reads it
   * when the sound thread is made, so edits that happen while starting are not lost.
   * If the session is already playing (joining a playing room), the sound thread starts at
   * `position` (steps; else session.fromStep) plus the time starting up took (building wavetables,
   * loading the sound thread's code), so it is not behind the others.
   * @param {Defs} defs
   * @param {Song} song
   * @param {any} [session]
   * @param {number} [position]  where the room is now, in steps
   * @returns {Promise<void>}
   */
  start(defs, song, session, position) {
    if (!this.starting) {
      // Made here, inside the click, so the browser lets it make sound.
      try {
        this.context = new AudioContext({ latencyHint: 'interactive' });
      } catch (err) {
        this.context = null;
      }
      if (session) this.session = JSON.parse(JSON.stringify(session));
      this.startPosition = { position, at: performance.now() };
      this.starting = this.startOnce(defs, song);
    }
    return this.starting;
  }

  /**
   * Where the sequencer should be now if the session is playing: the position given (or the
   * session's fromStep) moved on by the time since it was given, at the song's tempo.
   * @param {Song} song
   * @returns {number|undefined}
   */
  positionNow(song) {
    const p = this.startPosition;
    if (!this.session.playing || !p) return undefined;
    const base = typeof p.position === 'number' && Number.isFinite(p.position) ? p.position : this.session.fromStep;
    const seconds = Math.max(0, (performance.now() - p.at) / 1000);
    return base + (seconds * Math.max(1, song.bpm) * 4) / 60;
  }

  /**
   * A whole session at once (late join, a resend from the host). The sound thread takes it in one
   * step; nothing restarts when nothing audible changes. If it is playing, the sequencer plays
   * from `position` (steps) when that is a finite number, else from session.fromStep.
   * @param {any} session
   * @param {number} [position]
   * @returns {void}
   */
  replaceSession(session, position) {
    if (!session || typeof session !== 'object') return;
    this.session = JSON.parse(JSON.stringify(session));
    if (this.node) this.node.port.postMessage({ type: MSG_SESSION_ALL, session: this.session, position });
    else this.startPosition = { position, at: performance.now() };
  }

  /**
   * @param {Defs} defs
   * @param {Song} song
   * @returns {Promise<void>}
   */
  async startOnce(defs, song) {
    this.state.status = 'starting';
    this.onChange(this.info());
    try {
      const context = this.context;
      if (!context) throw new Error('this browser has no Web Audio');
      const data = await this.getData();
      const maker = /** @type {TableMaker} */ (this.tables);
      const [tables, sub, sounds] = await Promise.all([maker.many(tablesInSong(song, false)), maker.sub(), this.soundsFor(defs, soundsInSong(song))]);
      await context.audioWorklet.addModule(new URL('./worklet/processor.js', import.meta.url));
      const live = this.pendingSong || song;
      this.pendingSong = null;
      // processorOptions are copied into the sound thread, so our own tables and sounds stay here for reuse.
      const node = new AudioWorkletNode(context, PROCESSOR_NAME, {
        numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
        processorOptions: { defs, song: live, session: this.session, position: this.positionNow(live), numbers: data.tuning.engine, tables, sub, sounds, watch: this.watched },
      });
      const master = context.createGain();
      master.gain.value = this.targetGain();
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      node.connect(master);
      master.connect(analyser);
      master.connect(context.destination);
      node.port.onmessage = (event) => this.onThreadMessage(event.data);
      this.node = node;
      // Item 116: a new sound thread is told the open effect windows again.
      if (this.watchedFx) node.port.postMessage({ type: MSG_WATCH_FX, ids: this.watchedFx.split('|') });
      if (this.clickOn) node.port.postMessage({ type: MSG_CLICK, on: true });
      this.playWaitingNotes();
      this.master = master;
      this.analyser = analyser;
      this.analyserBuffer = new Float32Array(analyser.fftSize);
      if (this.scopeWanted) this.scopeListen(true);
      if (context.state !== 'running') await context.resume();
      this.state.sampleRate = context.sampleRate;
      this.state.status = 'running';
    } catch (err) {
      this.state.status = 'failed';
      this.state.error = err instanceof Error ? err.message : String(err);
    }
    this.onChange(this.info());
  }

  /**
   * Item 26: plays the keys that were pressed while the sound thread started, in order. A key that
   * was already let go is let go once its instrument is really heard (a meter with its level up: the
   * thread's first block and a synth's wavetables can come well after the thread was made) and a
   * moment more (data/tuning.json engine.lateKeyMs), so it is heard as a short note, not lost.
   * @returns {void}
   */
  playWaitingNotes() {
    const node = this.node;
    const list = this.waitingNotes;
    this.waitingNotes = [];
    if (!node || list.length === 0) return;
    /** @type {any[]} */
    const offs = [];
    for (const m of list) {
      const msg = Object.assign({}, m);
      if (msg.tag === undefined) delete msg.tag;
      if (m.type === MSG_NOTE_ON) { node.port.postMessage(msg); this.earlyKeys.add(m.trackId + ' ' + m.pitch); }
      else offs.push(msg);
    }
    if (offs.length === 0 && this.earlyKeys.size === 0) return;
    this.lateOffs = offs;
    // Should the instrument never be heard (silent, or a stalled sound thread), they go anyway.
    setTimeout(() => this.letLateOffsGo(null), this.tune('lateOffsGiveUpMs'));
  }

  /**
   * Item 26: the waiting key releases of instruments the meter hears (all of them with no meter)
   * go out, lateKeyMs from now.
   * @param {Object<string, number>|null} levels   the meter's level per track, or null for all
   * @returns {void}
   */
  letLateOffsGo(levels) {
    const all = this.lateOffs;
    if (!all) return;
    const heard = (/** @type {string} */ trackId) => !levels || (levels[trackId] || 0) > 0.0001;
    for (const k of [...this.earlyKeys]) if (heard(k.slice(0, k.lastIndexOf(' ')))) this.earlyKeys.delete(k);
    const offs = all.filter((m) => heard(m.trackId));
    const rest = all.filter((m) => !offs.includes(m));
    this.lateOffs = rest.length > 0 || this.earlyKeys.size > 0 ? rest : null;
    if (offs.length === 0) return;
    const numbers = this.data && this.data.tuning ? this.data.tuning.engine : null;
    const late = numbers && Number.isFinite(numbers.lateKeyMs) ? Math.max(0, numbers.lateKeyMs) : 150;
    setTimeout(() => { if (this.node) for (const msg of offs) this.node.port.postMessage(msg); }, late);
  }

  /**
   * @param {any} msg
   * @returns {void}
   */
  onThreadMessage(msg) {
    if (!msg) return;
    if (msg.type === MSG_METER) {
      if (this.lateOffs) this.letLateOffsGo(msg.tracks || {});
      /** @type {Meter} */
      const m = msg;
      this.state.voices = m.voices;
      this.state.load = m.load;
      this.state.problems = m.problems;
      const peak = Math.max(m.master[0], m.master[1]);
      if (this.state.notesStarted > this.state.notesFinished) {
        if (peak > this.state.lastNotePeak) this.state.lastNotePeak = peak;
        // A note has finished when nothing sounds any more (a moment after the last noteOn).
        if (m.voices === 0 && performance.now() - this.lastNoteAt > 100) {
          this.state.notesFinished = this.state.notesStarted;
          this.onChange(this.info());
        }
      }
      this.onMeter(m);
    } else if (msg.type === MSG_NOTE_AT) {
      this.onNoteAt({ tag: msg.tag, on: msg.on === true, step: Number(msg.step) || 0, playing: msg.playing === true });
    } else if (msg.type === MSG_NEED_TABLES) {
      this.sendTables(msg.indices);
    } else if (msg.type === MSG_NEED_SOUNDS) {
      this.sendSounds(msg.keys);
    } else if (msg.type === MSG_PROBLEM) {
      this.problemsSeen.push(String(msg.text));
      if (this.problemsSeen.length > 20) this.problemsSeen.shift();
    }
  }

  /**
   * Builds the wavetables the sound thread asked for and hands them over.
   * @param {number[]} indices
   * @returns {Promise<void>}
   */
  async sendTables(indices) {
    await this.getData();
    const maker = /** @type {TableMaker} */ (this.tables);
    for (const index of indices || []) {
      const promise = maker.table(index);
      if (!promise) continue;
      try {
        const table = copyTable(await promise);
        if (this.node) this.node.port.postMessage({ type: MSG_TABLE, index, table }, [table.data.buffer]);
      } catch (err) {
        this.problemsSeen.push(String(err));
      }
    }
    this.onChange(this.info());
  }

  /**
   * The fullest level of one wavetable, for drawing it. Built on demand from the same cache the
   * sound uses, and works before start() (no sound needed).
   * @param {number} index  position in Defs.synth.wavetables
   * @returns {Promise<{frames: Float32Array[]}>}  one array of `size` samples per frame
   */
  async getTable(index) {
    await this.getData();
    const promise = /** @type {TableMaker} */ (this.tables).table(Math.round(index));
    if (!promise) return { frames: [] };
    const t = await promise;
    /** @type {Float32Array[]} */
    const frames = [];
    for (let f = 0; f < t.frames; f++) frames.push(t.data.slice(f * (t.size + 1), f * (t.size + 1) + t.size));
    return { frames };
  }

  /**
   * Which track the meter reports mod sources for (meter.sources), or '' for none.
   * @param {string} trackId
   * @returns {void}
   */
  watch(trackId) {
    this.watched = typeof trackId === 'string' ? trackId : '';
    if (this.node) this.node.port.postMessage({ type: MSG_WATCH, trackId: this.watched });
  }

  /**
   * Item 116: the effects whose window is open; the meter then carries their in and out levels
   * (meter.fxv). Sent only when the list changed.
   * @param {string[]} ids
   * @returns {void}
   */
  watchFx(ids) {
    const key = ids.join('|');
    if (key === this.watchedFx) return;
    this.watchedFx = key;
    if (this.node) this.node.port.postMessage({ type: MSG_WATCH_FX, ids: ids.slice() });
  }

  /**
   * Passes one song edit on to the sound thread. Call it after the store has applied the edit.
   * Edits made before the sound thread is up are already inside the song it will be given.
   * @param {Object} edit
   * @returns {void}
   */
  applyEdit(edit) {
    if (this.node) this.node.port.postMessage({ type: MSG_EDIT, edit });
  }

  /**
   * A whole new song (open, late join).
   * @param {Song} song
   * @returns {void}
   */
  replaceSong(song) {
    if (this.node) this.node.port.postMessage({ type: MSG_SONG, song });
    else this.pendingSong = song;
  }

  /**
   * One session op. Kept here and in the sound thread; the sequencer will act on it (stage 5).
   * @param {Object} op
   * @returns {void}
   */
  applySession(op) {
    if (!applySession(this.session, op)) return;
    // Played (or moved) while still starting: count the start position from now.
    if (!this.node && op && (op.op === 'play' || op.op === 'seek')) this.startPosition = { position: undefined, at: performance.now() };
    if (this.node) this.node.port.postMessage({ type: MSG_SESSION, op });
  }

  /**
   * @param {string} trackId
   * @param {number} pitch  0..127
   * @param {number} vel    0..1
   * @param {number} [tag]   a note being recorded (item 57 A): the sound thread answers where it was
   *                         played (onNoteAt), counted from what the speakers were playing just now
   * @returns {void}
   */
  noteOn(trackId, pitch, vel, tag) {
    if (!this.node) {
      // Item 26: still starting: kept and played the moment the sound thread is up.
      if (this.state.status !== 'starting' || this.waitingNotes.length >= this.tune('waitingNotesMax')) return;
      this.waitingNotes.push({ type: MSG_NOTE_ON, trackId, pitch, vel, tag: typeof tag === 'number' ? tag : undefined });
    } else {
      // Item 26: the same key pressed again while its quick tap is still held back: that release first.
      const held = this.lateOffs ? this.lateOffs.filter((m) => m.trackId === trackId && m.pitch === pitch) : [];
      if (held.length > 0 && this.lateOffs) {
        const all = this.lateOffs;
        this.lateOffs = all.filter((m) => !held.includes(m));
        for (const msg of held) this.node.port.postMessage(msg);
      }
      this.earlyKeys.delete(trackId + ' ' + pitch);
      if (typeof tag === 'number') this.node.port.postMessage({ type: MSG_NOTE_ON, trackId, pitch, vel, tag, heard: this.heardFrame() });
      else this.node.port.postMessage({ type: MSG_NOTE_ON, trackId, pitch, vel });
    }
    if (this.state.notesStarted === this.state.notesFinished) this.state.lastNotePeak = 0;
    this.state.notesStarted++;
    this.lastNoteAt = performance.now();
    this.onChange(this.info());
  }

  /**
   * @param {string} trackId
   * @param {number} pitch
   * @param {number} [tag]   a note being recorded: answered with where it was let go (onNoteAt)
   * @returns {void}
   */
  noteOff(trackId, pitch, tag) {
    if (!this.node) {
      if (this.state.status === 'starting' && this.waitingNotes.length < this.tune('waitingNotesMax')) this.waitingNotes.push({ type: MSG_NOTE_OFF, trackId, pitch, tag: typeof tag === 'number' ? tag : undefined });
      return;
    }
    // Item 26: a key played from the waiting list, let go before its instrument was heard: held
    // like the releases that waited, so it still sounds as a short note.
    if (this.lateOffs && this.earlyKeys.has(trackId + ' ' + pitch)) {
      this.earlyKeys.delete(trackId + ' ' + pitch);
      /** @type {any} */
      const msg = { type: MSG_NOTE_OFF, trackId, pitch };
      if (typeof tag === 'number') { msg.tag = tag; msg.heard = this.heardFrame(); }
      this.lateOffs.push(msg);
      return;
    }
    if (typeof tag === 'number') this.node.port.postMessage({ type: MSG_NOTE_OFF, trackId, pitch, tag, heard: this.heardFrame() });
    else this.node.port.postMessage({ type: MSG_NOTE_OFF, trackId, pitch });
  }

  /**
   * The frame of the audio clock the speakers are playing right now (what the player hears), or
   * undefined when the browser cannot say. A note played now was meant for this moment of the
   * music, not for the moment its message reaches the sound thread (item 57 A).
   * @returns {number|undefined}
   */
  heardFrame() {
    const c = this.context;
    if (!c || typeof c.getOutputTimestamp !== 'function') return undefined;
    const ts = c.getOutputTimestamp();
    if (!ts || !(Number(ts.contextTime) > 0) || !(Number(ts.performanceTime) > 0)) return undefined;
    const t = Number(ts.contextTime) + (performance.now() - Number(ts.performanceTime)) / 1000;
    return Math.round(t * c.sampleRate);
  }

  /**
   * A MIDI keyboard's pitch bend on one instrument (item 57 B; this player's own, never sent).
   * @param {string} trackId
   * @param {number} value  -1..1
   * @returns {void}
   */
  bend(trackId, value) {
    if (this.node) this.node.port.postMessage({ type: MSG_BEND, trackId, value });
  }

  /**
   * A MIDI keyboard's mod wheel on one instrument (item 57 B; this player's own, never sent).
   * @param {string} trackId
   * @param {number} value  0..1
   * @returns {void}
   */
  modWheel(trackId, value) {
    if (this.node) this.node.port.postMessage({ type: MSG_MOD_WHEEL, trackId, value });
  }

  /**
   * This player's metronome on or off (item 57 C). Never in a WAV export.
   * @param {boolean} on
   * @returns {void}
   */
  setClick(on) {
    this.clickOn = !!on;
    if (this.node) this.node.port.postMessage({ type: MSG_CLICK, on: this.clickOn });
  }

  /**
   * A count-in for the next play (item 57 C): ask right before the play op; the sound thread
   * clicks that many beats, then starts the music. 0 = none.
   * @param {number} beats
   * @returns {void}
   */
  countIn(beats) {
    if (this.node) this.node.port.postMessage({ type: MSG_COUNT_IN, beats: Math.max(0, Math.round(beats) || 0) });
  }

  /** Every sounding note fades out quickly. @returns {void} */
  allNotesOff() {
    this.waitingNotes = [];
    this.lateOffs = null;
    this.earlyKeys.clear();
    if (this.node) this.node.port.postMessage({ type: MSG_ALL_OFF });
  }

  /**
   * Batch 1 (item 23 G): hear a sound before it is loaded. `track` is a whole Track of its own
   * (made for this; never in the song), `notes` its notes in ms from now. A preview before it is
   * cut at once. Nothing happens before the sound thread is up.
   * @param {any} track
   * @param {{at: number, len: number, pitch: number, vel: number}[]} notes
   * @param {{gain: number, waitMs: number, maxMs: number}} opts
   * @returns {boolean} false when there is no sound thread yet
   */
  preview(track, notes, opts) {
    if (!this.node) return false;
    this.node.port.postMessage({ type: MSG_PREVIEW, track, notes, gain: opts.gain, waitMs: opts.waitMs, maxMs: opts.maxMs });
    return true;
  }

  /** Cuts every preview now (a quick fade). @returns {void} */
  previewStop() {
    if (this.node) this.node.port.postMessage({ type: MSG_PREVIEW_STOP });
  }

  /**
   * A number of data/tuning.json engine, or its fallback (TUNE_FALLBACK) while that is not loaded.
   * @param {'masterGlideMs'|'waitingNotesMax'|'lateOffsGiveUpMs'} key
   * @returns {number}
   */
  tune(key) {
    const n = this.data && this.data.tuning && this.data.tuning.engine ? this.data.tuning.engine[key] : undefined;
    return typeof n === 'number' && Number.isFinite(n) ? n : TUNE_FALLBACK[key];
  }

  /** @returns {number} the master volume the speakers should get right now */
  targetGain() {
    return this.state.muted ? 0 : this.state.volume;
  }

  /** @returns {void} */
  applyGain() {
    if (this.context && this.master) {
      this.master.gain.setTargetAtTime(this.targetGain(), this.context.currentTime, this.tune('masterGlideMs') / 1000);
    }
  }

  /**
   * @param {boolean} muted
   * @returns {void}
   */
  setMuted(muted) {
    this.state.muted = muted;
    this.applyGain();
    this.onChange(this.info());
  }

  /**
   * @param {number} volume 0 to 1
   * @returns {void}
   */
  setVolume(volume) {
    this.state.volume = Math.min(1, Math.max(0, volume));
    this.applyGain();
    this.onChange(this.info());
  }

  /**
   * The loudest sample going to the speakers in the last moment (after volume and mute). For checks.
   * @returns {number}
   */
  outputPeakNow() {
    if (!this.analyser || !this.analyserBuffer) return 0;
    this.analyser.getFloatTimeDomainData(this.analyserBuffer);
    let peak = 0;
    for (let i = 0; i < this.analyserBuffer.length; i++) {
      const size = Math.abs(this.analyserBuffer[i]);
      if (size > peak) peak = size;
    }
    return peak;
  }

  /**
   * Item 119: start or stop listening to the music's left and right for a scope. Off costs the
   * sound nothing: the listeners are disconnected. The engine knows nothing of who draws it.
   * @param {boolean} on
   * @returns {void}
   */
  scopeListen(on) {
    this.scopeWanted = !!on;
    const context = this.context;
    if (!context || !this.node) return;
    if (on && !this.scopeTap) {
      const split = context.createChannelSplitter(2);
      const left = context.createAnalyser();
      const right = context.createAnalyser();
      left.fftSize = SCOPE_SAMPLES;
      right.fftSize = SCOPE_SAMPLES;
      split.connect(left, 0);
      split.connect(right, 1);
      this.node.connect(split);
      this.scopeTap = { split, left, right };
    } else if (!on && this.scopeTap) {
      try { this.node.disconnect(this.scopeTap.split); } catch (err) { /* already gone */ }
      this.scopeTap.split.disconnect();
      this.scopeTap = null;
    }
  }

  /**
   * Item 119: the last moment of the music (left and right, before this player's volume) into two
   * arrays of the same length (at most SCOPE_SAMPLES). False when nothing is listening yet.
   * @param {Float32Array} left
   * @param {Float32Array} right
   * @returns {boolean}
   */
  scopeRead(left, right) {
    if (!this.scopeTap) return false;
    this.scopeTap.left.getFloatTimeDomainData(left);
    this.scopeTap.right.getFloatTimeDomainData(right);
    return true;
  }

  /**
   * Makes sound into memory with the same sound thread code, never to the speakers.
   * For checks now, and the WAV export later.
   * @param {Defs} defs
   * @param {Song} song
   * @param {TimedEvent[]} events   timed noteOn / noteOff / edit / allOff / session / sessionAll
   * @param {number} seconds
   * @param {number} [rate]          sample rate (default 48000)
   * @param {{session?: any, position?: number}} [begin]  start with this session (see renderOfflineDetailed)
   * @returns {Promise<AudioBuffer>}
   */
  async renderOffline(defs, song, events, seconds, rate, begin) {
    return (await this.renderOfflineDetailed(defs, song, events, seconds, rate, begin)).buffer;
  }

  /**
   * Plays the song's timeline (song mode) into a WAV file, silently.
   * @param {Defs} defs
   * @param {Song} song
   * @param {{fromStep?: number, toStep?: number, tailSeconds?: number, sampleRate?: number, bits?: number}} [options]
   *   toStep left out: the end of the last placement that plays (a muted one, or one on a muted lane, does not). tailSeconds: extra time for echoes and
   *   releases to ring out (default 2). sampleRate 44100 or 48000 (default 48000). bits 16 or 24 (default 16).
   * @returns {Promise<Blob>}
   */
  async renderWav(defs, song, options) {
    const o = options || {};
    const plan = this.wavPlan(song, o);
    const r = await this.renderOfflineDetailed(defs, song, plan.events, plan.seconds, plan.rate);
    const channels = [r.buffer.getChannelData(0), r.buffer.getChannelData(1)];
    return new Blob([encodeWav(channels, plan.rate, plan.bits)], { type: 'audio/wav' });
  }

  /**
   * Batch 6: the song as stems, the way renderWav plays it: one stereo sound for every place that puts sound into
   * the master, each after its own fader and pan and before the master's effects, fader and limiter. Those places
   * are the instruments that play straight into the master and the numbered mixer tracks; sound a mixer track sends
   * into another mixer track is in that other one's stem, so the stems add up to the master sum. Every render
   * plays the whole mix (sidechain pumps and sends behave as in the full export) and taps as many places as fit in
   * maxRenderBytes (each render holds every one of its channels for the whole song), from 1 to 15.
   * @param {Defs} defs
   * @param {Song} song
   * @param {{fromStep?: number, toStep?: number, tailSeconds?: number, sampleRate?: number, bits?: number,
   *   withSum?: boolean, keepChannels?: boolean, silentPeak?: number, maxRenderBytes?: number}} [options]
   *   as renderWav; withSum: also hand back the whole master sum (kind 'sum', for checks); keepChannels: hand back
   *   each stem's samples too (checks); silentPeak: a stem whose loudest sample is under it gets no WAV (default 0:
   *   only a stem of pure silence); maxRenderBytes: the most one render may hold (default 400 MB)
   * @returns {Promise<{rate: number, bits: number, renders: number, stems: StemOut[]}>}  every place that could
   *   sound, in stemTaps' order
   */
  async renderStems(defs, song, options) {
    const o = options || {};
    const plan = this.wavPlan(song, o);
    const taps = stemTaps(song, defs);
    if (o.withSum) taps.push({ kind: 'sum' });
    const frames = Math.max(128, Math.round(plan.seconds * plan.rate));
    const budget = typeof o.maxRenderBytes === 'number' && o.maxRenderBytes > 0 ? o.maxRenderBytes : 400e6;
    // A render holds 2 channels of the full mix and 2 a stem, 4 bytes a sample.
    const per = Math.max(1, Math.min(15, Math.floor(budget / (frames * 8)) - 1));
    const silent = typeof o.silentPeak === 'number' ? o.silentPeak : 0;
    /** @type {StemOut[]} */
    const stems = [];
    let renders = 0;
    for (let g = 0; g < taps.length; g += per) {
      const group = taps.slice(g, g + per);
      const r = await this.renderOfflineDetailed(defs, song, plan.events, plan.seconds, plan.rate, undefined, group);
      renders++;
      for (let i = 0; i < group.length; i++) {
        const channels = [r.buffer.getChannelData(2 + 2 * i), r.buffer.getChannelData(3 + 2 * i)];
        let peak = 0;
        for (const ch of channels) for (let k = 0; k < ch.length; k++) { const a = Math.abs(ch[k]); if (a > peak) peak = a; }
        stems.push({
          tap: group[i], peak, seconds: channels[0].length / plan.rate,
          blob: peak > 0 && peak >= silent ? new Blob([encodeWav(channels, plan.rate, plan.bits)], { type: 'audio/wav' }) : null,
          channels: o.keepChannels ? [channels[0].slice(), channels[1].slice()] : undefined,
        });
      }
    }
    return { rate: plan.rate, bits: plan.bits, renders, stems };
  }

  /**
   * What renderWav and renderStems play: the session ops, how long, the rate and bits.
   * @param {Song} song
   * @param {{fromStep?: number, toStep?: number, tailSeconds?: number, sampleRate?: number, bits?: number}} o
   * @returns {{events: TimedEvent[], seconds: number, rate: number, bits: number}}
   */
  wavPlan(song, o) {
    const from = Math.max(0, Math.round(o.fromStep || 0));
    let to = o.toStep;
    if (typeof to !== 'number') {
      to = 0;
      for (const id of Object.keys(song.placements || {})) {
        const pl = song.placements[id];
        if (placementSilent(song, pl)) continue;
        to = Math.max(to, pl.startStep + pl.lengthSteps);
      }
      if (to <= from) to = from + 16;
    }
    const rate = o.sampleRate === 44100 ? 44100 : 48000;
    const bits = o.bits === 24 ? 24 : 16;
    const tail = typeof o.tailSeconds === 'number' ? Math.max(0, o.tailSeconds) : 2;
    const stepSeconds = 15 / Math.max(1, song.bpm);
    const playSeconds = Math.max(0, to - from) * stepSeconds;
    /** @type {TimedEvent[]} */
    const events = [
      { time: 0, type: 'session', op: { op: 'play', mode: 'song', fromStep: from } },
      { time: playSeconds, type: 'session', op: { op: 'stop' } },
    ];
    return { events, seconds: playSeconds + tail, rate, bits };
  }

  /**
   * renderOffline, plus what the sound thread reported while it worked (for checks).
   * @param {Defs} defs
   * @param {Song} song
   * @param {TimedEvent[]} events
   * @param {number} seconds
   * @param {number} [rate]
   * @param {{session?: any, position?: number}} [begin]  start the sound thread with this session
   *   (and position), the way start() does for a room that is already playing
   * @param {import('./worklet/processor.js').StemTap[]} [stems]  batch 6: places to tap, each on its own
   *   channel pair after the full mix (at most 15)
   * @returns {Promise<{buffer: AudioBuffer, meters: Meter[], problems: string[], notesAt: any[]}>}
   *   notesAt: the sound thread's answers to tagged notes (MSG_NOTE_AT), in order
   */
  async renderOfflineDetailed(defs, song, events, seconds, rate, begin, stems) {
    const data = await this.getData();
    const maker = /** @type {TableMaker} */ (this.tables);
    const wanted = tablesInSong(song, true);
    for (const e of events) if (e.type === 'edit') tablesInEdit(e.edit, wanted);
    const wantedSounds = soundsInSong(song);
    for (const e of events) if (e.type === 'edit') soundsInEdit(e.edit, wantedSounds);
    const [tables, sub, sounds] = await Promise.all([maker.many(wanted), maker.sub(), this.soundsFor(defs, wantedSounds)]);
    const sr = rate || OFFLINE_RATE;
    const outs = 2 + 2 * (stems ? stems.length : 0);
    const context = new OfflineAudioContext(outs, Math.max(128, Math.round(seconds * sr)), sr);
    if (outs > 2) { context.destination.channelCount = outs; context.destination.channelInterpretation = 'discrete'; }
    await context.audioWorklet.addModule(new URL('./worklet/processor.js', import.meta.url));
    const node = new AudioWorkletNode(context, PROCESSOR_NAME, {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [outs], channelCount: outs, channelInterpretation: 'discrete',
      processorOptions: {
        defs, song, session: begin && begin.session ? JSON.parse(JSON.stringify(begin.session)) : createSession(),
        position: begin ? begin.position : undefined, numbers: data.tuning.engine, tables, sub, sounds, events, watch: this.watched,
        stems: stems || [], offline: true,
      },
    });
    /** @type {Meter[]} */
    const meters = [];
    /** @type {string[]} */
    const problems = [];
    /** @type {any[]} */
    const notesAt = [];
    node.port.onmessage = (event) => {
      const msg = event.data;
      if (msg && msg.type === MSG_METER) meters.push(msg);
      else if (msg && msg.type === MSG_NOTE_AT) notesAt.push(msg);
      else if (msg && msg.type === MSG_PROBLEM) problems.push(msg.text);
      else if (msg && msg.type === MSG_NEED_TABLES) problems.push('needed tables during an offline render: ' + msg.indices.join(','));
      else if (msg && msg.type === MSG_NEED_SOUNDS) problems.push('needed sounds during an offline render: ' + msg.keys.join(','));
    };
    node.connect(context.destination);
    const buffer = await context.startRendering();
    // The last messages from the sound thread arrive a moment after the render ends.
    await new Promise((resolve) => setTimeout(resolve, 30));
    node.port.onmessage = null;
    return { buffer, meters, problems, notesAt };
  }
}
